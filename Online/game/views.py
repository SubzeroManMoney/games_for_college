""" game/views.py — REST: вход, снапшот, действия, инпут. Логика в engine.py. """
import json
from django.http import JsonResponse
from django.shortcuts import render
from django.views.decorators.csrf import csrf_exempt
from . import engine


def _json_body(request):
    try:
        return json.loads(request.body or b"{}")
    except (ValueError, UnicodeDecodeError):
        raise engine.GameError("Некорректный JSON", 400)


def _err(e):
    return JsonResponse({"error": e.msg}, status=e.status)


def _with_me(pid, snap):
    with engine.LOCK:
        snap["my_id"] = pid
        p = engine._state["players"].get(pid) if pid else None
        snap["my_slot"] = p["slot"] if p else None
    return snap


def index(request):
    return render(request, "game/index.html")


@csrf_exempt
def join(request):
    if request.method != "POST":
        return JsonResponse({"error": "Только POST"}, status=405)
    try:
        data = _json_body(request)
        pid, snap = engine.join(data.get("nick"))
    except engine.GameError as e:
        return _err(e)
    return JsonResponse({"player_id": pid, "config": engine.static_config(), "state": _with_me(pid, snap)})


def state(request):
    pid = request.GET.get("player_id")
    with engine.LOCK:
        p = engine.touch(pid) if pid else None
        snap = engine.snapshot()
        snap["my_id"] = pid if p else None
        snap["my_slot"] = p["slot"] if p else None
        if pid and not p:
            snap["rejoin"] = True
    if request.GET.get("cfg"):
        snap["config"] = engine.static_config()
    return JsonResponse(snap)


@csrf_exempt
def action(request):
    if request.method != "POST":
        return JsonResponse({"error": "Только POST"}, status=405)
    try:
        data = _json_body(request)
        pid = data.get("player_id")
        snap = engine.apply_action(pid, data)
        _with_me(pid, snap)
    except engine.GameError as e:
        return _err(e)
    return JsonResponse({"ok": True, "state": snap})


@csrf_exempt
def input(request):
    """REST-фолбэк для ввода, когда WebSocket недоступен."""
    if request.method != "POST":
        return JsonResponse({"error": "Только POST"}, status=405)
    try:
        data = _json_body(request)
        engine.apply_input(data.get("player_id"), data)
    except engine.GameError as e:
        return _err(e)
    return JsonResponse({"ok": True})


@csrf_exempt
def leave(request):
    if request.method != "POST":
        return JsonResponse({"error": "Только POST"}, status=405)
    engine.leave(_json_body(request).get("player_id"))
    return JsonResponse({"ok": True})


def config(request):
    return JsonResponse(engine.static_config())