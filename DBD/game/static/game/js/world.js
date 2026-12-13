// game/static/game/js/world.js
const THREE = window.THREE;
const TAU = Math.PI * 2;
import { assets } from './assets.js';

const G = {};
const geo = (k, f) => (G[k] || (G[k] = f()));
const std = (o) => new THREE.MeshStandardMaterial(Object.assign({ roughness: .9, metalness: 0 }, o));

function canvasOf(size, draw) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  draw(c.getContext('2d'), size);
  return c;
}
function tex(size, draw, repeat) {
  const t = new THREE.CanvasTexture(canvasOf(size, draw));
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 2;
  if (repeat) t.repeat.set(repeat[0], repeat[1]);
  return t;
}
function srgb(t) { if (t) t.encoding = THREE.sRGBEncoding; return t; }
function normalTex(size, drawHeight, strength, repeat) {
  const src = canvasOf(size, drawHeight);
  const sd = src.getContext('2d').getImageData(0, 0, size, size).data;
  const out = document.createElement('canvas'); out.width = out.height = size;
  const oc = out.getContext('2d'); const img = oc.createImageData(size, size);
  const at = (x, y) => {
    const xi = (x + size) % size, yi = (y + size) % size;
    return sd[(yi * size + xi) * 4] / 255;
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      let nx = -dx, ny = -dy, nz = 1;
      const l = Math.hypot(nx, ny, nz) || 1;
      nx /= l; ny /= l; nz /= l;
      const i = (y * size + x) * 4;
      img.data[i] = (nx * .5 + .5) * 255;
      img.data[i + 1] = (ny * .5 + .5) * 255;
      img.data[i + 2] = (nz * .5 + .5) * 255;
      img.data[i + 3] = 255;
    }
  }
  oc.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(out);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 2;
  if (repeat) t.repeat.set(repeat[0], repeat[1]);
  return t;
}
function glowTex(a, b) {
  return tex(64, (g, s) => {
    const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    r.addColorStop(0, a); r.addColorStop(1, b);
    g.fillStyle = r; g.fillRect(0, 0, s, s);
  });
}
const COAT = [0x4d6377, 0x5e6b47, 0x7a4e39, 0x5c4f66];

