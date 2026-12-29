# MoneyMatters UI Plan: HeroUI glass redesign

Status: ready for architect review, then implementation.
Reference build: the clickable preview in `frontend/mockup.html` (all code under `frontend/src/mockup/`).
Run it with `cd frontend && npm run dev`, then open `http://127.0.0.1:5173/mockup.html#home`. Screens use hash routes such as `#mortgage`, `#bills`, `#onboarding`, `#yearend`, `#assistant`.
Note: `docs/UI_ROADMAP.md` is out of date (it says no frontend exists). This file replaces it as the UI source of truth.

The preview is a design reference only. Every figure in it is sample data and nothing in it talks to the API. The job is to rebuild each screen inside the real app (`frontend/src/pages/`, routes in `frontend/src/App.jsx`) on top of the real Django API, then delete the preview.

## 1. Roles

- Architect: decides the open questions in section 10, confirms the backend work in section 7, and splits phases into tasks.
- Implementer: builds one phase at a time, matches the preview, and meets the acceptance checks in section 8.
- Both follow the rules in section 9.

## 2. Current state (verified)

Real app (`frontend/`, React 18, Vite 5, Tailwind 4, `@heroui/react` 2.8):

- Routes: sign in, sign up, forgot and reset password, invite accept, onboarding, Dashboard, Ledger, Expenses, Transactions, Mortgage, Configuration, Settings, Profile.
- Shell: `components/Layout.jsx` with a hand-written sidebar, theme stored in `localStorage` key `mm-theme`, collapse state in `data-collapsed` on `<html>`.
- Three stylesheets: `tailwind.css` (HeroUI plus Tailwind setup and the preview styles), `tokens.css` (733 lines) and `app.css` (227 lines) hand-written design system.
- API (Django REST): `pots`, `transactions`, `recurring-expenses`, `exchange-rates`, `currencies`, `mortgage`, `mortgage/schedule`, `dashboard`, `ledger` (by year), `onboard`, `invites`, `household`, `members`, `me`, `me/profile`, `auth/*`, `sync/backup`, `sync/restore`. All viewsets are household scoped.
- Models: `Household`, `UserProfile`, `Invite`, `Pot`, `Transaction`, `RecurringExpense` (with `skipped_months`), `Mortgage` (loan parameters only, no payments), `ExchangeRate`.

Preview (`frontend/src/mockup/`): 19 screens, all sample data. See section 5.

## 3. Design language

All values below already exist in the preview and are the contract.

### 3.1 Surfaces and glass

- Page background: soft gradient with three fixed colour blobs (blue `rgba(96,165,250,0.6)`, violet `rgba(167,139,250,0.5)`, teal `rgba(45,212,191,0.45)`), `background-attachment: fixed`.
- Cards, sidebar, tables, modals and wizard panels use one frosted style: translucent white fill (about 0.36 alpha light, `rgba(28,31,42,0.38)` dark), `backdrop-filter: blur(24px) saturate(180%)`, a bright hairline border `rgba(255,255,255,0.75)` in light mode, and a layered shadow.
- Inner chips and rows use the "soft" glass (0.4 alpha light, 0.07 white dark).
- Set the fill with `background-color` only, never the `background` shorthand, so gradient cards (the blue headline card) keep their image.
- Text must stay readable: body text uses the normal foreground colour, and any solid colour fill (success, danger, warning, secondary, primary) uses a white foreground in light mode and a dark one in dark mode.

### 3.2 Shape, depth, colour

- Radii: 10, 14 and 22 px (small, medium, large). Cards use large.
- Three layered shadow tokens (small, medium, large), with stronger dark-mode variants. No flat hairline-only cards.
- Primary colour is blue. Success green, warning amber, danger red, secondary violet.
- Every `Button` is `radius="full"` (pill). Icon buttons are round.
- HeroUI theming is done by overriding the `--heroui-*` HSL variables on the root scope (not per component), so modals and popovers inherit it.

### 3.3 Chrome

