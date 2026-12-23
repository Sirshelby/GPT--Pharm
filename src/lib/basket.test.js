import { describe, expect, it } from "vitest";

import { addLine, basketCount, basketTotal, canOrder, MAX_QUANTITY, readBasket, setQuantity } from "./basket.js";

const vitc = { id: "p1", slug: "vit-c", name: "Vitamin C", price: "2500.00", classification: "general", in_stock: true };
const plasters = { id: "p2", slug: "plasters", name: "Plasters", price: 800, classification: "otc", in_stock: true };

describe("canOrder", () => {
  it("only lets through products anyone can buy, with a price, in stock", () => {
    expect(canOrder(vitc)).toBe(true);
    expect(canOrder({ ...vitc, classification: "pharmacy_only" })).toBe(false);
    expect(canOrder({ ...vitc, price: null })).toBe(false);
    expect(canOrder({ ...vitc, in_stock: false })).toBe(false);
  });
});

describe("the basket", () => {
  it("adds to an existing line rather than repeating it", () => {
    const lines = addLine(addLine([], vitc), vitc, 2);
    expect(lines).toEqual([{ id: "p1", slug: "vit-c", name: "Vitamin C", price: 2500, quantity: 3 }]);
  });

  it("caps quantities and drops lines set to zero", () => {
    let lines = addLine([], plasters, 50);
    expect(lines[0].quantity).toBe(MAX_QUANTITY);
    lines = setQuantity(lines, "p2", 0);
    expect(lines).toEqual([]);
  });

  it("adds up", () => {
    const lines = addLine(addLine([], vitc, 2), plasters);
    expect(basketTotal(lines)).toBe(5800);
    expect(basketCount(lines)).toBe(3);
  });

  it("survives junk in storage", () => {
    expect(readBasket({ getItem: () => "{not json" })).toEqual([]);
    expect(readBasket({ getItem: () => '[{"id":"p1","quantity":0},{"id":"p2","quantity":1}]' })).toHaveLength(1);
  });
});
