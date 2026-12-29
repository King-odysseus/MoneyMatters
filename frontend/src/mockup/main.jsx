import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Button, HeroUIProvider, Tooltip, Avatar } from "@heroui/react";
import "../tailwind.css";
import { NAV } from "./data";
import { Icon, Logo } from "./ui";
import { Home, Transactions, Expenses, Bills } from "./screens-money";
import { Budgets, Pots, Challenge, Ledger } from "./screens-plan";
import { Accounts, TBills, Invest, Projects, Fees } from "./screens-wealth";
import { Mortgage } from "./mortgage";
import { Settings } from "./settings";
import { Onboarding } from "./onboarding";
import { YearEnd } from "./yearend";
import { SignIn, SignUp, ForgotPassword, ResetPassword, InviteAccept } from "./auth";
import { Income } from "./income";
import { AssistantPage, AssistantPanel, FloatingComposer, useAssistant } from "./assistant";

const SCREENS = {
  assistant: AssistantPage, yearend: YearEnd, income: Income, home: Home, transactions: Transactions, expenses: Expenses, bills: Bills,
  budgets: Budgets, pots: Pots, challenge: Challenge, ledger: Ledger,
  accounts: Accounts, mortgage: Mortgage, tbills: TBills, invest: Invest,
  projects: Projects, fees: Fees, settings: Settings, onboarding: Onboarding,
  signin: SignIn, signup: SignUp, forgot: ForgotPassword, reset: ResetPassword, invite: InviteAccept,
};

// Auth screens live outside the app shell, like onboarding: no sidebar,
// no assistant dock. They draw their own centred card.
const BARE = ["signin", "signup", "forgot", "reset", "invite"];

function useHashScreen() {
  const read = () => (window.location.hash.slice(1) in SCREENS ? window.location.hash.slice(1) : "home");
  const [screen, setScreen] = useState(read);
  useEffect(() => {
    const onChange = () => setScreen(read());
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return screen;
}

function Sidebar({ screen, collapsed, onToggle }) {
  return (
    <aside
      className={`sticky top-0 flex h-screen shrink-0 flex-col gap-4 bg-content1 px-3 py-5 shadow-medium transition-[width] duration-200 ${collapsed ? "w-[76px]" : "w-64"}`}
    >
      <div className={`flex items-center gap-3 px-2 ${collapsed ? "justify-center" : ""}`}>
        <Logo className="h-9 w-9" />
        {!collapsed && <span className="text-lg font-bold">Money<span className="text-primary">Matters</span></span>}
      </div>

      <nav aria-label="Main" className="mm-scroll flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pr-1">
        {NAV.map(([group, items], gi) => (
          <div key={group} className="flex flex-col gap-0.5">
            {collapsed
              ? gi > 0 && <div className="mx-3 my-1 h-px bg-default-200" />
              : <span className="px-3 pb-1 text-[11px] font-bold uppercase tracking-widest text-default-400">{group}</span>}
            {items.map(([key, label]) => {
              const active = key === screen;
              const link = (
                <a
                  key={key}
                  href={`#${key}`}
                  aria-label={label}
                  aria-current={active ? "page" : undefined}
                  className={`relative flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-primary ${collapsed ? "justify-center" : ""} ${active ? "bg-primary-50 font-semibold text-primary" : "text-default-500 hover:bg-default-100 hover:text-foreground"}`}
                >
                  {active && <span className="absolute -left-3 top-1/4 h-1/2 w-1 rounded-r bg-primary" />}
                  <Icon name={key} className="h-5 w-5 shrink-0" />
                  {!collapsed && label}
                </a>
              );
              return collapsed
                ? <Tooltip key={key} content={label} placement="right" delay={150}>{link}</Tooltip>
                : link;
            })}
          </div>
        ))}
      </nav>

      <div className={`flex items-center gap-2 ${collapsed ? "flex-col" : ""}`}>
        <div className={`flex min-w-0 flex-1 items-center gap-2 rounded-2xl bg-default-100 p-2 ${collapsed ? "bg-transparent" : ""}`}>
          <Avatar size="sm" name="SA" color="primary" />
          {!collapsed && (
            <div className="min-w-0 leading-tight">
              <p className="truncate text-sm font-semibold">Sam</p>
              <p className="truncate text-xs text-default-500">Sample Home, Admin</p>
            </div>
          )}
        </div>
        <Tooltip content={collapsed ? "Expand sidebar" : "Collapse sidebar"} placement="right">
          <Button isIconOnly size="sm" variant="flat" radius="full" aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} onPress={onToggle}>
            <Icon name={collapsed ? "chevron-right" : "chevron-left"} className="h-4 w-4" />
          </Button>
        </Tooltip>
      </div>
    </aside>
  );
}

function App() {
  const screen = useHashScreen();
  const assistant = useAssistant();
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem("mm-sidebar") === "collapsed");
  const [dark, setDark] = useState(() => document.documentElement.getAttribute("data-theme") === "dark");

  useEffect(() => { window.scrollTo(0, 0); }, [screen]);

  const toggleSidebar = () => {
    const next = !collapsed;
    setCollapsed(next);
    localStorage.setItem("mm-sidebar", next ? "collapsed" : "expanded");
  };
  const toggleDark = (isDark) => {
    setDark(isDark);
    const theme = isDark ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", theme);
    document.documentElement.classList.toggle("dark", isDark);
    localStorage.setItem("mm-theme", theme);
  };

  const Screen = SCREENS[screen];
  const showDock = screen !== "onboarding" && !BARE.includes(screen);
  const bare = BARE.includes(screen);
  return (
    <div className="flex min-h-screen text-foreground">
      {showDock && <Sidebar screen={screen} collapsed={collapsed} onToggle={toggleSidebar} />}
      <Tooltip content={dark ? "Switch to light" : "Switch to dark"} placement="left">
        <Button isIconOnly radius="full" variant="flat" aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}
          onPress={() => toggleDark(!dark)} className="mm-glass fixed right-5 top-5 z-40 h-11 w-11 min-w-0 shadow-medium">
          <Icon name={dark ? "sun" : "moon"} className="h-5 w-5" />
        </Button>
      </Tooltip>
      <main className={`min-w-0 flex-1 pt-6 ${bare ? "pl-4 pr-20" : "pl-8 pr-20"} ${showDock ? "pb-24" : "pb-6"}`}>
        <div className="mx-auto w-full max-w-7xl"><Screen assistant={assistant} /></div>
      </main>
      {showDock && screen !== "assistant" && <FloatingComposer assistant={assistant} />}
      {showDock && screen !== "assistant" && <AssistantPanel assistant={assistant} />}
    </div>
  );
}

createRoot(document.getElementById("root")).render(
  <HeroUIProvider><App /></HeroUIProvider>,
);
