// Online orders: the switch, placing an order, and staff fulfilling it.

export default async function orderChecks({ db, as, check, denied, ADMIN, STAFF, RANDO }) {
  const NGOZI = "e1000000-0000-4000-8000-000000000001";
  const EMEKA = "e1000000-0000-4000-8000-000000000002";
  const TILL = "e1000000-0000-4000-8000-000000000003";
  const HELPER = "e1000000-0000-4000-8000-000000000004";
  await db.exec(`
    insert into auth.users values ('${NGOZI}','ngozi@x.ng'), ('${EMEKA}','emeka@x.ng'), ('${TILL}','till9@x.ng'), ('${HELPER}','help@x.ng');
    insert into public.staff_members (user_id, full_name, role) values
      ('${TILL}','Tola Cashier','cashier'), ('${HELPER}','Hauwa Assistant','assistant');
  `);
  await as("authenticated", NGOZI, "insert into public.customers (full_name, phone) values ('Ngozi Eze', '0803 222 3333')");
  await as("authenticated", EMEKA, "insert into public.customers (full_name, phone) values ('Emeka Obi', '0809 444 5555')");
  let r = await as("authenticated", NGOZI,
    "insert into public.customer_addresses (address, landmark) values ('7 Gana Street, Maitama', 'Transcorp') returning id");
  const ngoziHome = r.rows[0].id;
  r = await as("authenticated", EMEKA, "insert into public.customer_addresses (address) values ('3 Ahmadu Bello Way, Garki') returning id");
  const emekaHome = r.rows[0].id;

  const day = (offset) => new Date(Date.now() + offset * 864e5).toISOString().slice(0, 10);
  r = await as("authenticated", ADMIN,
    `insert into public.products (slug, name, price, classification, is_published, in_stock) values
       ('web-vitc', 'Vitamin C 1000mg', 2500, 'general', true, true),
       ('web-plasters', 'Plasters', 800, 'otc', true, true),
       ('web-lora', 'Loratadine 10mg', 1200, 'pharmacy_only', true, true),
       ('web-hidden', 'Not on the website', 900, 'otc', false, true),
       ('web-ask', 'Ask for price', null, 'otc', true, true)
     returning id`);
  const [vitc, plasters, lora, hidden, unpriced] = r.rows.map((row) => row.id);
  for (const [product, quantity] of [[vitc, 10], [plasters, 3], [lora, 10], [hidden, 10], [unpriced, 10]]) {
    await as("authenticated", ADMIN,
      "select public.receive_stock(product_id=>$1, batch_number=>'WEB1', expiry_date=>$2, quantity=>$3)", [product, day(300), quantity]);
  }

  const order = (uid, items, fulfilment = "pickup", address = null, note = null) =>
    as(uid ? "authenticated" : "anon", uid,
      "select public.place_order(items=>$1::jsonb, fulfilment=>$2, address_id=>$3, notes=>$4) as ref",
      [JSON.stringify(items), fulfilment, address, note]);
  const line = (product_id, quantity = 1) => ({ product_id, quantity });

  console.log("\nThe switch");
  r = await as("anon", null, "select public.online_orders_open() as open");
  check("orders start switched off, and visitors can ask", r.rows?.[0]?.open === false, r);
  r = await order(NGOZI, [line(vitc)]);
  check("nobody can order while it's off", r.code === "PT400" && /not taking orders/.test(r.error), r);
  r = await as("authenticated", ADMIN, "update public.business_settings set online_orders = true");
  check("it can't be switched on without the licence number", r.code === "PT400", r);
  r = await as("authenticated", STAFF, "update public.business_settings set online_orders = true, online_licence_number = 'PCN/EP/123'");
  check("only admins can switch it on", r.affected === 0 || denied(r), r);
  r = await as("authenticated", ADMIN, "update public.business_settings set online_orders = true, online_licence_number = 'PCN/EP/123'");
  check("an admin can switch it on once the licence is in", r.affected === 1, r);

  console.log("\nPlacing an order");
  r = await order(null, [line(vitc)]);
  check("visitors have to log in", denied(r), r);
  r = await order(STAFF, [line(vitc)]);
  check("staff without a customer profile can't order", r.code === "PT403", r);
  r = await order(NGOZI, [line(lora)]);
  check("pharmacy medicines can't be ordered online", r.code === "PT400" && /pharmacist/.test(r.error), r);
  r = await order(NGOZI, [line(hidden)]);
  check("nor unpublished products", r.code === "PT400", r);
  r = await order(NGOZI, [line(unpriced)]);
  check("nor anything without a price", r.code === "PT400", r);
  r = await order(NGOZI, [line(plasters, 4)]);
  check("nor more than there is in stock", r.code === "PT409", r);
  r = await order(NGOZI, [line(vitc, 21)]);
  check("twenty of one thing is the most", r.code === "PT400", r);
  r = await order(NGOZI, [line(vitc)], "delivery", emekaHome);
  check("delivery has to go to one of your own addresses", r.code === "PT400", r);
  r = await order(NGOZI, []);
  check("an empty basket is refused", r.code === "PT400", r);

  r = await order(NGOZI, [line(vitc, 2), line(plasters, 1), line(vitc, 1)], "delivery", ngoziHome, "Ring the gate bell");
  const ref = r.rows?.[0]?.ref;
  check("a customer can order for delivery", /^W-\d{6}$/.test(ref ?? ""), r);
  r = await as("authenticated", NGOZI, "select id, status, subtotal, delivery_address, full_name from public.orders where reference = $1", [ref]);
  const orderId = r.rows?.[0]?.id;
  check("priced from the catalogue, with their address and name copied in",
    r.rows?.[0]?.status === "placed" && Number(r.rows[0].subtotal) === 8300 &&
      r.rows[0].delivery_address === "7 Gana Street, Maitama (near Transcorp)" && r.rows[0].full_name === "Ngozi Eze", r);
  r = await as("authenticated", NGOZI, "select product_name, quantity from public.order_items where order_id = $1 order by product_name", [orderId]);
  check("the same product twice becomes one line", r.rows?.length === 2 && r.rows[1].quantity === 3, r);
  r = await as("authenticated", NGOZI, "insert into public.orders (fulfilment, full_name, phone, subtotal) values ('pickup', 'x', '08030000000', 0)");
  check("orders can't be written directly", denied(r), r);
  r = await as("authenticated", NGOZI, "update public.order_items set unit_price = 1 where order_id = $1", [orderId]);
  check("or their prices changed", denied(r) || r.affected === 0, r);
  r = await as("authenticated", EMEKA, "select count(*)::int as n from public.orders");
  check("customers don't see each other's orders", r.rows?.[0]?.n === 0, r);
  r = await as("authenticated", HELPER, "select count(*)::int as n from public.notifications where kind = 'new_order'");
  check("staff who handle orders get a notification", r.rows?.[0]?.n === 1, r);
  r = await as("authenticated", TILL, "select count(*)::int as n from public.orders");
  check("a cashier doesn't see website orders", r.rows?.[0]?.n === 0, r);

  console.log("\nFulfilling it");
  const move = (uid, status, note = null) =>
    as("authenticated", uid, "select public.update_order_status($1, $2, $3)", [orderId, status, note]);
  const handOver = (uid, method = "cash", paid = null) =>
    as("authenticated", uid, "select public.complete_order(order_id=>$1, payment_method=>$2, amount_paid=>$3) as sale", [orderId, method, paid]);

  r = await move(TILL, "confirmed");
  check("a cashier can't move orders along", r.code === "PT403", r);
  r = await move(HELPER, "ready");
  check("an order can't skip being confirmed", r.code === "PT400", r);
  r = await move(HELPER, "confirmed", "Called, all in stock");
  check("an assistant can confirm it", !r.error, r);
  r = await handOver(STAFF);
  check("it can't be handed over before it's packed", r.code === "PT400", r);
  await move(HELPER, "ready");
  r = await move(HELPER, "out_for_delivery");
  check("then send it out", !r.error, r);
  r = await handOver(HELPER);
  check("handing over takes payment, so an assistant without the till can't", r.code === "PT403", r);
  r = await handOver(STAFF, "cash", 10000);
  const saleId = r.rows?.[0]?.sale;
  check("a pharmacist can hand it over and take payment", saleId, r);
  r = await db.query("select s.total, s.order_id, s.change_given, o.status, o.sale_id from public.sales s join public.orders o on o.id = s.order_id where s.id = $1", [saleId]);
  check("which records the sale against the order", Number(r.rows[0]?.total) === 8300 && r.rows[0].status === "completed" &&
    r.rows[0].sale_id === saleId && Number(r.rows[0].change_given) === 1700, r);
  r = await db.query("select available from public.product_stock where product_id = $1", [plasters]);
  check("and takes the stock", r.rows[0].available === 2, r);
  r = await handOver(STAFF);
  check("handing it over twice gives back the same sale", r.rows?.[0]?.sale === saleId, r);
  r = await move(HELPER, "cancelled", "Too late");
  check("a completed order can't be cancelled", r.code === "PT400", r);
  r = await as("authenticated", NGOZI, "select status, note from public.order_events where order_id = $1 order by id", [orderId]);
  check("the customer can follow every step", r.rows?.map((e) => e.status).join(",") === "placed,confirmed,ready,out_for_delivery,completed", r);

  console.log("\nCancelling");
  r = await order(EMEKA, [line(vitc)]);
  r = await as("authenticated", EMEKA, "select id from public.orders where reference = $1", [r.rows?.[0]?.ref]);
  const emekaOrder = r.rows[0].id;
  r = await as("authenticated", NGOZI, "select public.cancel_my_order($1)", [emekaOrder]);
  check("customers can't cancel someone else's order", r.code === "PT400", r);
  r = await as("authenticated", HELPER, "select public.update_order_status($1, 'cancelled', '')", [emekaOrder]);
  check("staff have to say why they cancel", r.code === "PT400", r);
  r = await as("authenticated", EMEKA, "select public.cancel_my_order($1)", [emekaOrder]);
  check("a customer can cancel their own order before it's packed", !r.error, r);
  r = await as("authenticated", EMEKA, "select status, cancel_reason from public.orders where id = $1", [emekaOrder]);
  check("and it says who cancelled it", r.rows?.[0]?.status === "cancelled" && /customer/.test(r.rows[0].cancel_reason), r);

  console.log("\nLimits");
  for (let i = 0; i < 3; i++) await order(EMEKA, [line(vitc)]);
  r = await order(EMEKA, [line(vitc)]);
  check("no more than three open orders at once", r.code === "PT429", r);

  r = await as("authenticated", EMEKA, "select public.delete_my_account()");
  r = await db.query("select count(*)::int as n, count(customer_id)::int as linked from public.orders where full_name = 'Emeka Obi'");
  check("a deleted account's orders stay as sales records, unlinked", r.rows[0].n === 4 && r.rows[0].linked === 0, r);

  await as("authenticated", ADMIN, "update public.business_settings set online_orders = false");
  r = await order(NGOZI, [line(vitc)]);
  check("switching it off stops new orders straight away", r.code === "PT400", r);
}
