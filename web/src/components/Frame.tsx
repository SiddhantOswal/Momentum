import { createContext, useCallback, useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import logoOnDark from "../assets/logo-on-dark.png";
import logoOnLight from "../assets/logo-on-light.png";
import { logout } from "../lib/api";
import { clearLocalLot } from "../pages/newlot/store";
import { useBackendState } from "../lib/backend";
import { href, type NavKey, type Route, type RouteId } from "../lib/routes";
import type { Theme } from "../lib/useApp";
import { ArcLauncher, ArcPanel } from "./arc/ArcPanel";
import { useArcConversation } from "./arc/useArcConversation";
import { Icon, type IconName } from "./m";
import { NotificationBell } from "./Notifications";

const NAV: { key: NavKey; to: RouteId; label: string; icon: IconName }[] = [
  { key: "home", to: "home", label: "Home", icon: "home" },
  { key: "new-lot", to: "new-lot/order", label: "New Lot", icon: "newLot" },
  { key: "explorer", to: "explorer", label: "Plant Explorer", icon: "explorer" },
  { key: "prep-flow", to: "prep-flow", label: "Preparation Flow", icon: "prepFlow" },
  { key: "insights", to: "insights", label: "Insights", icon: "insights" },
  { key: "photo", to: "photo", label: "Photo Diagnosis", icon: "photo" },
];
const FUTURE: typeof NAV = [{ key: "planning", to: "planning", label: "Planning", icon: "planning" }];
const SETTINGS: (typeof NAV)[number] = { key: "settings", to: "settings", label: "Settings", icon: "settings" };

function NavLink({ item, active }: { item: (typeof NAV)[number]; active: boolean }) {
  return (
    <a className={`nv${active ? " on" : ""}`} href={href(item.to)} aria-current={active ? "page" : undefined}>
      <Icon name={item.icon} />{item.label}
    </a>
  );
}

// Shown only when the server cannot be reached; a working connection needs no label.
function BackendIndicator() {
  const state = useBackendState();
  if (state !== "unreachable") return null;
  return (
    <span className="sx bd" style={{ fontSize: 14 }} role="status">
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4" fill="currentColor" stroke="none" /></svg>Backend not reachable
    </span>
  );
}

/** The sidebar's "Light theme" switch; pressed means the light theme is on. */
export function ThemeSwitch({ theme, toggle, style }: { theme: Theme; toggle: () => void; style?: CSSProperties }) {
  return (
    <button type="button" className="thm" aria-pressed={theme === "light"} onClick={toggle} style={style}>
      <Icon name="sun" /><span>Light theme</span><span className="sw" aria-hidden="true" />
    </button>
  );
}

function LogoutButton() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function signOut() {
    setBusy(true);
    setError("");
    const result = await logout();
    if (result.ok && result.data?.ok === true) {
      clearLocalLot();
      location.replace("/login");
      return;
    }
    setError("Couldn’t log out. Try again.");
    setBusy(false);
  }

  return (
    <>
      <button type="button" className="nv" disabled={busy} onClick={signOut}>
        <Icon name="logout" />{busy ? "Logging out…" : "Log out"}
      </button>
      {error && <p className="side-error" role="alert">{error}</p>}
    </>
  );
}

/** Opens Arc and runs one of its fixed actions, shown in the conversation as `asked`. */
type OpenArcWith = (actionId: string, asked: string) => void;

const OpenArcContext = createContext<OpenArcWith>(() => {});

export const useOpenArcWith = () => useContext(OpenArcContext);

