"""Transfers, account balances, net worth and the mortgage's own records."""
from django.utils import timezone
from rest_framework import viewsets
from rest_framework.response import Response
from rest_framework.views import APIView

from .common import HouseholdScopedViewSetMixin, money
from .figures import ZERO, account_balances, payload_base, pot_balances
from .fx import base_converter
from .models import (FeatureRecord, MortgagePayment, MortgageRateChange, Pot,
                     Transfer)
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
    for pot in Pot.objects.filter(household=household):
        assets.append((pot.name, balances.get(pot.id, ZERO), "pot"))
    records = FeatureRecord.objects.filter(
        household=household, kind__in=["t-bill", "investment"]).order_by("id")
    for record in records:
        payload = record.payload
        if record.kind == "t-bill":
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


class NetWorthView(APIView):
    permission_classes = [IsHouseholdMember]

    def get(self, request):
        assets, debts = net_worth(request.household)
        total_assets = sum((amount for _label, amount, _kind in assets), ZERO)
        total_debts = sum((amount for _label, amount, _kind in debts), ZERO)

        def rows(items):
            return [{"label": label, "amount": money(amount), "kind": kind}
                    for label, amount, kind in items]

        return Response({
            "currency": request.household.base_currency,
            "assets": rows(assets), "debts": rows(debts),
            "total_assets": money(total_assets), "total_debts": money(total_debts),
            "net": money(total_assets - total_debts),
        })
