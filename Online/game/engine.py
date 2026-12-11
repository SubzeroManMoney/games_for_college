""" game/engine.py — вся игровая логика 3D-шутера. Чистый Python, без Django.
Сервер — источник истины. Клиент шлёт только намерения. """
import math, random, threading, time, uuid
from collections import deque

TICK = 1.0 / 30.0            # симуляция 30 Гц
BROADCAST_EVERY = 2          # рассылка 15 Гц
MAX_PLAYERS = 8
ROUND_TIME = 150.0
FRAG_LIMIT = 12
WINS_NEEDED = 3
WARMUP = 6.0
INTERMISSION = 10.0
MATCH_END = 12.0
RESPAWN = 3.0
PROTECT = 1.5
TTL = 20.0                   # сколько живём без связи

GRAVITY = 20.0
JUMP_V = 7.6
SPEED = 5.4
SPRINT = 1.45
CROUCH_MUL = 0.55
PR = 0.35                    # радиус игрока
PH = 1.8                     # рост
PH_CROUCH = 1.25
EYE = 1.62
EYE_CROUCH = 1.05
STEP = 0.45                  # авто-шаг на ступеньку
ARENA = 23.4

WEAPONS = {
    "pm":     dict(name="ПМ-9",     slot=2, kind="pistol",  dmg=24, rpm=420, mag=12,  res=72,  spread=1.1, ads=0.35, recoil=0.7, reload=1.5, auto=False, pellets=1, fall=(14, 38, .55),  zoom=1.15),
    "vector": dict(name="Вихрь-9",  slot=1, kind="smg",     dmg=17, rpm=980, mag=32,  res=160, spread=1.8, ads=0.80, recoil=0.5, reload=2.0, auto=True,  pellets=1, fall=(12, 32, .50),  zoom=1.20),
    "ak":     dict(name="АК-74М",   slot=1, kind="rifle",   dmg=30, rpm=620, mag=30,  res=150, spread=1.3, ads=0.45, recoil=1.0, reload=2.4, auto=True,  pellets=1, fall=(26, 65, .60),  zoom=1.25),
    "m870":   dict(name="М870",     slot=1, kind="shotgun", dmg=13, rpm=80,  mag=6,   res=36,  spread=5.0, ads=3.20, recoil=2.6, reload=2.9, auto=False, pellets=8, fall=(7, 20, .25),   zoom=1.10),
    "groza":  dict(name="Гроза-М",  slot=1, kind="sniper",  dmg=95, rpm=48,  mag=5,   res=25,  spread=2.2, ads=0.03, recoil=3.4, reload=3.1, auto=False, pellets=1, fall=(80, 120, .85), zoom=4.0, scope=True),
    "kord":   dict(name="Корд-ПКМ", slot=3, kind="lmg",     dmg=27, rpm=760, mag=100, res=200, spread=2.2, ads=1.00, recoil=1.2, reload=4.6, auto=True,  pellets=1, fall=(30, 70, .60),  zoom=1.20),
}
LOADOUTS = ["ak", "vector", "m870", "groza"]

BASE_MODS = dict(gravity=1.0, jump=1.0, speed=1.0, damage=1.0, regen=0.0, vamp=0.0,
                 inf=0, reload=1.0, fog=0.010, fogc=[0.62, 0.66, 0.73], sun=1.0, amb=1.0)

EVENTS = [
    dict(key="fog",      name="ГУСТОЙ ТУМАН",      desc="Видимость упала до 12 метров",              dur=22, mods=dict(fog=0.085, fogc=[0.55, 0.57, 0.60])),
    dict(key="lowg",     name="НИЗКАЯ ГРАВИТАЦИЯ", desc="Прыжки в два раза выше",                    dur=22, mods=dict(gravity=0.38, jump=1.30)),
    dict(key="x2",       name="ДВОЙНОЙ УРОН",      desc="Весь урон ×2 — убивают с двух пуль",        dur=18, mods=dict(damage=2.0)),
    dict(key="blackout", name="БЛЭКАУТ",           desc="Свет вырубился. Стреляй по вспышкам",       dur=20, mods=dict(sun=0.10, amb=0.22, fog=0.030, fogc=[0.03, 0.04, 0.07])),
    dict(key="speed",    name="АДРЕНАЛИН",         desc="Скорость всех игроков +60%",                dur=20, mods=dict(speed=1.6)),
    dict(key="regen",    name="НАНОРЕГЕНЕРАЦИЯ",   desc="+9 HP в секунду всем живым",                dur=20, mods=dict(regen=9.0)),
    dict(key="vamp",     name="ВАМПИРИЗМ",         desc="45% нанесённого урона лечит стрелка",       dur=20, mods=dict(vamp=0.45)),
    dict(key="ammo",     name="ЗОЛОТОЙ ЗАПАС",     desc="Бесконечные патроны и быстрая перезарядка", dur=20, mods=dict(inf=1, reload=0.4)),
    dict(key="drop",     name="АИРДРОП",           desc="На карте ящик с пулемётом и бронёй",        dur=26, mods={}),
]

