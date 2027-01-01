import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { Link,
  Avatar, Button, Card, CardBody, Chip, Input, Modal, ModalBody, ModalContent,
  ModalHeader, Select, SelectItem, Switch, Tab, Tabs,
} from "@heroui/react";
import { api, del, formatDate, get, getAllPages, patch, post, put, setBaseCurrency, toIsoDate } from "../api";
import { useAuth } from "../auth";
import { ErrorNote, Loading, Notice as Success, PageHead, useLoad } from "../components/ui";
import { DISPLAY_SIZES, SizeControl } from "../components/Shell";
import { LOCK_CHOICES, lockMinutes, setLockMinutes } from "../components/IdleLock";
import { CategoryEditor, useCategories } from "./features/categories";
import { confirmDialog } from "../components/confirm";

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"];
const ROLES = [["ADMIN", "Admin"], ["MEMBER", "Member"], ["VIEWER", "Viewer"]];
const ROLE_COLOR = { ADMIN: "primary", MEMBER: "secondary", VIEWER: "default" };
const roleLabel = (v) => ROLES.find(([r]) => r === v)?.[1] || v;
// Mirrors Pot.PALETTE in ledger/models.py.
const POT_COLORS = ["#3d5a99", "#7c5cc4", "#e08a3c", "#e3c04b", "#d45555", "#6fa8dc"];

function Panel({ title, sub, children }) {
  return (
    <Card shadow="md" radius="lg" className="max-w-2xl">
      <CardBody className="gap-4 p-5">
        {title && (
          <div>
            <h2 className="text-lg font-bold">{title}</h2>
            {sub && <p className="text-sm text-default-500">{sub}</p>}
          </div>
        )}
        {children}
      </CardBody>
    </Card>
  );
}

// Shared "run one request" state: busy flag, error text and a success message.
function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  async function run(action, success = "") {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await action();
      setMessage(success);
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, message, run };
}

// Links like /settings?tab=profile#password point at a panel by hash. The tab
// only renders once its panel mounts, so the scroll waits (briefly) for the
// element to exist instead of racing the tab render.
function useHashScroll() {
  const { hash } = useLocation();
  useEffect(() => {
    if (!hash) return undefined;
    let el = null;
    let tries = 0;
    const timer = setInterval(() => {
      if (!el) el = document.getElementById(hash.slice(1));
      if (el) {
        clearInterval(timer);
        el.scrollIntoView({ behavior: "smooth", block: "start" });
      } else if (++tries > 20) {
        clearInterval(timer);
      }
    }, 50);
    return () => clearInterval(timer);
  }, [hash]);
}

