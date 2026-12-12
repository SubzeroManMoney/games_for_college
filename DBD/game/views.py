# game/views.py
from django.http import JsonResponse
from django.shortcuts import render
from django.views.decorators.cache import never_cache

from .engine import engine


@never_cache
def index(request):
    return render(request, 'game/index.html')


def healthz(request):
    return JsonResponse({
        'ok': True,
        'rooms': {rid: {'status': r.status, 'players': len(r.players), 'tick': r.tick}
                  for rid, r in engine.rooms.items()},
    })