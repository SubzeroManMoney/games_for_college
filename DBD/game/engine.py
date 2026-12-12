# game/engine.py
"""МОРОК — authoritative simulation for an asymmetric folk-horror trial.

Everything that decides an outcome lives here: damage, hooks, pallets, vaults,
skill checks, items, powers, scoring. Clients only send intentions.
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

# ---------------------------------------------------------------- world layout
# Walls are SOLID rectangles. Windows are holes cut in the *render* only, so a
# window can never be walked through — it must be vaulted.
WALLS = [
    {'x': 0, 'z': 0, 'w': SIZE, 'h': 1}, {'x': 0, 'z': SIZE - 1, 'w': SIZE, 'h': 1},
    {'x': 0, 'z': 0, 'w': 1, 'h': SIZE}, {'x': SIZE - 1, 'z': 0, 'w': 1, 'h': SIZE},
    # cabin A
    {'x': 16, 'z': 16, 'w': 12, 'h': 1}, {'x': 16, 'z': 25, 'w': 12, 'h': 1},
    {'x': 16, 'z': 16, 'w': 1, 'h': 10}, {'x': 27, 'z': 16, 'w': 1, 'h': 10},
    # cabin B
    {'x': 66, 'z': 20, 'w': 14, 'h': 1}, {'x': 66, 'z': 31, 'w': 14, 'h': 1},
    {'x': 79, 'z': 20, 'w': 1, 'h': 12}, {'x': 66, 'z': 20, 'w': 1, 'h': 12},
    # long ruin
    {'x': 42, 'z': 50, 'w': 18, 'h': 2},
    # cabin C
    {'x': 24, 'z': 68, 'w': 12, 'h': 1}, {'x': 24, 'z': 77, 'w': 12, 'h': 1},
    {'x': 24, 'z': 68, 'w': 1, 'h': 10}, {'x': 35, 'z': 68, 'w': 1, 'h': 10},
    # cabin D
    {'x': 70, 'z': 70, 'w': 12, 'h': 1}, {'x': 70, 'z': 79, 'w': 12, 'h': 1},
    {'x': 70, 'z': 70, 'w': 1, 'h': 10}, {'x': 81, 'z': 70, 'w': 1, 'h': 10},
]
COVER = [
    {'x': 10, 'z': 44, 'w': 6, 'h': 2}, {'x': 86, 'z': 48, 'w': 6, 'h': 2},
    {'x': 46, 'z': 84, 'w': 8, 'h': 2}, {'x': 52, 'z': 26, 'w': 6, 'h': 2},
    {'x': 30, 'z': 40, 'w': 2, 'h': 6}, {'x': 62, 'z': 60, 'w': 2, 'h': 6},
]
WINDOWS = [
    {'x': 22, 'z': 25.5, 'nx': 0, 'nz': 1},
    {'x': 66.5, 'z': 26, 'nx': 1, 'nz': 0},
    {'x': 51, 'z': 51, 'nx': 0, 'nz': 1},
    {'x': 35.5, 'z': 73, 'nx': 1, 'nz': 0},
    {'x': 76, 'z': 70.5, 'nx': 0, 'nz': 1},
]
PALLETS = [(22, 30, 0), (33, 20, 90), (60, 26, 90), (72, 36, 0), (46, 46, 0), (56, 56, 0),
           (30, 64, 90), (40, 72, 0), (66, 66, 90), (78, 64, 0), (12, 58, 0), (88, 36, 90)]
LOCKERS = [(18, 18), (26, 24), (68, 22), (78, 30), (26, 70), (34, 76), (72, 72), (80, 78)]
CHESTS = [(12, 34), (90, 58), (40, 62), (62, 88), (50, 32)]
TOTEMS = [(14, 80), (88, 16), (54, 94)]
HATCHES = [(50, 44), (28, 50), (74, 56)]
GENS = [(8, 8), (92, 8), (8, 92), (92, 92), (50, 74), (20, 50), (82, 64)]
HOOKS = [(30, 12), (72, 14), (14, 70), (88, 72), (50, 60)]
GATES = [(0, 50), (SIZE, 50)]
SPAWN_S = [(48, 12), (51, 12), (54, 12), (57, 12)]
SPAWN_K = (50, 88)

MONSTERS = {
    'morok': {'name': 'Морок', 'power': 'veil', 'tag': 'Пелена',
              'desc': 'Уходит в пелену: невидим и быстр, но не может бить. Выход из пелены оглушает вас на миг.'},
    'kapkan': {'name': 'Капканщик', 'power': 'traps', 'tag': 'Капканы',
               'desc': 'Ставит до трёх капканов. Капкан калечит и держит жертву на месте.'},
    'kolotun': {'name': 'Колотун', 'power': 'rush', 'tag': 'Налёт',
                'desc': 'Налёт: сбивает жертву насмерть и щепит паллеты на пути.'},
}
ITEMS = {
    'aptechka': {'name': 'Аптечка', 'charges': 24.0, 'desc': 'Держите Q — лечите себя сами.'},
    'instrumenty': {'name': 'Инструменты', 'charges': 20.0, 'desc': 'Держите Q у генератора — ремонт быстрее.'},
    'fonar': {'name': 'Фонарь', 'charges': 16.0, 'desc': 'Держите Q — слепит монстра в узком конусе.'},
}
DIFFICULTY = {
    'krotkiy': {'name': 'Кроткий', 'gen': 1.3, 'killer': 0.94, 'hook': 75.0,
                'desc': 'Генераторы чинятся быстрее, монстр медленнее, на хуке больше времени.'},
    'obychnyy': {'name': 'Обычный', 'gen': 1.0, 'killer': 1.0, 'hook': 60.0,
                 'desc': 'Ровный поединок. Так задумано.'},
    'koshmar': {'name': 'Кошмар', 'gen': 0.85, 'killer': 1.06, 'hook': 45.0,
                'desc': 'Монстр быстрее, хук короче, генераторы упрямее.'},
}

TICK = 0.05
PREP = 22.0
AFK_DROP = 30.0
MAX_PLAYERS = 5
S_RUN, S_WALK, S_CROUCH, S_CRAWL = 4.0, 2.26, 1.13, 0.7
HIT_SPRINT, HIT_SPRINT_T = 6.0, 1.6
K_BASE, K_CARRY, VEIL_SPEED = 4.6, 4.0, 6.0
SWING_T, SWING_R = 0.3, 2.4
LUNGE_T, LUNGE_R, LUNGE_DASH = 0.5, 3.4, 2.6
CD_HIT, CD_MISS, CONE = 2.7, 1.5, math.pi / 2.4
VEIL_CD, UNVEIL_T = 2.5, 1.0
TRAP_CD, TRAP_MAX, TRAP_HOLD = 4.0, 3, 3.0
RUSH_CD, RUSH_T, RUSH_V = 12.0, 0.6, 14.0
GEN_CHARGES = 90.0
GEN_REGRESS = 0.25 / GEN_CHARGES * 100.0
GEN_STALL = 3.0
SKILL_T = 1.5
SKILL_V = TAU / SKILL_T
GOOD_W, GREAT_W, FORGIVE, GRACE = 1.0, 0.26, 0.08, 0.35
BLEED_OUT = 240.0
HEAL_NEED = 16.0
GATE_T = 20.0
TERROR = 32.0
SCRATCH_T = 10.0
WIGGLE_NEED, WIGGLE_PAUSE = 20.0, 2.0
BLOODLUST_R, BLOODLUST_STEPS = 16.0, (12.0, 24.0, 36.0)
COLLAPSE = 120.0
PALLET_STUN, PALLET_BREAK = 2.0, 1.5
VAULT_S, VAULT_K = 0.5, 1.5
DISARM_T, CHEST_T, TOTEM_T = 1.5, 8.0, 14.0
BLIND_T = 1.2
CROW_IDLE, CROW_EVERY = 12.0, 8.0
RANKS = ((0, 'Заблудший'), (6000, 'Выживший'), (14000, 'Упрямый'),
         (24000, 'Знающий тропы'), (36000, 'МорОк'))


def rank_of(bp):
    name = RANKS[0][1]
    for need, title in RANKS:
        if bp >= need:
            name = title
    return name


def in_arc(a, start, end, pad=0.0):
    a %= TAU
    start, end = (start - pad) % TAU, (end + pad) % TAU
    return start <= a <= end if start <= end else (a >= start or a <= end)


@dataclass
class Actor:
    id: str
    nick: str
    chan: str
    slot: int
    team: str = 'survivor'
    monster: str = 'morok'
    x: float = 50.0
    z: float = 50.0
    yaw: float = 0.0
    hp: int = 2
    running: bool = False
    crouching: bool = False
    fixing: bool = False
    fix_id: Optional[str] = None
    mending: bool = False
    mend_id: Optional[str] = None
    mend_progress: float = 0.0
    gate_id: int = -1
    carried: bool = False
    carrier: Optional[str] = None
    wiggle: float = 0.0
    wiggle_pause: float = 0.0
    hooked: bool = False
    hook_id: int = -1
    hook_stage: int = 0
    hook_at: float = 0.0
    struggle_fails: int = 0
    dying_at: float = 0.0
    dead: bool = False
    escaped: bool = False
    escape_way: str = ''
    veiled: bool = False
    veil_ready: float = 0.0
    unveil_until: float = 0.0
    trap_ready: float = 0.0
    rush_ready: float = 0.0
    rush_until: float = 0.0
    rush_dir: tuple = (0.0, 0.0)
    blind_until: float = 0.0
    caught_until: float = 0.0
    swinging: bool = False
    lunging: bool = False
    swing_ready: float = 0.0
    sprint_until: float = 0.0
    chase: float = 0.0
    hooks_done: int = 0
    stun_until: float = 0.0
    vault_until: float = 0.0
    vault_ready: float = 0.0
    vault_seq: int = 0
    channel: Optional[dict] = None
    locker: int = -1
    item: str = 'aptechka'
    charges: float = ITEMS['aptechka']['charges']
    using: bool = False
    burst_until: float = 0.0
    tired_until: float = 0.0
    was_running: bool = False
    idle_at: float = 0.0
    crow_at: float = 0.0
    bp: int = 0
    seen: float = 0.0
    last_input: float = 0.0
    scratches: list = field(default_factory=list)
    sk_on: bool = False
    sk_kind: str = ''
    sk_at: float = 0.0
    sk_good: tuple = (0.0, 0.0)
    sk_great: tuple = (0.0, 0.0)
    sk_result: str = ''
    sk_seq: int = 0
    sk_next: float = 0.0


@dataclass
class Gen:
    id: str
    x: float
    z: float
    pct: float = 0.0
    done: bool = False
    regressing: bool = False
    stall_until: float = 0.0


@dataclass
class Gate:
    x: float
    z: float
    pct: float = 0.0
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
    opened: float = 0.0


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
    prep_end: float = 0.0
    began: float = 0.0
    powered: bool = False
    collapse_end: float = 0.0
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

    # ------------------------------------------------------------ plumbing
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
                return None, 'Испытание уже идёт. Дождитесь итога и войдите снова.'
            if len(room.actors) >= MAX_PLAYERS:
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

    # ------------------------------------------------------------ lobby knobs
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
            if not room or room.host != pid or value not in DIFFICULTY:
                return
            if room.phase not in ('lobby', 'prep'):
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
        room.killer_pick = pick
        room.killer = ids[pick]
        for pid, a in room.actors.items():
            a.team = 'killer' if pid == room.killer else 'survivor'

    def _place(self, room):
        now = time.time()
        spawns = list(SPAWN_S)
        for a in room.actors.values():
            a.hp = 2
            a.dead = a.escaped = a.hooked = a.carried = a.veiled = False
            a.escape_way = ''
            a.fixing = a.mending = a.swinging = a.using = False
            a.fix_id = a.mend_id = a.carrier = None
            a.gate_id = -1
            a.sk_on = False
            a.scratches = []
            a.wiggle = a.mend_progress = a.chase = 0.0
            a.hook_stage = a.struggle_fails = a.hooks_done = 0
            a.stun_until = a.vault_until = a.vault_ready = 0.0
            a.blind_until = a.caught_until = a.rush_until = 0.0
            a.channel = None
            a.locker = -1
            a.swing_ready = a.sprint_until = 0.0
            a.veil_ready = a.unveil_until = a.trap_ready = a.rush_ready = 0.0
            a.burst_until = a.tired_until = 0.0
            a.charges = ITEMS[a.item]['charges']
            a.idle_at = now
            a.crow_at = 0.0
            a.last_input = 0.0
            a.vault_seq += 1
            if a.team == 'killer':
                a.x, a.z = SPAWN_K
                a.yaw = math.pi
            else:
                sx, sz = spawns.pop(0) if spawns else (50 + random.randint(-3, 3), 14)
                a.x, a.z = float(sx), float(sz)
                a.yaw = 0.0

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
            room.traps = []
            room.hatch = None
            self._place(room)
            for a in room.actors.values():
                a.bp = 0
            room.phase = 'prep'
            room.prep_end = time.time() + PREP
            room.began = time.time()
            room.powered = False
            room.collapse_end = 0.0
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
            room.collapse_end = 0.0
            room.hooks_total = room.escapes_total = room.taken_total = 0
            for a in room.actors.values():
                a.team = 'survivor'
                a.bp = 0
                a.locker = -1
                a.x, a.z = 50.0, 50.0
                a.vault_seq += 1
            self._wake(room)
            room.version += 1
            await self._push(room)

    async def dev(self, rid, pid, action):
        async with self._get_lock():
            room = self.rooms.get(rid)
            if not room or room.host != pid:
                return
            me = room.actors.get(pid)
            if not me:
                return
            now = time.time()
            if action == 'gen':
                g = next((g for g in room.gens if not g.done), None)
                if g:
                    g.pct, g.done = 100.0, True
                    await self._sfx(room, 'gen_done', g.x, g.z)
            elif action == 'power':
                for g in room.gens:
                    g.pct, g.done = 100.0, True
                room.powered = True
                await self._sfx(room, 'powered', 50, 50)
            elif action == 'heal':
                for a in room.actors.values():
                    if a.team == 'survivor' and not a.dead:
                        a.hp, a.mend_progress = 2, 0.0
            elif action == 'skill':
                if me.team == 'survivor':
                    self._skill_spawn(me, 'gen', now)
                    await self._sfx_to(room, me.id, 'skill_warn', me.x, me.z)
            elif action == 'pallets_down':
                for p in room.pallets:
                    if p.state == 'up':
                        p.state = 'down'
            elif action == 'pallets_up':
                for p in room.pallets:
                    p.state = 'up'
            elif action == 'hatch':
                spot = random.choice(HATCHES)
                room.hatch = {'x': spot[0], 'z': spot[1]}
                await self._sfx(room, 'hatch', spot[0], spot[1])
            elif action == 'cleanse':
                for t in room.totems:
                    if t.hexed and not t.gone:
                        t.gone = True
                        await self._sfx(room, 'totem', t.x, t.z)
            elif action == 'gate_tp':
                if room.gates:
                    me.x, me.z = room.gates[0].x + 4, room.gates[0].z
                    me.vault_seq += 1
            elif action == 'stun':
                if me.team == 'killer':
                    me.stun_until = now + PALLET_STUN
            room.version += 1
            await self._push(room)

    # ------------------------------------------------------------ intentions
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
                a.burst_until = now + 3.0
                a.tired_until = now + 40.0
            a.was_running = a.running

            frozen = (now < a.stun_until or now < a.vault_until or now < a.caught_until
                      or now < a.rush_until or a.locker >= 0)
            dx, dz = inp.get('dx', 0), inp.get('dz', 0)
            if not isinstance(dx, (int, float)) or not isinstance(dz, (int, float)):
                dx = dz = 0
            dx, dz = max(-1.0, min(1.0, float(dx))), max(-1.0, min(1.0, float(dz)))
            mag = math.hypot(dx, dz)
            if mag > 1:
                dx, dz = dx / mag, dz / mag
            dt = min(0.2, max(0.0, now - a.last_input)) if a.last_input else TICK
            a.last_input = now
            if not frozen:
                v = self._speed(room, a, now)
                nx, nz = self._slide(room, a, a.x + dx * v * dt, a.z + dz * v * dt)
                a.x = max(0.6, min(SIZE - 0.6, nx))
                a.z = max(0.6, min(SIZE - 0.6, nz))
                if mag > 0.05:
                    a.idle_at = now
            if a.team == 'survivor' and a.running and a.hp > 0 and mag > 0 and not frozen:
                a.scratches.append((round(a.x, 2), round(a.z, 2), now))
            if a.scratches:
                a.scratches = [s for s in a.scratches if now - s[2] < SCRATCH_T]

            act = inp.get('action')
            if act in ('swing', 'lunge') and a.team == 'killer':
                if not frozen:
                    self._swing(room, a, now, act == 'lunge')
            elif act == 'interact' and not (now < a.stun_until or now < a.vault_until or now < a.caught_until):
                await self._interact(room, a, now)
            elif act == 'power' and a.team == 'killer' and not frozen:
                await self._power(room, a, now)
            elif act == 'release':
                self._drop_hold(a)

            a.using = bool(inp.get('item')) and a.team == 'survivor' and a.charges > 0 and not frozen
            if a.using and a.item == 'fonar':
                k = room.actors.get(room.killer) if room.killer else None
                if k and not k.veiled:
                    vx, vz = k.x - a.x, k.z - a.z
                    if math.hypot(vx, vz) < 12:
                        off = (math.atan2(vx, vz) - a.yaw + math.pi) % TAU - math.pi
                        if abs(off) < 0.45:
                            k.blind_until = now + BLIND_T
                            a.charges = max(0.0, a.charges - TICK * 2)

            if a.team == 'survivor' and a.hp > 0 and inp.get('hold') and not frozen:
                g = self._near_gen(room, a)
                if g:
                    if not a.fixing:
                        a.sk_next = now + random.uniform(3, 7)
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

    def _bloodlust(self, a):
        t = a.chase
        return 0.6 if t > BLOODLUST_STEPS[2] else 0.4 if t > BLOODLUST_STEPS[1] else 0.2 if t > BLOODLUST_STEPS[0] else 0.0

    def _speed(self, room, a, now):
        if a.team == 'killer':
            mult = DIFFICULTY[room.difficulty]['killer']
            if now < a.blind_until:
                return K_BASE * 0.45 * mult
            if a.veiled:
                return VEIL_SPEED * mult
            if now < a.unveil_until:
                return K_BASE * 0.4 * mult
            if any(s.carried and s.carrier == a.id for s in room.actors.values()):
                return K_CARRY * 1.12 * mult
            return (K_BASE + self._bloodlust(a)) * mult
        if a.hp == 0:
            return S_CRAWL
        if a.running and now < a.sprint_until:
            return HIT_SPRINT
        if a.running and now < a.burst_until:
            return S_RUN * 1.5
        if a.crouching:
            return S_CROUCH
        if a.running:
            return S_RUN
        return S_WALK

    def _swing(self, room, a, now, lunge):
        if a.swinging or a.veiled or now < a.swing_ready or now < a.unveil_until:
            return
        if any(s.carried and s.carrier == a.id for s in room.actors.values()):
            return
        a.swinging, a.lunging = True, lunge
        if lunge:
            nx, nz = self._slide(room, a, a.x + math.sin(a.yaw) * LUNGE_DASH, a.z + math.cos(a.yaw) * LUNGE_DASH)
            a.x, a.z = max(0.6, min(SIZE - 0.6, nx)), max(0.6, min(SIZE - 0.6, nz))
        asyncio.create_task(self._land(room.id, a.id, now + (LUNGE_T if lunge else SWING_T), lunge))

    async def _land(self, rid, kid, when, lunge):
        await asyncio.sleep(max(0.0, when - time.time()))
        async with self._get_lock():
            room = self.rooms.get(rid)
            if not room or kid not in room.actors or room.phase != 'trial':
                return
            k = room.actors[kid]
            k.swinging = k.lunging = False
            now = time.time()
            reach = LUNGE_R if lunge else SWING_R
            landed = False
            for pid, s in room.actors.items():
                if pid == kid or s.team != 'survivor':
                    continue
                if s.dead or s.escaped or s.hooked or s.carried or s.locker >= 0:
                    continue
                vx, vz = s.x - k.x, s.z - k.z
                if math.hypot(vx, vz) > reach:
                    continue
                off = (math.atan2(vx, vz) - k.yaw + math.pi) % TAU - math.pi
                if abs(off) > CONE:
                    continue
                self._hurt(room, s, now)
                k.bp += 500 if s.hp else 750
                landed = True
                await self._sfx(room, 'cry', s.x, s.z)
                await self._sfx(room, 'hit' if s.hp else 'down', s.x, s.z)
                break
            k.swing_ready = now + (CD_HIT if landed else CD_MISS)
            if not landed:
                await self._sfx(room, 'whiff', k.x, k.z)
            room.version += 1
            await self._push(room)

    def _hurt(self, room, s, now):
        if s.hp == 2:
            s.hp = 1
        elif s.hp == 1:
            s.hp = 0
            s.dying_at = now
        s.sprint_until = now + HIT_SPRINT_T
        s.fixing, s.fix_id = False, None
        s.mending, s.mend_id = False, None
        s.channel = None

    async def _power(self, room, a, now):
        power = MONSTERS[a.monster]['power']
        if power == 'veil':
            if now >= a.veil_ready and not a.swinging:
                a.veiled = not a.veiled
                if a.veiled:
                    a.veil_ready = now + 1.0
                    await self._sfx(room, 'veil_on', a.x, a.z)
                else:
                    a.unveil_until = now + UNVEIL_T
                    a.veil_ready = now + VEIL_CD
                    await self._sfx(room, 'veil_off', a.x, a.z)
        elif power == 'traps':
            if now >= a.trap_ready and len(room.traps) < TRAP_MAX:
                room.traps.append(Trap(id=room.trap_seq,
                                       x=a.x + math.sin(a.yaw) * 1.2,
                                       z=a.z + math.cos(a.yaw) * 1.2))
                room.trap_seq += 1
                a.trap_ready = now + TRAP_CD
                await self._sfx(room, 'trap_set', a.x, a.z)
        elif power == 'rush':
            if now >= a.rush_ready:
                a.rush_until = now + RUSH_T
                a.rush_dir = (math.sin(a.yaw), math.cos(a.yaw))
                a.rush_ready = now + RUSH_CD
                a.veiled = False
                await self._sfx(room, 'rush', a.x, a.z)

    async def _interact(self, room, a, now):
        if a.locker >= 0:
            lk = next((l for l in room.lockers if l.id == a.locker), None)
            if lk:
                lk.who = None
                a.x, a.z = self._free(room, a, lk.x, lk.z + 1.5)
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
                    held.struggle_fails, held.wiggle = 0, 0.0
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
                    s.wiggle = 0.0
                    s.sk_next = now + 2.0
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
                           and math.hypot(s.x - a.x, s.z - a.z) < 2.5), None)
            if fallen:
                fallen.carried, fallen.carrier = True, a.id
                fallen.fixing = fallen.mending = False
                fallen.channel = None
                fallen.wiggle = 0.0
                fallen.sk_next = now + 2.0
                await self._sfx(room, 'lift', a.x, a.z)
                return
            pl = self._near_pallet(room, a, 'down')
            if pl:
                dur = PALLET_BREAK * 0.8
                a.channel = {'kind': 'break', 'at': now, 'dur': dur}
                asyncio.create_task(self._break_done(room.id, a.id, pl.id, now + dur))
                await self._sfx(room, 'break_start', a.x, a.z)
                return
            w = self._near_window(room, a)
            if w and now >= a.vault_ready:
                self._vault(room, a, now, w, VAULT_K)
                return
            g = self._near_gen(room, a)
            if g and not g.done and g.pct > 0:
                g.pct = max(0.0, g.pct - 5.0)
                g.regressing = True
                a.bp += 100
                await self._sfx(room, 'kick', g.x, g.z)
            return

        # survivor
        if room.hatch and math.hypot(a.x - room.hatch['x'], a.z - room.hatch['z']) < 2.2:
            a.escaped, a.escape_way = True, 'hatch'
            a.bp += 5000
            room.escapes_total += 1
            await self._sfx(room, 'escape', a.x, a.z)
            return
        hooked = next((s for s in room.actors.values()
                       if s.team == 'survivor' and s.hooked and not s.dead
                       and math.hypot(s.x - a.x, s.z - a.z) < 2.5), None)
        if hooked:
            hooked.hooked, hooked.hook_id = False, -1
            hooked.hp = 1
            hooked.hook_stage, hooked.struggle_fails = 0, 0
            hooked.sk_on = False
            hooked.sprint_until = now + HIT_SPRINT_T
            hooked.vault_seq += 1
            a.bp += 750
            await self._sfx(room, 'unhook', hooked.x, hooked.z)
            return
        tr = self._near_trap(room, a)
        if tr:
            a.channel = {'kind': 'disarm', 'at': now, 'dur': DISARM_T}
            asyncio.create_task(self._disarm_done(room.id, a.id, tr.id, now + DISARM_T))
            return
        pl = self._near_pallet(room, a, 'up')
        if pl:
            pl.state = 'down'
            k = room.actors.get(room.killer) if room.killer else None
            if k and math.hypot(k.x - pl.x, k.z - pl.z) < 2.4:
                k.stun_until = now + PALLET_STUN
                k.channel = None
                k.swinging = False
                k.rush_until = 0.0
                a.bp += 500
                await self._sfx(room, 'stun', k.x, k.z)
            await self._sfx(room, 'pallet', pl.x, pl.z)
            return
        pl = self._near_pallet(room, a, 'down')
        if pl and now >= a.vault_ready:
            self._vault(room, a, now,
                        {'x': pl.x, 'z': pl.z,
                         'nx': math.cos(math.radians(pl.yaw)), 'nz': math.sin(math.radians(pl.yaw))},
                        VAULT_S * 0.8, loud=True)
            return
        w = self._near_window(room, a)
        if w and now >= a.vault_ready:
            self._vault(room, a, now, w, VAULT_S * 0.8, loud=True)
            return
        ch = self._near_chest(room, a)
        if ch:
            a.channel = {'kind': 'chest', 'at': now, 'dur': CHEST_T}
            asyncio.create_task(self._chest_done(room.id, a.id, ch.id, now + CHEST_T))
            return
        tt = self._near_totem(room, a)
        if tt:
            a.channel = {'kind': 'totem', 'at': now, 'dur': TOTEM_T}
            asyncio.create_task(self._totem_done(room.id, a.id, tt.id, now + TOTEM_T))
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

    # ---- vault: destination is validated free, client is told to snap
    def _free(self, room, a, x, z):
        if not self._blocked(room, a, x, z):
            return (max(0.6, min(SIZE - 0.6, x)), max(0.6, min(SIZE - 0.6, z)))
        for r in (0.4, 0.8, 1.2, 1.7, 2.2, 2.8, 3.4):
            for i in range(16):
                ang = i / 16 * TAU
                nx, nz = x + math.cos(ang) * r, z + math.sin(ang) * r
                if 0.6 <= nx <= SIZE - 0.6 and 0.6 <= nz <= SIZE - 0.6 and not self._blocked(room, a, nx, nz):
                    return (nx, nz)
        return (max(0.6, min(SIZE - 0.6, x)), max(0.6, min(SIZE - 0.6, z)))

    def _rects(self, room, a):
        rects = list(WALLS)
        if a.team == 'killer':
            for pl in room.pallets:
                if pl.state == 'down':
                    if pl.yaw == 0:
                        rects.append({'x': pl.x - 1.3, 'z': pl.z - 0.3, 'w': 2.6, 'h': 0.6})
                    else:
                        rects.append({'x': pl.x - 0.3, 'z': pl.z - 1.3, 'w': 0.6, 'h': 2.6})
        return rects

    def _blocked(self, room, a, x, z):
        r = 0.55
        for w in self._rects(room, a):
            cx = max(w['x'], min(x, w['x'] + w['w']))
            cz = max(w['z'], min(z, w['z'] + w['h']))
            if (x - cx) ** 2 + (z - cz) ** 2 < r * r:
                return True
        return False

    def _slide(self, room, a, nx, nz):
        r = 0.5
        for w in self._rects(room, a):
            cx = max(w['x'], min(nx, w['x'] + w['w']))
            cz = max(w['z'], min(nz, w['z'] + w['h']))
            dx, dz = nx - cx, nz - cz
            d2 = dx * dx + dz * dz
            if d2 < r * r:
                if d2 < 1e-6:
                    o1, o2 = (nx + r) - w['x'], (w['x'] + w['w']) - (nx - r)
                    o3, o4 = (nz + r) - w['z'], (w['z'] + w['h']) - (nz - r)
                    m = min(o1, o2, o3, o4)
                    if m == o1: nx = w['x'] - r
                    elif m == o2: nx = w['x'] + w['w'] + r
                    elif m == o3: nz = w['z'] - r
                    else: nz = w['z'] + w['h'] + r
                else:
                    d = math.sqrt(d2)
                    push = r - d
                    nx += dx / d * push
                    nz += dz / d * push
        return nx, nz

    def _vault(self, room, a, now, w, dur, loud=False):
        nx, nz = w['nx'], w['nz']
        pa = (w['x'] + nx * 2.4, w['z'] + nz * 2.4)
        pb = (w['x'] - nx * 2.4, w['z'] - nz * 2.4)
        target = pa if math.hypot(a.x - pa[0], a.z - pa[1]) > math.hypot(a.x - pb[0], a.z - pb[1]) else pb
        dest = self._free(room, a, target[0], target[1])
        a.channel = {'kind': 'vault', 'at': now, 'dur': dur}
        a.vault_until = now + dur
        asyncio.create_task(self._vault_done(room.id, a.id, dest, now + dur))
        asyncio.create_task(self._sfx(room, 'vault', a.x, a.z))
        if loud and room.killer:
            asyncio.create_task(self._sfx_to(room, room.killer, 'noise', w['x'], w['z']))

    async def _vault_done(self, rid, pid, dest, when):
        await asyncio.sleep(max(0.0, when - time.time()))
        async with self._get_lock():
            room = self.rooms.get(rid)
            if not room or pid not in room.actors:
                return
            a = room.actors[pid]
            a.channel = None
            a.vault_until = 0.0
            if a.dead or a.hooked or a.carried:
                return
            a.x, a.z = self._free(room, a, dest[0], dest[1])
            a.vault_seq += 1
            a.vault_ready = time.time() + 0.55
            room.version += 1
            await self._push(room)

    async def _break_done(self, rid, pid, plid, when):
        await asyncio.sleep(max(0.0, when - time.time()))
        async with self._get_lock():
            room = self.rooms.get(rid)
            if not room or pid not in room.actors:
                return
            a = room.actors[pid]
            a.channel = None
            if a.dead or time.time() < a.stun_until:
                return
            pl = next((p for p in room.pallets if p.id == plid), None)
            if pl and pl.state == 'down' and math.hypot(a.x - pl.x, a.z - pl.z) < 3.4:
                pl.state = 'gone'
                a.bp += 100
                await self._sfx(room, 'break', pl.x, pl.z)
            room.version += 1

    async def _disarm_done(self, rid, pid, tid, when):
        await asyncio.sleep(max(0.0, when - time.time()))
        async with self._get_lock():
            room = self.rooms.get(rid)
            if not room or pid not in room.actors:
                return
            a = room.actors[pid]
            a.channel = None
            tr = next((t for t in room.traps if t.id == tid), None)
            if tr and not a.dead and math.hypot(a.x - tr.x, a.z - tr.z) < 2.8:
                room.traps = [t for t in room.traps if t.id != tid]
                a.bp += 250
                await self._sfx(room, 'trap_off', tr.x, tr.z)
            room.version += 1

    async def _chest_done(self, rid, pid, cid, when):
        await asyncio.sleep(max(0.0, when - time.time()))
        async with self._get_lock():
            room = self.rooms.get(rid)
            if not room or pid not in room.actors:
                return
            a = room.actors[pid]
            a.channel = None
            ch = next((c for c in room.chests if c.id == cid), None)
            if ch and not ch.opened and not a.dead and math.hypot(a.x - ch.x, a.z - ch.z) < 3.0:
                ch.opened = True
                if a.charges < ITEMS[a.item]['charges'] * 0.5:
                    a.charges = ITEMS[a.item]['charges']
                else:
                    new = random.choice([k for k in ITEMS if k != a.item])
                    a.item, a.charges = new, ITEMS[new]['charges']
                a.bp += 300
                await self._sfx(room, 'chest', ch.x, ch.z)
            room.version += 1

    async def _totem_done(self, rid, pid, tid, when):
        await asyncio.sleep(max(0.0, when - time.time()))
        async with self._get_lock():
            room = self.rooms.get(rid)
            if not room or pid not in room.actors:
                return
            a = room.actors[pid]
            a.channel = None
            tt = next((t for t in room.totems if t.id == tid), None)
            if tt and not tt.gone and not a.dead and math.hypot(a.x - tt.x, a.z - tt.z) < 3.0:
                tt.gone = True
                a.bp += 1500 if tt.hexed else 400
                await self._sfx(room, 'totem', tt.x, tt.z)
            room.version += 1

    # ---- skill checks: server owns the needle, client timestamps the press
    async def skill_press(self, rid, pid, client_t=None):
        async with self._get_lock():
            room = self.rooms.get(rid)
            if not room or pid not in room.actors:
                return
            a = room.actors[pid]
            if not a.sk_on:
                return
            now = time.time()
            press = now
            if isinstance(client_t, (int, float)) and math.isfinite(client_t):
                press = min(now, max(now - 0.35, float(client_t)))
            elapsed = max(0.0, press - a.sk_at)
            if elapsed > SKILL_T + GRACE:
                return
            ang = (elapsed * SKILL_V) % TAU
            if in_arc(ang, *a.sk_great, FORGIVE * 0.5):
                res = 'great'
            elif in_arc(ang, *a.sk_good, FORGIVE):
                res = 'good'
            else:
                res = 'fail'
            self._skill_apply(room, a, res, now)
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
        a.sk_next = now + random.uniform(4, 8)
        kind, a.sk_kind = a.sk_kind, ''
        if kind == 'gen':
            g = next((g for g in room.gens if g.id == a.fix_id), None)
            if res == 'fail':
                if g:
                    g.pct = max(0.0, g.pct - 10.0)
                    g.stall_until = now + GEN_STALL
                asyncio.create_task(self._sfx(room, 'skill_fail', a.x, a.z))
                if room.killer:
                    asyncio.create_task(self._sfx_to(room, room.killer, 'noise', a.x, a.z))
                    asyncio.create_task(self._sfx_to(room, room.killer, 'skill_tell', a.x, a.z))
            else:
                if g and res == 'great':
                    g.pct = min(100.0, g.pct + 1.0)
                    a.bp += 100
                asyncio.create_task(self._sfx(room, 'skill_ok', a.x, a.z))
        elif kind == 'struggle':
            if res == 'fail':
                a.struggle_fails += 1
                a.hook_at -= 20.0
                if a.struggle_fails >= 3:
                    self._take(room, a, now)
            else:
                a.struggle_fails = 0
        elif kind == 'wiggle':
            if res == 'fail':
                a.wiggle_pause = now + WIGGLE_PAUSE
            else:
                a.wiggle += 0.6

    def _take(self, room, a, now):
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

    # ---- proximity helpers
    def _near_gen(self, room, a):
        best, bd = None, 2.6
        for g in room.gens:
            if g.done:
                continue
            d = math.hypot(a.x - g.x, a.z - g.z)
            if d < bd:
                bd, best = d, g
        return best

    def _near_mendable(self, room, a):
        best, bd = None, 2.2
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
            if math.hypot(a.x - h[0], a.z - h[1]) < 3.0:
                return i
        return -1

    def _near_gate(self, room, a):
        for i, g in enumerate(room.gates):
            if math.hypot(a.x - g.x, a.z - g.z) < 3.5:
                return i
        return -1

    def _near_pallet(self, room, a, state):
        best, bd = None, 2.1
        for p in room.pallets:
            if p.state != state:
                continue
            d = math.hypot(a.x - p.x, a.z - p.z)
            if d < bd:
                bd, best = d, p
        return best

    def _near_window(self, room, a):
        best, bd = None, 2.1
        for w in WINDOWS:
            d = math.hypot(a.x - w['x'], a.z - w['z'])
            if d < bd:
                bd, best = d, w
        return best

    def _near_trap(self, room, a):
        best, bd = None, 1.8
        for t in room.traps:
            d = math.hypot(a.x - t.x, a.z - t.z)
            if d < bd:
                bd, best = d, t
        return best

    def _near_locker(self, room, a):
        best, bd = None, 1.8
        for l in room.lockers:
            d = math.hypot(a.x - l.x, a.z - l.z)
            if d < bd:
                bd, best = d, l
        return best

    def _near_chest(self, room, a):
        best, bd = None, 2.2
        for c in room.chests:
            if c.opened:
                continue
            d = math.hypot(a.x - c.x, a.z - c.z)
            if d < bd:
                bd, best = d, c
        return best

    def _near_totem(self, room, a):
        best, bd = None, 2.2
        for t in room.totems:
            if t.gone:
                continue
            d = math.hypot(a.x - t.x, a.z - t.z)
            if d < bd:
                bd, best = d, t
        return best

    # ------------------------------------------------------------ transport
    async def _sfx(self, room, name, x, z):
        if room is None or room.layer is None:
            return
        try:
            await room.layer.group_send(room.group, {
                'type': 'game_sound',
                'data': {'type': 'sound', 'sound': name, 'x': x, 'z': z, 't': time.time()},
            })
        except Exception:
            pass

    async def _sfx_to(self, room, pid, name, x, z):
        a = room.actors.get(pid)
        if not a or not a.chan or room.layer is None:
            return
        try:
            await room.layer.send(a.chan, {
                'type': 'game_sound',
                'data': {'type': 'sound', 'sound': name, 'x': x, 'z': z, 't': time.time()},
            })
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
                    'data': {'type': 'state', 'snapshot': self._snap(room, pid)},
                })
            except Exception:
                pass

    # ------------------------------------------------------------ heartbeat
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
        for pid in [pid for pid, a in room.actors.items() if now - a.seen > AFK_DROP]:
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
                        and math.hypot(s.x - k.x, s.z - k.z) < BLOODLUST_R for s in room.actors.values())
            hauling = any(s.carried and s.carrier == k.id for s in room.actors.values())
            k.chase = k.chase + TICK if (close and not hauling) else max(0.0, k.chase - TICK * 2)
            if now < k.rush_until:
                step = RUSH_V * TICK
                nx, nz = self._slide(room, k, k.x + k.rush_dir[0] * step, k.z + k.rush_dir[1] * step)
                moved = math.hypot(nx - k.x, nz - k.z)
                k.x, k.z = nx, nz
                for pl in room.pallets:
                    if pl.state == 'down' and math.hypot(k.x - pl.x, k.z - pl.z) < 1.8:
                        pl.state = 'gone'
                        asyncio.create_task(self._sfx(room, 'break', pl.x, pl.z))
                for s in room.actors.values():
                    if s.team == 'survivor' and not s.dead and not s.hooked and not s.carried and not s.escaped and s.locker < 0:
                        if math.hypot(s.x - k.x, s.z - k.z) < 1.7:
                            s.hp = 0
                            s.dying_at = now
                            s.sprint_until = 0.0
                            s.channel = None
                            k.rush_until = 0.0
                            k.bp += 750
                            asyncio.create_task(self._sfx(room, 'down', s.x, s.z))
                            break
                if moved < step * 0.4:
                    k.rush_until = 0.0

        for t in list(room.traps):
            for s in room.actors.values():
                if s.team != 'survivor' or s.dead or s.hooked or s.carried or s.escaped or s.locker >= 0:
                    continue
                if now < s.caught_until:
                    continue
                if math.hypot(s.x - t.x, s.z - t.z) < 0.95:
                    room.traps = [q for q in room.traps if q.id != t.id]
                    s.caught_until = now + TRAP_HOLD
                    self._hurt(room, s, now)
                    s.sprint_until = 0.0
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
                eff = {1: 1.0, 2: 0.85, 3: 0.70, 4: 0.55}.get(n, 0.55)
                rate = n * eff * diff['gen']
                for a in crew:
                    if a.using and a.item == 'instrumenty' and a.charges > 0:
                        rate += 0.5
                        a.charges = max(0.0, a.charges - TICK)
                    if a.hp == 1:
                        rate += 0.09
                add = rate / GEN_CHARGES * 100.0 * TICK
                g.pct += add
                for a in crew:
                    a.bp += int(add * 12)
                g.regressing = False
                for a in crew:
                    if not a.sk_on and now >= a.sk_next:
                        self._skill_spawn(a, 'gen', now)
                        await self._sfx_to(room, a.id, 'skill_warn', a.x, a.z)
                if g.pct >= 100.0:
                    g.pct, g.done, g.regressing = 100.0, True, False
                    for a in crew:
                        a.bp += 500
                    await self._sfx(room, 'gen_done', g.x, g.z)
            elif g.regressing or (hexed and g.pct > 0):
                g.pct = max(0.0, g.pct - GEN_REGRESS * TICK * (2.0 if hexed else 1.0))
                if g.pct <= 0:
                    g.regressing = False

        for a in room.actors.values():
            if a.sk_on and now - a.sk_at > SKILL_T + GRACE:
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
            if patient.using and patient.item == 'aptechka' and patient.charges > 0 and patient.hp == 1:
                rate += 1.0
                patient.charges = max(0.0, patient.charges - TICK)
            if rate > 0:
                patient.mend_progress += rate * TICK
                if patient.mend_progress >= HEAL_NEED:
                    patient.hp += 1
                    patient.mend_progress = 0.0
                    if patient.hp == 1:
                        patient.dying_at = 0.0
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
                if s.wiggle >= WIGGLE_NEED:
                    s.carried, s.carrier = False, None
                    s.hp, s.wiggle, s.sk_on = 1, 0.0, False
                    s.sprint_until = now + HIT_SPRINT_T
                    s.vault_seq += 1
                    c.swing_ready = now + 1.0
                    s.bp += 500
                    await self._sfx(room, 'wiggle_free', s.x, s.z)
            elif s.carried:
                s.carried, s.carrier = False, None

        for s in room.actors.values():
            if s.team == 'survivor' and s.hp == 0 and not s.dead and not s.hooked and not s.carried and not s.escaped:
                if s.dying_at and now - s.dying_at > BLEED_OUT:
                    self._take(room, s, now)

        for s in room.actors.values():
            if s.hooked and not s.dead:
                elapsed = now - s.hook_at
                if s.hook_stage == 0:
                    if elapsed >= diff['hook']:
                        s.hook_stage, s.hook_at = 1, now
                        s.struggle_fails, s.sk_next = 0, now + 2.0
                else:
                    if not s.sk_on and now >= s.sk_next:
                        self._skill_spawn(s, 'struggle', now)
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
                    gate.pct += TICK * (1.09 if any(a.hp == 1 for a in crew) else 1.0)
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
                    if gate.open and math.hypot(a.x - gate.x, a.z - gate.z) < 2.2:
                        a.escaped, a.escape_way = True, 'gate'
                        a.bp += 5000
                        room.escapes_total += 1
                        await self._sfx(room, 'escape', a.x, a.z)

        if room.collapse_end and now >= room.collapse_end:
            for s in room.actors.values():
                if s.team == 'survivor' and not s.dead and not s.escaped:
                    self._take(room, s, now)
            room.collapse_end = 0.0

        if surv and not alive:
            room.phase = 'over'
            room.winner = 'survivors' if any(a.escaped for a in surv) else 'killer'
            room.live = False
            await self._push(room)

    # ------------------------------------------------------------ snapshot
    def _snap(self, room, my_id):
        me = room.actors.get(my_id)
        kview = bool(me and me.team == 'killer')
        lobby = room.phase == 'lobby'
        now = time.time()
        killer = room.actors.get(room.killer) if room.killer else None
        people = []
        for pid, a in room.actors.items():
            row = {'slot': a.slot, 'nick': a.nick,
                   'team': 'survivor' if lobby else a.team,
                   'me': pid == my_id, 'host': pid == room.host,
                   'is_killer': False if lobby else pid == room.killer,
                   'bp': a.bp, 'rank': rank_of(a.bp)}
            if a.dead or a.escaped:
                row.update({'dead': a.dead, 'escaped': a.escaped, 'way': a.escape_way,
                            'hp': a.hp, 'hooks': a.hooks_done})
                people.append(row)
                continue
            if not kview and a.team == 'killer' and a.veiled and me and not lobby:
                if math.hypot(a.x - me.x, a.z - me.z) > 5.0:
                    continue
            row.update({
                'x': round(a.x, 2), 'z': round(a.z, 2), 'yaw': round(a.yaw, 3),
                'hp': a.hp if a.team == 'survivor' else None,
                'running': a.running, 'crouching': a.crouching, 'fixing': a.fixing,
                'swinging': a.swinging, 'lunging': a.lunging, 'veiled': a.veiled,
                'unveiling': now < a.unveil_until, 'stunned': now < a.stun_until,
                'vaulting': now < a.vault_until, 'caught': now < a.caught_until,
                'rushing': now < a.rush_until, 'hooked': a.hooked,
                'stage': a.hook_stage if a.hooked else None,
                'carried': a.carried, 'carried_by_me': bool(a.carried and a.carrier == my_id),
                'crawling': a.team == 'survivor' and a.hp == 0,
                'dead': False, 'escaped': False, 'hooks': a.hooks_done,
                'monster': a.monster, 'locker': a.locker, 'vault_seq': a.vault_seq,
                'bloodlust': round(self._bloodlust(a), 1) if a.team == 'killer' else 0,
                'channel': a.channel,
            })
            if kview and a.team == 'survivor':
                row['scratches'] = a.scratches
            if pid == my_id:
                row['skill'] = {'on': a.sk_on, 'kind': a.sk_kind, 'at': a.sk_at, 'v': SKILL_V,
                                'good': a.sk_good, 'great': a.sk_great, 'res': a.sk_result,
                                'seq': a.sk_seq, 'dur': SKILL_T}
                row['mend'] = round(a.mend_progress, 1)
                row['wiggle'] = round(a.wiggle, 1)
                row['blinded'] = now < a.blind_until
                row['tired'] = max(0.0, a.tired_until - now)
                row['item'] = {'id': a.item, 'charges': round(a.charges, 1), 'max': ITEMS[a.item]['charges']}
                if a.team == 'killer':
                    row['power'] = {'kind': MONSTERS[a.monster]['power'], 'veiled': a.veiled,
                                    'veil_cd': max(0.0, a.veil_ready - now),
                                    'trap_cd': max(0.0, a.trap_ready - now), 'traps': len(room.traps),
                                    'rush_cd': max(0.0, a.rush_ready - now),
                                    'unveiling': now < a.unveil_until,
                                    'swing_cd': max(0.0, a.swing_ready - now)}
            people.append(row)

        terror = None
        if me and me.team == 'survivor' and killer and not killer.veiled and not lobby:
            d = math.hypot(killer.x - me.x, killer.z - me.z)
            if d < TERROR:
                terror = round(d, 1)

        lockers = []
        for l in room.lockers:
            entry = {'id': l.id, 'x': l.x, 'z': l.z, 'open': now - l.opened < 1.2,
                     'mine': l.who == my_id}
            if kview and l.who and me and math.hypot(l.x - me.x, l.z - me.z) < 4.5:
                entry['breath'] = True
            lockers.append(entry)

        snap = {
            'version': room.version, 'tick': room.tick, 'phase': room.phase, 'server_t': now,
            'my_id': my_id, 'my_slot': me.slot if me else None,
            'my_team': 'survivor' if lobby else (me.team if me else None),
            'host_slot': room.actors[room.host].slot if room.host in room.actors else None,
            'killer_slot': None if lobby else (room.actors[room.killer].slot if room.killer in room.actors else None),
            'winner': room.winner, 'difficulty': room.difficulty,
            'prep_left': max(0.0, room.prep_end - now) if room.phase == 'prep' else 0.0,
            'collapse_left': max(0.0, room.collapse_end - now) if room.collapse_end else 0.0,
            'people': people,
            'gens': [{'id': g.id, 'x': g.x, 'z': g.z, 'pct': round(g.pct, 1),
                      'done': g.done, 'reg': g.regressing} for g in room.gens],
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
            'windows': WINDOWS, 'walls': WALLS, 'cover': COVER, 'size': SIZE,
            'terror': terror, 'terror_r': TERROR,
            'monsters': MONSTERS, 'items': ITEMS, 'difficulties': DIFFICULTY,
            'stats': {'time': max(0.0, now - room.began) if room.began else 0.0,
                      'gens': sum(1 for g in room.gens if g.done), 'need': room.need_gens,
                      'hooks': room.hooks_total, 'escapes': room.escapes_total, 'taken': room.taken_total},
        }
        if lobby and me and room.host == my_id:
            snap['killer_pick'] = room.killer_pick
        return snap


engine = Engine()