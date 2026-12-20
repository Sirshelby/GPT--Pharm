// Medicine details, stock batches, FEFO and the stock functions.

export default async function inventoryChecks({ db, as, check, denied, ADMIN }) {
  const OFFICER = "a0000000-0000-4000-8000-000000000001";
  const TILL = "a0000000-0000-4000-8000-000000000002";
  await db.exec(`
    insert into auth.users values ('${OFFICER}','officer@x.ng'), ('${TILL}','till2@x.ng');
    insert into public.staff_members (user_id, full_name, role) values
      ('${OFFICER}','Olu Officer','inventory_officer'), ('${TILL}','Tolu Till','cashier');
  `);

  let r;
  const day = (offset) => {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() + offset);
    return d.toISOString().slice(0, 10);
  };

  console.log("\nMedicine details");
  r = await as("authenticated", OFFICER,
    `insert into public.products (slug, name, generic_name, strength, dosage_form, classification, barcode, reorder_level, price, is_published)
     values ('amlodipine-5', 'Amlodipine 5mg', 'Amlodipine', '5mg', 'tablet', 'pom', '6151234567890', 10, 900, false)
     returning id, requires_prescription`);
  check("can record a medicine with its details", !r.error && r.rows?.[0]?.requires_prescription === true, r);
  const pom = r.rows[0].id;
  r = await as("authenticated", OFFICER, "update public.products set is_published = true where id = $1", [pom]);
  check("a POM set by classification still can't be published", r.code === "23514", r);
  r = await as("authenticated", OFFICER, "update public.products set classification = 'controlled' where id = $1 returning requires_prescription", [pom]);
  check("controlled drugs count as prescription-only too", r.rows?.[0]?.requires_prescription === true, r);
  r = await as("authenticated", OFFICER, "update public.products set requires_prescription = false where id = $1 returning classification", [pom]);
  check("the old prescription switch still works and moves the classification", r.rows?.[0]?.classification === "otc", r);
  r = await as("authenticated", OFFICER, "insert into public.products (slug, name, barcode) values ('dupe', 'Dupe', '6151234567890')");
  check("two products can't share a barcode", r.code === "23505", r);
  r = await as("authenticated", OFFICER, "insert into public.products (slug, name, barcode) values ('bad-code', 'Bad', '12345')");
  check("a barcode must be a real GTIN length", r.code === "23514", r);
  r = await as("authenticated", OFFICER, "insert into public.products (slug, name, is_archived, is_published) values ('old', 'Old', true, true)");
  check("an archived product can't be on the website", r.code === "23514", r);

  r = await as("authenticated", OFFICER,
    "insert into public.products (slug, name, price, in_stock, is_published) values ('ors-x', 'ORS', 500, false, true) returning id");
  const ors = r.rows[0].id;

  console.log("\nReceiving stock");
  const receive = (who, batch, expiry, qty, extra = {}) =>
    as("authenticated", who,
      "select public.receive_stock(product_id=>$1, batch_number=>$2, expiry_date=>$3, quantity=>$4, unit_cost=>$5, reason=>$6, note=>$7) as id",
      [extra.product ?? ors, batch, expiry, qty, extra.cost ?? 300, extra.reason ?? "received", extra.note ?? null]);

  r = await receive(TILL, "A1", day(30), 10);
  check("a cashier can't receive stock", r.code === "PT403", r);
  r = await as("authenticated", OFFICER, "insert into public.stock_batches (product_id, batch_number, expiry_date, quantity) values ($1, 'X', $2, 5)", [ors, day(30)]);
  check("nobody can write batches directly", denied(r), r);
  r = await receive(OFFICER, "late", day(0), 10);
  check("an expired batch is refused", r.code === "PT400", r);
  r = await receive(OFFICER, "zero", day(30), 0);
  check("a zero quantity is refused", r.code === "PT400", r);

  r = await receive(OFFICER, "b-later", day(200), 20);
  check("an officer can receive stock", r.rows?.[0]?.id, r);
  const later = r.rows[0].id;
  r = await receive(OFFICER, "b-soon", day(20), 5);
  const soon = r.rows[0].id;
  r = await receive(OFFICER, "b-mid", day(60), 8);
  const mid = r.rows[0].id;
  r = await receive(OFFICER, "B-SOON", day(20), 3);
  check("receiving the same batch again adds to it (batch numbers ignore case)", r.rows?.[0]?.id === soon, r);
  r = await receive(OFFICER, "b-soon", day(21), 1);
  check("the same batch with a different expiry is refused", r.code === "PT400", r);

  r = await as("authenticated", TILL, "select available, expiring_soon, next_expiry::text from public.product_stock where product_id = $1", [ors]);
  check("stock levels add up (36 available, 16 expiring within 90 days)",
    r.rows?.[0]?.available === 36 && r.rows[0].expiring_soon === 16 && r.rows[0].next_expiry === day(20), r);
  r = await as("authenticated", TILL, "select in_stock from public.products where id = $1", [ors]);
  check("the website now shows it as in stock", r.rows?.[0]?.in_stock === true, r);

  console.log("\nFEFO");
  r = await as("authenticated", OFFICER, "select * from public.take_stock($1, 3, 'sold', 'sale', 'x')", [ors]);
  check("staff can't call take_stock directly", denied(r), r);

  // As the database owner, the way the till function will call it
  await db.exec("reset role");
  r = await db.query("select batch_id, quantity from public.take_stock($1, 10, 'sold', 'sale', 'test-1')", [ors]);
  check("takes the soonest-expiring batch first, then the next",
    r.rows.length === 2 && r.rows[0].batch_id === soon && r.rows[0].quantity === 8 && r.rows[1].batch_id === mid && r.rows[1].quantity === 2, r.rows);
  r = await db.query("select coalesce(sum(change), 0)::int as total from public.stock_movements where reference_id = 'test-1'");
  check("and records each batch it took from", r.rows[0].total === -10, r.rows);

  r = await as("authenticated", OFFICER, "select public.set_batch_status($1, 'quarantined')", [mid]);
  check("an officer can quarantine a batch", !r.error, r);
  await db.exec("reset role");
  r = await db.query("select batch_id from public.take_stock($1, 1, 'sold', 'sale', 'test-2')", [ors]);
  check("a quarantined batch is skipped", r.rows[0]?.batch_id === later, r.rows);

  r = await db.query("select * from public.take_stock($1, 100, 'sold', 'sale', 'test-3')", [ors]).catch((e) => ({ code: e.code }));
  check("asking for more than there is fails with PT409", r.code === "PT409", r);
  r = await db.query("select quantity from public.stock_batches where id = $1", [later]);
  check("and takes nothing", r.rows[0].quantity === 19, r.rows);

  r = await as("authenticated", OFFICER, "select public.set_batch_status($1, 'recalled')", [mid]);
  r = await as("authenticated", OFFICER, "select public.set_batch_status($1, 'active')", [mid]);
  check("a recalled batch can't be put back into use", r.code === "PT400", r);

  // An expired batch, the way one looks the day after it expires
  await db.exec("reset role");
  await db.query("insert into public.stock_batches (product_id, batch_number, expiry_date, quantity) values ($1, 'OLD', $2, 4)", [ors, day(-1)]);
  r = await db.query("select batch_id from public.take_stock($1, 1, 'sold', 'sale', 'test-4')", [ors]);
  check("an expired batch is never sold", r.rows[0]?.batch_id === later, r.rows);

  console.log("\nAdjusting stock");
  r = await as("authenticated", OFFICER, "select public.adjust_stock($1, -2, 'adjusted')", [later]);
  check("a count correction needs a note", r.code === "PT400", r);
  r = await as("authenticated", OFFICER, "select public.adjust_stock($1, -2, 'adjusted', 'Counted 16 on the shelf') as left", [later]);
  check("with a note, it goes through", r.rows?.[0]?.left === 16, r);
  r = await as("authenticated", OFFICER, "select public.adjust_stock($1, 5, 'damaged')", [later]);
  check("damaged stock can only be taken out", r.code === "PT400", r);
  r = await as("authenticated", OFFICER, "select public.adjust_stock($1, -500, 'damaged')", [later]);
  check("can't take out more than the batch holds", r.code === "PT400", r);
  r = await as("authenticated", TILL, "select public.adjust_stock($1, -1, 'damaged')", [later]);
  check("a cashier can't adjust stock", r.code === "PT403", r);

  r = await db.query(`
    select b.id from public.stock_batches b
    where b.quantity <> (select coalesce(sum(m.change), 0) from public.stock_movements m where m.batch_id = b.id)
      and b.batch_number <> 'OLD'`);
  check("every batch's quantity matches its movement history", r.rows.length === 0, r.rows);

  r = await as("authenticated", OFFICER, "select public.adjust_stock($1, -16, 'damaged')", [later]);
  r = await as("authenticated", OFFICER, "select public.adjust_stock($1, -(select quantity from public.stock_batches where id = $1), 'recalled')", [mid]);
  r = await as("authenticated", TILL, "select in_stock from public.products where id = $1", [ors]);
  check("when the last in-date unit goes, the website shows it as out of stock", r.rows?.[0]?.in_stock === false, r);

  r = await as("authenticated", ADMIN, "select action, new_values from public.audit_log where table_name = 'stock_batches' order by id desc limit 1");
  check("batch recalls go in the activity log", r.rows?.[0]?.new_values?.status === "recalled", r);
  r = await as("authenticated", OFFICER, "delete from public.products where id = $1", [ors]);
  check("a product with stock history can't be deleted (archive it instead)", ["23001", "23503"].includes(r.code), r);
  console.log("\nStock alerts");
  r = await as("authenticated", TILL, "select kind, batch_number from public.stock_alerts where product_id = $1 order by kind, batch_number", [ors]);
  check("flags the product as out of stock and the expired batch still on the shelf",
    JSON.stringify(r.rows) === JSON.stringify([{ kind: "expired", batch_number: "OLD" }, { kind: "out_of_stock", batch_number: null }]), r);
  await as("authenticated", OFFICER, "select public.receive_stock($1, 'L1', $2, 4)", [ors, day(400)]);
  await as("authenticated", OFFICER, "update public.products set reorder_level = 5 where id = $1", [ors]);
  r = await as("authenticated", TILL, "select kind from public.stock_alerts where product_id = $1 and batch_id is null", [ors]);
  check("4 left against a reorder level of 5 shows as low stock", r.rows?.[0]?.kind === "low_stock", r);
  r = await as("anon", null, "select * from public.stock_alerts");
  check("visitors can't see stock alerts", denied(r) || r.rows?.length === 0, r);
  r = await as("anon", null, "select * from public.stock_batches");
  check("visitors can't see stock", denied(r), r);
}
