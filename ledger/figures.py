"""The household's money figures, computed in one place so the dashboard,
ledger, reports, net worth and assistant can never disagree."""
from datetime import date
from decimal import Decimal

from django.utils import timezone

from .common import payload_number
from .fx import base_converter
from .models import (FeatureRecord, Pot, RecurringExpense, Transaction, Transfer,
                     day_in_month)
from .years import month_range

ZERO = Decimal("0")


def month_totals(household, months, convert=None):
    """{(year, month): {"income", "expenses", "savings"}} in base currency for
    the given consecutive months; months with nothing in them are left out.

    Expenses are the recorded transactions plus every bill active that month.
    Bills only count once their month has begun.
    """
    convert = convert or base_converter(household)
    totals = {}

    def row(key):
        return totals.setdefault(key, {"income": ZERO, "expenses": ZERO})

    if not months:
        return totals
    first, last = date(*months[0], 1), day_in_month(*months[-1])
    for tx in Transaction.objects.filter(
            household=household, date__range=(first, last)).only(
            "date", "kind", "amount", "currency"):
        key = (tx.date.year, tx.date.month)
        amount = convert(tx.amount, tx.currency, tx.date)
        if tx.kind in Transaction.INCOME_KINDS:
            row(key)["income"] += amount
        elif tx.kind in Transaction.EXPENSE_KINDS:
            row(key)["expenses"] += amount

    today = timezone.localdate()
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

    def add(account_id, day, label, amount):
        moves.setdefault(account_id, []).append((day, label, amount))

    for transfer in Transfer.objects.filter(household=household):
        if transfer.from_type == Transfer.Place.ACCOUNT:
            add(transfer.from_id, transfer.date, f"Moved to {transfer.to_label}",
                -transfer.amount)
        if transfer.to_type == Transfer.Place.ACCOUNT:
            add(transfer.to_id, transfer.date, f"Moved from {transfer.from_label}",
                transfer.amount)
    for tx in Transaction.objects.filter(household=household, account_id__isnull=False):
        amount = convert(tx.amount, tx.currency, tx.date)
        add(tx.account_id, tx.date, tx.name or tx.category,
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
    """[{id, name, side, opening, balance}] with Decimal amounts.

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
            "opening": opening,
            "balance": (opening - change if side == "owe" else opening + change)
            + _adjustment(record.payload, convert),
        })
    return rows