SPAWNS = [(-20.0, -4.0), (20.0, 4.0), (-4.0, -20.0), (4.0, 20.0),
          (-20.0, 16.0), (20.0, -16.0), (16.0, -20.0), (-16.0, 20.0)]


class GameError(Exception):
    def __init__(self, msg, status=400):
        super().__init__(msg)
        self.msg, self.status = msg, status


def _b(x, y, z, w, h, d, c, m=0):
    return dict(x=x, y=y, z=z, w=w, h=h, d=d, c=c, m=m)


def _build_map():
    B = [_b(0, -0.5, 0, 50, 1, 50, [0.30, 0.29, 0.28], 0)]
    for x, z, w, d in ((0, -24.5, 50, 1), (0, 24.5, 50, 1), (-24.5, 0, 1, 50), (24.5, 0, 1, 50)):
        B.append(_b(x, 3.5, z, w, 7, d, [0.40, 0.39, 0.37], 0))
        B.append(_b(x * 0.985, 5.2, z * 0.985, w * 0.985, 0.18, d * 0.985, [0.9, 0.55, 0.2], 4))
    half = [
        _b(-14, 2.5, -20, 16, 5, 1, [0.46, 0.45, 0.43], 0),
        _b(-21.5, 2.5, -15, 1, 5, 11, [0.46, 0.45, 0.43], 0),
        _b(-19, 2.5, -9.5, 5, 5, 1, [0.46, 0.45, 0.43], 0),
        _b(-15, 5.2, -15, 14, 0.4, 12, [0.33, 0.34, 0.36], 1),
        _b(-8, 2.5, -17.5, 0.8, 5, 0.8, [0.30, 0.31, 0.33], 1),
        _b(-6, 1.2, -16, 6, 2.4, 2.6, [0.20, 0.42, 0.45], 1),
        _b(-6, 1.2, -12.6, 6, 2.4, 2.6, [0.50, 0.26, 0.20], 1),
        _b(-2.4, 0.6, -14.3, 1.2, 1.2, 1.2, [0.52, 0.40, 0.24], 2),
        _b(-9.6, 0.6, -12.6, 1.2, 1.2, 1.2, [0.52, 0.40, 0.24], 2),
        _b(-10.8, 0.6, -12.6, 1.2, 1.2, 1.2, [0.52, 0.40, 0.24], 2),
        _b(-10.8, 1.8, -12.6, 1.2, 1.2, 1.2, [0.46, 0.35, 0.21], 2),
        _b(-9, 3.0, -4, 1, 6, 1, [0.36, 0.36, 0.38], 0),
        _b(-4, 3.0, -9, 1, 6, 1, [0.36, 0.36, 0.38], 0),
        _b(-3, 0.75, -6, 6, 1.5, 0.6, [0.42, 0.41, 0.39], 0),
        _b(-6, 0.75, -3, 0.6, 1.5, 6, [0.42, 0.41, 0.39], 0),
        _b(-13, 0.6, -3.5, 1.2, 1.2, 1.2, [0.52, 0.40, 0.24], 2),
        _b(-14.2, 0.6, -3.5, 1.2, 1.2, 1.2, [0.52, 0.40, 0.24], 2),
        _b(-14.2, 1.8, -3.5, 1.2, 1.2, 1.2, [0.46, 0.35, 0.21], 2),
        _b(-18, 1.0, 3, 5, 2, 1, [0.44, 0.43, 0.41], 0),
        _b(-20, 0.6, 8, 1.2, 1.2, 1.2, [0.52, 0.40, 0.24], 2),
        _b(-12, 0.45, 9, 4, 0.9, 4, [0.38, 0.38, 0.40], 0),
        _b(-12, 1.35, 9, 2.4, 0.9, 2.4, [0.40, 0.40, 0.42], 0),
        _b(-4, 0.6, 14, 1.2, 1.2, 1.2, [0.52, 0.40, 0.24], 2),
        _b(-2.8, 0.6, 14, 1.2, 1.2, 1.2, [0.52, 0.40, 0.24], 2),
        _b(-3.4, 1.8, 14, 1.2, 1.2, 1.2, [0.46, 0.35, 0.21], 2),
        _b(-8, 0.9, 19, 8, 1.8, 1, [0.42, 0.41, 0.39], 0),
    ]
    for b in half:
        B.append(b)
        B.append(_b(-b["x"], b["y"], -b["z"], b["w"], b["h"], b["d"], b["c"], b["m"]))
    B.append(_b(0, 0.45, 0, 10, 0.9, 10, [0.37, 0.37, 0.39], 0))
    for sx, sz in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        B.append(_b(sx * 5.6, 0.15, sz * 5.6, 4 if sx == 0 else 1.2, 0.3, 1.2 if sx == 0 else 4, [0.34, 0.34, 0.36], 0))
        B.append(_b(sx * 5.0, 0.30, sz * 5.0, 4 if sx == 0 else 1.2, 0.6, 1.2 if sx == 0 else 4, [0.36, 0.36, 0.38], 0))
    B.append(_b(0, 2.4, 0, 1.2, 3.0, 1.2, [0.30, 0.31, 0.33], 1))
    B.append(_b(0, 4.05, 0, 1.6, 0.3, 1.6, [0.9, 0.35, 0.15], 4))
    return B


