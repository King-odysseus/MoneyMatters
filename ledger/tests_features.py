"""Behaviour of the planning, wealth, history, import and insight endpoints.

"Today" is pinned so month arithmetic gives the same answers on any day.
"""
import json
import shutil
import tempfile
from pathlib import Path
from datetime import date
from decimal import Decimal
from unittest import mock

from django.conf import settings
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

from accounts.models import UserProfile

from .models import (Budget, ChangeLog, ExchangeRate, FeatureRecord, Mortgage,
                     MortgagePayment, Pot, RecurringExpense, RecurringIncome,
                     Transaction, Transfer)
from .tests import make_household

TODAY = date(2026, 6, 15)
# The model's start_date default holds the unpatched function.
REAL_TODAY = timezone.localdate()
from .mortgage import build_schedule
from accounts.models import Household
from django.test import TestCase


class MortgageSummaryTests(TestCase):
    """The home dial and monthly figure describe today, not the whole loan."""

    def test_repaid_share_and_current_payment(self):
        household = Household.objects.create(name="H")
        start = date(date.today().year - 3, 1, 1)
        mortgage = Mortgage.objects.create(
            household=household, loan_amount=Decimal("200000"), start_date=start,
            term_years=25, initial_rate=Decimal("2"), fixed_years=1,
            post_fixed_rate=Decimal("6"))
        schedule = build_schedule(mortgage)
        self.assertGreater(schedule.monthly_payment, schedule.rows[0].payment)
        self.assertLess(schedule.current_balance, mortgage.loan_amount)


class Base(APITestCase):
    def setUp(self):
        patcher = mock.patch.object(timezone, "localdate", return_value=TODAY)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.admin, self.household, self.profile = make_household(username="admin")
        self.client.force_login(self.admin)

    def post(self, url, data=None):
        return self.client.post(url, data or {}, format="json")

    def bill(self, **fields):
        values = {"household": self.household, "name": "Rent", "category": "Housing",
                  "amount": Decimal("100.00"), "start_date": date(2026, 1, 1)}
        values.update(fields)
        return RecurringExpense.objects.create(**values)

    def tx(self, **fields):
        values = {"household": self.household, "date": TODAY, "kind": "EXPENSE",
                  "category": "Food", "amount": Decimal("10.00")}
        values.update(fields)
        return Transaction.objects.create(**values)

    def account(self, amount, side="own", name="Bank"):
        return FeatureRecord.objects.create(
            household=self.household, kind="account",
            payload={"name": name, "side": side, "amount": amount})

    def month(self, year, number):
        data = self.client.get("/api/ledger/", {"year": year}).json()
        return next(m for m in data["months"] if m["number"] == number)

    def as_viewer(self):
        viewer, _hh, profile = make_household(
            username="viewer", role=UserProfile.Permission.VIEWER)
        profile.household = self.household
        profile.save()
        self.client.force_login(viewer)

    def as_stranger(self):
        stranger, _hh, _profile = make_household(username="stranger")
        self.client.force_login(stranger)


class RecurringBillTests(Base):
    def test_counts_only_between_start_and_end(self):
        self.bill(start_date=date(2026, 3, 1), end_date=date(2026, 4, 30))
        self.assertIsNone(self.month(2026, 2)["entry"])
        self.assertEqual(self.month(2026, 3)["entry"]["expenses"], "100.00")
        self.assertIsNone(self.month(2026, 5)["entry"])

    def test_quarterly_yearly_and_weekly(self):
        quarterly = self.bill(frequency="quarterly", start_date=date(2026, 2, 1))
        yearly = self.bill(frequency="yearly", start_date=date(2025, 4, 1))
        weekly = self.bill(frequency="weekly", start_date=date(2026, 6, 10))
        self.assertEqual([m for m in range(1, 13) if quarterly.active_in(2026, m)],
                         [2, 5, 8, 11])
        self.assertEqual([m for m in range(1, 13) if yearly.active_in(2026, m)], [4])
        # Wednesdays from the 10th: 10, 17, 24 June; July has five.
        self.assertEqual(weekly.amount_in(2026, 6), Decimal("300.00"))
        self.assertEqual(weekly.amount_in(2026, 7), Decimal("500.00"))
        weekly.month_amounts = {"2026-07": "42.00"}
        self.assertEqual(weekly.amount_in(2026, 7), Decimal("42.00"))

    def test_price_change_keeps_earlier_months(self):
        bill = self.bill()
        url = f"/api/recurring-expenses/{bill.id}/"
        self.client.patch(url, {"amount": "120"}, format="json")
        data = self.client.patch(url, {"amount": "130"}, format="json").json()
        self.assertEqual(data["amount_history"], {"2026-05": "100.00"})
        self.assertEqual(self.month(2026, 5)["entry"]["expenses"], "100.00")
        self.assertEqual(self.month(2026, 6)["entry"]["expenses"], "130.00")

    def test_delete_ends_a_bill_that_already_ran(self):
        old = self.bill()
        new = self.bill(start_date=date(2026, 6, 1))
        self.client.delete(f"/api/recurring-expenses/{old.id}/")
        self.client.delete(f"/api/recurring-expenses/{new.id}/")
        old.refresh_from_db()
        self.assertEqual(old.end_date, date(2026, 5, 31))
        self.assertFalse(RecurringExpense.objects.filter(pk=new.pk).exists())
        self.assertEqual(self.month(2026, 5)["entry"]["expenses"], "100.00")
        self.assertIsNone(self.month(2026, 6)["entry"])

    def test_new_bill_defaults_and_validation(self):
        data = self.post("/api/recurring-expenses/",
                         {"name": "Gym", "amount": "20", "category": "Health"}).json()
        self.assertEqual((data["start_date"], data["frequency"], data["due_day"],
                          data["end_date"]), (REAL_TODAY.isoformat(), "monthly", None, None))
        for bad in ({"due_day": 32}, {"end_date": "2020-01-01"}, {"frequency": "daily"},
                    {"start_date": "0001-01-01"}, {"skipped_months": "x"}):
            response = self.post("/api/recurring-expenses/",
                                 {"name": "Gym", "amount": "20", "category": "H", **bad})
            self.assertEqual(response.status_code, 400, bad)


class ExchangeRateTests(Base):
    def test_base_unsupported_and_duplicate_are_refused(self):
        rate = {"currency": "USD", "date": "2026-01-01", "rate": "0.8"}
        self.assertEqual(self.post("/api/exchange-rates/", rate).status_code, 201)
        self.assertEqual(self.post("/api/exchange-rates/", rate).status_code, 400)
        for code in ("GBP", "XYZ"):
            self.assertEqual(self.post("/api/exchange-rates/",
                                       {**rate, "currency": code}).status_code, 400)
        self.assertEqual(self.client.get("/api/exchange-rates/").json()["count"], 1)

    def test_base_change_needs_a_rate_then_restates_rates(self):
        self.tx(amount=Decimal("80.00"))
        refused = self.client.patch("/api/household/", {"base_currency": "EUR"},
                                    format="json")
        self.assertEqual(refused.status_code, 400)
        self.assertIn("EUR", refused.json()["detail"])

        for code, value in (("EUR", "0.8"), ("USD", "0.4")):
            self.post("/api/exchange-rates/",
                      {"currency": code, "date": "2026-01-01", "rate": value})
        changed = self.client.patch("/api/household/", {"base_currency": "EUR"},
                                    format="json")
        self.assertEqual(changed.status_code, 200)
        rates = {r.currency: r.rate for r in ExchangeRate.objects.all()}
        self.assertEqual(rates, {"GBP": Decimal("1.25"), "USD": Decimal("0.5")})
        self.assertEqual(self.month(2026, 6)["entry"]["expenses"], "100.00")


