// Wording and checks for reviewing and dispensing prescriptions. The
// database enforces all of this again; these keep the screens honest.

import { mostSellable, splitIntoPacks } from "./packs.js";

export const REVIEW_STATES = {
  pending: "Waiting for a pharmacist",
  approved: "Approved",
  rejected: "Rejected",
};

// Statuses that mean the medicine is ready or on its way, so need approval
export const NEEDS_APPROVAL = ["ready", "out_for_delivery"];

export const fillLabel = (number) => (number === 1 ? "Original" : `Refill ${number - 1}`);

export function fillsLeft(request, fillsSoFar) {
  if (request.review !== "approved" || request.status === "cancelled") return 0;
  return Math.max(0, 1 + request.refills_allowed - fillsSoFar);
}

// Why the pharmacist can't approve yet, or null if they can
export function approveBlock(items, products) {
  if (items.length === 0) return "List the medicines on the prescription first.";
  if (items.some((item) => !item.product_id)) return "Match every medicine to a product first.";
  const controlled = items.find((item) => products.get(item.product_id)?.classification === "controlled");
  if (controlled) return `${products.get(controlled.product_id).name} is a controlled drug, which needs the controlled drugs register.`;
  return null;
}

// What to hand over this time: the prescribed amount, or less if the shelf
// is short or the product only comes in whole packs
export function startingQuantities(items, available, products) {
  return Object.fromEntries(
    items.map((item) => {
      const most = Math.max(0, Math.min(item.quantity, available(item.product_id)));
      return [item.id, mostSellable(products.get(item.product_id), most)];
    }),
  );
}

// Shape the lines for the till's basket sums. Prescriptions count tablets,
// so each one is split into packs, strips and singles.
export function dispenseBasket(items, products, quantities) {
  return items
    .filter((item) => (quantities[item.id] ?? 0) > 0)
    .flatMap((item) => {
      const product = products.get(item.product_id);
      return splitIntoPacks(product, quantities[item.id]).lines.map((line) => ({ product, ...line }));
    });
}
