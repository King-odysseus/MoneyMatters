import { useState } from "react";
import { Link } from "react-router-dom";
import { Button, Card, CardBody, Chip, Select, SelectItem } from "@heroui/react";
import { currency, formatDate, toIsoDate } from "../api";
import { Empty, ErrorNote, Loading, PageHead, useLoad } from "../components/ui";
import { EventAction } from "./features/eventActions";

const TYPES = [
  ["all", "All"], ["bill", "Bills"], ["income", "Money in"], ["mortgage", "Mortgage"],
  ["fee", "Fees"], ["t-bill", "T-Bills"], ["project", "Projects"],
];
const TYPE_LABEL = { bill: "Bill", income: "Money in", mortgage: "Mortgage", fee: "Fee", "t-bill": "T-Bill", project: "Project" };
const STATUS = {
  paid: ["success", "Paid"],
  due: ["warning", "Due"],
  overdue: ["danger", "Overdue"],
  expected: ["primary", "Expected"],
};
// Look back far enough that anything missed last month is still listed.
const LOOK_BACK_DAYS = 31;

function EventRow({ event, onDone, onError }) {
  const [color, label] = STATUS[event.status] || ["default", event.status];
  const overdue = event.status === "overdue";
  const body = (
    <div className={`flex flex-wrap items-center gap-3 rounded-xl border-l-4 px-3 py-2 hover:bg-default-100 ${overdue ? "border-danger bg-danger/10" : "border-transparent"}`}>
      <span className="w-20 shrink-0 text-sm text-default-500">
        {formatDate(event.date, { weekday: "short", day: "numeric" })}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold">{event.title}</p>
        <p className="text-xs text-default-500">{TYPE_LABEL[event.type] || event.type}</p>
      </div>
      <Chip size="sm" variant="flat" color={color}>{label}</Chip>
      <span className={`w-28 text-right font-bold tabular-nums ${event.type === "income" ? "text-success" : ""}`}>
        {event.amount === null || event.amount === undefined ? "" : currency(event.amount, event.currency)}
      </span>
    </div>
  );
  // The action sits beside the link, not inside it, so its dialog never navigates.
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="min-w-0 flex-1">
        {event.link?.startsWith("/")
          ? <Link to={event.link} className="block text-foreground no-underline">{body}</Link>
          : body}
      </div>
      <EventAction event={event} onDone={onDone} onError={onError} />
    </div>
  );
}

export default function Calendar() {
  const [ahead, setAhead] = useState("60");
  const [type, setType] = useState("all");
  const [actionError, setActionError] = useState("");
  const from = new Date();
  from.setDate(from.getDate() - LOOK_BACK_DAYS);
  const { data, error, reload } = useLoad(`/api/calendar/?from=${toIsoDate(from)}&days=${LOOK_BACK_DAYS + Number(ahead)}`);

  const events = data?.events || [];
  const shown = events.filter((e) => type === "all" || e.type === type);
  const overdue = events.filter((e) => e.status === "overdue").length;
  const months = shown.reduce((groups, event) => {
    const key = event.date.slice(0, 7);
    (groups[key] ||= []).push(event);
    return groups;
  }, {});

  return (
    <>
      <PageHead title="Calendar" sub="What is due, what is expected and what has been missed.">
        <Select aria-label="How far ahead" className="w-44" disallowEmptySelection selectedKeys={[ahead]}
          onSelectionChange={(keys) => setAhead([...keys][0])}>
          <SelectItem key="30">Next 30 days</SelectItem>
          <SelectItem key="60">Next 60 days</SelectItem>
          <SelectItem key="90">Next 90 days</SelectItem>
          <SelectItem key="365">Next 12 months</SelectItem>
        </Select>
      </PageHead>

      <ErrorNote message={error} onRetry={reload} />
      <ErrorNote message={actionError} />
      {!data && !error && <Loading label="Loading your calendar..." />}

      {data && (
        <>
          <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Filter by type">
            {TYPES.map(([key, label]) => (
              <Button key={key} size="sm" radius="full" color="primary" variant={type === key ? "solid" : "flat"}
                aria-pressed={type === key} onPress={() => setType(key)}>
                {label}
              </Button>
            ))}
          </div>

          {overdue > 0 && (
            <p className="mb-4 rounded-2xl bg-danger/10 px-4 py-3 text-sm font-semibold text-danger">
              {overdue === 1 ? "1 item is overdue." : `${overdue} items are overdue.`}
            </p>
          )}

          {shown.length === 0 ? (
            <Empty title="Nothing in this period">
              Bills, expected income, mortgage payments and other dated items appear here once you add them.
            </Empty>
          ) : (
            <div className="flex flex-col gap-4">
              {Object.entries(months).map(([month, rows]) => (
                <Card key={month} shadow="md" radius="lg">
                  <CardBody className="gap-1 p-4">
                    <h2 className="px-3 pb-1 text-lg font-bold">
                      {formatDate(`${month}-01`, { month: "long", year: "numeric" })}
                    </h2>
                    {rows.map((event, i) => <EventRow key={`${event.type}-${event.date}-${event.title}-${i}`} event={event} onDone={reload} onError={setActionError} />)}
                  </CardBody>
                </Card>
              ))}
            </div>
          )}
        </>
      )}
    </>
  );
}
