-- Dispensing against an approved prescription.
--
-- Dispensing is a sale like any other, so the money shows up in the day's
-- takings and refunds work the same way, but it can include
-- prescription-only medicines, takes stock as "dispensed", and is tied to
-- the prescription and the medicines on it. Each time a prescription is
-- dispensed counts as one fill: the first is the original and the rest
-- are refills, up to what the prescriber allowed.
--
-- Only pharmacists (prescriptions.dispense) can dispense.

alter table public.sales
  add column if not exists prescription_id uuid references public.prescription_requests (id) on delete set null;
alter table public.sale_items
  add column if not exists prescription_item_id uuid references public.prescription_items (id) on delete set null;

create index if not exists sales_prescription_idx on public.sales (prescription_id) where prescription_id is not null;

create table if not exists public.dispensings (
  id            uuid primary key default gen_random_uuid(),
  request_id    uuid not null references public.prescription_requests (id) on delete cascade,
  sale_id       uuid not null unique references public.sales (id) on delete restrict,
  -- 1 for the original, 2 for the first refill, and so on
  fill_number   integer not null check (fill_number >= 1),
  dispensed_by  uuid references auth.users (id) on delete set null default auth.uid(),
  created_at    timestamptz not null default now(),
  unique (request_id, fill_number)
);

alter table public.dispensings enable row level security;

drop policy if exists "Prescription staff can see dispensings" on public.dispensings;
create policy "Prescription staff can see dispensings"
  on public.dispensings for select
  to authenticated
  using (public.has_permission('prescriptions.view'));

revoke all on table public.dispensings from anon, authenticated;
grant select on table public.dispensings to authenticated;


-- ---------------------------------------------------------------------------
-- record_sale(): what complete_sale() did, shared with dispensing. Not
-- callable from the browser; the two callers check permissions first.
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
    p.price,
    p.classification,
    p.is_archived,
    p.vatable,
    i.prescription_item_id,
    sum(i.quantity)::int as quantity
  from jsonb_to_recordset(items) as i (product_id uuid, quantity integer, prescription_item_id uuid)
  left join public.products p on p.id = i.product_id
  group by p.id, p.name, p.price, p.classification, p.is_archived, p.vatable, i.prescription_item_id;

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

  for v_item in select * from basket order by name loop
    insert into public.sale_items
      (sale_id, product_id, product_name, quantity, unit_price, line_total, vat_amount, prescription_item_id)
    values (
      v_sale_id, v_item.product_id, v_item.name, v_item.quantity, v_item.price, v_item.price * v_item.quantity,
      case when v_item.vatable
        then round(v_item.price * v_item.quantity * v_vat_rate / (100 + v_vat_rate), 2) else 0 end,
      v_item.prescription_item_id
    )
    returning id into v_item_id;

    begin
      for v_taken in
        select * from public.take_stock(v_item.product_id, v_item.quantity,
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


revoke all on function public.record_sale(jsonb, text, numeric, text, numeric, text, uuid, uuid) from public, anon, authenticated;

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
begin
  if not public.has_permission('sales.create') then
    raise exception 'Your role can''t use the till.' using errcode = 'PT403';
  end if;

  -- The till never dispenses, whatever the browser sends
  return public.record_sale(
    (select coalesce(jsonb_agg(line - 'prescription_item_id'), '[]'::jsonb) from jsonb_array_elements(items) as line),
    payment_method, amount_paid, payment_reference, discount, discount_reason, client_key, null
  );
end;
$$;


-- ---------------------------------------------------------------------------
-- dispense_prescription()
--
-- items: [{ "prescription_item_id": "...", "quantity": 30 }, ...]
-- Less than the prescribed quantity can be dispensed, e.g. when stock is
-- short; the rest would be a new fill.
-- ---------------------------------------------------------------------------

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

  select jsonb_agg(jsonb_build_object('product_id', pi.product_id, 'quantity', i.quantity, 'prescription_item_id', pi.id))
  into v_lines
  from jsonb_to_recordset(items) as i (prescription_item_id uuid, quantity integer)
  join public.prescription_items pi on pi.id = i.prescription_item_id;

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

revoke all on function public.complete_sale(jsonb, text, numeric, text, numeric, text, uuid) from public, anon;
grant execute on function public.complete_sale(jsonb, text, numeric, text, numeric, text, uuid) to authenticated;
revoke all on function public.dispense_prescription(uuid, jsonb, text, numeric, text, uuid) from public, anon;
grant execute on function public.dispense_prescription(uuid, jsonb, text, numeric, text, uuid) to authenticated;
