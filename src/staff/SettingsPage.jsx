import { useCallback, useEffect, useState } from "react";

import { supabase } from "../lib/supabase.js";
import { LoadError } from "./bits.jsx";
import { useToast } from "./toast.jsx";

// Business settings used by the till. The shop's name, address and phone
// on receipts come from src/content/site.js, like the rest of the website.
export default function SettingsPage() {
  const notify = useToast();
  const [form, setForm] = useState(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  const load = useCallback(async () => {
    setFailed(false);
    const { data, error } = await supabase.from("business_settings").select("vat_rate, receipt_footer").maybeSingle();
    if (error || !data) {
      console.error(error);
      setFailed(true);
      return;
    }
    setForm({ vat_rate: String(Number(data.vat_rate)), receipt_footer: data.receipt_footer ?? "" });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setProblem("");
    const { error } = await supabase
      .from("business_settings")
      .update({ vat_rate: Number(form.vat_rate || 0), receipt_footer: form.receipt_footer.trim() || null })
      .eq("id", true);
    setBusy(false);
    if (error) {
      console.error(error);
      setProblem("That didn't save. Check the VAT rate is between 0 and 50, then try again.");
      return;
    }
    notify("Settings saved.");
  }

  const set = (field) => (event) => setForm((current) => ({ ...current, [field]: event.target.value }));

  if (failed) return <LoadError onRetry={load} />;
  if (!form) return <p className="staff-muted" aria-busy="true">Loading…</p>;

  return (
    <>
      <div className="staff-head">
        <h1>Settings</h1>
      </div>

      <form className="panel staff-form settings-form" onSubmit={save}>
        <h2>Till and receipts</h2>
        <label className="staff-field">
          <span>VAT rate (%)</span>
          <small>
            Applies only to products marked “VAT applies”. Most medicines are VAT-exempt in Nigeria, so check the rate and
            which products it covers with your accountant. Prices on the shelf include VAT.
          </small>
          <input type="number" min="0" max="50" step="0.01" inputMode="decimal" value={form.vat_rate} onChange={set("vat_rate")} />
        </label>
        <label className="staff-field">
          <span>Receipt footer</span>
          <small>Printed at the bottom of every receipt, e.g. your returns policy</small>
          <textarea rows={3} maxLength={300} value={form.receipt_footer} onChange={set("receipt_footer")} />
        </label>
        {problem && (
          <p role="alert" className="staff-error">
            {problem}
          </p>
        )}
        <div className="staff-form__actions">
          <button type="submit" className="staff-btn staff-btn--primary" disabled={busy}>
            {busy ? "Saving…" : "Save"}
          </button>
        </div>
      </form>
    </>
  );
}
