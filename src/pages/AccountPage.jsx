import { useState } from "react";
import { Navigate, useSearchParams } from "react-router";

import Addresses from "../account/Addresses.jsx";
import MyOrders from "../account/MyOrders.jsx";
import MyPrescriptions from "../account/MyPrescriptions.jsx";
import ProfileForm from "../account/ProfileForm.jsx";
import SignIn from "../account/SignIn.jsx";
import { useCustomer } from "../account/useCustomer.js";
import PageHeader from "../components/PageHeader.jsx";
import { FormAlert } from "../components/Fields.jsx";
import { business } from "../content/site.js";
import { usePageTitle } from "../hooks/usePageTitle.js";
import { customerClient, friendlyError } from "../lib/supabase.js";
import "./AccountPage.css";

const birthday = new Intl.DateTimeFormat("en-NG", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

export default function AccountPage() {
  usePageTitle(
    "Your account | GPT Pharm & Meds, Abuja",
    `Log in to ${business.name} to keep your details, delivery addresses and prescription requests in one place.`
  );
  const customer = useCustomer();
  const { loading, session, profile } = customer;
  // Sent here from the basket to log in; go back once they're set up
  const [params] = useSearchParams();
  const next = params.get("next");
  if (profile && next?.startsWith("/") && !next.startsWith("//")) return <Navigate to={next} replace />;

  let title = "Your account";
  if (!loading && !session) title = "Log in or sign up";
  else if (profile) title = `Hello, ${profile.full_name.split(" ")[0]}`;

  return (
    <>
      <PageHeader title={title}>
        {!loading && !session && (
          <p>Keep your details and delivery addresses saved, and see where your prescriptions are up to.</p>
        )}
      </PageHeader>
      <section className="section" aria-label="Account">
        <div className="account container">
          {loading ? (
            <p aria-busy="true">Loading…</p>
          ) : !session ? (
            <SignIn />
          ) : !profile ? (
            <div className="account-card">
              <h2 className="account-heading">A few details first</h2>
              <p className="account-muted">So our pharmacists know who you are and can reach you.</p>
              <ProfileForm userId={session.user.id} onSaved={customer.reload} />
              <p className="account-muted account-switch">
                Logged in as {session.user.email}.{" "}
                <button type="button" className="text-link" onClick={customer.signOut}>
                  Not you? Log out
                </button>
              </p>
            </div>
          ) : (
            <AccountHome customer={customer} />
          )}
        </div>
      </section>
    </>
  );
}

function AccountHome({ customer }) {
  const { session, profile } = customer;
  const [editing, setEditing] = useState(false);

  return (
    <div className="account-grid">
      <MyOrders />

      <section className="account-card account-grid__wide" aria-labelledby="account-rx">
        <h2 id="account-rx" className="account-heading">Your prescriptions</h2>
        <MyPrescriptions />
      </section>

      <section className="account-card" aria-labelledby="account-details">
        <h2 id="account-details" className="account-heading">Your details</h2>
        {editing ? (
          <ProfileForm
            userId={session.user.id}
            profile={profile}
            onSaved={() => {
              setEditing(false);
              customer.reload();
            }}
            onCancel={() => setEditing(false)}
          />
        ) : (
          <>
            <dl className="account-details">
              <dt>Name</dt>
              <dd>{profile.full_name}</dd>
              <dt>Email</dt>
              <dd>{session.user.email}</dd>
              <dt>Phone</dt>
              <dd>{profile.phone}</dd>
              <dt>Date of birth</dt>
              <dd>{profile.date_of_birth ? birthday.format(new Date(profile.date_of_birth)) : "Not given"}</dd>
              <dt>Offers by email</dt>
              <dd>{profile.marketing_consent ? "Yes" : "No"}</dd>
            </dl>
            <button type="button" className="btn btn--quiet" onClick={() => setEditing(true)}>
              Change details
            </button>
          </>
        )}
      </section>

      <section className="account-card" aria-labelledby="account-addresses">
        <h2 id="account-addresses" className="account-heading">Delivery addresses</h2>
        <Addresses />
      </section>

      <section className="account-card account-grid__wide account-leave" aria-label="Log out or delete your account">
        <button type="button" className="btn btn--quiet" onClick={customer.signOut}>
          Log out
        </button>
        <DeleteAccount />
      </section>
    </div>
  );
}

function DeleteAccount() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  async function confirmDelete() {
    setBusy(true);
    const { error } = await customerClient.rpc("delete_my_account");
    if (error) {
      console.error("Couldn't delete the account:", error);
      setProblem(friendlyError(error, "We couldn't delete your account just now. Please try again, or contact us."));
      setBusy(false);
      return;
    }
    // The login no longer exists, so clear it from this browser too
    await customerClient.auth.signOut({ scope: "local" });
  }

  if (!open) {
    return (
      <button type="button" className="text-link account-link-button" onClick={() => setOpen(true)}>
        Delete my account
      </button>
    );
  }

  return (
    <div className="account-delete" role="group" aria-labelledby="account-delete-title">
      <h3 id="account-delete-title">Delete your account?</h3>
      <p>
        This removes your login, details and saved addresses straight away. By law we keep records of
        prescriptions we've handled, but they'll no longer be linked to an account.
      </p>
      {problem && <FormAlert>{problem}</FormAlert>}
      <div className="account-actions">
        <button type="button" className="btn btn--danger" onClick={confirmDelete} disabled={busy}>
          {busy ? "Deleting…" : "Yes, delete it"}
        </button>
        <button type="button" className="btn btn--quiet" onClick={() => setOpen(false)}>
          Keep my account
        </button>
      </div>
    </div>
  );
}
