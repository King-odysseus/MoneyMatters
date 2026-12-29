import React, { useMemo, useState } from "react";
import {
  Alert, Button, Card, CardBody, CardHeader, Chip, DatePicker, Input, Modal, ModalBody, ModalContent,
  ModalFooter, ModalHeader, Pagination, Progress, Select, SelectItem, Slider, Tab, Table, TableBody,
  TableCell, TableColumn, TableHeader, TableRow, Tabs,
} from "@heroui/react";
import { parseDate } from "@internationalized/date";
import { MORTGAGE_START, TODAY, buildMortgage, gbp, monthLabel, seedPayments } from "./data";
import { Icon, PageHead, Stat, StatRow } from "./ui";

const STATUS = {
  paid: ["success", "Paid"], extra: ["primary", "Paid extra"], short: ["warning", "Part paid"],
  missed: ["danger", "Not recorded"], upcoming: ["default", "Upcoming"],
};

const longDate = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
let nextId = 100;

/* Dated list editor shared by rate changes and direct-debit changes. */
function ChangeList({ title, help, items, unit, onAdd, onRemove, format }) {
  const [date, setDate] = useState(parseDate("2027-01-01"));
  const [value, setValue] = useState("");
  const valid = Number(value) > 0;
  return (
    <Card shadow="md" radius="lg">
      <CardHeader className="flex-col items-start gap-1 px-5 pt-5"><h2 className="text-lg font-bold">{title}</h2><p className="text-sm text-default-500">{help}</p></CardHeader>
      <CardBody className="gap-3 px-5 pb-5">
        <Table aria-label={title} removeWrapper>
          <TableHeader><TableColumn>EFFECTIVE FROM</TableColumn><TableColumn align="end">{unit.toUpperCase()}</TableColumn><TableColumn align="end">{" "}</TableColumn></TableHeader>
          <TableBody>
            {[...items].sort((a, b) => a.date.localeCompare(b.date)).map((it) => (
              <TableRow key={it.id}>
                <TableCell className="font-semibold">{longDate(it.date)}</TableCell>
                <TableCell className="text-right tabular-nums">{format(it)}</TableCell>
                <TableCell className="text-right">
                  <Button radius="full" size="sm" variant="light" color="danger" isDisabled={items.length < 2} onPress={() => onRemove(it.id)} aria-label={`Remove change from ${longDate(it.date)}`}>Remove</Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <div className="flex flex-wrap items-end gap-2">
          <DatePicker label="From" value={date} onChange={setDate} className="max-w-44" size="sm" />
          <Input label={unit} value={value} onValueChange={setValue} className="max-w-32" size="sm" inputMode="decimal" />
          <Button color="primary" radius="full" isDisabled={!valid || !date} startContent={<Icon name="plus" className="h-4 w-4" />}
            onPress={() => { onAdd({ id: `n${nextId++}`, date: `${date.year}-${String(date.month).padStart(2, "0")}-01`, value: Number(value) }); setValue(""); }}>Add</Button>
        </div>
      </CardBody>
    </Card>
  );
}

export function Mortgage() {
  const [rates, setRates] = useState(MORTGAGE_START.rates);
  const [debits, setDebits] = useState(MORTGAGE_START.debits);
  const [actual, setActual] = useState(seedPayments);
  const [extra, setExtra] = useState(0);
  const [recording, setRecording] = useState(null); // month number being recorded
  const [amount, setAmount] = useState("");
  const [paidOn, setPaidOn] = useState(parseDate("2026-12-25"));
  const [page, setPage] = useState(1);

  const plan = { ...MORTGAGE_START, rates, debits };
  const live = useMemo(() => buildMortgage({ ...plan, actual }), [rates, debits, actual]);
  const whatIf = useMemo(() => buildMortgage({ ...plan, actual, extra }), [rates, debits, actual, extra]);

  const repaidPct = ((MORTGAGE_START.loan - live.balanceToday) / MORTGAGE_START.loan) * 100;
  const equity = MORTGAGE_START.homeValue - live.balanceToday;
  const nextRate = [...rates].sort((a, b) => a.date.localeCompare(b.date)).find((r) => new Date(`${r.date}T00:00:00`) > TODAY);
  const nextMonthStart = new Date(TODAY.getFullYear(), TODAY.getMonth() + 1, 1);
  const logRows = live.rows.filter((r) => r.due <= nextMonthStart).reverse();
  const toRecord = live.rows.filter((r) => r.status === "missed");
  const monthsSaved = live.rows.length - whatIf.rows.length;
  const perPage = 12;

  const openRecord = (row) => { setRecording(row.number); setAmount(String(row.recorded ?? row.scheduled)); };
  const recordRow = recording ? live.rows.find((r) => r.number === recording) : null;
  const save = () => { setActual({ ...actual, [recording]: Number(amount) }); setRecording(null); };
  const clear = () => { const { [recording]: _gone, ...rest } = actual; setActual(rest); setRecording(null); };

  return (
    <>
      <PageHead title="Mortgage" sub="Every monthly payment is recorded here, so today's balance is what you really owe.">
        <Button variant="flat" radius="full">Edit loan details</Button>
        <Button color="primary" radius="full" startContent={<Icon name="plus" className="h-4 w-4" />}
          onPress={() => toRecord.length && openRecord(toRecord[0])} isDisabled={!toRecord.length}>Record a payment</Button>
      </PageHead>

      {live.behindBy > 0 && (
        <Alert color="warning" variant="flat" className="mb-4" title={`${toRecord.length} payment${toRecord.length > 1 ? "s" : ""} not recorded`}
          description={`${gbp(live.behindBy, 2)} of payments are missing, so the balance below includes their interest. Record them to correct it.`}
          endContent={<Button radius="full" size="sm" color="warning" variant="flat" onPress={() => openRecord(toRecord[0])}>Record {monthLabel(toRecord[0].due)}</Button>} />
      )}

      <StatRow>
        <Stat hero label="Left to pay today" value={gbp(live.balanceToday, 2)} hint={`${repaidPct.toFixed(1)}% of the loan repaid`} />
        <Stat label="Monthly payment" value={gbp(live.scheduledNow, 2)} hint={nextRate ? `Rate becomes ${nextRate.rate}% on ${longDate(nextRate.date)}` : "No rate change planned"} />
        <Stat label="Paid off" value={monthLabel(live.payoff)} hint={`${live.rows.length} payments in total`} />
        <Stat label="Interest paid so far" value={gbp(live.interestToDate, 2)} hint={`Of ${gbp(live.paidToDate, 2)} paid to date`} />
      </StatRow>
      <Card shadow="md" radius="lg" className="mb-4">
        <CardBody className="gap-3 p-5 sm:flex-row sm:items-center">
          <Progress aria-label="Loan repaid" className="flex-1" value={repaidPct} color="success" label="Repaid" showValueLabel valueLabel={`${gbp(MORTGAGE_START.loan - live.balanceToday)} of ${gbp(MORTGAGE_START.loan)}`} />
          <div className="flex gap-6 text-sm">
            <div><p className="text-default-500">Deposit paid</p><p className="font-bold tabular-nums">{gbp(MORTGAGE_START.deposit)}</p></div>
            <div><p className="text-default-500">Your share of the home</p><p className="font-bold tabular-nums">{gbp(equity)}</p></div>
          </div>
        </CardBody>
      </Card>

      <Tabs aria-label="Mortgage sections" radius="full" className="mb-3">
        <Tab key="payments" title="Payments">
          <Table aria-label="Monthly payments" shadow="md" radius="lg">
            <TableHeader>
              <TableColumn>MONTH</TableColumn><TableColumn align="end">PLANNED</TableColumn><TableColumn align="end">PAID</TableColumn>
              <TableColumn align="end">INTEREST</TableColumn><TableColumn align="end">PRINCIPAL</TableColumn><TableColumn align="end">BALANCE</TableColumn>
              <TableColumn>STATUS</TableColumn><TableColumn align="end">{" "}</TableColumn>
            </TableHeader>
            <TableBody>
              {logRows.map((r) => (
                <TableRow key={r.number}>
                  <TableCell className="font-semibold">{monthLabel(r.due)}</TableCell>
                  <TableCell className="text-right tabular-nums">{gbp(r.scheduled, 2)}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.recorded != null ? gbp(r.recorded, 2) : "-"}</TableCell>
                  <TableCell className="text-right tabular-nums">{gbp(r.interest, 2)}</TableCell>
                  <TableCell className="text-right tabular-nums">{gbp(r.principal, 2)}</TableCell>
                  <TableCell className="text-right tabular-nums">{gbp(r.balance, 2)}</TableCell>
                  <TableCell><Chip size="sm" variant="flat" color={STATUS[r.status][0]}>{STATUS[r.status][1]}</Chip></TableCell>
                  <TableCell className="text-right"><Button size="sm" variant="flat" color={r.recorded == null ? "primary" : "default"} radius="full" onPress={() => openRecord(r)}>{r.recorded == null ? "Record" : "Edit"}</Button></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Tab>

        <Tab key="plan" title="Rates and payments">
          <div className="grid gap-4 lg:grid-cols-2">
            <ChangeList title="Interest rate changes" help="Add every rate change your lender has told you about, not just one."
              unit="Rate %" items={rates.map((r) => ({ ...r, value: r.rate }))} format={(it) => `${it.value}%`}
              onAdd={(it) => setRates([...rates, { id: it.id, date: it.date, rate: it.value }])} onRemove={(id) => setRates(rates.filter((r) => r.id !== id))} />
            <ChangeList title="Payment (direct debit) changes" help="When the bank starts taking a different amount. With no entry after a rate change, the payment is recalculated for the years left."
              unit="Amount" items={debits.map((d) => ({ ...d, value: d.amount }))} format={(it) => gbp(it.value, 2)}
              onAdd={(it) => setDebits([...debits, { id: it.id, date: it.date, amount: it.value }])} onRemove={(id) => setDebits(debits.filter((d) => d.id !== id))} />
          </div>
        </Tab>

        <Tab key="whatif" title="What if we pay more?">
          <Card shadow="md" radius="lg"><CardBody className="gap-5 p-5">
            <Slider label="Extra each month from now on" minValue={0} maxValue={500} step={25} value={extra} onChange={setExtra} getValue={(v) => gbp(v)} color="primary" className="max-w-md" />
            <div className="grid gap-4 sm:grid-cols-3">
              <Stat label="New payoff date" value={monthLabel(whatIf.payoff)} hint={monthsSaved > 0 ? `${monthsSaved} months earlier` : "Same as now"} />
              <Stat label="Interest saved" value={gbp(live.totalInterest - whatIf.totalInterest)} tone="good" />
              <Stat label="Total interest then" value={gbp(whatIf.totalInterest)} />
            </div>
          </CardBody></Card>
        </Tab>

        <Tab key="schedule" title="Full schedule">
          <Table aria-label="Full schedule" shadow="md" radius="lg" bottomContent={
            <div className="flex justify-center"><Pagination page={page} total={Math.ceil(live.rows.length / perPage)} onChange={setPage} showControls radius="full" /></div>}>
            <TableHeader>
              <TableColumn>#</TableColumn><TableColumn>MONTH</TableColumn><TableColumn align="end">RATE</TableColumn><TableColumn align="end">PAYMENT</TableColumn>
              <TableColumn align="end">INTEREST</TableColumn><TableColumn align="end">PRINCIPAL</TableColumn><TableColumn align="end">BALANCE</TableColumn>
            </TableHeader>
            <TableBody>
              {live.rows.slice((page - 1) * perPage, page * perPage).map((r) => (
                <TableRow key={r.number}>
                  <TableCell>{r.number}</TableCell><TableCell className="font-semibold">{monthLabel(r.due)}</TableCell>
                  <TableCell className="text-right">{r.rate}%</TableCell><TableCell className="text-right tabular-nums">{gbp(r.payment, 2)}</TableCell>
                  <TableCell className="text-right tabular-nums">{gbp(r.interest, 2)}</TableCell><TableCell className="text-right tabular-nums">{gbp(r.principal, 2)}</TableCell>
                  <TableCell className="text-right tabular-nums">{gbp(r.balance, 2)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Tab>
      </Tabs>

      <Modal isOpen={!!recordRow} onOpenChange={(open) => !open && setRecording(null)} placement="center">
        <ModalContent>
          {(close) => recordRow && (
            <>
              <ModalHeader>Payment for {monthLabel(recordRow.due)}</ModalHeader>
              <ModalBody>
                <Select label="Month" selectedKeys={[String(recording)]} onSelectionChange={(k) => { const n = Number([...k][0]); const row = live.rows.find((r) => r.number === n); if (row) openRecord(row); }}>
                  {live.rows.filter((r) => r.due <= nextMonthStart).reverse().map((r) => <SelectItem key={String(r.number)}>{monthLabel(r.due)}</SelectItem>)}
                </Select>
                <Input label="Amount paid" value={amount} onValueChange={setAmount} startContent="£" inputMode="decimal" description={`Planned payment is ${gbp(recordRow.scheduled, 2)}. Paying more counts as an overpayment.`} autoFocus />
                <DatePicker label="Date it left the account" value={paidOn} onChange={setPaidOn} />
                <div className="rounded-2xl bg-default-100 p-3 text-sm">
                  Interest this month is <strong>{gbp(recordRow.interest, 2)}</strong>; the rest of the payment reduces what you owe.
                </div>
              </ModalBody>
              <ModalFooter>
                {recordRow.recorded != null && <Button radius="full" color="danger" variant="light" onPress={clear} className="mr-auto">Remove record</Button>}
                <Button radius="full" variant="flat" onPress={close}>Cancel</Button>
                <Button radius="full" color="primary" isDisabled={!(Number(amount) >= 0) || amount === ""} onPress={save}>Save payment</Button>
              </ModalFooter>
            </>
          )}
        </ModalContent>
      </Modal>
    </>
  );
}
