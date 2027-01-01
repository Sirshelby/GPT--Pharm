import { useState } from "react";

import { supabase } from "../lib/supabase.js";
import { LAGOS_TODAY } from "./inventory.js";
import { pieceWord, stockText } from "./packs.js";

// Counting stock in: a delivery, or the first count of what's on the shelf.
// Pass `product` to fix the product, or `products` to choose from a list.
export default function ReceiveStockForm({ product, products = [], onDone }) {
  const [form, setForm] = useState({
    product_id: product?.id ?? "",
    batch_number: "",
    expiry_date: "",
    quantity: "",
    loose: "",
    unit_cost: "",
    reason: "received",
    note: "",
  });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  const chosen = product ?? products.find((p) => p.id === form.product_id);
  const perPack = chosen?.units_per_pack ?? 1;
  // Stock is kept in pieces; people count packs and whatever's loose
  const pieces = Number(form.quantity) * perPack + (perPack > 1 ? Number(form.loose) : 0);

  const set = (field) => (event) => setForm((current) => ({ ...current, [field]: event.target.value }));

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setProblem("");
    const { error } = await supabase.rpc("receive_stock", {
      product_id: form.product_id,
      batch_number: form.batch_number,
      expiry_date: form.expiry_date,
      quantity: pieces,
      unit_cost: form.unit_cost === "" ? null : Number(form.unit_cost),
      reason: form.reason,
      note: form.note,
    });
    setBusy(false);
    if (error) {
      // The database's own messages explain what to fix, e.g. an expired batch
      setProblem(error.code?.startsWith("PT") ? error.message : "That didn't save. Check your connection and try again.");
      return;
    }
    onDone(`${chosen.name}: ${stockText(pieces, chosen)} added to stock (batch ${form.batch_number.trim().toUpperCase()}).`);
  }

  // Can't receive a batch that expires today or earlier
  const tomorrow = new Date(Date.parse(LAGOS_TODAY()) + 86_400_000).toISOString().slice(0, 10);

  return (
    <form className="staff-form" onSubmit={save}>
      {!product && (
        <label className="staff-field">
          <span>Product</span>
          <select value={form.product_id} onChange={set("product_id")} required>
            <option value="">Choose a product</option>
            {products.map((option) => (
              <option key={option.id} value={option.id}>
                {option.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="staff-form__row">
        <label className="staff-field">
          <span>Batch number</span>
          <input value={form.batch_number} onChange={set("batch_number")} maxLength={60} required autoFocus={Boolean(product)} />
        </label>
        <label className="staff-field">
          <span>Expiry date</span>
          <input type="date" value={form.expiry_date} min={tomorrow} onChange={set("expiry_date")} required />
        </label>
      </div>
      <div className="staff-form__row">
        <label className="staff-field">
          <span>{perPack > 1 ? `Full packs of ${perPack}` : "Quantity (packs)"}</span>
          <input
            type="number"
            min={perPack > 1 ? 0 : 1}
            step="1"
            inputMode="numeric"
            value={form.quantity}
            onChange={set("quantity")}
            required={perPack === 1 || !form.loose}
          />
        </label>
        {perPack > 1 && (
          <label className="staff-field">
            <span>Loose {pieceWord(chosen)}</span>
            <small>From an opened pack</small>
            <input type="number" min="0" step="1" inputMode="numeric" value={form.loose} onChange={set("loose")} />
          </label>
        )}
        <label className="staff-field">
          <span>Cost per pack (₦)</span>
          <small>Optional</small>
          <input type="number" min="0" step="0.01" inputMode="decimal" value={form.unit_cost} onChange={set("unit_cost")} />
        </label>
      </div>
      <fieldset className="staff-choice">
        <legend>Where's it from?</legend>
        <label>
          <input type="radio" name="reason" value="received" checked={form.reason === "received"} onChange={set("reason")} />
          A delivery
        </label>
        <label>
          <input type="radio" name="reason" value="opening" checked={form.reason === "opening"} onChange={set("reason")} />
          Already on the shelf (opening count)
        </label>
      </fieldset>
      <label className="staff-field">
        <span>Note</span>
        <small>Optional, e.g. the supplier's invoice number</small>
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
