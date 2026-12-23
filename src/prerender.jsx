import { prerender } from "react-dom/static";
import { StaticRouter } from "react-router";

import App from "./App.jsx";
import { prerenderedMeta } from "./hooks/usePageTitle.js";

// Used only at build time, by scripts/prerender.js, to turn each public
// page into HTML. The browser then picks up from there (see main.jsx).
export async function render(path) {
  for (const key of Object.keys(prerenderedMeta)) delete prerenderedMeta[key];
  const { prelude } = await prerender(
    <StaticRouter location={path}>
      <App />
    </StaticRouter>
  );
  return { html: await new Response(prelude).text(), meta: { ...prerenderedMeta } };
}
