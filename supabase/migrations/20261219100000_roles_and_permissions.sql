-- Staff roles and permissions.
--
-- Until now there were three roles and the database only knew "staff" or
-- "admin". The management system needs finer control: a cashier shouldn't
-- open prescriptions, and only a pharmacist should verify one.
--
--   admin              Super administrator. Everything, always.
--   manager            Runs the pharmacy day to day. Everything except
--                      staff, settings and permanent deletion.
--   pharmacist         Prescriptions, dispensing, medicine records.
--   assistant          Stock, orders, messages, and helping with
--                      prescriptions (but not verifying them).
--   cashier            The till, and enough customer detail to serve.
--   inventory_officer  Stock, purchasing and suppliers.
--
-- Existing "staff" accounts become assistants, which keeps everything they
-- could do before. Admins can change what each role may do from the
-- dashboard; the admin role itself can't be restricted, so nobody can lock
-- the pharmacy out of its own system.


-- ---------------------------------------------------------------------------
-- Roles on staff_members
-- ---------------------------------------------------------------------------

alter table public.staff_members drop constraint if exists staff_members_role_check;

update public.staff_members set role = 'assistant' where role = 'staff';

alter table public.staff_members
  add constraint staff_members_role_check
  check (role in ('admin', 'manager', 'pharmacist', 'assistant', 'cashier', 'inventory_officer'));

alter table public.staff_members alter column role set default 'assistant';

-- Switching someone off keeps their name on the records they touched,
-- which deleting them would not.
alter table public.staff_members add column if not exists is_active boolean not null default true;

-- Filled in when someone is invited from the dashboard, so the team list can
-- show it. Older rows were added by hand and may not have one.
alter table public.staff_members add column if not exists email text
  check (email is null or (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 255));

alter table public.staff_members add column if not exists updated_at timestamptz not null default now();

drop trigger if exists staff_members_touch_updated_at on public.staff_members;
create trigger staff_members_touch_updated_at
  before update on public.staff_members
  for each row execute function public.touch_updated_at();


-- ---------------------------------------------------------------------------
-- Permissions
-- ---------------------------------------------------------------------------

create table if not exists public.permissions (
  code         text primary key check (code ~ '^[a-z_]+\.[a-z_]+$'),
  area         text not null,
  description  text not null,
  sort_order   smallint not null default 0
);

insert into public.permissions (code, area, description, sort_order) values
  ('dashboard.view',         'Dashboard',     'See the dashboard and its figures',                     10),
  ('prescriptions.view',     'Prescriptions', 'Open prescription requests and their photos',            20),
  ('prescriptions.manage',   'Prescriptions', 'Move requests along and add notes',                      21),
  ('prescriptions.verify',   'Prescriptions', 'Approve or reject a prescription (pharmacists)',         22),
  ('prescriptions.dispense', 'Prescriptions', 'Record dispensing against a prescription',               23),
  ('enquiries.view',         'Messages',      'Read contact-form messages',                             30),
  ('enquiries.manage',       'Messages',      'Reply to messages and mark them handled',                31),
  ('signups.view',           'Opening list',  'See and download the opening list',                      40),
  ('products.manage',        'Inventory',     'Add and edit products and categories',                   50),
  ('inventory.adjust',       'Inventory',     'Adjust stock counts and write off stock',                51),
  ('inventory.receive',      'Inventory',     'Record stock received from suppliers',                   52),
  ('suppliers.manage',       'Purchasing',    'Add and edit suppliers',                                 60),
  ('purchasing.manage',      'Purchasing',    'Raise purchase orders and record supplier invoices',     61),
  ('sales.create',           'Sales',         'Use the till',                                           70),
  ('sales.discount',         'Sales',         'Give discounts at the till',                             71),
  ('sales.refund',           'Sales',         'Approve refunds',                                        72),
  ('orders.view',            'Orders',        'See website orders',                                     80),
  ('orders.manage',          'Orders',        'Update, cancel and fulfil website orders',               81),
  ('customers.view',         'Customers',     'See customer profiles and history',                      90),
  ('customers.manage',       'Customers',     'Edit customer details and add notes',                    91),
  ('reports.view',           'Reports',       'See and export reports',                                100),
  ('audit.view',             'Admin',         'See the activity log',                                  110),
  ('staff.manage',           'Admin',         'Invite staff and change their roles',                   111),
  ('settings.manage',        'Admin',         'Change business settings',                              112),
  ('records.delete',         'Admin',         'Permanently delete records (data erasure requests)',    113)
