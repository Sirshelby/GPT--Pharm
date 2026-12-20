-- Activity log: who changed what, written by the database itself so it
-- can't be skipped or edited from the dashboard.
--
-- For updates only the columns that changed are kept. Inserts made by
-- visitors (messages, prescription requests) aren't logged at all, because
-- the record itself already says when it arrived.
--
-- When a record is permanently deleted, for example after a data erasure
-- request, its earlier log entries keep the fact that something happened
-- but lose the values, so the log doesn't quietly hold on to what was erased.

create table if not exists public.audit_log (
  id          bigint generated always as identity primary key,
  table_name  text not null,
  record_id   text not null,
  action      text not null check (action in ('insert', 'update', 'delete')),
  actor       uuid references auth.users (id) on delete set null,
  old_values  jsonb,
  new_values  jsonb,
  created_at  timestamptz not null default now()
);

create index if not exists audit_log_created_idx on public.audit_log (created_at desc);
create index if not exists audit_log_record_idx on public.audit_log (table_name, record_id, created_at desc);
create index if not exists audit_log_actor_idx on public.audit_log (actor, created_at desc);

create or replace function public.record_audit()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_old     jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  v_new     jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_row     jsonb := coalesce(v_new, v_old);
  v_id      text  := coalesce(v_row ->> 'id', v_row ->> 'user_id', concat_ws('/', v_row ->> 'role', v_row ->> 'permission'));
  v_changed text[];
begin
  if tg_op = 'UPDATE' then
    select array_agg(key) into v_changed
    from jsonb_each(v_new)
    where key <> 'updated_at' and v_new -> key is distinct from v_old -> key;

    if v_changed is null then
      return new;
    end if;

    select jsonb_object_agg(key, value) into v_old from jsonb_each(v_old) where key = any (v_changed);
    select jsonb_object_agg(key, value) into v_new from jsonb_each(v_new) where key = any (v_changed);
  end if;

  if tg_op = 'DELETE' then
    update public.audit_log
    set old_values = null, new_values = null
    where table_name = tg_table_name and record_id = v_id;
    v_old := null;
  end if;

  insert into public.audit_log (table_name, record_id, action, actor, old_values, new_values)
  values (tg_table_name, v_id, lower(tg_op), auth.uid(), v_old, v_new);

  return coalesce(new, old);
end;
$$;

-- Everything staff can change
do $$
declare
  t text;
begin
  foreach t in array array['staff_members', 'role_permissions', 'products', 'product_categories'] loop
    execute format('drop trigger if exists %1$s_audit on public.%1$I', t);
    execute format(
      'create trigger %1$s_audit after insert or update or delete on public.%1$I
       for each row execute function public.record_audit()', t);
  end loop;

  -- Records customers send in: log what staff do with them, not the arrival
  foreach t in array array['prescription_requests', 'enquiries', 'signups'] loop
    execute format('drop trigger if exists %1$s_audit on public.%1$I', t);
    execute format(
      'create trigger %1$s_audit after update or delete on public.%1$I
       for each row execute function public.record_audit()', t);
  end loop;
end;
$$;

alter table public.audit_log enable row level security;

drop policy if exists "Managers can read the activity log" on public.audit_log;
create policy "Managers can read the activity log"
  on public.audit_log for select
  to authenticated
  using (public.has_permission('audit.view'));

revoke all on table public.audit_log from anon, authenticated;
grant select on table public.audit_log to authenticated;
