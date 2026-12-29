import { useState } from "react";
import { Link } from "react-router-dom";
import { Button, Card, CardBody } from "@heroui/react";
import { currency, get } from "../../api";
import { PageHead, Stat, StatRow } from "../../components/ui";
import { ErrorNote, FormModal, RowActions, ViewerNote, num, useCanWrite, useFeatureRecords, useLoad } from "./shared";
import { TransferHistory, moveMoneyForm, useTransfers } from "./transfers";

export function Accounts() {
  const canWrite = useCanWrite();
  const { records, error, save, remove } = useFeatureRecords("account");
  const balances = useLoad(() => get("/api/account-balances/"));
  const transfers = useTransfers();
  const [form, setForm] = useState(null);

  // Moves and record edits both change balances, pots included.
  const refresh = () => Promise.all([balances.reload(), transfers.reload()]);

  const balanceOf = (record) => balances.data?.find((b) => b.id === record.id)?.balance ?? record.payload?.amount;
  const list = records ?? [];
  const owedList = list.filter((r) => r.payload?.side === "owe");
  const ownedList = list.filter((r) => r.payload?.side !== "owe");
  const total = (rows) => rows.reduce((sum, r) => sum + num(balanceOf(r)), 0);

  const edit = (record) => setForm({
    title: record ? `Edit ${record.payload?.name}` : "Add an account",
    fields: [
      { key: "name", label: "Name", required: true, placeholder: "Current account" },
      { key: "side", label: "Own or owe", type: "select", options: [["own", "Money you have"], ["owe", "Money you owe"]] },
      { key: "amount", label: "Opening balance", type: "amount", required: true,
        description: "The balance when you started recording it. Money you move changes the current balance." },
      { key: "note", label: "Note (optional)" },
    ],
    values: {
      name: record?.payload?.name ?? "", side: record?.payload?.side ?? "own",
      amount: record?.payload?.amount ?? "", note: record?.payload?.note ?? "",
    },
    onSubmit: async (v) => {
      await save(record, { ...record?.payload, ...v, amount: Number(v.amount) });
      await refresh();
    },
  });

  const row = (record) => (
    <div key={record.id} className="flex flex-wrap items-center gap-3 rounded-xl px-2 py-2">
      <div className="min-w-32 flex-1">
        <p className="text-sm font-semibold">{record.payload?.name}</p>
        <p className="text-xs text-default-500">
          Started at {currency(record.payload?.amount)}
          {record.payload?.note ? `; ${record.payload.note}` : ""}
        </p>
      </div>
      <span className="font-bold tabular-nums">{currency(balanceOf(record))}</span>
      {canWrite && (
        <RowActions label={record.payload?.name} onEdit={() => edit(record)}
          onDelete={async () => {
            await remove(record, `Remove "${record.payload?.name}" from your accounts?`);
            await refresh();
          }} />
      )}
    </div>
  );

  const column = (title, rows, empty, footer) => (
    <Card shadow="md" radius="lg">
      <CardBody className="gap-1 p-4">
        <h2 className="px-2 pb-1 text-lg font-bold">{title}</h2>
        {rows.length > 0 ? rows.map(row) : (
          <p className="px-2 py-2 text-sm text-default-500">{records === null ? "Loading..." : empty}</p>
        )}
        {footer}
      </CardBody>
    </Card>
  );

  return (
    <>
      <PageHead title="Accounts" sub="What you have and what you owe, with up to date balances.">
        {canWrite && (
          <>
            <Button variant="flat" radius="full" isDisabled={!transfers.data}
              onPress={() => setForm(moveMoneyForm(transfers.data, refresh))}>Move money</Button>
            <Button color="primary" radius="full" onPress={() => edit(null)}>Add account</Button>
          </>
        )}
      </PageHead>
      <ViewerNote canWrite={canWrite} />

      <StatRow cols={3}>
        <Stat label="You have" value={currency(total(ownedList))} tone="good" hint="Current balances" />
        <Stat label="You owe" value={currency(total(owedList))} tone="bad" hint="The mortgage is on its own page" />
        <Stat hero label="Difference" value={currency(total(ownedList) - total(owedList))} />
      </StatRow>

      <ErrorNote message={error || balances.error} />

      <div className="grid gap-4 md:grid-cols-2">
        {column("Money you have", ownedList, "Nothing recorded yet.")}
        {column("Money you owe", owedList, "Nothing recorded yet.", (
          <p className="mt-1 border-t border-default-200 px-2 pt-2 text-sm text-default-500">
            The mortgage balance is tracked on the <Link className="font-semibold text-primary" to="/mortgage">Mortgage</Link> page.
          </p>
        ))}
      </div>

      <TransferHistory transfers={transfers} canWrite={canWrite} onDone={refresh} />
      <FormModal form={form} onClose={() => setForm(null)} />
    </>
  );
}
