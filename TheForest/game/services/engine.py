"""Симуляция: бесконечный мир, инерция, прыжки, снаряды, брони, ловушки. Только под GAME.lock."""
import math
import time
from . import constants as C
from .constants import GameError, clamp, wrap_angle
from . import world as W


def _num(v):
    if isinstance(v, bool) or not isinstance(v, (int, float)):
        return 0.0
    v = float(v)
    return v if math.isfinite(v) else 0.0


def _dist(ax, az, bx, bz):
    return math.hypot(ax - bx, az - bz)


def _h(g, x, z):
    return W.height(x, z, g.seed)


def _alive(g):
    return [p for p in g.players.values() if not p["dead"]]


def _aim_dir(p):
    cy, sy = math.cos(p["yaw"]), math.sin(p["yaw"])
    cp, sp = math.cos(p["pitch"]), math.sin(p["pitch"])
    return (-sy * cp, sp, -cy * cp)


def _eye(g, p):
    return _h(g, p["x"], p["z"]) + p["y"] + (C.EYE_CROUCH if p["crouch"] else C.EYE)


def _cone(g, p, tx, ty, tz, arc, max_dist):
    ex, ey, ez = p["x"], _eye(g, p), p["z"]
    vx, vy, vz = tx - ex, ty - ey, tz - ez
    d = math.sqrt(vx * vx + vy * vy + vz * vz)
    if d > max_dist or d < 1e-6:
        return d < 1e-6
    dx, dy, dz = _aim_dir(p)
    return (vx * dx + vy * dy + vz * dz) / d >= math.cos(arc / 2)


def _pay(g, p, cost):
    lack = [f"{C.ITEM_NAMES[k]} ×{n - p['inv'].get(k, 0)}" for k, n in cost.items() if p["inv"].get(k, 0) < n]
    if lack:
        raise GameError("Не хватает: " + ", ".join(lack))
    for k, n in cost.items():
        p["inv"][k] -= n


def _give(g, p, give):
    for k, n in give.items():
        if k.startswith("weapon:"):
            w = k[7:]; p["owned"].add(w); p["weapon"] = w
        elif k.startswith("armor:"):
            p["armor"] = k[6:]
        else:
            p["inv"][k] = p["inv"].get(k, 0) + n


def _near_build(g, p, name, r=4.0):
    for b in g.buildings:
        if C.BUILD_BY_KIND[b["k"]] == name and _dist(p["x"], p["z"], b["x"], b["z"]) < r:
            return b
    return None


def _drop(g, kind, x, z, n=1):
    for _ in range(n):
        g.pickups.append({"id": g.nid(), "k": kind, "x": x + g.rng.uniform(-0.5, 0.5),
                          "z": z + g.rng.uniform(-0.5, 0.5), "t": g.clock})


def _die(g, p, cause):
    if p["dead"]:
        return
    p["dead"] = True; p["hp"] = 0.0
    g.fx_add(p["x"], p["z"], 6)
    g.event("system", text=f"💀 {p['nick']} погиб: {cause}")
    if g.status == "playing" and g.players and all(pl["dead"] for pl in g.players.values()):
        _finish(g, "defeat")


def _hurt(g, p, dmg, cause):
    if p["dead"]:
        return
    p["hp"] -= dmg * C.ARMOR.get(p["armor"], 1.0)
    g.fx_add(p["x"], p["z"], 0)
    if p["hp"] <= 0:
        _die(g, p, cause)


def _finish(g, result):
    g.status = "finished"; g.result = result; g.version += 1
    for p in g.players.values():
        p["mx"] = p["my"] = 0.0
    g.event("system", text=("🏆 Победа! Лагерь пережил %d ночей!" % C.WIN_NIGHTS) if result == "victory"
            else "💀 Лагерь пал. Все выжившие погибли…")


def _find_spawn(g, min_d, around=None):
    cx, cz = (around or (0, 0))
    for relax in (1.0, 0.5):
        for _ in range(50):
            a = g.rng.uniform(0, math.tau)
            d = g.rng.uniform(min_d * relax, min_d * relax + 25)
            x, z = cx + math.cos(a) * d, cz + math.sin(a) * d
            if not W.land(x, z, g.seed, 0.2):
                continue
            if all(_dist(x, z, p["x"], p["z"]) >= min_d * relax for p in _alive(g)):
                return x, z
    return None


