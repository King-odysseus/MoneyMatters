"""API-level tests for the ledger endpoints: household scoping, the ledger
month upsert, the pot month grid, and the mortgage what-if maths.
"""
from datetime import date, timedelta
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APITestCase

from accounts.models import Household, UserProfile

from .models import ExchangeRate, FeatureRecord, Mortgage, Pot, Transaction

User = get_user_model()

PASSWORD = "Str0ng!Passw0rd#2026"


def make_household(role=UserProfile.Permission.ADMIN, username=None, email=None):
    username = username or f"ledger-user-{User.objects.count() + 1}"
    email = email or f"{username}@example.com"
    user = User.objects.create_user(username=username, email=email, password=PASSWORD)
    household = Household.objects.create(name="Ledger Household")
    profile = UserProfile.objects.create(
        user=user, household=household, full_name="Test User",
        permission_role=role,
    )
    return user, household, profile


class HouseholdScopingTests(APITestCase):
    def test_transaction_from_another_household_404s(self):
        admin, _household, _profile = make_household(username="owner")
        own = Transaction.objects.create(
            household=_household, date=date.today(), kind="EXPENSE",
            category="Food", amount=Decimal("10.00"),
        )
        _other_user, other_household, _other = make_household(username="intruder")
        foreign = Transaction.objects.create(
            household=other_household, date=date.today(), kind="EXPENSE",
            category="Food", amount=Decimal("99.00"),
        )

        self.client.force_login(admin)

        mine = self.client.get(f"/api/transactions/{own.id}/")
        theirs = self.client.get(f"/api/transactions/{foreign.id}/")

        self.assertEqual(mine.status_code, 200)
        self.assertEqual(theirs.status_code, 404)

    def test_pot_from_another_household_404s(self):
        admin, household, _profile = make_household(username="owner")
        own_pot = Pot.objects.create(household=household, name="Holiday", position=0)
        _other_user, other_household, _other = make_household(username="intruder")
        foreign_pot = Pot.objects.create(household=other_household, name="Car", position=0)

        self.client.force_login(admin)

        self.assertEqual(self.client.get(f"/api/pots/{own_pot.id}/").status_code, 200)
        self.assertEqual(self.client.get(f"/api/pots/{foreign_pot.id}/").status_code, 404)

    def test_cannot_create_a_transaction_for_another_household_pot(self):
        admin, household, _profile = make_household(username="owner")
        _other_user, other_household, _other = make_household(username="intruder")
        foreign_pot = Pot.objects.create(household=other_household, name="Car", position=0)

        self.client.force_login(admin)

        response = self.client.post("/api/transactions/", {
            "date": date.today().isoformat(),
            "kind": "EXPENSE",
            "category": "Food",
            "amount": "10.00",
            "pot": foreign_pot.id,
        })

        self.assertEqual(response.status_code, 400)


class DerivedLedgerTests(APITestCase):
    """The ledger has no rows of its own: months, savings and category totals
    are aggregated from transactions, so recording one updates everything."""

    def test_income_transaction_feeds_month_savings(self):
        admin, household, _profile = make_household()
        today = timezone.localdate()
        Transaction.objects.create(
            household=household, date=today, kind="INCOME",
            category="Salary", amount=Decimal("3000.00"),
        )
        Transaction.objects.create(
            household=household, date=today, kind="EXPENSE",
            category="Food", amount=Decimal("2000.00"),
        )
        self.client.force_login(admin)

        data = self.client.get("/api/ledger/", {"year": today.year}).json()
        row = next(m for m in data["months"] if m["number"] == today.month)

        self.assertEqual(row["entry"]["joint_income"], "3000.00")
        self.assertEqual(row["entry"]["expenses"], "2000.00")
        self.assertEqual(row["entry"]["savings"], "1000.00")

    def test_new_free_text_category_flows_into_dashboard(self):
        admin, household, _profile = make_household()
        today = timezone.localdate()
        Transaction.objects.create(
            household=household, date=today, kind="EXPENSE",
            category="Pickleball", amount=Decimal("42.50"),
        )
        self.client.force_login(admin)

        data = self.client.get("/api/dashboard/").json()
        categories = {c["category"]: c for c in data["categories"]}

        # A brand-new category needs no setup: it shows up with a fallback
        # colour and the month card counts the expense.
        self.assertIn("Pickleball", categories)
        self.assertEqual(categories["Pickleball"]["total"], "42.50")
        self.assertEqual(data["month"]["expenses"], "42.50")
        self.assertEqual(data["month"]["savings"], "-42.50")

    def test_recurring_expense_counts_unless_month_is_skipped(self):
        from .models import RecurringExpense
        admin, household, _profile = make_household()
        today = timezone.localdate()
        expense = RecurringExpense.objects.create(
            household=household, name="Rent", amount=Decimal("800.00"),
            category="Housing",
        )
        self.client.force_login(admin)

        data = self.client.get("/api/dashboard/").json()
        self.assertEqual(data["month"]["expenses"], "800.00")
        categories = {c["category"]: c for c in data["categories"]}
        self.assertEqual(categories["Housing"]["total"], "800.00")

        self.client.post(f"/api/recurring-expenses/{expense.id}/toggle/",
                         {"year": today.year, "month": today.month}, format="json")
        data = self.client.get("/api/dashboard/").json()
        self.assertIsNone(data["month"]["expenses"])

    def test_signed_out_ledger_requests_are_refused(self):
        admin, household, _profile = make_household()
        Transaction.objects.create(
            household=household, date=date.today(), kind="INCOME",
            category="Salary", amount=Decimal("10.00"),
        )

        self.assertEqual(self.client.get("/api/ledger/").status_code, 401)
        self.assertEqual(self.client.get("/api/dashboard/").status_code, 401)
        self.assertEqual(self.client.post("/api/transactions/", {
            "date": date.today().isoformat(), "kind": "INCOME",
            "category": "Salary", "amount": "10.00",
        }).status_code, 401)

    def test_ledger_does_not_leak_other_household_transactions(self):
        admin, _household, _profile = make_household(username="owner")
        _other_user, other_household, _other = make_household(username="intruder")
        Transaction.objects.create(
            household=other_household, date=date.today(), kind="INCOME",
            category="Salary", amount=Decimal("999.00"),
        )
        self.client.force_login(admin)

        data = self.client.get("/api/ledger/").json()
        entries = [m["entry"] for m in data["months"] if m["entry"]]

        self.assertEqual(entries, [])


