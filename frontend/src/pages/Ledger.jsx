import { useEffect, useState } from "react";
import { Button, Select, SelectItem } from "@heroui/react";
import { Link } from "react-router-dom";
import { currency, get, signedMoney } from "../api";
import { useAuth } from "../auth";
import { fiscalYearOf, yearLabel } from "./features/shared";

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"];

const DASH = <span className="note-inline">-</span>;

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

  if (error && !data) return <div className="auth-error" role="alert">{error}</div>;
  if (!data) return <div className="note">Loading ledger...</div>;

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
      <div className="page-head">
        <div>
          <h1>Ledger {yearLabel(year, startMonth)}</h1>
          <p className="sub">
            Worked out from your transactions and bills. Savings is income minus expenses, and the running total
            adds each month to what you started the year with. Press a month to see its entries.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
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
        </div>
      </div>

      {error && <div className="auth-error" role="alert">{error}</div>}

      <div className="card">
        <div className="table-scroll">
          <table className="ledger-table">
            <thead>
              <tr>
                <th>Month</th>
                <th>Income</th>
                <th>Expenses</th>
                <th>Savings</th>
                <th>Running total</th>
                {pots.map((p) => <th key={p.id}>{p.name}</th>)}
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Opening balance</td>
                <td />
                <td />
                <td />
                <td className={opening < 0 ? "negative" : undefined}>{currency(opening)}</td>
                {pots.map((p) => <td key={p.id} />)}
              </tr>
              {rows.map(({ number, year: calendarYear, entry, is_current, running: total }) => {
                const savings = entry ? Number(entry.savings) : 0;
                const rowYear = calendarYear ?? year;
                return (
                  <tr key={number} className={is_current ? "current-month" : undefined}>
                    <td>
                      <Link to={`/transactions?month=${rowYear}-${String(number).padStart(2, "0")}`}>
                        {MONTH_NAMES[number - 1]}{rowYear !== year ? ` ${rowYear}` : ""}
                      </Link>
                      {is_current ? <span className="badge bronze ml-1.5">now</span> : null}
                    </td>
                    <td>{entry ? currency(entry.joint_income) : DASH}</td>
                    <td>{entry ? currency(entry.expenses) : DASH}</td>
                    <td className={entry ? (savings < 0 ? "negative" : "positive") : "note-inline"}>
                      {entry ? currency(savings) : DASH}
                    </td>
                    <td className={total < 0 ? "negative" : undefined}>{entry ? currency(total) : DASH}</td>
                    {pots.map((p) => {
                      const move = data.pot_rows[`${p.id}:${rowYear}-${String(number).padStart(2, "0")}`];
                      return (
                        <td key={p.id}>
                          {move !== undefined ? (
                            <span className={Number(move) < 0 ? "negative" : "positive"}>
                              {signedMoney(move)}
                            </span>
                          ) : DASH}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}