MAP = _build_map()
SOLIDS = [b for b in MAP if b["m"] != 4]
LOCK = threading.RLock()

_state = dict(version=0, phase="lobby", round=0, phase_end=0.0, players={}, slots=[None] * MAX_PLAYERS,
              event=None, next_event=0.0, last_event=None, drop=None, feed=deque(maxlen=40),
              fx=deque(maxlen=200), fx_id=0, tick=0, winner=None, chat=deque(maxlen=30))


def _r(v, n=3):
    return round(float(v), n)


def _fx(now, **kw):
    _state["fx_id"] += 1
    _state["fx"].append(dict(i=_state["fx_id"], t=_r(now, 2), **kw))


def _feed(now, text, kind="info"):
    _state["fx_id"] += 1
    _state["feed"].append(dict(i=_state["fx_id"], t=_r(now, 2), text=text, kind=kind))


def _mods(now):
    m = dict(BASE_MODS)
    e = _state["event"]
    if e and e["until"] > now:
        m.update(e["mods"])
    return m


def _overlap(x, y, z, h, b):
    return (abs(x - b["x"]) < PR + b["w"] * .5 and abs(z - b["z"]) < PR + b["d"] * .5
            and y + h > b["y"] - b["h"] * .5 + 1e-4 and y < b["y"] + b["h"] * .5 - 1e-4)


def _blocked(x, y, z, h):
    for b in SOLIDS:
        if _overlap(x, y, z, h, b):
            return True
    return False


def _move(p, dx, dy, dz, h):
    """Пошаговое AABB-разрешение по осям + авто-ступенька. Клиент повторяет 1-в-1."""
    if dx:
        p["x"] += dx
        for b in SOLIDS:
            if _overlap(p["x"], p["y"], p["z"], h, b):
                top = b["y"] + b["h"] * .5
                if p["ground"] and 0 < top - p["y"] <= STEP and not _blocked(p["x"], top + .002, p["z"], h):
                    p["y"] = top + .002
                    continue
                p["x"] = b["x"] - (b["w"] * .5 + PR + .001) if dx > 0 else b["x"] + (b["w"] * .5 + PR + .001)
                p["vx"] = 0.0
    if dz:
        p["z"] += dz
        for b in SOLIDS:
            if _overlap(p["x"], p["y"], p["z"], h, b):
                top = b["y"] + b["h"] * .5
                if p["ground"] and 0 < top - p["y"] <= STEP and not _blocked(p["x"], top + .002, p["z"], h):
                    p["y"] = top + .002
                    continue
                p["z"] = b["z"] - (b["d"] * .5 + PR + .001) if dz > 0 else b["z"] + (b["d"] * .5 + PR + .001)
                p["vz"] = 0.0
    p["ground"] = False
    p["y"] += dy
    if p["y"] <= 0.0:
        p["y"], p["vy"], p["ground"] = 0.0, 0.0, True
    for b in SOLIDS:
        if _overlap(p["x"], p["y"], p["z"], h, b):
            if dy <= 0:
                p["y"] = b["y"] + b["h"] * .5
                p["ground"] = True
            else:
                p["y"] = b["y"] - b["h"] * .5 - h - .001
            p["vy"] = 0.0
    p["x"] = max(-ARENA, min(ARENA, p["x"]))
    p["z"] = max(-ARENA, min(ARENA, p["z"]))
    if p["y"] > 30:
        p["y"], p["vy"] = 30.0, 0.0


def _ray_box(o, d, b, tmax):
    tmin = 0.0
    for i, ax in enumerate("xyz"):
        half = b["w" if ax == "x" else "h" if ax == "y" else "d"] * .5
        lo, hi = b[ax] - half, b[ax] + half
        if abs(d[i]) < 1e-9:
            if o[i] < lo or o[i] > hi:
                return None
        else:
            t1, t2 = (lo - o[i]) / d[i], (hi - o[i]) / d[i]
            if t1 > t2:
                t1, t2 = t2, t1
            tmin = max(tmin, t1)
            tmax = min(tmax, t2)
            if tmin > tmax:
                return None
    return tmin


def _ray_sphere(o, d, c, r):
    oc = [o[i] - c[i] for i in range(3)]
    b = sum(oc[i] * d[i] for i in range(3))
    cc = sum(v * v for v in oc) - r * r
    disc = b * b - cc
    if disc < 0:
        return None
    t = -b - math.sqrt(disc)
    return t if t > 0 else None


