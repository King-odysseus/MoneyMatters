import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Autocomplete,
  AutocompleteItem,
  Avatar,
  Button,
  Card,
  CardBody,
  CardHeader,
  DatePicker,
  Input,
  Select,
  SelectItem,
  Tab,
  Tabs,
} from "@heroui/react";
import { CalendarDate } from "@internationalized/date";
import { api, currency, get } from "../api";
import { useAuth } from "../auth";
import { PageHead, Stat, StatRow } from "../components/ui";

// Money in, built to match the mockup at mockup.html#income: a stats row,
// This month / Whole year tabs, a list of money-in entries and a "Record
// money in" form on the right. The ledger has no recurring-income model yet
// (docs/MOCKUP_PARITY.md marks it for backend work), so every entry is a
// transaction of the two kinds the ledger counts as income (INCOME, REFUND).
// The API has no kind filter, so the page walks all pages of
// /api/transactions/ and filters client-side, like the Transactions page.
const INCOME_KINDS = new Set(["INCOME", "REFUND"]);
const KIND_LABEL = { INCOME: "Income", REFUND: "Refund" };
const INCOME_CATEGORIES = ["Salary", "Bonus", "Interest", "Dividends",
  "Child benefit", "Pension", "Gift", "Refund", "Rent received", "Other"];
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"];

