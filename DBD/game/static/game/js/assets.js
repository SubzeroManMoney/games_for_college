// game/static/game/js/assets.js
// Drop-in model/texture pipeline with graceful procedural fallback.
// Reads /api/assets, lazily pulls the loaders it actually needs, normalises
// scale/orientation, wires animation states, and clones per instance.
const THREE = window.THREE;

const CDN = 'https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/';
const SCRIPTS = {
  gltf: ['loaders/GLTFLoader.js'],
  fbx: ['libs/fflate.min.js', 'curves/NURBSUtils.js', 'curves/NURBSCurve.js', 'loaders/FBXLoader.js'],
  obj: ['loaders/OBJLoader.js'],
  skeleton: ['utils/SkeletonUtils.js'],
};

const DEFAULT_HEIGHT = {
  survivor: 1.85, monster_morok: 2.4, monster_kapkan: 2.35, monster_kolotun: 2.7,
  generator: 1.7, pallet: 1.5, locker: 2.2, chest: .75, totem: 1.4, totem_hex: 1.4,
  hook: 3, hatch: .3, gate: 5, window: 1.4, tree: 5, rock: 1.5, grave: 1.1,
  fence: 1, wall: 4, ground: 1, trap: .3,
};
const FALLBACK_CHAIN = {
  run: ['walk', 'idle'], walk: ['idle'], crouch: ['walk', 'idle'],
  crawl: ['idle'], attack: ['power', 'idle'], lunge: ['attack', 'power', 'idle'],
  hit: ['idle'], down: ['crawl', 'idle'], death: ['down', 'crawl', 'idle'],
  vault: ['run', 'idle'], interact: ['repair', 'idle'], repair: ['interact', 'idle'],
  heal: ['repair', 'idle'], carry: ['walk', 'idle'], carried: ['struggle', 'idle'],
  hooked: ['idle'], stun: ['hit', 'idle'], power: ['attack', 'idle'],
  working: ['idle'], done: ['idle'], open: ['idle'],
};
const ONESHOT = new Set(['attack', 'lunge', 'hit', 'down', 'death', 'vault', 'interact', 'power', 'stun', 'open']);

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src; s.async = false;
    s.onload = () => resolve(true);
    s.onerror = () => reject(new Error('не загрузился ' + src));
    document.head.appendChild(s);
  });
}

