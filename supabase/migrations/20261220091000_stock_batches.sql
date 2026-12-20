-- Stock: batches, the movement ledger, and the functions that change them.
--
-- Every unit of stock belongs to a batch with its own expiry date. Stock
-- only ever changes through the functions below, each of which writes a
-- line to stock_movements, so the quantity in a batch always equals the sum
-- of its movements and there's a record of who changed it and why.
--
-- Selling and dispensing take stock "first expiry, first out" (FEFO): the
-- batch that expires soonest goes first. Expired, quarantined and recalled
-- batches are never taken.
--
-- products.in_stock is kept up to date from the batches once a product has
-- any, so the website's availability label follows real stock. Products
-- with no batches yet keep the manual switch, so nothing changes for them
-- until their stock is counted in.


-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table if not exists public.stock_batches (
  id            uuid primary key default gen_random_uuid(),
  product_id    uuid not null references public.products (id) on delete restrict,
  batch_number  text not null check (char_length(batch_number) between 1 and 60),
  expiry_date   date not null,
  quantity      integer not null default 0 check (quantity >= 0),
  -- What we paid per unit, in naira. Optional, used for margins later.
  unit_cost     numeric(12, 2) check (unit_cost is null or unit_cost >= 0),
  status        text not null default 'active' check (status in ('active', 'quarantined', 'recalled')),
  received_at   timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (product_id, batch_number)
);

create index if not exists stock_batches_fefo_idx
  on public.stock_batches (product_id, expiry_date) where status = 'active' and quantity > 0;
create index if not exists stock_batches_expiry_idx on public.stock_batches (expiry_date) where quantity > 0;

drop trigger if exists stock_batches_touch_updated_at on public.stock_batches;
create trigger stock_batches_touch_updated_at
  before update on public.stock_batches
  for each row execute function public.touch_updated_at();

create table if not exists public.stock_movements (
  id              bigint generated always as identity primary key,
  batch_id        uuid not null references public.stock_batches (id) on delete restrict,
  product_id      uuid not null references public.products (id) on delete restrict,
  change          integer not null check (change <> 0),
  reason          text not null check (reason in
                    ('opening', 'received', 'sold', 'dispensed', 'returned', 'adjusted', 'damaged', 'expired', 'recalled')),
  note            text check (char_length(note) <= 500),
  -- What caused it, e.g. ('sale', '<sale id>'), once sales exist
  reference_type  text,
  reference_id    text,
  created_by      uuid references auth.users (id) on delete set null default auth.uid(),
  created_at      timestamptz not null default now()
);

create index if not exists stock_movements_batch_idx on public.stock_movements (batch_id, created_at);
create index if not exists stock_movements_product_idx on public.stock_movements (product_id, created_at desc);


-- ---------------------------------------------------------------------------
-- Who can see what. Nobody writes to these tables directly; the functions
-- below do it with the right checks.
-- ---------------------------------------------------------------------------

alter table public.stock_batches enable row level security;
alter table public.stock_movements enable row level security;

drop policy if exists "Staff can see stock" on public.stock_batches;
create policy "Staff can see stock"
  on public.stock_batches for select
  to authenticated
  using (public.is_staff());

drop policy if exists "Staff can see stock movements" on public.stock_movements;
create policy "Staff can see stock movements"
  on public.stock_movements for select
  to authenticated
  using (public.is_staff());

revoke all on table public.stock_batches, public.stock_movements from anon, authenticated;
grant select on table public.stock_batches, public.stock_movements to authenticated;

-- Status changes (recall, quarantine) go in the activity log. Quantity
-- changes don't need to: stock_movements already records each one.
drop trigger if exists stock_batches_audit on public.stock_batches;
create trigger stock_batches_audit
  after update of status on public.stock_batches
  for each row execute function public.record_audit();


-- ---------------------------------------------------------------------------
-- Stock levels per product
-- ---------------------------------------------------------------------------

create or replace view public.product_stock
with (security_invoker = true)
as
select
  p.id as product_id,
  coalesce(sum(b.quantity) filter (where b.status = 'active' and b.expiry_date > current_date), 0)::int as available,
  coalesce(sum(b.quantity) filter (where b.status = 'active' and b.expiry_date > current_date
                                     and b.expiry_date <= current_date + 90), 0)::int as expiring_soon,
  coalesce(sum(b.quantity) filter (where b.expiry_date <= current_date), 0)::int as expired,
  coalesce(sum(b.quantity) filter (where b.status <> 'active' and b.expiry_date > current_date), 0)::int as on_hold,
  min(b.expiry_date) filter (where b.status = 'active' and b.quantity > 0 and b.expiry_date > current_date) as next_expiry,
  count(b.id) > 0 as is_tracked
from public.products p
left join public.stock_batches b on b.product_id = p.id
group by p.id;

grant select on public.product_stock to authenticated;

