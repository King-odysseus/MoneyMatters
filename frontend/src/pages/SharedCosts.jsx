// Who owes whom: shared costs that someone paid from their own money, split
// equally between the household. All the maths happens server-side at
// /api/shared/, so this page only presents the numbers the endpoint worked out.
import { useState } from "react";
import { Button, Card, CardBody, CardHeader } from "@heroui/react";
import { currency, del, formatDate, post, toIsoDate } from "../api";
import { useAuth } from "../auth";
import { ErrorNote, Loading, PageHead, useLoad } from "../components/ui";

export default function SharedCosts() {
  const { me } = useAuth();
  const canWrite = me.profile.permission_role !== "VIEWER";
  const { data, error, reload } = useLoad("/api/shared/");
  // Failures of the buttons below (mark paid back, remove) are shown here;
  // they belong to an action, not to the page load.
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState(false);

  async function markPaidBack(s) {
    setActionError("");
    setBusy(true);
    try {
      await post("/api/features/settlement/", {
        payload: {
          from: s.from,
          to: s.to,
          amount: Number(s.amount),
          // Local date parts; toISOString() would shift the day near midnight.
          date: toIsoDate(new Date()),
        },
      });
      await reload();
    } catch (e) {
      setActionError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function removeSettlement(id) {
    setActionError("");
    setBusy(true);
    try {
      await del(`/api/features/settlement/${id}/`);
      await reload();
    } catch (e) {
      setActionError(e.message);
    } finally {
      setBusy(false);
    }
  }

  if (data === null && !error) return (
    <>
      <PageHead title="Who owes whom" sub="Shared costs paid from someone's own money, split equally." />
      <Loading />
    </>
  );
  // A failed load must not look like "all square": say what went wrong.
  if (data === null) return (
    <>
      <PageHead title="Who owes whom" sub="Shared costs paid from someone's own money, split equally." />
      <ErrorNote message={error} onRetry={reload} />
    </>
  );

  const { members, suggestions, costs, settlements } = data;

  return (
    <>
      <PageHead title="Who owes whom" sub="Shared costs paid from someone's own money, split equally." />

      {actionError && <ErrorNote message={actionError} />}

      <Card shadow="md" radius="lg">
        <CardHeader className="px-5 pt-5"><h2 className="text-lg font-bold">Settle up</h2></CardHeader>
        <CardBody className="gap-2 px-5 pb-5">
          {suggestions.length === 0 && <p className="text-sm text-default-500">All square.</p>}
          {suggestions.map((s) => (
            <div key={`${s.from}-${s.to}-${s.amount}`} className="flex flex-wrap items-center gap-3 rounded-xl px-2 py-2">
              <p className="min-w-0 flex-1 text-sm">
                {s.from_name} pays {s.to_name} {currency(s.amount)}
              </p>
              {canWrite && (
                <Button size="sm" variant="flat" radius="full" isDisabled={busy}
                  onPress={() => markPaidBack(s)}>
                  Mark as paid back
                </Button>
              )}
            </div>
          ))}
        </CardBody>
      </Card>

      <Card shadow="md" radius="lg" className="mt-4">
        <CardHeader className="px-5 pt-5"><h2 className="text-lg font-bold">Balances</h2></CardHeader>
        <CardBody className="gap-2 px-5 pb-5">
          {members.map((m) => {
            const net = Number(m.net);
            return (
              <div key={m.id} className="flex flex-wrap items-center gap-3 rounded-xl px-2 py-2">
                <p className="min-w-32 flex-1 text-sm font-semibold">{m.name}</p>
                <p className="text-sm text-default-500">Paid {currency(m.paid)}</p>
                <p className="text-sm text-default-500">Fair share {currency(m.share)}</p>
                {net > 0 && <p className="text-sm font-semibold text-success">Is owed {currency(net)}</p>}
                {net < 0 && <p className="text-sm font-semibold text-danger">Owes {currency(-net)}</p>}
                {net === 0 && <p className="text-sm text-default-500">Square</p>}
              </div>
            );
          })}
        </CardBody>
      </Card>

      <Card shadow="md" radius="lg" className="mt-4">
        <CardHeader className="px-5 pt-5"><h2 className="text-lg font-bold">Shared costs</h2></CardHeader>
        <CardBody className="gap-2 px-5 pb-5">
          {costs.length === 0 && (
            <p className="text-sm text-default-500">
              Nothing yet. When adding spending, choose who paid it personally.
            </p>
          )}
          {costs.map((c) => (
            <div key={c.id} className="flex flex-wrap items-center gap-3 rounded-xl px-2 py-2">
              <div className="min-w-32 flex-1">
                <p className="text-sm font-semibold">{c.name}</p>
                <p className="text-xs text-default-500">{formatDate(c.date)}</p>
              </div>
              {c.paid_by_name && <p className="text-sm text-default-500">Paid by {c.paid_by_name}</p>}
              <span className="font-bold tabular-nums">{currency(c.amount)}</span>
            </div>
          ))}
        </CardBody>
      </Card>

      <Card shadow="md" radius="lg" className="mt-4">
        <CardHeader className="px-5 pt-5"><h2 className="text-lg font-bold">Paid back</h2></CardHeader>
        <CardBody className="gap-2 px-5 pb-5">
          {settlements.length === 0 && (
            <p className="text-sm text-default-500">No payments back recorded yet.</p>
          )}
          {settlements.map((s) => (
            <div key={s.id} className="flex flex-wrap items-center gap-3 rounded-xl px-2 py-2">
              <div className="min-w-32 flex-1">
                <p className="text-sm font-semibold">{s.from_name} paid {s.to_name} back</p>
                <p className="text-xs text-default-500">{formatDate(s.date)}</p>
              </div>
              <span className="font-bold tabular-nums">{currency(s.amount)}</span>
              {canWrite && (
                <Button size="sm" variant="light" color="danger" radius="full" isDisabled={busy}
                  aria-label={`Remove payment back from ${s.from_name} to ${s.to_name}`}
                  onPress={() => removeSettlement(s.id)}>
                  Remove
                </Button>
              )}
            </div>
          ))}
        </CardBody>
      </Card>
    </>
  );
}