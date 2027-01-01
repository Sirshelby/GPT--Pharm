import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";

import { formatPrice } from "../lib/catalogue.js";
import { supabase } from "../lib/supabase.js";
import { LoadError, Modal } from "./bits.jsx";
import { formatDate, formatDateTime } from "./format.js";
import { mostSellable, PACK_COLUMNS, pieceWord, stockText } from "./packs.js";
import Receipt, { loadReceipt } from "./Receipt.jsx";
import { useStaff } from "./session.jsx";
import { basketTotals, changeDue, PAYMENT_METHODS, searchProducts } from "./till.js";
import { approveBlock, dispenseBasket, fillLabel, fillsLeft, startingQuantities } from "./dispensing.js";

const problemText = (error, fallback) => (error.code?.startsWith("PT") ? error.message : fallback);

// The pharmacist's half of a prescription: the medicines on it, the check
// and approval, and dispensing against it.
export default function PrescriptionReview({ request, names, onChanged }) {
  const { can } = useStaff();
  const canVerify = can("prescriptions.verify");
  const canDispense = can("prescriptions.dispense");
  const [state, setState] = useState({ status: "loading" });

  const load = useCallback(async () => {
    const [items, fills, products, stock, settings] = await Promise.all([
      supabase.from("prescription_items").select("*").eq("request_id", request.id).order("created_at"),
      supabase
        .from("dispensings")
        .select("id, fill_number, dispensed_by, created_at, sale:sales(id, reference, total)")
        .eq("request_id", request.id)
        .order("fill_number"),
      supabase
        .from("products")
        .select(`id, name, generic_name, brand_name, sku, barcode, price, classification, vatable, pack_size, is_archived, ${PACK_COLUMNS}`)
        .order("name"),
      supabase.from("product_stock").select("product_id, available"),
      supabase.from("business_settings").select("vat_rate").maybeSingle(),
    ]);
    const failed = items.error ?? fills.error ?? products.error ?? stock.error ?? settings.error;
    if (failed) {
      console.error(failed);
      setState({ status: "failed" });
      return;
    }
    setState({
      status: "ready",
      items: items.data,
      fills: fills.data,
      products: new Map(products.data.map((p) => [p.id, p])),
      stock: new Map(stock.data.map((row) => [row.product_id, row.available])),
      vatRate: Number(settings.data?.vat_rate ?? 0),
    });
  }, [request.id]);

  useEffect(() => {
    load();
  }, [load]);

  const changed = () => {
    load();
    onChanged();
  };

  if (state.status === "loading") return <section className="panel"><p className="staff-muted">Loading the medicines…</p></section>;
  if (state.status === "failed") return <section className="panel"><LoadError onRetry={load} /></section>;

  const { items, fills, products } = state;
  const editable = canVerify && request.review === "pending" && request.status !== "cancelled";

  return (
    <>
      <MedicineList items={items} products={products} editable={editable} requestId={request.id} onChanged={load} />

      {request.review === "pending" &&
        request.status !== "cancelled" &&
        (canVerify ? (
          <ReviewForm request={request} block={approveBlock(items, products)} onChanged={changed} />
        ) : (
          <section className="panel">
            <h2>Pharmacist check</h2>
            <p className="staff-muted">A pharmacist needs to check this prescription before it can be dispensed.</p>
          </section>
        ))}

      {request.review === "rejected" && (
        <section className="panel panel--danger">
          <h2>Rejected</h2>
          <p className="detail__text">{request.rejection_reason}</p>
          <p className="staff-muted">
            {names[request.reviewed_by] ?? "A pharmacist"}, {formatDateTime(request.reviewed_at)}
          </p>
        </section>
      )}

      {request.review === "approved" && (
        <Dispensing request={request} state={state} names={names} canDispense={canDispense} onChanged={changed} />
      )}
    </>
  );
}

