import { useCallback, useEffect, useRef, useState } from "react";
import { Link, Navigate, NavLink, Outlet, useLocation } from "react-router";

import InstallApp from "../components/InstallApp.jsx";
import { Logo } from "../components/Logo.jsx";
import { supabase } from "../lib/supabase.js";
import MfaChallenge from "./MfaChallenge.jsx";
import { roleLabel } from "./roles.js";
import { sectionsFor } from "./sections.js";
import { useStaff } from "./session.jsx";
import StaffIcon from "./StaffIcon.jsx";
import { loadNotifications } from "./notifications.js";
import { ToastProvider } from "./toast.jsx";

// How often the "new" counts in the menu refresh, in milliseconds
const COUNT_REFRESH = 60_000;
const COLLAPSED_KEY = "gptpharm-staff-nav-collapsed";

export default function StaffLayout() {
  const { loading, session, member, needsMfa, can, signOut } = useStaff();
  const location = useLocation();
  const [counts, setCounts] = useState({});
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSED_KEY) === "1");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const menuButtonRef = useRef(null);

  const canSeePrescriptions = member ? can("prescriptions.view") : false;
  const canSeeEnquiries = member ? can("enquiries.view") : false;
  const canSeeOrders = member ? can("purchasing.manage") || can("inventory.receive") : false;
  const canSeeWebOrders = can("orders.view");

  const refreshCounts = useCallback(async () => {
    const [prescriptions, enquiries, stock, orders, webOrders, notes] = await Promise.all([
      canSeePrescriptions
        ? supabase.from("prescription_requests").select("id", { count: "exact", head: true }).eq("status", "received")
        : { count: 0 },
      canSeeEnquiries
        ? supabase.from("enquiries").select("id", { count: "exact", head: true }).eq("status", "new")
        : { count: 0 },
      // Every staff member can see stock; the menu only shows it to those who manage it
      supabase.from("stock_alerts").select("product_id", { count: "exact", head: true }).in("kind", ["out_of_stock", "low_stock", "expired"]),
      canSeeOrders
        ? supabase.from("purchase_orders").select("id", { count: "exact", head: true }).in("status", ["ordered", "part_received"])
        : { count: 0 },
      canSeeWebOrders
        ? supabase.from("orders").select("id", { count: "exact", head: true }).eq("status", "placed")
        : { count: 0 },
      loadNotifications().catch(() => []),
    ]);
    setCounts({
      notifications: notes.filter((note) => !note.read).length,
      prescriptions: prescriptions.count ?? 0,
      enquiries: enquiries.count ?? 0,
      stock: stock.count ?? 0,
      orders: orders.count ?? 0,
      webOrders: webOrders.count ?? 0,
    });
  }, [canSeePrescriptions, canSeeEnquiries, canSeeOrders, canSeeWebOrders]);

  useEffect(() => {
    if (!member) return;
    refreshCounts();
    const timer = setInterval(refreshCounts, COUNT_REFRESH);
    // Pages call this after changing a status, so the menu stays in step
    window.addEventListener("staff:changed", refreshCounts);
    return () => {
      clearInterval(timer);
      window.removeEventListener("staff:changed", refreshCounts);
    };
  }, [member, refreshCounts]);

  useEffect(() => {
    document.title = "Staff | GPT Pharm & Meds";
    setDrawerOpen(false);
  }, [location.pathname]);

  // Escape closes the phone menu and goes back to the button that opened it
  useEffect(() => {
    if (!drawerOpen) return;
    const closeOnEscape = (event) => {
      if (event.key !== "Escape") return;
      setDrawerOpen(false);
      menuButtonRef.current?.focus();
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [drawerOpen]);

  function toggleCollapsed() {
    setCollapsed((current) => {
      localStorage.setItem(COLLAPSED_KEY, current ? "0" : "1");
      return !current;
    });
  }

  if (!supabase) {
    return (
      <StaffMessage title="The dashboard isn't connected yet">
        Add the Supabase details to the environment variables and redeploy.
      </StaffMessage>
    );
  }

  if (loading) return <div className="staff-loading" aria-busy="true">Loading…</div>;

  if (!session) return <Navigate to="/staff/login" replace state={{ from: location.pathname }} />;

  if (needsMfa) return <MfaChallenge />;

  if (!member) {
    return (
      <StaffMessage title="This account doesn't have dashboard access">
        You're logged in as {session.user.email}, but you're not on the staff list, or your access has been
        switched off. Ask an admin if you think this is a mistake.
        <button type="button" className="staff-btn" onClick={signOut}>
          Log out
        </button>
      </StaffMessage>
    );
  }

  const groups = sectionsFor(can);

  return (
    <ToastProvider>
      <div className={`staff portal${collapsed ? " portal--collapsed" : ""}${drawerOpen ? " portal--drawer-open" : ""}`}>
        <a href="#main" className="skip-link">
          Skip to content
        </a>

        <aside className="portal-nav" id="portal-nav" aria-label="Dashboard">
          <Link to="/staff" className="portal-nav__brand" aria-label="Staff dashboard home">
            <Logo />
          </Link>

          <nav className="portal-nav__groups">
            {groups.map((group) => (
              <div key={group.label} className="portal-nav__group">
                <p className="portal-nav__heading">{group.label}</p>
                {group.sections.map((section) => (
                  <NavLink key={section.to} to={section.to} className="portal-nav__link" title={collapsed ? section.label : undefined}>
                    <StaffIcon name={section.icon} />
                    <span className="portal-nav__label">{section.label}</span>
                    {section.countKey && counts[section.countKey] > 0 && (
                      <span className="portal-nav__count" aria-label={`${counts[section.countKey]} ${section.countLabel ?? "new"}`}>
                        {counts[section.countKey]}
                      </span>
                    )}
                  </NavLink>
                ))}
              </div>
            ))}
          </nav>

          <button
            type="button"
            className="portal-nav__collapse"
            onClick={toggleCollapsed}
            aria-pressed={collapsed}
            title={collapsed ? "Expand menu" : "Collapse menu"}
          >
            <StaffIcon name={collapsed ? "expand" : "collapse"} />
            <span className="portal-nav__label">Collapse menu</span>
          </button>
        </aside>

        <button
          type="button"
          className="portal-scrim"
          aria-label="Close menu"
          tabIndex={drawerOpen ? 0 : -1}
          onClick={() => setDrawerOpen(false)}
        />

        <div className="portal-body">
          <header className="portal-top">
            <button
              ref={menuButtonRef}
              type="button"
              className="portal-top__menu"
              aria-controls="portal-nav"
              aria-expanded={drawerOpen}
              onClick={() => setDrawerOpen((open) => !open)}
            >
              <StaffIcon name={drawerOpen ? "close" : "menu"} label={drawerOpen ? "Close menu" : "Open menu"} />
            </button>
            <NavLink
              to="/staff/notifications"
              className="portal-top__bell"
              aria-label={counts.notifications > 0 ? `Notifications, ${counts.notifications} unread` : "Notifications"}
            >
              <StaffIcon name="bell" />
              {counts.notifications > 0 && <span className="portal-top__badge">{counts.notifications}</span>}
            </NavLink>
            <ProfileMenu member={member} onSignOut={signOut} />
          </header>

          <main id="main" className="staff-main">
            <Outlet />
          </main>
        </div>
      </div>
    </ToastProvider>
  );
}

function ProfileMenu({ member, onSignOut }) {
  const [open, setOpen] = useState(false);
  const menuRef = useRef(null);
  const location = useLocation();

  useEffect(() => setOpen(false), [location.pathname]);

  useEffect(() => {
    if (!open) return;
    const closeOnOutside = (event) => !menuRef.current?.contains(event.target) && setOpen(false);
    const closeOnEscape = (event) => event.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", closeOnOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  return (
    <div className="profile" ref={menuRef}>
      <button
        type="button"
        className="profile__button"
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => setOpen((current) => !current)}
      >
        <span className="profile__avatar" aria-hidden="true">
          {initials(member.full_name)}
        </span>
        <span className="profile__who">
          {member.full_name}
          <span className="profile__role">{roleLabel(member.role)}</span>
        </span>
      </button>
      {open && (
        <div className="profile__menu">
          <Link to="/staff/account" className="profile__item">
            <StaffIcon name="shield" />
            Login and security
          </Link>
          <InstallApp staff className="profile__item">
            <StaffIcon name="download" />
            Install the staff app
          </InstallApp>
          <button type="button" className="profile__item" onClick={onSignOut}>
            <StaffIcon name="logout" />
            Log out
          </button>
        </div>
      )}
    </div>
  );
}

function initials(name) {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join("");
}

export function StaffMessage({ title, children }) {
  return (
    <main className="staff-message">
      <Logo />
      <h1>{title}</h1>
      <div className="staff-message__body">{children}</div>
    </main>
  );
}
