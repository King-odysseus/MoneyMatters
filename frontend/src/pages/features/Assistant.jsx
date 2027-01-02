import { useCallback, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { Button, Card, CardBody, Input, cn } from "@heroui/react";
import { del, get, put } from "../../api";
import { useAuth } from "../../auth";
import { Notice, greeting } from "../../components/ui";
import { ErrorNote, SectionTitle, useCanWrite } from "./shared";
import { ChatLog, Composer, useAssistantChat } from "./assistantChat";
import { BuiltInModel } from "./BuiltInModel";
import { confirmDialog } from "../../components/confirm";

// The page runs the full width so the chat scrolls at the window's edge; these
// keep what is inside it in a centred column.
const COLUMN = "mx-auto w-full max-w-[50rem] shrink-0 px-4 md:max-w-[52rem] md:px-8";

// Addresses of common services, to save typing them.
const PRESETS = [
  ["Ollama (this computer)", "http://127.0.0.1:11434/v1"],
  ["LM Studio (this computer)", "http://127.0.0.1:1234/v1"],
  ["OpenAI", "https://api.openai.com/v1"],
];

// Where an admin picks the model: the one built into the app, or an
// OpenAI-compatible service. Without either the built-in answers are used and
// nothing leaves the computer.
function AiModel({ current, onChange }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ base_url: "", model: "", api_key: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));
  const reload = useCallback(
    () => get("/api/assistant/settings/").then(onChange).catch((e) => setError(e.message)),
    [onChange],
  );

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
    <Card shadow="md" radius="lg">
      <SectionTitle hint="For fuller answers, and changes filled in for you to check."
        action={!open && (
          <Button size="sm" variant="flat" color="primary" radius="full" onPress={edit}>
            {current.enabled && !current.builtin ? "Change"
              : current.builtin_available ? "Connect another service" : "Connect an AI model"}
          </Button>
        )}>AI model</SectionTitle>
      <CardBody className="gap-3 px-5 pb-5">
        <p className="text-sm text-default-500">
          {!current.enabled ? "No AI model yet. The built-in answers are used."
            : current.builtin ? `Using ${current.model} on this computer.` : `Connected to ${current.model} at ${current.host}.`}
        </p>
        {current.builtin_available && !open && <BuiltInModel inUse={Boolean(current.builtin)} onChange={reload} />}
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
              Each question is sent to that address with your totals, balances, the names and amounts of your
              bills, regular income, budgets, pots and accounts, and the recent chat, not your individual
              entries. A service outside your computer can see them.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button color="primary" radius="full" isLoading={busy} isDisabled={!form.base_url.trim() || !form.model.trim()}
                onPress={save}>Save and test</Button>
              <Button variant="flat" radius="full" onPress={() => setOpen(false)}>Cancel</Button>
              {current.enabled && !current.builtin && <Button variant="light" color="danger" radius="full" onPress={remove}>Disconnect</Button>}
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
  const { me } = useAuth();
  const isAdmin = me.profile.permission_role === "ADMIN";
  const canWrite = useCanWrite();
  const chat = useAssistantChat();
  const { ai, history, started } = chat;
  // The floating chat sends admins here with the settings already open.
  const [showModel, setShowModel] = useState(Boolean(useLocation().state?.model));
  const name = (me.profile.display_name || "").split(" ")[0] || "there";
  // The settings stand in for the conversation and let the page scroll: a
  // scrolling box around the card would cut its shadow off.
  const modelOpen = showModel && isAdmin && Boolean(ai.data);

  return (
    <div className={cn("flex w-full flex-col gap-3", !modelOpen && "-mb-4 h-[calc(100dvh-9.5rem)] min-h-[30rem] md:-mb-20 md:h-[calc(100dvh-6rem)]")}>
      <div className={cn(COLUMN, "flex justify-end gap-1")}>
        <div className="mr-14 flex gap-1 xl:mr-0">
          <Button as={Link} to="/assistant/history" size="sm" variant="light" radius="full">Chat history</Button>
          {history.data?.length > 0 && canWrite && (
            <Button size="sm" variant="flat" radius="full" isDisabled={chat.sending}
              onPress={chat.newChat}>New chat</Button>
          )}
        </div>
      </div>
      {modelOpen ? (
        <div className={COLUMN}><AiModel current={ai.data} onChange={ai.setData} /></div>
      ) : started ? (
        <ChatLog chat={chat} canWrite={canWrite}
          className="flex-1 px-[max(1rem,calc(50%-24rem))] md:px-[max(2rem,calc(50%-24rem))]" />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center text-center">
          <h1 className="text-3xl font-bold tracking-tight">{greeting()}, {name}</h1>
          <p className="mt-2 text-default-500">What are we working on?</p>
          {isAdmin && ai.data?.builtin_available && !ai.data.enabled && (
            <Button variant="flat" color="primary" radius="full" className="mt-4" onPress={() => setShowModel(true)}>
              Get Zuri - Local AI
            </Button>
          )}
        </div>
      )}
      <div className={COLUMN}>
        <Composer chat={chat} canWrite={canWrite}
          onModel={isAdmin && ai.data ? () => setShowModel((open) => !open) : undefined} />
      </div>
    </div>
  );
}
