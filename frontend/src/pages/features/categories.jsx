// One category list for every category box, editable from wherever it is used.
import { useEffect, useState } from "react";
import {
  Button, Input, Modal, ModalBody, ModalContent, ModalFooter, ModalHeader, Tab, Tabs,
} from "@heroui/react";
import { get, post } from "../../api";
import { ErrorNote, useCanWrite } from "./shared";

const EMPTY = { expense: [], income: [] };

export function useCategories() {
  const [categories, setCategories] = useState(EMPTY);
  useEffect(() => {
    let alive = true;
    get("/api/categories/").then((c) => alive && setCategories(c)).catch(() => {});
    return () => { alive = false; };
  }, []);
  return [categories, setCategories];
}

function Row({ name, onChange }) {
  const [draft, setDraft] = useState(null); // null = not renaming
  if (draft !== null) {
    return (
      <form className="flex flex-wrap items-center gap-2" onSubmit={async (e) => {
        e.preventDefault();
        if (await onChange({ action: "rename", name, new_name: draft.trim() })) setDraft(null);
      }}>
        <Input size="sm" aria-label={`New name for ${name}`} className="min-w-0 flex-1" maxLength={40}
          autoFocus value={draft} onValueChange={setDraft} />
        <Button size="sm" type="submit" color="primary" radius="full" isDisabled={!draft.trim()}>Save</Button>
        <Button size="sm" variant="light" radius="full" onPress={() => setDraft(null)}>Cancel</Button>
      </form>
    );
  }
  return (
    <div className="flex items-center gap-2">
      <span className="min-w-0 flex-1 truncate text-sm">{name}</span>
      <Button size="sm" variant="flat" radius="full" onPress={() => setDraft(name)}>Rename</Button>
      <Button size="sm" variant="light" color="danger" radius="full" onPress={() => onChange({ action: "remove", name })}>
        Remove
      </Button>
    </div>
  );
}

export function CategoryEditor({ categories, onSaved, initial = "expense" }) {
  const [group, setGroup] = useState(initial);
  const [name, setName] = useState("");
  const [error, setError] = useState("");

  async function change(body) {
    setError("");
    try {
      onSaved(await post("/api/categories/", { group, ...body }));
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <Tabs aria-label="Kind of category" size="sm" radius="full" selectedKey={group}
        onSelectionChange={(k) => setGroup(String(k))}>
        <Tab key="expense" title="Spending" />
        <Tab key="income" title="Money in" />
      </Tabs>
      <form className="flex gap-2" onSubmit={async (e) => {
        e.preventDefault();
        if (name.trim() && await change({ action: "add", name: name.trim() })) setName("");
      }}>
        <Input size="sm" aria-label="New category" placeholder="New category" maxLength={40}
          value={name} onValueChange={setName} />
        <Button size="sm" type="submit" color="primary" radius="full" isDisabled={!name.trim()}>Add</Button>
      </form>
      <ErrorNote message={error} className="mb-0" />
      {(categories[group] ?? []).map((n) => <Row key={`${group}-${n}`} name={n} onChange={change} />)}
      <p className="text-xs text-default-500">
        Renaming also moves past entries, except in closed years. Removing only takes a name off the list.
      </p>
    </div>
  );
}

// onSaved receives the new lists; pages reload there if entries were renamed.
export function ManageCategories({ categories, onSaved, initial }) {
  const canWrite = useCanWrite();
  const [open, setOpen] = useState(false);
  if (!canWrite) return null;
  return (
    <>
      <Button variant="bordered" radius="full" onPress={() => setOpen(true)}>Categories</Button>
      <Modal isOpen={open} onClose={() => setOpen(false)} placement="center" scrollBehavior="inside">
        <ModalContent>
          <ModalHeader>Categories</ModalHeader>
          <ModalBody>
            <CategoryEditor categories={categories} onSaved={onSaved} initial={initial} />
          </ModalBody>
          <ModalFooter>
            <Button color="primary" radius="full" onPress={() => setOpen(false)}>Done</Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </>
  );
}
