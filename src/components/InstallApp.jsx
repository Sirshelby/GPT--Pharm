import { useEffect, useId, useRef, useState } from "react";

import { promptInstall, useInstallMethod } from "../lib/install.js";
import "./InstallApp.css";

const steps = {
  iphone: [
    "Open this page in Safari.",
    "Tap the Share button. On newer iPhones it's inside the ••• menu.",
    "Choose “Add to Home Screen”, then “Add”.",
  ],
  android: ["Open your browser's menu.", "Choose “Install app” or “Add to Home screen”."],
  computer: ["Open this page in Chrome or Edge.", "Click the install icon at the end of the address bar."],
};

// Chrome and Edge treat the dashboard as part of the customer app once that's
// installed, and stop offering to install it. The other way round is fine.
const STAFF_NOTE =
  "No install option? The customer app is probably on this device already. Remove it, reload this page and install the staff app. You can then add the customer app again.";

// "Get the app" button. Shows nothing when it's already running as an app,
// so it's safe to put anywhere. Customers on a computer only see it when the
// browser can install it in one click; staff always get the steps.
export default function InstallApp({ className, children, staff = false }) {
  const method = useInstallMethod();
  const [showSteps, setShowSteps] = useState(false);
  const stepsId = useId();
  const stepsRef = useRef(null);

  // The button is often near the bottom of the screen, with the steps below it
  useEffect(() => {
    if (showSteps) stepsRef.current?.scrollIntoView({ block: "nearest" });
  }, [showSteps]);

  if (!method || (method === "computer" && !staff)) return null;

  if (method === "prompt") {
    return (
      <button type="button" className={className} onClick={promptInstall}>
        {children}
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        className={className}
        aria-expanded={showSteps}
        aria-controls={stepsId}
        onClick={() => setShowSteps((current) => !current)}
      >
        {children}
      </button>
      <ol ref={stepsRef} id={stepsId} className="install-steps" hidden={!showSteps}>
        {steps[method].map((step) => (
          <li key={step}>{step}</li>
        ))}
        {staff && method !== "iphone" && <li className="install-steps__note">{STAFF_NOTE}</li>}
      </ol>
    </>
  );
}
