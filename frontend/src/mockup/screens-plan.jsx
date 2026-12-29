import React, { useState } from "react";
import {
  Button, Card, CardBody, CardHeader, Chip, CircularProgress, Progress, Tab, Table, TableBody,
  TableCell, TableColumn, TableHeader, TableRow, Tabs,
} from "@heroui/react";
import { LEDGER, gbp } from "./data";
import { AmountModal, NewBudgetModal, NewPotModal, useManaged } from "./manage";
import { Icon, PageHead, Stat, StatRow } from "./ui";

export function Budgets() {
  const { list: BUDGETS, remove: removeBudget } = useManaged("budgets");
  const [adding, setAdding] = useState(false);
  const over = BUDGETS.filter((b) => b.spent > b.limit);
  const room = BUDGETS.find((b) => b.spent <= b.limit && b.limit > 0);
  return (
    <>
      <PageHead title="Budgets" sub="A monthly limit per category, separate from recurring bills.">
        <Button color="primary" radius="full" onPress={() => setAdding(true)} startContent={<Icon name="plus" className="h-4 w-4" />}>New budget</Button>
      </PageHead>
      <div className="grid gap-4 md:grid-cols-3">
        <Card shadow="md" radius="lg" className="md:col-span-2">
          <CardHeader className="px-5 pt-5"><h2 className="text-lg font-bold">December</h2></CardHeader>
          <CardBody className="gap-4 px-5 pb-5">
            {BUDGETS.map((b, i) => (
              <div key={b.name + i} className="flex items-end gap-3">
                <Progress className="flex-1" aria-label={b.name} label={b.name} showValueLabel valueLabel={`${gbp(b.spent)} of ${gbp(b.limit)}`}
                  value={Math.min(100, (b.spent / b.limit) * 100)} color={b.spent > b.limit ? "danger" : b.spent / b.limit > 0.8 ? "warning" : "primary"} />
                <Button size="sm" variant="light" color="danger" radius="full" onPress={() => removeBudget(i)}>Remove</Button>
              </div>
            ))}
          </CardBody>
        </Card>
        <Card shadow="md" radius="lg">
          <CardBody className="gap-2 p-5">
            <h2 className="text-lg font-bold">Heads up</h2>
            {over.map((b) => <Chip key={b.name} color="danger" variant="flat">{b.name} is {gbp(b.spent - b.limit)} over its limit</Chip>)}
            {room && <p className="text-sm text-default-500">{room.name} has {gbp(room.limit - room.spent)} left for 6 days.</p>}
            {BUDGETS.length === 0 && <p className="text-sm text-default-500">No budgets yet. Add one to start.</p>}
          </CardBody>
        </Card>
      </div>
      <NewBudgetModal isOpen={adding} onOpenChange={setAdding} />
    </>
  );
}

export function Pots() {
  const { list: POTS, update, remove: removePot } = useManaged("pots");
  const [adding, setAdding] = useState(false);
  const [topUp, setTopUp] = useState(null);
  const total = POTS.reduce((s, p) => s + p.saved, 0);
  return (
    <>
      <PageHead title="Pots and goals" sub="Pots are slices of your savings account, so money is never counted twice.">
        <Button color="primary" radius="full" onPress={() => setAdding(true)} startContent={<Icon name="plus" className="h-4 w-4" />}>New pot or goal</Button>
      </PageHead>
      <StatRow cols={3}>
        <Stat label="In pots" value={gbp(total)} />
        <Stat label="Savings account" value="£6,200" />
        <Stat label="Not yet in a pot" value={gbp(6200 - total)} hint="Spare money in the account" />
      </StatRow>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {POTS.map((p, i) => (
          <Card key={p.name} shadow="md" radius="lg">
            <CardBody className="items-center gap-2 p-5 text-center">
              <CircularProgress aria-label={p.name} value={(p.saved / p.goal) * 100} color={p.color} showValueLabel size="lg" />
              <h2 className="text-lg font-bold">{p.name}</h2>
              <p className="text-xl font-bold tabular-nums">{gbp(p.saved)}</p>
              <p className="text-sm text-default-500">Goal {gbp(p.goal)}{p.by ? ` by ${p.by}` : ""}</p>
              <div className="flex gap-2">
                <Button size="sm" variant="flat" color={p.color} radius="full" onPress={() => setTopUp(i)}>Add money</Button>
                <Button size="sm" variant="light" color="danger" radius="full" onPress={() => removePot(i)}>Remove</Button>
              </div>
            </CardBody>
          </Card>
        ))}
      </div>
      <NewPotModal isOpen={adding} onOpenChange={setAdding} />
      <AmountModal title={`Add money to ${POTS[topUp]?.name ?? ""}`} label="Amount" prefix="£" isOpen={topUp !== null}
        onOpenChange={(o) => !o && setTopUp(null)} onSave={(n) => update(topUp, { saved: POTS[topUp].saved + n })} />
    </>
  );
}

