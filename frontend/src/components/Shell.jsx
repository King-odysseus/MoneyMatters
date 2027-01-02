// New glass app shell: sidebar + theme toggle + <main>, ported from the
// mockup (frontend/src/mockup/main.jsx) to the real react-router routes.
// No assistant panel here yet; that arrives in a later phase.
import { Fragment, Suspense, lazy, useEffect, useState } from "react";
import { Link as RouterLink, useLocation, useNavigate } from "react-router-dom";
import { Drawer, DrawerBody, DrawerContent,
  Avatar, Button, Checkbox, Modal, ModalBody, ModalContent, ModalFooter, ModalHeader, Tooltip,
} from "@heroui/react";
import { currency, get, toIsoDate } from "../api";
import { useAuth } from "../auth";
import { IconChevronLeft, IconChevronRight, IconLogo, IconMoon, IconSignOut, IconSun } from "./icons";
import { ALWAYS_SHOWN, NAV, SECTIONS, visiblePages } from "./nav";
import SectionTabs from "./SectionTabs";
import BackLinks from "./BackLinks";
import useIdleLock from "./IdleLock";
import { CHANGED } from "./events";
import { AppLink } from "./ui";

// Loaded apart so the chat does not slow the first page.
const FloatingAssistant = lazy(() => import("./FloatingAssistant"));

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
    <Button
      variant="light"
      radius="sm"
      disableRipple
      aria-expanded={!closed}
      onPress={() => onToggle(group)}
      className="h-auto min-h-6 w-full shrink-0 justify-between px-3 pb-1 pt-0 text-[11px] font-bold uppercase tracking-widest text-default-400 data-[hover=true]:bg-transparent data-[hover=true]:text-foreground"
    >
      {group}
      <IconChevronRight className={`h-3 w-3 transition-transform ${closed ? "" : "rotate-90"}`} />
    </Button>
  );
}

// A page's own sub-pages, such as Zuri's chat history, keep its link lit.
const onSection = (item, pathname) => item.pages.some((p) => p.to === pathname || pathname.startsWith(`${p.to}/`));

// Which links of a group to draw. A section points at its first page still
// shown, and a folded group keeps the one you are on so you never lose your place.
function visibleItems(items, { hidden, closed, pathname }) {
  return items
    .map((item) => ({ ...item, to: visiblePages(item, hidden)[0]?.to }))
    .filter((item) => item.to && (!closed || onSection(item, pathname)));
}

