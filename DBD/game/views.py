# game/views.py
import os

from django.http import FileResponse, Http404, JsonResponse
from django.shortcuts import render
from django.views.decorators.cache import never_cache

from . import assets
from .engine import engine


@never_cache
def index(request):
    return render(request, 'game/index.html')


def asset_manifest(request):
    data = assets.scan()
    data['folders'] = assets.folder_report()
    return JsonResponse(data)


def asset_file(request, rel):
    path = assets.resolve(rel)
    if not path:
        raise Http404('нет такого файла')
    resp = FileResponse(open(path, 'rb'), content_type=assets.guess_type(path))
    resp['Content-Length'] = os.path.getsize(path)
    resp['Cache-Control'] = 'no-cache'
    resp['Access-Control-Allow-Origin'] = '*'
    return resp


def healthz(request):
    return JsonResponse({'ok': True, 'rooms': {
        rid: {'phase': r.phase, 'people': len(r.actors), 'tick': r.tick}
        for rid, r in engine.rooms.items()}})