def _eye(p):
    return [p["x"], p["y"] + (EYE_CROUCH if p["crouch"] else EYE), p["z"]]


def _dir(yaw, pitch):
    cp = math.cos(pitch)
    return [math.sin(yaw) * cp, math.sin(pitch), -math.cos(yaw) * cp]


def _free_slot():
    for i, s in enumerate(_state["slots"]):
        if s is None:
            return i
    return None


def _new_player(pid, nick, slot, now):
    w = "ak"
    return dict(pid=pid, nick=nick, slot=slot, x=0.0, y=0.0, z=0.0, vx=0.0, vy=0.0, vz=0.0,
                yaw=0.0, pitch=0.0, hp=100.0, armor=50.0, alive=True, crouch=False, ads=False, sprint=False,
                ground=True, weapon=w, loadout=w,
                guns={w: dict(mag=WEAPONS[w]["mag"], res=WEAPONS[w]["res"]),
                      "pm": dict(mag=WEAPONS["pm"]["mag"], res=WEAPONS["pm"]["res"])},
                cool=0.0, reload_end=0.0, rk=0.0, heat=0.0, spread=1.0, speed=0.0, anim=0.0,
                kills=0, deaths=0, rkills=0, wins=0, streak=0, respawn_at=0.0, protect=0.0,
                last_seen=now, fire=False, fire_edge=False, jump_edge=False, prev_fire=False, prev_jump=False,
                inp=dict(f=0.0, s=0.0), hurt=0.0, hurt_from=0.0, hitmark=0.0, dead_t=0.0)


def _spawn(p, now):
    best, bestscore = None, -1e9
    for sx, sz in SPAWNS:
        score = 1e9
        for q in _state["players"].values():
            if q is p or not q["alive"]:
                continue
            score = min(score, (q["x"] - sx) ** 2 + (q["z"] - sz) ** 2)
        score += random.uniform(0, 25)
        if score > bestscore:
            best, bestscore = (sx, sz), score
    p["x"], p["z"] = best
    p["y"] = 0.0
    p["vx"] = p["vy"] = p["vz"] = 0.0
    p["hp"], p["armor"], p["alive"] = 100.0, 50.0, True
    p["protect"] = now + PROTECT
    p["reload_end"] = 0.0
    p["cool"] = 0.0
    p["rk"] = p["heat"] = 0.0
    p["crouch"] = p["ads"] = p["sprint"] = False
    # сброс ввода и флагов — иначе фантомный огонь/бег после смерти
    p["fire"] = p["fire_edge"] = p["jump_edge"] = False
    p["prev_fire"] = p["prev_jump"] = False
    p["inp"]["f"] = 0.0
    p["inp"]["s"] = 0.0
    w = p["loadout"]
    p["weapon"] = w
    p["guns"] = {w: dict(mag=WEAPONS[w]["mag"], res=WEAPONS[w]["res"]),
                 "pm": dict(mag=WEAPONS["pm"]["mag"], res=WEAPONS["pm"]["res"])}
    p["yaw"] = math.atan2(-p["x"], p["z"])
    p["pitch"] = 0.0
    _fx(now, k="sound", s="spawn")


def join(nick):
    now = time.time()
    nick = "".join(ch for ch in str(nick or "Игрок") if ch.isprintable()).strip()[:16] or "Игрок"
    with LOCK:
        if len(_state["players"]) >= MAX_PLAYERS:
            raise GameError("Сервер заполнен (8 игроков)", 409)
        slot = _free_slot()
        if slot is None:
            raise GameError("Сервер заполнен (8 игроков)", 409)
        pid = str(uuid.uuid4())
        p = _new_player(pid, nick, slot, now)
        _state["players"][pid] = p
        _state["slots"][slot] = pid
        _spawn(p, now)
        _feed(now, f"{nick} подключился", "join")
        _state["version"] += 1
        return pid, snapshot(now)


def touch(pid):
    with LOCK:
        p = _state["players"].get(pid)
        if not p:
            return None
        p["last_seen"] = time.time()
        return p


def leave(pid):
    with LOCK:
        p = _state["players"].pop(pid, None)
        if p:
            _state["slots"][p["slot"]] = None
            _feed(time.time(), f"{p['nick']} вышел", "join")
            _state["version"] += 1


def _num(v, lo, hi, default=0.0):
    try:
        f = float(v)
    except (TypeError, ValueError):
        return default
    if not math.isfinite(f):
        return default
    return max(lo, min(hi, f))


