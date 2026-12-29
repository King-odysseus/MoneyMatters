import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Button, Card, CardBody, Checkbox, Chip, Input, Progress, Select, SelectItem, Switch, Tab, Tabs,
} from "@heroui/react";
import { gbp } from "./data";
import { Icon, ImportTemplate, Logo } from "./ui";

const STEPS = [
  ["import", "Start", "Import a workbook or begin fresh"],
  ["household", "Your household", "Who is using the app"],
  ["accounts", "Accounts", "Where your money sits today"],
  ["income", "Money in", "Salary and other income"],
  ["pots", "Pots and goals", "What you are saving for"],
  ["bills", "Recurring bills", "What leaves every month"],
  ["mortgage", "Mortgage", "If you have one"],
  ["review", "All set", "Check and start"],
];

const SUGGESTED_ACCOUNTS = [
  ["Current account", "3200"], ["Savings account", "6200"], ["Cash", "150"], ["Credit card", "0"],
];
const SUGGESTED_INCOME = [
  ["Salary", "2200"], ["Second salary", "1600"], ["Child benefit", "25"], ["Pension", "0"],
  ["Side income", "0"], ["Rent received", "0"],
];
const SUGGESTED_POTS = [
  ["Emergency fund", "6000", "4000"], ["Holiday", "2000", "1300"], ["Car", "1500", "900"],
  ["Christmas", "800", "0"], ["Home repairs", "3000", "250"], ["Children", "1200", "300"],
];
const SUGGESTED_BILLS = [
  ["Rent or mortgage", "1200"], ["Council tax", "165"], ["Energy", "125"], ["Water", "38"],
  ["Internet", "35"], ["Phone", "28"], ["Car insurance", "42"], ["Childcare", "320"], ["Streaming", "18"],
];

// What the assistant "finds" in a workbook. A real import would read the uploaded
// file on the server; this preview always detects the same sample sheets.
const DETECTED = {
  accounts: { label: "Accounts", found: "2 accounts, 9,400 pounds in total", data: { "Current account": ["3200"], "Savings account": ["6200"] } },
  income: { label: "Money in", found: "2 salaries, 3,800 pounds a month", data: { Salary: ["2200"], "Second salary": ["1600"] } },
  pots: { label: "Pots and goals", found: "3 pots with goals and saved amounts", data: { "Emergency fund": ["6000", "4000"], Holiday: ["2000", "1300"], Car: ["1500", "900"] } },
  bills: { label: "Recurring bills", found: "5 bills, 1,680 pounds a month", data: { "Rent or mortgage": ["1200"], Energy: ["125"], Phone: ["28"], "Car insurance": ["42"], Childcare: ["320"] } },
  mortgage: { label: "Mortgage tracker", found: "139,800 pounds over 17 years, 2 rate periods", data: { has: true, value: "200000", deposit: "60200", start: "2025-08", years: "17", rate: "4.1", payment: "951.74" } },
  history: { label: "Monthly ledger history", found: "12 months of income and spending", data: null },
};

const num = (v) => Number(String(v).replace(/[^0-9.]/g, "")) || 0;

