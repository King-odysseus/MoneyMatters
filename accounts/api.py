"""Auth, onboarding, invite and member-management endpoints for the SPA.

All endpoints live under /api/. Session auth with CSRF: the SPA reads the
csrftoken cookie and sends it back as X-CSRFToken on every unsafe request.
"""
from django.contrib.auth.hashers import check_password, make_password
from django.core.management import call_command
from django.contrib.auth import (authenticate, get_user_model, login, logout,
                                 update_session_auth_hash)
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.middleware.csrf import get_token
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect
from django.conf import settings
from django.http import FileResponse
from django.db import connection
from rest_framework import status
from rest_framework.exceptions import ValidationError
from rest_framework.fields import EmailField
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

import logging
import os
import secrets
import shutil
import sqlite3
import tempfile
import time
from pathlib import Path

from .backups import list_backups, restore_receipts, safety_copy, saved_backup_path, second_copy_status
from .models import Household, Invite, UserProfile
from .serializers import (
    HouseholdSerializer,
    InviteAcceptSerializer,
    InviteSerializer,
    MeSerializer,
    MemberSerializer,
    LocalPasswordResetSerializer,
    OnboardSerializer,
    SigninSerializer,
    SignupSerializer,
)

User = get_user_model()
logger = logging.getLogger(__name__)

SIGNUP_CLOSED = ("This app already has a household. Ask its admin to add you "
                 "in Settings, under People.")


def _on_this_computer(request):
    return request.META.get("REMOTE_ADDR") in ("127.0.0.1", "::1")


def _elsewhere_refusal():
    return Response({"detail": "Do this on the computer that runs MoneyMatters."},
                    status=status.HTTP_403_FORBIDDEN)


class IsAdminRole(AllowAny):
    """Admin-only endpoints: signed in, has a profile, and is an ADMIN."""

    def has_permission(self, request, view):
        profile = getattr(request.user, "profile", None)
        return bool(request.user and request.user.is_authenticated
                    and profile is not None and profile.is_admin())


def _me_payload(request):
    profile = getattr(request.user, "profile", None)
    if profile is None:
        return MeSerializer({"profile": None, "household": None, "onboarded": False}).data
    return MeSerializer({
        "profile": profile,
        "household": profile.household,
        "onboarded": True,
    }).data


class SignupView(APIView):
    """Create an account. With an invite token the user joins that household;
    without one they get an account and must complete onboarding next."""

    permission_classes = [AllowAny]
    authentication_classes = []
    serializer_class = SignupSerializer

    def post(self, request):
        serializer = SignupSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        # Only the first household signs itself up. Without this anyone who can
        # reach the app could make an admin account and copy the whole database.
        if not data.get("invite_token") and Household.objects.exists():
            return Response({"detail": SIGNUP_CLOSED}, status=status.HTTP_403_FORBIDDEN)

        with transaction.atomic():
            user = User.objects.create_user(
                username=data["email"], email=data["email"],
                password=data["password"],
            )
            invite_token = data.get("invite_token")
            # No profile without a household: onboarding (OnboardView) creates
            # the profile once the household exists. Only an invite has a
            # household to join into.
            if invite_token:
                invite = Invite.objects.select_for_update().get(token=invite_token)
                UserProfile.objects.create(
                    user=user, household=invite.household,
                    full_name=data["full_name"],
                    permission_role=invite.permission_role,
                )
                # One use: consuming the invite inside the transaction means
                # two people cannot both accept the same link.
                invite.delete()

        login(request, user)
        return Response(_me_payload(request), status=status.HTTP_201_CREATED)


class SigninView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []
    serializer_class = SigninSerializer
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "signin"

    def post(self, request):
        serializer = SigninSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        email = serializer.validated_data["email"]

        # authenticate() checks username+password; accounts created by this
        # app use the email as the username, so try that first and fall back
        # to an email lookup for accounts created another way.
        user = authenticate(request, username=email,
                            password=serializer.validated_data["password"])
        if user is None:
            candidate = User.objects.filter(email__iexact=email).first()
            if candidate is not None:
                user = authenticate(request, username=candidate.username,
                                    password=serializer.validated_data["password"])
        if user is None:
            return Response({"detail": "Email or password is incorrect."},
                            status=status.HTTP_401_UNAUTHORIZED)

        login(request, user)
        return Response(_me_payload(request))


