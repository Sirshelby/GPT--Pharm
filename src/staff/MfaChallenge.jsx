import { useEffect, useState } from "react";

import { Logo } from "../components/Logo.jsx";
import { supabase } from "../lib/supabase.js";
import { useStaff } from "./session.jsx";

// Second step of logging in, for staff who've set up an authenticator app.
export default function MfaChallenge() {
  const { session, signOut } = useStaff();
  const [factorId, setFactorId] = useState(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  useEffect(() => {
    supabase.auth.mfa.listFactors().then(({ data, error }) => {
      if (error) setProblem("We couldn't start the check. Reload the page to try again.");
      else setFactorId(data.totp[0]?.id ?? null);
    });
  }, []);

  async function verify(event) {
    event.preventDefault();
    setBusy(true);
    setProblem("");
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: code.replace(/\s/g, "") });
    setBusy(false);
    // On success the session changes and the dashboard loads by itself.
    if (error) setProblem("That code didn't work. Codes change every 30 seconds, so try the current one.");
  }

  return (
    <main className="staff-auth">
      <div className="staff-auth__card">
        <Logo />
        <h1>Enter your code</h1>
        <p>Open your authenticator app and enter the 6-digit code for GPT Pharm, signed in as {session.user.email}.</p>
        <form onSubmit={verify} className="staff-form">
          <label className="staff-field">
            <span>Code</span>
            <input
              value={code}
              onChange={(event) => setCode(event.target.value)}
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9 ]{6,7}"
              maxLength={7}
              required
              autoFocus
            />
          </label>
          {problem && (
            <p role="alert" className="staff-error">
              {problem}
            </p>
          )}
          <button type="submit" className="staff-btn staff-btn--primary" disabled={busy || !factorId}>
            {busy ? "Checking…" : "Continue"}
          </button>
        </form>
        <button type="button" className="staff-link" onClick={signOut}>
          Log out
        </button>
      </div>
    </main>
  );
}
