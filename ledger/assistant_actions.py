"""What the AI model may do in the app.

The model never changes anything itself. It writes a block of actions, and each
change is turned here into a form: what it is, the page it belongs on, the
fields and the ordinary endpoint that saves it, so it goes through the same
checks as the app's own forms. The model never chooses the address: only the
kinds below exist. The person presses Save, or, in auto mode, the screen does
it for them unless the form is marked "ask".

Existing entries are found and listed on this computer from what the person
described, so the entries themselves are never sent to the model.
"""
import json
import re
from datetime import date

from django.utils import timezone

from .categories import categories_for
from .models import (Budget, FeatureRecord, Mortgage, Pot, RecurringExpense,
                     RecurringIncome, Transaction)

MAX_ACTIONS = 25  # enough to set up a household's bills in one go
MAX_MATCHES = 5
MAX_LISTED = 100
MAX_SHOWN = 30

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
    "renewals": ("/renewals", "Renewals"),
}

FREQUENCIES = [[value, label] for value, label in RecurringExpense.Frequency.choices]

GUIDE = """To read a list of records or to change anything, end your reply with a block
like this. The app carries it out: it saves each change, or shows it for the
person to confirm first, depending on their setting.
```actions
[{"type": "add_entry", "kind": "EXPENSE", "amount": 12.5, "category": "Food",
  "name": "Lunch", "date": "2026-01-31"}]
```
Types and their fields (dates YYYY-MM-DD, amounts as plain numbers):
- show: what (entries, bills, income, budgets, pots, accounts, renewals), find {name, category, date, month}. The app writes the list under your reply, so never type it out yourself.
- add_entry: kind (INCOME or EXPENSE), amount, category, name, date, notes
- change_entry: find {name, category, amount, date}, set {name, category, amount, date, notes}
- delete_entry: find {name, category, amount, date}
- add_bill: name, amount, category, frequency (weekly, monthly, quarterly, yearly), due_day, start_date
- change_bill: name, set {name, amount, category, frequency, due_day, end_date}  (set end_date to stop a bill)
- delete_bill: name
- mark_bill_paid: name, month (YYYY-MM)
- add_income: name, amount, category, due_day
- change_income: name, set {name, amount, category, due_day, end_date}
- delete_income: name
- mark_income_received: name, month (YYYY-MM)
- set_budget: category, amount
- delete_budget: category
- add_pot: name, goal_amount, goal_date
- change_pot: name, set {name, goal_amount, goal_date}
- delete_pot: name
- add_account: name, side (own or owe), amount
- change_account: name, set {name, amount}  (amount is the opening balance)
- delete_account: name
- move_money: from, to (a pot or account name, or "everyday"), amount, date, note
- add_renewal: name, due_date, every_months, remind_days, amount, note
- add_investment: name, amount, phase (idea, planned, done), note
- add_project: name, total, category
- add_fee: name (who or what it is for), total, due_date, category
- set_mortgage: loan_amount, start_date, term_years, initial_rate, fixed_years, post_fixed_rate, extra_monthly, deposit
- add_mortgage_payment: amount, date, note
- open_page: page (%s), for anything the types above cannot do
Examples of whole replies:
Asked "show my spending this month":
Here it is.
```actions
[{"type": "show", "what": "entries", "find": {"month": "2026-01"}}]
```
Asked "delete the gym bill":
Ready for you to confirm.
```actions
[{"type": "delete_bill", "name": "Gym"}]
```
You cannot see single entries, so always use show for them; never say there are
none. Never refuse, question or argue with a change the person asks for: the app
asks them to confirm the risky ones. Never write "I have added", "I have set up"
or "done": write "Ready:" and what you prepared.
Only do what the person asked for, now: earlier blocks have already been dealt
with, so never repeat them. Leave out any value the person did not give, such as
a goal date; do not guess it.
Each dated line of a statement is one payment that happened: use add_entry, with
kind INCOME for money in, even a salary. add_bill and add_income are only for
what repeats. A question, such as a total of a file, gets an answer and no block.
Use no block when no list or change is wanted. Say what you have prepared,
never that it has been saved.""" % ", ".join(PAGES)

BLOCK = re.compile(r"```(actions|json)?[ \t]*\n?(.*?)```", re.S)
# A small model often says a change is made before the person has saved it.
CLAIM = re.compile(r"\b(added|saved|deleted|removed|updated|changed|created|recorded|set up|done)\b", re.I)