def apply_input(pid, d):
    with LOCK:
        p = _state["players"].get(pid)
        if not p:
            raise GameError("Игрок не найден — перезайди", 403)
        now = time.time()
        p["last_seen"] = now
        p["yaw"] = _num(d.get("yaw"), -1e4, 1e4) % (math.pi * 2)
        p["pitch"] = _num(d.get("pitch"), -1.5533, 1.5533)
        p["inp"]["f"] = _num(d.get("f"), -1, 1)
        p["inp"]["s"] = _num(d.get("s"), -1, 1)
        p["crouch"] = bool(d.get("crouch"))
        p["sprint"] = bool(d.get("sprint"))
        p["ads"] = bool(d.get("ads"))
        fire, jump = bool(d.get("fire")), bool(d.get("jump"))
        if fire and not p["prev_fire"]:
            p["fire_edge"] = True
        if jump and not p["prev_jump"]:
            p["jump_edge"] = True
        p["prev_fire"], p["prev_jump"], p["fire"] = fire, jump, fire


def _give(p, w):
    p["guns"][w] = dict(mag=WEAPONS[w]["mag"], res=WEAPONS[w]["res"])


def apply_action(pid, d):
    now = time.time()
    with LOCK:
        p = _state["players"].get(pid)
        if not p:
            raise GameError("Игрок не найден — перезайди", 403)
        p["last_seen"] = now
        a = d.get("a")
        ph = _state["phase"]
        if a == "reload":
            w, g = WEAPONS[p["weapon"]], p["guns"][p["weapon"]]
            if not p["alive"]:
                raise GameError("Ты мёртв")
            if p["reload_end"] > now:
                raise GameError("Уже перезаряжаешься")
            if g["mag"] >= w["mag"]:
                raise GameError("Магазин полон")
            if g["res"] <= 0 and not _mods(now)["inf"]:
                raise GameError("Нет запасных патронов")
            p["reload_end"] = now + w["reload"] * _mods(now)["reload"]
        elif a == "switch":
            try:
                slot = int(d.get("slot"))
            except (TypeError, ValueError):
                raise GameError("Неверный слот")
            if slot not in (1, 2, 3):
                raise GameError("Нет такого слота")
            cand = [k for k in p["guns"] if WEAPONS[k]["slot"] == slot]
            if not cand:
                raise GameError("Слот пуст")
            if not p["alive"]:
                raise GameError("Ты мёртв")
            if cand[0] != p["weapon"]:
                p["weapon"] = cand[0]
                p["reload_end"] = 0.0
                p["cool"] = now + 0.35
                p["heat"] = 0.0
        elif a == "loadout":
            w = d.get("w")
            if w not in LOADOUTS:
                raise GameError("Нет такого оружия")
            if ph == "round" and p["alive"]:
                raise GameError("Смена оружия только после смерти или между раундами")
            p["loadout"] = w
            if not p["alive"] or ph != "round":
                _give(p, w)
                p["weapon"] = w
        elif a == "start":
            if ph not in ("lobby", "match_end"):
                raise GameError("Матч уже идёт")
            if len(_state["players"]) < 2:
                raise GameError("Нужно минимум 2 игрока")
            for q in _state["players"].values():
                q["wins"] = q["kills"] = q["deaths"] = 0
            _state["round"] = 0
            _state["winner"] = None
            _start_warmup(now)
        elif a == "reset":
            _state["phase"] = "lobby"
            _state["round"] = 0
            _state["event"] = None
            _state["drop"] = None
            _state["winner"] = None
            for q in _state["players"].values():
                q["wins"] = q["kills"] = q["deaths"] = q["rkills"] = 0
                _spawn(q, now)
            _feed(now, "Матч сброшен", "round")
        elif a == "chat":
            txt = "".join(ch for ch in str(d.get("text") or "") if ch.isprintable()).strip()[:120]
            if not txt:
                raise GameError("Пустое сообщение")
            _state["fx_id"] += 1
            _state["chat"].append(dict(i=_state["fx_id"], t=_r(now, 2), nick=p["nick"], slot=p["slot"], text=txt))
        else:
            raise GameError("Неизвестное действие")
        _state["version"] += 1
        return snapshot(now)


def _start_warmup(now):
    _state["phase"] = "warmup"
    _state["phase_end"] = now + WARMUP
    _state["event"] = None
    _state["drop"] = None
    for q in _state["players"].values():
        q["rkills"] = 0
        _spawn(q, now)
    _feed(now, "Матч начинается. Приготовиться!", "round")


def _start_round(now):
    _state["round"] += 1
    _state["phase"] = "round"
    _state["phase_end"] = now + ROUND_TIME
    _state["event"] = None
    _state["drop"] = None
    _state["next_event"] = now + random.uniform(18, 28)
    for q in _state["players"].values():
        q["rkills"] = 0
        q["streak"] = 0
        _spawn(q, now)
    _feed(now, f"РАУНД {_state['round']} — до {FRAG_LIMIT} фрагов", "round")
    _fx(now, k="sound", s="round")


