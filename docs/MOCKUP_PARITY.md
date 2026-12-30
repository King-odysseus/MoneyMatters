# Mockup parity audit

Every screen in the SCREENS object of `frontend/src/mockup/main.jsx` (mockup.html)
matched against the live app's routes in `frontend/src/App.jsx` and the backend
endpoints in `ledger/api.py` (mounted at /api/) and `accounts/api.py` (also /api/).

One row per mockup screen key. "App route" is the live page that shows the same
thing, or "missing" when the app has no page for it. "Backend support" names the
existing endpoint(s) that could feed the page, or "none" when the backend has
nothing for it. "Layout and behaviour" records what the mockup screen shows and
does: page sections in order, the HeroUI components used, and the interactions.

| Mockup screen | App route | Backend support | Layout and behaviour |
| --- | --- | --- | --- |
| assistant | /assistant | none (session-only chat; no assistant endpoint) | Sections: PageHead with New chat button, then a two-column grid of a Recent threads nav card and a conversation card (bubbles, suggestion chips, composer). The live page now mirrors this layout with honest backend-needed wording and no fabricated household answers. |
| yearend | /yearend | none (year totals derivable from /api/ledger/, but no dedicated close-out endpoint or checks) | Sections: PageHead with an open/closed Chip, closed banner card, 4 stats, Before you close card with 5 checkboxes, Carry into next year card, Closing balances table, Years status table, and Close year button. The live page provides the session-only review interactions and empty data states until close-out APIs exist. |
| income | /income (built to the mockup layout: stats row, This month / Whole year tabs, entry list, Record money in form) | /api/transactions/ filtered to INCOME and REFUND kinds (Transaction.INCOME_KINDS); the page pages through /api/transactions/ and filters client-side because the API has no kind filter. The mockup's recurring sources, per-month amounts, Mark arrived and amount-editor need a recurring income model. | Sections: PageHead with See all entries link, 4 stats (expected this month, arrived so far, still to arrive, expected this year), a two-column area with This month / Whole year tabs over the Regular money in list or the 12-month amounts table with a Total row, an One-off money in list, and a Record money in form card. Components: Card, Stat, StatRow, Tabs, Table, Chip (owner dot), Avatar, Button, Input, Select, DatePicker, Switch, Radio, RadioGroup, Modal. Behaviour: Mark arrived flips a source to an Arrived chip, tapping an amount opens a change Modal with Apply to this month only or all coming months, earlier months never change, the form adds a repeating source or a one-off entry via a Repeats every month switch. |
| home | / (Dashboard) | /api/dashboard/ | Sections: PageHead with Add link, hero row (gradient Safe to spend card with a Gauge, Mortgage repaid Gauge card), 3 stats with sparklines (money in, spent, kept), Money in and out area chart card with 6 / 12 month Tabs, Where it went donut card, Budgets Progress bars card, Savings goals Rings card, Coming up bills list card. Components: Card, CardHeader, Tabs, Stat, StatRow, Progress, Avatar, Button, custom Gauge / Spark / AreaLines / DonutChart / Ring charts. Behaviour: the 6 / 12 month Tabs re-slice the chart, hovering the chart shows each month, the links jump to #expenses, #mortgage and #bills. |
| transactions | /transactions | /api/transactions/ (full CRUD, paginated) | Sections: PageHead with Import statement and Add buttons, a filter card (Search input, All / Money in / Spending Tabs), then a Transactions table with columns name, type chip, category, who dot chip, date, amount. Components: Card, Input (flat, clearable), Tabs, Table, Chip. Behaviour: typing in Search matches name, category or person; the Tabs filter by sign of the amount; the empty state says nothing matches; Add links to #expenses. |
| expenses | /expenses | /api/transactions/ (expense kinds) and /api/recurring-expenses/ with the toggle action | Sections: PageHead with November / December month Tabs, 4 stats (spent, refunds, moved to pots, of which recurring), a two-column area with a Record an entry form card (2/3) and a By category BudgetBars card (1/3), then a December entries list card. Components: Card, Tabs, Stat, StatRow, Input, DatePicker, Chip picker group, Select, Switch, Button, Avatar, custom BudgetBars (Progress). Behaviour: entry type Tabs pick the kind, category chips toggle with a + New category inline input, Who paid and Paid from selects, the recurring Switch flags a bill, Save entry prepends to the entries list and updates the totals; month Tabs switch the sample month. |
| bills (Recurring bills) | missing (recurring expenses are managed inside /expenses) | /api/recurring-expenses/ (CRUD plus per-month toggle) | Sections: PageHead with Record an expense and New bill buttons, 4 stats (this month, paid, still to pay, cost per year), a December progress Progress card, view Tabs (This month / Whole year) plus owner filter Tabs, then either two cards (Still to pay / Paid with counts and Mark paid buttons) or a 12-column month grid table where every cell has a Switch and a clickable amount, with a Total row. Components: Card, CardHeader, Stat, StatRow, Progress, Tabs, Chip, Avatar, Button, Switch, Table, Modal (amount editor with Radio scope), NewBillModal (Input, Select). Behaviour: mark paid, toggle any month on or off, tap an amount to change it for this month only or this month and all coming months (earlier months never change), filter by owner, New bill modal appends a 12-month row. |
| budgets | /budgets | No dedicated budget endpoint: per-category budget amounts live on RecurringExpense.budget and /api/dashboard/ returns this month's spend and limit per category, so the page reads only; setting limits happens on /configuration until the backend grows a budget model | Sections: PageHead with New budget button, a two-column area with the December card of one Progress bar per category (danger when over, warning past 80%) plus a Remove button each (2/3), and a Heads up card with over-limit Chips and remaining-room text (1/3). Components: Card, Progress, Chip, Button, Stat-free layout, NewBudgetModal (Modal, Input, Select). Behaviour: add a budget via the modal, remove a budget row, over-limit categories surface as danger chips with the overage amount. |
| pots (Pots and goals) | /pots | /api/pots/ (CRUD, colour and position assigned server-side) with balances from /api/dashboard/ pots; money moves via pot-kind transactions. Note: the Pot model has no goal or target-date fields, so the mockup's goal/target-date columns need backend work (see below) | Sections: PageHead with New pot or goal button, 3 stats (in pots, savings account, not yet in a pot), then a responsive grid of pot cards, each with a CircularProgress ring, name, saved amount, Goal line with optional date, Add money and Remove buttons. Components: Card, CircularProgress, Stat, StatRow, Button, NewPotModal and AmountModal (Modal, Input, color picker, DatePicker). Behaviour: add a pot with goal, saved and optional target date, Add money opens an amount Modal that increases saved, Remove deletes the pot, the top stats recompute. |
| challenge | /challenge | none (no challenge endpoint or model) | Sections: PageHead with per-person Tabs, 3 stats, and a card with a 13-column grid of 52 week Buttons. The live page now matches the structure and keeps ticked weeks in the session, without presenting sample household savings. |
| ledger (Year ledger) | /ledger | /api/ledger/ (per-year months, pot rows, year list) | Sections: PageHead with year Tabs and Export to Excel button, then a table with columns month, in, out, saved (green or red), running total, and a highlighted Year totals row. Components: Card-free Table, Tabs, Button. Behaviour: the year Tabs switch the ledger year, the running balance accumulates month by month, the Year row sums the columns. |
| accounts | /accounts | none (no bank-accounts model or endpoint) | Sections: PageHead, 3 stats (you own, you owe, difference), and a starting-balances card. The live page provides a session-only planning view until account storage exists. |
| mortgage | /mortgage | /api/mortgage/ (GET/PUT) and /api/mortgage/schedule/ (amortisation with rate_adjustment and extra_monthly what-if params) | Sections: PageHead with Edit loan details and Record a payment buttons, optional warning Alert when payments are missing, 4 stats (left to pay today hero, monthly payment with next rate hint, paid off date, interest paid so far), a Repaid Progress card with deposit and equity figures, then Tabs: Payments table with status chips and Record / Edit buttons, Rates and payments (two ChangeList cards of dated rate and direct-debit changes with add rows), What if we pay more (Slider plus 3 result stats), Full schedule table with Pagination. Components: Card, Alert, Progress, Tabs, Table, Chip, Pagination, Slider, DatePicker, Input, Select, Stat, StatRow, Modal (record payment with month Select, amount, date, Remove record). Behaviour: record or edit each monthly payment (balance and status recompute), add or remove dated rate and debit changes, the Slider re-runs the schedule with extra monthly payments and shows payoff date, interest saved, months earlier. |
| tbills | /tbills | none | Sections: PageHead with Log a purchase button, 3 stats, country filter Tabs over a bills table and a Calculator card. The live page now offers the calculator and session-only purchase rows, with no unverified sample holdings. |
| invest | /investments | none | Sections: PageHead with Add button, then Roadmap, Pipeline and Savings returns Tabs. The live page provides session-only ideas and honest empty states until investment storage exists. |
| projects | /projects | none (no property/projects model) | Sections: PageHead, project cards, Progress bars and staged payment checkboxes. The live page creates session-only staged projects and keeps the mockup hierarchy without fabricating balances. |
| fees | /fees | none (no fees model or endpoint) | Sections: PageHead and responsive fee cards with Progress, Paid / Remaining rows, payment count, Log payment and Remove. The live page keeps session-only fee records until a fee API exists. |
| settings | /settings (plus /profile) | /api/household/, /api/invites/, /api/members/, /api/members/&lt;id&gt;/credentials/, /api/me/profile/, /api/sync/backup/, /api/sync/restore/ | Sections: PageHead wrapped in a min-w-0 overflow-hidden guard, then full-width Tabs: Profile (name, email, read-only role, new password fields, Save), Household (name, currency, naira rate, year starts in, Save), People (Avatar rows with role text and Manage, Add a person), Backup (last backup text, ImportTemplate, two switches, Back up now / Restore / Export buttons), Assistant (use-the-assistant Switch gating provider, web address and key fields). Components: Card, Tabs, Input, Select, Switch, Avatar, Button, ImportTemplate. Behaviour: tabs switch panels; the Assistant fields stay disabled until the switch is on; the page keeps its own header from widening the column so it never scrolls sideways at 390px. |
| onboarding | /onboarding (rebuilt to the mockup wizard: glass stepper card plus wizard card with step chip, progress and Back / Continue) covering Start, Your household, Pots and goals and All set | /api/onboard/ creates the household, the admin profile and the named pots in one call. The mockup's workbook import, opening account balances, income sources, bills and mortgage steps need backend work. | Sections: centred two-column layout: a glass card with the logo, wordmark and an 8-step Stepper (Start, Your household, Accounts, Money in, Pots and goals, Recurring bills, Mortgage, All set), and a wizard card with step chip, title, Skip for now, Progress bar, the step body and Back / Continue. Step bodies: import drop zone with detected-sheets checkboxes, household form, Pickable tick lists for accounts / income / pots / bills, mortgage switch plus fields, review summary rows. Components: Card, Stepper (custom), Chip, Progress, Input, Select, Tabs (people count), Checkbox, Switch, DatePicker-free month input, Button, Icon. Behaviour: drop or choose a workbook to see fake detected sheets, tick what to import and Continue jumps to household; each Pickable row reveals amount inputs when ticked; the review lists totals; finishing links to #home. |
| signin | /signin | /api/auth/signin/ | AuthShell: full-screen centred layout with the logo and MoneyMatters wordmark above a Card titled Welcome back with Email and Password inputs, Stay signed in Checkbox, Forgot password link, Sign in button, and a Create an account footer link. Components: Card, CardBody, Input, Checkbox, Button, Link, Logo. Behaviour: sample data only, the button does nothing; links move between the auth screens by hash. |
| signup | /signup | /api/auth/signup/ | AuthShell with title Create an account: name, email, password and confirm password inputs, Create account button, Sign in footer link. Components: Card, Input, Button, Link, Logo. Behaviour: sample data only; nothing is submitted. |
| forgot | /forgot-password | /api/auth/local-reset/ | AuthShell with title Forgot password: email input, Email me a reset link button, a note that the sample link goes to the reset screen, Back to sign in footer. Components: Card, Input, Button, Link. Behaviour: sample data only; follows the flow to #reset. |
| reset | none (merged into /forgot-password) | /api/auth/local-reset/ | AuthShell with title Reset password: new password and confirm password inputs, Set new password button, Back to sign in footer. Components: Card, Input, Button, Link. Behaviour: sample data only; nothing is submitted. |
| invite | /invite/:token | /api/invites/lookup/ and /api/invites/accept/ | AuthShell titled Join Sample Home with the inviter named in the sub text: name, email (described as the invited address), password and confirm inputs, Join the household button, Sign in instead footer. Components: Card, Input, Button, Link, Logo. Behaviour: sample data only; nothing is submitted. |

