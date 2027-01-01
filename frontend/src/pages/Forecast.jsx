// Where everyday money is heading: regular pay coming in, bills and usual
// spending going out, month by month.
import { useState } from "react";
import { Card, CardBody, Select, SelectItem, Table, TableBody, TableCell, TableColumn, TableHeader, TableRow } from "@heroui/react";
import { currency, formatDate, signedMoney } from "../api";
import { AreaLines, TONE } from "../components/charts";
import { Empty, ErrorNote, Loading, PageHead, Stat, StatRow, useLoad } from "../components/ui";

const monthName = (m, month = "short") =>
  formatDate(`${m.year}-${String(m.month).padStart(2, "0")}-01`, { month, year: "numeric" });

export default function Forecast() {
  const [months, setMonths] = useState("6");
  const { data, error, reload } = useLoad(`/api/forecast/?months=${months}`);
  const money = (v) => signedMoney(v, data.currency);

  return (
    <>
      <PageHead title="Forecast" sub="What your everyday money is likely to be at the end of each month.">
        <Select aria-label="How far ahead" size="sm" className="w-36" disallowEmptySelection selectedKeys={[months]}
          onSelectionChange={(keys) => setMonths([...keys][0])}>
          {["3", "6", "12"].map((n) => <SelectItem key={n}>{`${n} months`}</SelectItem>)}
        </Select>
      </PageHead>
      <ErrorNote message={error} onRetry={reload} />
      {!data && !error && <Loading />}
      {data && !data.source && (
        <Empty title="Add an account first">The forecast starts from what is in your accounts today.</Empty>
      )}
      {data?.source && (
        <div className="flex flex-col gap-4">
          {data.short && (
            <p role="alert" className="rounded-2xl bg-danger/10 px-4 py-3 text-sm font-semibold text-danger">
              On these figures the money runs short in {monthName(data.short, "long")}.
            </p>
          )}
          <StatRow cols={3}>
            <Stat label="Starting from" value={money(data.months[0].start)} hint={`In ${data.source}, not counting pots`} />
            <Stat label={`By the end of ${monthName(data.months.at(-1))}`} value={money(data.months.at(-1).end)}
              tone={Number(data.months.at(-1).end) < 0 ? "bad" : "good"} />
            <Stat label="Usual spending a month" value={currency(data.everyday_average, data.currency)}
              hint="Not counting bills, from the last three months" />
          </StatRow>
          <Card shadow="md" radius="lg">
            <CardBody className="p-5">
              <AreaLines labels={data.months.map((m) => formatDate(`${m.year}-${String(m.month).padStart(2, "0")}-01`, { month: "short" }))} format={money}
                series={[{ name: "Money at the end of the month", color: TONE.primary, values: data.months.map((m) => Number(m.end)) }]} />
            </CardBody>
          </Card>
          <Table aria-label="Forecast by month" shadow="md" radius="lg" classNames={{ base: "overflow-x-auto" }}>
            <TableHeader>
              <TableColumn>MONTH</TableColumn>
              <TableColumn align="end">PAY IN</TableColumn>
              <TableColumn align="end">BILLS</TableColumn>
              <TableColumn align="end">MORTGAGE</TableColumn>
              <TableColumn align="end">SPENDING</TableColumn>
              <TableColumn align="end">LEFT</TableColumn>
            </TableHeader>
            <TableBody>
              {data.months.map((m) => (
                <TableRow key={`${m.year}-${m.month}`}>
                  <TableCell className="whitespace-nowrap">{monthName(m)}</TableCell>
                  {[m.income, m.bills, m.mortgage, m.everyday].map((v, i) => (
                    <TableCell key={i} className="text-right tabular-nums">{currency(v, data.currency)}</TableCell>
                  ))}
                  <TableCell className={`text-right font-bold tabular-nums ${Number(m.end) < 0 ? "text-danger" : ""}`}>{money(m.end)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <p className="text-sm text-default-500">
            Only regular income and recurring bills are counted ahead, so add them all for a truer picture.
          </p>
        </div>
      )}
    </>
  );
}
