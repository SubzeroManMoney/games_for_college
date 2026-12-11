import json
import uuid
from channels.generic.websocket import AsyncWebsocketConsumer
from .game_engine import engine


class GameConsumer(AsyncWebsocketConsumer):
    async def connect(self):
        self.room_id = self.scope['url_route']['kwargs']['room_id']
        self.room_group_name = f'game_{self.room_id}'
        self.player_id = None

        await self.channel_layer.group_add(self.room_group_name, self.channel_name)
        await self.accept()

        # Запускаем игровой движок если ещё не запущен
        await engine.ensure_running(self.room_id, self.channel_layer, self.room_group_name)

    async def disconnect(self, close_code):
        if self.player_id:
            await engine.disconnect_player(self.room_id, self.player_id)
        await self.channel_layer.group_discard(self.room_group_name, self.channel_name)

    async def receive(self, text_data):
        try:
            data = json.loads(text_data)
        except json.JSONDecodeError:
            return

        msg_type = data.get('type')

        if msg_type == 'join':
            nick = (data.get('nick') or 'Игрок').strip()[:20] or 'Игрок'
            self.player_id = str(uuid.uuid4())
            state = await engine.join_player(self.room_id, self.player_id, nick, self.channel_name)
            await self.send(text_data=json.dumps({
                'type': 'joined',
                'player_id': self.player_id,
                'state': state,
            }))

        elif msg_type == 'rejoin':
            pid = data.get('player_id')
            state = await engine.rejoin_player(self.room_id, pid, self.channel_name)
            if state:
                self.player_id = pid
                await self.send(text_data=json.dumps({
                    'type': 'joined',
                    'player_id': pid,
                    'state': state,
                }))
            else:
                await self.send(text_data=json.dumps({'type': 'rejoin_failed'}))

        elif msg_type == 'input':
            if self.player_id:
                await engine.handle_input(self.room_id, self.player_id, data.get('input', {}))

        elif msg_type == 'skill_check':
            if self.player_id:
                await engine.handle_skill_check(self.room_id, self.player_id, data.get('hit', False))

        elif msg_type == 'start_game':
            if self.player_id:
                await engine.start_game(self.room_id, self.player_id)

        elif msg_type == 'select_killer':
            if self.player_id:
                killer_id = data.get('killer_id')  # None = random
                await engine.set_killer(self.room_id, self.player_id, killer_id)

        elif msg_type == 'ping':
            await self.send(text_data=json.dumps({'type': 'pong'}))

    # ---- Group broadcast handlers ----
    async def game_state(self, event):
        await self.send(text_data=json.dumps(event['data']))

    async def skill_check(self, event):
        await self.send(text_data=json.dumps(event['data']))

    async def sound_event(self, event):
        await self.send(text_data=json.dumps(event['data']))

    async def game_event(self, event):
        await self.send(text_data=json.dumps(event['data']))