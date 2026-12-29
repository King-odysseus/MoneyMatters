// New glass app shell: sidebar + theme toggle + <main>, ported from the
// mockup (frontend/src/mockup/main.jsx) to the real react-router routes.
// No assistant panel here yet; that arrives in a later phase.
import { Fragment, useEffect, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { Avatar, Button, Tooltip } from "@heroui/react";
import { useAuth } from "../auth";
import {
  IconAccounts,
  IconAssistant,
  IconBills,
  IconBudgets,
  IconChallenge,
  IconChevronLeft,
  IconChevronRight,
  IconConfiguration,
  IconDashboard,
  IconExpenses,
  IconFees,
  IconIncome,
  IconInvestments,
  IconLedger,
  IconLogo,
  IconMoon,
  IconMortgage,
  IconPots,
  IconProjects,
  IconProfile,
  IconSettings,
  IconSignOut,
  IconSun,
  IconTransactions,
  IconTBills,
  IconYearEnd,
} from "./icons";

// Keep the live menu grouped like the reference so the sidebar remains a
// mental map of the product, while still exposing only real application routes.
const NAV = [
  [
    "Overview",
    [
      { to: "/", label: "Home", Icon: IconDashboard, end: true },
      { to: "/transactions", label: "Transactions", Icon: IconTransactions },
      { to: "/income", label: "Money in", Icon: IconIncome },
      { to: "/expenses", label: "Expenses", Icon: IconExpenses },
      { to: "/bills", label: "Recurring bills", Icon: IconBills },
      { to: "/assistant", label: "Assistant", Icon: IconAssistant },
    ],
  ],
  [
    "Plan",
    [
      { to: "/budgets", label: "Budgets", Icon: IconBudgets },
      { to: "/pots", label: "Pots and goals", Icon: IconPots },
      { to: "/challenge", label: "Savings challenge", Icon: IconChallenge },
      { to: "/ledger", label: "Year ledger", Icon: IconLedger },
      { to: "/yearend", label: "Year close-out", Icon: IconYearEnd },
    ],
  ],
  [
    "Wealth",
    [
      { to: "/accounts", label: "Accounts", Icon: IconAccounts },
      { to: "/mortgage", label: "Mortgage", Icon: IconMortgage },
      { to: "/tbills", label: "T-Bills", Icon: IconTBills },
      { to: "/investments", label: "Investments", Icon: IconInvestments },
      { to: "/projects", label: "Property and projects", Icon: IconProjects },
      { to: "/fees", label: "Fees", Icon: IconFees },
    ],
  ],
  [
    "System",
    [
      { to: "/configuration", label: "Configuration", Icon: IconConfiguration },
      { to: "/settings", label: "Settings", Icon: IconSettings },
      { to: "/profile", label: "Profile", Icon: IconProfile },
      { to: "/onboarding", label: "Set up wizard", Icon: IconConfiguration },
    ],
  ],
];

// The four items pinned to the mobile bottom bar. These are the first four
// entries in NAV order; the bar is built by filtering NAV on these labels, so
// it stays in sync if the desktop menu is ever reordered.
const PINNED_LABELS = ["Home", "Transactions", "Money in", "Expenses"];

// Small inline icon for the raised "More" button: the icon set has no
// menu/dots glyph and icons.jsx is out of scope for this change.
const IconMore = ({ className = "icon" }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <circle cx="12" cy="5" r="1.8" />
    <circle cx="12" cy="12" r="1.8" />
    <circle cx="12" cy="19" r="1.8" />
  </svg>
);

function currentTheme() {
  return document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
}

function Sidebar({ collapsed, onToggle, narrow }) {
  const { me, signOut } = useAuth();
  const navigate = useNavigate();
  const profile = me?.profile;
  const initials = profile?.initials || "?";

  return (
    <aside
      className={`sticky top-0 flex h-screen shrink-0 flex-col gap-4 bg-content1 px-3 py-5 shadow-medium transition-[width] duration-200 ${collapsed ? "w-[76px]" : "w-64"}`}
    >
      <div className={`flex items-center gap-3 px-2 ${collapsed ? "justify-center" : ""}`}>
        {/* role/aria-label keep the product name available to screen readers
            when the collapsed rail hides the visible wordmark. */}
        <IconLogo />
        {!collapsed && (
          <span className="text-lg font-bold">
            Money<span className="text-primary">Matters</span>
          </span>
        )}
      </div>

      <nav
        aria-label="Main"
        className="mm-scroll flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pr-1"
      >
        {NAV.map(([group, items], gi) => (
          <div key={group} className="flex flex-col gap-0.5">
            {collapsed ? (
              gi > 0 && <div className="mx-3 my-1 h-px bg-default-200" />
            ) : (
              <span className="px-3 pb-1 text-[11px] font-bold uppercase tracking-widest text-default-400">
                {group}
              </span>
            )}
            {items.map(({ to, label, Icon, end }) => {
              const link = (
                <NavLink
                  to={to}
                  end={end}
                  aria-label={label}
                  title={collapsed ? label : undefined}
                  className={({ isActive }) =>
                    // mm-nav-link is a stable CSS hook (tokens.css) that keeps
                    // the browser underline off these links in every state.
                    `mm-nav-link relative flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-primary ${collapsed ? "justify-center" : ""} ${isActive ? "bg-primary-50 font-semibold text-primary" : "text-default-500 hover:bg-default-100 hover:text-foreground"}`
                  }
                >
                  {({ isActive }) => (
                    <>
                      {isActive && (
                        <span className="absolute -left-3 top-1/4 h-1/2 w-1 rounded-r bg-primary" />
                      )}
                      <Icon className="h-5 w-5 shrink-0" />
                      {!collapsed && label}
                    </>
                  )}
                </NavLink>
              );
              return collapsed ? (
                <Tooltip key={to} content={label} placement="right" delay={150}>
                  {link}
                </Tooltip>
              ) : (
                <div key={to}>{link}</div>
              );
            })}
          </div>
        ))}
      </nav>

      {/* Keep the identity, sign-out and collapse controls in one footer row,
          matching the reference sidebar without hiding real account actions. */}
      <div className={`flex items-center gap-2 ${collapsed ? "flex-col" : ""}`}>
        <div
          className={`flex min-w-0 flex-1 items-center gap-2 rounded-2xl bg-default-100 p-2 ${collapsed ? "bg-transparent" : ""}`}
        >
          {/* mm-sidebar-avatar is a stable CSS hook (tokens.css) that keeps
              this profile avatar a true circle; it scopes to the sidebar only. */}
          <Avatar className="mm-sidebar-avatar" size="sm" name={initials} color="primary" />
          {!collapsed && (
            <div className="min-w-0 leading-tight">
              <p className="truncate text-sm font-semibold">
                {profile?.display_name || "Signed in"}
              </p>
              <p className="truncate text-xs text-default-500">
                {[me?.household?.name, profile?.permission_role].filter(Boolean).join(" · ") ||
                  "Money Matters"}
              </p>
            </div>
          )}
        </div>
        <Tooltip content="Sign out" placement="left">
          <Button
            isIconOnly
            size="sm"
            variant="flat"
            radius="full"
            aria-label="Sign out"
            onPress={() => signOut().then(() => navigate("/signin"))}
          >
            <IconSignOut className="h-4 w-4" />
          </Button>
        </Tooltip>
        <Tooltip
          content={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          placement="right"
        >
          <Button
            isIconOnly
            size="sm"
            variant="flat"
            radius="full"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            onPress={onToggle}
            className={narrow ? "hidden" : ""}
          >
            {collapsed ? (
              <IconChevronRight className="h-4 w-4" />
            ) : (
              <IconChevronLeft className="h-4 w-4" />
            )}
          </Button>
        </Tooltip>
      </div>
    </aside>
  );
}

// Mobile navigation, shown only below 720px where the sidebar is hidden.
// A pill-shaped bar floats at the bottom with the four pinned pages and a
// raised centre "More" button. More opens an off-canvas drawer with the full
// NAV menu, the signed-in user and a sign-out control.
function MobileNav() {
  const { me, signOut } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const profile = me?.profile;
  const initials = profile?.initials || "?";

  // Navigating (or landing on a new route) closes the drawer, otherwise it
  // would cover the page the tap was meant for.
  useEffect(() => {
    setOpen(false);
  }, [location.pathname]);

  // Escape closes the drawer, as an off-canvas panel should.
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  const pinned = NAV.flatMap(([, items]) => items).filter((item) =>
    PINNED_LABELS.includes(item.label),
  );
  // The drawer shows every page, including the pinned four, so a phone user
  // can reach the current page's neighbours too; it lists the full NAV.

  // Raised centre button, deliberately not one of the bar's flat slots: it
  // lifts above the pill so it reads as "open everything else" rather than
  // another page. Rendered between Transactions and Money in so it occupies
  // the centre of the five-control pill.
  const moreButton = (
    <button
      type="button"
      className={`mm-more-btn${open ? " open" : ""}`}
      aria-label={open ? "Close menu" : "Open menu"}
      aria-expanded={open}
      onClick={() => setOpen((o) => !o)}
    >
      <IconMore className="h-5 w-5" />
      <span>More</span>
    </button>
  );

  return (
    <>
      <nav className="mm-bottom-nav" aria-label="Main">
        {pinned.map(({ to, label, Icon, end }, i) => (
          <Fragment key={to}>
            <NavLink
              to={to}
              end={end}
              className={({ isActive }) => `mm-bottom-item${isActive ? " active" : ""}`}
            >
              <Icon className="h-5 w-5" />
              <span>{label}</span>
            </NavLink>
            {/* Centre slot: four pinned links plus More make five controls,
                so inserting after the second one puts More in the middle. */}
            {i === 1 && moreButton}
          </Fragment>
        ))}
      </nav>

      {open && (
        <div className="mm-drawer-root">
          {/* Backdrop click is the second way out; Escape and route change
              are handled by the effects above. */}
          <div
            className="mm-drawer-backdrop"
            aria-hidden="true"
            onClick={() => setOpen(false)}
          />
          <aside className="mm-drawer" aria-label="Menu">
            <div className="mm-drawer-head">
              <Avatar size="sm" name={initials} color="primary" />
              <div className="min-w-0 leading-tight">
                <p className="truncate text-sm font-semibold">
                  {profile?.display_name || "Signed in"}
                </p>
                <p className="truncate text-xs text-default-500">
                  {me?.household?.name || "Money Matters"}
                </p>
              </div>
            </div>
            <nav
              className="mm-scroll flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto"
              aria-label="All pages"
            >
              {NAV.map(([group, items]) => (
                <div key={group} className="flex flex-col gap-0.5">
                  <span className="px-3 pb-1 text-[11px] font-bold uppercase tracking-widest text-default-400">
                    {group}
                  </span>
                  {items.map(({ to, label, Icon, end }) => (
                    <NavLink
                      key={to}
                      to={to}
                      end={end}
                      className={({ isActive }) =>
                        `flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium ${isActive ? "bg-primary-50 font-semibold text-primary" : "text-default-500 hover:bg-default-100"}`
                      }
                    >
                      <Icon className="h-5 w-5 shrink-0" />
                      {label}
                    </NavLink>
                  ))}
                </div>
              ))}
            </nav>
            <Button
              className="w-full"
              variant="flat"
              radius="full"
              startContent={<IconSignOut className="h-4 w-4" />}
              onPress={() => signOut().then(() => navigate("/signin"))}
            >
              Sign out
            </Button>
          </aside>
        </div>
      )}
    </>
  );
}

export default function Shell({ children }) {
  const [collapsed, setCollapsed] = useState(
    () => localStorage.getItem("mm-sidebar") === "collapsed",
  );
  const [dark, setDark] = useState(() => currentTheme() === "dark");
  const displaySizes = [85, 90, 95, 100, 110, 120];
  const [displaySize, setDisplaySize] = useState(() => {
    const saved = Number(localStorage.getItem("mm-display-size"));
    return [85, 90, 95, 100, 110, 120].includes(saved) ? saved : 95;
  });
  useEffect(() => {
    document.documentElement.dataset.displaySize = String(displaySize);
    localStorage.setItem("mm-display-size", String(displaySize));
    return () => { delete document.documentElement.dataset.displaySize; };
  }, [displaySize]);
  // Below 720px the sidebar leaves too little room for content. There the
  // sidebar is hidden entirely and a pill bottom bar (MobileNav) takes over;
  // the user's saved collapse choice still applies on desktop.
  const [narrow, setNarrow] = useState(
    () => window.matchMedia("(max-width: 720px)").matches,
  );
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 720px)");
    const onChange = (e) => setNarrow(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  // On narrow screens the sidebar is hidden entirely and the bottom bar takes
  // over; on desktop the user's saved collapse choice still applies.
  const railCollapsed = collapsed;

  // Theme and collapse write through to <html> and localStorage exactly like
  // the mockups, so the CSS selectors (:root[data-theme], :root[data-collapsed])
  // and the pre-paint script in index.html keep working.
  useEffect(() => {
    const theme = dark ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", theme);
    // HeroUI keys its dark variables off a .dark class on an ancestor.
    document.documentElement.classList.toggle("dark", dark);
    try {
      localStorage.setItem("mm-theme", theme);
    } catch {
      /* storage unavailable: theme still applies for this session */
    }
  }, [dark]);

  useEffect(() => {
    if (collapsed) document.documentElement.setAttribute("data-collapsed", "1");
    else document.documentElement.removeAttribute("data-collapsed");
    try {
      localStorage.setItem("mm-sidebar", collapsed ? "collapsed" : "expanded");
    } catch {
      /* storage unavailable */
    }
  }, [collapsed]);

  const toggleDark = () => setDark((d) => !d);
  const toggleSidebar = () => setCollapsed((c) => !c);

  return (
    <div className="flex min-h-screen text-foreground">
      {!narrow && (
        <Sidebar collapsed={railCollapsed} onToggle={toggleSidebar} narrow={narrow} />
      )}
      {narrow && <MobileNav />}
      <div className="fixed bottom-24 right-5 z-40 flex items-center gap-1 rounded-full mm-glass px-2 shadow-medium md:bottom-5">
        <Button isIconOnly size="sm" radius="full" variant="light" aria-label="Decrease display size"
          isDisabled={displaySize === displaySizes[0]}
          onPress={() => setDisplaySize(displaySizes[displaySizes.indexOf(displaySize) - 1])}>-</Button>
        <Button size="sm" radius="full" variant="light" aria-label="Reset display size to 100 percent"
          onPress={() => setDisplaySize(100)}>Aa {displaySize}%</Button>
        <Button isIconOnly size="sm" radius="full" variant="light" aria-label="Increase display size"
          isDisabled={displaySize === displaySizes.at(-1)}
          onPress={() => setDisplaySize(displaySizes[displaySizes.indexOf(displaySize) + 1])}>+</Button>
      </div>
      <Tooltip
        content={dark ? "Switch to light" : "Switch to dark"}
        placement="left"
      >
        <Button
          isIconOnly
          radius="full"
          variant="flat"
          aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}
          onPress={toggleDark}
          className="mm-glass fixed right-5 top-5 z-40 h-11 w-11 min-w-0 shadow-medium"
        >
          {dark ? <IconSun className="h-5 w-5" /> : <IconMoon className="h-5 w-5" />}
        </Button>
      </Tooltip>
      {/* Below 720px (when MobileNav takes over) the fixed theme toggle no
          longer needs the reserved right gutter, so the page keeps a balanced
          16px on each side; from md up the wider pl/pr clear the sidebar and
          the fixed toggle, and the max-w-7xl wrapper stays centered. */}
      <main className="min-w-0 flex-1 px-4 pb-24 pt-6 md:pl-8 md:pr-20">
        <div className="mx-auto w-full max-w-7xl">{children}</div>
      </main>
    </div>
  );
}