class FinancialYearTests(Base):
    def setUp(self):
        super().setUp()
        self.household.fiscal_year_start_month = 4
        self.household.save()

    def test_months_run_in_fiscal_order_with_opening_balance(self):
        self.tx(date=date(2026, 3, 10), kind="INCOME", amount=Decimal("500.00"))
        self.tx(date=date(2027, 2, 1), amount=Decimal("5.00"))
        data = self.client.get("/api/ledger/").json()
        self.assertEqual(data["year"], 2026)
        self.assertEqual([(m["year"], m["number"]) for m in data["months"]][::11],
                         [(2026, 4), (2027, 3)])
        self.assertEqual(data["months"][10]["entry"]["expenses"], "5.00")
        self.assertEqual(data["opening_balance"], "500.00")
        self.assertEqual(data["years"], [2026, 2025])

    def test_closed_year_refuses_writes_until_an_admin_reopens(self):
        old = self.tx(date=date(2026, 3, 10))
        current = self.tx()
        bill = self.bill(start_date=date(2025, 1, 1))
        self.post("/api/year-end/close/", {"year": 2025})
        new = {"date": "2026-03-01", "kind": "EXPENSE", "category": "F", "amount": "1"}
        attempts = [
            self.post("/api/transactions/", new),
            self.client.patch(f"/api/transactions/{old.id}/", {"amount": "2"}),
            self.client.patch(f"/api/transactions/{current.id}/", {"date": "2026-01-01"}),
            self.client.delete(f"/api/transactions/{old.id}/"),
        ] + [self.post(f"/api/recurring-expenses/{bill.id}/{action}/",
                       {"year": 2026, "month": 3, "amount": "1"})
             for action in ("toggle", "paid", "amount")]
        for response in attempts:
            self.assertEqual(response.status_code, 400)
            self.assertIn("detail", response.json())

        close = FeatureRecord.objects.get(kind="year-end")
        self.assertEqual(self.client.delete(
            f"/api/features/year-end/{close.id}/").status_code, 400)
        _member, _hh, profile = make_household(
            username="member", role=UserProfile.Permission.MEMBER)
        profile.household = self.household
        profile.save()
        self.client.force_login(_member)
        self.assertEqual(self.post("/api/year-end/2025/reopen/").status_code, 403)
        self.client.force_login(self.admin)
        self.assertEqual(self.post("/api/year-end/2025/reopen/").status_code, 200)
        self.assertEqual(self.post("/api/transactions/", new).status_code, 201)


class FeatureKindTests(Base):
    def test_tbill_total_uses_face_and_returns_are_summed(self):
        self.post("/api/features/t-bill/", {"payload": {"name": "A", "face": "1000"}})
        self.post("/api/features/return/",
                  {"payload": {"name": "ISA", "month": "2026-05", "amount": "12.5"}})
        self.assertEqual(self.client.get("/api/features/t-bill/summary/").json()["total"],
                         "1000.00")
        returns = self.client.get("/api/features/return/summary/").json()
        self.assertEqual((returns["count"], returns["total"]), (1, "12.50"))

    def test_bad_payloads_are_refused(self):
        for kind, payload in [
                ("return", {"name": "a", "month": "2026-13"}),
                ("account", {"name": "a", "side": "mine"}),
                ("investment", {"name": "a", "phase": "maybe"}),
                ("fee", {"child": "a", "due_date": "soon"}),
                ("project", {"name": "a", "stages": [{"amount": 1, "due_date": "x"}]}),
                ("challenge", {"person": "a", "weeks": [], "year": "2026"})]:
            response = self.post(f"/api/features/{kind}/", {"payload": payload})
            self.assertEqual(response.status_code, 400, kind)


class BudgetTests(Base):
    def test_one_per_category_and_shown_on_dashboard(self):
        created = self.post("/api/budgets/", {"category": "Food", "amount": "200"})
        self.assertEqual(created.status_code, 201)
        self.assertEqual(created.json()["currency"], "GBP")
        self.assertEqual(self.post("/api/budgets/",
                                   {"category": "food", "amount": "1"}).status_code, 400)
        row = self.client.get("/api/dashboard/").json()["categories"][0]
        self.assertEqual((row["category"], row["total"], row["budget"]),
                         ("Food", "0.00", "200.00"))
        url = f"/api/budgets/{created.json()['id']}/"
        self.assertEqual(self.client.put(
            url, {"category": "Food", "amount": "250"}, format="json").status_code, 200)

        self.as_viewer()
        self.assertEqual(len(self.client.get("/api/budgets/").json()), 1)
        self.assertEqual(self.client.delete(url).status_code, 403)
        self.as_stranger()
        self.assertEqual(self.client.get("/api/budgets/").json(), [])
        self.assertEqual(self.client.delete(url).status_code, 404)


class DashboardTests(Base):
    def test_safe_to_spend_unpaid_and_due_dates(self):
        self.tx(kind="INCOME", amount=Decimal("1000.00"))
        self.tx(amount=Decimal("50.00"))
        self.bill(due_day=20)
        self.bill(name="Water", amount=Decimal("30.00"), paid_months=["2026-06"])
        data = self.client.get("/api/dashboard/").json()
        self.assertEqual(data["month"]["unpaid_bills"], "100.00")
        self.assertEqual(data["month"]["safe_to_spend"], "820.00")
        self.assertEqual(data["coming_up"][0]["due_date"], "2026-06-20")
        self.assertEqual([e["title"] for e in data["reminders"] if e["status"] == "due"],
                         ["Rent"])


