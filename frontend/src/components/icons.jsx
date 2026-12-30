import { useId } from "react";
// Icon set copied from the mockups so the live sidebar is identical.
const base = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
};

export const IconDashboard = ({ className = "icon" }) => (
  <svg className={className} viewBox="0 0 24 24" {...base}>
    <path d="M3 11l9-8 9 8" />
    <path d="M5 10v10h14V10" />
  </svg>
);

export const IconLedger = ({ className = "icon" }) => (
  <svg className={className} viewBox="0 0 24 24" {...base}>
    <rect x="4" y="3" width="16" height="18" rx="2" />
    <line x1="4" y1="9" x2="20" y2="9" />
    <line x1="10" y1="9" x2="10" y2="21" />
  </svg>
);

export const IconExpenses = ({ className = "icon" }) => (
  <svg className={className} viewBox="0 0 24 24" {...base}>
    <rect x="3" y="6" width="18" height="13" rx="2" />
    <path d="M3 10h18" />
    <path d="M7 15h3" />
  </svg>
);

export const IconTransactions = ({ className = "icon" }) => (
  <svg className={className} viewBox="0 0 24 24" {...base}>
    <path d="M7 4v14" />
    <path d="M3 14l4 4 4-4" />
    <path d="M17 20V6" />
    <path d="M13 10l4-4 4 4" />
  </svg>
);

export const IconMortgage = ({ className = "icon" }) => (
  <svg className={className} viewBox="0 0 24 24" {...base}>
    <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
    <polyline points="9 22 9 12 15 12 15 22" />
  </svg>
);

export const IconSettings = ({ className = "icon" }) => (
  <svg className={className} viewBox="0 0 24 24" {...base}>
    <line x1="4" y1="21" x2="4" y2="14" />
    <line x1="4" y1="10" x2="4" y2="3" />
    <line x1="12" y1="21" x2="12" y2="12" />
    <line x1="12" y1="8" x2="12" y2="3" />
    <line x1="20" y1="21" x2="20" y2="16" />
    <line x1="20" y1="12" x2="20" y2="8" />
    <circle cx="4" cy="11" r="2" />
    <circle cx="12" cy="10" r="2" />
    <circle cx="20" cy="14" r="2" />
  </svg>
);

// Money in: an arrow entering a tray, so it reads as "money arriving" and
// stays distinct from the two-way swap arrows Transactions uses.
export const IconIncome = ({ className = "icon" }) => (
  <svg className={className} viewBox="0 0 24 24" {...base}>
    <path d="M12 20V6" />
    <path d="M6 12l6-6 6 6" />
    <path d="M5 20h14" />
  </svg>
);

// Budgets: pie chart, the same shape language as the dashboard donut.
export const IconBudgets = ({ className = "icon" }) => (
  <svg className={className} viewBox="0 0 24 24" {...base}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 3v9l6 4" />
  </svg>
);

// Pots and goals: a target, matching the mockup's goal framing.
export const IconPots = ({ className = "icon" }) => (
  <svg className={className} viewBox="0 0 24 24" {...base}>
    <path d="M5 9h14l-1 11H6z" />
    <path d="M8 9V6a4 4 0 0 1 8 0v3" />
  </svg>
);

export const IconBills = ({ className = "icon" }) => (
  <svg className={className} viewBox="0 0 24 24" {...base}>
    <path d="M21 12a9 9 0 1 1-3-6.7" />
    <path d="M21 4v5h-5" />
  </svg>
);

export const IconAccounts = ({ className = "icon" }) => (
  <svg className={className} viewBox="0 0 24 24" {...base}>
    <path d="M3 10l9-6 9 6" />
    <path d="M5 10v8M10 10v8M14 10v8M19 10v8" />
    <path d="M3 20h18" />
  </svg>
);