// One password prompt for anything destructive. The caller passes an
// onConfirm(password) that throws on failure; a current_password error lands
// under the input, anything else goes to the top note.
export function PasswordConfirmModal({ isOpen, title, text, confirmLabel, onConfirm, onClose }) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [passwordError, setPasswordError] = useState("");
  const [detail, setDetail] = useState("");

  // Every open starts clean: no leftover password or error from a past try.
  useEffect(() => {
    if (isOpen) {
      setPassword("");
      setPasswordError("");
      setDetail("");
      setBusy(false);
    }
  }, [isOpen]);

  async function submit(e) {
    e.preventDefault();
    if (busy || password === "") return;
    setBusy(true);
    setPasswordError("");
    setDetail("");
    try {
      await onConfirm(password);
    } catch (err) {
      const body = err?.body && typeof err.body === "object" ? err.body : {};
      if (body.current_password?.length) setPasswordError(body.current_password[0]);
      else setDetail(body.name?.[0] || body.detail || err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal isOpen={isOpen} onClose={onClose} placement="center" backdrop="blur">
      <ModalContent>
        <ModalHeader>{title}</ModalHeader>
        <ModalBody>
          <form onSubmit={submit} className="flex flex-col gap-3">
            <ErrorNote message={detail} />
            <p className="text-sm text-default-500">{text}</p>
            <Input type="password" label="Your password" autoComplete="current-password"
              validationBehavior="aria"
              value={password}
              onValueChange={(value) => {
                setPassword(value);
                setPasswordError("");
              }}
              isInvalid={passwordError !== ""}
              errorMessage={passwordError || undefined} />
            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit" color="danger" radius="full" isLoading={busy} isDisabled={password === ""}>
                {confirmLabel}
              </Button>
              <Button type="button" variant="light" radius="full" isDisabled={busy} onPress={onClose}>
                Cancel
              </Button>
            </div>
          </form>
        </ModalBody>
      </ModalContent>
    </Modal>
  );
}

// Admins only: two doors to the same setup wizard. "Set up again" runs the
// wizard over an existing household; "Start again from nothing" wipes every
// entry first (the back end saves a backup copy before deleting) and then
// hands over to the wizard.
// The form reads both lists on every render, so they always exist.
const NO_FIELD_ERRORS = { confirm_name: [], current_password: [] };

export function HouseholdAdminPanels({ householdName }) {
  const navigate = useNavigate();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmName, setConfirmName] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [detail, setDetail] = useState("");
  const [fieldErrors, setFieldErrors] = useState(NO_FIELD_ERRORS);

  const nameMatches = confirmName.trim().toLowerCase() === householdName.trim().toLowerCase();
  const canDelete = nameMatches && password !== "";

  function openConfirm() {
    setConfirmName("");
    setPassword("");
    setDetail("");
    setFieldErrors(NO_FIELD_ERRORS);
    setConfirmOpen(true);
  }

  async function reset(e) {
    e.preventDefault();
    if (!canDelete || busy) return;
    setBusy(true);
    setDetail("");
    setFieldErrors(NO_FIELD_ERRORS);
    try {
      const answer = await post("/api/household/reset/", {
        confirm_name: householdName.trim(),
        current_password: password,
      });
      // Everything on this page came from the old database, so head straight
      // for the wizard rather than showing stale screens.
      setConfirmOpen(false);
      // This tab unmounts on the way out, so the setup page shows the message.
      navigate("/onboarding", { state: { notice: answer?.backup
        ? `Household cleared. A copy was saved in the backups folder as ${answer.backup}.`
        : "Household cleared.", backup: answer?.backup || null } });
    } catch (err) {
      // DRF answers {field: [messages]} or {detail}; keep both apart so each
      // error shows under its own input.
      const body = err.body && typeof err.body === "object" ? err.body : {};
      setFieldErrors({
        confirm_name: body.confirm_name || [],
        current_password: body.current_password || [],
      });
      setDetail(typeof body.detail === "string" ? body.detail : err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <Panel title="Quick setup"
        sub="Add several pots, accounts, incomes, bills or a mortgage in one go. Nothing you already have is removed. To learn how each part works, use the setup guide.">
        <div className="flex flex-wrap gap-2">
          <Button color="primary" radius="full" onPress={() => navigate("/onboarding")}>
            Open quick setup
          </Button>
          <Button variant="flat" radius="full" onPress={() => navigate("/setup")}>
            Open setup guide
          </Button>
        </div>
      </Panel>

      <Panel title="Start again from nothing"
        sub="Deletes every entry, bill, income, pot, budget, account, mortgage, record and the change history. The household name, settings, people and their passwords stay. A copy of everything is saved first in the backups folder, so it can be restored.">
        <Button color="danger" variant="flat" radius="full" className="self-start" onPress={openConfirm}>
          Reset household...
        </Button>
      </Panel>

      <Modal isOpen={confirmOpen} onClose={() => setConfirmOpen(false)} placement="center" backdrop="blur">
        <ModalContent>
          <ModalHeader>Start again from nothing</ModalHeader>
          <ModalBody>
            <form onSubmit={reset} className="flex flex-col gap-3">
              <ErrorNote message={detail} />
              <Input label="Type the household name to confirm" placeholder={householdName}
                validationBehavior="aria"
                value={confirmName} onValueChange={setConfirmName}
                isInvalid={confirmName.trim() !== "" && !nameMatches}
                errorMessage={confirmName.trim() !== "" && !nameMatches ? "The name does not match." : undefined} />
              {fieldErrors.confirm_name.length > 0 && (
                <p className="text-xs text-danger">{fieldErrors.confirm_name[0]}</p>
              )}
              <Input type="password" label="Your password" autoComplete="current-password"
                validationBehavior="aria"
                value={password}
                onValueChange={(value) => {
                  setPassword(value);
                  setFieldErrors((old) => ({ ...old, current_password: [] }));
                }}
                isInvalid={fieldErrors.current_password.length > 0}
                errorMessage={fieldErrors.current_password[0]} />
              <div className="flex flex-wrap items-center gap-2">
                <Button type="submit" color="danger" radius="full" isLoading={busy} isDisabled={!canDelete}>
                  Delete everything
                </Button>
                <Button type="button" variant="light" radius="full" isDisabled={busy}
                  onPress={() => setConfirmOpen(false)}>
                  Cancel
                </Button>
              </div>
            </form>
          </ModalBody>
        </ModalContent>
      </Modal>
    </div>
  );
}

function HouseholdTab({ household, onSaved, isAdmin }) {
  const [name, setName] = useState(household.name);
  const [fiscal, setFiscal] = useState(String(household.fiscal_year_start_month));
  const { busy, error, message, run } = useAction();

  function save(e) {
    e.preventDefault();
    run(async () => {
      await patch("/api/household/", { name: name.trim(), fiscal_year_start_month: Number(fiscal) });
      await onSaved();
    }, "Household saved.");
  }

  return (
    <div className="flex flex-col gap-4">
      <Panel title="Household">
        <ErrorNote message={error} />
        <Success>{message}</Success>
        <form onSubmit={save} className="flex flex-col gap-4">
          <Input label="Household name" isRequired maxLength={100} value={name} isDisabled={!isAdmin} onValueChange={setName} />
          <Select label="Financial year starts in" description="Used by the ledger, reports and year close-out."
            disallowEmptySelection selectedKeys={[fiscal]} isDisabled={!isAdmin}
            onSelectionChange={(keys) => setFiscal([...keys][0])}>
            {MONTH_NAMES.map((month, i) => <SelectItem key={String(i + 1)}>{month}</SelectItem>)}
          </Select>
          {isAdmin
            ? <Button type="submit" color="primary" radius="full" className="self-start" isLoading={busy} isDisabled={!name.trim()}>Save</Button>
            : <p className="text-xs text-default-500">Only an admin can change household details.</p>}
        </form>
      </Panel>
      {isAdmin && <HouseholdAdminPanels householdName={household.name} />}
    </div>
  );
}

const emptyRate = () => ({ id: null, currency: "", date: toIsoDate(new Date()), rate: "" });

function MoneyTab({ household, onSaved, isAdmin, canWrite }) {
  const base = household.base_currency;
  const [currencies, setCurrencies] = useState(null);
  const [rates, setRates] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [choice, setChoice] = useState(base);
  const [form, setForm] = useState(emptyRate);
  const currencyAction = useAction();
  const rateAction = useAction();

  const loadRates = async () => setRates(await getAllPages("/api/exchange-rates/"));

  useEffect(() => {
    Promise.all([get("/api/currencies/").then((d) => setCurrencies(d.currencies)), loadRates()])
      .catch((e) => setLoadError(e.message));
  }, []);

  function saveCurrency(e) {
    e.preventDefault();
    currencyAction.run(async () => {
      await patch("/api/household/", { base_currency: choice });
      setBaseCurrency(choice);
      await Promise.all([loadRates(), onSaved()]);
    }, "Household currency saved.");
  }

  async function saveRate(e) {
    e.preventDefault();
    const body = { currency: form.currency, date: form.date, rate: form.rate.trim() };
    const ok = await rateAction.run(async () => {
      if (form.id) await put(`/api/exchange-rates/${form.id}/`, body);
      else await post("/api/exchange-rates/", body);
      await loadRates();
    }, "Exchange rate saved.");
    if (ok) setForm(emptyRate());
  }

  async function removeRate(row) {
    if (!(await confirmDialog(`Delete the ${row.currency} rate dated ${formatDate(row.date)}?`))) return;
    rateAction.run(async () => {
      await del(`/api/exchange-rates/${row.id}/`);
      await loadRates();
    });
  }

  if (loadError) return <ErrorNote message={loadError} />;
  if (!currencies || !rates) return <Loading label="Loading money settings..." />;

  const foreign = currencies.filter((c) => c.code !== base);
  const rateValid = form.currency && form.date && Number(form.rate) > 0;

  return (
    <div className="flex flex-col gap-4">
      <Panel title="Household currency" sub="Totals, charts and new entries use this currency.">
        <ErrorNote message={currencyAction.error} />
        <Success>{currencyAction.message}</Success>
        <form onSubmit={saveCurrency} className="flex flex-wrap items-end gap-3">
          <Select label="Currency" className="min-w-0 max-w-sm" disallowEmptySelection selectedKeys={[choice]}
            isDisabled={!isAdmin} onSelectionChange={(keys) => setChoice([...keys][0])}>
            {/* One plain string, or HeroUI shows the chosen value as blank. */}
            {currencies.map((c) => <SelectItem key={c.code} textValue={`${c.code} - ${c.label}`}>{`${c.code} - ${c.label}`}</SelectItem>)}
          </Select>
          {isAdmin && (
            <Button type="submit" color="primary" radius="full" isLoading={currencyAction.busy} isDisabled={choice === base}>
              Save currency
            </Button>
          )}
        </form>
        {!isAdmin && <p className="text-xs text-default-500">Only an admin can change the household currency.</p>}
      </Panel>

      <Panel title="Exchange rates"
        sub={`Needed before you record money in another currency. Enter what 1 unit is worth in ${base}. The latest rate on or before an entry's date is used.`}>
        <ErrorNote message={rateAction.error} />
        <Success>{rateAction.message}</Success>
        {rates.length === 0 && <p className="text-sm text-default-500">No exchange rates yet.</p>}
        {rates.map((row) => (
          <div key={row.id} className="flex flex-wrap items-center gap-3 rounded-xl px-2 py-2 hover:bg-default-100">
            <span className="min-w-0 flex-1">
              <span className="font-semibold">1 {row.currency} = {Number(row.rate)} {base}</span>
              <span className="block text-xs text-default-500">from {formatDate(row.date)}</span>
            </span>
            {canWrite && (
              <>
                <Button size="sm" variant="flat" radius="full"
                  onPress={() => setForm({ id: row.id, currency: row.currency, date: row.date, rate: String(Number(row.rate)) })}>
                  Edit
                </Button>
                <Button size="sm" variant="flat" color="danger" radius="full" onPress={() => removeRate(row)}>Delete</Button>
              </>
            )}
          </div>
        ))}
        {canWrite && (
          <form onSubmit={saveRate} className="grid gap-3 sm:grid-cols-3">
            <Select label="Currency" selectedKeys={foreign.some((c) => c.code === form.currency) ? [form.currency] : []}
              onSelectionChange={(keys) => setForm({ ...form, currency: [...keys][0] || "" })}>
              {foreign.map((c) => <SelectItem key={c.code} textValue={`${c.code} - ${c.label}`}>{`${c.code} - ${c.label}`}</SelectItem>)}
            </Select>
            <Input type="date" label="From date" value={form.date} onValueChange={(date) => setForm({ ...form, date })} />
            <Input label={`Worth in ${base}`} inputMode="decimal" value={form.rate} onValueChange={(rate) => setForm({ ...form, rate })} />
            <div className="flex gap-2 sm:col-span-3">
              <Button type="submit" color="primary" radius="full" isLoading={rateAction.busy} isDisabled={!rateValid}>
                {form.id ? "Save rate" : "Add rate"}
              </Button>
              {form.id && <Button variant="light" radius="full" onPress={() => setForm(emptyRate())}>Cancel</Button>}
            </div>
          </form>
        )}
      </Panel>
    </div>
  );
}

function PotRow({ pot, canWrite, onPatch, onDelete }) {
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(pot.name);
  const [picking, setPicking] = useState(false);

  async function saveName(e) {
    e.preventDefault();
    if (!name.trim()) return;
    if (await onPatch(pot, { name: name.trim() })) setRenaming(false);
  }

  return (
    <div className="rounded-xl px-2 py-2 hover:bg-default-100">
      <div className="flex flex-wrap items-center gap-3">
        {canWrite ? (
          <Button isIconOnly radius="full" className="h-5 w-5 min-w-5 shrink-0 border border-default-300" style={{ background: pot.color }}
            aria-label={`Change colour of ${pot.name}`} aria-expanded={picking} onPress={() => setPicking((v) => !v)} />
        ) : (
          <span aria-hidden="true" className="h-3 w-3 shrink-0 rounded-full" style={{ background: pot.color }} />
        )}
        {renaming ? (
          <form onSubmit={saveName} className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            <Input size="sm" aria-label={`New name for ${pot.name}`} autoFocus maxLength={80} className="min-w-0 flex-1"
              value={name} onValueChange={setName} />
            <Button size="sm" type="submit" color="primary" radius="full" isDisabled={!name.trim()}>Save</Button>
            <Button size="sm" variant="light" radius="full" onPress={() => { setRenaming(false); setName(pot.name); }}>Cancel</Button>
          </form>
        ) : (
          <>
            <span className="min-w-0 flex-1 truncate font-semibold">{pot.name}</span>
            {canWrite && (
              <>
                <Button size="sm" variant="flat" radius="full" onPress={() => setRenaming(true)}>Rename</Button>
                <Button size="sm" color="danger" variant="flat" radius="full" onPress={() => onDelete(pot)}>Delete</Button>
              </>
            )}
          </>
        )}
      </div>
      {picking && (
        <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label={`Colours for ${pot.name}`}>
          {POT_COLORS.map((color) => (
            <Button key={color} isIconOnly radius="full" aria-label={`Use colour ${color}`} aria-pressed={pot.color.toLowerCase() === color}
              className={`h-7 w-7 min-w-7 ${pot.color.toLowerCase() === color ? "ring-2 ring-foreground ring-offset-2" : ""}`}
              style={{ background: color }}
              onPress={async () => { if (await onPatch(pot, { color })) setPicking(false); }} />
          ))}
        </div>
      )}
    </div>
  );
}

function PotsTab({ canWrite }) {
  const [pots, setPots] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [name, setName] = useState("");
  const { busy, error, run } = useAction();
  const load = async () => setPots(await getAllPages("/api/pots/"));
  useEffect(() => { load().catch((e) => setLoadError(e.message)); }, []);

  async function addPot(e) {
    e.preventDefault();
    if (!name.trim()) return;
    if (await run(async () => { await post("/api/pots/", { name: name.trim() }); await load(); })) setName("");
  }

  const patchPot = (pot, body) => run(async () => { await patch(`/api/pots/${pot.id}/`, body); await load(); });

  async function deletePot(pot) {
    if (!(await confirmDialog(`Delete the pot "${pot.name}"? Its transactions stay, but the pot disappears from balances.`))) return;
    run(async () => { await del(`/api/pots/${pot.id}/`); await load(); });
  }

  if (loadError) return <ErrorNote message={loadError} />;
  if (!pots) return <Loading label="Loading pots..." />;

  return (
    <Panel title="Savings pots" sub="Goals and balances are on the Pots and goals page.">
      <ErrorNote message={error} />
      {!canWrite && <p className="text-sm text-default-500">You have view-only access.</p>}
      {canWrite && (
        <form onSubmit={addPot} className="flex flex-wrap items-end gap-3">
          <Input label="New pot name" placeholder="e.g. Holiday" maxLength={80} className="min-w-0 flex-1" value={name} onValueChange={setName} />
          <Button type="submit" color="primary" radius="full" isLoading={busy} isDisabled={!name.trim()}>Add pot</Button>
        </form>
      )}
      {pots.length === 0 && <p className="text-sm text-default-500">No pots yet.</p>}
      <div className="flex flex-col gap-1">
        {pots.map((pot) => <PotRow key={pot.id} pot={pot} canWrite={canWrite} onPatch={patchPot} onDelete={deletePot} />)}
      </div>
    </Panel>
  );
}

const EMPTY_PERSON = { full_name: "", email: "", password: "", permission_role: "MEMBER" };

function MemberRow({ member, isSelf, isAdmin, busy, onRole, onCredentials, onRemove }) {
  const [open, setOpen] = useState(false);
  const [creds, setCreds] = useState({ email: member.email, password: "" });

  async function save(e) {
    e.preventDefault();
    const body = {};
    if (creds.email.trim() && creds.email.trim() !== member.email) body.email = creds.email.trim();
    if (creds.password) body.password = creds.password;
    if (await onCredentials(member, body)) {
      setOpen(false);
      setCreds((c) => ({ ...c, password: "" }));
    }
  }

  return (
    <div className="rounded-xl px-2 py-2 hover:bg-default-100">
      <div className="flex flex-wrap items-center gap-3">
        <Avatar name={member.initials || member.display_name.slice(0, 2)} color={ROLE_COLOR[member.permission_role] || "default"} />
        <div className="min-w-0 flex-1">
          {/* A div, not a p: the Chip renders block elements. */}
          <div className="truncate font-semibold">
            {member.display_name}{isSelf && <Chip size="sm" variant="flat" color="primary" className="ml-2">you</Chip>}
          </div>
          <p className="truncate text-sm text-default-500">{member.email}</p>
        </div>
        {isAdmin && !isSelf ? (
          <>
            <Select size="sm" className="w-36" aria-label={`Role for ${member.display_name}`} disallowEmptySelection
              selectedKeys={[member.permission_role]} onSelectionChange={(keys) => onRole(member, [...keys][0])}>
              {ROLES.map(([v, label]) => <SelectItem key={v}>{label}</SelectItem>)}
            </Select>
            <Button size="sm" variant="flat" radius="full" onPress={() => setOpen((v) => !v)}>
              {open ? "Cancel" : "Reset sign-in"}
            </Button>
            <Button size="sm" variant="flat" color="danger" radius="full" isDisabled={busy} onPress={() => onRemove(member)}>Remove</Button>
          </>
        ) : (
          <Chip size="sm" variant="flat" color={ROLE_COLOR[member.permission_role] || "default"}>{roleLabel(member.permission_role)}</Chip>
        )}
      </div>
      {open && (
        <form onSubmit={save} className="mt-3 grid gap-3 sm:grid-cols-2">
          <Input type="email" label="Sign-in email" value={creds.email} onValueChange={(email) => setCreds({ ...creds, email })} />
          <Input type="password" label="New password" description="Leave blank to keep the current one." autoComplete="new-password"
            value={creds.password} onValueChange={(password) => setCreds({ ...creds, password })} />
          <Button type="submit" color="primary" radius="full" className="justify-self-start" isLoading={busy}
            isDisabled={!creds.password && (!creds.email.trim() || creds.email.trim() === member.email)}>
            Save
          </Button>
        </form>
      )}
    </div>
  );
}

function Invites() {
  const [invites, setInvites] = useState(null);
  const [role, setRole] = useState("MEMBER");
  const [copiedId, setCopiedId] = useState(null);
  const [shownLink, setShownLink] = useState("");
  const { busy, error, run } = useAction();
  useEffect(() => { run(async () => setInvites(await get("/api/invites/"))); }, []);

  function create(e) {
    e.preventDefault();
    run(async () => {
      const invite = await post("/api/invites/", { permission_role: role });
      setInvites((prev) => [invite, ...(prev || [])]);
    });
  }

  async function cancel(invite) {
    if (!(await confirmDialog("Cancel this invite link? It will stop working."))) return;
    run(async () => {
      await del(`/api/invites/${invite.id}/`);
      setInvites((prev) => prev.filter((i) => i.id !== invite.id));
    });
  }

  async function copy(invite) {
    const link = `${window.location.origin}/invite/${invite.token}`;
    try {
      await navigator.clipboard.writeText(link);
      setCopiedId(invite.id);
      setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // Clipboard can be blocked; show the link so it can be copied by hand.
      setShownLink(link);
    }
  }

  return (
    <Panel title="Invite by link" sub="The person opens the link and chooses their own password.">
      <ErrorNote message={error} />
      {shownLink && <Input readOnly label="Copy this invite link" value={shownLink} onFocus={(e) => e.target.select()} />}
      <form onSubmit={create} className="flex flex-wrap items-end gap-3">
        <Select label="Role for the new person" className="max-w-56" disallowEmptySelection selectedKeys={[role]}
          onSelectionChange={(keys) => setRole([...keys][0])}>
          {ROLES.map(([v, label]) => <SelectItem key={v}>{label}</SelectItem>)}
        </Select>
        <Button type="submit" variant="flat" color="primary" radius="full" isLoading={busy}>Create invite link</Button>
      </form>
      {invites?.map((invite) => {
        const expired = new Date(invite.expires_at) < new Date();
        return (
          <div key={invite.id} className="flex flex-wrap items-center gap-3 rounded-xl px-2 py-2 hover:bg-default-100">
            <Chip size="sm" variant="flat" color={expired ? "danger" : "primary"}>{roleLabel(invite.permission_role)}</Chip>
            <span className="flex-1 text-sm text-default-500">
              {expired ? "expired" : "expires"} {new Date(invite.expires_at).toLocaleDateString("en-GB")}
            </span>
            <Button size="sm" variant="flat" radius="full" onPress={() => copy(invite)}>
              {copiedId === invite.id ? "Copied" : "Copy link"}
            </Button>
            <Button size="sm" variant="light" color="danger" radius="full" onPress={() => cancel(invite)}>Cancel</Button>
          </div>
        );
      })}
    </Panel>
  );
}

function PeopleTab({ members, reload, isAdmin }) {
  const { me } = useAuth();
  const [form, setForm] = useState(EMPTY_PERSON);
  const { busy, error, message, run } = useAction();
  const field = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));

  async function add(e) {
    e.preventDefault();
    const ok = await run(async () => {
      await post("/api/members/", { ...form, full_name: form.full_name.trim(), email: form.email.trim() });
      await reload();
    }, "Account created. Give them the email and password you chose.");
    if (ok) setForm(EMPTY_PERSON);
  }

  const changeRole = (member, role) => run(async () => {
    await patch(`/api/members/${member.id}/`, { permission_role: role });
    await reload();
  });
  const resetCredentials = (member, body) => run(async () => {
    await patch(`/api/members/${member.id}/credentials/`, body);
    await reload();
  }, `Sign-in details for ${member.display_name} saved.`);

  async function remove(member) {
    if (!(await confirmDialog(`Remove ${member.display_name}? They will no longer be able to sign in.`))) return;
    run(async () => {
      await del(`/api/members/${member.id}/`);
      await reload();
    }, `${member.display_name} has been removed.`);
  }

  return (
    <div className="flex flex-col gap-4">
      <Panel title="People with access">
        <ErrorNote message={error} />
        <Success>{message}</Success>
        {members.map((m) => (
          <MemberRow key={m.id} member={m} isSelf={m.user_id === me.profile.user_id} isAdmin={isAdmin} busy={busy}
            onRole={changeRole} onCredentials={resetCredentials} onRemove={remove} />
        ))}
        {isAdmin
          ? <p className="text-xs text-default-500">You cannot change your own role or remove yourself. Change your password under Profile.</p>
          : <p className="text-xs text-default-500">Only an admin can add or change people.</p>}
      </Panel>

      {isAdmin && (
        <Panel title="Add a person" sub="Choose their sign-in email and first password, then tell them in person.">
          <form onSubmit={add} className="grid gap-3 sm:grid-cols-2">
            <Input label="Full name" isRequired maxLength={120} value={form.full_name} onValueChange={field("full_name")} />
            <Input type="email" label="Sign-in email" isRequired value={form.email} onValueChange={field("email")} />
            <Input type="password" label="First password" isRequired autoComplete="new-password" value={form.password} onValueChange={field("password")} />
            <Select label="Role" disallowEmptySelection selectedKeys={[form.permission_role]}
              onSelectionChange={(keys) => field("permission_role")([...keys][0])}>
              {ROLES.map(([v, label]) => <SelectItem key={v}>{label}</SelectItem>)}
            </Select>
            <Button type="submit" color="primary" radius="full" className="justify-self-start" isLoading={busy}>Create account</Button>
          </form>
        </Panel>
      )}
      {isAdmin && <Invites />}
    </div>
  );
}