/** Sidebar, top bar and the Arc workspace shared by every dashboard page. */
export function Frame({ route, theme, toggleTheme, children }: { route: Route; theme: Theme; toggleTheme: () => void; children: ReactNode }) {
  const [arcOpen, setArcOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLButtonElement>(null);
  const menuCloseRef = useRef<HTMLButtonElement>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const conversation = useArcConversation();
  const { checkConnection, isBusy, send } = conversation;
  // Held while the connection is read, so repeated presses send one turn. Closing Arc drops it.
  const openingRef = useRef<symbol | null>(null);

  const openArcWith = useCallback<OpenArcWith>((actionId, asked) => {
    setArcOpen(true);
    if (openingRef.current || isBusy()) return;
    const opening = Symbol();
    openingRef.current = opening;
    void checkConnection()
      .then((connection) => {
        if (openingRef.current === opening && connection === "connected") void send({ kind: "action", actionId }, asked);
      })
      .finally(() => { if (openingRef.current === opening) openingRef.current = null; });
  }, [checkConnection, isBusy, send]);

  const closeArc = useCallback(() => {
    openingRef.current = null;
    setArcOpen(false);
    launcherRef.current?.focus();
  }, []);

  const closeMenu = useCallback(() => {
    setMenuOpen(false);
    menuRef.current?.focus();
  }, []);

  useEffect(() => { setMenuOpen(false); }, [route.id]);
  // A new page starts at its top, with the keyboard there too.
  const shownRoute = useRef(route.id);
  useEffect(() => {
    if (shownRoute.current === route.id) return;
    shownRoute.current = route.id;
    window.scrollTo(0, 0);
    mainRef.current?.focus({ preventScroll: true });
  }, [route.id]);
  useEffect(() => {
    if (!menuOpen) return;
    menuCloseRef.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") closeMenu(); };
    // A tap outside the drawer, or on any of its links (including the current page), closes it.
    const onClick = (event: MouseEvent) => {
      const target = event.target as Element;
      if (menuRef.current?.contains(target)) return;
      if (!target.closest("#side-nav") || target.closest("#side-nav a")) setMenuOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("click", onClick);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("click", onClick);
    };
  }, [menuOpen, closeMenu]);

  return (
    <div className="m">
      <a className="sr-only skip" href="#main" onClick={(event) => { event.preventDefault(); mainRef.current?.focus(); }}>Skip to content</a>
      <aside id="side-nav" className={`side${menuOpen ? " open" : ""}`} inert={arcOpen}>
        <img className="brand" src={theme === "dark" ? logoOnDark : logoOnLight} alt="Momentum" />
        <button ref={menuCloseRef} type="button" className="bell side-close" aria-label="Close navigation" onClick={closeMenu}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14 5-7 7 7 7m-7-7h12" /></svg>
        </button>
        <nav aria-label="Main">
          {NAV.map((item) => <NavLink key={item.key} item={item} active={route.nav === item.key} />)}
          <div className="grp" id="nav-future">Future</div>
          <div role="group" aria-labelledby="nav-future">
            {FUTURE.map((item) => <NavLink key={item.key} item={item} active={route.nav === item.key} />)}
          </div>
        </nav>
        <div className="side-actions">
          <ThemeSwitch theme={theme} toggle={toggleTheme} />
          <NavLink item={SETTINGS} active={route.nav === "settings"} />
          <LogoutButton />
        </div>
      </aside>
      <div className="main">
        <header className="top">
          <button ref={menuRef} type="button" className="bell menu" aria-label="Menu" aria-expanded={menuOpen} aria-controls="side-nav" onClick={() => setMenuOpen((open) => !open)}>
            <Icon name="menu" />
          </button>
          <div className="bc">Plant / <b>{route.crumb}</b></div>
          <ArcLauncher ref={launcherRef} open={arcOpen} onToggle={() => (arcOpen ? closeArc() : setArcOpen(true))} />
          <div className="tr">
            <NotificationBell key={route.id} disabled={arcOpen} />
            <BackendIndicator />
          </div>
        </header>
        <main id="main" ref={mainRef} tabIndex={-1} inert={arcOpen} style={{ outline: "none" }}>
          <OpenArcContext.Provider value={openArcWith}>{children}</OpenArcContext.Provider>
        </main>
      </div>
      {arcOpen && (
        <>
          {/* The second click of a double click on a page button lands here; it must not close what the first opened. */}
          <div className="scr" aria-hidden="true" onClick={(event) => { if (event.detail < 2) closeArc(); }} />
          <ArcPanel hostName={route.crumb} conversation={conversation} onClose={closeArc} />
        </>
      )}
    </div>
  );
}
