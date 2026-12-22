-- Pharmacist review of prescriptions.
--
-- A request can't be dispensed until a pharmacist has checked it: they
-- record the prescriber's details, list each medicine with its directions
-- and the product it matches, and approve it (with any refills the
-- prescriber allowed) or reject it with a reason the customer can be told.
--
-- Walk-in customers' paper prescriptions go through the same steps. Staff
-- record them here so there's one list and one history for both.


-- ---------------------------------------------------------------------------
-- What the pharmacist records on each request
-- ---------------------------------------------------------------------------

alter table public.prescription_requests
  add column if not exists source                  text not null default 'online',
  add column if not exists patient_date_of_birth   date,
  add column if not exists prescriber_name         text,
  add column if not exists prescriber_registration text,
  add column if not exists prescriber_facility     text,
  add column if not exists prescriber_phone        text,
  add column if not exists prescribed_on           date,
  add column if not exists review                  text not null default 'pending',
  add column if not exists reviewed_by             uuid references auth.users (id) on delete set null,
  add column if not exists reviewed_at             timestamptz,
  add column if not exists rejection_reason        text,
  add column if not exists refills_allowed         integer not null default 0;

do $$
begin
  alter table public.prescription_requests drop constraint if exists prescription_requests_source_check;
  alter table public.prescription_requests add constraint prescription_requests_source_check
    check (source in ('online', 'walk_in'));

  alter table public.prescription_requests drop constraint if exists prescription_requests_review_check;
  alter table public.prescription_requests add constraint prescription_requests_review_check
    check (review in ('pending', 'approved', 'rejected'));

  alter table public.prescription_requests drop constraint if exists prescription_requests_refills_check;
  alter table public.prescription_requests add constraint prescription_requests_refills_check
    check (refills_allowed between 0 and 12);

  alter table public.prescription_requests drop constraint if exists prescription_requests_prescriber_check;
  alter table public.prescription_requests add constraint prescription_requests_prescriber_check
    check (char_length(prescriber_name) <= 120 and char_length(prescriber_registration) <= 60
           and char_length(prescriber_facility) <= 200 and char_length(prescriber_phone) <= 40
           and char_length(rejection_reason) <= 500);

  -- An approved prescription always names who wrote it, as PCN requires
  alter table public.prescription_requests drop constraint if exists prescription_requests_approved_check;
  alter table public.prescription_requests add constraint prescription_requests_approved_check
    check (review <> 'approved' or (prescriber_name is not null and reviewed_by is not null and reviewed_at is not null));

  alter table public.prescription_requests drop constraint if exists prescription_requests_rejected_check;
  alter table public.prescription_requests add constraint prescription_requests_rejected_check
    check (review <> 'rejected' or rejection_reason is not null);

  -- The paper copy of a walk-in prescription stays in the shop
  alter table public.prescription_requests drop constraint if exists prescription_new_needs_file;
  alter table public.prescription_requests add constraint prescription_new_needs_file
    check (kind = 'refill' or source = 'walk_in' or file_path is not null);
end;
$$;

create index if not exists prescription_requests_review_idx
  on public.prescription_requests (review, created_at desc);

-- Each history entry can say what happened besides a status change, e.g.
-- "Approved by the pharmacist" or "Dispensed"
alter table public.prescription_request_events add column if not exists note text;


-- ---------------------------------------------------------------------------
-- The medicines on a prescription
-- ---------------------------------------------------------------------------

create table if not exists public.prescription_items (
  id          uuid primary key default gen_random_uuid(),
  request_id  uuid not null references public.prescription_requests (id) on delete cascade,
  -- As written by the prescriber
  medicine    text not null check (char_length(btrim(medicine)) between 2 and 200),
  -- What we'll dispense for it
  product_id  uuid references public.products (id) on delete restrict,
  directions  text check (char_length(directions) <= 300),
  quantity    integer not null check (quantity between 1 and 10000),
  created_at  timestamptz not null default now()
);

create index if not exists prescription_items_request_idx on public.prescription_items (request_id, created_at);
create index if not exists prescription_items_product_idx on public.prescription_items (product_id);

alter table public.prescription_items enable row level security;

drop policy if exists "Prescription staff can see items" on public.prescription_items;
create policy "Prescription staff can see items"
  on public.prescription_items for select
  to authenticated
  using (public.has_permission('prescriptions.view'));

-- Only pharmacists write the medicine list, and only until it's approved
drop policy if exists "Pharmacists can add items before review" on public.prescription_items;
create policy "Pharmacists can add items before review"
  on public.prescription_items for insert
  to authenticated
  with check (
    public.has_permission('prescriptions.verify')
    and exists (select 1 from public.prescription_requests r where r.id = request_id and r.review = 'pending')
  );