function Stepper({ index }) {
  return (
    <ol className="flex flex-col gap-1">
      {STEPS.map(([key, title, hint], i) => {
        const done = i < index;
        const active = i === index;
        return (
          <li key={key} className={`flex items-center gap-3 rounded-2xl px-3 py-2.5 ${active ? "mm-glass-soft" : ""}`}>
            <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold ${done ? "bg-success text-success-foreground" : active ? "bg-primary text-primary-foreground" : "bg-default-100 text-default-500"}`}>
              {done ? "\u2713" : i + 1}
            </span>
            <span className="min-w-0 leading-tight">
              <span className={`block text-sm ${active ? "font-bold" : "font-medium"}`}>{title}</span>
              <span className="block truncate text-xs text-default-500">{hint}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function ImportStep({ onApply, onFresh }) {
  const [file, setFile] = useState(null);
  const [reading, setReading] = useState(false);
  const [picked, setPicked] = useState(() => Object.keys(DETECTED));
  const [dragging, setDragging] = useState(false);
  const input = useRef(null);
  const timer = useRef(null);

  useEffect(() => () => clearTimeout(timer.current), []);

  const take = (f) => {
    if (!f) return;
    setFile(f);
    setReading(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setReading(false), 1400);
  };
  const clear = () => { setFile(null); setReading(false); };

  if (!file) {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-sm text-default-500">Already keep a spreadsheet? Drop it here and the assistant will read it and fill in the next steps for you.</p>
        <label
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => { e.preventDefault(); setDragging(false); take(e.dataTransfer.files?.[0]); }}
          className={`mm-glass-soft flex cursor-pointer flex-col items-center gap-3 rounded-3xl border-2 border-dashed px-6 py-12 text-center transition-colors ${dragging ? "border-primary" : "border-default-300"}`}
        >
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-primary-50 text-primary"><Icon name="upload" className="h-6 w-6" /></span>
          <span className="text-base font-semibold">Drop your Excel file here</span>
          <span className="text-sm text-default-500">or click to choose a file. Works with .xlsx, .xls and .csv</span>
          <input ref={input} type="file" accept=".xlsx,.xls,.csv" className="sr-only" aria-label="Choose a spreadsheet" onChange={(e) => take(e.target.files?.[0])} />
        </label>
        <div className="flex items-center gap-3">
          <span className="h-px flex-1 bg-default-200" />
          <span className="text-xs uppercase tracking-widest text-default-400">or</span>
          <span className="h-px flex-1 bg-default-200" />
        </div>
        <ImportTemplate />
        <Button radius="full" variant="flat" onPress={onFresh}>Start fresh and type it in</Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="mm-glass-soft flex items-center justify-between gap-3 rounded-2xl px-4 py-3">
        <span className="flex min-w-0 items-center gap-3">
          <Icon name="file" className="h-5 w-5 shrink-0 text-primary" />
          <span className="truncate text-sm font-semibold">{file.name}</span>
        </span>
        <Button size="sm" variant="light" radius="full" onPress={clear}>Choose another</Button>
      </div>
      {reading ? (
        <div className="flex flex-col gap-2 py-6">
          <p className="text-sm font-medium">Reading your workbook and looking for accounts, pots, bills and a mortgage...</p>
          <Progress aria-label="Reading the file" isIndeterminate size="sm" color="primary" />
        </div>
      ) : (
        <>
          <p className="text-sm text-default-500">Here is what the assistant found. Untick anything you do not want to bring in. You can check and change every figure in the next steps.</p>
          <div className="flex flex-col gap-2">
            {Object.entries(DETECTED).map(([key, d]) => (
              <div key={key} className="mm-glass-soft flex items-center gap-3 rounded-2xl px-3 py-2.5">
                <Checkbox isSelected={picked.includes(key)}
                  onValueChange={(on) => setPicked((cur) => (on ? [...cur, key] : cur.filter((k) => k !== key)))}>
                  <span className="text-sm font-semibold">{d.label}</span>
                </Checkbox>
                <span className="ml-auto text-right text-xs text-default-500">{d.found}</span>
              </div>
            ))}
          </div>
          <Button radius="full" color="primary" isDisabled={picked.length === 0} onPress={() => onApply(picked, file.name)}
            endContent={<Icon name="chevron-right" className="h-4 w-4" />}>
            Fill in the next steps
          </Button>
        </>
      )}
    </div>
  );
}

function Household({ data, set }) {
  const names = data.people;
  const setCount = (c) => set({ people: Array.from({ length: c }, (_, i) => names[i] ?? "") });
  return (
    <div className="flex flex-col gap-5">
      <Input label="Household name" placeholder="The Smith household" value={data.name} onValueChange={(v) => set({ name: v })} />
      <Select label="Main currency" selectedKeys={[data.currency]} onSelectionChange={(k) => set({ currency: [...k][0] ?? data.currency })}>
        <SelectItem key="GBP">GBP, British pound</SelectItem>
        <SelectItem key="USD">USD, US dollar</SelectItem>
        <SelectItem key="EUR">EUR, euro</SelectItem>
      </Select>
      <div>
        <p className="mb-2 text-sm font-semibold">How many people will use this?</p>
        <Tabs aria-label="Number of people" radius="full" selectedKey={String(names.length)} onSelectionChange={(k) => setCount(Number(k))}>
          {[1, 2, 3, 4, 5].map((n) => <Tab key={String(n)} title={String(n)} />)}
        </Tabs>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {names.map((n, i) => (
          <Input key={i} label={i === 0 ? "You" : `Person ${i + 1}`} placeholder="First name" value={n}
            onValueChange={(v) => set({ people: names.map((x, j) => (j === i ? v : x)) })}
            description={i === 0 ? "You are the admin" : "They get an invite link"} />
        ))}
      </div>
      <Switch isSelected={data.sharedFinance} onValueChange={(v) => set({ sharedFinance: v })}>
        <span className="text-sm">We share money and want a Joint view</span>
      </Switch>
    </div>
  );
}

function Pickable({ title, hint, items, chosen, onToggle, onValue, valueLabel, extra }) {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-default-500">{hint}</p>
      <div className="flex flex-col gap-2">
        {items.map(([name, ...rest]) => {
          const on = chosen[name] != null;
          return (
            <div key={name} className={`flex flex-wrap items-center gap-3 rounded-2xl px-3 py-2 ${on ? "mm-glass-soft" : ""}`}>
              <Checkbox isSelected={on} onValueChange={() => onToggle(name, rest)} className="min-w-44 flex-1">{name}</Checkbox>
              {on && (
                <div className="flex items-center gap-2">
                  <Input aria-label={`${name} ${valueLabel}`} size="sm" className="w-32" startContent="£" inputMode="decimal"
                    value={chosen[name][0]} onValueChange={(v) => onValue(name, 0, v)} label={valueLabel} />
                  {extra && (
                    <Input aria-label={`${name} ${extra}`} size="sm" className="w-32" startContent="£" inputMode="decimal"
                      value={chosen[name][1]} onValueChange={(v) => onValue(name, 1, v)} label={extra} />
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <p className="sr-only">{title}</p>
    </div>
  );
}

function Mortgage({ data, set }) {
  const m = data.mortgage;
  const up = (patch) => set({ mortgage: { ...m, ...patch } });
  return (
    <div className="flex flex-col gap-5">
      <Switch isSelected={m.has} onValueChange={(v) => up({ has: v })}><span className="text-sm">We have a mortgage</span></Switch>
      {m.has ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <Input label="Home value" startContent="£" inputMode="decimal" value={m.value} onValueChange={(v) => up({ value: v })} />
          <Input label="Deposit paid" startContent="£" inputMode="decimal" value={m.deposit} onValueChange={(v) => up({ deposit: v })} />
          <Input label="Started in" type="month" value={m.start} onValueChange={(v) => up({ start: v })} />
          <Input label="Length in years" inputMode="numeric" value={m.years} onValueChange={(v) => up({ years: v })} />
          <Input label="Interest rate now" endContent="%" inputMode="decimal" value={m.rate} onValueChange={(v) => up({ rate: v })} />
          <Input label="Monthly payment" startContent="£" inputMode="decimal" value={m.payment} onValueChange={(v) => up({ payment: v })} />
          <p className="text-xs text-default-500 sm:col-span-2">You can add later rate changes and payment changes, and record each monthly payment, on the Mortgage page.</p>
        </div>
      ) : (
        <p className="text-sm text-default-500">No problem. You can add a mortgage any time from the Mortgage page.</p>
      )}
    </div>
  );
}

function Review({ data, accounts, income, pots, bills }) {
  const cash = Object.values(accounts).reduce((s, v) => s + num(v[0]), 0);
  const incomeTotal = Object.values(income).reduce((s, v) => s + num(v[0]), 0);
  const potTotal = Object.values(pots).reduce((s, v) => s + num(v[1]), 0);
  const billTotal = Object.values(bills).reduce((s, v) => s + num(v[0]), 0);
  const people = data.people.filter(Boolean);
  const rows = [
    ...(data.importedFrom ? [["Imported from", data.importedFrom]] : []),
    ["Household", `${data.name || "My household"}, ${data.people.length} ${data.people.length === 1 ? "person" : "people"}${people.length ? ` (${people.join(", ")})` : ""}`],
    ["Accounts", `${Object.keys(accounts).length} accounts, ${gbp(cash)} in total`],
    ["Money in", `${Object.keys(income).length} sources, ${gbp(incomeTotal)} a month`],
    ["Pots", `${Object.keys(pots).length} pots, ${gbp(potTotal)} already saved`],
    ["Recurring bills", `${Object.keys(bills).length} bills, ${gbp(billTotal)} a month`],
    ["Mortgage", data.mortgage.has ? `${gbp(num(data.mortgage.value) - num(data.mortgage.deposit))} borrowed over ${data.mortgage.years} years at ${data.mortgage.rate}%` : "None"],
  ];
  return (
    <div className="flex flex-col gap-3">
      {rows.map(([k, v]) => (
        <div key={k} className="mm-glass-soft flex items-center justify-between gap-4 rounded-2xl px-4 py-3">
          <span className="text-sm text-default-500">{k}</span>
          <span className="text-right text-sm font-semibold">{v}</span>
        </div>
      ))}
      <p className="text-sm text-default-500">Your starting balances become the opening figures for the year ledger. Everything can be changed later in Settings.</p>
    </div>
  );
}

export function Onboarding() {
  const [index, setIndex] = useState(0);
  const [data, setData] = useState({
    name: "", currency: "GBP", people: ["", ""], sharedFinance: true,
    mortgage: { has: true, value: "200000", deposit: "60200", start: "2025-08", years: "17", rate: "4.1", payment: "951.74" },
  });
  const [accounts, setAccounts] = useState({ "Current account": ["3200"], "Savings account": ["6200"] });
  const [income, setIncome] = useState({ Salary: ["2200"] });
  const [pots, setPots] = useState({ "Emergency fund": ["6000", "4000"], Holiday: ["2000", "1300"] });
  const [bills, setBills] = useState({ "Rent or mortgage": ["1200"], Energy: ["125"], Internet: ["35"] });
  const set = (patch) => setData((d) => ({ ...d, ...patch }));

  const applyImport = (picked, fileName) => {
    if (picked.includes("accounts")) setAccounts(DETECTED.accounts.data);
    if (picked.includes("income")) setIncome(DETECTED.income.data);
    if (picked.includes("pots")) setPots(DETECTED.pots.data);
    if (picked.includes("bills")) setBills(DETECTED.bills.data);
    if (picked.includes("mortgage")) set({ mortgage: DETECTED.mortgage.data, importedFrom: fileName });
    else set({ importedFrom: fileName });
    setIndex(1);
  };

  const toggleIn = (setter) => (name, rest) => setter((cur) => {
    const next = { ...cur };
    if (next[name]) delete next[name]; else next[name] = rest;
    return next;
  });
  const valueIn = (setter) => (name, i, v) => setter((cur) => ({ ...cur, [name]: cur[name].map((x, j) => (j === i ? v : x)) }));

  const [key, title] = STEPS[index];
  const last = index === STEPS.length - 1;
  const importing = key === "import";
  const pct = useMemo(() => ((index + 1) / STEPS.length) * 100, [index]);

  const body = {
    import: <ImportStep onApply={applyImport} onFresh={() => setIndex(1)} />,
    household: <Household data={data} set={set} />,
    accounts: <Pickable title="Accounts" hint="Tick every account you keep, and type what is in it today. These become your opening balances."
      items={SUGGESTED_ACCOUNTS} chosen={accounts} onToggle={toggleIn(setAccounts)} onValue={valueIn(setAccounts)} valueLabel="Balance today" />,
    income: <Pickable title="Money in" hint="Tick every source of money that arrives each month and type how much. This is what Home shows as money in. You can change a source from a chosen month later, for a pay rise."
      items={SUGGESTED_INCOME} chosen={income} onToggle={toggleIn(setIncome)} onValue={valueIn(setIncome)} valueLabel="Per month" />,
    pots: <Pickable title="Pots" hint="Pots are slices of your savings, so money is never counted twice. Pick some and set a goal and what is already in each."
      items={SUGGESTED_POTS} chosen={pots} onToggle={toggleIn(setPots)} onValue={valueIn(setPots)} valueLabel="Goal" extra="Saved so far" />,
    bills: <Pickable title="Bills" hint="Tick the bills that repeat every month and set the amount. You can switch single months off later."
      items={SUGGESTED_BILLS} chosen={bills} onToggle={toggleIn(setBills)} onValue={valueIn(setBills)} valueLabel="Per month" />,
    mortgage: <Mortgage data={data} set={set} />,
    review: <Review data={data} accounts={accounts} income={income} pots={pots} bills={bills} />,
  }[key];

  return (
    <div className="mx-auto grid min-h-[calc(100vh-3rem)] max-w-5xl items-center gap-5 md:grid-cols-[17rem_1fr]">
      <Card shadow="md" radius="lg" className="mm-glass">
        <CardBody className="gap-5 p-5">
          <div className="flex items-center gap-3 px-1">
            <Logo className="h-9 w-9" />
            <span className="text-lg font-bold">Money<span className="text-primary">Matters</span></span>
          </div>
          <Stepper index={index} />
        </CardBody>
      </Card>

      <Card shadow="lg" radius="lg" className="mm-glass">
        <CardBody className="gap-5 p-7">
          <div className="flex items-start justify-between gap-3">
            <div>
              <Chip size="sm" variant="flat" color="primary">Step {index + 1} of {STEPS.length}</Chip>
              <h1 className="mt-2 text-2xl font-bold tracking-tight">{last ? "You are ready to go" : title}</h1>
            </div>
            <Button as="a" href="#home" variant="light" radius="full" size="sm">Skip for now</Button>
          </div>
          <Progress aria-label="Setup progress" size="sm" value={pct} color="primary" />
          <div className="min-h-[22rem]">{body}</div>
          <div className="flex items-center justify-between">
            <Button radius="full" variant="flat" isDisabled={index === 0} onPress={() => setIndex(index - 1)}>Back</Button>
            {last
              ? <Button as="a" href="#home" radius="full" color="primary" endContent={<Icon name="chevron-right" className="h-4 w-4" />}>Open my dashboard</Button>
              : <Button radius="full" color="primary" variant={importing ? "light" : "solid"} onPress={() => setIndex(index + 1)} endContent={<Icon name="chevron-right" className="h-4 w-4" />}>{importing ? "Skip import" : "Continue"}</Button>}
          </div>
        </CardBody>
      </Card>
    </div>
  );
}