def _spawn_enemy(g, kind, hunting):
    anchor = g.rng.choice(_alive(g)) if _alive(g) else None
    pos = _find_spawn(g, 38, (anchor["x"], anchor["z"]) if anchor else (0, 0))
    if pos is None:
        return
    st = C.ENEMY[kind]
    g.enemies.append({"id": g.nid(), "k": kind, "x": pos[0], "z": pos[1], "hp": st["hp"], "mh": st["hp"],
                      "st": 1 if hunting else 0, "cd": 0.0, "wx": pos[0], "wz": pos[1], "wt": 0.0,
                      "tx": 0.0, "tz": 0.0, "anim": 0.0})


def _nightfall(g):
    alive = len(_alive(g))
    room = max(0, C.ENEMY_CAP - len(g.enemies))
    for _ in range(min(2 + 2 * g.day + alive, room)):
        _spawn_enemy(g, 0, True)
    room = max(0, C.ENEMY_CAP - len(g.enemies))
    for _ in range(min(max(0, g.day - 2), room)):
        _spawn_enemy(g, 1, True)
    g.next_trickle = g.clock + C.TRICKLE
    g.event("system", text=f"🌙 Ночь {g.day}. Племя выходит на охоту…")


def _respawn_point(g, p):
    best, bd = (0.0, 0.0), 1e9
    for b in g.buildings:
        if C.BUILD_BY_KIND[b["k"]] == "shelter":
            d = _dist(p["x"], p["z"], b["x"], b["z"])
            if d < bd:
                bd, best = d, (b["x"] + 1.5, b["z"])
    return best


def _dawn(g):
    for e in g.enemies:
        e["st"] = 2
        a = g.rng.uniform(0, math.tau)
        e["tx"], e["tz"] = e["x"] + math.cos(a) * 80, e["z"] + math.sin(a) * 80
    revived = 0
    for p in g.players.values():
        if p["dead"]:
            sx, sz = _respawn_point(g, p)
            p.update(x=sx, z=sz, y=0.0, vy=0.0, hp=60.0, hunger=max(p["hunger"], 55.0),
                     stamina=100.0, dead=False, exhausted=False, mx=0.0, my=0.0, vx=0.0, vz=0.0)
            p["inv"]["wood"] //= 2; p["inv"]["stone"] //= 2
            revived += 1
    msg = f"☀️ Рассвет дня {g.day}. Пережито ночей: {g.nights}/{C.WIN_NIGHTS}."
    if revived:
        msg += f" ✨ Павшие вернулись ({revived})."
    g.event("system", text=msg)


def ensure_chunks(g):
    for p in g.players.values():
        for ck in W.chunks_near(p["x"], p["z"], C.VIEW_CHUNKS * C.CH):
            if ck not in g.chunks:
                res = W.gen_chunk(ck[0], ck[1], g.seed)
                for r in res:
                    r["id"] = g.nid(); r["ck"] = ck
                g.chunks[ck] = res
    if len(g.chunks) > 800:
        for ck in list(g.chunks):
            cx, cz = ck[0] * C.CH + C.CH / 2, ck[1] * C.CH + C.CH / 2
            if all(_dist(cx, cz, p["x"], p["z"]) > C.CH * 6 for p in g.players.values()):
                del g.chunks[ck]


def active_resources(g):
    keys = set()
    for p in g.players.values():
        keys.update(W.chunks_near(p["x"], p["z"], C.VIEW_CHUNKS * C.CH))
    out = []
    for ck in keys:
        out.extend(g.chunks.get(ck, ()))
    return out, keys


