// game/static/game/js/portraits.js
// Портреты — статичные рендеры настоящих 3D-моделей с выбранным клипом,
// кадром и цветом основного/контрового света.
const THREE = window.THREE;
import { assets } from './assets.js';

const W = 260, H = 302;
const cache = new Map();
const pending = new Map();

export const portraits = {
  renderer: null, scene: null, camera: null, inst: null, forest: null,
  key: null, rim: null, fill: null, ground: null, ready: false,

  _build() {
    if (this.renderer) return;
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    this.renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: false, preserveDrawingBuffer: true });
    this.renderer.setSize(W, H, false);
    this.renderer.setPixelRatio(1);
    this.renderer.outputEncoding = THREE.sRGBEncoding;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x080d10);
    this.scene.fog = new THREE.FogExp2(0x080d10, .085);
    this.camera = new THREE.PerspectiveCamera(30, W / H, .05, 60);

    this.scene.add(new THREE.HemisphereLight(0x2b3d4e, 0x0a1010, .55));
    this.key = new THREE.DirectionalLight(0xffe0b4, 2.6);
    this.key.position.set(2.4, 4.2, 3.2);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(512, 512);
    const sc = this.key.shadow.camera;
    sc.left = -2.4; sc.right = 2.4; sc.top = 3.4; sc.bottom = -.6; sc.near = .5; sc.far = 14;
    this.key.shadow.bias = -.0008;
    this.scene.add(this.key);
    this.rim = new THREE.DirectionalLight(0xc4453f, 2.2);
    this.rim.position.set(-3, 2.2, -2.6); this.scene.add(this.rim);
    this.fill = new THREE.DirectionalLight(0x7fa3c9, .9);
    this.fill.position.set(-1.6, 1.4, 3.4); this.scene.add(this.fill);

    this.ground = new THREE.Mesh(new THREE.CircleGeometry(9, 40),
      new THREE.MeshStandardMaterial({ color: 0x1a2419, roughness: 1, metalness: 0 }));
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.receiveShadow = true;
    this.scene.add(this.ground);

    this.forest = new THREE.Group();
    const bark = new THREE.MeshStandardMaterial({ color: 0x141a14, roughness: 1 });
    const canopy = new THREE.MeshStandardMaterial({ color: 0x16241a, roughness: 1 });
    let seed = 7;
    const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    for (let i = 0; i < 26; i++) {
      const a = -Math.PI * .15 + rnd() * Math.PI * 1.3;
      const r = 4.2 + rnd() * 7;
      const x = Math.sin(a) * r, z = -Math.abs(Math.cos(a) * r) - 1.2;
      const h = 3.4 + rnd() * 4.2;
      const tr = new THREE.Mesh(new THREE.CylinderGeometry(.07, .2, h, 6), bark);
      tr.position.set(x, h / 2, z);
      tr.rotation.z = (rnd() - .5) * .12;
      this.forest.add(tr);
      const cr = new THREE.Mesh(new THREE.ConeGeometry(.85 + rnd() * .7, 2.2 + rnd() * 1.6, 7), canopy);
      cr.position.set(x, h * .86, z);
      this.forest.add(cr);
      for (let b = 0; b < 2; b++) {
        const br = new THREE.Mesh(new THREE.CylinderGeometry(.03, .06, 1.1, 5), bark);
        br.position.set(x + (rnd() - .5) * .5, h * (.45 + b * .2), z);
        br.rotation.z = (rnd() - .5) * 1.5;
        this.forest.add(br);
      }
    }
    this.scene.add(this.forest);
    this.ready = true;
  },

  _sig(entity, cfg, tint) {
    return entity + '|' + (tint || '') + '|' + assets.revision + '|' + JSON.stringify(cfg);
  },

  peek(entity, tint) {
    return cache.get(this._sig(entity, assets.portrait(entity), tint)) || null;
  },

  invalidate(entity) {
    for (const k of [...cache.keys()]) if (k.startsWith(entity + '|')) cache.delete(k);
  },

  async ensure(entity, tint) {
    const cfg = assets.portrait(entity);
    const sig = this._sig(entity, cfg, tint);
    if (cache.has(sig)) return cache.get(sig);
    if (pending.has(sig)) return pending.get(sig);
    const job = (async () => {
      this._build();
      if (assets.manifest && assets.manifest.entities[entity]
        && assets.manifest.entities[entity].model && !assets.protos[entity]) {
        try { await assets.loadEntity(entity); } catch (e) { /* заглушка */ }
      }
      if (this.inst) {
        this.scene.remove(this.inst.root);
        this.inst.root.traverse(n => {
          if (n.isMesh && n.material) (Array.isArray(n.material) ? n.material : [n.material]).forEach(m => m.dispose());
        });
        this.inst = null;
      }
      const inst = assets.spawn(entity, { slot: 0, state: 'idle', noCull: true });
      if (tint) assets.tintRig(inst.root, tint);
      this.inst = inst;
      this.scene.add(inst.root);

      const h = inst.root.userData.height || 1.85;
      inst.root.scale.setScalar(cfg.scale);
      inst.root.position.set(cfg.ox, cfg.oy, cfg.oz);
      inst.root.rotation.set(0, Math.PI + cfg.yaw * Math.PI / 180, 0, 'YXZ');

      inst.setAutoIdle(false);
      const named = cfg.clip && inst.soloName(cfg.clip);
      if (!named) inst.solo('idle');
      inst.setLoop(false);
      inst.seek(cfg.frame);
      inst.setPaused(true);
      inst.update(0);

      const dark = cfg.bg === 'dark';
      const ember = cfg.bg === 'ember';
      this.forest.visible = !dark;
      this.ground.visible = !dark;
      this.scene.background = new THREE.Color(dark ? 0x0a0f12 : ember ? 0x140b09 : 0x080d10);
      this.scene.fog.color.setHex(dark ? 0x0a0f12 : ember ? 0x180d0a : 0x080d10);
      this.scene.fog.density = dark ? .02 : .085;
      this.key.color.set(cfg.keyColor || '#ffe0b4');
      this.key.intensity = 2.6 * cfg.key;
      this.rim.color.set(cfg.rimColor || '#c4453f');
      this.rim.intensity = 2.2 * cfg.rim;
      this.fill.intensity = .9 * cfg.key;

      const aimY = h * cfg.aim;
      const d = cfg.dist * Math.max(.7, h / 1.85);
      const py = cfg.pitch * Math.PI / 180;
      this.camera.fov = cfg.fov;
      this.camera.aspect = W / H;
      this.camera.updateProjectionMatrix();
      this.camera.position.set(0, aimY + Math.sin(py) * d, Math.cos(py) * d);
      this.camera.up.set(0, 1, 0);
      this.camera.lookAt(0, aimY, 0);

      this.renderer.render(this.scene, this.camera);
      let url;
      try { url = this.renderer.domElement.toDataURL('image/webp', .92); }
      catch (e) { url = this.renderer.domElement.toDataURL('image/png'); }
      if (url.length < 2000) url = this.renderer.domElement.toDataURL('image/png');
      cache.set(sig, url);
      pending.delete(sig);
      return url;
    })();
    pending.set(sig, job);
    return job;
  },

  attach(img, entity, tint) {
    if (!img || !entity) return;
    const sig = this._sig(entity, assets.portrait(entity), tint);
    img.dataset.sig = sig;
    const hit = cache.get(sig);
    if (hit) { img.src = hit; img.classList.add('ready'); return; }
    img.classList.remove('ready');
    this.ensure(entity, tint).then(url => {
      if (img.dataset.sig === sig && url) { img.src = url; img.classList.add('ready'); }
    }).catch(() => {});
  },

  async preview(canvas, entity, tint) {
    const url = await this.ensure(entity, tint);
    if (canvas && url) {
      const ctx = canvas.getContext('2d');
      const im = new Image();
      im.onload = () => {
        canvas.width = W; canvas.height = H;
        ctx.clearRect(0, 0, W, H);
        ctx.drawImage(im, 0, 0);
      };
      im.src = url;
    }
    return url;
  },
};