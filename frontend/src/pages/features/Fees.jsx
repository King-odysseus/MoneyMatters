import { useState } from "react";
import { Button, Card, CardBody, Chip, Progress } from "@heroui/react";
import { currency } from "../../api";
import { PageHead, Stat, StatRow } from "../../components/ui";
import {
  ErrorNote, FormModal, RowActions, ViewerNote, accountFields, accountValue, newId, num, shortDate, todayIso,
  useAccounts, useCanWrite, useFeatureRecords, withCurrent,
} from "./shared";
import { ManageCategories, useCategories } from "./categories";
import { confirmDialog } from "../../components/confirm";

const feeName = (fee) => fee.payload?.child ?? fee.payload?.name;
const paidOf = (fee) => (fee.payload?.payments ?? []).reduce((s, p) => s + num(p.amount), 0);
// Pennies summed as floats can leave a tiny remainder that is not really owed.
const owedOn = (fee) => Math.max(0, Math.round((num(fee.payload?.total) - paidOf(fee)) * 100) / 100);

export function Fees() {
  const canWrite = useCanWrite();
  const { records, error, setError, save, remove } = useFeatureRecords("fee");
  const [form, setForm] = useState(null);
  const [lists, setLists] = useCategories();
  const accounts = useAccounts();

  const fees = records ?? [];
  const sum = (pick) => fees.reduce((s, fee) => s + pick(fee), 0);

  const editFee = (fee) => setForm({
    title: fee ? `Edit fee for ${feeName(fee)}` : "New fee",
    fields: [
      { key: "child", label: "Who or what it is for", required: true },
      { key: "total", label: "Total fee", type: "amount", required: true, positive: true },
      { key: "due_date", label: "Due date (optional)", type: "date" },
      { key: "category", label: "Spending category", type: "select",
        options: withCurrent(lists.expense.map((c) => [c, c]), fee?.payload?.category || "Children") },
    ],
    values: { child: fee ? feeName(fee) : "", total: fee?.payload?.total ?? "", due_date: fee?.payload?.due_date ?? "",
      category: fee?.payload?.category || "Children" },
    onSubmit: (v) => save(fee, {
      payments: [], ...fee?.payload, child: v.child, total: Number(v.total), due_date: v.due_date || null,
      category: v.category,
    }),
  });

  // index null logs a new payment; otherwise that payment is being corrected.
  const editPayment = (fee, index) => {
    const payments = fee.payload?.payments ?? [];
    const current = index === null ? null : payments[index];
    setForm({
      title: current ? "Edit payment" : `Log a payment for ${feeName(fee)}`,
      fields: [
        { key: "amount", label: "Amount", type: "amount", required: true, positive: true,
          description: current ? undefined : `${currency(owedOn(fee))} still to pay. Part payments are fine.` },
        { key: "date", label: "Date paid", type: "date", required: true },
        { key: "note", label: "Note (optional)" },
        { key: "record", label: "Also record it as spending", type: "check" },
        ...accountFields(accounts, "Paid from (optional)"),
      ],
      values: {
        record: current ? Boolean(current.record) : true,
        account_id: current?.account_id ? String(current.account_id) : "",
        amount: current?.amount ?? owedOn(fee), date: current?.date ?? todayIso(), note: current?.note ?? "",
      },
      onSubmit: (v) => {
        const entry = { id: current?.id || newId(), date: v.date, amount: Number(v.amount), note: v.note,
          record: v.record, account_id: accountValue(v.account_id) };
        const next = current ? payments.map((p, i) => (i === index ? entry : p)) : [...payments, entry];
        return save(fee, { ...fee.payload, payments: next });
      },
    });
  };

  async function removePayment(fee, index) {
    if (!(await confirmDialog("Delete this payment?"))) return;
    try {
      await save(fee, { ...fee.payload, payments: fee.payload.payments.filter((_, i) => i !== index) });
    } catch (e) {
      setError(e.message);
    }
  }

  return (
    <>
      <PageHead title="Fees" sub="School and other fees, with every payment made towards them.">
        <ManageCategories categories={lists} onSaved={setLists} />
        {canWrite && <Button color="primary" radius="full" onPress={() => editFee(null)}>New fee</Button>}
      </PageHead>
      <ViewerNote canWrite={canWrite} />
      <ErrorNote message={error} />

      <StatRow cols={3}>
        <Stat label="Total fees" value={currency(sum((f) => num(f.payload?.total)))} hint={`${fees.length} recorded`} />
        <Stat label="Paid so far" value={currency(sum(paidOf))} tone="good" />
        <Stat label="Still to pay" value={currency(sum(owedOn))} />
      </StatRow>

      {fees.length === 0 ? (
        <Card shadow="md" radius="lg">
          <CardBody className="p-10 text-center text-sm text-default-500">
            {records === null ? (error ? "Fees could not be loaded." : "Loading fees...") : "No fees recorded yet."}
          </CardBody>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {fees.map((fee) => {
            const total = num(fee.payload?.total);
            const owed = owedOn(fee);
            const due = fee.payload?.due_date;
            const payments = fee.payload?.payments ?? [];
            return (
              <Card key={fee.id} shadow="md" radius="lg">
                <CardBody className="gap-3 p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-lg font-bold">{feeName(fee)}</h2>
                    {owed === 0
                      ? <Chip size="sm" variant="flat" color="success">Paid</Chip>
                      : due && (
                        <Chip size="sm" variant="flat" color={due < todayIso() ? "danger" : "warning"}>
                          {due < todayIso() ? "Overdue since" : "Due"} {shortDate(due)}
                        </Chip>
                      )}
                  </div>
                  <Progress aria-label={`${feeName(fee)} fee paid`} value={total ? Math.min(100, (paidOf(fee) / total) * 100) : 0}
                    color={owed === 0 ? "success" : "primary"} />
                  <div className="flex justify-between text-sm">
                    <span className="text-default-500">Paid {currency(paidOf(fee))} of {currency(total)}</span>
                    <strong className="tabular-nums">{owed > 0 ? `${currency(owed)} left` : "Nothing owed"}</strong>
                  </div>
                  <div className="flex flex-col gap-1">
                    {payments.length === 0 && <p className="text-xs text-default-500">No payments yet.</p>}
                    {payments.map((p, i) => (
                      // Payments carry a lasting id once saved; fall back to the
                      // row index only for legacy payments that predate ids.
                      <div key={p.id ?? `payment-${i}`} className="flex flex-wrap items-center gap-2 rounded-xl bg-default-50 px-3 py-1.5">
                        <div className="min-w-24 flex-1">
                          <p className="text-sm font-semibold tabular-nums">{currency(p.amount)}</p>
                          <p className="text-xs text-default-500">
                            {shortDate(p.date)}{p.note ? `, ${p.note}` : ""}{p.record ? ", counted as spending" : ""}
                          </p>
                        </div>
                        {canWrite && (
                          <RowActions label="payment" onEdit={() => editPayment(fee, i)} onDelete={() => removePayment(fee, i)} />
                        )}
                      </div>
                    ))}
                  </div>
                  {canWrite && (
                    <div className="flex flex-wrap justify-between gap-2">
                      <Button size="sm" variant="flat" color="primary" radius="full" isDisabled={owed === 0}
                        onPress={() => editPayment(fee, null)}>
                        Log a payment
                      </Button>
                      <RowActions label={`fee for ${feeName(fee)}`} onEdit={() => editFee(fee)}
                        onDelete={() => remove(fee, `Remove the fee for "${feeName(fee)}" and its payments?`)} />
                    </div>
                  )}
                </CardBody>
              </Card>
            );
          })}
        </div>
      )}
      <FormModal form={form} onClose={() => setForm(null)} />
    </>
  );
}