class ExpenseToggleTests(APITestCase):
    def test_toggle_flips_a_month_and_back(self):
        from .models import RecurringExpense

        admin, _household, _profile = make_household()
        expense = RecurringExpense.objects.create(
            household=_household, name="Gas", amount=Decimal("80.00"),
            category="Bills",
        )
        self.client.force_login(admin)

        off = self.client.post(f"/api/recurring-expenses/{expense.id}/toggle/",
                               {"year": 2026, "month": 4})
        self.assertEqual(off.status_code, 200)
        expense.refresh_from_db()
        self.assertIn("2026-04", expense.skipped_months)

        on = self.client.post(f"/api/recurring-expenses/{expense.id}/toggle/",
                              {"year": 2026, "month": 4})
        expense.refresh_from_db()
        self.assertEqual(on.status_code, 200)
        self.assertNotIn("2026-04", expense.skipped_months)


class ExpensePaidAndAmountTests(APITestCase):
    def setUp(self):
        from .models import RecurringExpense

        self.admin, self.household, _profile = make_household()
        self.expense = RecurringExpense.objects.create(
            household=self.household, name="Gas", amount=Decimal("80.00"),
            category="Bills",
        )
        self.client.force_login(self.admin)
        self.base = f"/api/recurring-expenses/{self.expense.id}"

    def test_paid_flips_a_month_and_back(self):
        first = self.client.post(f"{self.base}/paid/", {"year": 2026, "month": 4})
        self.assertEqual(first.status_code, 200)
        self.assertEqual(first.json()["paid_months"], ["2026-04"])

        second = self.client.post(f"{self.base}/paid/", {"year": 2026, "month": 4})
        self.assertEqual(second.json()["paid_months"], [])

    def test_paid_rejects_a_bad_month(self):
        response = self.client.post(f"{self.base}/paid/", {"year": 2026, "month": 13})
        self.assertEqual(response.status_code, 400)

    def test_amount_sets_and_clears_a_month_override(self):
        set_ = self.client.post(f"{self.base}/amount/",
                                {"year": 2026, "month": 4, "amount": "95.5"})
        self.assertEqual(set_.status_code, 200)
        self.assertEqual(set_.json()["month_amounts"], {"2026-04": "95.50"})

        cleared = self.client.post(f"{self.base}/amount/",
                                   {"year": 2026, "month": 4, "amount": None}, format="json")
        self.assertEqual(cleared.json()["month_amounts"], {})

    def test_amount_rejects_junk_and_negative_values(self):
        for bad in ("abc", "-5", "NaN"):
            response = self.client.post(f"{self.base}/amount/",
                                        {"year": 2026, "month": 4, "amount": bad})
            self.assertEqual(response.status_code, 400, bad)

    def test_dashboard_uses_the_month_amount_and_lists_unpaid_only(self):
        today = date.today()
        self.client.post(f"{self.base}/amount/",
                         {"year": today.year, "month": today.month, "amount": "100"})

        data = self.client.get("/api/dashboard/").json()
        self.assertEqual(data["recurring_total"], "100.00")
        self.assertEqual([c["amount"] for c in data["coming_up"]], ["100.00"])

        self.client.post(f"{self.base}/paid/", {"year": today.year, "month": today.month})
        data = self.client.get("/api/dashboard/").json()
        self.assertEqual(data["coming_up"], [])


class MortgageTests(APITestCase):
    def make_mortgage_household(self):
        user, household, _profile = make_household()
        mortgage = Mortgage.objects.create(
            household=household,
            loan_amount=Decimal("200000.00"),
            start_date=date(2024, 1, 1),
            term_years=30,
            initial_rate=Decimal("4.500"),
            fixed_years=5,
            post_fixed_rate=Decimal("5.500"),
        )
        return user, mortgage

    def test_schedule_and_what_if(self):
        user, _mortgage = self.make_mortgage_household()
        self.client.force_login(user)

        base = self.client.get("/api/mortgage/schedule/").json()
        what_if = self.client.get(
            "/api/mortgage/schedule/", {"extra_monthly": "500"}).json()

        # 30 years of monthly payments.
        self.assertEqual(len(base["rows"]), 360)
        self.assertGreater(float(what_if["monthly_payment"]), 0)
        # Paying more each month must finish the loan sooner.
        self.assertLess(what_if["payoff_date"], base["payoff_date"])

    def test_saved_extra_monthly_is_used(self):
        user, mortgage = self.make_mortgage_household()
        self.client.force_login(user)
        base = self.client.get("/api/mortgage/schedule/").json()

        mortgage.extra_monthly = Decimal("500.00")
        mortgage.save()
        with_extra = self.client.get("/api/mortgage/schedule/").json()

        self.assertEqual(float(with_extra["monthly_payment"]),
                         float(base["monthly_payment"]) + 500)
        self.assertLess(with_extra["payoff_date"], base["payoff_date"])

    def test_payment_is_recalculated_after_the_fixed_period(self):
        from ledger.mortgage import build_schedule

        _user, mortgage = self.make_mortgage_household()
        schedule = build_schedule(mortgage)

        # The loan runs the full term and ends exactly paid off, not early.
        self.assertEqual(len(schedule.rows), 360)
        self.assertEqual(schedule.rows[-1].balance, Decimal("0.00"))
        # The higher post-fixed rate raises the payment.
        self.assertGreater(schedule.rows[60].payment, schedule.rows[59].payment)

    def test_current_balance_is_as_of_today(self):
        from ledger.mortgage import build_schedule

        _user, mortgage = self.make_mortgage_household()
        schedule = build_schedule(mortgage)

        self.assertLess(schedule.current_balance, mortgage.loan_amount)
        self.assertGreater(schedule.current_balance, Decimal("0"))

    def test_viewer_cannot_create_a_mortgage(self):
        _owner, _household, _profile = make_household(username="owner")
        viewer, _hh, _viewer_profile = make_household(username="viewer",
                                                      role=UserProfile.Permission.VIEWER)
        self.client.force_login(viewer)

        response = self.client.put("/api/mortgage/", {
            "loan_amount": "200000.00",
            "start_date": "2024-01-01",
            "term_years": 30,
            "initial_rate": "4.500",
            "fixed_years": 5,
            "post_fixed_rate": "5.500",
        })

        self.assertEqual(response.status_code, 403)

    def test_missing_mortgage_404s(self):
        admin, _household, _profile = make_household()
        self.client.force_login(admin)

        self.assertEqual(self.client.get("/api/mortgage/").status_code, 404)
        self.assertEqual(self.client.get("/api/mortgage/schedule/").status_code, 404)


