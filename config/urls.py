"""
URL configuration for config project.

The `urlpatterns` list routes URLs to views. For more information please see:
    https://docs.djangoproject.com/en/5.2/topics/http/urls/
Examples:
Function views
    1. Add an import:  from my_app import views
    2. Add a URL to urlpatterns:  path('', views.home, name='home')
Class-based views
    1. Add an import:  from other_app.views import Home
    2. Add a URL to urlpatterns:  path('', Home.as_view(), name='home')
Including another URLconf
    1. Import the include() function: from django.urls import include, path
    2. Add a URL to urlpatterns:  path('blog/', include('blog.urls'))
"""
from django.contrib import admin
from django.urls import include, path

from . import views as config_views

# The design-only mockups under static/mockups/ have no entry route: they are
# superseded by the React app and looking like a second "dashboard" confused
# users. Django's staticfiles handler still serves them in DEBUG at
# /static/mockups/index.html for anyone who types the exact address.


urlpatterns = [
    path('admin/', admin.site.urls),
    path('api/', include('accounts.urls')),
    path('api/', include('ledger.urls')),
    # Built SPA assets (hashed .js/.css) served from frontend/dist/assets.
    path('assets/<path:name>', config_views.spa_asset, name='spa-asset'),
    *[path(name, config_views.spa_root_file, {"name": name})
      for name in config_views.ROOT_FILES],
    # Catch-all last: every route Django does not own belongs to the SPA.
    # The root path ('') does not match <path:route>, so it needs its own entry.
    path('', config_views.spa_index, name='spa-root'),
    path('<path:route>', config_views.spa_index, name='spa'),
]
