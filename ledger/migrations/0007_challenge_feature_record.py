# Hand-written to match ledger/models.py FeatureRecord: the new "challenge"
# kind only extends the choices list on the kind column, so this is a
# metadata-only change - no table structure changes and existing records
# keep their stored kind values untouched.
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
        ("accounts", "0002_userprofile_full_name_userprofile_permission_role_and_more"),
        ("ledger", "0006_feature_records"),
    ]

    operations = [
        migrations.AlterField(
            model_name="featurerecord",
            name="kind",
            field=models.CharField(choices=[("assistant", "Assistant"), ("year-end", "Year close-out"), ("account", "Asset or liability account"), ("t-bill", "Treasury bill"), ("investment", "Investment"), ("project", "Staged project"), ("fee", "Fee"), ("challenge", "Savings challenge")], max_length=15),
        ),
    ]
