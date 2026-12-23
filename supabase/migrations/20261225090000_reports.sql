-- Reports for managers: takings by day, what sold, what the stock on the
-- shelf is worth, and who did what at the till and dispensary.
--
-- They're functions rather than views so the date range is applied before
-- anything is added up, and so only people with reports.view can run them.
-- Days are Lagos days, not UTC ones.

create or replace function public.lagos_day(at timestamptz)
returns date
language sql
immutable
set search_path = pg_catalog
as $$
  select (at at time zone 'Africa/Lagos')::date;
$$;

create or replace function public.check_report_range(from_date date, to_date date)
returns void
language plpgsql
stable
set search_path = public, pg_temp
as $$
begin
  if not public.has_permission('reports.view') then
    raise exception 'Your role can''t see reports.' using errcode = 'PT403';
  end if;
  if from_date is null or to_date is null or from_date > to_date then
    raise exception 'Choose a start date on or before the end date.' using errcode = 'PT400';
  end if;
  if to_date - from_date > 366 then
    raise exception 'Reports cover a year at most. Choose a shorter range.' using errcode = 'PT400';
  end if;
end;
$$;

-- Sales indexed by their Lagos day, for the date filters below
create index if not exists sales_lagos_day_idx on public.sales (public.lagos_day(created_at));
create index if not exists refunds_lagos_day_idx on public.refunds (public.lagos_day(created_at));


-- ---------------------------------------------------------------------------
-- Takings by day
--
-- cost is what the stock sold cost us, from the batch prices recorded when
-- it was received, less anything returned to the shelf. Stock received
-- without a price counts as nothing, so uncosted_items says how many items
-- that was, and the margin can be read with that in mind.
-- ---------------------------------------------------------------------------

