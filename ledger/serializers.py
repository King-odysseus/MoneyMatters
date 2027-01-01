import re

from django.utils import timezone
from rest_framework import serializers

from .fx import CURRENCY_CODES, rate_to_base
from .models import (Budget, ExchangeRate, FeatureRecord, Mortgage, MortgagePayment,
                     MortgageRateChange, Pot, RecurringExpense, RecurringIncome,
                     Transaction, Transfer)


class PotSerializer(serializers.ModelSerializer):
    class Meta:
        model = Pot
        fields = ["id", "name", "position", "color", "goal_amount", "goal_date",
                  "account_id"]
        read_only_fields = ["id", "position"]

    def validate_account_id(self, value):
        value = _validate_account(value, self.context.get("request"))
        if value is not None and FeatureRecord.objects.get(pk=value).payload.get("side") == "owe":
            raise serializers.ValidationError("Choose an account you own, not a debt.")
        return value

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


def _validate_account(value, request):
    """An account id must name one of this household's accounts."""
    if value is None:
        return None
    household = getattr(request, "household", None)
    if household is None or not FeatureRecord.objects.filter(
            household=household, kind=FeatureRecord.Kind.ACCOUNT, pk=value).exists():
        raise serializers.ValidationError("Choose one of your accounts.")
    return value


class TransactionSerializer(serializers.ModelSerializer):
    signed_amount = serializers.DecimalField(max_digits=10, decimal_places=2, read_only=True)
    pot_name = serializers.CharField(source="pot.name", read_only=True, default=None)
    created_by_name = serializers.CharField(
        source="created_by.profile.display_name", read_only=True, default=None
    )
    paid_by_name = serializers.CharField(source="paid_by.display_name", read_only=True,
                                         default=None)
    has_receipt = serializers.SerializerMethodField()

    class Meta:
        model = Transaction
        fields = ["id", "pot", "pot_name", "date", "kind", "category", "name",
                  "amount", "currency", "notes", "signed_amount", "created_by_name",
                  "account_id", "source", "import_batch", "paid_by", "paid_by_name",
                  "has_receipt"]
        read_only_fields = ["id", "created_by_name", "source", "import_batch"]

    def get_has_receipt(self, entry):
        return bool(entry.receipt)

    def validate_paid_by(self, value):
        # Only someone in this household can have paid one of its costs.
        request = self.context.get("request")
        household = getattr(request, "household", None) if request else None
        if value is not None and (household is None or value.household_id != household.id):
            raise serializers.ValidationError("Choose someone in the household.")
        return value

    def validate(self, attrs):
        attrs = super().validate(attrs)
        kind = attrs.get("kind", getattr(self.instance, "kind", None))
        paid_by = attrs.get("paid_by", getattr(self.instance, "paid_by", None))
        if paid_by is not None and kind != Transaction.Kind.EXPENSE:
            raise serializers.ValidationError(
                {"paid_by": "Only spending can be a shared cost someone paid."})
        return attrs

    def validate_account_id(self, value):
        return _validate_account(value, self.context.get("request"))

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


def _validate_due_day(value):
    if value is not None and not 1 <= value <= 31:
        raise serializers.ValidationError("Choose a day from 1 to 31.")
    return value


def _validate_date_range(attrs, instance):
    """Start and end must be sensible and in order, also on a partial update."""
    start = attrs.get("start_date", getattr(instance, "start_date", None))
    end = attrs.get("end_date", getattr(instance, "end_date", None))
    for field, value in (("start_date", start), ("end_date", end)):
        # The bounds keep month-by-month calculations short.
        if value is not None and not 1900 <= value.year <= 2100:
            raise serializers.ValidationError({field: "Choose a year from 1900 to 2100."})
    if end is not None and end < (start or timezone.localdate()):
        raise serializers.ValidationError(
            {"end_date": "The end date cannot be before the start date."})


class RecurringExpenseSerializer(serializers.ModelSerializer):
    class Meta:
        model = RecurringExpense
        fields = ["id", "name", "amount", "currency", "owner", "category",
                  "budget", "skipped_months", "paid_months", "month_amounts",
                  "start_date", "end_date", "frequency", "due_day", "amount_history",
                  "account_id", "auto_pay"]
        # Paid state and per-month amounts change only through the dedicated
        # actions, which validate the month key and the amount.
        read_only_fields = ["id", "paid_months", "month_amounts", "amount_history"]

    def validate_account_id(self, value):
        return _validate_account(value, self.context.get("request"))

    def validate_currency(self, value):
        return _validate_currency(value, self.context.get("request"))

    def validate_due_day(self, value):
        return _validate_due_day(value)

    def validate_skipped_months(self, value):
        if not isinstance(value, list) or not all(
                isinstance(k, str) and re.fullmatch(r"(19|20|21)\d\d-(0[1-9]|1[0-2])", k)
                for k in value):
            raise serializers.ValidationError("Use a list of months like 2026-01.")
        return value

    def validate(self, attrs):
        _validate_date_range(attrs, self.instance)
        return attrs


class RecurringIncomeSerializer(serializers.ModelSerializer):
    received_months = serializers.SerializerMethodField()

    class Meta:
        model = RecurringIncome
        fields = ["id", "name", "amount", "currency", "owner", "category", "due_day",
                  "start_date", "end_date", "received_months", "account_id"]
        read_only_fields = ["id"]

    def validate_account_id(self, value):
        return _validate_account(value, self.context.get("request"))

    def get_received_months(self, source):
        return sorted(tx.income_month for tx in source.received.all())

    def validate_amount(self, value):
        return _validate_positive(value)

    def validate_currency(self, value):
        return _validate_currency(value, self.context.get("request"))

    def validate_due_day(self, value):
        return _validate_due_day(value)

    def validate(self, attrs):
        _validate_date_range(attrs, self.instance)
        return attrs