class RecurringIncomeTests(Base):
    def test_received_creates_and_removes_the_income(self):
        source = self.post("/api/recurring-income/", {
            "name": "Pay", "amount": "2000", "due_day": 28,
            "start_date": "2026-01-01"}).json()
        url = f"/api/recurring-income/{source['id']}/received/"
        self.assertIsNone(self.month(2026, 6)["entry"])

        data = self.post(url, {"year": 2026, "month": 6, "amount": "2100"}).json()
        self.assertEqual(data["received_months"], ["2026-06"])
        income = Transaction.objects.get()
        self.assertEqual((income.date, income.amount, income.kind),
                         (date(2026, 6, 28), Decimal("2100.00"), "INCOME"))

        data = self.post(url, {"year": 2026, "month": 6}).json()
        self.assertEqual(data["received_months"], [])
        self.assertFalse(Transaction.objects.exists())

    def test_deleting_the_transaction_unmarks_and_bad_input_is_refused(self):
        source = RecurringIncome.objects.create(
            household=self.household, name="Pay", amount=Decimal("10.00"),
            start_date=date(2026, 3, 1))
        url = f"/api/recurring-income/{source.id}/received/"
        self.post(url, {"year": 2026, "month": 4})
        Transaction.objects.get().delete()
        self.assertEqual(
            self.client.get("/api/recurring-income/").json()[0]["received_months"], [])
        self.assertEqual(self.post(url, {"year": 2026, "month": 2}).status_code, 400)
        self.assertEqual(self.post(url, {"year": 2026, "month": 4,
                                         "amount": "-1"}).status_code, 400)
        self.as_viewer()
        self.assertEqual(self.post(url, {"year": 2026, "month": 4}).status_code, 403)
        self.as_stranger()
        self.assertEqual(self.post(url, {"year": 2026, "month": 4}).status_code, 404)


class TransferTests(Base):
    def test_moves_pot_and_account_balances_without_counting_as_money(self):
        pot = Pot.objects.create(household=self.household, name="Holiday")
        bank, loan = self.account(500), self.account(300, "owe", "Loan")

        def move(amount, source, target):
            return self.post("/api/transfers/", {
                "date": "2026-06-01", "amount": amount, "from_type": source[0],
                "from_id": source[1], "to_type": target[0], "to_id": target[1]})

        created = move("100", ("account", bank.id), ("pot", pot.id))
        self.assertEqual(created.status_code, 201)
        self.assertEqual((created.json()["from_name"], created.json()["to_name"]),
                         ("Bank", "Holiday"))
        move("50", ("main", None), ("account", loan.id))

        balances = {r["name"]: r["balance"]
                    for r in self.client.get("/api/account-balances/").json()}
        self.assertEqual(balances, {"Bank": "400.00", "Loan": "250.00"})
        self.assertEqual(self.client.get("/api/dashboard/").json()["pots"][0]["balance"],
                         "100.00")
        summary = self.client.get("/api/features/account/summary/").json()
        self.assertEqual((summary["owned"], summary["owed"]), ("400.00", "250.00"))
        self.assertIsNone(self.month(2026, 6)["entry"])
        rows = self.client.get("/api/ledger/").json()["pot_rows"]
        self.assertEqual(rows, {f"{pot.id}:2026-06": "100.00"})

        self.assertEqual(move("0", ("main", None), ("pot", pot.id)).status_code, 400)
        self.assertEqual(move("1", ("pot", pot.id), ("pot", pot.id)).status_code, 400)
        url = f"/api/transfers/{created.json()['id']}/"
        self.assertEqual(self.client.patch(url, {}).status_code, 405)
        pot.delete()
        names = [t["to_name"] for t in self.client.get("/api/transfers/").json()]
        self.assertIn("Holiday", names)

        self.as_viewer()
        self.assertEqual(self.client.delete(url).status_code, 403)
        self.as_stranger()
        self.assertEqual(self.client.get("/api/transfers/").json(), [])
        self.assertEqual(self.client.delete(url).status_code, 404)
        self.assertEqual(move("1", ("main", None), ("account", bank.id)).status_code, 400)


class MortgageRecordTests(Base):
    def setUp(self):
        super().setUp()
        Mortgage.objects.create(
            household=self.household, loan_amount=Decimal("100000"),
            start_date=date(2026, 1, 1), term_years=25, initial_rate=Decimal("4"),
            fixed_years=2, post_fixed_rate=Decimal("6"))

    def test_rate_changes_and_missed_months(self):
        before = self.client.get("/api/mortgage/schedule/").json()
        self.assertEqual(before["missed_months"], [])
        change = self.post("/api/mortgage/rate-changes/",
                           {"effective_date": "2026-03-01", "rate": "5"})
        self.assertEqual(change.status_code, 201)
        for month in ("2026-02-05", "2026-04-05"):
            self.post("/api/mortgage/payments/", {"date": month, "amount": "500"})
        data = self.client.get("/api/mortgage/schedule/").json()
        rates = [float(data["rows"][i]["rate"]) for i in (1, 2, 24)]
        # The change applies from March; the later end of the fixed term wins.
        self.assertEqual(rates, [4.0, 5.0, 6.0])
        self.assertEqual(data["paid_logged"], "1000.00")
        self.assertEqual(data["missed_months"], ["2026-03", "2026-05"])

        url = f"/api/mortgage/rate-changes/{change.json()['id']}/"
        self.as_viewer()
        self.assertEqual(self.client.delete(url).status_code, 403)
        self.as_stranger()
        self.assertEqual(self.client.get("/api/mortgage/payments/").json(), [])
        self.assertEqual(self.client.delete(url).status_code, 404)


class HistoryTests(Base):
    def test_records_who_did_what(self):
        created = self.post("/api/budgets/", {"category": "Food", "amount": "200"}).json()
        url = f"/api/budgets/{created['id']}/"
        self.client.patch(url, {"amount": "250"}, format="json")
        self.client.patch(url, {"amount": "250.00"}, format="json")
        self.client.delete(url)
        data = self.client.get("/api/history/").json()
        self.assertEqual([r["action"] for r in data["results"]],
                         ["deleted", "changed", "created"])
        changed = data["results"][1]
        self.assertEqual(changed["changes"], {"amount": ["200.00", "250.00"]})
        self.assertEqual((changed["who"], changed["type"]), ("Test User", "budget"))
        self.assertEqual(sorted(data), ["count", "next", "previous", "results"])
        self.as_stranger()
        self.assertEqual(self.client.get("/api/history/").json()["count"], 0)

    def test_feature_payload_changes_and_no_log_outside_requests(self):
        record = self.account(5)
        self.assertEqual(ChangeLog.objects.count(), 0)
        self.client.patch(f"/api/features/account/{record.id}/",
                          {"payload": {"name": "Bank", "side": "own", "amount": 9}},
                          format="json")
        self.assertEqual(ChangeLog.objects.get().changes, {"amount": ["5", "9"]})