def _end_round(now, winner):
    _state["phase"] = "intermission"
    _state["phase_end"] = now + INTERMISSION
    _state["event"] = None
    _state["drop"] = None
    if winner:
        winner["wins"] += 1
        _feed(now, f"Раунд {_state['round']} за {winner['nick']}", "round")
        if winner["wins"] >= WINS_NEEDED:
            _state["phase"] = "match_end"
            _state["phase_end"] = now + MATCH_END
            _state["winner"] = winner["nick"]
            _feed(now, f"МАТЧ ЗА {winner['nick']}!", "round")
            _fx(now, k="sound", s="win")
            return
    else:
        _feed(now, f"Раунд {_state['round']} — ничья", "round")
    _fx(now, k="sound", s="round")


def _damage(att, vic, dmg, now, head, wkey):
    if vic["protect"] > now or not vic["alive"]:
        return
    dmg *= _mods(now)["damage"] * (2.2 if head else 1.0)
    absorbed = min(vic["armor"], dmg * .5)
    vic["armor"] -= absorbed
    vic["hp"] -= dmg - absorbed
    vic["hurt"] = now
    vic["hurt_from"] = math.atan2(att["x"] - vic["x"], -(att["z"] - vic["z"]))
    att["hitmark"] = now
    m = _mods(now)
    if m["vamp"] > 0 and att["alive"]:
        att["hp"] = min(100.0, att["hp"] + dmg * m["vamp"])
    _fx(now, k="hit", s=att["slot"], d=vic["slot"], dmg=int(dmg), head=head,
        p=[_r(vic["x"], 2), _r(vic["y"] + 1.2, 2), _r(vic["z"], 2)])
    if vic["hp"] <= 0:
        vic["hp"] = 0.0
        vic["alive"] = False
        vic["dead_t"] = now
        vic["respawn_at"] = now + RESPAWN
        vic["deaths"] += 1
        vic["streak"] = 0
        vic["fire"] = vic["fire_edge"] = vic["jump_edge"] = False
        vic["inp"]["f"] = 0.0
        vic["inp"]["s"] = 0.0
        att["kills"] += 1
        att["rkills"] += 1
        att["streak"] += 1
        _fx(now, k="kill", s=att["slot"], d=vic["slot"], w=wkey, head=head)
        _feed(now, f"{att['nick']} → {vic['nick']}" + (" (в голову)" if head else ""), "kill")


def _fire(p, now):
    wkey = p["weapon"]
    w, g, m = WEAPONS[wkey], p["guns"][wkey], _mods(now)
    if g["mag"] <= 0:
        p["cool"] = now + 0.25
        p["fire_edge"] = False
        return
    if not m["inf"]:
        g["mag"] -= 1
    p["cool"] = now + 60.0 / w["rpm"]
    p["heat"] = min(1.0, p["heat"] + 0.16)
    p["rk"] = min(0.09, p["rk"] + w["recoil"] * 0.0075)
    p["fire_edge"] = False
    move_mul = 1.0 + min(1.2, p["speed"] / SPEED) * 0.9 + (0.8 if not p["ground"] else 0.0)
    base = ((w["ads"] if p["ads"] else w["spread"]) * (0.65 if p["crouch"] else 1.0)
            * move_mul + p["heat"] * w["spread"] * .7)
    p["spread"] = base
    o = _eye(p)
    yaw, pitch = p["yaw"], p["pitch"] + p["rk"]
    fwd = _dir(yaw, pitch)
    right = [math.cos(yaw), 0.0, math.sin(yaw)]
    up = [right[1] * fwd[2] - right[2] * fwd[1], right[2] * fwd[0] - right[0] * fwd[2],
          right[0] * fwd[1] - right[1] * fwd[0]]
    sr = math.radians(base) * 0.5
    for _ in range(w["pellets"]):
        g1, g2 = random.gauss(0, sr), random.gauss(0, sr)
        d = [fwd[i] + right[i] * g1 + up[i] * g2 for i in range(3)]
        ln = math.sqrt(sum(v * v for v in d)) or 1.0
        d = [v / ln for v in d]
        best_t, target, head = 200.0, None, False
        for b in SOLIDS:
            t = _ray_box(o, d, b, best_t)
            if t is not None and t < best_t:
                best_t, target, head = t, None, False
        for q in _state["players"].values():
            if q is p or not q["alive"] or q["protect"] > now:
                continue
            hh = PH_CROUCH if q["crouch"] else PH
            th = _ray_sphere(o, d, [q["x"], q["y"] + hh - 0.15, q["z"]], 0.20)
            tb = _ray_box(o, d, dict(x=q["x"], y=q["y"] + (hh - .30) * .5, z=q["z"],
                                     w=.66, h=hh - .30, d=.66), best_t)
            if th is not None and th < best_t:
                best_t, target, head = th, q, True
            if tb is not None and tb.t if False else (tb is not None and tb < best_t):
                best_t, target, head = tb, q, False
        end = [o[i] + d[i] * best_t for i in range(3)]
        _fx(now, k="shot", s=p["slot"], w=wkey, o=[_r(v, 2) for v in o], e=[_r(v, 2) for v in end], hit=bool(target))
        if target is not None:
            f0, f1, fmin = w["fall"]
            fall = 1.0 if best_t <= f0 else max(fmin, 1.0 - (best_t - f0) / max(1e-3, f1 - f0) * (1 - fmin))
            _damage(p, target, w["dmg"] * fall, now, head, wkey)


