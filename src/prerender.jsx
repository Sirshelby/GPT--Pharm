import { prerender } from "react-dom/static";
import { StaticRouter } from "react-router";

import App from "./App.jsx";
import { prerenderedMeta } from "./hooks/usePageTitle.js";

// Used only at build time, by scripts/prerender.js, to turn each public
// page into HTML. The browser then picks up from there (see main.jsx).
export async function render(path) {
  for (const key of Object.keys(prerenderedMeta)) delete prerenderedMeta[key];
  // React normally splits long pages into pieces that a small inline script
  // puts back together. Our security headers block inline scripts, so ask
  // for the whole page in one piece.
  const { prelude } = await prerender(
    <StaticRouter location={path}>
      <App />
    </StaticRouter>,
    { progressiveChunkSize: Infinity }
  );
  return { html: await new Response(prelude).text(), meta: { ...prerenderedMeta } };
}
