"""A file the person attaches to a question, turned into text for the model.

Nothing here is saved: the file is read, sent with that one question and
forgotten. Excel workbooks are unzipped and read with the standard library.
Columns of figures are added up here, as a model is poor at it.
"""
import csv
import io
import re
import zipfile
from datetime import date, timedelta
from decimal import Decimal
from xml.etree import ElementTree

from .statements import StatementError, decode, parse_amount, pdf_text

MAX_BYTES = 5 * 1024 * 1024
MAX_PDF_BYTES = 10 * 1024 * 1024
# A small zipped file can unpack to gigabytes, so the unpacked size is capped.
MAX_UNPACKED_BYTES = 40 * 1024 * 1024
# What a home model can still read alongside the household's figures.
MAX_TEXT = 40000
TEXT_TYPES = (".csv", ".tsv", ".txt", ".md", ".json", ".qif", ".ofx", ".qfx")

_MAIN = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
_RELATION = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"
# Excel's built-in number formats that show a date.
_DATE_FORMATS = {14, 15, 16, 17, 22}
# A number with an optional sign, currency and thousands separators; not a date.
_NUMBER = re.compile(r"\(?[-+]?\s*(?:[A-Z]{3}\s*|[^\w\s.,()+-])?\s*[-+]?\d[\d,.]*"
                     r"\s*\)?-?(?:\s*(?:DR|CR))?", re.I)
# Columns whose sum would mean nothing.
_NOT_ADDED = re.compile(r"\b(balance|date|id|ref|reference|number|no|year|month|day|code|"
                        r"account|sort|rate|phone)\b|%", re.I)
_TOTAL_ROW = re.compile(r"(grand |sub[ -]?)?total\b", re.I)


class AttachmentError(ValueError):
    """The file cannot be used; the message is shown to the person."""


def read_attachment(upload, most=MAX_TEXT):
    """(file name, its words). Long files are cut, and say so; column totals
    come first and cover every row."""
    name = " ".join(re.sub(r'[\x00-\x1f"<>]', " ", upload.name or "file").split())[:120]
    kind = name.lower()
    is_pdf = kind.endswith(".pdf")
    limit = MAX_PDF_BYTES if is_pdf else MAX_BYTES
    if upload.size > limit:
        raise AttachmentError(f"That file is larger than {limit // (1024 * 1024)} MB.")
    raw = upload.read()
    totals = []
    if is_pdf:
        try:
            text = pdf_text(raw)
        except StatementError:
            raise AttachmentError("That PDF could not be read. It may be protected with a "
                                  "password or hold only pictures of pages.")
    elif kind.endswith((".xlsx", ".xlsm", ".xltx", ".xltm")):
        text, totals = _read_workbook(raw, most)
    elif kind.endswith(TEXT_TYPES) and b"\x00" not in raw:
        text = decode(raw)
        if kind.endswith((".csv", ".tsv")):
            totals = _csv_totals(text)
    else:
        raise AttachmentError("Attach an Excel (.xlsx), CSV, PDF or text file. Save an old "
                              ".xls workbook as .xlsx first.")
    text = text.strip()
    if not text:
        raise AttachmentError("That file is empty.")
    if len(text) > most:
        text = text[:most] + "\n[The rest of the file was too long to include.]"
    if totals:
        text = "\n".join(["Totals worked out by the app from every row, leaving out rows "
                          "labelled total:", *totals[:60], "", text])
    return name, text


def _number(cell):
    return parse_amount(cell) if _NUMBER.fullmatch(cell.strip()) else None


def _column_totals(rows, where=""):
    """One line for each column of figures. `rows` are {column: value}; the
    first row of words, near the top, names the columns."""
    def is_heading(row):
        return all(_number(v) is None or re.fullmatch(r"(19|20)\d\d", v.strip())
                   for v in row.values())

    start = next((i for i, row in enumerate(rows[:10]) if len(row) > 1 and is_heading(row)), None)
    names = rows[start] if start is not None else {}
    columns = {}
    for row in rows[start + 1 if start is not None else 0:]:
        if any(_TOTAL_ROW.match(v.strip()) for v in row.values()):
            continue
        for column, value in row.items():
            columns.setdefault(column, []).append(_number(value) if value.strip() else False)
    lines = []
    for column, values in columns.items():
        filled = [v for v in values if v is not False]
        numbers = [v for v in filled if v is not None]
        title = names.get(column, "").strip()
        if len(numbers) < 2 or len(numbers) < 0.8 * len(filled) or _NOT_ADDED.search(title):
            continue
        line = (f"{where}column {column}{f' ({title[:40]})' if title else ''}: "
                f"{len(numbers)} figures, total {sum(numbers, Decimal(0)):f}")
        above = sum((n for n in numbers if n > 0), Decimal(0))
        below = sum((n for n in numbers if n < 0), Decimal(0))
        if above and below:
            line += f" (positive {above:f}, negative {below:f})"
        lines.append(line)
    return lines


