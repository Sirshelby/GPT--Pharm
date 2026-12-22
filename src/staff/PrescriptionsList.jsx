import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";

import { supabase } from "../lib/supabase.js";
import { Empty, FilterTabs, LoadError, Modal, StatusBadge } from "./bits.jsx";
import { REVIEW_STATES } from "./dispensing.js";
import { PRESCRIPTION_STATUSES, statusLabel, timeAgo } from "./format.js";
import { useStaff } from "./session.jsx";

const VIEWS = {
  active: { label: "To do", statuses: ["received", "reviewing", "ready", "out_for_delivery"] },
  received: { label: "New", statuses: ["received"] },
  check: { label: "Needs a pharmacist", statuses: ["received", "reviewing"], review: "pending" },
  completed: { label: "Completed", statuses: ["completed"] },
  cancelled: { label: "Cancelled", statuses: ["cancelled"] },
  all: { label: "All", statuses: null },
};

// Only the most recent ones; older requests can still be found by searching.
const PAGE_SIZE = 100;

export default function PrescriptionsList() {
  const { can } = useStaff();
  const [params, setParams] = useSearchParams();
  const [walkIn, setWalkIn] = useState(false);
  const view = VIEWS[params.get("view")] ? params.get("view") : "active";
  const [search, setSearch] = useState(params.get("q") ?? "");
  const [state, setState] = useState({ status: "loading", rows: [] });

  const load = useCallback(async () => {
    setState((current) => ({ ...current, status: "loading" }));
    let query = supabase
      .from("prescription_requests")
      .select("id, reference, kind, source, full_name, phone, fulfilment, status, review, created_at")
      .order("created_at", { ascending: false })
      .limit(PAGE_SIZE);

    const statuses = VIEWS[view].statuses;
    if (statuses) query = query.in("status", statuses);
    if (VIEWS[view].review) query = query.eq("review", VIEWS[view].review);

    // Commas and brackets have meaning in Supabase filters, so drop them
    const q = (params.get("q") ?? "").replace(/[,()%*]/g, " ").trim();
    if (q) query = query.or(`reference.ilike.%${q}%,full_name.ilike.%${q}%,phone.ilike.%${q}%`);

    const { data, error } = await query;
    if (error) {
      console.error(error);
      setState({ status: "failed", rows: [] });
    } else {
      setState({ status: "ready", rows: data });
    }
  }, [view, params]);

  useEffect(() => {
    load();
  }, [load]);

  function changeView(next) {
    const p = new URLSearchParams(params);
    p.set("view", next);
    setParams(p, { replace: true });
  }

  function submitSearch(event) {
    event.preventDefault();
    const p = new URLSearchParams(params);
    if (search.trim()) p.set("q", search.trim());
    else p.delete("q");
    setParams(p, { replace: true });
  }

  return (
    <>
      <div className="staff-head">
        <h1>Prescription requests</h1>
        <div className="staff-head__actions">
          {can("prescriptions.manage") && (
            <button type="button" className="staff-btn staff-btn--small staff-btn--primary" onClick={() => setWalkIn(true)}>
              Record a walk-in
            </button>
          )}
          <button type="button" className="staff-btn staff-btn--small" onClick={load}>
            Refresh
          </button>
        </div>
      </div>

      <div className="staff-toolbar">
        <FilterTabs
          label="Show"
          value={view}
          onChange={changeView}
          options={Object.entries(VIEWS).map(([value, v]) => ({ value, label: v.label }))}
        />
        <form className="staff-search" onSubmit={submitSearch} role="search">
          <label htmlFor="rx-search" className="visually-hidden">
            Search by reference, name or phone
          </label>
          <input
            id="rx-search"
            type="search"
            placeholder="Reference, name or phone"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <button type="submit" className="staff-btn staff-btn--small">
            Search
          </button>
        </form>
      </div>

      {state.status === "failed" && <LoadError onRetry={load} />}
      {state.status === "loading" && state.rows.length === 0 && <p className="staff-muted">Loading…</p>}
      {state.status === "ready" && state.rows.length === 0 && (
        <Empty>
          {params.get("q") ? "No requests match that search." : "Nothing here right now. New requests will show up on their own."}
        </Empty>
      )}

      {state.rows.length > 0 && (
        <div className="staff-table-wrap">
          <table className="staff-table staff-table--cards">
            <thead>
              <tr>
                <th scope="col">Reference</th>
                <th scope="col">Customer</th>
                <th scope="col">Type</th>
                <th scope="col">Getting it by</th>
                <th scope="col">Status</th>
                <th scope="col">Received</th>
              </tr>
            </thead>
            <tbody>
              {state.rows.map((row) => (
                <tr key={row.id} className={row.status === "received" ? "is-new" : undefined}>
                  <td data-label="Reference">
                    <Link to={`/staff/prescriptions/${row.id}`} className="staff-table__link">
                      {row.reference}
                    </Link>
                  </td>
                  <td data-label="Customer">
                    {row.full_name}
                    <span className="staff-table__sub">{row.phone}</span>
                  </td>
                  <td data-label="Type">
                    {row.source === "walk_in" ? "Walk-in" : row.kind === "new" ? "New prescription" : "Refill"}
                  </td>
                  <td data-label="Getting it by">{row.fulfilment === "delivery" ? "Delivery" : "Pickup"}</td>
                  <td data-label="Status">
                    <StatusBadge status={row.status} label={statusLabel(PRESCRIPTION_STATUSES, row.status)} />
                    {row.review !== "approved" && row.status !== "cancelled" && (
                      <span className="staff-table__sub">{REVIEW_STATES[row.review]}</span>
                    )}
                  </td>
                  <td data-label="Received" title={new Date(row.created_at).toLocaleString()}>{timeAgo(row.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={walkIn} title="Record a walk-in prescription" onClose={() => setWalkIn(false)}>
        <WalkInForm onCancel={() => setWalkIn(false)} />
      </Modal>
    </>
  );
}

const emptyPatient = { full_name: "", phone: "", email: "", patient_date_of_birth: "", notes: "" };

function WalkInForm({ onCancel }) {
  const navigate = useNavigate();
  const [form, setForm] = useState(emptyPatient);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const set = (field) => (event) => setForm((current) => ({ ...current, [field]: event.target.value }));

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setProblem("");
    const { data: id, error } = await supabase.rpc("record_walk_in_prescription", {
      full_name: form.full_name,
      phone: form.phone,
      email: form.email || null,
      patient_date_of_birth: form.patient_date_of_birth || null,
      notes: form.notes || null,
    });
    setBusy(false);
    if (error) {
      setProblem(error.code?.startsWith("PT") ? error.message : "Couldn't save it. Check your connection and try again.");
      return;
    }
    window.dispatchEvent(new Event("staff:changed"));
    navigate(`/staff/prescriptions/${id}`);
  }

  return (
    <form className="staff-form" onSubmit={save}>
      <p className="staff-muted">
        For a paper prescription brought to the counter. Keep the paper copy; a pharmacist checks it on the next screen.
      </p>
      <label className="staff-field">
        <span>Patient's name</span>
        <input value={form.full_name} onChange={set("full_name")} required maxLength={100} autoComplete="off" />
      </label>
      <div className="staff-form__row">
        <label className="staff-field">
          <span>Phone</span>
          <input type="tel" value={form.phone} onChange={set("phone")} required maxLength={20} autoComplete="off" />
        </label>
        <label className="staff-field">
          <span>Date of birth</span>
          <small>Optional</small>
          <input type="date" max={new Date().toISOString().slice(0, 10)} value={form.patient_date_of_birth} onChange={set("patient_date_of_birth")} />
        </label>
      </div>
      <label className="staff-field">
        <span>Email</span>
        <small>Optional</small>
        <input type="email" value={form.email} onChange={set("email")} maxLength={200} autoComplete="off" />
      </label>
      <label className="staff-field">
        <span>Notes</span>
        <small>Optional</small>
        <textarea rows={2} value={form.notes} onChange={set("notes")} maxLength={1000} />
      </label>
      {problem && (
        <p role="alert" className="staff-error">
          {problem}
        </p>
      )}
      <div className="staff-form__actions">
        <button type="submit" className="staff-btn staff-btn--primary" disabled={busy}>
          {busy ? "Saving…" : "Save and check it"}
        </button>
        <button type="button" className="staff-btn" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
      </div>
    </form>
  );
}