class SignoutView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        logout(request)
        return Response(status=status.HTTP_204_NO_CONTENT)


class MeView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response(_me_payload(request))


class ProfileView(APIView):
    """The signed-in user's own profile. Only their own name is editable;
    role and household changes go through the member endpoints."""

    permission_classes = [IsAuthenticated]

    def patch(self, request):
        profile = request.user.profile
        full_name = request.data.get("full_name")
        if request.data.get("email") is not None:
            return self._change_email(request, profile)
        if full_name is None:
            return Response({"full_name": ["This field is required."]},
                            status=status.HTTP_400_BAD_REQUEST)
        profile.full_name = str(full_name).strip()[:120]
        profile.save(update_fields=["full_name"])
        return Response(MemberSerializer(profile).data)


    @staticmethod
    def _change_email(request, profile):
        """Your own sign-in email; the password proves it is really you."""
        current = request.data.get("current_password")
        if not isinstance(current, str) or not request.user.check_password(current):
            return Response({"current_password": ["Your current password is not right."]},
                            status=status.HTTP_400_BAD_REQUEST)
        field = EmailField()
        try:
            email = field.run_validation(request.data.get("email")).lower().strip()
        except ValidationError as exc:
            return Response({"email": exc.detail}, status=status.HTTP_400_BAD_REQUEST)
        if User.objects.filter(email__iexact=email).exclude(pk=request.user.pk).exists():
            return Response({"email": ["An account with this email already exists."]},
                            status=status.HTTP_400_BAD_REQUEST)
        request.user.email = email
        request.user.save(update_fields=["email"])
        return Response(MemberSerializer(profile).data)


class AuthStatusView(APIView):
    """Public: whether this copy of the app still accepts a first sign-up."""

    permission_classes = [AllowAny]
    authentication_classes = []

    def get(self, request):
        return Response({"signup_open": not Household.objects.exists()})


class InviteDetailView(APIView):
    """Admin only. Cancel a link before anyone uses it."""

    permission_classes = [IsAdminRole]

    def delete(self, request, pk):
        deleted, _ = Invite.objects.filter(pk=pk, household=request.household).delete()
        if not deleted:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        return Response(status=status.HTTP_204_NO_CONTENT)


class OnboardView(APIView):
    """Step 2 of onboarding: create the household, make the user its admin,
    and seed the savings pots chosen on step 1."""

    permission_classes = [IsAuthenticated]
    serializer_class = OnboardSerializer

    def post(self, request):
        if getattr(request.user, "profile", None) is not None:
            return Response({"detail": "This account already belongs to a household."},
                            status=status.HTTP_400_BAD_REQUEST)
        if Household.objects.exists():
            return Response({"detail": SIGNUP_CLOSED}, status=status.HTTP_403_FORBIDDEN)
        serializer = OnboardSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        from ledger.models import Pot  # local import: ledger depends on accounts

        with transaction.atomic():
            household = Household.objects.create(
                name=serializer.validated_data["household_name"],
            )
            UserProfile.objects.create(
                user=request.user,
                household=household,
                full_name=serializer.validated_data["full_name"],
                descriptive_role=UserProfile.Role.PRIMARY,
                permission_role=UserProfile.Permission.ADMIN,
            )
            for i, name in enumerate(serializer.validated_data["pots"]):
                name = name.strip()
                if name:
                    Pot.objects.create(
                        household=household, name=name, position=i,
                        color=Pot.PALETTE[i % len(Pot.PALETTE)],
                    )

        return Response(_me_payload(request), status=status.HTTP_201_CREATED)


