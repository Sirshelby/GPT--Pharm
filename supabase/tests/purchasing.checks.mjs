// Suppliers, purchase orders and receiving deliveries against them.

export default async function purchasingChecks({ db, as, check, denied, STAFF }) {
  const BUYER = "b0000000-0000-4000-8000-000000000001";
  const HELPER = "b0000000-0000-4000-8000-000000000002";
  await db.exec(`
    insert into auth.users values ('${BUYER}','buyer@x.ng'), ('${HELPER}','helper@x.ng');
    insert into public.staff_members (user_id, full_name, role) values
      ('${BUYER}','Bisi Buyer','inventory_officer'), ('${HELPER}','Hauwa Helper','assistant');
  `);

  let r;
  const day = (offset) => {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() + offset);
    return d.toISOString().slice(0, 10);
  };

  console.log("\nSuppliers");
  r = await as("authenticated", BUYER,
    "insert into public.suppliers (name, phone, payment_terms, lead_time_days) values ('Emzor Wholesale', '0803 000 0000', '30 days', 3) returning id");
  check("an inventory officer can add a supplier", r.rows?.[0]?.id, r);
  const emzor = r.rows[0].id;
  r = await as("authenticated", BUYER, "insert into public.suppliers (name) values ('emzor wholesale ')");
  check("two suppliers can't have the same name", r.code === "23505", r);
  r = await as("authenticated", STAFF, "insert into public.suppliers (name) values ('Pharmacist Pick')");
  check("a pharmacist can't add suppliers", denied(r), r);
  r = await as("authenticated", HELPER, "select name from public.suppliers");
  check("an assistant who receives deliveries can see suppliers", r.rows?.length === 1, r);
  r = await as("authenticated", BUYER, "insert into public.suppliers (name, email) values ('Bad Email', 'not-an-email')");
  check("a supplier email has to look like one", r.code === "23514", r);
  r = await as("anon", null, "select * from public.suppliers");
  check("visitors can't see suppliers", denied(r) || r.rows?.length === 0, r);

  r = await as("authenticated", BUYER,
    "insert into public.products (slug, name, reorder_level) values ('cipro-500', 'Ciprofloxacin 500mg', 10), ('vit-c', 'Vitamin C', 5) returning id");
  const [cipro, vitc] = r.rows.map((row) => row.id);

  console.log("\nPurchase orders");
  r = await as("authenticated", HELPER, "insert into public.purchase_orders (supplier_id) values ($1)", [emzor]);
  check("an assistant can't raise orders", denied(r), r);
  r = await as("authenticated", BUYER, "insert into public.purchase_orders (supplier_id) values ($1) returning id, reference, status", [emzor]);
  check("an officer can start a draft order with a PO number", r.rows?.[0]?.reference?.startsWith("PO-") && r.rows[0].status === "draft", r);
  const order = r.rows[0].id;
  r = await as("authenticated", BUYER, "insert into public.purchase_orders (supplier_id, status) values ($1, 'received')", [emzor]);
  check("an order can't be created already received", denied(r), r);

  r = await as("authenticated", BUYER, "select public.place_purchase_order($1)", [order]);
  check("an empty order can't be placed", r.code === "PT400", r);

  r = await as("authenticated", BUYER,
    `insert into public.purchase_order_lines (order_id, product_id, quantity_ordered, unit_cost)
     values ($1, $2, 50, 120), ($1, $3, 10, 40) returning id`, [order, cipro, vitc]);
  check("lines can be added to a draft", r.rows?.length === 2, r);
  const [ciproLine, vitcLine] = r.rows.map((row) => row.id);

  r = await as("authenticated", BUYER, "update public.purchase_orders set status = 'received' where id = $1", [order]);
  check("the status can't be set by hand", denied(r), r);
  r = await as("authenticated", BUYER, "update public.purchase_order_lines set quantity_received = 50 where id = $1", [ciproLine]);
  check("received quantities can't be set by hand", denied(r), r);

  r = await as("authenticated", HELPER,
    "select public.receive_purchase_order_line(line_id=>$1, batch_number=>'C1', expiry_date=>$2, quantity=>5)", [ciproLine, day(300)]);
  check("nothing can be received against a draft", r.code === "PT400", r);

  r = await as("authenticated", BUYER, "select public.place_purchase_order($1)", [order]);
  check("an officer can place the order", !r.error, r);
  r = await as("authenticated", BUYER, "select status from public.purchase_orders where id = $1", [order]);
  check("a placed order shows as ordered", r.rows?.[0]?.status === "ordered", r);
  r = await as("authenticated", BUYER, "update public.purchase_order_lines set quantity_ordered = 500 where id = $1", [ciproLine]);
  check("lines are locked once the order is placed", r.rows?.length === 0 || denied(r), r);
  r = await as("authenticated", BUYER, "select quantity_ordered from public.purchase_order_lines where id = $1", [ciproLine]);
  check("the line really is unchanged", r.rows?.[0]?.quantity_ordered === 50, r);
  r = await as("authenticated", BUYER, "update public.purchase_orders set supplier_invoice_number = 'INV-883' where id = $1 returning id", [order]);
  check("the supplier's invoice number can be added after ordering", r.rows?.length === 1, r);
  r = await as("authenticated", BUYER,
    "insert into public.suppliers (name) values ('Other Supplier') returning id");
  r = await as("authenticated", BUYER, "update public.purchase_orders set supplier_id = $2 where id = $1", [order, r.rows[0].id]);
  check("the supplier can't be swapped after ordering", r.code === "PT400", r);

  console.log("\nReceiving deliveries");
  const receiveLine = (who, line, batch, qty, extra = {}) =>
    as("authenticated", who,
      "select public.receive_purchase_order_line(line_id=>$1, batch_number=>$2, expiry_date=>$3, quantity=>$4, unit_cost=>$5) as id",
      [line, batch, extra.expiry ?? day(300), qty, extra.cost ?? null]);

  r = await receiveLine(STAFF, ciproLine, "C1", 5);
  check("a pharmacist without receiving rights can't receive", r.code === "PT403", r);
  r = await receiveLine(HELPER, ciproLine, "C1", 60);
  check("more than was ordered can't be received", r.code === "PT400", r);
  r = await receiveLine(HELPER, ciproLine, "C1", 30);
  check("an assistant can receive part of a delivery", r.rows?.[0]?.id, r);
  const batch = r.rows[0].id;

  r = await as("authenticated", BUYER, "select quantity, unit_cost from public.stock_batches where id = $1", [batch]);
  check("the stock goes into a batch at the order's price", r.rows?.[0]?.quantity === 30 && Number(r.rows[0].unit_cost) === 120, r);
  r = await as("authenticated", BUYER,
    "select reason, reference_type, reference_id from public.stock_movements where batch_id = $1", [batch]);
  check("the movement points back at the order",
    r.rows?.[0]?.reason === "received" && r.rows[0].reference_type === "purchase_order" && r.rows[0].reference_id === order, r);
  r = await as("authenticated", BUYER, "select status from public.purchase_orders where id = $1", [order]);
  check("the order is now part received", r.rows?.[0]?.status === "part_received", r);

  r = await as("authenticated", BUYER, "select public.cancel_purchase_order($1)", [order]);
  check("a part-received order can't be cancelled", r.code === "PT400", r);

  r = await receiveLine(HELPER, ciproLine, "C2", 20, { cost: 125 });
  check("a second delivery can be a different batch at a different price", r.rows?.[0]?.id, r);
  r = await receiveLine(HELPER, vitcLine, "V1", 10);
  check("the last line can be received", r.rows?.[0]?.id, r);
  r = await as("authenticated", BUYER, "select status, finished_at is not null as done from public.purchase_orders where id = $1", [order]);
  check("a fully delivered order is marked received", r.rows?.[0]?.status === "received" && r.rows[0].done, r);
  r = await receiveLine(HELPER, vitcLine, "V1", 1);
  check("nothing more can be received once it's complete", r.code === "PT400", r);

  console.log("\nClosing and cancelling");
  r = await as("authenticated", BUYER, "insert into public.purchase_orders (supplier_id) values ($1) returning id", [emzor]);
  const shortOrder = r.rows[0].id;
  r = await as("authenticated", BUYER,
    "insert into public.purchase_order_lines (order_id, product_id, quantity_ordered) values ($1, $2, 40) returning id", [shortOrder, cipro]);
  const shortLine = r.rows[0].id;
  await as("authenticated", BUYER, "select public.place_purchase_order($1)", [shortOrder]);

  r = await as("authenticated", BUYER, "select product_id, on_order from public.reorder_suggestions where product_id = $1", [cipro]);
  check("stock already on order isn't suggested again", r.rows?.length === 0, r);

  r = await as("authenticated", BUYER, "select public.close_purchase_order($1)", [shortOrder]);
  check("an order with nothing delivered can't be closed short", r.code === "PT400", r);
  await receiveLine(HELPER, shortLine, "C3", 15);
  r = await as("authenticated", HELPER, "select public.close_purchase_order($1)", [shortOrder]);
  check("an assistant can't close orders", r.code === "PT403", r);
  r = await as("authenticated", BUYER, "select public.close_purchase_order($1)", [shortOrder]);
  check("a part-delivered order can be closed short", !r.error, r);
  r = await receiveLine(HELPER, shortLine, "C3", 5);
  check("a closed order takes no more deliveries", r.code === "PT400", r);

  r = await as("authenticated", BUYER, "insert into public.purchase_orders (supplier_id) values ($1) returning id", [emzor]);
  const draft = r.rows[0].id;
  r = await as("authenticated", BUYER, "delete from public.purchase_orders where id = $1 returning id", [draft]);
  check("a draft can be thrown away", r.rows?.length === 1, r);
  r = await as("authenticated", BUYER, "delete from public.purchase_orders where id = $1 returning id", [order]);
  check("a placed order can't be deleted", r.rows?.length === 0 || denied(r), r);

  r = await as("authenticated", BUYER, "insert into public.purchase_orders (supplier_id) values ($1) returning id", [emzor]);
  const toCancel = r.rows[0].id;
  await as("authenticated", BUYER,
    "insert into public.purchase_order_lines (order_id, product_id, quantity_ordered) values ($1, $2, 5)", [toCancel, vitc]);
  await as("authenticated", BUYER, "select public.place_purchase_order($1)", [toCancel]);
  r = await as("authenticated", BUYER, "select public.cancel_purchase_order($1)", [toCancel]);
  check("an order where nothing has arrived can be cancelled", !r.error, r);

  console.log("\nReorder suggestions");
  await db.exec(`update public.products set reorder_level = 100 where id = '${cipro}'`);
  r = await as("authenticated", BUYER,
    "select available, suggested_quantity, last_supplier_id, last_unit_cost from public.reorder_suggestions where product_id = $1", [cipro]);
  check("a product under its reorder level is suggested with its last supplier and price",
    r.rows?.[0]?.available === 65 && r.rows[0].suggested_quantity === 135 && r.rows[0].last_supplier_id === emzor, r);

  r = await as("authenticated", BUYER, "update public.suppliers set is_active = false where id = $1", [emzor]);
  r = await as("authenticated", BUYER, "insert into public.purchase_orders (supplier_id) values ($1) returning id", [emzor]);
  const offOrder = r.rows[0].id;
  await as("authenticated", BUYER,
    "insert into public.purchase_order_lines (order_id, product_id, quantity_ordered) values ($1, $2, 5)", [offOrder, vitc]);
  r = await as("authenticated", BUYER, "select public.place_purchase_order($1)", [offOrder]);
  check("orders can't be placed with a switched-off supplier", r.code === "PT400", r);

  r = await as("authenticated", BUYER, "delete from public.suppliers where id = $1", [emzor]);
  check("only admins can delete suppliers", r.rows?.length === 0 || denied(r), r);

  r = await db.query("select count(*)::int as n from public.audit_log where table_name = 'purchase_orders' and record_id = $1", [order]);
  check("order changes are recorded in the activity log", r.rows[0].n >= 3, r);

  console.log("\nInternal functions");
  for (const fn of ["refresh_all_availability()", "record_audit()", "touch_updated_at()", "keep_an_admin()"]) {
    r = await as("authenticated", BUYER, `select public.${fn}`);
    check(`staff can't call ${fn} through the API`, denied(r), r);
  }
  r = await as("anon", null, "select public.receive_stock(product_id=>$1, batch_number=>'X', expiry_date=>$2, quantity=>1)", [vitc, day(30)]);
  check("visitors can't call the stock functions at all", denied(r), r);
  r = await as("anon", null, "select public.place_purchase_order($1)", [order]);
  check("visitors can't call the order functions at all", denied(r), r);
}
