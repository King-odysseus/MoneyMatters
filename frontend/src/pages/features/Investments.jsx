import { useState } from "react";
import {
  Button, Card, CardBody, Chip, Tab, Table, TableBody, TableCell, TableColumn, TableHeader, TableRow, Tabs,
} from "@heroui/react";
import { currency } from "../../api";
import { PageHead, Stat, StatRow } from "../../components/ui";
import {
  ErrorNote, FormModal, MONTH_LONG, RowActions, SectionTitle, ViewerNote, accountFields, accountValue, num, todayIso,
  useAccounts, useCanWrite, useFeatureRecords,
} from "./shared";

const PHASES = { idea: ["default", "Idea"], planned: ["warning", "Planned"], done: ["success", "Completed"] };
const phaseOf = (record) => (PHASES[record.payload?.phase] ? record.payload.phase : "planned");
const monthName = (key) => (key ? `${MONTH_LONG[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}` : "-");

export function Investments() {
  const canWrite = useCanWrite();
  const investments = useFeatureRecords("investment");
  const returns = useFeatureRecords("return");
  const [tab, setTab] = useState("roadmap");
  const [form, setForm] = useState(null);
  const accounts = useAccounts();

  const list = investments.records ?? [];
  const inPhase = (phase) => list.filter((r) => phaseOf(r) === phase);
  const planned = inPhase("planned").reduce((s, r) => s + num(r.payload?.amount), 0);
  const earned = (returns.records ?? []).reduce((s, r) => s + num(r.payload?.amount), 0);
  const returnRows = [...(returns.records ?? [])].sort((a, b) => String(b.payload?.month).localeCompare(a.payload?.month));

  const editInvestment = (record, phase = "planned") => setForm({
    title: record ? `Edit ${record.payload?.name}` : "Add an investment",
    fields: [
      { key: "name", label: "Name", required: true, placeholder: "Index fund, bond or property" },
      { key: "amount", label: "Amount (optional)", type: "amount" },
      { key: "phase", label: "Stage", type: "select", options: Object.entries(PHASES).map(([k, v]) => [k, v[1]]) },
      { key: "note", label: "Note (optional)" },
    ],
    values: {
      name: record?.payload?.name ?? "", amount: record?.payload?.amount ?? "",
      phase: record ? phaseOf(record) : phase, note: record?.payload?.note ?? "",
    },
    onSubmit: (v) => investments.save(record, { ...record?.payload, ...v, amount: Number(v.amount || 0) }),
  });

  const editReturn = (record) => setForm({
    title: record ? "Edit interest" : "Record interest",
    fields: [
      { key: "name", label: "Savings account", required: true },
      { key: "month", label: "Month", type: "month", required: true },
      { key: "amount", label: "Interest earned", type: "amount", required: true },
      { key: "record", label: "Also record it as income", type: "check" },
      ...accountFields(accounts, "Paid into (optional)"),
    ],
    values: {
      name: record?.payload?.name ?? "", month: record?.payload?.month ?? todayIso().slice(0, 7),
      amount: record?.payload?.amount ?? "",
      record: record ? Boolean(record.payload?.record) : true,
      account_id: record?.payload?.account_id ? String(record.payload.account_id) : "",
    },
    onSubmit: (v) => {
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(v.month)) throw new Error("Enter the month as YYYY-MM.");
      return returns.save(record, { ...v, amount: Number(v.amount), account_id: accountValue(v.account_id) });
    },
  });

  // Changing only the stage is the common action, so it gets its own button.
  const move = async (record, phase) => {
    try {
      await investments.save(record, { ...record.payload, phase });
    } catch (e) {
      investments.setError(e.message);
    }
  };

  const rows = (phase, empty) => {
    if (investments.records === null) return <p className="py-4 text-sm text-default-500">Loading investments...</p>;
    const items = inPhase(phase);
    if (items.length === 0) return <p className="rounded-xl bg-default-50 px-4 py-4 text-sm text-default-500">{empty}</p>;
    return items.map((item) => (
      <div key={item.id} className="flex flex-wrap items-center gap-3 rounded-xl px-2 py-2 hover:bg-default-100">
        <div className="min-w-32 flex-1">
          <p className="text-sm font-semibold">{item.payload?.name}</p>
          <p className="text-xs text-default-500">
            {num(item.payload?.amount) > 0 ? currency(item.payload.amount) : "No amount yet"}
            {item.payload?.note ? `; ${item.payload.note}` : ""}
          </p>
        </div>
        <Chip size="sm" variant="flat" color={PHASES[phase][0]}>{PHASES[phase][1]}</Chip>
        {canWrite && (
          <>
            <Button size="sm" variant="flat" radius="full"
              onPress={() => move(item, phase === "planned" ? "done" : "planned")}>
              {phase === "planned" ? "Mark completed" : "Move to planned"}
            </Button>
            <RowActions label={item.payload?.name} onEdit={() => editInvestment(item)}
              onDelete={() => investments.remove(item, `Remove "${item.payload?.name}"?`)} />
          </>
        )}
      </div>
    ));
  };

  const addButton = (label, onPress) => canWrite && (
    <Button size="sm" color="primary" radius="full" onPress={onPress}>{label}</Button>
  );

  return (
    <>
      <PageHead title="Investments" sub="Plans, ideas and what your savings have earned." />
      <ViewerNote canWrite={canWrite} />

      <StatRow cols={3}>
        <Stat label="Planned value" value={currency(planned)} hint={`${inPhase("planned").length} planned`} />
        <Stat label="Completed" value={String(inPhase("done").length)} tone="good" hint="Investments marked done" />
        <Stat label="Interest recorded" value={currency(earned)} tone="good" hint="From the savings returns tab" />
      </StatRow>

      <ErrorNote message={investments.error || returns.error} />

      <Tabs selectedKey={tab} onSelectionChange={setTab} aria-label="Investment views" radius="full" className="mb-4">
        <Tab key="roadmap" title="Roadmap">
          <Card shadow="md" radius="lg">
            <SectionTitle action={addButton("Add investment", () => editInvestment(null))}>Roadmap</SectionTitle>
            <CardBody className="gap-2 px-5 pb-5">
              <p className="text-xs font-bold uppercase tracking-widest text-default-400">Planned</p>
              {rows("planned", "Nothing planned yet.")}
              <p className="mt-2 text-xs font-bold uppercase tracking-widest text-default-400">Completed</p>
              {rows("done", "Nothing completed yet.")}
            </CardBody>
          </Card>
        </Tab>

        <Tab key="pipeline" title="Ideas">
          <Card shadow="md" radius="lg">
            <SectionTitle hint="Things you are weighing up." action={addButton("Add idea", () => editInvestment(null, "idea"))}>
              Ideas
            </SectionTitle>
            <CardBody className="gap-2 px-5 pb-5">{rows("idea", "No ideas yet.")}</CardBody>
          </Card>
        </Tab>

        <Tab key="returns" title="Savings returns">
          <Card shadow="md" radius="lg">
            <SectionTitle hint="Interest earned by savings accounts, month by month."
              action={addButton("Record interest", () => editReturn(null))}>
              Savings returns
            </SectionTitle>
            <CardBody className="overflow-x-auto px-2 pb-3">
              <Table aria-label="Savings account returns" removeWrapper>
                <TableHeader>
                  <TableColumn>MONTH</TableColumn>
                  <TableColumn>ACCOUNT</TableColumn>
                  <TableColumn align="end">INTEREST</TableColumn>
                  <TableColumn align="end">{" "}</TableColumn>
                </TableHeader>
                <TableBody emptyContent={returns.records === null ? "Loading..." : "No interest recorded yet."}>
                  {returnRows.map((record) => (
                    <TableRow key={record.id}>
                      <TableCell>{monthName(record.payload?.month)}</TableCell>
                      <TableCell className="font-semibold">{record.payload?.name}</TableCell>
                      <TableCell className="text-right tabular-nums">{currency(record.payload?.amount)}</TableCell>
                      <TableCell>
                        {canWrite && (
                          <RowActions label="interest entry" onEdit={() => editReturn(record)}
                            onDelete={() => returns.remove(record, "Remove this interest entry?")} />
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardBody>
          </Card>
        </Tab>
      </Tabs>
      <FormModal form={form} onClose={() => setForm(null)} />
    </>
  );
}
