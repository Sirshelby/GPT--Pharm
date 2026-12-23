-- Customer accounts.
--
-- Customers sign up through Supabase Auth like staff do, but they're a
-- separate kind of user: a row in customers, not staff_members. Being
-- logged in as a customer gives no access to anything staff can see; the
-- staff policies all check has_permission(), which a customer never has.
--
-- A customer can keep their details and delivery addresses, see the
-- prescription requests they've sent while logged in, and delete their
-- account. Staff with customers.view see customers and their history, and
-- those with customers.manage can keep notes on them.


-- ---------------------------------------------------------------------------
-- Profiles
-- ---------------------------------------------------------------------------

create table if not exists public.customers (
  id                    uuid primary key references auth.users (id) on delete cascade default auth.uid(),
  full_name             text not null check (char_length(btrim(full_name)) between 1 and 100),
  phone                 text not null check (phone ~ '^\+?[0-9 ()-]{7,20}$'),
  date_of_birth         date check (date_of_birth > '1900-01-01' and date_of_birth <= current_date),
  -- Health products and offers by email; off unless they tick it
  marketing_consent     boolean not null default false,
  marketing_consent_at  timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

create index if not exists customers_phone_idx on public.customers (public.phone_key(phone));
create index if not exists customers_name_idx on public.customers (lower(full_name));

alter table public.customers enable row level security;

drop policy if exists "Customers see themselves, staff see customers" on public.customers;
create policy "Customers see themselves, staff see customers"
  on public.customers for select
  to authenticated
  using (id = auth.uid() or public.has_permission('customers.view'));

drop policy if exists "Customers create their own profile" on public.customers;
create policy "Customers create their own profile"
  on public.customers for insert
  to authenticated
  with check (id = auth.uid());

drop policy if exists "Customers and staff update profiles" on public.customers;
create policy "Customers and staff update profiles"
  on public.customers for update
  to authenticated
  using (id = auth.uid() or public.has_permission('customers.manage'))
  with check (id = auth.uid() or public.has_permission('customers.manage'));

revoke all on table public.customers from anon, authenticated;
grant select on table public.customers to authenticated;
grant insert (full_name, phone, date_of_birth, marketing_consent),
      update (full_name, phone, date_of_birth, marketing_consent)
  on table public.customers to authenticated;

-- Keeps the tidy-ups and the consent date in one place
create or replace function public.customers_before_write()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.full_name := btrim(regexp_replace(new.full_name, '\s+', ' ', 'g'));
  new.phone := btrim(new.phone);
  new.updated_at := now();
  if tg_op = 'INSERT' or new.marketing_consent is distinct from old.marketing_consent then
    new.marketing_consent_at := case when new.marketing_consent then now() end;
  end if;
  -- Only the customer can opt themselves in
  if new.marketing_consent and new.id is distinct from auth.uid()
     and (tg_op = 'INSERT' or not old.marketing_consent) then
    raise exception 'Only the customer can sign up for emails.' using errcode = 'PT403';
  end if;
  return new;
end;
$$;

revoke all on function public.customers_before_write() from public, anon, authenticated;

drop trigger if exists customers_before_write on public.customers;
create trigger customers_before_write
  before insert or update on public.customers
  for each row execute function public.customers_before_write();

drop trigger if exists customers_audit on public.customers;
create trigger customers_audit
  after update or delete on public.customers
  for each row execute function public.record_audit();


-- ---------------------------------------------------------------------------
-- Delivery addresses
-- ---------------------------------------------------------------------------

create table if not exists public.customer_addresses (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid not null references public.customers (id) on delete cascade default auth.uid(),
  label        text not null default 'Home' check (char_length(btrim(label)) between 1 and 40),
  address      text not null check (char_length(btrim(address)) between 5 and 300),
  landmark     text check (char_length(landmark) <= 200),
  phone        text check (phone ~ '^\+?[0-9 ()-]{7,20}$'),
  is_default   boolean not null default false,
  created_at   timestamptz not null default now()
);

create index if not exists customer_addresses_customer_idx on public.customer_addresses (customer_id, created_at);
create unique index if not exists customer_addresses_one_default on public.customer_addresses (customer_id) where is_default;

alter table public.customer_addresses enable row level security;

drop policy if exists "Customers see their addresses, staff see all" on public.customer_addresses;
create policy "Customers see their addresses, staff see all"
  on public.customer_addresses for select
  to authenticated
  using (customer_id = auth.uid() or public.has_permission('customers.view'));

drop policy if exists "Customers add addresses" on public.customer_addresses;
create policy "Customers add addresses"
  on public.customer_addresses for insert
  to authenticated
  with check (customer_id = auth.uid());

drop policy if exists "Customers edit their addresses" on public.customer_addresses;
create policy "Customers edit their addresses"
  on public.customer_addresses for update
  to authenticated
  using (customer_id = auth.uid())
  with check (customer_id = auth.uid());

drop policy if exists "Customers remove their addresses" on public.customer_addresses;
create policy "Customers remove their addresses"
  on public.customer_addresses for delete
  to authenticated
  using (customer_id = auth.uid());

revoke all on table public.customer_addresses from anon, authenticated;
grant select, delete on table public.customer_addresses to authenticated;
grant insert (label, address, landmark, phone, is_default),
      update (label, address, landmark, phone, is_default)
  on table public.customer_addresses to authenticated;

-- Ten is plenty for home, work and family; it also stops a script filling
-- the table. A new default address takes over from the old one.
create or replace function public.customer_addresses_before_write()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' and (select count(*) from public.customer_addresses a where a.customer_id = new.customer_id) >= 10 then
    raise exception 'You can save up to 10 addresses. Remove one first.' using errcode = 'PT400';
  end if;
  if new.is_default then
    update public.customer_addresses a set is_default = false
    where a.customer_id = new.customer_id and a.is_default and a.id <> new.id;
  end if;
  return new;
end;
$$;

revoke all on function public.customer_addresses_before_write() from public, anon, authenticated;

drop trigger if exists customer_addresses_before_write on public.customer_addresses;
create trigger customer_addresses_before_write
  before insert or update on public.customer_addresses
  for each row execute function public.customer_addresses_before_write();


-- ---------------------------------------------------------------------------
-- Staff notes on a customer (never shown to the customer in the app, but
-- part of what they'd get back from a data access request)
-- ---------------------------------------------------------------------------

create table if not exists public.customer_notes (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid not null references public.customers (id) on delete cascade,
  note         text not null check (char_length(btrim(note)) between 1 and 2000),
  created_by   uuid references auth.users (id) on delete set null default auth.uid(),
  created_at   timestamptz not null default now()
);

create index if not exists customer_notes_customer_idx on public.customer_notes (customer_id, created_at desc);

alter table public.customer_notes enable row level security;

drop policy if exists "Staff see customer notes" on public.customer_notes;
create policy "Staff see customer notes"
  on public.customer_notes for select
  to authenticated
  using (public.has_permission('customers.view'));

drop policy if exists "Staff add customer notes" on public.customer_notes;
create policy "Staff add customer notes"
  on public.customer_notes for insert
  to authenticated
  with check (public.has_permission('customers.manage') and created_by = auth.uid());

drop policy if exists "Admins remove customer notes" on public.customer_notes;
create policy "Admins remove customer notes"
  on public.customer_notes for delete
  to authenticated
  using (public.has_permission('records.delete'));

revoke all on table public.customer_notes from anon, authenticated;
grant select, delete on table public.customer_notes to authenticated;
grant insert (customer_id, note) on table public.customer_notes to authenticated;

drop trigger if exists customer_notes_audit on public.customer_notes;
create trigger customer_notes_audit
  after insert or update or delete on public.customer_notes
  for each row execute function public.record_audit();


-- ---------------------------------------------------------------------------
-- Prescriptions belong to the customer who sent them
-- ---------------------------------------------------------------------------

alter table public.prescription_requests
  add column if not exists customer_id uuid references public.customers (id) on delete set null;

create index if not exists prescription_requests_customer_idx
  on public.prescription_requests (customer_id, created_at desc) where customer_id is not null;

-- A request sent from the website while logged in is linked to that
-- customer. Walk-ins and logged-out requests can be linked by staff later.
create or replace function public.link_prescription_customer()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.source = 'online' and new.customer_id is null
     and exists (select 1 from public.customers c where c.id = auth.uid()) then
    new.customer_id := auth.uid();
  end if;
  return new;
end;
$$;

revoke all on function public.link_prescription_customer() from public, anon, authenticated;

drop trigger if exists prescription_requests_link_customer on public.prescription_requests;
create trigger prescription_requests_link_customer
  before insert on public.prescription_requests
  for each row execute function public.link_prescription_customer();

grant update (customer_id) on table public.prescription_requests to authenticated;

-- What a customer sees of their own requests: where each one is up to,
-- never the staff's notes or who handled it
create or replace function public.my_prescriptions()
returns table (
  id                uuid,
  reference         text,
  kind              text,
  status            text,
  review            text,
  fulfilment        text,
  rejection_reason  text,
  refills_allowed   integer,
  fills_used        integer,
  created_at        timestamptz,
  updated_at        timestamptz
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    r.id, r.reference, r.kind, r.status, r.review, r.fulfilment,
    case when r.review = 'rejected' then r.rejection_reason end,
    case when r.review = 'approved' then r.refills_allowed end,
    (select count(*)::int from public.dispensings d where d.request_id = r.id),
    r.created_at,
    coalesce((select max(e.created_at) from public.prescription_request_events e where e.request_id = r.id), r.created_at)
  from public.prescription_requests r
  where r.customer_id = auth.uid() and auth.uid() is not null
  order by r.created_at desc
  limit 200;
$$;

revoke all on function public.my_prescriptions() from public, anon;
grant execute on function public.my_prescriptions() to authenticated;


-- ---------------------------------------------------------------------------
-- Deleting an account
--
-- Removes the login, profile and addresses. Prescription records stay,
-- unlinked, because pharmacies must keep them; the privacy policy says so.
-- Staff accounts are removed by an admin, not this way.
-- ---------------------------------------------------------------------------

create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'Log in first.' using errcode = 'PT403';
  end if;
  if exists (select 1 from public.staff_members m where m.user_id = auth.uid()) then
    raise exception 'Staff accounts are closed by an admin from the Team page.' using errcode = 'PT400';
  end if;
  -- In this order so each step is logged while the account still exists
  update public.prescription_requests set customer_id = null where customer_id = auth.uid();
  delete from public.customers where id = auth.uid();
  delete from auth.users where id = auth.uid();
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
