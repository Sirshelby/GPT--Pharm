import { useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";

import Icon from "../components/Icon.jsx";
import PageHeader from "../components/PageHeader.jsx";
import { FormAlert, Honeypot, SelectField, TextArea, TextField } from "../components/Fields.jsx";
import { business } from "../content/site.js";
import { phoneHref, whatsappHref } from "../lib/business.js";
import { checkEnquiry, sendEnquiry, TOPICS } from "../lib/enquiries.js";
import { usePageTitle } from "../hooks/usePageTitle.js";
import "../components/ContactCards.css";
import "./ContactPage.css";

export default function ContactPage() {
  usePageTitle(
    "Contact us | GPT Pharm & Meds, Abuja",
    `Send ${business.name} a message, or find our phone, WhatsApp and email details.`
  );

  return (
    <>
      <PageHeader title="Contact us">
        <p>
          Ask us anything: whether we stock something, what it costs, or how delivery works. For
          prescriptions, use our <Link to="/prescriptions" className="text-link">prescriptions page</Link>{" "}
          instead, so a pharmacist sees it straight away.
        </p>
      </PageHeader>

      <section className="section" aria-label="Contact form and details">
        <div className="contact-page container">
          <EnquiryForm />
          <ContactDetails />
        </div>
      </section>
    </>
  );
}

function EnquiryForm() {
  // "Ask about this" on a product brings people here with ?product=slug&name=Name
  const [params] = useSearchParams();
  const productSlug = params.get("product") ?? "";
  const productName = params.get("name") ?? "";

  const [values, setValues] = useState({
    fullName: "",
    email: "",
    phone: "",
    topic: productSlug ? "product" : "general",
    message: productName ? `I'd like to ask about ${productName}. ` : "",
    website: "",
  });
  const [errors, setErrors] = useState({});
  const [status, setStatus] = useState("idle"); // idle | sending | sent
  const [failure, setFailure] = useState("");
  const fields = { fullName: useRef(null), email: useRef(null), phone: useRef(null), message: useRef(null) };

  function update(event) {
    const { name, value } = event.target;
    setValues((current) => ({ ...current, [name]: value }));
    if (errors[name]) setErrors((current) => ({ ...current, [name]: undefined }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (status === "sending") return;

    // Bots fill in the hidden field; pretend it worked and save nothing.
    if (values.website) {
      setStatus("sent");
      return;
    }

    const { entry, errors: problems } = checkEnquiry({ ...values, productSlug });
    if (problems) {
      setErrors(problems);
      fields[Object.keys(problems)[0]]?.current?.focus();
      return;
    }

    setErrors({});
    setFailure("");
    setStatus("sending");

    try {
      await sendEnquiry(entry);
      setStatus("sent");
    } catch (error) {
      console.error("Couldn't send enquiry:", error);
      const { friendlyError } = await import("../lib/supabase.js");
      setFailure(friendlyError(error, "We couldn't send your message just now. Please try again in a minute."));
      setStatus("idle");
    }
  }

  if (status === "sent") {
    return (
      <div className="form-done" role="status">
        <span className="form-done__tick">
          <Icon name="check" size={28} />
        </span>
        <h2>Message sent</h2>
        <p>
          Thanks{values.fullName ? `, ${values.fullName.trim().split(" ")[0]}` : ""}. We'll reply to{" "}
          <strong>{values.email.trim()}</strong> as soon as we can.
        </p>
      </div>
    );
  }

  return (
    <form className="form contact-page__form" onSubmit={handleSubmit} noValidate>
      <h2 className="contact-page__form-title">Send us a message</h2>

      <div className="form__row">
        <TextField
          ref={fields.fullName}
          id="contact-name"
          name="fullName"
          label="Your name"
          autoComplete="name"
          maxLength={100}
          value={values.fullName}
          onChange={update}
          error={errors.fullName}
        />
        <TextField
          ref={fields.email}
          id="contact-email"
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
      </div>

      <div className="form__row">
        <TextField
          ref={fields.phone}
          id="contact-phone"
          name="phone"
          type="tel"
          label="Phone number"
          optional
          autoComplete="tel"
          maxLength={20}
          value={values.phone}
          onChange={update}
          error={errors.phone}
        />
        <SelectField
          id="contact-topic"
          name="topic"
          label="What's it about?"
          options={TOPICS}
          value={values.topic}
          onChange={update}
        />
      </div>

      <TextArea
        ref={fields.message}
        id="contact-message"
        name="message"
        label="Your message"
        rows={6}
        maxLength={2000}
        value={values.message}
        onChange={update}
        error={errors.message}
        hint="Please don't include health details here. If it's about a prescription, use the prescriptions page."
      />

      <Honeypot value={values.website} onChange={update} />

      {failure && <FormAlert>{failure}</FormAlert>}

      <div className="contact-page__submit">
        <button type="submit" className="btn btn--primary" disabled={status === "sending"}>
          {status === "sending" ? "Sending…" : "Send message"}
        </button>
        <p className="contact-page__fineprint">
          We'll only use your details to reply. See our{" "}
          <Link to="/privacy" className="text-link">
            privacy policy
          </Link>
          .
        </p>
      </div>
    </form>
  );
}

function ContactDetails() {
  const ways = [
    business.phone && { icon: "phone", label: "Call us", value: business.phone, href: phoneHref() },
    business.whatsapp && {
      icon: "whatsapp",
      label: "WhatsApp",
      value: "Chat with a pharmacist",
      href: whatsappHref(),
      external: true,
    },
    business.email && { icon: "mail", label: "Email", value: business.email, href: `mailto:${business.email}` },
  ].filter(Boolean);

  return (
    <div className="contact-page__aside">
      <h2 className="contact-page__aside-title">Other ways to reach us</h2>
      <ul className="contacts">
        {ways.map((way) => (
          <li key={way.label}>
            <a
              href={way.href}
              className="contact"
              {...(way.external && { target: "_blank", rel: "noopener noreferrer" })}
            >
              <Icon name={way.icon} size={20} />
              <span>
                <span className="contact__label">{way.label}</span>
                <span className="contact__value">{way.value}</span>
              </span>
            </a>
          </li>
        ))}
      </ul>
      <p className="contact-page__visit">
        <Icon name="clock" size={20} />
        <span>
          Opening hours, our address and delivery areas are on the{" "}
          <Link to="/visit" className="text-link">
            Visit us
          </Link>{" "}
          page.
        </span>
      </p>
    </div>
  );
}
