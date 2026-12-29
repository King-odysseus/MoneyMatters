"""Mortgage amortisation maths (MTG-01, MTG-04).

The schedule is computed from the stored loan parameters on every request
instead of storing payment rows, so editing parameters recalculates
instantly and there is no schedule to keep in sync.
"""
from dataclasses import dataclass
from datetime import date
from decimal import Decimal


@dataclass
class PaymentRow:
    number: int
    due: date
    rate: Decimal
    payment: Decimal
    interest: Decimal
    principal: Decimal
    balance: Decimal


@dataclass
class Schedule:
    rows: list
    monthly_payment: Decimal
    total_interest: Decimal
    payoff_date: date
    current_balance: Decimal
    total_paid: Decimal


def _add_months(d, months):
    year, month = divmod((d.year * 12 + d.month - 1) + months, 12)
    return date(year, month + 1, 1)


def rate_for(mortgage, at, changes=()):
    """Rate in force at date `at`: initial while the fixed period runs, then the
    post-fixed rate (MTG-02). A logged rate change takes over from its date;
    whichever happened most recently wins. `changes` is oldest first."""
    fixed_end = _add_months(mortgage.start_date, mortgage.fixed_years * 12)
    latest = next((c for c in reversed(changes) if c.effective_date <= at), None)
    if at >= fixed_end and (latest is None or latest.effective_date < fixed_end):
        return mortgage.post_fixed_rate
    return latest.rate if latest is not None else mortgage.initial_rate


def build_schedule(mortgage, rate_adjustment=Decimal("0"), extra_monthly=Decimal("0")):
    """Walk the loan month by month. What-if mode (MTG-06) passes tweaked
    rate/extra values through the same loop.

    The extra paid each month is the saved plan (`mortgage.extra_monthly`)
    plus any what-if `extra_monthly` on top. The contractual payment is
    recalculated whenever the rate changes, from the balance still owed over
    the months still left, so the loan keeps finishing at the end of the term
    instead of stalling or ending early after the fixed period."""
    extra = mortgage.extra_monthly + extra_monthly
    changes = list(mortgage.household.mortgage_rate_changes.order_by("effective_date"))

    balance = mortgage.loan_amount
    total_interest = Decimal("0")
    total_paid = Decimal("0")
    rows = []
    base_payment = Decimal("0")
    previous_rate = None
    # The term is the hard stop: no payment may be due after the final
    # scheduled month. The principal guard catches runaway scenarios where a
    # rate adjustment drives interest above the payment (loan stuck).
    total_months = mortgage.term_years * 12
    for i in range(1, total_months + 1):
        if balance <= 0:
            break
        due = _add_months(mortgage.start_date, i - 1)
        scheduled_rate = rate_for(mortgage, due, changes)
        annual_rate = scheduled_rate + rate_adjustment
        effective = annual_rate / Decimal("100") / 12
        if annual_rate != previous_rate:
            base_payment = _annuity(balance, effective, total_months - i + 1)
            previous_rate = annual_rate
        payment = base_payment + extra
        interest = (balance * effective).quantize(Decimal("0.01"))
        principal = min(payment - interest, balance)
        if principal <= 0:
            # Payment does not cover interest: loan is stuck, stop rather than loop.
            break
        balance -= principal
        total_interest += interest
        total_paid += interest + principal
        rows.append(PaymentRow(i, due, scheduled_rate,
                               interest + principal, interest, principal, balance))

    payoff = _add_months(mortgage.start_date, len(rows)) if rows else mortgage.start_date
    # Balance today means after the payments already due, not the end of the loan.
    today = date.today()
    paid_so_far = [r for r in rows if r.due <= today]
    # "Monthly payment" means what leaves the account now: after a rate change
    # the opening payment is history, so take this month's row.
    this_month = today.replace(day=1)
    current = next((r for r in rows if r.due >= this_month), rows[-1] if rows else None)
    return Schedule(
        rows=rows,
        monthly_payment=current.payment if current is not None else Decimal("0"),
        total_interest=total_interest,
        payoff_date=payoff,
        current_balance=paid_so_far[-1].balance if paid_so_far else mortgage.loan_amount,
        total_paid=total_paid,
    )


def _annuity(principal, monthly_rate, months):
    """Standard amortising payment for a fixed rate and term."""
    if monthly_rate == 0:
        return (principal / months).quantize(Decimal("0.01"))
    factor = (1 + monthly_rate) ** months
    return (principal * monthly_rate * factor / (factor - 1)).quantize(Decimal("0.01"))