/* The sheet's 1p challenge: week N puts aside N pounds, tick it when done. */
export function Challenge() {
  const [done, setDone] = useState(() => ({ Sam: new Set(Array.from({ length: 47 }, (_, i) => i + 1)), Alex: new Set(Array.from({ length: 30 }, (_, i) => i + 1)) }));
  const [who, setWho] = useState("Sam");
  const ticked = done[who];
  const saved = [...ticked].reduce((s, w) => s + w, 0);
  const toggle = (week) => {
    const next = new Set(ticked);
    next.has(week) ? next.delete(week) : next.add(week);
    setDone({ ...done, [who]: next });
  };
  const nextWeek = Array.from({ length: 52 }, (_, i) => i + 1).find((w) => !ticked.has(w));
  return (
    <>
      <PageHead title="Savings challenge" sub="Week 1 saves £1, week 2 saves £2, all the way to week 52.">
        <Tabs aria-label="Person" radius="full" selectedKey={who} onSelectionChange={setWho}><Tab key="Sam" title="Sam" /><Tab key="Alex" title="Alex" /></Tabs>
      </PageHead>
      <StatRow cols={3}>
        <Stat hero label="Saved so far" value={gbp(saved)} hint="Full challenge is £1,378" />
        <Stat label="Weeks done" value={`${ticked.size} of 52`} />
        <Stat label="Next payment" value={nextWeek ? gbp(nextWeek) : "All done"} hint={nextWeek ? `Week ${nextWeek}` : undefined} />
      </StatRow>
      <Card shadow="md" radius="lg">
        <CardBody className="p-5">
          <div className="grid gap-2" style={{ gridTemplateColumns: "repeat(13, minmax(0, 1fr))" }}>
            {Array.from({ length: 52 }, (_, i) => i + 1).map((w) => (
              <Button key={w} size="sm" radius="full" aria-pressed={ticked.has(w)} aria-label={`Week ${w}, ${gbp(w)}`}
                variant={ticked.has(w) ? "solid" : "flat"} color={ticked.has(w) ? "success" : "default"} onPress={() => toggle(w)} className="min-w-0 px-0">{w}</Button>
            ))}
          </div>
        </CardBody>
      </Card>
    </>
  );
}

export function Ledger() {
  let running = 0;
  const rows = LEDGER.map((r) => { running += r.income - r.out; return { ...r, saved: r.income - r.out, running }; });
  const totalIn = rows.reduce((s, r) => s + r.income, 0);
  const totalOut = rows.reduce((s, r) => s + r.out, 0);
  return (
    <>
      <PageHead title="Year ledger" sub="Month by month, with yearly totals and a running balance.">
        <Tabs aria-label="Year" radius="full" defaultSelectedKey="2026"><Tab key="2025" title="2025" /><Tab key="2026" title="2026" /></Tabs>
        <Button variant="flat" radius="full">Export to Excel</Button>
      </PageHead>
      <Table aria-label="Year ledger" shadow="md" radius="lg">
        <TableHeader>
          <TableColumn>MONTH</TableColumn><TableColumn align="end">IN</TableColumn><TableColumn align="end">OUT</TableColumn>
          <TableColumn align="end">SAVED</TableColumn><TableColumn align="end">RUNNING TOTAL</TableColumn>
        </TableHeader>
        <TableBody>
          {[...rows.map((r) => (
            <TableRow key={r.month}>
              <TableCell className="font-semibold">{r.month}</TableCell>
              <TableCell className="text-right tabular-nums">{gbp(r.income)}</TableCell>
              <TableCell className="text-right tabular-nums">{gbp(r.out)}</TableCell>
              <TableCell className={`text-right tabular-nums ${r.saved < 0 ? "text-danger" : "text-success"}`}>{gbp(r.saved)}</TableCell>
              <TableCell className="text-right tabular-nums">{gbp(r.running)}</TableCell>
            </TableRow>
          )),
          <TableRow key="year" className="bg-primary-50 font-bold text-primary">
            <TableCell>Year</TableCell><TableCell className="text-right">{gbp(totalIn)}</TableCell><TableCell className="text-right">{gbp(totalOut)}</TableCell>
            <TableCell className="text-right">{gbp(totalIn - totalOut)}</TableCell><TableCell className="text-right">{gbp(running)}</TableCell>
          </TableRow>]}
        </TableBody>
      </Table>
    </>
  );
}
