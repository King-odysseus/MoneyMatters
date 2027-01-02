"""Automatic bills, statement formats, splitting, forecast, summary and reminders."""
import hashlib
import io
import json
import tempfile
import threading
import time
import zipfile
from datetime import date
from decimal import Decimal
from pathlib import Path
from http.server import BaseHTTPRequestHandler, HTTPServer
from io import BytesIO
from unittest import mock

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from pypdf import PdfWriter

from accounts.models import Household

from . import ai, local_ai
from .assistant_actions import read_reply
from .grounding import check_guesses
from .attachments import read_attachment
from .autopay import apply_auto_payments
from .models import FeatureRecord, Pot, RecurringExpense, Transaction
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


def pdf_with(rows):
    """A one-page PDF with each row's words placed in columns, as banks do."""
    words = "".join(f"1 0 0 1 {x} {700 - 14 * n} Tm ({word}) Tj "
                    for n, row in enumerate(rows) for x, word in zip((40, 110, 330, 420), row)
                    if word)
    stream = f"BT /F1 9 Tf {words}ET".encode()
    objects = [
        b"<</Type/Catalog/Pages 2 0 R>>",
        b"<</Type/Pages/Kids[3 0 R]/Count 1>>",
        b"<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R"
        b"/Resources<</Font<</F1 5 0 R>>>>>>",
        b"<</Length %d>>stream\n%s\nendstream" % (len(stream), stream),
        b"<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>",
    ]
    out, offsets = b"%PDF-1.4\n", []
    for number, body in enumerate(objects, start=1):
        offsets.append(len(out))
        out += b"%d 0 obj %s endobj\n" % (number, body)
    table = b"".join(b"%010d 00000 n \n" % offset for offset in offsets)
    return out + (b"xref\n0 6\n0000000000 65535 f \n%strailer<</Size 6/Root 1 0 R>>\n"
                  b"startxref\n%d\n%%%%EOF" % (table, len(out)))


class PdfStatementTests(Base):
    def preview(self, content):
        upload = SimpleUploadedFile("statement.pdf", content, content_type="application/pdf")
        return self.client.post("/api/import/preview/", {"file": upload})

    def refusal(self, writer):
        out = BytesIO()
        writer.write(out)
        response = self.preview(out.getvalue())
        self.assertEqual(response.status_code, 400)
        return response.content.decode()

    def test_rows_are_read_from_the_table(self):
        data = self.preview(pdf_with([
            ("Date", "Details", "Amount", "Balance"),
            ("", "Opening balance", "", "1,000.00"),
            ("01 Jun 2026", "Coffee House", "4.00", "996.00"),
            ("", "Corner Shop", "6.00", "990.00"),
            ("02 Jun 2026", "Acme Ltd", "1,500.00", "2,490.00"),
            ("", "Total charges", "2.00", ""),
            ("30 Jun 2026", "Closing balance", "", "2,490.00"),
        ])).json()
        self.assertEqual(
            [(r["date"], r["name"], r["amount"], r["kind"]) for r in data["rows"]],
            [("2026-06-01", "Coffee House", "4.00", "EXPENSE"),
             ("2026-06-01", "Corner Shop", "6.00", "EXPENSE"),
             ("2026-06-02", "Acme Ltd", "1500.00", "INCOME")])
        self.assertEqual(data["skipped"], 1)

    def test_a_scan_has_no_text_to_read(self):
        writer = PdfWriter()
        writer.add_blank_page(width=595, height=842)
        self.assertIn("pictures of pages", self.refusal(writer))

    def test_a_password_protected_file_says_so(self):
        writer = PdfWriter()
        writer.add_blank_page(width=595, height=842)
        writer.encrypt("secret", algorithm="RC4-128")
        self.assertIn("password", self.refusal(writer))

    def test_a_damaged_file_is_refused_politely(self):
        response = self.preview(b"%PDF-1.7 not really")
        self.assertEqual(response.status_code, 400)
        self.assertIn("Paste statement text", response.content.decode())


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


