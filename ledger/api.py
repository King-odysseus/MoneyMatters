"""Household data API for the SPA: pots, ledger months, transactions,
recurring expenses and the mortgage tracker.

Every queryset is scoped to the caller's household (from the session), so
another household's object id 404s instead of leaking data. Writes follow
the permission roles: VIEWERs are read-only, admin-only actions say so.
"""
import re
from datetime import date
from decimal import Decimal, InvalidOperation

from django.db import IntegrityError, transaction
from django.utils import timezone
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import ExchangeRate, FeatureRecord, Mortgage, Pot, RecurringExpense, Transaction
from .fx import CURRENCIES, base_converter
from .mortgage import build_schedule
from .permissions import IsHouseholdAdmin, IsHouseholdMember
from .serializers import (
    ExchangeRateSerializer,
    FeatureRecordSerializer,
    MortgageSerializer,
    PotSerializer,
    RecurringExpenseSerializer,
    TransactionSerializer,
)

MONTH_NAMES = ["", "January", "February", "March", "April", "May", "June",
               "July", "August", "September", "October", "November", "December"]

# Chart colours per spending category, matching the mockup palette so the
# donut, budget bars and category chips agree across pages. Categories are
# free text, so any category not listed here falls back to DEFAULT_COLOR.
CATEGORY_COLORS = {
    "Housing": "#3d5a99", "Bills": "#7c5cc4", "Food": "#e08a3c",
    "Children": "#e3c04b", "Transport": "#6fa8dc", "Home": "#6fa8dc",
    "Health": "#d45555", "Fun": "#7c5cc4", "Car": "#e08a3c",
    "Savings": "#3d5a99", "Other": "#9aa4b2",
}
DEFAULT_COLOR = "#9aa4b2"

def money(value):
    """Render a hand-built money Decimal as a 2-decimal string.

    DRF's JSON renderer turns a raw Decimal into a float (1000.0), which
    loses the money formatting it applies to serializer DecimalFields.
    Hand-built payloads use this so every amount arrives as "1000.00".
    """
    if value is None:
        return None
    return f"{value.quantize(Decimal('0.01')):.2f}"


class HouseholdScopedViewSetMixin:
    """Scopes every queryset and every create to the caller's household."""

    permission_classes = [IsHouseholdMember]

    def get_queryset(self):
        return self.model.objects.filter(household=self.request.household)

    def perform_create(self, serializer):
        serializer.save(household=self.request.household)


class PotViewSet(HouseholdScopedViewSetMixin, viewsets.ModelViewSet):
    model = Pot
    serializer_class = PotSerializer

    def perform_create(self, serializer):
        count = Pot.objects.filter(household=self.request.household).count()
        serializer.save(
            household=self.request.household,
            position=count,
            color=Pot.PALETTE[count % len(Pot.PALETTE)],
        )


def elapsed_months(year, today):
    """Months of `year` that have started: all of a past year, none of a future one."""
    if year < today.year:
        return range(1, 13)
    if year == today.year:
        return range(1, today.month + 1)
    return range(0)


def month_totals(household, year):
    """{month (1-12): {"income", "expenses", "savings"}} in the household's base
    currency (each amount converted at its own date). Expenses are the recorded
    transactions plus every recurring expense that is not skipped that month."""
    convert = base_converter(household)
    totals = {}
    for tx in Transaction.objects.filter(
            household=household, date__year=year).only(
            "date", "kind", "amount", "currency"):
        row = totals.setdefault(tx.date.month, {
            "income": Decimal("0"), "expenses": Decimal("0"),
        })
        amount = convert(tx.amount, tx.currency, tx.date)
        if tx.kind in Transaction.INCOME_KINDS:
            row["income"] += amount
        elif tx.kind in Transaction.EXPENSE_KINDS:
            row["expenses"] += amount
    # Recurring expenses have no start date, so they count in every month that
    # has begun; the toggle on the Expenses page opts a month out.
    recurring = list(RecurringExpense.objects.filter(household=household))
    for month in elapsed_months(year, timezone.localdate()):
        due = [e for e in recurring if e.active_in(year, month)]
        if not due:
            continue
        row = totals.setdefault(month, {
            "income": Decimal("0"), "expenses": Decimal("0"),
        })
        for e in due:
            row["expenses"] += convert(e.amount_in(year, month), e.currency, date(year, month, 1))
    for row in totals.values():
        row["savings"] = row["income"] - row["expenses"]
    return totals


