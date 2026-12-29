// A once-a-month pass: confirm the account balances match the bank, work
// through anything dated in the month that is not marked done yet, then tick
// the month off. The tick joins the same per-year checklist record used by
// the Setup and Year close-out pages, keeping every string already in it.
import { useState } from "react";
import { Link } from "react-router-dom";
import { Button, Card, CardBody, Checkbox, Chip, Input } from "@heroui/react";
import { currency, get } from "../api";
import { useAuth } from "../auth";
import { PageHead } from "../components/ui";
import {
  ErrorNote, FormModal, MONTH_LONG, SectionTitle, ViewerNote, fiscalYearOf, monthKey, shortDate,
  useCanWrite, useFeatureRecords, useLoad,
} from "./features/shared";
import { balanceForm } from "./features/Accounts";
import { EventAction } from "./features/eventActions";

// Types that can show up as dated items to check off. T-bills are not
// included: a maturing bill is managed on its own page, not a monthly item.
const TYPES = ["bill", "income", "mortgage", "fee", "project"];

// Early in the month the bank statements for last month may not have arrived,
// so the check-up defaults to the previous month until the 8th.
function defaultMonth() {
  const now = new Date();
  if (now.getDate() > 7) return monthKey(now.getFullYear(), now.getMonth() + 1);
  const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  return monthKey(prev.getFullYear(), prev.getMonth() + 1);
}

function statusChip(event) {
  if (event.status === "overdue") {
    return event.type === "income"
      ? <Chip size="sm" variant="flat" color="danger">Not arrived</Chip>
      : <Chip size="sm" variant="flat" color="danger">Overdue</Chip>;
  }
  if (event.status === "due") return <Chip size="sm" variant="flat" color="warning">Due</Chip>;
  return <Chip size="sm" variant="flat" color="primary">Expected</Chip>;
}

export default function CheckUp() {
  const canWrite = useCanWrite();
  const { me } = useAuth();
  const start = me.household?.fiscal_year_start_month || 1;
  const [month, setMonth] = useState(defaultMonth);
  const [form, setForm] = useState(null);
  const [actionError, setActionError] = useState("");

  const accounts = useFeatureRecords("account");
  const saved = useFeatureRecords("checklist");
  const balances = useLoad(() => get("/api/account-balances/"));

  const [year, monthNum] = month.split("-").map(Number);
  const monthDate = new Date(year, monthNum - 1, 1);
  const days = new Date(year, monthNum, 0).getDate();
  const events = useLoad(
    () => get("/api/calendar/", { from: `${month}-01`, days }),
    month,
  );
  const monthLabel = `${MONTH_LONG[monthNum - 1]} ${year}`;

  const balanceOf = (record) => balances.data?.find((b) => b.id === record.id)?.balance ?? record.payload?.amount;

  // The tick belongs to the financial year that contains the month checked.
  const fiscal = fiscalYearOf(start, monthDate);
  const checklist = saved.records?.find((r) => r.payload?.year === fiscal);
  const checks = new Set(checklist?.payload?.done ?? []);
  const tickKey = `month:${month}`;

  async function tickMonth(value) {
    const done = new Set(checks);
    if (value) done.add(tickKey);
    else done.delete(tickKey);
    try {
      await saved.save(checklist, { year: fiscal, done: [...done] });
    } catch (e) {
      setActionError(e.message);
    }
  }

  const rows = (events.data?.events ?? []).filter(
    (e) => e.status !== "paid" && TYPES.includes(e.type),
  );
  const list = accounts.records ?? [];

  return (
    <>
      <PageHead title="Monthly check-up" sub={`One pass a month: balances against the bank, then everything dated in ${monthLabel}.`}>
        <Input type="month" size="sm" aria-label="Month to check" className="w-44" value={month}
          onValueChange={(v) => /^\d{4}-\d{2}$/.test(v) && setMonth(v)} />
      </PageHead>
      <ViewerNote canWrite={canWrite} />
      <ErrorNote message={accounts.error || balances.error || events.error || actionError} />

      <Card shadow="md" radius="lg">
        <SectionTitle hint="Balances are as of today, from what you last entered here.">Compare with your bank</SectionTitle>
        <CardBody className="gap-1 px-5 pb-5">
          {list.length === 0 && (
            <p className="py-2 text-sm text-default-500">
              {accounts.records === null ? "Loading..." : (
                <>No accounts yet. Add them on the <Link className="font-semibold text-primary" to="/accounts">Accounts</Link> page first.</>
              )}
            </p>
          )}
          {list.map((record) => (
            <div key={record.id} className="flex flex-wrap items-center gap-3 rounded-xl px-2 py-2">
              <div className="min-w-32 flex-1">
                <p className="text-sm font-semibold">{record.payload?.name}</p>
                <p className="text-xs text-default-500">{record.payload?.side === "owe" ? "You owe" : "You have"}</p>
              </div>
              <span className="font-bold tabular-nums">
                {balances.data ? currency(balanceOf(record)) : "--"}
              </span>
              {canWrite && (
                <Button size="sm" variant="flat" radius="full" isDisabled={!balances.data}
                  onPress={() => setForm(balanceForm({
                    record, current: balanceOf(record), save: accounts.save, refresh: balances.reload,
                  }))}>
                  Set balance
                </Button>
              )}
            </div>
          ))}
        </CardBody>
      </Card>

      <Card shadow="md" radius="lg" className="mt-4">
        <SectionTitle hint="Bills, income, mortgage payments, fees and project stages dated in this month.">Not yet marked done</SectionTitle>
        <CardBody className="gap-2 px-5 pb-5">
          {!events.data && !events.error && <p className="text-sm text-default-500">Loading...</p>}
          {events.data && rows.length === 0 && (
            <p className="text-sm text-default-500">Everything dated in this month is marked done.</p>
          )}
          {rows.map((event, i) => (
            <div key={`${event.type}-${event.date}-${event.title}-${i}`} className="flex flex-wrap items-center gap-3 rounded-xl bg-default-50 px-3 py-2.5">
              <div className="min-w-0 flex-1">
                {event.link?.startsWith("/")
                  ? <Link to={event.link} className="block truncate text-sm font-semibold text-foreground no-underline">{event.title}</Link>
                  : <p className="truncate text-sm font-semibold">{event.title}</p>}
                <p className="text-xs text-default-500">{shortDate(event.date)}</p>
              </div>
              {statusChip(event)}
              <span className={`w-28 text-right font-bold tabular-nums ${event.type === "income" ? "text-success" : ""}`}>
                {event.amount === null || event.amount === undefined ? "" : currency(event.amount, event.currency)}
              </span>
              <EventAction event={event} onDone={events.reload} onError={setActionError} />
            </div>
          ))}
        </CardBody>
      </Card>

      <Card shadow="md" radius="lg" className="mt-4">
        <CardBody className="px-5 py-4">
          <Checkbox isSelected={checks.has(tickKey)} isDisabled={!canWrite || !saved.records}
            onValueChange={tickMonth}>
            <span className="text-sm font-medium">I have checked {monthLabel}</span>
          </Checkbox>
        </CardBody>
      </Card>

      <FormModal form={form} onClose={() => setForm(null)} />
    </>
  );
}