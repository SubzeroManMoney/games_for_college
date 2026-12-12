// game/static/game/js/main.js
// One rAF loop, one set of listeners, one socket. Attack never depends on
// pointer lock; vaults snap the client to the authoritative landing spot.
import { net } from './net.js';
import { audio } from './audio.js';
import { world } from './world.js';
import { ui } from './ui.js';

const THREE = window.THREE;
const S_RUN = 4.0, S_WALK = 2.26, S_CROUCH = 1.13, S_CRAWL = 0.7;
const K_BASE = 4.6, K_CARRY = 4.48, VEIL = 6.0;

let snap = null, me = null, myRig = null, lastVersion = -1, phase = '';
let yaw = 0, pitch = .16, vaultSeen = -1;
let sens = 1, lantern = true, locked = false, devOpen = false;
let mdx = 0, mdy = 0, ndc = { x: 0, y: 0 };
const keys = Object.create(null);
let holdPrev = false, powerPrev = false, swingAt = 0, stepAt = 0;
let sendAt = 0, shake = 0, beatAt = 0, swingAnim = 0, wasSwinging = false;
let rayAt = 0, fpsAcc = 0, fpsN = 0, fps = 0, started = false, errOnce = false;
const tmp = new THREE.Vector3(), ray = new THREE.Raycaster();
const canvas = document.getElementById('stage');

// ─────────────────────────── boot ───────────────────────────
ui.init();
world.init(canvas);

const saved = localStorage.getItem('morok.room');
if (saved) ui.el.inRoom.value = saved;

ui.el.btnSound.onclick = () => {
  audio.boot();
  audio.setMuted(!audio.muted);
  ui.el.btnSound.textContent = audio.muted ? 'Звук: выкл' : 'Звук: вкл';
  ui.el.btnSound.dataset.on = String(!audio.muted);
};
ui.el.rngSens.oninput = (e) => { sens = parseFloat(e.target.value); };
ui.el.selQuality.onchange = (e) => world.setQuality(e.target.value);
ui.el.btnFull.onclick = () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen().catch(() => {});
};
ui.el.btnLock.onclick = () => { if (locked) document.exitPointerLock(); else grabMouse(); };
document.getElementById('btnJoin').onclick = enter;
ui.el.inNick.addEventListener('keydown', (e) => { if (e.key === 'Enter') enter(); });
ui.el.inRoom.addEventListener('keydown', (e) => { if (e.key === 'Enter') enter(); });
ui.el.btnStart.onclick = () => net.send({ type: 'start' });
ui.el.btnPick.onclick = () => {
  ui.el.pickWho.innerHTML = snap.people.map(p => `<option value="${p.slot}">${ui.esc(p.nick)}</option>`).join('');
  if (snap.killer_pick != null) ui.el.pickWho.value = snap.killer_pick;
  ui.show('scPick');
};
document.getElementById('pickOk').onclick = () => {
  net.send({ type: 'pick_killer', slot: parseInt(ui.el.pickWho.value, 10) });
  ui.show('scLobby');
};
document.getElementById('pickRand').onclick = () => { net.send({ type: 'pick_killer', slot: null }); ui.show('scLobby'); };
document.getElementById('pickClose').onclick = () => ui.show('scLobby');
ui.el.btnRematch.onclick = () => net.send({ type: 'rematch' });
document.getElementById('btnReload').onclick = () => location.reload();
ui.el.diffRow.onclick = (e) => {
  const d = e.target.closest('[data-diff]');
  if (d) net.send({ type: 'difficulty', value: d.dataset.diff });
};
ui.el.devTab.onclick = () => { devOpen = !devOpen; ui.el.devBox.hidden = !devOpen; };
ui.el.devBox.onclick = (e) => {
  const b = e.target.closest('[data-dev]');
  if (b) net.send({ type: 'dev', action: b.dataset.dev });
};

