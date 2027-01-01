import calendar
from datetime import date
from decimal import Decimal

from django.conf import settings
from django.core.validators import RegexValidator

from django.db import models
from django.utils import timezone

# 3-letter currency code (ISO 4217 style), uppercase only.
currency_code_validator = RegexValidator(
    r"^[A-Z]{3}$", "Currency must be a 3-letter uppercase code.", "invalid"
)


def month_key(year, month):
    """The "YYYY-MM" form every per-month list and map is keyed by."""
    return f"{year}-{month:02d}"


def day_in_month(year, month, day=None):
    """`day` of that month, pulled back to the month's end when the month is
    shorter. No day means the end of the month, so nothing is shown as late
    while its month is still running."""
    last = calendar.monthrange(year, month)[1]
    return date(year, month, min(day or last, last))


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
    # The account (a FeatureRecord of kind "account") the pot's money sits in.
    # Empty means it is kept somewhere of its own and counted separately.
    account_id = models.PositiveBigIntegerField(null=True, blank=True)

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
    # Set only for money marked "received" from a recurring income. The link
    # (not a second list on the source) is what makes a month received, so
    # deleting the transaction anywhere also unmarks the month.
    income_source = models.ForeignKey(
        "RecurringIncome", on_delete=models.SET_NULL, null=True, blank=True,
        related_name="received",
    )
    income_month = models.CharField(max_length=7, blank=True, default="")
    # The account the money went into or came out of (a FeatureRecord of kind
    # "account"); empty means no account balance moves.
    account_id = models.PositiveBigIntegerField(null=True, blank=True)
    # Set when another page created this entry (a fee payment, a paid stage, a
    # mortgage payment), so it is changed there and never counted twice.
    source = models.CharField(max_length=60, blank=True, default="", db_index=True)
    # Groups the rows of one statement import so it can be undone.
    import_batch = models.CharField(max_length=32, blank=True, default="")
    # A shared cost one member paid from their own money; it is split equally
    # between the household's members (see figures.shared_balances).
    paid_by = models.ForeignKey(
        "accounts.UserProfile", on_delete=models.SET_NULL, null=True, blank=True,
        related_name="+",
    )
    # Shared by the entries one purchase was split into, so a statement import
    # still recognises the whole amount.
    split_group = models.CharField(max_length=16, blank=True, default="")
    # A photo or PDF of the receipt, kept in the data folder under a random
    # name and only ever served to this household (see receipts.py).
    receipt = models.FileField(upload_to="receipts/", blank=True, default="")
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL,
        null=True, blank=True, related_name="+",
    )

    class Meta:
        # Newest movement first. id as tie-breaker keeps same-day rows in
        # entry order (later entries on top), so the list never jitters
        # when a day gets several transactions in a row.
        ordering = ["-date", "-id"]
        constraints = [
            models.UniqueConstraint(
                fields=["income_source", "income_month"],
                condition=models.Q(income_source__isnull=False),
                name="uniq_income_received_month",
            ),
        ]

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
    """A repeating bill, active between its start and end unless skipped for
    a month (EXP-02)."""

    class Frequency(models.TextChoices):
        WEEKLY = "weekly", "Weekly"
        MONTHLY = "monthly", "Monthly"
        QUARTERLY = "quarterly", "Every three months"
        YEARLY = "yearly", "Yearly"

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

    # A bill never counts before it started or after it ended, so adding or
    # stopping one does not rewrite earlier months.
    start_date = models.DateField(default=timezone.localdate)
    end_date = models.DateField(null=True, blank=True)
    frequency = models.CharField(
        max_length=10, choices=Frequency.choices, default=Frequency.MONTHLY)
    due_day = models.PositiveSmallIntegerField(null=True, blank=True)
    # {"YYYY-MM": "12.34"}: the usual amount up to and including that month,
    # kept so a price change does not alter months already gone by.
    amount_history = models.JSONField(default=dict, blank=True)
    # The account this bill is paid from, and {"YYYY-MM": account id} noted as
    # each month is marked paid, so choosing an account never rewrites the past.
    account_id = models.PositiveBigIntegerField(null=True, blank=True)
    paid_from = models.JSONField(default=dict, blank=True)
    # {"YYYY-MM": import batch} for months a bank statement import marked
    # paid, so undoing that import also un-marks them.
    paid_by_import = models.JSONField(default=dict, blank=True)

    # Paid by direct debit or standing order: ticked off on its due date.
    auto_pay = models.BooleanField(default=False)
    # Last "YYYY-MM" the automatic tick has dealt with (see autopay.py).
    auto_paid_through = models.CharField(max_length=7, blank=True, default="")

    class Meta:
        ordering = ["category", "name"]

    def occurrences(self, year, month):
        """The dates this bill falls due in that month (skips not applied)."""
        key = (year, month)
        start, end = self.start_date, self.end_date
        if key < (start.year, start.month) or (end and key > (end.year, end.month)):
            return []
        if self.frequency == self.Frequency.WEEKLY:
            days = range(1, calendar.monthrange(year, month)[1] + 1)
            return [d for d in (date(year, month, n) for n in days)
                    if d.weekday() == start.weekday() and d >= start
                    and (end is None or d <= end)]
        since_start = (year - start.year) * 12 + month - start.month
        every = {self.Frequency.QUARTERLY: 3, self.Frequency.YEARLY: 12}.get(self.frequency, 1)
        if since_start % every:
            return []
        return [day_in_month(year, month, self.due_day)]

    def active_in(self, year, month):
        return (month_key(year, month) not in self.skipped_months
                and bool(self.occurrences(year, month)))

    def paid_in(self, year, month):
        return month_key(year, month) in self.paid_months

    def usual_amount(self, year, month):
        """The usual amount as it stood in that month."""
        key = month_key(year, month)
        later = [k for k in self.amount_history if k >= key]
        return Decimal(self.amount_history[min(later)]) if later else self.amount

    def amount_in(self, year, month):
        """The total due that month: the one-off override if set, else the
        usual amount (once per week that falls in the month, for weekly bills)."""
        override = self.month_amounts.get(month_key(year, month))
        if override is not None:
            return Decimal(override)
        usual = self.usual_amount(year, month)
        if self.frequency == self.Frequency.WEEKLY:
            return usual * len(self.occurrences(year, month))
        return usual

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
        RETURN = "return", "Savings return"
        CHECKLIST = "checklist", "Year close-out checklist"
        IMPORT_RULE = "import-rule", "Bank import rule"
        SETTLEMENT = "settlement", "Shared costs settled up"
        IMPORT_LAYOUT = "import-layout", "Bank statement columns"
        RENEWAL = "renewal", "Renewal reminder"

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


