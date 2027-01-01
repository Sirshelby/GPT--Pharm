import { describe, expect, it } from "vitest";

import { approveBlock, dispenseBasket, fillLabel, fillsLeft, startingQuantities } from "./dispensing.js";

const products = new Map([
  ["cipro", { id: "cipro", name: "Ciprofloxacin 500mg", price: 2500, classification: "pom" }],
  ["diaz", { id: "diaz", name: "Diazepam 5mg", price: 800, classification: "controlled" }],
  ["fluco", { id: "fluco", name: "Flucamed 200mg", price: 6940, units_per_pack: 10, unit_name: "capsule" }],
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
    expect(startingQuantities(items, (id) => stock[id], products)).toEqual({ a: 4, b: 7 });
  });

  it("rounds down to whole packs when a product isn't split", () => {
    const line = [{ id: "c", product_id: "fluco", quantity: 14 }];
    expect(startingQuantities(line, () => 100, products)).toEqual({ c: 10 });
  });

  it("charges 10 capsules from a pack of 10 as one pack", () => {
    const line = [{ id: "c", product_id: "fluco", quantity: 10 }];
    expect(dispenseBasket(line, products, { c: 10 })).toEqual([{ product: products.get("fluco"), soldAs: "pack", quantity: 1 }]);
  });

  it("leaves out lines set to nothing", () => {
    expect(dispenseBasket(items, products, { a: 3, b: 0 })).toEqual([{ product: products.get("cipro"), soldAs: "pack", quantity: 3 }]);
  });
});
