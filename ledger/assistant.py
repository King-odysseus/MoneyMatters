"""Answers questions from the household's own figures. Keyword matching only:
no outside AI service, and the same question and books give the same answer."""
import re
from datetime import date

from django.utils import timezone

from .common import money
from .figures import ZERO, month_totals, pot_balances, safe_to_spend
from .fx import base_converter
from .insights import calendar_events
from .models import Budget, Pot, Transaction, day_in_month
from .mortgage import build_schedule
from .wealth import net_worth

HELP = ("I can answer questions about spending, income, what you saved, what is safe "
        "to spend, bills due, budgets, pots, the mortgage and net worth.")


def answer_question(household, question):
    words = set(re.findall(r"[a-z]+", question.lower()))
    text = question.lower()
    today = timezone.localdate()
    convert = base_converter(household)

    def amount(value, currency=None):
        return f"{currency or household.base_currency} {money(value)}"

    def asks(*terms):
        return any(term in words for term in terms)

    this_month = (today.year, today.month)
    totals = month_totals(household, [this_month], convert).get(this_month, {})
    income = totals.get("income", ZERO)
    spent = totals.get("expenses", ZERO)

    if "net worth" in text or "worth" in words:
        assets, debts = net_worth(household)
        owned = sum((a for _l, a, _k in assets), ZERO)
        owed = sum((a for _l, a, _k in debts), ZERO)
        return (f"Your net worth is {amount(owned - owed)}: {amount(owned)} owned "
                f"less {amount(owed)} owed.")
    if asks("mortgage"):
        mortgage = getattr(household, "mortgage", None)
        if mortgage is None:
            return "No mortgage has been set up yet."
        schedule = build_schedule(mortgage)
        return (f"You owe {amount(schedule.current_balance, mortgage.currency)} on the "
                f"mortgage. The monthly payment is "
                f"{amount(schedule.monthly_payment, mortgage.currency)} and it is due to "
                f"be paid off by {schedule.payoff_date.isoformat()}.")
    if "safe to spend" in text or "afford" in words or "left to spend" in text:
        return (f"You have {amount(safe_to_spend(household, this_month, convert))} safe to "
                f"spend this month, after spending, bills and money put into pots from "
                f"{amount(income)} of income.")
    if asks("budget", "budgets"):
        budgets = list(Budget.objects.filter(household=household))
        if not budgets:
            return "No budgets have been set yet."
        used = {}
        first = date(today.year, today.month, 1)
        for tx in Transaction.objects.filter(
                household=household, kind__in=Transaction.EXPENSE_KINDS,
                date__range=(first, day_in_month(*this_month))):
            used[tx.category] = used.get(tx.category, ZERO) + convert(
                tx.amount, tx.currency, tx.date)
        for bill in household.recurring_expenses.all():
            if bill.active_in(*this_month):
                used[bill.category] = used.get(bill.category, ZERO) + convert(
                    bill.amount_in(*this_month), bill.currency, first)
        return "Budgets this month: " + "; ".join(
            f"{b.category} {amount(used.get(b.category, ZERO))} of "
            f"{amount(convert(b.amount, b.currency, today))}" for b in budgets) + "."
    if asks("bill", "bills", "due", "recurring", "subscription", "subscriptions"):
        unpaid = [e for e in calendar_events(household, date(today.year, today.month, 1),
                                             day_in_month(*this_month))
                  if e["type"] == "bill" and e["status"] != "paid"]
        if not unpaid:
            return "There are no unpaid bills this month."
        return "Unpaid bills this month: " + "; ".join(
            f"{e['title']} {amount(e['amount'], e['currency'])} due {e['date'].isoformat()}"
            for e in unpaid) + "."
    if asks("pot", "pots", "goal", "goals"):
        balances = pot_balances(household, convert)
        pots = list(Pot.objects.filter(household=household))
        if not pots:
            return "No pots have been set up yet."
        return "Pot balances: " + "; ".join(
            f"{p.name} {amount(balances.get(p.id, ZERO))}" for p in pots) + "."
    if asks("income", "earn", "earned", "salary"):
        return f"{amount(income)} has come in this month."
    if asks("save", "saved", "saving", "savings"):
        return (f"You have saved {amount(income - spent)} this month "
                f"({amount(income)} in, {amount(spent)} out).")
    if asks("spend", "spending", "spent", "expense", "expenses"):
        return f"You have spent {amount(spent)} this month, including bills."
    return HELP
