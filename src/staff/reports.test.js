import { describe, expect, it } from "vitest";

import { barHeights, marginPercent, rangeFor, shiftDay, sumBy } from "./reports.js";

describe("ranges", () => {
  it("works out each preset from today", () => {
    expect(rangeFor("today", "2026-03-15")).toEqual(["2026-03-15", "2026-03-15"]);
    expect(rangeFor("week", "2026-03-15")).toEqual(["2026-03-09", "2026-03-15"]);
    expect(rangeFor("month", "2026-03-15")).toEqual(["2026-03-01", "2026-03-15"]);
    expect(rangeFor("lastMonth", "2026-03-15")).toEqual(["2026-02-01", "2026-02-28"]);
    expect(rangeFor("lastMonth", "2026-01-10")).toEqual(["2025-12-01", "2025-12-31"]);
  });

  it("crosses month ends", () => {
    expect(shiftDay("2026-03-01", -1)).toBe("2026-02-28");
  });
});

describe("sums", () => {
  it("adds money exactly", () => {
    expect(sumBy([{ net: "0.10" }, { net: "0.20" }, { net: null }], "net")).toBe(0.3);
  });

  it("gives a margin only when something was taken", () => {
    expect(marginPercent("2000", "1200")).toBe(40);
    expect(marginPercent("0", "0")).toBeNull();
  });

  it("scales bars to the best day", () => {
    expect(barHeights([{ net: "500" }, { net: "1000" }, { net: "-50" }])).toEqual([0.5, 1, 0]);
    expect(barHeights([{ net: "0" }])).toEqual([0]);
  });
});
