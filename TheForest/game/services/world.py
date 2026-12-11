"""Бесконечный мир: детерминированный шум + ленивые чанки. height/noise совпадают с store.js."""
import math
import random
from . import constants as C

M32 = 0xFFFFFFFF


def hash2(ix, iz, seed):
    h = (ix * 374761393 + iz * 668265263 + seed * 974634) & M32
    h = (h ^ (h >> 13)) & M32
    h = (h * 1274126177) & M32
    h = (h ^ (h >> 16)) & M32
    return h / 4294967295.0


def noise(x, z, seed):
    ix, iz = math.floor(x), math.floor(z)
    fx, fz = x - ix, z - iz
    u = fx * fx * (3 - 2 * fx)
    v = fz * fz * (3 - 2 * fz)
    a = hash2(ix, iz, seed); b = hash2(ix + 1, iz, seed)
    c = hash2(ix, iz + 1, seed); d = hash2(ix + 1, iz + 1, seed)
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v


def height(x, z, seed):
    h = 0.0; amp = 1.0; f = 1.0 / 48.0
    for o in range(4):
        h += amp * (noise(x * f, z * f, seed + o * 101) * 2 - 1)
        amp *= 0.5; f *= 2.1
    h = h * 3.2 + 0.4
    d = math.hypot(x, z)
    t = C.smoothstep((d - 8.0) / 12.0)
    return 2.0 + (h - 2.0) * t


def land(x, z, seed, margin=0.0):
    return height(x, z, seed) > C.LAND_MIN + margin


def circle_rect(cx, cz, r, rect):
    x, z, w, d = rect
    nx = C.clamp(cx, x, x + w); nz = C.clamp(cz, z, z + d)
    dx, dz = cx - nx, cz - nz
    return dx * dx + dz * dz < r * r


def rects_overlap(a, b):
    return a[0] < b[0] + b[2] and b[0] < a[0] + a[2] and a[1] < b[1] + b[3] and b[1] < a[1] + a[3]


def build_rect(b):
    name = C.BUILD_BY_KIND[b["k"]]
    if name in ("wall", "door", "spike_wall"):
        hx, hz = C.wall_half(b["rot"])
        return (b["x"] - hx, b["z"] - hz, hx * 2, hz * 2)
    if name == "barricade":
        hx, hz = (1.0, 0.3) if b["rot"] % 2 == 0 else (0.3, 1.0)
        return (b["x"] - hx, b["z"] - hz, hx * 2, hz * 2)
    r = {"campfire": 0.9, "torch_post": 0.2, "shelter": 1.4, "drying_rack": 0.8,
         "farm": 1.0, "spike_trap": 0.7, "workbench": 0.9}.get(name, 0.5)
    return (b["x"] - r, b["z"] - r, r * 2, r * 2)


def solid_build(b):
    name = C.BUILD_BY_KIND[b["k"]]
    if name == "door" and b.get("open"):
        return False
    return name in ("wall", "door", "spike_wall", "barricade", "shelter", "workbench")


WRECK = [(-5.0, -12.0, 10.0, 2.6), (-1.2, -15.5, 2.4, 9.0), (-6.0, -13.8, 1.8, 3.2)]


def gen_chunk(cx, cz, seed):
    rng = random.Random(seed + cx * 73856093 + cz * 19349663)
    x0, z0 = cx * C.CH, cz * C.CH
    res = []; occupied = set()

    def place(kind, x, z):
        if not land(x, z, seed, 0.15):
            return
        if kind in (0, 1, 6, 8) and math.hypot(x, z) < 11:
            return
        cell = (int(x // 2.2), int(z // 2.2))
        for dx in (-1, 0, 1):
            for dz in (-1, 0, 1):
                if (cell[0] + dx, cell[1] + dz) in occupied:
                    return
        for wr in WRECK:
            if circle_rect(x, z, 1.6, wr):
                return
        occupied.add(cell)
        res.append({"k": kind, "x": float(x), "z": float(z),
                    "hp": C.RES_HP[kind], "a": True, "regrow": 0.0})

    for _ in range(rng.randint(5, 9)):
        place(0, x0 + rng.uniform(1, C.CH - 1), z0 + rng.uniform(1, C.CH - 1))
    for _ in range(rng.randint(2, 4)):
        place(6, x0 + rng.uniform(1, C.CH - 1), z0 + rng.uniform(1, C.CH - 1))
    for _ in range(rng.randint(2, 4)):
        place(1, x0 + rng.uniform(1, C.CH - 1), z0 + rng.uniform(1, C.CH - 1))
    if rng.random() < 0.25:
        place(8, x0 + rng.uniform(2, C.CH - 2), z0 + rng.uniform(2, C.CH - 2))
    for _ in range(rng.randint(2, 4)):
        place(2, x0 + rng.uniform(1, C.CH - 1), z0 + rng.uniform(1, C.CH - 1))
    for _ in range(rng.randint(3, 6)):
        place(4, x0 + rng.uniform(1, C.CH - 1), z0 + rng.uniform(1, C.CH - 1))
    for _ in range(rng.randint(1, 2)):
        place(5, x0 + rng.uniform(1, C.CH - 1), z0 + rng.uniform(1, C.CH - 1))
    if rng.random() < 0.18:
        place(7, x0 + rng.uniform(1, C.CH - 1), z0 + rng.uniform(1, C.CH - 1))
    if (cx, cz) == (0, -1):
        for ox, oz in ((-4.5, -6.0), (5.5, -7.0), (2.5, -3.0)):
            res.append({"k": 3, "x": float(ox), "z": float(oz), "hp": 1, "a": True, "regrow": 0.0})
    return res


def chunk_key(x, z):
    return (math.floor(x / C.CH), math.floor(z / C.CH))


def chunks_near(x, z, r):
    cx0 = math.floor((x - r) / C.CH); cx1 = math.floor((x + r) / C.CH)
    cz0 = math.floor((z - r) / C.CH); cz1 = math.floor((z + r) / C.CH)
    for cz in range(cz0, cz1 + 1):
        for cx in range(cx0, cx1 + 1):
            yield (cx, cz)


def blocked(g, x, z, r, solid_resources):
    if height(x, z, g.seed) < C.LAND_MIN:
        return True
    for ox, oz in ((r * 0.9, 0), (-r * 0.9, 0), (0, r * 0.9), (0, -r * 0.9)):
        if height(x + ox, z + oz, g.seed) < C.LAND_MIN:
            return True
    if solid_resources:
        for ck in chunks_near(x, z, r + 1.5):
            for res in g.chunks.get(ck, ()):
                rr = C.RES_R[res["k"]]
                if res["a"] and rr > 0:
                    dx, dz = x - res["x"], z - res["z"]
                    if dx * dx + dz * dz < (r + rr) ** 2:
                        return True
    for b in g.buildings:
        if solid_build(b) and circle_rect(x, z, r, build_rect(b)):
            return True
    for wr in WRECK:
        if circle_rect(x, z, r, wr):
            return True
    return False


def move_entity(g, x, z, r, dx, dz, solid_resources):
    nx = x + dx
    if not blocked(g, nx, z, r, solid_resources):
        x = nx
    nz = z + dz
    if not blocked(g, x, nz, r, solid_resources):
        z = nz
    return x, z