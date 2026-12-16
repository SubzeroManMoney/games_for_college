// game/static/game/js/studio.js
// Ателье: список моделей · 3D-сцена с гизмо · инспектор с вкладками,
// включая настройку портрета для меню выбора.
import { assets, BLANK_POSE, BLANK_ANCHOR, BLANK_PORTRAIT, AUTO_FP, DEFAULT_HEIGHT, anchorPlacement } from './assets.js';
import { portraits } from './portraits.js';

const THREE = window.THREE;
const $ = id => document.getElementById(id);
const on = (el, ev, fn) => { if (el) el.addEventListener(ev, fn); };
const html = (el, v) => { if (el) el.innerHTML = v; };
const text = (el, v) => { if (el) el.textContent = v; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const TRANSFORM = [
  ['yaw', 'Поворот Y', -180, 180, 1, '°'], ['pitch', 'Наклон X', -180, 180, 1, '°'],
  ['roll', 'Крен Z', -180, 180, 1, '°'], ['scale', 'Размер', .1, 4, .01, '×'],
  ['ox', 'Сдвиг X', -6, 6, .05, 'м'], ['oy', 'Сдвиг Y', -6, 6, .05, 'м'], ['oz', 'Сдвиг Z', -6, 6, .05, 'м'],
];
const FP = [
  ['x', 'Вправо', -2, 2, .01, 'м'], ['y', 'Вверх', -6, 2, .01, 'м'], ['z', 'Вперёд', -2, 2, .01, 'м'],
  ['pitch', 'Наклон', -90, 90, 1, '°'], ['yaw', 'Поворот', -180, 180, 1, '°'], ['roll', 'Крен', -90, 90, 1, '°'],
  ['scale', 'Размер', .1, 3, .01, '×'], ['spread', 'Развод рук', 0, 2.5, .01, '×'],
  ['bob', 'Тряска хода', 0, 3, .05, '×'], ['sway', 'Инерция мыши', 0, 3, .05, '×'], ['punch', 'Отдача удара', 0, 3, .05, '×'],
];
const ANCHOR = [
  ['ox', 'Вправо', -2.5, 2.5, .01, 'м'], ['oy', 'Высота', -2, 4, .01, 'м'], ['oz', 'Вперёд', -2.5, 2.5, .01, 'м'],
  ['pitch', 'Наклон тела', -180, 180, 1, '°'], ['yaw', 'Разворот', -180, 180, 1, '°'], ['roll', 'Крен тела', -180, 180, 1, '°'],
];
const POSE = [
  ['ox', 'Сдвиг X', -3, 3, .01, 'м'], ['oy', 'Сдвиг Y', -3, 3, .01, 'м'], ['oz', 'Сдвиг Z', -3, 3, .01, 'м'],
  ['pitch', 'Наклон', -180, 180, 1, '°'], ['yaw', 'Поворот', -180, 180, 1, '°'],
  ['roll', 'Крен', -180, 180, 1, '°'], ['scale', 'Размер', .3, 2, .01, '×'],
];
const PORTRAIT = [
  ['yaw', 'Поворот', -180, 180, 1, '°'], ['pitch', 'Наклон камеры', -60, 60, 1, '°'],
  ['dist', 'Дистанция', .8, 12, .05, 'м'], ['fov', 'Угол обзора', 12, 70, 1, '°'],
  ['aim', 'Точка прицела', 0, 1.2, .01, ''], ['frame', 'Кадр анимации', 0, 1, .005, ''],
  ['scale', 'Размер модели', .2, 3, .01, '×'],
  ['ox', 'Сдвиг X', -3, 3, .02, 'м'], ['oy', 'Сдвиг Y', -3, 3, .02, 'м'], ['oz', 'Сдвиг Z', -3, 3, .02, 'м'],
  ['key', 'Ключевой свет', 0, 3, .05, '×'], ['rim', 'Контровой свет', 0, 3, .05, '×'],
];
const ANCHOR_LABEL = { carry: 'Переноска', hook: 'На крюке', lie: 'Лежит' };
const ANCHOR_PRESETS = {
  carry: {
    'на плече': { ox: .34, oy: 1.62, oz: -.12, pitch: 84, yaw: 0, roll: 8 },
    'перед собой': { ox: 0, oy: 1.15, oz: -.72, pitch: 12, yaw: 180, roll: 0 },
    'под мышкой': { ox: .52, oy: 1.05, oz: -.18, pitch: 62, yaw: 0, roll: 22 },
    'за спиной': { ox: 0, oy: 1.35, oz: .55, pitch: 70, yaw: 180, roll: 0 },
    'в руках': { ox: 0, oy: .95, oz: -.85, pitch: 90, yaw: 0, roll: 0 },
  },
  hook: {
    'за грудину': { ox: 0, oy: -.05, oz: -.62, pitch: 6, yaw: 0, roll: 0 },
    'за плечо': { ox: .22, oy: -.12, oz: -.6, pitch: 10, yaw: 12, roll: 9 },
    'выше': { ox: 0, oy: .3, oz: -.62, pitch: 4, yaw: 0, roll: 0 },
    'боком': { ox: 0, oy: -.05, oz: -.6, pitch: 8, yaw: 90, roll: 6 },
  },
  lie: {
    'на боку': { ox: 0, oy: 0, oz: 0, pitch: 0, yaw: 0, roll: 0 },
    'на спине': { ox: 0, oy: -.06, oz: 0, pitch: 0, yaw: 0, roll: -84 },
    'ползёт': { ox: 0, oy: -.12, oz: .2, pitch: -14, yaw: 0, roll: 4 },
  },
};
const FP_PRESETS = {
  'авто': null,
  'руки ниже': { y: -2.35, z: .3, pitch: 6, spread: 1.15 },
  'руки шире': { y: -2.1, z: .1, spread: 1.7, scale: 1.05 },
  'ближе': { y: -2.0, z: .45, scale: 1.1, bob: 1.3 },
};
const FP_STATES = ['idle', 'walk', 'run', 'attack', 'attack_in', 'attack_miss', 'attack_wipe',
  'lunge', 'power', 'veil_idle', 'veil_walk', 'carry_idle', 'carry_walk'];
const AXIS = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) };
const AXIS_COLOR = { x: 0xe8635a, y: 0x8fd14f, z: 0x7fa3c9 };
const SUBS = [['transform', 'stSubTransform'], ['anim', 'stSubAnim'], ['fp', 'stSubFp'],
  ['anchor', 'stSubAnchor'], ['portrait', 'stSubPortrait'], ['roster', 'stSubRoster']];

