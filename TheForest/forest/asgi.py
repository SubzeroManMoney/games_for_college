import os
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "forest.settings")
from django.core.asgi import get_asgi_application
django_app = get_asgi_application()
from channels.routing import ProtocolTypeRouter, URLRouter
from django.contrib.staticfiles.handlers import ASGIStaticFilesHandler
from django.conf import settings
from game.routing import websocket_urlpatterns
http_app = ASGIStaticFilesHandler(django_app) if settings.DEBUG else django_app
application = ProtocolTypeRouter({"http": http_app, "websocket": URLRouter(websocket_urlpatterns)})