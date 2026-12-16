// game/static/game/js/main.js
import { net } from './net.js';
import { audio } from './audio.js';
import { assets, anchorPlacement } from './assets.js';
import { world } from './world.js';
import { ui } from './ui.js';
import { editor } from './editor.js';
import { studio } from './studio.js';
import { admin } from './admin.js';
import { preview } from './preview.js';
import { portraits } from './portraits.js';

const THREE = window.THREE;
const S_RUN = 4.2, S_WALK = 2.4, S_CROUCH = 1.2, S_CRAWL = .9;
const K_BASE = 4.35, K_CARRY = 3.9, VEIL_V = 6.1;
const BODY_R = .5;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

let snap = null, me = null, myRig = null, lastVersion = -1, phase = '';
let yaw = 0, pitch = .16, vaultSeen = -1;
let sens = 1, lantern = true, devOpen = false;
let studioOpen = false, settingsOpen = false, editorOpen = false;
let mdx = 0, mdy = 0, ndc = { x: 0, y: 0 };
const keys = Object.create(null);
let holdPrev = false, powerPrev = false, swingAt = 0, stepAt = 0;
let sendAt = 0, shake = 0, beatAt = 0, swingAnim = 0, wasSwinging = false;
let rayAt = 0, fpsAcc = 0, fpsN = 0, fps = 0, started = false, loopRunning = false;
let lastDX = 0, lastDZ = 0, localSpeed = 0, localMoving = false;
let autoLockAt = 0, mapKey = '', viewMode = 'auto', sceneDirtyAt = 0;
let vmSwayX = 0, vmSwayY = 0, animTagAt = 0, walkPhase = 0, altHeld = false;
let prepEntity = '', prepTint = '';

const local = {
  animtag: localStorage.getItem('morok.animtag') === '1',
  wire: false, hitbox: false, fog: .05, moon: 2.2, spectate: null,
};
const freeCam = { pos: new THREE.Vector3(), yaw: 0, pitch: .12, on: false };
const tmp = new THREE.Vector3(), ray = new THREE.Raycaster();
const beamOrigin = new THREE.Vector3(), beamDir = new THREE.Vector3();
const canvas = document.getElementById('stage');

const look = { locked: false, want: false, dragging: false, fallback: false, fails: 0, retryAt: 0, releaseByUs: false };

ui.init();
world.init(canvas);
world.setQuality('high');
world.setFog(local.fog);
world.setMoon(local.moon);
editor.init();
studio.init();
admin.init();
ui.soundState(true); ui.lanternState(true); ui.lockState(false);
ui.sensState(1); ui.beamState(1); ui.exposureState(1.05); ui.veilState(1);
if (localStorage.getItem('morok.room')) ui.el.inRoom.value = localStorage.getItem('morok.room');

const PRELOAD = ['survivor', 'monster_morok', 'monster_kapkan', 'monster_kolotun',
  'generator', 'pallet', 'locker', 'chest', 'totem', 'totem_hex', 'hook', 'hatch',
  'gate', 'trap', 'tree', 'rock', 'grave', 'fence', 'window',
  'lantern_post', 'shrine', 'cart', 'stump', 'reed_clump', 'barrel', 'crate', 'bones'];
assets.onProgress = (label, k) => ui.loading('Модели: ' + String(label).split('/').pop(), k);
function rosterModels() {
  const out = [];
  for (const c of assets.roster().survivors) if (c.model) out.push(c.model);
  for (const c of assets.roster().killers) if (c.model) out.push(c.model);
  return [...new Set([...PRELOAD, ...out])];
}
(async () => {
  try {
    await assets.fetchManifest();
    const n = await assets.preload(rosterModels());
    ui.loading('Готово', 1);
    setTimeout(() => ui.loading('', null), 700);
    if (n) ui.note(`Своих моделей загружено: ${n}`, 'good');
  } catch (e) {
    ui.loading('', null);
    ui.note('Ателье: манифест недоступен, работаем на заглушках', 'bad');
  }
})();

const isHost = () => !!snap && snap.host_slot === snap.my_slot;
const killerMe = () => !!me && me.team === 'killer';
const isSpec = () => !!snap && snap.my_team === 'spectator';
const canDev = () => admin.can('dev');
const firstPerson = () => killerMe() && viewMode === 'auto' && !freeCam.on && local.spectate == null;
const showSelf = () => !killerMe() || viewMode !== 'auto' || freeCam.on || local.spectate != null;
const overlayOpen = () => settingsOpen || studioOpen || editorOpen || admin.open;
const opaqueOpen = () => studioOpen || editorOpen || admin.open;
const frozenInput = () => !isSpec() && (freeCam.on || local.spectate != null);
const monsterEntity = () => assets.entityForKiller(me && me.monster);

function syncJoinBox() {
  const joined = !!(snap && (me || isSpec()));
  ui.el.joinBox.hidden = joined;
  const btn = document.getElementById('btnJoin');
  if (btn) btn.disabled = joined || started;
}
function restoreScreen() {
  if (overlayOpen()) return;
  if (!snap || !phase) { ui.show('scLobby'); syncJoinBox(); return; }
  route(phase, true);
}
function syncStudioLock() {
  assets.setAdminToken(admin.token);
  studio.setLocked(!admin.can('models'));
}
function syncDevAccess() {
  const ok = canDev();
  ui.el.devTab.hidden = !ok || !snap || snap.phase !== 'trial';
  if (!ok) {
    devOpen = false;
    ui.el.devBox.hidden = true;
    local.animtag = false;
    local.spectate = null;
    if (local.wire) { local.wire = false; world.setWire(false); }
    if (local.hitbox) { local.hitbox = false; world.setHitboxes(false); }
    ui.animTag([], false);
  }
}
admin.onToast = (t, k) => ui.toast(t, k);
admin.onAuth = () => { syncStudioLock(); syncDevAccess(); };
admin.onClose = () => restoreScreen();
admin.onOpenStudio = () => { admin.hide(); openStudio(); };
admin.onObserve = roomId => {
  if (!admin.can('dev')) { ui.toast('Нужно право «Песочница»'); return; }
  admin.hide();
  started = true;
  audio.boot();
  document.getElementById('btnJoin').disabled = true;
  ui.notice('');
  net.observe(roomId, admin.token, admin.me ? admin.me.login : 'оператор');
  if (!loopRunning) { loopRunning = true; requestAnimationFrame(frame); }
  ui.toast('Вход наблюдателем в «' + roomId + '»', 'info');
};
syncStudioLock();

function sendDev(action, value) {
  if (!canDev()) { ui.toast('Песочница доступна операторам с правом «Песочница»'); return; }
  net.send({ type: 'dev', action, value, token: admin.token });
}
function sendPossess(slot) {
  if (!canDev()) return;
  net.send({ type: 'possess', slot, token: admin.token });
}
function setLocal(key, v) {
  local[key] = v;
  if (key === 'animtag') {
    localStorage.setItem('morok.animtag', v ? '1' : '0');
    if (!v) ui.animTag([], false);
  }
  if (key === 'wire') world.setWire(v);
  if (key === 'hitbox') world.setHitboxes(v, snap);
  if (key === 'fog') world.setFog(v);
  if (key === 'moon') world.setMoon(v);
  if (key === 'spectate') {
    local.spectate = v === '' || v == null ? null : +v;
    if (local.spectate != null) {
      freeCam.on = false;
      const t = snap && snap.people.find(p => p.slot === local.spectate);
      ui.toast('Наблюдение: ' + (t ? t.nick : '—'), 'info');
    }
  }
}
ui.el.devBody.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const act = b.dataset.act;
  if (act === 'possess') { sendPossess(ui.sandboxValue('target')); return; }
  if (act === 'unpossess') { sendPossess(null); return; }
  if (b.dataset.local) { setLocal(act, !local[act]); return; }
  sendDev(act, b.dataset.val ? ui.sandboxValue(b.dataset.val) : undefined);
});
ui.el.devBody.addEventListener('input', e => {
  const inp = e.target.closest('[data-set]');
  if (!inp) return;
  const v = parseFloat(inp.value);
  if (inp.dataset.local) setLocal(inp.dataset.set, v);
  else sendDev(inp.dataset.set, v);
});
ui.el.devBody.addEventListener('change', e => {
  const sel = e.target.closest('[data-sel]');
  if (sel && sel.dataset.local) setLocal(sel.dataset.sel, sel.value);
});

