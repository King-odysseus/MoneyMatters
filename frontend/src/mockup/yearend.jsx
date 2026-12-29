import React, { useState } from "react";
import {
  Button, Card, CardBody, CardHeader, Checkbox, Chip, Modal, ModalBody, ModalContent, ModalFooter,
  ModalHeader, Switch, Table, TableBody, TableCell, TableColumn, TableHeader, TableRow,
} from "@heroui/react";
import { ACCOUNTS, LEDGER, POTS, gbp } from "./data";
import { Icon, PageHead, Stat, StatRow } from "./ui";

const YEAR = 2026;

// Each check says whether the year is safe to lock. The mortgage one is open on
// purpose: December has no recorded payment in the sample data.
const CHECKS = [
  { key: "months", label: "Every month has income and spending entered", done: true },
  { key: "bills", label: "Recurring bills match what was actually paid", done: true },
  { key: "mortgage", label: "All mortgage payments are recorded", done: false, hint: "December 2026 has no payment yet", href: "#mortgage" },
  { key: "pots", label: "Pot balances match the savings account", done: true },
  { key: "accounts", label: "Account balances match the bank statements", done: true },
];

const CARRY = [
  { key: "bills", label: "Copy recurring bills to the new year", hint: "Amounts stay the same. You can edit them any time." },
  { key: "budgets", label: "Copy budgets to the new year", hint: "Same monthly limits for every category." },
  { key: "pots", label: "Keep pot goals and saved amounts", hint: "Closing pot balances become the opening ones." },
  { key: "challenge", label: "Start a fresh savings challenge", hint: "All 52 weeks are reset to not saved." },
];

const HISTORY = [
  { year: 2025, state: "Closed", saved: "6,420", closed: "31 Dec 2025" },
  { year: 2026, state: "Open", saved: null, closed: "" },
  { year: 2027, state: "Not started", saved: null, closed: "" },
];

