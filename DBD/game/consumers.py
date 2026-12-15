# game/consumers.py
import json
import time
import uuid

from channels.generic.websocket import AsyncWebsocketConsumer

from .engine import engine


class GameConsumer(AsyncWebsocketConsumer):
    async def connect(self):
        self.room = self.scope['url_route']['kwargs'].get('room') or 'boloto'
        self.group = f'morok_{self.room}'
        self.pid = None
        await self.channel_layer.group_add(self.group, self.channel_name)
        await self.accept()
        await engine.attach(self.room, self.channel_layer, self.group)

    async def disconnect(self, code):
        if self.pid:
            await engine.detach(self.room, self.pid)
        await self.channel_layer.group_discard(self.group, self.channel_name)

    async def receive(self, text_data=None, bytes_data=None):
        try:
            msg = json.loads(text_data or '{}')
        except (ValueError, TypeError):
            return
        kind = msg.get('type')

        if kind == 'join':
            nick = (msg.get('nick') or 'Странник').strip()[:18] or 'Странник'
            pid = str(uuid.uuid4())
            snap, err = await engine.join(self.room, pid, nick, self.channel_name)
            if err:
                await self.send(json.dumps({'type': 'join_error', 'error': err}))
                return
            self.pid = pid
            await self.send(json.dumps({'type': 'joined', 'player_id': pid, 'snapshot': snap}))
            return

        if kind == 'rejoin':
            pid = msg.get('player_id')
            snap = await engine.rejoin(self.room, pid, self.channel_name)
            if snap is None:
                await self.send(json.dumps({'type': 'rejoin_failed'}))
                return
            self.pid = pid
            await self.send(json.dumps({'type': 'joined', 'player_id': pid, 'snapshot': snap}))
            return

        if not self.pid:
            return

        if kind == 'input':
            await engine.apply_input(self.room, self.pid, msg.get('input') or {})
        elif kind == 'skill':
            await engine.skill_verdict(self.room, self.pid, msg.get('result'))
        elif kind == 'start':
            await engine.start(self.room, self.pid)
        elif kind == 'rematch':
            await engine.rematch(self.room, self.pid)
        elif kind == 'pick_killer':
            await engine.pick_killer(self.room, self.pid, msg.get('slot'))
        elif kind == 'pick_item':
            await engine.pick_item(self.room, self.pid, msg.get('item'))
        elif kind == 'pick_monster':
            await engine.pick_monster(self.room, self.pid, msg.get('monster'))
        elif kind == 'difficulty':
            await engine.set_difficulty(self.room, self.pid, msg.get('value'))
        elif kind == 'set_map':
            await engine.set_map(self.room, self.pid, msg.get('world'))
        elif kind == 'dev':
            await engine.dev(self.room, self.pid, msg.get('action'))
        elif kind == 'ping':
            await engine.touch(self.room, self.pid)
            await self.send(json.dumps({'type': 'pong', 't': time.time(), 'echo': msg.get('t')}))

    async def game_state(self, event):
        await self.send(json.dumps(event['data']))

    async def game_sound(self, event):
        await self.send(json.dumps(event['data']))