def workbook(sheet=None):
    """A one-sheet .xlsx holding text, a figure and a date."""
    main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
    office = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
    parts = {
        "xl/workbook.xml": f'<workbook xmlns="{main}" xmlns:r="{office}"><sheets>'
                           '<sheet name="Bills &amp; fees" sheetId="1" r:id="rId1"/></sheets></workbook>',
        "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="rId1" '
                                      'Target="worksheets/sheet1.xml"/></Relationships>',
        "xl/sharedStrings.xml": f'<sst xmlns="{main}"><si><t>Rent</t></si></sst>',
        "xl/styles.xml": f'<styleSheet xmlns="{main}"><cellXfs><xf numFmtId="0"/>'
                         '<xf numFmtId="14"/></cellXfs></styleSheet>',
        "xl/worksheets/sheet1.xml": sheet or (
            f'<worksheet xmlns="{main}"><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c>'
            '<c r="B1"><v>950.50000000000001</v></c><c r="C1" s="1"><v>46388</v></c>'
            '</row></sheetData></worksheet>'),
    }
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as book:
        for name, text in parts.items():
            book.writestr(name, text)
    return out.getvalue()


class StandInModel(BaseHTTPRequestHandler):
    """A tiny OpenAI-compatible service that records what it was sent."""
    seen = []

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        type(self).seen.append((self.path, self.headers.get("Authorization"), body))
        reply = json.dumps({"choices": [{"message": {"content": "<think>hm</think>All fine."}}]})
        self.send_response(200)
        self.end_headers()
        self.wfile.write(reply.encode())

    def log_message(self, *args):
        pass


class StreamingStandIn(StandInModel):
    """Sends its answer a few letters at a time, as the built-in engine does."""
    pieces = []
    finished = True

    def do_POST(self):
        type(self).seen.append(json.loads(self.rfile.read(int(self.headers["Content-Length"]))))
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()
        for piece in self.pieces:
            event = {"choices": [{"delta": {"content": piece}}]}
            self.wfile.write(f"data: {json.dumps(event)}\n\n".encode())
        if self.finished:
            self.wfile.write(b"data: [DONE]\n\n")


class StandInService(Base):
    """Private AI settings, and a stand-in model listening at self.url."""
    stand_in = StandInModel

    def setUp(self):
        super().setUp()
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        override = override_settings(DATA_DIR=folder.name)
        override.enable()
        self.addCleanup(override.disable)
        server = HTTPServer(("127.0.0.1", 0), self.stand_in)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        StandInModel.seen = []
        self.url = f"http://127.0.0.1:{server.server_port}/v1"

