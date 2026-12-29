"""The category suggestions every category box shares.

A category is still free text on each entry. This list only decides what is
offered: the built-in names, what the household added or already uses, minus
what it removed.
"""
from django.db import transaction
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import (Budget, CategoryList, RecurringExpense, RecurringIncome,
                     Transaction)
from .permissions import IsHouseholdMember
from .years import closed_years, is_closed

BUILT_IN = {
    "expense": Transaction.CATEGORIES,
    "income": ["Salary", "Bonus", "Interest", "Dividends", "Child benefit",
               "Pension", "Gift", "Refund", "Rent received", "Other"],
}
KINDS = {"expense": Transaction.EXPENSE_KINDS,
         "income": (*Transaction.INCOME_KINDS, Transaction.Kind.REFUND_TO_POT,
                    Transaction.Kind.INTEREST_TO_POT)}
MAX_NAME = 40


def _used(household, group):
    names = set(Transaction.objects.filter(household=household, kind__in=KINDS[group])
                .values_list("category", flat=True))
    models = (RecurringExpense, Budget) if group == "expense" else (RecurringIncome,)
    for model in models:
        names.update(model.objects.filter(household=household)
                     .values_list("category", flat=True))
    return names


def categories_for(household):
    row = CategoryList.objects.filter(household=household).first()
    result = {}
    for group, built_in in BUILT_IN.items():
        added = row.added.get(group, []) if row else []
        removed = set(row.removed.get(group, [])) if row else set()
        names = (set(built_in) | set(added) | _used(household, group)) - removed
        result[group] = sorted(names, key=str.lower)
    return result


def _set(row, group, name, present):
    added = [n for n in row.added.get(group, []) if n != name]
    removed = [n for n in row.removed.get(group, []) if n != name]
    (added if present else removed).append(name)
    row.added = {**row.added, group: added}
    row.removed = {**row.removed, group: removed}


def _rename(household, group, old, new):
    """Move everything filed under `old` to `new`, leaving closed years alone."""
    closed = closed_years(household)
    for tx in Transaction.objects.filter(
            household=household, kind__in=KINDS[group], category=old):
        if not is_closed(household, tx.date, closed):
            tx.category = new
            tx.save(update_fields=["category"])
    if group == "income":
        RecurringIncome.objects.filter(household=household, category=old).update(category=new)
        return
    RecurringExpense.objects.filter(household=household, category=old).update(category=new)
    budget = Budget.objects.filter(household=household, category=old).first()
    if budget is not None:
        if Budget.objects.filter(household=household, category__iexact=new).exclude(
                pk=budget.pk).exists():
            budget.delete()
        else:
            budget.category = new
            budget.save(update_fields=["category"])


class CategoriesView(APIView):
    """GET the lists; POST {action: add|remove|rename, group, name, new_name}."""

    permission_classes = [IsHouseholdMember]

    def get(self, request):
        return Response(categories_for(request.household))

    @transaction.atomic
    def post(self, request):
        data = request.data
        action, group = data.get("action"), data.get("group")
        name = str(data.get("name") or "").strip()
        new = str(data.get("new_name") or "").strip()
        if action not in ("add", "remove", "rename") or group not in BUILT_IN:
            return Response({"detail": "Choose what to change."}, status=400)
        if not name or len(name) > MAX_NAME or len(new) > MAX_NAME:
            return Response({"detail": "A category name has 1 to 40 characters."}, status=400)
        if action == "rename" and not new:
            return Response({"detail": "Type the new name."}, status=400)
        row, _ = CategoryList.objects.get_or_create(household=request.household)
        if action == "rename":
            if new != name:
                _rename(request.household, group, name, new)
                _set(row, group, name, False)
                _set(row, group, new, True)
        else:
            _set(row, group, name, action == "add")
        row.save()
        return Response(categories_for(request.household))