export const studio = {
  el: {}, entity: null, renderer: null, scene: null, camera: null,
  inst: null, dummy: null, hookProp: null, vm: null, vmInst: null,
  gizmo: null, handles: [], gizmoMode: 'move', gizmoSnap: true, gizmoDrag: null, hoverHandle: null,
  raf: 0, running: false, orbit: { yaw: .7, pitch: .28, dist: 6 }, drag: null,
  wire: false, spin: false, grid: true, locked: true, sub: 'transform',
  animState: 'idle', animSpeed: 1, animLoop: true, animPaused: false, scrubbing: false,
  fpPreview: false, fpState: 'walk', anchorKind: 'carry', anchorPreview: true, animFilter: '',
  rosterDraft: null, onChange: null, onToast: null,
  _notifyAt: 0, _live: new Set(), _tmp: new THREE.Vector3(), _ray: new THREE.Raycaster(),
  _ndc: new THREE.Vector2(), _prTimer: 0,

  init() {
    const ids = ['stList', 'stFilter', 'stEntityName', 'stCanvas', 'stVpHud', 'stGizmo', 'stGizmoSnap',
      'stControls', 'stInfo', 'stReset', 'stRandom', 'stExport', 'stSave', 'stSaveAll',
      'stGround', 'stShadow', 'stTint', 'stWire', 'stSpin', 'stGrid', 'stHeight', 'stPreset',
      'stLock', 'stLockText', 'stAnims', 'stAnimFilter', 'stAnimPlay', 'stAnimLoop', 'stAnimSpeed',
      'stAnimSpeedVal', 'stAnimTime', 'stAnimLabel', 'stAnimBack', 'stMap', 'stPose', 'stPoseState',
      'stFp', 'stFpPreview', 'stFpPresets', 'stFpState', 'stFpAuto',
      'stAnchorKind', 'stAnchor', 'stAnchorPreview', 'stAnchorPresets', 'stAnchorNote',
      'stSubTabs', 'stSubTransform', 'stSubAnim', 'stSubFp', 'stSubAnchor', 'stSubPortrait', 'stSubRoster',
      'stAnimSrc', 'stRosterS', 'stRosterK', 'stRosterAddS', 'stRosterAddK', 'stRosterSave', 'stRosterNote',
      'stPortrait', 'stPortraitBg', 'stPortraitCanvas', 'stPortraitRegen', 'stPortraitReset', 'stPortraitSave'];
    for (const id of ids) this.el[id] = $(id);

    on(this.el.stFilter, 'input', () => this.paintList());
    on(this.el.stList, 'click', e => { const b = e.target.closest('[data-ent]'); if (b) this.select(b.dataset.ent); });
    on(this.el.stGizmo, 'click', e => {
      const b = e.target.closest('[data-gm]');
      if (!b) return;
      this.gizmoMode = b.dataset.gm;
      this.el.stGizmo.querySelectorAll('[data-gm]').forEach(x => x.classList.toggle('on', x === b));
      this.buildGizmo();
    });
    on(this.el.stGizmoSnap, 'click', () => { this.gizmoSnap = !this.gizmoSnap; this.chip(this.el.stGizmoSnap, this.gizmoSnap); });

    on(this.el.stReset, 'click', () => this.write({ base: { yaw: 0, pitch: 0, roll: 0, scale: 1, ox: 0, oy: 0, oz: 0, ground: true, shadow: true, tint: '' } }));
    on(this.el.stRandom, 'click', () => this.randomize());
    on(this.el.stExport, 'click', () => this.exportJson());
    on(this.el.stSave, 'click', () => this.save());
    on(this.el.stSaveAll, 'click', () => this.saveAll());
    on(this.el.stGround, 'click', () => this.toggle('ground'));
    on(this.el.stShadow, 'click', () => this.toggle('shadow'));
    on(this.el.stWire, 'click', () => { this.wire = !this.wire; this.chip(this.el.stWire, this.wire); this.applyMaterials(); });
    on(this.el.stSpin, 'click', () => { this.spin = !this.spin; this.chip(this.el.stSpin, this.spin); });
    on(this.el.stGrid, 'click', () => {
      this.grid = !this.grid; this.chip(this.el.stGrid, this.grid);
      if (this.gridHelper) this.gridHelper.visible = this.grid;
    });
    on(this.el.stTint, 'input', () => this.write({ base: { tint: this.el.stTint.value } }));
    on(this.el.stHeight, 'click', () => this.frameCamera());
    on(this.el.stPreset, 'click', () => this.preset());
    on(this.el.stSubTabs, 'click', e => { const b = e.target.closest('[data-sub]'); if (b) this.setSub(b.dataset.sub); });

    on(this.el.stAnimFilter, 'input', () => { this.animFilter = this.el.stAnimFilter.value.toLowerCase(); this.paintAnims(); });
    on(this.el.stAnimPlay, 'click', () => {
      this.animPaused = !this.animPaused;
      if (this.inst) this.inst.setPaused(this.animPaused);
      text(this.el.stAnimPlay, this.animPaused ? 'играть' : 'пауза');
      this.chip(this.el.stAnimPlay, !this.animPaused);
    });
    on(this.el.stAnimLoop, 'click', () => {
      this.animLoop = !this.animLoop;
      if (this.inst) this.inst.setLoop(this.animLoop);
      this.chip(this.el.stAnimLoop, this.animLoop);
    });
    on(this.el.stAnimBack, 'click', () => { if (this.inst) this.inst.seek(0); });
    on(this.el.stAnimSpeed, 'input', () => {
      this.animSpeed = parseFloat(this.el.stAnimSpeed.value);
      text(this.el.stAnimSpeedVal, this.animSpeed.toFixed(2) + '×');
      if (this.inst) this.inst.setSpeed(this.animSpeed);
    });
    const scrub = this.el.stAnimTime;
    on(scrub, 'pointerdown', () => { this.scrubbing = true; });
    on(scrub, 'pointerup', () => { this.scrubbing = false; });
    on(scrub, 'pointercancel', () => { this.scrubbing = false; });
    on(scrub, 'blur', () => { this.scrubbing = false; });
    on(scrub, 'input', () => {
      if (!this.inst) return;
      this.inst.seek(parseFloat(scrub.value));
      this.inst.setPaused(true);
      this.animPaused = true;
      text(this.el.stAnimPlay, 'играть');
      this.chip(this.el.stAnimPlay, false);
    });

    on(this.el.stFpPreview, 'click', () => {
      this.fpPreview = !this.fpPreview;
      this.chip(this.el.stFpPreview, this.fpPreview);
      this.updateViewmodel();
      this.updateAnchorScene();
      if (this.inst) this.inst.root.visible = !this.fpPreview;
      if (this.gizmo) this.gizmo.visible = !this.fpPreview && this.gizmoMode !== 'off' && this.sub !== 'portrait';
    });
    html(this.el.stFpState, FP_STATES.map(s => `<option value="${s}">${s}</option>`).join(''));
    if (this.el.stFpState) this.el.stFpState.value = this.fpState;
    on(this.el.stFpState, 'change', () => {
      this.fpState = this.el.stFpState.value;
      if (this.vmInst) { this.vmInst.solo(this.fpState); this.vmInst.setLoop(true); }
    });
    on(this.el.stFpAuto, 'click', () => this.write({ fp: AUTO_FP(assets.height(this.entity)) }));
    html(this.el.stFpPresets, Object.keys(FP_PRESETS).map(k => `<button data-fpp="${k}">${k}</button>`).join(''));
    if (this.el.stFpPresets) {
      this.el.stFpPresets.querySelectorAll('[data-fpp]').forEach(b => b.onclick = () => {
        if (this.locked) return;
        const p = FP_PRESETS[b.dataset.fpp];
        const auto = AUTO_FP(assets.height(this.entity));
        this.write({ fp: p ? Object.assign({}, auto, p) : auto });
      });
    }

    on(this.el.stAnchorKind, 'change', () => {
      this.anchorKind = this.el.stAnchorKind.value;
      this.paintAnchorPresets();
      this.syncRows(this.el.stAnchor, ANCHOR, 'anchor', () => this.anchorObj());
      this.updateAnchorScene();
      this.paintInfo();
    });
    on(this.el.stAnchorPreview, 'click', () => {
      this.anchorPreview = !this.anchorPreview;
      this.chip(this.el.stAnchorPreview, this.anchorPreview);
      this.updateAnchorScene();
    });

    on(this.el.stPortraitBg, 'change', () => {
      this.write({ portrait: Object.assign(this.portraitObj(), { bg: this.el.stPortraitBg.value }) });
    });
    on(this.el.stPortraitRegen, 'click', () => { portraits.invalidate(this.entity); this.renderPortrait(true); });
    on(this.el.stPortraitReset, 'click', () => this.write({ portrait: BLANK_PORTRAIT() }));
    on(this.el.stPortraitSave, 'click', () => this.save());

    on(this.el.stRosterAddS, 'click', () => this.rosterAdd('survivors'));
    on(this.el.stRosterAddK, 'click', () => this.rosterAdd('killers'));
    on(this.el.stRosterSave, 'click', () => this.rosterSave());

    this.rows(this.el.stControls, TRANSFORM, 'base', () => this.current(), o => this.write({ base: o }, true));
    this.rows(this.el.stFp, FP, 'fp', () => assets.fp(this.entity), o => this.write({ fp: o }, true));
    this.rows(this.el.stAnchor, ANCHOR, 'anchor', () => this.anchorObj(), o => this.write({ anchor: { kind: this.anchorKind, values: o } }, true));
    this.rows(this.el.stPose, POSE, 'pose', () => this.poseObj(), o => this.write({ pose: { state: this.animState, values: o } }, true));
    this.rows(this.el.stPortrait, PORTRAIT, 'portrait', () => this.portraitObj(), o => this.write({ portrait: o }, true));

    const cv = this.el.stCanvas;
    on(cv, 'contextmenu', e => e.preventDefault());
    on(cv, 'pointerdown', e => this.pointerDown(e));
    on(cv, 'pointermove', e => this.pointerMove(e));
    on(cv, 'pointerup', e => this.pointerUp(e));
    on(cv, 'pointercancel', e => this.pointerUp(e));
    on(cv, 'wheel', e => {
      if (!this.running || this.fpPreview) return;
      e.preventDefault();
      this.orbit.dist = clamp(this.orbit.dist * (e.deltaY < 0 ? .9 : 1.11), 1.2, 40);
    }, { passive: false });
    addEventListener('resize', () => { if (this.running) this.resize(); });
    this.setSub('transform');
  },

  chip(el, v) { if (!el) return; el.dataset.on = String(!!v); el.textContent = v ? 'вкл' : 'выкл'; },

  rows(host, fields, group, read, write) {
    if (!host) return;
    const sig = fields.map(f => f[0]).join(',');
    if (host.dataset.sig !== sig) {
      host.dataset.sig = sig;
      host.innerHTML = fields.map(([k, label, min, max, step, unit]) =>
        `<div class="stRow"><span>${label}</span><span class="stCtl">
          <input type="range" data-k="${k}" min="${min}" max="${max}" step="${step}">
          <input type="number" data-n="${k}" min="${min}" max="${max}" step="${step}">
          <b>${unit}</b></span></div>`).join('');
      host.querySelectorAll('[data-k]').forEach(inp => {
        const k = inp.dataset.k, live = group + ':' + k;
        const num = host.querySelector(`[data-n="${k}"]`);
        const grab = () => this._live.add(live);
        const rel = () => this._live.delete(live);
        inp.addEventListener('pointerdown', grab);
        inp.addEventListener('pointerup', rel);
        inp.addEventListener('pointercancel', rel);
        inp.addEventListener('blur', rel);
        inp.addEventListener('input', () => {
          if (this.locked) return;
          const o = read();
          o[k] = parseFloat(inp.value);
          if (num) num.value = o[k];
          write(o);
        });
      });
      host.querySelectorAll('[data-n]').forEach(inp => {
        const k = inp.dataset.n;
        const rng = host.querySelector(`[data-k="${k}"]`);
        inp.addEventListener('change', () => {
          if (this.locked) return;
          const f = fields.find(x => x[0] === k);
          const o = read();
          o[k] = clamp(parseFloat(inp.value) || 0, f[2], f[3]);
          inp.value = o[k];
          if (rng) rng.value = o[k];
          write(o);
        });
      });
    }
    this.syncRows(host, fields, group, read);
  },

  syncRows(host, fields, group, read) {
    if (!host) return;
    const o = read() || {};
    for (const [k] of fields) {
      const rng = host.querySelector(`[data-k="${k}"]`);
      const num = host.querySelector(`[data-n="${k}"]`);
      const v = o[k] == null ? 0 : o[k];
      const busy = this._live.has(group + ':' + k);
      if (rng) {
        if (!busy && document.activeElement !== rng) rng.value = v;
        rng.disabled = this.locked;
      }
      if (num) {
        if (!busy && document.activeElement !== num) num.value = v;
        num.disabled = this.locked;
      }
    }
  },

  current() {
    return this.entity ? assets.override(this.entity)
      : { yaw: 0, pitch: 0, roll: 0, scale: 1, ox: 0, oy: 0, oz: 0, ground: true, shadow: true, tint: '' };
  },
  poseObj() { return Object.assign(BLANK_POSE(), (this.current().poses || {})[this.animState] || {}); },
  anchorObj() { return this.entity ? assets.anchor(this.entity, this.anchorKind) : BLANK_ANCHOR(this.anchorKind); },
  portraitObj() { return this.entity ? assets.portrait(this.entity) : BLANK_PORTRAIT(); },
  anchorsFor(e) {
    if (!e) return [];
    const r = assets.roster();
    if (e.startsWith('monster_') || r.killers.some(k => k.model === e)) return ['carry'];
    if (e === 'survivor' || r.survivors.some(s => s.model === e)) return ['hook', 'lie'];
    return [];
  },
  tintFor(e) {
    const r = assets.roster();
    const s = r.survivors.find(x => x.model === e);
    return s ? s.tint : '';
  },

  setSub(sub) {
    this.sub = sub;
    if (this.el.stSubTabs) {
      this.el.stSubTabs.querySelectorAll('[data-sub]').forEach(b => b.classList.toggle('on', b.dataset.sub === sub));
    }
    for (const [k, id] of SUBS) if (this.el[id]) this.el[id].hidden = k !== sub;
    if (sub !== 'fp' && this.fpPreview) {
      this.fpPreview = false;
      this.chip(this.el.stFpPreview, false);
      this.updateViewmodel();
      if (this.inst) this.inst.root.visible = true;
    }
    if (sub === 'roster') this.paintRoster();
    if (sub === 'portrait') { this.syncPortrait(); this.renderPortrait(true); }
    this.updateAnchorScene();
    this.syncAll();
    if (this.gizmo) this.gizmo.visible = !this.fpPreview && this.gizmoMode !== 'off' && sub !== 'portrait' && sub !== 'roster';
    setTimeout(() => this.resize(), 20);
  },

  setLocked(v) {
    this.locked = !!v;
    if (this.el.stLock) this.el.stLock.hidden = !this.locked;
    text(this.el.stLockText, this.locked
      ? 'Правка закрыта. Войдите в панель (Ctrl+Alt+M или F9) с правом «Модели». Просмотр анимаций доступен.'
      : '');
    [this.el.stGround, this.el.stShadow, this.el.stTint, this.el.stReset, this.el.stRandom,
      this.el.stPreset, this.el.stSave, this.el.stSaveAll, this.el.stFpAuto, this.el.stRosterSave,
      this.el.stRosterAddS, this.el.stRosterAddK, this.el.stPortraitBg, this.el.stPortraitReset,
      this.el.stPortraitSave].forEach(b => { if (b) b.disabled = this.locked; });
    [this.el.stFpPresets, this.el.stAnchorPresets, this.el.stMap, this.el.stGizmo].forEach(host => {
      if (host) host.querySelectorAll('button,select').forEach(b => { b.disabled = this.locked; });
    });
    this.syncAll();
    this.syncPortrait();
  },

  async open() {
    try { if (!assets.manifest) await assets.fetchManifest(); } catch (e) { /* встроенные есть */ }
    this.paintList();
    if (!this.entity) this.entity = assets.list()[0] || 'survivor';
    this.start();
    await this.select(this.entity);
    this.setLocked(this.locked);
  },

  close() { this.stop(); },

  paintList() {
    if (!this.el.stList) return;
    const f = ((this.el.stFilter && this.el.stFilter.value) || '').toLowerCase();
    const list = assets.list().filter(k => !f || k.includes(f));
    const report = new Map(assets.report().map(r => [r.entity, r]));
    const roster = assets.roster();
    const roleOf = e => {
      if (roster.killers.some(k => k.model === e)) return 'убийца';
      if (roster.survivors.some(s => s.model === e)) return 'выживший';
      return '';
    };
    this.el.stList.innerHTML = list.map(k => {
      const r = report.get(k) || {};
      const role = roleOf(k);
      return `<button data-ent="${esc(k)}" class="${k === this.entity ? 'on' : ''}">
        <b>${esc(k)}</b>
        <i>${r.custom ? 'своя модель' : 'заглушка'}${role ? ' · ' + role : ''}${assets.overrides[k] ? ' •' : ''}</i>
      </button>`;
    }).join('') || '<div class="admEmpty">Ничего не найдено</div>';
  },

  start() {
    if (this.running) return;
    this.running = true;
    if (!this.renderer) this.buildScene();
    this.resize();
    cancelAnimationFrame(this.raf);
    let last = performance.now();
    const tick = now => {
      this.raf = requestAnimationFrame(tick);
      if (!this.running) return;
      const dt = Math.min(.08, (now - last) / 1000); last = now;
      if (this.spin && !this.drag && !this.gizmoDrag && !this.fpPreview) this.orbit.yaw += dt * .3;
      this.placeCamera();
      if (this.inst) {
        this.inst.update(dt);
        assets.applyPose(this.inst.root, this.entity, this.animState);
      }
      if (this.dummy && this.dummy.update) this.dummy.update(dt);
      if (this.vmInst) { this.vmInst.play(this.fpState, .12); this.vmInst.update(dt); }
      this.placeGizmo();
      this.tickAnim();
      this.renderer.render(this.scene, this.camera);
    };
    this.raf = requestAnimationFrame(tick);
  },

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf); this.raf = 0;
    this.drag = null; this.gizmoDrag = null; this._live.clear();
    if (this._prTimer) { clearTimeout(this._prTimer); this._prTimer = 0; }
  },

  buildScene() {
    const canvas = this.el.stCanvas;
    if (!canvas) return;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    this.renderer.outputEncoding = THREE.sRGBEncoding;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0a1013);
    this.scene.fog = new THREE.Fog(0x0a1013, 18, 52);
    this.camera = new THREE.PerspectiveCamera(46, 1, .04, 140);
    this.scene.add(this.camera);
    this.scene.add(new THREE.HemisphereLight(0x93aacd, 0x1a2018, .8));
    const key = new THREE.DirectionalLight(0xffe6c4, 2.5);
    key.position.set(4, 7, 5); key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    const sc = key.shadow.camera;
    sc.left = -6; sc.right = 6; sc.top = 6; sc.bottom = -6; sc.near = .5; sc.far = 26;
    key.shadow.bias = -.0006;
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x7fa3c9, 1.6); rim.position.set(-5, 3, -4); this.scene.add(rim);
    const fill = new THREE.DirectionalLight(0xc4453f, .5); fill.position.set(0, 2, -6); this.scene.add(fill);
    const ground = new THREE.Mesh(new THREE.CircleGeometry(16, 56),
      new THREE.MeshStandardMaterial({ color: 0x1d2a24, roughness: .95, metalness: .02 }));
    ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; this.scene.add(ground);
    this.gridHelper = new THREE.GridHelper(24, 24, 0x4e6355, 0x26332c);
    this.gridHelper.position.y = .005;
    this.gridHelper.material.transparent = true;
    this.gridHelper.material.opacity = .5;
    this.scene.add(this.gridHelper);
    const ring = new THREE.Mesh(new THREE.RingGeometry(.46, .5, 40),
      new THREE.MeshBasicMaterial({ color: 0xd99a3c, transparent: true, opacity: .5, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = .008; this.scene.add(ring);
    this.vm = new THREE.Group();
    this.vm.visible = false;
    this.camera.add(this.vm);
    this.gizmo = new THREE.Group();
    this.gizmo.renderOrder = 20;
    this.scene.add(this.gizmo);
    this.buildGizmo();
  },

  buildGizmo() {
    if (!this.gizmo) return;
    while (this.gizmo.children.length) {
      const c = this.gizmo.children[0];
      this.gizmo.remove(c);
      c.traverse(n => { if (n.isMesh) { n.geometry.dispose(); n.material.dispose(); } });
    }
    this.handles = [];
    if (this.gizmoMode === 'off') { this.gizmo.visible = false; return; }
    const mat = axis => new THREE.MeshBasicMaterial({
      color: AXIS_COLOR[axis], transparent: true, opacity: .95, depthTest: false, depthWrite: false });
    for (const axis of ['x', 'y', 'z']) {
      const g = new THREE.Group();
      const dir = AXIS[axis];
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      if (this.gizmoMode === 'rotate') {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(.82, .035, 8, 64), mat(axis));
        ring.quaternion.copy(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir));
        ring.userData = { axis, kind: 'rotate', base: AXIS_COLOR[axis] };
        ring.renderOrder = 21;
        g.add(ring); this.handles.push(ring);
      } else {
        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(.028, .028, .78, 8), mat(axis));
        shaft.position.copy(dir.clone().multiplyScalar(.39));
        shaft.quaternion.copy(q);
        shaft.userData = { axis, kind: this.gizmoMode, base: AXIS_COLOR[axis] };
        shaft.renderOrder = 21;
        g.add(shaft); this.handles.push(shaft);
        const tipGeo = this.gizmoMode === 'scale'
          ? new THREE.BoxGeometry(.13, .13, .13) : new THREE.ConeGeometry(.085, .22, 12);
        const tip = new THREE.Mesh(tipGeo, mat(axis));
        tip.position.copy(dir.clone().multiplyScalar(.9));
        tip.quaternion.copy(q);
        tip.userData = { axis, kind: this.gizmoMode, base: AXIS_COLOR[axis] };
        tip.renderOrder = 22;
        g.add(tip); this.handles.push(tip);
      }
      this.gizmo.add(g);
    }
    if (this.gizmoMode === 'scale') {
      const core = new THREE.Mesh(new THREE.BoxGeometry(.16, .16, .16),
        new THREE.MeshBasicMaterial({ color: 0xf0ead9, transparent: true, opacity: .95, depthTest: false }));
      core.userData = { axis: 'all', kind: 'scale', base: 0xf0ead9 };
      core.renderOrder = 22;
      this.gizmo.add(core); this.handles.push(core);
    }
    this.gizmo.visible = !this.fpPreview && this.sub !== 'portrait' && this.sub !== 'roster';
  },

  placeGizmo() {
    if (!this.gizmo || !this.inst || !this.gizmo.visible) return;
    const h = this.inst.root.userData.height || 1.8;
    this.gizmo.position.set(this.inst.root.position.x, this.inst.root.position.y + h * .5, this.inst.root.position.z);
    const d = this.camera.position.distanceTo(this.gizmo.position);
    this.gizmo.scale.setScalar(Math.max(.25, d * .17));
  },

  resize() {
    if (!this.renderer || !this.el.stCanvas) return;
    const r = this.el.stCanvas.parentElement.getBoundingClientRect();
    const w = Math.max(80, Math.floor(r.width)), h = Math.max(80, Math.floor(r.height));
    this.renderer.setSize(w, h, false);
    this.el.stCanvas.style.width = w + 'px';
    this.el.stCanvas.style.height = h + 'px';
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  },

  placeCamera() {
    if (!this.camera) return;
    const height = this.inst ? (this.inst.root.userData.height || 1.8) : 1.8;
    if (this.fpPreview) {
      this.camera.position.set(0, height * .92, 0);
      this.camera.rotation.set(0, 0, 0, 'YXZ');
      return;
    }
    const o = this.orbit;
    const t = this._tmp.set(0, height * .45, 0);
    this.camera.position.set(
      t.x + Math.sin(o.yaw) * Math.cos(o.pitch) * o.dist,
      t.y + Math.sin(o.pitch) * o.dist + .4,
      t.z + Math.cos(o.yaw) * Math.cos(o.pitch) * o.dist);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(t);
  },

  frameCamera() {
    const h = this.inst ? (this.inst.root.userData.height || 1.8) : 1.8;
    this.orbit.dist = clamp(h * 2.4 + 1.2, 1.6, 30);
  },

  ndcFrom(e) {
    const r = this.el.stCanvas.getBoundingClientRect();
    this._ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    return this._ndc;
  },

  pickHandle(e) {
    if (!this.gizmo || !this.gizmo.visible || !this.handles.length) return null;
    this._ray.setFromCamera(this.ndcFrom(e), this.camera);
    const hits = this._ray.intersectObjects(this.handles, false);
    return hits.length ? hits[0].object : null;
  },

  pointerDown(e) {
    if (this.fpPreview || !this.el.stCanvas) return;
    const handle = this.locked ? null : this.pickHandle(e);
    if (handle) {
      const axis = handle.userData.axis;
      const origin = this.gizmo.position.clone();
      const len = this.gizmo.scale.x;
      const dirW = axis === 'all' ? new THREE.Vector3(1, 1, 1).normalize() : AXIS[axis].clone();
      const p0 = origin.clone().project(this.camera);
      const p1 = origin.clone().addScaledVector(dirW, len).project(this.camera);
      const r = this.el.stCanvas.getBoundingClientRect();
      this.gizmoDrag = {
        axis, kind: handle.userData.kind, x: e.clientX, y: e.clientY,
        sx: (p1.x - p0.x) * r.width / 2, sy: -(p1.y - p0.y) * r.height / 2,
        len, start: this.gizmoValues(handle.userData.kind, axis),
      };
      try { this.el.stCanvas.setPointerCapture(e.pointerId); } catch (err) { /* ок */ }
      e.preventDefault();
      return;
    }
    this.drag = { x: e.clientX, y: e.clientY, yaw: this.orbit.yaw, pitch: this.orbit.pitch };
    try { this.el.stCanvas.setPointerCapture(e.pointerId); } catch (err) { /* ок */ }
    e.preventDefault();
  },

  gizmoValues(kind, axis) {
    const o = this.current();
    if (kind === 'move') return { x: o.ox, y: o.oy, z: o.oz }[axis] || 0;
    if (kind === 'rotate') return { x: o.pitch, y: o.yaw, z: o.roll }[axis] || 0;
    return o.scale == null ? 1 : o.scale;
  },

  pointerMove(e) {
    if (!this.running) return;
    if (this.gizmoDrag) {
      const g = this.gizmoDrag;
      const dx = e.clientX - g.x, dy = e.clientY - g.y;
      const len2 = g.sx * g.sx + g.sy * g.sy;
      const dot = dx * g.sx + dy * g.sy;
      let v;
      if (g.kind === 'move') v = g.start + (len2 > 1 ? dot / len2 * g.len : 0);
      else if (g.kind === 'rotate') v = g.start + (len2 > 1 ? dot / Math.sqrt(len2) * 1.1 : 0);
      else v = g.start + (len2 > 1 ? dot / Math.sqrt(len2) * .01 : 0);
      if (this.gizmoSnap) {
        if (g.kind === 'move') v = Math.round(v / .05) * .05;
        else if (g.kind === 'rotate') v = Math.round(v / 5) * 5;
        else v = Math.round(v / .05) * .05;
      }
      if (g.kind === 'move') {
        const patch = { base: {} };
        patch.base[{ x: 'ox', y: 'oy', z: 'oz' }[g.axis]] = clamp(+v.toFixed(3), -6, 6);
        this.write(patch, true);
      } else if (g.kind === 'rotate') {
        const patch = { base: {} };
        patch.base[{ x: 'pitch', y: 'yaw', z: 'roll' }[g.axis]] = clamp(+v.toFixed(1), -180, 180);
        this.write(patch, true);
      } else {
        this.write({ base: { scale: clamp(+v.toFixed(3), .1, 4) } }, true);
      }
      return;
    }
    if (this.drag) {
      this.orbit.yaw = this.drag.yaw - (e.clientX - this.drag.x) * .008;
      this.orbit.pitch = clamp(this.drag.pitch + (e.clientY - this.drag.y) * .006, -.5, 1.35);
      return;
    }
    const h = this.locked ? null : this.pickHandle(e);
    if (h !== this.hoverHandle) {
      if (this.hoverHandle) this.hoverHandle.material.color.setHex(this.hoverHandle.userData.base);
      this.hoverHandle = h;
      if (h) h.material.color.setHex(0xf6f1e4);
      if (this.el.stCanvas) this.el.stCanvas.style.cursor = h ? 'grab' : 'grab';
    }
  },

  pointerUp(e) {
    if (this.gizmoDrag) { this.gizmoDrag = null; this.notify(); }
    this.drag = null;
    if (this.el.stCanvas) { try { this.el.stCanvas.releasePointerCapture(e.pointerId); } catch (err) { /* ок */ } }
  },

  async select(entity) {
    if (!entity) return;
    this.entity = entity;
    text(this.el.stEntityName, entity);
    this.paintList();
    if (assets.manifest && assets.manifest.entities[entity]
      && assets.manifest.entities[entity].model && !assets.protos[entity]) {
      html(this.el.stInfo, '<div class="stLoad">Загружаю модель…</div>');
      try { await assets.loadEntity(entity); } catch (e) { /* заглушка */ }
    }
    const kinds = this.anchorsFor(entity);
    html(this.el.stAnchorKind, kinds.length
      ? kinds.map(k => `<option value="${k}">${ANCHOR_LABEL[k]}</option>`).join('')
      : '<option value="">нет якорей</option>');
    this.anchorKind = kinds.includes(this.anchorKind) ? this.anchorKind : (kinds[0] || 'carry');
    if (this.el.stAnchorKind) {
      this.el.stAnchorKind.value = this.anchorKind;
      this.el.stAnchorKind.disabled = !kinds.length || this.locked;
    }
    text(this.el.stAnchorNote, kinds.length
      ? (this.anchorKind === 'carry'
        ? 'Где монстр держит выжившего. Манекен считается той же формулой, что и в игре.'
        : 'Где тело выжившего относительно крюка или земли.')
      : 'У этой сущности нет якорей тела — они есть у монстров и странника.');
    this.paintAnchorPresets();
    if (!this.animState) this.animState = 'idle';
    this.rebuild();
    this.syncAll();
    this.syncPortrait();
    if (this.sub === 'portrait') this.renderPortrait(true);
    this.frameCamera();
    this.setLocked(this.locked);
  },

  rebuild() {
    if (!this.scene) return;
    const dispose = obj => {
      if (!obj) return;
      this.scene.remove(obj);
      obj.traverse(n => {
        if (n.isMesh && n.material) (Array.isArray(n.material) ? n.material : [n.material]).forEach(m => m.dispose());
      });
    };
    if (this.inst) { dispose(this.inst.root); this.inst = null; }
    this.inst = assets.spawn(this.entity, { state: this.animState, slot: 0, noCull: true });
    this.scene.add(this.inst.root);
    this.inst.setAutoIdle(false);
    this.inst.setLoop(this.animLoop);
    this.inst.setSpeed(this.animSpeed);
    this.inst.solo(this.animState);
    this.inst.setPaused(this.animPaused);
    this.inst.root.visible = !this.fpPreview;
    this.applyMaterials();
    this.paintAnims();
    this.paintMap();
    this.paintInfo();
    this.updateViewmodel();
    this.updateAnchorScene();
    this.buildGizmo();
  },

  applyMaterials() {
    const set = root => {
      if (!root) return;
      root.traverse(n => {
        if (!n.isMesh || !n.material) return;
        (Array.isArray(n.material) ? n.material : [n.material]).forEach(m => { m.wireframe = this.wire; m.needsUpdate = true; });
      });
    };
    set(this.inst && this.inst.root);
    set(this.dummy && this.dummy.root);
    set(this.hookProp && this.hookProp.root);
    set(this.vmInst && this.vmInst.root);
  },

  updateViewmodel() {
    if (!this.vm) return;
    if (this.vmInst) { this.vm.remove(this.vmInst.root); this.vmInst = null; }
    if (!this.fpPreview || !this.entity) { this.vm.visible = false; return; }
    this.vm.visible = true;
    this.vmInst = assets.spawn(this.entity, { state: this.fpState, slot: 0, noCull: true });
    this.vmInst.setAutoIdle(false);
    this.vmInst.setLoop(true);
    this.vmInst.solo(this.fpState);
    this.vm.add(this.vmInst.root);
    this.applyMaterials();
    this.placeViewmodel();
  },

  placeViewmodel() {
    if (!this.vmInst) return;
    const f = assets.fp(this.entity);
    this.vm.position.set(f.x, f.y, f.z);
    this.vm.rotation.set(f.pitch * Math.PI / 180, f.yaw * Math.PI / 180, f.roll * Math.PI / 180, 'YXZ');
    this.vm.scale.setScalar(f.scale);
  },

  updateAnchorScene() {
    if (!this.scene) return;
    if (this.dummy) { this.scene.remove(this.dummy.root); this.dummy = null; }
    if (this.hookProp) { this.scene.remove(this.hookProp.root); this.hookProp = null; }
    if (!this.inst) return;
    const kinds = this.anchorsFor(this.entity);
    const active = this.sub === 'anchor' && this.anchorPreview && kinds.length && !this.fpPreview;
    this.inst.root.visible = !this.fpPreview;
    if (!active) {
      this.inst.root.position.set(0, 0, 0);
      this.inst.root.rotation.set(0, 0, 0, 'YXZ');
      return;
    }
    const a = this.anchorObj();
    if (this.anchorKind === 'carry') {
      this.inst.root.rotation.set(0, Math.PI, 0, 'YXZ');
      this.inst.root.position.set(0, 0, 0);
      this.dummy = assets.spawn('survivor', { slot: 1, state: 'carried', noCull: true });
      this.dummy.setAutoIdle(false);
      this.dummy.setLoop(true);
      this.dummy.solo('carried');
      this.scene.add(this.dummy.root);
      const p = anchorPlacement('carry', 0, a);
      this.dummy.root.position.set(p.x, p.y, p.z);
      this.dummy.root.rotation.set(p.rx, p.ry, p.rz, 'YXZ');
    } else {
      const p = anchorPlacement(this.anchorKind, 0, a);
      this.inst.root.position.set(p.x, p.y, p.z);
      this.inst.root.rotation.set(p.rx, p.ry, p.rz, 'YXZ');
      if (this.anchorKind === 'hook') {
        this.hookProp = assets.spawn('hook', { noCull: true });
        this.scene.add(this.hookProp.root);
      }
    }
    this.applyMaterials();
  },

  paintAnchorPresets() {
    const set = ANCHOR_PRESETS[this.anchorKind] || {};
    html(this.el.stAnchorPresets, Object.keys(set).map(k => `<button data-ap="${esc(k)}">${esc(k)}</button>`).join('')
      || '<div class="admEmpty">Нет заготовок</div>');
    if (!this.el.stAnchorPresets) return;
    this.el.stAnchorPresets.querySelectorAll('[data-ap]').forEach(b => b.onclick = () => {
      if (this.locked) return;
      this.write({ anchor: { kind: this.anchorKind, values: Object.assign(BLANK_ANCHOR(this.anchorKind), set[b.dataset.ap]) } });
    });
    this.el.stAnchorPresets.querySelectorAll('button').forEach(b => { b.disabled = this.locked; });
  },

  paintAnims() {
    if (!this.el.stAnims) return;
    const states = (this.inst && this.inst.states) || [];
    const list = states.filter(s => !this.animFilter || s.includes(this.animFilter)
      || (this.inst.source(s) || '').toLowerCase().includes(this.animFilter));
    const dis = !states.length;
    [this.el.stAnimTime, this.el.stAnimPlay, this.el.stAnimLoop, this.el.stAnimBack, this.el.stAnimSpeed]
      .forEach(e => { if (e) e.disabled = dis; });
    if (dis) {
      this.el.stAnims.innerHTML = '<div class="admEmpty">У модели нет клипов — она статична.</div>';
      text(this.el.stAnimLabel, '—');
      text(this.el.stAnimSrc, '');
      return;
    }
    if (!states.includes(this.animState)) this.animState = states[0];
    const scroll = this.el.stAnims.scrollTop;
    this.el.stAnims.innerHTML = list.map(s =>
      `<button data-anim="${esc(s)}" class="${s === this.animState ? 'on' : ''}">
        <b>${esc(s)}</b><i>${esc(this.inst.source(s) || '—')}</i></button>`).join('')
      || '<div class="admEmpty">Ничего не найдено</div>';
    this.el.stAnims.scrollTop = scroll;
    this.el.stAnims.querySelectorAll('[data-anim]').forEach(b => b.onclick = () => this.playState(b.dataset.anim));
    text(this.el.stPoseState, this.animState);
  },

  playState(state) {
    this.animState = state;
    this.animPaused = false;
    text(this.el.stAnimPlay, 'пауза');
    this.chip(this.el.stAnimPlay, true);
    if (this.inst) {
      this.inst.solo(state);
      this.inst.setLoop(this.animLoop);
      this.inst.setSpeed(this.animSpeed);
      this.inst.setPaused(false);
      assets.applyPose(this.inst.root, this.entity, null);
      assets.applyPose(this.inst.root, this.entity, state);
    }
    if (this.el.stAnims) {
      this.el.stAnims.querySelectorAll('[data-anim]').forEach(x => x.classList.toggle('on', x.dataset.anim === state));
    }
    text(this.el.stPoseState, state);
    this.syncRows(this.el.stPose, POSE, 'pose', () => this.poseObj());
  },

  paintMap() {
    if (!this.el.stMap) return;
    const names = assets.clipNames(this.entity);
    const o = this.current();
    if (!names.length) {
      this.el.stMap.innerHTML = '<div class="admEmpty">Нет клипов для переназначения.</div>';
      return;
    }
    const groups = assets.stateGroups();
    this.el.stMap.innerHTML = groups.map(([title, states]) => {
      const rows = states.map(s => {
        const cur = (o.clips || {})[s] || '';
        const auto = this.inst && this.inst.has(s) ? this.inst.source(s) : '';
        return `<label class="stMapRow"><span>${esc(s)}</span>
          <select data-map="${esc(s)}"${this.locked ? ' disabled' : ''}>
            <option value="">авто${auto ? ' · ' + esc(auto) : ' · нет'}</option>
            ${names.map(n => `<option value="${esc(n)}"${n === cur ? ' selected' : ''}>${esc(n)}</option>`).join('')}
          </select></label>`;
      }).join('');
      return `<div class="stMapGroup"><span class="stMapTitle">${esc(title)}</span>${rows}</div>`;
    }).join('');
    this.el.stMap.querySelectorAll('[data-map]').forEach(sel => sel.onchange = () => {
      if (this.locked) return;
      const clips = Object.assign({}, this.current().clips);
      if (sel.value) clips[sel.dataset.map] = sel.value;
      else delete clips[sel.dataset.map];
      this.write({ clips });
      this.rebuild();
    });
  },

  tickAnim() {
    if (!this.inst || !this.inst.info) return;
    const i = this.inst.info();
    if (!i) { text(this.el.stAnimLabel, '—'); return; }
    text(this.el.stAnimLabel, `${i.requested} · ${i.time.toFixed(2)} / ${i.duration.toFixed(2)} с`);
    text(this.el.stAnimSrc, i.source || '');
    if (this.el.stAnimTime && !this.scrubbing && document.activeElement !== this.el.stAnimTime) {
      this.el.stAnimTime.value = i.frac;
    }
  },

  syncPortrait() {
    const p = this.portraitObj();
    if (this.el.stPortraitBg) {
      this.el.stPortraitBg.value = p.bg || 'forest';
      this.el.stPortraitBg.disabled = this.locked;
    }
    this.syncRows(this.el.stPortrait, PORTRAIT, 'portrait', () => this.portraitObj());
    [this.el.stPortraitReset, this.el.stPortraitSave].forEach(b => { if (b) b.disabled = this.locked; });
  },

  renderPortrait(force) {
    if (!this.entity || !this.el.stPortraitCanvas) return;
    if (this._prTimer && !force) return;
    if (this._prTimer) clearTimeout(this._prTimer);
    this._prTimer = setTimeout(() => {
      this._prTimer = 0;
      if (!this.running || this.sub !== 'portrait') return;
      portraits.invalidate(this.entity);
      portraits.preview(this.el.stPortraitCanvas, this.entity, this.tintFor(this.entity))
        .catch(() => {});
    }, force ? 0 : 140);
  },

  syncAll() {
    this.syncRows(this.el.stControls, TRANSFORM, 'base', () => this.current());
    this.syncRows(this.el.stFp, FP, 'fp', () => assets.fp(this.entity));
    this.syncRows(this.el.stAnchor, ANCHOR, 'anchor', () => this.anchorObj());
    this.syncRows(this.el.stPose, POSE, 'pose', () => this.poseObj());
    const o = this.current();
    this.chip(this.el.stGround, o.ground);
    this.chip(this.el.stShadow, o.shadow);
    this.chip(this.el.stWire, this.wire);
    this.chip(this.el.stSpin, this.spin);
    this.chip(this.el.stGrid, this.grid);
    this.chip(this.el.stFpPreview, this.fpPreview);
    this.chip(this.el.stAnchorPreview, this.anchorPreview);
    this.chip(this.el.stGizmoSnap, this.gizmoSnap);
    if (this.el.stTint && document.activeElement !== this.el.stTint) this.el.stTint.value = o.tint || '#ffffff';
    text(this.el.stPoseState, this.animState);
    text(this.el.stVpHud, this.fpPreview
      ? 'вид от первого лица · орбита отключена'
      : 'ЛКМ по стрелке — тащить · ЛКМ по фону — орбита · колесо — зум');
  },

  notify() {
    this._notifyAt = performance.now();
    if (this.onChange) this.onChange(this.entity);
  },

  write(patch, quiet) {
    if (!this.entity || this.locked) return;
    const o = assets.override(this.entity);
    if (patch.base) Object.assign(o, patch.base);
    if (patch.fp) o.fp = Object.assign({}, patch.fp);
    if (patch.clips) o.clips = Object.assign({}, patch.clips);
    if (patch.portrait) o.portrait = Object.assign({}, patch.portrait);
    if (patch.pose) {
      const p = Object.assign(BLANK_POSE(), patch.pose.values);
      const blank = BLANK_POSE();
      if (Object.keys(blank).every(k => Math.abs(p[k] - blank[k]) < 1e-6)) delete o.poses[patch.pose.state];
      else o.poses[patch.pose.state] = p;
    }
    if (patch.anchor) o[patch.anchor.kind] = Object.assign({}, patch.anchor.values);
    assets.setOverride(this.entity, o);
    if (this.inst) {
      assets.retransform(this.inst.root, this.entity);
      assets.applyPose(this.inst.root, this.entity, null);
      assets.applyPose(this.inst.root, this.entity, this.animState);
      this.applyMaterials();
    }
    this.placeViewmodel();
    this.updateAnchorScene();
    this.syncAll();
    this.paintInfo();
    if (patch.portrait) { this.syncPortrait(); this.renderPortrait(false); }
    const now = performance.now();
    if (!quiet || now - this._notifyAt > 260) this.notify();
  },

  toggle(key) {
    if (this.locked) return;
    this.write({ base: { [key]: !this.current()[key] } });
  },

  randomize() {
    if (this.locked) return;
    this.write({ base: {
      yaw: Math.round(Math.random() * 360 - 180),
      scale: +(0.6 + Math.random() * 1.4).toFixed(2),
      pitch: Math.round((Math.random() - .5) * 24),
      roll: Math.round((Math.random() - .5) * 24),
    } });
    if (this.onToast) this.onToast('Случайный трансформ применён', 'info');
  },

  preset() {
    if (this.locked) return;
    this.write({ base: { yaw: 180, pitch: 0, roll: 0, scale: 1, ox: 0, oy: 0, oz: 0, ground: true } });
    if (this.onToast) this.onToast('Развёрнуто на 180° и посажено на землю', 'good');
  },

  paintInfo() {
    if (!this.el.stInfo) return;
    if (!this.inst) { this.el.stInfo.innerHTML = ''; return; }
    const u = this.inst.root.userData;
    const r = assets.report().find(x => x.entity === this.entity) || {};
    const d = u.dims || { w: 0, h: 0, d: 0 };
    const raw = assets.raw(this.entity);
    this.el.stInfo.innerHTML =
      `<div><span>Источник</span><b>${r.custom ? 'своя' : 'заглушка'}</b></div>`
      + `<div><span>Формат</span><b>${r.format ? r.format.toUpperCase() : '—'}</b></div>`
      + `<div><span>Габарит</span><b>${d.w}×${d.h}×${d.d}</b></div>`
      + `<div><span>База</span><b>${DEFAULT_HEIGHT[this.entity] || 1.8} м</b></div>`
      + `<div><span>Клипов</span><b>${(this.inst.states || []).length}</b></div>`
      + `<div><span>Поз</span><b>${Object.keys(raw.poses || {}).length}</b></div>`
      + `<div><span>Портрет</span><b>${raw.portrait ? 'правлен' : 'авто'}</b></div>`
      + `<div><span>Якоря</span><b>${['carry', 'hook', 'lie'].filter(k => raw[k]).join(', ') || '—'}</b></div>`
      + (assets.overrides[this.entity] ? '<div class="wide ok">Есть браузерные правки</div>' : '');
  },

  paintRoster() {
    if (!this.rosterDraft) this.rosterDraft = JSON.parse(JSON.stringify(assets.roster()));
    const rowHtml = (c, killer, i) => `
      <div class="rsRow" data-kind="${killer ? 'killers' : 'survivors'}" data-i="${i}">
        <input data-f="id" value="${esc(c.id)}" placeholder="id" maxlength="24">
        <input data-f="name" value="${esc(c.name)}" placeholder="Имя" maxlength="28">
        <input data-f="model" value="${esc(c.model)}" placeholder="папка модели" maxlength="48">
        <input data-f="tint" type="color" value="${esc(c.tint || '#ffffff')}">
        ${killer ? `<select data-f="power">
          <option value="veil"${c.power === 'veil' ? ' selected' : ''}>пелена</option>
          <option value="traps"${c.power === 'traps' ? ' selected' : ''}>капканы</option>
          <option value="rush"${c.power === 'rush' ? ' selected' : ''}>налёт</option>
        </select>` : ''}
        <input data-f="desc" value="${esc(c.desc || '')}" placeholder="описание" maxlength="120">
        <button class="rsDel" data-del="1">×</button>
      </div>`;
    html(this.el.stRosterS, this.rosterDraft.survivors.map((c, i) => rowHtml(c, false, i)).join(''));
    html(this.el.stRosterK, this.rosterDraft.killers.map((c, i) => rowHtml(c, true, i)).join(''));
    const bind = host => {
      if (!host) return;
      host.querySelectorAll('.rsRow').forEach(row => {
        const kind = row.dataset.kind, i = +row.dataset.i;
        row.querySelectorAll('[data-f]').forEach(inp => inp.onchange = () => {
          this.rosterDraft[kind][i][inp.dataset.f] = inp.value;
        });
        const del = row.querySelector('[data-del]');
        if (del) del.onclick = () => { this.rosterDraft[kind].splice(i, 1); this.paintRoster(); };
      });
      host.querySelectorAll('input,select,button').forEach(e => { e.disabled = this.locked; });
    };
    bind(this.el.stRosterS); bind(this.el.stRosterK);
    text(this.el.stRosterNote, 'Каждая запись — персонаж в меню отсчёта. Модель берётся из assets/models/<папка>/. Портрет рисуется из той же модели.');
  },

  rosterAdd(kind) {
    if (this.locked) return;
    if (!this.rosterDraft) this.rosterDraft = JSON.parse(JSON.stringify(assets.roster()));
    const n = this.rosterDraft[kind].length + 1;
    this.rosterDraft[kind].push(kind === 'killers'
      ? { id: 'killer' + n, name: 'Новый убийца', model: 'monster_morok', power: 'veil', tint: '#ffffff', desc: '' }
      : { id: 'surv' + n, name: 'Новый странник', model: 'survivor', tint: '#4d6377', desc: '' });
    this.paintRoster();
  },

  async rosterSave() {
    if (this.locked) return;
    try {
      await assets.saveRoster(this.rosterDraft);
      this.rosterDraft = JSON.parse(JSON.stringify(assets.roster()));
      this.paintList();
      this.paintRoster();
      if (this.onToast) this.onToast('Ростер сохранён', 'good');
      this.notify();
    } catch (e) {
      if (this.onToast) this.onToast('Не сохранено: ' + e.message);
    }
  },

  exportJson() {
    const o = assets.override(this.entity);
    const payload = {
      height: DEFAULT_HEIGHT[this.entity] || 1.8,
      yaw: o.yaw, offset: [o.ox, o.oy, o.oz], ground: o.ground, castShadow: o.shadow,
      clips: o.clips,
      _browser: { pitch: o.pitch, roll: o.roll, scale: o.scale, tint: o.tint, poses: o.poses,
        fp: assets.fp(this.entity), portrait: assets.portrait(this.entity),
        carry: o.carry, hook: o.hook, lie: o.lie },
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = this.entity + '.entity.json';
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 400);
    if (this.onToast) this.onToast('JSON скачан', 'good');
  },

  async save() {
    try {
      await assets.pushOverride(this.entity, assets.raw(this.entity));
      this.paintList(); this.paintInfo();
      if (this.onToast) this.onToast('Сохранено на сервере', 'good');
      this.notify();
    } catch (e) {
      if (this.onToast) this.onToast('Не сохранено: ' + e.message);
    }
  },

  async saveAll() {
    try {
      for (const k of Object.keys(assets.overrides)) await assets.pushOverride(k, assets.overrides[k]);
      if (this.onToast) this.onToast('Все правки сохранены', 'good');
      this.notify();
    } catch (e) {
      if (this.onToast) this.onToast('Не сохранено: ' + e.message);
    }
  },
};