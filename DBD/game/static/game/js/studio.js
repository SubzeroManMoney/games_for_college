// game/static/game/js/studio.js
// Браузер моделей с живым редактором трансформов: поворот, размер, сдвиг,
// посадка на землю, тени, оттенок. Правки видны сразу и сохраняются на сервер.
import { assets, BLANK_OVERRIDE, DEFAULT_HEIGHT } from './assets.js';

const THREE = window.THREE;
const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

const FIELDS = [
  ['yaw', 'Поворот Y', -180, 180, 1, '°'],
  ['pitch', 'Наклон X', -180, 180, 1, '°'],
  ['roll', 'Крен Z', -180, 180, 1, '°'],
  ['scale', 'Размер', .1, 4, .01, '×'],
  ['ox', 'Сдвиг X', -6, 6, .05, 'м'],
  ['oy', 'Сдвиг Y', -6, 6, .05, 'м'],
  ['oz', 'Сдвиг Z', -6, 6, .05, 'м'],
];

export const studio = {
  el: {}, entity: null, renderer: null, scene: null, camera: null, inst: null,
  raf: 0, running: false, orbit: { yaw: .7, pitch: .32, dist: 6 }, drag: null,
  wire: false, spin: true, grid: true, onChange: null, onToast: null,
  _tmp: new THREE.Vector3(),

  init() {
    const ids = ['stModel', 'stFilter', 'stCanvas', 'stControls', 'stInfo', 'stReset',
      'stRandom', 'stExport', 'stSave', 'stSaveAll', 'stGround', 'stShadow', 'stTint',
      'stWire', 'stSpin', 'stGrid', 'stHeight', 'stPreset'];
    for (const id of ids) this.el[id] = $(id);
    this.el.stFilter.oninput = () => this.paintModels();
    this.el.stModel.onchange = () => this.select(this.el.stModel.value);
    this.el.stReset.onclick = () => this.apply(BLANK_OVERRIDE(), true);
    this.el.stRandom.onclick = () => this.randomize();
    this.el.stExport.onclick = () => this.exportJson();
    this.el.stSave.onclick = () => this.save();
    this.el.stSaveAll.onclick = () => this.saveAll();
    this.el.stGround.onclick = () => this.toggle('ground');
    this.el.stShadow.onclick = () => this.toggle('shadow');
    this.el.stWire.onclick = () => { this.wire = !this.wire; this.el.stWire.dataset.on = String(this.wire); this.el.stWire.textContent = this.wire ? 'вкл' : 'выкл'; this.applyMaterials(); };
    this.el.stSpin.onclick = () => { this.spin = !this.spin; this.el.stSpin.dataset.on = String(this.spin); this.el.stSpin.textContent = this.spin ? 'вкл' : 'выкл'; };
    this.el.stGrid.onclick = () => { this.grid = !this.grid; this.el.stGrid.dataset.on = String(this.grid); this.el.stGrid.textContent = this.grid ? 'вкл' : 'выкл'; if (this.gridHelper) this.gridHelper.visible = this.grid; };
    this.el.stTint.oninput = () => { const o = this.current(); o.tint = this.el.stTint.value; this.apply(o); };
    this.el.stHeight.onchange = () => { this.frameCamera(); };
    this.el.stPreset.onclick = () => this.preset();

    const cv = this.el.stCanvas;
    cv.addEventListener('contextmenu', e => e.preventDefault());
    cv.addEventListener('mousedown', e => {
      this.drag = { x: e.clientX, y: e.clientY, yaw: this.orbit.yaw, pitch: this.orbit.pitch };
      e.preventDefault();
    });
    addEventListener('mousemove', e => {
      if (!this.drag || !this.running) return;
      this.orbit.yaw = this.drag.yaw - (e.clientX - this.drag.x) * .008;
      this.orbit.pitch = clamp(this.drag.pitch + (e.clientY - this.drag.y) * .006, -.5, 1.35);
    });
    addEventListener('mouseup', () => { this.drag = null; });
    cv.addEventListener('wheel', e => {
      if (!this.running) return;
      e.preventDefault();
      this.orbit.dist = clamp(this.orbit.dist * (e.deltaY < 0 ? .9 : 1.11), 1.2, 40);
    }, { passive: false });
    addEventListener('resize', () => { if (this.running) this.resize(); });
  },

  current() { return this.entity ? assets.override(this.entity) : BLANK_OVERRIDE(); },

  async open() {
    try { if (!assets.manifest) await assets.fetchManifest(); } catch (e) { /* встроенные всё равно есть */ }
    this.paintModels();
    if (!this.entity) this.entity = assets.list()[0] || 'survivor';
    this.el.stModel.value = this.entity;
    this.start();
    await this.select(this.entity);
  },

  close() { this.stop(); },

  paintModels() {
    const f = (this.el.stFilter.value || '').toLowerCase();
    const list = assets.list().filter(k => !f || k.includes(f));
    const report = new Map(assets.report().map(r => [r.entity, r]));
    this.el.stModel.innerHTML = list.map(k => {
      const r = report.get(k);
      const mark = assets.overrides[k] ? ' •' : '';
      return `<option value="${k}">${k}${r && r.custom ? ' (своя)' : ''}${mark}</option>`;
    }).join('');
    if (this.entity && list.includes(this.entity)) this.el.stModel.value = this.entity;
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
      if (this.spin && !this.drag) this.orbit.yaw += dt * .35;
      this.placeCamera();
      if (this.inst && this.inst.update) this.inst.update(dt);
      this.renderer.render(this.scene, this.camera);
    };
    this.raf = requestAnimationFrame(tick);
  },

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf); this.raf = 0;
    this.drag = null;
  },

  buildScene() {
    const cv = this.el.stCanvas;
    this.renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: false });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    this.renderer.outputEncoding = THREE.sRGBEncoding;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0a1013);
    this.scene.fog = new THREE.Fog(0x0a1013, 14, 40);
    this.camera = new THREE.PerspectiveCamera(45, 1, .05, 120);
    this.scene.add(new THREE.HemisphereLight(0x93aacd, 0x1a2018, .75));
    const key = new THREE.DirectionalLight(0xffe6c4, 2.4);
    key.position.set(4, 7, 5); key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    const sc = key.shadow.camera;
    sc.left = -6; sc.right = 6; sc.top = 6; sc.bottom = -6; sc.near = .5; sc.far = 24;
    key.shadow.bias = -.0006;
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x7fa3c9, 1.5); rim.position.set(-5, 3, -4); this.scene.add(rim);
    const fill = new THREE.DirectionalLight(0x8fd14f, .35); fill.position.set(0, 2, -6); this.scene.add(fill);
    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(14, 48),
      new THREE.MeshStandardMaterial({ color: 0x1d2a24, roughness: .95, metalness: .02 }));
    ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; this.scene.add(ground);
    this.gridHelper = new THREE.GridHelper(20, 20, 0x4e6355, 0x26332c);
    this.gridHelper.position.y = .005;
    this.gridHelper.material.transparent = true;
    this.gridHelper.material.opacity = .5;
    this.scene.add(this.gridHelper);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(.46, .5, 40),
      new THREE.MeshBasicMaterial({ color: 0xd99a3c, transparent: true, opacity: .55, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = .008; this.scene.add(ring);
  },

  resize() {
    if (!this.renderer) return;
    const wrap = this.el.stCanvas.parentElement;
    const r = wrap.getBoundingClientRect();
    const w = Math.max(80, Math.floor(r.width)), h = Math.max(80, Math.floor(r.height));
    this.renderer.setSize(w, h, false);
    this.el.stCanvas.style.width = w + 'px';
    this.el.stCanvas.style.height = h + 'px';
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  },

  placeCamera() {
    const o = this.orbit;
    const t = this._tmp.set(0, (this.inst ? this.inst.root.userData.height || 1.5 : 1.5) * .45, 0);
    this.camera.position.set(
      t.x + Math.sin(o.yaw) * Math.cos(o.pitch) * o.dist,
      t.y + Math.sin(o.pitch) * o.dist + .4,
      t.z + Math.cos(o.yaw) * Math.cos(o.pitch) * o.dist);
    this.camera.lookAt(t);
  },

  frameCamera() {
    const h = this.inst ? (this.inst.root.userData.height || 1.5) : 1.5;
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
    this.rebuild();
    this.paintControls();
    this.frameCamera();
  },

  rebuild() {
    if (this.inst) {
      this.scene.remove(this.inst.root);
      this.inst.root.traverse(n => {
        if (n.isMesh && n.material) (Array.isArray(n.material) ? n.material : [n.material]).forEach(m => m.dispose());
      });
      this.inst = null;
    }
    this.inst = assets.spawn(this.entity, { state: 'idle', slot: 0 });
    this.scene.add(this.inst.root);
    this.applyMaterials();
    this.paintInfo();
  },

  applyMaterials() {
    if (!this.inst) return;
    this.inst.root.traverse(n => {
      if (!n.isMesh || !n.material) return;
      (Array.isArray(n.material) ? n.material : [n.material]).forEach(m => {
        m.wireframe = this.wire;
        m.needsUpdate = true;
      });
    });
  },

  apply(o, rebuildModel) {
    if (!this.entity) return;
    assets.setOverride(this.entity, o);
    if (this.inst) {
      assets.retransform(this.inst.root, this.entity);
      this.applyMaterials();
    }
    this.paintControls();
    this.paintInfo();
    this.paintModels();
    if (this.onChange) this.onChange(this.entity);
  },

  toggle(key) {
    const o = this.current();
    o[key] = !o[key];
    this.apply(o);
  },

  randomize() {
    const o = this.current();
    o.yaw = Math.round(Math.random() * 360 - 180);
    o.scale = +(0.6 + Math.random() * 1.4).toFixed(2);
    o.pitch = Math.round((Math.random() - .5) * 24);
    o.roll = Math.round((Math.random() - .5) * 24);
    this.apply(o);
    if (this.onToast) this.onToast('Случайный трансформ применён', 'info');
  },

  preset() {
    const o = this.current();
    o.yaw = 180; o.pitch = 0; o.roll = 0; o.scale = 1;
    o.ox = 0; o.oy = 0; o.oz = 0; o.ground = true;
    this.apply(o);
    if (this.onToast) this.onToast('Развёрнуто на 180° и посажено на землю', 'good');
  },

  paintControls() {
    const o = this.current();
    const rows = FIELDS.map(([key, label, min, max, step, unit]) =>
      `<label class="stRow"><span>${label}</span>
        <span class="stCtl">
          <input type="range" data-k="${key}" min="${min}" max="${max}" step="${step}" value="${o[key]}">
          <input type="number" data-n="${key}" min="${min}" max="${max}" step="${step}" value="${o[key]}">
          <b>${unit}</b>
        </span></label>`).join('');
    this.el.stControls.innerHTML = rows;
    this.el.stControls.querySelectorAll('[data-k]').forEach(inp => {
      inp.oninput = () => {
        const c = this.current();
        c[inp.dataset.k] = parseFloat(inp.value);
        this.apply(c);
      };
    });
    this.el.stControls.querySelectorAll('[data-n]').forEach(inp => {
      inp.onchange = () => {
        const c = this.current();
        const k = inp.dataset.n;
        const f = FIELDS.find(x => x[0] === k);
        c[k] = clamp(parseFloat(inp.value) || 0, f[2], f[3]);
        this.apply(c);
      };
    });
    this.el.stGround.dataset.on = String(o.ground);
    this.el.stGround.textContent = o.ground ? 'вкл' : 'выкл';
    this.el.stShadow.dataset.on = String(o.shadow);
    this.el.stShadow.textContent = o.shadow ? 'вкл' : 'выкл';
    this.el.stTint.value = o.tint || '#ffffff';
    this.el.stWire.dataset.on = String(this.wire);
    this.el.stWire.textContent = this.wire ? 'вкл' : 'выкл';
    this.el.stSpin.dataset.on = String(this.spin);
    this.el.stSpin.textContent = this.spin ? 'вкл' : 'выкл';
    this.el.stGrid.dataset.on = String(this.grid);
    this.el.stGrid.textContent = this.grid ? 'вкл' : 'выкл';
  },

  paintInfo() {
    if (!this.inst) { this.el.stInfo.innerHTML = ''; return; }
    const u = this.inst.root.userData;
    const r = assets.report().find(x => x.entity === this.entity) || {};
    const d = u.dims || { w: 0, h: 0, d: 0 };
    const states = (this.inst.states || []).join(', ') || 'нет клипов';
    this.el.stInfo.innerHTML =
      `<div><span>Источник</span><b>${r.custom ? 'своя модель' : 'заглушка'}</b></div>`
      + `<div><span>Формат</span><b>${r.format ? r.format.toUpperCase() : '—'}</b></div>`
      + `<div><span>Габарит</span><b>${d.w} × ${d.h} × ${d.d} м</b></div>`
      + `<div><span>Базовая высота</span><b>${DEFAULT_HEIGHT[this.entity] || 1.8} м</b></div>`
      + `<div><span>Скелет</span><b>${u.skinned ? 'да' : 'нет'}</b></div>`
      + `<div class="wide"><span>Клипы</span><b>${states}</b></div>`
      + (assets.overrides[this.entity] ? '<div class="wide ok">Трансформ изменён в браузере</div>' : '');
  },

  exportJson() {
    const o = this.current();
    const payload = {
      height: DEFAULT_HEIGHT[this.entity] || 1.8,
      yaw: o.yaw,
      offset: [o.ox, o.oy + (o.pitch || o.roll ? 0 : 0), o.oz],
      ground: o.ground,
      castShadow: o.shadow,
      _browserTransform: { pitch: o.pitch, roll: o.roll, scale: o.scale },
      _note: 'yaw/offset/ground/castShadow читаются движком из entity.json; pitch/roll/scale хранятся в overrides.json',
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = this.entity + '.entity.json';
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 400);
    if (this.onToast) this.onToast('entity.json скачан', 'good');
  },

  async save() {
    try {
      await assets.pushOverride(this.entity, this.current());
      this.paintModels(); this.paintInfo();
      if (this.onToast) this.onToast('Трансформ сохранён на сервере', 'good');
      if (this.onChange) this.onChange(this.entity);
    } catch (e) {
      if (this.onToast) this.onToast('Не сохранено: ' + e.message);
    }
  },

  async saveAll() {
    try {
      for (const k of Object.keys(assets.overrides)) await assets.pushOverride(k, assets.overrides[k]);
      if (this.onToast) this.onToast('Все трансформы сохранены', 'good');
      if (this.onChange) this.onChange(null);
    } catch (e) {
      if (this.onToast) this.onToast('Не сохранено: ' + e.message);
    }
  },
};