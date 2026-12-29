"""Changing the household's base currency without silently revaluing money.

Stored rates say what one unit of a currency is worth in the base currency, so
a new base needs them restated. A rate for the new currency is enough to work
that out for every other rate.
"""
from decimal import Decimal

from django.db import transaction
from rest_framework.exceptions import ValidationError

from .models import (Budget, ExchangeRate, FeatureRecord, Mortgage, RecurringExpense,
                     RecurringIncome, Transaction)

SMALLEST, LARGEST = Decimal("0.000001"), Decimal("999999.999999")


def currencies_in_use(household):
    used = set()
    for model in (Transaction, RecurringExpense, RecurringIncome, Budget, Mortgage):
        used.update(model.objects.filter(household=household)
                    .values_list("currency", flat=True).distinct())
    for payload in FeatureRecord.objects.filter(household=household).values_list(
            "payload", flat=True):
        if isinstance(payload.get("currency"), str) and payload["currency"]:
            used.add(payload["currency"])
    return used


def _clamp(value):
    return min(max(value, SMALLEST), LARGEST).quantize(SMALLEST)


@transaction.atomic
def rebase_rates(household, new):
    """Restate the rate table for a move to `new`, or 400 {detail} when some
    amount would be left without a rate."""
    old = household.base_currency
    rates = list(ExchangeRate.objects.filter(household=household).order_by("date"))
    to_new = [r for r in rates if r.currency == new]
    foreign = currencies_in_use(household) - {new}
    if foreign and not to_new:
        raise ValidationError({
            "detail": f"Add an exchange rate for {new} first (Settings, Money). Without "
                      f"it, amounts in {', '.join(sorted(foreign))} could not be converted."})
    missing = sorted(foreign - {old} - {r.currency for r in rates})
    if missing:
        raise ValidationError({
            "detail": f"Add an exchange rate for {', '.join(missing)} before changing "
                      "the main currency."})
    if not to_new:
        # Nothing to restate from, and nothing that needs converting.
        ExchangeRate.objects.filter(household=household).delete()
        return

    def new_in_old(day):
        earlier = [r for r in to_new if r.date <= day]
        return (earlier[-1] if earlier else to_new[0]).rate

    for rate in rates:
        if rate.currency != new:
            rate.rate = _clamp(rate.rate / new_in_old(rate.date))
            rate.save(update_fields=["rate"])
    for rate in to_new:
        ExchangeRate.objects.update_or_create(
            household=household, currency=old, date=rate.date,
            defaults={"rate": _clamp(Decimal("1") / rate.rate)})
        rate.delete()