export const IconTBills = ({ className = "icon" }) => (
  <svg className={className} viewBox="0 0 24 24" {...base}>
    <path d="M4 19V5" />
    <path d="M4 19h16" />
    <path d="M8 15l4-4 3 3 5-6" />
  </svg>
);

export const IconInvestments = ({ className = "icon" }) => (
  <svg className={className} viewBox="0 0 24 24" {...base}>
    <path d="M12 3l2.5 5.5L20 9l-4 4 1 6-5-3-5 3 1-6-4-4 5.5-.5z" />
  </svg>
);

export const IconProjects = ({ className = "icon" }) => (
  <svg className={className} viewBox="0 0 24 24" {...base}>
    <rect x="4" y="3" width="10" height="18" />
    <path d="M14 9h6v12h-6" />
    <path d="M8 7h2M8 11h2M8 15h2" />
  </svg>
);

export const IconChallenge = ({ className = "icon" }) => (
  <svg className={className} viewBox="0 0 24 24" {...base}>
    <path d="M8 21h8M12 17v4" />
    <path d="M7 4h10v5a5 5 0 0 1-10 0z" />
    <path d="M7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3" />
  </svg>
);

export const IconYearEnd = ({ className = "icon" }) => (
  <svg className={className} viewBox="0 0 24 24" {...base}>
    <rect x="3" y="5" width="18" height="16" rx="2" />
    <path d="M3 10h18M8 3v4M16 3v4" />
    <path d="M9 15l2 2 4-4" />
  </svg>
);

export const IconFees = ({ className = "icon" }) => (
  <svg className={className} viewBox="0 0 24 24" {...base}>
    <path d="M12 3l9 4-9 4-9-4z" />
    <path d="M6 10v5c0 1.5 3 3 6 3s6-1.5 6-3v-5" />
  </svg>
);

export const IconAssistant = ({ className = "icon" }) => (
  <svg className={className} viewBox="0 0 24 24" {...base}>
    <path d="M21 12a8 8 0 0 1-11.5 7.2L4 20l1-4.5A8 8 0 1 1 21 12z" />
    <path d="M9 11h6M9 14h3" />
  </svg>
);

export const IconCalendar = ({ className = "icon" }) => (
  <svg className={className} viewBox="0 0 24 24" {...base}>
    <rect x="3" y="5" width="18" height="16" rx="2" />
    <path d="M3 10h18M8 3v4M16 3v4" />
    <path d="M7 14h2M11 14h2M15 14h2M7 17h2M11 17h2" />
  </svg>
);

export const IconReports = ({ className = "icon" }) => (
  <svg className={className} viewBox="0 0 24 24" {...base}>
    <path d="M4 20h16" />
    <path d="M7 20v-7M12 20V5M17 20v-11" />
  </svg>
);

// Net worth: a balance scale, what is owned against what is owed.
export const IconNetWorth = ({ className = "icon" }) => (
  <svg className={className} viewBox="0 0 24 24" {...base}>
    <path d="M12 4v16M8 20h8M5 7h14" />
    <path d="M5 7l-3 6a3 3 0 0 0 6 0zM19 7l-3 6a3 3 0 0 0 6 0z" />
  </svg>
);

export const IconHistory = ({ className = "icon" }) => (
  <svg className={className} viewBox="0 0 24 24" {...base}>
    <path d="M3 12a9 9 0 1 0 3-6.7" />
    <path d="M3 4v5h5M12 8v4l3 2" />
  </svg>
);

export const IconData = ({ className = "icon" }) => (
  <svg className={className} viewBox="0 0 24 24" {...base}>
    <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
    <path d="M14 3v5h5M12 12v6M9 15l3 3 3-3" />
  </svg>
);

export const IconSun = ({ className = "icon" }) => (
  <svg className={className} viewBox="0 0 24 24" {...base}>
    <circle cx="12" cy="12" r="5" />
    <line x1="12" y1="1" x2="12" y2="3" />
    <line x1="12" y1="21" x2="12" y2="23" />
    <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
    <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
    <line x1="1" y1="12" x2="3" y2="12" />
    <line x1="21" y1="12" x2="23" y2="12" />
    <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" />
    <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
  </svg>
);

