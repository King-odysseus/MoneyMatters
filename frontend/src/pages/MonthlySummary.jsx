// One month on a page, to print or save as PDF and go through together.
import { useEffect, useState } from "react";
import { Button, Card, CardBody, Input } from "@heroui/react";
import { currency, formatDate, signedMoney } from "../api";
import { ErrorNote, Loading, PageHead, Stat, StatRow, useLoad } from "../components/ui";

function Rows({ title, rows, empty }) {
  return (
    <Card shadow="md" radius="lg" className="break-inside-avoid">
      <CardBody className="gap-1 p-5">
        <h2 className="mb-1 text-lg font-bold">{title}</h2>
        {rows.length === 0 && <p className="text-sm text-default-500">{empty}</p>}
        {rows.map(([name, detail, value], i) => (
          <div key={i} className="flex justify-between gap-3 text-sm">
            <span className="min-w-0">
              <span className="font-semibold">{name}</span>
              {detail && <span className="text-default-500"> {detail}</span>}
            </span>
            <span className="whitespace-nowrap tabular-nums">{value}</span>
          </div>
        ))}
      </CardBody>
    </Card>
  );
}

export default function MonthlySummary() {
  const [month, setMonth] = useState("");
  const { data, error, reload } = useLoad(`/api/monthly-summary/${month ? `?month=${month}` : ""}`);
  // Paper is white, so a dark screen prints in the light colours.
  useEffect(() => {
    let wasDark = false;
    const before = () => {
      wasDark = document.documentElement.classList.contains("dark");
      document.documentElement.classList.remove("dark");
    };
    const after = () => { if (wasDark) document.documentElement.classList.add("dark"); };
    window.addEventListener("beforeprint", before);
    window.addEventListener("afterprint", after);
    return () => {
      window.removeEventListener("beforeprint", before);
      window.removeEventListener("afterprint", after);
    };
  }, []);

  const money = (v) => currency(v, data.currency);
  const title = data ? formatDate(`${data.month}-01`, { month: "long", year: "numeric" }) : "";

  return (
    <>
      <PageHead title="Monthly summary" sub={data ? `${data.household}, ${title}` : "One month on a page."}>
        <Input type="month" aria-label="Month" size="sm" className="w-44 print:hidden" value={month || data?.month || ""} onValueChange={setMonth} />
        <Button color="primary" radius="full" className="print:hidden" isDisabled={!data} onPress={() => window.print()}>
          Print or save as PDF
        </Button>
      </PageHead>
      <ErrorNote message={error} onRetry={reload} />
      {!data && !error && <Loading />}
      {data && (
        <div className="flex flex-col gap-4">
          <StatRow cols={4}>
            <Stat label="Money in" value={money(data.income)} />
            <Stat label="Spending and bills" value={money(data.expenses)} />
            <Stat label="Left over" value={signedMoney(data.savings, data.currency)} tone={Number(data.savings) < 0 ? "bad" : "good"} />
            <Stat label="Put into pots" value={signedMoney(data.into_pots, data.currency)} />
          </StatRow>
          <Rows title="By category" empty="No spending this month."
            rows={data.categories.map((c) => [c.category, c.budget ? `budget ${money(c.budget)}` : "", money(c.spent)])} />
          <Rows title="Biggest purchases" empty="No purchases recorded."
            rows={data.biggest.map((b) => [b.name, `${formatDate(b.date)}, ${b.category}`, money(b.amount)])} />
          <Rows title="Bills not marked paid" empty="Every bill is marked paid." rows={data.unpaid.map((u) => [u.name, "", money(u.amount)])} />
          <Rows title="Balances today" empty="No accounts recorded."
            rows={data.accounts.map((a) => [a.name, a.side === "owe" ? "owed" : "", money(a.balance)])} />
        </div>
      )}
    </>
  );
}
