-- Refunds against till sales.
--
-- Only someone with sales.refund (managers, admins) can give one, and a
-- reason is always recorded. The money goes back the way it was paid.
-- Returned medicines don't go back on the shelf unless the person giving
-- the refund says they're sealed and fit to sell; then they return to the
-- batch they came from.

create table if not exists public.refunds (
  id           uuid primary key default gen_random_uuid(),
  number       bigint generated always as identity,
  reference    text generated always as ('RF-' || lpad(number::text, 5, '0')) stored,
  sale_id      uuid not null references public.sales (id) on delete restrict,
  amount       numeric(12, 2) not null check (amount >= 0),
  method       text not null check (method in ('cash', 'card', 'transfer')),
  reason       text not null check (char_length(reason) between 3 and 300),
  restocked    boolean not null default false,
  refunded_by  uuid references auth.users (id) on delete set null default auth.uid(),
  created_at   timestamptz not null default now(),
  unique (number)
);

create index if not exists refunds_sale_idx on public.refunds (sale_id);
create index if not exists refunds_created_idx on public.refunds (created_at desc);

create table if not exists public.refund_items (
  id            uuid primary key default gen_random_uuid(),
  refund_id     uuid not null references public.refunds (id) on delete restrict,
  sale_item_id  uuid not null references public.sale_items (id) on delete restrict,
  quantity      integer not null check (quantity > 0),
  amount        numeric(12, 2) not null check (amount >= 0)
);

create index if not exists refund_items_refund_idx on public.refund_items (refund_id);

alter table public.refunds enable row level security;
alter table public.refund_items enable row level security;

-- Anyone who can see the sale can see what was refunded on it
drop policy if exists "Till staff can see refunds" on public.refunds;
create policy "Till staff can see refunds"
  on public.refunds for select
  to authenticated
  using (exists (select 1 from public.sales s where s.id = sale_id));

drop policy if exists "Till staff can see refunded items" on public.refund_items;
create policy "Till staff can see refunded items"
  on public.refund_items for select
  to authenticated
  using (exists (select 1 from public.refunds r where r.id = refund_id));

revoke all on table public.refunds, public.refund_items from anon, authenticated;
grant select on table public.refunds, public.refund_items to authenticated;


-- ---------------------------------------------------------------------------
-- refund_sale()
--
-- items: [{ "sale_item_id": "...", "quantity": 1 }, ...]
-- Each line is refunded at what the customer actually paid for it, so a
-- discount on the sale is taken off the refund in proportion.
-- ---------------------------------------------------------------------------

create or replace function public.refund_sale(
  sale_id  uuid,
  items    jsonb,
  reason   text,
  restock  boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sale        public.sales;
  v_refund_id   uuid := gen_random_uuid();
  v_amount      numeric := 0;
  v_line        record;
  v_line_amount numeric;
  v_batch       record;
  v_left        integer;
  v_back        integer;
begin
  if not public.has_permission('sales.refund') then
    raise exception 'Your role can''t give refunds. Ask a manager.' using errcode = 'PT403';
  end if;

  select * into v_sale from public.sales s where s.id = refund_sale.sale_id for update;
  if not found then
    raise exception 'That sale doesn''t exist.' using errcode = 'PT400';
  end if;
  if v_sale.status = 'refunded' then
    raise exception 'Sale % has already been refunded in full.', v_sale.reference using errcode = 'PT400';
  end if;
  if char_length(btrim(coalesce(reason, ''))) < 3 then
    raise exception 'Say why the refund was given.' using errcode = 'PT400';
  end if;
  if items is null or jsonb_typeof(items) <> 'array' or jsonb_array_length(items) = 0 then
    raise exception 'Choose what''s being returned.' using errcode = 'PT400';
  end if;

  insert into public.refunds (id, sale_id, amount, method, reason, restocked)
  values (v_refund_id, v_sale.id, 0, v_sale.payment_method, btrim(reason), coalesce(restock, false));

  for v_line in
    select si.*, sum(i.quantity)::int as qty_back
    from jsonb_to_recordset(items) as i (sale_item_id uuid, quantity integer)
    left join public.sale_items si on si.id = i.sale_item_id and si.sale_id = v_sale.id
    group by si.id
  loop
    if v_line.id is null then
      raise exception 'One of those items isn''t on this sale.' using errcode = 'PT400';
    end if;
    if v_line.qty_back is null or v_line.qty_back < 1 then
      raise exception 'Check the quantity for %.', v_line.product_name using errcode = 'PT400';
    end if;
    if v_line.qty_back > v_line.quantity - v_line.quantity_refunded then
      raise exception 'Only % of % can still be refunded.', v_line.quantity - v_line.quantity_refunded, v_line.product_name
        using errcode = 'PT400';
    end if;

    v_line_amount := case when v_sale.subtotal > 0
      then round(v_line.unit_price * v_line.qty_back * v_sale.total / v_sale.subtotal, 2) else 0 end;
    v_amount := v_amount + v_line_amount;

    insert into public.refund_items (refund_id, sale_item_id, quantity, amount)
    values (v_refund_id, v_line.id, v_line.qty_back, v_line_amount);

    update public.sale_items si set quantity_refunded = si.quantity_refunded + v_line.qty_back where si.id = v_line.id;

    if restock then
      v_left := v_line.qty_back;
      -- Back into the batches it came from, latest expiry first
      for v_batch in
        select sb.id as link_id, sb.quantity - sb.quantity_returned as returnable,
               b.id as batch_id, b.batch_number, b.status, b.expiry_date
        from public.sale_item_batches sb
        join public.stock_batches b on b.id = sb.batch_id
        where sb.sale_item_id = v_line.id and sb.quantity > sb.quantity_returned
        order by b.expiry_date desc
        for update of sb, b
      loop
        exit when v_left = 0;
        if v_batch.status <> 'active' or v_batch.expiry_date <= current_date then
          raise exception 'Batch % of % has expired or been taken off sale, so it can''t go back on the shelf. Refund it without restocking.',
            v_batch.batch_number, v_line.product_name using errcode = 'PT400';
        end if;
        v_back := least(v_left, v_batch.returnable);

        update public.sale_item_batches sb set quantity_returned = sb.quantity_returned + v_back where sb.id = v_batch.link_id;
        update public.stock_batches b set quantity = b.quantity + v_back where b.id = v_batch.batch_id;
        insert into public.stock_movements (batch_id, product_id, change, reason, reference_type, reference_id)
        values (v_batch.batch_id, v_line.product_id, v_back, 'returned', 'refund', v_refund_id::text);

        v_left := v_left - v_back;
      end loop;
    end if;
  end loop;

  -- The last refund on a sale gives back exactly what's left, so rounding
  -- each line can't add up to more than the customer paid
  if not exists (select 1 from public.sale_items si where si.sale_id = v_sale.id and si.quantity_refunded < si.quantity) then
    v_amount := v_sale.total - coalesce((select sum(r.amount) from public.refunds r where r.sale_id = v_sale.id), 0);
    update public.sales s set status = 'refunded' where s.id = v_sale.id;
  else
    update public.sales s set status = 'part_refunded' where s.id = v_sale.id;
  end if;

  update public.refunds r set amount = v_amount where r.id = v_refund_id;

  return v_refund_id;
end;
$$;

revoke all on function public.refund_sale(uuid, jsonb, text, boolean) from public, anon;
grant execute on function public.refund_sale(uuid, jsonb, text, boolean) to authenticated;
