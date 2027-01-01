"""API-level tests for the accounts endpoints (auth, onboarding, invites,
members). They run through the real URL table with the SPA's auth class, so
the status codes here are the ones the frontend sees.
"""
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework.test import APIClient, APITestCase

import sqlite3

from ledger.models import Pot

from .models import Household, Invite, UserProfile

User = get_user_model()

PASSWORD = "Str0ng!Passw0rd#2026"


def make_household(name="Smith Household", role=UserProfile.Permission.ADMIN,
                   username=None, email=None):
    """A signed-up household: user, profile with the given role, done."""
    username = username or f"user-{User.objects.count() + 1}"
    email = email or f"{username}@example.com"
    user = User.objects.create_user(username=username, email=email, password=PASSWORD)
    household = Household.objects.create(name=name)
    profile = UserProfile.objects.create(
        user=user, household=household, full_name="Test User",
        permission_role=role,
    )
    return user, household, profile


class SignedOutTests(APITestCase):
    def test_me_requires_sign_in(self):
        response = self.client.get("/api/me/")
        self.assertEqual(response.status_code, 401)

    def test_dashboard_requires_sign_in(self):
        response = self.client.get("/api/dashboard/")
        self.assertEqual(response.status_code, 401)


class SpaCsrfCookieTests(APITestCase):
    """A browser that has never visited the site must still get the
    csrftoken cookie before its first unsafe API call.

    Without this, every POST (sign-in, onboarding, sign-out) from a fresh
    browser fails with 403 "CSRF cookie not set". The SPA index route is the
    one place every page load passes through, so it is where the cookie is
    planted.
    """

    def test_spa_index_sets_the_csrf_cookie(self):
        response = self.client.get("/")
        self.assertEqual(response.status_code, 200)
        self.assertIn("csrftoken", response.cookies)

    def test_spa_client_route_sets_the_csrf_cookie(self):
        # The catch-all serves the same index for client-side routes.
        response = self.client.get("/expenses/")
        self.assertEqual(response.status_code, 200)
        self.assertIn("csrftoken", response.cookies)


class OnboardingTests(APITestCase):
    def test_signup_without_invite_creates_an_account_needing_onboarding(self):
        # No invite means no household to join, so no profile may be created
        # (UserProfile.household is NOT NULL); onboarding does that next.
        response = self.client.post("/api/auth/signup/", {
            "full_name": "New Person",
            "email": "signup@example.com",
            "password": PASSWORD,
        })
        self.assertEqual(response.status_code, 201)
        self.assertFalse(response.json()["onboarded"])
        user = User.objects.get(email="signup@example.com")
        self.assertFalse(UserProfile.objects.filter(user=user).exists())

    def test_onboard_creates_household_pots_and_admin(self):
        user = User.objects.create_user(username="new", email="new@example.com",
                                        password=PASSWORD)
        self.client.force_login(user)

        response = self.client.post("/api/onboard/", {
            "full_name": "New Person",
            "household_name": "New Household",
            "pots": ["Holiday", "Car"],
        })

        self.assertEqual(response.status_code, 201)
        household = Household.objects.get(name="New Household")
        profile = user.profile
        self.assertEqual(profile.household, household)
        self.assertEqual(profile.permission_role, UserProfile.Permission.ADMIN)
        self.assertEqual(
            list(Pot.objects.filter(household=household).order_by("position")
                 .values_list("name", flat=True)),
            ["Holiday", "Car"],
        )

    def test_onboard_twice_is_refused(self):
        user, _household, _profile = make_household()
        self.client.force_login(user)

        response = self.client.post("/api/onboard/", {
            "full_name": "Test User", "household_name": "Second Household",
        })

        self.assertEqual(response.status_code, 400)
        self.assertEqual(Household.objects.count(), 1)


