// Checks the invite form before anything touches Supabase Auth. Kept apart
// from index.ts so it can be tested without Deno or a network.

export const ROLES = ["admin", "manager", "pharmacist", "assistant", "cashier", "inventory_officer"] as const;
export type Role = (typeof ROLES)[number];

export type Invite = { email: string; fullName: string; role: Role };
export type InviteCheck = { ok: true; invite: Invite } | { ok: false; message: string };

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export function checkInvite(body: unknown): InviteCheck {
  const input = (body ?? {}) as Record<string, unknown>;
  const email = String(input.email ?? "").trim().toLowerCase();
  const fullName = String(input.full_name ?? "").trim().replace(/\s+/g, " ");
  const role = String(input.role ?? "");

  if (!EMAIL.test(email) || email.length > 255) return { ok: false, message: "Enter a valid email address." };
  if (fullName.length < 1 || fullName.length > 100) return { ok: false, message: "Enter their name." };
  if (!ROLES.includes(role as Role)) return { ok: false, message: "Choose a role." };

  return { ok: true, invite: { email, fullName, role: role as Role } };
}
