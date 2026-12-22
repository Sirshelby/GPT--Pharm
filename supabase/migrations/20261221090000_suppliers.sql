-- Suppliers: the wholesalers and manufacturers the pharmacy buys from.
--
-- Suppliers are never deleted once orders exist for them, only switched
-- off, so past purchase orders keep pointing at a real record.

create table if not exists public.suppliers (
  id                uuid primary key default gen_random_uuid(),
  name              text not null check (char_length(btrim(name)) between 2 and 120),
  contact_name      text check (char_length(contact_name) <= 120),
  phone             text check (char_length(phone) <= 40),
  email             text check (email is null or email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  address           text check (char_length(address) <= 300),
  -- PCN premises licence for wholesalers, so it can be checked before buying
  pcn_licence       text check (char_length(pcn_licence) <= 60),
  payment_terms     text check (char_length(payment_terms) <= 120),
  lead_time_days    integer check (lead_time_days between 0 and 365),
  notes             text check (char_length(notes) <= 1000),
  is_active         boolean not null default true,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create unique index if not exists suppliers_name_key on public.suppliers (lower(btrim(name)));

drop trigger if exists suppliers_touch_updated_at on public.suppliers;
create trigger suppliers_touch_updated_at
  before update on public.suppliers
  for each row execute function public.touch_updated_at();

alter table public.suppliers enable row level security;

-- Anyone who orders or receives stock needs to see who it comes from
drop policy if exists "Purchasing staff can see suppliers" on public.suppliers;
create policy "Purchasing staff can see suppliers"
  on public.suppliers for select
  to authenticated
  using (
    public.has_permission('suppliers.manage')
    or public.has_permission('purchasing.manage')
    or public.has_permission('inventory.receive')
  );

drop policy if exists "Supplier managers can add suppliers" on public.suppliers;
create policy "Supplier managers can add suppliers"
  on public.suppliers for insert
  to authenticated
  with check (public.has_permission('suppliers.manage'));

drop policy if exists "Supplier managers can edit suppliers" on public.suppliers;
create policy "Supplier managers can edit suppliers"
  on public.suppliers for update
  to authenticated
  using (public.has_permission('suppliers.manage'))
  with check (public.has_permission('suppliers.manage'));

drop policy if exists "Admins can delete suppliers" on public.suppliers;
create policy "Admins can delete suppliers"
  on public.suppliers for delete
  to authenticated
  using (public.has_permission('records.delete'));

revoke all on table public.suppliers from anon, authenticated;
grant select, delete on table public.suppliers to authenticated;
grant insert (name, contact_name, phone, email, address, pcn_licence, payment_terms, lead_time_days, notes, is_active),
      update (name, contact_name, phone, email, address, pcn_licence, payment_terms, lead_time_days, notes, is_active)
  on table public.suppliers to authenticated;

drop trigger if exists suppliers_audit on public.suppliers;
create trigger suppliers_audit
  after insert or update or delete on public.suppliers
  for each row execute function public.record_audit();
