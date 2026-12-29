import React, { useMemo, useState } from "react";
import {
  Button, Card, CardBody, CardHeader, Chip, DatePicker, Input, Modal, ModalBody, ModalContent,
  ModalFooter, ModalHeader, Progress, Radio, RadioGroup, Select, SelectItem, Switch, Tab, Table,
  TableBody, TableCell, TableColumn, TableHeader, TableRow, Tabs, Avatar,
} from "@heroui/react";
import { parseDate } from "@internationalized/date";
import {
  BILLS, BUDGETS, CATEGORIES, CATEGORY_SPEND, ENTRY_TYPES, LEDGER, MONTHS, POTS, TRANSACTIONS, gbp,
  seedMortgageSummary,
} from "./data";
import { AreaLines, DonutChart, Gauge, Ring, Spark, TONE } from "./charts";
import { Icon, OWNER_COLOR, PageHead, Stat, StatRow } from "./ui";

const TYPE_COLOR = {
  Expense: "default", Refund: "success", "Expense from pot": "warning", "Refund to pot": "success",
  "Pot transfer": "secondary", Interest: "success", Income: "primary",
};

function BudgetBars() {
  return BUDGETS.map((b) => (
    <Progress
      key={b.name}
      aria-label={`${b.name} budget`}
      label={b.name}
      valueLabel={`${gbp(b.spent)} of ${gbp(b.limit)}`}
      showValueLabel
      value={Math.min(100, (b.spent / b.limit) * 100)}
      color={b.spent > b.limit ? "danger" : "primary"}
      className="mb-3"
    />
  ));
}

const SLICE_COLORS = [TONE.primary, TONE.success, TONE.warning, TONE.secondary, TONE.danger, "hsl(190 80% 45%)", "hsl(var(--heroui-default-400))"];

