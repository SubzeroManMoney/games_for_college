# game/urls.py
from django.urls import path, re_path

from . import views

urlpatterns = [
    path('', views.index, name='index'),
    path('api/assets', views.asset_manifest, name='asset_manifest'),
    path('healthz', views.healthz, name='healthz'),
    re_path(r'^assets/(?P<rel>.+)$', views.asset_file, name='asset_file'),
]