- Sidebar: 256 px expanded, 76 px collapsed, tooltips on icons when collapsed, collapse state persisted (`mm-sidebar`). Its scrollbar is slim, hidden until the pointer is over the sidebar.
- Floating theme button: round glass button, top right, 44 px, sun and moon icon. Content has right padding so it never covers anything.
- Floating assistant button: round primary icon, bottom right, 56 px. Click opens the assistant panel (400 px glass card on the right). The panel holds the composer; there is no long bar.
- Onboarding hides the sidebar.
- Brand mark: a money bag in a gold to bronze gradient (light gold `#f6dc86`, mid gold `#d9a73c`, bronze `#a5651d`) with a dark brown `#4a2f0b` dollar sign that stays fixed in both themes. It sits beside the "MoneyMatters" wordmark in the sidebar and the wizard, and is also the browser tab icon (`frontend/public/favicon.svg`). The preview has it as `Logo` in `mockup/ui.jsx`; the real app has it as `IconLogo` in `components/icons.jsx`. Both draw the same shapes. It is not tied to the theme colours, so it is not changed by the blue primary.

### 3.4 Content patterns

- Page header: title, one-line sub text, actions on the right.
- Stat row: four cards, one may be the blue "hero" gradient card.
- Tables: HeroUI `Table`, `removeWrapper`, right aligned numbers with tabular figures.
- Forms: HeroUI `Input`, `Select`, `Switch`, `Checkbox`, `Tabs`, `Modal`, `DatePicker`, `Slider`, `Progress`, `Pagination`.
- Empty, loading and error states are required on every data screen (the preview does not show them; see section 8).
- Where things are configured: anything the user creates (a budget, a pot or goal, a fee, a category label) is added and removed on the page that uses it, with a "New ..." button in the page header. Settings is only for general app features. See 5.6.
- Language: plain everyday English, UK pounds, no jargon.

## 4. Stylesheet rule

One stylesheet. Today there are three, so Phase 0 consolidates:

1. `frontend/src/tailwind.css` becomes the single stylesheet. It already holds the HeroUI setup and the preview styles (scoped under `body.mm-v2`).
2. As each real page is migrated, move any rule it still needs from `tokens.css` or `app.css` into `tailwind.css` (or replace it with utility classes), then remove the dead rules.
3. When the last page is migrated, delete `tokens.css` and `app.css`, and drop the `body.mm-v2` scope so the glass theme is the default.
4. Never add a per-page or per-component CSS file. Use Tailwind utilities and the existing class names (`mm-glass`, `mm-glass-soft`, `mm-scroll`).

## 5. Screens

Each row: preview file, the real page it replaces, and the data status.

| Screen | Preview file | Replaces | Data status |
|---|---|---|---|
| Sign in, sign up, forgot, reset, invite | not in preview (static versions in `static/mockups/`) | `SignIn`, `SignUp`, `ForgotPassword`, `ResetPassword`, `InviteAccept` | API exists. Restyle only. |
| Set up wizard (8 steps) | `onboarding.jsx` | `Onboarding.jsx` | `onboard` exists but only covers household. Needs section 7 items 1, 2, 3 |
| Home | `screens-money.jsx` | `Dashboard.jsx` | `dashboard` API exists. Check it returns safe to spend, coming up bills, budgets, pots, mortgage balance today |
| Transactions | `screens-money.jsx` | `Transactions.jsx` | API exists |
| Money in (regular sources, one-offs) | `income.jsx` | none | New (item 12). Income was only an entry type before; see 5.4 |
| Expenses (entry types) | `screens-money.jsx` | `Transactions.jsx` quick add | API exists, entry types need confirming |
| Recurring bills | `screens-money.jsx` | `Expenses.jsx` | Partial. Needs per-month amounts (item 4) |
| Budgets (New budget and Remove on the page) | `screens-plan.jsx` | part of `Dashboard.jsx` and `Expenses.jsx` | `budget` field exists on `RecurringExpense`. Standalone budgets are item 5 |
| Pots and goals (New pot or goal, Add money, Remove on the page) | `screens-plan.jsx` | `Configuration.jsx` pots | `pots` API exists. Goal, saved and target date need adding (item 6) |
| Savings challenge | `screens-plan.jsx` | none | New (item 9) |
| Year ledger | `screens-plan.jsx` | `Ledger.jsx` | `ledger` API exists |
| Year close-out | `yearend.jsx` | none | New (item 7) |
| Accounts | `screens-wealth.jsx` | none | New (item 8) |
| Mortgage | `mortgage.jsx` | `Mortgage.jsx` | Needs payment records, rate changes and payment changes (item 1) |
| T-Bills, Investments, Fees (New fee, Log a payment, Remove, tap a card for its payment history) | `screens-wealth.jsx` | none | New (item 9; fees use item 13). Lowest priority, can ship as read-only later |
| Property and projects (`#projects`) | `screens-wealth.jsx` (`Projects`) | none | New (item 9). Any staged-payment project, see 5.5 |
| Settings (household, people, backup, assistant: general app features only) | `settings.jsx` | `Settings.jsx`, `Configuration.jsx`, `Profile.jsx` | Mostly exists |
| Assistant (panel, page, attachments) | `assistant.jsx` | none | New (item 10) |
| Import template and upload | `ui.jsx` (`ImportTemplate`), `onboarding.jsx` | none | New (item 3) |