function setView(mode) {
  if (!canDev()) { ui.toast('Вид меняет оператор с правом «Песочница»'); return; }
  if (isSpec()) {
    if (mode === 'free') {
      local.spectate = null;
      if (!freeCam.on) { freeCam.pos.copy(world.camera.position); freeCam.yaw = yaw; freeCam.pitch = pitch; freeCam.on = true; }
      viewMode = 'free';
    }
    return;
  }
  local.spectate = null;
  if (mode === 'free') {
    if (!freeCam.on) {
      freeCam.pos.copy(world.camera.position);
      freeCam.yaw = yaw; freeCam.pitch = pitch;
      freeCam.on = true;
    }
    viewMode = 'free';
    ui.toast('Свободная камера: WASD, SPACE вверх, CTRL вниз. Тело стоит на месте.', 'info');
  } else {
    freeCam.on = false;
    viewMode = mode === 'third' ? 'third' : 'auto';
    ui.toast(viewMode === 'third' ? 'Вид от третьего лица' : 'Вид от первого лица', 'info');
  }
  ui.viewState(viewMode, canDev(), killerMe(), isSpec());
  if (snap) { lastVersion = -1; absorb(snap); }
}
function cycleView() {
  if (!canDev()) { ui.toast('Вид меняет оператор с правом «Песочница»'); return; }
  if (isSpec()) {
    const list = snap.people.filter(p => !p.me);
    if (!list.length) { setLocal('spectate', ''); return; }
    const i = list.findIndex(p => p.slot === local.spectate);
    const next = i + 1 >= list.length ? null : list[i + 1].slot;
    setLocal('spectate', next == null ? '' : String(next));
    if (next == null) setView('free');
    return;
  }
  if (local.spectate != null) { setLocal('spectate', ''); setView(killerMe() ? 'auto' : 'third'); return; }
  if (freeCam.on) { setView(killerMe() ? 'auto' : 'third'); return; }
  if (!killerMe()) { setView('free'); return; }
  setView(viewMode === 'auto' ? 'third' : viewMode === 'third' ? 'free' : 'auto');
}

function toggleSound() { audio.boot(); audio.setMuted(!audio.muted); ui.soundState(!audio.muted); }
ui.el.btnSound.onclick = toggleSound;
ui.el.setSound.onclick = toggleSound;
ui.el.setSens.oninput = e => { sens = parseFloat(e.target.value); ui.sensState(sens); };
ui.el.setQuality.onchange = e => world.setQuality(e.target.value);
ui.el.setLantern.onclick = () => { lantern = !lantern; ui.lanternState(lantern); };
ui.el.setBeam.oninput = e => { const v = parseFloat(e.target.value); world.setBeamGain(v); ui.beamState(v); };
ui.el.setExposure.oninput = e => { const v = parseFloat(e.target.value); world.setExposure(v); ui.exposureState(v); };
ui.el.setVeil.oninput = e => { const v = parseFloat(e.target.value); world.setVeilGain(v); ui.veilState(v); };
ui.el.setFull.onclick = () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen().catch(() => {});
};
ui.el.setResume.onclick = () => { closeSettings(); requestLock(true); };
ui.el.setLeave.onclick = () => { localStorage.removeItem('morok.pid'); location.reload(); };
ui.el.setEditor.onclick = openEditor;
document.getElementById('btnSettings').onclick = openSettings;
document.getElementById('btnEditor').onclick = openEditor;

document.getElementById('btnJoin').onclick = enter;
ui.el.inNick.addEventListener('keydown', e => { if (e.key === 'Enter') enter(); });
ui.el.inRoom.addEventListener('keydown', e => { if (e.key === 'Enter') enter(); });
ui.el.btnStart.onclick = () => net.send({ type: 'start' });
ui.el.btnPick.onclick = () => {
  ui.el.pickWho.innerHTML = snap.people.map(p => `<option value="${p.slot}">${ui.esc(p.nick)}</option>`).join('');
  if (snap.killer_pick != null) ui.el.pickWho.value = snap.killer_pick;
  ui.show('scPick');
};
document.getElementById('pickOk').onclick = () => { net.send({ type: 'pick_killer', slot: parseInt(ui.el.pickWho.value, 10) }); restoreScreen(); };
document.getElementById('pickRand').onclick = () => { net.send({ type: 'pick_killer', slot: null }); restoreScreen(); };
document.getElementById('pickClose').onclick = restoreScreen;
ui.el.btnRematch.onclick = () => net.send({ type: 'rematch' });
document.getElementById('btnReload').onclick = () => location.reload();
ui.el.diffRow.onclick = e => { const d = e.target.closest('[data-diff]'); if (d) net.send({ type: 'difficulty', value: d.dataset.diff }); };
ui.el.devTab.onclick = () => {
  devOpen = !devOpen;
  ui.el.devBox.hidden = !devOpen;
  if (devOpen && snap) {
    ui.devRead(snap, me, fps, local);
    ui.syncSandbox(snap, me, local, assets.list());
    ui.viewState(viewMode, canDev(), killerMe(), isSpec());
  }
};
ui.el.devClose.onclick = () => { devOpen = false; ui.el.devBox.hidden = true; };
ui.el.devView.onclick = e => { const b = e.target.closest('[data-view]'); if (b) setView(b.dataset.view); };

function openSettings() {
  if (studioOpen || editorOpen || admin.open) return;
  settingsOpen = true;
  ui.show('scSettings');
  ui.cue(false);
  releaseLock();
}
function closeSettings() {
  if (!settingsOpen) return;
  settingsOpen = false;
  restoreScreen();
}
function openStudio() {
  if (!admin.can('models')) { ui.toast('Нужен вход в панель с правом «Модели» (Ctrl+Alt+M)'); return; }
  settingsOpen = false; studioOpen = true;
  ui.show('scStudio'); releaseLock();
  studio.onToast = (t, k) => ui.toast(t, k);
  studio.onChange = () => { sceneDirtyAt = performance.now(); portraits.invalidate(studio.entity); };
  syncStudioLock();
  refreshStudio();
  showStudioTab('transform');
}
function closeStudio() {
  studioOpen = false;
  studio.close();
  restoreScreen();
}
async function refreshStudio() {
  ui.el.paneStatus.innerHTML = '<p>Читаю папки…</p>';
  try {
    await assets.fetchManifest();
    ui.studio(assets.report(), assets.manifest.folders, assets.manifest.aliases);
    ui.el.paneStatus.querySelectorAll('[data-edit]').forEach(b => b.onclick = async () => {
      const entity = b.dataset.edit;
      showStudioTab('transform');
      await studio.open();
      studio.select(entity);
    });
  } catch (e) {
    ui.el.paneStatus.innerHTML = '<p class="warn">Манифест недоступен. Проверьте, что сервер запущен.</p>';
  }
}
function showStudioTab(tab) {
  document.querySelectorAll('.studioTabs button').forEach(x => x.classList.toggle('on', x.dataset.tab === tab));
  for (const [t, pane] of [['status', 'paneStatus'], ['transform', 'paneTransform'],
    ['folders', 'paneFolders'], ['manual', 'paneManual'], ['config', 'paneConfig']]) {
    ui.el[pane].hidden = t !== tab;
  }
  if (tab === 'transform') { studio.open(); setTimeout(() => studio.resize(), 30); }
  else studio.close();
}
ui.el.studioClose.onclick = closeStudio;
ui.el.studioReload.onclick = refreshStudio;
ui.el.studioApply.onclick = async () => {
  ui.loading('Перезагрузка моделей', 0);
  assets.reset();
  try { await assets.fetchManifest(); await assets.preload(rosterModels()); } catch (e) { /* заглушки */ }
  world.vmEntity = '';
  world.setViewmodelEntity('');
  rebuildScene();
  ui.loading('', null);
  ui.toast('Модели применены к сцене', 'good');
  refreshStudio();
  if (studio.running) studio.rebuild();
  if (phase === 'prep') { prepEntity = ''; syncPrep(); }
};
document.querySelector('.studioTabs').onclick = e => {
  const b = e.target.closest('[data-tab]');
  if (b) showStudioTab(b.dataset.tab);
};

function openEditor() {
  if (admin.open) return;
  settingsOpen = false; editorOpen = true;
  ui.show('scEditor'); releaseLock();
  editor.onToast = (t, k) => ui.toast(t, k);
  editor.onClose = () => { editorOpen = false; restoreScreen(); };
  editor.onApply = (W, warns) => {
    if (!isHost()) { ui.toast('Применять карту может только хост'); return; }
    if (snap.phase !== 'lobby' && snap.phase !== 'prep') { ui.toast('Карта меняется в лобби или на отсчёте'); return; }
    net.send({ type: 'set_map', world: W });
    ui.toast(warns.length ? `Карта применена, замечаний: ${warns.length}` : 'Карта применена к болоту', warns.length ? 'info' : 'good');
    editorOpen = false;
    restoreScreen();
  };
  editor.open(snap ? snap.world : null);
}

