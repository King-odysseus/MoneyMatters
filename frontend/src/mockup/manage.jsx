import React, { useState, useSyncExternalStore } from "react";
import {
  Button, Input, Modal, ModalBody, ModalContent, ModalFooter, ModalHeader, Select, SelectItem,
} from "@heroui/react";
import { BUDGETS, FEES, POTS } from "./data";

/* Budgets, pots and fees are edited from two places: their own page and
   Settings. They share one small store so a new budget added in Settings shows
   on the Budgets page straight away. Preview only: nothing is saved. */
const store = { budgets: [...BUDGETS], pots: [...POTS], fees: [...FEES] };
const listeners = new Set();
const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const commit = (key, next) => { store[key] = next; listeners.forEach((fn) => fn()); };

export function useManaged(key) {
  const list = useSyncExternalStore(subscribe, () => store[key]);
  return {
    list,
    add: (item) => commit(key, [...store[key], item]),
    remove: (index) => commit(key, store[key].filter((_, i) => i !== index)),
    update: (index, patch) => commit(key, store[key].map((x, i) => (i === index ? { ...x, ...patch } : x))),
  };
}

export const todayLabel = () => new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "short" });

/* A payment is capped at what is still owed, so paid can never pass the total. */
export const withPayment = (fee, amount, note = "") => {
  const applied = Math.min(amount, fee.total - fee.paid);
  if (applied <= 0) return {};
  return { paid: fee.paid + applied, payments: [...fee.payments, { date: todayLabel(), amount: applied, note }] };
};

const POT_COLORS = ["primary", "success", "warning", "secondary", "danger"];
const CURRENCIES = [["GBP", "GBP, British pound"], ["NGN", "NGN, Nigerian naira"], ["KES", "KES, Kenyan shilling"], ["USD", "USD, US dollar"]];

function FormModal({ title, isOpen, onOpenChange, valid, onSave, saveLabel, children }) {
  return (
    <Modal isOpen={isOpen} onOpenChange={onOpenChange} placement="center">
      <ModalContent>
        {(close) => (
          <>
            <ModalHeader>{title}</ModalHeader>
            <ModalBody>{children}</ModalBody>
            <ModalFooter>
              <Button radius="full" variant="flat" onPress={close}>Cancel</Button>
              <Button radius="full" color="primary" isDisabled={!valid} onPress={() => { onSave(); close(); }}>{saveLabel}</Button>
            </ModalFooter>
          </>
        )}
      </ModalContent>
    </Modal>
  );
}

export function NewBudgetModal({ isOpen, onOpenChange }) {
  const { add } = useManaged("budgets");
  const [name, setName] = useState("");
  const [limit, setLimit] = useState("");
  return (
    <FormModal title="New budget" saveLabel="Save budget" isOpen={isOpen} onOpenChange={onOpenChange}
      valid={name.trim() && Number(limit) > 0}
      onSave={() => { add({ name: name.trim(), spent: 0, limit: Number(limit) }); setName(""); setLimit(""); }}>
      <Input label="Category" value={name} onValueChange={setName} autoFocus description="For example Food, Fun or Health." />
      <Input label="Monthly limit" value={limit} onValueChange={setLimit} startContent="£" inputMode="decimal" />
    </FormModal>
  );
}

export function NewPotModal({ isOpen, onOpenChange }) {
  const { list, add } = useManaged("pots");
  const [name, setName] = useState("");
  const [goal, setGoal] = useState("");
  const [saved, setSaved] = useState("");
  const [by, setBy] = useState("");
  return (
    <FormModal title="New pot or goal" saveLabel="Save pot" isOpen={isOpen} onOpenChange={onOpenChange}
      valid={name.trim() && Number(goal) > 0}
      onSave={() => {
        add({ name: name.trim(), saved: Number(saved) || 0, goal: Number(goal), by: by.trim(), color: POT_COLORS[list.length % POT_COLORS.length] });
        setName(""); setGoal(""); setSaved(""); setBy("");
      }}>
      <Input label="Name" value={name} onValueChange={setName} autoFocus />
      <Input label="Goal" value={goal} onValueChange={setGoal} startContent="£" inputMode="decimal" />
      <Input label="Saved so far" value={saved} onValueChange={setSaved} startContent="£" inputMode="decimal" />
      <Input label="Target date" value={by} onValueChange={setBy} placeholder="Dec 2027" />
    </FormModal>
  );
}

export function NewFeeModal({ isOpen, onOpenChange }) {
  const { add } = useManaged("fees");
  const [child, setChild] = useState("");
  const [currency, setCurrency] = useState("GBP");
  const [total, setTotal] = useState("");
  const [paid, setPaid] = useState("");
  return (
    <FormModal title="New fee" saveLabel="Save fee" isOpen={isOpen} onOpenChange={onOpenChange}
      valid={child.trim() && Number(total) > 0}
      onSave={() => {
        const already = Math.min(Number(paid) || 0, Number(total));
        add({ child: child.trim(), currency, total: Number(total), paid: already, payments: already > 0 ? [{ date: todayLabel(), amount: already, note: "Paid before adding" }] : [] });
        setChild(""); setTotal(""); setPaid("");
      }}>
      <Input label="Who is it for" value={child} onValueChange={setChild} autoFocus />
      <Select label="Currency" selectedKeys={[currency]} onSelectionChange={(k) => setCurrency([...k][0] ?? currency)}>
        {CURRENCIES.map(([k, l]) => <SelectItem key={k}>{l}</SelectItem>)}
      </Select>
      <Input label="Total for the year" value={total} onValueChange={setTotal} inputMode="decimal" />
      <Input label="Paid so far" value={paid} onValueChange={setPaid} inputMode="decimal" />
    </FormModal>
  );
}

/* One amount, used for "Add money" on a pot and "Log a payment" on a fee. */
export function AmountModal({ title, label, prefix, isOpen, onOpenChange, onSave }) {
  const [amount, setAmount] = useState("");
  return (
    <FormModal title={title} saveLabel="Save" isOpen={isOpen} onOpenChange={onOpenChange}
      valid={Number(amount) > 0} onSave={() => { onSave(Number(amount)); setAmount(""); }}>
      <Input label={label} value={amount} onValueChange={setAmount} startContent={prefix} inputMode="decimal" autoFocus />
    </FormModal>
  );
}
