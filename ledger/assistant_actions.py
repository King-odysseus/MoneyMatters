"""Changes the AI model may suggest.

The model never changes anything. It writes a block of suggestions, and each
one is turned here into a form: what it is, the page it belongs on, the fields
to check and the ordinary endpoint that saves it. Nothing is saved until the
person presses Save, and that goes through the same checks as the app's own
forms. The model never chooses the address: only the kinds below exist.

Existing entries are found on this computer from what the person described, so
the entries themselves are never sent to the model.
"""
import json
import re
from datetime import date

from django.utils import timezone

from .categories import categories_for
from .models import (Budget, FeatureRecord, Pot, RecurringExpense, RecurringIncome,
                     Transaction)

MAX_ACTIONS = 10
MAX_MATCHES = 5
MAX_LISTED = 100

PAGES = {
    "entries": ("/transactions", "Money"),
    "income": ("/income", "Income"),
    "bills": ("/bills", "Recurring bills"),
    "budgets": ("/budgets", "Budgets"),
    "pots": ("/pots", "Pots and goals"),
    "accounts": ("/accounts", "Accounts"),
    "mortgage": ("/mortgage", "Mortgage"),
    "investments": ("/investments", "Investments"),
    "tbills": ("/tbills", "T-Bills"),
    "projects": ("/projects", "Property and projects"),
    "fees": ("/fees", "Fees"),
    "calendar": ("/calendar", "Calendar"),
    "import": ("/data", "Import and export"),
    "settings": ("/settings", "Settings"),
    "setup": ("/setup", "Setup guide"),
}

FREQUENCIES = [[value, label] for value, label in RecurringExpense.Frequency.choices]

GUIDE = """You never change records yourself. To change something, end your reply with
a block like this, and the person checks each item and presses Save:
```actions
[{"type": "add_entry", "kind": "EXPENSE", "amount": 12.5, "category": "Food",
  "name": "Lunch", "date": "2026-01-31"}]
```
Types and their fields (dates YYYY-MM-DD, amounts as plain numbers):
- add_entry: kind (INCOME or EXPENSE), amount, category, name, date, notes
- change_entry: find {name, category, amount, date}, set {name, category, amount, date, notes}
- delete_entry: find {name, category, amount, date}
- add_bill: name, amount, category, frequency (weekly, monthly, quarterly, yearly), due_day, start_date
- change_bill: name, set {name, amount, category, frequency, due_day, end_date}  (set end_date to stop a bill)
- mark_bill_paid: name, month (YYYY-MM)
- add_income: name, amount, category, due_day
- change_income: name, set {name, amount, category, due_day, end_date}
- set_budget: category, amount
- add_pot: name, goal_amount, goal_date
- change_pot: name, set {name, goal_amount, goal_date}
- add_account: name, side (own or owe), amount
- open_page: page (%s), for anything the types above cannot do
Only suggest what the person asked for. Leave out a value you do not know: they
can type it into the form. Suggest nothing when they only ask a question.
Never say something has been saved.""" % ", ".join(PAGES)

BLOCK = re.compile(r"```(actions|json)?[ \t]*\n?(.*?)```", re.S)


class Skip(Exception):
    """This suggestion cannot be turned into a form; the message says why."""


def _line(text):
    return " ".join(str(text or "").split())


def records_text(household):
    """The names the model needs in order to point a change at the right record."""
    def listed(title, rows):
        return f"{title}: " + ("; ".join(rows) if rows else "none") + "."

    categories = categories_for(household)
    accounts = FeatureRecord.objects.filter(
        household=household, kind=FeatureRecord.Kind.ACCOUNT)[:MAX_LISTED]
    return "\n".join([
        listed("Spending categories", categories["expense"]),
        listed("Income categories", categories["income"]),
        listed("Recurring bills", [
            f"{_line(b.name)} ({b.amount} {b.frequency}, {b.category}, due day {b.due_day or 'month end'})"
            for b in RecurringExpense.objects.filter(household=household)[:MAX_LISTED]]),
        listed("Regular income", [
            f"{_line(i.name)} ({i.amount}, day {i.due_day or 'not set'})"
            for i in RecurringIncome.objects.filter(household=household)[:MAX_LISTED]]),
        listed("Budgets", [f"{_line(b.category)} ({b.amount})"
                           for b in Budget.objects.filter(household=household)[:MAX_LISTED]]),
        listed("Pots", [f"{_line(p.name)} (goal {p.goal_amount or 'none'})"
                        for p in Pot.objects.filter(household=household)[:MAX_LISTED]]),
        listed("Accounts", [
            f"{_line(a.payload.get('name'))} ({'debt' if a.payload.get('side') == 'owe' else 'own'})"
            for a in accounts]),
    ])


