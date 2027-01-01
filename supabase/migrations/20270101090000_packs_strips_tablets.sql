-- Selling by the pack, the strip or the tablet.
--
-- Until now a product was one thing with one price, so 10 capsules on a
-- prescription were charged as 10 packs. A product now says how many
-- pieces (tablets, capsules, sachets) are in a pack:
--
--   price            still the price of a whole pack, as on the website
--   units_per_pack   pieces in a pack; 1 for bottles, tubes and the like
--   unit_name        what one piece is called
--   unit_price       price of one piece; empty if packs are never split
--   strip_size       pieces in a strip, with strip_price for a whole one
--
-- Stock is counted in pieces. Costs, reorder levels, purchase orders and
-- website orders stay in packs. For a product with one piece per pack,
-- nothing changes.

alter table public.products
  add column if not exists units_per_pack  integer not null default 1,
  add column if not exists unit_name       text,
  add column if not exists unit_price      numeric(12, 2),
  add column if not exists strip_size      integer,
  add column if not exists strip_price     numeric(12, 2);

alter table public.products drop constraint if exists products_pack_contents;
alter table public.products add constraint products_pack_contents check (
  units_per_pack between 1 and 10000
  and (units_per_pack = 1) = (unit_name is null)
  and (unit_name is null or unit_name in ('tablet', 'capsule', 'sachet', 'ampoule', 'vial', 'suppository', 'piece'))
  and (unit_price is null or (unit_price >= 0 and units_per_pack > 1))
  and (strip_size is null) = (strip_price is null)
  and (strip_size is null or (strip_size > 1 and strip_size < units_per_pack
                              and units_per_pack % strip_size = 0 and strip_price >= 0))
);

-- unit_cost is what a pack cost. The pack size is kept with the batch, so
-- past costs stay right if the manufacturer changes the pack later.
alter table public.stock_batches
  add column if not exists units_per_pack integer not null default 1 check (units_per_pack >= 1);

-- How each line was sold: 2 strips of 10 is quantity 2, units_each 10.
-- unit_label is empty for a whole pack.
alter table public.sale_items
  add column if not exists units_each  integer not null default 1 check (units_each >= 1),
  add column if not exists unit_label  text check (char_length(unit_label) <= 40);

-- Read the contents from pack sizes already typed in, e.g. "28 tablets".
-- Only products with no stock counted yet, as theirs was counted in packs.
update public.products p
set units_per_pack = c.pieces,
    unit_name = case c.word when 'caplet' then 'tablet' when 'softgel' then 'capsule' else c.word end
from (
  select id, (m)[1]::int as pieces, (m)[2] as word
  from (select id, regexp_match(lower(pack_size), '^(\d{1,4}) (?:effervescent )?(tablet|caplet|capsule|softgel|sachet)s?\y') as m
        from public.products) found
  where m is not null
) c
where c.id = p.id and c.pieces > 1 and p.units_per_pack = 1
  and not exists (select 1 from public.stock_batches b where b.product_id = p.id);

-- Changing the pack contents would change what the stock count means
create or replace function public.guard_pack_contents()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.units_per_pack <> old.units_per_pack
     and exists (select 1 from public.stock_batches b where b.product_id = new.id and b.quantity > 0) then
    raise exception 'This product has stock, so the number in a pack can''t change. Take the stock out first, then count it back in.'
      using errcode = 'PT400';
  end if;
  return new;
end;
$$;

revoke all on function public.guard_pack_contents() from public, anon, authenticated;

drop trigger if exists products_guard_pack_contents on public.products;
create trigger products_guard_pack_contents
  before update of units_per_pack on public.products
  for each row execute function public.guard_pack_contents();

-- The price and size of one way of selling a product. No row if it isn't
-- sold that way.
create or replace function public.selling_option(p public.products, p_sold_as text)
returns table (units_each integer, price numeric, unit_label text)
language sql
immutable
set search_path = public, pg_temp
as $$
  select p.units_per_pack, p.price, null::text
  where p_sold_as = 'pack' and p.id is not null
  union all
  select p.strip_size, p.strip_price, 'strip of ' || p.strip_size
  where p_sold_as = 'strip' and p.strip_size is not null
  union all
  select 1, p.unit_price, p.unit_name
  where p_sold_as = 'unit' and p.unit_price is not null;
