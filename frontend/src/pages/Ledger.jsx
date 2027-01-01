import { useEffect, useState } from "react";
import {
  Button, Card, CardBody, Chip, Select, SelectItem, Table, TableBody, TableCell, TableColumn, TableHeader, TableRow,
} from "@heroui/react";
import { currency, get, signedMoney } from "../api";
import { useAuth } from "../auth";
import { fiscalYearOf, yearLabel } from "./features/shared";
import { AppLink, ErrorNote, Loading, PageHead } from "../components/ui";

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"];

const DASH = <span className="text-default-400">-</span>;
const tone = (n) => (n < 0 ? "text-danger" : "text-success");

// The ledger is derived, not entered: every figure below is aggregated
// server-side from the household's transactions, so this page only reads.
export default function Ledger() {
  const { me } = useAuth();
  const startMonth = me.household?.fiscal_year_start_month || 1;
  const [year, setYear] = useState(() => fiscalYearOf(startMonth));
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    setError("");
    get("/api/ledger/", { year })
      .then((d) => alive && setData(d))
      .catch((e) => alive && setError(e.message));
    return () => { alive = false; };
  }, [year]);

  if (error && !data) return <ErrorNote message={error} />;
  if (!data) return <Loading label="Loading ledger..." />;

  const pots = data.pots;
  const opening = Number(data.opening_balance ?? 0);
  // Months arrive in financial year order; the total carries from one to the next.
  let running = opening;
  const rows = data.months.map((m) => {
    running += Number(m.entry?.savings ?? 0);
    return { ...m, running };
  });
  const years = [...new Set([year, ...data.years])].sort((a, b) => b - a);

  return (
    <>
      <PageHead title={`Ledger ${yearLabel(year, startMonth)}`}
        sub="Worked out from your transactions and bills. Savings is income minus expenses, and the running total adds each month to what you started the year with. Press a month to see its entries.">
      <Select
        aria-label="Ledger year"
        selectedKeys={[String(year)]}
        onSelectionChange={(keys) => setYear(Number([...keys][0]))}
        className="w-28"
        size="sm"
        variant="bordered"
      >
        {/* HeroUI's Select trigger renders the selected item's label only
            when the child is a string; a numeric child leaves the closed
            trigger blank. */}
        {years.map((y) => (
          <SelectItem key={String(y)}>{String(y)}</SelectItem>
        ))}
      </Select>
      <Button size="sm" variant="bordered" isIconOnly radius="full"
        aria-label="Previous year" onPress={() => setYear(year - 1)}>
        &larr;
      </Button>
      <Button size="sm" variant="bordered" isIconOnly radius="full"
        aria-label="Next year" onPress={() => setYear(year + 1)}>
        &rarr;
      </Button>
      <Button as="a" href={`/api/export/ledger.csv?year=${year}`} download size="sm" variant="flat" radius="full">
        Download spreadsheet
      </Button>
      </PageHead>

      <ErrorNote message={error} />

      <Card shadow="md" radius="lg">
        <CardBody className="p-3">
          <div className="overflow-x-auto">
            <Table aria-label={`Ledger ${yearLabel(year, startMonth)}`} removeWrapper isCompact>
              <TableHeader>
                {["Month", "Income", "Expenses", "Savings", "Running total", ...pots.map((p) => p.name)].map((title, i) => (
                  <TableColumn key={i} align={i ? "end" : "start"}>{title}</TableColumn>
                ))}
              </TableHeader>
              <TableBody>
                {[
                  <TableRow key="opening">
                    {["Opening balance", "", "", "",
                      <span className={opening < 0 ? "text-danger" : undefined}>{currency(opening)}</span>,
                      ...pots.map(() => "")].map((cell, i) => <TableCell key={i} className="whitespace-nowrap">{cell}</TableCell>)}
                  </TableRow>,
                  ...rows.map(({ number, year: calendarYear, entry, is_current, running: total }) => {
                    const savings = entry ? Number(entry.savings) : 0;
                    const rowYear = calendarYear ?? year;
                    const month = `${rowYear}-${String(number).padStart(2, "0")}`;
                    const cells = [
                      <>
                        <AppLink to={`/transactions?month=${month}`}>
                          {MONTH_NAMES[number - 1]}{rowYear !== year ? ` ${rowYear}` : ""}
                        </AppLink>
                        {is_current ? <Chip size="sm" variant="flat" color="primary" className="ml-1.5">now</Chip> : null}
                      </>,
                      entry ? currency(entry.joint_income) : DASH,
                      entry ? currency(entry.expenses) : DASH,
                      entry ? <span className={tone(savings)}>{currency(savings)}</span> : DASH,
                      entry ? <span className={total < 0 ? "text-danger" : undefined}>{currency(total)}</span> : DASH,
                      ...pots.map((p) => {
                        const move = data.pot_rows[`${p.id}:${month}`];
                        return move !== undefined ? <span className={tone(Number(move))}>{signedMoney(move)}</span> : DASH;
                      }),
                    ];
                    return (
                      <TableRow key={number} className={is_current ? "bg-default-100" : undefined}>
                        {cells.map((cell, i) => <TableCell key={i} className="whitespace-nowrap tabular-nums">{cell}</TableCell>)}
                      </TableRow>
                    );
                  }),
                ]}
              </TableBody>
            </Table>
          </div>
        </CardBody>
      </Card>
    </>
  );
}