## Screens that need backend work before the app can match

- assistant: no AI or chat endpoint exists.
- income recurring sources: no recurring income model exists, so /income lists individual INCOME and REFUND transactions and cannot show repeating sources, per-month amounts, Mark arrived or the amount-change editor until the backend grows one (a RecurringIncome model with owner, day, amount and received flag, mirroring RecurringExpense).
- onboarding steps beyond household and pots: workbook import needs a server-side file parser; opening account balances, income sources, bills and the mortgage step need the models those screens use (accounts, recurring income, recurring expenses, mortgage) to exist before the wizard can save them.
- yearend: no close-out endpoint; data exists only via /api/ledger/ aggregates.
- challenge: nothing models a savings challenge.
- accounts, tbills, invest, projects, fees: no models or endpoints at all.
- pots goals: the Pot model stores name, colour and position only, so the /pots page shows live balances with no goal amount, progress ring or target date until the model grows those fields.
- budgets: limits ride on RecurringExpense.budget, so the /budgets page is read-only and limits are edited on /configuration; a dedicated budget model (independent per-category limits, history) is the follow-up.
## Screen detail: Home, Transactions, Expenses, Mortgage, Settings

For each screen: the mockup's layout, components and behaviour, then what the live page does and
the differences that remain. "Fixed" means changed in this pass. Everything is built from HeroUI
components and Tailwind classes; no page uses the old `card`, `page-head` or `form-grid` classes any more.

