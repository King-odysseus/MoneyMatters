"""Transfers, account balances, net worth and the mortgage's own records."""
from django.db import transaction
from django.utils import timezone
from rest_framework import viewsets
from rest_framework.response import Response
from rest_framework.views import APIView

from . import linked
from .common import HouseholdScopedViewSetMixin, money
from .figures import (ZERO, account_balances, account_movements, payload_base,
                      pot_balances)
from .fx import base_converter
from .models import (FeatureRecord, MortgagePayment, MortgageRateChange,
                     NetWorthSnapshot, Pot, Transfer)
from .mortgage import build_schedule
from .permissions import IsHouseholdMember
from .serializers import (MortgagePaymentSerializer, MortgageRateChangeSerializer,
                          TransferSerializer)
from .years import ensure_open


class TransferViewSet(HouseholdScopedViewSetMixin, viewsets.ModelViewSet):
    model = Transfer
    serializer_class = TransferSerializer
    pagination_class = None
    # A wrong transfer is deleted and entered again.
    http_method_names = ["get", "post", "delete", "head", "options"]

    def perform_create(self, serializer):
        ensure_open(self.request.household, serializer.validated_data["date"])
        super().perform_create(serializer)

    def perform_destroy(self, instance):
        ensure_open(self.request.household, instance.date)
        instance.delete()


class MortgageRateChangeViewSet(HouseholdScopedViewSetMixin, viewsets.ModelViewSet):
    model = MortgageRateChange
    serializer_class = MortgageRateChangeSerializer
    pagination_class = None


class MortgagePaymentViewSet(HouseholdScopedViewSetMixin, viewsets.ModelViewSet):
    model = MortgagePayment
    serializer_class = MortgagePaymentSerializer
    pagination_class = None

    @transaction.atomic
    def perform_create(self, serializer):
        self._save(serializer, household=self.request.household)

    @transaction.atomic
    def perform_update(self, serializer):
        self._save(serializer)

    def _save(self, serializer, **extra):
        # Neither field is a column; they describe the linked entry.
        record = serializer.validated_data.pop("record", None)
        account_id = serializer.validated_data.pop("account_id", False)
        payment = serializer.save(**extra)
        linked.sync_mortgage_payment(
            self.request.household, self.request.user, payment, record, account_id)

    @transaction.atomic
    def perform_destroy(self, instance):
        linked.set_entry(self.request.household, self.request.user,
                         f"mortgage:{instance.pk}", None)
        instance.delete()


class AccountBalancesView(APIView):
    permission_classes = [IsHouseholdMember]

    def get(self, request):
        return Response([
            {**row, "opening": money(row["opening"]), "balance": money(row["balance"])}
            for row in account_balances(request.household)
        ])


def net_worth(household):
    """(assets, debts) as lists of (label, Decimal in base currency, kind)."""
    convert = base_converter(household)
    today = timezone.localdate()
    assets, debts = [], []
    for row in account_balances(household, convert):
        (debts if row["side"] == "owe" else assets).append(
            (row["name"], row["balance"], "account"))
    balances = pot_balances(household, convert)
    # A pot kept inside an account is already part of that account's balance.
    for pot in Pot.objects.filter(household=household, account_id__isnull=True):
        assets.append((pot.name, balances.get(pot.id, ZERO), "pot"))
    records = FeatureRecord.objects.filter(
        household=household, kind__in=["t-bill", "investment"]).order_by("id")
    for record in records:
        payload = record.payload
        if record.kind == "t-bill":
            # Once cashed the money is back in an account, not in the bill.
            if payload.get("cashed_on"):
                continue
            assets.append((str(payload.get("name", "")),
                           payload_base(payload, "face", convert), "t-bill"))
        elif payload.get("phase") == "done":
            assets.append((str(payload.get("name", "")),
                           payload_base(payload, "amount", convert), "investment"))
    mortgage = getattr(household, "mortgage", None)
    if mortgage is not None:
        debts.append(("Mortgage", convert(build_schedule(mortgage).current_balance,
                                          mortgage.currency, today), "mortgage"))
    return assets, debts


class AccountHistoryView(APIView):
    """Everything that has moved one account, newest first."""

    permission_classes = [IsHouseholdMember]

    def get(self, request, pk):
        if not FeatureRecord.objects.filter(
                household=request.household, kind="account", pk=pk).exists():
            return Response({"detail": "Not found."}, status=404)
        moves = account_movements(request.household).get(pk, [])
        return Response([
            {"date": day.isoformat(), "label": label, "amount": money(amount)}
            for day, label, amount in sorted(moves, key=lambda m: m[0], reverse=True)])


class NetWorthView(APIView):
    permission_classes = [IsHouseholdMember]

    def get(self, request):
        assets, debts = net_worth(request.household)
        total_assets = sum((amount for _label, amount, _kind in assets), ZERO)
        total_debts = sum((amount for _label, amount, _kind in debts), ZERO)

        NetWorthSnapshot.objects.update_or_create(
            household=request.household, month=timezone.localdate().strftime("%Y-%m"),
            defaults={"assets": total_assets, "debts": total_debts})

        def rows(items):
            return [{"label": label, "amount": money(amount), "kind": kind}
                    for label, amount, kind in items]

        return Response({
            "currency": request.household.base_currency,
            "assets": rows(assets), "debts": rows(debts),
            "total_assets": money(total_assets), "total_debts": money(total_debts),
            "net": money(total_assets - total_debts),
            "history": [
                {"month": s.month, "assets": money(s.assets), "debts": money(s.debts),
                 "net": money(s.assets - s.debts)}
                for s in request.household.net_worth_history.all()],
        })
