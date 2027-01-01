import { useState } from "react";
import {
  Button, Card, CardBody, Chip, Switch, Table, TableBody, TableCell, TableColumn, TableHeader, TableRow,
} from "@heroui/react";
import { currency, del, get, patch, post } from "../api";
import { useAuth } from "../auth";
import { PageHead, Stat, StatRow } from "../components/ui";
import {
  ErrorNote, FormModal, MONTH_LONG, MONTH_SHORT, RowActions, ViewerNote, accountFields, accountValue, fetchAll,
  fiscalMonths, fiscalYearOf, monthKey, num, shortDate, todayIso, useAccounts, useCanWrite, useLoad, withCurrent,
  yearLabel,
} from "./features/shared";
import { ManageCategories, useCategories } from "./features/categories";
import { confirmDialog } from "../components/confirm";

const FREQUENCIES = { weekly: "Weekly", monthly: "Monthly", quarterly: "Every 3 months", yearly: "Yearly" };
// Older rows stored codes instead of member names.
const LEGACY_OWNER_LABELS = { JOINT: "Joint", A: "Member A", B: "Member B" };
const ownerLabel = (v) => LEGACY_OWNER_LABELS[v] || v;

// How many times the bill falls due in a month. Zero means it does not apply,
// which mirrors the server's start, end and frequency rules.
function occurrences(bill, year, month) {
  const key = monthKey(year, month);
  const start = bill.start_date;
  const end = bill.end_date;
  if (start && key < start.slice(0, 7)) return 0;
  if (end && key > end.slice(0, 7)) return 0;
  if (!start) return 1;
  const [startYear, startMonth, startDay] = start.split("-").map(Number);
  if (bill.frequency === "quarterly") return ((year - startYear) * 12 + month - startMonth) % 3 === 0 ? 1 : 0;
  if (bill.frequency === "yearly") return month === startMonth ? 1 : 0;
  if (bill.frequency !== "weekly") return 1;
  const weekday = new Date(startYear, startMonth - 1, startDay).getDay();
  let count = 0;
  for (let day = 1; day <= new Date(year, month, 0).getDate(); day++) {
    const iso = `${key}-${String(day).padStart(2, "0")}`;
    if (new Date(year, month - 1, day).getDay() === weekday && iso >= start && (!end || iso <= end)) count++;
  }
  return count;
}

// amount_history[M] is the usual amount up to and including month M, so the
// earliest entry at or after the month wins.
function usualAmount(bill, key) {
  const change = Object.keys(bill.amount_history ?? {}).sort().find((k) => k >= key);
  return num(change ? bill.amount_history[change] : bill.amount);
}

function monthInfo(bill, { year, month }) {
  const key = monthKey(year, month);
  const times = occurrences(bill, year, month);
  const override = bill.month_amounts?.[key];
  const applies = times > 0;
  return {
    key,
    applies,
    included: applies && !bill.skipped_months.includes(key),
    paid: applies && bill.paid_months.includes(key),
    changed: override !== undefined,
    amount: applies ? num(override ?? usualAmount(bill, key) * times) : 0,
  };
}

