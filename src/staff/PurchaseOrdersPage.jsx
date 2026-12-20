import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";

import { formatPrice } from "../lib/catalogue.js";
import { supabase } from "../lib/supabase.js";
import { Empty, FilterTabs, LoadError, Modal, StatusBadge } from "./bits.jsx";
import { formatDate } from "./format.js";
import { LAGOS_TODAY } from "./inventory.js";
import { FINISHED_STATUSES, isOverdue, OPEN_STATUSES, ORDER_STATUSES, orderTotal } from "./purchasing.js";
import { useStaff } from "./session.jsx";

const FINISHED_LIMIT = 100;

export default function PurchaseOrdersPage() {
  const { can } = useStaff();
  const [state, setState] = useState({ status: "loading", orders: [] });
  const [view, setView] = useState("open");
  const [starting, setStarting] = useState(false);

  const load = useCallback(async () => {
    // Open orders and drafts are always few; finished ones only need the latest
    const [current, finished] = await Promise.all([
      supabase
        .from("purchase_orders")
        .select("*, supplier:suppliers(name), lines:purchase_order_lines(quantity_ordered, quantity_received, unit_cost)")
        .not("status", "in", `(${FINISHED_STATUSES.join(",")})`)
        .order("created_at", { ascending: false }),
      supabase
        .from("purchase_orders")
        .select("*, supplier:suppliers(name), lines:purchase_order_lines(quantity_ordered, quantity_received, unit_cost)")
        .in("status", FINISHED_STATUSES)
        .order("finished_at", { ascending: false })
        .limit(FINISHED_LIMIT),
    ]);
    const failed = current.error ?? finished.error;
    if (failed) {
      console.error(failed);
      setState((state) => ({ ...state, status: "failed" }));
      return;
    }
    setState({ status: "ready", orders: [...current.data, ...finished.data] });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const groups = useMemo(
    () => ({
      open: state.orders.filter((order) => OPEN_STATUSES.includes(order.status)),
      draft: state.orders.filter((order) => order.status === "draft"),
      finished: state.orders.filter((order) => FINISHED_STATUSES.includes(order.status)),
    }),
    [state.orders],
  );

  const shown = groups[view];
  const today = LAGOS_TODAY();

  return (
    <>
      <div className="staff-head">
        <h1>Purchase orders</h1>
        {can("purchasing.manage") && (
          <button type="button" className="staff-btn staff-btn--primary" onClick={() => setStarting(true)}>
            New order
          </button>
        )}
      </div>

      <div className="staff-toolbar">
        <FilterTabs
          value={view}
          onChange={setView}
          label="Show"
          options={[
            { value: "open", label: "Awaiting delivery", count: groups.open.length },
            { value: "draft", label: "Drafts", count: groups.draft.length },
            { value: "finished", label: "Finished" },
          ]}
        />
      </div>

      {state.status === "loading" && <p className="staff-muted" aria-busy="true">Loading…</p>}
      {state.status === "failed" && <LoadError onRetry={load} />}
      {state.status === "ready" && shown.length === 0 && (
        <Empty>
          {view === "open"
            ? "Nothing on its way. Placed orders show here until everything has arrived."
            : view === "draft"
              ? "No drafts."
              : "No finished orders yet."}
        </Empty>
      )}

      {state.status === "ready" && shown.length > 0 && (
        <div className="staff-table-wrap">
          <table className="staff-table staff-table--cards">
            <thead>
              <tr>
                <th scope="col">Order</th>
                <th scope="col">Supplier</th>
                <th scope="col">Items</th>
                <th scope="col">Value</th>
                <th scope="col">{view === "finished" ? "Finished" : "Expected"}</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((order) => {
                const { total } = orderTotal(order.lines);
                const late = isOverdue(order, today);
                return (
                  <tr key={order.id}>
                    <td>
                      <Link to={`/staff/purchase-orders/${order.id}`} className="staff-table__link">
                        {order.reference}
                      </Link>
                      <span className="staff-table__sub">Started {formatDate(order.created_at)}</span>
                    </td>
                    <td data-label="Supplier">{order.supplier?.name}</td>
                    <td data-label="Items">{order.lines.length}</td>
                    <td data-label="Value">{total > 0 ? formatPrice(total) : "—"}</td>
                    <td data-label={view === "finished" ? "Finished" : "Expected"}>
                      {view === "finished"
                        ? formatDate(order.finished_at ?? order.updated_at)
                        : order.expected_on
                          ? formatDate(order.expected_on)
                          : "—"}
                      {late && <span className="staff-table__sub stock-danger">Overdue</span>}
                    </td>
                    <td data-label="Status">
                      <StatusBadge status={`po-${order.status}`} label={ORDER_STATUSES[order.status]} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={starting} title="New purchase order" onClose={() => setStarting(false)}>
        <NewOrderForm />
      </Modal>
    </>
  );
}

function NewOrderForm() {
  const navigate = useNavigate();
  const [suppliers, setSuppliers] = useState(null);
  const [supplierId, setSupplierId] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  useEffect(() => {
    supabase
      .from("suppliers")
      .select("id, name")
      .eq("is_active", true)
      .order("name")
      .then(({ data }) => setSuppliers(data ?? []));
  }, []);

  async function start(event) {
    event.preventDefault();
    setBusy(true);
    setProblem("");
    const { data, error } = await supabase.from("purchase_orders").insert({ supplier_id: supplierId }).select("id").single();
    if (error) {
      console.error(error);
      setBusy(false);
      setProblem("The order couldn't be started. Check your connection and try again.");
      return;
    }
    navigate(`/staff/purchase-orders/${data.id}`);
  }

  if (suppliers == null) return <p className="staff-muted" aria-busy="true">Loading…</p>;
  if (suppliers.length === 0)
    return (
      <p>
        Add a supplier first. <Link to="/staff/suppliers">Go to suppliers</Link>
      </p>
    );

  return (
    <form className="staff-form" onSubmit={start}>
      <label className="staff-field">
        <span>Supplier</span>
        <select value={supplierId} onChange={(event) => setSupplierId(event.target.value)} required autoFocus>
          <option value="">Choose a supplier</option>
          {suppliers.map((supplier) => (
            <option key={supplier.id} value={supplier.id}>
              {supplier.name}
            </option>
          ))}
        </select>
      </label>
      {problem && (
        <p role="alert" className="staff-error">
          {problem}
        </p>
      )}
      <div className="staff-form__actions">
        <button type="submit" className="staff-btn staff-btn--primary" disabled={busy}>
          {busy ? "Starting…" : "Start the order"}
        </button>
      </div>
    </form>
  );
}
