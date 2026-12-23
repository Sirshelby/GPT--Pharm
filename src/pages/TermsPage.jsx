import { Link } from "react-router";

import LegalLayout from "./LegalLayout.jsx";
import { business } from "../content/site.js";

// Have these checked by your lawyer before launch, and update the date
// below whenever the wording changes.
const UPDATED = "23 December 2026";

const sections = [
  {
    title: "About these terms",
    body: (
      <p>
        This website is run by {business.name}, a pharmacy in {business.city}, Nigeria. By using
        it, you agree to these terms. If you don't agree, please don't use the site.
      </p>
    ),
  },
  {
    title: "Not medical advice",
    body: (
      <>
        <p>
          The health information on this website is general. It isn't a diagnosis and it isn't a
          substitute for advice from a pharmacist, doctor or other health professional who knows
          your situation.
        </p>
        <p>
          Don't start, stop or change any medicine because of something you've read here without
          speaking to a professional first. In an emergency, go to the nearest hospital.
        </p>
      </>
    ),
  },
  {
    title: "Prescription medicines",
    body: (
      <p>
        We supply prescription-only medicines only against a valid prescription, as Nigerian law
        requires. Our pharmacists may decline to supply any medicine where they judge it isn't safe
        or appropriate, and they'll explain why.
      </p>
    ),
  },
  {
    title: "Sending us a prescription",
    body: (
      <>
        <p>
          Sending a prescription or refill request through this website isn't an order. A pharmacist
          checks every request and calls you to confirm what's available and what it costs. Nothing is
          prepared or charged until you agree.
        </p>
        <p>
          Only send prescriptions written for you, or for someone you're responsible for, such as your
          child. Sending a prescription that's been altered or isn't genuine may be a criminal offence, and we
          may report it. This service isn't for emergencies: if you're seriously unwell, go to the nearest
          hospital.
        </p>
      </>
    ),
  },
  {
    title: "Your account",
    body: (
      <>
        <p>
          You can make an account to keep your details and delivery addresses saved and follow your
          prescription requests and orders. You need to be 18 or over. Keep your password to yourself, and
          tell us straight away if you think someone else has used your account.
        </p>
        <p>
          Please keep your details accurate, especially your phone number, because that's how our
          pharmacists reach you. You can delete your account at any time from your account page.
        </p>
      </>
    ),
  },
  {
    title: "Ordering online",
    body: (
      <>
        <p>
          When we take orders on this website, you can order general-sale and over-the-counter products
          to collect or have delivered. Medicines that need a pharmacist's involvement, including
          prescription-only medicines, can't be ordered online.
        </p>
        <p>
          Placing an order is a request, not a contract. We'll call you to confirm it, including any
          delivery charge, and the sale is made when you pay on collection or delivery. If a price has
          changed since you ordered, we'll tell you before you pay, and you can change or cancel the order.
          Our pharmacists may decline to supply anything they judge isn't right for you.
        </p>
        <p>
          You can cancel from your account until the order is packed, or by calling us after that. We may
          cancel an order if something is out of stock or we can't reach you, and we'll tell you why.
        </p>
      </>
    ),
  },
  {
    title: "Information that may change",
    body: (
      <p>
        We work to keep this website accurate, but opening dates, services, hours, delivery areas,
        products, stock and prices can change. Prices shown on the Products page are a guide; we'll
        always confirm the price before you pay.
      </p>
    ),
  },
  {
    title: "Our opening list",
    body: (
      <p>
        Joining our opening list doesn't create an order, a reservation or any obligation on either
        side. Our <Link to="/privacy" className="text-link">privacy policy</Link> explains how we
        handle your details.
      </p>
    ),
  },
  {
    title: "Using this website",
    body: (
      <p>
        Please don't misuse the site: for example, by trying to break into it, overload it, send it
        automated messages or requests, or use it for anything unlawful.
      </p>
    ),
  },
  {
    title: "Our content",
    body: (
      <p>
        The text, design and logo on this website belong to {business.name}. You're welcome to share
        links to it, but please don't copy our content for commercial use without asking us.
      </p>
    ),
  },
  {
    title: "Links to other websites",
    body: (
      <p>
        Where we link to other websites, such as Google Maps or WhatsApp, we're not responsible for
        their content or how they handle your information.
      </p>
    ),
  },
  {
    title: "Our responsibility to you",
    body: (
      <p>
        We provide this website as it is and can't promise it will always be available or free of
        errors. As far as the law allows, we aren't liable for losses that come from using it. None
        of this limits any rights you have under Nigerian consumer protection law.
      </p>
    ),
  },
  {
    title: "Governing law",
    body: (
      <p>
        These terms are governed by the laws of the Federal Republic of Nigeria, and the courts of
        the Federal Capital Territory have jurisdiction over any dispute.
      </p>
    ),
  },
  {
    title: "Contact us",
    body: (
      <p>
        Questions about these terms?{" "}
        {business.email ? (
          <>
            Email{" "}
            <a href={`mailto:${business.email}`} className="text-link">
              {business.email}
            </a>
            .
          </>
        ) : (
          "Ask us in store."
        )}
      </p>
    ),
  },
];

export default function TermsPage() {
  return (
    <LegalLayout
      title="Terms of use"
      description={`The terms that apply when you use the ${business.name} website.`}
      updated={UPDATED}
      intro="The ground rules for using this website, written as plainly as we could."
      sections={sections}
    />
  );
}
