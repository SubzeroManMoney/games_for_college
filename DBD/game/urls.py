# game/urls.py
from django.urls import path, re_path

from . import views

urlpatterns = [
    path('', views.index, name='index'),
    path('api/assets', views.asset_manifest, name='asset_manifest'),
    path('api/assets/override', views.asset_override, name='asset_override'),
    path('api/roster', views.roster_get, name='roster_get'),
    path('api/roster/save', views.roster_put, name='roster_put'),
    path('api/world/default', views.world_default, name='world_default'),
    path('api/maps', views.map_list, name='map_list'),
    path('api/maps/save', views.map_put, name='map_put'),
    re_path(r'^api/maps/file/(?P<file>[^/]+)$', views.map_get, name='map_get'),
    re_path(r'^api/maps/delete/(?P<file>[^/]+)$', views.map_delete, name='map_delete'),
    path('api/admin/login', views.admin_login, name='admin_login'),
    path('api/admin/logout', views.admin_logout, name='admin_logout'),
    path('api/admin/state', views.admin_state, name='admin_state'),
    path('api/admin/users', views.admin_users, name='admin_users'),
    path('api/admin/bans', views.admin_bans, name='admin_bans'),
    path('api/admin/kick', views.admin_kick, name='admin_kick'),
    path('api/admin/rooms', views.admin_rooms, name='admin_rooms'),
    path('api/admin/broadcast', views.admin_broadcast, name='admin_broadcast'),
    path('healthz', views.healthz, name='healthz'),
    re_path(r'^assets/(?P<rel>.+)$', views.asset_file, name='asset_file'),
]