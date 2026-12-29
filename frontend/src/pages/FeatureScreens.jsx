import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Button,
  Card,
  CardBody,
  CardHeader,
  Checkbox,
  Chip,
  Input,
  Progress,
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
import { currency, del, get, patch, post } from "../api";
import { useAuth } from "../auth";
import { PageHead, Stat, StatRow } from "../components/ui";

const today = () => new Date().toISOString().slice(0, 10);

const num = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

// Inline failure note, matching the app-wide pattern for API errors.
function ErrorNote({ message, className = "mb-4" }) {
  if (!message) return null;
  return (
    <p className={`${className} text-sm text-danger`} role="alert">{message}</p>
  );
}

// The seven feature screens share one household-scoped record API:
// GET /api/features/<kind>/ lists, POST creates with {"payload": {...}},
// PATCH/DELETE hit /api/features/<kind>/<id>/, and /summary/ rolls the
// household totals up. This hook keeps list + summary in step: it reloads
// both after every write so the cards above always match what is stored.
function useFeatureRecords(kind) {
  const [records, setRecords] = useState(null);
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    Promise.all([get(`/api/features/${kind}/`), get(`/api/features/${kind}/summary/`)])
      .then(([rows, rollup]) => {
        if (!alive) return;
        setRecords(rows);
        setSummary(rollup);
      })
      .catch((e) => alive && setError(e.message));
    return () => { alive = false; };
  }, [kind]);

  const reload = () =>
    Promise.all([get(`/api/features/${kind}/`), get(`/api/features/${kind}/summary/`)])
      .then(([rows, rollup]) => {
        setRecords(rows);
        setSummary(rollup);
      })
      .catch((e) => { setError(e.message); throw e; });

  return { records, summary, error, setError, reload };
}

// Viewer role is read-only everywhere in the app (same check as Pots,
// Dashboard, Transactions...), so write buttons stay out of the page for them.
function useCanWrite() {
  const { me } = useAuth();
  return me?.profile?.permission_role !== "VIEWER";
}

// Section title used inside cards, matching the mockup's card headers.
function SectionTitle({ children, hint }) {
  return (
    <CardHeader className="flex-col items-start gap-1 px-5 pt-5">
      <h2 className="text-lg font-bold">{children}</h2>
      {hint && <p className="text-sm text-default-500">{hint}</p>}
    </CardHeader>
  );
}

