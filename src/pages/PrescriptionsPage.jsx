import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";

import Icon from "../components/Icon.jsx";
import PageHeader from "../components/PageHeader.jsx";
import { ChoiceCards, FormAlert, Honeypot, TextArea, TextField } from "../components/Fields.jsx";
import { business, deliveryAreas } from "../content/site.js";
import { acceptingPrescriptions, formattedOpeningDate, whatsappHref } from "../lib/business.js";
import { notifyLink } from "../lib/links.js";
import { checkFile, checkRequest, submitRequest, uploadPrescription } from "../lib/prescriptions.js";
import { usePageTitle } from "../hooks/usePageTitle.js";
import "./PrescriptionsPage.css";

export default function PrescriptionsPage() {
  usePageTitle(
    "Send a prescription | GPT Pharm & Meds, Abuja",
    "Upload your prescription or ask for a refill. A pharmacist checks it and calls you before anything is prepared."
  );

  return (
    <>
      <PageHeader title="Send us your prescription">
        <p>
          Upload a photo of your prescription, or ask for a refill of something you take regularly.
          A pharmacist checks every request and calls you to confirm what we have and what it costs
          before anything is prepared.
        </p>
      </PageHeader>

      <section className="section" aria-label="Prescription request">
        <div className="rx-page container">
          {acceptingPrescriptions() ? <RequestForm /> : <NotYetOpen />}
          <WhatHappensNext />
        </div>
      </section>
    </>
  );
}

function NotYetOpen() {
  const date = formattedOpeningDate();

  return (
    <div className="rx-closed">
      <h2>We'll start taking requests on opening day</h2>
      <p>
        {date ? `We open on ${date}.` : "We'll announce our opening date soon."} Until then we can't
        fill prescriptions, so please keep using your current pharmacy for anything you need now.
      </p>
      <Link to={notifyLink} className="btn btn--primary">
        Tell me when you open
      </Link>
    </div>
  );
}

const KIND_OPTIONS = [
  { value: "new", label: "A new prescription", description: "Upload a photo or PDF from your doctor." },
  { value: "refill", label: "A refill", description: "More of a medicine you already take." },
];

const FULFILMENT_OPTIONS = [
  { value: "pickup", label: "I'll collect it", description: "We'll call when it's ready." },
  { value: "delivery", label: "Deliver it to me", description: `Anywhere we cover in ${business.city}.` },
];

const EMPTY = {
  kind: "new",
  file: null,
  medicines: "",
  fullName: "",
  phone: "",
  email: "",
  fulfilment: "pickup",
  address: "",
  notes: "",
  consent: false,
  website: "",
};