def tick(g, dt):
    g.clock += dt
    now = time.time()
    for pid in list(g.players):
        if now - g.players[pid]["last_seen"] > C.STALE:
            g.remove_player(pid)
    while g.fx and g.clock - g.fx[0][3] > C.FX_TTL:
        g.fx.popleft()
    if g.pickups:
        g.pickups[:] = [pk for pk in g.pickups if g.clock - pk["t"] < C.PICKUP_TTL]
    g.fire_patches[:] = [f for f in g.fire_patches if g.clock < f["until"]]
    ensure_chunks(g)
    if g.status != "playing":
        return
    g.version += 1
    prev_t = g.t
    g.t += dt
    if prev_t < C.DAY_LEN <= g.t:
        _nightfall(g)
    if g.t >= C.CYCLE:
        g.t -= C.CYCLE; g.day += 1; g.nights += 1
        _dawn(g)
        if g.nights >= C.WIN_NIGHTS:
            _finish(g, "victory")
            return
    _tick_players(g, dt)
    if g.status != "playing":
        return
    _tick_enemies(g, dt)
    if g.status != "playing":
        return
    _tick_critters(g, dt)
    _tick_projectiles(g, dt)
    _tick_buildings(g, dt)
    for ck, res_list in g.chunks.items():
        for res in res_list:
            if not res["a"] and res["regrow"] and g.clock >= res["regrow"]:
                res["a"] = True; res["hp"] = C.RES_HP[res["k"]]; res["regrow"] = 0.0
                g.res_rev += 1
    if len(g.critters) < C.CRITTER_TARGET and g.clock >= g.next_critter:
        g.next_critter = g.clock + 12.0
        anchor = g.rng.choice(_alive(g)) if _alive(g) else None
        pos = _find_spawn(g, 20, (anchor["x"], anchor["z"]) if anchor else (0, 0))
        if pos:
            k = 0 if g.rng.random() < 0.6 else 1
            hp = C.RABBIT_HP if k == 0 else C.DEER_HP
            g.critters.append({"id": g.nid(), "k": k, "x": pos[0], "z": pos[1], "hp": hp,
                               "wx": pos[0], "wz": pos[1], "wt": 0.0})
    if g.t >= C.DAY_LEN and g.clock >= g.next_trickle:
        g.next_trickle = g.clock + C.TRICKLE
        if len(g.enemies) < C.ENEMY_CAP:
            _spawn_enemy(g, 0, True)


def _tick_players(g, dt):
    fires = [b for b in g.buildings if C.BUILD_BY_KIND[b["k"]] in ("campfire", "shelter")]
    for p in g.players.values():
        if p["dead"]:
            continue
        mx, my = p["mx"], p["my"]
        moving = mx * mx + my * my > 0.001
        if p["stamina"] <= 0:
            p["exhausted"] = True
        elif p["stamina"] >= C.EXHAUST_RECOVER:
            p["exhausted"] = False
        sprinting = p["sprint"] and moving and not p["exhausted"] and p["stamina"] > 0 and not p["crouch"]
        spd = C.CROUCH if p["crouch"] else (C.SPRINT if sprinting else C.WALK)
        cy, sy = math.cos(p["yaw"]), math.sin(p["yaw"])
        tx = (mx * cy - my * sy) * spd
        tz = (-mx * sy - my * cy) * spd
        k = min(1.0, C.ACCEL * dt)
        p["vx"] += (tx - p["vx"]) * k
        p["vz"] += (tz - p["vz"]) * k
        if abs(p["vx"]) > 0.01 or abs(p["vz"]) > 0.01:
            p["x"], p["z"] = W.move_entity(g, p["x"], p["z"], C.PR, p["vx"] * dt, p["vz"] * dt, True)
        p["vy"] -= C.GRAVITY * dt
        p["y"] += p["vy"] * dt
        if p["y"] <= 0:
            if p["vy"] < -6:
                g.fx_add(p["x"], p["z"], 10)
            p["y"] = 0.0; p["vy"] = 0.0
        p["stamina"] = clamp(p["stamina"] + (-C.STAM_DRAIN if sprinting else C.STAM_REGEN) * dt, 0, 100)
        p["hunger"] = max(0.0, p["hunger"] - C.HUNGER_DECAY * dt)
        if p["hunger"] <= 0:
            p["hp"] -= C.STARVE_DPS * dt
            if p["hp"] <= 0:
                _die(g, p, "голод")
                continue
        for f in fires:
            name = C.BUILD_BY_KIND[f["k"]]
            r = C.FIRE_RADIUS if name == "campfire" else 4.0
            if _dist(p["x"], p["z"], f["x"], f["z"]) < r:
                p["hp"] = min(100.0, p["hp"] + (C.FIRE_HEAL if name == "campfire" else 1.0) * dt)
                break
        for pk in list(g.pickups):
            if _dist(p["x"], p["z"], pk["x"], pk["z"]) < C.PICKUP_R + C.PR:
                p["inv"][pk["k"]] = p["inv"].get(pk["k"], 0) + 1
                p["gathered"] += 1; g.stats["gathered"] += 1
                g.fx_add(pk["x"], pk["z"], 8)
                g.pickups.remove(pk)


