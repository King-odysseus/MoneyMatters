import { Link } from "react-router-dom";
import { Card, CardBody } from "@heroui/react";
import { currency, formatDate, signedMoney } from "../api";
import { AreaLines, TONE } from "../components/charts";
import { Empty, ErrorNote, Loading, PageHead, Stat, StatRow, useLoad } from "../components/ui";

// Where each kind of line is edited.
const PAGES = { account: "/accounts", pot: "/pots", "t-bill": "/tbills", investment: "/investments", mortgage: "/mortgage" };

function Side({ title, rows, total, code, emptyText }) {
  return (
    <Card shadow="md" radius="lg">
      <CardBody className="gap-1 p-4">
        <h2 className="px-2 pb-1 text-lg font-bold">{title}</h2>
        {rows.length === 0 && <p className="px-2 text-sm text-default-500">{emptyText}</p>}
        {rows.map((row, i) => (
          <Link key={`${row.kind}-${row.label}-${i}`} to={PAGES[row.kind] || "/networth"}
            className="flex items-center justify-between gap-3 rounded-xl px-2 py-2 text-foreground no-underline hover:bg-default-100">
            <span className="min-w-0 truncate">{row.label}</span>
            <span className="font-semibold tabular-nums">{signedMoney(row.amount, code)}</span>
          </Link>
        ))}
        <div className="mt-2 flex justify-between gap-3 border-t border-default-200 px-2 pt-3 font-bold">
          <span>Total</span>
          <span className="tabular-nums">{signedMoney(total, code)}</span>
        </div>
      </CardBody>
    </Card>
  );
}

export default function NetWorth() {
  const { data, error, reload } = useLoad("/api/net-worth/");

  return (
    <>
      <PageHead title="Net worth" sub="Everything you own, less everything you owe, as it stands today." />
      <ErrorNote message={error} onRetry={reload} />
      {!data && !error && <Loading label="Adding it all up..." />}
      {data && (data.assets.length === 0 && data.debts.length === 0 ? (
        <Empty title="Nothing to add up yet">
          Add accounts, pots, investments or a mortgage and your net worth appears here.
        </Empty>
      ) : (
        <>
          <StatRow cols={3}>
            <Stat label="You own" value={currency(data.total_assets, data.currency)} tone="good" />
            <Stat label="You owe" value={currency(data.total_debts, data.currency)} tone="bad" />
            <Stat hero label="Net worth" value={signedMoney(data.net, data.currency)} />
          </StatRow>
          <div className="grid gap-4 md:grid-cols-2">
            <Side title="Assets" rows={data.assets} total={data.total_assets} code={data.currency} emptyText="No assets recorded." />
            <Side title="Debts" rows={data.debts} total={data.total_debts} code={data.currency} emptyText="No debts recorded." />
          </div>
          <Card shadow="md" radius="lg" className="mt-4">
            <CardBody className="gap-3 p-5">
              <h2 className="text-lg font-bold">Over time</h2>
              {data.history.length > 1 ? (
                <AreaLines
                  labels={data.history.map((h) => formatDate(`${h.month}-01`, { month: "short", year: "2-digit" }))}
                  series={[{ name: "Net worth", color: TONE.primary, values: data.history.map((h) => Number(h.net)) }]}
                  format={(v) => currency(v, data.currency)}
                />
              ) : (
                <p className="text-sm text-default-500">
                  The chart starts once two months have been recorded. A figure is noted each month you open this page.
                </p>
              )}
            </CardBody>
          </Card>
        </>
      ))}
    </>
  );
}
