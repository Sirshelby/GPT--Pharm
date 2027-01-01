// Packs, strips and single tablets: receiving, selling, dispensing,
// refunds, reorder levels and reports.

export default async function packsChecks({ db, as, check, denied, ADMIN, STAFF }) {
  let r;
  const day = (offset) => {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() + offset);
    return d.toISOString().slice(0, 10);
  };
  const admin = (sql, params) => as("authenticated", ADMIN, sql, params);

  console.log("\nPacks, strips and tablets");
  r = await admin(
    `insert into public.products (slug, name, price, classification, reorder_level, units_per_pack, unit_name, unit_price, strip_size, strip_price) values
       ('pk-para', 'Pack paracetamol', 1700, 'otc', 2, 12, 'tablet', 160, 4, 600),
       ('pk-fluco', 'Pack fluconazole', 6940, 'pom', 0, 10, 'capsule', null, null, null)
     returning id`);
  check("a product can say what's in its pack", r.rows?.length === 2, r);
  const [para, fluco] = r.rows.map((row) => row.id);

  for (const [what, set] of [
    ["a strip that doesn't divide into the pack", "strip_size = 5"],
    ["a strip with no price", "strip_price = null"],
    ["a pack of several with no name for one", "unit_name = null"],
    ["a single price on a pack of one", "units_per_pack = 1, unit_name = null, strip_size = null, strip_price = null"],
  ]) {
    r = await admin(`update public.products set ${set} where id = $1`, [para]);
    check(`${what} is refused`, r.code === "23514", r);
  }

  // 3 packs at 1,200 each, 5 loose: 41 tablets
  r = await admin("select public.receive_stock(product_id=>$1, batch_number=>'PK1', expiry_date=>$2, quantity=>41, unit_cost=>1200)", [para, day(300)]);
  await admin("select public.receive_stock(product_id=>$1, batch_number=>'PK2', expiry_date=>$2, quantity=>30, unit_cost=>5000)", [fluco, day(300)]);
  const stockOf = async (id) => (await admin("select available from public.product_stock where product_id = $1", [id])).rows[0].available;
  check("stock is counted in tablets", (await stockOf(para)) === 41, r);
  r = await admin("update public.products set units_per_pack = 24 where id = $1", [para]);
  check("the number in a pack can't change while there's stock", r.code === "PT400", r);

  const sell = (items, key = null) =>
    admin("select public.complete_sale(items=>$1::jsonb, payment_method=>'card', client_key=>$2) as id", [JSON.stringify(items), key]);
  r = await sell([
    { product_id: para, quantity: 1 },
    { product_id: para, quantity: 2, sold_as: "strip" },
    { product_id: para, quantity: 3, sold_as: "unit" },
  ]);
  const sale = r.rows?.[0]?.id;
  check("one sale can mix packs, strips and tablets", Boolean(sale), r);
  r = await admin("select quantity, units_each, unit_label, unit_price::float as price from public.sale_items where sale_id = $1 order by units_each desc", [sale]);
  check("each is its own line, at its own price",
    JSON.stringify(r.rows) === JSON.stringify([
      { quantity: 1, units_each: 12, unit_label: null, price: 1700 },
      { quantity: 2, units_each: 4, unit_label: "strip of 4", price: 600 },
      { quantity: 3, units_each: 1, unit_label: "tablet", price: 160 },
    ]), r);
  r = await admin("select total::float as total from public.sales where id = $1", [sale]);
  check("and the total adds up (1,700 + 1,200 + 480)", r.rows?.[0]?.total === 3380, r);
  check("23 tablets leave the shelf", (await stockOf(para)) === 18, {});
  r = await sell([{ product_id: para, quantity: 2 }]);
  check("two packs can't come out of 18 tablets", r.code === "PT409", r);
  r = await sell([{ product_id: para, quantity: 1, sold_as: "crate" }]);
  check("a made-up way of selling is refused", r.code === "PT400", r);

  r = await admin("select id from public.sale_items where sale_id = $1 and unit_label = 'strip of 4'", [sale]);
  r = await admin("select public.refund_sale($1, $2::jsonb, 'Sealed strip back', true) as id", [sale, JSON.stringify([{ sale_item_id: r.rows[0].id, quantity: 1 }])]);
  check("a strip can be refunded", r.rows?.[0]?.id, r);
  r = await admin("select amount::float as amount from public.refunds where id = $1", [r.rows[0].id]);
  check("at the strip price, with its 4 tablets back on the shelf", r.rows?.[0]?.amount === 600 && (await stockOf(para)) === 22, r);

  r = await admin("select kind from public.stock_alerts where product_id = $1 and batch_id is null", [para]);
  check("the reorder level is in packs (22 tablets is under 2 packs)", r.rows?.[0]?.kind === "low_stock", r);
  r = await admin("select suggested_quantity from public.reorder_suggestions where product_id = $1", [para]);
  check("and so is the suggested order (up to 4 packs, less the 1 full one)", r.rows?.[0]?.suggested_quantity === 3, r);

  r = await admin("select quantity, revenue::float as revenue, cost::float as cost from public.report_products(public.lagos_day(now()), public.lagos_day(now())) where product_id = $1", [para]);
  check("the report costs 19 tablets at a twelfth of a pack each", r.rows?.[0]?.quantity === 19 && r.rows[0].revenue === 2780 && r.rows[0].cost === 1900, r);
  r = await admin("select retail_value::float as retail, cost_value::float as cost from public.report_stock_value() where product_id = $1", [para]);
  check("and values 22 tablets as part packs", r.rows?.[0]?.retail === 3116.67 && r.rows[0].cost === 2200, r);

  console.log("\nDispensing by the tablet");
  const prescribe = async (product, quantity) => {
    r = await as("authenticated", STAFF, "select public.record_walk_in_prescription(full_name=>'Pack Patient', phone=>'08031112222') as id");
    const rx = r.rows[0].id;
    r = await as("authenticated", STAFF,
      "insert into public.prescription_items (request_id, medicine, product_id, quantity) values ($1, 'As written', $2, $3) returning id", [rx, product, quantity]);
    const line = r.rows[0].id;
    await as("authenticated", STAFF, "select public.approve_prescription(request_id=>$1, prescriber_name=>'Dr Ngozi Eze')", [rx]);
    return (amount) => as("authenticated", STAFF,
      "select public.dispense_prescription(request_id=>$1, items=>$2::jsonb, payment_method=>'card') as id",
      [rx, JSON.stringify([{ prescription_item_id: line, quantity: amount }])]);
  };

  let dispense = await prescribe(fluco, 14);
  r = await dispense(14);
  check("part of a pack is refused when packs aren't split", r.code === "PT400" && /whole packs of 10/.test(r.error), r);
  check("and nothing is taken", (await stockOf(fluco)) === 30, {});
  r = await dispense(10);
  r = await admin("select total::float as total from public.sales where id = $1", [r.rows?.[0]?.id]);
  check("10 capsules from a pack of 10 cost one pack, not ten", r.rows?.[0]?.total === 6940 && (await stockOf(fluco)) === 20, r);

  dispense = await prescribe(para, 18);
  r = await dispense(18);
  r = await admin("select string_agg(quantity || 'x' || units_each, ' ' order by units_each desc) as lines, sum(line_total)::float as total, count(prescription_item_id)::int as linked from public.sale_items where sale_id = $1", [r.rows?.[0]?.id]);
  check("18 tablets are charged as a pack, a strip and two singles", r.rows?.[0]?.lines === "1x12 1x4 2x1" && r.rows[0].total === 2620 && r.rows[0].linked === 3, r);

  await admin("update public.products set is_published = true where id = $1", [para]);
  r = await admin("select in_stock from public.products where id = $1", [para]);
  check("with 4 loose tablets left, the website says out of stock", (await stockOf(para)) === 4 && r.rows?.[0]?.in_stock === false, r);

  r = await admin("insert into public.suppliers (name) values ('Pack Wholesale') returning id");
  r = await admin("insert into public.purchase_orders (supplier_id) values ($1) returning id", [r.rows[0].id]);
  const order = r.rows[0].id;
  r = await admin("insert into public.purchase_order_lines (order_id, product_id, quantity_ordered, unit_cost) values ($1, $2, 5, 1300) returning id", [order, para]);
  const line = r.rows[0].id;
  await admin("select public.place_purchase_order($1)", [order]);
  r = await admin("select public.receive_purchase_order_line(line_id=>$1, batch_number=>'PK3', expiry_date=>$2, quantity=>5) as id", [line, day(400)]);
  check("5 packs delivered puts 60 tablets on the shelf", !r.error && (await stockOf(para)) === 64, r);
  r = await admin("select unit_cost::float as cost, units_per_pack from public.stock_batches where id = $1", [r.rows?.[0]?.id]);
  check("at the cost of a pack", r.rows?.[0]?.cost === 1300 && r.rows[0].units_per_pack === 12, r);

  r = await as("anon", null, "select * from public.split_into_packs($1, 5)", [para]);
  check("visitors can't call the pricing helper", denied(r), r);

  // The migration reads pack sizes that were typed in before it
  await db.exec(`insert into public.products (slug, name, pack_size) values
    ('pk-a', 'Backfill a', '28 tablets'), ('pk-b', 'Backfill b', '6 softgels'), ('pk-c', 'Backfill c', '1 sachet'), ('pk-d', 'Backfill d', '100ml'),
    ('pk-e', 'Backfill e', '20 effervescent tablets'), ('pk-f', 'Backfill f', '1000 tablets (tin)')`);
  const { readFileSync } = await import("node:fs");
  await db.exec(readFileSync("supabase/migrations/20270101090000_packs_strips_tablets.sql", "utf8"));
  r = await db.query("select string_agg(units_per_pack || coalesce(unit_name, '-'), ' ' order by slug) as found from public.products where slug ~ '^pk-.$'");
  check("pack sizes already typed in are understood", r.rows[0].found === "28tablet 6capsule 1- 1- 20tablet 1000tablet", r.rows);
}
