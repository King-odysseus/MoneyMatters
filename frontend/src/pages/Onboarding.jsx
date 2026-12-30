import { useEffect, useState } from "react";
import { Button, Card, CardBody, Chip, Input, Link, Progress, Select, SelectItem } from "@heroui/react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { getAllPages, get, patch, post, put, toIsoDate } from "../api";
import { useAuth } from "../auth";
import { IconChevronRight, IconLogo } from "../components/icons";
import { ErrorNote } from "../components/ui";
import { PasswordConfirmModal } from "./Settings";

// Household setup: a step list on the left and the wizard on the right. The
// household is created at the "Check and create" step, because everything after
// it belongs to a household. Those later steps are all optional.
const STEPS = [
  ["start", "Start", "What setup covers"],
  ["household", "Your household", "Who is using the app"],
  ["pots", "Pots and goals", "What you are saving for"],
  ["review", "Check and create", "Create your household"],
  ["accounts", "Accounts", "Opening balances (optional)"],
  ["income", "Regular income", "Money you expect (optional)"],
  ["bills", "Recurring bills", "What goes out (optional)"],
  ["mortgage", "Mortgage", "Your home loan (optional)"],
  ["done", "All set", "Start using the app"],
];
const CREATE_INDEX = STEPS.findIndex(([key]) => key === "review");

// First day of this month: income and bills then count from the current month.
function monthStart() {
  const now = new Date();
  return toIsoDate(new Date(now.getFullYear(), now.getMonth(), 1));
}

const validAmount = (v) => Number.isFinite(Number(v)) && Number(v) > 0;
const validDay = (v) => v === "" || (Number.isInteger(Number(v)) && Number(v) >= 1 && Number(v) <= 31);

// Each optional list step: its fields, what makes a row complete and how one row is saved.
const LIST_STEPS = {
  accounts: {
    intro: "What is in your bank and savings accounts today, and what you owe on cards or loans (the mortgage has its own step).",
    addLabel: "Add another account",
    empty: { name: "", side: "own", amount: "" },
    fields: [
      { key: "name", label: "Account name" },
      { key: "side", label: "Type", options: [["own", "Money I have"], ["owe", "Money I owe"]] },
      { key: "amount", label: "Balance today", money: true },
    ],
    valid: (r) => r.name.trim() && r.amount !== "" && Number(r.amount) >= 0,
    save: (r) => post("/api/features/account/", {
      payload: { name: r.name.trim(), side: r.side, amount: Number(r.amount), note: "" },
    }),
  },
  income: {
    intro: "Wages, pensions, benefits or anything else that arrives every month. It only counts once you mark it received.",
    addLabel: "Add another income",
    empty: { name: "", amount: "", due_day: "" },
    fields: [
      { key: "name", label: "What is it" },
      { key: "amount", label: "Amount each month", money: true },
      { key: "due_day", label: "Day of month (optional)", numeric: true },
    ],
    valid: (r) => r.name.trim() && validAmount(r.amount) && validDay(r.due_day),
    save: (r, currency) => post("/api/recurring-income/", {
      name: r.name.trim(), amount: r.amount.trim(), currency, owner: "JOINT", category: "Salary",
      due_day: r.due_day === "" ? null : Number(r.due_day), start_date: monthStart(), end_date: null,
    }),
  },
  bills: {
    intro: "Rent, utilities, subscriptions and other payments that repeat.",
    addLabel: "Add another bill",
    empty: { name: "", amount: "", frequency: "monthly", next: "" },
    fields: [
      { key: "name", label: "Bill name" },
      { key: "amount", label: "Amount each time", money: true },
      {
        key: "frequency", label: "How often",
        options: [["weekly", "Weekly"], ["monthly", "Monthly"], ["quarterly", "Every 3 months"], ["yearly", "Yearly"]],
      },
      { key: "next", label: "Next payment date (optional)", type: "date" },
    ],
    valid: (r) => r.name.trim() && validAmount(r.amount),
    // The next payment date also fixes the weekday or month the bill repeats on.
    save: (r, currency) => post("/api/recurring-expenses/", {
      name: r.name.trim(), amount: r.amount.trim(), currency, owner: "JOINT", category: "Bills",
      frequency: r.frequency, start_date: r.next || monthStart(),
      due_day: r.next ? Number(r.next.slice(8, 10)) : null,
    }),
  },
};

