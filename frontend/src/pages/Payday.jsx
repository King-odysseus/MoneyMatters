// A single question: how much is left to live on until the next pay comes in.
// The maths happens server-side; this page only presents the numbers the
// endpoint worked out, so nothing here can disagree with the API.
import { Link } from "react-router-dom";
import { Card, CardBody, Chip } from "@heroui/react";
import { currency, signedMoney, formatDate, toIsoDate } from "../api";
import { ErrorNote, Loading, PageHead, useLoad } from "../components/ui";

export default function Payday() {
  const { data, error, reload } = useLoad("/api/payday/");

  if (data === null && !error) return (
    <>
      <PageHead title="Until payday" sub="What is left to live on until the next pay comes in." />
      <Loading />
    </>
  );
  // A failed load must not look like "no pay day set": say what went wrong
  // instead of showing the empty-state card.
  if (data === null) return (
    <>
      <PageHead title="Until payday" sub="What is left to live on until the next pay comes in." />
      <ErrorNote message={error} onRetry={reload} />
    </>
  );

  // The answer is the whole summary; its "payday" field is only the date.
  const payday = data;
  if (payday.payday === null) {
    // Without a pay day set there is nothing to count down to, so point at
    // the income page instead of showing an empty grid of numbers.
    return (
      <>
        <PageHead title="Until payday" sub="What is left to live on until the next pay comes in." />
        <Card shadow="md" radius="lg">
          <CardBody className="p-5">
            <p className="text-sm">Set a pay day on a regular income to see this.</p>
            <Link className="text-sm text-primary" to="/income">Go to income</Link>
          </CardBody>
        </Card>
      </>
    );
  }

  // toIsoDate keeps "today" in the local calendar; toISOString would shift a
  // day near midnight.
  const today = toIsoDate(new Date());
  const negative = Number(payday.left) < 0;
  const dayWord = Number(payday.days) === 1 ? "day" : "days";

  return (
    <>
      <PageHead title="Until payday" sub="What is left to live on until the next pay comes in." />

      <Card shadow="md" radius="lg">
        <CardBody className="gap-1 px-5 pb-5">
          <h2 className="text-lg font-bold">Left until payday</h2>
          <p className={`mt-2 text-3xl font-bold tabular-nums ${negative ? "text-danger" : ""}`}>
            {signedMoney(payday.left)}
          </p>
          <p className="mt-2 text-sm text-default-500">
            About {currency(payday.per_day)} a day for {payday.days} {dayWord}
          </p>
          <p className="text-sm text-default-500">
            Next pay: {payday.income_name} on {formatDate(payday.payday)}
          </p>
          {negative && (
            <p className="text-sm text-danger">
              Bills due before payday are more than the money available.
            </p>
          )}
        </CardBody>
      </Card>

      <Card shadow="md" radius="lg" className="mt-4">
        <CardBody className="gap-1 px-5 pb-5">
          <h2 className="text-lg font-bold">How it is worked out</h2>
          <p className="mt-2 text-sm text-default-500">
            {payday.source === "joint"
              ? `In the ${payday.account_name} account, not counting pots: ${signedMoney(payday.start)}`
              : `This month's income less spending so far: ${signedMoney(payday.start)}`}
          </p>
          {payday.bills.length === 0 && (
            <p className="py-2 text-sm text-default-500">No bills due before payday.</p>
          )}
          {payday.bills.map((bill) => (
            <div key={`${bill.name}-${bill.due_date}`} className="flex flex-wrap items-center gap-3 rounded-xl px-2 py-2">
              <div className="min-w-32 flex-1">
                <p className="text-sm font-semibold">{bill.name}</p>
                <p className="text-xs text-default-500">Due {formatDate(bill.due_date)}</p>
              </div>
              {/* Both dates are plain YYYY-MM-DD, so string compare is a
                  correct chronological compare and avoids timezone drift. */}
              {bill.due_date.slice(0, 10) < today && (
                <Chip size="sm" variant="flat" color="warning">Late</Chip>
              )}
              <span className="font-bold tabular-nums">{currency(bill.amount)}</span>
            </div>
          ))}
          <p className="mt-2 text-sm text-default-500">
            Bills before payday: {currency(payday.bills_total)}
          </p>
        </CardBody>
      </Card>
    </>
  );
}