// Basket sums and wording for the till and sales pages. The database works
// the real figures out again when the sale is completed; these are so the
// cashier sees the same numbers before pressing the button.

import { optionFor, sellingOptions } from "./packs.js";

export const PAYMENT_METHODS = {
  cash: "Cash",
  card: "Card",
  transfer: "Transfer",
};

export const SALE_STATUSES = {
  completed: "Paid",
  part_refunded: "Part refunded",
  refunded: "Refunded",
};

// What can't go through the till, and why. Matches complete_sale().
export function tillBlock(product, { isPharmacist }) {
  if (sellingOptions(product).length === 0) return "No price yet";
  if (product.classification === "pom" || product.classification === "controlled") return "Prescription only";
  if (product.classification === "pharmacy_only" && !isPharmacist) return "Pharmacist to sell";
  return null;
}

const toKobo = (naira) => Math.round(Number(naira) * 100);
const toNaira = (kobo) => kobo / 100;

// A line is a product and how it's being sold. Packs and single tablets of
// the same product are separate lines.
const isLine = (line, productId, soldAs) => line.product.id === productId && line.soldAs === soldAs;

export const linePrice = (line) => optionFor(line.product, line.soldAs).price;
export const linePieces = (line) => optionFor(line.product, line.soldAs).units * line.quantity;

export const piecesInBasket = (basket, productId) =>
  basket.filter((line) => line.product.id === productId).reduce((sum, line) => sum + linePieces(line), 0);

// Sold by the pack, unless there's only enough left for something smaller
export function startingOption(product, available) {
  const options = sellingOptions(product);
  return (options.find((option) => option.units <= available) ?? options[0]).soldAs;
}

export function addToBasket(basket, product, soldAs = "pack", quantity = 1) {
  const existing = basket.find((line) => isLine(line, product.id, soldAs));
  if (existing) return setQuantity(basket, existing, existing.quantity + quantity);
  return [...basket, { product, soldAs, quantity }];
}

export function setQuantity(basket, { product, soldAs }, quantity) {
  if (quantity < 1) return basket.filter((line) => !isLine(line, product.id, soldAs));
  return basket.map((line) => (isLine(line, product.id, soldAs) ? { ...line, quantity } : line));
}

// Switch a line between packs, strips and singles, joining any line that's
// already sold that way
export function setSoldAs(basket, line, soldAs) {
  if (line.soldAs === soldAs) return basket;
  if (basket.some((other) => isLine(other, line.product.id, soldAs))) {
    return addToBasket(setQuantity(basket, line, 0), line.product, soldAs, line.quantity);
  }
  return basket.map((other) => (other === line ? { ...other, soldAs } : other));
}

// Prices include VAT, so VAT is worked out of them rather than added on
export function basketTotals(basket, { vatRate = 0, discount = 0 } = {}) {
  let subtotal = 0;
  let vat = 0;
  for (const item of basket) {
    const line = toKobo(linePrice(item)) * item.quantity;
    subtotal += line;
    if (item.product.vatable && vatRate > 0) vat += Math.round((line * vatRate) / (100 + vatRate));
  }
  const off = Math.min(Math.max(toKobo(discount || 0), 0), subtotal);
  const total = subtotal - off;
  return {
    subtotal: toNaira(subtotal),
    discount: toNaira(off),
    total: toNaira(total),
    vat: subtotal > 0 ? toNaira(Math.round((vat * total) / subtotal)) : 0,
    count: basket.reduce((sum, line) => sum + line.quantity, 0),
  };
}

export function changeDue(total, tendered) {
  if (tendered === "" || tendered == null) return null;
  return toNaira(toKobo(tendered) - toKobo(total));
}

export const refundableQuantity = (item) => item.quantity - item.quantity_refunded;

// What a refund of these quantities gives back, with any sale discount
// taken off in proportion. The database decides the final figure.
export function refundPreview(sale, items, quantities) {
  const subtotal = toKobo(sale.subtotal);
  if (subtotal === 0) return 0;
  let kobo = 0;
  for (const item of items) {
    const quantity = quantities[item.id] ?? 0;
    kobo += Math.round((toKobo(item.unit_price) * quantity * toKobo(sale.total)) / subtotal);
  }
  return toNaira(kobo);
}

// Barcode scanners type the code and press Enter, so an exact barcode or
// SKU match goes straight into the basket
export function exactMatch(products, query) {
  const code = query.trim().toLowerCase();
  if (!code) return null;
  return products.find((p) => p.barcode?.toLowerCase() === code || p.sku?.toLowerCase() === code) ?? null;
}

export function searchProducts(products, query, limit = 12) {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  return products
    .filter((p) => {
      const text = [p.name, p.generic_name, p.brand_name, p.sku, p.barcode].filter(Boolean).join(" ").toLowerCase();
      return words.every((word) => text.includes(word));
    })
    .slice(0, limit);
}
