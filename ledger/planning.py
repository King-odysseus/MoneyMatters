"""Budgets and recurring income."""
import re
from decimal import Decimal, InvalidOperation

from django.db import IntegrityError, transaction
from django.utils import timezone
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from .common import HouseholdScopedViewSetMixin, money
from .fx import base_converter
from .insights import _category_totals
from .models import Budget, RecurringIncome, Transaction, day_in_month, month_key
from .serializers import BudgetSerializer, RecurringIncomeSerializer
from .years import ensure_open


class BaseCurrencyDefaultMixin(HouseholdScopedViewSetMixin):
    """A row sent without a currency is in the household's own currency."""

    pagination_class = None

    def perform_create(self, serializer):
        extra = {"household": self.request.household}
        if "currency" not in serializer.validated_data:
            extra["currency"] = self.request.household.base_currency
        serializer.save(**extra)


class BudgetViewSet(BaseCurrencyDefaultMixin, viewsets.ModelViewSet):
    model = Budget
    serializer_class = BudgetSerializer

    @action(methods=["get"], detail=False)
    def summary(self, request):
        """Spend against each limit in any month (?month=YYYY-MM)."""
        today = timezone.localdate()
        match = re.fullmatch(r"(19\d\d|20\d\d|2100)-(0[1-9]|1[0-2])",
                             request.query_params.get("month") or today.strftime("%Y-%m"))
        if match is None:
            return _refuse("month must look like 2026-01.")
        month = (int(match[1]), int(match[2]))
        household = request.household
        convert = base_converter(household)
        spent = _category_totals(household, [month], convert)
        limits = {b.category: convert(b.amount, b.currency, today)
                  for b in Budget.objects.filter(household=household)}
        return Response({
            "currency": household.base_currency,
            "categories": [
                {"category": c, "total": money(spent.get(c, Decimal("0"))),
                 "budget": money(limits.get(c))}
                for c in sorted(set(spent) | set(limits),
                                key=lambda c: (-spent.get(c, 0), c))],
        })


class RecurringIncomeViewSet(BaseCurrencyDefaultMixin, viewsets.ModelViewSet):
    model = RecurringIncome
    serializer_class = RecurringIncomeSerializer

    def get_queryset(self):
        return super().get_queryset().prefetch_related("received")

    @action(methods=["post"], detail=True)
    def received(self, request, pk=None):
        """Mark a month received (creating the income) or undo it."""
        source = self.get_object()
        try:
            year = int(request.data.get("year"))
            month = int(request.data.get("month"))
            if not 1900 <= year <= 2100 or not 1 <= month <= 12:
                raise ValueError
        except (TypeError, ValueError):
            return _refuse("A valid year and month are required.")
        key = month_key(year, month)

        existing = source.received.filter(income_month=key).first()
        if existing is not None:
            ensure_open(request.household, existing.date)
            existing.delete()
        else:
            if not source.active_in(year, month):
                return _refuse("This income is not due in that month.")
            amount = source.amount
            raw = request.data.get("amount")
            if raw not in (None, ""):
                try:
                    amount = Decimal(str(raw)).quantize(Decimal("0.01"))
                except InvalidOperation:
                    return _refuse("Amount must be a number.")
                if not 0 < amount < Decimal("100000000"):
                    return _refuse("Amount must be more than zero.")
            today = timezone.localdate()
            # With no pay day set, money marked for the current month arrived
            # by now; dating it at the month end would put it in the future.
            if source.due_day is None and (year, month) == (today.year, today.month):
                day = today
            else:
                day = day_in_month(year, month, source.due_day)
            ensure_open(request.household, day)
            try:
                with transaction.atomic():
                    Transaction.objects.create(
                        household=request.household, date=day,
                        kind=Transaction.Kind.INCOME, category=source.category,
                        name=source.name, amount=amount, currency=source.currency,
                        created_by=request.user, income_source=source, income_month=key,
                        account_id=source.account_id,
                    )
            except IntegrityError:
                return _refuse("That month is already marked as received.")
        # Re-read so the prefetched received months include this change.
        return Response(self.get_serializer(self.get_queryset().get(pk=source.pk)).data)


def _refuse(message):
    return Response({"detail": message}, status=status.HTTP_400_BAD_REQUEST)
