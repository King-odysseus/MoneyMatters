import { useState } from "react";
import { Button, Card, CardBody, Chip, Input, Progress } from "@heroui/react";
import { Navigate, useNavigate } from "react-router-dom";
import { post } from "../api";
import { useAuth } from "../auth";
import { IconChevronRight, IconLogo } from "../components/icons";

// Household setup, rebuilt to match the onboarding mockup
// (frontend/src/mockup/onboarding.jsx): a glass card on the left holding the
// logo and a step list, and a wizard card on the right with a step chip,
// progress bar and Back / Continue buttons. Only the steps the existing
// backend supports are offered: the household and pot names go to
// /api/onboard/ in one call at the end. Workbook import, opening account
// balances, income sources, bills and the mortgage step need backend work
// first (docs/MOCKUP_PARITY.md marks them).
const STEPS = [
  ["start", "Start", "Import a workbook or begin fresh"],
  ["household", "Your household", "Who is using the app"],
  ["pots", "Pots and goals", "What you are saving for"],
  ["review", "All set", "Check and start"],
];

function Stepper({ index }) {
  return (
    <ol className="flex flex-col gap-1">
      {STEPS.map(([key, title, hint], i) => {
        const done = i < index;
        const active = i === index;
        return (
          <li key={key} className={`flex items-center gap-3 rounded-2xl px-3 py-2.5 ${active ? "mm-glass-soft" : ""}`}>
            <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold ${done ? "bg-success text-success-foreground" : active ? "bg-primary text-primary-foreground" : "bg-default-100 text-default-500"}`}>
              {done ? "\u2713" : i + 1}
            </span>
            <span className="min-w-0 leading-tight">
              <span className={`block text-sm ${active ? "font-bold" : "font-medium"}`}>{title}</span>
              <span className="block truncate text-xs text-default-500">{hint}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

export default function Onboarding() {
  const { me, setMe } = useAuth();
  const navigate = useNavigate();
  const [index, setIndex] = useState(0);
  const [form, setForm] = useState({
    full_name: me?.profile?.full_name || "",
    household_name: "",
  });
  const [pots, setPots] = useState(["", "", ""]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // Already set up? Go home. Signed out? Go sign in. Same guards as before.
  if (me && me.onboarded) return <Navigate to="/" replace />;
  if (me === false) return <Navigate to="/signin" replace />;

  const [key, title] = STEPS[index];
  const last = index === STEPS.length - 1;
  const pct = ((index + 1) / STEPS.length) * 100;

  const householdValid = form.full_name.trim() !== "" && form.household_name.trim() !== "";
  const potNames = pots.map((p) => p.trim()).filter(Boolean);

  async function finish() {
    if (!householdValid) return;
    setBusy(true);
    setError("");
    try {
      const updated = await post("/api/onboard/", {
        full_name: form.full_name.trim(),
        household_name: form.household_name.trim(),
        pots: potNames,
      });
      setMe(updated);
      navigate("/", { replace: true });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  const body = {
    start: (
      <div className="flex flex-col gap-4">
        <p className="text-sm text-default-500">
          Already keep a spreadsheet? Workbook import arrives with a later
          release. For now, start fresh and type it in: the wizard takes about
          a minute and everything can be changed later.
        </p>
        <div className="mm-glass-soft flex flex-col items-center gap-3 rounded-3xl border-2 border-dashed border-default-300 px-6 py-12 text-center">
          <span className="text-base font-semibold">Set up your household</span>
          <span className="text-sm text-default-500">
            Your name, a household name and the savings pots you are filling.
          </span>
        </div>
      </div>
    ),
    household: (
      <div className="flex flex-col gap-4">
        <p className="text-sm text-default-500">
          The household is the shared space: every transaction, pot and budget
          belongs to it. You will be its admin and can invite others later.
        </p>
        <Input
          label="Your name"
          value={form.full_name}
          onValueChange={(full_name) => setForm({ ...form, full_name })}
          autoComplete="name"
          autoFocus
        />
        <Input
          label="Household name"
          placeholder="The Jordan Household"
          value={form.household_name}
          onValueChange={(household_name) => setForm({ ...form, household_name })}
        />
      </div>
    ),
    pots: (
      <div className="flex flex-col gap-4">
        <p className="text-sm text-default-500">
          Pots are slices of your savings, so money is never counted twice.
          Name a few now; goal amounts and target dates arrive with a later
          backend release.
        </p>
        <div className="pot-picker">
          {pots.map((pot, i) => (
            <div className="row" key={i}>
              <Input
                value={pot}
                placeholder={i === 0 ? "Rainy Day" : `Pot ${i + 1} (optional)`}
                aria-label={`Pot ${i + 1} name`}
                onValueChange={(value) => setPots(pots.map((p, j) => (j === i ? value : p)))}
                variant="bordered"
              />
              {pots.length > 1 && (
                <Button size="sm" color="danger" variant="flat" radius="full" type="button"
                  onPress={() => setPots(pots.filter((_, j) => j !== i))}>
                  Remove
                </Button>
              )}
            </div>
          ))}
          {pots.length < 6 && (
            <Button size="sm" variant="bordered" radius="full" type="button"
              onPress={() => setPots([...pots, ""])}>
              Add another pot
            </Button>
          )}
        </div>
      </div>
    ),
    review: (
      <div className="flex flex-col gap-3">
        <div className="mm-glass-soft flex items-center justify-between gap-4 rounded-2xl px-4 py-3">
          <span className="text-sm text-default-500">Household</span>
          <span className="text-right text-sm font-semibold">{form.household_name.trim() || "My household"}</span>
        </div>
        <div className="mm-glass-soft flex items-center justify-between gap-4 rounded-2xl px-4 py-3">
          <span className="text-sm text-default-500">Person</span>
          <span className="text-right text-sm font-semibold">{form.full_name.trim() || "You"}</span>
        </div>
        <div className="mm-glass-soft flex items-center justify-between gap-4 rounded-2xl px-4 py-3">
          <span className="text-sm text-default-500">Pots</span>
          <span className="text-right text-sm font-semibold">
            {potNames.length === 0 ? "None yet" : potNames.join(", ")}
          </span>
        </div>
        <p className="text-sm text-default-500">
          Your household is created when you press Finish setup. Everything can
          be changed later in Settings.
        </p>
      </div>
    ),
  }[key];

  return (
    <div className="mx-auto grid min-h-screen max-w-5xl items-center gap-5 p-4 md:grid-cols-[17rem_1fr] md:p-6">
      <Card shadow="md" radius="lg" className="mm-glass">
        <CardBody className="gap-5 p-5">
          <div className="flex items-center gap-3 px-1">
            <IconLogo className="h-9 w-9" />
            <span className="text-lg font-bold">Money<span className="text-primary">Matters</span></span>
          </div>
          <Stepper index={index} />
        </CardBody>
      </Card>

      <Card shadow="lg" radius="lg" className="mm-glass">
        <CardBody className="gap-5 p-7">
          <div className="flex items-start justify-between gap-3">
            <div>
              <Chip size="sm" variant="flat" color="primary">
                Step {index + 1} of {STEPS.length}
              </Chip>
              <h1 className="mt-2 text-2xl font-bold tracking-tight">
                {last ? "You are ready to go" : title}
              </h1>
            </div>
          </div>
          <Progress aria-label="Setup progress" size="sm" value={pct} color="primary" />
          {error && <div className="auth-error" role="alert">{error}</div>}
          <div className="min-h-[16rem]">{body}</div>
          <div className="flex items-center justify-between">
            <Button radius="full" variant="flat" isDisabled={index === 0}
              onPress={() => setIndex(index - 1)}>
              Back
            </Button>
            {last ? (
              <Button radius="full" color="primary" isLoading={busy} isDisabled={!householdValid}
                onPress={finish} endContent={<IconChevronRight className="h-4 w-4" />}>
                {busy ? "Creating..." : "Finish setup"}
              </Button>
            ) : (
              <Button radius="full" color="primary"
                isDisabled={key === "household" && !householdValid}
                onPress={() => setIndex(index + 1)}
                endContent={<IconChevronRight className="h-4 w-4" />}>
                Continue
              </Button>
            )}
          </div>
        </CardBody>
      </Card>
    </div>
  );
}