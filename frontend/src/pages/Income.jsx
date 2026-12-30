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
  Chip,
  DatePicker,
  Input,
  Select,
  SelectItem,
  Tab,
  Tabs,
} from "@heroui/react";
import { CalendarDate } from "@internationalized/date";
import { api, currency, del, get, getAllPages, patch, post, put } from "../api";
import { useAuth } from "../auth";
import { PageHead, Stat, StatRow } from "../components/ui";
import MoneyTabs from "../components/MoneyTabs";
import {
  AccountSelect, FormModal, RowActions, SectionTitle, accountFields, accountValue, cleanAmount, fiscalMonths,
  fiscalYearOf, monthKey, shortDate, sourceLabel, todayIso, useAccounts, useLoad, withCurrent, yearLabel,
} from "./features/shared";
import { ManageCategories, useCategories } from "./features/categories";

// Money in: regular sources that are ticked off as they arrive, plus one-off
// entries. Only money that has arrived is counted, so ticking a source creates
// an ordinary income transaction. The transactions API has no multi-kind
// filter, so this walks every page and filters here.
const INCOME_KINDS = new Set(["INCOME", "REFUND"]);
const KIND_LABEL = { INCOME: "Income", REFUND: "Refund" };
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
  const [currencies, setCurrencies] = useState([]);
  const [lists, setLists] = useCategories();
  const accounts = useAccounts();

  // "Record money in" form state (the mockup's right-hand card).
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ category: "", amount: "", kind: "INCOME", notes: "", currency: "", account_id: "" });
  const [dateValue, setDateValue] = useState(today);
  const [saving, setSaving] = useState(false);

  const [dialog, setDialog] = useState(null); // add or edit dialog
  const sources = useLoad(async () => {
    const [list, household] = await Promise.all([get("/api/recurring-income/"), get("/api/household/")]);
    return { list, members: household.members ?? [] };
  });

  const loadRows = async () => (await getAllPages("/api/transactions/")).filter((tx) => INCOME_KINDS.has(tx.kind));

  useEffect(() => {
    let alive = true;
    async function load() {
      const income = await loadRows();
      if (!alive) return;
      setRows(income);
      const cur = await get("/api/currencies/");
      if (!alive) return;
      setBase(cur.base_currency);
      setCurrencies(cur.currencies);
    }
    load().catch((e) => alive && setError(e.message));
    return () => { alive = false; };
  }, []);

  // One month drives both the regular sources and the list below them.
  const startMonth = me?.household?.fiscal_year_start_month || 1;
  const [arrivalMonth, setArrivalMonth] = useState(() => todayIso().slice(0, 7));
  const [year, month] = arrivalMonth.split("-").map(Number);
  const financialYear = fiscalYearOf(startMonth, new Date(year, month - 1, 1));
  const step = (delta) => {
    const next = new Date(year, month - 1 + delta * (view === "year" ? 12 : 1), 1);
    setArrivalMonth(monthKey(next.getFullYear(), next.getMonth() + 1));
  };

  const inMonth = useMemo(
    () => (rows || []).filter((tx) => tx.date.startsWith(arrivalMonth)),
    [rows, arrivalMonth],
  );
  const yearMonths = fiscalMonths(financialYear, startMonth).map((m) => monthKey(m.year, m.month));
  const inYear = (rows || []).filter((tx) => yearMonths.includes(tx.date.slice(0, 7)));

  // Ticking a source adds or removes a transaction, so both lists change.
  const refresh = async () => {
    await sources.reload();
    try {
      setRows(await loadRows());
    } catch (err) {
      setError(err.message);
    }
  };

  const owners = () => [["JOINT", "Joint"],
    ...(sources.data?.members ?? []).map((m) => [m.display_name, m.display_name]).filter(([v]) => v)];
  const categories = lists.income.map((c) => [c, c]);

  const editSource = (source) => setDialog({
    title: source ? `Edit ${source.name}` : "New regular income",
    fields: [
      { key: "name", label: "Name", required: true, maxLength: 120, placeholder: "Salary" },
      { key: "amount", label: "Usual amount", type: "amount", required: true, positive: true,
        prefix: source?.currency || baseCurrency },
      { key: "category", label: "Category", type: "select", options: withCurrent(categories, source?.category) },
      { key: "owner", label: "Who receives it", type: "select", options: withCurrent(owners(), source?.owner) },
      { key: "due_day", label: "Day of the month it arrives (optional)", type: "number" },
      { key: "start_date", label: "Starts", type: "date", required: true },
      { key: "end_date", label: "Ends (optional)", type: "date" },
      ...accountFields(accounts, "Paid into (optional)"),
    ],
    values: {
      name: source?.name ?? "", amount: source?.amount ?? "", category: source?.category || "Salary",
      owner: source?.owner || "JOINT", due_day: source ? source.due_day ?? "" : "1",
      start_date: source?.start_date ?? todayIso(), end_date: source?.end_date ?? "",
      account_id: source?.account_id ? String(source.account_id) : "",
    },
    onSubmit: async (v) => {
      const due = v.due_day === "" ? null : Number(v.due_day);
      if (due !== null && !(Number.isInteger(due) && due >= 1 && due <= 31)) throw new Error("The day must be between 1 and 31.");
      const body = { ...v, due_day: due, end_date: v.end_date || null, currency: source?.currency || baseCurrency,
        account_id: accountValue(v.account_id) };
      if (source) await put(`/api/recurring-income/${source.id}/`, body);
      else await post("/api/recurring-income/", body);
      await refresh();
    },
  });

  const arrival = { year: Number(arrivalMonth.slice(0, 4)), month: Number(arrivalMonth.slice(5, 7)) };

  const markArrived = (source) => setDialog({
    title: `${source.name} arrived`,
    submitLabel: "Mark arrived",
    fields: [{ key: "amount", label: `Amount received for ${arrivalMonth}`, type: "amount", required: true,
      positive: true, prefix: source.currency }],
    values: { amount: source.amount },
    onSubmit: async (v) => {
      await post(`/api/recurring-income/${source.id}/received/`, { ...arrival, amount: v.amount });
      await refresh();
    },
  });

  async function sourceAction(question, request) {
    if (!window.confirm(question)) return;
    setError("");
    try {
      await request();
      await refresh();
    } catch (err) {
      setError(err.message);
    }
  }

  const editEntry = (tx) => setDialog({
    title: "Edit money in",
    fields: [
      { key: "category", label: "Name", type: "select", options: withCurrent(categories, tx.category) },
      { key: "amount", label: "Amount", type: "amount", required: true, positive: true, prefix: tx.currency },
      { key: "kind", label: "Kind", type: "select", options: Object.entries(KIND_LABEL) },
      { key: "date", label: "Date", type: "date", required: true },
      { key: "notes", label: "Notes (optional)" },
      ...accountFields(accounts, "Paid into (optional)"),
    ],
    values: { category: tx.category, amount: tx.amount, kind: tx.kind, date: tx.date, notes: tx.notes ?? "",
      account_id: tx.account_id ? String(tx.account_id) : "" },
    onSubmit: async (v) => {
      await patch(`/api/transactions/${tx.id}/`, { ...v, account_id: accountValue(v.account_id) });
      await refresh();
    },
  });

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

  const amount = Number(cleanAmount(form.amount));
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
          currency: form.currency || baseCurrency,
          account_id: accountValue(form.account_id),
          notes: String(form.notes).trim(),
        },
      });
      setRows(await loadRows());
      setForm({ ...form, category: "", amount: "", notes: "" });
      setDateValue(today());
      setAdding(false);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function removeEntry(tx) {
    if (!canWrite || !window.confirm(`Delete ${tx.category} ${currency(tx.amount, tx.currency)}?`)) return;
    setError("");
    try {
      await api(`/api/transactions/${tx.id}/`, { method: "DELETE" });
      // A deleted entry may have been a regular source's arrival.
      await refresh();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <>
      <PageHead
        title="Money in"
        sub="Salary, benefits and anything else that arrives. Regular income counts once you mark it as arrived."
      >
        <ManageCategories categories={lists} initial="income" onSaved={async (next) => { setLists(next); await refresh(); }} />
        <Button as={Link} to="/transactions" variant="flat" radius="full">See all entries</Button>
      </PageHead>

      {/* One tab bar shared by the three money pages; the routes stay. */}
      <MoneyTabs />

      <StatRow>
        <Stat label="Money in for the month" value={currency(monthTotal)} tone="good"
          hint={`${inMonth.length} ${inMonth.length === 1 ? "entry" : "entries"} in ${MONTH_NAMES[month - 1]} ${year}`} />
        <Stat label="Money in, financial year" value={currency(yearTotal)}
          hint={`${inYear.length} ${inYear.length === 1 ? "entry" : "entries"} in ${yearLabel(financialYear, startMonth)}`} />
        <Stat label="Largest entry" value={largest ? currency(largest.amount) : currency(0)}
          hint={largest ? `${largest.category}, ${largest.date}` : "Nothing yet"} />
        <Stat label="All time" value={currency(sum(rows))} hint={`${rows.length} ${rows.length === 1 ? "entry" : "entries"}`} />
      </StatRow>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="flex flex-col gap-4 lg:col-span-2">
          <Card shadow="md" radius="lg">
            <SectionTitle hint="Tick each one off when the money arrives."
              action={(
                <div className="flex flex-wrap items-center gap-2">
                  <Input size="sm" type="month" aria-label="Month to show" className="w-44" value={arrivalMonth}
                    onValueChange={(v) => /^\d{4}-\d{2}$/.test(v) && setArrivalMonth(v)} />
                  {canWrite && (
                    <Button size="sm" color="primary" radius="full" isDisabled={!sources.data}
                      onPress={() => editSource(null)}>Add regular income</Button>
                  )}
                </div>
              )}>
              Regular income
            </SectionTitle>
            <CardBody className="gap-1 px-3 pb-4">
              {sources.error && <p className="px-2 text-sm text-danger" role="alert">{sources.error}</p>}
              {!sources.data && !sources.error && <p className="px-2 text-sm text-default-500">Loading...</p>}
              {sources.data?.list.length === 0 && (
                <p className="px-2 text-sm text-default-500">No regular income set up yet.</p>
              )}
              {sources.data?.list.map((source) => {
                const arrived = source.received_months?.includes(arrivalMonth);
                const active = (!source.start_date || arrivalMonth >= source.start_date.slice(0, 7))
                  && (!source.end_date || arrivalMonth <= source.end_date.slice(0, 7));
                return (
                  <div key={source.id} className="flex flex-wrap items-center gap-3 rounded-xl px-2 py-2 hover:bg-default-100">
                    <div className="min-w-32 flex-1">
                      <p className="text-sm font-semibold">{source.name}</p>
                      <p className="text-xs text-default-500">
                        {source.owner === "JOINT" ? "Joint" : source.owner}{source.due_day ? `, around day ${source.due_day}` : ""}
                        {source.end_date ? `, ends ${shortDate(source.end_date)}` : ""}
                      </p>
                    </div>
                    <span className="font-bold tabular-nums">{currency(source.amount, source.currency)}</span>
                    {!arrived && !active && <span className="text-xs text-default-500">Not expected this month</span>}
                    {canWrite && (arrived || active) && (
                      <Button size="sm" radius="full" color="success" variant={arrived ? "solid" : "flat"}
                        onPress={() => (arrived
                          ? sourceAction(`Undo? This removes the ${source.name} entry for ${arrivalMonth}.`,
                            () => post(`/api/recurring-income/${source.id}/received/`, arrival))
                          : markArrived(source))}>
                        {arrived ? "Arrived (undo)" : "Mark arrived"}
                      </Button>
                    )}
                    {!canWrite && arrived && <span className="text-xs text-success">Arrived</span>}
                    {canWrite && (
                      <RowActions label={source.name} onEdit={() => editSource(source)}
                        onDelete={() => sourceAction(`Delete the regular income "${source.name}"?`,
                          () => del(`/api/recurring-income/${source.id}/`))} />
                    )}
                  </div>
                );
              })}
            </CardBody>
          </Card>

          <div className="flex flex-wrap items-center gap-2">
            <Tabs aria-label="View" radius="full" selectedKey={view} onSelectionChange={setView}>
              <Tab key="month" title="Month" />
              <Tab key="year" title="Financial year" />
            </Tabs>
            <Button size="sm" variant="bordered" radius="full" onPress={() => step(-1)}>Earlier</Button>
            <Button size="sm" variant="bordered" radius="full" onPress={() => setArrivalMonth(todayIso().slice(0, 7))}>Now</Button>
            <Button size="sm" variant="bordered" radius="full" onPress={() => step(1)}>Later</Button>
          </div>

          {error && <div className="auth-error" role="alert">{error}</div>}

          <Card shadow="md" radius="lg">
            <CardHeader className="px-5 pt-5">
              <h2 className="text-lg font-bold">
                {view === "month" ? `Money in, ${MONTH_NAMES[month - 1]} ${year}` : `Money in, ${yearLabel(financialYear, startMonth)}`}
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
                  <span className="font-bold tabular-nums text-success">+{currency(tx.amount, tx.currency)}</span>
                  {tx.source && <Chip size="sm" variant="flat">{sourceLabel(tx.source)}</Chip>}
                  {canWrite && !tx.source && (
                    <RowActions label={`${tx.category} ${currency(tx.amount)}`} onEdit={() => editEntry(tx)}
                      onDelete={() => removeEntry(tx)} />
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
              inputValue={form.category}
              onInputChange={(category) => setForm((f) => ({ ...f, category }))}
              onSelectionChange={(k) => k != null && setForm((f) => ({ ...f, category: String(k) }))}
            >
              {lists.income.map((c) => (
                <AutocompleteItem key={c}>{c}</AutocompleteItem>
              ))}
            </Autocomplete>
            <Input
              label="Amount"
              value={form.amount}
              onValueChange={(amount) => setForm({ ...form, amount })}
              startContent={<span className="text-sm text-default-500">{form.currency || baseCurrency}</span>}
              inputMode="decimal"
              isDisabled={!canWrite}
            />
            <Select label="Currency" isDisabled={!canWrite} disallowEmptySelection
              selectedKeys={currencies.length ? [form.currency || baseCurrency] : []}
              onSelectionChange={(k) => setForm({ ...form, currency: [...k][0] ?? "" })}>
              {currencies.map(({ code, label }) => <SelectItem key={code} textValue={`${code} - ${label}`}>{`${code} - ${label}`}</SelectItem>)}
            </Select>
            <AccountSelect size="md" label="Paid into (optional)" value={form.account_id}
              onChange={(account_id) => setForm({ ...form, account_id })} />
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
      <FormModal form={dialog} onClose={() => setDialog(null)} />
    </>
  );
}