export const IconMoon = ({ className = "icon" }) => (
  <svg className={className} viewBox="0 0 24 24" {...base}>
    <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
  </svg>
);

export const IconChevronLeft = ({ className = "icon" }) => (
  <svg className={className} viewBox="0 0 24 24" {...base}>
    <polyline points="15 18 9 12 15 6" />
  </svg>
);

export const IconChevronRight = ({ className = "icon" }) => (
  <svg className={className} viewBox="0 0 24 24" {...base}>
    <polyline points="9 18 15 12 9 6" />
  </svg>
);

/* Brand mark, not a nav icon. Unlike the rest of this set it is flat (solid
   fills, no outline stroke) so it reads as a logo beside the wordmark, and it
   carries its own class instead of .icon: .icon is sized by the sidebar to
   18px, which is far too small for the brand. The gold-bronze gradient and the
   dark brown dollar sign are fixed colours (not theme variables) so the bag
   looks the same in light and dark themes. */
export const IconLogo = () => {
  // The gradient needs its own id per copy: a shared id resolves to the first
  // one, and when that copy is hidden every other bag loses its fill.
  const gradient = useId().replace(/:/g, "");
  return (
    <svg className="brand-mark" viewBox="0 0 32 32" aria-hidden="true">
      <defs>
        <linearGradient id={gradient} x1="6" y1="3" x2="26" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#f6dc86" />
          <stop offset="0.5" stopColor="#d9a73c" />
          <stop offset="1" stopColor="#a5651d" />
        </linearGradient>
      </defs>
      <path fill={`url(#${gradient})`} d="M10.6 2.6c1.7 1.3 3.4 1.9 5.4 1.9s3.7-.6 5.4-1.9l-1.7 5.5h-7.4z" />
      <path fill={`url(#${gradient})`} d="M12 9h8c5.6 3.4 8.4 9.2 8.4 14.1 0 3.6-2.7 5.9-6.6 5.9H10.2c-3.9 0-6.6-2.3-6.6-5.9C3.6 18.2 6.4 12.4 12 9z" />
      {/* Fixed dark brown so the dollar sign reads on the gold in both themes. */}
      <path fill="none" stroke="#4a2f0b" strokeWidth="1.7" strokeLinecap="round" d="M16 13.6v12.6M19.2 17.3c0-1.5-1.4-2.4-3.2-2.4s-3.2.9-3.2 2.3c0 1.5 1.4 2 3.2 2.5s3.2 1 3.2 2.6-1.4 2.4-3.2 2.4-3.2-.9-3.2-2.4" />
    </svg>
  );
};

export const IconSignOut = ({ className = "icon" }) => (
  <svg className={className} viewBox="0 0 24 24" {...base}>
    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
    <polyline points="16 17 21 12 16 7" />
    <line x1="21" y1="12" x2="9" y2="12" />
  </svg>
);

// Password visibility toggles: standard eye / eye-off outlines, same stroke
// language as the rest of the set so they sit naturally in field end slots.
export const IconEye = ({ className = "icon" }) => (
  <svg className={className} viewBox="0 0 24 24" {...base}>
    <path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);

export const IconEyeOff = ({ className = "icon" }) => (
  <svg className={className} viewBox="0 0 24 24" {...base}>
    <path d="M17.94 17.94A10.5 10.5 0 0 1 12 19c-7 0-11-7-11-7a20.3 20.3 0 0 1 5.06-5.94" />
    <path d="M9.9 4.24A9.9 9.9 0 0 1 12 4c7 0 11 8 11 8a20.4 20.4 0 0 1-3.22 4.19" />
    <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
    <path d="M1 1l22 22" />
  </svg>
);
