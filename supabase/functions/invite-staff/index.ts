// Invites someone to the staff dashboard: sends them a Supabase invite
// email and adds them to the team with the role chosen.
//
// Called from the Team page with the admin's own login, which is checked
// against the database's permissions before anything else happens.
// Inviting someone as an admin needs an admin.
//
// Uses the settings every Edge Function gets automatically (SUPABASE_URL,
// SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY) plus:
//   SITE_URL   e.g. https://gptpharm.ng, for the link in the invite email

import { createClient } from "npm:@supabase/supabase-js@2";

import { checkInvite } from "./invite.ts";

const env = (name: string) => Deno.env.get(name) ?? "";

const cors = {
  "Access-Control-Allow-Origin": env("SITE_URL") || "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  if (request.method !== "POST") return reply(405, { message: "Method not allowed" });

  const authorization = request.headers.get("Authorization");
  if (!authorization) return reply(401, { message: "Log in first." });

  // As the person asking, so the database applies their permissions
  const asCaller = createClient(env("SUPABASE_URL"), env("SUPABASE_ANON_KEY"), {
    global: { headers: { Authorization: authorization } },
  });

  const [{ data: canManage }, { data: isAdmin }] = await Promise.all([
    asCaller.rpc("has_permission", { permission: "staff.manage" }),
    asCaller.rpc("is_admin"),
  ]);
  if (!canManage) return reply(403, { message: "Your role can't invite staff." });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return reply(400, { message: "Expected JSON." });
  }

  const check = checkInvite(body);
  if (!check.ok) return reply(400, { message: check.message });
  const { email, fullName, role } = check.invite;

  if (role === "admin" && !isAdmin) return reply(403, { message: "Only an admin can invite another admin." });

  const admin = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false },
  });

  const siteUrl = env("SITE_URL").replace(/\/+$/, "");
  const { data: invited, error: inviteError } = await admin.auth.admin.inviteUserByEmail(email, {
    redirectTo: siteUrl ? `${siteUrl}/staff/set-password` : undefined,
    data: { full_name: fullName },
  });

  if (inviteError) {
    if (inviteError.code === "email_exists" || inviteError.status === 422) {
      return reply(409, {
        message:
          "That email already has an account. If they've worked here before, switch their access back on from the team list.",
      });
    }
    console.error("Invite failed:", inviteError);
    return reply(502, { message: "We couldn't send the invite. Try again in a minute." });
  }

  const { error: insertError } = await admin
    .from("staff_members")
    .insert({ user_id: invited.user.id, full_name: fullName, role, email });

  if (insertError) {
    console.error("Invite sent but couldn't add to staff_members:", insertError);
    // Don't leave a login lying around that nobody can use
    await admin.auth.admin.deleteUser(invited.user.id);
    return reply(500, { message: "We couldn't add them to the team. Try again in a minute." });
  }

  return reply(200, { user_id: invited.user.id });
});
