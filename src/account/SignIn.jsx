import { useState } from "react";
import { Link } from "react-router";

import { FormAlert, TextField } from "../components/Fields.jsx";
import { checkCredentials, checkProfile, MIN_PASSWORD } from "../lib/account.js";
import { customerClient } from "../lib/supabase.js";

const MODES = [
  { value: "login", label: "Log in" },
  { value: "signup", label: "Create an account" },
];

// Supabase's own wording for the usual problems, in ours
function authProblem(error) {
  const message = error?.message ?? "";
  if (/invalid login credentials/i.test(message)) return "That email and password don't match. Check them and try again.";
  if (/email not confirmed/i.test(message)) return "Confirm your email first. We sent you a link when you signed up.";
  if (/already registered/i.test(message)) return "There's already an account with that email. Log in instead.";
  if (/rate limit|too many/i.test(message) || error?.status === 429) return "Too many tries. Wait a few minutes and try again.";
  if (/signups not allowed/i.test(message)) return "We're not taking new accounts just yet. Please check back soon.";
  if (/password/i.test(message)) return message;
  return "Something went wrong on our side. Please try again in a minute.";
}

export default function SignIn() {
  const [mode, setMode] = useState("login");
  const [values, setValues] = useState({ email: "", password: "", fullName: "", phone: "" });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [sent, setSent] = useState(null); // "confirm" | "reset"

  function update(event) {
    const { name, value } = event.target;
    setValues((current) => ({ ...current, [name]: value }));
    if (errors[name]) setErrors((current) => ({ ...current, [name]: undefined }));
  }

  function switchTo(next) {
    setMode(next);
    setErrors({});
    setProblem("");
  }

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const signingUp = mode === "signup";
    const credentials = checkCredentials(values, { newAccount: signingUp });
    const details = signingUp ? checkProfile({ ...values, dateOfBirth: "" }) : {};
    const problems = { ...credentials.errors, ...details.errors };
    if (Object.keys(problems).length) return setErrors(problems);

    setBusy(true);
    setProblem("");
    const { email, password } = credentials;
    const { error } = signingUp
      ? await customerClient.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: `${window.location.origin}/account`,
            data: { full_name: details.profile.full_name, phone: details.profile.phone },
          },
        })
      : await customerClient.auth.signInWithPassword({ email, password });
    setBusy(false);

    if (error) setProblem(authProblem(error));
    else if (signingUp) setSent("confirm");
  }

  async function sendReset() {
    const email = values.email.trim();
    if (!email) return setErrors({ email: "Enter your email address and we'll send a reset link." });
    setBusy(true);
    const { error } = await customerClient.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/account/reset`,
    });
    setBusy(false);
    if (error) setProblem(authProblem(error));
    else setSent("reset");
  }

  if (sent) {
    return (
      <div className="form-done account-card" role="status">
        <h2>Check your email</h2>
        <p>
          {sent === "confirm"
            ? "We've sent a link to "
            : "If there's an account for that address, we've sent a password reset link to "}
          <strong>{values.email.trim()}</strong>. It can take a minute or two, and might land in spam.
        </p>
        <button type="button" className="text-link account-link-button" onClick={() => setSent(null)}>
          Back to log in
        </button>
      </div>
    );
  }

  return (
    <div className="account-card">
      <div className="account-tabs" role="tablist" aria-label="Log in or sign up">
        {MODES.map((option) => (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={mode === option.value}
            className="account-tabs__tab"
            onClick={() => switchTo(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>

      <form className="form" onSubmit={submit} noValidate>
        {mode === "signup" && (
          <div className="form__row">
            <TextField
              id="account-name"
              name="fullName"
              label="Your name"
              autoComplete="name"
              maxLength={100}
              value={values.fullName}
              onChange={update}
              error={errors.fullName}
            />
            <TextField
              id="account-phone"
              name="phone"
              type="tel"
              label="Phone number"
              autoComplete="tel"
              maxLength={20}
              value={values.phone}
              onChange={update}
              error={errors.phone}
            />
          </div>
        )}
        <TextField
          id="account-email"
          name="email"
          type="email"
          label="Email address"
          autoComplete="email"
          inputMode="email"
          autoCapitalize="off"
          spellCheck={false}
          maxLength={255}
          value={values.email}
          onChange={update}
          error={errors.email}
        />
        <TextField
          id="account-password"
          name="password"
          type="password"
          label="Password"
          autoComplete={mode === "signup" ? "new-password" : "current-password"}
          hint={mode === "signup" ? `At least ${MIN_PASSWORD} characters.` : undefined}
          value={values.password}
          onChange={update}
          error={errors.password}
        />

        {problem && <FormAlert>{problem}</FormAlert>}

        <div className="account-actions">
          <button type="submit" className="btn btn--primary" disabled={busy}>
            {busy ? "One moment…" : mode === "signup" ? "Create account" : "Log in"}
          </button>
          {mode === "login" && (
            <button type="button" className="text-link account-link-button" onClick={sendReset} disabled={busy}>
              Forgotten your password?
            </button>
          )}
        </div>

        {mode === "signup" && (
          <p className="account-fineprint">
            Your account keeps your details and prescription requests in one place. You can delete it
            whenever you like. See our <Link to="/privacy" className="text-link">privacy policy</Link>.
          </p>
        )}
      </form>
    </div>
  );
}
