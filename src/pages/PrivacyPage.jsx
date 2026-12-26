import LegalLayout from "./LegalLayout.jsx";
import { business } from "../content/site.js";

// Written for the Nigeria Data Protection Act 2023. Have it checked by your
// lawyer or data protection officer before launch, and update the date below
// whenever the wording changes.
const UPDATED = "26 December 2026";

const email = business.email ? (
  <a href={`mailto:${business.email}`} className="text-link">
    {business.email}
  </a>
) : (
  "the contact details below"
);

const sections = [
  {
    title: "Who we are",
    body: (
      <p>
        {business.name} is a pharmacy in {business.city}, {business.region}, Nigeria. We are the
        data controller for the personal information collected through this website, which means we
        decide how it's used and we're responsible for looking after it.
      </p>
    ),
  },
  {
    title: "What we collect",
    body: (
      <>
        <p>We only collect what you choose to give us through the forms on this site:</p>
        <ul>
          <li>
            <strong>Opening list:</strong> your name and email address.
          </li>
          <li>
            <strong>Contact form:</strong> your name, email address, phone number if you add it, and
            your message.
          </li>
          <li>
            <strong>Prescription requests:</strong> your name, phone number, email address if you add
            it, the photo or PDF of your prescription or the medicines you ask for, your delivery
            address if you want delivery, and any notes you add. This is health information, which
            the law treats as sensitive personal data.
          </li>
          <li>
            <strong>Your account, if you make one:</strong> your email address, a password (stored
            scrambled, so even we can't read it), your name, phone number, date of birth if you add it,
            the delivery addresses you save, and whether you want offers by email.
          </li>
          <li>
            <strong>Orders, when we take them online:</strong> what you order, whether you're collecting
            or want delivery, the name, phone number and address the order goes to, any note you add, and
            how you paid when it was handed over.
          </li>
        </ul>
        <p>
          We don't use advertising or analytics cookies. Your browser keeps a few things on your own
          device so the site works: your login, if you have an account, and what's in your basket. They
          aren't used to track you, and logging out or clearing your browser removes them. It also keeps a
          copy of our public pages, so the site opens on a poor connection. That copy never includes your
          account, orders or prescriptions. Like almost every website, the company that hosts it keeps short-term technical logs (such as IP addresses
          and browser types) to keep the site secure and working.
        </p>
      </>
    ),
  },
  {
    title: "How we use it, and why we're allowed to",
    body: (
      <>
        <ul>
          <li>
            <strong>Opening list:</strong> to tell you when we open and share opening-day details. We
            rely on your consent.
          </li>
          <li>
            <strong>Messages:</strong> to reply to you. We rely on your consent, given when you send
            the message.
          </li>
          <li>
            <strong>Prescription requests:</strong> for a pharmacist to check your prescription, contact
            you about it, prepare your medicines and deliver them if you asked. We rely on the explicit
            consent you give by ticking the box on the form, and on our legal duties as a pharmacy.
          </li>
          <li>
            <strong>Your account:</strong> to let you log in, keep your details and addresses ready, and
            show you where your prescription requests are up to. We rely on the agreement you make with
            us when you sign up. We only email you offers if you've ticked the box for them.
          </li>
          <li>
            <strong>Orders:</strong> to prepare your order, contact you about it and deliver it if you
            asked. We rely on the agreement you make when you place it, and on our legal duty to keep
            sales records.
          </li>
        </ul>
        <p>
          You can withdraw your consent at any time by emailing {email}. That won't affect anything we
          did before you withdrew it, and we may still need to keep some pharmacy records the law requires.
          Technical logs are kept because we have a legitimate interest in keeping the website secure.
        </p>
      </>
    ),
  },
  {
    title: "Who can see it",
    body: (
      <>
        <p>
          Only members of our pharmacy team, logged in to our private staff system, can see messages,
          prescription requests, orders and customer accounts. Staff may add short notes to your account, such
          as the best time to call you; you can ask for a copy of these like anything else we hold. Prescription photos are stored privately and can only be opened through
          short-lived links that expire after a few minutes.
        </p>
        <p>
          We never sell your information or give it to other businesses for their own marketing. We use
          trusted service providers to run this website: one hosts the site and another stores our
          data (Supabase). We use an email service to send account emails, such as confirming your email address
          or resetting your password, and to let our team know when a new request arrives; the team's
          emails never contain health details, only a reference number. These providers
          process data only on our instructions and are bound to keep it secure.
        </p>
        <p>
          Some of them store data on servers outside Nigeria. Where that happens, we rely on the
          safeguards the Nigeria Data Protection Act requires for transfers abroad. If a Google map is
          shown on our site, Google may collect information when you view or use it, under Google's own
          privacy policy.
        </p>
      </>
    ),
  },
  {
    title: "How long we keep it",
    body: (
      <ul>
        <li>
          <strong>Opening list:</strong> until our opening announcements are finished, then deleted,
          unless you've separately agreed to hear from us after that.
        </li>
        <li>
          <strong>Messages:</strong> for as long as we need to deal with your question, and then for no
          more than a year.
        </li>
        <li>
          <strong>Prescription requests:</strong> for as long as pharmacy regulations require us to keep
          records of medicines we supply, then deleted. If we don't supply anything, we delete the
          request, including the photo, once it's no longer needed.
        </li>
        <li>
          <strong>Your account:</strong> until you delete it, which you can do yourself at any time from
          your account page. That removes your login, details, saved addresses and staff notes straight
          away. Prescription records we're required to keep stay, but are no longer linked to an account,
          and our private activity log, which only our managers can open, keeps a record of the change.
        </li>
        <li>
          <strong>Orders:</strong> for as long as the law requires us to keep sales records. If you
          delete your account, your orders are no longer linked to it.
        </li>
      </ul>
    ),
  },
  {
    title: "How we keep it safe",
    body: (
      <p>
        The website uses an encrypted (HTTPS) connection. Our database only lets visitors add
        information, never read it back, so nobody can see your details through the website. If you
        have an account, you can see your own details and nobody else's. Staff accounts need a password, and only people we've added to our team can log in. Changes to
        prescription requests are recorded, so we can see who did what.
      </p>
    ),
  },
  {
    title: "Your rights",
    body: (
      <>
        <p>Under the Nigeria Data Protection Act 2023 you have the right to:</p>
        <ul>
          <li>ask for a copy of the information we hold about you</li>
          <li>have it corrected if it's wrong</li>
          <li>have it deleted, unless the law requires us to keep it</li>
          <li>withdraw your consent at any time</li>
          <li>object to how we use it, or ask us to limit it</li>
          <li>receive it in a format you can take elsewhere</li>
        </ul>
        <p>
          To use any of these rights, email {email}. If you're unhappy with how we've handled your
          information, you can also complain to the{" "}
          <a href="https://ndpc.gov.ng" className="text-link" target="_blank" rel="noopener noreferrer">
            Nigeria Data Protection Commission
          </a>
          .
        </p>
      </>
    ),
  },
  {
    title: "Children",
    body: (
      <p>
        This website isn't meant for people under 18, and we don't knowingly collect their details. If
        you're sending a prescription for a child, you must be their parent or guardian. If you think a
        child has given us their details, contact us and we'll delete them.
      </p>
    ),
  },
  {
    title: "Changes to this policy",
    body: (
      <p>
        If we change this policy, we'll update it here and change the date at the top. If the change
        affects how we use details you've already given us, we'll tell you first.
      </p>
    ),
  },
  {
    title: "Contact us",
    body: (
      <p>
        {business.name}, {business.address ?? `${business.city}, ${business.region}, Nigeria`}.
        {business.email && <> Email: {email}.</>}
      </p>
    ),
  },
];

export default function PrivacyPage() {
  return (
    <LegalLayout
      title="Privacy policy"
      description={`How ${business.name} collects, uses and protects your personal information.`}
      updated={UPDATED}
      intro="We collect as little as we can, use it only for what we've said, and never sell it. Health information gets extra protection. Here are the details."
      sections={sections}
    />
  );
}
