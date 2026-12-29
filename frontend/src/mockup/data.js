// Sample data and the mortgage maths for the HeroUI mockup (mockup.html).
// Nothing here talks to the API: every figure is made up, except the loan
// shape, which mirrors the household workbook's "Mortgage Tracker" sheet.

export const TODAY = new Date(2026, 11, 25);

export const gbp = (n, digits = 0) =>
  new Intl.NumberFormat("en-GB", {
    style: "currency", currency: "GBP",
    minimumFractionDigits: digits, maximumFractionDigits: digits,
  }).format(n);

export const monthLabel = (d) =>
  d.toLocaleDateString("en-GB", { month: "short", year: "numeric" });

export const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");

const isoOf = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
const addMonths = (d, n) => new Date(d.getFullYear(), d.getMonth() + n, 1);
const round2 = (n) => Math.round(n * 100) / 100;

// Latest entry whose effective date is on or before `iso` (ISO strings sort).
function inForce(list, iso, fallback) {
  let found = fallback;
  [...list].sort((a, b) => a.date.localeCompare(b.date)).forEach((item) => {
    if (item.date <= iso) found = item;
  });
  return found;
}

function annuity(principal, annualPercent, months) {
  const r = annualPercent / 1200;
  if (months <= 0) return principal;
  if (r === 0) return round2(principal / months);
  const f = Math.pow(1 + r, months);
  return round2((principal * r * f) / (f - 1));
}

/* Walks the loan month by month.
   - rates: every rate change (the workbook allows many, not just one)
   - debits: every direct-debit change (what the bank actually takes)
   - actual: { monthNumber: amountPaid } the payments log
   - extra: what-if overpayment added to every month that is still to come
   A rate change with no debit change that month recalculates the payment for
   the remaining term, so the schedule never stalls after a fixed period. A
   past month with no recorded payment counts as unpaid and its interest rolls
   into the balance, which is what makes "balance today" honest. */
export function buildMortgage({ loan, start, termMonths, rates, debits, actual, extra = 0 }) {
  let balance = loan;
  let scheduled = 0;
  let lastRate = null;
  const rows = [];
  let interestToDate = 0;
  let paidToDate = 0;
  let behindBy = 0;
  let balanceToday = loan;

  for (let i = 1; i <= termMonths && balance > 0.005; i++) {
    const due = addMonths(start, i - 1);
    const iso = isoOf(due);
    const rate = inForce(rates, iso, rates[0]).rate;
    const debit = debits.find((d) => d.date === iso);
    if (debit) scheduled = debit.amount;
    else if (rate !== lastRate) scheduled = annuity(balance, rate, termMonths - i + 1);
    lastRate = rate;

    const isPast = due <= TODAY;
    const recorded = actual[i];
    let status = "upcoming";
    if (recorded != null) {
      status = recorded > scheduled + 0.005 ? "extra" : recorded < scheduled - 0.005 ? "short" : "paid";
    } else if (isPast) {
      status = "missed";
    }
    const wanted = recorded != null ? recorded : isPast ? 0 : scheduled + extra;
    const interest = round2((balance * rate) / 1200);
    const payment = Math.min(wanted, round2(balance + interest));
    const principal = round2(payment - interest);
    balance = round2(balance - principal);

    if (isPast) {
      interestToDate += interest;
      paidToDate += payment;
      balanceToday = balance;
      if (status === "missed" || status === "short") behindBy += scheduled - payment;
    }
    rows.push({ number: i, due, iso, rate, scheduled, payment, interest, principal, balance, status, recorded });
  }

  const last = rows[rows.length - 1];
  return {
    rows,
    scheduledNow: inForce(debits, isoOf(TODAY), debits[0]).amount,
    balanceToday: round2(balanceToday),
    interestToDate: round2(interestToDate),
    paidToDate: round2(paidToDate),
    behindBy: round2(behindBy),
    payoff: last ? last.due : start,
    totalInterest: round2(rows.reduce((s, r) => s + r.interest, 0)),
  };
}

/* ---------- mortgage starting point (matches the workbook) ---------- */
export const MORTGAGE_START = {
  loan: 139800, // 200,000 price less the 60,200 deposit
  deposit: 60200,
  homeValue: 200000,
  start: new Date(2025, 7, 1),
  termMonths: 204,
  rates: [
    { id: "r1", date: "2025-08-01", rate: 4.1 },
    { id: "r2", date: "2030-08-01", rate: 6.0 },
  ],
  debits: [
    { id: "d1", date: "2025-08-01", amount: 1187.03 },
    { id: "d2", date: "2025-09-01", amount: 951.74 },
  ],
};

