# Updates

## 2027-01-02 - Zuri keeps separate chats, with a history page (Windows)

- Added: /assistant/history to search, open and delete earlier chats, and New chat (features/ChatHistory.jsx).
- Changed: Clear chat is replaced by New chat; the model is only told the open chat.
- Other OS: no migrations, no new packages. Run `python manage.py test ledger`, then `npm test` and `npm run build` in frontend. Rebuild the desktop app.

## 2027-01-02 - Zuri does not save guesses, and automatic saves can be undone (Windows)

- Changed: a figure or date Zuri fills in that you did not give is left out, or asks first where the form needs it (ledger/grounding.py).
- Added: Undo on cards saved automatically (features/ProposedChange.jsx).
- Fixed: attached files. Every block of suggestions is read, statement lines become one-off entries, and a question about a file offers nothing to save.
- Other OS: no migrations, no new packages. Run `python manage.py test ledger`, then `npm test` and `npm run build` in frontend. Rebuild the desktop app.

## 2027-01-02 - Zuri can do more, with Ask first or Auto (Windows)

- Added: Zuri lists records, deletes bills, income, budgets, pots and accounts, moves money, adds renewals, investments, projects and fees, sets up the mortgage and logs payments (ledger/assistant_actions.py). It also answers general questions.
- Added: an Ask first / Auto switch in the message box. Auto saves additions and changes; deletes, mortgage, account balances, stopping a bill, several matches, repeats and anything from an attached file still ask.
- Other OS: no migrations, no new packages. Run `python manage.py test ledger`, then `npm test` and `npm run build` in frontend. Rebuild the desktop app.

## 2027-01-02 - Formatted Zuri chat (Windows)

- Changed: Zuri's replies show tables, lists and bold text (features/Markdown.jsx), beside a Zuri avatar, with animated dots while a reply is written. The model is asked to format its answers (ledger/ai.py).
- Other OS: no migrations, no new packages. Run `npm test` and `npm run build` in frontend. Rebuild the desktop app.

## 2027-01-02 - The assistant is called Zuri (Windows)

- Changed: the assistant is shown as Zuri, and the built-in model as "Zuri - Local AI" (ledger/local_ai.py). A model already downloaded is renamed to zuri-local-ai.gguf on first start.
- Changed: the chat on the Zuri page scrolls at the window's edge.
- Other OS: no migrations, no new packages. Run `npm test` and `npm run build` in frontend. Rebuild the desktop app.

## 2027-01-02 - One stylesheet (Windows)

- Changed: all app styles are in frontend/src/app.css; tailwind.css and tokens.css are gone and unused rules left from the old layout were removed. No intended visual change.
- Other OS: no migrations, no new packages. Run `npm test` and `npm run build` in frontend. Rebuild the desktop app.

## 2027-01-02 - Faster, streamed assistant replies (Windows)

- Changed: answers from a connected model appear as they are written (POST /api/assistant/ask/ streams NDJSON when asked to).
- Changed: totals for the books and for attached spreadsheets and CSV files are worked out by the app and given to the model (ledger/ai.py, ledger/attachments.py). PDF and text files get no totals.
- Changed: the built-in model is sent 3 months, 2 earlier turns and at most 12,000 characters of an attached file.
- Other OS: no migrations, no new packages. Run `npm test` and `npm run build` in frontend. Rebuild the desktop app.

## 2027-01-02 - Built-in AI model (Windows)

- Added: the installed app carries the llama.cpp engine; an admin downloads Qwen3.5 4B (2.7 GB) once from the Assistant page, and it then answers on this computer with no internet (ledger/local_ai.py, features/BuiltInModel.jsx, GET/POST/PUT/DELETE /api/assistant/builtin/). The engine starts with the app, stops after 10 minutes without a question (next question restarts it), and ends with the app.
- Running from the project folder: `python desktop/build.py engine` fetches the engine.
- Other OS: no migrations, no new packages. Run `npm test` and `npm run build` in frontend. The engine download in desktop/build.py is Windows only.
- Windows: server and screen tests pass; download (resumed), answers and shutdown tried with the real model; installer built (167 MB), not installed over the existing copy.

## 2027-01-01 - Lower message box on the Assistant page (Windows)

- Changed: the message box sits near the bottom of the window (features/Assistant.jsx).
- Other OS: no migrations, no new packages. Run `npm run build` in frontend. Rebuild the desktop app.

## 2027-01-01 - AI model card shadow (Windows)

