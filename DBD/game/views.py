# game/views.py
import json
import os

from django.http import FileResponse, Http404, JsonResponse
from django.shortcuts import render
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import csrf_exempt

from . import assets, maps
from .engine import DEFAULT_WORLD, engine


@never_cache
def index(request):
    return render(request, 'game/index.html')


def asset_manifest(request):
    data = assets.scan()
    data['folders'] = assets.folder_report()
    return JsonResponse(data)


@csrf_exempt
def asset_override(request):
    if request.method != 'POST':
        return JsonResponse({'error': 'нужен POST'}, status=405)
    try:
        body = json.loads(request.body or b'{}')
    except ValueError:
        return JsonResponse({'error': 'битый JSON'}, status=400)
    if body.get('reset_all'):
        data, err = assets.reset_overrides()
    else:
        data, err = assets.save_override(body.get('entity'), body.get('data'))
    if err:
        return JsonResponse({'error': err}, status=400)
    return JsonResponse({'ok': True, 'overrides': data})


def asset_file(request, rel):
    path = assets.resolve(rel)
    if not path:
        raise Http404('нет такого файла')
    resp = FileResponse(open(path, 'rb'), content_type=assets.guess_type(path))
    resp['Content-Length'] = os.path.getsize(path)
    resp['Cache-Control'] = 'no-cache'
    resp['Access-Control-Allow-Origin'] = '*'
    return resp


def world_default(request):
    return JsonResponse({'world': DEFAULT_WORLD, 'warnings': maps.validate(DEFAULT_WORLD)})


def map_list(request):
    return JsonResponse({'maps': maps.list_maps(), 'dir': str(maps.MAP_DIR)})


def map_get(request, file):
    W = maps.load_map(file)
    if W is None:
        raise Http404('карта не найдена')
    return JsonResponse({'world': W, 'warnings': maps.validate(W)})


@csrf_exempt
def map_put(request):
    if request.method != 'POST':
        return JsonResponse({'error': 'нужен POST'}, status=405)
    try:
        body = json.loads(request.body or b'{}')
    except ValueError:
        return JsonResponse({'error': 'битый JSON'}, status=400)
    W = maps.sanitise(body.get('world'))
    warns = maps.validate(W)
    if body.get('validate_only'):
        return JsonResponse({'ok': True, 'warnings': warns, 'world': W})
    saved = maps.save_map(body.get('name') or W.get('name'), W)
    saved['warnings'] = warns
    return JsonResponse(saved)


@csrf_exempt
def map_delete(request, file):
    if request.method not in ('POST', 'DELETE'):
        return JsonResponse({'error': 'нужен POST'}, status=405)
    return JsonResponse({'ok': maps.delete_map(file)})


def healthz(request):
    return JsonResponse({'ok': True, 'rooms': {
        rid: {'phase': r.phase, 'people': len(r.actors), 'tick': r.tick, 'map': r.world.get('name')}
        for rid, r in engine.rooms.items()}})