class DashboardTests(APITestCase):
    def test_dashboard_computes_month_and_pots(self):
        user, household, _profile = make_household()
        today = timezone.localdate()
        pot = Pot.objects.create(household=household, name="Holiday", position=0)
        # The month card is derived from transactions: income minus expenses.
        Transaction.objects.create(
            household=household, date=today, kind="INCOME",
            category="Salary", amount=Decimal("3000.00"),
        )
        Transaction.objects.create(
            household=household, date=today, kind="EXPENSE",
            category="Housing", amount=Decimal("2000.00"),
        )
        Transaction.objects.create(
            household=household, pot=pot, date=today, kind="REFUND",
            category="Savings", amount=Decimal("150.00"),
        )
        self.client.force_login(user)

        data = self.client.get("/api/dashboard/").json()

        self.assertEqual(data["month"]["savings"], "1150.00")
        self.assertEqual(data["pots"][0]["name"], "Holiday")
        self.assertEqual(data["pots"][0]["balance"], "150.00")

class TransactionEditTests(APITestCase):
    """The Transactions page lets a member edit or delete any entry and
    shows the list newest-first (income included)."""

    def test_list_is_newest_first_with_latest_entry_on_top_within_a_day(self):
        user, household, _profile = make_household()
        today = timezone.localdate()
        older = Transaction.objects.create(
            household=household, date=today - timedelta(days=1),
            kind="INCOME", category="Salary", amount=Decimal("100.00"),
        )
        expense_today = Transaction.objects.create(
            household=household, date=today, kind="EXPENSE",
            category="Food", amount=Decimal("10.00"),
        )
        income_today = Transaction.objects.create(
            household=household, date=today, kind="INCOME",
            category="Pickleball", amount=Decimal("250.00"),
        )
        self.client.force_login(user)

        ids = [row["id"] for row in self.client.get("/api/transactions/").json()["results"]]

        # Newest date first; within the day the later entry (the income)
        # leads, so income never sorts above an older day.
        self.assertEqual(ids, [income_today.id, expense_today.id, older.id])

    def test_admin_can_update_a_transaction(self):
        user, household, _profile = make_household()
        tx = Transaction.objects.create(
            household=household, date=timezone.localdate(), kind="EXPENSE",
            category="Food", amount=Decimal("10.00"),
        )
        self.client.force_login(user)

        response = self.client.put(f"/api/transactions/{tx.id}/", {
            "date": timezone.localdate().isoformat(),
            "kind": "INCOME",
            "category": "Pickleball",
            "amount": "250.00",
            "notes": "corrected",
        }, format="json")

        tx.refresh_from_db()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(tx.kind, "INCOME")
        self.assertEqual(tx.amount, Decimal("250.00"))
        self.assertEqual(tx.notes, "corrected")

    def test_admin_can_delete_a_transaction(self):
        user, household, _profile = make_household()
        tx = Transaction.objects.create(
            household=household, date=timezone.localdate(), kind="EXPENSE",
            category="Food", amount=Decimal("10.00"),
        )
        self.client.force_login(user)

        response = self.client.delete(f"/api/transactions/{tx.id}/")

        self.assertEqual(response.status_code, 204)
        self.assertFalse(Transaction.objects.filter(id=tx.id).exists())

    def test_viewer_cannot_edit_or_delete(self):
        viewer, household, _profile = make_household(
            role=UserProfile.Permission.VIEWER, username="viewer")
        tx = Transaction.objects.create(
            household=household, date=timezone.localdate(), kind="EXPENSE",
            category="Food", amount=Decimal("10.00"),
        )
        self.client.force_login(viewer)

        put = self.client.put(f"/api/transactions/{tx.id}/", {
            "date": timezone.localdate().isoformat(),
            "kind": "INCOME", "category": "Salary", "amount": "1.00",
        }, format="json")
        delete = self.client.delete(f"/api/transactions/{tx.id}/")

        self.assertEqual(put.status_code, 403)
        self.assertEqual(delete.status_code, 403)
        self.assertTrue(Transaction.objects.filter(id=tx.id).exists())

    def test_cannot_update_a_transaction_from_another_household(self):
        user, household, _profile = make_household(username="owner")
        _other_user, other_household, _other = make_household(username="intruder")
        foreign = Transaction.objects.create(
            household=other_household, date=timezone.localdate(), kind="EXPENSE",
            category="Food", amount=Decimal("10.00"),
        )
        self.client.force_login(user)

        response = self.client.put(f"/api/transactions/{foreign.id}/", {
            "date": timezone.localdate().isoformat(),
            "kind": "INCOME", "category": "Salary", "amount": "1.00",
        }, format="json")

        self.assertEqual(response.status_code, 404)


class PotColorTests(APITestCase):
    """The Configuration page lets members pick a pot colour; only a
    valid #rrggbb hex may be stored, and VIEWERs may not write."""

    def test_pot_goal_is_saved_and_reported_with_balance(self):
        user, household, _profile = make_household()
        pot = Pot.objects.create(household=household, name="Holiday")
        self.client.force_login(user)
        response = self.client.patch(f"/api/pots/{pot.id}/", {
            "goal_amount": "1200.00", "goal_date": "2027-06-01",
        }, format="json")
        self.assertEqual(response.status_code, 200)
        result = self.client.get("/api/dashboard/").json()["pots"][0]
        self.assertEqual(result["goal_amount"], "1200.00")
        self.assertEqual(result["goal_date"], "2027-06-01")
        self.assertEqual(result["balance"], "0.00")
        self.assertEqual(self.client.patch(f"/api/pots/{pot.id}/", {
            "goal_amount": "-1.00",
        }, format="json").status_code, 400)

    def test_member_can_change_a_pot_colour(self):
        user, household, _profile = make_household(username="colour-owner")
        pot = Pot.objects.create(household=household, name="Holiday", position=0)
        self.client.force_login(user)

        response = self.client.patch(f"/api/pots/{pot.id}/", {"color": "#123abc"}, format="json")

        self.assertEqual(response.status_code, 200)
        pot.refresh_from_db()
        self.assertEqual(pot.color, "#123abc")

    def test_non_hex_colour_is_refused(self):
        user, household, _profile = make_household(username="colour-bad")
        pot = Pot.objects.create(household=household, name="Holiday", position=0)
        self.client.force_login(user)

        response = self.client.patch(f"/api/pots/{pot.id}/", {"color": "red"}, format="json")

        self.assertEqual(response.status_code, 400)
        pot.refresh_from_db()
        self.assertEqual(pot.color, Pot.PALETTE[0])

    def test_viewer_cannot_change_a_pot_colour(self):
        viewer, household, _profile = make_household(
            role=UserProfile.Permission.VIEWER, username="colour-viewer")
        pot = Pot.objects.create(household=household, name="Holiday", position=0)
        self.client.force_login(viewer)

        response = self.client.patch(f"/api/pots/{pot.id}/", {"color": "#123abc"}, format="json")

        self.assertEqual(response.status_code, 403)
        pot.refresh_from_db()
        self.assertEqual(pot.color, Pot.PALETTE[0])

    def test_cannot_recolour_another_household_pot(self):
        user, _household, _profile = make_household(username="colour-intruder-target")
        _other_user, other_household, _other = make_household(username="colour-intruder")
        foreign = Pot.objects.create(household=other_household, name="Car", position=0)
        self.client.force_login(user)

        response = self.client.patch(f"/api/pots/{foreign.id}/", {"color": "#123abc"}, format="json")

        self.assertEqual(response.status_code, 404)