def _pick_event(now):
    pool = [e for e in EVENTS if e["key"] != _state["last_event"]]
    e = random.choice(pool)
    _state["last_event"] = e["key"]
    _state["event"] = dict(key=e["key"], name=e["name"], desc=e["desc"], until=now + e["dur"], mods=e["mods"])
    _state["next_event"] = now + e["dur"] + random.uniform(14, 24)
    _feed(now, f"СОБЫТИЕ: {e['name']} — {e['desc']}", "event")
    _fx(now, k="sound", s="event")
    if e["key"] == "drop":
        for _ in range(30):
            x, z = random.uniform(-19, 19), random.uniform(-19, 19)
            if not _blocked(x, 0.05, z, 1.0):
                _state["drop"] = dict(x=_r(x, 2), z=_r(z, 2), y=0.0, until=now + e["dur"])
                break


def tick(now):
    """Один шаг симуляции. Возвращает True, если пора рассылать снапшот."""
    with LOCK:
        st = _state
        st["tick"] += 1
        for pid in list(st["players"]):
            if now - st["players"][pid]["last_seen"] > TTL:
                leave(pid)
        if st["phase"] != "lobby" and len(st["players"]) < 2:
            st["phase"] = "lobby"
            st["event"] = None
            st["drop"] = None
            _feed(now, "Мало игроков — матч остановлен", "round")
        ph = st["phase"]
        if ph == "warmup" and now >= st["phase_end"]:
            _start_round(now)
        elif ph == "round" and now >= st["phase_end"]:
            leaders = sorted(st["players"].values(), key=lambda q: -q["rkills"])
            win = None
            if leaders and (len(leaders) == 1 or leaders[0]["rkills"] > leaders[1]["rkills"]) and leaders[0]["rkills"] > 0:
                win = leaders[0]
            _end_round(now, win)
        elif ph in ("intermission", "match_end") and now >= st["phase_end"]:
            if ph == "match_end":
                for q in st["players"].values():
                    q["wins"] = q["kills"] = q["deaths"] = 0
                st["round"] = 0
                st["winner"] = None
            if len(st["players"]) >= 2:
                _start_warmup(now)
            else:
                st["phase"] = "lobby"
        ph = st["phase"]
        m = _mods(now)
        if st["event"] and st["event"]["until"] <= now:
            st["event"] = None
            _feed(now, "Событие закончилось", "event")
        if st["drop"] and st["drop"]["until"] <= now:
            st["drop"] = None
        if ph == "round" and now >= st["next_event"] and not st["event"]:
            _pick_event(now)
        playing = ph in ("round", "warmup", "intermission")
        for p in st["players"].values():
            if not p["alive"]:
                if playing and now >= p["respawn_at"]:
                    _spawn(p, now)
                continue
            if not playing:
                continue
            if not p["crouch"] and _blocked(p["x"], p["y"], p["z"], PH):
                p["crouch"] = True          # под низким потолком встаём только присев
            h = PH_CROUCH if p["crouch"] else PH
            spd = SPEED * m["speed"] * (CROUCH_MUL if p["crouch"] else
                                        (SPRINT if p["sprint"] and p["inp"]["f"] > 0 and not p["ads"] else 1.0))
            if p["ads"]:
                spd *= 0.55
            yaw = p["yaw"]
            fx, fz = math.sin(yaw), -math.cos(yaw)
            rx, rz = math.cos(yaw), math.sin(yaw)
            wx = fx * p["inp"]["f"] + rx * p["inp"]["s"]
            wz = fz * p["inp"]["f"] + rz * p["inp"]["s"]
            ln = math.hypot(wx, wz)
            if ln > 1e-4:
                wx, wz = wx / ln * spd, wz / ln * spd
            k = min(1.0, (14.0 if p["ground"] else 2.2) * TICK)
            p["vx"] += (wx - p["vx"]) * k
            p["vz"] += (wz - p["vz"]) * k
            if p["jump_edge"] and p["ground"]:
                p["vy"] = JUMP_V * m["jump"]
                p["ground"] = False
            p["jump_edge"] = False
            p["vy"] = max(-55.0, p["vy"] - GRAVITY * m["gravity"] * TICK)
            _move(p, p["vx"] * TICK, p["vy"] * TICK, p["vz"] * TICK, h)
            p["speed"] = math.hypot(p["vx"], p["vz"])
            p["anim"] += p["speed"] * TICK * 1.9
            p["rk"] *= math.exp(-6.0 * TICK)
            p["heat"] = max(0.0, p["heat"] - 0.9 * TICK)
            w = WEAPONS[p["weapon"]]
            mv = 1.0 + min(1.2, p["speed"] / SPEED) * .9 + (0.8 if not p["ground"] else 0.0)
            p["spread"] = (w["ads"] if p["ads"] else w["spread"]) * (.65 if p["crouch"] else 1.0) * mv + p["heat"] * w["spread"] * .7
            if m["regen"] > 0:
                p["hp"] = min(100.0, p["hp"] + m["regen"] * TICK)
            if p["reload_end"] and now >= p["reload_end"]:
                g = p["guns"][p["weapon"]]
                need = w["mag"] - g["mag"]
                take = need if m["inf"] else min(need, g["res"])
                g["mag"] += take
                if not m["inf"]:
                    g["res"] -= take
                p["reload_end"] = 0.0
            if ph == "round" and now >= p["cool"] and not p["reload_end"]:
                if p["fire"] if w["auto"] else p["fire_edge"]:
                    _fire(p, now)
                if not p["fire"]:
                    p["fire_edge"] = False
            if st["drop"]:
                dp = st["drop"]
                if abs(p["x"] - dp["x"]) < 1.5 and abs(p["z"] - dp["z"]) < 1.5 and p["y"] < 2.0:
                    _give(p, "kord")
                    p["weapon"] = "kord"
                    p["armor"] = 100.0
                    st["drop"] = None
                    _feed(now, f"{p['nick']} забрал аирдроп: Корд-ПКМ + броня", "event")
                    _fx(now, k="sound", s="pickup")
        if st["phase"] == "round":
            for p in st["players"].values():
                if p["rkills"] >= FRAG_LIMIT:
                    _end_round(now, p)
                    break
        while st["fx"] and now - st["fx"][0]["t"] > 0.7:
            st["fx"].popleft()
        while st["feed"] and now - st["feed"][0]["t"] > 12:
            st["feed"].popleft()
        while st["chat"] and now - st["chat"][0]["t"] > 25:
            st["chat"].popleft()
        st["version"] += 1
        return st["tick"] % BROADCAST_EVERY == 0


