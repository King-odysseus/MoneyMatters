"""The calendar of what is coming up, and the year-on-year reports."""
from datetime import date, timedelta
from decimal import Decimal

from django.utils import timezone
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.models import Household

from .autopay import apply_auto_payments
from .common import money, payload_number
from .figures import ZERO, month_totals
from .fx import base_converter
from .models import (Budget, FeatureRecord, RecurringExpense, RecurringIncome,
                     Transaction, day_in_month, month_key)
from .mortgage import build_schedule
from .permissions import IsHouseholdMember
from .years import fiscal_months, fiscal_year_of, month_range

# Mortgage payments and incomes older than this stop nagging. Bills, fees and
# project stages stay until paid (bills for as far back as the year looked at).
REMINDER_LOOKBACK = timedelta(days=31)
REMINDER_AHEAD = timedelta(days=7)
# A budget this far used is worth a warning before it runs out.
BUDGET_NEARLY = Decimal("0.8")


def _status(paid, due, today):
    if paid:
        return "paid"
    return "overdue" if due < today else "due"


def _parse_date(value):
    try:
        return date.fromisoformat(value)
    except (TypeError, ValueError):
        return None


def calendar_events(household, start, end):
    """Every dated thing between `start` and `end`, sorted by date. Amounts are
    Decimals in the item's own currency."""
    today = timezone.localdate()
    base = household.base_currency
    events = []

    def add(day, kind, title, amount, currency, status, link, item_id=None):
        if start <= day <= end:
            events.append({"date": day, "type": kind, "title": title, "amount": amount,
                           "currency": currency, "status": status, "link": link,
                           "item_id": item_id, "month": month_key(day.year, day.month)})

    months = list(month_range((start.year, start.month), (end.year, end.month)))

    for bill in RecurringExpense.objects.filter(household=household):
        for year, month in months:
            if not bill.active_in(year, month):
                continue
            days = bill.occurrences(year, month)
            for day in days:
                # A weekly bill's month total is shared over its weeks.
                add(day, "bill", bill.name, bill.amount_in(year, month) / len(days),
                    bill.currency, _status(bill.paid_in(year, month), day, today), "/bills",
                    bill.id)

    for source in (RecurringIncome.objects.filter(household=household)
                   .prefetch_related("received")):
        received = {tx.income_month: tx for tx in source.received.all()}
        for year, month in months:
            if not source.active_in(year, month):
                continue
            tx = received.get(month_key(year, month))
            day = day_in_month(year, month, source.due_day)
            if tx is not None:
                status = "paid"
            else:
                status = "overdue" if day < today else "expected"
            add(day, "income", source.name, tx.amount if tx else source.amount,
                tx.currency if tx else source.currency, status, "/income", source.id)

    mortgage = getattr(household, "mortgage", None)
    if mortgage is not None:
        paid_months = {(p.date.year, p.date.month)
                       for p in household.mortgage_payments.all()}
        first_logged = min(paid_months, default=None)
        for row in build_schedule(mortgage).rows:
            key = (row.due.year, row.due.month)
            tracked = first_logged is not None and key >= first_logged
            if key in paid_months:
                status = "paid"
            elif row.due >= today or (tracked and key == (today.year, today.month)):
                status = "due"
            elif tracked:
                status = "overdue"
            else:
                # Nothing is known about payments before they were logged.
                status = "expected"
            add(row.due, "mortgage", "Mortgage payment", row.payment,
                mortgage.currency, status, "/mortgage")

    records = FeatureRecord.objects.filter(
        household=household, kind__in=["fee", "t-bill", "project", "renewal"]).order_by("id")
    for record in records:
        payload = record.payload
        currency = payload.get("currency") or base
        if record.kind == "fee":
            due = _parse_date(payload.get("due_date"))
            if due is None:
                continue
            total = payload_number(payload, "total") or ZERO
            paid = sum((payload_number(p, "amount") or ZERO
                        for p in payload.get("payments") or [] if isinstance(p, dict)), ZERO)
            left = max(total - paid, ZERO)
            title = str(payload.get("child") or payload.get("name") or "Fee")
            add(due, "fee", f"{title} fee", left or total, currency,
                _status(left == 0, due, today), "/fees")
        elif record.kind == "renewal":
            due = _parse_date(payload.get("due_date"))
            if due is None:
                continue
            add(due, "renewal", f"{payload.get('name', 'Renewal')} renews",
                payload_number(payload, "amount") or ZERO, currency,
                "overdue" if due < today else "expected", "/renewals", record.id)
        elif record.kind == "t-bill":
            maturity = _parse_date(payload.get("maturity"))
            if maturity is None or payload.get("cashed_on"):
                continue
            add(maturity, "t-bill", f"{payload.get('name', 'T-bill')} matures",
                payload_number(payload, "face") or ZERO, currency,
                "paid" if maturity < today else "expected", "/tbills")
        else:
            for stage in payload.get("stages") or []:
                if not isinstance(stage, dict):
                    continue
                due = _parse_date(stage.get("due_date"))
                if due is None:
                    continue
                add(due, "project",
                    f"{payload.get('name', 'Project')}: {stage.get('label', 'stage')}",
                    payload_number(stage, "amount") or ZERO, currency,
                    _status(bool(stage.get("done")), due, today), "/projects")

    events.sort(key=lambda e: (e["date"], e["type"], e["title"]))
    return events


