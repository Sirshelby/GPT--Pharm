import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router";

import { formatPrice } from "../lib/catalogue.js";
import { supabase } from "../lib/supabase.js";
import { Empty, LoadError, Modal, StatusBadge } from "./bits.jsx";
import { formatDateTime } from "./format.js";
import Receipt, { loadReceipt } from "./Receipt.jsx";
import { useStaff } from "./session.jsx";
import { refundableQuantity, refundPreview, SALE_STATUSES } from "./till.js";
import { useToast } from "./toast.jsx";

export default function SaleDetail() {
  const { id } = useParams();
  const { can } = useStaff();
  const notify = useToast();
  const [state, setState] = useState({ status: "loading" });
  const [refunding, setRefunding] = useState(false);

  const load = useCallback(async () => {
    try {
      const receipt = await loadReceipt(id);
      setState(receipt ? { status: "ready", ...receipt } : { status: "missing" });
    } catch (failed) {
      console.error(failed);
      setState({ status: "failed" });
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  if (state.status === "loading") return <p className="staff-muted" aria-busy="true">Loading…</p>;
  if (state.status === "failed") return <LoadError onRetry={load} />;
  if (state.status === "missing") {
    return <Empty>That sale doesn't exist, or it was rung up by someone else.</Empty>;
  }

  const { sale, cashier, footer } = state;
  const canRefund = can("sales.refund") && sale.status !== "refunded";

  return (
    <>
      <p className="staff-back no-print">
        <Link to="/staff/sales">← Sales</Link>
      </p>
      <div className="staff-head no-print">
        <h1>
          {sale.reference}
          <StatusBadge status={`sale-${sale.status}`} label={SALE_STATUSES[sale.status]} />
        </h1>
        <div className="staff-toolbar">
          <button type="button" className="staff-btn" onClick={() => window.print()}>
            Print receipt
          </button>
          {canRefund && (
            <button type="button" className="staff-btn" onClick={() => setRefunding(true)}>
              Refund
            </button>
          )}
        </div>
      </div>

      <div className="sale-layout">
        <section className="panel">
          <Receipt sale={sale} items={sale.items} refunds={sale.refunds} cashier={cashier} footer={footer} />
        </section>

        <div className="no-print">
          {Number(sale.discount) > 0 && (
            <section className="panel">
              <h2>Discount</h2>
              <p>
                {formatPrice(sale.discount)} off: {sale.discount_reason}
              </p>
            </section>
          )}
          {sale.payment_reference && (
            <section className="panel">
              <h2>Payment reference</h2>
              <p>{sale.payment_reference}</p>
            </section>
          )}
          <section className="panel">
            <h2>Refunds</h2>
            {sale.refunds.length === 0 ? (
              <p className="staff-muted">None.</p>
            ) : (
              <ul className="refund-list">
                {sale.refunds.map((refund) => (
                  <li key={refund.id}>
                    <strong>
                      {refund.reference} · {formatPrice(refund.amount)}
                    </strong>
                    <span className="staff-muted">
                      {formatDateTime(refund.created_at)}
                      {refund.restocked ? ", put back on the shelf" : ""}
                    </span>
                    <span>{refund.reason}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      <Modal open={refunding} title={`Refund ${sale.reference}`} onClose={() => setRefunding(false)}>
        <RefundForm
          sale={sale}
          onDone={(message) => {
            setRefunding(false);
            notify(message);
            load();
          }}
        />
      </Modal>
    </>
  );
}

function RefundForm({ sale, onDone }) {
  const refundable = sale.items.filter((item) => refundableQuantity(item) > 0);
  const [quantities, setQuantities] = useState(() => Object.fromEntries(refundable.map((item) => [item.id, 0])));
  const [reason, setReason] = useState("");
  const [restock, setRestock] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  const chosen = refundable.filter((item) => quantities[item.id] > 0);
  const amount = refundPreview(sale, refundable, quantities);

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setProblem("");
    const { error } = await supabase.rpc("refund_sale", {
      sale_id: sale.id,
      items: chosen.map((item) => ({ sale_item_id: item.id, quantity: quantities[item.id] })),
      reason,
      restock,
    });
    setBusy(false);
    if (error) {
      setProblem(error.code?.startsWith("PT") ? error.message : "The refund didn't save. Check your connection and try again.");
      return;
    }
    onDone(`Refunded ${formatPrice(amount)} to the customer's ${sale.payment_method}.`);
  }

  return (
    <form className="staff-form" onSubmit={save}>
      <table className="staff-table refund-table">
        <thead>
          <tr>
            <th scope="col">Item</th>
            <th scope="col">Returning</th>
          </tr>
        </thead>
        <tbody>
          {refundable.map((item) => (
            <tr key={item.id}>
              <td>
                {item.product_name}
                {item.unit_label && ` (${item.unit_label})`}
                <span className="staff-table__sub">
                  {refundableQuantity(item)} of {item.quantity} can be refunded
                </span>
              </td>
              <td>
                <input
                  type="number"
                  min="0"
                  max={refundableQuantity(item)}
                  step="1"
                  inputMode="numeric"
                  value={quantities[item.id]}
                  onChange={(event) =>
                    setQuantities((current) => ({
                      ...current,
                      [item.id]: Math.min(Math.max(Math.floor(Number(event.target.value) || 0), 0), refundableQuantity(item)),
                    }))
                  }
                  aria-label={`How many ${item.product_name}${item.unit_label ? ` (${item.unit_label})` : ""} are coming back`}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <label className="staff-field">
        <span>Reason</span>
        <input value={reason} onChange={(event) => setReason(event.target.value)} minLength={3} maxLength={300} required />
      </label>

      <label className="staff-check">
        <input type="checkbox" checked={restock} onChange={(event) => setRestock(event.target.checked)} />
        Put it back on the shelf. Only for sealed packs that are fit to sell again.
      </label>

      {problem && (
        <p role="alert" className="staff-error">
          {problem}
        </p>
      )}

      <div className="staff-form__actions">
        <button type="submit" className="staff-btn staff-btn--primary" disabled={busy || chosen.length === 0}>
          {busy ? "Refunding…" : chosen.length === 0 ? "Choose what's coming back" : `Refund ${formatPrice(amount)}`}
        </button>
      </div>
    </form>
  );
}
