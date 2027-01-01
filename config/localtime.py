"""Dates follow the clock of the computer running the app, not universal time."""
from datetime import datetime
from zoneinfo import ZoneInfo

from django.utils import timezone


def system_zone():
    # Django sets TZ from TIME_ZONE on Linux, so the computer's own zone file is
    # read directly there. Windows has no zone file; its current offset is used.
    try:
        with open("/etc/localtime", "rb") as handle:
            return ZoneInfo.from_file(handle)
    except (OSError, ValueError):
        return datetime.now().astimezone().tzinfo


class LocalTimeMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        timezone.activate(system_zone())
        try:
            return self.get_response(request)
        finally:
            timezone.deactivate()