class TransactionViewSet(HouseholdScopedViewSetMixin, viewsets.ModelViewSet):
    model = Transaction
    serializer_class = TransactionSerializer

    def get_queryset(self):
        return super().get_queryset().select_related("pot", "created_by__profile")

    def filter_queryset(self, queryset):
        """Optional ?month=YYYY-MM (and/or ?year=YYYY) and ?kind= filters on
        top of the household scoping. Filtering the queryset rather than the
        page means every page of a paginated list carries the same filters,
        so a filtered month can be fetched one page at a time."""
        queryset = super().filter_queryset(queryset)
        params = self.request.query_params

        month = params.get("month")
        if month is not None:
            match = re.fullmatch(r"(\d{4})-(\d{1,2})", month)
            if match is None or not 1 <= int(match.group(2)) <= 12:
                raise ValidationError({"month": "Use the YYYY-MM format."})
            year, month_number = int(match.group(1)), int(match.group(2))
            year_param = params.get("year")
            if year_param is not None and year_param.isdigit() \
                    and int(year_param) != year:
                raise ValidationError({"month": "year does not match month."})
            queryset = queryset.filter(date__year=year, date__month=month_number)

        year_param = params.get("year")
        if month is None and year_param is not None:
            if not year_param.isdigit():
                raise ValidationError({"year": "Use the YYYY format."})
            queryset = queryset.filter(date__year=int(year_param))

        kind = params.get("kind")
        if kind is not None:
            if kind not in Transaction.Kind.values:
                raise ValidationError(
                    {"kind": "Unknown kind; use one of: " + ", ".join(Transaction.Kind.values)}
                )
            queryset = queryset.filter(kind=kind)

        return queryset


class RecurringExpenseViewSet(HouseholdScopedViewSetMixin, viewsets.ModelViewSet):
    model = RecurringExpense
    serializer_class = RecurringExpenseSerializer

    @staticmethod
    def _month_key(request):
        """'YYYY-MM' from the request's year and month, or None when invalid."""
        try:
            year = int(request.data.get("year"))
            month = int(request.data.get("month"))
        except (TypeError, ValueError):
            return None
        if not 1 <= month <= 12 or not 1 <= year <= 9999:
            return None
        return f"{year}-{month:02d}"

    @action(methods=["post"], detail=True, url_path="paid")
    def paid(self, request, pk=None):
        """Mark one month paid, or unpaid again when it already is."""
        expense = self.get_object()
        key = self._month_key(request)
        if key is None:
            return Response({"detail": "A valid year and month are required."},
                            status=status.HTTP_400_BAD_REQUEST)
        marked = [k for k in expense.paid_months if k != key]
        expense.paid_months = marked if key in expense.paid_months else marked + [key]
        expense.save(update_fields=["paid_months"])
        return Response(self.get_serializer(expense).data)

    @action(methods=["post"], detail=True, url_path="amount")
    def amount(self, request, pk=None):
        """Set this month's amount, or clear it (amount null) to use the usual one."""
        expense = self.get_object()
        key = self._month_key(request)
        if key is None:
            return Response({"detail": "A valid year and month are required."},
                            status=status.HTTP_400_BAD_REQUEST)
        overrides = dict(expense.month_amounts)
        raw = request.data.get("amount")
        if raw is None or raw == "":
            overrides.pop(key, None)
        else:
            try:
                value = Decimal(str(raw))
            except InvalidOperation:
                return Response({"detail": "amount must be a number."},
                                status=status.HTTP_400_BAD_REQUEST)
            if not value.is_finite() or value < 0 or value >= Decimal("100000000"):
                return Response({"detail": "amount must be between 0 and 99999999.99."},
                                status=status.HTTP_400_BAD_REQUEST)
            overrides[key] = str(value.quantize(Decimal("0.01")))
        expense.month_amounts = overrides
        expense.save(update_fields=["month_amounts"])
        return Response(self.get_serializer(expense).data)

    @action(methods=["post"], detail=True, url_path="toggle")
    def toggle(self, request, pk=None):
        """Flip one month's on/off state for this expense (EXP-02)."""
        expense = self.get_object()
        try:
            year = int(request.data.get("year"))
            month = int(request.data.get("month"))
        except (TypeError, ValueError):
            return Response({"detail": "year and month are required."},
                            status=status.HTTP_400_BAD_REQUEST)
        if not 1 <= month <= 12:
            return Response({"detail": "month must be 1-12."},
                            status=status.HTTP_400_BAD_REQUEST)
        key = f"{year}-{month:02d}"
        skipped = [k for k in expense.skipped_months if k != key]
        expense.skipped_months = skipped if key in expense.skipped_months else skipped + [key]
        expense.save(update_fields=["skipped_months"])
        return Response(self.get_serializer(expense).data)


