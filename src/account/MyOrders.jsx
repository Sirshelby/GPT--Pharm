import { useCallback, useEffect, useState } from "react";

import { formatPrice } from "../lib/catalogue.js";
import { customerClient, friendlyError } from "../lib/supabase.js";

const dateFormat = new Intl.DateTimeFormat("en-NG", { day: "numeric", month: "short", year: "numeric" });

export function orderStatusLabel(order) {
  switch (order.status) {
    case "placed":
      return "Received";
    case "confirmed":
      return "Confirmed";
    case "ready":
      return order.fulfilment === "delivery" ? "Packed" : "Ready to collect";
    case "out_for_delivery":
      return "On its way";
    case "completed":
      return order.fulfilment === "delivery" ? "Delivered" : "Collected";
    default:
      return "Cancelled";
  }
}

// Hidden for customers who have never ordered, which is everyone until
// online orders are switched on
export default function MyOrders() {
  const [orders, setOrders] = useState([]);
  const [problem, setProblem] = useState("");

  const load = useCallback(async () => {
    const { data, error } = await customerClient
      .from("orders")
      .select("id, reference, status, fulfilment, subtotal, cancel_reason, created_at, items:order_items(product_name, quantity)")
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) console.error("Couldn't load orders:", error);
    setOrders(data ?? []);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function cancel(order) {
    if (!window.confirm(`Cancel order ${order.reference}?`)) return;
    setProblem("");
    const { error } = await customerClient.rpc("cancel_my_order", { order_id: order.id });
    if (error) setProblem(friendlyError(error, "We couldn't cancel it just now. Please call us."));
    load();
  }

  if (orders.length === 0) return null;

  return (
    <section className="account-card account-grid__wide" aria-labelledby="account-orders">
      <h2 id="account-orders" className="account-heading">Your orders</h2>
      {problem && <p className="form-alert">{problem}</p>}
      <ul className="account-rx">
        {orders.map((order) => (
          <li key={order.id} className="account-rx__item">
            <div>
              <p className="account-rx__ref">{order.reference}</p>
              <p className="account-muted">
                {order.items.map((item) => `${item.quantity} × ${item.product_name}`).join(", ")}
              </p>
              <p className="account-muted">
                {formatPrice(order.subtotal)}, {order.fulfilment === "delivery" ? "delivery" : "collection"},{" "}
                {dateFormat.format(new Date(order.created_at))}
              </p>
            </div>
            <div className="account-rx__state">
              <span className={`account-status account-status--${order.status}`}>{orderStatusLabel(order)}</span>
              {["placed", "confirmed"].includes(order.status) && (
                <p>
                  <button type="button" className="text-link account-link-button" onClick={() => cancel(order)}>
                    Cancel
                  </button>
                </p>
              )}
            </div>
            {order.status === "cancelled" && order.cancel_reason && (
              <p className="account-rx__note">{order.cancel_reason}</p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
