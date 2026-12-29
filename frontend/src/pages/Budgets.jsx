import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Button, Card, CardBody, CardHeader, Chip, Progress } from "@heroui/react";
import { currency, get } from "../api";
import { PageHead, Stat, StatRow } from "../components/ui";

// Budgets ride on the household's recurring expenses: each one can carry a
// monthly limit (RecurringExpense.budget) and /api/dashboard/ already returns
// this month's spend and the limit per category, so this page reads only and
// edits happen on the Configuration page. When the backend grows a dedicated
// budget model the read stays the same; see docs/MOCKUP_PARITY.md.
export default function Budgets() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    get("/api/dashboard/")
      .then(setData)
      .catch((e) => setError(e.message));
  }, []);

  if (error) return <p className="text-danger" role="alert">{error}</p>;
  if (!data) return <p className="text-default-500">Loading budgets...</p>;

  const m = data.month;
  // Only categories that actually carry a limit get a bar; the rest are the
  // "no budget" plain spend the donut on the dashboard already shows.
  const budgeted = data.categories.filter((c) => c.budget !== null);
  const budgetTotal = budgeted.reduce((s, c) => s + Number(c.budget), 0);
  const spentTotal = budgeted.reduce((s, c) => s + Number(c.total), 0);
  const over = budgeted.filter((c) => Number(c.total) > Number(c.budget));
  const nearest = budgeted
    .filter((c) => Number(c.total) <= Number(c.budget))
    .sort((a, b) => (Number(b.budget) - Number(b.total)) - (Number(a.budget) - Number(a.total)))[0];

  return (
    <>
      <PageHead
        title="Budgets"
        sub={`A monthly limit per category, separate from the recurring bills themselves. ${m.name} ${m.year}.`}
      >
        <Button as={Link} to="/configuration" color="primary" radius="full">Set limits</Button>
      </PageHead>

      <StatRow>
        <Stat label="Budgeted this month" value={currency(budgetTotal)} />
        <Stat label="Spent on budgeted categories" value={currency(spentTotal)}
          tone={spentTotal > budgetTotal ? "bad" : undefined} />
        <Stat label="Left overall" value={currency(budgetTotal - spentTotal)}
          tone={budgetTotal - spentTotal < 0 ? "bad" : "good"} />
        <Stat label="Over budget" value={String(over.length)} hint={over.length === 0 ? "All within limits" : undefined} />
      </StatRow>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card shadow="md" radius="lg" className="lg:col-span-2">
          <CardHeader className="px-5 pt-5">
            <h2 className="text-lg font-bold">{m.name}</h2>
          </CardHeader>
          <CardBody className="gap-4 px-5 pb-5">
            {budgeted.length === 0 && (
              <p className="py-4 text-sm text-default-500">
                No budgets yet. A budget is a monthly limit set on a recurring
                expense&rsquo;s category, so open Configuration to add one.
              </p>
            )}
            {budgeted.map((c) => {
              const spent = Number(c.total);
              const limit = Number(c.budget);
              const pct = limit > 0 ? Math.min(100, (spent / limit) * 100) : 0;
              return (
                <div key={c.category} className="flex min-w-0 items-center gap-3">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: c.color }} />
                  <Progress
                    className="min-w-0 flex-1"
                    aria-label={c.category}
                    label={c.category}
                    showValueLabel
                    valueLabel={`${currency(spent)} of ${currency(limit)}`}
                    value={pct}
                    color={spent > limit ? "danger" : spent / limit > 0.8 ? "warning" : "primary"}
                  />
                </div>
              );
            })}
          </CardBody>
        </Card>

        <Card shadow="md" radius="lg">
          <CardBody className="flex flex-col items-start gap-2 p-5">
            <h2 className="text-lg font-bold">Heads up</h2>
            {over.map((c) => (
              <Chip key={c.category} color="danger" variant="flat" radius="full">
                {c.category} is {currency(Number(c.total) - Number(c.budget))} over its limit
              </Chip>
            ))}
            {nearest && (
              <p className="text-sm text-default-500">
                {nearest.category} still has {currency(Number(nearest.budget) - Number(nearest.total))} of its limit left.
              </p>
            )}
            {budgeted.length === 0 && (
              <p className="text-sm text-default-500">Nothing to warn about until a budget exists.</p>
            )}
          </CardBody>
        </Card>
      </div>
    </>
  );
}