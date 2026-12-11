import asyncio
import math
import random
import time
from dataclasses import dataclass, field
from typing import Dict, List, Optional, Set, Tuple

# =========================================================
#  КАРТА
# =========================================================
MAP_SIZE = 80
MAP = {
    'walls': [
        # Периметр
        {'x': 0, 'z': 0, 'w': MAP_SIZE, 'h': 1, 'tall': True},
        {'x': 0, 'z': MAP_SIZE - 1, 'w': MAP_SIZE, 'h': 1, 'tall': True},
        {'x': 0, 'z': 0, 'w': 1, 'h': MAP_SIZE, 'tall': True},
        {'x': MAP_SIZE - 1, 'z': 0, 'w': 1, 'h': MAP_SIZE, 'tall': True},
        # Здания
        {'x': 15, 'z': 15, 'w': 12, 'h': 8, 'tall': True},
        {'x': 50, 'z': 10, 'w': 8, 'h': 12, 'tall': True},
        {'x': 10, 'z': 50, 'w': 10, 'h': 10, 'tall': True},
        {'x': 55, 'z': 55, 'w': 12, 'h': 10, 'tall': True},
        {'x': 35, 'z': 35, 'w': 10, 'h': 8, 'tall': True},
        # Низкие препятствия
        {'x': 25, 'z': 5, 'w': 6, 'h': 2, 'tall': False},
        {'x': 5, 'z': 25, 'w': 2, 'h': 6, 'tall': False},
        {'x': 70, 'z': 30, 'w': 3, 'h': 8, 'tall': False},
        {'x': 45, 'z': 65, 'w': 8, 'h': 3, 'tall': False},
    ],
    'generators': [
        {'x': 8, 'z': 8}, {'x': 72, 'z': 8}, {'x': 8, 'z': 72},
        {'x': 72, 'z': 72}, {'x': 40, 'z': 60},
    ],
    'hooks': [
        {'x': 25, 'z': 20}, {'x': 65, 'z': 20},
        {'x': 20, 'z': 65}, {'x': 65, 'z': 65},
    ],
    'exit_gates': [
        {'x': 0, 'z': 40}, {'x': MAP_SIZE, 'z': 40},
    ],
    'spawn_survivors': [(40, 10), (42, 10), (44, 10), (46, 10)],
    'spawn_killer': (40, 70),
}


# =========================================================
#  ИГРОВЫЕ ДАННЫЕ
# =========================================================
@dataclass
class Player:
    id: str
    nick: str
    channel_name: str
    team: str  # 'survivor' | 'killer' | 'spectator'
    x: float = 0.0
    z: float = 0.0
    rotation: float = 0.0
    vx: float = 0.0
    vz: float = 0.0
    # Состояния выжившего
    health: int = 2  # 2=здоров, 1=ранен, 0=сбит
    is_running: bool = False
    is_crouching: bool = False
    is_repairing: bool = False
    repair_target: Optional[str] = None  # id генератора
    is_healing: bool = False
    heal_target: Optional[str] = None
    is_crawling: bool = False
    is_carried: bool = False
    carried_by: Optional[str] = None
    is_hooked: bool = False
    hook_id: Optional[str] = None
    hook_phase: int = 0  # 0-1-2 (2 = смерть)
    hook_timer: float = 0.0
    is_dead: bool = False
    is_escaped: bool = False
    # Состояния убийцы
    is_cloaked: bool = False
    last_attack_time: float = 0.0
    is_attacking: bool = False
    attack_timer: float = 0.0
    last_seen: float = 0.0
    # Scratch marks (для убийцы)
    scratch_marks: List[Tuple[float, float, float]] = field(default_factory=list)
    # Skill check
    skill_check_active: bool = False
    skill_check_success: bool = False
    skill_check_zone: float = 0.0
    skill_check_marker: float = 0.0
    last_skill_check_time: float = 0.0


@dataclass
class Generator:
    id: str
    x: float
    z: float
    progress: float = 0.0
    completed: bool = False
    regress_timer: float = 0.0


