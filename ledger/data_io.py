"""CSV export of the books, and import of bank statements."""
import csv
import io
import re
import secrets
from collections import Counter
from datetime import date, datetime
from decimal import Decimal, InvalidOperation

from django.db import transaction
from django.db.models import Count, Max, Min
from django.http import HttpResponse
from rest_framework import status
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from .common import money
from .figures import month_totals
from .fx import base_converter
from .insights import requested_year
from .models import (FeatureRecord, RecurringExpense, RecurringIncome, Transaction,
                     day_in_month, month_key)
from .permissions import IsHouseholdMember
from .years import closed_years, ensure_open, fiscal_months, is_closed

MAX_BYTES = 2 * 1024 * 1024
MAX_ROWS = 2000
MAX_AMOUNT = Decimal("100000000")
# A spreadsheet runs a cell starting with one of these as a formula.
FORMULA_STARTS = ("=", "+", "-", "@", "\t", "\r")
MONTHS = ["", "January", "February", "March", "April", "May", "June", "July",
          "August", "September", "October", "November", "December"]


def safe_cell(text):
    return f"'{text}" if text.startswith(FORMULA_STARTS) else text


def _csv_response(filename, header, rows):
    response = HttpResponse(content_type="text/csv; charset=utf-8")
    response["Content-Disposition"] = f'attachment; filename="{filename}"'
    # The byte order mark makes Excel read accented names correctly.
    response.write("\ufeff")
    writer = csv.writer(response)
    writer.writerow(header)
    writer.writerows(rows)
    return response


class TransactionsCsvView(APIView):
    permission_classes = [IsHouseholdMember]

    def get(self, request):
        year = requested_year(request)
        months = fiscal_months(request.household, year)
        rows = (Transaction.objects.filter(
            household=request.household,
            date__range=(date(*months[0], 1), day_in_month(*months[-1])))
            .select_related("pot").order_by("date", "id"))
        # Spending is negative, so the file can be read back by the import.
        return _csv_response(
            f"transactions-{year}.csv",
            ["Date", "Description", "Category", "Type", "Amount", "Currency", "Pot", "Notes"],
            [[tx.date.isoformat(), safe_cell(tx.name), safe_cell(tx.category),
              tx.get_kind_display(), money(tx.signed_amount), tx.currency,
              safe_cell(tx.pot.name if tx.pot else ""), safe_cell(tx.notes)]
             for tx in rows])


class LedgerCsvView(APIView):
    permission_classes = [IsHouseholdMember]

    def get(self, request):
        year = requested_year(request)
        months = fiscal_months(request.household, year)
        totals = month_totals(request.household, months)
        rows = []
        for calendar_year, month in months:
            values = totals.get((calendar_year, month))
            rows.append([MONTHS[month], calendar_year] + (
                [money(values[k]) for k in ("income", "expenses", "savings")]
                if values else ["", "", ""]))
        return _csv_response(f"ledger-{year}.csv",
                             ["Month", "Year", "Income", "Expenses", "Savings"], rows)


HEADERS = {
    "date": ("date",),
    "name": ("description", "name", "details", "reference"),
    "amount": ("amount",),
    "money_in": ("money in", "credit"),
    "money_out": ("money out", "debit"),
    "category": ("category",),
}


def _parse_date(text):
    for pattern in ("%Y-%m-%d", "%d/%m/%Y"):
        try:
            day = datetime.strptime(text, pattern).date()
        except ValueError:
            continue
        return day if 1900 <= day.year <= 2100 else None
    return None


def _parse_amount(text):
    """A signed Decimal from bank-style text such as "-1,234.50" or "(12.00)";
    None when it is not a number."""
    cleaned = re.sub(r"[^\d.\-+()]", "", text)
    negative = cleaned.startswith("(") and cleaned.endswith(")")
    try:
        value = Decimal(cleaned.strip("()"))
    except InvalidOperation:
        return None
    if not value.is_finite():
        return None
    return -abs(value) if negative else value


def _clean_text(value, limit):
    text = str(value or "").strip()
    # Undo the export's formula guard so a round trip keeps the original text.
    if len(text) > 1 and text[0] == "'" and text[1] in FORMULA_STARTS:
        text = text[1:]
    return text[:limit]