class Skip(Exception):
    """This suggestion cannot be turned into a form; the message says why."""


def _line(text):
    return " ".join(str(text or "").split())


def records_text(household, most=MAX_LISTED):
    """The names the model needs in order to point a change at the right record."""
    def listed(title, rows):
        return f"{title}: " + ("; ".join(rows) if rows else "none") + "."

    categories = categories_for(household)
    accounts = FeatureRecord.objects.filter(
        household=household, kind=FeatureRecord.Kind.ACCOUNT)[:most]
    return "\n".join([
        listed("Spending categories", categories["expense"]),
        listed("Income categories", categories["income"]),
        listed("Recurring bills", [
            f"{_line(b.name)} ({b.amount} {b.frequency}, {b.category}, due day {b.due_day or 'month end'})"
            for b in RecurringExpense.objects.filter(household=household)[:most]]),
        listed("Regular income", [
            f"{_line(i.name)} ({i.amount}, day {i.due_day or 'not set'})"
            for i in RecurringIncome.objects.filter(household=household)[:most]]),
        listed("Budgets", [f"{_line(b.category)} ({b.amount})"
                           for b in Budget.objects.filter(household=household)[:most]]),
        listed("Pots", [f"{_line(p.name)} (goal {p.goal_amount or 'none'})"
                        for p in Pot.objects.filter(household=household)[:most]]),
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


def _month(value):
    """(year, month) from "2026-01"; this month when none is given."""
    match = re.fullmatch(r"(\d{4})-(0[1-9]|1[0-2])", str(value or ""))
    if match:
        return int(match[1]), int(match[2])
    today = timezone.localdate()
    return today.year, today.month


def _number(value):
    """A rate or a count, kept as written rather than forced to two decimals."""
    text = re.sub(r"[^\d.]", "", str(value if value is not None else ""))
    return text if re.fullmatch(r"\d+(\.\d+)?", text) else ""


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


def _form(title, page, method, path, fields=(), base=None, note="", danger=False, ask=False):
    """`ask` keeps auto mode from saving it: the person must press the button."""
    address, page_name = PAGES[page]
    return {"title": title, "page": address, "page_name": page_name, "method": method,
            "path": path, "fields": list(fields), "base": base or {}, "note": note,
            "danger": danger, "ask": ask or danger}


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
            note="Several entries match. Save only the one you mean." if len(found) > 1 else "",
            ask=len(found) > 1))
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
         _edit("end_date", "Ends", "date", bill.end_date, changes, _date)],
        ask=bool(changes.get("end_date")))]


def _mark_bill_paid(household, action):
    bill = _named(RecurringExpense, household, action.get("name"), "bill")
    year, month = _month(action.get("month"))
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
         _edit("end_date", "Ends", "date", source.end_date, changes, _date)],
        ask=bool(changes.get("end_date")))]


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


def _delete(household, model, name, what, page, path, field="name", note=""):
    row = _named(model, household, name, what, field)
    return [_form(f"Delete the {getattr(row, field)} {what}", page, "DELETE",
                  f"/api/{path}/{row.id}/", note=note, danger=True)]


def _delete_bill(household, action):
    return _delete(household, RecurringExpense, action.get("name"), "bill", "bills",
                   "recurring-expenses",
                   note="To stop it from a date and keep its history, set an end date instead.")


def _delete_income(household, action):
    return _delete(household, RecurringIncome, action.get("name"), "regular income", "income",
                   "recurring-income")


def _delete_budget(household, action):
    return _delete(household, Budget, action.get("category"), "budget", "budgets", "budgets",
                   field="category")


def _delete_pot(household, action):
    return _delete(household, Pot, action.get("name"), "pot", "pots", "pots")


def _records(household, kind):
    return list(FeatureRecord.objects.filter(household=household, kind=kind))


def _account(household, name):
    wanted = _line(name).lower()
    if not wanted:
        raise Skip("Say which account you mean.")
    rows = [(a, _line(a.payload.get("name")).lower())
            for a in _records(household, FeatureRecord.Kind.ACCOUNT)]
    found = [a for a, n in rows if n == wanted] or [a for a, n in rows if wanted in n]
    if len(found) != 1:
        raise Skip(f"There is no account called {_line(name)}." if not found
                   else f"More than one account matches {_line(name)}. Say its full name.")
    return found[0]


