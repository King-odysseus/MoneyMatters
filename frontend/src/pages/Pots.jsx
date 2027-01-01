import { useState } from "react";
import { Button, Card, CardBody, Progress } from "@heroui/react";
import { currency, del, get, patch, post } from "../api";
import { AppLink, PageHead, Stat, StatRow } from "../components/ui";
import {
  ErrorNote, FormModal, ViewerNote, accountFields, accountValue, shortDate, todayIso, useAccounts, useCanWrite,
  useLoad,
} from "./features/shared";
import { useCategories } from "./features/categories";
import { TransferHistory, moveMoneyForm, useTransfers } from "./features/transfers";
import { confirmDialog } from "../components/confirm";

// Mirrors Pot.PALETTE in ledger/models.py.
const POT_COLORS = [["#3d5a99", "Blue"], ["#7c5cc4", "Purple"], ["#e08a3c", "Orange"], ["#e3c04b", "Yellow"],
  ["#d45555", "Red"], ["#6fa8dc", "Light blue"]];

const KIND_OPTIONS = [
  ["POT_REFUND", "Refund to pot"],
  ["POT_INTEREST", "Interest earned to pot"],
];

export default function Pots() {
  const canWrite = useCanWrite();
  const [form, setForm] = useState(null);
  const transfers = useTransfers();
  const [categories] = useCategories();
  const accounts = useAccounts();
  const { data, error, setError, reload } = useLoad(() => get("/api/dashboard/"));

  if (!data) {
    return error
      ? <ErrorNote message={error} />
      : <p className="text-default-500">Loading pots...</p>;
  }

  const pots = data.pots;
  const largest = pots.reduce((best, p) => (best === null || Number(p.balance) > Number(best.balance) ? p : best), null);
  // Balances live on the dashboard aggregate, so re-read rather than adjust.
  const refresh = () => Promise.all([reload(), transfers.reload()]);

  // A pot lives either in its own place ("") or in one owned account; a debt
  // account can never hold money, so only owned accounts are offered.
  const placeOptions = () => [
    ["", "Its own place (counted separately)"],
    ...accounts.filter((a) => a.side !== "owe").map((a) => [String(a.id), a.name]),
  ];
  const accountName = (id) =>
    accounts.find((a) => String(a.id) === String(id))?.name ?? null;

  // Goal amounts are in the household currency, like pot balances.
  const editPot = (pot) => setForm({
    title: pot ? `Edit ${pot.name}` : "New pot",
    fields: [
      { key: "name", label: "Name", required: true, maxLength: 80, placeholder: "Holiday fund" },
      { key: "goal_amount", label: "Target amount (optional)", type: "amount", positive: true, prefix: data.currency },
      { key: "goal_date", label: "Target date (optional)", type: "date" },
      { key: "color", label: "Colour", type: "select",
        options: POT_COLORS.some(([v]) => v === pot?.color) || !pot ? POT_COLORS : [...POT_COLORS, [pot.color, "Current"]] },
      { key: "account_id", label: "Where is this money kept?", type: "select", options: placeOptions() },
    ],
    values: { name: pot?.name ?? "", goal_amount: pot?.goal_amount ?? "", goal_date: pot?.goal_date ?? "",
      color: pot?.color ?? POT_COLORS[pots.length % POT_COLORS.length][0],
      account_id: pot?.account_id ? String(pot.account_id) : "" },
    onSubmit: async (v) => {
      const body = { name: v.name, goal_amount: v.goal_amount || null, goal_date: v.goal_date || null,
        account_id: accountValue(v.account_id) };
      if (pot) await patch(`/api/pots/${pot.id}/`, { ...body, color: v.color });
      else {
        // A new pot gets a colour of its own first, so set the chosen one after.
        const made = await post("/api/pots/", body);
        await patch(`/api/pots/${made.id}/`, { color: v.color });
      }
      await refresh();
    },
  });

  const addMoney = (pot) => setForm({
    title: `Add money to ${pot.name}`,
    submitLabel: "Add money",
    fields: [
      { key: "kind", label: "How the money arrives", type: "select", options: KIND_OPTIONS },
      { key: "amount", label: "Amount", type: "amount", required: true, positive: true, prefix: data.currency },
      { key: "date", label: "Date", type: "date", required: true },
    ],
    values: { kind: "POT_REFUND", amount: "", date: todayIso() },
    onSubmit: async (v) => {
      await post("/api/transactions/", {
        date: v.date, kind: v.kind, category: "Savings", amount: v.amount,
        currency: data.currency, notes: `Added to ${pot.name}`, pot: pot.id,
      });
      await refresh();
    },
  });

  const spend = (pot) => setForm({
    title: `Spend from ${pot.name}`,
    submitLabel: "Record spending",
    fields: [
      { key: "name", label: "What it was (optional)", maxLength: 80 },
      { key: "category", label: "Category", type: "select", options: categories.expense.map((c) => [c, c]) },
      { key: "amount", label: "Amount", type: "amount", required: true, positive: true, prefix: data.currency },
      { key: "date", label: "Date", type: "date", required: true },
      ...accountFields(accounts, "Paid from (optional)"),
    ],
    values: { name: "", category: categories.expense.includes("Other") ? "Other" : categories.expense[0] ?? "Other",
      amount: "", date: todayIso(), account_id: "" },
    onSubmit: async (v) => {
      await post("/api/transactions/", {
        ...v, kind: "POT_EXPENSE", currency: data.currency, pot: pot.id, account_id: accountValue(v.account_id),
      });
      await refresh();
    },
  });

  async function removePot(pot) {
    if (!(await confirmDialog(`Remove the pot "${pot.name}"? Its transactions stay, but lose the pot link.`))) return;
    setError("");
    try {
      await del(`/api/pots/${pot.id}/`);
      await refresh();
    } catch (e) {
      setError(e.message);
    }
  }

  return (
    <>
      <PageHead title="Pots and goals" sub="Pots are slices of your savings set aside for something in particular.">
        {canWrite && (
          <>
            <Button variant="flat" radius="full" isDisabled={!transfers.data}
              onPress={() => setForm(moveMoneyForm(transfers.data, refresh))}>Move money</Button>
            <Button color="primary" radius="full" onPress={() => editPot(null)}>New pot</Button>
          </>
        )}
      </PageHead>
      <ViewerNote canWrite={canWrite} />

      <StatRow cols={3}>
        <Stat label="In pots" value={currency(data.pot_total)} />
        <Stat label="Pots" value={String(pots.length)} />
        <Stat label="Largest pot" value={largest ? currency(largest.balance) : "--"} hint={largest?.name} />
      </StatRow>

      <ErrorNote message={error} />

      {pots.length === 0 ? (
        <Card shadow="md" radius="lg">
          <CardBody className="p-6 text-center text-sm text-default-500">
            No pots yet.{canWrite ? " Create one with the button above." : ""}
          </CardBody>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {pots.map((p) => (
            <Card key={p.id} shadow="md" radius="lg">
              <CardBody className="items-center gap-2 p-5 text-center">
                <span className="h-3 w-3 rounded-full" style={{ background: p.color }} aria-hidden="true" />
                <h2 className="text-lg font-bold">{p.name}</h2>
                <p className="text-2xl font-bold tabular-nums" style={{ color: p.color }}>{currency(p.balance)}</p>
                {p.goal_amount && (
                  <Progress className="w-full" aria-label={`${p.name} goal progress`} size="sm" showValueLabel
                    value={Math.max(0, Math.min(100, (100 * Number(p.balance)) / Number(p.goal_amount)))}
                    label={`Goal ${currency(p.goal_amount)}`} />
                )}
                {p.goal_date && <p className="text-xs text-default-500">Target date: {shortDate(p.goal_date)}</p>}
                {p.account_id && accountName(p.account_id) && (
                  <p className="text-xs text-default-500">Kept in {accountName(p.account_id)}</p>
                )}
                <AppLink className="text-sm text-primary" to={`/transactions?pot=${p.id}`}>See its entries</AppLink>
                {canWrite && (
                  <div className="mt-2 flex flex-wrap justify-center gap-2">
                    <Button size="sm" variant="flat" radius="full" onPress={() => addMoney(p)}>Add money</Button>
                    <Button size="sm" variant="flat" radius="full" onPress={() => spend(p)}>Spend</Button>
                    <Button size="sm" variant="flat" radius="full" onPress={() => editPot(p)}>Edit</Button>
                    <Button size="sm" variant="light" color="danger" radius="full" onPress={() => removePot(p)}>Remove</Button>
                  </div>
                )}
              </CardBody>
            </Card>
          ))}
        </div>
      )}

      <TransferHistory transfers={transfers} canWrite={canWrite} onDone={refresh} />
      <FormModal form={form} onClose={() => setForm(null)} />
    </>
  );
}
