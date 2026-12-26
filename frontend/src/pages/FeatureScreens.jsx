import { useState } from "react";
import {
  Button,
  Card,
  CardBody,
  CardHeader,
  Checkbox,
  Chip,
  Input,
  Progress,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableColumn,
  TableHeader,
  TableRow,
  Tabs,
} from "@heroui/react";
import { PageHead, Stat, StatRow } from "../components/ui";

const money = (value, currency = "GBP") =>
  new Intl.NumberFormat("en-GB", { style: "currency", currency, maximumFractionDigits: 0 }).format(value || 0);

const today = () => new Date().toISOString().slice(0, 10);

export function Assistant() {
  const [messages, setMessages] = useState([{ from: "assistant", text: "Ask me about a household total, a bill, or a transaction." }]);
  const [question, setQuestion] = useState("");

  const send = () => {
    const trimmed = question.trim();
    if (!trimmed) return;
    setMessages((current) => [...current, { from: "you", text: trimmed }, { from: "assistant", text: "I can help explain the figures already recorded in MoneyMatters. Check the relevant page for the source data." }]);
    setQuestion("");
  };

  return (
    <>
      <PageHead title="Assistant" sub="Ask questions about the money already recorded in this household." />
      <div className="grid gap-4 lg:grid-cols-[240px_1fr]">
        <Card><CardHeader><h2 className="text-lg font-bold">Recent threads</h2></CardHeader><CardBody className="gap-2">
          <Button variant="flat" className="justify-start" onPress={() => setMessages([{ from: "assistant", text: "Ask me about a household total, a bill, or a transaction." }])}>New conversation</Button>
          <p className="text-sm text-default-500">Conversations are kept in this session until a storage policy is enabled.</p>
        </CardBody></Card>
        <Card><CardHeader><h2 className="text-lg font-bold">MoneyMatters assistant</h2></CardHeader><CardBody className="gap-4">
          <div className="flex min-h-64 flex-col gap-3 rounded-xl bg-default-50 p-4">
            {messages.map((message, index) => <div key={`${message.from}-${index}`} className={`max-w-xl rounded-2xl px-4 py-3 text-sm ${message.from === "you" ? "self-end bg-primary text-primary-foreground" : "bg-content1"}`}>{message.text}</div>)}
          </div>
          <div className="flex gap-2"><Input aria-label="Question" placeholder="Ask about your money" value={question} onValueChange={setQuestion} onKeyDown={(event) => event.key === "Enter" && send()} /><Button color="primary" onPress={send}>Send</Button></div>
          <p className="text-xs text-default-500">The assistant does not create or change financial records.</p>
        </CardBody></Card>
      </div>
    </>
  );
}

export function YearEnd() {
  const [checks, setChecks] = useState([false, false, false, false, false]);
  const [closed, setClosed] = useState(false);
  const items = ["Review unpaid bills", "Check recurring expenses", "Review pots and goals", "Reconcile transactions", "Download a backup"];
  const ready = checks.every(Boolean);
  return (
    <>
      <PageHead title="Year close-out" sub="Review the year before carrying its records forward."><Chip color={closed ? "success" : "warning"} variant="flat">{closed ? "Closed" : "Open"}</Chip></PageHead>
      <StatRow><Stat label="Money in" value={money(0)} hint="Recorded this year" /><Stat label="Spent" value={money(0)} hint="Recorded this year" /><Stat label="Saved" value={money(0)} hint="Money in minus spending" /><Stat label="Months recorded" value="0" /></StatRow>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card><CardHeader><h2 className="text-lg font-bold">Before you close</h2></CardHeader><CardBody className="gap-3">{items.map((item, index) => <Checkbox key={item} isSelected={checks[index]} onValueChange={(value) => setChecks((current) => current.map((checked, itemIndex) => itemIndex === index ? value : checked))}>{item}</Checkbox>)}<Button color="primary" isDisabled={!ready || closed} onPress={() => setClosed(true)}>Close year</Button><p className="text-xs text-default-500">Closing is a local review marker. It does not alter ledger records.</p></CardBody></Card>
        <Card><CardHeader><h2 className="text-lg font-bold">Carry into next year</h2></CardHeader><CardBody className="gap-3"><Checkbox defaultSelected>Keep recurring bills</Checkbox><Checkbox defaultSelected>Keep pot balances</Checkbox><Checkbox>Carry unpaid bills</Checkbox><Checkbox>Carry opening balances</Checkbox></CardBody></Card>
      </div>
    </>
  );
}

