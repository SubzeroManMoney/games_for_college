""" game/consumers.py — WebSocket-шлюз. Клиент шлёт инпут и действия, получает снапшоты. """
from urllib.parse import parse_qs
from channels.generic.websocket import AsyncJsonWebsocketConsumer
from . import engine


class GameConsumer(AsyncJsonWebsocketConsumer):
    GROUP = "game"

    async def connect(self):
        qs = parse_qs(self.scope.get("query_string", b"").decode())
        self.pid = (qs.get("player_id") or [None])[0]
        await self.channel_layer.group_add(self.GROUP, self.channel_name)
        await self.accept()
        await self.send_json({"type": "state", "state": self._snap()})

    def _snap(self):
        with engine.LOCK:
            if self.pid:
                p = engine.touch(self.pid)
            snap = engine.snapshot()
            if self.pid:
                snap["my_id"] = self.pid
                snap["my_slot"] = engine._state["players"][self.pid]["slot"] if self.pid in engine._state["players"] else None
                if self.pid not in engine._state["players"]:
                    snap["rejoin"] = True
        return snap

    async def disconnect(self, code):
        try:
            await self.channel_layer.group_discard(self.GROUP, self.channel_name)
        except Exception:
            pass
        # игрока не удаляем — его подберёт TTL в engine.tick, чтобы пережить обрыв связи

    async def receive_json(self, data):
        pid = data.get("player_id") or self.pid
        if not pid or not isinstance(data, dict):
            return
        try:
            if data.get("type") == "input" or "yaw" in data or "f" in data:
                engine.apply_input(pid, data)
            elif "a" in data:
                with engine.LOCK:
                    snap = engine.apply_action(pid, data)
                    snap["my_id"] = pid
                    if pid in engine._state["players"]:
                        snap["my_slot"] = engine._state["players"][pid]["slot"]
                await self.send_json({"type": "state", "state": snap})
        except engine.GameError as e:
            await self.send_json({"type": "error", "error": e.msg, "status": e.status})
        except Exception:
            pass

    async def game_state(self, event):
        """Рассылка снапшота всем в группе из фонового тик-лупа."""
        if self.application is None:  # соединение уже закрыто
            return
        await self.send_json({"type": "state", "state": event["state"]})