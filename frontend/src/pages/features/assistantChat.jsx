// The conversation itself, shared by the Assistant page and the floating chat.
import { Fragment, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button, Chip, Dropdown, DropdownItem, DropdownMenu, DropdownTrigger, Switch, Textarea, cn } from "@heroui/react";
import { api, get, post } from "../../api";
import { ErrorNote, useLoad } from "./shared";
import { ProposedChange, saveAutomatically } from "./ProposedChange";
import { IconAssistant } from "../../components/icons";
import { Markdown } from "./Markdown";

// One per topic the assistant can answer from the household's figures.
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

// Offered once a model is connected, as only it can fill in forms.
const TASKS = [
  "Help me add a recurring bill",
  "Help me record what I spent today",
  "Help me set up my budgets",
  "Help me add a savings pot",
  "Write a prompt for my spreadsheet assistant",
];

const ATTACHABLE = ".xlsx,.xlsm,.xltx,.csv,.tsv,.pdf,.txt,.md,.json,.ofx,.qfx,.qif";

// Suggested changes by chat turn. Held only while the app is open, so an old
// suggestion cannot be saved a second time after a restart.
const proposals = new Map();

// Whether Zuri saves changes itself or asks first, remembered on this device.
const AUTO_KEY = "mm-zuri-auto";

// The conversation this device has open. Turns kept before there were separate
// chats have no id and are read as one, with the id "".
const CHAT_KEY = "mm-zuri-chat";
export const newChatId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
export const openChat = (id) => localStorage.setItem(CHAT_KEY, id);
export const openedChat = () => localStorage.getItem(CHAT_KEY);

// Deleted turns take their suggestions with them: the database may give a new
// turn the same number.
export const forgetSuggestions = (turns) => turns.forEach((turn) => proposals.delete(turn.id));

// Every kept turn, oldest first, as a chat reads. The API lists newest first.
export const loadTurns = async () => (await get("/api/features/assistant/")).reverse()
  .map((r) => ({ id: r.id, at: r.created_at, ...r.payload, chat: r.payload.chat ?? "" }));

export function useAssistantChat() {
  const ai = useLoad(() => get("/api/assistant/settings/"));
  const all = useLoad(loadTurns);
  const [picked, setPicked] = useState(openedChat);
  // With nothing opened yet, carry on with the latest conversation.
  const chatId = picked ?? all.data?.at(-1)?.chat ?? "";
  const history = { ...all, data: all.data && all.data.filter((turn) => turn.chat === chatId) };
  const [question, setQuestion] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");
  // The question being answered, and as much of the answer as has arrived.
  const [draft, setDraft] = useState(null);
  // Stays attached for follow-up questions until removed; the server keeps no copy.
  const [file, setFile] = useState(null);
  const [auto, setAutoState] = useState(() => localStorage.getItem(AUTO_KEY) === "1");

  function setAuto(on) {
    localStorage.setItem(AUTO_KEY, on ? "1" : "0");
    setAutoState(on);
  }

  async function send(text) {
    const typed = (text ?? question).trim();
    const trimmed = typed || (file ? "What is in this file, and how can you help with it?" : "");
    if (!trimmed || sending || !history.data) return;
    setSending(true);
    setSendError("");
    try {
      let body = { question: trimmed, chat: chatId };
      if (file) {
        body = new FormData();
        body.append("question", trimmed);
        body.append("chat", chatId);
        body.append("file", file);
      }
      setDraft({ question: trimmed, file: file?.name, answer: "" });
      setQuestion("");
      const turn = await api("/api/assistant/ask/", {
        method: "POST",
        body,
        onDelta: (words) => setDraft((d) => d && { ...d, answer: d.answer + words }),
      });
      if (turn.actions?.length) {
        proposals.set(turn.id, turn.actions);
        // Read now, so switching back to Ask first while waiting is honoured.
        if (localStorage.getItem(AUTO_KEY) === "1") await saveAutomatically(turn.actions);
      }
      all.setData((turns) => [...turns, {
        id: turn.id, chat: chatId, question: turn.question, answer: turn.answer, file: turn.file, shown: turn.shown,
      }]);
    } catch (e) {
      setSendError(e.message);
      // Give the question back to try again, unless a new one has been typed.
      setQuestion((now) => now || trimmed);
    } finally {
      setDraft(null);
      setSending(false);
    }
  }

  function newChat() {
    const id = newChatId();
    openChat(id);
    setPicked(id);
    setFile(null);
    setSendError("");
  }

  const started = sending || history.data?.length > 0;
  return { ai, history, question, setQuestion, file, setFile, sending, sendError, draft, send, newChat, started, auto, setAuto };
}

// A prompt written for another agent, ready to take elsewhere.
function PromptBlock({ text }) {
  const [label, setLabel] = useState("Copy");

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setLabel("Copied");
    } catch {
      // Browsers block copying on a plain http address, such as from a phone.
      setLabel("Select the text to copy");
    }
  }

  return (
    <div className="my-1 rounded-xl border border-divider bg-default-100 p-3">
      <p className="select-text whitespace-pre-wrap">{text}</p>
      <div className="mt-2 flex justify-end">
        <Button size="sm" variant="flat" radius="full" onPress={copy}>{label}</Button>
      </div>
    </div>
  );
}

