// Shared page components for the new glass UI, ported from the mockup
// (frontend/src/mockup/ui.jsx) to the live app. No Logo here: the app uses
// IconLogo from ./icons instead.
import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Card, CardBody, Link, Spinner, cn } from "@heroui/react";
import { Link as RouterLink } from "react-router-dom";
import { get } from "../api";

// A HeroUI link that moves around the app without reloading it. It takes the
// size of the text around it unless the caller says otherwise.
export function AppLink({ className, ...props }) {
  return <Link as={RouterLink} className={cn("text-[length:inherit]", className)} {...props} />;
}

// Greeting follows the visitor's local clock.
export function greeting() {
  const hour = new Date().getHours();
  return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
}

export function PageHead({ title, sub, children }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="pr-14 text-3xl font-bold tracking-tight md:pr-0">{title}</h1>
        {sub && <p className="mt-1 text-sm text-default-500">{sub}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

export function Stat({ label, value, hint, tone, hero, spark }) {
  const toneClass = tone === "good" ? "text-success" : tone === "bad" ? "text-danger" : "";
  return (
    <Card shadow="md" radius="lg" className={hero ? "bg-gradient-to-br from-primary to-[#4f8df5] text-primary-foreground" : ""}>
      <CardBody className="flex-row items-end justify-between gap-3 p-5">
        <div className="flex min-w-0 flex-col gap-1">
          <span className={`text-sm ${hero ? "text-primary-foreground/80" : "text-default-500"}`}>{label}</span>
          <span className={`text-2xl font-bold tabular-nums ${toneClass}`}>{value}</span>
          {hint && <span className={`text-xs ${hero ? "text-primary-foreground/80" : "text-default-500"}`}>{hint}</span>}
        </div>
        {spark}
      </CardBody>
    </Card>
  );
}

export function StatRow({ children, cols = 4 }) {
  const grid = { 3: "sm:grid-cols-3", 4: "sm:grid-cols-2 lg:grid-cols-4" }[cols];
  return <div className={`mb-4 grid grid-cols-1 gap-4 ${grid}`}>{children}</div>;
}

// Loads one GET endpoint. `data` is null until it arrives, and stays on screen
// while a reload runs so the page does not flash back to a spinner.
export function useLoad(path) {
  const [state, setState] = useState({ path, data: null, error: "" });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    get(path)
      .then((data) => alive && setState({ path, data, error: "" }))
      .catch((e) => alive && setState({ path, data: null, error: e.message }));
    return () => { alive = false; };
  }, [path, tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  // Data for a previous path (another year, another page) must not show as current.
  const current = state.path === path ? state : { data: null, error: "" };
  return { data: current.data, error: current.error, reload };
}

export function Loading({ label = "Loading..." }) {
  return (
    <div className="flex items-center gap-3 py-6 text-sm text-default-500" role="status">
      <Spinner size="sm" />
      {label}
    </div>
  );
}

export function ErrorNote({ message, onRetry, className = "mb-4" }) {
  if (!message) return null;
  return (
    <Alert color="danger" radius="lg" className={className} title={message}
      classNames={{ title: "text-sm font-medium" }}
      endContent={onRetry && (
        <Button size="sm" variant="flat" color="danger" radius="full" onPress={onRetry}>Try again</Button>
      )} />
  );
}

// A short confirmation or caution, such as "Saved".
export function Notice({ color = "success", className, children }) {
  if (!children) return null;
  return (
    <Alert role="status" color={color} radius="lg" className={className} title={children}
      classNames={{ title: "text-sm font-medium" }} />
  );
}

export function Empty({ title, children }) {
  return (
    <Card shadow="md" radius="lg">
      <CardBody className="items-center gap-2 p-8 text-center">
        <p className="font-semibold">{title}</p>
        {children && <div className="max-w-md text-sm text-default-500">{children}</div>}
      </CardBody>
    </Card>
  );
}
