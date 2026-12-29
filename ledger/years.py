"""The household's financial year, and the lock on closed years.

Year Y starts in the household's chosen month of calendar year Y and runs for
twelve months. Closing a year freezes the money dated inside it.
"""
from datetime import date

from rest_framework.exceptions import ValidationError

from .models import FeatureRecord


def fiscal_year_of(household, day):
    return day.year if day.month >= household.fiscal_year_start_month else day.year - 1


def fiscal_months(household, year):
    """The twelve (calendar year, month) pairs of financial year `year`, in order."""
    start = household.fiscal_year_start_month
    return [(year + (start - 1 + i) // 12, (start - 1 + i) % 12 + 1) for i in range(12)]


def month_range(first, last):
    """Every (year, month) from `first` to `last` inclusive."""
    year, month = first
    while (year, month) <= last:
        yield year, month
        year, month = (year + 1, 1) if month == 12 else (year, month + 1)


def previous_month(day):
    return (day.year - 1, 12) if day.month == 1 else (day.year, day.month - 1)


def closed_years(household):
    return set(FeatureRecord.objects
               .filter(household=household, kind=FeatureRecord.Kind.YEAR_END,
                       year__isnull=False)
               .values_list("year", flat=True))


def is_closed(household, day, closed=None):
    closed = closed_years(household) if closed is None else closed
    return fiscal_year_of(household, day) in closed


def ensure_open(household, *dates):
    """400 {detail} when any of the dates falls in a closed year."""
    closed = closed_years(household)
    for day in dates:
        if is_closed(household, day, closed):
            year = fiscal_year_of(household, day)
            raise ValidationError({
                "detail": f"The {year} year is closed. An admin can reopen it "
                          "on the Year close-out page."})


def ensure_month_open(household, key):
    """Same check for a "YYYY-MM" month key."""
    year, month = key.split("-")
    ensure_open(household, date(int(year), int(month), 1))