// A half-written answer: suggested changes are raw data until the server turns
// them into forms, and a prompt box may not be closed yet.
function readable(text) {
  const shown = text.replace(/```(actions|json)[\s\S]*$/, "").replace(/`{1,3}[a-z]*$/, "");
  return (shown.split("```").length % 2 ? shown : `${shown}\n\`\`\``).trim();
}

// Fenced blocks in a reply become prompt boxes; the rest is formatted.
function Reply({ text }) {
  return text.split(/```[a-z]*\n?([\s\S]*?)```/).map((part, i) =>
    i % 2 ? <PromptBlock key={i} text={part.trim()} />
      : part.trim() && <Markdown key={i} text={part.trim()} />);
}

// Shown for as long as a reply is on its way, including while it writes the
// suggested changes that are not displayed.
function TypingDots() {
  return (
    <span data-testid="typing" aria-hidden="true" className="mm-typing flex h-4 items-center gap-1">
      <span /><span /><span />
    </span>
  );
}

// Zuri's side of the conversation: a picture and name beside the bubble.
function ZuriMessage({ children }) {
  return (
    <div className="flex shrink-0 items-start gap-2">
      <span aria-hidden="true"
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
        <IconAssistant className="h-4 w-4" />
      </span>
      <div className="flex min-w-0 max-w-[85%] flex-col items-start gap-1">
        <p className="text-xs font-semibold text-default-500">Zuri</p>
        <div className="flex max-w-full flex-col gap-2 rounded-2xl rounded-tl-md bg-content1 px-4 py-2.5 text-sm leading-relaxed">
          {children}
        </div>
      </div>
    </div>
  );
}

export function ChatLog({ chat, canWrite, className }) {
  const { ai, history, sending, draft } = chat;
  // A long reply, or forms to check, must not be left below the fold.
  const log = useRef(null);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [history.data, sending]);
  // Follow the words as they arrive, unless the person has scrolled up to read.
  useEffect(() => {
    const box = log.current;
    if (box && box.scrollHeight - box.scrollTop - box.clientHeight < 120) box.scrollTop = box.scrollHeight;
  }, [draft?.answer]);

  const answering = draft ? readable(draft.answer) : "";
  const messages = (history.data ?? []).flatMap((turn) => [
    { from: "you", text: turn.question, file: turn.file },
    { from: "assistant", text: [turn.answer, turn.shown].filter(Boolean).join("\n\n"), id: turn.id, forms: proposals.get(turn.id) },
  ]);
  if (draft) messages.push({ from: "you", text: draft.question, file: draft.file });
  // The reply being written holds its place from the moment the question is sent.
  if (draft) messages.push({ from: "assistant", text: answering, writing: true });

  return (
    <div ref={log} role="log" aria-busy={sending} className={cn("mm-scroll flex min-h-0 flex-col gap-3 overflow-y-auto py-2", className)}>
      {messages.map((message, i) => (
        <Fragment key={message.id ? `${message.id}-${message.from}` : i}>
          {message.from === "you" ? (
            <div className="max-w-[85%] shrink-0 self-end rounded-2xl rounded-br-md bg-primary px-4 py-2.5 text-sm leading-relaxed text-primary-foreground">
              {message.file && <p className="text-xs opacity-80">Attached: {message.file}</p>}
              <p className="whitespace-pre-line">{message.text}</p>
            </div>
          ) : (
            <ZuriMessage>
              <Reply text={message.text} />
              {message.writing && <TypingDots />}
              {message.writing && !message.text && (
                <p className="text-default-500">
                  {ai.data?.builtin ? "Thinking... on this computer this can take a minute or more." : "Thinking..."}
                </p>
              )}
            </ZuriMessage>
          )}
          {canWrite && message.forms?.map((form, n) => <ProposedChange key={`${message.id}-${n}`} form={form} />)}
        </Fragment>
      ))}
      {!history.data && !history.error && <p className="text-sm text-default-500">Loading earlier questions...</p>}
    </div>
  );
}

const Icon = ({ className = "h-5 w-5", children }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
    strokeLinejoin="round" className={className} aria-hidden="true">{children}</svg>
);

