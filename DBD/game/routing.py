# game/routing.py
from django.urls import re_path

from . import consumers

websocket_urlpatterns = [
    re_path(r'^ws/morok/(?:(?P<room>[A-Za-z0-9_-]{1,24})/?)?$', consumers.GameConsumer.as_asgi()),
]