import { describe, expect, it } from "vitest";

import { isOverdue, orderTotal, outstanding } from "./purchasing.js";

describe("orderTotal", () => {
  it("adds up priced lines and counts the rest", () => {
    const lines = [
      { quantity_ordered: 10, unit_cost: "120.50" },
      { quantity_ordered: 3, unit_cost: 40 },
      { quantity_ordered: 5, unit_cost: null },
    ];
    expect(orderTotal(lines)).toEqual({ total: 1325, unpriced: 1 });
  });

  it("is zero for an empty order", () => {
    expect(orderTotal([])).toEqual({ total: 0, unpriced: 0 });
  });
});

describe("outstanding", () => {
  it("is what's been ordered but hasn't arrived", () => {
    expect(outstanding({ quantity_ordered: 50, quantity_received: 30 })).toBe(20);
  });
});

describe("isOverdue", () => {
  const today = "2026-12-20";

  it("flags open orders past their expected date", () => {
    expect(isOverdue({ status: "ordered", expected_on: "2026-12-18" }, today)).toBe(true);
    expect(isOverdue({ status: "part_received", expected_on: "2026-12-19" }, today)).toBe(true);
  });

  it("leaves alone orders due today, without a date, or already finished", () => {
    expect(isOverdue({ status: "ordered", expected_on: today }, today)).toBe(false);
    expect(isOverdue({ status: "ordered", expected_on: null }, today)).toBe(false);
    expect(isOverdue({ status: "received", expected_on: "2026-12-01" }, today)).toBe(false);
  });
});