on conflict (code) do update
  set area = excluded.area,
      description = excluded.description,
      sort_order = excluded.sort_order;

create table if not exists public.role_permissions (
  role        text not null check (role in ('manager', 'pharmacist', 'assistant', 'cashier', 'inventory_officer')),
  permission  text not null references public.permissions (code) on delete cascade,
  primary key (role, permission)
);

-- The starting set. Running this again adds anything missing but won't undo
-- changes an admin has made since.
insert into public.role_permissions (role, permission)
select v.role, v.permission
from (values
  ('manager', 'dashboard.view'), ('manager', 'prescriptions.view'), ('manager', 'prescriptions.manage'),
  ('manager', 'enquiries.view'), ('manager', 'enquiries.manage'), ('manager', 'signups.view'),
  ('manager', 'products.manage'), ('manager', 'inventory.adjust'), ('manager', 'inventory.receive'),
  ('manager', 'suppliers.manage'), ('manager', 'purchasing.manage'),
  ('manager', 'sales.create'), ('manager', 'sales.discount'), ('manager', 'sales.refund'),
  ('manager', 'orders.view'), ('manager', 'orders.manage'),
  ('manager', 'customers.view'), ('manager', 'customers.manage'),
  ('manager', 'reports.view'), ('manager', 'audit.view'),

  ('pharmacist', 'dashboard.view'), ('pharmacist', 'prescriptions.view'), ('pharmacist', 'prescriptions.manage'),
  ('pharmacist', 'prescriptions.verify'), ('pharmacist', 'prescriptions.dispense'),
  ('pharmacist', 'enquiries.view'), ('pharmacist', 'enquiries.manage'), ('pharmacist', 'signups.view'),
  ('pharmacist', 'products.manage'), ('pharmacist', 'sales.create'),
  ('pharmacist', 'orders.view'), ('pharmacist', 'orders.manage'),
  ('pharmacist', 'customers.view'), ('pharmacist', 'customers.manage'),

  ('assistant', 'dashboard.view'), ('assistant', 'prescriptions.view'), ('assistant', 'prescriptions.manage'),
  ('assistant', 'enquiries.view'), ('assistant', 'enquiries.manage'), ('assistant', 'signups.view'),
  ('assistant', 'products.manage'), ('assistant', 'inventory.adjust'), ('assistant', 'inventory.receive'),
  ('assistant', 'orders.view'), ('assistant', 'orders.manage'), ('assistant', 'customers.view'),

  ('cashier', 'dashboard.view'), ('cashier', 'sales.create'), ('cashier', 'customers.view'),

  ('inventory_officer', 'dashboard.view'), ('inventory_officer', 'products.manage'),
  ('inventory_officer', 'inventory.adjust'), ('inventory_officer', 'inventory.receive'),
  ('inventory_officer', 'suppliers.manage'), ('inventory_officer', 'purchasing.manage')
) as v(role, permission)
on conflict do nothing;


-- ---------------------------------------------------------------------------
-- Access checks
--
-- Staff who've set up two-factor login must have used it this session
-- before the database treats them as staff. Otherwise a stolen password
-- alone would still get in.
-- ---------------------------------------------------------------------------

create or replace function public.mfa_satisfied()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
      or not exists (
        select 1 from auth.mfa_factors f
        where f.user_id = auth.uid() and f.status = 'verified'
      );
$$;

