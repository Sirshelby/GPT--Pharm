import { describe, expect, it } from "vitest";

import { EMAIL_PATTERN, PHONE_PATTERN, clean } from "./validate.js";

describe("clean", () => {
  it("trims and collapses whitespace", () => {
    expect(clean("  Ada   Obi \n")).toBe("Ada Obi");
  });

  it("treats null and undefined as empty", () => {
    expect(clean(null)).toBe("");
    expect(clean(undefined)).toBe("");
  });
});

describe("patterns", () => {
  it("accepts the phone formats customers actually type", () => {
    for (const phone of ["08031234567", "+234 803 123 4567", "(0803) 123-4567"]) {
      expect(PHONE_PATTERN.test(phone)).toBe(true);
    }
  });

  it("rejects phone numbers with letters or too few digits", () => {
    expect(PHONE_PATTERN.test("0803abc4567")).toBe(false);
    expect(PHONE_PATTERN.test("12345")).toBe(false);
  });

  it("needs an @ and a dot in the domain", () => {
    expect(EMAIL_PATTERN.test("ada@example.ng")).toBe(true);
    expect(EMAIL_PATTERN.test("ada@example")).toBe(false);
    expect(EMAIL_PATTERN.test("ada example.ng")).toBe(false);
  });
});
