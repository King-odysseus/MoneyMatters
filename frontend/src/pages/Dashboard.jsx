import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Button, Card, CardBody, CardHeader, Chip, Progress, Tab, Table,
  TableBody, TableCell, TableColumn, TableHeader, TableRow, Tabs,
} from "@heroui/react";
import { api, get, currency, signedMoney } from "../api";
import { useAuth } from "../auth";
import { AreaLines, DonutChart, Gauge, Ring, Spark, TONE } from "../components/charts";
import { AppLink, PageHead, Stat, StatRow, ErrorNote } from "../components/ui";
import { MONTH_LONG, shortDate } from "./features/shared";
import { RemindersCard } from "./features/reminders";
import { QuickAddModal } from "./Transactions";

// Kind of transaction to a HeroUI Chip colour and label, mirroring the
// mockup's TYPE_COLOR mapping onto the real API's transaction kinds.
const KIND_CHIP = {
  INCOME: ["success", "Income"],
  EXPENSE: ["danger", "Expense"],
  REFUND: ["success", "Refund"],
  POT_EXPENSE: ["warning", "From pot"],
  POT_REFUND: ["success", "To pot"],
  POT_INTEREST: ["primary", "Interest to pot"],
};

// Greeting follows the visitor's local clock, like the mockup's "Good evening".
function greeting() {
  const hour = new Date().getHours();
  return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
}

