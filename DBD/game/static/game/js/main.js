// game/static/game/js/main.js
import { net } from './net.js';
import { audio } from './audio.js';
import { assets } from './assets.js';
import { world } from './world.js';
import { ui } from './ui.js';

const THREE = window.THREE;
const S_RUN = 4., S_WALK = 2.26, S_CROUCH = 1.13, S_CRAWL = .7;
const K_BASE = 4.6, K_CARRY = 4.48, VEIL = 6.;
const BODY_R = .5;

let snap = null, me = null, myRig = null, lastVersion = -1, phase = '';
let yaw = 0, pitch = .16, vaultSeen = -1;
let sens = 1, lantern = true, locked = false;
let studioOpen = false, menuOpen = false, devOpen = false;
let dragging = false, dragButton = -1, intentionalUnlock = false;
let mdx = 0, mdy = 0, ndc = { x: 0, y: 0 };
const keys = Object.create(null);
let holdPrev = false, powerPrev = false, swingAt = 0, stepAt = 0;
let sendAt = 0, shake = 0, beatAt = 0, swingAnim = 0, wasSwinging = false;
let rayAt = 0, fpsAcc = 0, fpsN = 0, fps = 0, started = false, errOnce = false;
let loopRunning = false, lastDX = 0, lastDZ = 0, pingMs = 0, frameAcc = 0, meterAt = 0;
const tmp = new THREE.Vector3(), ray = new THREE.Raycaster();
const canvas = document.getElementById('stage');

ui.init();
world.init(canvas);
ui.soundState(true);
ui.lanternState(true);
ui.lockState(false);
ui.sensState(1); ui.fxState(1); ui.expState(1.06);
ui.qualityState('auto');
const savedRoom = localStorage.getItem('morok.room');
if (savedRoom) ui.el.inRoom.value = savedRoom;

const PRELOAD = ['survivor', 'monster_morok', 'monster_kapkan', 'monster_kolotun',
  'generator', 'pallet', 'locker', 'chest', 'totem', 'totem_hex', 'hook', 'hatch',
  'gate', 'trap', 'tree', 'rock', 'grave', 'fence', 'window'];
assets.onProgress = (label, k) => ui.loading('Модели: ' + String(label).split('/').pop(), k);
(async () => {
  try {
    await assets.fetchManifest();
    const n = await assets.preload(PRELOAD);
    ui.loading('Готово', 1);
    setTimeout(() => ui.loading('', null), 700);
    if (n) ui.note(`Своих моделей загружено: ${n}`, 'good');
  } catch (e) {
    ui.loading('', null);
    ui.note('Ателье: манифест недоступен, работаем на заглушках', 'bad');
  }
})();

function inMatch() { return phase === 'trial' || phase === 'prep'; }
function blocked() { return menuOpen || studioOpen || devOpen; }

function toggleSound() { audio.boot(); audio.setMuted(!audio.muted); ui.soundState(!audio.muted); }
ui.el.btnSound.onclick = toggleSound;
ui.el.setSound.onclick = toggleSound;
ui.el.setSens.oninput = (e) => { sens = parseFloat(e.target.value); ui.sensState(sens); };
ui.el.setQuality.onchange = (e) => { world.setQualityMode(e.target.value); ui.qualityState(e.target.value); };
ui.el.setFx.oninput = (e) => { const v = parseFloat(e.target.value); world.setFx(v); ui.fxState(v); };
ui.el.setExp.oninput = (e) => { const v = parseFloat(e.target.value); world.setExposure(v); ui.expState(v); };
ui.el.setLantern.onclick = () => { lantern = !lantern; ui.lanternState(lantern); };
ui.el.setFull.onclick = () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen().catch(() => {});
};
ui.el.setResume.onclick = () => closeMenu(true);
ui.el.setLeave.onclick = () => { localStorage.removeItem('morok.pid'); location.reload(); };
ui.el.setStudio.onclick = openStudio;
ui.el.setDev.onclick = () => { devOpen = true; menuOpen = false; ui.setPanel(false); ui.setDevPanel(true); };
ui.el.devClose.onclick = () => { devOpen = false; ui.setDevPanel(false); };
ui.el.scrim.onclick = () => { if (ui.skillOn) { sendSkill(); return; } closeMenu(true); };
document.getElementById('btnSettings').onclick = () => openMenu();

