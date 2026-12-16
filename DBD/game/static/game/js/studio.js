// game/static/game/js/studio.js
// Ателье: трансформ тела, просмотр анимаций без наложения, переназначение
// клипов, поправки поз, вид от первого лица и якоря тела (переноска/крюк/лежит).
// Ползунки строятся один раз; во время перетаскивания значение не перезатирается.
import {
  assets, BLANK_POSE, BLANK_ANCHOR, AUTO_FP, GAME_STATES, DEFAULT_HEIGHT, anchorPlacement,
} from './assets.js';

const THREE = window.THREE;
const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const TRANSFORM = [
  ['yaw', 'Поворот Y', -180, 180, 1, '°'],
  ['pitch', 'Наклон X', -180, 180, 1, '°'],
  ['roll', 'Крен Z', -180, 180, 1, '°'],
  ['scale', 'Размер', .1, 4, .01, '×'],
  ['ox', 'Сдвиг X', -6, 6, .05, 'м'],
  ['oy', 'Сдвиг Y', -6, 6, .05, 'м'],
  ['oz', 'Сдвиг Z', -6, 6, .05, 'м'],
];
const FP = [
  ['x', 'Вправо', -2, 2, .01, 'м'],
  ['y', 'Вверх', -6, 2, .01, 'м'],
  ['z', 'Вперёд', -2, 2, .01, 'м'],
  ['pitch', 'Наклон', -90, 90, 1, '°'],
  ['yaw', 'Поворот', -180, 180, 1, '°'],
  ['roll', 'Крен', -90, 90, 1, '°'],
  ['scale', 'Размер', .1, 3, .01, '×'],
  ['spread', 'Развод рук', 0, 2.5, .01, '×'],
  ['bob', 'Тряска хода', 0, 3, .05, '×'],
  ['sway', 'Инерция мыши', 0, 3, .05, '×'],
  ['punch', 'Отдача удара', 0, 3, .05, '×'],
];
const ANCHOR = [
  ['ox', 'Вправо', -2.5, 2.5, .01, 'м'],
  ['oy', 'Высота', -2, 4, .01, 'м'],
  ['oz', 'Вперёд', -2.5, 2.5, .01, 'м'],
  ['pitch', 'Наклон тела', -180, 180, 1, '°'],
  ['yaw', 'Разворот', -180, 180, 1, '°'],
  ['roll', 'Крен тела', -180, 180, 1, '°'],
];
const POSE = [
  ['ox', 'Сдвиг X', -3, 3, .01, 'м'],
  ['oy', 'Сдвиг Y', -3, 3, .01, 'м'],
  ['oz', 'Сдвиг Z', -3, 3, .01, 'м'],
  ['pitch', 'Наклон', -180, 180, 1, '°'],
  ['yaw', 'Поворот', -180, 180, 1, '°'],
  ['roll', 'Крен', -180, 180, 1, '°'],
  ['scale', 'Размер', .3, 2, .01, '×'],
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
const FP_STATES = ['idle', 'walk', 'run', 'attack', 'power'];

export const studio = {
  el: {}, entity: null, renderer: null, scene: null, camera: null,
  inst: null, dummy: null, hookProp: null, vm: null, vmInst: null,
  raf: 0, running: false, orbit: { yaw: .7, pitch: .3, dist: 6 }, drag: null,
  wire: false, spin: true, grid: true, locked: true, sub: 'transform',
  animState: 'idle', animSpeed: 1, animLoop: true, animPaused: false, scrubbing: false,
  fpPreview: false, fpState: 'walk', anchorKind: 'carry', anchorPreview: true, animFilter: '',
  onChange: null, onToast: null, _notifyAt: 0, _live: new Set(), _tmp: new THREE.Vector3(),

  init() {
    const ids = ['stModel', 'stFilter', 'stCanvas', 'stControls', 'stInfo', 'stReset',
      'stRandom', 'stExport', 'stSave', 'stSaveAll', 'stGround', 'stShadow', 'stTint',
      'stWire', 'stSpin', 'stGrid', 'stHeight', 'stPreset', 'stLock', 'stLockText',
      'stAnims', 'stAnimFilter', 'stAnimPlay', 'stAnimLoop', 'stAnimSpeed', 'stAnimSpeedVal',
      'stAnimTime', 'stAnimLabel', 'stAnimBack', 'stMap', 'stPose', 'stPoseState',
      'stFp', 'stFpPreview', 'stFpPresets', 'stFpState', 'stFpAuto',
      'stAnchorKind', 'stAnchor', 'stAnchorPreview', 'stAnchorPresets', 'stAnchorNote',
      'stSubTabs', 'stSubTransform', 'stSubAnim', 'stSubFp', 'stSubAnchor', 'stAnimSrc'];
    for (const id of ids) this.el[id] = $(id);

    this.el.stFilter.oninput = () => this.paintModels();
    this.el.stModel.onchange = () => this.select(this.el.stModel.value);
    this.el.stReset.onclick = () => this.write({ base: { yaw: 0, pitch: 0, roll: 0, scale: 1, ox: 0, oy: 0, oz: 0, ground: true, shadow: true, tint: '' } });
    this.el.stRandom.onclick = () => this.randomize();
    this.el.stExport.onclick = () => this.exportJson();
    this.el.stSave.onclick = () => this.save();
    this.el.stSaveAll.onclick = () => this.saveAll();
    this.el.stGround.onclick = () => this.toggle('ground');
    this.el.stShadow.onclick = () => this.toggle('shadow');
    this.el.stWire.onclick = () => { this.wire = !this.wire; this.chip(this.el.stWire, this.wire); this.applyMaterials(); };
    this.el.stSpin.onclick = () => { this.spin = !this.spin; this.chip(this.el.stSpin, this.spin); };
    this.el.stGrid.onclick = () => {
      this.grid = !this.grid; this.chip(this.el.stGrid, this.grid);
      if (this.gridHelper) this.gridHelper.visible = this.grid;
    };
    this.el.stTint.oninput = () => this.write({ base: { tint: this.el.stTint.value } });
    this.el.stHeight.onclick = () => this.frameCamera();
    this.el.stPreset.onclick = () => this.preset();
    this.el.stSubTabs.onclick = e => { const b = e.target.closest('[data-sub]'); if (b) this.setSub(b.dataset.sub); };

    this.el.stAnimFilter.oninput = () => { this.animFilter = this.el.stAnimFilter.value.toLowerCase(); this.paintAnims(); };
    this.el.stAnimPlay.onclick = () => {
      this.animPaused = !this.animPaused;
      if (this.inst) this.inst.setPaused(this.animPaused);
      this.el.stAnimPlay.textContent = this.animPaused ? 'играть' : 'пауза';
      this.chip(this.el.stAnimPlay, !this.animPaused);
    };
    this.el.stAnimLoop.onclick = () => {
      this.animLoop = !this.animLoop;
      if (this.inst) this.inst.setLoop(this.animLoop);
      this.chip(this.el.stAnimLoop, this.animLoop);
    };
    this.el.stAnimBack.onclick = () => { if (this.inst) this.inst.seek(0); };
    this.el.stAnimSpeed.oninput = () => {
      this.animSpeed = parseFloat(this.el.stAnimSpeed.value);
      this.el.stAnimSpeedVal.textContent = this.animSpeed.toFixed(2) + '×';
      if (this.inst) this.inst.setSpeed(this.animSpeed);
    };
    const scrub = this.el.stAnimTime;
    const on = () => { this.scrubbing = true; };
    const off = () => { this.scrubbing = false; };
    scrub.addEventListener('pointerdown', on);
    scrub.addEventListener('pointerup', off);
    scrub.addEventListener('pointercancel', off);
    scrub.addEventListener('blur', off);
    scrub.oninput = () => {
      if (!this.inst) return;
      this.inst.seek(parseFloat(scrub.value));
      this.inst.setPaused(true);
      this.animPaused = true;
      this.el.stAnimPlay.textContent = 'играть';
      this.chip(this.el.stAnimPlay, false);
    };

    this.el.stFpPreview.onclick = () => {
      this.fpPreview = !this.fpPreview;
      this.chip(this.el.stFpPreview, this.fpPreview);
      this.updateViewmodel();
      this.updateAnchorScene();
      if (this.inst) this.inst.root.visible = !this.fpPreview;
    };
    this.el.stFpState.innerHTML = FP_STATES.map(s => `<option value="${s}">${s}</option>`).join('');
    this.el.stFpState.value = this.fpState;
    this.el.stFpState.onchange = () => {
      this.fpState = this.el.stFpState.value;
      if (this.vmInst) { this.vmInst.solo(this.fpState); this.vmInst.setLoop(true); }
    };
    this.el.stFpAuto.onclick = () => this.write({ fp: AUTO_FP(assets.height(this.entity)) });
    this.el.stFpPresets.innerHTML = Object.keys(FP_PRESETS).map(k => `<button data-fpp="${k}">${k}</button>`).join('');
    this.el.stFpPresets.querySelectorAll('[data-fpp]').forEach(b => b.onclick = () => {
      if (this.locked) return;
      const p = FP_PRESETS[b.dataset.fpp];
      const auto = AUTO_FP(assets.height(this.entity));
      this.write({ fp: p ? Object.assign({}, auto, p) : auto });
    });

    this.el.stAnchorKind.onchange = () => {
      this.anchorKind = this.el.stAnchorKind.value;
      this.paintAnchorPresets();
      this.syncRows(this.el.stAnchor, ANCHOR, 'anchor', () => this.anchorObj());
      this.updateAnchorScene();
      this.paintInfo();
    };
    this.el.stAnchorPreview.onclick = () => {
      this.anchorPreview = !this.anchorPreview;
      this.chip(this.el.stAnchorPreview, this.anchorPreview);
      this.updateAnchorScene();
    };

    this.rows(this.el.stControls, TRANSFORM, 'base', () => this.current(), o => this.write({ base: o }, true));
    this.rows(this.el.stFp, FP, 'fp', () => assets.fp(this.entity), o => this.write({ fp: o }, true));
    this.rows(this.el.stAnchor, ANCHOR, 'anchor', () => this.anchorObj(), o => this.write({ anchor: { kind: this.anchorKind, values: o } }, true));
    this.rows(this.el.stPose, POSE, 'pose', () => this.poseObj(), o => this.write({ pose: { state: this.animState, values: o } }, true));

    const cv = this.el.stCanvas;
    cv.addEventListener('contextmenu', e => e.preventDefault());
    cv.addEventListener('pointerdown', e => {
      if (this.fpPreview) return;
      this.drag = { x: e.clientX, y: e.clientY, yaw: this.orbit.yaw, pitch: this.orbit.pitch };
      try { cv.setPointerCapture(e.pointerId); } catch (err) { /* не критично */ }
      e.preventDefault();
    });
    cv.addEventListener('pointermove', e => {
      if (!this.drag || !this.running) return;
      this.orbit.yaw = this.drag.yaw - (e.clientX - this.drag.x) * .008;
      this.orbit.pitch = clamp(this.drag.pitch + (e.clientY - this.drag.y) * .006, -.5, 1.35);
    });
    const drop = e => {
      if (this.drag) { try { cv.releasePointerCapture(e.pointerId); } catch (err) { /* ок */ } }
      this.drag = null;
    };
    cv.addEventListener('pointerup', drop);
    cv.addEventListener('pointercancel', drop);
    cv.addEventListener('wheel', e => {
      if (!this.running || this.fpPreview) return;
      e.preventDefault();
      this.orbit.dist = clamp(this.orbit.dist * (e.deltaY < 0 ? .9 : 1.11), 1.2, 40);
    }, { passive: false });
    addEventListener('resize', () => { if (this.running) this.resize(); });
    this.setSub('transform');
  },

  chip(el, on) { if (!el) return; el.dataset.on = String(!!on); el.textContent = on ? 'вкл' : 'выкл'; },

  rows(host, fields, group, read, write) {
    const sig = fields.map(f => f[0]).join(',');
    if (host.dataset.sig !== sig) {
      host.dataset.sig = sig;
      host.innerHTML = fields.map(([k, label, min, max, step, unit]) =>
        `<div class="stRow"><span>${label}</span><span class="stCtl">
          <input type="range" data-k="${k}" min="${min}" max="${max}" step="${step}">
          <input type="number" data-n="${k}" min="${min}" max="${max}" step="${step}">
          <b>${unit}</b></span></div>`).join('');
      host.querySelectorAll('[data-k]').forEach(inp => {
        const k = inp.dataset.k;
        const live = group + ':' + k;
        const num = host.querySelector(`[data-n="${k}"]`);
        const grab = () => this._live.add(live);
        const release = () => this._live.delete(live);
        inp.addEventListener('pointerdown', grab);
        inp.addEventListener('pointerup', release);
        inp.addEventListener('pointercancel', release);
        inp.addEventListener('blur', release);
        inp.addEventListener('keydown', grab);
        inp.addEventListener('keyup', release);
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

  current() { return this.entity ? assets.override(this.entity) : { yaw: 0, pitch: 0, roll: 0, scale: 1, ox: 0, oy: 0, oz: 0, ground: true, shadow: true, tint: '' }; },
  poseObj() { return Object.assign(BLANK_POSE(), (this.current().poses || {})[this.animState] || {}); },
  anchorObj() { return this.entity ? assets.anchor(this.entity, this.anchorKind) : BLANK_ANCHOR(this.anchorKind); },
  anchorsFor(entity) {
    if (!entity) return [];
    if (entity.startsWith('monster_')) return ['carry'];
    if (entity === 'survivor') return ['hook', 'lie'];
    return [];
  },

  setSub(sub) {
    this.sub = sub;
    this.el.stSubTabs.querySelectorAll('[data-sub]').forEach(b => b.classList.toggle('on', b.dataset.sub === sub));
    for (const [k, id] of [['transform', 'stSubTransform'], ['anim', 'stSubAnim'], ['fp', 'stSubFp'], ['anchor', 'stSubAnchor']]) {
      this.el[id].hidden = k !== sub;
    }
    if (sub !== 'fp' && this.fpPreview) {
      this.fpPreview = false;
      this.chip(this.el.stFpPreview, false);
      this.updateViewmodel();
      if (this.inst) this.inst.root.visible = true;
    }
    this.updateAnchorScene();
    this.syncAll();
    setTimeout(() => this.resize(), 20);
  },

  setLocked(v) {
    this.locked = !!v;
    this.el.stLock.hidden = !this.locked;
    this.el.stLockText.textContent = this.locked
      ? 'Правка закрыта. Войдите в панель (Ctrl+Alt+M или F9) с правом «Модели». Просмотр анимаций доступен.'
      : '';
    [this.el.stGround, this.el.stShadow, this.el.stTint, this.el.stReset, this.el.stRandom,
      this.el.stPreset, this.el.stSave, this.el.stSaveAll, this.el.stFpAuto].forEach(b => { if (b) b.disabled = this.locked; });
    this.el.stFpPresets.querySelectorAll('button').forEach(b => { b.disabled = this.locked; });
    this.el.stAnchorPresets.querySelectorAll('button').forEach(b => { b.disabled = this.locked; });
    this.el.stMap.querySelectorAll('select').forEach(s => { s.disabled = this.locked; });
    this.syncAll();
  },

  async open() {
    try { if (!assets.manifest) await assets.fetchManifest(); } catch (e) { /* встроенные есть */ }
    this.paintModels();
    if (!this.entity) this.entity = assets.list()[0] || 'survivor';
    this.el.stModel.value = this.entity;
    this.start();
    await this.select(this.entity);
    this.setLocked(this.locked);
  },

  close() { this.stop(); },

  paintModels() {
    const f = (this.el.stFilter.value || '').toLowerCase();
    const list = assets.list().filter(k => !f || k.includes(f));
    const report = new Map(assets.report().map(r => [r.entity, r]));
    this.el.stModel.innerHTML = list.map(k => {
      const r = report.get(k);
      return `<option value="${k}"${k === this.entity ? ' selected' : ''}>${k}${r && r.custom ? ' · своя' : ''}${assets.overrides[k] ? ' •' : ''}</option>`;
    }).join('');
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
      if (this.spin && !this.drag && !this.fpPreview) this.orbit.yaw += dt * .35;
      this.placeCamera();
      if (this.inst) {
        this.inst.update(dt);
        assets.applyPose(this.inst.root, this.entity, this.animState);
      }
      if (this.dummy && this.dummy.update) this.dummy.update(dt);
      if (this.vmInst) { this.vmInst.play(this.fpState); this.vmInst.update(dt); }
      this.tickAnim();
      this.renderer.render(this.scene, this.camera);
    };
    this.raf = requestAnimationFrame(tick);
  },

  stop() { this.running = false; cancelAnimationFrame(this.raf); this.raf = 0; this.drag = null; this._live.clear(); },

  buildScene() {
    this.renderer = new THREE.WebGLRenderer({ canvas: this.el.stCanvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    this.renderer.outputEncoding = THREE.sRGBEncoding;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0a1013);
    this.scene.fog = new THREE.Fog(0x0a1013, 16, 46);
    this.camera = new THREE.PerspectiveCamera(48, 1, .04, 120);
    this.scene.add(this.camera);
    this.scene.add(new THREE.HemisphereLight(0x93aacd, 0x1a2018, .8));
    const key = new THREE.DirectionalLight(0xffe6c4, 2.4);
    key.position.set(4, 7, 5); key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    const sc = key.shadow.camera;
    sc.left = -6; sc.right = 6; sc.top = 6; sc.bottom = -6; sc.near = .5; sc.far = 24;
    key.shadow.bias = -.0006;
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x7fa3c9, 1.5); rim.position.set(-5, 3, -4); this.scene.add(rim);
    const fill = new THREE.DirectionalLight(0x8fd14f, .35); fill.position.set(0, 2, -6); this.scene.add(fill);
    const ground = new THREE.Mesh(new THREE.CircleGeometry(14, 48),
      new THREE.MeshStandardMaterial({ color: 0x1d2a24, roughness: .95, metalness: .02 }));
    ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; this.scene.add(ground);
    this.gridHelper = new THREE.GridHelper(20, 20, 0x4e6355, 0x26332c);
    this.gridHelper.position.y = .005;
    this.gridHelper.material.transparent = true;
    this.gridHelper.material.opacity = .5;
    this.scene.add(this.gridHelper);
    const ring = new THREE.Mesh(new THREE.RingGeometry(.46, .5, 40),
      new THREE.MeshBasicMaterial({ color: 0xd99a3c, transparent: true, opacity: .55, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = .008; this.scene.add(ring);
    this.vm = new THREE.Group();
    this.vm.visible = false;
    this.camera.add(this.vm);
  },

  resize() {
    if (!this.renderer) return;
    const r = this.el.stCanvas.parentElement.getBoundingClientRect();
    const w = Math.max(80, Math.floor(r.width)), h = Math.max(80, Math.floor(r.height));
    this.renderer.setSize(w, h, false);
    this.el.stCanvas.style.width = w + 'px';
    this.el.stCanvas.style.height = h + 'px';
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  },

  placeCamera() {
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

  async select(entity) {
    if (!entity) return;
    this.entity = entity;
    this.el.stModel.value = entity;
    if (assets.manifest && assets.manifest.entities[entity] && assets.manifest.entities[entity].model && !assets.protos[entity]) {
      this.el.stInfo.innerHTML = '<div class="stLoad">Загружаю модель…</div>';
      try { await assets.loadEntity(entity); } catch (e) { /* заглушка */ }
    }
    const kinds = this.anchorsFor(entity);
    this.el.stAnchorKind.innerHTML = kinds.length
      ? kinds.map(k => `<option value="${k}">${ANCHOR_LABEL[k]}</option>`).join('')
      : '<option value="">нет якорей</option>';
    this.anchorKind = kinds.includes(this.anchorKind) ? this.anchorKind : (kinds[0] || 'carry');
    this.el.stAnchorKind.value = this.anchorKind;
    this.el.stAnchorKind.disabled = !kinds.length || this.locked;
    this.el.stAnchorNote.textContent = kinds.length
      ? (this.anchorKind === 'carry'
        ? 'Где монстр держит выжившего. Манекен в превью — тот же расчёт, что в игре.'
        : 'Где тело выжившего относительно крюка / земли.')
      : 'У этой сущности нет якорей тела — они есть у монстров и странника.';
    this.paintAnchorPresets();
    if (!this.animState) this.animState = 'idle';
    this.rebuild();
    this.syncAll();
    this.frameCamera();
    this.setLocked(this.locked);
  },

  rebuild() {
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
      // Эмулируем игровой yaw=0: враппер монстра повёрнут на π, как в игре.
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
    this.el.stAnchorPresets.innerHTML = Object.keys(set).map(k => `<button data-ap="${esc(k)}">${esc(k)}</button>`).join('')
      || '<div class="admEmpty">Нет заготовок</div>';
    this.el.stAnchorPresets.querySelectorAll('[data-ap]').forEach(b => b.onclick = () => {
      if (this.locked) return;
      this.write({ anchor: { kind: this.anchorKind, values: Object.assign(BLANK_ANCHOR(this.anchorKind), set[b.dataset.ap]) } });
    });
  },

  paintAnims() {
    const states = (this.inst && this.inst.states) || [];
    const list = states.filter(s => !this.animFilter || s.includes(this.animFilter)
      || (this.inst.source(s) || '').toLowerCase().includes(this.animFilter));
    const dis = !states.length;
    [this.el.stAnimTime, this.el.stAnimPlay, this.el.stAnimLoop, this.el.stAnimBack, this.el.stAnimSpeed]
      .forEach(e => { if (e) e.disabled = dis; });
    if (dis) {
      this.el.stAnims.innerHTML = '<div class="admEmpty">У модели нет клипов — она статична.</div>';
      this.el.stAnimLabel.textContent = '—';
      this.el.stAnimSrc.textContent = '';
      return;
    }
    if (!states.includes(this.animState)) this.animState = states[0];
    this.el.stAnims.innerHTML = list.map(s =>
      `<button data-anim="${esc(s)}" class="${s === this.animState ? 'on' : ''}">
        <b>${esc(s)}</b><i>${esc(this.inst.source(s) || '—')}</i></button>`).join('')
      || '<div class="admEmpty">Ничего не найдено</div>';
    this.el.stAnims.querySelectorAll('[data-anim]').forEach(b => b.onclick = () => this.playState(b.dataset.anim));
    this.el.stPoseState.textContent = this.animState;
  },

  playState(state) {
    this.animState = state;
    this.animPaused = false;
    this.el.stAnimPlay.textContent = 'пауза';
    this.chip(this.el.stAnimPlay, true);
    if (this.inst) {
      this.inst.solo(state);
      this.inst.setLoop(this.animLoop);
      this.inst.setSpeed(this.animSpeed);
      this.inst.setPaused(false);
      assets.applyPose(this.inst.root, this.entity, null);
      assets.applyPose(this.inst.root, this.entity, state);
    }
    this.el.stAnims.querySelectorAll('[data-anim]').forEach(x => x.classList.toggle('on', x.dataset.anim === state));
    this.el.stPoseState.textContent = state;
    this.syncRows(this.el.stPose, POSE, 'pose', () => this.poseObj());
  },

  paintMap() {
    const names = assets.clipNames(this.entity);
    const o = this.current();
    const monster = this.entity && this.entity.startsWith('monster_');
    const states = GAME_STATES.filter(s => monster ? true : !['attack', 'lunge', 'power', 'carry'].includes(s));
    if (!names.length) {
      this.el.stMap.innerHTML = '<div class="admEmpty">Нет клипов для переназначения.</div>';
      return;
    }
    this.el.stMap.innerHTML = states.map(s => {
      const cur = (o.clips || {})[s] || '';
      const auto = this.inst && this.inst.has(s) ? this.inst.source(s) : '';
      return `<label class="stMapRow"><span>${s}</span>
        <select data-map="${s}"${this.locked ? ' disabled' : ''}>
          <option value="">авто${auto ? ' · ' + esc(auto) : ' · нет'}</option>
          ${names.map(n => `<option value="${esc(n)}"${n === cur ? ' selected' : ''}>${esc(n)}</option>`).join('')}
        </select></label>`;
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
    if (!i) { this.el.stAnimLabel.textContent = '—'; return; }
    this.el.stAnimLabel.textContent = `${i.requested} · ${i.time.toFixed(2)} / ${i.duration.toFixed(2)} с`;
    this.el.stAnimSrc.textContent = i.source || '';
    if (!this.scrubbing && document.activeElement !== this.el.stAnimTime) this.el.stAnimTime.value = i.frac;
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
    if (document.activeElement !== this.el.stTint) this.el.stTint.value = o.tint || '#ffffff';
    this.el.stPoseState.textContent = this.animState;
  },

  write(patch, quiet) {
    if (!this.entity || this.locked) return;
    const o = assets.override(this.entity);
    if (patch.base) Object.assign(o, patch.base);
    if (patch.fp) o.fp = Object.assign({}, patch.fp);
    if (patch.clips) o.clips = Object.assign({}, patch.clips);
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
    const now = performance.now();
    if (!quiet || now - this._notifyAt > 260) {
      this._notifyAt = now;
      if (this.onChange) this.onChange(this.entity);
    }
  },

  toggle(key) {
    if (this.locked) return;
    this.write({ base: { [key]: !this.current()[key] } });
  },

  randomize() {
    if (this.locked) return;
    this.write({
      base: {
        yaw: Math.round(Math.random() * 360 - 180),
        scale: +(0.6 + Math.random() * 1.4).toFixed(2),
        pitch: Math.round((Math.random() - .5) * 24),
        roll: Math.round((Math.random() - .5) * 24),
      },
    });
    if (this.onToast) this.onToast('Случайный трансформ применён', 'info');
  },

  preset() {
    if (this.locked) return;
    this.write({ base: { yaw: 180, pitch: 0, roll: 0, scale: 1, ox: 0, oy: 0, oz: 0, ground: true } });
    if (this.onToast) this.onToast('Развёрнуто на 180° и посажено на землю', 'good');
  },

  paintInfo() {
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
      + `<div><span>Якоря</span><b>${['carry', 'hook', 'lie'].filter(k => raw[k]).join(', ') || '—'}</b></div>`
      + `<div><span>Вид от 1-го</span><b>${raw.fp ? 'правлен' : 'авто'}</b></div>`
      + (assets.overrides[this.entity] ? '<div class="wide ok">Есть браузерные правки</div>' : '');
  },

  exportJson() {
    const o = assets.override(this.entity);
    const payload = {
      height: DEFAULT_HEIGHT[this.entity] || 1.8,
      yaw: o.yaw, offset: [o.ox, o.oy, o.oz], ground: o.ground, castShadow: o.shadow,
      clips: o.clips,
      _browser: { pitch: o.pitch, roll: o.roll, scale: o.scale, tint: o.tint,
        poses: o.poses, fp: assets.fp(this.entity), carry: o.carry, hook: o.hook, lie: o.lie },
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
      this.paintModels(); this.paintInfo();
      if (this.onToast) this.onToast('Сохранено на сервере', 'good');
      if (this.onChange) this.onChange(this.entity);
    } catch (e) {
      if (this.onToast) this.onToast('Не сохранено: ' + e.message);
    }
  },

  async saveAll() {
    try {
      for (const k of Object.keys(assets.overrides)) await assets.pushOverride(k, assets.overrides[k]);
      if (this.onToast) this.onToast('Все правки сохранены', 'good');
      if (this.onChange) this.onChange(null);
    } catch (e) {
      if (this.onToast) this.onToast('Не сохранено: ' + e.message);
    }
  },
};