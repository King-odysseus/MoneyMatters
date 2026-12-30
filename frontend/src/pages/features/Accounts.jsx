import { useState } from "react";
import { Link } from "react-router-dom";
import { Button, Card, CardBody, Chip, Modal, ModalBody, ModalContent, ModalFooter, ModalHeader } from "@heroui/react";
import { currency, get } from "../../api";
import { PageHead, Stat, StatRow } from "../../components/ui";
import {
  ErrorNote, FormModal, RowActions, ViewerNote, num, shortDate, useCanWrite, useFeatureRecords, useLoad,
} from "./shared";
import { TransferHistory, moveMoneyForm, useTransfers } from "./transfers";

// Keeps the entries, moves and starting figure as they are, and stores the
// difference (a signed payload.adjust) so today's balance matches what the
// bank says. Shared with the Monthly check-up page, so it lives here as an
// exported builder rather than inside the Accounts component.
export function balanceForm({ record, current, save, refresh }) {
  return {
    title: `Today's balance of ${record.payload?.name}`,
    submitLabel: "Set balance",
    fields: [{ key: "balance", label: record.payload?.side === "owe" ? "What you owe today" : "What is in it today",
      type: "amount", required: true, allowNegative: true }],
    values: { balance: current },
    onSubmit: async (v) => {
      const adjust = num(record.payload?.adjust) + Number(v.balance) - num(current);
      await save(record, { ...record.payload, adjust: Math.round(adjust * 100) / 100 });
      await refresh();
    },
  };
}

function History({ account, onClose }) {
  const history = useLoad(() => get(`/api/account-balances/${account.id}/history/`));
  return (
    <Modal isOpen onClose={onClose} placement="center" scrollBehavior="inside">
      <ModalContent>
        <ModalHeader>{account.payload?.name} history</ModalHeader>
        <ModalBody>
          <ErrorNote message={history.error} />
          {!history.data && !history.error && <p className="text-sm text-default-500">Loading...</p>}
          {history.data?.length === 0 && <p className="text-sm text-default-500">Nothing has moved this account yet.</p>}
          {history.data?.map((row, i) => (
            <div key={i} className="flex items-center gap-3 text-sm">
              <span className="w-24 shrink-0 text-default-500">{shortDate(row.date)}</span>
              <span className="min-w-0 flex-1 truncate">{row.label}</span>
              <span className="font-semibold tabular-nums">{currency(row.amount)}</span>
            </div>
          ))}
          <p className="text-xs text-default-500">A plus is money in, a minus is money out.</p>
        </ModalBody>
        <ModalFooter><Button radius="full" onPress={onClose}>Close</Button></ModalFooter>
      </ModalContent>
    </Modal>
  );
}

export function Accounts() {
  const canWrite = useCanWrite();
  const { records, error, save, remove } = useFeatureRecords("account");
  const balances = useLoad(() => get("/api/account-balances/"));
  const transfers = useTransfers();
  const [form, setForm] = useState(null);
  const [showing, setShowing] = useState(null);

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
      // The server keeps only one joint account; debts can never be joint.
      { key: "joint", label: "This is our joint account", type: "check",
        description: "The home page can then show its free balance, split from pots and unpaid bills." },
    ],
    values: {
      name: record?.payload?.name ?? "", side: record?.payload?.side ?? "own",
      amount: record?.payload?.amount ?? "", note: record?.payload?.note ?? "",
      joint: record?.payload?.joint === true,
    },
    onSubmit: async (v) => {
      await save(record, { ...record?.payload, ...v, amount: Number(v.amount), joint: v.side === "owe" ? false : Boolean(v.joint) });
      await refresh();
    },
  });

  const setBalance = (record) =>
    setForm(balanceForm({ record, current: balanceOf(record), save, refresh }));

  const row = (record) => (
    <div key={record.id} className="flex flex-wrap items-center gap-3 rounded-xl px-2 py-2">
      <div className="min-w-32 flex-1">
        <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
          {record.payload?.name}
          {record.payload?.joint && <Chip size="sm" variant="flat" color="primary">Joint</Chip>}
        </p>
        <p className="text-xs text-default-500">
          Started at {currency(record.payload?.amount)}
          {num(record.payload?.adjust) ? `; corrected by ${currency(record.payload.adjust)}` : ""}
          {record.payload?.note ? `; ${record.payload.note}` : ""}
        </p>
      </div>
      <span className="font-bold tabular-nums">{currency(balanceOf(record))}</span>
      <Button size="sm" variant="light" radius="full" onPress={() => setShowing(record)}>History</Button>
      {canWrite && (
        <Button size="sm" variant="flat" radius="full" isDisabled={!balances.data} onPress={() => setBalance(record)}>
          Set balance
        </Button>
      )}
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
      {showing && <History account={showing} onClose={() => setShowing(null)} />}
    </>
  );
}
