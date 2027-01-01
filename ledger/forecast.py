"""Where everyday money is heading over the next few months."""
from datetime import date, timedelta

from django.utils import timezone
from rest_framework.response import Response
from rest_framework.views import APIView

from .common import money
from .figures import (ZERO, account_balances, bills_before, joint_account_id, pot_balances,
                      pot_homes)
from .fx import base_converter
from .models import RecurringExpense, RecurringIncome, Transaction, day_in_month, month_key
from .mortgage import build_schedule
from .permissions import IsHouseholdMember
from .years import month_range, previous_month

# Full months of past spending the everyday estimate is averaged over.
HISTORY_MONTHS = 3


def _starting_money(household, convert):
    """(amount, account id, description): the joint account less its pots, or
    every account you own less the pots kept in them."""
    rows = [r for r in account_balances(household, convert) if r["side"] == "own"]
    joint = joint_account_id(household)
    chosen = [r for r in rows if r["id"] == joint] or rows
    ids = {r["id"] for r in chosen}
    balances = pot_balances(household, convert)
    in_pots = sum((balances.get(pot, ZERO) for pot, home in pot_homes(household).items()
                   if home in ids), ZERO)
    total = sum((r["balance"] for r in chosen), ZERO) - in_pots
    if not chosen:
        return ZERO, None, None
    if joint in ids:
        return total, joint, chosen[0]["name"]
    return total, None, "all your accounts"


def _everyday_average(household, convert, today):
    """Average monthly spending that is not a bill, over recent full months."""
    last = previous_month(today)
    first = last
    for _ in range(HISTORY_MONTHS - 1):
        first = previous_month(date(*first, 1))
    rows = Transaction.objects.filter(
        household=household, kind=Transaction.Kind.EXPENSE, source="",
        date__range=(date(*first, 1), day_in_month(*last)))
    total = sum((convert(t.amount, t.currency, t.date) for t in rows), ZERO)
    # A household a few weeks old must not have its spending thinned out.
    months = len({(t.date.year, t.date.month) for t in rows})
    return total / months if months else ZERO


def forecast(household, months=6, today=None):
    convert = base_converter(household)
    today = today or timezone.localdate()
    balance, account_id, source = _starting_money(household, convert)
    everyday = _everyday_average(household, convert, today)
    end = (today.year, today.month)
    for _ in range(months - 1):
        end = (end[0] + 1, 1) if end[1] == 12 else (end[0], end[1] + 1)

    incomes = list(RecurringIncome.objects.filter(household=household)
                   .prefetch_related("received"))
    due = bills_before(household, day_in_month(*end) + timedelta(days=1), account_id,
                       convert, today)
    # The mortgage is often entered as a bill too; it must not come off twice.
    mortgage = getattr(household, "mortgage", None)
    if mortgage is not None and any(
            "mortgage" in b.name.lower()
            for b in RecurringExpense.objects.filter(household=household)):
        mortgage = None
    repayments = {}
    if mortgage is not None:
        logged = {month_key(p.date.year, p.date.month) for p in household.mortgage_payments.all()}
        for row in build_schedule(mortgage).rows:
            key = month_key(row.due.year, row.due.month)
            if row.due >= today and key not in logged:
                repayments[key] = convert(row.payment, mortgage.currency, today)

    rows = []
    for year, month in month_range((today.year, today.month), end):
        key = month_key(year, month)
        current = (year, month) == (today.year, today.month)
        income = ZERO
        for item in incomes:
            if item.active_in(year, month) and not any(
                    tx.income_month == key for tx in item.received.all()):
                income += convert(item.amount, item.currency, today)
        # Bills already late come out of the first month.
        bills = sum((b["amount"] for b in due
                     if month_key(b["due_date"].year, b["due_date"].month) == key
                     or (current and b["due_date"] < today.replace(day=1))), ZERO)
        spending = everyday
        if current:
            days = day_in_month(year, month).day
            spending = everyday * (days - today.day + 1) / days
        home_loan = repayments.get(key, ZERO)
        start, balance = balance, balance + income - bills - home_loan - spending
        rows.append({"year": year, "month": month, "start": start, "income": income,
                     "bills": bills, "mortgage": home_loan, "everyday": spending,
                     "end": balance})
    return {"source": source, "everyday_average": everyday, "months": rows}


class ForecastView(APIView):
    permission_classes = [IsHouseholdMember]

    def get(self, request):
        try:
            months = min(12, max(1, int(request.query_params.get("months") or 6)))
        except ValueError:
            months = 6
        result = forecast(request.household, months)
        short = next((r for r in result["months"] if r["end"] < ZERO), None)
        return Response({
            "currency": request.household.base_currency,
            "source": result["source"],
            "everyday_average": money(result["everyday_average"]),
            "short": {"year": short["year"], "month": short["month"]} if short else None,
            "months": [{key: value if key in ("year", "month") else money(value)
                        for key, value in row.items()} for row in result["months"]],
        })
