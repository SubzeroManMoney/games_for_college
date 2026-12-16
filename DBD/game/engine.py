# game/engine.py
"""МОРОК — серверная симуляция.

Наблюдатель полностью невидим. Плашка оператора доставляется вместе со снимком
состояния, поэтому доходит до игроков независимо от транспорта групповой рассылки.
"""
import asyncio
import copy
import math
import random
import time
import traceback
from dataclasses import dataclass, field
from typing import Dict, List, Optional

from .assets import load_roster

TAU = math.pi * 2
EDGE = 1.6
NOCLIP_EDGE = .6
BODY_R = .5
MOVE_EPS = .35

DEFAULT_WORLD = {
    'name': 'Болото', 'size': 100,
    'walls': [
        {'x': 0, 'z': 0, 'w': 100, 'h': 1}, {'x': 0, 'z': 99, 'w': 100, 'h': 1},
        {'x': 0, 'z': 0, 'w': 1, 'h': 100}, {'x': 99, 'z': 0, 'w': 1, 'h': 100},
        {'x': 8, 'z': 8, 'w': 12, 'h': 1}, {'x': 8, 'z': 17, 'w': 12, 'h': 1},
        {'x': 8, 'z': 8, 'w': 1, 'h': 10}, {'x': 19, 'z': 8, 'w': 1, 'h': 10},
        {'x': 80, 'z': 8, 'w': 12, 'h': 1}, {'x': 80, 'z': 17, 'w': 12, 'h': 1},
        {'x': 80, 'z': 8, 'w': 1, 'h': 10}, {'x': 91, 'z': 8, 'w': 1, 'h': 10},
        {'x': 8, 'z': 82, 'w': 12, 'h': 1}, {'x': 8, 'z': 91, 'w': 12, 'h': 1},
        {'x': 8, 'z': 82, 'w': 1, 'h': 10}, {'x': 19, 'z': 82, 'w': 1, 'h': 10},
        {'x': 80, 'z': 82, 'w': 12, 'h': 1}, {'x': 80, 'z': 91, 'w': 12, 'h': 1},
        {'x': 80, 'z': 82, 'w': 1, 'h': 10}, {'x': 91, 'z': 82, 'w': 1, 'h': 10},
        {'x': 42, 'z': 40, 'w': 16, 'h': 2},
        {'x': 10, 'z': 30, 'w': 10, 'h': 2}, {'x': 24, 'z': 30, 'w': 10, 'h': 2},
        {'x': 66, 'z': 26, 'w': 10, 'h': 2}, {'x': 80, 'z': 26, 'w': 10, 'h': 2},
        {'x': 12, 'z': 44, 'w': 2, 'h': 10}, {'x': 12, 'z': 58, 'w': 2, 'h': 10},
        {'x': 86, 'z': 40, 'w': 2, 'h': 10}, {'x': 86, 'z': 54, 'w': 2, 'h': 10},
        {'x': 40, 'z': 52, 'w': 8, 'h': 2}, {'x': 52, 'z': 52, 'w': 8, 'h': 2},
        {'x': 40, 'z': 66, 'w': 8, 'h': 2}, {'x': 52, 'z': 66, 'w': 8, 'h': 2},
        {'x': 22, 'z': 74, 'w': 10, 'h': 2}, {'x': 36, 'z': 74, 'w': 10, 'h': 2},
        {'x': 64, 'z': 76, 'w': 10, 'h': 2}, {'x': 78, 'z': 76, 'w': 10, 'h': 2},
        {'x': 30, 'z': 34, 'w': 2, 'h': 8}, {'x': 30, 'z': 46, 'w': 2, 'h': 8},
        {'x': 68, 'z': 58, 'w': 2, 'h': 8}, {'x': 68, 'z': 70, 'w': 2, 'h': 8},
        {'x': 44, 'z': 88, 'w': 8, 'h': 2}, {'x': 56, 'z': 88, 'w': 8, 'h': 2},
        {'x': 24, 'z': 20, 'w': 8, 'h': 2}, {'x': 36, 'z': 20, 'w': 8, 'h': 2},
    ],
    'cover': [
        {'x': 36, 'z': 58, 'w': 6, 'h': 2}, {'x': 58, 'z': 32, 'w': 6, 'h': 2},
        {'x': 20, 'z': 38, 'w': 4, 'h': 2}, {'x': 78, 'z': 88, 'w': 4, 'h': 2},
        {'x': 58, 'z': 16, 'w': 4, 'h': 2}, {'x': 22, 'z': 58, 'w': 4, 'h': 2},
    ],
    'windows': [
        {'x': 14, 'z': 17.5, 'nx': 0, 'nz': 1}, {'x': 86, 'z': 17.5, 'nx': 0, 'nz': 1},
        {'x': 14, 'z': 82.5, 'nx': 0, 'nz': 1}, {'x': 86, 'z': 82.5, 'nx': 0, 'nz': 1},
        {'x': 50, 'z': 41, 'nx': 0, 'nz': 1},
    ],
    'pallets': [
        {'x': 22, 'z': 31, 'yaw': 0}, {'x': 78, 'z': 27, 'yaw': 0},
        {'x': 13, 'z': 56, 'yaw': 90}, {'x': 87, 'z': 52, 'yaw': 90},
        {'x': 50, 'z': 53, 'yaw': 0}, {'x': 50, 'z': 67, 'yaw': 0},
        {'x': 34, 'z': 75, 'yaw': 0}, {'x': 76, 'z': 77, 'yaw': 0},
        {'x': 31, 'z': 44, 'yaw': 90}, {'x': 69, 'z': 68, 'yaw': 90},
        {'x': 54, 'z': 89, 'yaw': 0}, {'x': 34, 'z': 21, 'yaw': 0},
    ],
    'gens': [{'x': 6, 'z': 6}, {'x': 94, 'z': 6}, {'x': 6, 'z': 94}, {'x': 94, 'z': 94},
             {'x': 50, 'z': 60}, {'x': 26, 'z': 88}, {'x': 74, 'z': 12}],
    'hooks': [{'x': 34, 'z': 10}, {'x': 66, 'z': 10}, {'x': 16, 'z': 66},
              {'x': 84, 'z': 66}, {'x': 50, 'z': 34}],
    'lockers': [{'x': 10.5, 'z': 10.5}, {'x': 17.5, 'z': 15}, {'x': 82.5, 'z': 10.5},
                {'x': 89.5, 'z': 15}, {'x': 10.5, 'z': 84.5}, {'x': 17.5, 'z': 89},
                {'x': 82.5, 'z': 84.5}, {'x': 89.5, 'z': 89}],
    'chests': [{'x': 24, 'z': 44}, {'x': 76, 'z': 44}, {'x': 50, 'z': 20},
               {'x': 50, 'z': 80}, {'x': 20, 'z': 62}],
    'totems': [{'x': 6, 'z': 50}, {'x': 94, 'z': 50}, {'x': 50, 'z': 96}],
    'hatches': [{'x': 50, 'z': 46}, {'x': 26, 'z': 58}, {'x': 74, 'z': 62}],
    'gates': [{'x': 0, 'z': 50}, {'x': 100, 'z': 50}],
    'spawn_s': [{'x': 46, 'z': 8}, {'x': 49, 'z': 8}, {'x': 52, 'z': 8}, {'x': 55, 'z': 8}],
    'spawn_k': {'x': 50, 'z': 92},
    'props': [],
}

ITEMS = {
    'aptechka': {'name': 'Аптечка', 'charges': 24.0, 'desc': 'Держите Q — лечите себя.'},
    'instrumenty': {'name': 'Инструменты', 'charges': 20.0, 'desc': 'Держите Q у генератора — ремонт быстрее.'},
    'fonar': {'name': 'Фонарь', 'charges': 16.0, 'desc': 'Держите Q — слепит монстра в конусе.'},
}
DIFFICULTY = {
    'krotkiy': {'name': 'Кроткий', 'gen': 1.35, 'killer': .92, 'hook': 75., 'desc': 'Монстр медленнее, хук долгий.'},
    'obychnyy': {'name': 'Обычный', 'gen': 1., 'killer': 1., 'hook': 60., 'desc': 'Ровное испытание.'},
    'koshmar': {'name': 'Кошмар', 'gen': .85, 'killer': 1.06, 'hook': 45., 'desc': 'Монстр быстрее, хук короче.'},
}

TICK = .05
PREP = 30.
AFK = 30.
ORPHAN_TTL = 12.
OVER_TTL = 45.
MAX_P = 5
S_RUN, S_WALK, S_CROUCH, S_CRAWL = 4.2, 2.4, 1.2, .9
HIT_V, HIT_T = 6.6, 2.
K_BASE, K_CARRY, VEIL_V = 4.35, 3.9, 6.1
SWING_R, LUNGE_R, LUNGE_DASH = 2.5, 3.4, 2.4
CD_HIT, CD_MISS, CONE = 2.6, 1.1, math.pi / 2.3
SWING_SLOW, SWING_SLOW_T = .55, .38
VEIL_ENTER, VEIL_EXIT, VEIL_CD = 1., 3., 3.
TRAP_CD, TRAP_MAX, TRAP_HOLD = 3., 3, 2.4
RUSH_CD, RUSH_T, RUSH_V = 11., .55, 14.
GEN_NEED = 90.
GEN_REG = .25 / GEN_NEED * 100.
GEN_STALL = 2.
SKILL_TURNS = 2
SKILL_TURN_T = 1.15
SKILL_T = SKILL_TURNS * SKILL_TURN_T
SKILL_V = TAU / SKILL_TURN_T
GOOD_W, GREAT_W = 1.05, .28
BLEED = 240.
HEAL_NEED = 16.
GATE_T = 20.
TERROR = 32.
SCRATCH_T = 10.
WIGGLE_NEED, WIGGLE_PAUSE = 18., 1.5
BL_R, BL_STEPS = 16., (14., 26., 38.)
COLLAPSE = 120.
PAL_STUN, PAL_BREAK = 2.2, .9
VAULT_S, VAULT_K = .16, 1.
DISARM_T, CHEST_T, TOTEM_T = 1.2, 5., 9.
BLIND_T = 1.2
HOOK_HANG_Y = 2.74
DOWN_LIE_Y = .34
RANKS = ((0, 'Заблудший'), (6000, 'Выживший'), (14000, 'Упрямый'),
         (24000, 'Знающий тропы'), (36000, 'МорОк'))


def rank_of(bp):
    name = RANKS[0][1]
    for need, title in RANKS:
        if bp >= need:
            name = title
    return name


def prop_rects(W):
    out = []
    for g in W.get('gens', []):
        out.append({'x': g['x'] - .85, 'z': g['z'] - .85, 'w': 1.7, 'h': 1.7})
    for l in W.get('lockers', []):
        out.append({'x': l['x'] - .55, 'z': l['z'] - .4, 'w': 1.1, 'h': .8})
    for c in W.get('chests', []):
        out.append({'x': c['x'] - .55, 'z': c['z'] - .35, 'w': 1.1, 'h': .7})
    for h in W.get('hooks', []):
        out.append({'x': h['x'] - .24, 'z': h['z'] - .24, 'w': .48, 'h': .48})
    for t in W.get('totems', []):
        out.append({'x': t['x'] - .17, 'z': t['z'] - .17, 'w': .34, 'h': .34})
    for p in W.get('props', []):
        if not p.get('solid'):
            continue
        r = max(.15, float(p.get('r', .6)))
        out.append({'x': p['x'] - r, 'z': p['z'] - r, 'w': r * 2, 'h': r * 2})
    return out


