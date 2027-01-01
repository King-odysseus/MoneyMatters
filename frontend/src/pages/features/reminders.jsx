// What needs attention, shown at the top of Home as soon as the app opens.
import { useState } from "react";
import { Button, Card, CardBody, Chip } from "@heroui/react";
import { currency, post } from "../../api";
import { EventAction } from "./eventActions";
import { shortDate, useCanWrite } from "./shared";
import { confirmDialog } from "../../components/confirm";
import { AppLink, ErrorNote } from "../../components/ui";

const STATUS_CHIP = {
  overdue: ["danger", "Overdue"], due: ["warning", "Due soon"], expected: ["primary", "Expected"],
  over: ["danger", "Over budget"], near: ["warning", "Nearly used"],
};

// Money that has not come in is chased differently from money still to be paid,
// so it is never counted as an overdue bill.
const isLateIncome = (r) => r.type === "income" && r.status === "overdue";
const URGENCY = { overdue: 0, over: 1, due: 2, near: 3, expected: 4 };
const isBudget = (r) => r.type === "budget";

export function RemindersCard({ reminders, onDone, onError, error }) {
  // Home opens on these, so only the first few show until asked for more.
  const [showAll, setShowAll] = useState(false);
  const sorted = [...reminders].sort((a, b) =>
    (URGENCY[a.status] ?? 3) - (URGENCY[b.status] ?? 3) || a.date.localeCompare(b.date));
  const overdue = reminders.filter((r) => r.status === "overdue" && !isLateIncome(r)).length;
  const dueSoon = reminders.filter((r) => r.status === "due").length;
  const notArrived = reminders.filter(isLateIncome).length;
  const overBudget = reminders.filter((r) => isBudget(r) && r.status === "over").length;
  const visible = showAll ? sorted : sorted.slice(0, 5);
  const canWrite = useCanWrite();
  const lateBills = reminders.filter((r) => r.type === "bill" && r.status === "overdue").length;
  // A lone reminder sits beside the heading instead of taking a block of its own.
  const single = sorted.length === 1;

  async function clearLate() {
    if (!(await confirmDialog("Mark every bill that has already fallen due as paid? Account balances are not changed."))) return;
    try {
      await post("/api/recurring-expenses/mark-past-paid/");
      await onDone();
    } catch (e) {
      onError?.(e.message);
    }
  }

  return (
    <Card shadow="md" radius="lg" className="mb-4">
      <CardBody className={single ? "flex-row flex-wrap items-center gap-x-4 gap-y-1 px-5 py-2.5" : "gap-1 px-5 py-4"}>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-bold">Reminders</h2>
          {overdue > 0 && <Chip size="sm" color="danger">{overdue} overdue</Chip>}
          {dueSoon > 0 && <Chip size="sm" color="warning">{dueSoon} due this week</Chip>}
          {notArrived > 0 && <Chip size="sm" variant="flat" color="danger">{notArrived} not arrived</Chip>}
          {overBudget > 0 && <Chip size="sm" variant="flat" color="danger">{overBudget} over budget</Chip>}
        </div>
        {canWrite && lateBills > 2 && (
          <Button size="sm" variant="flat" color="primary" radius="full" className="self-start" onPress={clearLate}>
            I have already paid these
          </Button>
        )}
        {sorted.length === 0 && (
          <p className="text-sm text-default-500">Nothing overdue or due in the next 7 days.</p>
        )}
        {visible.map((r, i) => {
          const [color, label] = STATUS_CHIP[r.status] || ["default", r.status];
          // A phone shows three before asking; there is less room than on a desktop.
          return (
            <div key={`${r.type}-${r.date}-${i}`}
              className={`flex flex-wrap items-center gap-3 rounded-xl px-2 py-1 hover:bg-default-100 ${single ? "flex-1" : ""} ${!showAll && i >= 3 ? "max-md:hidden" : ""}`}>
              <AppLink to={r.link || "/calendar"} className="flex min-w-32 flex-1 flex-wrap items-baseline gap-x-2 text-foreground no-underline">
                <p className="text-sm font-semibold">{r.title}</p>
                <p className="text-xs text-default-500">
                  {isBudget(r) ? `${currency(r.amount, r.currency)} of ${currency(r.limit, r.currency)} spent this month` : shortDate(r.date)}
                </p>
              </AppLink>
              <Chip size="sm" variant="flat" color={color}>{isLateIncome(r) ? "Not arrived" : label}</Chip>
              {r.amount != null && !isBudget(r) && <span className="font-bold tabular-nums">{currency(r.amount, r.currency)}</span>}
              <EventAction event={r} onDone={onDone} onError={onError} />
            </div>
          );
        })}
        {sorted.length > 3 && (
          <Button size="sm" variant="light" radius="full" className={`self-start ${sorted.length > 5 ? "" : "md:hidden"}`}
            onPress={() => setShowAll((v) => !v)}>
            {showAll ? "Show fewer" : `Show all (${sorted.length})`}
          </Button>
        )}
        <ErrorNote message={error} />
      </CardBody>
    </Card>
  );
}
