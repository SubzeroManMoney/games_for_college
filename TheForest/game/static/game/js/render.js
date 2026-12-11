// Рендер: Canvas 2D, камера, интерполяция чужих сущностей,
// клиентское предсказание своего персонажа, ночь/свет, миникарта.
export const SLOT_COLORS = ["#4fc3f7", "#81c784", "#ffb74d", "#ba68c8", "#f06292", "#fff176", "#4db6ac", "#ff8a65"];
const FX_TTL = 0.9;

function hash2(x, y, seed) {
  let h = (x * 374761393 + y * 668265263 + seed * 974634) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
const lerp = (a, b, t) => a + (b - a) * t;

export const render = {
  store: null, input: null,
  canvas: null, ctx: null, mini: null, mctx: null,
  night: null, nctx: null,
  dpr: 1, cw: 0, ch: 0,
  ground: null, groundSeed: -1, miniGround: null,
  remotes: new Map(),
  myR: null, localExhausted: false,
  prev: 0,

  init(deps) {
    Object.assign(this, deps);
    this.canvas = document.getElementById("game");
    this.ctx = this.canvas.getContext("2d");
    this.mini = document.getElementById("minimap");
    this.mctx = this.mini.getContext("2d");
    this.night = document.createElement("canvas");
    this.nctx = this.night.getContext("2d");
    window.addEventListener("resize", () => this.resize());
    this.resize();
    requestAnimationFrame((t) => this.frame(t));
  },

  resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.cw = window.innerWidth;
    this.ch = window.innerHeight;
    this.canvas.width = Math.round(this.cw * this.dpr);
    this.canvas.height = Math.round(this.ch * this.dpr);
    this.night.width = this.cw;
    this.night.height = this.ch;
  },

  rebuildGround() {
    const s = this.store, T = s.tile, W = s.cols * T, H = s.rows * T;
    const g = document.createElement("canvas");
    g.width = W; g.height = H;
    const c = g.getContext("2d");
    for (let ty = 0; ty < s.rows; ty++) {
      for (let tx = 0; tx < s.cols; tx++) {
        const code = s.terrain[ty][tx];
        const h = hash2(tx, ty, s.seed);
        const x = tx * T, y = ty * T;
        if (code === 1) {
          c.fillStyle = h < 0.5 ? "#1d4e6b" : "#1a4763";
          c.fillRect(x, y, T, T);
        } else if (code === 2) {
          c.fillStyle = h < 0.5 ? "#3a3f45" : "#34393f";
          c.fillRect(x, y, T, T);
          if (h > 0.7) { c.fillStyle = "#2c3036"; c.fillRect(x + 8, y + 10, 10, 6); }
        } else {
          const nearWater = [[1,0],[-1,0],[0,1],[0,-1]].some(([dx,dy]) => {
            const nx = tx+dx, ny = ty+dy;
            return nx>=0 && ny>=0 && nx<s.cols && ny<s.rows && s.terrain[ny][nx] === 1;
          });
          if (nearWater) {
            c.fillStyle = h < 0.5 ? "#cbb98a" : "#c2b083";
            c.fillRect(x, y, T, T);
            if (h > 0.6) { c.fillStyle = "#b3a175"; c.fillRect(x + 6, y + 18, 4, 3); }
          } else {
            const v = Math.floor(h * 14);
            c.fillStyle = `rgb(${43+v},${104+v},${50+v})`;
            c.fillRect(x, y, T, T);
            if (h > 0.93) { c.fillStyle = h > 0.965 ? "#e08bd0" : "#d8e86a"; c.fillRect(x + 14, y + 12, 3, 3); }
            else if (h < 0.06) { c.fillStyle = "#8b9299"; c.fillRect(x + 20, y + 22, 4, 3); }
            else if (h > 0.8 && h < 0.84) {
              c.strokeStyle = "rgba(30,70,35,.6)"; c.lineWidth = 1;
              c.beginPath();
              c.moveTo(x+8, y+24); c.lineTo(x+9, y+18);
              c.moveTo(x+12, y+24); c.lineTo(x+13, y+17);
              c.moveTo(x+16, y+24); c.lineTo(x+15, y+19);
              c.stroke();
            }
          }
        }
      }
    }
    // обломки самолёта
    const [fx, fy, fw, fh] = s.wreck[0];
    c.fillStyle = "rgba(20,20,20,.3)";
    c.beginPath(); c.ellipse(fx + fw/2, fy + fh/2 + 10, fw * 0.75, fh * 1.1, 0, 0, Math.PI * 2); c.fill();
    for (const [wx, wy, ww, wh] of s.wreck) {
      c.fillStyle = "#9aa3ad"; c.strokeStyle = "#6c757d"; c.lineWidth = 2;
      c.beginPath();
      if (c.roundRect) c.roundRect(wx, wy, ww, wh, 10); else c.rect(wx, wy, ww, wh);
      c.fill(); c.stroke();
    }
    c.fillStyle = "#c0392b"; c.fillRect(fx + 8, fy + fh/2 - 3, fw - 30, 6);
    c.fillStyle = "#2f3a44";
    for (let i = 0; i < 5; i++) { c.beginPath(); c.arc(fx + 26 + i * 24, fy + 14, 5, 0, Math.PI * 2); c.fill(); }
    c.fillStyle = "#5d666e";
    c.beginPath(); c.moveTo(fx + fw, fy + 6); c.lineTo(fx + fw + 16, fy + fh/2); c.lineTo(fx + fw, fy + fh - 6); c.closePath(); c.fill();
    this.ground = g;
    this.groundSeed = s.seed;

    const mg = document.createElement("canvas");
    mg.width = 144; mg.height = 144;
    const mc = mg.getContext("2d");
    const k = 144 / W;
    for (let ty = 0; ty < s.rows; ty++) for (let tx = 0; tx < s.cols; tx++) {
      const code = s.terrain[ty][tx];
      mc.fillStyle = code === 1 ? "#1d4e6b" : code === 2 ? "#3a3f45" : "#2f6b33";
      mc.fillRect(tx * T * k, ty * T * k, Math.ceil(T * k), Math.ceil(T * k));
    }
    this.miniGround = mg;
  },

  frame(t) {
    requestAnimationFrame((tt) => this.frame(tt));
    const dt = Math.min(0.05, Math.max(0.001, (t - this.prev) / 1000));
    this.prev = t;
    const s = this.store, ctx = this.ctx;
    if (!s.terrain) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = "#0b120c";
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
      return;
    }
    if (s.terrainChanged || this.groundSeed !== s.seed) {
      this.rebuildGround();
      s.terrainChanged = false;
      this.myR = null;
      this.remotes.clear();
    }
    this.updatePrediction(dt);
    const cam = s.cam;
    const k = 1 - Math.exp(-dt * 6);
    cam.x = lerp(cam.x, this.myR ? this.myR.x : s.spawn[0], k);
    cam.y = lerp(cam.y, this.myR ? this.myR.y : s.spawn[1], k);

    ctx.setTransform(this.dpr, 0, 0, this.dpr, this.dpr * (this.cw / 2 - cam.x), this.dpr * (this.ch / 2 - cam.y));
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.ground, 0, 0);
    const vx0 = cam.x - this.cw / 2 - 60, vx1 = cam.x + this.cw / 2 + 60;
    const vy0 = cam.y - this.ch / 2 - 60, vy1 = cam.y + this.ch / 2 + 60;
    const vis = (x, y) => x > vx0 && x < vx1 && y > vy0 && y < vy1;
    const now = t / 1000;

    this.drawWater(ctx, vx0, vy0, vx1, vy1, now);
    this.drawPickups(ctx, vis, now);
    this.drawWalls(ctx, vis);
    this.drawResourcesLower(ctx, vis, now);
    this.drawCritters(ctx, vis, dt, now);
    this.drawEnemies(ctx, vis, dt, now);
    this.drawPlayers(ctx, vis, dt, now);
    this.drawCanopies(ctx, vis, now);
    this.drawFlames(ctx, vis, now);
    this.drawFx(ctx, now);
    this.drawGhost(ctx);
    this.drawSmoke(ctx, now);
    this.drawNight(ctx, now);
    this.drawMinimap();
  },

  updatePrediction(dt) {
    const s = this.store, me = s.me;
    if (!me) { this.myR = null; return; }
    if (!this.myR) this.myR = { x: me.x, y: me.y };
    if (s.status !== "playing" || me.dead) {
      this.myR.x = me.x; this.myR.y = me.y;
      return;
    }
    const mv = this.input.getMove();
    const moving = Math.hypot(mv.x, mv.y) > 0.01;
    if (me.stamina <= 0) this.localExhausted = true;
    else if (me.stamina >= 20) this.localExhausted = false;
    const sprint = this.input.isSprint() && moving && !this.localExhausted && me.stamina > 0;
    const spd = sprint ? s.cfg.sprint : s.cfg.walk;
    if (moving) {
      const [nx, ny] = s.moveEntity(this.myR.x, this.myR.y, s.cfg.pr, mv.x * spd * dt, mv.y * spd * dt);
      this.myR.x = nx; this.myR.y = ny;
    }
    const err = Math.hypot(me.x - this.myR.x, me.y - this.myR.y);
    if (err > 60) { this.myR.x = me.x; this.myR.y = me.y; }
    else {
      const pull = Math.min(1, dt * 6);
      this.myR.x += (me.x - this.myR.x) * pull;
      this.myR.y += (me.y - this.myR.y) * pull;
    }
  },

  remote(key, x, y, dt) {
    let e = this.remotes.get(key);
    if (!e) { e = { rx: x, ry: y, dir: 0 }; this.remotes.set(key, e); }
    const dx = x - e.rx, dy = y - e.ry;
    if (Math.hypot(dx, dy) > 120) { e.rx = x; e.ry = y; }
    else {
      const k = 1 - Math.exp(-dt * 12);
      e.rx += dx * k; e.ry += dy * k;
    }
    if (Math.hypot(dx, dy) > 0.4) e.dir = Math.atan2(dy, dx);
    return e;
  },

  drawWater(ctx, vx0, vy0, vx1, vy1, now) {
    const s = this.store, T = s.tile;
    const tx0 = Math.max(0, Math.floor(vx0 / T)), tx1 = Math.min(s.cols - 1, Math.floor(vx1 / T));
    const ty0 = Math.max(0, Math.floor(vy0 / T)), ty1 = Math.min(s.rows - 1, Math.floor(vy1 / T));
    ctx.strokeStyle = "rgba(255,255,255,.10)";
    ctx.lineWidth = 1.5;
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
      if (s.terrain[ty][tx] !== 1) continue;
      const ph = now * 1.5 + tx * 1.7 + ty * 2.3;
      const ox = Math.sin(ph) * 4;
      ctx.beginPath();
      ctx.arc(tx * T + 16 + ox, ty * T + 16, 7, 0.2, Math.PI - 0.2);
      ctx.stroke();
    }
  },

  drawPickups(ctx, vis, now) {
    ctx.font = "14px system-ui";
    ctx.textAlign = "center";
    for (const pk of this.store.pickups) {
      if (!vis(pk.x, pk.y)) continue;
      const bob = Math.sin(now * 3 + pk.id) * 3;
      ctx.fillText(pk.k === "meat" ? "🥩" : "🧵", pk.x, pk.y + bob);
    }
  },

  drawWalls(ctx, vis) {
    const half = this.store.cfg.wall_size / 2;
    for (const b of this.store.buildings.values()) {
      if (b.k !== 0 || !vis(b.x, b.y)) continue;
      const x = b.x - half, y = b.y - half, size = half * 2;
      ctx.fillStyle = "#7a5a38";
      ctx.fillRect(x, y, size, size);
      ctx.strokeStyle = "#5e452c";
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 1, y + 1, size - 2, size - 2);
      ctx.beginPath();
      for (let i = 1; i < 4; i++) { ctx.moveTo(x + i * size / 4, y + 2); ctx.lineTo(x + i * size / 4, y + size - 2); }
      ctx.stroke();
      if (b.hp < b.mh * 0.6) {
        ctx.strokeStyle = "rgba(30,20,10,.8)";
        ctx.beginPath();
        ctx.moveTo(x + 6, y + 8); ctx.lineTo(x + size - 10, y + size - 6);
        ctx.moveTo(x + size - 8, y + 10); ctx.lineTo(x + 12, y + size - 12);
        ctx.stroke();
      }
    }
  },

  drawResourcesLower(ctx, vis, now) {
    for (const r of this.store.resources.values()) {
      if (!vis(r.x, r.y)) continue;
      if (r.k === 0) {
        if (r.a) {
          ctx.fillStyle = "rgba(0,0,0,.25)";
          ctx.beginPath(); ctx.ellipse(r.x, r.y + 6, 14, 6, 0, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = "#5b4230";
          ctx.beginPath(); ctx.arc(r.x, r.y, 7, 0, Math.PI * 2); ctx.fill();
        } else {
          ctx.fillStyle = "#6b4f35";
          ctx.beginPath(); ctx.arc(r.x, r.y, 8, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = "#8a6a48"; ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.arc(r.x, r.y, 4, 0, Math.PI * 2); ctx.stroke();
        }
      } else if (r.k === 1) {
        if (r.a) {
          ctx.fillStyle = "rgba(0,0,0,.22)";
          ctx.beginPath(); ctx.ellipse(r.x, r.y + 6, 15, 6, 0, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = "#7d8590"; ctx.strokeStyle = "#565c66"; ctx.lineWidth = 2;
          ctx.beginPath();
          for (let i = 0; i < 6; i++) {
            const a = i * Math.PI / 3 + hash2(r.id, i, 7) * 0.5;
            const rr = 12 + hash2(r.id, i, 13) * 5;
            const px = r.x + Math.cos(a) * rr, py = r.y + Math.sin(a) * rr * 0.8;
            if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
          }
          ctx.closePath(); ctx.fill(); ctx.stroke();
          ctx.fillStyle = "rgba(255,255,255,.18)";
          ctx.beginPath(); ctx.arc(r.x - 4, r.y - 5, 4, 0, Math.PI * 2); ctx.fill();
        } else {
          ctx.fillStyle = "rgba(125,133,144,.55)";
          for (let i = 0; i < 3; i++) {
            ctx.beginPath(); ctx.arc(r.x - 8 + i * 8, r.y + (i % 2) * 5, 4, 0, Math.PI * 2); ctx.fill();
          }
        }
      } else if (r.k === 2) {
        ctx.fillStyle = r.a ? "#2f7a3a" : "#4a5d3a";
        ctx.beginPath(); ctx.arc(r.x, r.y, 13, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = r.a ? "#39924a" : "#57694a";
        ctx.beginPath(); ctx.arc(r.x - 5, r.y - 4, 8, 0, Math.PI * 2); ctx.fill();
        if (r.a) {
          ctx.fillStyle = "#e05252";
          for (let i = 0; i < 5; i++) {
            const a = i * 1.256 + r.id;
            ctx.beginPath(); ctx.arc(r.x + Math.cos(a) * 8, r.y + Math.sin(a) * 8, 2.4, 0, Math.PI * 2); ctx.fill();
          }
        }
      } else {
        ctx.fillStyle = r.a ? "#8a6f4d" : "rgba(138,111,77,.5)";
        ctx.fillRect(r.x - 10, r.y - 8, 20, 16);
        ctx.strokeStyle = "#5e4a30"; ctx.lineWidth = 2;
        ctx.strokeRect(r.x - 10, r.y - 8, 20, 16);
        ctx.beginPath(); ctx.moveTo(r.x - 10, r.y); ctx.lineTo(r.x + 10, r.y); ctx.stroke();
      }
      if (r.a && r.hp < this.store.cfg.res_hp[r.k]) {
        ctx.fillStyle = "rgba(0,0,0,.5)";
        ctx.fillRect(r.x - 12, r.y - 22, 24, 4);
        ctx.fillStyle = "#ffb74d";
        ctx.fillRect(r.x - 12, r.y - 22, 24 * r.hp / this.store.cfg.res_hp[r.k], 4);
      }
    }
  },

  drawCanopies(ctx, vis, now) {
    for (const r of this.store.resources.values()) {
      if (r.k !== 0 || !r.a || !vis(r.x, r.y)) continue;
      const sway = Math.sin(now * 0.8 + r.x * 0.05) * 2;
      ctx.globalAlpha = 0.94;
      ctx.fillStyle = "#2c7a3f";
      ctx.beginPath(); ctx.arc(r.x + sway, r.y - 12, 22, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#35914a";
      ctx.beginPath(); ctx.arc(r.x - 12 + sway, r.y - 2, 15, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(r.x + 12 + sway, r.y - 2, 15, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#3fa657";
      ctx.beginPath(); ctx.arc(r.x - 4 + sway, r.y - 16, 9, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
    }
  },

  drawFlames(ctx, vis, now) {
    for (const b of this.store.buildings.values()) {
      if (b.k !== 1 || !vis(b.x, b.y)) continue;
      ctx.fillStyle = "#6b4a2f";
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(0.6); ctx.fillRect(-12, -3, 24, 6);
      ctx.rotate(-1.2); ctx.fillRect(-12, -3, 24, 6);
      ctx.restore();
      ctx.fillStyle = "#565c66";
      for (let i = 0; i < 6; i++) {
        const a = i * Math.PI / 3;
        ctx.beginPath(); ctx.arc(b.x + Math.cos(a) * 15, b.y + Math.sin(a) * 15, 3, 0, Math.PI * 2); ctx.fill();
      }
      const fl = Math.sin(now * 13 + b.id) * 2;
      ctx.fillStyle = "#ff9d3c";
      ctx.beginPath(); ctx.arc(b.x, b.y - 4, 9 + fl, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#ffd166";
      ctx.beginPath(); ctx.arc(b.x, b.y - 6, 5.5 + fl * 0.6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#fff3d6";
      ctx.beginPath(); ctx.arc(b.x, b.y - 7, 2.5, 0, Math.PI * 2); ctx.fill();
      for (let i = 0; i < 3; i++) {
        const p = (now * 0.6 + i * 0.33 + b.id * 0.1) % 1;
        ctx.fillStyle = `rgba(255,${150 + i * 30},60,${(1 - p) * 0.7})`;
        ctx.beginPath(); ctx.arc(b.x + Math.sin(p * 9 + i) * 6, b.y - 10 - p * 34, 2 * (1 - p), 0, Math.PI * 2); ctx.fill();
      }
    }
  },

  drawCritters(ctx, vis, dt, now) {
    const alive = new Set();
    for (const cr of this.store.critters) {
      const key = "c" + cr.id;
      alive.add(key);
      const e = this.remote(key, cr.x, cr.y, dt);
      if (!vis(e.rx, e.ry)) continue;
      const hop = Math.abs(Math.sin(now * 7 + cr.id)) * 3;
      ctx.fillStyle = "rgba(0,0,0,.2)";
      ctx.beginPath(); ctx.ellipse(e.rx, e.ry + 5, 8, 3, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#cfc8bd";
      ctx.beginPath(); ctx.ellipse(e.rx, e.ry - hop, 8, 6, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#bdb5a8";
      ctx.beginPath(); ctx.ellipse(e.rx - 3, e.ry - 8 - hop, 2.4, 5, -0.3, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(e.rx + 3, e.ry - 8 - hop, 2.4, 5, 0.3, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#333";
      ctx.beginPath(); ctx.arc(e.rx + 4, e.ry - 2 - hop, 1.2, 0, Math.PI * 2); ctx.fill();
    }
    for (const key of [...this.remotes.keys()]) if (key[0] === "c" && !alive.has(key)) this.remotes.delete(key);
  },

  drawEnemies(ctx, vis, dt, now) {
    const night = this.store.time && this.store.time.night;
    const alive = new Set();
    for (const en of this.store.enemies) {
      const key = "e" + en.id;
      alive.add(key);
      const e = this.remote(key, en.x, en.y, dt);
      if (!vis(e.rx, e.ry)) continue;
      const r = en.k === 1 ? 17 : 12;
      ctx.fillStyle = "rgba(0,0,0,.28)";
      ctx.beginPath(); ctx.ellipse(e.rx, e.ry + r * 0.6, r, r * 0.4, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = en.k === 1 ? "#6e1f1f" : "#a83232";
      ctx.strokeStyle = "#4a1414"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(e.rx, e.ry, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = "rgba(255,255,255,.75)"; ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(e.rx - r * 0.6, e.ry - 2); ctx.lineTo(e.rx + r * 0.6, e.ry - 2);
      ctx.moveTo(e.rx - r * 0.5, e.ry + 4); ctx.lineTo(e.rx + r * 0.5, e.ry + 4);
      ctx.stroke();
      const ex = Math.cos(e.dir), ey = Math.sin(e.dir);
      ctx.fillStyle = night ? "#ffe9a8" : "#fff";
      ctx.beginPath(); ctx.arc(e.rx + ex * 5 - ey * 4, e.ry + ey * 5 + ex * 4, 2.2, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(e.rx + ex * 5 + ey * 4, e.ry + ey * 5 - ex * 4, 2.2, 0, Math.PI * 2); ctx.fill();
      if (en.k === 1) {
        ctx.strokeStyle = "#d8cfc0"; ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(e.rx + ex * r, e.ry + ey * r);
        ctx.lineTo(e.rx + ex * (r + 14), e.ry + ey * (r + 14));
        ctx.stroke();
      }
      if (en.hp < en.mh) {
        ctx.fillStyle = "rgba(0,0,0,.55)";
        ctx.fillRect(e.rx - 14, e.ry - r - 10, 28, 4);
        ctx.fillStyle = "#e74c3c";
        ctx.fillRect(e.rx - 14, e.ry - r - 10, 28 * en.hp / en.mh, 4);
      }
    }
    for (const key of [...this.remotes.keys()]) if (key[0] === "e" && !alive.has(key)) this.remotes.delete(key);
  },

  drawPlayers(ctx, vis, dt, now) {
    const s = this.store;
    const alive = new Set();
    for (const p of s.players) {
      const key = "p" + p.slot;
      alive.add(key);
      let x, y, dir;
      if (p.is_me && this.myR) { x = this.myR.x; y = this.myR.y; dir = this.input.getAim(); }
      else {
        const e = this.remote(key, p.x, p.y, dt);
        x = e.rx; y = e.ry; dir = p.aim;
      }
      if (!vis(x, y)) continue;
      const color = SLOT_COLORS[p.slot % SLOT_COLORS.length];
      ctx.fillStyle = "rgba(0,0,0,.3)";
      ctx.beginPath(); ctx.ellipse(x, y + 8, 12, 5, 0, 0, Math.PI * 2); ctx.fill();
      if (p.dead) {
        ctx.fillStyle = "#6b6b6b";
        ctx.beginPath(); ctx.arc(x, y, 12, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = "#c0392b"; ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(x - 7, y - 7); ctx.lineTo(x + 7, y + 7);
        ctx.moveTo(x + 7, y - 7); ctx.lineTo(x - 7, y + 7);
        ctx.stroke();
      } else {
        ctx.fillStyle = color;
        ctx.strokeStyle = "rgba(0,0,0,.45)"; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(x, y, 13, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        if (p.is_me) {
          ctx.strokeStyle = "rgba(255,255,255,.5)"; ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.arc(x, y, 17, 0, Math.PI * 2); ctx.stroke();
        }
        let swing = 0;
        if (p.is_me) {
          const since = performance.now() - this.input.mySwing;
          if (since < 170) swing = Math.sin(since / 170 * Math.PI) * 1.1;
        }
        const a = dir + swing;
        const hx = x + Math.cos(a) * 15, hy = y + Math.sin(a) * 15;
        if (p.weapon === "axe") {
          ctx.strokeStyle = "#8a6a48"; ctx.lineWidth = 3.5;
          ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(x + Math.cos(a) * 27, y + Math.sin(a) * 27); ctx.stroke();
          ctx.fillStyle = "#b8c2cc";
          ctx.beginPath(); ctx.arc(x + Math.cos(a) * 27, y + Math.sin(a) * 27, 5, 0, Math.PI * 2); ctx.fill();
        } else if (p.weapon === "spear") {
          ctx.strokeStyle = "#a8845c"; ctx.lineWidth = 3;
          ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(x + Math.cos(a) * 36, y + Math.sin(a) * 36); ctx.stroke();
          ctx.fillStyle = "#d8dee4";
          ctx.beginPath(); ctx.arc(x + Math.cos(a) * 36, y + Math.sin(a) * 36, 3.4, 0, Math.PI * 2); ctx.fill();
        } else {
          ctx.fillStyle = "#e8c8a0";
          ctx.beginPath(); ctx.arc(hx, hy, 4.4, 0, Math.PI * 2); ctx.fill();
        }
        if (p.is_me && swing > 0.2) {
          ctx.strokeStyle = `rgba(255,255,255,${0.5 * swing})`;
          ctx.lineWidth = 3;
          ctx.beginPath(); ctx.arc(x, y, 30, dir - 0.7, dir + 0.7); ctx.stroke();
        }
        ctx.fillStyle = "#222";
        const ex = Math.cos(dir), ey = Math.sin(dir);
        ctx.beginPath(); ctx.arc(x + ex * 5 - ey * 4, y + ey * 5 + ex * 4, 1.8, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(x + ex * 5 + ey * 4, y + ey * 5 - ex * 4, 1.8, 0, Math.PI * 2); ctx.fill();
      }
      ctx.font = "bold 11px system-ui";
      ctx.textAlign = "center";
      ctx.lineWidth = 3;
      ctx.strokeStyle = "rgba(0,0,0,.75)";
      const label = p.is_me ? p.nick + " (вы)" : p.nick;
      ctx.strokeText(label, x, y - 26);
      ctx.fillStyle = p.dead ? "#999" : "#fff";
      ctx.fillText(label, x, y - 26);
      if (!p.dead) {
        ctx.fillStyle = "rgba(0,0,0,.55)";
        ctx.fillRect(x - 15, y - 21, 30, 4);
        ctx.fillStyle = p.hp > 40 ? "#58d68d" : "#e74c3c";
        ctx.fillRect(x - 15, y - 21, 30 * Math.max(0, p.hp) / 100, 4);
      }
    }
    for (const key of [...this.remotes.keys()]) if (key[0] === "p" && !alive.has(key)) this.remotes.delete(key);
  },

  drawFx(ctx, now) {
    const s = this.store;
    const elapsed = (performance.now() - s.fxRecv) / 1000;
    for (const f of s.fx) {
      const age = f.age + elapsed;
      if (age > FX_TTL) continue;
      const p = age / FX_TTL, a = 1 - p;
      if (f.k === 0) {
        ctx.strokeStyle = `rgba(255,90,70,${a})`; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(f.x, f.y, 8 + p * 26, 0, Math.PI * 2); ctx.stroke();
      } else if (f.k === 1 || f.k === 2 || f.k === 9) {
        ctx.fillStyle = f.k === 1 ? `rgba(139,105,70,${a})` : f.k === 2 ? `rgba(150,158,168,${a})` : `rgba(180,150,100,${a})`;
        for (let i = 0; i < 5; i++) {
          const ang = i * 1.256 + f.x;
          ctx.fillRect(f.x + Math.cos(ang) * p * 26 - 2, f.y + Math.sin(ang) * p * 26 - 2 - p * 8, 4, 4);
        }
      } else if (f.k === 3) {
        ctx.fillStyle = `rgba(224,82,82,${a})`;
        for (let i = 0; i < 4; i++) {
          const ang = i * 1.57 + f.y;
          ctx.beginPath(); ctx.arc(f.x + Math.cos(ang) * p * 20, f.y + Math.sin(ang) * p * 20 - p * 10, 3, 0, Math.PI * 2); ctx.fill();
        }
      } else if (f.k === 4) {
        ctx.strokeStyle = `rgba(210,190,140,${a})`; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.arc(f.x, f.y, 10 + p * 24, 0, Math.PI * 2); ctx.stroke();
      } else if (f.k === 5) {
        ctx.fillStyle = `rgba(240,240,240,${a * 0.7})`;
        for (let i = 0; i < 3; i++) {
          ctx.beginPath(); ctx.arc(f.x + Math.sin(p * 6 + i * 2) * 6, f.y - 12 - p * 30 - i * 8, 4 + p * 3, 0, Math.PI * 2); ctx.fill();
        }
      } else if (f.k === 6) {
        ctx.fillStyle = `rgba(120,20,20,${a * 0.8})`;
        ctx.beginPath(); ctx.arc(f.x, f.y, 6 + p * 22, 0, Math.PI * 2); ctx.fill();
      } else if (f.k === 7) {
        ctx.fillStyle = `rgba(110,230,140,${a})`;
        ctx.fillRect(f.x - 2, f.y - 8 - p * 22, 4, 12);
        ctx.fillRect(f.x - 6, f.y - 4 - p * 22, 12, 4);
      } else if (f.k === 8) {
        ctx.strokeStyle = `rgba(255,230,120,${a})`; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(f.x, f.y - p * 14, 4 + p * 10, 0, Math.PI * 2); ctx.stroke();
      }
    }
  },

  drawGhost(ctx) {
    const kind = this.input.buildKind;
    const s = this.store;
    if (!kind || !s.me || s.me.dead || !this.myR) return;
    const w = this.input.cursorWorld();
    const x = Math.round(w.x / 8) * 8, y = Math.round(w.y / 8) * 8;
    const ok = s.placementValid(kind, x, y);
    ctx.strokeStyle = "rgba(140,220,150,.25)";
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 6]);
    ctx.beginPath(); ctx.arc(this.myR.x, this.myR.y, s.cfg.build_range, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = ok ? "rgba(110,230,140,.35)" : "rgba(230,90,70,.35)";
    ctx.strokeStyle = ok ? "#58d68d" : "#e74c3c";
    ctx.lineWidth = 2;
    if (kind === "wall") {
      const half = s.cfg.wall_size / 2;
      ctx.fillRect(x - half, y - half, half * 2, half * 2);
      ctx.strokeRect(x - half, y - half, half * 2, half * 2);
    } else {
      ctx.beginPath(); ctx.arc(x, y, s.cfg.fire_r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
  },

  drawSmoke(ctx, now) {
    const wr = this.store.wreck[0];
    if (!wr) return;
    const x = wr[0] + wr[2] * 0.7, y = wr[1];
    for (let i = 0; i < 4; i++) {
      const p = (now * 0.25 + i * 0.25) % 1;
      ctx.fillStyle = `rgba(120,120,120,${(1 - p) * 0.16})`;
      ctx.beginPath(); ctx.arc(x + Math.sin(p * 7 + i) * 10, y - p * 90, 8 + p * 16, 0, Math.PI * 2); ctx.fill();
    }
  },

  phaseAlpha() {
    const tm = this.store.time, cfg = this.store.cfg;
    if (!tm || !cfg) return 0;
    const t = tm.t, D = cfg.day_len;
    if (t < 8) return lerp(0.78, 0, t / 8);
    if (t < D - 12) return 0;
    if (t < D) return lerp(0, 0.5, (t - (D - 12)) / 12);
    const nt = t - D;
    if (nt < 6) return lerp(0.5, 0.78, nt / 6);
    return 0.78;
  },

  drawNight(ctx, now) {
    const alpha = this.phaseAlpha();
    const s = this.store;
    const tm = s.time, D = s.cfg.day_len;
    let warm = 0;
    if (tm.t > D - 12 && tm.t < D) warm = Math.sin((tm.t - (D - 12)) / 12 * Math.PI);
    else if (tm.t < 8) warm = Math.sin(tm.t / 8 * Math.PI);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    if (warm > 0) {
      ctx.fillStyle = `rgba(255,130,50,${warm * 0.10})`;
      ctx.fillRect(0, 0, this.cw, this.ch);
    }
    if (alpha <= 0.01) return;
    const nc = this.nctx;
    nc.setTransform(1, 0, 0, 1, 0, 0);
    nc.globalCompositeOperation = "source-over";
    nc.clearRect(0, 0, this.cw, this.ch);
    nc.fillStyle = `rgba(8,10,30,${alpha})`;
    nc.fillRect(0, 0, this.cw, this.ch);
    nc.globalCompositeOperation = "destination-out";
    const toScreen = (wx, wy) => [wx - s.cam.x + this.cw / 2, wy - s.cam.y + this.ch / 2];
    const punch = (wx, wy, r, strength) => {
      const [sx, sy] = toScreen(wx, wy);
      if (sx < -r || sy < -r || sx > this.cw + r || sy > this.ch + r) return;
      const g = nc.createRadialGradient(sx, sy, 0, sx, sy, r);
      g.addColorStop(0, `rgba(0,0,0,${strength})`);
      g.addColorStop(1, "rgba(0,0,0,0)");
      nc.fillStyle = g;
      nc.beginPath(); nc.arc(sx, sy, r, 0, Math.PI * 2); nc.fill();
    };
    for (const p of s.players) {
      if (p.dead) continue;
      const px = p.is_me && this.myR ? this.myR.x : p.x;
      const py = p.is_me && this.myR ? this.myR.y : p.y;
      punch(px, py, p.is_me ? 175 : 150, 0.95);
    }
    for (const b of s.buildings.values()) {
      if (b.k === 1) punch(b.x, b.y, 210 + Math.sin(now * 9 + b.id) * 10, 1);
    }
    ctx.drawImage(this.night, 0, 0, this.cw, this.ch);
    if (alpha > 0.4) {
      const trees = [];
      for (const r of s.resources.values()) if (r.k === 0 && r.a) trees.push(r);
      if (trees.length) {
        for (let i = 0; i < 22; i++) {
          const tr = trees[(i * 7) % trees.length];
          const fx = tr.x + Math.sin(now * 0.7 + i * 2.1) * 46;
          const fy = tr.y + Math.cos(now * 0.9 + i * 1.7) * 38;
          const tw = 0.4 + 0.6 * Math.abs(Math.sin(now * 2 + i * 3));
          const [sx, sy] = toScreen(fx, fy);
          if (sx < 0 || sy < 0 || sx > this.cw || sy > this.ch) continue;
          ctx.fillStyle = `rgba(190,255,140,${tw * 0.8})`;
          ctx.beginPath(); ctx.arc(sx, sy, 1.6, 0, Math.PI * 2); ctx.fill();
        }
      }
    }
  },

  drawMinimap() {
    const s = this.store, mc = this.mctx;
    if (!this.miniGround) return;
    mc.setTransform(1, 0, 0, 1, 0, 0);
    mc.clearRect(0, 0, 144, 144);
    mc.drawImage(this.miniGround, 0, 0);
    const k = 144 / (s.cols * s.tile);
    for (const wr of s.wreck) {
      mc.fillStyle = "rgba(255,255,255,.8)";
      mc.fillRect(wr[0] * k, wr[1] * k, Math.max(2, wr[2] * k), Math.max(2, wr[3] * k));
    }
    for (const b of s.buildings.values()) {
      if (b.k === 1) {
        mc.fillStyle = "#ff9d3c";
        mc.beginPath(); mc.arc(b.x * k, b.y * k, 2.4, 0, Math.PI * 2); mc.fill();
      }
    }
    mc.fillStyle = "rgba(255,80,60,.85)";
    for (const en of s.enemies) { mc.beginPath(); mc.arc(en.x * k, en.y * k, 1.6, 0, Math.PI * 2); mc.fill(); }
    for (const p of s.players) {
      mc.fillStyle = p.dead ? "#777" : SLOT_COLORS[p.slot % SLOT_COLORS.length];
      mc.beginPath(); mc.arc(p.x * k, p.y * k, p.is_me ? 3.4 : 2.6, 0, Math.PI * 2); mc.fill();
      if (p.is_me) { mc.strokeStyle = "#fff"; mc.lineWidth = 1; mc.stroke(); }
    }
    if (s.time && s.time.night) {
      mc.fillStyle = "rgba(5,5,25,.4)";
      mc.fillRect(0, 0, 144, 144);
    }
    mc.strokeStyle = "rgba(255,255,255,.5)";
    mc.lineWidth = 1;
    mc.strokeRect((s.cam.x - this.cw / 2) * k, (s.cam.y - this.ch / 2) * k, this.cw * k, this.ch * k);
  },
};