class MortgageView(APIView):
    """The household has at most one mortgage; GET reads it, PUT creates or
    updates it (admin only)."""

    permission_classes = [IsHouseholdMember]

    def get(self, request):
        mortgage = getattr(request.household, "mortgage", None)
        if mortgage is None:
            return Response({"detail": "No mortgage set up yet."},
                            status=status.HTTP_404_NOT_FOUND)
        return Response(MortgageSerializer(mortgage).data)

    def put(self, request):
        if not IsHouseholdAdmin().has_permission(request, self):
            return Response({"detail": "Only an admin can change mortgage settings."},
                            status=status.HTTP_403_FORBIDDEN)
        mortgage = getattr(request.household, "mortgage", None)
        serializer = MortgageSerializer(mortgage, data=request.data,
                                        partial=mortgage is not None)
        serializer.is_valid(raise_exception=True)
        serializer.save(household=request.household)
        return Response(serializer.data)


class MortgageScheduleView(APIView):
    """Runs the amortisation maths. Optional rate_adjustment (percent points)
    and extra_monthly query params power the what-if mode (MTG-06)."""

    permission_classes = [IsHouseholdMember]

    def get(self, request):
        mortgage = getattr(request.household, "mortgage", None)
        if mortgage is None:
            return Response({"detail": "No mortgage set up yet."},
                            status=status.HTTP_404_NOT_FOUND)
        rate_adjustment = Decimal("0")
        extra = Decimal("0")
        try:
            if request.query_params.get("rate_adjustment"):
                rate_adjustment = Decimal(request.query_params["rate_adjustment"])
            if request.query_params.get("extra_monthly"):
                extra = Decimal(request.query_params["extra_monthly"])
        except InvalidOperation:
            return Response({"detail": "rate_adjustment and extra_monthly must be numbers."},
                            status=status.HTTP_400_BAD_REQUEST)
        schedule = build_schedule(mortgage, rate_adjustment, extra)
        return Response({
            # The schedule stays in the mortgage's own currency: the loan is
            # one product in one currency, converting each payment would skew
            # the amortisation. The page formats with this code.
            "currency": mortgage.currency,
            "monthly_payment": money(schedule.monthly_payment),
            "total_interest": money(schedule.total_interest),
            "payoff_date": schedule.payoff_date.isoformat(),
            "current_balance": money(schedule.current_balance),
            "total_paid": money(schedule.total_paid),
            "rows": [{
                "number": r.number, "due": r.due.isoformat(),
                "rate": r.rate, "payment": money(r.payment), "interest": money(r.interest),
                "principal": money(r.principal), "balance": money(r.balance),
            } for r in schedule.rows],
        })


