-- Purchase orders: what was ordered from a supplier, and what has arrived.
--
-- An order is a draft while it's being put together, and staff edit it
-- directly. Once placed, it only changes through the functions below:
-- deliveries are received line by line into stock batches (often in more
-- than one delivery), and an order that won't be completed is cancelled or
-- closed short.
--
--   draft → ordered → part_received → received
--      ↘ cancelled      ↘ closed (the rest isn't coming)


-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table if not exists public.purchase_orders (
  id                       uuid primary key default gen_random_uuid(),
  number                   bigint generated always as identity,
  reference                text generated always as ('PO-' || lpad(number::text, 5, '0')) stored,
  supplier_id              uuid not null references public.suppliers (id) on delete restrict,
  status                   text not null default 'draft'
                             check (status in ('draft', 'ordered', 'part_received', 'received', 'closed', 'cancelled')),
  expected_on              date,
  supplier_invoice_number  text check (char_length(supplier_invoice_number) <= 60),
  notes                    text check (char_length(notes) <= 1000),
  created_by               uuid references auth.users (id) on delete set null default auth.uid(),
  ordered_at               timestamptz,
  finished_at              timestamptz,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  unique (number)
);

create index if not exists purchase_orders_status_idx on public.purchase_orders (status, created_at desc);
create index if not exists purchase_orders_supplier_idx on public.purchase_orders (supplier_id, created_at desc);

drop trigger if exists purchase_orders_touch_updated_at on public.purchase_orders;
create trigger purchase_orders_touch_updated_at
  before update on public.purchase_orders
  for each row execute function public.touch_updated_at();

create table if not exists public.purchase_order_lines (
  id                 uuid primary key default gen_random_uuid(),
  order_id           uuid not null references public.purchase_orders (id) on delete cascade,
  product_id         uuid not null references public.products (id) on delete restrict,
  quantity_ordered   integer not null check (quantity_ordered between 1 and 100000),
  quantity_received  integer not null default 0 check (quantity_received >= 0),
  unit_cost          numeric(12, 2) check (unit_cost is null or unit_cost >= 0),
  created_at         timestamptz not null default now(),
  unique (order_id, product_id),
  check (quantity_received <= quantity_ordered)
);

create index if not exists purchase_order_lines_product_idx on public.purchase_order_lines (product_id);

-- The supplier can't be swapped once the order has gone out
create or replace function public.guard_purchase_order()
returns trigger
language plpgsql
as $$
begin
  if old.status <> 'draft' and new.supplier_id is distinct from old.supplier_id then
    raise exception 'The supplier can''t be changed after the order is placed.' using errcode = 'PT400';
  end if;
  return new;
end;
$$;

drop trigger if exists purchase_orders_guard on public.purchase_orders;
create trigger purchase_orders_guard
  before update on public.purchase_orders
  for each row execute function public.guard_purchase_order();


-- ---------------------------------------------------------------------------
-- Who can see and change what
-- ---------------------------------------------------------------------------

alter table public.purchase_orders enable row level security;
alter table public.purchase_order_lines enable row level security;

drop policy if exists "Purchasing staff can see orders" on public.purchase_orders;
create policy "Purchasing staff can see orders"
  on public.purchase_orders for select
  to authenticated
  using (public.has_permission('purchasing.manage') or public.has_permission('inventory.receive'));

drop policy if exists "Purchasing staff can start orders" on public.purchase_orders;
create policy "Purchasing staff can start orders"
  on public.purchase_orders for insert
  to authenticated
  with check (public.has_permission('purchasing.manage') and status = 'draft');

drop policy if exists "Purchasing staff can edit open orders" on public.purchase_orders;
create policy "Purchasing staff can edit open orders"
  on public.purchase_orders for update
  to authenticated
  using (public.has_permission('purchasing.manage') and status in ('draft', 'ordered', 'part_received'))
  with check (public.has_permission('purchasing.manage'));

drop policy if exists "Purchasing staff can discard drafts" on public.purchase_orders;
create policy "Purchasing staff can discard drafts"
  on public.purchase_orders for delete
  to authenticated
  using (public.has_permission('purchasing.manage') and status = 'draft');

drop policy if exists "Purchasing staff can see order lines" on public.purchase_order_lines;
create policy "Purchasing staff can see order lines"
  on public.purchase_order_lines for select
  to authenticated
  using (public.has_permission('purchasing.manage') or public.has_permission('inventory.receive'));

-- Lines can only be added, changed or removed while the order is a draft
drop policy if exists "Purchasing staff can add lines to drafts" on public.purchase_order_lines;
create policy "Purchasing staff can add lines to drafts"
  on public.purchase_order_lines for insert
  to authenticated
  with check (
    public.has_permission('purchasing.manage')
    and exists (select 1 from public.purchase_orders o where o.id = order_id and o.status = 'draft')
  );

drop policy if exists "Purchasing staff can edit lines on drafts" on public.purchase_order_lines;
create policy "Purchasing staff can edit lines on drafts"
  on public.purchase_order_lines for update
  to authenticated
  using (
    public.has_permission('purchasing.manage')
    and exists (select 1 from public.purchase_orders o where o.id = order_id and o.status = 'draft')
  )
  with check (
    exists (select 1 from public.purchase_orders o where o.id = order_id and o.status = 'draft')
  );

drop policy if exists "Purchasing staff can remove lines from drafts" on public.purchase_order_lines;
create policy "Purchasing staff can remove lines from drafts"
  on public.purchase_order_lines for delete
  to authenticated
  using (
    public.has_permission('purchasing.manage')
    and exists (select 1 from public.purchase_orders o where o.id = order_id and o.status = 'draft')
  );

revoke all on table public.purchase_orders, public.purchase_order_lines from anon, authenticated;
grant select, delete on table public.purchase_orders, public.purchase_order_lines to authenticated;
grant insert (supplier_id, expected_on, notes),
      update (supplier_id, expected_on, supplier_invoice_number, notes)
  on table public.purchase_orders to authenticated;
grant insert (order_id, product_id, quantity_ordered, unit_cost),
      update (quantity_ordered, unit_cost)
  on table public.purchase_order_lines to authenticated;

drop trigger if exists purchase_orders_audit on public.purchase_orders;
create trigger purchase_orders_audit
  after insert or update or delete on public.purchase_orders
  for each row execute function public.record_audit();


-- ---------------------------------------------------------------------------
-- put_into_stock(): the part of receiving shared by receive_stock() and
-- purchase order deliveries. Not callable from the browser; the callers
-- check permissions first.
-- ---------------------------------------------------------------------------

create or replace function public.put_into_stock(
  p_product_id      uuid,
  p_batch_number    text,
  p_expiry_date     date,
  p_quantity        integer,
  p_unit_cost       numeric,
  p_reason          text,
  p_note            text,
  p_reference_type  text default null,
  p_reference_id    text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_batch_number text := upper(btrim(p_batch_number));
  v_batch        public.stock_batches;
begin
  if v_batch_number is null or v_batch_number = '' then
    raise exception 'Enter the batch number from the pack.' using errcode = 'PT400';
  end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Enter how many units came in.' using errcode = 'PT400';
  end if;
  if p_expiry_date is null or p_expiry_date <= current_date then
    raise exception 'That batch has already expired, so it can''t go into stock.' using errcode = 'PT400';
  end if;
  if p_unit_cost is not null and p_unit_cost < 0 then
    raise exception 'The cost can''t be negative.' using errcode = 'PT400';
  end if;
  if not exists (select 1 from public.products p where p.id = p_product_id and not p.is_archived) then
    raise exception 'That product doesn''t exist or has been archived.' using errcode = 'PT400';
  end if;

  select * into v_batch from public.stock_batches b
  where b.product_id = p_product_id and b.batch_number = v_batch_number
  for update;

  if found then
    if v_batch.expiry_date <> p_expiry_date then
      raise exception 'Batch % is already recorded with expiry %. Check the pack.', v_batch_number, v_batch.expiry_date
        using errcode = 'PT400';
    end if;
    if v_batch.status <> 'active' then
      raise exception 'Batch % is %, so more of it can''t be added.', v_batch_number, v_batch.status
        using errcode = 'PT400';
    end if;
    update public.stock_batches b
    set quantity = b.quantity + p_quantity,
        unit_cost = coalesce(p_unit_cost, b.unit_cost)
    where b.id = v_batch.id;
  else
    insert into public.stock_batches (product_id, batch_number, expiry_date, quantity, unit_cost)
    values (p_product_id, v_batch_number, p_expiry_date, p_quantity, p_unit_cost)
    returning * into v_batch;
  end if;

  insert into public.stock_movements (batch_id, product_id, change, reason, note, reference_type, reference_id)
  values (v_batch.id, p_product_id, p_quantity, p_reason, nullif(btrim(p_note), ''), p_reference_type, p_reference_id);

  return v_batch.id;
end;
$$;

revoke all on function public.put_into_stock(uuid, text, date, integer, numeric, text, text, text, text)
  from public, anon, authenticated;

-- Same behaviour as before, now sharing the code above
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
begin
  if not public.has_permission('inventory.receive') then
    raise exception 'Your role can''t receive stock.' using errcode = 'PT403';
  end if;
  if reason not in ('received', 'opening') then
    raise exception 'Stock can only be received from a delivery or an opening count.' using errcode = 'PT400';
  end if;

  return public.put_into_stock(product_id, batch_number, expiry_date, quantity, unit_cost, reason, note);
end;
$$;


-- ---------------------------------------------------------------------------
-- Moving an order along
-- ---------------------------------------------------------------------------

create or replace function public.place_purchase_order(order_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.purchase_orders;
begin
  if not public.has_permission('purchasing.manage') then
    raise exception 'Your role can''t place orders.' using errcode = 'PT403';
  end if;

  select * into v_order from public.purchase_orders o where o.id = place_purchase_order.order_id for update;
  if not found then
    raise exception 'That order doesn''t exist.' using errcode = 'PT400';
  end if;
  if v_order.status <> 'draft' then
    raise exception 'This order has already been placed.' using errcode = 'PT400';
  end if;
  if not exists (select 1 from public.purchase_order_lines l where l.order_id = v_order.id) then
    raise exception 'Add at least one product before placing the order.' using errcode = 'PT400';
  end if;
  if not exists (select 1 from public.suppliers s where s.id = v_order.supplier_id and s.is_active) then
    raise exception 'This supplier has been switched off.' using errcode = 'PT400';
  end if;

  update public.purchase_orders o set status = 'ordered', ordered_at = now() where o.id = v_order.id;
end;
$$;

-- Cancelling is for orders where nothing has arrived. Once part of it has
-- come in, close it instead so the delivery stays on record.
create or replace function public.cancel_purchase_order(order_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.purchase_orders;
begin
  if not public.has_permission('purchasing.manage') then
    raise exception 'Your role can''t cancel orders.' using errcode = 'PT403';
  end if;

  select * into v_order from public.purchase_orders o where o.id = cancel_purchase_order.order_id for update;
  if not found then
    raise exception 'That order doesn''t exist.' using errcode = 'PT400';
  end if;
  if v_order.status not in ('draft', 'ordered') then
    raise exception 'Only orders where nothing has arrived yet can be cancelled.' using errcode = 'PT400';
  end if;

  update public.purchase_orders o set status = 'cancelled', finished_at = now() where o.id = v_order.id;
end;
$$;

create or replace function public.close_purchase_order(order_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.has_permission('purchasing.manage') then
    raise exception 'Your role can''t close orders.' using errcode = 'PT403';
  end if;

  update public.purchase_orders o
  set status = 'closed', finished_at = now()
  where o.id = close_purchase_order.order_id and o.status = 'part_received';

  if not found then
    raise exception 'Only part-delivered orders can be closed. Cancel it if nothing has arrived.' using errcode = 'PT400';
  end if;
end;
$$;

-- Records one delivery of one line: the stock goes into a batch, and the
-- order moves to part_received or received.
create or replace function public.receive_purchase_order_line(
  line_id       uuid,
  batch_number  text,
  expiry_date   date,
  quantity      integer,
  unit_cost     numeric default null,
  note          text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_line   public.purchase_order_lines;
  v_order  public.purchase_orders;
  v_batch  uuid;
begin
  if not public.has_permission('inventory.receive') then
    raise exception 'Your role can''t receive stock.' using errcode = 'PT403';
  end if;

  select * into v_line from public.purchase_order_lines l where l.id = receive_purchase_order_line.line_id for update;
  if not found then
    raise exception 'That order line doesn''t exist.' using errcode = 'PT400';
  end if;

  select * into v_order from public.purchase_orders o where o.id = v_line.order_id for update;
  if v_order.status not in ('ordered', 'part_received') then
    raise exception 'Order % is %, so nothing more can be received against it.', v_order.reference, v_order.status
      using errcode = 'PT400';
  end if;
  if quantity is null or quantity <= 0 then
    raise exception 'Enter how many units came in.' using errcode = 'PT400';
  end if;
  if quantity > v_line.quantity_ordered - v_line.quantity_received then
    raise exception 'Only % more of this were ordered.', v_line.quantity_ordered - v_line.quantity_received
      using errcode = 'PT400';
  end if;

  v_batch := public.put_into_stock(
    v_line.product_id, batch_number, expiry_date, quantity,
    coalesce(unit_cost, v_line.unit_cost), 'received', note,
    'purchase_order', v_order.id::text
  );

  update public.purchase_order_lines l
  set quantity_received = l.quantity_received + receive_purchase_order_line.quantity
  where l.id = v_line.id;

  update public.purchase_orders o
  set status = case
        when exists (
          select 1 from public.purchase_order_lines l
          where l.order_id = o.id and l.quantity_received < l.quantity_ordered
        ) then 'part_received'
        else 'received'
      end,
      finished_at = case
        when exists (
          select 1 from public.purchase_order_lines l
          where l.order_id = o.id and l.quantity_received < l.quantity_ordered
        ) then null
        else now()
      end
  where o.id = v_order.id;

  return v_batch;
end;
$$;


-- ---------------------------------------------------------------------------
-- What to order: tracked products at or below their reorder level, counting
-- what's already on the way, with the supplier and price last used.
-- ---------------------------------------------------------------------------

create or replace view public.reorder_suggestions
with (security_invoker = true)
as
with on_order as (
  select l.product_id, sum(l.quantity_ordered - l.quantity_received)::int as quantity
  from public.purchase_order_lines l
  join public.purchase_orders o on o.id = l.order_id
  where o.status in ('ordered', 'part_received')
  group by l.product_id
),
last_bought as (
  select distinct on (l.product_id) l.product_id, o.supplier_id, l.unit_cost
  from public.purchase_order_lines l
  join public.purchase_orders o on o.id = l.order_id
  where o.status in ('ordered', 'part_received', 'received', 'closed')
  order by l.product_id, o.ordered_at desc
)
select
  p.id as product_id,
  p.name as product_name,
  p.reorder_level,
  s.available,
  coalesce(oo.quantity, 0) as on_order,
  -- Enough to get back to twice the reorder level
  greatest(p.reorder_level * 2 - s.available - coalesce(oo.quantity, 0), 1) as suggested_quantity,
  lb.supplier_id as last_supplier_id,
  lb.unit_cost as last_unit_cost
from public.products p
join public.product_stock s on s.product_id = p.id
left join on_order oo on oo.product_id = p.id
left join last_bought lb on lb.product_id = p.id
where not p.is_archived
  and p.reorder_level > 0
  and s.available + coalesce(oo.quantity, 0) <= p.reorder_level;

grant select on public.reorder_suggestions to authenticated;
