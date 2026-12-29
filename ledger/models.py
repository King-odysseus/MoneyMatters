from decimal import Decimal

from django.conf import settings
from django.core.validators import RegexValidator

from django.db import models

# 3-letter currency code (ISO 4217 style), uppercase only.
currency_code_validator = RegexValidator(
    r"^[A-Z]{3}$", "Currency must be a 3-letter uppercase code.", "invalid"
)


class ExchangeRate(models.Model):
    """One manually entered FX rate: 1 unit of `currency` = `rate` base units
    on `date`. The newest row on or before a transaction's date is used, so
    rates can be revised over time without rewriting history."""

    household = models.ForeignKey(
        "accounts.Household", on_delete=models.CASCADE, related_name="exchange_rates"
    )
    currency = models.CharField(max_length=3, validators=[currency_code_validator])
    date = models.DateField()
    rate = models.DecimalField(max_digits=12, decimal_places=6)

    class Meta:
        ordering = ["currency", "-date"]
        constraints = [
            models.UniqueConstraint(
                fields=["household", "currency", "date"],
                name="uniq_rate_household_currency_date",
            ),
            models.CheckConstraint(
                condition=models.Q(rate__gt=0),
                name="exchange_rate_positive",
            ),
        ]

    def __str__(self):
        return f"1 {self.currency} = {self.rate} base on {self.date}"


class Pot(models.Model):
    """A named savings pot; its columns drive the Ledger and the dashboard chart."""

    # Chart colours follow the dashboard palette so pot swatches, the donut
    # legend and the ledger chips stay consistent (see tokens.css category colours).
    PALETTE = ["#3d5a99", "#7c5cc4", "#e08a3c", "#e3c04b", "#d45555", "#6fa8dc"]

    household = models.ForeignKey(
        "accounts.Household", on_delete=models.CASCADE, related_name="pots"
    )
    name = models.CharField(max_length=80)
    position = models.PositiveSmallIntegerField(default=0)
    color = models.CharField(max_length=7, default=PALETTE[0])
    goal_amount = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    goal_date = models.DateField(null=True, blank=True)

    class Meta:
        ordering = ["position", "id"]

    def __str__(self):
        return self.name


class Transaction(models.Model):
    """An ad-hoc money movement: income, an expense, refund, pot transfer, interest.

    The ledger has no rows of its own: every ledger month, savings figure and
    category total is aggregated from these transactions (see ledger/api.py),
    so recording a transaction - in any category, including a brand-new
    free-text one - updates the whole app.
    """

    class Kind(models.TextChoices):
        INCOME = "INCOME", "Income"
        EXPENSE = "EXPENSE", "Expense"
        REFUND = "REFUND", "Refund"
        EXPENSE_FROM_POT = "POT_EXPENSE", "Expense from Pot"
        REFUND_TO_POT = "POT_REFUND", "Refund to Pot"
        INTEREST_TO_POT = "POT_INTEREST", "Interest earned to Pot"

    # Suggested categories only: `category` is free text on purpose so a new
    # category needs no migration, just a new transaction.
    CATEGORIES = [
        "Housing", "Bills", "Food", "Children", "Transport",
        "Home", "Health", "Fun", "Car", "Savings", "Other",
    ]

    INCOME_KINDS = (Kind.INCOME, Kind.REFUND)
    EXPENSE_KINDS = (Kind.EXPENSE, Kind.EXPENSE_FROM_POT)

    household = models.ForeignKey(
        "accounts.Household", on_delete=models.CASCADE, related_name="transactions"
    )
    pot = models.ForeignKey(
        Pot, on_delete=models.SET_NULL, null=True, blank=True,
        related_name="transactions",
    )
    date = models.DateField()
    kind = models.CharField(max_length=15, choices=Kind.choices)
    category = models.CharField(max_length=40)
    # Optional name for the entry (e.g. a named one-off expense like "Car
    # service"). Blank by default so rows recorded before this field existed
    # stay valid without backfill; category remains the grouping key.
    name = models.CharField(max_length=80, blank=True, default="")
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    # Currency the amount was recorded in; converted to the household's base
    # currency at aggregation time via ExchangeRate (ledger/fx.py).
    currency = models.CharField(max_length=3, default="GBP",
                                validators=[currency_code_validator])
    notes = models.CharField(max_length=200, blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL,
        null=True, blank=True, related_name="+",
    )

    class Meta:
        # Newest movement first. id as tie-breaker keeps same-day rows in
        # entry order (later entries on top), so the list never jitters
        # when a day gets several transactions in a row.
        ordering = ["-date", "-id"]

    @property
    def signed_amount(self):
        """Expenses and pot expenses reduce money; everything else adds it."""
        if self.kind in self.EXPENSE_KINDS:
            return -self.amount
        return self.amount

    @property
    def is_expense(self):
        """True for money leaving the household, whatever its pot or note."""
        return self.kind in self.EXPENSE_KINDS

    def __str__(self):
        return f"{self.date} {self.category} {self.signed_amount}"