class BudgetSerializer(serializers.ModelSerializer):
    class Meta:
        model = Budget
        fields = ["id", "category", "amount", "currency"]
        read_only_fields = ["id"]

    def validate_category(self, value):
        household = self.context["request"].household
        others = Budget.objects.filter(household=household, category__iexact=value)
        if self.instance is not None:
            others = others.exclude(pk=self.instance.pk)
        if others.exists():
            raise serializers.ValidationError("This category already has a budget.")
        return value

    def validate_amount(self, value):
        return _validate_positive(value)

    def validate_currency(self, value):
        return _validate_currency(value, self.context.get("request"))


class TransferSerializer(serializers.ModelSerializer):
    from_name = serializers.SerializerMethodField()
    to_name = serializers.SerializerMethodField()

    class Meta:
        model = Transfer
        fields = ["id", "date", "amount", "note", "from_type", "from_id", "from_name",
                  "to_type", "to_id", "to_name"]
        read_only_fields = ["id"]

    def _names(self):
        """Current names of every place, loaded once per response."""
        if not hasattr(self, "_place_names"):
            household = self.context["request"].household
            names = {("main", None): Transfer.Place.MAIN.label}
            for pot in Pot.objects.filter(household=household):
                names["pot", pot.id] = pot.name
            for record in FeatureRecord.objects.filter(
                    household=household, kind=FeatureRecord.Kind.ACCOUNT):
                names["account", record.id] = str(record.payload.get("name", ""))
            self._place_names = names
        return self._place_names

    def get_from_name(self, transfer):
        return self._names().get((transfer.from_type, transfer.from_id), transfer.from_label)

    def get_to_name(self, transfer):
        return self._names().get((transfer.to_type, transfer.to_id), transfer.to_label)

    def validate_amount(self, value):
        return _validate_positive(value)

    def validate(self, attrs):
        for side in ("from", "to"):
            kind = attrs[f"{side}_type"]
            if kind == "main":
                attrs[f"{side}_id"] = None
            # Only this household's places are in the name map, so a foreign
            # id is simply unknown.
            name = self._names().get((kind, attrs.get(f"{side}_id")))
            if name is None:
                raise serializers.ValidationError(
                    {f"{side}_id": "Choose a pot or account from your household."})
            attrs[f"{side}_label"] = name[:120]
        if (attrs["from_type"], attrs["from_id"]) == (attrs["to_type"], attrs["to_id"]):
            raise serializers.ValidationError(
                {"to_id": "Choose two different places to move money between."})
        return attrs


class MortgageRateChangeSerializer(serializers.ModelSerializer):
    class Meta:
        model = MortgageRateChange
        fields = ["id", "effective_date", "rate"]
        read_only_fields = ["id"]

    def validate_rate(self, value):
        if value < 0:
            raise serializers.ValidationError("The rate cannot be negative.")
        return value

    def validate_effective_date(self, value):
        others = MortgageRateChange.objects.filter(
            household=self.context["request"].household, effective_date=value)
        if self.instance is not None:
            others = others.exclude(pk=self.instance.pk)
        if others.exists():
            raise serializers.ValidationError("There is already a rate change on that date.")
        return value


class MortgagePaymentSerializer(serializers.ModelSerializer):
    # Whether the payment also counts as spending, and which account paid it.
    record = serializers.BooleanField(write_only=True, required=False)
    account_id = serializers.IntegerField(
        write_only=True, required=False, allow_null=True)

    class Meta:
        model = MortgagePayment
        fields = ["id", "date", "amount", "note", "record", "account_id"]
        read_only_fields = ["id"]

    def validate_account_id(self, value):
        return _validate_account(value, self.context.get("request"))

    def to_representation(self, instance):
        data = super().to_representation(instance)
        entry = Transaction.objects.filter(
            household=instance.household, source=f"mortgage:{instance.pk}").first()
        data["recorded"] = entry is not None
        data["account_id"] = entry.account_id if entry else None
        return data

    def validate_amount(self, value):
        return _validate_positive(value)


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

    def validate(self, attrs):
        household = self.context["request"].household
        currency = attrs.get("currency", getattr(self.instance, "currency", None))
        day = attrs.get("date", getattr(self.instance, "date", None))
        if currency == household.base_currency:
            raise serializers.ValidationError(
                {"currency": "This is your main currency, so it needs no rate."})
        others = ExchangeRate.objects.filter(
            household=household, currency=currency, date=day)
        if self.instance is not None:
            others = others.exclude(pk=self.instance.pk)
        if others.exists():
            raise serializers.ValidationError(
                {"date": "There is already a rate for this currency on that date."})
        return attrs

    def validate_currency(self, value):
        # Rates only make sense for currencies the pickers offer.
        if value not in CURRENCY_CODES:
            raise serializers.ValidationError(f"{value} is not a supported currency.")
        return value

    def validate_rate(self, value):
        if value <= 0:
            raise serializers.ValidationError("Rate must be more than zero.")
        return value


def _validate_positive(value):
    if value <= 0:
        raise serializers.ValidationError("Amount must be more than zero.")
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
            f"Set an exchange rate for {value} before using it (Settings, Money)."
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
    these rows are written from a request body.
    """

    class Meta:
        model = FeatureRecord
        fields = ["id", "kind", "payload", "year", "created_by",
                  "created_at", "updated_at"]
        read_only_fields = ["id", "kind", "year", "created_by",
                            "created_at", "updated_at"]
