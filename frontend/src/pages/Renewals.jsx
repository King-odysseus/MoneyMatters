// Insurance, contracts, licences: things to act on before they run out.
import { useState } from "react";
import { Button, Card, CardBody, Chip } from "@heroui/react";
import { currency } from "../api";
import { ErrorNote, Loading, PageHead } from "../components/ui";
import { FormModal, RowActions, ViewerNote, shortDate, todayIso, useCanWrite, useFeatureRecords } from "./features/shared";

const REPEATS = [["12", "Every year"], ["1", "Every month"], ["24", "Every two years"], ["0", "Once only"]];

// Keeps the day of the month, pulled back when the new month is shorter.
export function addMonths(iso, count) {
  const [y, m, d] = iso.split("-").map(Number);
  const last = new Date(y, m - 1 + count + 1, 0);
  const pad = (n) => String(n).padStart(2, "0");
  return `${last.getFullYear()}-${pad(last.getMonth() + 1)}-${pad(Math.min(d, last.getDate()))}`;
}

export default function Renewals() {
  const canWrite = useCanWrite();
  const saved = useFeatureRecords("renewal");
  const [form, setForm] = useState(null);
  const records = [...(saved.records ?? [])].sort((a, b) => a.payload.due_date.localeCompare(b.payload.due_date));

  const edit = (record) => setForm({
    title: record ? `Edit ${record.payload.name}` : "Add a renewal",
    fields: [
      { key: "name", label: "What renews", required: true, maxLength: 80, placeholder: "Car insurance" },
      { key: "due_date", label: "Renewal or end date", type: "date", required: true },
      { key: "every_months", label: "Repeats", type: "select", options: REPEATS },
      { key: "remind_days", label: "Remind me this many days before", type: "number" },
      { key: "amount", label: "Expected cost (optional)", type: "amount" },
      { key: "note", label: "Note (optional)", maxLength: 200 },
    ],
    values: {
      name: record?.payload.name ?? "", due_date: record?.payload.due_date ?? "",
      every_months: String(record?.payload.every_months ?? "12"), remind_days: record?.payload.remind_days ?? "30",
      amount: record?.payload.amount ?? "", note: record?.payload.note ?? "",
    },
    onSubmit: (v) => saved.save(record, {
      ...v, every_months: Number(v.every_months), remind_days: Number(v.remind_days || 30),
      amount: v.amount === "" ? "" : Number(v.amount),
    }),
  });

  async function renewed(record) {
    const { payload } = record;
    try {
      await saved.save(record, { ...payload, due_date: addMonths(payload.due_date, payload.every_months) });
    } catch (e) {
      saved.setError(e.message);
    }
  }

  return (
    <>
      <PageHead title="Renewals" sub="Insurance, contracts and licences, with a reminder on Home before each one.">
        {canWrite && <Button color="primary" radius="full" onPress={() => edit(null)}>Add a renewal</Button>}
      </PageHead>
      <ViewerNote canWrite={canWrite} />
      <ErrorNote message={saved.error} />
      {!saved.records && !saved.error && <Loading />}
      {saved.records && (
        <Card shadow="md" radius="lg">
          <CardBody className="gap-2 p-5">
            {records.length === 0 && <p className="text-sm text-default-500">Nothing added yet.</p>}
            {records.map((record) => {
              const { payload } = record;
              const late = payload.due_date < todayIso();
              return (
                <div key={record.id} className="flex flex-wrap items-center gap-3 rounded-xl bg-default-50 px-3 py-2.5">
                  <span className="min-w-32 flex-1">
                    <span className="block text-sm font-semibold">{payload.name}</span>
                    <span className="block text-xs text-default-500">
                      {shortDate(payload.due_date)}{payload.note ? `, ${payload.note}` : ""}
                    </span>
                  </span>
                  {late && <Chip size="sm" variant="flat" color="danger">Date passed</Chip>}
                  {payload.amount !== "" && payload.amount != null && (
                    <span className="font-bold tabular-nums">{currency(payload.amount)}</span>
                  )}
                  {canWrite && payload.every_months > 0 && (
                    <Button size="sm" variant="flat" color="success" radius="full" onPress={() => renewed(record)}>Renewed</Button>
                  )}
                  {canWrite && (
                    <RowActions label={payload.name} onEdit={() => edit(record)}
                      onDelete={() => saved.remove(record, `Delete "${payload.name}"?`)} />
                  )}
                </div>
              );
            })}
          </CardBody>
        </Card>
      )}
      <FormModal form={form} onClose={() => setForm(null)} />
    </>
  );
}