class DashboardView(APIView):
    """One call feeding the whole dashboard: hero month card, pots, KPIs,
    budget vs actual, savings series, category split, members and the
    mortgage snapshot. Figures are computed server-side so the hero card,
    charts and KPI row can never disagree."""

    permission_classes = [IsHouseholdMember]

    def get(self, request):
        household = request.household
        today = timezone.localdate()
        year, month = today.year, today.month

        # The ledger is derived: the hero card and savings chart read the
        # same transaction aggregates the ledger year page shows.
        totals = month_totals(household, year)
        current = totals.get(month)

        recurring = list(RecurringExpense.objects.filter(household=household))
        active = [e for e in recurring if e.active_in(year, month)]
        # Every figure below is converted to the base currency before being
        # summed: one converter per request keeps rate lookups cached.
        convert = base_converter(household)
        # Category totals are actuals: transactions plus this month's active
        # recurring expenses, so they add up to the hero card's expenses.
        budgets = {}
        for e in recurring:
            if e.budget is not None:
                budgets.setdefault(e.category, convert(e.budget, e.currency, today))
        category_totals = {}
        for tx in Transaction.objects.filter(
                household=household, kind__in=Transaction.EXPENSE_KINDS,
                date__year=year, date__month=month).only(
                "category", "amount", "currency", "date"):
            category_totals[tx.category] = (
                category_totals.get(tx.category, Decimal("0"))
                + convert(tx.amount, tx.currency, tx.date)
            )

        for e in active:
            category_totals[e.category] = (
                category_totals.get(e.category, Decimal("0"))
                + convert(e.amount_in(year, month), e.currency, today)
            )

        # Pot balances over all pot transactions, converted per row: the sign
        # follows the kind (pot expenses negative, refunds and interest positive).
        pot_totals = {}
        for tx in (Transaction.objects.filter(
                household=household, pot__isnull=False)
                .only("pot_id", "kind", "amount", "currency", "date")):
            amount = convert(tx.amount, tx.currency, tx.date)
            if tx.is_expense:
                amount = -amount
            pot_totals[tx.pot_id] = pot_totals.get(tx.pot_id, Decimal("0")) + amount
        pot_rows = (Pot.objects.filter(household=household)
                    .order_by("position", "id"))
        pots = [{
            "id": p.id, "name": p.name, "color": p.color,
            "goal_amount": money(p.goal_amount), "goal_date": p.goal_date,
            "balance": money(pot_totals.get(p.id) or Decimal("0")),
        } for p in pot_rows]

        mortgage = getattr(household, "mortgage", None)
        mortgage_summary = None
        if mortgage is not None:
            schedule = build_schedule(mortgage)
            borrowed = mortgage.loan_amount + mortgage.deposit
            mortgage_summary = {
                "currency": mortgage.currency,
                "current_balance": money(schedule.current_balance),
                "monthly_payment": money(schedule.monthly_payment),
                "payoff_date": schedule.payoff_date.isoformat(),
                "repaid_pct": min(100, round(float(schedule.total_paid / borrowed * 100))) if borrowed else 0,
                "fixed_rate_ends": None,
            }

        transactions = Transaction.objects.filter(
            household=household).select_related("pot", "created_by__profile")[:5]

        return Response({
            "household_name": household.name,
            "currency": household.base_currency,
            "month": {
                "year": year, "month": month, "name": MONTH_NAMES[month],
                "joint_income": money(current["income"]) if current else None,
                "expenses": money(current["expenses"]) if current else None,
                "savings": money(current["savings"]) if current else None,
            },
            "savings_series": [{
                "month": m, "label": MONTH_NAMES[m][:3],
                "income": money(tot["income"]), "expenses": money(tot["expenses"]),
                "savings": money(tot["savings"]),
            } for m, tot in sorted(totals.items())
                if tot["income"] or tot["expenses"]],
            "categories": [{
                "category": cat, "total": money(total), "budget": money(budgets.get(cat)),
                "color": CATEGORY_COLORS.get(cat, DEFAULT_COLOR),
            } for cat, total in sorted(category_totals.items(), key=lambda kv: -kv[1])],
            "recurring": RecurringExpenseSerializer(active, many=True).data,
            "recurring_total": money(sum(
                (convert(e.amount_in(year, month), e.currency, today) for e in active),
                Decimal("0"))),
            # This month's active bills not yet marked paid, with the amount due.
            "coming_up": [{
                "id": e.id, "name": e.name, "category": e.category,
                "currency": e.currency, "amount": money(e.amount_in(year, month)),
            } for e in active if not e.paid_in(year, month)],
            "pots": pots,
            # Pot balances are already money strings by this point, so parse
            # them back for the sum.
            "pot_total": money(sum((Decimal(p["balance"]) for p in pots), Decimal("0"))),
            "mortgage": mortgage_summary,
            "latest_transactions": TransactionSerializer(transactions, many=True).data,
        })


