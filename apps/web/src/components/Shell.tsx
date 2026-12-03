import type { Me, Organization } from "@nearcited/shared";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { Link, useLocation, useMatch } from "react-router";
import { api } from "../lib/api";
import { switcherFor } from "../lib/appbar";
import { brokenConnections, connectionsQuery, hasConnectionsPage } from "../lib/connections";
import { placeOf, useTrends } from "../lib/locations";
import { ROLE_NAMES } from "../lib/members";
import { supabase } from "../lib/supabase";
import { THEME_CHOICES, useTheme } from "../lib/theme";
import { useViewing } from "../lib/viewing";
import { LegalLinks } from "./LegalLinks";
import { Logo } from "./Logo";

interface ShellProps {
  me: Me;
  /** The organization shown: the reader's own, or one the operator is reading through. */
  organization: Organization;
  children: ReactNode;
}

/**
 * Open and shut state for a part of the bar that opens below its button. It shuts on Escape
 * (focus going back to the button), on a press or focus anywhere outside it, and on going
 * somewhere. Its items are ordinary links and buttons, reached with Tab.
 */
function useDropdown() {
  const [open, setOpen] = useState(false);
  const area = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const { pathname, search } = useLocation();
  // biome-ignore lint/correctness/useExhaustiveDependencies: the page changing is the trigger
  useEffect(() => setOpen(false), [pathname, search]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      if (!area.current?.contains(event.target as Node)) setOpen(false);
    };
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", onEscape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", onEscape);
    };
  }, [open]);
  return { open, toggle: () => setOpen((now) => !now), area, button };
}

