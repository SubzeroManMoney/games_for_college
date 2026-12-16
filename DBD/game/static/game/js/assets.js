// game/static/game/js/assets.js
// Пайплайн моделей: заглушки, файлы, браузерные правки, переназначение клипов,
// поправки поз, вид от первого лица и якоря тела (переноска / крюк / лежит).
const THREE = window.THREE;

const CDN = 'https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/';
const SCRIPTS = {
  gltf: ['loaders/GLTFLoader.js'],
  fbx: ['libs/fflate.min.js', 'curves/NURBSUtils.js', 'curves/NURBSCurve.js', 'loaders/FBXLoader.js'],
  obj: ['loaders/OBJLoader.js'],
  skeleton: ['utils/SkeletonUtils.js'],
};
export const DEFAULT_HEIGHT = {
  survivor: 1.85, monster_morok: 2.4, monster_kapkan: 2.35, monster_kolotun: 2.7,
  generator: 1.7, pallet: 1.5, locker: 2.2, chest: .75, totem: 1.4, totem_hex: 1.4,
  hook: 3, hatch: .3, gate: 5, window: 1.4, tree: 5, rock: 1.5, grave: 1.1,
  fence: 1, wall: 4, ground: 1, trap: .3, lantern_post: 2.5, shrine: 2.2,
  cart: 1.1, stump: .8, reed_clump: 1.3, barrel: 1, crate: .85, bones: .3,
};
export const GAME_STATES = ['idle', 'walk', 'run', 'crouch', 'crawl', 'attack', 'lunge',
  'hit', 'down', 'death', 'vault', 'interact', 'repair', 'heal', 'carry', 'carried',
  'hooked', 'stun', 'power', 'working', 'done', 'open'];
const FALLBACK_CHAIN = {
  run: ['walk', 'idle'], walk: ['idle'], crouch: ['walk', 'idle'],
  crawl: ['down', 'idle'], attack: ['power', 'idle'], lunge: ['attack', 'power', 'idle'],
  hit: ['idle'], down: ['crawl', 'idle'], death: ['down', 'crawl', 'idle'],
  vault: ['run', 'idle'], interact: ['repair', 'idle'], repair: ['interact', 'idle'],
  heal: ['repair', 'idle'], carry: ['walk', 'idle'], carried: ['struggle', 'idle'],
  struggle: ['carried', 'idle'], hooked: ['idle'], stun: ['hit', 'idle'],
  power: ['attack', 'idle'], working: ['idle'], done: ['idle'], open: ['idle'],
};
const ONESHOT = new Set(['attack', 'lunge', 'hit', 'down', 'death', 'vault', 'interact', 'power', 'stun', 'open']);
const POSE_STATES = new Set(['down', 'crawl', 'hooked', 'carried', 'death']);

export const BLANK_POSE = () => ({ ox: 0, oy: 0, oz: 0, pitch: 0, yaw: 0, roll: 0, scale: 1 });
export const BLANK_ANCHOR = (kind = 'carry') => (
  kind === 'hook' ? { ox: 0, oy: 0, oz: -.62, pitch: 6, yaw: 0, roll: 0 }
    : kind === 'lie' ? { ox: 0, oy: 0, oz: 0, pitch: 0, yaw: 0, roll: 0 }
      : { ox: 0, oy: 1.35, oz: -.35, pitch: 78, yaw: 0, roll: 0 });
export const AUTO_FP = (h = 2.4) => ({
  x: 0, y: -(h * .86), z: .22, pitch: 0, yaw: 0, roll: 0,
  scale: 1, spread: 1, bob: 1, sway: 1, punch: 1,
});
export const BLANK_OVERRIDE = () => ({
  yaw: 0, pitch: 0, roll: 0, scale: 1, ox: 0, oy: 0, oz: 0,
  ground: true, shadow: true, tint: '',
  clips: {}, poses: {}, fp: null, carry: null, hook: null, lie: null,
});

const deg = d => d * Math.PI / 180;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src; s.async = false;
    s.onload = () => resolve(true);
    s.onerror = () => reject(new Error('не загрузился ' + src));
    document.head.appendChild(s);
  });
}