class ExportImportTests(Base):
    def upload(self, text):
        return self.client.post("/api/import/preview/", {
            "file": SimpleUploadedFile("bank.csv", text.encode())}, format="multipart")

    def test_export_neutralises_formulas_and_reimports(self):
        self.tx(name="=HYPERLINK(1)", notes="@x")
        response = self.client.get("/api/export/transactions.csv", {"year": 2026})
        self.assertIn("attachment", response["Content-Disposition"])
        text = response.content.decode("utf-8-sig")
        self.assertIn("'=HYPERLINK(1)", text)
        self.assertIn("'@x", text)
        row = self.upload(text).json()["rows"][0]
        self.assertEqual((row["name"], row["kind"], row["amount"], row["duplicate"]),
                         ("=HYPERLINK(1)", "EXPENSE", "10.00", True))
        ledger = self.client.get("/api/export/ledger.csv").content.decode("utf-8-sig")
        self.assertIn("June,2026,0.00,10.00,-10.00", ledger)
        self.assertEqual(self.client.get("/api/export/ledger.csv",
                                         {"year": "x"}).status_code, 400)

    def test_preview_reads_bank_columns_and_reports_errors(self):
        rows = self.upload(
            "Date,Details,Money In,Money Out\n"
            "01/06/2026,Pay,\"1,200.50\",\n2026-06-02,Shop,,12\nbad,X,1,\n"
            "2026-06-03,Nothing,,\n").json()["rows"]
        self.assertEqual([(r["line"], r["kind"], r["amount"]) for r in rows[:2]],
                         [(2, "INCOME", "1200.50"), (3, "EXPENSE", "12.00")])
        self.assertTrue(rows[2]["error"] and rows[3]["error"])
        self.assertFalse(Transaction.objects.exists())
        # Unknown column names are asked about rather than refused.
        self.assertTrue(self.upload("a,b\n1,2\n").json()["needs_mapping"])
        self.assertEqual(self.upload("").status_code, 400)
        many = "date,name,amount\n" + "2026-06-01,a,1\n" * 2001
        self.assertEqual(self.upload(many).status_code, 400)

    def test_preview_remembers_the_category_for_a_payee(self):
        self.tx(name="Tesco Stores 3187", category="Food", date=date(2026, 5, 1))
        self.tx(name="TESCO STORES 9", category="Other", date=date(2026, 5, 20))
        _user, other_household, _profile = make_household(username="neighbour")
        Transaction.objects.create(
            household=other_household, name="Corner Shop", category="Fun",
            kind="EXPENSE", amount=Decimal("1"), date=date(2026, 5, 1))
        rows = self.upload(
            "date,name,amount,category\n"
            "2026-06-01,TESCO STORES 2041,-5,\n"
            "2026-06-02,Tesco Stores,-5,Home\n"
            "2026-06-03,Corner Shop,-5,\n"
            "2026-06-04,TESCO STORES 1,5,\n").json()["rows"]
        self.assertEqual([(r["category"], r["remembered"]) for r in rows],
                         [("Food", True), ("Home", False), ("Other", False), ("Other", False)])

    def test_commit_is_all_or_nothing(self):
        good = {"date": "2026-06-01", "name": "Shop", "amount": "5", "kind": "EXPENSE",
                "category": "Food"}
        bad = self.post("/api/import/commit/", {"rows": [good, {**good, "amount": "-1"}]})
        self.assertEqual(bad.status_code, 400)
        self.assertFalse(Transaction.objects.exists())
        done = self.post("/api/import/commit/", {"rows": [good, good]})
        self.assertEqual(done.json()["created"], 2)
        self.as_viewer()
        self.assertEqual(self.post("/api/import/commit/", {"rows": [good]}).status_code, 403)
        self.assertEqual(self.upload("date,name,amount\n").status_code, 403)
        self.as_stranger()
        text = self.client.get("/api/export/transactions.csv").content.decode("utf-8-sig")
        self.assertNotIn("Shop", text)


class InsightTests(Base):
    def setUp(self):
        super().setUp()
        self.bill(due_day=1)
        FeatureRecord.objects.create(household=self.household, kind="fee", payload={
            "child": "Ada", "total": 100, "due_date": "2026-06-18",
            "payments": [{"amount": 40}]})
        FeatureRecord.objects.create(household=self.household, kind="t-bill", payload={
            "name": "Bill", "face": 900, "maturity": "2026-07-01"})
        FeatureRecord.objects.create(household=self.household, kind="project", payload={
            "name": "Roof", "stages": [
                {"label": "Deposit", "amount": 5, "done": False, "due_date": "2026-01-01"}]})

    def test_calendar(self):
        events = self.client.get("/api/calendar/", {"from": "2026-06-01",
                                                    "days": 30}).json()["events"]
        self.assertEqual([(e["date"], e["type"], e["status"], e["amount"]) for e in events], [
            ("2026-06-01", "bill", "overdue", "100.00"),
            ("2026-06-18", "fee", "due", "60.00"),
        ])
        self.assertEqual(sorted(events[0]), ["amount", "currency", "date", "item_id", "link",
                                             "month", "status", "title", "type"])
        self.assertEqual(self.client.get("/api/calendar/", {"days": "0"}).status_code, 400)
        self.assertEqual(self.client.get("/api/calendar/", {"from": "x"}).status_code, 400)
        # An old unpaid stage stays in the reminders, and so does every unpaid bill.
        types = [e["type"] for e in self.client.get("/api/dashboard/").json()["reminders"]]
        self.assertEqual(types, ["bill", "project"] + ["bill"] * 5 + ["fee"])
        self.as_stranger()
        self.assertEqual(self.client.get("/api/calendar/").json()["events"], [])

    def test_reports_compare_with_the_year_before(self):
        self.tx(date=date(2025, 6, 2), kind="INCOME", amount=Decimal("70"))
        data = self.client.get("/api/reports/", {"year": 2026}).json()
        june = data["months"][5]
        self.assertEqual((june["expenses"], june["previous_income"]), ("100.00", "70.00"))
        self.assertEqual(data["categories"],
                         [{"category": "Housing", "total": "600.00", "previous": "0.00"}])
        self.assertEqual(data["people"],
                         [{"name": "Joint", "income": "0.00", "expenses": "600.00"}])

    def test_net_worth(self):
        self.account(1000)
        self.account(200, "owe", "Card")
        FeatureRecord.objects.create(household=self.household, kind="investment",
                                     payload={"name": "Fund", "amount": 50, "phase": "done"})
        FeatureRecord.objects.create(household=self.household, kind="investment",
                                     payload={"name": "Idea", "amount": 999, "phase": "idea"})
        data = self.client.get("/api/net-worth/").json()
        self.assertEqual((data["total_assets"], data["total_debts"], data["net"]),
                         ("1950.00", "200.00", "1750.00"))
        self.as_stranger()
        self.assertEqual(self.client.get("/api/net-worth/").json()["net"], "0.00")

    def test_assistant_answers_from_the_figures(self):
        Budget.objects.create(household=self.household, category="Housing",
                              amount=Decimal("500"))
        self.tx(kind="INCOME", amount=Decimal("1000"))
        for question, expected in [
                ("How much can I safely spend? safe to spend", "GBP 900.00"),
                ("What bills are due?", "Rent GBP 100.00"),
                ("How are my budgets?", "Housing GBP 100.00 of GBP 500.00"),
                ("What have I saved?", "saved GBP 900.00"),
                ("What is my net worth?", "net worth is GBP"),
                ("mortgage", "No mortgage"),
                ("pots", "No pots"),
                ("hello", "I can answer")]:
            answer = self.post("/api/assistant/ask/", {"question": question}).json()
            self.assertIn(expected, answer["answer"], question)


