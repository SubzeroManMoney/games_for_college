# game/engine.py
"""МОРОК — server simulation. Fast, forgiving, LAN-friendly.

Trust model: quick-time verdicts are decided by the client and accepted verbatim;
every action resolves in the same tick it arrives. No wind-up sleeps, no needle
re-simulation, no input latency tax.

Map philosophy: every pallet sits in a real passage between two solid blocks, so
dropping it actually seals a loop. Windows are holes in the render only — the
collision rectangle stays solid, so a window can only be crossed by vaulting.

The host additionally owns a sandbox: noclip, godmode, speed scaling, reveal,
auto-perfect checks, infinite consumables, cooldown bypass and a full set of
world/state manipulations, all applied server-side and mirrored to the client.
"""
import asyncio
import math
import random
import time
import traceback
from dataclasses import dataclass, field
from typing import Dict, List, Optional

TAU = math.pi * 2
SIZE = 100
EDGE = 1.6

WALLS = [
    {'x': 0, 'z': 0, 'w': SIZE, 'h': 1},
    {'x': 0, 'z': SIZE - 1, 'w': SIZE, 'h': 1},
    {'x': 0, 'z': 0, 'w': 1, 'h': SIZE},
    {'x': SIZE - 1, 'z': 0, 'w': 1, 'h': SIZE},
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
]
COVER = [
    {'x': 36, 'z': 58, 'w': 6, 'h': 2}, {'x': 58, 'z': 32, 'w': 6, 'h': 2},
    {'x': 20, 'z': 38, 'w': 4, 'h': 2}, {'x': 78, 'z': 88, 'w': 4, 'h': 2},
    {'x': 58, 'z': 16, 'w': 4, 'h': 2}, {'x': 22, 'z': 58, 'w': 4, 'h': 2},
]
WINDOWS = [
    {'x': 14, 'z': 17.5, 'nx': 0, 'nz': 1},
    {'x': 86, 'z': 17.5, 'nx': 0, 'nz': 1},
    {'x': 14, 'z': 82.5, 'nx': 0, 'nz': 1},
    {'x': 86, 'z': 82.5, 'nx': 0, 'nz': 1},
    {'x': 50, 'z': 41, 'nx': 0, 'nz': 1},
]
PALLETS = [
    (22, 31, 0), (78, 27, 0), (13, 56, 90), (87, 52, 90),
    (50, 53, 0), (50, 67, 0), (34, 75, 0), (76, 77, 0),
    (31, 44, 90), (69, 68, 90), (54, 89, 0), (34, 21, 0),
]
LOCKERS = [(10, 10), (18, 15), (82, 10), (90, 15), (10, 84), (18, 89), (82, 84), (90, 89)]
CHESTS = [(24, 44), (76, 44), (50, 20), (50, 80), (20, 62)]
TOTEMS = [(6, 50), (94, 50), (50, 96)]
HATCHES = [(50, 46), (26, 58), (74, 62)]
GENS = [(6, 6), (94, 6), (6, 94), (94, 94), (50, 60), (26, 88), (74, 12)]
HOOKS = [(34, 10), (66, 10), (16, 66), (84, 66), (50, 34)]
GATES = [(0, 50), (SIZE, 50)]
SPAWN_S = [(46, 8), (49, 8), (52, 8), (55, 8)]
SPAWN_K = (50, 92)

MONSTERS = {
    'morok': {'name': 'Морок', 'power': 'veil', 'desc': 'Пелена: невидим и быстр, но не может бить.'},
    'kapkan': {'name': 'Капканщик', 'power': 'traps', 'desc': 'До трёх капканов. Капкан калечит и держит.'},
    'kolotun': {'name': 'Колотун', 'power': 'rush', 'desc': 'Налёт: валит насмерть и щепит паллеты.'},
}
ITEMS = {
    'aptechka': {'name': 'Аптечка', 'charges': 24.0, 'desc': 'Держите Q — лечите себя.'},
    'instrumenty': {'name': 'Инструменты', 'charges': 20.0, 'desc': 'Держите Q у генератора — ремонт быстрее.'},
    'fonar': {'name': 'Фонарь', 'charges': 16.0, 'desc': 'Держите Q — слепит монстра в конусе.'},
}
DIFFICULTY = {
    'krotkiy': {'name': 'Кроткий', 'gen': 1.35, 'killer': .94, 'hook': 75., 'desc': 'Быстрый ремонт, медленный монстр, долгий хук.'},
    'obychnyy': {'name': 'Обычный', 'gen': 1., 'killer': 1., 'hook': 60., 'desc': 'Ровное испытание.'},
    'koshmar': {'name': 'Кошмар', 'gen': .85, 'killer': 1.06, 'hook': 45., 'desc': 'Монстр быстрее, хук короче.'},
}

TICK = .05
PREP = 22.
AFK = 30.
MAX_P = 5
S_RUN, S_WALK, S_CROUCH, S_CRAWL = 4., 2.26, 1.13, .7
HIT_V, HIT_T = 6., 1.6
K_BASE, K_CARRY, VEIL_V = 4.6, 4., 6.
SWING_R, LUNGE_R, LUNGE_DASH = 2.5, 3.5, 2.6
CD_HIT, CD_MISS, CONE = 1.5, .8, math.pi / 2.2
VEIL_CD, UNVEIL_T = 2., .35
TRAP_CD, TRAP_MAX, TRAP_HOLD = 3., 3, 2.5
RUSH_CD, RUSH_T, RUSH_V = 10., .55, 15.
GEN_NEED = 90.
GEN_REG = .25 / GEN_NEED * 100.
GEN_STALL = 2.
SKILL_T = 1.6
SKILL_V = TAU / SKILL_T
GOOD_W, GREAT_W = 1.05, .28
BLEED = 240.
HEAL_NEED = 16.
GATE_T = 20.
TERROR = 32.
SCRATCH_T = 10.
WIGGLE_NEED, WIGGLE_PAUSE = 18., 1.5
BL_R, BL_STEPS = 16., (10., 20., 30.)
COLLAPSE = 120.
PAL_STUN, PAL_BREAK = 2., .9
VAULT_S, VAULT_K = .18, .45
DISARM_T, CHEST_T, TOTEM_T = 1.2, 5., 9.
BLIND_T = 1.2
CROW_IDLE, CROW_EVERY = 12., 8.
BODY_R = .5
RANKS = ((0, 'Заблудший'), (6000, 'Выживший'), (14000, 'Упрямый'),
         (24000, 'Знающий тропы'), (36000, 'МорОк'))


