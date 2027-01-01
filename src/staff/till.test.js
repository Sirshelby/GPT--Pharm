import { describe, expect, it } from "vitest";

import {
  addToBasket,
  basketTotals,
  changeDue,
  exactMatch,
  refundPreview,
  searchProducts,
  piecesInBasket,
  setQuantity,
  setSoldAs,
  startingOption,
  tillBlock,
} from "./till.js";

const para = { id: "p", name: "Paracetamol 500mg", price: "500.00", vatable: false, sku: "PARA500", barcode: "6151100012345" };
const lotion = { id: "l", name: "Body lotion", price: "2150.00", vatable: true, generic_name: null };

const capsules = { id: "c", name: "Flucamed 200mg", price: "6940.00", units_per_pack: 10, unit_name: "capsule", unit_price: "750.00" };

describe("basket", () => {
  it("adds a product, then counts it up instead of adding a second line", () => {
    let basket = addToBasket([], para);
    basket = addToBasket(basket, para, "pack", 2);
    expect(basket).toEqual([{ product: para, soldAs: "pack", quantity: 3 }]);
  });

  it("drops a line when its quantity goes to zero", () => {
    const [line] = addToBasket([], para);
    expect(setQuantity([line], line, 0)).toEqual([]);
  });

  it("keeps packs and single tablets apart, and prices each its own way", () => {
    let basket = addToBasket([], capsules);
    basket = addToBasket(basket, capsules, "unit", 3);
    expect(piecesInBasket(basket, "c")).toBe(13);
    expect(basketTotals(basket).total).toBe(6940 + 3 * 750);
    expect(setSoldAs(basket, basket[1], "pack")).toEqual([{ product: capsules, soldAs: "pack", quantity: 4 }]);
  });

  it("starts with single capsules when there isn't a full pack left", () => {
    expect(startingOption(capsules, 40)).toBe("pack");
    expect(startingOption(capsules, 6)).toBe("unit");
    expect(startingOption(capsules, 0)).toBe("pack");
  });
});

describe("basketTotals", () => {
  it("works VAT out of vatable prices only, matching the database", () => {
    const basket = [
      { product: lotion, quantity: 2 },
      { product: para, quantity: 2 },
    ];
    expect(basketTotals(basket, { vatRate: 7.5 })).toEqual({ subtotal: 5300, discount: 0, total: 5300, vat: 300, count: 4 });
  });

  it("takes a discount off and shrinks the VAT with it", () => {
    const basket = [
      { product: lotion, quantity: 2 },
      { product: para, quantity: 2 },
    ];
    const totals = basketTotals(basket, { vatRate: 7.5, discount: 530 });
    expect(totals.total).toBe(4770);
    expect(totals.vat).toBe(270);
  });

  it("never lets a discount go past the sale", () => {
    expect(basketTotals([{ product: para, quantity: 1 }], { discount: 9000 }).total).toBe(0);
  });
});

describe("changeDue", () => {
  it("is what's left after the total, and nothing until cash is entered", () => {
    expect(changeDue(2500, "5000")).toBe(2500);
    expect(changeDue(2500, "")).toBeNull();
    expect(changeDue(2500.5, 3000)).toBe(499.5);
  });
});

describe("tillBlock", () => {
  it("stops what can't go through the till", () => {
    expect(tillBlock({ price: null }, { isPharmacist: true })).toBe("No price yet");
    expect(tillBlock({ price: 1, classification: "pom" }, { isPharmacist: true })).toBe("Prescription only");
    expect(tillBlock({ price: 1, classification: "pharmacy_only" }, { isPharmacist: false })).toBe("Pharmacist to sell");
    expect(tillBlock({ price: 1, classification: "pharmacy_only" }, { isPharmacist: true })).toBeNull();
    expect(tillBlock({ price: 1, classification: "otc" }, { isPharmacist: false })).toBeNull();
  });
});

describe("refundPreview", () => {
  it("refunds at what was paid after the sale's discount", () => {
    const sale = { subtotal: "5300.00", total: "4770.00" };
    const items = [{ id: "a", unit_price: "2150.00" }, { id: "b", unit_price: "500.00" }];
    expect(refundPreview(sale, items, { a: 1 })).toBe(1935);
    expect(refundPreview(sale, items, { a: 1, b: 2 })).toBe(2835);
  });
});

describe("finding products", () => {
  it("matches a scanned barcode or SKU exactly", () => {
    expect(exactMatch([para, lotion], " 6151100012345 ")).toBe(para);
    expect(exactMatch([para, lotion], "para500")).toBe(para);
    expect(exactMatch([para, lotion], "6151")).toBeNull();
  });

  it("searches every word across names and codes", () => {
    expect(searchProducts([para, lotion], "para 500")).toEqual([para]);
    expect(searchProducts([para, lotion], "   ")).toEqual([]);
  });
});