def _money_columns(cells, columns):
    """(amount, kind, error) from whichever amount columns the file has."""
    def cell(key):
        index = columns.get(key)
        return cells[index].strip() if index is not None and index < len(cells) else ""

    if "amount" in columns and cell("amount"):
        value = _parse_amount(cell("amount"))
        kind = "EXPENSE" if value is not None and value < 0 else "INCOME"
    elif cell("money_out") and _parse_amount(cell("money_out")) != 0:
        value, kind = _parse_amount(cell("money_out")), "EXPENSE"
    elif cell("money_in"):
        value, kind = _parse_amount(cell("money_in")), "INCOME"
    else:
        return None, None, "There is no amount."
    if value is None:
        return None, None, "The amount is not a number."
    value = abs(value).quantize(Decimal("0.01")) if abs(value) < MAX_AMOUNT else None
    if not value:
        return None, None, "The amount must be more than zero and under 100 million."
    return value, kind, None


def _duplicate_key(day, kind, amount, name):
    return (day, kind in Transaction.INCOME_KINDS, amount, name.lower())


def _payee_key(name):
    """The words of a payee name, without the store numbers and punctuation
    that change from one statement line to the next."""
    return " ".join("".join(c if c.isalpha() else " " for c in name.lower()).split())


# A bank line this many days either side of a due date counts as that payment.
NEAR_DAYS = 5
# Pay often varies a little from month to month; bills do not.
INCOME_SLACK = Decimal("0.10")


def _name_overlap(first, second):
    """True when two payee names share a real word (three letters or more)."""
    words = lambda name: {w for w in _payee_key(name).split() if len(w) >= 3}
    return bool(words(first) & words(second))


def _near(day, due_days):
    return any(abs((due - day).days) <= NEAR_DAYS for due in due_days)


def _match_bill(row, day, amount, bills, claimed, convert):
    """The unpaid bill this spending line pays, or None. The amount must be
    the bill's amount for that month, and the payee name or the date must fit."""
    key = month_key(day.year, day.month)
    found = []
    for bill in bills:
        # A weekly bill is ticked off a month at a time, so one weekly
        # payment cannot settle it.
        if (bill.frequency == RecurringExpense.Frequency.WEEKLY
                or ("bill", bill.id, key) in claimed
                or not bill.active_in(day.year, day.month) or bill.paid_in(day.year, day.month)):
            continue
        expected = convert(bill.amount_in(day.year, day.month), bill.currency,
                           date(day.year, day.month, 1))
        if abs(amount - expected) > Decimal("0.01"):
            continue
        named = _name_overlap(row["name"], bill.name)
        if named or _near(day, bill.occurrences(day.year, day.month)):
            found.append((not named, bill.id, bill))
    if not found:
        return None
    bill = min(found)[2]
    claimed.add(("bill", bill.id, key))
    return {"type": "bill", "id": bill.id, "name": bill.name, "month": key}


def _match_income(row, day, amount, incomes, claimed, convert):
    """The regular income this money-in line is, or None."""
    key = month_key(day.year, day.month)
    found = []
    for income in incomes:
        if (("income", income.id, key) in claimed or not income.active_in(day.year, day.month)
                or any(tx.income_month == key for tx in income.received.all())):
            continue
        expected = convert(income.amount, income.currency, date(day.year, day.month, 1))
        if abs(amount - expected) > expected * INCOME_SLACK:
            continue
        named = _name_overlap(row["name"], income.name)
        due = [day_in_month(day.year, day.month, income.due_day)] if income.due_day else []
        if named or _near(day, due):
            found.append((not named, income.id, income))
    if not found:
        return None
    income = min(found)[2]
    claimed.add(("income", income.id, key))
    return {"type": "income", "id": income.id, "name": income.name, "month": key}


