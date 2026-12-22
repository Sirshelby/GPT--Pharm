-- Business settings the till needs: the VAT rate and the line printed at
-- the bottom of receipts. One row, edited by admins from the Settings page.
--
-- Most medicines and medical supplies are VAT-exempt in Nigeria, so VAT
-- only applies to products marked as vatable (cosmetics, toiletries and
-- the like), and the rate starts at 0 until the pharmacy's accountant
-- confirms what to charge. Shelf prices include VAT, so the till never
-- adds anything on top of the price on the label.

create table if not exists public.business_settings (
  id              boolean primary key default true check (id),
  vat_rate        numeric(5, 2) not null default 0 check (vat_rate between 0 and 50),
  receipt_footer  text check (char_length(receipt_footer) <= 300),
  updated_at      timestamptz not null default now()
);

insert into public.business_settings (id, receipt_footer)
values (true, 'Thank you for choosing GPT Pharm & Meds. Please keep this receipt.')
on conflict (id) do nothing;

drop trigger if exists business_settings_touch_updated_at on public.business_settings;
create trigger business_settings_touch_updated_at
  before update on public.business_settings
  for each row execute function public.touch_updated_at();

alter table public.business_settings enable row level security;

drop policy if exists "Staff can see business settings" on public.business_settings;
create policy "Staff can see business settings"
  on public.business_settings for select
  to authenticated
  using (public.is_staff());

drop policy if exists "Admins change business settings" on public.business_settings;
create policy "Admins change business settings"
  on public.business_settings for update
  to authenticated
  using (public.has_permission('settings.manage'))
  with check (public.has_permission('settings.manage'));

revoke all on table public.business_settings from anon, authenticated;
grant select on table public.business_settings to authenticated;
grant update (vat_rate, receipt_footer) on table public.business_settings to authenticated;

drop trigger if exists business_settings_audit on public.business_settings;
create trigger business_settings_audit
  after update on public.business_settings
  for each row execute function public.record_audit();

alter table public.products add column if not exists vatable boolean not null default false;