class MultiCurrencyTests(APITestCase):
    """Money can be recorded in a foreign currency and is converted to the
    household's base currency with manually entered rates (no external API).
    The newest rate on or before a transaction's date always wins."""

    def setUp(self):
        self.user, self.household, _profile = make_household(username="fx-owner")
        self.client.force_login(self.user)

    def _add_rate(self, currency="USD", rate="1.25", on=None):
        return ExchangeRate.objects.create(
            household=self.household, currency=currency,
            date=on or timezone.localdate(), rate=Decimal(rate),
        )

    def _tx(self, kind="INCOME", amount="100.00", currency="USD", on=None, **kwargs):
        return Transaction.objects.create(
            household=self.household, date=on or timezone.localdate(),
            kind=kind, category="Salary", amount=Decimal(amount),
            currency=currency, **kwargs,
        )

    def test_foreign_income_converts_to_base_currency_on_dashboard(self):
        self._add_rate(rate="1.25")
        self._tx(kind="INCOME", amount="100.00", currency="USD")

        data = self.client.get("/api/dashboard/").json()

        today = timezone.localdate()
        self.assertEqual(data["currency"], "GBP")
        self.assertEqual(data["month"]["joint_income"], "125.00")

    def test_api_creates_foreign_currency_transaction_through_serializer(self):
        # Regression: _validate_currency once returned None, so DRF stored
        # None and the NOT NULL currency column raised a 500 on this POST.
        # The ORM-based tests above bypass the serializer and missed it.
        self._add_rate(rate="1.25")
        response = self.client.post("/api/transactions/", {
            "date": timezone.localdate().isoformat(),
            "kind": "EXPENSE", "category": "Food",
            "amount": "100.00", "currency": "USD",
        }, format="json")

        self.assertEqual(response.status_code, 201)
        saved = Transaction.objects.get(pk=response.json()["id"])
        self.assertEqual(saved.currency, "USD")

        data = self.client.get("/api/dashboard/").json()
        self.assertEqual(data["month"]["expenses"], "125.00")

    def test_transaction_in_currency_without_rate_is_refused(self):
        response = self.client.post("/api/transactions/", {
            "date": timezone.localdate().isoformat(),
            "kind": "EXPENSE", "category": "Food",
            "amount": "10.00", "currency": "EUR",
        }, format="json")

        self.assertEqual(response.status_code, 400)
        self.assertIn("currency", response.json())

    def test_newest_rate_on_or_before_the_date_wins(self):
        self._add_rate(rate="1.20", on=date.today().replace(month=1, day=1))
        self._add_rate(rate="1.30", on=date.today().replace(month=3, day=1))
        # February transaction: the March rate must not rewrite history.
        self._tx(on=date.today().replace(month=2, day=15), amount="100.00")

        ledger = self.client.get(f"/api/ledger/?year={date.today().year}").json()

        entry = next(m["entry"] for m in ledger["months"] if m["number"] == 2)
        self.assertEqual(entry["joint_income"], "120.00")

    def test_member_can_add_a_rate_and_viewer_cannot(self):
        created = self.client.post("/api/exchange-rates/", {
            "currency": "USD", "date": timezone.localdate().isoformat(),
            "rate": "1.25",
        }, format="json")
        self.assertEqual(created.status_code, 201)

        viewer, household, _profile = make_household(
            role=UserProfile.Permission.VIEWER, username="fx-viewer")
        self.client.force_login(viewer)
        refused = self.client.post("/api/exchange-rates/", {
            "currency": "USD", "date": timezone.localdate().isoformat(),
            "rate": "1.30",
        }, format="json")
        self.assertEqual(refused.status_code, 403)

    def test_cannot_manage_another_household_rate(self):
        _intruder, other_household, _other = make_household(username="fx-intruder")
        foreign_rate = ExchangeRate.objects.create(
            household=other_household, currency="USD",
            date=timezone.localdate(), rate=Decimal("1.25"),
        )

        response = self.client.delete(f"/api/exchange-rates/{foreign_rate.id}/")

        self.assertEqual(response.status_code, 404)

    def test_currencies_list_marks_the_base_currency(self):
        data = self.client.get("/api/currencies/").json()

        self.assertEqual(data["base_currency"], "GBP")
        codes = [c["code"] for c in data["currencies"]]
        self.assertIn("USD", codes)
        self.assertIn("GBP", codes)

    def test_currencies_include_african_codes(self):
        codes = [c["code"] for c in self.client.get("/api/currencies/").json()["currencies"]]
        for code in ["NGN", "GHS", "KES", "ZAR", "ETB", "UGX", "TZS", "MAD", "XOF", "XAF"]:
            self.assertIn(code, codes)


class OwnerNameTests(APITestCase):
    # Owner is now free text so the pickers can list real household member
    # names; the API must accept any name, not just legacy A/B/JOINT codes.
    def test_recurring_expense_accepts_a_member_name_as_owner(self):
        admin, _household, _profile = make_household(username="owner-name")
        self.client.force_login(admin)

        response = self.client.post(
            "/api/recurring-expenses/",
            {"name": "Gas", "amount": "10", "owner": "Ada Lovelace",
             "category": "Bills"},
        )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["owner"], "Ada Lovelace")


