// Role, permission and activity-log checks. Run as part of
// permissions.test.mjs, after the original checks, so the database already
// holds a few requests, messages and products.

export default async function roleChecks({ db, as, check, denied, ADMIN, STAFF }) {
  const CASHIER = "44444444-4444-4444-8444-444444444444";
  const STOCK = "55555555-5555-4555-8555-555555555555";
  const ASSISTANT = "66666666-6666-4666-8666-666666666666";
  const LEAVER = "77777777-7777-4777-8777-777777777777";

  await db.exec(`
    insert into auth.users values
      ('${CASHIER}','till@x.ng'), ('${STOCK}','stock@x.ng'), ('${ASSISTANT}','help@x.ng'), ('${LEAVER}','gone@x.ng');
    insert into public.staff_members (user_id, full_name, role, is_active) values
      ('${CASHIER}','Chidi Cashier','cashier',true), ('${STOCK}','Sade Stock','inventory_officer',true),
      ('${ASSISTANT}','Ife Assistant','assistant',true), ('${LEAVER}','Former Person','assistant',false);
  `);

  let r;

  console.log("\nCashier");
  r = await as("authenticated", CASHIER, "select * from public.prescription_requests");
  check("cannot see prescription requests", r.rows?.length === 0, r);
  r = await as("authenticated", CASHIER, "select name from storage.objects where bucket_id='prescriptions'");
  check("cannot open prescription files", r.rows?.length === 0, r);
  r = await as("authenticated", CASHIER, "select * from public.enquiries");
  check("cannot read messages", r.rows?.length === 0, r);
  r = await as("authenticated", CASHIER, "select * from public.signups");
  check("cannot see the opening list", r.rows?.length === 0, r);
  r = await as("authenticated", CASHIER, "select count(*)::int as n from public.products");
  check("can browse the whole catalogue, drafts included", r.rows?.[0]?.n >= 2, r);
  r = await as("authenticated", CASHIER, "update public.products set price = 1 where slug = 'pub-item'");
  check("cannot change products", r.affected === 0, r);
  r = await as("authenticated", CASHIER, "select public.has_permission('sales.create') as yes, public.has_permission('sales.refund') as no");
  check("can use the till but not approve refunds", r.rows?.[0]?.yes === true && r.rows?.[0]?.no === false, r);

  console.log("\nInventory officer");
  r = await as("authenticated", STOCK, "update public.products set in_stock = false where slug = 'pub-item'");
  check("can update stock on products", r.affected === 1, r);
  r = await as("authenticated", STOCK, "select * from public.prescription_requests");
  check("cannot see prescription requests", r.rows?.length === 0, r);

  console.log("\nAssistant (was \"staff\")");
  r = await as("authenticated", ASSISTANT, "select count(*)::int as n from public.prescription_requests");
  check("can still see prescription requests, as before", r.rows?.[0]?.n > 0, r);
  r = await as("authenticated", ASSISTANT, "select public.has_permission('prescriptions.verify') as v");
  check("cannot verify prescriptions", r.rows?.[0]?.v === false, r);
  r = await db.query("select count(*)::int as n from public.staff_members where role = 'staff'");
  check("no one is left on the old \"staff\" role", r.rows[0].n === 0, r);

  console.log("\nSwitched-off account");
  r = await as("authenticated", LEAVER, "select public.is_staff() as s");
  check("is no longer treated as staff", r.rows?.[0]?.s === false, r);
  r = await as("authenticated", LEAVER, "select * from public.products where not is_published");
  check("sees no draft products", r.rows?.length === 0, r);

  console.log("\nTwo-factor login");
  await db.exec(`insert into auth.mfa_factors (user_id, status) values ('${STAFF}', 'verified')`);
  r = await as("authenticated", STAFF, "select count(*)::int as n from public.prescription_requests");
  check("with 2FA set up, a password-only session sees nothing", r.rows?.[0]?.n === 0, r);
  r = await as("authenticated", STAFF, "select count(*)::int as n from public.prescription_requests", [], { aal: "aal2" });
  check("after the 2FA code, everything is back", r.rows?.[0]?.n > 0, r);
  await db.exec(`delete from auth.mfa_factors where user_id = '${STAFF}'`);

  console.log("\nChanging what roles can do");
  r = await as("authenticated", STAFF, "delete from public.role_permissions where role = 'cashier'");
  check("a pharmacist can't change permissions", r.affected === 0, r);
  r = await as("authenticated", ADMIN, "insert into public.role_permissions values ('cashier', 'sales.discount')");
  check("an admin can give a role a permission", !r.error, r);
  r = await as("authenticated", CASHIER, "select public.has_permission('sales.discount') as d");
  check("and it takes effect straight away", r.rows?.[0]?.d === true, r);
  r = await as("authenticated", ADMIN, "insert into public.role_permissions values ('admin', 'sales.discount')");
  check("the admin role itself can't be restricted or listed", r.code === "23514", r);
  r = await as("authenticated", ADMIN, "update public.staff_members set full_name = 'Hacked', user_id = gen_random_uuid() where user_id = $1", [CASHIER]);
  check("an admin can't reassign a staff row to another login", denied(r), r);

  console.log("\nManager given staff.manage");
  const MANAGER = "88888888-8888-4888-8888-888888888888";
  await db.exec(`
    insert into auth.users values ('${MANAGER}','boss@x.ng');
    insert into public.staff_members (user_id, full_name, role) values ('${MANAGER}','Mo Manager','manager');
    insert into public.role_permissions values ('manager', 'staff.manage');
  `);
  r = await as("authenticated", MANAGER, "update public.staff_members set role = 'pharmacist' where user_id = $1", [CASHIER]);
  check("can change a cashier's role", r.affected === 1, r);
  r = await as("authenticated", MANAGER, "update public.staff_members set role = 'admin' where user_id = $1", [MANAGER]);
  check("can't make themselves an admin", r.code === "PT403", r);
  r = await as("authenticated", MANAGER, "update public.staff_members set is_active = false where user_id = $1", [ADMIN]);
  check("can't switch off an admin", r.code === "PT403", r);
  await db.exec("delete from public.role_permissions where role = 'manager' and permission = 'staff.manage'");
  await db.exec(`update public.staff_members set role = 'cashier' where user_id = '${CASHIER}'`);

  console.log("\nAlways one admin");
  r = await as("authenticated", ADMIN, "update public.staff_members set role = 'manager' where user_id = $1", [ADMIN]);
  check("the last admin can't demote themselves", r.code === "PT400", r);
  r = await as("authenticated", ADMIN, "update public.staff_members set is_active = false where user_id = $1", [ADMIN]);
  check("or switch themselves off", r.code === "PT400", r);

  console.log("\nActivity log");
  r = await as("authenticated", ADMIN, "select action, actor from public.audit_log where table_name = 'role_permissions' and record_id = 'cashier/sales.discount' order by id limit 1");
  check("records permission changes and who made them", r.rows?.[0]?.action === "insert" && r.rows[0].actor === ADMIN, r);
  r = await as("authenticated", ADMIN, "select new_values from public.audit_log where table_name = 'products' and action = 'update' order by id desc limit 1");
  check("keeps only the columns that changed", JSON.stringify(r.rows?.[0]?.new_values) === '{"in_stock":false}', r);
  r = await as("authenticated", STAFF, "select * from public.audit_log");
  check("pharmacists can't read it", r.rows?.length === 0, r);
  r = await as("authenticated", ADMIN, "delete from public.audit_log");
  check("nobody can delete from it", denied(r), r);
  r = await as("authenticated", ADMIN, "update public.audit_log set actor = null");
  check("nobody can edit it", denied(r), r);

  r = await as("authenticated", ADMIN, "select id, reference from public.prescription_requests order by created_at desc limit 1");
  const { id: requestId, reference } = r.rows[0];
  await as("authenticated", ADMIN, "update public.prescription_requests set staff_notes = 'Patient asked about dosage' where id = $1", [requestId]);
  await as("authenticated", ADMIN, "delete from public.prescription_requests where id = $1", [requestId]);
  r = await as("authenticated", ADMIN, "select action, old_values, new_values from public.audit_log where record_id = $1 order by id", [requestId]);
  check(
    `erasing ${reference} keeps the log entries but drops what they said`,
    r.rows?.length === 2 && r.rows.every((row) => row.old_values === null && row.new_values === null),
    r
  );
  r = await as("anon", null, "select * from public.audit_log");
  check("visitors can't read it", denied(r), r);
}
