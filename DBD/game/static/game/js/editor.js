// game/static/game/js/editor.js
// Редактор мира: рисование, множественное выделение, ручные модели, undo/redo,
// файлы и серверное хранилище.
import { assets } from './assets.js';

const TOOL_LABEL = {
  select: 'Выбрать / тащить', wall: 'Стена', cover: 'Укрытие', window: 'Окно', pallet: 'Паллета',
  gen: 'Генератор', hook: 'Хук', locker: 'Шкаф', chest: 'Сундук', totem: 'Тотем',
  hatch: 'Люк', gate: 'Ворота', spawn_s: 'Появление странника', spawn_k: 'Появление монстра',
  prop: 'Модель', erase: 'Стереть',
};
const POINT_TOOL = {
  gen: 'gens', hook: 'hooks', locker: 'lockers', chest: 'chests', totem: 'totems',
  hatch: 'hatches', gate: 'gates', spawn_s: 'spawn_s', pallet: 'pallets', window: 'windows',
};
const KIND_LABEL = {
  walls: 'Стена', cover: 'Укрытие', windows: 'Окно', pallets: 'Паллета', gens: 'Генератор',
  hooks: 'Хук', lockers: 'Шкаф', chests: 'Сундук', totems: 'Тотем', hatches: 'Люк',
  gates: 'Ворота', spawn_s: 'Появление странника', spawn_k: 'Появление монстра', props: 'Модель',
};
const COLORS = {
  cover: '#8a7657', windows: '#7fa3c9', pallets: '#d99a3c', gens: '#f0b95c', hooks: '#c4453f',
  lockers: '#7d94b8', chests: '#a8763f', totems: '#8a5cc4', hatches: '#8fd14f', gates: '#e2703a',
  spawn_s: '#8fd14f', spawn_k: '#e8635a', props: '#b58cf0',
};
const BUILTIN_PROPS = ['tree', 'rock', 'grave', 'fence', 'lantern_post', 'shrine', 'cart',
  'stump', 'reed_clump', 'barrel', 'crate', 'bones', 'generator', 'locker', 'chest', 'totem', 'hook', 'pallet'];