class InviteListCreateView(APIView):
    """Admin only. Creating an invite returns its token so the link can be
    shared straight away (no email sending in this build)."""

    permission_classes = [IsAdminRole]
    serializer_class = InviteSerializer

    def get(self, request):
        invites = Invite.objects.filter(household=request.household)
        return Response(InviteSerializer(invites, many=True).data)

    def post(self, request):
        role = request.data.get("permission_role", UserProfile.Permission.MEMBER)
        # TextChoices exposes .values as a list, not a method.
        if role not in UserProfile.Permission.values:
            return Response({"permission_role": ["Choose a valid role."]},
                            status=status.HTTP_400_BAD_REQUEST)
        invite = Invite.objects.create(
            household=request.household,
            created_by=request.user,
            permission_role=role,
        )
        return Response(InviteSerializer(invite).data, status=status.HTTP_201_CREATED)


class InviteLookupView(APIView):
    """Public: what does this invite link lead to? Shown on the accept page."""

    permission_classes = [AllowAny]
    authentication_classes = []

    def get(self, request):
        invite = Invite.objects.filter(token=request.query_params.get("token", "")).first()
        if invite is None or invite.is_expired:
            return Response({"valid": False, "detail": "This invite link is invalid or has expired."})
        return Response({"valid": True, "household_name": invite.household.name,
                         "permission_role": invite.permission_role})


class InviteAcceptView(APIView):
    """Public: create the invited account inside the invited household."""

    permission_classes = [AllowAny]
    authentication_classes = []
    serializer_class = InviteAcceptSerializer

    def post(self, request):
        serializer = InviteAcceptSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        invite = serializer.validated_data["invite"]

        with transaction.atomic():
            invite = Invite.objects.select_for_update().get(pk=invite.pk)
            email = serializer.validated_data["email"]
            user = User.objects.create_user(
                username=email, email=email,
                password=serializer.validated_data["password"],
            )
            UserProfile.objects.create(
                user=user,
                household=invite.household,
                full_name=serializer.validated_data["full_name"],
                permission_role=invite.permission_role,
            )
            invite.delete()

        login(request, user)
        return Response(_me_payload(request), status=status.HTTP_201_CREATED)