@dataclass
class Actor:
    id: str
    nick: str
    chan: str
    slot: int
    team: str = 'survivor'
    survivor: str = 'scout'
    monster: str = 'morok'
    spectator: bool = False
    hidden: bool = False
    possess: Optional[str] = None
    fps: int = 0
    rtt: int = 0
    x: float = 50.
    z: float = 50.
    yaw: float = 0.
    hp: int = 2
    running: bool = False
    crouching: bool = False
    moving: bool = False
    speed: float = 0.
    carry_dir: str = ''
    fixing: bool = False
    fix_id: Optional[str] = None
    mending: bool = False
    mend_id: Optional[str] = None
    mend_progress: float = 0.
    gate_id: int = -1
    carried: bool = False
    carrier: Optional[str] = None
    wiggle: float = 0.
    wiggle_pause: float = 0.
    hooked: bool = False
    hook_id: int = -1
    hook_stage: int = 0
    hook_at: float = 0.
    struggle_fails: int = 0
    dying_at: float = 0.
    dead: bool = False
    escaped: bool = False
    escape_way: str = ''
    veil: str = 'off'
    veil_at: float = 0.
    veil_ready: float = 0.
    trap_ready: float = 0.
    rush_ready: float = 0.
    rush_until: float = 0.
    rush_dir: tuple = (0., 0.)
    blind_until: float = 0.
    caught_until: float = 0.
    swinging: float = 0.
    swing_slow_until: float = 0.
    lunging: bool = False
    swing_ready: float = 0.
    sprint_until: float = 0.
    chase: float = 0.
    hooks_done: int = 0
    stun_until: float = 0.
    vault_until: float = 0.
    vault_seq: int = 0
    channel: Optional[dict] = None
    locker: int = -1
    item: str = 'aptechka'
    charges: float = ITEMS['aptechka']['charges']
    using: bool = False
    burst_until: float = 0.
    tired_until: float = 0.
    was_running: bool = False
    bp: int = 0
    seen: float = 0.
    last_input: float = 0.
    scratches: list = field(default_factory=list)
    sk_on: bool = False
    sk_kind: str = ''
    sk_at: float = 0.
    sk_good: tuple = (0., 0.)
    sk_great: tuple = (0., 0.)
    sk_result: str = ''
    sk_seq: int = 0
    sk_next: float = 0.
    emote: str = ''
    emote_until: float = 0.
    noclip: bool = False
    god: bool = False
    speed_mul: float = 1.
    reveal: bool = False
    inf_charges: bool = False


@dataclass
class Gen:
    id: str
    x: float
    z: float
    pct: float = 0.
    done: bool = False
    regressing: bool = False
    stall_until: float = 0.


@dataclass
class Gate:
    x: float
    z: float
    pct: float = 0.
    open: bool = False


@dataclass
class Pallet:
    id: int
    x: float
    z: float
    yaw: float
    state: str = 'up'


@dataclass
class Trap:
    id: int
    x: float
    z: float


@dataclass
class Locker:
    id: int
    x: float
    z: float
    who: Optional[str] = None
    opened: float = 0.


@dataclass
class Chest:
    id: int
    x: float
    z: float
    opened: bool = False


@dataclass
class Totem:
    id: int
    x: float
    z: float
    hexed: bool = False
    gone: bool = False


@dataclass
class Room:
    id: str
    world: dict = field(default_factory=lambda: copy.deepcopy(DEFAULT_WORLD))
    actors: Dict[str, Actor] = field(default_factory=dict)
    gens: List[Gen] = field(default_factory=list)
    gates: List[Gate] = field(default_factory=list)
    pallets: List[Pallet] = field(default_factory=list)
    traps: List[Trap] = field(default_factory=list)
    lockers: List[Locker] = field(default_factory=list)
    chests: List[Chest] = field(default_factory=list)
    totems: List[Totem] = field(default_factory=list)
    hatch: Optional[dict] = None
    notice: Optional[dict] = None
    phase: str = 'lobby'
    host: Optional[str] = None
    killer: Optional[str] = None
    killer_pick: Optional[int] = None
    difficulty: str = 'obychnyy'
    winner: Optional[str] = None
    tick: int = 0
    version: int = 0
    prep_end: float = 0.
    began: float = 0.
    over_at: float = 0.
    empty_at: float = 0.
    powered: bool = False
    collapse_end: float = 0.
    need_gens: int = 3
    hooks_total: int = 0
    escapes_total: int = 0
    taken_total: int = 0
    trap_seq: int = 0
    live: bool = False
    layer: object = None
    group: str = ''
    next_slot: int = 0
    frozen: bool = False
    world_speed: float = 1.
    gen_speed: float = 1.
    _solids: list = field(default_factory=list)

    def rebuild_solids(self):
        self._solids = prop_rects(self.world)

    def players(self):
        return [a for a in self.actors.values() if not a.spectator]


