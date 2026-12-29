import React from "react";
import { Button, Card, CardBody } from "@heroui/react";

const PATHS = {
  home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/>',
  transactions: '<path d="M7 4v14"/><path d="M3 14l4 4 4-4"/><path d="M17 20V6"/><path d="M13 10l4-4 4 4"/>',
  expenses: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18"/><path d="M7 15h3"/>',
  income: '<path d="M12 20V6"/><path d="M6 12l6-6 6 6"/><path d="M5 20h14"/>',
  bills: '<path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 4v5h-5"/>',
  budgets: '<circle cx="12" cy="12" r="9"/><path d="M12 3v9l6 4"/>',
  pots: '<path d="M5 9h14l-1 11H6z"/><path d="M8 9V6a4 4 0 0 1 8 0v3"/>',
  accounts: '<path d="M3 10l9-6 9 6"/><path d="M5 10v8M10 10v8M14 10v8M19 10v8"/><path d="M3 20h18"/>',
  mortgage: '<path d="M4 20V9l8-5 8 5v11"/><path d="M9 20v-6h6v6"/>',
  tbills: '<path d="M4 19V5"/><path d="M4 19h16"/><path d="M8 15l4-4 3 3 5-6"/>',
  invest: '<path d="M12 3l2.5 5.5L20 9l-4 4 1 6-5-3-5 3 1-6-4-4 5.5-.5z"/>',
  projects: '<rect x="4" y="3" width="10" height="18"/><path d="M14 9h6v12h-6"/><path d="M8 7h2M8 11h2M8 15h2"/>',
  challenge: '<path d="M8 21h8M12 17v4"/><path d="M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3"/>',
  ledger: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',
  fees: '<path d="M12 3l9 4-9 4-9-4z"/><path d="M6 10v5c0 1.5 3 3 6 3s6-1.5 6-3v-5"/>',
  settings: '<path d="M4 7h9"/><path d="M17 7h3"/><circle cx="15" cy="7" r="2"/><path d="M4 17h3"/><path d="M11 17h9"/><circle cx="9" cy="17" r="2"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M19 5l-1.5 1.5M6.5 17.5L5 19"/>',
  moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/>',
  onboarding: '<path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/><path d="M19 15l.7 1.8L21.5 17.5l-1.8.7L19 20l-.7-1.8-1.8-.7 1.8-.7z"/>',
  assistant: '<path d="M21 12a8 8 0 0 1-11.5 7.2L4 20l1-4.5A8 8 0 1 1 21 12z"/><path d="M9 11h6M9 14h3"/>',
  signin: '<circle cx="10" cy="8" r="4"/><path d="M3 21v-1a6 6 0 0 1 6-6h2"/><path d="M15 18h6M18 15l3 3-3 3"/>',
  send: '<path d="M5 12h14"/><path d="M13 6l6 6-6 6"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  attach: '<path d="M20 11.5l-8.5 8.5a5 5 0 0 1-7-7L13 4.5a3.5 3.5 0 0 1 5 5L9.5 18a2 2 0 0 1-3-3L14 7.5"/>',
  file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>',
  upload: '<path d="M12 16V4"/><path d="M7 9l5-5 5 5"/><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/>',
  check: '<polyline points="5 12 10 17 19 7"/>',
  yearend: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/><path d="M9 15l2 2 4-4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  "chevron-left": '<polyline points="15 18 9 12 15 6"/>',
  "chevron-right": '<polyline points="9 18 15 12 9 6"/>',
};

export function Icon({ name, className = "h-5 w-5" }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: PATHS[name] || PATHS.home }}
    />
  );
}