/* ── post chain: bloom + god rays + lens + grade. No film grain anywhere. ── */
const QUAD_VS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy,0.,1.); }`;
const BRIGHT_FS = `
uniform sampler2D tSrc; uniform float uThresh; varying vec2 vUv;
void main(){
  vec3 c = texture2D(tSrc, vUv).rgb;
  float l = dot(c, vec3(.2126,.7152,.0722));
  float k = max(0., l - uThresh) / max(l, 1e-4);
  gl_FragColor = vec4(c * k, 1.);
}`;
const BLUR_FS = `
uniform sampler2D tSrc; uniform vec2 uDir; varying vec2 vUv;
void main(){
  vec3 s = texture2D(tSrc, vUv).rgb * .227027;
  s += texture2D(tSrc, vUv + uDir * 1.3846).rgb * .316216;
  s += texture2D(tSrc, vUv - uDir * 1.3846).rgb * .316216;
  s += texture2D(tSrc, vUv + uDir * 3.2307).rgb * .070270;
  s += texture2D(tSrc, vUv - uDir * 3.2307).rgb * .070270;
  gl_FragColor = vec4(s, 1.);
}`;
const COMP_FS = `
uniform sampler2D tScene, tBloom;
uniform vec2 uRes; uniform vec2 uSun;
uniform float uFx, uExposure, uBloom, uRays, uVig, uAberr;
varying vec2 vUv;
vec3 aces(vec3 x){
  const float a=2.51,b=.03,c=2.43,d=.59,e=.14;
  return clamp((x*(a*x+b))/(x*(c*x+d)+e),0.,1.);
}
void main(){
  vec2 uv = vUv;
  vec2 d = uv - .5;
  float r2 = dot(d,d);
  float ab = uAberr * uFx * (.0009 + r2 * .0032);
  vec3 col;
  col.r = texture2D(tScene, uv + d * ab).r;
  col.g = texture2D(tScene, uv).g;
  col.b = texture2D(tScene, uv - d * ab).b;
  if (uRays > 0.001) {
    vec2 dir = (uSun - uv) / 12.;
    vec2 p = uv; vec3 acc = vec3(0.); float w = 1.;
    for (int i = 0; i < 12; i++) {
      p += dir;
      acc += texture2D(tBloom, clamp(p, 0.002, 0.998)).rgb * w;
      w *= .89;
    }
    col += acc / 12. * uRays * uFx * .62;
  }
  col += texture2D(tBloom, uv).rgb * uBloom * uFx;
  col *= uExposure;
  col = aces(col);
  float l = dot(col, vec3(.2126,.7152,.0722));
  col = mix(col, col * vec3(.90,.99,1.10), (1. - l) * .55 * uFx);
  col = mix(col, col * vec3(1.07,1.0,.90), l * .45 * uFx);
  col *= 1. - uVig * uFx * smoothstep(.18, .80, r2);
  col = pow(max(col, 0.), vec3(1. / 2.2));
  gl_FragColor = vec4(col, 1.);
}`;

/* ── quality tiers: every tier keeps the full look, only the cost changes ── */
const TIERS = [
  { id: 'potato', name: 'КАРТОШКА', scale: .58, dpr: 1.0, shadow: 512, shadowHz: 6, torchShadow: false, bloomIter: 1, rays: .45, particles: .22, lights: 2, far: 52, fps: 30, mist: 1 },
  { id: 'low', name: 'НИЗКАЯ', scale: .72, dpr: 1.0, shadow: 768, shadowHz: 10, torchShadow: false, bloomIter: 1, rays: .55, particles: .38, lights: 3, far: 58, fps: 40, mist: 1 },
  { id: 'medium', name: 'СРЕДНЯЯ', scale: .86, dpr: 1.15, shadow: 1024, shadowHz: 16, torchShadow: false, bloomIter: 1, rays: .6, particles: .6, lights: 4, far: 66, fps: 50, mist: 2 },
  { id: 'high', name: 'ВЫСОКАЯ', scale: 1.0, dpr: 1.35, shadow: 1536, shadowHz: 24, torchShadow: true, bloomIter: 2, rays: .62, particles: .85, lights: 5, far: 74, fps: 60, mist: 3 },
  { id: 'ultra', name: 'УЛЬТРА', scale: 1.0, dpr: 1.6, shadow: 2048, shadowHz: 30, torchShadow: true, bloomIter: 2, rays: .68, particles: 1, lights: 6, far: 80, fps: 60, mist: 3 },
];

export const world = {
  renderer: null, scene: null, camera: null, clock: null,
  moon: null, moonDisc: null, camLamp: null, torch: null, claws: null, clawArms: [],
  rigs: {}, props: { gens: {}, gates: {}, pallets: {}, traps: {}, lockers: {}, chests: {}, totems: {} },
  hatch: null, statics: [], lamps: [], mist: [], motes: null, sparks: null, grass: null, pebbles: null, ash: null,
  scratchPad: {}, bloodPad: {}, puffs: [], gore: [],
  built: false, groundMat: null, wallMat: null, coverMat: null,
  fx: 1, exposure: 1.06, envRT: null,
  auto: true, tierIndex: 3, capIndex: 4, scale: 1, tier: TIERS[3],
  _ema: 0, _perfT: 0, _shadowT: 0, _stoneN: null, _merged: false,
  _v: new THREE.Vector3(), _v2: new THREE.Vector3(), _sun: new THREE.Vector2(.5, .1),
  _counts: { motes: 120, sparks: 24, ash: 150, grass: 300, pebbles: 110 },

  init(canvas) {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x05080a);
    this.scene.fog = new THREE.FogExp2(0x060a0c, .044);
    this.camera = new THREE.PerspectiveCamera(72, innerWidth / innerHeight, .1, 74);
    this.camera.position.set(50, 2.3, 18);
    this.scene.add(this.camera);

    this.renderer = new THREE.WebGLRenderer({
      canvas, antialias: false, stencil: false, depth: true,
      powerPreference: 'high-performance', preserveDrawingBuffer: false,
    });
    this.renderer.setSize(innerWidth, innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;   // throttled by the tier, not per frame
    this.renderer.physicallyCorrectLights = false;
    this.renderer.outputEncoding = THREE.sRGBEncoding;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.info.autoReset = true;

    this.capIndex = this.detectTier();
    this.tierIndex = this.capIndex;
    this.tier = TIERS[this.tierIndex];
    this.scale = this.tier.scale;

    this.scene.add(new THREE.HemisphereLight(0x24384a, 0x0a1008, .42));
    this.scene.add(new THREE.AmbientLight(0x121c26, .3));

    this.moon = new THREE.DirectionalLight(0xa8c0e4, 1.35);
    this.moon.castShadow = true;
    const sc = this.moon.shadow.camera;
    sc.left = -24; sc.right = 24; sc.top = 24; sc.bottom = -24; sc.near = 30; sc.far = 140;
    this.moon.shadow.bias = -.0005;
    this.moon.shadow.normalBias = .026;
    this.moon.shadow.radius = 2;
    this.scene.add(this.moon); this.scene.add(this.moon.target);

    const rim = new THREE.DirectionalLight(0x35547a, .42);
    rim.position.set(-40, 24, -56); this.scene.add(rim);
    const bounce = new THREE.DirectionalLight(0x4a3a28, .22);
    bounce.position.set(30, 10, -40); this.scene.add(bounce);

    this.camLamp = new THREE.PointLight(0xc3d2e6, .45, 12, 2);
    this.camera.add(this.camLamp);

    this.torch = new THREE.SpotLight(0xffd7a0, 2.6, 24, .62, .5, 1.5);
    this.torch.position.set(.3, -.12, .1);
    this.torch.shadow.mapSize.set(512, 512);
    this.torch.shadow.camera.near = .4;
    this.torch.shadow.camera.far = 24;
    this.torch.shadow.bias = -.0007;
    this.torch.shadow.normalBias = .022;
    this.torch.target.position.set(0, -.4, -8);
    this.camera.add(this.torch); this.camera.add(this.torch.target);

    this.moonDisc = new THREE.Mesh(geo('moon', () => new THREE.SphereGeometry(3, 16, 16)),
      new THREE.MeshBasicMaterial({ color: 0xeef2e4, fog: false }));
    this.moonDisc.position.set(50, 86, 26);
    this.moonDisc.matrixAutoUpdate = false; this.moonDisc.updateMatrix();
    this.scene.add(this.moonDisc);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex('rgba(200,218,246,.5)', 'rgba(200,218,246,0)'),
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    halo.position.copy(this.moonDisc.position); halo.scale.set(30, 30, 1); this.scene.add(halo);

    this._environment();
    this._sky();
    this._particles();
    this._claws();
    this._registerFallbacks();
    this._initPost();
    this.applyTier();
    this.clock = new THREE.Clock();
    addEventListener('resize', () => this.resize());
  },

  /** probe the machine once, then let the adaptive loop refine it */
  detectTier() {
    let score = 3;
    try {
      const gl = this.renderer.getContext();
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      const name = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '').toLowerCase() : '';
      const soft = /swiftshader|llvmpipe|software|basic render|microsoft basic/.test(name);
      if (soft) return 0;
      if (/rtx|radeon rx (6|7)|arc a7|apple m[2-9]/.test(name)) score = 4;
      else if (/gtx|radeon|iris xe|apple m1|adreno (6|7)|mali-g7/.test(name)) score = 3;
      else if (/hd graphics|uhd graphics|vega|adreno (5|6)|mali-g5|powervr/.test(name)) score = 2;
      else if (name) score = 2;
      const maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 4096;
      if (maxTex < 4096) score = Math.min(score, 1);
    } catch (e) { score = 2; }
    const mem = navigator.deviceMemory || navigator.hardwareConcurrency || 4;
    const cores = navigator.hardwareConcurrency || 4;
    if (mem <= 2 || cores <= 2) score = Math.min(score, 0);
    else if (mem <= 4 || cores <= 4) score = Math.min(score, 2);
    if (/android|iphone|ipad|mobile/i.test(navigator.userAgent)) score = Math.min(score, 1);
    if (Math.min(innerWidth, innerHeight) < 500) score = Math.min(score, 2);
    return Math.max(0, Math.min(TIERS.length - 1, score));
  },

  setQualityMode(mode) {
    if (mode === 'auto') {
      this.auto = true;
      this.capIndex = this.detectTier();
      this.tierIndex = this.capIndex;
    } else {
      const i = TIERS.findIndex(t => t.id === mode);
      this.auto = false;
      this.tierIndex = i < 0 ? 3 : i;
      this.capIndex = this.tierIndex;
    }
    this.tier = TIERS[this.tierIndex];
    this.scale = this.tier.scale;
    this._ema = 0; this._perfT = 0;
    this.applyTier();
  },

  applyTier() {
    const t = this.tier;
    this.renderer.shadowMap.enabled = true;
    this.torch.castShadow = !!t.torchShadow;
    if (this.moon.shadow.mapSize.x !== t.shadow) {
      this.moon.shadow.mapSize.set(t.shadow, t.shadow);
      if (this.moon.shadow.map) { this.moon.shadow.map.dispose(); this.moon.shadow.map = null; }
    }
    if (!t.torchShadow && this.torch.shadow.map) { this.torch.shadow.map.dispose(); this.torch.shadow.map = null; }
    this.camera.far = t.far;
    this.camera.updateProjectionMatrix();
    this.lightCap = t.lights;
    this.bloomIter = t.bloomIter;
    if (this.matComp) {
      this.matComp.uniforms.uRays.value = t.rays;
      this.matComp.uniforms.uBloom.value = .55;
      this.matComp.uniforms.uVig.value = .5;
      this.matComp.uniforms.uAberr.value = t.id === 'potato' ? .4 : 1;
    }
    const range = (obj, max) => { if (obj) obj.geometry.setDrawRange(0, Math.max(6, Math.floor(max * t.particles))); };
    range(this.motes, this._counts.motes);
    range(this.sparks, this._counts.sparks);
    range(this.ash, this._counts.ash);
    if (this.grass) this.grass.count = Math.max(24, Math.floor(this._counts.grass * t.particles));
    if (this.pebbles) this.pebbles.count = Math.max(12, Math.floor(this._counts.pebbles * t.particles));
    this.mist.forEach((m, i) => { m.visible = i < t.mist; });
    this._applyScale();
    this.renderer.shadowMap.needsUpdate = true;
  },

  _applyScale() {
    const dpr = Math.min(devicePixelRatio || 1, this.tier.dpr) * this.scale;
    this.renderer.setPixelRatio(Math.max(.5, dpr));
    this.resize();
  },

  targetFps() { return this.tier.fps; },

  perf(interval) {
    this._ema = this._ema ? this._ema * .88 + interval * .12 : interval;
    this._perfT += interval;
    if (this._perfT < .8) return;
    this._perfT = 0;
    const budget = 1 / this.tier.fps;
    const floor = this.tier.scale * .62;
    if (this._ema > budget * 1.3) {
      if (this.scale > floor + .01) {
        this.scale = Math.max(floor, this.scale - .08);
        this._applyScale();
      } else if (this.auto && this.tierIndex > 0) {
        this.tierIndex--; this.tier = TIERS[this.tierIndex];
        this.scale = this.tier.scale; this.applyTier();
      }
    } else if (this._ema < budget * .78) {
      if (this.scale < this.tier.scale - .01) {
        this.scale = Math.min(this.tier.scale, this.scale + .06);
        this._applyScale();
      } else if (this.auto && this.tierIndex < this.capIndex) {
        this.tierIndex++; this.tier = TIERS[this.tierIndex];
        this.scale = this.tier.scale; this.applyTier();
      }
    }
  },

  status() {
    const info = this.renderer.info.render;
    return {
      mode: this.auto ? 'АВТО' : 'РУЧН.',
      tier: this.tier.name,
      scale: this.scale,
      calls: info.calls,
      tris: info.triangles,
      fps: this._ema ? Math.round(1 / this._ema) : 0,
    };
  },

  _environment() {
    try {
      const sky = tex(256, (g, s) => {
        const grad = g.createLinearGradient(0, 0, 0, s);
        grad.addColorStop(0, '#0b1626');
        grad.addColorStop(.42, '#16283a');
        grad.addColorStop(.55, '#20303a');
        grad.addColorStop(.62, '#101a18');
        grad.addColorStop(1, '#050806');
        g.fillStyle = grad; g.fillRect(0, 0, s, s);
        const mg = g.createRadialGradient(s * .68, s * .2, 0, s * .68, s * .2, s * .16);
        mg.addColorStop(0, 'rgba(226,236,255,.95)');
        mg.addColorStop(1, 'rgba(226,236,255,0)');
        g.fillStyle = mg; g.fillRect(0, 0, s, s);
      });
      const envScene = new THREE.Scene();
      const ball = new THREE.Mesh(new THREE.SphereGeometry(60, 16, 12),
        new THREE.MeshBasicMaterial({ map: sky, side: THREE.BackSide }));
      envScene.add(ball);
      const pm = new THREE.PMREMGenerator(this.renderer);
      this.envRT = pm.fromScene(envScene, .04);
      this.scene.environment = this.envRT.texture;
      pm.dispose();
      ball.geometry.dispose(); ball.material.dispose(); sky.dispose();
    } catch (e) { this.scene.environment = null; }
  },

  _sky() {
    const sg = new THREE.BufferGeometry(), sp = [];
    for (let i = 0; i < 200; i++) {
      const a = Math.random() * TAU, e = Math.random() * Math.PI * .42, r = 68;
      sp.push(50 + Math.cos(a) * Math.cos(e) * r, Math.sin(e) * r + 20, 50 + Math.sin(a) * Math.cos(e) * r);
    }
    sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
    const stars = new THREE.Points(sg, new THREE.PointsMaterial({
      color: 0xb6c8e0, size: .34, transparent: true, opacity: .55, fog: false }));
    stars.matrixAutoUpdate = false; stars.updateMatrix();
    this.scene.add(stars);
  },

  _particles() {
    const mk = (n, fn, mat) => {
      const g = new THREE.BufferGeometry(), p = [];
      for (let i = 0; i < n; i++) p.push(...fn(i));
      g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
      const pts = new THREE.Points(g, mat);
      pts.matrixAutoUpdate = false; pts.updateMatrix();
      this.scene.add(pts); return pts;
    };
    this.motes = mk(this._counts.motes, () => [Math.random() * 100, Math.random() * 6 + .3, Math.random() * 100],
      new THREE.PointsMaterial({ color: 0x8fb0d4, size: .05, transparent: true, opacity: .34, depthWrite: false }));
    this.sparks = mk(this._counts.sparks, () => [Math.random() * 100, 1 + Math.random() * 1.4, Math.random() * 100],
      new THREE.PointsMaterial({ color: 0x8fd14f, size: .12, transparent: true, opacity: .8, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.ash = mk(this._counts.ash, () => [Math.random() * 100, Math.random() * 9, Math.random() * 100],
      new THREE.PointsMaterial({ color: 0xbfae94, size: .045, transparent: true, opacity: .26, depthWrite: false }));
    const mt = glowTex('rgba(104,128,152,.36)', 'rgba(104,128,152,0)');
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(geo('mist', () => new THREE.PlaneGeometry(48, 48)),
        new THREE.MeshBasicMaterial({ map: mt, transparent: true, opacity: .075, depthWrite: false, blending: THREE.AdditiveBlending }));
      m.rotation.x = -Math.PI / 2;
      m.position.set(18 + i * 30, .5 + i * .14, 24 + (i % 2) * 48);
      m.userData.sp = .2 + Math.random() * .3;
      this.scene.add(m); this.mist.push(m);
    }
  },

  _initPost() {
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    const opt = { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, format: THREE.RGBAFormat, stencilBuffer: false, depthBuffer: false };
    this.rtScene = new THREE.WebGLRenderTarget(size.x, size.y, Object.assign({}, opt, { depthBuffer: true }));
    this.rtA = new THREE.WebGLRenderTarget(Math.max(2, size.x >> 1), Math.max(2, size.y >> 1), opt);
    this.rtB = new THREE.WebGLRenderTarget(Math.max(2, size.x >> 1), Math.max(2, size.y >> 1), opt);
    this.quadScene = new THREE.Scene();
    this.quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.matBright = new THREE.ShaderMaterial({
      uniforms: { tSrc: { value: null }, uThresh: { value: .6 } },
      vertexShader: QUAD_VS, fragmentShader: BRIGHT_FS, depthTest: false, depthWrite: false });
    this.matBlur = new THREE.ShaderMaterial({
      uniforms: { tSrc: { value: null }, uDir: { value: new THREE.Vector2() } },
      vertexShader: QUAD_VS, fragmentShader: BLUR_FS, depthTest: false, depthWrite: false });
    this.matComp = new THREE.ShaderMaterial({
      uniforms: {
        tScene: { value: null }, tBloom: { value: null },
        uRes: { value: new THREE.Vector2(size.x, size.y) }, uSun: { value: new THREE.Vector2(.5, .1) },
        uFx: { value: 1 }, uExposure: { value: 1.06 },
        uBloom: { value: .55 }, uRays: { value: .62 }, uVig: { value: .5 }, uAberr: { value: 1 },
      },
      vertexShader: QUAD_VS, fragmentShader: COMP_FS, depthTest: false, depthWrite: false });
    this.quad = new THREE.Mesh(geo('fsquad', () => new THREE.PlaneGeometry(2, 2)), this.matComp);
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);
  },

  resize() {
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(innerWidth, innerHeight);
    const s = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    if (this.rtScene) {
      this.rtScene.setSize(s.x, s.y);
      this.rtA.setSize(Math.max(2, s.x >> 1), Math.max(2, s.y >> 1));
      this.rtB.setSize(Math.max(2, s.x >> 1), Math.max(2, s.y >> 1));
      this.matComp.uniforms.uRes.value.set(s.x, s.y);
    }
    this.renderer.shadowMap.needsUpdate = true;
  },

  setFx(v) { this.fx = v; if (this.matComp) this.matComp.uniforms.uFx.value = v; },
  setExposure(v) { this.exposure = v; if (this.matComp) this.matComp.uniforms.uExposure.value = v; },

  _lamp(l, reach) { l.userData.reach = reach; this.lamps.push(l); return l; },

  _claws() {
    this.claws = new THREE.Group();
    const flesh = std({ color: 0x4b5044, roughness: .93 });
    const bone = std({ color: 0xa9a392, roughness: .55 });
    this.clawArms = [];
    for (const s of [-1, 1]) {
      const arm = new THREE.Group();
      const up = new THREE.Mesh(geo('cU', () => new THREE.CylinderGeometry(.11, .14, .7, 8)), flesh);
      up.rotation.x = Math.PI / 2.4; up.position.set(0, .05, .2); arm.add(up);
      const fo = new THREE.Mesh(geo('cF', () => new THREE.CylinderGeometry(.09, .12, .7, 8)), flesh);
      fo.rotation.x = Math.PI / 2.2; fo.position.set(0, -.12, .55); arm.add(fo);
      const palm = new THREE.Mesh(geo('cP', () => new THREE.SphereGeometry(.12, 8, 6)), flesh);
      palm.position.set(0, -.2, .85); arm.add(palm);
      for (let c = 0; c < 3; c++) {
        const cl = new THREE.Mesh(geo('cC', () => new THREE.ConeGeometry(.035, .46, 5)), bone);
        cl.position.set((c - 1) * .09, -.26, 1.06); cl.rotation.x = Math.PI / 2.1; arm.add(cl);
      }
      arm.position.set(s * .5, -.55, -.9); arm.rotation.z = s * .15;
      arm.traverse(o => { if (o.isMesh) o.castShadow = true; });
      this.claws.add(arm); this.clawArms.push(arm);
    }
    this.claws.visible = false;
    this.camera.add(this.claws);
  },

  _ao(size) {
    const m = new THREE.Mesh(geo('ao' + size, () => new THREE.PlaneGeometry(size, size)),
      new THREE.MeshBasicMaterial({
        map: glowTex('rgba(0,0,0,.55)', 'rgba(0,0,0,0)'),
        transparent: true, depthWrite: false, opacity: .85 }));
    m.rotation.x = -Math.PI / 2; m.position.y = .014;
    m.userData.noMerge = true;
    m.matrixAutoUpdate = false; m.updateMatrix();
    return m;
  },

  _registerFallbacks() {
    const R = (k, f) => assets.registerFallback(k, f);
    R('survivor', (o) => this._wanderer(o.slot || 0));
    R('monster_morok', () => this._monster('morok'));
    R('monster_kapkan', () => this._monster('kapkan'));
    R('monster_kolotun', () => this._monster('kolotun'));
    R('generator', () => this._genBody());
    R('pallet', () => this._palletBody());
    R('locker', () => this._lockerBody());
    R('chest', () => this._chestBody());
    R('totem', () => this._totemBody(false));
    R('totem_hex', () => this._totemBody(true));
    R('hook', () => this._hookBody());
    R('hatch', () => this._hatchBody());
    R('gate', () => this._gateBody());
    R('trap', () => this._trapBody());
    R('tree', () => this._treeBody());
    R('rock', () => {
      const g = new THREE.Group();
      const m = new THREE.Mesh(geo('rock', () => new THREE.IcosahedronGeometry(.76, 0)),
        std({ color: 0x3a3f45, roughness: .95, normalMap: this._stoneN }));
      m.position.y = .35; m.castShadow = true; m.receiveShadow = true; m.userData.static = true; g.add(m);
      g.add(this._ao(2.1));
      return g;
    });
    R('grave', () => {
      const g = new THREE.Group();
      const m = new THREE.Mesh(geo('mark', () => new THREE.BoxGeometry(.66, 1.05, .14)),
        std({ color: 0x454b52, roughness: .92, normalMap: this._stoneN }));
      m.position.y = .52; m.castShadow = true; m.receiveShadow = true; m.userData.static = true; g.add(m);
      g.add(this._ao(1.5));
      return g;
    });
    R('fence', () => this._fenceBody());
  },

  build(snap) {
    if (this.built) return;
    this.built = true;
    const S = snap.size;

    this._stoneN = normalTex(96, (g, s) => {
      g.fillStyle = '#7a7a7a'; g.fillRect(0, 0, s, s);
      for (let i = 0; i < 900; i++) {
        const v = 60 + Math.random() * 160 | 0;
        g.fillStyle = `rgb(${v},${v},${v})`;
        g.beginPath(); g.arc(Math.random() * s, Math.random() * s, 1 + Math.random() * 3, 0, TAU); g.fill();
      }
    }, 2.2);

    const soilH = (g, s) => {
      g.fillStyle = '#606060'; g.fillRect(0, 0, s, s);
      for (let i = 0; i < 3000; i++) {
        const v = 60 + Math.random() * 150 | 0;
        g.fillStyle = `rgb(${v},${v},${v})`;
        g.fillRect(Math.random() * s, Math.random() * s, 2 + Math.random() * 3, 2 + Math.random() * 3);
      }
      g.strokeStyle = '#8a8a8a'; g.lineWidth = 16;
      g.beginPath(); g.moveTo(0, s * .5); g.bezierCurveTo(s * .3, s * .42, s * .6, s * .58, s, s * .5); g.stroke();
    };
    const soil = srgb(tex(192, (g, s) => {
      g.fillStyle = '#10160f'; g.fillRect(0, 0, s, s);
      for (let i = 0; i < 2600; i++) {
        g.fillStyle = `rgba(${8 + Math.random() * 26 | 0},${18 + Math.random() * 30 | 0},${10 + Math.random() * 18 | 0},.65)`;
        g.fillRect(Math.random() * s, Math.random() * s, 2, 2);
      }
      g.strokeStyle = 'rgba(58,46,30,.55)'; g.lineWidth = 13;
      g.beginPath(); g.moveTo(0, s * .5); g.bezierCurveTo(s * .3, s * .42, s * .6, s * .58, s, s * .5); g.stroke();
    }, [S / 12, S / 12]));
    const soilN = normalTex(192, soilH, 2.4, [S / 12, S / 12]);
    this.groundMat = std({ map: soil, normalMap: soilN, color: 0x6d7d60, roughness: 1, metalness: .02 });
    this.groundMat.normalScale = new THREE.Vector2(1.4, 1.4);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(S, S, 24, 24), this.groundMat);
    const gp = ground.geometry.attributes.position;
    for (let i = 0; i < gp.count; i++) {
      const x = gp.getX(i), y = gp.getY(i);
      gp.setZ(i, Math.sin(x * .18) * Math.cos(y * .15) * .07);
    }
    ground.geometry.computeVertexNormals();
    ground.rotation.x = -Math.PI / 2; ground.position.set(S / 2, 0, S / 2);
    ground.receiveShadow = true;
    ground.matrixAutoUpdate = false; ground.updateMatrix();
    this.scene.add(ground);
    assets.textureSet('ground', null, [S / 12, S / 12]).then((t) => {
      if (!t) return;
      if (t.map) this.groundMat.map = srgb(t.map);
      if (t.normalMap) this.groundMat.normalMap = t.normalMap;
      if (t.roughnessMap) this.groundMat.roughnessMap = t.roughnessMap;
      this.groundMat.needsUpdate = true;
    });

    this.grass = new THREE.InstancedMesh(geo('reed', () => new THREE.ConeGeometry(.055, .5, 3)),
      std({ color: 0x33452a, roughness: 1 }), this._counts.grass);
    const d = new THREE.Object3D();
    for (let i = 0; i < this._counts.grass; i++) {
      d.position.set(Math.random() * S, .24, Math.random() * S);
      d.rotation.set((Math.random() - .5) * .3, Math.random() * Math.PI, (Math.random() - .5) * .3);
      d.scale.setScalar(.7 + Math.random() * .9);
      d.updateMatrix(); this.grass.setMatrixAt(i, d.matrix);
    }
    this.grass.instanceMatrix.needsUpdate = true;
    this.grass.receiveShadow = true;
    this.grass.matrixAutoUpdate = false; this.grass.updateMatrix();
    this.scene.add(this.grass);

    this.pebbles = new THREE.InstancedMesh(geo('peb', () => new THREE.IcosahedronGeometry(.12, 0)),
      std({ color: 0x33383d, roughness: .95, normalMap: this._stoneN }), this._counts.pebbles);
    for (let i = 0; i < this._counts.pebbles; i++) {
      d.position.set(Math.random() * S, .05, Math.random() * S);
      d.rotation.set(Math.random(), Math.random(), Math.random());
      d.scale.setScalar(.6 + Math.random() * 1.2);
      d.updateMatrix(); this.pebbles.setMatrixAt(i, d.matrix);
    }
    this.pebbles.instanceMatrix.needsUpdate = true;
    this.pebbles.castShadow = true; this.pebbles.receiveShadow = true;
    this.pebbles.matrixAutoUpdate = false; this.pebbles.updateMatrix();
    this.scene.add(this.pebbles);

    const plankH = (g, s) => {
      g.fillStyle = '#9a9a9a'; g.fillRect(0, 0, s, s);
      g.strokeStyle = '#2a2a2a'; g.lineWidth = 4;
      for (let y = 0; y < s; y += 16) {
        g.beginPath(); g.moveTo(0, y); g.lineTo(s, y); g.stroke();
        for (let x = (y / 16 % 2) * 16; x < s; x += 32) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 16); g.stroke(); }
      }
      for (let i = 0; i < 500; i++) {
        const v = 110 + Math.random() * 110 | 0;
        g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(Math.random() * s, Math.random() * s, 4, 1);
      }
    };
    const plank = srgb(tex(128, (g, s) => {
      g.fillStyle = '#33291d'; g.fillRect(0, 0, s, s);
      g.strokeStyle = 'rgba(0,0,0,.62)'; g.lineWidth = 3;
      for (let y = 0; y < s; y += 16) {
        g.beginPath(); g.moveTo(0, y); g.lineTo(s, y); g.stroke();
        for (let x = (y / 16 % 2) * 16; x < s; x += 32) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 16); g.stroke(); }
      }
      for (let i = 0; i < 200; i++) {
        g.fillStyle = `rgba(${20 + Math.random() * 40 | 0},${14 + Math.random() * 26 | 0},8,.5)`;
        g.fillRect(Math.random() * s, Math.random() * s, 5, 1);
      }
    }, [2, 1]));
    const plankN = normalTex(128, plankH, 2.2, [2, 1]);
    this.wallMat = std({ map: plank, normalMap: plankN, color: 0x7d6c52, roughness: .93, metalness: .02 });
    this.wallMat.normalScale = new THREE.Vector2(1.3, 1.3);
    this.coverMat = std({ map: plank, normalMap: plankN, color: 0x8b7a5f, roughness: .93 });
    const frameMat = std({ color: 0x3f3223, roughness: .88, normalMap: plankN });
    const trimMat = std({ color: 0x2b2318, roughness: 1 });
    assets.textureSet('wall', null, [2, 1]).then((t) => {
      if (!t) return;
      if (t.map) { this.wallMat.map = srgb(t.map); this.coverMat.map = srgb(t.map); }
      if (t.normalMap) { this.wallMat.normalMap = t.normalMap; this.coverMat.normalMap = t.normalMap; }
      this.wallMat.needsUpdate = true; this.coverMat.needsUpdate = true;
    });

    for (const w of snap.walls) {
      const h = 4;
      const win = snap.windows.find(v => v.x >= w.x - .6 && v.x <= w.x + w.w + .6 && v.z >= w.z - .6 && v.z <= w.z + w.h + .6);
      if (!win) {
        this._box(w.w, h, w.h, w.x + w.w / 2, h / 2, w.z + w.h / 2, this.wallMat);
        this._trim(w, h, trimMat);
        continue;
      }
      const horiz = w.w >= w.h, hole = 1.8, sill = 1., gap = 1.4, cx = win.x, cz = win.z;
      if (horiz) {
        const lw = Math.max(.05, cx - hole / 2 - w.x), rw = Math.max(.05, w.x + w.w - (cx + hole / 2));
        this._box(lw, h, w.h, w.x + lw / 2, h / 2, w.z + w.h / 2, this.wallMat);
        this._box(rw, h, w.h, w.x + w.w - rw / 2, h / 2, w.z + w.h / 2, this.wallMat);
        this._box(hole, sill, w.h, cx, sill / 2, w.z + w.h / 2, this.wallMat);
        this._box(hole, h - sill - gap, w.h, cx, sill + gap + (h - sill - gap) / 2, w.z + w.h / 2, this.wallMat);
      } else {
        const lh = Math.max(.05, cz - hole / 2 - w.z), rh = Math.max(.05, w.z + w.h - (cz + hole / 2));
        this._box(w.w, h, lh, w.x + w.w / 2, h / 2, w.z + lh / 2, this.wallMat);
        this._box(w.w, h, rh, w.x + w.w / 2, h / 2, w.z + w.h - rh / 2, this.wallMat);
        this._box(w.w, sill, hole, w.x + w.w / 2, sill / 2, cz, this.wallMat);
        this._box(w.w, h - sill - gap, hole, w.x + w.w / 2, sill + gap + (h - sill - gap) / 2, cz, this.wallMat);
      }
      for (const y of [sill, sill + gap]) {
        const fr = new THREE.Mesh(new THREE.BoxGeometry(horiz ? hole + .26 : .26, .15, horiz ? .26 : hole + .26), frameMat);
        fr.position.set(cx, y, cz); fr.castShadow = true; fr.receiveShadow = true;
        fr.userData.static = true; this.scene.add(fr);
      }
      for (const s of [-1, 1]) {
        const jamb = new THREE.Mesh(new THREE.BoxGeometry(horiz ? .14 : .26, gap, horiz ? .26 : .14), frameMat);
        jamb.position.set(horiz ? cx + s * hole / 2 : cx, sill + gap / 2, horiz ? cz : cz + s * hole / 2);
        jamb.castShadow = true; jamb.userData.static = true; this.scene.add(jamb);
      }
      const custom = assets.spawn('window');
      if (custom.custom) {
        custom.root.position.set(cx, sill, cz);
        custom.root.traverse(o => { if (o.isMesh) o.userData.static = true; });
        this.scene.add(custom.root);
      }
      this._trim(w, h, trimMat);
    }
    for (const c of snap.cover) {
      this._box(c.w, 1.2, c.h, c.x + c.w / 2, .6, c.z + c.h / 2, this.coverMat);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(c.w + .12, .1, c.h + .12), trimMat);
      cap.position.set(c.x + c.w / 2, 1.24, c.z + c.h / 2);
      cap.castShadow = true; cap.receiveShadow = true; cap.userData.static = true; this.scene.add(cap);
    }

    for (const h of snap.hooks) {
      const s = assets.spawn('hook');
      s.root.position.set(h.x, 0, h.z);
      s.root.traverse(o => { if (o.isMesh && !o.userData.noMerge) o.userData.static = true; });
      const li = this._lamp(new THREE.PointLight(0x8f2f2a, .6, 7, 2), 17);
      li.position.y = 2.6; s.root.add(li);
      this.scene.add(s.root);
    }
    const taken = (x, z) => snap.walls.some(w => x > w.x - 2 && x < w.x + w.w + 2 && z > w.z - 2 && z < w.z + w.h + 2);
    for (let i = 0; i < 30; i++) {
      const x = 4 + Math.random() * (S - 8), z = 4 + Math.random() * (S - 8);
      if (taken(x, z)) continue;
      const kind = i % 4 < 2 ? 'tree' : (i % 4 === 2 ? 'rock' : 'grave');
      const s = assets.spawn(kind);
      s.root.position.set(x, 0, z);
      s.root.rotation.y = Math.random() * TAU;
      s.root.traverse(o => { if (o.isMesh && !o.userData.noMerge) o.userData.static = true; });
      this.scene.add(s.root);
    }
    for (const [x, z, rot] of [[34, 36, 0], [64, 44, 1.57], [22, 62, 0], [84, 58, 1.57], [50, 94, 0], [90, 24, 1.57], [10, 70, 1.57]]) {
      const s = assets.spawn('fence');
      s.root.position.set(x, 0, z); s.root.rotation.y = rot;
      s.root.traverse(o => { if (o.isMesh && !o.userData.noMerge) o.userData.static = true; });
      this.scene.add(s.root);
    }
    const water = std({ color: 0x0a1218, metalness: 1, roughness: .07, envMapIntensity: 1.5 });
    for (const [x, z] of [[46, 46], [28, 56], [74, 66], [56, 22], [88, 88], [16, 40]]) {
      const p = new THREE.Mesh(geo('pool', () => new THREE.CircleGeometry(1.7, 20)), water);
      p.rotation.x = -Math.PI / 2; p.position.set(x, .018, z);
      p.receiveShadow = true; p.userData.static = true; this.scene.add(p);
    }
    this._mergeStatics();
    this.renderer.shadowMap.needsUpdate = true;
  },

  /** hundreds of static boxes become a handful of draw calls */
  _mergeStatics() {
    if (this._merged) return;
    this._merged = true;
    this.scene.updateMatrixWorld(true);
    const list = [];
    this.scene.traverse(o => {
      if (o.isMesh && !o.isInstancedMesh && o.userData.static && !o.userData.noMerge && !Array.isArray(o.material)) list.push(o);
    });
    const buckets = new Map();
    for (const o of list) {
      const k = o.material.uuid;
      if (!buckets.has(k)) buckets.set(k, { mat: o.material, items: [] });
      buckets.get(k).items.push(o);
    }
    const nm = new THREE.Matrix3(), v = new THREE.Vector3();
    for (const { mat, items } of buckets.values()) {
      if (items.length < 2) {
        const o = items[0];
        o.matrixAutoUpdate = false; o.updateMatrix();
        continue;
      }
      let vCount = 0, iCount = 0;
      for (const o of items) {
        const g = o.geometry;
        vCount += g.attributes.position.count;
        iCount += g.index ? g.index.count : g.attributes.position.count;
      }
      if (vCount > 65000) {
        for (const o of items) { o.matrixAutoUpdate = false; o.updateMatrix(); }
        continue;
      }
      const pos = new Float32Array(vCount * 3);
      const nor = new Float32Array(vCount * 3);
      const uv = new Float32Array(vCount * 2);
      const idx = new Uint16Array(iCount);
      let vo = 0, io = 0;
      for (const o of items) {
        const g = o.geometry;
        const p = g.attributes.position, n = g.attributes.normal, t = g.attributes.uv;
        nm.getNormalMatrix(o.matrixWorld);
        for (let i = 0; i < p.count; i++) {
          v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld);
          pos[(vo + i) * 3] = v.x; pos[(vo + i) * 3 + 1] = v.y; pos[(vo + i) * 3 + 2] = v.z;
          if (n) {
            v.fromBufferAttribute(n, i).applyMatrix3(nm).normalize();
            nor[(vo + i) * 3] = v.x; nor[(vo + i) * 3 + 1] = v.y; nor[(vo + i) * 3 + 2] = v.z;
          }
          if (t) { uv[(vo + i) * 2] = t.getX(i); uv[(vo + i) * 2 + 1] = t.getY(i); }
        }
        if (g.index) { for (let i = 0; i < g.index.count; i++) idx[io + i] = g.index.getX(i) + vo; io += g.index.count; }
        else { for (let i = 0; i < p.count; i++) idx[io + i] = i + vo; io += p.count; }
        vo += p.count;
        if (o.parent) o.parent.remove(o);
      }
      const mg = new THREE.BufferGeometry();
      mg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      mg.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      mg.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      mg.setIndex(new THREE.BufferAttribute(idx, 1));
      mg.computeBoundingSphere();
      const mesh = new THREE.Mesh(mg, mat);
      mesh.castShadow = true; mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false; mesh.updateMatrix();
      this.scene.add(mesh);
    }
    this.statics.length = 0;
  },

  _trim(w, h, mat) {
    const cap = new THREE.Mesh(new THREE.BoxGeometry(w.w + .16, .16, w.h + .16), mat);
    cap.position.set(w.x + w.w / 2, h + .06, w.z + w.h / 2);
    cap.castShadow = true; cap.receiveShadow = true; cap.userData.static = true;
    this.scene.add(cap);
    const base = new THREE.Mesh(new THREE.BoxGeometry(w.w + .2, .22, w.h + .2), mat);
    base.position.set(w.x + w.w / 2, .11, w.z + w.h / 2);
    base.castShadow = true; base.receiveShadow = true; base.userData.static = true;
    this.scene.add(base);
  },

  _box(w, h, d, x, y, z, mat) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true;
    m.userData.static = true;
    this.scene.add(m); return m;
  },

  _genBody() {
    const g = new THREE.Group();
    const metalN = normalTex(96, (gg, s) => {
      gg.fillStyle = '#808080'; gg.fillRect(0, 0, s, s);
      for (let i = 0; i < 700; i++) {
        const v = 90 + Math.random() * 130 | 0;
        gg.fillStyle = `rgb(${v},${v},${v})`; gg.fillRect(Math.random() * s, Math.random() * s, 3, 2);
      }
      gg.strokeStyle = '#4a4a4a'; gg.lineWidth = 2;
      for (let i = 0; i < 6; i++) { gg.beginPath(); gg.moveTo(0, i * 16); gg.lineTo(s, i * 16); gg.stroke(); }
    }, 1.6);
    const body = new THREE.Mesh(geo('gB', () => new THREE.BoxGeometry(1.7, 1.2, 1.7)),
      std({ color: 0x6a6a6a, roughness: .42, metalness: .78, normalMap: metalN, envMapIntensity: 1.2 }));
    body.position.y = .6; body.castShadow = true; body.receiveShadow = true; g.add(body);
    const pistons = [];
    for (let i = 0; i < 4; i++) {
      const p = new THREE.Mesh(geo('gP', () => new THREE.CylinderGeometry(.15, .15, .7, 8)),
        std({ color: 0xb0b0b0, metalness: .92, roughness: .22, emissive: 0xd99a3c, emissiveIntensity: 0, envMapIntensity: 1.4 }));
      p.position.set(i < 2 ? -.5 : .5, 1.3, (i % 2) ? -.5 : .5); p.castShadow = true; g.add(p); pistons.push(p);
    }
    const mast = new THREE.Mesh(geo('gM', () => new THREE.CylinderGeometry(.06, .07, 3.4, 6)),
      std({ color: 0x353535, metalness: .7, roughness: .4 }));
    mast.position.y = 2.8; mast.castShadow = true; g.add(mast);
    const bulb = new THREE.Mesh(geo('gL', () => new THREE.SphereGeometry(.22, 10, 10)),
      std({ color: 0x151515, emissive: 0xd99a3c, emissiveIntensity: .6, roughness: .25 }));
    bulb.position.y = 4.5; g.add(bulb);
    g.userData.pistons = pistons; g.userData.bulb = bulb;
    g.add(this._ao(3));
    return g;
  },
  _palletBody() {
    const g = new THREE.Group();
    const woodN = normalTex(96, (gg, s) => {
      gg.fillStyle = '#8a8a8a'; gg.fillRect(0, 0, s, s);
      for (let i = 0; i < 450; i++) {
        const v = 90 + Math.random() * 120 | 0;
        gg.fillStyle = `rgb(${v},${v},${v})`; gg.fillRect(Math.random() * s, Math.random() * s, 8, 1);
      }
    }, 1.8);
    const wood = std({ color: 0x7a6242, roughness: .9, normalMap: woodN });
    const dark = std({ color: 0x3f3323, roughness: 1, normalMap: woodN });
    for (const s of [-1, 1]) {
      const post = new THREE.Mesh(geo('pF', () => new THREE.BoxGeometry(.18, 1.5, .2)), dark);
      post.position.set(s * 1.24, .75, 0); post.castShadow = true; post.receiveShadow = true; g.add(post);
      const foot = new THREE.Mesh(geo('pFt', () => new THREE.BoxGeometry(.34, .12, .38)), dark);
      foot.position.set(s * 1.24, .06, 0); foot.castShadow = true; foot.receiveShadow = true; g.add(foot);
    }
    const beam = new THREE.Mesh(geo('pB', () => new THREE.BoxGeometry(2.66, .13, .2)), dark);
    beam.position.y = 1.46; beam.castShadow = true; g.add(beam);
    const pivot = new THREE.Group(); g.add(pivot);
    const board = new THREE.Mesh(geo('pD', () => new THREE.BoxGeometry(2.3, .13, 1.05)), wood);
    board.position.y = .065; board.castShadow = true; board.receiveShadow = true; pivot.add(board);
    for (const s of [-1, 1]) {
      const rail = new THREE.Mesh(geo('pR', () => new THREE.BoxGeometry(2.3, .1, .12)), wood);
      rail.position.set(0, .16, s * .46); rail.castShadow = true; pivot.add(rail);
    }
    for (let i = 0; i < 5; i++) {
      const slat = new THREE.Mesh(geo('pS', () => new THREE.BoxGeometry(.12, .05, 1.0)), dark);
      slat.position.set(-.9 + i * .45, .14, 0); pivot.add(slat);
    }
    g.userData.pivot = pivot;
    g.add(this._ao(3.2));
    return g;
  },
  _lockerBody() {
    const g = new THREE.Group();
    const shell = new THREE.Mesh(geo('lB', () => new THREE.BoxGeometry(1.1, 2.2, .8)),
      std({ color: 0x3d474f, metalness: .72, roughness: .42, envMapIntensity: 1.1 }));
    shell.position.y = 1.1; shell.castShadow = true; shell.receiveShadow = true; g.add(shell);
    const door = new THREE.Group(); door.position.set(-.55, 1.1, .4); g.add(door);
    const panel = new THREE.Mesh(geo('lD', () => new THREE.BoxGeometry(1.1, 2.1, .06)),
      std({ color: 0x4a555f, metalness: .68, roughness: .4 }));
    panel.position.x = .55; panel.castShadow = true; door.add(panel);
    for (let i = 0; i < 4; i++) {
      const slat = new THREE.Mesh(geo('lS', () => new THREE.BoxGeometry(.7, .05, .04)), std({ color: 0x11161b }));
      slat.position.set(.55, .55 - i * .16, .05); door.add(slat);
    }
    const grip = new THREE.Mesh(geo('lG', () => new THREE.BoxGeometry(.06, .2, .06)),
      std({ color: 0x9a9a9a, metalness: .9, roughness: .25 }));
    grip.position.set(1, 0, .08); door.add(grip);
    g.userData.door = door;
    g.add(this._ao(2));
    return g;
  },
  _chestBody() {
    const g = new THREE.Group();
    const wood = std({ color: 0x63492e, roughness: .88 });
    const box = new THREE.Mesh(geo('cB', () => new THREE.BoxGeometry(1.1, .6, .7)), wood);
    box.position.y = .3; box.castShadow = true; box.receiveShadow = true; g.add(box);
    const lid = new THREE.Group(); lid.position.set(0, .6, -.35); g.add(lid);
    const top = new THREE.Mesh(geo('cL', () => new THREE.BoxGeometry(1.1, .14, .7)), wood);
    top.position.z = .35; top.castShadow = true; lid.add(top);
    const lock = new THREE.Mesh(geo('cK', () => new THREE.BoxGeometry(.14, .18, .08)),
      std({ color: 0xd99a3c, metalness: .85, roughness: .3 }));
    lock.position.set(0, .5, .36); g.add(lock);
    g.userData.lid = lid;
    g.add(this._ao(1.8));
    return g;
  },
  _totemBody(hexed) {
    const g = new THREE.Group();
    const bone = std({ color: 0x9c9382, roughness: .72 });
    const pole = new THREE.Mesh(geo('ttP', () => new THREE.CylinderGeometry(.07, .09, 1.1, 6)),
      std({ color: 0x3f3223, roughness: 1 }));
    pole.position.y = .55; pole.castShadow = true; g.add(pole);
    const skull = new THREE.Mesh(geo('ttS', () => new THREE.SphereGeometry(.2, 10, 8)), bone);
    skull.position.y = 1.2; skull.scale.set(1, 1.15, .9); skull.castShadow = true; g.add(skull);
    for (const s of [-1, 1]) {
      const horn = new THREE.Mesh(geo('ttH', () => new THREE.ConeGeometry(.05, .3, 4)), bone);
      horn.position.set(s * .16, 1.35, 0); horn.rotation.z = s * -.6; horn.castShadow = true; g.add(horn);
    }
    const col = hexed ? 0x8a5cc4 : 0xd99a3c;
    const flame = new THREE.Mesh(geo('ttF', () => new THREE.SphereGeometry(.13, 8, 8)),
      std({ color: col, emissive: col, emissiveIntensity: 1.8, roughness: .3 }));
    flame.position.y = .95; g.add(flame);
    g.userData.flame = flame;
    g.add(this._ao(1.6));
    return g;
  },
  _hookBody() {
    const g = new THREE.Group();
    const iron = std({ color: 0x24242a, metalness: .82, roughness: .38, envMapIntensity: 1.2 });
    const post = new THREE.Mesh(geo('hP', () => new THREE.CylinderGeometry(.13, .18, 3, 8)), iron);
    post.position.y = 1.5; post.castShadow = true; post.receiveShadow = true; g.add(post);
    const crook = new THREE.Mesh(geo('hC', () => new THREE.TorusGeometry(.38, .08, 6, 12, Math.PI)), iron);
    crook.position.y = 2.6; crook.rotation.x = Math.PI / 2; crook.rotation.z = Math.PI; crook.castShadow = true; g.add(crook);
    const base = new THREE.Mesh(geo('hBs', () => new THREE.CylinderGeometry(.42, .5, .18, 10)), iron);
    base.position.y = .09; base.castShadow = true; base.receiveShadow = true; g.add(base);
    g.add(this._ao(1.9));
    return g;
  },
  _hatchBody() {
    const g = new THREE.Group();
    const iron = std({ color: 0x42424a, metalness: .85, roughness: .32 });
    const rim = new THREE.Mesh(geo('haR', () => new THREE.TorusGeometry(.85, .12, 6, 16)), iron);
    rim.rotation.x = Math.PI / 2; rim.position.y = .1; rim.castShadow = true; g.add(rim);
    const lid = new THREE.Mesh(geo('haL', () => new THREE.CylinderGeometry(.8, .8, .1, 16)),
      std({ color: 0x30303a, metalness: .8, roughness: .35 }));
    lid.position.y = .06; lid.receiveShadow = true; g.add(lid);
    g.userData.lid = lid;
    return g;
  },
  _gateBody() {
    const g = new THREE.Group();
    const iron = std({ color: 0x44444c, metalness: .72, roughness: .45 });
    for (const s of [-1, 1]) {
      const post = new THREE.Mesh(geo('gateP', () => new THREE.BoxGeometry(.6, 5, .6)), iron);
      post.position.set(s * 2, 2.5, 0); post.castShadow = true; post.receiveShadow = true; g.add(post);
    }
    const top = new THREE.Mesh(geo('gateT', () => new THREE.BoxGeometry(4.6, .8, .6)), iron);
    top.position.y = 4.6; top.castShadow = true; g.add(top);
    const bulbs = [];
    for (let i = 0; i < 3; i++) {
      const b = new THREE.Mesh(geo('gateB', () => new THREE.SphereGeometry(.15, 8, 8)),
        std({ color: 0x0e0e0e, emissive: 0x8f2f2a, emissiveIntensity: .4, roughness: .3 }));
      b.position.set(-1 + i, 5.1, 0); g.add(b); bulbs.push(b);
    }
    g.userData.bulbs = bulbs;
    return g;
  },
  _trapBody() {
    const g = new THREE.Group();
    const iron = std({ color: 0x555555, metalness: .92, roughness: .3 });
    const ring = new THREE.Mesh(geo('tR', () => new THREE.TorusGeometry(.42, .05, 6, 12)), iron);
    ring.rotation.x = Math.PI / 2; ring.position.y = .05; ring.castShadow = true; g.add(ring);
    for (let i = 0; i < 8; i++) {
      const a = i / 8 * TAU;
      const jaw = new THREE.Mesh(geo('tJ', () => new THREE.ConeGeometry(.05, .24, 4)), iron);
      jaw.position.set(Math.cos(a) * .4, .16, Math.sin(a) * .4);
      jaw.rotation.z = Math.cos(a) * .5; jaw.rotation.x = -Math.sin(a) * .5; jaw.castShadow = true; g.add(jaw);
    }
    return g;
  },
  _treeBody() {
    const g = new THREE.Group();
    const barkN = normalTex(96, (gg, s) => {
      gg.fillStyle = '#808080'; gg.fillRect(0, 0, s, s);
      for (let i = 0; i < 60; i++) {
        const v = 50 + Math.random() * 150 | 0;
        gg.strokeStyle = `rgb(${v},${v},${v})`; gg.lineWidth = 1 + Math.random() * 3;
        gg.beginPath(); gg.moveTo(Math.random() * s, 0); gg.lineTo(Math.random() * s, s); gg.stroke();
      }
    }, 2.4);
    const bark = std({ color: 0x2a2018, roughness: 1, normalMap: barkN });
    const limb = std({ color: 0x30251a, roughness: 1, normalMap: barkN });
    const tr = new THREE.Mesh(geo('trunk', () => new THREE.CylinderGeometry(.19, .36, 3.6, 7)), bark);
    tr.position.y = 1.8; tr.castShadow = true; tr.receiveShadow = true; g.add(tr);
    for (let b = 0; b < 4; b++) {
      const br = new THREE.Mesh(geo('limb', () => new THREE.CylinderGeometry(.04, .09, 1.8, 4)), limb);
      br.position.set(Math.cos(b * 1.6) * .6, 2.3 + b * .34, Math.sin(b * 1.6) * .6);
      br.rotation.z = Math.cos(b * 1.6) * .95; br.rotation.x = Math.sin(b * 1.6) * .95;
      br.castShadow = true; g.add(br);
    }
    g.add(this._ao(3.4));
    return g;
  },
  _fenceBody() {
    const g = new THREE.Group();
    const fence = std({ color: 0x2f2419, roughness: 1 });
    for (let i = 0; i < 4; i++) {
      const p = new THREE.Mesh(geo('fP', () => new THREE.BoxGeometry(.11, 1, .11)), fence);
      p.position.set(i * .9 - 1.35, .5, 0); p.castShadow = true; g.add(p);
    }
    for (const y of [.35, .75]) {
      const r = new THREE.Mesh(geo('fR', () => new THREE.BoxGeometry(3.2, .07, .05)), fence);
      r.position.y = y; r.castShadow = true; g.add(r);
    }
    return g;
  },
  _wanderer(slot) {
    const grp = new THREE.Group();
    const coat = std({ color: COAT[slot % COAT.length], roughness: .84 });
    const trousers = std({ color: 0x2a2e35, roughness: .9 });
    const skin = std({ color: 0xc0a184, roughness: .68 });
    const hair = std({ color: 0x201a14, roughness: .95 });
    const boot = std({ color: 0x1a1712, roughness: .8 });
    grp.userData.veilMats = [coat, trousers, skin, hair, boot];
    const hips = new THREE.Group(); hips.position.y = .85; grp.add(hips);
    const torso = new THREE.Mesh(geo('wT', () => new THREE.CylinderGeometry(.31, .27, .7, 10)), coat);
    torso.position.y = .4; torso.castShadow = true; torso.receiveShadow = true; hips.add(torso);
    const collar = new THREE.Mesh(geo('wC', () => new THREE.TorusGeometry(.17, .05, 6, 10)), coat);
    collar.position.y = .75; collar.rotation.x = Math.PI / 2; collar.castShadow = true; hips.add(collar);
    const pack = new THREE.Mesh(geo('wP', () => new THREE.BoxGeometry(.34, .42, .17)), trousers);
    pack.position.set(0, .42, .27); pack.castShadow = true; hips.add(pack);
    const head = new THREE.Group(); head.position.y = .95; hips.add(head);
    const skull = new THREE.Mesh(geo('wH', () => new THREE.SphereGeometry(.23, 12, 10)), skin);
    skull.scale.set(.92, 1.05, .95); skull.castShadow = true; head.add(skull);
    const cap = new THREE.Mesh(geo('wHair', () => new THREE.SphereGeometry(.24, 12, 8, 0, TAU, 0, Math.PI * .55)), hair);
    cap.position.y = .02; cap.castShadow = true; head.add(cap);
    const limbs = {};
    for (const s of [-1, 1]) {
      const sh = new THREE.Group(); sh.position.set(s * .35, .68, 0); hips.add(sh);
      const up = new THREE.Mesh(geo('wU', () => new THREE.CylinderGeometry(.072, .066, .34, 6)), coat);
      up.position.y = -.17; up.castShadow = true; sh.add(up);
      const el = new THREE.Group(); el.position.y = -.34; sh.add(el);
      const fo = new THREE.Mesh(geo('wF', () => new THREE.CylinderGeometry(.062, .056, .3, 6)), coat);
      fo.position.y = -.15; fo.castShadow = true; el.add(fo);
      const hand = new THREE.Mesh(geo('wHand', () => new THREE.SphereGeometry(.055, 6, 6)), skin);
      hand.position.y = -.32; el.add(hand);
      limbs[s < 0 ? 'armL' : 'armR'] = sh; limbs[s < 0 ? 'elL' : 'elR'] = el;
      const hip = new THREE.Group(); hip.position.set(s * .14, 0, 0); hips.add(hip);
      const th = new THREE.Mesh(geo('wTh', () => new THREE.CylinderGeometry(.098, .088, .4, 6)), trousers);
      th.position.y = -.2; th.castShadow = true; hip.add(th);
      const kn = new THREE.Group(); kn.position.y = -.4; hip.add(kn);
      const sh2 = new THREE.Mesh(geo('wSh', () => new THREE.CylinderGeometry(.082, .076, .38, 6)), trousers);
      sh2.position.y = -.19; kn.add(sh2);
      const ft = new THREE.Mesh(geo('wFt', () => new THREE.BoxGeometry(.13, .08, .23)), boot);
      ft.position.set(0, -.4, -.04); ft.castShadow = true; kn.add(ft);
      limbs[s < 0 ? 'legL' : 'legR'] = hip; limbs[s < 0 ? 'knL' : 'knR'] = kn;
    }
    const lampGrp = new THREE.Group();
    const cage = new THREE.Mesh(geo('wLa', () => new THREE.CylinderGeometry(.075, .075, .14, 6)),
      std({ color: 0x2a2a2a, metalness: .8, roughness: .35 }));
    lampGrp.add(cage);
    const fire = new THREE.Mesh(geo('wFl', () => new THREE.SphereGeometry(.045, 6, 6)),
      std({ color: 0xd99a3c, emissive: 0xd99a3c, emissiveIntensity: 2.4 }));
    lampGrp.add(fire);
    const lampLight = this._lamp(new THREE.PointLight(0xd99a3c, 1., 10, 2), 20);
    lampGrp.add(lampLight);
    lampGrp.position.set(.38, .34, -.14); hips.add(lampGrp);
    grp.userData.hips = hips; grp.userData.head = head; grp.userData.limbs = limbs;
    grp.userData.lamp = lampGrp; grp.userData.lampLight = lampLight;
    grp.add(this._ao(1.7));
    return grp;
  },
  _monster(kind) {
    const grp = new THREE.Group();
    const hide = kind === 'kapkan' ? 0x53493c : kind === 'kolotun' ? 0x63453a : 0x51564a;
    const flesh = std({ color: hide, roughness: .88 });
    const dark = std({ color: 0x1f231c, roughness: 1 });
    const rags = std({ color: 0x161a12, roughness: 1, side: THREE.DoubleSide });
    const bone = std({ color: 0xb2ab98, roughness: .55 });
    const iron = std({ color: 0x454545, metalness: .9, roughness: .32, envMapIntensity: 1.3 });
    const eyeMat = std({ color: 0xc4453f, emissive: 0xc4453f, emissiveIntensity: 2.8 });
    grp.userData.veilMats = [flesh, dark, rags, bone, iron, eyeMat];
    const hips = new THREE.Group(); hips.position.y = 1;
    hips.scale.setScalar(kind === 'kolotun' ? 1.16 : 1); grp.add(hips);
    const torso = new THREE.Mesh(geo('mT', () => new THREE.CylinderGeometry(.4, .52, 1, 10)), flesh);
    torso.position.y = .55; torso.rotation.x = .22; torso.castShadow = true; torso.receiveShadow = true; hips.add(torso);
    const chest = new THREE.Mesh(geo('mC', () => new THREE.SphereGeometry(.47, 12, 10)), flesh);
    chest.position.set(0, .95, -.1); chest.scale.set(1.2, .85, .85); chest.castShadow = true; hips.add(chest);
    const shroud = new THREE.Mesh(geo('mS', () => new THREE.ConeGeometry(.7, 1.4, 10, 1, true)), rags);
    shroud.position.y = -.2; shroud.castShadow = true; hips.add(shroud);
    const head = new THREE.Group(); head.position.set(0, 1.35, -.15); hips.add(head);
    const skull = new THREE.Mesh(geo('mH', () => new THREE.SphereGeometry(.27, 12, 10)), flesh);
    skull.scale.set(.9, 1.25, 1.1); skull.castShadow = true; head.add(skull);
    if (kind === 'kapkan') {
      const mask = new THREE.Mesh(geo('mMk', () => new THREE.BoxGeometry(.42, .5, .2)), iron);
      mask.position.set(0, .02, -.16); mask.castShadow = true; head.add(mask);
      for (let i = 0; i < 5; i++) {
        const tooth = new THREE.Mesh(geo('mTo', () => new THREE.ConeGeometry(.03, .12, 4)), bone);
        tooth.position.set(-.14 + i * .07, -.16, -.26); tooth.rotation.x = Math.PI; head.add(tooth);
      }
    } else if (kind === 'kolotun') {
      const helm = new THREE.Mesh(geo('mHm', () => new THREE.SphereGeometry(.3, 12, 8, 0, TAU, 0, Math.PI * .6)), iron);
      helm.position.y = .06; helm.castShadow = true; head.add(helm);
      const jaw = new THREE.Mesh(geo('mJw', () => new THREE.BoxGeometry(.3, .16, .24)), bone);
      jaw.position.set(0, -.2, -.14); head.add(jaw);
    } else {
      const mask = new THREE.Mesh(geo('mMv', () => new THREE.SphereGeometry(.23, 12, 8, 0, TAU, 0, Math.PI * .6)), bone);
      mask.position.set(0, .06, -.08); mask.rotation.x = -.4; head.add(mask);
      const jaw = new THREE.Mesh(geo('mJv', () => new THREE.ConeGeometry(.15, .36, 6)), bone);
      jaw.position.set(0, -.2, -.2); jaw.rotation.x = Math.PI * .85; head.add(jaw);
      for (const s of [-1, 1]) {
        const horn = new THREE.Mesh(geo('mHn', () => new THREE.ConeGeometry(.065, .58, 5)), bone);
        horn.position.set(s * .18, .3, .05); horn.rotation.z = s * -.5; horn.rotation.x = -.3; horn.castShadow = true; head.add(horn);
      }
    }
    for (const s of [-1, 1]) {
      const eye = new THREE.Mesh(geo('mE', () => new THREE.SphereGeometry(.045, 6, 6)), eyeMat);
      eye.position.set(s * .1, .05, -.24); head.add(eye);
      const shoulder = new THREE.Mesh(geo('mSh', () => new THREE.SphereGeometry(.21, 10, 8)), flesh);
      shoulder.position.set(s * .52, 1.05, -.05); shoulder.castShadow = true; hips.add(shoulder);
      const arm = new THREE.Group(); arm.position.set(s * .52, 1, -.1);
      arm.rotation.x = .4; arm.rotation.z = s * .2; hips.add(arm);
      const up = new THREE.Mesh(geo('mU', () => new THREE.CylinderGeometry(.1, .08, .6, 6)), flesh);
      up.position.y = -.3; up.castShadow = true; arm.add(up);
      const el = new THREE.Group(); el.position.y = -.6; arm.add(el);
      const fo = new THREE.Mesh(geo('mF', () => new THREE.CylinderGeometry(.08, .06, .6, 6)), flesh);
      fo.position.y = -.3; fo.castShadow = true; el.add(fo);
      for (let c = 0; c < 3; c++) {
        const cl = new THREE.Mesh(geo('mCl', () => new THREE.ConeGeometry(.028, .3, 4)), bone);
        cl.position.set((c - 1) * .06, -.65, -.05); cl.rotation.x = Math.PI * .9; el.add(cl);
      }
      const hip = new THREE.Group(); hip.position.set(s * .2, 0, 0); hips.add(hip);
      const th = new THREE.Mesh(geo('mTh', () => new THREE.CylinderGeometry(.13, .11, .5, 6)), dark);
      th.position.y = -.25; th.castShadow = true; hip.add(th);
      const kn = new THREE.Group(); kn.position.y = -.5; hip.add(kn);
      const sh = new THREE.Mesh(geo('mSn', () => new THREE.CylinderGeometry(.11, .09, .45, 6)), dark);
      sh.position.y = -.22; kn.add(sh);
      const hoof = new THREE.Mesh(geo('mHf', () => new THREE.BoxGeometry(.2, .12, .34)), dark);
      hoof.position.set(0, -.46, -.06); hoof.castShadow = true; kn.add(hoof);
    }
    for (let i = 0; i < 3; i++) {
      const spike = new THREE.Mesh(geo('mSp', () => new THREE.ConeGeometry(.055, .38, 4)), bone);
      spike.position.set(0, .35 + i * .32, .4); spike.rotation.x = -.7; spike.castShadow = true; hips.add(spike);
    }
    const aura = this._lamp(new THREE.PointLight(0x8f2f2a, .7, 9, 2), 18);
    aura.position.y = 1.3; hips.add(aura);
    const stain = new THREE.Mesh(geo('stain', () => new THREE.CircleGeometry(3, 20, -Math.PI / 2 - .6, 1.2)),
      new THREE.MeshBasicMaterial({ color: 0x8f2f2a, transparent: true, opacity: .3, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
    stain.rotation.x = -Math.PI / 2; stain.position.set(0, .04, -1.6); stain.name = 'stain';
    stain.userData.noMerge = true; grp.add(stain);
    grp.userData.hips = hips; grp.userData.head = head;
    grp.add(this._ao(2.2));
    return grp;
  },

  sync(snap, killerView) {
    const P = this.props, t = performance.now();
    this._reconcile(P.gens, snap.gens.map(g => g.id), (id) => {
      const s = assets.spawn('generator', { state: 'idle' });
      const g = snap.gens.find(x => x.id === id);
      s.root.position.set(g.x, 0, g.z);
      const light = this._lamp(new THREE.PointLight(0xd99a3c, 1.5, 14, 2), 30);
      light.position.y = 3.6; s.root.add(light);
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glowTex('rgba(217,154,60,.5)', 'rgba(217,154,60,0)'),
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      halo.position.y = 4.5; halo.scale.set(3.4, 3.4, 1); s.root.add(halo);
      const aura = new THREE.Mesh(geo('gA', () => new THREE.TorusGeometry(1.6, .045, 6, 20)),
        new THREE.MeshBasicMaterial({ color: 0xc4453f, transparent: true, opacity: .6, depthWrite: false }));
      aura.rotation.x = Math.PI / 2; aura.position.y = .08; aura.userData.noMerge = true; s.root.add(aura);
      s.root.userData.light = light; s.root.userData.halo = halo; s.root.userData.aura = aura;
      s.root.userData.anim = s;
      this.scene.add(s.root);
      return s.root;
    });
    for (const g of snap.gens) {
      const m = P.gens[g.id], u = m.userData, live = g.pct > 0 && !g.done;
      if (m.userData.pistons) {
        m.userData.pistons.forEach((p, i) => {
          const on = live && g.pct > i * 25;
          p.position.y = 1.3 + (on ? Math.sin(t / 118 + i) * .14 : 0);
          p.material.emissiveIntensity = on ? .8 : (g.done ? .25 : 0);
        });
        const blink = g.done ? 1 : .34 + .66 * Math.abs(Math.sin(t / 300));
        const c0 = g.done ? 0x8fd14f : (g.reg ? 0x8f2f2a : 0xd99a3c);
        m.userData.bulb.material.emissive.setHex(c0);
        m.userData.bulb.material.emissiveIntensity = g.done ? 2.1 : blink * 1.3;
      }
      if (u.anim) { u.anim.play(g.done ? 'done' : live ? 'working' : 'idle'); u.anim.update(1 / 60); }
      const col = g.done ? 0x8fd14f : (g.reg ? 0x8f2f2a : 0xd99a3c);
      u.light.color.setHex(col);
      u.light.intensity = g.done ? 2.3 : .9 + g.pct / 100 * 1.3;
      u.halo.material.opacity = g.done ? .5 : .22 + g.pct / 320;
      u.halo.material.color.setHex(col);
      u.aura.visible = killerView && !g.done;
      if (u.aura.visible) u.aura.material.opacity = .4 + .28 * Math.sin(t / 420);
    }

    this._reconcile(P.gates, snap.gates.map((_, i) => i), () => {
      const s = assets.spawn('gate');
      const light = this._lamp(new THREE.PointLight(0x8f2f2a, .8, 14, 2), 34);
      light.position.y = 5; s.root.add(light);
      s.root.userData.light = light; s.root.userData.anim = s;
      this.scene.add(s.root); return s.root;
    });
    snap.gates.forEach((g, i) => {
      const m = P.gates[i], u = m.userData;
      m.position.set(g.x, 0, g.z);
      if (m.userData.bulbs) m.userData.bulbs.forEach((b, j) => {
        const lit = g.open || g.pct / 20 > (j + 1) / 4;
        b.material.emissive.setHex(g.open ? 0x8fd14f : 0x8f2f2a);
        b.material.emissiveIntensity = lit ? 2.1 : .3;
      });
      u.anim.play(g.open ? 'open' : 'idle'); u.anim.update(1 / 60);
      u.light.color.setHex(g.open ? 0x8fd14f : (snap.powered ? 0xd99a3c : 0x8f2f2a));
      u.light.intensity = g.open ? 2.3 : (snap.powered ? 1. : .5);
    });

    this._reconcile(P.pallets, snap.pallets.map(p => p.id), (id) => {
      const p = snap.pallets.find(x => x.id === id);
      const s = assets.spawn('pallet');
      s.root.position.set(p.x, 0, p.z); s.root.rotation.y = p.yaw * Math.PI / 180;
      s.root.userData.state = ''; s.root.userData.anim = s;
      this.scene.add(s.root); return s.root;
    });
    for (const p of snap.pallets) {
      const m = P.pallets[p.id];
      if (m.userData.state === p.state) continue;
      m.userData.state = p.state;
      const pv = m.userData.pivot;
      if (pv) {
        if (p.state === 'up') { pv.rotation.x = -1.32; pv.position.set(0, .09, -.5); m.visible = true; }
        else if (p.state === 'down') { pv.rotation.x = 0; pv.position.set(0, .02, .55); m.visible = true; }
        else m.visible = false;
      } else {
        m.visible = p.state !== 'gone';
        m.userData.anim.play(p.state === 'down' ? 'down' : 'idle', 0);
        m.rotation.x = p.state === 'down' ? -Math.PI / 2 : 0;
      }
      this.renderer.shadowMap.needsUpdate = true;
    }

    this._reconcile(P.traps, snap.traps.map(x => x.id), (id) => {
      const t2 = snap.traps.find(x => x.id === id);
      const s = assets.spawn('trap');
      s.root.position.set(t2.x, 0, t2.z); this.scene.add(s.root); return s.root;
    });
    this._reconcile(P.lockers, snap.lockers.map(x => x.id), (id) => {
      const l = snap.lockers.find(x => x.id === id);
      const s = assets.spawn('locker');
      s.root.position.set(l.x, 0, l.z); s.root.userData.anim = s;
      this.scene.add(s.root); return s.root;
    });
    for (const l of snap.lockers) {
      const m = P.lockers[l.id], door = m.userData.door;
      if (door) door.rotation.y += ((l.open ? -1.15 : 0) - door.rotation.y) * .25;
      else { m.userData.anim.play(l.open ? 'open' : 'idle'); m.userData.anim.update(1 / 60); }
    }
    this._reconcile(P.chests, snap.chests.map(x => x.id), (id) => {
      const c = snap.chests.find(x => x.id === id);
      const s = assets.spawn('chest');
      s.root.position.set(c.x, 0, c.z); s.root.userData.anim = s;
      this.scene.add(s.root); return s.root;
    });
    for (const c of snap.chests) {
      const m = P.chests[c.id], lid = m.userData.lid;
      if (lid) lid.rotation.x += ((c.opened ? -1.2 : 0) - lid.rotation.x) * .2;
      else { m.userData.anim.play(c.opened ? 'open' : 'idle'); m.userData.anim.update(1 / 60); }
    }
    this._reconcile(P.totems, snap.totems.map(x => x.id), (id) => {
      const tt = snap.totems.find(x => x.id === id);
      const s = assets.spawn(tt.hexed ? 'totem_hex' : 'totem');
      s.root.position.set(tt.x, 0, tt.z);
      const col = tt.hexed ? 0x8a5cc4 : 0xd99a3c;
      const light = this._lamp(new THREE.PointLight(col, .8, 8, 2), 18);
      light.position.y = 1; s.root.add(light);
      s.root.userData.light = light; s.root.userData.anim = s;
      this.scene.add(s.root); return s.root;
    });
    for (const tt of snap.totems) {
      const m = P.totems[tt.id];
      m.visible = !tt.gone;
      if (!m.visible) continue;
      const f = .5 + .5 * Math.sin(t / 160 + tt.id);
      if (m.userData.flame) m.userData.flame.material.emissiveIntensity = 1.3 + f * .8;
      m.userData.light.intensity = .55 + f * .35;
      m.userData.anim.update(1 / 60);
    }

    if (snap.hatch) {
      if (!this.hatch) {
        const s = assets.spawn('hatch');
        const halo = new THREE.Sprite(new THREE.SpriteMaterial({
          map: glowTex('rgba(143,209,79,.55)', 'rgba(143,209,79,0)'),
          transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
        halo.position.y = .4; halo.scale.set(4.4, 4.4, 1); s.root.add(halo);
        const light = this._lamp(new THREE.PointLight(0x8fd14f, 1.3, 11, 2), 30);
        light.position.y = .6; s.root.add(light);
        s.root.userData.halo = halo;
        this.hatch = s.root; this.scene.add(this.hatch);
      }
      this.hatch.visible = true;
      this.hatch.position.set(snap.hatch.x, 0, snap.hatch.z);
      if (this.hatch.userData.lid) this.hatch.userData.lid.rotation.z = Math.sin(t / 900) * .05;
      this.hatch.userData.halo.material.opacity = .5 + .2 * Math.sin(t / 500);
    } else if (this.hatch) this.hatch.visible = false;
  },

  _reconcile(store, keys, make) {
    const want = new Set(keys);
    for (const k of Object.keys(store)) {
      const key = isNaN(+k) ? k : +k;
      if (!want.has(key)) { this.scene.remove(store[k]); delete store[k]; }
    }
    for (const k of keys) if (!store[k]) store[k] = make(k);
  },

  rig(team, slot, monster) {
    const entity = team === 'killer' ? ('monster_' + (monster || 'morok')) : 'survivor';
    const s = assets.spawn(entity, { slot, state: 'idle' });
    const grp = s.root;
    grp.userData.key = `${team}|${monster || ''}`;
    grp.userData.team = team;
    grp.userData.phase = Math.random() * 6;
    grp.userData.anim = s;
    grp.userData.custom = s.custom;
    grp.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    if (s.custom || !grp.userData.veilMats) {
      const mats = [];
      grp.traverse(o => {
        if (!o.isMesh) return;
        (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { if (m) mats.push(m); });
      });
      grp.userData.veilMats = mats;
    }
    this.scene.add(grp);
    this.renderer.shadowMap.needsUpdate = true;
    return grp;
  },

  dropRig(slot) {
    const r = this.rigs[slot];
    if (r) { this.scene.remove(r); delete this.rigs[slot]; }
    this.clearScratch(slot); this.clearBlood(slot);
  },

  scratch(slot, marks) {
    let pad = this.scratchPad[slot];
    if (!pad) { pad = this.scratchPad[slot] = new THREE.Group(); this.scene.add(pad); }
    while (pad.children.length > marks.length) pad.remove(pad.children[pad.children.length - 1]);
    const now = Date.now() / 1000;
    marks.forEach((m, i) => {
      let q = pad.children[i];
      if (!q) {
        q = new THREE.Mesh(geo('scr', () => new THREE.PlaneGeometry(.5, .5)),
          new THREE.MeshBasicMaterial({ color: 0xc4453f, transparent: true, opacity: .6, blending: THREE.AdditiveBlending, depthWrite: false }));
        q.rotation.x = -Math.PI / 2; q.userData.noMerge = true; pad.add(q);
      }
      q.position.set(m[0], .03, m[1]);
      q.material.opacity = Math.max(0, 1 - (now - m[2]) / 10) * .8;
    });
  },
  clearScratch(slot) { const p = this.scratchPad[slot]; if (p) { this.scene.remove(p); delete this.scratchPad[slot]; } },
  blood(slot, x, z) {
    let m = this.bloodPad[slot];
    if (!m) {
      m = this.bloodPad[slot] = new THREE.Mesh(geo('bld', () => new THREE.CircleGeometry(.55, 12)),
        new THREE.MeshBasicMaterial({ color: 0x4a0d0b, transparent: true, opacity: .6, depthWrite: false }));
      m.rotation.x = -Math.PI / 2; m.userData.noMerge = true; this.scene.add(m);
    }
    m.position.set(x, .02, z);
  },
  clearBlood(slot) { const m = this.bloodPad[slot]; if (m) { this.scene.remove(m); delete this.bloodPad[slot]; } },
  puff(x, z) {
    if (this.puffs.length > 16) return;
    const m = new THREE.Mesh(geo('puff', () => new THREE.PlaneGeometry(.34, .34)),
      new THREE.MeshBasicMaterial({ color: 0x9fb6d4, transparent: true, opacity: .28, depthWrite: false }));
    m.rotation.x = -Math.PI / 2; m.position.set(x, .05, z); m.userData.life = .6;
    m.userData.noMerge = true;
    this.scene.add(m); this.puffs.push(m);
  },
  gore(x, z) {
    if (x === undefined) return;
    const n = this.tier.particles > .5 ? 8 : 4;
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(geo('gore', () => new THREE.PlaneGeometry(.2, .2)),
        new THREE.MeshBasicMaterial({ color: 0x8f2f2a, transparent: true, opacity: .9, depthWrite: false }));
      m.rotation.x = -Math.PI / 2;
      m.position.set(x + (Math.random() - .5), .06 + Math.random() * .4, z + (Math.random() - .5));
      m.userData.life = .7; m.userData.vx = (Math.random() - .5) * 3; m.userData.vz = (Math.random() - .5) * 3;
      m.userData.noMerge = true;
      this.scene.add(m); this.gore.push(m);
    }
  },

  step(dt, focus, opts) {
    const o = opts || {};
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const m = this.puffs[i]; m.userData.life -= dt;
      m.material.opacity = Math.max(0, m.userData.life / .6 * .28); m.position.y += dt * .5;
      if (m.userData.life <= 0) { this.scene.remove(m); m.material.dispose(); this.puffs.splice(i, 1); }
    }
    for (let i = this.gore.length - 1; i >= 0; i--) {
      const m = this.gore[i]; m.userData.life -= dt;
      m.position.x += m.userData.vx * dt; m.position.z += m.userData.vz * dt;
      m.position.y = Math.max(.05, m.position.y - dt * 2);
      m.material.opacity = Math.max(0, m.userData.life / .7 * .9);
      if (m.userData.life <= 0) { this.scene.remove(m); m.material.dispose(); this.gore.splice(i, 1); }
    }
    const t = performance.now();
    const range = this.motes ? this.motes.geometry.drawRange.count : 0;
    if (this.motes && range > 0) {
      const p = this.motes.geometry.attributes.position;
      for (let i = 0; i < range; i++) { let y = p.getY(i) + dt * .16; if (y > 6.5) y = .3; p.setY(i, y); }
      p.needsUpdate = true;
    }
    if (this.ash) {
      const ar = this.ash.geometry.drawRange.count;
      const p = this.ash.geometry.attributes.position;
      for (let i = 0; i < ar; i++) {
        let y = p.getY(i) - dt * (.22 + (i % 5) * .05);
        if (y < .05) y = 8.5;
        p.setY(i, y);
      }
      p.needsUpdate = true;
    }
    if (this.sparks) {
      const sr = this.sparks.geometry.drawRange.count;
      const p = this.sparks.geometry.attributes.position;
      for (let i = 0; i < sr; i++) p.setY(i, 1.2 + Math.sin(t / 900 + i) * .5);
      p.needsUpdate = true;
    }
    for (const m of this.mist) {
      if (!m.visible) continue;
      m.position.x += Math.sin(t / 4000 + m.userData.sp) * dt * m.userData.sp;
      m.material.opacity = .06 + Math.sin(t / 3000 + m.userData.sp) * .022;
      m.updateMatrix();
    }
    if (focus) {
      this.moon.position.set(focus.x + 26, 76, focus.z + 15);
      this.moon.target.position.set(focus.x, 0, focus.z);
      this.moon.target.updateMatrixWorld();
    }
    const flick = .84 + Math.sin(t / 90) * .08 + Math.sin(t / 37) * .05;
    this.torch.intensity = (o.torch == null ? 2.4 : o.torch) * flick;
    this.torch.color.setHex(o.torchColor == null ? 0xffd7a0 : o.torchColor);
    this.torch.angle = o.torchAngle == null ? .62 : o.torchAngle;
    this.torch.visible = this.torch.intensity > .02;
    this.camLamp.intensity = o.lamp == null ? .45 : o.lamp;
    this.camLamp.color.setHex(o.lampColor == null ? 0xc3d2e6 : o.lampColor);

    const cp = this.camera.position, list = [];
    for (const l of this.lamps) {
      if (!l.parent || !l.parent.visible) { if (l.visible) l.visible = false; continue; }
      l.getWorldPosition(this._v2);
      list.push([this._v2.distanceTo(cp), l]);
    }
    list.sort((a, b) => a[0] - b[0]);
    const cap = this.lightCap || 4;
    for (let i = 0; i < list.length; i++) {
      const [d, l] = list[i];
      const on = i < cap && d < (l.userData.reach || 24);
      if (l.visible !== on) l.visible = on;
    }

    // real-time shadows, refreshed at the tier's rate instead of every frame
    this._shadowT += dt;
    const period = 1 / (this.tier.shadowHz || 20);
    if (this._shadowT >= period) {
      this._shadowT = 0;
      this.renderer.shadowMap.needsUpdate = true;
    }
  },

  render() {
    const r = this.renderer;
    if (!this.rtScene) { r.setRenderTarget(null); r.render(this.scene, this.camera); return; }
    r.setRenderTarget(this.rtScene);
    r.clear();
    r.render(this.scene, this.camera);

    if (this.moonDisc) {
      this._v.copy(this.moonDisc.position).project(this.camera);
      this._sun.set((this._v.x + 1) / 2, (this._v.y + 1) / 2);
      if (this._v.z > 1) this._sun.set(.5, -1);
    }
    this.matComp.uniforms.uSun.value.copy(this._sun);

    this.quad.material = this.matBright;
    this.matBright.uniforms.tSrc.value = this.rtScene.texture;
    r.setRenderTarget(this.rtA); r.clear(); r.render(this.quadScene, this.quadCam);

    this.quad.material = this.matBlur;
    const w = this.rtA.width, h = this.rtA.height;
    const iters = this.bloomIter || 1;
    for (let i = 0; i < iters; i++) {
      this.matBlur.uniforms.tSrc.value = this.rtA.texture;
      this.matBlur.uniforms.uDir.value.set((1.4 + i) / w, 0);
      r.setRenderTarget(this.rtB); r.clear(); r.render(this.quadScene, this.quadCam);
      this.matBlur.uniforms.tSrc.value = this.rtB.texture;
      this.matBlur.uniforms.uDir.value.set(0, (1.4 + i) / h);
      r.setRenderTarget(this.rtA); r.clear(); r.render(this.quadScene, this.quadCam);
    }

    this.quad.material = this.matComp;
    this.matComp.uniforms.tScene.value = this.rtScene.texture;
    this.matComp.uniforms.tBloom.value = this.rtA.texture;
    r.setRenderTarget(null);
    r.clear();
    r.render(this.quadScene, this.quadCam);
  },
};