export function Home() {
  const due = BILLS.filter((b) => !b.paid);
  const mortgage = useMemo(seedMortgageSummary, []);
  const [range, setRange] = useState("12");
  const months = LEDGER.slice(-Number(range));
  const repaid = Math.round((1 - mortgage.balanceToday / 139800) * 100);
  const slices = CATEGORY_SPEND.map((c, i) => ({ ...c, color: SLICE_COLORS[i] }));
  const spentShare = Math.round((2030 / 3800) * 100);
  const income = LEDGER.map((r) => r.income);
  const spent = LEDGER.map((r) => r.out);
  const kept = LEDGER.map((r) => r.income - r.out);

  return (
    <>
      <PageHead title="Good evening, Sam" sub="Sample Home, December 2026. All figures are made-up examples.">
        <Button as="a" href="#expenses" color="primary" radius="full" startContent={<Icon name="plus" className="h-4 w-4" />}>Add</Button>
      </PageHead>

      <div className="mb-4 grid gap-4 lg:grid-cols-3">
        <Card shadow="md" radius="lg" className="bg-gradient-to-br from-primary to-[#4f8df5] text-primary-foreground lg:col-span-2">
          <CardBody className="flex-row flex-wrap items-center justify-between gap-6 p-6">
            <div className="flex min-w-48 flex-col gap-1">
              <span className="text-sm text-primary-foreground/80">Safe to spend until 31 December</span>
              <span className="text-4xl font-bold tabular-nums">£1,240</span>
              <span className="max-w-xs text-xs text-primary-foreground/80">£3,800 came in, £2,030 is spent and £530 of bills are still to pay.</span>
            </div>
            <Gauge value={spentShare} color="white" track="rgba(255,255,255,0.28)" size={210} label={`Spent ${spentShare} percent of the money that came in`}>
              <span className="text-2xl font-bold">{spentShare}%</span>
              <span className="text-xs text-primary-foreground/80">of money in is spent</span>
            </Gauge>
          </CardBody>
        </Card>
        <Card shadow="md" radius="lg">
          <CardBody className="items-center gap-2 p-5 text-center">
            <span className="self-start text-sm text-default-500">Mortgage repaid</span>
            <Gauge value={repaid} color={TONE.success} size={190} label={`Mortgage ${repaid} percent repaid`}>
              <span className="text-2xl font-bold">{repaid}%</span>
            </Gauge>
            <p className="text-sm"><span className="font-bold tabular-nums">{gbp(mortgage.balanceToday)}</span> <span className="text-default-500">left to pay today</span></p>
            <a className="text-sm text-primary" href="#mortgage">Open mortgage</a>
          </CardBody>
        </Card>
      </div>

      <StatRow cols={3}>
        <Stat label="Money in" value="£3,800" tone="good" spark={<Spark values={income} color={TONE.success} label="Money in over the year" />} />
        <Stat label="Spent so far" value="£2,030" spark={<Spark values={spent} color={TONE.primary} label="Spending over the year" />} />
        <Stat label="Kept this month" value="£1,770" tone="good" hint="47% of money in" spark={<Spark values={kept} color={TONE.secondary} label="Money kept over the year" />} />
      </StatRow>

      <div className="mb-4 grid gap-4 lg:grid-cols-3">
        <Card shadow="md" radius="lg" className="lg:col-span-2">
          <CardHeader className="flex flex-wrap items-center justify-between gap-2 px-5 pt-5">
            <div>
              <h2 className="text-lg font-bold">Money in and out</h2>
              <p className="text-xs text-default-500">Hover the chart to see each month</p>
            </div>
            <Tabs aria-label="Chart range" size="sm" radius="full" selectedKey={range} onSelectionChange={(k) => setRange(String(k))}>
              <Tab key="6" title="6 months" />
              <Tab key="12" title="12 months" />
            </Tabs>
          </CardHeader>
          <CardBody className="px-4 pb-4">
            <AreaLines
              labels={months.map((m) => m.month)}
              series={[
                { name: "Money in", color: TONE.success, fill: false, values: months.map((m) => m.income) },
                { name: "Spent", color: TONE.primary, values: months.map((m) => m.out) },
              ]}
            />
          </CardBody>
        </Card>
        <Card shadow="md" radius="lg">
          <CardHeader className="px-5 pt-5"><h2 className="text-lg font-bold">Where it went in December</h2></CardHeader>
          <CardBody className="justify-center px-4 pb-4">
            <DonutChart slices={slices} centerTop="Spent" centerBottom="£2,030" />
          </CardBody>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card shadow="md" radius="lg"><CardBody className="p-5"><h2 className="mb-3 text-lg font-bold">Budgets</h2><BudgetBars /></CardBody></Card>
        <Card shadow="md" radius="lg">
          <CardBody className="p-5">
            <h2 className="mb-4 text-lg font-bold">Savings goals</h2>
            <div className="grid grid-cols-3 gap-3">
              {POTS.slice(0, 3).map((p) => {
                const pct = Math.round((p.saved / p.goal) * 100);
                return (
                  <div key={p.name} className="flex flex-col items-center gap-2 text-center">
                    <Ring value={pct} color={TONE[p.color] ?? TONE.success} label={`${p.name} ${pct} percent of goal`}>{pct}%</Ring>
                    <span className="text-sm font-semibold">{p.name}</span>
                    <span className="text-xs text-default-500">{gbp(p.saved)} of {gbp(p.goal)}</span>
                  </div>
                );
              })}
            </div>
          </CardBody>
        </Card>
        <Card shadow="md" radius="lg">
          <CardHeader className="flex justify-between px-5 pt-5">
            <h2 className="text-lg font-bold">Coming up</h2>
            <Button as="a" href="#bills" size="sm" variant="flat" color="primary" radius="full">All bills</Button>
          </CardHeader>
          <CardBody className="gap-1 px-3 pb-4">
            {due.map((b) => (
              <div key={b.name} className="flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-default-100">
                <Avatar size="sm" name={b.name.slice(0, 2)} />
                <div className="flex-1"><p className="text-sm font-semibold">{b.name}</p><p className="text-xs text-default-500">Due {b.due}, {b.owner}</p></div>
                <span className="font-bold tabular-nums">{gbp(b.amounts[11])}</span>
              </div>
            ))}
          </CardBody>
        </Card>
      </div>
    </>
  );
}

