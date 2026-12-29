// A guided start for the coming financial year: six steps, each either
// satisfied by data on the page or ticked by hand. The ticks live in the same
// per-year checklist record as the Year close-out page, kept side by side.
import { useState } from "react";
import { Link } from "react-router-dom";
import { Card, CardBody, Checkbox, Progress } from "@heroui/react";
import { get } from "../api";
import { useAuth } from "../auth";
import { PageHead } from "../components/ui";
import {
  ErrorNote, SectionTitle, ViewerNote, fetchAll, fiscalYearOf, useCanWrite, useFeatureRecords, useLoad, yearLabel,
} from "./features/shared";

// One check per step. A step with a load counts its rows; the two manual
// steps are satisfied by a tick only.
const STEPS = [
  {
    key: "accounts", title: "Accounts and opening balances", link: "/accounts",
    note: "Add each account you keep, with the balance it started at.",
    load: () => get("/api/account-balances/"),
  },
  {
    key: "bills", title: "Regular bills", link: "/bills",
    note: "List the bills that arrive every month so you can pay them on time.",
    load: () => fetchAll("/api/recurring-expenses/"),
  },
  {
    key: "income", title: "Regular income", link: "/income",
    note: "List money that comes in every month, like salary, so each month can be checked off.",
    load: () => fetchAll("/api/recurring-income/"),
  },
  {
    key: "budgets", title: "Budgets", link: "/budgets",
    note: "Set a monthly limit for the categories you want to keep an eye on.",
    load: () => fetchAll("/api/budgets/"),
  },
  {
    key: "categories", title: "Categories", link: "/settings?tab=categories",
    note: "Look through the spending and income lists and adjust them so they fit your household.",
  },
  {
    key: "backup", title: "Backup", link: "/settings?tab=backup",
    note: "Download a backup so your records are safe.",
  },
];

// The setup year: if the next financial year begins within 62 days, it is the
// one being set up, otherwise it is the one already under way.
function setupYear(start) {
  const now = new Date();
  const current = fiscalYearOf(start, now);
  const nextStart = new Date(current + 1, start - 1, 1);
  const daysToNext = Math.ceil((nextStart.getTime() - now.getTime()) / 86400000);
  return daysToNext <= 62 ? current + 1 : current;
}

export default function Setup() {
  const canWrite = useCanWrite();
  const { me } = useAuth();
  const start = me.household?.fiscal_year_start_month || 1;
  const [year] = useState(() => setupYear(start));
  const saved = useFeatureRecords("checklist");
  const [actionError, setActionError] = useState("");

  const counts = useLoad(async () => {
    const [accounts, bills, income, budgets] = await Promise.all(
      STEPS.filter((s) => s.load).map((s) => s.load()),
    );
    return { accounts, bills, income, budgets };
  });
  const countOf = (key) => counts.data?.[key]?.length ?? 0;

  // The one record per year, shared with the Year close-out page: saving keeps
  // every string already in done and only changes this page's own "setup:" ones.
  const checklist = saved.records?.find((r) => r.payload?.year === year);
  const checks = new Set(checklist?.payload?.done ?? []);

  async function tick(key, value) {
    const done = new Set(checks);
    if (value) done.add(`setup:${key}`);
    else done.delete(`setup:${key}`);
    try {
      await saved.save(checklist, { year, done: [...done] });
    } catch (e) {
      setActionError(e.message);
    }
  }

  const doneCount = STEPS.filter(
    (s) => (s.load ? countOf(s.key) > 0 : false) || checks.has(`setup:${s.key}`),
  ).length;
  const label = yearLabel(year, start);

  return (
    <>
      <PageHead title={`Set up ${label}`} sub="Six short steps get the coming year ready. Each one can be ticked off as it is finished." />
      <ViewerNote canWrite={canWrite} />
      <ErrorNote message={counts.error || saved.error} />

      <Card shadow="md" radius="lg">
        <SectionTitle hint="A step counts as done once it has data, or once you tick it.">Progress</SectionTitle>
        <CardBody className="gap-2 px-5 pb-5">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm font-semibold">{doneCount} of {STEPS.length} done</span>
            <Progress aria-label="Setup progress" className="min-w-48 flex-1"
              value={(doneCount / STEPS.length) * 100} />
          </div>
        </CardBody>
      </Card>

      <Card shadow="md" radius="lg" className="mt-4">
        <SectionTitle hint={`The steps below are for ${label}.`}>Steps</SectionTitle>
        <CardBody className="gap-2 px-5 pb-5">
          {STEPS.map((step, i) => {
            const byData = step.load ? countOf(step.key) > 0 : false;
            return (
              <div key={step.key} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-default-50 px-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">{i + 1}. {step.title}</p>
                  <p className="text-xs text-default-500">{step.note}</p>
                  {step.load && counts.data && (
                    <p className={`text-xs ${byData ? "text-success" : "text-default-500"}`}>
                      {byData ? `${countOf(step.key)} added` : "Nothing added yet."}
                    </p>
                  )}
                </div>
                {step.load && (
                  <Checkbox isSelected={checks.has(`setup:${step.key}`)} isDisabled={!canWrite || !saved.records}
                    onValueChange={(v) => tick(step.key, v)}>
                    <span className="text-sm font-medium">I do not need this</span>
                  </Checkbox>
                )}
                {!step.load && (
                  <Checkbox isSelected={checks.has(`setup:${step.key}`)} isDisabled={!canWrite || !saved.records}
                    onValueChange={(v) => tick(step.key, v)}>
                    <span className="text-sm font-medium">Done</span>
                  </Checkbox>
                )}
                <Link className="text-sm text-primary" to={step.link}>Open</Link>
              </div>
            );
          })}
          {doneCount === STEPS.length && (
            <p className="text-sm font-medium text-success">All set for {label}. Everything below is in place.</p>
          )}
          <ErrorNote message={actionError} className="mb-0" />
        </CardBody>
      </Card>
    </>
  );
}