"""Bills paid without anyone ticking them, and clearing a backlog of old ones."""
from django.utils import timezone

from .models import RecurringExpense, month_key
from .years import closed_years, fiscal_year_of, month_range, previous_month


def apply_auto_payments(household, today=None):
    """Mark direct-debit bills paid once their due date has arrived.

    Each month is looked at only once (auto_paid_through), so a month someone
    unmarks by hand stays unmarked.
    """
    today = today or timezone.localdate()
    this_month = (today.year, today.month)
    bills = RecurringExpense.objects.filter(household=household, auto_pay=True)
    closed = None
    for bill in bills:
        if bill.auto_paid_through:
            year, month = (int(part) for part in bill.auto_paid_through.split("-"))
            first = (year + 1, 1) if month == 12 else (year, month + 1)
        else:
            first = this_month
        if first > this_month:
            continue
        closed = closed_years(household) if closed is None else closed
        paid, paid_from = list(bill.paid_months), dict(bill.paid_from)
        through = bill.auto_paid_through
        for year, month in month_range(first, this_month):
            days = bill.occurrences(year, month)
            # The current month stays open until the last due date in it.
            if (year, month) == this_month and (not days or days[-1] > today):
                break
            key = through = month_key(year, month)
            if not days or key in paid or not bill.active_in(year, month):
                continue
            if fiscal_year_of(household, days[0]) in closed:
                continue
            paid.append(key)
            if bill.account_id:
                paid_from[key] = bill.account_id
        if through != bill.auto_paid_through:
            # update() so that automatic ticks do not fill the change history
            # with entries under whoever happened to open the app.
            RecurringExpense.objects.filter(pk=bill.pk).update(
                paid_months=paid, paid_from=paid_from, auto_paid_through=through)


def mark_past_bills_paid(household, today=None):
    """Tick every bill month whose due dates have all passed. Returns how many.

    No account is recorded against them: these were paid before now, so the
    balances the household has already entered include them.
    """
    today = today or timezone.localdate()
    closed = closed_years(household)
    count = 0
    for bill in RecurringExpense.objects.filter(household=household):
        paid = list(bill.paid_months)
        start = (bill.start_date.year, bill.start_date.month)
        last = (today.year, today.month) if bill.start_date <= today else previous_month(today)
        for year, month in month_range(start, last):
            days = bill.occurrences(year, month)
            if (not bill.active_in(year, month) or days[-1] >= today
                    or month_key(year, month) in paid
                    or fiscal_year_of(household, days[0]) in closed):
                continue
            paid.append(month_key(year, month))
        if len(paid) != len(bill.paid_months):
            count += len(paid) - len(bill.paid_months)
            bill.paid_months = paid
            bill.save(update_fields=["paid_months"])
    return count


class AutoPayMiddleware:
    """Brings automatic bills up to date before any figures are read."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if request.household is not None and request.path.startswith("/api/"):
            apply_auto_payments(request.household)
        return self.get_response(request)