- Fixed: the AI model card's shadow was cut off into a grey band. While the settings are open they now take the conversation's place (features/Assistant.jsx).
- Other OS: no migrations, no new packages. Run `npm run build` in frontend. Rebuild the desktop app.

## 2027-01-01 - Files and agent prompts in the assistant (Windows)

- Added: attach an Excel, CSV, PDF or text file to a question; its text goes to the connected model and is not saved (ledger/attachments.py, features/assistantChat.jsx).
- Added: the assistant writes prompts for other agents, each in a box with a Copy button.
- Other OS: no migrations, no new packages. Run `npm test` and `npm run build` in frontend. Rebuild the desktop app.

## 2027-01-01 - Prompt optimiser in the assistant (Windows)

- Added: a wand button in the message box rewrites what was typed into a clearer request, with Undo (features/assistantChat.jsx, POST /api/assistant/improve/). Needs a connected AI model; only the typed text is sent.
- Fixed: on a phone, Clear chat was hidden behind the light/dark button.
- Other OS: no migrations, no new packages. Run `npm test` and `npm run build` in frontend. Rebuild the desktop app.

## 2027-01-01 - Zuri-style composer and floating chat (Windows)

- Changed: the Assistant page is now a greeting, the conversation and a rounded message box; quick questions moved under its + button and the model settings open from the model name (features/assistantChat.jsx).
- Added: a floating chat on every other screen (components/FloatingAssistant.jsx). A change saved there reloads the page underneath.
- Other OS: no migrations, no new packages. Run `npm test` and `npm run build` in frontend. Rebuild the desktop app.

## 2027-01-01 - Overview notices on single lines (Windows)

- Changed: the payday figure and a lone reminder each take one line, and the two short notices share a row (frontend/src/pages/Dashboard.jsx, features/reminders.jsx).
- Other OS: no migrations, no new packages. Run `npm test` and `npm run build` in frontend. Rebuild the desktop app.

## 2027-01-01 - Tighter Overview page (Windows)

- Changed: notices are single rows, cards take the height of their contents, the account cards and Last month lay figures side by side, dials are smaller, and a negative amount kept shows in red (frontend/src/pages/Dashboard.jsx).
- Other OS: no migrations, no new packages. Run `npm test` and `npm run build` in frontend. Rebuild the desktop app.

## 2027-01-01 - Assistant screen clears its starting aids during a chat (Windows)

- Changed: the quick-question buttons and the AI model card show only before a chat starts. Admins get an AI model button beside Clear chat to reopen the card.
- Other OS: no migrations, no new packages. Run `npm test` and `npm run build` in frontend. Rebuild the desktop app.

## 2027-01-01 - The assistant can fill in changes for you to check (Windows)

- Added: with an AI model connected, the Assistant can suggest adding, changing or deleting entries, bills, regular income, budgets, pots and accounts (ledger/assistant_actions.py). Each suggestion is an editable form; nothing is saved until Save or Delete is pressed, through the usual endpoints.
- Changed: the model is now sent the names and amounts of bills, income, budgets, pots and accounts. Individual entries are still not sent. Marking an already paid bill as paid no longer toggles it back.
- Other OS: no migrations, no new packages. Run `python manage.py test accounts ledger`, then `npm test` and `npm run build` in frontend. Rebuild the desktop app.
- Windows: server and screen tests pass and the build succeeds; tried in a browser with a stand-in model, not a real one. The installed app has not been rebuilt.

## 2027-01-01 - HeroUI controls throughout and calmer light mode (Windows)

- Changed: links, buttons, dropdowns, the year ledger table, messages, the phone menu and "are you sure" pop-ups are now HeroUI components. Hidden file pickers and the hand-drawn charts stay.
- Changed: light mode is dimmer, and pop-ups dim the page instead of covering it with a white sheet.
- Other OS: no migrations, no new packages. Run `npm test` and `npm run build` in frontend. Rebuild the desktop app.
- Windows: 19 screen tests pass and the build succeeds; pages checked in a browser on a throwaway database. The installed app has not been rebuilt.

## 2027-01-01 - Connect an OpenAI-compatible model to the Assistant (Windows)

- Added: an admin can enter an address, model and key on the Assistant page (GET/PUT/DELETE /api/assistant/settings/, ledger/ai.py). Off by default; the built-in answers stay as the fallback.
- The key is stored in ai_settings.json in the data folder, not in the database, backups or git. Totals and names of bills and pots are sent, not single entries.
- Other OS: no migrations, no new packages. Run `python manage.py test accounts ledger`, then `npm test` and `npm run build` in frontend. Rebuild the desktop app.
- Windows: 225 back end and 19 screen tests pass; checked in a browser against a stand-in service, not a real one.