class HouseholdView(APIView):
    """Household details plus its members. GET for every member; PATCH is
    admin only because the name and fiscal year are shared settings."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        household = request.household
        if household is None:
            return Response({"detail": "No household yet."}, status=status.HTTP_404_NOT_FOUND)
        members = household.members.select_related("user")
        return Response({
            "household": HouseholdSerializer(household).data,
            "members": MemberSerializer(members, many=True).data,
        })

    def patch(self, request):
        if not IsAdminRole().has_permission(request, self):
            return Response({"detail": "Only an admin can change household settings."},
                            status=status.HTTP_403_FORBIDDEN)
        household = request.household
        name = request.data.get("name")
        fiscal = request.data.get("fiscal_year_start_month")
        currency = request.data.get("base_currency")
        if name is not None and str(name).strip():
            household.name = str(name).strip()
        if currency is not None:
            # Import here so accounts does not depend on ledger at module load.
            from ledger.fx import CURRENCY_CODES
            if currency not in CURRENCY_CODES:
                return Response({"base_currency": ["Choose a supported currency."]},
                                status=status.HTTP_400_BAD_REQUEST)
        if fiscal is not None:
            try:
                fiscal = int(fiscal)
            except (TypeError, ValueError):
                return Response({"fiscal_year_start_month": ["Choose a month 1-12."]},
                                status=status.HTTP_400_BAD_REQUEST)
            if not 1 <= fiscal <= 12:
                return Response({"fiscal_year_start_month": ["Choose a month 1-12."]},
                                status=status.HTTP_400_BAD_REQUEST)
            household.fiscal_year_start_month = fiscal
        with transaction.atomic():
            # Restating the rates comes last so a bad field changes nothing.
            if currency is not None and currency != household.base_currency:
                from ledger.currency_change import rebase_rates
                rebase_rates(household, currency)
                household.base_currency = currency
            household.save()
        return Response(HouseholdSerializer(household).data)


class MemberRoleView(APIView):
    """Change one member's permission role. Admin only, and an admin cannot
    demote themselves so the household never loses its only admin."""

    permission_classes = [IsAuthenticated]

    def patch(self, request, pk):
        if not IsAdminRole().has_permission(request, self):
            return Response({"detail": "Only an admin can change member roles."},
                            status=status.HTTP_403_FORBIDDEN)
        member = UserProfile.objects.filter(
            pk=pk, household=request.household).select_related("user").first()
        if member is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        role = request.data.get("permission_role")
        # TextChoices exposes .values as a list, not a method.
        if role not in UserProfile.Permission.values:
            return Response({"permission_role": ["Choose a valid role."]},
                            status=status.HTTP_400_BAD_REQUEST)
        if member.pk == request.user.profile.pk and role != UserProfile.Permission.ADMIN:
            return Response({"detail": "You cannot remove your own admin role."},
                            status=status.HTTP_400_BAD_REQUEST)
        member.permission_role = role
        member.save(update_fields=["permission_role"])
        return Response(MemberSerializer(member).data)

    def delete(self, request, pk):
        """Remove someone from the household. Their login is switched off but
        what they recorded stays."""
        if not IsAdminRole().has_permission(request, self):
            return Response({"detail": "Only an admin can remove members."},
                            status=status.HTTP_403_FORBIDDEN)
        member = UserProfile.objects.filter(
            pk=pk, household=request.household).select_related("user").first()
        if member is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        if member.user_id == request.user.pk:
            return Response({"detail": "You cannot remove yourself."},
                            status=status.HTTP_400_BAD_REQUEST)
        with transaction.atomic():
            user = member.user
            member.delete()
            Invite.objects.filter(created_by=user).delete()
            user.is_active = False
            # Free the address so the person can be added again later.
            user.username = f"removed-{user.pk}"
            user.email = ""
            user.set_unusable_password()
            user.save()
        return Response(status=status.HTTP_204_NO_CONTENT)


class MyPasswordView(APIView):
    """Change your own password without being signed out."""

    permission_classes = [IsAuthenticated]

    def post(self, request):
        current = request.data.get("current_password")
        new = request.data.get("new_password")
        if not isinstance(current, str) or not request.user.check_password(current):
            return Response({"current_password": ["Your current password is not right."]},
                            status=status.HTTP_400_BAD_REQUEST)
        if not isinstance(new, str) or not new:
            return Response({"new_password": ["This field is required."]},
                            status=status.HTTP_400_BAD_REQUEST)
        try:
            validate_password(new, request.user)
        except Exception as exc:  # ValidationError from Django's password rules
            return Response({"new_password": [str(m) for m in exc.messages]},
                            status=status.HTTP_400_BAD_REQUEST)
        request.user.set_password(new)
        request.user.save()
        update_session_auth_hash(request, request.user)
        return Response({"detail": "Password changed."})


class MemberCreateView(APIView):
    """Admin only. Creates another person's account inside this household.

    This app runs offline, so there is no invite email: the admin sets the
    sign-in email and an initial password here and shares them in person.
    The new user is NOT signed in - the admin stays signed in.
    """

    permission_classes = [IsAdminRole]

    def post(self, request):
        email = str(request.data.get("email", "")).lower().strip()
        full_name = str(request.data.get("full_name", "")).strip()[:120]
        password = request.data.get("password", "")
        role = request.data.get("permission_role", UserProfile.Permission.MEMBER)

        # Validate everything up front so a bad request never creates half
        # of an account.
        errors = {}
        if not email:
            errors["email"] = ["This field is required."]
        elif User.objects.filter(email__iexact=email).exists():
            errors["email"] = ["An account with this email already exists."]
        if not full_name:
            errors["full_name"] = ["This field is required."]
        if role not in UserProfile.Permission.values:
            errors["permission_role"] = ["Choose a valid role."]
        try:
            validate_password(password)
        except Exception as exc:  # ValidationError from Django's password rules
            errors["password"] = [str(m) for m in exc.messages]
        if errors:
            return Response(errors, status=status.HTTP_400_BAD_REQUEST)

        with transaction.atomic():
            user = User.objects.create_user(username=email, email=email,
                                            password=password)
            member = UserProfile.objects.create(
                user=user, household=request.household,
                full_name=full_name, permission_role=role,
            )
        return Response(MemberSerializer(member).data,
                        status=status.HTTP_201_CREATED)


class MemberCredentialsView(APIView):
    """Admin only. Changes another member's sign-in email and/or password.

    Local credential editing for an offline app: no reset email is sent.
    The username is left alone; sign-in already falls back to an email
    lookup (see SigninView), so changing the email keeps sign-in working.
    """

    permission_classes = [IsAdminRole]

    def patch(self, request, pk):
        member = UserProfile.objects.filter(
            pk=pk, household=request.household).select_related("user").first()
        if member is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)

        email = request.data.get("email")
        password = request.data.get("password")
        if email is None and password is None:
            return Response({"detail": "Provide an email or a new password."},
                            status=status.HTTP_400_BAD_REQUEST)

        errors = {}
        new_email = member.user.email
        if email is not None:
            new_email = str(email).lower().strip()
            if not new_email:
                errors["email"] = ["This field is required."]
            elif (User.objects.filter(email__iexact=new_email)
                    .exclude(pk=member.user.pk).exists()):
                errors["email"] = ["An account with this email already exists."]
        if password is not None:
            try:
                validate_password(password)
            except Exception as exc:  # ValidationError from Django's password rules
                errors["password"] = [str(m) for m in exc.messages]
        if errors:
            return Response(errors, status=status.HTTP_400_BAD_REQUEST)

        user = member.user
        if new_email != user.email:
            user.email = new_email
        if password is not None:
            user.set_password(password)
        user.save()
        return Response(MemberSerializer(member).data)


def _sqlite_backup_path():
    """Path to the single-file SQLite database, refusing anything else.

    Backup/restore only make sense for the SQLite file; failing fast on
    another engine keeps the endpoint honest instead of pretending to work.
    """
    conf = settings.DATABASES["default"]
    if conf["ENGINE"] != "django.db.backends.sqlite3":
        raise ValueError("Backup and restore only support the SQLite database.")
    return Path(conf["NAME"])


class DatabaseBackupView(APIView):
    """Admin only. Downloads a copy of the whole SQLite database file so it
    can be moved to another computer (the offline sync story)."""

    permission_classes = [IsAdminRole]

    def get(self, request):
        if not _on_this_computer(request):
            return _elsewhere_refusal()
        try:
            db_path = _sqlite_backup_path()
        except (ValueError, KeyError) as exc:
            return Response({"detail": str(exc)},
                            status=status.HTTP_501_NOT_IMPLEMENTED)
        if not db_path.exists():
            return Response({"detail": "The database file was not found."},
                            status=status.HTTP_404_NOT_FOUND)

        # sqlite3's online backup API copies a consistent snapshot even while
        # the app is running; a plain file copy could catch a half-written
        # page and produce a corrupt backup.
        fd, tmp_name = tempfile.mkstemp(prefix="money-matters-backup-", suffix=".sqlite3")
        os.close(fd)
        source = sqlite3.connect(db_path)
        try:
            target = sqlite3.connect(tmp_name)
            try:
                source.backup(target)
            finally:
                target.close()
        finally:
            source.close()

        return FileResponse(
            open(tmp_name, "rb"),
            as_attachment=True,
            filename="money-matters-backup.sqlite3",
            content_type="application/x-sqlite3",
        )


class AutomaticBackupsView(APIView):
    """Admin only. The daily copies kept on this computer."""

    permission_classes = [IsAdminRole]

    def get(self, request):
        return Response(list_backups())


class SecondBackupFolderView(APIView):
    """Admin only. Where the second copy goes and whether it can be reached.
    The folder can only be changed from the computer that runs the app, so
    nobody on the network can redirect a copy of the books."""

    permission_classes = [IsAdminRole]

    def get(self, request):
        return Response(second_copy_status())

    def post(self, request):
        if not _on_this_computer(request):
            return _elsewhere_refusal()
        setting = settings.BACKUP_FOLDER_FILE
        if setting is None:
            return Response({"detail": "Backups are switched off."},
                            status=status.HTTP_400_BAD_REQUEST)
        folder = str(request.data.get("folder") or "").strip().strip('"')
        if not folder:
            Path(setting).unlink(missing_ok=True)
        else:
            chosen = Path(folder)
            if not chosen.is_absolute() or not chosen.is_dir():
                return Response({"detail": "That folder does not exist. Nothing changed."},
                                status=status.HTTP_400_BAD_REQUEST)
            Path(setting).write_text(str(chosen), encoding="utf-8")
        return Response(second_copy_status())


class HouseholdResetView(APIView):
    """Admin only. Clears every figure the household has recorded so it can
    start again. The household, its settings, its people and their sign-ins
    stay. A copy of the whole database is made first; without it nothing is
    deleted."""

    permission_classes = [IsAdminRole]

    def post(self, request):
        household = request.household
        current = request.data.get("current_password")
        if not isinstance(current, str) or not request.user.check_password(current):
            return Response({"current_password": ["Your current password is not right."]},
                            status=status.HTTP_400_BAD_REQUEST)
        typed = request.data.get("confirm_name")
        if not isinstance(typed, str) or typed.strip().lower() != household.name.strip().lower():
            return Response({"confirm_name": ["Type the household name exactly to confirm."]},
                            status=status.HTTP_400_BAD_REQUEST)
        try:
            backup = safety_copy("before-reset")
        except (OSError, sqlite3.Error):
            logger.exception("The copy before a household reset failed.")
            return Response({"detail": "A safety copy could not be made, so nothing was "
                                       "deleted. Check there is free disk space."},
                            status=status.HTTP_503_SERVICE_UNAVAILABLE)
        with transaction.atomic():
            # Entries first: they point at pots, incomes and accounts.
            for related in ("transactions", "mortgage_payments", "mortgage_rate_changes",
                            "transfers", "recurring_expenses", "recurring_incomes",
                            "budgets", "pots", "feature_records", "exchange_rates",
                            "net_worth_history"):
                getattr(household, related).all().delete()
            from ledger.models import CategoryList, ChangeLog, Mortgage
            Mortgage.objects.filter(household=household).delete()
            CategoryList.objects.filter(household=household).delete()
            # The deletions above were logged one by one; a fresh start begins
            # with an empty history.
            ChangeLog.objects.filter(household=household).delete()
        return Response({"backup": backup})


class PhoneAccessView(APIView):
    """Admin only. Whether phones on the home network may connect. It can only
    be changed on the computer that runs the app, and applies at the next start."""

    permission_classes = [IsAdminRole]

    def get(self, request):
        url = os.environ.get("MONEYMATTERS_PHONE_URL") or None
        return Response({"enabled": Path(settings.PHONE_ACCESS_FILE).is_file(),
                         "url": url, "can_change": _on_this_computer(request)})

    def post(self, request):
        if not _on_this_computer(request):
            return _elsewhere_refusal()
        enabled = request.data.get("enabled")
        if not isinstance(enabled, bool):
            return Response({"enabled": ["Send true or false."]},
                            status=status.HTTP_400_BAD_REQUEST)
        if enabled:
            Path(settings.PHONE_ACCESS_FILE).write_text("on", encoding="utf-8")
        else:
            Path(settings.PHONE_ACCESS_FILE).unlink(missing_ok=True)
        return self.get(request)


def _wrong_password(request):
    """A 400 answer when the posted current_password is not the signed-in
    user's, else None. Used before anything that replaces every figure."""
    current = request.data.get("current_password")
    if isinstance(current, str) and request.user.check_password(current):
        return None
    return Response({"current_password": ["Your current password is not right."]},
                    status=status.HTTP_400_BAD_REQUEST)