def _tick_enemies(g, dt):
    night = g.t >= C.DAY_LEN
    for e in list(g.enemies):
        st = C.ENEMY[e["k"]]
        e["anim"] += dt * (6 if e["st"] == 1 else 3)
        for fp in g.fire_patches:
            if _dist(e["x"], e["z"], fp["x"], fp["z"]) < fp["r"]:
                e["hp"] -= 8 * dt
        if e["hp"] <= 0:
            g.enemies.remove(e); g.fx_add(e["x"], e["z"], 6)
            _drop(g, "bone", e["x"], e["z"], 1 if e["k"] == 0 else 3)
            if e["k"] == 1:
                _drop(g, "hide", e["x"], e["z"])
            continue
        if e["st"] == 2:
            d = _dist(e["x"], e["z"], e["tx"], e["tz"])
            if d < 3.0:
                g.enemies.remove(e)
                continue
            vx, vz = (e["tx"] - e["x"]) / d, (e["tz"] - e["z"]) / d
            e["x"], e["z"] = W.move_entity(g, e["x"], e["z"], st["r"], vx * st["spd"] * 1.3 * dt, vz * st["spd"] * 1.3 * dt, False)
            continue
        target, best = None, 1e9
        for p in _alive(g):
            d = _dist(e["x"], e["z"], p["x"], p["z"])
            if d < best:
                best, target = d, p
        sense = 1e9 if night else C.SENSE_DAY
        e["st"] = 1 if (target and best <= sense) else 0
        dx = dz = 0.0
        if e["st"] == 1:
            if best <= st["range"] + C.PR:
                if g.clock >= e["cd"]:
                    e["cd"] = g.clock + st["cd"]
                    _hurt(g, target, st["dmg"], "растерзан племенем")
                    e["anim"] = 0.0
                continue
            dx, dz = (target["x"] - e["x"]) / best, (target["z"] - e["z"]) / best
            spd = st["spd"]
        else:
            if g.clock >= e["wt"]:
                e["wt"] = g.clock + g.rng.uniform(2, 5)
                a, d = g.rng.uniform(0, math.tau), g.rng.uniform(6, 14)
                e["wx"], e["wz"] = e["x"] + math.cos(a) * d, e["z"] + math.sin(a) * d
            d = _dist(e["x"], e["z"], e["wx"], e["wz"])
            if d > 0.4:
                dx, dz = (e["wx"] - e["x"]) / d, (e["wz"] - e["z"]) / d
            spd = st["spd"] * 0.5
        ox, oz = e["x"], e["z"]
        step = spd * dt
        e["x"], e["z"] = W.move_entity(g, ox, oz, st["r"], dx * step, dz * step, False)
        moved = _dist(ox, oz, e["x"], e["z"])
        if step > 0.001 and moved < step * 0.35:
            for b in list(g.buildings):
                name = C.BUILD_BY_KIND[b["k"]]
                if name not in ("wall", "door", "spike_wall", "barricade"):
                    continue
                if name == "door" and b.get("open"):
                    continue
                if _dist(e["x"], e["z"], b["x"], b["z"]) < 1.8 + st["r"]:
                    if g.clock >= e["cd"]:
                        e["cd"] = g.clock + st["cd"]
                        b["hp"] -= st["wall_dmg"]
                        g.fx_add(b["x"], b["z"], 0)
                        if name == "spike_wall":
                            e["hp"] -= 15; g.fx_add(e["x"], e["z"], 0)
                        if b["hp"] <= 0:
                            g.buildings.remove(b); g.bld_rev += 1
                            g.event("system", text=f"🧱 {C.BUILDINGS[name]['name']} разрушен!")
                    break
            e["wt"] = 0.0


def _tick_critters(g, dt):
    for cr in g.critters:
        threat, best = None, 1e9
        for p in _alive(g):
            d = _dist(cr["x"], cr["z"], p["x"], p["z"])
            if d < best:
                best, threat = d, p
        flee = 7.0 if cr["k"] == 0 else 9.0
        spd = 6.4 if cr["k"] == 0 else 7.5
        if threat and best < flee and best > 0.01:
            vx, vz = (cr["x"] - threat["x"]) / best, (cr["z"] - threat["z"]) / best
        else:
            if g.clock >= cr["wt"]:
                cr["wt"] = g.clock + g.rng.uniform(2, 4)
                a, d = g.rng.uniform(0, math.tau), g.rng.uniform(3, 8)
                cr["wx"], cr["wz"] = cr["x"] + math.cos(a) * d, cr["z"] + math.sin(a) * d
            d = _dist(cr["x"], cr["z"], cr["wx"], cr["wz"])
            if d < 0.3:
                continue
            vx, vz = (cr["wx"] - cr["x"]) / d, (cr["wz"] - cr["z"]) / d
            spd = 2.2
        cr["x"], cr["z"] = W.move_entity(g, cr["x"], cr["z"], 0.25, vx * spd * dt, vz * spd * dt, True)


