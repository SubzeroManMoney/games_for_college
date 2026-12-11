from django.urls import path
from . import views
urlpatterns = [path("", views.index), path("api/join", views.join), path("api/state", views.state)]