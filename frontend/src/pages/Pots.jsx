import { useEffect, useState } from "react";
import {
  Button,
  Card,
  CardBody,
  DatePicker,
  Input,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  Progress,
  Select,
  SelectItem,
} from "@heroui/react";
import { parseDate } from "@internationalized/date";
import { api, currency, get } from "../api";
import { useAuth } from "../auth";
import { PageHead, Stat, StatRow } from "../components/ui";

// Goal amounts use the household's base currency, like pot balances.
const KIND_OPTIONS = [
  ["POT_REFUND", "Refund to pot"],
  ["POT_INTEREST", "Interest earned to pot"],
];

function todayIso() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export default function Pots() {
  const { me } = useAuth();
  const canWrite = me.profile.permission_role !== "VIEWER";

  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [baseCurrency, setBase] = useState("GBP");
  const [adding, setAdding] = useState(false);
  const [potName, setPotName] = useState("");
  const [topUp, setTopUp] = useState(null); // pot being topped up
  const [amount, setAmount] = useState("");
  const [kind, setKind] = useState("POT_REFUND");
  const [saving, setSaving] = useState(false);
  const [goalPot, setGoalPot] = useState(null);
  const [goalAmount, setGoalAmount] = useState("");
  const [goalDate, setGoalDate] = useState(null);

  useEffect(() => {
    let alive = true;
    Promise.all([get("/api/dashboard/"), get("/api/currencies/")])
      .then(([dash, cur]) => {
        if (!alive) return;
        setData(dash);
        setBase(cur.base_currency);
      })
      .catch((e) => alive && setError(e.message));
    return () => { alive = false; };
  }, []);

  if (error && !data) return <p className="text-danger" role="alert">{error}</p>;
  if (!data) return <p className="text-default-500">Loading pots...</p>;

  const pots = data.pots;
  const total = Number(data.pot_total);
  const largestPot = pots.reduce((best, p) => (best === null || Number(p.balance) > Number(best.balance) ? p : best), null);

  const amountValue = Number(amount);
  const amountValid = Number.isFinite(amountValue) && amountValue > 0;
  const goalValid = goalAmount.trim() === "" || (Number.isFinite(Number(goalAmount)) && Number(goalAmount) > 0);

  async function saveGoal() {
    if (!goalPot || !goalValid || saving) return;
    setSaving(true);
    setError("");
    try {
      const updated = await api(`/api/pots/${goalPot.id}/`, {
        method: "PATCH", body: { goal_amount: goalAmount.trim() || null, goal_date: goalDate?.toString() || null },
      });
      setData((prev) => ({ ...prev, pots: prev.pots.map((pot) => pot.id === updated.id ? { ...pot, ...updated } : pot) }));
      setGoalPot(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function addPot() {
    const name = potName.trim();
    if (!name) return;
    setSaving(true);
    setError("");
    try {
      // The API assigns position and colour from the household palette.
      const created = await api("/api/pots/", { method: "POST", body: { name } });
      setData((prev) => ({
        ...prev,
        pots: [...prev.pots, { id: created.id, name: created.name, color: created.color, balance: "0.00" }],
      }));
      setPotName("");
      setAdding(false);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function topUpPot() {
    if (!topUp || !amountValid) return;
    setSaving(true);
    setError("");
    try {
      await api("/api/transactions/", {
        method: "POST",
        body: {
          date: todayIso(),
          kind,
          category: "Savings",
          amount: amountValue,
          currency: baseCurrency,
          notes: `Added to ${topUp.name}`,
          pot: topUp.id,
        },
      });
      // The balance lives on the dashboard aggregate, so re-read it rather
      // than adjusting the figure by hand.
      const fresh = await get("/api/dashboard/");
      setData(fresh);
      setTopUp(null);
      setAmount("");
      setKind("POT_REFUND");
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function removePot(pot) {
    if (!window.confirm(`Remove the pot "${pot.name}"? Its transactions stay, but lose the pot link.`)) return;
    setError("");
    try {
      await api(`/api/pots/${pot.id}/`, { method: "DELETE" });
      setData((prev) => ({ ...prev, pots: prev.pots.filter((p) => p.id !== pot.id) }));
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <>
      <PageHead
        title="Pots and goals"
        sub="Pots are slices of your savings, so money is never counted twice. Balances come from the pot transactions recorded against each pot."
      >
        {canWrite && (
          <Button color="primary" radius="full" onPress={() => setAdding(true)}>New pot</Button>
        )}
      </PageHead>

      <StatRow cols={3}>
        <Stat label="In pots" value={currency(total)} />
        <Stat label="Pots" value={String(pots.length)} hint="Savings slices, each with its own colour" />
        <Stat label="Largest pot" value={largestPot ? currency(largestPot.balance) : "--"}
          hint={largestPot ? largestPot.name : undefined} />
      </StatRow>

      {error && <p className="mb-4 text-sm text-danger" role="alert">{error}</p>}

      {pots.length === 0 ? (
        <Card shadow="md" radius="lg">
          <CardBody className="p-6 text-center text-sm text-default-500">
            No pots yet.{" "}
            {canWrite ? "Create one with the button above." : "Ask an admin to create one."}
          </CardBody>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {pots.map((p) => (
            <Card key={p.id} shadow="md" radius="lg">
              <CardBody className="items-center gap-2 p-5 text-center">
                <span className="h-3 w-3 rounded-full" style={{ background: p.color }} aria-hidden="true" />
                <h2 className="text-lg font-bold">{p.name}</h2>
                <p className="text-2xl font-bold tabular-nums" style={{ color: p.color }}>{currency(p.balance)}</p>
                {p.goal_amount && <Progress className="w-full" aria-label={`${p.name} goal progress`} size="sm" showValueLabel
                  value={Math.max(0, Math.min(100, 100 * Number(p.balance) / Number(p.goal_amount)))}
                  label={`Goal ${currency(p.goal_amount)}`} />}
                {p.goal_date && <p className="text-xs text-default-500">Target date: {p.goal_date}</p>}
                {canWrite && (
                  <div className="mt-2 flex flex-wrap justify-center gap-2">
                    <Button size="sm" variant="flat" radius="full" onPress={() => setTopUp(p)}>Add money</Button>
                    <Button size="sm" variant="flat" radius="full" onPress={() => {
                      setGoalAmount(p.goal_amount || "");
                      setGoalDate(p.goal_date ? parseDate(p.goal_date) : null);
                      setGoalPot(p);
                    }}>Set goal</Button>
                    <Button size="sm" variant="light" color="danger" radius="full" onPress={() => removePot(p)}>Remove</Button>
                  </div>
                )}
              </CardBody>
            </Card>
          ))}
        </div>
      )}

      <Modal isOpen={goalPot !== null} onOpenChange={(open) => !open && setGoalPot(null)}>
        <ModalContent>
          <ModalHeader>Configure {goalPot?.name} goal</ModalHeader>
          <ModalBody>
            <Input size="sm" label={`Target amount (${baseCurrency})`} value={goalAmount} onValueChange={setGoalAmount} inputMode="decimal" description="Leave blank to clear the amount." />
            <DatePicker size="sm" label="Target date" value={goalDate} onChange={setGoalDate} />
            {goalDate && <Button size="sm" variant="light" onPress={() => setGoalDate(null)}>Clear date</Button>}
            {error && <p role="alert" className="text-danger text-sm">{error}</p>}
          </ModalBody>
          <ModalFooter>
            <Button variant="flat" onPress={() => setGoalPot(null)}>Cancel</Button>
            <Button color="primary" isLoading={saving} isDisabled={!goalValid} onPress={saveGoal}>Save goal</Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
      <Modal isOpen={adding} onOpenChange={setAdding}>
        <ModalContent>
          {(onClose) => (
            <>
              <ModalHeader>New pot</ModalHeader>
              <ModalBody className="gap-4">
                <div className="field">
                  <label>Name</label>
                  <Input aria-label="Pot name" maxLength={80} placeholder="Holiday fund"
                    value={potName} onValueChange={setPotName} variant="bordered" />
                </div>
                <p className="text-xs text-default-500">
                  The colour and order are assigned automatically from the household palette.
                </p>
              </ModalBody>
              <ModalFooter>
                <Button variant="light" radius="full" onPress={onClose}>Cancel</Button>
                <Button color="primary" radius="full" isDisabled={!potName.trim()} isLoading={saving} onPress={addPot}>
                  Create pot
                </Button>
              </ModalFooter>
            </>
          )}
        </ModalContent>
      </Modal>

      <Modal isOpen={topUp !== null} onOpenChange={(o) => !o && setTopUp(null)}>
        <ModalContent>
          {(onClose) => (
            <>
              <ModalHeader>Add money to {topUp?.name ?? ""}</ModalHeader>
              <ModalBody className="gap-4">
                <div className="field">
                  <label>How the money arrives</label>
                  <Select aria-label="Pot movement kind" selectedKeys={[kind]}
                    onSelectionChange={(keys) => setKind([...keys][0])} variant="bordered">
                    {KIND_OPTIONS.map(([v, label]) => <SelectItem key={v}>{label}</SelectItem>)}
                  </Select>
                </div>
                <div className="field">
                  <label>Amount</label>
                  <Input aria-label="Pot top-up amount" inputMode="decimal" placeholder="0.00"
                    value={amount} onValueChange={setAmount} variant="bordered"
                    startContent={<span className="pl-1 text-sm opacity-70">{baseCurrency}</span>} />
                </div>
              </ModalBody>
              <ModalFooter>
                <Button variant="light" radius="full" onPress={onClose}>Cancel</Button>
                <Button color="primary" radius="full" isDisabled={!amountValid} isLoading={saving} onPress={topUpPot}>
                  Add money
                </Button>
              </ModalFooter>
            </>
          )}
        </ModalContent>
      </Modal>
    </>
  );
}
