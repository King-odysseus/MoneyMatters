import { useEffect, useState } from "react";
import {
  Button, Card, CardBody, CardHeader, DatePicker, Input, Modal, ModalBody, ModalContent, ModalFooter,
  ModalHeader, Pagination, Progress, Tab, Table, TableBody, TableCell, TableColumn, TableHeader,
  TableRow, Tabs,
} from "@heroui/react";
import { CalendarDate } from "@internationalized/date";
import { currency, get, put } from "../api";
import { useAuth } from "../auth";
import { PageHead, Stat, StatRow } from "../components/ui";

const EMPTY_FORM = {
  loan_amount: "", start_date: "", term_years: 30,
  initial_rate: "", fixed_years: 5, post_fixed_rate: "",
  extra_monthly: 0, deposit: 0,
};

// Dates travel as plain YYYY-MM-DD. HeroUI's DatePicker only accepts a
// CalendarDate whose parts match its granularity, so use it for the form
// value and build the payload from its parts (never toISOString(), which
// shifts the day across timezones).
function toIsoDate(d) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.year}-${pad(d.month)}-${pad(d.day)}`;
}

// The DatePicker starts empty; parse the stored string into a CalendarDate.
function parseIsoDate(s) {
  if (!s) return null;
  const [y, m, d] = s.split("-").map(Number);
  return new CalendarDate(y, m, d);
}

export default function Mortgage() {
  const { me } = useAuth();
  const canWrite = me.profile.permission_role === "ADMIN";

  const [mortgage, setMortgage] = useState(null); // null = loading, false = none set up
  const [schedule, setSchedule] = useState(null);
  const [whatIf, setWhatIf] = useState({ rate_adjustment: "", extra_monthly: "" });
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [startDate, setStartDate] = useState(null); // HeroUI DatePicker value
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [page, setPage] = useState(1);

  // HeroUI inputs report plain text; numeric fields are converted on save.
  const setField = (key, value) => setForm((f) => ({ ...f, [key]: value }));

  function loadSchedule(params = {}) {
    return get("/api/mortgage/schedule/", params).then(setSchedule).catch((e) => {
      if (e.status !== 404) setError(e.message);
    });
  }

  useEffect(() => {
    let alive = true;
    get("/api/mortgage/")
      .then(async (m) => {
        if (!alive) return;
        setMortgage(m);
        setStartDate(parseIsoDate(m.start_date));
        setForm({
          loan_amount: String(m.loan_amount),
          start_date: m.start_date,
          term_years: m.term_years,
          initial_rate: String(m.initial_rate),
          fixed_years: m.fixed_years,
          post_fixed_rate: String(m.post_fixed_rate),
          extra_monthly: Number(m.extra_monthly),
          deposit: Number(m.deposit),
        });
        await get("/api/mortgage/schedule/").then((s) => alive && setSchedule(s)).catch(() => {});
      })
      .catch((e) => {
        if (!alive) return;
        if (e.status === 404) setMortgage(false);
        else setError(e.message);
      });
    return () => { alive = false; };
  }, []);

  async function save(e) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      const saved = await put("/api/mortgage/", {
        loan_amount: Number(form.loan_amount),
        start_date: toIsoDate(startDate),
        term_years: Number(form.term_years),
        initial_rate: Number(form.initial_rate),
        fixed_years: Number(form.fixed_years),
        post_fixed_rate: Number(form.post_fixed_rate),
        extra_monthly: Number(form.extra_monthly || 0),
        deposit: Number(form.deposit || 0),
      });
      setMortgage(saved);
      setEditing(false);
      await loadSchedule();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  function applyWhatIf(e) {
    e.preventDefault();
    setError("");
    loadSchedule({
      rate_adjustment: whatIf.rate_adjustment || undefined,
      extra_monthly: whatIf.extra_monthly || undefined,
    });
  }

  function clearWhatIf() {
    setWhatIf({ rate_adjustment: "", extra_monthly: "" });
    setError("");
    loadSchedule();
  }

  if (error && mortgage === null) return <p className="text-danger" role="alert">{error}</p>;
  if (mortgage === null) return <p className="text-default-500">Loading mortgage...</p>;

  // One form body serves both the first-time setup card and the edit modal.
  const num = (key, label, extra = {}) => (
    <Input label={label} type="number" value={String(form[key])}
      onValueChange={(value) => setField(key, value)} {...extra} />
  );
  const formFields = (withStart) => (
    <div className="grid gap-4 sm:grid-cols-2">
      {num("loan_amount", "Loan amount", { isRequired: true, step: "0.01", min: "0" })}
      {withStart && (
        <DatePicker label="Start date" isRequired value={startDate} onChange={setStartDate}
          granularity="day" hideTimeZone showMonthAndYearPickers />
      )}
      {num("term_years", "Term (years)", { isRequired: true, min: "1", max: "50" })}
      {num("initial_rate", "Initial rate (% per year)", { isRequired: true, step: "0.001", min: "0" })}
      {num("fixed_years", "Fixed for (years)", { isRequired: true, min: "1", max: "50" })}
      {num("post_fixed_rate", "Rate after fixed (% per year)", { isRequired: true, step: "0.001", min: "0" })}
      {num("extra_monthly", "Extra paid monthly", { step: "0.01", min: "0", description: "Optional" })}
      {withStart && num("deposit", "Deposit", { step: "0.01", min: "0", description: "Optional" })}
    </div>
  );

  if (mortgage === false) {
    return (
      <>
        <PageHead title="Mortgage" sub="Track the loan, the fixed-rate switch and what-if scenarios." />
        {error && <p className="mb-4 text-danger" role="alert">{error}</p>}
        <Card shadow="md" radius="lg" className="max-w-3xl">
          {canWrite ? (
            <form onSubmit={save}>
              <CardHeader className="px-5 pt-5"><h2 className="text-lg font-bold">Set up your mortgage</h2></CardHeader>
              <CardBody className="gap-4 px-5 pb-5">
                {formFields(true)}
                <Button type="submit" color="primary" radius="full" className="self-start"
                  isLoading={saving} isDisabled={!startDate}>
                  {saving ? "Saving..." : "Save mortgage"}
                </Button>
              </CardBody>
            </form>
          ) : (
            <CardBody className="p-5"><p className="text-sm text-default-500">No mortgage has been set up yet. An admin can add the loan details.</p></CardBody>
          )}
        </Card>
      </>
    );
  }

  const cur = schedule?.currency || mortgage.currency;
  const loan = Number(mortgage.loan_amount);
  const balance = schedule ? Number(schedule.current_balance) : loan;
  const repaidPct = loan > 0 ? Math.max(0, Math.min(100, ((loan - balance) / loan) * 100)) : 0;
  const deposit = Number(mortgage.deposit || 0);
  const perPage = 12;
  const rows = schedule?.rows ?? [];
  const whatIfActive = Boolean(whatIf.rate_adjustment || whatIf.extra_monthly);

  return (
    <>
      <PageHead title="Mortgage"
        sub={`${currency(loan, mortgage.currency)} loan from ${mortgage.start_date}, ${mortgage.term_years} years.`}>
        {canWrite && <Button variant="flat" radius="full" onPress={() => setEditing(true)}>Edit loan details</Button>}
      </PageHead>

      {error && <p className="mb-4 text-danger" role="alert">{error}</p>}

      {schedule && (
        <>
          <StatRow>
            <Stat hero label="Left to pay" value={currency(balance, cur)} hint={`${repaidPct.toFixed(1)}% of the loan repaid`} />
            <Stat label="Monthly payment" value={currency(schedule.monthly_payment, cur)} />
            <Stat label="Paid off by" value={schedule.payoff_date} hint={`${schedule.rows.length} payments in total`} />
            <Stat label="Total interest" value={currency(schedule.total_interest, cur)} hint={`Of ${currency(schedule.total_paid, cur)} paid in total`} />
          </StatRow>
          <Card shadow="md" radius="lg" className="mb-4">
            <CardBody className="gap-3 p-5 sm:flex-row sm:items-center">
              <Progress aria-label="Loan repaid" className="flex-1" value={repaidPct} color="success" label="Repaid"
                showValueLabel valueLabel={`${currency(loan - balance, cur)} of ${currency(loan, cur)}`} />
              {deposit > 0 && (
                <div className="text-sm"><p className="text-default-500">Deposit paid</p><p className="font-bold tabular-nums">{currency(deposit, cur)}</p></div>
              )}
            </CardBody>
          </Card>

          <Tabs aria-label="Mortgage sections" radius="full" className="mb-3" classNames={{ base: "max-w-full", tabList: "flex-nowrap overflow-x-auto" }}>
            <Tab key="whatif" title="What if?">
              <Card shadow="md" radius="lg">
                <CardBody className="gap-4 p-5">
                  <form onSubmit={applyWhatIf} className="grid gap-4 sm:grid-cols-2">
                    <Input label="Rate change (percentage points)" type="number" step="0.001" placeholder="e.g. 1 or -0.5"
                      value={whatIf.rate_adjustment} onValueChange={(rate_adjustment) => setWhatIf({ ...whatIf, rate_adjustment })} />
                    <Input label="Extra paid monthly" type="number" step="0.01" min="0" placeholder="e.g. 100"
                      value={whatIf.extra_monthly} onValueChange={(extra_monthly) => setWhatIf({ ...whatIf, extra_monthly })} />
                    <div className="flex gap-2">
                      <Button type="submit" color="primary" radius="full">Run scenario</Button>
                      <Button type="button" variant="flat" radius="full" onPress={clearWhatIf}>Reset</Button>
                    </div>
                  </form>
                  <p className="text-xs text-default-500">
                    {whatIfActive ? "The figures above and the schedule now show this scenario. " : ""}
                    What-if numbers are a preview and do not change your saved mortgage.
                  </p>
                </CardBody>
              </Card>
            </Tab>
            <Tab key="schedule" title="Full schedule">
              <Table aria-label="Payment schedule" shadow="md" radius="lg" classNames={{ base: "overflow-x-auto" }}
                bottomContent={
                  <div className="flex justify-center">
                    <Pagination page={page} total={Math.max(1, Math.ceil(rows.length / perPage))} onChange={setPage} showControls radius="full" />
                  </div>}>
                <TableHeader>
                  <TableColumn>#</TableColumn><TableColumn>DUE</TableColumn><TableColumn align="end">RATE</TableColumn>
                  <TableColumn align="end">PAYMENT</TableColumn><TableColumn align="end">INTEREST</TableColumn>
                  <TableColumn align="end">PRINCIPAL</TableColumn><TableColumn align="end">BALANCE</TableColumn>
                </TableHeader>
                <TableBody emptyContent="No payments to show.">
                  {rows.slice((page - 1) * perPage, page * perPage).map((r) => (
                    <TableRow key={r.number}>
                      <TableCell>{r.number}</TableCell>
                      <TableCell className="font-semibold">{r.due}</TableCell>
                      <TableCell className="text-right">{Number(r.rate).toFixed(3)}%</TableCell>
                      <TableCell className="text-right tabular-nums">{currency(r.payment, cur)}</TableCell>
                      <TableCell className="text-right tabular-nums">{currency(r.interest, cur)}</TableCell>
                      <TableCell className="text-right tabular-nums">{currency(r.principal, cur)}</TableCell>
                      <TableCell className="text-right tabular-nums">{currency(r.balance, cur)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Tab>
          </Tabs>
        </>
      )}

      <Modal isOpen={editing && canWrite} onOpenChange={(open) => !open && setEditing(false)} placement="center" size="2xl" scrollBehavior="inside">
        <ModalContent>
          {(close) => (
            <form onSubmit={save}>
              <ModalHeader>Edit loan details</ModalHeader>
              <ModalBody>{formFields(false)}</ModalBody>
              <ModalFooter>
                <Button type="button" radius="full" variant="flat" onPress={close}>Cancel</Button>
                <Button type="submit" color="primary" radius="full" isLoading={saving}>{saving ? "Saving..." : "Save changes"}</Button>
              </ModalFooter>
            </form>
          )}
        </ModalContent>
      </Modal>
    </>
  );
}
