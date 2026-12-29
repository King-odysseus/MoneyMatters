import React, { useState } from "react";
import {
  Avatar, Button, Card, CardBody, CardHeader, Checkbox, Chip, Input, Modal, ModalBody, ModalContent,
  ModalFooter, ModalHeader, Progress, Select, SelectItem, Tab, Table, TableBody, TableCell, TableColumn, TableHeader, TableRow, Tabs,
} from "@heroui/react";
import { ACCOUNTS, PROJECTS, PROJECT_KINDS, TBILLS, gbp, seedMortgageSummary } from "./data";
import { AmountModal, NewFeeModal, useManaged, withPayment } from "./manage";
import { Icon, PageHead, Stat, StatRow } from "./ui";

const compact = (n, code) =>
  `${code} ${new Intl.NumberFormat("en-GB", { notation: "compact", maximumFractionDigits: 2 }).format(n)}`;

export function Accounts() {
  const mortgageBalance = seedMortgageSummary().balanceToday;
  const own = ACCOUNTS.own.reduce((s, a) => s + a.amount, 0);
  const owe = ACCOUNTS.owe.reduce((s, a) => s + a.amount, 0) + mortgageBalance;
  const list = (items) => items.map((a) => (
    <div key={a.name} className="flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-default-100">
      <Avatar size="sm" name={a.name.slice(0, 2)} />
      <div className="flex-1"><p className="text-sm font-semibold">{a.name}</p><p className="text-xs text-default-500">{a.note}</p></div>
      <span className="font-bold tabular-nums">{gbp(a.amount)}</span>
    </div>
  ));
  return (
    <>
      <PageHead title="Accounts" sub="Your starting position, kept up to date as you record.">
        <Button color="primary" radius="full">Set starting balances</Button>
      </PageHead>
      <StatRow cols={3}>
        <Stat label="You own" value={gbp(own)} tone="good" />
        <Stat label="You owe" value={gbp(owe)} tone="bad" hint="Includes the mortgage balance today" />
        <Stat hero label="Difference" value={gbp(own - owe)} />
      </StatRow>
      <div className="grid gap-4 md:grid-cols-2">
        <Card shadow="md" radius="lg"><CardBody className="gap-1 p-4"><h2 className="px-2 pb-1 text-lg font-bold">You own</h2>{list(ACCOUNTS.own)}</CardBody></Card>
        <Card shadow="md" radius="lg"><CardBody className="gap-1 p-4"><h2 className="px-2 pb-1 text-lg font-bold">You owe</h2>{list(ACCOUNTS.owe)}{list([{ name: "Mortgage", note: "Balance today, from the Mortgage page", amount: mortgageBalance }])}</CardBody></Card>
      </div>
    </>
  );
}

/* Matches the workbook's T-Bill calculator: the price paid is the face value
   less the discount for the tenor, and the profit is the difference. */
function BillCalculator() {
  const [face, setFace] = useState("2000000");
  const [rate, setRate] = useState("15");
  const [tenor, setTenor] = useState("91");
  const [fx, setFx] = useState("1900");
  const f = Number(face) || 0;
  const price = f * (1 - ((Number(rate) || 0) / 100) * ((Number(tenor) || 0) / 365));
  const profit = f - price;
  const fxRate = Number(fx) || 1;
  return (
    <Card shadow="md" radius="lg">
      <CardHeader className="px-5 pt-5"><h2 className="text-lg font-bold">Calculator</h2></CardHeader>
      <CardBody className="gap-3 px-5 pb-5">
        <Input label="Face value" value={face} onValueChange={setFace} inputMode="numeric" />
        <div className="grid grid-cols-3 gap-3">
          <Input label="Rate %" value={rate} onValueChange={setRate} inputMode="decimal" />
          <Input label="Tenor days" value={tenor} onValueChange={setTenor} inputMode="numeric" />
          <Input label="Per £1" value={fx} onValueChange={setFx} inputMode="numeric" />
        </div>
        <div className="rounded-2xl bg-default-100 p-4 text-sm">
          <div className="flex justify-between"><span className="text-default-500">You pay today</span><strong className="tabular-nums">{price.toLocaleString("en-GB", { maximumFractionDigits: 0 })}</strong></div>
          <div className="flex justify-between"><span className="text-default-500">Profit at maturity</span><strong className="tabular-nums text-success">{profit.toLocaleString("en-GB", { maximumFractionDigits: 0 })}</strong></div>
          <div className="flex justify-between"><span className="text-default-500">Profit in pounds</span><strong className="tabular-nums">{gbp(profit / fxRate)}</strong></div>
        </div>
      </CardBody>
    </Card>
  );
}