def serialise_events(events):
    return [{**e, "date": e["date"].isoformat(), "amount": money(e["amount"])}
            for e in events]


def reminders(household):
    """Events that are overdue or due within the next week."""
    today = timezone.localdate()
    soon = today + REMINDER_AHEAD

    def wanted(e):
        if e["status"] == "overdue":
            # An unpaid bill, fee or stage is still owed however old it is.
            return e["type"] in ("bill", "fee", "project") or e["date"] >= today - REMINDER_LOOKBACK
        if e["status"] == "due":
            return e["date"] <= soon
        return e["status"] == "expected" and today <= e["date"] <= soon

    events = calendar_events(household, today - timedelta(days=366), soon)
    return (serialise_events([e for e in events if wanted(e) and e["type"] != "renewal"])
            + renewal_alerts(household, today) + budget_alerts(household, today))


def renewal_alerts(household, today):
    """Renewals within the notice each one asks for, or already past."""
    rows = []
    for record in FeatureRecord.objects.filter(household=household,
                                               kind=FeatureRecord.Kind.RENEWAL).order_by("id"):
        payload = record.payload
        due = _parse_date(payload.get("due_date"))
        notice = int(payload_number(payload, "remind_days") or 30)
        if due is None or due > today + timedelta(days=notice):
            continue
        rows.append({
            "date": due.isoformat(), "type": "renewal",
            "title": f"{payload.get('name', 'Renewal')} renews",
            "amount": money(payload_number(payload, "amount")) if payload.get("amount") else None,
            "currency": household.base_currency, "status": "overdue" if due < today else "due",
            "link": "/renewals", "item_id": record.id, "month": month_key(due.year, due.month)})
    return rows


def budget_alerts(household, today):
    """This month's budgets that are used up ("over") or nearly ("near"), as
    reminder rows: amount is what was spent, limit the budget. Spending counts
    the entries and every bill active this month, as Home and Budgets do."""
    budgets = list(Budget.objects.filter(household=household))
    if not budgets:
        return []
    convert = base_converter(household)
    year, month = today.year, today.month
    spent = {}
    for tx in Transaction.objects.filter(
            household=household, kind__in=Transaction.EXPENSE_KINDS,
            date__year=year, date__month=month).only("category", "amount", "currency", "date"):
        spent[tx.category] = spent.get(tx.category, ZERO) + convert(tx.amount, tx.currency, tx.date)
    for bill in RecurringExpense.objects.filter(household=household):
        if bill.active_in(year, month):
            spent[bill.category] = spent.get(bill.category, ZERO) + convert(
                bill.amount_in(year, month), bill.currency, date(year, month, 1))
    rows = []
    for budget in sorted(budgets, key=lambda b: b.category):
        limit = convert(budget.amount, budget.currency, today)
        used = spent.get(budget.category, ZERO)
        if limit <= ZERO or used < limit * BUDGET_NEARLY:
            continue
        rows.append({
            "date": today.isoformat(), "type": "budget", "title": f"{budget.category} budget",
            "amount": money(used), "limit": money(limit), "currency": household.base_currency,
            "status": "over" if used > limit else "near", "link": "/budgets",
            "item_id": budget.id, "month": month_key(year, month)})
    return rows


class BillsDueView(APIView):
    """How many bills fall due today or tomorrow, for the desktop pop-up. It
    answers without a sign-in so reminders still appear after the app has
    locked, so it gives a count only, and only to this computer."""

    authentication_classes = []
    permission_classes = [AllowAny]

    def get(self, request):
        if request.META.get("REMOTE_ADDR") not in ("127.0.0.1", "::1"):
            return Response({"detail": "Not found."}, status=404)
        household = Household.objects.first()
        if household is None:
            return Response({"count": 0})
        apply_auto_payments(household)
        today = timezone.localdate()
        events = calendar_events(household, today, today + timedelta(days=1))
        return Response({"count": sum(
            1 for e in events if e["type"] == "bill" and e["status"] != "paid")})


class CalendarView(APIView):
    permission_classes = [IsHouseholdMember]

    def get(self, request):
        params = request.query_params
        start = timezone.localdate()
        if params.get("from"):
            start = _parse_date(params["from"])
            if start is None or not 1900 <= start.year <= 2100:
                raise ValidationError({"detail": "from must be a date like 2026-01-31."})
        try:
            days = int(params.get("days") or 60)
        except ValueError:
            raise ValidationError({"detail": "days must be a whole number."})
        if not 1 <= days <= 400:
            raise ValidationError({"detail": "days must be between 1 and 400."})
        events = calendar_events(request.household, start, start + timedelta(days=days - 1))
        return Response({"events": serialise_events(events)})


