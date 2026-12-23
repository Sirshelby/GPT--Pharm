import { useEffect, useState } from "react";
import { Link } from "react-router";

import { refillsLeft, statusLabel } from "../lib/account.js";
import { customerClient } from "../lib/supabase.js";

const dateFormat = new Intl.DateTimeFormat("en-NG", { day: "numeric", month: "short", year: "numeric" });

export default function MyPrescriptions() {
  const [requests, setRequests] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    customerClient.rpc("my_prescriptions").then(({ data, error }) => {
      if (error) {
        console.error("Couldn't load prescriptions:", error);
        setFailed(true);
      }
      setRequests(data ?? []);
    });
  }, []);

  if (!requests) return <p aria-busy="true">Loading…</p>;
  if (failed) return <p className="account-muted">We couldn't load your prescriptions just now. Try again in a minute.</p>;
  if (requests.length === 0) {
    return (
      <p className="account-muted">
        Nothing yet. Prescriptions you <Link to="/prescriptions" className="text-link">send us</Link> while logged in
        will show up here, so you can see where they're up to.
      </p>
    );
  }

  return (
    <ul className="account-rx">
      {requests.map((request) => {
        const refills = refillsLeft(request);
        return (
          <li key={request.id} className="account-rx__item">
            <div>
              <p className="account-rx__ref">{request.reference}</p>
              <p className="account-muted">
                {request.kind === "refill" ? "Refill" : "New prescription"}, sent {dateFormat.format(new Date(request.created_at))}
              </p>
            </div>
            <div className="account-rx__state">
              <span className={`account-status account-status--${request.review === "rejected" ? "rejected" : request.status}`}>
                {statusLabel(request)}
              </span>
              {refills !== null && (
                <p className="account-muted">{refills === 1 ? "1 fill left" : `${refills} fills left`}</p>
              )}
            </div>
            {request.rejection_reason && <p className="account-rx__note">{request.rejection_reason}</p>}
          </li>
        );
      })}
    </ul>
  );
}
