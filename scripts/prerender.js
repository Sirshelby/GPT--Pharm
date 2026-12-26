// Runs after `vite build` (see "build" in package.json). Writes each public
// page out as real HTML with its own title and description, and keeps an
// empty copy of index.html as shell.html for every other address, such as
// /staff, /account and individual products, which build in the browser.
//
// It also writes staff.html, the dashboard's own copy of shell.html that
// installs as a separate app, and sw.js, the service worker.
import { createHash } from "node:crypto";
import { readdir, readFile, rm, writeFile } from "node:fs/promises";

import { indexedPages } from "../src/content/pages.js";

// Use React's production build, as the browser does
process.env.NODE_ENV = "production";
const { render } = await import("../dist-ssr/prerender.js");

const template = await readFile("dist/index.html", "utf8");
await writeFile("dist/shell.html", template);

// Phones read the app's name and icon from the page it's installed from
const staffPage = template
  .replace("/site.webmanifest", "/staff.webmanifest")
  .replace("/apple-touch-icon.png", "/icons/staff-apple-touch-icon.png")
  .replace(/(name="apple-mobile-web-app-title" content=")[^"]*/, "$1Pharm Staff")
  .replace(/<title>.*?<\/title>/s, "<title>Staff | GPT Pharm &amp; Meds</title>");
if (!staffPage.includes("/staff.webmanifest")) throw new Error("staff.html is missing its manifest");
await writeFile("dist/staff.html", staffPage);

const escape = (text) => text.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

function setContent(html, attribute, name, value) {
  const tag = new RegExp(`(<meta\\s+${attribute}="${name}"\\s+content=")[^"]*(")`, "s");
  return html.replace(tag, `$1${escape(value)}$2`);
}

for (const path of indexedPages) {
  const { html, meta } = await render(path);
  if (!html.includes("<main")) throw new Error(`${path} rendered without its content`);
  if (html.includes("<script")) throw new Error(`${path} needs an inline script, which the security headers would block`);

  let page = template.replace('<div id="root"></div>', `<div id="root">${html}</div>`);
  if (meta.title) {
    page = page.replace(/<title>.*?<\/title>/s, `<title>${escape(meta.title)}</title>`);
    page = setContent(page, "property", "og:title", meta.title);
  }
  if (meta.description) {
    page = setContent(page, "name", "description", meta.description);
    page = setContent(page, "property", "og:description", meta.description);
  }
  // The canonical link and og:url are only there when VITE_SITE_URL is set
  page = page.replace(/(<link rel="canonical" href="[^"]*?)\/"/, `$1${path}"`);
  page = page.replace(/(<meta property="og:url" content="[^"]*?)\/"/, `$1${path}"`);

  await writeFile(path === "/" ? "dist/index.html" : `dist${path}.html`, page);
}

// What the service worker keeps for offline use: the public pages and what
// they load. The dashboard can't work offline, so its code is left out, along
// with fonts the site doesn't normally need (.woff, and other alphabets).
const skip = /StaffApp-|\.woff$|-(latin-ext|vietnamese|cyrillic|cyrillic-ext)-/;
const assets = (await readdir("dist/assets")).filter((file) => !skip.test(file)).map((file) => `/assets/${file}`);
const files = [...indexedPages, "/offline", ...assets];

const hash = createHash("sha256");
for (const path of [...indexedPages, "/offline"]) hash.update(await readFile(path === "/" ? "dist/index.html" : `dist${path}.html`));
hash.update(assets.join());

const worker = await readFile("src/sw.js", "utf8");
await writeFile(
  "dist/sw.js",
  // Functions, so nothing in the values is read as a replacement pattern
  worker.replace("__VERSION__", () => hash.digest("hex").slice(0, 12)).replace("__FILES__", () => JSON.stringify(files, null, 2))
);

await rm("dist-ssr", { recursive: true });
console.log(`Prerendered ${indexedPages.length} pages`);
