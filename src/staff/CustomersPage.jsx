import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";

import { supabase } from "../lib/supabase.js";
import { Empty, LoadError } from "./bits.jsx";
import { searchFilter } from "./customers.js";
import { formatDate } from "./format.js";

const PAGE_SIZE = 100;

export default function CustomersPage() {
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [state, setState] = useState({ status: "loading", customers: [] });

  // Wait for a pause in typing before asking the database
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search), 300);
    return () => clearTimeout(timer);
  }, [search]);

  const load = useCallback(async () => {
    let request = supabase
      .from("customers")
      .select("id, full_name, phone, marketing_consent, created_at")
      .order("created_at", { ascending: false })
      .limit(PAGE_SIZE);
    const filter = searchFilter(query);
    if (filter) request = request.ilike(filter.column, filter.pattern);

    const { data, error } = await request;
    if (error) {
      console.error(error);
      setState((current) => ({ ...current, status: "failed" }));
      return;
    }
    setState({ status: "ready", customers: data });
  }, [query]);

  useEffect(() => {
    load();
  }, [load]);

  const { customers } = state;

  return (
    <>
      <div className="staff-head">
        <h1>Customers</h1>
      </div>
      <p className="staff-intro">
        People who have made an account on the website. Walk-in customers without an account won't be here.
      </p>

      <div className="staff-toolbar">
        <div className="staff-search">
          <label htmlFor="customer-filter" className="visually-hidden">
            Find a customer by name or phone
          </label>
          <input
            id="customer-filter"
            type="search"
            placeholder="Name or phone number"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
      </div>

      {state.status === "loading" && <p className="staff-muted" aria-busy="true">Loading…</p>}
      {state.status === "failed" && <LoadError onRetry={load} />}
      {state.status === "ready" && customers.length === 0 && (
        <Empty>{query ? "Nobody matches that." : "No customer accounts yet."}</Empty>
      )}

      {customers.length > 0 && (
        <div className="staff-table-wrap">
          <table className="staff-table staff-table--cards">
            <thead>
              <tr>
                <th scope="col">Customer</th>
                <th scope="col">Phone</th>
                <th scope="col">Joined</th>
                <th scope="col">Offers by email</th>
              </tr>
            </thead>
            <tbody>
              {customers.map((customer) => (
                <tr key={customer.id}>
                  <td>
                    <Link to={`/staff/customers/${customer.id}`} className="staff-table__link">
                      {customer.full_name}
                    </Link>
                  </td>
                  <td data-label="Phone">
                    <a href={`tel:${customer.phone.replace(/[^\d+]/g, "")}`}>{customer.phone}</a>
                  </td>
                  <td data-label="Joined">{formatDate(customer.created_at)}</td>
                  <td data-label="Offers by email">{customer.marketing_consent ? "Yes" : "No"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {customers.length === PAGE_SIZE && (
            <p className="staff-muted">Showing the newest {PAGE_SIZE}. Search to find someone older.</p>
          )}
        </div>
      )}
    </>
  );
}
