import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

// The online basket, kept in this browser until the order is placed.
// It holds a copy of each product's name and price for showing the basket;
// the database looks the real prices up again when the order goes in.

const KEY = "gptpharm-basket";
const CHANGED = "gptpharm:basket";
export const MAX_QUANTITY = 20;
export const MAX_LINES = 30;

// Only things anyone can buy without a word with the pharmacist
export function canOrder(product) {
  return ["general", "otc"].includes(product.classification) && product.price != null && product.in_stock;
}

export function readBasket(storage = globalThis.localStorage) {
  try {
    const lines = JSON.parse(storage?.getItem(KEY) ?? "[]");
    return Array.isArray(lines) ? lines.filter((line) => line?.id && line.quantity > 0) : [];
  } catch {
    return [];
  }
}

export function addLine(lines, product, quantity = 1) {
  const existing = lines.find((line) => line.id === product.id);
  if (existing) return setQuantity(lines, product.id, existing.quantity + quantity);
  if (lines.length >= MAX_LINES) return lines;
  const { id, slug, name, price } = product;
  return [...lines, { id, slug, name, price: Number(price), quantity: Math.min(quantity, MAX_QUANTITY) }];
}

export function setQuantity(lines, id, quantity) {
  if (quantity < 1) return lines.filter((line) => line.id !== id);
  return lines.map((line) => (line.id === id ? { ...line, quantity: Math.min(quantity, MAX_QUANTITY) } : line));
}

export const basketTotal = (lines) => lines.reduce((sum, line) => sum + line.price * line.quantity, 0);
export const basketCount = (lines) => lines.reduce((sum, line) => sum + line.quantity, 0);

function subscribe(onChange) {
  window.addEventListener(CHANGED, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGED, onChange);
    window.removeEventListener("storage", onChange);
  };
}

// React needs the same array back until the basket really changes
let cached = { raw: null, lines: [] };
function snapshot() {
  const raw = localStorage.getItem(KEY);
  if (raw !== cached.raw) cached = { raw, lines: readBasket() };
  return cached.lines;
}

const EMPTY = [];

// Every component using this sees the same basket, including in other tabs.
// Prerendered pages are built with an empty basket, and React swaps in the
// real one straight after the page loads.
export function useBasket() {
  const lines = useSyncExternalStore(subscribe, snapshot, () => EMPTY);

  const update = useCallback((change) => {
    const next = change(readBasket());
    localStorage.setItem(KEY, JSON.stringify(next));
    window.dispatchEvent(new Event(CHANGED));
  }, []);

  return {
    lines,
    add: (product, quantity) => update((current) => addLine(current, product, quantity)),
    setQuantity: (id, quantity) => update((current) => setQuantity(current, id, quantity)),
    clear: () => update(() => []),
  };
}

// Whether the shop is taking orders online. Asked once per visit.
let openCheck;
export function useOrdersOpen() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    openCheck ??= import("./supabase.js")
      .then(({ supabase }) => supabase?.rpc("online_orders_open"))
      .then((result) => result?.data === true)
      .catch(() => false);
    let cancelled = false;
    openCheck.then((value) => !cancelled && setOpen(value));
    return () => {
      cancelled = true;
    };
  }, []);
  return open;
}
