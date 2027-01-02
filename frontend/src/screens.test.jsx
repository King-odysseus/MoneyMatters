// What the screens do when pressed. The server is replaced by a fake that
// answers reads from a table and records every write.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { RemindersCard } from "./pages/features/reminders";
import { Accounts } from "./pages/features/Accounts";
import { QuickAddModal } from "./pages/Transactions";
import Setup from "./pages/Setup";
import CheckUp from "./pages/CheckUp";
import Settings, { HouseholdAdminPanels } from "./pages/Settings";
import SignUp from "./pages/SignUp";
import { ProposedChange, saveAutomatically } from "./pages/features/ProposedChange";
import { Assistant } from "./pages/features/Assistant";
import { ConfirmHost } from "./components/confirm";
import { ChatHistory } from "./pages/features/ChatHistory";
import FloatingAssistant from "./components/FloatingAssistant";
import ForgotPassword from "./pages/ForgotPassword";
import SectionTabs from "./components/SectionTabs";
import BackLinks, { rememberReturn } from "./components/BackLinks";
import { ApiError } from "./api";

// The test browser has no ResizeObserver, which HeroUI's tab bar needs.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const server = vi.hoisted(() => ({ reads: {}, replies: {}, writes: [], refuse: [] }));

vi.mock("./api", async (original) => {
  const write = (method) => async (path, body) => {
    server.writes.push({ method, path, body });
    // A queued refusal makes the next write fail the way the server would.
    const refusal = server.refuse.shift();
    if (refusal) throw refusal;
    return server.replies[path] ?? {};
  };
  const read = async (path) => {
    if (!(path in server.reads)) throw new Error(`No fake answer for ${path}`);
    return server.reads[path];
  };
  return {
    ...(await original()),
    get: read,
    post: write("POST"),
    patch: write("PATCH"),
    del: write("DELETE"),
    api: async (path, { method = "GET", body } = {}) => (method === "GET" ? read(path) : write(method)(path, body)),
  };
});

vi.mock("./auth", () => ({
  useAuth: () => ({
    me: { profile: { permission_role: "ADMIN" }, household: { fiscal_year_start_month: 1, base_currency: "GBP" } },
  }),
}));

const show = (ui) => render(<MemoryRouter>{ui}</MemoryRouter>);
const press = async (name) => fireEvent.click(await screen.findByRole("button", { name }));
const type = (label, value) => fireEvent.change(screen.getByRole("textbox", { name: label }), { target: { value } });
const lastWrite = async () => {
  await waitFor(() => expect(server.writes.length).toBeGreaterThan(0));
  return server.writes.at(-1);
};

const BANK = { id: 7, payload: { name: "Bank", side: "own", amount: 100, adjust: 5 } };

beforeEach(() => {
  server.writes = [];
  server.refuse = [];
  server.replies = {};
  server.reads = {
    "/api/account-balances/": [{ id: 7, name: "Bank", side: "own", balance: "80.00" }],
    "/api/features/account/": [BANK],
    "/api/features/checklist/": [{ id: 3, payload: { year: 2027, done: ["Review unpaid bills"] } }],
    "/api/transfers/": [],
    "/api/pots/": [],
    "/api/mortgage/": null,
    "/api/currencies/": { base_currency: "GBP", currencies: [] },
    "/api/categories/": { expense: ["Food"], income: ["Salary"] },
    "/api/recurring-expenses/": [{ id: 1 }, { id: 2 }],
    "/api/recurring-income/": [],
    "/api/budgets/": [],
  };
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.useRealTimers();
});

// Render an auth page as if the visitor were mid-navigation: signed out
// (so no gate bounces them) and inside a router that starts on the page.
const showAuth = (ui, at) => render(
  <MemoryRouter initialEntries={[at]}>
    <div data-testid="auth">{ui}</div>
  </MemoryRouter>,
);

const reminder = (extra) => ({
  type: "bill", title: "Rent", date: "2026-05-01", month: "2026-05", status: "overdue",
  amount: "500.00", currency: "GBP", link: "/bills", item_id: 4, ...extra,
});

