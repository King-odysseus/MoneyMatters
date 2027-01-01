"""A file the person attaches to a question, turned into text for the model.

Nothing here is saved: the file is read, sent with that one question and
forgotten. Excel workbooks are unzipped and read with the standard library.
"""
import io
import re
import zipfile
from datetime import date, timedelta
from xml.etree import ElementTree

from .statements import StatementError, decode, pdf_text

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


class AttachmentError(ValueError):
    """The file cannot be used; the message is shown to the person."""


def read_attachment(upload):
    """(file name, its words). Long files are cut, and say so."""
    name = " ".join(re.sub(r'[\x00-\x1f"<>]', " ", upload.name or "file").split())[:120]
    kind = name.lower()
    is_pdf = kind.endswith(".pdf")
    limit = MAX_PDF_BYTES if is_pdf else MAX_BYTES
    if upload.size > limit:
        raise AttachmentError(f"That file is larger than {limit // (1024 * 1024)} MB.")
    raw = upload.read()
    if is_pdf:
        try:
            text = pdf_text(raw)
        except StatementError:
            raise AttachmentError("That PDF could not be read. It may be protected with a "
                                  "password or hold only pictures of pages.")
    elif kind.endswith((".xlsx", ".xlsm", ".xltx", ".xltm")):
        text = _workbook_text(raw)
    elif kind.endswith(TEXT_TYPES) and b"\x00" not in raw:
        text = decode(raw)
    else:
        raise AttachmentError("Attach an Excel (.xlsx), CSV, PDF or text file. Save an old "
                              ".xls workbook as .xlsx first.")
    text = text.strip()
    if not text:
        raise AttachmentError("That file is empty.")
    if len(text) > MAX_TEXT:
        text = text[:MAX_TEXT] + "\n[The rest of the file was too long to include.]"
    return name, text


def _workbook_text(raw):
    try:
        with zipfile.ZipFile(io.BytesIO(raw)) as book:
            if sum(part.file_size for part in book.infolist()) > MAX_UNPACKED_BYTES:
                raise AttachmentError("That workbook is too large to read.")
            return _sheets_text(book)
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


def _sheets_text(book):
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

    rows = [_rows(_xml(book, part), shared, date_styles) for _, part in sheets]
    # Short sheets take what they need and the rest is split between the long
    # ones, so one long sheet does not hide those after it.
    room = MAX_TEXT - 60 * len(sheets)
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
    return "Sheets: " + ", ".join(name for name, _ in sheets) + "".join(
        "\n".join([f"\n\nSheet: {name}", *shares[i]]) for i, (name, _) in enumerate(sheets))


def _rows(sheet, shared, date_styles):
    """One line per row that holds something; a chart sheet has none."""
    lines, used = [], 0
    for row in sheet.iter(f"{_MAIN}row"):
        cells = []
        for cell in row.iter(f"{_MAIN}c"):
            value = " ".join(_cell(cell, shared, date_styles).split())
            if value:
                column = cell.get("r", "").rstrip("0123456789")
                cells.append(f"{column}={value}")
        if cells:
            lines.append(f"{row.get('r')}: " + " | ".join(cells))
            used += len(lines[-1]) + 1
            if used > MAX_TEXT:
                break
    return lines
