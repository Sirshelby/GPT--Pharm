import assert from "node:assert/strict";

import { checkInvite } from "./invite.ts";

const good = checkInvite({ email: "  Ada@Example.NG ", full_name: " Ada   Obi ", role: "pharmacist" });
assert.deepEqual(good, { ok: true, invite: { email: "ada@example.ng", fullName: "Ada Obi", role: "pharmacist" } });

assert.equal(checkInvite({ email: "not-an-email", full_name: "Ada", role: "cashier" }).ok, false);
assert.equal(checkInvite({ email: "ada@example.ng", full_name: "", role: "cashier" }).ok, false);
assert.equal(checkInvite({ email: "ada@example.ng", full_name: "Ada", role: "owner" }).ok, false);
assert.equal(checkInvite({ email: "ada@example.ng", full_name: "Ada", role: "staff" }).ok, false, "the old role name is gone");
assert.equal(checkInvite(null).ok, false);

console.log("invite-staff checks passed");