class LedgerYearView(APIView):
    """The ledger page for one year: all 12 month rows, the pots, and each
    pot's signed movement per month from its transactions."""

    permission_classes = [IsHouseholdMember]

    def get(self, request):
        household = request.household
        today = timezone.localdate()
        try:
            year = int(request.query_params.get("year") or today.year)
        except ValueError:
            year = today.year

        pots = list(Pot.objects.filter(household=household))

        # One pass over the household's transactions feeds everything the
        # grid shows: per-month income/expenses, pot movement per month and
        # the list of years that have any activity at all.
        totals = month_totals(household, year)
        pot_rows = {}
        years = {year}
        convert = base_converter(household)
        for tx in Transaction.objects.filter(household=household).only(
                "pot_id", "date", "kind", "amount", "currency"):
            years.add(tx.date.year)
            if tx.pot_id is None:
                continue
            signed = convert(tx.amount, tx.currency, tx.date)
            if tx.is_expense:
                signed = -signed
            key = f"{tx.pot_id}:{tx.date.year}-{tx.date.month:02d}"
            pot_rows[key] = money(pot_rows.get(key, Decimal("0")) + signed)
        years = sorted(years, reverse=True)
        return Response({
            "year": year,
            "years": years,
            "currency": household.base_currency,
            "pots": PotSerializer(pots, many=True).data,
            "pot_rows": pot_rows,
            "months": [{
                "number": m,
                # Derived entry, same shape the old stored month had, so the
                # grid keeps rendering income/expenses/savings per row.
                "entry": ({
                    "year": year, "month": m,
                    "joint_income": money(totals[m]["income"]),
                    "expenses": money(totals[m]["expenses"]),
                    "savings": money(totals[m]["savings"]),
                } if m in totals else None),
                "is_current": (year, m) == (today.year, today.month),
            } for m in range(1, 13)],
        })


class ExchangeRateViewSet(HouseholdScopedViewSetMixin, viewsets.ModelViewSet):
    """Manually entered FX rates (Configuration page). Rates belong to the
    household; a later run may replace a rate for the same date, and the
    newest rate on or before a transaction always wins at read time."""

    model = ExchangeRate
    serializer_class = ExchangeRateSerializer

    def perform_create(self, serializer):
        serializer.save(household=self.request.household)


class CurrenciesView(APIView):
    """The fixed list of currency codes the pickers offer, plus the
    household's base currency so the UI can mark it."""

    permission_classes = [IsHouseholdMember]

    def get(self, request):
        return Response({
            "base_currency": request.household.base_currency,
            "currencies": [{"code": code, "label": label} for code, label in CURRENCIES],
        })


# ---------------------------------------------------------------------------
# Feature records: the household-scoped feature screens (assistant, year
# close-out, accounts, treasury bills, investments, staged projects, fees,
# and savings challenges).
# One FeatureRecord model with a kind discriminator; the kind comes from the
# URL, the household from the session, and created_by from the signed-in
# user, so nothing identifying the owner is ever taken from the request body.
# ---------------------------------------------------------------------------

YEAR_MIN, YEAR_MAX = 1900, 2100
MAX_QUESTION = 2000


def _is_non_negative_number(value):
    if isinstance(value, bool) or not isinstance(value, (int, float, str)):
        return False
    try:
        number = Decimal(str(value))
    except InvalidOperation:
        return False
    return number.is_finite() and number >= 0


