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
    def test_one_copy_a_day_the_newest_fourteen_and_one_a_month(self):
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
        # The fourteen newest, and the first copy of the older month.
        self.assertEqual(len(rows), backups.KEEP + 1)
        self.assertIn("auto-2000-01-01.sqlite3", [r["name"] for r in rows])
        self.assertEqual(sorted(rows[0]), ["created", "kind", "name", "size"])
        self.assertGreater(rows[0]["size"], 3)

    def test_disabled_under_tests(self):
        self.assertFalse(settings.BACKUPS_ENABLED)


class SecondCopyTests(SimpleTestCase):
    def test_copied_when_the_folder_is_there_and_skipped_when_not(self):
        folder = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, folder)
        source = folder / "live.sqlite3"
        connection = sqlite3.connect(source)
        connection.execute("create table t (x)")
        connection.close()
        drive = folder / "drive"
        setting = folder / "backup_folder.txt"
        setting.write_text(str(drive), encoding="utf-8")
        database = {"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": source}}
        with override_settings(BACKUP_DIR=folder / "backups", BACKUP_FOLDER_FILE=setting), \
                mock.patch.object(settings, "DATABASES", database):
            backups.daily_backup()
            self.assertFalse(drive.exists())
            self.assertFalse(backups.second_copy_status()["connected"])
            copies = drive / backups.SUBFOLDER
            copies.mkdir(parents=True)
            for day in range(1, 20):
                (copies / f"auto-2000-01-{day:02d}.sqlite3").write_bytes(b"old")
            (copies / "mine.txt").write_bytes(b"keep")
            backups.daily_backup()
            status = backups.second_copy_status()
        self.assertEqual(len(list(copies.glob(backups.PATTERN))), backups.KEEP + 1)
        self.assertTrue((copies / status["latest"]).stat().st_size > 3)
        self.assertTrue((copies / "mine.txt").exists())


class LockDownTests(APITestCase):
    def test_no_second_household_can_sign_itself_up(self):
        make_household(username="boss")
        response = self.client.post("/api/auth/signup/", {
            "full_name": "Stranger", "email": "stranger@example.com",
            "password": PASSWORD})
        self.assertEqual(response.status_code, 403)
        self.assertFalse(User.objects.filter(email="stranger@example.com").exists())
        orphan = User.objects.create_user(username="orphan", password=PASSWORD)
        self.client.force_login(orphan)
        response = self.client.post("/api/onboard/", {
            "household_name": "Mine", "full_name": "O", "pots": []}, format="json")
        self.assertEqual(response.status_code, 403)

    def test_database_only_moves_from_this_computer(self):
        admin, _hh, _p = make_household(username="boss")
        self.client.force_login(admin)
        away = {"REMOTE_ADDR": "192.168.1.20"}
        self.assertEqual(self.client.get("/api/sync/backup/", **away).status_code, 403)
        self.assertEqual(self.client.post("/api/sync/restore/", **away).status_code, 403)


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


class PhoneAccessTests(APITestCase):
    def setUp(self):
        import tempfile
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.flag = Path(folder.name) / "phone_access.txt"
        override = self.settings(PHONE_ACCESS_FILE=self.flag)
        override.enable()
        self.addCleanup(override.disable)
        self.admin, _household, _profile = make_household(username="admin")
        self.client.force_login(self.admin)

    def test_admin_on_this_computer_can_switch_it_on_and_off(self):
        response = self.client.post("/api/phone-access/", {"enabled": True}, format="json")
        self.assertEqual((response.status_code, response.data["enabled"]), (200, True))
        self.assertTrue(self.flag.is_file())
        self.client.post("/api/phone-access/", {"enabled": False}, format="json")
        self.assertFalse(self.flag.is_file())

    def test_it_cannot_be_changed_from_another_device(self):
        response = self.client.post("/api/phone-access/", {"enabled": True}, format="json",
                                    REMOTE_ADDR="192.168.1.20")
        self.assertEqual(response.status_code, 403)
        self.assertFalse(self.flag.is_file())