const clone = o => JSON.parse(JSON.stringify(o));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export const editor = {
  el: {}, world: null, tool: 'select', selection: [], hover: null,
  view: { x: 0, z: 0, scale: 6 }, snap: 1, grid: true, labels: true, solids: true,
  undo: [], redo: [], drag: null, pan: null, marquee: null, spaceDown: false, dirty: false,
  clipboard: [], model: 'tree', models: [], modelFilter: '',
  onApply: null, onClose: null, onToast: null, raf: 0, serverMaps: [], dpr: 1,

  init() {
    const ids = ['scEditor', 'edCanvas', 'edName', 'edNew', 'edDefault', 'edOpen', 'edFile',
      'edSaveFile', 'edSaveServer', 'edApply', 'edClose', 'edSnap', 'edGrid', 'edLabels',
      'edSolids', 'edSize', 'edSizeVal', 'edUndo', 'edRedo', 'edDup', 'edDel', 'edRot',
      'edFit', 'edValidate', 'edClear', 'edCoords', 'edZoom', 'edTool', 'edSel', 'edInspector',
      'edStats', 'edWarn', 'edServer', 'edModels', 'edModelFilter', 'edCopy', 'edPaste',
      'edAll', 'edNone', 'edZoomSel', 'edBorder', 'edMirror'];
    for (const id of ids) this.el[id] = document.getElementById(id);
    this.ctx = this.el.edCanvas.getContext('2d');
    document.querySelector('.edTools').addEventListener('click', e => {
      const b = e.target.closest('[data-tool]');
      if (b) this.setTool(b.dataset.tool);
    });
    this.el.edClose.onclick = () => this.close();
    this.el.edNew.onclick = () => this.blank();
    this.el.edDefault.onclick = () => this.loadDefault();
    this.el.edOpen.onclick = () => this.el.edFile.click();
    this.el.edFile.onchange = e => this.openFile(e.target.files[0]);
    this.el.edSaveFile.onclick = () => this.download();
    this.el.edSaveServer.onclick = () => this.saveServer();
    this.el.edApply.onclick = () => this.apply();
    this.el.edSnap.onchange = e => { this.snap = parseFloat(e.target.value); this.draw(); };
    const toggle = (el, key) => {
      el.onclick = () => {
        this[key] = !this[key];
        el.dataset.on = String(this[key]);
        el.textContent = this[key] ? 'вкл' : 'выкл';
        this.draw();
      };
    };
    toggle(this.el.edGrid, 'grid'); toggle(this.el.edLabels, 'labels'); toggle(this.el.edSolids, 'solids');
    this.el.edSize.oninput = e => {
      const v = parseInt(e.target.value, 10);
      this.el.edSizeVal.textContent = v;
      this.push(); this.world.size = v; this.touch();
    };
    this.el.edUndo.onclick = () => this.stepUndo(-1);
    this.el.edRedo.onclick = () => this.stepUndo(1);
    this.el.edDup.onclick = () => this.duplicate();
    this.el.edDel.onclick = () => this.remove();
    this.el.edRot.onclick = () => this.rotate();
    this.el.edFit.onclick = () => this.fit();
    this.el.edValidate.onclick = () => this.validate(true);
    this.el.edClear.onclick = () => this.clear();
    this.el.edCopy.onclick = () => this.copy();
    this.el.edPaste.onclick = () => this.paste();
    this.el.edAll.onclick = () => this.selectAll();
    this.el.edNone.onclick = () => { this.selection = []; this.refresh(); this.draw(); };
    this.el.edZoomSel.onclick = () => this.zoomSelection();
    this.el.edBorder.onclick = () => this.border();
    this.el.edMirror.onclick = () => this.mirror();
    this.el.edName.oninput = e => { this.world.name = e.target.value; this.dirty = true; this.stats(); };
    this.el.edModelFilter.oninput = e => { this.modelFilter = e.target.value.toLowerCase(); this.paintModels(); };

    const cv = this.el.edCanvas;
    cv.addEventListener('contextmenu', e => e.preventDefault());
    cv.addEventListener('mousedown', e => this.down(e));
    addEventListener('mousemove', e => this.move(e));
    addEventListener('mouseup', () => this.up());
    cv.addEventListener('wheel', e => this.wheel(e), { passive: false });
    addEventListener('keydown', e => this.key(e));
    addEventListener('keyup', e => { if (e.code === 'Space') this.spaceDown = false; });
    addEventListener('resize', () => { if (!this.el.scEditor.hidden) { this.resize(); this.draw(); } });
  },

  async open(world) {
    this.el.scEditor.hidden = false;
    this.world = clone(world || await this.fetchDefault());
    if (!Array.isArray(this.world.props)) this.world.props = [];
    this.undo = []; this.redo = []; this.selection = []; this.dirty = false; this.clipboard = [];
    this.el.edName.value = this.world.name || 'Карта';
    this.el.edSize.value = this.world.size;
    this.el.edSizeVal.textContent = this.world.size;
    try { if (!assets.manifest) await assets.fetchManifest(); } catch (e) { /* палитра покажет встроенные */ }
    this.buildModels();
    this.setTool('select');
    this.resize(); this.fit(); this.refresh(); this.loadServer();
    cancelAnimationFrame(this.raf);
    const tick = () => { this.raf = requestAnimationFrame(tick); if (!this.el.scEditor.hidden) this.draw(); };
    tick();
  },

  close() {
    this.el.scEditor.hidden = true;
    cancelAnimationFrame(this.raf); this.raf = 0;
    if (this.onClose) this.onClose();
  },

  buildModels() {
    const set = new Set(BUILTIN_PROPS);
    for (const k of assets.fallbacks.keys()) set.add(k);
    const manifest = assets.manifest;
    if (manifest) {
      for (const [k, v] of Object.entries(manifest.entities || {})) if (v.model) set.add(k);
    }
    set.delete('ground'); set.delete('wall'); set.delete('window');
    const report = new Map((assets.report ? assets.report() : []).map(r => [r.entity, r]));
    this.models = [...set].sort().map(k => ({
      key: k, custom: !!(report.get(k) && report.get(k).custom),
      source: report.get(k) ? report.get(k).source : 'заглушка',
    }));
    if (!this.models.some(m => m.key === this.model)) this.model = this.models[0]?.key || 'tree';
    this.paintModels();
  },

  paintModels() {
    const list = this.models.filter(m => !this.modelFilter || m.key.toLowerCase().includes(this.modelFilter));
    this.el.edModels.innerHTML = list.length ? list.map(m =>
      `<button data-model="${m.key}" class="${m.key === this.model ? 'on' : ''}">
        <span>${m.key}</span><i class="${m.custom ? 'have' : ''}">${m.custom ? 'СВОЯ' : 'встроена'}</i>
      </button>`).join('') : '<div class="edEmpty">Ничего не найдено</div>';
    this.el.edModels.querySelectorAll('[data-model]').forEach(b => b.onclick = () => {
      this.model = b.dataset.model;
      this.paintModels();
      this.setTool('prop');
      if (this.onToast) this.onToast('Модель «' + this.model + '» — кликните по карте', 'info');
    });
  },

  async fetchDefault() {
    const r = await fetch('/api/world/default', { cache: 'no-store' });
    return (await r.json()).world;
  },

  async loadDefault() {
    this.push();
    this.world = await this.fetchDefault();
    if (!Array.isArray(this.world.props)) this.world.props = [];
    this.el.edName.value = this.world.name;
    this.el.edSize.value = this.world.size;
    this.el.edSizeVal.textContent = this.world.size;
    this.selection = []; this.touch(); this.fit();
  },

  blank() {
    this.push();
    const S = this.world ? this.world.size : 100;
    this.world = {
      name: 'Новая карта', size: S,
      walls: [{ x: 0, z: 0, w: S, h: 1 }, { x: 0, z: S - 1, w: S, h: 1 },
        { x: 0, z: 0, w: 1, h: S }, { x: S - 1, z: 0, w: 1, h: S }],
      cover: [], windows: [], pallets: [], props: [],
      gens: [{ x: 10, z: 10 }, { x: S - 10, z: S - 10 }, { x: 10, z: S - 10 }, { x: S - 10, z: 10 }],
      hooks: [{ x: S * .35, z: S * .3 }, { x: S * .65, z: S * .7 }],
      lockers: [], chests: [], totems: [{ x: S / 2, z: 6 }],
      hatches: [{ x: S / 2, z: S / 2 }],
      gates: [{ x: 0, z: S / 2 }, { x: S, z: S / 2 }],
      spawn_s: [{ x: S / 2 - 3, z: 8 }, { x: S / 2, z: 8 }, { x: S / 2 + 3, z: 8 }, { x: S / 2 + 6, z: 8 }],
      spawn_k: { x: S / 2, z: S - 8 },
    };
    this.el.edName.value = this.world.name;
    this.selection = []; this.touch(); this.fit();
  },

  clear() {
    this.push();
    const S = this.world.size;
    for (const k of ['cover', 'windows', 'pallets', 'gens', 'hooks', 'lockers', 'chests', 'totems', 'hatches', 'props']) this.world[k] = [];
    this.world.walls = [{ x: 0, z: 0, w: S, h: 1 }, { x: 0, z: S - 1, w: S, h: 1 },
      { x: 0, z: 0, w: 1, h: S }, { x: S - 1, z: 0, w: 1, h: S }];
    this.selection = []; this.touch();
  },

  border() {
    this.push();
    const S = this.world.size;
    this.world.walls = this.world.walls.filter(r => !(r.x <= 1 && r.z <= 1 || r.x + r.w >= S - .01 && r.w >= S - .01 || r.h >= S - .01));
    this.world.walls.unshift({ x: 0, z: 0, w: S, h: 1 }, { x: 0, z: S - 1, w: S, h: 1 },
      { x: 0, z: 0, w: 1, h: S }, { x: S - 1, z: 0, w: 1, h: S });
    this.touch();
    if (this.onToast) this.onToast('Периметр восстановлен', 'good');
  },

  mirror() {
    if (!this.selection.length) { if (this.onToast) this.onToast('Сначала выделите объекты'); return; }
    this.push();
    const S = this.world.size;
    for (const s of this.selection) {
      const o = s.o;
      if (o.w != null) o.x = S - o.x - o.w;
      else o.x = S - o.x;
      if (o.nx != null) o.nx = -o.nx;
      if (o.yaw != null) o.yaw = (180 - o.yaw + 360) % 360;
    }
    this.touch();
  },

  resize() {
    const cv = this.el.edCanvas, r = cv.parentElement.getBoundingClientRect();
    this.dpr = Math.min(devicePixelRatio, 2);
    cv.width = Math.max(2, Math.floor(r.width * this.dpr));
    cv.height = Math.max(2, Math.floor(r.height * this.dpr));
    cv.style.width = r.width + 'px'; cv.style.height = r.height + 'px';
  },

  fit() {
    const cv = this.el.edCanvas;
    const w = cv.width / this.dpr, h = cv.height / this.dpr;
    const S = this.world.size;
    this.view.scale = Math.min(w, h) / (S * 1.08);
    this.view.x = (w - S * this.view.scale) / 2;
    this.view.z = (h - S * this.view.scale) / 2;
    this.draw();
  },

  zoomSelection() {
    if (!this.selection.length) { this.fit(); return; }
    let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
    for (const s of this.selection) {
      const o = s.o;
      const w = o.w || 2, h = o.h || 2;
      x0 = Math.min(x0, o.x - w / 2); x1 = Math.max(x1, o.x + w / 2);
      z0 = Math.min(z0, o.z - h / 2); z1 = Math.max(z1, o.z + h / 2);
    }
    const cv = this.el.edCanvas;
    const W = cv.width / this.dpr, H = cv.height / this.dpr;
    const span = Math.max(x1 - x0, z1 - z0, 6) * 1.6;
    this.view.scale = clamp(Math.min(W, H) / span, 1.2, 40);
    this.view.x = W / 2 - ((x0 + x1) / 2) * this.view.scale;
    this.view.z = H / 2 - ((z0 + z1) / 2) * this.view.scale;
    this.draw();
  },

  toWorld(px, py) { return { x: (px - this.view.x) / this.view.scale, z: (py - this.view.z) / this.view.scale }; },
  toScreen(x, z) { return { x: x * this.view.scale + this.view.x, y: z * this.view.scale + this.view.z }; },
  snapV(v) { return this.snap > 0 ? Math.round(v / this.snap) * this.snap : Math.round(v * 100) / 100; },

  setTool(t) {
    this.tool = t;
    document.querySelectorAll('.edTools [data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === t));
    this.el.edTool.textContent = (TOOL_LABEL[t] || t) + (t === 'prop' ? ' · ' + this.model : '');
    this.el.edCanvas.style.cursor = t === 'select' ? 'default' : t === 'erase' ? 'not-allowed' : 'crosshair';
    if (t !== 'select') { this.selection = []; this.refresh(); }
    this.draw();
  },

  push() {
    this.undo.push(clone(this.world));
    if (this.undo.length > 100) this.undo.shift();
    this.redo.length = 0;
  },
  stepUndo(dir) {
    if (dir < 0) {
      if (!this.undo.length) return;
      this.redo.push(clone(this.world));
      this.world = this.undo.pop();
    } else {
      if (!this.redo.length) return;
      this.undo.push(clone(this.world));
      this.world = this.redo.pop();
    }
    if (!Array.isArray(this.world.props)) this.world.props = [];
    this.selection = [];
    this.el.edName.value = this.world.name || '';
    this.el.edSize.value = this.world.size;
    this.el.edSizeVal.textContent = this.world.size;
    this.touch();
  },
  touch() { this.dirty = true; this.refresh(); this.draw(); },

  allObjects() {
    const out = [];
    for (const key of ['cover', 'walls', 'windows', 'pallets', 'gens', 'hooks', 'lockers',
      'chests', 'totems', 'hatches', 'gates', 'spawn_s', 'props']) {
      (this.world[key] || []).forEach((o, i) => out.push({ key, i, o }));
    }
    out.push({ key: 'spawn_k', i: 0, o: this.world.spawn_k });
    return out;
  },

  hitTest(wx, wz) {
    const near = (arr, key, r) => {
      let best = null, bd = r;
      (arr || []).forEach((o, i) => {
        const d = Math.hypot(o.x - wx, o.z - wz);
        if (d < bd) { bd = d; best = { key, i, o }; }
      });
      return best;
    };
    let hit = near([this.world.spawn_k], 'spawn_k', 1.6);
    for (const [key, r] of [['spawn_s', 1.4], ['gates', 1.8], ['hatches', 1.5], ['totems', 1.2],
      ['chests', 1.3], ['lockers', 1.4], ['hooks', 1.3], ['gens', 1.6], ['props', 1.5],
      ['pallets', 1.6], ['windows', 1.3]]) {
      const h = near(this.world[key], key, r);
      if (h) hit = h;
    }
    for (const key of ['cover', 'walls']) {
      const arr = this.world[key];
      for (let i = arr.length - 1; i >= 0; i--) {
        const r = arr[i];
        if (wx >= r.x - .3 && wx <= r.x + r.w + .3 && wz >= r.z - .3 && wz <= r.z + r.h + .3) return { key, i, o: r };
      }
    }
    return hit;
  },

  inSelection(hit) {
    return this.selection.some(s => s.key === hit.key && s.o === hit.o);
  },

  down(e) {
    if (this.el.scEditor.hidden) return;
    const r = this.el.edCanvas.getBoundingClientRect();
    const px = e.clientX - r.left, py = e.clientY - r.top;
    const w = this.toWorld(px, py);
    if (e.button === 1 || this.spaceDown || e.button === 2) {
      this.pan = { px, py, vx: this.view.x, vz: this.view.z };
      e.preventDefault(); return;
    }
    if (e.button !== 0) return;
    if (this.tool === 'select') {
      const hit = this.hitTest(w.x, w.z);
      if (hit) {
        if (e.shiftKey) {
          if (this.inSelection(hit)) this.selection = this.selection.filter(s => s.o !== hit.o);
          else this.selection.push(hit);
        } else if (!this.inSelection(hit)) this.selection = [hit];
        this.push();
        this.drag = { ox: w.x, oz: w.z, items: this.selection.map(s => ({ s, start: clone(s.o) })) };
      } else {
        if (!e.shiftKey) this.selection = [];
        this.marquee = { x0: w.x, z0: w.z, x1: w.x, z1: w.z, add: e.shiftKey };
      }
      this.refresh(); this.draw(); return;
    }
    if (this.tool === 'erase') {
      const hit = this.hitTest(w.x, w.z);
      if (hit) { this.push(); this.removeHit(hit); this.touch(); }
      return;
    }
    this.push();
    if (this.tool === 'wall' || this.tool === 'cover') {
      const key = this.tool === 'wall' ? 'walls' : 'cover';
      const o = { x: this.snapV(w.x), z: this.snapV(w.z), w: this.snap || 1, h: this.snap || 1 };
      this.world[key].push(o);
      this.drag = { rect: true, key, i: this.world[key].length - 1, ox: o.x, oz: o.z };
      this.selection = [{ key, i: this.world[key].length - 1, o }];
    } else if (this.tool === 'spawn_k') {
      this.world.spawn_k = { x: this.snapV(w.x), z: this.snapV(w.z) };
    } else if (this.tool === 'window') {
      const wall = this.nearestWall(w.x, w.z);
      let nx = 0, nz = 1, x = this.snapV(w.x), z = this.snapV(w.z);
      if (wall) {
        if (wall.w >= wall.h) { nx = 0; nz = 1; z = wall.z + wall.h / 2; }
        else { nx = 1; nz = 0; x = wall.x + wall.w / 2; }
      }
      this.world.windows.push({ x, z, nx, nz });
      this.selection = [{ key: 'windows', i: this.world.windows.length - 1, o: this.world.windows.at(-1) }];
    } else if (this.tool === 'pallet') {
      this.world.pallets.push({ x: this.snapV(w.x), z: this.snapV(w.z), yaw: 0 });
      this.selection = [{ key: 'pallets', i: this.world.pallets.length - 1, o: this.world.pallets.at(-1) }];
    } else if (this.tool === 'prop') {
      const o = { model: this.model, x: this.snapV(w.x), z: this.snapV(w.z), yaw: 0, scale: 1, solid: false, r: .6 };
      this.world.props.push(o);
      this.selection = [{ key: 'props', i: this.world.props.length - 1, o }];
    } else {
      const key = POINT_TOOL[this.tool];
      if (key) {
        this.world[key].push({ x: this.snapV(w.x), z: this.snapV(w.z) });
        this.selection = [{ key, i: this.world[key].length - 1, o: this.world[key].at(-1) }];
      }
    }
    this.touch();
  },

  nearestWall(x, z) {
    let best = null, bd = 3.2;
    for (const r of this.world.walls) {
      const cx = clamp(x, r.x, r.x + r.w), cz = clamp(z, r.z, r.z + r.h);
      const d = Math.hypot(x - cx, z - cz);
      if (d < bd) { bd = d; best = r; }
    }
    return best;
  },

  move(e) {
    if (this.el.scEditor.hidden) return;
    const r = this.el.edCanvas.getBoundingClientRect();
    const px = e.clientX - r.left, py = e.clientY - r.top;
    if (px < -60 || py < -60 || px > r.width + 60 || py > r.height + 60) { this.hover = null; return; }
    const w = this.toWorld(px, py);
    this.el.edCoords.textContent = `x ${w.x.toFixed(1)}  z ${w.z.toFixed(1)}`;
    if (this.pan) {
      this.view.x = this.pan.vx + (px - this.pan.px);
      this.view.z = this.pan.vz + (py - this.pan.py);
      this.draw(); return;
    }
    if (this.marquee) {
      this.marquee.x1 = w.x; this.marquee.z1 = w.z;
      this.draw(); return;
    }
    if (this.drag) {
      if (this.drag.rect) {
        const o = this.world[this.drag.key][this.drag.i];
        const x2 = this.snapV(w.x), z2 = this.snapV(w.z);
        o.x = Math.min(this.drag.ox, x2); o.z = Math.min(this.drag.oz, z2);
        o.w = Math.max(this.snap || .5, Math.abs(x2 - this.drag.ox));
        o.h = Math.max(this.snap || .5, Math.abs(z2 - this.drag.oz));
      } else {
        const S = this.world.size;
        const dx = w.x - this.drag.ox, dz = w.z - this.drag.oz;
        for (const it of this.drag.items) {
          const o = it.s.o;
          o.x = this.snapV(it.start.x + dx);
          o.z = this.snapV(it.start.z + dz);
          if (o.w != null) { o.x = clamp(o.x, 0, S - o.w); o.z = clamp(o.z, 0, S - o.h); }
          else { o.x = clamp(o.x, 0, S); o.z = clamp(o.z, 0, S); }
        }
      }
      this.dirty = true; this.refresh(); this.draw(); return;
    }
    this.hover = this.hitTest(w.x, w.z);
    this.draw();
  },

  up() {
    if (this.marquee) {
      const m = this.marquee;
      const x0 = Math.min(m.x0, m.x1), x1 = Math.max(m.x0, m.x1);
      const z0 = Math.min(m.z0, m.z1), z1 = Math.max(m.z0, m.z1);
      if (Math.abs(x1 - x0) > .4 || Math.abs(z1 - z0) > .4) {
        const picked = this.allObjects().filter(({ o }) => {
          const w = o.w || 0, h = o.h || 0;
          const cx = o.w != null ? o.x + w / 2 : o.x;
          const cz = o.h != null ? o.z + h / 2 : o.z;
          return cx >= x0 && cx <= x1 && cz >= z0 && cz <= z1;
        });
        this.selection = m.add ? this.selection.concat(picked.filter(p => !this.inSelection(p))) : picked;
      }
      this.marquee = null;
      this.refresh(); this.draw();
    }
    this.pan = null; this.drag = null;
  },

  wheel(e) {
    if (this.el.scEditor.hidden) return;
    e.preventDefault();
    const r = this.el.edCanvas.getBoundingClientRect();
    const px = e.clientX - r.left, py = e.clientY - r.top;
    const before = this.toWorld(px, py);
    this.view.scale = clamp(this.view.scale * (e.deltaY < 0 ? 1.12 : 1 / 1.12), 1.2, 40);
    const after = this.toWorld(px, py);
    this.view.x += (after.x - before.x) * this.view.scale;
    this.view.z += (after.z - before.z) * this.view.scale;
    this.draw();
  },

  key(e) {
    if (this.el.scEditor.hidden) return;
    const tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'select' || tag === 'textarea') return;
    if (e.code === 'Space') { this.spaceDown = true; e.preventDefault(); return; }
    if (e.ctrlKey || e.metaKey) {
      if (e.code === 'KeyZ') { e.preventDefault(); this.stepUndo(e.shiftKey ? 1 : -1); }
      if (e.code === 'KeyY') { e.preventDefault(); this.stepUndo(1); }
      if (e.code === 'KeyD') { e.preventDefault(); this.duplicate(); }
      if (e.code === 'KeyS') { e.preventDefault(); this.download(); }
      if (e.code === 'KeyC') { e.preventDefault(); this.copy(); }
      if (e.code === 'KeyV') { e.preventDefault(); this.paste(); }
      if (e.code === 'KeyA') { e.preventDefault(); this.selectAll(); }
      return;
    }
    const map = { Digit1: 'select', Digit2: 'wall', Digit3: 'cover', Digit4: 'window', Digit5: 'pallet',
      Digit6: 'gen', Digit7: 'hook', Digit8: 'locker', Digit9: 'chest', Digit0: 'totem',
      KeyH: 'hatch', KeyG: 'gate', KeyS: 'spawn_s', KeyK: 'spawn_k', KeyX: 'erase', KeyM: 'prop' };
    if (map[e.code]) { this.setTool(map[e.code]); return; }
    if (e.code === 'Delete' || e.code === 'Backspace') { e.preventDefault(); this.remove(); }
    if (e.code === 'KeyR') this.rotate();
    if (e.code === 'Escape') { this.selection = []; this.refresh(); this.draw(); }
    if (e.code === 'KeyF') this.zoomSelection();
    const nudge = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.code];
    if (nudge && this.selection.length) {
      e.preventDefault();
      this.push();
      const step = this.snap || .5;
      for (const s of this.selection) { s.o.x += nudge[0] * step; s.o.z += nudge[1] * step; }
      this.touch();
    }
  },

  removeHit(hit) {
    if (hit.key === 'spawn_k') { this.world.spawn_k = { x: this.world.size / 2, z: this.world.size - 8 }; return; }
    const arr = this.world[hit.key];
    const i = arr.indexOf(hit.o);
    if (i >= 0) arr.splice(i, 1);
  },
  remove() {
    if (!this.selection.length) return;
    this.push();
    for (const s of this.selection) this.removeHit(s);
    this.selection = []; this.touch();
  },
  selectAll() { this.selection = this.allObjects(); this.refresh(); this.draw(); },
  copy() {
    if (!this.selection.length) return;
    this.clipboard = this.selection.filter(s => s.key !== 'spawn_k').map(s => ({ key: s.key, o: clone(s.o) }));
    if (this.onToast) this.onToast(`Скопировано: ${this.clipboard.length}`, 'info');
  },
  paste() {
    if (!this.clipboard.length) return;
    this.push();
    const off = (this.snap || 1) * 2;
    this.selection = [];
    for (const c of this.clipboard) {
      const o = clone(c.o);
      o.x += off; o.z += off;
      this.world[c.key].push(o);
      this.selection.push({ key: c.key, i: this.world[c.key].length - 1, o });
    }
    this.touch();
    if (this.onToast) this.onToast(`Вставлено: ${this.selection.length}`, 'good');
  },
  duplicate() {
    if (!this.selection.length) return;
    this.push();
    const off = (this.snap || 1) * 2;
    const next = [];
    for (const s of this.selection) {
      if (s.key === 'spawn_k') continue;
      const o = clone(s.o);
      o.x += off; o.z += off;
      this.world[s.key].push(o);
      next.push({ key: s.key, i: this.world[s.key].length - 1, o });
    }
    this.selection = next; this.touch();
  },
  rotate() {
    if (!this.selection.length) return;
    this.push();
    for (const { key, o } of this.selection) {
      if (key === 'pallets' || key === 'props') o.yaw = ((o.yaw || 0) + 90) % 360;
      else if (key === 'windows') { const t = o.nx; o.nx = o.nz; o.nz = t; }
      else if (o.w != null) {
        const cx = o.x + o.w / 2, cz = o.z + o.h / 2;
        const w = o.h, h = o.w;
        o.w = w; o.h = h; o.x = cx - w / 2; o.z = cz - h / 2;
      }
    }
    this.touch();
  },

  refresh() { this.inspect(); this.stats(); this.validate(false); this.selInfo(); },
  selInfo() {
    const n = this.selection.length;
    this.el.edSel.textContent = n ? `выбрано ${n}` : 'ничего не выбрано';
  },

  inspect() {
    const box = this.el.edInspector;
    if (!this.selection.length) {
      box.innerHTML = '<div class="none">Ничего не выбрано. «Выбрать» — клик по объекту или рамка по пустому месту. Shift — добавить к выделению. Стрелки — сдвиг на шаг сетки.</div>';
      return;
    }
    if (this.selection.length > 1) {
      const kinds = {};
      for (const s of this.selection) kinds[s.key] = (kinds[s.key] || 0) + 1;
      box.innerHTML = `<div class="edKind">Группа · ${this.selection.length}</div>`
        + Object.entries(kinds).map(([k, v]) => `<div class="edField"><span>${KIND_LABEL[k] || k}</span><b style="color:var(--bone2)">${v}</b></div>`).join('')
        + '<div class="edBtnRow" style="margin-top:6px"><button data-act="dup">Дублировать</button><button data-act="rot">Повернуть</button></div>'
        + '<div class="edBtnRow"><button data-act="mirror">Отразить X</button><button data-act="del" class="hot">Удалить</button></div>';
      box.querySelectorAll('[data-act]').forEach(b => b.onclick = () => {
        const a = b.dataset.act;
        if (a === 'dup') this.duplicate(); else if (a === 'rot') this.rotate();
        else if (a === 'mirror') this.mirror(); else this.remove();
      });
      return;
    }
    const { key, o } = this.selection[0];
    const field = (name, prop, step) =>
      `<label class="edField"><span>${name}</span><input type="number" step="${step || .5}" data-prop="${prop}" value="${Number(o[prop] ?? 0).toFixed(2)}"></label>`;
    let html = `<div class="edKind">${KIND_LABEL[key] || key}</div>`;
    if (key === 'props') {
      html += `<label class="edField"><span>Модель</span><select data-prop="model">`
        + this.models.map(m => `<option value="${m.key}"${m.key === o.model ? ' selected' : ''}>${m.key}</option>`).join('')
        + '</select></label>';
    }
    html += field('X', 'x') + field('Z', 'z');
    if (o.w != null) html += field('Шир', 'w') + field('Глуб', 'h');
    if (key === 'pallets') html += `<label class="edField"><span>Угол</span><select data-prop="yaw"><option value="0"${o.yaw === 0 ? ' selected' : ''}>0° (по X)</option><option value="90"${o.yaw === 90 ? ' selected' : ''}>90° (по Z)</option></select></label>`;
    if (key === 'props') {
      html += field('Угол', 'yaw', 15) + field('Масшт', 'scale', .1)
        + `<label class="edField"><span>Твёрдая</span><button class="chip" data-prop="solid" data-on="${!!o.solid}">${o.solid ? 'да' : 'нет'}</button></label>`
        + (o.solid ? field('Радиус', 'r', .1) : '');
    }
    if (key === 'windows') html += field('NX', 'nx', .1) + field('NZ', 'nz', .1);
    html += '<div class="edBtnRow" style="margin-top:6px"><button data-act="dup">Дублировать</button><button data-act="del" class="hot">Удалить</button></div>';
    box.innerHTML = html;
    box.querySelectorAll('[data-prop]').forEach(inp => {
      const p = inp.dataset.prop;
      if (p === 'solid') {
        inp.onclick = () => { this.push(); o.solid = !o.solid; this.touch(); };
        return;
      }
      inp.onchange = () => {
        this.push();
        if (p === 'model') o.model = inp.value;
        else {
          let v = parseFloat(inp.value);
          if (!isFinite(v)) v = 0;
          if (p === 'w' || p === 'h') v = Math.max(.2, v);
          if (p === 'scale') v = clamp(v, .1, 8);
          if (p === 'r') v = clamp(v, .15, 4);
          if (p === 'nx' || p === 'nz') v = clamp(v, -1, 1);
          o[p] = v;
        }
        this.touch();
      };
    });
    box.querySelectorAll('[data-act]').forEach(b => b.onclick = () => b.dataset.act === 'dup' ? this.duplicate() : this.remove());
  },

  stats() {
    const W = this.world;
    const rows = [['Стены', W.walls.length], ['Укрытия', W.cover.length], ['Окна', W.windows.length],
      ['Паллеты', W.pallets.length], ['Генераторы', W.gens.length], ['Хуки', W.hooks.length],
      ['Шкафы', W.lockers.length], ['Сундуки', W.chests.length], ['Тотемы', W.totems.length],
      ['Люки', W.hatches.length], ['Ворота', W.gates.length], ['Появл. S', W.spawn_s.length],
      ['Модели', (W.props || []).length], ['Твёрдых', (W.props || []).filter(p => p.solid).length]];
    this.el.edStats.innerHTML = rows.map(([n, v]) => `<div><span>${n}</span><b>${v}</b></div>`).join('')
      + `<div><span>Размер</span><b>${W.size}</b></div><div><span>Изменён</span><b>${this.dirty ? 'да' : 'нет'}</b></div>`;
  },

  localValidate() {
    const W = this.world, out = [];
    if (W.gens.length < 4) out.push('Генераторов меньше четырёх — испытание будет коротким.');
    if (W.hooks.length < 2) out.push('Хуков меньше двух — монстру неудобно.');
    if (W.gates.length < 2) out.push('Ворот меньше двух — побег только через люк.');
    if (W.spawn_s.length < 4) out.push('Точек появления странников меньше четырёх.');
    if (W.pallets.length < 4) out.push('Паллет мало — убежать будет тяжело.');
    const S = W.size;
    for (const key of ['walls', 'cover']) {
      for (const r of W[key]) {
        if (r.x < 0 || r.z < 0 || r.x + r.w > S || r.z + r.h > S) { out.push(`Прямоугольник ${key} выходит за карту.`); break; }
      }
    }
    for (const w of W.windows) {
      const ok = W.walls.some(r => w.x >= r.x - .8 && w.x <= r.x + r.w + .8 && w.z >= r.z - .8 && w.z <= r.z + r.h + .8);
      if (!ok) { out.push('Есть окно не у стены — через него нельзя перелезть.'); break; }
    }
    for (const p of W.pallets) {
      const inWall = W.walls.some(r => p.x > r.x + .2 && p.x < r.x + r.w - .2 && p.z > r.z + .2 && p.z < r.z + r.h - .2);
      if (inWall) { out.push('Паллета стоит внутри стены — она должна быть в проходе.'); break; }
    }
    const known = new Set(this.models.map(m => m.key));
    for (const p of (W.props || [])) {
      if (!known.has(p.model)) { out.push(`Модель «${p.model}» не найдена — она не отрисуется.`); break; }
    }
    for (const p of (W.props || [])) {
      if (!p.solid) continue;
      for (const sp of W.spawn_s.concat([W.spawn_k])) {
        if (Math.abs(sp.x - p.x) < p.r + .6 && Math.abs(sp.z - p.z) < p.r + .6) {
          out.push('Твёрдая модель стоит на точке появления — там можно застрять.');
          break;
        }
      }
    }
    return out;
  },

  validate(showToast) {
    const warns = this.localValidate();
    this.el.edWarn.innerHTML = warns.length
      ? warns.map(w => `<div class="w">${w}</div>`).join('')
      : '<div class="ok">Проверка пройдена: карта пригодна к испытанию.</div>';
    if (showToast && this.onToast) this.onToast(warns.length ? `Замечаний: ${warns.length}` : 'Карта в порядке', warns.length ? 'info' : 'good');
    return warns;
  },

  draw() {
    const cv = this.el.edCanvas, g = this.ctx;
    if (!cv.width || !this.world) return;
    const dpr = this.dpr;
    const W = cv.width / dpr, H = cv.height / dpr;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    g.fillStyle = '#070b09'; g.fillRect(0, 0, W, H);
    const S = this.world.size, sc = this.view.scale;
    const p0 = this.toScreen(0, 0), p1 = this.toScreen(S, S);
    g.fillStyle = '#0c1310'; g.fillRect(p0.x, p0.y, p1.x - p0.x, p1.y - p0.y);
    if (this.grid) {
      const step = this.snap > 0 ? Math.max(this.snap, 1) : 5;
      g.strokeStyle = 'rgba(78,99,85,.16)'; g.lineWidth = 1;
      g.beginPath();
      for (let v = 0; v <= S + .001; v += step) {
        const a = this.toScreen(v, 0), b = this.toScreen(v, S);
        g.moveTo(a.x, a.y); g.lineTo(b.x, b.y);
        const c = this.toScreen(0, v), d = this.toScreen(S, v);
        g.moveTo(c.x, c.y); g.lineTo(d.x, d.y);
      }
      g.stroke();
      g.strokeStyle = 'rgba(148,162,154,.3)';
      g.beginPath();
      for (let v = 0; v <= S + .001; v += 10) {
        const a = this.toScreen(v, 0), b = this.toScreen(v, S);
        g.moveTo(a.x, a.y); g.lineTo(b.x, b.y);
        const c = this.toScreen(0, v), d = this.toScreen(S, v);
        g.moveTo(c.x, c.y); g.lineTo(d.x, d.y);
      }
      g.stroke();
    }
    g.strokeStyle = '#4e6355'; g.lineWidth = 2;
    g.strokeRect(p0.x, p0.y, p1.x - p0.x, p1.y - p0.y);

    const rect = (r, fill, stroke) => {
      const a = this.toScreen(r.x, r.z);
      g.fillStyle = fill; g.fillRect(a.x, a.y, r.w * sc, r.h * sc);
      g.strokeStyle = stroke; g.lineWidth = 1.4; g.strokeRect(a.x, a.y, r.w * sc, r.h * sc);
    };
    for (const r of this.world.cover) rect(r, 'rgba(138,118,87,.5)', '#8a7657');
    for (const r of this.world.walls) rect(r, 'rgba(108,93,71,.85)', '#a08a68');

    if (this.solids) {
      g.strokeStyle = 'rgba(196,69,63,.35)'; g.lineWidth = 1;
      const foot = (x, z, w, h) => { const a = this.toScreen(x - w / 2, z - h / 2); g.strokeRect(a.x, a.y, w * sc, h * sc); };
      for (const o of this.world.gens) foot(o.x, o.z, 1.7, 1.7);
      for (const o of this.world.lockers) foot(o.x, o.z, 1.1, .8);
      for (const o of this.world.chests) foot(o.x, o.z, 1.1, .7);
      for (const o of this.world.hooks) foot(o.x, o.z, .48, .48);
      for (const o of this.world.totems) foot(o.x, o.z, .34, .34);
      for (const o of (this.world.props || [])) if (o.solid) foot(o.x, o.z, o.r * 2, o.r * 2);
    }

    const label = (a, text, dy) => {
      if (!this.labels || sc <= 3.4) return;
      g.fillStyle = 'rgba(222,214,195,.8)'; g.font = '9px monospace'; g.textAlign = 'center';
      g.fillText(text, a.x, a.y - dy);
    };
    const dot = (o, color, r, text) => {
      const a = this.toScreen(o.x, o.z);
      g.beginPath(); g.arc(a.x, a.y, Math.max(3, r * sc), 0, TAU);
      g.fillStyle = color; g.fill();
      g.strokeStyle = 'rgba(7,11,9,.85)'; g.lineWidth = 1.5; g.stroke();
      label(a, text, Math.max(5, r * sc) + 3);
    };
    const TAU = Math.PI * 2;
    for (const o of this.world.gens) dot(o, COLORS.gens, .85, 'GEN');
    for (const o of this.world.hooks) dot(o, COLORS.hooks, .5, 'HOOK');
    for (const o of this.world.lockers) dot(o, COLORS.lockers, .55, 'LOCK');
    for (const o of this.world.chests) dot(o, COLORS.chests, .5, 'CHEST');
    for (const o of this.world.totems) dot(o, COLORS.totems, .45, 'TOTEM');
    for (const o of this.world.hatches) dot(o, COLORS.hatches, .7, 'HATCH');
    for (const o of this.world.gates) dot(o, COLORS.gates, .9, 'GATE');
    this.world.spawn_s.forEach((o, i) => dot(o, COLORS.spawn_s, .5, 'S' + (i + 1)));
    dot(this.world.spawn_k, COLORS.spawn_k, .7, 'K');

    for (const o of (this.world.props || [])) {
      const a = this.toScreen(o.x, o.z);
      const s = Math.max(5, .8 * sc * (o.scale || 1));
      g.save(); g.translate(a.x, a.y); g.rotate((o.yaw || 0) * Math.PI / 180);
      g.beginPath();
      g.moveTo(0, -s); g.lineTo(s, 0); g.lineTo(0, s); g.lineTo(-s, 0); g.closePath();
      g.fillStyle = o.solid ? 'rgba(181,140,240,.85)' : 'rgba(181,140,240,.4)';
      g.fill();
      g.strokeStyle = o.solid ? '#e0d0ff' : '#8a5cc4'; g.lineWidth = 1.4; g.stroke();
      g.restore();
      label(a, o.model, s + 4);
    }
    for (const o of this.world.pallets) {
      const a = this.toScreen(o.x, o.z);
      const horiz = (o.yaw || 0) % 180 === 0;
      const w = (horiz ? 2.6 : .6) * sc, h = (horiz ? .6 : 2.6) * sc;
      g.fillStyle = COLORS.pallets; g.fillRect(a.x - w / 2, a.y - h / 2, w, h);
      g.strokeStyle = 'rgba(7,11,9,.8)'; g.lineWidth = 1.2; g.strokeRect(a.x - w / 2, a.y - h / 2, w, h);
      label(a, 'PAL', h / 2 + 3);
    }
    for (const o of this.world.windows) {
      const a = this.toScreen(o.x, o.z);
      const horiz = Math.abs(o.nz) > Math.abs(o.nx);
      const w = (horiz ? 1.8 : .5) * sc, h = (horiz ? .5 : 1.8) * sc;
      g.fillStyle = COLORS.windows; g.fillRect(a.x - w / 2, a.y - h / 2, w, h);
      g.strokeStyle = '#0b100d'; g.lineWidth = 1.2; g.strokeRect(a.x - w / 2, a.y - h / 2, w, h);
      g.strokeStyle = '#ded6c3'; g.lineWidth = 1.6;
      g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(a.x + o.nx * 1.6 * sc, a.y + o.nz * 1.6 * sc); g.stroke();
    }

    const ring = (hit, color, lw) => {
      if (!hit) return;
      const o = hit.o;
      g.strokeStyle = color; g.lineWidth = lw || 2;
      if (o.w != null) {
        const a = this.toScreen(o.x - .2, o.z - .2);
        g.strokeRect(a.x, a.y, (o.w + .4) * sc, (o.h + .4) * sc);
      } else {
        const a = this.toScreen(o.x, o.z);
        g.beginPath(); g.arc(a.x, a.y, Math.max(7, 1.1 * sc), 0, TAU); g.stroke();
      }
    };
    ring(this.hover, 'rgba(217,154,60,.55)', 1.6);
    for (const s of this.selection) ring(s, '#8fd14f', 2);
    if (this.marquee) {
      const m = this.marquee;
      const a = this.toScreen(Math.min(m.x0, m.x1), Math.min(m.z0, m.z1));
      const b = this.toScreen(Math.max(m.x0, m.x1), Math.max(m.z0, m.z1));
      g.fillStyle = 'rgba(143,209,79,.1)'; g.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
      g.strokeStyle = '#8fd14f'; g.lineWidth = 1.5; g.setLineDash([5, 4]);
      g.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y); g.setLineDash([]);
    }
    this.el.edZoom.textContent = Math.round(sc / 6 * 100) + '%';
  },

  download() {
    const blob = new Blob([JSON.stringify(this.world, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = (this.world.name || 'map').replace(/[^\wА-Яа-яЁё -]/g, '') + '.json';
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 400);
    if (this.onToast) this.onToast('JSON карты скачан', 'good');
  },

  openFile(file) {
    if (!file) return;
    const fr = new FileReader();
    fr.onload = () => {
      try {
        const data = JSON.parse(String(fr.result));
        this.push();
        this.world = data;
        if (!this.world.size) this.world.size = 100;
        for (const k of ['walls', 'cover', 'windows', 'pallets', 'gens', 'hooks', 'lockers',
          'chests', 'totems', 'hatches', 'gates', 'spawn_s', 'props']) {
          if (!Array.isArray(this.world[k])) this.world[k] = [];
        }
        if (!this.world.spawn_k) this.world.spawn_k = { x: this.world.size / 2, z: this.world.size - 8 };
        this.el.edName.value = this.world.name || file.name.replace(/\.json$/i, '');
        this.world.name = this.el.edName.value;
        this.el.edSize.value = this.world.size;
        this.el.edSizeVal.textContent = this.world.size;
        this.selection = []; this.touch(); this.fit();
        if (this.onToast) this.onToast('Карта загружена из файла', 'good');
      } catch (err) {
        if (this.onToast) this.onToast('Файл не читается: ' + err.message);
      }
      this.el.edFile.value = '';
    };
    fr.readAsText(file);
  },

  async loadServer() {
    try {
      const r = await fetch('/api/maps', { cache: 'no-store' });
      this.serverMaps = (await r.json()).maps || [];
    } catch (e) { this.serverMaps = []; }
    const box = this.el.edServer;
    if (!this.serverMaps.length) {
      box.innerHTML = '<div class="empty">Пока пусто. «Сохранить на сервер» — и карта появится здесь у всех.</div>';
      return;
    }
    box.innerHTML = this.serverMaps.map(m =>
      `<div class="row"><button data-load="${m.file}">${m.name}<div class="meta">${m.size}м · стен ${m.counts.walls} · паллет ${m.counts.pallets} · моделей ${m.counts.props || 0}</div></button>`
      + `<button class="del" data-del="${m.file}">×</button></div>`).join('');
    box.querySelectorAll('[data-load]').forEach(b => b.onclick = async () => {
      const r = await fetch('/api/maps/file/' + encodeURIComponent(b.dataset.load), { cache: 'no-store' });
      if (!r.ok) { if (this.onToast) this.onToast('Не удалось открыть карту'); return; }
      const j = await r.json();
      this.push(); this.world = j.world;
      if (!Array.isArray(this.world.props)) this.world.props = [];
      this.selection = [];
      this.el.edName.value = this.world.name;
      this.el.edSize.value = this.world.size;
      this.el.edSizeVal.textContent = this.world.size;
      this.touch(); this.fit();
      if (this.onToast) this.onToast('Карта «' + this.world.name + '» загружена', 'good');
    });
    box.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
      await fetch('/api/maps/delete/' + encodeURIComponent(b.dataset.del), { method: 'POST' });
      this.loadServer();
      if (this.onToast) this.onToast('Карта удалена с сервера', 'info');
    });
  },

  async saveServer() {
    const name = (this.el.edName.value || this.world.name || 'map').trim();
    this.world.name = name;
    const r = await fetch('/api/maps/save', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, world: this.world }),
    });
    const j = await r.json();
    if (j.error) { if (this.onToast) this.onToast(j.error); return; }
    this.dirty = false;
    this.loadServer(); this.refresh();
    if (this.onToast) this.onToast('Сохранено: ' + j.name, 'good');
  },

  apply() {
    const warns = this.validate(false);
    if (this.onApply) this.onApply(clone(this.world), warns);
  },
};