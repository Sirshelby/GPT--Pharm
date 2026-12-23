import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";

import { formatPrice } from "../lib/catalogue.js";
import { supabase } from "../lib/supabase.js";
import { Empty, FilterTabs, LoadError, StatusBadge } from "./bits.jsx";
import { ORDER_STATUSES, statusLabel, timeAgo } from "./format.js";

const VIEWS = [
  { value: "open", label: "To do" },
  { value: "completed", label: "Completed" },
  { value: "cancelled", label: "Cancelled" },
  { value: "all", label: "All" },
];

export default function OrdersPage() {
  const [view, setView] = useState("open");
  const [state, setState] = useState({ status: "loading", orders: [] });
  const [switchedOn, setSwitchedOn] = useState(null);

  const load = useCallback(async () => {
    setState((current) => ({ ...current, status: "loading" }));
    let query = supabase
      .from("orders")
      .select("id, reference, status, fulfilment, full_name, subtotal, created_at")
      .order("created_at", { ascending: view === "open" })
      .limit(200);
    if (view === "open") query = query.not("status", "in", "(completed,cancelled)");
    else if (view !== "all") query = query.eq("status", view);

    const [orders, open] = await Promise.all([query, supabase.rpc("online_orders_open")]);
    if (orders.error) {
      console.error(orders.error);
      setState({ status: "failed", orders: [] });
      return;
    }
    setSwitchedOn(open.data === true);
    setState({ status: "ready", orders: orders.data });
  }, [view]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <>
      <div className="staff-head">
        <h1>Website orders</h1>
        <button type="button" className="staff-btn staff-btn--small" onClick={load}>
          Refresh
        </button>
      </div>

      {switchedOn === false && (
        <p className="staff-note">
          Online ordering is switched off, so customers can't place orders. An admin can switch it on under
          Settings once the pharmacy holds a PCN licence for online sales.
        </p>
      )}

      <div className="staff-toolbar">
        <FilterTabs label="Show" value={view} onChange={setView} options={VIEWS} />
      </div>

      {state.status === "failed" && <LoadError onRetry={load} />}
      {state.status === "loading" && state.orders.length === 0 && <p className="staff-muted">Loading…</p>}
      {state.status === "ready" && state.orders.length === 0 && (
        <Empty>{view === "open" ? "No orders waiting." : "Nothing here."}</Empty>
      )}

      {state.orders.length > 0 && (
        <div className="staff-table-wrap">
          <table className="staff-table staff-table--cards">
            <thead>
              <tr>
                <th scope="col">Order</th>
                <th scope="col">Customer</th>
                <th scope="col">Getting it by</th>
                <th scope="col">Total</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {state.orders.map((order) => (
                <tr key={order.id}>
                  <td>
                    <Link to={`/staff/orders/${order.id}`} className="staff-table__link">
                      {order.reference}
                    </Link>
                    <span className="staff-table__sub">{timeAgo(order.created_at)}</span>
                  </td>
                  <td data-label="Customer">{order.full_name}</td>
                  <td data-label="Getting it by">{order.fulfilment === "delivery" ? "Delivery" : "Collection"}</td>
                  <td data-label="Total">{formatPrice(order.subtotal)}</td>
                  <td data-label="Status">
                    <StatusBadge status={order.status} label={statusLabel(ORDER_STATUSES, order.status)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
