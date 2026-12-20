// Shared wording and helpers for the stock pages.

export const LAGOS_TODAY = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos" }).format(new Date());

// Whole days from today (Lagos) to an ISO date; negative once it's passed
export function daysUntil(isoDate, today = LAGOS_TODAY()) {
  return Math.round((Date.parse(isoDate) - Date.parse(today)) / 86_400_000);
}

export function expiryLabel(isoDate, today) {
  const days = daysUntil(isoDate, today);
  if (days <= 0) return "Expired";
  if (days === 1) return "Expires tomorrow";
  if (days <= 90) return `Expires in ${days} days`;
  return null;
}

// One word for how a product's stock is doing
export function stockState(stock, reorderLevel) {
  if (!stock?.is_tracked) return { key: "untracked", label: "Not counted yet" };
  if (stock.available === 0) return { key: "out", label: "Out of stock" };
  if (stock.available <= reorderLevel) return { key: "low", label: "Low" };
  return { key: "ok", label: "In stock" };
}

export const CLASSIFICATIONS = [
  { value: "general", label: "General (not a medicine)" },
  { value: "otc", label: "Over the counter (OTC)" },
  { value: "pharmacy_only", label: "Pharmacy only (P)" },
  { value: "pom", label: "Prescription only (POM)" },
  { value: "controlled", label: "Controlled drug" },
];

export const DOSAGE_FORMS = [
  "tablet", "capsule", "syrup", "suspension", "injection", "cream", "ointment",
  "drops", "inhaler", "suppository", "powder", "sachet", "spray", "device", "other",
];

export const ADJUST_REASONS = [
  { value: "adjusted", label: "Count correction", note: "required", direction: "either" },
  { value: "damaged", label: "Damaged or broken", direction: "out" },
  { value: "expired", label: "Expired, taken off the shelf", direction: "out" },
  { value: "recalled", label: "Recalled", direction: "out" },
  { value: "returned", label: "Returned by a customer", direction: "in" },
];

export const MOVEMENT_LABELS = {
  opening: "Opening count",
  received: "Received",
  sold: "Sold",
  dispensed: "Dispensed",
  returned: "Returned",
  adjusted: "Count correction",
  damaged: "Damaged",
  expired: "Expired",
  recalled: "Recalled",
};
