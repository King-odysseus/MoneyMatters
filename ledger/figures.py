"""The household's money figures, computed in one place so the dashboard,
ledger, reports, net worth and assistant can never disagree."""
from datetime import date
from decimal import Decimal

from django.utils import timezone

from .common import payload_number
from .fx import base_converter
from .models import (FeatureRecord, Pot, RecurringExpense, RecurringIncome, Transaction,
                     Transfer, day_in_month)
from .years import month_range, previous_month

ZERO = Decimal("0")


def month_totals(household, months, convert=None, until=None):
    """{(year, month): {"income", "expenses", "savings"}} in base currency for
    the given consecutive months; months with nothing in them are left out.

    Expenses are the recorded transactions plus every bill active that month.
    Bills only count once their month has begun. `until` leaves out entries and
    bill months after that day.
    """
    convert = convert or base_converter(household)
    totals = {}

    def row(key):
        return totals.setdefault(key, {"income": ZERO, "expenses": ZERO})

    if not months:
        return totals
    first, last = date(*months[0], 1), day_in_month(*months[-1])
    if until is not None:
        last = min(last, until)
    for tx in Transaction.objects.filter(
            household=household, date__range=(first, last)).only(
            "date", "kind", "amount", "currency"):
        key = (tx.date.year, tx.date.month)
        amount = convert(tx.amount, tx.currency, tx.date)
        if tx.kind in Transaction.INCOME_KINDS:
            row(key)["income"] += amount
        elif tx.kind in Transaction.EXPENSE_KINDS:
            row(key)["expenses"] += amount

    today = until or timezone.localdate()
    bills = list(RecurringExpense.objects.filter(household=household))
    for year, month in months:
        if (year, month) > (today.year, today.month):
            continue
        for bill in bills:
            if bill.active_in(year, month):
                row((year, month))["expenses"] += convert(
                    bill.amount_in(year, month), bill.currency, date(year, month, 1))
    for values in totals.values():
        values["savings"] = values["income"] - values["expenses"]
    return totals


def savings_before(household, month, convert=None):
    """Everything saved (income less spending) in all months before `month`:
    the balance a financial year opens with."""
    starts = [d for d in (
        Transaction.objects.filter(household=household)
        .order_by("date").values_list("date", flat=True).first(),
        RecurringExpense.objects.filter(household=household)
        .order_by("start_date").values_list("start_date", flat=True).first(),
    ) if d is not None]
    if not starts:
        return ZERO
    first = min(starts)
    months = [m for m in month_range((first.year, first.month), month) if m != month]
    return sum((v["savings"] for v in month_totals(household, months, convert).values()), ZERO)


def pot_balances(household, convert=None):
    """{pot id: balance} from pot transactions and transfers."""
    convert = convert or base_converter(household)
    balances = {pk: ZERO for pk in
                Pot.objects.filter(household=household).values_list("id", flat=True)}
    for tx in Transaction.objects.filter(household=household, pot__isnull=False).only(
            "pot_id", "kind", "amount", "currency", "date"):
        amount = convert(tx.amount, tx.currency, tx.date)
        balances[tx.pot_id] = balances.get(tx.pot_id, ZERO) + (-amount if tx.is_expense else amount)
    for transfer in Transfer.objects.filter(household=household):
        if transfer.from_type == Transfer.Place.POT and transfer.from_id in balances:
            balances[transfer.from_id] -= transfer.amount
        if transfer.to_type == Transfer.Place.POT and transfer.to_id in balances:
            balances[transfer.to_id] += transfer.amount
    return balances


def pot_homes(household):
    """{pot id: id of the account its money is kept in}, for pots kept in one."""
    return dict(Pot.objects.filter(household=household, account_id__isnull=False)
                .values_list("id", "account_id"))


def joint_account_id(household):
    """The account the household marked as its joint account, or None."""
    for record in FeatureRecord.objects.filter(
            household=household, kind=FeatureRecord.Kind.ACCOUNT).order_by("id"):
        if record.payload.get("joint") is True:
            return record.id
    return None


