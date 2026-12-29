"""Serves the built React SPA (frontend/dist) for every non-API route.

The SPA owns all client-side routes, so anything Django does not route
itself (/api/, /admin/, /mockups/, /static/) falls through to the single
index.html and React Router takes over from there.
"""
from django.conf import settings
from django.http import FileResponse, Http404
from django.middleware.csrf import get_token


def _send(path):
    if not path.exists():
        raise Http404()
    return FileResponse(path.open("rb"))


def spa_index(request, route=None):
    """index.html for any client-side route. `route` arrives from the
    catch-all URL pattern and is intentionally unused: React Router reads
    the path from the browser."""
    index = settings.FRONTEND_DIST / "index.html"
    if not index.exists():
        raise Http404(
            "The frontend has not been built yet. Run 'npm run build' in frontend/."
        )
    # Marks the request as CSRF-using so CsrfViewMiddleware writes the
    # csrftoken cookie on this index response. Every SPA page load passes
    # through here, so browsers always have the cookie before any unsafe
    # API fetch instead of getting 403 "CSRF cookie not set".
    get_token(request)
    return _send(index)


# The built files that sit beside index.html. Without a route of their own the
# catch-all answers them with the page itself, so no icon ever loads.
ROOT_FILES = {
    "favicon.svg": "image/svg+xml",
    "manifest.webmanifest": "application/manifest+json",
    "apple-touch-icon.png": "image/png",
    "icon-192.png": "image/png",
    "icon-512.png": "image/png",
}


def spa_root_file(request, name):
    """One of ROOT_FILES. The name comes from the URL patterns, never the visitor."""
    response = _send(settings.FRONTEND_DIST / name)
    response["Content-Type"] = ROOT_FILES[name]
    return response


def spa_asset(request, name):
    """One built asset (hashed .js/.css under frontend/dist/assets).

    The resolve() + is_relative_to() check keeps a crafted ../ in the name
    from reaching outside the assets folder.
    """
    assets_root = (settings.FRONTEND_DIST / "assets").resolve()
    target = (assets_root / name).resolve()
    if not target.is_relative_to(assets_root) or not target.is_file():
        raise Http404()
    return _send(target)