// A rounded message box: the text on top, actions underneath. `onModel` is
// given to admins only, who may change which model answers.
export function Composer({ chat, canWrite, onModel, inputRef }) {
  const navigate = useNavigate();
  const { ai, history, question, setQuestion, file, setFile, sending, send, sendError, auto, setAuto } = chat;
  const picker = useRef(null);
  const model = ai.data?.enabled ? ai.data.model : "Built-in answers";
  // The prompt optimiser. What it did or said applies only to the text it was
  // about, so editing or sending the message puts both away.
  const [improving, setImproving] = useState(false);
  const [rewrite, setRewrite] = useState(null);
  const [refused, setRefused] = useState(null);
  const ready = canWrite && !sending && !improving && Boolean(history.data);

  async function improve() {
    setImproving(true);
    setRewrite(null);
    setRefused(null);
    try {
      const { text } = await post("/api/assistant/improve/", { text: question });
      setRewrite({ before: question, after: text });
      setQuestion(text);
    } catch (e) {
      setRefused({ text: question, message: e.message });
    } finally {
      setImproving(false);
    }
  }

  function onKeyDown(e) {
    // Shift+Enter starts a new line; Enter while composing an accent does not send.
    if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    if (!improving) send();
  }

  const shortcuts = [...(ai.data?.enabled ? TASKS : []), ...SUGGESTIONS];

  return (
    <div className="flex shrink-0 flex-col gap-2">
      <ErrorNote message={(refused?.text === question && refused.message) || sendError || history.error || ai.error}
        className="mb-0" />
      <div className="rounded-3xl border border-divider bg-content1 p-3 shadow-medium">
        <Textarea ref={inputRef} aria-label="Question" placeholder="Ask Zuri" minRows={1} maxRows={5}
          value={question} onValueChange={setQuestion} onKeyDown={onKeyDown} isDisabled={!canWrite}
          isReadOnly={improving}
          classNames={{ inputWrapper: "!bg-transparent !shadow-none", input: "text-base" }} />
        {file && (
          <Chip variant="flat" className="mb-2 max-w-full" onClose={() => setFile(null)}>{file.name}</Chip>
        )}
        <input ref={picker} type="file" accept={ATTACHABLE} aria-label="Attach a file" className="hidden"
          onChange={(e) => {
            setFile(e.target.files[0] ?? null);
            // So the same file can be picked again after it is removed.
            e.target.value = "";
          }} />
        <div className="flex items-center gap-2">
          <Dropdown placement="top-start">
            <DropdownTrigger>
              <Button isIconOnly radius="full" variant="bordered" className="border-1 border-default-300" aria-label="More options"
                isDisabled={!ready}>
                <Icon><path d="M12 5v14M5 12h14" /></Icon>
              </Button>
            </DropdownTrigger>
            <DropdownMenu aria-label="Things to ask" className="max-h-72 overflow-y-auto"
              onAction={(key) => {
                if (key === "attach") picker.current.click();
                else if (key === "import") navigate("/data");
                else send(String(key));
              }}>
              <DropdownItem key="attach">Attach a file</DropdownItem>
              <DropdownItem key="import" showDivider>Import a bank statement</DropdownItem>
              {shortcuts.map((text) => <DropdownItem key={text}>{text}</DropdownItem>)}
            </DropdownMenu>
          </Dropdown>
          {onModel ? (
            <Button variant="light" radius="full" size="sm" className="min-w-0 text-default-500" onPress={onModel}
              endContent={<Icon className="h-4 w-4 shrink-0"><path d="M6 9l6 6 6-6" /></Icon>}>
              <span className="truncate">{model}</span>
            </Button>
          ) : (
            <span className="truncate text-sm text-default-500">{model}</span>
          )}
          <div className="ml-auto flex shrink-0 items-center gap-1">
            {ai.data?.enabled && canWrite && (
              <Switch size="sm" isSelected={auto} onValueChange={setAuto}
                title={auto ? "Zuri saves changes itself. Deleting and other risky steps still ask."
                  : "Zuri asks before saving anything."}
                classNames={{ label: "whitespace-nowrap text-xs text-default-500" }}>
                {auto ? "Auto" : "Ask first"}
              </Switch>
            )}
            {rewrite?.after === question && (
              <Button variant="light" radius="full" size="sm" onPress={() => setQuestion(rewrite.before)}>Undo</Button>
            )}
            <Button isIconOnly radius="full" variant="light" aria-label="Improve my wording" title="Improve my wording"
              isLoading={improving} isDisabled={!ready || !question.trim()} onPress={improve}>
              <Icon><path d="M3 21l11-11M15 4V2M15 14v-2M10 7H8M22 7h-2M18.5 3.5L19.5 2.5M18.5 10.5l1 1" /></Icon>
            </Button>
            <Button isIconOnly radius="full" color="primary" aria-label="Send" isLoading={sending}
              isDisabled={!ready || !(question.trim() || file)} onPress={() => send()}>
              <Icon><path d="M12 19V5M5 12l7-7 7 7" /></Icon>
            </Button>
          </div>
        </div>
      </div>
      <p className="text-center text-xs text-default-500">
        {!canWrite ? "You have view-only access, so you cannot ask new questions."
          : file
            ? ai.data?.enabled
              ? `The file goes to ${ai.data.at_home ? "your own model" : ai.data.host} with each question until you remove it. It is not saved.`
              : "Reading a file needs a connected AI model."
          : ai.data?.enabled
            ? `Zuri can make mistakes. Check important answers. ${auto
              ? "Auto: changes are saved for you; deleting and other risky steps still ask."
              : "Nothing changes until you press Save."}${
              ai.data.at_home ? "" : ` Your figures are sent to ${ai.data.host}.`}`
            : "It only reads your figures. Connect an AI model to have it fill in changes."}
      </p>
    </div>
  );
}