create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.mfa_satisfied() and exists (
    select 1 from public.staff_members where user_id = auth.uid() and is_active
  );
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.mfa_satisfied() and exists (
    select 1 from public.staff_members where user_id = auth.uid() and is_active and role = 'admin'
  );
$$;

create or replace function public.has_permission(permission text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.mfa_satisfied() and exists (
    select 1
    from public.staff_members s
    left join public.role_permissions rp on rp.role = s.role and rp.permission = has_permission.permission
    where s.user_id = auth.uid()
      and s.is_active
      and (s.role = 'admin' or rp.permission is not null)
  );
$$;

revoke all on function public.mfa_satisfied(), public.has_permission(text) from public;
grant execute on function public.mfa_satisfied(), public.has_permission(text) to anon, authenticated;


-- ---------------------------------------------------------------------------
-- Who can see and change the permission tables
-- ---------------------------------------------------------------------------

alter table public.permissions enable row level security;
alter table public.role_permissions enable row level security;

drop policy if exists "Staff can see permissions" on public.permissions;
create policy "Staff can see permissions"
  on public.permissions for select
  to authenticated
  using (public.is_staff());

drop policy if exists "Staff can see role permissions" on public.role_permissions;
create policy "Staff can see role permissions"
  on public.role_permissions for select
  to authenticated
  using (public.is_staff());

drop policy if exists "Admins change role permissions" on public.role_permissions;
create policy "Admins change role permissions"
  on public.role_permissions for all
  to authenticated
  using (public.has_permission('staff.manage'))
  with check (public.has_permission('staff.manage'));

revoke all on table public.permissions, public.role_permissions from anon, authenticated;
grant select on table public.permissions to authenticated;
grant select, insert, delete on table public.role_permissions to authenticated;


-- ---------------------------------------------------------------------------
-- The team list
-- ---------------------------------------------------------------------------

drop policy if exists "Admins manage the team" on public.staff_members;
create policy "Admins manage the team"
  on public.staff_members for all
  to authenticated
  using (public.has_permission('staff.manage'))
  with check (public.has_permission('staff.manage'));

-- New rows come from the invite function, which uses the service key.
-- From the dashboard, admins only change a person's name, role or access.
revoke all on table public.staff_members from anon, authenticated;
grant select on table public.staff_members to authenticated;
grant update (full_name, role, is_active) on table public.staff_members to authenticated;

-- There must always be at least one active admin left.
create or replace function public.keep_an_admin()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if old.role = 'admin' and old.is_active
     and (tg_op = 'DELETE' or new.role <> 'admin' or not new.is_active)
     and not exists (
       select 1 from public.staff_members
       where role = 'admin' and is_active and user_id <> old.user_id
     ) then
    raise exception 'There must always be at least one active admin.' using errcode = 'PT400';
  end if;
  return coalesce(new, old);
end;
$$;

drop trigger if exists staff_members_keep_an_admin on public.staff_members;
create trigger staff_members_keep_an_admin
  before update or delete on public.staff_members
  for each row execute function public.keep_an_admin();


-- Only an admin can make someone an admin or change an admin's role, even
-- if a manager has been given staff.manage. Changes made directly in the
-- Supabase SQL editor (no logged-in user) are allowed.
create or replace function public.guard_admin_role()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is not null
     and (old.role = 'admin' or new.role = 'admin')
     and (old.role is distinct from new.role or old.is_active is distinct from new.is_active)
     and not public.is_admin() then
    raise exception 'Only an admin can change who is an admin.' using errcode = 'PT403';
  end if;
  return new;
end;
$$;

drop trigger if exists staff_members_guard_admin_role on public.staff_members;
create trigger staff_members_guard_admin_role
  before update on public.staff_members
  for each row execute function public.guard_admin_role();


-- ---------------------------------------------------------------------------
-- Existing tables: swap "any staff member" for the right permission
-- ---------------------------------------------------------------------------

-- Opening list
drop policy if exists "Staff can see the opening list" on public.signups;
create policy "Staff can see the opening list"
  on public.signups for select
  to authenticated
  using (public.has_permission('signups.view'));

drop policy if exists "Admins can remove sign-ups" on public.signups;
create policy "Admins can remove sign-ups"
  on public.signups for delete
  to authenticated
  using (public.has_permission('records.delete'));

-- Catalogue: every staff member can browse it, including drafts, since the
-- till needs it too. Changing it is a separate permission.
drop policy if exists "Staff manage categories" on public.product_categories;
create policy "Staff manage categories"
  on public.product_categories for all
  to authenticated
  using (public.has_permission('products.manage'))
  with check (public.has_permission('products.manage'));

drop policy if exists "Staff add products" on public.products;
create policy "Staff add products"
  on public.products for insert
  to authenticated
  with check (public.has_permission('products.manage'));

drop policy if exists "Staff edit products" on public.products;
create policy "Staff edit products"
  on public.products for update
  to authenticated
  using (public.has_permission('products.manage'))
  with check (public.has_permission('products.manage'));

drop policy if exists "Staff remove products" on public.products;
create policy "Staff remove products"
  on public.products for delete
  to authenticated
  using (public.has_permission('products.manage'));

drop policy if exists "product-images: staff upload" on storage.objects;
create policy "product-images: staff upload"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'product-images' and public.has_permission('products.manage'));

