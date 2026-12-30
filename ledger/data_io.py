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
from .insights import requested_year
from .models import FeatureRecord, Transaction, day_in_month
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
        prepared = []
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
            prepared.append(Transaction(
                household=household, date=day, kind=kind,
                amount=amount.quantize(Decimal("0.01")),
                name=_clean_text(row.get("name"), 80),
                category=_clean_text(row.get("category"), 40) or "Other",
                currency=household.base_currency, created_by=request.user,
                account_id=account_id, import_batch=batch))
        ensure_open(household, *[tx.date for tx in prepared])
        with transaction.atomic():
            for tx in prepared:
                tx.save()
        return Response({"created": len(prepared), "batch": batch},
                        status=status.HTTP_201_CREATED)


class ImportBatchesView(APIView):
    """Past statement imports that can still be undone."""

    permission_classes = [IsHouseholdMember]

    def get(self, request):
        rows = (Transaction.objects.filter(household=request.household)
                .exclude(import_batch="").values("import_batch")
                .annotate(count=Count("id"), first=Min("date"), last=Max("date"),
                          newest=Max("id"))
                .order_by("-newest"))
        return Response([{"batch": r["import_batch"], "count": r["count"],
                          "first": r["first"].isoformat(), "last": r["last"].isoformat()}
                         for r in rows])


class ImportBatchView(APIView):
    """Removes everything one import added, all or nothing."""

    permission_classes = [IsHouseholdMember]

    def delete(self, request, batch):
        entries = list(Transaction.objects.filter(
            household=request.household, import_batch=batch))
        if not batch or not entries:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        ensure_open(request.household, *[tx.date for tx in entries])
        with transaction.atomic():
            for tx in entries:
                tx.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
