-- What needs attention in the stockroom, for the Inventory page and, later,
-- the dashboard and notifications.
--
--   low_stock      in-date stock at or below the product's reorder level
--   out_of_stock   none left that can be sold
--   expiring       a batch with stock that expires within 90 days
--   expired        a batch past its expiry date that still has stock on the
--                  shelf and needs taking out
--
-- Only products that are tracked (have batches) and not archived count.

create or replace view public.stock_alerts
with (security_invoker = true)
as
select
  'out_of_stock'::text as kind,
  p.id as product_id,
  p.name as product_name,
  null::uuid as batch_id,
  null::text as batch_number,
  null::date as expiry_date,
  s.available as quantity
from public.products p
join public.product_stock s on s.product_id = p.id
where s.is_tracked and not p.is_archived and s.available = 0

union all

select 'low_stock', p.id, p.name, null, null, null, s.available
from public.products p
join public.product_stock s on s.product_id = p.id
where s.is_tracked and not p.is_archived and s.available > 0 and s.available <= p.reorder_level

union all

select
  case when b.expiry_date <= current_date then 'expired' else 'expiring' end,
  p.id, p.name, b.id, b.batch_number, b.expiry_date, b.quantity
from public.stock_batches b
join public.products p on p.id = b.product_id
where b.quantity > 0 and b.status <> 'recalled' and b.expiry_date <= current_date + 90;

grant select on public.stock_alerts to authenticated;