$$;

-- 34 tablets of a 12-pack with strips of 4 is 2 packs, 2 strips and 2 tablets
create or replace function public.split_into_packs(p_product_id uuid, p_quantity integer)
returns table (sold_as text, quantity integer)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_product public.products;
  v_left    integer := p_quantity;
begin
  select * into v_product from public.products p where p.id = p_product_id;

  if v_left >= v_product.units_per_pack and (v_product.price is not null or v_product.unit_price is null) then
    sold_as := 'pack';
    quantity := v_left / v_product.units_per_pack;
    v_left := v_left % v_product.units_per_pack;
    return next;
  end if;
  if v_product.strip_size is not null and v_left >= v_product.strip_size then
    sold_as := 'strip';
    quantity := v_left / v_product.strip_size;
    v_left := v_left % v_product.strip_size;
    return next;
  end if;
  if v_left > 0 and v_product.unit_price is not null then
    sold_as := 'unit';
    quantity := v_left;
    v_left := 0;
    return next;
  end if;

  if v_left > 0 then
    raise exception '% can''t be split into that amount. Dispense whole packs of %, or add a price for one % on the Products page.',
      v_product.name, v_product.units_per_pack, v_product.unit_name using errcode = 'PT400';
  end if;
end;
$$;

revoke all on function public.selling_option(public.products, text), public.split_into_packs(uuid, integer)
  from public, anon, authenticated;


-- ---------------------------------------------------------------------------
-- Receiving: put_into_stock() takes pieces and the cost of a pack.
-- Purchase orders stay in packs, since that's how wholesalers sell.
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
  v_per_pack     integer;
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
  select p.units_per_pack into v_per_pack from public.products p where p.id = p_product_id and not p.is_archived;
  if not found then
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
        unit_cost = coalesce(p_unit_cost, b.unit_cost),
        units_per_pack = v_per_pack
    where b.id = v_batch.id;
  else
    insert into public.stock_batches (product_id, batch_number, expiry_date, quantity, unit_cost, units_per_pack)
    values (p_product_id, v_batch_number, p_expiry_date, p_quantity, p_unit_cost, v_per_pack)
    returning * into v_batch;
  end if;

  insert into public.stock_movements (batch_id, product_id, change, reason, note, reference_type, reference_id)
  values (v_batch.id, p_product_id, p_quantity, p_reason, nullif(btrim(p_note), ''), p_reference_type, p_reference_id);

  return v_batch.id;
