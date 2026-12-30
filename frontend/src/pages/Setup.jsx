// The setup guide: one step at a time through every part of the app. The step is
// kept in the address, so coming back from a page lands where you left. Ticks
// share the per-year checklist record with the Year close-out page.
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Button, Card, CardBody, Checkbox, Chip, Progress } from "@heroui/react";
import { useAuth } from "../auth";
import { rememberReturn } from "../components/BackLinks";
import { PageHead } from "../components/ui";
import { ErrorNote, ViewerNote, fiscalYearOf, useCanWrite, useFeatureRecords, useLoad } from "./features/shared";
import { STAGES, STEPS } from "./setupSteps";

// New ticks go on the coming year once it is within 62 days, else the current one.
function setupYear(start) {
  const now = new Date();
  const current = fiscalYearOf(start, now);
  const nextStart = new Date(current + 1, start - 1, 1);
  const daysToNext = Math.ceil((nextStart.getTime() - now.getTime()) / 86400000);
  return daysToNext <= 62 ? current + 1 : current;
}

// One failed count must not blank the others, so failures are reported apart.
async function loadCounts() {
  const counted = STEPS.filter((s) => s.count);
  const results = await Promise.allSettled(counted.map((s) => s.count()));
  return {
    counts: Object.fromEntries(counted.map((s, i) => [s.key, results[i].value])),
    failed: results.find((r) => r.status === "rejected")?.reason.message ?? "",
  };
}

export default function Setup() {
  const canWrite = useCanWrite();
  const { me } = useAuth();
  const [year] = useState(() => setupYear(me.household?.fiscal_year_start_month || 1));
  const [params, setParams] = useSearchParams();
  const saved = useFeatureRecords("checklist");
  const loaded = useLoad(loadCounts);
  const [actionError, setActionError] = useState("");

  const index = Math.max(0, STEPS.findIndex((s) => s.key === params.get("step")));
  const step = STEPS[index];
  // The guide is done once, not once a year: a tick from any year counts.
  const ticked = new Set((saved.records ?? []).flatMap((r) => r.payload?.done ?? []));
  const countOf = (key) => loaded.data?.counts[key] ?? 0;
  const isDone = (s) => countOf(s.key) > 0 || ticked.has(`setup:${s.key}`);
  const doneCount = STEPS.filter(isDone).length;
  const show = (i) => {
    setActionError("");
    setParams({ step: STEPS[i].key }, { replace: true });
  };

  async function tick(key, value) {
    const mark = `setup:${key}`;
    try {
      if (value) {
        const record = saved.records.find((r) => r.payload?.year === year);
        await saved.save(record, { year, done: [...(record?.payload?.done ?? []), mark] });
        return;
      }
      for (const record of saved.records.filter((r) => r.payload?.done?.includes(mark))) {
        await saved.save(record, { ...record.payload, done: record.payload.done.filter((d) => d !== mark) });
      }
    } catch (e) {
      setActionError(e.message);
    }
  }

  return (
    <>
      <PageHead title="Setup guide" sub="Every part of the app, one step at a time. Do them in any order and come back whenever you like." />
      <ViewerNote canWrite={canWrite} />
      <ErrorNote message={loaded.data?.failed || saved.error} />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <span className="text-sm font-semibold">{doneCount} of {STEPS.length} done</span>
        <Progress aria-label="Setup progress" className="min-w-48 flex-1" value={(doneCount / STEPS.length) * 100} />
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[1fr_18rem]">
        <Card shadow="md" radius="lg">
          <CardBody className="gap-4 p-5 md:p-7">
            <div>
              <Chip size="sm" variant="flat" color="primary">
                {step.stage}: step {index + 1} of {STEPS.length}
              </Chip>
              <h2 className="mt-2 text-2xl font-bold tracking-tight">{step.title}</h2>
              <p className="mt-1 text-sm text-default-500">{step.about}</p>
            </div>
            <ul className="flex list-disc flex-col gap-1 pl-5 text-sm">
              {step.how.map((line) => <li key={line}>{line}</li>)}
            </ul>
            {step.count && loaded.data && (
              <p className={`text-sm ${countOf(step.key) > 0 ? "text-success" : "text-default-500"}`}>
                {countOf(step.key) > 0 ? `${countOf(step.key)} added` : "Nothing added yet."}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-4">
              <Button as={Link} to={step.link} color="primary" radius="full"
                onPress={() => rememberReturn(`/setup?step=${step.key}`, "setup guide")}>Open</Button>
              <Checkbox isSelected={ticked.has(`setup:${step.key}`)} isDisabled={!canWrite || !saved.records}
                onValueChange={(v) => tick(step.key, v)}>
                <span className="text-sm font-medium">{step.count ? "I do not need this" : "Done"}</span>
              </Checkbox>
            </div>
            <ErrorNote message={actionError} className="mb-0" />
            <div className="flex justify-between gap-2 border-t border-default-100 pt-4">
              <Button variant="flat" radius="full" isDisabled={index === 0} onPress={() => show(index - 1)}>Previous step</Button>
              <Button variant="flat" color="primary" radius="full" isDisabled={index === STEPS.length - 1}
                onPress={() => show(index + 1)}>Next step</Button>
            </div>
          </CardBody>
        </Card>

        <Card shadow="md" radius="lg">
          <CardBody className="gap-3 p-4">
            <h2 className="px-2 text-lg font-bold">All steps</h2>
            {STAGES.map(([stage, steps]) => (
              <div key={stage} className="flex flex-col">
                <p className="px-2 pb-1 text-[11px] font-bold uppercase tracking-widest text-default-400">{stage}</p>
                {steps.map((s) => (
                  <button key={s.key} type="button" aria-current={s.key === step.key ? "step" : undefined}
                    onClick={() => show(STEPS.findIndex((x) => x.key === s.key))}
                    className={`flex items-center justify-between gap-2 rounded-xl px-2 py-1.5 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-primary ${s.key === step.key ? "bg-primary-50 font-semibold text-primary" : "hover:bg-default-100"}`}>
                    <span>{s.title}</span>
                    {isDone(s) && <span className="text-xs font-medium text-success">Done</span>}
                  </button>
                ))}
              </div>
            ))}
          </CardBody>
        </Card>
      </div>
    </>
  );
}
