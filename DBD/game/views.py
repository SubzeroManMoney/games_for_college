# game/views.py
import json
import os

from django.http import FileResponse, Http404, JsonResponse
from django.shortcuts import render
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import csrf_exempt

from . import admin, assets, maps
from .engine import DEFAULT_WORLD, engine


def _token(request, body=None):
    t = request.META.get('HTTP_X_MOROK_ADMIN')
    if t:
        return t
    if isinstance(body, dict) and body.get('token'):
        return body['token']
    return request.GET.get('token')


def _body(request):
    try:
        return json.loads(request.body or b'{}')
    except ValueError:
        return {}


def _ip(request):
    fwd = request.META.get('HTTP_X_FORWARDED_FOR')
    if fwd:
        return fwd.split(',')[0].strip()
    return request.META.get('REMOTE_ADDR') or '0.0.0.0'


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
    body = _body(request)
    prof, err = admin.require(_token(request, body), 'models')
    if err:
        return JsonResponse({'error': err, 'auth': True}, status=403)
    if body.get('reset_all'):
        data, e = assets.reset_overrides()
    else:
        data, e = assets.save_override(body.get('entity'), body.get('data'))
    if e:
        return JsonResponse({'error': e}, status=400)
    admin.log_event('models', f'Правки «{body.get("entity") or "все"}»', prof['login'])
    return JsonResponse({'ok': True, 'overrides': data})


def roster_get(request):
    return JsonResponse(assets.load_roster())


@csrf_exempt
def roster_put(request):
    if request.method != 'POST':
        return JsonResponse({'error': 'нужен POST'}, status=405)
    body = _body(request)
    prof, err = admin.require(_token(request, body), 'models')
    if err:
        return JsonResponse({'error': err, 'auth': True}, status=403)
    data, e = assets.save_roster(body.get('roster'))
    if e:
        return JsonResponse({'error': e}, status=400)
    admin.log_event('models', 'Ростер обновлён', prof['login'])
    return JsonResponse({'ok': True, 'roster': data})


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
    body = _body(request)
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
    prof, err = admin.require(_token(request, _body(request)), 'maps')
    if err:
        return JsonResponse({'error': err, 'auth': True}, status=403)
    ok = maps.delete_map(file)
    if ok:
        admin.log_event('maps', f'Удалена карта {file}', prof['login'])
    return JsonResponse({'ok': ok})


@csrf_exempt
def admin_login(request):
    if request.method != 'POST':
        return JsonResponse({'error': 'нужен POST'}, status=405)
    b = _body(request)
    token, prof = admin.login(b.get('login'), b.get('password'), _ip(request))
    if not token:
        return JsonResponse({'error': prof}, status=401)
    return JsonResponse({'token': token, 'me': prof})


@csrf_exempt
def admin_logout(request):
    admin.logout(_token(request, _body(request)))
    return JsonResponse({'ok': True})


def admin_state(request):
    data, err = admin.state(_token(request))
    if err:
        return JsonResponse({'error': err, 'auth': True}, status=401)
    return JsonResponse(data)


@csrf_exempt
def admin_users(request):
    if request.method != 'POST':
        return JsonResponse({'error': 'нужен POST'}, status=405)
    b = _body(request)
    token = _token(request, b)
    action = b.get('action')
    if action == 'create':
        out, err = admin.user_create(token, b.get('login'), b.get('password'), b.get('perms'))
    elif action == 'update':
        out, err = admin.user_update(token, b.get('id'), b.get('perms'), b.get('password'))
    elif action == 'delete':
        out, err = admin.user_delete(token, b.get('id'))
    else:
        return JsonResponse({'error': 'неизвестное действие'}, status=400)
    if err:
        return JsonResponse({'error': err}, status=400)
    return JsonResponse(out)


@csrf_exempt
def admin_bans(request):
    if request.method != 'POST':
        return JsonResponse({'error': 'нужен POST'}, status=405)
    b = _body(request)
    token = _token(request, b)
    if b.get('action') == 'remove':
        out, err = admin.ban_remove(token, b.get('ip'))
    else:
        out, err = admin.ban_add(token, b.get('ip'), b.get('reason'), b.get('minutes'))
    if err:
        return JsonResponse({'error': err}, status=400)
    return JsonResponse(out)


@csrf_exempt
async def admin_kick(request):
    if request.method != 'POST':
        return JsonResponse({'error': 'нужен POST'}, status=405)
    b = _body(request)
    out, err = await admin.kick(_token(request, b), b.get('id'), b.get('reason'))
    if err:
        return JsonResponse({'error': err}, status=400)
    return JsonResponse(out)


@csrf_exempt
async def admin_rooms(request):
    if request.method != 'POST':
        return JsonResponse({'error': 'нужен POST'}, status=405)
    b = _body(request)
    out, err = await admin.close_room(_token(request, b), b.get('id'), b.get('reason'))
    if err:
        return JsonResponse({'error': err}, status=400)
    return JsonResponse(out)


@csrf_exempt
async def admin_broadcast(request):
    if request.method != 'POST':
        return JsonResponse({'error': 'нужен POST'}, status=405)
    b = _body(request)
    out, err = await admin.broadcast(_token(request, b), b.get('room'), b.get('text'), b.get('seconds'))
    if err:
        return JsonResponse({'error': err}, status=400)
    return JsonResponse(out)


def healthz(request):
    return JsonResponse({'ok': True, 'rooms': {
        rid: {'phase': r.phase, 'people': len(r.actors), 'tick': r.tick, 'map': r.world.get('name')}
        for rid, r in engine.rooms.items()}})