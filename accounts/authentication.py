from rest_framework.authentication import SessionAuthentication


class CookieSessionAuthentication(SessionAuthentication):
    """Session auth that answers 401 (not 403) when signed out.

    Django's stock SessionAuthentication returns 403 for anonymous requests
    because it advertises no authentication scheme. The SPA needs to tell
    "signed out" (401, redirect to sign-in) apart from "signed in but not
    allowed" (403), so we advertise a scheme name to force DRF's 401 path.
    """

    def authenticate_header(self, request):
        return "session"