const sendDev = (action, value) => net.send({ type: 'dev', action, value });
ui.el.devToggles.onclick = (e) => { const b = e.target.closest('[data-dev]'); if (b) sendDev(b.dataset.dev); };
ui.el.devGroups.onclick = (e) => { const b = e.target.closest('[data-dev]'); if (b) sendDev(b.dataset.dev); };
ui.el.devSpeed.oninput = (e) => {
  const v = parseFloat(e.target.value);
  ui.el.devSpeedVal.textContent = v.toFixed(2);
  sendDev('speed', v);
};

document.getElementById('btnJoin').onclick = enter;
ui.el.inNick.addEventListener('keydown', (e) => { if (e.key === 'Enter') enter(); });
ui.el.inRoom.addEventListener('keydown', (e) => { if (e.key === 'Enter') enter(); });
ui.el.btnStart.onclick = () => net.send({ type: 'start' });
ui.el.btnPick.onclick = () => {
  ui.el.pickWho.innerHTML = snap.people.map(p => `<option value="${p.slot}">${ui.esc(p.nick)}</option>`).join('');
  if (snap.killer_pick != null) ui.el.pickWho.value = snap.killer_pick;
  ui.showScreen('scPick');
};
document.getElementById('pickOk').onclick = () => { net.send({ type: 'pick_killer', slot: parseInt(ui.el.pickWho.value, 10) }); ui.showScreen(phase === 'lobby' ? 'scLobby' : null); };
document.getElementById('pickRand').onclick = () => { net.send({ type: 'pick_killer', slot: null }); ui.showScreen(phase === 'lobby' ? 'scLobby' : null); };
document.getElementById('pickClose').onclick = () => ui.showScreen(phase === 'lobby' ? 'scLobby' : null);
ui.el.btnRematch.onclick = () => net.send({ type: 'rematch' });
document.getElementById('btnReload').onclick = () => location.reload();
ui.el.diffRow.onclick = (e) => { const d = e.target.closest('[data-diff]'); if (d) net.send({ type: 'difficulty', value: d.dataset.diff }); };

/* ── меню: закрывается всегда, захват мыши —_best effort, не условие ── */
function openMenu() {
  if (studioOpen) return;
  menuOpen = true; devOpen = false;
  ui.setDevPanel(false);
  ui.setPanel(true);
  ui.lockNote(locked ? 'Мышь захвачена. ESC или «Продолжить» — вернуться в игру.'
    : 'Мышь свободна. «Продолжить» закрывает меню; обзор — перетаскиванием или захватом.');
  for (const k in keys) keys[k] = false;
  dragging = false;
  if (document.pointerLockElement) { intentionalUnlock = true; document.exitPointerLock(); }
}
function closeMenu(tryCapture) {
  menuOpen = false; devOpen = false;
  ui.setPanel(false); ui.setDevPanel(false);
  if (tryCapture && inMatch()) requestCapture();
}
function requestCapture() {
  if (locked || !canvas.requestPointerLock) return;
  try {
    const p = canvas.requestPointerLock();
    if (p && p.catch) p.catch(() => {
      ui.lockNote('Захват недоступен — осмотр работает перетаскиванием мыши.');
    });
  } catch (e) {
    ui.lockNote('Захват недоступен — осмотр работает перетаскиванием мыши.');
  }
}