describe("Reminders on Home", () => {
  it("counts what is overdue and due, and lists overdue first", () => {
    show(<RemindersCard onDone={() => {}} reminders={[
      reminder({ title: "Water", status: "due", date: "2026-04-01" }),
      reminder({ title: "Rent" }),
      reminder({ title: "Salary", type: "income", date: "2026-05-02" }),
    ]} />);
    expect(screen.getByText("1 overdue")).toBeTruthy();
    expect(screen.getByText("1 due this week")).toBeTruthy();
    expect(screen.getByText("1 not arrived")).toBeTruthy();
    const titles = screen.getAllByRole("link").map((link) => link.querySelector("p").textContent);
    expect(titles).toEqual(["Rent", "Salary", "Water"]);
  });

  it("marks a bill paid for the month it was due", async () => {
    const onDone = vi.fn();
    show(<RemindersCard onDone={onDone} reminders={[reminder()]} />);
    await press("Mark paid");
    expect(await lastWrite()).toEqual(
      { method: "POST", path: "/api/recurring-expenses/4/paid/", body: { year: 2026, month: 5 } });
    await waitFor(() => expect(onDone).toHaveBeenCalled());
  });
});

describe("Adding an entry", () => {
  it("sends the amount typed", async () => {
    const onSaved = vi.fn();
    show(<QuickAddModal isOpen onClose={() => {}} onSaved={onSaved} />);
    type(/amount/i, "12.50");
    await press("Add");
    const sent = await lastWrite();
    expect(sent.path).toBe("/api/transactions/");
    expect(sent.body).toMatchObject({ kind: "EXPENSE", category: "Food", amount: 12.5 });
  });
});

describe("Set balance", () => {
  it("stores the difference and leaves the starting figure alone", async () => {
    show(<Accounts />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Set balance" }).disabled).toBe(false));
    await press("Set balance");
    type(/what is in it today/i, "-25");
    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Set balance" }));
    const sent = await lastWrite();
    expect(sent.path).toBe("/api/features/account/7/");
    // Shown 80, bank says -25: the old correction of 5 drops by 105.
    expect(sent.body.payload).toMatchObject({ amount: 100, adjust: -100 });
  });
});

describe("Setup guide", () => {
  const guide = (step) => {
    Object.assign(server.reads, {
      "/api/transactions/": { count: 0, results: [] }, "/api/pots/": [], "/api/mortgage/": null,
      "/api/features/challenge/": [], "/api/features/investment/": [], "/api/features/t-bill/": [],
      "/api/features/project/": [], "/api/features/fee/": [], "/api/features/renewal/": [],
    });
    render(<MemoryRouter initialEntries={[`/setup?step=${step}`]}><Setup /></MemoryRouter>);
  };
  const box = async (name) => {
    const found = await screen.findByRole("checkbox", { name });
    await waitFor(() => expect(found.disabled).toBe(false));
    return found;
  };

  it("counts what exists and keeps other ticks when one is added", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 29));
    guide("bills");
    expect(await screen.findByText("2 added")).toBeTruthy();
    expect(screen.getByText("2 of 25 done")).toBeTruthy();
    fireEvent.click(await box("I do not need this"));
    const sent = await lastWrite();
    expect(sent.body.payload).toEqual({ year: 2027, done: ["Review unpaid bills", "setup:bills"] });
  });

  it("still counts last year's tick, and can take it back", async () => {
    server.reads["/api/features/checklist/"] = [{ id: 2, payload: { year: 2025, done: ["setup:backup", "x"] } }];
    guide("backup");
    const done = await box("Done");
    expect(done.checked).toBe(true);
    fireEvent.click(done);
    const sent = await lastWrite();
    expect(sent).toEqual({ method: "PATCH", path: "/api/features/checklist/2/",
      body: { payload: { year: 2025, done: ["x"] } } });
  });
});