export function Assistant() {
  const canWrite = useCanWrite();
  const greeting = "Ask me about a household total, a bill, or a transaction.";
  // Prior turns come from /api/features/assistant/ (newest first from the
  // API); reversed here so the chat reads oldest at the top.
  const [turns, setTurns] = useState([]);
  const [loadError, setLoadError] = useState("");
  const [sendError, setSendError] = useState("");
  const [question, setQuestion] = useState("");
  const [sending, setSending] = useState(false);
  const suggestions = ["What can you help with?", "Where do I see this month's spending?", "How do recurring bills work?"];

  useEffect(() => {
    let alive = true;
    get("/api/features/assistant/")
      .then((rows) => {
        if (!alive) return;
        setTurns([...rows].reverse().map((row) => row.payload ?? {}));
      })
      .catch((e) => alive && setLoadError(e.message));
    return () => { alive = false; };
  }, []);

  const send = async (text) => {
    const trimmed = (text ?? question).trim();
    if (!trimmed || sending || !canWrite) return;
    setSending(true);
    setSendError("");
    try {
      const turn = await post("/api/assistant/ask/", { question: trimmed });
      setTurns((current) => [...current, { question: turn.question, answer: turn.answer }]);
      setQuestion("");
    } catch (err) {
      setSendError(err.message);
    } finally {
      setSending(false);
    }
  };

  const messages = [
    { from: "assistant", text: greeting },
    ...turns.flatMap((turn) => [
      { from: "you", text: turn.question ?? "" },
      { from: "assistant", text: turn.answer ?? "" },
    ]),
  ];

  return (
    <>
      <PageHead title="Assistant" sub="Ask questions in plain words about the money already recorded in this household." />

      <ErrorNote message={loadError} />

      <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
        <Card shadow="md" radius="lg">
          <CardBody className="gap-2 p-3">
            <span className="px-3 pb-1 text-[11px] font-bold uppercase tracking-widest text-default-400">Recent</span>
            <p className="px-3 text-sm text-default-500">
              {turns.length} saved {turns.length === 1 ? "question" : "questions"}. Conversations are kept for this
              household and reload next time you visit.
            </p>
          </CardBody>
        </Card>

        <Card shadow="md" radius="lg">
          <SectionTitle hint="Answers here are guidance only; the assistant never reads or changes your records.">
            MoneyMatters assistant
          </SectionTitle>
          <CardBody className="gap-4 px-5 pb-5">
            <div className="flex min-h-64 flex-col gap-3 overflow-y-auto rounded-2xl bg-default-50 p-4">
              {messages.map((message, index) => (
                <div
                  key={`message-${index}`}
                  className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                    message.from === "you"
                      ? "self-end rounded-br-md bg-primary text-primary-foreground"
                      : "self-start rounded-bl-md bg-content1"
                  }`}
                >
                  {message.text}
                </div>
              ))}
              {sending && (
                <div className="self-start rounded-bl-md bg-content1 px-4 py-2.5 text-sm text-default-500">
                  Thinking...
                </div>
              )}
              {messages.length === 1 && !sending && (
                <div className="flex flex-wrap gap-2 pt-2">
                  {suggestions.map((suggestion) => (
                    <Chip key={suggestion} variant="flat" color="primary" radius="full" className="cursor-pointer" onPress={() => send(suggestion)}>
                      {suggestion}
                    </Chip>
                  ))}
                </div>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <Input
                aria-label="Question"
                placeholder="Ask about your money"
                radius="full"
                className="min-w-52 flex-1"
                value={question}
                onValueChange={setQuestion}
                isDisabled={!canWrite}
                onKeyDown={(event) => event.key === "Enter" && send()}
              />
              <Button color="primary" radius="full" isDisabled={!canWrite || sending} onPress={() => send()}>Send</Button>
            </div>
            <ErrorNote message={sendError} className="mb-0" />
            <p className="text-xs text-default-500">
              {canWrite
                ? "The assistant does not create or change financial records."
                : "Viewers can read the conversation but cannot ask new questions."}
            </p>
          </CardBody>
        </Card>
      </div>
    </>
  );
}

// Carry-forward options for the close, in the order shown on the page. The
// keys are what the close payload stores, so history can show them back.
const CARRY_OPTIONS = [
  ["recurring_bills", "Keep recurring bills", "Amounts stay the same. You can edit them any time."],
  ["pot_balances", "Keep pot balances", "Closing pot balances become the opening ones."],
  ["unpaid_bills", "Carry unpaid bills", "Bills still due this year move across."],
  ["opening_balances", "Carry opening balances", "Account starting balances move into January."],
];

export function YearEnd() {
  const canWrite = useCanWrite();
  const year = new Date().getFullYear();
  const nextYear = year + 1;
  const [checks, setChecks] = useState([false, false, false, false, false]);
  const [carry, setCarry] = useState(() => Object.fromEntries(CARRY_OPTIONS.map(([key]) => [key, true])));
  const [status, setStatus] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [closeError, setCloseError] = useState("");
  const [closing, setClosing] = useState(false);
  const [closing_balances, setClosingBalances] = useState(null);
  const [ledger, setLedger] = useState(null);
  const items = [
    "Review unpaid bills",
    "Check recurring expenses",
    "Review pots and goals",
    "Reconcile transactions",
    "Download a backup",
  ];
  const ready = checks.every(Boolean);
  const openChecks = checks.filter((checked) => !checked).length;

  // Close status for this year, the household's recorded positions, and the
  // ledger totals for the stat cards; each failure leaves the page usable.
  useEffect(() => {
    let alive = true;
    get(`/api/year-end/${year}/`)
      .then((data) => alive && setStatus(data))
      .catch((e) => alive && setLoadError(e.message));
    get("/api/features/account/summary/")
      .then((data) => alive && setClosingBalances(data.records ?? []))
      .catch(() => {}); // The closing-balances table falls back to its empty state.
    get("/api/ledger/", { year })
      .then((data) => alive && setLedger(data))
      .catch(() => {});
    return () => { alive = false; };
  }, [year]);

  const closeYear = async () => {
    if (!ready || closed || closing || !canWrite) return;
    setClosing(true);
    setCloseError("");
    try {
      const record = await post("/api/year-end/close/", { year, carry });
      setStatus((current) => ({
        ...current,
        closed: true,
        last_closed_year: year,
        carry_forward_from: year,
        history: [{
          year,
          carry: record.payload?.carry ?? carry,
          closed_at: record.created_at,
        }, ...(current?.history ?? [])].sort((a, b) => b.year - a.year),
      }));
    } catch (err) {
      // A duplicate close (already closed elsewhere) lands here as a 400.
      setCloseError(err.message);
    } finally {
      setClosing(false);
    }
  };

  const closed = Boolean(status?.closed);
  const months = ledger?.months ?? [];
  const income = months.reduce((sum, m) => sum + num(m.entry?.joint_income), 0);
  const spent = months.reduce((sum, m) => sum + num(m.entry?.expenses), 0);
  const monthsRecorded = months.filter((m) => m.entry).length;

  return (
    <>
      <PageHead title="Year close-out" sub={`Review ${year}, lock it, and open ${nextYear} with the right starting balances.`}>
        {status === null && !loadError && <Chip variant="flat" radius="full">Checking...</Chip>}
        {status && (
          <Chip color={closed ? "success" : "warning"} variant="flat" radius="full">
            {closed ? `${year} closed` : `${year} is open`}
          </Chip>
        )}
      </PageHead>

      <ErrorNote message={loadError} />

      {closed && (
        <Card shadow="md" radius="lg" className="mb-4">
          <CardBody className="flex-row flex-wrap items-center gap-4 p-5">
            <span aria-hidden="true" className="flex h-11 w-11 items-center justify-center rounded-full bg-success text-lg text-success-foreground">Done</span>
            <div className="min-w-0 flex-1">
              <p className="text-lg font-bold">{year} is closed</p>
              <p className="text-sm text-default-500">
                The close is saved. A closed year cannot be closed again, and the carry choices below were recorded
                for {nextYear}.
              </p>
            </div>
          </CardBody>
        </Card>
      )}

      <StatRow>
        <Stat
          label={`Money in, ${year}`}
          value={ledger ? currency(income) : "--"}
          hint={ledger ? "From the ledger's recorded income" : "Ledger totals load with the page"}
        />
        <Stat
          label={`Spent, ${year}`}
          value={ledger ? currency(spent) : "--"}
          hint={ledger ? "Recorded transactions plus recurring expenses" : "Ledger totals load with the page"}
        />
        <Stat
          label="Saved over the year"
          value={ledger ? currency(income - spent) : "--"}
          hint="Money in minus spending"
        />
        <Stat
          label="Months recorded"
          value={ledger ? `${monthsRecorded} of 12` : "--"}
          hint="Months with recorded income or spending"
        />
      </StatRow>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card shadow="md" radius="lg">
          <SectionTitle hint={ready ? "Everything is ready." : `${openChecks} thing${openChecks === 1 ? "" : "s"} still to check.`}>
            Before you close
          </SectionTitle>
          <CardBody className="gap-2 px-5 pb-5">
            {items.map((item, index) => (
              <div key={item} className="flex items-center gap-3 rounded-xl bg-default-50 px-3 py-2.5">
                <Checkbox
                  isSelected={checks[index]}
                  isDisabled={closed}
                  onValueChange={(value) => setChecks((current) => current.map((checked, itemIndex) => (itemIndex === index ? value : checked)))}
                >
                  <span className="text-sm font-medium">{item}</span>
                </Checkbox>
              </div>
            ))}
            <div className="mt-2 flex flex-wrap items-center justify-end gap-3">
              {!ready && !closed && <span className="text-sm text-default-500">Tick every check before closing the year.</span>}
              {!canWrite && closed === false && status && <span className="text-sm text-default-500">Viewers cannot close the year.</span>}
              <Button radius="full" color="primary" isDisabled={!ready || closed || !canWrite} isLoading={closing} onPress={closeYear}>
                Close {year} and start {nextYear}
              </Button>
            </div>
            <ErrorNote message={closeError} className="mb-0" />
          </CardBody>
        </Card>

        <Card shadow="md" radius="lg">
          <SectionTitle hint={`Choose what ${nextYear} starts with.`}>Carry into {nextYear}</SectionTitle>
          <CardBody className="gap-3 px-5 pb-5">
            {CARRY_OPTIONS.map(([key, label, hint]) => (
              <div key={key} className="flex items-start gap-3 rounded-xl bg-default-50 px-3 py-2.5">
                <Checkbox
                  aria-label={label}
                  className="mt-0.5"
                  isSelected={carry[key]}
                  isDisabled={closed}
                  onValueChange={(value) => setCarry((current) => ({ ...current, [key]: value }))}
                >
                  <span className="text-sm font-medium">{label}</span>
                </Checkbox>
                <p className="text-xs text-default-500">{hint}</p>
              </div>
            ))}
            <p className="text-xs text-default-500">The choices you leave ticked are saved with the close.</p>
          </CardBody>
        </Card>
      </div>

      <Card shadow="md" radius="lg" className="mt-4">
        <SectionTitle hint={`These become the opening balances for ${nextYear}.`}>Closing balances, {year}</SectionTitle>
        <CardBody className="px-2 pb-3">
          <Table aria-label={`Closing balances, ${year}`} removeWrapper>
            <TableHeader>
              <TableColumn>Name</TableColumn>
              <TableColumn>Type</TableColumn>
              <TableColumn align="end">Closing balance</TableColumn>
            </TableHeader>
            <TableBody emptyContent="Nothing to close yet. Accounts recorded on the Accounts page appear here.">
              {(closing_balances ?? []).map((record) => (
                <TableRow key={`closing-${record.id}`}>
                  <TableCell className="font-medium">{record.payload?.name}</TableCell>
                  <TableCell>
                    <Chip size="sm" variant="flat" color={record.payload?.side === "owe" ? "danger" : "success"}>
                      {record.payload?.side === "owe" ? "You owe" : "You own"}
                    </Chip>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{currency(record.payload?.amount)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardBody>
      </Card>

      <Card shadow="md" radius="lg" className="mt-4">
        <SectionTitle hint="The status of each close-out year.">Years</SectionTitle>
        <CardBody className="px-2 pb-3">
          <Table aria-label="Years" removeWrapper>
            <TableHeader>
              <TableColumn>Year</TableColumn>
              <TableColumn>Status</TableColumn>
              <TableColumn>Closed by</TableColumn>
              <TableColumn>Closed on</TableColumn>
            </TableHeader>
            <TableBody emptyContent={loadError ? undefined : "No years closed yet."}>
              {(status?.history ?? []).map((row) => (
                <TableRow key={`year-${row.year}`}>
                  <TableCell className="font-medium">{row.year}</TableCell>
                  <TableCell>
                    <Chip size="sm" variant="flat" color="success">Closed</Chip>
                  </TableCell>
                  <TableCell>{row.closed_by ?? "-"}</TableCell>
                  <TableCell>{row.closed_at ? new Date(row.closed_at).toLocaleDateString("en-GB") : "-"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardBody>
      </Card>
    </>
  );
}

export function Challenge() {
  const canWrite = useCanWrite();
  // One challenge record per person holds the saved week numbers, so the
  // shared feature-record endpoint restores ticks after a reload; the
  // record is created on the first toggle for a person and patched after.
  const { records, error: loadError, reload } = useFeatureRecords("challenge");
  const [person, setPerson] = useState("You");
  const [writeError, setWriteError] = useState("");
  const [saving, setSaving] = useState(false);
  const people = ["You", "Household member"];

  const recordFor = (name) => records?.find((record) => record.payload?.person === name);
  const done = new Set(recordFor(person)?.payload?.weeks ?? []);
  const weeklyUnit = recordFor(person)?.payload?.weekly_unit ?? 1;
  const saved = [...done].reduce((sum, week) => sum + week, 0) * weeklyUnit;
  const nextWeek = Array.from({ length: 52 }, (_, i) => i + 1).find((week) => !done.has(week));

  const saveChallenge = async (weeks, unit) => {
    if (!canWrite || saving || records === null) return;
    const record = recordFor(person);
    const payload = { person, weeks: [...weeks].sort((a, b) => a - b), weekly_unit: unit };
    setSaving(true);
    setWriteError("");
    try {
      if (record) await patch(`/api/features/challenge/${record.id}/`, { payload });
      else await post("/api/features/challenge/", { payload });
      await reload();
    } catch (e) {
      setWriteError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (week) => {
    // Viewers never write, and rapid taps must not interleave a stale
    // week list with a newer one, so one save runs at a time.
    if (!canWrite || saving) return;
    const record = recordFor(person);
    const weeks = new Set(record?.payload?.weeks ?? []);
    weeks.has(week) ? weeks.delete(week) : weeks.add(week);
    await saveChallenge(weeks, weeklyUnit);
  };

  return (
    <>
      <PageHead title="Savings challenge" sub="Increase your savings each week for 52 weeks. Tick each week as it is saved.">
        <Tabs selectedKey={person} onSelectionChange={setPerson} aria-label="Person" radius="full">
          {people.map((name) => (
            <Tab key={name} title={name} />
          ))}
        </Tabs>
      </PageHead>

      <ErrorNote message={writeError || loadError} />

      <StatRow cols={3}>
        <Stat hero label="Saved so far" value={currency(saved)} hint={`Full challenge is ${currency(1378 * weeklyUnit)}`} />
        <Stat label="Weeks done" value={`${done.size} of 52`} hint={`For ${person}`} />
        <Stat label="Next payment" value={nextWeek ? currency(nextWeek * weeklyUnit) : "All done"} hint={nextWeek ? `Week ${nextWeek}` : "Challenge complete"} />
      </StatRow>

      <Card shadow="md" radius="lg">
        <SectionTitle hint="Ticked weeks are saved for each person and restored when you reload.">52 weeks</SectionTitle>
        <CardBody className="px-5 pb-5">
          <Select className="mb-4 max-w-xs" size="sm" label="Weekly savings increment"
            selectedKeys={[String(weeklyUnit)]} disallowEmptySelection
            isDisabled={!canWrite || saving || records === null || done.size > 0}
            description={done.size > 0 ? "Clear saved weeks before changing the increment." : "Choose the amount to increase savings by each week."}
            onSelectionChange={(keys) => {
              const unit = Number([...keys][0]);
              if ([1, 2, 5, 10, 20].includes(unit) && unit !== weeklyUnit) saveChallenge(done, unit);
            }}>
            {[1, 2, 5, 10, 20].map((unit) => <SelectItem key={String(unit)}>{currency(unit)}</SelectItem>)}
          </Select>
          <div className="grid grid-cols-7 gap-2 sm:grid-cols-[repeat(13,minmax(0,1fr))]">
            {Array.from({ length: 52 }, (_, index) => index + 1).map((week) => (
              <Button
                key={week}
                size="sm"
                radius="full"
                aria-pressed={done.has(week)}
                aria-label={`Week ${week}, ${currency(week * weeklyUnit)}`}
                variant={done.has(week) ? "solid" : "flat"}
                color={done.has(week) ? "success" : "default"}
                onPress={() => toggle(week)}
                isDisabled={!canWrite || saving || records === null}
                className="min-w-0 px-0"
              >
                {week}
              </Button>
            ))}
          </div>
        </CardBody>
      </Card>
    </>
  );
}

export function Accounts() {
  const canWrite = useCanWrite();
  const { records, summary, error, setError, reload } = useFeatureRecords("account");
  const [form, setForm] = useState({ name: "", side: "own", amount: "" });
  const [saving, setSaving] = useState(false);

  const owned = num(summary?.owned);
  const owed = num(summary?.owed);
  const amount = Number(form.amount);
  const canSave = form.name.trim() !== "" && Number.isFinite(amount) && amount >= 0;

  const row = (record) => (
    <div className="flex items-center gap-3 rounded-xl px-2 py-2">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">{record.payload?.name}</p>
        <p className="text-xs text-default-500">
          {record.payload?.side === "owe" ? "You owe" : "You own"}
          {record.payload?.note ? `; ${record.payload.note}` : ""}
        </p>
      </div>
      <span className="font-bold tabular-nums">{currency(record.payload?.amount)}</span>
      {canWrite && (
        <Button
          size="sm"
          isIconOnly
          variant="light"
          color="danger"
          radius="full"
          aria-label={`Remove ${record.payload?.name}`}
          onPress={() => removeAccount(record)}
        >
          Remove
        </Button>
      )}
    </div>
  );

  async function addAccount() {
    if (!canSave || saving) return;
    setSaving(true);
    setError("");
    try {
      await post("/api/features/account/", {
        payload: { name: form.name.trim(), side: form.side, amount },
      });
      await reload();
      setForm({ name: "", side: "own", amount: "" });
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function removeAccount(record) {
    if (!window.confirm(`Remove "${record.payload?.name}" from your accounts?`)) return;
    setError("");
    try {
      await del(`/api/features/account/${record.id}/`);
      await reload();
    } catch (err) {
      setError(err.message);
    }
  }

  const ownedRecords = (records ?? []).filter((record) => record.payload?.side !== "owe");
  const owedRecords = (records ?? []).filter((record) => record.payload?.side === "owe");

  return (
    <>
      <PageHead title="Accounts" sub="Record opening positions without mixing them into transaction history.">
        {summary && (
          <Chip variant="flat" radius="full">
            {summary.count} {summary.count === 1 ? "account" : "accounts"} recorded
          </Chip>
        )}
      </PageHead>

      <StatRow cols={3}>
        <Stat label="You own" value={currency(owned)} tone="good" hint="Recorded accounts marked as owned" />
        <Stat label="You owe" value={currency(owed)} tone="bad" hint="The mortgage balance lives on the Mortgage page" />
        <Stat hero label="Difference" value={currency(owned - owed)} />
      </StatRow>

      <ErrorNote message={error} />
      {records === null && !error && <p className="mb-4 text-sm text-default-500">Loading accounts...</p>}

      {canWrite && (
        <Card shadow="md" radius="lg">
          <SectionTitle hint="Record what you own and what you owe as separate accounts; the cards above add them up.">
            Add an account
          </SectionTitle>
          <CardBody className="gap-4 px-5 pb-5">
            <div className="grid gap-4 md:grid-cols-3">
              <Input
                label="Name"
                placeholder="Current account"
                radius="full"
                value={form.name}
                onValueChange={(value) => setForm((current) => ({ ...current, name: value }))}
              />
              <Select
                aria-label="Own or owe"
                selectedKeys={[form.side]}
                onSelectionChange={(keys) => setForm((current) => ({ ...current, side: [...keys][0] }))}
                radius="full"
              >
                <SelectItem key="own">What you own</SelectItem>
                <SelectItem key="owe">What you owe</SelectItem>
              </Select>
              <Input
                label="Amount"
                placeholder="0"
                radius="full"
                value={form.amount}
                onValueChange={(value) => setForm((current) => ({ ...current, amount: value }))}
                inputMode="decimal"
              />
            </div>
            <div className="flex justify-end">
              <Button color="primary" radius="full" isDisabled={!canSave} isLoading={saving} onPress={addAccount}>
                Save account
              </Button>
            </div>
          </CardBody>
        </Card>
      )}

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <Card shadow="md" radius="lg">
          <CardBody className="gap-1 p-4">
            <h2 className="px-2 pb-1 text-lg font-bold">You own</h2>
            {ownedRecords.length > 0 ? (
              ownedRecords.map(row)
            ) : (
              <p className="px-2 py-2 text-sm text-default-500">
                {records === null ? "Loading..." : "Nothing recorded yet. Add what you own above."}
              </p>
            )}
          </CardBody>
        </Card>
        <Card shadow="md" radius="lg">
          <CardBody className="gap-1 p-4">
            <h2 className="px-2 pb-1 text-lg font-bold">You owe</h2>
            {owedRecords.length > 0 ? (
              owedRecords.map(row)
            ) : (
              <p className="px-2 py-2 text-sm text-default-500">
                {records === null ? "Loading..." : "Nothing recorded yet. Add what you owe above."}
              </p>
            )}
            <div className="mt-1 border-t border-default-200 px-2 pt-2">
              <p className="text-sm text-default-500">
                The mortgage balance is tracked separately on the <Link className="font-semibold text-primary" to="/mortgage">Mortgage</Link> page.
              </p>
            </div>
          </CardBody>
        </Card>
      </div>
    </>
  );
}

export function TBills() {
  const canWrite = useCanWrite();
  const { records, summary, error, setError, reload } = useFeatureRecords("t-bill");
  const [countryFilter, setCountryFilter] = useState("all");
  const [form, setForm] = useState({ name: "", country: "UK", face: "", rate: "", days: "" });
  const [saving, setSaving] = useState(false);
  const face = num(form.face);
  const rate = num(form.rate);
  const days = num(form.days);
  const profit = (face * rate * days) / 36500;

  const bills = records ?? [];
  const countries = ["all", ...new Set(bills.map((bill) => bill.payload?.country).filter(Boolean))];
  const shown = bills.filter((bill) => countryFilter === "all" || bill.payload?.country === countryFilter);

  async function add() {
    if (!form.name.trim() || !face || !days || saving) return;
    setSaving(true);
    setError("");
    try {
      await post("/api/features/t-bill/", {
        payload: {
          name: form.name.trim(),
          country: form.country.trim() || "UK",
          face,
          rate,
          days,
          profit,
          maturity: new Date(Date.now() + days * 86400000).toISOString().slice(0, 10),
        },
      });
      await reload();
      setCountryFilter("all");
      setForm({ name: "", country: "UK", face: "", rate: "", days: "" });
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function remove(bill) {
    if (!window.confirm(`Remove the ${bill.payload?.name ?? "bill"} purchase?`)) return;
    setError("");
    try {
      await del(`/api/features/t-bill/${bill.id}/`);
      await reload();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <>
      <PageHead title="Treasury bills" sub="Plan each purchase, its maturity and what it returns. Logged purchases are saved for this household.">
        <Button color="primary" radius="full" isDisabled={!canWrite || !form.name.trim() || !face || !days} isLoading={saving} onPress={add}>Log a purchase</Button>
      </PageHead>

      <StatRow cols={3}>
        <Stat label="Invested" value={currency(summary?.total)} hint="Total face value logged" />
        <Stat label="Purchases" value={String(summary?.count ?? "--")} hint="Treasury bills recorded" />
        <Stat label="Next maturity" value={(() => {
          const maturities = bills.map((bill) => bill.payload?.maturity).filter(Boolean).sort();
          return maturities.length ? maturities[0] : "-";
        })()}
          hint={bills.length ? "Earliest maturity date" : "No purchases logged"} />
      </StatRow>

      <ErrorNote message={error} />

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          {countries.length > 1 && (
            <Tabs
              aria-label="Country"
              radius="full"
              className="mb-3"
              selectedKey={countryFilter}
              onSelectionChange={setCountryFilter}
            >
              {countries.map((country) => (
                <Tab key={country} title={country === "all" ? "All" : country} />
              ))}
            </Tabs>
          )}
          <Card shadow="md" radius="lg">
            <SectionTitle hint="Every purchase logged for this household.">Purchases</SectionTitle>
            <CardBody className="px-2 pb-3">
              <Table aria-label="T-Bill purchases" removeWrapper>
                <TableHeader>
                  <TableColumn>NAME</TableColumn>
                  <TableColumn>COUNTRY</TableColumn>
                  <TableColumn>MATURITY</TableColumn>
                  <TableColumn align="end">RETURN</TableColumn>
                  <TableColumn align="end">FACE VALUE</TableColumn>
                  <TableColumn align="end" />
                </TableHeader>
                <TableBody emptyContent={records === null ? "Loading purchases..." : "No purchases logged yet. Use the calculator to estimate a bill, then log it."}>
                  {shown.map((bill) => (
                    <TableRow key={`bill-${bill.id}`}>
                      <TableCell className="font-semibold">{bill.payload?.name}</TableCell>
                      <TableCell>{bill.payload?.country}</TableCell>
                      <TableCell>{bill.payload?.maturity ?? "-"}</TableCell>
                      <TableCell className="text-right tabular-nums text-success">{currency(bill.payload?.profit)}</TableCell>
                      <TableCell className="text-right tabular-nums">{currency(bill.payload?.face)}</TableCell>
                      <TableCell className="text-right">
                        {canWrite && (
                          <Button size="sm" variant="light" color="danger" radius="full" onPress={() => remove(bill)}>Remove</Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardBody>
          </Card>
        </div>

        <Card shadow="md" radius="lg">
          <SectionTitle hint="Estimate before you log. The button above saves the purchase.">Calculator</SectionTitle>
          <CardBody className="gap-3 px-5 pb-5">
            <Input label="Name" radius="full" placeholder="91-day T-bill" value={form.name} onValueChange={(value) => setForm((current) => ({ ...current, name: value }))} />
            <Input label="Country" radius="full" value={form.country} onValueChange={(value) => setForm((current) => ({ ...current, country: value }))} />
            <Input label="Face value" radius="full" value={form.face} onValueChange={(value) => setForm((current) => ({ ...current, face: value }))} inputMode="decimal" />
            <div className="grid grid-cols-2 gap-3">
              <Input label="Rate %" radius="full" value={form.rate} onValueChange={(value) => setForm((current) => ({ ...current, rate: value }))} inputMode="decimal" />
              <Input label="Days" radius="full" value={form.days} onValueChange={(value) => setForm((current) => ({ ...current, days: value }))} inputMode="numeric" />
            </div>
            <div className="rounded-2xl bg-default-100 p-4 text-sm">
              <div className="flex justify-between">
                <span className="text-default-500">Estimated profit</span>
                <strong className="tabular-nums text-success">{currency(profit)}</strong>
              </div>
              <div className="mt-2 flex justify-between">
                <span className="text-default-500">Value at maturity</span>
                <strong className="tabular-nums">{currency(face + profit)}</strong>
              </div>
            </div>
            <p className="text-xs text-default-500">Estimates only; nothing is verified against a bank.</p>
          </CardBody>
        </Card>
      </div>
    </>
  );
}

const PHASE_CHIP = {
  done: ["success", "Completed"],
  planned: ["warning", "Planned"],
  idea: ["default", "Idea"],
};

export function Investments() {
  const canWrite = useCanWrite();
  const { records, summary, error, setError, reload } = useFeatureRecords("investment");
  const [tab, setTab] = useState("roadmap");
  const [idea, setIdea] = useState("");
  const [form, setForm] = useState({ name: "", amount: "" });
  const [saving, setSaving] = useState(false);

  const investments = records ?? [];
  const inPhase = (phase) => investments.filter((item) => (item.payload?.phase ?? "planned") === phase);
  const planned = inPhase("planned");
  const completed = inPhase("done");
  const ideas = inPhase("idea");
  const plannedTotal = planned.reduce((sum, item) => sum + num(item.payload?.amount), 0);

  async function addIdea() {
    if (!idea.trim() || saving) return;
    setSaving(true);
    setError("");
    try {
      await post("/api/features/investment/", { payload: { name: idea.trim(), phase: "idea" } });
      await reload();
      setIdea("");
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function addCommitment() {
    const amount = Number(form.amount);
    if (!form.name.trim() || !Number.isFinite(amount) || amount < 0 || saving) return;
    setSaving(true);
    setError("");
    try {
      await post("/api/features/investment/", {
        payload: { name: form.name.trim(), amount, phase: "planned" },
      });
      await reload();
      setForm({ name: "", amount: "" });
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  // Phase changes and removals both go through PATCH/DELETE on the record.
  async function setPhase(item, phase) {
    setError("");
    try {
      await patch(`/api/features/investment/${item.id}/`, {
        payload: { ...item.payload, phase },
      });
      await reload();
    } catch (err) {
      setError(err.message);
    }
  }

  async function remove(item) {
    if (!window.confirm(`Remove "${item.payload?.name}"?`)) return;
    setError("");
    try {
      await del(`/api/features/investment/${item.id}/`);
      await reload();
    } catch (err) {
      setError(err.message);
    }
  }

  const card = (items2, emptyText, withActions, chipOf) =>
    items2.length === 0 ? (
      <p className="rounded-xl bg-default-50 px-4 py-8 text-center text-sm text-default-500">{emptyText}</p>
    ) : (
      items2.map((item) => (
        <div key={`investment-${item.id}`} className="flex flex-wrap items-center gap-3 rounded-xl px-2 py-2 hover:bg-default-100">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">{item.payload?.name}</p>
            <p className="text-xs text-default-500">
              {chipOf === "idea" ? "Idea in the pipeline" : currency(item.payload?.amount)}
            </p>
          </div>
          <Chip size="sm" variant="flat" color={PHASE_CHIP[item.payload?.phase ?? "planned"]?.[0] ?? "default"}>
            {chipOf === "idea" ? "Idea" : PHASE_CHIP[item.payload?.phase ?? "planned"]?.[1]}
          </Chip>
          {withActions && canWrite && (
            <div className="flex flex-wrap gap-2">
              {chipOf === "idea" ? (
                <>
                  <Button size="sm" variant="flat" radius="full" onPress={() => setPhase(item, "planned")}>Move to planned</Button>
                  <Button size="sm" variant="light" color="danger" radius="full" onPress={() => remove(item)}>Remove</Button>
                </>
              ) : (
                <>
                  <Button size="sm" variant="flat" radius="full" onPress={() => setPhase(item, item.payload?.phase === "done" ? "planned" : "done")}>
                    {item.payload?.phase === "done" ? "Mark planned" : "Mark completed"}
                  </Button>
                  <Button size="sm" variant="light" color="danger" radius="full" onPress={() => remove(item)}>Remove</Button>
                </>
              )}
            </div>
          )}
        </div>
      ))
    );

  return (
    <>
      <PageHead title="Investments" sub="Plans, ideas, and what the savings earned. Items are saved for this household.">
        <Button color="primary" radius="full" isDisabled={!canWrite || !idea.trim()} isLoading={saving} onPress={addIdea}>Add idea</Button>
      </PageHead>

      <StatRow cols={3}>
        <Stat label="Investments" value={String(summary?.count ?? "--")} hint="Ideas, planned and completed" />
        <Stat label="Planned value" value={summary ? currency(plannedTotal) : "--"} hint="Sum of planned commitments" />
        <Stat label="Completed" value={String(completed.length)} tone="good" hint="Commitments marked done" />
      </StatRow>

      <ErrorNote message={error} />

      <Tabs selectedKey={tab} onSelectionChange={setTab} aria-label="Investment views" radius="full" className="mb-4">
        <Tab key="roadmap" title="Roadmap">
          <Card shadow="md" radius="lg">
            <SectionTitle hint="Completed and planned investment commitments.">Roadmap</SectionTitle>
            <CardBody className="gap-3 px-5 pb-5">
              {canWrite && (
                <div className="grid gap-3 sm:grid-cols-[1fr_140px_auto] sm:items-end">
                  <Input
                    aria-label="New commitment"
                    radius="full"
                    placeholder="Index fund, bond, or property"
                    value={form.name}
                    onValueChange={(value) => setForm((current) => ({ ...current, name: value }))}
                  />
                  <Input
                    aria-label="Commitment amount"
                    label="Amount"
                    radius="full"
                    placeholder="0"
                    value={form.amount}
                    onValueChange={(value) => setForm((current) => ({ ...current, amount: value }))}
                    inputMode="decimal"
                  />
                  <Button color="primary" radius="full" isDisabled={!form.name.trim()} isLoading={saving} onPress={addCommitment}>Add</Button>
                </div>
              )}
              {records === null && !error && (
                <p className="rounded-xl bg-default-50 px-4 py-8 text-center text-sm text-default-500">Loading investments...</p>
              )}
              {completed.length > 0 && (
                <div>
                  <p className="px-2 pb-1 text-[11px] font-bold uppercase tracking-widest text-default-400">Completed</p>
                  {card(completed, "", false)}
                </div>
              )}
              <div>
                <p className="px-2 pb-1 text-[11px] font-bold uppercase tracking-widest text-default-400">Planned</p>
                {records !== null && card(
                  planned,
                  "No investment commitments have been recorded. Add a planned commitment above and it is saved for the household.",
                  true,
                )}
              </div>
            </CardBody>
          </Card>
        </Tab>

        <Tab key="pipeline" title="Pipeline">
          <Card shadow="md" radius="lg">
            <SectionTitle hint="Ideas you are weighing up. Add one with the button above.">Pipeline</SectionTitle>
            <CardBody className="gap-3 px-5 pb-5">
              <Input
                aria-label="New idea"
                radius="full"
                placeholder="Index fund, bond, or property"
                value={idea}
                onValueChange={setIdea}
                onKeyDown={(event) => event.key === "Enter" && addIdea()}
              />
              {records === null && !error ? (
                <p className="py-6 text-center text-sm text-default-500">Loading ideas...</p>
              ) : ideas.length === 0 ? (
                <p className="py-6 text-center text-sm text-default-500">No ideas in the pipeline yet.</p>
              ) : (
                card(ideas, "", true, "idea")
              )}
            </CardBody>
          </Card>
        </Tab>

        <Tab key="returns" title="Savings returns">
          <Card shadow="md" radius="lg">
            <SectionTitle hint="Interest earned by the savings account, month by month.">Savings returns</SectionTitle>
            <CardBody className="px-2 pb-3">
              <Table aria-label="Savings account returns" removeWrapper>
                <TableHeader>
                  <TableColumn>MONTH</TableColumn>
                  <TableColumn>ACCOUNT</TableColumn>
                  <TableColumn align="end">INTEREST</TableColumn>
                </TableHeader>
                <TableBody emptyContent="No interest recorded yet." />
              </Table>
            </CardBody>
          </Card>
        </Tab>
      </Tabs>
    </>
  );
}

export function Projects() {
  const canWrite = useCanWrite();
  const { records, summary, error, setError, reload } = useFeatureRecords("project");
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);

  const projects = records ?? [];

  async function add() {
    if (!name.trim() || saving) return;
    setSaving(true);
    setError("");
    try {
      // Four empty checkpoints, matching the four-stage layout below.
      await post("/api/features/project/", {
        payload: {
          name: name.trim(),
          total: 0,
          stages: [0, 1, 2, 3].map((i) => ({ label: `Stage ${i + 1}`, amount: 0, done: false })),
        },
      });
      await reload();
      setName("");
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  // Toggling a stage PATCHes the whole payload back; the validator checks the
  // money fields, so amounts are re-sent exactly as stored.
  async function toggleStage(project, stageIndex, value) {
    setError("");
    const stages = (project.payload?.stages ?? []).map((stage, i) =>
      i === stageIndex ? { ...stage, done: value } : stage,
    );
    try {
      await patch(`/api/features/project/${project.id}/`, {
        payload: { ...project.payload, stages },
      });
      await reload();
    } catch (err) {
      setError(err.message);
    }
  }

  async function setStageAmount(project, stageIndex, value) {
    setError("");
    const amount = Number(value);
    const stages = (project.payload?.stages ?? []).map((stage, i) =>
      i === stageIndex ? { ...stage, amount: Number.isFinite(amount) && amount > 0 ? amount : 0 } : stage,
    );
    try {
      await patch(`/api/features/project/${project.id}/`, {
        payload: { ...project.payload, total: num(project.payload?.total), stages },
      });
      await reload();
    } catch (err) {
      setError(err.message);
    }
  }

  async function remove(project) {
    if (!window.confirm(`Remove the project "${project.payload?.name}"?`)) return;
    setError("");
    try {
      await del(`/api/features/project/${project.id}/`);
      await reload();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <>
      <PageHead title="Property and projects" sub="Anything you pay for in stages: a property, a build, a big purchase, a course. Tick each payment as you make it.">
        <div className="flex w-full flex-wrap gap-2 sm:w-auto">
          <Input
            aria-label="Project name"
            radius="full"
            placeholder="Project name"
            className="min-w-48 flex-1 sm:flex-none"
            value={name}
            onValueChange={setName}
            isDisabled={!canWrite}
            onKeyDown={(event) => event.key === "Enter" && add()}
          />
          <Button color="primary" radius="full" isDisabled={!canWrite || !name.trim()} isLoading={saving} onPress={add}>New project</Button>
        </div>
      </PageHead>

      <ErrorNote message={error} />

      {projects.length === 0 ? (
        <Card shadow="md" radius="lg">
          <CardBody className="items-center gap-2 p-10 text-center">
            <h2 className="text-lg font-bold">No projects yet</h2>
            <p className="max-w-md text-sm text-default-500">
              {records === null && !error
                ? "Loading projects..."
                : "Add a project to create four staged payment checkpoints, then tick each stage as you pay it. Projects are saved for this household."}
            </p>
          </CardBody>
        </Card>
      ) : (
        <>
          {summary && (
            <StatRow cols={3}>
              <Stat label="Projects" value={String(summary.count)} hint="Staged projects recorded" />
              <Stat label="Planned" value={currency(summary.planned)} hint="Sum of every stage amount" />
              <Stat label="Paid" value={currency(summary.paid)} tone="good" hint="Stages ticked as paid" />
            </StatRow>
          )}
          <div className="grid gap-4 lg:grid-cols-2">
            {projects.map((project) => {
              const stages = project.payload?.stages ?? [];
              const complete = stages.filter((stage) => stage?.done).length;
              return (
                <Card key={`project-${project.id}`} shadow="md" radius="lg">
                  <CardHeader className="flex items-start justify-between gap-3 px-5 pt-5">
                    <div>
                      <h2 className="text-lg font-bold">{project.payload?.name}</h2>
                      <Chip size="sm" variant="flat" color="primary" className="mt-1">Project</Chip>
                    </div>
                    <Chip size="sm" variant="flat" color={complete === stages.length ? "success" : "warning"}>
                      {complete === stages.length ? "Fully paid" : `${complete}/${stages.length} paid`}
                    </Chip>
                  </CardHeader>
                  <CardBody className="gap-3 px-5 pb-5">
                    <Progress
                      aria-label={`${project.payload?.name} stages paid`}
                      value={stages.length ? (complete / stages.length) * 100 : 0}
                      color="success"
                      showValueLabel
                      label={`${complete} of ${stages.length} stages paid`}
                    />
                    {stages.map((stage, stageIndex) => (
                      <div key={`stage-${stageIndex}-${project.id}`} className="flex items-center justify-between gap-3 rounded-xl bg-default-50 px-3 py-2">
                        <Checkbox
                          isSelected={Boolean(stage?.done)}
                          size="sm"
                          isDisabled={!canWrite}
                          onValueChange={(value) => toggleStage(project, stageIndex, value)}
                        >
                          {stage?.label || `Stage ${stageIndex + 1}`}
                        </Checkbox>
                        <div className="flex items-center gap-2">
                          <Input
                            aria-label={`${stage?.label || `Stage ${stageIndex + 1}`} amount`}
                            className="w-24"
                            placeholder="0"
                            value={String(stage?.amount ?? "")}
                            isDisabled={!canWrite}
                            onValueChange={(value) => setStageAmount(project, stageIndex, value)}
                            inputMode="decimal"
                          />
                          <span className="text-xs text-default-500">{stage?.done ? "Paid" : "Amount"}</span>
                        </div>
                      </div>
                    ))}
                    <div className="flex justify-end">
                      {canWrite && (
                        <Button size="sm" variant="light" color="danger" radius="full" onPress={() => remove(project)}>Remove project</Button>
                      )}
                    </div>
                  </CardBody>
                </Card>
              );
            })}
          </div>
        </>
      )}
    </>
  );
}

export function Fees() {
  const canWrite = useCanWrite();
  const { records, summary, error, setError, reload } = useFeatureRecords("fee");
  const [person, setPerson] = useState("");
  const [amount, setAmount] = useState("");
  const [saving, setSaving] = useState(false);

  const fees = records ?? [];

  async function add() {
    const total = Number(amount);
    if (!person.trim() || !(total > 0) || saving) return;
    setSaving(true);
    setError("");
    try {
      await post("/api/features/fee/", {
        payload: { child: person.trim(), total, payments: [] },
      });
      await reload();
      setPerson("");
      setAmount("");
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function pay(fee) {
    const payments = fee.payload?.payments ?? [];
    const remaining = num(fee.payload?.total) - payments.reduce((sum, p) => sum + num(p.amount), 0);
    if (remaining <= 0) return;
    setError("");
    try {
      await patch(`/api/features/fee/${fee.id}/`, {
        payload: {
          ...fee.payload,
          payments: [...payments, { date: today(), amount: Math.min(remaining, num(fee.payload?.total)) }],
        },
      });
      await reload();
    } catch (err) {
      setError(err.message);
    }
  }

  async function remove(fee) {
    if (!window.confirm(`Remove the fee for "${fee.payload?.child ?? fee.payload?.name}"?`)) return;
    setError("");
    try {
      await del(`/api/features/fee/${fee.id}/`);
      await reload();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <>
      <PageHead title="Fees" sub="School and other fees, per person. Each fee and its payment history is saved for this household.">
        <div className="flex w-full flex-wrap gap-2 sm:w-auto">
          <Input aria-label="Person" radius="full" placeholder="Person" className="min-w-32 flex-1 sm:flex-none" value={person} onValueChange={setPerson} isDisabled={!canWrite} />
          <Input aria-label="Total fee" radius="full" placeholder="Total" className="min-w-24 flex-1 sm:flex-none" value={amount} onValueChange={setAmount} inputMode="decimal" isDisabled={!canWrite} />
          <Button color="primary" radius="full" isDisabled={!canWrite || !person.trim() || !(Number(amount) > 0)} isLoading={saving} onPress={add}>New fee</Button>
        </div>
      </PageHead>

      <ErrorNote message={error} />

      {summary && (
        <StatRow cols={3}>
          <Stat label="Fees" value={String(summary.count)} hint="People with fees recorded" />
          <Stat label="Total fees" value={currency(summary.total)} />
          <Stat label="Paid so far" value={currency(summary.paid)} tone="good" hint="Across every payment logged" />
        </StatRow>
      )}

      {fees.length === 0 ? (
        <Card shadow="md" radius="lg">
          <CardBody className="items-center gap-2 p-10 text-center">
            <h2 className="text-lg font-bold">No fees recorded yet</h2>
            <p className="max-w-md text-sm text-default-500">
              {records === null && !error
                ? "Loading fees..."
                : "Add a person and a total above to track their fee balance and payment history. Fees persist for this household between sessions."}
            </p>
          </CardBody>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {fees.map((fee) => {
            const total = num(fee.payload?.total);
            const paid = (fee.payload?.payments ?? []).reduce((sum, payment) => sum + num(payment.amount), 0);
            return (
              <Card key={`fee-${fee.id}`} shadow="md" radius="lg">
                <CardBody className="gap-3 p-5">
                  <h2 className="text-lg font-bold">{fee.payload?.child ?? fee.payload?.name}</h2>
                  <Progress aria-label={`${fee.payload?.child ?? fee.payload?.name} fees paid`} value={total ? Math.min(100, (paid / total) * 100) : 0} color={paid >= total ? "success" : "primary"} />
                  <div className="flex justify-between text-sm">
                    <span className="text-default-500">Paid</span>
                    <strong className="tabular-nums">{currency(paid)}</strong>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-default-500">Remaining</span>
                    <strong className="tabular-nums">{total - paid > 0 ? currency(total - paid) : "Nothing owed"}</strong>
                  </div>
                  <p className="text-xs text-default-500">
                    {(fee.payload?.payments ?? []).length} {(fee.payload?.payments ?? []).length === 1 ? "payment" : "payments"} logged
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="flat" color="primary" radius="full" isDisabled={!canWrite || paid >= total} onPress={() => pay(fee)}>
                      Log a payment
                    </Button>
                    {canWrite && (
                      <Button size="sm" variant="light" color="danger" radius="full" onPress={() => remove(fee)}>Remove</Button>
                    )}
                  </div>
                </CardBody>
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
