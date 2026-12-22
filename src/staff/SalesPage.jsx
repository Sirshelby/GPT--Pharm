import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router";

import { formatPrice } from "../lib/catalogue.js";
import { supabase } from "../lib/supabase.js";
import { Empty, LoadError, StatusBadge } from "./bits.jsx";
import { formatDate } from "./format.js";
import { LAGOS_TODAY } from "./inventory.js";
import { useStaff } from "./session.jsx";
import { PAYMENT_METHODS, SALE_STATUSES } from "./till.js";

const timeOnly = new Intl.DateTimeFormat("en-NG", { hour: "numeric", minute: "2-digit", timeZone: "Africa/Lagos" });

// One day's sales, for checking the till at closing time. Managers see
// everyone's; cashiers and pharmacists see the sales they rang up.
export default function SalesPage() {
  const { can } = useStaff();
  const seesEveryone = can("sales.refund") || can("reports.view");
  const [day, setDay] = useState(LAGOS_TODAY());
  const [state, setState] = useState({ status: "loading", sales: [], refunds: [], staff: new Map() });

  const load = useCallback(async () => {
    setState((current) => ({ ...current, status: "loading" }));
    // The day in Lagos time, which never changes for daylight saving
    const from = `${day}T00:00:00+01:00`;
    const to = new Date(Date.parse(from) + 86_400_000).toISOString();
    const [sales, refunds, staff] = await Promise.all([
      supabase
        .from("sales")
        .select("id, reference, created_at, total, payment_method, status, sold_by, items:sale_items(quantity)")
        .gte("created_at", from)
        .lt("created_at", to)
        .order("created_at", { ascending: false }),
      supabase.from("refunds").select("id, amount, method").gte("created_at", from).lt("created_at", to),
      supabase.from("staff_members").select("user_id, full_name"),
    ]);
    const failed = sales.error ?? refunds.error ?? staff.error;
    if (failed) {
      console.error(failed);
      setState((current) => ({ ...current, status: "failed" }));
      return;
    }
    setState({
      status: "ready",
      sales: sales.data,
      refunds: refunds.data,
      staff: new Map(staff.data.map((member) => [member.user_id, member.full_name])),
    });
  }, [day]);

  useEffect(() => {
    load();
  }, [load]);

  // What should be in the drawer and the bank: money taken less money given back
  const takings = useMemo(() => {
    const byMethod = Object.fromEntries(Object.keys(PAYMENT_METHODS).map((method) => [method, 0]));
    for (const sale of state.sales) byMethod[sale.payment_method] += Number(sale.total);
    for (const refund of state.refunds) byMethod[refund.method] -= Number(refund.amount);
    const net = Object.values(byMethod).reduce((sum, value) => sum + value, 0);
    return { byMethod, net, refunded: state.refunds.reduce((sum, refund) => sum + Number(refund.amount), 0) };
  }, [state.sales, state.refunds]);

  return (
    <>
      <div className="staff-head">
        <h1>Sales</h1>
        {can("sales.create") && (
          <Link to="/staff/till" className="staff-btn staff-btn--primary">
            Open the till
          </Link>
        )}
      </div>

      <div className="staff-toolbar">
        <label className="staff-field staff-field--inline">
          <span>Day</span>
          <input type="date" value={day} max={LAGOS_TODAY()} onChange={(event) => event.target.value && setDay(event.target.value)} />
        </label>
        {!seesEveryone && <p className="staff-muted">Showing the sales you rang up.</p>}
      </div>

      {state.status === "failed" && <LoadError onRetry={load} />}
      {state.status === "loading" && <p className="staff-muted" aria-busy="true">Loading…</p>}

      {state.status === "ready" && (
        <>
          <ul className="stat-tiles">
            <li className="stat-tile">
              <span className="stat-tile__value">{state.sales.length}</span>
              <span className="stat-tile__label">Sales</span>
            </li>
            <li className="stat-tile">
              <span className="stat-tile__value">{formatPrice(takings.net)}</span>
              <span className="stat-tile__label">Taken, after refunds</span>
            </li>
            {Object.entries(PAYMENT_METHODS).map(([method, label]) => (
              <li key={method} className="stat-tile">
                <span className="stat-tile__value">{formatPrice(takings.byMethod[method])}</span>
                <span className="stat-tile__label">{label}</span>
              </li>
            ))}
            {takings.refunded > 0 && (
              <li className="stat-tile">
                <span className="stat-tile__value">{formatPrice(takings.refunded)}</span>
                <span className="stat-tile__label">Refunded</span>
              </li>
            )}
          </ul>

          {state.sales.length === 0 ? (
            <Empty>No sales on {formatDate(day)}.</Empty>
          ) : (
            <div className="staff-table-wrap">
              <table className="staff-table staff-table--cards">
                <thead>
                  <tr>
                    <th scope="col">Receipt</th>
                    <th scope="col">Items</th>
                    <th scope="col">Paid by</th>
                    {seesEveryone && <th scope="col">Served by</th>}
                    <th scope="col">Total</th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {state.sales.map((sale) => (
                    <tr key={sale.id}>
                      <td>
                        <Link to={`/staff/sales/${sale.id}`} className="staff-table__link">
                          {sale.reference}
                        </Link>
                        <span className="staff-table__sub">{timeOnly.format(new Date(sale.created_at))}</span>
                      </td>
                      <td data-label="Items">{sale.items.reduce((sum, item) => sum + item.quantity, 0)}</td>
                      <td data-label="Paid by">{PAYMENT_METHODS[sale.payment_method]}</td>
                      {seesEveryone && <td data-label="Served by">{state.staff.get(sale.sold_by) ?? "—"}</td>}
                      <td data-label="Total">{formatPrice(sale.total)}</td>
                      <td data-label="Status">
                        <StatusBadge status={`sale-${sale.status}`} label={SALE_STATUSES[sale.status]} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </>
  );
}
