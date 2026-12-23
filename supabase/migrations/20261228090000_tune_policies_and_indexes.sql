-- Two speed-ups the Supabase advisor flagged. Nothing here changes who can
-- see or do what.
--
-- 1. Policies that compare a column with auth.uid() ran the function once
--    per row. Wrapped in a subquery, Postgres runs it once per query.
-- 2. Foreign keys without an index make deletes on the parent table (a
--    product, a staff login) scan the whole child table, and slow down
--    the lookups the dashboard does by those columns.

alter policy "Staff see what they've read" on public.notification_reads
  using (user_id = (select auth.uid()));

alter policy "Staff mark notifications read" on public.notification_reads
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.notifications n where n.id = notification_id and public.has_permission(n.permission))
  );

alter policy "Customers see themselves, staff see customers" on public.customers
  using (id = (select auth.uid()) or public.has_permission('customers.view'));

alter policy "Customers create their own profile" on public.customers
  with check (id = (select auth.uid()));

alter policy "Customers and staff update profiles" on public.customers
  using (id = (select auth.uid()) or public.has_permission('customers.manage'))
  with check (id = (select auth.uid()) or public.has_permission('customers.manage'));

alter policy "Customers see their addresses, staff see all" on public.customer_addresses
  using (customer_id = (select auth.uid()) or public.has_permission('customers.view'));

alter policy "Customers add addresses" on public.customer_addresses
  with check (customer_id = (select auth.uid()));

alter policy "Customers edit their addresses" on public.customer_addresses
  using (customer_id = (select auth.uid()))
  with check (customer_id = (select auth.uid()));

alter policy "Customers remove their addresses" on public.customer_addresses
  using (customer_id = (select auth.uid()));

alter policy "Staff add customer notes" on public.customer_notes
  with check (public.has_permission('customers.manage') and created_by = (select auth.uid()));

alter policy "Customers see their orders, staff see all" on public.orders
  using (customer_id = (select auth.uid()) or public.has_permission('orders.view'));

alter policy "Order lines follow their order" on public.order_items
  using (exists (select 1 from public.orders o
                 where o.id = order_id and (o.customer_id = (select auth.uid()) or public.has_permission('orders.view'))));

alter policy "Order history follows its order" on public.order_events
  using (exists (select 1 from public.orders o
                 where o.id = order_id and (o.customer_id = (select auth.uid()) or public.has_permission('orders.view'))));


create index if not exists products_category_idx on public.products (category_id);
create index if not exists enquiries_product_idx on public.enquiries (product_id);
create index if not exists enquiries_handled_by_idx on public.enquiries (handled_by);
create index if not exists order_items_product_idx on public.order_items (product_id);
create index if not exists order_events_changed_by_idx on public.order_events (changed_by);
create index if not exists refund_items_sale_item_idx on public.refund_items (sale_item_id);
create index if not exists refunds_refunded_by_idx on public.refunds (refunded_by);
create index if not exists sale_items_prescription_item_idx on public.sale_items (prescription_item_id);
create index if not exists sales_discount_by_idx on public.sales (discount_by);
create index if not exists stock_movements_created_by_idx on public.stock_movements (created_by);
create index if not exists purchase_orders_created_by_idx on public.purchase_orders (created_by);
create index if not exists dispensings_dispensed_by_idx on public.dispensings (dispensed_by);
create index if not exists prescription_requests_assigned_to_idx on public.prescription_requests (assigned_to);
create index if not exists prescription_requests_reviewed_by_idx on public.prescription_requests (reviewed_by);
create index if not exists prescription_request_events_changed_by_idx on public.prescription_request_events (changed_by);
create index if not exists customer_notes_created_by_idx on public.customer_notes (created_by);
create index if not exists notification_reads_user_idx on public.notification_reads (user_id);
create index if not exists notifications_permission_idx on public.notifications (permission);
create index if not exists role_permissions_permission_idx on public.role_permissions (permission);