class AiModelTests(StandInService):
    def connect(self, **fields):
        values = {"base_url": self.url, "model": "test-model", "api_key": "secret-key", **fields}
        return self.client.put("/api/assistant/settings/", values, format="json")

    def test_questions_go_to_the_model_without_single_entries(self):
        self.tx(name="Private Payee", amount=Decimal("25.00"))
        saved = self.connect().json()
        self.assertIsNone(saved["warning"])
        self.assertNotIn("secret-key", str(saved))
        answer = self.post("/api/assistant/ask/", {"question": "How are we doing?"}).json()
        self.assertEqual(answer["answer"], "All fine.")
        path, key, body = StandInModel.seen[-1]
        self.assertEqual((path, key), ("/v1/chat/completions", "Bearer secret-key"))
        self.assertIn("Food 25.00", body["messages"][0]["content"])
        self.assertNotIn("Private Payee", json.dumps(body))

    def test_an_unreachable_model_falls_back_to_the_built_in_answer(self):
        self.connect()
        with mock.patch.object(ai, "chat", side_effect=ai.AiError("No answer.")):
            answer = self.post("/api/assistant/ask/", {"question": "spending"}).json()["answer"]
        self.assertIn("Built-in answer: You have spent", answer)

    def test_rewriting_sends_only_what_was_typed(self):
        self.tx(name="Private Payee", amount=Decimal("25.00"))
        self.connect()
        reply = self.post("/api/assistant/improve/", {"text": "  bills due wen "})
        self.assertEqual(reply.json(), {"text": "All fine."})
        messages = StandInModel.seen[-1][2]["messages"]
        self.assertEqual([m["content"] for m in messages], [ai.REWRITE, "bills due wen"])
        with mock.patch.object(ai, "chat", return_value='"What bills are due?"'):
            reply = self.post("/api/assistant/improve/", {"text": "bills"})
        self.assertEqual(reply.json(), {"text": "What bills are due?"})

    def attach(self, name, content, question="Help with this"):
        return self.client.post("/api/assistant/ask/", {
            "question": question, "file": SimpleUploadedFile(name, content)}, format="multipart")

    def test_an_attached_workbook_is_read_for_the_model(self):
        self.connect()
        reply = self.attach("Budget.xlsx", workbook())
        self.assertEqual((reply.status_code, reply.json()["file"]), (201, "Budget.xlsx"))
        sent = StandInModel.seen[-1][2]["messages"][-1]["content"]
        self.assertIn("Sheets: Bills & fees", sent)
        self.assertIn("1: A=Rent | B=950.5 | C=2027-01-01", sent)
        saved = FeatureRecord.objects.get(kind=FeatureRecord.Kind.ASSISTANT).payload
        self.assertEqual((saved["file"], saved["question"]), ("Budget.xlsx", "Help with this"))

    def test_a_file_that_cannot_be_used_says_why(self):
        self.assertIn("needs an AI model", self.attach("a.csv", b"a,b").json()["detail"])
        self.connect()
        self.assertIn("Excel", self.attach("photo.png", b"\x89PNG").json()["detail"])
        self.assertIn("could not be read", self.attach("a.xlsx", b"not a zip").json()["detail"])
        bomb = workbook(sheet='<!DOCTYPE x [<!ENTITY a "a">]><x/>')
        self.assertIn("could not be read", self.attach("b.xlsx", bomb).json()["detail"])
        with mock.patch.object(ai, "chat", side_effect=ai.AiError("No answer.")):
            reply = self.attach("a.csv", b"a,b")
        self.assertEqual((reply.status_code, reply.json()["detail"]), (502, "No answer."))
        self.assertFalse(FeatureRecord.objects.filter(kind=FeatureRecord.Kind.ASSISTANT).exists())

    def test_rewriting_says_why_it_cannot(self):
        reply = self.post("/api/assistant/improve/", {"text": "bills"})
        self.assertEqual(reply.status_code, 400)
        self.assertIn("needs an AI model", reply.json()["detail"])
        self.connect()
        with mock.patch.object(ai, "chat", side_effect=ai.AiError("No answer.")):
            reply = self.post("/api/assistant/improve/", {"text": "bills"})
        self.assertEqual((reply.status_code, reply.json()["detail"]), (502, "No answer."))
        self.as_viewer()
        self.assertEqual(self.post("/api/assistant/improve/", {"text": "bills"}).status_code, 403)

    def test_a_saved_key_is_not_given_to_another_address(self):
        self.connect()
        self.connect(api_key="")
        self.assertEqual(ai.load_settings()["api_key"], "secret-key")
        self.connect(base_url=self.url + "/other", api_key="")
        self.assertEqual(ai.load_settings()["api_key"], "")

    def test_plain_http_outside_the_home_is_refused(self):
        self.assertEqual(self.connect(base_url="http://example.com/v1").status_code, 400)
        self.assertIsNone(ai.load_settings())

    def test_only_an_admin_can_change_it(self):
        self.connect()
        self.as_viewer()
        self.assertEqual(self.connect().status_code, 403)
        shown = self.client.get("/api/assistant/settings/").json()
        self.assertTrue(shown["enabled"])
        self.assertNotIn("base_url", shown)


