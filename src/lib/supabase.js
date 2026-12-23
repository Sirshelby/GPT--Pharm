import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

if (!url || !key) {
  console.warn(
    "Supabase isn't configured, so forms and the product list won't work. " +
      "Add VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY (see .env.example)."
  );
}

// Staff log in on the dashboard and customers on /account. Each gets their
// own client and storage key, so someone who is both never has one login
// overwrite the other. Links in emails (invites, password resets, sign-up
// confirmations) are only picked up by the client they were meant for.
const onPath = (prefix) => (link) => link.pathname.startsWith(prefix);

export const supabase =
  url && key
    ? createClient(url, key, {
        auth: { persistSession: true, storageKey: "gptpharm-staff-session", detectSessionInUrl: onPath("/staff") },
      })
    : null;

export const customerClient =
  url && key
    ? createClient(url, key, {
        auth: { persistSession: true, storageKey: "gptpharm-customer-session", detectSessionInUrl: onPath("/account") },
      })
    : null;

export function requireCustomerClient() {
  if (!customerClient) throw new Error("Supabase isn't configured. Check the environment variables.");
  return customerClient;
}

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
