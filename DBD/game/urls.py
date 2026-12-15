# game/urls.py
from django.urls import path, re_path

from . import views

urlpatterns = [
    path('', views.index, name='index'),
    path('api/assets', views.asset_manifest, name='asset_manifest'),
    path('api/assets/override', views.asset_override, name='asset_override'),
    path('api/world/default', views.world_default, name='world_default'),
    path('api/maps', views.map_list, name='map_list'),
    path('api/maps/save', views.map_put, name='map_put'),
    re_path(r'^api/maps/file/(?P<file>[^/]+)$', views.map_get, name='map_get'),
    re_path(r'^api/maps/delete/(?P<file>[^/]+)$', views.map_delete, name='map_delete'),
    path('healthz', views.healthz, name='healthz'),
    re_path(r'^assets/(?P<rel>.+)$', views.asset_file, name='asset_file'),
]