class StreamedAnswerTests(StandInService):
    stand_in = StreamingStandIn

    def ask(self, pieces, finished=True, **body):
        ai.save_settings({"base_url": self.url, "model": "test-model", "api_key": ""})
        StreamingStandIn.pieces, StreamingStandIn.finished = pieces, finished
        reply = self.client.post(
            "/api/assistant/ask/", {"question": "spending", **body},
            HTTP_ACCEPT="application/x-ndjson, application/json",
            format="multipart" if "file" in body else "json")
        self.assertEqual(reply["Content-Type"], "application/x-ndjson")
        return [json.loads(line) for line in b"".join(reply.streaming_content).splitlines()]

    def test_words_arrive_as_they_are_written_then_the_saved_turn(self):
        lines = self.ask(["<thi", "nk>hm</think>You spent ", "nothing."])
        self.assertEqual("".join(x.get("delta", "") for x in lines), "You spent nothing.")
        turn = lines[-1]["turn"]
        self.assertEqual(turn["answer"], "You spent nothing.")
        saved = FeatureRecord.objects.get(kind=FeatureRecord.Kind.ASSISTANT)
        self.assertEqual((turn["id"], saved.payload["answer"]), (saved.id, "You spent nothing."))
        self.assertTrue(StreamingStandIn.seen[-1]["stream"])

    def test_suggested_changes_become_forms_at_the_end(self):
        action = '[{"type": "add_pot", "name": "Boat"}]'
        turn = self.ask(["Here.\n```actions\n", action, "\n```"])[-1]["turn"]
        self.assertEqual((turn["answer"], turn["actions"][0]["title"]), ("Here.", "Add a pot"))

    def test_an_answer_cut_off_falls_back_to_the_built_in_one(self):
        lines = self.ask(["You sp"], finished=False)
        self.assertIn("Built-in answer: You have spent", lines[-1]["turn"]["answer"])

    def test_a_cut_off_answer_about_a_file_is_not_kept(self):
        lines = self.ask(["Th"], finished=False, file=SimpleUploadedFile("a.csv", b"a,b"))
        self.assertIn("part way", lines[-1]["error"])
        self.assertFalse(FeatureRecord.objects.filter(kind=FeatureRecord.Kind.ASSISTANT).exists())


class TotalsTests(Base):
    def test_columns_of_a_file_are_added_up_here(self):
        content = (b"Date,Payee,Amount,Balance\n2027-01-01,Rent,\"-1,200.50\",900\n"
                   b"2027-01-02,Pay,2000,2900\nTotal,,799.50,\n")
        _name, text = read_attachment(SimpleUploadedFile("bank.csv", content))
        self.assertIn("column 3 (Amount): 2 figures, total 799.50 "
                      "(positive 2000, negative -1200.50)", text)
        self.assertNotIn("(Balance):", text)
        self.assertNotIn("(Date):", text)

    def test_totals_cover_rows_too_many_to_send(self):
        content = b"Item,Cost\n" + b"Thing,2\n" * 500
        _name, text = read_attachment(SimpleUploadedFile("long.csv", content), 300)
        self.assertIn("(Cost): 500 figures, total 1000", text)
        self.assertIn("too long to include", text)

    def test_the_built_in_model_is_sent_less(self):
        self.tx(name="Shop", amount=Decimal("25.00"))
        turns = [{"question": "q", "answer": "a" * 2000}] * 6
        full, short = (ai.messages_for({"builtin": builtin}, self.household, "spending", turns)
                       for builtin in (False, True))
        self.assertLess(len(short), len(full))
        self.assertLess(len(json.dumps(short)), len(json.dumps(full)) / 2)
        self.assertIn("Last 3 months together: money in 0.00, spending and bills 25.00",
                      short[0]["content"])


