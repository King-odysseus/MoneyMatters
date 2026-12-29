"""Manual foreign-exchange rates and conversion to the household's base currency.

No external API: the household types its own rates on the Configuration page.
A rate row means "1 unit of `currency` is worth `rate` base units on `date`".
When converting an amount, the newest rate on or before the transaction date
wins, so a rate set later never rewrites history; if no rate exists yet, the
conversion falls back to 1 (the amount is stored as-is) instead of failing.
"""
from decimal import Decimal

from django.db.models import Q

from .models import ExchangeRate

# Codes the currency pickers offer. A small fixed list keeps the UI simple and
# avoids the never-ending "which currency is missing" problem of full ISO lists.
CURRENCIES = [
    ("GBP", "British pound"),
    ("EUR", "Euro"),
    ("USD", "US dollar"),
    ("CHF", "Swiss franc"),
    ("CAD", "Canadian dollar"),
    ("AUD", "Australian dollar"),
    ("INR", "Indian rupee"),
    # African currencies. Codes follow ISO 4217; XOF/XAF are the CFA francs
    # shared by several countries, so each label names a representative
    # region rather than one country.
    ("NGN", "Nigerian naira"),
    ("GHS", "Ghanaian cedi"),
    ("KES", "Kenyan shilling"),
    ("ZAR", "South African rand"),
    ("ETB", "Ethiopian birr"),
    ("UGX", "Ugandan shilling"),
    ("TZS", "Tanzanian shilling"),
    ("MAD", "Moroccan dirham"),
    ("XOF", "West African CFA franc"),
    ("XAF", "Central African CFA franc"),
    ("ZMW", "Zambian kwacha"),
    ("MZN", "Mozambican metical"),
    ("MUR", "Mauritian rupee"),
    ("BWP", "Botswana pula"),
    ("NAD", "Namibian dollar"),
    ("DZD", "Algerian dinar"),
    ("TND", "Tunisian dinar"),
    ("EGP", "Egyptian pound"),
    ("RWF", "Rwandan franc"),
]
CURRENCY_CODES = {code for code, _label in CURRENCIES}


def rate_to_base(household, currency, on_date):
    """How many base-currency units 1 unit of `currency` is worth on `on_date`.

    Returns Decimal("1") for the base currency itself. Raises LookupError when
    a foreign currency has no rate at all, so callers decide whether that is a
    validation failure (writing a rate) or a display fallback (aggregating).
    """
    if currency == household.base_currency:
        return Decimal("1")
    rate = (ExchangeRate.objects.filter(
                household=household, currency=currency, date__lte=on_date)
            .order_by("-date").first())
    if rate is None:
        raise LookupError(f"No {currency} exchange rate set for {on_date}.")
    return rate.rate


def base_converter(household):
    """Build an amount -> base-money function for one request.

    Rates are cached per (currency, date), so converting hundreds of
    transactions costs one query per distinct pair, not per row. A foreign
    currency with no rate converts at 1 rather than breaking the whole page:
    writes refuse to create such rows, so this only happens if a rate is
    deleted or the base currency is changed afterwards.
    """
    cache = {}

    def convert(amount, currency, on_date):
        if currency == household.base_currency:
            return amount
        key = (currency, on_date)
        if key not in cache:
            try:
                cache[key] = rate_to_base(household, currency, on_date)
            except LookupError:
                cache[key] = Decimal("1")
        return amount * cache[key]

    return convert