def _flag_already_ticked(household, parsed, bills, convert):
    """Flag as duplicates the lines an earlier import already ticked off.

    A matched bill line was never saved as an entry, and matched pay was saved
    under the income's own name, so the usual name-based duplicate check
    cannot see them when the same statement is imported again.
    """
    received = Counter((tx.date, tx.amount) for tx in Transaction.objects.filter(
        household=household, income_source__isnull=False).only("date", "amount"))
    used = set()
    for row in parsed:
        if row["error"] or row["duplicate"]:
            continue
        day, amount = date.fromisoformat(row["date"]), Decimal(row["amount"])
        if row["kind"] == "INCOME":
            if received[(day, amount)]:
                received[(day, amount)] -= 1
                row["duplicate"] = True
            continue
        key = month_key(day.year, day.month)
        for bill in bills:
            if key not in bill.paid_by_import or (bill.id, key) in used:
                continue
            expected = convert(bill.amount_in(day.year, day.month), bill.currency,
                               date(day.year, day.month, 1))
            if abs(amount - expected) <= Decimal("0.01") and (
                    _name_overlap(row["name"], bill.name)
                    or _near(day, bill.occurrences(day.year, day.month))):
                used.add((bill.id, key))
                row["duplicate"] = True
                break


def _add_matches(household, parsed):
    """Mark each new line that looks like a bill payment or a regular income,
    so saving it ticks that off instead of adding a second entry."""
    convert = base_converter(household)
    bills = list(RecurringExpense.objects.filter(household=household).order_by("id"))
    incomes = list(RecurringIncome.objects.filter(household=household)
                   .prefetch_related("received").order_by("id"))
    claimed = set()
    _flag_already_ticked(household, parsed, bills, convert)
    for row in parsed:
        row["match"] = None
        if row["error"] or row["duplicate"]:
            continue
        day, amount = date.fromisoformat(row["date"]), Decimal(row["amount"])
        if row["kind"] == "EXPENSE":
            row["match"] = _match_bill(row, day, amount, bills, claimed, convert)
        else:
            row["match"] = _match_income(row, day, amount, incomes, claimed, convert)


def _bad_request(message):
    return Response({"detail": message}, status=status.HTTP_400_BAD_REQUEST)


class ImportPreviewView(APIView):
    """Reads a CSV and says what it would add. Nothing is saved here."""

    permission_classes = [IsHouseholdMember]
    parser_classes = [MultiPartParser, FormParser]

    def post(self, request):
        upload = request.FILES.get("file")
        if upload is None:
            return _bad_request("Choose a CSV file to import.")
        if upload.size > MAX_BYTES:
            return _bad_request("That file is larger than 2 MB.")
        raw = upload.read()
        try:
            text = raw.decode("utf-8-sig")
        except UnicodeDecodeError:
            # Many banks still export the old Windows encoding.
            text = raw.decode("cp1252", errors="replace")
        try:
            lines = list(csv.reader(io.StringIO(text, newline="")))
        except csv.Error:
            return _bad_request("That file could not be read as CSV.")
        if not lines:
            return _bad_request("That file is empty.")

        header = [h.strip().lower() for h in lines[0]]
        columns = {}
        for key, names in HEADERS.items():
            found = next((header.index(n) for n in names if n in header), None)
            if found is not None:
                columns[key] = found
        if "date" not in columns or "name" not in columns or not (
                {"amount", "money_in", "money_out"} & set(columns)):
            return _bad_request(
                "The first row needs column names: Date, Description, and either "
                "Amount or Money in and Money out.")
        body = [(number, cells) for number, cells in enumerate(lines[1:], start=2)
                if any(c.strip() for c in cells)]
        if len(body) > MAX_ROWS:
            return _bad_request(f"That file has more than {MAX_ROWS} rows.")

        household = request.household
        closed = closed_years(household)
        parsed = []
        for number, cells in body:
            def cell(key):
                index = columns.get(key)
                return cells[index] if index is not None and index < len(cells) else ""

            day = _parse_date(cell("date").strip())
            name = _clean_text(cell("name"), 80)
            amount, kind, error = _money_columns(cells, columns)
            if day is None:
                error = "The date is not in the form 2026-01-31 or 31/01/2026."
            elif is_closed(household, day, closed):
                error = "That date is in a closed year."
            parsed.append({
                "line": number,
                "date": day.isoformat() if day else cell("date").strip(),
                "name": name,
                "amount": money(amount),
                "kind": kind,
                "category": _clean_text(cell("category"), 40),
                "remembered": False,
                "duplicate": False,
                "error": error,
            })

        history = list(Transaction.objects.filter(household=household).order_by("-date", "-id"))
        # The category last used for each payee. "Other" teaches nothing, so
        # rows left uncategorised never hide an earlier choice.
        learned = {}
        for tx in history:
            payee = _payee_key(tx.name)
            if payee and tx.category != "Other":
                learned.setdefault((payee, tx.kind), tx.category)
        # A rule the household wrote beats a category the file or history suggests.
        rules = [(record.payload["match"].strip().lower(), record.payload["category"].strip())
                 for record in FeatureRecord.objects.filter(
                     household=household, kind=FeatureRecord.Kind.IMPORT_RULE).order_by("id")]
        # The longest match is the most specific one.
        rules.sort(key=lambda rule: -len(rule[0]))
        for row in parsed:
            ruled = next((category for match, category in rules
                          if match in row["name"].lower()), None)
            if ruled:
                row["category"] = ruled
                row["remembered"] = True
                continue
            if not row["category"]:
                known = learned.get((_payee_key(row["name"]), row["kind"]))
                row["category"] = known or "Other"
                row["remembered"] = known is not None

        # Count matches so two identical purchases in the file are only both
        # flagged when both are already recorded.
        existing = Counter(
            _duplicate_key(tx.date.isoformat(), tx.kind, tx.amount, tx.name or tx.category)
            for tx in history)
        for row in parsed:
            if row["error"]:
                continue
            key = _duplicate_key(row["date"], row["kind"], Decimal(row["amount"]),
                                 row["name"] or row["category"])
            if existing[key]:
                existing[key] -= 1
                row["duplicate"] = True
        _add_matches(household, parsed)
        return Response({"rows": parsed})