create or replace function public.report_sales(from_date date, to_date date)
returns table (
  day             date,
  sales           integer,
  gross           numeric,
  discounts       numeric,
  takings         numeric,
  refunds         numeric,
  net             numeric,
  vat             numeric,
  cost            numeric,
  uncosted_items  integer,
  cash            numeric,
  card            numeric,
  transfer        numeric,
  dispensed       integer
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.check_report_range(from_date, to_date);

  return query
  with days as (
    select d::date as day from generate_series(from_date, to_date, interval '1 day') as d
  ),
  sold as (
    select
      public.lagos_day(s.created_at) as day,
      count(*)::int as sales,
      sum(s.subtotal) as gross,
      sum(s.discount) as discounts,
      sum(s.total) as takings,
      sum(s.vat_total) as vat,
      sum(s.total) filter (where s.payment_method = 'cash') as cash,
      sum(s.total) filter (where s.payment_method = 'card') as card,
      sum(s.total) filter (where s.payment_method = 'transfer') as transfer,
      count(*) filter (where s.prescription_id is not null)::int as dispensed
    from public.sales s
    where public.lagos_day(s.created_at) between from_date and to_date
    group by 1
  ),
  costs as (
    select
      public.lagos_day(s.created_at) as day,
      sum((sb.quantity - sb.quantity_returned) * coalesce(b.unit_cost, 0)) as cost,
      coalesce(sum(sb.quantity - sb.quantity_returned) filter (where b.unit_cost is null), 0)::int as uncosted
    from public.sales s
    join public.sale_items i on i.sale_id = s.id
    join public.sale_item_batches sb on sb.sale_item_id = i.id
    join public.stock_batches b on b.id = sb.batch_id
    where public.lagos_day(s.created_at) between from_date and to_date
    group by 1
  ),
  refunded as (
    select public.lagos_day(r.created_at) as day, sum(r.amount) as refunds
    from public.refunds r
    where public.lagos_day(r.created_at) between from_date and to_date
    group by 1
  )
  select
    d.day,
    coalesce(s.sales, 0),
    coalesce(s.gross, 0),
    coalesce(s.discounts, 0),
    coalesce(s.takings, 0),
    coalesce(r.refunds, 0),
    coalesce(s.takings, 0) - coalesce(r.refunds, 0),
    coalesce(s.vat, 0),
    coalesce(c.cost, 0),
    coalesce(c.uncosted, 0),
    coalesce(s.cash, 0),
    coalesce(s.card, 0),
    coalesce(s.transfer, 0),
    coalesce(s.dispensed, 0)
  from days d
  left join sold s on s.day = d.day
  left join costs c on c.day = d.day
  left join refunded r on r.day = d.day
  order by d.day;
end;
$$;


-- ---------------------------------------------------------------------------
-- What sold, best first. Revenue is after discounts and refunds.
-- ---------------------------------------------------------------------------

create or replace function public.report_products(from_date date, to_date date)
returns table (
  product_id    uuid,
  product_name  text,
  quantity      integer,
  dispensed     integer,
  revenue       numeric,
  cost          numeric,
  uncosted      integer
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.check_report_range(from_date, to_date);

  return query
  with lines as (
    select
      i.id,
      i.product_id,
      i.product_name,
      i.quantity - i.quantity_refunded as quantity,
      case when s.prescription_id is not null then i.quantity - i.quantity_refunded else 0 end as dispensed,
      case when s.subtotal > 0 then round(i.line_total * s.total / s.subtotal, 2) else 0 end
        - coalesce((select sum(ri.amount) from public.refund_items ri where ri.sale_item_id = i.id), 0) as revenue
    from public.sales s
    join public.sale_items i on i.sale_id = s.id
    where public.lagos_day(s.created_at) between from_date and to_date
  ),
  costs as (
    select
      sb.sale_item_id,
      sum((sb.quantity - sb.quantity_returned) * coalesce(b.unit_cost, 0)) as cost,
      coalesce(sum(sb.quantity - sb.quantity_returned) filter (where b.unit_cost is null), 0)::int as uncosted
    from public.sale_item_batches sb
    join public.stock_batches b on b.id = sb.batch_id
    where sb.sale_item_id in (select id from lines)
    group by sb.sale_item_id
  )
  select
    l.product_id,
    -- The name as sold; a product renamed since shows under its new name
    coalesce(p.name, min(l.product_name)),
    sum(l.quantity)::int,
    sum(l.dispensed)::int,
    sum(l.revenue),
    coalesce(sum(c.cost), 0),
    coalesce(sum(c.uncosted), 0)::int
  from lines l
  left join costs c on c.sale_item_id = l.id
  left join public.products p on p.id = l.product_id
  group by l.product_id, p.name
  order by sum(l.revenue) desc, 2;
end;
$$;


-- ---------------------------------------------------------------------------
-- What the sellable stock is worth today, at cost and at shelf price
-- ---------------------------------------------------------------------------

create or replace function public.report_stock_value()
returns table (
  product_id     uuid,
  product_name   text,
  available      integer,
  cost_value     numeric,
  retail_value   numeric,
  uncosted       integer,
  next_expiry    date
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.has_permission('reports.view') then
    raise exception 'Your role can''t see reports.' using errcode = 'PT403';
  end if;

  return query
  select
    p.id,
    p.name,
    sum(b.quantity)::int,
    sum(b.quantity * coalesce(b.unit_cost, 0)),
    case when p.price is null then null else sum(b.quantity) * p.price end,
    coalesce(sum(b.quantity) filter (where b.unit_cost is null), 0)::int,
    min(b.expiry_date)
  from public.stock_batches b
  join public.products p on p.id = b.product_id
  where b.status = 'active' and b.quantity > 0 and b.expiry_date > current_date
  group by p.id, p.name, p.price
  order by 4 desc, 2;
end;
$$;


-- ---------------------------------------------------------------------------
-- Who did what: sales rung up, refunds given, prescriptions checked and
-- dispensed
-- ---------------------------------------------------------------------------

create or replace function public.report_staff(from_date date, to_date date)
returns table (
  user_id      uuid,
  full_name    text,
  sales        integer,
  takings      numeric,
  refunds      integer,
  refunded     numeric,
  approved     integer,
  rejected     integer,
  dispensings  integer
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.check_report_range(from_date, to_date);

  return query
  with activity as (
    select s.sold_by as user_id, 1 as sales, s.total as takings, 0 as refunds, 0::numeric as refunded,
           0 as approved, 0 as rejected, 0 as dispensings
    from public.sales s where public.lagos_day(s.created_at) between from_date and to_date
    union all
    select r.refunded_by, 0, 0, 1, r.amount, 0, 0, 0
    from public.refunds r where public.lagos_day(r.created_at) between from_date and to_date
    union all
    select q.reviewed_by, 0, 0, 0, 0, (q.review = 'approved')::int, (q.review = 'rejected')::int, 0
    from public.prescription_requests q
    where q.reviewed_at is not null and public.lagos_day(q.reviewed_at) between from_date and to_date
    union all
    select d.dispensed_by, 0, 0, 0, 0, 0, 0, 1
    from public.dispensings d where public.lagos_day(d.created_at) between from_date and to_date
  )
  select
    a.user_id,
    coalesce(m.full_name, 'Former staff member'),
    sum(a.sales)::int,
    sum(a.takings),
    sum(a.refunds)::int,
    sum(a.refunded),
    sum(a.approved)::int,
    sum(a.rejected)::int,
    sum(a.dispensings)::int
  from activity a
  left join public.staff_members m on m.user_id = a.user_id
  where a.user_id is not null
  group by a.user_id, m.full_name
  order by 4 desc, 2;
end;
$$;

revoke all on function public.check_report_range(date, date) from public, anon, authenticated;
revoke all on function public.lagos_day(timestamptz) from public, anon;
grant execute on function public.lagos_day(timestamptz) to authenticated;

revoke all on function public.report_sales(date, date), public.report_products(date, date),
                       public.report_stock_value(), public.report_staff(date, date) from public, anon;
grant execute on function public.report_sales(date, date), public.report_products(date, date),
                          public.report_stock_value(), public.report_staff(date, date) to authenticated;