### 5.1 Mortgage behaviour (the main fix)

The reason this redesign started: the real app does not capture monthly payments. The preview shows the intended behaviour, driven by `buildMortgage()` in `mockup/data.js`:

- One row per month from the start date. Status is one of: paid, extra (paid more than due), short, missed (past month with no payment recorded), upcoming.
- A payment log with Record and Edit (month, amount, date paid, remove).
- A rates table (rate from a date) and a payments table (direct debit from a date). After a rate change the payment is recalculated unless a direct debit entry exists for that month.
- Missed months pay nothing, so interest rolls into the balance.
- "Left to pay today" is the balance as of today, not the end of the schedule.
- A what-if slider applies extra payments to future months only.
- The alert counts only past months with status missed (not the upcoming month).

### 5.2 Setup wizard behaviour

Steps: Start (import or fresh), Household, Accounts, Money in, Pots and goals, Recurring bills, Mortgage, All set. Each step has Back, Continue and "Skip for now". Importing pre-fills the later steps, and the user can untick sections before applying. The Review step lists what will be created and saves everything in one request.

### 5.3 Year close-out behaviour

Checklist (months entered, bills match, mortgage payments recorded, pots and accounts match the bank), carry-forward switches (bills, budgets, pots, fresh savings challenge), closing balances table, years table, confirm modal. After closing: the year is read only, the next year is open and starts with the closing balances, with Reopen (admin only) and Download backup.

### 5.4 Money in behaviour

- A regular source (salary, benefit, pension, rent received) has a name, kind, whose money it is, arrival day and an amount for each of the 12 months. It repeats every month until changed.
- Changing an amount asks "this month and all coming months" or "this month only", and earlier months never change. Same rule as recurring bills.
- A source can be marked "arrived" for the month. Stats: expected this month, arrived so far, still to arrive, expected this year.
- One-off money in (a gift, a bonus, a tax refund) is a separate list for the month, added with the "Repeats every month" switch turned off.
- Home "Money in", the Year ledger money-in column and the close-out totals are built from these sources plus one-offs.
- The Expenses screen no longer has an Income entry type. The wizard has a Money in step after Accounts, and the import template has an `income` section.

### 5.5 Property and projects behaviour

- Not only property: any cost paid in stages. Each project has a name, a type (Property, Home improvement, Vehicle, Education, Business, Other), a total, a currency and a list of payments (name, due date, amount, paid tick).
- Type tabs filter the list (All plus one per type). The card shows the type chip, a progress bar of paid against total, and "N left" or "Fully paid".
- New project asks for name, type, total cost, currency and number of payments; the total is split evenly and each amount and date is edited afterwards.
- Each project keeps its own currency, so a property in KES and a kitchen in GBP sit side by side.
- Backend (item 9): `Project` with kind, total, currency, household; `ProjectPayment` with label, due date, amount, paid date.

### 5.6 Budgets, pots, fees and labels behaviour

