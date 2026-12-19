import { expect, it } from "vitest";

import { describeEntry, listChanges } from "./activity.js";

it("describes a product edit with a link back to it", () => {
  const entry = { table_name: "products", action: "update", record_id: "abc", old_values: { price: "1500.00" }, new_values: { price: "1800.00" } };
  expect(describeEntry(entry)).toEqual({ summary: "Changed product", link: "/staff/products/abc" });
  expect(listChanges(entry)).toEqual([{ field: "Price", from: "1500.00", to: "1800.00" }]);
});

it("names the record when the log has a name", () => {
  const entry = { table_name: "staff_members", action: "insert", record_id: "u1", new_values: { full_name: "Ada Obi", role: "cashier", is_active: true, user_id: "u1" } };
  expect(describeEntry(entry).summary).toBe("Added team member: Ada Obi");
  expect(listChanges(entry)).toEqual([
    { field: "Full name", to: "Ada Obi" },
    { field: "Role", to: "cashier" },
    { field: "Is active", to: "yes" },
  ]);
});

it("shows nothing for an erased record and doesn't link to it", () => {
  const entry = { table_name: "prescription_requests", action: "delete", record_id: "r1", old_values: null, new_values: null };
  expect(describeEntry(entry)).toEqual({ summary: "Deleted prescription request", link: undefined });
  expect(listChanges(entry)).toEqual([]);
});