### Home (mockup `home`, live `/`, `frontend/src/pages/Dashboard.jsx`)

Mockup layout and behaviour:
- PageHead with a time-of-day greeting and an Add button.
- Row 1 (3 columns): gradient hero Card with a Gauge (share of money in that is spent) spanning 2; mortgage Card with a Gauge and "left to pay".
- Row 2: StatRow of 3 Stat cards (Money in, Spent so far, Kept this month), each with a Spark.
- Row 3: "Money in and out" AreaLines card with 6 / 12 month Tabs (spans 2) and a DonutChart of this month's spending.
- Row 4 (3 columns): Budgets as Progress bars, Savings goals as Rings, "Coming up" list of unpaid bills.

Live page: same structure, fed by `/api/dashboard/`.

Differences:
- Fixed: title was "Dashboard"; it now reads "Good morning/afternoon/evening, {first name}" like the mockup.
- Fixed: Rings card was titled "Savings pots"; now "Savings goals". The rings show each pot's balance as a share of the largest pot, because pots have no goal amount (see backend gaps above).
- Remains: the hero card still says "{month} so far" with money kept (Dashboard.jsx), not the mockup's "Safe to spend" (income minus spent minus unpaid bills). The data now exists - `/api/dashboard/` returns `coming_up`, this month's unpaid bills with the amount due (ledger/api.py `DashboardView`, `coming_up` block) - but the hero does not subtract unpaid bills from money kept yet.
- Fixed: the live page now has a "Coming up" card listing unpaid bills for the month with a Mark paid button (Dashboard.jsx), fed by the `coming_up` field from `/api/dashboard/`. Recurring expenses gained a `paid_months` list and per-month amount overrides (migration 0005), so the list reflects paid flags and this month's amounts.
- Remains: the live page adds a "Latest transactions" table the mockup does not have; kept because it is useful and real.

