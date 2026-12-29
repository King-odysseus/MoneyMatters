// Shared page components for the new glass UI, ported from the mockup
// (frontend/src/mockup/ui.jsx) to the live app. No Logo here: the app uses
// IconLogo from ./icons instead.
import { Card, CardBody } from "@heroui/react";

export function PageHead({ title, sub, children }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">{title}</h1>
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