class FeatureRecordTests(APITestCase):
    """The feature screens persist through one kind-discriminated
    model: CRUD under /api/features/<kind>/, scoped to the caller's
    household, with the kind taken from the URL and never the body."""

    def test_feature_crud_for_account_project_and_fee(self):
        admin, household, _profile = make_household(username="feature-crud")
        self.client.force_login(admin)

        created = self.client.post("/api/features/account/", {
            "payload": {"name": "Current account", "side": "own", "amount": 2450},
            "household": 999,  # ignored: the household comes from the session
        }, format="json")
        self.assertEqual(created.status_code, 201)
        account_id = created.data["id"]
        record = FeatureRecord.objects.get(pk=account_id)
        self.assertEqual(record.household, household)
        self.assertEqual(record.kind, "account")
        self.assertEqual(record.created_by, admin)

        listed = self.client.get("/api/features/account/")
        self.assertEqual(listed.status_code, 200)
        self.assertEqual([r["id"] for r in listed.data], [account_id])

        patched = self.client.patch(f"/api/features/account/{account_id}/",
                                    {"payload": {"name": "Current account",
                                                 "side": "own", "amount": 2600}},
                                    format="json")
        self.assertEqual(patched.status_code, 200)
        self.assertEqual(patched.data["payload"]["amount"], 2600)

        project = self.client.post("/api/features/project/", {
            "payload": {"name": "Kitchen extension", "total": 18000, "stages": [
                {"label": "Deposit", "amount": 3600, "done": True},
                {"label": "Fit out", "amount": 5400, "done": False}]},
        }, format="json")
        self.assertEqual(project.status_code, 201)

        fee = self.client.post("/api/features/fee/", {
            "payload": {"child": "Natalie", "currency": "NGN", "total": 4750000,
                        "payments": [{"date": "2026-09-12", "amount": 1500000}]},
        }, format="json")
        self.assertEqual(fee.status_code, 201)

        deleted = self.client.delete(f"/api/features/project/{project.data['id']}/")
        self.assertEqual(deleted.status_code, 204)
        self.assertEqual(
            self.client.get("/api/features/project/").data, [])
        # The fee and the account survive; every kind lists only its own rows.
        self.assertEqual(len(self.client.get("/api/features/fee/").data), 1)

    def test_all_eight_kinds_are_accepted(self):
        admin, _household, _profile = make_household(username="all-kinds")
        self.client.force_login(admin)

        # challenge needs its own valid payload: a bare name is not enough.
        payloads = {"challenge": {"person": "You", "weeks": [1]}}
        for kind in ["assistant", "year-end", "account", "t-bill",
                     "investment", "project", "fee", "challenge"]:
            response = self.client.post(f"/api/features/{kind}/",
                                        {"payload": payloads.get(kind, {"name": "x"})},
                                        format="json")
            self.assertEqual(response.status_code, 201, kind)
            self.assertEqual(response.data["kind"], kind)

    def test_unknown_kind_is_rejected(self):
        admin, _household, _profile = make_household(username="unknown-kind")
        self.client.force_login(admin)

        self.assertEqual(
            self.client.get("/api/features/nonsense/").status_code, 400)
        self.assertEqual(
            self.client.post("/api/features/nonsense/", {"payload": {}},
                             format="json").status_code,
            400)
        self.assertEqual(
            self.client.get("/api/features/nonsense/summary/").status_code, 400)

    def test_records_never_cross_households(self):
        admin, household, _profile = make_household(username="scoped-owner")
        own = FeatureRecord.objects.create(
            household=household, kind="account",
            payload={"name": "Mine", "amount": 10}, created_by=admin)
        _other_user, other_household, _other = make_household(username="intruder")
        foreign = FeatureRecord.objects.create(
            household=other_household, kind="account",
            payload={"name": "Theirs", "amount": 99})

        self.client.force_login(admin)

        listed = [r["id"] for r in self.client.get("/api/features/account/").data]
        self.assertIn(own.id, listed)
        self.assertNotIn(foreign.id, listed)
        # The detail route 404s on a foreign id instead of leaking the record.
        self.assertEqual(
            self.client.delete(f"/api/features/account/{foreign.id}/").status_code,
            404)
        self.assertEqual(
            self.client.patch(f"/api/features/account/{foreign.id}/",
                              {"payload": {"name": "Hacked"}},
                              format="json").status_code, 404)
        # And the right record under the wrong kind 404s too.
        self.assertEqual(
            self.client.delete(f"/api/features/fee/{own.id}/").status_code, 404)

    def test_signed_out_is_refused(self):
        response = self.client.post("/api/features/account/",
                                    {"payload": {"name": "Anon"}},
                                    format="json")
        self.assertIn(response.status_code, (401, 403))
        self.assertEqual(FeatureRecord.objects.count(), 0)

    def test_payload_must_be_a_json_object(self):
        admin, _household, _profile = make_household(username="bad-payload")
        self.client.force_login(admin)

        bad = self.client.post("/api/features/account/", {"payload": "nope"})
        self.assertEqual(bad.status_code, 400)
        missing = self.client.post("/api/features/account/", {"name": "no payload"},
                                   format="json")
        self.assertEqual(missing.status_code, 400)

    def test_negative_money_is_rejected(self):
        admin, _household, _profile = make_household(username="negative-money")
        self.client.force_login(admin)

        account = self.client.post("/api/features/account/",
                                   {"payload": {"name": "Cash", "amount": -5}},
                                   format="json")
        self.assertEqual(account.status_code, 400)
        project = self.client.post("/api/features/project/",
                                   {"payload": {"name": "Build", "total": -100,
                                                "stages": [{"amount": -1}]}},
                                   format="json")
        self.assertEqual(project.status_code, 400)
        fee = self.client.post("/api/features/fee/",
                               {"payload": {"child": "Alex", "total": 100,
                                            "payments": [{"amount": -10}]}},
                               format="json")
        self.assertEqual(fee.status_code, 400)
        self.assertEqual(FeatureRecord.objects.count(), 0)

    def test_money_kind_needs_a_name(self):
        admin, _household, _profile = make_household(username="nameless")
        self.client.force_login(admin)

        response = self.client.post("/api/features/account/",
                                    {"payload": {"amount": 10}},
                                    format="json")
        self.assertEqual(response.status_code, 400)

    def test_summary_totals_are_household_scoped(self):
        admin, household, _profile = make_household(username="summary-owner")
        FeatureRecord.objects.create(
            household=household, kind="account",
            payload={"name": "Savings", "side": "own", "amount": 6200})
        FeatureRecord.objects.create(
            household=household, kind="account",
            payload={"name": "Credit card", "side": "owe", "amount": 640})
        _other_user, other_household, _other = make_household(username="summary-intruder")
        FeatureRecord.objects.create(
            household=other_household, kind="account",
            payload={"name": "Theirs", "side": "own", "amount": 999999})

        self.client.force_login(admin)
        data = self.client.get("/api/features/account/summary/").json()

        self.assertEqual(data["count"], 2)
        self.assertEqual(data["owned"], "6200.00")
        self.assertEqual(data["owed"], "640.00")

    def test_project_summary_sums_stages(self):
        admin, household, _profile = make_household(username="project-summary")
        FeatureRecord.objects.create(
            household=household, kind="project",
            payload={"name": "Kitchen", "total": 18000, "stages": [
                {"label": "Deposit", "amount": 3600, "done": True},
                {"label": "Fit out", "amount": 5400, "done": False}]})

        self.client.force_login(admin)
        data = self.client.get("/api/features/project/summary/").json()

        self.assertEqual(data["total"], "18000.00")
        self.assertEqual(data["planned"], "9000.00")
        self.assertEqual(data["paid"], "3600.00")