- Rule: the page that uses a thing is where it is created and removed. Settings holds only general app features (household, people, backup, assistant) and never a list of budgets, pots, fees or categories.
- Budgets: "New budget" in the page header asks for a category and a monthly limit. Each row has Remove. The "Heads up" card reads from the list, so a new or removed budget changes it at once.
- Pots and goals: "New pot or goal" asks for name, goal, saved so far and an optional target date. Each pot has "Add money" and Remove. A pot with no date shows only its goal.
- Fees: "New fee" asks for who it is for, currency, total for the year and paid so far. Each card has "Log a payment" and Remove. A payment is capped at what is still owed, so paid never passes the total.
- Fee history: tapping a fee card opens a window with a progress bar, total, paid, remaining and the payment history (date, note, amount, newest first), plus a Log a payment button. A fee added with money already paid starts with one row, "Paid before adding".
- Category labels: the entry form on Expenses ends with "+ New category". Typing a name adds it and selects it; a name that already exists (any capitals) is selected instead of duplicated.
- Backend: budgets item 5, pots item 6, fees and payments item 13, labels item 14.

## 6. Reusable pieces to extract first

Build these once in `frontend/src/components/` before the pages, copying from the preview:

- `Shell` (sidebar, floating theme button, assistant button and panel host), from `mockup/main.jsx`.
- `PageHead`, `Stat`, `StatRow`, `Icon` set and `Logo`, from `mockup/ui.jsx`. Keep one logo component only: when the preview is deleted, `IconLogo` stays and the favicon file stays.
- `ImportTemplate` and the file drop zone, from `mockup/ui.jsx` and `mockup/onboarding.jsx`.
- `Composer`, `Bubble`, `AssistantPanel`, from `mockup/assistant.jsx`.
- The create forms in `mockup/manage.jsx` (`NewBudgetModal`, `NewPotModal`, `NewFeeModal`, `AmountModal`) and the `FormModal` they share. In the preview they share one small in-memory store so pages stay in step; in the real app replace the store with API calls and React Query, keep the forms.
- Chart parts (`AreaLines`, `Gauge`, `Ring`, `DonutChart`, `Spark`, `TONE`), from `mockup/charts.jsx`. See section 6.1.

### 6.1 Dashboard and charts

The Home screen is a dashboard, in this order: hero card (safe to spend with a half gauge, plus mortgage repaid gauge), three stats with sparklines (money in, spent, kept), "Money in and out" area and line chart with a 6 or 12 month switch, "Where it went" donut for the chosen month, then budgets (bars), savings goals (rings) and coming up.

Rules for every chart:
- Hand-written SVG, no chart package. Do not add one without asking. The real app's `components/charts.jsx` (LineChart, Donut, Gauge) is replaced by the preview versions.
- Colours come from the theme variables (`hsl(var(--heroui-*))`, see `TONE`), so light and dark both work with no extra code. No fixed hex colours.
- Hover shows a glass tooltip with a guide line and dots. Touch devices tap to show it.
- Every chart has an `aria-label` that states the numbers in words, and a legend. Show values as text beside the chart so colour is never the only signal.
- Each chart needs loading (grey placeholder), empty ("nothing recorded yet") and error states.
- Honour `prefers-reduced-motion`: no draw-in animation.
- Money format comes from the household currency, not a hard-coded pound sign.

Data the `dashboard` API must return (backend item 11): monthly money in and spent for the last 12 months; spend per category for the selected month; mortgage repaid percent and balance today (depends on item 1); safe to spend; budgets with spent so far; pots with goal and saved. Until then the preview numbers in `mockup/data.js` are samples.

Gauge meaning: the hero gauge is share of money in already spent; the mortgage gauge is `1 - balance today / original loan`. Both clamp to 0 to 100.

## 7. Backend work the UI needs

The architect should confirm scope and order. Each item blocks the screens named.

