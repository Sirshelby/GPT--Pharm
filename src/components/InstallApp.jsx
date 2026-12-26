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
};

// "Get the app" button. Shows nothing where the app is already installed
// or the browser can't do it, so it's safe to put anywhere.
export default function InstallApp({ className, children }) {
  const method = useInstallMethod();
  const [showSteps, setShowSteps] = useState(false);
  const stepsId = useId();
  const stepsRef = useRef(null);

  // The button is often near the bottom of the screen, with the steps below it
  useEffect(() => {
    if (showSteps) stepsRef.current?.scrollIntoView({ block: "nearest" });
  }, [showSteps]);

  if (!method) return null;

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
      </ol>
    </>
  );
}