function RequestForm() {
  const [values, setValues] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [status, setStatus] = useState("idle"); // idle | uploading | sending | sent
  const [failure, setFailure] = useState("");
  const [reference, setReference] = useState("");
  const refs = {
    file: useRef(null),
    medicines: useRef(null),
    fullName: useRef(null),
    phone: useRef(null),
    email: useRef(null),
    address: useRef(null),
    notes: useRef(null),
    consent: useRef(null),
  };

  const set = (name, value) => {
    setValues((current) => ({ ...current, [name]: value }));
    if (errors[name]) setErrors((current) => ({ ...current, [name]: undefined }));
  };
  const update = (event) => set(event.target.name, event.target.value);

  async function handleSubmit(event) {
    event.preventDefault();
    if (status === "uploading" || status === "sending") return;

    if (values.website) {
      setReference("RX-000000");
      setStatus("sent");
      return;
    }

    const { request, errors: problems } = checkRequest(values);
    if (problems) {
      setErrors(problems);
      // Focus the first problem in the order the fields appear on the page
      const first = Object.keys(refs).find((name) => problems[name]);
      refs[first]?.current?.focus();
      return;
    }

    setErrors({});
    setFailure("");

    try {
      if (values.kind === "new") {
        setStatus("uploading");
        request.file_path = await uploadPrescription(values.file);
      }
      setStatus("sending");
      setReference(await submitRequest(request));
      setStatus("sent");
      window.scrollTo({ top: 0 });
    } catch (error) {
      console.error("Couldn't send prescription request:", error);
      const { friendlyError } = await import("../lib/supabase.js");
      setFailure(
        friendlyError(error, "We couldn't send your request just now. Please try again, or call us instead.")
      );
      setStatus("idle");
    }
  }

  if (status === "sent") {
    return <RequestSent reference={reference} phone={values.phone.trim()} fulfilment={values.fulfilment} />;
  }

  const busy = status === "uploading" || status === "sending";

  return (
    <form className="form rx-form" onSubmit={handleSubmit} noValidate>
      <ChoiceCards
        name="kind"
        legend="What do you need?"
        value={values.kind}
        onChange={(value) => set("kind", value)}
        options={KIND_OPTIONS}
      />

      {values.kind === "new" ? (
        <FileField
          inputRef={refs.file}
          file={values.file}
          error={errors.file}
          onChange={(file) => set("file", file)}
        />
      ) : (
        <TextArea
          ref={refs.medicines}
          id="rx-medicines"
          name="medicines"
          label="Which medicines do you need?"
          hint="Name, strength and how many if you know them, e.g. Amlodipine 5mg, 30 tablets."
          rows={4}
          maxLength={1000}
          value={values.medicines}
          onChange={update}
          error={errors.medicines}
        />
      )}

      <div className="form__section">
        <h2 className="form__section-title">Your details</h2>
        <div className="form__row">
          <TextField
            ref={refs.fullName}
            id="rx-name"
            name="fullName"
            label="Full name"
            hint="As it appears on the prescription."
            autoComplete="name"
            maxLength={100}
            value={values.fullName}
            onChange={update}
            error={errors.fullName}
          />
          <TextField
            ref={refs.phone}
            id="rx-phone"
            name="phone"
            type="tel"
            label="Phone number"
            hint="A pharmacist will call you on this number."
            autoComplete="tel"
            maxLength={20}
            value={values.phone}
            onChange={update}
            error={errors.phone}
          />
        </div>
        <TextField
          ref={refs.email}
          id="rx-email"
          name="email"
          type="email"
          label="Email address"
          optional
          autoComplete="email"
          inputMode="email"
          autoCapitalize="off"
          spellCheck={false}
          maxLength={255}
          value={values.email}
          onChange={update}
          error={errors.email}
        />
      </div>

      <div className="form__section">
        <ChoiceCards
          name="fulfilment"
          legend="How would you like to get it?"
          value={values.fulfilment}
          onChange={(value) => set("fulfilment", value)}
          options={FULFILMENT_OPTIONS}
        />
        {values.fulfilment === "delivery" && (
          <TextArea
            ref={refs.address}
            id="rx-address"
            name="address"
            label="Delivery address"
            hint={`We deliver across ${business.city}, including ${deliveryAreas.join(", ")}. We'll confirm the fee when we call.`}
            autoComplete="street-address"
            rows={3}
            maxLength={300}
            value={values.address}
            onChange={update}
            error={errors.address}
          />
        )}
        <TextArea
          ref={refs.notes}
          id="rx-notes"
          name="notes"
          label="Anything we should know?"
          optional
          hint="Allergies, other medicines you take, or the best time to call."
          rows={3}
          maxLength={1000}
          value={values.notes}
          onChange={update}
          error={errors.notes}
        />
      </div>

      <div className={`form__section${errors.consent ? " field--invalid" : ""}`}>
        <label className="check">
          <input
            ref={refs.consent}
            type="checkbox"
            checked={values.consent}
            onChange={(event) => set("consent", event.target.checked)}
            aria-describedby={errors.consent ? "rx-consent-error" : undefined}
            aria-invalid={Boolean(errors.consent)}
          />
          <span>
            I agree to {business.name} using these details, including my prescription, to prepare my
            medicines and contact me about them. Only our pharmacy team can see them. Read our{" "}
            <Link to="/privacy" className="text-link">
              privacy policy
            </Link>
            .
          </span>
        </label>
        {errors.consent && (
          <p id="rx-consent-error" className="field__error">
            {errors.consent}
          </p>
        )}
      </div>

      <Honeypot value={values.website} onChange={update} />

      {failure && <FormAlert>{failure}</FormAlert>}

      <div>
        <button type="submit" className="btn btn--primary rx-form__submit" disabled={busy}>
          {status === "uploading" ? "Uploading your prescription…" : status === "sending" ? "Sending…" : "Send request"}
        </button>
        <p className="rx-form__fineprint">Nothing is charged until you've agreed the price with us.</p>
      </div>
    </form>
  );
}

