from django.db import migrations
from django.utils import timezone


def fill(apps, schema_editor):
    """Bills counted in every month before they had a start date, so existing
    ones start with the household's records; budgets move to their own table."""
    Household = apps.get_model("accounts", "Household")
    Transaction = apps.get_model("ledger", "Transaction")
    RecurringExpense = apps.get_model("ledger", "RecurringExpense")
    Budget = apps.get_model("ledger", "Budget")
    for household in Household.objects.all():
        earliest = (Transaction.objects.filter(household=household)
                    .order_by("date").values_list("date", flat=True).first())
        start = (earliest or timezone.localdate()).replace(day=1)
        bills = RecurringExpense.objects.filter(household=household)
        bills.update(start_date=start)
        # One budget per category: the first bill that had one, which is what
        # the dashboard showed.
        for bill in bills.filter(budget__gt=0).order_by("category", "name", "id"):
            Budget.objects.get_or_create(
                household=household, category=bill.category,
                defaults={"amount": bill.budget, "currency": bill.currency})


class Migration(migrations.Migration):

    dependencies = [
        ("ledger", "0010_transfer_recurringexpense_amount_history_and_more"),
    ]

    operations = [migrations.RunPython(fill, migrations.RunPython.noop)]
