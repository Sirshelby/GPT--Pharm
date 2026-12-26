import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router";

import { supabase } from "../lib/supabase.js";
import { formatPrice } from "../lib/catalogue.js";
import { Empty, LoadError } from "./bits.jsx";
import CategoryManager from "./CategoryManager.jsx";
import { useToast } from "./toast.jsx";

// The ids go in the web address of the request, so a long list is sent in parts
const BATCH = 100;

// Prescription-only and archived products can never be on the website
const canPublish = (product) => !product.requires_prescription && !product.is_archived;

// Once a product's stock is counted, the batches decide if it's in stock
const canSetStock = (product) => !product.stock?.is_tracked && !product.is_archived;

const canSelect = (product) => canPublish(product) || canSetStock(product);

export default function ProductsList() {
  const [state, setState] = useState({ status: "loading", products: [], categories: [] });
  const [search, setSearch] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [problem, setProblem] = useState("");
  const [selected, setSelected] = useState(() => new Set());
  const [saving, setSaving] = useState(false);
  const notify = useToast();

  const load = useCallback(async () => {
    const [products, categories, stock] = await Promise.all([
      supabase
        .from("products")
        .select("id, slug, name, price, in_stock, is_published, is_archived, requires_prescription, category_id, updated_at")
        .order("name"),
      supabase.from("product_categories").select("id, slug, name, sort_order").order("sort_order").order("name"),
      supabase.from("product_stock").select("product_id, available, is_tracked"),
    ]);
    const failed = products.error ?? categories.error ?? stock.error;
    if (failed) {
      console.error(failed);
      setState((current) => ({ ...current, status: "failed" }));
    } else {
      const stockById = new Map(stock.data.map((row) => [row.product_id, row]));
      setState({
        status: "ready",
        products: products.data.map((product) => ({ ...product, stock: stockById.get(product.id) })),
        categories: categories.data,
      });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Quick switches straight from the list, for the things that change daily
  async function toggle(product, field) {
    setProblem("");
    const { error } = await supabase.from("products").update({ [field]: !product[field] }).eq("id", product.id);
    if (error) {
      console.error(error);
      setProblem(`Couldn't update ${product.name}. Try again.`);
    }
    load();
  }

  function select(id, on) {
    setSelected((current) => {
      const next = new Set(current);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  async function updateAll(products, values, outcome) {
    setProblem("");
    setSaving(true);
    const ids = products.map((p) => p.id);
    let failed = false;
    for (let i = 0; i < ids.length && !failed; i += BATCH) {
      const { error } = await supabase
        .from("products")
        .update(values)
        .in("id", ids.slice(i, i + BATCH));
      if (error) {
        console.error(error);
        failed = true;
      }
    }
    await load();
    setSaving(false);
    if (failed) {
      setProblem("Couldn't update all of those products. Check the list and try again.");
    } else {
      setSelected(new Set());
      notify(`${ids.length} ${ids.length === 1 ? "product" : "products"} ${outcome}`);
    }
  }

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.products.filter(
      (p) => (showArchived || !p.is_archived) && (!q || p.name.toLowerCase().includes(q))
    );
  }, [state.products, search, showArchived]);

  const selectable = shown.filter(canSelect);
  const picked = state.products.filter((p) => selected.has(p.id) && canSelect(p));
  const toShow = picked.filter((p) => canPublish(p) && !p.is_published);
  const toHide = picked.filter((p) => p.is_published);
  const toStock = picked.filter((p) => canSetStock(p) && !p.in_stock);
  const toUnstock = picked.filter((p) => canSetStock(p) && p.in_stock);
  const counted = picked.filter((p) => !canSetStock(p)).length;
  const prescription = picked.filter((p) => !canPublish(p)).length;

  const categoryName = (id) => state.categories.find((c) => c.id === id)?.name ?? "No category";
  const live = state.products.filter((p) => p.is_published).length;
  const current = state.products.filter((p) => !p.is_archived).length;

  return (
    <>
      <div className="staff-head">
        <h1>Products</h1>
        <Link to="/staff/products/new" className="staff-btn staff-btn--primary">
          Add a product
        </Link>
      </div>
      {state.status === "ready" && (
        <p className="staff-muted staff-intro">
          {live} of {current} showing on the website. Only products marked "On website" appear on
          the Products page.
        </p>
      )}

      <div className="staff-toolbar">
        <div className="staff-search">
          <label htmlFor="product-filter" className="visually-hidden">
            Find a product
          </label>
          <input
            id="product-filter"
            type="search"
            placeholder="Find a product"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        <label className="staff-check">
          <input type="checkbox" checked={showArchived} onChange={(event) => setShowArchived(event.target.checked)} />
          Show archived
        </label>
      </div>

      {problem && (
        <p role="alert" className="staff-error">
          {problem}
        </p>
      )}
      {state.status === "failed" && <LoadError onRetry={load} />}
      {state.status === "loading" && <p className="staff-muted">Loading…</p>}
      {state.status === "ready" && shown.length === 0 && (
        <Empty>
          {search ? "No products match that." : "No products yet. Add your first one and it'll appear here."}
        </Empty>
      )}

      {shown.length > 0 && (
        <div className="bulk-bar" role="group" aria-label="Change several products">
          <button
            type="button"
            className="staff-btn staff-btn--small"
            disabled={saving || selectable.every((p) => selected.has(p.id))}
            onClick={() => setSelected(new Set([...selected, ...selectable.map((p) => p.id)]))}
          >
            Select all
          </button>
          <button
            type="button"
            className="staff-btn staff-btn--small"
            disabled={saving || picked.length === 0}
            onClick={() => setSelected(new Set())}
          >
            Deselect all
          </button>
          <span className="staff-muted" aria-live="polite">
            {picked.length} selected
          </span>
          {picked.length > 0 && (
            <span className="bulk-bar__actions">
              <button
                type="button"
                className="staff-btn staff-btn--small staff-btn--primary"
                disabled={saving || toShow.length === 0}
                onClick={() => updateAll(toShow, { is_published: true }, "now on the website")}
              >
                Put on website
              </button>
              <button
                type="button"
                className="staff-btn staff-btn--small"
                disabled={saving || toHide.length === 0}
                onClick={() => updateAll(toHide, { is_published: false }, "taken off the website")}
              >
                Take off website
              </button>
              <button
                type="button"
                className="staff-btn staff-btn--small"
                disabled={saving || toStock.length === 0}
                onClick={() => updateAll(toStock, { in_stock: true }, "marked in stock")}
              >
                In stock
              </button>
              <button
                type="button"
                className="staff-btn staff-btn--small"
                disabled={saving || toUnstock.length === 0}
                onClick={() => updateAll(toUnstock, { in_stock: false }, "marked out of stock")}
              >
                Out of stock
              </button>
            </span>
          )}
          {(counted > 0 || prescription > 0) && (
            <p className="bulk-bar__note staff-muted">
              {prescription > 0 && `${prescription} prescription only, so not allowed on the website. `}
              {counted > 0 && `${counted} counted on the Stock page, so the In stock and Out of stock buttons leave ${counted === 1 ? "it" : "them"} alone.`}
            </p>
          )}
        </div>
      )}

      {shown.length > 0 && (
        <div className="staff-table-wrap">
          <table className="staff-table staff-table--cards">
            <thead>
              <tr>
                <th scope="col">Product</th>
                <th scope="col">Price</th>
                <th scope="col">In stock</th>
                <th scope="col">On website</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((p) => (
                <tr key={p.id}>
                  <td data-label="Product">
                    <div className="product-pick">
                      <label className="product-pick__box">
                        <span className="visually-hidden">Select {p.name}</span>
                        <input
                          type="checkbox"
                          checked={selected.has(p.id) && canSelect(p)}
                          disabled={saving || !canSelect(p)}
                          onChange={(event) => select(p.id, event.target.checked)}
                        />
                      </label>
                      <div>
                        <Link to={`/staff/products/${p.id}`} className="staff-table__link">
                          {p.name}
                        </Link>
                        <span className="staff-table__sub">
                          {categoryName(p.category_id)}
                          {p.requires_prescription && " · Prescription only"}
                          {p.is_archived && " · Archived"}
                        </span>
                      </div>
                    </div>
                  </td>
                  <td data-label="Price">{formatPrice(p.price) ?? <span className="staff-muted">Ask for price</span>}</td>
                  <td data-label="In stock">
                    {p.stock?.is_tracked ? (
                      // Counted stock decides this; link to the batches instead of a switch
                      <Link to={`/staff/inventory/${p.id}`} className="staff-link">
                        {p.stock.available > 0 ? `${p.stock.available} in stock` : "Out of stock"}
                      </Link>
                    ) : (
                      <Switch checked={p.in_stock} label={`${p.name} in stock`} onChange={() => toggle(p, "in_stock")} />
                    )}
                  </td>
                  <td data-label="On website">
                    {p.is_archived ? (
                      <span className="staff-muted">Archived</span>
                    ) : p.requires_prescription ? (
                      <span className="staff-muted" title="Prescription-only medicines can't be advertised to the public">
                        Not allowed
                      </span>
                    ) : (
                      <Switch
                        checked={p.is_published}
                        label={`${p.name} on website`}
                        onChange={() => toggle(p, "is_published")}
                      />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {state.status === "ready" && <CategoryManager categories={state.categories} onChanged={load} />}
    </>
  );
}

function Switch({ checked, label, onChange }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} className="switch" onClick={onChange}>
      <span className="switch__track" aria-hidden="true">
        <span className="switch__thumb" />
      </span>
      <span className="switch__text">{checked ? "Yes" : "No"}</span>
    </button>
  );
}
