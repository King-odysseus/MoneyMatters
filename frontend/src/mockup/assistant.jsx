import React, { useEffect, useRef, useState } from "react";
import { Button, Chip, Input, Tooltip } from "@heroui/react";
import { Icon, PageHead } from "./ui";

const SUGGESTIONS = [
  "How much is safe to spend this month?",
  "When will the mortgage be paid off?",
  "Which bills are due this week?",
  "How are our savings pots doing?",
];

const GREETING = {
  role: "assistant",
  text: "Hi Sam. Ask me about your spending, bills, pots or mortgage. These answers are made-up samples.",
};

// Canned answers keyed by topic; the real assistant would call the API.
function sampleReply(question) {
  const q = question.toLowerCase();
  if (q.includes("mortgage") || q.includes("paid off")) {
    return "At the current payments the mortgage is paid off in July 2042. About 131,970 pounds is left today. Paying 100 pounds more each month would bring the end date forward by roughly two years.";
  }
  if (q.includes("bill") || q.includes("due")) {
    return "Four bills are still to pay this month: Energy 140 pounds on 26 Dec, Phone 28 pounds on 28 Dec, Car insurance 42 pounds on 29 Dec and Childcare 320 pounds on 30 Dec.";
  }
  if (q.includes("pot") || q.includes("saving")) {
    return "Emergency is at 4,000 of 6,000 pounds, Holiday at 1,300 of 2,000 and Car at 900 of 1,500. Emergency is closest to its goal.";
  }
  if (q.includes("spend") || q.includes("safe")) {
    return "You can safely spend about 1,240 pounds until 31 December. 3,800 came in, 2,030 is spent and 530 of bills are still to pay.";
  }
  return "I can help with spending, bills, pots, budgets and the mortgage. Try one of the suggestions below.";
}

// Pretends to read the attachments; the real assistant would send them to the API.
function fileReply(files) {
  const sheet = files.find((f) => /\.(xlsx|xls|csv)$/i.test(f.name));
  if (sheet) {
    return `I read ${sheet.name}. It looks like a household workbook with a ledger, recurring bills, pots and a mortgage sheet. Open the Set up wizard and choose Import from Excel to load it into the app.`;
  }
  const image = files.find((f) => f.kind === "image");
  if (image) {
    return `I can see ${image.name}. It looks like a receipt for 42.18 pounds from a supermarket on 24 Dec. Shall I add it as an expense in Food?`;
  }
  return `I read ${files[0].name}. It looks like a bill for 140 pounds due on 26 Dec. Shall I add it to Recurring bills as Energy?`;
}

const THREADS = ["This month at a glance", "Mortgage overpayment idea", "Holiday pot plan"];

export function useAssistant() {
  const [messages, setMessages] = useState([GREETING]);
  const [panelOpen, setPanelOpen] = useState(false);
  const [thinking, setThinking] = useState(false);
  const timer = useRef(null);

  useEffect(() => () => clearTimeout(timer.current), []);

  const ask = (text, files = []) => {
    const clean = text.trim();
    if (!clean && files.length === 0) return;
    setMessages((m) => [...m, { role: "user", text: clean, files }]);
    setThinking(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setMessages((m) => [...m, { role: "assistant", text: files.length ? fileReply(files) : sampleReply(clean) }]);
      setThinking(false);
    }, 700);
  };
  const reset = () => { setMessages([GREETING]); setThinking(false); };

  return { messages, ask, reset, thinking, panelOpen, setPanelOpen };
}

function FileTile({ file }) {
  if (file.kind === "image" && file.url) {
    return <img src={file.url} alt={file.name} className="h-24 w-24 rounded-xl object-cover shadow-small" />;
  }
  return (
    <span className="flex items-center gap-2 rounded-xl bg-white/25 px-3 py-2 text-xs font-medium">
      <Icon name="file" className="h-4 w-4 shrink-0" />
      <span className="max-w-40 truncate">{file.name}</span>
    </span>
  );
}

function Bubble({ role, text, files = [] }) {
  const mine = role === "user";
  return (
    <div className={`flex ${mine ? "justify-end" : "justify-start"}`}>
      <div className={`flex max-w-[85%] flex-col gap-2 rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${mine ? "rounded-br-md bg-primary text-primary-foreground" : "mm-glass-soft rounded-bl-md"}`}>
        {files.length > 0 && <div className="flex flex-wrap gap-2">{files.map((f, i) => <FileTile key={i} file={f} />)}</div>}
        {text && <p>{text}</p>}
      </div>
    </div>
  );
}

function Conversation({ assistant, className = "" }) {
  const { messages, thinking, ask } = assistant;
  const endRef = useRef(null);
  useEffect(() => { endRef.current?.scrollIntoView({ block: "end" }); }, [messages, thinking]);
  return (
    <div className={`mm-scroll flex flex-col gap-3 overflow-y-auto ${className}`}>
      {messages.map((m, i) => <Bubble key={i} {...m} />)}
      {thinking && <Bubble role="assistant" text="Thinking..." />}
      {messages.length === 1 && (
        <div className="flex flex-wrap gap-2 pt-2">
          {SUGGESTIONS.map((s) => (
            <Chip key={s} variant="flat" color="primary" className="cursor-pointer" onClick={() => ask(s)}>{s}</Chip>
          ))}
        </div>
      )}
      <div ref={endRef} />
    </div>
  );
}

const ACCEPT = "image/*,.pdf,.csv,.xlsx,.xls,.doc,.docx";