function enter() {
  if (started) return;
  const nick = ui.el.inNick.value.trim() || 'Странник';
  const room = (ui.el.inRoom.value.trim().replace(/[^A-Za-z0-9_-]/g, '').slice(0, 24)) || 'boloto';
  started = true;
  audio.boot();
  document.getElementById('btnJoin').disabled = true;
  net.join(nick, room);
  if (!loopRunning) { loopRunning = true; requestAnimationFrame(frame); }
}
let loopRunning = false;

// ─────────────────────────── socket wiring ───────────────────────────
net.onJoined = (s) => {
  document.getElementById('joinBox').hidden = true;
  absorb(s);
  route(s.phase);
};
net.onState = (s) => {
  if (s.version === lastVersion) return;
  lastVersion = s.version;
  absorb(s);
  route(s.phase);
};
net.onFail = (msg) => {
  started = false;
  document.getElementById('btnJoin').disabled = false;
  ui.show('scLobby');
  ui.toast(msg);
};
net.onLost = (msg) => {
  if (msg) ui.toast(msg);
  else { localStorage.removeItem('morok.pid'); location.reload(); }
};
net.onSound = (name, x, z) => {
  audio.play(name, x, z, me);
  if (name === 'skill_warn') return;
  const map = {
    gen_done: ['Генератор ожил.', 'good'], powered: ['Ворота запитаны.', 'good'],
    gate_open: ['Ворота открыты.', 'good'], collapse: ['ИСХОД. Болото закрывается.', 'bad'],
    hook: ['Кто-то на хуке.', 'bad'], taken: ['Болото забрало своё.', 'bad'],
    escape: ['Кто-то ушёл.', 'good'], unhook: ['Спасение с хука.', 'good'],
    wiggle_free: ['Вырвался из хватки.', 'good'], stun: ['Монстр оглушён паллетой.', 'good'],
    break: ['Паллета сломана.', 'bad'], trap_hit: ['Капкан сработал.', 'bad'],
    trap_off: ['Капкан снят.', 'good'], locker_grab: ['Монстр вытащил из шкафа.', 'bad'],
    chest: ['Сундук открыт.', 'good'], totem: ['Тотем очищен.', 'good'],
    hatch: ['Открылся люк.', 'good'], crow: ['Вороны выдали странника.', 'bad'],
    skill_tell: ['Кто-то сорвал проверку.', 'bad'], trial_begin: ['Испытание началось.', ''],
  };
  if (map[name]) { ui.note(map[name][0], map[name][1]); if (name !== 'trial_begin') ui.toast(map[name][0], map[name][1]); }
  if (name === 'noise') ui.addPing(x, z);
  if (name === 'hit' || name === 'down') { shake = Math.min(1, shake + .65); world.gore(x, z); if (me && Math.hypot(x - me.x, z - me.z) < 3) ui.hitFlash(); }
  if (name === 'stun' && me && me.team === 'killer') shake = 1;
};