const EMPTY_MORTGAGE = {
  loan_amount: "", start_date: "", term_years: "25", initial_rate: "", fixed_years: "5", post_fixed_rate: "",
};
const MORTGAGE_FIELDS = [
  ["loan_amount", "Loan amount"],
  ["start_date", "Start date", "date"],
  ["term_years", "Length in years"],
  ["initial_rate", "Starting interest rate (%)"],
  ["fixed_years", "Years at that rate"],
  ["post_fixed_rate", "Rate after that (%)"],
];
const mortgageValid = (m) => validAmount(m.loan_amount) && m.start_date && validAmount(m.term_years)
  && [m.initial_rate, m.fixed_years, m.post_fixed_rate].every((v) => v !== "" && Number(v) >= 0);

const blank = (key) => ({ ...LIST_STEPS[key].empty });

function Stepper({ index }) {
  return (
    <ol className="flex flex-col gap-1">
      {STEPS.map(([key, title, hint], i) => {
        const done = i < index;
        const active = i === index;
        return (
          <li key={key} className={`flex items-center gap-3 rounded-2xl px-3 py-2 ${active ? "mm-glass-soft" : ""}`}>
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

function RowsForm({ step, rows, onChange, currency }) {
  const config = LIST_STEPS[step];
  const set = (i, key, value) => onChange(rows.map((r, j) => (j === i ? { ...r, [key]: value } : r)));
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-default-500">{config.intro}</p>
      {rows.map((row, i) => (
        <div key={i} className="mm-glass-soft grid gap-3 rounded-2xl p-3 sm:grid-cols-2">
          {config.fields.map((f) => (f.options ? (
            <Select key={f.key} label={f.label} disallowEmptySelection selectedKeys={[row[f.key]]}
              onSelectionChange={(keys) => set(i, f.key, [...keys][0])}>
              {f.options.map(([v, label]) => <SelectItem key={v}>{label}</SelectItem>)}
            </Select>
          ) : (
            <Input key={f.key} label={f.label} type={f.type || "text"}
              inputMode={f.money ? "decimal" : f.numeric ? "numeric" : undefined}
              startContent={f.money ? <span className="text-sm text-default-500">{currency}</span> : undefined}
              value={row[f.key]} onValueChange={(v) => set(i, f.key, v)} />
          )))}
          {rows.length > 1 && (
            <Button size="sm" variant="light" color="danger" radius="full" className="justify-self-start"
              onPress={() => onChange(rows.filter((_, j) => j !== i))}>
              Remove
            </Button>
          )}
        </div>
      ))}
      <Button size="sm" variant="bordered" radius="full" className="self-start" onPress={() => onChange([...rows, blank(step)])}>
        {config.addLabel}
      </Button>
    </div>
  );
}

export default function Onboarding() {
  const { me, setMe, refresh } = useAuth();
  const navigate = useNavigate();
  // Set when Settings has just cleared the household. `backup` names the
  // safety copy the reset saved, when the answer included one.
  const { notice, backup } = useLocation().state || {};
  const [undoOpen, setUndoOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const [form, setForm] = useState({
    full_name: me?.profile?.full_name || "",
    household_name: me?.household?.name || "",
  });
  const [pots, setPots] = useState(["", "", ""]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // Held back from the auth state until the end: publishing it would mark the
  // user as onboarded and redirect away from the optional steps.
  const [created, setCreated] = useState(null);
  const [rows, setRows] = useState(() => ({
    accounts: [blank("accounts")], income: [blank("income")], bills: [blank("bills")],
  }));
  const [mortgage, setMortgage] = useState(EMPTY_MORTGAGE);
  // "Again" mode only: pot names that already exist (shown read-only) and
  // whether the household already has a mortgage.
  const [existingPots, setExistingPots] = useState([]);
  const [mortgageExists, setMortgageExists] = useState(false);

  // "Again" mode pulls the pot names that already exist and checks whether
  // the household already has a mortgage. This effect sits above the guards
  // below because this route renders before /api/me/ resolves, and skipping
  // a hook on any render would break the rules of hooks.
  const again = Boolean(me && me.onboarded && me.profile?.permission_role === "ADMIN");
  useEffect(() => {
    if (!again) return;
    let alive = true;
    getAllPages("/api/pots/")
      .then((rows) => alive && setExistingPots(rows.map((r) => r.name)))
      .catch(() => alive && setExistingPots([]));
    get("/api/mortgage/")
      .then(() => alive && setMortgageExists(true))
      .catch(() => alive && setMortgageExists(false));
    return () => { alive = false; };
  }, [again]);

  // The route mounts before /api/me/ resolves, so the form's initial state
  // above was baked with me = null. Once me arrives, fill the blanks in again
  // mode; editing clears nothing because these only run for empty fields.
  useEffect(() => {
    if (!again) return;
    setForm((f) => ({
      full_name: f.full_name || me?.profile?.full_name || "",
      household_name: f.household_name || me?.household?.name || "",
    }));
  }, [again, me]);

  // An onboarded admin may run the wizard again to add pots, accounts, income,
  // bills or a mortgage; every other onboarded user goes home. The wizard body
  // stays hidden while me is still loading, so the initialise-if-needed state
  // above never bakes the pre-fetch values in.
  if (me && me.onboarded && !again) return <Navigate to="/" replace />;
  if (me === false) return <Navigate to="/signin" replace />;
  if (!me) return null;

  const [key, title] = STEPS[index];
  const last = index === STEPS.length - 1;
  const optional = index > CREATE_INDEX && !last;
  const currency = created?.household?.base_currency || me?.household?.base_currency || "GBP";
  const pct = ((index + 1) / STEPS.length) * 100;

  const householdValid = form.full_name.trim() !== "" && form.household_name.trim() !== "";
  const potNames = pots.map((p) => p.trim()).filter(Boolean);

  const next = () => {
    setError("");
    setIndex((i) => i + 1);
  };

  async function createHousehold() {
    if (!householdValid) return;
    setBusy(true);
    setError("");
    try {
      setCreated(await post("/api/onboard/", {
        full_name: form.full_name.trim(),
        household_name: form.household_name.trim(),
        pots: potNames,
      }));
      next();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function finish(to = "/") {
    if (again) {
      // The wizard ran against an existing household, so re-read /api/me/
      // rather than trusting any stale copy.
      refresh().then(() => navigate(to, { replace: true }));
      return;
    }
    setMe(created);
    navigate(to, { replace: true });
  }

  // "Again" mode review step: update the household name and your own name,
  // then create only the pots that are new. Never calls /api/onboard/.
  async function saveAgain() {
    if (!householdValid) return;
    setBusy(true);
    setError("");
    const taken = new Set(existingPots.map((n) => n.trim().toLowerCase()));
    try {
      await patch("/api/household/", { name: form.household_name.trim() });
      await patch("/api/me/profile/", { full_name: form.full_name.trim() });
      for (const name of potNames) {
        if (taken.has(name.toLowerCase())) continue;
        taken.add(name.toLowerCase());
        await post("/api/pots/", { name });
      }
      next();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function saveStep() {
    setError("");
    if (key === "mortgage") {
      // An existing mortgage is changed on its own page, so this step only moves on.
      if (again && mortgageExists) {
        next();
        return;
      }
      if (!mortgageValid(mortgage)) {
        setError("Fill in every mortgage box, or press Skip.");
        return;
      }
      setBusy(true);
      try {
        await put("/api/mortgage/", { ...mortgage, extra_monthly: 0, deposit: 0, currency });
        next();
      } catch (err) {
        setError(err.message);
      } finally {
        setBusy(false);
      }
      return;
    }

    // Rows left completely untouched are ignored; a half-filled one is
    // reported rather than silently dropped.
    const config = LIST_STEPS[key];
    const filled = rows[key].filter((r) => r.name.trim() || r.amount !== "");
    if (filled.length === 0 || !filled.every(config.valid)) {
      setError("Give each entry a name and an amount (and any day from 1 to 31), or press Skip.");
      return;
    }
    setBusy(true);
    let pending = filled;
    try {
      for (const row of filled) {
        await config.save(row, currency);
        // Drop saved rows as we go, so trying again after a failure adds no duplicates.
        pending = pending.slice(1);
        const remaining = pending.length ? pending : [blank(key)];
        setRows((all) => ({ ...all, [key]: remaining }));
      }
      next();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const rowsForm = (step) => (
    <RowsForm step={step} rows={rows[step]} currency={currency}
      onChange={(value) => setRows((all) => ({ ...all, [step]: value }))} />
  );

  const summaryRow = (label, value) => (
    <div className="mm-glass-soft flex items-center justify-between gap-4 rounded-2xl px-4 py-3">
      <span className="text-sm text-default-500">{label}</span>
      <span className="text-right text-sm font-semibold">{value}</span>
    </div>
  );

  const body = {
    start: (
      <div className="flex flex-col gap-4">
        <p className="text-sm text-default-500">
          Setting up takes a few minutes. You can also add your accounts, income,
          bills and mortgage, or skip those and do them later. If you have a bank
          statement, you can bring it in afterwards under Import and export.
        </p>
        <div className="mm-glass-soft flex flex-col items-center gap-3 rounded-3xl border-2 border-dashed border-default-300 px-6 py-12 text-center">
          <span className="text-base font-semibold">Set up your household</span>
          <span className="text-sm text-default-500">
            Your name, a household name and the savings pots you are filling.
          </span>
        </div>
      </div>
    ),
    household: (
      <div className="flex flex-col gap-4">
        <p className="text-sm text-default-500">
          The household is the shared space: every transaction, pot and budget
          belongs to it. You will be its admin and can invite others later.
        </p>
        <Input
          label="Your name"
          value={form.full_name}
          onValueChange={(full_name) => setForm({ ...form, full_name })}
          autoComplete="name"
          autoFocus
        />
        <Input
          label="Household name"
          placeholder="The Jordan Household"
          value={form.household_name}
          onValueChange={(household_name) => setForm({ ...form, household_name })}
        />
      </div>
    ),
    pots: (
      <div className="flex flex-col gap-4">
        <p className="text-sm text-default-500">
          Pots are slices of your savings, so money is never counted twice. Name
          a few now; you can set goal amounts and dates later on the Pots and
          goals page.
        </p>
        {again && existingPots.length > 0 && (
          <div className="flex flex-col gap-2">
            <p className="text-sm text-default-500">Already set up</p>
            <div className="flex flex-wrap gap-2">
              {existingPots.map((name, i) => (
                <Chip key={`${name}-${i}`} size="sm" variant="flat">{name}</Chip>
              ))}
            </div>
          </div>
        )}
        <div className="flex flex-col gap-2">
          {pots.map((pot, i) => (
            <div className="flex items-center gap-2" key={i}>
              <Input
                value={pot}
                placeholder={i === 0 ? "Rainy Day" : `Pot ${i + 1} (optional)`}
                aria-label={`Pot ${i + 1} name`}
                onValueChange={(value) => setPots(pots.map((p, j) => (j === i ? value : p)))}
                variant="bordered"
              />
              {pots.length > 1 && (
                <Button size="sm" color="danger" variant="flat" radius="full" type="button"
                  onPress={() => setPots(pots.filter((_, j) => j !== i))}>
                  Remove
                </Button>
              )}
            </div>
          ))}
          {pots.length < 6 && (
            <Button size="sm" variant="bordered" radius="full" type="button" className="self-start"
              onPress={() => setPots([...pots, ""])}>
              Add another pot
            </Button>
          )}
        </div>
      </div>
    ),
    review: (
      <div className="flex flex-col gap-3">
        {summaryRow("Household", form.household_name.trim() || "My household")}
        {summaryRow("Person", form.full_name.trim() || "You")}
        {summaryRow("Pots", potNames.length === 0 ? "None yet" : potNames.join(", "))}
        {again ? (
          <p className="text-sm text-default-500">
            Saving keeps everything you already have: it updates your name and
            the household name, and adds any pots above that are new.
          </p>
        ) : (
          <p className="text-sm text-default-500">
            Your household is created when you press Create household. Everything
            can be changed later in Settings.
          </p>
        )}
      </div>
    ),
    accounts: rowsForm("accounts"),
    income: rowsForm("income"),
    bills: rowsForm("bills"),
    mortgage: (
      <div className="flex flex-col gap-4">
        {again && mortgageExists ? (
          // The Mortgage page owns edits, so this step only offers a way past.
          <p className="text-sm text-default-500">A mortgage is already set up. Change it on the Mortgage page.</p>
        ) : (
          <>
            <p className="text-sm text-default-500">Only if you have one. Your latest mortgage statement has these figures.</p>
            <div className="grid gap-3 sm:grid-cols-2">
              {MORTGAGE_FIELDS.map(([name, label, type]) => (
                <Input key={name} label={label} type={type || "text"} inputMode={type ? undefined : "decimal"}
                  value={mortgage[name]} onValueChange={(v) => setMortgage((m) => ({ ...m, [name]: v }))} />
              ))}
            </div>
          </>
        )}
      </div>
    ),
    done: (
      <p className="text-sm text-default-500">
        {again
          ? `Your setup is updated. ${form.household_name.trim()} is ready. You can add or change anything from the menu at any time.`
          : `${form.household_name.trim()} is ready. You can add or change anything from the menu at any time.`}
      </p>
    ),
  }[key];

  return (
    <div className="mx-auto grid min-h-screen max-w-5xl items-center gap-5 p-4 md:grid-cols-[17rem_1fr] md:p-6">
      {/* Phones drop the step list; the step chip and progress bar say where you are. */}
      <Card shadow="md" radius="lg" className="mm-glass hidden md:flex">
        <CardBody className="gap-5 p-5">
          <div className="flex items-center gap-3 px-1">
            <IconLogo className="h-9 w-9" />
            <span className="text-lg font-bold">Money<span className="text-primary">Matters</span></span>
          </div>
          <Stepper index={index} />
        </CardBody>
      </Card>

      <Card shadow="lg" radius="lg" className="mm-glass">
        <CardBody className="gap-5 p-5 md:p-7">
          <div>
            <Chip size="sm" variant="flat" color="primary">
              Step {index + 1} of {STEPS.length}
            </Chip>
            <h1 className="mt-2 text-2xl font-bold tracking-tight">
              {again ? (last ? "You are ready to go" : "Set up your household again") : last ? "You are ready to go" : title}
            </h1>
          </div>
          <Progress aria-label="Setup progress" size="sm" value={pct} color="primary" />
          <ErrorNote message={error} />
          {notice && index === 0 && <p className="text-sm text-success" role="status">{notice}</p>}
          {backup && index === 0 && (
            <Button size="sm" variant="flat" color="danger" radius="full" className="self-start"
              onPress={() => setUndoOpen(true)}>
              Undo the reset
            </Button>
          )}
          <div className="min-h-[16rem]">{body}</div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* No way back past creation: the household already exists. In
                "again" mode there is no creation, so Back is free to run. */}
            {again || index <= CREATE_INDEX ? (
              <Button radius="full" variant="flat" isDisabled={index === 0 || busy}
                onPress={() => setIndex(index - 1)}>
                Back
              </Button>
            ) : <span />}
            {again && (
              <Link size="sm" href="/" className="self-center text-default-500">Leave setup</Link>
            )}
            <div className="flex gap-2">
              {last && (
                <Button radius="full" variant="flat" color="primary" onPress={() => finish("/setup")}>
                  Show me around
                </Button>
              )}
              {optional && (
                <Button radius="full" variant="light" isDisabled={busy} onPress={next}>Skip</Button>
              )}
              <Button radius="full" color="primary" isLoading={busy}
                isDisabled={(key === "household" || key === "review") && !householdValid}
                onPress={last ? () => finish() : key === "review" ? (again ? saveAgain : createHousehold) : optional ? saveStep : next}
                endContent={<IconChevronRight className="h-4 w-4" />}>
                {last ? "Go to Home"
                  : key === "review" ? (again ? "Save and continue" : "Create household")
                  : optional ? "Save and continue" : "Continue"}
              </Button>
            </div>
          </div>
        </CardBody>
      </Card>

      {backup && (
        <PasswordConfirmModal isOpen={undoOpen} onClose={() => setUndoOpen(false)}
          title="Undo the reset"
          text="Everything is put back as it was just before the reset."
          confirmLabel="Undo reset"
          onConfirm={async (password) => {
            await post("/api/sync/restore-saved/", { name: backup, current_password: password });
            window.location.assign("/");
          }} />
      )}
    </div>
  );
}
