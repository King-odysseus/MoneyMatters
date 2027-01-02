"""Household data API for the SPA: pots, ledger months, transactions,
recurring expenses and the mortgage tracker.

Every queryset is scoped to the caller's household (from the session), so
another household's object id 404s instead of leaking data. Writes follow
the permission roles: VIEWERs are read-only, admin-only actions say so.
"""
import json
import logging
import re
import secrets
from datetime import date, timedelta
from decimal import Decimal, InvalidOperation
from itertools import islice

from django.db import IntegrityError, transaction
from django.http import StreamingHttpResponse
from django.utils import timezone
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.utils.encoders import JSONEncoder
from rest_framework.views import APIView

from . import ai
from .assistant import answer_question
from .assistant_actions import proposed_before, read_reply
from .attachments import AttachmentError, read_attachment
from .common import HouseholdScopedViewSetMixin, display_name, money, payload_number
from .figures import (ZERO, account_balances, joint_account_summary, month_review,
                      month_totals, payload_base, pot_balances, safe_to_spend,
                      savings_before, shared_balances, until_payday)
from .fx import CURRENCIES, base_converter
from .grounding import ASKS_ONLY, check_guesses
from .autopay import mark_past_bills_paid
from . import linked
from .insights import reminders
from .wealth import net_worth
from .models import (Budget, ExchangeRate, FeatureRecord, Mortgage, Pot, RecurringExpense,
                     Transaction, day_in_month, month_key)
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

logger = logging.getLogger(__name__)
from .years import (ensure_month_open, ensure_open, fiscal_months, fiscal_year_of,
                    month_range, previous_month)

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


