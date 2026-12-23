// Date ranges and sums for the reports and overview pages.

import { LAGOS_TODAY } from "./inventory.js";

export function shiftDay(isoDate, days) {
  const date = new Date(`${isoDate}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export const RANGES = {
  today: { label: "Today", range: (today) => [today, today] },
  week: { label: "Last 7 days", range: (today) => [shiftDay(today, -6), today] },
  month: { label: "This month", range: (today) => [`${today.slice(0, 8)}01`, today] },
  last30: { label: "Last 30 days", range: (today) => [shiftDay(today, -29), today] },
  lastMonth: {
    label: "Last month",
    range: (today) => {
      const end = shiftDay(`${today.slice(0, 8)}01`, -1);
      return [`${end.slice(0, 8)}01`, end];
    },
  },
};

export const rangeFor = (key, today = LAGOS_TODAY()) => RANGES[key].range(today);

// Postgres numerics arrive as strings; add them up in kobo so they stay exact
export function sumBy(rows, field) {
  return rows.reduce((sum, row) => sum + Math.round(Number(row[field] ?? 0) * 100), 0) / 100;
}

// Profit as a share of what was taken, or null when there's nothing to go on
export function marginPercent(revenue, cost) {
  const taken = Number(revenue);
  if (!(taken > 0)) return null;
  return Math.round(((taken - Number(cost)) / taken) * 1000) / 10;
}

// Each day's bar height, as a share of the best day
export function barHeights(days, field = "net") {
  const top = Math.max(0, ...days.map((day) => Number(day[field])));
  return days.map((day) => (top > 0 ? Math.max(0, Number(day[field])) / top : 0));
}
