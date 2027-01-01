import { useEffect, useMemo, useRef, useState } from "react";
import {
  Autocomplete,
  AutocompleteItem,
  Button,
  Card,
  CardBody,
  CardHeader,
  Chip,
  DatePicker,
  Input,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  Pagination,
  Select,
  SelectItem,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableColumn,
  TableHeader,
  TableRow,
  Tabs,
} from "@heroui/react";
import { CalendarDate } from "@internationalized/date";
import { Link, useSearchParams } from "react-router-dom";
import { api, currentFinancialYear, get, getAllPages, signedMoney } from "../api";
import { useAuth } from "../auth";
import { ErrorNote, PageHead } from "../components/ui";
import { ManageCategories, useCategories } from "./features/categories";
import { AccountSelect, accountValue, cleanAmount, sourceLabel } from "./features/shared";

// Kinds whose money flows in; they suggest income categories.
const INCOME_KINDS = new Set(["INCOME", "REFUND", "POT_REFUND", "POT_INTEREST"]);
const groupOf = (kind) => (INCOME_KINDS.has(kind) ? "income" : "expense");
// Moving your own money into a pot is neither income nor spending.
const POT_MOVEMENTS = new Set(["POT_REFUND", "POT_INTEREST"]);

// The account chosen last time is usually the one wanted again. null means
// nothing was ever chosen, which lets the form fall back to the joint account;
// "" means the person picked "No account" and that choice is kept.
function lastAccount() {
  try {
    return localStorage.getItem("mm-last-account");
  } catch {
    return null;
  }
}
function rememberAccount(value) {
  // No accounts were shown, so nothing was chosen; keep the joint fallback.
  if (value === null) return;
  try {
    localStorage.setItem("mm-last-account", value || "");
  } catch {
    /* storage unavailable: nothing to remember */
  }
}

const KINDS = [
  ["INCOME", "Income"],
  ["EXPENSE", "Expense"],
  ["REFUND", "Refund"],
  ["POT_EXPENSE", "Expense from pot"],
  ["POT_REFUND", "Refund to pot"],
  ["POT_INTEREST", "Interest earned to pot"],
];
// HeroUI Chip colours per kind, matching the mockup's TYPE_COLOR.
const KIND_COLOR = {
  INCOME: "primary",
  EXPENSE: "default",
  REFUND: "success",
  POT_EXPENSE: "warning",
  POT_REFUND: "success",
  POT_INTEREST: "success",
};

