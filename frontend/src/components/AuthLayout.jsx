// Shared shell for the sign-in, sign-up, invite and forgot-password pages.
// Wide screens (900px and up): one rounded card holding two panels, a brand
// panel and the form. Narrow screens: just the form card, with the brand
// name above it. Every colour comes from the tokens.css variables, so both
// themes work without extra rules.
import { useState } from "react";
import { Input } from "@heroui/react";
import { IconBills, IconBudgets, IconData, IconLogo } from "./icons";

const POINTS = [
  { Icon: IconBills, text: "See your bills before payday" },
  { Icon: IconBudgets, text: "Share costs with your household" },
  { Icon: IconData, text: "Stays on your own computer" },
];

export default function AuthLayout({ title, subtitle, children, footer }) {
  return (
    <div className="min-h-screen flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-[960px] min-w-0">
        {/* Narrow screens: the brand name sits above the card. */}
        <div className="mb-4 flex items-center justify-center gap-2 lg:hidden">
          <IconLogo />
          <span className="text-lg font-bold tracking-tight text-primary">
            Money<span className="text-(--text)">Matters</span>
          </span>
        </div>

        <div className="flex flex-col overflow-hidden rounded-(--radius-lg) border border-(--border) bg-(--glass) shadow-(--shadow-md) backdrop-blur-[12px] lg:flex-row">
          {/* Brand panel: hidden below 900px, where the header above covers it. */}
          <div className="hidden w-[44%] shrink-0 flex-col justify-between bg-primary p-8 text-primary-foreground lg:flex">
            <div className="flex items-center gap-2">
              <IconLogo />
              <span className="text-lg font-bold tracking-tight">MoneyMatters</span>
            </div>
            <div>
              <h1 className="text-2xl font-bold leading-snug tracking-tight">
                Your household money, in one place
              </h1>
              <ul className="mt-6 flex flex-col gap-3">
                {POINTS.map(({ Icon, text }) => (
                  <li key={text} className="flex items-center gap-3 text-sm opacity-90">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/15">
                      <Icon className="h-4 w-4" />
                    </span>
                    {text}
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* Form panel. */}
          <div className="w-full min-w-0 p-6 sm:p-8 lg:w-[56%]">
            <h2 className="text-xl font-bold tracking-tight">{title}</h2>
            {subtitle && <p className="mt-1 text-sm text-(--muted)">{subtitle}</p>}
            <div className="mt-6">{children}</div>
            {footer}
          </div>
        </div>
      </div>
    </div>
  );
}

// Password field with a Show/Hide toggle, so the typed text can be checked.
export function PasswordInput({ id, value, onValueChange, autoComplete, label = "Password", ...rest }) {
  const [show, setShow] = useState(false);
  return (
    <Input
      id={id}
      label={label}
      type={show ? "text" : "password"}
      value={value}
      onValueChange={onValueChange}
      autoComplete={autoComplete}
      variant="bordered"
      required
      {...rest}
      endContent={
        <button
          type="button"
          aria-label={show ? "Hide password" : "Show password"}
          className="text-xs font-semibold text-(--muted) hover:text-(--text)"
          onClick={() => setShow((s) => !s)}
        >
          {show ? "Hide" : "Show"}
        </button>
      }
    />
  );
}