class HouseholdResetTests(APITestCase):
    def setUp(self):
        from datetime import date
        from decimal import Decimal
        from ledger.models import Pot, RecurringExpense, Transaction
        self.admin, self.household, self.profile = make_household(username="admin")
        self.other, other_household, _profile = make_household(username="neighbour")
        self.member = User.objects.create_user("helper", "helper@example.test", PASSWORD)
        UserProfile.objects.create(user=self.member, household=self.household,
                                   permission_role=UserProfile.Permission.MEMBER)
        for household in (self.household, other_household):
            pot = Pot.objects.create(household=household, name="Holiday")
            Transaction.objects.create(household=household, date=date(2026, 6, 1), kind="POT_REFUND",
                                       category="Savings", amount=Decimal("10"), pot=pot)
            RecurringExpense.objects.create(household=household, name="Rent", category="Housing",
                                            amount=Decimal("100"))
        self.other_household = other_household
        self.client.force_login(self.admin)

    def reset(self, **body):
        data = {"current_password": PASSWORD, "confirm_name": self.household.name, **body}
        return self.client.post("/api/household/reset/", data, format="json")

    def test_clears_only_this_households_figures_and_keeps_its_people(self):
        from ledger.models import Pot, RecurringExpense, Transaction
        self.assertEqual(self.reset().status_code, 200)
        for model in (Pot, RecurringExpense, Transaction):
            self.assertFalse(model.objects.filter(household=self.household).exists())
            self.assertTrue(model.objects.filter(household=self.other_household).exists())
        self.assertEqual(self.household.members.count(), 2)
        self.assertTrue(self.client.get("/api/me/").json()["onboarded"])

    def test_needs_the_password_and_the_household_name(self):
        from ledger.models import Pot
        self.assertEqual(self.reset(current_password="wrong").status_code, 400)
        self.assertEqual(self.reset(confirm_name="Something else").status_code, 400)
        self.assertTrue(Pot.objects.filter(household=self.household).exists())

    def test_only_an_admin_can_reset(self):
        from ledger.models import Pot
        self.client.force_login(self.member)
        self.assertEqual(self.reset().status_code, 403)
        self.assertTrue(Pot.objects.filter(household=self.household).exists())

    def test_nothing_is_deleted_when_the_safety_copy_fails(self):
        from ledger.models import Pot
        with mock.patch("accounts.api.safety_copy", side_effect=OSError("disk full")):
            self.assertEqual(self.reset().status_code, 503)
        self.assertTrue(Pot.objects.filter(household=self.household).exists())


def _app_database(path, marker):
    """A small file shaped like a backup of this app, tagged so a test can
    tell which copy ended up live."""
    conn = sqlite3.connect(path)
    conn.execute("CREATE TABLE django_migrations (id INTEGER)")
    conn.execute("CREATE TABLE probe (marker TEXT)")
    conn.execute("INSERT INTO probe VALUES (?)", (marker,))
    conn.commit()
    conn.close()


def _marker(path):
    conn = sqlite3.connect(path)
    try:
        return conn.execute("SELECT marker FROM probe").fetchone()[0]
    finally:
        conn.close()


