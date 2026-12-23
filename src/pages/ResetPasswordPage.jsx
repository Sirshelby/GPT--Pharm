import { useState } from "react";
import { Link, useNavigate } from "react-router";

import { useCustomer } from "../account/useCustomer.js";
import PageHeader from "../components/PageHeader.jsx";
import { FormAlert, TextField } from "../components/Fields.jsx";
import { usePageTitle } from "../hooks/usePageTitle.js";
import { MIN_PASSWORD } from "../lib/account.js";
import { customerClient } from "../lib/supabase.js";
import "./AccountPage.css";

// Where the "reset your password" email lands. Supabase logs the customer in
// from the link, then they pick a new password here.
export default function ResetPasswordPage() {
  usePageTitle("Choose a new password | GPT Pharm & Meds", "Choose a new password for your account.");
  const { loading, session } = useCustomer();
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function save(event) {
    event.preventDefault();
    if (password.length < MIN_PASSWORD) return setError(`Use at least ${MIN_PASSWORD} characters.`);
    setBusy(true);
    const { error: failure } = await customerClient.auth.updateUser({ password });
    setBusy(false);
    if (failure) setError(failure.message || "We couldn't save that password. Try a different one.");
    else navigate("/account", { replace: true });
  }

  return (
    <>
      <PageHeader title="Choose a new password" />
      <section className="section" aria-label="New password">
        <div className="account container">
          <div className="account-card">
            {loading ? (
              <p aria-busy="true">Checking your link…</p>
            ) : !session ? (
              <>
                <h2 className="account-heading">This link has expired</h2>
                <p className="account-muted">Reset links only work once, for a limited time.</p>
                <Link to="/account" className="btn btn--primary">
                  Ask for a new one
                </Link>
              </>
            ) : (
              <form className="form" onSubmit={save} noValidate>
                <TextField
                  id="reset-password"
                  type="password"
                  label="New password"
                  autoComplete="new-password"
                  hint={`For ${session.user.email}. At least ${MIN_PASSWORD} characters.`}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
                {error && <FormAlert>{error}</FormAlert>}
                <div className="account-actions">
                  <button type="submit" className="btn btn--primary" disabled={busy}>
                    {busy ? "Saving…" : "Save password"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </section>
    </>
  );
}