function rebuildScene() {
  for (const k of Object.keys(world.rigs)) world.dropRig(+k);
  for (const grp of Object.values(world.props)) {
    for (const k of Object.keys(grp)) { world.scene.remove(grp[k]); delete grp[k]; }
  }
  if (world.hatch) { world.scene.remove(world.hatch); world.hatch = null; }
  if (snap) { world.rebuildMap(snap); mapKey = JSON.stringify(snap.world); absorb(snap); }
  if (local.hitbox) world.setHitboxes(true, snap);
  lastVersion = -1;
  sceneDirtyAt = 0;
}

function enter() {
  if (started) return;
  const nick = ui.el.inNick.value.trim() || 'Странник';
  const room = (ui.el.inRoom.value.trim().replace(/[^A-Za-z0-9_-]/g, '').slice(0, 24)) || 'boloto';
  started = true;
  audio.boot();
  ui.notice('');
  document.getElementById('btnJoin').disabled = true;
  net.join(nick, room);
  if (!loopRunning) { loopRunning = true; requestAnimationFrame(frame); }
}

function backToEntrance(msg) {
  started = false;
  snap = null; me = null; myRig = null; phase = ''; lastVersion = -1; mapKey = '';
  freeCam.on = false; viewMode = 'auto'; local.spectate = null;
  settingsOpen = false; studioOpen = false; editorOpen = false;
  studio.close();
  preview.unmount();
  world.setViewmodelEntity('');
  for (const k of Object.keys(world.rigs)) world.dropRig(+k);
  ui.show('scLobby');
  ui.el.roster.hidden = true;
  ui.el.mapLine.hidden = true;
  ui.el.hostTools.hidden = true;
  syncJoinBox();
  syncDevAccess();
  if (msg) { ui.notice(msg); ui.toast(msg, 'info'); }
}

net.onOpen = () => {
  const nav = navigator;
  net.send({ type: 'hello', device: {
    platform: nav.platform || '', screen: `${screen.width}×${screen.height}`,
    lang: nav.language || '', tz: (Intl.DateTimeFormat().resolvedOptions() || {}).timeZone || '',
    cores: nav.hardwareConcurrency || '', touch: ('ontouchstart' in window) ? 'да' : 'нет',
  } });
};
net.onJoined = s => { absorb(s); route(s.phase, true); syncJoinBox(); };
net.onState = s => { if (s.version === lastVersion) return; lastVersion = s.version; absorb(s); route(s.phase); };
net.onFail = msg => { started = false; syncJoinBox(); ui.show('scLobby'); ui.notice(msg); ui.toast(msg); };
net.onLost = () => { localStorage.removeItem('morok.pid'); backToEntrance('Связь потеряна. Войдите снова.'); };
net.onBlocked = msg => backToEntrance(msg);
net.onRoomClosed = reason => backToEntrance('Комната закрыта: ' + reason);
net.onDevDenied = msg => ui.toast(msg || 'Нет права на песочницу');
net.onAnnounce = (text, seconds) => ui.announce(text, seconds);
net.onPossessed = (slot, nick) => {
  if (slot == null) ui.toast('Вселение снято', 'info');
  else ui.toast('Вы управляете: ' + (nick || ('слот ' + slot)), 'good');
  if (snap) { lastVersion = -1; }
};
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
    hatch: ['Открылся люк.', 'good'], trial_begin: ['Испытание началось.', ''],
  };
  if (map[name]) { ui.note(map[name][0], map[name][1]); if (name !== 'trial_begin') ui.toast(map[name][0], map[name][1]); }
  if (name === 'noise') ui.addPing(x, z);
  if (name === 'hit' || name === 'down') {
    shake = Math.min(1, shake + .65); world.gore(x, z);
    if (me && me.x !== undefined && Math.hypot(x - me.x, z - me.z) < 3) ui.hitFlash();
  }
  if (name === 'stun' && killerMe()) shake = 1;
};

function absorb(s) {
  const prevMap = mapKey;
  snap = s;
  me = s.self || s.people.find(p => p.me) || null;
  world.build(s);
  mapKey = JSON.stringify(s.world);
  if (prevMap && prevMap !== mapKey) { rebuildScene(); return; }
  if (!canDev() && (viewMode !== 'auto' || freeCam.on || local.spectate != null)) {
    viewMode = 'auto'; freeCam.on = false; local.spectate = null;
  }
  if (isSpec() && !freeCam.on && local.spectate == null) {
    freeCam.pos.copy(world.camera.position);
    freeCam.yaw = yaw; freeCam.pitch = pitch;
    freeCam.on = true; viewMode = 'free';
  }
  if (local.spectate != null && !s.people.some(p => p.slot === local.spectate)) local.spectate = null;
  world.setViewmodelEntity(killerMe() ? monsterEntity() : '');
  const kview = s.my_team === 'killer' || isSpec() || (me && me.reveal);
  world.sync(s, kview);
  const alive = new Set(s.people.map(p => p.slot));
  for (const k of Object.keys(world.rigs)) if (!alive.has(+k)) world.dropRig(+k);
  let anyVeil = false;
  for (const p of s.people) {
    const ent = p.team === 'killer' ? assets.entityForKiller(p.monster) : assets.entityForSurvivor(p.survivor);
    const ch = p.team === 'killer' ? assets.killer(p.monster) : assets.survivor(p.survivor);
    const tint = p.team === 'killer' ? '' : (ch && ch.tint) || '';
    let rig = world.rigs[p.slot];
    const key = `${p.team}|${ent}|${tint}`;
    if (rig && rig.userData.key !== key) { world.dropRig(p.slot); rig = null; }
    if (!rig) { rig = world.rig(ent, p.team, p.slot, tint); world.rigs[p.slot] = rig; }
    Object.assign(rig.userData, { nick: p.nick, role: p.team, hp: p.hp, hooked: p.hooked, caught: p.caught });
    if (p.x !== undefined && !rig.userData.seeded) {
      rig.position.set(p.x, 0, p.z);
      rig.userData.seeded = true;
    }
    const vk = p.veil_k || 0;
    if (!p.me && p.team === 'killer' && vk > .02) { world.applyVeil(rig, vk); anyVeil = true; }
    else world.restoreRigMaterials(rig);
    if (p.scratches) world.scratch(p.slot, p.scratches); else world.clearScratch(p.slot);
    if (kview && p.team === 'survivor' && p.hp === 1 && !p.hooked && !p.carried) world.blood(p.slot, p.x, p.z);
    else world.clearBlood(p.slot);
    if (p.me) {
      myRig = rig;
      if (p.skill && p.skill.on && p.skill.seq !== ui.skillSeq) { ui.skillStart(p.skill); audio.play('skill_warn'); }
      if (p.vault_seq !== vaultSeen) { vaultSeen = p.vault_seq; if (p.x !== undefined) rig.position.set(p.x, 0, p.z); }
    }
  }
  if (isSpec()) myRig = null;
  world.markVeil(anyVeil);
  if (local.hitbox) world.setHitboxes(true, s);
  ui.viewState(viewMode, canDev(), killerMe(), isSpec());
  syncDevAccess();
  syncJoinBox();
}

function syncPrep() {
  if (!snap || phase !== 'prep') return;
  const info = ui.prepSelect(snap, {
    onSurvivor: id => net.send({ type: 'pick_survivor', id }),
    onKiller: id => net.send({ type: 'pick_monster', monster: id }),
    onItem: item => net.send({ type: 'pick_item', item }),
    onSkip: () => sendDev('prep_skip'),
  });
  if (!preview.running) preview.mount(ui.el.prepCanvas);
  if (info.entity !== prepEntity || info.tint !== prepTint) {
    prepEntity = info.entity; prepTint = info.tint || '';
    preview.show(info.entity, 'idle', info.tint);
  }
}

function route(next, force) {
  if (overlayOpen()) return;
  if (!next) { ui.show('scLobby'); syncJoinBox(); return; }
  if (next === phase && !force) {
    if (next === 'lobby') { ui.lobby(snap); syncJoinBox(); }
    if (next === 'prep') syncPrep();
    return;
  }
  const changed = next !== phase;
  const wasPrep = phase === 'prep';
  if (wasPrep && next !== 'prep') { preview.unmount(); prepEntity = ''; prepTint = ''; }
  phase = next;
  ui.sig = '';
  if (changed) { ui.prepSig = ''; ui._gridSig = ''; }
  if (next === 'lobby') {
    ui.show('scLobby'); ui.lobby(snap); releaseLock();
    freeCam.on = false; viewMode = 'auto'; local.spectate = null;
  } else if (next === 'prep') {
    ui.show('scPrep');
    syncPrep();
    if (changed) seedCamera();
    releaseLock();
    ui.cue(false);
  } else if (next === 'trial') {
    ui.show(null);
    if (changed) seedCamera();
    audio.tension(0);
    if (snap) { ui.trial(snap, fps); ui.viewState(viewMode, canDev(), killerMe(), isSpec()); }
    if (changed && wasPrep) autoLockAt = performance.now();
    requestLock(false);
  } else if (next === 'over') {
    ui.show('scOver'); ui.over(snap); audio.tension(0); releaseLock();
    freeCam.on = false; viewMode = 'auto'; local.spectate = null;
  }
  syncDevAccess();
  syncJoinBox();
}