class ChallengeRecordTests(APITestCase):
    """The savings challenge stores one record per person: {"person": ...,
    "weeks": [...]}. The generic feature routes accept it, the payload is
    validated strictly at the boundary, and household scoping is unchanged."""

    def test_challenge_record_round_trip(self):
        admin, household, _profile = make_household(username="challenge-user")
        self.client.force_login(admin)

        created = self.client.post("/api/features/challenge/", {
            "payload": {"person": "You", "weeks": [1, 2, 3]},
            "household": 999,  # ignored: the household comes from the session
        }, format="json")
        self.assertEqual(created.status_code, 201)
        record = FeatureRecord.objects.get(pk=created.data["id"])
        self.assertEqual(record.household, household)
        self.assertEqual(record.kind, "challenge")
        self.assertEqual(record.payload, {"person": "You", "weeks": [1, 2, 3]})
        self.assertEqual(record.created_by, admin)

        # The page toggles a week in and PATCHes the whole week list back.
        patched = self.client.patch(f"/api/features/challenge/{record.id}/",
                                    {"payload": {"person": "You",
                                                 "weeks": [1, 2, 3, 4]}},
                                    format="json")
        self.assertEqual(patched.status_code, 200)
        self.assertEqual(patched.data["payload"]["weeks"], [1, 2, 3, 4])

        # Boundary weeks 1 and 52 are valid, and an empty list is too.
        edges = self.client.post("/api/features/challenge/", {
            "payload": {"person": "Household member", "weeks": [1, 52]},
        }, format="json")
        self.assertEqual(edges.status_code, 201)
        empty = self.client.post("/api/features/challenge/", {
            "payload": {"person": "Household member", "weeks": []},
        }, format="json")
        self.assertEqual(empty.status_code, 201)

        # The collection and summary endpoints accept challenge records.
        listed = self.client.get("/api/features/challenge/")
        self.assertEqual(listed.status_code, 200)
        self.assertEqual(len(listed.data), 3)
        summary = self.client.get("/api/features/challenge/summary/")
        self.assertEqual(summary.status_code, 200)
        self.assertEqual(summary.data["count"], 3)

    def test_invalid_challenge_payloads_are_rejected(self):
        admin, _household, _profile = make_household(username="challenge-invalid")
        self.client.force_login(admin)

        bad_payloads = [
            {"weeks": [1]},                    # missing person
            {"person": "", "weeks": [1]},      # empty person
            {"person": "   ", "weeks": [1]},   # whitespace-only person
            {"person": 42, "weeks": [1]},      # non-string person
            {"person": "You"},                 # missing weeks
            {"person": "You", "weeks": "1,2"},  # weeks not a list
            {"person": "You", "weeks": [0]},   # below range
            {"person": "You", "weeks": [53]},  # above range
            {"person": "You", "weeks": [1.5]},  # not a whole number
            {"person": "You", "weeks": ["1"]},  # string week
            {"person": "You", "weeks": [True]},  # bool is not a week
            {"person": "You", "weeks": [1, 1]},  # duplicates
        ]
        for payload in bad_payloads:
            response = self.client.post("/api/features/challenge/",
                                        {"payload": payload}, format="json")
            self.assertEqual(response.status_code, 400, payload)

        # A PATCH is held to the same rule, so stored data stays valid.
        valid = self.client.post("/api/features/challenge/",
                                 {"payload": {"person": "You", "weeks": [1]}},
                                 format="json")
        broken = self.client.patch(f"/api/features/challenge/{valid.data['id']}/",
                                   {"payload": {"person": "You", "weeks": [53]}},
                                   format="json")
        self.assertEqual(broken.status_code, 400)
        self.assertEqual(FeatureRecord.objects.count(), 1)

    def test_challenge_records_never_cross_households(self):
        admin, household, _profile = make_household(username="challenge-owner")
        own = FeatureRecord.objects.create(
            household=household, kind="challenge",
            payload={"person": "You", "weeks": [1, 2]})
        _other_user, other_household, _other = make_household(username="challenge-intruder")
        foreign = FeatureRecord.objects.create(
            household=other_household, kind="challenge",
            payload={"person": "You", "weeks": [52]})

        self.client.force_login(admin)

        listed = [r["id"] for r in self.client.get("/api/features/challenge/").data]
        self.assertIn(own.id, listed)
        self.assertNotIn(foreign.id, listed)
        # The detail route 404s on a foreign id instead of leaking the record.
        self.assertEqual(
            self.client.patch(f"/api/features/challenge/{foreign.id}/",
                              {"payload": {"person": "You", "weeks": [1]}},
                              format="json").status_code, 404)
        self.assertEqual(
            self.client.delete(f"/api/features/challenge/{foreign.id}/").status_code,
            404)
        # And the right record under the wrong kind 404s too.
        self.assertEqual(
            self.client.delete(f"/api/features/fee/{own.id}/").status_code, 404)