def rank_of(bp):
    name = RANKS[0][1]
    for need, title in RANKS:
        if bp >= need:
            name = title
    return name


@dataclass
class Actor:
    id: str
    nick: str
    chan: str
    slot: int
    team: str = 'survivor'
    monster: str = 'morok'
    x: float = 50.
    z: float = 50.
    yaw: float = 0.
    hp: int = 2
    running: bool = False
    crouching: bool = False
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
    veiled: bool = False
    veil_ready: float = 0.
    unveil_until: float = 0.
    trap_ready: float = 0.
    rush_ready: float = 0.
    rush_until: float = 0.
    rush_dir: tuple = (0., 0.)
    blind_until: float = 0.
    caught_until: float = 0.
    swinging: float = 0.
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
    idle_at: float = 0.
    crow_at: float = 0.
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
    # host sandbox
    dev_noclip: bool = False
    dev_god: bool = False
    dev_reveal: bool = False
    dev_auto: bool = False
    dev_inf: bool = False
    def_nocd: bool = False
    dev_speed: float = 1.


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
    actors: Dict[str, Actor] = field(default_factory=dict)
    gens: List[Gen] = field(default_factory=list)
    gates: List[Gate] = field(default_factory=list)
    pallets: List[Pallet] = field(default_factory=list)
    traps: List[Trap] = field(default_factory=list)
    lockers: List[Locker] = field(default_factory=list)
    chests: List[Chest] = field(default_factory=list)
    totems: List[Totem] = field(default_factory=list)
    hatch: Optional[dict] = None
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