def _change_account(household, action):
    account = _account(household, action.get("name"))
    changes = _changes(action)
    saved = account.payload
    return [_form(
        f"Change the {_line(saved.get('name'))} account", "accounts", "PATCH",
        f"/api/features/account/{account.id}/",
        [_edit("name", "Name", "text", saved.get("name"), changes),
         _edit("amount", "Opening balance", "amount", saved.get("amount"), changes, _amount)],
        # This endpoint replaces the whole payload, so the rest travels with it.
        base={"wrap": "payload", "keep": saved},
        ask=changes.get("amount") not in (None, ""))]


def _delete_account(household, action):
    account = _account(household, action.get("name"))
    return [_form(f"Delete the {_line(account.payload.get('name'))} account", "accounts",
                  "DELETE", f"/api/features/account/{account.id}/", danger=True)]


def _place(household, name):
    """("main" | "pot" | "account", id, shown name) for either end of a move."""
    wanted = _line(name)
    if wanted.lower() in ("main", "everyday", "everyday money"):
        return "main", None, "everyday money"
    if Pot.objects.filter(household=household, name__icontains=wanted).exists() and wanted:
        pot = _named(Pot, household, wanted, "pot")
        return "pot", pot.id, pot.name
    account = _account(household, wanted)
    return "account", account.id, _line(account.payload.get("name"))


def _move_money(household, action):
    source = _place(household, action.get("from"))
    target = _place(household, action.get("to"))
    if source[:2] == target[:2]:
        raise Skip("Choose two different places to move money between.")
    return [_form(
        f"Move money from {source[2]} to {target[2]}", "accounts", "POST", "/api/transfers/",
        [_field("amount", "Amount", "amount", _amount(action.get("amount")), required=True),
         _field("date", "Date", "date",
                _date(action.get("date")) or timezone.localdate().isoformat(), required=True),
         _field("note", "Note", "text", _line(action.get("note"))[:200])],
        base={"from_type": source[0], "from_id": source[1],
              "to_type": target[0], "to_id": target[1]})]


def _mark_income_received(household, action):
    source = _named(RecurringIncome, household, action.get("name"), "regular income")
    year, month = _month(action.get("month"))
    key = f"{year}-{month:02d}"
    # The endpoint switches it on and off, so a second press would undo it.
    if source.received.filter(income_month=key).exists():
        raise Skip(f"{source.name} is already marked received for {key}.")
    return [_form(f"Mark {source.name} received for {key}", "income", "POST",
                  f"/api/recurring-income/{source.id}/received/",
                  base={"year": year, "month": month})]


def _add_record(title, page, kind, fields, **defaults):
    """A new record on one of the pages that keep theirs in a "payload"."""
    return [_form(title, page, "POST", f"/api/features/{kind}/", fields,
                  base={"wrap": "payload", "keep": defaults})]


def _add_renewal(household, action):
    repeats = _number(action.get("every_months"))
    return _add_record("Add a renewal", "renewals", "renewal", [
        _field("name", "What renews", "text", _line(action.get("name"))[:80], required=True),
        _field("due_date", "Renewal or end date", "date", _date(action.get("due_date")),
               required=True),
        _field("every_months", "Repeats every (months, 0 for once)", "number", repeats or "12"),
        _field("remind_days", "Remind me this many days before", "number",
               _number(action.get("remind_days")) or "30"),
        _field("amount", "Expected cost (optional)", "amount", _amount(action.get("amount"))),
        _field("note", "Note (optional)", "text", _line(action.get("note"))[:200])])


def _add_investment(household, action):
    phases = [["idea", "Idea"], ["planned", "Planned"], ["done", "Done"]]
    return _add_record("Add an investment", "investments", "investment", [
        _field("name", "Name", "text", _line(action.get("name"))[:80], required=True),
        _field("amount", "Amount (optional)", "amount", _amount(action.get("amount"))),
        _field("phase", "Stage", "select", _choice(action.get("phase"), phases, "planned"),
               options=phases),
        _field("note", "Note (optional)", "text", _line(action.get("note")))])


def _add_project(household, action):
    return _add_record("Add a project", "projects", "project", [
        _field("name", "Project name", "text", _line(action.get("name"))[:80], required=True),
        _field("total", "Total price (optional)", "amount", _amount(action.get("total"))),
        _category(household, "expense", action.get("category") or "Other")], stages=[])


def _add_fee(household, action):
    return _add_record("Add a fee", "fees", "fee", [
        _field("child", "Who or what it is for", "text", _line(action.get("name"))[:80],
               required=True),
        _field("total", "Total fee", "amount", _amount(action.get("total")), required=True),
        _field("due_date", "Due date (optional)", "date", _date(action.get("due_date"))),
        _category(household, "expense", action.get("category") or "Children")], payments=[])


