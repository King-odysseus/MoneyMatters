"""Automatic bills, statement formats, splitting, forecast, summary and reminders."""
from datetime import date
from decimal import Decimal

from django.core.files.uploadedfile import SimpleUploadedFile

from .autopay import apply_auto_payments
from .models import FeatureRecord, RecurringExpense, Transaction
from .statements import read_text
from .tests_features import TODAY, Base


class AutoPayTests(Base):
    def test_a_direct_debit_is_paid_once_its_date_arrives(self):
        bill = self.bill(auto_pay=True, due_day=1)
        apply_auto_payments(self.household)
        bill.refresh_from_db()
        self.assertEqual(bill.paid_months, ["2026-06"])

    def test_a_month_unmarked_by_hand_stays_unmarked(self):
        bill = self.bill(auto_pay=True, due_day=1)
        apply_auto_payments(self.household)
        RecurringExpense.objects.filter(pk=bill.pk).update(paid_months=[])
        apply_auto_payments(self.household)
        bill.refresh_from_db()
        self.assertEqual(bill.paid_months, [])

    def test_old_bills_are_cleared_together(self):
        bill = self.bill(due_day=1)
        response = self.post("/api/recurring-expenses/mark-past-paid/")
        self.assertEqual(response.json(), {"marked": 6})
        bill.refresh_from_db()
        self.assertEqual(bill.paid_months[-1], "2026-06")


class StatementTests(Base):
    def preview(self, name, content, **fields):
        upload = SimpleUploadedFile(name, content.encode())
        return self.client.post("/api/import/preview/", {"file": upload, **fields})

    def test_chosen_columns_are_remembered(self):
        text = "When date,What,Value\n01/06/2026,Shop,-12.50\n"
        first = self.preview("a.csv", text).json()
        self.assertTrue(first["needs_mapping"])
        chosen = self.preview("a.csv", text, mapping='{"date": 0, "name": 1, "amount": 2}').json()
        self.assertEqual(chosen["rows"][0]["amount"], "12.50")
        again = self.preview("b.csv", text).json()
        self.assertEqual(again["rows"][0]["kind"], "EXPENSE")

    def test_ofx_and_qif(self):
        ofx = "<OFX><STMTTRN><DTPOSTED>20260601<TRNAMT>-4.00<NAME>Cafe</STMTTRN></OFX>"
        row = self.preview("s.ofx", ofx).json()["rows"][0]
        self.assertEqual((row["date"], row["name"], row["kind"]), ("2026-06-01", "Cafe", "EXPENSE"))
        qif = "!Type:Bank\nD01/06/2026\nT-4.00\nPCafe\n^\n"
        row = self.preview("s.qif", qif).json()["rows"][0]
        self.assertEqual((row["date"], row["amount"]), ("2026-06-01", "4.00"))

    def test_pdf_file_is_refused_with_advice(self):
        response = self.preview("s.pdf", "%PDF-1.7 ...")
        self.assertEqual(response.status_code, 400)
        self.assertIn("Paste statement text", response.content.decode())

    def test_pasted_statement_uses_the_running_balance(self):
        text = ("Opening balance 100.00\n"
                "01 Jun Coffee 4.00 96.00\n"
                "02 Jun Acme Ltd 50.00 146.00\n"
                "Total fees 2.00\n")
        lines, skipped = read_text(text, TODAY)
        self.assertEqual([(line["date"], line["kind"]) for line in lines],
                         [(date(2026, 6, 1), "EXPENSE"), (date(2026, 6, 2), "INCOME")])
        self.assertEqual(skipped, 1)

    def test_pasted_text_through_the_api(self):
        data = self.post("/api/import/preview/", {"text": "01/06/2026 Coffee 4.00"}).json()
        self.assertEqual(data["rows"][0]["name"], "Coffee")


class SplitTests(Base):
    def split(self, entry, *amounts):
        return self.post(f"/api/transactions/{entry.pk}/split/",
                         {"parts": [{"category": "Home", "amount": a} for a in amounts]})

    def test_parts_come_off_the_purchase(self):
        entry = self.tx(amount=Decimal("30.00"), name="Shop")
        self.assertEqual(self.split(entry, "12.00").status_code, 200)
        entry.refresh_from_db()
        self.assertEqual(entry.amount, Decimal("18.00"))
        self.assertEqual(Transaction.objects.get(category="Home").split_group, entry.split_group)

    def test_parts_must_leave_something(self):
        entry = self.tx(amount=Decimal("30.00"))
        self.assertEqual(self.split(entry, "30.00").status_code, 400)
        self.assertEqual(Transaction.objects.count(), 1)

    def test_viewers_and_strangers_cannot_split(self):
        entry = self.tx(amount=Decimal("30.00"))
        self.as_viewer()
        self.assertEqual(self.split(entry, "1.00").status_code, 403)
        self.as_stranger()
        self.assertEqual(self.split(entry, "1.00").status_code, 404)


class OutlookTests(Base):
    def test_forecast_names_the_month_money_runs_short(self):
        self.account(150)
        self.bill(start_date=date(2026, 6, 1))
        data = self.client.get("/api/forecast/", {"months": 3}).json()
        self.assertEqual(len(data["months"]), 3)
        self.assertEqual(data["short"], {"year": 2026, "month": 7})

    def test_monthly_summary_defaults_to_last_month(self):
        self.tx(date=date(2026, 5, 3), amount=Decimal("25.00"), name="Shop")
        data = self.client.get("/api/monthly-summary/").json()
        self.assertEqual(data["month"], "2026-05")
        self.assertEqual(data["biggest"][0]["name"], "Shop")

    def test_renewals_are_reminded(self):
        FeatureRecord.objects.create(
            household=self.household, kind="renewal",
            payload={"name": "Car insurance", "due_date": "2026-07-01", "remind_days": 30})
        titles = [r["title"] for r in self.client.get("/api/dashboard/").json()["reminders"]]
        self.assertTrue(any("Car insurance" in title for title in titles))

    def test_bills_due_gives_a_count_to_this_computer_only(self):
        self.bill(due_day=TODAY.day, start_date=date(2026, 6, 1))
        self.client.logout()
        self.assertEqual(self.client.get("/api/bills-due/").json(), {"count": 1})
        away = self.client.get("/api/bills-due/", REMOTE_ADDR="192.168.1.5")
        self.assertEqual(away.status_code, 404)