def _tick_projectiles(g, dt):
    for pr in list(g.projectiles):
        pr["vy"] -= (9.0 if pr["k"] == "arrow" else 14.0) * dt
        pr["x"] += pr["vx"] * dt; pr["z"] += pr["vz"] * dt; pr["y"] += pr["vy"] * dt
        pr["t"] += dt
        ground = _h(g, pr["x"], pr["z"])
        hit = None
        if pr["k"] == "arrow":
            for e in g.enemies:
                if _dist(pr["x"], pr["z"], e["x"], e["z"]) < C.ENEMY[e["k"]]["r"] + 0.3 and abs(pr["y"] - (_h(g, e["x"], e["z"]) + 1.0)) < 1.6:
                    hit = e
                    break
            if hit:
                hit["hp"] -= 30; g.fx_add(hit["x"], hit["z"], 0)
                if hit["hp"] <= 0:
                    g.enemies.remove(hit); g.fx_add(hit["x"], hit["z"], 6)
                    _drop(g, "bone", hit["x"], hit["z"])
                    owner = g.players.get(pr["owner"])
                    if owner:
                        owner["kills"] += 1; g.stats["kills"] += 1
                g.projectiles.remove(pr)
                continue
        if pr["y"] <= ground or pr["t"] > 6:
            if pr["k"] == "molotov":
                g.fire_patches.append({"x": pr["x"], "z": pr["z"], "r": 2.6, "until": g.clock + 6})
                g.fx_add(pr["x"], pr["z"], 11)
            elif pr["k"] == "bomb":
                g.fx_add(pr["x"], pr["z"], 12)
                for e in list(g.enemies):
                    if _dist(pr["x"], pr["z"], e["x"], e["z"]) < 3.2:
                        e["hp"] -= 60
                        if e["hp"] <= 0:
                            g.enemies.remove(e); g.fx_add(e["x"], e["z"], 6)
                            _drop(g, "bone", e["x"], e["z"])
                            owner = g.players.get(pr["owner"])
                            if owner:
                                owner["kills"] += 1; g.stats["kills"] += 1
            g.projectiles.remove(pr)


def _tick_buildings(g, dt):
    for b in g.buildings:
        name = C.BUILD_BY_KIND[b["k"]]
        if name == "farm" and g.clock >= b.get("ready_at", 0):
            b["ready"] = True
        if name == "spike_trap":
            if g.clock < b.get("cd", 0):
                continue
            for e in g.enemies:
                if _dist(e["x"], e["z"], b["x"], b["z"]) < 0.9:
                    e["hp"] -= 25; b["cd"] = g.clock + 1.0
                    g.fx_add(e["x"], e["z"], 0)
                    if e["hp"] <= 0:
                        g.enemies.remove(e); g.fx_add(e["x"], e["z"], 6)
                        _drop(g, "bone", e["x"], e["z"])
                    break


def set_input(g, p, data):
    mx, my = _num(data.get("mx")), _num(data.get("my"))
    mx, my = clamp(mx, -1, 1), clamp(my, -1, 1)
    ln = math.hypot(mx, my)
    if ln > 1:
        mx, my = mx / ln, my / ln
    p["mx"], p["my"] = mx, my
    p["sprint"] = bool(data.get("sprint"))
    p["crouch"] = bool(data.get("crouch"))
    p["yaw"] = wrap_angle(_num(data.get("yaw")))
    p["pitch"] = clamp(_num(data.get("pitch")), -1.5, 1.5)


def handle_action(g, pid, data):
    p = g.players.get(pid)
    if p is None:
        raise GameError("Игрок не найден")
    t = data.get("type")
    if t == "chat":
        return _chat(g, p, data)
    if t == "start":
        return _start(g, p)
    if t == "restart":
        return _restart(g, p)
    if g.status != "playing":
        raise GameError("Игра ещё не идёт")
    if p["dead"]:
        raise GameError("Вы погибли. Возрождение на рассвете.")
    if t == "attack":
        return _attack(g, p)
    if t == "interact":
        return _interact(g, p)
    if t == "eat":
        return _eat(g, p)
    if t == "heal":
        return _heal(g, p)
    if t == "craft":
        return _craft(g, p, data)
    if t == "build":
        return _build(g, p, data)
    if t == "weapon":
        return _weapon(g, p, data)
    if t == "jump":
        if p["y"] <= 0.01:
            p["vy"] = C.JUMP_V; g.version += 1
        return
    if t == "throw":
        return _throw(g, p, data)
    if t == "toggle_door":
        return _toggle_door(g, p)
    raise GameError("Неизвестная команда")


