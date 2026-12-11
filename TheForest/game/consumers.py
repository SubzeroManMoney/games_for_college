import json, logging
from urllib.parse import parse_qs
from channels.generic.websocket import AsyncWebsocketConsumer
from .services import engine
from .services.constants import ACTION_TYPES, GameError
from .services.loop import ensure_loop
from .services.state import GAME

log = logging.getLogger("game.ws")


class GameConsumer(AsyncWebsocketConsumer):
    async def connect(self):
        await self.accept()
        qs = parse_qs(self.scope.get("query_string", b"").decode("utf-8", "ignore"))
        pid = (qs.get("player_id") or [""])[0]
        with GAME.lock:
            ok = pid in GAME.players
            if ok:
                GAME.touch(pid)
                full = GAME.private_full(pid)
        if not ok:
            await self._send({"type": "fatal", "error": "Сессия недействительна."})
            await self.close(code=4003)
            return
        self.pid = pid
        await self.channel_layer.group_add("game", self.channel_name)
        await self._send({"type": "state", **full})
        await ensure_loop()

    async def disconnect(self, code):
        if hasattr(self, "pid"):
            await self.channel_layer.group_discard("game", self.channel_name)

    async def receive(self, text_data=None, bytes_data=None):
        if not hasattr(self, "pid") or not text_data or len(text_data) > 2000:
            return
        try:
            msg = json.loads(text_data)
        except ValueError:
            return
        if not isinstance(msg, dict):
            return
        t = msg.get("type")
        with GAME.lock:
            if self.pid not in GAME.players:
                await self._send({"type": "fatal", "error": "Сессия завершена."})
                await self.close(code=4003)
                return
            GAME.touch(self.pid)
            if t == "ping":
                await self._send({"type": "pong", "ts": msg.get("ts")})
            elif t == "input":
                engine.set_input(GAME, GAME.players[self.pid], msg)
            elif t in ACTION_TYPES:
                try:
                    engine.handle_action(GAME, self.pid, msg)
                except GameError as e:
                    await self._send({"type": "error", "error": str(e)})
                except Exception:
                    log.exception("action failed")
                    await self._send({"type": "error", "error": "Внутренняя ошибка"})
            else:
                await self._send({"type": "error", "error": "Неизвестная команда"})

    async def game_state(self, event):
        if not hasattr(self, "pid"):
            return
        with GAME.lock:
            snap = GAME.personalize(event["payload"], self.pid)
        if snap is None:
            await self._send({"type": "fatal", "error": "Вы удалены (таймаут)."})
            await self.close(code=4003)
            return
        await self._send({"type": "state", **snap})

    async def game_event(self, event):
        await self._send(event["payload"])

    async def _send(self, obj):
        await self.send(text_data=json.dumps(obj, ensure_ascii=False, separators=(",", ":")))