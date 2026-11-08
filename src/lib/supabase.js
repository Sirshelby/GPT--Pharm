import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

if (!url || !key) {
  console.warn(
    "Supabase isn't configured, so forms and the product list won't work. " +
      "Add VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY (see .env.example)."
  );
}

// Visitors never log in. Staff do, on the dashboard, and we keep them
// logged in between visits under a key that's clearly ours.
export const supabase =
  url && key
    ? createClient(url, key, {
        auth: { persistSession: true, storageKey: "gptpharm-staff-session" },
      })
    : null;

// Most of the site loads this file lazily, the first time it's needed, so
// people who only read the pages never download the Supabase library.
export function requireSupabase() {
  if (!supabase) throw new Error("Supabase isn't configured. Check the environment variables.");
  return supabase;
}

// Our database functions raise errors with codes PT400 (something wrong with
// what was sent) and PT429 (too many tries). Their messages are written for
// customers, so show those as they are. Anything else is our problem, not
// theirs, so keep the wording general.
export function friendlyError(error, fallback = "Something went wrong on our side. Please try again in a minute.") {
  if (error?.code === "PT400" || error?.code === "PT429") return error.message;
  return fallback;
}
