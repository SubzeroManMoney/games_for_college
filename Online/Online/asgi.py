"""Online.asgi — ASGI-вход: HTTP (Django) + WebSocket (Channels) + фоновый тик-луп 30 Гц."""
import os
import asyncio
import time

import django
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "Online.settings")
django.setup()

from channels.layers import get_channel_layer
from channels.routing import ProtocolTypeRouter, URLRouter
from django.core.asgi import get_asgi_application

import game.routing
from game import engine

django_asgi_app = get_asgi_application()


async def engine_loop():
    """Симуляция 30 Гц + рассылка снапшотов в группу 'game' каждые BROADCAST_EVERY тиков."""
    layer = get_channel_layer()
    next_t = time.time()
    while True:
        next_t += engine.TICK
        try:
            broadcast = engine.tick(time.time())
            if broadcast and layer is not None:
                snap = engine.snapshot()
                await layer.group_send("game", {"type": "game.state", "state": snap})
        except Exception:
            pass
        await asyncio.sleep(max(0.0, next_t - time.time()))


class EngineRunner:
    """Запускает фоновый движок при первом подключении."""
    def __init__(self, inner):
        self.inner = inner
        self.started = False

    async def __call__(self, scope, receive, send):
        if not self.started:
            self.started = True
            asyncio.create_task(engine_loop())
        await self.inner(scope, receive, send)


application = EngineRunner(ProtocolTypeRouter({
    "http": django_asgi_app,
    "websocket": URLRouter(game.routing.websocket_urlpatterns),
}))