export default function Expenses() {
  const { me } = useAuth();
  const canWrite = useCanWrite();
  const startMonth = me.household?.fiscal_year_start_month || 1;
  const thisYear = fiscalYearOf(startMonth);
  const [year, setYear] = useState(thisYear);
  const [lists, setLists] = useCategories();
  const accounts = useAccounts();
  const months = fiscalMonths(year, startMonth);
  const now = { year: new Date().getFullYear(), month: new Date().getMonth() + 1 };
  const [form, setForm] = useState(null);
  const { data, setData, error, setError, reload } = useLoad(async () => {
    const [bills, currencies, household] = await Promise.all([
      fetchAll("/api/recurring-expenses/"), get("/api/currencies/"), get("/api/household/"),
    ]);
    return { bills, currencies, members: household.members ?? [] };
  });

  if (!data) {
    return error
      ? <ErrorNote message={error} />
      : <p className="text-default-500">Loading bills...</p>;
  }

  const { bills } = data;
  const base = data.currencies.base_currency;
  const replace = (updated) =>
    setData((d) => ({ ...d, bills: d.bills.map((b) => (b.id === updated.id ? updated : b)) }));

  // Every month action answers with the updated bill, or says why not (for
  // example the year is closed).
  async function monthAction(bill, action, body) {
    setError("");
    try {
      replace(await post(`/api/recurring-expenses/${bill.id}/${action}/`, body));
    } catch (e) {
      setError(e.message);
    }
  }

  async function removeBill(bill) {
    const question = `Delete "${bill.name}"? If it applied in earlier months it is ended instead, so past figures stay right.`;
    if (!(await confirmDialog(question))) return;
    setError("");
    try {
      await del(`/api/recurring-expenses/${bill.id}/`);
      await reload();
    } catch (e) {
      setError(e.message);
    }
  }

  const editBill = (bill) => {
    const owners = [["JOINT", "Joint"], ...data.members.map((m) => [m.display_name, m.display_name]).filter(([v]) => v)];
    const code = bill?.currency || base;
    setForm({
      title: bill ? `Edit ${bill.name}` : "New recurring bill",
      fields: [
        { key: "name", label: "Name", required: true, maxLength: 120 },
        { key: "amount", label: "Amount each time", type: "amount", required: true, positive: true, prefix: code,
          description: bill ? "A new amount applies from this month; earlier months keep the old one." : undefined },
        { key: "category", label: "Category", type: "select",
          options: withCurrent(lists.expense.map((c) => [c, c]), bill?.category) },
        { key: "owner", label: "Who pays", type: "select", options: withCurrent(owners, bill?.owner, ownerLabel(bill?.owner)) },
        { key: "frequency", label: "How often", type: "select", options: Object.entries(FREQUENCIES) },
        { key: "start_date", label: "Starts", type: "date", required: true,
          description: "Weekly, 3 monthly and yearly bills repeat from this date." },
        { key: "end_date", label: "Ends (optional)", type: "date" },
        { key: "due_day", label: "Day of the month it is due (optional)", type: "number" },
        ...accountFields(accounts, "Paid from (optional)"),
        { key: "auto_pay", label: "Paid automatically (direct debit or standing order)", type: "check",
          description: "It is ticked as paid on the day it is due." },
      ],
      values: {
        name: bill?.name ?? "", amount: bill?.amount ?? "", category: bill?.category ?? "Bills",
        owner: bill?.owner ?? "JOINT", frequency: bill?.frequency ?? "monthly",
        start_date: bill?.start_date ?? todayIso(), end_date: bill?.end_date ?? "", due_day: bill?.due_day ?? "",
        account_id: bill?.account_id ? String(bill.account_id) : "",
        auto_pay: bill?.auto_pay ?? false,
      },
      onSubmit: async (v) => {
        const due = v.due_day === "" ? null : Number(v.due_day);
        if (due !== null && !(Number.isInteger(due) && due >= 1 && due <= 31)) {
          throw new Error("The due day must be between 1 and 31.");
        }
        if (v.end_date && v.end_date < v.start_date) throw new Error("The end date is before the start date.");
        const body = { ...v, end_date: v.end_date || null, due_day: due, currency: code,
          account_id: accountValue(v.account_id) };
        if (bill) await patch(`/api/recurring-expenses/${bill.id}/`, body);
        else await post("/api/recurring-expenses/", body);
        await reload();
      },
    });
  };

  const editMonth = (bill, when) => {
    const info = monthInfo(bill, when);
    setForm({
      title: `${bill.name}, ${MONTH_SHORT[when.month - 1]} ${when.year}`,
      fields: [
        { key: "amount", label: "Amount for this month only", type: "amount", prefix: bill.currency,
          description: "Leave empty to use the usual amount." },
        { key: "paid", label: "Payment", type: "select", options: [["no", "Not paid yet"], ["yes", "Paid"]] },
      ],
      values: { amount: bill.month_amounts?.[info.key] ?? "", paid: info.paid ? "yes" : "no" },
      onSubmit: async (v) => {
        const body = { year: when.year, month: when.month };
        const url = `/api/recurring-expenses/${bill.id}`;
        if (v.amount !== String(bill.month_amounts?.[info.key] ?? "")) {
          replace(await post(`${url}/amount/`, { ...body, amount: v.amount === "" ? null : v.amount }));
        }
        // The paid endpoint flips the state, so only call it on a change.
        if ((v.paid === "yes") !== info.paid) replace(await post(`${url}/paid/`, body));
      },
    });
  };

  const total = (when, pick = (i) => i.included) =>
    bills.reduce((s, b) => {
      const info = monthInfo(b, when);
      return s + (pick(info) ? info.amount : 0);
    }, 0);
  const yearCost = months.reduce((s, m) => s + total(m), 0);
  const yearPaid = months.reduce((s, m) => s + total(m, (i) => i.included && i.paid), 0);
  // Figures are added as they are; say so when the bills are not one currency.
  const mixed = bills.some((b) => b.currency !== base) ? "Mixed currencies" : undefined;
  const label = yearLabel(year, startMonth);
  const today = todayIso();

  return (
    <>
      <PageHead title="Recurring bills" sub="Regular costs, when they fall due and whether they are paid.">
        <Button size="sm" variant="bordered" radius="full" onPress={() => setYear(year - 1)}>Earlier year</Button>
        <span className="text-sm font-semibold">{label}</span>
        <Button size="sm" variant="bordered" radius="full" onPress={() => setYear(year + 1)}>Later year</Button>
        {year !== thisYear && <Button size="sm" variant="light" radius="full" onPress={() => setYear(thisYear)}>This year</Button>}
        <ManageCategories categories={lists} onSaved={async (next) => { setLists(next); await reload(); }} />
        {canWrite && <Button color="primary" radius="full" onPress={() => editBill(null)}>New bill</Button>}
      </PageHead>
      <ViewerNote canWrite={canWrite} />
      <ErrorNote message={error} />

      <StatRow>
        <Stat label="This month" value={currency(total(now))} hint={mixed} />
        <Stat label={`Cost for ${label}`} value={currency(yearCost)} hint={mixed} />
        <Stat label="Paid" value={currency(yearPaid)} tone="good" hint={`In ${label}`} />
        <Stat label="Still to pay" value={currency(yearCost - yearPaid)} hint={`In ${label}`} />
      </StatRow>

      {/* Phones cannot show the year grid, so each bill gets one card for the
          current month with the same month actions the grid cells offer. */}
      <div className="mb-4 flex flex-col gap-3 md:hidden">
        <p className="px-1 text-sm text-default-500">Bills for {MONTH_LONG[now.month - 1]} {now.year}.</p>
        {bills.length === 0 && (
          <Card shadow="md" radius="lg">
            <CardBody className="p-5 text-center text-sm text-default-500">No recurring bills yet.</CardBody>
          </Card>
        )}
        {bills.map((bill) => {
          const info = monthInfo(bill, now);
          const [chipColor, status] = !info.applies ? ["default", "Not due"]
            : !info.included ? ["default", "Skipped"]
            : info.paid ? ["success", "Paid"]
            : ["warning", "Not paid"];
          return (
            <Card key={bill.id} shadow="md" radius="lg">
              <CardBody className="gap-3 p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold">{bill.name}</p>
                    <p className="text-xs text-default-500">
                      {bill.category}
                      {bill.due_day && bill.frequency !== "weekly" ? `, due day ${bill.due_day}` : ""}
                    </p>
                  </div>
                  <Chip size="sm" variant="flat" color={chipColor}>{status}</Chip>
                </div>
                {info.applies && (
                  <p className="text-lg font-bold tabular-nums">
                    {currency(info.amount, bill.currency)}{info.changed ? "*" : ""}
                  </p>
                )}
                {canWrite && info.applies && (
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" radius="full" variant={info.paid ? "flat" : "solid"}
                      color={info.paid ? "success" : "primary"}
                      onPress={() => monthAction(bill, "paid", { year: now.year, month: now.month })}>
                      {info.paid ? "Mark unpaid" : "Mark paid"}
                    </Button>
                    <Button size="sm" radius="full" variant="flat" onPress={() => editMonth(bill, now)}>
                      Change amount
                    </Button>
                    <Button size="sm" radius="full" variant="bordered"
                      onPress={() => monthAction(bill, "toggle", { year: now.year, month: now.month })}>
                      {info.included ? "Skip" : "Include"}
                    </Button>
                  </div>
                )}
                {canWrite && (
                  <RowActions label={bill.name} onEdit={() => editBill(bill)} onDelete={() => removeBill(bill)} />
                )}
              </CardBody>
            </Card>
          );
        })}
        {bills.some((bill) => monthInfo(bill, now).changed) && (
          <p className="px-1 text-xs text-default-500">* amount changed for that month only.</p>
        )}
      </div>

      <div className="hidden md:block">
      <Card shadow="md" radius="lg">
        <CardBody className="p-4">
          <p className="mb-3 px-1 text-sm text-default-500">
            Switch a month off to skip it. Press a month&rsquo;s amount to change it or mark it paid. A dash means the bill
            is not due that month.
          </p>
          <div className="overflow-x-auto" tabIndex={0} aria-label="Scroll recurring bills">
            <Table aria-label="Recurring bills by month" removeWrapper>
              <TableHeader>
                {[
                  <TableColumn key="name" className="min-w-40">BILL</TableColumn>,
                  <TableColumn key="amount" align="end">AMOUNT</TableColumn>,
                  ...months.map((m) => (
                    <TableColumn key={monthKey(m.year, m.month)} align="center">
                      {MONTH_SHORT[m.month - 1].toUpperCase()}
                    </TableColumn>
                  )),
                  <TableColumn key="actions" align="end">{" "}</TableColumn>,
                ]}
              </TableHeader>
              <TableBody emptyContent="No recurring bills yet.">
                {bills.map((bill) => (
                  <TableRow key={bill.id}>
                    {[
                      <TableCell key="name">
                        <p className="font-semibold">{bill.name}</p>
                        <p className="text-xs text-default-500">
                          {bill.category}
                          {bill.due_day && bill.frequency !== "weekly" ? `, due day ${bill.due_day}` : ""}
                        </p>
                        <Chip size="sm" variant="dot" color="primary" className="mt-1">{ownerLabel(bill.owner)}</Chip>
                        {bill.end_date && (
                          <p className="text-xs text-default-500">
                            {bill.end_date < today ? "Ended" : "Ends"} {shortDate(bill.end_date)}
                          </p>
                        )}
                      </TableCell>,
                      <TableCell key="amount" className="text-right">
                        <p className="font-bold tabular-nums">{currency(bill.amount, bill.currency)}</p>
                        <p className="text-xs text-default-500">{FREQUENCIES[bill.frequency] ?? "Monthly"}</p>
                      </TableCell>,
                      ...months.map((when) => {
                        const info = monthInfo(bill, when);
                        const name = `${bill.name} in ${MONTH_SHORT[when.month - 1]} ${when.year}`;
                        return (
                          <TableCell key={info.key}>
                            {!info.applies ? (
                              <p className="text-center text-default-300" aria-label={`${name}: not due`}>-</p>
                            ) : (
                              <div className="flex flex-col items-center gap-1">
                                <Switch size="sm" isSelected={info.included} isDisabled={!canWrite}
                                  aria-label={`${name}: ${info.included ? "included" : "skipped"}`}
                                  onValueChange={() => monthAction(bill, "toggle", { year: when.year, month: when.month })} />
                                {info.included && (
                                  <Button size="sm" radius="full" variant={info.paid ? "flat" : "light"}
                                    color={info.paid ? "success" : "default"} isDisabled={!canWrite}
                                    className="h-auto min-w-0 px-2 py-0.5 text-xs tabular-nums"
                                    aria-label={`${name}: ${currency(info.amount, bill.currency)}, ${info.paid ? "paid" : "not paid"}. Change`}
                                    onPress={() => editMonth(bill, when)}>
                                    {currency(info.amount, bill.currency)}{info.changed ? "*" : ""}{info.paid ? " paid" : ""}
                                  </Button>
                                )}
                              </div>
                            )}
                          </TableCell>
                        );
                      }),
                      <TableCell key="actions">
                        {canWrite && (
                          <RowActions label={bill.name} onEdit={() => editBill(bill)} onDelete={() => removeBill(bill)} />
                        )}
                      </TableCell>,
                    ]}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <p className="mt-2 px-1 text-xs text-default-500">* amount changed for that month only.</p>
        </CardBody>
      </Card>
      </div>
      <FormModal form={form} onClose={() => setForm(null)} />
    </>
  );
}