function MedicineList({ items, products, editable, requestId, onChanged }) {
  const [problem, setProblem] = useState("");

  async function remove(id) {
    const { error } = await supabase.from("prescription_items").delete().eq("id", id);
    if (error) {
      console.error(error);
      setProblem("Couldn't remove that line. Try again.");
      return;
    }
    onChanged();
  }

  async function match(id, productId) {
    const { error } = await supabase.from("prescription_items").update({ product_id: productId }).eq("id", id);
    if (error) {
      console.error(error);
      setProblem("Couldn't save that match. Try again.");
      return;
    }
    onChanged();
  }

  return (
    <section className="panel">
      <h2>Medicines prescribed</h2>
      {items.length === 0 ? (
        <p className="staff-muted">
          {editable ? "Nothing listed yet. Add each medicine as it's written on the prescription." : "Not listed yet."}
        </p>
      ) : (
        <ul className="rx-items">
          {items.map((item) => {
            const product = products.get(item.product_id);
            return (
              <li key={item.id} className="rx-items__line">
                <span className="rx-items__written">
                  {item.medicine}
                  {item.directions && <small>{item.directions}</small>}
                </span>
                <span className="rx-items__qty">
                  × {item.quantity} {product && pieceWord(product, item.quantity)}
                </span>
                <span className="rx-items__product">
                  {product ? (
                    <>
                      {product.name}
                      {product.price != null && (
                        <small>
                          {formatPrice(product.price)} a pack{product.units_per_pack > 1 && ` of ${product.units_per_pack}`}
                        </small>
                      )}
                    </>
                  ) : editable ? (
                    <ProductPicker products={products} onPick={(picked) => match(item.id, picked.id)} label={`Match ${item.medicine}`} />
                  ) : (
                    <small className="stock-danger">Not matched to a product</small>
                  )}
                </span>
                {editable && (
                  <button type="button" className="staff-link" onClick={() => remove(item.id)} aria-label={`Remove ${item.medicine}`}>
                    Remove
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {problem && (
        <p role="alert" className="staff-error">
          {problem}
        </p>
      )}
      {editable && <AddMedicine requestId={requestId} products={products} onAdded={onChanged} />}
    </section>
  );
}

const emptyLine = { medicine: "", product: null, quantity: "", directions: "" };

function AddMedicine({ requestId, products, onAdded }) {
  const [line, setLine] = useState(emptyLine);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const set = (field) => (event) => setLine((current) => ({ ...current, [field]: event.target.value }));

  async function add(event) {
    event.preventDefault();
    setBusy(true);
    setProblem("");
    const { error } = await supabase.from("prescription_items").insert({
      request_id: requestId,
      medicine: line.medicine.trim(),
      product_id: line.product?.id ?? null,
      quantity: Number(line.quantity),
      directions: line.directions.trim() || null,
    });
    setBusy(false);
    if (error) {
      console.error(error);
      setProblem("Couldn't add that medicine. Check the details and try again.");
      return;
    }
    setLine(emptyLine);
    onAdded();
  }

  return (
    <form className="staff-form rx-add" onSubmit={add}>
      <h3>Add a medicine</h3>
      <div className="staff-form__row">
        <label className="staff-field">
          <span>As written</span>
          <input value={line.medicine} onChange={set("medicine")} required minLength={2} maxLength={200} placeholder="e.g. Amlodipine 5mg od" />
        </label>
        <label className="staff-field rx-add__qty">
          <span>Quantity{line.product && ` (${pieceWord(line.product)})`}</span>
          <small>{line.product && line.product.units_per_pack === 1 ? "Whole packs or bottles" : "Tablets or capsules, not packs"}</small>
          <input type="number" min="1" max="10000" step="1" inputMode="numeric" value={line.quantity} onChange={set("quantity")} required />
        </label>
      </div>
      <label className="staff-field">
        <span>Directions</span>
        <small>As they'll go on the label</small>
        <input value={line.directions} onChange={set("directions")} maxLength={300} placeholder="e.g. Take one tablet once a day" />
      </label>
      <div className="staff-field">
        <span>Dispense as</span>
        {line.product ? (
          <p>
            {line.product.name}{" "}
            <button type="button" className="staff-link" onClick={() => setLine((current) => ({ ...current, product: null }))}>
              Change
            </button>
          </p>
        ) : (
          <ProductPicker products={products} onPick={(product) => setLine((current) => ({ ...current, product }))} label="Find the product" />
        )}
      </div>
      {problem && (
        <p role="alert" className="staff-error">
          {problem}
        </p>
      )}
      <div className="staff-form__actions">
        <button type="submit" className="staff-btn" disabled={busy}>
          {busy ? "Adding…" : "Add to the list"}
        </button>
      </div>
    </form>
  );
}

function ProductPicker({ products, onPick, label }) {
  const [query, setQuery] = useState("");
  const results = useMemo(
    () => searchProducts([...products.values()].filter((p) => !p.is_archived), query, 6),
    [products, query],
  );

  return (
    <span className="rx-picker">
      <input
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        // Enter shouldn't submit the form around it
        onKeyDown={(event) => event.key === "Enter" && event.preventDefault()}
        placeholder="Search products"
        aria-label={label}
      />
      {results.length > 0 && (
        <span className="rx-picker__results" role="list">
          {results.map((product) => (
            <button key={product.id} type="button" role="listitem" onClick={() => onPick(product)}>
              {product.name}
              {product.pack_size && <small>{product.pack_size}</small>}
            </button>
          ))}
        </span>
      )}
    </span>
  );
}

function ReviewForm({ request, block, onChanged }) {
  const [form, setForm] = useState({
    prescriber_name: request.prescriber_name ?? "",
    prescriber_registration: request.prescriber_registration ?? "",
    prescriber_facility: request.prescriber_facility ?? "",
    prescriber_phone: request.prescriber_phone ?? "",
    prescribed_on: request.prescribed_on ?? "",
    patient_date_of_birth: request.patient_date_of_birth ?? "",
    refills_allowed: String(request.refills_allowed ?? 0),
  });
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const set = (field) => (event) => setForm((current) => ({ ...current, [field]: event.target.value }));

  async function approve(event) {
    event.preventDefault();
    setBusy(true);
    setProblem("");
    const { error } = await supabase.rpc("approve_prescription", {
      request_id: request.id,
      prescriber_name: form.prescriber_name,
      prescriber_registration: form.prescriber_registration || null,
      prescriber_facility: form.prescriber_facility || null,
      prescriber_phone: form.prescriber_phone || null,
      prescribed_on: form.prescribed_on || null,
      refills_allowed: Number(form.refills_allowed),
      patient_date_of_birth: form.patient_date_of_birth || null,
    });
    setBusy(false);
    if (error) {
      setProblem(problemText(error, "Couldn't approve it. Check your connection and try again."));
      return;
    }
    onChanged();
  }

  async function reject(event) {
    event.preventDefault();
    setBusy(true);
    setProblem("");
    const { error } = await supabase.rpc("reject_prescription", { request_id: request.id, reason });
    setBusy(false);
    if (error) {
      setProblem(problemText(error, "Couldn't reject it. Check your connection and try again."));
      return;
    }
    onChanged();
  }

  const today = new Date().toISOString().slice(0, 10);

  return (
    <section className="panel">
      <h2>Pharmacist check</h2>
      <p className="staff-muted">
        Check the prescription is genuine, in date and right for the patient, then record who wrote it.
      </p>

      {rejecting ? (
        <form className="staff-form" onSubmit={reject}>
          <label className="staff-field">
            <span>Why can't it be dispensed?</span>
            <small>The customer will be told this, so keep it plain</small>
            <textarea rows={3} value={reason} onChange={(event) => setReason(event.target.value)} required minLength={5} maxLength={500} />
          </label>
          {problem && (
            <p role="alert" className="staff-error">
              {problem}
            </p>
          )}
          <div className="staff-form__actions">
            <button type="submit" className="staff-btn staff-btn--danger" disabled={busy}>
              {busy ? "Rejecting…" : "Reject prescription"}
            </button>
            <button type="button" className="staff-btn" onClick={() => setRejecting(false)} disabled={busy}>
              Back
            </button>
          </div>
        </form>
      ) : (
        <form className="staff-form" onSubmit={approve}>
          <div className="staff-form__row">
            <label className="staff-field">
              <span>Prescriber's name</span>
              <input value={form.prescriber_name} onChange={set("prescriber_name")} required minLength={2} maxLength={120} placeholder="e.g. Dr Ngozi Eze" />
            </label>
            <label className="staff-field">
              <span>MDCN number</span>
              <small>Optional</small>
              <input value={form.prescriber_registration} onChange={set("prescriber_registration")} maxLength={60} />
            </label>
          </div>
          <div className="staff-form__row">
            <label className="staff-field">
              <span>Hospital or clinic</span>
              <small>Optional</small>
              <input value={form.prescriber_facility} onChange={set("prescriber_facility")} maxLength={200} />
            </label>
            <label className="staff-field">
              <span>Prescriber's phone</span>
              <small>Optional</small>
              <input type="tel" value={form.prescriber_phone} onChange={set("prescriber_phone")} maxLength={40} />
            </label>
          </div>
          <div className="staff-form__row">
            <label className="staff-field">
              <span>Date on the prescription</span>
              <input type="date" max={today} value={form.prescribed_on} onChange={set("prescribed_on")} />
            </label>
            <label className="staff-field">
              <span>Patient's date of birth</span>
              <input type="date" max={today} value={form.patient_date_of_birth} onChange={set("patient_date_of_birth")} />
            </label>
            <label className="staff-field">
              <span>Refills allowed</span>
              <input type="number" min="0" max="12" step="1" inputMode="numeric" value={form.refills_allowed} onChange={set("refills_allowed")} required />
            </label>
          </div>
          {block && <p className="staff-muted">{block}</p>}
          {problem && (
            <p role="alert" className="staff-error">
              {problem}
            </p>
          )}
          <div className="staff-form__actions">
            <button type="submit" className="staff-btn staff-btn--primary" disabled={busy || Boolean(block)}>
              {busy ? "Approving…" : "Approve prescription"}
            </button>
            <button type="button" className="staff-btn staff-btn--danger-quiet" onClick={() => setRejecting(true)} disabled={busy}>
              Reject…
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

const emptyPayment = { method: "cash", tendered: "", reference: "" };

function Dispensing({ request, state, names, canDispense, onChanged }) {
  const { items, fills, products, stock, vatRate } = state;
  const available = useCallback((productId) => stock.get(productId) ?? 0, [stock]);
  const left = fillsLeft(request, fills.length);
  const [quantities, setQuantities] = useState(() => startingQuantities(items, available, products));
  const [payment, setPayment] = useState(emptyPayment);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [receipt, setReceipt] = useState(null);
  const key = useRef(crypto.randomUUID());

  useEffect(() => {
    setQuantities(startingQuantities(items, available, products));
  }, [items, available, products]);

  const basket = dispenseBasket(items, products, quantities);
  const totals = basketTotals(basket, { vatRate });
  const change = payment.method === "cash" ? changeDue(totals.total, payment.tendered) : null;
  const cashShort = payment.method === "cash" && payment.tendered !== "" && change < 0;
  const overStock = items.some((item) => (quantities[item.id] ?? 0) > available(item.product_id));
  const unsplit = items.filter((item) => {
    const quantity = quantities[item.id] ?? 0;
    return mostSellable(products.get(item.product_id), quantity) !== quantity;
  });
  const ready = basket.length > 0 && !overStock && unsplit.length === 0 && !cashShort && !busy;
  const setPay = (field) => (event) => setPayment((current) => ({ ...current, [field]: event.target.value }));

  async function dispense(event) {
    event.preventDefault();
    if (!ready) return;
    setBusy(true);
    setProblem("");
    const { data: saleId, error } = await supabase.rpc("dispense_prescription", {
      request_id: request.id,
      items: items
        .filter((item) => (quantities[item.id] ?? 0) > 0)
        .map((item) => ({ prescription_item_id: item.id, quantity: quantities[item.id] })),
      payment_method: payment.method,
      amount_paid: payment.method === "cash" && payment.tendered !== "" ? Number(payment.tendered) : null,
      payment_reference: payment.method === "cash" ? null : payment.reference,
      client_key: key.current,
    });
    if (error) {
      setBusy(false);
      setProblem(problemText(error, "It didn't go through. Check your connection and try again."));
      return;
    }
    key.current = crypto.randomUUID();
    setPayment(emptyPayment);
    setBusy(false);
    try {
      setReceipt(await loadReceipt(saleId));
    } catch (failed) {
      console.error(failed);
      setReceipt({ failed: true, saleId });
    }
  }

  function closeReceipt() {
    setReceipt(null);
    onChanged();
  }

  return (
    <section className="panel">
      <h2>Dispensing</h2>
      <dl className="facts">
        <dt>Prescriber</dt>
        <dd>
          {request.prescriber_name}
          {request.prescriber_registration && ` (${request.prescriber_registration})`}
          {request.prescriber_facility && <span className="staff-table__sub">{request.prescriber_facility}</span>}
        </dd>
        {request.prescribed_on && (
          <>
            <dt>Written on</dt>
            <dd>{formatDate(request.prescribed_on)}</dd>
          </>
        )}
        <dt>Approved by</dt>
        <dd>
          {names[request.reviewed_by] ?? "A pharmacist"}, {formatDateTime(request.reviewed_at)}
        </dd>
        <dt>Fills</dt>
        <dd>
          {fills.length} of {1 + request.refills_allowed} used
          {request.refills_allowed > 0 && ` (original and ${request.refills_allowed} refill${request.refills_allowed === 1 ? "" : "s"})`}
        </dd>
      </dl>

      {fills.length > 0 && (
        <ol className="timeline">
          {fills.map((fill) => (
            <li key={fill.id}>
              <strong>
                {fillLabel(fill.fill_number)} · <Link to={`/staff/sales/${fill.sale.id}`}>{fill.sale.reference}</Link> ·{" "}
                {formatPrice(fill.sale.total)}
              </strong>
              <span>
                {formatDateTime(fill.created_at)} by {names[fill.dispensed_by] ?? "a former staff member"}
              </span>
            </li>
          ))}
        </ol>
      )}

      {canDispense && left > 0 && (
        <form className="staff-form rx-dispense" onSubmit={dispense}>
          <h3>Dispense {fillLabel(fills.length + 1).toLowerCase()}</h3>
          <ul className="rx-items">
            {items.map((item) => {
              const product = products.get(item.product_id);
              const inStock = available(item.product_id);
              const quantity = quantities[item.id] ?? 0;
              return (
                <li key={item.id} className="rx-items__line">
                  <span className="rx-items__written">
                    {product?.name}
                    <small>
                      {item.quantity} {pieceWord(product, item.quantity)} prescribed · {stockText(inStock, product)} in stock
                    </small>
                    {quantity > inStock && <small className="stock-danger">Only {stockText(inStock, product)} in stock</small>}
                    {(unsplit.includes(item) || mostSellable(product, item.quantity) < item.quantity) && (
                      <small className={unsplit.includes(item) ? "stock-danger" : undefined}>
                        Sold in whole packs of {product.units_per_pack}. To split a pack, add a price for one {product.unit_name} on the
                        Products page.
                      </small>
                    )}
                  </span>
                  <label className="rx-items__qty">
                    <span className="visually-hidden">Quantity of {product?.name} to hand over</span>
                    <input
                      type="number"
                      min="0"
                      max={item.quantity}
                      step="1"
                      inputMode="numeric"
                      value={quantity}
                      onChange={(event) =>
                        setQuantities((current) => ({
                          ...current,
                          [item.id]: Math.min(item.quantity, Math.max(0, Math.floor(Number(event.target.value) || 0))),
                        }))
                      }
                    />
                  </label>
                  <span className="rx-items__product">{formatPrice(basketTotals(dispenseBasket([item], products, quantities)).total)}
                    {quantity > 0 && product.units_per_pack > 1 && <small>{stockText(quantity, product)}</small>}</span>
                </li>
              );
            })}
          </ul>

          <dl className="till__totals">
            <div className="till__total">
              <dt>Total</dt>
              <dd>{formatPrice(totals.total)}</dd>
            </div>
            {totals.vat > 0 && (
              <div>
                <dt>Includes VAT</dt>
                <dd>{formatPrice(totals.vat)}</dd>
              </div>
            )}
          </dl>

          <fieldset className="staff-choice staff-choice--inline">
            <legend>Paid by</legend>
            {Object.entries(PAYMENT_METHODS).map(([value, label]) => (
              <label key={value}>
                <input type="radio" name="rx-method" value={value} checked={payment.method === value} onChange={setPay("method")} />
                {label}
              </label>
            ))}
          </fieldset>

          {payment.method === "cash" ? (
            <div className="staff-form__row">
              <label className="staff-field">
                <span>Cash received (₦)</span>
                <small>Leave empty for the exact amount</small>
                <input type="number" min="0" step="0.01" inputMode="decimal" value={payment.tendered} onChange={setPay("tendered")} />
              </label>
              <p className={`till__change${cashShort ? " stock-danger" : ""}`} aria-live="polite">
                {change == null ? "" : cashShort ? `${formatPrice(-change)} short` : `Change ${formatPrice(change)}`}
              </p>
            </div>
          ) : (
            <label className="staff-field">
              <span>{payment.method === "card" ? "Card slip number" : "Transfer reference"}</span>
              <small>Optional</small>
              <input value={payment.reference} onChange={setPay("reference")} maxLength={80} />
            </label>
          )}

          {problem && (
            <p role="alert" className="staff-error">
              {problem}
            </p>
          )}
          <div className="staff-form__actions">
            <button type="submit" className="staff-btn staff-btn--primary" disabled={!ready}>
              {busy ? "Dispensing…" : `Dispense and take ${formatPrice(totals.total)}`}
            </button>
          </div>
        </form>
      )}

      {left === 0 && fills.length > 0 && <p className="staff-muted">All fills on this prescription have been dispensed.</p>}

      <Modal open={Boolean(receipt)} title="Dispensed" onClose={closeReceipt}>
        {receipt?.failed ? (
          <p>
            It went through, but the receipt didn't load. <Link to={`/staff/sales/${receipt.saleId}`}>Open the sale</Link> to print it.
          </p>
        ) : (
          receipt && (
            <Receipt
              sale={receipt.sale}
              items={receipt.sale.items}
              refunds={receipt.sale.refunds}
              cashier={receipt.cashier}
              footer={receipt.footer}
            />
          )
        )}
        <div className="staff-form__actions no-print">
          <button type="button" className="staff-btn" onClick={() => window.print()} disabled={receipt?.failed}>
            Print receipt
          </button>
          <button type="button" className="staff-btn staff-btn--primary" onClick={closeReceipt} autoFocus>
            Done
          </button>
        </div>
      </Modal>
    </section>
  );
}
