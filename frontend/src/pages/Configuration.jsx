import { Fragment, useEffect, useState } from "react";
import {
  Autocomplete,
  AutocompleteItem,
  Button,
  Input,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  Select,
  SelectItem,
} from "@heroui/react";
import { api, currency, get, setBaseCurrency } from "../api";
import { useAuth } from "../auth";

// Same built-in categories the Transactions page suggests, expenses first
// then income; the API also accepts any free-text name, so this list is a
// convenience, not a fence.
const CATEGORIES = ["Housing", "Bills", "Food", "Children", "Transport",
  "Home", "Health", "Fun", "Car", "Savings", "Other",
  "Salary", "Bonus", "Interest", "Dividends", "Gift", "Refund"];
// Owner is now free text: rows may hold a real member name, so the dropdowns
// are built from /api/household/ members. These labels only cover the legacy
// stored codes, kept so old rows still display nicely.
const LEGACY_OWNER_LABELS = { JOINT: "Joint", A: "Member A", B: "Member B" };
const ownerLabel = (v) => LEGACY_OWNER_LABELS[v] || v;

// Mirrors Pot.PALETTE in ledger/models.py: the picker offers the same six
// dashboard colours; the API accepts any valid #rrggbb.
const POT_COLORS = ["#3d5a99", "#7c5cc4", "#e08a3c", "#e3c04b", "#d45555", "#6fa8dc"];

