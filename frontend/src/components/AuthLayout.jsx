// Shared shell for the sign-in, sign-up, invite and forgot-password pages.
// Calm, clear, household: one white card (fixed size, so the layout never
// jumps between the four pages) on a quiet grey page, with a brand panel
// inset inside it on wide screens (its own rounded corners, deep blue with a
// subtle gradient, a mock "Until payday" card filling the empty space).
// Narrow screens: just the brand mark above the form, 16px side padding.
//
// Colour rule for this set: the accent is the HeroUI primary (blue under the
// mm-v2 preview scope), used through the bg-primary / text-primary utilities.
// Never the --primary token, which is bronze. Shadows carry the depth; the
// card has no border.
import { useState } from "react";
import { Input } from "@heroui/react";
import { IconBills, IconBudgets, IconData, IconEye, IconEyeOff, IconLogo } from "./icons";

const POINTS = [
  { Icon: IconBills, text: "See your bills before payday" },
  { Icon: IconBudgets, text: "Share costs with your household" },
  { Icon: IconData, text: "Stays on your own computer" },
];

// Generic sample figures for the decorative summary card. Never real data.
const SAMPLE = {
  amount: "£1,240",
  bills: [
    { name: "Rent", amount: "-£900" },
    { name: "Groceries", amount: "-£85" },
  ],
};

export default function AuthLayout({ title, subtitle, children, footer }) {
  return (
    // min-h-screen + own background: covers the page gradient behind these
    // pages only, with a quiet neutral grey (near-black neutral at night).
    <div className="flex min-h-screen items-center justify-center bg-[#eef0f4] p-4 dark:bg-[#0b0d12]">
      <div className="w-full max-w-[920px] min-w-0">
        {/* Narrow screens: the brand mark sits above the card. */}
        <div className="mb-4 flex items-center justify-center gap-2 lg:hidden">
          <IconLogo />
          <span className="text-lg font-bold tracking-tight text-primary">
            Money<span className="text-(--text)">Matters</span>
          </span>
        </div>

        {/* One card for the whole set: same size on every page. Layered soft
            shadow instead of a hairline border; 24px radius. */}
        <div className="flex flex-col rounded-3xl bg-white shadow-[0_2px_6px_rgba(16,24,40,0.05),0_24px_48px_-12px_rgba(16,24,40,0.16)] dark:bg-[#151823] dark:shadow-[0_2px_6px_rgba(0,0,0,0.4),0_28px_56px_-16px_rgba(0,0,0,0.55)] lg:min-h-[640px] lg:flex-row lg:gap-5 lg:p-5">
          {/* Brand panel: inset inside the card with its own corners on wide
              screens; hidden below 1024px, where the mark above covers it. */}
          <div className="hidden w-[42%] shrink-0 flex-col overflow-hidden rounded-2xl bg-[linear-gradient(165deg,#3b82f6,#2158d0_55%,#1a3fae)] p-8 text-white lg:flex dark:bg-[linear-gradient(165deg,#1e3a8a,#152a66_60%,#101d4a)]">
            <div className="flex items-center gap-2">
              <IconLogo />
              <span className="text-lg font-bold tracking-tight">MoneyMatters</span>
            </div>
            <div className="mt-10">
              <h1 className="max-w-[16em] text-[30px] font-bold leading-tight tracking-tight">
                Your household money, in one place
              </h1>
              <ul className="mt-8 flex flex-col gap-4">
                {POINTS.map(({ Icon, text }) => (
                  <li key={text} className="flex items-center gap-3 text-sm text-white/90">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/15">
                      <Icon className="h-4 w-4" />
                    </span>
                    {text}
                  </li>
                ))}
              </ul>
            </div>
            {/* Decorative mock summary: fills the empty space so short and
                tall forms keep the same rhythm. Sample values, aria-hidden. */}
            <div aria-hidden="true" className="mt-auto pt-6">
            <div className="rounded-2xl bg-white/12 p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]">
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-white/70">
                Until payday
              </p>
              <p className="mt-1 text-2xl font-bold tracking-tight">{SAMPLE.amount}</p>
              <div className="mt-3 flex flex-col gap-1.5">
                {SAMPLE.bills.map((bill) => (
                  <div key={bill.name} className="flex items-center justify-between rounded-xl bg-white/10 px-3 py-2 text-xs">
                    <span className="font-medium text-white/85">{bill.name}</span>
                    <span className="font-semibold tabular-nums text-white/70">{bill.amount}</span>
                  </div>
                ))}
              </div>
            </div>
            </div>
          </div>

          {/* Form panel: vertically centred, content capped near 360px. */}
          <div className="flex w-full min-w-0 flex-1 items-center justify-center px-4 py-8 sm:px-8 lg:px-6">
            <div className="w-full max-w-[360px]">
              <h2 className="text-[27px] font-bold leading-tight tracking-tight">{title}</h2>
              {subtitle && <p className="mt-1.5 text-sm text-(--muted)">{subtitle}</p>}
              <div className="mt-6">{children}</div>
              {footer}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// Password field with a Show/Hide toggle, so the typed text can be checked.
// Faded variant: soft grey fill, label always readable, blue focus ring.
// The toggle is a fixed square flex box, so the icon sits dead centre in the
// field no matter how the wrapper lays out its end slot.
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
      variant="faded"
      required
      {...rest}
      endContent={
        <button
          type="button"
          aria-label={show ? "Hide password" : "Show password"}
          className="flex h-9 w-9 items-center justify-center rounded-full text-(--muted) transition-colors hover:text-(--text)"
          onClick={() => setShow((s) => !s)}
        >
          {show ? <IconEyeOff className="h-[18px] w-[18px]" /> : <IconEye className="h-[18px] w-[18px]" />}
        </button>
      }
    />
  );
}