def _is_app_database(path):
    """True when the file is a sound SQLite database made by this app."""
    try:
        # Read-only, so checking a saved copy can never change it.
        check = sqlite3.connect(Path(path).resolve().as_uri() + "?mode=ro", uri=True)
        try:
            integrity = check.execute("PRAGMA integrity_check").fetchone()
            # A real backup of this app always carries Django's migration
            # table; a valid but unrelated database must not replace ours.
            has_migrations = check.execute(
                "SELECT 1 FROM sqlite_master WHERE type='table' AND name='django_migrations'"
            ).fetchone()
        finally:
            check.close()
    except sqlite3.DatabaseError:
        return False
    return integrity is not None and integrity[0] == "ok" and has_migrations is not None


def _replace_database(db_path, source):
    """Copy a checked backup over the live file, keeping the old one first.

    The safety copy goes next to the live file so a bad restore can be undone
    by hand. Connections holding the old file keep their own handle, so the
    cached one is dropped and the next request reads the restored data.
    """
    if db_path.exists():
        stamp = time.strftime("%Y%m%d-%H%M%S")
        shutil.copy2(db_path, db_path.with_name(f"{db_path.stem}-before-restore-{stamp}.sqlite3"))
    shutil.copy2(source, db_path)
    connection.close()
    # A copy made before an update lacks the newer columns until brought up to date.
    call_command("migrate", interactive=False, verbosity=0)
    restore_receipts()


