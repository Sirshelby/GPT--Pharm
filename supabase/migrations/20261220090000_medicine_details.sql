-- Medicine details on products.
--
-- Products so far had a name, price and a prescription-only switch. A
-- pharmacy needs to know what a medicine actually is: generic name,
-- strength, form, manufacturer, NAFDAC number, how to store it. All of these
-- are optional, because the catalogue also holds things like thermometers.
--
-- "classification" replaces the yes/no prescription switch with the
-- categories Nigerian practice uses. requires_prescription stays, kept in
-- step automatically, so the website and the "never publish a POM" rule
-- keep working unchanged.

alter table public.products
  add column if not exists sku                text,
  add column if not exists barcode            text,
  add column if not exists generic_name       text,
  add column if not exists brand_name         text,
  add column if not exists active_ingredient  text,
  add column if not exists strength           text,
  add column if not exists dosage_form        text,
  add column if not exists manufacturer       text,
  add column if not exists nafdac_number      text,
  add column if not exists classification     text not null default 'otc',
  add column if not exists storage_conditions text,
  add column if not exists safety_notes       text,
  add column if not exists reorder_level      integer not null default 0,
  add column if not exists is_archived        boolean not null default false;

-- Existing prescription-only products become POMs
update public.products set classification = 'pom' where requires_prescription and classification = 'otc';

do $$
begin
  alter table public.products drop constraint if exists products_classification_check;
  alter table public.products add constraint products_classification_check
    check (classification in ('general', 'otc', 'pharmacy_only', 'pom', 'controlled'));

  alter table public.products drop constraint if exists products_detail_lengths;
  alter table public.products add constraint products_detail_lengths check (
    char_length(sku) <= 40
    and char_length(generic_name) <= 120
    and char_length(brand_name) <= 120
    and char_length(active_ingredient) <= 200
    and char_length(strength) <= 60
    and char_length(manufacturer) <= 120
    and char_length(nafdac_number) <= 30
    and char_length(storage_conditions) <= 300
    and char_length(safety_notes) <= 2000
  );

  -- GTIN-8, 12, 13 or 14: what the barcode on the pack encodes
  alter table public.products drop constraint if exists products_barcode_format;
  alter table public.products add constraint products_barcode_format
    check (barcode ~ '^([0-9]{8}|[0-9]{12,14})$');

  alter table public.products drop constraint if exists products_dosage_form_check;
  alter table public.products add constraint products_dosage_form_check
    check (dosage_form in ('tablet', 'capsule', 'syrup', 'suspension', 'injection', 'cream', 'ointment',
                           'drops', 'inhaler', 'suppository', 'powder', 'sachet', 'spray', 'device', 'other'));

  alter table public.products drop constraint if exists products_reorder_level_check;
  alter table public.products add constraint products_reorder_level_check check (reorder_level >= 0);

  -- Archived products are kept for their history but never shown or sold
  alter table public.products drop constraint if exists products_archived_unpublished;
  alter table public.products add constraint products_archived_unpublished
    check (not (is_archived and is_published));
end;
$$;

create unique index if not exists products_sku_unique on public.products (lower(sku)) where sku is not null;
create unique index if not exists products_barcode_unique on public.products (barcode) where barcode is not null;

-- Keep requires_prescription and classification agreeing. Whichever one was
-- changed wins, so older screens that only know the switch still work.
create or replace function public.sync_product_classification()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'UPDATE' and new.classification is not distinct from old.classification
     and new.requires_prescription is distinct from old.requires_prescription then
    new.classification := case
      when new.requires_prescription then 'pom'
      when old.classification in ('pom', 'controlled') then 'otc'
      else new.classification
    end;
  elsif tg_op = 'INSERT' and new.requires_prescription and new.classification not in ('pom', 'controlled') then
    new.classification := 'pom';
  end if;

  new.requires_prescription := new.classification in ('pom', 'controlled');
  return new;
end;
$$;

drop trigger if exists products_sync_classification on public.products;
create trigger products_sync_classification
  before insert or update on public.products
  for each row execute function public.sync_product_classification();