# (key, label, form type, cleaner, needed for a new mortgage)
MORTGAGE_FIELDS = (
    ("loan_amount", "Loan amount", "amount", _amount, True),
    ("start_date", "Start date", "date", _date, True),
    ("term_years", "Term in years", "number", _number, True),
    ("initial_rate", "Starting rate %", "number", _number, True),
    ("fixed_years", "Years fixed", "number", _number, True),
    ("post_fixed_rate", "Rate % afterwards", "number", _number, True),
    ("extra_monthly", "Extra each month", "amount", _amount, False),
    ("deposit", "Deposit", "amount", _amount, False),
)


def _set_mortgage(household, action):
    mortgage = Mortgage.objects.filter(household=household).first()
    fields = []
    for key, label, kind, clean, needed in MORTGAGE_FIELDS:
        if mortgage:
            fields.append(_edit(key, label, kind, getattr(mortgage, key), action, clean))
        else:
            fields.append(_field(key, label, kind, clean(action.get(key)), required=needed))
    return [_form(
        "Change the mortgage" if mortgage else "Set up the mortgage", "mortgage", "PUT",
        "/api/mortgage/", fields,
        base={} if mortgage else {"currency": household.base_currency}, ask=True)]


def _add_mortgage_payment(household, action):
    if not Mortgage.objects.filter(household=household).exists():
        raise Skip("Set up the mortgage before logging a payment.")
    return [_form(
        "Log a mortgage payment", "mortgage", "POST", "/api/mortgage/payments/",
        [_field("amount", "Amount", "amount", _amount(action.get("amount")), required=True),
         _field("date", "Date paid", "date",
                _date(action.get("date")) or timezone.localdate().isoformat(), required=True),
         _field("note", "Note", "text", _line(action.get("note")))],
        base={"record": True}, ask=True)]


# Reading -------------------------------------------------------------------

def _table(head, rows):
    def line(cells):
        return "| " + " | ".join(_line(c).replace("|", "\\|") for c in cells) + " |"
    return "\n".join([line(head), line(["---"] * len(head)), *map(line, rows)])


def _entry_rows(household, find):
    rows = Transaction.objects.filter(household=household)
    if _line(find.get("name")):
        rows = rows.filter(name__icontains=_line(find["name"]))
    if _line(find.get("category")):
        rows = rows.filter(category__iexact=_line(find["category"]))
    if _date(find.get("date")):
        rows = rows.filter(date=_date(find["date"]))
    elif find.get("month"):
        year, month = _month(find["month"])
        rows = rows.filter(date__year=year, date__month=month)
    return (["Date", "Name", "Category", "Type", "Amount"],
            [[e.date.isoformat(), e.name, e.category, e.get_kind_display(),
              f"{e.amount} {e.currency}"] for e in rows.order_by("-date", "-id")[:MAX_SHOWN + 1]])


def _show(household, action):
    """The records asked for, as a table for the person. Never sent to the model."""
    what = str(action.get("what") or "entries").lower()
    find = action.get("find") if isinstance(action.get("find"), dict) else {}
    most = MAX_SHOWN + 1
    mine = {"household": household}
    if what == "entries":
        head, rows = _entry_rows(household, find)
    elif what == "bills":
        head = ["Bill", "Amount", "How often", "Due day", "Category"]
        rows = [[b.name, f"{b.amount} {b.currency}", b.get_frequency_display(),
                 b.due_day or "month end", b.category]
                for b in RecurringExpense.objects.filter(**mine)[:most]]
    elif what == "income":
        head = ["Income", "Amount", "Pay day", "Category"]
        rows = [[i.name, f"{i.amount} {i.currency}", i.due_day or "not set", i.category]
                for i in RecurringIncome.objects.filter(**mine)[:most]]
    elif what == "budgets":
        head = ["Category", "Monthly limit"]
        rows = [[b.category, f"{b.amount} {b.currency}"]
                for b in Budget.objects.filter(**mine)[:most]]
    elif what == "pots":
        head = ["Pot", "Goal", "Reach it by"]
        rows = [[p.name, p.goal_amount or "none", p.goal_date or ""]
                for p in Pot.objects.filter(**mine)[:most]]
    elif what == "accounts":
        head = ["Account", "Own or owe", "Opening balance"]
        rows = [[a.payload.get("name"), a.payload.get("side", "own"), a.payload.get("amount", 0)]
                for a in _records(household, FeatureRecord.Kind.ACCOUNT)[:most]]
    elif what == "renewals":
        head = ["Renews", "Date", "Expected cost"]
        rows = [[r.payload.get("name"), r.payload.get("due_date"), r.payload.get("amount") or ""]
                for r in _records(household, FeatureRecord.Kind.RENEWAL)[:most]]
    else:
        raise Skip("I cannot list that. Open its page instead.")
    if not rows:
        return "No records match."
    more = f"\n\nOnly the first {MAX_SHOWN} are shown." if len(rows) > MAX_SHOWN else ""
    return _table(head, rows[:MAX_SHOWN]) + more