const EMPTY_PASSWORD = { current_password: "", new_password: "", repeat: "" };

// The old floating text-size control, now a Settings panel. Same buttons,
// same saved value (mm-display-size) as the app used to write from the shell;
// the size is also applied to <html> right away, and Shell reads the saved
// value again on every start, so it still applies at app start.
function TextSizePanel() {
  const [size, setSize] = useState(() => {
    const saved = Number(localStorage.getItem("mm-display-size"));
    return DISPLAY_SIZES.includes(saved) ? saved : 95;
  });

  function change(next) {
    setSize(next);
    document.documentElement.dataset.displaySize = String(next);
    try {
      localStorage.setItem("mm-display-size", String(next));
    } catch {
      /* storage unavailable: the choice lasts for this session */
    }
  }

  return (
    <Panel title="Text size" sub="Makes all text in the app larger or smaller. Applies straight away and is remembered.">
      <SizeControl size={size} onChange={change} className="bg-default-100 self-start" />
    </Panel>
  );
}

// Admins only: turns the phone companion on or off through /api/phone-access/.
// GET and POST both answer {enabled, url, can_change}; the server answers 403
// for anyone else, so the panel itself is only drawn for admins.
function PhoneAccessPanel() {
  const access = useLoad("/api/phone-access/");
  const { busy, error, message, run } = useAction();
  const [enabled, setEnabled] = useState(null);

  // Mirror the server's answer into the switch while loading is quiet, so a
  // reload (or another device flipping the switch) moves it too.
  useEffect(() => {
    if (access.data && !busy) setEnabled(access.data.enabled);
  }, [access.data, busy]);

  function toggle(next) {
    run(async () => {
      const answer = await post("/api/phone-access/", { enabled: next });
      // Trust the server's answer over the optimistic flip.
      setEnabled(answer.enabled);
      access.reload();
    });
  }

  return (
    <Panel title="Use on your phone" sub="Lets a phone on the same Wi-Fi open this app.">
      <ErrorNote message={error} />
      <Success>{message}</Success>
      <ErrorNote message={access.error} onRetry={access.reload} />
      {!access.data && !access.error && <Loading label="Checking phone access..." />}
      {access.data && (
        <div className="flex flex-col gap-3">
          <Switch isSelected={Boolean(enabled)} isDisabled={!access.data.can_change || busy}
            onValueChange={toggle}>
            <span className="text-sm">Allow phones on this network</span>
          </Switch>
          {!access.data.can_change && (
            <p className="text-sm text-default-500">Change this on the computer that runs MoneyMatters.</p>
          )}
          {enabled && !access.data.url && (
            <p className="text-sm text-default-500">
              Close MoneyMatters and open it again to start. If Windows asks, allow access on private networks.
            </p>
          )}
          {access.data.url && (
            <p className="break-all text-sm text-default-500">
              On your phone, join the same Wi-Fi and open{" "}
              <Link className="text-[length:inherit] font-semibold" underline="always" href={access.data.url}>{access.data.url}</Link>
            </p>
          )}
          <p className="text-xs text-default-500">
            The connection is not encrypted, so use it on your home network only.
          </p>
        </div>
      )}
    </Panel>
  );
}