class Engine:
    def __init__(self):
        self.rooms: Dict[str, Room] = {}
        self._lock = None
        self._notice_seq = 0

    def _get_lock(self):
        if self._lock is None:
            self._lock = asyncio.Lock()
        return self._lock

    def _wake(self, room):
        if not room.live:
            room.live = True
            asyncio.create_task(self._loop(room.id))

    def _connected(self, room):
        return [a for a in room.actors.values() if a.chan]

    def _effective(self, room, pid):
        a = room.actors.get(pid)
        if not a:
            return None, None
        if a.possess and a.possess in room.actors:
            return a, room.actors[a.possess]
        return a, a

    def _holder(self, room, target_id):
        return next((a for a in room.actors.values() if a.possess == target_id), None)

    def _to_lobby(self, room):
        room.phase = 'lobby'
        room.gens, room.gates, room.pallets, room.traps = [], [], [], []
        room.lockers, room.chests, room.totems, room.hatch = [], [], [], None
        room.killer = None
        room.winner = None
        room.powered = False
        room.collapse_end = 0.
        room.over_at = 0.
        room.frozen = False
        room.hooks_total = room.escapes_total = room.taken_total = 0
        for a in room.players():
            a.team, a.bp, a.locker = 'survivor', 0, -1
            a.dead = a.escaped = a.hooked = a.carried = False
            a.veil = 'off'
            a.noclip = a.god = a.reveal = a.inf_charges = False
            a.speed_mul = 1.
            a.hp = 2
            a.channel = None
            a.sk_on = False
            a.x, a.z = room.world['size'] / 2, room.world['size'] / 2
            a.vault_seq += 1

    async def attach(self, rid, layer, group):
        async with self._get_lock():
            room = self.rooms.get(rid)
            if room is None:
                room = Room(id=rid)
                room.rebuild_solids()
                self.rooms[rid] = room
            room.layer, room.group = layer, group
            room.empty_at = 0.
            self._wake(room)

    async def close_room(self, rid, reason='комната закрыта оператором'):
        async with self._get_lock():
            room = self.rooms.pop(rid, None)
            if not room:
                return False
            room.live = False
            if room.layer:
                for a in list(room.actors.values()):
                    if not a.chan:
                        continue
                    try:
                        await room.layer.send(a.chan, {'type': 'room_closed', 'reason': reason})
                    except Exception:
                        pass
            return True

    async def announce(self, rid, text, seconds=4.):
        """Плашка без авторства. Едет и снимком состояния, и мгновенной рассылкой."""
        text = str(text or '')[:220]
        if not text.strip():
            return 0
        try:
            seconds = max(1., min(20., float(seconds)))
        except (TypeError, ValueError):
            seconds = 4.
        async with self._get_lock():
            self._notice_seq += 1
            seq = self._notice_seq
            targets = [self.rooms[rid]] if rid and rid in self.rooms else list(self.rooms.values())
            n = 0
            for room in targets:
                room.notice = {'text': text, 'seconds': seconds, 'seq': seq, 'at': time.time()}
                room.version += 1
                n += 1
                await self._push(room)
        payload = {'type': 'announce', 'text': text, 'seconds': seconds, 'seq': seq}
        for room in targets:
            if room.layer is None:
                continue
            try:
                await room.layer.group_send(room.group, {'type': 'game_announce', 'data': payload})
            except Exception:
                pass
        return n

    async def set_stats(self, rid, pid, fps, rtt):
        async with self._get_lock():
            room = self.rooms.get(rid)
            if not room or pid not in room.actors:
                return
            a = room.actors[pid]
            try:
                a.fps = max(0, min(360, int(fps)))
            except (TypeError, ValueError):
                pass
            try:
                a.rtt = max(0, min(9999, int(rtt)))
            except (TypeError, ValueError):
                pass

    async def possess(self, rid, pid, slot):
        async with self._get_lock():
            room = self.rooms.get(rid)
            if not room or pid not in room.actors:
                return None, 'нет подключения'
            me = room.actors[pid]
            if not me.spectator:
                return None, 'вселение доступно наблюдателю'
            if slot is None or slot == '':
                me.possess = None
                me.hidden = True
                room.version += 1
                await self._push(room)
                return {'ok': True, 'slot': None}, None
            tgt = next((a for a in room.players() if a.slot == slot), None)
            if not tgt:
                return None, 'игрок не найден'
            other = self._holder(room, tgt.id)
            if other and other.id != me.id:
                return None, 'в этого игрока уже вселился оператор'
            me.possess = tgt.id
            me.hidden = True
            room.version += 1
            await self._push(room)
            return {'ok': True, 'slot': tgt.slot, 'nick': tgt.nick}, None

    async def set_map(self, rid, pid, world):
        async with self._get_lock():
            room = self.rooms.get(rid)
            if not room or room.host != pid or room.phase not in ('lobby', 'prep'):
                return
            from .maps import sanitise
            room.world = sanitise(world)
            room.rebuild_solids()
            if room.phase == 'prep':
                self._build_trial(room)
                self._place(room)
            room.version += 1
            await self._push(room)

    async def join(self, rid, pid, nick, chan):
        async with self._get_lock():
            room = self.rooms.get(rid)
            if room is None:
                room = Room(id=rid)
                room.rebuild_solids()
                self.rooms[rid] = room
            if room.phase == 'over':
                self._to_lobby(room)
            elif room.phase != 'lobby' and not [a for a in self._connected(room) if not a.spectator]:
                self._to_lobby(room)
            if room.phase != 'lobby':
                return None, 'Испытание идёт. Дождитесь итога или войдите наблюдателем.'
            if len(room.players()) >= MAX_P:
                return None, 'На болоте уже пятеро.'
            roster = load_roster()
            slot = room.next_slot
            room.next_slot += 1
            item = ('aptechka', 'instrumenty', 'fonar')[slot % 3]
            a = Actor(id=pid, nick=nick, chan=chan, slot=slot, item=item,
                      survivor=roster['survivors'][slot % len(roster['survivors'])]['id'],
                      charges=ITEMS[item]['charges'], seen=time.time())
            room.actors[pid] = a
            if room.host is None or room.host not in room.actors:
                room.host = pid
            room.empty_at = 0.
            self._wake(room)
            room.version += 1
            await self._push(room)
            return self._snap(room, pid), None

    async def observe(self, rid, pid, nick, chan):
        async with self._get_lock():
            room = self.rooms.get(rid)
            if room is None:
                room = Room(id=rid)
                room.rebuild_solids()
                self.rooms[rid] = room
            slot = room.next_slot
            room.next_slot += 1
            a = Actor(id=pid, nick=nick, chan=chan, slot=slot, team='spectator',
                      spectator=True, hidden=True, reveal=True, noclip=True, god=True,
                      inf_charges=True,
                      x=room.world['size'] / 2, z=room.world['size'] / 2, seen=time.time())
            room.actors[pid] = a
            room.empty_at = 0.
            self._wake(room)
            room.version += 1
            await self._push(room)
            return self._snap(room, pid), None

    async def rejoin(self, rid, pid, chan):
        async with self._get_lock():
            room = self.rooms.get(rid)
            if not room or pid not in room.actors:
                return None
            a = room.actors[pid]
            a.chan, a.seen = chan, time.time()
            if room.host not in room.actors:
                room.host = next((x.id for x in room.players()), pid)
            room.empty_at = 0.
            self._wake(room)
            room.version += 1
            await self._push(room)
            return self._snap(room, pid)

    async def detach(self, rid, pid):
        async with self._get_lock():
            room = self.rooms.get(rid)
            if room and pid in room.actors:
                room.actors[pid].chan = ''
                room.actors[pid].possess = None
                if not self._connected(room):
                    room.empty_at = time.time()

    async def touch(self, rid, pid):
        async with self._get_lock():
            room = self.rooms.get(rid)
            if room and pid in room.actors:
                room.actors[pid].seen = time.time()

    async def pick_killer(self, rid, pid, slot):
        async with self._get_lock():
            room = self.rooms.get(rid)
            if not room or room.host != pid or room.phase not in ('lobby', 'prep'):
                return
            ids = [a.id for a in room.players()]
            if not ids:
                return
            room.killer_pick = slot if isinstance(slot, int) and 0 <= slot < len(ids) else random.randrange(len(ids))
            if room.phase == 'prep':
                self._roles(room)
                self._place(room)
            room.version += 1
            await self._push(room)

    async def set_difficulty(self, rid, pid, value):
        async with self._get_lock():
            room = self.rooms.get(rid)
            if not room or room.host != pid or value not in DIFFICULTY or room.phase not in ('lobby', 'prep'):
                return
            room.difficulty = value
            room.version += 1
            await self._push(room)

    async def pick_item(self, rid, pid, item):
        async with self._get_lock():
            room = self.rooms.get(rid)
            _, a = self._effective(room, pid) if room else (None, None)
            if not a or room.phase != 'prep' or item not in ITEMS or a.team != 'survivor':
                return
            a.item, a.charges = item, ITEMS[item]['charges']
            room.version += 1
            await self._push(room)

    async def pick_survivor(self, rid, pid, sid):
        async with self._get_lock():
            room = self.rooms.get(rid)
            _, a = self._effective(room, pid) if room else (None, None)
            if not a or room.phase != 'prep' or a.team != 'survivor':
                return
            if any(s['id'] == sid for s in load_roster()['survivors']):
                a.survivor = sid
                room.version += 1
                await self._push(room)

    async def pick_monster(self, rid, pid, monster):
        async with self._get_lock():
            room = self.rooms.get(rid)
            _, a = self._effective(room, pid) if room else (None, None)
            if not a or room.phase != 'prep' or a.team != 'killer':
                return
            if any(k['id'] == monster for k in load_roster()['killers']):
                a.monster = monster
                a.veil = 'off'
                room.version += 1
                await self._push(room)

    def _roles(self, room):
        players = room.players()
        if not players:
            return
        ids = [a.id for a in players]
        pick = room.killer_pick if room.killer_pick is not None and room.killer_pick < len(ids) else random.randrange(len(ids))
        room.killer_pick, room.killer = pick, ids[pick]
        for a in players:
            a.team = 'killer' if a.id == room.killer else 'survivor'

    def _build_trial(self, room):
        W = room.world
        n = sum(1 for a in room.players() if a.team == 'survivor')
        spots = list(W['gens'])
        random.shuffle(spots)
        room.need_gens = max(1, min(n + 1, len(spots)))
        room.gens = [Gen(id=f'g{i}', x=spots[i]['x'], z=spots[i]['z']) for i in range(min(len(spots), n + 3))]
        room.gates = [Gate(x=g['x'], z=g['z']) for g in W['gates']]
        room.pallets = [Pallet(id=i, x=p['x'], z=p['z'], yaw=p['yaw']) for i, p in enumerate(W['pallets'])]
        room.lockers = [Locker(id=i, x=c['x'], z=c['z']) for i, c in enumerate(W['lockers'])]
        room.chests = [Chest(id=i, x=c['x'], z=c['z']) for i, c in enumerate(W['chests'])]
        room.totems = [Totem(id=i, x=c['x'], z=c['z']) for i, c in enumerate(W['totems'])]
        if room.totems:
            random.choice(room.totems).hexed = True
        room.traps, room.hatch = [], None
        room.rebuild_solids()

    def _place(self, room):
        W = room.world
        now = time.time()
        spawns = list(W['spawn_s'])
        for a in room.players():
            a.hp = 2
            a.dead = a.escaped = a.hooked = a.carried = False
            a.veil = 'off'
            a.escape_way = ''
            a.fixing = a.mending = a.using = False
            a.fix_id = a.mend_id = a.carrier = None
            a.gate_id = -1
            a.sk_on = False
            a.scratches = []
            a.wiggle = a.mend_progress = a.chase = 0.
            a.hook_stage = a.struggle_fails = a.hooks_done = 0
            a.stun_until = a.vault_until = 0.
            a.blind_until = a.caught_until = a.rush_until = 0.
            a.channel = None
            a.locker = -1
            a.carry_dir = ''
            a.swinging = a.swing_ready = a.sprint_until = a.swing_slow_until = 0.
            a.veil_ready = a.trap_ready = a.rush_ready = 0.
            a.burst_until = a.tired_until = 0.
            a.charges = ITEMS[a.item]['charges']
            a.last_input = 0.
            a.emote, a.emote_until = '', 0.
            a.moving, a.speed = False, 0.
            a.vault_seq += 1
            if a.team == 'killer':
                a.x, a.z = W['spawn_k']['x'], W['spawn_k']['z']
                a.yaw = math.pi
            else:
                sp = spawns.pop(0) if spawns else {'x': W['size'] / 2, 'z': 8}
                a.x, a.z = float(sp['x']), float(sp['z'])
                a.yaw = 0.
            a.x, a.z = self._free(room, a, a.x, a.z)

    async def start(self, rid, pid):
        async with self._get_lock():
            room = self.rooms.get(rid)
            if not room or room.host != pid or room.phase != 'lobby' or len(room.players()) < 2:
                return
            self._roles(room)
            self._build_trial(room)
            self._place(room)
            for a in room.players():
                a.bp = 0
            room.phase = 'prep'
            room.prep_end = time.time() + PREP
            room.began = time.time()
            room.over_at = 0.
            room.powered = False
            room.collapse_end = 0.
            room.hooks_total = room.escapes_total = room.taken_total = 0
            room.winner = None
            room.version += 1
            await self._push(room)

    async def rematch(self, rid, pid):
        async with self._get_lock():
            room = self.rooms.get(rid)
            if not room or room.host != pid or room.phase == 'lobby':
                return
            self._to_lobby(room)
            self._wake(room)
            room.version += 1
            await self._push(room)

    async def dev(self, rid, pid, action, value=None):
        async with self._get_lock():
            room = self.rooms.get(rid)
            if not room or pid not in room.actors:
                return
            _, me = self._effective(room, pid)
            if not me:
                return
            W = room.world
            now = time.time()
            k = room.actors.get(room.killer) if room.killer else None
            surv = [a for a in room.players() if a.team == 'survivor']

            def num(lo, hi, d):
                try:
                    return max(lo, min(hi, float(value)))
                except (TypeError, ValueError):
                    return d

            if action == 'noclip':
                me.noclip = not me.noclip
                me.vault_seq += 1
            elif action == 'god':
                me.god = not me.god
            elif action == 'reveal':
                me.reveal = not me.reveal
            elif action == 'inf_charges':
                me.inf_charges = not me.inf_charges
            elif action == 'speed':
                me.speed_mul = num(.25, 4., 1.)
            elif action == 'world_speed':
                room.world_speed = num(.2, 3., 1.)
            elif action == 'gen_speed':
                room.gen_speed = num(.2, 6., 1.)
            elif action == 'freeze':
                room.frozen = not room.frozen
            elif action == 'heal_self':
                me.hp, me.mend_progress, me.dying_at, me.dead = 2, 0., 0., False
            elif action == 'down_self':
                if me.team == 'survivor':
                    me.hp, me.dying_at, me.channel = 0, now, None
                    me.emote, me.emote_until = 'down', now + .6
            elif action == 'hook_self':
                if me.team == 'survivor' and W['hooks']:
                    hi = max(0, self._near_hook(room, me))
                    me.hooked, me.hook_id = True, hi
                    me.x, me.z = W['hooks'][hi]['x'], W['hooks'][hi]['z']
                    me.hook_stage, me.hook_at, me.hp = 0, now, 1
                    me.vault_seq += 1
            elif action == 'unhook_self':
                me.hooked, me.hook_id, me.hook_stage = False, -1, 0
                me.hp = max(1, me.hp)
                me.emote, me.emote_until = 'getup', now + .7
                me.x, me.z = self._free(room, me, me.x, me.z + 1.6)
                me.vault_seq += 1
            elif action == 'escape_self':
                if me.team == 'survivor':
                    me.escaped, me.escape_way = True, 'gate'
                    room.escapes_total += 1
                    me.bp += 5000
            elif action == 'charges':
                me.charges = ITEMS[me.item]['charges']
            elif action == 'cooldowns':
                me.swing_ready = me.veil_ready = me.trap_ready = me.rush_ready = 0.
                me.tired_until = me.stun_until = me.caught_until = me.blind_until = 0.
                me.veil = 'off'
            elif action == 'skill':
                self._skill_spawn(me, 'gen' if me.team == 'survivor' else 'wiggle', now)
            elif action == 'stun':
                me.stun_until = now + PAL_STUN
                me.emote, me.emote_until = 'stun', now + PAL_STUN
            elif action == 'veil':
                if me.team == 'killer':
                    me.veil = 'off' if me.veil != 'off' else 'on'
                    me.veil_at = now
            elif action == 'bp':
                me.bp += int(num(0, 50000, 5000))
            elif action == 'mori':
                if me.team == 'killer':
                    me.emote, me.emote_until = 'mori', now + 2.4
            elif action == 'tp_gen':
                g = next((g for g in room.gens if not g.done), None) or (room.gens[0] if room.gens else None)
                if g:
                    me.x, me.z = self._free(room, me, g.x + 2., g.z + 2.)
                    me.vault_seq += 1
            elif action == 'tp_hook':
                if W['hooks']:
                    h = W['hooks'][max(0, self._near_hook(room, me))]
                    me.x, me.z = self._free(room, me, h['x'] + 1.9, h['z'])
                    me.vault_seq += 1
            elif action == 'tp_gate':
                if room.gates:
                    g = min(room.gates, key=lambda g: math.hypot(g.x - me.x, g.z - me.z))
                    me.x, me.z = self._free(room, me, g.x + (3 if g.x < W['size'] / 2 else -3), g.z)
                    me.vault_seq += 1
            elif action == 'tp_pallet':
                if room.pallets:
                    p = min(room.pallets, key=lambda p: math.hypot(p.x - me.x, p.z - me.z))
                    me.x, me.z = self._free(room, me, p.x, p.z + 2.)
                    me.vault_seq += 1
            elif action == 'tp_killer':
                if k and k.id != me.id:
                    me.x, me.z = self._free(room, me, k.x + 2.4, k.z)
                    me.vault_seq += 1
            elif action == 'tp_hatch':
                if room.hatch:
                    me.x, me.z = self._free(room, me, room.hatch['x'] + 1.8, room.hatch['z'])
                    me.vault_seq += 1
            elif action == 'tp_player':
                tgt = next((a for a in room.actors.values() if a.slot == value), None)
                if tgt and tgt.id != me.id:
                    me.x, me.z = self._free(room, me, tgt.x + 2., tgt.z)
                    me.vault_seq += 1
            elif action == 'gen':
                g = next((g for g in room.gens if not g.done), None)
                if g:
                    g.pct, g.done = 100., True
                    await self._sfx(room, 'gen_done', g.x, g.z)
            elif action == 'repair_all':
                for g in room.gens:
                    g.pct, g.done, g.regressing = 100., True, False
            elif action == 'power':
                for g in room.gens:
                    g.pct, g.done = 100., True
                room.powered = True
                await self._sfx(room, 'powered', W['size'] / 2, W['size'] / 2)
            elif action == 'gates_open':
                room.powered = True
                for g in room.gates:
                    g.pct, g.open = GATE_T, True
                if not room.collapse_end:
                    room.collapse_end = now + COLLAPSE
            elif action == 'collapse_now':
                room.collapse_end = now + 8.
                await self._sfx(room, 'collapse', W['size'] / 2, W['size'] / 2)
            elif action == 'hatch':
                if W['hatches']:
                    spot = random.choice(W['hatches'])
                    room.hatch = {'x': spot['x'], 'z': spot['z']}
                    await self._sfx(room, 'hatch', spot['x'], spot['z'])
            elif action == 'hatch_here':
                room.hatch = {'x': me.x, 'z': me.z}
                await self._sfx(room, 'hatch', me.x, me.z)
            elif action == 'cleanse':
                for t in room.totems:
                    if t.hexed and not t.gone:
                        t.gone = True
                        await self._sfx(room, 'totem', t.x, t.z)
            elif action == 'hex_back':
                for t in room.totems:
                    if t.hexed:
                        t.gone = False
            elif action == 'pallets_down':
                for p in room.pallets:
                    if p.state == 'up':
                        p.state = 'down'
            elif action == 'pallets_up':
                for p in room.pallets:
                    p.state = 'up'
            elif action == 'break_all':
                for p in room.pallets:
                    p.state = 'gone'
            elif action == 'traps_here':
                if len(room.traps) < 10:
                    room.traps.append(Trap(id=room.trap_seq, x=me.x, z=me.z))
                    room.trap_seq += 1
            elif action == 'clear_traps':
                room.traps = []
            elif action == 'chests_reset':
                for c in room.chests:
                    c.opened = False
            elif action == 'heal_all':
                for a in surv:
                    if not a.dead:
                        a.hp, a.mend_progress = 2, 0.
            elif action == 'revive_all':
                for a in surv:
                    a.dead = a.escaped = a.hooked = a.carried = False
                    a.hp, a.dying_at, a.channel = 2, 0., None
                    a.emote, a.emote_until = 'getup', now + .7
                    a.x, a.z = self._free(room, a, a.x, a.z)
                    a.vault_seq += 1
                room.taken_total = 0
            elif action == 'down_all':
                for a in surv:
                    if not a.dead and not a.escaped and not a.god:
                        a.hp, a.dying_at, a.hooked, a.carried = 0, now, False, False
                        a.emote, a.emote_until = 'down', now + .6
            elif action == 'hook_all':
                for i, a in enumerate(surv):
                    if a.dead or a.escaped or not W['hooks']:
                        continue
                    hi = i % len(W['hooks'])
                    a.hooked, a.hook_id, a.carried = True, hi, False
                    a.hp, a.hook_stage, a.hook_at = 1, 0, now
                    a.x, a.z = W['hooks'][hi]['x'], W['hooks'][hi]['z']
                    a.vault_seq += 1
            elif action == 'unhook_all':
                for a in surv:
                    if a.hooked:
                        a.hooked, a.hook_id, a.hook_stage = False, -1, 0
                        a.emote, a.emote_until = 'getup', now + .7
                        a.x, a.z = self._free(room, a, a.x, a.z + 1.6)
                        a.vault_seq += 1
            elif action == 'kill_all':
                for a in list(surv):
                    if not a.dead and not a.escaped:
                        a.god = False
                        self._take(room, a, now)
            elif action == 'blind_killer':
                if k:
                    k.blind_until = now + 6.
            elif action == 'stun_killer':
                if k:
                    k.stun_until = now + 5.
                    k.emote, k.emote_until = 'stun', now + 5.
            elif action == 'force_win':
                if room.phase == 'trial':
                    room.phase, room.winner = 'over', ('killer' if value == 'killer' else 'survivors')
                    room.over_at = now
            elif action == 'restart':
                self._to_lobby(room)
                self._wake(room)
            elif action == 'prep_skip':
                if room.phase == 'prep':
                    room.prep_end = now
            elif action == 'prep_extend':
                if room.phase == 'prep':
                    room.prep_end = now + 60.
            elif action == 'prop_here':
                model = str(value or 'crate')[:48]
                W.setdefault('props', []).append(
                    {'model': model, 'x': round(me.x, 2), 'z': round(me.z, 2),
                     'yaw': round(math.degrees(me.yaw), 1), 'scale': 1., 'solid': False, 'r': .6})
                room.rebuild_solids()
            elif action == 'clear_props':
                W['props'] = []
                room.rebuild_solids()
            room.version += 1
            await self._push(room)

    async def apply_input(self, rid, pid, inp):
        async with self._get_lock():
            room = self.rooms.get(rid)
            if not room or pid not in room.actors or not isinstance(inp, dict):
                return
            src, a = self._effective(room, pid)
            if not a:
                return
            if a.id != src.id and self._holder(room, a.id) is not src:
                return
            if a.id == src.id and self._holder(room, a.id):
                return
            now = time.time()
            src.seen = now
            if room.phase not in ('prep', 'trial'):
                return
            yaw = inp.get('yaw')
            if isinstance(yaw, (int, float)) and math.isfinite(yaw):
                a.yaw = float(yaw)
            if a.spectator:
                dx, dz = inp.get('dx', 0), inp.get('dz', 0)
                if not isinstance(dx, (int, float)) or not isinstance(dz, (int, float)):
                    dx = dz = 0
                dt = min(.2, max(0., now - a.last_input)) if a.last_input else TICK
                a.last_input = now
                sp = 16. * dt
                a.x = max(.6, min(room.world['size'] - .6, a.x + max(-1., min(1., dx)) * sp))
                a.z = max(.6, min(room.world['size'] - .6, a.z + max(-1., min(1., dz)) * sp))
                room.version += 1
                return
            if a.dead or a.escaped or a.hooked or a.carried:
                a.moving, a.speed, a.carry_dir = False, 0., ''
                return
            if 'running' in inp:
                a.running = bool(inp['running'])
            if 'crouching' in inp:
                a.crouching = bool(inp['crouching'])
            if a.team == 'survivor' and a.running and not a.was_running and now >= a.tired_until and a.hp > 0:
                a.burst_until = now + 3.
                a.tired_until = now + 40.
            a.was_running = a.running
            frozen = (room.frozen or now < a.stun_until or now < a.vault_until
                      or now < a.caught_until or now < a.rush_until or a.locker >= 0)
            dx, dz = inp.get('dx', 0), inp.get('dz', 0)
            if not isinstance(dx, (int, float)) or not isinstance(dz, (int, float)):
                dx = dz = 0
            dx, dz = max(-1., min(1., float(dx))), max(-1., min(1., float(dz)))
            mag = math.hypot(dx, dz)
            if mag > 1:
                dx, dz = dx / mag, dz / mag
            dt = min(.2, max(0., now - a.last_input)) if a.last_input else TICK
            a.last_input = now
            px, pz = a.x, a.z
            if not frozen:
                v = self._speed(room, a, now)
                tx, tz = a.x + dx * v * dt, a.z + dz * v * dt
                nx, nz = (tx, tz) if a.noclip else self._slide(room, a, tx, tz)
                lo, hi = (NOCLIP_EDGE, room.world['size'] - NOCLIP_EDGE) if a.noclip else (EDGE, room.world['size'] - EDGE)
                a.x = max(lo, min(hi, nx))
                a.z = max(lo, min(hi, nz))
            travelled = math.hypot(a.x - px, a.z - pz)
            a.speed = travelled / dt if dt > 1e-4 else 0.
            a.moving = a.speed > MOVE_EPS
            a.carry_dir = ''
            if a.moving and mag > .05:
                fwd = dx * math.sin(a.yaw) + dz * math.cos(a.yaw)
                side = dx * math.cos(a.yaw) - dz * math.sin(a.yaw)
                if fwd < -.45:
                    a.carry_dir = 'bk'
                elif abs(side) > .55:
                    a.carry_dir = 'l' if side < 0 else 'r'
            if a.team == 'survivor' and a.running and a.hp > 0 and a.moving and not frozen:
                a.scratches.append((round(a.x, 2), round(a.z, 2), now))
            if a.scratches:
                a.scratches = [s for s in a.scratches if now - s[2] < SCRATCH_T]
            act = inp.get('action')
            if act in ('swing', 'lunge') and a.team == 'killer' and not frozen:
                await self._swing(room, a, now, act == 'lunge')
            elif act == 'interact' and not (now < a.stun_until or now < a.caught_until):
                await self._interact(room, a, now)
            elif act == 'power' and a.team == 'killer' and not frozen:
                await self._power(room, a, now)
            elif act == 'release':
                self._drop_hold(a)
            a.using = bool(inp.get('item')) and a.team == 'survivor' and (a.inf_charges or a.charges > 0) and not frozen
            if a.using and a.item == 'fonar':
                k = room.actors.get(room.killer) if room.killer else None
                if k and k.veil == 'off':
                    vx, vz = k.x - a.x, k.z - a.z
                    if math.hypot(vx, vz) < 12:
                        off = (math.atan2(vx, vz) - a.yaw + math.pi) % TAU - math.pi
                        if abs(off) < .45:
                            k.blind_until = now + BLIND_T
                            if not a.inf_charges:
                                a.charges = max(0., a.charges - TICK * 2)
            if a.team == 'survivor' and a.hp > 0 and inp.get('hold') and not frozen:
                g = self._near_gen(room, a)
                if g:
                    if not a.fixing:
                        a.sk_next = now + random.uniform(2.5, 6.)
                    a.fixing, a.fix_id = True, g.id
                    a.mending, a.mend_id, a.gate_id = False, None, -1
                else:
                    a.fixing, a.fix_id = False, None
                    ally = self._near_mendable(room, a)
                    if ally:
                        a.mending, a.mend_id, a.gate_id = True, ally.id, -1
                    else:
                        a.mending, a.mend_id = False, None
                        a.gate_id = self._near_gate(room, a) if room.powered else -1
            elif not inp.get('hold'):
                self._drop_hold(a)
            room.version += 1

    def _drop_hold(self, a):
        a.fixing, a.fix_id = False, None
        a.mending, a.mend_id = False, None
        a.gate_id = -1

    def _bl(self, a):
        t = a.chase
        return .45 if t > BL_STEPS[2] else .3 if t > BL_STEPS[1] else .15 if t > BL_STEPS[0] else 0.

    def _speed(self, room, a, now):
        if a.team == 'killer':
            m = DIFFICULTY[room.difficulty]['killer'] * a.speed_mul * room.world_speed
            if now < a.blind_until:
                base = K_BASE * .45
            elif a.veil == 'on':
                base = VEIL_V
            elif a.veil == 'entering':
                base = K_BASE * 1.08
            elif a.veil == 'exiting':
                base = K_BASE * .45
            elif any(s.carried and s.carrier == a.id for s in room.actors.values()):
                base = K_CARRY * 1.12
            else:
                base = K_BASE + self._bl(a)
            if now < a.swing_slow_until:
                base *= SWING_SLOW
            return base * m
        base = S_CRAWL if a.hp == 0 else (
            HIT_V if (a.running and now < a.sprint_until) else
            S_RUN * 1.5 if (a.running and now < a.burst_until) else
            S_CROUCH if a.crouching else
            S_RUN if a.running else S_WALK)
        return base * a.speed_mul * room.world_speed

    async def _swing(self, room, a, now, lunge):
        if now < a.swing_ready or a.veil != 'off':
            return
        carrying = any(s.carried and s.carrier == a.id for s in room.actors.values())
        if carrying:
            a.emote, a.emote_until = 'carry_attack', now + .5
            a.swing_ready = now + CD_MISS
            await self._sfx(room, 'whiff', a.x, a.z)
            await self._push(room)
            return
        a.swinging = now + .32
        a.swing_slow_until = now + SWING_SLOW_T
        a.lunging = lunge
        reach = LUNGE_R if lunge else SWING_R
        landed = False
        if lunge:
            tx, tz = a.x + math.sin(a.yaw) * LUNGE_DASH, a.z + math.cos(a.yaw) * LUNGE_DASH
            nx, nz = (tx, tz) if a.noclip else self._slide(room, a, tx, tz)
            a.x, a.z = max(EDGE, min(room.world['size'] - EDGE, nx)), max(EDGE, min(room.world['size'] - EDGE, nz))
            a.vault_seq += 1
        for pid, s in room.actors.items():
            if pid == a.id or s.team != 'survivor':
                continue
            if s.dead or s.escaped or s.hooked or s.carried or s.locker >= 0:
                continue
            vx, vz = s.x - a.x, s.z - a.z
            if math.hypot(vx, vz) > reach:
                continue
            off = (math.atan2(vx, vz) - a.yaw + math.pi) % TAU - math.pi
            if abs(off) > CONE:
                continue
            self._hurt(room, s, now)
            a.bp += 500 if s.hp else 750
            landed = True
            await self._sfx(room, 'cry', s.x, s.z)
            await self._sfx(room, 'hit' if s.hp else 'down', s.x, s.z)
            break
        a.emote = ('lunge' if lunge else 'attack') if landed else 'attack_miss'
        a.emote_until = now + (.5 if landed else .62)
        a.swing_ready = now + (CD_HIT if landed else CD_MISS)
        if not landed:
            await self._sfx(room, 'whiff', a.x, a.z)
        await self._push(room)

    def _hurt(self, room, s, now):
        if s.god:
            s.emote, s.emote_until = 'hit', now + .3
            return
        if s.hp == 2:
            s.hp = 1
        elif s.hp == 1:
            s.hp = 0
            s.dying_at = now
        s.sprint_until = now + HIT_T
        s.fixing, s.fix_id = False, None
        s.mending, s.mend_id = False, None
        s.channel = None
        s.emote, s.emote_until = 'hit' if s.hp else 'down', now + .6

    async def _power(self, room, a, now):
        power = next((k['power'] for k in load_roster()['killers'] if k['id'] == a.monster), 'veil')
        if power == 'veil':
            if a.veil == 'off' and now >= a.veil_ready:
                a.veil, a.veil_at = 'entering', now
                a.emote, a.emote_until = 'veil_enter', now + VEIL_ENTER
                await self._sfx(room, 'veil_on', a.x, a.z)
            elif a.veil in ('on', 'entering'):
                a.veil, a.veil_at = 'exiting', now
                a.emote, a.emote_until = 'veil_exit', now + VEIL_EXIT
                await self._sfx(room, 'veil_off', a.x, a.z)
        elif power == 'traps':
            if now >= a.trap_ready and len(room.traps) < TRAP_MAX:
                tx, tz = self._free(room, a, a.x + math.sin(a.yaw) * 1.3, a.z + math.cos(a.yaw) * 1.3)
                room.traps.append(Trap(id=room.trap_seq, x=tx, z=tz))
                room.trap_seq += 1
                a.trap_ready = now + TRAP_CD
                a.emote, a.emote_until = 'drop', now + .6
                await self._sfx(room, 'trap_set', a.x, a.z)
        elif power == 'rush':
            if now >= a.rush_ready:
                a.rush_until = now + RUSH_T
                a.rush_dir = (math.sin(a.yaw), math.cos(a.yaw))
                a.rush_ready = now + RUSH_CD
                a.veil = 'off'
                a.emote, a.emote_until = 'lunge', now + .6
                await self._sfx(room, 'rush', a.x, a.z)

    async def _interact(self, room, a, now):
        W = room.world
        a.emote, a.emote_until = 'interact', now + .4
        if a.locker >= 0:
            lk = next((l for l in room.lockers if l.id == a.locker), None)
            if lk:
                lk.who = None
                a.x, a.z = self._free(room, a, lk.x, lk.z + 1.7)
                a.vault_seq += 1
            a.locker = -1
            await self._sfx(room, 'locker', a.x, a.z)
            return
        if a.team == 'killer':
            held = next((s for s in room.actors.values() if s.carried and s.carrier == a.id), None)
            if held:
                hi = self._near_hook(room, a)
                if hi >= 0:
                    held.carried, held.carrier = False, None
                    held.hooked, held.hook_id = True, hi
                    held.x, held.z = W['hooks'][hi]['x'], W['hooks'][hi]['z']
                    held.hook_stage, held.hook_at = 0, now
                    held.struggle_fails, held.wiggle = 0, 0.
                    held.sk_on = False
                    held.vault_seq += 1
                    a.hooks_done += 1
                    a.bp += 500
                    a.emote, a.emote_until = 'drop', now + .7
                    room.hooks_total += 1
                    await self._sfx(room, 'hook', held.x, held.z)
                return
            lk = self._near_locker(room, a)
            if lk:
                lk.opened = now
                a.emote, a.emote_until = 'locker_grab', now + .6
                if lk.who and lk.who in room.actors:
                    s = room.actors[lk.who]
                    lk.who = None
                    s.locker = -1
                    s.carried, s.carrier = True, a.id
                    s.wiggle, s.sk_next = 0., now + 1.5
                    a.bp += 400
                    await self._sfx(room, 'locker_grab', s.x, s.z)
                else:
                    await self._sfx(room, 'locker', lk.x, lk.z)
                return
            tr = self._near_trap(room, a)
            if tr:
                room.traps = [t for t in room.traps if t.id != tr.id]
                a.emote, a.emote_until = 'pickup', now + .5
                await self._sfx(room, 'trap_take', a.x, a.z)
                return
            fallen = next((s for s in room.players()
                           if s.team == 'survivor' and s.hp == 0 and not s.dead and not s.hooked
                           and not s.carried and not s.escaped and s.locker < 0
                           and math.hypot(s.x - a.x, s.z - a.z) < 2.6), None)
            if fallen:
                fallen.carried, fallen.carrier = True, a.id
                fallen.fixing = fallen.mending = False
                fallen.channel = None
                fallen.wiggle, fallen.sk_next = 0., now + 1.5
                a.emote, a.emote_until = 'pickup', now + .7
                await self._sfx(room, 'lift', a.x, a.z)
                return
            pl = self._near_pallet(room, a, 'down')
            if pl:
                a.channel = {'kind': 'break', 'at': now, 'dur': PAL_BREAK}
                a.emote, a.emote_until = 'break', now + PAL_BREAK
                asyncio.create_task(self._later(room.id, a.id, 'break', pl.id, now + PAL_BREAK))
                await self._sfx(room, 'break_start', a.x, a.z)
                return
            w = self._near_window(room, a)
            if w:
                await self._vault(room, a, now, w, VAULT_K)
                return
            g = self._near_gen(room, a)
            if g and not g.done and g.pct > 0:
                g.pct = max(0., g.pct - 5.)
                g.regressing = True
                a.bp += 100
                a.emote, a.emote_until = 'damage_gen', now + .7
                await self._sfx(room, 'kick', g.x, g.z)
            return
        if room.hatch and math.hypot(a.x - room.hatch['x'], a.z - room.hatch['z']) < 2.4:
            a.escaped, a.escape_way = True, 'hatch'
            a.bp += 5000
            a.emote, a.emote_until = 'close_hatch', now + .8
            room.escapes_total += 1
            await self._sfx(room, 'escape', a.x, a.z)
            return
        hooked = next((s for s in room.players()
                       if s.team == 'survivor' and s.hooked and not s.dead
                       and math.hypot(s.x - a.x, s.z - a.z) < 2.6), None)
        if hooked:
            hooked.hooked, hooked.hook_id = False, -1
            hooked.hp = 1
            hooked.hook_stage, hooked.struggle_fails = 0, 0
            hooked.sk_on = False
            hooked.sprint_until = now + HIT_T
            hooked.emote, hooked.emote_until = 'getup', now + .7
            hooked.x, hooked.z = self._free(room, hooked, hooked.x, hooked.z + 1.6)
            hooked.vault_seq += 1
            a.bp += 750
            await self._sfx(room, 'unhook', hooked.x, hooked.z)
            return
        tr = self._near_trap(room, a)
        if tr:
            a.channel = {'kind': 'disarm', 'at': now, 'dur': DISARM_T}
            asyncio.create_task(self._later(room.id, a.id, 'disarm', tr.id, now + DISARM_T))
            return
        pl = self._near_pallet(room, a, 'up')
        if pl:
            pl.state = 'down'
            a.emote, a.emote_until = 'drop', now + .5
            k = room.actors.get(room.killer) if room.killer else None
            if k and math.hypot(k.x - pl.x, k.z - pl.z) < 2.5:
                k.stun_until = now + PAL_STUN
                k.channel = None
                k.rush_until = 0.
                k.emote, k.emote_until = 'stun', now + PAL_STUN
                a.bp += 500
                await self._sfx(room, 'stun', k.x, k.z)
            await self._sfx(room, 'pallet', pl.x, pl.z)
            return
        pl = self._near_pallet(room, a, 'down')
        if pl:
            await self._vault(room, a, now,
                              {'x': pl.x, 'z': pl.z,
                               'nx': math.cos(math.radians(pl.yaw)), 'nz': math.sin(math.radians(pl.yaw))},
                              VAULT_S, loud=True)
            return
        w = self._near_window(room, a)
        if w:
            await self._vault(room, a, now, w, VAULT_S, loud=True)
            return
        ch = self._near_chest(room, a)
        if ch:
            a.channel = {'kind': 'chest', 'at': now, 'dur': CHEST_T}
            a.emote, a.emote_until = 'pickup', now + CHEST_T
            asyncio.create_task(self._later(room.id, a.id, 'chest', ch.id, now + CHEST_T))
            return
        tt = self._near_totem(room, a)
        if tt:
            a.channel = {'kind': 'totem', 'at': now, 'dur': TOTEM_T}
            asyncio.create_task(self._later(room.id, a.id, 'totem', tt.id, now + TOTEM_T))
            if tt.hexed and room.killer:
                await self._sfx_to(room, room.killer, 'noise', tt.x, tt.z)
            return
        lk = self._near_locker(room, a)
        if lk and lk.who is None and a.hp > 0:
            lk.who = a.id
            a.locker = lk.id
            a.x, a.z = lk.x, lk.z
            a.vault_seq += 1
            a.fixing = a.mending = False
            a.channel = None
            await self._sfx(room, 'locker', lk.x, lk.z)

    def _free(self, room, a, x, z):
        S = room.world['size']
        lo, hi = (NOCLIP_EDGE, S - NOCLIP_EDGE) if a.noclip else (EDGE, S - EDGE)
        x = max(lo, min(hi, x))
        z = max(lo, min(hi, z))
        if a.noclip or not self._blocked(room, a, x, z):
            return (x, z)
        for r in (.4, .8, 1.2, 1.7, 2.2, 2.8, 3.4, 4.2, 5.):
            for i in range(24):
                ang = i / 24 * TAU
                nx, nz = x + math.cos(ang) * r, z + math.sin(ang) * r
                if EDGE <= nx <= S - EDGE and EDGE <= nz <= S - EDGE and not self._blocked(room, a, nx, nz):
                    return (nx, nz)
        return (x, z)

    def _rects(self, room, a):
        rects = list(room.world['walls']) + list(room._solids)
        if a.team == 'killer':
            for pl in room.pallets:
                if pl.state == 'down':
                    if pl.yaw % 180 == 0:
                        rects.append({'x': pl.x - 1.3, 'z': pl.z - .3, 'w': 2.6, 'h': .6})
                    else:
                        rects.append({'x': pl.x - .3, 'z': pl.z - 1.3, 'w': .6, 'h': 2.6})
        return rects

    def _blocked(self, room, a, x, z):
        r = BODY_R + .05
        for w in self._rects(room, a):
            cx = max(w['x'], min(x, w['x'] + w['w']))
            cz = max(w['z'], min(z, w['z'] + w['h']))
            if (x - cx) ** 2 + (z - cz) ** 2 < r * r:
                return True
        return False

    def _slide(self, room, a, nx, nz):
        if a.noclip:
            return nx, nz
        r = BODY_R
        rects = self._rects(room, a)
        x, z = nx, nz
        for _ in range(4):
            hit = False
            for w in rects:
                x0, z0 = w['x'], w['z']
                x1, z1 = x0 + w['w'], z0 + w['h']
                cx = max(x0, min(x, x1))
                cz = max(z0, min(z, z1))
                dx, dz = x - cx, z - cz
                d2 = dx * dx + dz * dz
                if d2 >= r * r:
                    continue
                hit = True
                if d2 > 1e-8:
                    d = math.sqrt(d2)
                    push = r - d + 1e-4
                    x += dx / d * push
                    z += dz / d * push
                else:
                    left, right = x - x0, x1 - x
                    top, bottom = z - z0, z1 - z
                    m = min(left, right, top, bottom)
                    if m == left:
                        x = x0 - r - 1e-4
                    elif m == right:
                        x = x1 + r + 1e-4
                    elif m == top:
                        z = z0 - r - 1e-4
                    else:
                        z = z1 + r + 1e-4
            if not hit:
                break
        return x, z

    async def _vault(self, room, a, now, w, dur, loud=False):
        nx, nz = w['nx'], w['nz']
        pa = (w['x'] + nx * 2.5, w['z'] + nz * 2.5)
        pb = (w['x'] - nx * 2.5, w['z'] - nz * 2.5)
        target = pa if math.hypot(a.x - pa[0], a.z - pa[1]) > math.hypot(a.x - pb[0], a.z - pb[1]) else pb
        a.x, a.z = self._free(room, a, target[0], target[1])
        a.vault_seq += 1
        a.vault_until = now + dur
        a.emote, a.emote_until = 'vault', now + dur + .18
        a.channel = None
        await self._sfx(room, 'vault', a.x, a.z)
        if loud and room.killer:
            await self._sfx_to(room, room.killer, 'noise', w['x'], w['z'])
        await self._push(room)

    async def _later(self, rid, pid, kind, target, when):
        await asyncio.sleep(max(0., when - time.time()))
        async with self._get_lock():
            room = self.rooms.get(rid)
            if not room or pid not in room.actors:
                return
            a = room.actors[pid]
            a.channel = None
            if a.dead or time.time() < a.stun_until:
                return
            if kind == 'break':
                pl = next((p for p in room.pallets if p.id == target), None)
                if pl and pl.state == 'down' and math.hypot(a.x - pl.x, a.z - pl.z) < 3.4:
                    pl.state = 'gone'
                    a.bp += 100
                    await self._sfx(room, 'break', pl.x, pl.z)
            elif kind == 'disarm':
                tr = next((t for t in room.traps if t.id == target), None)
                if tr and math.hypot(a.x - tr.x, a.z - tr.z) < 2.8:
                    room.traps = [t for t in room.traps if t.id != target]
                    a.bp += 250
                    await self._sfx(room, 'trap_off', tr.x, tr.z)
            elif kind == 'chest':
                ch = next((c for c in room.chests if c.id == target), None)
                if ch and not ch.opened and math.hypot(a.x - ch.x, a.z - ch.z) < 3.:
                    ch.opened = True
                    if a.charges < ITEMS[a.item]['charges'] * .5:
                        a.charges = ITEMS[a.item]['charges']
                    else:
                        new = random.choice([k for k in ITEMS if k != a.item])
                        a.item, a.charges = new, ITEMS[new]['charges']
                    a.bp += 300
                    await self._sfx(room, 'chest', ch.x, ch.z)
            elif kind == 'totem':
                tt = next((t for t in room.totems if t.id == target), None)
                if tt and not tt.gone and math.hypot(a.x - tt.x, a.z - tt.z) < 3.:
                    tt.gone = True
                    a.bp += 1500 if tt.hexed else 400
                    await self._sfx(room, 'totem', tt.x, tt.z)
            room.version += 1
            await self._push(room)

    async def skill_verdict(self, rid, pid, result):
        async with self._get_lock():
            room = self.rooms.get(rid)
            _, a = self._effective(room, pid) if room else (None, None)
            if not a or result not in ('great', 'good', 'fail') or not a.sk_on:
                return
            self._skill_apply(room, a, result, time.time())
            room.version += 1
            await self._push(room)

    def _skill_spawn(self, a, kind, now):
        start = random.uniform(0, TAU)
        a.sk_on, a.sk_kind = True, kind
        a.sk_at = now
        a.sk_good = (start, start + GOOD_W)
        a.sk_great = (start + GOOD_W / 2 - GREAT_W / 2, start + GOOD_W / 2 + GREAT_W / 2)
        a.sk_result = ''
        a.sk_seq += 1

    def _skill_apply(self, room, a, res, now):
        a.sk_on, a.sk_result = False, res
        a.sk_next = now + random.uniform(3.5, 7.)
        kind, a.sk_kind = a.sk_kind, ''
        if kind == 'gen':
            g = next((g for g in room.gens if g.id == a.fix_id), None)
            if res == 'fail':
                if g:
                    g.pct = max(0., g.pct - 8.)
                    g.stall_until = now + GEN_STALL
                asyncio.create_task(self._sfx(room, 'skill_fail', a.x, a.z))
                if room.killer:
                    asyncio.create_task(self._sfx_to(room, room.killer, 'noise', a.x, a.z))
            else:
                if g and res == 'great':
                    g.pct = min(100., g.pct + 2.)
                    a.bp += 150
                asyncio.create_task(self._sfx(room, 'skill_ok', a.x, a.z))
        elif kind == 'struggle':
            if res == 'fail':
                a.struggle_fails += 1
                a.hook_at -= 20.
                if a.struggle_fails >= 3:
                    self._take(room, a, now)
            else:
                a.struggle_fails = 0
        elif kind == 'wiggle':
            if res == 'fail':
                a.wiggle_pause = now + WIGGLE_PAUSE
            else:
                a.wiggle += 1.2

    def _take(self, room, a, now):
        if a.god:
            return
        a.dead, a.hooked, a.carried = True, False, False
        a.sk_on = False
        a.channel = None
        a.moving, a.speed = False, 0.
        a.emote, a.emote_until = 'death', now + 1.2
        if a.locker >= 0:
            lk = next((l for l in room.lockers if l.id == a.locker), None)
            if lk:
                lk.who = None
            a.locker = -1
        if a.team == 'survivor':
            room.taken_total += 1
            k = room.actors.get(room.killer) if room.killer else None
            if k:
                k.bp += 1000
        asyncio.create_task(self._sfx(room, 'taken', a.x, a.z))

    def _near_gen(self, room, a):
        best, bd = None, 2.8
        for g in room.gens:
            if g.done:
                continue
            d = math.hypot(a.x - g.x, a.z - g.z)
            if d < bd:
                bd, best = d, g
        return best

    def _near_mendable(self, room, a):
        best, bd = None, 2.3
        for s in room.players():
            if s.id == a.id or s.team != 'survivor' or s.hp >= 2:
                continue
            if s.dead or s.hooked or s.carried or s.escaped or s.locker >= 0:
                continue
            d = math.hypot(a.x - s.x, a.z - s.z)
            if d < bd:
                bd, best = d, s
        return best

    def _near_hook(self, room, a):
        best, bd = -1, 3.
        for i, h in enumerate(room.world['hooks']):
            d = math.hypot(a.x - h['x'], a.z - h['z'])
            if d < bd:
                bd, best = d, i
        return best

    def _near_gate(self, room, a):
        for i, g in enumerate(room.gates):
            if math.hypot(a.x - g.x, a.z - g.z) < 3.5:
                return i
        return -1

    def _near_pallet(self, room, a, state):
        best, bd = None, 2.2
        for p in room.pallets:
            if p.state != state:
                continue
            d = math.hypot(a.x - p.x, a.z - p.z)
            if d < bd:
                bd, best = d, p
        return best

    def _near_window(self, room, a):
        best, bd = None, 2.2
        for w in room.world['windows']:
            d = math.hypot(a.x - w['x'], a.z - w['z'])
            if d < bd:
                bd, best = d, w
        return best

    def _near_trap(self, room, a):
        best, bd = None, 1.9
        for t in room.traps:
            d = math.hypot(a.x - t.x, a.z - t.z)
            if d < bd:
                bd, best = d, t
        return best

    def _near_locker(self, room, a):
        best, bd = None, 2.
        for l in room.lockers:
            d = math.hypot(a.x - l.x, a.z - l.z)
            if d < bd:
                bd, best = d, l
        return best

    def _near_chest(self, room, a):
        best, bd = None, 2.3
        for c in room.chests:
            if c.opened:
                continue
            d = math.hypot(a.x - c.x, a.z - c.z)
            if d < bd:
                bd, best = d, c
        return best

    def _near_totem(self, room, a):
        best, bd = None, 2.3
        for t in room.totems:
            if t.gone:
                continue
            d = math.hypot(a.x - t.x, a.z - t.z)
            if d < bd:
                bd, best = d, t
        return best

    async def _sfx(self, room, name, x, z):
        if room is None or room.layer is None:
            return
        try:
            await room.layer.group_send(room.group, {
                'type': 'game_sound',
                'data': {'type': 'sound', 'sound': name, 'x': x, 'z': z, 't': time.time()}})
        except Exception:
            pass

    async def _sfx_to(self, room, pid, name, x, z):
        a = room.actors.get(pid)
        if not a or not a.chan or room.layer is None:
            return
        try:
            await room.layer.send(a.chan, {
                'type': 'game_sound',
                'data': {'type': 'sound', 'sound': name, 'x': x, 'z': z, 't': time.time()}})
        except Exception:
            pass

    async def _push(self, room):
        if room.layer is None:
            return
        for pid, a in list(room.actors.items()):
            if not a.chan:
                continue
            try:
                await room.layer.send(a.chan, {
                    'type': 'game_state',
                    'data': {'type': 'state', 'snapshot': self._snap(room, pid)}})
            except Exception:
                pass

    async def _loop(self, rid):
        while True:
            room = self.rooms.get(rid)
            if room is None or not room.live:
                return
            async with self._get_lock():
                try:
                    await self._tick(room)
                except Exception:
                    traceback.print_exc()
            await asyncio.sleep(TICK)

    async def _tick(self, room):
        now = time.time()
        room.tick += 1
        for pid in [pid for pid, a in room.actors.items() if now - a.seen > AFK]:
            lk = next((l for l in room.lockers if l.who == pid), None)
            if lk:
                lk.who = None
            del room.actors[pid]
        if not self._connected(room):
            if not room.empty_at:
                room.empty_at = now
            if now - room.empty_at > ORPHAN_TTL:
                room.live = False
                self.rooms.pop(room.id, None)
                return
        else:
            room.empty_at = 0.
        if not room.actors:
            room.live = False
            self.rooms.pop(room.id, None)
            return
        if room.host not in room.actors:
            room.host = next((a.id for a in room.players()), next(iter(room.actors)))
        if room.notice and now - room.notice['at'] > room.notice['seconds'] + 4:
            room.notice = None
        for a in room.actors.values():
            if now - a.last_input > .28:
                a.moving, a.speed, a.carry_dir = False, 0., ''
            if a.veil == 'entering' and now - a.veil_at >= VEIL_ENTER:
                a.veil, a.veil_at = 'on', now
            elif a.veil == 'exiting' and now - a.veil_at >= VEIL_EXIT:
                a.veil, a.veil_at = 'off', now
                a.veil_ready = now + VEIL_CD
        if room.phase in ('prep', 'trial') and room.killer and room.killer not in room.actors:
            room.phase, room.winner = 'over', 'survivors'
            room.over_at = now
        if room.phase == 'prep' and now >= room.prep_end:
            room.phase = 'trial'
            await self._sfx(room, 'trial_begin', room.world['size'] / 2, room.world['size'] / 2)
        if room.phase == 'trial' and not room.frozen:
            await self._trial(room, now)
        if room.phase == 'over' and room.over_at and now - room.over_at > OVER_TTL:
            self._to_lobby(room)
            self._wake(room)
        room.version += 1
        if room.tick % 2 == 0:
            await self._push(room)

    async def _trial(self, room, now):
        W = room.world
        diff = DIFFICULTY[room.difficulty]
        k = room.actors.get(room.killer) if room.killer else None
        if k and not k.dead:
            if k.veil == 'off':
                close = any(s.team == 'survivor' and not s.dead and not s.escaped and not s.hooked
                            and not s.carried and s.locker < 0
                            and math.hypot(s.x - k.x, s.z - k.z) < BL_R for s in room.players())
                hauling = any(s.carried and s.carrier == k.id for s in room.actors.values())
                k.chase = k.chase + TICK if (close and not hauling) else max(0., k.chase - TICK * 2)
            else:
                k.chase = max(0., k.chase - TICK * 2)
            if now < k.rush_until:
                step = RUSH_V * TICK * k.speed_mul * room.world_speed
                tx, tz = k.x + k.rush_dir[0] * step, k.z + k.rush_dir[1] * step
                nx, nz = (tx, tz) if k.noclip else self._slide(room, k, tx, tz)
                moved = math.hypot(nx - k.x, nz - k.z)
                k.x, k.z = max(EDGE, min(W['size'] - EDGE, nx)), max(EDGE, min(W['size'] - EDGE, nz))
                k.speed = moved / TICK
                k.moving = k.speed > MOVE_EPS
                for pl in room.pallets:
                    if pl.state == 'down' and math.hypot(k.x - pl.x, k.z - pl.z) < 1.8:
                        pl.state = 'gone'
                        asyncio.create_task(self._sfx(room, 'break', pl.x, pl.z))
                for s in room.players():
                    if s.team == 'survivor' and not s.dead and not s.hooked and not s.carried and not s.escaped and s.locker < 0:
                        if math.hypot(s.x - k.x, s.z - k.z) < 1.8:
                            if not s.god:
                                s.hp, s.dying_at = 0, now
                                s.emote, s.emote_until = 'down', now + .6
                            s.sprint_until, s.channel = 0., None
                            k.rush_until = 0.
                            k.bp += 750
                            asyncio.create_task(self._sfx(room, 'down', s.x, s.z))
                            break
                if moved < step * .4:
                    k.rush_until = 0.
                    k.emote, k.emote_until = 'land', now + .4
        for t in list(room.traps):
            for s in room.players():
                if s.team != 'survivor' or s.dead or s.hooked or s.carried or s.escaped or s.locker >= 0:
                    continue
                if now < s.caught_until:
                    continue
                if math.hypot(s.x - t.x, s.z - t.z) < .95:
                    room.traps = [q for q in room.traps if q.id != t.id]
                    s.caught_until = now + TRAP_HOLD
                    self._hurt(room, s, now)
                    s.sprint_until = 0.
                    if k:
                        k.bp += 300
                    asyncio.create_task(self._sfx(room, 'trap_hit', s.x, s.z))
                    break
        hexed = any(t.hexed and not t.gone for t in room.totems)
        for g in room.gens:
            if g.done or now < g.stall_until:
                continue
            crew = [a for a in room.players()
                    if a.team == 'survivor' and a.fixing and a.fix_id == g.id and a.hp > 0
                    and not a.dead and not a.escaped and not a.hooked and not a.carried
                    and a.locker < 0 and now >= a.caught_until]
            if crew:
                n = len(crew)
                eff = {1: 1., 2: .85, 3: .7, 4: .55}.get(n, .55)
                rate = n * eff * diff['gen'] * room.gen_speed
                for a in crew:
                    if a.using and a.item == 'instrumenty' and (a.inf_charges or a.charges > 0):
                        rate += .5
                        if not a.inf_charges:
                            a.charges = max(0., a.charges - TICK)
                    if a.hp == 1:
                        rate += .09
                add = rate / GEN_NEED * 100. * TICK
                g.pct += add
                for a in crew:
                    a.bp += int(add * 12)
                g.regressing = False
                for a in crew:
                    if not a.sk_on and now >= a.sk_next:
                        self._skill_spawn(a, 'gen', now)
                if g.pct >= 100.:
                    g.pct, g.done, g.regressing = 100., True, False
                    for a in crew:
                        a.bp += 500
                    await self._sfx(room, 'gen_done', g.x, g.z)
            elif g.regressing or (hexed and g.pct > 0):
                g.pct = max(0., g.pct - GEN_REG * TICK * (2. if hexed else 1.))
                if g.pct <= 0:
                    g.regressing = False
        for a in room.actors.values():
            if a.sk_on and now - a.sk_at > SKILL_T + .45:
                self._skill_apply(room, a, 'fail', now)
        for patient in room.players():
            if patient.team != 'survivor' or patient.hp >= 2:
                continue
            if patient.dead or patient.hooked or patient.carried or patient.escaped or patient.locker >= 0:
                continue
            helpers = [h for h in room.players()
                       if h.id != patient.id and h.team == 'survivor' and h.mending and h.mend_id == patient.id
                       and h.hp > 0 and not h.dead and not h.hooked and not h.carried and h.locker < 0
                       and math.hypot(h.x - patient.x, h.z - patient.z) < 2.5]
            rate = min(2, len(helpers)) * 1.5
            if patient.using and patient.item == 'aptechka' and (patient.inf_charges or patient.charges > 0) and patient.hp == 1:
                rate += 1.
                if not patient.inf_charges:
                    patient.charges = max(0., patient.charges - TICK)
            if rate > 0:
                patient.mend_progress += rate * TICK
                if patient.mend_progress >= HEAL_NEED:
                    patient.hp += 1
                    patient.mend_progress = 0.
                    patient.emote, patient.emote_until = 'getup', now + .6
                    if patient.hp == 1:
                        patient.dying_at = 0.
                    for h in helpers:
                        h.bp += 500
                    await self._sfx(room, 'mend', patient.x, patient.z)
        for s in room.players():
            if s.carried and s.carrier in room.actors:
                c = room.actors[s.carrier]
                s.x, s.z, s.yaw = c.x, c.z, c.yaw
                if now >= s.wiggle_pause:
                    s.wiggle += TICK
                if not s.sk_on and now >= s.sk_next:
                    self._skill_spawn(s, 'wiggle', now)
                if s.wiggle >= WIGGLE_NEED:
                    s.carried, s.carrier = False, None
                    s.hp, s.wiggle, s.sk_on = 1, 0., False
                    s.sprint_until = now + HIT_T
                    s.emote, s.emote_until = 'land', now + .5
                    s.x, s.z = self._free(room, s, s.x, s.z)
                    s.vault_seq += 1
                    c.swing_ready = now + .8
                    c.emote, c.emote_until = 'drop', now + .5
                    s.bp += 500
                    await self._sfx(room, 'wiggle_free', s.x, s.z)
            elif s.carried:
                s.carried, s.carrier = False, None
        for s in room.players():
            if s.team == 'survivor' and s.hp == 0 and not s.dead and not s.hooked and not s.carried and not s.escaped:
                if s.dying_at and now - s.dying_at > BLEED:
                    self._take(room, s, now)
        for s in room.players():
            if s.hooked and not s.dead:
                elapsed = now - s.hook_at
                if s.hook_stage == 0:
                    if elapsed >= diff['hook']:
                        s.hook_stage, s.hook_at = 1, now
                        s.struggle_fails, s.sk_next = 0, now + 1.5
                else:
                    if not s.sk_on and now >= s.sk_next:
                        self._skill_spawn(s, 'struggle', now)
                    if elapsed >= diff['hook']:
                        self._take(room, s, now)
        done = sum(1 for g in room.gens if g.done)
        if done >= room.need_gens and not room.powered:
            room.powered = True
            await self._sfx(room, 'powered', W['size'] / 2, W['size'] / 2)
        surv = [a for a in room.players() if a.team == 'survivor']
        alive = [a for a in surv if not a.dead and not a.escaped]
        if len(alive) == 1 and room.hatch is None and len(surv) > 1 and W['hatches']:
            spot = random.choice(W['hatches'])
            room.hatch = {'x': spot['x'], 'z': spot['z']}
            await self._sfx(room, 'hatch', spot['x'], spot['z'])
        if room.powered:
            for i, gate in enumerate(room.gates):
                if gate.open:
                    continue
                crew = [a for a in room.players()
                        if a.team == 'survivor' and a.gate_id == i and a.hp > 0 and not a.dead
                        and not a.hooked and not a.carried and not a.escaped and a.locker < 0]
                if crew:
                    gate.pct += TICK * (1.09 if any(a.hp == 1 for a in crew) else 1.)
                    if gate.pct >= GATE_T:
                        gate.open = True
                        for a in crew:
                            a.bp += 400
                        if not room.collapse_end:
                            room.collapse_end = now + COLLAPSE
                            await self._sfx(room, 'collapse', gate.x, gate.z)
                        await self._sfx(room, 'gate_open', gate.x, gate.z)
            for a in room.players():
                if a.team != 'survivor' or a.dead or a.escaped or a.hooked or a.carried or a.locker >= 0:
                    continue
                for gate in room.gates:
                    if gate.open and math.hypot(a.x - gate.x, a.z - gate.z) < 2.6:
                        a.escaped, a.escape_way = True, 'gate'
                        a.bp += 5000
                        room.escapes_total += 1
                        await self._sfx(room, 'escape', a.x, a.z)
        if room.collapse_end and now >= room.collapse_end:
            for s in room.players():
                if s.team == 'survivor' and not s.dead and not s.escaped:
                    self._take(room, s, now)
            room.collapse_end = 0.
        if surv and not alive:
            room.phase = 'over'
            room.over_at = now
            room.winner = 'survivors' if any(a.escaped for a in surv) else 'killer'
            await self._push(room)

    def _veil_k(self, a, now):
        if a.veil == 'on':
            return 1.
        if a.veil == 'entering':
            return max(0., min(1., (now - a.veil_at) / VEIL_ENTER))
        if a.veil == 'exiting':
            return max(0., min(1., 1. - (now - a.veil_at) / VEIL_EXIT))
        return 0.

    def _row(self, room, a, me, now, kview, allsee, lobby, roster):
        carrying = any(s.carried and s.carrier == a.id for s in room.actors.values())
        row = {'slot': a.slot, 'nick': a.nick, 'spectator': a.spectator,
               'survivor': a.survivor, 'monster': a.monster,
               'team': a.team if a.spectator else ('survivor' if lobby else a.team),
               'me': bool(me and a.id == me.id), 'host': a.id == room.host,
               'is_killer': False if lobby else a.id == room.killer,
               'carrying': carrying, 'fps': a.fps, 'rtt': a.rtt,
               'bp': a.bp, 'rank': rank_of(a.bp)}
        if a.spectator:
            row.update({'x': round(a.x, 2), 'z': round(a.z, 2), 'yaw': round(a.yaw, 3),
                        'hp': 2, 'dead': False, 'escaped': False, 'hooked': False,
                        'carried': False, 'crawling': False, 'locker': -1,
                        'moving': False, 'speed': 0., 'veil': 'off', 'veil_k': 0.,
                        'noclip': True, 'god': True, 'reveal': True, 'inf_charges': True,
                        'emote': '', 'carry_dir': '', 'hooks': 0, 'vault_seq': a.vault_seq})
            return row
        if a.dead or a.escaped:
            row.update({'dead': a.dead, 'escaped': a.escaped, 'way': a.escape_way,
                        'hp': a.hp, 'hooks': a.hooks_done, 'moving': False, 'speed': 0.,
                        'x': round(a.x, 2), 'z': round(a.z, 2), 'veil': 'off', 'veil_k': 0.,
                        'carried': False, 'hooked': False, 'crawling': False, 'locker': -1,
                        'carry_dir': '', 'emote': a.emote if now < a.emote_until else ''})
            return row
        vk = self._veil_k(a, now)
        carrier = room.actors.get(a.carrier) if a.carrier else None
        row.update({
            'x': round(a.x, 2), 'z': round(a.z, 2), 'yaw': round(a.yaw, 3),
            'hp': a.hp if a.team == 'survivor' else None,
            'running': a.running, 'crouching': a.crouching, 'fixing': a.fixing,
            'mending': a.mending, 'using': a.using,
            'moving': a.moving, 'speed': round(a.speed, 2), 'carry_dir': a.carry_dir,
            'swinging': now < a.swinging, 'lunging': a.lunging,
            'veil': a.veil, 'veil_k': round(vk, 3), 'veiled': a.veil == 'on',
            'stunned': now < a.stun_until, 'vaulting': now < a.vault_until,
            'caught': now < a.caught_until, 'rushing': now < a.rush_until,
            'hooked': a.hooked, 'stage': a.hook_stage if a.hooked else None,
            'carried': a.carried, 'carried_by_me': bool(a.carried and me and a.carrier == me.id),
            'carrier_slot': carrier.slot if carrier else None,
            'carrier_monster': carrier.monster if carrier else None,
            'crawling': a.team == 'survivor' and a.hp == 0,
            'dead': False, 'escaped': False, 'hooks': a.hooks_done,
            'locker': a.locker, 'vault_seq': a.vault_seq,
            'bloodlust': round(self._bl(a), 1) if a.team == 'killer' else 0,
            'channel': a.channel,
            'emote': a.emote if now < a.emote_until else '',
            'noclip': a.noclip, 'god': a.god, 'inf_charges': a.inf_charges,
        })
        if (kview or allsee) and a.team == 'survivor':
            row['scratches'] = a.scratches
        if me and a.id == me.id:
            row['skill'] = {'on': a.sk_on, 'kind': a.sk_kind, 'at': a.sk_at, 'v': SKILL_V,
                            'good': a.sk_good, 'great': a.sk_great, 'res': a.sk_result,
                            'seq': a.sk_seq, 'dur': SKILL_T, 'turns': SKILL_TURNS}
            row['mend'] = round(a.mend_progress, 1)
            row['wiggle'] = round(a.wiggle, 1)
            row['blinded'] = now < a.blind_until
            row['tired'] = max(0., a.tired_until - now)
            row['speed_mul'] = a.speed_mul
            row['reveal'] = a.reveal
            row['item'] = {'id': a.item, 'charges': round(a.charges, 1), 'max': ITEMS[a.item]['charges']}
            if a.team == 'killer':
                power = next((k['power'] for k in roster['killers'] if k['id'] == a.monster), 'veil')
                row['power'] = {'kind': power, 'veil': a.veil,
                                'veil_cd': max(0., a.veil_ready - now),
                                'veil_left': (VEIL_ENTER - (now - a.veil_at)) if a.veil == 'entering'
                                else (VEIL_EXIT - (now - a.veil_at)) if a.veil == 'exiting' else 0.,
                                'trap_cd': max(0., a.trap_ready - now), 'traps': len(room.traps),
                                'rush_cd': max(0., a.rush_ready - now),
                                'swing_cd': max(0., a.swing_ready - now)}
        return row

    def _snap(self, room, my_id):
        W = room.world
        viewer = room.actors.get(my_id)
        src, me = self._effective(room, my_id)
        possessing = bool(viewer and viewer.possess and me and me.id != viewer.id)
        spec = bool(me and me.spectator)
        kview = bool(me and (me.team == 'killer' or spec))
        allsee = bool(me and me.reveal)
        lobby = room.phase == 'lobby'
        now = time.time()
        killer = room.actors.get(room.killer) if room.killer else None
        roster = load_roster()
        people = []
        self_row = None
        for pid, a in room.actors.items():
            row = self._row(room, a, me, now, kview, allsee, lobby, roster)
            if me and a.id == me.id:
                self_row = row
            if a.spectator or a.hidden:
                continue
            people.append(row)
        terror = None
        if me and me.team == 'survivor' and killer and killer.veil == 'off' and not lobby:
            d = math.hypot(killer.x - me.x, killer.z - me.z)
            if d < TERROR:
                terror = round(d, 1)
        lockers = []
        for l in room.lockers:
            e = {'id': l.id, 'x': l.x, 'z': l.z, 'open': now - l.opened < 1.2,
                 'mine': bool(me and l.who == me.id)}
            if (kview or allsee) and l.who and me and math.hypot(l.x - me.x, l.z - me.z) < 4.5:
                e['breath'] = True
            lockers.append(e)
        return {
            'version': room.version, 'tick': room.tick, 'phase': room.phase, 'server_t': now,
            'my_id': me.id if me else my_id, 'my_slot': me.slot if me else None,
            'my_team': 'spectator' if spec else ('survivor' if lobby else (me.team if me else None)),
            'self': self_row,
            'notice': room.notice,
            'possessing': possessing,
            'operator': bool(viewer and viewer.spectator),
            'host_slot': room.actors[room.host].slot if room.host in room.actors else None,
            'killer_slot': None if lobby else (room.actors[room.killer].slot if room.killer in room.actors else None),
            'winner': room.winner, 'difficulty': room.difficulty, 'roster': roster,
            'frozen': room.frozen, 'world_speed': room.world_speed, 'gen_speed': room.gen_speed,
            'prep_left': max(0., room.prep_end - now) if room.phase == 'prep' else 0.,
            'collapse_left': max(0., room.collapse_end - now) if room.collapse_end else 0.,
            'people': people,
            'gens': [{'id': g.id, 'x': g.x, 'z': g.z, 'pct': round(g.pct, 1), 'done': g.done,
                      'reg': g.regressing, 'crew': sum(1 for a in room.actors.values() if a.fixing and a.fix_id == g.id)}
                     for g in room.gens],
            'need_gens': room.need_gens, 'powered': room.powered,
            'gates': [{'x': g.x, 'z': g.z, 'pct': round(g.pct, 1), 'open': g.open} for g in room.gates],
            'hooks': W['hooks'],
            'pallets': [{'id': p.id, 'x': p.x, 'z': p.z, 'yaw': p.yaw, 'state': p.state} for p in room.pallets],
            'traps': [{'id': t.id, 'x': round(t.x, 2), 'z': round(t.z, 2)} for t in room.traps],
            'lockers': lockers,
            'chests': [{'id': c.id, 'x': c.x, 'z': c.z, 'opened': c.opened} for c in room.chests],
            'totems': [{'id': t.id, 'x': t.x, 'z': t.z, 'hexed': t.hexed, 'gone': t.gone} for t in room.totems],
            'hatch': room.hatch,
            'hexed': any(t.hexed and not t.gone for t in room.totems),
            'windows': W['windows'], 'walls': W['walls'], 'cover': W['cover'],
            'props': W.get('props', []),
            'size': W['size'], 'edge': EDGE, 'noclip_edge': NOCLIP_EDGE,
            'solids': room._solids, 'world': W,
            'terror': terror, 'terror_r': TERROR,
            'hang_y': HOOK_HANG_Y, 'lie_y': DOWN_LIE_Y,
            'items': ITEMS, 'difficulties': DIFFICULTY,
            'stats': {'time': max(0., now - room.began) if room.began else 0.,
                      'gens': sum(1 for g in room.gens if g.done), 'need': room.need_gens,
                      'hooks': room.hooks_total, 'escapes': room.escapes_total, 'taken': room.taken_total,
                      'survivors': sum(1 for a in room.players() if a.team == 'survivor')},
            'killer_pick': room.killer_pick if (lobby and me and room.host == me.id) else None,
        }


engine = Engine()