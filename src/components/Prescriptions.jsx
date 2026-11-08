import { Link } from "react-router";

import Icon from "./Icon.jsx";
import { prescriptionSteps } from "../content/site.js";
import { whatsappHref } from "../lib/business.js";
import "./Prescriptions.css";

export default function Prescriptions() {
  const whatsapp = whatsappHref("Hello, I'd like to send a prescription.");

  return (
    <section id="prescriptions" className="section section--mist" aria-labelledby="prescriptions-title">
      <div className="container">
        <div className="section-heading">
          <h2 id="prescriptions-title">Getting a prescription filled</h2>
          <p>
            No queueing with a slip of paper and hoping we have it. Tell us what you need and
            we'll have it ready.
          </p>
        </div>

        <ol className="steps">
          {prescriptionSteps.map((step, index) => (
            <li key={step.title} className="step">
              <span className="step__number" aria-hidden="true">
                {index + 1}
              </span>
              <h3>{step.title}</h3>
              <p>{step.body}</p>
            </li>
          ))}
        </ol>

        <div className="steps__actions">
          <Link to="/prescriptions" className="btn btn--primary">
            Send a prescription
          </Link>
          {whatsapp && (
            <a href={whatsapp} className="btn btn--quiet" target="_blank" rel="noopener noreferrer">
              <Icon name="whatsapp" size={20} />
              Or send it on WhatsApp
            </a>
          )}
        </div>
      </div>
    </section>
  );
}
