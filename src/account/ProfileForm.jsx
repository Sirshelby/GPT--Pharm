import { useState } from "react";

import { FormAlert, TextField } from "../components/Fields.jsx";
import { checkProfile } from "../lib/account.js";
import { customerClient, friendlyError } from "../lib/supabase.js";

// Used both to finish setting up an account and to change details later
export default function ProfileForm({ userId, profile, onSaved, onCancel }) {
  const [values, setValues] = useState({
    fullName: profile?.full_name ?? "",
    phone: profile?.phone ?? "",
    dateOfBirth: profile?.date_of_birth ?? "",
    marketingConsent: profile?.marketing_consent ?? false,
  });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  function update(event) {
    const { name, value, type, checked } = event.target;
    setValues((current) => ({ ...current, [name]: type === "checkbox" ? checked : value }));
    if (errors[name]) setErrors((current) => ({ ...current, [name]: undefined }));
  }

  async function save(event) {
    event.preventDefault();
    const { profile: changes, errors: problems } = checkProfile(values);
    if (problems) return setErrors(problems);

    setBusy(true);
    setProblem("");
    const customers = () => customerClient.from("customers");
    let { error } = profile
      ? await customers().update(changes).eq("id", userId)
      : await customers().insert(changes);
    // The row was made while the page was loading, so save over it instead
    if (error?.code === "23505") ({ error } = await customers().update(changes).eq("id", userId));
    setBusy(false);
    if (error) {
      console.error("Couldn't save the profile:", error);
      setProblem(friendlyError(error, "We couldn't save your details just now. Please try again."));
    } else onSaved();
  }

  return (
    <form className="form" onSubmit={save} noValidate>
      <div className="form__row">
        <TextField
          id="profile-name"
          name="fullName"
          label="Your name"
          autoComplete="name"
          maxLength={100}
          value={values.fullName}
          onChange={update}
          error={errors.fullName}
        />
        <TextField
          id="profile-phone"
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
      <TextField
        id="profile-dob"
        name="dateOfBirth"
        type="date"
        label="Date of birth"
        optional
        hint="Helps our pharmacists check doses and match you to your prescriptions."
        value={values.dateOfBirth}
        onChange={update}
        error={errors.dateOfBirth}
      />
      <label className="check">
        <input type="checkbox" name="marketingConsent" checked={values.marketingConsent} onChange={update} />
        <span>Email me now and then about offers and health tips. You can turn this off at any time.</span>
      </label>

      {problem && <FormAlert>{problem}</FormAlert>}

      <div className="account-actions">
        <button type="submit" className="btn btn--primary" disabled={busy}>
          {busy ? "Saving…" : "Save details"}
        </button>
        {onCancel && (
          <button type="button" className="btn btn--quiet" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}
