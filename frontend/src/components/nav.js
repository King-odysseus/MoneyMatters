// The one map of the app: sidebar links ("sections") and the pages shown as
// tabs inside each. Routes are unchanged; only how they are grouped lives here.
import {
  IconAssistant, IconBudgets, IconDashboard, IconInvestments, IconLedger, IconNetWorth, IconProjects,
  IconSettings, IconTransactions, IconYearEnd,
} from "./icons";

const page = (to, label) => ({ to, label });
const section = (label, Icon, pages) => ({ to: pages[0].to, label, Icon, pages });

export const NAV = [
  ["Everyday", [
    section("Home", IconDashboard, [page("/", "Overview"), page("/payday", "Until payday"), page("/forecast", "Forecast"), page("/calendar", "Calendar")]),
    section("Money", IconTransactions, [
      page("/transactions", "All entries"), page("/income", "Income"), page("/expenses", "One-off spending"),
      page("/bills", "Recurring bills"), page("/shared", "Who owes whom"),
    ]),
  ]],
  ["Plan", [
    section("Budgets and pots", IconBudgets, [
      page("/budgets", "Budgets"), page("/pots", "Pots and goals"), page("/challenge", "Savings challenge"),
    ]),
    section("Year", IconLedger, [
      page("/ledger", "Year ledger"), page("/reports", "Reports"), page("/checkup", "Monthly check-up"),
      page("/yearend", "Year close-out"), page("/summary", "Monthly summary"),
    ]),
  ]],
  ["Wealth", [
    section("Net worth", IconNetWorth, [page("/networth", "Summary"), page("/accounts", "Accounts"), page("/mortgage", "Mortgage"), page("/debts", "Debt payoff")]),
    section("Investments", IconInvestments, [page("/investments", "Investments"), page("/tbills", "T-Bills")]),
    section("Property and fees", IconProjects, [page("/projects", "Property and projects"), page("/fees", "Fees"), page("/renewals", "Renewals")]),
  ]],
  ["Help and settings", [
    section("Assistant", IconAssistant, [page("/assistant", "Assistant")]),
    section("Setup guide", IconYearEnd, [page("/setup", "Setup guide")]),
    section("Settings", IconSettings, [page("/settings", "Settings"), page("/data", "Import and export"), page("/history", "Change history")]),
  ]],
];

export const SECTIONS = NAV.flatMap(([, sections]) => sections);

// Home and Settings cannot be hidden: without them there is no way back.
export const ALWAYS_SHOWN = ["/", "/settings"];

export const sectionFor = (pathname) => SECTIONS.find((s) => s.pages.some((p) => p.to === pathname));

// "Hidden" is stored per page, so choices saved before pages were grouped still apply.
export const visiblePages = (item, hidden) =>
  item.pages.filter((p) => ALWAYS_SHOWN.includes(p.to) || !hidden.includes(p.to));