/** Единая математика якорей для игры и для превью ателье. */
export function anchorPlacement(kind, baseYaw, a, hangY = 2.74, lieY = .34) {
  const s = Math.sin(baseYaw), c = Math.cos(baseYaw);
  if (kind === 'carry') {
    return {
      x: a.ox * c + a.oz * s, y: a.oy, z: -a.ox * s + a.oz * c,
      rx: deg(a.pitch), ry: baseYaw + Math.PI + deg(a.yaw), rz: deg(a.roll),
    };
  }
  if (kind === 'hook') {
    return { x: a.ox, y: hangY + a.oy, z: a.oz,
      rx: deg(a.pitch), ry: Math.PI + deg(a.yaw), rz: deg(a.roll) };
  }
  return { x: a.ox, y: lieY + a.oy, z: a.oz,
    rx: deg(a.pitch) + .1, ry: baseYaw + Math.PI + deg(a.yaw), rz: Math.PI / 2 * .94 + deg(a.roll) };
}

export const assets = {
  manifest: null, protos: {}, textures: new Map(), fallbacks: new Map(), status: {},
  overrides: {}, writable: false, adminToken: null,
  _scriptsDone: new Set(), _texLoader: null, onProgress: null, revision: 0,

  registerFallback(entity, factory) { this.fallbacks.set(entity, factory); },
  setAdminToken(t) { this.adminToken = t || null; },

  list() {
    const set = new Set(this.fallbacks.keys());
    if (this.manifest) for (const [k, v] of Object.entries(this.manifest.entities || {})) if (v.model) set.add(k);
    set.delete('ground'); set.delete('wall');
    return [...set].sort();
  },

  raw(entity) { return this.overrides[entity] || {}; },

  override(entity) {
    const r = this.raw(entity);
    return {
      yaw: r.yaw || 0, pitch: r.pitch || 0, roll: r.roll || 0, scale: r.scale == null ? 1 : r.scale,
      ox: r.ox || 0, oy: r.oy || 0, oz: r.oz || 0,
      ground: r.ground !== false, shadow: r.shadow !== false, tint: r.tint || '',
      clips: Object.assign({}, r.clips || {}),
      poses: Object.assign({}, r.poses || {}),
      fp: r.fp ? Object.assign({}, r.fp) : null,
      carry: Object.assign(BLANK_ANCHOR('carry'), r.carry || {}),
      hook: Object.assign(BLANK_ANCHOR('hook'), r.hook || {}),
      lie: Object.assign(BLANK_ANCHOR('lie'), r.lie || {}),
    };
  },

  height(entity) {
    const proto = this.protos[entity];
    const cfg = (proto && proto.config) || (this.manifest && this.manifest.entities[entity] || {}).config || {};
    return cfg.height || DEFAULT_HEIGHT[entity] || 1.8;
  },

  fp(entity) { return Object.assign(AUTO_FP(this.height(entity)), this.raw(entity).fp || {}); },
  anchor(entity, kind) { return Object.assign(BLANK_ANCHOR(kind), this.raw(entity)[kind] || {}); },
  carry(entity) { return this.anchor(entity, 'carry'); },
  pose(entity, state) {
    const p = (this.raw(entity).poses || {})[state];
    return p ? Object.assign(BLANK_POSE(), p) : null;
  },
  clipNames(entity) {
    const proto = this.protos[entity];
    if (!proto) return [];
    return [...proto.clips.keys()].filter(k => k.startsWith('name:')).map(k => k.slice(5));
  },

  setOverride(entity, o) {
    const out = {
      yaw: o.yaw || 0, pitch: o.pitch || 0, roll: o.roll || 0,
      scale: o.scale == null ? 1 : o.scale,
      ox: o.ox || 0, oy: o.oy || 0, oz: o.oz || 0,
      ground: o.ground !== false, shadow: o.shadow !== false, tint: o.tint || '',
    };
    if (o.clips && Object.keys(o.clips).length) out.clips = Object.assign({}, o.clips);
    const poses = {};
    for (const k of Object.keys(o.poses || {})) {
      const p = o.poses[k];
      const b = BLANK_POSE();
      if (p && !Object.keys(b).every(x => Math.abs((p[x] || 0) - b[x]) < 1e-6)) poses[k] = p;
    }
    if (Object.keys(poses).length) out.poses = poses;
    if (o.fp) {
      const auto = AUTO_FP(this.height(entity));
      if (!Object.keys(auto).every(k => Math.abs((o.fp[k] || 0) - auto[k]) < 1e-4)) out.fp = Object.assign({}, o.fp);
    }
    for (const kind of ['carry', 'hook', 'lie']) {
      if (!o[kind]) continue;
      const b = BLANK_ANCHOR(kind);
      if (!Object.keys(b).every(k => Math.abs((o[kind][k] || 0) - b[k]) < 1e-4)) out[kind] = Object.assign({}, o[kind]);
    }
    const plain = (out.yaw === 0 && out.pitch === 0 && out.roll === 0 && out.scale === 1
      && out.ox === 0 && out.oy === 0 && out.oz === 0 && out.ground && out.shadow && !out.tint
      && !out.clips && !out.poses && !out.fp && !out.carry && !out.hook && !out.lie);
    if (plain) delete this.overrides[entity];
    else this.overrides[entity] = out;
    this.revision++;
    return out;
  },

  async pushOverride(entity, data) {
    if (!this.adminToken) throw new Error('нужен вход в панель');
    const r = await fetch('/api/assets/override', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Morok-Admin': this.adminToken },
      body: JSON.stringify({ entity, data: data || this.raw(entity) }),
    });
    const j = await r.json();
    if (j.error) throw new Error(j.error);
    this.overrides = j.overrides || {};
    this.revision++;
    return this.overrides;
  },

  async fetchManifest() {
    const r = await fetch('/api/assets', { cache: 'no-store' });
    if (!r.ok) throw new Error('манифест недоступен');
    this.manifest = await r.json();
    this.overrides = this.manifest.overrides || {};
    this.writable = !!this.manifest.writable;
    for (const k of Object.keys(this.manifest.entities)) if (!this.status[k]) this.status[k] = { entity: k };
    for (const k of this.manifest.known) if (!this.status[k]) this.status[k] = { entity: k };
    return this.manifest;
  },

  async _ensure(kind) {
    if (this._scriptsDone.has(kind)) return true;
    try {
      for (const rel of (SCRIPTS[kind] || [])) await loadScript(CDN + rel);
      this._scriptsDone.add(kind);
      return true;
    } catch (e) {
      this.status['_loader_' + kind] = { entity: 'загрузчик ' + kind, error: String(e.message || e) };
      return false;
    }
  },

  _loaderFor(fmt) {
    if (fmt === 'glb' || fmt === 'gltf') return new THREE.GLTFLoader();
    if (fmt === 'fbx') return new THREE.FBXLoader();
    if (fmt === 'obj') return new THREE.OBJLoader();
    return null;
  },

  _load(url, fmt) {
    return new Promise((resolve, reject) => {
      const loader = this._loaderFor(fmt);
      if (!loader) { reject(new Error('нет загрузчика для ' + fmt)); return; }
      loader.load(url, resolve,
        ev => { if (ev.total && this.onProgress) this.onProgress(url, ev.loaded / ev.total); }, reject);
    });
  },

  async texture(key, opts) {
    if (!key) return null;
    const ck = key + '|' + JSON.stringify(opts || {});
    if (this.textures.has(ck)) return this.textures.get(ck);
    const url = this.manifest && this.manifest.textures[key.toLowerCase()];
    if (!url) return null;
    if (!this._texLoader) this._texLoader = new THREE.TextureLoader();
    const p = new Promise(resolve => {
      this._texLoader.load(url, t => {
        t.wrapS = t.wrapT = (opts && opts.repeat) ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
        if (opts && opts.repeat) t.repeat.set(opts.repeat[0], opts.repeat[1]);
        if (opts && opts.srgb) t.encoding = THREE.sRGBEncoding;
        t.anisotropy = 4;
        resolve(t);
      }, undefined, () => resolve(null));
    });
    this.textures.set(ck, p);
    return p;
  },

  async textureSet(baseKey, cfg, repeat) {
    const t = (cfg && cfg.textures) || {};
    const key = t.base || baseKey;
    const [map, normalMap, roughnessMap, metalnessMap, emissiveMap] = await Promise.all([
      this.texture(key, { srgb: true, repeat }),
      this.texture(t.normal || (key + '_normal'), { repeat }),
      this.texture(t.rough || (key + '_rough'), { repeat }),
      this.texture(t.metal || (key + '_metal'), { repeat }),
      this.texture(t.emissive || (key + '_emissive'), { srgb: true, repeat }),
    ]);
    if (!map && !normalMap && !roughnessMap && !metalnessMap && !emissiveMap) return null;
    return { map, normalMap, roughnessMap, metalnessMap, emissiveMap };
  },

  _collectClips(entity, main, extra) {
    const clips = new Map();
    const cfg = (this.manifest.entities[entity] || {}).config || {};
    const push = (name, clip) => {
      if (!clip) return;
      const low = String(name).toLowerCase();
      let state = null;
      const aliases = this.manifest.aliases || {};
      for (const st in aliases) {
        if (state) break;
        for (const k of aliases[st]) if (low.includes(k)) { state = st; break; }
      }
      if (state && !clips.has(state)) clips.set(state, clip);
      clips.set('name:' + name, clip);
    };
    if (main && main.animations) main.animations.forEach(c => push(c.name, c));
    for (const [state, obj] of extra) {
      const list = (obj && obj.animations) || [];
      if (list.length) {
        clips.set(state, list[0]);
        list.forEach(c => { if (!clips.has('name:' + c.name)) clips.set('name:' + c.name, c); });
      }
    }
    if (cfg.clips) for (const st in cfg.clips) {
      const c = clips.get('name:' + cfg.clips[st]);
      if (c) clips.set(st, c);
    }
    return clips;
  },

  async loadEntity(entity) {
    if (this.protos[entity]) return this.protos[entity];
    const info = this.manifest && this.manifest.entities[entity];
    const row = this.status[entity] || (this.status[entity] = { entity });
    row.entity = entity;
    if (!info || !info.model) {
      row.source = 'заглушка'; row.custom = false;
      row.reason = info ? 'в папке нет модели' : 'папка не найдена';
      return null;
    }
    const fmt = info.format;
    if (!await this._ensure(fmt === 'glb' || fmt === 'gltf' ? 'gltf' : fmt) || !this._loaderFor(fmt)) {
      row.source = 'заглушка'; row.custom = false;
      row.reason = 'загрузчик ' + fmt + ' недоступен';
      return null;
    }
    if (fmt !== 'obj') await this._ensure('skeleton');
    let main;
    try { main = await this._load(info.model, fmt); }
    catch (e) {
      row.source = 'заглушка'; row.custom = false;
      row.error = 'модель не читается: ' + (e.message || e);
      return null;
    }
    const raw = main.scene || main;
    const extra = [];
    const cfg = info.config || {};
    const animFiles = Object.assign({}, info.anims || {});
    if (cfg.animFiles) for (const st in cfg.animFiles) {
      const rel = cfg.animFiles[st];
      animFiles[st] = rel.startsWith('/') ? rel : (info.model.replace(/[^/]+$/, '') + rel);
    }
    for (const state in animFiles) {
      const url = animFiles[state];
      const afmt = (url.split('.').pop() || '').toLowerCase();
      if (!await this._ensure(afmt === 'fbx' ? 'fbx' : afmt === 'obj' ? 'obj' : 'gltf')) continue;
      try { const a = await this._load(url, afmt); extra.push([state, a.scene ? a : a]); }
      catch (e) { /* битый клип пропускаем */ }
    }
    const clips = this._collectClips(entity, main, extra);
    const tex = await this.textureSet(entity, cfg);
    let meshCount = 0, tris = 0;
    raw.traverse(o => {
      if (!o.isMesh) return;
      meshCount++;
      o.castShadow = cfg.castShadow !== false;
      o.receiveShadow = true;
      if (o.geometry && o.geometry.index) tris += o.geometry.index.count / 3;
      else if (o.geometry && o.geometry.attributes.position) tris += o.geometry.attributes.position.count / 3;
      (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => {
        if (!m) return;
        if (tex) {
          if (tex.map && !m.map) m.map = tex.map;
          if (tex.normalMap) m.normalMap = tex.normalMap;
          if (tex.roughnessMap) m.roughnessMap = tex.roughnessMap;
          if (tex.metalnessMap) m.metalnessMap = tex.metalnessMap;
          if (tex.emissiveMap) { m.emissiveMap = tex.emissiveMap; m.emissive = new THREE.Color(0xffffff); m.emissiveIntensity = 1; }
        }
        if (cfg.tint && m.color) m.color.multiply(new THREE.Color(cfg.tint));
        m.needsUpdate = true;
      });
    });
    raw.updateMatrixWorld(true);
    const proto = {
      raw, clips, config: cfg, format: fmt, source: info.model,
      skinned: !!raw.getObjectByProperty('isSkinnedMesh', true),
      height: cfg.height || DEFAULT_HEIGHT[entity] || 1.8,
      base: { s: raw.scale.clone(), p: raw.position.clone(), r: raw.rotation.clone() },
    };
    this.protos[entity] = proto;
    row.source = info.model.split('/').slice(-2).join('/');
    row.custom = true; row.format = fmt;
    row.mb = info.bytes ? +(info.bytes / 1048576).toFixed(2) : null;
    row.meshes = meshCount; row.tris = Math.round(tris); row.skinned = proto.skinned;
    row.states = [...clips.keys()].filter(k => !k.startsWith('name:'));
    row.error = null; row.reason = null;
    return proto;
  },

  async preload(list) {
    if (!this.manifest) await this.fetchManifest();
    const jobs = list.filter(e => this.manifest.entities[e] && this.manifest.entities[e].model);
    let done = 0;
    for (const e of jobs) {
      await this.loadEntity(e);
      if (this.onProgress) this.onProgress(e, ++done / Math.max(1, jobs.length));
    }
    this.revision++;
    return jobs.length;
  },

  retransform(wrap, entity) {
    const u = wrap.userData;
    const raw = u.raw, base = u.base;
    if (!raw || !base) return;
    const proto = this.protos[entity];
    const cfg = (proto && proto.config) || (this.manifest && this.manifest.entities[entity] || {}).config || {};
    const o = this.override(entity);
    raw.scale.copy(base.s);
    raw.position.copy(base.p);
    raw.rotation.copy(base.r);
    raw.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(raw);
    const size = new THREE.Vector3(); box.getSize(size);
    raw.scale.multiplyScalar((cfg.height || DEFAULT_HEIGHT[entity] || 1.8) / Math.max(size.y, 1e-4));
    if (cfg.yaw) raw.rotation.y += deg(cfg.yaw);
    raw.scale.multiplyScalar(o.scale);
    raw.rotation.x += deg(o.pitch);
    raw.rotation.y += deg(o.yaw);
    raw.rotation.z += deg(o.roll);
    raw.updateMatrixWorld(true);
    const b2 = new THREE.Box3().setFromObject(raw);
    const c2 = new THREE.Vector3(); b2.getCenter(c2);
    raw.position.x -= c2.x;
    raw.position.z -= c2.z;
    if (o.ground && cfg.ground !== false) raw.position.y -= b2.min.y;
    else raw.position.y -= c2.y;
    if (Array.isArray(cfg.offset)) {
      raw.position.x += cfg.offset[0] || 0;
      raw.position.y += cfg.offset[1] || 0;
      raw.position.z += cfg.offset[2] || 0;
    }
    raw.position.x += o.ox; raw.position.y += o.oy; raw.position.z += o.oz;
    raw.updateMatrixWorld(true);
    u.rest = { p: raw.position.clone(), r: raw.rotation.clone(), s: raw.scale.clone() };
    u.poseState = null;
    const b3 = new THREE.Box3().setFromObject(raw);
    const s3 = new THREE.Vector3(); b3.getSize(s3);
    u.dims = { w: +s3.x.toFixed(2), h: +s3.y.toFixed(2), d: +s3.z.toFixed(2) };
    u.height = s3.y;
    for (const rec of (u.mats || [])) {
      const m = rec.mat;
      if (!m || !m.color) continue;
      m.color.copy(rec.color);
      if (o.tint) m.color.multiply(new THREE.Color(o.tint));
      m.needsUpdate = true;
    }
    wrap.traverse(n => {
      if (!n.isMesh) return;
      if (n.name === 'stain' || n.userData.noVeil) return;
      n.castShadow = o.shadow && cfg.castShadow !== false;
      n.receiveShadow = true;
    });
    this.applyPose(wrap, entity, u.poseState);
  },

  applyPose(wrap, entity, state) {
    const u = wrap.userData;
    if (!u.raw || !u.rest) return;
    if (u.poseState === state) return;
    u.poseState = state;
    const p = (state && this.pose(entity, state)) || BLANK_POSE();
    u.raw.position.set(u.rest.p.x + p.ox, u.rest.p.y + p.oy, u.rest.p.z + p.oz);
    u.raw.rotation.set(u.rest.r.x + deg(p.pitch), u.rest.r.y + deg(p.yaw), u.rest.r.z + deg(p.roll));
    u.raw.scale.copy(u.rest.s).multiplyScalar(p.scale);
  },

  spawn(entity, opts) {
    const o = opts || {};
    const proto = this.protos[entity];
    let raw, skinned = false, clips = null, cfg = {};
    if (proto) {
      const SU = THREE.SkeletonUtils;
      proto.raw.scale.copy(proto.base.s);
      proto.raw.position.copy(proto.base.p);
      proto.raw.rotation.copy(proto.base.r);
      raw = (proto.skinned && SU && SU.clone) ? SU.clone(proto.raw) : proto.raw.clone(true);
      skinned = proto.skinned; clips = proto.clips; cfg = proto.config || {};
    } else {
      const factory = this.fallbacks.get(entity);
      raw = factory ? factory(o) : new THREE.Group();
    }
    raw.traverse(n => {
      if (!n.isMesh) return;
      if (n.material) n.material = Array.isArray(n.material) ? n.material.map(m => m.clone()) : n.material.clone();
      // Скелетная анимация выходит за границы bind-позы — иначе части тела
      // исчезают при определённых углах камеры.
      if (o.noCull || n.isSkinnedMesh || (n.geometry && n.geometry.morphAttributes
        && Object.keys(n.geometry.morphAttributes).length)) n.frustumCulled = false;
    });
    raw.updateMatrixWorld(true);
    const wrap = new THREE.Group();
    Object.assign(wrap.userData, raw.userData || {});
    wrap.add(raw);
    Object.assign(wrap.userData, {
      raw, entity, skinned,
      base: { s: raw.scale.clone(), p: raw.position.clone(), r: raw.rotation.clone() },
      mats: [],
    });
    wrap.traverse(n => {
      if (!n.isMesh) return;
      (Array.isArray(n.material) ? n.material : [n.material]).forEach(m => {
        if (m && m.color) wrap.userData.mats.push({ mat: m, color: m.color.clone() });
      });
    });
    let meshCount = 0;
    raw.traverse(n => { if (n.isMesh) meshCount++; });
    this.retransform(wrap, entity);

    if (clips && clips.size) {
      const mixer = new THREE.AnimationMixer(wrap);
      const ov = this.override(entity);
      const byName = new Map();
      for (const [k, c] of clips) if (k.startsWith('name:')) byName.set(k.slice(5), c);
      const actions = new Map();
      const sources = new Map();
      for (const state of GAME_STATES) {
        let clip = null, src = '';
        const forced = ov.clips[state];
        if (forced && byName.has(forced)) { clip = byName.get(forced); src = forced; }
        else if (clips.has(state)) { clip = clips.get(state); src = clip.name; }
        if (!clip) continue;
        const act = mixer.clipAction(clip);
        const loop = (cfg.loop && cfg.loop[state] === false) || ONESHOT.has(state);
        act.loop = loop ? THREE.LoopOnce : THREE.LoopRepeat;
        act.clampWhenFinished = loop;
        actions.set(state, act);
        sources.set(state, src);
      }
      let current = null, currentName = '', requested = '';
      let globalSpeed = 1, forceLoop = null, autoIdle = true;
      const resolve = state => {
        if (actions.has(state)) return state;
        for (const alt of (FALLBACK_CHAIN[state] || [])) if (actions.has(alt)) return alt;
        return actions.has('idle') ? 'idle' : (actions.keys().next().value || null);
      };
      const start = (key, fade) => {
        const next = actions.get(key);
        if (!next) return;
        next.timeScale = ((cfg.speed && cfg.speed[requested]) || 1) * globalSpeed;
        if (forceLoop != null) {
          next.loop = forceLoop ? THREE.LoopRepeat : THREE.LoopOnce;
          next.clampWhenFinished = !forceLoop;
        }
        next.reset(); next.enabled = true; next.paused = false;
        next.setEffectiveWeight(1); next.setEffectiveTimeScale(next.timeScale);
        if (current && current !== next && fade) next.crossFadeFrom(current, fade, false);
        next.play();
        current = next; currentName = key;
      };
      const play = (state, fade) => {
        if (!state) return;
        requested = state;
        const key = resolve(state);
        if (!key) return;
        if (key === currentName) {
          if (current && !current.isRunning() && !ONESHOT.has(requested)) start(key, fade);
          return;
        }
        start(key, fade == null ? .16 : fade);
      };
      const solo = (state) => {
        requested = state;
        const key = resolve(state);
        if (!key) return;
        for (const a of actions.values()) { a.stop(); a.enabled = false; a.setEffectiveWeight(0); }
        current = null; currentName = '';
        start(key, 0);
      };
      mixer.addEventListener('finished', () => {
        if (!autoIdle || forceLoop === true) return;
        const idle = resolve('idle');
        if (idle) { requested = 'idle'; start(idle, .14); }
      });
      if (actions.size) solo(o.state || 'idle');
      return {
        root: wrap, custom: true, empty: meshCount === 0, play, solo,
        force: s => solo(s),
        has: s => actions.has(s), hasPose: s => actions.has(s) && POSE_STATES.has(s),
        update: dt => mixer.update(dt), states: [...actions.keys()],
        source: s => sources.get(s) || '',
        height: wrap.userData.height, get current() { return requested; },
        setAutoIdle(v) { autoIdle = !!v; },
        info() {
          if (!current) return null;
          const d = current.getClip().duration || 0;
          return { name: currentName, requested, source: sources.get(currentName) || current.getClip().name,
            duration: d, time: current.time, frac: d ? clamp((current.time % d) / d, 0, 1) : 0,
            paused: current.paused, loop: current.loop === THREE.LoopRepeat,
            speed: current.timeScale, running: current.isRunning() };
        },
        seek(frac) {
          if (!current) return;
          const d = current.getClip().duration || 0;
          current.time = clamp(frac, 0, 1) * d;
          mixer.update(0);
        },
        setSpeed(v) {
          globalSpeed = clamp(v, .05, 4);
          if (current) current.timeScale = ((cfg.speed && cfg.speed[requested]) || 1) * globalSpeed;
        },
        setPaused(v) { if (current) current.paused = !!v; },
        setLoop(v) {
          forceLoop = v == null ? null : !!v;
          if (current && forceLoop != null) {
            current.loop = forceLoop ? THREE.LoopRepeat : THREE.LoopOnce;
            current.clampWhenFinished = !forceLoop;
            current.reset(); current.play();
          }
        },
      };
    }
    return {
      root: wrap, custom: false, empty: meshCount === 0,
      play: () => {}, solo: () => {}, force: () => {}, has: () => false, hasPose: () => false,
      update: () => {}, states: [], source: () => '', height: wrap.userData.height, current: '',
      setAutoIdle: () => {}, info: () => null, seek: () => {}, setSpeed: () => {},
      setPaused: () => {}, setLoop: () => {},
    };
  },

  report() {
    const known = this.manifest ? [...new Set([...this.manifest.known, ...this.list()])] : this.list();
    return known.map(e => {
      const r = this.status[e] || { entity: e };
      const info = this.manifest && this.manifest.entities[e];
      return Object.assign({
        entity: e, custom: false, source: 'заглушка',
        reason: info ? (info.model ? '' : 'в папке нет модели') : 'папка не найдена',
        states: [], animFiles: info ? Object.keys(info.anims || {}) : [],
        hasConfig: !!(info && info.config && Object.keys(info.config).length),
      }, r, { override: this.overrides[e] || null });
    });
  },

  reset() { this.protos = {}; this.textures.clear(); this.status = {}; this.revision++; },
};