import { expect, it } from "vitest";

import { slugify } from "./slugify.js";

it("makes a database-safe slug from a product name", () => {
  expect(slugify("Vitamin C 1000mg (Effervescent)")).toBe("vitamin-c-1000mg-effervescent");
});

it("spells out ampersands and drops accents", () => {
  expect(slugify("Crème & Lotion")).toBe("creme-and-lotion");
});

it("never ends in a hyphen after trimming to 80 characters", () => {
  const slug = slugify(`${"a".repeat(79)} b`);
  expect(slug.length).toBeLessThanOrEqual(80);
  expect(slug.endsWith("-")).toBe(false);
});