function aimCamera(pitchRad, yawRad) {
  const cam = world.camera;
  cam.up.set(0, 1, 0);
  cam.rotation.order = 'YXZ';
  cam.rotation.set(pitchRad, yawRad, 0, 'YXZ');
  cam.quaternion.setFromEuler(cam.rotation);
}
function seedCamera() {
  if (!myRig || !me) return;
  yaw = killerMe() ? Math.PI : 0;
  pitch = .16;
  vaultSeen = me.vault_seq;
  const t = myRig.position;
  if (firstPerson()) {
    world.camera.position.set(t.x, t.y + 2.3, t.z);
    aimCamera(-pitch, yaw + Math.PI);
  } else {
    world.camera.position.set(t.x - Math.sin(yaw) * 4.2, t.y + 2.1, t.z - Math.cos(yaw) * 4.2);
    world.camera.lookAt(t.x, t.y + 1.5, t.z);
  }
}

function releaseLock() {
  if (!document.pointerLockElement) return;
  look.releaseByUs = true;
  document.exitPointerLock();
}
function requestLock(fromButton) {
  if (look.locked || phase !== 'trial' || overlayOpen() || altHeld) return;
  look.want = true;
  let p = null;
  try { p = canvas.requestPointerLock({ unadjustedMovement: true }); }
  catch (e) { try { p = canvas.requestPointerLock(); } catch (e2) { p = null; } }
  if (p && typeof p.catch === 'function') {
    p.catch(() => {
      try { const q = canvas.requestPointerLock(); if (q && q.catch) q.catch(() => lockFailed(fromButton)); }
      catch (e) { lockFailed(fromButton); }
    });
  }
  setTimeout(() => { if (look.want && !look.locked && phase === 'trial') lockFailed(fromButton); }, 450);
}
function lockFailed(fromButton) {
  if (look.locked || phase !== 'trial') return;
  look.fails++;
  look.retryAt = performance.now() + 900;
  if (look.fails >= 3 && !look.fallback) {
    look.fallback = true;
    ui.toast('Захват мыши недоступен. Осмотр — зажатой ЛКМ, управление работает всегда.', 'info');
    if (fromButton) { settingsOpen = false; restoreScreen(); }
  }
}
document.addEventListener('pointerlockerror', () => lockFailed(false));
document.addEventListener('pointerlockchange', () => {
  look.locked = document.pointerLockElement === canvas;
  ui.lockState(look.locked);
  if (look.locked) {
    look.fails = 0; look.want = false; autoLockAt = 0;
    if (settingsOpen) { settingsOpen = false; restoreScreen(); }
    ui.cue(false);
  } else {
    mdx = 0; mdy = 0;
    const ours = look.releaseByUs;
    look.releaseByUs = false;
    if (!ours && !altHeld && phase === 'trial' && !overlayOpen()) openSettings();
  }
  ui.el.hint.hidden = look.locked || !snap || snap.phase !== 'trial' || overlayOpen();
});

function sendSkill() {
  if (!ui.skillOn || ui.skillPressed) return;
  const res = ui.skillJudge();
  ui.skillVerdict(res);
  audio.play(res === 'fail' ? 'skill_fail' : res === 'great' ? 'skill_great' : 'skill_ok');
  if (res !== 'fail') ui.goodFlash();
  net.send({ type: 'skill', result: res });
}
function killerSwing(held) {
  if (!killerMe() || frozenInput()) return;
  if (me.veil !== 'off') {
    ui.toast(me.veil === 'exiting' ? 'Выход из пелены — бить нельзя' : 'В пелене бить нельзя. Q — выйти.');
    return;
  }
  if (me.power && me.power.swing_cd > .05 && !me.carrying) {
    ui.toast(`Удар не готов: ${me.power.swing_cd.toFixed(1)}с`); return;
  }
  swingAnim = 1;
  net.send({ type: 'input', input: withAim({ action: held > .25 ? 'lunge' : 'swing' }) });
}
const canLook = () => look.locked || look.fallback;
const canTurn = () => look.locked || (look.fallback && look.dragging);

function adminCombo(e) {
  if (e.code === 'F9') return true;
  return e.ctrlKey && e.altKey && !e.shiftKey && (e.code === 'KeyM' || e.key === 'm' || e.key === 'M');
}
addEventListener('keydown', e => {
  if (adminCombo(e)) {
    e.preventDefault();
    if (studioOpen) closeStudio();
    if (editorOpen) { editor.close(); editorOpen = false; }
    settingsOpen = false;
    releaseLock();
    admin.toggle();
    if (!admin.open) restoreScreen();
    return;
  }
  if (e.code === 'Escape') {
    e.preventDefault();
    if (admin.open) { admin.hide(); restoreScreen(); return; }
    if (studioOpen) { closeStudio(); return; }
    if (editorOpen) { editor.close(); editorOpen = false; restoreScreen(); return; }
    if (settingsOpen) { closeSettings(); requestLock(true); return; }
    if (phase === 'trial' || phase === 'lobby' || phase === 'over' || !phase) openSettings();
    return;
  }
  if (e.code === 'AltLeft' && !altHeld) {
    altHeld = true;
    if (phase === 'trial' && !overlayOpen()) { releaseLock(); ui.cue(false); }
    e.preventDefault();
    return;
  }
  if (overlayOpen()) return;
  keys[e.code] = true;
  if (phase === 'trial' && !look.locked && !look.fallback && !altHeld && e.code !== 'Tab') requestLock(false);
  if (e.code === 'Space') {
    e.preventDefault();
    if (frozenInput()) return;
    if (ui.skillOn) sendSkill();
    else if (snap && snap.phase === 'trial' && killerMe() && canLook()) killerSwing(0);
  }
  if (e.code === 'KeyF' && me && me.team === 'survivor' && !frozenInput()) { lantern = !lantern; ui.lanternState(lantern); }
  if (e.code === 'KeyV' && phase === 'trial') cycleView();
  if (e.code === 'KeyN' && phase === 'trial' && canDev()) setLocal('animtag', !local.animtag);
  if (e.code === 'KeyC' && phase === 'trial' && canDev() && !isSpec()) {
    if (freeCam.on) setView(killerMe() ? 'auto' : 'third'); else setView('free');
  }
  if (e.code.startsWith('Arrow')) e.preventDefault();
});
addEventListener('keyup', e => {
  keys[e.code] = false;
  if (e.code === 'AltLeft' && altHeld) {
    altHeld = false;
    if (phase === 'trial' && !overlayOpen()) requestLock(false);
  }
});
addEventListener('blur', () => { for (const k in keys) keys[k] = false; look.dragging = false; altHeld = false; });
addEventListener('mousemove', e => {
  ndc.x = (e.clientX / innerWidth) * 2 - 1;
  ndc.y = -(e.clientY / innerHeight) * 2 + 1;
  if (overlayOpen() || altHeld) return;
  if (!canTurn()) return;
  if (snap && (snap.phase === 'trial' || snap.phase === 'prep')) { mdx += e.movementX || 0; mdy += e.movementY || 0; }
});
canvas.addEventListener('contextmenu', e => e.preventDefault());
canvas.addEventListener('mousedown', e => {
  if (!snap || overlayOpen()) return;
  if (snap.phase !== 'trial' && snap.phase !== 'prep') return;
  if (e.button === 0) look.dragging = true;
  if (snap.phase === 'prep') return;
  if (!look.locked && !look.fallback) { requestLock(false); return; }
  if (e.button !== 0 || altHeld) return;
  if (ui.skillOn && !frozenInput()) { sendSkill(); return; }
  if (killerMe() && !frozenInput()) swingAt = performance.now();
});
addEventListener('mouseup', e => {
  if (e.button === 0) look.dragging = false;
  if (e.button !== 0 || !swingAt) return;
  const held = (performance.now() - swingAt) / 1000;
  swingAt = 0;
  if (!snap || snap.phase !== 'trial' || !canLook() || altHeld) return;
  killerSwing(held);
});
ui.el.scSettings.addEventListener('mousedown', e => {
  if (e.target === ui.el.scSettings) { closeSettings(); requestLock(true); }
});
addEventListener('resize', () => {
  if (phase === 'prep' && preview.running) preview.resize();
  if (studioOpen && studio.running) studio.resize();
});

function withAim(extra) {
  const f = frozenInput();
  return Object.assign({
    dx: f ? 0 : lastDX, dz: f ? 0 : lastDZ, yaw,
    running: !f && !!(keys.ShiftLeft || keys.ShiftRight),
    crouching: !f && !!(keys.ControlLeft || keys.ControlRight),
    hold: !f && !!keys.KeyE, item: !f && !!keys.KeyQ,
  }, extra);
}