// The payments log starts filled in for the past months, with one overpayment
// (month 15, October 2026) and the current month (17, December) not yet recorded.
export function seedPayments() {
  const actual = {};
  for (let i = 1; i <= 16; i++) actual[i] = i === 1 ? 1187.03 : 951.74;
  actual[15] = 1200;
  return actual;
}

export function seedMortgageSummary() {
  return buildMortgage({ ...MORTGAGE_START, actual: seedPayments() });
}

/* ---------- other screens ---------- */
export const BILLS = [
  { name: "Energy", owner: "Sam", due: "26 Dec", amounts: [125,125,125,125,125,125,125,125,125,140,140,140], paid: false },
  { name: "Phone", owner: "Alex", due: "28 Dec", amounts: Array(12).fill(28), paid: false },
  { name: "Car insurance", owner: "Joint", due: "29 Dec", amounts: Array(12).fill(42), paid: false },
  { name: "Childcare", owner: "Joint", due: "30 Dec", amounts: Array(12).fill(320), paid: false, off: [7] },
  { name: "Rent or mortgage", owner: "Joint", due: "1 Dec", amounts: Array(12).fill(1200), paid: true },
  { name: "Council tax", owner: "Joint", due: "3 Dec", amounts: Array(12).fill(165), paid: true },
  { name: "Internet", owner: "Sam", due: "12 Dec", amounts: Array(12).fill(35), paid: true },
  { name: "Streaming", owner: "Alex", due: "20 Dec", amounts: Array(12).fill(18), paid: true },
];

export const TRANSACTIONS = [
  { id: 1, name: "Greenway Stores", category: "Food", who: "Alex", date: "22 Dec", amount: -58, type: "Expense" },
  { id: 2, name: "Shoe refund", category: "Home", who: "Alex", date: "22 Dec", amount: 64, type: "Refund" },
  { id: 3, name: "Streaming", category: "Bills", who: "Alex", date: "20 Dec", amount: -18, type: "Expense" },
  { id: 4, name: "Holiday pot", category: "Savings", who: "Joint", date: "19 Dec", amount: -200, type: "Pot transfer" },
  { id: 5, name: "City Parking", category: "Transport", who: "Sam", date: "18 Dec", amount: -7, type: "Expense" },
  { id: 6, name: "Savings interest", category: "Savings", who: "Joint", date: "16 Dec", amount: 21.4, type: "Interest" },
  { id: 7, name: "Salary", category: "Income", who: "Alex", date: "15 Dec", amount: 1600, type: "Income" },
  { id: 8, name: "Salary", category: "Income", who: "Sam", date: "1 Dec", amount: 2200, type: "Income" },
];

export const CATEGORIES = ["Food", "Transport", "Fun", "Home", "Health", "Bills", "Children", "Savings", "Other"];
export const ENTRY_TYPES = ["Expense", "Refund", "Expense from pot", "Refund to pot", "Pot transfer", "Interest"];

// Money coming in. Like a bill, a source keeps its own amount for each month so a
// pay rise applies from a chosen month onwards. December adds up to the 3,800 on Home.
export const INCOME_KINDS = ["Salary", "Benefit", "Side income", "Rent received", "Pension", "Other"];
export const INCOME_SOURCES = [
  { name: "Salary", kind: "Salary", owner: "Sam", day: "1", amounts: [2100,2100,2100,2100,2100,2100,2200,2200,2200,2200,2200,2200], received: true },
  { name: "Salary", kind: "Salary", owner: "Alex", day: "15", amounts: [1500,1500,1500,1500,1500,1500,1500,1600,1600,1600,1600,1600], received: true },
];
// One-off money in this month (a gift, a refund of tax). Starts empty so December
// still adds up to the 3,800 shown on Home.
export const INCOME_ONE_OFF = [];

// December so far; adds up to the 2,030 pounds shown as "spent" on Home.
export const CATEGORY_SPEND = [
  { name: "Bills", value: 512 }, { name: "Food", value: 386 }, { name: "Children", value: 320 },
  { name: "Home", value: 210 }, { name: "Fun", value: 130 }, { name: "Transport", value: 96 },
  { name: "Other", value: 376 },
];

export const BUDGETS = [
  { name: "Food", spent: 386, limit: 450 },
  { name: "Transport", spent: 96, limit: 150 },
  { name: "Fun", spent: 130, limit: 100 },
  { name: "Health", spent: 0, limit: 60 },
];

