import { useState } from "react";
import {
  Button, Card, CardBody, Select, SelectItem, Table, TableBody, TableCell, TableColumn, TableHeader, TableRow,
} from "@heroui/react";
import { currency, currentFinancialYear, formatDate, signedMoney } from "../api";
import { useAuth } from "../auth";
import { AreaLines, TONE } from "../components/charts";
import { Empty, ErrorNote, Loading, PageHead, Stat, StatRow, useLoad } from "../components/ui";

const YEARS_OFFERED = 8;

// Saves the month table as a spreadsheet file.
function download(data) {
  const lines = [["Year", "Month", "Money in", "Spending", "Saved"],
    ...data.months.map((m) => [m.year, m.number, m.income, m.expenses, m.savings])];
  const url = URL.createObjectURL(new Blob([lines.map((l) => l.join(",")).join("\r\n")], { type: "text/csv" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `report-${data.year}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

function MonthView({ months }) {
  const [key, setKey] = useState("");
  const summary = useLoad(`/api/budgets/summary/?month=${key || months[0]}`);
  const code = summary.data?.currency;
  return (
    <Card shadow="md" radius="lg">
      <CardBody className="gap-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold">One month by category</h2>
          <Select aria-label="Month" size="sm" className="w-48" disallowEmptySelection selectedKeys={[key || months[0]]}
            onSelectionChange={(keys) => setKey([...keys][0])}>
            {months.map((m) => (
              <SelectItem key={m}>{formatDate(`${m}-01`, { month: "long", year: "numeric" })}</SelectItem>
            ))}
          </Select>
        </div>
        <ErrorNote message={summary.error} />
        {summary.data?.categories.every((c) => !Number(c.total)) && (
          <p className="text-sm text-default-500">No spending that month.</p>
        )}
        {summary.data?.categories.filter((c) => Number(c.total)).map((c) => (
          <div key={c.category} className="flex justify-between gap-3 text-sm">
            <span className="font-semibold">{c.category}</span>
            <span className="tabular-nums">{currency(c.total, code)}</span>
          </div>
        ))}
      </CardBody>
    </Card>
  );
}

// `upIsGood` decides the colour: more income is good news, more spending is not.
function Change({ now, before, code, upIsGood = true, than }) {
  // Rounded to pennies so float dust never reads as a change.
  const diff = Math.round((Number(now) - Number(before)) * 100) / 100;
  if (diff === 0) return <span className="text-default-500">same as {than}</span>;
  const good = diff > 0 === upIsGood;
  return (
    <span className={good ? "text-success" : "text-danger"}>
      {currency(Math.abs(diff), code)} {diff > 0 ? "more" : "less"} than {than}
    </span>
  );
}

export default function Reports() {
  const { me } = useAuth();
  const startMonth = me.household?.fiscal_year_start_month || 1;
  const thisYear = currentFinancialYear(startMonth);
  const [year, setYear] = useState(thisYear);
  const { data, error, reload } = useLoad(`/api/reports/?year=${year}`);
  const yearLabel = (y) => (startMonth === 1 ? String(y) : `${y}/${String((y + 1) % 100).padStart(2, "0")}`);

  const picker = (
    <Select aria-label="Year" className="w-36" disallowEmptySelection selectedKeys={[String(year)]}
      onSelectionChange={(keys) => setYear(Number([...keys][0]))}>
      {Array.from({ length: YEARS_OFFERED }, (_, i) => thisYear - i).map((y) => (
        <SelectItem key={String(y)} textValue={yearLabel(y)}>{yearLabel(y)}</SelectItem>
      ))}
    </Select>
  );

  let content = null;
  if (data) {
    const code = data.currency;
    const money = (v) => currency(v, code);
    const sum = (key) => data.months.reduce((total, m) => total + Number(m[key] || 0), 0);
    const totals = {
      income: sum("income"), expenses: sum("expenses"), savings: sum("savings"),
      // A year still running is compared with the same stretch of the one before.
      previousIncome: data.to_date ? Number(data.to_date.previous_income) : sum("previous_income"),
      previousExpenses: data.to_date ? Number(data.to_date.previous_expenses) : sum("previous_expenses"),
    };
    const than = data.to_date ? "by this time last year" : "the year before";
    const nothing = !totals.income && !totals.expenses && !totals.previousIncome && !totals.previousExpenses;
    const monthName = (m, month = "short") => formatDate(`${m.year}-${String(m.number).padStart(2, "0")}-01`, { month });
    const biggest = Math.max(1, ...data.categories.map((c) => Math.max(Number(c.total), Number(c.previous))));

    content = nothing ? (
      <Empty title={`Nothing recorded for ${yearLabel(year)}`}>
        Add transactions, or pick another year, to see a report.
      </Empty>
    ) : (
      <div className="flex flex-col gap-4">
        <StatRow cols={3}>
          <Stat label="Money in" value={money(totals.income)}
            hint={<Change than={than} now={totals.income} before={totals.previousIncome} code={code} />} />
          <Stat label="Spending" value={money(totals.expenses)}
            hint={<Change than={than} now={totals.expenses} before={totals.previousExpenses} code={code} upIsGood={false} />} />
          <Stat label="Saved" value={signedMoney(totals.savings, code)} tone={totals.savings < 0 ? "bad" : "good"}
            hint={<Change than={than} now={totals.savings} before={totals.previousIncome - totals.previousExpenses} code={code} />} />
        </StatRow>

        <Card shadow="md" radius="lg">
          <CardBody className="gap-3 p-5">
            <h2 className="text-lg font-bold">Spending, this year and the year before</h2>
            <AreaLines
              labels={data.months.map((m) => monthName(m))}
              series={[
                { name: yearLabel(year), color: TONE.primary, values: data.months.map((m) => Number(m.expenses)) },
                { name: yearLabel(year - 1), color: TONE.warning, fill: false, values: data.months.map((m) => Number(m.previous_expenses)) },
              ]}
              format={money}
            />
          </CardBody>
        </Card>

        <Table aria-label="Month by month" shadow="md" radius="lg" classNames={{ base: "overflow-x-auto" }}>
          <TableHeader>
            <TableColumn>MONTH</TableColumn>
            <TableColumn align="end">MONEY IN</TableColumn>
            <TableColumn align="end">YEAR BEFORE</TableColumn>
            <TableColumn align="end">SPENDING</TableColumn>
            <TableColumn align="end">YEAR BEFORE</TableColumn>
            <TableColumn align="end">SAVED</TableColumn>
          </TableHeader>
          <TableBody>
            {data.months.map((m) => (
              <TableRow key={`${m.year}-${m.number}`}>
                <TableCell className="font-semibold">{monthName(m, "long")}</TableCell>
                <TableCell className="text-right tabular-nums">{money(m.income)}</TableCell>
                <TableCell className="text-right tabular-nums text-default-500">{money(m.previous_income)}</TableCell>
                <TableCell className="text-right tabular-nums">{money(m.expenses)}</TableCell>
                <TableCell className="text-right tabular-nums text-default-500">{money(m.previous_expenses)}</TableCell>
                <TableCell className={`text-right font-bold tabular-nums ${Number(m.savings) < 0 ? "text-danger" : ""}`}>
                  {signedMoney(m.savings, code)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>

        <MonthView key={year} months={data.months.map((m) => `${m.year}-${String(m.number).padStart(2, "0")}`)} />

        <div className="grid gap-4 lg:grid-cols-2">
          <Card shadow="md" radius="lg">
            <CardBody className="gap-3 p-5">
              <h2 className="text-lg font-bold">By category</h2>
              {data.categories.length === 0 && <p className="text-sm text-default-500">No spending recorded.</p>}
              {data.categories.map((c) => (
                <div key={c.category}>
                  <div className="flex justify-between gap-3 text-sm">
                    <span className="min-w-0 truncate font-semibold">{c.category}</span>
                    <span className="tabular-nums">{money(c.total)}</span>
                  </div>
                  <div className="my-1 h-2 rounded-full bg-default-100">
                    <div className="h-2 rounded-full bg-primary"
                      style={{ width: `${Math.max(0, Number(c.total) / biggest) * 100}%` }} />
                  </div>
                  <p className="text-xs text-default-500">Year before: {money(c.previous)}</p>
                </div>
              ))}
            </CardBody>
          </Card>

          <Card shadow="md" radius="lg">
            <CardBody className="gap-2 p-5">
              <h2 className="text-lg font-bold">By person</h2>
              {data.people.length === 0 && <p className="text-sm text-default-500">Nothing recorded for anyone yet.</p>}
              {data.people.map((p) => (
                <div key={p.name} className="flex flex-wrap items-center justify-between gap-2 rounded-xl px-2 py-2 hover:bg-default-100">
                  <span className="min-w-0 flex-1 truncate font-semibold">{p.name}</span>
                  <span className="text-sm text-success tabular-nums">In {money(p.income)}</span>
                  <span className="text-sm tabular-nums">Out {money(p.expenses)}</span>
                </div>
              ))}
            </CardBody>
          </Card>
        </div>
      </div>
    );
  }

  return (
    <>
      <PageHead title="Reports" sub="How this year compares with the one before.">
        {picker}
        <Button variant="flat" radius="full" isDisabled={!data} onPress={() => download(data)}>Download</Button>
      </PageHead>
      <ErrorNote message={error} onRetry={reload} />
      {!data && !error && <Loading label="Building your report..." />}
      {content}
    </>
  );
}
