// Pieces shared by the record screens, so adding, editing, errors and the
// viewer read-only rule behave the same on every page.
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Button, CardHeader, Input, Modal, ModalBody, ModalContent, ModalFooter, ModalHeader, Select, SelectItem,
} from "@heroui/react";
import { del, get, patch, post } from "../../api";
import { useAuth } from "../../auth";

export const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const MONTH_LONG = ["January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"];

export const monthKey = (year, month) => `${year}-${String(month).padStart(2, "0")}`;

// Local date parts: toISOString() would shift the day across timezones.
export const isoDate = (d) => `${monthKey(d.getFullYear(), d.getMonth() + 1)}-${String(d.getDate()).padStart(2, "0")}`;
export const todayIso = () => isoDate(new Date());

export const shortDate = (iso) =>
  iso ? `${Number(iso.slice(8, 10))} ${MONTH_SHORT[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}` : "-";

export const num = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

// People type thousands separators; the API wants a plain number.
export const cleanAmount = (value) => String(value ?? "").replace(/,/g, "").trim();

// Financial year Y starts in the household's start month of calendar year Y.
export function fiscalYearOf(startMonth, date = new Date()) {
  return date.getMonth() + 1 >= startMonth ? date.getFullYear() : date.getFullYear() - 1;
}

export function fiscalMonths(year, startMonth) {
  return Array.from({ length: 12 }, (_, i) => {
    const month = ((startMonth - 1 + i) % 12) + 1;
    return { year: month >= startMonth ? year : year + 1, month };
  });
}

export const yearLabel = (year, startMonth) =>
  startMonth === 1 ? String(year) : `${year}/${String(year + 1).slice(2)}`;

export function useCanWrite() {
  const { me } = useAuth();
  return me?.profile?.permission_role !== "VIEWER";
}

// Some list endpoints are paginated and some return a plain array.
export async function fetchAll(path) {
  const out = [];
  let next = path;
  while (next) {
    const page = await get(next);
    if (Array.isArray(page)) return page;
    out.push(...page.results);
    const url = page.next ? new URL(page.next, window.location.origin) : null;
    next = url ? url.pathname + url.search : null;
  }
  return out;
}

// reload() reports its own failure instead of throwing: a save that worked
// must not look failed (and get repeated) because the refresh after it did not.
export function useLoad(fetcher, key = "") {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const latest = useRef(fetcher);
  latest.current = fetcher;
  const request = useRef(0);

  const reload = useCallback(async () => {
    const id = ++request.current;
    try {
      const fresh = await latest.current();
      if (id !== request.current) return;
      setData(fresh);
      setError("");
    } catch (e) {
      if (id === request.current) setError(e.message);
    }
  }, []);

  useEffect(() => { reload(); }, [key, reload]);

  return { data, setData, error, setError, reload };
}

// The feature screens share one household-scoped record API.
export function useFeatureRecords(kind) {
  const state = useLoad(() => get(`/api/features/${kind}/`), kind);
  const save = async (record, payload) => {
    if (record) await patch(`/api/features/${kind}/${record.id}/`, { payload });
    else await post(`/api/features/${kind}/`, { payload });
    await state.reload();
  };
  const remove = async (record, question) => {
    if (!window.confirm(question)) return;
    try {
      await del(`/api/features/${kind}/${record.id}/`);
      await state.reload();
    } catch (e) {
      state.setError(e.message);
    }
  };
  return { ...state, records: state.data, save, remove };
}

export function ErrorNote({ message, className = "mb-4" }) {
  if (!message) return null;
  return <p className={`${className} text-sm text-danger`} role="alert">{message}</p>;
}

export function ViewerNote({ canWrite }) {
  if (canWrite) return null;
  return <p className="mb-4 text-sm text-default-500">You have view-only access, so nothing here can be changed.</p>;
}

export function SectionTitle({ children, hint, action }) {
  return (
    <CardHeader className="flex-wrap items-start justify-between gap-2 px-5 pt-5">
      <div>
        <h2 className="text-lg font-bold">{children}</h2>
        {hint && <p className="text-sm text-default-500">{hint}</p>}
      </div>
      {action}
    </CardHeader>
  );
}