function FileField({ inputRef, file, error, onChange }) {
  const [preview, setPreview] = useState(null);
  const [localError, setLocalError] = useState("");

  // Show a thumbnail for photos so people can check it's the right one.
  // (HEIC photos can't be previewed in most browsers, so they just get the name.)
  useEffect(() => {
    if (!file || !/^image\/(jpeg|png|webp)$/.test(file.type)) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  function handleChange(event) {
    const chosen = event.target.files?.[0] ?? null;
    const problem = chosen ? checkFile(chosen) : null;
    setLocalError(problem ?? "");
    onChange(problem ? null : chosen);
    if (problem) event.target.value = "";
  }

  const shownError = localError || error;

  return (
    <div className={`field rx-file${shownError ? " field--invalid" : ""}`}>
      <span className="field__label" id="rx-file-label">
        Your prescription
      </span>
      <p className="field__hint" id="rx-file-hint">
        A clear photo or PDF, up to 10 MB. Make sure the doctor's name, the date and every medicine are
        readable.
      </p>

      <label className="rx-file__drop">
        <input
          ref={inputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif,application/pdf"
          onChange={handleChange}
          aria-labelledby="rx-file-label"
          aria-describedby={["rx-file-hint", shownError && "rx-file-error"].filter(Boolean).join(" ")}
          aria-invalid={Boolean(shownError)}
        />
        {file ? (
          <span className="rx-file__chosen">
            {preview ? (
              <img src={preview} alt="" className="rx-file__thumb" />
            ) : (
              <Icon name="prescription" size={32} />
            )}
            <span>
              <span className="rx-file__name">{file.name}</span>
              <span className="rx-file__change">Tap to choose a different file</span>
            </span>
          </span>
        ) : (
          <span className="rx-file__empty">
            <Icon name="prescription" size={32} />
            <span>
              <span className="rx-file__name">Take a photo or choose a file</span>
              <span className="rx-file__change">JPG, PNG, HEIC or PDF</span>
            </span>
          </span>
        )}
      </label>

      {shownError && (
        <p id="rx-file-error" className="field__error">
          {shownError}
        </p>
      )}
    </div>
  );
}

function RequestSent({ reference, phone, fulfilment }) {
  const whatsapp = whatsappHref(`Hello, I sent prescription request ${reference}.`);

  return (
    <div className="form-done rx-done" role="status">
      <span className="form-done__tick">
        <Icon name="check" size={28} />
      </span>
      <h2>Request received</h2>
      <p>Your reference is</p>
      <p className="rx-done__reference">{reference}</p>
      <p>
        Keep it handy. A pharmacist will check your request and call you on <strong>{phone}</strong> to
        confirm what we have, the price
        {fulfilment === "delivery" ? " and the delivery fee" : ""}. We won't prepare anything until
        you've agreed.
      </p>
      {whatsapp && (
        <a href={whatsapp} className="btn btn--quiet" target="_blank" rel="noopener noreferrer">
          <Icon name="whatsapp" size={20} />
          Message us about it on WhatsApp
        </a>
      )}
    </div>
  );
}

function WhatHappensNext() {
  const steps = [
    "You send your prescription or refill request.",
    "A pharmacist checks it and calls you to confirm availability and price.",
    "We prepare it once you're happy, and you collect it or we deliver.",
  ];

  return (
    <div className="rx-next">
      <h2 id="rx-next-title">What happens next</h2>
      <ol>
        {steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      <p className="rx-next__note">
        <Icon name="check" size={20} />
        Your prescription is stored privately and only our pharmacy team can see it.
      </p>
      <p className="rx-next__note">
        <Icon name="heart" size={20} />
        Feeling very unwell? Don't wait for a call back: go to the nearest hospital.
      </p>
    </div>
  );
}