RESTORED = {"detail": "Database restored. Sign in again if anything looks odd."}


class DatabaseRestoreView(APIView):
    """Admin only. Replaces the local database with an uploaded backup file,
    after the admin's password, and only once the upload proves to be a real
    database from this app."""

    permission_classes = [IsAdminRole]

    def post(self, request):
        if not _on_this_computer(request):
            return _elsewhere_refusal()
        upload = request.FILES.get("file")
        if upload is None:
            return Response({"file": ["Choose a backup file to restore."]},
                            status=status.HTTP_400_BAD_REQUEST)
        refused = _wrong_password(request)
        if refused:
            return refused
        try:
            db_path = _sqlite_backup_path()
        except (ValueError, KeyError) as exc:
            return Response({"detail": str(exc)},
                            status=status.HTTP_501_NOT_IMPLEMENTED)

        invalid = Response({"file": ["That file is not a valid database backup."]},
                           status=status.HTTP_400_BAD_REQUEST)
        # sqlite happily opens an empty file as a fresh database, so an empty
        # upload would pass the checks and wipe everything.
        if upload.size == 0:
            return invalid
        # Checked in a temp copy first so the live file is never touched by a
        # bad upload.
        fd, tmp_name = tempfile.mkstemp(prefix="money-matters-restore-", suffix=".sqlite3")
        os.close(fd)
        try:
            with open(tmp_name, "wb") as dest:
                for chunk in upload.chunks():
                    dest.write(chunk)
            if not _is_app_database(tmp_name):
                return invalid
            _replace_database(db_path, tmp_name)
        finally:
            os.unlink(tmp_name)
        return Response(RESTORED)


