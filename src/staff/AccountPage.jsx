import { useCallback, useEffect, useState } from "react";

import { supabase } from "../lib/supabase.js";
import { ConfirmButton, LoadError } from "./bits.jsx";
import { roleLabel } from "./roles.js";
import { useStaff } from "./session.jsx";
import { useToast } from "./toast.jsx";

// Each person's own login settings: two-factor login with an authenticator
// app (Google Authenticator, Microsoft Authenticator, 1Password and so on).
export default function AccountPage() {
  const { session, member } = useStaff();
  const notify = useToast();
  const [factors, setFactors] = useState({ status: "loading", list: [] });
  const [setup, setSetup] = useState(null); // { id, qr, secret } while adding one

  const loadFactors = useCallback(async () => {
    const { data, error } = await supabase.auth.mfa.listFactors();
    setFactors(error ? { status: "failed", list: [] } : { status: "ready", list: data.totp });
  }, []);

  useEffect(() => {
    loadFactors();
  }, [loadFactors]);

  async function startSetup() {
    // Clear out any half-finished attempt first, or Supabase refuses a new one
    const { data: existing } = await supabase.auth.mfa.listFactors();
    for (const factor of existing?.all ?? []) {
      if (factor.status === "unverified") await supabase.auth.mfa.unenroll({ factorId: factor.id });
    }

    const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: "Authenticator app" });
    if (error) {
      notify("We couldn't start the setup. Try again in a minute.", { tone: "error" });
      return;
    }
    setSetup({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
  }

  async function removeFactor(factorId) {
    const { error } = await supabase.auth.mfa.unenroll({ factorId });
    if (error) {
      notify("We couldn't turn off two-factor login. Log out and back in, then try again.", { tone: "error" });
      return;
    }
    notify("Two-factor login is off.");
    loadFactors();
  }

  const enabled = factors.list.length > 0;

  return (
    <>
      <div className="staff-head">
        <h1>Login and security</h1>
      </div>

      <section className="panel">
        <h2>Your account</h2>
        <dl className="facts facts--inline">
          <dt>Name</dt>
          <dd>{member.full_name}</dd>
          <dt>Email</dt>
          <dd>{session.user.email}</dd>
          <dt>Role</dt>
          <dd>{roleLabel(member.role)}</dd>
        </dl>
      </section>

      <section className="panel">
        <h2>Two-factor login</h2>
        <p className="staff-muted">
          After your password, you'll also enter a code from an app on your phone. Someone who learns your password
          still can't get in. Recommended for everyone, and strongly for admins, managers and pharmacists.
        </p>

        {factors.status === "loading" && <p aria-busy="true">Checking…</p>}
        {factors.status === "failed" && <LoadError onRetry={loadFactors} />}

        {factors.status === "ready" && enabled && !setup && (
          <div className="staff-toolbar">
            <span className="status status--ready">On</span>
            <ConfirmButton confirmLabel="Yes, turn it off" onConfirm={() => removeFactor(factors.list[0].id)}>
              Turn off two-factor login
            </ConfirmButton>
          </div>
        )}

        {factors.status === "ready" && !enabled && !setup && (
          <button type="button" className="staff-btn staff-btn--primary" onClick={startSetup}>
            Set up two-factor login
          </button>
        )}

        {setup && (
          <FactorSetup
            setup={setup}
            onCancel={async () => {
              await supabase.auth.mfa.unenroll({ factorId: setup.id });
              setSetup(null);
            }}
            onDone={() => {
              setSetup(null);
              notify("Two-factor login is on. You'll be asked for a code next time you log in.");
              loadFactors();
            }}
          />
        )}
      </section>
    </>
  );
}

function FactorSetup({ setup, onCancel, onDone }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  async function confirm(event) {
    event.preventDefault();
    setBusy(true);
    setProblem("");
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: setup.id, code: code.replace(/\s/g, "") });
    setBusy(false);
    if (error) setProblem("That code didn't match. Check the app shows GPT Pharm and try the current code.");
    else onDone();
  }

  return (
    <form className="mfa-setup" onSubmit={confirm}>
      <ol>
        <li>Open your authenticator app and scan this code.</li>
        <li>Enter the 6-digit code the app shows.</li>
      </ol>
      <img src={setup.qr} alt="QR code to add GPT Pharm to your authenticator app" width="180" height="180" />
      <p className="staff-muted">
        Can't scan it? Type this key into the app instead: <code className="mfa-setup__secret">{setup.secret}</code>
      </p>
      <label className="staff-field">
        <span>Code from the app</span>
        <input
          value={code}
          onChange={(event) => setCode(event.target.value)}
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9 ]{6,7}"
          maxLength={7}
          required
        />
      </label>
      {problem && (
        <p role="alert" className="staff-error">
          {problem}
        </p>
      )}
      <div className="staff-toolbar">
        <button type="submit" className="staff-btn staff-btn--primary" disabled={busy}>
          {busy ? "Checking…" : "Turn on"}
        </button>
        <button type="button" className="staff-btn" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
      </div>
    </form>
  );
}