### Transactions (mockup `transactions`, live `/transactions`, `pages/Transactions.jsx`)

Mockup layout and behaviour:
- PageHead "Transactions" with Import statement and Add buttons.
- Filter Card: rounded search Input (clearable) plus All / Money in / Spending Tabs. Filtering is instant and client-side.
- HeroUI Table: name, type Chip, category, who, date, amount (green with a plus sign for money in); empty state "Nothing matches that search."

Live page after this pass:
- Fixed: old `.card` / HTML table replaced by the mockup's search Card, filter Tabs and HeroUI Table with coloured type Chips and green money-in amounts.
- Fixed: quick-add form and edit modal use labelled HeroUI fields in a responsive grid; the modal is centred and scrolls inside.
- Kept: click a row to edit, Delete button per row, pot rows need a pot, foreign-currency rows show their code, all pages of the API are loaded.
- Remains: no Import statement button (no import endpoint); the table has Pot and Notes columns instead of the mockup's "Name" because transactions have no name field.

### Expenses (mockup `bills` Recurring bills, live `/expenses`, `pages/Expenses.jsx`)

The mockup's `expenses` screen is a record-an-entry form that the live app already covers on /transactions;
the live /expenses page is the recurring list, so it follows the mockup's `bills` layout.

Mockup layout and behaviour:
- PageHead with New bill button (opens a Modal), StatRow of 4 (this month, paid, still to pay, cost per year).
- Whole-year Table: one row per bill, a Switch per month to include or skip it, and the amount under it.
- Per-month amount editor (apply to this month or all later months) and Mark paid.