def _attack(g, p):
    w = C.WEAPONS[p["weapon"]]
    if g.clock < p["cd"]["attack"]:
        return
    p["cd"]["attack"] = g.clock + w["cd"]
    g.version += 1
    if w["kind"] == "bow":
        if p["inv"].get("arrow", 0) <= 0:
            raise GameError("Нет стрел ➶ (крафт: палка+камень+волокно)")
        p["inv"]["arrow"] -= 1
        dx, dy, dz = _aim_dir(p)
        g.projectiles.append({"id": g.nid(), "k": "arrow", "x": p["x"], "z": p["z"],
                              "y": _eye(g, p), "vx": dx * 42, "vy": dy * 42, "vz": dz * 42,
                              "owner": p["pid"], "t": 0.0})
        return
    target, best, is_enemy = None, 1e9, False
    for e in g.enemies:
        st = C.ENEMY[e["k"]]
        ty = _h(g, e["x"], e["z"]) + (1.4 if e["k"] == 1 else 1.0)
        d = _dist(p["x"], p["z"], e["x"], e["z"])
        if d < best and d <= w["range"] + st["r"] and _cone(g, p, e["x"], ty, e["z"], w["arc"], w["range"] + st["r"]):
            best, target, is_enemy = d, e, True
    for cr in g.critters:
        ty = _h(g, cr["x"], cr["z"]) + 0.3
        d = _dist(p["x"], p["z"], cr["x"], cr["z"])
        if d < best and d <= w["range"] + 0.3 and _cone(g, p, cr["x"], ty, cr["z"], w["arc"], w["range"] + 0.3):
            best, target, is_enemy = d, cr, False
    if target is None:
        return
    target["hp"] -= w["dmg"]
    g.fx_add(target["x"], target["z"], 0)
    if target["hp"] <= 0:
        g.fx_add(target["x"], target["z"], 6)
        p["kills"] += 1; g.stats["kills"] += 1
        if is_enemy:
            _drop(g, "bone", target["x"], target["z"], 1 if target["k"] == 0 else 3)
            if target["k"] == 1:
                _drop(g, "hide", target["x"], target["z"])
            g.enemies.remove(target)
        else:
            _drop(g, "meat", target["x"], target["z"], 1 if target["k"] == 0 else 3)
            _drop(g, "hide", target["x"], target["z"], 1 if target["k"] == 0 else 2)
            g.critters.remove(target)


def _interact(g, p):
    if g.clock < p["cd"]["interact"]:
        return
    p["cd"]["interact"] = g.clock + C.INTERACT_CD
    best, obj, kind = 1e9, None, None
    for ck in W.chunks_near(p["x"], p["z"], C.INTERACT_RANGE + 2):
        for res in g.chunks.get(ck, ()):
            if not res["a"]:
                continue
            d = _dist(p["x"], p["z"], res["x"], res["z"])
            if d > C.INTERACT_RANGE + max(C.RES_R[res["k"]], 0.5):
                continue
            ty = _h(g, res["x"], res["z"]) + 1.0
            if d < best and _cone(g, p, res["x"], ty, res["z"], 2.4, C.INTERACT_RANGE + 1.2):
                best, obj, kind = d, res, "res"
    for b in g.buildings:
        name = C.BUILD_BY_KIND[b["k"]]
        if name not in ("campfire", "drying_rack", "farm", "door"):
            continue
        d = _dist(p["x"], p["z"], b["x"], b["z"])
        if d <= C.INTERACT_RANGE + 0.6 and d < best:
            ty = _h(g, b["x"], b["z"]) + 0.5
            if _cone(g, p, b["x"], ty, b["z"], 2.4, C.INTERACT_RANGE + 1.2):
                best, obj, kind = d, b, name
    if obj is None:
        raise GameError("Подойдите и посмотрите на ресурс или постройку")
    g.version += 1
    if kind == "campfire":
        n = p["inv"].get("meat", 0)
        if n <= 0:
            raise GameError("Нужно сырое мясо 🥩")
        p["inv"]["meat"] = 0; p["inv"]["cooked"] += n
        g.fx_add(obj["x"], obj["z"], 5)
        g.event("system", text=f"🍗 {p['nick']} пожарил мясо ×{n}")
        return
    if kind == "drying_rack":
        n = p["inv"].get("meat", 0)
        if n <= 0:
            raise GameError("Нужно сырое мясо 🥩 для сушки")
        p["inv"]["meat"] = 0; p["inv"]["dried"] += n
        g.fx_add(obj["x"], obj["z"], 5)
        return
    if kind == "farm":
        if not obj.get("ready"):
            raise GameError("Ягоды ещё не созрели")
        obj["ready"] = False; obj["ready_at"] = g.clock + 90
        p["inv"]["berries"] += 4; p["gathered"] += 4; g.stats["gathered"] += 4
        g.fx_add(obj["x"], obj["z"], 3); g.bld_rev += 1
        return
    if kind == "door":
        obj["open"] = not obj.get("open", False)
        g.bld_rev += 1; g.fx_add(obj["x"], obj["z"], 4)
        return
    k = obj["k"]
    dmg = C.WEAPONS[p["weapon"]]["gather"]
    obj["hp"] -= dmg
    g.fx_add(obj["x"], obj["z"], {0: 1, 1: 2, 2: 3, 3: 9, 4: 3, 5: 1, 6: 1, 7: 2, 8: 2}[k])
    if obj["hp"] <= 0:
        obj["a"] = False; g.res_rev += 1
        for item, n in C.RES_YIELD[k]:
            p["inv"][item] = p["inv"].get(item, 0) + n
            p["gathered"] += n; g.stats["gathered"] += n
        if k in C.REGROW:
            obj["regrow"] = g.clock + C.REGROW[k]


