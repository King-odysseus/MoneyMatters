from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from rest_framework import serializers

from .models import Household, Invite, UserProfile

User = get_user_model()


class HouseholdSerializer(serializers.ModelSerializer):
    class Meta:
        model = Household
        fields = ["id", "name", "base_currency", "fiscal_year_start_month", "created_at"]
        read_only_fields = ["id", "created_at"]


class MemberSerializer(serializers.ModelSerializer):
    """A household member as shown in the members list.

    Explicit fields only: the User relation is exposed as read-only
    display data, never as something a client can write.
    """

    user_id = serializers.IntegerField(source="user.id", read_only=True)
    email = serializers.CharField(source="user.email", read_only=True)
    display_name = serializers.CharField(read_only=True)
    initials = serializers.CharField(read_only=True)
    joined = serializers.DateTimeField(source="user.date_joined", read_only=True)

    class Meta:
        model = UserProfile
        fields = [
            "id", "user_id", "email", "display_name", "initials",
            "full_name", "descriptive_role", "permission_role", "joined",
        ]
        read_only_fields = ["id", "user_id", "email", "joined"]


class MeSerializer(serializers.Serializer):
    """Everything the SPA needs to boot: who is signed in and their household."""

    profile = MemberSerializer()
    household = HouseholdSerializer(allow_null=True)
    onboarded = serializers.BooleanField()


class SignupSerializer(serializers.Serializer):
    full_name = serializers.CharField(max_length=120)
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True)
    # Optional: with a valid token the new user joins that household instead
    # of starting their own (invite flow).
    invite_token = serializers.CharField(required=False, allow_blank=True)

    def validate_email(self, value):
        value = value.lower().strip()
        if User.objects.filter(email__iexact=value).exists():
            raise serializers.ValidationError("An account with this email already exists.")
        return value

    def validate_password(self, value):
        validate_password(value)
        return value

    def validate_invite_token(self, value):
        if not value:
            return value
        invite = Invite.objects.filter(token=value).first()
        if invite is None or invite.is_expired:
            raise serializers.ValidationError("This invite link is invalid or has expired.")
        return value


class SigninSerializer(serializers.Serializer):
    # Accepts the email; the account's username is its email, but a legacy
    # username is tried as a fallback so old accounts can still sign in.
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True, trim_whitespace=False)


class OnboardSerializer(serializers.Serializer):
    full_name = serializers.CharField(max_length=120)
    household_name = serializers.CharField(max_length=100)
    pots = serializers.ListField(
        child=serializers.CharField(max_length=80), required=False, default=list
    )


class InviteSerializer(serializers.ModelSerializer):
    household_name = serializers.CharField(source="household.name", read_only=True)

    class Meta:
        model = Invite
        fields = ["id", "token", "household_name", "permission_role",
                  "created_at", "expires_at"]
        read_only_fields = ["id", "token", "created_at", "expires_at"]


class InviteAcceptSerializer(serializers.Serializer):
    token = serializers.CharField()
    full_name = serializers.CharField(max_length=120)
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True)

    def validate_email(self, value):
        value = value.lower().strip()
        if User.objects.filter(email__iexact=value).exists():
            raise serializers.ValidationError("An account with this email already exists.")
        return value

    def validate_password(self, value):
        validate_password(value)
        return value

    def validate(self, attrs):
        invite = Invite.objects.filter(token=attrs["token"]).first()
        if invite is None or invite.is_expired:
            raise serializers.ValidationError(
                {"token": "This invite link is invalid or has expired."}
            )
        attrs["invite"] = invite
        return attrs


class PasswordResetRequestSerializer(serializers.Serializer):
    email = serializers.EmailField()


class PasswordResetConfirmSerializer(serializers.Serializer):
    uid = serializers.CharField()
    token = serializers.CharField()
    new_password = serializers.CharField(write_only=True)

    def validate_new_password(self, value):
        validate_password(value)
        return value