def snapshot(now=None):
    now = now or time.time()
    st = _state
    pls = []
    for p in st["players"].values():
        g = p["guns"][p["weapon"]]
        pls.append(dict(slot=p["slot"], nick=p["nick"], x=_r(p["x"]), y=_r(p["y"]), z=_r(p["z"]),
                        vx=_r(p["vx"], 2), vy=_r(p["vy"], 2), vz=_r(p["vz"], 2), gr=p["ground"],
                        yaw=_r(p["yaw"], 4), pitch=_r(p["pitch"], 4), hp=int(p["hp"]), armor=int(p["armor"]),
                        alive=p["alive"], weapon=p["weapon"], loadout=p["loadout"], own=list(p["guns"]),
                        crouch=p["crouch"], ads=p["ads"], spd=_r(p["speed"], 2), anim=_r(p["anim"], 2),
                        mag=g["mag"], res=g["res"], reload=bool(p["reload_end"] and p["reload_end"] > now),
                        rleft=_r(max(0.0, p["reload_end"] - now), 2), sp=_r(p["spread"], 2),
                        kills=p["kills"], deaths=p["deaths"], rkills=p["rkills"], wins=p["wins"],
                        streak=p["streak"], protect=p["protect"] > now,
                        respawn=_r(max(0.0, p["respawn_at"] - now), 1) if not p["alive"] else 0.0))
    ev = st["event"]
    return dict(version=st["version"], tick=st["tick"], phase=st["phase"], round=st["round"],
                left=_r(max(0.0, st["phase_end"] - now), 1), players=pls, mods=_mods(now),
                frag_limit=FRAG_LIMIT, wins_needed=WINS_NEEDED, winner=st["winner"],
                event=dict(key=ev["key"], name=ev["name"], desc=ev["desc"], left=_r(ev["until"] - now, 1)) if ev else None,
                drop=st["drop"], feed=list(st["feed"])[-8:], fx=list(st["fx"]), chat=list(st["chat"])[-6:])


def public_weapons():
    return {k: dict(name=v["name"], slot=v["slot"], kind=v["kind"], mag=v["mag"], zoom=v["zoom"],
                    auto=v["auto"], scope=v.get("scope", False), reload=v["reload"], rpm=v["rpm"],
                    dmg=v["dmg"], pellets=v["pellets"], recoil=v["recoil"]) for k, v in WEAPONS.items()}


def static_config():
    return dict(map=MAP, weapons=public_weapons(), loadouts=LOADOUTS,
                consts=dict(gravity=GRAVITY, jump=JUMP_V, speed=SPEED, sprint=SPRINT, crouch=CROUCH_MUL,
                            pr=PR, ph=PH, phc=PH_CROUCH, eye=EYE, eyec=EYE_CROUCH, step=STEP, arena=ARENA,
                            tick=TICK, respawn=RESPAWN))