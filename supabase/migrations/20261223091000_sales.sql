-- Sales at the till.
--
-- The browser sends only what's in the basket (products and quantities)
-- and how the customer paid. complete_sale() looks up the prices itself,
-- takes the stock first-expiry-first-out and writes the sale in one
-- transaction, so a sale either goes through with its stock change or
-- not at all. Nobody writes to these tables directly.
--
-- Prescription-only and controlled medicines can't be sold at the till:
-- they're dispensed against a prescription. Pharmacy-only medicines need
-- a pharmacist to ring them up.


-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table if not exists public.sales (
  id                 uuid primary key default gen_random_uuid(),
  number             bigint generated always as identity,
  reference          text generated always as ('S-' || lpad(number::text, 6, '0')) stored,
  status             text not null default 'completed' check (status in ('completed', 'part_refunded', 'refunded')),
  subtotal           numeric(12, 2) not null check (subtotal >= 0),
  discount           numeric(12, 2) not null default 0 check (discount >= 0 and discount <= subtotal),
  discount_reason    text check (char_length(discount_reason) <= 200),
  discount_by        uuid references auth.users (id) on delete set null,
  total              numeric(12, 2) not null check (total = subtotal - discount),
  -- The VAT included in the total, for the receipt and the accounts
  vat_total          numeric(12, 2) not null default 0 check (vat_total >= 0),
  payment_method     text not null check (payment_method in ('cash', 'card', 'transfer')),
  amount_paid        numeric(12, 2) not null check (amount_paid >= total),
  change_given       numeric(12, 2) not null default 0 check (change_given = amount_paid - total),
  payment_reference  text check (char_length(payment_reference) <= 80),
  -- Sent by the till with each sale, so a double click or a retry after a
  -- dropped connection can't record the same sale twice
  client_key         uuid unique,
  sold_by            uuid references auth.users (id) on delete set null default auth.uid(),
  created_at         timestamptz not null default now(),
  unique (number)
);

create index if not exists sales_created_idx on public.sales (created_at desc);
create index if not exists sales_sold_by_idx on public.sales (sold_by, created_at desc);

create table if not exists public.sale_items (
  id                 uuid primary key default gen_random_uuid(),
  sale_id            uuid not null references public.sales (id) on delete restrict,
  product_id         uuid not null references public.products (id) on delete restrict,
  -- As it was called when sold, so old receipts read the same after a rename
  product_name       text not null,
  quantity           integer not null check (quantity > 0),
  unit_price         numeric(12, 2) not null check (unit_price >= 0),
  line_total         numeric(12, 2) not null check (line_total = unit_price * quantity),
  vat_amount         numeric(12, 2) not null default 0 check (vat_amount >= 0),
  quantity_refunded  integer not null default 0 check (quantity_refunded between 0 and quantity)
);

create index if not exists sale_items_sale_idx on public.sale_items (sale_id);
create index if not exists sale_items_product_idx on public.sale_items (product_id);

-- Which batches each line came from, for recalls and for putting returned
-- stock back where it came from
create table if not exists public.sale_item_batches (
  id                 bigint generated always as identity primary key,
  sale_item_id       uuid not null references public.sale_items (id) on delete restrict,
  batch_id           uuid not null references public.stock_batches (id) on delete restrict,
  quantity           integer not null check (quantity > 0),
  quantity_returned  integer not null default 0 check (quantity_returned between 0 and quantity)
);

create index if not exists sale_item_batches_item_idx on public.sale_item_batches (sale_item_id);
create index if not exists sale_item_batches_batch_idx on public.sale_item_batches (batch_id);


-- ---------------------------------------------------------------------------
-- Who can see what. Managers see every sale; everyone else at the till
-- sees the ones they rang up.
-- ---------------------------------------------------------------------------

