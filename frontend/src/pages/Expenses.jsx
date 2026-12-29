import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import {
  Button, Card, CardBody, Chip, Input, Modal, ModalBody, ModalContent, ModalFooter, ModalHeader,
  Select, SelectItem, Switch, Table, TableBody, TableCell, TableColumn, TableHeader, TableRow,
  useDisclosure,
} from "@heroui/react";
import { api, currency, get } from "../api";
import { useAuth } from "../auth";
import { PageHead, Stat, StatRow } from "../components/ui";

const CATEGORIES = ["Housing", "Bills", "Food", "Children", "Transport",
  "Home", "Health", "Fun", "Car", "Savings", "Other"];
// Owner is now free text: rows may hold a real member name, so the dropdown
// is built from /api/household/ members. These labels only cover the legacy
// stored codes, kept so old rows still display nicely.
const LEGACY_OWNER_LABELS = { JOINT: "Joint", A: "Member A", B: "Member B" };
const ownerLabel = (v) => LEGACY_OWNER_LABELS[v] || v;
const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export default function Expenses() {
  const location = useLocation();
  const { me } = useAuth();
  const canWrite = me.profile.permission_role !== "VIEWER";
  const year = new Date().getFullYear();

  const [expenses, setExpenses] = useState(null);
  const [error, setError] = useState("");
  // Currency codes from /api/currencies/; new rows start in the base currency.
  const [currencyInfo, setCurrencyInfo] = useState(null);
  // Household members feed the "Who pays" options with their real names.
  const [members, setMembers] = useState([]);
  const [form, setForm] = useState({ name: "", amount: "", owner: "JOINT", category: "Bills", budget: "", currency: "" });
  const [adding, setAdding] = useState(false);
  const modal = useDisclosure();
  // The amount editor targets one expense and one month of the current year.
  const amountModal = useDisclosure();
  const [editing, setEditing] = useState(null);
  const [savingAmount, setSavingAmount] = useState(false);

  useEffect(() => {
    let alive = true;
    Promise.all([get("/api/recurring-expenses/"), get("/api/currencies/"), get("/api/household/")])
      .then(([d, cur, hh]) => {
        if (!alive) return;
        setExpenses(d.results);
        setCurrencyInfo(cur);
        setMembers(hh.members || []);
        setForm((f) => ({ ...f, currency: cur.base_currency }));
      })
      .catch((e) => alive && setError(e.message));
    return () => { alive = false; };
  }, []);

  async function addExpense(e) {
    e.preventDefault();
    setAdding(true);
    setError("");
    try {
      const created = await api("/api/recurring-expenses/", {
        method: "POST",
        body: {
          name: form.name,
          amount: Number(form.amount),
          owner: form.owner,
          category: form.category,
          budget: form.budget === "" ? null : Number(form.budget),
          currency: currencyInfo.base_currency,
        },
      });
      setExpenses((prev) => [...prev, created]);
      setForm({ name: "", amount: "", owner: "JOINT", category: "Bills", budget: "", currency: currencyInfo.base_currency });
      modal.onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setAdding(false);
    }
  }

  async function removeExpense(id) {
    if (!window.confirm("Delete this recurring expense?")) return;
    setError("");
    try {
      await api(`/api/recurring-expenses/${id}/`, { method: "DELETE" });
      setExpenses((prev) => prev.filter((x) => x.id !== id));
    } catch (err) {
      setError(err.message);
    }
  }

  async function toggleMonth(expense, month) {
    const key = `${year}-${String(month).padStart(2, "0")}`;
    // Optimistic flip: the server answers with the new skipped_months list.
    setExpenses((prev) => prev.map((x) => {
      if (x.id !== expense.id) return x;
      const skipped = x.skipped_months.filter((k) => k !== key);
      return { ...x, skipped_months: x.skipped_months.includes(key) ? skipped : [...skipped, key] };
    }));
    try {
      const updated = await api(`/api/recurring-expenses/${expense.id}/toggle/`, {
        method: "POST",
        body: { year, month },
      });
      setExpenses((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
    } catch (err) {
      // Restore the old state so the grid never lies about what is saved.
      setExpenses((prev) => prev.map((x) => (x.id === expense.id ? expense : x)));
      setError(err.message);
    }
  }

  function replaceExpense(updated) {
    setExpenses((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
  }

  async function togglePaid(expense, month) {
    setError("");
    try {
      replaceExpense(await api(`/api/recurring-expenses/${expense.id}/paid/`, {
        method: "POST",
        body: { year, month },
      }));
    } catch (err) {
      setError(err.message);
    }
  }

  function openAmountEditor(expense, month) {
    const current = expense.month_amounts[`${year}-${String(month).padStart(2, "0")}`] ?? "";
    setEditing({ expense, month, value: current });
    amountModal.onOpen();
  }

  // An empty box clears the override so the usual monthly amount applies again.
  async function saveAmount(e) {
    e.preventDefault();
    setSavingAmount(true);
    setError("");
    try {
      replaceExpense(await api(`/api/recurring-expenses/${editing.expense.id}/amount/`, {
        method: "POST",
        body: { year, month: editing.month, amount: editing.value === "" ? null : editing.value },
      }));
      amountModal.onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingAmount(false);
    }
  }

  if (error && !expenses) return <p className="text-danger" role="alert">{error}</p>;
  if (!expenses || !currencyInfo) return <p className="text-default-500">Loading expenses...</p>;

  const baseCurrency = currencyInfo.base_currency;
  // Joint plus every real member name; a stored value not in the list (a
  // legacy row) still displays via ownerLabel so nothing looks blank.
  const ownerChoices = ["JOINT", ...members.map((m) => m.display_name).filter(Boolean)];
  const monthKey = (month) => `${year}-${String(month).padStart(2, "0")}`;
  const isOn = (x, month) => !x.skipped_months.includes(monthKey(month));
  // What a month costs: its own amount when one is set, else the usual amount.
  const amountIn = (x, month) => Number(x.month_amounts[monthKey(month)] ?? x.amount);
  const monthTotal = (month) => expenses.reduce((s, x) => s + (isOn(x, month) ? amountIn(x, month) : 0), 0);
  const thisMonth = new Date().getMonth() + 1;
  const yearCost = MONTH_SHORT.reduce((s, _, i) => s + monthTotal(i + 1), 0);
  // The totals add raw figures; flag it when rows are in mixed currencies so
  // the number is not read as a single-currency figure.
  const mixedCurrency = expenses.some((x) => x.currency !== baseCurrency);

  return (
    <>
      <PageHead
        title={location.pathname === "/bills" ? "Recurring bills" : "Expenses"}
        sub={location.pathname === "/bills"
          ? "Standing monthly costs. Switch a month off when one does not apply, like a term-time-only cost."
          : "Recurring costs and monthly switches. Record one-off spending on the Transactions page."}
      >
        {canWrite && (
          <Button color="primary" radius="full" onPress={modal.onOpen}>New recurring expense</Button>
        )}
      </PageHead>

      {error && <p className="mb-4 text-danger" role="alert">{error}</p>}
      {!canWrite && (
        <p className="mb-4 text-sm text-default-500">You have view-only access, so expenses are read-only for you.</p>
      )}

      <StatRow>
        <Stat label="This month" value={currency(monthTotal(thisMonth))} hint={mixedCurrency ? "Mixed currencies" : undefined} />
        <Stat label="Recurring items" value={String(expenses.length)} />
        <Stat label="Cost per month, all in" value={currency(expenses.reduce((s, x) => s + Number(x.amount), 0))} />
        <Stat label={`Cost for ${year}`} value={currency(yearCost)} />
      </StatRow>

      <Card shadow="md" radius="lg">
        <CardBody className="p-4">
          <p className="mb-3 px-1 text-sm text-default-500">Use a switch to include or skip a month. It saves straight away.</p>
          <div className="table-scroll overflow-x-auto" tabIndex={0} aria-label="Scroll recurring expenses">
            <Table aria-label="Recurring expenses by month" removeWrapper>
              <TableHeader>
                {[
                  <TableColumn key="exp" className="min-w-40">EXPENSE</TableColumn>,
                  <TableColumn key="amt" align="end">MONTHLY</TableColumn>,
                  <TableColumn key="bud" align="end">BUDGET</TableColumn>,
                  <TableColumn key="now" align="end" className="min-w-52">THIS MONTH</TableColumn>,
                  ...MONTH_SHORT.map((m) => <TableColumn key={m} align="center">{m.toUpperCase()}</TableColumn>),
                  <TableColumn key="act" align="end">{" "}</TableColumn>,
                ]}
              </TableHeader>
              <TableBody emptyContent="No recurring expenses yet. Add the first one with New recurring expense.">
                {expenses.map((x) => (
                  <TableRow key={x.id}>
                    {[
                      <TableCell key="n">
                        <p className="font-semibold">{x.name}</p>
                        <p className="text-xs text-default-500">{x.category}</p>
                        <Chip size="sm" variant="dot" color="primary" className="mt-1">{ownerLabel(x.owner)}</Chip>
                      </TableCell>,
                      <TableCell key="a" className="text-right font-bold tabular-nums">
                        {currency(x.amount, x.currency)}
                        {x.currency !== baseCurrency && <span className="text-xs font-normal text-default-500"> {x.currency}</span>}
                      </TableCell>,
                      <TableCell key="b" className="text-right tabular-nums">
                        {x.budget !== null ? currency(x.budget, x.currency) : "-"}
                      </TableCell>,
                      <TableCell key="now" className="text-right">
                        <p className="font-bold tabular-nums">{currency(amountIn(x, thisMonth), x.currency)}</p>
                        {x.month_amounts[monthKey(thisMonth)] !== undefined && (
                          <p className="text-xs text-default-500">Changed from {currency(x.amount, x.currency)}</p>
                        )}
                        {canWrite && isOn(x, thisMonth) && (
                          <div className="mt-1 flex justify-end gap-1">
                            <Button size="sm" variant="flat" radius="full" onPress={() => openAmountEditor(x, thisMonth)}>
                              Edit amount
                            </Button>
                            <Button size="sm" radius="full" variant={x.paid_months.includes(monthKey(thisMonth)) ? "solid" : "flat"}
                              color="success" onPress={() => togglePaid(x, thisMonth)}>
                              {x.paid_months.includes(monthKey(thisMonth)) ? "Paid" : "Mark paid"}
                            </Button>
                          </div>
                        )}
                        {!isOn(x, thisMonth) && <p className="text-xs text-default-500">Skipped</p>}
                      </TableCell>,
                      ...MONTH_SHORT.map((label, i) => {
                        const month = i + 1;
                        const on = isOn(x, month);
                        return (
                          <TableCell key={label}>
                            <div className="flex justify-center">
                              <Switch size="sm" isSelected={on} isDisabled={!canWrite}
                                aria-label={`${x.name} in ${label}: ${on ? "included" : "skipped"}`}
                                onValueChange={() => toggleMonth(x, month)} />
                            </div>
                          </TableCell>
                        );
                      }),
                      <TableCell key="d" className="text-right">
                        {canWrite && (
                          <Button size="sm" color="danger" variant="light" radius="full" onPress={() => removeExpense(x.id)}>
                            Delete
                          </Button>
                        )}
                      </TableCell>,
                    ]}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardBody>
      </Card>

      <Modal isOpen={amountModal.isOpen} onOpenChange={amountModal.onOpenChange} placement="center">
        <ModalContent>
          {(close) => editing && (
            <form onSubmit={saveAmount}>
              <ModalHeader>{editing.expense.name} in {MONTH_SHORT[editing.month - 1]} {year}</ModalHeader>
              <ModalBody>
                <Input label="Amount for this month" type="number" step="0.01" min="0" autoFocus
                  value={editing.value}
                  description={`Leave empty to use the usual ${currency(editing.expense.amount, editing.expense.currency)}.`}
                  onValueChange={(value) => setEditing({ ...editing, value })}
                  startContent={<span className="text-sm text-default-500">{editing.expense.currency}</span>} />
              </ModalBody>
              <ModalFooter>
                <Button radius="full" variant="flat" onPress={close}>Cancel</Button>
                <Button type="submit" color="primary" radius="full" isLoading={savingAmount}>Save amount</Button>
              </ModalFooter>
            </form>
          )}
        </ModalContent>
      </Modal>

      <Modal isOpen={modal.isOpen} onOpenChange={modal.onOpenChange} placement="center">
        <ModalContent>
          {(close) => (
            <form onSubmit={addExpense}>
              <ModalHeader>New recurring expense</ModalHeader>
              <ModalBody>
                <Input label="Name" isRequired maxLength={120} value={form.name} autoFocus
                  onValueChange={(name) => setForm({ ...form, name })} />
                {/* Prefix shows the household currency: picked once on the
                    Configuration page, not per expense. */}
                <Input label="Amount per month" isRequired type="number" step="0.01" min="0.01" value={form.amount}
                  onValueChange={(amount) => setForm({ ...form, amount })}
                  startContent={<span className="text-sm text-default-500">{baseCurrency}</span>} />
                <Select label="Who pays" disallowEmptySelection selectedKeys={[form.owner]}
                  onSelectionChange={(keys) => setForm({ ...form, owner: [...keys][0] })}>
                  {ownerChoices.map((v) => <SelectItem key={v}>{ownerLabel(v)}</SelectItem>)}
                </Select>
                <Select label="Category" disallowEmptySelection selectedKeys={[form.category]}
                  onSelectionChange={(keys) => setForm({ ...form, category: [...keys][0] })}>
                  {CATEGORIES.map((c) => <SelectItem key={c}>{c}</SelectItem>)}
                </Select>
                <Input label="Monthly budget" placeholder="Optional" type="number" step="0.01" min="0" value={form.budget}
                  onValueChange={(budget) => setForm({ ...form, budget })}
                  startContent={<span className="text-sm text-default-500">{baseCurrency}</span>} />
              </ModalBody>
              <ModalFooter>
                <Button radius="full" variant="flat" onPress={close}>Cancel</Button>
                <Button type="submit" color="primary" radius="full" isLoading={adding}
                  isDisabled={!form.name || !form.amount}>
                  {adding ? "Adding..." : "Save expense"}
                </Button>
              </ModalFooter>
            </form>
          )}
        </ModalContent>
      </Modal>
    </>
  );
}