drop policy if exists "Pharmacists can edit items before review" on public.prescription_items;
create policy "Pharmacists can edit items before review"
  on public.prescription_items for update
  to authenticated
  using (
    public.has_permission('prescriptions.verify')
    and exists (select 1 from public.prescription_requests r where r.id = request_id and r.review = 'pending')
  )
  with check (
    exists (select 1 from public.prescription_requests r where r.id = request_id and r.review = 'pending')
  );

drop policy if exists "Pharmacists can remove items before review" on public.prescription_items;
create policy "Pharmacists can remove items before review"
  on public.prescription_items for delete
  to authenticated
  using (
    public.has_permission('prescriptions.verify')
    and exists (select 1 from public.prescription_requests r where r.id = request_id and r.review = 'pending')
  );

revoke all on table public.prescription_items from anon, authenticated;
grant select, delete on table public.prescription_items to authenticated;
grant insert (request_id, medicine, product_id, directions, quantity),
      update (medicine, product_id, directions, quantity)
  on table public.prescription_items to authenticated;

drop trigger if exists prescription_items_audit on public.prescription_items;
create trigger prescription_items_audit
  after insert or update or delete on public.prescription_items
  for each row execute function public.record_audit();


-- ---------------------------------------------------------------------------
-- Walk-in prescriptions
-- ---------------------------------------------------------------------------

