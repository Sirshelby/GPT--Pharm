// Shared wording and sums for suppliers and purchase orders.

export const ORDER_STATUSES = {
  draft: "Draft",
  ordered: "Ordered",
  part_received: "Part delivered",
  received: "Delivered",
  closed: "Closed short",
  cancelled: "Cancelled",
};

export const OPEN_STATUSES = ["ordered", "part_received"];
export const FINISHED_STATUSES = ["received", "closed", "cancelled"];

export const outstanding = (line) => line.quantity_ordered - line.quantity_received;

// Total of the lines that have a price, and whether any are still unpriced
export function orderTotal(lines) {
  let total = 0;
  let unpriced = 0;
  for (const line of lines) {
    if (line.unit_cost == null) unpriced += 1;
    else total += Number(line.unit_cost) * line.quantity_ordered;
  }
  return { total: Math.round(total * 100) / 100, unpriced };
}

export function isOverdue(order, today) {
  return OPEN_STATUSES.includes(order.status) && order.expected_on != null && order.expected_on < today;
}
