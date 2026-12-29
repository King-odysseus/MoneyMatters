"""Regression tests for the CSRF cookie fix on the SPA entry route.

Browsers that had never visited the site used to get 403 "CSRF cookie not
set" on every authenticated unsafe request, because nothing planted the
csrftoken cookie before the first POST. The SPA index route now calls
get_token() so the cookie is set on every page load. This test reproduces
that exact browser sequence with CSRF enforcement switched ON (the Django
test client skips CSRF checks by default, which would let the bug through).
"""
import tempfile
from pathlib import Path

from django.contrib.auth.models import User
from django.test import SimpleTestCase, override_settings
from rest_framework.test import APIClient, APITestCase

from .views import ROOT_FILES


class SpaCsrfRegressionTests(APITestCase):
    def setUp(self):
        # enforce_csrf_checks=True is the point of this test: without it the
        # test client ignores CSRF entirely and the 403 can never happen.
        self.client = APIClient(enforce_csrf_checks=True)

    def test_spa_index_then_onboard_is_not_blocked_by_csrf(self):
        user = User.objects.create_user(
            username="csrf-new", email="csrf-new@example.com", password="x"
        )
        self.client.force_login(user)

        # A fresh browser loads the SPA index first; that must set the cookie.
        index = self.client.get("/")
        self.assertEqual(index.status_code, 200)
        self.assertIn("csrftoken", index.cookies)
        token = index.cookies["csrftoken"].value

        # Then the first authenticated unsafe call, sending the token the
        # browser would have read back from the cookie.
        response = self.client.post(
            "/api/onboard/",
            {
                "full_name": "Csrf Person",
                "household_name": "Csrf Household",
            },
            HTTP_X_CSRFTOKEN=token,
        )

        # Not 403: the request passed CSRF and reached the view (201 = onboarded).
        self.assertNotEqual(response.status_code, 403)
        self.assertEqual(response.status_code, 201)

    def test_unsafe_request_without_the_cookie_is_still_rejected(self):
        # Counter-check: CSRF is actually being enforced. A POST with no
        # token at all must still be refused with 403, so the test above is
        # not passing because checks are silently off.
        user = User.objects.create_user(
            username="csrf-no-cookie", email="csrf-no-cookie@example.com", password="x"
        )
        self.client.force_login(user)

        response = self.client.post(
            "/api/onboard/",
            {"full_name": "No Cookie", "household_name": "No Household"},
        )
        self.assertEqual(response.status_code, 403)

class RootFileTests(SimpleTestCase):
    def test_icons_and_manifest_are_served_as_files_not_as_the_page(self):
        with tempfile.TemporaryDirectory() as built:
            for name, content_type in ROOT_FILES.items():
                (Path(built) / name).write_bytes(b"file")
                with override_settings(FRONTEND_DIST=Path(built)):
                    response = self.client.get(f"/{name}")
                    self.assertEqual(response["Content-Type"], content_type)
                    self.assertEqual(b"".join(response.streaming_content), b"file")
