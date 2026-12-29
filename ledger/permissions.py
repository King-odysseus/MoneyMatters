from rest_framework.permissions import BasePermission


class IsHouseholdMember(BasePermission):
    """Signed-in members of a household; VIEWERs may read but never write
    (AUTH-05). Users without a household (still onboarding) fail everything:
    there is no household to act on."""

    def has_permission(self, request, view):
        user = request.user
        if not user.is_authenticated:
            return False
        profile = getattr(user, "profile", None)
        if profile is None:
            return False
        if request.method in ("GET", "HEAD", "OPTIONS"):
            return True
        return profile.permission_role != profile.Permission.VIEWER


class IsHouseholdAdmin(BasePermission):
    def has_permission(self, request, view):
        profile = getattr(request.user, "profile", None)
        return bool(profile is not None and profile.is_admin())