describe("Monthly check-up", () => {
  it("lists only what is not done and records the month as checked", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2027, 1, 20));
    server.reads["/api/calendar/"] = { events: [
      reminder({ title: "Gas", date: "2027-02-03", month: "2027-02" }),
      reminder({ title: "Phone", status: "paid", date: "2027-02-04" }),
    ] };
    show(<CheckUp />);
    expect(await screen.findByText("Gas")).toBeTruthy();
    expect(screen.queryByText("Phone")).toBeNull();
    const box = screen.getByRole("checkbox", { name: "I have checked February 2027" });
    await waitFor(() => expect(box.disabled).toBe(false));
    fireEvent.click(box);
    const sent = await lastWrite();
    expect(sent.body.payload.done).toEqual(["Review unpaid bills", "month:2027-02"]);
  });
});

describe("Resetting the household", () => {
  it("needs the name and a password, and can be tried again after a wrong password", async () => {
    server.refuse.push(new ApiError(400, { current_password: ["Your current password is not right."] }));
    show(<HouseholdAdminPanels householdName="Sample Home" />);
    await press("Reset household...");
    const dialog = await screen.findByRole("dialog");
    const remove = within(dialog).getByRole("button", { name: "Delete everything" });
    expect(remove.disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText(/household name/i), { target: { value: "sample home" } });
    const password = within(dialog).getByLabelText(/your password/i);
    fireEvent.change(password, { target: { value: "wrong" } });
    await waitFor(() => expect(remove.disabled).toBe(false));
    fireEvent.click(remove);
    expect((await within(dialog).findAllByText("Your current password is not right.")).length).toBeGreaterThan(0);
    fireEvent.change(password, { target: { value: "right" } });
    await waitFor(() => expect(remove.disabled).toBe(false));
    fireEvent.click(remove);
    await waitFor(() => expect(server.writes.length).toBe(2));
    expect(server.writes[1]).toEqual({ method: "POST", path: "/api/household/reset/",
      body: { confirm_name: "Sample Home", current_password: "right" } });
  });
});

describe("Settings", () => {
  const HOUSEHOLD = {
    household: { id: 1, name: "Sample Home", base_currency: "GBP", fiscal_year_start_month: 1 },
    members: [],
  };

  it("opens on the household tab without breaking", async () => {
    server.reads["/api/household/"] = HOUSEHOLD;
    show(<Settings />);
    expect(await screen.findByRole("button", { name: "Reset household..." })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Open quick setup" })).toBeTruthy();
  });

  it("asks for the password before putting back a saved copy", async () => {
    server.reads["/api/household/"] = HOUSEHOLD;
    server.reads["/api/sync/backups/"] = [
      { name: "before-reset-2026-12-30-101500.sqlite3", kind: "safety", size: 2048, created: "2026-12-30T10:15:00Z" },
    ];
    server.reads["/api/sync/backup-folder/"] = { folder: "", connected: false, latest: null };
    server.refuse.push(new ApiError(400, { current_password: ["Your current password is not right."] }));
    render(<MemoryRouter initialEntries={["/settings?tab=backup"]}><Settings /></MemoryRouter>);
    expect(await screen.findByText("Before reset")).toBeTruthy();
    const row = screen.getByText("before-reset-2026-12-30-101500.sqlite3").closest(".rounded-xl");
    fireEvent.click(within(row).getByRole("button", { name: "Restore" }));
    const dialog = await screen.findByRole("dialog");
    const confirm = within(dialog).getByRole("button", { name: "Put it back" });
    expect(confirm.disabled).toBe(true);
    const password = within(dialog).getByLabelText(/your password/i);
    fireEvent.change(password, { target: { value: "wrong" } });
    await waitFor(() => expect(confirm.disabled).toBe(false));
    fireEvent.click(confirm);
    expect((await within(dialog).findAllByText("Your current password is not right.")).length).toBeGreaterThan(0);
    fireEvent.change(password, { target: { value: "right" } });
    fireEvent.click(confirm);
    await waitFor(() => expect(server.writes.length).toBe(2));
    expect(server.writes[1]).toEqual({ method: "POST", path: "/api/sync/restore-saved/",
      body: { name: "before-reset-2026-12-30-101500.sqlite3", current_password: "right" } });
  });
});

describe("Forgot password (local reset)", () => {
  it("lists the accounts and posts the chosen email and new password", async () => {
    server.reads["/api/auth/local-reset/"] = {
      allowed: true,
      accounts: ["sam@example.com", "alex@example.com"],
    };
    showAuth(<ForgotPassword />, "/forgot-password");
    expect(await screen.findByText("sam@example.com")).toBeTruthy();
    expect(screen.getByText("alex@example.com")).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "alex@example.com" }));
    fireEvent.change(screen.getByLabelText(/^new password$/i), { target: { value: "brand new pass" } });
    fireEvent.change(screen.getByLabelText(/^confirm new password$/i), { target: { value: "brand new pass" } });
    await press("Set new password and sign in");
    const sent = await lastWrite();
    expect(sent).toEqual({
      method: "POST", path: "/api/auth/local-reset/",
      body: { email: "alex@example.com", new_password: "brand new pass" },
    });
  });
});

