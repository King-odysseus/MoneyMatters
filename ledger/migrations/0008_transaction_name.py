# Hand-written: Transaction gains an optional `name` for named one-off
# expenses. Blank with an empty-string default, so every row recorded before
# this migration stays valid unchanged and existing aggregations (which never
# read the column) keep counting transactions exactly once.
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('ledger', '0007_challenge_feature_record'),
    ]

    operations = [
        migrations.AddField(
            model_name='transaction',
            name='name',
            field=models.CharField(blank=True, default='', max_length=80),
        ),
    ]