// Two protections for a computer the household shares: signing out when left
// alone, and a code that password recovery then asks for.
function PrivacyPanel() {
  const [minutes, setMinutes] = useState(() => String(lockMinutes()));
  const [saved, setSaved] = useState(false);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const { busy, error, message, run } = useAction();

  useEffect(() => { get("/api/me/recovery-code/").then((r) => setSaved(r.set)).catch(() => {}); }, []);

  const change = (remove) => run(async () => {
    const answer = await post("/api/me/recovery-code/", { current_password: password, remove });
    setSaved(answer.set);
    setCode(answer.code || "");
    setPassword("");
  }, remove ? "Recovery code removed." : "Write the code down now. It is not shown again.");

  return (
    <Panel title="Privacy on a shared computer">
      <Select label="Sign out when left alone for" className="max-w-xs" disallowEmptySelection selectedKeys={[minutes]}
        onSelectionChange={(keys) => { const value = [...keys][0]; setMinutes(value); setLockMinutes(value); }}>
        {LOCK_CHOICES.map(([value, label]) => <SelectItem key={value}>{label}</SelectItem>)}
      </Select>
      <p className="text-sm text-default-500">
        {saved
          ? "A recovery code is set: Forgot password asks for it before changing your password."
          : "Without a recovery code, anyone at this computer can use Forgot password to change your password."}
      </p>
      <ErrorNote message={error} />
      <Success>{message}</Success>
      {code && <p className="rounded-2xl bg-default-100 px-4 py-3 font-mono text-lg tracking-widest">{code}</p>}
      <Input type="password" label="Your password" autoComplete="current-password" value={password} onValueChange={setPassword} />
      <div className="flex flex-wrap gap-2">
        <Button color="primary" radius="full" isLoading={busy} isDisabled={!password} onPress={() => change(false)}>
          {saved ? "Make a new code" : "Make a recovery code"}
        </Button>
        {saved && (
          <Button variant="light" color="danger" radius="full" isDisabled={!password || busy} onPress={() => change(true)}>
            Remove code
          </Button>
        )}
      </div>
    </Panel>
  );
}