def requested_year(request):
    """The ?year= financial year, defaulting to the one containing today."""
    raw = request.query_params.get("year")
    if not raw:
        return fiscal_year_of(request.household, timezone.localdate())
    if not raw.isdigit() or not 1900 <= int(raw) <= 2100:
        raise ValidationError({"detail": "year must be between 1900 and 2100."})
    return int(raw)


def _category_totals(household, months, convert, until=None):
    totals = {}
    last = day_in_month(*months[-1])
    if until is not None:
        last = min(last, until)
    for tx in Transaction.objects.filter(
            household=household, kind__in=Transaction.EXPENSE_KINDS,
            date__range=(date(*months[0], 1), last)):
        totals[tx.category] = (totals.get(tx.category, ZERO)
                               + convert(tx.amount, tx.currency, tx.date))
    today = until or timezone.localdate()
    for bill in RecurringExpense.objects.filter(household=household):
        for year, month in months:
            if (year, month) <= (today.year, today.month) and bill.active_in(year, month):
                totals[bill.category] = totals.get(bill.category, ZERO) + convert(
                    bill.amount_in(year, month), bill.currency, date(year, month, 1))
    return totals


def _people_totals(household, months, convert):
    """Income and spending per person: a bill or recurring income counts for
    its owner, any other entry for whoever recorded it."""
    people = {}

    def add(name, field, amount):
        name = "Joint" if name in (None, "", "JOINT") else name
        row = people.setdefault(name, {"income": ZERO, "expenses": ZERO})
        row[field] += amount

    for tx in (Transaction.objects.filter(
            household=household,
            date__range=(date(*months[0], 1), day_in_month(*months[-1])))
            .select_related("income_source", "created_by__profile")):
        if tx.income_source is not None:
            name = tx.income_source.owner
        else:
            profile = getattr(tx.created_by, "profile", None)
            name = profile.display_name if profile else None
        amount = convert(tx.amount, tx.currency, tx.date)
        if tx.kind in Transaction.INCOME_KINDS:
            add(name, "income", amount)
        elif tx.kind in Transaction.EXPENSE_KINDS:
            add(name, "expenses", amount)
    today = timezone.localdate()
    for bill in RecurringExpense.objects.filter(household=household):
        for year, month in months:
            if (year, month) <= (today.year, today.month) and bill.active_in(year, month):
                add(bill.owner, "expenses", convert(
                    bill.amount_in(year, month), bill.currency, date(year, month, 1)))
    return people


class ReportsView(APIView):
    permission_classes = [IsHouseholdMember]

    def get(self, request):
        household = request.household
        year = requested_year(request)
        convert = base_converter(household)
        months = fiscal_months(household, year)
        earlier = fiscal_months(household, year - 1)
        totals = month_totals(household, months, convert)
        before = month_totals(household, earlier, convert)
        empty = {"income": ZERO, "expenses": ZERO, "savings": ZERO}
        categories = _category_totals(household, months, convert)
        # A year still running is set against the same stretch of the one before.
        today = timezone.localdate()
        running = year == fiscal_year_of(household, today)
        cut = (day_in_month(today.year - 1, today.month, today.day)
               if running else None)
        old_categories = _category_totals(household, earlier, convert, cut)
        to_date = None
        if cut is not None:
            partial = month_totals(household, earlier, convert, cut).values()
            to_date = {
                f"previous_{key}": money(sum((row[key] for row in partial), ZERO))
                for key in ("income", "expenses", "savings")}
        names = sorted(set(categories) | set(old_categories),
                       key=lambda c: (-categories.get(c, ZERO), c))
        return Response({
            "year": year,
            "to_date": to_date,
            "currency": household.base_currency,
            "months": [{
                "number": month, "year": calendar_year,
                "income": money(totals.get((calendar_year, month), empty)["income"]),
                "expenses": money(totals.get((calendar_year, month), empty)["expenses"]),
                "savings": money(totals.get((calendar_year, month), empty)["savings"]),
                "previous_income": money(before.get((calendar_year - 1, month), empty)["income"]),
                "previous_expenses": money(
                    before.get((calendar_year - 1, month), empty)["expenses"]),
            } for calendar_year, month in months],
            "categories": [{
                "category": c, "total": money(categories.get(c, ZERO)),
                "previous": money(old_categories.get(c, ZERO)),
            } for c in names],
            "people": [{
                "name": name, "income": money(row["income"]),
                "expenses": money(row["expenses"]),
            } for name, row in sorted(_people_totals(household, months, convert).items())],
        })