class ImportCommitView(APIView):
    """Saves the chosen rows, all or none, in the household's own currency."""

    permission_classes = [IsHouseholdMember]

    def post(self, request):
        rows = request.data.get("rows") if isinstance(request.data, dict) else None
        if not isinstance(rows, list) or not rows:
            return _bad_request("There are no rows to import.")
        if len(rows) > MAX_ROWS:
            return _bad_request(f"Import at most {MAX_ROWS} rows at a time.")
        household = request.household
        account_id = request.data.get("account_id")
        if account_id not in (None, ""):
            if not str(account_id).isdigit() or not FeatureRecord.objects.filter(
                    household=household, kind="account", pk=int(account_id)).exists():
                return _bad_request("Choose one of your accounts.")
            account_id = int(account_id)
        else:
            account_id = None
        batch = secrets.token_hex(8)
        prepared, bills_paid, received = [], [], []
        for number, row in enumerate(rows, start=1):
            if not isinstance(row, dict):
                return _bad_request(f"Row {number} is not valid.")
            day = _parse_date(str(row.get("date", "")))
            amount = _parse_amount(str(row.get("amount", "")))
            kind = row.get("kind")
            if day is None or kind not in ("INCOME", "EXPENSE") or amount is None \
                    or not 0 < amount < MAX_AMOUNT:
                return _bad_request(
                    f"Row {number} needs a date, a positive amount and a type.")
            amount = amount.quantize(Decimal("0.01"))
            tx = Transaction(
                household=household, date=day, kind=kind, amount=amount,
                name=_clean_text(row.get("name"), 80),
                category=_clean_text(row.get("category"), 40) or "Other",
                currency=household.base_currency, created_by=request.user,
                account_id=account_id, import_batch=batch)
            match = row.get("match")
            if not match:
                prepared.append(tx)
                continue
            key = month_key(day.year, day.month)
            target = match.get("id") if isinstance(match, dict) else None
            if not isinstance(target, int) or isinstance(target, bool):
                return _bad_request(f"Row {number} has a match that is not valid.")
            if match.get("type") == "bill" and kind == "EXPENSE":
                bill = RecurringExpense.objects.filter(household=household, pk=target).first()
                if bill is None or not bill.active_in(day.year, day.month) \
                        or bill.paid_in(day.year, day.month) \
                        or any(b.id == bill.id and k == key for b, k in bills_paid):
                    return _bad_request(f"Row {number}: that bill is not due or is already paid.")
                bills_paid.append((bill, key))
            elif match.get("type") == "income" and kind == "INCOME":
                source = RecurringIncome.objects.filter(household=household, pk=target).first()
                if source is None or not source.active_in(day.year, day.month) \
                        or source.received.filter(income_month=key).exists() \
                        or any(t.income_source_id == source.id and t.income_month == key
                               for t in received):
                    return _bad_request(f"Row {number}: that income is already received.")
                # Saved as the income's own entry, so the month shows as received.
                tx.income_source, tx.income_month = source, key
                tx.name, tx.category = source.name, source.category
                tx.account_id = account_id or source.account_id
                received.append(tx)
                prepared.append(tx)
            else:
                return _bad_request(f"Row {number} has a match that is not valid.")
        ensure_open(household, *[tx.date for tx in prepared],
                    *[date(int(k[:4]), int(k[5:]), 1) for _bill, k in bills_paid])
        with transaction.atomic():
            for tx in prepared:
                tx.save()
            for bill, key in bills_paid:
                # A bill already counts as spending, so its bank line is not
                # saved again; it only marks the month paid. Re-read first: two
                # lines may pay the same bill for different months.
                bill.refresh_from_db()
                bill.paid_months = bill.paid_months + [key]
                if account_id or bill.account_id:
                    bill.paid_from = {**bill.paid_from, key: account_id or bill.account_id}
                bill.paid_by_import = {**bill.paid_by_import, key: batch}
                bill.save(update_fields=["paid_months", "paid_from", "paid_by_import"])
        return Response({"created": len(prepared) - len(received), "bills_paid": len(bills_paid),
                         "income_received": len(received), "batch": batch},
                        status=status.HTTP_201_CREATED)