class BuiltInModelTests(Base):
    """The download and the engine are stood in for: no model, no internet."""

    CONTENT = b"a very small model" * 100

    def setUp(self):
        super().setUp()
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        override = override_settings(DATA_DIR=folder.name)
        override.enable()
        self.addCleanup(override.disable)
        source = self.folder / "source.gguf"
        source.write_bytes(self.CONTENT)
        for name, value in (("MODEL_URL", source.as_uri()), ("MODEL_SIZE", len(self.CONTENT)),
                            ("MODEL_SHA256", hashlib.sha256(self.CONTENT).hexdigest()),
                            ("SPARE_BYTES", 0), ("engine_path", lambda: source),
                            ("start_in_background", lambda: None)):
            patcher = mock.patch.object(local_ai, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)
        local_ai._download.update(state="idle", error="")

    def download(self):
        reply = self.client.post("/api/assistant/builtin/")
        deadline = time.monotonic() + 10
        while local_ai._download["state"] in ("downloading", "checking"):
            self.assertLess(time.monotonic(), deadline)
            time.sleep(0.02)
        return reply

    def test_downloading_the_model_puts_it_in_use(self):
        # Reading a file address has no HTTP status to look at.
        with mock.patch.object(local_ai, "_receive",
                               lambda: local_ai._part_path().write_bytes(self.CONTENT)):
            self.assertEqual(self.download().status_code, 200)
        self.assertTrue(local_ai.downloaded())
        shown = self.client.get("/api/assistant/settings/").json()
        self.assertEqual((shown["builtin"], shown["model"]), (True, local_ai.MODEL_NAME))

        removed = self.client.delete("/api/assistant/builtin/").json()
        self.assertFalse(removed["downloaded"])
        self.assertFalse(self.client.get("/api/assistant/settings/").json()["enabled"])

    def test_a_model_saved_under_its_old_name_is_not_downloaded_again(self):
        models = self.folder / "models"
        models.mkdir()
        (models / local_ai.UPSTREAM_FILE).write_bytes(self.CONTENT)

        self.assertTrue(local_ai.downloaded())
        self.assertEqual([p.name for p in models.iterdir()], [local_ai.MODEL_FILE])

    def test_a_damaged_download_is_thrown_away(self):
        with mock.patch.object(local_ai, "_receive",
                               lambda: local_ai._part_path().write_bytes(b"x" * len(self.CONTENT))):
            self.download()
        self.assertIn("damaged", local_ai.status()["error"])
        self.assertEqual(local_ai.status()["done"], 0)
        self.assertIsNone(ai.load_settings())

    def test_the_built_in_model_is_asked_on_this_computer(self):
        local_ai.model_path().parent.mkdir()
        local_ai.model_path().write_bytes(self.CONTENT)
        ai.save_settings({"builtin": True})
        server = HTTPServer(("127.0.0.1", 0), StandInModel)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        StandInModel.seen = []
        address = (f"http://127.0.0.1:{server.server_port}/v1", "run-key")
        with mock.patch.object(local_ai, "ensure_running", return_value=address):
            answer = self.post("/api/assistant/ask/", {"question": "How are we doing?"}).json()
        self.assertEqual(answer["answer"], "All fine.")
        _path, key, body = StandInModel.seen[-1]
        self.assertEqual((key, body["max_tokens"]), ("Bearer run-key", ai.BUILTIN_MAX_TOKENS))

    def test_the_engine_stops_only_after_a_quiet_spell(self):
        stopped = threading.Event()
        with mock.patch.object(local_ai, "IDLE_SECONDS", 0.05), \
                mock.patch.object(local_ai, "stop", stopped.set), \
                mock.patch.object(local_ai, "ensure_running",
                                  return_value=("address", "key")) as started:
            with local_ai.in_use():
                with local_ai.in_use():
                    pass
                # Another question is still being answered.
                self.assertFalse(stopped.wait(0.2))
            self.assertTrue(stopped.wait(5))

            stopped.clear()
            with local_ai.in_use():
                pass
            self.assertTrue(stopped.wait(5))
        self.assertEqual(started.call_count, 3)