function openStudio() {
  studioOpen = true; menuOpen = false; devOpen = false;
  ui.setPanel(false); ui.setDevPanel(false);
  ui.showScreen('scStudio');
  if (document.pointerLockElement) { intentionalUnlock = true; document.exitPointerLock(); }
  refreshStudio();
}
function closeStudio() { studioOpen = false; route(phase, true); }
async function refreshStudio() {
  ui.el.paneStatus.innerHTML = '<p>Читаю папки…</p>';
  try {
    await assets.fetchManifest();
    ui.studio(assets.report(), assets.manifest.folders, assets.manifest.aliases);
  } catch (e) {
    ui.el.paneStatus.innerHTML = '<p class="warn">Манифест недоступен. Проверьте, что сервер запущен.</p>';
  }
}
ui.el.studioClose.onclick = closeStudio;
ui.el.studioReload.onclick = refreshStudio;
ui.el.studioApply.onclick = async () => {
  ui.loading('Перезагрузка моделей', 0);
  assets.reset();
  try { await assets.fetchManifest(); await assets.preload(PRELOAD); } catch (e) { /* заглушки */ }
  for (const k of Object.keys(world.rigs)) world.dropRig(+k);
  for (const grp of Object.values(world.props)) {
    for (const k of Object.keys(grp)) { world.scene.remove(grp[k]); delete grp[k]; }
  }
  if (world.hatch) { world.scene.remove(world.hatch); world.hatch = null; }
  lastVersion = -1;
  if (snap) absorb(snap);
  ui.loading('', null);
  ui.toast('Модели применены к сцене', 'good');
  refreshStudio();
};
document.querySelector('.studioTabs').onclick = (e) => {
  const b = e.target.closest('[data-tab]');
  if (!b) return;
  document.querySelectorAll('.studioTabs button').forEach(x => x.classList.toggle('on', x === b));
  for (const [tab, pane] of [['status', 'paneStatus'], ['folders', 'paneFolders'], ['manual', 'paneManual'], ['config', 'paneConfig']]) {
    ui.el[pane].hidden = tab !== b.dataset.tab;
  }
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

net.onJoined = (s) => { document.getElementById('joinBox').hidden = true; absorb(s); route(s.phase); };
net.onState = (s) => { if (s.version === lastVersion) return; lastVersion = s.version; absorb(s); route(s.phase); };
net.onFail = (msg) => { started = false; document.getElementById('btnJoin').disabled = false; ui.showScreen('scLobby'); ui.toast(msg); };
net.onLost = (msg) => { if (msg) ui.toast(msg); else { localStorage.removeItem('morok.pid'); location.reload(); } };
net.onPing = (ms) => { pingMs = ms; };
net.onSound = (name, x, z) => {
  audio.play(name, x, z, me);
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
  if (name === 'hit' || name === 'down') {
    shake = Math.min(1, shake + .65); world.gore(x, z);
    if (me && Math.hypot(x - me.x, z - me.z) < 3) ui.hitFlash();
  }
  if (name === 'stun' && me && me.team === 'killer') shake = 1;
};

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
    rig.userData.nick = p.nick; rig.userData.role = p.team; rig.userData.hp = p.hp;
    rig.userData.hooked = p.hooked; rig.userData.caught = p.caught;
    const gone = p.dead || p.escaped || p.hidden;
    if (gone) { rig.visible = false; world.clearScratch(p.slot); world.clearBlood(p.slot); }
    else {
      rig.visible = !(p.me && p.team === 'killer');
      if (p.x !== undefined) {
        rig.userData.tx = p.x; rig.userData.tz = p.z;
        if (!rig.userData.seeded) { rig.position.set(p.x, 0, p.z); rig.userData.seeded = true; }
      }
      if (p.hooked) { rig.position.y = 1.2; rig.rotation.x = -Math.PI / 2; rig.scale.set(1, 1, 1); }
      else if (p.crawling) { rig.position.y = -.5; rig.rotation.x = 0; rig.scale.set(1, .45, 1); }
      else { rig.position.y = 0; rig.rotation.x = 0; rig.scale.set(1, 1, 1); }
      const op = p.ghost ? .34 : ((p.veiled && !p.me) ? .06 : 1);
      for (const m of (rig.userData.veilMats || [])) {
        if (m && m.opacity !== op) { m.transparent = op < 1; m.opacity = op; m.depthWrite = op >= 1; m.needsUpdate = true; }
      }
      const stain = rig.getObjectByName('stain');
      if (stain) stain.visible = (s.my_team === 'survivor' && p.team === 'killer' && !p.veiled);
      if (rig.userData.lampLight) rig.userData.lampLight.intensity = (lantern && p.me && !p.veiled) ? 1. : 0;
      if (p.scratches) world.scratch(p.slot, p.scratches); else world.clearScratch(p.slot);
      if ((kview || (s.dev && s.dev.reveal)) && p.team === 'survivor' && p.hp === 1 && !p.hooked && !p.carried) world.blood(p.slot, p.x, p.z);
      else world.clearBlood(p.slot);
    }
    if (p.me) {
      myRig = rig;
      if (p.skill && p.skill.on && p.skill.seq !== ui.skillSeq) { ui.skillStart(p.skill); audio.play('skill_warn'); }
      if (p.vault_seq !== vaultSeen) { vaultSeen = p.vault_seq; if (p.x !== undefined) rig.position.set(p.x, 0, p.z); }
    }
  }
}