class InviteFlowTests(APITestCase):
    def test_create_invite_requires_admin(self):
        member, _household, _profile = make_household(role=UserProfile.Permission.MEMBER)
        self.client.force_login(member)

        response = self.client.post("/api/invites/", {"permission_role": "VIEWER"})

        self.assertEqual(response.status_code, 403)
        self.assertEqual(Invite.objects.count(), 0)

    def test_accept_invite_joins_with_invite_role_and_consumes_invite(self):
        admin_user, household, _profile = make_household()
        invite = Invite.objects.create(
            household=household, created_by=admin_user,
            permission_role=UserProfile.Permission.VIEWER,
        )

        response = self.client.post("/api/invites/accept/", {
            "token": invite.token,
            "full_name": "Late Joiner",
            "email": "joiner@example.com",
            "password": PASSWORD,
        })

        self.assertEqual(response.status_code, 201)
        joiner = User.objects.get(email="joiner@example.com")
        self.assertEqual(joiner.profile.household, household)
        self.assertEqual(joiner.profile.permission_role, UserProfile.Permission.VIEWER)
        # One use: the link is gone once someone has taken it.
        self.assertFalse(Invite.objects.filter(pk=invite.pk).exists())
        # And the joiner is signed in straight away.
        me = self.client.get("/api/me/")
        self.assertEqual(me.json()["profile"]["email"], "joiner@example.com")

    def test_expired_invite_is_not_usable(self):
        from django.utils import timezone
        from datetime import timedelta

        admin_user, household, _profile = make_household()
        invite = Invite.objects.create(
            household=household, created_by=admin_user,
            permission_role=UserProfile.Permission.MEMBER,
        )
        Invite.objects.filter(pk=invite.pk).update(
            expires_at=timezone.now() - timedelta(days=1)
        )

        response = self.client.post("/api/invites/accept/", {
            "token": invite.token,
            "full_name": "Late Joiner",
            "email": "joiner@example.com",
            "password": PASSWORD,
        })

        self.assertEqual(response.status_code, 400)
        self.assertFalse(User.objects.filter(email="joiner@example.com").exists())


class MemberRoleTests(APITestCase):
    def test_admin_can_change_a_role(self):
        admin, household, _profile = make_household()
        _member, _hh, member_profile = make_household(
            username="member", email="member@example.com")
        # move the second user into the first household
        member_profile.household = household
        member_profile.save(update_fields=["household"])
        self.client.force_login(admin)

        response = self.client.patch(f"/api/members/{member_profile.id}/",
                                     {"permission_role": "VIEWER"})

        self.assertEqual(response.status_code, 200)
        member_profile.refresh_from_db()
        self.assertEqual(member_profile.permission_role, UserProfile.Permission.VIEWER)

    def test_admin_cannot_demote_self(self):
        _admin, _household, admin_profile = make_household()
        self.client.force_login(admin_profile.user)

        response = self.client.patch(f"/api/members/{admin_profile.id}/",
                                     {"permission_role": "MEMBER"})

        self.assertEqual(response.status_code, 400)
        admin_profile.refresh_from_db()
        self.assertEqual(admin_profile.permission_role, UserProfile.Permission.ADMIN)

    def test_non_admin_cannot_change_roles(self):
        _admin, _household, _profile = make_household()
        _member, _hh, member_profile = make_household(
            username="member", email="member@example.com",
            role=UserProfile.Permission.MEMBER)
        self.client.force_login(member_profile.user)

        response = self.client.patch(f"/api/members/{member_profile.id}/",
                                     {"permission_role": "VIEWER"})

        self.assertEqual(response.status_code, 403)


class ViewerIsReadOnlyTests(APITestCase):
    def test_viewer_cannot_create_a_pot(self):
        _admin, _household, _profile = make_household()
        _viewer, _hh, viewer_profile = make_household(
            username="viewer", email="viewer@example.com",
            role=UserProfile.Permission.VIEWER)
        self.client.force_login(viewer_profile.user)

        response = self.client.post("/api/pots/", {"name": "Holiday"})

        self.assertEqual(response.status_code, 403)
        self.assertFalse(Pot.objects.filter(name="Holiday").exists())

    def test_viewer_can_still_read(self):
        _admin, _household, _profile = make_household()
        _viewer, _hh, viewer_profile = make_household(
            username="viewer2", email="viewer2@example.com",
            role=UserProfile.Permission.VIEWER)
        self.client.force_login(viewer_profile.user)

        response = self.client.get("/api/pots/")

        self.assertEqual(response.status_code, 200)