export function Challenge() {
  const [person, setPerson] = useState("You");
  const [done, setDone] = useState(() => new Set());
  const saved = [...done].reduce((sum, week) => sum + week, 0);
  return (
    <>
      <PageHead title="Savings challenge" sub="Tick off each weekly amount as it is saved."><Tabs selectedKey={person} onSelectionChange={setPerson} aria-label="Person"><Tab key="You" title="You" /><Tab key="Household member" title="Household member" /></Tabs></PageHead>
      <StatRow cols={3}><Stat hero label="Saved so far" value={money(saved)} hint="Full challenge total is £1,378" /><Stat label="Weeks done" value={`${done.size} of 52`} /><Stat label="Next payment" value={done.size < 52 ? money(done.size + 1) : "Complete"} /></StatRow>
      <Card><CardBody><div className="grid grid-cols-7 gap-2 sm:grid-cols-13">{Array.from({ length: 52 }, (_, index) => index + 1).map((week) => <Button key={week} size="sm" radius="full" variant={done.has(week) ? "solid" : "flat"} color={done.has(week) ? "success" : "default"} onPress={() => setDone((current) => { const next = new Set(current); next.has(week) ? next.delete(week) : next.add(week); return next; })}>{week}</Button>)}</div></CardBody></Card>
    </>
  );
}

export function Accounts() {
  const [balances, setBalances] = useState({ owned: "", owed: "" });
  const owned = Number(balances.owned) || 0;
  const owed = Number(balances.owed) || 0;
  return (
    <>
      <PageHead title="Accounts" sub="Record opening positions without mixing them into transaction history." />
      <StatRow cols={3}><Stat label="You own" value={money(owned)} /><Stat label="You owe" value={money(owed)} /><Stat hero label="Difference" value={money(owned - owed)} /></StatRow>
      <Card><CardHeader><h2 className="text-lg font-bold">Starting balances</h2></CardHeader><CardBody><div className="form-grid"><Input label="What you own" value={balances.owned} onValueChange={(value) => setBalances((current) => ({ ...current, owned: value }))} inputMode="decimal" /><Input label="What you owe" value={balances.owed} onValueChange={(value) => setBalances((current) => ({ ...current, owed: value }))} inputMode="decimal" /></div><p className="mt-3 text-xs text-default-500">These values are a planning view until an account model is enabled. They are not written to the ledger.</p></CardBody></Card>
    </>
  );
}

export function TBills() {
  const [bills, setBills] = useState([]);
  const [form, setForm] = useState({ country: "UK", face: "", rate: "", days: "" });
  const face = Number(form.face) || 0;
  const rate = Number(form.rate) || 0;
  const days = Number(form.days) || 0;
  const profit = face * rate * days / 36500;
  const add = () => { if (!face || !days) return; setBills((current) => [...current, { ...form, face, profit, maturity: new Date(Date.now() + days * 86400000).toISOString().slice(0, 10) }]); setForm({ country: "UK", face: "", rate: "", days: "" }); };
  return (
    <>
      <PageHead title="T-Bills" sub="Plan treasury bill purchases and estimate returns." ><Button color="primary" onPress={add}>Log a purchase</Button></PageHead>
      <StatRow cols={3}><Stat label="Invested" value={money(bills.reduce((sum, bill) => sum + bill.face, 0))} /><Stat label="Expected return" value={money(bills.reduce((sum, bill) => sum + bill.profit, 0))} /><Stat label="Purchases" value={String(bills.length)} /></StatRow>
      <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]"><Card><CardHeader><h2 className="text-lg font-bold">Purchases</h2></CardHeader><CardBody>{bills.length === 0 ? <p className="text-sm text-default-500">No purchases logged yet.</p> : <Table aria-label="T-Bill purchases"><TableHeader><TableColumn>COUNTRY</TableColumn><TableColumn>MATURITY</TableColumn><TableColumn>FACE VALUE</TableColumn><TableColumn>RETURN</TableColumn></TableHeader><TableBody>{bills.map((bill, index) => <TableRow key={`${bill.maturity}-${index}`}><TableCell>{bill.country}</TableCell><TableCell>{bill.maturity}</TableCell><TableCell>{money(bill.face)}</TableCell><TableCell>{money(bill.profit)}</TableCell></TableRow>)}</TableBody></Table>}</CardBody></Card><Card><CardHeader><h2 className="text-lg font-bold">Calculator</h2></CardHeader><CardBody className="gap-3"><Input label="Country" value={form.country} onValueChange={(value) => setForm((current) => ({ ...current, country: value }))} /><Input label="Face value" value={form.face} onValueChange={(value) => setForm((current) => ({ ...current, face: value }))} inputMode="decimal" /><Input label="Annual rate (%)" value={form.rate} onValueChange={(value) => setForm((current) => ({ ...current, rate: value }))} inputMode="decimal" /><Input label="Tenor (days)" value={form.days} onValueChange={(value) => setForm((current) => ({ ...current, days: value }))} inputMode="numeric" /><p className="text-sm text-default-500">Estimated profit: <strong>{money(profit)}</strong></p></CardBody></Card></div>
    </>
  );
}