# Values from the model -----------------------------------------------------

def _amount(value):
    text = re.sub(r"[^\d.]", "", str(value if value is not None else ""))
    try:
        return f"{float(text):.2f}" if text else ""
    except ValueError:
        return ""


def _date(value):
    try:
        return date.fromisoformat(str(value)).isoformat()
    except ValueError:
        return ""


def _day(value):
    text = str(value if value is not None else "").strip()
    return text if text.isdigit() and 1 <= int(text) <= 31 else ""


def _choice(value, options, default):
    return next((v for v, _label in options if v.lower() == str(value or "").lower()), default)


# Form fields ---------------------------------------------------------------

def _field(key, label, kind, value, was=None, options=None, required=False):
    field = {"key": key, "label": label, "type": kind,
             "value": "" if value is None else str(value), "required": required}
    # "was" is what is saved now; the screen sends only what differs from it.
    if was is not None:
        field["was"] = str(was)
    if options is not None:
        field["options"] = options
    return field


def _category(household, group, value, **extra):
    names = categories_for(household)[group]
    value = _line(value)[:40]
    match = next((n for n in names if n.lower() == value.lower()), value)
    if match and match not in names:
        names = [*names, match]
    return _field("category", "Category", "select", match,
                  options=[[n, n] for n in names], **extra)


def _accounts(household, label):
    rows = [[str(a.id), _line(a.payload.get("name"))] for a in FeatureRecord.objects.filter(
        household=household, kind=FeatureRecord.Kind.ACCOUNT)
        if a.payload.get("side") != "owe"]
    return [_field("account_id", label, "select", "", options=rows)] if rows else []


def _form(title, page, method, path, fields=(), base=None, note="", danger=False):
    address, page_name = PAGES[page]
    return {"title": title, "page": address, "page_name": page_name, "method": method,
            "path": path, "fields": list(fields), "base": base or {}, "note": note,
            "danger": danger}


def _named(model, household, name, what, field="name"):
    wanted = _line(name)
    if not wanted:
        raise Skip(f"Say which {what} you mean.")
    rows = model.objects.filter(household=household)
    found = list(rows.filter(**{f"{field}__iexact": wanted})) or \
        list(rows.filter(**{f"{field}__icontains": wanted}))
    if not found:
        raise Skip(f"There is no {what} called {wanted}.")
    if len(found) > 1:
        raise Skip(f"More than one {what} matches {wanted}. Say its full name.")
    return found[0]


def _changes(action):
    return action.get("set") if isinstance(action.get("set"), dict) else {}


def _edit(key, label, kind, current, changes, clean=_line):
    """A field showing the suggested value over what is saved now."""
    current = "" if current is None else str(current)
    suggested = clean(changes[key]) if changes.get(key) not in (None, "") else ""
    return _field(key, label, kind, suggested or current, was=current)


def _find_entries(household, find):
    if not isinstance(find, dict):
        find = {}
    # Entries written by other pages (mortgage, fees) are changed there.
    rows = Transaction.objects.filter(household=household, source="")
    used = False
    if _line(find.get("name")):
        rows, used = rows.filter(name__icontains=_line(find["name"])), True
    if _line(find.get("category")):
        rows, used = rows.filter(category__iexact=_line(find["category"])), True
    if _amount(find.get("amount")):
        rows, used = rows.filter(amount=_amount(find["amount"])), True
    if _date(find.get("date")):
        rows, used = rows.filter(date=_date(find["date"])), True
    if not used:
        raise Skip("Say which entry you mean: its name, date or amount.")
    found = list(rows.order_by("-date", "-id")[:MAX_MATCHES + 1])
    if not found:
        raise Skip("No entry matches that description.")
    if len(found) > MAX_MATCHES:
        raise Skip("Many entries match. Add the date or the amount.")
    return found


def _described(entry):
    return f"{entry.name or entry.category}, {entry.amount} {entry.currency} on {entry.date.isoformat()}"


# One builder per kind ------------------------------------------------------

