import { describe, expect, it } from "vitest";

import { homeFor, sectionsFor } from "./sections.js";

const canOnly = (...allowed) => (permission) => allowed.includes(permission);

describe("sectionsFor", () => {
  it("gives a cashier the till, their sales and the customer list, and nothing else", () => {
    const groups = sectionsFor(canOnly("sales.create", "customers.view"));
    expect(groups.map((group) => group.label)).toEqual(["Sales", "Customers"]);
    expect(groups[0].sections.map((section) => section.label)).toEqual(["Till", "Sales"]);
    expect(groups[1].sections.map((section) => section.label)).toEqual(["Customers"]);
  });

  it("drops empty groups and keeps the order", () => {
    const groups = sectionsFor(canOnly("signups.view", "enquiries.view"));
    expect(groups.map((group) => group.label)).toEqual(["Pharmacy", "Customers"]);
    expect(groups[0].sections.map((section) => section.label)).toEqual(["Messages"]);
  });
});

describe("homeFor", () => {
  it("opens on prescriptions for pharmacy staff", () => {
    expect(homeFor(canOnly("prescriptions.view", "products.manage"))).toBe("/staff/prescriptions");
  });

  it("opens on the till for a cashier", () => {
    expect(homeFor(canOnly("sales.create"))).toBe("/staff/till");
  });

  it("opens on the overview for anyone who sees reports", () => {
    expect(homeFor(canOnly("reports.view", "sales.create", "prescriptions.view"))).toBe("/staff/overview");
  });

  it("falls back to the account page when no section applies", () => {
    expect(homeFor(canOnly())).toBe("/staff/account");
  });
});