class LinkedMoneyTests(Base):
    """Fees, stages, mortgage payments and account-linked entries."""

    def balance(self):
        return self.client.get("/api/account-balances/").json()[0]["balance"]

    def fee(self, payments):
        return self.post("/api/features/fee/", {"payload": {
            "child": "Sam", "total": 100, "payments": payments}})

    def test_recorded_fee_payment_counts_once_and_follows_edits(self):
        bank = self.account(500)
        made = self.fee([{"amount": 40, "date": "2026-06-01", "record": True,
                          "account_id": bank.id}]).json()
        url = f"/api/features/fee/{made['id']}/"
        self.client.patch(url, {"payload": made["payload"]}, format="json")
        self.assertEqual(Transaction.objects.count(), 1)
        self.assertEqual(self.balance(), "460.00")
        made["payload"]["payments"][0]["amount"] = 50
        self.client.patch(url, {"payload": made["payload"]}, format="json")
        self.assertEqual(self.balance(), "450.00")
        self.client.delete(url)
        self.assertEqual(Transaction.objects.count(), 0)

    def test_unticked_payment_is_not_spending(self):
        self.fee([{"amount": 40, "date": "2026-06-01"}])
        self.assertEqual(Transaction.objects.count(), 0)

    def test_linked_entry_is_changed_only_on_its_page(self):
        self.fee([{"amount": 40, "date": "2026-06-01", "record": True}])
        tx = Transaction.objects.get()
        self.assertEqual(self.client.delete(f"/api/transactions/{tx.id}/").status_code, 400)

    def test_closed_year_refuses_and_saves_nothing(self):
        FeatureRecord.objects.create(household=self.household, kind="year-end",
                                     year=2025, payload={})
        response = self.fee([{"amount": 40, "date": "2025-06-01", "record": True}])
        self.assertEqual(response.status_code, 400)
        self.assertFalse(FeatureRecord.objects.filter(kind="fee").exists())

    def test_mortgage_payment_can_count_as_spending(self):
        made = self.post("/api/mortgage/payments/",
                         {"date": "2026-06-01", "amount": "900.00", "record": True}).json()
        self.assertTrue(made["recorded"])
        url = f"/api/mortgage/payments/{made['id']}/"
        self.client.patch(url, {"amount": "950.00"}, format="json")
        self.assertEqual(Transaction.objects.get().amount, Decimal("950.00"))
        self.client.delete(url)
        self.assertEqual(Transaction.objects.count(), 0)

    def test_entries_and_paid_bills_move_their_account(self):
        bank = self.account(1000)
        self.post("/api/transactions/", {"date": "2026-06-01", "kind": "INCOME",
                                         "category": "Salary", "amount": "200",
                                         "account_id": bank.id})
        bill = self.bill(account_id=bank.id)
        self.post(f"/api/recurring-expenses/{bill.id}/paid/", {"year": 2026, "month": 6})
        self.assertEqual(self.balance(), "1100.00")
        history = self.client.get(f"/api/account-balances/{bank.id}/history/").json()
        self.assertEqual(len(history), 2)

    def test_foreign_account_is_refused(self):
        response = self.post("/api/transactions/", {
            "date": "2026-06-01", "kind": "INCOME", "category": "Salary",
            "amount": "1", "account_id": 999})
        self.assertEqual(response.status_code, 400)

    def test_cashed_t_bill_leaves_net_worth_and_pays_the_account(self):
        bank = self.account(0)
        payload = {"name": "Bill", "face": 1000, "profit": 20}
        made = self.post("/api/features/t-bill/", {"payload": payload}).json()
        payload.update(cashed_on="2026-06-10", record=True, account_id=bank.id)
        self.client.patch(f"/api/features/t-bill/{made['id']}/", {"payload": payload},
                          format="json")
        self.assertEqual(self.balance(), "1020.00")
        self.assertEqual(self.client.get("/api/net-worth/").json()["total_assets"], "1020.00")


class OnPageActionTests(Base):
    def test_category_rename_moves_entries_and_budget(self):
        self.tx()
        Budget.objects.create(household=self.household, category="Food", amount=Decimal("50"))
        data = self.post("/api/categories/", {"action": "rename", "group": "expense",
                                              "name": "Food", "new_name": "Groceries"}).json()
        self.assertIn("Groceries", data["expense"])
        self.assertNotIn("Food", data["expense"])
        self.assertEqual(Transaction.objects.get().category, "Groceries")
        self.assertEqual(Budget.objects.get().category, "Groceries")

    def test_import_can_be_undone(self):
        done = self.post("/api/import/commit/", {"rows": [
            {"date": "2026-06-01", "name": "Shop", "amount": "5", "kind": "EXPENSE"}]}).json()
        self.assertEqual(self.client.delete(
            f"/api/import/batches/{done['batch']}/").status_code, 204)
        self.assertEqual(Transaction.objects.count(), 0)

    def test_changing_own_email_needs_the_password(self):
        response = self.client.patch("/api/me/profile/", {
            "email": "new@example.com", "current_password": "wrong"}, format="json")
        self.assertEqual(response.status_code, 400)

    def test_budget_summary_for_an_earlier_month(self):
        self.tx(date=date(2026, 5, 2))
        data = self.client.get("/api/budgets/summary/", {"month": "2026-05"}).json()
        self.assertEqual(data["categories"][0]["total"], "10.00")

    def test_a_typed_entry_records_who_added_it(self):
        self.post("/api/transactions/", {"date": "2026-06-01", "kind": "EXPENSE",
                                         "category": "Food", "amount": "1"})
        self.assertEqual(Transaction.objects.get().created_by, self.admin)

    def test_set_balance_correction_may_go_below_zero(self):
        self.post("/api/features/account/", {"payload": {
            "name": "Bank", "side": "own", "amount": 10, "adjust": -35}})
        rows = self.client.get("/api/account-balances/").json()
        self.assertEqual(rows[0]["balance"], "-25.00")


