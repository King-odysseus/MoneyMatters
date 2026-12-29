# Hand-written to match ledger/models.py FeatureRecord; creates one new
# table and touches no existing table.
import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
        ("accounts", "0002_userprofile_full_name_userprofile_permission_role_and_more"),
        ("ledger", "0005_recurringexpense_paid_and_month_amounts"),
    ]

    operations = [
        migrations.CreateModel(
            name="FeatureRecord",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("kind", models.CharField(choices=[("assistant", "Assistant"), ("year-end", "Year close-out"), ("account", "Asset or liability account"), ("t-bill", "Treasury bill"), ("investment", "Investment"), ("project", "Staged project"), ("fee", "Fee")], max_length=15)),
                ("year", models.PositiveSmallIntegerField(blank=True, db_index=True, null=True)),
                ("payload", models.JSONField(blank=True, default=dict)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("created_by", models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="+", to=settings.AUTH_USER_MODEL)),
                ("household", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="feature_records", to="accounts.household")),
            ],
            options={
                "ordering": ["-created_at", "-id"],
                "constraints": [models.UniqueConstraint(condition=models.Q(("kind", "year-end")), fields=("household", "year"), name="uniq_feature_year_close")],
            },
        ),
    ]