class ProfileTests(APITestCase):
    def test_user_can_rename_themselves(self):
        _admin, _household, profile = make_household()
        self.client.force_login(profile.user)

        response = self.client.patch("/api/me/profile/", {"full_name": "New Name"})

        self.assertEqual(response.status_code, 200)
        profile.refresh_from_db()
        self.assertEqual(profile.full_name, "New Name")

def move_into(profile, household):
    """Relocate a freshly-made profile into an existing household (the
    make_household helper always starts a new one)."""
    profile.household = household
    profile.save(update_fields=["household"])
    return profile


class MemberCreateTests(APITestCase):
    def test_admin_can_create_a_person_with_local_credentials(self):
        admin, household, profile = make_household()
        self.client.force_login(profile.user)

        response = self.client.post("/api/members/", {
            "full_name": "Ada Lovelace",
            "email": "Ada@Example.com",
            "password": PASSWORD,
            "permission_role": "MEMBER",
        })

        self.assertEqual(response.status_code, 201)
        user = User.objects.get(email="ada@example.com")
        self.assertEqual(user.username, "ada@example.com")
        new_profile = UserProfile.objects.get(user=user)
        self.assertEqual(new_profile.household, household)
        self.assertEqual(new_profile.permission_role, "MEMBER")
        # The admin stays signed in; creating someone must not switch users.
        me = self.client.get("/api/me/").json()
        self.assertEqual(me["profile"]["email"], profile.user.email)

    def test_created_person_can_sign_in_with_the_password_set(self):
        from django.contrib.auth import authenticate

        admin, _household, profile = make_household()
        self.client.force_login(profile.user)
        self.client.post("/api/members/", {
            "full_name": "New Person", "email": "fresh@example.com",
            "password": PASSWORD, "permission_role": "VIEWER",
        })

        user = authenticate(username="fresh@example.com", password=PASSWORD)
        self.assertIsNotNone(user)

    def test_non_admin_cannot_create_people(self):
        _admin, _hh, _profile = make_household()
        member, _hh2, member_profile = make_household(
            username="member1", email="member1@example.com",
            role=UserProfile.Permission.MEMBER)
        self.client.force_login(member_profile.user)

        response = self.client.post("/api/members/", {
            "full_name": "Sneaky", "email": "sneaky@example.com",
            "password": PASSWORD,
        })

        self.assertEqual(response.status_code, 403)
        self.assertFalse(User.objects.filter(email="sneaky@example.com").exists())

    def test_duplicate_email_is_refused(self):
        _admin, _hh, profile = make_household()
        self.client.force_login(profile.user)

        response = self.client.post("/api/members/", {
            "full_name": "Copycat", "email": profile.user.email,
            "password": PASSWORD,
        })

        self.assertEqual(response.status_code, 400)
        self.assertIn("email", response.json())

    def test_weak_password_is_refused(self):
        _admin, _hh, profile = make_household()
        self.client.force_login(profile.user)

        response = self.client.post("/api/members/", {
            "full_name": "Weak Pass", "email": "weak@example.com",
            "password": "123",
        })

        self.assertEqual(response.status_code, 400)
        self.assertIn("password", response.json())
        self.assertFalse(User.objects.filter(email="weak@example.com").exists())


