import { beforeEach, expect, test, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";

const db = vi.hoisted(() => ({ products: [], updates: [] }));

vi.mock("../lib/supabase.js", () => ({
  supabase: {
    from: (table) => {
      const result = Promise.resolve({ data: table === "products" ? db.products : [], error: null });
      result.order = () => result;
      return {
        select: () => result,
        update: (values) => ({
          in: async (column, ids) => {
            db.updates.push({ values, ids });
            db.products = db.products.map((p) => (ids.includes(p.id) ? { ...p, ...values } : p));
            return { error: null };
          },
        }),
      };
    },
  },
}));

import ProductsList from "./ProductsList.jsx";

const product = (id, extra) => ({
  id, slug: id, name: id, price: 500, in_stock: true, is_published: false,
  is_archived: false, requires_prescription: false, category_id: null, ...extra,
});

const button = (name) => screen.getByRole("button", { name });
const box = (name) => screen.getByRole("checkbox", { name: `Select ${name}` });

beforeEach(async () => {
  db.updates = [];
  db.products = [
    product("Panadol"),
    product("Vitamin C", { is_published: true }),
    product("Amoxicillin", { requires_prescription: true }),
  ];
  render(<MemoryRouter><ProductsList /></MemoryRouter>);
  await screen.findByText("Panadol");
});

test("Select all ticks everything except prescription-only products, and Deselect all clears it", () => {
  fireEvent.click(button("Select all"));
  expect(box("Panadol").checked).toBe(true);
  expect(box("Vitamin C").checked).toBe(true);
  expect(box("Amoxicillin").checked).toBe(false);
  expect(box("Amoxicillin").disabled).toBe(true);
  expect(screen.getByText("2 selected")).toBeTruthy();

  fireEvent.click(button("Deselect all"));
  expect(box("Panadol").checked).toBe(false);
  expect(screen.getByText("0 selected")).toBeTruthy();
});

test("Select all only adds the products the search is showing", () => {
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "pana" } });
  fireEvent.click(button("Select all"));
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "" } });
  expect(box("Panadol").checked).toBe(true);
  expect(box("Vitamin C").checked).toBe(false);
});

test("Put on website only changes the ticked products that aren't on it yet", async () => {
  fireEvent.click(button("Select all"));
  fireEvent.click(button("Put on website"));
  await waitFor(() => expect(screen.getByText("0 selected")).toBeTruthy());
  expect(db.updates).toEqual([{ values: { is_published: true }, ids: ["Panadol"] }]);
});
