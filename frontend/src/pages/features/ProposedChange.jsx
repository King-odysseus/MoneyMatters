import { useState } from "react";
import { Button, Card, CardBody, Input, Select, SelectItem } from "@heroui/react";
import { del, patch, post } from "../../api";
import { AppLink, Notice } from "../../components/ui";
import { CHANGED } from "../../components/events";
import { ErrorNote, cleanAmount } from "./shared";

const NUMBERS = ["amount", "day"];

// What to send: everything filled in for a new record, only what differs for
// an existing one. Emptying a date or number clears it.
export function changeBody(form, values) {
  const body = {};
  for (const field of form.fields) {
    const value = String(values[field.key] ?? "").trim();
    const editing = field.was !== undefined;
    if (editing ? value === field.was : value === "") continue;
    if (value === "") body[field.key] = field.type === "text" ? "" : null;
    else if (field.key === "account_id" || field.type === "day") body[field.key] = Number(value);
    else body[field.key] = field.type === "amount" ? cleanAmount(value) : value;
  }
  const { wrap, ...base } = form.base;
  return wrap ? { ...base, [wrap]: body } : { ...base, ...body };
}

// One change the assistant suggests, as a form to check. `form` is kept by the
// page, so what was typed and whether it was saved survive a look elsewhere.
export function ProposedChange({ form }) {
  const [values, setValues] = useState(
    () => form.typed ?? Object.fromEntries(form.fields.map((f) => [f.key, f.value])));
  const [outcome, setOutcome] = useState(form.outcome ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const set = (key) => (value) => setValues((all) => (form.typed = { ...all, [key]: value }));
  const settle = (next) => setOutcome((form.outcome = next));
  const missing = form.fields.some((f) => f.required && !String(values[f.key] ?? "").trim());

  async function save() {
    setBusy(true);
    setError("");
    try {
      if (form.method === "DELETE") await del(form.path);
      else await (form.method === "PATCH" ? patch : post)(form.path, changeBody(form, values));
      settle(form.method === "DELETE" ? "Deleted." : "Saved.");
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
        {outcome ? <Notice color={outcome === "Skipped." ? "default" : "success"}>{outcome}</Notice> : form.method && (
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