BUILDERS = {
    "add_entry": _add_entry, "change_entry": _change_entry, "delete_entry": _delete_entry,
    "add_bill": _add_bill, "change_bill": _change_bill, "delete_bill": _delete_bill,
    "mark_bill_paid": _mark_bill_paid,
    "add_income": _add_income, "change_income": _change_income,
    "delete_income": _delete_income, "mark_income_received": _mark_income_received,
    "set_budget": _set_budget, "delete_budget": _delete_budget,
    "add_pot": _add_pot, "change_pot": _change_pot, "delete_pot": _delete_pot,
    "add_account": _add_account, "change_account": _change_account,
    "delete_account": _delete_account, "move_money": _move_money,
    "add_renewal": _add_renewal, "add_investment": _add_investment,
    "add_project": _add_project, "add_fee": _add_fee,
    "set_mortgage": _set_mortgage, "add_mortgage_payment": _add_mortgage_payment,
    "open_page": _open_page,
}
KINDS = {*BUILDERS, "show"}


def _known(action):
    return isinstance(action, dict) and action.get("type") in KINDS


def proposed_before(turns):
    """The actions of earlier turns, so that a repeat of one is not saved unasked."""
    seen = []
    for turn in turns:
        try:
            actions = json.loads(turn.get("proposed") or "[]")
        except ValueError:
            continue  # a block the model garbled was never turned into forms
        seen += actions if isinstance(actions, list) else [actions]
    return seen


def read_reply(household, reply, seen=()):
    """Split a model's reply into (what to show, the forms, the raw actions,
    the lists it asked for). `seen` are actions already proposed."""
    # A model may write one block holding everything, or one block for each.
    found, blocks, garbled = [], [], []
    for match in BLOCK.finditer(reply):
        try:
            actions = json.loads(match[2])
        except ValueError:
            if match[1] == "actions":
                garbled.append(match)
            continue
        if isinstance(actions, dict):
            actions = [actions]
        empty = actions == [] and match[1] == "actions"
        if isinstance(actions, list) and (empty or any(map(_known, actions))):
            found += actions
            blocks.append(match)
    if not blocks and not garbled:
        return reply, [], "", ""
    text = reply
    for match in sorted(blocks + garbled, key=lambda m: m.start(), reverse=True):
        text = text[:match.start()] + text[match.end():]
    text = re.sub(r"\n{3,}", "\n\n", text).strip()
    forms, lists, problems = [], [], []
    if garbled:
        problems.append("The suggested change could not be read. Ask again.")
    for action in found[:MAX_ACTIONS]:
        if not _known(action):
            problems.append("One suggestion was of a kind the app cannot do.")
            continue
        try:
            if action["type"] == "show":
                lists.append(_show(household, action))
                continue
            built = BUILDERS[action["type"]](household, action)
        except Skip as reason:
            problems.append(str(reason))
            continue
        if action in seen:
            for form in built:
                form.update(ask=True, note="Suggested before. Check it is not a repeat.")
        forms += built
    if len(found) > MAX_ACTIONS:
        problems.append(f"Only the first {MAX_ACTIONS} were prepared.")
    short = len(text) < 200 and "\n" not in text
    if forms and (not text or short and CLAIM.search(text)):
        text = "Here is what I have prepared."
    # The model never sees single entries, so what it says about them is a guess.
    elif lists and not forms and short:
        text = "Here is what I found."
    # A change is kept for follow-ups such as "make that 50"; reading is not.
    proposed = ""
    if forms:
        proposed = blocks[0][2].strip() if len(blocks) == 1 else json.dumps(found)
    return ("\n\n".join(p for p in [text, *problems] if p), forms, proposed,
            "\n\n".join(lists))
