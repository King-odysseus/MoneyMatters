// New glass app shell: sidebar + theme toggle + <main>, ported from the
// mockup (frontend/src/mockup/main.jsx) to the real react-router routes.
// No assistant panel here yet; that arrives in a later phase.
import { Fragment, useEffect, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import {
  Avatar, Button, Checkbox, Modal, ModalBody, ModalContent, ModalFooter, ModalHeader, Tooltip,
} from "@heroui/react";
import { currency, get, toIsoDate } from "../api";
import { useAuth } from "../auth";
import {
  IconAccounts,
  IconAssistant,
  IconBills,
  IconBudgets,
  IconCalendar,
  IconChallenge,
  IconChevronLeft,
  IconChevronRight,
  IconDashboard,
  IconData,
  IconFees,
  IconHistory,
  IconInvestments,
  IconLedger,
  IconLogo,
  IconMoon,
  IconMortgage,
  IconNetWorth,
  IconPots,
  IconProjects,
  IconReports,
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
      { to: "/payday", label: "Until payday", Icon: IconCalendar },
      // One Money item stands in for the old Transactions, Money in and
      // Expenses entries; `match` keeps it highlighted on all three routes.
      { to: "/transactions", label: "Money", Icon: IconTransactions,
        match: ["/transactions", "/income", "/expenses"] },
      { to: "/bills", label: "Recurring bills", Icon: IconBills },
      { to: "/calendar", label: "Calendar", Icon: IconCalendar },
      { to: "/checkup", label: "Monthly check-up", Icon: IconCalendar },
      { to: "/assistant", label: "Assistant", Icon: IconAssistant },
    ],
  ],
  [
    "Plan",
    [
      { to: "/budgets", label: "Budgets", Icon: IconBudgets },
      { to: "/shared", label: "Who owes whom", Icon: IconBudgets },
      { to: "/pots", label: "Pots and goals", Icon: IconPots },
      { to: "/challenge", label: "Savings challenge", Icon: IconChallenge },
    ],
  ],
  [
    "Year",
    [
      { to: "/setup", label: "Set up your year", Icon: IconSettings },
      { to: "/ledger", label: "Year ledger", Icon: IconLedger },
      { to: "/reports", label: "Reports", Icon: IconReports },
      { to: "/yearend", label: "Year close-out", Icon: IconYearEnd },
    ],
  ],
  [
    "Wealth",
    [
      { to: "/networth", label: "Net worth", Icon: IconNetWorth },
      { to: "/accounts", label: "Accounts", Icon: IconAccounts },
      { to: "/mortgage", label: "Mortgage", Icon: IconMortgage },
      { to: "/tbills", label: "T-Bills", Icon: IconTBills },
      { to: "/investments", label: "Investments", Icon: IconInvestments },
      { to: "/projects", label: "Property and projects", Icon: IconProjects },
      { to: "/fees", label: "Fees", Icon: IconFees },
    ],
  ],
  [
    "Manage",
    [
      { to: "/data", label: "Import and export", Icon: IconData },
      { to: "/history", label: "Change history", Icon: IconHistory },
      { to: "/settings", label: "Settings", Icon: IconSettings },
    ],
  ],
];

// Home and Settings cannot be hidden: without them there is no way back.
const ALWAYS_SHOWN = ["/", "/settings"];

function readList(key) {
  try {
    const value = JSON.parse(localStorage.getItem(key));
    return Array.isArray(value) ? value : [];
  } catch {
    // Unreadable or hand-edited storage just means "nothing hidden".
    return [];
  }
}

// A list of strings kept in localStorage, with a helper to add or remove one.
function useStoredList(key) {
  const [list, setList] = useState(() => readList(key));
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(list));
    } catch {
      /* storage unavailable: the choice lasts for this session */
    }
  }, [key, list]);
  const toggle = (value) =>
    setList((l) => (l.includes(value) ? l.filter((v) => v !== value) : [...l, value]));
  return [list, toggle, setList];
}

// Group heading that folds its links away.
function GroupToggle({ group, closed, onToggle }) {
  return (
    <button
      type="button"
      aria-expanded={!closed}
      onClick={() => onToggle(group)}
      className="flex w-full items-center justify-between rounded-lg px-3 pb-1 text-[11px] font-bold uppercase tracking-widest text-default-400 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary"
    >
      {group}
      <IconChevronRight className={`h-3 w-3 transition-transform ${closed ? "" : "rotate-90"}`} />
    </button>
  );
}