@dataclass
class GameRoom:
    id: str
    players: Dict[str, Player] = field(default_factory=dict)
    generators: List[Generator] = field(default_factory=list)
    status: str = 'waiting'  # waiting | preparation | playing | finished
    host_id: Optional[str] = None
    killer_id: Optional[str] = None
    winner: Optional[str] = None
    tick: int = 0
    start_time: float = 0.0
    prep_end_time: float = 0.0
    exit_gates_open: bool = False
    version: int = 0
    channel_layer: object = None
    group_name: str = ''
    running: bool = False


# =========================================================
#  ИГРОВОЙ ДВИЖОК
# =========================================================
class GameEngine:
    def __init__(self):
        self.rooms: Dict[str, GameRoom] = {}
        self._lock = None  # создаётся лениво, уже внутри работающего event loop

    def _get_lock(self) -> asyncio.Lock:
        # Python 3.9: asyncio.Lock() нельзя создавать вне event loop,
        # поэтому создаём при первом обращении из корутины.
        if self._lock is None:
            self._lock = asyncio.Lock()
        return self._lock

    async def ensure_running(self, room_id: str, channel_layer, group_name: str):
        async with self._get_lock():
            if room_id not in self.rooms:
                self.rooms[room_id] = GameRoom(
                    id=room_id,
                    channel_layer=channel_layer,
                    group_name=group_name,
                )
            room = self.rooms[room_id]
            room.channel_layer = channel_layer
            room.group_name = group_name
            if not room.running:
                room.running = True
                asyncio.create_task(self._game_loop(room_id))

    async def join_player(self, room_id: str, player_id: str, nick: str, channel_name: str):
        async with self._get_lock():
            room = self.rooms.get(room_id)
            if not room:
                return None
            if room.status != 'waiting':
                return None
            if len(room.players) >= 5:
                return None

            p = Player(id=player_id, nick=nick, channel_name=channel_name, team='spectator', last_seen=time.time())
            room.players[player_id] = p
            # Перезапускаем игровой цикл, если он остановился (пустая комната)
            if not room.running:
                room.running = True
                asyncio.create_task(self._game_loop(room_id))
            if room.host_id is None:
                room.host_id = player_id

            room.version += 1
            await self._broadcast_state(room)
            return self._build_snapshot(room, player_id)

    async def rejoin_player(self, room_id: str, player_id: str, channel_name: str):
        async with self._get_lock():
            room = self.rooms.get(room_id)
            if not room or player_id not in room.players:
                return None
            p = room.players[player_id]
            p.channel_name = channel_name
            p.last_seen = time.time()
            room.version += 1
            await self._broadcast_state(room)
            return self._build_snapshot(room, player_id)

    async def disconnect_player(self, room_id: str, player_id: str):
        async with self._get_lock():
            room = self.rooms.get(room_id)
            if not room or player_id not in room.players:
                return
            del room.players[player_id]
            if room.host_id == player_id:
                room.host_id = next(iter(room.players), None)
            room.version += 1
            await self._broadcast_state(room)

            if not room.players:
                room.running = False
                del self.rooms[room_id]

    async def set_killer(self, room_id: str, requester_id: str, killer_slot):
        async with self._get_lock():
            room = self.rooms.get(room_id)
            if not room or room.host_id != requester_id or room.status != 'waiting':
                return

            pids = list(room.players.keys())
            if isinstance(killer_slot, int) and 0 <= killer_slot < len(pids):
                killer_id = pids[killer_slot]
            else:
                killer_id = random.choice(pids)  # рандом

            # Назначаем роли
            for pid, p in room.players.items():
                if pid == killer_id:
                    p.team = 'killer'
                else:
                    p.team = 'survivor'

            room.killer_id = killer_id
            room.version += 1
            await self._broadcast_state(room)

            # Отправляем уведомление
            await room.channel_layer.group_send(room.group_name, {
                'type': 'game_event',
                'data': {
                    'type': 'killer_assigned',
                    'killer_nick': room.players[killer_id].nick,
                }
            })

    async def start_game(self, room_id: str, requester_id: str):
        async with self._get_lock():
            room = self.rooms.get(room_id)
            if not room or room.host_id != requester_id:
                return
            if room.status != 'waiting':
                return
            if len(room.players) < 2:
                return
            if room.killer_id is None:
                # Автовыбор убийцы
                killer_id = random.choice(list(room.players.keys()))
                for pid, p in room.players.items():
                    p.team = 'killer' if pid == killer_id else 'survivor'
                room.killer_id = killer_id

            # Инициализация
            room.generators = [
                Generator(id=f'gen_{i}', x=g['x'], z=g['z'])
                for i, g in enumerate(MAP['generators'])
            ]

            # Размещение игроков
            surv_spawns = list(MAP['spawn_survivors'])
            for pid, p in room.players.items():
                if p.team == 'survivor':
                    if surv_spawns:
                        sx, sz = surv_spawns.pop(0)
                    else:
                        sx, sz = 40 + random.randint(-3, 3), 10 + random.randint(-3, 3)
                    p.x, p.z = float(sx), float(sz)
                    p.rotation = 0.0
                    p.health = 2
                    p.is_dead = False
                    p.is_escaped = False
                elif p.team == 'killer':
                    kx, kz = MAP['spawn_killer']
                    p.x, p.z = float(kx), float(kz)
                    p.rotation = math.pi
                    p.is_cloaked = False
                    p.last_attack_time = 0

            room.status = 'preparation'
            room.prep_end_time = time.time() + 20  # 20 секунд подготовки
            room.start_time = time.time()
            room.version += 1
            await self._broadcast_state(room)

    async def handle_input(self, room_id: str, player_id: str, inp: dict):
        async with self._get_lock():
            room = self.rooms.get(room_id)
            if not room or player_id not in room.players:
                return
            p = room.players[player_id]
            p.last_seen = time.time()

            if room.status not in ('preparation', 'playing'):
                return
            if p.is_dead or p.is_escaped:
                return

            # Движение
            dx = inp.get('dx', 0.0)
            dz = inp.get('dz', 0.0)
            rot = inp.get('rotation', p.rotation)
            p.is_running = inp.get('running', False)
            p.is_crouching = inp.get('crouching', False)
            p.rotation = rot

            # Базовая скорость
            if p.team == 'killer':
                base_speed = 4.65 * 0.3  # DBD: 4.65 m/s, масштаб
            else:
                if p.health == 0:  # сбит - ползёт
                    base_speed = 1.0 * 0.3
                elif p.is_crouching:
                    base_speed = 1.95 * 0.3
                elif p.is_running:
                    base_speed = 4.0 * 0.3
                else:
                    base_speed = 3.0 * 0.3

            # Убийца в клоаке быстрее
            if p.team == 'killer' and p.is_cloaked:
                base_speed *= 1.15

            # Применяем скорость (dt = 50ms, один тик)
            dt = 0.05
            nx = p.x + dx * base_speed * dt
            nz = p.z + dz * base_speed * dt

            # Коллизии со стенами
            nx, nz = self._collide_walls(nx, nz, p.x, p.z)

            # Границы карты
            nx = max(0.5, min(MAP_SIZE - 0.5, nx))
            nz = max(0.5, min(MAP_SIZE - 0.5, nz))

            p.x, p.z = nx, nz

            # Scratch marks для бегущих выживших
            if p.team == 'survivor' and p.is_running and not p.is_crouching:
                now = time.time()
                p.scratch_marks.append((p.x, p.z, now))
                # Удаляем старые (живут 5 секунд)
                p.scratch_marks = [(sx, sz, t) for sx, sz, t in p.scratch_marks if now - t < 5.0]

            # Кнопки взаимодействия
            action = inp.get('action')  # 'attack', 'interact', 'power', 'skill_check', 'stop_interact'

            if action == 'attack' and p.team == 'killer':
                await self._do_attack(room, p)

            elif action == 'interact':
                await self._do_interact(room, p)

            elif action == 'stop_interact':
                p.is_repairing = False
                p.is_healing = False
                p.repair_target = None
                p.heal_target = None

            elif action == 'power' and p.team == 'killer':
                # Мантия призрака (клоак)
                p.is_cloaked = not p.is_cloaked

            # Проверка взаимодействия с генератором (для выживших)
            if p.team == 'survivor' and inp.get('interact_held'):
                gen = self._nearest_generator(room, p)
                if gen and not gen.completed:
                    dist = math.hypot(p.x - gen.x, p.z - gen.z)
                    if dist < 2.5:
                        if not p.is_repairing:
                            p.is_repairing = True
                            p.repair_target = gen.id
                            p.last_skill_check_time = time.time() + random.uniform(4, 8)
                    else:
                        p.is_repairing = False
                        p.repair_target = None
                else:
                    p.is_repairing = False
                    p.repair_target = None

            room.version += 1

    async def _do_attack(self, room: GameRoom, killer: Player):
        now = time.time()
        if killer.is_attacking:
            return
        if now - killer.last_attack_time < 2.0:  # кулдаун 2 сек
            return
        if killer.is_cloaked:
            return

        killer.is_attacking = True
        killer.attack_timer = now + 0.5  # замах 0.5 сек
        killer.last_attack_time = now
        killer.is_cloaked = False  # раскроак при атаке

        # Планируем попадание через 0.5 сек
        asyncio.create_task(self._resolve_attack(room.id, killer.id, now + 0.5))

    async def _resolve_attack(self, room_id: str, killer_id: str, hit_time: float):
        await asyncio.sleep(max(0, hit_time - time.time()))
        async with self._get_lock():
            room = self.rooms.get(room_id)
            if not room or killer_id not in room.players:
                return
            killer = room.players[killer_id]
            killer.is_attacking = False

            # Проверяем попадание
            hit_any = False
            for pid, p in room.players.items():
                if pid == killer_id or p.team != 'survivor':
                    continue
                if p.is_dead or p.is_escaped:
                    continue
                if p.is_hooked or p.is_carried:
                    continue

                # Расстояние и направление
                dx = p.x - killer.x
                dz = p.z - killer.z
                dist = math.hypot(dx, dz)
                if dist > 2.5:
                    continue

                # Угол атаки (в пределах 90 градусов впереди)
                angle_to_target = math.atan2(dx, dz)
                angle_diff = (angle_to_target - killer.rotation + math.pi) % (2 * math.pi) - math.pi
                if abs(angle_diff) > math.pi / 2.5:
                    continue

                # Попадание
                if p.health == 2:
                    p.health = 1  # здоровый -> раненый
                    await self._send_sound(room, 'hit', p.x, p.z)
                elif p.health == 1:
                    p.health = 0  # раненый -> сбит
                    p.is_repairing = False
                    p.is_healing = False
                    await self._send_sound(room, 'down', p.x, p.z)
                hit_any = True
                break

            if not hit_any:
                await self._send_sound(room, 'miss', killer.x, killer.z)

    async def _do_interact(self, room: GameRoom, p: Player):
        if p.team == 'killer':
            # Подобрать сбитого выжившего
            for pid, sp in room.players.items():
                if sp.team != 'survivor' or sp.health != 0:
                    continue
                if sp.is_dead or sp.is_hooked or sp.is_carried or sp.is_escaped:
                    continue
                if math.hypot(p.x - sp.x, p.z - sp.z) < 2.5:
                    sp.is_carried = True
                    sp.carried_by = p.id
                    return

            # Повесить несомого на хук
            carried = next((sp for sp in room.players.values()
                            if sp.is_carried and sp.carried_by == p.id), None)
            if carried:
                hook = self._nearest_hook(room, p)
                if hook and math.hypot(p.x - hook['x'], p.z - hook['z']) < 3.0:
                    carried.is_carried = False
                    carried.carried_by = None
                    carried.is_hooked = True
                    carried.hook_id = f"{hook['x']}_{hook['z']}"
                    carried.x, carried.z = hook['x'], hook['z']
                    carried.hook_phase = 0
                    carried.hook_timer = time.time()
                    await self._send_sound(room, 'hook', carried.x, carried.z)
                    return

            # Снять с хука (убийца не должен этого делать, но для полноты)
            return

        else:  # Выживший
            # Спасти с хука
            for pid, sp in room.players.items():
                if sp.team != 'survivor' or not sp.is_hooked:
                    continue
                if sp.is_dead:
                    continue
                if math.hypot(p.x - sp.x, p.z - sp.z) < 2.5:
                    sp.is_hooked = False
                    sp.hook_id = None
                    sp.hook_phase = 0
                    await self._send_sound(room, 'unhook', sp.x, sp.z)
                    return

            # Лечение раненого
            for pid, sp in room.players.items():
                if pid == p.id or sp.team != 'survivor':
                    continue
                if sp.health == 1 and not sp.is_dead and not sp.is_hooked:
                    if math.hypot(p.x - sp.x, p.z - sp.z) < 2.0:
                        p.is_healing = True
                        p.heal_target = pid
                        return

            # Открыть выход (если ворота открыты)
            if room.exit_gates_open:
                for gate in MAP['exit_gates']:
                    if math.hypot(p.x - gate['x'], p.z - gate['z']) < 3.0:
                        p.is_escaped = True
                        await self._send_sound(room, 'escape', p.x, p.z)
                        await self._check_win_condition(room)
                        return

    async def handle_skill_check(self, room_id: str, player_id: str, hit: bool):
        async with self._get_lock():
            room = self.rooms.get(room_id)
            if not room or player_id not in room.players:
                return
            p = room.players[player_id]

            if not p.is_repairing or not p.repair_target:
                return

            gen = next((g for g in room.generators if g.id == p.repair_target), None)
            if not gen:
                return

            if hit:
                # Успех: + прогресс
                p.skill_check_active = False
                # Бонус
                await self._send_sound(room, 'sc_success', p.x, p.z)
            else:
                # Провал: - прогресс + громкий звук
                gen.progress = max(0, gen.progress - 10)
                p.skill_check_active = False
                await self._send_sound(room, 'sc_fail', p.x, p.z)
                # Убийца слышит провал
                if room.killer_id and room.killer_id in room.players:
                    killer = room.players[room.killer_id]
                    await self._send_sound_to(room, room.killer_id, 'sc_fail_killer', p.x, p.z)

            # Планируем следующий skill check
            p.last_skill_check_time = time.time() + random.uniform(4, 8)

    # =========================================================
    #  ВСПОМОГАТЕЛЬНЫЕ МЕТОДЫ
    # =========================================================
    def _collide_walls(self, nx, nz, ox, oz):
        """Простая коллизия круг-прямоугольник"""
        r = 0.5  # радиус персонажа
        for wall in MAP['walls']:
            if not wall.get('tall', True):
                continue  # низкие препятствия можно перешагивать

            wx, wz, ww, wh = wall['x'], wall['z'], wall['w'], wall['h']
            # Ближайшая точка прямоугольника
            cx = max(wx, min(nx, wx + ww))
            cz = max(wz, min(nz, wz + wh))
            dx, dz = nx - cx, nz - cz
            dist2 = dx * dx + dz * dz
            if dist2 < r * r:
                # Выталкиваем наружу
                if dist2 < 0.0001:
                    # Внутри стены - выталкиваем по оси с минимальным перекрытием
                    overlap_x1 = (nx + r) - wx
                    overlap_x2 = (wx + ww) - (nx - r)
                    overlap_z1 = (nz + r) - wz
                    overlap_z2 = (wz + wh) - (nz - r)
                    min_overlap = min(overlap_x1, overlap_x2, overlap_z1, overlap_z2)
                    if min_overlap == overlap_x1:
                        nx = wx - r
                    elif min_overlap == overlap_x2:
                        nx = wx + ww + r
                    elif min_overlap == overlap_z1:
                        nz = wz - r
                    else:
                        nz = wz + wh + r
                else:
                    dist = math.sqrt(dist2)
                    push = (r - dist)
                    nx += dx / dist * push
                    nz += dz / dist * push
        return nx, nz

    def _nearest_generator(self, room: GameRoom, p: Player) -> Optional[Generator]:
        best = None
        best_d = 999
        for g in room.generators:
            if g.completed:
                continue
            d = math.hypot(p.x - g.x, p.z - g.z)
            if d < best_d:
                best_d = d
                best = g
        return best if best_d < 3.0 else None

    def _nearest_hook(self, room: GameRoom, p: Player):
        best = None
        best_d = 999
        for h in MAP['hooks']:
            d = math.hypot(p.x - h['x'], p.z - h['z'])
            if d < best_d:
                best_d = d
                best = h
        return best

    async def _send_sound(self, room: GameRoom, sound: str, x: float, z: float):
        await room.channel_layer.group_send(room.group_name, {
            'type': 'sound_event',
            'data': {'type': 'sound', 'sound': sound, 'x': x, 'z': z, 'time': time.time()}
        })

    async def _send_sound_to(self, room: GameRoom, player_id: str, sound: str, x: float, z: float):
        if player_id in room.players:
            p = room.players[player_id]
            try:
                await room.channel_layer.send(p.channel_name, {
                    'type': 'sound_event',
                    'data': {'type': 'sound', 'sound': sound, 'x': x, 'z': z, 'time': time.time()}
                })
            except Exception:
                pass

    async def _check_win_condition(self, room: GameRoom):
        survivors = [p for p in room.players.values() if p.team == 'survivor']
        alive_survivors = [s for s in survivors if not s.is_dead and not s.is_escaped]
        escaped_survivors = [s for s in survivors if s.is_escaped]

        if not alive_survivors:
            room.status = 'finished'
            if escaped_survivors:
                room.winner = 'survivors'
            else:
                room.winner = 'killer'
            await self._broadcast_state(room)
            room.running = False
            return

        if not alive_survivors and not escaped_survivors:
            room.status = 'finished'
            room.winner = 'killer'
            await self._broadcast_state(room)
            room.running = False

    # =========================================================
    #  ИГРОВОЙ ЦИКЛ
    # =========================================================
    async def _game_loop(self, room_id: str):
        room = self.rooms.get(room_id)
        if not room:
            return

        while room.running:
            async with self._get_lock():
                await self._tick(room)
            await asyncio.sleep(0.05)  # 20 тиков/сек

    async def _tick(self, room: GameRoom):
        now = time.time()
        room.tick += 1

        # Убираем отключившихся
        dead_players = [pid for pid, p in room.players.items() if now - p.last_seen > 30]
        for pid in dead_players:
            del room.players[pid]

        if not room.players:
            room.running = False
            return

        if room.status == 'preparation':
            if now >= room.prep_end_time:
                room.status = 'playing'
                room.start_time = now

        if room.status == 'playing':
            # Обновление генераторов
            for gen in room.generators:
                if gen.completed:
                    # Регресс если никто не чинит
                    gen.regress_timer += 0.05
                    if gen.regress_timer > 10:
                        gen.progress = max(0, gen.progress - 0.5)
                    continue

                # Кто чинит?
                repairing = [p for p in room.players.values()
                             if p.team == 'survivor' and p.is_repairing
                             and p.repair_target == gen.id
                             and not p.is_dead and not p.is_escaped]

                if repairing:
                    # Скорость ремонта: базовая + бонус за каждого
                    repair_rate = 0.8  # % в тик (100% за ~2.1 минуты соло)
                    for i, rp in enumerate(repairing):
                        if i == 0:
                            rate = repair_rate
                        else:
                            rate = repair_rate * 0.5  # diminishing
                        gen.progress += rate * 0.05
                        gen.regress_timer = 0

                    gen.progress = min(100, gen.progress)

                    # Skill checks
                    for rp in repairing:
                        if not rp.skill_check_active and now >= rp.last_skill_check_time:
                            # Создаём skill check
                            rp.skill_check_active = True
                            rp.skill_check_zone = random.uniform(0, 2 * math.pi)
                            rp.skill_check_marker = 0
                            try:
                                await room.channel_layer.send(rp.channel_name, {
                                    'type': 'skill_check',
                                    'data': {
                                        'type': 'skill_check_start',
                                        'zone_angle': rp.skill_check_zone,
                                    }
                                })
                            except Exception:
                                pass

                    # Генератор готов
                    if gen.progress >= 100:
                        gen.completed = True
                        gen.progress = 100
                        await self._send_sound(room, 'gen_complete', gen.x, gen.z)

                else:
                    # Регресс без ремонтёров
                    gen.regress_timer += 0.05
                    if gen.regress_timer > 15:
                        gen.progress = max(0, gen.progress - 0.1)

            # Проверка завершения всех генераторов
            if all(g.completed for g in room.generators) and not room.exit_gates_open:
                room.exit_gates_open = True
                await self._send_sound(room, 'gates_open', 40, 40)

            # Обновление хуков
            for pid, p in room.players.items():
                if p.is_hooked and not p.is_dead:
                    # Продвижение фаз
                    elapsed = now - p.hook_timer
                    if elapsed > 60 and p.hook_phase == 0:
                        p.hook_phase = 1
                        p.hook_timer = now
                    elif elapsed > 60 and p.hook_phase == 1:
                        p.hook_phase = 2
                        p.hook_timer = now
                    elif elapsed > 30 and p.hook_phase == 2:
                        p.is_dead = True
                        p.is_hooked = False
                        await self._send_sound(room, 'death', p.x, p.z)
                        await self._check_win_condition(room)

            # Обновление атаки убийцы
            for p in room.players.values():
                if p.team == 'killer' and p.is_attacking:
                    if now >= p.attack_timer:
                        p.is_attacking = False

        # Рассылка состояния каждые 2 тика (10 Hz для экономии)
        if room.tick % 2 == 0:
            await self._broadcast_state(room)

    # =========================================================
    #  СНЭПШОТ И BROADCAST
    # =========================================================
    async def _broadcast_state(self, room: GameRoom):
        """Отправляем персонализированный снапшот каждому игроку"""
        for pid, p in list(room.players.items()):
            snapshot = self._build_snapshot(room, pid)
            try:
                await room.channel_layer.send(p.channel_name, {
                    'type': 'game_state',
                    'data': {'type': 'state', 'snapshot': snapshot}
                })
            except Exception:
                pass

    def _build_snapshot(self, room: GameRoom, my_id: str) -> dict:
        me = room.players.get(my_id)
        is_killer = me and me.team == 'killer'
        now = time.time()

        players_data = []
        for i, (pid, p) in enumerate(room.players.items()):
            if p.is_dead or p.is_escaped:
                players_data.append({
                    'id': pid if pid == my_id else None,
                    'nick': p.nick,
                    'team': p.team,
                    'is_me': pid == my_id,
                    'dead': True,
                    'escaped': p.is_escaped,
                    'slot': i,
                    'is_host': pid == room.host_id,
                    'is_killer_role': pid == room.killer_id,
                })
                continue

            # Для выживших: убийца невидим если в клоаке
            # Для убийцы: видит всех
            if not is_killer and p.team == 'killer' and p.is_cloaked:
                # Выжившие не видят убийцу в клоаке (если не слишком близко)
                if me:
                    dist = math.hypot(p.x - me.x, p.z - me.z)
                    if dist > 5.0:
                        continue  # невидим

            # Terror radius: выжившие видят направление на убийцу в радиусе
            terror_dist = None
            terror_angle = None
            if p.team == 'killer' and me and me.team == 'survivor':
                dx = p.x - me.x
                dz = p.z - me.z
                dist = math.hypot(dx, dz)
                if dist < 30:
                    terror_dist = dist
                    terror_angle = math.atan2(dx, dz)

            players_data.append({
                'id': pid if pid == my_id else None,
                'nick': p.nick,
                'team': p.team,
                'is_me': pid == my_id,
                'x': round(p.x, 2),
                'z': round(p.z, 2),
                'rotation': round(p.rotation, 2),
                'health': p.health if p.team == 'survivor' else None,
                'is_running': p.is_running,
                'is_crouching': p.is_crouching,
                'is_repairing': p.is_repairing,
                'is_attacking': p.is_attacking,
                'is_cloaked': p.is_cloaked if is_killer or p.is_cloaked else False,
                'is_hooked': p.is_hooked,
                'hook_phase': p.hook_phase if p.is_hooked else None,
                'is_carried': p.is_carried,
                'is_crawling': p.health == 0,
                'terror_dist': terror_dist,
                'terror_angle': terror_angle,
                # Scratch marks видны только убийце
                'scratch_marks': p.scratch_marks if is_killer and p.team == 'survivor' else [],
            })

        generators_data = [{
            'id': g.id, 'x': g.x, 'z': g.z,
            'progress': round(g.progress, 1), 'completed': g.completed,
        } for g in room.generators]

        return {
            'version': room.version,
            'tick': room.tick,
            'status': room.status,
            'my_id': my_id,
            'my_team': me.team if me else None,
            'host_id': room.host_id,
            'killer_nick': room.players[
                room.killer_id].nick if room.killer_id and room.killer_id in room.players else None,
            'winner': room.winner,
            'players': players_data,
            'generators': generators_data,
            'exit_gates_open': room.exit_gates_open,
            'exit_gates': MAP['exit_gates'],
            'hooks': MAP['hooks'],
            'walls': MAP['walls'],
            'map_size': MAP_SIZE,
        }


# Singleton
engine = GameEngine()