class PotMoneyAndJointAccountTests(Base):
    def setUp(self):
        super().setUp()
        self.pot = Pot.objects.create(household=self.household, name="Holiday")

    def make_account(self, **payload):
        response = self.post("/api/features/account/", {"payload": {
            "name": "Joint", "side": "own", "amount": 5000, **payload}})
        self.assertEqual(response.status_code, 201, response.data)
        return response.data["id"]

    def dashboard(self):
        return self.client.get("/api/dashboard/").json()

    def test_safe_to_spend_counts_pot_money_once(self):
        self.tx(kind="INCOME", category="Salary", amount=Decimal("3000"))
        self.tx(amount=Decimal("200"))
        self.bill(amount=Decimal("900"), start_date=TODAY.replace(day=1))
        self.tx(kind="POT_REFUND", pot=self.pot, amount=Decimal("1000"))
        self.tx(kind="POT_EXPENSE", pot=self.pot, amount=Decimal("400"))
        self.assertEqual(self.dashboard()["month"]["safe_to_spend"], "900.00")

    def test_pot_inside_the_joint_account_is_not_counted_twice(self):
        account = self.make_account(joint=True)
        self.pot.account_id = account
        self.pot.save()
        self.tx(kind="POT_REFUND", pot=self.pot, amount=Decimal("1000"), account_id=account)
        data = self.dashboard()
        self.assertEqual(data["joint_account"]["balance"], "5000.00")
        self.assertEqual(data["joint_account"]["in_pots"], "1000.00")
        self.assertEqual(data["joint_account"]["free"], "4000.00")
        self.assertEqual(data["standing"]["owned"], "5000.00")
        self.tx(kind="POT_EXPENSE", pot=self.pot, amount=Decimal("400"))
        data = self.dashboard()
        self.assertEqual(data["joint_account"]["balance"], "4600.00")
        self.assertEqual(data["joint_account"]["free"], "4000.00")

    def test_pot_kept_elsewhere_adds_to_the_total_only(self):
        self.make_account(joint=True)
        self.tx(kind="POT_REFUND", pot=self.pot, amount=Decimal("1000"))
        data = self.dashboard()
        self.assertEqual(data["joint_account"]["free"], "5000.00")
        self.assertEqual(data["standing"]["owned"], "6000.00")

    def test_only_one_account_is_joint_and_removing_it_frees_its_pots(self):
        first = self.make_account(joint=True)
        second = self.make_account(joint=True, name="Other")
        self.assertEqual(self.dashboard()["joint_account"]["id"], second)
        self.assertFalse(FeatureRecord.objects.get(pk=first).payload["joint"])
        self.client.patch(f"/api/pots/{self.pot.id}/", {"account_id": second}, format="json")
        self.client.delete(f"/api/features/account/{second}/")
        self.pot.refresh_from_db()
        self.assertIsNone(self.pot.account_id)
        self.assertIsNone(self.dashboard()["joint_account"])

    def test_old_unpaid_bills_stay_in_reminders(self):
        self.bill(start_date=date(TODAY.year, TODAY.month, 1).replace(month=1))
        overdue = [r for r in self.dashboard()["reminders"] if r["status"] == "overdue"]
        self.assertEqual(overdue[0]["month"], f"{TODAY.year}-01")


class ImportRuleTests(Base):
    def test_a_rule_sets_the_category_and_the_longest_match_wins(self):
        for match, category in (("tesco", "Food"), ("tesco petrol", "Car")):
            response = self.post("/api/features/import-rule/",
                                 {"payload": {"match": match, "category": category}})
            self.assertEqual(response.status_code, 201, response.data)
        upload = SimpleUploadedFile("bank.csv", (
            b"Date,Description,Amount\n2026-06-01,TESCO STORES 12,-5\n"
            b"2026-06-02,Tesco Petrol,-40\n"))
        rows = self.client.post("/api/import/preview/", {"file": upload},
                                format="multipart").json()["rows"]
        self.assertEqual([r["category"] for r in rows], ["Food", "Car"])
        self.assertFalse(self.client.get("/api/dashboard/").json()["imported_recently"])


class PaydayTests(Base):
    """Today is 15 June 2026 in these tests."""

    def income(self, due_day, **fields):
        return RecurringIncome.objects.create(
            household=self.household, name="Salary", amount=Decimal("3000"),
            due_day=due_day, start_date=date(2026, 1, 1), **fields)

    def joint(self, amount):
        response = self.post("/api/features/account/", {"payload": {
            "name": "Joint", "side": "own", "amount": amount, "joint": True}})
        self.assertEqual(response.status_code, 201, response.data)
        return response.data["id"]

    def payday(self):
        response = self.client.get("/api/payday/")
        self.assertEqual(response.status_code, 200)
        return response.json()

    def test_nothing_to_show_without_a_pay_day(self):
        self.assertEqual(self.payday(), {"payday": None})
        self.income(None)
        self.assertEqual(self.payday(), {"payday": None})

    def test_bills_due_before_pay_day_come_off_the_joint_account(self):
        self.income(25)
        account = self.joint(2000)
        self.bill(name="Rent", amount=Decimal("500"), due_day=20)
        self.bill(name="Water", amount=Decimal("30"), due_day=1)  # late, still unpaid
        self.bill(name="Gym", amount=Decimal("50"), due_day=28)  # after pay day
        self.bill(name="Phone", amount=Decimal("40"), due_day=18, paid_months=["2026-06"])
        other = self.post("/api/features/account/", {"payload": {
            "name": "Mine", "side": "own", "amount": 10}}).data["id"]
        self.bill(name="Car", amount=Decimal("90"), due_day=19, account_id=other)
        self.bill(name="TV", amount=Decimal("10"), due_day=17, account_id=account)
        # Earlier months were paid, so only June's own bills are owed.
        for bill in RecurringExpense.objects.all():
            bill.paid_months = sorted(set(bill.paid_months) | {f"2026-0{m}" for m in range(1, 6)})
            bill.save()

        data = self.payday()

        self.assertEqual(data["payday"], "2026-06-25")
        self.assertEqual(data["days"], 10)
        self.assertEqual(data["source"], "joint")
        self.assertEqual(data["account_name"], "Joint")
        self.assertEqual(data["start"], "2000.00")
        self.assertEqual([b["name"] for b in data["bills"]], ["Water", "TV", "Rent"])
        self.assertEqual(data["bills_total"], "540.00")
        self.assertEqual(data["left"], "1460.00")
        self.assertEqual(data["per_day"], "146.00")

    def test_pay_day_today_means_next_month_and_no_joint_uses_this_month(self):
        self.income(15)
        self.tx(kind="INCOME", category="Salary", amount=Decimal("1000"))
        self.tx(amount=Decimal("100"))

        data = self.payday()

        self.assertEqual(data["payday"], "2026-07-15")
        self.assertEqual(data["days"], 30)
        self.assertEqual(data["source"], "month")
        self.assertEqual(data["start"], "900.00")
        self.assertEqual(data["left"], "900.00")

    def test_soonest_income_wins_and_overspent_shares_nothing(self):
        self.income(28)
        self.income(20, end_date=date(2026, 5, 31))  # stopped, ignored
        RecurringIncome.objects.create(household=self.household, name="Bonus",
                                       amount=Decimal("1"), due_day=22,
                                       start_date=date(2026, 1, 1))
        self.joint(100)
        self.bill(amount=Decimal("300"), due_day=16, paid_months=[f"2026-0{m}" for m in range(1, 6)])

        data = self.payday()

        self.assertEqual((data["payday"], data["income_name"]), ("2026-06-22", "Bonus"))
        self.assertEqual(data["left"], "-200.00")
        self.assertEqual(data["per_day"], "0.00")


