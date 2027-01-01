import { useState } from "react";
import { Button, Card, CardBody, Input } from "@heroui/react";
import { del, get, post, put } from "../../api";
import { useAuth } from "../../auth";
import { Notice, PageHead } from "../../components/ui";
import { ErrorNote, SectionTitle, useCanWrite, useLoad } from "./shared";
import { confirmDialog } from "../../components/confirm";

// One chip per topic the assistant can answer from the household's figures.
const SUGGESTIONS = [
  "How much have we spent this month?",
  "What income have we had?",
  "How much have we saved?",
  "How much is safe to spend?",
  "What bills are due?",
  "How are our budgets doing?",
  "What is in our pots?",
  "How much is left on the mortgage?",
  "What is our net worth?",
];

// Addresses of common services, to save typing them.
const PRESETS = [
  ["Ollama (this computer)", "http://127.0.0.1:11434/v1"],
  ["LM Studio (this computer)", "http://127.0.0.1:1234/v1"],
  ["OpenAI", "https://api.openai.com/v1"],
];

// Where an admin connects an OpenAI-compatible service. Without one the
// built-in answers are used and nothing leaves the computer.
function AiModel({ current, onChange }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ base_url: "", model: "", api_key: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));

  function edit() {
    setForm({ base_url: current.base_url ?? "", model: current.model ?? "", api_key: "" });
    setError("");
    setNote("");
    setOpen(true);
  }

  async function save() {
    setBusy(true);
    setError("");
    setNote("");
    try {
      const saved = await put("/api/assistant/settings/", form);
      onChange(saved);
      setForm((f) => ({ ...f, api_key: "" }));
      if (saved.warning) setError(`Saved, but the test failed. ${saved.warning}`);
      else {
        setNote("Connected. New questions are answered by your model.");
        setOpen(false);
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!(await confirmDialog("Disconnect the AI model and forget its key?"))) return;
    try {
      onChange(await del("/api/assistant/settings/"));
      setOpen(false);
      setNote("");
    } catch (e) {
      setError(e.message);
    }
  }

  return (
    <Card shadow="md" radius="lg" className="mb-4">
      <SectionTitle hint="Use any OpenAI-compatible service for fuller answers."
        action={!open && (
          <Button size="sm" variant="flat" color="primary" radius="full" onPress={edit}>
            {current.enabled ? "Change" : "Connect an AI model"}
          </Button>
        )}>AI model</SectionTitle>
      <CardBody className="gap-3 px-5 pb-5">
        <p className="text-sm text-default-500">
          {current.enabled ? `Connected to ${current.model} at ${current.host}.` : "Not connected. The built-in answers are used."}
        </p>
        {open && (
          <>
            <div className="flex flex-wrap gap-2">
              {PRESETS.map(([label, url]) => (
                <Button key={url} size="sm" variant="flat" radius="full" onPress={() => set("base_url")(url)}>{label}</Button>
              ))}
            </div>
            <Input label="Address" placeholder="https://your-service/v1" value={form.base_url} onValueChange={set("base_url")} />
            <Input label="Model name" value={form.model} onValueChange={set("model")} />
            <Input label="API key" type="password" autoComplete="off" value={form.api_key} onValueChange={set("api_key")}
              description={current.has_key
                ? "A key is saved. Leave empty to keep it for the same address."
                : "Leave empty if your service does not need one."} />
            <p className="text-xs text-default-500">
              Each question is sent to that address with your totals, balances, budgets, bill and pot names
              and the recent chat, not your individual entries. A service outside your computer can see them.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button color="primary" radius="full" isLoading={busy} isDisabled={!form.base_url.trim() || !form.model.trim()}
                onPress={save}>Save and test</Button>
              <Button variant="flat" radius="full" onPress={() => setOpen(false)}>Cancel</Button>
              {current.enabled && <Button variant="light" color="danger" radius="full" onPress={remove}>Disconnect</Button>}
            </div>
          </>
        )}
        <ErrorNote message={error} className="mb-0" />
        <Notice>{note}</Notice>
      </CardBody>
    </Card>
  );
}

