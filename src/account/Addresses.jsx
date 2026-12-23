import { useCallback, useEffect, useState } from "react";

import { FormAlert, TextField } from "../components/Fields.jsx";
import { checkAddress } from "../lib/account.js";
import { customerClient, friendlyError } from "../lib/supabase.js";

const EMPTY = { label: "", address: "", landmark: "", phone: "", isDefault: false };

export default function Addresses() {
  const [addresses, setAddresses] = useState(null);
  const [editing, setEditing] = useState(null); // null, "new", or an address
  const [problem, setProblem] = useState("");

  const load = useCallback(async () => {
    const { data, error } = await customerClient
      .from("customer_addresses")
      .select("id, label, address, landmark, phone, is_default")
      .order("is_default", { ascending: false })
      .order("created_at");
    if (error) {
      console.error("Couldn't load addresses:", error);
      setProblem("We couldn't load your addresses just now.");
    }
    setAddresses(data ?? []);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function run(request) {
    setProblem("");
    const { error } = await request;
    if (error) {
      console.error("Couldn't change the address:", error);
      setProblem(friendlyError(error, "That didn't work. Please try again."));
    }
    load();
  }

  const remove = (address) => {
    if (!window.confirm(`Remove "${address.label}"?`)) return;
    run(customerClient.from("customer_addresses").delete().eq("id", address.id));
  };
  const makeDefault = (address) =>
    run(customerClient.from("customer_addresses").update({ is_default: true }).eq("id", address.id));
  const finishEditing = () => {
    setEditing(null);
    load();
  };

  if (!addresses) return <p aria-busy="true">Loading…</p>;

  return (
    <>
      {problem && <FormAlert>{problem}</FormAlert>}
      {addresses.length === 0 && !editing && <p className="account-muted">No saved addresses yet.</p>}

      <ul className="account-addresses">
        {addresses.map((address) =>
          editing?.id === address.id ? (
            <li key={address.id}>
              <AddressForm address={address} onDone={finishEditing} />
            </li>
          ) : (
            <li key={address.id} className="account-address">
              <p className="account-address__label">
                {address.label}
                {address.is_default && <span className="account-badge">Default</span>}
              </p>
              <p>{address.address}</p>
              {address.landmark && <p className="account-muted">Near {address.landmark}</p>}
              {address.phone && <p className="account-muted">{address.phone}</p>}
              <div className="account-address__actions">
                <button type="button" className="text-link account-link-button" onClick={() => setEditing(address)}>
                  Edit
                </button>
                {!address.is_default && (
                  <button type="button" className="text-link account-link-button" onClick={() => makeDefault(address)}>
                    Make default
                  </button>
                )}
                <button type="button" className="text-link account-link-button" onClick={() => remove(address)}>
                  Remove
                </button>
              </div>
            </li>
          )
        )}
      </ul>

      {editing === "new" ? (
        <AddressForm onDone={finishEditing} firstOne={addresses.length === 0} />
      ) : (
        addresses.length < 10 && !editing && (
          <button type="button" className="btn btn--quiet" onClick={() => setEditing("new")}>
            Add an address
          </button>
        )
      )}
    </>
  );
}

function AddressForm({ address, onDone, firstOne = false }) {
  const [values, setValues] = useState(
    address
      ? {
          label: address.label,
          address: address.address,
          landmark: address.landmark ?? "",
          phone: address.phone ?? "",
          isDefault: address.is_default,
        }
      : { ...EMPTY, isDefault: firstOne }
  );
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const prefix = address ? `address-${address.id}` : "address-new";

  function update(event) {
    const { name, value, type, checked } = event.target;
    setValues((current) => ({ ...current, [name]: type === "checkbox" ? checked : value }));
    if (errors[name]) setErrors((current) => ({ ...current, [name]: undefined }));
  }

  async function save(event) {
    event.preventDefault();
    const { address: row, errors: problems } = checkAddress(values);
    if (problems) return setErrors(problems);
    setBusy(true);
    const table = customerClient.from("customer_addresses");
    const { error } = address ? await table.update(row).eq("id", address.id) : await table.insert(row);
    setBusy(false);
    if (error) {
      console.error("Couldn't save the address:", error);
      setProblem(friendlyError(error, "We couldn't save that address. Please try again."));
    } else onDone();
  }

  return (
    <form className="form account-address-form" onSubmit={save} noValidate>
      <div className="form__row">
        <TextField
          id={`${prefix}-label`}
          name="label"
          label="Name"
          hint="e.g. Home, Work, Mum's"
          maxLength={40}
          value={values.label}
          onChange={update}
          error={errors.label}
        />
        <TextField
          id={`${prefix}-phone`}
          name="phone"
          type="tel"
          label="Phone for the rider"
          optional
          maxLength={20}
          value={values.phone}
          onChange={update}
          error={errors.phone}
        />
      </div>
      <TextField
        id={`${prefix}-address`}
        name="address"
        label="Address"
        autoComplete="street-address"
        maxLength={300}
        value={values.address}
        onChange={update}
        error={errors.address}
      />
      <TextField
        id={`${prefix}-landmark`}
        name="landmark"
        label="Nearest landmark"
        optional
        hint="Helps the rider find you."
        maxLength={200}
        value={values.landmark}
        onChange={update}
        error={errors.landmark}
      />
      <label className="check">
        <input type="checkbox" name="isDefault" checked={values.isDefault} onChange={update} />
        <span>Use this address unless I choose another</span>
      </label>
      {problem && <FormAlert>{problem}</FormAlert>}
      <div className="account-actions">
        <button type="submit" className="btn btn--primary" disabled={busy}>
          {busy ? "Saving…" : "Save address"}
        </button>
        <button type="button" className="btn btn--quiet" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  );
}