function toAttachment(file) {
  const isImage = file.type.startsWith("image/");
  return { name: file.name, kind: isImage ? "image" : "document", url: isImage ? URL.createObjectURL(file) : null };
}

export function Composer({ onSend, placeholder = "Ask about your money", className = "" }) {
  const [value, setValue] = useState("");
  const [files, setFiles] = useState([]);
  const picker = useRef(null);
  const canSend = value.trim() !== "" || files.length > 0;

  const send = () => {
    if (!canSend) return;
    onSend(value, files);
    setValue("");
    setFiles([]);
  };
  const addFiles = (e) => {
    setFiles((cur) => [...cur, ...Array.from(e.target.files ?? []).map(toAttachment)]);
    e.target.value = "";
  };
  const removeFile = (index) => setFiles((cur) => cur.filter((_, i) => i !== index));

  return (
    <div className={`flex flex-col gap-2 ${className}`}>
      {files.length > 0 && (
        <div className="flex flex-wrap gap-2 px-1">
          {files.map((f, i) => (
            <Chip key={`${f.name}-${i}`} variant="flat" color="primary" onClose={() => removeFile(i)}
              startContent={<Icon name={f.kind === "image" ? "assistant" : "file"} className="ml-1 h-3.5 w-3.5" />}>
              <span className="inline-block max-w-40 truncate align-bottom">{f.name}</span>
            </Chip>
          ))}
        </div>
      )}
      <input ref={picker} type="file" multiple accept={ACCEPT} className="sr-only" aria-label="Attach documents or images" onChange={addFiles} tabIndex={-1} />
      <Input
        aria-label="Message the assistant"
        placeholder={placeholder}
        radius="full"
        size="lg"
        value={value}
        onValueChange={setValue}
        onKeyDown={(e) => { if (e.key === "Enter") send(); }}
        startContent={
          <Tooltip content="Attach a document or image" placement="top">
            <Button isIconOnly size="sm" variant="light" radius="full" aria-label="Attach a file" onPress={() => picker.current?.click()}>
              <Icon name="attach" className="h-5 w-5 text-default-500" />
            </Button>
          </Tooltip>
        }
        endContent={
          <Button isIconOnly size="sm" radius="full" color="primary" aria-label="Send" isDisabled={!canSend} onPress={send}>
            <Icon name="send" className="h-4 w-4" />
          </Button>
        }
      />
    </div>
  );
}

// Round icon at the bottom right until clicked; the panel holds the composer.
export function FloatingComposer({ assistant }) {
  if (assistant.panelOpen) return null;
  return (
    <Tooltip content="Ask the assistant" placement="left">
      <Button isIconOnly radius="full" color="primary" aria-label="Open the assistant"
        onPress={() => assistant.setPanelOpen(true)}
        className="fixed bottom-6 right-6 z-40 h-14 w-14 min-w-0 shadow-large">
        <Icon name="assistant" className="h-6 w-6" />
      </Button>
    </Tooltip>
  );
}

export function AssistantPanel({ assistant }) {
  const { panelOpen, setPanelOpen, ask, reset } = assistant;
  if (!panelOpen) return null;
  return (
    <aside aria-label="Assistant" className="mm-glass fixed bottom-4 right-4 top-4 z-50 flex w-[min(400px,calc(100vw-2rem))] flex-col gap-3 rounded-3xl p-4 shadow-large">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary text-primary-foreground"><Icon name="assistant" className="h-4 w-4" /></span>
          <span className="font-semibold">Assistant</span>
        </div>
        <div className="flex items-center gap-1">
          <Tooltip content="Open full page" placement="bottom">
            <Button as="a" href="#assistant" isIconOnly size="sm" variant="light" radius="full" aria-label="Open full page" onPress={() => setPanelOpen(false)}>
              <Icon name="chevron-right" className="h-4 w-4" />
            </Button>
          </Tooltip>
          <Button size="sm" variant="light" radius="full" onPress={reset}>New chat</Button>
          <Button isIconOnly size="sm" variant="flat" radius="full" aria-label="Close assistant" onPress={() => setPanelOpen(false)}>
            <Icon name="close" className="h-4 w-4" />
          </Button>
        </div>
      </div>
      <Conversation assistant={assistant} className="min-h-0 flex-1 pr-1" />
      <Composer onSend={ask} />
    </aside>
  );
}

export function AssistantPage({ assistant }) {
  const { ask, reset } = assistant;
  return (
    <>
      <PageHead title="Assistant" sub="Ask questions in plain words. Answers on this preview are samples.">
        <Button radius="full" color="primary" onPress={reset}>New chat</Button>
      </PageHead>
      <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
        <nav aria-label="Conversations" className="bg-content1 flex flex-col gap-1 rounded-large p-3 shadow-medium">
          <span className="px-3 pb-1 text-[11px] font-bold uppercase tracking-widest text-default-400">Recent</span>
          {THREADS.map((t, i) => (
            <button key={t} type="button" className={`rounded-xl px-3 py-2 text-left text-sm font-medium transition-colors ${i === 0 ? "bg-primary-50 text-primary" : "text-default-500 hover:bg-default-100 hover:text-foreground"}`}>
              {t}
            </button>
          ))}
        </nav>
        <section className="bg-content1 flex h-[calc(100vh-14rem)] min-h-[420px] flex-col gap-3 rounded-large p-4 shadow-medium">
          <Conversation assistant={assistant} className="min-h-0 flex-1 pr-1" />
          <Composer onSend={ask} />
        </section>
      </div>
    </>
  );
}