class AssistantTests(APITestCase):
    def test_ask_persists_the_turn_and_answers_deterministically(self):
        admin, household, _profile = make_household(username="assistant-user")
        self.client.force_login(admin)

        first = self.client.post("/api/assistant/ask/",
                                 {"question": "Where do I see this month's spending?"},
                                 format="json")
        second = self.client.post("/api/assistant/ask/",
                                  {"question": "Where do I see this month's spending?"},
                                  format="json")

        self.assertEqual(first.status_code, 201)
        self.assertTrue(first.data["answer"])
        # Same question, same answer: no external service, no randomness.
        self.assertEqual(second.data["answer"], first.data["answer"])
        stored = FeatureRecord.objects.filter(
            household=household, kind="assistant").order_by("id")
        self.assertEqual(stored.count(), 2)
        self.assertEqual(stored[0].payload["question"],
                         "Where do I see this month's spending?")
        self.assertEqual(stored[0].created_by, admin)
        # The turn shows up in the assistant collection like any record.
        listed = self.client.get("/api/features/assistant/").json()
        self.assertEqual(len(listed), 2)

    def test_empty_question_is_rejected(self):
        admin, _household, _profile = make_household(username="assistant-empty")
        self.client.force_login(admin)

        for question in ["", "   ", None]:
            response = self.client.post("/api/assistant/ask/", {"question": question},
                                        format="json")
            self.assertEqual(response.status_code, 400, question)
        missing = self.client.post("/api/assistant/ask/", {}, format="json")
        self.assertEqual(missing.status_code, 400)
        self.assertEqual(FeatureRecord.objects.count(), 0)

    def test_answer_does_not_depend_on_client_household_id(self):
        admin, household, _profile = make_household(username="assistant-scoped")
        _other_user, other_household, _other = make_household(username="assistant-intruder")
        self.client.force_login(admin)

        response = self.client.post("/api/assistant/ask/", {
            "question": "What can you help with?", "household": other_household.id},
            format="json")

        self.assertEqual(response.status_code, 201)
        record = FeatureRecord.objects.get(pk=response.data["id"])
        self.assertEqual(record.household, household)


class YearEndCloseTests(APITestCase):
    def test_close_persists_once_and_duplicate_is_rejected(self):
        admin, household, _profile = make_household(username="year-close")
        self.client.force_login(admin)

        closed = self.client.post("/api/year-end/close/", {
            "year": 2026, "carry": {"recurring_bills": True, "pot_balances": True}},
            format="json")
        self.assertEqual(closed.status_code, 201)
        self.assertEqual(closed.data["kind"], "year-end")

        again = self.client.post("/api/year-end/close/", {"year": 2026},
                                 format="json")
        self.assertEqual(again.status_code, 400)
        self.assertEqual(
            FeatureRecord.objects.filter(
                household=household, kind="year-end").count(), 1)

    def test_status_and_history(self):
        admin, _household, profile = make_household(username="year-history")
        self.client.force_login(admin)
        self.client.post("/api/year-end/close/",
                         {"year": 2025, "carry": {"recurring_bills": True}},
                         format="json")

        data = self.client.get("/api/year-end/2026/").json()
        self.assertFalse(data["closed"])
        self.assertEqual(data["last_closed_year"], 2025)
        self.assertEqual(data["carry_forward_from"], 2025)
        self.assertEqual(data["history"][0]["year"], 2025)
        self.assertEqual(data["history"][0]["closed_by"], profile.display_name)

        closed = self.client.get("/api/year-end/2025/").json()
        self.assertTrue(closed["closed"])
        self.assertEqual(closed["history"][0]["carry"], {"recurring_bills": True})

    def test_invalid_years_are_rejected(self):
        admin, _household, _profile = make_household(username="year-invalid")
        self.client.force_login(admin)

        for year in [0, 1899, 2101, "abc", None, True]:
            response = self.client.post("/api/year-end/close/", {"year": year},
                                        format="json")
            self.assertEqual(response.status_code, 400, year)
        bad_status = self.client.get("/api/year-end/1899/")
        self.assertEqual(bad_status.status_code, 400)
        self.assertEqual(FeatureRecord.objects.count(), 0)

    def test_close_carry_options_must_be_booleans(self):
        admin, _household, _profile = make_household(username="year-carry")
        self.client.force_login(admin)

        response = self.client.post("/api/year-end/close/",
                                    {"year": 2026, "carry": {"recurring_bills": "yes"}},
                                    format="json")
        self.assertEqual(response.status_code, 400)

    def test_close_is_household_scoped(self):
        admin, household, _profile = make_household(username="year-scoped-a")
        _other_user, other_household, _other = make_household(username="year-scoped-b")
        self.client.force_login(admin)
        self.client.post("/api/year-end/close/", {"year": 2026}, format="json")

        # A second household can close the same year: closes are per household.
        other = FeatureRecord.objects.create(
            household=other_household, kind="year-end", year=2026)
        self.assertIsNotNone(other.pk)
        self.assertEqual(
            FeatureRecord.objects.filter(household=household, kind="year-end").count(), 1)