1. Mortgage payments: model for monthly payments (month, amount, date paid), model for rate changes (effective date, rate), model for payment changes (effective date, amount). Rework `ledger/mortgage.py` to walk month by month, recalculate after rate changes, use recorded payments, and return the balance as of today. Known open defects to fix at the same time: saved `extra_monthly` is ignored, the payment is not recalculated after the fixed period (so the schedule can end early and show a false payoff date), and `current_balance` is the end-of-schedule figure. Blocks: Mortgage, Home mortgage card, year close-out check.
2. Accounts: model and API for named accounts with a balance and an opening balance (current, savings, cash, credit card, property estimate). Blocks: Accounts, wizard, close-out balances.
3. Wizard save and import: one transactional endpoint that creates household settings, accounts, pots, bills and mortgage from the wizard payload. Import endpoint that accepts the CSV template (columns `section,name,amount,extra,note`; sections accounts, income, pots, bills, mortgage, ledger), validates every row, returns a preview with per-row errors, and applies only on confirm. A real `.xlsx` template and reader needs a spreadsheet library: ask before adding any package.
4. Bills with per-month amounts: let an amount change apply to "this month only" or "this and coming months" without touching earlier months. The current `skipped_months` list only skips; add a per-month amount override or effective-dated amounts.
5. Budgets: monthly limit per category as its own resource, with create and delete from the Budgets page.
6. Pots: add goal amount, saved so far and optional target date; an "add money" action that records a movement; delete.
7. Year status: model with open or closed, closed date and closer. Closed years are read only on the server (ledger, transactions, bills for that year). Carry-forward action, reopen (admin only), backup download.
8. Account balances feed the close-out table.
9. Later modules: savings challenge (52 weeks), T-bills, investments, property and projects. Fees have their own item (13).
10. Assistant: an endpoint that answers from the household's own data, plus upload of images and documents (receipts, bills, workbooks) that proposes entries the user confirms before anything is saved. Reads must be household scoped. Writes proposed by the assistant must never be applied without a confirm step.
11. Dashboard data: extend the `dashboard` endpoint with the series and totals in section 6.1 (12 month money in and spent, category totals per month, budgets, pots). Blocks: Home charts.
12. Income: model for regular income sources (name, kind, owner, arrival day, effective-dated or per-month amounts, arrived flag per month) and one-off income entries, scoped by household. Feeds Home money in, the ledger money-in column and close-out totals. Blocks: Money in, Home charts, wizard Money in step.
13. Fees: `Fee` (household, person, currency, total for the year) and `FeePayment` (fee, date, amount, note). Paid and remaining are computed from payments, never stored twice. Reject a payment above what is still owed. Create and delete a fee; add a payment. Blocks: Fees page and its history window.
14. Category labels: today `Transaction.category` is free text with no table, by an earlier decision. The "+ New category" chip only needs a household list of labels to suggest; confirm with the owner before adding a model (open question 8). Blocks: Expenses entry form.

