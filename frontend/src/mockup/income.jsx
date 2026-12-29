import React, { useState } from "react";
import {
  Avatar, Button, Card, CardBody, CardHeader, Chip, DatePicker, Input, Modal, ModalBody, ModalContent,
  ModalFooter, ModalHeader, Radio, RadioGroup, Select, SelectItem, Switch, Tab, Table, TableBody,
  TableCell, TableColumn, TableHeader, TableRow, Tabs,
} from "@heroui/react";
import { parseDate } from "@internationalized/date";
import { INCOME_KINDS, INCOME_ONE_OFF, INCOME_SOURCES, MONTHS, gbp } from "./data";
import { Icon, OWNER_COLOR, PageHead, Stat, StatRow } from "./ui";

const THIS_MONTH = 11; // December, the month the sample data stops at

/* Money in works like recurring bills: a source repeats every month and keeps its
   own amount per month, so a pay rise applies from a chosen month and never
   rewrites the months before it. One-off money (a gift, a tax refund) is separate. */
export function Income() {
  const [sources, setSources] = useState(() => INCOME_SOURCES.map((s) => ({ ...s, amounts: [...s.amounts] })));
  const [oneOff, setOneOff] = useState(INCOME_ONE_OFF);
  const [view, setView] = useState("month");
  const [editing, setEditing] = useState(null); // { source, month }
  const [newAmount, setNewAmount] = useState("");
  const [scope, setScope] = useState("coming");

  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [kind, setKind] = useState("Salary");
  const [who, setWho] = useState("Sam");
  const [date, setDate] = useState(parseDate("2026-12-25"));
  const [repeats, setRepeats] = useState(true);

  const monthTotal = (m) => sources.reduce((s, x) => s + x.amounts[m], 0);
  const oneOffTotal = oneOff.reduce((s, x) => s + x.amount, 0);
  const received = sources.filter((s) => s.received).reduce((s, x) => s + x.amounts[THIS_MONTH], 0) + oneOffTotal;
  const expected = monthTotal(THIS_MONTH) + oneOffTotal;
  const yearTotal = MONTHS.reduce((s, _, m) => s + monthTotal(m), 0);
  const valid = Number(amount) > 0;

  const save = () => {
    const value = Number(amount);
    if (!(value > 0)) return;
    const label = name.trim() || kind;
    if (repeats) {
      // From this month on; earlier months stay empty because the source did not exist yet.
      const amounts = MONTHS.map((_, m) => (m >= THIS_MONTH ? value : 0));
      setSources((cur) => [...cur, { name: label, kind, owner: who, day: String(date.day), amounts, received: false }]);
    } else {
      setOneOff((cur) => [{ id: Date.now(), name: label, kind, owner: who, date: "Today", amount: value }, ...cur]);
    }
    setName(""); setAmount("");
  };

  const openEditor = (source, month) => { setEditing({ source, month }); setNewAmount(String(sources[source].amounts[month])); setScope("coming"); };
  const applyEdit = () => {
    const value = Number(newAmount);
    if (!editing || !(value >= 0)) return;
    const last = scope === "one" ? editing.month : 11;
    setSources((cur) => cur.map((s, i) => i !== editing.source ? s : {
      ...s, amounts: s.amounts.map((a, m) => (m >= editing.month && m <= last ? value : a)),
    }));
    setEditing(null);
  };
  const markReceived = (i) => setSources((cur) => cur.map((s, j) => (j === i ? { ...s, received: true } : s)));
  const edited = editing ? sources[editing.source] : null;

  return (
    <>
      <PageHead title="Money in" sub="Salary, benefits and anything else that arrives. Set a regular source once and it repeats each month.">
        <Button as="a" href="#transactions" variant="flat" radius="full">See all entries</Button>
      </PageHead>
      <StatRow>
        <Stat label="Expected this month" value={gbp(expected)} />
        <Stat label="Arrived so far" value={gbp(received)} tone="good" />
        <Stat label="Still to arrive" value={gbp(expected - received)} />
        <Stat label="Expected this year" value={gbp(yearTotal + oneOffTotal)} />
      </StatRow>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="flex flex-col gap-4 lg:col-span-2">
          <Tabs aria-label="View" radius="full" selectedKey={view} onSelectionChange={setView} className="self-start">
            <Tab key="month" title="This month" /><Tab key="year" title="Whole year" />
          </Tabs>

          {view === "month" ? (
            <Card shadow="md" radius="lg">
              <CardHeader className="px-5 pt-5"><h2 className="text-lg font-bold">Regular money in</h2></CardHeader>
              <CardBody className="gap-1 px-3 pb-4">
                {sources.length === 0 && <p className="px-2 py-6 text-center text-sm text-default-500">No regular money in yet. Add your salary on the right.</p>}
                {sources.map((s, i) => (
                  <div key={`${s.name}-${s.owner}-${i}`} className="flex flex-wrap items-center gap-3 rounded-xl px-2 py-2 hover:bg-default-100">
                    <Avatar size="sm" name={s.name.slice(0, 2)} />
                    <div className="min-w-32 flex-1">
                      <p className="text-sm font-semibold">{s.name}</p>
                      <p className="text-xs text-default-500">{s.kind}, arrives on the {s.day}{["1", "21", "31"].includes(s.day) ? "st" : ["2", "22"].includes(s.day) ? "nd" : ["3", "23"].includes(s.day) ? "rd" : "th"}</p>
                    </div>
                    <Chip size="sm" variant="dot" color={OWNER_COLOR[s.owner]}>{s.owner}</Chip>
                    <button type="button" aria-label={`Change ${s.name} amount for ${s.owner}`} onClick={() => openEditor(i, THIS_MONTH)}
                      className="rounded-full px-2 font-bold tabular-nums hover:bg-primary-50 hover:text-primary">{gbp(s.amounts[THIS_MONTH], 2)}</button>
                    {s.received
                      ? <Chip size="sm" color="success" variant="flat">Arrived</Chip>
                      : <Button size="sm" variant="flat" color="primary" radius="full" onPress={() => markReceived(i)}>Mark arrived</Button>}
                  </div>
                ))}
              </CardBody>
            </Card>
          ) : (
            <Card shadow="md" radius="lg">
              <CardBody className="p-4">
                <p className="mb-3 px-1 text-sm text-default-500">Tap an amount to change it. You choose whether it applies to that month only or to every month after it. Earlier months never change.</p>
                <div className="overflow-x-auto">
                  <Table aria-label="Money in by month" removeWrapper>
                    <TableHeader>
                      {[<TableColumn key="s" className="min-w-36">SOURCE</TableColumn>, ...MONTHS.map((m) => <TableColumn key={m} align="center">{m.toUpperCase()}</TableColumn>)]}
                    </TableHeader>
                    <TableBody>
                      {[...sources.map((s, i) => (
                        <TableRow key={`${s.name}-${s.owner}-${i}`}>
                          {[<TableCell key="n"><p className="font-semibold">{s.name}</p><Chip size="sm" variant="dot" color={OWNER_COLOR[s.owner]}>{s.owner}</Chip></TableCell>,
                            ...MONTHS.map((m, mi) => (
                              <TableCell key={m} className="text-center">
                                <button type="button" aria-label={`Change ${s.name} amount from ${m}`} onClick={() => openEditor(i, mi)}
                                  className={`rounded-full px-2 text-xs tabular-nums hover:bg-primary-50 hover:text-primary ${s.amounts[mi] === 0 ? "text-default-400" : ""}`}>{s.amounts[mi] === 0 ? "-" : s.amounts[mi].toLocaleString("en-GB")}</button>
                              </TableCell>
                            ))]}
                        </TableRow>
                      )),
                      <TableRow key="total">
                        {[<TableCell key="t" className="font-bold">Total</TableCell>, ...MONTHS.map((m, mi) => <TableCell key={m} className="text-center text-xs font-bold tabular-nums">{gbp(monthTotal(mi))}</TableCell>)]}
                      </TableRow>]}
                    </TableBody>
                  </Table>
                </div>
              </CardBody>
            </Card>
          )}

          <Card shadow="md" radius="lg">
            <CardHeader className="px-5 pt-5"><h2 className="text-lg font-bold">One-off money in, December</h2></CardHeader>
            <CardBody className="gap-1 px-3 pb-4">
              {oneOff.length === 0 && <p className="px-2 py-4 text-center text-sm text-default-500">Nothing yet. Use the form and switch off "Repeats every month" to add a gift, a refund or a bonus.</p>}
              {oneOff.map((e) => (
                <div key={e.id} className="flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-default-100">
                  <Avatar size="sm" name={e.name.slice(0, 2)} />
                  <div className="flex-1"><p className="text-sm font-semibold">{e.name}</p><p className="text-xs text-default-500">{e.kind}, {e.owner}, {e.date}</p></div>
                  <span className="font-bold tabular-nums text-success">+{gbp(e.amount, 2)}</span>
                </div>
              ))}
            </CardBody>
          </Card>
        </div>

        <Card shadow="md" radius="lg" className="self-start">
          <CardHeader className="px-5 pt-5"><h2 className="text-lg font-bold">Record money in</h2></CardHeader>
          <CardBody className="gap-4 px-5 pb-5">
            <Input label="Name" placeholder="Salary, child benefit, rent received" value={name} onValueChange={setName} />
            <Input label="Amount" value={amount} onValueChange={setAmount} startContent="£" inputMode="decimal" />
            <Select label="Kind" selectedKeys={[kind]} onSelectionChange={(k) => setKind([...k][0] ?? kind)}>
              {INCOME_KINDS.map((n) => <SelectItem key={n}>{n}</SelectItem>)}
            </Select>
            <Select label="Whose money" selectedKeys={[who]} onSelectionChange={(k) => setWho([...k][0] ?? who)}>
              {["Sam", "Alex", "Joint"].map((n) => <SelectItem key={n}>{n}</SelectItem>)}
            </Select>
            <DatePicker label={repeats ? "First arrives" : "Date"} value={date} onChange={setDate} />
            <Switch isSelected={repeats} onValueChange={setRepeats}>
              <span className="text-sm">Repeats every month</span>
            </Switch>
            <Button color="primary" radius="full" isDisabled={!valid} onPress={save} startContent={<Icon name="plus" className="h-4 w-4" />}>
              {repeats ? "Add regular money in" : "Save one-off"}
            </Button>
          </CardBody>
        </Card>
      </div>

      <Modal isOpen={!!editing} onOpenChange={(open) => !open && setEditing(null)} placement="center">
        <ModalContent>
          {(close) => edited && (
            <>
              <ModalHeader>Change {edited.name} ({edited.owner})</ModalHeader>
              <ModalBody>
                <p className="text-sm text-default-500">Now {gbp(edited.amounts[editing.month], 2)} in {MONTHS[editing.month]}.</p>
                <Input label="New amount" value={newAmount} onValueChange={setNewAmount} startContent="£" inputMode="decimal" autoFocus />
                <RadioGroup label="Apply it to" value={scope} onValueChange={setScope}>
                  <Radio value="coming" description="Use this for a pay rise or a new benefit rate.">This month and all coming months</Radio>
                  <Radio value="one" description="A one-off, like a bonus or unpaid leave.">This month only</Radio>
                </RadioGroup>
                <p className="text-xs text-default-500">{editing.month === 0 ? "Nothing comes before January, so no earlier month is affected." : `January to ${MONTHS[editing.month - 1]} keep the amounts they have now.`}</p>
              </ModalBody>
              <ModalFooter><Button radius="full" variant="flat" onPress={close}>Cancel</Button><Button radius="full" color="primary" onPress={applyEdit}>Apply</Button></ModalFooter>
            </>
          )}
        </ModalContent>
      </Modal>
    </>
  );
}