let cachedRects = null, cachedVer = -1;
function slide(nx, nz) {
  if (!snap) return [nx, nz];
  if (me && me.noclip) return [nx, nz];
  if (cachedVer !== snap.version || !cachedRects) {
    cachedRects = snap.walls.slice();
    for (const r of (snap.solids || [])) cachedRects.push(r);
    if (snap.my_team === 'killer') {
      for (const p of snap.pallets) {
        if (p.state !== 'down') continue;
        if (p.yaw % 180 === 0) cachedRects.push({ x: p.x - 1.3, z: p.z - .3, w: 2.6, h: .6 });
        else cachedRects.push({ x: p.x - .3, z: p.z - 1.3, w: .6, h: 2.6 });
      }
    }
    cachedVer = snap.version;
  }
  const r = BODY_R;
  let x = nx, z = nz;
  for (let pass = 0; pass < 4; pass++) {
    let hit = false;
    for (const w of cachedRects) {
      const x0 = w.x, z0 = w.z, x1 = w.x + w.w, z1 = w.z + w.h;
      const cx = Math.max(x0, Math.min(x, x1)), cz = Math.max(z0, Math.min(z, z1));
      const dx = x - cx, dz = z - cz, d2 = dx * dx + dz * dz;
      if (d2 >= r * r) continue;
      hit = true;
      if (d2 > 1e-8) { const d = Math.sqrt(d2), push = r - d + 1e-4; x += dx / d * push; z += dz / d * push; }
      else {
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
  if (!snap || snap.phase !== 'trial') return null;
  const K = (text, key) => ({ text, key });
  if (isSpec()) {
    if (snap.possessing) return K('ВСЕЛЕНИЕ · вы управляете игроком · снять в песочнице', null);
    if (local.spectate != null) {
      const t = snap.people.find(p => p.slot === local.spectate);
      return K(`НАБЛЮДЕНИЕ · ${t ? t.nick : '—'} · V — следующий`, 'V');
    }
    return K('НАБЛЮДЕНИЕ · WASD — полёт · SPACE вверх · CTRL вниз · V — за игроком', 'V');
  }
  if (!me || me.dead || me.escaped) return null;
  if (local.spectate != null) {
    const t = snap.people.find(p => p.slot === local.spectate);
    return K(`НАБЛЮДЕНИЕ · ${t ? t.nick : '—'} · V — вернуть вид`, 'V');
  }
  if (freeCam.on) return K('СВОБОДНАЯ КАМЕРА · WASD · SPACE вверх · CTRL вниз · SHIFT быстрее', 'C');
  if (me.locker >= 0) return K('ВЫЙТИ ИЗ ШКАФА', 'E');
  if (me.channel) {
    return K({ break: 'ЛОМАЕМ ПАЛЛЕТУ', vault: 'ПЕРЕЛЕЗАЕМ', disarm: 'СНИМАЕМ КАПКАН',
      chest: 'ОТКРЫВАЕМ СУНДУК', totem: 'ОЧИЩАЕМ ТОТЕМ' }[me.channel.kind] || '…', null);
  }
  const near = (arr, r) => arr.find(o => Math.hypot(o.x - me.x, o.z - me.z) < r);
  if (me.team === 'survivor') {
    if (snap.hatch && near([snap.hatch], 2.4)) return K('СПУСТИТЬСЯ В ЛЮК', 'E');
    const hooked = snap.people.find(p => p.team === 'survivor' && p.hooked && !p.dead
      && p.x !== undefined && Math.hypot(p.x - me.x, p.z - me.z) < 2.6);
    if (hooked) return K('СПАСТИ С ХУКА', 'E');
    if (near(snap.traps, 1.9)) return K('СНЯТЬ КАПКАН', 'E');
    if (near(snap.pallets.filter(p => p.state === 'up'), 2.2)) return K('УРОНИТЬ ПАЛЛЕТУ', 'E');
    if (near(snap.pallets.filter(p => p.state === 'down'), 2.2)) return K('ПЕРЕЛЕЗТЬ ПАЛЛЕТУ', 'E');
    if (near(snap.windows, 2.2)) return K('ПЕРЕЛЕЗТЬ ОКНО', 'E');
    if (near(snap.chests.filter(c => !c.opened), 2.3)) return K('ОТКРЫТЬ СУНДУК', 'E');
    const tt = near(snap.totems.filter(t => !t.gone), 2.3);
    if (tt) return K(tt.hexed ? 'ОЧИСТИТЬ ПРОКЛЯТЫЙ ТОТЕМ' : 'ОЧИСТИТЬ ТОТЕМ', 'E');
    if (near(snap.lockers.filter(l => !l.mine), 2.)) return K('СПРЯТАТЬСЯ В ШКАФ', 'E');
    const g = near(snap.gens.filter(x => !x.done), 2.8);
    if (g) return K(`ЧИНИТЬ · ${g.pct.toFixed(0)}%`, 'E');
    const hurt = snap.people.find(p => p.team === 'survivor' && !p.me && p.hp === 1 && !p.hooked
      && !p.dead && p.locker < 0 && p.x !== undefined && Math.hypot(p.x - me.x, p.z - me.z) < 2.3);
    if (hurt) return K(`ЛЕЧИТЬ · ${hurt.nick}`, 'E');
    if (snap.powered) {
      const gate = near(snap.gates, 3.5);
      if (gate) return gate.open ? K('БЕГИТЕ ЗА ВОРОТА', null)
        : K(`ОТКРЫТЬ ВОРОТА · ${(gate.pct / 20 * 100).toFixed(0)}%`, 'E');
    }
    if (me.item && (me.inf_charges || me.item.charges > 0)) {
      const label = me.item.id === 'aptechka' ? 'ЛЕЧИТЬ СЕБЯ АПТЕЧКОЙ'
        : me.item.id === 'instrumenty' ? 'УСКОРИТЬ РЕМОНТ ИНСТРУМЕНТАМИ' : 'СВЕТИТЬ ФОНАРЁМ';
      return K(label, 'Q');
    }
    return null;
  }
  const held = snap.people.find(p => p.carried_by_me);
  if (held) return near(snap.hooks, 3) ? K('ПОВЕСИТЬ НА ХУК', 'E') : K(`НЕСЁТЕ ${held.nick} — ИЩИТЕ ХУК`, null);
  const down = snap.people.find(p => p.team === 'survivor' && p.hp === 0 && !p.hooked && !p.carried
    && !p.dead && p.locker < 0 && p.x !== undefined && Math.hypot(p.x - me.x, p.z - me.z) < 2.6);
  if (down) return K(`ПОДНЯТЬ · ${down.nick}`, 'E');
  const lk = near(snap.lockers, 2.);
  if (lk) return K(lk.breath ? 'ОТКРЫТЬ ШКАФ · СЛЫШНО ДЫХАНИЕ' : 'ОТКРЫТЬ ШКАФ', 'E');
  if (near(snap.traps, 1.9)) return K('ЗАБРАТЬ КАПКАН', 'E');
  if (near(snap.pallets.filter(p => p.state === 'down'), 2.2)) return K('СЛОМАТЬ ПАЛЛЕТУ', 'E');
  if (near(snap.windows, 2.2)) return K('ПЕРЕЛЕЗТЬ ОКНО', 'E');
  if (near(snap.gens.filter(x => !x.done && x.pct > 0), 2.8)) return K('ПНУТЬ ГЕНЕРАТОР', 'E');
  const pw = me.power || {};
  if (me.veil === 'entering') return K(`ВХОД В ПЕЛЕНУ ${(pw.veil_left || 0).toFixed(1)}с`, null);
  if (me.veil === 'exiting') return K(`ВЫХОД ИЗ ПЕЛЕНЫ ${(pw.veil_left || 0).toFixed(1)}с`, null);
  if (me.veil === 'on') return K('ВЫЙТИ ИЗ ПЕЛЕНЫ · 3с', 'Q');
  if (pw.kind === 'traps') return pw.trap_cd > 0
    ? K(`КАПКАН ЧЕРЕЗ ${pw.trap_cd.toFixed(1)}с`, null)
    : K(`ПОСТАВИТЬ КАПКАН · осталось ${3 - (pw.traps || 0)}`, 'Q');
  if (pw.kind === 'rush') return pw.rush_cd > 0
    ? K(`НАЛЁТ ЧЕРЕЗ ${pw.rush_cd.toFixed(1)}с`, null) : K('НАЛЁТ', 'Q');
  if (pw.veil_cd > 0) return K(`ПЕЛЕНА ЧЕРЕЗ ${pw.veil_cd.toFixed(1)}с · удар готов`, 'LMB');
  return K('УДАР · удерж. — выпад · Q — пелена', 'LMB');
}

function hoverPlate(now) {
  if (!snap || snap.phase !== 'trial' || overlayOpen()) { ui.plate(null); return; }
  if (now - rayAt < 110) return;
  rayAt = now;
  ray.setFromCamera(look.locked ? { x: 0, y: 0 } : ndc, world.camera);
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
  const sub = u.role === 'killer' ? 'МОНСТР' : u.hooked ? 'НА ХУКЕ' : u.caught ? 'В КАПКАНЕ'
    : u.hp === 0 ? 'ЛЕЖИТ' : u.hp === 1 ? 'РАНЕН' : 'ЦЕЛ';
  const sx = look.locked ? innerWidth / 2 : (ndc.x + 1) / 2 * innerWidth;
  const sy = look.locked ? innerHeight / 2 : (1 - ndc.y) / 2 * innerHeight;
  ui.plate(u.nick, sub, u.role === 'killer', sx, sy);
}

/** Полный набор триггеров: пелена, переноска по направлениям, фазы атаки. */
function animStateFor(p, movingLocal, speedLocal) {
  if (!p) return 'idle';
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
  const moving = p.me ? movingLocal : !!p.moving;
  const spd = p.me ? speedLocal : (p.speed || 0);
  const run = spd > 3.3;
  if (p.team === 'killer') {
    if (p.carrying) {
      if (!moving || spd < .35) return 'carry_idle';
      const d = p.carry_dir;
      if (d === 'bk') return 'carry_walk_bk';
      if (d === 'l') return 'carry_walk_l';
      if (d === 'r') return 'carry_walk_r';
      return 'carry_walk';
    }
    if (p.veil === 'entering') return 'veil_enter';
    if (p.veil === 'exiting') return 'veil_exit';
    if (p.veil === 'on') return !moving || spd < .35 ? 'veil_idle' : run ? 'veil_run' : 'veil_walk';
    if (p.rushing) return 'lunge';
  }
  if (!moving || spd < .35) return 'idle';
  if (p.crouching) return 'crouch';
  return run ? 'run' : 'walk';
}

function applyBodyPose(rig, p) {
  const u = rig.userData, anim = u.anim, L = u.limbs;
  const hangY = snap.hang_y || 2.74, lieY = snap.lie_y || .34;
  const hasHook = anim && anim.has('hooked');
  const hasDown = anim && (anim.has('down') || anim.has('crawl'));
  const hasCarried = anim && anim.has('carried');
  if (p.hooked) {
    u.poseMode = 'hook';
    rig.scale.set(1, 1, 1);
    const a = assets.anchor('survivor', 'hook');
    const t = anchorPlacement('hook', 0, a, hangY - (u.height || 1.85) * .74 + .05, lieY);
    rig.position.set(p.x + t.x, t.y, p.z + t.z);
    rig.rotation.set(hasHook ? 0 : t.rx, t.ry, hasHook ? 0 : t.rz, 'YXZ');
    if (!hasHook && L) {
      L.armL.rotation.set(-2.5, 0, .35); L.armR.rotation.set(-2.5, 0, -.35);
      L.elL.rotation.x = -.3; L.elR.rotation.x = -.3;
      L.legL.rotation.set(.18, 0, .06); L.legR.rotation.set(.1, 0, -.06);
      L.knL.rotation.x = .34; L.knR.rotation.x = .22;
      if (u.head) u.head.rotation.x = .5;
    }
    return;
  }
  if (p.carried) {
    u.poseMode = 'carry';
    rig.scale.set(1, 1, 1);
    const carrier = snap.people.find(q => q.slot === p.carrier_slot);
    const ent = assets.entityForKiller(p.carrier_monster || (carrier && carrier.monster));
    const cyaw = carrier ? carrier.yaw : p.yaw;
    const bx = carrier ? carrier.x : p.x, bz = carrier ? carrier.z : p.z;
    const t = anchorPlacement('carry', cyaw, assets.anchor(ent, 'carry'), hangY, lieY);
    rig.position.set(bx + t.x, t.y, bz + t.z);
    rig.rotation.set(hasCarried ? 0 : t.rx, t.ry, hasCarried ? 0 : t.rz, 'YXZ');
    if (!hasCarried && L) {
      L.armL.rotation.set(-.9, 0, .5); L.armR.rotation.set(-.9, 0, -.5);
      L.elL.rotation.x = -.8; L.elR.rotation.x = -.8;
      L.legL.rotation.set(.35, 0, .1); L.legR.rotation.set(.2, 0, -.1);
      L.knL.rotation.x = .6; L.knR.rotation.x = .45;
      if (u.head) u.head.rotation.x = .35;
    }
    return;
  }
  if (p.crawling) {
    u.poseMode = 'lie';
    rig.scale.set(1, 1, 1);
    if (hasDown) { rig.rotation.x = 0; rig.rotation.z = 0; rig.position.y = 0; }
    else {
      const t = anchorPlacement('lie', p.yaw, assets.anchor('survivor', 'lie'), hangY, lieY);
      rig.position.y = t.y;
      rig.rotation.set(t.rx, rig.rotation.y, t.rz, 'YXZ');
      if (L) {
        L.armL.rotation.set(-.5, 0, .7); L.armR.rotation.set(-.2, 0, -.5);
        L.elL.rotation.x = -.7; L.elR.rotation.x = -.4;
        L.legL.rotation.set(.2, 0, .16); L.legR.rotation.set(-.1, 0, -.12);
        L.knL.rotation.x = .5; L.knR.rotation.x = .25;
        if (u.head) u.head.rotation.x = -.3;
      }
    }
    return;
  }
  if (u.poseMode !== 'stand') {
    u.poseMode = 'stand';
    rig.rotation.x = 0; rig.rotation.z = 0; rig.scale.set(1, 1, 1); rig.position.y = 0;
    if (u.head) u.head.rotation.x = 0;
  }
}

function safe(label, fn) {
  try { fn(); } catch (err) {
    if (!safe._seen) safe._seen = {};
    if (!safe._seen[label]) { safe._seen[label] = true; console.error('[' + label + ']', err); }
  }
}

function step(dt) {
  const cam = world.camera;
  const paused = overlayOpen();
  const now = performance.now();
  if (sceneDirtyAt && now - sceneDirtyAt > 240 && snap) rebuildScene();
  if (!snap) {
    const a = now / 7000;
    cam.up.set(0, 1, 0);
    cam.position.set(50 + Math.cos(a) * 26, 11, 50 + Math.sin(a) * 26);
    cam.lookAt(50, 1.6, 50);
    world.setViewmode(false);
    safe('world', () => world.step(paused ? 0 : dt, cam.position, {
      beam: { on: true, origin: cam.position, dir: cam.getWorldDirection(beamDir), gain: 1.1,
        color: 0xbcd0e8, angle: .8, penumbra: .85, distance: 28 },
      lamp: 1.1, lampColor: 0xa8bcd8,
    }));
    ui.animTag([], false);
    return;
  }
  if (phase === 'trial' && !look.locked && !look.fallback && !paused && !altHeld
      && autoLockAt && now - autoLockAt < 4000 && now > look.retryAt) {
    look.retryAt = now + 700;
    try { const p = canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* ждём клика */ }
  }

  let lx = 0, ly = 0;
  if (canTurn() && !paused && !altHeld) { lx = mdx * .002 * sens; ly = mdy * .002 * sens; }
  mdx = 0; mdy = 0;
  if (!paused && (snap.phase === 'trial' || snap.phase === 'prep')) {
    if (freeCam.on) {
      freeCam.yaw -= lx;
      freeCam.pitch = clamp(freeCam.pitch + ly, -1.4, 1.4);
    } else {
      yaw -= lx;
      pitch = clamp(pitch + ly, -.35, .85);
    }
  }
  vmSwayX += (clamp(-lx * 6, -.06, .06) - vmSwayX) * Math.min(1, dt * 9);
  vmSwayY += (clamp(-ly * 6, -.05, .05) - vmSwayY) * Math.min(1, dt * 9);

  const inLocker = me && me.locker >= 0;
  let beamOn = false, beamGain = 1, beamColor = 0xffdcae, beamAngle = .4, beamPen = .58, beamDist = 30;
  let lamp = 1.2, lampColor = 0xc3d2e6, beamGlow = 0;
  localSpeed = 0; localMoving = false;
  let focus = myRig ? myRig.position : cam.position;
  let myState = 'idle';
  world.setViewmode(false);

  if (snap.phase === 'trial' && me && !paused) {
    const active = canLook() && !frozenInput() && !altHeld;
    const fwd = active ? (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0) : 0;
    const side = active ? (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0) : 0;
    let dx = Math.sin(yaw) * fwd - Math.cos(yaw) * side;
    let dz = Math.cos(yaw) * fwd + Math.sin(yaw) * side;
    const mag = Math.hypot(dx, dz);
    if (mag > 0) { dx /= mag; dz /= mag; }
    lastDX = dx; lastDZ = dz;

    if (myRig && !isSpec()) {
      const mul = (me.speed_mul || 1) * (snap.world_speed || 1);
      let v;
      if (snap.frozen || inLocker || me.caught || me.stunned || me.vaulting || me.rushing || me.dead || me.escaped) v = 0;
      else if (killerMe()) {
        let base;
        if (me.blinded) base = K_BASE * .45;
        else if (me.veil === 'on') base = VEIL_V;
        else if (me.veil === 'entering') base = K_BASE * 1.08;
        else if (me.veil === 'exiting') base = K_BASE * .45;
        else if (me.carrying) base = K_CARRY * 1.12;
        else base = K_BASE + (me.bloodlust || 0);
        if (me.swinging) base *= .55;
        v = base * mul;
      }
      else if (me.hp === 0) v = S_CRAWL * mul;
      else if (keys.ControlLeft || keys.ControlRight) v = S_CROUCH * mul;
      else if (keys.ShiftLeft || keys.ShiftRight) v = S_RUN * mul;
      else v = S_WALK * mul;
      const px = myRig.position.x, pz = myRig.position.z;
      let nx = px + dx * v * dt, nz = pz + dz * v * dt;
      [nx, nz] = slide(nx, nz);
      const edge = me.noclip ? (snap.noclip_edge || .6) : (snap.edge || 1.6);
      myRig.position.x = clamp(nx, edge, snap.size - edge);
      myRig.position.z = clamp(nz, edge, snap.size - edge);
      if (!me.hooked && !me.carried) myRig.rotation.y = yaw + Math.PI;
      localSpeed = Math.hypot(myRig.position.x - px, myRig.position.z - pz) / Math.max(dt, 1e-4);
      localMoving = localSpeed > .35;
      walkPhase += dt * (localMoving ? (localSpeed > 3.3 ? 11 : 6.5) : 2.4);
      if (me.x !== undefined && !me.carried && !me.hooked) {
        const err = Math.hypot(me.x - myRig.position.x, me.z - myRig.position.z);
        if (err > 1.6 || me.vaulting || me.rushing || inLocker || frozenInput()) {
          myRig.position.x = me.x; myRig.position.z = me.z;
        } else if (err > .6) {
          myRig.position.x += (me.x - myRig.position.x) * .1;
          myRig.position.z += (me.z - myRig.position.z) * .1;
        }
      }
      myState = animStateFor(me, localMoving, localSpeed);
      applyBodyPose(myRig, me);
      assets.applyPose(myRig, myRig.userData.entity, myState);
      if (localMoving && me.running && !inLocker && me.hp > 0) {
        stepAt -= dt;
        if (stepAt <= 0) { stepAt = .32; world.puff(myRig.position.x, myRig.position.z); }
      }
    }
    const t = myRig ? myRig.position : cam.position;
    const bob = localMoving ? Math.sin(now / 140) * .035 : 0;
    if (me.swinging && !wasSwinging) swingAnim = 1;
    wasSwinging = !!me.swinging;
    swingAnim = Math.max(0, swingAnim - dt * 3.4);

    const follow = local.spectate != null ? snap.people.find(p => p.slot === local.spectate) : null;
    if (follow && follow.x !== undefined) {
      const d = 4.6 * Math.cos(pitch);
      tmp.set(follow.x - Math.sin(yaw) * d, Math.max(1, 2.2 + Math.sin(pitch) * 3), follow.z - Math.cos(yaw) * d);
      cam.up.set(0, 1, 0);
      cam.position.lerp(tmp, .2);
      cam.lookAt(follow.x, 1.5 - Math.sin(pitch) * 1.2, follow.z);
      beamOn = true; beamGain = .8; beamColor = 0xbcd0e8; beamAngle = .8; beamPen = .85; beamDist = 26;
      lamp = 1; lampColor = 0xa8bcd8;
      focus = cam.position;
      localMoving = false; localSpeed = 0;
    } else if (freeCam.on) {
      const boost = (keys.ShiftLeft || keys.ShiftRight) ? 2.6 : 1;
      const sp = (isSpec() ? 16 : 11) * boost * dt;
      const f = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0);
      const s = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
      const up = (keys.Space ? 1 : 0) - ((keys.ControlLeft || keys.ControlRight) ? 1 : 0);
      const cy = Math.cos(freeCam.pitch), sy2 = Math.sin(freeCam.pitch);
      const fx = Math.sin(freeCam.yaw) * f * cy - Math.cos(freeCam.yaw) * s;
      const fz = Math.cos(freeCam.yaw) * f * cy + Math.sin(freeCam.yaw) * s;
      freeCam.pos.x += fx * sp;
      freeCam.pos.z += fz * sp;
      freeCam.pos.y += (up - f * sy2) * sp;
      freeCam.pos.x = clamp(freeCam.pos.x, -6, snap.size + 6);
      freeCam.pos.z = clamp(freeCam.pos.z, -6, snap.size + 6);
      freeCam.pos.y = clamp(freeCam.pos.y, .35, 46);
      cam.position.copy(freeCam.pos);
      aimCamera(-freeCam.pitch, freeCam.yaw + Math.PI);
      if (isSpec()) {
        const m = Math.hypot(fx, fz);
        lastDX = m > .001 ? fx / m : 0;
        lastDZ = m > .001 ? fz / m : 0;
      }
      beamOn = true; beamGain = .9; beamColor = 0xbcd0e8; beamAngle = .8; beamPen = .85; beamDist = 26;
      lamp = 1.1; lampColor = 0xa8bcd8;
      focus = cam.position;
      localMoving = false; localSpeed = 0;
    } else if (inLocker) {
      cam.position.set(t.x, 1.55, t.z);
      aimCamera(-pitch * .5, yaw + Math.PI);
      beamOn = false; lamp = .25;
    } else if (firstPerson()) {
      const eyeY = me.hp === 0 ? .55 : 2.3;
      cam.position.set(t.x + Math.sin(yaw) * .2, t.y + eyeY + bob, t.z + Math.cos(yaw) * .2);
      aimCamera(-pitch, yaw + Math.PI);
      const fp = assets.fp(monsterEntity());
      world.setViewmode(me.veil !== 'on');
      world.applyViewmodel(fp, vmSwayX * fp.sway, vmSwayY * fp.sway, bob * fp.bob, walkPhase, localMoving);
      world.updateViewmodel(myState, dt);
      world.punchViewmodel(swingAnim, fp.punch);
      beamOn = true; beamGain = me.veil === 'off' ? .75 : .3; beamColor = 0xbccadd;
      beamAngle = .74; beamPen = .8; beamDist = 20;
      lamp = .8; lampColor = 0xa8b8d0;
    } else if (myRig) {
      const downed = me.hp === 0 && !me.carried;
      const dist = (downed ? 3.2 : killerMe() ? 4.8 : 4.2) * Math.cos(pitch);
      const baseY = me.carried || me.hooked ? myRig.position.y : t.y;
      const aimY = me.carried || me.hooked ? baseY + .3 : downed ? .5 : killerMe() ? 1.8 : 1.5;
      tmp.set(
        t.x - Math.sin(yaw) * dist - Math.cos(yaw) * .55,
        Math.max(.7, baseY + (downed ? 1.1 : killerMe() ? 2.4 : 2) + Math.sin(pitch) * 3),
        t.z - Math.cos(yaw) * dist + Math.sin(yaw) * .55);
      cam.up.set(0, 1, 0);
      cam.position.lerp(tmp, .2);
      cam.lookAt(t.x + Math.sin(yaw) * 2, aimY - Math.sin(pitch) * 1.2, t.z + Math.cos(yaw) * 2);
      if (killerMe()) {
        world.punchViewmodel(swingAnim, 1);
        beamOn = true; beamGain = me.veil === 'off' ? .7 : .3; beamColor = 0xbccadd;
        beamAngle = .7; beamPen = .8; beamDist = 20;
        lamp = .8; lampColor = 0xa8b8d0;
      } else {
        beamOn = lantern; beamGain = lantern ? 1 : 0;
        beamColor = 0xffd6a0; beamAngle = .38; beamPen = .5; beamDist = 32;
        lamp = lantern ? 1.6 : .5; lampColor = 0xd8c090;
        beamGlow = lantern ? .5 : 0;
      }
    }

    if (now - sendAt > 80) {
      sendAt = now;
      const input = withAim({});
      if (!frozenInput() && !altHeld) {
        if (keys.KeyE && !holdPrev) input.action = 'interact';
        else if (!keys.KeyE && holdPrev) input.action = 'release';
        if (keys.KeyQ && !powerPrev && killerMe()) input.action = 'power';
      }
      holdPrev = !!keys.KeyE;
      powerPrev = !!keys.KeyQ;
      net.send({ type: 'input', input });
    }
    safe('prompt', () => {
      const p = promptFor();
      ui.prompt(p ? p.text : null, me.channel, net.serverNow(), p ? p.key : null);
    });
    safe('overlays', () => ui.overlays({
      terror: (snap.my_team === 'survivor' && snap.terror != null) ? Math.max(0, 1 - snap.terror / 32) * .85 : 0,
      blind: me.blinded, caught: me.caught, locker: inLocker, beamGlow,
    }));
    audio.tension(snap.terror != null ? Math.max(0, 1 - snap.terror / 32) : 0);
    if (snap.my_team === 'survivor' && snap.terror != null) {
      const rate = 200 + (snap.terror / 32) * 600, t2 = Date.now();
      if (t2 - beatAt > rate) { beatAt = t2; ui.beat(); audio.beat(snap.terror); }
    }
    safe('pings', () => ui.drawPings(cam, killerMe() || isSpec() || me.reveal, tmp));
    safe('plate', () => hoverPlate(now));
    ui.cue(!look.locked && !look.fallback && !frozenInput() && !altHeld);
    ui.el.hint.hidden = look.locked || look.fallback || frozenInput() || altHeld;
  } else if (snap.phase === 'prep' && !paused) {
    const f = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0);
    const s = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
    const sp = 14 * dt;
    cam.position.x += (Math.sin(yaw) * f - Math.cos(yaw) * s) * sp;
    cam.position.z += (Math.cos(yaw) * f + Math.sin(yaw) * s) * sp;
    cam.position.y = clamp(cam.position.y + ((keys.Space ? 1 : 0) - (keys.KeyC ? 1 : 0)) * sp, 1.2, 26);
    aimCamera(-pitch, yaw);
    beamOn = true; beamGain = .8; lamp = 1.2;
    focus = cam.position;
    safe('prep', syncPrep);
    ui.cue(false);
  } else {
    beamOn = false; lamp = .9;
    if (snap.phase === 'lobby' && !paused) safe('lobby', () => ui.lobby(snap));
    if (opaqueOpen() || snap.phase === 'lobby' || snap.phase === 'over') {
      const a = now / 7000;
      cam.up.set(0, 1, 0);
      cam.position.set(snap.size / 2 + Math.cos(a) * 24, 10, snap.size / 2 + Math.sin(a) * 24);
      cam.lookAt(snap.size / 2, 1.6, snap.size / 2);
      beamOn = true; beamGain = 1.15; lamp = 1.35;
      focus = cam.position;
    }
    ui.cue(false);
  }

  safe('rigs', () => {
    for (const p of snap.people) {
      const rig = world.rigs[p.slot];
      if (!rig) continue;
      // Видимость выводится из состояния каждый кадр — ничего не залипает.
      const gone = p.dead || p.escaped || p.locker >= 0;
      rig.visible = gone ? false : (p.me && killerMe() ? showSelf() : true);
      const c = world.contacts[p.slot];
      if (c && gone) c.visible = false;
      if (!rig.visible) continue;
      if (!p.me && p.x !== undefined && !p.carried && !p.hooked) {
        rig.position.x += (p.x - rig.position.x) * .22;
        rig.position.z += (p.z - rig.position.z) * .22;
      }
      if (!p.carried && !p.hooked) {
        const target = p.yaw + Math.PI;
        let d = target - rig.rotation.y;
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        rig.rotation.y += d * .22;
      }
      const want = p.me ? myState : animStateFor(p, false, 0);
      if (!p.me) applyBodyPose(rig, p);
      rig.userData.dbgState = want;
      assets.applyPose(rig, rig.userData.entity, want);
      const anim = rig.userData.anim;
      if (anim && anim.custom) {
        anim.play(want);
        anim.update(paused ? 0 : dt);
      } else if (rig.userData.poseMode === 'stand') {
        const L = rig.userData.limbs;
        const moving = want === 'walk' || want === 'run' || want === 'crouch'
          || want === 'veil_walk' || want === 'veil_run' || want.startsWith('carry_walk');
        if (L) {
          const amp = moving ? (want.includes('run') ? .62 : want === 'crouch' ? .3 : .48) : 0;
          rig.userData.phase += dt * (moving ? (want.includes('run') ? 11 : 6.5) : 3.2);
          const s = Math.sin(rig.userData.phase) * amp;
          rig.userData.damp = moving ? 1 : Math.max(0, (rig.userData.damp == null ? 1 : rig.userData.damp) - dt * 9);
          const k = rig.userData.damp;
          const carry = want.startsWith('carry');
          L.armL.rotation.x = carry ? -1.15 : s * k;
          L.armR.rotation.x = carry ? -1.15 : -s * k;
          L.legL.rotation.x = -s * k; L.legR.rotation.x = s * k;
          L.elL.rotation.x = carry ? -.5 : Math.max(0, -s) * .6 * k;
          L.elR.rotation.x = carry ? -.5 : Math.max(0, s) * .6 * k;
          L.knL.rotation.x = Math.max(0, s) * .7 * k; L.knR.rotation.x = Math.max(0, -s) * .7 * k;
          if (!moving && k < .02 && !carry) {
            L.armL.rotation.x = L.armR.rotation.x = L.legL.rotation.x = L.legR.rotation.x = 0;
            L.elL.rotation.x = L.elR.rotation.x = L.knL.rotation.x = L.knR.rotation.x = 0;
          }
        }
        const breathe = Math.sin(now / 800 + rig.userData.phase) * (want.includes('idle') ? .012 : .02);
        if (rig.userData.hips) rig.userData.hips.position.y = (rig.userData.team === 'killer' ? 1 : .85) + breathe;
        if (rig.userData.head) rig.userData.head.rotation.z = Math.sin(now / 700 + rig.userData.phase) * .04;
        if (rig.userData.lamp) rig.userData.lamp.rotation.z = Math.sin(now / 500) * .1;
      }
      const stain = rig.getObjectByName('stain');
      if (stain) stain.visible = snap.my_team === 'survivor' && p.team === 'killer' && (p.veil_k || 0) < .5;
      if (rig.userData.lampLight) rig.userData.lampLight.intensity = (lantern && p.me) ? 5 : 0;
      if (rig.userData.lampFire) rig.userData.lampFire.material.emissiveIntensity = (lantern && p.me) ? 3 : .2;
    }
  });

  if (beamOn) {
    cam.getWorldDirection(beamDir);
    if (frozenInput() || firstPerson() || inLocker || opaqueOpen() || snap.phase !== 'trial' || !myRig) {
      beamOrigin.copy(cam.position);
    } else {
      beamOrigin.copy(myRig.position);
      beamOrigin.y += me.hp === 0 && !me.carried ? .5 : killerMe() ? 1.9 : 1.3;
      beamOrigin.addScaledVector(beamDir, .45);
      tmp.set(-Math.cos(yaw), 0, Math.sin(yaw)).multiplyScalar(.34);
      beamOrigin.add(tmp);
    }
  }
  safe('world', () => world.step(paused ? 0 : dt, focus, {
    beam: { on: beamOn, origin: beamOrigin, dir: beamDir, gain: beamGain, color: beamColor,
      angle: beamAngle, penumbra: beamPen, distance: beamDist },
    lamp, lampColor,
  }));
  safe('skill', () => {
    const expired = ui.skillTick(paused ? 0 : dt);
    if (expired) { ui.skillVerdict('fail'); audio.play('skill_fail'); net.send({ type: 'skill', result: 'fail' }); }
    ui.skillDraw();
  });
  safe('hud', () => {
    if (snap.phase !== 'trial' || paused) return;
    ui.trial(snap, fps);
    ui.devRead(snap, me, fps, local);
    ui.syncSandbox(snap, me, local, assets.list());
  });
  safe('animTag', () => {
    const show = local.animtag && canDev() && snap.phase === 'trial' && !paused;
    if (!show) { ui.animTag([], false); return; }
    if (now - animTagAt < 140) return;
    animTagAt = now;
    const rows = [];
    for (const p of snap.people) {
      const rig = world.rigs[p.slot];
      if (!rig) continue;
      const a = rig.userData.anim;
      const info = a && a.info ? a.info() : null;
      rows.push({
        nick: p.nick, me: p.me, visible: rig.visible,
        state: rig.userData.dbgState || '—',
        clip: info && info.source ? info.source : (rig.userData.custom ? '—' : 'процедурная'),
        time: info ? `${info.time.toFixed(2)}/${info.duration.toFixed(2)}` : '',
      });
    }
    ui.animTag(rows, true);
  });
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
  if (fpsAcc >= .5) { fps = Math.round(fpsN / fpsAcc); fpsAcc = 0; fpsN = 0; net.setFps(fps); }
  safe('step', () => step(dt));
  if (!opaqueOpen()) safe('render', () => world.render());
}

loopRunning = true;
requestAnimationFrame(frame);
if (/[?&]admin=1/.test(location.search)) setTimeout(() => admin.show(), 300);