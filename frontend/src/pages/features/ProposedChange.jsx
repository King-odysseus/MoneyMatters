import { useState } from "react";
import { Button, Card, CardBody, Input, Select, SelectItem } from "@heroui/react";
import { del, patch, post, put } from "../../api";
import { AppLink, Notice } from "../../components/ui";
import { CHANGED } from "../../components/events";
import { ErrorNote, cleanAmount } from "./shared";

const NUMBERS = ["amount", "day", "number"];
const SEND = { POST: post, PATCH: patch, PUT: put };

// What to send: everything filled in for a new record, only what differs for
// an existing one. Emptying a date or number clears it.
export function changeBody(form, values) {
  const body = {};
  for (const field of form.fields) {
    const value = String(values[field.key] ?? "").trim();
    const editing = field.was !== undefined;
    if (editing ? value === field.was : value === "") continue;
    if (value === "") body[field.key] = field.type === "text" ? "" : null;
    else if (field.key === "account_id" || field.type === "day" || field.type === "number") body[field.key] = Number(value);
    else body[field.key] = field.type === "amount" ? cleanAmount(value) : value;
  }
  // `keep` is what a wrapped record already holds, as its endpoint replaces it whole.
  const { wrap, keep, ...base } = form.base;
  return wrap ? { ...base, [wrap]: { ...keep, ...body } } : { ...base, ...body };
}

const typedValues = (form) => form.typed ?? Object.fromEntries(form.fields.map((f) => [f.key, f.value]));
const unfilled = (form, values) => form.fields.some((f) => f.required && !String(values[f.key] ?? "").trim());

function send(form, values) {
  return form.method === "DELETE" ? del(form.path) : SEND[form.method](form.path, changeBody(form, values));
}

// Auto mode saves only what is complete, changes something and needs no yes.
function savesItself(form) {
  if (!form.method || form.ask || form.danger || unfilled(form, typedValues(form))) return false;
  const edits = form.fields.filter((f) => f.was !== undefined);
  return edits.length === 0 || edits.some((f) => f.value !== f.was);
}

// How to take back what was just saved: remove the new record, press the same
// switch again, or put the earlier values back.
function undoFor(form, values, made) {
  if (form.path.endsWith("/paid/") || form.path.endsWith("/received/")) {
    return { method: "POST", path: form.path, body: { year: form.base.year, month: form.base.month } };
  }
  if (form.method === "POST") {
    return made?.id ? { method: "DELETE", path: `${form.path}${made.id}/` } : null;
  }
  if (form.base.wrap) return { method: "PATCH", path: form.path, body: { [form.base.wrap]: form.base.keep } };
  const changed = form.fields.filter((f) => f.was !== undefined && String(values[f.key]) !== f.was);
  const back = changeBody({ base: {}, fields: changed.map((f) => ({ ...f, was: String(values[f.key]) })) },
    Object.fromEntries(changed.map((f) => [f.key, f.was])));
  return { method: "PATCH", path: form.path, body: back };
}

// Saves what auto mode may, one at a time, and notes the result on each form so
// its card shows it. A failure leaves the card there to correct and save.
export async function saveAutomatically(forms) {
  let saved = false;
  for (const form of forms.filter(savesItself)) {
    try {
      const values = typedValues(form);
      const made = await send(form, values);
      form.undo = undoFor(form, values, made);
      form.outcome = "Saved automatically.";
      saved = true;
    } catch (e) {
      form.error = e.message;
    }
  }
  if (saved) window.dispatchEvent(new Event(CHANGED));
}

// One change the assistant suggests, as a form to check. `form` is kept by the
// page, so what was typed and whether it was saved survive a look elsewhere.
export function ProposedChange({ form }) {
  const [values, setValues] = useState(() => typedValues(form));
  const [outcome, setOutcome] = useState(form.outcome ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(form.error ?? "");

  const set = (key) => (value) => setValues((all) => (form.typed = { ...all, [key]: value }));
  const settle = (next) => setOutcome((form.outcome = next));
  const missing = unfilled(form, values);

  async function save() {
    setBusy(true);
    setError("");
    try {
      await send(form, values);
      settle(form.method === "DELETE" ? "Deleted." : "Saved.");
      window.dispatchEvent(new Event(CHANGED));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function undo() {
    setBusy(true);
    setError("");
    try {
      const { method, path, body } = form.undo;
      await (method === "DELETE" ? del(path) : SEND[method](path, body));
      form.undo = null;
      settle("Undone.");
      window.dispatchEvent(new Event(CHANGED));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const where = <AppLink to={form.page} className="font-semibold">{form.page_name}</AppLink>;

  return (
    <Card shadow="sm" radius="lg" className="w-full max-w-xl shrink-0 self-start">
      <CardBody className="gap-3 p-4">
        <div>
          <p className="text-sm font-semibold">{form.title}</p>
          <p className="text-xs text-default-500">Belongs in {where}</p>
        </div>
        {form.note && <p className="text-xs text-warning">{form.note}</p>}
        {outcome ? (
          <>
            <Notice color={["Skipped.", "Undone."].includes(outcome) ? "default" : "success"}>{outcome}</Notice>
            {form.undo && (
              <Button size="sm" radius="full" variant="flat" className="self-start" isLoading={busy} onPress={undo}>
                Undo
              </Button>
            )}
          </>
        ) : form.method && (
          <>
            {form.fields.length > 0 && (
              <div className="grid gap-2 sm:grid-cols-2">
                {form.fields.map((f) => {
                  const hint = f.was !== undefined && values[f.key] !== f.was ? `Was ${f.was || "empty"}` : undefined;
                  return f.options ? (
                    <Select key={f.key} size="sm" label={f.label} isRequired={f.required} description={hint}
                      selectedKeys={values[f.key] ? [values[f.key]] : []}
                      onSelectionChange={(keys) => set(f.key)([...keys][0] ?? "")}>
                      {f.options.map(([value, label]) => <SelectItem key={value}>{label}</SelectItem>)}
                    </Select>
                  ) : (
                    <Input key={f.key} size="sm" label={f.label} isRequired={f.required} description={hint}
                      type={f.type === "date" ? "date" : "text"} inputMode={NUMBERS.includes(f.type) ? "decimal" : undefined}
                      validationBehavior="aria" value={values[f.key]} onValueChange={set(f.key)} />
                  );
                })}
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" radius="full" color={form.danger ? "danger" : "primary"} isLoading={busy}
                isDisabled={missing} onPress={save}>{form.danger ? "Delete" : "Save"}</Button>
              <Button size="sm" radius="full" variant="flat" isDisabled={busy} onPress={() => settle("Skipped.")}>Skip</Button>
            </div>
          </>
        )}
        <ErrorNote message={error} className="mb-0" />
      </CardBody>
    </Card>
  );
}
