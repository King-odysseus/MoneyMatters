import { useState } from "react";
import { Link } from "react-router-dom";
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

// Every screen in this file maps a mockup that has no household-scoped model or
// API yet (see docs/MOCKUP_PARITY.md). The chip says so plainly instead of
// showing sample figures that could be mistaken for real household data.
function BackendChip() {
  return (
    <Chip color="warning" variant="flat" radius="full" aria-label="This feature has no backend yet">
      Backend needed
    </Chip>
  );
}

// Section title used inside cards, matching the mockup's card headers.
function SectionTitle({ children, hint }) {
  return (
    <CardHeader className="flex-col items-start gap-1 px-5 pt-5">
      <h2 className="text-lg font-bold">{children}</h2>
      {hint && <p className="text-sm text-default-500">{hint}</p>}
    </CardHeader>
  );
}

export function Assistant() {
  const greeting = "Ask me about a household total, a bill, or a transaction.";
  const [messages, setMessages] = useState([{ from: "assistant", text: greeting }]);
  const [question, setQuestion] = useState("");
  const suggestions = ["What can you help with?", "Where do I see this month's spending?", "How do recurring bills work?"];

  const send = (text) => {
    const trimmed = (text ?? question).trim();
    if (!trimmed) return;
    setMessages((current) => [...current, { from: "you", text: trimmed }, { from: "assistant", text: "I can help explain the figures already recorded in MoneyMatters. Check the relevant page for the source data." }]);
    setQuestion("");
  };

  const reset = () => {
    setMessages([{ from: "assistant", text: greeting }]);
    setQuestion("");
  };

  return (
    <>
      <PageHead title="Assistant" sub="Ask questions in plain words about the money already recorded in this household.">
        <BackendChip />
        <Button color="primary" radius="full" onPress={reset}>New chat</Button>
      </PageHead>

      <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
        <Card shadow="md" radius="lg">
          <CardBody className="gap-2 p-3">
            <span className="px-3 pb-1 text-[11px] font-bold uppercase tracking-widest text-default-400">Recent</span>
            <Button variant="flat" radius="full" className="justify-start" onPress={reset}>New conversation</Button>
            <p className="px-3 text-sm text-default-500">Conversations are kept in this session only until a storage and AI backend is enabled.</p>
          </CardBody>
        </Card>

        <Card shadow="md" radius="lg">
          <SectionTitle hint="Answers here are guidance only; the assistant never reads or changes your records until a backend exists.">
            MoneyMatters assistant
          </SectionTitle>
          <CardBody className="gap-4 px-5 pb-5">
            <div className="flex min-h-64 flex-col gap-3 overflow-y-auto rounded-2xl bg-default-50 p-4">
              {messages.map((message, index) => (
                <div
                  key={`message-${index}`}
                  className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                    message.from === "you"
                      ? "self-end rounded-br-md bg-primary text-primary-foreground"
                      : "self-start rounded-bl-md bg-content1"
                  }`}
                >
                  {message.text}
                </div>
              ))}
              {messages.length === 1 && (
                <div className="flex flex-wrap gap-2 pt-2">
                  {suggestions.map((suggestion) => (
                    <Chip key={suggestion} variant="flat" color="primary" radius="full" className="cursor-pointer" onPress={() => send(suggestion)}>
                      {suggestion}
                    </Chip>
                  ))}
                </div>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <Input
                aria-label="Question"
                placeholder="Ask about your money"
                radius="full"
                className="min-w-52 flex-1"
                value={question}
                onValueChange={setQuestion}
                onKeyDown={(event) => event.key === "Enter" && send()}
              />
              <Button color="primary" radius="full" onPress={send}>Send</Button>
            </div>
            <p className="text-xs text-default-500">The assistant does not create or change financial records.</p>
          </CardBody>
        </Card>
      </div>
    </>
  );
}

export function YearEnd() {
  const year = new Date().getFullYear();
  const nextYear = year + 1;
  const [checks, setChecks] = useState([false, false, false, false, false]);
  const [closed, setClosed] = useState(false);
  const items = [
    "Review unpaid bills",
    "Check recurring expenses",
    "Review pots and goals",
    "Reconcile transactions",
    "Download a backup",
  ];
  const ready = checks.every(Boolean);
  const openChecks = checks.filter((checked) => !checked).length;

  return (
    <>
      <PageHead title="Year close-out" sub={`Review ${year}, lock it, and open ${nextYear} with the right starting balances.`}>
        <BackendChip />
        <Chip color={closed ? "success" : "warning"} variant="flat" radius="full">
          {closed ? `${year} closed` : `${year} is open`}
        </Chip>
      </PageHead>

      {closed && (
        <Card shadow="md" radius="lg" className="mb-4">
          <CardBody className="flex-row flex-wrap items-center gap-4 p-5">
            <span aria-hidden="true" className="flex h-11 w-11 items-center justify-center rounded-full bg-success text-lg text-success-foreground">Done</span>
            <div className="min-w-0 flex-1">
              <p className="text-lg font-bold">{year} is closed for this session</p>
              <p className="text-sm text-default-500">The close is not saved yet. A close-out backend will lock the year permanently and carry balances into {nextYear}.</p>
            </div>
            <Button radius="full" variant="flat" onPress={() => setClosed(false)}>Reopen {year}</Button>
          </CardBody>
        </Card>
      )}

      <StatRow>
        <Stat label={`Money in, ${year}`} value={money(0)} hint="No ledger totals yet; needs a backend" />
        <Stat label={`Spent, ${year}`} value={money(0)} hint="No ledger totals yet; needs a backend" />
        <Stat label="Saved over the year" value={money(0)} hint="Money in minus spending" />
        <Stat label="Months recorded" value="0 of 12" hint="Months with recorded transactions" />
      </StatRow>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card shadow="md" radius="lg">
          <SectionTitle hint={ready ? "Everything is ready." : `${openChecks} thing${openChecks === 1 ? "" : "s"} still to check.`}>
            Before you close
          </SectionTitle>
          <CardBody className="gap-2 px-5 pb-5">
            {items.map((item, index) => (
              <div key={item} className="flex items-center gap-3 rounded-xl bg-default-50 px-3 py-2.5">
                <Checkbox
                  isSelected={checks[index]}
                  isDisabled={closed}
                  onValueChange={(value) => setChecks((current) => current.map((checked, itemIndex) => (itemIndex === index ? value : checked)))}
                >
                  <span className="text-sm font-medium">{item}</span>
                </Checkbox>
              </div>
            ))}
            <div className="mt-2 flex flex-wrap items-center justify-end gap-3">
              {!ready && !closed && <span className="text-sm text-default-500">Tick every check before closing the year.</span>}
              <Button radius="full" color="primary" isDisabled={!ready || closed} onPress={() => setClosed(true)}>
                Close {year} and start {nextYear}
              </Button>
            </div>
            <p className="text-xs text-default-500">Closing is a session preview only; the permanent close needs a backend endpoint.</p>
          </CardBody>
        </Card>

        <Card shadow="md" radius="lg">
          <SectionTitle hint={`Choose what ${nextYear} starts with.`}>Carry into {nextYear}</SectionTitle>
          <CardBody className="gap-3 px-5 pb-5">
            {[
              ["Keep recurring bills", "Amounts stay the same. You can edit them any time."],
              ["Keep pot balances", "Closing pot balances become the opening ones."],
              ["Carry unpaid bills", "Bills still due this year move across."],
              ["Carry opening balances", "Account starting balances move into January."],
            ].map(([label, hint]) => (
              <div key={label} className="flex items-start gap-3 rounded-xl bg-default-50 px-3 py-2.5">
                <Checkbox defaultSelected aria-label={label} className="mt-0.5">
                  <span className="text-sm font-medium">{label}</span>
                </Checkbox>
                <p className="text-xs text-default-500">{hint}</p>
              </div>
            ))}
            <p className="text-xs text-default-500">Carry-over choices are session previews until the close-out backend exists.</p>
          </CardBody>
        </Card>
      </div>

      <Card shadow="md" radius="lg" className="mt-4">
        <SectionTitle hint={`These become the opening balances for ${nextYear}.`}>Closing balances, {year}</SectionTitle>
        <CardBody className="px-2 pb-3">
          <Table aria-label={`Closing balances, ${year}`} removeWrapper>
            <TableHeader>
              <TableColumn>Name</TableColumn>
              <TableColumn>Type</TableColumn>
              <TableColumn align="end">Closing balance</TableColumn>
            </TableHeader>
            <TableBody emptyContent="Nothing to close yet. Closing balances appear here once a year-end backend can read the household's accounts and pots." />
          </Table>
        </CardBody>
      </Card>

      <Card shadow="md" radius="lg" className="mt-4">
        <SectionTitle hint="The status of each close-out year.">Years</SectionTitle>
        <CardBody className="px-2 pb-3">
          <Table aria-label="Years" removeWrapper>
            <TableHeader>
              <TableColumn>Year</TableColumn>
              <TableColumn>Status</TableColumn>
              <TableColumn align="end">Saved</TableColumn>
              <TableColumn>Closed on</TableColumn>
            </TableHeader>
            <TableBody>
              <TableRow>
                <TableCell className="font-medium">{year}</TableCell>
                <TableCell>
                  <Chip size="sm" variant="flat" color={closed ? "default" : "warning"}>{closed ? "Closed" : "Open"}</Chip>
                </TableCell>
                <TableCell className="text-right tabular-nums">-</TableCell>
                <TableCell>{closed ? "This session" : "-"}</TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </CardBody>
      </Card>
    </>
  );
}

export function Challenge() {
  const people = ["You", "Household member"];
  const [person, setPerson] = useState("You");
  const [doneByPerson, setDoneByPerson] = useState({ You: new Set(), "Household member": new Set() });
  const done = doneByPerson[person] ?? new Set();
  const saved = [...done].reduce((sum, week) => sum + week, 0);
  const nextWeek = Array.from({ length: 52 }, (_, i) => i + 1).find((week) => !done.has(week));

  const toggle = (week) =>
    setDoneByPerson((current) => {
      const next = new Set(current[person]);
      next.has(week) ? next.delete(week) : next.add(week);
      return { ...current, [person]: next };
    });

  return (
    <>
      <PageHead title="Savings challenge" sub="Week 1 saves 1 GBP, week 2 saves 2 GBP, all the way to week 52. Tick each week as it is saved.">
        <BackendChip />
        <Tabs selectedKey={person} onSelectionChange={setPerson} aria-label="Person" radius="full">
          {people.map((name) => (
            <Tab key={name} title={name} />
          ))}
        </Tabs>
      </PageHead>

      <StatRow cols={3}>
        <Stat hero label="Saved so far" value={money(saved)} hint="Full challenge is 1,378 GBP" />
        <Stat label="Weeks done" value={`${done.size} of 52`} hint={`For ${person}`} />
        <Stat label="Next payment" value={nextWeek ? money(nextWeek) : "All done"} hint={nextWeek ? `Week ${nextWeek}` : "Challenge complete"} />
      </StatRow>

      <Card shadow="md" radius="lg">
        <SectionTitle hint="Ticked weeks are saved for this session only; the challenge has no backend yet.">52 weeks</SectionTitle>
        <CardBody className="px-5 pb-5">
          <div className="grid grid-cols-7 gap-2 sm:grid-cols-[repeat(13,minmax(0,1fr))]">
            {Array.from({ length: 52 }, (_, index) => index + 1).map((week) => (
              <Button
                key={week}
                size="sm"
                radius="full"
                aria-pressed={done.has(week)}
                aria-label={`Week ${week}, ${money(week)}`}
                variant={done.has(week) ? "solid" : "flat"}
                color={done.has(week) ? "success" : "default"}
                onPress={() => toggle(week)}
                className="min-w-0 px-0"
              >
                {week}
              </Button>
            ))}
          </div>
        </CardBody>
      </Card>
    </>
  );
}

export function Accounts() {
  const [balances, setBalances] = useState({ owned: "", owed: "" });
  const owned = Number(balances.owned) || 0;
  const owed = Number(balances.owed) || 0;

  const row = (name, note, amount) => (
    <div className="flex items-center gap-3 rounded-xl px-2 py-2">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">{name}</p>
        <p className="text-xs text-default-500">{note}</p>
      </div>
      <span className="font-bold tabular-nums">{money(amount)}</span>
    </div>
  );

  return (
    <>
      <PageHead title="Accounts" sub="Record opening positions without mixing them into transaction history.">
        <BackendChip />
      </PageHead>

      <StatRow cols={3}>
        <Stat label="You own" value={money(owned)} tone="good" hint="From your starting balances below" />
        <Stat label="You owe" value={money(owed)} tone="bad" hint="The mortgage balance lives on the Mortgage page" />
        <Stat hero label="Difference" value={money(owned - owed)} />
      </StatRow>

      <Card shadow="md" radius="lg">
        <SectionTitle hint="Type what you own and what you owe; the cards above update as you type. Nothing is saved until an accounts backend exists.">
          Set starting balances
        </SectionTitle>
        <CardBody className="gap-4 px-5 pb-5">
          <div className="grid gap-4 md:grid-cols-2">
            <Input
              label="What you own"
              placeholder="0"
              radius="full"
              value={balances.owned}
              onValueChange={(value) => setBalances((current) => ({ ...current, owned: value }))}
              inputMode="decimal"
            />
            <Input
              label="What you owe"
              placeholder="0"
              radius="full"
              value={balances.owed}
              onValueChange={(value) => setBalances((current) => ({ ...current, owed: value }))}
              inputMode="decimal"
            />
          </div>
          <p className="text-xs text-default-500">These values stay in this session; there is no bank-accounts model or API yet.</p>
        </CardBody>
      </Card>

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <Card shadow="md" radius="lg">
          <CardBody className="gap-1 p-4">
            <h2 className="px-2 pb-1 text-lg font-bold">You own</h2>
            {balances.owned ? (
              row("Starting balance", "Entered on this page", owned)
            ) : (
              <p className="px-2 py-2 text-sm text-default-500">Nothing recorded yet. Enter what you own above.</p>
            )}
          </CardBody>
        </Card>
        <Card shadow="md" radius="lg">
          <CardBody className="gap-1 p-4">
            <h2 className="px-2 pb-1 text-lg font-bold">You owe</h2>
            {balances.owed ? (
              row("Starting balance", "Entered on this page", owed)
            ) : (
              <p className="px-2 py-2 text-sm text-default-500">Nothing recorded yet. Enter what you owe above.</p>
            )}
            <div className="mt-1 border-t border-default-200 px-2 pt-2">
              <p className="text-sm text-default-500">
                The mortgage balance is tracked separately on the <Link className="font-semibold text-primary" to="/mortgage">Mortgage</Link> page.
              </p>
            </div>
          </CardBody>
        </Card>
      </div>
    </>
  );
}

export function TBills() {
  const [bills, setBills] = useState([]);
  const [countryFilter, setCountryFilter] = useState("all");
  const [form, setForm] = useState({ country: "UK", face: "", rate: "", days: "" });
  const face = Number(form.face) || 0;
  const rate = Number(form.rate) || 0;
  const days = Number(form.days) || 0;
  const profit = (face * rate * days) / 36500;
  const add = () => {
    if (!face || !days) return;
    setBills((current) => [
      ...current,
      { ...form, face, rate, profit, maturity: new Date(Date.now() + days * 86400000).toISOString().slice(0, 10) },
    ]);
    setCountryFilter("all");
    setForm({ country: "UK", face: "", rate: "", days: "" });
  };
  const invested = bills.reduce((sum, bill) => sum + bill.face, 0);
  const expected = bills.reduce((sum, bill) => sum + bill.profit, 0);
  const nextMaturity = bills.length ? bills.reduce((min, bill) => (bill.maturity < min ? bill.maturity : min), bills[0].maturity) : null;
  const countries = ["all", ...new Set(bills.map((bill) => bill.country))];
  const shown = bills.filter((bill) => countryFilter === "all" || bill.country === countryFilter);

  return (
    <>
      <PageHead title="Treasury bills" sub="Plan each purchase, its maturity and what it returns. Purchases are session-only until a backend exists.">
        <BackendChip />
        <Button color="primary" radius="full" isDisabled={!face || !days} onPress={add}>Log a purchase</Button>
      </PageHead>

      <StatRow cols={3}>
        <Stat label="Invested" value={money(invested)} hint="Total face value logged" />
        <Stat label="Expected return" value={money(expected)} tone="good" hint="Estimated at the entered rates" />
        <Stat label="Next maturity" value={nextMaturity ?? "-"} hint={nextMaturity ? "Earliest maturity date" : "No purchases logged"} />
      </StatRow>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          {bills.length > 0 && (
            <Tabs
              aria-label="Country"
              radius="full"
              className="mb-3"
              selectedKey={countryFilter}
              onSelectionChange={setCountryFilter}
            >
              {countries.map((country) => (
                <Tab key={country} title={country === "all" ? "All" : country} />
              ))}
            </Tabs>
          )}
          <Card shadow="md" radius="lg">
            <SectionTitle hint="Every purchase you log this session.">Purchases</SectionTitle>
            <CardBody className="px-2 pb-3">
              <Table aria-label="T-Bill purchases" removeWrapper>
                <TableHeader>
                  <TableColumn>COUNTRY</TableColumn>
                  <TableColumn>MATURITY</TableColumn>
                  <TableColumn>RATE</TableColumn>
                  <TableColumn align="end">RETURN</TableColumn>
                  <TableColumn align="end">FACE VALUE</TableColumn>
                </TableHeader>
                <TableBody emptyContent="No purchases logged yet. Use the calculator to estimate a bill, then log it.">
                  {shown.map((bill, index) => (
                    <TableRow key={`bill-${bill.maturity}-${bill.country}-${index}`}>
                      <TableCell className="font-semibold">{bill.country}</TableCell>
                      <TableCell>{bill.maturity}</TableCell>
                      <TableCell>{bill.rate ? `${bill.rate}%` : "-"}</TableCell>
                      <TableCell className="text-right tabular-nums text-success">{money(bill.profit)}</TableCell>
                      <TableCell className="text-right tabular-nums">{money(bill.face)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardBody>
          </Card>
        </div>

        <Card shadow="md" radius="lg">
          <SectionTitle hint="Estimate before you log. The button above saves the purchase.">Calculator</SectionTitle>
          <CardBody className="gap-3 px-5 pb-5">
            <Input label="Country" radius="full" value={form.country} onValueChange={(value) => setForm((current) => ({ ...current, country: value }))} />
            <Input label="Face value" radius="full" value={form.face} onValueChange={(value) => setForm((current) => ({ ...current, face: value }))} inputMode="decimal" />
            <div className="grid grid-cols-2 gap-3">
              <Input label="Rate %" radius="full" value={form.rate} onValueChange={(value) => setForm((current) => ({ ...current, rate: value }))} inputMode="decimal" />
              <Input label="Days" radius="full" value={form.days} onValueChange={(value) => setForm((current) => ({ ...current, days: value }))} inputMode="numeric" />
            </div>
            <div className="rounded-2xl bg-default-100 p-4 text-sm">
              <div className="flex justify-between">
                <span className="text-default-500">Estimated profit</span>
                <strong className="tabular-nums text-success">{money(profit)}</strong>
              </div>
              <div className="mt-2 flex justify-between">
                <span className="text-default-500">Value at maturity</span>
                <strong className="tabular-nums">{money(face + profit)}</strong>
              </div>
            </div>
            <p className="text-xs text-default-500">Estimates only; no treasury-bill backend exists, so nothing is verified against a bank.</p>
          </CardBody>
        </Card>
      </div>
    </>
  );
}

export function Investments() {
  const [tab, setTab] = useState("roadmap");
  const [ideas, setIdeas] = useState([]);
  const [idea, setIdea] = useState("");

  const addIdea = () => {
    if (!idea.trim()) return;
    setIdeas((current) => [...current, idea.trim()]);
    setIdea("");
  };

  return (
    <>
      <PageHead title="Investments" sub="Plans, ideas, and what the savings earned. This screen has no backend yet, so lists stay in this session.">
        <BackendChip />
        <Button color="primary" radius="full" isDisabled={!idea.trim()} onPress={addIdea}>Add idea</Button>
      </PageHead>

      <Tabs selectedKey={tab} onSelectionChange={setTab} aria-label="Investment views" radius="full" className="mb-4">
        <Tab key="roadmap" title="Roadmap">
          <Card shadow="md" radius="lg">
            <SectionTitle hint="Completed and planned investment commitments.">Roadmap</SectionTitle>
            <CardBody className="px-5 pb-5">
              <p className="rounded-xl bg-default-50 px-4 py-8 text-center text-sm text-default-500">
                No investment commitments have been recorded. An investments backend would list completed and planned items here.
              </p>
            </CardBody>
          </Card>
        </Tab>

        <Tab key="pipeline" title="Pipeline">
          <Card shadow="md" radius="lg">
            <SectionTitle hint="Ideas you are weighing up. Add one with the button above.">Pipeline</SectionTitle>
            <CardBody className="gap-3 px-5 pb-5">
              <Input
                aria-label="New idea"
                radius="full"
                placeholder="Index fund, bond, or property"
                value={idea}
                onValueChange={setIdea}
                onKeyDown={(event) => event.key === "Enter" && addIdea()}
              />
              {ideas.length === 0 ? (
                <p className="py-6 text-center text-sm text-default-500">No ideas in the pipeline yet.</p>
              ) : (
                ideas.map((item, index) => (
                  <div key={`idea-${index}-${item}`} className="flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-default-100">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold">{item}</p>
                      <p className="text-xs text-default-500">Added in this session</p>
                    </div>
                    <Chip size="sm" variant="flat" color="default">Idea</Chip>
                    <Button size="sm" isIconOnly variant="light" radius="full" aria-label={`Remove ${item}`} onPress={() => setIdeas((current) => current.filter((_, i) => i !== index))}>
                      Remove
                    </Button>
                  </div>
                ))
              )}
            </CardBody>
          </Card>
        </Tab>

        <Tab key="returns" title="Savings returns">
          <Card shadow="md" radius="lg">
            <SectionTitle hint="Interest earned by the savings account, month by month.">Savings returns</SectionTitle>
            <CardBody className="px-2 pb-3">
              <Table aria-label="Savings account returns" removeWrapper>
                <TableHeader>
                  <TableColumn>MONTH</TableColumn>
                  <TableColumn>ACCOUNT</TableColumn>
                  <TableColumn align="end">INTEREST</TableColumn>
                </TableHeader>
                <TableBody emptyContent="No interest recorded yet. Savings interest appears here once a backend feeds it in." />
              </Table>
            </CardBody>
          </Card>
        </Tab>
      </Tabs>
    </>
  );
}

export function Projects() {
  const [projects, setProjects] = useState([]);
  const [name, setName] = useState("");
  const add = () => {
    if (!name.trim()) return;
    setProjects((current) => [...current, { name: name.trim(), stages: [false, false, false, false] }]);
    setName("");
  };
  const setStage = (projectIndex, stageIndex, value) =>
    setProjects((current) =>
      current.map((project, index) =>
        index === projectIndex ? { ...project, stages: project.stages.map((stage, i) => (i === stageIndex ? value : stage)) } : project,
      ),
    );
  const remove = (projectIndex) => setProjects((current) => current.filter((_, index) => index !== projectIndex));

  return (
    <>
      <PageHead title="Property and projects" sub="Anything you pay for in stages: a property, a build, a big purchase, a course. Tick each payment as you make it.">
        <BackendChip />
        <div className="flex w-full flex-wrap gap-2 sm:w-auto">
          <Input
            aria-label="Project name"
            radius="full"
            placeholder="Project name"
            className="min-w-48 flex-1 sm:flex-none"
            value={name}
            onValueChange={setName}
            onKeyDown={(event) => event.key === "Enter" && add()}
          />
          <Button color="primary" radius="full" isDisabled={!name.trim()} onPress={add}>New project</Button>
        </div>
      </PageHead>

      {projects.length === 0 ? (
        <Card shadow="md" radius="lg">
          <CardBody className="items-center gap-2 p-10 text-center">
            <h2 className="text-lg font-bold">No projects yet</h2>
            <p className="max-w-md text-sm text-default-500">
              Add a project to create four staged payment checkpoints, then tick each stage as you pay it. Projects stay in this session until a projects backend exists.
            </p>
          </CardBody>
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {projects.map((project, projectIndex) => {
            const complete = project.stages.filter(Boolean).length;
            return (
              <Card key={`project-${projectIndex}-${project.name}`} shadow="md" radius="lg">
                <CardHeader className="flex items-start justify-between gap-3 px-5 pt-5">
                  <div>
                    <h2 className="text-lg font-bold">{project.name}</h2>
                    <Chip size="sm" variant="flat" color="primary" className="mt-1">Project</Chip>
                  </div>
                  <Chip size="sm" variant="flat" color={complete === 4 ? "success" : "warning"}>
                    {complete === 4 ? "Fully paid" : `${complete}/4 paid`}
                  </Chip>
                </CardHeader>
                <CardBody className="gap-3 px-5 pb-5">
                  <Progress
                    aria-label={`${project.name} stages paid`}
                    value={complete * 25}
                    color="success"
                    showValueLabel
                    label={`${complete} of 4 stages paid`}
                  />
                  {project.stages.map((stage, stageIndex) => (
                    <div key={`stage-${stageIndex}`} className="flex items-center justify-between gap-3 rounded-xl bg-default-50 px-3 py-2">
                      <Checkbox isSelected={stage} size="sm" onValueChange={(value) => setStage(projectIndex, stageIndex, value)}>
                        Stage {stageIndex + 1}
                      </Checkbox>
                      <span className="text-xs text-default-500">Date to set</span>
                    </div>
                  ))}
                  <div className="flex justify-end">
                    <Button size="sm" variant="light" color="danger" radius="full" onPress={() => remove(projectIndex)}>Remove project</Button>
                  </div>
                </CardBody>
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}

export function Fees() {
  const [fees, setFees] = useState([]);
  const [person, setPerson] = useState("");
  const [amount, setAmount] = useState("");
  const add = () => {
    if (!person.trim() || !(Number(amount) > 0)) return;
    setFees((current) => [...current, { person: person.trim(), total: Number(amount), paid: 0, payments: [] }]);
    setPerson("");
    setAmount("");
  };
  const pay = (index) =>
    setFees((current) =>
      current.map((fee, feeIndex) =>
        feeIndex === index ? { ...fee, paid: Math.min(fee.total, fee.paid + 1), payments: [...fee.payments, { date: today(), amount: 1 }] } : fee,
      ),
    );
  const remove = (index) => setFees((current) => current.filter((_, feeIndex) => feeIndex !== index));

  return (
    <>
      <PageHead title="Fees" sub="School and other fees, per person. This tracker has no backend yet, so fees stay in this session.">
        <BackendChip />
        <div className="flex w-full flex-wrap gap-2 sm:w-auto">
          <Input aria-label="Person" radius="full" placeholder="Person" className="min-w-32 flex-1 sm:flex-none" value={person} onValueChange={setPerson} />
          <Input aria-label="Total fee" radius="full" placeholder="Total" className="min-w-24 flex-1 sm:flex-none" value={amount} onValueChange={setAmount} inputMode="decimal" />
          <Button color="primary" radius="full" isDisabled={!person.trim() || !(Number(amount) > 0)} onPress={add}>New fee</Button>
        </div>
      </PageHead>

      {fees.length === 0 ? (
        <Card shadow="md" radius="lg">
          <CardBody className="items-center gap-2 p-10 text-center">
            <h2 className="text-lg font-bold">No fees recorded yet</h2>
            <p className="max-w-md text-sm text-default-500">
              Add a person and a total above to track their fee balance and payment history. A fees backend would persist these between sessions.
            </p>
          </CardBody>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {fees.map((fee, index) => (
            <Card key={`fee-${index}-${fee.person}`} shadow="md" radius="lg">
              <CardBody className="gap-3 p-5">
                <h2 className="text-lg font-bold">{fee.person}</h2>
                <Progress aria-label={`${fee.person} fees paid`} value={(fee.paid / fee.total) * 100} color={fee.paid >= fee.total ? "success" : "primary"} />
                <div className="flex justify-between text-sm">
                  <span className="text-default-500">Paid</span>
                  <strong className="tabular-nums">{money(fee.paid)}</strong>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-default-500">Remaining</span>
                  <strong className="tabular-nums">{fee.total - fee.paid > 0 ? money(fee.total - fee.paid) : "Nothing owed"}</strong>
                </div>
                <p className="text-xs text-default-500">
                  {fee.payments.length} {fee.payments.length === 1 ? "payment" : "payments"} logged this session
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="flat" color="primary" radius="full" isDisabled={fee.paid >= fee.total} onPress={() => pay(index)}>
                    Log a payment
                  </Button>
                  <Button size="sm" variant="light" color="danger" radius="full" onPress={() => remove(index)}>Remove</Button>
                </div>
              </CardBody>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}