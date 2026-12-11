import json
from django.http import JsonResponse
from django.shortcuts import render
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_GET, require_POST
from .services.constants import GameError
from .services.state import GAME

def index(request):
    return render(request, "game/index.html")

@csrf_exempt
@require_POST
def join(request):
    try:
        data = json.loads(request.body.decode("utf-8") or "{}")
    except (ValueError, UnicodeDecodeError):
        return JsonResponse({"error": "Некорректный JSON"}, status=400)
    if not isinstance(data, dict):
        return JsonResponse({"error": "Некорректный запрос"}, status=400)
    with GAME.lock:
        try:
            pid = GAME.add_player(data.get("nick"))
        except GameError as e:
            return JsonResponse({"error": str(e)}, status=409)
        snap = GAME.private_full(pid)
    return JsonResponse({"player_id": pid, "state": snap})

@require_GET
def state(request):
    pid = request.GET.get("player_id", "")
    with GAME.lock:
        if pid not in GAME.players:
            return JsonResponse({"error": "Сессия не найдена."}, status=403)
        GAME.touch(pid)
        snap = GAME.private_full(pid)
    return JsonResponse(snap)