Security notes: scope every queryset by `request.household`, check role (Admin, Member, Viewer) on every write, limit upload size and type, never trust file names, and add refused-case tests (another household's data returns nothing). Also open from the last review: the restore endpoint accepts an empty file and wipes the database, and the password reset endpoint returns the reset link while `DEBUG` is on. Fix both before exposing them in the new Settings.

## 8. Phases and acceptance

### Phase 0: foundation
- Move the glass theme to the default scope and remove the `body.mm-v2` scope for migrated pages.
- Build `Shell` and shared components (section 6). Keep light and dark working, sidebar collapse persisted.
- Accept: the Dashboard renders inside the new `Shell` with the old data, both themes, no console errors, and `npm run build` passes. The gold-bronze money bag logo shows in the sidebar (expanded and collapsed) and as the tab icon.

### Phase 1: auth and onboarding on existing API
- Restyle sign in, sign up, forgot, reset and invite with the glass layout.
- Rebuild the wizard against the existing `onboard` endpoint (household step), with later steps behind a flag until items 2 and 3 land.
- Accept: a new user can sign up, create a household and land on Home. Keyboard only works end to end. Errors show inline.

### Phase 2: migrate existing pages
- Home, Transactions, Expenses, Recurring bills, Year ledger, Settings, Profile on the real API.
- Home gets the charts from section 6.1 (backend item 11); chart colours follow the theme and each chart has a text alternative.
- Accept per page: loading, empty and error states; negative pot values shown in red; year tabs on ledger, bills and Home; table numbers right aligned.

### Phase 3: mortgage
- Backend item 1, then the Mortgage screen.
- Accept: recording a payment changes the balance today; a past month with no payment shows as missed and the alert counts it; changing a rate recalculates later months; the payoff date matches the Excel workbook for the same inputs (the workbook is `Money Matters 2026 -In Use.xlsx`, loan 139,800, payoff Jul 2042); tests cover paid, extra, short and missed.

### Phase 4: accounts, pots, budgets, per-month bills
- Backend items 2, 4, 5, 6, then the screens.
- Accept: changing a bill amount "from this month" leaves earlier months unchanged; pots show goal, saved and date; a budget or pot created on its page appears at once and Remove deletes it on the server; Settings has no budget, pot or fee lists.

### Phase 5: year close-out
- Backend items 7 and 8, then the screen.
- Accept: closing a year makes writes to that year fail on the server (not just hidden in the UI); the next year opens with the closing balances; reopening needs Admin; an open check shows a warning but does not block closing.

### Phase 6: import and assistant
- Backend items 3 and 10, then wire the wizard import, the Settings template download and the assistant uploads.
- Accept: a filled-in template imports with a preview and row errors; bad rows never create partial data; the assistant never saves anything without an explicit confirm.

### Phase 7: wealth modules
- Savings challenge, T-bills, investments, property and projects, fees (item 13), as the architect schedules them.
- Accept for fees: logging a payment updates paid and remaining, a payment above the balance is refused, and the history window lists every payment newest first.

### Every phase
- Light and dark checked at 390, 1280 and 1920 px wide, no horizontal scroll.
- Accessibility: visible labels, focus styles, contrast at WCAG 2.1 AA, icon buttons have labels.
- No new dependency without approval.
- Tests added for new backend behaviour, including household isolation.

## 9. Rules for the implementer

- Use HeroUI components wherever one exists. Do not hand-write a component HeroUI already has.
- One stylesheet (section 4). State in the pull request which file holds the styles.
- No emojis and no long dashes in code, comments or docs. Plain ASCII hyphens only.
- Comments explain why, not what.
- Small commits, one logical change each. Do not commit scratch files (`.playwright-mcp/`, `*.png` screenshots).
- Keep `frontend/mockup.html` and `frontend/src/mockup/` untouched as the reference until the last screen reaches parity, then delete them in a separate commit.
- Follow `docs/TEACH.md` if the learner-led teaching contract applies to the task being run.

## 10. Open questions for the architect

0. Colour: the logo is gold and bronze but the interface primary is blue. Keep blue, or move the primary, active menu item and links to a gold-bronze to match the logo? (Preview is blue today.)

1. Language: the app is JSX today while the PRD says TypeScript. Keep JSX or convert as pages are migrated?
2. Import format: ship the CSV template first and add `.xlsx` later (needs a library), or wait for the library decision?
3. Assistant provider: which model service, where the key lives, and whether household data may leave the machine. The app is local-only by decision, so this needs an explicit answer before Phase 6.
4. Reopening a closed year: Admin only (proposed), or also a time limit?
5. Should Budgets be its own screen, or stay a card on Home and a column on Bills?
6. Wealth modules (T-bills, investments, property and projects, fees): build now or keep as read-only sample until a real need appears?
7. Single-currency per household or multi-currency display (exchange rates exist)?
8. Category labels: keep categories as free text (the current decision) with a suggestion list, or add a real category table so labels can be renamed and removed?

## 11. Known gaps in the preview

- Income is not linked yet: the Home "Money in" figure, the ledger and the close-out totals are fixed samples, not read from the Money in sources.
- Project payments in the preview cannot be edited after a project is created (name, date, amount, add or remove a stage). The real build must allow it.
- Budgets, pots and fees can be added and removed but not edited. Fee payments cannot be edited or deleted, and a payment is always dated today. Category labels can be added but not removed or renamed.
- Budget spending, pot balances and fee totals are fixed samples, not read from real transactions. Nothing is saved; a reload returns the sample data.
- No empty, loading or error states.
- The wizard import and assistant replies are canned samples; the import always "finds" the same sheets.
- The template download is a CSV, not a real Excel file with tabs and dropdowns.
- The Recent chats list on the Assistant page does not switch chats.
- December 2026 shows a negative principal for the unrecorded month; it should show a dash.
- Dark mode was checked on Home, Mortgage and the assistant only, not on every screen.
