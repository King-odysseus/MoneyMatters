// "Move money" between everyday money, pots and accounts. Shared by the
// Accounts and Pots screens so both show the same choices and history.
import { Button, Card, CardBody } from "@heroui/react";
import { currency, del, get, post } from "../../api";
import { ErrorNote, SectionTitle, fetchAll, shortDate, todayIso, useLoad } from "./shared";
import { confirmDialog } from "../../components/confirm";

const MAIN = "main";
const endpoint = (value) => {
  const [type, id] = value.split(":");
  return { type, id: id ? Number(id) : null };
};

export function useTransfers() {
  return useLoad(async () => {
    const [history, pots, accounts] = await Promise.all([
      get("/api/transfers/"), fetchAll("/api/pots/"), get("/api/account-balances/"),
    ]);
    return { history, pots, accounts };
  });
}

// Returns a FormModal description; onDone lets the page refresh its balances.
export function moveMoneyForm(data, onDone, from = MAIN) {
  const options = [
    [MAIN, "Everyday money"],
    ...data.pots.map((p) => [`pot:${p.id}`, `Pot: ${p.name}`]),
    ...data.accounts.map((a) => [`account:${a.id}`, `Account: ${a.name}`]),
  ];
  return {
    title: "Move money",
    submitLabel: "Move money",
    fields: [
      { key: "from", label: "From", type: "select", options },
      { key: "to", label: "To", type: "select", options },
      { key: "amount", label: "Amount", type: "amount", required: true, positive: true },
      { key: "date", label: "Date", type: "date", required: true },
      { key: "note", label: "Note (optional)", maxLength: 200 },
    ],
    values: { from, to: options.find(([v]) => v !== from)?.[0] ?? MAIN, amount: "", date: todayIso(), note: "" },
    onSubmit: async (v) => {
      if (v.from === v.to) throw new Error("Choose two different places.");
      const source = endpoint(v.from);
      const target = endpoint(v.to);
      await post("/api/transfers/", {
        date: v.date, amount: v.amount, note: v.note,
        from_type: source.type, from_id: source.id, to_type: target.type, to_id: target.id,
      });
      await onDone();
    },
  };
}

export function TransferHistory({ transfers, canWrite, onDone }) {
  const { data, error, setError } = transfers;

  async function undo(row) {
    if (!(await confirmDialog("Delete this move? The balances go back to how they were."))) return;
    try {
      await del(`/api/transfers/${row.id}/`);
      await onDone();
    } catch (e) {
      setError(e.message);
    }
  }

  return (
    <Card shadow="md" radius="lg" className="mt-4">
      <SectionTitle hint="Moving your own money is not counted as income or spending.">Money moved</SectionTitle>
      <CardBody className="gap-1 px-3 pb-4">
        <ErrorNote message={error} className="px-2" />
        {!data && !error && <p className="px-2 text-sm text-default-500">Loading...</p>}
        {data && data.history.length === 0 && <p className="px-2 text-sm text-default-500">Nothing moved yet.</p>}
        {data?.history.map((row) => (
          <div key={row.id} className="flex flex-wrap items-center gap-3 rounded-xl px-2 py-2 hover:bg-default-100">
            <div className="min-w-40 flex-1">
              <p className="text-sm font-semibold">{row.from_name || "Everyday money"} to {row.to_name || "Everyday money"}</p>
              <p className="text-xs text-default-500">{shortDate(row.date)}{row.note ? `, ${row.note}` : ""}</p>
            </div>
            <span className="font-bold tabular-nums">{currency(row.amount)}</span>
            {canWrite && (
              <Button size="sm" variant="light" color="danger" radius="full" onPress={() => undo(row)}>Delete</Button>
            )}
          </div>
        ))}
      </CardBody>
    </Card>
  );
}