// Which links of a group to draw. A folded group still shows the page you are
// on, so the menu never loses your place.
function visibleItems(items, { hidden, closed, pathname }) {
  const on = (item) => (item.match ?? [item.to]).includes(pathname);
  return items.filter((item) => !hidden.includes(item.to) && (!closed || on(item)));
}

function CustomiseMenu({ isOpen, onClose, hidden, onToggle, onShowAll }) {
  return (
    <Modal isOpen={isOpen} onClose={onClose} scrollBehavior="inside" placement="center" backdrop="blur">
      <ModalContent>
        <ModalHeader className="flex flex-col gap-1">
          Customise menu
          <span className="text-xs font-normal text-default-500">
            Untick the sections you do not use. Nothing is deleted, and you can tick them again at any time.
          </span>
        </ModalHeader>
        <ModalBody>
          {NAV.map(([group, items]) => (
            <fieldset key={group} className="flex flex-col gap-1">
              <legend className="pb-1 text-[11px] font-bold uppercase tracking-widest text-default-400">{group}</legend>
              {items.map(({ to, label }) => (
                <Checkbox key={to} isSelected={!hidden.includes(to)} isDisabled={ALWAYS_SHOWN.includes(to)}
                  onValueChange={() => onToggle(to)}>
                  {label}
                </Checkbox>
              ))}
            </fieldset>
          ))}
        </ModalBody>
        <ModalFooter>
          <Button variant="flat" radius="full" isDisabled={hidden.length === 0} onPress={onShowAll}>Show everything</Button>
          <Button color="primary" radius="full" onPress={onClose}>Done</Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}

export const DISPLAY_SIZES = [85, 90, 95, 100, 110, 120];

// Exported so the Settings Profile tab can offer the same control now that
// the floating one is gone. Same buttons, same saved value (mm-display-size).
export function SizeControl({ size, onChange, className = "" }) {
  const index = DISPLAY_SIZES.indexOf(size);
  return (
    <div className={`flex items-center gap-1 rounded-full px-2 ${className}`}>
      <Button isIconOnly size="sm" radius="full" variant="light" aria-label="Decrease display size"
        isDisabled={index === 0} onPress={() => onChange(DISPLAY_SIZES[index - 1])}>-</Button>
      <Button size="sm" radius="full" variant="light" aria-label="Reset display size to 100 percent"
        onPress={() => onChange(100)}>Aa {size}%</Button>
      <Button isIconOnly size="sm" radius="full" variant="light" aria-label="Increase display size"
        isDisabled={index === DISPLAY_SIZES.length - 1} onPress={() => onChange(DISPLAY_SIZES[index + 1])}>+</Button>
    </div>
  );
}

// The four items pinned to the mobile bottom bar. These are the first four
// entries in NAV order; the bar is built by filtering NAV on these labels, so
// it stays in sync if the desktop menu is ever reordered. The raised "More"
// button is inserted after the second one, giving Home, Money, More, Recurring
// bills, Pots and goals.
const PINNED_LABELS = ["Home", "Money", "Recurring bills", "Pots and goals"];

// Small inline icon for the raised "More" button: the icon set has no
// menu/dots glyph and icons.jsx is out of scope for this change.
const IconMore = ({ className = "icon" }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <circle cx="12" cy="5" r="1.8" />
    <circle cx="12" cy="12" r="1.8" />
    <circle cx="12" cy="19" r="1.8" />
  </svg>
);

// Inline padlock for the "Change password" shortcut in the sidebar footer:
// icons.jsx is out of scope for this change, same as IconMore above.
const IconLock = ({ className = "icon" }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
    strokeLinejoin="round" className={className} aria-hidden="true">
    <rect x="4" y="11" width="16" height="10" rx="2" />
    <path d="M8 11V7a4 4 0 0 1 8 0v4" />
  </svg>
);

function currentTheme() {
  return document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
}

function Sidebar({ collapsed, onToggle, narrow, menu }) {
  const { me, signOut } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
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
        {NAV.map(([group, items], gi) => {
          // The icon rail has no headings to reopen a group with, so folding
          // only applies to the wide sidebar.
          const closed = !collapsed && menu.closed.includes(group);
          const shown = visibleItems(items, { hidden: menu.hidden, closed, pathname });
          if (items.every((item) => menu.hidden.includes(item.to))) return null;
          return (
          <div key={group} className="flex flex-col gap-0.5">
            {collapsed ? (
              gi > 0 && <div className="mx-3 my-1 h-px bg-default-200" />
            ) : (
              <GroupToggle group={group} closed={closed} onToggle={menu.toggleGroup} />
            )}
            {shown.map(({ to, label, Icon, end, match }) => {
              const link = (
                <NavLink
                  to={to}
                  end={end}
                  aria-label={label}
                  title={collapsed ? label : undefined}
                  className={({ isActive }) => {
                    // Items with a `match` list (like Money) highlight on any
                    // of their routes; everything else uses NavLink's own match.
                    const active = match ? match.includes(pathname) : isActive;
                    // mm-nav-link is a stable CSS hook (tokens.css) that keeps
                    // the browser underline off these links in every state.
                    return `mm-nav-link relative flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-primary ${collapsed ? "justify-center" : ""} ${active ? "bg-primary-50 font-semibold text-primary" : "text-default-500 hover:bg-default-100 hover:text-foreground"}`;
                  }}
                >
                  {({ isActive }) => {
                    const active = match ? match.includes(pathname) : isActive;
                    return (
                    <>
                      {active && (
                        <span className="absolute -left-3 top-1/4 h-1/2 w-1 rounded-r bg-primary" />
                      )}
                      <Icon className="h-5 w-5 shrink-0" />
                      {!collapsed && label}
                    </>
                    );
                  }}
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
          );
        })}
        {!collapsed && (
          <Button size="sm" variant="light" radius="full" className="shrink-0 text-default-500" onPress={menu.customise}>
            Customise menu
          </Button>
        )}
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
        {/* The password panel lives on the Settings Profile tab, so the link
            carries both the tab and the #password anchor. */}
        <Tooltip content="Change password" placement="left">
          <Button
            as="a"
            href="/settings?tab=profile#password"
            isIconOnly
            size="sm"
            variant="flat"
            radius="full"
            aria-label="Change password"
          >
            <IconLock className="h-4 w-4" />
          </Button>
        </Tooltip>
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
function MobileNav({ menu }) {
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
  // The drawer lists every page, including the pinned four. Pages the user has
  // hidden sit in their own folded list, so everything stays reachable.
  const hiddenItems = NAV.flatMap(([, items]) => items).filter((item) => menu.hidden.includes(item.to));
  const [showHidden, setShowHidden] = useState(false);
  const drawerLink = ({ to, label, Icon, end, match }) => (
    <NavLink
      key={to}
      to={to}
      end={end}
      className={({ isActive }) => {
        const active = match ? match.includes(location.pathname) : isActive;
        return `flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium ${active ? "bg-primary-50 font-semibold text-primary" : "text-default-500 hover:bg-default-100"}`;
      }}
    >
      <Icon className="h-5 w-5 shrink-0" />
      {label}
    </NavLink>
  );

  // Raised centre button, deliberately not one of the bar's flat slots: it
  // lifts above the pill so it reads as "open everything else" rather than
  // another page. Rendered after the second pinned link (Money) so it
  // occupies the centre of the five-control pill.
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
        {pinned.map(({ to, label, Icon, end, match }, i) => (
          <Fragment key={to}>
            <NavLink
              to={to}
              end={end}
              className={({ isActive }) => {
                const active = match ? match.includes(location.pathname) : isActive;
                return `mm-bottom-item${active ? " active" : ""}`;
              }}
            >
              <Icon className="h-5 w-5" />
              <span>{label}</span>
            </NavLink>
            {/* Centre slot: four pinned links plus More make five controls,
                so inserting after the second one (Money) puts More in the
                middle, between Money and Recurring bills. */}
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
              {NAV.map(([group, items]) => {
                if (items.every((item) => menu.hidden.includes(item.to))) return null;
                const closed = menu.closed.includes(group);
                return (
                  <div key={group} className="flex shrink-0 flex-col gap-0.5">
                    <GroupToggle group={group} closed={closed} onToggle={menu.toggleGroup} />
                    {visibleItems(items, { hidden: menu.hidden, closed, pathname: location.pathname }).map(drawerLink)}
                  </div>
                );
              })}
              {hiddenItems.length > 0 && (
                <div className="flex shrink-0 flex-col gap-0.5">
                  <GroupToggle group="Hidden pages" closed={!showHidden} onToggle={() => setShowHidden((v) => !v)} />
                  {showHidden && hiddenItems.map(drawerLink)}
                </div>
              )}
              <Button size="sm" variant="light" radius="full" className="shrink-0 text-default-500"
                onPress={() => { setOpen(false); menu.customise(); }}>
                Customise menu
              </Button>
            </nav>
            <a
              href="/settings?tab=profile#password"
              className="mm-nav-link flex shrink-0 items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-default-500 hover:bg-default-100"
            >
              <IconLock className="h-5 w-5 shrink-0" />
              Change password
            </a>
            <Button
              className="w-full shrink-0"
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

// A pop-up for each unpaid bill due today or tomorrow, once per bill and date.
// Only where the system already allows it: the installed app does, while a
// browser is never asked, so the web app on a phone stays quiet.
const ALERTED_KEY = "mm-bill-alerts";
const ALERT_EVERY_MS = 60 * 60 * 1000;

function useBillAlerts() {
  useEffect(() => {
    if (typeof Notification === "undefined" || Notification.permission !== "granted") return undefined;
    let stopped = false;
    async function check() {
      const now = new Date();
      const today = toIsoDate(now);
      const tomorrow = toIsoDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
      let events;
      try {
        ({ events } = await get(`/api/calendar/?from=${today}&days=2`));
      } catch (err) {
        // Signed out or the server is restarting: the next hourly check retries.
        console.warn("Bill reminders could not be checked:", err.message);
        return;
      }
      if (stopped) return;
      let seen = {};
      try {
        seen = JSON.parse(localStorage.getItem(ALERTED_KEY) || "{}");
      } catch {
        seen = {};
      }
      // Keep only today's and tomorrow's marks so the list never grows.
      seen = Object.fromEntries(Object.entries(seen).filter(([, day]) => day >= today));
      for (const e of events) {
        const key = `${e.item_id}:${e.date}`;
        if (e.type !== "bill" || e.status === "paid" || seen[key]) continue;
        // eslint-disable-next-line no-new
        new Notification(`${e.title} is due ${e.date === tomorrow ? "tomorrow" : "today"}`, {
          body: `${currency(e.amount, e.currency)}. Open MoneyMatters to mark it paid.`,
          tag: key,
        });
        seen[key] = e.date;
      }
      try {
        localStorage.setItem(ALERTED_KEY, JSON.stringify(seen));
      } catch {
        /* storage unavailable: a pop-up may repeat next hour, nothing worse */
      }
    }
    check();
    const timer = setInterval(check, ALERT_EVERY_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, []);
}

export default function Shell({ children }) {
  useBillAlerts();
  const [collapsed, setCollapsed] = useState(
    () => localStorage.getItem("mm-sidebar") === "collapsed",
  );
  const [dark, setDark] = useState(() => currentTheme() === "dark");
  // The text-size control now lives in Settings (Profile tab). The shell only
  // applies the saved value here, so it is still in place from app start.
  const [displaySize] = useState(() => {
    const saved = Number(localStorage.getItem("mm-display-size"));
    return DISPLAY_SIZES.includes(saved) ? saved : 95;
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

  const [hidden, toggleHidden, setHidden] = useStoredList("mm-nav-hidden");
  const [closed, toggleGroup] = useStoredList("mm-nav-closed");
  const [customising, setCustomising] = useState(false);
  const menu = { hidden, closed, toggleGroup, customise: () => setCustomising(true) };

  const toggleDark = () => setDark((d) => !d);
  const toggleSidebar = () => setCollapsed((c) => !c);

  return (
    <div className="flex min-h-screen text-foreground">
      {!narrow && (
        <Sidebar collapsed={railCollapsed} onToggle={toggleSidebar} narrow={narrow} menu={menu} />
      )}
      {narrow && <MobileNav menu={menu} />}
      <CustomiseMenu isOpen={customising} onClose={() => setCustomising(false)}
        hidden={hidden} onToggle={toggleHidden} onShowAll={() => setHidden([])} />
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