class MonthReviewTests(Base):
    def test_last_month_next_to_the_one_before(self):
        self.tx(kind="INCOME", category="Salary", amount=Decimal("3000"), date=date(2026, 5, 3))
        self.tx(amount=Decimal("400"), date=date(2026, 5, 9))
        self.tx(amount=Decimal("250"), date=date(2026, 4, 9))
        self.tx(amount=Decimal("999"), date=TODAY)  # this month is not in the review
        pot = Pot.objects.create(household=self.household, name="Holiday")
        for amount, source, target in ((Decimal("300"), "main", "pot"), (Decimal("50"), "pot", "main")):
            Transfer.objects.create(
                household=self.household, date=date(2026, 5, 20), amount=amount,
                from_type=source, from_id=pot.id if source == "pot" else None,
                to_type=target, to_id=pot.id if target == "pot" else None)

        review = self.client.get("/api/dashboard/").json()["month_review"]

        self.assertEqual(review["last"], {"year": 2026, "month": 5, "income": "3000.00",
                                          "expenses": "400.00", "savings": "2600.00",
                                          "into_pots": "250.00"})
        self.assertEqual(review["before"], {"year": 2026, "month": 4, "income": "0.00",
                                            "expenses": "250.00", "savings": "-250.00",
                                            "into_pots": "0.00"})


class AccountListTests(Base):
    def test_the_joint_account_is_marked_so_forms_can_pick_it(self):
        for payload in ({"name": "Joint", "side": "own", "amount": 1, "joint": True},
                        {"name": "Card", "side": "owe", "amount": 1}):
            self.post("/api/features/account/", {"payload": payload})
        rows = self.client.get("/api/account-balances/").json()
        self.assertEqual([(r["name"], r["joint"]) for r in rows], [("Joint", True), ("Card", False)])


class ImportMatchTests(Base):
    """Today is 15 June 2026. A statement line that pays a bill ticks it off
    instead of adding a second entry; one that is regular pay marks it received."""

    CSV = ("Date,Description,Amount\n"
           "2026-06-01,LANDLORD LTD 0042,-800.00\n"
           "2026-06-03,Netflix.com,-10.99\n"
           "2026-06-25,ACME PAYROLL,2950.00\n"
           "2026-06-04,Corner shop,-12.00\n")

    def setUp(self):
        super().setUp()
        self.rent = self.bill(name="Rent", amount=Decimal("800"), due_day=1)
        self.tv = self.bill(name="Netflix", amount=Decimal("10.99"), due_day=20)
        self.pay = RecurringIncome.objects.create(
            household=self.household, name="Acme salary", amount=Decimal("3000"),
            due_day=25, start_date=date(2026, 1, 1))

    def preview(self):
        response = self.client.post("/api/import/preview/", {
            "file": SimpleUploadedFile("bank.csv", self.CSV.encode())}, format="multipart")
        self.assertEqual(response.status_code, 200)
        return response.json()["rows"]

    def test_preview_matches_by_date_or_name_and_amount(self):
        matches = [row["match"] for row in self.preview()]
        self.assertEqual(matches, [
            {"type": "bill", "id": self.rent.id, "name": "Rent", "month": "2026-06"},
            {"type": "bill", "id": self.tv.id, "name": "Netflix", "month": "2026-06"},
            {"type": "income", "id": self.pay.id, "name": "Acme salary", "month": "2026-06"},
            None,
        ])

    def test_no_match_when_amount_differs_or_already_paid(self):
        self.rent.amount = Decimal("850")
        self.rent.save()
        self.tv.paid_months = ["2026-06"]
        self.tv.save()
        matches = [row["match"] for row in self.preview()]
        self.assertEqual(matches[:2], [None, None])

    def test_saving_ticks_off_and_undo_puts_it_back(self):
        rows = self.preview()
        done = self.post("/api/import/commit/", {"rows": rows}).json()
        self.assertEqual((done["created"], done["bills_paid"], done["income_received"]), (1, 2, 1))
        self.rent.refresh_from_db()
        self.assertEqual(self.rent.paid_months, ["2026-06"])
        # Only the shop and the pay are entries; the bills already count as spending.
        self.assertEqual(sorted(Transaction.objects.values_list("name", flat=True)),
                         ["Acme salary", "Corner shop"])
        pay = Transaction.objects.get(name="Acme salary")
        self.assertEqual((pay.income_source_id, pay.income_month, pay.amount),
                         (self.pay.id, "2026-06", Decimal("2950.00")))
        # The same lines cannot tick the same months off twice.
        again = self.post("/api/import/commit/", {"rows": rows})
        self.assertEqual(again.status_code, 400)
        # Importing the same statement again flags every line as already there.
        self.assertEqual([(r["duplicate"], r["match"]) for r in self.preview()],
                         [(True, None)] * 4)

        batches = self.client.get("/api/import/batches/").json()
        self.assertEqual([(b["count"], b["bills"]) for b in batches], [(2, 2)])
        self.assertEqual(self.client.delete(f"/api/import/batches/{done['batch']}/").status_code, 204)
        self.rent.refresh_from_db()
        self.assertEqual((self.rent.paid_months, self.rent.paid_by_import), ([], {}))
        self.assertFalse(Transaction.objects.exists())

    def test_an_import_of_only_bills_can_be_undone(self):
        rows = [row for row in self.preview() if row["match"] and row["match"]["type"] == "bill"]
        done = self.post("/api/import/commit/", {"rows": rows}).json()
        self.assertEqual(self.client.get("/api/import/batches/").json()[0]["bills"], 2)
        self.assertEqual(self.client.delete(f"/api/import/batches/{done['batch']}/").status_code, 204)
        self.tv.refresh_from_db()
        self.assertEqual(self.tv.paid_months, [])

    def test_marking_by_hand_is_kept_when_the_import_is_undone(self):
        rows = self.preview()[:1]
        done = self.post("/api/import/commit/", {"rows": rows}).json()
        # Un-mark and mark again by hand: the month now belongs to the person.
        for _ in range(2):
            self.post(f"/api/recurring-expenses/{self.rent.id}/paid/", {"year": 2026, "month": 6})
        self.assertEqual(self.client.delete(f"/api/import/batches/{done['batch']}/").status_code, 404)
        self.rent.refresh_from_db()
        self.assertEqual(self.rent.paid_months, ["2026-06"])

    def test_a_forged_match_is_refused(self):
        other, _hh, _p = make_household(username="other")
        foreign = RecurringExpense.objects.create(
            household=_hh, name="Rent", category="Housing", amount=Decimal("800"),
            start_date=date(2026, 1, 1))
        row = {**self.preview()[0], "match": {"type": "bill", "id": foreign.id, "month": "2026-06"}}
        self.assertEqual(self.post("/api/import/commit/", {"rows": [row]}).status_code, 400)
        row["match"] = {"type": "income", "id": self.rent.id}
        self.assertEqual(self.post("/api/import/commit/", {"rows": [row]}).status_code, 400)
        self.assertFalse(Transaction.objects.exists())