create or replace function public.record_walk_in_prescription(
  full_name              text,
  phone                  text,
  email                  text default null,
  patient_date_of_birth  date default null,
  notes                  text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  alphabet    constant text := '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  v_name      text := btrim(regexp_replace(full_name, '\s+', ' ', 'g'));
  v_phone     text := btrim(phone);
  v_email     text := nullif(lower(btrim(email)), '');
  v_reference text;
  v_id        uuid;
begin
  if not public.has_permission('prescriptions.manage') then
    raise exception 'Your role can''t take in prescriptions.' using errcode = 'PT403';
  end if;
  if v_name is null or char_length(v_name) not between 1 and 100 then
    raise exception 'Enter the patient''s name.' using errcode = 'PT400';
  end if;
  if v_phone is null or v_phone !~ '^\+?[0-9 ()-]{7,20}$' then
    raise exception 'Enter a phone number for the patient.' using errcode = 'PT400';
  end if;
  if v_email is not null and v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Enter a valid email address, or leave it blank.' using errcode = 'PT400';
  end if;
  if patient_date_of_birth is not null and patient_date_of_birth > current_date then
    raise exception 'The date of birth is in the future.' using errcode = 'PT400';
  end if;

  loop
    v_reference := 'RX-';
    for i in 1..6 loop
      v_reference := v_reference || substr(alphabet, 1 + floor(random() * 32)::int, 1);
    end loop;

    begin
      -- The patient agrees in person when they hand the prescription over
      insert into public.prescription_requests
        (reference, kind, source, full_name, phone, email, patient_date_of_birth, fulfilment, notes, consented_at, assigned_to)
      values
        (v_reference, 'new', 'walk_in', v_name, v_phone, v_email, patient_date_of_birth, 'pickup',
         nullif(btrim(notes), ''), now(), auth.uid())
      returning id into v_id;
      exit;
    exception when unique_violation then
      if sqlerrm not like '%reference%' then
        raise;
      end if;
    end;
  end loop;

  return v_id;
end;
$$;


-- ---------------------------------------------------------------------------
-- Approving and rejecting
-- ---------------------------------------------------------------------------

create or replace function public.approve_prescription(
  request_id               uuid,
  prescriber_name          text,
  prescriber_registration  text default null,
  prescriber_facility      text default null,
  prescriber_phone         text default null,
  prescribed_on            date default null,
  refills_allowed          integer default 0,
  patient_date_of_birth    date default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_request public.prescription_requests;
begin
  if not public.has_permission('prescriptions.verify') then
    raise exception 'Only a pharmacist can approve a prescription.' using errcode = 'PT403';
  end if;

  select * into v_request from public.prescription_requests r where r.id = approve_prescription.request_id for update;
  if not found then
    raise exception 'That prescription doesn''t exist.' using errcode = 'PT400';
  end if;
  if v_request.review <> 'pending' then
    raise exception 'This prescription has already been %.', v_request.review using errcode = 'PT400';
  end if;
  if v_request.status = 'cancelled' then
    raise exception 'This request has been cancelled.' using errcode = 'PT400';
  end if;
  if char_length(btrim(coalesce(prescriber_name, ''))) < 2 then
    raise exception 'Enter the prescriber''s name from the prescription.' using errcode = 'PT400';
  end if;
  if prescribed_on is not null and prescribed_on > current_date then
    raise exception 'The prescription date is in the future.' using errcode = 'PT400';
  end if;
  if refills_allowed is null or refills_allowed not between 0 and 12 then
    raise exception 'Refills must be between 0 and 12.' using errcode = 'PT400';
  end if;
  if not exists (select 1 from public.prescription_items i where i.request_id = v_request.id) then
    raise exception 'List the medicines on the prescription first.' using errcode = 'PT400';
  end if;
  if exists (select 1 from public.prescription_items i where i.request_id = v_request.id and i.product_id is null) then
    raise exception 'Match every medicine to a product before approving.' using errcode = 'PT400';
  end if;
  if exists (
    select 1 from public.prescription_items i join public.products p on p.id = i.product_id
    where i.request_id = v_request.id and p.classification = 'controlled'
  ) then
    raise exception 'Controlled drugs need the controlled drugs register, which isn''t set up here yet.' using errcode = 'PT400';
  end if;

  update public.prescription_requests r
  set review = 'approved',
      reviewed_by = auth.uid(),
      reviewed_at = now(),
      prescriber_name = btrim(approve_prescription.prescriber_name),
      prescriber_registration = nullif(btrim(approve_prescription.prescriber_registration), ''),
      prescriber_facility = nullif(btrim(approve_prescription.prescriber_facility), ''),
      prescriber_phone = nullif(btrim(approve_prescription.prescriber_phone), ''),
      prescribed_on = approve_prescription.prescribed_on,
      refills_allowed = approve_prescription.refills_allowed,
      patient_date_of_birth = coalesce(approve_prescription.patient_date_of_birth, r.patient_date_of_birth),
      status = case when r.status = 'received' then 'reviewing' else r.status end
  where r.id = v_request.id;

  insert into public.prescription_request_events (request_id, status, changed_by, note)
  select r.id, r.status, auth.uid(), 'Approved by the pharmacist'
  from public.prescription_requests r where r.id = v_request.id;
end;
$$;

create or replace function public.reject_prescription(request_id uuid, reason text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_request public.prescription_requests;
begin
  if not public.has_permission('prescriptions.verify') then
    raise exception 'Only a pharmacist can reject a prescription.' using errcode = 'PT403';
  end if;

  select * into v_request from public.prescription_requests r where r.id = reject_prescription.request_id for update;
  if not found then
    raise exception 'That prescription doesn''t exist.' using errcode = 'PT400';
  end if;
  if v_request.review <> 'pending' then
    raise exception 'This prescription has already been %.', v_request.review using errcode = 'PT400';
  end if;
  if char_length(btrim(coalesce(reason, ''))) < 5 then
    raise exception 'Say why it can''t be dispensed, so the customer can be told.' using errcode = 'PT400';
  end if;

  update public.prescription_requests r
  set review = 'rejected', reviewed_by = auth.uid(), reviewed_at = now(),
      rejection_reason = btrim(reason), status = 'cancelled'
  where r.id = v_request.id;

  insert into public.prescription_request_events (request_id, status, changed_by, note)
  values (v_request.id, 'cancelled', auth.uid(), 'Rejected by the pharmacist: ' || btrim(reason));
end;
$$;

-- The status trigger logs the change to "cancelled" as well; the line above
-- carries the reason, so skip the bare duplicate
create or replace function public.log_prescription_status()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.prescription_request_events (request_id, status, changed_by, note)
    values (new.id, new.status, auth.uid(), case when new.source = 'walk_in' then 'Taken in at the counter' end);
  elsif new.status is distinct from old.status and new.review is not distinct from old.review then
    insert into public.prescription_request_events (request_id, status, changed_by)
    values (new.id, new.status, auth.uid());
  end if;
  return new;
end;
$$;

revoke all on function public.log_prescription_status() from public, anon, authenticated;

revoke all on function public.record_walk_in_prescription(text, text, text, date, text) from public, anon;
grant execute on function public.record_walk_in_prescription(text, text, text, date, text) to authenticated;
revoke all on function public.approve_prescription(uuid, text, text, text, text, date, integer, date) from public, anon;
grant execute on function public.approve_prescription(uuid, text, text, text, text, date, integer, date) to authenticated;
revoke all on function public.reject_prescription(uuid, text) from public, anon;
grant execute on function public.reject_prescription(uuid, text) to authenticated;

-- Nothing is "ready" or sent out until a pharmacist has approved it
create or replace function public.guard_prescription_status()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.status in ('ready', 'out_for_delivery') and new.review <> 'approved'
     and new.status is distinct from old.status then
    raise exception 'A pharmacist has to approve this prescription before it''s ready.' using errcode = 'PT400';
  end if;
  return new;
end;
$$;

revoke all on function public.guard_prescription_status() from public, anon, authenticated;

drop trigger if exists prescription_requests_guard_status on public.prescription_requests;
create trigger prescription_requests_guard_status
  before update of status on public.prescription_requests
  for each row execute function public.guard_prescription_status();
