"""Entries that other pages keep in step with the books.

A fee payment, a paid project stage, a mortgage payment, a matured T-bill's
profit or an interest entry can also count as spending or income. It does so
through one ordinary transaction tagged with where it came from, so totals,
budgets and account balances include it without any second calculation.
"""
import secrets
from datetime import date
from decimal import Decimal

from django.utils import timezone

from .common import payload_number
from .models import FeatureRecord, Pot, Transaction, day_in_month
from .years import ensure_open

PAGES = {"fee": "Fees", "stage": "Property and projects", "mortgage": "Mortgage",
         "tbill": "T-Bills", "return": "Investments"}


def page_name(source):
    return PAGES.get(source.split(":")[0], "another")


def set_entry(household, user, source, spec):
    """Create, update or (spec None) remove the transaction tagged `source`."""
    entry = Transaction.objects.filter(household=household, source=source).first()
    if spec is None:
        if entry is not None:
            ensure_open(household, entry.date)
            entry.delete()
        return
    if entry is None:
        ensure_open(household, spec["date"])
        Transaction.objects.create(
            household=household, created_by=user, source=source, **spec)
        return
    changed = [k for k, v in spec.items() if getattr(entry, k) != v]
    if changed:
        ensure_open(household, entry.date, spec["date"])
        for key in changed:
            setattr(entry, key, spec[key])
        entry.save()


def _day(value):
    try:
        return date.fromisoformat(value)
    except (TypeError, ValueError):
        return timezone.localdate()


def _account(household, value):
    """A payload's account id, ignored unless it is a real account."""
    if isinstance(value, bool) or not str(value or "").isdigit():
        return None
    found = FeatureRecord.objects.filter(
        household=household, kind=FeatureRecord.Kind.ACCOUNT, pk=int(value)).exists()
    return int(value) if found else None


def _spec(household, *, day, kind, category, name, amount, currency, account_id):
    if amount is None or not 0 < amount < Decimal("100000000"):
        return None
    return {"date": day, "kind": kind, "category": str(category)[:40],
            "name": str(name)[:80], "amount": amount.quantize(Decimal("0.01")),
            "currency": currency or household.base_currency,
            "account_id": _account(household, account_id)}


def stamp_ids(kind, payload):
    """Give each fee payment and project stage a lasting id to be linked by."""
    key = {"fee": "payments", "project": "stages"}.get(kind)
    for item in (payload.get(key) or []) if key else []:
        if not str(item.get("id") or "").isalnum():
            item["id"] = secrets.token_hex(6)
        if kind == "project" and item.get("done") and not item.get("paid_on"):
            item["paid_on"] = timezone.localdate().isoformat()
        elif kind == "project" and not item.get("done"):
            item.pop("paid_on", None)


def _wanted(household, record):
    """{source: spec} for everything this record should have in the books."""
    p, kind = record.payload, record.kind
    wanted = {}
    if kind == "fee":
        name = p.get("child") or p.get("name") or "Fee"
        for item in p.get("payments") or []:
            if item.get("record"):
                wanted[f"fee:{record.pk}:{item['id']}"] = _spec(
                    household, day=_day(item.get("date")), kind="EXPENSE",
                    category=p.get("category") or "Children", name=f"{name} fee",
                    amount=payload_number(item, "amount"), currency=p.get("currency"),
                    account_id=item.get("account_id"))
    elif kind == "project":
        for item in p.get("stages") or []:
            if item.get("done") and item.get("record"):
                wanted[f"stage:{record.pk}:{item['id']}"] = _spec(
                    household, day=_day(item.get("paid_on")), kind="EXPENSE",
                    category=p.get("category") or "Other",
                    name=f"{p.get('name', 'Project')}: {item.get('label') or 'stage'}",
                    amount=payload_number(item, "amount"), currency=p.get("currency"),
                    account_id=item.get("account_id"))
    elif kind == "t-bill" and p.get("cashed_on") and p.get("record"):
        wanted[f"tbill:{record.pk}"] = _spec(
            household, day=_day(p.get("cashed_on")), kind="INCOME", category="Interest",
            name=f"{p.get('name', 'T-bill')} profit",
            amount=payload_number(p, "profit"), currency=p.get("currency"),
            account_id=p.get("account_id"))
    elif kind == "return" and p.get("record"):
        year, month = (int(part) for part in p["month"].split("-"))
        wanted[f"return:{record.pk}"] = _spec(
            household, day=min(day_in_month(year, month), timezone.localdate()),
            kind="INCOME", category="Interest", name=f"{p.get('name', 'Savings')} interest",
            amount=payload_number(p, "amount"), currency=p.get("currency"),
            account_id=p.get("account_id"))
    return {source: spec for source, spec in wanted.items() if spec}


def _existing(household, kind, pk):
    prefix = {"fee": "fee", "project": "stage", "t-bill": "tbill", "return": "return"}.get(kind)
    if prefix is None:
        return []
    if prefix in ("fee", "stage"):
        rows = Transaction.objects.filter(household=household, source__startswith=f"{prefix}:{pk}:")
    else:
        rows = Transaction.objects.filter(household=household, source=f"{prefix}:{pk}")
    return list(rows.values_list("source", flat=True))


def _keep_one_joint(household, record):
    others = FeatureRecord.objects.filter(
        household=household, kind=FeatureRecord.Kind.ACCOUNT).exclude(pk=record.pk)
    for other in others:
        if other.payload.get("joint"):
            other.payload = {**other.payload, "joint": False}
            other.save(update_fields=["payload", "updated_at"])


def sync_record(household, user, record):
    if record.kind == FeatureRecord.Kind.ACCOUNT and record.payload.get("joint"):
        _keep_one_joint(household, record)
    wanted = _wanted(household, record)
    for source in _existing(household, record.kind, record.pk):
        if source not in wanted:
            set_entry(household, user, source, None)
    for source, spec in wanted.items():
        set_entry(household, user, source, spec)


def remove_record(household, user, record):
    if record.kind == FeatureRecord.Kind.ACCOUNT:
        Pot.objects.filter(household=household, account_id=record.pk).update(account_id=None)
    for source in _existing(household, record.kind, record.pk):
        set_entry(household, user, source, None)


def sync_mortgage_payment(household, user, payment, record, account_id):
    """record None keeps the present choice, for edits that do not mention it."""
    source = f"mortgage:{payment.pk}"
    entry = Transaction.objects.filter(household=household, source=source).first()
    if record is None:
        record = entry is not None
    if account_id is False:
        account_id = entry.account_id if entry else None
    mortgage = getattr(household, "mortgage", None)
    spec = _spec(
        household, day=payment.date, kind="EXPENSE", category="Housing",
        name="Mortgage payment", amount=payment.amount,
        currency=mortgage.currency if mortgage else None,
        account_id=account_id) if record else None
    set_entry(household, user, source, spec)