function route(next, force) {
  if (studioOpen) return;
  if (next === phase && !force) { if (next === 'lobby') ui.lobby(snap); return; }
  phase = next;
  ui.sig = '';
  if (!force) ui.prepSig = '';
  if (next === 'lobby') { ui.showScreen('scLobby'); ui.lobby(snap); }
  else if (next === 'prep') {
    ui.showScreen('scPrep');
    ui.prep(snap, i => net.send({ type: 'pick_item', item: i }), m => net.send({ type: 'pick_monster', monster: m }));
    if (!force) seedCamera();
  } else if (next === 'trial') {
    ui.showScreen(null);
    if (!force) seedCamera();
    audio.tension(0);
    if (snap) ui.trial(snap, fps, { ping: pingMs });
  } else if (next === 'over') { ui.showScreen('scOver'); ui.over(snap); audio.tension(0); }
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

function sendSkill() {
  if (!ui.skillOn || ui.skillPressed) return;
  const res = ui.skillJudge();
  ui.skillVerdict(res);
  audio.play(res === 'fail' ? 'skill_fail' : res === 'great' ? 'skill_great' : 'skill_ok');
  if (res !== 'fail') ui.goodFlash();
  net.send({ type: 'skill', result: res });
}
function killerSwing(held) {
  if (!me || me.team !== 'killer') return;
  const nocd = snap.dev && snap.dev.nocd;
  if (me.veiled && !nocd) { ui.toast('В пелене нельзя бить. Q — выйти.'); return; }
  if (me.unveiling && !nocd) { ui.toast('Вы ещё выходите из пелены.'); return; }
  if (me.power && me.power.swing_cd > .05 && !nocd) { ui.toast(`Удар не готов: ${me.power.swing_cd.toFixed(1)}с`); return; }
  swingAnim = 1;
  net.send({ type: 'input', input: withAim({ action: held > .25 ? 'lunge' : 'swing' }) });
}

addEventListener('keydown', (e) => {
  if (e.code === 'Escape') {
    e.preventDefault();
    if (studioOpen) { closeStudio(); return; }
    if (devOpen) { devOpen = false; ui.setDevPanel(false); return; }
    if (menuOpen) { closeMenu(true); return; }
    if (inMatch() || phase === 'lobby' || phase === 'over') openMenu();
    return;
  }
  if (e.code === 'Space') {
    e.preventDefault();
    if (ui.skillOn) { sendSkill(); return; }
    if (!blocked() && snap && snap.phase === 'trial' && me && me.team === 'killer') killerSwing(0);
    return;
  }
  if (blocked()) return;
  keys[e.code] = true;
  if (e.code === 'KeyF' && me && me.team === 'survivor') { lantern = !lantern; ui.lanternState(lantern); }
  if (e.code.startsWith('Arrow')) e.preventDefault();
});
addEventListener('keyup', (e) => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; dragging = false; });

