// What the setup guide says. A step with `count` is done as soon as something has
// been added; the rest are done when ticked by hand.
import { ApiError, get } from "../api";
import { fetchAll } from "./features/shared";

const rows = (...paths) => async () => {
  const lists = await Promise.all(paths.map((path) => fetchAll(path)));
  return lists.reduce((total, list) => total + list.length, 0);
};

// Only the total is needed, so read one page instead of every entry ever made.
const entryCount = async () => {
  const page = await get("/api/transactions/");
  return page.count ?? page.length;
};

const mortgageCount = async () => {
  try {
    return (await get("/api/mortgage/")) ? 1 : 0;
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return 0;
    throw e;
  }
};

export const STAGES = [
  ["The basics", [
    {
      key: "household", title: "Household and currency", link: "/settings?tab=household",
      about: "The name of your household, the month your financial year starts and the currency you count in.",
      how: ["Set the financial year start before closing any year.", "Choose your main currency under the Money tab, and add exchange rates if you use others."],
    },
    {
      key: "people", title: "People", link: "/settings?tab=people",
      about: "Everyone who shares these figures.",
      how: ["Add or invite each person.", "Choose whether they can change things or only look.", "Under Settings, Profile, set how soon the app locks when left, and make a recovery code."],
    },
    {
      key: "categories", title: "Categories", link: "/settings?tab=categories",
      about: "The lists you sort spending and income into.",
      how: ["Keep the ones you use and add your own.", "Budgets and reports group by these."],
    },
    {
      key: "accounts", title: "Accounts", link: "/accounts", count: rows("/api/account-balances/"),
      about: "Your bank, savings and card accounts, and what is in them.",
      how: ["Add each account with the balance it has today.", "Mark the joint account if you share one.", "Use Set balance when the bank shows a different figure."],
    },
  ]],
  ["Money in and out", [
    {
      key: "income", title: "Regular income", link: "/income", count: rows("/api/recurring-income/"),
      about: "Wages, pensions and anything else that arrives on a pattern.",
      how: ["Add each one with its pay day.", "Mark it received when it arrives; only then does it count."],
    },
    {
      key: "bills", title: "Recurring bills", link: "/bills", count: rows("/api/recurring-expenses/"),
      about: "Rent, utilities, subscriptions and other payments that repeat.",
      how: ["Add the amount, how often and when it is next due.", "Tick Paid automatically for direct debits; mark the others paid yourself."],
    },
    {
      key: "import", title: "Import a bank statement", link: "/data",
      about: "Bring in a statement instead of typing every line.",
      how: ["Choose a PDF, CSV, OFX or QIF statement from your bank, or paste its lines.", "Check the matches: lines that pay a bill are ticked off, not counted twice.", "An import can be undone."],
    },
    {
      key: "entries", title: "Entries and shared costs", link: "/transactions", count: entryCount,
      about: "Day to day spending and money in.",
      how: ["Add an entry, with a receipt if you like. Open it to split it across categories.", "Record who paid from their own money, then see Who owes whom to settle up."],
    },
  ]],
  ["Planning", [
    {
      key: "budgets", title: "Budgets", link: "/budgets", count: rows("/api/budgets/"),
      about: "A monthly limit for each category you want to watch.",
      how: ["Set a limit per category.", "Home warns you when one is nearly used or over."],
    },
    {
      key: "pots", title: "Pots and goals", link: "/pots", count: rows("/api/pots/"),
      about: "Slices of your savings set aside for something.",
      how: ["Name each pot, with a goal amount and date if it has one.", "Say which account holds it, so the money is counted once."],
    },
    {
      key: "challenge", title: "Savings challenge", link: "/challenge", count: rows("/api/features/challenge/"),
      about: "Save a little more each week for 52 weeks.",
      how: ["Pick a person and a weekly step.", "Tick each week once the money is saved."],
    },
    {
      key: "payday", title: "Until payday and calendar", link: "/payday",
      about: "What is left to live on, and what falls due when.",
      how: ["Give a regular income a pay day so this can work it out.", "Open Calendar to see what is due, expected or missed."],
    },
    {
      key: "forecast", title: "Forecast", link: "/forecast",
      about: "Where your money is heading over the next few months.",
      how: ["Add regular income and bills first, as the forecast is built from them.", "Look for the warning that names a month where money runs short."],
    },
  ]],
  ["Wealth (optional)", [
    {
      key: "mortgage", title: "Mortgage", link: "/mortgage", count: mortgageCount,
      about: "Your home loan, its rates and when it will be paid off.",
      how: ["Enter the figures from your latest statement.", "Record payments and rate changes, and try What if to see the effect of paying extra."],
    },
    {
      key: "debts", title: "Debt payoff", link: "/debts",
      about: "How long cards and loans take to clear, and what paying extra saves.",
      how: ["Add each debt on Accounts as money you owe.", "Give its interest rate and monthly payment, then try an extra amount."],
    },
    {
      key: "investments", title: "Investments and T-Bills", link: "/investments",
      count: rows("/api/features/investment/", "/api/features/t-bill/"),
      about: "Plans, ideas, returns and treasury bills.",
      how: ["Note your plans and what savings have earned.", "Add each T-Bill with its maturity date on the T-Bills tab."],
    },
    {
      key: "projects", title: "Property and projects", link: "/projects", count: rows("/api/features/project/"),
      about: "Anything you pay for in stages, such as a build or a course.",
      how: ["Add the project and its stages.", "Record each stage payment as you make it."],
    },
    {
      key: "fees", title: "Fees", link: "/fees", count: rows("/api/features/fee/"),
      about: "School and other fees and the payments made towards them.",
      how: ["Add who the fee is for and the amount.", "Log each payment to see what is left."],
    },
    {
      key: "renewals", title: "Renewals", link: "/renewals", count: rows("/api/features/renewal/"),
      about: "Insurance, contracts and licences that need acting on before they run out.",
      how: ["Add each one with its date.", "Home reminds you beforehand; press Renewed to move it on."],
    },
  ]],
  ["Keeping it going", [
    {
      key: "checkup", title: "Monthly check-up", link: "/checkup",
      about: "One pass a month to keep the figures true.",
      how: ["Compare each balance with the bank.", "Deal with anything still unpaid or not received, then tick the month."],
    },
    {
      key: "summary", title: "Monthly summary", link: "/summary",
      about: "One month on a page, to go through together.",
      how: ["Pick the month.", "Print it, or save it as a PDF."],
    },
    {
      key: "ledger", title: "Year ledger and reports", link: "/ledger",
      about: "The year month by month, and how it compares with the last.",
      how: ["Press a month to see its entries.", "Open Reports to compare years, or download a spreadsheet."],
    },
    {
      key: "yearend", title: "Closing the year", link: "/yearend",
      about: "Lock a finished year so it cannot be changed by mistake.",
      how: ["Work through its short checklist, then close the year.", "An admin can reopen it."],
    },
    {
      key: "backup", title: "Backup", link: "/settings?tab=backup",
      about: "A safe copy of your records.",
      how: ["Download a backup now.", "Choose a second folder so copies are also kept elsewhere."],
    },
    {
      key: "assistant", title: "Assistant", link: "/assistant",
      about: "Ask about your money, or have it fill in changes for you to check.",
      how: ["Try asking what you spent on a category this month.", "An admin can connect an AI model on that page, such as Ollama on this computer.", "With a model connected, say what to add or change, check the form and press Save."],
    },
  ]],
];

export const STEPS = STAGES.flatMap(([stage, steps]) => steps.map((step) => ({ ...step, stage })));