def safe_to_spend(household, month, convert=None):
    """What this month's income leaves for everyday use.

    Money put into a pot is no longer spendable, and spending from a pot was
    set aside earlier, so it must not be taken off a second time.
    """
    convert = convert or base_converter(household)
    totals = month_totals(household, [month], convert).get(month, {})
    result = totals.get("income", ZERO) - totals.get("expenses", ZERO)
    first, last = date(*month, 1), day_in_month(*month)
    for tx in Transaction.objects.filter(
            household=household, date__range=(first, last),
            kind__in=(Transaction.Kind.REFUND_TO_POT, Transaction.Kind.EXPENSE_FROM_POT)):
        amount = convert(tx.amount, tx.currency, tx.date)
        result += amount if tx.kind == Transaction.Kind.EXPENSE_FROM_POT else -amount
    everyday = {(Transfer.Place.MAIN, None), (Transfer.Place.ACCOUNT, joint_account_id(household))}
    for transfer in Transfer.objects.filter(household=household, date__range=(first, last)):
        source = (transfer.from_type, transfer.from_id)
        target = (transfer.to_type, transfer.to_id)
        if source in everyday and target[0] == Transfer.Place.POT:
            result -= transfer.amount
        elif target in everyday and source[0] == Transfer.Place.POT:
            result += transfer.amount
    return result


def unpaid_bills(household, account_id, convert=None):
    """Bills from the past year up to this month that are not marked paid and
    are not set to come out of some other account."""
    convert = convert or base_converter(household)
    today = timezone.localdate()
    total = ZERO
    months = list(month_range((today.year - 1, today.month), (today.year, today.month)))[1:]
    for bill in RecurringExpense.objects.filter(household=household):
        if bill.account_id not in (None, account_id):
            continue
        for year, month in months:
            if bill.active_in(year, month) and not bill.paid_in(year, month):
                total += convert(bill.amount_in(year, month), bill.currency,
                                 date(year, month, 1))
    return total


def joint_account_summary(household, convert=None):
    """The joint account's balance and how much of it is already spoken for,
    or None when no account is marked as joint."""
    convert = convert or base_converter(household)
    chosen = joint_account_id(household)
    row = next((r for r in account_balances(household, convert) if r["id"] == chosen), None)
    if row is None:
        return None
    balances = pot_balances(household, convert)
    in_pots = sum((balances.get(pot_id, ZERO)
                   for pot_id, home in pot_homes(household).items() if home == chosen), ZERO)
    bills = unpaid_bills(household, chosen, convert)
    return {"id": chosen, "name": row["name"], "balance": row["balance"],
            "in_pots": in_pots, "unpaid_bills": bills,
            "free": row["balance"] - in_pots - bills}


def payload_base(payload, key, convert, on_date=None):
    """A payload money value in base currency; zero when missing."""
    value = payload_number(payload, key)
    if value is None:
        return ZERO
    currency = payload.get("currency")
    if not isinstance(currency, str) or not currency:
        return value
    return convert(value, currency, on_date or timezone.localdate())


def account_movements(household, convert=None):
    """{account id: [(date, label, amount)]}, the amount being money into (+)
    or out of (-) that account, in base currency."""
    convert = convert or base_converter(household)
    moves = {}
    held = pot_homes(household)

    def add(account_id, day, label, amount):
        moves.setdefault(account_id, []).append((day, label, amount))

    def account_of(place, place_id):
        if place == Transfer.Place.ACCOUNT:
            return place_id
        return held.get(place_id) if place == Transfer.Place.POT else None

    for transfer in Transfer.objects.filter(household=household):
        source = account_of(transfer.from_type, transfer.from_id)
        target = account_of(transfer.to_type, transfer.to_id)
        # Between an account and a pot kept inside it, no money goes anywhere.
        if source == target:
            continue
        if source is not None:
            add(source, transfer.date, f"Moved to {transfer.to_label}", -transfer.amount)
        if target is not None:
            add(target, transfer.date, f"Moved from {transfer.from_label}", transfer.amount)
    for tx in Transaction.objects.filter(household=household):
        home = held.get(tx.pot_id)
        account_id = tx.account_id
        if tx.kind == Transaction.Kind.REFUND_TO_POT:
            # Setting money aside inside the same account only earmarks it.
            if account_id == home:
                continue
        elif account_id is None and tx.pot_id is not None:
            # Spending from, or interest on, a pot reaches the account holding it.
            account_id = home
        if account_id is None:
            continue
        amount = convert(tx.amount, tx.currency, tx.date)
        add(account_id, tx.date, tx.name or tx.category,
            -amount if tx.is_expense else amount)
    for bill in RecurringExpense.objects.filter(household=household):
        for key, account_id in bill.paid_from.items():
            year, month = (int(part) for part in key.split("-"))
            if key in bill.paid_months and bill.active_in(year, month):
                day = bill.occurrences(year, month)[0]
                add(account_id, day, bill.name,
                    -convert(bill.amount_in(year, month), bill.currency, day))
    # A cashed T-bill pays its face value back; the profit is its own entry.
    for record in FeatureRecord.objects.filter(household=household, kind="t-bill"):
        payload = record.payload
        account_id = str(payload.get("account_id") or "")
        if payload.get("cashed_on") and account_id.isdigit():
            add(int(account_id), date.fromisoformat(payload["cashed_on"]),
                f"{payload.get('name', 'T-bill')} cashed",
                payload_base(payload, "face", convert))
    return moves


