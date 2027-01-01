import { useState } from "react";
import {
  Button, Card, CardBody, Checkbox, Chip, Select, SelectItem, Table, TableBody, TableCell, TableColumn,
  TableHeader, TableRow,
} from "@heroui/react";
import { currency, get, post } from "../../api";
import { useAuth } from "../../auth";
import { rememberReturn } from "../../components/BackLinks";
import { AppLink, PageHead, Stat, StatRow } from "../../components/ui";
import {
  ErrorNote, MONTH_LONG, SectionTitle, ViewerNote, fiscalYearOf, num, useCanWrite, useFeatureRecords, useLoad,
  yearLabel,
} from "./shared";
import { confirmDialog } from "../../components/confirm";

const CHECKS = [
  ["Review unpaid bills", "/bills"],
  ["Check recurring bills", "/bills"],
  ["Review pots and goals", "/pots"],
  ["Check transactions against your bank statements", "/transactions"],
  ["Download a backup", "/settings?tab=backup"],
];

export function YearEnd() {
  const canWrite = useCanWrite();
  const { me } = useAuth();
  const isAdmin = me.profile.permission_role === "ADMIN";
  const start = me.household?.fiscal_year_start_month || 1;
  const current = fiscalYearOf(start);
  const [year, setYear] = useState(current);
  const saved = useFeatureRecords("checklist");
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");

  const status = useLoad(() => get(`/api/year-end/${year}/`), year);
  const ledger = useLoad(() => get("/api/ledger/", { year }), year);
  const accounts = useLoad(() => get("/api/account-balances/"));

  // Data for the previously chosen year must not be shown under the new one.
  const info = status.data?.year === year ? status.data : null;
  const totals = ledger.data?.year === year ? ledger.data : null;
  const closed = Boolean(info?.closed);
  const label = yearLabel(year, start);
  // Ticks are saved, so the checking can be spread over several days.
  const checklist = saved.records?.find((r) => r.payload?.year === year);
  const checks = new Set(checklist?.payload?.done ?? []);
  const open = CHECKS.filter(([item]) => !checks.has(item)).length;

  async function tick(item, value) {
    const done = new Set(checks);
    if (value) done.add(item);
    else done.delete(item);
    try {
      await saved.save(checklist, { year, done: [...done] });
    } catch (e) {
      setActionError(e.message);
    }
  }
  const months = totals?.months ?? [];
  const income = months.reduce((s, m) => s + num(m.entry?.joint_income), 0);
  const spent = months.reduce((s, m) => s + num(m.entry?.expenses), 0);
  const span = start === 1
    ? `January to December ${year}`
    : `${MONTH_LONG[start - 1]} ${year} to ${MONTH_LONG[start - 2]} ${year + 1}`;

  async function act(request) {
    setBusy(true);
    setActionError("");
    try {
      await request();
      await status.reload();
    } catch (e) {
      setActionError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function close() {
    const early = year === current ? "This year has not finished yet. " : "";
    if (!(await confirmDialog(`${early}Close ${label}? Nothing dated in it can be added or changed until an admin reopens it.`))) return;
    act(() => post("/api/year-end/close/", { year, carry: {} }));
  }

  async function reopen() {
    if (!(await confirmDialog(`Reopen ${label} so its entries can be changed again?`))) return;
    act(() => post(`/api/year-end/${year}/reopen/`));
  }

  return (
    <>
      <PageHead title="Year close-out" sub={`Check ${label} (${span}), then lock it so it cannot be changed by mistake.`}>
        <Select aria-label="Year" size="sm" className="w-32" disallowEmptySelection selectedKeys={[String(year)]}
          onSelectionChange={(keys) => { setYear(Number([...keys][0])); setActionError(""); }}>
          {[current, current - 1, current - 2].map((y) => (
            <SelectItem key={String(y)}>{yearLabel(y, start)}</SelectItem>
          ))}
        </Select>
        {info && (
          <Chip color={closed ? "success" : "warning"} variant="flat" radius="full">{closed ? "Closed" : "Open"}</Chip>
        )}
      </PageHead>
      <ViewerNote canWrite={canWrite} />
      <ErrorNote message={status.error || ledger.error || accounts.error} />

      <StatRow cols={3}>
        <Stat label={`Money in, ${label}`} value={totals ? currency(income) : "--"} />
        <Stat label={`Spent, ${label}`} value={totals ? currency(spent) : "--"} hint="Spending and bills" />
        <Stat label="Saved over the year" value={totals ? currency(income - spent) : "--"} />
      </StatRow>

      <Card shadow="md" radius="lg">
        <SectionTitle hint="Closing locks the year against changes. Balances carry forward automatically.">
          {closed ? `${label} is closed` : "Before you close"}
        </SectionTitle>
        <CardBody className="gap-2 px-5 pb-5">
          {!info && !status.error && <p className="text-sm text-default-500">Checking...</p>}
          {info && !closed && canWrite && CHECKS.map(([item, link]) => (
            <div key={item} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-default-50 px-3 py-2.5">
              <Checkbox isSelected={checks.has(item)} isDisabled={!saved.records} onValueChange={(v) => tick(item, v)}>
                <span className="text-sm font-medium">{item}</span>
              </Checkbox>
              <AppLink className="text-sm text-primary" to={link}
                onClick={() => rememberReturn("/yearend", "Year close-out")}>Open</AppLink>
            </div>
          ))}
          <div className="flex flex-wrap items-center justify-end gap-3">
            {info && !closed && canWrite && (
              <>
                {open > 0 && <span className="text-sm text-default-500">{open} still to tick.</span>}
                <Button color="primary" radius="full" isDisabled={open > 0} isLoading={busy} onPress={close}>
                  Close {label}
                </Button>
              </>
            )}
            {closed && isAdmin && (
              <Button variant="flat" color="warning" radius="full" isLoading={busy} onPress={reopen}>Reopen {label}</Button>
            )}
            {closed && !isAdmin && <span className="text-sm text-default-500">Only an admin can reopen it.</span>}
          </div>
          <ErrorNote message={actionError} className="mb-0" />
        </CardBody>
      </Card>

      <Card shadow="md" radius="lg" className="mt-4">
        <SectionTitle hint="As they stand today.">Account balances</SectionTitle>
        <CardBody className="px-2 pb-3">
          <Table aria-label="Account balances" removeWrapper>
            <TableHeader>
              <TableColumn>Name</TableColumn>
              <TableColumn>Type</TableColumn>
              <TableColumn align="end">Balance</TableColumn>
            </TableHeader>
            <TableBody emptyContent={accounts.data ? "No accounts recorded." : "Loading..."}>
              {(accounts.data ?? []).map((a) => (
                <TableRow key={a.id}>
                  <TableCell className="font-medium">{a.name}</TableCell>
                  <TableCell>{a.side === "owe" ? "You owe" : "You have"}</TableCell>
                  <TableCell className="text-right tabular-nums">{currency(a.balance)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardBody>
      </Card>

      <Card shadow="md" radius="lg" className="mt-4">
        <SectionTitle>Closed years</SectionTitle>
        <CardBody className="px-2 pb-3">
          <Table aria-label="Closed years" removeWrapper>
            <TableHeader>
              <TableColumn>Year</TableColumn>
              <TableColumn>Closed by</TableColumn>
              <TableColumn>Closed on</TableColumn>
            </TableHeader>
            <TableBody emptyContent="No years closed yet.">
              {(info?.history ?? []).map((row) => (
                <TableRow key={row.year}>
                  <TableCell className="font-medium">{yearLabel(row.year, start)}</TableCell>
                  <TableCell>{row.closed_by ?? "-"}</TableCell>
                  <TableCell>{row.closed_at ? new Date(row.closed_at).toLocaleDateString("en-GB") : "-"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardBody>
      </Card>
    </>
  );
}
