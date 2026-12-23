import { describe, expect, it } from "vitest";

import { approveBlock, dispenseBasket, fillLabel, fillsLeft, startingQuantities } from "./dispensing.js";

const products = new Map([
  ["cipro", { id: "cipro", name: "Ciprofloxacin 500mg", price: 2500, classification: "pom" }],
  ["diaz", { id: "diaz", name: "Diazepam 5mg", price: 800, classification: "controlled" }],
]);

describe("fills", () => {
  it("names the original and each refill", () => {
    expect([1, 2, 3].map(fillLabel)).toEqual(["Original", "Refill 1", "Refill 2"]);
  });

  it("counts what's left only once approved", () => {
    expect(fillsLeft({ review: "pending", refills_allowed: 2, status: "received" }, 0)).toBe(0);
    expect(fillsLeft({ review: "approved", refills_allowed: 2, status: "ready" }, 1)).toBe(2);
    expect(fillsLeft({ review: "approved", refills_allowed: 0, status: "ready" }, 1)).toBe(0);
    expect(fillsLeft({ review: "approved", refills_allowed: 2, status: "cancelled" }, 0)).toBe(0);
  });
});

describe("approveBlock", () => {
  it("wants at least one medicine, all matched, none controlled", () => {
    expect(approveBlock([], products)).toMatch(/List/);
    expect(approveBlock([{ product_id: null }], products)).toMatch(/Match/);
    expect(approveBlock([{ product_id: "diaz" }], products)).toMatch(/Diazepam.*controlled/);
    expect(approveBlock([{ product_id: "cipro" }], products)).toBeNull();
  });
});

describe("dispensing quantities", () => {
  const items = [
    { id: "a", product_id: "cipro", quantity: 10 },
    { id: "b", product_id: "diaz", quantity: 7 },
  ];

  it("starts at the prescribed amount, or what's in stock", () => {
    const stock = { cipro: 4, diaz: 30 };
    expect(startingQuantities(items, (id) => stock[id])).toEqual({ a: 4, b: 7 });
  });

  it("leaves out lines set to nothing", () => {
    expect(dispenseBasket(items, products, { a: 3, b: 0 })).toEqual([{ product: products.get("cipro"), quantity: 3 }]);
  });
});