def validate_feature_payload(kind, payload):
    """Return an error message for a payload the screens could not show, or
    None when it is acceptable. Payloads are free-form JSON on purpose, but
    the numbers the screens add up must be real non-negative amounts and the
    money-field kinds must carry a name, so the summary cannot be built from
    a payload nobody can render."""
    if kind in ("account", "t-bill", "investment", "project", "fee"):
        name = payload.get("name")
        if kind == "fee":
            name = payload.get("child", payload.get("name"))
        if not isinstance(name, str) or not name.strip():
            return f"A non-empty {'child or ' if kind == 'fee' else ''}name is required."
        if not _is_non_negative_number(payload.get("amount", 0)):
            return "amount must be a non-negative number."
        if kind in ("t-bill", "investment", "project", "fee") and \
                not _is_non_negative_number(payload.get("total", 0)):
            return "total must be a non-negative number."
        if kind == "project":
            stages = payload.get("stages", [])
            if not isinstance(stages, list):
                return "stages must be a list."
            for stage in stages:
                if not isinstance(stage, dict) or \
                        not _is_non_negative_number(stage.get("amount", 0)):
                    return "Each stage needs a non-negative amount."
        if kind == "fee":
            payments = payload.get("payments", [])
            if not isinstance(payments, list):
                return "payments must be a list."
            for payment in payments:
                if not isinstance(payment, dict) or \
                        not _is_non_negative_number(payment.get("amount", 0)):
                    return "Each payment needs a non-negative amount."
    if kind == "challenge":
        unit = payload.get("weekly_unit", 1)
        if isinstance(unit, bool) or not isinstance(unit, int) or unit not in (1, 2, 5, 10, 20):
            return "Choose a weekly savings increment of 1, 2, 5, 10 or 20."
        # One record per person holds the saved week numbers (1-52); the
        # page reads them back to restore ticks, so both fields are strict.
        # Duplicates are rejected rather than silently de-duplicated: the
        # client is the only writer and always sends the set it holds.
        person = payload.get("person")
        if not isinstance(person, str) or not person.strip():
            return "person must be a non-empty string."
        weeks = payload.get("weeks")
        if not isinstance(weeks, list):
            return "weeks must be a list of whole numbers from 1 to 52."
        # bool is excluded explicitly: True/False are ints in Python but
        # are never meaningful week numbers.
        for week in weeks:
            if isinstance(week, bool) or not isinstance(week, int) \
                    or not 1 <= week <= 52:
                return "Each week must be a whole number from 1 to 52."
        if len(set(weeks)) != len(weeks):
            return "weeks must not contain duplicates."
    return None


def _year_or_error(request_data):
    """(year, None) for a valid year in the body, or (None, message)."""
    year = request_data.get("year")
    if isinstance(year, str) and year.strip().isdigit():
        year = int(year.strip())
    if isinstance(year, bool) or not isinstance(year, int) \
            or not YEAR_MIN <= year <= YEAR_MAX:
        return None, f"year must be a whole number between {YEAR_MIN} and {YEAR_MAX}."
    return year, None


def _parse_year(raw):
    """Year from a URL segment, or None when it is not a valid one."""
    try:
        year = int(raw)
    except ValueError:
        return None
    return year if YEAR_MIN <= year <= YEAR_MAX else None


def _display_name(user):
    """Member name for a close history row; null-safe for deleted users."""
    if user is None:
        return None
    profile = getattr(user, "profile", None)
    return profile.display_name if profile is not None else user.get_username()


class FeatureRecordCollection(APIView):
    """GET lists one feature kind for the household; POST adds a record.

    An unknown kind 400s (it is a URL mistake, not a missing record), and a
    payload must be a JSON object: the record has no meaning without one.
    """

    permission_classes = [IsHouseholdMember]

    def get(self, request, kind):
        if kind not in FeatureRecord.KINDS:
            return Response({"detail": "Unknown feature kind."},
                            status=status.HTTP_400_BAD_REQUEST)
        records = (FeatureRecord.objects
                   .filter(household=request.household, kind=kind)
                   .select_related("created_by__profile"))
        return Response(FeatureRecordSerializer(records, many=True).data)

    def post(self, request, kind):
        if kind not in FeatureRecord.KINDS:
            return Response({"detail": "Unknown feature kind."},
                            status=status.HTTP_400_BAD_REQUEST)
        if not isinstance(request.data, dict) or not isinstance(request.data.get("payload"), dict):
            return Response({"detail": "A JSON object with a 'payload' object is required."},
                            status=status.HTTP_400_BAD_REQUEST)
        payload = request.data["payload"]
        error = validate_feature_payload(kind, payload)
        if error:
            return Response({"detail": error}, status=status.HTTP_400_BAD_REQUEST)
        record = FeatureRecord.objects.create(
            household=request.household, kind=kind, payload=payload,
            created_by=request.user,
        )
        return Response(FeatureRecordSerializer(record).data,
                        status=status.HTTP_201_CREATED)