Live page after this pass:
- Fixed: StatRow (this month, recurring items, cost per month, cost for the year), a HeroUI Table with a Switch per month that saves through the toggle endpoint, and a New expense Modal replacing the inline form.
- Fixed: owner shown as a dot Chip, budget column kept, delete per row, view-only users get disabled switches.
- Fixed: Mark paid and the amount editor now exist. Recurring expenses have `paid_months` and per-month `month_amounts` (migration 0005); the live table shows "Edit amount" and "Mark paid"/"Paid" buttons for the current month on each active row (Expenses.jsx), saving through the recurring-expense endpoints.
- Remains: the StatRow still shows This month, Recurring items, Cost per month and Cost for the year instead of the mockup's paid / still to pay stats (Expenses.jsx).

### Mortgage (mockup `mortgage`, live `/mortgage`, `pages/Mortgage.jsx`)

Mockup layout and behaviour:
- PageHead with Edit loan details and Record a payment; warning Alert when payments are missing.
- StatRow of 4 (hero "Left to pay today", monthly payment, paid off, interest so far), then a Progress card with deposit and equity.
- Tabs: Payments (log with Record / Edit), Rates and payments (dated change lists), What if we pay more (slider), Full schedule (paginated Table, 12 per page).

Live page after this pass:
- Fixed: hero StatRow (left to pay, monthly payment, paid off by, total interest), repaid Progress card with deposit, Tabs for What if? and Full schedule, paginated HeroUI schedule Table, Edit loan details in a Modal, first-time setup as a single glass Card.
- Fixed: what-if now takes a rate change and extra monthly through `/api/mortgage/schedule/` and the stats and schedule show the scenario until Reset.
- Remains: no Payments log, Record a payment, missing-payment alert, dated rate or direct-debit lists, because the backend only stores one initial rate, one post-fixed rate and one extra amount. Needs a payments model.
- Remains: "left to pay" is the end-of-schedule balance the API returns, not a balance for today (open defect in the brain).

### Settings (mockup `settings`, live `/settings`, `pages/Settings.jsx`)

Mockup layout and behaviour:
- PageHead plus pill Tabs (scrollable on narrow screens): Profile, Household, People, Backup, Assistant, each a Card up to 2xl wide.
- Household: name, currency, rate, year start. People: Avatar rows with Manage and Add a person.

Live page after this pass:
- Fixed: Tabs Household (name, year start), People (Avatar rows with role Select or Chip, invite creation and copy-link list) and Savings pots (add, delete), all in glass Cards.
- Remains: Profile and Backup are on the separate /profile page rather than tabs here; Assistant has no backend; currency and exchange rate are edited on /configuration.

### Shell

- Fixed: the live `<main>` now reserves the right-hand space for the floating theme button (`pr-20`) as the mockup does, so it no longer covers page header buttons.