export function Transactions() {
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("all");
  const rows = useMemo(() => TRANSACTIONS.filter((t) => {
    const text = `${t.name} ${t.category} ${t.who}`.toLowerCase().includes(query.toLowerCase());
    const sign = kind === "in" ? t.amount > 0 : kind === "out" ? t.amount < 0 : true;
    return text && sign;
  }), [query, kind]);
  return (
    <>
      <PageHead title="Transactions" sub="Search and filter everything, not just the latest 50.">
        <Button variant="flat" radius="full">Import statement</Button>
        <Button as="a" href="#expenses" color="primary" radius="full">Add</Button>
      </PageHead>
      <Card shadow="md" radius="lg" className="mb-4">
        <CardBody className="flex-row flex-wrap items-center gap-4 p-4">
          <Input className="max-w-xs" label="Search" placeholder="Shop, category or person" value={query} onValueChange={setQuery} variant="flat" radius="full" isClearable />
          <Tabs aria-label="Filter" radius="full" selectedKey={kind} onSelectionChange={setKind}>
            <Tab key="all" title="All" /><Tab key="in" title="Money in" /><Tab key="out" title="Spending" />
          </Tabs>
        </CardBody>
      </Card>
      <Table aria-label="Transactions" shadow="md" radius="lg">
        <TableHeader>
          <TableColumn>NAME</TableColumn><TableColumn>TYPE</TableColumn><TableColumn>CATEGORY</TableColumn>
          <TableColumn>WHO</TableColumn><TableColumn>DATE</TableColumn><TableColumn align="end">AMOUNT</TableColumn>
        </TableHeader>
        <TableBody emptyContent="Nothing matches that search.">
          {rows.map((t) => (
            <TableRow key={t.id}>
              <TableCell className="font-semibold">{t.name}</TableCell>
              <TableCell><Chip size="sm" variant="flat" color={TYPE_COLOR[t.type]}>{t.type}</Chip></TableCell>
              <TableCell>{t.category}</TableCell>
              <TableCell><Chip size="sm" variant="dot" color={OWNER_COLOR[t.who]}>{t.who}</Chip></TableCell>
              <TableCell>{t.date}</TableCell>
              <TableCell className={`text-right font-bold tabular-nums ${t.amount > 0 ? "text-success" : ""}`}>{t.amount > 0 ? "+" : "-"}{gbp(Math.abs(t.amount), 2)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </>
  );
}

export function Expenses() {
  const [entries, setEntries] = useState(TRANSACTIONS.filter((t) => t.type !== "Income"));
  const [type, setType] = useState("Expense");
  const [amount, setAmount] = useState("42.00");
  const [category, setCategory] = useState("Food");
  const [labels, setLabels] = useState(CATEGORIES);
  const [newLabel, setNewLabel] = useState("");
  const [addingLabel, setAddingLabel] = useState(false);
  const addLabel = () => {
    const name = newLabel.trim();
    const existing = labels.find((c) => c.toLowerCase() === name.toLowerCase());
    if (name && !existing) setLabels([...labels, name]);
    if (name) setCategory(existing ?? name);
    setNewLabel(""); setAddingLabel(false);
  };
  const [who, setWho] = useState("Sam");
  const [note, setNote] = useState("");
  const [recurring, setRecurring] = useState(false);
  const [date, setDate] = useState(parseDate("2026-12-25"));

  const save = () => {
    const value = Number(amount);
    if (!(value > 0)) return;
    const money = ["Refund", "Refund to pot", "Interest"].includes(type) ? value : -value;
    setEntries([{ id: Date.now(), name: note || category, category, who, date: "Today", amount: money, type }, ...entries]);
    setNote("");
  };
  const spent = entries.filter((e) => e.amount < 0).reduce((s, e) => s - e.amount, 0);
  const refunds = entries.filter((e) => e.type.startsWith("Refund")).reduce((s, e) => s + e.amount, 0);

  return (
    <>
      <PageHead title="Expenses" sub="Spending, refunds, pot spending and interest, like the extra expense log in your sheet.">
        <Tabs aria-label="Month" radius="full" defaultSelectedKey="dec"><Tab key="nov" title="November" /><Tab key="dec" title="December" /></Tabs>
      </PageHead>
      <StatRow>
        <Stat label="Spent this month" value={gbp(spent)} />
        <Stat label="Refunds" value={gbp(refunds)} tone="good" />
        <Stat label="Moved to pots" value="£400" />
        <Stat label="Of which recurring" value="£1,418" />
      </StatRow>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card shadow="md" radius="lg" className="lg:col-span-2">
          <CardHeader className="px-5 pt-5"><h2 className="text-lg font-bold">Record an entry</h2></CardHeader>
          <CardBody className="gap-4 px-5 pb-5">
            <Tabs aria-label="Entry type" radius="full" selectedKey={type} onSelectionChange={setType} className="max-w-full" classNames={{ tabList: "flex-nowrap overflow-x-auto", base: "max-w-full" }}>
              {ENTRY_TYPES.map((t) => <Tab key={t} title={t} />)}
            </Tabs>
            <div className="grid gap-4 sm:grid-cols-2">
              <Input label="Amount" value={amount} onValueChange={setAmount} startContent="£" inputMode="decimal" />
              <DatePicker label="Date" value={date} onChange={setDate} />
            </div>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Category">
              {labels.map((c) => (
                <Chip key={c} as="button" onClick={() => setCategory(c)} variant={category === c ? "solid" : "flat"} color={category === c ? "primary" : "default"} className="cursor-pointer">{c}</Chip>
              ))}
              {addingLabel ? (
                <Input size="sm" className="w-40" aria-label="New category" placeholder="New category" autoFocus value={newLabel} onValueChange={setNewLabel}
                  onKeyDown={(e) => { if (e.key === "Enter") addLabel(); if (e.key === "Escape") setAddingLabel(false); }} onBlur={addLabel} />
              ) : (
                <Chip as="button" variant="bordered" color="primary" className="cursor-pointer" onClick={() => setAddingLabel(true)}>+ New category</Chip>
              )}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Select label="Who paid" selectedKeys={[who]} onSelectionChange={(k) => setWho([...k][0] ?? who)}>
                {["Sam", "Alex", "Joint"].map((n) => <SelectItem key={n}>{n}</SelectItem>)}
              </Select>
              <Select label="Paid from" defaultSelectedKeys={["Current account"]}>
                {["Current account", "Credit card", "Cash", "Rainy day pot", "Holiday pot"].map((n) => <SelectItem key={n}>{n}</SelectItem>)}
              </Select>
            </div>
            <Input label="Note" placeholder="Optional" value={note} onValueChange={setNote} />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Switch isSelected={recurring} onValueChange={setRecurring}>Make it a recurring bill</Switch>
              <Button color="primary" radius="full" onPress={save}>Save entry</Button>
            </div>
          </CardBody>
        </Card>
        <div className="flex flex-col gap-4">
          <Card shadow="md" radius="lg"><CardBody className="p-5"><h2 className="mb-3 text-lg font-bold">By category</h2><BudgetBars /></CardBody></Card>
        </div>
      </div>
      <Card shadow="md" radius="lg" className="mt-4">
        <CardHeader className="px-5 pt-5"><h2 className="text-lg font-bold">December entries</h2></CardHeader>
        <CardBody className="gap-1 px-3 pb-4">
          {entries.map((e) => (
            <div key={e.id} className="flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-default-100">
              <Avatar size="sm" name={e.name.slice(0, 2)} />
              <div className="flex-1"><p className="text-sm font-semibold">{e.name}</p><p className="text-xs text-default-500">{e.category}, {e.who}, {e.date}</p></div>
              <Chip size="sm" variant="flat" color={TYPE_COLOR[e.type]}>{e.type}</Chip>
              <span className={`w-20 text-right font-bold tabular-nums ${e.amount > 0 ? "text-success" : ""}`}>{e.amount > 0 ? "+" : "-"}{gbp(Math.abs(e.amount), 2)}</span>
            </div>
          ))}
        </CardBody>
      </Card>
    </>
  );
}

function NewBillModal({ isOpen, onOpenChange, onAdd }) {
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [owner, setOwner] = useState("Joint");
  const valid = name.trim() && Number(amount) > 0;
  return (
    <Modal isOpen={isOpen} onOpenChange={onOpenChange} placement="center">
      <ModalContent>
        {(close) => (
          <>
            <ModalHeader>New recurring bill</ModalHeader>
            <ModalBody>
              <Input label="Name" value={name} onValueChange={setName} autoFocus />
              <Input label="Amount" value={amount} onValueChange={setAmount} startContent="£" inputMode="decimal" />
              <Select label="How often" defaultSelectedKeys={["monthly"]}>
                <SelectItem key="monthly">Monthly</SelectItem><SelectItem key="weekly">Weekly</SelectItem>
                <SelectItem key="quarterly">Every 3 months</SelectItem><SelectItem key="yearly">Yearly</SelectItem>
              </Select>
              <Select label="Who pays" selectedKeys={[owner]} onSelectionChange={(k) => setOwner([...k][0] ?? owner)}>
                {["Joint", "Sam", "Alex"].map((n) => <SelectItem key={n}>{n}</SelectItem>)}
              </Select>
            </ModalBody>
            <ModalFooter>
              <Button radius="full" variant="flat" onPress={close}>Cancel</Button>
              <Button radius="full" color="primary" isDisabled={!valid} onPress={() => { onAdd({ name: name.trim(), owner, amount: Number(amount) }); setName(""); setAmount(""); close(); }}>Save bill</Button>
            </ModalFooter>
          </>
        )}
      </ModalContent>
    </Modal>
  );
}

/* One bill is a row of 12 months. Each month keeps its own amount and its own
   on/off switch, so a price rise is applied from a chosen month onwards and
   never rewrites the months before it. */
export function Bills() {
  const [bills, setBills] = useState(() => BILLS.map((b) => ({
    ...b, amounts: [...b.amounts], on: MONTHS.map((_, i) => !(b.off || []).includes(i)),
  })));
  const [view, setView] = useState("year");
  const [owner, setOwner] = useState("all");
  const [editing, setEditing] = useState(null); // { bill, month }
  const [newAmount, setNewAmount] = useState("");
  const [scope, setScope] = useState("coming");
  const [adding, setAdding] = useState(false);

  const shown = bills.map((b, i) => ({ b, i })).filter(({ b }) => owner === "all" || b.owner === owner);
  const monthTotal = (m) => bills.reduce((s, b) => s + (b.on[m] ? b.amounts[m] : 0), 0);
  const paidSoFar = bills.filter((b) => b.paid).reduce((s, b) => s + b.amounts[11], 0);
  const stillToPay = monthTotal(11) - paidSoFar;

  const openEditor = (bill, month) => { setEditing({ bill, month }); setNewAmount(String(bills[bill].amounts[month])); setScope("coming"); };
  const applyEdit = () => {
    const value = Number(newAmount);
    if (!editing || !(value >= 0)) return;
    const last = scope === "one" ? editing.month : 11;
    setBills(bills.map((b, i) => i !== editing.bill ? b : {
      ...b, amounts: b.amounts.map((a, m) => (m >= editing.month && m <= last ? value : a)),
    }));
    setEditing(null);
  };
  const toggleMonth = (bill, month, on) =>
    setBills(bills.map((b, i) => i !== bill ? b : { ...b, on: b.on.map((x, m) => (m === month ? on : x)) }));
  const markPaid = (bill) => setBills(bills.map((b, i) => (i === bill ? { ...b, paid: true } : b)));

  const editedBill = editing ? bills[editing.bill] : null;
  return (
    <>
      <PageHead title="Recurring bills" sub="Everything that repeats. Switch a month on or off, like the sheet, and see what is due.">
        <Button as="a" href="#expenses" variant="flat" radius="full">Record an expense</Button>
        <Button color="primary" radius="full" onPress={() => setAdding(true)} startContent={<Icon name="plus" className="h-4 w-4" />}>New bill</Button>
      </PageHead>
      <StatRow>
        <Stat label="This month" value={gbp(monthTotal(11))} />
        <Stat label="Paid" value={gbp(paidSoFar)} tone="good" />
        <Stat label="Still to pay" value={gbp(stillToPay)} />
        <Stat label="Cost per year" value={gbp(MONTHS.reduce((s, _, m) => s + monthTotal(m), 0))} />
      </StatRow>
      <Card shadow="md" radius="lg" className="mb-4">
        <CardBody className="p-5"><Progress aria-label="December progress" label="December progress" valueLabel={`${bills.filter((b) => b.paid).length} of ${bills.length} paid`} showValueLabel value={(paidSoFar / monthTotal(11)) * 100} color="success" /></CardBody>
      </Card>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Tabs aria-label="View" radius="full" selectedKey={view} onSelectionChange={setView}><Tab key="month" title="This month" /><Tab key="year" title="Whole year" /></Tabs>
        <Tabs aria-label="Owner" radius="full" selectedKey={owner} onSelectionChange={setOwner}>
          <Tab key="all" title="Everyone" /><Tab key="Sam" title="Sam" /><Tab key="Alex" title="Alex" /><Tab key="Joint" title="Joint" />
        </Tabs>
      </div>

      {view === "month" ? (
        <div className="grid gap-4 md:grid-cols-2">
          {[["Still to pay", false, "warning"], ["Paid", true, "success"]].map(([title, paid, color]) => (
            <Card key={title} shadow="md" radius="lg">
              <CardHeader className="flex justify-between px-5 pt-5"><h2 className="text-lg font-bold">{title}</h2><Chip color={color} variant="flat" size="sm">{shown.filter(({ b }) => b.paid === paid).length}</Chip></CardHeader>
              <CardBody className="gap-1 px-3 pb-4">
                {shown.filter(({ b }) => b.paid === paid).map(({ b, i }) => (
                  <div key={b.name} className="flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-default-100">
                    <Avatar size="sm" name={b.name.slice(0, 2)} />
                    <div className="flex-1"><p className="text-sm font-semibold">{b.name}</p><p className="text-xs text-default-500">{paid ? "Paid" : "Due"} {b.due}, {b.owner}</p></div>
                    <span className="font-bold tabular-nums">{gbp(b.amounts[11])}</span>
                    {paid ? <Chip size="sm" color="success" variant="flat">Paid</Chip> : <Button size="sm" variant="flat" color="primary" radius="full" onPress={() => markPaid(i)}>Mark paid</Button>}
                  </div>
                ))}
              </CardBody>
            </Card>
          ))}
        </div>
      ) : (
        <Card shadow="md" radius="lg">
          <CardBody className="p-4">
            <p className="mb-3 px-1 text-sm text-default-500">Use a switch to skip a month. Tap an amount to change it: you choose whether it applies to this month only or to every month after it. Earlier months never change.</p>
            <div className="overflow-x-auto">
              <Table aria-label="Recurring bills by month" removeWrapper>
                <TableHeader>
                  {[<TableColumn key="bill" className="min-w-36">BILL</TableColumn>, ...MONTHS.map((m) => <TableColumn key={m} align="center">{m.toUpperCase()}</TableColumn>)]}
                </TableHeader>
                <TableBody>
                  {[...shown.map(({ b, i }) => (
                    <TableRow key={b.name}>
                      {[<TableCell key="n"><p className="font-semibold">{b.name}</p><Chip size="sm" variant="dot" color={OWNER_COLOR[b.owner]}>{b.owner}</Chip></TableCell>,
                        ...MONTHS.map((m, mi) => (
                          <TableCell key={m}>
                            <div className="flex flex-col items-center gap-1">
                              <Switch size="sm" aria-label={`${b.name} ${m}`} isSelected={b.on[mi]} onValueChange={(on) => toggleMonth(i, mi, on)} />
                              <button type="button" aria-label={`Change ${b.name} amount from ${m}`} onClick={() => openEditor(i, mi)} className={`rounded-full px-2 text-xs tabular-nums hover:bg-primary-50 hover:text-primary ${b.on[mi] ? "" : "text-default-400 line-through"}`}>{b.amounts[mi].toLocaleString("en-GB")}</button>
                            </div>
                          </TableCell>
                        ))]}
                    </TableRow>
                  )),
                  <TableRow key="total">
                    {[<TableCell key="t" className="font-bold">Total</TableCell>, ...MONTHS.map((m, mi) => <TableCell key={m} className="text-center text-xs font-bold tabular-nums">{gbp(shown.reduce((s, { b }) => s + (b.on[mi] ? b.amounts[mi] : 0), 0))}</TableCell>)]}
                  </TableRow>]}
                </TableBody>
              </Table>
            </div>
          </CardBody>
        </Card>
      )}

      <Modal isOpen={!!editing} onOpenChange={(open) => !open && setEditing(null)} placement="center">
        <ModalContent>
          {(close) => editedBill && (
            <>
              <ModalHeader>Change {editedBill.name}</ModalHeader>
              <ModalBody>
                <p className="text-sm text-default-500">Now {gbp(editedBill.amounts[editing.month], 2)} in {MONTHS[editing.month]}.</p>
                <Input label="New amount" value={newAmount} onValueChange={setNewAmount} startContent="£" inputMode="decimal" autoFocus />
                <RadioGroup label="Apply it to" value={scope} onValueChange={setScope}>
                  <Radio value="coming" description="Use this when the price has changed.">This month and all coming months</Radio>
                  <Radio value="one" description="A one-off, like a late fee.">This month only</Radio>
                </RadioGroup>
                <p className="text-xs text-default-500">{editing.month === 0 ? "Nothing comes before January, so no earlier month is affected." : `January to ${MONTHS[editing.month - 1]} keep the amounts they have now.`}</p>
              </ModalBody>
              <ModalFooter><Button radius="full" variant="flat" onPress={close}>Cancel</Button><Button radius="full" color="primary" onPress={applyEdit}>Apply</Button></ModalFooter>
            </>
          )}
        </ModalContent>
      </Modal>
      <NewBillModal isOpen={adding} onOpenChange={setAdding} onAdd={({ name, owner: o, amount }) => setBills([...bills, { name, owner: o, due: "1 Jan", amounts: Array(12).fill(amount), on: Array(12).fill(true), paid: false }])} />
    </>
  );
}