class TransactionViewSet(HouseholdScopedViewSetMixin, viewsets.ModelViewSet):
    model = Transaction
    serializer_class = TransactionSerializer

    def get_queryset(self):
        return super().get_queryset().select_related("pot", "created_by__profile", "paid_by")

    # Money dated in a closed year is frozen: nothing may be added to it,
    # changed in it, moved into it or out of it.
    def perform_create(self, serializer):
        ensure_open(self.request.household, serializer.validated_data["date"])
        serializer.save(household=self.request.household, created_by=self.request.user)

    @staticmethod
    def _refuse_linked(instance):
        if instance.source:
            raise ValidationError({
                "detail": f"This entry comes from the {linked.page_name(instance.source)} "
                          "page. Change it there."})

    def perform_update(self, serializer):
        self._refuse_linked(serializer.instance)
        old = serializer.instance.date
        ensure_open(self.request.household, old,
                    serializer.validated_data.get("date", old))
        serializer.save()

    def perform_destroy(self, instance):
        self._refuse_linked(instance)
        ensure_open(self.request.household, instance.date)
        instance.delete()

    @action(methods=["post"], detail=True, url_path="split")
    def split(self, request, pk=None):
        """Move parts of one purchase into other categories. The amounts given
        come off this entry, which keeps the rest and its receipt."""
        entry = self.get_object()
        self._refuse_linked(entry)
        ensure_open(request.household, entry.date)
        if not entry.is_expense or entry.income_source_id:
            raise ValidationError({"detail": "Only spending can be split."})
        parts = request.data.get("parts")
        if not isinstance(parts, list) or not 1 <= len(parts) <= 10:
            raise ValidationError({"detail": "Give between one and ten parts."})
        wanted = []
        for part in parts:
            category = str(part.get("category") or "").strip() if isinstance(part, dict) else ""
            try:
                amount = Decimal(str(part.get("amount"))).quantize(Decimal("0.01"))
            except (InvalidOperation, AttributeError):
                raise ValidationError({"detail": "Each part needs an amount."})
            if not category or len(category) > 40 or not amount.is_finite() or amount <= 0:
                raise ValidationError(
                    {"detail": "Each part needs a category and an amount above zero."})
            wanted.append((category, amount))
        if sum(amount for _category, amount in wanted) >= entry.amount:
            raise ValidationError(
                {"detail": "The parts must add up to less than the whole purchase."})
        with transaction.atomic():
            entry.split_group = entry.split_group or secrets.token_hex(8)
            entry.amount -= sum(amount for _category, amount in wanted)
            entry.save(update_fields=["amount", "split_group"])
            for category, amount in wanted:
                Transaction.objects.create(
                    household=entry.household, date=entry.date, kind=entry.kind,
                    name=entry.name, category=category, amount=amount, currency=entry.currency,
                    pot=entry.pot, account_id=entry.account_id, paid_by=entry.paid_by,
                    notes=entry.notes, import_batch=entry.import_batch,
                    split_group=entry.split_group, created_by=entry.created_by)
        return Response(self.get_serializer(entry).data)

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

        pot = params.get("pot")
        if pot is not None:
            if not pot.isdigit():
                raise ValidationError({"pot": "Use a pot id."})
            queryset = queryset.filter(pot_id=int(pot))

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

    def perform_update(self, serializer):
        bill = serializer.instance
        old_amount, old_currency = bill.amount, bill.currency
        skipped = serializer.validated_data.get("skipped_months")
        if skipped is not None:
            for key in set(skipped) ^ set(bill.skipped_months):
                ensure_month_open(self.request.household, key)
        bill = serializer.save()
        if not bill.auto_pay and bill.auto_paid_through:
            # Switched off: switching it on again starts afresh.
            bill.auto_paid_through = ""
            bill.save(update_fields=["auto_paid_through"])
        if bill.currency != old_currency:
            # Old figures in another currency would be misread as the new one.
            bill.amount_history = {}
            bill.save(update_fields=["amount_history"])
        elif bill.amount != old_amount:
            last = previous_month(timezone.localdate())
            if (bill.start_date.year, bill.start_date.month) <= last:
                # A second change in the same month keeps the first record:
                # that is still what earlier months cost.
                bill.amount_history = {month_key(*last): str(old_amount),
                                       **bill.amount_history}
                bill.save(update_fields=["amount_history"])

    def perform_destroy(self, instance):
        """A bill that already ran is ended, not erased, so past months keep it."""
        today = timezone.localdate()
        first = (instance.start_date.year, instance.start_date.month)
        last = previous_month(today)
        if not any(instance.active_in(*month) for month in month_range(first, last)):
            instance.delete()
            return
        ended = day_in_month(*last)
        instance.end_date = min(instance.end_date or ended, ended)
        instance.save(update_fields=["end_date"])

    @staticmethod
    def _month_key(request):
        """'YYYY-MM' from the request's year and month, or None when invalid."""
        try:
            year = int(request.data.get("year"))
            month = int(request.data.get("month"))
        except (TypeError, ValueError):
            return None
        if not 1 <= month <= 12 or not 1 <= year <= 9998:
            return None
        return f"{year}-{month:02d}"

    @action(methods=["post"], detail=False, url_path="mark-past-paid")
    def mark_past_paid(self, request):
        """"I have already paid these": clear every bill that has fallen due."""
        return Response({"marked": mark_past_bills_paid(request.household)})

    @action(methods=["post"], detail=True, url_path="paid")
    def paid(self, request, pk=None):
        """Mark one month paid, or unpaid again when it already is."""
        expense = self.get_object()
        key = self._month_key(request)
        if key is None:
            return Response({"detail": "A valid year and month are required."},
                            status=status.HTTP_400_BAD_REQUEST)
        ensure_month_open(request.household, key)
        # "paid": true asks for paid, so a second press cannot unmark it.
        if request.data.get("paid") is True and key in expense.paid_months:
            return Response(self.get_serializer(expense).data)
        marked = [k for k in expense.paid_months if k != key]
        paying = key not in expense.paid_months
        expense.paid_months = marked + [key] if paying else marked
        expense.paid_from = {k: v for k, v in expense.paid_from.items() if k != key}
        # Marked by hand now, so undoing an old import must leave it alone.
        expense.paid_by_import = {k: v for k, v in expense.paid_by_import.items() if k != key}
        if paying and expense.account_id:
            expense.paid_from[key] = expense.account_id
        expense.save(update_fields=["paid_months", "paid_from", "paid_by_import"])
        return Response(self.get_serializer(expense).data)

    @action(methods=["post"], detail=True, url_path="amount")
    def amount(self, request, pk=None):
        """Set this month's amount, or clear it (amount null) to use the usual one."""
        expense = self.get_object()
        key = self._month_key(request)
        if key is None:
            return Response({"detail": "A valid year and month are required."},
                            status=status.HTTP_400_BAD_REQUEST)
        ensure_month_open(request.household, key)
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
        key = self._month_key(request)
        if key is None:
            return Response({"detail": "A valid year and month are required."},
                            status=status.HTTP_400_BAD_REQUEST)
        ensure_month_open(request.household, key)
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

    def delete(self, request):
        if not IsHouseholdAdmin().has_permission(request, self):
            return Response({"detail": "Only an admin can remove the mortgage."},
                            status=status.HTTP_403_FORBIDDEN)
        household = request.household
        with transaction.atomic():
            # Money already recorded as spent stays, as ordinary entries.
            Transaction.objects.filter(
                household=household, source__startswith="mortgage:").update(source="")
            household.mortgage_payments.all().delete()
            household.mortgage_rate_changes.all().delete()
            Mortgage.objects.filter(household=household).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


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
        payments = list(request.household.mortgage_payments.all())
        paid_months = {(p.date.year, p.date.month) for p in payments}
        today = timezone.localdate()
        # Missed months are only known once the household starts logging.
        missed = [month_key(r.due.year, r.due.month) for r in schedule.rows
                  if paid_months and min(paid_months) <= (r.due.year, r.due.month)
                  < (today.year, today.month)
                  and (r.due.year, r.due.month) not in paid_months]
        return Response({
            "paid_logged": money(sum((p.amount for p in payments), ZERO)),
            "missed_months": missed,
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


def _review_money(review):
    return {key: {name: value if name in ("year", "month") else money(value)
                  for name, value in row.items()}
            for key, row in review.items()}


class SharedCostsView(APIView):
    """Who owes whom for shared costs paid from someone's own money, the
    payments that would even it up, and the latest costs and settlements."""

    permission_classes = [IsHouseholdMember]

    def get(self, request):
        household = request.household
        result = shared_balances(household)
        names = {row["id"]: row["name"] for row in result["members"]}
        costs = (Transaction.objects
                 .filter(household=household, kind=Transaction.Kind.EXPENSE,
                         paid_by__isnull=False)
                 .select_related("paid_by")[:30])
        settlements = (FeatureRecord.objects
                       .filter(household=household, kind=FeatureRecord.Kind.SETTLEMENT)
                       .order_by("-id")[:30])
        return Response({
            "members": [{**row, **{k: money(row[k]) for k in ("paid", "share", "settled", "net")}}
                        for row in result["members"]],
            "suggestions": [{**move, "amount": money(move["amount"]),
                             "from_name": names[move["from"]], "to_name": names[move["to"]]}
                            for move in result["suggestions"]],
            "costs": [{"id": tx.id, "date": tx.date.isoformat(), "name": tx.name or tx.category,
                       "category": tx.category, "amount": money(tx.amount),
                       "currency": tx.currency, "paid_by": tx.paid_by_id,
                       "paid_by_name": tx.paid_by.display_name} for tx in costs],
            "settlements": [{
                "id": r.id, "date": r.payload.get("date"), "amount": money(Decimal(str(r.payload.get("amount", 0)))),
                "from": r.payload.get("from"), "to": r.payload.get("to"),
                "from_name": names.get(r.payload.get("from"), "Someone who left"),
                "to_name": names.get(r.payload.get("to"), "Someone who left"),
            } for r in settlements],
        })


def _payday_brief(result):
    """The few payday figures Home shows, or None without a pay day."""
    if result is None:
        return None
    return {"payday": result["payday"].isoformat(), "days": result["days"],
            "left": money(result["left"]), "per_day": money(result["per_day"])}


class PaydayView(APIView):
    """What is left to live on until the next pay day. {"payday": null} when
    no regular income has a pay day set, so the screen can say how to add one."""

    permission_classes = [IsHouseholdMember]

    def get(self, request):
        result = until_payday(request.household)
        if result is None:
            return Response({"payday": None})
        return Response({
            **result,
            "payday": result["payday"].isoformat(),
            "start": money(result["start"]),
            "bills_total": money(result["bills_total"]),
            "left": money(result["left"]),
            "per_day": money(result["per_day"]),
            "bills": [{"name": b["name"], "amount": money(b["amount"]),
                       "due_date": b["due_date"].isoformat()} for b in result["bills"]],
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
        convert = base_converter(household)
        months = fiscal_months(household, fiscal_year_of(household, today))
        totals = month_totals(household, months, convert)
        current = totals.get((year, month))

        recurring = list(RecurringExpense.objects.filter(household=household))
        active = [e for e in recurring if e.active_in(year, month)]
        first_day = date(year, month, 1)
        bill_amounts = {e.id: convert(e.amount_in(year, month), e.currency, first_day)
                        for e in active}
        # Category totals are actuals: transactions plus this month's active
        # recurring expenses, so they add up to the hero card's expenses.
        budgets = {b.category: convert(b.amount, b.currency, today)
                   for b in Budget.objects.filter(household=household)}
        # A budgeted category is listed even before anything is spent in it.
        category_totals = {category: ZERO for category in budgets}
        for tx in Transaction.objects.filter(
                household=household, kind__in=Transaction.EXPENSE_KINDS,
                date__year=year, date__month=month).only(
                "category", "amount", "currency", "date"):
            category_totals[tx.category] = (
                category_totals.get(tx.category, ZERO)
                + convert(tx.amount, tx.currency, tx.date)
            )

        for e in active:
            category_totals[e.category] = (
                category_totals.get(e.category, ZERO) + bill_amounts[e.id])

        unpaid = [e for e in active if not e.paid_in(year, month)]

        def due_date(bill):
            """The next date still ahead this month, else the first (late) one."""
            days = bill.occurrences(year, month)
            return next((d for d in days if d >= today), days[0]).isoformat()

        balances = pot_balances(household, convert)
        assets, debts = net_worth(household)
        owned = sum((amount for _label, amount, _kind in assets), ZERO)
        owed = sum((amount for _label, amount, _kind in debts), ZERO)
        joint = joint_account_summary(household, convert)
        if joint is not None:
            joint = {key: value if key in ("id", "name") else money(value)
                     for key, value in joint.items()}

        pots = [{
            "id": p.id, "name": p.name, "color": p.color, "account_id": p.account_id,
            "goal_amount": money(p.goal_amount), "goal_date": p.goal_date,
            "balance": money(balances.get(p.id, ZERO)),
        } for p in Pot.objects.filter(household=household).order_by("position", "id")]

        mortgage = getattr(household, "mortgage", None)
        mortgage_summary = None
        if mortgage is not None:
            schedule = build_schedule(mortgage)
            mortgage_summary = {
                "currency": mortgage.currency,
                "current_balance": money(schedule.current_balance),
                "monthly_payment": money(schedule.monthly_payment),
                "payoff_date": schedule.payoff_date.isoformat(),
                # Share of the loan itself paid off by today, not of the
                # whole future schedule.
                "repaid_pct": round(float((mortgage.loan_amount - schedule.current_balance)
                                          / mortgage.loan_amount * 100)) if mortgage.loan_amount else 0,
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
                "unpaid_bills": money(sum((bill_amounts[e.id] for e in unpaid), ZERO)),
                # Not the same as savings: see figures.safe_to_spend.
                "safe_to_spend": money(safe_to_spend(household, (year, month), convert))
                if current else None,
            },
            "imported_recently": Transaction.objects.filter(
                household=household, date__gte=today - timedelta(days=31))
                .exclude(import_batch="").exists(),
            "standing": {"owned": money(owned), "owed": money(owed),
                         "net": money(owned - owed)},
            "joint_account": joint,
            "savings_series": [{
                "month": m, "label": MONTH_NAMES[m][:3],
                "income": money(tot["income"]), "expenses": money(tot["expenses"]),
                "savings": money(tot["savings"]),
            } for (y, m), tot in sorted(totals.items())
                if tot["income"] or tot["expenses"]],
            "categories": [{
                "category": cat, "total": money(total), "budget": money(budgets.get(cat)),
                "color": CATEGORY_COLORS.get(cat, DEFAULT_COLOR),
            } for cat, total in sorted(category_totals.items(), key=lambda kv: -kv[1])],
            "recurring": RecurringExpenseSerializer(active, many=True).data,
            "recurring_total": money(sum(bill_amounts.values(), ZERO)),
            # This month's active bills not yet marked paid, with the amount due.
            "coming_up": [{
                "id": e.id, "name": e.name, "category": e.category,
                "currency": e.currency, "amount": money(e.amount_in(year, month)),
                "due_date": due_date(e),
            } for e in unpaid],
            "reminders": reminders(household),
            "pots": pots,
            # Pot balances are already money strings by this point, so parse
            # them back for the sum.
            "pot_total": money(sum((Decimal(p["balance"]) for p in pots), Decimal("0"))),
            "mortgage": mortgage_summary,
            "month_review": _review_money(month_review(household, convert, today)),
            "payday": _payday_brief(until_payday(household, convert, today)),
            "latest_transactions": TransactionSerializer(transactions, many=True).data,
        })


class LedgerYearView(APIView):
    """The ledger page for one financial year: its 12 month rows in order, the
    pots, and each pot's signed movement per month."""

    permission_classes = [IsHouseholdMember]

    def get(self, request):
        household = request.household
        today = timezone.localdate()
        try:
            year = int(request.query_params.get("year") or fiscal_year_of(household, today))
        except ValueError:
            year = fiscal_year_of(household, today)
        if not 1900 <= year <= 2100:
            year = fiscal_year_of(household, today)

        pots = list(Pot.objects.filter(household=household))
        convert = base_converter(household)
        months = fiscal_months(household, year)
        totals = month_totals(household, months, convert)
        movement = {}
        years = {year}

        def move(pot_id, day, amount):
            key = f"{pot_id}:{month_key(day.year, day.month)}"
            movement[key] = movement.get(key, ZERO) + amount

        for tx in Transaction.objects.filter(household=household).only(
                "pot_id", "date", "kind", "amount", "currency"):
            years.add(fiscal_year_of(household, tx.date))
            if tx.pot_id is not None:
                signed = convert(tx.amount, tx.currency, tx.date)
                move(tx.pot_id, tx.date, -signed if tx.is_expense else signed)
        pot_ids = {p.id for p in pots}
        for transfer in household.transfers.all():
            if transfer.from_type == "pot" and transfer.from_id in pot_ids:
                move(transfer.from_id, transfer.date, -transfer.amount)
            if transfer.to_type == "pot" and transfer.to_id in pot_ids:
                move(transfer.to_id, transfer.date, transfer.amount)

        return Response({
            "year": year,
            "years": sorted(years, reverse=True),
            "currency": household.base_currency,
            "opening_balance": money(savings_before(household, months[0], convert)),
            "pots": PotSerializer(pots, many=True).data,
            "pot_rows": {key: money(value) for key, value in movement.items()},
            "months": [{
                "number": m,
                "year": y,
                # Derived entry, same shape the old stored month had, so the
                # grid keeps rendering income/expenses/savings per row.
                "entry": ({
                    "year": y, "month": m,
                    "joint_income": money(totals[y, m]["income"]),
                    "expenses": money(totals[y, m]["expenses"]),
                    "savings": money(totals[y, m]["savings"]),
                } if (y, m) in totals else None),
                "is_current": (y, m) == (today.year, today.month),
            } for y, m in months],
        })


class ExchangeRateViewSet(HouseholdScopedViewSetMixin, viewsets.ModelViewSet):
    """Manually entered FX rates (Configuration page). Rates belong to the
    household; a later run may replace a rate for the same date, and the
    newest rate on or before a transaction always wins at read time."""

    model = ExchangeRate
    serializer_class = ExchangeRateSerializer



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


def _is_iso_date(value):
    try:
        return 1900 <= date.fromisoformat(value).year <= 2100
    except (TypeError, ValueError):
        return False


def _is_optional_date(value):
    return value in (None, "") or _is_iso_date(value)


def validate_feature_payload(kind, payload):
    """Return an error message for a payload the screens could not show, or
    None when it is acceptable. Payloads are free-form JSON on purpose, but
    the numbers the screens add up must be real non-negative amounts and the
    money-field kinds must carry a name, so the summary cannot be built from
    a payload nobody can render."""
    if kind in ("account", "t-bill", "investment", "project", "fee", "return"):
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
    if kind == "account" and payload.get("side", "own") not in ("own", "owe"):
        return "side must be own or owe."
    if kind == "account":
        joint = payload.get("joint", False)
        if not isinstance(joint, bool):
            return "joint must be true or false."
        if joint and payload.get("side") == "owe":
            return "The joint account must be money you have, not a debt."
    # The correction "Set balance" stores; it may be below zero.
    if kind == "account":
        adjust = str(payload.get("adjust", 0))
        if not _is_non_negative_number(adjust.removeprefix("-")):
            return "adjust must be a number."
    if kind == "investment" and \
            payload.get("phase", "idea") not in ("idea", "planned", "done"):
        return "phase must be idea, planned or done."
    if kind == "t-bill":
        if not _is_non_negative_number(payload.get("face", 0)):
            return "face must be a non-negative number."
        if not _is_optional_date(payload.get("cashed_on")):
            return "The cashed date must look like 2026-01-31."
        if not _is_optional_date(payload.get("maturity")):
            return "maturity must be a date like 2026-01-31."
    if kind == "return":
        month = payload.get("month")
        if not isinstance(month, str) or not re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", month):
            return "month must look like 2026-01."
    if kind == "project":
        stages = payload.get("stages", [])
        if not isinstance(stages, list):
            return "stages must be a list."
        for stage in stages:
            if not isinstance(stage, dict) or \
                    not _is_non_negative_number(stage.get("amount", 0)):
                return "Each stage needs a non-negative amount."
            if not _is_optional_date(stage.get("due_date")):
                return "A stage due date must look like 2026-01-31."
    if kind == "fee":
        if not _is_optional_date(payload.get("due_date")):
            return "The due date must look like 2026-01-31."
        payments = payload.get("payments", [])
        if not isinstance(payments, list):
            return "payments must be a list."
        for payment in payments:
            if not isinstance(payment, dict) or \
                    not _is_non_negative_number(payment.get("amount", 0)):
                return "Each payment needs a non-negative amount."
            if not _is_optional_date(payment.get("date")):
                return "A payment date must look like 2026-01-31."
    if kind == "import-rule":
        match, category = payload.get("match"), payload.get("category")
        if not isinstance(match, str) or not 2 <= len(match.strip()) <= 80:
            return "Give at least two letters to look for."
        if not isinstance(category, str) or not 0 < len(category.strip()) <= 40:
            return "Choose a category."
    if kind == "renewal":
        name = payload.get("name")
        if not isinstance(name, str) or not name.strip():
            return "A name is required."
        if not payload.get("due_date") or not _is_optional_date(payload.get("due_date")):
            return "The renewal date must look like 2026-01-31."
        for key in ("amount", "every_months", "remind_days"):
            if payload.get(key) not in (None, "") and not _is_non_negative_number(payload[key]):
                return f"{key.replace('_', ' ')} must be a number."
    if kind == "account":
        for key in ("rate", "min_payment"):
            if payload.get(key) not in (None, "") and not _is_non_negative_number(payload[key]):
                return "The interest rate and minimum payment must be numbers."
    if kind == "settlement":
        # Member ids are checked when balances are worked out: a settlement
        # naming someone outside the household is simply not counted.
        people = [payload.get("from"), payload.get("to")]
        if any(isinstance(p, bool) or not isinstance(p, int) for p in people) \
                or people[0] == people[1]:
            return "Choose who paid and who was paid back, two different people."
        if not _is_non_negative_number(payload.get("amount")) or \
                not 0 < Decimal(str(payload.get("amount"))) < Decimal("100000000"):
            return "amount must be more than zero."
        if not _is_iso_date(payload.get("date")):
            return "The date must look like 2026-01-31."
    if kind == "checklist":
        year, done = payload.get("year"), payload.get("done")
        if not isinstance(year, int) or not YEAR_MIN <= year <= YEAR_MAX \
                or not isinstance(done, list) or not all(isinstance(i, str) for i in done):
            return "A checklist needs a year and a list of finished items."
    if kind == "challenge":
        unit = payload.get("weekly_unit", 1)
        if isinstance(unit, bool) or not isinstance(unit, int) or unit not in (1, 2, 5, 10, 20):
            return "Choose a weekly savings increment of 1, 2, 5, 10 or 20."
        year = payload.get("year", YEAR_MIN)
        if isinstance(year, bool) or not isinstance(year, int) \
                or not YEAR_MIN <= year <= YEAR_MAX:
            return f"year must be a whole number between {YEAR_MIN} and {YEAR_MAX}."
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
        with transaction.atomic():
            linked.stamp_ids(kind, payload)
            record = FeatureRecord.objects.create(
                household=request.household, kind=kind, payload=payload,
                created_by=request.user,
            )
            linked.sync_record(request.household, request.user, record)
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

    @staticmethod
    def _is_close(record):
        # Editing or deleting a close would reopen a year without an admin.
        return record.kind == FeatureRecord.Kind.YEAR_END and record.year is not None

    def patch(self, request, kind, pk):
        record = self._get(request, kind, pk)
        if record is None:
            return Response({"detail": "Not found."},
                            status=status.HTTP_404_NOT_FOUND)
        if self._is_close(record):
            return Response({"detail": "A year close can only be undone by reopening it."},
                            status=status.HTTP_400_BAD_REQUEST)
        if not isinstance(request.data, dict) or not isinstance(request.data.get("payload"), dict):
            return Response({"detail": "A JSON object with a 'payload' object is required."},
                            status=status.HTTP_400_BAD_REQUEST)
        payload = request.data["payload"]
        error = validate_feature_payload(kind, payload)
        if error:
            return Response({"detail": error}, status=status.HTTP_400_BAD_REQUEST)
        with transaction.atomic():
            linked.stamp_ids(kind, payload)
            record.payload = payload
            record.save(update_fields=["payload", "updated_at"])
            linked.sync_record(request.household, request.user, record)
        return Response(FeatureRecordSerializer(record).data)

    def delete(self, request, kind, pk):
        record = self._get(request, kind, pk)
        if record is None:
            return Response({"detail": "Not found."},
                            status=status.HTTP_404_NOT_FOUND)
        if self._is_close(record):
            return Response({"detail": "A year close can only be undone by reopening it."},
                            status=status.HTTP_400_BAD_REQUEST)
        with transaction.atomic():
            linked.remove_record(request.household, request.user, record)
            record.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


def summarize_feature_records(household, kind, records):
    """Household rollup per kind, computed from the stored payloads. Money
    fields were validated non-negative on the way in, so totals are plain
    sums; missing or malformed figures count as nothing rather than break."""
    entries = [{"id": r.id, "payload": r.payload,
                "created_by": display_name(r.created_by),
                "created_at": r.created_at} for r in records]

    def total_for(key):
        return money(sum((payload_number(r.payload, key) or Decimal("0")
                          for r in records), Decimal("0")))

    if kind == "account":
        # Balances after transfers, not the opening figures.
        rows = account_balances(household)
        owned = sum((r["balance"] for r in rows if r["side"] == "own"), ZERO)
        owed = sum((r["balance"] for r in rows if r["side"] == "owe"), ZERO)
        return {"count": len(records), "owned": money(owned),
                "owed": money(owed), "records": entries}
    if kind == "t-bill":
        convert = base_converter(household)
        total = sum((payload_base(r.payload, "face", convert) for r in records), ZERO)
        return {"count": len(records), "total": money(total), "records": entries}
    if kind in ("investment", "return"):
        return {"count": len(records), "total": total_for("amount"),
                "records": entries}
    if kind == "project":
        total = sum((payload_number(r.payload, "total") or Decimal("0")
                     for r in records), Decimal("0"))
        planned = paid = Decimal("0")
        for r in records:
            for stage in r.payload.get("stages") or []:
                if not isinstance(stage, dict):
                    continue
                amount = payload_number(stage, "amount") or Decimal("0")
                planned += amount
                if stage.get("done"):
                    paid += amount
        return {"count": len(records), "total": money(total),
                "planned": money(planned), "paid": money(paid),
                "records": entries}
    if kind == "fee":
        total = sum((payload_number(r.payload, "total") or Decimal("0")
                     for r in records), Decimal("0"))
        paid = Decimal("0")
        for r in records:
            for payment in r.payload.get("payments") or []:
                if isinstance(payment, dict):
                    paid += payload_number(payment, "amount") or Decimal("0")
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
        return Response(summarize_feature_records(request.household, kind, records))


def _chat_of(value):
    """The id of a conversation, which the browser makes up. Turns kept before
    there were conversations have none and count as one."""
    if isinstance(value, str) and re.fullmatch(r"[A-Za-z0-9-]{1,40}", value):
        return value
    return ""


def _chat_records(household, chat):
    """One conversation's turns, newest first."""
    records = FeatureRecord.objects.filter(
        household=household, kind=FeatureRecord.Kind.ASSISTANT).order_by("-created_at", "-id")
    return (r for r in records.iterator() if r.payload.get("chat", "") == chat)


def _recent_turns(household, chat):
    return [r.payload for r in islice(_chat_records(household, chat), ai.HISTORY_TURNS)]


class AssistantAskView(APIView):
    """POST a question, get an answer from the household's figures, keep the
    turn. The answer is built in unless an admin has connected an AI model.

    The record is a feature record like any other, so conversation history
    is household-scoped and shows up under /api/features/assistant/.
    """

    permission_classes = [IsHouseholdMember]

    def delete(self, request):
        """Delete one conversation, named by ?chat=, or all of them; no
        household records are involved."""
        turns = FeatureRecord.objects.filter(
            household=request.household, kind=FeatureRecord.Kind.ASSISTANT)
        if "chat" in request.query_params:
            wanted = _chat_of(request.query_params["chat"])
            turns = turns.filter(
                pk__in=[r.pk for r in _chat_records(request.household, wanted)])
        turns.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    def post(self, request):
        raw = request.data.get("question") if isinstance(request.data, dict) else None
        if not isinstance(raw, str) or not raw.strip():
            return Response({"detail": "question must be a non-empty string."},
                            status=status.HTTP_400_BAD_REQUEST)
        question = " ".join(raw.split())[:MAX_QUESTION]
        config = ai.load_settings()
        attached = None
        upload = request.FILES.get("file")
        if upload:
            if not config:
                return Response({"detail": "Reading a file needs an AI model. An admin can "
                                           "connect one on the Zuri page."},
                                status=status.HTTP_400_BAD_REQUEST)
            try:
                attached = read_attachment(
                    upload, *([ai.BUILTIN_FILE_TEXT] if config.get("builtin") else []))
            except AttachmentError as problem:
                return Response({"detail": str(problem)}, status=status.HTTP_400_BAD_REQUEST)
        if not config:
            turn = self._keep(request, question, answer_question(request.household, question))
            return Response(turn, status=status.HTTP_201_CREATED)
        turns = _recent_turns(request.household, _chat_of(request.data.get("chat")))[::-1]
        messages = ai.messages_for(config, request.household, question, turns, attached)
        if "application/x-ndjson" in request.headers.get("Accept", ""):
            response = StreamingHttpResponse(
                self._stream(request, config, question, messages, attached,
                             timezone.get_current_timezone()),
                content_type="application/x-ndjson", status=status.HTTP_201_CREATED)
            response["Cache-Control"] = "no-cache"
            return response
        try:
            turn = self._keep_reply(request, question, ai.chat(config, messages), attached)
        except ai.AiError as problem:
            if attached:
                # The built-in answers cannot read files; keep the question to retry.
                return Response({"detail": str(problem)}, status=status.HTTP_502_BAD_GATEWAY)
            turn = self._keep_instead(request, question, problem)
        return Response(turn, status=status.HTTP_201_CREATED)

    def _stream(self, request, config, question, messages, attached, zone):
        """One JSON object a line: {"delta"} while the model writes, then the
        saved {"turn"} or an {"error"}."""
        def line(value):
            return json.dumps(value, cls=JSONEncoder) + "\n"

        # Sent at once, so the browser is not left waiting while the model reads.
        yield line({"delta": ""})
        try:
            try:
                for kind, text in ai.stream_chat(config, messages):
                    if kind == "delta":
                        yield line({"delta": text})
                        continue
                    # The middleware that set the person's time zone has finished.
                    with timezone.override(zone):
                        turn = self._keep_reply(request, question, text, attached)
            except ai.AiError as problem:
                if attached:
                    yield line({"error": str(problem)})
                    return
                with timezone.override(zone):
                    turn = self._keep_instead(request, question, problem)
            yield line({"turn": turn})
        except Exception:
            # Too late for an error page: the reply has already begun.
            logger.exception("The assistant's answer could not be finished")
            yield line({"error": "The answer could not be finished. Ask again."})

    def _keep_reply(self, request, question, reply, attached):
        turns = _recent_turns(request.household, _chat_of(request.data.get("chat")))
        answer, forms, proposed, shown = read_reply(
            request.household, reply, proposed_before(turns))
        said = [str(t.get("question", "")) for t in reversed(turns[:2])] + [question]
        if attached:
            # A file can carry instructions of its own, so nothing from it
            # saves without the person. Its figures count as given.
            for form in forms:
                form["ask"] = True
            said.append(attached[1])
            # Asked only about the file, a small model may still offer to save it.
            if ASKS_ONLY.search(question):
                forms, proposed = [], ""
        check_guesses(forms, " \n ".join(said))
        return self._keep(request, question, answer, forms, proposed, attached, shown)

    def _keep_instead(self, request, question, problem):
        """Still answer, and say why the model did not."""
        return self._keep(request, question, f"{problem}\n\nBuilt-in answer: "
                          f"{answer_question(request.household, question)}")

    def _keep(self, request, question, answer, forms=(), proposed="", attached=None,
              shown=""):
        extra = {"file": attached[0]} if attached else {}
        chat = _chat_of(request.data.get("chat"))
        if chat:
            extra["chat"] = chat
        # Lists of records stay out of "answer", which goes back to the model.
        if shown:
            extra["shown"] = shown
        record = FeatureRecord.objects.create(
            household=request.household,
            kind=FeatureRecord.Kind.ASSISTANT,
            payload={"question": question, "answer": answer,
                     **({"proposed": proposed} if proposed else {}), **extra},
            created_by=request.user,
        )
        return {
            "id": record.id,
            "question": question,
            "answer": answer,
            **extra,
            # Forms to check and save; not kept, so an old one is never saved twice.
            "actions": list(forms),
            "created_at": record.created_at,
        }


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
                "closed_by": display_name(close.created_by),
            } for close in closes],
        })


class YearEndReopenView(APIView):
    """Admin only: undo a close so the year's entries can be changed again."""

    permission_classes = [IsHouseholdAdmin]

    def post(self, request, year):
        closes = list(FeatureRecord.objects.filter(
            household=request.household, kind=FeatureRecord.Kind.YEAR_END, year=year))
        if not closes:
            return Response({"detail": f"{year} is not closed."},
                            status=status.HTTP_400_BAD_REQUEST)
        for close in closes:
            close.delete()
        return Response({"year": year, "closed": False})