export function RowActions({ onEdit, onDelete, label }) {
  return (
    <div className="flex justify-end gap-1">
      {onEdit && (
        <Button size="sm" variant="flat" radius="full" aria-label={`Edit ${label}`} onPress={onEdit}>Edit</Button>
      )}
      {onDelete && (
        <Button size="sm" variant="light" color="danger" radius="full" aria-label={`Delete ${label}`} onPress={onDelete}>
          Delete
        </Button>
      )}
    </div>
  );
}

function checkFields(fields, values) {
  for (const f of fields) {
    const value = String(values[f.key] ?? "").trim();
    if (f.required && !value) return `${f.label} is needed.`;
    if (f.type === "amount" && value) {
      const n = Number(cleanAmount(value));
      if (!Number.isFinite(n) || (n < 0 && !f.allowNegative)) return `${f.label} must be a number, like 12.50.`;
      if (f.positive && n <= 0) return `${f.label} must be more than zero.`;
    }
  }
  return "";
}

/**
 * One add or edit dialog. form is null (closed) or
 * { title, fields, values, submitLabel, onSubmit(values), preview(values) }.
 * fields: { key, label, type: text|amount|number|date|month|select, options: [[value, label]] }.
 * onSubmit may throw; the message is shown and the dialog stays open.
 */
export function FormModal({ form, onClose }) {
  if (!form) return null;
  return <FormDialog form={form} onClose={onClose} />;
}

function FormDialog({ form, onClose }) {
  const [values, setValues] = useState(form.values);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const set = (key, value) => setValues((v) => ({ ...v, [key]: value }));

  async function submit(event) {
    event.preventDefault();
    const problem = checkFields(form.fields, values);
    if (problem) return setError(problem);
    setSaving(true);
    setError("");
    const cleaned = { ...values };
    for (const f of form.fields) {
      if (f.type === "amount") cleaned[f.key] = cleanAmount(values[f.key]);
      else if (typeof values[f.key] === "string") cleaned[f.key] = values[f.key].trim();
    }
    try {
      await form.onSubmit(cleaned);
      onClose();
    } catch (e) {
      setError(e.message);
      setSaving(false);
    }
  }

  return (
    <Modal isOpen onOpenChange={(open) => !open && onClose()} placement="center" scrollBehavior="inside">
      <ModalContent>
        <form onSubmit={submit} noValidate className="flex min-h-0 flex-col">
          <ModalHeader>{form.title}</ModalHeader>
          <ModalBody className="max-h-[65vh] overflow-y-auto">
            {form.fields.map((f) => (f.type === "select" ? (
              <Select key={f.key} label={f.label} description={f.description} disallowEmptySelection
                selectedKeys={[String(values[f.key])]}
                onSelectionChange={(keys) => set(f.key, [...keys][0])}>
                {f.options.map(([value, label]) => <SelectItem key={String(value)}>{label}</SelectItem>)}
              </Select>
            ) : (
              <Input key={f.key} label={f.label} isRequired={f.required} description={f.description}
                placeholder={f.placeholder} maxLength={f.maxLength}
                type={f.type === "date" || f.type === "month" ? f.type : "text"}
                inputMode={f.type === "amount" ? "decimal" : f.type === "number" ? "numeric" : undefined}
                startContent={f.prefix ? <span className="text-sm text-default-500">{f.prefix}</span> : undefined}
                value={String(values[f.key] ?? "")} onValueChange={(value) => set(f.key, value)} />
            )))}
            {form.preview?.(values)}
            <ErrorNote message={error} className="mb-0" />
          </ModalBody>
          <ModalFooter>
            <Button radius="full" variant="flat" onPress={onClose}>Cancel</Button>
            <Button type="submit" color="primary" radius="full" isLoading={saving}>{form.submitLabel || "Save"}</Button>
          </ModalFooter>
        </form>
      </ModalContent>
    </Modal>
  );
}

// A stored value that is no longer offered (an old category, a former member)
// still has to be selectable, or editing would silently change it.
export const withCurrent = (options, value, label) =>
  !value || options.some(([v]) => v === value) ? options : [...options, [value, label || value]];
