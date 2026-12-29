import { useState } from "react";
import { Button, Card, CardBody, Select, SelectItem, Tab, Tabs } from "@heroui/react";
import { currency, del, get, post } from "../../api";
import { useAuth } from "../../auth";
import { PageHead, Stat, StatRow } from "../../components/ui";
import {
  ErrorNote, SectionTitle, ViewerNote, fetchAll, todayIso, useCanWrite, useFeatureRecords, useLoad,
} from "./shared";

const WEEKS = Array.from({ length: 52 }, (_, i) => i + 1);
const UNITS = [1, 2, 5, 10, 20];

export function Challenge() {
  const canWrite = useCanWrite();
  const { me } = useAuth();
  const { records, error, setError, save } = useFeatureRecords("challenge");
  const household = useLoad(() => get("/api/household/"));
  const pots = useLoad(() => fetchAll("/api/pots/"));
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear);
  const [chosen, setChosen] = useState("");
  const [saving, setSaving] = useState(false);

  // Records saved without a year belong to the current one.
  const yearOf = (record) => record.payload?.year ?? thisYear;
  // Names on old records stay visible even when they match no member today.
  const people = [...new Set([
    ...(household.data?.members ?? []).map((m) => m.display_name),
    ...(records ?? []).map((r) => r.payload?.person),
  ].filter(Boolean))];
  const own = me.profile.display_name;
  const person = chosen || (people.includes(own) ? own : people[0]) || own;
  const years = [...new Set([thisYear + 1, thisYear, thisYear - 1, ...(records ?? []).map(yearOf)])].sort((a, b) => b - a);

  const record = records?.find((r) => r.payload?.person === person && yearOf(r) === year);
  const done = new Set(record?.payload?.weeks ?? []);
  const unit = record?.payload?.weekly_unit ?? 1;
  const saved = [...done].reduce((s, week) => s + week, 0) * unit;
  const nextWeek = WEEKS.find((week) => !done.has(week));
  const locked = !canWrite || saving || records === null || !household.data;

  // One save at a time, so quick taps cannot overwrite each other.
  async function write(weeks, weeklyUnit, extra = {}) {
    if (locked) return;
    setSaving(true);
    setError("");
    try {
      // With a pot chosen, ticking a week moves that week's money into it.
      const moves = { ...(record?.payload?.moves ?? {}) };
      const potId = "pot_id" in extra ? extra.pot_id : record?.payload?.pot_id ?? null;
      const before = new Set(record?.payload?.weeks ?? []);
      for (const week of before) {
        if (!weeks.has(week) && moves[week]) {
          // Already deleted by hand on the Pots page is fine.
          await del(`/api/transfers/${moves[week]}/`).catch((e) => { if (e.status !== 404) throw e; });
          delete moves[week];
        }
      }
      for (const week of weeks) {
        if (potId && !before.has(week)) {
          const made = await post("/api/transfers/", {
            date: todayIso(), amount: week * weeklyUnit, note: `Savings challenge week ${week}`,
            from_type: "main", to_type: "pot", to_id: potId,
          });
          moves[week] = made.id;
        }
      }
      await save(record, {
        person, year, weeks: [...weeks].sort((a, b) => a - b), weekly_unit: weeklyUnit, pot_id: potId, moves,
      });
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  const toggle = (week) => {
    const weeks = new Set(done);
    if (weeks.has(week)) weeks.delete(week);
    else weeks.add(week);
    write(weeks, unit);
  };

  return (
    <>
      <PageHead title="Savings challenge" sub="Save a little more each week for 52 weeks. Tick each week once it is saved.">
        <Select aria-label="Challenge year" size="sm" className="w-28" disallowEmptySelection
          selectedKeys={[String(year)]} onSelectionChange={(keys) => setYear(Number([...keys][0]))}>
          {years.map((y) => <SelectItem key={String(y)}>{String(y)}</SelectItem>)}
        </Select>
      </PageHead>
      <ViewerNote canWrite={canWrite} />
      {people.length > 1 && (
        <Tabs selectedKey={person} onSelectionChange={(k) => setChosen(String(k))} aria-label="Person" radius="full"
          className="mb-4" classNames={{ base: "max-w-full", tabList: "overflow-x-auto" }}>
          {people.map((name) => <Tab key={name} title={name} />)}
        </Tabs>
      )}

      <ErrorNote message={error || household.error} />

      <StatRow cols={3}>
        <Stat hero label={`Saved in ${year}`} value={currency(saved)} hint={`Full challenge is ${currency(1378 * unit)}`} />
        <Stat label="Weeks done" value={`${done.size} of 52`} hint={`For ${person}`} />
        <Stat label="Next payment" value={nextWeek ? currency(nextWeek * unit) : "All done"}
          hint={nextWeek ? `Week ${nextWeek}` : "Challenge complete"} />
      </StatRow>

      <Card shadow="md" radius="lg">
        <SectionTitle hint={records === null ? "Loading..." : "Each person has a fresh set of weeks every year."}>52 weeks</SectionTitle>
        <CardBody className="px-5 pb-5">
          <Select className="mb-4 max-w-xs" size="sm" label="Weekly step" disallowEmptySelection
            selectedKeys={[String(unit)]} isDisabled={locked || done.size > 0}
            description={done.size > 0 ? "Untick all weeks to change the step." : "How much the saving grows each week."}
            onSelectionChange={(keys) => {
              const next = Number([...keys][0]);
              if (UNITS.includes(next) && next !== unit) write(done, next);
            }}>
            {UNITS.map((u) => <SelectItem key={String(u)}>{currency(u)}</SelectItem>)}
          </Select>
          <Select className="mb-4 max-w-xs" size="sm" label="Move each ticked week into" disallowEmptySelection
            selectedKeys={[String(record?.payload?.pot_id ?? "none")]} isDisabled={locked}
            onSelectionChange={(keys) => {
              const key = [...keys][0];
              write(done, unit, { pot_id: key === "none" ? null : Number(key) });
            }}>
            <SelectItem key="none">Nowhere, just tick</SelectItem>
            {(pots.data ?? []).map((p) => <SelectItem key={String(p.id)}>{p.name}</SelectItem>)}
          </Select>
          <div className="grid grid-cols-7 gap-2 sm:grid-cols-[repeat(13,minmax(0,1fr))]">
            {WEEKS.map((week) => (
              <Button key={week} size="sm" radius="full" className="min-w-0 px-0" isDisabled={locked}
                aria-pressed={done.has(week)} aria-label={`Week ${week}, ${currency(week * unit)}`}
                variant={done.has(week) ? "solid" : "flat"} color={done.has(week) ? "success" : "default"}
                onPress={() => toggle(week)}>
                {week}
              </Button>
            ))}
          </div>
        </CardBody>
      </Card>
    </>
  );
}
