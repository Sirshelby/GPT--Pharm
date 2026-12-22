import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";

import { Empty, LoadError } from "./bits.jsx";
import { timeAgo } from "./format.js";
import { loadNotifications, markRead } from "./notifications.js";

export default function NotificationsPage() {
  const [state, setState] = useState({ status: "loading", notes: [] });
  const [problem, setProblem] = useState("");

  const load = useCallback(async () => {
    try {
      setState({ status: "ready", notes: await loadNotifications() });
    } catch (error) {
      console.error(error);
      setState({ status: "failed", notes: [] });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function read(ids) {
    setProblem("");
    try {
      await markRead(ids);
    } catch (error) {
      console.error(error);
      setProblem("Couldn't mark that as read. Try again.");
      return;
    }
    setState((current) => ({ ...current, notes: current.notes.map((note) => (ids.includes(note.id) ? { ...note, read: true } : note)) }));
    window.dispatchEvent(new Event("staff:changed"));
  }

  const unread = state.notes.filter((note) => !note.read);

  return (
    <>
      <div className="staff-head">
        <h1>Notifications</h1>
        {unread.length > 0 && (
          <button type="button" className="staff-btn staff-btn--small" onClick={() => read(unread.map((note) => note.id))}>
            Mark all as read
          </button>
        )}
      </div>
      <p className="staff-muted staff-intro">
        Checked every morning at 7am: stock that's out, low or near expiry, prescriptions waiting on a pharmacist, and late
        deliveries. You only see what your role can act on.
      </p>

      {problem && (
        <p role="alert" className="staff-error">
          {problem}
        </p>
      )}
      {state.status === "failed" && <LoadError onRetry={load} />}
      {state.status === "loading" && <p className="staff-muted">Loading…</p>}
      {state.status === "ready" && state.notes.length === 0 && <Empty>Nothing needs your attention.</Empty>}

      {state.notes.length > 0 && (
        <ul className="notes">
          {state.notes.map((note) => (
            <li key={note.id} className={note.read ? "note" : "note note--unread"}>
              <div className="note__text">
                <strong>{note.title}</strong>
                {note.body && <p>{note.body}</p>}
                <span className="staff-muted">{timeAgo(note.created_at)}</span>
              </div>
              <div className="note__actions">
                {note.link && (
                  <Link to={note.link} className="staff-btn staff-btn--small" onClick={() => !note.read && read([note.id])}>
                    Open
                  </Link>
                )}
                {!note.read && (
                  <button type="button" className="staff-link" onClick={() => read([note.id])}>
                    Mark read
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