describe("Sign up", () => {
  it("shows the mismatch message and does not post", async () => {
    // Signup open, so the form (not the invite notice) is what renders.
    server.reads["/api/auth/status/"] = { signup_open: true };
    showAuth(<SignUp />, "/signup");
    fireEvent.change(await screen.findByLabelText(/full name/i), { target: { value: "Sam" } });
    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: "sam@example.com" } });
    fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: "long enough" } });
    fireEvent.change(screen.getByLabelText(/confirm password/i), { target: { value: "different" } });
    expect(await screen.findByText("The passwords do not match.")).toBeTruthy();
    await press("Create account");
    expect(server.writes.length).toBe(0);
  });
});

describe("Pages that share a menu link", () => {
  const at = (path, hidden) => render(
    <MemoryRouter initialEntries={[path]}><SectionTabs hidden={hidden} /></MemoryRouter>);
  const tabs = () => screen.queryAllByRole("tab").map((tab) => tab.textContent);

  it("shows the section's pages as tabs, leaving out hidden ones", () => {
    at("/bills", ["/shared"]);
    expect(tabs()).toEqual(["All entries", "Income", "One-off spending", "Recurring bills"]);
  });

  it("draws nothing for a page on its own", () => {
    at("/assistant", []);
    expect(tabs()).toEqual([]);
  });
});

describe("Ways back", () => {
  const at = (path) => render(<MemoryRouter initialEntries={[path]}><BackLinks /></MemoryRouter>);
  afterEach(() => sessionStorage.clear());

  it("offers the list you came from until you are back on it", () => {
    rememberReturn("/setup?step=bills", "setup guide");
    at("/bills");
    expect(screen.getByText("Back to setup guide").closest("a").getAttribute("href")).toBe("/setup?step=bills");
    cleanup();
    at("/setup");
    expect(screen.queryByText(/^Back to/)).toBeNull();
    expect(sessionStorage.getItem("mm-return")).toBeNull();
  });

  it("can be dismissed", async () => {
    rememberReturn("/yearend", "Year close-out");
    at("/pots");
    await press("Dismiss");
    expect(screen.queryByText(/^Back to/)).toBeNull();
  });
});