class Engine:
    def __init__(self):
        self.rooms: Dict[str, Room] = {}
        self._lock = None

    def _get_lock(self):
        if self._lock is None:
            self._lock = asyncio.Lock()
        return self._lock

    def _wake(self, room):
        if not room.live:
            room.live = True
            asyncio.create_task(self._loop(room.id))

    async def attach(self, rid, layer, group):
        async with self._get_lock():
            room = self.rooms.get(rid)
            if room is None:
                room = Room(id=rid)
                self.rooms[rid] = room
            room.layer, room.group = layer, group
            self._wake(room)

    async def join(self, rid, pid, nick, chan):
        async with self._get_lock():
            room = self.rooms.get(rid)
            if room is None:
                return None, 'Болото не найдено.'
            if room.phase != 'lobby':
                return None, 'Испытание идёт. Дождитесь итога.'
            if len(room.actors) >= MAX_P:
                return None, 'На болоте уже пятеро.'
            slot = room.next_slot
            room.next_slot += 1
            item = ('aptechka', 'instrumenty', 'fonar')[slot % 3]
            a = Actor(id=pid, nick=nick, chan=chan, slot=slot, item=item,
                      charges=ITEMS[item]['charges'], seen=time.time(), idle_at=time.time())
            room.actors[pid] = a
            if room.host is None:
                room.host = pid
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
            self._wake(room)
            room.version += 1
            await self._push(room)
            return self._snap(room, pid)

    async def detach(self, rid, pid):
        async with self._get_lock():
            room = self.rooms.get(rid)
            if room and pid in room.actors:
                room.actors[pid].chan = ''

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
            ids = list(room.actors)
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
            if not room or pid not in room.actors or room.phase != 'prep' or item not in ITEMS:
                return
            a = room.actors[pid]
            if a.team != 'survivor':
                return
            a.item, a.charges = item, ITEMS[item]['charges']
            room.version += 1
            await self._push(room)

    async def pick_monster(self, rid, pid, monster):
        async with self._get_lock():
            room = self.rooms.get(rid)
            if not room or pid not in room.actors or room.phase != 'prep' or monster not in MONSTERS:
                return
            a = room.actors[pid]
            if a.team != 'killer':
                return
            a.monster = monster
            room.version += 1
            await self._push(room)

    def _roles(self, room):
        ids = list(room.actors)
        pick = room.killer_pick if room.killer_pick is not None and room.killer_pick < len(ids) else random.randrange(len(ids))
        room.killer_pick, room.killer = pick, ids[pick]
        for pid, a in room.actors.items():
            a.team = 'killer' if pid == room.killer else 'survivor'

    def _place(self, room):
        now = time.time()
        spawns = list(SPAWN_S)
        for a in room.actors.values():
            a.hp = 2
            a.dead = a.escaped = a.hooked = a.carried = a.veiled = False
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
            a.swinging = a.swing_ready = a.sprint_until = 0.
            a.veil_ready = a.unveil_until = a.trap_ready = a.rush_ready = 0.
            a.burst_until = a.tired_until = 0.
            a.charges = ITEMS[a.item]['charges']
            a.idle_at = now
            a.crow_at = 0.
            a.last_input = 0.
            a.emote, a.emote_until = '', 0.
            a.vault_seq += 1
            if a.team == 'killer':
                a.x, a.z = SPAWN_K
                a.yaw = math.pi
            else:
                sx, sz = spawns.pop(0) if spawns else (50 + random.randint(-3, 3), 8)
                a.x, a.z = float(sx), float(sz)
                a.yaw = 0.
            a.x, a.z = self._free(room, a, a.x, a.z)

    async def start(self, rid, pid):
        async with self._get_lock():
            room = self.rooms.get(rid)
            if not room or room.host != pid or room.phase != 'lobby' or len(room.actors) < 2:
                return
            self._roles(room)
            n = sum(1 for a in room.actors.values() if a.team == 'survivor')
            spots = list(GENS)
            random.shuffle(spots)
            room.need_gens = min(n + 1, len(spots))
            room.gens = [Gen(id=f'g{i}', x=spots[i][0], z=spots[i][1]) for i in range(min(len(spots), n + 3))]
            room.gates = [Gate(x=g[0], z=g[1]) for g in GATES]
            room.pallets = [Pallet(id=i, x=p[0], z=p[1], yaw=p[2]) for i, p in enumerate(PALLETS)]
            room.lockers = [Locker(id=i, x=c[0], z=c[1]) for i, c in enumerate(LOCKERS)]
            room.chests = [Chest(id=i, x=c[0], z=c[1]) for i, c in enumerate(CHESTS)]
            room.totems = [Totem(id=i, x=c[0], z=c[1]) for i, c in enumerate(TOTEMS)]
            random.choice(room.totems).hexed = True
            room.traps, room.hatch = [], None
            self._place(room)
            for a in room.actors.values():
                a.bp = 0
            room.phase = 'prep'
            room.prep_end = time.time() + PREP
            room.began = time.time()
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
            room.phase = 'lobby'
            room.gens, room.gates, room.pallets, room.traps = [], [], [], []
            room.lockers, room.chests, room.totems, room.hatch = [], [], [], None
            room.killer = None
            room.winner = None
            room.powered = False
            room.collapse_end = 0.
            room.hooks_total = room.escapes_total = room.taken_total = 0
            for a in room.actors.values():
                a.team, a.bp, a.locker = 'survivor', 0, -1
                a.dead = a.escaped = a.hooked = a.carried = False
                a.hp = 2
                a.x, a.z = 50., 50.
                a.vault_seq += 1
            self._wake(room)
            room.version += 1
            await self._push(room)

    # ------------------------------------------------------------ sandbox
    async def dev(self, rid, pid, action, value=None):
        async with self._get_lock():
            room = self.rooms.get(rid)
            if not room or room.host != pid:
                return
            me = room.actors.get(pid)
            if not me:
                return
            now = time.time()
            surv = [a for a in room.actors.values() if a.team == 'survivor']
            other = [a for a in room.actors.values() if a.id != pid]

            if action == 'noclip':
                me.dev_noclip = not me.dev_noclip
            elif action == 'god':
                me.dev_god = not me.dev_god
            elif action == 'reveal':
                me.dev_reveal = not me.dev_reveal
            elif action == 'auto':
                me.dev_auto = not me.dev_auto
            elif action == 'inf':
                me.dev_inf = not me.dev_inf
                if me.dev_inf:
                    me.charges = ITEMS[me.item]['charges']
            elif action == 'nocd':
                me.def_nocd = not me.def_nocd
            elif action == 'speed':
                try:
                    me.dev_speed = max(.25, min(4., float(value)))
                except (TypeError, ValueError):
                    me.dev_speed = 1.
            elif action == 'tp_aim':
                d = 12.
                nx, nz = me.x + math.sin(me.yaw) * d, me.z + math.cos(me.yaw) * d
                me.x, me.z = (max(.6, min(SIZE - .6, nx)), max(.6, min(SIZE - .6, nz))) if me.dev_noclip \
                    else self._free(room, me, nx, nz)
                me.vault_seq += 1
            elif action == 'tp_gen':
                g = next((g for g in room.gens if not g.done), None) or (room.gens[0] if room.gens else None)
                if g:
                    me.x, me.z = self._free(room, me, g.x + 2.2, g.z)
                    me.vault_seq += 1
            elif action == 'tp_hook':
                h = min(HOOKS, key=lambda h: math.hypot(h[0] - me.x, h[1] - me.z))
                me.x, me.z = self._free(room, me, h[0] + 2.2, h[1])
                me.vault_seq += 1
            elif action == 'tp_gate':
                if room.gates:
                    g = min(room.gates, key=lambda g: math.hypot(g.x - me.x, g.z - me.z))
                    me.x, me.z = self._free(room, me, g.x + (4 if g.x < 50 else -4), g.z)
                    me.vault_seq += 1
            elif action == 'tp_hatch':
                if room.hatch:
                    me.x, me.z = self._free(room, me, room.hatch['x'] + 2., room.hatch['z'])
                    me.vault_seq += 1
            elif action == 'tp_foe':
                foe = None
                if me.team == 'killer':
                    foe = min(surv, key=lambda s: math.hypot(s.x - me.x, s.z - me.z), default=None) if surv else None
                elif room.killer in room.actors:
                    foe = room.actors[room.killer]
                if foe:
                    me.x, me.z = self._free(room, me, foe.x + 2.4, foe.z)
                    me.vault_seq += 1
            elif action == 'gen_one':
                g = next((g for g in room.gens if not g.done), None)
                if g:
                    g.pct, g.done = 100., True
                    await self._sfx(room, 'gen_done', g.x, g.z)
            elif action == 'gen_all':
                for g in room.gens:
                    g.pct, g.done, g.regressing = 100., True, False
                await self._sfx(room, 'gen_done', 50, 50)
            elif action == 'gen_half':
                for g in room.gens:
                    if not g.done:
                        g.pct = 50.
            elif action == 'gen_zero':
                for g in room.gens:
                    g.pct, g.done, g.regressing = 0., False, False
                room.powered = False
                for gt in room.gates:
                    gt.pct, gt.open = 0., False
                room.collapse_end = 0.
            elif action == 'power':
                for g in room.gens:
                    g.pct, g.done = 100., True
                room.powered = True
                await self._sfx(room, 'powered', 50, 50)
            elif action == 'gates':
                room.powered = True
                for gt in room.gates:
                    gt.pct, gt.open = GATE_T, True
                if not room.collapse_end:
                    room.collapse_end = now + COLLAPSE
                await self._sfx(room, 'gate_open', 50, 50)
            elif action == 'collapse':
                room.collapse_end = now + 8.
                await self._sfx(room, 'collapse', 50, 50)
            elif action == 'hatch':
                spot = random.choice(HATCHES)
                room.hatch = {'x': spot[0], 'z': spot[1]}
                await self._sfx(room, 'hatch', spot[0], spot[1])
            elif action == 'hex_on':
                for t in room.totems:
                    t.hexed, t.gone = True, False
            elif action == 'hex_off':
                for t in room.totems:
                    if t.hexed:
                        t.gone = True
                        await self._sfx(room, 'totem', t.x, t.z)
            elif action == 'pal_down':
                for p in room.pallets:
                    if p.state == 'up':
                        p.state = 'down'
            elif action == 'pal_up':
                for p in room.pallets:
                    p.state = 'up'
            elif action == 'pal_break':
                for p in room.pallets:
                    p.state = 'gone'
            elif action == 'traps_clear':
                room.traps = []
            elif action == 'trap_here':
                room.traps.append(Trap(id=room.trap_seq, x=me.x, z=me.z))
                room.trap_seq += 1
                await self._sfx(room, 'trap_set', me.x, me.z)
            elif action == 'heal_all':
                for a in room.actors.values():
                    if a.team == 'survivor' and not a.dead:
                        a.hp, a.mend_progress, a.dying_at = 2, 0., 0.
            elif action == 'hurt_all':
                for a in surv:
                    if not a.dead and a.hp == 2:
                        self._hurt(room, a, now)
            elif action == 'down_all':
                for a in surv:
                    if not a.dead:
                        a.hp, a.dying_at, a.channel = 0, now, None
                        await self._sfx(room, 'down', a.x, a.z)
            elif action == 'revive_all':
                for a in room.actors.values():
                    if a.team == 'survivor':
                        a.dead = a.escaped = a.hooked = a.carried = False
                        a.hp, a.locker, a.hook_stage = 2, -1, 0
                        a.carrier = None
                        a.x, a.z = self._free(room, a, a.x, a.z)
                        a.vault_seq += 1
                room.taken_total = 0
                room.escapes_total = 0
                if room.phase == 'over':
                    room.phase = 'trial'
                    room.winner = None
                    self._wake(room)
            elif action == 'kill_all':
                for a in surv:
                    if not a.dead:
                        self._take(room, a, now)
            elif action == 'hook_all':
                for i, a in enumerate(surv):
                    if a.dead or a.escaped:
                        continue
                    a.hooked, a.carried, a.locker = True, False, -1
                    a.carrier = None
                    a.hook_id = i % len(HOOKS)
                    a.x, a.z = HOOKS[a.hook_id]
                    a.hook_stage, a.hook_at = 0, now
                    a.vault_seq += 1
                    room.hooks_total += 1
                await self._sfx(room, 'hook', me.x, me.z)
            elif action == 'unhook_all':
                for a in surv:
                    if a.hooked:
                        a.hooked, a.hook_id, a.hook_stage = False, -1, 0
                        a.hp = max(1, a.hp)
                        a.x, a.z = self._free(room, a, a.x, a.z + 1.4)
                        a.vault_seq += 1
                await self._sfx(room, 'unhook', me.x, me.z)
            elif action == 'chests':
                for c in room.chests:
                    c.opened = False
            elif action == 'bp':
                me.bp += 5000
            elif action == 'skill':
                if me.team == 'survivor':
                    self._skill_spawn(me, 'gen', now)
            elif action == 'stun':
                me.stun_until = now + PAL_STUN
            elif action == 'blind':
                me.blind_until = now + 3.
            elif action == 'prep':
                if room.phase in ('trial', 'over'):
                    room.phase = 'prep'
                    room.prep_end = now + PREP
                    room.winner = None
                    self._wake(room)
            elif action == 'end':
                if room.phase in ('prep', 'trial'):
                    room.phase = 'over'
                    room.winner = 'survivors' if any(a.escaped for a in surv) else 'killer'
                    await self._push(room)
            room.version += 1
            await self._push(room)

    # ------------------------------------------------------------ input
    async def apply_input(self, rid, pid, inp):
        async with self._get_lock():
            room = self.rooms.get(rid)
            if not room or pid not in room.actors or not isinstance(inp, dict):
                return
            a = room.actors[pid]
            now = time.time()
            a.seen = now
            if room.phase not in ('prep', 'trial'):
                return
            if a.dead or a.escaped or a.hooked or a.carried:
                return

            yaw = inp.get('yaw')
            if isinstance(yaw, (int, float)) and math.isfinite(yaw):
                a.yaw = float(yaw)
            if 'running' in inp:
                a.running = bool(inp['running'])
            if 'crouching' in inp:
                a.crouching = bool(inp['crouching'])
            if a.team == 'survivor' and a.running and not a.was_running and now >= a.tired_until and a.hp > 0:
                a.burst_until = now + 3.
                a.tired_until = now + 40.
            a.was_running = a.running

            frozen = (now < a.stun_until or now < a.vault_until or now < a.caught_until
                      or now < a.rush_until or a.locker >= 0)
            if a.dev_noclip:
                frozen = False
            dx, dz = inp.get('dx', 0), inp.get('dz', 0)
            if not isinstance(dx, (int, float)) or not isinstance(dz, (int, float)):
                dx = dz = 0
            dx, dz = max(-1., min(1., float(dx))), max(-1., min(1., float(dz)))
            mag = math.hypot(dx, dz)
            if mag > 1:
                dx, dz = dx / mag, dz / mag
            dt = min(.2, max(0., now - a.last_input)) if a.last_input else TICK
            a.last_input = now
            if not frozen:
                v = self._speed(room, a, now)
                raw_x, raw_z = a.x + dx * v * dt, a.z + dz * v * dt
                if a.dev_noclip:
                    nx, nz = raw_x, raw_z
                    lo, hi = .6, SIZE - .6
                else:
                    nx, nz = self._slide(room, a, raw_x, raw_z)
                    lo, hi = EDGE, SIZE - EDGE
                a.x = max(lo, min(hi, nx))
                a.z = max(lo, min(hi, nz))
                if mag > .05:
                    a.idle_at = now
            if a.team == 'survivor' and a.running and a.hp > 0 and mag > 0 and not frozen:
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

            a.using = bool(inp.get('item')) and a.team == 'survivor' and (a.charges > 0 or a.dev_inf) and not frozen
            if a.using and a.item == 'fonar':
                k = room.actors.get(room.killer) if room.killer else None
                if k and not k.veiled:
                    vx, vz = k.x - a.x, k.z - a.z
                    if math.hypot(vx, vz) < 12:
                        off = (math.atan2(vx, vz) - a.yaw + math.pi) % TAU - math.pi
                        if abs(off) < .45:
                            if not k.dev_god:
                                k.blind_until = now + BLIND_T
                            if not a.dev_inf:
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
        return .6 if t > BL_STEPS[2] else .4 if t > BL_STEPS[1] else .2 if t > BL_STEPS[0] else 0.

    def _speed(self, room, a, now):
        base = 1.
        if a.team == 'killer':
            m = DIFFICULTY[room.difficulty]['killer']
            if now < a.blind_until:
                base = K_BASE * .45 * m
            elif a.veiled:
                base = VEIL_V * m
            elif now < a.unveil_until:
                base = K_BASE * .55 * m
            elif any(s.carried and s.carrier == a.id for s in room.actors.values()):
                base = K_CARRY * 1.12 * m
            else:
                base = (K_BASE + self._bl(a)) * m
        elif a.hp == 0:
            base = S_CRAWL
        elif a.running and now < a.sprint_until:
            base = HIT_V
        elif a.running and now < a.burst_until:
            base = S_RUN * 1.5
        elif a.crouching:
            base = S_CROUCH
        elif a.running:
            base = S_RUN
        else:
            base = S_WALK
        return base * (a.dev_speed if a.dev_speed else 1.)

    async def _swing(self, room, a, now, lunge):
        if not a.def_nocd and (now < a.swing_ready or now < a.unveil_until):
            return
        if a.veiled and not a.def_nocd:
            return
        if any(s.carried and s.carrier == a.id for s in room.actors.values()):
            return
        a.swinging = now + .32
        a.lunging = lunge
        a.emote, a.emote_until = 'lunge' if lunge else 'attack', now + .45
        if lunge:
            raw_x = a.x + math.sin(a.yaw) * LUNGE_DASH
            raw_z = a.z + math.cos(a.yaw) * LUNGE_DASH
            if a.dev_noclip:
                nx, nz = raw_x, raw_z
            else:
                nx, nz = self._slide(room, a, raw_x, raw_z)
            a.x, a.z = max(.6, min(SIZE - .6, nx)), max(.6, min(SIZE - .6, nz))
        reach = LUNGE_R if lunge else SWING_R
        landed = False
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
        a.swing_ready = now + (0. if a.def_nocd else (CD_HIT if landed else CD_MISS))
        if not landed:
            await self._sfx(room, 'whiff', a.x, a.z)
        await self._push(room)

    def _hurt(self, room, s, now):
        if s.dev_god:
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
        power = MONSTERS[a.monster]['power']
        a.emote, a.emote_until = 'power', now + .5
        if power == 'veil':
            if now >= a.veil_ready or a.def_nocd:
                a.veiled = not a.veiled
                if a.veiled:
                    a.veil_ready = now + (.0 if a.def_nocd else .8)
                    await self._sfx(room, 'veil_on', a.x, a.z)
                else:
                    a.unveil_until = now + (.0 if a.def_nocd else UNVEIL_T)
                    a.veil_ready = now + (.0 if a.def_nocd else VEIL_CD)
                    await self._sfx(room, 'veil_off', a.x, a.z)
        elif power == 'traps':
            if (now >= a.trap_ready or a.def_nocd) and (len(room.traps) < TRAP_MAX or a.def_nocd):
                tx, tz = self._free(room, a, a.x + math.sin(a.yaw) * 1.2, a.z + math.cos(a.yaw) * 1.2)
                room.traps.append(Trap(id=room.trap_seq, x=tx, z=tz))
                room.trap_seq += 1
                a.trap_ready = now + (.0 if a.def_nocd else TRAP_CD)
                await self._sfx(room, 'trap_set', a.x, a.z)
        elif power == 'rush':
            if now >= a.rush_ready or a.def_nocd:
                a.rush_until = now + RUSH_T
                a.rush_dir = (math.sin(a.yaw), math.cos(a.yaw))
                a.rush_ready = now + (.0 if a.def_nocd else RUSH_CD)
                a.veiled = False
                await self._sfx(room, 'rush', a.x, a.z)

    async def _interact(self, room, a, now):
        a.emote, a.emote_until = 'interact', now + .4
        if a.locker >= 0:
            lk = next((l for l in room.lockers if l.id == a.locker), None)
            if lk:
                lk.who = None
                a.x, a.z = self._free(room, a, lk.x, lk.z + 1.6)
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
                    held.x, held.z = HOOKS[hi]
                    held.hook_stage, held.hook_at = 0, now
                    held.struggle_fails, held.wiggle = 0, 0.
                    held.sk_on = False
                    held.vault_seq += 1
                    a.hooks_done += 1
                    a.bp += 500
                    room.hooks_total += 1
                    await self._sfx(room, 'hook', held.x, held.z)
                return
            lk = self._near_locker(room, a)
            if lk:
                lk.opened = now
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
                await self._sfx(room, 'trap_take', a.x, a.z)
                return
            fallen = next((s for s in room.actors.values()
                           if s.team == 'survivor' and s.hp == 0 and not s.dead and not s.hooked
                           and not s.carried and not s.escaped and s.locker < 0
                           and math.hypot(s.x - a.x, s.z - a.z) < 2.6), None)
            if fallen:
                fallen.carried, fallen.carrier = True, a.id
                fallen.fixing = fallen.mending = False
                fallen.channel = None
                fallen.wiggle, fallen.sk_next = 0., now + 1.5
                await self._sfx(room, 'lift', a.x, a.z)
                return
            pl = self._near_pallet(room, a, 'down')
            if pl:
                dur = .05 if a.def_nocd else PAL_BREAK
                a.channel = {'kind': 'break', 'at': now, 'dur': dur}
                asyncio.create_task(self._later(room.id, a.id, 'break', pl.id, now + dur))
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
                await self._sfx(room, 'kick', g.x, g.z)
            return

        if room.hatch and math.hypot(a.x - room.hatch['x'], a.z - room.hatch['z']) < 2.4:
            a.escaped, a.escape_way = True, 'hatch'
            a.bp += 5000
            room.escapes_total += 1
            await self._sfx(room, 'escape', a.x, a.z)
            return
        hooked = next((s for s in room.actors.values()
                       if s.team == 'survivor' and s.hooked and not s.dead
                       and math.hypot(s.x - a.x, s.z - a.z) < 2.6), None)
        if hooked:
            hooked.hooked, hooked.hook_id = False, -1
            hooked.hp = 1
            hooked.hook_stage, hooked.struggle_fails = 0, 0
            hooked.sk_on = False
            hooked.sprint_until = now + HIT_T
            hooked.x, hooked.z = self._free(room, hooked, hooked.x, hooked.z + 1.4)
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
            k = room.actors.get(room.killer) if room.killer else None
            if k and math.hypot(k.x - pl.x, k.z - pl.z) < 2.5 and not k.dev_god:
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
        x = max(EDGE, min(SIZE - EDGE, x))
        z = max(EDGE, min(SIZE - EDGE, z))
        if a.dev_noclip or not self._blocked(room, a, x, z):
            return (x, z)
        for r in (.4, .8, 1.2, 1.7, 2.2, 2.8, 3.4, 4.2):
            for i in range(20):
                ang = i / 20 * TAU
                nx, nz = x + math.cos(ang) * r, z + math.sin(ang) * r
                if EDGE <= nx <= SIZE - EDGE and EDGE <= nz <= SIZE - EDGE and not self._blocked(room, a, nx, nz):
                    return (nx, nz)
        return (x, z)

    def _rects(self, room, a):
        rects = list(WALLS)
        if a.team == 'killer':
            for pl in room.pallets:
                if pl.state == 'down':
                    if pl.yaw == 0:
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
        a.emote, a.emote_until = 'vault', now + dur + .1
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
            if a.dead or (time.time() < a.stun_until and not a.dev_god):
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
            if not room or pid not in room.actors:
                return
            a = room.actors[pid]
            if result not in ('great', 'good', 'fail'):
                return
            if not a.sk_on:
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
                    asyncio.create_task(self._sfx_to(room, room.killer, 'skill_tell', a.x, a.z))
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
        if a.dev_god:
            return
        a.dead, a.hooked, a.carried = True, False, False
        a.sk_on = False
        a.channel = None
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
        best, bd = None, 2.7
        for g in room.gens:
            if g.done:
                continue
            d = math.hypot(a.x - g.x, a.z - g.z)
            if d < bd:
                bd, best = d, g
        return best

    def _near_mendable(self, room, a):
        best, bd = None, 2.3
        for s in room.actors.values():
            if s.id == a.id or s.team != 'survivor' or s.hp >= 2:
                continue
            if s.dead or s.hooked or s.carried or s.escaped or s.locker >= 0:
                continue
            d = math.hypot(a.x - s.x, a.z - s.z)
            if d < bd:
                bd, best = d, s
        return best

    def _near_hook(self, room, a):
        for i, h in enumerate(HOOKS):
            if math.hypot(a.x - h[0], a.z - h[1]) < 3.:
                return i
        return -1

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
        for w in WINDOWS:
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
        best, bd = None, 1.9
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
        if not room.actors:
            room.live = False
            return
        if room.host not in room.actors:
            room.host = next(iter(room.actors))
        if room.phase in ('prep', 'trial') and room.killer and room.killer not in room.actors:
            room.phase, room.winner = 'over', 'survivors'
            room.version += 1
            await self._push(room)
            room.live = False
            return
        if room.phase == 'prep' and now >= room.prep_end:
            room.phase = 'trial'
            await self._sfx(room, 'trial_begin', 50, 50)
        for a in room.actors.values():
            if a.def_nocd:
                a.swing_ready = a.veil_ready = a.trap_ready = a.rush_ready = 0.
                a.unveil_until = a.stun_until = a.caught_until = a.blind_until = 0.
            if a.dev_inf:
                a.charges = ITEMS[a.item]['charges']
                a.tired_until = 0.
            if a.dev_god and a.team == 'survivor':
                a.caught_until = 0.
        if room.phase == 'trial':
            await self._trial(room, now)
        room.version += 1
        if room.tick % 2 == 0:
            await self._push(room)

    async def _trial(self, room, now):
        diff = DIFFICULTY[room.difficulty]
        k = room.actors.get(room.killer) if room.killer else None

        if k and not k.veiled and not k.dead:
            close = any(s.team == 'survivor' and not s.dead and not s.escaped and not s.hooked
                        and not s.carried and s.locker < 0
                        and math.hypot(s.x - k.x, s.z - k.z) < BL_R for s in room.actors.values())
            hauling = any(s.carried and s.carrier == k.id for s in room.actors.values())
            k.chase = k.chase + TICK if (close and not hauling) else max(0., k.chase - TICK * 2)
            if now < k.rush_until:
                step = RUSH_V * TICK * (k.dev_speed or 1.)
                rx, rz = k.x + k.rush_dir[0] * step, k.z + k.rush_dir[1] * step
                nx, nz = (rx, rz) if k.dev_noclip else self._slide(room, k, rx, rz)
                moved = math.hypot(nx - k.x, nz - k.z)
                k.x, k.z = max(.6, min(SIZE - .6, nx)), max(.6, min(SIZE - .6, nz))
                for pl in room.pallets:
                    if pl.state == 'down' and math.hypot(k.x - pl.x, k.z - pl.z) < 1.8:
                        pl.state = 'gone'
                        asyncio.create_task(self._sfx(room, 'break', pl.x, pl.z))
                for s in room.actors.values():
                    if s.team == 'survivor' and not s.dead and not s.hooked and not s.carried and not s.escaped and s.locker < 0:
                        if math.hypot(s.x - k.x, s.z - k.z) < 1.8 and not s.dev_god:
                            s.hp, s.dying_at, s.sprint_until, s.channel = 0, now, 0., None
                            k.rush_until = 0.
                            k.bp += 750
                            asyncio.create_task(self._sfx(room, 'down', s.x, s.z))
                            break
                if moved < step * .4 and not k.dev_noclip:
                    k.rush_until = 0.

        for t in list(room.traps):
            for s in room.actors.values():
                if s.team != 'survivor' or s.dead or s.hooked or s.carried or s.escaped or s.locker >= 0:
                    continue
                if now < s.caught_until or s.dev_god:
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
            crew = [a for a in room.actors.values()
                    if a.team == 'survivor' and a.fixing and a.fix_id == g.id and a.hp > 0
                    and not a.dead and not a.escaped and not a.hooked and not a.carried
                    and a.locker < 0 and now >= a.caught_until]
            if crew:
                n = len(crew)
                eff = {1: 1., 2: .85, 3: .7, 4: .55}.get(n, .55)
                rate = n * eff * diff['gen']
                for a in crew:
                    if a.using and a.item == 'instrumenty' and (a.charges > 0 or a.dev_inf):
                        rate += .5
                        if not a.dev_inf:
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
                        if a.dev_auto:
                            self._skill_apply(room, a, 'great', now)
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
            if a.sk_on and now - a.sk_at > SKILL_T + .5:
                self._skill_apply(room, a, 'fail', now)

        for patient in room.actors.values():
            if patient.team != 'survivor' or patient.hp >= 2:
                continue
            if patient.dead or patient.hooked or patient.carried or patient.escaped or patient.locker >= 0:
                continue
            helpers = [h for h in room.actors.values()
                       if h.id != patient.id and h.team == 'survivor' and h.mending and h.mend_id == patient.id
                       and h.hp > 0 and not h.dead and not h.hooked and not h.carried and h.locker < 0
                       and math.hypot(h.x - patient.x, h.z - patient.z) < 2.5]
            rate = min(2, len(helpers)) * 1.5
            if patient.using and patient.item == 'aptechka' and (patient.charges > 0 or patient.dev_inf) and patient.hp == 1:
                rate += 1.
                if not patient.dev_inf:
                    patient.charges = max(0., patient.charges - TICK)
            if rate > 0:
                patient.mend_progress += rate * TICK
                if patient.mend_progress >= HEAL_NEED:
                    patient.hp += 1
                    patient.mend_progress = 0.
                    if patient.hp == 1:
                        patient.dying_at = 0.
                    for h in helpers:
                        h.bp += 500
                    await self._sfx(room, 'mend', patient.x, patient.z)

        for s in room.actors.values():
            if s.carried and s.carrier in room.actors:
                c = room.actors[s.carrier]
                s.x, s.z, s.yaw = c.x, c.z, c.yaw
                if now >= s.wiggle_pause:
                    s.wiggle += TICK
                if not s.sk_on and now >= s.sk_next:
                    self._skill_spawn(s, 'wiggle', now)
                    if s.dev_auto:
                        self._skill_apply(room, s, 'great', now)
                if s.wiggle >= WIGGLE_NEED:
                    s.carried, s.carrier = False, None
                    s.hp, s.wiggle, s.sk_on = 1, 0., False
                    s.sprint_until = now + HIT_T
                    s.x, s.z = self._free(room, s, s.x, s.z)
                    s.vault_seq += 1
                    c.swing_ready = now + .8
                    s.bp += 500
                    await self._sfx(room, 'wiggle_free', s.x, s.z)
            elif s.carried:
                s.carried, s.carrier = False, None

        for s in room.actors.values():
            if s.team == 'survivor' and s.hp == 0 and not s.dead and not s.hooked and not s.carried and not s.escaped:
                if s.dying_at and now - s.dying_at > BLEED:
                    self._take(room, s, now)

        for s in room.actors.values():
            if s.hooked and not s.dead:
                elapsed = now - s.hook_at
                if s.hook_stage == 0:
                    if elapsed >= diff['hook']:
                        s.hook_stage, s.hook_at = 1, now
                        s.struggle_fails, s.sk_next = 0, now + 1.5
                else:
                    if not s.sk_on and now >= s.sk_next:
                        self._skill_spawn(s, 'struggle', now)
                        if s.dev_auto:
                            self._skill_apply(room, s, 'great', now)
                    if elapsed >= diff['hook']:
                        self._take(room, s, now)

        if k:
            for s in room.actors.values():
                if s.team != 'survivor' or s.dead or s.escaped or s.hooked or s.carried or s.locker >= 0:
                    continue
                if now - s.idle_at > CROW_IDLE and now >= s.crow_at:
                    s.crow_at = now + CROW_EVERY
                    await self._sfx_to(room, k.id, 'noise', s.x, s.z)
                    await self._sfx_to(room, k.id, 'crow', s.x, s.z)

        done = sum(1 for g in room.gens if g.done)
        if done >= room.need_gens and not room.powered:
            room.powered = True
            await self._sfx(room, 'powered', 50, 50)

        surv = [a for a in room.actors.values() if a.team == 'survivor']
        alive = [a for a in surv if not a.dead and not a.escaped]
        if len(alive) == 1 and room.hatch is None and len(surv) > 1:
            spot = random.choice(HATCHES)
            room.hatch = {'x': spot[0], 'z': spot[1]}
            await self._sfx(room, 'hatch', spot[0], spot[1])

        if room.powered:
            for i, gate in enumerate(room.gates):
                if gate.open:
                    continue
                crew = [a for a in room.actors.values()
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
            for a in room.actors.values():
                if a.team != 'survivor' or a.dead or a.escaped or a.hooked or a.carried or a.locker >= 0:
                    continue
                for gate in room.gates:
                    if gate.open and math.hypot(a.x - gate.x, a.z - gate.z) < 2.6:
                        a.escaped, a.escape_way = True, 'gate'
                        a.bp += 5000
                        room.escapes_total += 1
                        await self._sfx(room, 'escape', a.x, a.z)

        if room.collapse_end and now >= room.collapse_end:
            for s in room.actors.values():
                if s.team == 'survivor' and not s.dead and not s.escaped:
                    self._take(room, s, now)
            room.collapse_end = 0.

        if surv and not alive:
            room.phase = 'over'
            room.winner = 'survivors' if any(a.escaped for a in surv) else 'killer'
            room.live = False
            await self._push(room)

    def _snap(self, room, my_id):
        me = room.actors.get(my_id)
        kview = bool(me and me.team == 'killer')
        lobby = room.phase == 'lobby'
        now = time.time()
        killer = room.actors.get(room.killer) if room.killer else None
        reveal = bool(me and me.dev_reveal)
        people = []
        for pid, a in room.actors.items():
            row = {'slot': a.slot, 'nick': a.nick, 'team': 'survivor' if lobby else a.team,
                   'me': pid == my_id, 'host': pid == room.host,
                   'is_killer': False if lobby else pid == room.killer,
                   'bp': a.bp, 'rank': rank_of(a.bp)}
            if a.dead or a.escaped:
                row.update({'dead': a.dead, 'escaped': a.escaped, 'way': a.escape_way,
                            'hp': a.hp, 'hooks': a.hooks_done})
                people.append(row)
                continue
            if not kview and not reveal and a.team == 'killer' and a.veiled and me and not lobby:
                if math.hypot(a.x - me.x, a.z - me.z) > 5.:
                    continue
            ghost = False
            if a.locker >= 0 and not (reveal and (kview or a.id == my_id)):
                row.update({'dead': False, 'escaped': False, 'hp': a.hp, 'locker': a.locker,
                            'hidden': True, 'hooks': a.hooks_done})
                people.append(row)
                continue
            if a.locker >= 0:
                ghost = True
            row.update({
                'x': round(a.x, 2), 'z': round(a.z, 2), 'yaw': round(a.yaw, 3),
                'hp': a.hp if a.team == 'survivor' else None,
                'running': a.running, 'crouching': a.crouching, 'fixing': a.fixing,
                'mending': a.mending, 'using': a.using,
                'swinging': now < a.swinging, 'lunging': a.lunging,
                'veiled': a.veiled, 'unveiling': now < a.unveil_until,
                'stunned': now < a.stun_until, 'vaulting': now < a.vault_until,
                'caught': now < a.caught_until, 'rushing': now < a.rush_until,
                'hooked': a.hooked, 'stage': a.hook_stage if a.hooked else None,
                'carried': a.carried, 'carried_by_me': bool(a.carried and a.carrier == my_id),
                'crawling': a.team == 'survivor' and a.hp == 0,
                'dead': False, 'escaped': False, 'hooks': a.hooks_done,
                'monster': a.monster, 'locker': a.locker, 'vault_seq': a.vault_seq,
                'bloodlust': round(self._bl(a), 1) if a.team == 'killer' else 0,
                'channel': a.channel, 'ghost': ghost,
                'emote': a.emote if now < a.emote_until else '',
            })
            if (kview or reveal) and a.team == 'survivor':
                row['scratches'] = a.scratches
            if pid == my_id:
                row['skill'] = {'on': a.sk_on, 'kind': a.sk_kind, 'at': a.sk_at, 'v': SKILL_V,
                                'good': a.sk_good, 'great': a.sk_great, 'res': a.sk_result,
                                'seq': a.sk_seq, 'dur': SKILL_T}
                row['mend'] = round(a.mend_progress, 1)
                row['wiggle'] = round(a.wiggle, 1)
                row['blinded'] = now < a.blind_until
                row['tired'] = max(0., a.tired_until - now)
                row['noclip'] = a.dev_noclip
                row['item'] = {'id': a.item, 'charges': round(a.charges, 1), 'max': ITEMS[a.item]['charges']}
                if a.team == 'killer':
                    row['power'] = {'kind': MONSTERS[a.monster]['power'], 'veiled': a.veiled,
                                    'veil_cd': max(0., a.veil_ready - now),
                                    'trap_cd': max(0., a.trap_ready - now), 'traps': len(room.traps),
                                    'rush_cd': max(0., a.rush_ready - now),
                                    'unveiling': now < a.unveil_until,
                                    'swing_cd': max(0., a.swing_ready - now)}
            people.append(row)

        terror = None
        if me and me.team == 'survivor' and killer and not killer.veiled and not lobby:
            d = math.hypot(killer.x - me.x, killer.z - me.z)
            if d < TERROR:
                terror = round(d, 1)

        lockers = []
        for l in room.lockers:
            e = {'id': l.id, 'x': l.x, 'z': l.z, 'open': now - l.opened < 1.2, 'mine': l.who == my_id}
            if (kview or reveal) and l.who and me and math.hypot(l.x - me.x, l.z - me.z) < 4.5:
                e['breath'] = True
            lockers.append(e)

        snap = {
            'version': room.version, 'tick': room.tick, 'phase': room.phase, 'server_t': now,
            'my_id': my_id, 'my_slot': me.slot if me else None,
            'my_team': 'survivor' if lobby else (me.team if me else None),
            'host_slot': room.actors[room.host].slot if room.host in room.actors else None,
            'killer_slot': None if lobby else (room.actors[room.killer].slot if room.killer in room.actors else None),
            'winner': room.winner, 'difficulty': room.difficulty,
            'prep_left': max(0., room.prep_end - now) if room.phase == 'prep' else 0.,
            'collapse_left': max(0., room.collapse_end - now) if room.collapse_end else 0.,
            'people': people,
            'gens': [{'id': g.id, 'x': g.x, 'z': g.z, 'pct': round(g.pct, 1), 'done': g.done,
                      'reg': g.regressing, 'crew': sum(1 for a in room.actors.values() if a.fixing and a.fix_id == g.id)}
                     for g in room.gens],
            'need_gens': room.need_gens, 'powered': room.powered,
            'gates': [{'x': g.x, 'z': g.z, 'pct': round(g.pct, 1), 'open': g.open} for g in room.gates],
            'hooks': [{'x': h[0], 'z': h[1]} for h in HOOKS],
            'pallets': [{'id': p.id, 'x': p.x, 'z': p.z, 'yaw': p.yaw, 'state': p.state} for p in room.pallets],
            'traps': [{'id': t.id, 'x': round(t.x, 2), 'z': round(t.z, 2)} for t in room.traps],
            'lockers': lockers,
            'chests': [{'id': c.id, 'x': c.x, 'z': c.z, 'opened': c.opened} for c in room.chests],
            'totems': [{'id': t.id, 'x': t.x, 'z': t.z, 'hexed': t.hexed, 'gone': t.gone} for t in room.totems],
            'hatch': room.hatch,
            'hexed': any(t.hexed and not t.gone for t in room.totems),
            'windows': WINDOWS, 'walls': WALLS, 'cover': COVER, 'size': SIZE, 'edge': EDGE,
            'terror': terror, 'terror_r': TERROR,
            'monsters': MONSTERS, 'items': ITEMS, 'difficulties': DIFFICULTY,
            'stats': {'time': max(0., now - room.began) if room.began else 0.,
                      'gens': sum(1 for g in room.gens if g.done), 'need': room.need_gens,
                      'hooks': room.hooks_total, 'escapes': room.escapes_total, 'taken': room.taken_total,
                      'survivors': sum(1 for a in room.actors.values() if a.team == 'survivor')},
        }
        if me and room.host == my_id:
            snap['dev'] = {'noclip': me.dev_noclip, 'god': me.dev_god, 'reveal': me.dev_reveal,
                           'auto': me.dev_auto, 'inf': me.dev_inf, 'nocd': me.def_nocd,
                           'speed': me.dev_speed}
            if lobby:
                snap['killer_pick'] = room.killer_pick
        return snap


engine = Engine()