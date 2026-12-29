// "Mark paid" and "Mark arrived" for dated items, used by Home and Calendar.
import { useState } from "react";
import { Button } from "@heroui/react";
import { post } from "../../api";
import { FormModal, accountFields, accountValue, todayIso, useAccounts, useCanWrite } from "./shared";

const LABELS = { bill: "Mark paid", income: "Mark arrived", mortgage: "Log payment" };

export function EventAction({ event, onDone, onError }) {
  const canWrite = useCanWrite();
  const accounts = useAccounts();
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  if (!canWrite || !LABELS[event.type] || event.status === "paid") return null;

  const [year, month] = String(event.month || event.date.slice(0, 7)).split("-").map(Number);
  // Something due earlier is dated when it was due, so it lands in its month.
  const date = event.date < todayIso() ? event.date : todayIso();

  async function payBill() {
    setBusy(true);
    try {
      await post(`/api/recurring-expenses/${event.item_id}/paid/`, { year, month });
      await onDone();
    } catch (e) {
      onError?.(e.message);
    } finally {
      setBusy(false);
    }
  }

  const amountField = { key: "amount", label: "Amount", type: "amount", required: true, positive: true };

  function open() {
    if (event.type === "bill") return payBill();
    if (event.type === "income") {
      return setForm({
        title: `${event.title} arrived`, submitLabel: "Mark arrived",
        fields: [amountField], values: { amount: event.amount },
        onSubmit: async (v) => {
          await post(`/api/recurring-income/${event.item_id}/received/`, { year, month, amount: v.amount });
          await onDone();
        },
      });
    }
    return setForm({
      title: "Log a mortgage payment", submitLabel: "Log payment",
      fields: [
        amountField,
        { key: "date", label: "Date paid", type: "date", required: true },
        { key: "record", label: "Count it as spending", type: "check",
          description: "Leave off if the mortgage is already a recurring bill, or it counts twice." },
        ...accountFields(accounts, "Paid from (optional)"),
      ],
      values: { amount: event.amount, date, record: true, account_id: "" },
      onSubmit: async (v) => {
        await post("/api/mortgage/payments/", { ...v, account_id: accountValue(v.account_id) });
        await onDone();
      },
    });
  }

  return (
    // Rows are often links; acting on one must not also follow it.
    <span onClick={(e) => { e.preventDefault(); e.stopPropagation(); }}>
      <Button size="sm" variant="flat" color="success" radius="full" isLoading={busy} onPress={open}>
        {LABELS[event.type]}
      </Button>
      <FormModal form={form} onClose={() => setForm(null)} />
    </span>
  );
}
