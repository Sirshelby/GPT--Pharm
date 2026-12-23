import { describe, expect, it } from "vitest";

import { checkAddress, checkCredentials, checkProfile, refillsLeft, statusLabel } from "./account.js";

describe("checkCredentials", () => {
  it("wants a longer password for a new account than for logging in", () => {
    expect(checkCredentials({ email: " ada@x.ng ", password: "short" })).toEqual({ email: "ada@x.ng", password: "short" });
    expect(checkCredentials({ email: "ada@x.ng", password: "short" }, { newAccount: true }).errors.password).toMatch(/10/);
  });

  it("catches a mistyped email", () => {
    expect(checkCredentials({ email: "ada@x", password: "x" }).errors.email).toBeTruthy();
  });
});

describe("checkProfile", () => {
  it("tidies the name and keeps consent off unless ticked", () => {
    expect(checkProfile({ fullName: "  Ada   Obi ", phone: "0803 555 0101", dateOfBirth: "" }).profile).toEqual({
      full_name: "Ada Obi",
      phone: "0803 555 0101",
      date_of_birth: null,
      marketing_consent: false,
    });
  });

  it("needs a phone number and a believable birthday", () => {
    const { errors } = checkProfile({ fullName: "Ada", phone: "", dateOfBirth: "2999-01-01" });
    expect(Object.keys(errors)).toEqual(["phone", "dateOfBirth"]);
  });
});

describe("checkAddress", () => {
  it("calls it Home when there's no name", () => {
    const { address } = checkAddress({ label: "", address: "12 Aminu Kano Crescent", landmark: "", phone: "" });
    expect(address).toMatchObject({ label: "Home", landmark: null, phone: null, is_default: false });
  });

  it("wants more than a word or two", () => {
    expect(checkAddress({ label: "", address: "Wuse", landmark: "", phone: "" }).errors.address).toBeTruthy();
  });
});

describe("statusLabel", () => {
  it("says where to get it once it's ready", () => {
    expect(statusLabel({ status: "ready", fulfilment: "pickup", review: "approved" })).toBe("Ready to collect");
    expect(statusLabel({ status: "ready", fulfilment: "delivery", review: "approved" })).toBe("Packed for delivery");
  });

  it("says so plainly when a pharmacist turned it down", () => {
    expect(statusLabel({ status: "cancelled", review: "rejected" })).toBe("Not approved");
  });
});

describe("refillsLeft", () => {
  it("counts the first fill plus the refills", () => {
    expect(refillsLeft({ review: "approved", refills_allowed: 2, fills_used: 1 })).toBe(2);
    expect(refillsLeft({ review: "approved", refills_allowed: 2, fills_used: 5 })).toBe(0);
  });

  it("is nothing for a one-off or an unapproved request", () => {
    expect(refillsLeft({ review: "approved", refills_allowed: 0, fills_used: 0 })).toBeNull();
    expect(refillsLeft({ review: "pending", refills_allowed: 2, fills_used: 0 })).toBeNull();
  });
});
