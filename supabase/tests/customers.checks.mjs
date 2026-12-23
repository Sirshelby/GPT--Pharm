// Customer accounts and what staff see of them.

export default async function customerChecks({ db, as, check, denied, ADMIN, STAFF, RANDO }) {
  const ADA = "f0000000-0000-4000-8000-000000000001";
  const BAYO = "f0000000-0000-4000-8000-000000000002";
  const CASHIER = "f0000000-0000-4000-8000-000000000003";
  await db.exec(`
    insert into auth.users values ('${ADA}','ada@x.ng'), ('${BAYO}','bayo@x.ng'), ('${CASHIER}','till5@x.ng');
    insert into public.staff_members (user_id, full_name, role) values ('${CASHIER}','Gift Cashier','cashier');
  `);

  let r;
  const profile = (uid, name, phone = "0803 555 0101", extra = "") =>
    as("authenticated", uid, `insert into public.customers (full_name, phone${extra ? ", marketing_consent" : ""}) values ($1, $2${extra ? ", true" : ""})`, [name, phone]);

  console.log("\nCustomer profiles");
  r = await profile(ADA, "  Ada   Obi ", "0803 555 0101", "consent");
  check("a signed-up customer can create their profile", !r.error, r);
  r = await as("authenticated", ADA, "select id, full_name, marketing_consent_at from public.customers");
  check("it's theirs, tidied, with the date they agreed to emails",
    r.rows?.length === 1 && r.rows[0].id === ADA && r.rows[0].full_name === "Ada Obi" && r.rows[0].marketing_consent_at, r);
  r = await as("authenticated", ADA, "insert into public.customers (id, full_name, phone) values ($1, 'Fake', '08030000000')", [BAYO]);
  check("nobody can make a profile for someone else", denied(r), r);
  await profile(BAYO, "Bayo Ade", "0809 111 2222");
  r = await as("authenticated", ADA, "select count(*)::int as n from public.customers");
  check("customers can't see each other", r.rows?.[0]?.n === 1, r);
  r = await as("authenticated", ADA, "update public.customers set full_name = 'Hacked' where id = $1", [BAYO]);
  check("or change each other", r.affected === 0 || denied(r), r);
  r = await as("authenticated", ADA, "update public.customers set marketing_consent = false where id = $1 returning marketing_consent_at", [ADA]);
  check("turning emails off clears the consent date", r.rows?.[0]?.marketing_consent_at === null, r);
  r = await as("authenticated", ADA, "update public.customers set phone = 'call me' where id = $1", [ADA]);
  check("a phone number has to look like one", r.code === "23514", r);
  r = await as("anon", null, "select * from public.customers");
  check("visitors see no customers", denied(r) || r.rows?.length === 0, r);

  console.log("\nCustomers aren't staff");
  for (const [label, sql] of [
    ["prescription requests", "select count(*)::int as n from public.prescription_requests"],
    ["sales", "select count(*)::int as n from public.sales"],
    ["the audit log", "select count(*)::int as n from public.audit_log"],
    ["staff", "select count(*)::int as n from public.staff_members"],
    ["notifications", "select count(*)::int as n from public.notifications"],
  ]) {
    r = await as("authenticated", ADA, sql);
    check(`a customer sees no ${label}`, denied(r) || r.rows?.[0]?.n === 0, r);
  }
  r = await as("authenticated", ADA, "select * from public.report_sales(current_date, current_date)");
  check("or reports", r.code === "PT403", r);

  console.log("\nAddresses");
  const addAddress = (uid, address, isDefault = false) =>
    as("authenticated", uid, "insert into public.customer_addresses (label, address, is_default) values ('Home', $1, $2) returning id", [address, isDefault]);
  r = await addAddress(ADA, "12 Aminu Kano Crescent, Wuse 2", true);
  check("a customer can save an address", r.rows?.[0]?.id, r);
  const home = r.rows[0].id;
  r = await addAddress(ADA, "Plot 5, Cadastral Zone, Jabi", true);
  const work = r.rows[0].id;
  r = await as("authenticated", ADA, "select id from public.customer_addresses where is_default");
  check("a new default replaces the old one", r.rows?.length === 1 && r.rows[0].id === work, r);
  r = await as("authenticated", BAYO, "select count(*)::int as n from public.customer_addresses");
  check("customers can't see each other's addresses", r.rows?.[0]?.n === 0, r);
  r = await as("authenticated", BAYO, "delete from public.customer_addresses where id = $1", [home]);
  check("or delete them", r.affected === 0 || denied(r), r);
  r = await as("authenticated", BAYO, "insert into public.customer_addresses (customer_id, address) values ($1, 'Somewhere far away')", [ADA]);
  check("or add to someone else's list", denied(r), r);
  for (let i = 0; i < 8; i++) await addAddress(ADA, `Flat ${i + 1}, Gwarinpa Estate`);
  r = await addAddress(ADA, "One too many, Garki");
  check("ten addresses is the limit", r.code === "PT400", r);

  console.log("\nTheir prescriptions");
  const send = (uid) =>
    as(uid ? "authenticated" : "anon", uid,
      `select public.submit_prescription_request(kind=>'refill', full_name=>'Ada Obi', phone=>'08035550101',
         fulfilment=>'pickup', consent=>true, medicines=>'Amlodipine 5mg') as ref`);
  r = await send(ADA);
  const adaRef = r.rows?.[0]?.ref;
  check("a logged-in customer can send a prescription request", adaRef, r);
  r = await send(null);
  const anonRef = r.rows?.[0]?.ref;
  r = await as("authenticated", ADA, "select reference, status, review, fills_used from public.my_prescriptions()");
  check("it's linked to their account, and a logged-out one isn't",
    r.rows?.length === 1 && r.rows[0].reference === adaRef && r.rows[0].review === "pending" && r.rows[0].fills_used === 0, r);
  r = await as("authenticated", ADA, "select staff_notes from public.my_prescriptions()");
  check("and they see where it's up to, not the staff's notes", r.error, r);
  r = await as("authenticated", BAYO, "select count(*)::int as n from public.my_prescriptions()");
  check("other customers don't see it", r.rows?.[0]?.n === 0, r);
  r = await send(CASHIER);
  r = await as("authenticated", ADMIN, "select customer_id from public.prescription_requests where reference = $1", [r.rows?.[0]?.ref]);
  check("staff sending a request aren't turned into customers", r.rows?.[0]?.customer_id === null, r);

  r = await as("authenticated", STAFF, "update public.prescription_requests set customer_id = $1 where reference = $2", [ADA, anonRef]);
  check("staff can link a request to the customer later", r.affected === 1, r);
  r = await as("authenticated", ADA, "select count(*)::int as n from public.my_prescriptions()");
  check("and it shows in their account", r.rows?.[0]?.n === 2, r);

  console.log("\nWhat staff see");
  r = await as("authenticated", STAFF, "select full_name from public.customers order by full_name");
  check("staff with customers.view see customers", r.rows?.length >= 2, r);
  r = await as("authenticated", CASHIER, "select r.reference from public.customers c join public.prescription_requests r on r.customer_id = c.id");
  check("a cashier sees customers but not their prescriptions", denied(r) || r.rows?.length === 0, r);
  r = await as("authenticated", STAFF, "select count(*)::int as n from public.customer_addresses where customer_id = $1", [ADA]);
  check("and their addresses", r.rows?.[0]?.n === 10, r);
  r = await as("authenticated", STAFF, "insert into public.customer_notes (customer_id, note) values ($1, 'Prefers a call after 5pm') returning id", [ADA]);
  check("staff with customers.manage can keep notes", r.rows?.[0]?.id, r);
  r = await as("authenticated", ADA, "select count(*)::int as n from public.customer_notes");
  check("which the customer doesn't see in the app", denied(r) || r.rows?.[0]?.n === 0, r);
  r = await as("authenticated", CASHIER, "insert into public.customer_notes (customer_id, note) values ($1, 'x')", [ADA]);
  check("a cashier can't add notes", denied(r), r);
  r = await as("authenticated", STAFF, "update public.customers set marketing_consent = true where id = $1", [BAYO]);
  check("staff can't sign a customer up for emails", r.code === "PT403", r);
  r = await as("authenticated", STAFF, "update public.customers set phone = '0809 111 3333' where id = $1", [BAYO]);
  check("but can correct their phone number", r.affected === 1, r);

  console.log("\nDeleting an account");
  r = await as("authenticated", STAFF, "select public.delete_my_account()");
  check("staff can't delete their own account this way", r.code === "PT400", r);
  r = await as("anon", null, "select public.delete_my_account()");
  check("visitors can't call it", denied(r), r);
  r = await as("authenticated", ADA, "select public.delete_my_account()");
  check("a customer can delete their account", !r.error, r);
  r = await db.query("select (select count(*)::int from auth.users where id = $1) as users, (select count(*)::int from public.customers where id = $1) as profiles, (select count(*)::int from public.customer_addresses where customer_id = $1) as addresses", [ADA]);
  check("login, profile and addresses are gone", r.rows[0].users === 0 && r.rows[0].profiles === 0 && r.rows[0].addresses === 0, r);
  r = await db.query("select customer_id from public.prescription_requests where reference = $1", [adaRef]);
  check("their prescription record stays, unlinked", r.rows.length === 1 && r.rows[0].customer_id === null, r);
  r = await as("authenticated", RANDO, "select count(*)::int as n from public.my_prescriptions()");
  check("someone with no profile sees no prescriptions", r.rows?.[0]?.n === 0, r);
}