describe("A change the assistant suggests", () => {
  const field = (key, type, value, extra) => ({ key, label: key, type, value, required: false, ...extra });
  const form = (extra) => ({
    title: "Change the Rent bill", page: "/bills", page_name: "Recurring bills", method: "PATCH",
    path: "/api/recurring-expenses/4/", base: {}, note: "", danger: false, ...extra,
  });

  it("saves only what was changed, and only when pressed", async () => {
    show(<ProposedChange form={form({ fields: [
      field("name", "text", "Rent", { was: "Rent" }),
      field("amount", "amount", "950", { was: "900.00" }),
      field("due_day", "day", "", { was: "1" }),
    ] })} />);
    expect(server.writes).toEqual([]);
    await press("Save");
    expect(await lastWrite()).toEqual(
      { method: "PATCH", path: "/api/recurring-expenses/4/", body: { amount: "950", due_day: null } });
    await screen.findByText("Saved.");
  });

  it("puts the earlier values back when an automatic change is undone", async () => {
    const change = form({ fields: [
      field("amount", "amount", "950", { was: "900.00" }),
      field("due_day", "day", "3", { was: "" }),
    ] });
    await saveAutomatically([change]);
    show(<ProposedChange form={change} />);
    await press("Undo");
    await screen.findByText("Undone.");
    expect(server.writes.at(-1)).toEqual({ method: "PATCH", path: "/api/recurring-expenses/4/",
      body: { amount: "900.00", due_day: null } });
  });

  it("writes nothing when skipped", async () => {
    show(<ProposedChange form={form({ method: "DELETE", fields: [], danger: true })} />);
    await press("Skip");
    expect(server.writes).toEqual([]);
    expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();
  });
});

