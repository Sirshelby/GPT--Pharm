import { useCallback, useEffect, useState } from "react";

import { customerClient } from "../lib/supabase.js";

// The logged-in customer and their profile. Someone who has just confirmed
// their email has no profile row yet, so we make it from the name and phone
// they gave when signing up.
export function useCustomer() {
  const [state, setState] = useState({ loading: true, session: null, profile: null });

  const load = useCallback(async (session) => {
    if (!session) {
      setState({ loading: false, session: null, profile: null });
      return;
    }

    let { data: profile, error } = await customerClient
      .from("customers")
      .select("id, full_name, phone, date_of_birth, marketing_consent")
      .eq("id", session.user.id)
      .maybeSingle();

    const fromSignUp = session.user.user_metadata ?? {};
    if (!profile && !error && fromSignUp.full_name && fromSignUp.phone) {
      ({ data: profile, error } = await customerClient
        .from("customers")
        .insert({ full_name: fromSignUp.full_name, phone: fromSignUp.phone })
        .select("id, full_name, phone, date_of_birth, marketing_consent")
        .single());
    }
    if (error) console.error("Couldn't load the customer profile:", error);

    setState({ loading: false, session, profile: profile ?? null });
  }, []);

  useEffect(() => {
    if (!customerClient) {
      setState({ loading: false, session: null, profile: null });
      return;
    }
    customerClient.auth.getSession().then(({ data }) => load(data.session));
    const { data: listener } = customerClient.auth.onAuthStateChange((event, session) => {
      if (event === "TOKEN_REFRESHED") return;
      setTimeout(() => load(session), 0);
    });
    return () => listener.subscription.unsubscribe();
  }, [load]);

  return {
    ...state,
    reload: () => customerClient.auth.getSession().then(({ data }) => load(data.session)),
    signOut: () => customerClient.auth.signOut(),
  };
}