class NamedExpenseTests(APITestCase):
    """Named one-off expenses: an optional `name` on any transaction, plus
    month and kind filters on the transaction list. A name is free text that
    changes nothing about the aggregations, which count each transaction
    exactly once whatever its name."""

    def _list(self, params=None):
        response = self.client.get("/api/transactions/", params)
        self.assertEqual(response.status_code, 200)
        return response.json()

    def test_name_is_optional_and_persists(self):
        admin, _household, _profile = make_household(username="named-basic")
        self.client.force_login(admin)

        named = self.client.post("/api/transactions/", {
            "date": timezone.localdate().isoformat(),
            "kind": "EXPENSE", "category": "Car",
            "amount": "120.00", "name": "Car service",
        }, format="json")
        unnamed = self.client.post("/api/transactions/", {
            "date": timezone.localdate().isoformat(),
            "kind": "EXPENSE", "category": "Food", "amount": "8.50",
        }, format="json")

        self.assertEqual(named.status_code, 201)
        self.assertEqual(named.data["name"], "Car service")
        self.assertEqual(unnamed.status_code, 201)
        # Rows recorded without a name (and every row that existed before the
        # column was added) stay valid with an empty name.
        self.assertEqual(unnamed.data["name"], "")
        self.assertEqual(Transaction.objects.get(pk=named.data["id"]).name,
                         "Car service")
        self.assertEqual(Transaction.objects.get(pk=unnamed.data["id"]).name, "")

    def test_name_can_be_edited_and_cleared(self):
        admin, household, _profile = make_household(username="named-edit")
        tx = Transaction.objects.create(
            household=household, date=timezone.localdate(), kind="EXPENSE",
            category="Car", amount=Decimal("120.00"), name="Car service",
        )
        self.client.force_login(admin)

        renamed = self.client.patch(f"/api/transactions/{tx.id}/",
                                    {"name": "MOT test"}, format="json")
        self.assertEqual(renamed.status_code, 200)
        self.assertEqual(renamed.data["name"], "MOT test")

        cleared = self.client.patch(f"/api/transactions/{tx.id}/",
                                    {"name": ""}, format="json")
        self.assertEqual(cleared.status_code, 200)
        tx.refresh_from_db()
        self.assertEqual(tx.name, "")

    def test_month_and_kind_filters_stay_household_scoped(self):
        admin, household, _profile = make_household(username="named-scope")
        _other_user, other_household, _other = make_household(username="named-intruder")
        today = timezone.localdate()
        other_month = (today.replace(day=1) - timedelta(days=1))  # previous month

        keep = Transaction.objects.create(
            household=household, date=today, kind="EXPENSE",
            category="Food", amount=Decimal("10.00"), name="Groceries")
        Transaction.objects.create(
            household=household, date=today, kind="INCOME",
            category="Salary", amount=Decimal("900.00"), name="Wages")
        Transaction.objects.create(
            household=household, date=other_month, kind="EXPENSE",
            category="Food", amount=Decimal("11.00"))
        # Same month and kind as the keep row, but a different household.
        Transaction.objects.create(
            household=other_household, date=today, kind="EXPENSE",
            category="Food", amount=Decimal("99.00"), name="Theirs")
        self.client.force_login(admin)

        data = self._list({"month": today.strftime("%Y-%m"), "kind": "EXPENSE"})
        ids = [row["id"] for row in data["results"]]

        # Only this household's matching rows: the foreign one never shows up.
        self.assertEqual(ids, [keep.id])
        self.assertEqual(self.client.get("/api/transactions/",
                                         {"kind": "nope"}).status_code, 400)
        self.assertEqual(self.client.get("/api/transactions/",
                                         {"month": "2026-13"}).status_code, 400)

    def test_month_filter_applies_to_every_page(self):
        admin, household, _profile = make_household(username="named-pages")
        today = timezone.localdate()
        other_month = (today.replace(day=1) - timedelta(days=1))
        # PAGE_SIZE is 50: fill a page of the unfiltered list with rows from
        # another month, and give the current month 51 rows so the filtered
        # list itself spans two pages.
        Transaction.objects.bulk_create([
            Transaction(household=household, date=other_month, kind="EXPENSE",
                        category="Food", amount=Decimal("1.00"), name=f"Old {i}")
            for i in range(55)
        ])
        wanted_ids = [tx.id for tx in Transaction.objects.bulk_create([
            Transaction(household=household, date=today, kind="EXPENSE",
                        category="Food", amount=Decimal("10.00"),
                        name=f"New {i}")
            for i in range(51)
        ])]
        self.client.force_login(admin)

        # The filter is applied to the queryset, not to a page, so every page
        # of the filtered month holds only this month's rows: 50 on page 1,
        # the 51st on page 2, and none of the 55 other-month rows anywhere.
        # (Ordering is -date, -id, so this month's rows come back newest first.)
        page1 = self._list({"month": today.strftime("%Y-%m")})
        page2 = self._list({"month": today.strftime("%Y-%m"), "page": 2})
        ids = [row["id"] for row in page1["results"] + page2["results"]]

        self.assertEqual(page1["count"], 51)
        # The next-page link keeps the month filter and steps to page 2.
        self.assertIn(f"month={today.strftime('%Y-%m')}", page1["next"])
        self.assertIn("page=2", page1["next"])
        self.assertEqual(len(page1["results"]), 50)
        self.assertEqual([row["id"] for row in page2["results"]], wanted_ids[:1])
        self.assertEqual(ids, list(reversed(wanted_ids)))
        # A page past the end is out of range, which the pagination reports
        # as a 404 - the same for filtered and unfiltered lists.
        self.assertEqual(
            self.client.get("/api/transactions/",
                            {"month": today.strftime("%Y-%m"), "page": 3}).status_code,
            404)
        # Unfiltered, every row is listed: 50 on page 1, 50 on page 2 and the
        # last 6 on page 3 (PAGE_SIZE 50), with no row repeated and none left
        # out - the filter is what changed above, not the page size.
        unfiltered = self._list()
        self.assertEqual(unfiltered["count"], 106)
        unfiltered["results"] += self._list({"page": 2})["results"]
        unfiltered["results"] += self._list({"page": 3})["results"]
        self.assertEqual(len(unfiltered["results"]), 106)
        self.assertEqual(len({row["id"] for row in unfiltered["results"]}), 106)

    def test_named_expense_counts_once_in_the_aggregates(self):
        admin, household, _profile = make_household(username="named-total")
        today = timezone.localdate()
        Transaction.objects.create(
            household=household, date=today, kind="INCOME",
            category="Salary", amount=Decimal("3000.00"))
        Transaction.objects.create(
            household=household, date=today, kind="EXPENSE", category="Car",
            amount=Decimal("120.00"), name="Car service")
        Transaction.objects.create(
            household=household, date=today, kind="EXPENSE", category="Food",
            amount=Decimal("80.00"))
        self.client.force_login(admin)

        data = self.client.get("/api/ledger/", {"year": today.year}).json()
        row = next(m for m in data["months"] if m["number"] == today.month)
        dashboard = self.client.get("/api/dashboard/").json()
        categories = {c["category"]: c for c in dashboard["categories"]}

        # A named expense is still one transaction: 120 + 80, not doubled.
        self.assertEqual(row["entry"]["expenses"], "200.00")
        self.assertEqual(row["entry"]["savings"], "2800.00")
        self.assertEqual(dashboard["month"]["expenses"], "200.00")
        self.assertEqual(categories["Car"]["total"], "120.00")
        self.assertEqual(categories["Food"]["total"], "80.00")

    def test_viewer_cannot_create_named_expenses_but_can_filter(self):
        viewer, household, _profile = make_household(
            role=UserProfile.Permission.VIEWER, username="named-viewer")
        Transaction.objects.create(
            household=household, date=timezone.localdate(), kind="EXPENSE",
            category="Car", amount=Decimal("120.00"), name="Car service")
        self.client.force_login(viewer)

        refused = self.client.post("/api/transactions/", {
            "date": timezone.localdate().isoformat(),
            "kind": "EXPENSE", "category": "Car",
            "amount": "45.00", "name": "Oil change",
        }, format="json")
        today = timezone.localdate()

        self.assertEqual(refused.status_code, 403)
        # Filtering is a read: viewers may do it.
        data = self._list({"month": today.strftime("%Y-%m"), "kind": "EXPENSE"})
        self.assertEqual(data["count"], 1)