/** The signed-in frame: the app bar across the top, the page under it at its full width. */
export function Shell({ me, organization, children }: ShellProps) {
  const [theme, chooseTheme] = useTheme();
  const { search, pathname } = useLocation();
  // On a small screen the bar folds into a menu. Going somewhere closes it.
  const [menuOpen, setMenuOpen] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the page changing is the trigger
  useEffect(() => setMenuOpen(false), [pathname, search]);
  const switcher = useDropdown();
  const account = useDropdown();
  const ids = useId();
  const { base, readOnly } = useViewing();
  const open = useMatch(`${base}/locations/:id`)?.params.id;
  const onSettings = useMatch("/settings") !== null;
  const onOperator = useMatch("/operator") !== null;
  const onPlan = useMatch(`${base}/plan`) !== null;
  const onConnections = useMatch(`${base}/connections`) !== null;
  // The link is there once the page has something to show: an account connected, or one that
  // could be. The operator reading through follows it too, and changes nothing there.
  const connections = useQuery(connectionsQuery(organization.id));
  const broken = brokenConnections(connections.data);
  // How many actions wait for a yes at each location, so the switcher can say where to look.
  const waiting = useQuery({
    queryKey: ["actions-waiting", organization.id],
    queryFn: () => api.waitingActions(organization.id),
    // The worker proposes on its own time, so this is asked again now and then.
    refetchInterval: 30_000,
  });
  const home = base || "/";
  const locations = useQuery({
    queryKey: ["locations", organization.id],
    queryFn: () => api.listLocations(organization.id),
  });
  const trends = useTrends(locations.data ?? []);
  const face = switcherFor(locations.data ?? [], open, organization.name);
  const atHome = !(open || onSettings || onOperator || onPlan || onConnections);
  const initials = (me.email ?? "?").slice(0, 2).toUpperCase();
  const role = me.roles[organization.id];

  return (
    <div className="shell">
      <header className={menuOpen ? "appbar open" : "appbar"}>
        <div className="appbar-inner">
          <Logo to={home} label="Nearcited, all locations" />
          <button
            type="button"
            className="secondary menu-button"
            aria-expanded={menuOpen}
            aria-controls={`${ids}-bar`}
            onClick={() => setMenuOpen((now) => !now)}
          >
            {menuOpen ? "Close" : "Menu"}
          </button>

          <div className="appbar-body" id={`${ids}-bar`}>
            <div className="dropdown" ref={switcher.area}>
              <button
                type="button"
                ref={switcher.button}
                className="switcher-button"
                aria-expanded={switcher.open}
                aria-controls={`${ids}-switcher`}
                onClick={switcher.toggle}
              >
                <span
                  className={open ? "switcher-mark at-location" : "switcher-mark"}
                  aria-hidden="true"
                >
                  {face.mark}
                </span>
                <span className="switcher-text">
                  <span className="switcher-title">{face.title}</span>
                  <span className="switcher-sub">{face.sub}</span>
                </span>
                <span className="chevron" aria-hidden="true" />
              </button>
              {switcher.open && (
                <div className="dropdown-panel switcher-panel" id={`${ids}-switcher`}>
                  <div className="dropdown-head">
                    <span className="nav-label">Organization</span>
                    <strong>{organization.name}</strong>
                  </div>
                  <nav className="nav" aria-label="Locations">
                    <Link to={home} className="nav-row" aria-current={atHome ? "page" : undefined}>
                      <span>All locations</span>
                    </Link>
                    <span className="nav-label">Locations</span>
                    {locations.data?.map((location) => {
                      const trend = trends.get(location.id) ?? [];
                      const score = trend[trend.length - 1]?.score;
                      return (
                        <Link
                          key={location.id}
                          // The tab stays put when moving between locations.
                          to={`${base}/locations/${location.id}${open ? search : ""}`}
                          className="nav-row"
                          aria-current={open === location.id ? "page" : undefined}
                        >
                          <span>
                            <span className="nav-name">{location.name}</span>
                            <span className="nav-place">
                              {placeOf(location)}
                              {location.paused_by_plan ? " · paused" : ""}
                              {waiting.data?.[location.id]
                                ? ` · ${waiting.data[location.id]} waiting`
                                : ""}
                            </span>
                          </span>
                          <span className="mono">{score ?? "—"}</span>
                        </Link>
                      );
                    })}
                    {!readOnly && (
                      <Link to="/?add=1" className="nav-add">
                        + Add location
                      </Link>
                    )}
                  </nav>
                </div>
              )}
            </div>

            <nav className="appbar-nav" aria-label="Organization">
              <Link to={home} className="bar-link" aria-current={atHome ? "page" : undefined}>
                All locations
                {locations.data && (
                  <span className="mono">
                    {locations.data.length}/{organization.max_locations}
                  </span>
                )}
              </Link>
              {hasConnectionsPage(connections.data) && (
                <Link
                  to={`${base}/connections`}
                  className="bar-link"
                  aria-current={onConnections ? "page" : undefined}
                >
                  Connections
                  {broken > 0 && <span className="bar-badge">{broken} not working</span>}
                </Link>
              )}
              {me.platform_role === "operator" && (
                <Link
                  to="/operator"
                  className="bar-link"
                  aria-current={onOperator || readOnly ? "page" : undefined}
                >
                  Operator
                </Link>
              )}
            </nav>

            <div className="dropdown account-dropdown" ref={account.area}>
              <button
                type="button"
                ref={account.button}
                className="account-button"
                aria-expanded={account.open}
                aria-controls={`${ids}-account`}
                onClick={account.toggle}
              >
                <span className="avatar" aria-hidden="true">
                  {initials}
                </span>
                <span className="chevron" aria-hidden="true" />
                <span className="visually-hidden">Account menu</span>
              </button>
              {account.open && (
                <div className="dropdown-panel account-panel" id={`${ids}-account`}>
                  <div className="dropdown-head">
                    <strong className="email">{me.email}</strong>
                    <span className="small muted">
                      {role ? `${ROLE_NAMES[role]} · ${organization.name}` : organization.name}
                    </span>
                  </div>
                  {!readOnly && (
                    <>
                      <Link
                        to="/settings"
                        className="nav-row"
                        aria-current={onSettings ? "page" : undefined}
                      >
                        <span>Account settings</span>
                      </Link>
                      <Link to="/pricing" className="nav-row">
                        <span>Plans and pricing</span>
                      </Link>
                    </>
                  )}
                  <span className="nav-label" id={`${ids}-theme`}>
                    Theme
                  </span>
                  <fieldset className="segmented theme-choice" aria-labelledby={`${ids}-theme`}>
                    {THEME_CHOICES.map(({ choice, label }) => (
                      <button
                        key={choice}
                        type="button"
                        aria-pressed={theme === choice}
                        onClick={() => chooseTheme(choice)}
                      >
                        {label}
                      </button>
                    ))}
                  </fieldset>
                  <div className="dropdown-foot">
                    <LegalLinks />
                    <button
                      type="button"
                      className="nav-row sign-out"
                      onClick={() => supabase?.auth.signOut()}
                    >
                      Sign out
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      <div className="main">
        {readOnly && (
          <p className="operator-bar" role="status">
            <span>
              You are reading <strong>{organization.name}</strong> as the operator. Nothing here can
              be changed but its <Link to={`${base}/plan`}>plan and limits</Link>.
            </span>
            <Link to="/operator">
              <span aria-hidden="true">← </span>Back to the operator view
            </Link>
          </p>
        )}
        {(me.sample_data || organization.is_test) && (
          <p className="sample-banner">
            Scans are returning generated sample data, not real measurements.
          </p>
        )}
        {children}
      </div>
    </div>
  );
}
