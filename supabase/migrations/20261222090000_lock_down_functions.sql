-- Supabase lets anon and authenticated call every function in public by
-- default. The ones below are only meant to run from triggers, from the
-- nightly job or from other functions, so nobody should be able to call
-- them through the API. The functions that make up the public API
-- (submit_enquiry, the stock and order functions, has_permission and
-- friends) keep their grants and check permissions themselves.

revoke execute on function
  public.touch_updated_at(),
  public.record_audit(),
  public.log_prescription_status(),
  public.keep_an_admin(),
  public.guard_admin_role(),
  public.sync_product_classification(),
  public.stock_batches_changed(),
  public.guard_purchase_order(),
  public.refresh_product_availability(uuid),
  public.refresh_all_availability()
from public, anon, authenticated;

-- Pin search_path on the few helpers that didn't set one
alter function public.touch_updated_at() set search_path = public, pg_temp;
alter function public.phone_key(text) set search_path = public, pg_temp;
alter function public.sync_product_classification() set search_path = public, pg_temp;
alter function public.guard_purchase_order() set search_path = public, pg_temp;

-- Stock and order changes are for signed-in staff only; visitors calling
-- them would be refused anyway, but there's no reason to offer them
revoke execute on function
  public.receive_stock(uuid, text, date, integer, numeric, text, text),
  public.adjust_stock(uuid, integer, text, text),
  public.set_batch_status(uuid, text),
  public.place_purchase_order(uuid),
  public.cancel_purchase_order(uuid),
  public.close_purchase_order(uuid),
  public.receive_purchase_order_line(uuid, text, date, integer, numeric, text)
from public, anon;