## 2027-01-01 - Upload PDF bank statements (Windows)

- Added: Import reads PDF statements (up to 10 MB, 60 pages) with the new package pypdf 7.4.2. Scans and password-protected files are refused with advice.
- Changed: an undated line is kept when the running balance proves it, and closing balance lines are left out (PDF and pasted text).
- This replaces the note below that PDF files are not read.
- Other OS: run `pip install -r requirements.txt` before starting the app, then `python manage.py test accounts ledger`. Rebuild the desktop app.
- Windows: 220 back end and 19 screen tests pass; a browser-made statement PDF was read in the app on a throwaway database. No real bank's PDF has been tried.

## 2027-01-01 - Audit fixes, PDF statement text, forecast, debts, renewals and more (Windows)

- Added: statement import reads any CSV (choose the columns once per bank), OFX, QFX, QIF and text copied from a PDF statement. PDF files themselves are not read (that needs a new package).
- Added: bills can be paid automatically, and old unpaid bills can be cleared together ("I have already paid these").
- Added: Forecast (/forecast), Debt payoff (/debts), Renewals (/renewals), Monthly summary (/summary, printable) and splitting a purchase across categories.
- Added: sign-out after 30 minutes left alone (Settings, Profile), and an optional recovery code for Forgot password.
- Added: desktop tray icon with "Keep running when closed" and "Start with Windows", and a bill pop-up while signed out.
- Changed: backups keep 14 days plus the first copy of each of the last 12 months, and include receipt photos.
- Changed: Home on a phone shows the essentials first. Reports compare part of a year with the same part of last year.
- Fixed: "today" follows the computer's clock, slow All entries, Income and Calendar pages, and the overlapping Currency label on Income.
- Other OS: copy db.sqlite3 first, run `python manage.py migrate` (accounts 0003, ledger 0017 to 0019), `python manage.py test accounts ledger`, then `npm test` and `npm run build` in frontend. No new packages. Rebuild the desktop app.
- Windows: 217 back end and 19 screen tests pass and the build succeeds; new screens checked in a browser on a throwaway database. The tray menu and start with Windows were not tried in an installed build.

## 2026-12-30 - Shorter menu, setup guide and ways back (Windows)

- Changed: the sidebar has 10 links; related pages are tabs inside them (components/nav.js, SectionTabs.jsx). All page addresses and hidden-page choices are unchanged.
- Changed: /setup is now a step by step guide to the whole app (pages/Setup.jsx, setupSteps.js), offered after sign-up with "Show me around".
- Added: a Back button, and "Back to setup guide" / "Back to Year close-out" after opening a page from those lists (components/BackLinks.jsx).
- Other OS: no migrations, no new packages. Run `npm test` and `npm run build` in frontend. The installed desktop app needs rebuilding to show this.
- Windows: 16 screen tests pass and the build succeeds; menu, guide and ways back checked in a browser on a throwaway database at desktop and phone widths.

## 2026-12-30 - Recover a password without email, new sign-in screens (Windows)

- Added: Forgot password now sets a new password on the computer running the app (GET/POST /api/auth/local-reset/). Other devices are refused and CSRF is enforced.
- Removed: the emailed-link reset (/api/auth/password-reset/, /reset/:uid/:token).
- Changed: sign-in, sign-up, invite and forgot-password share components/AuthLayout.jsx, with Show password and Confirm password.
- Changed: second design pass on those screens (one card size, inset blue panel with a sample payday card, eye icon on passwords).
- Changed: those screens use the app icon and navy with gold-bronze (.mm-auth in tailwind.css).
- Fixed: the money bag logo disappeared when two copies were on one page.
- Other OS: no migrations, no new packages. Run `python manage.py test`, then `npm test` and `npm run build` in frontend.
- Windows: 204 back end tests and 11 screen tests pass; reset and sign-in checked in a browser on a throwaway database.

## 2026-12-30 - Import ticks off bills and pay, budget warnings, payday on Home, who owes whom, receipts, bill pop-ups (Windows)

