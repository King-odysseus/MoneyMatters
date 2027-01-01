import { useEffect, useRef, useState } from "react";
import { Button, Card, CardBody, CardHeader, Checkbox, Chip, Input, Progress } from "@heroui/react";
import { currency, patch } from "../../api";
import { PageHead, Stat, StatRow } from "../../components/ui";
import {
  AccountSelect, ErrorNote, FormModal, RowActions, ViewerNote, accountValue, cleanAmount, newId, num, useCanWrite,
  useFeatureRecords, withCurrent,
} from "./shared";
import { ManageCategories, useCategories } from "./categories";
import { confirmDialog } from "../../components/confirm";

// Keeps exactly what is typed and saves only on blur or Enter, so a half
// typed "12." is never rewritten under the user's cursor.
function DraftInput({ value, onCommit, ...props }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    if (draft === value) return;
    // onCommit returns false to reject, which restores the saved value.
    if (onCommit(draft) === false) setDraft(value);
  };
  return (
    <Input size="sm" {...props} value={draft} onValueChange={setDraft} onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
  );
}

const blankStage = (number) => ({
  id: newId(), label: `Stage ${number}`, amount: 0, done: false, due_date: null, record: true,
});

export function Projects() {
  const canWrite = useCanWrite();
  const { records, setData, error, setError, reload, save, remove } = useFeatureRecords("project");
  const [form, setForm] = useState(null);
  const [lists, setLists] = useCategories();
  // Inline edits can follow each other faster than the server answers, so
  // each one builds on the latest local copy and the writes run in order.
  const latest = useRef(new Map());
  const queue = useRef(Promise.resolve());
  const pending = useRef(0);

  function change(project, update) {
    const payload = update(latest.current.get(project.id) ?? project.payload);
    latest.current.set(project.id, payload);
    pending.current += 1;
    setError("");
    setData((rows) => rows.map((r) => (r.id === project.id ? { ...r, payload } : r)));
    queue.current = queue.current.then(async () => {
      try {
        await patch(`/api/features/project/${project.id}/`, { payload });
      } catch (e) {
        await reload();
        setError(e.message);
      } finally {
        pending.current -= 1;
        if (pending.current === 0) latest.current.clear();
      }
    });
  }

  const changeStage = (project, index, fields) =>
    change(project, (p) => ({
      ...p,
      stages: (p.stages ?? []).map((s, i) => (i === index ? { id: newId(), ...s, ...fields } : s)),
    }));

  function commitAmount(project, index, text) {
    const value = Number(cleanAmount(text) || 0);
    if (!Number.isFinite(value) || value < 0) {
      setError("A stage amount must be a number, like 250.00.");
      return false;
    }
    changeStage(project, index, { amount: value });
    return true;
  }

  const edit = (project) => setForm({
    title: project ? `Edit ${project.payload?.name}` : "New project",
    fields: [
      { key: "name", label: "Project name", required: true },
      { key: "total", label: "Total price (optional)", type: "amount" },
      { key: "category", label: "Spending category", type: "select",
        options: withCurrent(lists.expense.map((c) => [c, c]), project?.payload?.category || "Other") },
    ],
    values: { name: project?.payload?.name ?? "", total: project?.payload?.total ?? "",
      category: project?.payload?.category || "Other" },
    onSubmit: async (v) => {
      await queue.current;
      const payload = project
        ? records.find((r) => r.id === project.id)?.payload
        : { stages: [blankStage(1)] };
      await save(project, { ...payload, name: v.name, total: Number(v.total || 0), category: v.category });
    },
  });

  const projects = records ?? [];
  const allStages = projects.flatMap((p) => p.payload?.stages ?? []);
  const sum = (stages) => stages.reduce((s, stage) => s + num(stage.amount), 0);

  return (
    <>
      <PageHead title="Property and projects" sub="Anything you pay for in stages: a property, a build, a big purchase or a course.">
        <ManageCategories categories={lists} onSaved={setLists} />
        {canWrite && <Button color="primary" radius="full" onPress={() => edit(null)}>New project</Button>}
      </PageHead>
      <ViewerNote canWrite={canWrite} />
      <ErrorNote message={error} />

      {projects.length === 0 ? (
        <Card shadow="md" radius="lg">
          <CardBody className="p-10 text-center text-sm text-default-500">
            {records === null ? (error ? "Projects could not be loaded." : "Loading projects...") : "No projects yet."}
          </CardBody>
        </Card>
      ) : (
        <>
          <StatRow cols={3}>
            <Stat label="Projects" value={String(projects.length)} />
            <Stat label="Planned" value={currency(sum(allStages))} hint="Sum of every stage amount" />
            <Stat label="Paid" value={currency(sum(allStages.filter((s) => s.done)))} tone="good" hint="Stages ticked as paid" />
          </StatRow>
          <div className="grid gap-4 lg:grid-cols-2">
            {projects.map((project) => {
              const stages = project.payload?.stages ?? [];
              const complete = stages.filter((s) => s.done).length;
              const total = num(project.payload?.total);
              const unplanned = total - sum(stages);
              return (
                <Card key={project.id} shadow="md" radius="lg">
                  <CardHeader className="flex-wrap items-start justify-between gap-3 px-5 pt-5">
                    <div>
                      <h2 className="text-lg font-bold">{project.payload?.name}</h2>
                      <p className="text-sm text-default-500">
                        {total > 0 ? `Total ${currency(total)}` : "No total set"}
                        {total > 0 && Math.abs(unplanned) >= 0.01
                          ? `; stages are ${currency(Math.abs(unplanned))} ${unplanned > 0 ? "short of" : "over"} it` : ""}
                      </p>
                    </div>
                    <Chip size="sm" variant="flat" color={stages.length && complete === stages.length ? "success" : "warning"}>
                      {stages.length && complete === stages.length ? "Fully paid" : `${complete} of ${stages.length} paid`}
                    </Chip>
                  </CardHeader>
                  <CardBody className="gap-3 px-5 pb-5">
                    <Progress aria-label={`${project.payload?.name} stages paid`} color="success"
                      value={stages.length ? (complete / stages.length) * 100 : 0} />
                    {stages.map((stage, i) => (
                      // Stages keep a lasting id across inline edits so React
                      // never swaps a DraftInput's state onto another row.
                      <div key={stage.id ?? `stage-${i}`} className="flex flex-wrap items-center gap-2 rounded-xl bg-default-50 px-3 py-2">
                        <Checkbox size="sm" aria-label={`${stage.label || `Stage ${i + 1}`} paid`}
                          isSelected={Boolean(stage.done)} isDisabled={!canWrite}
                          onValueChange={(done) => changeStage(project, i, { done })}>
                          <span className="text-xs">Paid</span>
                        </Checkbox>
                        <DraftInput aria-label="Stage name" className="min-w-28 flex-1" isDisabled={!canWrite}
                          value={stage.label ?? ""} onCommit={(label) => changeStage(project, i, { label })} />
                        <DraftInput aria-label="Stage amount" className="w-28" inputMode="decimal" isDisabled={!canWrite}
                          value={String(stage.amount ?? "")} onCommit={(text) => commitAmount(project, i, text)} />
                        <Input size="sm" type="date" aria-label="Stage due date" className="w-40" isDisabled={!canWrite}
                          value={stage.due_date ?? ""} onValueChange={(date) => changeStage(project, i, { due_date: date || null })} />
                        {canWrite && (
                          <Button size="sm" variant="light" color="danger" radius="full"
                            onPress={async () => {
                              if (!(await confirmDialog(`Remove ${stage.label || "this stage"}?`))) return;
                              change(project, (p) => ({ ...p, stages: p.stages.filter((_, n) => n !== i) }));
                            }}>
                            Remove
                          </Button>
                        )}
                        <div className="flex w-full flex-wrap items-center gap-3">
                          <Checkbox size="sm" isSelected={Boolean(stage.record)} isDisabled={!canWrite}
                            onValueChange={(record) => changeStage(project, i, { record })}>
                            <span className="text-xs">Count as spending when paid</span>
                          </Checkbox>
                          {stage.record && (
                            <AccountSelect className="w-44" aria-label="Paid from" label="Paid from" isDisabled={!canWrite}
                              value={stage.account_id ?? ""}
                              onChange={(value) => changeStage(project, i, { account_id: accountValue(value) })} />
                          )}
                        </div>
                      </div>
                    ))}
                    {canWrite && (
                      <div className="flex flex-wrap justify-between gap-2">
                        <Button size="sm" variant="flat" radius="full"
                          onPress={() => change(project, (p) => ({
                            ...p,
                            stages: [...(p.stages ?? []), blankStage((p.stages?.length ?? 0) + 1)],
                          }))}>
                          Add stage
                        </Button>
                        <RowActions label={project.payload?.name} onEdit={() => edit(project)}
                          onDelete={() => remove(project, `Remove the project "${project.payload?.name}"?`)} />
                      </div>
                    )}
                  </CardBody>
                </Card>
              );
            })}
          </div>
        </>
      )}
      <FormModal form={form} onClose={() => setForm(null)} />
    </>
  );
}
