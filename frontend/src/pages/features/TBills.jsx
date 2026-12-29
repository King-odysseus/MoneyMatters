import { useState } from "react";
import {
  Button, Card, CardBody, Tab, Table, TableBody, TableCell, TableColumn, TableHeader, TableRow, Tabs,
} from "@heroui/react";
import { currency, get } from "../../api";
import { PageHead, Stat, StatRow } from "../../components/ui";
import {
  ErrorNote, FormModal, RowActions, SectionTitle, ViewerNote, cleanAmount, isoDate, num, shortDate,
  todayIso, useCanWrite, useFeatureRecords, useLoad, withCurrent,
} from "./shared";

const estimate = (v) => (num(cleanAmount(v.face)) * num(cleanAmount(v.rate)) * num(v.days)) / 36500;

export function TBills() {
  const canWrite = useCanWrite();
  const { records, error, save, remove } = useFeatureRecords("t-bill");
  const currencies = useLoad(() => get("/api/currencies/"));
  const [countryFilter, setCountryFilter] = useState("all");
  const [form, setForm] = useState(null);

  const base = currencies.data?.base_currency;
  const bills = records ?? [];
  const countries = ["all", ...new Set(bills.map((b) => b.payload?.country).filter(Boolean))];
  // The last bill of a country can be deleted while its tab is selected.
  const filter = countries.includes(countryFilter) ? countryFilter : "all";
  const shown = bills.filter((b) => filter === "all" || b.payload?.country === filter);

  // Amounts in different currencies cannot be added together, so total each.
  const totals = (key) => {
    const byCode = {};
    for (const b of bills) {
      const code = b.payload?.currency || base;
      byCode[code] = (byCode[code] || 0) + num(b.payload?.[key]);
    }
    const parts = Object.entries(byCode).map(([code, value]) => currency(value, code));
    return parts.length ? parts.join(" + ") : currency(0);
  };

  const next = bills
    .filter((b) => b.payload?.maturity && b.payload.maturity >= todayIso())
    .sort((a, b) => a.payload.maturity.localeCompare(b.payload.maturity))[0];

  const edit = (record) => {
    const p = record?.payload ?? {};
    const options = withCurrent(
      (currencies.data?.currencies ?? []).map((c) => [c.code, `${c.code} - ${c.label}`]),
      p.currency || base,
    );
    setForm({
      title: record ? `Edit ${p.name}` : "Log a purchase",
      fields: [
        { key: "name", label: "Name", required: true, placeholder: "91-day T-bill" },
        { key: "country", label: "Country", required: true },
        { key: "currency", label: "Currency", type: "select", options },
        { key: "face", label: "Amount invested (face value)", type: "amount", required: true, positive: true },
        { key: "rate", label: "Rate % per year", type: "amount", required: true },
        { key: "days", label: "Days until it matures", type: "number", required: true },
        { key: "maturity", label: "Maturity date", type: "date",
          description: "Leave empty to count the days from today." },
      ],
      values: {
        name: p.name ?? "", country: p.country ?? "UK", currency: p.currency || base,
        face: p.face ?? "", rate: p.rate ?? "", days: p.days ?? "", maturity: p.maturity ?? "",
      },
      preview: (v) => (
        <p className="rounded-2xl bg-default-100 p-4 text-sm">
          Estimated profit <strong className="tabular-nums text-success">{currency(estimate(v), v.currency)}</strong>.
          This is an estimate, not checked with a bank.
        </p>
      ),
      onSubmit: async (v) => {
        const days = Number(v.days);
        if (!Number.isInteger(days) || days <= 0) throw new Error("Days must be a whole number above zero.");
        await save(record, {
          ...p, ...v, face: Number(v.face), rate: Number(v.rate), days,
          profit: Math.round(estimate(v) * 100) / 100,
          maturity: v.maturity || isoDate(new Date(Date.now() + days * 86400000)),
        });
      },
    });
  };

  return (
    <>
      <PageHead title="Treasury bills" sub="Each purchase, when it matures and what it should return.">
        {canWrite && (
          <Button color="primary" radius="full" isDisabled={!currencies.data} onPress={() => edit(null)}>Log a purchase</Button>
        )}
      </PageHead>
      <ViewerNote canWrite={canWrite} />

      <StatRow>
        <Stat label="Invested" value={totals("face")} hint="Total face value logged" />
        <Stat label="Expected profit" value={totals("profit")} tone="good" />
        <Stat label="Purchases" value={records ? String(bills.length) : "--"} />
        <Stat label="Next maturity" value={next ? shortDate(next.payload.maturity) : "-"}
          hint={next ? next.payload.name : "Nothing still to mature"} />
      </StatRow>

      <ErrorNote message={error || currencies.error} />

      {countries.length > 1 && (
        <Tabs aria-label="Country" radius="full" className="mb-3" selectedKey={filter} onSelectionChange={setCountryFilter}>
          {countries.map((country) => <Tab key={country} title={country === "all" ? "All" : country} />)}
        </Tabs>
      )}
      <Card shadow="md" radius="lg">
        <SectionTitle>Purchases</SectionTitle>
        <CardBody className="overflow-x-auto px-2 pb-3">
          <Table aria-label="Treasury bill purchases" removeWrapper>
            <TableHeader>
              <TableColumn>NAME</TableColumn>
              <TableColumn>COUNTRY</TableColumn>
              <TableColumn>MATURITY</TableColumn>
              <TableColumn align="end">PROFIT</TableColumn>
              <TableColumn align="end">FACE VALUE</TableColumn>
              <TableColumn align="end">{" "}</TableColumn>
            </TableHeader>
            <TableBody emptyContent={records === null ? "Loading purchases..." : "No purchases logged yet."}>
              {shown.map((bill) => (
                <TableRow key={bill.id}>
                  <TableCell className="font-semibold">{bill.payload?.name}</TableCell>
                  <TableCell>{bill.payload?.country}</TableCell>
                  <TableCell>{shortDate(bill.payload?.maturity)}</TableCell>
                  <TableCell className="text-right tabular-nums text-success">
                    {currency(bill.payload?.profit, bill.payload?.currency)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{currency(bill.payload?.face, bill.payload?.currency)}</TableCell>
                  <TableCell>
                    {canWrite && (
                      <RowActions label={bill.payload?.name} onEdit={() => edit(bill)}
                        onDelete={() => remove(bill, `Remove the ${bill.payload?.name} purchase?`)} />
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardBody>
      </Card>
      <FormModal form={form} onClose={() => setForm(null)} />
    </>
  );
}
