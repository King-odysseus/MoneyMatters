import { useState } from "react";
import { Button, Card, CardBody, CardHeader, Chip, Input, Progress } from "@heroui/react";
import { currency, del, get, post, put } from "../api";
import { PageHead, Stat, StatRow } from "../components/ui";
import {
  ErrorNote, FormModal, MONTH_LONG, RowActions, ViewerNote, num, todayIso, useCanWrite, useLoad, withCurrent,
} from "./features/shared";
import { ManageCategories, useCategories } from "./features/categories";
import { confirmDialog } from "../components/confirm";

export default function Budgets() {
  const canWrite = useCanWrite();
  const [form, setForm] = useState(null);
  const [month, setMonth] = useState(() => todayIso().slice(0, 7));
  const [lists, setLists] = useCategories();
  const { data, error, setError, reload } = useLoad(async () => {
    const [budgets, summary] = await Promise.all([
      get("/api/budgets/"), get("/api/budgets/summary/", { month }),
    ]);
    return { budgets, summary };
  }, month);

  if (!data) {
    return error
      ? <ErrorNote message={error} />
      : <p className="text-default-500">Loading budgets...</p>;
  }

  const { budgets, summary } = data;
  const monthName = `${MONTH_LONG[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
  // The summary converts spend and limit to the household currency, so the
  // comparison uses its figures; the budget row is what gets edited.
  const rows = budgets.map((b) => {
    const match = summary.categories.find((c) => c.category === b.category);
    return {
      ...b,
      spent: num(match?.total),
      limit: num(match?.budget ?? b.amount),
    };
  });
  const budgetTotal = rows.reduce((s, r) => s + r.limit, 0);
  const spentTotal = rows.reduce((s, r) => s + r.spent, 0);
  const over = rows.filter((r) => r.spent > r.limit);
  const free = lists.expense
    .filter((c) => !budgets.some((b) => b.category === c));

  const edit = (row) => setForm({
    title: row ? `Edit ${row.category} budget` : "Add a budget",
    fields: [
      { key: "category", label: "Category", type: "select",
        options: withCurrent(free.map((c) => [c, c]), row?.category) },
      { key: "amount", label: "Most to spend each month", type: "amount", required: true, positive: true,
        prefix: row?.currency || summary.currency },
    ],
    values: { category: row?.category ?? free[0], amount: row?.amount ?? "" },
    onSubmit: async (v) => {
      const body = { category: v.category, amount: v.amount, currency: row?.currency || summary.currency };
      if (row) await put(`/api/budgets/${row.id}/`, body);
      else await post("/api/budgets/", body);
      await reload();
    },
  });

  async function remove(row) {
    if (!(await confirmDialog(`Remove the ${row.category} budget? Spending records are not affected.`))) return;
    setError("");
    try {
      await del(`/api/budgets/${row.id}/`);
      await reload();
    } catch (e) {
      setError(e.message);
    }
  }

  return (
    <>
      <PageHead title="Budgets" sub={`A monthly limit for each category. Showing ${monthName}.`}>
        <Input type="month" size="sm" aria-label="Month to show" className="w-44" value={month}
          onValueChange={(v) => /^\d{4}-\d{2}$/.test(v) && setMonth(v)} />
        <ManageCategories categories={lists} onSaved={async (next) => { setLists(next); await reload(); }} />
        {canWrite && (
          <Button color="primary" radius="full" isDisabled={free.length === 0} onPress={() => edit(null)}>Add budget</Button>
        )}
      </PageHead>
      <ViewerNote canWrite={canWrite} />
      <ErrorNote message={error} />

      <StatRow>
        <Stat label="Budgeted for the month" value={currency(budgetTotal)} />
        <Stat label="Spent on budgeted categories" value={currency(spentTotal)}
          tone={spentTotal > budgetTotal ? "bad" : undefined} />
        <Stat label="Left overall" value={currency(budgetTotal - spentTotal)}
          tone={budgetTotal - spentTotal < 0 ? "bad" : "good"} />
        <Stat label="Over budget" value={String(over.length)} hint={over.length === 0 ? "All within limits" : undefined} />
      </StatRow>

      <Card shadow="md" radius="lg">
        <CardHeader className="px-5 pt-5">
          <h2 className="text-lg font-bold">{monthName}</h2>
        </CardHeader>
        <CardBody className="gap-4 px-5 pb-5">
          {rows.length === 0 && (
            <p className="py-4 text-sm text-default-500">
              No budgets yet. A budget is the most you want to spend on a category each month.
            </p>
          )}
          {rows.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center gap-3">
              <Progress className="min-w-48 flex-1" aria-label={r.category} label={r.category} showValueLabel
                valueLabel={`${currency(r.spent)} of ${currency(r.limit)}`}
                value={r.limit > 0 ? Math.min(100, (r.spent / r.limit) * 100) : 0}
                color={r.spent > r.limit ? "danger" : r.spent > r.limit * 0.8 ? "warning" : "primary"} />
              {r.spent > r.limit && (
                <Chip size="sm" color="danger" variant="flat">{currency(r.spent - r.limit)} over</Chip>
              )}
              {canWrite && <RowActions label={`${r.category} budget`} onEdit={() => edit(r)} onDelete={() => remove(r)} />}
            </div>
          ))}
        </CardBody>
      </Card>
      <FormModal form={form} onClose={() => setForm(null)} />
    </>
  );
}