function CustomiseMenu({ isOpen, onClose, hidden, onToggle, onShowAll }) {
  return (
    <Modal isOpen={isOpen} onClose={onClose} scrollBehavior="inside" placement="center" backdrop="blur">
      <ModalContent>
        <ModalHeader className="flex flex-col gap-1">
          Customise menu
          <span className="text-xs font-normal text-default-500">
            Untick the pages you do not use. Nothing is deleted, and you can tick them again at any time.
          </span>
        </ModalHeader>
        <ModalBody>
          {NAV.map(([group, items]) => (
            <fieldset key={group} className="flex flex-col gap-1">
              <legend className="pb-1 text-[11px] font-bold uppercase tracking-widest text-default-400">{group}</legend>
              {items.flatMap((item) => item.pages).map(({ to, label }) => (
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

// The four sections pinned to the phone's bottom bar, with a shorter name where
// the full one would not fit. The raised "More" button sits after the second.
const PINNED = { Home: "Home", Money: "Money", "Budgets and pots": "Budgets", "Net worth": "Net worth" };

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
          if (items.every((item) => visiblePages(item, menu.hidden).length === 0)) return null;
          return (
          <div key={group} className="flex flex-col gap-0.5">
            {collapsed ? (
              gi > 0 && <div className="mx-3 my-1 h-px bg-default-200" />
            ) : (
              <GroupToggle group={group} closed={closed} onToggle={menu.toggleGroup} />
            )}
            {shown.map((item) => {
              const { to, label, Icon } = item;
              const active = onSection(item, pathname);
              const link = (
                <AppLink
                  to={to}
                  aria-label={label}
                  aria-current={active ? "page" : undefined}
                  title={collapsed ? label : undefined}
                  className={`relative flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-primary ${collapsed ? "justify-center" : ""} ${active ? "bg-primary-50 font-semibold text-primary" : "text-default-500 hover:bg-default-100 hover:text-foreground"}`}
                >
                  {active && (
                    <span className="absolute -left-3 top-1/4 h-1/2 w-1 rounded-r bg-primary" />
                  )}
                  <Icon className="h-5 w-5 shrink-0" />
                  {!collapsed && label}
                </AppLink>
              );
              return collapsed ? (
                <Tooltip key={label} content={label} placement="right" delay={150}>
                  {link}
                </Tooltip>
              ) : (
                <div key={label}>{link}</div>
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
          {/* mm-sidebar-avatar is a stable CSS hook (app.css) that keeps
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

  const pinned = visibleItems(SECTIONS.filter((item) => item.label in PINNED),
    { hidden: menu.hidden, closed: false, pathname: location.pathname });
  // Hidden pages sit in their own folded list, so everything stays reachable.
  const hiddenPages = SECTIONS.flatMap((item) => item.pages.map((p) => ({ ...p, Icon: item.Icon })))
    .filter((p) => menu.hidden.includes(p.to) && !ALWAYS_SHOWN.includes(p.to));
  const [showHidden, setShowHidden] = useState(false);
  const drawerLink = ({ to, label, Icon }, active) => (
    <AppLink
      key={to}
      to={to}
      aria-current={active ? "page" : undefined}
      className={`flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium ${active ? "bg-primary-50 font-semibold text-primary" : "text-default-500 hover:bg-default-100"}`}
    >
      <Icon className="h-5 w-5 shrink-0" />
      {label}
    </AppLink>
  );

  // Raised centre button, deliberately not one of the bar's flat slots: it
  // lifts above the pill so it reads as "open everything else" rather than
  // another page. Rendered after the second pinned link (Money) so it
  // occupies the centre of the five-control pill.
  const moreButton = (
    <Button
      color="primary"
      radius="full"
      disableRipple
      className={`-mt-5 mx-1 h-auto min-w-0 flex-col gap-0.5 px-3.5 pb-2 pt-2.5 text-[10.5px] font-bold shadow-lg ${open ? "translate-y-0.5 shadow-md" : ""}`}
      aria-label={open ? "Close menu" : "Open menu"}
      aria-expanded={open}
      onPress={() => setOpen((o) => !o)}
    >
      <IconMore className="h-5 w-5" />
      <span>More</span>
    </Button>
  );

  return (
    <>
      <nav className="fixed bottom-[calc(10px+env(safe-area-inset-bottom,0px))] left-1/2 z-40 flex max-w-[calc(100vw-16px)] -translate-x-1/2 items-center gap-0.5 rounded-full border border-divider bg-content1 p-1.5 shadow-large" aria-label="Main">
        {pinned.map((item, i) => (
          <Fragment key={item.label}>
            <Button
              as={RouterLink}
              to={item.to}
              variant={onSection(item, location.pathname) ? "flat" : "light"}
              color={onSection(item, location.pathname) ? "primary" : "default"}
              radius="full"
              className={`h-auto min-w-0 flex-col gap-0.5 whitespace-nowrap px-2.5 py-1.5 text-[10.5px] font-semibold ${onSection(item, location.pathname) ? "" : "text-default-500"}`}
            >
              <item.Icon className="h-5 w-5" />
              <span>{PINNED[item.label]}</span>
            </Button>
            {/* Centre slot: four pinned links plus More make five controls,
                so inserting after the second one (Money) puts More in the
                middle, between Money and Budgets. */}
            {i === 1 && moreButton}
          </Fragment>
        ))}
      </nav>

      <Drawer isOpen={open} onOpenChange={setOpen} placement="right" radius="none" backdrop="opaque"
        classNames={{ base: "w-[min(320px,86vw)] max-w-none" }}>
        <DrawerContent aria-label="Menu">
          <DrawerBody className="gap-4 px-3.5 pb-[calc(20px+env(safe-area-inset-bottom,0px))] pt-5">
            <div className="mr-8 flex items-center gap-2.5 rounded-2xl bg-default-100 p-2.5">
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
                if (items.every((item) => visiblePages(item, menu.hidden).length === 0)) return null;
                const closed = menu.closed.includes(group);
                return (
                  <div key={group} className="flex shrink-0 flex-col gap-0.5">
                    <GroupToggle group={group} closed={closed} onToggle={menu.toggleGroup} />
                    {visibleItems(items, { hidden: menu.hidden, closed, pathname: location.pathname })
                      .map((item) => drawerLink(item, onSection(item, location.pathname)))}
                  </div>
                );
              })}
              {hiddenPages.length > 0 && (
                <div className="flex shrink-0 flex-col gap-0.5">
                  <GroupToggle group="Hidden pages" closed={!showHidden} onToggle={() => setShowHidden((v) => !v)} />
                  {showHidden && hiddenPages.map((p) => drawerLink(p, p.to === location.pathname))}
                </div>
              )}
              <Button size="sm" variant="light" radius="full" className="shrink-0 text-default-500"
                onPress={() => { setOpen(false); menu.customise(); }}>
                Customise menu
              </Button>
            </nav>
            <AppLink
              to="/settings?tab=profile#password"
              className="flex shrink-0 items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-default-500 hover:bg-default-100"
            >
              <IconLock className="h-5 w-5 shrink-0" />
              Change password
            </AppLink>
            <Button
              className="w-full shrink-0"
              variant="flat"
              radius="full"
              startContent={<IconSignOut className="h-4 w-4" />}
              onPress={() => signOut().then(() => navigate("/signin"))}
            >
              Sign out
            </Button>
          </DrawerBody>
        </DrawerContent>
      </Drawer>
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
  useIdleLock();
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

  const { me } = useAuth();
  const { pathname } = useLocation();
  // The Assistant page is the chat itself. Viewers cannot ask, and unticking
  // the page in "Customise menu" removes the floating button too.
  const floating = !pathname.startsWith("/assistant") && !hidden.includes("/assistant")
    && me?.profile?.permission_role !== "VIEWER";

  // A change saved from the floating chat must show on the page underneath.
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const refresh = () => { if (window.location.pathname !== "/assistant") setRevision((n) => n + 1); };
    window.addEventListener(CHANGED, refresh);
    return () => window.removeEventListener(CHANGED, refresh);
  }, []);

  // The chat page scrolls edge to edge and centres its own column.
  const fullWidth = pathname === "/assistant";

  const toggleDark = () => setDark((d) => !d);
  const toggleSidebar = () => setCollapsed((c) => !c);

  return (
    <div className="flex min-h-screen text-foreground">
      {/* The menus stay off the paper when a page is printed. */}
      <div className="contents print:hidden">
        {!narrow && (
          <Sidebar collapsed={railCollapsed} onToggle={toggleSidebar} narrow={narrow} menu={menu} />
        )}
        {narrow && <MobileNav menu={menu} />}
      </div>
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
          className="mm-glass fixed right-5 top-5 z-40 h-11 w-11 min-w-0 shadow-medium print:hidden"
        >
          {dark ? <IconSun className="h-5 w-5" /> : <IconMoon className="h-5 w-5" />}
        </Button>
      </Tooltip>
      {/* Below 720px (when MobileNav takes over) the fixed theme toggle no
          longer needs the reserved right gutter, so the page keeps a balanced
          16px on each side; from md up the wider pl/pr clear the sidebar and
          the fixed toggle, and the max-w-7xl wrapper stays centered. */}
      <main className={`min-w-0 flex-1 pb-24 pt-6 print:p-0 ${fullWidth ? "px-0" : "px-4 md:pl-8 md:pr-20"}`}>
        <div className={fullWidth ? "w-full" : "mx-auto w-full max-w-7xl"}>
          <div className={`print:hidden ${fullWidth ? "px-4 md:px-8" : ""}`}>
            <BackLinks />
            <SectionTabs hidden={hidden} />
          </div>
          <Fragment key={revision}>{children}</Fragment>
        </div>
      </main>
      {floating && (
        <Suspense fallback={null}>
          <FloatingAssistant />
        </Suspense>
      )}
    </div>
  );
}