create or replace function public.can_see_sale(p_sold_by uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.has_permission('sales.refund')
      or public.has_permission('reports.view')
      or (public.has_permission('sales.create') and p_sold_by = auth.uid());
$$;

alter table public.sales enable row level security;
alter table public.sale_items enable row level security;
alter table public.sale_item_batches enable row level security;

drop policy if exists "Till staff can see sales" on public.sales;
create policy "Till staff can see sales"
  on public.sales for select
  to authenticated
  using (public.can_see_sale(sold_by));

drop policy if exists "Till staff can see sale items" on public.sale_items;
create policy "Till staff can see sale items"
  on public.sale_items for select
  to authenticated
  using (exists (select 1 from public.sales s where s.id = sale_id));

drop policy if exists "Till staff can see which batches were sold" on public.sale_item_batches;
create policy "Till staff can see which batches were sold"
  on public.sale_item_batches for select
  to authenticated
  using (exists (select 1 from public.sale_items i where i.id = sale_item_id));

revoke all on table public.sales, public.sale_items, public.sale_item_batches from anon, authenticated;
grant select on table public.sales, public.sale_items, public.sale_item_batches to authenticated;


-- ---------------------------------------------------------------------------
-- complete_sale()
--
-- items: [{ "product_id": "...", "quantity": 2 }, ...]
-- amount_paid is what the customer handed over for cash; card and transfer
-- payments are taken as the exact total.
-- ---------------------------------------------------------------------------

create or replace function public.complete_sale(
  items              jsonb,
  payment_method     text,
  amount_paid        numeric default null,
  payment_reference  text default null,
  discount           numeric default 0,
  discount_reason    text default null,
  client_key         uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sale_id    uuid := gen_random_uuid();
  v_vat_rate   numeric;
  v_subtotal   numeric := 0;
  v_line_vat   numeric := 0;
  v_discount   numeric := coalesce(discount, 0);
  v_total      numeric;
  v_paid       numeric;
  v_existing   uuid;
  v_item       record;
  v_item_id    uuid;
  v_taken      record;
begin
  if not public.has_permission('sales.create') then
    raise exception 'Your role can''t use the till.' using errcode = 'PT403';
  end if;

  -- Already recorded (a retry or a double click): hand back the same sale
  if client_key is not null then
    select s.id into v_existing from public.sales s
    where s.client_key = complete_sale.client_key and s.sold_by = auth.uid();
    if found then
      return v_existing;
    end if;
  end if;

  if payment_method is null or payment_method not in ('cash', 'card', 'transfer') then
    raise exception 'Choose how the customer paid.' using errcode = 'PT400';
  end if;
  if items is null or jsonb_typeof(items) <> 'array' or jsonb_array_length(items) = 0 then
    raise exception 'The basket is empty.' using errcode = 'PT400';
  end if;
  if jsonb_array_length(items) > 100 then
    raise exception 'That''s too many lines for one sale. Split it in two.' using errcode = 'PT400';
  end if;

  select s.vat_rate into v_vat_rate from public.business_settings s;
  v_vat_rate := coalesce(v_vat_rate, 0);

  -- The basket, one row per product, with prices from the catalogue
  drop table if exists basket;
  create temporary table basket on commit drop as
  select
    p.id as product_id,
    p.name,
    p.price,
    p.classification,
    p.is_archived,
    p.vatable,
    sum(i.quantity)::int as quantity
  from jsonb_to_recordset(items) as i (product_id uuid, quantity integer)
  left join public.products p on p.id = i.product_id
  group by p.id, p.name, p.price, p.classification, p.is_archived, p.vatable;

  for v_item in select * from basket loop
    if v_item.product_id is null then
      raise exception 'One of the products in the basket no longer exists.' using errcode = 'PT400';
    end if;
    if v_item.quantity is null or v_item.quantity < 1 or v_item.quantity > 1000 then
      raise exception 'Check the quantity for %.', v_item.name using errcode = 'PT400';
    end if;
    if v_item.is_archived then
      raise exception '% has been archived and can''t be sold.', v_item.name using errcode = 'PT400';
    end if;
    if v_item.price is null then
      raise exception '% has no price yet. Add one on the Products page first.', v_item.name using errcode = 'PT400';
    end if;
    if v_item.classification in ('pom', 'controlled') then
      raise exception '% is prescription-only, so it has to be dispensed against a prescription.', v_item.name
        using errcode = 'PT400';
    end if;
    if v_item.classification = 'pharmacy_only' and not public.has_permission('prescriptions.verify') then
      raise exception '% is a pharmacy-only medicine. Ask a pharmacist to sell it.', v_item.name using errcode = 'PT403';
    end if;

    v_subtotal := v_subtotal + v_item.price * v_item.quantity;
    if v_item.vatable then
      v_line_vat := v_line_vat + round(v_item.price * v_item.quantity * v_vat_rate / (100 + v_vat_rate), 2);
    end if;
  end loop;

  if v_discount < 0 or v_discount > v_subtotal then
    raise exception 'The discount can''t be more than the sale.' using errcode = 'PT400';
  end if;
  if v_discount > 0 then
    if not public.has_permission('sales.discount') then
      raise exception 'Your role can''t give discounts. Ask a manager.' using errcode = 'PT403';
    end if;
    if char_length(btrim(coalesce(discount_reason, ''))) < 3 then
      raise exception 'Say why the discount was given.' using errcode = 'PT400';
    end if;
  end if;

  v_total := v_subtotal - v_discount;

  if payment_method = 'cash' then
    v_paid := coalesce(amount_paid, v_total);
    if v_paid < v_total then
      raise exception 'The cash handed over is less than the total.' using errcode = 'PT400';
    end if;
  else
    v_paid := v_total;
  end if;

  insert into public.sales (
    id, subtotal, discount, discount_reason, discount_by, total, vat_total,
    payment_method, amount_paid, change_given, payment_reference, client_key
  )
  values (
    v_sale_id, v_subtotal, v_discount,
    case when v_discount > 0 then btrim(discount_reason) end,
    case when v_discount > 0 then auth.uid() end,
    v_total,
    -- VAT shrinks with the discount, since the discount comes off the whole sale
    case when v_subtotal > 0 then round(v_line_vat * v_total / v_subtotal, 2) else 0 end,
    payment_method, v_paid, v_paid - v_total,
    nullif(btrim(payment_reference), ''), client_key
  );

  for v_item in select * from basket order by name loop
    insert into public.sale_items (sale_id, product_id, product_name, quantity, unit_price, line_total, vat_amount)
    values (
      v_sale_id, v_item.product_id, v_item.name, v_item.quantity, v_item.price, v_item.price * v_item.quantity,
      case when v_item.vatable
        then round(v_item.price * v_item.quantity * v_vat_rate / (100 + v_vat_rate), 2) else 0 end
    )
    returning id into v_item_id;

    begin
      for v_taken in
        select * from public.take_stock(v_item.product_id, v_item.quantity, 'sold', 'sale', v_sale_id::text)
      loop
        insert into public.sale_item_batches (sale_item_id, batch_id, quantity)
        values (v_item_id, v_taken.batch_id, v_taken.quantity);
      end loop;
    exception when sqlstate 'PT409' then
      raise exception 'There isn''t enough % in stock for this sale.', v_item.name using errcode = 'PT409';
    end;
  end loop;

  return v_sale_id;
end;
$$;

revoke all on function public.can_see_sale(uuid) from public, anon;
grant execute on function public.can_see_sale(uuid) to authenticated;
revoke all on function public.complete_sale(jsonb, text, numeric, text, numeric, text, uuid) from public, anon;
grant execute on function public.complete_sale(jsonb, text, numeric, text, numeric, text, uuid) to authenticated;
