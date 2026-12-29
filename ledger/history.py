"""Change history: who created, changed or deleted the household's records.

Signals do the recording so that every write path (forms, actions, import) is
covered without each view remembering to log. Only writes made during a
signed-in request are recorded; migrations and scripts are not.
"""
from contextvars import ContextVar
from datetime import date
from decimal import Decimal

from django.db.models import Q
from django.db.models.signals import post_delete, post_save, pre_save
from rest_framework.generics import ListAPIView

from . import models
from .common import display_name
from .permissions import IsHouseholdMember

_actor = ContextVar("history_actor", default=None)

TRACKED = {
    models.Transaction: "transaction",
    models.RecurringExpense: "bill",
    models.RecurringIncome: "recurring income",
    models.Budget: "budget",
    models.Pot: "pot",
    models.Transfer: "transfer",
    models.Mortgage: "mortgage",
    models.MortgageRateChange: "mortgage rate change",
    models.MortgagePayment: "mortgage payment",
    models.FeatureRecord: "record",
    models.ExchangeRate: "exchange rate",
}
# Bookkeeping fields that mean nothing to the person reading the history.
HIDDEN = {"id", "household", "created_by", "created_at", "updated_at", "position",
          "income_source", "income_month", "from_label", "to_label"}


class HistoryActorMiddleware:
    """Remembers who is making the current request."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        user = request.user if request.user.is_authenticated else None
        token = _actor.set(user)
        try:
            return self.get_response(request)
        finally:
            _actor.reset(token)


def _text(value):
    """Every value as plain text (or None), so it can be shown as it is."""
    if value is None or value == "":
        return None
    if isinstance(value, bool):
        return "yes" if value else "no"
    if isinstance(value, date):
        return value.isoformat()
    if isinstance(value, list):
        return ", ".join(str(_text(v)) for v in value) or None
    if isinstance(value, dict):
        return ", ".join(f"{k}: {_text(v)}" for k, v in value.items()) or None
    return str(value)


def _snapshot(instance):
    values = {}
    for field in instance._meta.concrete_fields:
        if field.name in HIDDEN:
            continue
        if field.name == "payload":
            values.update({k: _text(v) for k, v in instance.payload.items()})
            continue
        if field.is_relation:
            related = getattr(instance, field.name)
            values[field.name] = None if related is None else str(related)
            continue
        value = field.to_python(getattr(instance, field.attname))
        if isinstance(value, Decimal):
            value = f"{value:.{field.decimal_places}f}"
        values[field.name] = _text(value)
    return values


def _label(instance):
    if isinstance(instance, models.Transaction):
        return f"{instance.name or instance.category} {instance.amount} {instance.currency}"
    if isinstance(instance, models.FeatureRecord):
        payload = instance.payload
        name = payload.get("name") or payload.get("child") or payload.get("person")
        return str(name or instance.year or instance.get_kind_display())
    return str(instance)


def _record(instance, action, changes):
    user = _actor.get()
    if user is None:
        return
    kind = TRACKED[type(instance)]
    if isinstance(instance, models.FeatureRecord):
        # Assistant chat turns are conversation, not household records.
        if instance.kind == models.FeatureRecord.Kind.ASSISTANT:
            return
        kind = instance.get_kind_display().lower()
    models.ChangeLog.objects.create(
        household_id=instance.household_id, who=display_name(user)[:150],
        action=action, type=kind[:30], label=_label(instance)[:200], changes=changes)


def _remember(sender, instance, **kwargs):
    if _actor.get() is not None and instance.pk:
        before = sender.objects.filter(pk=instance.pk).first()
        instance._history_before = _snapshot(before) if before else None


def _saved(sender, instance, created, **kwargs):
    if _actor.get() is None:
        return
    if created:
        _record(instance, "created", {})
        return
    before = getattr(instance, "_history_before", None) or {}
    after = _snapshot(instance)
    changes = {key: [before.get(key), after.get(key)]
               for key in {**before, **after} if before.get(key) != after.get(key)}
    if changes:
        _record(instance, "changed", changes)


def _deleted(sender, instance, origin=None, **kwargs):
    # Removing a whole household takes its history with it.
    if origin is not None and type(origin).__name__ == "Household":
        return
    _record(instance, "deleted", {})


def connect():
    for model in TRACKED:
        pre_save.connect(_remember, sender=model)
        post_save.connect(_saved, sender=model)
        post_delete.connect(_deleted, sender=model)


class HistoryView(ListAPIView):
    permission_classes = [IsHouseholdMember]

    def get_queryset(self):
        rows = models.ChangeLog.objects.filter(household=self.request.household)
        params = self.request.query_params
        if params.get("q"):
            rows = rows.filter(Q(label__icontains=params["q"]) | Q(who__icontains=params["q"])
                               | Q(type__icontains=params["q"]))
        if params.get("action"):
            rows = rows.filter(action=params["action"])
        return rows

    def list(self, request, *args, **kwargs):
        page = self.paginate_queryset(self.get_queryset())
        return self.get_paginated_response([{
            "id": e.id, "at": e.at, "who": e.who, "action": e.action,
            "type": e.type, "label": e.label, "changes": e.changes,
        } for e in page])