// ─────────────────────────── state absorption ───────────────────────────
function absorb(s) {
  snap = s;
  me = s.people.find(p => p.me) || null;
  world.build(s);
  const kview = s.my_team === 'killer';
  world.sync(s, kview);

  const alive = new Set(s.people.map(p => p.slot));
  for (const k of Object.keys(world.rigs)) if (!alive.has(+k)) world.dropRig(+k);

  for (const p of s.people) {
    let rig = world.rigs[p.slot];
    const key = `${p.team}|${p.monster || ''}`;
    if (rig && rig.userData.key !== key) { world.dropRig(p.slot); rig = null; }
    if (!rig) { rig = world.rig(p.team, p.slot, p.monster); world.rigs[p.slot] = rig; }
    rig.userData.nick = p.nick;
    rig.userData.role = p.team;
    rig.userData.hp = p.hp;
    rig.userData.hooked = p.hooked;
    rig.userData.caught = p.caught;

    const hidden = p.dead || p.escaped || p.locker >= 0;
    if (hidden) { rig.visible = false; world.clearScratch(p.slot); world.clearBlood(p.slot); }
    else {
      rig.visible = !(p.me && p.team === 'killer');
      if (p.x !== undefined) {
        rig.userData.tx = p.x; rig.userData.tz = p.z;
        if (!rig.userData.seeded) { rig.position.set(p.x, 0, p.z); rig.userData.seeded = true; }
      }
      if (p.hooked) { rig.position.y = 1.2; rig.rotation.x = -Math.PI / 2; rig.scale.set(1, 1, 1); }
      else if (p.crawling) { rig.position.y = -.5; rig.rotation.x = 0; rig.scale.set(1, .45, 1); }
      else { rig.position.y = 0; rig.rotation.x = 0; rig.scale.set(1, 1, 1); }
      const op = (p.veiled && !p.me) ? .06 : 1;
      for (const m of (rig.userData.veilMats || [])) {
        if (m.opacity !== op) { m.transparent = op < 1; m.opacity = op; m.depthWrite = op >= 1; }
      }
      const stain = rig.getObjectByName('stain');
      if (stain) stain.visible = (s.my_team === 'survivor' && p.team === 'killer' && !p.veiled);
      if (rig.userData.lampLight) rig.userData.lampLight.intensity = (lantern && p.me && !p.veiled) ? .9 : 0;
      if (p.scratches) world.scratch(p.slot, p.scratches); else world.clearScratch(p.slot);
      if (kview && p.team === 'survivor' && p.hp === 1 && !p.hooked && !p.carried) world.blood(p.slot, p.x, p.z);
      else world.clearBlood(p.slot);
    }
    if (p.me) {
      myRig = rig;
      ui.skillSync(p.skill);
      if (p.vault_seq !== vaultSeen) {
        vaultSeen = p.vault_seq;
        if (p.x !== undefined) rig.position.set(p.x, 0, p.z);
      }
    }
  }
}

function route(next) {
  if (next === phase) {
    if (next === 'lobby') ui.lobby(snap);
    return;
  }
  phase = next;
  ui.sig = ''; ui.prepSig = '';
  if (next === 'lobby') { ui.show('scLobby'); ui.lobby(snap); }
  else if (next === 'prep') {
    ui.show('scPrep');
    ui.prep(snap, (i) => net.send({ type: 'pick_item', item: i }), (m) => net.send({ type: 'pick_monster', monster: m }));
    seedCamera();
  } else if (next === 'trial') {
    ui.show(null);
    ui.el.hint.hidden = locked;
    seedCamera();
    audio.tension(0);
  } else if (next === 'over') { ui.show('scOver'); ui.over(snap); audio.tension(0); }
}

function seedCamera() {
  if (!myRig || !me) return;
  yaw = me.team === 'killer' ? Math.PI : 0;
  pitch = .16;
  vaultSeen = me.vault_seq;
  const t = myRig.position;
  if (me.team === 'killer') {
    world.camera.rotation.order = 'YXZ';
    world.camera.rotation.y = yaw + Math.PI;
    world.camera.rotation.x = -pitch;
    world.camera.position.set(t.x, t.y + 2.3, t.z);
  } else {
    world.camera.position.set(t.x - Math.sin(yaw) * 4.2, t.y + 2.1, t.z - Math.cos(yaw) * 4.2);
    world.camera.lookAt(t.x, t.y + 1.5, t.z);
  }
}

// ─────────────────────────── input ───────────────────────────
function grabMouse() {
  if (locked) return;
  try {
    const p = canvas.requestPointerLock();
    if (p && p.catch) p.catch(() => ui.toast('Браузер отклонил захват. Осмотр работает и без него.'));
  } catch (e) { ui.toast('Захват мыши недоступен. Осмотр работает и без него.'); }
}

addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (e.code === 'Space') {
    e.preventDefault();
    if (ui.skillOn) pressSkill();
    else if (snap && snap.phase === 'trial' && me && me.team === 'killer') net.send({ type: 'input', input: withAim({ action: 'swing' }) });
  }
  if (e.code === 'KeyL') { e.preventDefault(); if (locked) document.exitPointerLock(); else grabMouse(); }
  if (e.code === 'KeyF' && me && me.team === 'survivor') lantern = !lantern;
  if (e.code.startsWith('Arrow')) e.preventDefault();
});
addEventListener('keyup', (e) => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

addEventListener('mousemove', (e) => {
  ndc.x = (e.clientX / innerWidth) * 2 - 1;
  ndc.y = -(e.clientY / innerHeight) * 2 + 1;
  if (snap && (snap.phase === 'trial' || snap.phase === 'prep')) {
    mdx += e.movementX || 0; mdy += e.movementY || 0;
  }
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('mousedown', (e) => {
  if (!snap) return;
  if (snap.phase !== 'trial' && snap.phase !== 'prep') return;
  if (e.button === 2) { grabMouse(); return; }
  if (e.button !== 0) return;
  if (ui.skillOn) { pressSkill(); return; }
  if (snap.phase === 'trial' && me && me.team === 'killer') swingAt = performance.now();
  else if (!locked) grabMouse();
});
addEventListener('mouseup', (e) => {
  if (e.button !== 0 || !swingAt) return;
  const held = (performance.now() - swingAt) / 1000;
  swingAt = 0;
  if (!snap || snap.phase !== 'trial' || !me || me.team !== 'killer') return;
  if (me.veiled) { ui.toast('В пелене нельзя бить. Q — выйти из пелены.'); return; }
  if (me.unveiling) { ui.toast('Вы ещё выходите из пелены.'); return; }
  if (me.power && me.power.swing_cd > 0.05) { ui.toast(`Удар не готов: ${me.power.swing_cd.toFixed(1)}с`); return; }
  net.send({ type: 'input', input: withAim({ action: held > .25 ? 'lunge' : 'swing' }) });
});
addEventListener('pointerlockchange', () => {
  locked = document.pointerLockElement === canvas;
  ui.el.btnLock.textContent = locked ? 'Мышь захвачена' : 'Захват мыши';
  ui.el.btnLock.dataset.on = String(locked);
  ui.el.hint.hidden = locked || !snap || snap.phase !== 'trial';
});
addEventListener('pointerlockerror', () => ui.toast('Захват не удался. Попробуйте ещё раз кликом.'));

function withAim(extra) {
  return Object.assign({
    dx: lastDX, dz: lastDZ, yaw,
    running: !!(keys.ShiftLeft || keys.ShiftRight),
    crouching: !!(keys.ControlLeft || keys.ControlRight),
    hold: !!keys.KeyE, item: !!keys.KeyQ,
  }, extra);
}
function pressSkill() {
  if (!ui.skillOn || ui.skillPressed) return;
  ui.skillPressed = true;
  net.send({ type: 'skill', t: net.serverNow() });
}

// ─────────────────────────── collision mirror ───────────────────────────
let lastDX = 0, lastDZ = 0;
function slide(nx, nz) {
  if (!snap) return [nx, nz];
  const r = .5;
  const rects = snap.walls.slice();
  if (snap.my_team === 'killer') {
    for (const p of snap.pallets) {
      if (p.state !== 'down') continue;
      if (p.yaw === 0) rects.push({ x: p.x - 1.3, z: p.z - .3, w: 2.6, h: .6 });
      else rects.push({ x: p.x - .3, z: p.z - 1.3, w: .6, h: 2.6 });
    }
  }
  for (const w of rects) {
    const cx = Math.max(w.x, Math.min(nx, w.x + w.w));
    const cz = Math.max(w.z, Math.min(nz, w.z + w.h));
    const dx = nx - cx, dz = nz - cz, d2 = dx * dx + dz * dz;
    if (d2 >= r * r) continue;
    if (d2 < 1e-6) {
      const o1 = (nx + r) - w.x, o2 = (w.x + w.w) - (nx - r);
      const o3 = (nz + r) - w.z, o4 = (w.z + w.h) - (nz - r);
      const m = Math.min(o1, o2, o3, o4);
      if (m === o1) nx = w.x - r; else if (m === o2) nx = w.x + w.w + r;
      else if (m === o3) nz = w.z - r; else nz = w.z + w.h + r;
    } else {
      const d = Math.sqrt(d2), push = r - d;
      nx += dx / d * push; nz += dz / d * push;
    }
  }
  return [nx, nz];
}

// ─────────────────────────── prompt logic ───────────────────────────
function promptFor() {
  if (!snap || snap.phase !== 'trial' || !me || me.dead || me.escaped) return null;
  const near = (arr, r) => arr.find(o => Math.hypot(o.x - me.x, o.z - me.z) < r);
  if (me.locker >= 0) return 'ВЫЙТИ ИЗ ШКАФА';
  if (me.channel) {
    return { break: 'ЛОМАЕМ ПАЛЛЕТУ', vault: 'ПЕРЕЛЕЗАЕМ', disarm: 'СНИМАЕМ КАПКАН',
      chest: 'ОТКРЫВАЕМ СУНДУК', totem: 'ОЧИЩАЕМ ТОТЕМ' }[me.channel.kind] || '…';
  }
  if (me.team === 'survivor') {
    if (snap.hatch && near([snap.hatch], 2.2)) return 'СПУСТИТЬСЯ В ЛЮК';
    const hooked = snap.people.find(p => p.team === 'survivor' && p.hooked && !p.dead && Math.hypot(p.x - me.x, p.z - me.z) < 2.5);
    if (hooked) return 'СПАСТИ С ХУКА';
    if (near(snap.traps, 1.8)) return 'СНЯТЬ КАПКАН';
    if (near(snap.pallets.filter(p => p.state === 'up'), 2.1)) return 'УРОНИТЬ ПАЛЛЕТУ';
    if (near(snap.pallets.filter(p => p.state === 'down'), 2.1)) return 'ПЕРЕЛЕЗТЬ ПАЛЛЕТУ';
    if (near(snap.windows, 2.1)) return 'ПЕРЕЛЕЗТЬ ОКНО';
    if (near(snap.chests.filter(c => !c.opened), 2.2)) return 'ОТКРЫТЬ СУНДУК';
    const tt = near(snap.totems.filter(t => !t.gone), 2.2);
    if (tt) return tt.hexed ? 'ОЧИСТИТЬ ПРОКЛЯТЫЙ ТОТЕМ' : 'ОЧИСТИТЬ ТОТЕМ';
    if (near(snap.lockers.filter(l => !l.mine), 1.8)) return 'СПРЯТАТЬСЯ В ШКАФ';
    const g = near(snap.gens.filter(g => !g.done), 2.6);
    if (g) return `ЧИНИТЬ · ${g.pct.toFixed(0)}%`;
    const hurt = snap.people.find(p => p.team === 'survivor' && !p.me && p.hp === 1 && !p.hooked && !p.dead && p.locker < 0 && Math.hypot(p.x - me.x, p.z - me.z) < 2.2);
    if (hurt) return `ЛЕЧИТЬ · ${hurt.nick}`;
    if (snap.powered) {
      const gate = near(snap.gates, 3.5);
      if (gate) return gate.open ? 'БЕГИТЕ ЗА ВОРОТА' : `ОТКРЫТЬ ВОРОТА · ${(gate.pct / 20 * 100).toFixed(0)}%`;
    }
    return null;
  }
  const held = snap.people.find(p => p.carried_by_me);
  if (held) return near(snap.hooks, 3) ? 'ПОВЕСИТЬ НА ХУК' : `НЕСЁТЕ ${held.nick} — ИЩИТЕ ХУК`;
  const down = snap.people.find(p => p.team === 'survivor' && p.hp === 0 && !p.hooked && !p.carried && !p.dead && p.locker < 0 && Math.hypot(p.x - me.x, p.z - me.z) < 2.5);
  if (down) return `ПОДНЯТЬ · ${down.nick}`;
  const lk = near(snap.lockers, 1.8);
  if (lk) return lk.breath ? 'ОТКРЫТЬ ШКАФ · СЛЫШНО ДЫХАНИЕ' : 'ОТКРЫТЬ ШКАФ';
  if (near(snap.traps, 1.8)) return 'ЗАБРАТЬ КАПКАН';
  if (near(snap.pallets.filter(p => p.state === 'down'), 2.1)) return 'СЛОМАТЬ ПАЛЛЕТУ';
  if (near(snap.windows, 2.1)) return 'ПЕРЕЛЕЗТЬ ОКНО';
  if (near(snap.gens.filter(g => !g.done && g.pct > 0), 2.6)) return 'ПНУТЬ ГЕНЕРАТОР';
  const pw = me.power || {};
  if (me.veiled) return 'Q — ВЫЙТИ ИЗ ПЕЛЕНЫ';
  if (pw.kind === 'traps') return `Q — КАПКАН (${3 - (pw.traps || 0)})`;
  if (pw.kind === 'rush') return pw.rush_cd > 0 ? `НАЛЁТ ЧЕРЕЗ ${pw.rush_cd.toFixed(1)}с` : 'Q — НАЛЁТ';
  return 'ЛКМ или SPACE — УДАР · Q — ПЕЛЕНА';
}

function hoverPlate(now) {
  if (!snap || snap.phase !== 'trial') { ui.plate(null); return; }
  if (now - rayAt < 110) return;
  rayAt = now;
  ray.setFromCamera(locked ? { x: 0, y: 0 } : ndc, world.camera);
  const targets = [];
  for (const k in world.rigs) { const r = world.rigs[k]; if (r.visible && r !== myRig) targets.push(r); }
  const hits = ray.intersectObjects(targets, true);
  let found = null;
  for (const h of hits) {
    let o = h.object;
    while (o && !o.userData.nick) o = o.parent;
    if (o && o.userData.nick) { found = o; break; }
  }
  if (!found) { ui.plate(null); return; }
  const u = found.userData;
  const sub = u.role === 'killer' ? 'МОНСТР'
    : u.hooked ? 'НА ХУКЕ' : u.caught ? 'В КАПКАНЕ' : u.hp === 0 ? 'ЛЕЖИТ' : u.hp === 1 ? 'РАНЕН' : 'ЦЕЛ';
  const sx = locked ? innerWidth / 2 : (ndc.x + 1) / 2 * innerWidth;
  const sy = locked ? innerHeight / 2 : (1 - ndc.y) / 2 * innerHeight;
  ui.plate(u.nick, sub, u.role === 'killer', sx, sy);
}

// ─────────────────────────── the loop ───────────────────────────
function step(dt) {
  if (!snap) return;
  const cam = world.camera;
  let lx = mdx * .002 * sens, ly = mdy * .002 * sens;
  mdx = 0; mdy = 0;
  if (keys.ArrowLeft) lx -= dt * 2.2;
  if (keys.ArrowRight) lx += dt * 2.2;
  if (keys.ArrowUp) ly -= dt * 1.6;
  if (keys.ArrowDown) ly += dt * 1.6;
  if (snap.phase === 'trial' || snap.phase === 'prep') {
    yaw -= lx;
    pitch = Math.max(-.35, Math.min(.85, pitch + ly));
  }

  const killer = me && me.team === 'killer';
  const inLocker = me && me.locker >= 0;

  if (snap.phase === 'trial' && myRig && me && !me.dead && !me.escaped) {
    const fwd = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0);
    const side = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
    let dx = Math.sin(yaw) * fwd - Math.cos(yaw) * side;
    let dz = Math.cos(yaw) * fwd + Math.sin(yaw) * side;
    const mag = Math.hypot(dx, dz);
    if (mag > 0) { dx /= mag; dz /= mag; }
    lastDX = dx; lastDZ = dz;

    let v;
    if (inLocker || me.caught || me.stunned || me.vaulting || me.rushing) v = 0;
    else if (killer) {
      v = me.veiled ? VEIL : me.unveiling ? K_BASE * .4
        : snap.people.some(p => p.carried_by_me) ? K_CARRY : K_BASE + (me.bloodlust || 0);
    }
    else if (me.hp === 0) v = S_CRAWL;
    else if (keys.ControlLeft || keys.ControlRight) v = S_CROUCH;
    else if (keys.ShiftLeft || keys.ShiftRight) v = S_RUN;
    else v = S_WALK;

    let nx = myRig.position.x + dx * v * dt, nz = myRig.position.z + dz * v * dt;
    [nx, nz] = slide(nx, nz);
    myRig.position.x = Math.max(.6, Math.min(snap.size - .6, nx));
    myRig.position.z = Math.max(.6, Math.min(snap.size - .6, nz));
    myRig.position.y = 0;
    myRig.rotation.y = yaw + Math.PI;

    if (mag > 0 && me.running && !inLocker) {
      stepAt -= dt;
      if (stepAt <= 0) { stepAt = .32; world.puff(myRig.position.x, myRig.position.z); }
    }
    if (me.x !== undefined) {
      const err = Math.hypot(me.x - myRig.position.x, me.z - myRig.position.z);
      if (err > 1.6 || me.vaulting || me.rushing || inLocker) {
        myRig.position.x = me.x; myRig.position.z = me.z;
      } else if (err > .6) {
        myRig.position.x += (me.x - myRig.position.x) * .08;
        myRig.position.z += (me.z - myRig.position.z) * .08;
      }
    }

    const t = myRig.position;
    if (inLocker) {
      cam.rotation.order = 'YXZ';
      cam.rotation.y = yaw + Math.PI; cam.rotation.x = -pitch * .5;
      cam.position.set(t.x, 1.55, t.z);
      world.claws.visible = false;
      world.camLamp.intensity = .12;
    } else if (killer) {
      const bob = mag > 0 ? Math.sin(performance.now() / 140) * .035 : 0;
      cam.rotation.order = 'YXZ';
      cam.rotation.y = yaw + Math.PI; cam.rotation.x = -pitch;
      cam.position.set(t.x + Math.sin(yaw) * .2, t.y + 2.3 + bob, t.z + Math.cos(yaw) * .2);
      world.claws.visible = !me.veiled;
      if (me.swinging && !wasSwinging) swingAnim = 1;
      wasSwinging = !!me.swinging;
      swingAnim = Math.max(0, swingAnim - dt * 3.2);
      const sw = Math.sin(swingAnim * Math.PI);
      world.clawArms.forEach((a, i) => {
        a.rotation.x = -sw * 1.3;
        a.position.z = -.9 - sw * .5;
        a.position.y = -.55 + sw * .25;
        a.rotation.z = (i ? 1 : -1) * (.15 + sw * .3);
      });
      world.camLamp.intensity = .42;
      world.camLamp.color.setHex(0xa8b8d0);
    } else {
      world.claws.visible = false;
      const dist = 4.2 * Math.cos(pitch);
      tmp.set(
        t.x - Math.sin(yaw) * dist - Math.cos(yaw) * .55,
        Math.max(.8, t.y + 2 + Math.sin(pitch) * 3),
        t.z - Math.cos(yaw) * dist + Math.sin(yaw) * .55);
      cam.position.lerp(tmp, .18);
      cam.lookAt(t.x + Math.sin(yaw) * 2, t.y + 1.5 - Math.sin(pitch) * 1.2, t.z + Math.cos(yaw) * 2);
      world.camLamp.intensity = lantern ? .75 : .28;
      world.camLamp.color.setHex(0xd8c090);
    }

    const now = performance.now();
    if (now - sendAt > 100) {
      sendAt = now;
      const input = withAim({});
      if (keys.KeyE && !holdPrev) input.action = 'interact';
      else if (!keys.KeyE && holdPrev) input.action = 'release';
      holdPrev = !!keys.KeyE;
      if (keys.KeyQ && !powerPrev && killer) input.action = 'power';
      powerPrev = !!keys.KeyQ;
      net.send({ type: 'input', input });
    }

    ui.prompt(promptFor(), me.channel, net.serverNow());
    ui.overlays({
      terror: (snap.my_team === 'survivor' && snap.terror != null) ? Math.max(0, 1 - snap.terror / 32) * .9 : 0,
      blind: me.blinded, caught: me.caught, locker: inLocker,
    });
    audio.tension(snap.terror != null ? Math.max(0, 1 - snap.terror / 32) : 0);
    if (snap.my_team === 'survivor' && snap.terror != null) {
      const rate = 200 + (snap.terror / 32) * 600, t2 = Date.now();
      if (t2 - beatAt > rate) { beatAt = t2; ui.beat(); audio.beat(snap.terror); }
    }
    ui.drawPings(cam, killer, tmp);
    hoverPlate(now);
  } else if (snap.phase === 'prep') {
    world.claws.visible = false;
    const fwd = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0);
    const side = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
    const sp = 14 * dt;
    cam.position.x += (Math.sin(yaw) * fwd - Math.cos(yaw) * side) * sp;
    cam.position.z += (Math.cos(yaw) * fwd + Math.sin(yaw) * side) * sp;
    cam.position.y += (keys.Space ? 1 : 0) * sp - (keys.KeyC ? 1 : 0) * sp;
    cam.position.y = Math.max(1.2, Math.min(26, cam.position.y));
    cam.rotation.order = 'YXZ'; cam.rotation.y = yaw; cam.rotation.x = -pitch;
    world.camLamp.intensity = .5;
    ui.prep(snap, (i) => net.send({ type: 'pick_item', item: i }), (m) => net.send({ type: 'pick_monster', monster: m }));
  } else {
    world.claws.visible = false;
    world.camLamp.intensity = .4;
    if (snap.phase === 'lobby') ui.lobby(snap);
  }

  // rigs: interpolation + gait
  for (const p of snap.people) {
    const rig = world.rigs[p.slot];
    if (!rig) continue;
    if (!p.me && p.x !== undefined && rig.visible) {
      rig.position.x += (p.x - rig.position.x) * .2;
      rig.position.z += (p.z - rig.position.z) * .2;
      const target = p.yaw + Math.PI;
      let d = target - rig.rotation.y;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      rig.rotation.y += d * .2;
    }
    const moving = p.running || (p.x !== undefined &&
      (Math.abs((rig.userData.tx || 0) - rig.position.x) > .02 || Math.abs((rig.userData.tz || 0) - rig.position.z) > .02));
    const L = rig.userData.limbs;
    if (L && !p.hooked && !p.crawling) {
      rig.userData.phase += dt * (moving ? (p.running ? 11 : 6.5) : 1.4);
      const s = Math.sin(rig.userData.phase) * (moving ? .6 : .05);
      L.armL.rotation.x = s; L.armR.rotation.x = -s;
      L.legL.rotation.x = -s; L.legR.rotation.x = s;
      L.elL.rotation.x = Math.max(0, -s) * .6; L.elR.rotation.x = Math.max(0, s) * .6;
      L.knL.rotation.x = Math.max(0, s) * .7; L.knR.rotation.x = Math.max(0, -s) * .7;
    }
    const t3 = performance.now();
    if (rig.userData.hips) rig.userData.hips.position.y = (rig.userData.team === 'killer' ? 1 : .85) + Math.sin(t3 / 800 + rig.userData.phase) * .02;
    if (rig.userData.head) rig.userData.head.rotation.z = Math.sin(t3 / 700 + rig.userData.phase) * .05;
    if (rig.userData.lamp) rig.userData.lamp.rotation.z = Math.sin(t3 / 500) * .1;
  }

  world.step(dt, myRig ? myRig.position : null);
  ui.skillDraw(net.serverNow());
  if (snap.phase === 'trial') ui.trial(snap, fps);

  if (shake > 0) {
    cam.position.x += (Math.random() - .5) * shake * .05;
    cam.position.y += (Math.random() - .5) * shake * .05;
    shake *= .85;
  }
}

function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(.1, world.clock ? world.clock.getDelta() : .016);
  fpsAcc += dt; fpsN++;
  if (fpsAcc >= .5) { fps = Math.round(fpsN / fpsAcc); fpsAcc = 0; fpsN = 0; }
  try { step(dt); } catch (err) { if (!errOnce) { console.error(err); errOnce = true; } }
  world.render();
}