-- In-dashboard notifications.
--
-- Every morning a job looks for things someone should act on (stock run
-- out, batches about to expire, prescriptions waiting on a pharmacist,
-- deliveries that are late) and leaves one note per kind of problem. Each
-- note is meant for whoever has the permission to deal with it, and each
-- person marks notes read for themselves.

create table if not exists public.notifications (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null check (kind in ('out_of_stock', 'low_stock', 'expiring', 'expired',
                                            'prescriptions_waiting', 'orders_late')),
  title       text not null check (char_length(title) <= 200),
  body        text check (char_length(body) <= 1000),
  link        text check (link ~ '^/staff(/|$)'),
  -- Who it's for: anyone whose role has this permission
  permission  text not null references public.permissions (code) on delete cascade,
  -- One note per kind per day, however many times the job runs
  dedupe_key  text not null unique,
  created_at  timestamptz not null default now()
);

create index if not exists notifications_created_idx on public.notifications (created_at desc);

create table if not exists public.notification_reads (
  notification_id  uuid not null references public.notifications (id) on delete cascade,
  user_id          uuid not null references auth.users (id) on delete cascade default auth.uid(),
  read_at          timestamptz not null default now(),
  primary key (notification_id, user_id)
);

alter table public.notifications enable row level security;
alter table public.notification_reads enable row level security;

drop policy if exists "Staff see notifications meant for them" on public.notifications;
create policy "Staff see notifications meant for them"
  on public.notifications for select
  to authenticated
  using (public.has_permission(permission));

drop policy if exists "Staff see what they've read" on public.notification_reads;
create policy "Staff see what they've read"
  on public.notification_reads for select
  to authenticated
  using (user_id = auth.uid());

drop policy if exists "Staff mark notifications read" on public.notification_reads;
create policy "Staff mark notifications read"
  on public.notification_reads for insert
  to authenticated
  with check (
    user_id = auth.uid()
    and exists (select 1 from public.notifications n where n.id = notification_id and public.has_permission(n.permission))
  );

revoke all on table public.notifications, public.notification_reads from anon, authenticated;
grant select on table public.notifications to authenticated;
grant select on table public.notification_reads to authenticated;
grant insert (notification_id) on table public.notification_reads to authenticated;


-- ---------------------------------------------------------------------------
-- The morning job. Safe to run more than once a day: the second run finds
-- the day's notes already there and adds nothing.
-- ---------------------------------------------------------------------------

create or replace function public.generate_daily_alerts()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_today  date := public.lagos_day(now());
  v_count  integer;
  v_names  text;
  v_added  integer := 0;
  v_rows   integer;
begin
  -- Old notes are only clutter
  delete from public.notifications where created_at < now() - interval '90 days';

  select count(*), string_agg(product_name, ', ' order by product_name) filter (where rn <= 5)
  into v_count, v_names
  from (select product_name, row_number() over (order by product_name) as rn
        from public.stock_alerts where kind = 'out_of_stock') a;
  if v_count > 0 then
    insert into public.notifications (kind, title, body, link, permission, dedupe_key)
    values ('out_of_stock',
            case when v_count = 1 then '1 product is out of stock' else v_count || ' products are out of stock' end,
            v_names || case when v_count > 5 then ' and ' || (v_count - 5) || ' more' else '' end,
            '/staff/inventory', 'inventory.receive', 'out_of_stock:' || v_today)
    on conflict (dedupe_key) do nothing;
    get diagnostics v_rows = row_count;
    v_added := v_added + v_rows;
  end if;

  select count(*), string_agg(product_name, ', ' order by product_name) filter (where rn <= 5)
  into v_count, v_names
  from (select product_name, row_number() over (order by product_name) as rn
        from public.stock_alerts where kind = 'low_stock') a;
  if v_count > 0 then
    insert into public.notifications (kind, title, body, link, permission, dedupe_key)
    values ('low_stock',
            case when v_count = 1 then '1 product is running low' else v_count || ' products are running low' end,
            v_names || case when v_count > 5 then ' and ' || (v_count - 5) || ' more' else '' end
              || '. Add them to a purchase order in one click from the orders page.',
            '/staff/purchase-orders', 'purchasing.manage', 'low_stock:' || v_today)
    on conflict (dedupe_key) do nothing;
    get diagnostics v_rows = row_count;
    v_added := v_added + v_rows;
  end if;

  -- Expiring within 30 days: time enough to sell it first or return it
  select count(*) into v_count
  from public.stock_alerts
  where kind = 'expiring' and expiry_date <= current_date + 30;
  if v_count > 0 then
    insert into public.notifications (kind, title, body, link, permission, dedupe_key)
    values ('expiring',
            case when v_count = 1 then '1 batch expires within 30 days' else v_count || ' batches expire within 30 days' end,
            'Sell these first, or arrange returns with the supplier.',
            '/staff/inventory', 'inventory.adjust', 'expiring:' || v_today)
    on conflict (dedupe_key) do nothing;
    get diagnostics v_rows = row_count;
    v_added := v_added + v_rows;
  end if;

  select count(*) into v_count from public.stock_alerts where kind = 'expired';
  if v_count > 0 then
    insert into public.notifications (kind, title, body, link, permission, dedupe_key)
    values ('expired',
            case when v_count = 1 then '1 expired batch is still in stock' else v_count || ' expired batches are still in stock' end,
            'They can''t be sold. Take them off the shelf and write them off.',
            '/staff/inventory', 'inventory.adjust', 'expired:' || v_today)
    on conflict (dedupe_key) do nothing;
    get diagnostics v_rows = row_count;
    v_added := v_added + v_rows;
  end if;

  select count(*) into v_count
  from public.prescription_requests
  where review = 'pending' and status in ('received', 'reviewing') and created_at < now() - interval '1 day';
  if v_count > 0 then
    insert into public.notifications (kind, title, body, link, permission, dedupe_key)
    values ('prescriptions_waiting',
            case when v_count = 1 then '1 prescription has waited over a day for a pharmacist'
                 else v_count || ' prescriptions have waited over a day for a pharmacist' end,
            null, '/staff/prescriptions?view=check', 'prescriptions.verify', 'prescriptions_waiting:' || v_today)
    on conflict (dedupe_key) do nothing;
    get diagnostics v_rows = row_count;
    v_added := v_added + v_rows;
  end if;

  select count(*), string_agg(o.reference, ', ' order by o.expected_on) filter (where true)
  into v_count, v_names
  from public.purchase_orders o
  where o.status in ('ordered', 'part_received') and o.expected_on < current_date;
  if v_count > 0 then
    insert into public.notifications (kind, title, body, link, permission, dedupe_key)
    values ('orders_late',
            case when v_count = 1 then '1 delivery is late' else v_count || ' deliveries are late' end,
            left(v_names, 1000), '/staff/purchase-orders', 'purchasing.manage', 'orders_late:' || v_today)
    on conflict (dedupe_key) do nothing;
    get diagnostics v_rows = row_count;
    v_added := v_added + v_rows;
  end if;

  return v_added;
end;
$$;

revoke all on function public.generate_daily_alerts() from public, anon, authenticated;

-- 7am Lagos time (06:00 UTC), after the overnight availability refresh
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('daily-alerts', '0 6 * * *', 'select public.generate_daily_alerts()');
  end if;
end;
$$;