// Money arrives as a decimal string ("35.50"); keep the edit form's amount
// in text so the field is editable, and validate before saving.
function positiveAmount(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export default function Configuration() {
  const { me, refresh } = useAuth();
  const canWrite = me.profile.permission_role !== "VIEWER";
  const isAdmin = me.profile.permission_role === "ADMIN";

  const [pots, setPots] = useState(null);
  const [recurring, setRecurring] = useState(null);
  const [error, setError] = useState("");

  // The household record carries the base currency; currencyInfo carries the
  // list of supported codes for the single base-currency picker below.
  const [household, setHousehold] = useState(null);
  // Household members feed the "Who pays" dropdowns with their real names.
  const [members, setMembers] = useState([]);
  const [currencyChoice, setCurrencyChoice] = useState("");
  const [savingCurrency, setSavingCurrency] = useState(false);
  const [currencyInfo, setCurrencyInfo] = useState(null);

  // Pots: name-only edits happen inline; new pots use this form.
  const [potName, setPotName] = useState("");
  const [addingPot, setAddingPot] = useState(false);
  // Key of the pot currently being renamed inline, and its draft name.
  const [renamingPot, setRenamingPot] = useState(null);
  const [renameValue, setRenameValue] = useState("");
  // Key of the pot whose colour palette is open, while a pick is saving.
  const [colourFor, setColourFor] = useState(null);
  const [savingColour, setSavingColour] = useState(false);

  // Recurring items: add form plus the edit modal (same shape as the row).
  // Amounts are always in the household's single base currency.
  const [form, setForm] = useState({ name: "", amount: "", owner: "JOINT", category: "Bills", budget: "" });
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(null);
  const [editForm, setEditForm] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    Promise.all([
      get("/api/pots/"),
      get("/api/recurring-expenses/"),
      get("/api/currencies/"),
      get("/api/household/"),
    ])
      .then(([potList, rec, cur, hh]) => {
        if (!alive) return;
        setPots(potList.results || potList);
        setRecurring(rec.results);
        setCurrencyInfo(cur);
        setHousehold(hh.household);
        setMembers(hh.members || []);
        setCurrencyChoice(hh.household.base_currency);
      })
      .catch((e) => alive && setError(e.message));
    return () => { alive = false; };
  }, []);

  async function addPot(e) {
    e.preventDefault();
    const name = potName.trim();
    if (!name) return;
    setAddingPot(true);
    setError("");
    try {
      // The API assigns position and colour, so only the name is sent.
      const created = await api("/api/pots/", { method: "POST", body: { name } });
      setPots((prev) => [...prev, created]);
      setPotName("");
    } catch (err) {
      setError(err.message);
    } finally {
      setAddingPot(false);
    }
  }

  async function savePotName(pot) {
    const name = renameValue.trim();
    if (!name || name === pot.name) {
      setRenamingPot(null);
      return;
    }
    setError("");
    try {
      const updated = await api(`/api/pots/${pot.id}/`, { method: "PATCH", body: { name } });
      setPots((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    } catch (err) {
      setError(err.message);
    } finally {
      setRenamingPot(null);
    }
  }

  async function removePot(pot) {
    if (!window.confirm(`Delete the pot "${pot.name}"? Its transactions stay, but lose the pot link.`)) return;
    setError("");
    try {
      await api(`/api/pots/${pot.id}/`, { method: "DELETE" });
      setPots((prev) => prev.filter((p) => p.id !== pot.id));
    } catch (err) {
      setError(err.message);
    }
  }

  // Colour change: PATCH the pot, swap the row in place, close the palette.
  async function savePotColor(pot, color) {
    setSavingColour(true);
    setError("");
    try {
      const updated = await api(`/api/pots/${pot.id}/`, { method: "PATCH", body: { color } });
      setPots((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      setColourFor(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingColour(false);
    }
  }

  // The currency picker exists only on the Household currency card, so new
  // and edited items always record in the household base currency.
  function recurringPayload(entry) {
    return {
      name: entry.name.trim(),
      amount: positiveAmount(entry.amount),
      owner: entry.owner,
      category: entry.category.trim(),
      budget: entry.budget === "" || entry.budget === null ? null : positiveAmount(entry.budget),
      currency: currencyInfo?.base_currency || "GBP",
    };
  }

  async function addRecurring(e) {
    e.preventDefault();
    const payload = recurringPayload(form);
    if (!payload.name || payload.amount === null || !payload.category) {
      setError("A recurring item needs a name, an amount above zero and a category.");
      return;
    }
    setAdding(true);
    setError("");
    try {
      const created = await api("/api/recurring-expenses/", { method: "POST", body: payload });
      setRecurring((prev) => [...prev, created]);
      setForm({ name: "", amount: "", owner: "JOINT", category: "Bills", budget: "" });
    } catch (err) {
      setError(err.message);
    } finally {
      setAdding(false);
    }
  }

  function openEdit(item) {
    if (!canWrite) return;
    setError("");
    setEditing(item);
    setEditForm({
      name: item.name,
      amount: String(item.amount),
      owner: item.owner,
      category: item.category,
      budget: item.budget === null ? "" : String(item.budget),
    });
  }

  async function saveEdit() {
    const payload = recurringPayload(editForm);
    if (!payload.name || payload.amount === null || !payload.category) {
      setError("A recurring item needs a name, an amount above zero and a category.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const updated = await api(`/api/recurring-expenses/${editing.id}/`, { method: "PUT", body: payload });
      setRecurring((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
      setEditing(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function removeRecurring(item) {
    if (!window.confirm(`Delete the recurring item "${item.name}"?`)) return;
    setError("");
    try {
      await api(`/api/recurring-expenses/${item.id}/`, { method: "DELETE" });
      setRecurring((prev) => prev.filter((x) => x.id !== item.id));
    } catch (err) {
      setError(err.message);
    }
  }

  // The household currency is the app-wide one: every entry records in it,
  // so saving here re-points the money formatter and refreshes the auth
  // state that seeds it.
  async function saveCurrency(e) {
    e.preventDefault();
    if (!currencyChoice || currencyChoice === household?.base_currency) return;
    setSavingCurrency(true);
    setError("");
    try {
      const updated = await api("/api/household/", {
        method: "PATCH",
        body: { base_currency: currencyChoice },
      });
      setHousehold(updated);
      setBaseCurrency(updated.base_currency);
      refresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingCurrency(false);
    }
  }

  if ((error && !pots) || !pots || !recurring || !currencyInfo || !household) {
    return <div className={error && !pots ? "auth-error" : "note"} role="alert">
      {error || "Loading configuration..."}
    </div>;
  }

  const monthlyTotal = recurring.reduce((s, x) => s + Number(x.amount), 0);
  const currencies = currencyInfo.currencies;
  const baseCurrency = currencyInfo.base_currency;
  // Joint plus every real member name. A stored value not in the list (a
  // legacy A/B row) is appended in the edit modal so it stays selectable.
  const ownerChoices = ["JOINT", ...members.map((m) => m.display_name).filter(Boolean)];
  const editOwnerChoices = editForm && !ownerChoices.includes(editForm.owner)
    ? [...ownerChoices, editForm.owner]
    : ownerChoices;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Configuration</h1>
          <p className="sub">Set up the household once: savings pots, income types and the standing monthly items.</p>
        </div>
      </div>

      {error && <div className="auth-error" role="alert">{error}</div>}
      {!canWrite && (
        <div className="note">You have view-only access, so configuration is read-only for you.</div>
      )}

      <div className="card">
        <div className="card-head">
          <h2>Household currency</h2>
          <span className="chip active">Chosen once: every entry, table and chart uses it</span>
        </div>
        <p className="note">
          Every amount you record &mdash; transactions and recurring items alike &mdash;
          is stored in this currency. Changing it re-points the money formatter
          across the whole app. Older entries recorded in another currency keep
          their code and convert into this one on the Dashboard.
        </p>
        <form onSubmit={saveCurrency} className="form-inline">
          <div className="field" style={{ marginBottom: 0 }}>
            <label>Currency</label>
            <Select aria-label="Household currency" selectedKeys={[currencyChoice]}
              isDisabled={!isAdmin}
              onSelectionChange={(keys) => setCurrencyChoice([...keys][0])}
              /* Wide enough for the longest option label ("XAF - Central
                 African CFA franc") so the trigger never clips it. */
              className="w-[340px] max-w-full" variant="bordered">
              {/* The label must be ONE plain string: HeroUI renders the
                  selected value from the item's textValue, and the collection
                  only derives that from string children. With multiple pieces
                  (code, dash, label) the trigger shows the selection as empty. */}
              {currencies.map((c) => <SelectItem key={c.code} textValue={`${c.code} — ${c.label}`}>{`${c.code} — ${c.label}`}</SelectItem>)}
            </Select>
          </div>
          {isAdmin && (
            <Button type="submit" color="primary" radius="full" isLoading={savingCurrency}
              isDisabled={!currencyChoice || currencyChoice === household.base_currency}>
              {savingCurrency ? "Saving..." : "Save currency"}
            </Button>
          )}
        </form>
      </div>

      <div className="card">
        <div className="card-head">
          <h2>Savings pots</h2>
          <span className="chip active">Columns in the Ledger, slices in the Dashboard</span>
        </div>
        {pots.length === 0 ? (
          <p className="note">No pots yet. Add the first one below.</p>
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Pot</th>
                  <th className="col-narrow">Colour</th>
                  {canWrite && <th className="col-actions" aria-label="Actions" />}
                </tr>
              </thead>
              <tbody>
                {pots.map((p) => (
                  <Fragment key={p.id}>
                  <tr>
                    <td>
                      {renamingPot === p.id ? (
                        <Input
                          aria-label={`Rename ${p.name}`}
                          autoFocus
                          value={renameValue}
                          onValueChange={setRenameValue}
                          className="max-w-[260px]"
                          variant="bordered"
                          onKeyDown={(e) => {
                            if (e.key === "Enter") { e.preventDefault(); savePotName(p); }
                            if (e.key === "Escape") setRenamingPot(null);
                          }}
                          onBlur={() => savePotName(p)}
                        />
                      ) : (
                        <button
                          type="button"
                          className="plain-text-btn"
                          /* Inline rename: click the name to edit it, Enter
                             saves, Escape cancels. A plain button keeps the
                             table row itself free of click conflicts. */
                          disabled={!canWrite}
                          onClick={() => { setRenamingPot(p.id); setRenameValue(p.name); }}
                          style={canWrite ? { cursor: "text", textDecoration: "underline dotted" } : undefined}
                          title={canWrite ? "Click to rename" : undefined}
                        >
                          {p.name}
                        </button>
                      )}
                    </td>
                    <td className="col-narrow">
                      {/* Click the swatch to open the palette below the row.
                          Viewers get the swatch as a plain visual. */}
                      {canWrite ? (
                        <button
                          type="button"
                          className="plain-text-btn"
                          aria-label={`Change colour of pot ${p.name}`}
                          title="Click to change colour"
                          onClick={() => setColourFor(colourFor === p.id ? null : p.id)}
                          style={{
                            display: "inline-block", width: 16, height: 16,
                            borderRadius: 4, background: p.color,
                            border: colourFor === p.id ? "2px solid var(--text)" : "1px solid var(--border)",
                            cursor: "pointer", verticalAlign: "middle",
                          }}
                        />
                      ) : (
                        <span aria-hidden="true" style={{
                          display: "inline-block", width: 14, height: 14,
                          borderRadius: 4, background: p.color,
                        }} />
                      )}
                    </td>
                    {canWrite && (
                      <td className="col-actions">
                        <Button size="sm" color="danger" variant="flat" radius="full"
                          aria-label={`Delete pot ${p.name}`}
                          onPress={() => removePot(p)}>
                          Delete
                        </Button>
                      </td>
                    )}
                  </tr>
                  {colourFor === p.id && (
                    <tr>
                      <td colSpan={canWrite ? 3 : 2} style={{ paddingBottom: "var(--sp-3)" }}>
                        <div className="colour-picker" role="group" aria-label={`Colours for pot ${p.name}`}>
                          <span className="note-inline">Colour for {p.name}:</span>
                          {POT_COLORS.map((c) => (
                            <button
                              key={c}
                              type="button"
                              className="plain-text-btn colour-dot"
                              aria-label={`Set pot ${p.name} colour to ${c}`}
                              disabled={savingColour}
                              /* The current colour stays marked but is not
                                 re-saved: clicking it just closes the row. */
                              style={{
                                background: c,
                                ...(p.color.toLowerCase() === c ? { outline: "2px solid var(--text)", outlineOffset: 1 } : {}),
                              }}
                              onClick={() => (p.color.toLowerCase() === c
                                ? setColourFor(null)
                                : savePotColor(p, c))}
                            />
                          ))}
                        </div>
                      </td>
                    </tr>
                  )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {canWrite && (
          <form onSubmit={addPot} className="form-inline" style={{ marginTop: "var(--sp-3)" }}>
            <div className="field" style={{ marginBottom: 0 }}>
              <label>New pot</label>
              <Input
                aria-label="New pot name"
                required maxLength={80}
                placeholder="e.g. Emergency fund"
                value={potName}
                onValueChange={setPotName}
                className="max-w-[260px]"
                variant="bordered"
              />
            </div>
            <Button type="submit" color="primary" radius="full"
              isLoading={addingPot} isDisabled={!potName.trim()}>
              {addingPot ? "Adding..." : "Add pot"}
            </Button>
          </form>
        )}
      </div>

      <div className="card">
        <div className="card-head">
          <h2>Income types</h2>
          <span className="chip active">Free text: a new name on any transaction appears here</span>
        </div>
        <p className="note" style={{ marginBottom: 0 }}>
          Every entry on the Transactions page carries a category. Income
          entries (and refunds) use categories like Salary or Savings; the
          household is not locked to a fixed list, so new income types need
          no setup - just record the first transaction under the new name.
          Suggested categories: {CATEGORIES.join(", ")}.
        </p>
      </div>

      <div className="card">
        <div className="card-head">
          <h2>Recurring items</h2>
          <span className="chip active">Skip a month on the Expenses page</span>
        </div>
        {recurring.length === 0 ? (
          <p className="note">No recurring items yet. Add the first one below.</p>
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Category</th>
                  <th className="col-narrow">Owner</th>
                  <th className="col-narrow num">Monthly</th>
                  <th className="col-narrow num">Budget</th>
                  {canWrite && <th className="col-actions" aria-label="Actions" />}
                </tr>
              </thead>
              <tbody>
                {recurring.map((x) => (
                  <tr
                    key={x.id}
                    onClick={canWrite ? () => openEdit(x) : undefined}
                    style={canWrite ? { cursor: "pointer" } : undefined}
                    title={canWrite ? "Click to edit" : undefined}
                  >
                    <td>{x.name}</td>
                    <td>{x.category}</td>
                    <td className="col-narrow">{ownerLabel(x.owner)}</td>
                    <td className="col-narrow num">{currency(x.amount, x.currency)}{x.currency !== baseCurrency && <span className="note-inline"> {x.currency}</span>}</td>
                    <td className="col-narrow num">{x.budget !== null ? <>{currency(x.budget, x.currency)}{x.currency !== baseCurrency && <span className="note-inline"> {x.currency}</span>}</> : <span className="note-inline">&mdash;</span>}</td>
                    {canWrite && (
                      <td className="col-actions">
                        <Button size="sm" color="danger" variant="flat" radius="full"
                          aria-label={`Delete recurring item ${x.name}`}
                          onClick={(e) => { e.stopPropagation(); removeRecurring(x); }}>
                          Delete
                        </Button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {recurring.length > 0 && (
          <div className="recur-total">
            <span>All-in monthly total</span>
            <span>{currency(monthlyTotal)}</span>
          </div>
        )}
        {canWrite && (
          <form onSubmit={addRecurring} className="form-grid tight" style={{ marginTop: "var(--sp-3)" }}>
            <div className="field">
              <label>Name</label>
              <Input aria-label="Recurring item name" required maxLength={120}
                value={form.name} onValueChange={(name) => setForm({ ...form, name })}
                className="max-w-[260px]" variant="bordered" />
            </div>
            <div className="field">
              <label>Amount per month</label>
              {/* Prefix shows the household currency code: it is no longer
                  picked per item, only once on the Household currency card. */}
              <Input aria-label="Recurring item amount" inputMode="decimal" placeholder="0.00"
                value={form.amount} onValueChange={(amount) => setForm({ ...form, amount })}
                className="max-w-[180px]" variant="bordered"
                startContent={<span className="text-sm opacity-70 pl-1">{baseCurrency}</span>} />
            </div>
            <div className="field">
              <label>Who pays</label>
              <Select aria-label="Recurring item owner" selectedKeys={[form.owner]}
                onSelectionChange={(keys) => setForm({ ...form, owner: [...keys][0] })}
                className="max-w-[180px]" variant="bordered">
                {ownerChoices.map((v) => <SelectItem key={v}>{ownerLabel(v)}</SelectItem>)}
              </Select>
            </div>
            <div className="field">
              <label>Category</label>
              {/* Items must be objects: HeroUI's collection cache is a
                  WeakMap keyed by item value, so plain strings crash. */}
              <Autocomplete
                aria-label="Recurring item category"
                selectedKey={CATEGORIES.includes(form.category) ? form.category : null}
                /* The selection key is the category name itself (each
                   item's key is item.name), so it is used directly. */
                onSelectionChange={(key) => setForm({ ...form, category: key == null ? "" : String(key) })}
                onInputChange={(value) => setForm({ ...form, category: value })}
                allowsCustomValue
                items={CATEGORIES.map((name) => ({ name }))}
                className="max-w-[180px]"
                variant="bordered"
              >
                {(item) => <AutocompleteItem key={item.name}>{item.name}</AutocompleteItem>}
              </Autocomplete>
            </div>
            <div className="field">
              <label>Budget (optional)</label>
              <Input aria-label="Recurring item budget" inputMode="decimal" placeholder="0.00"
                value={form.budget} onValueChange={(budget) => setForm({ ...form, budget })}
                className="max-w-[180px]" variant="bordered"
                startContent={<span className="text-sm opacity-70 pl-1">{baseCurrency}</span>} />
            </div>
            <div className="field">
              <Button type="submit" color="primary" radius="full"
                isLoading={adding} isDisabled={!form.name.trim() || positiveAmount(form.amount) === null}>
                {adding ? "Adding..." : "Add item"}
              </Button>
            </div>
          </form>
        )}
      </div>

      <Modal isOpen={Boolean(editing)} onClose={() => setEditing(null)} size="lg" backdrop="blur">
        <ModalContent>
          {() => editForm && (
            <>
              <ModalHeader className="flex flex-col gap-1">Edit recurring item</ModalHeader>
              <ModalBody>
                <form className="form-grid" onSubmit={(e) => { e.preventDefault(); saveEdit(); }}>
                  <div className="field">
                    <label>Name</label>
                    <Input aria-label="Edit recurring item name" required maxLength={120}
                      value={editForm.name} onValueChange={(name) => setEditForm({ ...editForm, name })}
                      className="max-w-[260px]" variant="bordered" />
                  </div>
                  <div className="field">
                    <label>Amount per month</label>
                    <Input aria-label="Edit recurring item amount" inputMode="decimal"
                      value={editForm.amount} onValueChange={(amount) => setEditForm({ ...editForm, amount })}
                      className="max-w-[180px]" variant="bordered"
                      startContent={<span className="text-sm opacity-70 pl-1">{baseCurrency}</span>} />
                  </div>
                  <div className="field">
                    <label>Who pays</label>
                    <Select aria-label="Edit recurring item owner" selectedKeys={[editForm.owner]}
                      onSelectionChange={(keys) => setEditForm({ ...editForm, owner: [...keys][0] })}
                      className="max-w-[180px]" variant="bordered">
                      {editOwnerChoices.map((v) => <SelectItem key={v}>{ownerLabel(v)}</SelectItem>)}
                    </Select>
                  </div>
                  <div className="field">
                    <label>Category</label>
                    <Input aria-label="Edit recurring item category" required maxLength={40}
                      value={editForm.category} onValueChange={(category) => setEditForm({ ...editForm, category })}
                      className="max-w-[180px]" variant="bordered" />
                  </div>
                  <div className="field">
                    <label>Budget (optional)</label>
                    <Input aria-label="Edit recurring item budget" inputMode="decimal"
                      value={editForm.budget} onValueChange={(budget) => setEditForm({ ...editForm, budget })}
                      className="max-w-[180px]" variant="bordered"
                      startContent={<span className="text-sm opacity-70 pl-1">{baseCurrency}</span>} />
                  </div>
                </form>
              </ModalBody>
              <ModalFooter>
                <Button variant="light" onPress={() => setEditing(null)}>Cancel</Button>
                <Button color="primary" radius="full" isLoading={saving}
                  isDisabled={!editForm.name.trim() || positiveAmount(editForm.amount) === null}
                  onPress={saveEdit}>
                  {saving ? "Saving..." : "Save changes"}
                </Button>
              </ModalFooter>
            </>
          )}
        </ModalContent>
      </Modal>
    </>
  );
}