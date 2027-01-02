// Earlier conversations with Zuri: find one, open it again, or delete it.
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Button, Card, CardBody, Chip, Input } from "@heroui/react";
import { del } from "../../api";
import { confirmDialog } from "../../components/confirm";
import { ErrorNote, useCanWrite, useLoad } from "./shared";
import { forgetSuggestions, loadTurns, newChatId, openChat, openedChat } from "./assistantChat";

// Newest conversation first; each is titled by what was asked first.
function conversations(turns) {
  const chats = new Map();
  for (const turn of turns) chats.set(turn.chat, [...(chats.get(turn.chat) ?? []), turn]);
  return [...chats].map(([id, own]) => ({ id, turns: own, title: own[0].question, latest: own.at(-1) }))
    .sort((a, b) => b.latest.id - a.latest.id);
}

const when = (iso) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "");

export function ChatHistory() {
  const navigate = useNavigate();
  const canWrite = useCanWrite();
  const turns = useLoad(loadTurns);
  const [search, setSearch] = useState("");
  const chats = conversations(turns.data ?? []);
  const sought = search.trim().toLowerCase();
  const found = sought
    ? chats.filter((chat) => chat.turns.some((turn) =>
      [turn.question, turn.answer, turn.shown].join(" ").toLowerCase().includes(sought)))
    : chats;
  const open = openedChat() ?? turns.data?.at(-1)?.chat;

  function go(id) {
    openChat(id);
    navigate("/assistant");
  }

  // `chat` is one conversation, or nothing for all of them.
  async function remove(chat) {
    if (!(await confirmDialog(chat ? `Delete the chat "${chat.title}"?` : "Delete every chat? This cannot be undone."))) {
      return;
    }
    try {
      await del(chat ? `/api/assistant/ask/?chat=${encodeURIComponent(chat.id)}` : "/api/assistant/ask/");
      forgetSuggestions(chat ? chat.turns : turns.data);
      turns.setData(chat ? turns.data.filter((turn) => turn.chat !== chat.id) : []);
      turns.setError("");
    } catch (e) {
      turns.setError(e.message);
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2 pr-14 xl:pr-0">
        <h1 className="mr-auto text-2xl font-bold tracking-tight">Chat history</h1>
        <Button as={Link} to="/assistant" variant="light" radius="full">Back to Zuri</Button>
        {canWrite && (
          <Button color="primary" radius="full" onPress={() => go(newChatId())}>New chat</Button>
        )}
      </div>
      <ErrorNote message={turns.error} />
      {!turns.data && !turns.error && <p className="text-sm text-default-500">Loading earlier chats...</p>}
      {turns.data?.length === 0 && (
        <p className="text-sm text-default-500">No chats yet. What you ask Zuri is kept here.</p>
      )}
      {chats.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <Input type="search" aria-label="Search chats" placeholder="Search chats" radius="full"
            className="min-w-[12rem] flex-1" value={search} onValueChange={setSearch} />
          {canWrite && (
            <Button variant="flat" color="danger" radius="full" onPress={() => remove()}>Clear all history</Button>
          )}
        </div>
      )}
      {chats.length > 0 && found.length === 0 && <p className="text-sm text-default-500">No chat mentions that.</p>}
      {found.map((chat) => (
        <Card key={chat.id} shadow="sm" radius="lg" className="shrink-0">
          <CardBody className="flex-row items-center gap-2">
            <button type="button" className="min-w-0 flex-1 rounded-lg px-2 py-1 text-left" onClick={() => go(chat.id)}>
              <span className="block truncate font-semibold">{chat.title}</span>
              <span className="block truncate text-sm text-default-500">{chat.latest.answer}</span>
              <span className="block text-xs text-default-500">
                {when(chat.latest.at)} - {chat.turns.length} {chat.turns.length === 1 ? "question" : "questions"}
              </span>
            </button>
            {chat.id === open && <Chip size="sm" variant="flat" color="primary">Open</Chip>}
            {canWrite && (
              <Button size="sm" variant="light" color="danger" radius="full" aria-label={`Delete ${chat.title}`}
                onPress={() => remove(chat)}>Delete</Button>
            )}
          </CardBody>
        </Card>
      ))}
    </div>
  );
}
