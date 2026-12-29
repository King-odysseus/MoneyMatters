from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("ledger", "0008_transaction_name")]
    operations = [
        migrations.AddField(
            model_name="pot", name="goal_amount",
            field=models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True),
        ),
        migrations.AddField(
            model_name="pot", name="goal_date",
            field=models.DateField(null=True, blank=True),
        ),
    ]
