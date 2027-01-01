import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router";

import { supabase } from "../lib/supabase.js";
import { Empty, FilterTabs, LoadError, Modal } from "./bits.jsx";
import { formatDate } from "./format.js";
import { expiryLabel, LAGOS_TODAY, stockState } from "./inventory.js";
import { stockText } from "./packs.js";
import ReceiveStockForm from "./ReceiveStockForm.jsx";
import { useStaff } from "./session.jsx";
import { useToast } from "./toast.jsx";

export default function InventoryPage() {
  const { can } = useStaff();
  const notify = useToast();
  const [state, setState] = useState({ status: "loading", products: [], alerts: [] });
  const [view, setView] = useState("attention");
  const [search, setSearch] = useState("");
  const [receiving, setReceiving] = useState(false);

  const load = useCallback(async () => {
    const [products, stock, alerts] = await Promise.all([
      supabase
        .from("products")
        .select("id, name, strength, dosage_form, barcode, sku, reorder_level, units_per_pack, unit_name")
        .eq("is_archived", false)
        .order("name"),
      supabase.from("product_stock").select("*"),
      supabase.from("stock_alerts").select("kind, product_id, batch_id, expiry_date"),
    ]);
    const failed = products.error ?? stock.error ?? alerts.error;
    if (failed) {
      console.error(failed);
      setState((current) => ({ ...current, status: "failed" }));
      return;
    }
    const stockById = new Map(stock.data.map((row) => [row.product_id, row]));
    setState({
      status: "ready",
      products: products.data.map((product) => ({ ...product, stock: stockById.get(product.id) })),
      alerts: alerts.data,
    });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const flagged = useMemo(() => new Set(state.alerts.map((alert) => alert.product_id)), [state.alerts]);

  const views = [
    { value: "attention", label: "Needs attention", count: flagged.size },
    { value: "all", label: "All products" },
    { value: "untracked", label: "Not counted yet", count: state.products.filter((p) => !p.stock?.is_tracked).length },
  ];

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.products.filter((product) => {
      if (view === "attention" && !flagged.has(product.id)) return false;
      if (view === "untracked" && product.stock?.is_tracked) return false;
      if (!q) return true;
      // A scanned barcode is an exact match; anything else searches the name
      return product.barcode === q || product.sku?.toLowerCase() === q || product.name.toLowerCase().includes(q);
    });
  }, [state.products, flagged, view, search]);

  const today = LAGOS_TODAY();

  return (
    <>
      <div className="staff-head">
        <h1>Stock</h1>
        {can("inventory.receive") && (
          <button type="button" className="staff-btn staff-btn--primary" onClick={() => setReceiving(true)}>
            Receive stock
          </button>
        )}
      </div>

      {state.status === "ready" && <StockSummary alerts={state.alerts} />}

      <div className="staff-toolbar">
        <FilterTabs value={view} onChange={setView} options={views} label="Show" />
        <div className="staff-search">
          <label htmlFor="stock-search" className="visually-hidden">
            Find a product or scan a barcode
          </label>
          <input
            id="stock-search"
            type="search"
            placeholder="Find a product or scan a barcode"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
      </div>

      {state.status === "loading" && <p className="staff-muted" aria-busy="true">Loading…</p>}
      {state.status === "failed" && <LoadError onRetry={load} />}
      {state.status === "ready" && shown.length === 0 && (
        <Empty>
          {search
            ? "Nothing matches that."
            : view === "attention"
              ? "Nothing needs attention. Stock levels and expiry dates all look fine."
              : "No products here."}
        </Empty>
      )}

      {state.status === "ready" && shown.length > 0 && (
        <div className="staff-table-wrap">
          <table className="staff-table staff-table--cards">
            <thead>
              <tr>
                <th scope="col">Product</th>
                <th scope="col">Available</th>
                <th scope="col">Reorder at</th>
                <th scope="col">Next expiry</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((product) => {
                const status = stockState(product.stock, product.reorder_level * product.units_per_pack);
                const next = product.stock?.next_expiry;
                const warning = next && expiryLabel(next, today);
                const expiredOnShelf = product.stock?.expired > 0;
                return (
                  <tr key={product.id}>
                    <td>
                      <Link to={`/staff/inventory/${product.id}`} className="staff-table__link">
                        {product.name}
                      </Link>
                      {(product.strength || product.dosage_form) && (
                        <span className="staff-table__sub">
                          {[product.strength, product.dosage_form].filter(Boolean).join(" · ")}
                        </span>
                      )}
                    </td>
                    <td data-label="Available">{product.stock?.is_tracked ? stockText(product.stock.available, product) : "—"}</td>
                    <td data-label="Reorder at">{product.reorder_level ? stockText(product.reorder_level * product.units_per_pack, product) : "—"}</td>
                    <td data-label="Next expiry">
                      {next ? formatDate(next) : "—"}
                      {warning && <span className="staff-table__sub stock-warning">{warning}</span>}
                      {expiredOnShelf && (
                        <span className="staff-table__sub stock-danger">{stockText(product.stock.expired, product)} expired on the shelf</span>
                      )}
                    </td>
                    <td data-label="Status">
                      <span className={`stock-state stock-state--${status.key}`}>{status.label}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={receiving} title="Receive stock" onClose={() => setReceiving(false)}>
        <ReceiveStockForm
          products={state.products}
          onDone={(message) => {
            setReceiving(false);
            notify(message);
            load();
            window.dispatchEvent(new Event("staff:changed"));
          }}
        />
      </Modal>
    </>
  );
}

function StockSummary({ alerts }) {
  const count = (kind) => new Set(alerts.filter((a) => a.kind === kind).map((a) => a.batch_id ?? a.product_id)).size;
  const tiles = [
    { kind: "out_of_stock", label: "Out of stock" },
    { kind: "low_stock", label: "Low stock" },
    { kind: "expiring", label: "Batches expiring within 90 days" },
    { kind: "expired", label: "Expired batches still on the shelf" },
  ];
  return (
    <ul className="stat-tiles">
      {tiles.map((tile) => (
        <li key={tile.kind} className={`stat-tile stat-tile--${tile.kind}`}>
          <span className="stat-tile__value">{count(tile.kind)}</span>
          <span className="stat-tile__label">{tile.label}</span>
        </li>
      ))}
    </ul>
  );
}
