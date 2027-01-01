import secrets
from datetime import timedelta

from django.conf import settings
from django.db import models
from django.utils import timezone


def make_invite_token():
    # Module-level callable so migrations can serialize it (a lambda cannot).
    return secrets.token_hex(16)

class Household(models.Model):
    """top level container for all financial data for a household"""

    name = models.CharField(max_length=100)
    base_currency = models.CharField(max_length=3, default="GBP")
    fiscal_year_start_month = models.PositiveSmallIntegerField(default=1)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["name"]

    def __str__(self):
        return self.name


class UserProfile(models.Model):
    """Stores a Django user's household membership and financial label."""

    class Role(models.TextChoices):
        PRIMARY = "PRIMARY", "Primary User"
        SECONDARY = "SECONDARY", "Secondary User"
        JOINT = "JOINT", "Joint"

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="profile",
    )
    household = models.ForeignKey(
        Household,
        on_delete=models.CASCADE,
        related_name="members",
    )
    descriptive_role = models.CharField(
        max_length=20,
        choices=Role.choices,
        default=Role.SECONDARY,
    )
    avatar = models.ImageField(
        upload_to="avatars/",
        blank=True,
        null=True,
    )

    # Full name lives here rather than on User.first_name+last_name: the UI
    # shows one display name everywhere (sidebar chip, member lists) and the
    # invite flow collects it as a single field (AUTH-08).
    full_name = models.CharField(max_length=120, blank=True)

    # Permission role is separate from descriptive_role: the label is display
    # only, the role decides what the member may change (AUTH-05).
    class Permission(models.TextChoices):
        ADMIN = "ADMIN", "Admin"
        MEMBER = "MEMBER", "Member"
        VIEWER = "VIEWER", "Viewer"

    permission_role = models.CharField(
        max_length=10,
        choices=Permission.choices,
        default=Permission.MEMBER,
    )

    # Set by someone who wants password recovery to need more than being at
    # the computer (see LocalPasswordResetView).
    recovery_code_hash = models.CharField(max_length=128, blank=True, default="")

    @property
    def display_name(self):
        """Name shown in the UI; falls back to the email for new accounts."""
        return self.full_name or self.user.email or self.user.get_username()

    @property
    def initials(self):
        parts = [p for p in self.display_name.split() if p]
        if not parts:
            return "?"
        if len(parts) == 1:
            return parts[0][:2].upper()
        return (parts[0][0] + parts[-1][0]).upper()

    def is_admin(self):
        return self.permission_role == self.Permission.ADMIN


class Invite(models.Model):
    """A one-use link that lets someone join a household with a set role.

    The token is the secret in the URL, so it is a wide random hex string;
    invites expire so an unshared link cannot stay valid forever.
    """

    token = models.CharField(max_length=32, unique=True, default=make_invite_token)
    household = models.ForeignKey(
        Household,
        on_delete=models.CASCADE,
        related_name="invites",
    )
    permission_role = models.CharField(
        max_length=10,
        choices=UserProfile.Permission.choices,
        default=UserProfile.Permission.MEMBER,
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="invites_sent",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField()

    class Meta:
        ordering = ["-created_at"]

    def save(self, **kwargs):
        if not self.expires_at:
            self.expires_at = timezone.now() + timedelta(days=7)
        super().save(**kwargs)

    @property
    def is_expired(self):
        return timezone.now() > self.expires_at

    def __str__(self):
        return f"Invite for {self.household.name} ({self.permission_role})"