// Dates travel as plain YYYY-MM-DD, but HeroUI's DatePicker only accepts a
// CalendarDate whose parts match its granularity. Build strings from those
// parts, never toISOString(), which shifts the day across timezones.
function toIsoDate(d) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.year}-${pad(d.month)}-${pad(d.day)}`;
}

// Build today from local parts; the installed date library has no static
// CalendarDate.today(), and local parts avoid any timezone shift.
const today = () => {
  const now = new Date();
  return new CalendarDate(now.getFullYear(), now.getMonth() + 1, now.getDate());
};

// Parse a stored YYYY-MM-DD back into a CalendarDate for the pickers.
function fromIsoDate(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new CalendarDate(y, m, d);
}

const PAGE_SIZE = 25;

// The list mirrors the server's order: newest date first, and within a day
// the most recently added entry on top (-date, -id). Re-sorting after every
// change keeps income and expenses interleaved correctly even when the user
// picks a past date.
function byNewestFirst(a, b) {
  return a.date === b.date ? b.id - a.id : b.date.localeCompare(a.date);
}

// A row is complete enough to save when it has a valid positive amount, a
// category and (for pot kinds) a pot. Shared by the quick-add button and
// the edit modal so neither can submit a half-filled entry.
function isEntryValid(entry) {
  const amount = Number(cleanAmount(entry.amount));
  if (!entry.amount || !Number.isFinite(amount) || amount <= 0) return false;
  if (!String(entry.category).trim()) return false;
  if (entry.kind.startsWith("POT_") && !entry.pot) return false;
  return true;
}

// The writable fields of a transaction, as the API expects them. The pot is
// sent as a number for pot kinds and null otherwise; empty amounts never
// reach the server because isEntryValid blocks them.
function toPayload(entry, dateIso) {
  const potRequired = entry.kind.startsWith("POT_");
  return {
    date: dateIso,
    kind: entry.kind,
    // Optional free-text label ("Electric bill"); blank trims to "".
    name: String(entry.name || "").trim(),
    category: String(entry.category).trim(),
    amount: Number(cleanAmount(entry.amount)),
    account_id: accountValue(entry.account_id),
    currency: entry.currency,
    notes: entry.notes,
    pot: potRequired ? Number(entry.pot) : null,
    // Only a plain expense can name who paid it; anything else goes as null.
    paid_by: entry.kind === "EXPENSE" && entry.paid_by ? Number(entry.paid_by) : null,
  };
}

// Only these file types are accepted, and the server refuses anything over
// 5 MB; the input filters most wrong picks before the request is sent.
const RECEIPT_TYPES = "image/jpeg,image/png,image/webp,application/pdf";

// Add, view, replace or remove the receipt of a saved entry. It needs an id,
// so it lives inside the edit modals only. onChange(hasReceipt) lets the page
// flip the flag in its own state so the list row stays truthful.
function ReceiptControl({ entry, onChange }) {
  const fileInput = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const receiptUrl = `/api/transactions/${entry.id}/receipt/`;

  async function upload(file) {
    if (!file) return;
    setError("");
    setBusy(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      await api(receiptUrl, { method: "POST", body: formData });
      onChange(true);
    } catch (err) {
      // The server answers field errors as {file: [...]}; show that text.
      setError(err.body && err.body.file ? err.body.file[0] : err.message);
    } finally {
      setBusy(false);
      // Reset so choosing the same file again still fires a change event.
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  async function removeReceipt() {
    setError("");
    setBusy(true);
    try {
      await api(receiptUrl, { method: "DELETE" });
      onChange(false);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <ErrorNote message={error} />
      <div className="flex flex-wrap items-center gap-3">
        {entry.has_receipt && (
          <Button as="a" href={receiptUrl} target="_blank" rel="noopener" size="sm" variant="flat" radius="full">
            View receipt
          </Button>
        )}
        <Button size="sm" variant="bordered" radius="full" isDisabled={busy}
          onPress={() => fileInput.current?.click()}>
          {entry.has_receipt ? "Replace receipt" : "Add receipt"}
        </Button>
        {entry.has_receipt && (
          <Button size="sm" variant="light" color="danger" radius="full" isDisabled={busy}
            onPress={removeReceipt}>
            Remove receipt
          </Button>
        )}
        <input
          ref={fileInput}
          type="file"
          accept={RECEIPT_TYPES}
          className="hidden"
          onChange={(e) => upload(e.target.files?.[0])}
        />
      </div>
    </div>
  );
}

// One shop receipt often covers several categories: move parts of a purchase
// elsewhere. This entry keeps whatever is left, and its receipt.
function SplitControl({ entry, categories, onDone }) {
  const [parts, setParts] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const choices = categories.expense;
  const blank = () => ({ category: choices.find((c) => c !== entry.category) ?? choices[0] ?? "Other", amount: "" });
  const change = (index, fields) => setParts((all) => all.map((p, i) => (i === index ? { ...p, ...fields } : p)));

  if (!parts) {
    return (
      <Button className="self-start" size="sm" variant="flat" radius="full" onPress={() => setParts([blank()])}>
        Split into categories
      </Button>
    );
  }

  const moved = parts.reduce((sum, p) => sum + (Number(cleanAmount(p.amount)) || 0), 0);
  const left = Number(entry.amount) - moved;
  const ready = left > 0.004 && parts.every((p) => Number(cleanAmount(p.amount)) > 0);

  async function split() {
    setBusy(true);
    setError("");
    try {
      await api(`/api/transactions/${entry.id}/split/`, {
        method: "POST",
        body: { parts: parts.map((p) => ({ category: p.category, amount: cleanAmount(p.amount) })) },
      });
      await onDone();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-default-100 p-3">
      <p className="text-sm font-semibold">Split this purchase</p>
      <ErrorNote message={error} />
      {parts.map((part, index) => (
        <div key={index} className="flex flex-wrap items-center gap-2">
          <Select aria-label={`Category of part ${index + 1}`} size="sm" className="w-48" disallowEmptySelection
            selectedKeys={[part.category]} onSelectionChange={(keys) => change(index, { category: [...keys][0] })}>
            {choices.map((c) => <SelectItem key={c}>{c}</SelectItem>)}
          </Select>
          <Input aria-label={`Amount of part ${index + 1}`} size="sm" className="w-32" inputMode="decimal"
            placeholder="Amount" value={part.amount} onValueChange={(v) => change(index, { amount: v })} />
          {parts.length > 1 && (
            <Button size="sm" variant="light" radius="full" onPress={() => setParts((all) => all.filter((_, i) => i !== index))}>
              Remove
            </Button>
          )}
        </div>
      ))}
      <p className={`text-sm ${left > 0 ? "text-default-500" : "text-danger"}`}>
        {left > 0
          ? `${signedMoney(left, entry.currency).replace("+", "")} stays under ${entry.category}.`
          : "The parts must add up to less than the whole purchase."}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="light" radius="full" isDisabled={parts.length >= 10}
          onPress={() => setParts((all) => [...all, blank()])}>
          Add another part
        </Button>
        <Button size="sm" color="primary" radius="full" isLoading={busy} isDisabled={!ready} onPress={split}>
          Split
        </Button>
        <Button size="sm" variant="light" radius="full" onPress={() => setParts(null)}>Cancel</Button>
      </div>
    </div>
  );
}

// The form fields of the quick-add card and the edit modal are identical,
// so one body component serves both. `kinds` narrows the Type options (the
// live Expenses page only records expense kinds, the ledger page all six).
export function EntryFields({ form, setForm, pots, categories: lists, dateValue, setDateValue, kinds = KINDS, currencies = [] }) {
  const potRequired = form.kind.startsWith("POT_");
  const suggested = lists[groupOf(form.kind)];
  // A category no longer on the list must stay selectable while editing.
  const categories = !form.category || suggested.includes(form.category) ? suggested : [...suggested, form.category];
  // Household members for the "paid personally by" choice, loaded once.
  const [members, setMembers] = useState([]);
  useEffect(() => {
    let alive = true;
    // The choice is optional, so a failed load just means it is not offered.
    get("/api/household/")
      .then((data) => alive && setMembers(data.members || []))
      .catch(() => {});
    return () => { alive = false; };
  }, []);
  return (
    <>
      <DatePicker
        size="sm"
        label="Date"
        value={dateValue}
        onChange={setDateValue}
        granularity="day"
        hideTimeZone
        showMonthAndYearPickers
      />
      <Select
        size="sm"
        label="Type"
        selectedKeys={[form.kind]}
        disallowEmptySelection
        onSelectionChange={(keys) => {
          const kind = [...keys][0];
          // A built-in style category from the other side makes no sense on
          // the new one, so fall back; typed-in names survive the switch.
          const [before, after] = [lists[groupOf(form.kind)], lists[groupOf(kind)]];
          let category = form.category;
          if (!after.includes(category) && before.includes(category)) {
            category = after.includes(INCOME_KINDS.has(kind) ? "Salary" : "Food")
              ? (INCOME_KINDS.has(kind) ? "Salary" : "Food") : after[0] ?? "";
          }
          setForm({ ...form, kind, category });
        }}
      >
        {kinds.map(([v, label]) => <SelectItem key={v}>{label}</SelectItem>)}
      </Select>
      {/* Name is optional: the category stays the grouping key, the name is a
          human label shown in the month table (max 80, matching the column). */}
      <Input
        size="sm"
        label="Name"
        placeholder="Optional, e.g. Electric bill"
        maxLength={80}
        value={form.name || ""}
        onValueChange={(name) => setForm({ ...form, name })}
      />
      {/* Type a brand-new name or pick an existing one; the typed value is
          stored as-is. Items must be objects: HeroUI's collection cache is a
          WeakMap keyed by item value, so plain strings crash. */}
      <Autocomplete
        size="sm"
        label="Category"
        inputProps={{ name: "category" }}
        selectedKey={categories.includes(form.category) ? form.category : null}
        onSelectionChange={(key) => setForm({ ...form, category: key == null ? "" : String(key) })}
        onInputChange={(value) => setForm({ ...form, category: value })}
        allowsCustomValue
        items={categories.map((name) => ({ name }))}
      >
        {(item) => <AutocompleteItem key={item.name}>{item.name}</AutocompleteItem>}
      </Autocomplete>
      {/* type=text with manual parsing: a native number input yields an empty
          string on stray characters, which fails silently. */}
      <Input
        size="sm"
        label="Amount"
        inputMode="decimal"
        placeholder="0.00"
        value={form.amount}
        onValueChange={(amount) => setForm({ ...form, amount })}
        startContent={<span className="text-sm text-default-500">{form.currency}</span>}
      />
      <Select size="sm" label="Currency" selectedKeys={currencies.some(({ code }) => code === form.currency) ? [form.currency] : []} disallowEmptySelection
        onSelectionChange={(keys) => {
          const code = [...keys][0];
          if (code) setForm({ ...form, currency: code });
        }}>
        {currencies.map(({ code, label }) => <SelectItem key={code} textValue={`${code} - ${label}`}>{`${code} - ${label}`}</SelectItem>)}
      </Select>
      {potRequired && (
        <Select
          size="sm"
          label="Pot"
          isRequired
          selectedKeys={form.pot ? [String(form.pot)] : []}
          onSelectionChange={(keys) => setForm({ ...form, pot: [...keys][0] ?? "" })}
        >
          {pots.map((p) => <SelectItem key={String(p.id)}>{p.name}</SelectItem>)}
        </Select>
      )}
      <AccountSelect value={form.account_id} onChange={(account_id) => setForm({ ...form, account_id })} />
      {/* Only a plain expense can be paid personally, and a household of one
          has nobody to split with, so the choice stays hidden otherwise. */}
      {form.kind === "EXPENSE" && members.length >= 2 && (
        // HeroUI cannot use an empty key, so "" travels as "none" (see AccountSelect).
        <Select
          size="sm"
          label="Paid personally by"
          description="A shared cost someone paid from their own money. It is split equally."
          disallowEmptySelection
          selectedKeys={[(form.paid_by ? String(form.paid_by) : "") || "none"]}
          onSelectionChange={(keys) => {
            const key = [...keys][0];
            setForm({ ...form, paid_by: key === "none" ? "" : key });
          }}
        >
          <SelectItem key="none">No one, shared money</SelectItem>
          {members.map((m) => <SelectItem key={String(m.id)}>{m.display_name}</SelectItem>)}
        </Select>
      )}
      <Input
        size="sm"
        label="Notes"
        placeholder="Optional"
        maxLength={200}
        value={form.notes}
        onValueChange={(notes) => setForm({ ...form, notes })}
      />
    </>
  );
}

export default function Transactions() {
  const { me } = useAuth();
  const canWrite = me.profile.permission_role !== "VIEWER";

  const [items, setItems] = useState(null);
  const [pots, setPots] = useState([]);
  const [currencyInfo, setCurrencyInfo] = useState(null);
  const [error, setError] = useState("");
  const [form, setForm] = useState({
    kind: "EXPENSE", name: "", category: "Food", amount: "", pot: "", notes: "",
    currency: "GBP", account_id: lastAccount(), paid_by: "",
  });
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState("");
  const [flow, setFlow] = useState("all");
  // Month and pot arrive in the address when another page links here.
  const [params] = useSearchParams();
  const [monthFilter, setMonthFilter] = useState(params.get("month") || "");
  const [potFilter, setPotFilter] = useState(params.get("pot") || "");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [kindFilter, setKindFilter] = useState("");
  const [page, setPage] = useState(1);
  const [categories, setCategories] = useCategories();
  const [dateValue, setDateValue] = useState(() => today());

  // The row being edited, or null. While set, the edit modal is open.
  const [editing, setEditing] = useState(null);
  const [editForm, setEditForm] = useState(null);
  const [editDate, setEditDate] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    Promise.all([getAllPages("/api/transactions/"), get("/api/pots/"), get("/api/currencies/")])
      .then(([tx, potList, cur]) => {
        if (!alive) return;
        setItems(tx);
        setPots(potList.results || potList);
        setCurrencyInfo(cur);
        // New rows start in the household's base currency.
        setForm((f) => ({ ...f, currency: cur.base_currency }));
      })
      .catch((e) => alive && setError(e.message));
    return () => { alive = false; };
  }, []);

  async function addTransaction(e) {
    e.preventDefault();
    if (!isEntryValid(form)) {
      setError("Enter a category and an amount above zero"
        + (form.kind.startsWith("POT_") ? ", and choose a pot." : "."));
      return;
    }
    setAdding(true);
    setError("");
    try {
      const created = await api("/api/transactions/", {
        method: "POST",
        body: toPayload(form, toIsoDate(dateValue || today())),
      });
      setItems((prev) => [created, ...prev].sort(byNewestFirst));
      rememberAccount(form.account_id);
      setForm({ ...form, name: "", amount: "", notes: "" });
    } catch (err) {
      setError(err.message);
    } finally {
      setAdding(false);
    }
  }

  function openEdit(tx) {
    if (!canWrite || tx.source) return;
    setError("");
    setEditing(tx);
    setEditForm({
      kind: tx.kind, name: tx.name || "", category: tx.category, amount: String(tx.amount),
      pot: tx.pot ? String(tx.pot) : "", notes: tx.notes || "",
      currency: tx.currency || "GBP", account_id: tx.account_id ? String(tx.account_id) : "",
      paid_by: tx.paid_by ? String(tx.paid_by) : "",
    });
    setEditDate(fromIsoDate(tx.date));
  }

  async function saveEdit() {
    if (!isEntryValid(editForm)) {
      setError("Enter a category and an amount above zero"
        + (editForm.kind.startsWith("POT_") ? ", and choose a pot." : "."));
      return;
    }
    setSaving(true);
    setError("");
    try {
      // PUT replaces the whole record, so every writable field goes.
      const updated = await api(`/api/transactions/${editing.id}/`, {
        method: "PUT",
        body: toPayload(editForm, toIsoDate(editDate)),
      });
      setItems((prev) => prev
        .map((t) => (t.id === updated.id ? updated : t))
        .sort(byNewestFirst));
      setEditing(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function removeTransaction(tx) {
    if (!window.confirm(`Delete the ${tx.date} ${tx.category} entry (${signedMoney(tx.signed_amount, tx.currency)})?`)) return;
    setError("");
    try {
      await api(`/api/transactions/${tx.id}/`, { method: "DELETE" });
      setItems((prev) => prev.filter((t) => t.id !== tx.id));
    } catch (err) {
      setError(err.message);
    }
  }

  // Hooks must run on every render, so the filtered rows are derived from a
  // possibly-null list instead of returning early first.
  const rows = useMemo(() => (items || []).filter((t) => {
    const text = `${t.name || ""} ${t.category} ${t.notes || ""} ${t.pot_name || ""} ${t.created_by_name || ""}`
      .toLowerCase().includes(query.toLowerCase());
    const signed = Number(t.signed_amount);
    const sign = flow === "in" ? signed > 0 : flow === "out" ? signed < 0 : true;
    return text && sign
      && (!monthFilter || t.date.startsWith(monthFilter))
      && (!potFilter || String(t.pot) === potFilter)
      && (!categoryFilter || t.category === categoryFilter)
      && (!kindFilter || t.kind === kindFilter);
  }), [items, query, flow, monthFilter, potFilter, categoryFilter, kindFilter]);

  if (error && !items) return <p className="text-danger" role="alert">{error}</p>;
  if (!items) return <p className="text-default-500">Loading transactions...</p>;

  const usedCategories = [...new Set(items.map((t) => t.category))].sort((a, b) => a.localeCompare(b));
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const reloadAll = async (lists) => {
    setCategories(lists);
    try {
      setItems(await getAllPages("/api/transactions/"));
    } catch (e) {
      setError(e.message);
    }
  };
  const baseCurrency = currencyInfo?.base_currency ?? "GBP";

  return (
    <>
      <PageHead title="Transactions" sub="Search and filter everything. Every entry flows straight into the ledger.">
        <ManageCategories categories={categories} onSaved={reloadAll} />
        {canWrite && (
          <Button as={Link} to="/data" color="primary" variant="flat" radius="full">Import statement</Button>
        )}
        {/* A plain link so the browser saves the file instead of the app routing to it. */}
        <Button as="a" download variant="bordered" radius="full"
          href={`/api/export/transactions.csv?year=${currentFinancialYear(me.household?.fiscal_year_start_month)}`}>
          Download spreadsheet
        </Button>
      </PageHead>

      {/* One tab bar shared by the three money pages; the routes stay. */}

      {error && <p className="mb-4 text-danger" role="alert">{error}</p>}
      {!canWrite && (
        <p className="mb-4 text-sm text-default-500">You have view-only access, so transactions are read-only for you.</p>
      )}

      {canWrite && (
        <Card shadow="md" radius="lg" className="mb-4">
          <CardHeader className="px-5 pt-5"><h2 className="text-lg font-bold">Quick add</h2></CardHeader>
          <CardBody className="px-5 pb-5">
            <form onSubmit={addTransaction} className="flex flex-col gap-4">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <EntryFields
                  form={form} setForm={setForm} pots={pots} categories={categories} currencies={currencyInfo?.currencies}
                  dateValue={dateValue} setDateValue={setDateValue}
                />
              </div>
              <Button type="submit" color="primary" radius="full" className="self-start"
                isLoading={adding} isDisabled={!isEntryValid(form)}>
                {adding ? "Adding..." : "Add transaction"}
              </Button>
            </form>
          </CardBody>
        </Card>
      )}

      <Card shadow="md" radius="lg" className="mb-4">
        <CardBody className="flex-row flex-wrap items-center gap-4 p-4">
          <Input className="max-w-xs" label="Search" placeholder="Category, note or person" value={query}
            onValueChange={setQuery} variant="flat" radius="full" isClearable />
          <Tabs aria-label="Filter" radius="full" selectedKey={flow} onSelectionChange={(k) => setFlow(String(k))}>
            <Tab key="all" title="All" /><Tab key="in" title="Money in" /><Tab key="out" title="Spending" />
          </Tabs>
          <Input type="month" label="Month" className="w-44" value={monthFilter} onValueChange={setMonthFilter} />
          <Select label="Category" className="w-44" selectedKeys={usedCategories.includes(categoryFilter) ? [categoryFilter] : []}
            onSelectionChange={(keys) => setCategoryFilter([...keys][0] ?? "")}>
            {usedCategories.map((c) => <SelectItem key={c}>{c}</SelectItem>)}
          </Select>
          <Select label="Type" className="w-44" selectedKeys={kindFilter ? [kindFilter] : []}
            onSelectionChange={(keys) => setKindFilter([...keys][0] ?? "")}>
            {KINDS.map(([v, label]) => <SelectItem key={v}>{label}</SelectItem>)}
          </Select>
          {pots.length > 0 && (
            <Select label="Pot" className="w-44" selectedKeys={pots.some((p) => String(p.id) === potFilter) ? [potFilter] : []}
              onSelectionChange={(keys) => setPotFilter([...keys][0] ?? "")}>
              {pots.map((p) => <SelectItem key={String(p.id)}>{p.name}</SelectItem>)}
            </Select>
          )}
        </CardBody>
      </Card>

      <Table aria-label="Transactions" shadow="md" radius="lg"
        classNames={{ wrapper: "table-scroll", base: "overflow-x-auto" }}>
        <TableHeader>
          <TableColumn>NAME</TableColumn>
          <TableColumn>CATEGORY</TableColumn>
          <TableColumn>TYPE</TableColumn>
          <TableColumn>POT</TableColumn>
          <TableColumn>NOTES</TableColumn>
          <TableColumn>WHO</TableColumn>
          <TableColumn>DATE</TableColumn>
          <TableColumn align="end">AMOUNT</TableColumn>
          <TableColumn align="end">{" "}</TableColumn>
        </TableHeader>
        <TableBody emptyContent={items.length === 0 ? "No transactions yet." : "Nothing matches that search."}>
          {rows.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE).map((tx) => {
            const signed = Number(tx.signed_amount);
            return (
              <TableRow key={tx.id} className={canWrite && !tx.source ? "cursor-pointer" : ""}
                onClick={canWrite ? () => openEdit(tx) : undefined}>
                <TableCell className="font-semibold">
                  {tx.name || "-"}
                  {/* Paid-personally chip and receipt link sit under the name
                      so they show for viewers too, who get no action column. */}
                  {tx.paid_by_name && (
                    <div className="mt-1"><Chip size="sm" variant="flat">Paid by {tx.paid_by_name}</Chip></div>
                  )}
                  {tx.has_receipt && (
                    <a className="mt-1 block text-xs text-primary" href={`/api/transactions/${tx.id}/receipt/`}
                      target="_blank" rel="noopener"
                      // The row opens the edit window; the link must not.
                      onClick={(e) => e.stopPropagation()}>Receipt</a>
                  )}
                </TableCell>
                <TableCell className="font-semibold">{tx.category}</TableCell>
                <TableCell>
                  <Chip size="sm" variant="flat" color={KIND_COLOR[tx.kind] || "default"}>
                    {KINDS.find(([v]) => v === tx.kind)?.[1] || tx.kind}
                  </Chip>
                </TableCell>
                <TableCell>{tx.pot_name || "-"}</TableCell>
                <TableCell>{tx.notes || "-"}</TableCell>
                <TableCell>{tx.created_by_name || "-"}</TableCell>
                <TableCell>{tx.date}</TableCell>
                <TableCell className={`text-right font-bold tabular-nums ${signed > 0 ? "text-success" : ""}`}>
                  {signedMoney(tx.signed_amount, tx.currency)}
                  {/* Foreign rows show the original code: the table mixes currencies. */}
                  {tx.currency && tx.currency !== baseCurrency && (
                    <span className="text-xs font-normal text-default-500"> {tx.currency}</span>
                  )}
                </TableCell>
                <TableCell className="text-right">
                  {tx.source && <Chip size="sm" variant="flat">{sourceLabel(tx.source)}</Chip>}
                  {canWrite && !tx.source && (
                    <Button size="sm" variant="light" color="danger" radius="full"
                      aria-label={`Delete ${tx.date} ${tx.category} transaction`}
                      onPress={() => removeTransaction(tx)}>
                      Delete
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-default-500">
        <span>
          {rows.length} of {items.length} transactions match
          {rows.length ? `, total ${signedMoney(rows.reduce((sum, t) => sum + (t.currency === baseCurrency && !POT_MOVEMENTS.has(t.kind) ? Number(t.signed_amount) : 0), 0), baseCurrency)} (money put into pots and pot interest are not counted)` : ""}.
          Click a row to edit it.
        </span>
        {pageCount > 1 && <Pagination size="sm" radius="full" showControls page={currentPage} total={pageCount} onChange={setPage} />}
      </div>

      <Modal
        isOpen={Boolean(editing)}
        onClose={() => setEditing(null)}
        size="2xl"
        backdrop="blur"
        placement="center"
        scrollBehavior="inside"
      >
        <ModalContent>
          {() => (
            <>
              <ModalHeader className="flex flex-col gap-1">
                Edit transaction
                {editing && <span className="text-xs font-normal text-default-500">Added by {editing.created_by_name || "someone else"}</span>}
              </ModalHeader>
              <ModalBody>
                {editForm && (
                  <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); saveEdit(); }}>
                    <EntryFields
                      form={editForm} setForm={setEditForm} pots={pots} categories={categories} currencies={currencyInfo?.currencies}
                      dateValue={editDate} setDateValue={setEditDate}
                    />
                  </form>
                )}
                {editing && ["EXPENSE", "POT_EXPENSE"].includes(editing.kind) && (
                  <SplitControl
                    key={editing.id} entry={editing} categories={categories}
                    onDone={async () => { setItems(await getAllPages("/api/transactions/")); setEditing(null); }}
                  />
                )}
                {editing && (
                  <ReceiptControl
                    entry={editing}
                    onChange={(hasReceipt) => {
                      setEditing((prev) => (prev ? { ...prev, has_receipt: hasReceipt } : prev));
                      setItems((prev) => (prev || []).map((t) => (t.id === editing.id ? { ...t, has_receipt: hasReceipt } : t)));
                    }}
                  />
                )}
              </ModalBody>
              <ModalFooter>
                <Button variant="flat" radius="full" onPress={() => setEditing(null)}>Cancel</Button>
                <Button
                  color="primary" radius="full"
                  isLoading={saving}
                  isDisabled={!editForm || !isEntryValid(editForm)}
                  onPress={saveEdit}
                >
                  {saving ? "Saving..." : "Save changes"}
                </Button>
              </ModalFooter>
            </>
          )}
        </ModalContent>
      </Modal>
    </>
  );
}

// ---------- Live one-off Expenses page (/expenses) ----------

// The live page records one-off expenses only; recurring bills stay on their
// own screen (/bills, pages/Expenses.jsx).
const EXPENSE_KIND_PAIRS = [["EXPENSE", "Expense"], ["POT_EXPENSE", "Expense from pot"]];
const MONTH_LABELS = ["January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"];
// Rows per screen for the month table. The API pages at 50; all pages are
// still fetched, this only chunks what is shown at once.
const EXPENSE_PAGE_SIZE = 10;

// "YYYY-MM" from a Date's local parts, matching the API's month filter.
function monthKeyFromDate(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

// Shift a "YYYY-MM" key by whole months; the API validates the format, not
// the calendar, so a rollover must produce a real month.
function shiftMonth(key, delta) {
  const [year, month] = key.split("-").map(Number);
  const total = year * 12 + (month - 1) + delta;
  const y = Math.floor(total / 12);
  return `${y}-${String(((total % 12) + 12) % 12 + 1).padStart(2, "0")}`;
}

function monthTitle(key) {
  const [year, month] = key.split("-").map(Number);
  return `${MONTH_LABELS[month - 1]} ${year}`;
}

export function LiveExpenses() {
  const { me } = useAuth();
  const canWrite = me.profile.permission_role !== "VIEWER";

  const [month, setMonth] = useState(() => monthKeyFromDate(new Date()));
  // null while the selected month is loading, [] when it has none.
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  const [pots, setPots] = useState([]);
  const [currencyInfo, setCurrencyInfo] = useState(null);
  const [page, setPage] = useState(1);
  const [version, setVersion] = useState(0); // bumped after categories are renamed
  const [form, setForm] = useState({
    kind: "EXPENSE", name: "", category: "Food", amount: "", pot: "", notes: "",
    currency: "GBP", account_id: lastAccount(), paid_by: "",
  });
  const [categories, setCategories] = useCategories();
  const [dateValue, setDateValue] = useState(() => today());
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(null);
  const [editForm, setEditForm] = useState(null);
  const [editDate, setEditDate] = useState(null);
  const [saving, setSaving] = useState(false);

  // Pots and the base currency load once; they do not change with the month.
  useEffect(() => {
    let alive = true;
    Promise.all([get("/api/pots/"), get("/api/currencies/")])
      .then(([potList, cur]) => {
        if (!alive) return;
        setPots(potList.results || potList);
        setCurrencyInfo(cur);
        setForm((f) => ({ ...f, currency: cur.base_currency }));
      })
      .catch((e) => alive && setError(e.message));
    return () => { alive = false; };
  }, []);

  // The kind filter takes one kind at a time, so EXPENSE and POT_EXPENSE are
  // fetched as two paginated lists and merged for the month view.
  useEffect(() => {
    let alive = true;
    setRows(null);
    Promise.all(EXPENSE_KIND_PAIRS.map(([kind]) =>
      getAllPages(`/api/transactions/?month=${month}&kind=${kind}`)))
      .then(([plain, pot]) => {
        if (!alive) return;
        setRows([...plain, ...pot].sort(byNewestFirst));
      })
      .catch((e) => alive && setError(e.message));
    return () => { alive = false; };
  }, [month, version]);

  async function addExpense(e) {
    e.preventDefault();
    if (!isEntryValid(form)) {
      setError("Enter a category and an amount above zero"
        + (form.kind.startsWith("POT_") ? ", and choose a pot." : "."));
      return;
    }
    setAdding(true);
    setError("");
    try {
      const dateIso = toIsoDate(dateValue || today());
      const created = await api("/api/transactions/", {
        method: "POST",
        body: toPayload(form, dateIso),
      });
      // Show the entry in its own month: jump the view there (which refetches)
      // and, when already on it, prepend so the table updates without a round trip.
      const homeMonth = dateIso.slice(0, 7);
      if (homeMonth !== month) {
        setMonth(homeMonth);
      } else {
        setRows((prev) => [created, ...(prev || [])].sort(byNewestFirst));
      }
      rememberAccount(form.account_id);
      setForm({ ...form, name: "", amount: "", notes: "" });
    } catch (err) {
      setError(err.message);
    } finally {
      setAdding(false);
    }
  }

  function openEdit(tx) {
    if (!canWrite || tx.source) return;
    setError("");
    setEditing(tx);
    setEditForm({
      kind: tx.kind, name: tx.name || "", category: tx.category, amount: String(tx.amount),
      pot: tx.pot ? String(tx.pot) : "", notes: tx.notes || "",
      currency: tx.currency || "GBP", account_id: tx.account_id ? String(tx.account_id) : "",
      paid_by: tx.paid_by ? String(tx.paid_by) : "",
    });
    setEditDate(fromIsoDate(tx.date));
  }

  async function saveEdit() {
    if (!isEntryValid(editForm)) {
      setError("Enter a category and an amount above zero"
        + (editForm.kind.startsWith("POT_") ? ", and choose a pot." : "."));
      return;
    }
    setSaving(true);
    setError("");
    try {
      // PUT replaces the whole record, so every writable field goes.
      const updated = await api(`/api/transactions/${editing.id}/`, {
        method: "PUT",
        body: toPayload(editForm, toIsoDate(editDate)),
      });
      const homeMonth = updated.date.slice(0, 7);
      if (homeMonth !== month) {
        setMonth(homeMonth);
      } else {
        setRows((prev) => (prev || [])
          .map((t) => (t.id === updated.id ? updated : t))
          .sort(byNewestFirst));
      }
      setEditing(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function removeExpense(tx) {
    const label = tx.name || `${tx.date} ${tx.category}`;
    if (!window.confirm(`Delete "${label}" (${signedMoney(tx.signed_amount, tx.currency)})?`)) return;
    setError("");
    try {
      await api(`/api/transactions/${tx.id}/`, { method: "DELETE" });
      setRows((prev) => (prev || []).filter((t) => t.id !== tx.id));
    } catch (err) {
      setError(err.message);
    }
  }

  const baseCurrency = currencyInfo?.base_currency ?? "GBP";

  // Clamp the page instead of storing it: replacing the month's rows can
  // leave the old page number past the end, and derived state needs no effect.
  const monthRows = rows || [];
  const pageCount = Math.max(1, Math.ceil(monthRows.length / EXPENSE_PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const pageRows = monthRows.slice((currentPage - 1) * EXPENSE_PAGE_SIZE, currentPage * EXPENSE_PAGE_SIZE);

  return (
    <>
      <PageHead title="Expenses"
        sub="One-off expenses for a chosen month. Recurring bills live under Bills.">
        <ManageCategories categories={categories} onSaved={(lists) => { setCategories(lists); setVersion((v) => v + 1); }} />
      </PageHead>

      {/* One tab bar shared by the three money pages; the routes stay. */}

      {error && <p className="mb-4 text-danger" role="alert">{error}</p>}
      {!canWrite && (
        <p className="mb-4 text-sm text-default-500">You have view-only access, so expenses are read-only for you.</p>
      )}

      {canWrite && (
        <Card shadow="md" radius="lg" className="mb-4">
          <CardHeader className="px-5 pt-5"><h2 className="text-lg font-bold">Add expense</h2></CardHeader>
          <CardBody className="px-5 pb-5">
            <form onSubmit={addExpense} className="flex flex-col gap-4">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <EntryFields
                  form={form} setForm={setForm} pots={pots} categories={categories} currencies={currencyInfo?.currencies}
                  dateValue={dateValue} setDateValue={setDateValue} kinds={EXPENSE_KIND_PAIRS}
                />
              </div>
              <Button type="submit" color="primary" radius="full" className="self-start"
                isLoading={adding} isDisabled={!isEntryValid(form)}>
                {adding ? "Adding..." : "Add expense"}
              </Button>
            </form>
          </CardBody>
        </Card>
      )}

      <Card shadow="md" radius="lg">
        <CardBody className="flex flex-col gap-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold">{monthTitle(month)}</h2>
              <p className="text-sm text-default-500">
                Spent {signedMoney(monthRows.reduce((sum, t) => sum + (t.currency === baseCurrency ? Number(t.signed_amount) : 0), 0), baseCurrency)}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Input size="sm" type="month" aria-label="Go to month" className="w-40" value={month}
                onValueChange={(v) => { if (/^\d{4}-\d{2}$/.test(v)) { setPage(1); setMonth(v); } }} />
              <Button size="sm" variant="bordered" isIconOnly radius="full"
                aria-label="Previous month" onPress={() => { setPage(1); setMonth(shiftMonth(month, -1)); }}>
                &larr;
              </Button>
              <Button size="sm" variant="bordered" radius="full"
                onPress={() => { setPage(1); setMonth(monthKeyFromDate(new Date())); }}>
                This month
              </Button>
              <Button size="sm" variant="bordered" isIconOnly radius="full"
                aria-label="Next month" onPress={() => { setPage(1); setMonth(shiftMonth(month, 1)); }}>
                &rarr;
              </Button>
            </div>
          </div>

          {rows === null && !error && (
            <p className="text-default-500" role="status">Loading expenses...</p>
          )}

          {rows !== null && (
            <Table aria-label={`Expenses for ${monthTitle(month)}`}
              classNames={{ wrapper: "table-scroll", base: "overflow-x-auto" }}>
              <TableHeader>
                <TableColumn>NAME</TableColumn>
                <TableColumn>CATEGORY</TableColumn>
                <TableColumn>TYPE</TableColumn>
                <TableColumn>POT</TableColumn>
                <TableColumn>NOTES</TableColumn>
                <TableColumn>DATE</TableColumn>
                <TableColumn align="end">AMOUNT</TableColumn>
                {canWrite && <TableColumn align="end">{" "}</TableColumn>}
              </TableHeader>
              <TableBody emptyContent={
                `No expenses recorded for ${monthTitle(month)}.`
              }>
                {pageRows.map((tx) => {
                  return (
                    <TableRow key={tx.id} className={canWrite && !tx.source ? "cursor-pointer" : ""}
                      onClick={canWrite ? () => openEdit(tx) : undefined}>
                      <TableCell className="font-semibold">
                        {tx.name || "-"}
                        {/* Paid-personally chip and receipt link sit under the name
                            so they show for viewers too, who get no action column. */}
                        {tx.paid_by_name && (
                          <div className="mt-1"><Chip size="sm" variant="flat">Paid by {tx.paid_by_name}</Chip></div>
                        )}
                        {tx.has_receipt && (
                          <a className="mt-1 block text-xs text-primary" href={`/api/transactions/${tx.id}/receipt/`}
                            target="_blank" rel="noopener"
                      // The row opens the edit window; the link must not.
                      onClick={(e) => e.stopPropagation()}>Receipt</a>
                        )}
                      </TableCell>
                      <TableCell>{tx.category}</TableCell>
                      <TableCell>
                        <Chip size="sm" variant="flat" color={KIND_COLOR[tx.kind] || "default"}>
                          {EXPENSE_KIND_PAIRS.find(([v]) => v === tx.kind)?.[1] || tx.kind}
                        </Chip>
                      </TableCell>
                      <TableCell>{tx.pot_name || "-"}</TableCell>
                      <TableCell>{tx.notes || "-"}</TableCell>
                      <TableCell>{tx.date}</TableCell>
                      <TableCell className="text-right font-bold tabular-nums">
                        {signedMoney(tx.signed_amount, tx.currency)}
                        {tx.currency && tx.currency !== baseCurrency && (
                          <span className="text-xs font-normal text-default-500"> {tx.currency}</span>
                        )}
                      </TableCell>
                      {canWrite && (
                        <TableCell className="text-right">
                          {tx.source ? <Chip size="sm" variant="flat">{sourceLabel(tx.source)}</Chip> : (
                            <Button size="sm" variant="light" color="danger" radius="full"
                              aria-label={`Delete ${tx.name || tx.category} expense`}
                              onPress={() => removeExpense(tx)}>
                              Delete
                            </Button>
                          )}
                        </TableCell>
                      )}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}

          {rows !== null && monthRows.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-default-500">
              <span>
                Showing {(currentPage - 1) * EXPENSE_PAGE_SIZE + 1}-{Math.min(currentPage * EXPENSE_PAGE_SIZE, monthRows.length)} of {monthRows.length} expenses.
              </span>
              {pageCount > 1 && (
                <div className="flex items-center gap-2">
                  <Button size="sm" variant="bordered" radius="full" isDisabled={currentPage <= 1}
                    aria-label="Previous page" onPress={() => setPage(currentPage - 1)}>
                    Prev
                  </Button>
                  <span>Page {currentPage} of {pageCount}</span>
                  <Button size="sm" variant="bordered" radius="full" isDisabled={currentPage >= pageCount}
                    aria-label="Next page" onPress={() => setPage(currentPage + 1)}>
                    Next
                  </Button>
                </div>
              )}
            </div>
          )}
        </CardBody>
      </Card>

      <Modal
        isOpen={Boolean(editing)}
        onClose={() => setEditing(null)}
        size="2xl"
        backdrop="blur"
        placement="center"
        scrollBehavior="inside"
      >
        <ModalContent>
          {() => (
            <>
              <ModalHeader className="flex flex-col gap-1">
                Edit expense
                {editing && <span className="text-xs font-normal text-default-500">Added by {editing.created_by_name || "someone else"}</span>}
              </ModalHeader>
              <ModalBody>
                {editForm && (
                  <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); saveEdit(); }}>
                    <EntryFields
                      form={editForm} setForm={setEditForm} pots={pots} categories={categories} currencies={currencyInfo?.currencies}
                      dateValue={editDate} setDateValue={setEditDate} kinds={EXPENSE_KIND_PAIRS}
                    />
                  </form>
                )}
                {editing && ["EXPENSE", "POT_EXPENSE"].includes(editing.kind) && (
                  <SplitControl
                    key={editing.id} entry={editing} categories={categories}
                    onDone={() => { setVersion((v) => v + 1); setEditing(null); }}
                  />
                )}
                {editing && (
                  <ReceiptControl
                    entry={editing}
                    onChange={(hasReceipt) => {
                      setEditing((prev) => (prev ? { ...prev, has_receipt: hasReceipt } : prev));
                      setRows((prev) => (prev || []).map((t) => (t.id === editing.id ? { ...t, has_receipt: hasReceipt } : t)));
                    }}
                  />
                )}
              </ModalBody>
              <ModalFooter>
                <Button variant="flat" radius="full" onPress={() => setEditing(null)}>Cancel</Button>
                <Button
                  color="primary" radius="full"
                  isLoading={saving}
                  isDisabled={!editForm || !isEntryValid(editForm)}
                  onPress={saveEdit}
                >
                  {saving ? "Saving..." : "Save changes"}
                </Button>
              </ModalFooter>
            </>
          )}
        </ModalContent>
      </Modal>
    </>
  );
}

export function QuickAddModal({ isOpen, onClose, onSaved }) {
  const [pots, setPots] = useState([]);
  const [currencyInfo, setCurrencyInfo] = useState(null);
  const [categories] = useCategories();
  const [form, setForm] = useState({
    kind: "EXPENSE", name: "", category: "Food", amount: "", pot: "", notes: "",
    currency: "GBP", account_id: lastAccount(), paid_by: "",
  });
  const [dateValue, setDateValue] = useState(() => today());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!isOpen) return;
    Promise.all([get("/api/pots/"), get("/api/currencies/")])
      .then(([potList, cur]) => {
        setPots(potList.results || potList);
        setCurrencyInfo(cur);
        setForm((f) => ({ ...f, currency: cur.base_currency }));
      })
      .catch((e) => setError(e.message));
  }, [isOpen]);

  async function save(e) {
    e.preventDefault();
    if (!isEntryValid(form)) return;
    setSaving(true);
    setError("");
    try {
      await api("/api/transactions/", { method: "POST", body: toPayload(form, toIsoDate(dateValue || today())) });
      rememberAccount(form.account_id);
      setForm({ ...form, name: "", amount: "", notes: "" });
      await onSaved();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="2xl" placement="center" scrollBehavior="inside">
      <ModalContent>
        <form onSubmit={save} className="flex min-h-0 flex-col">
          <ModalHeader>Add an entry</ModalHeader>
          <ModalBody className="max-h-[65vh] overflow-y-auto">
            {error && <p className="text-sm text-danger" role="alert">{error}</p>}
            <div className="grid gap-4 sm:grid-cols-2">
              <EntryFields form={form} setForm={setForm} pots={pots} categories={categories}
                currencies={currencyInfo?.currencies} dateValue={dateValue} setDateValue={setDateValue} />
            </div>
          </ModalBody>
          <ModalFooter>
            <Button variant="flat" radius="full" onPress={onClose}>Cancel</Button>
            <Button type="submit" color="primary" radius="full" isLoading={saving} isDisabled={!isEntryValid(form)}>Add</Button>
          </ModalFooter>
        </form>
      </ModalContent>
    </Modal>
  );
}
