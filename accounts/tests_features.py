"""Removing members, changing your own password, and the daily backups."""
import shutil
import sqlite3
import tempfile
from pathlib import Path
from unittest import mock

from django.conf import settings
from django.contrib.auth import get_user_model
from django.test import SimpleTestCase, override_settings
from rest_framework.test import APITestCase

from ledger.tests import PASSWORD, make_household

from . import backups
from .models import UserProfile

User = get_user_model()


class MemberRemovalTests(APITestCase):
    def setUp(self):
        self.admin, self.household, self.profile = make_household(username="boss")
        self.other, _hh, self.member = make_household(
            username="helper", role=UserProfile.Permission.MEMBER)
        self.member.household = self.household
        self.member.save()

    def test_admin_removes_a_member_and_the_address_is_freed(self):
        self.client.force_login(self.admin)
        url = f"/api/members/{self.member.pk}/"
        self.assertEqual(self.client.delete(url).status_code, 204)
        self.other.refresh_from_db()
        self.assertFalse(self.other.is_active)
        self.assertFalse(UserProfile.objects.filter(pk=self.member.pk).exists())
        again = self.client.post("/api/members/", {
            "email": "helper@example.com", "full_name": "H", "password": PASSWORD})
        self.assertEqual(again.status_code, 201)

    def test_not_self_not_by_members_not_across_households(self):
        self.client.force_login(self.admin)
        self.assertEqual(self.client.delete(
            f"/api/members/{self.profile.pk}/").status_code, 400)
        self.client.force_login(self.other)
        self.assertEqual(self.client.delete(
            f"/api/members/{self.profile.pk}/").status_code, 403)
        stranger, _hh, _p = make_household(username="stranger")
        self.client.force_login(stranger)
        self.assertEqual(self.client.delete(
            f"/api/members/{self.member.pk}/").status_code, 404)


class OwnPasswordTests(APITestCase):
    def test_change_keeps_the_session_and_checks_both_passwords(self):
        user, _hh, _p = make_household(
            username="me", role=UserProfile.Permission.VIEWER)
        self.assertTrue(self.client.login(username="me", password=PASSWORD))
        new = "An0ther!Long#Passphrase"
        for body, field in (({"current_password": "no", "new_password": new},
                             "current_password"),
                            ({"current_password": PASSWORD, "new_password": "1"},
                             "new_password")):
            response = self.client.post("/api/me/password/", body, format="json")
            self.assertEqual(response.status_code, 400)
            self.assertIn(field, response.json())
        response = self.client.post("/api/me/password/", {
            "current_password": PASSWORD, "new_password": new}, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.client.get("/api/me/").status_code, 200)
        user.refresh_from_db()
        self.assertTrue(user.check_password(new))


class DailyBackupTests(SimpleTestCase):
    def test_one_copy_a_day_and_only_the_newest_fourteen(self):
        folder = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, folder)
        source = folder / "live.sqlite3"
        connection = sqlite3.connect(source)
        connection.execute("create table t (x)")
        connection.close()
        target = folder / "backups"
        target.mkdir()
        for day in range(1, 20):
            (target / f"auto-2000-01-{day:02d}.sqlite3").write_bytes(b"old")
        database = {"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": source}}
        with override_settings(BACKUP_DIR=target), \
                mock.patch.object(settings, "DATABASES", database):
            backups.daily_backup()
            backups.daily_backup()
            rows = backups.list_backups()
        self.assertEqual(len(rows), backups.KEEP)
        self.assertEqual(sorted(rows[0]), ["created", "name", "size"])
        self.assertGreater(rows[0]["size"], 3)

    def test_disabled_under_tests(self):
        self.assertFalse(settings.BACKUPS_ENABLED)


class BackupListTests(APITestCase):
    def test_admin_only(self):
        admin, _hh, _p = make_household(username="boss")
        self.client.force_login(admin)
        folder = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, folder)
        with override_settings(BACKUP_DIR=folder):
            self.assertEqual(self.client.get("/api/sync/backups/").json(), [])
        member, _hh2, _p2 = make_household(
            username="member", role=UserProfile.Permission.MEMBER)
        self.client.force_login(member)
        self.assertEqual(self.client.get("/api/sync/backups/").status_code, 403)
