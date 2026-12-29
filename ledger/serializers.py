import re

from django.utils import timezone
from rest_framework import serializers

from .fx import CURRENCY_CODES, rate_to_base
from .models import ExchangeRate, FeatureRecord, Mortgage, Pot, RecurringExpense, Transaction


class PotSerializer(serializers.ModelSerializer):
    class Meta:
        model = Pot
        fields = ["id", "name", "position", "color", "goal_amount", "goal_date"]
        read_only_fields = ["id", "position"]

    def validate_goal_amount(self, value):
        if value is not None and value <= 0:
            raise serializers.ValidationError("Goal amount must be greater than zero.")
        return value

    def validate_color(self, value):
        # Hex only: the column holds 7 characters ("#rrggbb") and the
        # dashboard reads these values straight into SVG chart fills, so
        # arbitrary text would break the charts.
        if not re.fullmatch(r"#[0-9a-fA-F]{6}", value):
            raise serializers.ValidationError("Color must be a #rrggbb hex value.")
        return value


class TransactionSerializer(serializers.ModelSerializer):
    signed_amount = serializers.DecimalField(max_digits=10, decimal_places=2, read_only=True)
    pot_name = serializers.CharField(source="pot.name", read_only=True, default=None)
    created_by_name = serializers.CharField(
        source="created_by.profile.display_name", read_only=True, default=None
    )

    class Meta:
        model = Transaction
        fields = ["id", "pot", "pot_name", "date", "kind", "category", "name",
                  "amount", "currency", "notes", "signed_amount", "created_by_name"]
        read_only_fields = ["id", "created_by_name"]

    def validate_amount(self, value):
        if value <= 0:
            raise serializers.ValidationError("Amount must be more than zero.")
        return value

    def validate_currency(self, value):
        return _validate_currency(value, self.context.get("request"))

    def validate_pot(self, value):
        # A pot from another household would leak data and corrupt balances.
        request = self.context.get("request")
        household = getattr(request, "household", None) if request else None
        if value is not None and (household is None or value.household_id != household.id):
            raise serializers.ValidationError("Not found.")
        return value


class RecurringExpenseSerializer(serializers.ModelSerializer):
    class Meta:
        model = RecurringExpense
        fields = ["id", "name", "amount", "currency", "owner", "category",
                  "budget", "skipped_months", "paid_months", "month_amounts"]
        # Paid state and per-month amounts change only through the dedicated
        # actions, which validate the month key and the amount.
        read_only_fields = ["id", "paid_months", "month_amounts"]

    def validate_currency(self, value):
        return _validate_currency(value, self.context.get("request"))


class MortgageSerializer(serializers.ModelSerializer):
    class Meta:
        model = Mortgage
        fields = ["id", "loan_amount", "start_date", "term_years", "initial_rate",
                  "fixed_years", "post_fixed_rate", "extra_monthly", "deposit",
                  "currency"]
        read_only_fields = ["id"]

    def validate_currency(self, value):
        return _validate_currency(value, self.context.get("request"))


class ExchangeRateSerializer(serializers.ModelSerializer):
    class Meta:
        model = ExchangeRate
        fields = ["id", "currency", "date", "rate"]
        read_only_fields = ["id"]

    def validate_currency(self, value):
        # Rates only make sense for currencies the pickers offer.
        if value not in CURRENCY_CODES:
            raise serializers.ValidationError(f"{value} is not a supported currency.")
        return value

    def validate_rate(self, value):
        if value <= 0:
            raise serializers.ValidationError("Rate must be more than zero.")
        return value


def _validate_currency(value, request):
    """Shared rule for money rows: a supported code, and a foreign currency
    needs an exchange rate already set, so no figure ever converts to a
    surprise value later."""
    if value not in CURRENCY_CODES:
        raise serializers.ValidationError(f"{value} is not a supported currency.")
    household = getattr(request, "household", None)
    if household is None or value == household.base_currency:
        return value
    try:
        rate_to_base(household, value, timezone.localdate())
    except LookupError:
        raise serializers.ValidationError(
            f"Set an exchange rate for {value} before using it (Configuration page)."
        )
    # Must return the code: whatever validate_currency returns is what
    # lands in validated_data, and returning None breaks the NOT NULL column.
    return value


class FeatureRecordSerializer(serializers.ModelSerializer):
    """Read/write serializer for the feature-screen records.

    household and created_by are stamped by the view from the signed-in
    request, never read from the body; kind comes from the URL, so it is not
    a serializer field at all. The payload's shape (including the money-field
    and year checks) is validated in ledger/api.py, which is the only place
    these rows are written.
    """

    class Meta:
        model = FeatureRecord
        fields = ["id", "kind", "payload", "year", "created_by",
                  "created_at", "updated_at"]
        read_only_fields = ["id", "kind", "year", "created_by",
                            "created_at", "updated_at"]