class FeatureRecordDetail(APIView):
    """PATCH/DELETE one record of a feature kind. Scoped by household and
    kind, so another household's record - or the right id under the wrong
    kind - 404s instead of leaking or cross-editing data."""

    permission_classes = [IsHouseholdMember]

    def _get(self, request, kind, pk):
        if kind not in FeatureRecord.KINDS:
            return None
        try:
            pk = int(pk)
        except ValueError:
            return None
        return (FeatureRecord.objects
                .filter(household=request.household, kind=kind, pk=pk)
                .select_related("created_by__profile")
                .first())

    def patch(self, request, kind, pk):
        record = self._get(request, kind, pk)
        if record is None:
            return Response({"detail": "Not found."},
                            status=status.HTTP_404_NOT_FOUND)
        if not isinstance(request.data, dict) or not isinstance(request.data.get("payload"), dict):
            return Response({"detail": "A JSON object with a 'payload' object is required."},
                            status=status.HTTP_400_BAD_REQUEST)
        payload = request.data["payload"]
        error = validate_feature_payload(kind, payload)
        if error:
            return Response({"detail": error}, status=status.HTTP_400_BAD_REQUEST)
        record.payload = payload
        record.save(update_fields=["payload", "updated_at"])
        return Response(FeatureRecordSerializer(record).data)

    def delete(self, request, kind, pk):
        record = self._get(request, kind, pk)
        if record is None:
            return Response({"detail": "Not found."},
                            status=status.HTTP_404_NOT_FOUND)
        record.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


def _payload_number(payload, key):
    """A payload money value as Decimal, or None when it is not one."""
    value = payload.get(key)
    if not _is_non_negative_number(value):
        return None
    return Decimal(str(value))


def summarize_feature_records(kind, records):
    """Household rollup per kind, computed from the stored payloads. Money
    fields were validated non-negative on the way in, so totals are plain
    sums; missing or malformed figures count as nothing rather than break."""
    entries = [{"id": r.id, "payload": r.payload,
                "created_by": _display_name(r.created_by),
                "created_at": r.created_at} for r in records]

    def total_for(key):
        return money(sum((_payload_number(r.payload, key) or Decimal("0")
                          for r in records), Decimal("0")))

    if kind == "account":
        owned = owed = Decimal("0")
        for r in records:
            amount = _payload_number(r.payload, "amount")
            if amount is None:
                continue
            if r.payload.get("side") == "owe":
                owed += amount
            else:
                owned += amount
        return {"count": len(records), "owned": money(owned),
                "owed": money(owed), "records": entries}
    if kind in ("t-bill", "investment"):
        return {"count": len(records), "total": total_for("amount"),
                "records": entries}
    if kind == "project":
        total = sum((_payload_number(r.payload, "total") or Decimal("0")
                     for r in records), Decimal("0"))
        planned = paid = Decimal("0")
        for r in records:
            for stage in r.payload.get("stages") or []:
                if not isinstance(stage, dict):
                    continue
                amount = _payload_number(stage, "amount") or Decimal("0")
                planned += amount
                if stage.get("done"):
                    paid += amount
        return {"count": len(records), "total": money(total),
                "planned": money(planned), "paid": money(paid),
                "records": entries}
    if kind == "fee":
        total = sum((_payload_number(r.payload, "total") or Decimal("0")
                     for r in records), Decimal("0"))
        paid = Decimal("0")
        for r in records:
            for payment in r.payload.get("payments") or []:
                if isinstance(payment, dict):
                    paid += _payload_number(payment, "amount") or Decimal("0")
        return {"count": len(records), "total": money(total),
                "paid": money(paid), "records": entries}
    # assistant and year-end have no meaningful cross-record total; the list
    # of turns / closes is the summary.
    return {"count": len(records), "records": entries}


class FeatureSummaryView(APIView):
    """Read-only household-scoped rollup for one feature kind. The kind
    comes from the URL; an unknown kind 400s like the collection route."""

    permission_classes = [IsHouseholdMember]

    def get(self, request, kind):
        if kind not in FeatureRecord.KINDS:
            return Response({"detail": "Unknown feature kind."},
                            status=status.HTTP_400_BAD_REQUEST)
        records = list(FeatureRecord.objects
                       .filter(household=request.household, kind=kind)
                       .select_related("created_by__profile")
                       .order_by("-created_at", "-id"))
        return Response(summarize_feature_records(kind, records))


