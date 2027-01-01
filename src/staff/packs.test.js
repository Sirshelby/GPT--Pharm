import { describe, expect, it } from "vitest";

import { mostSellable, packProblems, packRow, pieceWord, plural, sellingOptions, splitIntoPacks, stockText } from "./packs.js";

const syrup = { price: 890, units_per_pack: 1 };
const wholeOnly = { price: 6940, units_per_pack: 10, unit_name: "capsule" };
const split = { price: 1700, units_per_pack: 12, unit_name: "tablet", strip_size: 4, strip_price: 600, unit_price: 160 };

describe("stockText", () => {
  it("shows packs and loose tablets", () => {
    expect(stockText(29, split)).toBe("2 packs + 5 tablets");
    expect(stockText(12, split)).toBe("1 pack");
    expect(stockText(1, split)).toBe("1 tablet");
    expect(stockText(0, split)).toBe("0");
    expect(stockText(-13, split)).toBe("-1 pack - 1 tablet");
  });
  it("is a plain number for bottles and tubes", () => expect(stockText(7, syrup)).toBe("7"));
});

describe("splitIntoPacks", () => {
  it("charges packs first, then strips, then singles", () =>
    expect(splitIntoPacks(split, 34)).toEqual({
      lines: [{ soldAs: "pack", quantity: 2 }, { soldAs: "strip", quantity: 2 }, { soldAs: "unit", quantity: 2 }],
      left: 0,
    }));
  it("counts 10 capsules of a 10-pack as one pack", () =>
    expect(splitIntoPacks(wholeOnly, 10)).toEqual({ lines: [{ soldAs: "pack", quantity: 1 }], left: 0 }));
  it("says what's left over when packs aren't split", () => {
    expect(splitIntoPacks(wholeOnly, 14).left).toBe(4);
    expect(mostSellable(wholeOnly, 14)).toBe(10);
  });
});

describe("sellingOptions", () => {
  it("only offers what has a price", () => {
    expect(sellingOptions(split).map((option) => option.soldAs)).toEqual(["pack", "strip", "unit"]);
    expect(sellingOptions(wholeOnly).map((option) => option.soldAs)).toEqual(["pack"]);
    expect(sellingOptions({ ...split, price: null }).map((option) => option.soldAs)).toEqual(["strip", "unit"]);
  });
});

describe("words", () => {
  it("handles suppositories", () => expect(plural("suppository", 2)).toBe("suppositories"));
  it("names what a prescription counts", () => {
    expect(pieceWord(split)).toBe("tablets");
    expect(pieceWord(syrup)).toBe("packs");
  });
});

describe("the product form", () => {
  const form = { units_per_pack: "12", unit_name: "tablet", unit_price: "160", strip_size: "4", strip_price: "600" };
  it("turns text into columns", () =>
    expect(packRow(form)).toEqual({ units_per_pack: 12, unit_name: "tablet", unit_price: 160, strip_size: 4, strip_price: 600 }));
  it("clears everything when a pack is one piece", () =>
    expect(packRow({ ...form, units_per_pack: "1" })).toEqual({
      units_per_pack: 1, unit_name: null, unit_price: null, strip_size: null, strip_price: null,
    }));
  it("wants strips that fit the pack, with a price", () => {
    expect(packProblems(form)).toEqual({});
    expect(packProblems({ ...form, strip_size: "5" })).toHaveProperty("strip_size");
    expect(packProblems({ ...form, strip_price: "" })).toHaveProperty("strip_price");
    expect(packProblems({ ...form, units_per_pack: "0" })).toHaveProperty("units_per_pack");
  });
});