export function YearEnd() {
  const [checked, setChecked] = useState(() => Object.fromEntries(CHECKS.map((c) => [c.key, c.done])));
  const [carry, setCarry] = useState({ bills: true, budgets: true, pots: true, challenge: true });
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [closed, setClosed] = useState(false);

  const income = LEDGER.reduce((s, r) => s + r.income, 0);
  const spent = LEDGER.reduce((s, r) => s + r.out, 0);
  const saved = income - spent;
  const allChecked = CHECKS.every((c) => checked[c.key]);
  const openChecks = CHECKS.filter((c) => !checked[c.key]).length;

  const closing = [
    ...ACCOUNTS.own.filter((a) => a.name !== "Home").map((a) => ({ name: a.name, kind: "Account", amount: a.amount })),
    ...POTS.map((p) => ({ name: p.name, kind: "Pot", amount: p.saved })),
  ];

  const confirm = () => { setClosed(true); setConfirmOpen(false); };

  return (
    <>
      <PageHead title="Year close-out" sub={`Finish ${YEAR}, lock it, and open ${YEAR + 1} with the right starting balances.`}>
        <Chip color={closed ? "success" : "primary"} variant="flat">{closed ? `${YEAR} closed` : `${YEAR} is open`}</Chip>
      </PageHead>

      {closed && (
        <Card shadow="md" radius="lg" className="mb-4">
          <CardBody className="flex-row flex-wrap items-center gap-4 p-5">
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-success text-success-foreground"><Icon name="check" className="h-6 w-6" /></span>
            <div className="min-w-0 flex-1">
              <p className="text-lg font-bold">{YEAR} is closed and {YEAR + 1} is open</p>
              <p className="text-sm text-default-500">{YEAR} is now read only. {YEAR + 1} starts with the closing balances below.</p>
            </div>
            <Button as="a" href="#ledger" radius="full" color="primary">Open {YEAR + 1} ledger</Button>
            <Button radius="full" variant="flat">Download {YEAR} backup</Button>
            <Button radius="full" variant="light" onPress={() => setClosed(false)}>Reopen {YEAR}</Button>
          </CardBody>
        </Card>
      )}

      <StatRow>
        <Stat label={`Money in, ${YEAR}`} value={gbp(income)} />
        <Stat label={`Spent, ${YEAR}`} value={gbp(spent)} />
        <Stat label="Saved over the year" value={gbp(saved)} tone={saved >= 0 ? "good" : "bad"} />
        <Stat label="Months recorded" value="12 of 12" />
      </StatRow>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card shadow="md" radius="lg">
          <CardHeader className="flex-col items-start gap-1 px-5 pt-5">
            <h2 className="text-lg font-bold">Before you close</h2>
            <p className="text-sm text-default-500">{allChecked ? "Everything is ready." : `${openChecks} thing${openChecks === 1 ? "" : "s"} still to check.`}</p>
          </CardHeader>
          <CardBody className="gap-2 px-5 pb-5">
            {CHECKS.map((c) => (
              <div key={c.key} className="mm-glass-soft flex flex-wrap items-center gap-3 rounded-2xl px-3 py-2.5">
                <Checkbox isSelected={checked[c.key]} isDisabled={closed}
                  onValueChange={(on) => setChecked((cur) => ({ ...cur, [c.key]: on }))}>
                  <span className="text-sm font-medium">{c.label}</span>
                </Checkbox>
                {!checked[c.key] && c.hint && (
                  <span className="ml-auto flex items-center gap-2 text-xs text-warning-600">
                    {c.hint}
                    {c.href && <Button as="a" href={c.href} size="sm" radius="full" variant="flat" color="warning">Fix it</Button>}
                  </span>
                )}
              </div>
            ))}
          </CardBody>
        </Card>

        <Card shadow="md" radius="lg">
          <CardHeader className="flex-col items-start gap-1 px-5 pt-5">
            <h2 className="text-lg font-bold">Carry into {YEAR + 1}</h2>
            <p className="text-sm text-default-500">Choose what the new year starts with.</p>
          </CardHeader>
          <CardBody className="gap-3 px-5 pb-5">
            {CARRY.map((c) => (
              <div key={c.key} className="flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-sm font-semibold">{c.label}</p>
                  <p className="text-xs text-default-500">{c.hint}</p>
                </div>
                <Switch aria-label={c.label} isDisabled={closed} isSelected={carry[c.key]}
                  onValueChange={(on) => setCarry((cur) => ({ ...cur, [c.key]: on }))} />
              </div>
            ))}
          </CardBody>
        </Card>
      </div>

      <Card shadow="md" radius="lg" className="mt-4">
        <CardHeader className="flex-col items-start gap-1 px-5 pt-5">
          <h2 className="text-lg font-bold">Closing balances, {YEAR}</h2>
          <p className="text-sm text-default-500">These become the opening balances for {YEAR + 1}.</p>
        </CardHeader>
        <CardBody className="px-2 pb-3">
          <Table aria-label="Closing balances" removeWrapper>
            <TableHeader>
              <TableColumn>Name</TableColumn>
              <TableColumn>Type</TableColumn>
              <TableColumn align="end">Closing balance</TableColumn>
            </TableHeader>
            <TableBody>
              {closing.map((r) => (
                <TableRow key={`${r.kind}-${r.name}`}>
                  <TableCell className="font-medium">{r.name}</TableCell>
                  <TableCell><Chip size="sm" variant="flat" color={r.kind === "Pot" ? "secondary" : "default"}>{r.kind}</Chip></TableCell>
                  <TableCell className="text-right tabular-nums">{gbp(r.amount)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardBody>
      </Card>

      <Card shadow="md" radius="lg" className="mt-4">
        <CardHeader className="px-5 pt-5"><h2 className="text-lg font-bold">Years</h2></CardHeader>
        <CardBody className="px-2 pb-3">
          <Table aria-label="Years" removeWrapper>
            <TableHeader>
              <TableColumn>Year</TableColumn>
              <TableColumn>Status</TableColumn>
              <TableColumn align="end">Saved</TableColumn>
              <TableColumn>Closed on</TableColumn>
            </TableHeader>
            <TableBody>
              {HISTORY.map((h) => {
                const state = h.year === YEAR ? (closed ? "Closed" : "Open") : h.year === YEAR + 1 ? (closed ? "Open" : "Not started") : h.state;
                const color = state === "Closed" ? "default" : state === "Open" ? "success" : "warning";
                return (
                  <TableRow key={h.year}>
                    <TableCell className="font-medium">{h.year}</TableCell>
                    <TableCell><Chip size="sm" variant="flat" color={color}>{state}</Chip></TableCell>
                    <TableCell className="text-right tabular-nums">
                      {h.year === YEAR ? gbp(saved) : h.saved ? `£${h.saved}` : "-"}
                    </TableCell>
                    <TableCell>{h.year === YEAR && closed ? "Today" : h.closed || "-"}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardBody>
      </Card>

      {!closed && (
        <div className="mt-6 flex flex-wrap items-center justify-end gap-3">
          {!allChecked && <span className="text-sm text-default-500">You can still close with open checks, but it is better to fix them first.</span>}
          <Button radius="full" color="primary" size="lg" onPress={() => setConfirmOpen(true)} endContent={<Icon name="chevron-right" className="h-4 w-4" />}>
            Close {YEAR} and start {YEAR + 1}
          </Button>
        </div>
      )}

      <Modal isOpen={confirmOpen} onOpenChange={setConfirmOpen} backdrop="blur" placement="center">
        <ModalContent>
          {(onClose) => (
            <>
              <ModalHeader>Close {YEAR}?</ModalHeader>
              <ModalBody className="gap-2 text-sm">
                <p>{YEAR} becomes read only. You can reopen it later from this page if you need to fix something.</p>
                <p>{YEAR + 1} opens with {closing.length} closing balances carried over{allChecked ? "." : `, and ${openChecks} check${openChecks === 1 ? " is" : "s are"} still open.`}</p>
              </ModalBody>
              <ModalFooter>
                <Button radius="full" variant="light" onPress={onClose}>Not yet</Button>
                <Button radius="full" color="primary" onPress={confirm}>Close {YEAR}</Button>
              </ModalFooter>
            </>
          )}
        </ModalContent>
      </Modal>
    </>
  );
}
