// The assistant as a small window over whichever page you are on.
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button, Card } from "@heroui/react";
import { useAuth } from "../auth";
import { ChatLog, Composer, useAssistantChat } from "../pages/features/assistantChat";
import { IconAssistant } from "./icons";

function ChatWindow({ isOpen, onClose }) {
  const isAdmin = useAuth().me.profile.permission_role === "ADMIN";
  const navigate = useNavigate();
  const chat = useAssistantChat();
  const input = useRef(null);
  useEffect(() => {
    if (isOpen) input.current?.focus();
  }, [isOpen]);

  return (
    // Not a modal: the page behind stays usable while you chat.
    <Card role="dialog" aria-label="Zuri" shadow="lg" radius="lg"
      hidden={!isOpen} onKeyDown={(e) => e.key === "Escape" && onClose()}
      className="fixed inset-x-2 bottom-24 z-40 h-[min(36rem,calc(100dvh-8rem))] gap-2 p-3 print:hidden md:inset-x-auto md:bottom-6 md:right-6 md:w-[26rem]">
      <div className="flex shrink-0 items-center gap-1">
        <h2 className="mr-auto px-1 text-base font-bold">Zuri</h2>
        {chat.history.data?.length > 0 && (
          <Button size="sm" variant="light" radius="full" isDisabled={chat.sending} onPress={chat.newChat}>
            New chat
          </Button>
        )}
        <Button size="sm" variant="light" radius="full" onPress={() => { onClose(); navigate("/assistant"); }}>
          Open full page
        </Button>
        <Button isIconOnly size="sm" variant="light" radius="full" aria-label="Close Zuri" onPress={onClose}>
          <span aria-hidden="true">x</span>
        </Button>
      </div>
      {chat.started ? (
        <ChatLog chat={chat} canWrite className="flex-1" />
      ) : (
        <div className="flex flex-1 items-center justify-center text-center text-sm text-default-500">
          What are we working on?
        </div>
      )}
      <Composer chat={chat} canWrite inputRef={input}
        onModel={isAdmin && chat.ai.data ? () => navigate("/assistant", { state: { model: true } }) : undefined} />
    </Card>
  );
}

export default function FloatingAssistant() {
  const [open, setOpen] = useState(false);
  // Kept once opened, so a reply still arrives if the window is closed meanwhile.
  const [used, setUsed] = useState(false);

  return (
    <>
      {!open && (
        <Button isIconOnly color="primary" radius="full" size="lg" aria-label="Open Zuri"
          onPress={() => { setUsed(true); setOpen(true); }}
          className="fixed bottom-24 right-4 z-30 h-14 w-14 shadow-large print:hidden md:bottom-6 md:right-6">
          <IconAssistant className="h-6 w-6" />
        </Button>
      )}
      {used && <ChatWindow isOpen={open} onClose={() => setOpen(false)} />}
    </>
  );
}