class RecurringIncome(models.Model):
    """Money expected to come in every month. It counts towards income only
    once a month is marked received, which creates a real transaction."""

    household = models.ForeignKey(
        "accounts.Household", on_delete=models.CASCADE, related_name="recurring_incomes"
    )
    name = models.CharField(max_length=80)
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    currency = models.CharField(max_length=3, default="GBP",
                                validators=[currency_code_validator])
    owner = models.CharField(max_length=120, default="JOINT")
    category = models.CharField(max_length=40, default="Salary")
    due_day = models.PositiveSmallIntegerField(null=True, blank=True)
    start_date = models.DateField(default=timezone.localdate)
    end_date = models.DateField(null=True, blank=True)
    account_id = models.PositiveBigIntegerField(null=True, blank=True)

    class Meta:
        ordering = ["name", "id"]

    def active_in(self, year, month):
        key = (year, month)
        return (key >= (self.start_date.year, self.start_date.month)
                and (self.end_date is None
                     or key <= (self.end_date.year, self.end_date.month)))

    def __str__(self):
        return self.name


class Budget(models.Model):
    """The monthly spending limit for one category."""

    household = models.ForeignKey(
        "accounts.Household", on_delete=models.CASCADE, related_name="budgets"
    )
    category = models.CharField(max_length=40)
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    currency = models.CharField(max_length=3, default="GBP",
                                validators=[currency_code_validator])

    class Meta:
        ordering = ["category"]
        constraints = [
            models.UniqueConstraint(
                fields=["household", "category"], name="uniq_budget_category"),
        ]

    def __str__(self):
        return f"{self.category} budget"