class MemberCredentialsTests(APITestCase):
    def test_admin_can_change_a_members_email_and_password(self):
        from django.test import Client

        _admin, _hh, admin_profile = make_household()
        _other, _hh2, member_profile = make_household(
            username="oldmail", email="oldmail@example.com")
        move_into(member_profile, admin_profile.household)
        self.client.force_login(admin_profile.user)

        new_password = "An0ther!Str0ng#Pass"
        response = self.client.patch(
            f"/api/members/{member_profile.pk}/credentials/",
            {"email": "newmail@example.com", "password": new_password},
        )

        self.assertEqual(response.status_code, 200)
        member_profile.user.refresh_from_db()
        self.assertEqual(member_profile.user.email, "newmail@example.com")
        # The new credentials must actually work at the sign-in endpoint the
        # frontend uses (it tries the username, then falls back to email).
        fresh = Client()
        signin = fresh.post("/api/auth/signin/", {
            "email": "newmail@example.com", "password": new_password,
        }, content_type="application/json")
        self.assertEqual(signin.status_code, 200)

    def test_non_admin_cannot_change_credentials(self):
        _admin, _hh, _profile = make_household()
        _other, _hh2, member_profile = make_household(
            username="member2", email="member2@example.com",
            role=UserProfile.Permission.MEMBER)
        self.client.force_login(member_profile.user)

        response = self.client.patch(
            f"/api/members/{member_profile.pk}/credentials/",
            {"password": "An0ther!Str0ng#Pass"},
        )

        self.assertEqual(response.status_code, 403)

    def test_member_from_another_household_is_not_found(self):
        _admin, _hh, admin_profile = make_household()
        _other, _other_hh, other_profile = make_household(
            name="Other Household", username="outsider", email="outsider@example.com")
        self.client.force_login(admin_profile.user)

        response = self.client.patch(
            f"/api/members/{other_profile.pk}/credentials/",
            {"password": "An0ther!Str0ng#Pass"},
        )

        self.assertEqual(response.status_code, 404)

    def test_duplicate_email_is_refused(self):
        _admin, _hh, admin_profile = make_household()
        _other, _hh2, member_profile = make_household(
            username="member3", email="member3@example.com")
        move_into(member_profile, admin_profile.household)
        self.client.force_login(admin_profile.user)

        response = self.client.patch(
            f"/api/members/{member_profile.pk}/credentials/",
            {"email": admin_profile.user.email},
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("email", response.json())

    def test_empty_change_is_refused(self):
        _admin, _hh, admin_profile = make_household()
        _other, _hh2, member_profile = make_household(
            username="member4", email="member4@example.com")
        move_into(member_profile, admin_profile.household)
        self.client.force_login(admin_profile.user)

        response = self.client.patch(
            f"/api/members/{member_profile.pk}/credentials/", {})

        self.assertEqual(response.status_code, 400)


class DatabaseSyncTests(APITestCase):
    def test_backup_is_admin_only(self):
        _admin, _hh, _profile = make_household()
        member, _hh2, member_profile = make_household(
            username="viewer3", email="viewer3@example.com",
            role=UserProfile.Permission.VIEWER)
        self.client.force_login(member_profile.user)

        response = self.client.get("/api/sync/backup/")

        self.assertEqual(response.status_code, 403)

    def test_admin_can_download_a_backup_file(self):
        # The test database is in-memory, so point the backup at a real file
        # database: the endpoint copies whatever file the settings name.
        import tempfile
        from pathlib import Path

        with tempfile.TemporaryDirectory() as tmp:
            db_file = Path(tmp) / "test.sqlite3"
            conn = sqlite3.connect(db_file)
            conn.execute("CREATE TABLE probe (x INTEGER)")
            conn.execute("INSERT INTO probe VALUES (1)")
            conn.commit()
            conn.close()

            _admin, _hh, profile = make_household()
            self.client.force_login(profile.user)
            with self.settings(DATABASES={"default": {
                    "ENGINE": "django.db.backends.sqlite3", "NAME": str(db_file)}}):
                response = self.client.get("/api/sync/backup/")

            self.assertEqual(response.status_code, 200)
            content = b"".join(response.streaming_content
                               if response.streaming else [response.content])
            # Every SQLite file starts with this magic header.
            self.assertTrue(content.startswith(b"SQLite format 3"))

    def test_restore_is_admin_only(self):
        _admin, _hh, _profile = make_household()
        member, _hh2, member_profile = make_household(
            username="member5", email="member5@example.com",
            role=UserProfile.Permission.MEMBER)
        self.client.force_login(member_profile.user)

        from django.core.files.uploadedfile import SimpleUploadedFile
        response = self.client.post(
            "/api/sync/restore/",
            {"file": SimpleUploadedFile("evil.db", b"not a database")},
            format="multipart",
        )

        self.assertEqual(response.status_code, 403)

    def test_restore_rejects_a_file_that_is_not_a_database(self):
        _admin, _hh, profile = make_household()
        self.client.force_login(profile.user)

        from django.core.files.uploadedfile import SimpleUploadedFile
        response = self.client.post(
            "/api/sync/restore/",
            {"file": SimpleUploadedFile("junk.db", b"not a database"),
             "current_password": PASSWORD},
            format="multipart",
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("file", response.json())

    def test_restore_rejects_an_empty_file_and_keeps_the_database(self):
        _admin, _hh, profile = make_household()
        self.client.force_login(profile.user)

        import tempfile
        from pathlib import Path

        with tempfile.TemporaryDirectory() as tmp:
            db_file = Path(tmp) / "live.sqlite3"
            db_file.write_bytes(b"live data")
            with self.settings(DATABASES={"default": {
                    "ENGINE": "django.db.backends.sqlite3", "NAME": str(db_file)}}):
                response = self.client.post(
                    "/api/sync/restore/",
                    {"file": SimpleUploadedFile("empty.db", b""),
                     "current_password": PASSWORD},
                    format="multipart",
                )
            self.assertEqual(response.status_code, 400)
            self.assertEqual(db_file.read_bytes(), b"live data")

    def test_restore_requires_a_file(self):
        _admin, _hh, profile = make_household()
        self.client.force_login(profile.user)
        response = self.client.post("/api/sync/restore/", {})

        self.assertEqual(response.status_code, 400)


class LocalPasswordResetTests(APITestCase):
    URL = "/api/auth/local-reset/"
    NEW = "a-fresh-pass-77"

    def setUp(self):
        cache.clear()  # the sign-in throttle is shared and counts across tests
        make_household(username="owner", email="owner@example.com")
        User.objects.create_user(username="typo", email="ownr@example.com", password="x")
        self.client = APIClient(enforce_csrf_checks=True)

    def reset(self, email="owner@example.com", password=NEW, **extra):
        self.client.get(self.URL, **extra)
        token = self.client.cookies.get("csrftoken")
        return self.client.post(
            self.URL, {"email": email, "new_password": password}, format="json",
            HTTP_X_CSRFTOKEN=token.value if token else "", **extra)

    def test_lists_only_accounts_that_belong_to_the_household(self):
        self.assertEqual(self.client.get(self.URL).json(),
                         {"allowed": True, "accounts": ["owner@example.com"],
                          "needs_code": []})

    def test_sets_the_password_and_signs_in(self):
        response = self.reset(email="OWNER@example.com")

        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()["onboarded"])
        self.assertTrue(User.objects.get(username="owner").check_password(self.NEW))
        self.assertEqual(self.client.get("/api/me/").status_code, 200)

    def test_another_device_gets_no_list_and_cannot_reset(self):
        lan = {"REMOTE_ADDR": "192.168.1.20"}
        self.assertEqual(self.client.get(self.URL, **lan).json(),
                         {"allowed": False, "accounts": []})

        self.assertEqual(self.reset(**lan).status_code, 403)
        self.assertFalse(User.objects.get(username="owner").check_password(self.NEW))

    def test_a_post_without_the_csrf_token_is_refused(self):
        # What a hostile web page open on this computer would be able to send.
        response = self.client.post(
            self.URL, {"email": "owner@example.com", "new_password": self.NEW})

        self.assertEqual(response.status_code, 403)
        self.assertFalse(User.objects.get(username="owner").check_password(self.NEW))

    def test_weak_password_and_unknown_email_are_explained(self):
        self.assertIn("new_password", self.reset(password="123").json())
        self.assertIn("email", self.reset(email="ownr@example.com").json())