def _add_entry(household, action):
    income = str(action.get("kind", "")).upper() == "INCOME"
    return [_form(
        "Add money in" if income else "Add spending", "entries", "POST", "/api/transactions/",
        [_field("amount", "Amount", "amount", _amount(action.get("amount")), required=True),
         _category(household, "income" if income else "expense", action.get("category"), required=True),
         _field("name", "Name", "text", _line(action.get("name"))[:80]),
         _field("date", "Date", "date",
                _date(action.get("date")) or timezone.localdate().isoformat(), required=True),
         *_accounts(household, "Account (optional)"),
         _field("notes", "Notes", "text", _line(action.get("notes")))],
        base={"kind": "INCOME" if income else "EXPENSE", "currency": household.base_currency})]


def _change_entry(household, action):
    found = _find_entries(household, action.get("find"))
    changes = _changes(action)
    group = "income" if found[0].kind in Transaction.INCOME_KINDS else "expense"
    forms = []
    for entry in found:
        category = _category(household, group, changes.get("category") or entry.category)
        category["was"] = entry.category
        forms.append(_form(
            f"Change {_described(entry)}", "entries", "PATCH", f"/api/transactions/{entry.id}/",
            [_edit("amount", "Amount", "amount", entry.amount, changes, _amount), category,
             _edit("name", "Name", "text", entry.name, changes),
             _edit("date", "Date", "date", entry.date, changes, _date),
             _edit("notes", "Notes", "text", entry.notes, changes)],
            note="Several entries match. Save only the one you mean." if len(found) > 1 else ""))
    return forms


def _delete_entry(household, action):
    found = _find_entries(household, action.get("find"))
    return [_form(
        f"Delete {_described(entry)}", "entries", "DELETE", f"/api/transactions/{entry.id}/",
        note="Several entries match. Delete only the one you mean." if len(found) > 1 else "",
        danger=True) for entry in found]


def _add_bill(household, action):
    return [_form(
        "Add a recurring bill", "bills", "POST", "/api/recurring-expenses/",
        [_field("name", "Name", "text", _line(action.get("name"))[:120], required=True),
         _field("amount", "Amount", "amount", _amount(action.get("amount")), required=True),
         _category(household, "expense", action.get("category"), required=True),
         _field("frequency", "How often", "select",
                _choice(action.get("frequency"), FREQUENCIES, "monthly"), options=FREQUENCIES),
         _field("due_day", "Day of the month it is due", "day", _day(action.get("due_day"))),
         _field("start_date", "Starts", "date",
                _date(action.get("start_date")) or timezone.localdate().isoformat()),
         *_accounts(household, "Paid from (optional)")],
        base={"currency": household.base_currency})]


def _change_bill(household, action):
    bill = _named(RecurringExpense, household, action.get("name"), "bill")
    changes = _changes(action)
    category = _category(household, "expense", changes.get("category") or bill.category)
    category["was"] = bill.category
    frequency = _edit("frequency", "How often", "select", bill.frequency, changes,
                      lambda v: _choice(v, FREQUENCIES, bill.frequency))
    frequency["options"] = FREQUENCIES
    return [_form(
        f"Change the {bill.name} bill", "bills", "PATCH", f"/api/recurring-expenses/{bill.id}/",
        [_edit("name", "Name", "text", bill.name, changes),
         _edit("amount", "Amount", "amount", bill.amount, changes, _amount), category, frequency,
         _edit("due_day", "Day of the month it is due", "day", bill.due_day, changes, _day),
         _edit("end_date", "Ends", "date", bill.end_date, changes, _date)])]


def _mark_bill_paid(household, action):
    bill = _named(RecurringExpense, household, action.get("name"), "bill")
    today = timezone.localdate()
    match = re.fullmatch(r"(\d{4})-(0[1-9]|1[0-2])", str(action.get("month") or ""))
    year, month = (int(match[1]), int(match[2])) if match else (today.year, today.month)
    key = f"{year}-{month:02d}"
    if key in bill.paid_months:
        raise Skip(f"{bill.name} is already marked paid for {key}.")
    return [_form(f"Mark {bill.name} paid for {key}", "bills", "POST",
                  f"/api/recurring-expenses/{bill.id}/paid/",
                  base={"year": year, "month": month, "paid": True})]


def _add_income(household, action):
    return [_form(
        "Add regular income", "income", "POST", "/api/recurring-income/",
        [_field("name", "Name", "text", _line(action.get("name"))[:80], required=True),
         _field("amount", "Amount", "amount", _amount(action.get("amount")), required=True),
         _category(household, "income", action.get("category") or "Salary", required=True),
         _field("due_day", "Day of the month it arrives", "day", _day(action.get("due_day"))),
         *_accounts(household, "Paid into (optional)")],
        base={"currency": household.base_currency})]