def _bills_marked_by(household, batch=None):
    """[(bill, month key, batch)] for bill months an import marked paid."""
    marks = []
    for bill in RecurringExpense.objects.filter(household=household).exclude(paid_by_import={}):
        for key, made_by in bill.paid_by_import.items():
            if batch is None or made_by == batch:
                marks.append((bill, key, made_by))
    return marks


class ImportBatchesView(APIView):
    """Past statement imports that can still be undone."""

    permission_classes = [IsHouseholdMember]

    def get(self, request):
        rows = (Transaction.objects.filter(household=request.household)
                .exclude(import_batch="").values("import_batch")
                .annotate(count=Count("id"), first=Min("date"), last=Max("date"),
                          newest=Max("id"))
                .order_by("-newest"))
        batches = {r["import_batch"]: {
            "batch": r["import_batch"], "count": r["count"], "bills": 0,
            "first": r["first"].isoformat(), "last": r["last"].isoformat()} for r in rows}
        # An import made only of bill payments adds no entries but can still be undone.
        for _bill, key, made_by in _bills_marked_by(request.household):
            entry = batches.setdefault(made_by, {
                "batch": made_by, "count": 0, "bills": 0,
                "first": f"{key}-01", "last": f"{key}-01"})
            entry["bills"] += 1
            entry["first"] = min(entry["first"], f"{key}-01")
            entry["last"] = max(entry["last"], f"{key}-01")
        return Response(list(batches.values()))


class ImportBatchView(APIView):
    """Removes everything one import added and un-marks the bills it marked
    paid, all or nothing."""

    permission_classes = [IsHouseholdMember]

    def delete(self, request, batch):
        entries = list(Transaction.objects.filter(
            household=request.household, import_batch=batch)) if batch else []
        marks = _bills_marked_by(request.household, batch) if batch else []
        if not entries and not marks:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        ensure_open(request.household, *[tx.date for tx in entries],
                    *[date(int(k[:4]), int(k[5:]), 1) for _bill, k, _b in marks])
        with transaction.atomic():
            for tx in entries:
                tx.delete()
            for bill, key, _made_by in marks:
                bill.refresh_from_db()
                bill.paid_months = [k for k in bill.paid_months if k != key]
                bill.paid_from = {k: v for k, v in bill.paid_from.items() if k != key}
                bill.paid_by_import = {k: v for k, v in bill.paid_by_import.items() if k != key}
                bill.save(update_fields=["paid_months", "paid_from", "paid_by_import"])
        return Response(status=status.HTTP_204_NO_CONTENT)
