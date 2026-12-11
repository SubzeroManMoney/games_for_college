// Состояние + клиентская копия рельефа/коллизий. height/noise совпадают с world.py.
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const ss = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
function imul(a, b) { return Math.imul(a, b) >>> 0; }
function hash2(ix, iz, seed) {
  let h = (imul(ix, 374761393) + imul(iz, 668265263) + imul(seed, 974634)) >>> 0;
  h = (h ^ (h >>> 13)) >>> 0;
  h = imul(h, 1274126177);
  h = (h ^ (h >>> 16)) >>> 0;
  return h / 4294967295;
}
function noise(x, z, seed) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, seed), b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed), d = hash2(ix + 1, iz + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export const store = {
  version: -1, myId: null, status: "waiting", result: null, hostSlot: null,
  cfg: null, seed: 0, terrainChanged: false,
  resources: new Map(), resRev: -1,
  buildings: new Map(), bldRev: -1,
  players: [], me: null, enemies: [], critters: [], pickups: [], projectiles: [], firePatches: [],
  fx: [], fxRecv: 0, time: null, stats: null, wreck: [],

  reset() {
    this.version = -1; this.myId = null; this.status = "waiting"; this.result = null;
    this.hostSlot = null; this.cfg = null; this.terrainChanged = false;
    this.resources.clear(); this.buildings.clear();
    this.players = []; this.me = null; this.enemies = []; this.critters = [];
    this.pickups = []; this.projectiles = []; this.firePatches = [];
    this.fx = []; this.time = null; this.stats = null; this.resRev = -1; this.bldRev = -1;
  },

  height(x, z) {
    let h = 0, amp = 1, f = 1 / 48;
    for (let o = 0; o < 4; o++) {
      h += amp * (noise(x * f, z * f, this.seed + o * 101) * 2 - 1);
      amp *= 0.5; f *= 2.1;
    }
    h = h * 3.2 + 0.4;
    const d = Math.hypot(x, z);
    return 2.0 + (h - 2.0) * ss((d - 8) / 12);
  },

  merge(s) {
    const isFull = !!s.cfg;
    if (s.version === this.version && !isFull) return false;
    this.version = s.version;
    this.myId = s.my_id; this.status = s.status; this.result = s.result; this.hostSlot = s.host_slot;
    this.time = s.time; this.stats = s.stats;
    this.players = s.players;
    this.me = s.players.find(p => p.is_me) || null;
    this.enemies = s.enemies.map(([id, k, x, z, hp, mh, st, anim]) => ({ id, k, x, z, hp, mh, st, anim }));
    this.critters = s.critters.map(([id, k, x, z, hp]) => ({ id, k, x, z, hp }));
    this.pickups = s.pickups.map(([id, k, x, z]) => ({ id, k, x, z }));
    this.projectiles = s.projectiles.map(([id, k, x, z, y]) => ({ id, k, x, z, y }));
    this.firePatches = s.fire_patches.map(([x, z, r, left]) => ({ x, z, r, left }));
    this.fx = s.fx.map(([x, z, k, age]) => ({ x, z, k, age }));
    this.fxRecv = performance.now();
    if (s.world) {
      this.wreck = s.world.wreck;
      if (s.world.seed !== this.seed) { this.seed = s.world.seed; this.terrainChanged = true; }
    }
    if (s.cfg) this.cfg = s.cfg;
    if (s.resources) {
      this.resources = new Map(s.resources.map(([id, k, x, z, hp, a]) => [id, { id, k, x, z, hp, a: !!a }]));
      this.resRev = s.res_rev;
    }
    if (s.buildings) {
      this.buildings = new Map(s.buildings.map(([id, k, x, z, hp, mh, rot, open, ready]) =>
        [id, { id, k, x, z, hp, mh, rot, open: !!open, ready: !!ready }]));
      this.bldRev = s.bld_rev;
    }
    return true;
  },

  landAt(x, z) { return this.height(x, z) > this.cfg.land_min; },
  circleRect(cx, cz, r, rect) {
    const [x, z, w, d] = rect;
    const nx = clamp(cx, x, x + w), nz = clamp(cz, z, z + d);
    return (cx - nx) ** 2 + (cz - nz) ** 2 < r * r;
  },
  buildRect(b) {
    const name = Object.keys(this.cfg.build_kind).find(k => this.cfg.build_kind[k] === b.k);
    if (name === "wall" || name === "door" || name === "spike_wall") {
      const hx = b.rot % 2 === 0 ? 1.0 : 0.18, hz = b.rot % 2 === 0 ? 0.18 : 1.0;
      return [b.x - hx, b.z - hz, hx * 2, hz * 2];
    }
    if (name === "barricade") {
      const hx = b.rot % 2 === 0 ? 1.0 : 0.3, hz = b.rot % 2 === 0 ? 0.3 : 1.0;
      return [b.x - hx, b.z - hz, hx * 2, hz * 2];
    }
    const r = { campfire: 0.9, torch_post: 0.2, shelter: 1.4, drying_rack: 0.8, farm: 1.0, spike_trap: 0.7, workbench: 0.9 }[name] || 0.5;
    return [b.x - r, b.z - r, r * 2, r * 2];
  },
  solidBuild(b) {
    const name = Object.keys(this.cfg.build_kind).find(k => this.cfg.build_kind[k] === b.k);
    if (name === "door" && b.open) return false;
    return ["wall", "door", "spike_wall", "barricade", "shelter", "workbench"].includes(name);
  },

  blocked(x, z, r) {
    if (!this.cfg) return false;
    if (this.height(x, z) < this.cfg.land_min) return true;
    for (const [ox, oz] of [[r * 0.9, 0], [-r * 0.9, 0], [0, r * 0.9], [0, -r * 0.9]]) {
      if (this.height(x + ox, z + oz) < this.cfg.land_min) return true;
    }
    for (const res of this.resources.values()) {
      const rr = this.cfg.res_r[res.k];
      if (res.a && rr > 0 && (x - res.x) ** 2 + (z - res.z) ** 2 < (r + rr) ** 2) return true;
    }
    for (const b of this.buildings.values()) {
      if (this.solidBuild(b) && this.circleRect(x, z, r, this.buildRect(b))) return true;
    }
    for (const wr of this.wreck) if (this.circleRect(x, z, r, wr)) return true;
    return false;
  },

  moveEntity(x, z, r, dx, dz) {
    let nx = x + dx;
    if (!this.blocked(nx, z, r)) x = nx;
    let nz = z + dz;
    if (!this.blocked(x, nz, r)) z = nz;
    return [x, z];
  },

  placementValid(name, x, z, rot) {
    if (!this.me || !this.cfg) return false;
    if (Math.hypot(x - this.me.x, z - this.me.z) > this.cfg.build_range) return false;
    const tmp = { k: this.cfg.build_kind[name], x, z, rot, open: false };
    const rect = this.buildRect(tmp);
    const hx = rect[2] / 2, hz = rect[3] / 2;
    const pts = [[x - hx + 0.05, z - hz + 0.05], [x + hx - 0.05, z - hz + 0.05],
                 [x - hx + 0.05, z + hz - 0.05], [x + hx - 0.05, z + hz - 0.05]];
    if (!pts.every(([px, pz]) => this.landAt(px, pz))) return false;
    const overlap = (a, b) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
    for (const res of this.resources.values()) {
      if (!res.a) continue;
      const rr = Math.max(this.cfg.res_r[res.k], 0.5);
      if (this.circleRect(res.x, res.z, rr, rect)) return false;
    }
    for (const b of this.buildings.values()) if (overlap(rect, this.buildRect(b))) return false;
    for (const wr of this.wreck) if (overlap(rect, wr)) return false;
    for (const p of this.players) {
      if (!p.dead && this.circleRect(p.x, p.z, this.cfg.pr + 0.1, rect)) return false;
    }
    return true;
  },
};