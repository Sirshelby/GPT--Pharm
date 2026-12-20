import { useCallback, useEffect, useState } from "react";

import { supabase } from "../lib/supabase.js";
import { Empty, FilterTabs, LoadError, Modal } from "./bits.jsx";
import { useToast } from "./toast.jsx";

const BLANK = {
  name: "",
  contact_name: "",
  phone: "",
  email: "",
  address: "",
  pcn_licence: "",
  payment_terms: "",
  lead_time_days: "",
  notes: "",
  is_active: true,
};

export default function SuppliersPage() {
  const notify = useToast();
  const [state, setState] = useState({ status: "loading", suppliers: [] });
  const [view, setView] = useState("active");
  const [editing, setEditing] = useState(null); // BLANK for a new one, or a supplier

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("suppliers").select("*").order("name");
    if (error) {
      console.error(error);
      setState((current) => ({ ...current, status: "failed" }));
      return;
    }
    setState({ status: "ready", suppliers: data });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const shown = state.suppliers.filter((supplier) => supplier.is_active === (view === "active"));
  const switchedOff = state.suppliers.filter((supplier) => !supplier.is_active).length;

  return (
    <>
      <div className="staff-head">
        <h1>Suppliers</h1>
        <button type="button" className="staff-btn staff-btn--primary" onClick={() => setEditing(BLANK)}>
          Add a supplier
        </button>
      </div>

      {switchedOff > 0 && (
        <div className="staff-toolbar">
          <FilterTabs
            value={view}
            onChange={setView}
            label="Show"
            options={[
              { value: "active", label: "Current" },
              { value: "inactive", label: "Switched off", count: switchedOff },
            ]}
          />
        </div>
      )}

      {state.status === "loading" && <p className="staff-muted" aria-busy="true">Loading…</p>}
      {state.status === "failed" && <LoadError onRetry={load} />}
      {state.status === "ready" && shown.length === 0 && (
        <Empty>{view === "active" ? "No suppliers yet. Add the wholesalers you buy from." : "None switched off."}</Empty>
      )}

      {state.status === "ready" && shown.length > 0 && (
        <div className="staff-table-wrap">
          <table className="staff-table staff-table--cards">
            <thead>
              <tr>
                <th scope="col">Supplier</th>
                <th scope="col">Contact</th>
                <th scope="col">Terms</th>
                <th scope="col">Delivery</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((supplier) => (
                <tr key={supplier.id}>
                  <td>
                    <button type="button" className="staff-table__link link-button" onClick={() => setEditing(supplier)}>
                      {supplier.name}
                    </button>
                    {supplier.pcn_licence && <span className="staff-table__sub">Licence {supplier.pcn_licence}</span>}
                  </td>
                  <td data-label="Contact">
                    {supplier.contact_name ?? "—"}
                    {supplier.phone && (
                      <span className="staff-table__sub">
                        <a href={`tel:${supplier.phone.replace(/\s/g, "")}`}>{supplier.phone}</a>
                      </span>
                    )}
                  </td>
                  <td data-label="Terms">{supplier.payment_terms ?? "—"}</td>
                  <td data-label="Delivery">
                    {supplier.lead_time_days == null
                      ? "—"
                      : supplier.lead_time_days === 1
                        ? "1 day"
                        : `${supplier.lead_time_days} days`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={editing != null} title={editing?.id ? editing.name : "Add a supplier"} onClose={() => setEditing(null)}>
        {editing && (
          <SupplierForm
            supplier={editing}
            onDone={(message) => {
              setEditing(null);
              notify(message);
              load();
            }}
          />
        )}
      </Modal>
    </>
  );
}

function SupplierForm({ supplier, onDone }) {
  const [form, setForm] = useState(() => {
    const values = { ...BLANK };
    for (const key of Object.keys(BLANK)) values[key] = supplier[key] ?? BLANK[key];
    return values;
  });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  const set = (field) => (event) => {
    const value = event.target.type === "checkbox" ? event.target.checked : event.target.value;
    setForm((current) => ({ ...current, [field]: value }));
  };

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setProblem("");
    const values = { ...form, lead_time_days: form.lead_time_days === "" ? null : Number(form.lead_time_days) };
    for (const key of ["contact_name", "phone", "email", "address", "pcn_licence", "payment_terms", "notes"]) {
      values[key] = values[key].trim() || null;
    }
    values.name = values.name.trim();

    const { error } = supplier.id
      ? await supabase.from("suppliers").update(values).eq("id", supplier.id)
      : await supabase.from("suppliers").insert(values);
    setBusy(false);
    if (error) {
      console.error(error);
      setProblem(
        error.code === "23505"
          ? "There's already a supplier with that name."
          : error.code === "23514"
            ? "Check the email address."
            : "That didn't save. Check your connection and try again.",
      );
      return;
    }
    onDone(supplier.id ? `${values.name} updated.` : `${values.name} added.`);
  }

  return (
    <form className="staff-form" onSubmit={save}>
      <label className="staff-field">
        <span>Name</span>
        <input value={form.name} onChange={set("name")} minLength={2} maxLength={120} required autoFocus />
      </label>
      <div className="staff-form__row">
        <label className="staff-field">
          <span>Contact person</span>
          <input value={form.contact_name} onChange={set("contact_name")} maxLength={120} />
        </label>
        <label className="staff-field">
          <span>Phone</span>
          <input type="tel" value={form.phone} onChange={set("phone")} maxLength={40} />
        </label>
      </div>
      <div className="staff-form__row">
        <label className="staff-field">
          <span>Email</span>
          <input type="email" value={form.email} onChange={set("email")} />
        </label>
        <label className="staff-field">
          <span>PCN licence number</span>
          <input value={form.pcn_licence} onChange={set("pcn_licence")} maxLength={60} />
        </label>
      </div>
      <label className="staff-field">
        <span>Address</span>
        <input value={form.address} onChange={set("address")} maxLength={300} />
      </label>
      <div className="staff-form__row">
        <label className="staff-field">
          <span>Payment terms</span>
          <small>e.g. Cash on delivery, or 30 days</small>
          <input value={form.payment_terms} onChange={set("payment_terms")} maxLength={120} />
        </label>
        <label className="staff-field">
          <span>Usual delivery time (days)</span>
          <input type="number" min="0" max="365" step="1" inputMode="numeric" value={form.lead_time_days} onChange={set("lead_time_days")} />
        </label>
      </div>
      <label className="staff-field">
        <span>Notes</span>
        <textarea rows={3} value={form.notes} onChange={set("notes")} maxLength={1000} />
      </label>
      {supplier.id && (
        <label className="staff-check">
          <input type="checkbox" checked={form.is_active} onChange={set("is_active")} />
          Still buying from them
        </label>
      )}
      {problem && (
        <p role="alert" className="staff-error">
          {problem}
        </p>
      )}
      <div className="staff-form__actions">
        <button type="submit" className="staff-btn staff-btn--primary" disabled={busy}>
          {busy ? "Saving…" : supplier.id ? "Save changes" : "Add supplier"}
        </button>
      </div>
    </form>
  );
}
