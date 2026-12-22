// Pharmacist review and dispensing of prescriptions.

export default async function prescriptionChecks({ db, as, check, denied, ADMIN, STAFF, RANDO }) {
  const ASSIST = "d0000000-0000-4000-8000-000000000001";
  const TILL = "d0000000-0000-4000-8000-000000000002";
  await db.exec(`
    insert into auth.users values ('${ASSIST}','assist@x.ng'), ('${TILL}','till3@x.ng');
    insert into public.staff_members (user_id, full_name, role) values
      ('${ASSIST}','Tolu Assistant','assistant'), ('${TILL}','Uche Cashier','cashier');
  `);

  let r;
  const day = (offset) => {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() + offset);
    return d.toISOString().slice(0, 10);
  };

  r = await as("authenticated", ADMIN,
    `insert into public.products (slug, name, price, classification) values
       ('rx-cipro', 'Ciprofloxacin 500mg', 2500, 'pom'),
       ('rx-metformin', 'Metformin 500mg', 1500, 'pom'),
       ('rx-diazepam', 'Diazepam 5mg', 800, 'controlled')
     returning id`);
  const [cipro, metformin, diazepam] = r.rows.map((row) => row.id);
  for (const [product, batch, quantity] of [[cipro, "C1", 20], [metformin, "M1", 100], [diazepam, "D1", 10]]) {
    await as("authenticated", ADMIN,
      "select public.receive_stock(product_id=>$1, batch_number=>$2, expiry_date=>$3, quantity=>$4)", [product, batch, day(300), quantity]);
  }
  const stockOf = async (product) =>
    (await as("authenticated", ADMIN, "select available from public.product_stock where product_id = $1", [product])).rows[0].available;

  const walkIn = (uid, name = "Ada Obi", phone = "0803 123 4567") =>
    as("authenticated", uid, "select public.record_walk_in_prescription(full_name=>$1, phone=>$2, patient_date_of_birth=>$3) as id",
      [name, phone, "1980-05-01"]);
  const addItem = (uid, request, medicine, product, quantity, directions = "One twice a day") =>
    as("authenticated", uid,
      "insert into public.prescription_items (request_id, medicine, product_id, quantity, directions) values ($1, $2, $3, $4, $5) returning id",
      [request, medicine, product, quantity, directions]);
  const approve = (uid, request, extra = {}) =>
    as("authenticated", uid,
      `select public.approve_prescription(request_id=>$1, prescriber_name=>$2, prescriber_registration=>$3,
         prescribed_on=>$4, refills_allowed=>$5)`,
      [request, extra.prescriber ?? "Dr Ngozi Eze", extra.mdcn ?? "MDCN/12345", extra.on ?? day(-2), extra.refills ?? 0]);
  const dispense = (uid, request, items, extra = {}) =>
    as("authenticated", uid,
      `select public.dispense_prescription(request_id=>$1, items=>$2::jsonb, payment_method=>$3, amount_paid=>$4, client_key=>$5) as id`,
      [request, JSON.stringify(items), extra.method ?? "card", extra.paid ?? null, extra.key ?? null]);

  console.log("\nTaking in a walk-in prescription");
  r = await walkIn(TILL);
  check("a cashier can't take in prescriptions", r.code === "PT403", r);
  r = await walkIn(ASSIST, "Ada Obi", "not a phone");
  check("a walk-in needs a real phone number", r.code === "PT400", r);
  r = await walkIn(ASSIST);
  check("an assistant can record a walk-in prescription with no upload", r.rows?.[0]?.id, r);
  const rx = r.rows[0].id;
  r = await as("authenticated", ASSIST, "select reference, source, review, fulfilment from public.prescription_requests where id = $1", [rx]);
  check("it gets an RX reference and waits for the pharmacist",
    r.rows?.[0]?.reference?.startsWith("RX-") && r.rows[0].source === "walk_in" && r.rows[0].review === "pending" && r.rows[0].fulfilment === "pickup", r);
  r = await as("authenticated", ASSIST, "select note from public.prescription_request_events where request_id = $1", [rx]);
  check("the history says it was taken in at the counter", r.rows?.[0]?.note === "Taken in at the counter", r);
  r = await as("anon", null, "select public.record_walk_in_prescription('A', '08031234567')");
  check("visitors can't record walk-ins", denied(r), r);

  console.log("\nListing the medicines");
  r = await addItem(ASSIST, rx, "Cipro 500 bd x 5/7", cipro, 10);
  check("an assistant can't write the medicine list", denied(r), r);
  r = await addItem(STAFF, rx, "Cipro 500 bd x 5/7", cipro, 10);
  check("a pharmacist can", r.rows?.[0]?.id, r);
  const ciproLine = r.rows[0].id;
  r = await addItem(STAFF, rx, "Metformin 500 bd", null, 60);
  const metLine = r.rows?.[0]?.id;
  check("a medicine can be listed before it's matched to a product", metLine, r);
  r = await as("authenticated", ASSIST, "select count(*)::int as n from public.prescription_items where request_id = $1", [rx]);
  check("staff who can see prescriptions can see the list", r.rows?.[0]?.n === 2, r);
  r = await as("authenticated", TILL, "select count(*)::int as n from public.prescription_items");
  check("a cashier can't", r.rows?.[0]?.n === 0 || denied(r), r);

  console.log("\nApproving");
  r = await approve(ASSIST, rx);
  check("an assistant can't approve", r.code === "PT403", r);
  r = await approve(STAFF, rx);
  check("every medicine has to be matched to a product first", r.code === "PT400" && /Match/.test(r.error), r);
  await as("authenticated", STAFF, "update public.prescription_items set product_id = $1 where id = $2", [metformin, metLine]);
  r = await approve(STAFF, rx, { prescriber: " " });
  check("the prescriber's name is required", r.code === "PT400", r);
  r = await approve(STAFF, rx, { on: day(5) });
  check("a prescription dated in the future is refused", r.code === "PT400", r);
  r = await as("authenticated", ASSIST, "update public.prescription_requests set status = 'ready' where id = $1", [rx]);
  check("it can't be marked ready before it's approved", r.code === "PT400", r);

  r = await dispense(STAFF, rx, [{ prescription_item_id: ciproLine, quantity: 10 }]);
  check("it can't be dispensed before it's approved", r.code === "PT400" && /approve/.test(r.error), r);

  r = await approve(STAFF, rx, { refills: 1 });
  check("a pharmacist can approve it", !r.error, r);
  r = await as("authenticated", STAFF,
    "select review, reviewed_by, prescriber_name, prescriber_registration, refills_allowed, status from public.prescription_requests where id = $1", [rx]);
  const approved = r.rows?.[0];
  check("who approved it and the prescriber's details are kept",
    approved?.review === "approved" && approved.reviewed_by === STAFF && approved.prescriber_name === "Dr Ngozi Eze"
      && approved.prescriber_registration === "MDCN/12345" && approved.refills_allowed === 1 && approved.status === "reviewing", r);
  r = await approve(STAFF, rx);
  check("it can't be approved twice", r.code === "PT400", r);
  r = await as("authenticated", STAFF, "update public.prescription_items set quantity = 999 where id = $1", [ciproLine]);
  check("the list is locked once approved", r.affected === 0 || denied(r), r);
  r = await addItem(STAFF, rx, "Something extra", cipro, 5);
  check("nothing can be added after approval", denied(r), r);
  r = await as("authenticated", STAFF, "update public.prescription_requests set review = 'pending' where id = $1", [rx]);
  check("the review can't be undone by editing the row", denied(r), r);

  console.log("\nDispensing");
  r = await dispense(ASSIST, rx, [{ prescription_item_id: ciproLine, quantity: 10 }]);
  check("an assistant can't dispense", r.code === "PT403", r);
  r = await dispense(STAFF, rx, [{ prescription_item_id: ciproLine, quantity: 11 }]);
  check("more than was prescribed can't be dispensed", r.code === "PT400", r);
  r = await dispense(STAFF, rx, [{ prescription_item_id: crypto.randomUUID(), quantity: 1 }]);
  check("a medicine from somewhere else is refused", r.code === "PT400", r);
  r = await dispense(STAFF, rx, [{ prescription_item_id: metLine, quantity: 60 }, { prescription_item_id: ciproLine, quantity: 50 }]);
  check("over-supply on any line stops the lot", r.code === "PT400", r);
  check("and takes no stock", (await stockOf(metformin)) === 100, {});

  const key = crypto.randomUUID();
  r = await dispense(STAFF, rx, [{ prescription_item_id: ciproLine, quantity: 10 }, { prescription_item_id: metLine, quantity: 60 }],
    { method: "cash", paid: 120000, key });
  check("a pharmacist can dispense prescription-only medicines", r.rows?.[0]?.id, r);
  const saleId = r.rows[0].id;
  r = await dispense(STAFF, rx, [{ prescription_item_id: ciproLine, quantity: 10 }], { method: "cash", paid: 120000, key });
  check("a double click dispenses once", r.rows?.[0]?.id === saleId, r);
  r = await as("authenticated", STAFF,
    "select s.total, s.prescription_id, s.change_given, count(i.*)::int as lines, count(i.prescription_item_id)::int as linked from public.sales s join public.sale_items i on i.sale_id = s.id where s.id = $1 group by s.id", [saleId]);
  check("it's a sale tied to the prescription and its medicines (25,000 + 90,000)",
    Number(r.rows?.[0]?.total) === 115000 && r.rows[0].prescription_id === rx && r.rows[0].lines === 2 && r.rows[0].linked === 2
      && Number(r.rows[0].change_given) === 5000, r);
  r = await as("authenticated", ADMIN,
    "select distinct reason from public.stock_movements where reference_type = 'sale' and reference_id = $1", [saleId]);
  check("the stock ledger records it as dispensed", r.rows?.length === 1 && r.rows[0].reason === "dispensed", r);
  check("and the stock goes down", (await stockOf(cipro)) === 10 && (await stockOf(metformin)) === 40, {});
  r = await as("authenticated", STAFF, "select fill_number, dispensed_by from public.dispensings where request_id = $1", [rx]);
  check("it's recorded as the first fill, by the pharmacist", r.rows?.length === 1 && r.rows[0].fill_number === 1 && r.rows[0].dispensed_by === STAFF, r);
  r = await as("authenticated", STAFF, "select status from public.prescription_requests where id = $1", [rx]);
  check("the request moves to ready", r.rows?.[0]?.status === "ready", r);
  r = await as("authenticated", STAFF, "select note from public.prescription_request_events where request_id = $1 and note is not null order by id", [rx]);
  check("the history shows the approval and the dispensing",
    r.rows?.map((row) => row.note).join("|") === "Taken in at the counter|Approved by the pharmacist|Dispensed", r);

  r = await dispense(STAFF, rx, [{ prescription_item_id: metLine, quantity: 30 }]);
  check("one refill is allowed", r.rows?.[0]?.id, r);
  r = await as("authenticated", STAFF, "select max(fill_number) as n from public.dispensings where request_id = $1", [rx]);
  check("and counts as fill 2", r.rows?.[0]?.n === 2, r);
  r = await dispense(STAFF, rx, [{ prescription_item_id: metLine, quantity: 10 }]);
  check("but not a second", r.code === "PT400" && /refills/.test(r.error), r);

  r = await as("authenticated", TILL,
    "select public.complete_sale(items=>$1::jsonb, payment_method=>'card') as id",
    [JSON.stringify([{ product_id: cipro, quantity: 1, prescription_item_id: ciproLine }])]);
  check("the till still refuses prescription-only medicines, whatever it's sent", r.code === "PT400", r);
  r = await as("authenticated", STAFF, "select public.record_sale('[]'::jsonb, 'cash', null, null, 0, null, null, null)");
  check("the shared sale routine can't be called directly", denied(r), r);
  r = await as("authenticated", STAFF, "insert into public.dispensings (request_id, sale_id, fill_number) values ($1, $2, 9)", [rx, saleId]);
  check("dispensings can't be written directly", denied(r), r);

  console.log("\nRejecting and controlled drugs");
  r = await walkIn(ASSIST, "Bayo Ade");
  const rx2 = r.rows[0].id;
  r = await as("authenticated", STAFF, "select public.reject_prescription($1, $2)", [rx2, "no"]);
  check("a rejection needs a proper reason", r.code === "PT400", r);
  r = await as("authenticated", ASSIST, "select public.reject_prescription($1, $2)", [rx2, "Prescription is out of date"]);
  check("an assistant can't reject", r.code === "PT403", r);
  r = await as("authenticated", STAFF, "select public.reject_prescription($1, $2)", [rx2, "Prescription is out of date"]);
  check("a pharmacist can reject", !r.error, r);
  r = await as("authenticated", STAFF, "select review, status, rejection_reason from public.prescription_requests where id = $1", [rx2]);
  check("it's cancelled with the reason kept",
    r.rows?.[0]?.review === "rejected" && r.rows[0].status === "cancelled" && r.rows[0].rejection_reason === "Prescription is out of date", r);
  r = await as("authenticated", STAFF, "select count(*)::int as n from public.prescription_request_events where request_id = $1 and status = 'cancelled'", [rx2]);
  check("and the history has one line for it, not two", r.rows?.[0]?.n === 1, r);

  r = await walkIn(ASSIST, "Chika Nwosu");
  const rx3 = r.rows[0].id;
  await addItem(STAFF, rx3, "Diazepam 5mg nocte", diazepam, 7);
  r = await approve(STAFF, rx3);
  check("controlled drugs can't be approved until there's a register", r.code === "PT400" && /Controlled/.test(r.error), r);

  console.log("\nOnline requests");
  r = await as("anon", null,
    `select public.submit_prescription_request(kind=>'refill', full_name=>'Dele Online', phone=>'08099990000',
       fulfilment=>'pickup', consent=>true, medicines=>'Metformin 500mg') as ref`);
  check("the website form still works", r.rows?.[0]?.ref?.startsWith("RX-"), r);
  r = await as("authenticated", STAFF, "select source, review from public.prescription_requests where reference = $1", [r.rows?.[0]?.ref]);
  check("online requests join the same review queue", r.rows?.[0]?.source === "online" && r.rows[0].review === "pending", r);
  r = await as("authenticated", RANDO, "select public.approve_prescription($1, 'Dr X')", [rx3]);
  check("someone who isn't staff can't approve", r.code === "PT403", r);
}
