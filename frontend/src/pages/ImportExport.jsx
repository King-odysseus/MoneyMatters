import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  Button, Card, CardBody, Checkbox, Chip, Input, Select, SelectItem,
  Table, TableBody, TableCell, TableColumn, TableHeader, TableRow, Textarea,
} from "@heroui/react";
import { api, currency, currentFinancialYear, del, formatDate, get, post } from "../api";
import { useAuth } from "../auth";
import { ErrorNote, Loading, PageHead } from "../components/ui";
import { useCategories } from "./features/categories";
import { AccountSelect, accountValue, useFeatureRecords } from "./features/shared";

const YEARS_OFFERED = 8;
const MAX_BYTES = 2 * 1024 * 1024;
const MAX_PDF_BYTES = 10 * 1024 * 1024;

const COLUMN_FIELDS = [
  ["date", "Date"], ["name", "Description"], ["amount", "Amount (minus for spending)"],
  ["money_in", "Money in"], ["money_out", "Money out"], ["category", "Category (optional)"],
];
const DATE_ORDERS = [["auto", "Work it out"], ["dmy", "Day first"], ["mdy", "Month first"], ["ymd", "Year first"]];
const SELECT = "rounded-lg bg-content1 px-2 py-1.5 text-sm";

// Says which column is which. Asked once: the answer is remembered for the next
// file with the same column names.
function ColumnChoices({ layout, busy, onUse }) {
  const [mapping, setMapping] = useState(layout.mapping);
  const set = (field, value) => setMapping((current) => {
    const next = { ...current, [field]: value };
    if (value === "") delete next[field];
    return next;
  });
  const complete = "date" in mapping && "name" in mapping && ["amount", "money_in", "money_out"].some((f) => f in mapping);
  const example = (index) => layout.sample?.map((cells) => cells[index]).find((c) => c?.trim());

  return (
    <div className="flex flex-col gap-3 rounded-2xl bg-default-100 p-4">
      <p className="text-sm font-semibold">Which column is which?</p>
      <p className="text-sm text-default-500">
        Choose the date, the description, and either one amount column or the money in and money out columns.
        This is remembered for this bank.
      </p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {COLUMN_FIELDS.map(([field, label]) => (
          <label key={field} className="flex flex-col gap-1 text-xs text-default-500">
            {label}
            <select aria-label={label} className={SELECT} value={mapping[field] ?? ""}
              onChange={(e) => set(field, e.target.value === "" ? "" : Number(e.target.value))}>
              <option value="">Not in this file</option>
              {layout.columns.map((name, index) => (
                <option key={index} value={index}>
                  {name || `Column ${index + 1}`}{example(index) ? ` (e.g. ${example(index).slice(0, 30)})` : ""}
                </option>
              ))}
            </select>
          </label>
        ))}
        <label className="flex flex-col gap-1 text-xs text-default-500">
          Dates are written
          <select aria-label="Dates are written" className={SELECT} value={mapping.date_order ?? "auto"} onChange={(e) => set("date_order", e.target.value)}>
            {DATE_ORDERS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
      </div>
      <Button className="self-start" color="primary" radius="full" size="sm" isDisabled={!complete || busy}
        onPress={() => onUse(mapping)}>
        Read with these columns
      </Button>
    </div>
  );
}

function ImportCard() {
  const inputRef = useRef(null);
  const [fileName, setFileName] = useState("");
  const [rows, setRows] = useState(null);
  const [chosen, setChosen] = useState(() => new Set());
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [created, setCreated] = useState(null);
  const [categories] = useCategories();
  const [account, setAccount] = useState("");
  const [batches, setBatches] = useState([]);
  const fileRef = useRef(null);
  const [pasting, setPasting] = useState(false);
  const [pasted, setPasted] = useState("");
  const [layout, setLayout] = useState(null);
  const [changing, setChanging] = useState(false);
  // Null unless the lines were read from a PDF or pasted text, which need checking.
  const [skipped, setSkipped] = useState(null);
  const loadBatches = () => get("/api/import/batches/").then(setBatches).catch((e) => setError(e.message));
  useEffect(() => { loadBatches(); }, []);

  const change = (line, fields) =>
    setRows((all) => all.map((r) => (r.line === line ? { ...r, ...fields, remembered: false } : r)));

  async function undo(batch) {
    if (!window.confirm(`Remove all ${batch.count} entries from this import?`)) return;
    setError("");
    try {
      await del(`/api/import/batches/${batch.batch}/`);
      setCreated(null);
      await loadBatches();
    } catch (err) {
      setError(err.message);
    }
  }

  function reset() {
    setRows(null);
    setChosen(new Set());
    setFileName("");
    setLayout(null);
    setChanging(false);
    setSkipped(null);
    if (inputRef.current) inputRef.current.value = "";
  }

  // Sends a file or pasted text and shows what was found. Nothing is saved.
  async function read(body) {
    setError("");
    setCreated(null);
    setBusy("preview");
    try {
      const result = await api("/api/import/preview/", { method: "POST", body });
      setLayout(result.columns ? result : null);
      setChanging(false);
      setSkipped(result.skipped ?? null);
      setRows(result.rows ?? null);
      // Likely duplicates start unticked so a second import does not double up.
      setChosen(new Set((result.rows ?? []).filter((r) => !r.error && !r.duplicate).map((r) => r.line)));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  }

  function fileBody(file, mapping) {
    const body = new FormData();
    body.append("file", file);
    if (mapping) body.append("mapping", JSON.stringify(mapping));
    return body;
  }

  async function preview(file) {
    if (!file) return;
    reset();
    setError("");
    setCreated(null);
    const limit = file.name.toLowerCase().endsWith(".pdf") ? MAX_PDF_BYTES : MAX_BYTES;
    if (file.size > limit) {
      setError(`That file is larger than ${limit / (1024 * 1024)} MB. Split it into smaller files and import them one at a time.`);
      return;
    }
    setFileName(file.name);
    fileRef.current = file;
    await read(fileBody(file));
  }

  async function confirm() {
    setBusy("commit");
    setError("");
    try {
      const result = await post("/api/import/commit/", {
        account_id: accountValue(account),
        rows: rows.filter((r) => chosen.has(r.line))
          .map(({ date, name, amount, kind, category, match }) => ({ date, name, amount, kind, category, match })),
      });
      reset();
      setCreated(result);
      await loadBatches();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  }

  const toggle = (line) => setChosen((prev) => {
    const next = new Set(prev);
    if (!next.delete(line)) next.add(line);
    return next;
  });

  const problems = rows?.filter((r) => r.error).length || 0;
  const duplicates = rows?.filter((r) => !r.error && r.duplicate).length || 0;

  return (
    <Card shadow="md" radius="lg" className="mb-4">
      <CardBody className="gap-4 p-5">
        <div>
          <h2 className="text-lg font-bold">Import a bank statement</h2>
          <p className="text-sm text-default-500">
            Choose a statement file or paste its text, check what was found, then confirm. Nothing is saved until you confirm.
          </p>
        </div>

        <div className="rounded-2xl bg-default-100 p-4 text-sm">
          <p className="mb-1 font-semibold">What you can bring in</p>
          <ul className="list-disc pl-5 text-default-500">
            <li>CSV files from any bank. If the column names are new, you say which is which, once.</li>
            <li>OFX, QFX and QIF files, which many banks offer beside CSV.</li>
            <li>PDF statements downloaded from your bank. Check the rows, as every bank lays them out differently. Scans and photos cannot be read.</li>
            <li>If a PDF will not read, copy its transaction lines and use Paste statement text.</li>
            <li>A line without a category gets the one you last used for that payee, otherwise Other.</li>
            <li>Up to 2,000 rows and 2 MB (10 MB for a PDF). Amounts are read in your household currency.</li>
          </ul>
        </div>

        <ErrorNote message={error} />
        {created !== null && (
          <p role="status" className="rounded-2xl bg-success/10 px-4 py-3 text-sm text-success">
            {importedText(created)}{" "}
            <Link to="/transactions" className="font-semibold underline">View transactions</Link>
          </p>
        )}

        <input ref={inputRef} type="file" accept=".csv,.ofx,.qfx,.qif,.pdf,text/csv,application/pdf" className="hidden" tabIndex={-1} aria-hidden="true"
          onChange={(e) => preview(e.target.files[0])} />
        <div className="flex flex-wrap items-center gap-3">
          <Button color="primary" radius="full" isDisabled={Boolean(busy)} onPress={() => inputRef.current?.click()}>
            Choose statement file
          </Button>
          <Button variant="flat" radius="full" isDisabled={Boolean(busy)} aria-expanded={pasting}
            onPress={() => setPasting((open) => !open)}>
            Paste statement text
          </Button>
          {fileName && <span className="break-all text-sm text-default-500">{fileName}</span>}
        </div>

        {pasting && (
          <div className="flex flex-col items-start gap-2">
            <Textarea label="Transaction lines copied from your statement" minRows={5} maxRows={12}
              value={pasted} onValueChange={setPasted} />
            <Button color="primary" variant="flat" radius="full" isDisabled={!pasted.trim() || Boolean(busy)}
              onPress={() => { reset(); read({ text: pasted }); }}>
              Read this text
            </Button>
          </div>
        )}

        {busy === "preview" && <Loading label="Reading your statement..." />}

        {layout && (layout.needs_mapping || changing) && (
          <ColumnChoices layout={layout} busy={Boolean(busy)}
            onUse={(mapping) => read(fileBody(fileRef.current, mapping))} />
        )}
        {layout && !layout.needs_mapping && !changing && (
          <Button className="self-start" variant="light" size="sm" radius="full" onPress={() => setChanging(true)}>
            Something in the wrong column? Change columns
          </Button>
        )}
        {skipped !== null && (
          <p role="status" className="rounded-2xl bg-warning/10 px-4 py-3 text-sm">
            {skipped > 0 && `${skipped} ${skipped === 1 ? "line has" : "lines have"} an amount but no date, so ${skipped === 1 ? "it was" : "they were"} left out. `}
            Check the list against your statement, and check money in and money out are the right way round.
          </p>
        )}

        {rows && rows.length === 0 && <p className="text-sm text-default-500">No rows were found in that file.</p>}

        {rows && rows.length > 0 && (
          <>
            <p className="text-sm text-default-500">
              {chosen.size} of {rows.length} rows ticked.
              {duplicates > 0 && ` ${duplicates} look like entries you already have, so they are unticked.`}
              {problems > 0 && ` ${problems} have problems and cannot be imported.`}
            </p>
            <Table aria-label="Rows found in the file" removeWrapper classNames={{ base: "max-h-[28rem] overflow-auto" }}>
              <TableHeader>
                <TableColumn>IMPORT</TableColumn>
                <TableColumn>DATE</TableColumn>
                <TableColumn>NAME</TableColumn>
                <TableColumn>CATEGORY</TableColumn>
                <TableColumn>TYPE</TableColumn>
                <TableColumn align="end">AMOUNT</TableColumn>
                <TableColumn>NOTE</TableColumn>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.line}>
                    <TableCell>
                      <Checkbox aria-label={`Import line ${r.line}`} isSelected={chosen.has(r.line)}
                        isDisabled={Boolean(r.error)} onValueChange={() => toggle(r.line)} />
                    </TableCell>
                    {/* A bad date is shown as typed so the user can find it in the file. */}
                    <TableCell className="whitespace-nowrap">{r.error ? r.date : formatDate(r.date)}</TableCell>
                    <TableCell>{r.name}</TableCell>
                    <TableCell>
                      {r.error ? r.category : (
                        <select aria-label={`Category for line ${r.line}`} value={r.category}
                          onChange={(e) => change(r.line, { category: e.target.value })}
                          className="rounded-lg bg-default-100 px-2 py-1 text-sm">
                          {[...new Set([r.category, ...categories[r.kind === "INCOME" ? "income" : "expense"]])]
                            .map((c) => <option key={c} value={c}>{c}</option>)}
                        </select>
                      )}
                      {r.remembered && <Chip size="sm" variant="flat" color="primary" className="ml-2">Remembered</Chip>}
                    </TableCell>
                    <TableCell>
                      {r.kind && !r.error ? (
                        <select aria-label={`Type for line ${r.line}`} value={r.kind}
                          onChange={(e) => change(r.line, { kind: e.target.value })}
                          className="rounded-lg bg-default-100 px-2 py-1 text-sm">
                          <option value="INCOME">Money in</option>
                          <option value="EXPENSE">Spending</option>
                        </select>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{r.error ? r.amount : currency(r.amount)}</TableCell>
                    <TableCell>
                      {r.error
                        ? <span className="text-sm text-danger">Line {r.line}: {r.error}</span>
                        : r.duplicate ? <Chip size="sm" variant="flat" color="warning">Possible duplicate</Chip>
                          : r.match && (
                            // Saving ticks the bill or pay off instead of adding a
                            // second entry. The cross keeps it as a plain entry.
                            <Chip size="sm" variant="flat" color="success"
                              onClose={() => setRows((all) => all.map((x) => (x.line === r.line ? { ...x, match: null } : x)))}>
                              {r.match.type === "bill" ? `Pays ${r.match.name}` : `${r.match.name} received`}
                            </Chip>
                          )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <AccountSelect className="max-w-64" label="Which account is this statement for?"
              value={account} onChange={setAccount} />
            <div className="flex flex-wrap gap-3">
              <Button color="primary" radius="full" isLoading={busy === "commit"} isDisabled={chosen.size === 0}
                onPress={confirm}>
                Import {chosen.size} {chosen.size === 1 ? "row" : "rows"}
              </Button>
              <Button variant="flat" radius="full" isDisabled={Boolean(busy)} onPress={reset}>Cancel</Button>
            </div>
          </>
        )}

        {batches.length > 0 && (
          <div className="flex flex-col gap-1">
            <h3 className="font-semibold">Past imports</h3>
            {batches.slice(0, 5).map((b) => (
              <div key={b.batch} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span>
                  {[b.count > 0 && `${b.count} ${b.count === 1 ? "entry" : "entries"}`,
                    b.bills > 0 && `${b.bills} ${b.bills === 1 ? "bill" : "bills"} marked paid`].filter(Boolean).join(", ")}
                  , {formatDate(b.first)} to {formatDate(b.last)}
                </span>
                <Button size="sm" variant="light" color="danger" radius="full" onPress={() => undo(b)}>Undo</Button>
              </div>
            ))}
          </div>
        )}
      </CardBody>
    </Card>
  );
}

// What one import did, in words: new entries, bills ticked off, pay received.
function importedText(result) {
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const parts = [plural(result.created, "entry added", "entries added")];
  if (result.bills_paid) parts.push(plural(result.bills_paid, "bill marked paid", "bills marked paid"));
  if (result.income_received) parts.push(plural(result.income_received, "income marked received", "incomes marked received"));
  return `${parts.join(", ")}.`;
}

// Words to categories, so imported lines can be filed without touching each one.
function RulesCard({ canWrite }) {
  const { records, error, setError, save, remove } = useFeatureRecords("import-rule");
  const [categories] = useCategories();
  const [match, setMatch] = useState("");
  const [category, setCategory] = useState("");
  const [busy, setBusy] = useState(false);
  const [addFailed, setAddFailed] = useState(false);

  // One list for both kinds: a rule says "these words, this category".
  const options = [...new Set([...(categories.expense ?? []), ...(categories.income ?? [])])];
  // The first saved category stays chosen when the name is gone, so a rule is
  // not silently rewritten to a different one.
  const chosen = options.includes(category) ? category : options[0] ?? "";

  async function add(e) {
    e.preventDefault();
    const words = match.trim();
    if (!words || !chosen) return;
    setBusy(true);
    setAddFailed(false);
    try {
      await save(null, { match: words, category: chosen });
      setMatch("");
    } catch (err) {
      setError(err.message);
      setAddFailed(true);
    } finally {
      setBusy(false);
    }
  }

  const rules = records ?? [];

  return (
    <Card shadow="md" radius="lg" className="mb-4">
      <CardBody className="gap-4 p-5">
        <div>
          <h2 className="text-lg font-bold">Category rules</h2>
          <p className="text-sm text-default-500">
            If the description contains these words, use this category. Example: tesco means Food.
          </p>
        </div>
        {!canWrite && (
          <p className="text-sm text-default-500">You have view-only access, so rules cannot be changed.</p>
        )}
        {canWrite && (
          <form className="flex flex-wrap items-end gap-3" onSubmit={add} noValidate>
            <Input aria-label="Words to match" placeholder="Words to match, e.g. tesco" className="max-w-64"
              value={match} onValueChange={setMatch} maxLength={120} />
            <Select aria-label="Category" className="max-w-48" disallowEmptySelection
              selectedKeys={[chosen || "none"]} onSelectionChange={(keys) => setCategory([...keys][0] === "none" ? "" : [...keys][0])}
              isDisabled={options.length === 0}>
              {options.length === 0 ? (
                <SelectItem key="none">No categories yet</SelectItem>
              ) : options.map((c) => <SelectItem key={c}>{c}</SelectItem>)}
            </Select>
            <Button type="submit" color="primary" radius="full" isLoading={busy} isDisabled={!match.trim() || !chosen}>
              Add rule
            </Button>
          </form>
        )}
        <ErrorNote message={error} className="mb-0" />
        {rules.length === 0 && (
          <p className="text-sm text-default-500">
            {records === null ? (addFailed ? "Rules could not be loaded." : "Loading rules...") : "No rules yet."}
          </p>
        )}
        {rules.map((rule) => (
          <div key={rule.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span>
              <span className="font-semibold">{rule.payload.match}</span>
              <span className="text-default-500"> means {rule.payload.category}</span>
            </span>
            {canWrite && (
              <Button size="sm" variant="light" color="danger" radius="full"
                aria-label={`Delete rule for ${rule.payload.match}`}
                onPress={() => remove(rule, `Delete the rule for "${rule.payload.match}"?`)}>
                Delete
              </Button>
            )}
          </div>
        ))}
      </CardBody>
    </Card>
  );
}

export default function ImportExport() {
  const { me } = useAuth();
  const canWrite = me.profile.permission_role !== "VIEWER";
  const startMonth = me.household?.fiscal_year_start_month || 1;
  const thisYear = currentFinancialYear(startMonth);
  const [year, setYear] = useState(String(thisYear));

  return (
    <>
      <PageHead title="Import and export" sub="Bring in a bank statement, or take your records out as a spreadsheet." />

      {canWrite ? <ImportCard /> : (
        <p className="mb-4 text-sm text-default-500">You have view-only access, so you cannot import. Downloads still work.</p>
      )}

      <RulesCard canWrite={canWrite} />

      <Card shadow="md" radius="lg">
        <CardBody className="gap-4 p-5">
          <div>
            <h2 className="text-lg font-bold">Download</h2>
            <p className="text-sm text-default-500">CSV files open in Excel, Numbers and Google Sheets.</p>
          </div>
          <Select label="Year" className="max-w-56" disallowEmptySelection selectedKeys={[year]}
            onSelectionChange={(keys) => setYear([...keys][0])}>
            {Array.from({ length: YEARS_OFFERED }, (_, i) => thisYear - i).map((y) => (
              <SelectItem key={String(y)}>{startMonth === 1 ? String(y) : `${y}/${y + 1}`}</SelectItem>
            ))}
          </Select>
          <div className="flex flex-wrap gap-3">
            <Button as="a" download href={`/api/export/transactions.csv?year=${year}`} color="primary" variant="flat" radius="full">
              Download transactions
            </Button>
            <Button as="a" download href={`/api/export/ledger.csv?year=${year}`} color="primary" variant="flat" radius="full">
              Download year ledger
            </Button>
          </div>
        </CardBody>
      </Card>
    </>
  );
}