export const POTS = [
  { name: "Emergency", saved: 4000, goal: 6000, by: "Dec 2027", color: "primary" },
  { name: "Holiday", saved: 1300, goal: 2000, by: "Jun 2027", color: "success" },
  { name: "Car", saved: 900, goal: 1500, by: "Sep 2027", color: "warning" },
  { name: "Child savings", saved: 1215, goal: 3000, by: "Dec 2028", color: "secondary" },
  { name: "Career development", saved: 220, goal: 600, by: "Jun 2027", color: "danger" },
];

export const LEDGER = [3010, 2890, 3120, 2950, 3060, 2980, 3400, 3550, 2900, 2940, 3100, 2030]
  .map((out, i) => ({ month: MONTHS[i], income: 3800, out }));

export const ACCOUNTS = {
  own: [
    { name: "Current account", note: "Bank", amount: 2450 },
    { name: "Savings account", note: "Holds your pots", amount: 6200 },
    { name: "Cash", note: "At home", amount: 120 },
    { name: "Home", note: "Your estimate", amount: 245000 },
  ],
  owe: [{ name: "Credit card", note: "Due 14 Jan", amount: 640 }],
};

export const TBILLS = [
  { bought: "14 Oct", matures: "14 Jan", country: "Nigeria", tenor: 91, rate: 15, face: 4000000, status: "Active" },
  { bought: "02 Sep", matures: "02 Dec", country: "Nigeria", tenor: 91, rate: 14.5, face: 2600000, status: "Matured" },
  { bought: "20 Jul", matures: "20 Oct", country: "Kenya", tenor: 91, rate: 9.8, face: 500000, status: "Matured" },
];

// Any project paid in stages: a property purchase, a build, a big purchase, a course.
export const PROJECT_KINDS = ["Property", "Home improvement", "Vehicle", "Education", "Business", "Other"];
export const PROJECTS = [
  { name: "Ten50, Cascara", kind: "Property", total: 7800000, currency: "KES", plan: [
    ["1st instalment", "9 Feb", 100000, true], ["2nd instalment", "20 Feb", 1460000, true],
    ["3rd instalment", "30 May", 1170000, true], ["4th instalment", "15 Jan", 1500000, false] ] },
  { name: "Plumera", kind: "Property", total: 10300000, currency: "KES", plan: [
    ["1st instalment", "9 Feb", 100000, true], ["2nd instalment", "18 Feb", 2060000, true],
    ["3rd instalment", "18 May", 2714000, true], ["4th instalment", "1 Feb", 2000000, false] ] },
  { name: "Kitchen extension", kind: "Home improvement", total: 18000, currency: "GBP", plan: [
    ["Deposit", "3 Mar", 3600, true], ["Groundwork", "28 Apr", 5400, true],
    ["Fit out", "30 Jan", 5400, false], ["Final payment", "28 Feb", 3600, false] ] },
];

export const FEES = [
  { child: "Natalie", currency: "NGN", total: 4750000, paid: 3000000, payments: [
    { date: "12 Sep", amount: 1500000, note: "Term 1" }, { date: "14 Oct", amount: 1000000, note: "Term 2, part 1" }, { date: "18 Nov", amount: 500000, note: "Term 2, part 2" },
  ] },
  { child: "Alexis", currency: "KES", total: 180000, paid: 180000, payments: [
    { date: "05 Sep", amount: 90000, note: "Term 1" }, { date: "02 Dec", amount: 90000, note: "Term 2" },
  ] },
  { child: "Zahra", currency: "KES", total: 180000, paid: 90000, payments: [
    { date: "05 Sep", amount: 90000, note: "Term 1" },
  ] },
];

export const NAV = [
  ["Overview", [["home", "Home"], ["transactions", "Transactions"], ["income", "Money in"], ["expenses", "Expenses"], ["bills", "Recurring bills"], ["assistant", "Assistant"]]],
  ["Plan", [["budgets", "Budgets"], ["pots", "Pots and goals"], ["challenge", "Savings challenge"], ["ledger", "Year ledger"], ["yearend", "Year close-out"]]],
  ["Wealth", [["accounts", "Accounts"], ["mortgage", "Mortgage"], ["tbills", "T-Bills"], ["invest", "Investments"], ["projects", "Property and projects"], ["fees", "Fees"]]],
  ["System", [["settings", "Settings"], ["onboarding", "Set up wizard"]]],
  ["Account", [["signin", "Sign in"]]],
];