class RestoreNeedsPasswordTests(APITestCase):
    """Restoring replaces every figure, so it asks for the password the same
    way a reset does, whether the copy is uploaded or already saved."""

    def setUp(self):
        self.admin, _hh, _p = make_household(username="boss")
        self.client.force_login(self.admin)
        self.folder = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.folder)
        self.live = self.folder / "live.sqlite3"
        _app_database(self.live, "live")
        self.backups = self.folder / "backups"
        self.backups.mkdir()
        _app_database(self.backups / "before-reset-2026-12-30-101500.sqlite3", "saved")
        database = {"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": self.live}}
        # Only the restore views read DATABASES; the test database stays put.
        patcher = mock.patch("accounts.api.settings.DATABASES", database)
        patcher.start()
        self.addCleanup(patcher.stop)
        override = override_settings(BACKUP_DIR=self.backups)
        override.enable()
        self.addCleanup(override.disable)

    def upload(self, password):
        from django.core.files.uploadedfile import SimpleUploadedFile
        upload_path = self.folder / f"upload-{len(list(self.folder.glob('upload-*')))}.sqlite3"
        _app_database(upload_path, "uploaded")
        body = {"file": SimpleUploadedFile("backup.sqlite3", upload_path.read_bytes())}
        if password is not None:
            body["current_password"] = password
        with mock.patch("accounts.api.connection.close"):
            return self.client.post("/api/sync/restore/", body, format="multipart")

    def saved(self, name, password=PASSWORD):
        with mock.patch("accounts.api.connection.close"):
            return self.client.post("/api/sync/restore-saved/",
                                    {"name": name, "current_password": password}, format="json")

    def test_an_upload_needs_the_password(self):
        for password in (None, "wrong"):
            response = self.upload(password)
            self.assertEqual(response.status_code, 400)
            self.assertIn("current_password", response.json())
        self.assertEqual(_marker(self.live), "live")

    def test_an_upload_with_the_password_replaces_the_data(self):
        self.assertEqual(self.upload(PASSWORD).status_code, 200)
        self.assertEqual(_marker(self.live), "uploaded")
        # The data it replaced is kept beside it.
        self.assertEqual(len(list(self.folder.glob("live-before-restore-*.sqlite3"))), 1)

    def test_a_saved_copy_can_be_put_back(self):
        listed = self.client.get("/api/sync/backups/").json()
        self.assertEqual([(r["name"], r["kind"]) for r in listed],
                         [("before-reset-2026-12-30-101500.sqlite3", "safety")])
        self.assertEqual(self.saved("before-reset-2026-12-30-101500.sqlite3", "wrong").status_code, 400)
        self.assertEqual(_marker(self.live), "live")
        self.assertEqual(self.saved("before-reset-2026-12-30-101500.sqlite3").status_code, 200)
        self.assertEqual(_marker(self.live), "saved")

    def test_only_files_inside_the_backups_folder(self):
        for name in ("../live.sqlite3", str(self.live), "missing.sqlite3", "notes.txt", "", None):
            response = self.saved(name)
            self.assertEqual(response.status_code, 400, name)
            self.assertIn("name", response.json())
        self.assertEqual(_marker(self.live), "live")

    def test_a_damaged_copy_is_refused(self):
        (self.backups / "auto-2026-12-01.sqlite3").write_bytes(b"not a database")
        self.assertEqual(self.saved("auto-2026-12-01.sqlite3").status_code, 400)
        self.assertEqual(_marker(self.live), "live")

    def test_members_and_other_computers_cannot(self):
        away = {"REMOTE_ADDR": "192.168.1.20"}
        self.assertEqual(self.client.post("/api/sync/restore-saved/", **away).status_code, 403)
        member, _hh, _p = make_household(username="member", role=UserProfile.Permission.MEMBER)
        self.client.force_login(member)
        self.assertEqual(self.saved("before-reset-2026-12-30-101500.sqlite3").status_code, 403)


class RecoveryCodeTests(APITestCase):
    """A recovery code stops whoever is at the computer from resetting a password."""

    def test_reset_needs_the_code_once_one_is_made(self):
        user, _household, _profile = make_household(username="owner")
        user.email = "owner@example.com"
        user.set_password("Old-pass-2026!")
        user.save()
        self.client.force_login(user)
        code = self.client.post("/api/me/recovery-code/",
                                {"current_password": "Old-pass-2026!"}, format="json").json()["code"]
        self.client.logout()
        body = {"email": user.email, "new_password": "New-pass-2026!"}
        refused = self.client.post("/api/auth/local-reset/", body, format="json")
        self.assertEqual(refused.status_code, 400)
        allowed = self.client.post("/api/auth/local-reset/",
                                   {**body, "recovery_code": code.lower()}, format="json")
        self.assertLess(allowed.status_code, 300)