class AssistantActionTests(Base):
    def read(self, *actions, text="Here you go."):
        reply = f"{text}\n```actions\n{json.dumps(list(actions))}\n```"
        return read_reply(self.household, reply)

    def save(self, form, **typed):
        body = {f["key"]: f["value"] for f in form["fields"] if f["value"] != ""}
        body.update(typed)
        base = dict(form["base"])
        if base.pop("wrap", None):
            body = {"payload": body}
        send = getattr(self.client, form["method"].lower())
        return send(form["path"], {**base, **body}, format="json")

    def test_nothing_is_saved_until_the_form_is_sent(self):
        text, forms, _, _ = self.read(
            {"type": "add_entry", "kind": "EXPENSE", "amount": "12.5", "category": "food"})
        self.assertEqual((text, Transaction.objects.count()), ("Here you go.", 0))
        self.assertEqual(self.save(forms[0]).status_code, 201)
        entry = Transaction.objects.get()
        self.assertEqual((entry.category, entry.amount), ("Food", Decimal("12.50")))

    def test_every_kind_of_new_record_is_accepted_by_its_page(self):
        _, forms, _, _ = self.read(
            {"type": "add_bill", "name": "Water", "amount": 30, "category": "Bills"},
            {"type": "add_income", "name": "Pay", "amount": 100},
            {"type": "set_budget", "category": "Food", "amount": 200},
            {"type": "add_pot", "name": "Boat", "goal_amount": 500},
            {"type": "add_account", "name": "Card", "side": "owe", "amount": 40})
        self.assertEqual([self.save(f).status_code for f in forms], [201] * 5)

    def test_a_described_entry_is_found_here_and_changed(self):
        entry = self.tx(name="Corner Shop", amount=Decimal("25.00"))
        _, forms, _, _ = self.read(
            {"type": "change_entry", "find": {"name": "corner"}, "set": {"amount": 30}})
        self.assertEqual(forms[0]["path"], f"/api/transactions/{entry.id}/")
        self.assertEqual(self.save(forms[0]).status_code, 200)
        entry.refresh_from_db()
        self.assertEqual(entry.amount, Decimal("30.00"))

    def test_an_unclear_or_unknown_change_is_explained_not_guessed(self):
        text, forms, _, _ = self.read(
            {"type": "delete_entry", "find": {}},
            {"type": "change_bill", "name": "Nothing", "set": {"amount": 1}},
            {"type": "wipe_everything"})
        self.assertEqual(forms, [])
        self.assertIn("Say which entry", text)
        self.assertIn("no bill called Nothing", text)
        self.assertIn("cannot do", text)

    def test_marking_paid_twice_leaves_it_paid(self):
        bill = self.bill(name="Rent")
        _, forms, _, _ = self.read({"type": "mark_bill_paid", "name": "rent", "month": "2026-06"})
        self.save(forms[0])
        self.save(forms[0])
        bill.refresh_from_db()
        self.assertEqual(bill.paid_months, ["2026-06"])

    def test_another_households_records_are_never_offered(self):
        entry = self.tx(name="Mine")
        entry.household = Household.objects.create(name="Other")
        entry.save()
        _, forms, _, _ = self.read({"type": "delete_entry", "find": {"name": "Mine"}})
        self.assertEqual(forms, [])

    def test_the_new_records_are_accepted_by_their_pages(self):
        self.account(100)
        Pot.objects.create(household=self.household, name="Boat", position=1)
        _, forms, _, _ = self.read(
            {"type": "add_renewal", "name": "Car insurance", "due_date": "2026-09-01"},
            {"type": "add_investment", "name": "Index fund", "amount": 50},
            {"type": "add_project", "name": "Kitchen", "total": 900},
            {"type": "add_fee", "name": "School", "total": 300},
            {"type": "move_money", "from": "everyday", "to": "boat", "amount": 20},
            {"type": "set_mortgage", "loan_amount": 100000, "start_date": "2026-01-01",
             "term_years": 25, "initial_rate": 4.5, "fixed_years": 5, "post_fixed_rate": 6})
        replies = [self.save(f) for f in forms]
        self.assertEqual([r.status_code for r in replies], [201] * 5 + [200])

    def test_deleting_and_risky_changes_always_ask(self):
        self.bill(name="Rent")
        account = self.account(100)
        _, forms, _, _ = self.read(
            {"type": "add_pot", "name": "Boat"},
            {"type": "delete_bill", "name": "Rent"},
            {"type": "change_bill", "name": "Rent", "set": {"end_date": "2026-12-01"}},
            {"type": "change_account", "name": "Bank", "set": {"name": "Main bank"}})
        self.assertEqual([f["ask"] for f in forms], [False, True, True, False])
        # Renaming keeps the rest of the account.
        change = forms[3]
        kept = {**change["base"]["keep"], "name": "Main bank"}
        self.client.patch(change["path"], {"payload": kept}, format="json")
        account.refresh_from_db()
        self.assertEqual(account.payload["amount"], 100)

    def test_a_repeated_suggestion_is_not_saved_unasked(self):
        action = {"type": "add_pot", "name": "Boat"}
        reply = f"```actions\n{json.dumps([action])}\n```"
        _, forms, _, _ = read_reply(self.household, reply, [action])
        self.assertTrue(forms[0]["ask"])

    def test_records_are_listed_for_the_person(self):
        self.tx(name="Corner | Shop")
        text, forms, proposed, shown = self.read(
            {"type": "show", "what": "entries"}, text="There are no entries.")
        self.assertEqual((text, forms, proposed), ("Here is what I found.", [], ""))
        self.assertIn("Corner \\| Shop", shown)

    def test_a_claim_that_something_is_saved_is_not_repeated(self):
        text, forms, _, _ = self.read({"type": "add_pot", "name": "Boat"}, text="I have added it.")
        self.assertEqual((text, len(forms)), ("Here is what I have prepared.", 1))
        self.assertEqual(read_reply(self.household, "A table.\n```actions\n[]\n```")[0], "A table.")

    def test_what_the_person_never_said_is_not_filled_in(self):
        said = "add a water bill of 30 a month on the 5th and a holiday pot with a goal of two thousand"
        _, forms, _, _ = self.read(
            {"type": "add_bill", "name": "Water", "amount": 30, "category": "Bills", "due_day": 5},
            {"type": "add_pot", "name": "Holiday", "goal_amount": 2000, "goal_date": "2028-01-01"},
            {"type": "add_income", "name": "Pay", "amount": 999})
        check_guesses(forms, said)
        values = [{f["key"]: f["value"] for f in form["fields"]} for form in forms]
        self.assertEqual((values[0]["amount"], values[0]["due_day"]), ("30.00", "5"))
        self.assertEqual((values[1]["goal_amount"], values[1]["goal_date"]), ("2000.00", ""))
        # A figure the form cannot do without stays, for the person to check.
        self.assertEqual((values[2]["amount"], [f["ask"] for f in forms]),
                         ("999.00", [False, False, True]))

    def test_figures_in_a_csv_row_are_read_apart(self):
        _, forms, _, _ = self.read(
            {"type": "add_bill", "name": "Internet", "amount": 45, "due_day": 12,
             "frequency": "weekly"})
        check_guesses(forms, "Bill,Amount,Due day\nInternet,45,12")
        values = {f["key"]: f["value"] for f in forms[0]["fields"]}
        self.assertEqual((values["amount"], values["due_day"], values["frequency"], forms[0]["ask"]),
                         ("45.00", "12", "monthly", False))

    def test_every_block_of_actions_is_read(self):
        block = '```actions\n[{"type": "add_pot", "name": "%s", "goal_amount": 5}]\n```'
        text, forms, proposed, _ = read_reply(
            self.household, f"Two pots.\n{block % 'A'}\n{block % 'B'}")
        self.assertEqual((text, len(forms), len(json.loads(proposed))), ("Two pots.", 2, 2))

    def test_dates_the_person_did_give_are_kept(self):
        for said, day in (("spent 5 yesterday", "2026-06-14"), ("goal by December", "2026-12-31"),
                          ("due 3 March 2028", "2028-03-03")):
            _, forms, _, _ = self.read(
                {"type": "add_pot", "name": "Boat", "goal_date": day})
            check_guesses(forms, said)
            self.assertEqual(forms[0]["fields"][2]["value"], day, said)

    def test_plain_answers_and_broken_blocks(self):
        self.assertEqual(read_reply(self.household, "Fine."), ("Fine.", [], "", ""))
        text, forms, _, _ = read_reply(self.household, "Sure.\n```actions\n[{oops\n```")
        self.assertEqual(forms, [])
        self.assertIn("could not be read", text)


