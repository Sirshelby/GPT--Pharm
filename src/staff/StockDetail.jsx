import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router";

import { formatPrice } from "../lib/catalogue.js";
import { supabase } from "../lib/supabase.js";
import { ConfirmButton, Empty, LoadError, Modal } from "./bits.jsx";
import { formatDate, formatDateTime } from "./format.js";
import { ADJUST_REASONS, CLASSIFICATIONS, expiryLabel, LAGOS_TODAY, MOVEMENT_LABELS, stockState } from "./inventory.js";
import { pieceWord, stockText } from "./packs.js";
import ReceiveStockForm from "./ReceiveStockForm.jsx";
import { useStaff } from "./session.jsx";
import { useToast } from "./toast.jsx";

const HISTORY_LIMIT = 100;

export default function StockDetail() {
  const { id } = useParams();
  const { can } = useStaff();
  const notify = useToast();
  const [state, setState] = useState({ status: "loading" });
  const [modal, setModal] = useState(null); // "receive" | { adjust: batch }

  const load = useCallback(async () => {
    const [product, stock, batches, movements, staff] = await Promise.all([
      supabase
        .from("products")
        .select("id, name, generic_name, strength, dosage_form, classification, reorder_level, storage_conditions, is_archived, units_per_pack, unit_name")
        .eq("id", id)
        .maybeSingle(),
      supabase.from("product_stock").select("*").eq("product_id", id).maybeSingle(),
      supabase.from("stock_batches").select("*").eq("product_id", id).order("expiry_date"),
      supabase
        .from("stock_movements")
        .select("id, batch_id, change, reason, note, created_by, created_at")
        .eq("product_id", id)
        .order("created_at", { ascending: false })
        .limit(HISTORY_LIMIT),
      supabase.from("staff_members").select("user_id, full_name"),
    ]);
    const failed = product.error ?? stock.error ?? batches.error ?? movements.error;
    if (failed) {
      console.error(failed);
      setState({ status: "failed" });
      return;
    }
    if (!product.data) {
      setState({ status: "missing" });
      return;
    }
    setState({
      status: "ready",
      product: product.data,
      stock: stock.data,
      batches: batches.data,
      movements: movements.data,
      names: new Map((staff.data ?? []).map((person) => [person.user_id, person.full_name])),
    });
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  function changed(message) {
    setModal(null);
    notify(message);
    load();
    window.dispatchEvent(new Event("staff:changed"));
  }

  async function setStatus(batch, status, message) {
    const { error } = await supabase.rpc("set_batch_status", { batch_id: batch.id, status });
    if (error) notify(error.code?.startsWith("PT") ? error.message : "That didn't save. Try again.", { tone: "error" });
    else changed(message);
  }

  if (state.status === "loading") return <p className="staff-muted" aria-busy="true">Loading…</p>;
  if (state.status === "failed") return <LoadError onRetry={load} />;
  if (state.status === "missing")
    return (
      <Empty>
        <p>That product doesn't exist.</p>
        <Link to="/staff/inventory" className="staff-btn">
          Back to stock
        </Link>
      </Empty>
    );

  const { product, stock, batches, movements, names } = state;
  const status = stockState(stock, product.reorder_level * product.units_per_pack);
  const today = LAGOS_TODAY();
  const batchNumber = (batchId) => batches.find((b) => b.id === batchId)?.batch_number;
  const canAdjust = can("inventory.adjust");

  return (
    <>
      <p className="staff-back">
        <Link to="/staff/inventory">← All stock</Link>
      </p>
      <div className="staff-head">
        <h1>
          {product.name}
          <span className={`stock-state stock-state--${status.key}`}>{status.label}</span>
        </h1>
        <div className="staff-toolbar">
          {can("products.manage") && (
            <Link to={`/staff/products/${product.id}`} className="staff-btn">
              Edit product
            </Link>
          )}
          {can("inventory.receive") && !product.is_archived && (
            <button type="button" className="staff-btn staff-btn--primary" onClick={() => setModal("receive")}>
              Receive stock
            </button>
          )}
        </div>
      </div>
      <p className="staff-intro staff-muted">
        {[product.generic_name, product.strength, product.dosage_form, CLASSIFICATIONS.find((c) => c.value === product.classification)?.label]
          .filter(Boolean)
          .join(" · ")}
        {product.storage_conditions && ` · Store: ${product.storage_conditions}`}
      </p>

      <ul className="stat-tiles">
        <li className="stat-tile">
          <span className="stat-tile__value">{stockText(stock?.available ?? 0, product)}</span>
          <span className="stat-tile__label">Available to sell</span>
        </li>
        <li className="stat-tile">
          <span className="stat-tile__value">{stockText(product.reorder_level * product.units_per_pack, product)}</span>
          <span className="stat-tile__label">Reorder level</span>
        </li>
        <li className="stat-tile stat-tile--expiring">
          <span className="stat-tile__value">{stockText(stock?.expiring_soon ?? 0, product)}</span>
          <span className="stat-tile__label">Expiring within 90 days</span>
        </li>
        <li className="stat-tile stat-tile--expired">
          <span className="stat-tile__value">{stockText((stock?.expired ?? 0) + (stock?.on_hold ?? 0), product)}</span>
          <span className="stat-tile__label">Expired or on hold</span>
        </li>
      </ul>

      <section className="panel">
        <h2>Batches</h2>
        <p className="staff-muted">Sales take from the batch that expires first. Expired, quarantined and recalled batches are never sold.</p>
        {batches.length === 0 ? (
          <Empty>No stock counted in yet. Use “Receive stock” to add the first batch.</Empty>
        ) : (
          <div className="staff-table-wrap">
            <table className="staff-table staff-table--cards">
              <thead>
                <tr>
                  <th scope="col">Batch</th>
                  <th scope="col">Expiry</th>
                  <th scope="col">Quantity</th>
                  <th scope="col">Cost per pack</th>
                  <th scope="col">Status</th>
                  {canAdjust && <th scope="col"><span className="visually-hidden">Actions</span></th>}
                </tr>
              </thead>
              <tbody>
                {batches.map((batch) => {
                  const warning = batch.quantity > 0 && expiryLabel(batch.expiry_date, today);
                  const expired = batch.expiry_date <= today;
                  return (
                    <tr key={batch.id} className={batch.quantity === 0 ? "is-muted" : undefined}>
                      <td>
                        <strong className="batch-number">{batch.batch_number}</strong>
                        <span className="staff-table__sub">Received {formatDate(batch.received_at)}</span>
                      </td>
                      <td data-label="Expiry">
                        {formatDate(batch.expiry_date)}
                        {warning && <span className={`staff-table__sub ${expired ? "stock-danger" : "stock-warning"}`}>{warning}</span>}
                      </td>
                      <td data-label="Quantity">{stockText(batch.quantity, product)}</td>
                      <td data-label="Cost per pack">{formatPrice(batch.unit_cost) ?? "—"}</td>
                      <td data-label="Status">
                        <span className={`batch-status batch-status--${batch.status}`}>{batch.status}</span>
                      </td>
                      {canAdjust && (
                        <td className="staff-table__actions">
                          <BatchActions batch={batch} onAdjust={() => setModal({ adjust: batch })} onStatus={setStatus} />
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="panel">
        <h2>History</h2>
        {movements.length === 0 ? (
          <p className="staff-muted">Nothing yet.</p>
        ) : (
          <ol className="activity activity--flat">
            {movements.map((movement) => (
              <li key={movement.id} className="activity__entry">
                <div className="activity__line">
                  <strong>
                    <span className={movement.change > 0 ? "stock-in" : "stock-out"}>
                      {movement.change > 0 && "+"}
                      {stockText(movement.change, product)}
                    </span>{" "}
                    {MOVEMENT_LABELS[movement.reason]} · batch {batchNumber(movement.batch_id)}
                  </strong>
                  <span className="staff-muted">
                    {movement.created_by ? names.get(movement.created_by) ?? "A former staff member" : "The system"} ·{" "}
                    {formatDateTime(movement.created_at)}
                  </span>
                </div>
                {movement.note && <p className="staff-muted">{movement.note}</p>}
              </li>
            ))}
          </ol>
        )}
        {movements.length === HISTORY_LIMIT && <p className="staff-muted">Showing the latest {HISTORY_LIMIT}.</p>}
      </section>

      <Modal open={modal === "receive"} title={`Receive ${product.name}`} onClose={() => setModal(null)}>
        <ReceiveStockForm product={product} onDone={changed} />
      </Modal>
      <Modal open={Boolean(modal?.adjust)} title={`Adjust batch ${modal?.adjust?.batch_number ?? ""}`} onClose={() => setModal(null)}>
        {modal?.adjust && <AdjustForm product={product} batch={modal.adjust} onDone={changed} />}
      </Modal>
    </>
  );
}

function BatchActions({ batch, onAdjust, onStatus }) {
  if (batch.status === "recalled") return <span className="staff-muted">Recalled</span>;
  return (
    <span className="batch-actions">
      <button type="button" className="staff-btn staff-btn--small" onClick={onAdjust}>
        Adjust
      </button>
      {batch.status === "active" ? (
        <button
          type="button"
          className="staff-btn staff-btn--small"
          onClick={() => onStatus(batch, "quarantined", `Batch ${batch.batch_number} is on hold and won't be sold.`)}
        >
          Put on hold
        </button>
      ) : (
        <button
          type="button"
          className="staff-btn staff-btn--small"
          onClick={() => onStatus(batch, "active", `Batch ${batch.batch_number} can be sold again.`)}
        >
          Release
        </button>
      )}
      <ConfirmButton
        confirmLabel="Yes, recall it"
        busyLabel="Recalling…"
        onConfirm={() => onStatus(batch, "recalled", `Batch ${batch.batch_number} is recalled.`)}
      >
        Recall
      </ConfirmButton>
    </span>
  );
}

function AdjustForm({ product, batch, onDone }) {
  const [reason, setReason] = useState("adjusted");
  const [direction, setDirection] = useState("out");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  const chosen = ADJUST_REASONS.find((r) => r.value === reason);
  const sign = chosen.direction === "either" ? (direction === "in" ? 1 : -1) : chosen.direction === "in" ? 1 : -1;

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setProblem("");
    const change = sign * Number(amount);
    const { error } = await supabase.rpc("adjust_stock", { batch_id: batch.id, change, reason, note });
    setBusy(false);
    if (error) {
      setProblem(error.code?.startsWith("PT") ? error.message : "That didn't save. Check your connection and try again.");
      return;
    }
    onDone(`Batch ${batch.batch_number}: ${change > 0 ? "+" : ""}${stockText(change, product)} (${chosen.label.toLowerCase()}).`);
  }

  return (
    <form className="staff-form" onSubmit={save}>
      <p className="staff-muted">
        {stockText(batch.quantity, product)} in this batch now. Every adjustment is recorded with your name.
      </p>
      <label className="staff-field">
        <span>Reason</span>
        <select value={reason} onChange={(event) => setReason(event.target.value)}>
          {ADJUST_REASONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      {chosen.direction === "either" && (
        <fieldset className="staff-choice">
          <legend>The count was</legend>
          <label>
            <input type="radio" name="direction" checked={direction === "out"} onChange={() => setDirection("out")} />
            Too high (take some away)
          </label>
          <label>
            <input type="radio" name="direction" checked={direction === "in"} onChange={() => setDirection("in")} />
            Too low (add some)
          </label>
        </fieldset>
      )}
      <label className="staff-field">
        <span>How many {product.units_per_pack > 1 ? pieceWord(product) : "units"}</span>
        {product.units_per_pack > 1 && <small>A full pack is {product.units_per_pack}</small>}
        <input
          type="number"
          min="1"
          step="1"
          max={sign < 0 ? batch.quantity : undefined}
          inputMode="numeric"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          required
        />
      </label>
      <label className="staff-field">
        <span>Note</span>
        <small>{chosen.note === "required" ? "Required: say what you found" : "Optional"}</small>
        <input value={note} onChange={(event) => setNote(event.target.value)} maxLength={500} required={chosen.note === "required"} />
      </label>
      {problem && (
        <p role="alert" className="staff-error">
          {problem}
        </p>
      )}
      <div className="staff-form__actions">
        <button type="submit" className="staff-btn staff-btn--primary" disabled={busy}>
          {busy ? "Saving…" : "Save adjustment"}
        </button>
      </div>
    </form>
  );
}
