import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";

import { business } from "../content/site.js";
import { formatPrice } from "../lib/catalogue.js";
import { supabase } from "../lib/supabase.js";
import { Empty, FilterTabs, LoadError } from "./bits.jsx";
import { downloadCsv } from "./csv.js";
import { formatDate } from "./format.js";
import { LAGOS_TODAY } from "./inventory.js";
import { stockText } from "./packs.js";
import { marginPercent, RANGES, rangeFor, sumBy } from "./reports.js";

const money = (value) => (value == null ? "—" : formatPrice(value));
const percent = (value) => (value == null ? "—" : `${value}%`);
const number = (value) => Number(value).toLocaleString("en-NG");
// Quantities come back in tablets. The page shows packs and loose tablets;
// the spreadsheet and the totals use packs, so 6 of a 12-pack is 0.5.
const packs = (r, pieces) => Math.round((pieces / (r.units_per_pack ?? 1)) * 100) / 100;
const shortDay = new Intl.DateTimeFormat("en-NG", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

// Each report: the function that produces it, and its columns. A column's
// value is what goes in the spreadsheet; show formats it for the page, and
// total says how to add the column up.
const REPORTS = {
  sales: {
    label: "Takings by day",
    rpc: "report_sales",
    empty: "No sales in this period.",
    note: "Net is takings less refunds given that day. Cost is what the stock sold cost, from the prices recorded when it was received.",
    columns: [
      { label: "Day", value: (r) => r.day, show: (r) => <span className="nowrap">{shortDay.format(new Date(`${r.day}T12:00:00Z`))}</span> },
      { label: "Sales", value: (r) => r.sales, show: (r) => number(r.sales), total: "count" },
      { label: "Discounts", value: (r) => Number(r.discounts), show: (r) => money(r.discounts), total: "money" },
      { label: "Takings", value: (r) => Number(r.takings), show: (r) => money(r.takings), total: "money" },
      { label: "Refunds", value: (r) => Number(r.refunds), show: (r) => money(r.refunds), total: "money" },
      { label: "Net", value: (r) => Number(r.net), show: (r) => money(r.net), total: "money", strong: true },
      { label: "Cash", value: (r) => Number(r.cash), show: (r) => money(r.cash), total: "money" },
      { label: "Card", value: (r) => Number(r.card), show: (r) => money(r.card), total: "money" },
      { label: "Transfer", value: (r) => Number(r.transfer), show: (r) => money(r.transfer), total: "money" },
      { label: "VAT", value: (r) => Number(r.vat), show: (r) => money(r.vat), total: "money" },
      { label: "Cost of goods", value: (r) => Number(r.cost), show: (r) => money(r.cost), total: "money" },
      { label: "Prescriptions", value: (r) => r.dispensed, show: (r) => number(r.dispensed), total: "count" },
    ],
    hasData: (rows) => rows.some((r) => r.sales > 0 || Number(r.refunds) > 0),
    warning: (rows) => {
      const uncosted = rows.reduce((sum, r) => sum + r.uncosted_items, 0);
      return uncosted > 0
        ? `${number(uncosted)} item${uncosted === 1 ? "" : "s"} sold had no cost price recorded, so cost of goods is understated.`
        : null;
    },
  },
  products: {
    label: "Products",
    rpc: "report_products",
    empty: "Nothing sold in this period.",
    note: "Best sellers first, by money taken after discounts and refunds.",
    columns: [
      { label: "Product", value: (r) => r.product_name, show: (r) => r.product_name },
      { label: "Packs sold", value: (r) => packs(r, r.quantity), show: (r) => stockText(r.quantity, r), total: "count" },
      { label: "Of which dispensed", value: (r) => packs(r, r.dispensed), show: (r) => stockText(r.dispensed, r), total: "count" },
      { label: "Revenue", value: (r) => Number(r.revenue), show: (r) => money(r.revenue), total: "money", strong: true },
      { label: "Cost", value: (r) => Number(r.cost), show: (r) => money(r.cost), total: "money" },
      {
        label: "Margin",
        value: (r) => (r.uncosted > 0 ? null : marginPercent(r.revenue, r.cost)),
        show: (r) => (r.uncosted > 0 ? "No cost price" : percent(marginPercent(r.revenue, r.cost))),
      },
    ],
    hasData: (rows) => rows.length > 0,
  },
  stock: {
    label: "Stock value",
    rpc: "report_stock_value",
    noRange: true,
    empty: "No sellable stock recorded yet.",
    note: "Sellable stock on hand today: in date, not on hold or recalled.",
    columns: [
      { label: "Product", value: (r) => r.product_name, show: (r) => r.product_name },
      { label: "In stock", value: (r) => packs(r, r.available), show: (r) => stockText(r.available, r), total: "count" },
      { label: "Value at cost", value: (r) => Number(r.cost_value), show: (r) => money(r.cost_value), total: "money", strong: true },
      { label: "Value at shelf price", value: (r) => (r.retail_value == null ? null : Number(r.retail_value)), show: (r) => money(r.retail_value), total: "money" },
      { label: "Next expiry", value: (r) => r.next_expiry, show: (r) => formatDate(r.next_expiry) },
    ],
    hasData: (rows) => rows.length > 0,
    warning: (rows) => {
      const uncosted = rows.filter((r) => r.uncosted > 0).length;
      return uncosted > 0
        ? `${uncosted} product${uncosted === 1 ? " has" : "s have"} stock with no cost price, valued at nothing. Record cost prices when receiving stock.`
        : null;
    },
  },
  staff: {
    label: "Staff",
    rpc: "report_staff",
    empty: "No activity in this period.",
    note: "Sales rung up, refunds given, prescriptions checked and dispensed by each person.",
    columns: [
      { label: "Name", value: (r) => r.full_name, show: (r) => r.full_name },
      { label: "Sales", value: (r) => r.sales, show: (r) => number(r.sales), total: "count" },
      { label: "Takings", value: (r) => Number(r.takings), show: (r) => money(r.takings), total: "money", strong: true },
      { label: "Refunds given", value: (r) => r.refunds, show: (r) => number(r.refunds), total: "count" },
      { label: "Refunded", value: (r) => Number(r.refunded), show: (r) => money(r.refunded), total: "money" },
      { label: "Prescriptions approved", value: (r) => r.approved, show: (r) => number(r.approved), total: "count" },
      { label: "Rejected", value: (r) => r.rejected, show: (r) => number(r.rejected), total: "count" },
      { label: "Dispensed", value: (r) => r.dispensings, show: (r) => number(r.dispensings), total: "count" },
    ],
    hasData: (rows) => rows.length > 0,
  },
};

export default function ReportsPage() {
  const [params, setParams] = useSearchParams();
  const kind = REPORTS[params.get("report")] ? params.get("report") : "sales";
  const preset = RANGES[params.get("range")] ? params.get("range") : params.get("from") ? "custom" : "month";
  const [from, to] =
    preset === "custom" ? [params.get("from"), params.get("to") ?? LAGOS_TODAY()] : rangeFor(preset);
  const report = REPORTS[kind];
  const [state, setState] = useState({ status: "loading", rows: [] });

  const load = useCallback(async () => {
    setState((current) => ({ ...current, status: "loading" }));
    const { data, error } = await supabase.rpc(report.rpc, report.noRange ? {} : { from_date: from, to_date: to });
    if (error) {
      console.error(error);
      setState({ status: "failed", rows: [], message: error.code?.startsWith("PT") ? error.message : null });
      return;
    }
    // The product reports count in tablets, so they need the pack sizes
    if (data.some((row) => row.product_id)) {
      const sizes = await supabase.from("products").select("id, units_per_pack, unit_name").gt("units_per_pack", 1);
      if (sizes.error) {
        console.error(sizes.error);
        setState({ status: "failed", rows: [], message: null });
        return;
      }
      const byId = new Map(sizes.data.map(({ id, ...size }) => [id, size]));
      setState({ status: "ready", rows: data.map((row) => ({ ...row, ...byId.get(row.product_id) })) });
      return;
    }
    setState({ status: "ready", rows: data });
  }, [report, from, to]);

  useEffect(() => {
    load();
  }, [load]);

  function update(changes) {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value == null) next.delete(key);
      else next.set(key, value);
    }
    setParams(next, { replace: true });
  }

  function choosePreset(value) {
    if (value === "custom") update({ range: null, from, to });
    else update({ range: value, from: null, to: null });
  }

  const period = report.noRange ? `as at ${formatDate(LAGOS_TODAY())}` : from === to ? formatDate(from) : `${formatDate(from)} to ${formatDate(to)}`;
  const warning = state.status === "ready" ? report.warning?.(state.rows) : null;
  const hasData = state.status === "ready" && report.hasData(state.rows);

  function exportCsv() {
    const stamp = report.noRange ? LAGOS_TODAY() : `${from}-to-${to}`;
    downloadCsv(`${kind}-report-${stamp}.csv`, state.rows, report.columns);
  }

  return (
    <>
      <div className="staff-head">
        <h1>Reports</h1>
        <div className="staff-head__actions no-print">
          <button type="button" className="staff-btn staff-btn--small" onClick={() => window.print()} disabled={!hasData}>
            Print
          </button>
          <button type="button" className="staff-btn staff-btn--small staff-btn--primary" onClick={exportCsv} disabled={!hasData}>
            Download CSV
          </button>
        </div>
      </div>

      <div className="staff-toolbar no-print">
        <FilterTabs
          label="Report"
          value={kind}
          onChange={(value) => update({ report: value })}
          options={Object.entries(REPORTS).map(([value, r]) => ({ value, label: r.label }))}
        />
      </div>

      {!report.noRange && (
        <div className="staff-toolbar report-range no-print">
          <label className="staff-field staff-field--inline">
            <span>Period</span>
            <select value={preset} onChange={(event) => choosePreset(event.target.value)}>
              {Object.entries(RANGES).map(([value, r]) => (
                <option key={value} value={value}>
                  {r.label}
                </option>
              ))}
              <option value="custom">Choose dates</option>
            </select>
          </label>
          {preset === "custom" && (
            <>
              <label className="staff-field staff-field--inline">
                <span>From</span>
                <input type="date" value={from} max={to} onChange={(event) => event.target.value && update({ from: event.target.value })} />
              </label>
              <label className="staff-field staff-field--inline">
                <span>To</span>
                <input
                  type="date"
                  value={to}
                  min={from}
                  max={LAGOS_TODAY()}
                  onChange={(event) => event.target.value && update({ to: event.target.value })}
                />
              </label>
            </>
          )}
        </div>
      )}

      <div className="report">
        <header className="report__head">
          <h2>
            {report.label} <span className="staff-muted">· {period}</span>
          </h2>
          <p className="print-only">{business.name}</p>
          <p className="staff-muted">{report.note}</p>
        </header>

        {state.status === "failed" &&
          (state.message ? <p role="alert" className="staff-error">{state.message}</p> : <LoadError onRetry={load} />)}
        {state.status === "loading" && <p className="staff-muted" aria-busy="true">Loading…</p>}
        {state.status === "ready" && !hasData && <Empty>{report.empty}</Empty>}

        {hasData && (
          <>
            {warning && <p className="staff-note">{warning}</p>}
            <ReportTable rows={state.rows} columns={report.columns} />
          </>
        )}
      </div>

      {kind === "sales" && (
        <p className="staff-muted no-print">
          For one day's sales receipt by receipt, see <Link to="/staff/sales">Sales</Link>.
        </p>
      )}
    </>
  );
}

function ReportTable({ rows, columns }) {
  const showsTotals = rows.length > 1 && columns.some((column) => column.total);

  return (
    <div className="staff-table-wrap">
      <table className="staff-table report__table">
        <thead>
          <tr>
            {columns.map((column, index) => (
              <th key={column.label} scope="col" className={index > 0 ? "is-number" : undefined}>
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, rowIndex) => (
            <tr key={rowIndex}>
              {columns.map((column, index) =>
                index === 0 ? (
                  <th key={column.label} scope="row">
                    {column.show(row)}
                  </th>
                ) : (
                  <td key={column.label} className={`is-number${column.strong ? " is-strong" : ""}`}>
                    {column.show(row)}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
        {showsTotals && (
          <tfoot>
            <tr>
              {columns.map((column, index) => {
                if (index === 0) return <th key={column.label} scope="row">Total</th>;
                if (!column.total) return <td key={column.label} />;
                const total = sumBy(rows.map((row) => ({ value: column.value(row) })), "value");
                return (
                  <td key={column.label} className={`is-number${column.strong ? " is-strong" : ""}`}>
                    {column.total === "money" ? money(total) : number(total)}
                  </td>
                );
              })}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}
