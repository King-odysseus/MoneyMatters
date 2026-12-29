# MoneyMatters UI and Feature Roadmap

## Current UI state

Verified against the code on the current milestone (core models in `accounts`):

- The project is a Django 5.2 backend with exactly one custom app installed: `accounts` (see `INSTALLED_APPS` in `config/settings.py`). There are no other project apps yet.
- `CurrentHouseholdMiddleware` (`accounts/middleware.py`) runs on every request and sets `request.household` to the signed-in user's household, or `None` for anonymous users and users without a profile.
- Two models exist: `Household` (name, base currency, fiscal year start month) and `UserProfile` (link to the Django user and household, a descriptive role label, and an optional avatar).
- The only URL route is `/admin/` (Django admin), defined in `config/urls.py`. There is no application page for any user.
- There are no templates: no project-level `templates/` folder, no `accounts/templates/`, and the `TEMPLATES` setting has empty `DIRS`.
- There are no static files: no project-level `static/` folder, no `accounts/static/`, and `STATIC_URL` is declared but nothing uses it.
- There is no React scaffold yet: no `frontend/` folder, no `package.json`, and no Node or TypeScript files in the project's own code (the only JavaScript files under `.venv` belong to installed packages such as Django and DRF, not to this project).
- In short, the only interface in the application today is the Django admin site at `/admin/`.

## UI improvements

1. P0 [AUTH-01, AUTH-03] Build the sign-in, sign-up, and household onboarding pages first. There is currently no way for a new user to create an account or a household, so no other screen has users to show. These pages come before any dashboard.
2. P1 [docs/STATUS.md] Define the midnight-navy and bronze design tokens in one CSS variables file (for example a single `tokens.css`) so every later screen reuses the same colours, spacing, and type scale instead of inventing styles per page.
3. P1 [PRD section 7 Accessibility, PRD section 7 Responsiveness] Give every form visible labels, inline error messages, and keyboard focus styles. The PRD's Accessibility row requires WCAG 2.1 AA compliance (contrast, keyboard navigation, screen reader labels), and its Responsiveness row requires layouts that work on mobile, so forms must be usable and accessible on every screen size.
4. P1 [DASH-01, config/urls.py] Design the loading, empty, and error states for the dashboard KPI cards before building the dashboard screen; today the only URL is `/admin/`, so these states have no home yet and must be designed with the first real screen.
5. P2 [MAIN-05] Show negative pot values in red. Savings pots can go below zero when withdrawals exceed contributions, and the PRD requires this to be visible at a glance.
6. P2 [MAIN-09] Add year tabs for moving between fiscal years on ledger, expense, and dashboard screens. Without them, year-over-year comparison requires manual URL editing.

## Feature improvements

1. P0 [AUTH-05] UserProfile has a `descriptive_role` (Primary User, Secondary User, Joint) but no permission role. The Admin/Member/Viewer roles the PRD requires for access control do not exist yet; the descriptive label must not be reused for permissions.
2. P0 [AUTH-04] The invite flow does not exist. There is no model or view for an Admin-generated invite link that auto-joins a new user to the household.
3. P1 [config/settings.py] settings.py has no `MEDIA_ROOT` or `MEDIA_URL`, so `UserProfile.avatar` uploads would be stored and served incorrectly. Media handling must be configured before the avatar field is exposed in any UI.
4. P1 [AUTH-06] Household isolation has middleware tests (CurrentHouseholdMiddlewareTests) but no per-household query scoping in views yet. The middleware stamps `request.household`, but no viewsets exist that filter querysets by it; the scoping pattern must be established when the first API views are built.
5. P1 [AUTH-02] There is no user-facing sign-in or sign-out page yet (Django admin's own login at `/admin/login/` already exists and was used to verify the models), so every authenticated feature has no entry point for normal users. Session login must precede the first API endpoints.
6. P2 [accounts/models.py] Household stores `base_currency` and `fiscal_year_start_month`, but nothing reads them. Wire both into calculations once the ledger exists so fiscal-year logic uses them instead of hardcoding January.
7. P1 [AUTH-08] No profile page exists. The PRD requires a page where a user edits their name, email, descriptive label (Primary User, Secondary User, Joint), and optional avatar; today UserProfile can only be edited through Django admin.
8. P2 [AUTH-07] No password reset flow exists. The PRD requires password reset via email, which depends on the email setup already deferred in the Not now section, so build it after sign-in and email exist.

## Suggested order

1. Build the first usable sign-in and household creation page on Django templates, so a real user can log in and own a household (AUTH-01 to AUTH-03).
2. Add the permission role (Admin, Member, Viewer) to UserProfile with a migration and tests, before any other role-dependent feature (AUTH-05).
3. Configure media handling and build the household settings screen, including avatar upload and member management (settings.py, AUTH-04 groundwork).
4. Scaffold the React frontend with the design tokens in one CSS variables file, and replace the template sign-in page with the React version only after the Django pages prove the flows work.
5. Build the dashboard API with household-scoped querysets and tests for the refused cases (another household's data returns nothing) (AUTH-06).
6. Build the ledger and recurring expense screens against that API, with year tabs and negative-value display (MAIN-05, MAIN-09).

## Not now

1. The React scaffold stays out of scope until the next milestone; the current milestone is the accounts models and middleware, and an unused frontend layer adds maintenance without value.
2. Crypto Holdings (P3) is deferred until the household actually holds crypto; it needs live prices and wallet metadata that no current requirement uses.
3. Email notifications and email verification are deferred until the sign-up flow exists; sending verification email to a system with no users to verify solves nothing.
4. Treasury Bill, Savings Challenge, and Business Accounts modules (P1) wait until the ledger is stable, because they all depend on pot and transaction data that does not exist yet.