-- Matches what the website should say about one product
create or replace function public.refresh_product_availability(p_product_id uuid)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  update public.products p
  set in_stock = s.available > 0
  from public.product_stock s
  where p.id = p_product_id and s.product_id = p.id and s.is_tracked
    and p.in_stock is distinct from (s.available > 0);
$$;

create or replace function public.stock_batches_changed()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.refresh_product_availability(coalesce(new.product_id, old.product_id));
  return null;
end;
$$;

drop trigger if exists stock_batches_refresh_availability on public.stock_batches;
create trigger stock_batches_refresh_availability
  after insert or update or delete on public.stock_batches
  for each row execute function public.stock_batches_changed();

-- Batches expire overnight without anything changing in the table, so this
-- runs every morning (see the pg_cron schedule at the bottom).
create or replace function public.refresh_all_availability()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_changed integer;
begin
  update public.products p
  set in_stock = s.available > 0
  from public.product_stock s
  where s.product_id = p.id and s.is_tracked and p.in_stock is distinct from (s.available > 0);
  get diagnostics v_changed = row_count;
  return v_changed;
end;
$$;

revoke all on function public.refresh_product_availability(uuid), public.refresh_all_availability() from public;


-- ---------------------------------------------------------------------------
-- receive_stock(): count stock in, from a delivery or an opening stock take
-- ---------------------------------------------------------------------------