describe("Assistant", () => {
  it("formats a reply with lists, bold text and a table", async () => {
    const answer = "Your **bills**:\n- Rent\n- Water\n\n| Bill | Amount |\n|---|---:|\n| Rent | 900 |\n| Water |";
    server.reads["/api/features/assistant/"] = [{ id: 1, payload: { question: "Bills?", answer } }];
    show(<Assistant />);
    expect((await screen.findByText("bills")).tagName).toBe("STRONG");
    expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual(["Rent", "Water"]);
    // The last row is short, as it is while a table is still being written.
    expect(screen.getAllByRole("row")).toHaveLength(3);
    expect(screen.queryByText(/\|/)).toBeNull();
  });

  beforeEach(() => {
    server.reads["/api/assistant/settings/"] = { enabled: false };
    server.reads["/api/features/assistant/"] = [];
    server.replies["/api/assistant/ask/"] = { id: 9, question: "Asked", answer: "Answered" };
  });

  it("greets you before a chat and opens the model settings from the composer", async () => {
    show(<Assistant />);
    await screen.findByText("What are we working on?");
    expect(screen.queryByRole("button", { name: "Connect an AI model" })).toBeNull();
    await press("Built-in answers");
    await screen.findByRole("button", { name: "Connect an AI model" });
  });

  it("swaps the greeting for the conversation", async () => {
    server.reads["/api/features/assistant/"] = [{ id: 1, payload: { question: "Hello", answer: "Hi" } }];
    show(<Assistant />);
    await screen.findByText("Hi");
    expect(screen.queryByText("What are we working on?")).toBeNull();
  });

  it("sends with Enter but not with Shift and Enter", async () => {
    show(<Assistant />);
    await screen.findByText("What are we working on?");
    const box = screen.getByRole("textbox", { name: "Question" });
    type("Question", "What bills are due?");
    fireEvent.keyDown(box, { key: "Enter", shiftKey: true });
    expect(server.writes).toEqual([]);
    fireEvent.keyDown(box, { key: "Enter" });
    expect(await lastWrite()).toEqual(
      { method: "POST", path: "/api/assistant/ask/", body: { question: "What bills are due?", chat: "" } });
  });

  it("rewords the typed message and can undo it", async () => {
    server.replies["/api/assistant/improve/"] = { text: "What bills are due this month?" };
    show(<Assistant />);
    await screen.findByText("What are we working on?");
    type("Question", "bills wen");
    await press("Improve my wording");
    expect(await lastWrite()).toEqual(
      { method: "POST", path: "/api/assistant/improve/", body: { text: "bills wen" } });
    const box = screen.getByRole("textbox", { name: "Question" });
    await waitFor(() => expect(box.value).toBe("What bills are due this month?"));
    await press("Undo");
    expect(box.value).toBe("bills wen");
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });

  it("sends an attached file with the question", async () => {
    server.reads["/api/assistant/settings/"] = { enabled: true, model: "stand-in", at_home: true };
    show(<Assistant />);
    await screen.findByText("What are we working on?");
    const file = new File(["a,b"], "Budget.csv", { type: "text/csv" });
    fireEvent.change(screen.getByLabelText("Attach a file"), { target: { files: [file] } });
    await screen.findByText("Budget.csv");
    await press("Send");
    const { path, body } = await lastWrite();
    expect(path).toBe("/api/assistant/ask/");
    expect(body.get("file").name).toBe("Budget.csv");
    expect(body.get("question")).toContain("What is in this file");
  });

  it("puts a prompt for another agent in its own box to copy", async () => {
    server.reads["/api/features/assistant/"] = [
      { id: 1, payload: { question: "Prompt please", answer: "Try this:\n```text\nTotal column C.\n```" } }];
    show(<Assistant />);
    await screen.findByText("Total column C.");
    const writeText = vi.fn().mockResolvedValue();
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await press("Copy");
    await screen.findByRole("button", { name: "Copied" });
    expect(writeText).toHaveBeenCalledWith("Total column C.");
  });

  it("asks first unless auto is on, and always asks before deleting", async () => {
    server.reads["/api/assistant/settings/"] = { enabled: true, model: "stand-in", at_home: true };
    const form = (extra) => ({ title: "Change", page: "/pots", page_name: "Pots", method: "POST",
      path: "/api/pots/", fields: [], base: {}, note: "", danger: false, ask: false, ...extra });
    server.replies["/api/assistant/ask/"] = { id: 9, question: "Do it", answer: "Ready", shown: "Listed below",
      actions: [form(), form({ method: "DELETE", path: "/api/pots/1/", danger: true, ask: true })] };
    server.replies["/api/pots/"] = { id: 5 };
    show(<Assistant />);
    await screen.findByText("What are we working on?");
    fireEvent.click(await screen.findByRole("switch", { name: "Ask first" }));
    type("Question", "Do it");
    await press("Send");
    await screen.findByText("Saved automatically.");
    await screen.findByText("Listed below");
    expect(server.writes.map((w) => w.path)).toEqual(["/api/assistant/ask/", "/api/pots/"]);
    expect(screen.getByRole("button", { name: "Delete" })).toBeTruthy();
    // What saved itself can be taken back.
    await press("Undo");
    await screen.findByText("Undone.");
    expect(server.writes.at(-1)).toMatchObject({ method: "DELETE", path: "/api/pots/5/" });
    localStorage.clear();
  });

  const TURNS = [
    { id: 2, payload: { chat: "b", question: "What is in our pots?", answer: "Nothing yet" } },
    { id: 1, payload: { question: "What bills are due?", answer: "Rent" } },
  ];

  it("shows one conversation at a time and starts a new one", async () => {
    server.reads["/api/assistant/settings/"] = { enabled: false };
    server.reads["/api/features/assistant/"] = [...TURNS];
    show(<Assistant />);
    await screen.findByText("Nothing yet");
    expect(screen.queryByText("Rent")).toBeNull();
    await press("New chat");
    await screen.findByText("What are we working on?");
    expect(localStorage.getItem("mm-zuri-chat")).toBeTruthy();
  });

  it("lists earlier chats, finds one, and deletes only that one", async () => {
    server.reads["/api/features/assistant/"] = [...TURNS];
    show(<><ChatHistory /><ConfirmHost /></>);
    await screen.findByText("What is in our pots?");
    fireEvent.change(screen.getByRole("searchbox", { name: "Search chats" }), { target: { value: "rent" } });
    expect(screen.queryByText("What is in our pots?")).toBeNull();
    await press("Delete What bills are due?");
    await press("OK");
    await waitFor(() => expect(screen.queryByText("What bills are due?")).toBeNull());
    expect(server.writes).toEqual([{ method: "DELETE", path: "/api/assistant/ask/?chat=", body: undefined }]);
  });

  it("opens and closes as a floating chat", async () => {
    show(<FloatingAssistant />);
    await press("Open Zuri");
    await screen.findByRole("dialog", { name: "Zuri" });
    await press("Close Zuri");
    expect(screen.queryByRole("dialog", { name: "Zuri" })).toBeNull();
    await screen.findByRole("button", { name: "Open Zuri" });
  });
});