export function PageHead({ title, sub, children }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">{title}</h1>
        {sub && <p className="mt-1 text-sm text-default-500">{sub}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

export function Stat({ label, value, hint, tone, hero, spark }) {
  const toneClass = tone === "good" ? "text-success" : tone === "bad" ? "text-danger" : "";
  return (
    <Card shadow="md" radius="lg" className={hero ? "bg-gradient-to-br from-primary to-[#4f8df5] text-primary-foreground" : ""}>
      <CardBody className="flex-row items-end justify-between gap-3 p-5">
        <div className="flex min-w-0 flex-col gap-1">
          <span className={`text-sm ${hero ? "text-primary-foreground/80" : "text-default-500"}`}>{label}</span>
          <span className={`text-2xl font-bold tabular-nums ${toneClass}`}>{value}</span>
          {hint && <span className={`text-xs ${hero ? "text-primary-foreground/80" : "text-default-500"}`}>{hint}</span>}
        </div>
        {spark}
      </CardBody>
    </Card>
  );
}

// Brand mark: a money bag in a gold to bronze gradient. The dollar sign is a fixed
// dark brown so it stays readable on the gold in both light and dark themes.
export function Logo({ className = "h-9 w-9" }) {
  return (
    <svg viewBox="0 0 32 32" className={`shrink-0 ${className}`} aria-hidden="true">
      <defs>
        <linearGradient id="mm-bag-gold" x1="6" y1="3" x2="26" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#f6dc86" />
          <stop offset="0.5" stopColor="#d9a73c" />
          <stop offset="1" stopColor="#a5651d" />
        </linearGradient>
      </defs>
      <path fill="url(#mm-bag-gold)" d="M10.6 2.6c1.7 1.3 3.4 1.9 5.4 1.9s3.7-.6 5.4-1.9l-1.7 5.5h-7.4z" />
      <path fill="url(#mm-bag-gold)" d="M12 9h8c5.6 3.4 8.4 9.2 8.4 14.1 0 3.6-2.7 5.9-6.6 5.9H10.2c-3.9 0-6.6-2.3-6.6-5.9C3.6 18.2 6.4 12.4 12 9z" />
      <path fill="none" stroke="#4a2f0b" strokeWidth="1.7" strokeLinecap="round" d="M16 13.6v12.6M19.2 17.3c0-1.5-1.4-2.4-3.2-2.4s-3.2.9-3.2 2.3c0 1.5 1.4 2 3.2 2.5s3.2 1 3.2 2.6-1.4 2.4-3.2 2.4-3.2-.9-3.2-2.4" />
    </svg>
  );
}

export function StatRow({ children, cols = 4 }) {
  const grid = { 3: "sm:grid-cols-3", 4: "sm:grid-cols-2 lg:grid-cols-4" }[cols];
  return <div className={`mb-4 grid grid-cols-1 gap-4 ${grid}`}>{children}</div>;
}

export const OWNER_COLOR = { Sam: "primary", Alex: "secondary", Joint: "default" };

// One flat CSV so it opens in Excel and stays easy to validate: every row says
// which section it belongs to, then a name and up to two amounts.
const TEMPLATE_GUIDE = [
  ["accounts", "One row per account. Amount is the balance today."],
  ["income", "One row per source of money in (salary, benefit, side income). Amount is what arrives each month."],
  ["pots", "One row per pot. Amount is the goal, Extra is what is saved so far."],
  ["bills", "One row per monthly bill. Amount is what it costs each month."],
  ["mortgage", "Rows named loan, deposit, start, years, rate and payment. Amount holds the value."],
  ["ledger", "One row per month. Amount is money in, Extra is money spent."],
];
const TEMPLATE_ROWS = [
  ["section", "name", "amount", "extra", "note"],
  ["accounts", "Current account", "3200", "", "Delete this example row"],
  ["income", "Salary", "2200", "", "Per month"],
  ["pots", "Emergency fund", "6000", "4000", "Goal, then saved so far"],
  ["bills", "Energy", "125", "", "Per month"],
  ["mortgage", "loan", "139800", "", "Amount borrowed"],
  ["mortgage", "rate", "4.1", "", "Percent"],
  ["ledger", "2026-01", "3800", "3010", "Money in, then money spent"],
];

function downloadTemplate() {
  const csv = TEMPLATE_ROWS.map((r) => r.map((c) => `"${c}"`).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "money-matters-import-template.csv";
  link.click();
  URL.revokeObjectURL(url);
}

export function ImportTemplate() {
  return (
    <Card shadow="sm" radius="lg" className="mm-glass-soft">
      <CardBody className="gap-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold">Not sure how to lay out your data?</p>
            <p className="text-xs text-default-500">Download the template, fill it in with Excel, then upload it here.</p>
          </div>
          <Button radius="full" variant="flat" color="primary" onPress={downloadTemplate} startContent={<Icon name="upload" className="h-4 w-4 rotate-180" />}>
            Download template
          </Button>
        </div>
        <ul className="flex flex-col gap-1 text-xs text-default-600">
          {TEMPLATE_GUIDE.map(([name, text]) => (
            <li key={name}><span className="font-semibold">{name}</span>: {text}</li>
          ))}
        </ul>
      </CardBody>
    </Card>
  );
}
