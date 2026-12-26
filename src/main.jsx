import { StrictMode } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";

// Self-hosted fonts: faster than Google Fonts and no third-party request.
import "@fontsource/young-serif/latin-400.css";
import "@fontsource-variable/hanken-grotesk/wght.css";
import "@fontsource/ibm-plex-mono/latin-400.css";
import "@fontsource/ibm-plex-mono/latin-500.css";

// Global styles go first so each component's own CSS can build on them.
import "./styles/global.css";
import App from "./App.jsx";
import ErrorBoundary from "./components/ErrorBoundary.jsx";
import { listenForInstall } from "./lib/install.js";

listenForInstall();

const app = (
  <StrictMode>
    <ErrorBoundary>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </ErrorBoundary>
  </StrictMode>
);

// Public pages arrive already rendered (see scripts/prerender.js), so React
// takes over the HTML that's there. That HTML was built without any ?query,
// so a link like /contact?product=... starts from empty instead, the same as
// every page that isn't prerendered.
const root = document.getElementById("root");
if (root.hasChildNodes() && !window.location.search) hydrateRoot(root, app);
else createRoot(root).render(app);