class RecurringExpense(models.Model):
    """A standing monthly expense, active unless skipped for a month (EXP-02)."""

    CATEGORIES = Transaction.CATEGORIES

    household = models.ForeignKey(
        "accounts.Household", on_delete=models.CASCADE, related_name="recurring_expenses"
    )
    name = models.CharField(max_length=120)
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    currency = models.CharField(max_length=3, default="GBP",
                                validators=[currency_code_validator])
    # Free text: the chosen name is a household member's display name,
    # so there is no fixed choice list (max_length matches `name`).
    owner = models.CharField(max_length=120, default="JOINT")
    category = models.CharField(max_length=40)
    budget = models.DecimalField(
        max_digits=10, decimal_places=2, null=True, blank=True,
        help_text="Planned monthly allowance for this category (drives Budget vs actual).",
    )
    # Exception-based design: active everywhere by default; a row in
    # skipped_months only exists when the household opts a month out.
    skipped_months = models.JSONField(default=list, blank=True)
    # Same exception-based idea: months marked paid ("YYYY-MM"), and a one-off
    # amount for a month that differs from the usual `amount` ({"YYYY-MM": "12.34"}).
    paid_months = models.JSONField(default=list, blank=True)
    month_amounts = models.JSONField(default=dict, blank=True)

    class Meta:
        ordering = ["category", "name"]

    def active_in(self, year, month):
        return f"{year}-{month:02d}" not in self.skipped_months

    def paid_in(self, year, month):
        return f"{year}-{month:02d}" in self.paid_months

    def amount_in(self, year, month):
        """The amount due that month: the override if one is set, else the usual amount."""
        override = self.month_amounts.get(f"{year}-{month:02d}")
        return Decimal(override) if override is not None else self.amount

    def __str__(self):
        return self.name


class Mortgage(models.Model):
    """Loan parameters for the household's mortgage tracker (MTG-01).

    The amortisation schedule is computed on the fly from these parameters;
    nothing about individual payments is stored.
    """

    household = models.OneToOneField(
        "accounts.Household", on_delete=models.CASCADE, related_name="mortgage"
    )
    loan_amount = models.DecimalField(max_digits=12, decimal_places=2)
    # All mortgage figures (loan, deposit, extra payments) share one currency.
    currency = models.CharField(max_length=3, default="GBP",
                                validators=[currency_code_validator])
    start_date = models.DateField()
    term_years = models.PositiveSmallIntegerField(default=30)
    initial_rate = models.DecimalField(max_digits=5, decimal_places=3)  # percent
    fixed_years = models.PositiveSmallIntegerField(default=5)
    post_fixed_rate = models.DecimalField(max_digits=5, decimal_places=3)
    extra_monthly = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    deposit = models.DecimalField(max_digits=12, decimal_places=2, default=0)

    def __str__(self):
        return f"Mortgage of {self.household.name}"


class FeatureRecord(models.Model):
    """One row per record for the household-scoped feature screens: the
    assistant's conversation turns, year close-outs, asset/liability
    accounts, treasury bills, investments, staged projects, fees and challenges.

    The screens share one shape (a labelled entry with a free-form body), so
    `kind` discriminates what the JSON payload holds instead of needing eight
    near-identical tables. Payload validation lives in ledger/api.py, which is
    the only place these rows are written.
    """

    class Kind(models.TextChoices):
        ASSISTANT = "assistant", "Assistant"
        YEAR_END = "year-end", "Year close-out"
        ACCOUNT = "account", "Asset or liability account"
        T_BILL = "t-bill", "Treasury bill"
        INVESTMENT = "investment", "Investment"
        PROJECT = "project", "Staged project"
        FEE = "fee", "Fee"
        CHALLENGE = "challenge", "Savings challenge"

    KINDS = [choice for choice, _label in Kind.choices]

    household = models.ForeignKey(
        "accounts.Household", on_delete=models.CASCADE, related_name="feature_records"
    )
    kind = models.CharField(max_length=15, choices=Kind.choices)
    # Set only for kind="year-end" (the closed year); every other feature
    # record keeps it null. The unique constraint makes the database reject a
    # second close for the same household and year, not just the API.
    year = models.PositiveSmallIntegerField(null=True, blank=True, db_index=True)
    payload = models.JSONField(default=dict, blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL,
        null=True, blank=True, related_name="+",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        constraints = [
            models.UniqueConstraint(
                fields=["household", "year"],
                condition=models.Q(kind="year-end"),
                name="uniq_feature_year_close",
            ),
        ]

    def __str__(self):
        return f"{self.kind} #{self.pk}"
