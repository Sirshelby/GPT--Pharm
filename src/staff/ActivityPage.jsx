import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";

import { supabase } from "../lib/supabase.js";
import { AREAS, describeEntry, listChanges } from "./activity.js";
import { Empty, LoadError } from "./bits.jsx";
import { formatDateTime } from "./format.js";

const PAGE_SIZE = 50;

// Everything staff have changed, newest first. Written by the database, so
// it can't be edited or skipped from here.
export default function ActivityPage() {
  const [area, setArea] = useState("");
  const [page, setPage] = useState(0);
  const [state, setState] = useState({ status: "loading", rows: [], total: 0 });
  const [names, setNames] = useState(new Map());

  const load = useCallback(async () => {
    setState((current) => ({ ...current, status: "loading" }));
    let query = supabase
      .from("audit_log")
      .select("id, table_name, record_id, action, actor, old_values, new_values, created_at", { count: "exact" })
      .order("created_at", { ascending: false })
      .range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1);
    if (area) query = query.eq("table_name", area);

    const { data, count, error } = await query;
    if (error) {
      console.error(error);
      setState({ status: "failed", rows: [], total: 0 });
      return;
    }
    setState({ status: "ready", rows: data, total: count ?? 0 });
  }, [area, page]);

  useEffect(() => {
    load();
  }, [load]);

  // Staff names, so the log can say who rather than show an ID
  useEffect(() => {
    supabase
      .from("staff_members")
      .select("user_id, full_name")
      .then(({ data }) => setNames(new Map((data ?? []).map((person) => [person.user_id, person.full_name]))));
  }, []);

  const who = (actor) => (actor ? names.get(actor) ?? "A former staff member" : "The system");
  const pages = Math.max(1, Math.ceil(state.total / PAGE_SIZE));

  return (
    <>
      <div className="staff-head">
        <h1>Activity log</h1>
      </div>
      <p className="staff-intro staff-muted">
        Who changed what, and when. When a record is permanently deleted, its entries stay but the details are removed.
      </p>

      <div className="staff-toolbar">
        <label className="staff-field staff-field--inline">
          <span>Show</span>
          <select
            className="staff-select"
            value={area}
            onChange={(event) => {
              setArea(event.target.value);
              setPage(0);
            }}
          >
            {AREAS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {state.status === "loading" && <ActivitySkeleton />}
      {state.status === "failed" && <LoadError onRetry={load} />}
      {state.status === "ready" && state.rows.length === 0 && <Empty>Nothing recorded here yet.</Empty>}

      {state.status === "ready" && state.rows.length > 0 && (
        <>
          <ol className="activity">
            {state.rows.map((entry) => {
              const { summary, link } = describeEntry(entry);
              const changes = listChanges(entry);
              return (
                <li key={entry.id} className="activity__entry">
                  <div className="activity__line">
                    <strong>{link ? <Link to={link}>{summary}</Link> : summary}</strong>
                    <span className="staff-muted">
                      {who(entry.actor)} · <time dateTime={entry.created_at}>{formatDateTime(entry.created_at)}</time>
                    </span>
                  </div>
                  {changes.length > 0 && (
                    <ul className="activity__changes">
                      {changes.map((change) => (
                        <li key={change.field}>
                          {change.field}:{" "}
                          {change.from !== undefined && (
                            <>
                              <del>{change.from}</del> →{" "}
                            </>
                          )}
                          <ins>{change.to}</ins>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ol>

          {pages > 1 && (
            <nav className="pager" aria-label="Pages">
              <button type="button" className="staff-btn staff-btn--small" disabled={page === 0} onClick={() => setPage(page - 1)}>
                Newer
              </button>
              <span className="staff-muted">
                Page {page + 1} of {pages}
              </span>
              <button
                type="button"
                className="staff-btn staff-btn--small"
                disabled={page + 1 >= pages}
                onClick={() => setPage(page + 1)}
              >
                Older
              </button>
            </nav>
          )}
        </>
      )}
    </>
  );
}

function ActivitySkeleton() {
  return (
    <ol className="activity" aria-busy="true" aria-label="Loading">
      {Array.from({ length: 6 }, (_, index) => (
        <li key={index} className="activity__entry">
          <span className="skeleton" style={{ width: `${55 - index * 4}%` }} />
          <span className="skeleton skeleton--short" />
        </li>
      ))}
    </ol>
  );
}
