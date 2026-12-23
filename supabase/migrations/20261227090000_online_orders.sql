-- Online orders, switched off until the pharmacy holds a PCN licence to
-- sell online.
--
-- Customers with an account can order general-sale and over-the-counter
-- products for collection or delivery, and pay when they get them. Nothing
-- that needs a pharmacist (pharmacy-only, prescription-only, controlled) can
-- be ordered online. Staff confirm each order, pack it and hand it over,
-- and handing it over records a sale through the same routine as the till,
-- so stock comes off the batch that expires first.
--
-- The switch lives in business_settings and can't be turned on until the
-- licence number is filled in.


-- ---------------------------------------------------------------------------
-- The switch
-- ---------------------------------------------------------------------------

alter table public.business_settings
  add column if not exists online_orders        boolean not null default false,
  add column if not exists online_licence_number text check (char_length(btrim(online_licence_number)) between 3 and 60);

grant update (online_orders, online_licence_number) on table public.business_settings to authenticated;

create or replace function public.business_settings_check_orders()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.online_orders and new.online_licence_number is null then
    raise exception 'Add the PCN licence number for online sales before switching orders on.' using errcode = 'PT400';
  end if;
  return new;
end;
$$;

revoke all on function public.business_settings_check_orders() from public, anon, authenticated;

drop trigger if exists business_settings_check_orders on public.business_settings;
create trigger business_settings_check_orders
  before update on public.business_settings
  for each row execute function public.business_settings_check_orders();

-- The website asks this before showing a basket. Visitors can't read the
-- settings table itself.
create or replace function public.online_orders_open()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce((select s.online_orders from public.business_settings s), false);
$$;

revoke all on function public.online_orders_open() from public;
grant execute on function public.online_orders_open() to anon, authenticated;


-- ---------------------------------------------------------------------------
-- Orders
-- ---------------------------------------------------------------------------

create table if not exists public.orders (
  id                uuid primary key default gen_random_uuid(),
  number            bigint generated always as identity,
  reference         text generated always as ('W-' || lpad(number::text, 6, '0')) stored,
  customer_id       uuid references public.customers (id) on delete set null,
  status            text not null default 'placed'
                      check (status in ('placed', 'confirmed', 'ready', 'out_for_delivery', 'completed', 'cancelled')),
  fulfilment        text not null check (fulfilment in ('pickup', 'delivery')),
  -- Copied from the customer at the time, so the order still makes sense
  -- if they change their details or delete their account
  full_name         text not null check (char_length(full_name) between 1 and 100),
  phone             text not null check (phone ~ '^\+?[0-9 ()-]{7,20}$'),
  delivery_address  text check (char_length(delivery_address) <= 500),
  notes             text check (char_length(notes) <= 500),
  subtotal          numeric(12, 2) not null check (subtotal >= 0),
  cancel_reason     text check (char_length(cancel_reason) <= 300),
  sale_id           uuid unique references public.sales (id) on delete restrict,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (number),
  check ((fulfilment = 'delivery') = (delivery_address is not null)),
  check ((status = 'completed') = (sale_id is not null)),
  check (status <> 'cancelled' or cancel_reason is not null),
  check (fulfilment = 'delivery' or status <> 'out_for_delivery')
);

create index if not exists orders_customer_idx on public.orders (customer_id, created_at desc);
create index if not exists orders_open_idx on public.orders (created_at) where status not in ('completed', 'cancelled');

create table if not exists public.order_items (
  id            uuid primary key default gen_random_uuid(),
  order_id      uuid not null references public.orders (id) on delete cascade,
  product_id    uuid not null references public.products (id) on delete restrict,
  product_name  text not null,
  quantity      integer not null check (quantity between 1 and 20),
  unit_price    numeric(12, 2) not null check (unit_price >= 0),
  unique (order_id, product_id)
);

create table if not exists public.order_events (
  id          bigint generated always as identity primary key,
  order_id    uuid not null references public.orders (id) on delete cascade,
  status      text not null,
  note        text check (char_length(note) <= 300),
  changed_by  uuid references auth.users (id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now()
);

create index if not exists order_events_order_idx on public.order_events (order_id, created_at);

alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.order_events enable row level security;

drop policy if exists "Customers see their orders, staff see all" on public.orders;
create policy "Customers see their orders, staff see all"
  on public.orders for select
  to authenticated
  using (customer_id = auth.uid() or public.has_permission('orders.view'));

drop policy if exists "Order lines follow their order" on public.order_items;
create policy "Order lines follow their order"
  on public.order_items for select
  to authenticated
  using (exists (select 1 from public.orders o
                 where o.id = order_id and (o.customer_id = auth.uid() or public.has_permission('orders.view'))));

drop policy if exists "Order history follows its order" on public.order_events;
create policy "Order history follows its order"
  on public.order_events for select
  to authenticated
  using (exists (select 1 from public.orders o
                 where o.id = order_id and (o.customer_id = auth.uid() or public.has_permission('orders.view'))));

-- Everything else goes through the functions below
revoke all on table public.orders, public.order_items, public.order_events from anon, authenticated;
grant select on table public.orders, public.order_items, public.order_events to authenticated;

drop trigger if exists orders_touch_updated_at on public.orders;
create trigger orders_touch_updated_at
  before update on public.orders
  for each row execute function public.touch_updated_at();

drop trigger if exists orders_audit on public.orders;
create trigger orders_audit
  after update or delete on public.orders
  for each row execute function public.record_audit();

alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('out_of_stock', 'low_stock', 'expiring', 'expired', 'prescriptions_waiting', 'orders_late', 'new_order'));