function ProfileTab({ onSaved, isAdmin }) {
  const { me } = useAuth();
  useHashScroll();
  const profile = me.profile;
  const [fullName, setFullName] = useState(profile.full_name || "");
  const [password, setPassword] = useState(EMPTY_PASSWORD);
  const nameAction = useAction();
  const emailAction = useAction();
  const [email, setEmail] = useState({ email: profile.email || "", current_password: "" });
  const passwordAction = useAction();
  const field = (key) => (value) => setPassword((p) => ({ ...p, [key]: value }));
  const mismatch = password.repeat !== "" && password.repeat !== password.new_password;

  function saveName(e) {
    e.preventDefault();
    nameAction.run(async () => {
      await patch("/api/me/profile/", { full_name: fullName.trim() });
      await onSaved();
    }, "Name saved.");
  }

  async function saveEmail(e) {
    e.preventDefault();
    const ok = await emailAction.run(async () => {
      await patch("/api/me/profile/", email);
      await onSaved();
    }, "Sign-in email changed.");
    if (ok) setEmail((v) => ({ ...v, current_password: "" }));
  }

  async function savePassword(e) {
    e.preventDefault();
    const ok = await passwordAction.run(() => post("/api/me/password/", {
      current_password: password.current_password,
      new_password: password.new_password,
    }), "Password changed.");
    if (ok) setPassword(EMPTY_PASSWORD);
  }

  return (
    <div className="flex flex-col gap-4">
      <Panel title="Your details">
        <ErrorNote message={nameAction.error} />
        <Success>{nameAction.message}</Success>
        <form onSubmit={saveName} className="flex flex-col gap-4">
          <Input label="Full name" isRequired maxLength={120} value={fullName} onValueChange={setFullName} />
          <Button type="submit" color="primary" radius="full" className="self-start" isLoading={nameAction.busy}
            isDisabled={!fullName.trim() || fullName.trim() === profile.full_name}>
            Save name
          </Button>
        </form>
        <p className="break-words text-sm text-default-500">
          {profile.email} · {roleLabel(profile.permission_role)} · joined {formatDate(profile.joined)}
        </p>
      </Panel>

      <Panel title="Change your sign-in email">
        <ErrorNote message={emailAction.error} />
        <Success>{emailAction.message}</Success>
        <form onSubmit={saveEmail} className="flex flex-col gap-3">
          <Input type="email" label="New sign-in email" value={email.email}
            onValueChange={(value) => setEmail((v) => ({ ...v, email: value }))} />
          <Input type="password" label="Current password" autoComplete="current-password" value={email.current_password}
            onValueChange={(value) => setEmail((v) => ({ ...v, current_password: value }))} />
          <Button type="submit" color="primary" radius="full" className="self-start" isLoading={emailAction.busy}
            isDisabled={!email.current_password || !email.email.trim() || email.email.trim() === profile.email}>
            Change email
          </Button>
        </form>
      </Panel>

      {/* #password is the anchor the sidebar and phone drawer link to. */}
      <div id="password">
        <Panel title="Change your password">
          <ErrorNote message={passwordAction.error} />
          <Success>{passwordAction.message}</Success>
          <form onSubmit={savePassword} className="flex flex-col gap-3">
            <Input type="password" label="Current password" autoComplete="current-password"
              value={password.current_password} onValueChange={field("current_password")} />
            <Input type="password" label="New password" autoComplete="new-password"
              value={password.new_password} onValueChange={field("new_password")} />
            <Input type="password" label="New password again" autoComplete="new-password"
              isInvalid={mismatch} errorMessage="The two new passwords do not match."
              value={password.repeat} onValueChange={field("repeat")} />
            <Button type="submit" color="primary" radius="full" className="self-start" isLoading={passwordAction.busy}
              isDisabled={!password.current_password || !password.new_password || password.repeat !== password.new_password}>
              Change password
            </Button>
          </form>
        </Panel>
      </div>

      <PrivacyPanel />
      <TextSizePanel />
      {isAdmin && <PhoneAccessPanel />}
    </div>
  );
}