// Short label and amount pairs that sit beside a card's headline figure.
function Figures({ rows }) {
  return (
    <dl className="text-sm">
      {rows.map(([label, value]) => (
        <div key={label} className="flex justify-between gap-4">
          <dt className="text-default-500">{label}</dt>
          <dd className="font-semibold tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export default function Dashboard() {
  const { me } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [range, setRange] = useState("12");
  const [payError, setPayError] = useState("");
  const [adding, setAdding] = useState(false);
  // A phone opens on what needs attention; the rest is one tap away.
  const [everything, setEverything] = useState(false);
  // Admin-only backup check; stays null until answered, so a failure warns nothing.
  const [backup, setBackup] = useState(null);
  const refresh = async () => setData(await get("/api/dashboard/"));
  const canWrite = me.profile.permission_role !== "VIEWER";
  const isAdmin = me.profile.permission_role === "ADMIN";

  useEffect(() => {
    get("/api/dashboard/")
      .then(setData)
      .catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    if (!isAdmin) return;
    get("/api/sync/backup-folder/")
      .then(setBackup)
      .catch(() => {});
  }, [isAdmin]);

  async function markPaid(bill) {
    setPayError("");
    try {
      await api(`/api/recurring-expenses/${bill.id}/paid/`, {
        method: "POST",
        body: { year: data.month.year, month: data.month.month },
      });
      // Paying a bill also changes the unpaid total and the reminders.
      setData(await get("/api/dashboard/"));
    } catch (err) {
      setPayError(err.message);
    }
  }

  if (error) return <ErrorNote message={error} />;
  if (!data) return <p className="text-default-500">Loading dashboard...</p>;

  const extra = everything ? "" : "max-md:hidden";
  const m = data.month;
  const hasMonth = m.savings !== null;
  const income = Number(m.joint_income || 0);
  const spent = Number(m.expenses || 0);
  const kept = Number(m.savings || 0);
  const spentShare = income > 0 ? Math.min(100, Math.round((spent / income) * 100)) : 0;
  const keepPct = income > 0 ? Math.max(0, Math.round((kept / income) * 100)) : 0;

  const series = data.savings_series;
  const months = series.slice(-Number(range));
  // Spark guards against empty or single-point series so the stat cards
  // render a calm flat line instead of breaking on division by zero.
  const sparkOf = (pick) => (series.length ? series.map(pick) : [0, 0]);


  const budgeted = data.categories.filter((c) => c.budget !== null);
  // Categories with a budget but no spending yet would be empty slices.
  const slices = data.categories.filter((c) => Number(c.total) > 0);
  const safe = Number(m.safe_to_spend ?? 0);
  const unpaid = Number(m.unpaid_bills ?? 0);
  const reminders = data.reminders ?? [];
  const standing = data.standing;
  const joint = data.joint_account;

  // Last month against the month before. The card hides entirely while every
  // figure in both months is zero, so an untracked setup is not shown a table
  // of zeros that looks like real data.
  const review = data.month_review;
  const last = review?.last;
  const before = review?.before;
  const reviewRows = last && before ? [
    { label: "Money in", value: last.income, prev: before.income, moreGood: true },
    { label: "Spending", value: last.expenses, prev: before.expenses, moreGood: false },
    { label: "Left over", value: last.savings, prev: before.savings, moreGood: true, signed: true },
    { label: "Into pots", value: last.into_pots, prev: before.into_pots, moreGood: true },
  ] : null;
  const reviewEmpty = Boolean(last && before) && reviewRows.every(
    (r) => Number(r.value) === 0 && Number(r.prev) === 0,
  );

  return (
    <>
      <PageHead
        title={`${greeting()}, ${(me.profile.display_name || "").split(" ")[0] || "there"}`}
        sub={`${data.household_name}, ${m.name} ${m.year}. How are we doing?`}
      >
        {canWrite && <Button color="primary" radius="full" onPress={() => setAdding(true)}>Add</Button>}
      </PageHead>
      <QuickAddModal isOpen={adding} onClose={() => setAdding(false)} onSaved={refresh} />

      {data.payday && (
        <Card shadow="md" radius="lg" className="mb-4">
          <CardBody className="flex-row flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3">
            <div className="flex items-baseline gap-2">
              <p className="text-sm text-default-500">Left until payday</p>
              <p className={`text-xl font-bold tabular-nums ${Number(data.payday.left) < 0 ? "text-danger" : ""}`}>
                {signedMoney(data.payday.left)}
              </p>
            </div>
            <p className={`text-sm ${Number(data.payday.left) < 0 ? "text-danger" : "text-default-500"}`}>
              {Number(data.payday.left) < 0
                ? "Bills due before payday are more than the money available."
                : `About ${currency(data.payday.per_day)} a day for ${data.payday.days} ${data.payday.days === 1 ? "day" : "days"}`}
            </p>
            <AppLink className="ml-auto text-sm text-primary" to="/payday">See how</AppLink>
          </CardBody>
        </Card>
      )}

      <RemindersCard reminders={reminders} onDone={refresh} onError={setPayError} error={payError} />

      {/* Short notices share a row when there is room. */}
      <div className="mb-4 flex flex-wrap gap-4 empty:hidden">
        {data.imported_recently === false && canWrite && (
          <Card shadow="md" radius="lg" className="flex-1 basis-96">
            <CardBody className="flex-row flex-wrap items-center justify-between gap-x-3 gap-y-1 px-5 py-2.5">
              <p className="text-sm">No bank statement imported in the last month.</p>
              <AppLink className="text-sm text-primary" to="/data">Import one now</AppLink>
            </CardBody>
          </Card>
        )}
        {backup && !backup.folder && (
          <Card shadow="md" radius="lg" className="flex-1 basis-96 bg-warning/10">
            <CardBody className="flex-row flex-wrap items-center justify-between gap-x-3 gap-y-1 px-5 py-2.5">
              <p className="text-sm">Backups are only on this computer.</p>
              <AppLink className="text-sm text-primary" to="/settings?tab=backup">Add a second folder</AppLink>
            </CardBody>
          </Card>
        )}
        {backup?.folder && !backup.connected && (
          <Card shadow="md" radius="lg" className="flex-1 basis-96 bg-warning/10">
            <CardBody className="flex-row flex-wrap items-center justify-between gap-x-3 gap-y-1 px-5 py-2.5">
              <p className="text-sm">Your second backup folder cannot be reached.</p>
              <AppLink className="text-sm text-primary" to="/settings?tab=backup">Open backup settings</AppLink>
            </CardBody>
          </Card>
        )}
      </div>

      <div className={`mb-4 grid grid-cols-1 gap-4 lg:grid-cols-2 ${extra}`}>
        <Card shadow="md" radius="lg">
          <CardBody className="gap-2 px-5 py-4">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <h2 className="text-lg font-bold">Total standing</h2>
              <AppLink className="text-sm text-primary" to="/networth">See net worth</AppLink>
            </div>
            {standing ? (
              <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
                <div>
                  <p className="text-3xl font-bold tabular-nums">{signedMoney(standing.net)}</p>
                  <p className="text-xs text-default-500">Everything you have, pots and all</p>
                </div>
                <Figures rows={[
                  ["You have", currency(standing.owned)],
                  ["You owe", signedMoney(standing.owed)],
                  ["In pots", currency(data.pot_total)],
                ]} />
              </div>
            ) : (
              <p className="text-sm text-default-500">Loading...</p>
            )}
          </CardBody>
        </Card>

        <Card shadow="md" radius="lg">
          <CardBody className="gap-2 px-5 py-4">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <h2 className="text-lg font-bold">Joint account</h2>
              {joint && <AppLink className="text-sm text-primary" to="/accounts">Manage accounts</AppLink>}
            </div>
            {joint ? (
              <>
                <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
                  <div>
                    <p className="text-3xl font-bold tabular-nums">{signedMoney(joint.free)}</p>
                    <p className="text-xs text-default-500">Free to use in {joint.name}</p>
                  </div>
                  <Figures rows={[
                    ["Balance in the account", signedMoney(joint.balance)],
                    ["Set aside in pots", currency(joint.in_pots)],
                    ["Unpaid bills, including earlier months", currency(joint.unpaid_bills)],
                  ]} />
                </div>
                <p className="text-xs text-default-500">
                  The balance only moves for entries that name this account. Use Set balance to match your bank.
                </p>
              </>
            ) : (
              <p className="text-sm text-default-500">
                Choose which account is your joint account to see it here.{" "}
                <AppLink className="text-primary" to="/accounts">Pick an account</AppLink>
              </p>
            )}
          </CardBody>
        </Card>
      </div>

      {reviewRows && !reviewEmpty && (
        <Card shadow="md" radius="lg" className={`mb-4 ${extra}`}>
          <CardBody className="gap-2 px-5 py-4">
            <div className="flex flex-wrap items-baseline gap-x-3">
              <h2 className="text-lg font-bold">Last month</h2>
              <p className="text-sm text-default-500">{MONTH_LONG[last.month - 1]} {last.year}</p>
            </div>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              {reviewRows.map((row) => {
                const diff = Number(row.value) - Number(row.prev);
                // "More" is good everywhere except spending, which is the one
                // row where more spending deserves the danger colour.
                const tone = diff === 0 ? "text-default-500" : (diff > 0) === row.moreGood ? "text-success" : "text-danger";
                return (
                  <div key={row.label} className="flex flex-col">
                    <span className="text-xs text-default-500">{row.label}</span>
                    <span className="font-semibold tabular-nums">{row.signed ? signedMoney(row.value) : currency(row.value)}</span>
                    {diff !== 0 && (
                      <span className={`text-xs ${tone}`}>
                        {currency(Math.abs(diff))} {diff > 0 ? "more" : "less"} than {MONTH_LONG[before.month - 1]}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </CardBody>
        </Card>
      )}

      {/* Hero row: month at a glance + mortgage progress. */}
      <div className="mb-4 grid gap-4 lg:grid-cols-3">
        <Card shadow="md" radius="lg" className="bg-gradient-to-br from-primary to-[#4f8df5] text-primary-foreground lg:col-span-2">
          <CardBody className="flex-row flex-wrap items-center justify-between gap-4 px-6 py-4">
            <div className="flex min-w-48 flex-col gap-1">
              <span className="text-sm text-primary-foreground/80">Safe to spend in {m.name}</span>
              <span className="text-4xl font-bold tabular-nums">{hasMonth ? currency(safe) : "--"}</span>
              <span className="max-w-xs text-xs text-primary-foreground/80">
                {hasMonth
                  ? `${currency(income)} came in. ${currency(income - safe)} is spent, set aside for bills or put into pots${
                    unpaid > 0 ? `, including ${currency(unpaid)} of bills not paid yet` : ""}.${
                    safe < 0 ? " You are spending more than has come in." : ""}`
                  : "Record your first transaction and this month's figures appear here."}
              </span>
            </div>
            <Gauge value={spentShare} color="white" track="rgba(255,255,255,0.28)" size={160}
              label={`Spent ${spentShare} percent of the money that came in`}>
              <span className="text-2xl font-bold">{hasMonth ? `${spentShare}%` : "--"}</span>
              <span className="text-xs text-primary-foreground/80">of money in is spent</span>
            </Gauge>
          </CardBody>
        </Card>

        <Card shadow="md" radius="lg" className={extra}>
          <CardBody className="items-center justify-center gap-1 px-5 py-4 text-center">
            <span className="self-start text-sm text-default-500">Mortgage repaid</span>
            {data.mortgage ? (
              <>
                <Gauge value={data.mortgage.repaid_pct} color={TONE.success} size={140}
                  label={`Mortgage ${data.mortgage.repaid_pct} percent repaid`}>
                  <span className="text-2xl font-bold">{data.mortgage.repaid_pct}%</span>
                </Gauge>
                <p className="text-sm">
                  <span className="font-bold tabular-nums">{currency(data.mortgage.current_balance)}</span>{" "}
                  <span className="text-default-500">left to pay</span>
                </p>
                <p className="text-xs text-default-500">
                  {currency(data.mortgage.monthly_payment)} a month, paid off by {data.mortgage.payoff_date.slice(0, 7)}.
                </p>
                <AppLink className="text-sm text-primary" to="/mortgage">Open mortgage</AppLink>
              </>
            ) : (
              <>
                <p className="text-sm text-default-500">No mortgage tracked yet.</p>
                <AppLink className="text-sm text-primary" to="/mortgage">Set it up</AppLink>
              </>
            )}
          </CardBody>
        </Card>
      </div>

      <div className={extra}>
      <StatRow cols={3}>
        <Stat label="Money in" value={hasMonth ? currency(income) : "--"} tone="good"
          hint={`${m.name} ${m.year}`}
          spark={<Spark values={sparkOf((s) => Number(s.income))} color={TONE.success} label="Money in over the months" />} />
        <Stat label="Spent so far" value={hasMonth ? currency(spent) : "--"}
          spark={<Spark values={sparkOf((s) => Number(s.expenses))} color={TONE.primary} label="Spending over the months" />} />
        <Stat label="Kept this month" value={hasMonth ? currency(kept) : "--"} tone={kept < 0 ? "bad" : "good"}
          hint={hasMonth ? `${keepPct}% of money in` : undefined}
          spark={<Spark values={sparkOf((s) => Number(s.savings))} color={TONE.secondary} label="Money kept over the months" />} />
      </StatRow>
      </div>

      <div className={`mb-4 grid gap-4 lg:grid-cols-3 ${extra}`}>
        <Card shadow="md" radius="lg" className="lg:col-span-2">
          <CardHeader className="flex flex-wrap items-center justify-between gap-2 px-5 pt-5">
            <div>
              <h2 className="text-lg font-bold">Money in and out</h2>
              <p className="text-xs text-default-500">Hover the chart to see each month</p>
            </div>
            <Tabs aria-label="Chart range" size="sm" radius="full" selectedKey={range}
              onSelectionChange={(k) => setRange(String(k))}>
              <Tab key="6" title="6 months" />
              <Tab key="12" title="12 months" />
            </Tabs>
          </CardHeader>
          <CardBody className="px-4 pb-4">
            {months.length > 0 ? (
              <AreaLines
                labels={months.map((s) => s.label)}
                series={[
                  { name: "Money in", color: TONE.success, fill: false, values: months.map((s) => Number(s.income)) },
                  { name: "Spent", color: TONE.primary, values: months.map((s) => Number(s.expenses)) },
                ]}
                format={currency}
              />
            ) : (
              <p className="flex min-h-32 items-center justify-center p-4 text-center text-sm text-default-500">
                No months recorded yet. The chart fills in as transactions come in.
              </p>
            )}
          </CardBody>
        </Card>

        <Card shadow="md" radius="lg">
          <CardHeader className="px-5 pt-5">
            <h2 className="text-lg font-bold">Where it went in {m.name}</h2>
          </CardHeader>
          <CardBody className="justify-center px-4 pb-4">
            {slices.length > 0 ? (
              <DonutChart
                slices={slices.map((c) => ({
                  name: c.category,
                  value: Number(c.total),
                  color: c.color || "#9aa4b2",
                }))}
                centerTop="Spent"
                centerBottom={currency(spent)}
                format={currency}
              />
            ) : (
              <p className="flex min-h-32 items-center justify-center p-4 text-center text-sm text-default-500">
                No tracked spending yet for {m.name}. Add recurring expenses to see the split.
              </p>
            )}
          </CardBody>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card shadow="md" radius="lg" className={extra}>
          <CardBody className="p-5">
            <h2 className="mb-3 text-lg font-bold">Budgets</h2>
            {budgeted.length > 0 ? (
              budgeted.map((c) => {
                const total = Number(c.total);
                const budget = Number(c.budget);
                return (
                  <Progress
                    key={c.category}
                    aria-label={`${c.category} budget`}
                    label={c.category}
                    valueLabel={`${currency(total)} of ${currency(budget)}`}
                    showValueLabel
                    value={budget > 0 ? Math.min(100, (total / budget) * 100) : 100}
                    color={total > budget ? "danger" : "primary"}
                    className="mb-3"
                  />
                );
              })
            ) : (
              <p className="text-sm text-default-500">
                <AppLink className="text-primary" to="/budgets">Set a budget</AppLink> to compare it with what you spend.
              </p>
            )}
          </CardBody>
        </Card>

        <Card shadow="md" radius="lg" className={extra}>
          <CardBody className="p-5">
            <h2 className="mb-4 text-lg font-bold">Savings goals</h2>
            {data.pots.length > 0 ? (
              <div className="grid grid-cols-3 gap-3">
                {data.pots.slice(0, 3).map((p) => {
                  const balance = Number(p.balance);
                  // A ring means progress toward the pot's own goal. Without a
                  // goal there is nothing to be a percent of, so no ring at all.
                  const goal = Number(p.goal_amount);
                  const pct = goal > 0 ? Math.min(100, Math.max(0, Math.round((Math.abs(balance) / goal) * 100))) : null;
                  return (
                    <div key={p.id} className="flex flex-col items-center gap-2 text-center">
                      {pct === null ? (
                        <span className="h-3 w-3 rounded-full" style={{ background: p.color }} aria-hidden="true" />
                      ) : (
                        <Ring value={pct} color={p.color || TONE.success} size={72}
                          label={`${p.name}: ${currency(balance)} of a ${currency(goal)} goal`}>
                          {pct}%
                        </Ring>
                      )}
                      <span className="text-sm font-semibold">{p.name}</span>
                      <span className="text-xs text-default-500">{currency(balance)}</span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-sm text-default-500">No pots yet. <AppLink className="text-primary" to="/pots">Add one</AppLink>.</p>
            )}
          </CardBody>
        </Card>

        <Card shadow="md" radius="lg">
          <CardHeader className="flex justify-between px-5 pt-5">
            <div>
              <h2 className="text-lg font-bold">Coming up</h2>
              <p className="text-xs text-default-500">Bills for {m.name} that are not marked paid yet</p>
            </div>
            <Button as={Link} to="/bills" size="sm" variant="flat" color="primary" radius="full">Manage</Button>
          </CardHeader>
          <CardBody className="gap-1 px-3 pb-4">
            <ErrorNote message={payError} />
            {data.coming_up.length > 0 ? (
              data.coming_up.map((e) => (
                <div key={e.id} className="flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-default-100">
                  <div className="flex-1">
                    <p className="text-sm font-semibold">{e.name}</p>
                    <p className="text-xs text-default-500">
                      {e.category}{e.due_date ? `, due ${shortDate(e.due_date)}` : ""}
                    </p>
                  </div>
                  <span className="font-bold tabular-nums">{currency(e.amount, e.currency)}</span>
                  {canWrite && (
                    <Button size="sm" color="success" variant="flat" radius="full" onPress={() => markPaid(e)}>
                      Mark paid
                    </Button>
                  )}
                </div>
              ))
            ) : (
              <p className="px-2 text-sm text-default-500">Nothing left to pay this month.</p>
            )}
          </CardBody>
        </Card>
      </div>

      <Card shadow="md" radius="lg" className={`mt-4 ${extra}`}>
        <CardHeader className="flex justify-between px-5 pt-5">
          <h2 className="text-lg font-bold">Latest transactions</h2>
          <Button as={Link} to="/transactions" size="sm" variant="flat" color="primary" radius="full">View all</Button>
        </CardHeader>
        <CardBody className="px-3 pb-4">
          <Table aria-label="Latest transactions">
            <TableHeader>
              <TableColumn>Date</TableColumn>
              <TableColumn>Category</TableColumn>
              <TableColumn>Type</TableColumn>
              <TableColumn>Notes</TableColumn>
              <TableColumn align="end">Signed</TableColumn>
            </TableHeader>
            <TableBody emptyContent="No transactions yet. They appear here the moment they are saved.">
              {data.latest_transactions.map((t) => {
                const [color, label] = KIND_CHIP[t.kind] || ["default", t.kind];
                const signed = Number(t.signed_amount);
                return (
                  <TableRow key={t.id}>
                    <TableCell>
                      {t.date.slice(8, 10)} {new Date(t.date).toLocaleString("en-GB", { month: "short" })}
                    </TableCell>
                    <TableCell>{t.category}</TableCell>
                    <TableCell><Chip size="sm" variant="flat" color={color}>{label}</Chip></TableCell>
                    <TableCell>{t.notes || (t.pot_name ? `${t.pot_name} pot` : "")}</TableCell>
                    <TableCell className={`text-right font-bold tabular-nums ${signed >= 0 ? "text-success" : ""}`}>
                      {signed >= 0 ? "+" : "-"}{currency(Math.abs(signed))}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardBody>
      </Card>
      <Button variant="flat" radius="full" className="mt-4 w-full md:hidden" aria-expanded={everything}
        onPress={() => setEverything((v) => !v)}>
        {everything ? "Show less" : "Show the whole picture"}
      </Button>
    </>
  );
}
