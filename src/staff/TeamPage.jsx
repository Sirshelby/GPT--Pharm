import { useCallback, useEffect, useMemo, useState } from "react";

import { supabase } from "../lib/supabase.js";
import { Empty, LoadError, Modal } from "./bits.jsx";
import { formatDate } from "./format.js";
import { ROLES, roleLabel } from "./roles.js";
import { useStaff } from "./session.jsx";
import { useToast } from "./toast.jsx";

export default function TeamPage() {
  const { member: me, isAdmin } = useStaff();
  const notify = useToast();
  const [team, setTeam] = useState({ status: "loading", rows: [] });
  const [inviting, setInviting] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from("staff_members")
      .select("user_id, full_name, email, role, is_active, created_at")
      .order("is_active", { ascending: false })
      .order("full_name");
    if (error) console.error(error);
    setTeam(error ? { status: "failed", rows: [] } : { status: "ready", rows: data });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function update(person, changes, doneMessage) {
    const { error } = await supabase.from("staff_members").update(changes).eq("user_id", person.user_id);
    if (error) {
      // The database explains these itself, e.g. "There must always be at least one active admin."
      const known = error.code === "PT400" || error.code === "PT403";
      notify(known ? error.message : "That change didn't save. Try again in a minute.", { tone: "error" });
    } else {
      notify(doneMessage);
    }
    load();
  }

  // Managers given the team permission can't hand out the admin role
  const assignableRoles = isAdmin ? ROLES : ROLES.filter((role) => role.value !== "admin");

  return (
    <>
      <div className="staff-head">
        <h1>Team</h1>
        <button type="button" className="staff-btn staff-btn--primary" onClick={() => setInviting(true)}>
          Invite someone
        </button>
      </div>
      <p className="staff-intro staff-muted">
        Everyone who can log in to the dashboard. Switching someone off stops them logging in straight away, and keeps
        their name on the records they worked on.
      </p>

      {team.status === "loading" && <p aria-busy="true">Loading…</p>}
      {team.status === "failed" && <LoadError onRetry={load} />}
      {team.status === "ready" && team.rows.length === 0 && <Empty>No one's on the team yet.</Empty>}

      {team.status === "ready" && team.rows.length > 0 && (
        <div className="staff-table-wrap">
          <table className="staff-table staff-table--cards">
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Role</th>
                <th scope="col">Joined</th>
                <th scope="col">Access</th>
              </tr>
            </thead>
            <tbody>
              {team.rows.map((person) => {
                const isMe = person.user_id === me.user_id;
                const lockedAdmin = person.role === "admin" && !isAdmin;
                return (
                  <tr key={person.user_id} className={person.is_active ? undefined : "is-muted"}>
                    <td>
                      <strong>{person.full_name}</strong>
                      {isMe && <span className="staff-muted"> (you)</span>}
                      {person.email && <span className="staff-table__sub">{person.email}</span>}
                    </td>
                    <td data-label="Role">
                      <select
                        className="staff-select"
                        aria-label={`Role for ${person.full_name}`}
                        value={person.role}
                        disabled={lockedAdmin}
                        onChange={(event) =>
                          update(person, { role: event.target.value }, `${person.full_name} is now ${roleLabel(event.target.value).toLowerCase()}.`)
                        }
                      >
                        {(lockedAdmin ? ROLES : assignableRoles).map((role) => (
                          <option key={role.value} value={role.value}>
                            {role.label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td data-label="Joined">{formatDate(person.created_at)}</td>
                    <td data-label="Access">
                      {isMe ? (
                        <span className="staff-muted">Active</span>
                      ) : (
                        <button
                          type="button"
                          className={`staff-btn staff-btn--small${person.is_active ? "" : " staff-btn--primary"}`}
                          disabled={lockedAdmin}
                          onClick={() =>
                            update(
                              person,
                              { is_active: !person.is_active },
                              person.is_active ? `${person.full_name} can no longer log in.` : `${person.full_name} can log in again.`
                            )
                          }
                        >
                          {person.is_active ? "Switch off" : "Switch back on"}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <RolePermissions />

      <Modal open={inviting} title="Invite someone" onClose={() => setInviting(false)}>
        <InviteForm
          roles={assignableRoles}
          onDone={(name) => {
            setInviting(false);
            notify(`Invite sent to ${name}. They'll get an email to choose a password.`);
            load();
          }}
        />
      </Modal>
    </>
  );
}

function InviteForm({ roles, onDone }) {
  const [form, setForm] = useState({ full_name: "", email: "", role: "assistant" });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  const set = (field) => (event) => setForm((current) => ({ ...current, [field]: event.target.value }));

  async function send(event) {
    event.preventDefault();
    setBusy(true);
    setProblem("");
    const { error } = await supabase.functions.invoke("invite-staff", { body: form });
    setBusy(false);

    if (!error) {
      onDone(form.full_name.trim());
      return;
    }
    // The function answers in plain words; show them if we got them
    const answer = await error.context?.json?.().catch(() => null);
    setProblem(answer?.message ?? "We couldn't send the invite. Check your connection and try again.");
  }

  return (
    <form className="staff-form" onSubmit={send}>
      <label className="staff-field">
        <span>Full name</span>
        <input value={form.full_name} onChange={set("full_name")} maxLength={100} required autoFocus />
      </label>
      <label className="staff-field">
        <span>Email address</span>
        <input type="email" value={form.email} onChange={set("email")} maxLength={255} required />
      </label>
      <label className="staff-field">
        <span>Role</span>
        <select value={form.role} onChange={set("role")}>
          {roles.map((role) => (
            <option key={role.value} value={role.value}>
              {role.label}
            </option>
          ))}
        </select>
        <small>{roles.find((role) => role.value === form.role)?.summary}</small>
      </label>
      {problem && (
        <p role="alert" className="staff-error">
          {problem}
        </p>
      )}
      <div className="staff-form__actions">
        <button type="submit" className="staff-btn staff-btn--primary" disabled={busy}>
          {busy ? "Sending…" : "Send invite"}
        </button>
      </div>
    </form>
  );
}

// What each role can do, as a grid of tick boxes. Admins can always do
// everything, so they don't get a column.
function RolePermissions() {
  const notify = useToast();
  const [state, setState] = useState({ status: "loading", permissions: [], granted: new Set() });
  const editableRoles = ROLES.filter((role) => role.value !== "admin");

  const load = useCallback(async () => {
    const [permissions, granted] = await Promise.all([
      supabase.from("permissions").select("code, area, description").order("sort_order"),
      supabase.from("role_permissions").select("role, permission"),
    ]);
    if (permissions.error || granted.error) {
      setState({ status: "failed", permissions: [], granted: new Set() });
      return;
    }
    setState({
      status: "ready",
      permissions: permissions.data,
      granted: new Set(granted.data.map((row) => `${row.role}/${row.permission}`)),
    });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const byArea = useMemo(() => {
    const areas = new Map();
    for (const permission of state.permissions) {
      if (!areas.has(permission.area)) areas.set(permission.area, []);
      areas.get(permission.area).push(permission);
    }
    return [...areas];
  }, [state.permissions]);

  async function toggle(role, permission, allowed) {
    const request = allowed
      ? supabase.from("role_permissions").delete().match({ role, permission })
      : supabase.from("role_permissions").insert({ role, permission });
    const { error } = await request;
    if (error) {
      console.error(error);
      notify("That change didn't save. Try again in a minute.", { tone: "error" });
    } else {
      notify(`${roleLabel(role)}s ${allowed ? "can no longer" : "can now"}: ${permission.split(".").join(" ")}.`);
    }
    load();
  }

  return (
    <details className="panel permissions">
      <summary>
        <h2>What each role can do</h2>
      </summary>
      <p className="staff-muted">
        Changes apply the next time each person loads a page. Admins can always do everything.
      </p>
      {state.status === "loading" && <p aria-busy="true">Loading…</p>}
      {state.status === "failed" && <LoadError onRetry={load} />}
      {state.status === "ready" && (
        <div className="staff-table-wrap">
          <table className="staff-table permissions__grid">
            <thead>
              <tr>
                <th scope="col">Permission</th>
                {editableRoles.map((role) => (
                  <th key={role.value} scope="col">
                    {role.label}
                  </th>
                ))}
              </tr>
            </thead>
            {byArea.map(([area, permissions]) => (
              <tbody key={area}>
                <tr>
                  <th scope="rowgroup" colSpan={editableRoles.length + 1} className="permissions__area">
                    <span>{area}</span>
                  </th>
                </tr>
                {permissions.map((permission) => (
                  <tr key={permission.code}>
                    <th scope="row">{permission.description}</th>
                    {editableRoles.map((role) => {
                      const allowed = state.granted.has(`${role.value}/${permission.code}`);
                      return (
                        <td key={role.value}>
                          <input
                            type="checkbox"
                            checked={allowed}
                            aria-label={`${role.label}: ${permission.description}`}
                            onChange={() => toggle(role.value, permission.code, allowed)}
                          />
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
      )}
    </details>
  );
}