function fileSize(bytes) {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function BackupTab() {
  const [file, setFile] = useState(null);
  const inputRef = useRef(null);
  const backups = useLoad("/api/sync/backups/");
  const second = useLoad("/api/sync/backup-folder/");
  const [folder, setFolder] = useState("");
  const folderAction = useAction();
  // Both restore flows share the one modal: uploadRestoreOpen for the chosen
  // file, savedRestoreName (or null) for a row in the saved list.
  const [uploadRestoreOpen, setUploadRestoreOpen] = useState(false);
  const [savedRestoreName, setSavedRestoreName] = useState(null);

  function saveFolder(value) {
    folderAction.run(async () => {
      await post("/api/sync/backup-folder/", { folder: value });
      setFolder("");
      second.reload();
    }, value ? "Folder saved. A copy is made there as you use the app." : "Second copy switched off.");
  }

  async function restore(e) {
    e.preventDefault();
    if (!file) return;
    setUploadRestoreOpen(true);
  }

  async function confirmUploadRestore(password) {
    const body = new FormData();
    body.append("file", file);
    body.append("current_password", password);
    await api("/api/sync/restore/", { method: "POST", body });
    // Every screen holds data from the old database, so start afresh. The
    // reload wins over any modal close, so no cleanup is needed here.
    window.location.reload();
  }

  async function confirmSavedRestore(password) {
    await post("/api/sync/restore-saved/", { name: savedRestoreName, current_password: password });
    window.location.reload();
  }

  return (
    <div className="flex flex-col gap-4">
      <Panel title="Download a backup"
        sub="One file holds the whole household. Keep a copy somewhere safe, or restore it on another computer.">
        <Button as="a" download href="/api/sync/backup/" color="primary" variant="flat" radius="full" className="self-start">
          Download backup
        </Button>
      </Panel>

      <Panel title="Restore a backup" sub="A safety copy of the current data is kept before anything is replaced.">
        <form onSubmit={restore} className="flex flex-wrap items-center gap-3">
          <input ref={inputRef} type="file" accept=".sqlite3,.db,.sqlite" className="hidden" tabIndex={-1} aria-hidden="true"
            onChange={(e) => setFile(e.target.files[0] || null)} />
          <Button variant="bordered" radius="full" onPress={() => inputRef.current?.click()}>Choose backup file</Button>
          {file && <span className="break-all text-sm text-default-500">{file.name}</span>}
          <Button type="submit" color="danger" variant="flat" radius="full" isDisabled={!file}>Restore</Button>
        </form>
      </Panel>

      <Panel title="Saved backups" sub="A copy is made once a day, and before a reset. The last 14 daily copies are kept.">
        <ErrorNote message={backups.error} onRetry={backups.reload} />
        {!backups.data && !backups.error && <Loading label="Looking for backups..." />}
        {backups.data?.length === 0 && <p className="text-sm text-default-500">No saved backups yet.</p>}
        {backups.data?.map((b) => (
          <div key={b.name} className="flex flex-wrap justify-between gap-2 rounded-xl px-2 py-1 text-sm hover:bg-default-100">
            <span className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
              <span className="min-w-0 break-all font-semibold">{b.name}</span>
              {b.name.startsWith("before-reset") && <Chip size="sm" variant="flat">Before reset</Chip>}
            </span>
            <span className="flex items-center gap-2">
              <span className="text-default-500">
                {new Date(b.created).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })} · {fileSize(b.size)}
              </span>
              <Button size="sm" variant="flat" color="danger" radius="full"
                onPress={() => setSavedRestoreName(b.name)}>
                Restore
              </Button>
            </span>
          </div>
        ))}
      </Panel>

      <Panel title="Second copy" sub="Today's copy also goes to a folder you choose, such as a USB drive or a cloud-synced folder.">
        <ErrorNote message={second.error} onRetry={second.reload} />
        {!second.data && !second.error && <Loading label="Checking the folder..." />}
        {second.data && !second.data.folder && (
          <p className="text-sm text-default-500">
            Not set up. Copies kept only on this computer are lost if its disk fails.
          </p>
        )}
        {second.data?.folder && (
          <p className="break-all text-sm text-default-500">
            {second.data.folder}.{" "}
            {!second.data.connected ? "This folder cannot be reached now. The copy will be tried again."
              : second.data.latest ? `Latest copy: ${second.data.latest}` : "No copy there yet."}
          </p>
        )}
        <ErrorNote message={folderAction.error} />
        <Success>{folderAction.message}</Success>
        <form onSubmit={(e) => { e.preventDefault(); if (folder.trim()) saveFolder(folder.trim()); }}
          className="flex flex-wrap items-end gap-3">
          <Input label="Folder on this computer" placeholder="E:\\ or a cloud-synced folder" className="min-w-0 flex-1"
            value={folder} onValueChange={setFolder} />
          <Button type="submit" color="primary" radius="full" isLoading={folderAction.busy} isDisabled={!folder.trim()}>
            Use this folder
          </Button>
          {second.data?.folder && (
            <Button variant="light" color="danger" radius="full" onPress={() => saveFolder("")}>Stop copying</Button>
          )}
        </form>
      </Panel>

      <PasswordConfirmModal isOpen={uploadRestoreOpen} onClose={() => setUploadRestoreOpen(false)}
        title="Restore this backup"
        text="Everything in the app is replaced with this backup. Changes made since it was taken will be gone."
        confirmLabel="Restore" onConfirm={confirmUploadRestore} />
      <PasswordConfirmModal isOpen={savedRestoreName !== null} onClose={() => setSavedRestoreName(null)}
        title="Put back this copy"
        text={`Everything in the app is replaced with the copy ${savedRestoreName ?? ""}.`}
        confirmLabel="Put it back" onConfirm={confirmSavedRestore} />
    </div>
  );
}

