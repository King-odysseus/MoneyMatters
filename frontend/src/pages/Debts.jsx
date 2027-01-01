// Paying off cards and loans: what each costs, and what paying extra saves.
// The balances are the "Money I owe" accounts; the mortgage has its own page.
import { useState } from "react";
import { Link } from "react-router-dom";
import { Button, Card, CardBody, Input, Select, SelectItem } from "@heroui/react";
import { currency, get, patch } from "../api";
import { ErrorNote, Loading, PageHead, Stat, StatRow } from "../components/ui";
import { cleanAmount, FormModal, num, SectionTitle, useCanWrite, useLoad } from "./features/shared";
import { monthsText, planDebts } from "./debtPlan";

export default function Debts() {
  const canWrite = useCanWrite();
  const [extra, setExtra] = useState("");
  const [method, setMethod] = useState("rate");
  const [form, setForm] = useState(null);
  const { data, error, reload } = useLoad(async () => {
    const [balances, records] = await Promise.all([get("/api/account-balances/"), get("/api/features/account/")]);
    return { balances: balances.filter((a) => a.side === "owe"), records };
  });

  const debts = (data?.balances ?? []).map((a) => ({
    id: a.id, name: a.name, balance: num(a.balance), rate: num(a.rate), minimum: num(a.min_payment),
  }));
  const owed = debts.filter((d) => d.balance > 0);
  const ready = owed.length > 0 && owed.every((d) => d.minimum > 0);
  const spare = Math.max(0, num(cleanAmount(extra)));
  const plan = ready ? planDebts(owed, spare, method) : null;
  const usual = ready ? planDebts(owed, 0, method) : null;

  const edit = (debt) => {
    const record = data.records.find((r) => r.id === debt.id);
    setForm({
      title: `Terms of ${debt.name}`,
      fields: [
        { key: "rate", label: "Interest rate a year (%)", type: "amount", required: true },
        { key: "min_payment", label: "Payment each month", type: "amount", required: true, positive: true },
      ],
      values: { rate: record.payload.rate ?? "", min_payment: record.payload.min_payment ?? "" },
      onSubmit: async (v) => {
        await patch(`/api/features/account/${debt.id}/`, {
          payload: { ...record.payload, rate: Number(v.rate), min_payment: Number(v.min_payment) },
        });
        await reload();
      },
    });
  };

  return (
    <>
      <PageHead title="Debt payoff" sub="How long cards and loans take to clear, and what paying extra saves." />
      <ErrorNote message={error} />
      {!data && !error && <Loading />}
      {data && (
        <div className="flex flex-col gap-4">
          <Card shadow="md" radius="lg">
            <SectionTitle hint="The balances come from your accounts marked as money you owe.">Your debts</SectionTitle>
            <CardBody className="gap-2 px-5 pb-5">
              {debts.length === 0 && (
                <p className="text-sm text-default-500">
                  No debts recorded. Add a card or loan on <Link to="/accounts" className="text-primary">Accounts</Link>.
                </p>
              )}
              {debts.map((d) => (
                <div key={d.id} className="flex flex-wrap items-center gap-3 rounded-xl bg-default-50 px-3 py-2.5">
                  <span className="min-w-32 flex-1">
                    <span className="block text-sm font-semibold">{d.name}</span>
                    <span className="block text-xs text-default-500">
                      {d.minimum ? `${d.rate}% a year, paying ${currency(d.minimum)} a month` : "Add the rate and monthly payment"}
                      {plan?.cleared.find((c) => c.id === d.id) && `, clear in ${monthsText(plan.cleared.find((c) => c.id === d.id).month)}`}
                    </span>
                  </span>
                  <span className="font-bold tabular-nums">{currency(d.balance)}</span>
                  {canWrite && <Button size="sm" variant="flat" radius="full" onPress={() => edit(d)}>Edit terms</Button>}
                </div>
              ))}
            </CardBody>
          </Card>

          {ready && (
            <>
              <div className="flex flex-wrap gap-3">
                <Input className="max-w-56" label="Extra you can pay a month" inputMode="decimal" value={extra} onValueChange={setExtra} />
                <Select className="max-w-72" label="Put the extra towards" disallowEmptySelection selectedKeys={[method]}
                  onSelectionChange={(keys) => setMethod([...keys][0])}>
                  <SelectItem key="rate">The highest interest rate</SelectItem>
                  <SelectItem key="balance">The smallest balance</SelectItem>
                </Select>
              </div>
              {plan.months === null ? (
                <p role="alert" className="text-sm text-danger">
                  These payments do not cover the interest, so the debt never clears. Pay more each month.
                </p>
              ) : (
                <StatRow cols={3}>
                  <Stat label="Clear of debt in" value={monthsText(plan.months)} />
                  <Stat label="Interest you will pay" value={currency(Math.round(plan.interest))} />
                  <Stat label="Saved by the extra" tone="good"
                    value={usual.months === null ? "All of it" : currency(Math.round(usual.interest - plan.interest))}
                    hint={usual.months !== null && usual.months > plan.months ? `${monthsText(usual.months - plan.months)} sooner` : undefined} />
                </StatRow>
              )}
            </>
          )}
        </div>
      )}
      <FormModal form={form} onClose={() => setForm(null)} />
    </>
  );
}
