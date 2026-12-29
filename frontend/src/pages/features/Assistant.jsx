import { useState } from "react";
import { Button, Card, CardBody, Input } from "@heroui/react";
import { del, get, post } from "../../api";
import { PageHead } from "../../components/ui";
import { ErrorNote, SectionTitle, useCanWrite, useLoad } from "./shared";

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

export function Assistant() {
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
    if (!window.confirm("Clear all earlier questions and answers?")) return;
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
      <ErrorNote message={history.error} />

      <Card shadow="md" radius="lg">
        <SectionTitle hint="It only reads your figures; it never changes anything."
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
