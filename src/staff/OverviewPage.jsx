import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";

import { formatPrice } from "../lib/catalogue.js";
import { supabase } from "../lib/supabase.js";
import { LoadError } from "./bits.jsx";
import { formatDate } from "./format.js";
import { LAGOS_TODAY } from "./inventory.js";
import { barHeights, rangeFor, shiftDay, sumBy } from "./reports.js";
import { useStaff } from "./session.jsx";

const CHART_DAYS = 14;
const weekday = new Intl.DateTimeFormat("en-NG", { weekday: "short", timeZone: "UTC" });

// The manager's first screen: how today is going, the last two weeks, and
// what needs someone's attention.
export default function OverviewPage() {
  const { can } = useStaff();
  const canSeePrescriptions = can("prescriptions.view");
  const canSeeOrders = can("purchasing.manage") || can("inventory.receive");
  const [state, setState] = useState({ status: "loading" });

  const load = useCallback(async () => {
    const today = LAGOS_TODAY();
    const [monthFrom] = rangeFor("month", today);
    const [days, month, alerts, waiting, late] = await Promise.all([
      supabase.rpc("report_sales", { from_date: shiftDay(today, -(CHART_DAYS - 1)), to_date: today }),
      supabase.rpc("report_sales", { from_date: monthFrom, to_date: today }),
      supabase.from("stock_alerts").select("kind, expiry_date"),
      canSeePrescriptions
        ? supabase
            .from("prescription_requests")
            .select("id", { count: "exact", head: true })
            .eq("review", "pending")
            .in("status", ["received", "reviewing"])
        : { count: null },
      canSeeOrders
        ? supabase
            .from("purchase_orders")
            .select("id", { count: "exact", head: true })
            .in("status", ["ordered", "part_received"])
            .lt("expected_on", today)
        : { count: null },
    ]);
    const failed = days.error ?? month.error ?? alerts.error ?? waiting.error ?? late.error;
    if (failed) {
      console.error(failed);
      setState({ status: "failed" });
      return;
    }
    const soon = shiftDay(today, 30);
    const count = (test) => alerts.data.filter(test).length;
    setState({
      status: "ready",
      days: days.data,
      month: month.data,
      attention: [
        { label: "Prescriptions waiting for a pharmacist", count: waiting.count, to: "/staff/prescriptions?view=check" },
        { label: "Products out of stock", count: count((a) => a.kind === "out_of_stock"), to: "/staff/inventory", tone: "danger" },
        { label: "Products running low", count: count((a) => a.kind === "low_stock"), to: "/staff/inventory" },
        { label: "Batches expiring within 30 days", count: count((a) => a.kind === "expiring" && a.expiry_date <= soon), to: "/staff/inventory" },
        { label: "Expired batches still in stock", count: count((a) => a.kind === "expired"), to: "/staff/inventory", tone: "danger" },
        { label: "Late deliveries", count: late.count, to: "/staff/purchase-orders" },
      ].filter((item) => item.count != null),
    });
  }, [canSeePrescriptions, canSeeOrders]);

  useEffect(() => {
    load();
  }, [load]);

  if (state.status === "loading") return <p className="staff-muted" aria-busy="true">Loading…</p>;
  if (state.status === "failed") return <LoadError onRetry={load} />;

  const today = state.days[state.days.length - 1];
  const yesterday = state.days[state.days.length - 2];
  const needed = state.attention.filter((item) => item.count > 0);

  return (
    <>
      <div className="staff-head">
        <h1>Overview</h1>
        <Link to="/staff/reports" className="staff-btn">
          All reports
        </Link>
      </div>

      <ul className="stat-tiles">
        <li className="stat-tile">
          <span className="stat-tile__value">{formatPrice(today.net)}</span>
          <span className="stat-tile__label">Taken today, after refunds</span>
        </li>
        <li className="stat-tile">
          <span className="stat-tile__value">{today.sales}</span>
          <span className="stat-tile__label">
            Sales today{today.dispensed > 0 && `, ${today.dispensed} dispensed`}
          </span>
        </li>
        <li className="stat-tile">
          <span className="stat-tile__value">{formatPrice(yesterday.net)}</span>
          <span className="stat-tile__label">Yesterday</span>
        </li>
        <li className="stat-tile">
          <span className="stat-tile__value">{formatPrice(sumBy(state.month, "net"))}</span>
          <span className="stat-tile__label">This month so far</span>
        </li>
      </ul>

      <div className="overview">
        <section className="panel">
          <h2>Last {CHART_DAYS} days</h2>
          <p className="staff-muted">Money taken each day, after refunds.</p>
          <TakingsChart days={state.days} />
        </section>

        <section className="panel">
          <h2>Needs attention</h2>
          {needed.length === 0 ? (
            <p className="staff-muted">Nothing right now.</p>
          ) : (
            <ul className="attention">
              {needed.map((item) => (
                <li key={item.label}>
                  <Link to={item.to} className={`attention__item${item.tone ? ` attention__item--${item.tone}` : ""}`}>
                    <span className="attention__count">{item.count}</span>
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}

// One bar per day. The figures are also in the table under "Takings by
// day" on the reports page; here each bar says its own amount on hover or
// focus.
function TakingsChart({ days }) {
  const [active, setActive] = useState(null);
  const heights = barHeights(days);
  const best = days.reduce((top, day) => Math.max(top, Number(day.net)), 0);

  if (best === 0) return <p className="staff-muted">No sales in the last {days.length} days.</p>;

  return (
    <figure className="bars">
      <div className="bars__plot" onMouseLeave={() => setActive(null)}>
        <span className="bars__scale" aria-hidden="true">
          {formatPrice(best)}
        </span>
        {days.map((day, index) => (
          <button
            key={day.day}
            type="button"
            className="bars__slot"
            aria-label={`${formatDate(day.day)}: ${formatPrice(day.net)} from ${day.sales} sale${day.sales === 1 ? "" : "s"}`}
            onMouseEnter={() => setActive(index)}
            onFocus={() => setActive(index)}
            onBlur={() => setActive(null)}
          >
            <span className="bars__bar" style={{ height: `${Math.max(heights[index] * 100, Number(day.net) > 0 ? 2 : 0)}%` }} />
            {active === index && (
              <span className="bars__tip" role="presentation">
                <strong>{formatPrice(day.net)}</strong>
                {formatDate(day.day)} · {day.sales} sale{day.sales === 1 ? "" : "s"}
              </span>
            )}
          </button>
        ))}
      </div>
      <div className="bars__axis" aria-hidden="true">
        {days.map((day, index) => (
          <span key={day.day}>{index % 2 === days.length % 2 ? "" : weekday.format(new Date(`${day.day}T12:00:00Z`))}</span>
        ))}
      </div>
    </figure>
  );
}