def _eat(g, p):
    if g.clock < p["cd"]["eat"]:
        return
    p["cd"]["eat"] = g.clock + C.EAT_CD
    if p["hunger"] > 95:
        raise GameError("Вы не голодны")
    for item in C.FOOD_ORDER:
        if p["inv"].get(item, 0) > 0:
            p["inv"][item] -= 1
            eff = C.FOOD[item]
            p["hunger"] = min(100.0, p["hunger"] + eff["hunger"])
            p["hp"] = min(100.0, p["hp"] + eff["hp"])
            g.fx_add(p["x"], p["z"], 7); g.version += 1
            if item == "meat" and p["hp"] <= 0:
                _die(g, p, "сырое мясо")
            return
    raise GameError("Нет еды")


def _heal(g, p):
    if p["hp"] >= 100:
        raise GameError("Здоровье полное")
    if p["inv"].get("medkit", 0) > 0 and p["hp"] <= 60:
        p["inv"]["medkit"] -= 1; p["hp"] = min(100.0, p["hp"] + 75)
    elif p["inv"].get("bandage", 0) > 0:
        p["inv"]["bandage"] -= 1; p["hp"] = min(100.0, p["hp"] + 40)
    else:
        raise GameError("Нет бинтов 🩹 / аптечек ⛑️")
    g.fx_add(p["x"], p["z"], 7); g.version += 1


def _craft(g, p, data):
    item = data.get("item")
    r = C.RECIPES.get(item)
    if not r:
        raise GameError("Неизвестный рецепт")
    if r["needs"] == "bench" and not _near_build(g, p, "workbench"):
        raise GameError("Нужен верстак 🛠️ рядом (постройте его)")
    if r["needs"] == "fire" and not _near_build(g, p, "campfire"):
        raise GameError("Нужен костёр 🔥 рядом")
    if item in ("stone_axe", "axe", "club", "spear", "bow", "torch") and item in p["owned"]:
        raise GameError("Уже создано")
    if item == "cloth_armor" and p["armor"] in ("cloth", "bone"):
        raise GameError("Броня уже есть")
    if item == "bone_armor" and p["armor"] == "bone":
        raise GameError("Уже создано")
    _pay(g, p, r["cost"])
    _give(g, p, r["give"])
    g.fx_add(p["x"], p["z"], 4); g.version += 1