export function Assistant() {
  const isAdmin = useAuth().me.profile.permission_role === "ADMIN";
  const ai = useLoad(() => get("/api/assistant/settings/"));
  const canWrite = useCanWrite();
  // The API lists newest first; a chat reads oldest first.
  const history = useLoad(async () => (await get("/api/features/assistant/")).reverse().map((r) => r.payload ?? {}));
  const [sendError, setSendError] = useState("");
  const [question, setQuestion] = useState("");
  const [sending, setSending] = useState(false);

  async function send(text) {
    const trimmed = (text ?? question).trim();
    if (!trimmed || sending || !canWrite || !history.data) return;
    setSending(true);
    setSendError("");
    try {
      const turn = await post("/api/assistant/ask/", { question: trimmed });
      history.setData((turns) => [...turns, { question: turn.question, answer: turn.answer }]);
      setQuestion("");
    } catch (e) {
      setSendError(e.message);
    } finally {
      setSending(false);
    }
  }

  async function clear() {
    if (!(await confirmDialog("Clear all earlier questions and answers?"))) return;
    try {
      await del("/api/assistant/ask/");
      history.setData([]);
    } catch (e) {
      setSendError(e.message);
    }
  }

  const messages = [
    { from: "assistant", text: "Ask me about your spending, income, bills, budgets, pots, mortgage or net worth." },
    ...(history.data ?? []).flatMap((turn) => [
      { from: "you", text: turn.question },
      { from: "assistant", text: turn.answer },
    ]),
  ];

  return (
    <>
      <PageHead title="Assistant" sub="Ask questions in plain words about the money recorded in this household." />
      <ErrorNote message={history.error || ai.error} />
      {ai.data && isAdmin && <AiModel current={ai.data} onChange={ai.setData} />}

      <Card shadow="md" radius="lg">
        <SectionTitle hint={ai.data?.enabled
          ? `Answers come from ${ai.data.model}${ai.data.at_home ? "" : `; your figures are sent to ${ai.data.host}`}. It never changes anything.`
          : "It only reads your figures; it never changes anything."}
          action={canWrite && history.data?.length > 0 && (
            <Button size="sm" variant="light" color="danger" radius="full" onPress={clear}>Clear chat</Button>
          )}>MoneyMatters assistant</SectionTitle>
        <CardBody className="gap-4 px-5 pb-5">
          <div className="flex max-h-[28rem] min-h-64 flex-col gap-3 overflow-y-auto rounded-2xl bg-default-50 p-4">
            {messages.map((message, i) => (
              <div key={i}
                className={`max-w-[85%] whitespace-pre-line rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                  message.from === "you"
                    ? "self-end rounded-br-md bg-primary text-primary-foreground"
                    : "self-start rounded-bl-md bg-content1"
                }`}>
                {message.text}
              </div>
            ))}
            {!history.data && !history.error && <p className="text-sm text-default-500">Loading earlier questions...</p>}
            {sending && <p className="text-sm text-default-500">Thinking...</p>}
          </div>
          {canWrite && (
            <div className="flex flex-wrap gap-2">
              {SUGGESTIONS.map((s) => (
                <Button key={s} size="sm" variant="flat" color="primary" radius="full"
                  isDisabled={sending || !history.data} onPress={() => send(s)}>
                  {s}
                </Button>
              ))}
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <Input aria-label="Question" placeholder="Ask about your money" radius="full" className="min-w-52 flex-1"
              value={question} onValueChange={setQuestion} isDisabled={!canWrite}
              onKeyDown={(e) => e.key === "Enter" && send()} />
            <Button color="primary" radius="full" isDisabled={!canWrite || sending} onPress={() => send()}>Send</Button>
          </div>
          <ErrorNote message={sendError} className="mb-0" />
          {!canWrite && (
            <p className="text-xs text-default-500">You have view-only access, so you cannot ask new questions.</p>
          )}
        </CardBody>
      </Card>
    </>
  );
}