class SavedBackupRestoreView(APIView):
    """Admin only. Puts back one of the copies in the backups folder, such as
    the one made just before a household reset. Needs the admin's password."""

    permission_classes = [IsAdminRole]

    def post(self, request):
        if not _on_this_computer(request):
            return _elsewhere_refusal()
        source = saved_backup_path(request.data.get("name"))
        if source is None:
            return Response({"name": ["That backup was not found."]},
                            status=status.HTTP_400_BAD_REQUEST)
        refused = _wrong_password(request)
        if refused:
            return refused
        try:
            db_path = _sqlite_backup_path()
        except (ValueError, KeyError) as exc:
            return Response({"detail": str(exc)},
                            status=status.HTTP_501_NOT_IMPLEMENTED)
        if not _is_app_database(source):
            return Response({"name": ["That backup is damaged and cannot be used."]},
                            status=status.HTTP_400_BAD_REQUEST)
        _replace_database(db_path, source)
        return Response(RESTORED)


@method_decorator(csrf_protect, name="dispatch")
class LocalPasswordResetView(APIView):
    """Recovers an account without email, on the computer running the app only.

    Sitting at that computer is the proof of ownership: the same person could
    already use the Start menu reset tool or copy the database file. Phones and
    other devices are refused. CSRF is enforced although nobody is signed in,
    otherwise any web page open in this computer's browser could post here.
    """

    permission_classes = [AllowAny]
    authentication_classes = []
    serializer_class = LocalPasswordResetSerializer
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "signin"

    def get(self, request):
        if not _on_this_computer(request):
            return Response({"allowed": False, "accounts": []})
        get_token(request)  # plants the cookie the POST must send back
        users = list(_recoverable_users().select_related("profile"))
        return Response({"allowed": True,
                         "accounts": [user.email for user in users],
                         "needs_code": [user.email for user in users if _code_hash(user)]})

    def post(self, request):
        if not _on_this_computer(request):
            return _elsewhere_refusal()
        serializer = LocalPasswordResetSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        email = serializer.validated_data["email"]
        user = _recoverable_users().filter(email__iexact=email).first()
        if user is None:
            return Response({"email": ["No account here uses that email."]},
                            status=status.HTTP_400_BAD_REQUEST)
        # Someone who made a recovery code has asked that sitting at the computer
        # should not be enough to get into their account.
        stored = _code_hash(user)
        if stored and not check_password(
                _plain_code(serializer.validated_data["recovery_code"]), stored):
            return Response({"recovery_code": ["That recovery code is not right."]},
                            status=status.HTTP_400_BAD_REQUEST)
        password = serializer.validated_data["new_password"]
        try:
            validate_password(password, user=user)
        except DjangoValidationError as exc:
            return Response({"new_password": exc.messages},
                            status=status.HTTP_400_BAD_REQUEST)
        user.set_password(password)
        user.save(update_fields=["password"])
        login(request, user)
        return Response(_me_payload(request))