def _adjustment(payload, convert):
    """The signed correction that made a balance match the bank's figure."""
    text = str(payload.get("adjust") or "0")
    size = payload_base({**payload, "adjust": text.removeprefix("-")}, "adjust", convert)
    return -size if text.startswith("-") else size


def account_balances(household, convert=None):
    """[{id, name, side, joint, opening, balance}] with Decimal amounts.

    Money into an account you own raises it; money into a debt pays it down,
    so the sign flips for the "owe" side.
    """
    convert = convert or base_converter(household)
    moves = account_movements(household, convert)
    rows = []
    for record in FeatureRecord.objects.filter(
            household=household, kind=FeatureRecord.Kind.ACCOUNT).order_by("id"):
        side = "owe" if record.payload.get("side") == "owe" else "own"
        opening = payload_base(record.payload, "amount", convert)
        change = sum((amount for _day, _label, amount in moves.get(record.id, [])), ZERO)
        rows.append({
            "id": record.id, "name": str(record.payload.get("name", "")), "side": side,
            # Debts are never joint, whatever an old record says.
            "joint": side == "own" and record.payload.get("joint") is True,
            "opening": opening,
            "rate": record.payload.get("rate"),
            "min_payment": record.payload.get("min_payment"),
            "balance": (opening - change if side == "owe" else opening + change)
            + _adjustment(record.payload, convert),
        })
    return rows


def _next_month(year, month):
    return (year + 1, 1) if month == 12 else (year, month + 1)


def next_payday(household, today):
    """(date, income name) of the soonest regular income after today, or None
    when no regular income has a pay day set. Today itself is left out: pay
    that lands today is already in the balance or about to be."""
    candidates = []
    for income in RecurringIncome.objects.filter(household=household, due_day__isnull=False):
        for year, month in ((today.year, today.month), _next_month(today.year, today.month)):
            day = day_in_month(year, month, income.due_day)
            if day > today and income.active_in(year, month) and day >= income.start_date:
                candidates.append((day, income.name))
                break
    return min(candidates, default=None)


def bills_before(household, until, account_id=None, convert=None, today=None):
    """[{name, amount, due_date}] for each unpaid bill falling due before
    `until`, oldest first, going back a year so late ones are included.
    Bills set to come out of an account other than `account_id` are left out."""
    convert = convert or base_converter(household)
    today = today or timezone.localdate()
    last = (until.year, until.month)
    first = (today.year - 1, today.month)
    months = list(month_range(first, last))[1:]
    rows = []
    for bill in RecurringExpense.objects.filter(household=household):
        if bill.account_id not in (None, account_id):
            continue
        for year, month in months:
            if not bill.active_in(year, month) or bill.paid_in(year, month):
                continue
            days = bill.occurrences(year, month)
            # A weekly bill's month total is shared out over its weeks.
            each = convert(bill.amount_in(year, month), bill.currency,
                           date(year, month, 1)) / len(days)
            rows.extend({"name": bill.name, "amount": each, "due_date": day}
                        for day in days if day < until)
    return sorted(rows, key=lambda r: (r["due_date"], r["name"]))