class BudgetAlertTests(Base):
    def test_nearly_used_and_over_budgets_show_in_reminders(self):
        Budget.objects.create(household=self.household, category="Food", amount=Decimal("100"))
        Budget.objects.create(household=self.household, category="Fun", amount=Decimal("100"))
        Budget.objects.create(household=self.household, category="Housing", amount=Decimal("1000"))
        self.tx(category="Food", amount=Decimal("85"))
        self.tx(category="Fun", amount=Decimal("79"))
        self.tx(category="Housing", amount=Decimal("700"), date=date(2026, 5, 2))  # last month
        self.bill(amount=Decimal("1001"), start_date=date(2026, 6, 1))  # Housing, this month

        rows = [r for r in self.client.get("/api/dashboard/").json()["reminders"]
                if r["type"] == "budget"]

        self.assertEqual([(r["title"], r["status"], r["amount"], r["limit"]) for r in rows], [
            ("Food budget", "near", "85.00", "100.00"),
            ("Housing budget", "over", "1001.00", "1000.00"),
        ])
        self.assertEqual(rows[0]["link"], "/budgets")


class HomePaydayTests(Base):
    def test_home_carries_the_payday_figures(self):
        self.assertIsNone(self.client.get("/api/dashboard/").json()["payday"])
        RecurringIncome.objects.create(household=self.household, name="Salary",
                                       amount=Decimal("3000"), due_day=25,
                                       start_date=date(2026, 1, 1))
        self.tx(kind="INCOME", category="Salary", amount=Decimal("1000"))
        self.assertEqual(self.client.get("/api/dashboard/").json()["payday"], {
            "payday": "2026-06-25", "days": 10, "left": "1000.00", "per_day": "100.00"})


class SharedCostTests(Base):
    def setUp(self):
        super().setUp()
        self.me = self.profile
        partner, _hh, self.partner = make_household(username="partner")
        self.partner.household = self.household
        self.partner.save()

    def shared(self):
        response = self.client.get("/api/shared/")
        self.assertEqual(response.status_code, 200)
        return response.json()

    def spend(self, amount, paid_by, **extra):
        response = self.post("/api/transactions/", {
            "date": TODAY.isoformat(), "kind": "EXPENSE", "category": "Food",
            "amount": str(amount), "currency": "GBP", "paid_by": paid_by, **extra})
        return response

    def test_costs_are_split_and_the_smaller_payer_owes_the_difference(self):
        self.assertEqual(self.spend(100, self.me.id).status_code, 201)
        self.assertEqual(self.spend(40, self.partner.id).status_code, 201)
        self.spend(999, None)  # an ordinary entry is not shared

        data = self.shared()

        self.assertEqual([(m["id"], m["paid"], m["share"], m["net"]) for m in data["members"]], [
            (self.me.id, "100.00", "70.00", "30.00"),
            (self.partner.id, "40.00", "70.00", "-30.00"),
        ])
        self.assertEqual(data["suggestions"], [{
            "from": self.partner.id, "to": self.me.id, "amount": "30.00",
            "from_name": self.partner.display_name, "to_name": self.me.display_name}])
        self.assertEqual(len(data["costs"]), 2)

    def test_settling_up_brings_both_to_zero(self):
        self.spend(100, self.me.id)
        response = self.post("/api/features/settlement/", {"payload": {
            "from": self.partner.id, "to": self.me.id, "amount": 50, "date": "2026-06-15"}})
        self.assertEqual(response.status_code, 201, response.data)
        data = self.shared()
        self.assertEqual([m["net"] for m in data["members"]], ["0.00", "0.00"])
        self.assertEqual(data["suggestions"], [])
        self.assertEqual(data["settlements"][0]["from_name"], self.partner.display_name)

    def test_strangers_and_bad_settlements_do_not_count(self):
        _stranger, _hh, outsider = make_household(username="outsider")
        self.assertEqual(self.spend(10, outsider.id).status_code, 400)
        self.assertEqual(self.post("/api/transactions/", {
            "date": TODAY.isoformat(), "kind": "INCOME", "category": "Salary", "amount": "5",
            "currency": "GBP", "paid_by": self.me.id}).status_code, 400)
        for payload in ({"from": self.me.id, "to": self.me.id, "amount": 5, "date": "2026-06-15"},
                        {"from": self.me.id, "to": self.partner.id, "amount": 0, "date": "2026-06-15"},
                        {"from": self.me.id, "to": self.partner.id, "amount": 5, "date": "soon"}):
            self.assertEqual(self.post("/api/features/settlement/", {"payload": payload}).status_code, 400)
        # Saved, but naming someone outside the household, so it is ignored.
        self.post("/api/features/settlement/", {"payload": {
            "from": outsider.id, "to": self.me.id, "amount": 500, "date": "2026-06-15"}})
        self.assertEqual([m["net"] for m in self.shared()["members"]], ["0.00", "0.00"])


@override_settings(MEDIA_ROOT=Path(tempfile.mkdtemp()))
class ReceiptTests(Base):
    PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 32

    def setUp(self):
        super().setUp()
        self.addCleanup(shutil.rmtree, settings.MEDIA_ROOT, True)
        self.entry = self.tx(amount=Decimal("12"))
        self.url = f"/api/transactions/{self.entry.id}/receipt/"

    def upload(self, data, name="receipt.png"):
        return self.client.post(self.url, {"file": SimpleUploadedFile(name, data)},
                                format="multipart")

    def test_add_view_replace_and_remove(self):
        self.assertEqual(self.client.get(self.url).status_code, 404)
        self.assertEqual(self.upload(self.PNG).status_code, 201)
        self.assertTrue(self.client.get(f"/api/transactions/{self.entry.id}/").json()["has_receipt"])
        shown = self.client.get(self.url)
        self.assertEqual(shown["Content-Type"], "image/png")
        self.assertEqual(b"".join(shown.streaming_content), self.PNG)
        first = Path(settings.MEDIA_ROOT, Transaction.objects.get().receipt.name)
        self.assertEqual(self.upload(b"%PDF-1.7 rest", "r.pdf").status_code, 201)
        self.assertFalse(first.exists())
        self.assertEqual(self.client.delete(self.url).status_code, 204)
        self.assertEqual(list(Path(settings.MEDIA_ROOT).rglob("*.*")), [])

    def test_only_real_pictures_and_pdfs(self):
        self.assertEqual(self.upload(b"<html><script>alert(1)</script>", "x.png").status_code, 400)
        self.assertEqual(self.upload(b"\x89PNG" + b"0" * (5 * 1024 * 1024)).status_code, 400)

    def test_deleting_the_entry_deletes_the_file(self):
        self.upload(self.PNG)
        path = Path(settings.MEDIA_ROOT, Transaction.objects.get().receipt.name)
        self.assertTrue(path.exists())
        self.assertEqual(self.client.delete(f"/api/transactions/{self.entry.id}/").status_code, 204)
        self.assertFalse(path.exists())

    def test_other_households_and_viewers_cannot(self):
        self.upload(self.PNG)
        self.as_stranger()
        self.assertEqual(self.client.get(self.url).status_code, 404)
        self.assertEqual(self.upload(self.PNG).status_code, 404)
        self.as_viewer()
        self.assertEqual(self.client.get(self.url).status_code, 200)
        self.assertEqual(self.client.delete(self.url).status_code, 403)
