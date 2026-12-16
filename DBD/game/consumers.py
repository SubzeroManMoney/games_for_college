# game/consumers.py
import json
import time
import uuid

from channels.generic.websocket import AsyncWebsocketConsumer

from . import admin
from .engine import engine


class GameConsumer(AsyncWebsocketConsumer):
    async def connect(self):
        self.room = self.scope['url_route']['kwargs'].get('room') or 'boloto'
        self.group = f'morok_{self.room}'
        self.pid = None
        self.ip = admin.client_ip(self.scope)
        block = admin.banned(self.ip)
        await self.accept()
        if block:
            await self.send(json.dumps({'type': 'banned', 'reason': block['reason'], 'until': block['until']}))
            await self.close(code=4003)
            return
        admin.conn_open(self.channel_name, self.ip, self.room, self.scope)
        host = await admin.resolve_host(self.ip)
        if host and self.channel_name in admin._connections:
            admin._connections[self.channel_name]['host'] = host
        await self.channel_layer.group_add(self.group, self.channel_name)
        await engine.attach(self.room, self.channel_layer, self.group)

    async def disconnect(self, code):
        if self.pid:
            await engine.detach(self.room, self.pid)
        admin.conn_close(self.channel_name)
        try:
            await self.channel_layer.group_discard(self.group, self.channel_name)
        except Exception:
            pass

    async def receive(self, text_data=None, bytes_data=None):
        try:
            msg = json.loads(text_data or '{}')
        except (ValueError, TypeError):
            return
        kind = msg.get('type')
        admin.conn_touch(self.channel_name, room=self.room)

        if kind == 'hello':
            admin.conn_touch(self.channel_name, device=msg.get('device'))
            return
        if kind == 'stats':
            fps, rtt = msg.get('fps'), msg.get('rtt')
            admin.conn_stats(self.channel_name, fps, rtt)
            if self.pid:
                await engine.set_stats(self.room, self.pid, fps, rtt)
            return
        if kind == 'join':
            nick = (msg.get('nick') or 'Странник').strip()[:18] or 'Странник'
            pid = str(uuid.uuid4())
            snap, err = await engine.join(self.room, pid, nick, self.channel_name)
            if err:
                await self.send(json.dumps({'type': 'join_error', 'error': err}))
                return
            self.pid = pid
            admin.conn_touch(self.channel_name, nick=nick, pid=pid)
            await self.send(json.dumps({'type': 'joined', 'player_id': pid, 'snapshot': snap}))
            return
        if kind == 'observe':
            prof, err = admin.require(msg.get('token'), 'dev')
            if err:
                await self.send(json.dumps({'type': 'join_error', 'error': err}))
                return
            nick = (msg.get('nick') or prof['login']).strip()[:18]
            pid = str(uuid.uuid4())
            snap, err2 = await engine.observe(self.room, pid, '◈ ' + nick, self.channel_name)
            if err2:
                await self.send(json.dumps({'type': 'join_error', 'error': err2}))
                return
            self.pid = pid
            admin.conn_touch(self.channel_name, nick='◈ ' + nick, pid=pid)
            admin.log_event('rooms', f'Наблюдатель в «{self.room}»', prof['login'])
            await self.send(json.dumps({'type': 'joined', 'player_id': pid, 'snapshot': snap}))
            return
        if kind == 'rejoin':
            pid = msg.get('player_id')
            snap = await engine.rejoin(self.room, pid, self.channel_name)
            if snap is None:
                await self.send(json.dumps({'type': 'rejoin_failed'}))
                return
            self.pid = pid
            me = next((p for p in snap['people'] if p.get('me')), None)
            admin.conn_touch(self.channel_name, nick=(me or {}).get('nick'), pid=pid)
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
        elif kind == 'pick_survivor':
            await engine.pick_survivor(self.room, self.pid, msg.get('id'))
        elif kind == 'pick_monster':
            await engine.pick_monster(self.room, self.pid, msg.get('monster'))
        elif kind == 'difficulty':
            await engine.set_difficulty(self.room, self.pid, msg.get('value'))
        elif kind == 'set_map':
            await engine.set_map(self.room, self.pid, msg.get('world'))
        elif kind == 'possess':
            prof, err = admin.require(msg.get('token'), 'dev')
            if err:
                await self.send(json.dumps({'type': 'dev_denied', 'error': err}))
                return
            out, err2 = await engine.possess(self.room, self.pid, msg.get('slot'))
            if err2:
                await self.send(json.dumps({'type': 'dev_denied', 'error': err2}))
                return
            admin.log_event('dev', f'Вселение в слот {out.get("slot")} в «{self.room}»', prof['login'])
            await self.send(json.dumps({'type': 'possessed', 'slot': out.get('slot'), 'nick': out.get('nick')}))
        elif kind == 'dev':
            prof, err = admin.require(msg.get('token'), 'dev')
            if err:
                await self.send(json.dumps({'type': 'dev_denied', 'error': err}))
                return
            await engine.dev(self.room, self.pid, msg.get('action'), msg.get('value'))
            admin.log_event('dev', f'{msg.get("action")} в «{self.room}»', prof['login'])
        elif kind == 'ping':
            await engine.touch(self.room, self.pid)
            await self.send(json.dumps({'type': 'pong', 't': time.time(), 'echo': msg.get('t')}))

    async def game_state(self, event):
        await self.send(json.dumps(event['data']))

    async def game_sound(self, event):
        await self.send(json.dumps(event['data']))

    async def game_announce(self, event):
        await self.send(json.dumps(event['data']))

    async def admin_kick(self, event):
        await self.send(json.dumps({'type': 'kicked', 'reason': event.get('reason', '')}))
        await self.close(code=4001)

    async def room_closed(self, event):
        await self.send(json.dumps({'type': 'room_closed', 'reason': event.get('reason', '')}))
        await self.close(code=4002)