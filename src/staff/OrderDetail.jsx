import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router";

import { formatPrice } from "../lib/catalogue.js";
import { supabase } from "../lib/supabase.js";
import { useStaff } from "./session.jsx";
import { LoadError, Modal, StatusBadge } from "./bits.jsx";
import { formatDateTime, ORDER_STATUSES, statusLabel, whatsappNumber } from "./format.js";
import Receipt, { loadReceipt } from "./Receipt.jsx";
import { changeDue, PAYMENT_METHODS } from "./till.js";

// The next step for each status, as the button that takes it
const NEXT_STEP = {
  placed: { status: "confirmed", label: "Confirm order", hint: "Call the customer first to check the order and any delivery charge." },
  confirmed: { status: "ready", label: "Mark as packed" },
  ready: { status: "out_for_delivery", label: "Send out for delivery", deliveryOnly: true },
};

export default function OrderDetail() {
  const { id } = useParams();
  const [state, setState] = useState({ status: "loading" });

  const load = useCallback(async () => {
    const [order, events, team] = await Promise.all([
      supabase.from("orders").select("*, items:order_items(*)").eq("id", id).maybeSingle(),
      supabase.from("order_events").select("*").eq("order_id", id).order("created_at"),
      supabase.from("staff_members").select("user_id, full_name"),
    ]);
    const failed = [order, events, team].find((result) => result.error);
    if (failed) {
      console.error(failed.error);
      setState({ status: "failed" });
      return;
    }
    if (!order.data) {
      setState({ status: "missing" });
      return;
    }
    // Today's prices, which is what the till will charge on handover
    const { data: products } = await supabase
      .from("products")
      .select("id, price")
      .in("id", order.data.items.map((item) => item.product_id));
    setState({
      status: "ready",
      order: order.data,
      events: events.data,
      names: Object.fromEntries(team.data.map((member) => [member.user_id, member.full_name])),
      prices: new Map((products ?? []).map((product) => [product.id, product.price == null ? null : Number(product.price)])),
    });
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  if (state.status === "loading") return <p className="staff-muted" aria-busy="true">Loading…</p>;
  if (state.status === "failed") return <LoadError onRetry={load} />;
  if (state.status === "missing") {
    return (
      <>
        <h1>Order not found</h1>
        <Link to="/staff/orders" className="staff-btn">
          Back to orders
        </Link>
      </>
    );
  }

  const { order, events, names, prices } = state;
  const isOpen = !["completed", "cancelled"].includes(order.status);
  const changed = () => {
    window.dispatchEvent(new Event("staff:changed"));
    load();
  };

  return (
    <>
      <p className="staff-back">
        <Link to="/staff/orders">← All orders</Link>
      </p>
      <div className="staff-head">
        <h1>
          {order.reference}
          <StatusBadge status={order.status} label={statusLabel(ORDER_STATUSES, order.status)} />
        </h1>
        <p className="staff-muted">Placed {formatDateTime(order.created_at)}</p>
      </div>

      <div className="detail">
        <div className="detail__main">
          <section className="panel">
            <h2>Items</h2>
            <OrderLines order={order} prices={prices} />
            {order.notes && (
              <>
                <h3>Customer's note</h3>
                <p className="detail__text">{order.notes}</p>
              </>
            )}
            {order.status === "cancelled" && <p className="staff-error">Cancelled: {order.cancel_reason}</p>}
            {order.sale_id && (
              <p>
                Paid and handed over. <Link to={`/staff/sales/${order.sale_id}`}>See the sale</Link>
              </p>
            )}
          </section>

          {isOpen && <Actions order={order} prices={prices} onChanged={changed} />}
        </div>

        <aside className="detail__side">
          <section className="panel">
            <h2>Customer</h2>
            <dl className="facts">
              <dt>Name</dt>
              <dd>
                {order.customer_id ? (
                  <Link to={`/staff/customers/${order.customer_id}`}>{order.full_name}</Link>
                ) : (
                  `${order.full_name} (account deleted)`
                )}
              </dd>
              <dt>Phone</dt>
              <dd>
                <a href={`tel:${order.phone.replace(/[^\d+]/g, "")}`}>{order.phone}</a>
                {" · "}
                <a href={`https://wa.me/${whatsappNumber(order.phone)}`} target="_blank" rel="noopener noreferrer">
                  WhatsApp
                </a>
              </dd>
              <dt>Getting it by</dt>
              <dd>{order.fulfilment === "delivery" ? "Delivery" : "Collecting in store"}</dd>
              {order.delivery_address && (
                <>
                  <dt>Deliver to</dt>
                  <dd className="detail__text">{order.delivery_address}</dd>
                </>
              )}
              <dt>Paying</dt>
              <dd>On {order.fulfilment === "delivery" ? "delivery" : "collection"}</dd>
            </dl>
          </section>

          <section className="panel">
            <h2>History</h2>
            <ol className="timeline">
              {events.map((event) => (
                <li key={event.id}>
                  <strong>{event.note ?? statusLabel(ORDER_STATUSES, event.status)}</strong>
                  <span>
                    {formatDateTime(event.created_at)}
                    {event.changed_by
                      ? ` by ${names[event.changed_by] ?? (event.changed_by === order.customer_id ? "the customer" : "a former staff member")}`
                      : ""}
                  </span>
                </li>
              ))}
            </ol>
          </section>
        </aside>
      </div>
    </>
  );
}

function OrderLines({ order, prices }) {
  const priceNow = (item) => prices.get(item.product_id);
  const anyChanged = order.status !== "completed" && order.items.some((item) => priceNow(item) !== Number(item.unit_price));

  return (
    <>
      <ul className="customer-rx order-items">
        {order.items.map((item) => (
          <li key={item.id}>
            <span>
              {item.quantity} × {item.product_name}
            </span>
            <span className="staff-muted">{formatPrice(item.unit_price)} each</span>
            <span>{formatPrice(Number(item.unit_price) * item.quantity)}</span>
          </li>
        ))}
      </ul>
      <p className="order-total">
        Total when ordered <strong>{formatPrice(order.subtotal)}</strong>
      </p>
      {anyChanged && (
        <p className="staff-note">
          Some prices have changed since the order was placed. The till charges today's price, so tell the customer
          before handing over.
        </p>
      )}
    </>
  );
}

const emptyPayment = { method: "cash", tendered: "", reference: "" };

function Actions({ order, prices, onChanged }) {
  const { can } = useStaff();
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const next = NEXT_STEP[order.status];
  const showNext = next && !(next.deliveryOnly && order.fulfilment !== "delivery");
  const canHandOver = ["ready", "out_for_delivery"].includes(order.status) && can("sales.create");

  if (!can("orders.manage")) return null;

  async function move(status, note = null) {
    setBusy(true);
    setProblem("");
    const { error } = await supabase.rpc("update_order_status", { order_id: order.id, status, note });
    setBusy(false);
    if (error) setProblem(error.code?.startsWith("PT") ? error.message : "That didn't save. Try again.");
    else {
      setCancelling(false);
      onChanged();
    }
  }

  return (
    <section className="panel">
      <h2>Next step</h2>
      {showNext && (
        <div className="staff-form__actions">
          <button type="button" className="staff-btn staff-btn--primary" disabled={busy} onClick={() => move(next.status)}>
            {next.label}
          </button>
          {next.hint && <span className="staff-muted">{next.hint}</span>}
        </div>
      )}

      {canHandOver && <HandOver order={order} prices={prices} onDone={onChanged} />}
      {["ready", "out_for_delivery"].includes(order.status) && !can("sales.create") && (
        <p className="staff-muted">Ask someone who can use the till to take payment and hand it over.</p>
      )}

      {cancelling ? (
        <form
          className="staff-form"
          onSubmit={(event) => {
            event.preventDefault();
            move("cancelled", reason);
          }}
        >
          <label className="staff-field">
            <span>Why is it cancelled?</span>
            <small>The customer sees this in their account.</small>
            <input value={reason} onChange={(event) => setReason(event.target.value)} maxLength={300} required minLength={3} />
          </label>
          <div className="staff-form__actions">
            <button type="submit" className="staff-btn staff-btn--danger" disabled={busy}>
              Cancel the order
            </button>
            <button type="button" className="staff-btn" onClick={() => setCancelling(false)}>
              Keep it
            </button>
          </div>
        </form>
      ) : (
        <button type="button" className="staff-btn staff-btn--danger-quiet" onClick={() => setCancelling(true)}>
          Cancel order
        </button>
      )}

      {problem && (
        <p role="alert" className="staff-error">
          {problem}
        </p>
      )}
    </section>
  );
}

function HandOver({ order, prices, onDone }) {
  const total = order.items.reduce((sum, item) => sum + (prices.get(item.product_id) ?? 0) * item.quantity, 0);
  const [payment, setPayment] = useState(emptyPayment);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [receipt, setReceipt] = useState(null);
  const key = useRef(crypto.randomUUID());
  const change = payment.method === "cash" ? changeDue(total, payment.tendered) : null;
  const cashShort = payment.method === "cash" && payment.tendered !== "" && change < 0;
  const setPay = (field) => (event) => setPayment((current) => ({ ...current, [field]: event.target.value }));

  async function handOver(event) {
    event.preventDefault();
    if (busy || cashShort) return;
    setBusy(true);
    setProblem("");
    const { data: saleId, error } = await supabase.rpc("complete_order", {
      order_id: order.id,
      payment_method: payment.method,
      amount_paid: payment.method === "cash" && payment.tendered !== "" ? Number(payment.tendered) : null,
      payment_reference: payment.method === "cash" ? null : payment.reference,
      client_key: key.current,
    });
    setBusy(false);
    if (error) {
      setProblem(error.code?.startsWith("PT") ? error.message : "It didn't go through. Check your connection and try again.");
      return;
    }
    try {
      setReceipt(await loadReceipt(saleId));
    } catch (failed) {
      console.error(failed);
      setReceipt({ failed: true, saleId });
    }
  }

  return (
    <form className="staff-form order-handover" onSubmit={handOver}>
      <h3>{order.fulfilment === "delivery" ? "Delivered and paid" : "Collected and paid"}</h3>
      <fieldset className="staff-choice staff-choice--inline">
        <legend>Paid by</legend>
        {Object.entries(PAYMENT_METHODS).map(([value, label]) => (
          <label key={value}>
            <input type="radio" name="order-method" value={value} checked={payment.method === value} onChange={setPay("method")} />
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
        <button type="submit" className="staff-btn staff-btn--primary" disabled={busy || cashShort}>
          {busy ? "Recording…" : `Take ${formatPrice(total)} and complete`}
        </button>
      </div>

      <Modal open={Boolean(receipt)} title="Order completed" onClose={onDone}>
        {receipt?.failed ? (
          <p>
            It went through, but the receipt didn't load. <Link to={`/staff/sales/${receipt.saleId}`}>Open the sale</Link> to print it.
          </p>
        ) : (
          receipt && (
            <Receipt sale={receipt.sale} items={receipt.sale.items} refunds={receipt.sale.refunds} cashier={receipt.cashier} footer={receipt.footer} />
          )
        )}
        <div className="staff-form__actions no-print">
          <button type="button" className="staff-btn" onClick={() => window.print()} disabled={receipt?.failed}>
            Print receipt
          </button>
          <button type="button" className="staff-btn staff-btn--primary" onClick={onDone} autoFocus>
            Done
          </button>
        </div>
      </Modal>
    </form>
  );
}