end;
$$;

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
  v_pieces integer;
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
    raise exception 'Enter how many packs came in.' using errcode = 'PT400';
  end if;
  if quantity > v_line.quantity_ordered - v_line.quantity_received then
    raise exception 'Only % more of this were ordered.', v_line.quantity_ordered - v_line.quantity_received
      using errcode = 'PT400';
  end if;

  select receive_purchase_order_line.quantity * p.units_per_pack into v_pieces
  from public.products p where p.id = v_line.product_id;

  v_batch := public.put_into_stock(
    v_line.product_id, batch_number, expiry_date, v_pieces,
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
-- Selling and dispensing
-- ---------------------------------------------------------------------------

create or replace function public.record_sale(
  items              jsonb,
  payment_method     text,
  amount_paid        numeric,
  payment_reference  text,
  discount           numeric,
  discount_reason    text,
  client_key         uuid,
  prescription_id    uuid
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
  -- Already recorded (a retry or a double click): hand back the same sale
  if client_key is not null then
    select s.id into v_existing from public.sales s
    where s.client_key = record_sale.client_key and s.sold_by = auth.uid();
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
    o.price,
    o.units_each,
    o.unit_label,
    p.classification,
    p.is_archived,
    p.vatable,
    i.prescription_item_id,
    sum(i.quantity)::int as quantity
  from jsonb_to_recordset(items) as i (product_id uuid, quantity integer, sold_as text, prescription_item_id uuid)
  left join public.products p on p.id = i.product_id
  left join lateral public.selling_option(p, coalesce(i.sold_as, 'pack')) o on true
  group by p.id, p.name, o.price, o.units_each, o.unit_label, p.classification, p.is_archived, p.vatable, i.prescription_item_id;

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
    if v_item.units_each is null then
      raise exception '% isn''t sold that way.', v_item.name using errcode = 'PT400';
    end if;
    if v_item.price is null then
      raise exception '% has no price yet. Add one on the Products page first.', v_item.name using errcode = 'PT400';
    end if;
    if v_item.classification = 'controlled' then
      raise exception '% is a controlled drug, which needs the controlled drugs register.', v_item.name using errcode = 'PT400';
    end if;
    if v_item.classification = 'pom' and record_sale.prescription_id is null then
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
    payment_method, amount_paid, change_given, payment_reference, client_key, prescription_id
  )
  values (
    v_sale_id, v_subtotal, v_discount,
    case when v_discount > 0 then btrim(discount_reason) end,
    case when v_discount > 0 then auth.uid() end,
    v_total,
    -- VAT shrinks with the discount, since the discount comes off the whole sale
    case when v_subtotal > 0 then round(v_line_vat * v_total / v_subtotal, 2) else 0 end,
    payment_method, v_paid, v_paid - v_total,
    nullif(btrim(payment_reference), ''), client_key, record_sale.prescription_id
  );

  for v_item in select * from basket order by name, units_each desc loop
    insert into public.sale_items
      (sale_id, product_id, product_name, quantity, unit_price, units_each, unit_label, line_total, vat_amount, prescription_item_id)
    values (
      v_sale_id, v_item.product_id, v_item.name, v_item.quantity, v_item.price, v_item.units_each, v_item.unit_label,
      v_item.price * v_item.quantity,
      case when v_item.vatable
        then round(v_item.price * v_item.quantity * v_vat_rate / (100 + v_vat_rate), 2) else 0 end,
      v_item.prescription_item_id
    )
    returning id into v_item_id;

    begin
      for v_taken in
        select * from public.take_stock(v_item.product_id, v_item.quantity * v_item.units_each,
          case when record_sale.prescription_id is null then 'sold' else 'dispensed' end, 'sale', v_sale_id::text)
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

create or replace function public.dispense_prescription(
  request_id         uuid,
  items              jsonb,
  payment_method     text,
  amount_paid        numeric default null,
  payment_reference  text default null,
  client_key         uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_request  public.prescription_requests;
  v_existing uuid;
  v_fills    integer;
  v_lines    jsonb;
  v_bad      record;
  v_sale_id  uuid;
begin
  if not public.has_permission('prescriptions.dispense') then
    raise exception 'Only a pharmacist can dispense.' using errcode = 'PT403';
  end if;

  if client_key is not null then
    select s.id into v_existing from public.sales s
    where s.client_key = dispense_prescription.client_key and s.sold_by = auth.uid();
    if found then
      return v_existing;
    end if;
  end if;

  select * into v_request from public.prescription_requests r where r.id = dispense_prescription.request_id for update;
  if not found then
    raise exception 'That prescription doesn''t exist.' using errcode = 'PT400';
  end if;
  if v_request.review <> 'approved' then
    raise exception 'A pharmacist has to approve this prescription before it''s dispensed.' using errcode = 'PT400';
  end if;
  if v_request.status = 'cancelled' then
    raise exception 'This request has been cancelled.' using errcode = 'PT400';
  end if;

  select count(*) into v_fills from public.dispensings d where d.request_id = v_request.id;
  if v_fills >= 1 + v_request.refills_allowed then
    raise exception 'This prescription has been dispensed % time(s) and has no refills left.', v_fills using errcode = 'PT400';
  end if;

  if items is null or jsonb_typeof(items) <> 'array' or jsonb_array_length(items) = 0 then
    raise exception 'Choose what''s being dispensed.' using errcode = 'PT400';
  end if;

  -- Every line has to be a medicine on this prescription, no more than prescribed
  for v_bad in
    select i.prescription_item_id, sum(i.quantity)::int as quantity, pi.id, pi.medicine, pi.quantity as prescribed
    from jsonb_to_recordset(items) as i (prescription_item_id uuid, quantity integer)
    left join public.prescription_items pi on pi.id = i.prescription_item_id and pi.request_id = v_request.id
    group by i.prescription_item_id, pi.id, pi.medicine, pi.quantity
  loop
    if v_bad.id is null then
      raise exception 'One of those medicines isn''t on this prescription.' using errcode = 'PT400';
    end if;
    if v_bad.quantity is null or v_bad.quantity < 1 or v_bad.quantity > v_bad.prescribed then
      raise exception 'Only % of % were prescribed.', v_bad.prescribed, v_bad.medicine using errcode = 'PT400';
    end if;
  end loop;

  -- Prescriptions count tablets; the sale charges whole packs first, then
  -- strips, then single tablets
  select jsonb_agg(jsonb_build_object(
    'product_id', i.product_id, 'quantity', o.quantity, 'sold_as', o.sold_as, 'prescription_item_id', i.id))
  into v_lines
  from (
    select pi.id, pi.product_id, sum(l.quantity)::int as quantity
    from jsonb_to_recordset(items) as l (prescription_item_id uuid, quantity integer)
    join public.prescription_items pi on pi.id = l.prescription_item_id
    group by pi.id, pi.product_id
  ) i
  cross join lateral public.split_into_packs(i.product_id, i.quantity) o;

  v_sale_id := public.record_sale(v_lines, payment_method, amount_paid, payment_reference, 0, null, client_key, v_request.id);

  insert into public.dispensings (request_id, sale_id, fill_number) values (v_request.id, v_sale_id, v_fills + 1);

  insert into public.prescription_request_events (request_id, status, changed_by, note)
  values (v_request.id, v_request.status, auth.uid(),
          case when v_fills = 0 then 'Dispensed' else 'Refill ' || v_fills || ' dispensed' end);

  if v_request.status in ('received', 'reviewing') then
    update public.prescription_requests r set status = 'ready' where r.id = v_request.id;
  end if;

  return v_sale_id;
end;
$$;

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
      v_left := v_line.qty_back * v_line.units_each;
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


-- ---------------------------------------------------------------------------
-- The website sells whole packs, so a few loose tablets don't count as
-- in stock there
-- ---------------------------------------------------------------------------

create or replace function public.refresh_product_availability(p_product_id uuid)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  update public.products p
  set in_stock = s.available >= p.units_per_pack
  from public.product_stock s
  where p.id = p_product_id and s.product_id = p.id and s.is_tracked
    and p.in_stock is distinct from (s.available >= p.units_per_pack);
$$;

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
  set in_stock = s.available >= p.units_per_pack
  from public.product_stock s
  where s.product_id = p.id and s.is_tracked and p.in_stock is distinct from (s.available >= p.units_per_pack);
  get diagnostics v_changed = row_count;
  return v_changed;
end;
$$;

create or replace function public.place_order(
  items       jsonb,
  fulfilment  text,
  address_id  uuid default null,
  notes       text default null
)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_customer  public.customers%rowtype;
  v_address   text;
  v_order_id  uuid := gen_random_uuid();
  v_subtotal  numeric := 0;
  v_item      record;
  v_reference text;
begin
  if not public.online_orders_open() then
    raise exception 'We''re not taking orders online yet. Call or visit us instead.' using errcode = 'PT400';
  end if;

  select * into v_customer from public.customers c where c.id = auth.uid();
  if not found then
    raise exception 'Log in to your account to order.' using errcode = 'PT403';
  end if;

  if (select count(*) from public.orders o
      where o.customer_id = v_customer.id and o.status not in ('completed', 'cancelled')) >= 3 then
    raise exception 'You already have three orders on the way. Wait for one to arrive, or call us.' using errcode = 'PT429';
  end if;
  if (select count(*) from public.orders o
      where o.customer_id = v_customer.id and o.created_at > now() - interval '1 day') >= 5 then
    raise exception 'That''s a lot of orders for one day. Please call us instead.' using errcode = 'PT429';
  end if;

  if fulfilment is null or fulfilment not in ('pickup', 'delivery') then
    raise exception 'Choose collection or delivery.' using errcode = 'PT400';
  end if;
  if fulfilment = 'delivery' then
    select a.address || coalesce(' (near ' || a.landmark || ')', '') || coalesce('. Phone: ' || a.phone, '')
      into v_address
    from public.customer_addresses a
    where a.id = address_id and a.customer_id = v_customer.id;
    if v_address is null then
      raise exception 'Choose one of your saved addresses for delivery.' using errcode = 'PT400';
    end if;
  end if;
  if char_length(coalesce(notes, '')) > 500 then
    raise exception 'Keep your note under 500 characters.' using errcode = 'PT400';
  end if;

  if items is null or jsonb_typeof(items) <> 'array' or jsonb_array_length(items) = 0 then
    raise exception 'Your basket is empty.' using errcode = 'PT400';
  end if;
  if jsonb_array_length(items) > 30 then
    raise exception 'That''s more than we can take in one online order. Call us for a large order.' using errcode = 'PT400';
  end if;

  drop table if exists order_basket;
  create temporary table order_basket on commit drop as
  select p.id as product_id, p.name, p.price, p.classification, p.is_published, p.is_archived, p.in_stock,
         s.available / p.units_per_pack as available, s.is_tracked, sum(i.quantity)::int as quantity
  from jsonb_to_recordset(items) as i (product_id uuid, quantity integer)
  left join public.products p on p.id = i.product_id
  left join public.product_stock s on s.product_id = p.id
  group by p.id, p.name, p.price, p.classification, p.is_published, p.is_archived, p.in_stock, s.available, s.is_tracked, p.units_per_pack;

  for v_item in select * from order_basket loop
    if v_item.product_id is null or not v_item.is_published or v_item.is_archived then
      raise exception 'Something in your basket is no longer available. Remove it and try again.' using errcode = 'PT400';
    end if;
    if v_item.classification not in ('general', 'otc') then
      raise exception '% needs a word with our pharmacist, so it can''t be ordered online. Ask us in store.', v_item.name
        using errcode = 'PT400';
    end if;
    if v_item.price is null then
      raise exception 'Ask us for the price of % before ordering it.', v_item.name using errcode = 'PT400';
    end if;
    if v_item.quantity is null or v_item.quantity < 1 or v_item.quantity > 20 then
      raise exception 'You can order between 1 and 20 of %.', v_item.name using errcode = 'PT400';
    end if;
    if not v_item.in_stock or (v_item.is_tracked and v_item.available < v_item.quantity) then
      raise exception 'We don''t have enough % in stock just now.', v_item.name using errcode = 'PT409';
    end if;
    v_subtotal := v_subtotal + v_item.price * v_item.quantity;
  end loop;

  insert into public.orders (id, customer_id, fulfilment, full_name, phone, delivery_address, notes, subtotal)
  values (v_order_id, v_customer.id, fulfilment, v_customer.full_name, v_customer.phone, v_address,
          nullif(btrim(notes), ''), v_subtotal)
  returning reference into v_reference;

  insert into public.order_items (order_id, product_id, product_name, quantity, unit_price)
  select v_order_id, b.product_id, b.name, b.quantity, b.price from order_basket b;

  insert into public.order_events (order_id, status, note) values (v_order_id, 'placed', 'Placed on the website');

  insert into public.notifications (kind, title, body, link, permission, dedupe_key)
  values ('new_order', 'New website order ' || v_reference,
          v_customer.full_name || ', ' || case when fulfilment = 'delivery' then 'for delivery' else 'to collect' end
            || ', ₦' || to_char(v_subtotal, 'FM999,999,990'),
          '/staff/orders/' || v_order_id, 'orders.view', 'order:' || v_order_id);

  return v_reference;
end;
$$;


-- ---------------------------------------------------------------------------
-- Alerts and reorder suggestions: the reorder level is in packs
-- ---------------------------------------------------------------------------

create or replace view public.stock_alerts
with (security_invoker = true)
as
select
  'out_of_stock'::text as kind,
  p.id as product_id,
  p.name as product_name,
  null::uuid as batch_id,
  null::text as batch_number,
  null::date as expiry_date,
  s.available as quantity
from public.products p
join public.product_stock s on s.product_id = p.id
where s.is_tracked and not p.is_archived and s.available = 0

union all

select 'low_stock', p.id, p.name, null, null, null, s.available
from public.products p
join public.product_stock s on s.product_id = p.id
where s.is_tracked and not p.is_archived and s.available > 0 and s.available <= p.reorder_level * p.units_per_pack

union all

select
  case when b.expiry_date <= current_date then 'expired' else 'expiring' end,
  p.id, p.name, b.id, b.batch_number, b.expiry_date, b.quantity
from public.stock_batches b
join public.products p on p.id = b.product_id
where b.quantity > 0 and b.status <> 'recalled' and b.expiry_date <= current_date + 90;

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
  greatest(p.reorder_level * 2 - s.available / p.units_per_pack - coalesce(oo.quantity, 0), 1) as suggested_quantity,
  lb.supplier_id as last_supplier_id,
  lb.unit_cost as last_unit_cost
from public.products p
join public.product_stock s on s.product_id = p.id
left join on_order oo on oo.product_id = p.id
left join last_bought lb on lb.product_id = p.id
where not p.is_archived
  and p.reorder_level > 0
  and s.available + coalesce(oo.quantity, 0) * p.units_per_pack <= p.reorder_level * p.units_per_pack;


-- ---------------------------------------------------------------------------
-- Reports. Quantities are in pieces; the page turns them into packs.
-- ---------------------------------------------------------------------------

create or replace function public.report_sales(from_date date, to_date date)
returns table (
  day             date,
  sales           integer,
  gross           numeric,
  discounts       numeric,
  takings         numeric,
  refunds         numeric,
  net             numeric,
  vat             numeric,
  cost            numeric,
  uncosted_items  integer,
  cash            numeric,
  card            numeric,
  transfer        numeric,
  dispensed       integer
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.check_report_range(from_date, to_date);

  return query
  with days as (
    select d::date as day from generate_series(from_date, to_date, interval '1 day') as d
  ),
  sold as (
    select
      public.lagos_day(s.created_at) as day,
      count(*)::int as sales,
      sum(s.subtotal) as gross,
      sum(s.discount) as discounts,
      sum(s.total) as takings,
      sum(s.vat_total) as vat,
      sum(s.total) filter (where s.payment_method = 'cash') as cash,
      sum(s.total) filter (where s.payment_method = 'card') as card,
      sum(s.total) filter (where s.payment_method = 'transfer') as transfer,
      count(*) filter (where s.prescription_id is not null)::int as dispensed
    from public.sales s
    where public.lagos_day(s.created_at) between from_date and to_date
    group by 1
  ),
  costs as (
    select
      public.lagos_day(s.created_at) as day,
      round(sum((sb.quantity - sb.quantity_returned) * coalesce(b.unit_cost, 0) / b.units_per_pack), 2) as cost,
      coalesce(sum(sb.quantity - sb.quantity_returned) filter (where b.unit_cost is null), 0)::int as uncosted
    from public.sales s
    join public.sale_items i on i.sale_id = s.id
    join public.sale_item_batches sb on sb.sale_item_id = i.id
    join public.stock_batches b on b.id = sb.batch_id
    where public.lagos_day(s.created_at) between from_date and to_date
    group by 1
  ),
  refunded as (
    select public.lagos_day(r.created_at) as day, sum(r.amount) as refunds
    from public.refunds r
    where public.lagos_day(r.created_at) between from_date and to_date
    group by 1
  )
  select
    d.day,
    coalesce(s.sales, 0),
    coalesce(s.gross, 0),
    coalesce(s.discounts, 0),
    coalesce(s.takings, 0),
    coalesce(r.refunds, 0),
    coalesce(s.takings, 0) - coalesce(r.refunds, 0),
    coalesce(s.vat, 0),
    coalesce(c.cost, 0),
    coalesce(c.uncosted, 0),
    coalesce(s.cash, 0),
    coalesce(s.card, 0),
    coalesce(s.transfer, 0),
    coalesce(s.dispensed, 0)
  from days d
  left join sold s on s.day = d.day
  left join costs c on c.day = d.day
  left join refunded r on r.day = d.day
  order by d.day;
end;
$$;

create or replace function public.report_products(from_date date, to_date date)
returns table (
  product_id    uuid,
  product_name  text,
  quantity      integer,
  dispensed     integer,
  revenue       numeric,
  cost          numeric,
  uncosted      integer
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.check_report_range(from_date, to_date);

  return query
  with lines as (
    select
      i.id,
      i.product_id,
      i.product_name,
      (i.quantity - i.quantity_refunded) * i.units_each as quantity,
      case when s.prescription_id is not null then (i.quantity - i.quantity_refunded) * i.units_each else 0 end as dispensed,
      case when s.subtotal > 0 then round(i.line_total * s.total / s.subtotal, 2) else 0 end
        - coalesce((select sum(ri.amount) from public.refund_items ri where ri.sale_item_id = i.id), 0) as revenue
    from public.sales s
    join public.sale_items i on i.sale_id = s.id
    where public.lagos_day(s.created_at) between from_date and to_date
  ),
  costs as (
    select
      sb.sale_item_id,
      round(sum((sb.quantity - sb.quantity_returned) * coalesce(b.unit_cost, 0) / b.units_per_pack), 2) as cost,
      coalesce(sum(sb.quantity - sb.quantity_returned) filter (where b.unit_cost is null), 0)::int as uncosted
    from public.sale_item_batches sb
    join public.stock_batches b on b.id = sb.batch_id
    where sb.sale_item_id in (select id from lines)
    group by sb.sale_item_id
  )
  select
    l.product_id,
    -- The name as sold; a product renamed since shows under its new name
    coalesce(p.name, min(l.product_name)),
    sum(l.quantity)::int,
    sum(l.dispensed)::int,
    sum(l.revenue),
    coalesce(sum(c.cost), 0),
    coalesce(sum(c.uncosted), 0)::int
  from lines l
  left join costs c on c.sale_item_id = l.id
  left join public.products p on p.id = l.product_id
  group by l.product_id, p.name
  order by sum(l.revenue) desc, 2;
end;
$$;

create or replace function public.report_stock_value()
returns table (
  product_id     uuid,
  product_name   text,
  available      integer,
  cost_value     numeric,
  retail_value   numeric,
  uncosted       integer,
  next_expiry    date
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.has_permission('reports.view') then
    raise exception 'Your role can''t see reports.' using errcode = 'PT403';
  end if;

  return query
  select
    p.id,
    p.name,
    sum(b.quantity)::int,
    round(sum(b.quantity * coalesce(b.unit_cost, 0) / b.units_per_pack), 2),
    case when p.price is null then null else round(sum(b.quantity) * p.price / p.units_per_pack, 2) end,
    coalesce(sum(b.quantity) filter (where b.unit_cost is null), 0)::int,
    min(b.expiry_date)
  from public.stock_batches b
  join public.products p on p.id = b.product_id
  where b.status = 'active' and b.quantity > 0 and b.expiry_date > current_date
  group by p.id, p.name, p.price, p.units_per_pack
  order by 4 desc, 2;
end;
$$;