// Dates travel as plain YYYY-MM-DD; build strings from CalendarDate parts,
// never toISOString(), which shifts the day across timezones.
function toIsoDate(d) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.year}-${pad(d.month)}-${pad(d.day)}`;
}

// Local parts avoid any timezone shift; the date library has no static
// CalendarDate.today().
function today() {
  const now = new Date();
  return new CalendarDate(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

function initials(name) {
  return String(name || "?").trim().slice(0, 2).toUpperCase();
}

export default function Income() {
  const { me } = useAuth();
  const canWrite = me?.profile?.permission_role !== "VIEWER";

  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  const [view, setView] = useState("month");
  const [baseCurrency, setBase] = useState("GBP");

  // "Record money in" form state (the mockup's right-hand card).
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ category: "", amount: "", kind: "INCOME", notes: "" });
  const [dateValue, setDateValue] = useState(today);
  const [saving, setSaving] = useState(false);

  async function loadRows() {
    const out = [];
    let next = "/api/transactions/";
    while (next) {
      const page = await get(next);
      out.push(...page.results);
      next = page.next ? new URL(page.next, window.location.origin).pathname + new URL(page.next).search : null;
    }
    return out.filter((tx) => INCOME_KINDS.has(tx.kind));
  }

  useEffect(() => {
    let alive = true;
    async function load() {
      const income = await loadRows();
      if (!alive) return;
      setRows(income);
      const cur = await get("/api/currencies/");
      if (alive) setBase(cur.base_currency);
    }
    load().catch((e) => alive && setError(e.message));
    return () => { alive = false; };
  }, []);

  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const monthPrefix = `${year}-${String(month).padStart(2, "0")}`;

  const inMonth = useMemo(
    () => (rows || []).filter((tx) => tx.date.startsWith(monthPrefix)),
    [rows, monthPrefix],
  );
  const inYear = useMemo(
    () => (rows || []).filter((tx) => tx.date.startsWith(String(year))),
    [rows, year],
  );

  if (error && !rows) return <p className="text-danger" role="alert">{error}</p>;
  if (!rows) return <p className="text-default-500">Loading money in...</p>;

  const visible = view === "month" ? inMonth : inYear;
  const sum = (list) => list.reduce((s, tx) => s + Number(tx.amount), 0);
  const monthTotal = sum(inMonth);
  const yearTotal = sum(inYear);
  const largest = rows.reduce(
    (best, tx) => (best === null || Number(tx.amount) > Number(best.amount) ? tx : best),
    null,
  );

  const amount = Number(form.amount);
  const valid = Number.isFinite(amount) && amount > 0 && String(form.category).trim() !== "";

  async function saveEntry() {
    if (!valid || !canWrite) return;
    setSaving(true);
    setError("");
    try {
      await api("/api/transactions/", {
        method: "POST",
        body: {
          date: toIsoDate(dateValue),
          kind: form.kind,
          category: String(form.category).trim(),
          amount,
          currency: baseCurrency,
          notes: String(form.notes).trim(),
        },
      });
      setRows(await loadRows());
      setForm({ category: "", amount: "", kind: "INCOME", notes: "" });
      setDateValue(today());
      setAdding(false);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function removeEntry(tx) {
    if (!canWrite) return;
    setError("");
    try {
      await api(`/api/transactions/${tx.id}/`, { method: "DELETE" });
      setRows((cur) => cur.filter((x) => x.id !== tx.id));
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <>
      <PageHead
        title="Money in"
        sub="Salary, benefits and anything else that arrives. Regular sources repeat once the backend grows a recurring income model; every entry here is income or a refund."
      >
        <Button as={Link} to="/transactions" variant="flat" radius="full">See all entries</Button>
      </PageHead>

      <StatRow>
        <Stat label="Money in this month" value={currency(monthTotal)} tone="good"
          hint={`${inMonth.length} ${inMonth.length === 1 ? "entry" : "entries"} in ${MONTH_NAMES[now.getMonth()]}`} />
        <Stat label="Money in this year" value={currency(yearTotal)}
          hint={`${inYear.length} ${inYear.length === 1 ? "entry" : "entries"} in ${year}`} />
        <Stat label="Largest entry" value={largest ? currency(largest.amount) : currency(0)}
          hint={largest ? `${largest.category}, ${largest.date}` : "Nothing yet"} />
        <Stat label="All time" value={currency(sum(rows))} hint={`${rows.length} ${rows.length === 1 ? "entry" : "entries"}`} />
      </StatRow>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="flex flex-col gap-4 lg:col-span-2">
          <Tabs aria-label="View" radius="full" selectedKey={view} onSelectionChange={setView} className="self-start">
            <Tab key="month" title="This month" />
            <Tab key="year" title="Whole year" />
          </Tabs>

          {error && <div className="auth-error" role="alert">{error}</div>}

          <Card shadow="md" radius="lg">
            <CardHeader className="px-5 pt-5">
              <h2 className="text-lg font-bold">
                {view === "month" ? `Money in, ${MONTH_NAMES[now.getMonth()]}` : `Money in, ${year}`}
              </h2>
            </CardHeader>
            <CardBody className="gap-1 px-3 pb-4">
              {visible.length === 0 && (
                <p className="px-2 py-6 text-center text-sm text-default-500">
                  Nothing yet. Use the Record money in form to add your salary or any other money that arrives.
                </p>
              )}
              {visible.map((tx) => (
                <div key={tx.id} className="flex flex-wrap items-center gap-3 rounded-xl px-2 py-2 hover:bg-default-100">
                  <Avatar size="sm" name={initials(tx.category)} />
                  <div className="min-w-32 flex-1">
                    <p className="text-sm font-semibold">{tx.category}</p>
                    <p className="text-xs text-default-500">
                      {KIND_LABEL[tx.kind] || tx.kind}, {tx.date}
                      {tx.created_by_name ? `, by ${tx.created_by_name}` : ""}
                      {tx.notes ? ` - ${tx.notes}` : ""}
                    </p>
                  </div>
                  <span className="font-bold tabular-nums text-success">+{currency(tx.amount)}</span>
                  {canWrite && (
                    <Button size="sm" variant="flat" color="danger" radius="full"
                      aria-label={`Delete ${tx.category} ${currency(tx.amount)}`}
                      onPress={() => removeEntry(tx)}>
                      Delete
                    </Button>
                  )}
                </div>
              ))}
            </CardBody>
          </Card>
        </div>

        <Card shadow="md" radius="lg" className="self-start">
          <CardHeader className="px-5 pt-5">
            <h2 className="text-lg font-bold">Record money in</h2>
          </CardHeader>
          <CardBody className="gap-4 px-5 pb-5">
            {!canWrite && (
              <p className="text-sm text-default-500">Viewers cannot record money in.</p>
            )}
            <Autocomplete
              label="Name"
              placeholder="Salary, child benefit, rent received"
              allowsCustomValue
              selectedKey={form.category || null}
              onSelectionChange={(k) => setForm({ ...form, category: k ?? "" })}
            >
              {INCOME_CATEGORIES.map((c) => (
                <AutocompleteItem key={c}>{c}</AutocompleteItem>
              ))}
            </Autocomplete>
            <Input
              label="Amount"
              value={form.amount}
              onValueChange={(amount) => setForm({ ...form, amount })}
              startContent={<span className="text-default-500">{"\u00a3"}</span>}
              inputMode="decimal"
              isDisabled={!canWrite}
            />
            <Select
              label="Kind"
              selectedKeys={[form.kind]}
              onSelectionChange={(k) => setForm({ ...form, kind: [...k][0] ?? "INCOME" })}
              isDisabled={!canWrite}
            >
              <SelectItem key="INCOME">Income</SelectItem>
              <SelectItem key="REFUND">Refund</SelectItem>
            </Select>
            <DatePicker
              label="Date"
              value={dateValue}
              onChange={setDateValue}
              isDisabled={!canWrite}
            />
            <Input
              label="Notes (optional)"
              value={form.notes}
              onValueChange={(notes) => setForm({ ...form, notes })}
              isDisabled={!canWrite}
            />
            <Button
              color="primary"
              radius="full"
              isDisabled={!valid || !canWrite}
              isLoading={saving}
              onPress={saveEntry}
            >
              Save money in
            </Button>
          </CardBody>
        </Card>
      </div>
    </>
  );
}