- Added: a bank import spots lines that pay a bill (same amount, matching name or within 5 days of the due date) or are regular pay (within 10%, name or date). Saving marks the bill paid instead of adding an entry, and saves pay as that month's received income. Undoing the import un-marks them. A re-imported statement flags those lines as duplicates.
- Added: nearly used (80%) and over budgets in Reminders on Home; the until-payday figure on Home.
- Added: Who owes whom page (/shared, GET /api/shared/). Spending can record who paid it personally (`paid_by`); costs split equally; settling up saves a `settlement` record.
- Added: receipts on entries (GET/POST/DELETE /api/transactions/<id>/receipt/, JPG, PNG, WebP or PDF up to 5 MB). Files live in DATA_DIR/media/receipts and are not inside the database backups.
- Added: the desktop app shows a pop-up for unpaid bills due today or tomorrow (checked hourly while open).
- Key files: ledger/data_io.py, ledger/insights.py, ledger/figures.py, ledger/receipts.py, ledger/api.py, ledger/serializers.py, config/settings.py (MEDIA_ROOT), desktop/main.js, frontend/src/pages/SharedCosts.jsx, Transactions.jsx, ImportExport.jsx, Dashboard.jsx, components/Shell.jsx.
- Other OS: copy db.sqlite3 first, run `python manage.py migrate` (ledger 0015 and 0016), `python manage.py test ledger accounts config`, then `npm test` and `npm run build` in frontend. No new packages.
- Windows: 200 back end tests and 9 screen tests pass; import matching, budget warning, payday on Home, who owes whom, receipts and the bill pop-up checked in a browser on a throwaway database.

## 2026-12-30 - Until payday, last month on Home, joint account default, safer restore (Windows)

