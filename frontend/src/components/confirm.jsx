// A "are you sure?" pop-up drawn with HeroUI, used in place of the browser's
// own window.confirm. `await confirmDialog(question)` answers true or false.
import { useEffect, useState } from "react";
import { Button, Modal, ModalBody, ModalContent, ModalFooter, ModalHeader } from "@heroui/react";

let ask = null;

export function confirmDialog(message) {
  // Without the host there is nothing to press, so the safe answer is no.
  if (!ask) return Promise.resolve(false);
  return new Promise((resolve) => ask({ message, resolve }));
}

export function ConfirmHost() {
  // Kept after closing so the words do not vanish while the window fades out.
  const [question, setQuestion] = useState(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    ask = (next) => {
      // A second question answers the first with "no" rather than leaving it hanging.
      setQuestion((previous) => { previous?.resolve(false); return next; });
      setOpen(true);
    };
    return () => { ask = null; };
  }, []);

  function answer(yes) {
    question?.resolve(yes);
    setOpen(false);
  }

  const destructive = /^(delete|remove|cancel|disconnect|clear|undo)/i.test(question?.message ?? "");

  return (
    <Modal isOpen={open} onClose={() => answer(false)} placement="center" backdrop="blur" size="sm" hideCloseButton>
      <ModalContent>
        <ModalHeader>Please confirm</ModalHeader>
        <ModalBody>
          <p className="text-sm">{question?.message}</p>
        </ModalBody>
        <ModalFooter>
          <Button variant="flat" radius="full" onPress={() => answer(false)}>Cancel</Button>
          <Button color={destructive ? "danger" : "primary"} radius="full" onPress={() => answer(true)}>OK</Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
