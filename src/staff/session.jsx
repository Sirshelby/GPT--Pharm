import { createContext, useCallback, useContext, useEffect, useState } from "react";

import { supabase } from "../lib/supabase.js";

// Who's logged in, whether they're on the staff list, and what their role
// lets them do. Every dashboard page reads this through useStaff().
//
// can() only decides what to show. The database checks the same
// permissions on every request, so hiding a button is never the only lock.

const StaffContext = createContext(null);

const signedOut = { loading: false, session: null, member: null, permissions: new Set(), needsMfa: false };

export function StaffSessionProvider({ children }) {
  const [state, setState] = useState({ ...signedOut, loading: true });

  const loadMember = useCallback(async (session) => {
    if (!session) {
      setState(signedOut);
      return;
    }

    // Someone with two-factor login set up who has only typed their password
    // so far. The database won't show them anything until they enter a code.
    const { data: assurance } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (assurance?.nextLevel === "aal2" && assurance.currentLevel !== "aal2") {
      setState({ ...signedOut, session, needsMfa: true });
      return;
    }

    const { data: member, error } = await supabase
      .from("staff_members")
      .select("user_id, full_name, role, email")
      .eq("user_id", session.user.id)
      .maybeSingle();
    if (error) console.error("Couldn't check staff membership:", error);

    let permissions = new Set();
    if (member && member.role !== "admin") {
      const { data, error: permissionError } = await supabase
        .from("role_permissions")
        .select("permission")
        .eq("role", member.role);
      if (permissionError) console.error("Couldn't load permissions:", permissionError);
      permissions = new Set((data ?? []).map((row) => row.permission));
    }

    setState({ loading: false, session, member: member ?? null, permissions, needsMfa: false });
  }, []);

  useEffect(() => {
    if (!supabase) {
      setState(signedOut);
      return;
    }

    supabase.auth.getSession().then(({ data }) => loadMember(data.session));

    // Fires on log in/out, token refresh, a completed 2FA check, and when
    // someone arrives from an invite or password-reset email.
    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "TOKEN_REFRESHED") {
        setState((current) => ({ ...current, session }));
        return;
      }
      // Supabase warns against awaiting other calls inside this callback
      setTimeout(() => loadMember(session), 0);
    });
    return () => listener.subscription.unsubscribe();
  }, [loadMember]);

  const isAdmin = state.member?.role === "admin";

  const value = {
    ...state,
    isAdmin,
    can: (permission) => Boolean(state.member) && (isAdmin || state.permissions.has(permission)),
    reload: () => supabase.auth.getSession().then(({ data }) => loadMember(data.session)),
    signOut: () => supabase.auth.signOut(),
  };

  return <StaffContext.Provider value={value}>{children}</StaffContext.Provider>;
}

export function useStaff() {
  return useContext(StaffContext);
}
