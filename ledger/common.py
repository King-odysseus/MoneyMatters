"""Small pieces every ledger endpoint module shares."""
from decimal import Decimal

from .permissions import IsHouseholdMember


def money(value):
    """Render a hand-built money Decimal as a 2-decimal string.

    DRF's JSON renderer turns a raw Decimal into a float (1000.0), which
    loses the money formatting it applies to serializer DecimalFields.
    Hand-built payloads use this so every amount arrives as "1000.00".
    """
    if value is None:
        return None
    return f"{value.quantize(Decimal('0.01')):.2f}"


def payload_number(payload, key):
    """A money value inside a free-form payload as a non-negative Decimal, or
    None when it is not one."""
    value = payload.get(key)
    if isinstance(value, bool) or not isinstance(value, (int, float, str)):
        return None
    try:
        number = Decimal(str(value))
    except ArithmeticError:
        return None
    return number if number.is_finite() and number >= 0 else None


def display_name(user):
    """A member's name for lists and history; null-safe for removed users."""
    if user is None:
        return None
    profile = getattr(user, "profile", None)
    return profile.display_name if profile is not None else user.get_username()


class HouseholdScopedViewSetMixin:
    """Scopes every queryset and every create to the caller's household."""

    permission_classes = [IsHouseholdMember]

    def get_queryset(self):
        return self.model.objects.filter(household=self.request.household)

    def perform_create(self, serializer):
        serializer.save(household=self.request.household)