class Transfer(models.Model):
    """Money moved between the household's own places (everyday money, pots,
    accounts). It is neither income nor spending. Amounts are in the base
    currency."""

    class Place(models.TextChoices):
        MAIN = "main", "Everyday money"
        POT = "pot", "Pot"
        ACCOUNT = "account", "Account"

    household = models.ForeignKey(
        "accounts.Household", on_delete=models.CASCADE, related_name="transfers"
    )
    date = models.DateField()
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    note = models.CharField(max_length=200, blank=True, default="")
    from_type = models.CharField(max_length=7, choices=Place.choices)
    from_id = models.PositiveBigIntegerField(null=True, blank=True)
    # The name at the time, so the row still reads well if the pot or
    # account is deleted later.
    from_label = models.CharField(max_length=120, blank=True, default="")
    to_type = models.CharField(max_length=7, choices=Place.choices)
    to_id = models.PositiveBigIntegerField(null=True, blank=True)
    to_label = models.CharField(max_length=120, blank=True, default="")

    class Meta:
        ordering = ["-date", "-id"]

    def __str__(self):
        return f"{self.from_label} to {self.to_label}"


class MortgageRateChange(models.Model):
    household = models.ForeignKey(
        "accounts.Household", on_delete=models.CASCADE,
        related_name="mortgage_rate_changes",
    )
    effective_date = models.DateField()
    rate = models.DecimalField(max_digits=5, decimal_places=3)  # percent

    class Meta:
        ordering = ["effective_date"]
        constraints = [
            models.UniqueConstraint(
                fields=["household", "effective_date"], name="uniq_rate_change_date"),
        ]

    def __str__(self):
        return f"{self.rate}% from {self.effective_date}"


class MortgagePayment(models.Model):
    """A payment the household says it made (the schedule itself is computed)."""

    household = models.ForeignKey(
        "accounts.Household", on_delete=models.CASCADE,
        related_name="mortgage_payments",
    )
    date = models.DateField()
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    note = models.CharField(max_length=200, blank=True, default="")

    class Meta:
        ordering = ["-date", "-id"]

    def __str__(self):
        return f"{self.amount} on {self.date}"


class ChangeLog(models.Model):
    """Who changed what. Plain text snapshots, so entries outlive the rows
    and people they describe."""

    household = models.ForeignKey(
        "accounts.Household", on_delete=models.CASCADE, related_name="change_log"
    )
    at = models.DateTimeField(auto_now_add=True)
    who = models.CharField(max_length=150)
    action = models.CharField(max_length=7)
    type = models.CharField(max_length=30)
    label = models.CharField(max_length=200)
    changes = models.JSONField(default=dict, blank=True)

    class Meta:
        ordering = ["-at", "-id"]


class CategoryList(models.Model):
    """The household's own additions to, and removals from, the built-in
    category suggestions: {"expense": [...], "income": [...]}."""

    household = models.OneToOneField(
        "accounts.Household", on_delete=models.CASCADE, related_name="category_list"
    )
    added = models.JSONField(default=dict, blank=True)
    removed = models.JSONField(default=dict, blank=True)


class NetWorthSnapshot(models.Model):
    """Net worth as last seen in each month, for the chart over time."""

    household = models.ForeignKey(
        "accounts.Household", on_delete=models.CASCADE, related_name="net_worth_history"
    )
    month = models.CharField(max_length=7)
    assets = models.DecimalField(max_digits=14, decimal_places=2)
    debts = models.DecimalField(max_digits=14, decimal_places=2)

    class Meta:
        ordering = ["month"]
        constraints = [
            models.UniqueConstraint(
                fields=["household", "month"], name="uniq_net_worth_month"),
        ]