def _build(g, p, data):
    name = data.get("kind")
    bdef = C.BUILDINGS.get(name)
    if not bdef:
        raise GameError("Неизвестная постройка")
    if g.clock < p["cd"]["build"]:
        return
    p["cd"]["build"] = g.clock + C.BUILD_CD
    x, z = _num(data.get("x")), _num(data.get("z"))
    x, z = round(x / 0.25) * 0.25, round(z / 0.25) * 0.25
    if _dist(p["x"], p["z"], x, z) > C.BUILD_RANGE:
        raise GameError("Слишком далеко")
    rot = int(round(p["yaw"] / (math.pi / 2))) % 4
    k = C.BUILD_KIND[name]
    tmp = {"k": k, "x": x, "z": z, "rot": rot, "open": False}
    rect = W.build_rect(tmp)
    hx, hz = rect[2] / 2, rect[3] / 2
    pts = [(x - hx + 0.05, z - hz + 0.05), (x + hx - 0.05, z - hz + 0.05),
           (x - hx + 0.05, z + hz - 0.05), (x + hx - 0.05, z + hz - 0.05)]
    if not all(W.land(px, pz, g.seed) for px, pz in pts):
        raise GameError("Здесь нельзя строить (вода)")
    for ck in W.chunks_near(x, z, 3):
        for res in g.chunks.get(ck, ()):
            if not res["a"]:
                continue
            rr = max(C.RES_R[res["k"]], 0.5)
            if W.circle_rect(res["x"], res["z"], rr, rect):
                raise GameError("Мешает ресурс — расчистите (E)")
    for b in g.buildings:
        if W.rects_overlap(rect, W.build_rect(b)):
            raise GameError("Здесь уже построено")
    for wr in W.WRECK:
        if W.rects_overlap(rect, wr):
            raise GameError("Слишком близко к самолёту")
    for pl in g.players.values():
        if not pl["dead"] and W.circle_rect(pl["x"], pl["z"], C.PR + 0.1, rect):
            raise GameError("Здесь стоит игрок")
    for e in g.enemies:
        if W.circle_rect(e["x"], e["z"], C.ENEMY[e["k"]]["r"], rect):
            raise GameError("Слишком близко к врагу")
    _pay(g, p, bdef["cost"])
    b = {"id": g.nid(), "k": k, "x": float(x), "z": float(z), "hp": bdef["hp"], "mh": bdef["hp"],
         "rot": rot, "open": False}
    if name == "farm":
        b["ready"] = False; b["ready_at"] = g.clock + 90
    if name == "spike_trap":
        b["cd"] = 0.0
    g.buildings.append(b)
    g.bld_rev += 1; g.stats["built"] += 1
    g.fx_add(x, z, 4); g.version += 1


def _weapon(g, p, data):
    w = data.get("w")
    if w not in C.WEAPONS:
        raise GameError("Неизвестное оружие")
    if w not in p["owned"]:
        raise GameError("Сначала создайте (C — крафт)")
    p["weapon"] = w; g.version += 1


def _throw(g, p, data):
    kind = data.get("kind")
    if kind not in ("molotov", "bomb"):
        raise GameError("Неизвестный снаряд")
    if p["inv"].get(kind, 0) <= 0:
        raise GameError("Нет " + C.ITEM_NAMES[kind])
    p["inv"][kind] -= 1
    dx, dy, dz = _aim_dir(p)
    g.projectiles.append({"id": g.nid(), "k": kind, "x": p["x"], "z": p["z"], "y": _eye(g, p),
                          "vx": dx * 15, "vy": dy * 15 + 4, "vz": dz * 15, "owner": p["pid"], "t": 0.0})
    g.version += 1


def _toggle_door(g, p):
    for b in g.buildings:
        if C.BUILD_BY_KIND[b["k"]] == "door" and _dist(p["x"], p["z"], b["x"], b["z"]) < C.INTERACT_RANGE + 0.6:
            b["open"] = not b.get("open", False)
            g.bld_rev += 1
            return
    raise GameError("Рядом нет ворот")


def _start(g, p):
    if g.host_pid != p["pid"]:
        raise GameError("Начать может только хост 👑")
    if g.status != "waiting":
        raise GameError("Игра уже запущена")
    g.status = "playing"; g.t = C.START_T; g.day = 1; g.nights = 0
    for pl in g.players.values():
        pl["mx"] = pl["my"] = 0.0
    g.version += 1
    g.event("system", text=f"🌲 Вылазка началась! Переживите {C.WIN_NIGHTS} ночей. Стройте базу, крафтите (C), верстак открывает продвинутые рецепты!")


def _restart(g, p):
    if g.host_pid != p["pid"]:
        raise GameError("Новую игру запускает хост 👑")
    if g.status != "finished":
        raise GameError("Матч не завершён")
    g.new_world()
    g.status = "waiting"; g.result = None; g.t = C.START_T; g.day = 1; g.nights = 0
    g.stats = {"kills": 0, "gathered": 0, "built": 0}
    for pl in g.players.values():
        g.reset_player(pl)
    g.version += 1
    g.event("system", text="🔄 Новый мир. Хост может начать.")


def _chat(g, p, data):
    text = data.get("text")
    if not isinstance(text, str):
        raise GameError("Некорректное сообщение")
    text = "".join(ch for ch in text.strip() if ch.isprintable())[:200]
    if not text:
        raise GameError("Пустое сообщение")
    if g.clock < p["cd"]["chat"]:
        raise GameError("Не спамьте")
    p["cd"]["chat"] = g.clock + C.CHAT_CD
    g.event("chat", nick=p["nick"], slot=p["slot"], text=text)