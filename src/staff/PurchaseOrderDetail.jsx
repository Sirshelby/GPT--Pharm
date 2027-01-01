import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";

import { formatPrice } from "../lib/catalogue.js";
import { supabase } from "../lib/supabase.js";
import { ConfirmButton, Empty, LoadError, Modal, StatusBadge } from "./bits.jsx";
import { formatDate, formatDateTime } from "./format.js";
import { LAGOS_TODAY } from "./inventory.js";
import { isOverdue, ORDER_STATUSES, orderTotal, outstanding } from "./purchasing.js";
import { useStaff } from "./session.jsx";
import { useToast } from "./toast.jsx";

const problemText = (error) =>
  error.code?.startsWith("PT") ? error.message : "That didn't save. Check your connection and try again.";

export default function PurchaseOrderDetail() {
  const { id } = useParams();
  const { can } = useStaff();
  const notify = useToast();
  const navigate = useNavigate();
  const [state, setState] = useState({ status: "loading" });
  const [receiving, setReceiving] = useState(null);

  const load = useCallback(async () => {
    const [order, lines] = await Promise.all([
      supabase
        .from("purchase_orders")
        .select("*, supplier:suppliers(id, name, contact_name, phone, email, address, payment_terms)")
        .eq("id", id)
        .maybeSingle(),
      supabase
        .from("purchase_order_lines")
        .select("*, product:products(id, name, strength, dosage_form, barcode, pack_size)")
        .eq("order_id", id)
        .order("created_at"),
    ]);
    const failed = order.error ?? lines.error;
    if (failed) {
      console.error(failed);
      setState({ status: "failed" });
      return;
    }
    if (!order.data) {
      setState({ status: "missing" });
      return;
    }
    setState({ status: "ready", order: order.data, lines: lines.data });
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  async function run(rpc, message) {
    const { error } = await supabase.rpc(rpc, { order_id: id });
    if (error) {
      notify(problemText(error), { tone: "error" });
      return;
    }
    notify(message);
    load();
    window.dispatchEvent(new Event("staff:changed"));
  }

  async function discard() {
    const { error } = await supabase.from("purchase_orders").delete().eq("id", id);
    if (error) {
      notify(problemText(error), { tone: "error" });
      return;
    }
    notify("Draft thrown away.");
    navigate("/staff/purchase-orders");
  }

  if (state.status === "loading") return <p className="staff-muted" aria-busy="true">Loading…</p>;
  if (state.status === "failed") return <LoadError onRetry={load} />;
  if (state.status === "missing")
    return (
      <Empty>
        <p>That order doesn't exist, or it was a draft that's been thrown away.</p>
        <Link to="/staff/purchase-orders" className="staff-btn">
          Back to orders
        </Link>
      </Empty>
    );

  const { order, lines } = state;
  const isDraft = order.status === "draft";
  const isOpen = order.status === "ordered" || order.status === "part_received";
  const canManage = can("purchasing.manage");
  const canReceive = can("inventory.receive") && isOpen;
  const nothingArrived = lines.every((line) => line.quantity_received === 0);
  const { total, unpriced } = orderTotal(lines);

  return (
    <>
      <p className="staff-back no-print">
        <Link to="/staff/purchase-orders">← All orders</Link>
      </p>
      <div className="staff-head">
        <h1>
          {order.reference}
          <StatusBadge status={`po-${order.status}`} label={ORDER_STATUSES[order.status]} />
        </h1>
        <div className="staff-toolbar no-print">
          {!isDraft && (
            <button type="button" className="staff-btn" onClick={() => window.print()}>
              Print
            </button>
          )}
          {isDraft && canManage && (
            <button
              type="button"
              className="staff-btn staff-btn--primary"
              disabled={lines.length === 0}
              onClick={() => run("place_purchase_order", `${order.reference} placed with ${order.supplier.name}.`)}
            >
              Place order
            </button>
          )}
        </div>
      </div>

      <div className="order-layout">
        <section className="panel order-lines">
          <h2>Items</h2>
          {isDraft && canManage ? (
            <DraftLines order={order} lines={lines} onChange={load} />
          ) : (
            <ReceivedLines lines={lines} canReceive={canReceive} onReceive={setReceiving} />
          )}
          <p className="order-total">
            <span>Order value</span>
            <strong>{total > 0 ? formatPrice(total) : "—"}</strong>
          </p>
          {unpriced > 0 && (
            <p className="staff-muted">
              {unpriced === 1 ? "One item has" : `${unpriced} items have`} no price yet, so the total is incomplete.
            </p>
          )}
        </section>

        <aside className="order-side">
          <section className="panel">
            <h2>Supplier</h2>
            <p className="order-supplier">
              <strong>{order.supplier.name}</strong>
              {order.supplier.contact_name && <span>{order.supplier.contact_name}</span>}
              {order.supplier.phone && <a href={`tel:${order.supplier.phone.replace(/\s/g, "")}`}>{order.supplier.phone}</a>}
              {order.supplier.email && <a href={`mailto:${order.supplier.email}`}>{order.supplier.email}</a>}
              {order.supplier.address && <span>{order.supplier.address}</span>}
              {order.supplier.payment_terms && <span>Terms: {order.supplier.payment_terms}</span>}
            </p>
          </section>

          <OrderDetails order={order} editable={canManage && (isDraft || isOpen)} onSaved={load} />

          {canManage && (isDraft || isOpen) && (
            <section className="panel no-print">
              <h2>{isDraft ? "Not needed?" : "Won't all arrive?"}</h2>
              {isDraft && (
                <ConfirmButton confirmLabel="Yes, throw it away" busyLabel="Throwing away…" onConfirm={discard}>
                  Throw away this draft
                </ConfirmButton>
              )}
              {isOpen && nothingArrived && (
                <ConfirmButton
                  confirmLabel="Yes, cancel it"
                  busyLabel="Cancelling…"
                  onConfirm={() => run("cancel_purchase_order", `${order.reference} cancelled.`)}
                >
                  Cancel this order
                </ConfirmButton>
              )}
              {order.status === "part_received" && (
                <>
                  <p className="staff-muted">Close it if the supplier won't send the rest. What's arrived stays in stock.</p>
                  <ConfirmButton
                    confirmLabel="Yes, close it"
                    busyLabel="Closing…"
                    onConfirm={() => run("close_purchase_order", `${order.reference} closed.`)}
                  >
                    Close short
                  </ConfirmButton>
                </>
              )}
            </section>
          )}
        </aside>
      </div>

      <Modal
        open={receiving != null}
        title={receiving ? `Receive ${receiving.product.name}` : ""}
        onClose={() => setReceiving(null)}
      >
        {receiving && (
          <ReceiveLineForm
            line={receiving}
            onDone={(message) => {
              setReceiving(null);
              notify(message);
              load();
              window.dispatchEvent(new Event("staff:changed"));
            }}
          />
        )}
      </Modal>
    </>
  );
}

function productLabel(product) {
  return [product.strength, product.dosage_form, product.pack_size].filter(Boolean).join(" · ");
}

// While it's a draft: change quantities and prices, add and remove items
function DraftLines({ order, lines, onChange }) {
  const notify = useToast();

  async function update(line, field, raw) {
    const value = raw === "" ? null : Number(raw);
    if (field === "quantity_ordered" && !(value >= 1)) return;
    if (value === (line[field] == null ? null : Number(line[field]))) return;
    const { error } = await supabase.from("purchase_order_lines").update({ [field]: value }).eq("id", line.id);
    if (error) notify(problemText(error), { tone: "error" });
    onChange();
  }

  async function remove(line) {
    const { error } = await supabase.from("purchase_order_lines").delete().eq("id", line.id);
    if (error) notify(problemText(error), { tone: "error" });
    onChange();
  }

  return (
    <>
      {lines.length === 0 ? (
        <p className="staff-muted">Nothing on this order yet. Add products below, or bring in everything that's running low.</p>
      ) : (
        <div className="staff-table-wrap">
          <table className="staff-table staff-table--cards">
            <thead>
              <tr>
                <th scope="col">Product</th>
                <th scope="col">Packs</th>
                <th scope="col">Cost per pack (₦)</th>
                <th scope="col"><span className="visually-hidden">Remove</span></th>
              </tr>
            </thead>
            <tbody>
              {lines.map((line) => (
                <tr key={line.id}>
                  <td>
                    <strong>{line.product.name}</strong>
                    {productLabel(line.product) && <span className="staff-table__sub">{productLabel(line.product)}</span>}
                  </td>
                  <td data-label="Packs">
                    <input
                      className="order-input"
                      type="number"
                      min="1"
                      step="1"
                      inputMode="numeric"
                      defaultValue={line.quantity_ordered}
                      aria-label={`Packs of ${line.product.name}`}
                      onBlur={(event) => update(line, "quantity_ordered", event.target.value)}
                    />
                  </td>
                  <td data-label="Cost per pack (₦)">
                    <input
                      className="order-input"
                      type="number"
                      min="0"
                      step="0.01"
                      inputMode="decimal"
                      defaultValue={line.unit_cost ?? ""}
                      aria-label={`Cost per pack of ${line.product.name}`}
                      onBlur={(event) => update(line, "unit_cost", event.target.value)}
                    />
                  </td>
                  <td className="staff-table__actions">
                    <button type="button" className="staff-btn staff-btn--danger-quiet" onClick={() => remove(line)}>
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <AddLines order={order} lines={lines} onAdded={onChange} />
    </>
  );
}

function AddLines({ order, lines, onAdded }) {
  const notify = useToast();
  const [products, setProducts] = useState([]);
  const [suggestions, setSuggestions] = useState([]);
  const [form, setForm] = useState({ product_id: "", quantity: "", unit_cost: "" });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    Promise.all([
      supabase.from("products").select("id, name").eq("is_archived", false).order("name"),
      supabase.from("reorder_suggestions").select("*"),
    ]).then(([productResult, suggestionResult]) => {
      setProducts(productResult.data ?? []);
      setSuggestions(suggestionResult.data ?? []);
    });
  }, []);

  const onOrder = new Set(lines.map((line) => line.product_id));
  const choices = products.filter((product) => !onOrder.has(product.id));
  const lowStock = suggestions.filter((suggestion) => !onOrder.has(suggestion.product_id));
  const set = (field) => (event) => setForm((current) => ({ ...current, [field]: event.target.value }));

  async function insert(rows, message) {
    setBusy(true);
    const { error } = await supabase.from("purchase_order_lines").insert(rows);
    setBusy(false);
    if (error) {
      notify(problemText(error), { tone: "error" });
      return false;
    }
    notify(message);
    onAdded();
    return true;
  }

  async function addOne(event) {
    event.preventDefault();
    const added = await insert(
      [
        {
          order_id: order.id,
          product_id: form.product_id,
          quantity_ordered: Number(form.quantity),
          unit_cost: form.unit_cost === "" ? null : Number(form.unit_cost),
        },
      ],
      "Added.",
    );
    if (added) setForm({ product_id: "", quantity: "", unit_cost: "" });
  }

  function addLowStock() {
    const rows = lowStock.map((suggestion) => ({
      order_id: order.id,
      product_id: suggestion.product_id,
      quantity_ordered: suggestion.suggested_quantity,
      // Only carry the last price over if it was from this supplier
      unit_cost: suggestion.last_supplier_id === order.supplier_id ? suggestion.last_unit_cost : null,
    }));
    insert(rows, rows.length === 1 ? "Added 1 product that's running low." : `Added ${rows.length} products that are running low.`);
  }

  return (
    <div className="order-add">
      {lowStock.length > 0 && (
        <p className="order-add__low">
          <span>
            {lowStock.length === 1 ? "1 product is" : `${lowStock.length} products are`} at or below the reorder level.
          </span>
          <button type="button" className="staff-btn" onClick={addLowStock} disabled={busy}>
            Add them to this order
          </button>
        </p>
      )}
      <form className="order-add__form" onSubmit={addOne}>
        <label className="staff-field">
          <span>Product</span>
          <select value={form.product_id} onChange={set("product_id")} required>
            <option value="">Choose a product</option>
            {choices.map((product) => (
              <option key={product.id} value={product.id}>
                {product.name}
              </option>
            ))}
          </select>
        </label>
        <label className="staff-field">
          <span>Packs</span>
          <input type="number" min="1" step="1" inputMode="numeric" value={form.quantity} onChange={set("quantity")} required />
        </label>
        <label className="staff-field">
          <span>Cost per pack (₦)</span>
          <input type="number" min="0" step="0.01" inputMode="decimal" value={form.unit_cost} onChange={set("unit_cost")} />
        </label>
        <button type="submit" className="staff-btn staff-btn--primary" disabled={busy}>
          Add
        </button>
      </form>
    </div>
  );
}

// Once placed: what's arrived, what's still to come
function ReceivedLines({ lines, canReceive, onReceive }) {
  return (
    <div className="staff-table-wrap">
      <table className="staff-table staff-table--cards">
        <thead>
          <tr>
            <th scope="col">Product</th>
            <th scope="col">Packs ordered</th>
            <th scope="col">Arrived</th>
            <th scope="col">Cost per pack</th>
            {canReceive && <th scope="col" className="no-print"><span className="visually-hidden">Receive</span></th>}
          </tr>
        </thead>
        <tbody>
          {lines.map((line) => {
            const left = outstanding(line);
            return (
              <tr key={line.id}>
                <td>
                  <Link to={`/staff/inventory/${line.product.id}`} className="staff-table__link">
                    {line.product.name}
                  </Link>
                  {productLabel(line.product) && <span className="staff-table__sub">{productLabel(line.product)}</span>}
                </td>
                <td data-label="Packs ordered">{line.quantity_ordered}</td>
                <td data-label="Arrived">
                  {line.quantity_received}
                  {left > 0 && line.quantity_received > 0 && <span className="staff-table__sub stock-warning">{left} still to come</span>}
                </td>
                <td data-label="Cost per pack">{formatPrice(line.unit_cost) ?? "—"}</td>
                {canReceive && (
                  <td className="staff-table__actions no-print">
                    {left > 0 && (
                      <button type="button" className="staff-btn" onClick={() => onReceive(line)}>
                        Receive
                      </button>
                    )}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function OrderDetails({ order, editable, onSaved }) {
  const notify = useToast();
  const [form, setForm] = useState({
    expected_on: order.expected_on ?? "",
    supplier_invoice_number: order.supplier_invoice_number ?? "",
    notes: order.notes ?? "",
  });
  const [busy, setBusy] = useState(false);
  const set = (field) => (event) => setForm((current) => ({ ...current, [field]: event.target.value }));

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    const { error } = await supabase
      .from("purchase_orders")
      .update({
        expected_on: form.expected_on || null,
        supplier_invoice_number: form.supplier_invoice_number.trim() || null,
        notes: form.notes.trim() || null,
      })
      .eq("id", order.id);
    setBusy(false);
    if (error) {
      notify(problemText(error), { tone: "error" });
      return;
    }
    notify("Saved.");
    onSaved();
  }

  const dates = (
    <dl className="order-dates">
      <dt>Started</dt>
      <dd>{formatDateTime(order.created_at)}</dd>
      {order.ordered_at && (
        <>
          <dt>Placed</dt>
          <dd>{formatDateTime(order.ordered_at)}</dd>
        </>
      )}
      {order.finished_at && (
        <>
          <dt>{ORDER_STATUSES[order.status]}</dt>
          <dd>{formatDateTime(order.finished_at)}</dd>
        </>
      )}
    </dl>
  );

  const saved = (
    <>
      <dl className="order-dates">
        {order.expected_on && (
          <>
            <dt>Expected</dt>
            <dd>{formatDate(order.expected_on)}</dd>
          </>
        )}
        {order.supplier_invoice_number && (
          <>
            <dt>Supplier invoice</dt>
            <dd>{order.supplier_invoice_number}</dd>
          </>
        )}
      </dl>
      {order.notes && <p className="order-notes">{order.notes}</p>}
    </>
  );

  if (!editable) {
    return (
      <section className="panel">
        <h2>Details</h2>
        {dates}
        {saved}
      </section>
    );
  }

  return (
    <section className="panel">
      <h2>Details</h2>
      {dates}
      <div className="print-only">{saved}</div>
      {isOverdue(order, LAGOS_TODAY()) && <p className="stock-danger no-print">This order is overdue.</p>}
      <form className="staff-form no-print" onSubmit={save}>
        <label className="staff-field">
          <span>Expected delivery</span>
          <input type="date" value={form.expected_on} onChange={set("expected_on")} />
        </label>
        {order.status !== "draft" && (
          <label className="staff-field">
            <span>Supplier's invoice number</span>
            <input value={form.supplier_invoice_number} onChange={set("supplier_invoice_number")} maxLength={60} />
          </label>
        )}
        <label className="staff-field">
          <span>Notes</span>
          <textarea rows={3} value={form.notes} onChange={set("notes")} maxLength={1000} />
        </label>
        <div className="staff-form__actions">
          <button type="submit" className="staff-btn" disabled={busy}>
            {busy ? "Saving…" : "Save details"}
          </button>
        </div>
      </form>
    </section>
  );
}

function ReceiveLineForm({ line, onDone }) {
  const left = outstanding(line);
  const [form, setForm] = useState({
    batch_number: "",
    expiry_date: "",
    quantity: String(left),
    unit_cost: line.unit_cost ?? "",
    note: "",
  });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const set = (field) => (event) => setForm((current) => ({ ...current, [field]: event.target.value }));

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setProblem("");
    const { error } = await supabase.rpc("receive_purchase_order_line", {
      line_id: line.id,
      batch_number: form.batch_number,
      expiry_date: form.expiry_date,
      quantity: Number(form.quantity),
      unit_cost: form.unit_cost === "" ? null : Number(form.unit_cost),
      note: form.note,
    });
    setBusy(false);
    if (error) {
      setProblem(problemText(error));
      return;
    }
    onDone(`${form.quantity} ${form.quantity === "1" ? "pack" : "packs"} of ${line.product.name} added to stock (batch ${form.batch_number.trim().toUpperCase()}).`);
  }

  const tomorrow = new Date(Date.parse(LAGOS_TODAY()) + 86_400_000).toISOString().slice(0, 10);

  return (
    <form className="staff-form" onSubmit={save}>
      <p className="staff-muted">
        {left} of {line.quantity_ordered} packs still to come. If a delivery has more than one batch, receive each batch separately.
      </p>
      <div className="staff-form__row">
        <label className="staff-field">
          <span>Batch number</span>
          <input value={form.batch_number} onChange={set("batch_number")} maxLength={60} required autoFocus />
        </label>
        <label className="staff-field">
          <span>Expiry date</span>
          <input type="date" value={form.expiry_date} min={tomorrow} onChange={set("expiry_date")} required />
        </label>
      </div>
      <div className="staff-form__row">
        <label className="staff-field">
          <span>Packs</span>
          <input type="number" min="1" max={left} step="1" inputMode="numeric" value={form.quantity} onChange={set("quantity")} required />
        </label>
        <label className="staff-field">
          <span>Cost per pack (₦)</span>
          <input type="number" min="0" step="0.01" inputMode="decimal" value={form.unit_cost} onChange={set("unit_cost")} />
        </label>
      </div>
      <label className="staff-field">
        <span>Note</span>
        <small>Optional, e.g. the delivery note number</small>
        <input value={form.note} onChange={set("note")} maxLength={500} />
      </label>
      {problem && (
        <p role="alert" className="staff-error">
          {problem}
        </p>
      )}
      <div className="staff-form__actions">
        <button type="submit" className="staff-btn staff-btn--primary" disabled={busy}>
          {busy ? "Saving…" : "Add to stock"}
        </button>
      </div>
    </form>
  );
}
