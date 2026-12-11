from django.urls import path
from . import views

# Дублируем варианты со слэшем и без — клиент пробует /, /api/, /game/
urlpatterns = [
    path("", views.index),
    path("api/join", views.join),     path("api/join/", views.join),
    path("api/state", views.state),   path("api/state/", views.state),
    path("api/action", views.action), path("api/action/", views.action),
    path("api/input", views.input),   path("api/input/", views.input),
    path("api/leave", views.leave),   path("api/leave/", views.leave),
    path("api/config", views.config), path("api/config/", views.config),
]