import { describe, expect, it } from "vitest";

import { matchesSearch, sortProducts } from "./catalogue.js";

const panadol = { name: "Panadol Extra", generic_name: "Paracetamol", description: "For headaches", price: 900 };
const thermometer = { name: "Digital thermometer", price: null };
const vitaminC = { name: "Vitamin C 1000mg", price: "2500.00" };

describe("matchesSearch", () => {
  it("finds a medicine by its generic name", () => {
    expect(matchesSearch(panadol, "paracetamol")).toBe(true);
  });

  it("needs every word to match", () => {
    expect(matchesSearch(panadol, "panadol headaches")).toBe(true);
    expect(matchesSearch(panadol, "panadol cold")).toBe(false);
  });

  it("lets everything through an empty search", () => {
    expect(matchesSearch(thermometer, "  ")).toBe(true);
  });
});

describe("sortProducts", () => {
  const all = [vitaminC, thermometer, panadol];

  it("sorts by name", () => {
    expect(sortProducts(all, "name").map((p) => p.name)).toEqual(["Digital thermometer", "Panadol Extra", "Vitamin C 1000mg"]);
  });

  it("puts unpriced products last either way", () => {
    expect(sortProducts(all, "price-low").map((p) => p.name)).toEqual(["Panadol Extra", "Vitamin C 1000mg", "Digital thermometer"]);
    expect(sortProducts(all, "price-high").map((p) => p.name)).toEqual(["Vitamin C 1000mg", "Panadol Extra", "Digital thermometer"]);
  });

  it("leaves the original list alone", () => {
    sortProducts(all, "name");
    expect(all[0]).toBe(vitaminC);
  });
});
