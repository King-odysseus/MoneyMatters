# Updates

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