def _csv_totals(text):
    delimiter = max(",;\t|", key=text[:4096].count)
    try:
        rows = [{number: cell for number, cell in enumerate(cells, start=1) if cell.strip()}
                for cells in csv.reader(io.StringIO(text, newline=""), delimiter=delimiter)]
    except csv.Error:
        return []  # the model still gets the words
    return _column_totals([row for row in rows if row])


def _read_workbook(raw, most):
    try:
        with zipfile.ZipFile(io.BytesIO(raw)) as book:
            if sum(part.file_size for part in book.infolist()) > MAX_UNPACKED_BYTES:
                raise AttachmentError("That workbook is too large to read.")
            return _sheets_text(book, most)
    except AttachmentError:
        raise
    except Exception:
        # A damaged or protected workbook can fail in many ways.
        raise AttachmentError("That workbook could not be read. Remove any password and "
                              "save it again as .xlsx.")


def _xml(book, part):
    data = book.read(part)
    # Office files never declare entities; one that does is built to exhaust memory.
    if b"<!DOCTYPE" in data or b"<!ENTITY" in data:
        raise AttachmentError("That workbook could not be read.")
    return ElementTree.fromstring(data)


def _words(element):
    return "".join(node.text or "" for node in element.iter(f"{_MAIN}t"))


def _date_styles(book):
    """The cell style numbers that show a date, as Excel stores dates as numbers."""
    if "xl/styles.xml" not in book.namelist():
        return set()
    styles = _xml(book, "xl/styles.xml")
    dates = set(_DATE_FORMATS)
    for custom in styles.iter(f"{_MAIN}numFmt"):
        # Quoted words and [colour] tags are not part of the pattern.
        pattern = re.sub(r'"[^"]*"|\[[^\]]*\]', "", custom.get("formatCode", "")).lower()
        if "y" in pattern or "d" in pattern:
            dates.add(int(custom.get("numFmtId")))
    cells = styles.find(f"{_MAIN}cellXfs")
    return {str(number) for number, style in enumerate(cells if cells is not None else [])
            if int(style.get("numFmtId", 0)) in dates}


def _cell(cell, shared, date_styles):
    kind = cell.get("t")
    if kind == "inlineStr":
        return _words(cell)
    value = cell.findtext(f"{_MAIN}v")
    if value is None:
        return ""
    if kind == "s":
        return shared[int(value)]
    if kind == "b":
        return "TRUE" if value == "1" else "FALSE"
    if kind is None and cell.get("s") in date_styles:
        serial = float(value)
        if 1 <= serial < 100000:
            return (date(1899, 12, 30) + timedelta(days=int(serial))).isoformat()
    if kind is None and "." in value:
        # Stored figures carry float noise such as 12.100000000000001.
        return f"{float(value):.10g}"
    return value


def _sheets_text(book, most):
    shared = []
    if "xl/sharedStrings.xml" in book.namelist():
        shared = [_words(item) for item in _xml(book, "xl/sharedStrings.xml")]
    date_styles = _date_styles(book)
    targets = {link.get("Id"): link.get("Target")
               for link in _xml(book, "xl/_rels/workbook.xml.rels")}
    sheets = []
    for sheet in _xml(book, "xl/workbook.xml").iter(f"{_MAIN}sheet"):
        target = targets[sheet.get(_RELATION)].lstrip("/")
        sheets.append((sheet.get("name"),
                       target if target.startswith("xl/") else f"xl/{target}"))

    tables = [_rows(_xml(book, part), shared, date_styles) for _, part in sheets]
    totals = [line for (name, _), table in zip(sheets, tables)
              for line in _column_totals([cells for _, cells in table], f"Sheet {name}, ")]
    rows = [[f"{number}: " + " | ".join(f"{c}={v}" for c, v in cells.items())
             for number, cells in table] for table in tables]
    # Short sheets take what they need and the rest is split between the long
    # ones, so one long sheet does not hide those after it.
    room = most - 60 * len(sheets)
    shares = {}
    by_length = sorted(range(len(sheets)), key=lambda i: sum(len(line) + 1 for line in rows[i]))
    for done, i in enumerate(by_length):
        share = room // (len(sheets) - done)
        kept, used = [], 0
        for line in rows[i]:
            if used + len(line) >= share:
                kept.append("[more rows not shown]")
                break
            kept.append(line)
            used += len(line) + 1
        shares[i] = kept
        room -= used
    text = "Sheets: " + ", ".join(name for name, _ in sheets) + "".join(
        "\n".join([f"\n\nSheet: {name}", *shares[i]]) for i, (name, _) in enumerate(sheets))
    return text, totals


def _rows(sheet, shared, date_styles):
    """(row number, {column: value}) for each row that holds something; a chart
    sheet has none."""
    rows = []
    for row in sheet.iter(f"{_MAIN}row"):
        cells = {}
        for cell in row.iter(f"{_MAIN}c"):
            value = " ".join(_cell(cell, shared, date_styles).split())
            if value:
                cells[cell.get("r", "").rstrip("0123456789")] = value
        if cells:
            rows.append((row.get("r"), cells))
    return rows
