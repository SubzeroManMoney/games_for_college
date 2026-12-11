"""Состояние комнаты. Всё под GAME.lock."""
import math
import random
import threading
import time
import uuid
from collections import deque
from . import constants as C
from .constants import GameError
from . import world as W
from . import engine


class Game:
    def __init__(self):
        self.lock = threading.RLock()
        self._id = 1000
        self.players = {}
        self.free_slots = set(range(C.MAX_PLAYERS))
        self.host_pid = None
        self.version = 0
        self.status = "waiting"
        self.result = None
        self.stats = {"kills": 0, "gathered": 0, "built": 0}
        self.clock = 0.0
        self.t = C.START_T
        self.day = 1
        self.nights = 0
        self.events = []
        self.fx = deque(maxlen=100)
        self.pickups = []
        self.buildings = []
        self.critters = []
        self.enemies = []
        self.projectiles = []
        self.fire_patches = []
        self.chunks = {}
        self.next_trickle = 0.0
        self.next_critter = 10.0
        self.rng = random.Random()
        self.terrain_rev = 0
        self.res_rev = 0
        self.bld_rev = 0
        self.new_world()

    def nid(self):
        self._id += 1
        return self._id

    def new_world(self, seed=None):
        self.seed = seed if seed is not None else random.randrange(10 ** 9)
        self.chunks = {}
        self.buildings = []
        self.pickups = []
        self.projectiles = []
        self.fire_patches = []
        self.fx.clear()
        self.critters = []
        self.enemies = []
        engine.ensure_chunks(self)
        for _ in range(8):
            pos = engine._find_spawn(self, 18)
            if pos:
                k = 0 if self.rng.random() < 0.6 else 1
                hp = C.RABBIT_HP if k == 0 else C.DEER_HP
                self.critters.append({"id": self.nid(), "k": k, "x": pos[0], "z": pos[1], "hp": hp,
                                      "wx": pos[0], "wz": pos[1], "wt": 0.0})
        self.terrain_rev += 1; self.res_rev += 1; self.bld_rev += 1

    def spawn_point(self, slot):
        a = slot * math.tau / C.MAX_PLAYERS
        return math.cos(a) * 3.2, math.sin(a) * 3.2

    def reset_player(self, p):
        sx, sz = self.spawn_point(p["slot"])
        p.update(x=sx, z=sz, y=0.0, vy=0.0, vx=0.0, vz=0.0, yaw=0.0, pitch=0.0,
                 mx=0.0, my=0.0, sprint=False, crouch=False, exhausted=False,
                 hp=100.0, hunger=100.0, stamina=100.0, weapon="fists",
                 owned={"fists"}, armor="none", dead=False, kills=0, gathered=0,
                 inv={k: 0 for k in C.ITEM_ORDER},
                 cd={"attack": 0.0, "interact": 0.0, "eat": 0.0, "chat": 0.0, "build": 0.0})

    def add_player(self, nick):
        if len(self.players) >= C.MAX_PLAYERS:
            raise GameError(f"Комната заполнена ({C.MAX_PLAYERS})")
        nick = "".join(ch for ch in str(nick or "").strip() if ch.isprintable())[:20] or "Игрок"
        pid = str(uuid.uuid4())
        slot = min(self.free_slots)
        self.free_slots.remove(slot)
        p = {"pid": pid, "slot": slot, "nick": nick, "joined": self.clock, "last_seen": time.time()}
        self.reset_player(p)
        self.players[pid] = p
        engine.ensure_chunks(self)
        if self.host_pid is None:
            self.host_pid = pid
            self.event("system", text=f"👑 {nick} — хост")
        self.event("system", text=f"🌲 {nick} присоединился")
        self.version += 1
        return pid

    def remove_player(self, pid):
        p = self.players.pop(pid, None)
        if p is None:
            return
        self.free_slots.add(p["slot"])
        self.event("system", text=f"🚪 {p['nick']} покинул лагерь")
        if self.host_pid == pid:
            self.host_pid = min(self.players, key=lambda k: self.players[k]["joined"]) if self.players else None
            if self.host_pid:
                self.event("system", text=f"👑 Новый хост: {self.players[self.host_pid]['nick']}")
        if not self.players:
            self.new_world()
            self.status = "waiting"; self.result = None; self.t = C.START_T; self.day = 1; self.nights = 0
            self.stats = {"kills": 0, "gathered": 0, "built": 0}
        self.version += 1

    def touch(self, pid):
        p = self.players.get(pid)
        if p:
            p["last_seen"] = time.time()

    def event(self, kind, **kw):
        self.events.append({"type": "event", "kind": kind, **kw})

    def pop_events(self):
        ev, self.events = self.events, []
        return ev

    def fx_add(self, x, z, k):
        self.fx.append((round(x, 2), round(z, 2), k, self.clock))

    def buildings_payload(self):
        return [[b["id"], b["k"], round(b["x"], 2), round(b["z"], 2), b["hp"], b["mh"],
                 b["rot"], 1 if b.get("open") else 0, 1 if b.get("ready") else 0] for b in self.buildings]

    def public_snapshot(self):
        host_slot = self.players[self.host_pid]["slot"] if self.host_pid in self.players else None
        left = (C.DAY_LEN - self.t) if self.t < C.DAY_LEN else (C.CYCLE - self.t)
        res, keys = engine.active_resources(self)
        return {
            "version": self.version, "status": self.status, "result": self.result, "host_slot": host_slot,
            "time": {"t": round(self.t, 1), "day": self.day, "night": self.t >= C.DAY_LEN,
                     "left": round(left, 1), "nights": self.nights, "win": C.WIN_NIGHTS},
            "world": {"seed": self.seed, "ch": C.CH, "wreck": W.WRECK, "terrain_rev": self.terrain_rev},
            "res_rev": self.res_rev, "bld_rev": self.bld_rev,
            "res_keys": sorted(keys),
            "players": [
                {"slot": p["slot"], "nick": p["nick"], "x": round(p["x"], 2), "z": round(p["z"], 2),
                 "y": round(p["y"], 2), "yaw": round(p["yaw"], 3), "pitch": round(p["pitch"], 3),
                 "hp": round(p["hp"], 1), "hunger": round(p["hunger"], 1), "stamina": round(p["stamina"], 1),
                 "weapon": p["weapon"], "armor": p["armor"], "crouch": p["crouch"], "dead": p["dead"],
                 "kills": p["kills"], "gathered": p["gathered"], "id": None, "is_me": False}
                for p in sorted(self.players.values(), key=lambda p: p["slot"])
            ],
            "enemies": [[e["id"], e["k"], round(e["x"], 2), round(e["z"], 2), e["hp"], e["mh"], e["st"], round(e["anim"], 2)] for e in self.enemies],
            "critters": [[c["id"], c["k"], round(c["x"], 2), round(c["z"], 2), c["hp"]] for c in self.critters],
            "pickups": [[pk["id"], pk["k"], round(pk["x"], 2), round(pk["z"], 2)] for pk in self.pickups],
            "projectiles": [[pr["id"], pr["k"], round(pr["x"], 2), round(pr["z"], 2), round(pr["y"], 2)] for pr in self.projectiles],
            "fire_patches": [[round(f["x"], 1), round(f["z"], 1), f["r"], round(f["until"] - self.clock, 1)] for f in self.fire_patches],
            "fx": [[x, z, k, round(self.clock - t, 2)] for x, z, k, t in self.fx],
            "stats": dict(self.stats),
            "_res": res,
        }

    def _personal(self, snap, pid):
        me = self.players[pid]
        players = []
        for e in snap["players"]:
            if e["slot"] == me["slot"]:
                players.append({**e, "id": pid, "is_me": True, "inv": dict(me["inv"]), "owned": sorted(me["owned"])})
            else:
                players.append(e)
        snap["players"] = players
        snap["my_id"] = pid
        return snap

    def private_full(self, pid):
        snap = self.public_snapshot()
        snap["cfg"] = C.CFG
        snap["resources"] = [[r["id"], r["k"], round(r["x"], 2), round(r["z"], 2), r["hp"], 1 if r["a"] else 0] for r in snap.pop("_res")]
        snap["buildings"] = self.buildings_payload()
        return self._personal(snap, pid)

    def personalize(self, public, pid):
        if pid not in self.players:
            return None
        snap = dict(public)
        snap.pop("_res", None)
        return self._personal(snap, pid)


GAME = Game()