"""Reads bank statements in the shapes banks actually give: CSV files with any
column names, OFX and QIF files, PDF statements, and text copied out of one.

Every reader returns the same lines: {line, raw_date, date, name, category,
amount, kind, error}, with amount a positive Decimal and kind INCOME or EXPENSE.
"""
import csv
import io
import logging
import re
from datetime import date
from decimal import Decimal, InvalidOperation

from pypdf import PdfReader

logger = logging.getLogger(__name__)
# Far more than a year of statements; stops a huge document tying up the app.
MAX_PDF_PAGES = 60

MAX_AMOUNT = Decimal("100000000")
FIELDS = ("date", "name", "amount", "money_in", "money_out", "category")
DATE_ORDERS = ("auto", "dmy", "mdy", "ymd")
HEADERS = {
    "date": ("date", "transaction date", "posting date", "value date", "trans date"),
    "name": ("description", "name", "details", "reference", "narration", "payee",
             "transaction description", "memo"),
    "amount": ("amount", "transaction amount"),
    "money_in": ("money in", "credit", "paid in", "deposit", "deposits", "credit amount"),
    "money_out": ("money out", "debit", "paid out", "withdrawal", "withdrawals",
                  "debit amount"),
    "category": ("category",),
}
MONTH_NAMES = {name: number for number, name in enumerate(
    ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"], 1)}
BAD_DATE = "The date could not be read."


class StatementError(ValueError):
    """The file cannot be read at all; the message is shown to the person."""


def decode(raw):
    try:
        return raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        # Many banks still export the old Windows encoding.
        return raw.decode("cp1252", errors="replace")


def parse_amount(text):
    """A signed Decimal from bank-style text such as "-1,234.50", "(12.00)",
    "1.234,50", "12.00-" or "12.00 DR"; None when it is not a number."""
    text = str(text).strip()
    upper = text.upper()
    negative = (text.startswith("(") and text.endswith(")")) or upper.endswith(("-", "DR"))
    cleaned = re.sub(r"[^\d.,\-+]", "", text).rstrip("-+")
    # A comma followed by one or two final digits is a decimal comma.
    if re.search(r",\d{1,2}$", cleaned):
        cleaned = cleaned.replace(".", "").replace(",", ".")
    else:
        cleaned = cleaned.replace(",", "")
    try:
        value = Decimal(cleaned)
    except InvalidOperation:
        return None
    if not value.is_finite():
        return None
    return -abs(value) if negative else value


def _date_parts(text):
    """(first, second, year) for a numeric date, (day, month, year) with a
    flag for a named month, or None."""
    text = str(text).strip().lower()
    match = re.fullmatch(r"(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ t].*)?", text)
    if match:
        year, month, day = (int(p) for p in match.groups())
        return "ymd", day, month, year
    match = re.fullmatch(r"(\d{1,2})[-/. ]([a-z]{3,9})\.?(?:[-/., ]+(\d{2}|\d{4}))?", text)
    if match and match.group(2)[:3] in MONTH_NAMES:
        return "named", int(match.group(1)), MONTH_NAMES[match.group(2)[:3]], _year(match.group(3))
    match = re.fullmatch(r"([a-z]{3,9})\.? (\d{1,2})(?:,? (\d{4}))?", text)
    if match and match.group(1)[:3] in MONTH_NAMES:
        return "named", int(match.group(2)), MONTH_NAMES[match.group(1)[:3]], _year(match.group(3))
    match = re.fullmatch(r"(\d{1,2})[-/.'](\d{1,2})(?:[-/.']\s*(\d{2}|\d{4}))?(?: .*)?", text)
    if match:
        return "numeric", int(match.group(1)), int(match.group(2)), _year(match.group(3))
    return None


def _year(text):
    if not text:
        return None
    return int(text) + 2000 if len(text) == 2 else int(text)


def detect_order(values):
    """dmy unless some date in the file can only be month first."""
    for value in values:
        parts = _date_parts(value)
        if parts and parts[0] == "numeric":
            if parts[1] > 12:
                return "dmy"
            if parts[2] > 12:
                return "mdy"
    return "dmy"


def parse_date(text, order, default_year=None):
    parts = _date_parts(text)
    if parts is None:
        return None
    style, first, second, year = parts
    day, month = (second, first) if style == "numeric" and order == "mdy" else (first, second)
    if year is None:
        if default_year is None:
            return None
        year = default_year
    try:
        result = date(year, month, day)
    except ValueError:
        return None
    return result if 1900 <= result.year <= 2100 else None


def _line(number, raw_date, day, name, category, value, kind):
    error = None
    amount = None
    if value is None:
        error = "The amount is not a number."
    elif not 0 < abs(value) < MAX_AMOUNT:
        error = "The amount must be more than zero and under 100 million."
    else:
        amount = abs(value).quantize(Decimal("0.01"))
    if day is None:
        error = BAD_DATE
    return {"line": number, "raw_date": str(raw_date).strip(), "date": day, "name": name,
            "category": category, "amount": amount, "kind": kind, "error": error}


# CSV -----------------------------------------------------------------------

def csv_table(text):
    """(header cells, [(line number, cells)]) from CSV text. Rows above the
    column names (account number, balance summary) are skipped."""
    sample = text[:4096]
    delimiter = max(",;\t|", key=sample.count)
    try:
        lines = list(csv.reader(io.StringIO(text, newline=""), delimiter=delimiter))
    except csv.Error:
        raise StatementError("That file could not be read as CSV.")
    start = next((i for i, cells in enumerate(lines[:30])
                  if "date" in " ".join(cells).lower() and sum(bool(c.strip()) for c in cells) >= 2),
                 next((i for i, cells in enumerate(lines) if any(c.strip() for c in cells)), None))
    if start is None:
        raise StatementError("That file is empty.")
    header = [c.strip() for c in lines[start]]
    body = [(number, cells) for number, cells in enumerate(lines[start + 1:], start=start + 2)
            if any(c.strip() for c in cells)]
    return header, body


def layout_key(header):
    return "|".join(h.lower() for h in header)[:500]


def guess_mapping(header):
    lowered = [h.lower() for h in header]
    mapping = {}
    for field, names in HEADERS.items():
        found = next((lowered.index(n) for n in names if n in lowered), None)
        if found is not None:
            mapping[field] = found
    return mapping


def mapping_complete(mapping):
    return ("date" in mapping and "name" in mapping
            and bool({"amount", "money_in", "money_out"} & set(mapping)))


def clean_mapping(value, width):
    """The mapping a person chose, keeping only real column numbers."""
    if not isinstance(value, dict):
        raise StatementError("The column choices could not be read.")
    mapping = {field: value[field] for field in FIELDS
               if type(value.get(field)) is int and 0 <= value[field] < width}
    if not mapping_complete(mapping):
        raise StatementError("Choose the date, description and amount columns.")
    if value.get("date_order") in DATE_ORDERS:
        mapping["date_order"] = value["date_order"]
    return mapping


def read_csv(body, mapping):
    def cell(cells, field):
        index = mapping.get(field)
        return cells[index].strip() if index is not None and index < len(cells) else ""

    order = mapping.get("date_order", "auto")
    if order == "auto":
        order = detect_order(cell(cells, "date") for _number, cells in body)
    lines = []
    for number, cells in body:
        money_out = parse_amount(cell(cells, "money_out")) if cell(cells, "money_out") else None
        if cell(cells, "amount"):
            value = parse_amount(cell(cells, "amount"))
            kind = "EXPENSE" if value is not None and value < 0 else "INCOME"
        elif money_out:
            value, kind = money_out, "EXPENSE"
        elif cell(cells, "money_in"):
            value, kind = parse_amount(cell(cells, "money_in")), "INCOME"
        else:
            value, kind = Decimal(0), None
        raw = cell(cells, "date")
        lines.append(_line(number, raw, parse_date(raw, order), cell(cells, "name"),
                           cell(cells, "category"), value, kind))
    return lines


# OFX and QIF ---------------------------------------------------------------

def read_ofx(text):
    lines = []
    blocks = re.split(r"<STMTTRN>", text, flags=re.I)[1:]
    for number, block in enumerate(blocks, start=1):
        block = re.split(r"</STMTTRN>", block, flags=re.I)[0]

        def tag(name):
            match = re.search(rf"<{name}>([^<\r\n]*)", block, flags=re.I)
            return match.group(1).strip().replace("&amp;", "&") if match else ""

        raw = tag("DTPOSTED")[:8]
        day = parse_date(f"{raw[:4]}-{raw[4:6]}-{raw[6:8]}", "ymd") if len(raw) == 8 else None
        value = parse_amount(tag("TRNAMT"))
        kind = "EXPENSE" if value is not None and value < 0 else "INCOME"
        lines.append(_line(number, raw, day, tag("NAME") or tag("MEMO"), "", value, kind))
    if not lines:
        raise StatementError("No transactions were found in that OFX file.")
    return lines


def read_qif(text, order="auto"):
    records, current = [], {}
    for row in text.splitlines():
        if row.startswith("^"):
            if current:
                records.append(current)
            current = {}
        elif row[:1] in "DTPML" and row:
            current[row[0]] = row[1:].strip()
    if current:
        records.append(current)
    records = [r for r in records if "D" in r and "T" in r]
    if not records:
        raise StatementError("No transactions were found in that QIF file.")
    # "3/25' 26" is how Quicken writes years after 1999.
    dates = [r["D"].replace("' ", "'") for r in records]
    if order == "auto":
        order = detect_order(dates)
    lines = []
    for number, (record, raw) in enumerate(zip(records, dates), start=1):
        value = parse_amount(record["T"])
        kind = "EXPENSE" if value is not None and value < 0 else "INCOME"
        category = record.get("L", "")
        lines.append(_line(number, raw, parse_date(raw, order), record.get("P") or record.get("M", ""),
                           "" if category.startswith("[") else category, value, kind))
    return lines


# PDF -----------------------------------------------------------------------

def pdf_text(raw):
    """The words in a PDF, with each row of a table kept on one line."""
    try:
        reader = PdfReader(io.BytesIO(raw))
        # Some banks encrypt with an empty password, which opens for anyone.
        locked = reader.is_encrypted and not reader.decrypt("")
        pages = [] if locked else reader.pages
        if len(pages) > MAX_PDF_PAGES:
            raise StatementError(f"That PDF has more than {MAX_PDF_PAGES} pages.")
        text = "\n".join(page.extract_text(extraction_mode="layout") or "" for page in pages)
    except StatementError:
        raise
    except Exception:
        # A damaged file can fail anywhere inside the reader, in many ways.
        logger.warning("A PDF statement could not be read", exc_info=True)
        raise StatementError("That PDF could not be read. Copy the transaction lines from "
                             "it and use Paste statement text.")
    if locked:
        raise StatementError("That PDF is protected with a password. Open it, copy the "
                             "transaction lines and use Paste statement text.")
    if not text.strip():
        raise StatementError("That PDF holds pictures of pages, not text, so it cannot be "
                             "read. Download a CSV or OFX file from your bank instead.")
    return text


# Lines from a PDF statement ------------------------------------------------

_DATE = (r"(?:\d{4}-\d{2}-\d{2}|\d{1,2}[-/.]\d{1,2}(?:[-/.](?:\d{4}|\d{2}))?"
         r"|\d{1,2}[- ](?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*(?:[- ](?:\d{4}|\d{2})\b)?)")
# Money always has two decimals on a statement, which keeps card numbers and
# reference numbers from being read as amounts.
_MONEY = r"[-+(]?\s?[^\d\s]?\d{1,3}(?:[, ]?\d{3})*[.,]\d{2}\)?-?(?:\s?(?:CR|DR)\b)?"
_START = re.compile(rf"^\s*({_DATE})\s+(?:({_DATE})\s+)?", re.I)
_TAIL = re.compile(rf"(?:\s+{_MONEY}){{1,3}}\s*$", re.I)
_ONE = re.compile(_MONEY, re.I)
_BROUGHT = re.compile(r"(opening|brought forward|previous) ?balance|balance (brought|b/f)", re.I)
_CARRIED = re.compile(r"(closing|carried forward) ?balance|balance (carried|c/f)", re.I)
_MONEY_IN_WORDS = re.compile(
    r"\b(salary|wages|deposit|refund|interest|transfer from|received|credit interest|paye)\b", re.I)


def read_text(text, today):
    """(lines, skipped) where skipped counts rows that held money but no date,
    so the person knows to check them."""
    years = [int(y) for y in re.findall(r"\b(20\d\d)\b", text)]
    rows, skipped, opening = [], 0, None
    for number, row in enumerate(text.splitlines(), start=1):
        start = _START.match(row)
        tail = _TAIL.search(row)
        if _BROUGHT.search(row):
            found = _ONE.findall(row)
            opening = parse_amount(found[-1]) if found else opening
            continue
        # A closing balance is not a purchase, even with a date beside it.
        if not tail or _CARRIED.search(row):
            continue
        amounts = [m.strip() for m in _ONE.findall(tail.group())]
        if start and tail.start() >= start.end() - 1:
            day, name_from = start.group(1), start.end()
        elif rows and _follows(rows[-1]["balance"], amounts):
            # Many banks print the date only on the first line of each day.
            day, name_from = rows[-1]["date"], 0
        else:
            skipped += 1
            continue
        name = " ".join(row[name_from:tail.start()].split()).strip(" -")
        if len(amounts) == 1:
            main, balance = amounts[0], None
        else:
            main, balance = amounts[-2], parse_amount(amounts[-1])
        rows.append({"number": number, "date": day, "name": name,
                     "text": main, "value": parse_amount(main), "balance": balance})
    if not rows:
        raise StatementError(
            "No lines with a date and an amount were found. Copy the transaction table "
            "from the statement and paste it here.")

    order = detect_order(r["date"] for r in rows)
    default_year = max(years, default=today.year)
    lines = []
    for index, row in enumerate(rows):
        day = parse_date(row["date"], order, default_year)
        # A date with no year that lands in the future belongs to last year.
        if day is not None and day > today and _date_parts(row["date"])[3] is None:
            day = parse_date(row["date"], order, default_year - 1)
        value = row["value"]
        kind = _direction(rows, index, opening)
        lines.append(_line(row["number"], row["date"], day, row["name"], "", value, kind))
    return lines, skipped


def _follows(previous, amounts):
    """True when an undated line's running balance carries on from the line
    above, which proves it is a transaction and not a total."""
    if previous is None or len(amounts) < 2:
        return False
    value, balance = parse_amount(amounts[-2]), parse_amount(amounts[-1])
    return value is not None and balance is not None and abs(balance - previous) == abs(value)


def _direction(rows, index, opening):
    """Money in or out. A running balance settles it; otherwise the signs and
    words on the line do, and an unmarked amount is taken as spending."""
    row = rows[index]
    text, value, balance = row["text"].upper(), row["value"], row["balance"]
    if text.endswith("CR") or text.startswith("+"):
        return "INCOME"
    if value is not None and value < 0:
        return "EXPENSE"
    if balance is not None and value is not None:
        # Oldest first compares with the line above, newest first with the one below.
        above = rows[index - 1]["balance"] if index else opening
        below = rows[index + 1]["balance"] if index + 1 < len(rows) else opening
        for other in (above, below):
            if other is not None and abs(balance - other) == abs(value):
                return "INCOME" if balance > other else "EXPENSE"
    return "INCOME" if _MONEY_IN_WORDS.search(row["name"]) else "EXPENSE"
