// Reports and the morning notifications.

export default async function reportChecks({ db, as, check, denied, ADMIN, STAFF, RANDO }) {
  const BOSS = "e0000000-0000-4000-8000-000000000001";
  const TILLER = "e0000000-0000-4000-8000-000000000002";
  await db.exec(`
    insert into auth.users values ('${BOSS}','boss2@x.ng'), ('${TILLER}','till4@x.ng');
    insert into public.staff_members (user_id, full_name, role) values
      ('${BOSS}','Ngozi Manager','manager'), ('${TILLER}','Femi Cashier','cashier');
  `);

  let r;
  const today = (await db.query("select public.lagos_day(now()) as d")).rows[0].d.toISOString().slice(0, 10);
  const day = (offset) => {
    const d = new Date(`${today}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + offset);
    return d.toISOString().slice(0, 10);
  };
  const report = (uid, fn, from = today, to = today) =>
    as("authenticated", uid, `select * from public.${fn}(from_date=>$1, to_date=>$2)`, [from, to]);

  r = await as("authenticated", ADMIN,
    "insert into public.products (slug, name, price, classification, reorder_level) values ('rep-zinc', 'Zinc tablets', 1000, 'otc', 5), ('rep-vitc', 'Vitamin C 1000mg', 2000, 'otc', 5) returning id");
  const [zinc, vitc] = r.rows.map((row) => row.id);
  await as("authenticated", ADMIN,
    "select public.receive_stock(product_id=>$1, batch_number=>'Z1', expiry_date=>$2, quantity=>10, unit_cost=>600)", [zinc, day(300)]);
  await as("authenticated", ADMIN,
    "select public.receive_stock(product_id=>$1, batch_number=>'V1', expiry_date=>$2, quantity=>4)", [vitc, day(20)]);

  r = await report(BOSS, "report_sales");
  const before = r.rows?.[0];
  check("a manager can run the sales report", before && Number(before.sales) >= 0, r);

  const sale = await as("authenticated", TILLER,
    "select public.complete_sale(items=>$1::jsonb, payment_method=>'transfer') as id",
    [JSON.stringify([{ product_id: zinc, quantity: 3 }, { product_id: vitc, quantity: 1 }])]);
  const saleId = sale.rows[0].id;
  const zincLine = (await as("authenticated", BOSS, "select id from public.sale_items where sale_id = $1 and product_id = $2", [saleId, zinc])).rows[0].id;
  await as("authenticated", BOSS,
    "select public.refund_sale(sale_id=>$1, items=>$2::jsonb, reason=>'Wrong item', restock=>true)",
    [saleId, JSON.stringify([{ sale_item_id: zincLine, quantity: 1 }])]);

  console.log("\nReports");
  r = await report(BOSS, "report_sales");
  const after = r.rows?.[0];
  check("the day's figures include the new sale (5,000 by transfer)",
    after.sales === before.sales + 1 && Number(after.transfer) - Number(before.transfer) === 5000 && Number(after.takings) - Number(before.takings) === 5000, r);
  check("refunds come off the net figure", Number(after.refunds) - Number(before.refunds) === 1000
    && Number(after.net) === Number(after.takings) - Number(after.refunds), r);
  check("cost counts only what stayed sold, and uncosted stock is flagged (2 zinc at 600)",
    Number(after.cost) - Number(before.cost) === 1200 && after.uncosted_items - before.uncosted_items === 1, r);
  r = await as("authenticated", ADMIN, "select coalesce(sum(total), 0) as t from public.sales where public.lagos_day(created_at) = $1", [today]);
  check("and the takings match the sales table", Number(r.rows[0].t) === Number(after.takings), r);

  r = await report(BOSS, "report_sales", day(-6), today);
  check("a range gives one row per day, empty days included", r.rows?.length === 7 && r.rows[0].day.toISOString().slice(0, 10) === day(-6), r);

  r = await report(BOSS, "report_products");
  const zincRow = r.rows?.find((row) => row.product_id === zinc);
  check("the products report nets off refunds (2 zinc, 2,000)",
    zincRow?.quantity === 2 && Number(zincRow.revenue) === 2000 && Number(zincRow.cost) === 1200, r);

  r = await as("authenticated", BOSS, "select * from public.report_stock_value()");
  const zincStock = r.rows?.find((row) => row.product_id === zinc);
  const vitcStock = r.rows?.find((row) => row.product_id === vitc);
  check("stock is valued at cost and shelf price (8 zinc: 4,800 and 8,000)",
    zincStock?.available === 8 && Number(zincStock.cost_value) === 4800 && Number(zincStock.retail_value) === 8000, r);
  check("stock with no cost recorded is counted separately", vitcStock?.uncosted === 3, r);

  r = await report(BOSS, "report_staff");
  const femi = r.rows?.find((row) => row.user_id === TILLER);
  const ngozi = r.rows?.find((row) => row.user_id === BOSS);
  check("the staff report shows who rang up and who refunded",
    femi?.full_name === "Femi Cashier" && femi.sales === 1 && Number(femi.takings) === 5000 && ngozi?.refunds === 1, r);
  r = await report(BOSS, "report_staff");
  check("and pharmacists' checks and dispensing", r.rows?.some((row) => row.approved > 0 && row.dispensings > 0), r);

  r = await report(TILLER, "report_sales");
  check("a cashier can't run reports", r.code === "PT403", r);
  r = await report(STAFF, "report_products");
  check("nor can a pharmacist by default", r.code === "PT403", r);
  r = await as("authenticated", RANDO, "select * from public.report_stock_value()");
  check("nor someone who isn't staff", r.code === "PT403", r);
  r = await as("anon", null, "select * from public.report_sales(current_date, current_date)");
  check("visitors can't call them at all", denied(r), r);
  r = await report(BOSS, "report_sales", today, day(-1));
  check("a backwards range is refused", r.code === "PT400", r);
  r = await report(BOSS, "report_sales", day(-400), today);
  check("so is more than a year", r.code === "PT400", r);

  console.log("\nNotifications");
  r = await as("authenticated", ADMIN, "select public.generate_daily_alerts()");
  check("staff can't run the morning job themselves", denied(r), r);
  r = await db.query("select public.generate_daily_alerts() as n");
  check("the morning job leaves notes", r.rows[0].n > 0, r);
  r = await db.query("select public.generate_daily_alerts() as n");
  check("running it twice in a day adds nothing", r.rows[0].n === 0, r);
  r = await db.query("select kind, title, body from public.notifications order by kind");
  const kinds = r.rows.map((row) => row.kind);
  check("it covers expiring and low stock", kinds.includes("expiring") && kinds.includes("low_stock"), r);
  check("and names what's low", r.rows.find((row) => row.kind === "low_stock")?.body?.includes("Vitamin C 1000mg"), r);

  r = await as("authenticated", TILLER, "select count(*)::int as n from public.notifications");
  check("a cashier only sees notes meant for them (none here)", r.rows?.[0]?.n === 0, r);
  r = await as("authenticated", BOSS, "select id, kind from public.notifications");
  check("a manager sees the stock notes", r.rows?.some((row) => row.kind === "low_stock"), r);
  const note = r.rows[0].id;
  r = await as("authenticated", BOSS, "insert into public.notification_reads (notification_id) values ($1)", [note]);
  check("and can mark one read", !r.error, r);
  r = await as("authenticated", BOSS,
    "insert into public.notification_reads (notification_id) values ($1) on conflict (notification_id, user_id) do nothing", [note]);
  check("marking it read twice does no harm", !r.error, r);
  r = await as("authenticated", BOSS, "select user_id from public.notification_reads");
  check("which only marks it for them", r.rows?.length === 1 && r.rows[0].user_id === BOSS, r);
  r = await as("authenticated", TILLER, "insert into public.notification_reads (notification_id) values ($1)", [note]);
  check("someone it isn't meant for can't touch it", denied(r), r);
  r = await as("authenticated", BOSS, "insert into public.notification_reads (notification_id, user_id) values ($1, $2)", [note, TILLER]);
  check("nobody can mark notes read for someone else", denied(r), r);
  r = await as("authenticated", ADMIN, "insert into public.notifications (kind, title, permission, dedupe_key) values ('expired', 'x', 'reports.view', 'x')");
  check("notes can't be written by hand", denied(r), r);
}