- Added: Until payday page (/payday, GET /api/payday/): money left until the next pay day, using the joint account less its pots (or this month's income less spending when no joint account), minus unpaid bills due before pay day. Needs a pay day set on a regular income.
- Added: a Last month card on Home comparing last month with the month before (dashboard `month_review`).
- Changed: new entries pick the joint account when no account was chosen before; /api/account-balances/ rows now carry `joint`.
- Changed: restoring a backup asks for the password (`current_password`). Saved copies in the backups folder, including the one made before a reset, can be put back from Settings (POST /api/sync/restore-saved/), and the setup page offers "Undo the reset".
- Removed: the unused MockupGap page.
- Key files: ledger/figures.py, ledger/api.py, accounts/api.py, accounts/backups.py, frontend/src/pages/Payday.jsx, Dashboard.jsx, Settings.jsx, Onboarding.jsx, features/shared.jsx, Transactions.jsx.
- Other OS: no migrations, no new packages. Run `python manage.py test ledger accounts config`, then `npm test` and `npm run build` in frontend.
- Windows: 185 back end tests and 9 screen tests pass; payday, last month card, joint default, reset and undo checked in a browser on a throwaway database.

## 2026-12-30 - Set up again, reset household, change password link (Windows)

- Added: admins can open setup again from Settings (Household tab); it keeps what exists and only adds new pots. Admins can also reset the household: it needs the household name and their password, saves a copy as backups/before-reset-<time>.sqlite3, then deletes all figures but keeps the household, settings and people.
- Added: a Change password link in the sidebar and the phone More menu, which opens Settings at the password panel.
- Key files: accounts/api.py (HouseholdResetView, POST /api/household/reset/), accounts/backups.py (safety_copy), frontend/src/pages/Settings.jsx, Onboarding.jsx, components/Shell.jsx.
- Other OS: no migrations. Run `python manage.py test ledger accounts config`, then `npm test` and `npm run build` in frontend.
- Windows: 173 back end tests and 7 screen tests pass; setup again, reset and the password link checked in a browser on a throwaway database.

## 2026-12-30 - Joint account split, money fixes and phone access (Windows)

- Home shows total standing and the joint account separately. Pots can record which account holds them; one account can be marked joint.
- Fixed: safe to spend with pots, Transactions total, old unpaid bills dropping out of reminders, no password reset in the installed app.
- Added: phone access switch in Settings, one Money menu item with tabs, bill cards on phones, bank import category rules, import and backup prompts.
- Key files: ledger/figures.py, accounts/api.py, start.py, desktop/, frontend/src/.
- Other OS: copy db.sqlite3 first, run `python manage.py migrate` (ledger 0014), `python manage.py test ledger accounts config`, then `npm run build` in frontend. No new dependencies.
- Windows: tests and build pass.

## 2026-12-30 - Windows setup file (Windows)

- Added: `python desktop/build.py` builds desktop/release/MoneyMatters-Setup-1.0.0.exe, with its own Python inside. The installed app keeps its database and backups in %APPDATA%\MoneyMatters\data and uses port 8123.
- Changed: `MONEYMATTERS_DATA_DIR` moves the database and backups; unset, nothing changes. Fixed first-time setup in `Start desktop app.cmd`.
- Key files: desktop/build.py, desktop/main.js, desktop/package.json, config/settings.py, start.py.
- Other OS: run `python manage.py test`. The setup file is Windows only; `npm install` inside desktop/ for the new electron-builder package.
- Windows: tests pass; the packed app started and stopped cleanly on an empty data folder.

## 2026-12-29 - Desktop window (Windows)

- Added: an Electron window that starts the server, shows the app and stops the server on close. Double-click `Start desktop app.cmd`. It is not an installer: it runs from the project folder with `.venv`.
- Key files: desktop/main.js, start.py (`desktop` command, `MONEYMATTERS_PORT`).
- Other OS: `npm install --prefix desktop` (needs Node 22.12 or newer for Electron's download step), then `npm start --prefix desktop`. Not yet tried on Linux.
- Windows: launched, loaded and shut down cleanly on a throwaway database.

## 2026-12-29 - Year setup, monthly check-up, reminders, phone icon, screen tests (Windows)

- Added: Set up your year page (/setup); Monthly check-up page (/checkup); Reminders at the top of Home with overdue first and counts; home-screen icon and web manifest; screen tests (`npm test` in frontend).
- Fixed: the browser tab icon never loaded in the built app.
- Key files: frontend/src/pages/Setup.jsx, CheckUp.jsx, features/reminders.jsx, src/screens.test.jsx, config/views.py.
- Other OS: `npm install` (new development-only packages: vitest, jsdom, @testing-library/react and dom), `npm test`, `npm run build`, `python manage.py test`.
- Known: `npm audit` lists advisories in the test tools (development only; fixing them needs a newer Vite) and two in react-router that predate this change.
- Windows: tests and build pass.

## 2026-12-29 - Review fixes and on-page actions (Windows)

- Fixed: custom income names could not be saved; amounts with commas were refused; fees, project stages and mortgage payments never counted as spending; account balances did not move; Recurring bills showed one year only; matured T-bills stayed in totals; typed entries did not record who added them; one-month line chart errored.
- Added: account choice on entries, bills and income; account history and Set balance; shared category list; month and category filters; mark paid and arrived from Home and Calendar; import editing and undo; cancel invites; change own email; second backup folder from Settings; net worth history; page-by-page loading.
- Key files: ledger/linked.py, ledger/categories.py, ledger/figures.py, frontend/src/pages/.
- Other OS: copy db.sqlite3 first, run `python manage.py migrate` (ledger 0012), `python manage.py test`, then `npm run build` in frontend. No new dependencies.
- Windows: tests and build pass.

## 2026-12-29 - Ready for everyday use (Windows)

- Lock-down: test mode is off unless MONEYMATTERS_DEBUG=1; each computer makes its own secret key in `.moneymatters/secret_key` under the home folder (delete any old `.secret_key` in the project); only the first household can sign itself up; database download and restore work only on the computer running the app; sign-in attempts are limited; Forgot password now explains how to reset instead of offering a link.
- Added: `start.py` (run, phone, backup-folder, reset-password) with .cmd wrappers, a second backup copy in a chosen folder, and remembered categories on bank imports.
- Key files: start.py, config/settings.py, accounts/api.py, accounts/backups.py, ledger/data_io.py.
- Other OS: run `python manage.py test`, then `python start.py` (with the virtual environment active). Everyone is signed out once. No new dependencies or migrations.
- Windows: frontend build passes. Backend tests, start.py and phone access have not been run yet.

## 2026-12-29 - Money fixes and new planning features (Windows)

- Fixed: bill history, exchange rate entry, fee part payments, T-bill total, project amounts, year close-out lock, mortgage dial and current payment.
- Added: recurring income, budgets, transfers, mortgage payment log and rate changes, calendar and reminders, reports, net worth, CSV import and export, change history, daily database backups, single Settings page.
- Key files: ledger/, accounts/, frontend/src/pages/, frontend/src/components/Shell.jsx.
- Other OS: copy db.sqlite3 first, run `python manage.py migrate` (ledger 0010 and 0011), `python manage.py test`, then `npm run build` in frontend. No new dependencies.
- Windows: done.

## 2026-12-26 - Configure pot savings goals (Windows)

- Pots can store an optional target amount in household currency and target date. The Pots and goals screen can edit these and displays progress against the live balance.
- Other OS: apply ledger migration 0009, run backend tests and rebuild the frontend.

## 2026-12-26 - Compact display controls and challenge configuration (Windows)

- Shell.jsx and tailwind.css: saved display size from 85% to 120%, default 95%, and hover-only table scrollbars.
- Expenses.jsx: label recurring expense creation clearly and style the scrolling container.
- Transactions.jsx: compact entry fields and currency selection for expenses and transactions.
- FeatureScreens.jsx and ledger/api.py: configurable weekly challenge increment, persisted per participant with existing ticks protected in the interface.
- Other OS: run the frontend build and backend tests. No new migration is needed for the challenge configuration. Apply pending ledger migrations 0006 through 0008 if needed.

## 2026-12-26 - Live one-off Expenses page at /expenses

Frontend:
- New `LiveExpenses` screen (exported from `pages/Transactions.jsx`, routed at
  `/expenses` in `App.jsx`) built on the existing transaction API: a quick-add
  form with name, type (EXPENSE or POT_EXPENSE only), date, category, amount,
  currency, pot (required for pot kinds) and notes, plus a selected-month
  table with previous/next month navigation, a "This month" shortcut and
  client-side pagination (10 rows per screen).
- The month view fetches `?month=YYYY-MM&kind=EXPENSE` and
  `?month=YYYY-MM&kind=POT_EXPENSE` as two fully paginated lists (the kind
  filter takes one kind at a time) and merges them, newest first; a stale
  fetch can never overwrite a newer month's rows.
- Adding or editing an expense whose date falls in another month jumps the
  view to that month (and refetches); otherwise the row updates in place.
  Viewers keep read-only behaviour: no form, no edit or delete controls, but
  month navigation and filtering still work. Loading, empty ("No expenses
  recorded for <month>") and error states are all handled.
- The transaction entry form (both `/transactions` and `/expenses`) now has an
  optional Name field (max 80 chars) that round-trips through the API's new
  `name` field; the `/transactions` table gained a NAME column and search
  covers names too. `/bills` is unchanged: the recurring-expense screen
  (`pages/Expenses.jsx`) still owns it.
- Tables now tag their HeroUI wrapper with the existing `table-scroll` class,
  so their scrollbars are thin and transparent until hovered or focused in
  both live themes, matching the sidebar (`mm-scroll`). No new CSS or
  dependencies.

Action for the other OS: `npm run build` in frontend/.

## 2026-12-26 - Named one-off expenses: transaction name, month and kind filters

Backend:
- Transaction gains an optional `name` (max 80 chars, blank by default):
  migration 0008_transaction_name adds the column with an empty-string
  default, so every row recorded before it stays valid unchanged and the
  serializer simply omits it from older payloads' perspective. The name is
  free text; `category` remains the grouping key and no aggregation reads
  the new column, so month totals, dashboard figures and category sums
  still count each transaction exactly once.
- GET /api/transactions/ accepts optional `month=YYYY-MM` (and/or
  `year=YYYY`) and `kind=<one of the six kinds>` query parameters. The
  filters are applied to the queryset before pagination, so they hold on
  every page of a paginated list and stay scoped to the caller's household;
  invalid month, year or kind values return 400.
- ledger/tests.py: NamedExpenseTests covers name persistence and
  backwards compatibility, editing/clearing a name, household scoping and
  validation of the month/kind filters, the month filter holding across
  every page of a filtered list (51 matching rows span two pages at
  PAGE_SIZE 50; a page past the end is still a 404, as DRF pagination
  always reports), named expenses counting once in /api/ledger/ and
  /api/dashboard/, and viewers being read-only but able to filter.

Action for the other OS: run `python manage.py migrate ledger` then
`python -m pytest`.

## 2026-12-26 - Persist savings challenge ticks (Windows)

Backend and frontend:
- Added the `challenge` FeatureRecord kind, migration and strict payload
  validation for per-person weeks 1 through 52.
- Savings challenge ticks now load and persist through the shared feature
  record API; viewers remain read-only.

Action for the other OS: run `python -m pytest` and `npm run build`.

## 2026-12-26 - Refine feature screens to match mockup structure (Windows)

Frontend (React, frontend/):
- Refined the eight backend-blocked feature screens with mockup-like cards,
  tables, tabs, empty states and session-only interactions.
- Kept unsupported financial data honest and documented the live routes in
  `docs/MOCKUP_PARITY.md`.

Action for the other OS: run `npm run build`.

## 2026-12-26 - Match live dashboard layout to mockup (Windows)

Frontend (React, frontend/):
- Preserved the mockup's hero and gauge structure when the household has no
  ledger data, so empty states keep the same visual rhythm.
- Matched the desktop chart row and lower three-card row heights, and moved the
  live Coming up card into that lower row while keeping latest transactions below.

Action for the other OS: run `npm run build`.

## 2026-12-26 - Align live sidebar with mockup navigation (Windows)

Frontend (React, frontend/):
- Matched the live sidebar group names and ordering to the mockup: Overview,
  Plan, Wealth and System.
- Renamed Home and Year ledger, moved Mortgage into Wealth, added Set up wizard,
  and placed sign-out and collapse controls in one footer row.

Action for the other OS: run `npm run build`.

## 2026-12-26 - Replace mockup gap routes with interactive feature screens (Windows)

Frontend (React, frontend/):
- Replaced the Assistant, Year close-out, Savings challenge, Accounts, T-Bills,
  Investments, Property and projects, and Fees placeholder routes with interactive
  HeroUI pages in `frontend/src/pages/FeatureScreens.jsx`.
- Kept unsupported feature data in page state only so sample values are not
  presented as real household records until their server models are available.
- Updated `frontend/src/App.jsx` to render the new pages.

Action for the other OS: run `npm run build`.

## 2026-12-25 - Match live sidebar icons to mockup (Windows)

Frontend (React, frontend/):
- Added the mockup's distinct SVG icons for bills, assistant, challenge,
  year close-out, accounts, T-Bills, investments, projects and fees.
- Updated Dashboard, Transactions, Money in, Expenses, Budgets and Pots icons
  to use the same shapes as the mockup.

Action for the other OS: run `npm run build`.

## 2026-12-25 - Mockup navigation parity and honest feature routes (Windows)

Frontend (React, frontend/):
- Added every signed-in screen from the mockup to the live sidebar and router.
- Recurring bills now has a direct `/bills` route backed by the existing recurring-expense manager.
- Added explicit pages for assistant, savings challenge, year close-out, accounts,
  T-Bills, investments, property/projects and fees. These pages explain the
  missing household-scoped backend instead of displaying mockup sample values.

Action for the other OS: run `npm run build`.

## 2026-12-25 - Money in, Budgets and Pots and goals pages; mockup parity audit

Frontend (React, frontend/):
- docs/MOCKUP_PARITY.md: audit table with one row per mockup SCREENS key,
  mapping each to an app route (or "missing") and the backend endpoint that
  could feed it, plus a list of screens that still need backend work
  (assistant, yearend, challenge, accounts, tbills, invest, projects, fees,
  pot goals, a dedicated budget model).
- New page /income (Money in): stats (this month, this year, entries,
  largest), month/year/all tabs, and an add form that records INCOME or
  REFUND transactions. Viewers see no actions.
- New page /budgets: budget bars per category from /api/dashboard/
  (read-only; limits are set on recurring expenses via Configuration) with
  a Heads up card for over-budget categories.
- New page /pots: pot cards with live balances, add money (records a pot
  refund or interest transaction) and remove; new pots take a name only,
  the API assigns colour and position. Goals and target dates await a
  backend change (see MOCKUP_PARITY.md).
- Routes /income, /budgets, /pots added in App.jsx behind RequireOnboarded;
  sidebar NAV lists Money in, Budgets and Pots and goals with new icons.

Tests/verification: cd frontend && npm run build exits 0; the three pages
verified signed in at :5173 with 0 console errors, in light and dark, with
scrollWidth 375 at 390px.

## 2026-12-15 - Transactions: clickable rows, reliable entry, Configuration page

Frontend (React, frontend/):
- Transactions: every row is clickable and opens an edit modal (PUT on
  /api/transactions/<id>/); a Delete button per row asks for confirmation
  (DELETE). Viewers see no actions.
- New-transaction entry hardened: the amount field is a text input with
  decimal parsing (a native number input silently yields "" on stray
  characters), and the Add/Save buttons stay disabled until category, a
  positive amount and (for pot kinds) a pot are all present.
- Transaction order is re-sorted client-side after every add/edit so
  income and expenses stay newest-first (same-day: latest entry on top),
  matching the API's -date, -id ordering.
- New Configuration page at /configuration (nav item added): pots can be
  added, renamed inline and deleted; recurring items have full add/edit/
  delete; an "Income types" section explains that categories are free
  text and a new category is created by typing it on a transaction.

Backend:
- ledger/tests.py: five new API tests covering list ordering, edit,
  delete, viewer refusal and cross-household protection.

Tests: python -m pytest - 38 passed; manage.py test accounts - 21 passed.
Frontend: npm run build clean; verified in browser at :8000.

## 2026-12-15 - HeroUI components, derived ledger, dashboard restyle

Frontend (React, frontend/):
- All dropdowns, selects, date fields and autocomplete controls now use
  HeroUI components (Select, DatePicker, Autocomplete, Input, Button) on
  every page; no hand-made selects or raw date inputs remain.
- The ledger is a derived view: ledger months, savings and category totals
  are aggregated server-side from recorded transactions (ledger/api.py
  month_totals + DashboardView + LedgerYearView). The stored LedgerMonth
  model was removed (migration ledger/0002). The Ledger page only reads.
- Dashboard: new gauge chart for "share of income kept" (replaces the
  kept/spent bar); donut ring slimmed; donut centre text shrinks
  automatically for long amounts so it cannot touch the ring.
- Bronze buttons now use white text in both themes (.btn in tokens.css and
  --heroui-primary-foreground in tailwind.css for dark mode).
- Dashboard wording cleaned up: "Record a transaction" CTA replaces the
  old "Enter figures" prompt; dev-facing "(Ledger)" phrasing removed.

Backend:
- accounts app: signup/signin/signout, profile, onboarding, invites,
  household member roles (Admin/Member/Viewer), password reset serializers.
- ledger app: pots, transactions, recurring expenses with month toggles,
  mortgage schedule with what-if mode, dashboard aggregation endpoint.

Tests: python -m pytest - 33 passed. Frontend: npm run build clean.

## 2026-12-15 - Sidebar collapse toggle moved to the page header

Frontend (React, frontend/):
- The collapse toggle button moved out of the sidebar footer (which now holds
  only sign-out) into a header row rendered at the top of the main content
  area, so it stays visible and clickable when the sidebar is a collapsed
  icon rail (components/Layout.jsx, tokens.css).
- Sidebar open/close now animates: width and padding transition over 0.25s,
  disabled under prefers-reduced-motion. Mobile (<720px) hides the header row
  with the toggle since the stacked layout has no rail.
- Verified in browser: collapse to 72px rail, expand back to 240px, state
  persists across reload via the mm-sidebar localStorage key; no console
  errors.

## 2026-12-15 - Demo data cleanup

- Deleted the account natboyosfamily2024@gmail.com and its "Boyo's Family"
  household so kinks can be worked out on the demo (e2e-owner@example.com)
  data.
## 2026-12-15 - African currencies, local user management and database sync

Backend:
- 19 African currencies added to the CURRENCIES catalog (ledger/fx.py):
  NGN, GHS, KES, ZAR, ETB, UGX, TZS, MAD, XOF, XAF, ZMW, MZN, MUR, BWP,
  NAD, DZD, TND, EGP, RWF. Every currency picker reads this list, so the
  Configuration and Settings dropdowns pick them up automatically.
- POST /api/members/ (admin only): create a person's account in the current
  household with a sign-in email and initial password set locally. No
  invite email is sent; the admin shares the credentials in person.
- PATCH /api/members/<id>/credentials/ (admin only): change another
  member's email and/or password locally. Sign-in keeps working because the
  sign-in endpoint already falls back to an email lookup.
- GET /api/sync/backup/ (admin only): downloads a consistent copy of the
  SQLite database file (sqlite3 online backup API).
- POST /api/sync/restore/ (admin only): replaces the local database with an
  uploaded backup file after validating it; a timestamped copy of the
  previous file is kept as a safety net. This is the two-computer sync:
  download on one machine, restore on the other.

Frontend:
- Profile page (admin only): "People with access" card lists household
  members, with "Add a person" (create account) and per-member "Reset
  credentials" forms. "Sync this computer" card has "Download a backup"
  and "Restore a backup".
- api.js helper now passes FormData through unchanged (multipart upload for
  restore) instead of JSON-encoding every body.

Tests: 15 new API tests (member create, credentials change, backup,
restore) including refused cases for non-admin users, plus a test that the
currency list contains the African codes. Full suite: 65 tests passing.

## 2026-12-25 - Redesign mockup (Windows)

Static clickable prototype at static/mockups/redesign.html, styled by a
body.v2 section at the end of static/mockups/tokens.css. No build needed.