def _change_income(household, action):
    source = _named(RecurringIncome, household, action.get("name"), "regular income")
    changes = _changes(action)
    category = _category(household, "income", changes.get("category") or source.category)
    category["was"] = source.category
    return [_form(
        f"Change {source.name}", "income", "PATCH", f"/api/recurring-income/{source.id}/",
        [_edit("name", "Name", "text", source.name, changes),
         _edit("amount", "Amount", "amount", source.amount, changes, _amount), category,
         _edit("due_day", "Day of the month it arrives", "day", source.due_day, changes, _day),
         _edit("end_date", "Ends", "date", source.end_date, changes, _date)])]


def _set_budget(household, action):
    category = _category(household, "expense", action.get("category"), required=True)
    existing = Budget.objects.filter(
        household=household, category__iexact=category["value"]).first()
    amount = _amount(action.get("amount"))
    if existing:
        return [_form(
            f"Change the {existing.category} budget", "budgets", "PATCH",
            f"/api/budgets/{existing.id}/",
            [_field("amount", "Monthly limit", "amount", amount or existing.amount,
                    was=existing.amount, required=True)])]
    return [_form(
        "Set a budget", "budgets", "POST", "/api/budgets/",
        [category, _field("amount", "Monthly limit", "amount", amount, required=True)],
        base={"currency": household.base_currency})]


def _add_pot(household, action):
    return [_form(
        "Add a pot", "pots", "POST", "/api/pots/",
        [_field("name", "Name", "text", _line(action.get("name"))[:80], required=True),
         _field("goal_amount", "Goal (optional)", "amount", _amount(action.get("goal_amount"))),
         _field("goal_date", "Reach it by (optional)", "date", _date(action.get("goal_date")))])]


def _change_pot(household, action):
    pot = _named(Pot, household, action.get("name"), "pot")
    changes = _changes(action)
    return [_form(
        f"Change the {pot.name} pot", "pots", "PATCH", f"/api/pots/{pot.id}/",
        [_edit("name", "Name", "text", pot.name, changes),
         _edit("goal_amount", "Goal", "amount", pot.goal_amount, changes, _amount),
         _edit("goal_date", "Reach it by", "date", pot.goal_date, changes, _date)])]


def _add_account(household, action):
    sides = [["own", "Money you have"], ["owe", "Money you owe"]]
    return [_form(
        "Add an account", "accounts", "POST", "/api/features/account/",
        [_field("name", "Name", "text", _line(action.get("name"))[:80], required=True),
         _field("side", "Own or owe", "select", _choice(action.get("side"), sides, "own"),
                options=sides),
         _field("amount", "Opening balance", "amount", _amount(action.get("amount")), required=True)],
        # Account details travel inside "payload" on this endpoint.
        base={"wrap": "payload"})]


def _open_page(household, action):
    page = str(action.get("page") or "").lower()
    if page not in PAGES:
        raise Skip("That page does not exist.")
    return [_form(f"Go to {PAGES[page][1]}", page, None, None)]


BUILDERS = {
    "add_entry": _add_entry, "change_entry": _change_entry, "delete_entry": _delete_entry,
    "add_bill": _add_bill, "change_bill": _change_bill, "mark_bill_paid": _mark_bill_paid,
    "add_income": _add_income, "change_income": _change_income, "set_budget": _set_budget,
    "add_pot": _add_pot, "change_pot": _change_pot, "add_account": _add_account,
    "open_page": _open_page,
}


def read_reply(household, reply):
    """Split a model's reply into (what to show, the forms, the raw suggestions)."""
    for match in BLOCK.finditer(reply):
        try:
            actions = json.loads(match[2])
        except ValueError:
            if match[1] != "actions":
                continue
            text = (reply[:match.start()] + reply[match.end():]).strip()
            return (f"{text}\n\nThe suggested change could not be read. Ask again."
                    .strip()), [], ""
        if isinstance(actions, dict):
            actions = [actions]
        if not isinstance(actions, list) or not any(
                isinstance(a, dict) and a.get("type") in BUILDERS for a in actions):
            continue
        text = (reply[:match.start()] + reply[match.end():]).strip()
        forms, problems = [], []
        for action in actions[:MAX_ACTIONS]:
            if not isinstance(action, dict) or action.get("type") not in BUILDERS:
                problems.append("One suggestion was of a kind the app cannot do.")
                continue
            try:
                forms += BUILDERS[action["type"]](household, action)
            except Skip as reason:
                problems.append(str(reason))
        if forms and not text:
            text = "Check this and press Save."
        return "\n\n".join([p for p in [text, *problems] if p]), forms, match[2].strip()
    return reply, [], ""
