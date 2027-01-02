"""
WSGI config for config project.

It exposes the WSGI callable as a module-level variable named ``application``.

For more information on this file, see
https://docs.djangoproject.com/en/5.2/howto/deployment/wsgi/
"""

import os

from django.core.wsgi import get_wsgi_application

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings')

application = get_wsgi_application()

# Only a running server comes through here (not migrate or the tests), so this
# is where the built-in AI model starts with the app, if it is the one chosen.
from ledger.ai import start_builtin  # noqa: E402  (needs Django set up first)

start_builtin()