create or replace function public.receive_stock(
  product_id    uuid,
  batch_number  text,
  expiry_date   date,
  quantity      integer,
  unit_cost     numeric default null,
  reason        text default 'received',
  note          text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_batch_number text := upper(btrim(batch_number));
  v_batch        public.stock_batches;
begin
  if not public.has_permission('inventory.receive') then
    raise exception 'Your role can''t receive stock.' using errcode = 'PT403';
  end if;
  if reason not in ('received', 'opening') then
    raise exception 'Stock can only be received from a delivery or an opening count.' using errcode = 'PT400';
  end if;
  if v_batch_number is null or v_batch_number = '' then
    raise exception 'Enter the batch number from the pack.' using errcode = 'PT400';
  end if;
  if quantity is null or quantity <= 0 then
    raise exception 'Enter how many units came in.' using errcode = 'PT400';
  end if;
  if expiry_date is null or expiry_date <= current_date then
    raise exception 'That batch has already expired, so it can''t go into stock.' using errcode = 'PT400';
  end if;
  if unit_cost is not null and unit_cost < 0 then
    raise exception 'The cost can''t be negative.' using errcode = 'PT400';
  end if;
  if not exists (select 1 from public.products p where p.id = receive_stock.product_id and not p.is_archived) then
    raise exception 'That product doesn''t exist or has been archived.' using errcode = 'PT400';
  end if;

  select * into v_batch from public.stock_batches b
  where b.product_id = receive_stock.product_id and b.batch_number = v_batch_number
  for update;

  if found then
    if v_batch.expiry_date <> receive_stock.expiry_date then
      raise exception 'Batch % is already recorded with expiry %. Check the pack.', v_batch_number, v_batch.expiry_date
        using errcode = 'PT400';
    end if;
    if v_batch.status <> 'active' then
      raise exception 'Batch % is %, so more of it can''t be added.', v_batch_number, v_batch.status
        using errcode = 'PT400';
    end if;
    update public.stock_batches b
    set quantity = b.quantity + receive_stock.quantity,
        unit_cost = coalesce(receive_stock.unit_cost, b.unit_cost)
    where b.id = v_batch.id;
  else
    insert into public.stock_batches (product_id, batch_number, expiry_date, quantity, unit_cost)
    values (receive_stock.product_id, v_batch_number, receive_stock.expiry_date, receive_stock.quantity, receive_stock.unit_cost)
    returning * into v_batch;
  end if;

  insert into public.stock_movements (batch_id, product_id, change, reason, note)
  values (v_batch.id, receive_stock.product_id, receive_stock.quantity, reason, nullif(btrim(note), ''));

  return v_batch.id;
end;
$$;


-- ---------------------------------------------------------------------------
-- adjust_stock(): correct a count, or take out damaged, expired or recalled
-- stock. Always needs a reason, and a note for corrections.
-- ---------------------------------------------------------------------------

create or replace function public.adjust_stock(
  batch_id  uuid,
  change    integer,
  reason    text,
  note      text default null
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_batch public.stock_batches;
  v_note  text := nullif(btrim(note), '');
begin
  if not public.has_permission('inventory.adjust') then
    raise exception 'Your role can''t adjust stock.' using errcode = 'PT403';
  end if;
  if reason not in ('adjusted', 'damaged', 'expired', 'recalled', 'returned') then
    raise exception 'Choose why the stock is changing.' using errcode = 'PT400';
  end if;
  if change is null or change = 0 then
    raise exception 'Enter how many units to add or take away.' using errcode = 'PT400';
  end if;
  if reason <> 'adjusted' and change > 0 and reason <> 'returned' then
    raise exception 'Damaged, expired and recalled stock can only be taken out.' using errcode = 'PT400';
  end if;
  if reason = 'adjusted' and v_note is null then
    raise exception 'Add a note saying why the count was wrong.' using errcode = 'PT400';
  end if;

  select * into v_batch from public.stock_batches b where b.id = adjust_stock.batch_id for update;
  if not found then
    raise exception 'That batch doesn''t exist.' using errcode = 'PT400';
  end if;
  if v_batch.quantity + change < 0 then
    raise exception 'Batch % only has % left.', v_batch.batch_number, v_batch.quantity using errcode = 'PT400';
  end if;

  update public.stock_batches b set quantity = b.quantity + change where b.id = v_batch.id;

  insert into public.stock_movements (batch_id, product_id, change, reason, note)
  values (v_batch.id, v_batch.product_id, change, reason, v_note);

  return v_batch.quantity + change;
end;
$$;


-- ---------------------------------------------------------------------------
-- set_batch_status(): quarantine a batch while it's checked, recall it, or
-- release it back into use
-- ---------------------------------------------------------------------------

create or replace function public.set_batch_status(batch_id uuid, status text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.has_permission('inventory.adjust') then
    raise exception 'Your role can''t change batches.' using errcode = 'PT403';
  end if;
  if status not in ('active', 'quarantined', 'recalled') then
    raise exception 'Unknown batch status.' using errcode = 'PT400';
  end if;
  -- A recall is final: the stock goes back to the supplier or is destroyed
  if status = 'active' and exists (
    select 1 from public.stock_batches b where b.id = set_batch_status.batch_id and b.status = 'recalled'
  ) then
    raise exception 'A recalled batch can''t be put back into use.' using errcode = 'PT400';
  end if;

  update public.stock_batches b set status = set_batch_status.status where b.id = set_batch_status.batch_id;
  if not found then
    raise exception 'That batch doesn''t exist.' using errcode = 'PT400';
  end if;
end;
$$;


-- ---------------------------------------------------------------------------
-- take_stock(): FEFO, for sales and dispensing
--
-- Not callable from the browser. The till and dispensing functions (coming
-- in later migrations) call it inside their own transaction, so a sale and
-- its stock change succeed or fail together. Rows are locked as they're
-- read, so two tills selling the last unit at once can't both succeed.
-- ---------------------------------------------------------------------------

create or replace function public.take_stock(
  p_product_id      uuid,
  p_quantity        integer,
  p_reason          text,
  p_reference_type  text,
  p_reference_id    text
)
returns table (batch_id uuid, batch_number text, expiry_date date, quantity integer, unit_cost numeric)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_left  integer := p_quantity;
  v_take  integer;
  v_batch record;
begin
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Quantity must be at least 1.' using errcode = 'PT400';
  end if;
  if p_reason not in ('sold', 'dispensed') then
    raise exception 'take_stock is only for sales and dispensing.' using errcode = 'PT400';
  end if;

  for v_batch in
    select b.id, b.batch_number, b.expiry_date, b.quantity, b.unit_cost
    from public.stock_batches b
    where b.product_id = p_product_id
      and b.status = 'active'
      and b.expiry_date > current_date
      and b.quantity > 0
    order by b.expiry_date, b.received_at
    for update
  loop
    exit when v_left = 0;
    v_take := least(v_left, v_batch.quantity);

    update public.stock_batches b set quantity = b.quantity - v_take where b.id = v_batch.id;
    insert into public.stock_movements (batch_id, product_id, change, reason, reference_type, reference_id)
    values (v_batch.id, p_product_id, -v_take, p_reason, p_reference_type, p_reference_id);

    batch_id := v_batch.id;
    batch_number := v_batch.batch_number;
    expiry_date := v_batch.expiry_date;
    quantity := v_take;
    unit_cost := v_batch.unit_cost;
    return next;

    v_left := v_left - v_take;
  end loop;

  if v_left > 0 then
    raise exception 'Not enough in-date stock: % short.', v_left using errcode = 'PT409';
  end if;
end;
$$;

revoke all on function public.take_stock(uuid, integer, text, text, text) from public, anon, authenticated;

revoke all on function public.receive_stock(uuid, text, date, integer, numeric, text, text),
                       public.adjust_stock(uuid, integer, text, text),
                       public.set_batch_status(uuid, text) from public;
grant execute on function public.receive_stock(uuid, text, date, integer, numeric, text, text),
                          public.adjust_stock(uuid, integer, text, text),
                          public.set_batch_status(uuid, text) to authenticated;


-- ---------------------------------------------------------------------------
-- Every morning at 00:05 Lagos time (23:05 UTC), update availability for
-- batches that expired overnight. Only where pg_cron is switched on
-- (Database > Extensions in Supabase).
-- ---------------------------------------------------------------------------

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('refresh-stock-availability', '5 23 * * *', 'select public.refresh_all_availability()');
  end if;
end;
$$;