export const assets = {
  manifest: null,
  protos: {},          // entity -> {template, clips, config, format, source}
  textures: new Map(),
  fallbacks: new Map(),// entity -> factory()
  status: {},          // entity -> report row
  loaders: {},
  _scriptsDone: new Set(),
  _texLoader: null,
  onProgress: null,
  revision: 0,

  registerFallback(entity, factory) { this.fallbacks.set(entity, factory); },

  async fetchManifest() {
    const r = await fetch('/api/assets', { cache: 'no-store' });
    if (!r.ok) throw new Error('манифест недоступен');
    this.manifest = await r.json();
    for (const key of Object.keys(this.manifest.entities)) {
      if (!this.status[key]) this.status[key] = { entity: key };
    }
    for (const key of this.manifest.known) {
      if (!this.status[key]) this.status[key] = { entity: key };
    }
    return this.manifest;
  },

  async _ensure(kind) {
    if (this._scriptsDone.has(kind)) return true;
    const list = SCRIPTS[kind] || [];
    try {
      for (const rel of list) await loadScript(CDN + rel);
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
        (ev) => { if (ev.total && this.onProgress) this.onProgress(url, ev.loaded / ev.total); },
        reject);
    });
  },

  async texture(key, opts) {
    if (!key) return null;
    const cacheKey = key + '|' + JSON.stringify(opts || {});
    if (this.textures.has(cacheKey)) return this.textures.get(cacheKey);
    const url = this.manifest && this.manifest.textures[key.toLowerCase()];
    if (!url) return null;
    if (!this._texLoader) this._texLoader = new THREE.TextureLoader();
    const p = new Promise((resolve) => {
      this._texLoader.load(url, (t) => {
        t.wrapS = t.wrapT = (opts && opts.repeat) ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
        if (opts && opts.repeat) t.repeat.set(opts.repeat[0], opts.repeat[1]);
        if (opts && opts.srgb) t.encoding = THREE.sRGBEncoding;
        t.anisotropy = 4;
        t.flipY = !(opts && opts.noFlip);
        resolve(t);
      }, undefined, () => resolve(null));
    });
    this.textures.set(cacheKey, p);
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

  _normalise(root, entity, cfg) {
    root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root);
    const size = new THREE.Vector3(); box.getSize(size);
    const target = cfg.height || DEFAULT_HEIGHT[entity] || 1.8;
    const cur = Math.max(size.y, 1e-4);
    const scale = target / cur;
    const wrap = new THREE.Group();
    wrap.add(root);
    root.scale.multiplyScalar(scale);
    root.updateMatrixWorld(true);
    const b2 = new THREE.Box3().setFromObject(root);
    const c2 = new THREE.Vector3(); b2.getCenter(c2);
    root.position.x -= c2.x;
    root.position.z -= c2.z;
    if (cfg.ground !== false) root.position.y -= b2.min.y;
    if (cfg.yaw) root.rotation.y += cfg.yaw * Math.PI / 180;
    if (Array.isArray(cfg.offset)) {
      root.position.x += cfg.offset[0] || 0;
      root.position.y += cfg.offset[1] || 0;
      root.position.z += cfg.offset[2] || 0;
    }
    wrap.userData.height = target;
    return wrap;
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
    if (main && main.animations) main.animations.forEach((c) => push(c.name, c));
    for (const [state, obj] of extra) {
      const list = (obj && obj.animations) || [];
      if (list.length) clips.set(state, list[0]);
    }
    if (cfg.clips) {
      for (const st in cfg.clips) {
        const c = clips.get('name:' + cfg.clips[st]);
        if (c) clips.set(st, c);
      }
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
    const ok = await this._ensure(fmt === 'glb' || fmt === 'gltf' ? 'gltf' : fmt);
    if (!ok || !this._loaderFor(fmt)) {
      row.source = 'заглушка'; row.custom = false;
      row.reason = 'загрузчик ' + fmt + ' недоступен';
      return null;
    }
    if (fmt === 'fbx' || fmt === 'glb' || fmt === 'gltf') await this._ensure('skeleton');
    let main;
    try {
      main = await this._load(info.model, fmt);
    } catch (e) {
      row.source = 'заглушка'; row.custom = false;
      row.error = 'модель не читается: ' + (e.message || e);
      return null;
    }
    const root = (main.scene || main);
    const extra = [];
    const cfg = info.config || {};
    const animFiles = Object.assign({}, info.anims || {});
    if (cfg.animFiles) {
      for (const st in cfg.animFiles) {
        const rel = cfg.animFiles[st];
        animFiles[st] = rel.startsWith('/') ? rel : (info.model.replace(/[^/]+$/, '') + rel);
      }
    }
    for (const state in animFiles) {
      const url = animFiles[state];
      const afmt = (url.split('.').pop() || '').toLowerCase();
      const need = afmt === 'fbx' ? 'fbx' : (afmt === 'obj' ? 'obj' : 'gltf');
      const ready = await this._ensure(need);
      if (!ready) continue;
      try {
        const a = await this._load(url, afmt);
        extra.push([state, a.scene ? a : a]);
      } catch (e) { /* skip broken clip, keep the rest */ }
    }

    const clips = this._collectClips(entity, main, extra);
    const tex = await this.textureSet(entity, cfg);
    let meshCount = 0, tris = 0;
    root.traverse((o) => {
      if (!o.isMesh) return;
      meshCount++;
      o.castShadow = cfg.castShadow !== false;
      o.receiveShadow = true;
      if (o.geometry && o.geometry.index) tris += o.geometry.index.count / 3;
      else if (o.geometry && o.geometry.attributes.position) tris += o.geometry.attributes.position.count / 3;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      mats.forEach((m) => {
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

    const wrapped = this._normalise(root, entity, cfg);
    const proto = {
      template: wrapped, clips, config: cfg, format: fmt,
      source: info.model, skinned: !!root.getObjectByProperty('isSkinnedMesh', true),
    };
    this.protos[entity] = proto;
    row.source = info.model.split('/').slice(-2).join('/');
    row.custom = true;
    row.format = fmt;
    row.mb = info.bytes ? +(info.bytes / 1048576).toFixed(2) : null;
    row.meshes = meshCount;
    row.tris = Math.round(tris);
    row.skinned = proto.skinned;
    row.states = [...clips.keys()].filter(k => !k.startsWith('name:'));
    row.error = null;
    row.reason = null;
    return proto;
  },

  async preload(list) {
    if (!this.manifest) await this.fetchManifest();
    const jobs = list.filter(e => this.manifest.entities[e] && this.manifest.entities[e].model);
    let done = 0;
    for (const e of jobs) {
      await this.loadEntity(e);
      done++;
      if (this.onProgress) this.onProgress(e, done / Math.max(1, jobs.length));
    }
    this.revision++;
    return jobs.length;
  },

  /** Returns {root, play, update, custom}. Always returns something usable. */
  spawn(entity, opts) {
    const o = opts || {};
    const proto = this.protos[entity];
    if (proto) {
      let root;
      const SU = THREE.SkeletonUtils;
      if (proto.skinned && SU && SU.clone) root = SU.clone(proto.template);
      else root = proto.template.clone(true);
      root.traverse((n) => {
        if (n.isMesh) {
          n.castShadow = true; n.receiveShadow = true;
          if (n.material) {
            n.material = Array.isArray(n.material) ? n.material.map(m => m.clone()) : n.material.clone();
          }
        }
      });
      const mixer = new THREE.AnimationMixer(root);
      const actions = new Map();
      const cfg = proto.config || {};
      for (const [state, clip] of proto.clips) {
        if (state.startsWith('name:')) continue;
        let target = clip;
        if (proto.skinned) target = clip;
        const act = mixer.clipAction(target);
        const loop = (cfg.loop && cfg.loop[state] === false) || ONESHOT.has(state);
        act.loop = loop ? THREE.LoopOnce : THREE.LoopRepeat;
        act.clampWhenFinished = loop;
        actions.set(state, act);
      }
      let current = null, currentName = '';
      const resolve = (state) => {
        if (actions.has(state)) return state;
        for (const alt of (FALLBACK_CHAIN[state] || [])) if (actions.has(alt)) return alt;
        return actions.has('idle') ? 'idle' : (actions.keys().next().value || null);
      };
      const play = (state, fade) => {
        if (!state) return;
        const key = resolve(state);
        if (!key || key === currentName) return;
        const next = actions.get(key);
        if (!next) return;
        const speed = (cfg.speed && cfg.speed[state]) || 1;
        next.timeScale = speed;
        next.reset();
        next.enabled = true;
        next.setEffectiveWeight(1);
        if (current && fade !== 0) next.crossFadeFrom(current, fade == null ? .18 : fade, false);
        next.play();
        current = next; currentName = key;
      };
      if (actions.size) play(o.state || 'idle', 0);
      return {
        root, custom: true, play,
        update: (dt) => mixer.update(dt),
        states: [...actions.keys()],
      };
    }
    const factory = this.fallbacks.get(entity);
    const root = factory ? factory(o) : new THREE.Group();
    return { root, custom: false, play: () => {}, update: () => {}, states: [] };
  },

  report() {
    const known = (this.manifest && this.manifest.known) || Object.keys(this.status);
    return known.map((e) => {
      const r = this.status[e] || { entity: e };
      const info = this.manifest && this.manifest.entities[e];
      return Object.assign({
        entity: e, custom: false, source: 'заглушка',
        reason: info ? (info.model ? '' : 'в папке нет модели') : 'папка не найдена',
        states: [], animFiles: info ? Object.keys(info.anims || {}) : [],
        hasConfig: !!(info && info.config && Object.keys(info.config).length),
      }, r);
    });
  },

  reset() {
    this.protos = {};
    this.textures.clear();
    this.status = {};
    this.revision++;
  },
};