def until_payday(household, convert=None, today=None):
    """What is left to live on until the next pay day, or None without one.

    The starting figure is the joint account less the pots kept in it when a
    joint account is set up, otherwise what this month's income has left
    (see safe_to_spend). Every unpaid bill due before pay day comes off.
    """
    convert = convert or base_converter(household)
    today = today or timezone.localdate()
    payday = next_payday(household, today)
    if payday is None:
        return None
    day, income_name = payday
    joint = joint_account_summary(household, convert)
    if joint is not None:
        start, source = joint["balance"] - joint["in_pots"], "joint"
        account_id = joint["id"]
    else:
        start, source = safe_to_spend(household, (today.year, today.month), convert), "month"
        account_id = None
    bills = bills_before(household, day, account_id, convert, today)
    owed = sum((b["amount"] for b in bills), ZERO)
    days = (day - today).days
    left = start - owed
    return {
        "payday": day, "income_name": income_name, "days": days,
        "source": source, "account_name": joint["name"] if joint else None,
        "start": start, "bills": bills, "bills_total": owed, "left": left,
        # Nothing to share out when the money has already run out.
        "per_day": left / days if left > ZERO else ZERO,
    }


def pot_savings(household, month):
    """Money moved into pots that month, less money moved back out."""
    first, last = date(*month, 1), day_in_month(*month)
    net = ZERO
    for transfer in Transfer.objects.filter(household=household, date__range=(first, last)):
        if transfer.to_type == Transfer.Place.POT:
            net += transfer.amount
        if transfer.from_type == Transfer.Place.POT:
            net -= transfer.amount
    return net


def month_review(household, convert=None, today=None):
    """Last month next to the month before it, for the summary on Home:
    {"last": {...}, "before": {...}} with year, month, income, expenses,
    savings and into_pots. Months with no figures show zeros."""
    convert = convert or base_converter(household)
    today = today or timezone.localdate()
    last = previous_month(today)
    before = previous_month(date(*last, 1))
    totals = month_totals(household, [before, last], convert)

    def row(month):
        figures = totals.get(month, {})
        return {"year": month[0], "month": month[1],
                "income": figures.get("income", ZERO),
                "expenses": figures.get("expenses", ZERO),
                "savings": figures.get("savings", ZERO),
                "into_pots": pot_savings(household, month)}

    return {"last": row(last), "before": row(before)}


CENT = Decimal("0.01")


def shared_balances(household, convert=None):
    """Who owes whom for shared costs paid from someone's own money.

    Each such cost is split equally between every member. A settlement from
    A to B counts as A paying B back. Returns {"members": [{id, name, paid,
    share, settled, net}], "suggestions": [{from, to, amount}]} where a
    positive net means the household owes that person.
    """
    from accounts.models import UserProfile  # accounts imports ledger models

    convert = convert or base_converter(household)
    members = list(UserProfile.objects.filter(household=household).order_by("id"))
    if not members:
        return {"members": [], "suggestions": []}
    ids = {m.id for m in members}
    paid = {m.id: ZERO for m in members}
    settled = {m.id: ZERO for m in members}
    total = ZERO
    for tx in Transaction.objects.filter(household=household, paid_by__in=ids,
                                         kind=Transaction.Kind.EXPENSE):
        amount = convert(tx.amount, tx.currency, tx.date)
        paid[tx.paid_by_id] += amount
        total += amount
    for record in FeatureRecord.objects.filter(household=household,
                                               kind=FeatureRecord.Kind.SETTLEMENT):
        giver, taker = record.payload.get("from"), record.payload.get("to")
        if giver not in ids or taker not in ids or giver == taker:
            continue
        amount = Decimal(str(record.payload.get("amount", 0)))
        settled[giver] += amount
        settled[taker] -= amount
    share = total / len(members)
    rows = [{"id": m.id, "name": m.display_name, "paid": paid[m.id], "share": share,
             "settled": settled[m.id], "net": paid[m.id] - share + settled[m.id]}
            for m in members]
    return {"members": rows, "suggestions": _settle_up(rows)}


def _settle_up(rows):
    """The fewest payments that bring everyone to zero: whoever owes most pays
    whoever is owed most, until nothing worth a penny is left."""
    owed = sorted(([r["net"], r["id"]] for r in rows if r["net"] >= CENT), reverse=True)
    owing = sorted([-r["net"], r["id"]] for r in rows if r["net"] <= -CENT)
    owing.sort(reverse=True)
    moves = []
    while owed and owing:
        amount = min(owed[0][0], owing[0][0])
        moves.append({"from": owing[0][1], "to": owed[0][1],
                      "amount": amount.quantize(CENT)})
        owed[0][0] -= amount
        owing[0][0] -= amount
        if owed[0][0] < CENT:
            owed.pop(0)
        if owing[0][0] < CENT:
            owing.pop(0)
    return moves