export function TBills() {
  const [country, setCountry] = useState("all");
  const rows = TBILLS.filter((t) => country === "all" || t.country === country);
  return (
    <>
      <PageHead title="Treasury bills" sub="Each purchase, its maturity and what it returns, in the country and currency it was bought in.">
        <Button color="primary" radius="full" startContent={<Icon name="plus" className="h-4 w-4" />}>Log a purchase</Button>
      </PageHead>
      <StatRow cols={3}>
        <Stat label="Invested" value="£12,400" />
        <Stat label="Expected return" value="£560" tone="good" />
        <Stat label="Next maturity" value="14 Jan" />
      </StatRow>
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Tabs aria-label="Country" radius="full" className="mb-3" selectedKey={country} onSelectionChange={setCountry}>
            <Tab key="all" title="All" /><Tab key="Nigeria" title="Nigeria" /><Tab key="Kenya" title="Kenya" />
          </Tabs>
          <Table aria-label="Treasury bills" shadow="md" radius="lg">
            <TableHeader>
              <TableColumn>BOUGHT</TableColumn><TableColumn>MATURES</TableColumn><TableColumn>COUNTRY</TableColumn>
              <TableColumn>RATE</TableColumn><TableColumn>STATUS</TableColumn><TableColumn align="end">FACE VALUE</TableColumn>
            </TableHeader>
            <TableBody>
              {rows.map((t) => (
                <TableRow key={t.bought + t.country}>
                  <TableCell className="font-semibold">{t.bought}</TableCell><TableCell>{t.matures}</TableCell><TableCell>{t.country}</TableCell>
                  <TableCell>{t.rate}%</TableCell>
                  <TableCell><Chip size="sm" variant="flat" color={t.status === "Active" ? "warning" : "success"}>{t.status}</Chip></TableCell>
                  <TableCell className="text-right tabular-nums">{compact(t.face, t.country === "Nigeria" ? "NGN" : "KES")}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        <BillCalculator />
      </div>
    </>
  );
}

export function Invest() {
  return (
    <>
      <PageHead title="Investments" sub="Plans, ideas, and what the savings account earned.">
        <Button color="primary" radius="full" startContent={<Icon name="plus" className="h-4 w-4" />}>Add</Button>
      </PageHead>
      <Tabs aria-label="Investments" radius="full" className="mb-3">
        <Tab key="road" title="Roadmap">
          <Card shadow="md" radius="lg"><CardBody className="gap-1 p-3">
            {[["Fixed deposit", "Done, October", 5000, "Completed", "success"], ["Stocks and shares ISA", "Planned for March", 3000, "Planned", "primary"]].map(([n, s, a, st, c]) => (
              <div key={n} className="flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-default-100"><Avatar size="sm" name={n.slice(0, 2)} /><div className="flex-1"><p className="text-sm font-semibold">{n}</p><p className="text-xs text-default-500">{s}</p></div><span className="font-bold">{gbp(a)}</span><Chip size="sm" variant="flat" color={c}>{st}</Chip></div>
            ))}
          </CardBody></Card>
        </Tab>
        <Tab key="pipe" title="Pipeline">
          <Card shadow="md" radius="lg"><CardBody className="gap-1 p-3">
            {[["Land plot", "Priority high", 18000, "warning"], ["Start-up stake", "Priority low", 2500, "default"]].map(([n, s, a, c]) => (
              <div key={n} className="flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-default-100"><Avatar size="sm" name={n.slice(0, 2)} /><div className="flex-1"><p className="text-sm font-semibold">{n}</p><p className="text-xs text-default-500">{s}</p></div><span className="font-bold">{gbp(a)}</span><Chip size="sm" variant="flat" color={c}>Idea</Chip></div>
            ))}
          </CardBody></Card>
        </Tab>
        <Tab key="ret" title="Savings returns">
          <Table aria-label="Savings account returns" shadow="md" radius="lg">
            <TableHeader><TableColumn>MONTH</TableColumn><TableColumn>ACCOUNT</TableColumn><TableColumn align="end">INTEREST</TableColumn></TableHeader>
            <TableBody>
              {[["Nov", 21.4], ["Oct", 20.9], ["Sep", 20.1]].map(([m, v]) => (
                <TableRow key={m}><TableCell className="font-semibold">{m}</TableCell><TableCell>Savings account</TableCell><TableCell className="text-right tabular-nums text-success">{gbp(v, 2)}</TableCell></TableRow>
              ))}
            </TableBody>
          </Table>
        </Tab>
      </Tabs>
    </>
  );
}

export function Projects() {
  const [plans, setPlans] = useState(PROJECTS);
  const [kind, setKind] = useState("all");
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [newKind, setNewKind] = useState("Property");
  const [total, setTotal] = useState("");
  const [currency, setCurrency] = useState("GBP");
  const [stages, setStages] = useState("4");

  const setPaid = (name, ri, paid) => setPlans(plans.map((p) => p.name !== name ? p : { ...p, plan: p.plan.map((r, j) => (j === ri ? [r[0], r[1], r[2], paid] : r)) }));
  const shown = plans.filter((p) => kind === "all" || p.kind === kind);
  const valid = name.trim() && Number(total) > 0 && Number(stages) >= 1;

  // Splits the total evenly into stages; dates and amounts are edited on the card later.
  const addProject = () => {
    const count = Math.min(24, Math.floor(Number(stages)));
    const each = Math.round((Number(total) / count) * 100) / 100;
    const plan = Array.from({ length: count }, (_, i) => [`Stage ${i + 1}`, "Date to set", each, false]);
    setPlans((cur) => [...cur, { name: name.trim(), kind: newKind, total: Number(total), currency, plan }]);
    setName(""); setTotal(""); setStages("4"); setAdding(false);
  };

  return (
    <>
      <PageHead title="Property and projects" sub="Anything you pay for in stages: a property, a build, a big purchase, a course. Tick each payment as you make it.">
        <Button color="primary" radius="full" onPress={() => setAdding(true)} startContent={<Icon name="plus" className="h-4 w-4" />}>New project</Button>
      </PageHead>
      <Tabs aria-label="Project type" radius="full" selectedKey={kind} onSelectionChange={setKind} className="mb-4 max-w-full" classNames={{ tabList: "flex-nowrap overflow-x-auto", base: "max-w-full" }}>
        {[<Tab key="all" title="All" />, ...PROJECT_KINDS.map((k) => <Tab key={k} title={k} />)]}
      </Tabs>
      {shown.length === 0 && <p className="py-10 text-center text-sm text-default-500">No projects of this type yet. Use New project to add one.</p>}
      <div className="grid gap-4 lg:grid-cols-2">
        {shown.map((p) => {
          const paid = p.plan.filter((r) => r[3]).reduce((s, r) => s + r[2], 0);
          const left = p.plan.filter((r) => !r[3]).length;
          return (
            <Card key={p.name} shadow="md" radius="lg">
              <CardHeader className="flex items-start justify-between gap-3 px-5 pt-5">
                <div>
                  <h2 className="text-lg font-bold">{p.name}</h2>
                  <Chip size="sm" variant="flat" color="primary" className="mt-1">{p.kind}</Chip>
                </div>
                <Chip size="sm" variant="flat" color={left === 0 ? "success" : "warning"}>{left === 0 ? "Fully paid" : `${left} left`}</Chip>
              </CardHeader>
              <CardBody className="gap-3 px-5 pb-5">
                <Progress aria-label={`${p.name} paid`} value={(paid / p.total) * 100} color="success" showValueLabel label={`${compact(paid, p.currency)} of ${compact(p.total, p.currency)}`} />
                {p.plan.map(([stage, due, amount, done], ri) => (
                  <div key={stage} className="flex items-center justify-between gap-3 rounded-xl bg-default-50 px-3 py-2">
                    <Checkbox isSelected={done} onValueChange={(v) => setPaid(p.name, ri, v)} size="sm">{stage}</Checkbox>
                    <span className="text-xs text-default-500">{due}</span>
                    <span className="text-sm font-semibold tabular-nums">{compact(amount, p.currency)}</span>
                  </div>
                ))}
              </CardBody>
            </Card>
          );
        })}
      </div>

      <Modal isOpen={adding} onOpenChange={setAdding} placement="center">
        <ModalContent>
          {(close) => (
            <>
              <ModalHeader>New project</ModalHeader>
              <ModalBody>
                <Input label="Name" placeholder="Kitchen extension, new car, course fees" value={name} onValueChange={setName} autoFocus />
                <Select label="Type" selectedKeys={[newKind]} onSelectionChange={(k) => setNewKind([...k][0] ?? newKind)}>
                  {PROJECT_KINDS.map((k) => <SelectItem key={k}>{k}</SelectItem>)}
                </Select>
                <div className="grid grid-cols-3 gap-3">
                  <Input className="col-span-2" label="Total cost" value={total} onValueChange={setTotal} inputMode="decimal" />
                  <Select label="Currency" selectedKeys={[currency]} onSelectionChange={(k) => setCurrency([...k][0] ?? currency)}>
                    {["GBP", "USD", "EUR", "KES", "NGN"].map((c) => <SelectItem key={c}>{c}</SelectItem>)}
                  </Select>
                </div>
                <Input label="Number of payments" description="The total is split evenly. You can change each amount and date afterwards." value={stages} onValueChange={setStages} inputMode="numeric" />
              </ModalBody>
              <ModalFooter>
                <Button radius="full" variant="flat" onPress={close}>Cancel</Button>
                <Button radius="full" color="primary" isDisabled={!valid} onPress={addProject}>Add project</Button>
              </ModalFooter>
            </>
          )}
        </ModalContent>
      </Modal>
    </>
  );
}

export function Fees() {
  const { list: FEES, update, remove: removeFee } = useManaged("fees");
  const [adding, setAdding] = useState(false);
  const [paying, setPaying] = useState(null);
  const [viewing, setViewing] = useState(null);
  const viewed = FEES[viewing];
  return (
    <>
      <PageHead title="Fees" sub="School and other fees, per person, in the currency they are paid in.">
        <Button color="primary" radius="full" onPress={() => setAdding(true)} startContent={<Icon name="plus" className="h-4 w-4" />}>New fee</Button>
      </PageHead>
      <div className="grid gap-4 md:grid-cols-3">
        {FEES.map((f, i) => (
          <Card key={f.child + i} as="div" isPressable disableRipple shadow="md" radius="lg" className="transition-transform hover:-translate-y-0.5"
            aria-label={`${f.child} fee details`} onPress={() => setViewing(i)}>
            <CardBody className="gap-3 p-5">
              <div className="flex items-center gap-3"><Avatar name={f.child.slice(0, 2)} /><h2 className="text-lg font-bold">{f.child}</h2></div>
              <Progress aria-label={`${f.child} fees paid`} value={(f.paid / f.total) * 100} color={f.paid >= f.total ? "success" : "primary"} />
              <div className="flex justify-between text-sm"><span className="text-default-500">Paid</span><strong>{compact(f.paid, f.currency)}</strong></div>
              <div className="flex justify-between text-sm"><span className="text-default-500">Remaining</span><strong>{f.total - f.paid > 0 ? compact(f.total - f.paid, f.currency) : "Nothing owed"}</strong></div>
              <p className="text-xs text-default-500">{f.payments.length} {f.payments.length === 1 ? "payment" : "payments"}, tap for history</p>
              {/* The card is pressable; presses on these inner buttons do not reach it, so they act alone. */}
              <div className="flex gap-2">
                <Button size="sm" variant="flat" color="primary" radius="full" isDisabled={f.paid >= f.total} onPress={() => setPaying(i)}>Log a payment</Button>
                <Button size="sm" variant="light" color="danger" radius="full" onPress={() => removeFee(i)}>Remove</Button>
              </div>
            </CardBody>
          </Card>
        ))}
      </div>
      <NewFeeModal isOpen={adding} onOpenChange={setAdding} />
      <AmountModal title={`Log a payment for ${FEES[paying]?.child ?? ""}`} label={`Amount (${FEES[paying]?.currency ?? ""})`} isOpen={paying !== null}
        onOpenChange={(o) => !o && setPaying(null)} onSave={(n) => update(paying, withPayment(FEES[paying], n))} />
      <Modal isOpen={viewed !== undefined} onOpenChange={(o) => !o && setViewing(null)} placement="center" scrollBehavior="inside">
        <ModalContent>
          {(close) => viewed && (
            <>
              <ModalHeader className="gap-3"><Avatar name={viewed.child.slice(0, 2)} />{viewed.child}, fee payments</ModalHeader>
              <ModalBody>
                <Progress aria-label={`${viewed.child} fees paid`} value={(viewed.paid / viewed.total) * 100} color={viewed.paid >= viewed.total ? "success" : "primary"} />
                <div className="grid grid-cols-3 gap-2 text-sm">
                  <div><p className="text-default-500">Total</p><strong>{compact(viewed.total, viewed.currency)}</strong></div>
                  <div><p className="text-default-500">Paid</p><strong>{compact(viewed.paid, viewed.currency)}</strong></div>
                  <div><p className="text-default-500">Remaining</p><strong>{viewed.total - viewed.paid > 0 ? compact(viewed.total - viewed.paid, viewed.currency) : "Nothing owed"}</strong></div>
                </div>
                <h3 className="mt-2 text-sm font-bold">Payment history</h3>
                {viewed.payments.length === 0 && <p className="text-sm text-default-500">No payments yet.</p>}
                <ul className="flex flex-col gap-1">
                  {[...viewed.payments].reverse().map((p, k) => (
                    <li key={k} className="flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-default-100">
                      <span className="w-14 text-sm text-default-500">{p.date}</span>
                      <span className="flex-1 text-sm">{p.note || "Payment"}</span>
                      <strong className="tabular-nums">{viewed.currency} {p.amount.toLocaleString("en-GB")}</strong>
                    </li>
                  ))}
                </ul>
              </ModalBody>
              <ModalFooter>
                <Button radius="full" variant="flat" onPress={close}>Close</Button>
                <Button radius="full" color="primary" isDisabled={viewed.paid >= viewed.total} onPress={() => { setPaying(viewing); close(); }}>Log a payment</Button>
              </ModalFooter>
            </>
          )}
        </ModalContent>
      </Modal>
    </>
  );
}