function CategoriesTab() {
  const [categories, setCategories] = useCategories();
  return (
    <Panel title="Categories" sub="The names offered wherever you choose a category.">
      <CategoryEditor categories={categories} onSaved={setCategories} />
    </Panel>
  );
}

export default function Settings() {
  const { me, refresh } = useAuth();
  const isAdmin = me.profile.permission_role === "ADMIN";
  const canWrite = me.profile.permission_role !== "VIEWER";
  // The tab lives in the address so other pages can link straight to one.
  const [params, setParams] = useSearchParams();
  const { data, error, reload } = useLoad("/api/household/");

  // Profile edits change both the member list and the signed-in user.
  const saved = async () => { reload(); await refresh(); };

  const tabs = ["household", "money", "categories", "pots", "people", "profile", ...(isAdmin ? ["backup"] : [])];
  const selected = tabs.includes(params.get("tab")) ? params.get("tab") : "household";

  return (
    <>
      <PageHead title="Settings" sub="Your household, money, people and account." />
      <ErrorNote message={error} onRetry={reload} />
      {!data && !error && <Loading label="Loading settings..." />}
      {data && (
        <Tabs aria-label="Settings sections" radius="full" selectedKey={selected}
          onSelectionChange={(key) => setParams({ tab: String(key) }, { replace: true })}
          className="mb-3 w-full min-w-0 max-w-full" classNames={{ tabList: "flex-nowrap overflow-x-auto", base: "max-w-full" }}>
          <Tab key="household" title="Household">
            <HouseholdTab household={data.household} onSaved={saved} isAdmin={isAdmin} />
          </Tab>
          <Tab key="money" title="Money">
            <MoneyTab household={data.household} onSaved={saved} isAdmin={isAdmin} canWrite={canWrite} />
          </Tab>
          {canWrite && <Tab key="categories" title="Categories"><CategoriesTab /></Tab>}
          <Tab key="pots" title="Pots"><PotsTab canWrite={canWrite} /></Tab>
          <Tab key="people" title="People">
            <PeopleTab members={data.members} reload={reload} isAdmin={isAdmin} />
          </Tab>
          <Tab key="profile" title="Profile"><ProfileTab onSaved={saved} isAdmin={isAdmin} /></Tab>
          {isAdmin && <Tab key="backup" title="Backup"><BackupTab /></Tab>}
        </Tabs>
      )}
    </>
  );
}