drop policy if exists "product-images: staff replace" on storage.objects;
create policy "product-images: staff replace"
  on storage.objects for update
  to authenticated
  using (bucket_id = 'product-images' and public.has_permission('products.manage'));

drop policy if exists "product-images: staff remove" on storage.objects;
create policy "product-images: staff remove"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'product-images' and public.has_permission('products.manage'));

drop policy if exists "product-images: staff list" on storage.objects;
create policy "product-images: staff list"
  on storage.objects for select
  to authenticated
  using (bucket_id = 'product-images' and public.has_permission('products.manage'));

-- Messages
drop policy if exists "Staff can read enquiries" on public.enquiries;
create policy "Staff can read enquiries"
  on public.enquiries for select
  to authenticated
  using (public.has_permission('enquiries.view'));

drop policy if exists "Staff can update enquiries" on public.enquiries;
create policy "Staff can update enquiries"
  on public.enquiries for update
  to authenticated
  using (public.has_permission('enquiries.manage'))
  with check (public.has_permission('enquiries.manage'));

drop policy if exists "Admins can delete enquiries" on public.enquiries;
create policy "Admins can delete enquiries"
  on public.enquiries for delete
  to authenticated
  using (public.has_permission('records.delete'));

-- Prescriptions
drop policy if exists "Staff can read prescription requests" on public.prescription_requests;
create policy "Staff can read prescription requests"
  on public.prescription_requests for select
  to authenticated
  using (public.has_permission('prescriptions.view'));

drop policy if exists "Staff can update prescription requests" on public.prescription_requests;
create policy "Staff can update prescription requests"
  on public.prescription_requests for update
  to authenticated
  using (public.has_permission('prescriptions.manage'))
  with check (public.has_permission('prescriptions.manage'));

drop policy if exists "Admins can delete prescription requests" on public.prescription_requests;
create policy "Admins can delete prescription requests"
  on public.prescription_requests for delete
  to authenticated
  using (public.has_permission('records.delete'));

drop policy if exists "Staff can read request history" on public.prescription_request_events;
create policy "Staff can read request history"
  on public.prescription_request_events for select
  to authenticated
  using (public.has_permission('prescriptions.view'));

drop policy if exists "prescriptions: staff can view" on storage.objects;
create policy "prescriptions: staff can view"
  on storage.objects for select
  to authenticated
  using (bucket_id = 'prescriptions' and public.has_permission('prescriptions.view'));

drop policy if exists "prescriptions: admins can delete" on storage.objects;
create policy "prescriptions: admins can delete"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'prescriptions' and public.has_permission('records.delete'));