def assistant_answer(question):
    """Deterministic, local answer: keyword routing to guidance about the
    pages that already hold the household's figures. No external AI service
    is called, and the same question always gets the same answer."""
    text = question.lower()
    if any(word in text for word in ("bill", "recurring", "subscription")):
        return ("Recurring bills are on the Recurring bills page: each one "
                "repeats monthly and any single month can be skipped there.")
    if any(word in text for word in ("spend", "spending", "spent", "expense", "budget")):
        return ("This month's spending is on the dashboard, and every month's "
                "income, spending and savings is on the Year ledger page.")
    if any(word in text for word in ("pot", "save", "savings", "goal")):
        return ("Pots and goals are on the Pots page; their combined balance "
                "is shown on the dashboard.")
    if any(word in text for word in ("project", "instalment", "installment", "fee", "school")):
        return ("Staged projects and school fees each have their own page "
                "listing every planned payment and what has been paid.")
    return ("I can point you to the figures already recorded in "
            "MoneyMatters: the dashboard for this month, the Year ledger for "
            "the whole year, and each feature page for its detail.")


class AssistantAskView(APIView):
    """POST a question, get a deterministic local answer, keep the turn.

    The record is a feature record like any other, so conversation history
    is household-scoped and shows up under /api/features/assistant/.
    """

    permission_classes = [IsHouseholdMember]

    def post(self, request):
        raw = request.data.get("question") if isinstance(request.data, dict) else None
        if not isinstance(raw, str) or not raw.strip():
            return Response({"detail": "question must be a non-empty string."},
                            status=status.HTTP_400_BAD_REQUEST)
        question = " ".join(raw.split())[:MAX_QUESTION]
        answer = assistant_answer(question)
        record = FeatureRecord.objects.create(
            household=request.household,
            kind=FeatureRecord.Kind.ASSISTANT,
            payload={"question": question, "answer": answer},
            created_by=request.user,
        )
        return Response({
            "id": record.id,
            "question": question,
            "answer": answer,
            "created_at": record.created_at,
        }, status=status.HTTP_201_CREATED)


class YearEndCloseView(APIView):
    """POST close one year for the household, with carry-forward options.

    One close per household and year: a second close 400s, and the unique
    constraint on (household, year) for kind="year-end" is the backstop if
    two requests race.
    """

    permission_classes = [IsHouseholdMember]

    def post(self, request):
        if not isinstance(request.data, dict):
            return Response({"detail": "A JSON object is required."},
                            status=status.HTTP_400_BAD_REQUEST)
        year, error = _year_or_error(request.data)
        if error:
            return Response({"detail": error}, status=status.HTTP_400_BAD_REQUEST)
        carry = request.data.get("carry", {})
        if not isinstance(carry, dict) or any(
                not isinstance(value, bool) for value in carry.values()):
            return Response({"detail": "carry options must be booleans."},
                            status=status.HTTP_400_BAD_REQUEST)
        try:
            with transaction.atomic():
                record = FeatureRecord.objects.create(
                    household=request.household,
                    kind=FeatureRecord.Kind.YEAR_END,
                    year=year,
                    payload={"carry": carry},
                    created_by=request.user,
                )
        except IntegrityError:
            return Response({"detail": f"{year} is already closed."},
                            status=status.HTTP_400_BAD_REQUEST)
        return Response(FeatureRecordSerializer(record).data,
                        status=status.HTTP_201_CREATED)


class YearEndStatusView(APIView):
    """GET one year's close status plus the household's close history."""

    permission_classes = [IsHouseholdMember]

    def get(self, request, year):
        parsed = _parse_year(year)
        if parsed is None:
            return Response({"detail": f"year must be a whole number between {YEAR_MIN} and {YEAR_MAX}."},
                            status=status.HTTP_400_BAD_REQUEST)
        closes = (FeatureRecord.objects
                  .filter(household=request.household, kind=FeatureRecord.Kind.YEAR_END)
                  .select_related("created_by__profile")
                  .order_by("-year", "-id"))
        latest = closes.first()
        carried = closes.filter(year__lte=parsed).first()
        return Response({
            "year": parsed,
            "closed": closes.filter(year=parsed).exists(),
            "last_closed_year": latest.year if latest is not None else None,
            "carry_forward_from": carried.year if carried is not None else None,
            "history": [{
                "year": close.year,
                "carry": close.payload.get("carry", {}),
                "closed_at": close.created_at,
                "closed_by": _display_name(close.created_by),
            } for close in closes],
        })
