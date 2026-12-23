import { useEffect } from "react";

// While a page is prerendered at build time there's no document to change,
// so the title and description are noted here for the build script to write
// into the HTML instead. See src/prerender.jsx.
export const prerenderedMeta = {};

// Keeps the browser tab title and the search-result description in step
// with whichever page is showing. index.html holds the defaults for "/".
export function usePageTitle(title, description) {
  if (typeof document === "undefined") {
    prerenderedMeta.title = title;
    prerenderedMeta.description = description;
  }

  useEffect(() => {
    document.title = title;

    if (description) {
      document.querySelector('meta[name="description"]')?.setAttribute("content", description);
    }

    // Point the canonical URL at this page rather than the homepage.
    const canonical = document.querySelector('link[rel="canonical"]');
    if (canonical) {
      const url = new URL(canonical.href);
      url.pathname = window.location.pathname;
      canonical.href = url.toString();
    }
  }, [title, description]);
}
