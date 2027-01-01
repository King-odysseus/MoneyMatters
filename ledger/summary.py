"""One month on a page, for the household to go through together."""
import re
from datetime import date

from django.utils import timezone
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from .common import money
from .figures import ZERO, account_balances, month_totals, pot_savings
from .fx import base_converter
from .models import Budget, RecurringExpense, Transaction, day_in_month
from .permissions import IsHouseholdMember
from .years import previous_month

BIGGEST = 10


class MonthlySummaryView(APIView):
    permission_classes = [IsHouseholdMember]

    def get(self, request):
        household = request.household
        text = request.query_params.get("month")
        if not text:
            year, month = previous_month(timezone.localdate())
        elif re.fullmatch(r"(19|20)\d\d-(0[1-9]|1[0-2])", text):
            year, month = int(text[:4]), int(text[5:])
        else:
            raise ValidationError({"detail": "month must look like 2026-01."})
        convert = base_converter(household)
        first, last = date(year, month, 1), day_in_month(year, month)
        totals = month_totals(household, [(year, month)], convert).get((year, month), {})

        spent, entries = {}, []
        for tx in Transaction.objects.filter(
                household=household, kind__in=Transaction.EXPENSE_KINDS,
                date__range=(first, last)):
            amount = convert(tx.amount, tx.currency, tx.date)
            spent[tx.category] = spent.get(tx.category, ZERO) + amount
            entries.append((amount, tx.date, tx.name or tx.category, tx.category))
        unpaid = []
        for bill in RecurringExpense.objects.filter(household=household):
            if not bill.active_in(year, month):
                continue
            amount = convert(bill.amount_in(year, month), bill.currency, first)
            spent[bill.category] = spent.get(bill.category, ZERO) + amount
            if not bill.paid_in(year, month):
                unpaid.append({"name": bill.name, "amount": money(amount)})
        limits = {b.category: convert(b.amount, b.currency, last)
                  for b in Budget.objects.filter(household=household)}
        return Response({
            "month": f"{year}-{month:02d}",
            "currency": household.base_currency,
            "household": household.name,
            "income": money(totals.get("income", ZERO)),
            "expenses": money(totals.get("expenses", ZERO)),
            "savings": money(totals.get("savings", ZERO)),
            "into_pots": money(pot_savings(household, (year, month))),
            "categories": [{
                "category": c, "spent": money(spent.get(c, ZERO)),
                "budget": money(limits[c]) if c in limits else None,
            } for c in sorted(set(spent) | set(limits), key=lambda c: (-spent.get(c, ZERO), c))],
            "biggest": [{"date": day.isoformat(), "name": name, "category": category,
                         "amount": money(amount)}
                        for amount, day, name, category in
                        sorted(entries, reverse=True)[:BIGGEST]],
            "unpaid": unpaid,
            "accounts": [{"name": r["name"], "side": r["side"], "balance": money(r["balance"])}
                         for r in account_balances(household, convert)],
        })
