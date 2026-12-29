import { useEffect, useState } from "react";
import { Button, Select, SelectItem } from "@heroui/react";
import { currency, get, signedMoney } from "../api";

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"];

// The ledger is derived, not entered: every figure below is aggregated
// server-side from the household's transactions, so this page only reads.
export default function Ledger() {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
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

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Ledger {year}</h1>
          <p className="sub">
            Worked out from your transactions: income and expenses per month, savings
            as income minus expenses. Record a transaction and this page updates.
          </p>
        </div>
        <div style={{ display: "flex", gap: "var(--sp-2)", alignItems: "center" }}>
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
            {data.years.map((y) => (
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
                {pots.map((p) => <th key={p.id}>{p.name}</th>)}
              </tr>
            </thead>
            <tbody>
              {data.months.map(({ number, entry, is_current }) => {
                const savings = entry ? Number(entry.savings) : 0;
                return (
                  <tr key={number} className={is_current ? "current-month" : undefined}>
                    <td>{MONTH_NAMES[number - 1]}{is_current ? <span className="badge bronze" style={{ marginLeft: 6 }}>now</span> : null}</td>
                    <td>{entry ? currency(entry.joint_income) : <span className="note-inline">&mdash;</span>}</td>
                    <td>{entry ? currency(entry.expenses) : <span className="note-inline">&mdash;</span>}</td>
                    <td className={entry ? (savings < 0 ? "negative" : "positive") : "note-inline"}>
                      {entry ? currency(savings) : <span className="note-inline">&mdash;</span>}
                    </td>
                    {pots.map((p) => {
                      const move = data.pot_rows[`${p.id}:${year}-${String(number).padStart(2, "0")}`];
                      return (
                        <td key={p.id}>
                          {move !== undefined ? (
                            <span className={Number(move) < 0 ? "negative" : "positive"}>
                              {signedMoney(move)}
                            </span>
                          ) : (
                            <span className="note-inline">&mdash;</span>
                          )}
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