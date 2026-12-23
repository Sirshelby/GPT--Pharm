import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router";

import { supabase } from "../lib/supabase.js";
import { useStaff } from "./session.jsx";
import { ConfirmButton, LoadError, StatusBadge } from "./bits.jsx";
import { phonePattern } from "./customers.js";
import { REVIEW_STATES } from "./dispensing.js";
import { formatDate, formatDateTime, PRESCRIPTION_STATUSES, statusLabel, whatsappNumber } from "./format.js";
import { useToast } from "./toast.jsx";

export default function CustomerDetail() {
  const { id } = useParams();
  const { can } = useStaff();
  const seesPrescriptions = can("prescriptions.view");
  const [state, setState] = useState({ status: "loading" });

  const load = useCallback(async () => {
    const [customer, addresses, notes, team, prescriptions] = await Promise.all([
      supabase.from("customers").select("*").eq("id", id).maybeSingle(),
      supabase.from("customer_addresses").select("*").eq("customer_id", id).order("is_default", { ascending: false }),
      supabase.from("customer_notes").select("*").eq("customer_id", id).order("created_at", { ascending: false }),
      supabase.from("staff_members").select("user_id, full_name"),
      seesPrescriptions
        ? supabase
            .from("prescription_requests")
            .select("id, reference, kind, status, review, created_at")
            .eq("customer_id", id)
            .order("created_at", { ascending: false })
        : { data: [] },
    ]);
    const failed = [customer, addresses, notes, team, prescriptions].find((result) => result.error);
    if (failed) {
      console.error(failed.error);
      setState({ status: "failed" });
      return;
    }
    if (!customer.data) {
      setState({ status: "missing" });
      return;
    }
    const names = Object.fromEntries(team.data.map((member) => [member.user_id, member.full_name]));
    setState({
      status: "ready",
      customer: customer.data,
      addresses: addresses.data,
      notes: notes.data,
      prescriptions: prescriptions.data,
      names,
    });
  }, [id, seesPrescriptions]);

  useEffect(() => {
    load();
  }, [load]);

  if (state.status === "loading") return <p className="staff-muted" aria-busy="true">Loading…</p>;
  if (state.status === "failed") return <LoadError onRetry={load} />;
  if (state.status === "missing") {
    return (
      <>
        <h1>Customer not found</h1>
        <p className="staff-muted">They may have deleted their account.</p>
        <Link to="/staff/customers" className="staff-btn">
          Back to customers
        </Link>
      </>
    );
  }

  const { customer, addresses, notes, prescriptions, names } = state;

  return (
    <>
      <p className="staff-back">
        <Link to="/staff/customers">← All customers</Link>
      </p>
      <div className="staff-head">
        <h1>{customer.full_name}</h1>
        <p className="staff-muted">Account since {formatDate(customer.created_at)}</p>
      </div>

      <div className="detail">
        <div className="detail__main">
          {seesPrescriptions && (
            <Prescriptions customer={customer} prescriptions={prescriptions} onChanged={load} />
          )}
          <Notes customerId={customer.id} notes={notes} names={names} onChanged={load} />
        </div>

        <aside className="detail__side">
          <section className="panel">
            <h2>Details</h2>
            <dl className="facts">
              <dt>Phone</dt>
              <dd>
                <a href={`tel:${customer.phone.replace(/[^\d+]/g, "")}`}>{customer.phone}</a>
                {" · "}
                <a href={`https://wa.me/${whatsappNumber(customer.phone)}`} target="_blank" rel="noopener noreferrer">
                  WhatsApp
                </a>
              </dd>
              <dt>Date of birth</dt>
              <dd>{customer.date_of_birth ? formatDate(customer.date_of_birth) : "Not given"}</dd>
              <dt>Offers by email</dt>
              <dd>
                {customer.marketing_consent
                  ? `Yes, since ${formatDate(customer.marketing_consent_at)}`
                  : "No. Don't send marketing."}
              </dd>
            </dl>
          </section>

          <section className="panel">
            <h2>Addresses</h2>
            {addresses.length === 0 ? (
              <p className="staff-muted">None saved.</p>
            ) : (
              <ul className="customer-addresses">
                {addresses.map((address) => (
                  <li key={address.id}>
                    <strong>
                      {address.label}
                      {address.is_default && " (default)"}
                    </strong>
                    <span className="detail__text">{address.address}</span>
                    {address.landmark && <span className="staff-muted">Near {address.landmark}</span>}
                    {address.phone && <span className="staff-muted">{address.phone}</span>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>
    </>
  );
}

function Prescriptions({ customer, prescriptions, onChanged }) {
  const { can } = useStaff();
  const notify = useToast();
  const [matches, setMatches] = useState([]);
  const canLink = can("prescriptions.manage");

  // Requests sent before they made an account, or while logged out, from the
  // same phone number. Staff confirm each one rather than linking them blindly.
  useEffect(() => {
    const pattern = phonePattern(customer.phone);
    if (!canLink || !pattern) return;
    supabase
      .from("prescription_requests")
      .select("id, reference, full_name, created_at")
      .is("customer_id", null)
      .ilike("phone", pattern)
      .order("created_at", { ascending: false })
      .limit(20)
      .then(({ data, error }) => {
        if (error) console.error(error);
        setMatches(data ?? []);
      });
  }, [customer.phone, canLink, prescriptions]);

  async function link(request) {
    const { error } = await supabase
      .from("prescription_requests")
      .update({ customer_id: customer.id })
      .eq("id", request.id);
    if (error) {
      console.error(error);
      notify("Couldn't link it. Try again.", { tone: "error" });
      return;
    }
    notify(`${request.reference} is now in ${customer.full_name.split(" ")[0]}'s account`);
    onChanged();
  }

  return (
    <section className="panel">
      <h2>Prescriptions</h2>
      {prescriptions.length === 0 ? (
        <p className="staff-muted">None linked to this account yet.</p>
      ) : (
        <ul className="customer-rx">
          {prescriptions.map((request) => (
            <li key={request.id}>
              <Link to={`/staff/prescriptions/${request.id}`}>{request.reference}</Link>
              <span className="staff-muted">
                {request.kind === "refill" ? "Refill" : "New"}, {formatDate(request.created_at)}
              </span>
              <span>
                <StatusBadge status={request.status} label={statusLabel(PRESCRIPTION_STATUSES, request.status)} />
                <StatusBadge status={`review-${request.review}`} label={REVIEW_STATES[request.review]} />
              </span>
            </li>
          ))}
        </ul>
      )}

      {matches.length > 0 && (
        <>
          <h3>Possibly theirs</h3>
          <p className="staff-muted">
            Sent from the same phone number but not linked to an account. Link one only if you're sure it's
            theirs, as they'll see it when they log in.
          </p>
          <ul className="customer-rx">
            {matches.map((request) => (
              <li key={request.id}>
                <Link to={`/staff/prescriptions/${request.id}`}>{request.reference}</Link>
                <span className="staff-muted">
                  {request.full_name}, {formatDate(request.created_at)}
                </span>
                <button type="button" className="staff-btn staff-btn--small" onClick={() => link(request)}>
                  Link to this account
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function Notes({ customerId, notes, names, onChanged }) {
  const { can } = useStaff();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  async function add(event) {
    event.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    setProblem("");
    const { error } = await supabase.from("customer_notes").insert({ customer_id: customerId, note: text.trim() });
    setBusy(false);
    if (error) {
      console.error(error);
      setProblem("Couldn't save the note. Try again.");
      return;
    }
    setText("");
    onChanged();
  }

  async function remove(note) {
    const { error } = await supabase.from("customer_notes").delete().eq("id", note.id);
    if (error) setProblem("Couldn't delete the note. Try again.");
    else onChanged();
  }

  return (
    <section className="panel">
      <h2>Notes for the team</h2>
      <p className="staff-muted">
        The customer doesn't see these here, but they can ask for a copy of everything we hold about them,
        so keep notes factual and polite.
      </p>

      {can("customers.manage") && (
        <form onSubmit={add} className="staff-form">
          <label className="staff-field">
            <span className="visually-hidden">New note</span>
            <textarea
              rows={3}
              maxLength={2000}
              value={text}
              onChange={(event) => setText(event.target.value)}
              placeholder="e.g. Prefers a call after 5pm. Allergic to penicillin, per the doctor's letter."
            />
          </label>
          <div className="staff-form__actions">
            <button type="submit" className="staff-btn staff-btn--primary" disabled={busy || !text.trim()}>
              {busy ? "Saving…" : "Add note"}
            </button>
            {problem && <span className="staff-error">{problem}</span>}
          </div>
        </form>
      )}

      {notes.length > 0 && (
        <ol className="timeline">
          {notes.map((note) => (
            <li key={note.id}>
              <strong className="detail__text">{note.note}</strong>
              <span>
                {formatDateTime(note.created_at)} by {names[note.created_by] ?? "a former staff member"}
              </span>
              {can("records.delete") && (
                <ConfirmButton confirmLabel="Yes, delete note" onConfirm={() => remove(note)}>
                  Delete
                </ConfirmButton>
              )}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
