import { describe, expect, it } from "vitest";

import { phonePattern, searchFilter } from "./customers.js";

describe("phonePattern", () => {
  it("matches however the number was written", () => {
    const pattern = phonePattern("+234 803 555 0101");
    expect(pattern).toBe("%8%0%3%5%5%5%0%1%0%1%");
    const asRegex = new RegExp(`^${pattern.replaceAll("%", ".*")}$`);
    expect(asRegex.test("0803-555-0101")).toBe(true);
    expect(asRegex.test("0803 555 0102")).toBe(false);
  });

  it("won't guess from a few digits", () => {
    expect(phonePattern("0803")).toBeNull();
  });
});

describe("searchFilter", () => {
  it("searches phone numbers by digits and names by text", () => {
    expect(searchFilter("0803 555 0101").column).toBe("phone");
    expect(searchFilter("Ada")).toEqual({ column: "full_name", pattern: "%Ada%" });
  });

  it("doesn't let wildcards in a name widen the search", () => {
    expect(searchFilter("100%").pattern).toBe("%100\\%%");
  });

  it("is nothing for an empty box", () => {
    expect(searchFilter("  ")).toBeNull();
  });
});
