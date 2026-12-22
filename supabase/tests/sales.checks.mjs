// The till: business settings, sales, discounts and refunds.

export default async function salesChecks({ db, as, check, denied, ADMIN, STAFF, RANDO }) {
  const CASHIER = "c0000000-0000-4000-8000-000000000001";
  const MANAGER = "c0000000-0000-4000-8000-000000000002";
  const CASHIER2 = "c0000000-0000-4000-8000-000000000003";
  await db.exec(`
    insert into auth.users values ('${CASHIER}','till@x.ng'), ('${MANAGER}','boss@x.ng'), ('${CASHIER2}','till2@x.ng');
    insert into public.staff_members (user_id, full_name, role) values
      ('${CASHIER}','Chidi Cashier','cashier'), ('${MANAGER}','Mariam Manager','manager'),
      ('${CASHIER2}','Kemi Cashier','cashier');
    -- The roles checks give cashiers discounts to test editing permissions
    delete from public.role_permissions where role = 'cashier' and permission = 'sales.discount';
  `);

  let r;
  const day = (offset) => {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() + offset);
    return d.toISOString().slice(0, 10);
  };

  console.log("\nBusiness settings");
  r = await as("authenticated", CASHIER, "select vat_rate, receipt_footer from public.business_settings");
  check("staff can read the settings, VAT starts at 0", r.rows?.length === 1 && Number(r.rows[0].vat_rate) === 0, r);
  r = await as("authenticated", MANAGER, "update public.business_settings set vat_rate = 7.5");
  check("a manager can't change settings", r.affected === 0 || denied(r), r);
  r = await as("authenticated", ADMIN, "update public.business_settings set vat_rate = 7.5");
  check("an admin can set the VAT rate", r.affected === 1, r);
  r = await as("authenticated", ADMIN, "update public.business_settings set vat_rate = 75");
  check("a silly VAT rate is refused", r.code === "23514", r);
  r = await as("authenticated", ADMIN, "insert into public.business_settings (id) values (false)");
  check("there's only ever one settings row", denied(r) || r.error, r);
  r = await as("anon", null, "select * from public.business_settings");
  check("visitors can't see the settings", denied(r) || r.rows?.length === 0, r);

  r = await as("authenticated", ADMIN,
    `insert into public.products (slug, name, price, classification, vatable) values
       ('para-500', 'Paracetamol 500mg', 500, 'otc', false),
       ('lotion', 'Body lotion', 2150, 'general', true),
       ('loratadine', 'Loratadine 10mg', 1200, 'pharmacy_only', false),
       ('amox-500', 'Amoxicillin 500mg', 3000, 'pom', false),
       ('no-price', 'No price yet', null, 'otc', false)
     returning id`);
  const [para, lotion, lora, amox, noPrice] = r.rows.map((row) => row.id);
  for (const [product, batch, expiry, quantity] of [
    [para, "P-LATE", day(400), 20],
    [para, "P-SOON", day(30), 3],
    [lotion, "L1", day(500), 10],
    [lora, "LR1", day(200), 10],
    [amox, "A1", day(200), 10],
    [noPrice, "N1", day(200), 10],
  ]) {
    await as("authenticated", ADMIN,
      "select public.receive_stock(product_id=>$1, batch_number=>$2, expiry_date=>$3, quantity=>$4)", [product, batch, expiry, quantity]);
  }

  const sell = (uid, items, extra = {}) =>
    as("authenticated", uid,
      `select public.complete_sale(items=>$1::jsonb, payment_method=>$2, amount_paid=>$3, payment_reference=>$4,
         discount=>$5, discount_reason=>$6, client_key=>$7) as id`,
      [JSON.stringify(items), extra.method ?? "cash", extra.paid ?? null, extra.ref ?? null,
       extra.discount ?? 0, extra.reason ?? null, extra.key ?? null]);
  const stockOf = async (product) =>
    (await as("authenticated", ADMIN, "select available from public.product_stock where product_id = $1", [product])).rows[0].available;

  console.log("\nSelling at the till");
  r = await sell(CASHIER, [{ product_id: para, quantity: 5 }], { paid: 5000 });
  check("a cashier can sell", r.rows?.[0]?.id, r);
  const firstSale = r.rows[0].id;
  r = await as("authenticated", CASHIER, "select reference, subtotal, total, amount_paid, change_given, status from public.sales where id = $1", [firstSale]);
  const sale = r.rows?.[0];
  check("the sale gets a receipt number, total and change",
    sale?.reference?.startsWith("S-") && Number(sale.total) === 2500 && Number(sale.change_given) === 2500 && sale.status === "completed", r);
  r = await as("authenticated", CASHIER,
    `select b.batch_number, sb.quantity from public.sale_item_batches sb
     join public.sale_items i on i.id = sb.sale_item_id join public.stock_batches b on b.id = sb.batch_id
     where i.sale_id = $1 order by b.expiry_date`, [firstSale]);
  check("stock comes from the batch expiring first, then the next",
    r.rows?.length === 2 && r.rows[0].batch_number === "P-SOON" && r.rows[0].quantity === 3 && r.rows[1].quantity === 2, r);
  check("stock goes down by what was sold", (await stockOf(para)) === 18, {});
  r = await as("authenticated", ADMIN,
    "select count(*)::int as n from public.stock_movements where reason = 'sold' and reference_type = 'sale' and reference_id = $1", [firstSale]);
  check("the stock ledger points back at the sale", r.rows?.[0]?.n === 2, r);

  r = await sell(CASHIER, [{ product_id: para, quantity: 1 }], { paid: 100 });
  check("cash short of the total is refused", r.code === "PT400", r);
  r = await sell(CASHIER, [{ product_id: para, quantity: 1 }, { product_id: para, quantity: 1 }], { method: "transfer", ref: "TRF-1" });
  r = await as("authenticated", CASHIER,
    "select i.quantity, s.amount_paid, s.change_given, s.payment_reference from public.sales s join public.sale_items i on i.sale_id = s.id where s.payment_reference = 'TRF-1'");
  check("the same product twice becomes one line, and transfers are taken as the exact total",
    r.rows?.length === 1 && r.rows[0].quantity === 2 && Number(r.rows[0].amount_paid) === 1000 && Number(r.rows[0].change_given) === 0, r);

  const key = crypto.randomUUID();
  const once = await sell(CASHIER, [{ product_id: para, quantity: 1 }], { method: "card", key });
  const twice = await sell(CASHIER, [{ product_id: para, quantity: 1 }], { method: "card", key });
  check("a double click records the sale once", once.rows?.[0]?.id && once.rows[0].id === twice.rows?.[0]?.id, { once, twice });
  check("and takes the stock once", (await stockOf(para)) === 15, {});

  r = await sell(CASHIER, [{ product_id: para, quantity: 99 }], { method: "card" });
  check("selling more than is in stock is refused (PT409)", r.code === "PT409", r);
  check("and nothing is taken", (await stockOf(para)) === 15, {});
  r = await sell(CASHIER, [{ product_id: lotion, quantity: 1 }, { product_id: para, quantity: 99 }], { method: "card" });
  check("one short line stops the whole sale", r.code === "PT409", r);
  check("so the other line's stock is untouched", (await stockOf(lotion)) === 10, {});
  r = await sell(CASHIER, [{ product_id: amox, quantity: 1 }], { method: "card" });
  check("prescription-only medicines can't be sold at the till", r.code === "PT400" && /prescription/.test(r.error), r);
  r = await sell(CASHIER, [{ product_id: lora, quantity: 1 }], { method: "card" });
  check("a cashier can't sell a pharmacy-only medicine", r.code === "PT403", r);
  r = await sell(STAFF, [{ product_id: lora, quantity: 1 }], { method: "card" });
  check("a pharmacist can", r.rows?.[0]?.id, r);
  r = await sell(CASHIER, [{ product_id: noPrice, quantity: 1 }], { method: "card" });
  check("a product with no price can't be sold", r.code === "PT400", r);
  r = await sell(CASHIER, [], { method: "card" });
  check("an empty basket is refused", r.code === "PT400", r);
  r = await sell(CASHIER, [{ product_id: para, quantity: 0 }], { method: "card" });
  check("a zero quantity is refused", r.code === "PT400", r);
  r = await sell(CASHIER, [{ product_id: para, quantity: 1 }], { method: "bitcoin" });
  check("a made-up payment method is refused", r.code === "PT400", r);
  r = await sell(RANDO, [{ product_id: para, quantity: 1 }], { method: "card" });
  check("someone who isn't staff can't sell", r.code === "PT403", r);
  r = await as("anon", null, "select public.complete_sale('[]'::jsonb, 'cash')");
  check("visitors can't call the till at all", denied(r), r);

  console.log("\nVAT and discounts");
  r = await sell(CASHIER, [{ product_id: lotion, quantity: 2 }, { product_id: para, quantity: 2 }], { method: "card" });
  r = await as("authenticated", CASHIER, "select total, vat_total from public.sales where id = $1", [r.rows[0].id]);
  check("VAT is worked out of the price, only on vatable products (4300 incl. 7.5% = 300)",
    Number(r.rows?.[0]?.total) === 5300 && Number(r.rows[0].vat_total) === 300, r);
  r = await sell(CASHIER, [{ product_id: para, quantity: 2 }], { method: "card", discount: 100, reason: "Loyal customer" });
  check("a cashier can't give a discount", r.code === "PT403", r);
  r = await sell(MANAGER, [{ product_id: lotion, quantity: 2 }], { method: "card", discount: 300 });
  check("a discount needs a reason", r.code === "PT400", r);
  r = await sell(MANAGER, [{ product_id: lotion, quantity: 2 }], { method: "card", discount: 5000, reason: "Too much" });
  check("a discount can't be more than the sale", r.code === "PT400", r);
  r = await sell(MANAGER, [{ product_id: lotion, quantity: 2 }, { product_id: para, quantity: 2 }], { method: "card", discount: 530, reason: "Staff discount" });
  check("a manager can give a discount", r.rows?.[0]?.id, r);
  const discounted = r.rows[0].id;
  r = await as("authenticated", MANAGER, "select total, vat_total, discount_by, discount_reason from public.sales where id = $1", [discounted]);
  check("the discount comes off the total, VAT shrinks with it, and who gave it is recorded",
    Number(r.rows?.[0]?.total) === 4770 && Number(r.rows[0].vat_total) === 270 && r.rows[0].discount_by === MANAGER, r);

  console.log("\nWho sees which sales");
  await sell(CASHIER2, [{ product_id: para, quantity: 1 }], { method: "card" });
  r = await as("authenticated", CASHIER, "select distinct sold_by from public.sales");
  check("a cashier sees only their own sales", r.rows?.length === 1 && r.rows[0].sold_by === CASHIER, r);
  r = await as("authenticated", MANAGER, "select distinct sold_by from public.sales");
  check("a manager sees everyone's", r.rows?.length >= 3, r);
  r = await as("authenticated", CASHIER, "select count(*)::int as n from public.sale_items i join public.sales s on s.id = i.sale_id where s.sold_by <> $1", [CASHIER]);
  check("and a cashier can't read other people's sale lines either", r.rows?.[0]?.n === 0, r);
  r = await as("authenticated", CASHIER, "update public.sales set total = 0 where id = $1", [firstSale]);
  check("nobody can edit a sale", denied(r), r);
  r = await as("authenticated", ADMIN, "delete from public.sales where id = $1", [firstSale]);
  check("not even an admin can delete one", denied(r), r);
  r = await as("authenticated", CASHIER, "insert into public.sales (subtotal, total, payment_method, amount_paid) values (0, 0, 'cash', 0)");
  check("sales can't be written directly", denied(r), r);

  const refund = (uid, saleId, items, reason = "Customer changed their mind", restock = false) =>
    as("authenticated", uid, "select public.refund_sale(sale_id=>$1, items=>$2::jsonb, reason=>$3, restock=>$4) as id",
      [saleId, JSON.stringify(items), reason, restock]);
  const lineOf = async (saleId, product) =>
    (await as("authenticated", MANAGER, "select id from public.sale_items where sale_id = $1 and product_id = $2", [saleId, product])).rows[0].id;

  console.log("\nRefunds");
  const paraLine = await lineOf(firstSale, para);
  r = await refund(CASHIER, firstSale, [{ sale_item_id: paraLine, quantity: 1 }]);
  check("a cashier can't give refunds", r.code === "PT403", r);
  r = await refund(MANAGER, firstSale, [{ sale_item_id: paraLine, quantity: 1 }], "");
  check("a refund needs a reason", r.code === "PT400", r);
  r = await refund(MANAGER, firstSale, [{ sale_item_id: paraLine, quantity: 9 }]);
  check("more can't be refunded than was sold", r.code === "PT400", r);
  r = await refund(MANAGER, firstSale, [{ sale_item_id: await lineOf(discounted, lotion), quantity: 1 }]);
  check("an item from another sale is refused", r.code === "PT400", r);

  r = await refund(MANAGER, firstSale, [{ sale_item_id: paraLine, quantity: 2 }]);
  check("a manager can refund part of a sale", r.rows?.[0]?.id, r);
  r = await as("authenticated", MANAGER,
    "select r.amount, r.method, r.reference, s.status from public.refunds r join public.sales s on s.id = r.sale_id where r.id = $1", [r.rows[0].id]);
  check("it's refunded the way it was paid, and the sale shows part refunded",
    Number(r.rows?.[0]?.amount) === 1000 && r.rows[0].method === "cash" && r.rows[0].reference.startsWith("RF-") && r.rows[0].status === "part_refunded", r);
  check("returned stock stays off the shelf unless restocked", (await stockOf(para)) === 10, {});

  r = await refund(MANAGER, firstSale, [{ sale_item_id: paraLine, quantity: 3 }], "Sealed packs back", true);
  check("the rest can be refunded and put back on the shelf", r.rows?.[0]?.id, r);
  check("stock goes back up", (await stockOf(para)) === 13, {});
  r = await as("authenticated", MANAGER,
    "select b.batch_number, m.change from public.stock_movements m join public.stock_batches b on b.id = m.batch_id where m.reason = 'returned' order by b.batch_number");
  check("and back into the batches it came from", r.rows?.length >= 1 && r.rows.every((row) => ["P-LATE", "P-SOON"].includes(row.batch_number)), r);
  r = await as("authenticated", MANAGER, "select status from public.sales where id = $1", [firstSale]);
  check("a fully refunded sale shows as refunded", r.rows?.[0]?.status === "refunded", r);
  r = await refund(MANAGER, firstSale, [{ sale_item_id: paraLine, quantity: 1 }]);
  check("a refunded sale can't be refunded again", r.code === "PT400", r);
  r = await as("authenticated", MANAGER, "select coalesce(sum(amount), 0) as total from public.refunds where sale_id = $1", [firstSale]);
  check("refunds never add up to more than was paid", Number(r.rows?.[0]?.total) === 2500, r);

  r = await refund(MANAGER, discounted, [{ sale_item_id: await lineOf(discounted, lotion), quantity: 1 }]);
  r = await as("authenticated", MANAGER, "select amount from public.refunds where id = $1", [r.rows?.[0]?.id]);
  check("a discounted sale is refunded at what was actually paid (2150 less 10%)", Number(r.rows?.[0]?.amount) === 1935, r);

  await as("authenticated", ADMIN,
    "select public.set_batch_status(b.id, 'recalled') from public.stock_batches b where b.batch_number = 'L1'");
  r = await refund(MANAGER, discounted, [{ sale_item_id: await lineOf(discounted, lotion), quantity: 1 }], "Recalled", true);
  check("recalled stock can't go back on the shelf", r.code === "PT400" && /recall|taken off/.test(r.error), r);
  r = await refund(MANAGER, discounted, [{ sale_item_id: await lineOf(discounted, lotion), quantity: 1 }], "Recalled", false);
  check("but can still be refunded without restocking", r.rows?.[0]?.id, r);

  r = await as("authenticated", CASHIER, "select count(*)::int as n from public.refunds");
  check("a cashier sees refunds on their own sales", r.rows?.[0]?.n === 2, r);
  r = await as("authenticated", CASHIER2, "select count(*)::int as n from public.refunds");
  check("but not on anyone else's", r.rows?.[0]?.n === 0, r);
}
