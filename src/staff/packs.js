// Packs, strips and single tablets. Stock is counted in pieces; prices,
// costs and orders are per pack. The database works the charges out again
// when a sale is recorded, with the same rules as here.

export const UNIT_NAMES = ["tablet", "capsule", "sachet", "ampoule", "vial", "suppository", "piece"];

// The product columns these helpers need
export const PACK_COLUMNS = "units_per_pack, unit_name, unit_price, strip_size, strip_price";

const perPack = (product) => product?.units_per_pack ?? 1;

export function plural(word, count) {
  if (count === 1) return word;
  return word.endsWith("y") ? `${word.slice(0, -1)}ies` : `${word}s`;
}

const counted = (count, word) => `${count.toLocaleString("en-NG")} ${plural(word, count)}`;

// 29 pieces of a 12-pack is "2 packs + 5 tablets". Products that are one
// piece per pack (a bottle, a tube) are just a number.
export function stockText(pieces, product) {
  const size = perPack(product);
  if (size === 1) return pieces.toLocaleString("en-NG");
  const packs = Math.floor(Math.abs(pieces) / size);
  const loose = Math.abs(pieces) % size;
  if (packs === 0 && loose === 0) return "0";
  const parts = [packs > 0 && counted(packs, "pack"), loose > 0 && counted(loose, product.unit_name)].filter(Boolean);
  return pieces < 0 ? `-${parts.join(" - ")}` : parts.join(" + ");
}

// The ways a product can be sold, biggest first
export function sellingOptions(product) {
  const size = perPack(product);
  const options = [
    { soldAs: "pack", label: size > 1 ? `Pack of ${size}` : "Pack", units: size, price: product.price },
  ];
  if (product.strip_size) {
    options.push({ soldAs: "strip", label: `Strip of ${product.strip_size}`, units: product.strip_size, price: product.strip_price });
  }
  if (product.unit_price != null) {
    options.push({
      soldAs: "unit",
      label: `Single ${product.unit_name}`,
      units: 1,
      price: product.unit_price,
    });
  }
  return options.filter((option) => option.price != null);
}

export const optionFor = (product, soldAs = "pack") =>
  sellingOptions(product).find((option) => option.soldAs === soldAs) ?? { soldAs, units: perPack(product), price: product.price };

// Split a number of tablets into whole packs, then strips, then singles.
// `left` is what can't be sold because packs of this product aren't split.
export function splitIntoPacks(product, pieces) {
  let left = pieces;
  const lines = [];
  for (const { soldAs, units } of sellingOptions(product)) {
    const quantity = Math.floor(left / units);
    if (quantity === 0) continue;
    lines.push({ soldAs, quantity });
    left -= quantity * units;
  }
  return { lines, left };
}

// The most that can be handed over without going above `pieces`
export const mostSellable = (product, pieces) => pieces - splitIntoPacks(product, pieces).left;

// What a quantity on a prescription counts: "tablets", or "packs" for
// bottles and tubes
export const pieceWord = (product, count = 2) => plural(perPack(product) > 1 ? product.unit_name : "pack", count);

const isPrice = (value) => value !== "" && Number.isFinite(Number(value)) && Number(value) >= 0;

// Checks for the product form, where everything is still text
export function packProblems({ units_per_pack, unit_price, strip_size, strip_price }) {
  const size = Number(units_per_pack);
  if (!Number.isInteger(size) || size < 1 || size > 10000) return { units_per_pack: "Enter a whole number from 1 to 10,000." };
  if (size === 1) return {};

  const problems = {};
  if (unit_price !== "" && !isPrice(unit_price)) problems.unit_price = "Enter a price in naira, or leave it empty.";
  if (strip_size !== "") {
    const strip = Number(strip_size);
    if (strip < 2 || strip >= size || size % strip !== 0) {
      problems.strip_size = `A strip has to divide evenly into ${size}, and be smaller than the pack.`;
    } else if (!isPrice(strip_price)) problems.strip_price = "Enter the price of a strip.";
  } else if (strip_price !== "") problems.strip_size = "Say how many are in a strip.";
  return problems;
}

// The form's pack fields as database columns
export function packRow({ units_per_pack, unit_name, unit_price, strip_size, strip_price }) {
  const split = Number(units_per_pack) > 1;
  const number = (value) => (split && value !== "" ? Number(value) : null);
  return {
    units_per_pack: Number(units_per_pack),
    unit_name: split ? unit_name || "tablet" : null,
    unit_price: number(unit_price),
    strip_size: number(strip_size),
    strip_price: number(strip_price),
  };
}