def _code_hash(user):
    profile = getattr(user, "profile", None)
    return profile.recovery_code_hash if profile else ""


def _plain_code(text):
    """Codes are shown in groups; spacing, dashes and case do not matter."""
    return "".join(c for c in str(text).upper() if c.isalnum())


class RecoveryCodeView(APIView):
    """Your own recovery code: make a new one (shown once) or remove it. Both
    need your password."""

    permission_classes = [IsAuthenticated]
    # No 0/O or 1/I, which are easily confused when copied by hand.
    ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"

    def get(self, request):
        return Response({"set": bool(_code_hash(request.user))})

    def post(self, request):
        profile = getattr(request.user, "profile", None)
        refused = _wrong_password(request)
        if refused:
            return refused
        if profile is None:
            return Response({"detail": "Finish setting up first."},
                            status=status.HTTP_400_BAD_REQUEST)
        if request.data.get("remove") is True:
            profile.recovery_code_hash = ""
            profile.save(update_fields=["recovery_code_hash"])
            return Response({"set": False})
        code = "".join(secrets.choice(self.ALPHABET) for _ in range(16))
        profile.recovery_code_hash = make_password(code)
        profile.save(update_fields=["recovery_code_hash"])
        return Response({"set": True, "code": "-".join(code[i:i + 4] for i in range(0, 16, 4))})


def _recoverable_users():
    """Accounts worth recovering. Once a household exists, a sign-up that never
    joined it (a mistyped email, say) leads nowhere, so it is left out."""
    users = User.objects.filter(is_active=True).exclude(email="").order_by("email")
    if Household.objects.exists():
        users = users.filter(profile__isnull=False)
    return users