class ChatHistoryTests(Base):
    def ask(self, question, chat=None):
        return self.post("/api/assistant/ask/",
                         {"question": question, **({"chat": chat} if chat else {})}).json()

    def kept(self):
        return [r["payload"]["question"] for r in self.client.get("/api/features/assistant/").json()]

    def test_one_chat_or_all_of_them_can_be_deleted(self):
        self.ask("from before")
        self.assertEqual(self.ask("about pots", "a1")["chat"], "a1")
        self.ask("about bills", "b2")
        self.assertEqual(self.client.delete("/api/assistant/ask/?chat=a1").status_code, 204)
        self.assertEqual(sorted(self.kept()), ["about bills", "from before"])
        # An empty id is the turns from before chats, never everything.
        self.client.delete("/api/assistant/ask/?chat=")
        self.assertEqual(self.kept(), ["about bills"])
        self.client.delete("/api/assistant/ask/")
        self.assertEqual(self.kept(), [])

    def test_the_model_is_told_only_the_open_chat(self):
        self.ask("about pots", "a1")
        self.ask("about bills", "b2")
        with mock.patch("ledger.ai.load_settings", return_value={"builtin": False}), \
                mock.patch("ledger.ai.messages_for", return_value=[]) as messages, \
                mock.patch("ledger.ai.chat", return_value="Yes"):
            self.ask("and now?", "a1")
        self.assertEqual([t["question"] for t in messages.call_args[0][3]], ["about pots"])