export function Investments() {
  const [tab, setTab] = useState("roadmap");
  const [ideas, setIdeas] = useState([]);
  const [idea, setIdea] = useState("");
  return (
    <>
      <PageHead title="Investments" sub="Keep a simple roadmap for future investment decisions."><Button color="primary" onPress={() => { if (idea.trim()) { setIdeas((current) => [...current, idea.trim()]); setIdea(""); } }}>Add idea</Button></PageHead>
      <Tabs selectedKey={tab} onSelectionChange={setTab} aria-label="Investment views"><Tab key="roadmap" title="Roadmap" /><Tab key="pipeline" title="Pipeline" /><Tab key="returns" title="Savings returns" /></Tabs>
      <Card className="mt-4"><CardBody className="gap-4">{tab === "roadmap" && <><h2 className="text-lg font-bold">Roadmap</h2><p className="text-sm text-default-500">No investment commitments have been recorded.</p></>}{tab === "pipeline" && <><Input label="New idea" value={idea} onValueChange={setIdea} placeholder="Index fund, bond, or property" />{ideas.map((item) => <div key={item} className="flex items-center justify-between rounded-xl bg-default-50 px-4 py-3"><span>{item}</span><Chip size="sm" variant="flat">Idea</Chip></div>)}</>}{tab === "returns" && <p className="text-sm text-default-500">Returns will appear here after investment records are connected to a household data source.</p>}</CardBody></Card>
    </>
  );
}

export function Projects() {
  const [projects, setProjects] = useState([]);
  const [name, setName] = useState("");
  const add = () => { if (!name.trim()) return; setProjects((current) => [...current, { name: name.trim(), stages: [false, false, false, false] }]); setName(""); };
  return (
    <>
      <PageHead title="Property and projects" sub="Track staged payments for a project or large purchase."><div className="flex gap-2"><Input aria-label="Project name" placeholder="Project name" value={name} onValueChange={setName} /><Button color="primary" onPress={add}>New project</Button></div></PageHead>
      {projects.length === 0 && <Card><CardBody><p className="text-sm text-default-500">No projects yet. Add one to create four staged payment checkpoints.</p></CardBody></Card>}
      <div className="grid gap-4 lg:grid-cols-2">{projects.map((project, projectIndex) => { const complete = project.stages.filter(Boolean).length; return <Card key={`${project.name}-${projectIndex}`}><CardHeader className="flex items-center justify-between"><h2 className="text-lg font-bold">{project.name}</h2><Chip color={complete === 4 ? "success" : "warning"} variant="flat">{complete}/4 paid</Chip></CardHeader><CardBody className="gap-3"><Progress value={complete * 25} color="success" />{project.stages.map((paid, stageIndex) => <Checkbox key={stageIndex} isSelected={paid} onValueChange={(value) => setProjects((current) => current.map((item, index) => index === projectIndex ? { ...item, stages: item.stages.map((stageValue, itemStageIndex) => itemStageIndex === stageIndex ? value : stageValue) } : item))}>Stage {stageIndex + 1}</Checkbox>)}</CardBody></Card>; })}</div>
    </>
  );
}

export function Fees() {
  const [fees, setFees] = useState([]);
  const [person, setPerson] = useState("");
  const [amount, setAmount] = useState("");
  const add = () => { if (!person.trim() || !(Number(amount) > 0)) return; setFees((current) => [...current, { person: person.trim(), total: Number(amount), paid: 0, payments: [] }]); setPerson(""); setAmount(""); };
  const pay = (index) => setFees((current) => current.map((fee, feeIndex) => feeIndex === index ? { ...fee, paid: Math.min(fee.total, fee.paid + 1), payments: [...fee.payments, { date: today(), amount: 1 }] } : fee));
  return (
    <>
      <PageHead title="Fees" sub="Track fee balances and payment history by person."><div className="flex gap-2"><Input aria-label="Person" placeholder="Person" value={person} onValueChange={setPerson} /><Input aria-label="Total fee" placeholder="Total" value={amount} onValueChange={setAmount} inputMode="decimal" /><Button color="primary" onPress={add}>New fee</Button></div></PageHead>
      {fees.length === 0 && <Card><CardBody><p className="text-sm text-default-500">No fees recorded yet.</p></CardBody></Card>}
      <div className="grid gap-4 md:grid-cols-3">{fees.map((fee, index) => <Card key={`${fee.person}-${index}`}><CardBody className="gap-3"><h2 className="text-lg font-bold">{fee.person}</h2><Progress value={(fee.paid / fee.total) * 100} color={fee.paid >= fee.total ? "success" : "primary"} /><div className="flex justify-between text-sm"><span className="text-default-500">Paid</span><strong>{money(fee.paid)}</strong></div><div className="flex justify-between text-sm"><span className="text-default-500">Remaining</span><strong>{money(Math.max(0, fee.total - fee.paid))}</strong></div><Button size="sm" color="primary" variant="flat" isDisabled={fee.paid >= fee.total} onPress={() => pay(index)}>Log payment</Button></CardBody></Card>)}</div>
    </>
  );
}