-- ---------------------------------------------------------------------------
-- place_order()
--
-- items: [{ "product_id": "...", "quantity": 2 }, ...]
-- Prices come from the catalogue, never the browser. Returns the reference.
-- ---------------------------------------------------------------------------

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
         s.available, s.is_tracked, sum(i.quantity)::int as quantity
  from jsonb_to_recordset(items) as i (product_id uuid, quantity integer)
  left join public.products p on p.id = i.product_id
  left join public.product_stock s on s.product_id = p.id
  group by p.id, p.name, p.price, p.classification, p.is_published, p.is_archived, p.in_stock, s.available, s.is_tracked;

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

revoke all on function public.place_order(jsonb, text, uuid, text) from public, anon;
grant execute on function public.place_order(jsonb, text, uuid, text) to authenticated;


-- ---------------------------------------------------------------------------
-- Moving an order along
--
-- placed -> confirmed -> ready -> (out_for_delivery) -> completed
-- Completed only happens through complete_order(), which records the sale.
-- ---------------------------------------------------------------------------

create or replace function public.update_order_status(order_id uuid, status text, note text default null)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders%rowtype;
  v_next  text := update_order_status.status;
begin
  if not public.has_permission('orders.manage') then
    raise exception 'Your role can''t change orders.' using errcode = 'PT403';
  end if;

  select * into v_order from public.orders o where o.id = update_order_status.order_id for update;
  if not found then
    raise exception 'That order doesn''t exist.' using errcode = 'PT400';
  end if;
  if v_order.status in ('completed', 'cancelled') then
    raise exception 'This order is already %.', v_order.status using errcode = 'PT400';
  end if;

  if v_next = 'cancelled' then
    if char_length(btrim(coalesce(note, ''))) < 3 then
      raise exception 'Say why the order is cancelled. The customer will see it.' using errcode = 'PT400';
    end if;
  elsif not (
       (v_order.status = 'placed' and v_next = 'confirmed')
    or (v_order.status = 'confirmed' and v_next = 'ready')
    or (v_order.status = 'ready' and v_next = 'out_for_delivery' and v_order.fulfilment = 'delivery')
  ) then
    raise exception 'An order can''t go from % to % that way.', v_order.status, coalesce(v_next, 'nothing') using errcode = 'PT400';
  end if;

  update public.orders o
  set status = v_next,
      cancel_reason = case when v_next = 'cancelled' then btrim(note) end
  where o.id = v_order.id;

  insert into public.order_events (order_id, status, note) values (v_order.id, v_next, nullif(btrim(note), ''));
end;
$$;

revoke all on function public.update_order_status(uuid, text, text) from public, anon;
grant execute on function public.update_order_status(uuid, text, text) to authenticated;

-- Customers can call off an order until it's been packed
create or replace function public.cancel_my_order(order_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders%rowtype;
begin
  select * into v_order from public.orders o
  where o.id = cancel_my_order.order_id and o.customer_id = auth.uid() and auth.uid() is not null
  for update;
  if not found then
    raise exception 'That order doesn''t exist.' using errcode = 'PT400';
  end if;
  if v_order.status not in ('placed', 'confirmed') then
    raise exception 'This order is already packed or on its way. Call us to change it.' using errcode = 'PT400';
  end if;

  update public.orders o set status = 'cancelled', cancel_reason = 'Cancelled by the customer' where o.id = v_order.id;
  insert into public.order_events (order_id, status, note) values (v_order.id, 'cancelled', 'Cancelled by the customer');
end;
$$;

revoke all on function public.cancel_my_order(uuid) from public, anon;
grant execute on function public.cancel_my_order(uuid) to authenticated;

-- Handed over and paid for: records the sale at today's prices and takes
-- the stock. The order's own prices are what the customer saw; staff confirm
-- any difference with them before handing over.
alter table public.sales add column if not exists order_id uuid unique references public.orders (id) on delete restrict;

create or replace function public.complete_order(
  order_id           uuid,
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
  v_order   public.orders%rowtype;
  v_sale_id uuid;
begin
  if not (public.has_permission('orders.manage') and public.has_permission('sales.create')) then
    raise exception 'Handing over an order takes payment, so it needs a role that can use the till.' using errcode = 'PT403';
  end if;

  select * into v_order from public.orders o where o.id = complete_order.order_id for update;
  if not found then
    raise exception 'That order doesn''t exist.' using errcode = 'PT400';
  end if;
  if v_order.status = 'completed' then
    return v_order.sale_id;
  end if;
  if v_order.status not in ('ready', 'out_for_delivery') then
    raise exception 'Pack the order and mark it ready first.' using errcode = 'PT400';
  end if;

  v_sale_id := public.record_sale(
    (select jsonb_agg(jsonb_build_object('product_id', i.product_id, 'quantity', i.quantity))
     from public.order_items i where i.order_id = v_order.id),
    payment_method, amount_paid, payment_reference, 0, null, client_key, null
  );

  update public.sales s set order_id = v_order.id where s.id = v_sale_id;
  update public.orders o set status = 'completed', sale_id = v_sale_id where o.id = v_order.id;
  insert into public.order_events (order_id, status, note)
  values (v_order.id, 'completed', case when v_order.fulfilment = 'delivery' then 'Delivered and paid' else 'Collected and paid' end);

  return v_sale_id;
end;
$$;

revoke all on function public.complete_order(uuid, text, numeric, text, uuid) from public, anon;
grant execute on function public.complete_order(uuid, text, numeric, text, uuid) to authenticated;