addEventListener('mousemove', (e) => {
  ndc.x = (e.clientX / innerWidth) * 2 - 1;
  ndc.y = -(e.clientY / innerHeight) * 2 + 1;
  if (blocked() || !snap || !inMatch()) return;
  // захваченная мышь — свободный обзор; иначе — перетаскивание, чтобы игра не блокировалась
  if (locked || dragging) { mdx += e.movementX || 0; mdy += e.movementY || 0; }
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('mousedown', (e) => {
  if (!snap || studioOpen) return;
  if (ui.skillOn) { sendSkill(); return; }
  if (menuOpen) { closeMenu(true); return; }
  if (!inMatch()) return;
  dragging = true; dragButton = e.button;
  if (!locked) requestCapture();
  if (e.button === 0 && locked && snap.phase === 'trial' && me && me.team === 'killer') swingAt = performance.now();
});
addEventListener('mouseup', (e) => {
  if (e.button === dragButton) { dragging = false; dragButton = -1; }
  if (e.button !== 0 || !swingAt) return;
  const held = (performance.now() - swingAt) / 1000;
  swingAt = 0;
  if (!snap || snap.phase !== 'trial' || blocked()) return;
  killerSwing(held);
});
addEventListener('pointerlockchange', () => {
  const was = locked;
  locked = document.pointerLockElement === canvas;
  ui.lockState(locked);
  if (locked) {
    menuOpen = false; devOpen = false;
    ui.setPanel(false); ui.setDevPanel(false);
    ui.el.hint.hidden = true;
    intentionalUnlock = false;
    return;
  }
  if (intentionalUnlock) { intentionalUnlock = false; return; }
  if (was && inMatch() && !studioOpen && !menuOpen) openMenu();
});
addEventListener('pointerlockerror', () => {
  ui.lockNote('Захват недоступен — осмотр работает перетаскиванием мыши.');
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { for (const k in keys) keys[k] = false; dragging = false; }
});

function withAim(extra) {
  return Object.assign({
    dx: lastDX, dz: lastDZ, yaw,
    running: !!(keys.ShiftLeft || keys.ShiftRight),
    crouching: !!(keys.ControlLeft || keys.ControlRight),
    hold: !!keys.KeyE, item: !!keys.KeyQ,
  }, extra);
}

function slide(nx, nz) {
  if (!snap) return [nx, nz];
  if (me && me.noclip) return [nx, nz];
  const r = BODY_R;
  const rects = snap.walls.slice();
  if (snap.my_team === 'killer') {
    for (const p of snap.pallets) {
      if (p.state !== 'down') continue;
      if (p.yaw === 0) rects.push({ x: p.x - 1.3, z: p.z - .3, w: 2.6, h: .6 });
      else rects.push({ x: p.x - .3, z: p.z - 1.3, w: .6, h: 2.6 });
    }
  }
  let x = nx, z = nz;
  for (let pass = 0; pass < 4; pass++) {
    let hit = false;
    for (const w of rects) {
      const x0 = w.x, z0 = w.z, x1 = w.x + w.w, z1 = w.z + w.h;
      const cx = Math.max(x0, Math.min(x, x1));
      const cz = Math.max(z0, Math.min(z, z1));
      const dx = x - cx, dz = z - cz, d2 = dx * dx + dz * dz;
      if (d2 >= r * r) continue;
      hit = true;
      if (d2 > 1e-8) {
        const d = Math.sqrt(d2), push = r - d + 1e-4;
        x += dx / d * push; z += dz / d * push;
      } else {
        const left = x - x0, right = x1 - x, top = z - z0, bottom = z1 - z;
        const m = Math.min(left, right, top, bottom);
        if (m === left) x = x0 - r - 1e-4;
        else if (m === right) x = x1 + r + 1e-4;
        else if (m === top) z = z0 - r - 1e-4;
        else z = z1 + r + 1e-4;
      }
    }
    if (!hit) break;
  }
  return [x, z];
}

function promptFor() {
  if (!snap || snap.phase !== 'trial' || !me || me.dead || me.escaped) return null;
  const near = (arr, r) => arr.find(o => Math.hypot(o.x - me.x, o.z - me.z) < r);
  if (me.locker >= 0) return 'ВЫЙТИ ИЗ ШКАФА';
  if (me.channel) {
    return { break: 'ЛОМАЕМ ПАЛЛЕТУ', vault: 'ПЕРЕЛЕЗАЕМ', disarm: 'СНИМАЕМ КАПКАН',
      chest: 'ОТКРЫВАЕМ СУНДУК', totem: 'ОЧИЩАЕМ ТОТЕМ' }[me.channel.kind] || '…';
  }
  if (me.team === 'survivor') {
    if (snap.hatch && near([snap.hatch], 2.4)) return 'СПУСТИТЬСЯ В ЛЮК';
    const hooked = snap.people.find(p => p.team === 'survivor' && p.hooked && !p.dead && p.x !== undefined && Math.hypot(p.x - me.x, p.z - me.z) < 2.6);
    if (hooked) return 'СПАСТИ С ХУКА';
    if (near(snap.traps, 1.9)) return 'СНЯТЬ КАПКАН';
    if (near(snap.pallets.filter(p => p.state === 'up'), 2.2)) return 'УРОНИТЬ ПАЛЛЕТУ';
    if (near(snap.pallets.filter(p => p.state === 'down'), 2.2)) return 'ПЕРЕЛЕЗТЬ ПАЛЛЕТУ';
    if (near(snap.windows, 2.2)) return 'ПЕРЕЛЕЗТЬ ОКНО';
    if (near(snap.chests.filter(c => !c.opened), 2.3)) return 'ОТКРЫТЬ СУНДУК';
    const tt = near(snap.totems.filter(t => !t.gone), 2.3);
    if (tt) return tt.hexed ? 'ОЧИСТИТЬ ПРОКЛЯТЫЙ ТОТЕМ' : 'ОЧИСТИТЬ ТОТЕМ';
    if (near(snap.lockers.filter(l => !l.mine), 1.9)) return 'СПРЯТАТЬСЯ В ШКАФ';
    const g = near(snap.gens.filter(g => !g.done), 2.7);
    if (g) return `ЧИНИТЬ · ${g.pct.toFixed(0)}%`;
    const hurt = snap.people.find(p => p.team === 'survivor' && !p.me && p.hp === 1 && !p.hooked && !p.dead && !p.hidden && p.x !== undefined && Math.hypot(p.x - me.x, p.z - me.z) < 2.3);
    if (hurt) return `ЛЕЧИТЬ · ${hurt.nick}`;
    if (snap.powered) {
      const gate = near(snap.gates, 3.5);
      if (gate) return gate.open ? 'БЕГИТЕ ЗА ВОРОТА' : `ОТКРЫТЬ ВОРОТА · ${(gate.pct / 20 * 100).toFixed(0)}%`;
    }
    return null;
  }
  const held = snap.people.find(p => p.carried_by_me);
  if (held) return near(snap.hooks, 3) ? 'ПОВЕСИТЬ НА ХУК' : `НЕСЁТЕ ${held.nick} — ИЩИТЕ ХУК`;
  const down = snap.people.find(p => p.team === 'survivor' && p.hp === 0 && !p.hooked && !p.carried && !p.dead && !p.hidden && p.x !== undefined && Math.hypot(p.x - me.x, p.z - me.z) < 2.6);
  if (down) return `ПОДНЯТЬ · ${down.nick}`;
  const lk = near(snap.lockers, 1.9);
  if (lk) return lk.breath ? 'ОТКРЫТЬ ШКАФ · СЛЫШНО ДЫХАНИЕ' : 'ОТКРЫТЬ ШКАФ';
  if (near(snap.traps, 1.9)) return 'ЗАБРАТЬ КАПКАН';
  if (near(snap.pallets.filter(p => p.state === 'down'), 2.2)) return 'СЛОМАТЬ ПАЛЛЕТУ';
  if (near(snap.windows, 2.2)) return 'ПЕРЕЛЕЗТЬ ОКНО';
  if (near(snap.gens.filter(g => !g.done && g.pct > 0), 2.7)) return 'ПНУТЬ ГЕНЕРАТОР';
  const pw = me.power || {};
  if (me.veiled) return 'Q — ВЫЙТИ ИЗ ПЕЛЕНЫ';
  if (pw.kind === 'traps') return `Q — КАПКАН (${3 - (pw.traps || 0)})`;
  if (pw.kind === 'rush') return pw.rush_cd > 0 ? `НАЛЁТ ЧЕРЕЗ ${pw.rush_cd.toFixed(1)}с` : 'Q — НАЛЁТ';
  return 'ЛКМ или SPACE — УДАР · Q — ПЕЛЕНА';
}

function hoverPlate(now) {
  if (!snap || snap.phase !== 'trial' || blocked()) { ui.plate(null); return; }
  if (now - rayAt < 140) return;
  rayAt = now;
  ray.setFromCamera(locked ? { x: 0, y: 0 } : ndc, world.camera);
  const targets = [];
  for (const k in world.rigs) { const r = world.rigs[k]; if (r.visible && r !== myRig) targets.push(r); }
  if (!targets.length) { ui.plate(null); return; }
  const hits = ray.intersectObjects(targets, true);
  let found = null;
  for (const h of hits) {
    let o = h.object;
    while (o && !o.userData.nick) o = o.parent;
    if (o && o.userData.nick) { found = o; break; }
  }
  if (!found) { ui.plate(null); return; }
  const u = found.userData;
  const sub = u.role === 'killer' ? 'МОНСТР' : u.hooked ? 'НА ХУКЕ' : u.caught ? 'В КАПКАНЕ'
    : u.hp === 0 ? 'ЛЕЖИТ' : u.hp === 1 ? 'РАНЕН' : 'ЦЕЛ';
  const sx = locked ? innerWidth / 2 : (ndc.x + 1) / 2 * innerWidth;
  const sy = locked ? innerHeight / 2 : (1 - ndc.y) / 2 * innerHeight;
  ui.plate(u.nick, sub, u.role === 'killer', sx, sy);
}

function animStateFor(p) {
  if (p.dead) return 'death';
  if (p.hooked) return 'hooked';
  if (p.carried) return 'carried';
  if (p.emote) return p.emote;
  if (p.stunned) return 'stun';
  if (p.caught) return 'struggle';
  if (p.vaulting) return 'vault';
  if (p.crawling) return 'crawl';
  if (p.fixing) return 'repair';
  if (p.mending || p.using) return 'heal';
  if (p.crouching) return 'crouch';
  if (p.running) return 'run';
  return p.moving ? 'walk' : 'idle';
}

function step(dt) {
  if (!snap) return;
  const cam = world.camera;
  const paused = blocked();
  let lx = 0, ly = 0;
  if (!paused && (locked || dragging)) { lx = mdx * .002 * sens; ly = mdy * .002 * sens; }
  mdx = 0; mdy = 0;
  if (!paused && inMatch()) {
    yaw -= lx;
    pitch = Math.max(-.35, Math.min(.85, pitch + ly));
  }
  const killer = me && me.team === 'killer';
  const inLocker = me && me.locker >= 0;
  const noclip = !!(me && me.noclip);
  let torch = 0, torchColor = 0xffd7a0, torchAngle = .62, lamp = .4, lampColor = 0xc3d2e6;

  if (snap.phase === 'trial' && myRig && me && !me.dead && !me.escaped && !paused) {
    const fwd = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0);
    const side = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
    let dx = Math.sin(yaw) * fwd - Math.cos(yaw) * side;
    let dz = Math.cos(yaw) * fwd + Math.sin(yaw) * side;
    const mag = Math.hypot(dx, dz);
    if (mag > 0) { dx /= mag; dz /= mag; }
    lastDX = dx; lastDZ = dz;
    const devSpeed = (snap.dev && snap.dev.speed) || 1;
    let v;
    if (noclip) v = S_RUN * 1.6 * devSpeed;
    else if (inLocker || me.caught || me.stunned || me.vaulting || me.rushing) v = 0;
    else if (killer) v = me.veiled ? VEIL : me.unveiling ? K_BASE * .55
      : snap.people.some(p => p.carried_by_me) ? K_CARRY : K_BASE + (me.bloodlust || 0);
    else if (me.hp === 0) v = S_CRAWL;
    else if (keys.ControlLeft || keys.ControlRight) v = S_CROUCH;
    else if (keys.ShiftLeft || keys.ShiftRight) v = S_RUN;
    else v = S_WALK;
    if (!noclip) v *= devSpeed;
    let nx = myRig.position.x + dx * v * dt, nz = myRig.position.z + dz * v * dt;
    [nx, nz] = slide(nx, nz);
    const lo = noclip ? .6 : (snap.edge || 1.6);
    myRig.position.x = Math.max(lo, Math.min(snap.size - lo, nx));
    myRig.position.z = Math.max(lo, Math.min(snap.size - lo, nz));
    myRig.position.y = 0;
    myRig.rotation.y = yaw + Math.PI;
    me.moving = mag > 0 && v > 0;
    if (me.moving && me.running && !inLocker) {
      stepAt -= dt;
      if (stepAt <= 0) { stepAt = .32; world.puff(myRig.position.x, myRig.position.z); }
    }
    if (me.x !== undefined) {
      const err = Math.hypot(me.x - myRig.position.x, me.z - myRig.position.z);
      if (err > 1.6 || me.vaulting || me.rushing || inLocker || noclip) { myRig.position.x = me.x; myRig.position.z = me.z; }
      else if (err > .6) {
        myRig.position.x += (me.x - myRig.position.x) * .1;
        myRig.position.z += (me.z - myRig.position.z) * .1;
      }
    }
    const t = myRig.position;
    if (inLocker) {
      cam.rotation.order = 'YXZ'; cam.rotation.y = yaw + Math.PI; cam.rotation.x = -pitch * .5;
      cam.position.set(t.x, 1.55, t.z);
      world.claws.visible = false;
      torch = .25; lamp = .1;
    } else if (killer) {
      const bob = me.moving ? Math.sin(performance.now() / 140) * .035 : 0;
      cam.rotation.order = 'YXZ'; cam.rotation.y = yaw + Math.PI; cam.rotation.x = -pitch;
      cam.position.set(t.x + Math.sin(yaw) * .2, t.y + 2.3 + bob, t.z + Math.cos(yaw) * .2);
      world.claws.visible = !me.veiled && !myRig.userData.custom;
      if (me.swinging && !wasSwinging) swingAnim = 1;
      wasSwinging = !!me.swinging;
      swingAnim = Math.max(0, swingAnim - dt * 3.4);
      const sw = Math.sin(swingAnim * Math.PI);
      world.clawArms.forEach((a, i) => {
        a.rotation.x = -sw * 1.3; a.position.z = -.9 - sw * .5;
        a.position.y = -.55 + sw * .25; a.rotation.z = (i ? 1 : -1) * (.15 + sw * .3);
      });
      torch = me.veiled ? .5 : 1.6; torchColor = 0xb9c6dc; torchAngle = .74;
      lamp = .34; lampColor = 0xa8b8d0;
    } else {
      world.claws.visible = false;
      const dist = 4.2 * Math.cos(pitch);
      tmp.set(t.x - Math.sin(yaw) * dist - Math.cos(yaw) * .55,
        Math.max(.8, t.y + 2 + Math.sin(pitch) * 3),
        t.z - Math.cos(yaw) * dist + Math.sin(yaw) * .55);
      cam.position.lerp(tmp, .2);
      cam.lookAt(t.x + Math.sin(yaw) * 2, t.y + 1.5 - Math.sin(pitch) * 1.2, t.z + Math.cos(yaw) * 2);
      torch = lantern ? 2.9 : .35; torchColor = 0xffd0a0; torchAngle = lantern ? .6 : .34;
      lamp = lantern ? .72 : .24; lampColor = 0xd8c090;
    }
    const now = performance.now();
    if (now - sendAt > 80) {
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
    ui.el.hint.hidden = locked;
    ui.el.hint.textContent = 'ЛКМ — захват мыши · перетаскивание — осмотр · ESC — меню';
  } else if (snap.phase === 'prep' && !paused) {
    world.claws.visible = false;
    const fwd = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0);
    const side = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
    const sp = 14 * dt;
    cam.position.x += (Math.sin(yaw) * fwd - Math.cos(yaw) * side) * sp;
    cam.position.z += (Math.cos(yaw) * fwd + Math.sin(yaw) * side) * sp;
    cam.position.y = Math.max(1.2, Math.min(26, cam.position.y + ((keys.Space ? 1 : 0) - (keys.KeyC ? 1 : 0)) * sp));
    cam.rotation.order = 'YXZ'; cam.rotation.y = yaw; cam.rotation.x = -pitch;
    torch = 1.4; lamp = .5;
    ui.prep(snap, i => net.send({ type: 'pick_item', item: i }), m => net.send({ type: 'pick_monster', monster: m }));
    ui.el.hint.hidden = locked;
  } else {
    world.claws.visible = false;
    torch = .9; lamp = .4;
    if (snap.phase === 'lobby' && !paused) ui.lobby(snap);
    if (studioOpen) {
      const t = performance.now() / 6000;
      cam.position.set(50 + Math.cos(t) * 22, 9, 50 + Math.sin(t) * 22);
      cam.lookAt(50, 1.5, 50);
      torch = 2.2; lamp = .6;
    }
    if (inMatch()) { ui.prompt(null); ui.el.hint.hidden = true; }
  }

  for (const p of snap.people) {
    const rig = world.rigs[p.slot];
    if (!rig) continue;
    if (!p.me && p.x !== undefined && rig.visible) {
      rig.position.x += (p.x - rig.position.x) * .22;
      rig.position.z += (p.z - rig.position.z) * .22;
      const target = p.yaw + Math.PI;
      let d = target - rig.rotation.y;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      rig.rotation.y += d * .22;
    }
    const moving = p.running || (p.x !== undefined &&
      (Math.abs((rig.userData.tx || 0) - rig.position.x) > .02 || Math.abs((rig.userData.tz || 0) - rig.position.z) > .02));
    p.moving = moving;
    const anim = rig.userData.anim;
    if (anim && anim.custom) { anim.play(animStateFor(p)); anim.update(dt); }
    else {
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
  }

  world.step(dt, myRig ? myRig.position : null, { torch, torchColor, torchAngle, lamp, lampColor });
  const expired = ui.skillTick(dt);
  if (expired) {
    ui.skillVerdict('fail');
    audio.play('skill_fail');
    net.send({ type: 'skill', result: 'fail' });
  }
  ui.skillDraw();
  if (snap.phase === 'trial') ui.trial(snap, fps, { ping: pingMs, perf: world.status() });
  if (shake > 0) {
    cam.position.x += (Math.random() - .5) * shake * .05;
    cam.position.y += (Math.random() - .5) * shake * .05;
    shake *= .85;
  }
}

function frame() {
  requestAnimationFrame(frame);
  const raw = Math.min(.1, world.clock ? world.clock.getDelta() : .016);
  if (document.hidden) return;
  frameAcc += raw;
  const budget = 1 / world.targetFps();
  if (frameAcc < budget * .92) return;
  const dt = frameAcc;
  frameAcc = 0;
  fpsAcc += dt; fpsN++;
  if (fpsAcc >= .5) { fps = Math.round(fpsN / fpsAcc); fpsAcc = 0; fpsN = 0; }
  try { step(dt); } catch (err) { if (!errOnce) { console.error(err); errOnce = true; } }
  world.render();
  world.perf(dt);
  const now = performance.now();
  if (now - meterAt > 400) {
    meterAt = now;
    const s = world.status();
    ui.meterText(`${fps} FPS · ${s.mode}:${s.tier} ×${s.scale.toFixed(2)} · ${s.calls} вызовов`);
  }
}