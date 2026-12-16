// game/static/game/js/world.js
const THREE = window.THREE;
const TAU = Math.PI * 2;
import { assets } from './assets.js';

const G = {};
const geo = (k, f) => (G[k] || (G[k] = f()));
const std = o => new THREE.MeshStandardMaterial(Object.assign({ roughness: .9, metalness: 0 }, o));
function tex(size, draw) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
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

const VEIL_VERT = `
#include <common>
#include <skinning_pars_vertex>
varying vec3 vN; varying vec3 vV;
void main(){
  #include <beginnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
  vec4 mv = modelViewMatrix * vec4( transformed, 1.0 );
  vN = normalize( normalMatrix * objectNormal );
  vV = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;
const VEIL_FRAG = `
uniform sampler2D tScene; uniform vec2 uRes;
uniform float uTime, uStrength, uAmount; uniform vec3 uBody;
varying vec3 vN; varying vec3 vV;
void main(){
  vec2 uv = gl_FragCoord.xy / uRes;
  float n1 = sin(uv.y * 88.0 + uTime * 2.2);
  float n2 = sin(uv.x * 71.0 - uTime * 1.8);
  float n3 = sin((uv.x + uv.y) * 53.0 + uTime * 1.25);
  float fres = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.6);
  vec2 off = vec2(n1, n2 * 0.7 + n3 * 0.3) * uStrength * (0.35 + fres * 1.7);
  vec3 bg = texture2D(tScene, clamp(uv + off, vec2(0.002), vec2(0.998))).rgb;
  vec3 col = mix(uBody, bg, uAmount);
  col += vec3(1.0) * fres * 0.07 * uAmount;
  gl_FragColor = vec4(col, 1.0);
}`;

export const world = {
  renderer: null, scene: null, camera: null, clock: null,
  moon: null, camLamp: null, beam: null, beamTarget: null, beamCone: null, beamDust: null,
  vm: null, vmEntity: '', vmInst: null, claws: null, clawArms: [],
  rigs: {}, contacts: {}, propInstances: [],
  props: { gens: {}, gates: {}, pallets: {}, traps: {}, lockers: {}, chests: {}, totems: {} },
  hatch: null, statics: [], lamps: [], mist: [], motes: null, sparks: null, grass: null, pebbles: null,
  scratchPad: {}, bloodPad: {}, puffs: [], gore: [],
  built: false, quality: 'high', groundMat: null, wallMat: null, coverMat: null,
  frameMat: null, trimMat: null, mapGroup: null, hitboxes: null, _hbKey: '',
  exposure: 1.05, beamGain: 1, veilGain: 1, wire: false, fogBase: .05, moonBase: 2.2,
  rt: null, _anyVeil: false,
  _v: new THREE.Vector3(), _v2: new THREE.Vector3(), _v3: new THREE.Vector3(),
  _res: new THREE.Vector2(),

  init(canvas) {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x04070a);
    this.scene.fog = new THREE.FogExp2(0x04070a, this.fogBase);
    this.camera = new THREE.PerspectiveCamera(72, innerWidth / innerHeight, .05, 82);
    this.camera.position.set(50, 2.3, 18);
    this.scene.add(this.camera);

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, stencil: false, powerPreference: 'high-performance' });
    this.renderer.setSize(innerWidth, innerHeight);
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.35));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = true;
    this.renderer.outputEncoding = THREE.sRGBEncoding;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = this.exposure;
    this.renderer.physicallyCorrectLights = true;

    this.scene.add(new THREE.HemisphereLight(0x1a2836, 0x05080a, .28));
    this.scene.add(new THREE.AmbientLight(0x0d151d, .26));

    this.moon = new THREE.DirectionalLight(0xa8c0e0, this.moonBase);
    this.moon.castShadow = true;
    this.moon.shadow.mapSize.set(2048, 2048);
    const sc = this.moon.shadow.camera;
    sc.left = -24; sc.right = 24; sc.top = 24; sc.bottom = -24; sc.near = 28; sc.far = 130;
    this.moon.shadow.bias = -.00035; this.moon.shadow.normalBias = .024; this.moon.shadow.radius = 2.2;
    this.scene.add(this.moon); this.scene.add(this.moon.target);
    const rim = new THREE.DirectionalLight(0x33507a, .55); rim.position.set(-40, 22, -56); this.scene.add(rim);
    const bounce = new THREE.DirectionalLight(0x3a2c20, .28); bounce.position.set(28, 8, -36); this.scene.add(bounce);

    this.camLamp = new THREE.PointLight(0xc3d2e6, 1.2, 11, 2);
    this.camera.add(this.camLamp);

    this.beam = new THREE.SpotLight(0xffdcae, 26, 30, .40, .58, 1.5);
    this.beam.castShadow = true;
    this.beam.shadow.mapSize.set(1024, 1024);
    this.beam.shadow.camera.near = .3; this.beam.shadow.camera.far = 30;
    this.beam.shadow.bias = -.0006; this.beam.shadow.normalBias = .022;
    this.beamTarget = new THREE.Object3D();
    this.scene.add(this.beam); this.scene.add(this.beamTarget);
    this.beam.target = this.beamTarget;

    const coneGeo = new THREE.ConeGeometry(1, 1, 26, 1, true);
    coneGeo.translate(0, -.5, 0); coneGeo.rotateX(-Math.PI / 2);
    this.beamCone = new THREE.Mesh(coneGeo, new THREE.MeshBasicMaterial({
      color: 0xffd9a4, transparent: true, opacity: .05, depthWrite: false,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    this.beamCone.renderOrder = 3; this.beamCone.userData.noVeil = true;
    this.scene.add(this.beamCone);

    const bdg = new THREE.BufferGeometry(), bdp = [];
    for (let i = 0; i < 60; i++) bdp.push((Math.random() - .5) * 2, (Math.random() - .5) * 2, Math.random());
    bdg.setAttribute('position', new THREE.Float32BufferAttribute(bdp, 3));
    this.beamDust = new THREE.Points(bdg, new THREE.PointsMaterial({
      color: 0xffe4bb, size: .045, transparent: true, opacity: .5, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.scene.add(this.beamDust);

    this.rt = new THREE.WebGLRenderTarget(2, 2, {
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat, depthBuffer: true, stencilBuffer: false });
    this.rt.texture.encoding = THREE.sRGBEncoding;

    const disc = new THREE.Mesh(geo('moon', () => new THREE.SphereGeometry(3, 16, 16)),
      new THREE.MeshBasicMaterial({ color: 0xe6ecdc, fog: false }));
    disc.position.set(50, 86, 26); this.scene.add(disc);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex('rgba(190,208,236,.42)', 'rgba(190,208,236,0)'),
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    halo.position.copy(disc.position); halo.scale.set(26, 26, 1); this.scene.add(halo);

    const sg = new THREE.BufferGeometry(), sp = [];
    for (let i = 0; i < 260; i++) {
      const a = Math.random() * TAU, e = Math.random() * Math.PI * .4, r = 70;
      sp.push(50 + Math.cos(a) * Math.cos(e) * r, Math.sin(e) * r + 20, 50 + Math.sin(a) * Math.cos(e) * r);
    }
    sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
    this.scene.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: 0x9fb2cc, size: .34, transparent: true, opacity: .5, fog: false })));

    const mg = new THREE.BufferGeometry(), mp = [];
    for (let i = 0; i < 130; i++) mp.push(Math.random() * 100, Math.random() * 6 + .3, Math.random() * 100);
    mg.setAttribute('position', new THREE.Float32BufferAttribute(mp, 3));
    this.motes = new THREE.Points(mg, new THREE.PointsMaterial({ color: 0x8fb0d0, size: .05, transparent: true, opacity: .34, depthWrite: false }));
    this.scene.add(this.motes);

    const fg = new THREE.BufferGeometry(), fp = [];
    for (let i = 0; i < 24; i++) fp.push(Math.random() * 100, 1 + Math.random() * 1.4, Math.random() * 100);
    fg.setAttribute('position', new THREE.Float32BufferAttribute(fp, 3));
    this.sparks = new THREE.Points(fg, new THREE.PointsMaterial({ color: 0x8fd14f, size: .12, transparent: true, opacity: .8, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.scene.add(this.sparks);

    const mt = glowTex('rgba(104,126,150,.36)', 'rgba(104,126,150,0)');
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(geo('mist', () => new THREE.PlaneGeometry(48, 48)),
        new THREE.MeshBasicMaterial({ map: mt, transparent: true, opacity: .075, depthWrite: false, blending: THREE.AdditiveBlending }));
      m.rotation.x = -Math.PI / 2;
      m.position.set(16 + i * 26, .45 + i * .13, 22 + (i % 2) * 50);
      m.userData.sp = .2 + Math.random() * .3;
      this.scene.add(m); this.mist.push(m);
    }

    this.vm = new THREE.Group();
    this.vm.visible = false;
    this.camera.add(this.vm);
    this._claws();
    this._registerFallbacks();
    this.clock = new THREE.Clock();
    addEventListener('resize', () => {
      this.camera.aspect = innerWidth / innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(innerWidth, innerHeight);
      this._sizeVeil();
    });
    this._sizeVeil();
  },

  _veilUniforms() {
    return {
      tScene: { value: this.rt ? this.rt.texture : null },
      uRes: { value: new THREE.Vector2(1, 1) },
      uTime: { value: 0 }, uStrength: { value: .012 }, uAmount: { value: 1 },
      uBody: { value: new THREE.Color(0x4e5347) },
    };
  },
  _veilMaterial(uniforms, skinning) {
    return new THREE.ShaderMaterial({ uniforms, vertexShader: VEIL_VERT, fragmentShader: VEIL_FRAG,
      toneMapped: false, skinning: !!skinning });
  },
  _sizeVeil() {
    if (!this.rt) return;
    this.renderer.getDrawingBufferSize(this._res);
    this.rt.setSize(Math.max(2, Math.floor(this._res.x * .7)), Math.max(2, Math.floor(this._res.y * .7)));
  },

  setExposure(v) { this.exposure = v; this.renderer.toneMappingExposure = v; },
  setBeamGain(v) { this.beamGain = v; },
  setVeilGain(v) { this.veilGain = v; },
  setFog(v) { this.fogBase = v; if (this.scene.fog) this.scene.fog.density = v; },
  setMoon(v) { this.moonBase = v; if (this.moon) this.moon.intensity = v; },

  setWire(on) {
    this.wire = !!on;
    for (const m of [this.groundMat, this.wallMat, this.coverMat, this.frameMat, this.trimMat]) {
      if (m) { m.wireframe = this.wire; m.needsUpdate = true; }
    }
    if (this.mapGroup) this.mapGroup.traverse(n => {
      if (!n.isMesh || !n.material) return;
      (Array.isArray(n.material) ? n.material : [n.material]).forEach(mm => { mm.wireframe = this.wire; mm.needsUpdate = true; });
    });
  },

  setHitboxes(on, snap) {
    if (!on) { if (this.hitboxes) this.hitboxes.visible = false; return; }
    if (!snap) return;
    const key = JSON.stringify(snap.walls) + '|' + JSON.stringify(snap.solids);
    if (!this.hitboxes || this._hbKey !== key) {
      if (this.hitboxes) { this.scene.remove(this.hitboxes); this.hitboxes.geometry.dispose(); }
      const pts = [];
      const box = (r, h) => {
        const x0 = r.x, x1 = r.x + r.w, z0 = r.z, z1 = r.z + r.h;
        const c = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
        for (let i = 0; i < 4; i++) {
          const a = c[i], b = c[(i + 1) % 4];
          pts.push(a[0], .05, a[1], b[0], .05, b[1]);
          pts.push(a[0], h, a[1], b[0], h, b[1]);
          pts.push(a[0], .05, a[1], a[0], h, a[1]);
        }
      };
      for (const r of snap.walls) box(r, 4);
      for (const r of (snap.solids || [])) box(r, 1.4);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      this.hitboxes = new THREE.LineSegments(g, new THREE.LineBasicMaterial({
        color: 0x8fd14f, transparent: true, opacity: .55, depthTest: false }));
      this.hitboxes.renderOrder = 6;
      this.scene.add(this.hitboxes);
      this._hbKey = key;
    }
    this.hitboxes.visible = true;
  },

  setQuality(q) {
    this.quality = q;
    const hi = q === 'high', mid = q === 'mid';
    this.renderer.shadowMap.enabled = hi || mid;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, hi ? 1.35 : mid ? 1.1 : .85));
    if (this.motes) this.motes.visible = hi || mid;
    if (this.sparks) this.sparks.visible = hi;
    if (this.grass) this.grass.visible = hi || mid;
    if (this.pebbles) this.pebbles.visible = hi;
    if (this.beamDust) this.beamDust.visible = hi;
    if (this.beamCone) this.beamCone.visible = hi || mid;
    this.mist.forEach((m, i) => { m.visible = (hi || mid) && i < 3; });
    const s = hi ? 2048 : 1024;
    if (this.moon.shadow.mapSize.x !== s) {
      this.moon.shadow.mapSize.set(s, s);
      if (this.moon.shadow.map) { this.moon.shadow.map.dispose(); this.moon.shadow.map = null; }
    }
    this.beam.castShadow = hi || mid;
    const bs = hi ? 1024 : 512;
    if (this.beam.shadow.mapSize.x !== bs) {
      this.beam.shadow.mapSize.set(bs, bs);
      if (this.beam.shadow.map) { this.beam.shadow.map.dispose(); this.beam.shadow.map = null; }
    }
    this._sizeVeil();
    this.renderer.shadowMap.needsUpdate = true;
  },

  _lamp(l, reach) { l.userData.reach = reach; this.lamps.push(l); return l; },

  _claws() {
    this.claws = new THREE.Group();
    const flesh = std({ color: 0x4b5044, roughness: .93 });
    const bone = std({ color: 0xa9a392, roughness: .6 });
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
        const cl = new THREE.Mesh(geo('cC', () => new THREE.ConeGeometry(.035, .44, 5)), bone);
        cl.position.set((c - 1) * .09, -.26, 1.06); cl.rotation.x = Math.PI / 2.1; arm.add(cl);
      }
      arm.userData.side = s;
      arm.position.set(s * .5, -.55, -.9); arm.rotation.z = s * .15;
      this.claws.add(arm); this.clawArms.push(arm);
    }
    this.claws.traverse(o => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; o.frustumCulled = false; } });
    this.vm.add(this.claws);
  },

  setViewmodelEntity(entity) {
    if (this.vmEntity === entity) return;
    this.vmEntity = entity;
    if (this.vmInst) { this.vm.remove(this.vmInst.root); this.vmInst = null; }
    if (entity && assets.protos[entity]) {
      const inst = assets.spawn(entity, { state: 'idle', slot: 0, noCull: true });
      inst.setAutoIdle(false);
      inst.setLoop(true);
      inst.solo('idle');
      inst.root.traverse(o => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; o.frustumCulled = false; } });
      this.vm.add(inst.root);
      this.vmInst = inst;
      this.claws.visible = false;
    } else {
      this.claws.visible = true;
    }
  },

  /** Вид от первого лица живёт той же анимацией, что и тело. */
  updateViewmodel(state, dt) {
    if (this.vmInst) {
      this.vmInst.play(state || 'idle', .12);
      this.vmInst.update(dt);
    }
  },

  applyViewmodel(fp, swayX, swayY, bob, walkPhase, moving) {
    if (!this.vm) return;
    this.vm.position.set(fp.x + swayX, fp.y + bob, fp.z);
    this.vm.rotation.set(fp.pitch * Math.PI / 180 + swayY * .35,
      fp.yaw * Math.PI / 180 + swayX * .5, fp.roll * Math.PI / 180, 'YXZ');
    this.vm.scale.setScalar(fp.scale);
    if (this.claws.visible) {
      const swing = moving ? Math.sin(walkPhase) * .16 : Math.sin(performance.now() / 900) * .02;
      this.clawArms.forEach((a, i) => {
        const s = a.userData.side;
        a.position.x = s * .5 * fp.spread;
        a.position.y = -.55 + (i ? swing : -swing) * fp.bob;
        a.rotation.z = s * (.15 + (i ? swing : -swing) * .5);
      });
    }
  },

  /** Отдача удара — короткий толчок вперёд, без наклона всего тела. */
  punchViewmodel(k, gain) {
    const sw = Math.sin(clamp(k, 0, 1) * Math.PI);
    if (this.vm) this.vm.position.z -= sw * .22 * (gain == null ? 1 : gain);
    if (this.claws.visible) {
      this.clawArms.forEach((a, i) => {
        a.rotation.x = -sw * 1.25;
        a.position.z = -.9 - sw * .45;
        a.rotation.z += (i ? 1 : -1) * sw * .28;
      });
    }
  },

  setViewmode(on) { if (this.vm) this.vm.visible = !!on; },

  _registerFallbacks() {
    const R = (k, f) => assets.registerFallback(k, f);
    R('survivor', o => this._wanderer(o.slot || 0));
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
    R('rock', () => { const m = new THREE.Mesh(geo('rock', () => new THREE.IcosahedronGeometry(.76, 0)), std({ color: 0x34383c, roughness: 1 })); m.position.y = .35; m.castShadow = m.receiveShadow = true; const g = new THREE.Group(); g.add(m); return g; });
    R('grave', () => { const m = new THREE.Mesh(geo('mark', () => new THREE.BoxGeometry(.66, 1.05, .13)), std({ color: 0x3e434a, roughness: 1 })); m.position.y = .52; m.castShadow = m.receiveShadow = true; const g = new THREE.Group(); g.add(m); return g; });
    R('fence', () => this._fenceBody());
    R('lantern_post', () => this._lanternPost());
    R('shrine', () => this._shrine());
    R('cart', () => this._cart());
    R('stump', () => this._stump());
    R('reed_clump', () => this._reedClump());
    R('barrel', () => this._barrel());
    R('crate', () => this._crate());
    R('bones', () => this._bones());
  },

  build(snap) {
    if (this.built) return;
    this.built = true;
    const S = snap.size;
    const soil = tex(512, (g, s) => {
      g.fillStyle = '#0c120c'; g.fillRect(0, 0, s, s);
      for (let i = 0; i < 9000; i++) {
        g.fillStyle = `rgba(${6 + Math.random() * 22 | 0},${14 + Math.random() * 26 | 0},${8 + Math.random() * 16 | 0},.6)`;
        g.fillRect(Math.random() * s, Math.random() * s, 2, 2);
      }
      g.strokeStyle = 'rgba(48,40,28,.5)'; g.lineWidth = 26;
      g.beginPath(); g.moveTo(0, s * .5); g.bezierCurveTo(s * .3, s * .42, s * .6, s * .58, s, s * .5); g.stroke();
    });
    soil.repeat.set(S / 12, S / 12);
    const rough = tex(256, (g, s) => {
      g.fillStyle = '#b8b8b8'; g.fillRect(0, 0, s, s);
      for (let i = 0; i < 5000; i++) { const v = 130 + Math.random() * 110 | 0; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(Math.random() * s, Math.random() * s, 3, 3); }
    });
    rough.repeat.set(S / 12, S / 12);
    this.groundMat = std({ map: soil, roughnessMap: rough, color: 0x62735a, roughness: 1, metalness: .02 });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(S, S, 48, 48), this.groundMat);
    const gp = ground.geometry.attributes.position;
    for (let i = 0; i < gp.count; i++) gp.setZ(i, Math.sin(gp.getX(i) * .22) * Math.cos(gp.getY(i) * .19) * .07);
    ground.geometry.computeVertexNormals();
    ground.rotation.x = -Math.PI / 2; ground.position.set(S / 2, 0, S / 2);
    ground.receiveShadow = true; this.scene.add(ground);
    assets.textureSet('ground', null, [S / 12, S / 12]).then(t => {
      if (!t) return;
      if (t.map) this.groundMat.map = t.map;
      if (t.normalMap) this.groundMat.normalMap = t.normalMap;
      if (t.roughnessMap) this.groundMat.roughnessMap = t.roughnessMap;
      this.groundMat.needsUpdate = true;
    });

    this.grass = new THREE.InstancedMesh(geo('reed', () => new THREE.ConeGeometry(.055, .5, 3)), std({ color: 0x2e3f27, roughness: 1 }), 300);
    const d = new THREE.Object3D();
    for (let i = 0; i < 300; i++) {
      d.position.set(Math.random() * S, .24, Math.random() * S);
      d.rotation.set((Math.random() - .5) * .25, Math.random() * Math.PI, (Math.random() - .5) * .25);
      d.scale.setScalar(.7 + Math.random() * .9);
      d.updateMatrix(); this.grass.setMatrixAt(i, d.matrix);
    }
    this.grass.instanceMatrix.needsUpdate = true; this.grass.receiveShadow = true; this.scene.add(this.grass);

    this.pebbles = new THREE.InstancedMesh(geo('peb', () => new THREE.IcosahedronGeometry(.12, 0)), std({ color: 0x2f3338, roughness: .95 }), 110);
    for (let i = 0; i < 110; i++) {
      d.position.set(Math.random() * S, .05, Math.random() * S);
      d.rotation.set(Math.random(), Math.random(), Math.random());
      d.scale.setScalar(.6 + Math.random() * 1.2);
      d.updateMatrix(); this.pebbles.setMatrixAt(i, d.matrix);
    }
    this.pebbles.instanceMatrix.needsUpdate = true;
    this.pebbles.castShadow = this.pebbles.receiveShadow = true; this.scene.add(this.pebbles);

    const plank = tex(256, (g, s) => {
      g.fillStyle = '#2b2219'; g.fillRect(0, 0, s, s);
      g.strokeStyle = 'rgba(0,0,0,.62)'; g.lineWidth = 3;
      for (let y = 0; y < s; y += 16) {
        g.beginPath(); g.moveTo(0, y); g.lineTo(s, y); g.stroke();
        for (let x = (y / 16 % 2) * 16; x < s; x += 32) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 16); g.stroke(); }
      }
      g.fillStyle = 'rgba(16,12,9,.55)';
      for (let i = 0; i < 160; i++) g.fillRect(Math.random() * s, Math.random() * s, 4, 2);
    });
    plank.repeat.set(2, 1);
    this.wallMat = std({ map: plank, color: 0x736450, roughness: .95, metalness: .02 });
    this.coverMat = std({ map: plank, color: 0x83725a, roughness: .95 });
    this.frameMat = std({ color: 0x3b2f21, roughness: .9 });
    this.trimMat = std({ color: 0x2a2118, roughness: 1 });
    assets.textureSet('wall', null, [2, 1]).then(t => {
      if (!t) return;
      if (t.map) { this.wallMat.map = t.map; this.coverMat.map = t.map; }
      if (t.normalMap) { this.wallMat.normalMap = t.normalMap; this.coverMat.normalMap = t.normalMap; }
      this.wallMat.needsUpdate = true; this.coverMat.needsUpdate = true;
    });
    this.mapGroup = new THREE.Group();
    this.scene.add(this.mapGroup);
    this.rebuildMap(snap);
  },

  rebuildMap(snap) {
    if (!this.mapGroup) return;
    while (this.mapGroup.children.length) this.mapGroup.remove(this.mapGroup.children[0]);
    this.propInstances = [];
    this._hbKey = '';
    this.lamps = this.lamps.filter(l => {
      let p = l.parent;
      while (p) { if (p === this.mapGroup) return false; p = p.parent; }
      return true;
    });
    const S = snap.size;
    for (const w of snap.walls) {
      const h = 4;
      const win = snap.windows.find(v => v.x >= w.x - .6 && v.x <= w.x + w.w + .6 && v.z >= w.z - .6 && v.z <= w.z + w.h + .6);
      if (!win) { this._box(w.w, h, w.h, w.x + w.w / 2, h / 2, w.z + w.h / 2, this.wallMat); this._trim(w, h); continue; }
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
        const fr = new THREE.Mesh(new THREE.BoxGeometry(horiz ? hole + .26 : .26, .15, horiz ? .26 : hole + .26), this.frameMat);
        fr.position.set(cx, y, cz); fr.castShadow = fr.receiveShadow = true; this.mapGroup.add(fr);
      }
      for (const s of [-1, 1]) {
        const jamb = new THREE.Mesh(new THREE.BoxGeometry(horiz ? .14 : .26, gap, horiz ? .26 : .14), this.frameMat);
        jamb.position.set(horiz ? cx + s * hole / 2 : cx, sill + gap / 2, horiz ? cz : cz + s * hole / 2);
        jamb.castShadow = true; this.mapGroup.add(jamb);
      }
      this._trim(w, h);
    }
    for (const c of snap.cover) {
      this._box(c.w, 1.2, c.h, c.x + c.w / 2, .6, c.z + c.h / 2, this.coverMat);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(c.w + .12, .1, c.h + .12), this.trimMat);
      cap.position.set(c.x + c.w / 2, 1.24, c.z + c.h / 2);
      cap.castShadow = cap.receiveShadow = true; this.mapGroup.add(cap);
    }
    for (const h of snap.hooks) {
      const s = assets.spawn('hook');
      s.root.position.set(h.x, 0, h.z);
      const li = this._lamp(new THREE.PointLight(0xc4453f, 3.2, 8, 2), 18);
      li.position.y = 2.6; s.root.add(li);
      this.mapGroup.add(s.root);
    }
    for (const p of (snap.props || [])) {
      const s = assets.spawn(p.model);
      if (s.empty) continue;
      s.root.position.set(p.x, 0, p.z);
      s.root.rotation.y = (p.yaw || 0) * Math.PI / 180;
      s.root.scale.setScalar(p.scale || 1);
      if (p.model === 'lantern_post' || p.model === 'shrine') {
        const li = this._lamp(new THREE.PointLight(p.model === 'shrine' ? 0x8a5cc4 : 0xffc27a, 4, 9, 2), 20);
        li.position.y = 1.6; s.root.add(li);
      }
      this.mapGroup.add(s.root);
      this.propInstances.push(s);
    }
    const taken = (x, z) => snap.walls.some(w => x > w.x - 2 && x < w.x + w.w + 2 && z > w.z - 2 && z < w.z + w.h + 2);
    for (let i = 0; i < 34; i++) {
      const x = 4 + Math.random() * (S - 8), z = 4 + Math.random() * (S - 8);
      if (taken(x, z)) continue;
      const kind = i % 4 < 2 ? 'tree' : (i % 4 === 2 ? 'rock' : 'grave');
      const s = assets.spawn(kind);
      s.root.position.set(x, 0, z); s.root.rotation.y = Math.random() * TAU;
      this.mapGroup.add(s.root);
    }
    const water = std({ color: 0x070c11, metalness: 1, roughness: .09 });
    for (let i = 0; i < 6; i++) {
      const p = new THREE.Mesh(geo('pool', () => new THREE.CircleGeometry(1.7, 22)), water);
      p.rotation.x = -Math.PI / 2;
      p.position.set(8 + Math.random() * (S - 16), .014, 8 + Math.random() * (S - 16));
      p.receiveShadow = true; this.mapGroup.add(p);
    }
    if (this.wire) this.setWire(true);
  },

  _trim(w, h) {
    const cap = new THREE.Mesh(new THREE.BoxGeometry(w.w + .16, .16, w.h + .16), this.trimMat);
    cap.position.set(w.x + w.w / 2, h + .06, w.z + w.h / 2);
    cap.castShadow = cap.receiveShadow = true; this.mapGroup.add(cap);
    const base = new THREE.Mesh(new THREE.BoxGeometry(w.w + .2, .22, w.h + .2), this.trimMat);
    base.position.set(w.x + w.w / 2, .11, w.z + w.h / 2);
    base.castShadow = base.receiveShadow = true; this.mapGroup.add(base);
  },

  _box(w, h, d, x, y, z, mat) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z); m.castShadow = m.receiveShadow = true;
    this.mapGroup.add(m); return m;
  },

  _genBody() {
    const g = new THREE.Group();
    const body = new THREE.Mesh(geo('gB', () => new THREE.BoxGeometry(1.7, 1.2, 1.7)), std({ color: 0x5a5a5a, roughness: .48, metalness: .62 }));
    body.position.y = .6; body.castShadow = body.receiveShadow = true; g.add(body);
    const pistons = [];
    for (let i = 0; i < 4; i++) {
      const p = new THREE.Mesh(geo('gP', () => new THREE.CylinderGeometry(.15, .15, .7, 10)),
        std({ color: 0x9a9a9a, metalness: .85, roughness: .26, emissive: 0xd99a3c, emissiveIntensity: 0 }));
      p.position.set(i < 2 ? -.5 : .5, 1.3, (i % 2) ? -.5 : .5); p.castShadow = true; g.add(p); pistons.push(p);
    }
    const mast = new THREE.Mesh(geo('gM', () => new THREE.CylinderGeometry(.06, .06, 3.4, 8)), std({ color: 0x333333, metalness: .6, roughness: .45 }));
    mast.position.y = 2.8; mast.castShadow = true; g.add(mast);
    const bulb = new THREE.Mesh(geo('gL', () => new THREE.SphereGeometry(.22, 12, 12)), std({ color: 0x151515, emissive: 0xd99a3c, emissiveIntensity: .6 }));
    bulb.position.y = 4.5; bulb.userData.noVeil = true; g.add(bulb);
    g.userData.pistons = pistons; g.userData.bulb = bulb;
    return g;
  },
  _palletBody() {
    const g = new THREE.Group();
    const wood = std({ color: 0x76603f, roughness: .93 }), dark = std({ color: 0x3b2f20, roughness: 1 });
    for (const s of [-1, 1]) {
      const post = new THREE.Mesh(geo('pF', () => new THREE.BoxGeometry(.18, 1.5, .2)), dark);
      post.position.set(s * 1.24, .75, 0); post.castShadow = post.receiveShadow = true; g.add(post);
      const foot = new THREE.Mesh(geo('pFt', () => new THREE.BoxGeometry(.34, .12, .38)), dark);
      foot.position.set(s * 1.24, .06, 0); foot.castShadow = foot.receiveShadow = true; g.add(foot);
    }
    const beam = new THREE.Mesh(geo('pB', () => new THREE.BoxGeometry(2.66, .13, .2)), dark);
    beam.position.y = 1.46; beam.castShadow = true; g.add(beam);
    const pivot = new THREE.Group(); g.add(pivot);
    const board = new THREE.Mesh(geo('pD', () => new THREE.BoxGeometry(2.3, .13, 1.05)), wood);
    board.position.y = .065; board.castShadow = board.receiveShadow = true; pivot.add(board);
    for (const s of [-1, 1]) {
      const rail = new THREE.Mesh(geo('pR', () => new THREE.BoxGeometry(2.3, .1, .12)), wood);
      rail.position.set(0, .16, s * .46); rail.castShadow = true; pivot.add(rail);
    }
    g.userData.pivot = pivot;
    return g;
  },
  _lockerBody() {
    const g = new THREE.Group();
    const shell = new THREE.Mesh(geo('lB', () => new THREE.BoxGeometry(1.1, 2.2, .8)), std({ color: 0x3c454d, metalness: .6, roughness: .5 }));
    shell.position.y = 1.1; shell.castShadow = shell.receiveShadow = true; g.add(shell);
    const door = new THREE.Group(); door.position.set(-.55, 1.1, .4); g.add(door);
    const panel = new THREE.Mesh(geo('lD', () => new THREE.BoxGeometry(1.1, 2.1, .06)), std({ color: 0x4a545d, metalness: .55, roughness: .46 }));
    panel.position.x = .55; panel.castShadow = true; door.add(panel);
    for (let i = 0; i < 4; i++) {
      const slat = new THREE.Mesh(geo('lS', () => new THREE.BoxGeometry(.7, .05, .04)), std({ color: 0x1c2127 }));
      slat.position.set(.55, .55 - i * .16, .05); door.add(slat);
    }
    const grip = new THREE.Mesh(geo('lG', () => new THREE.BoxGeometry(.06, .2, .06)), std({ color: 0x9a9a9a, metalness: .85, roughness: .28 }));
    grip.position.set(1, 0, .08); door.add(grip);
    g.userData.door = door;
    return g;
  },
  _chestBody() {
    const g = new THREE.Group();
    const wood = std({ color: 0x60492f, roughness: .88 });
    const box = new THREE.Mesh(geo('cB', () => new THREE.BoxGeometry(1.1, .6, .7)), wood);
    box.position.y = .3; box.castShadow = box.receiveShadow = true; g.add(box);
    const lid = new THREE.Group(); lid.position.set(0, .6, -.35); g.add(lid);
    const top = new THREE.Mesh(geo('cL', () => new THREE.BoxGeometry(1.1, .14, .7)), wood);
    top.position.z = .35; top.castShadow = true; lid.add(top);
    const lock = new THREE.Mesh(geo('cK', () => new THREE.BoxGeometry(.14, .18, .08)), std({ color: 0xd99a3c, metalness: .75, roughness: .3 }));
    lock.position.set(0, .5, .36); g.add(lock);
    g.userData.lid = lid;
    return g;
  },
  _totemBody(hexed) {
    const g = new THREE.Group();
    const bone = std({ color: 0x9a9280, roughness: .78 });
    const pole = new THREE.Mesh(geo('ttP', () => new THREE.CylinderGeometry(.07, .09, 1.1, 6)), std({ color: 0x3b2f21, roughness: 1 }));
    pole.position.y = .55; pole.castShadow = true; g.add(pole);
    const skull = new THREE.Mesh(geo('ttS', () => new THREE.SphereGeometry(.2, 12, 10)), bone);
    skull.position.y = 1.2; skull.scale.set(1, 1.15, .9); skull.castShadow = true; g.add(skull);
    for (const s of [-1, 1]) {
      const horn = new THREE.Mesh(geo('ttH', () => new THREE.ConeGeometry(.05, .3, 5)), bone);
      horn.position.set(s * .16, 1.35, 0); horn.rotation.z = s * -.6; horn.castShadow = true; g.add(horn);
    }
    const col = hexed ? 0x8a5cc4 : 0xd99a3c;
    const flame = new THREE.Mesh(geo('ttF', () => new THREE.SphereGeometry(.13, 10, 10)), std({ color: col, emissive: col, emissiveIntensity: 2 }));
    flame.position.y = .95; flame.userData.noVeil = true; g.add(flame);
    g.userData.flame = flame;
    return g;
  },
  _hookBody() {
    const g = new THREE.Group();
    const iron = std({ color: 0x24242a, metalness: .7, roughness: .4 });
    const post = new THREE.Mesh(geo('hP', () => new THREE.CylinderGeometry(.13, .18, 3, 10)), iron);
    post.position.y = 1.5; post.castShadow = post.receiveShadow = true; g.add(post);
    const arm = new THREE.Mesh(geo('hA', () => new THREE.BoxGeometry(.12, .12, .8)), iron);
    arm.position.set(0, 2.92, -.34); arm.castShadow = true; g.add(arm);
    const crook = new THREE.Mesh(geo('hC', () => new THREE.TorusGeometry(.2, .06, 10, 16, Math.PI * 1.3)), iron);
    crook.position.set(0, 2.74, -.7); crook.rotation.y = Math.PI / 2; crook.rotation.z = Math.PI * .15;
    crook.castShadow = true; g.add(crook);
    const base = new THREE.Mesh(geo('hBs', () => new THREE.CylinderGeometry(.42, .5, .18, 12)), iron);
    base.position.y = .09; base.castShadow = base.receiveShadow = true; g.add(base);
    return g;
  },
  _hatchBody() {
    const g = new THREE.Group();
    const iron = std({ color: 0x40404a, metalness: .75, roughness: .35 });
    const rim = new THREE.Mesh(geo('haR', () => new THREE.TorusGeometry(.85, .12, 10, 24)), iron);
    rim.rotation.x = Math.PI / 2; rim.position.y = .1; rim.castShadow = true; g.add(rim);
    const lid = new THREE.Mesh(geo('haL', () => new THREE.CylinderGeometry(.8, .8, .1, 24)), std({ color: 0x2b2b2f, metalness: .6, roughness: .5 }));
    lid.position.y = .06; lid.receiveShadow = true; g.add(lid);
    g.userData.lid = lid;
    return g;
  },
  _gateBody() {
    const g = new THREE.Group();
    const iron = std({ color: 0x44444c, metalness: .6, roughness: .5 });
    for (const s of [-1, 1]) {
      const post = new THREE.Mesh(geo('gateP', () => new THREE.BoxGeometry(.6, 5, .6)), iron);
      post.position.set(s * 2, 2.5, 0); post.castShadow = post.receiveShadow = true; g.add(post);
    }
    const top = new THREE.Mesh(geo('gateT', () => new THREE.BoxGeometry(4.6, .8, .6)), iron);
    top.position.y = 4.6; top.castShadow = true; g.add(top);
    const bulbs = [];
    for (let i = 0; i < 3; i++) {
      const b = new THREE.Mesh(geo('gateB', () => new THREE.SphereGeometry(.15, 10, 10)), std({ color: 0x0e0e0e, emissive: 0x8f2f2a, emissiveIntensity: .4 }));
      b.position.set(-1 + i, 5.1, 0); b.userData.noVeil = true; g.add(b); bulbs.push(b);
    }
    g.userData.bulbs = bulbs;
    return g;
  },
  _trapBody() {
    const g = new THREE.Group();
    const iron = std({ color: 0x505050, metalness: .88, roughness: .3 });
    const ring = new THREE.Mesh(geo('tR', () => new THREE.TorusGeometry(.42, .05, 8, 18)), iron);
    ring.rotation.x = Math.PI / 2; ring.position.y = .05; ring.castShadow = true; g.add(ring);
    for (let i = 0; i < 8; i++) {
      const a = i / 8 * TAU;
      const jaw = new THREE.Mesh(geo('tJ', () => new THREE.ConeGeometry(.05, .24, 5)), iron);
      jaw.position.set(Math.cos(a) * .4, .16, Math.sin(a) * .4);
      jaw.rotation.z = Math.cos(a) * .5; jaw.rotation.x = -Math.sin(a) * .5; jaw.castShadow = true; g.add(jaw);
    }
    return g;
  },
  _treeBody() {
    const g = new THREE.Group();
    const bark = std({ color: 0x211a12, roughness: 1 }), limb = std({ color: 0x2a2118, roughness: 1 });
    const tr = new THREE.Mesh(geo('trunk', () => new THREE.CylinderGeometry(.19, .35, 3.6, 8)), bark);
    tr.position.y = 1.8; tr.castShadow = tr.receiveShadow = true; g.add(tr);
    for (let b = 0; b < 5; b++) {
      const br = new THREE.Mesh(geo('limb', () => new THREE.CylinderGeometry(.04, .09, 1.8, 5)), limb);
      br.position.set(Math.cos(b * 1.4) * .58, 2.3 + b * .3, Math.sin(b * 1.4) * .58);
      br.rotation.z = Math.cos(b * 1.4) * .98; br.rotation.x = Math.sin(b * 1.4) * .98;
      br.castShadow = true; g.add(br);
    }
    return g;
  },
  _fenceBody() {
    const g = new THREE.Group();
    const fence = std({ color: 0x2d2318, roughness: 1 });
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
  _lanternPost() {
    const g = new THREE.Group();
    const wood = std({ color: 0x2f2519, roughness: 1 });
    const post = new THREE.Mesh(geo('lpP', () => new THREE.CylinderGeometry(.09, .12, 2.4, 8)), wood);
    post.position.y = 1.2; post.castShadow = true; g.add(post);
    const arm = new THREE.Mesh(geo('lpA', () => new THREE.BoxGeometry(.5, .08, .08)), wood);
    arm.position.set(.22, 2.3, 0); arm.castShadow = true; g.add(arm);
    const cage = new THREE.Mesh(geo('lpC', () => new THREE.CylinderGeometry(.13, .13, .24, 8)), std({ color: 0x2a2a2a, metalness: .7, roughness: .4 }));
    cage.position.set(.42, 2.12, 0); g.add(cage);
    const fire = new THREE.Mesh(geo('lpF', () => new THREE.SphereGeometry(.08, 10, 10)), std({ color: 0xffcf8a, emissive: 0xffb85c, emissiveIntensity: 3 }));
    fire.position.set(.42, 2.12, 0); fire.userData.noVeil = true; g.add(fire);
    return g;
  },
  _shrine() {
    const g = new THREE.Group();
    const stone = std({ color: 0x3a3f45, roughness: .95 });
    const base = new THREE.Mesh(geo('shB', () => new THREE.BoxGeometry(1.2, .3, 1.2)), stone);
    base.position.y = .15; base.castShadow = base.receiveShadow = true; g.add(base);
    const col = new THREE.Mesh(geo('shC', () => new THREE.CylinderGeometry(.22, .3, 1.5, 8)), stone);
    col.position.y = 1.05; col.castShadow = true; g.add(col);
    const bowl = new THREE.Mesh(geo('shW', () => new THREE.CylinderGeometry(.42, .26, .3, 12)), stone);
    bowl.position.y = 1.9; bowl.castShadow = true; g.add(bowl);
    const flame = new THREE.Mesh(geo('shF', () => new THREE.SphereGeometry(.16, 10, 10)), std({ color: 0xb58cf0, emissive: 0x8a5cc4, emissiveIntensity: 3 }));
    flame.position.y = 2.06; flame.userData.noVeil = true; g.add(flame);
    return g;
  },
  _cart() {
    const g = new THREE.Group();
    const wood = std({ color: 0x5c4830, roughness: .95 });
    const bed = new THREE.Mesh(geo('ctB', () => new THREE.BoxGeometry(2.2, .18, 1.2)), wood);
    bed.position.y = .62; bed.castShadow = bed.receiveShadow = true; g.add(bed);
    for (const s of [-1, 1]) {
      const side = new THREE.Mesh(geo('ctS', () => new THREE.BoxGeometry(2.2, .4, .1)), wood);
      side.position.set(0, .86, s * .55); side.castShadow = true; g.add(side);
      const wheel = new THREE.Mesh(geo('ctW', () => new THREE.TorusGeometry(.42, .07, 8, 16)), wood);
      wheel.position.set(-.5, .42, s * .66); wheel.rotation.y = Math.PI / 2; wheel.castShadow = true; g.add(wheel);
    }
    const handle = new THREE.Mesh(geo('ctH', () => new THREE.BoxGeometry(1.1, .08, .08)), wood);
    handle.position.set(1.5, .7, 0); handle.rotation.z = .18; handle.castShadow = true; g.add(handle);
    return g;
  },
  _stump() {
    const g = new THREE.Group();
    const s = new THREE.Mesh(geo('stB', () => new THREE.CylinderGeometry(.42, .52, .7, 10)), std({ color: 0x2a2016, roughness: 1 }));
    s.position.y = .35; s.castShadow = s.receiveShadow = true; g.add(s);
    const top = new THREE.Mesh(geo('stT', () => new THREE.CylinderGeometry(.4, .4, .06, 10)), std({ color: 0x6a563a, roughness: .9 }));
    top.position.y = .72; g.add(top);
    return g;
  },
  _reedClump() {
    const g = new THREE.Group();
    const mat = std({ color: 0x38492c, roughness: 1 });
    for (let i = 0; i < 9; i++) {
      const r = new THREE.Mesh(geo('rdB', () => new THREE.ConeGeometry(.05, 1.3, 4)), mat);
      const a = i / 9 * TAU;
      r.position.set(Math.cos(a) * .22, .65, Math.sin(a) * .22);
      r.rotation.set((Math.random() - .5) * .35, a, (Math.random() - .5) * .35);
      r.castShadow = true; g.add(r);
    }
    return g;
  },
  _barrel() {
    const g = new THREE.Group();
    const b = new THREE.Mesh(geo('brB', () => new THREE.CylinderGeometry(.36, .32, .95, 12)), std({ color: 0x4e3d28, roughness: .92 }));
    b.position.y = .48; b.castShadow = b.receiveShadow = true; g.add(b);
    const iron = std({ color: 0x3a3a3a, metalness: .8, roughness: .4 });
    for (const y of [.24, .72]) {
      const hoop = new THREE.Mesh(geo('brH', () => new THREE.TorusGeometry(.36, .03, 6, 16)), iron);
      hoop.position.y = y; hoop.rotation.x = Math.PI / 2; g.add(hoop);
    }
    return g;
  },
  _crate() {
    const g = new THREE.Group();
    const b = new THREE.Mesh(geo('crB', () => new THREE.BoxGeometry(.9, .8, .9)), std({ color: 0x6b563a, roughness: .93 }));
    b.position.y = .4; b.castShadow = b.receiveShadow = true; g.add(b);
    const dark = std({ color: 0x3d3122, roughness: 1 });
    for (const s of [-1, 1]) {
      const slat = new THREE.Mesh(geo('crS', () => new THREE.BoxGeometry(.94, .08, .06)), dark);
      slat.position.set(0, .4 + s * .22, .46); g.add(slat);
    }
    return g;
  },
  _bones() {
    const g = new THREE.Group();
    const bone = std({ color: 0xa8a08c, roughness: .8 });
    for (let i = 0; i < 5; i++) {
      const b = new THREE.Mesh(geo('bnB', () => new THREE.CylinderGeometry(.045, .045, .5, 6)), bone);
      const a = i / 5 * TAU;
      b.position.set(Math.cos(a) * .25, .05, Math.sin(a) * .25);
      b.rotation.set(Math.PI / 2, a, 0); b.castShadow = true; g.add(b);
    }
    const skull = new THREE.Mesh(geo('bnS', () => new THREE.SphereGeometry(.16, 10, 8)), bone);
    skull.position.set(0, .12, 0); skull.scale.set(1, .9, 1.15); skull.castShadow = true; g.add(skull);
    return g;
  },
  _wanderer(slot) {
    const grp = new THREE.Group();
    const coat = std({ color: COAT[slot % COAT.length], roughness: .86 });
    const trousers = std({ color: 0x262a30, roughness: .9 });
    const skin = std({ color: 0xc0a184, roughness: .74 });
    const hair = std({ color: 0x201a14, roughness: 1 });
    const boot = std({ color: 0x181610, roughness: .88 });
    const hips = new THREE.Group(); hips.position.y = .85; grp.add(hips);
    const torso = new THREE.Mesh(geo('wT', () => new THREE.CylinderGeometry(.31, .27, .7, 12)), coat);
    torso.position.y = .4; torso.castShadow = torso.receiveShadow = true; hips.add(torso);
    const collar = new THREE.Mesh(geo('wC', () => new THREE.TorusGeometry(.17, .05, 8, 14)), coat);
    collar.position.y = .75; collar.rotation.x = Math.PI / 2; collar.castShadow = true; hips.add(collar);
    const pack = new THREE.Mesh(geo('wP', () => new THREE.BoxGeometry(.34, .42, .17)), trousers);
    pack.position.set(0, .42, .27); pack.castShadow = true; hips.add(pack);
    const head = new THREE.Group(); head.position.y = .95; hips.add(head);
    const skull = new THREE.Mesh(geo('wH', () => new THREE.SphereGeometry(.23, 16, 12)), skin);
    skull.scale.set(.92, 1.05, .95); skull.castShadow = true; head.add(skull);
    const cap = new THREE.Mesh(geo('wHair', () => new THREE.SphereGeometry(.24, 16, 12, 0, TAU, 0, Math.PI * .55)), hair);
    cap.position.y = .02; cap.castShadow = true; head.add(cap);
    const limbs = {};
    for (const s of [-1, 1]) {
      const sh = new THREE.Group(); sh.position.set(s * .35, .68, 0); hips.add(sh);
      const up = new THREE.Mesh(geo('wU', () => new THREE.CylinderGeometry(.072, .066, .34, 8)), coat);
      up.position.y = -.17; up.castShadow = true; sh.add(up);
      const el = new THREE.Group(); el.position.y = -.34; sh.add(el);
      const fo = new THREE.Mesh(geo('wF', () => new THREE.CylinderGeometry(.062, .056, .3, 8)), coat);
      fo.position.y = -.15; fo.castShadow = true; el.add(fo);
      const hand = new THREE.Mesh(geo('wHand', () => new THREE.SphereGeometry(.055, 8, 8)), skin);
      hand.position.y = -.32; el.add(hand);
      limbs[s < 0 ? 'armL' : 'armR'] = sh; limbs[s < 0 ? 'elL' : 'elR'] = el;
      const hip = new THREE.Group(); hip.position.set(s * .14, 0, 0); hips.add(hip);
      const th = new THREE.Mesh(geo('wTh', () => new THREE.CylinderGeometry(.098, .088, .4, 8)), trousers);
      th.position.y = -.2; th.castShadow = true; hip.add(th);
      const kn = new THREE.Group(); kn.position.y = -.4; hip.add(kn);
      const sh2 = new THREE.Mesh(geo('wSh', () => new THREE.CylinderGeometry(.082, .076, .38, 8)), trousers);
      sh2.position.y = -.19; kn.add(sh2);
      const ft = new THREE.Mesh(geo('wFt', () => new THREE.BoxGeometry(.13, .08, .23)), boot);
      ft.position.set(0, -.4, -.04); ft.castShadow = true; kn.add(ft);
      limbs[s < 0 ? 'legL' : 'legR'] = hip; limbs[s < 0 ? 'knL' : 'knR'] = kn;
    }
    const lampGrp = new THREE.Group();
    const cage = new THREE.Mesh(geo('wLa', () => new THREE.CylinderGeometry(.075, .075, .14, 8)), std({ color: 0x2a2a2a, metalness: .7, roughness: .4 }));
    lampGrp.add(cage);
    const fire = new THREE.Mesh(geo('wFl', () => new THREE.SphereGeometry(.045, 8, 8)), std({ color: 0xffcf8a, emissive: 0xffb85c, emissiveIntensity: 3 }));
    fire.userData.noVeil = true; lampGrp.add(fire);
    const lampLight = this._lamp(new THREE.PointLight(0xffc27a, 5, 8, 2), 18);
    lampGrp.add(lampLight);
    lampGrp.position.set(.38, .34, -.16); hips.add(lampGrp);
    Object.assign(grp.userData, { hips, head, limbs, lamp: lampGrp, lampLight, lampFire: fire });
    return grp;
  },
  _monster(kind) {
    const grp = new THREE.Group();
    const hide = kind === 'kapkan' ? 0x4e4839 : kind === 'kolotun' ? 0x5e433a : 0x4e5347;
    const flesh = std({ color: hide, roughness: .9 });
    const dark = std({ color: 0x1d201a, roughness: 1 });
    const rags = std({ color: 0x14180f, roughness: 1, side: THREE.DoubleSide });
    const bone = std({ color: 0xb0aa98, roughness: .58 });
    const iron = std({ color: 0x454545, metalness: .88, roughness: .3 });
    const eyeMat = std({ color: 0xff5a4a, emissive: 0xff3a2a, emissiveIntensity: 4 });
    grp.userData.bodyColor = hide;
    const hips = new THREE.Group(); hips.position.y = 1;
    hips.scale.setScalar(kind === 'kolotun' ? 1.16 : 1); grp.add(hips);
    const torso = new THREE.Mesh(geo('mT', () => new THREE.CylinderGeometry(.4, .52, 1, 12)), flesh);
    torso.position.y = .55; torso.rotation.x = .22; torso.castShadow = torso.receiveShadow = true; hips.add(torso);
    const chest = new THREE.Mesh(geo('mC', () => new THREE.SphereGeometry(.47, 16, 12)), flesh);
    chest.position.set(0, .95, -.1); chest.scale.set(1.2, .85, .85); chest.castShadow = true; hips.add(chest);
    const shroud = new THREE.Mesh(geo('mS', () => new THREE.ConeGeometry(.7, 1.4, 12, 1, true)), rags);
    shroud.position.y = -.2; shroud.castShadow = true; hips.add(shroud);
    const head = new THREE.Group(); head.position.set(0, 1.35, -.15); hips.add(head);
    const skull = new THREE.Mesh(geo('mH', () => new THREE.SphereGeometry(.27, 16, 12)), flesh);
    skull.scale.set(.9, 1.25, 1.1); skull.castShadow = true; head.add(skull);
    if (kind === 'kapkan') {
      const mask = new THREE.Mesh(geo('mMk', () => new THREE.BoxGeometry(.42, .5, .2)), iron);
      mask.position.set(0, .02, -.16); mask.castShadow = true; head.add(mask);
      for (let i = 0; i < 5; i++) {
        const tooth = new THREE.Mesh(geo('mTo', () => new THREE.ConeGeometry(.03, .12, 4)), bone);
        tooth.position.set(-.14 + i * .07, -.16, -.26); tooth.rotation.x = Math.PI; head.add(tooth);
      }
    } else if (kind === 'kolotun') {
      const helm = new THREE.Mesh(geo('mHm', () => new THREE.SphereGeometry(.3, 16, 12, 0, TAU, 0, Math.PI * .6)), iron);
      helm.position.y = .06; helm.castShadow = true; head.add(helm);
      const jaw = new THREE.Mesh(geo('mJw', () => new THREE.BoxGeometry(.3, .16, .24)), bone);
      jaw.position.set(0, -.2, -.14); head.add(jaw);
    } else {
      const mask = new THREE.Mesh(geo('mMv', () => new THREE.SphereGeometry(.23, 16, 12, 0, TAU, 0, Math.PI * .6)), bone);
      mask.position.set(0, .06, -.08); mask.rotation.x = -.4; head.add(mask);
      const jaw = new THREE.Mesh(geo('mJv', () => new THREE.ConeGeometry(.15, .36, 8)), bone);
      jaw.position.set(0, -.2, -.2); jaw.rotation.x = Math.PI * .85; head.add(jaw);
      for (const s of [-1, 1]) {
        const horn = new THREE.Mesh(geo('mHn', () => new THREE.ConeGeometry(.065, .58, 6)), bone);
        horn.position.set(s * .18, .3, .05); horn.rotation.z = s * -.5; horn.rotation.x = -.3; horn.castShadow = true; head.add(horn);
      }
    }
    grp.userData.arms = {};
    for (const s of [-1, 1]) {
      const eye = new THREE.Mesh(geo('mE', () => new THREE.SphereGeometry(.045, 8, 8)), eyeMat);
      eye.position.set(s * .1, .05, -.24); eye.userData.noVeil = true; head.add(eye);
      const shoulder = new THREE.Mesh(geo('mSh', () => new THREE.SphereGeometry(.21, 12, 10)), flesh);
      shoulder.position.set(s * .52, 1.05, -.05); shoulder.castShadow = true; hips.add(shoulder);
      const arm = new THREE.Group(); arm.position.set(s * .52, 1, -.1);
      arm.rotation.x = .4; arm.rotation.z = s * .2; hips.add(arm);
      const up = new THREE.Mesh(geo('mU', () => new THREE.CylinderGeometry(.1, .08, .6, 8)), flesh);
      up.position.y = -.3; up.castShadow = true; arm.add(up);
      const el = new THREE.Group(); el.position.y = -.6; arm.add(el);
      const fo = new THREE.Mesh(geo('mF', () => new THREE.CylinderGeometry(.08, .06, .6, 8)), flesh);
      fo.position.y = -.3; fo.castShadow = true; el.add(fo);
      for (let c = 0; c < 3; c++) {
        const cl = new THREE.Mesh(geo('mCl', () => new THREE.ConeGeometry(.028, .3, 5)), bone);
        cl.position.set((c - 1) * .06, -.65, -.05); cl.rotation.x = Math.PI * .9; el.add(cl);
      }
      grp.userData.arms[s < 0 ? 'L' : 'R'] = arm;
      const hip = new THREE.Group(); hip.position.set(s * .2, 0, 0); hips.add(hip);
      const th = new THREE.Mesh(geo('mTh', () => new THREE.CylinderGeometry(.13, .11, .5, 8)), dark);
      th.position.y = -.25; th.castShadow = true; hip.add(th);
      const kn = new THREE.Group(); kn.position.y = -.5; hip.add(kn);
      const sh = new THREE.Mesh(geo('mSn', () => new THREE.CylinderGeometry(.11, .09, .45, 8)), dark);
      sh.position.y = -.22; kn.add(sh);
      const hoof = new THREE.Mesh(geo('mHf', () => new THREE.BoxGeometry(.2, .12, .34)), dark);
      hoof.position.set(0, -.46, -.06); hoof.castShadow = true; kn.add(hoof);
    }
    for (let i = 0; i < 3; i++) {
      const spike = new THREE.Mesh(geo('mSp', () => new THREE.ConeGeometry(.055, .38, 5)), bone);
      spike.position.set(0, .35 + i * .32, .4); spike.rotation.x = -.7; spike.castShadow = true; hips.add(spike);
    }
    const aura = this._lamp(new THREE.PointLight(0xff3a2a, 2.4, 7, 2), 16);
    aura.position.y = 1.3; hips.add(aura);
    const stain = new THREE.Mesh(geo('stain', () => new THREE.CircleGeometry(3, 24, -Math.PI / 2 - .6, 1.2)),
      new THREE.MeshBasicMaterial({ color: 0x8f2f2a, transparent: true, opacity: .28, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
    stain.rotation.x = -Math.PI / 2; stain.position.set(0, .04, -1.6);
    stain.name = 'stain'; stain.userData.noVeil = true; grp.add(stain);
    grp.userData.hips = hips; grp.userData.head = head;
    return grp;
  },

  sync(snap, killerView) {
    const P = this.props, t = performance.now();
    this._reconcile(P.gens, snap.gens.map(g => g.id), id => {
      const s = assets.spawn('generator', { state: 'idle' });
      const g = snap.gens.find(x => x.id === id);
      s.root.position.set(g.x, 0, g.z);
      const light = this._lamp(new THREE.PointLight(0xd99a3c, 9, 14, 2), 32);
      light.position.y = 3.6; s.root.add(light);
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glowTex('rgba(217,154,60,.5)', 'rgba(217,154,60,0)'),
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      halo.position.y = 4.5; halo.scale.set(3.2, 3.2, 1); s.root.add(halo);
      const aura = new THREE.Mesh(geo('gA', () => new THREE.TorusGeometry(1.6, .045, 8, 28)),
        new THREE.MeshBasicMaterial({ color: 0xc4453f, transparent: true, opacity: .6, depthWrite: false }));
      aura.rotation.x = Math.PI / 2; aura.position.y = .08; aura.userData.noVeil = true; s.root.add(aura);
      Object.assign(s.root.userData, { light, halo, aura, anim: s });
      this.scene.add(s.root); return s.root;
    });
    for (const g of snap.gens) {
      const m = P.gens[g.id], u = m.userData, live = g.pct > 0 && !g.done;
      const raw = u.raw;
      if (raw && raw.userData.pistons) {
        raw.userData.pistons.forEach((p, i) => {
          const on = live && g.pct > i * 25;
          p.position.y = 1.3 + (on ? Math.sin(t / 118 + i) * .14 : 0);
          p.material.emissiveIntensity = on ? 1.1 : (g.done ? .35 : 0);
        });
        const blink = g.done ? 1 : .3 + .7 * Math.abs(Math.sin(t / 280));
        const c0 = g.done ? 0x8fd14f : (g.reg ? 0xc4453f : 0xd99a3c);
        raw.userData.bulb.material.emissive.setHex(c0);
        raw.userData.bulb.material.emissiveIntensity = g.done ? 3 : blink * 2;
      }
      if (u.anim) { u.anim.play(g.done ? 'done' : live ? 'working' : 'idle'); u.anim.update(1 / 60); }
      const col = g.done ? 0x8fd14f : (g.reg ? 0xc4453f : 0xd99a3c);
      u.light.color.setHex(col);
      u.light.intensity = g.done ? 14 : 6 + g.pct / 100 * 7;
      u.halo.material.opacity = g.done ? .5 : .24 + g.pct / 300;
      u.halo.material.color.setHex(col);
      u.aura.visible = killerView && !g.done;
      if (u.aura.visible) u.aura.material.opacity = .4 + .28 * Math.sin(t / 420);
    }
    this._reconcile(P.gates, snap.gates.map((_, i) => i), () => {
      const s = assets.spawn('gate');
      const light = this._lamp(new THREE.PointLight(0x8f2f2a, 5, 14, 2), 34);
      light.position.y = 5; s.root.add(light);
      Object.assign(s.root.userData, { light, anim: s });
      this.scene.add(s.root); return s.root;
    });
    snap.gates.forEach((g, i) => {
      const m = P.gates[i], u = m.userData;
      m.position.set(g.x, 0, g.z);
      m.rotation.y = g.x < snap.size / 2 ? Math.PI / 2 : -Math.PI / 2;
      const bulbs = u.raw && u.raw.userData.bulbs;
      if (bulbs) bulbs.forEach((b, j) => {
        const lit = g.open || g.pct / 20 > (j + 1) / 4;
        b.material.emissive.setHex(g.open ? 0x8fd14f : 0x8f2f2a);
        b.material.emissiveIntensity = lit ? 3 : .5;
      });
      u.anim.play(g.open ? 'open' : 'idle'); u.anim.update(1 / 60);
      u.light.color.setHex(g.open ? 0x8fd14f : (snap.powered ? 0xd99a3c : 0x8f2f2a));
      u.light.intensity = g.open ? 14 : (snap.powered ? 7 : 3.4);
    });
    this._reconcile(P.pallets, snap.pallets.map(p => p.id), id => {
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
      const pv = m.userData.raw && m.userData.raw.userData.pivot;
      if (pv) {
        if (p.state === 'up') { pv.rotation.x = -1.32; pv.position.set(0, .09, -.5); m.visible = true; }
        else if (p.state === 'down') { pv.rotation.x = 0; pv.position.set(0, .02, .55); m.visible = true; }
        else m.visible = false;
      } else {
        m.visible = p.state !== 'gone';
        m.userData.anim.play(p.state === 'down' ? 'down' : 'idle', 0);
      }
    }
    this._reconcile(P.traps, snap.traps.map(x => x.id), id => {
      const t2 = snap.traps.find(x => x.id === id);
      const s = assets.spawn('trap');
      s.root.position.set(t2.x, 0, t2.z); this.scene.add(s.root); return s.root;
    });
    this._reconcile(P.lockers, snap.lockers.map(x => x.id), id => {
      const l = snap.lockers.find(x => x.id === id);
      const s = assets.spawn('locker');
      s.root.position.set(l.x, 0, l.z); s.root.userData.anim = s;
      this.scene.add(s.root); return s.root;
    });
    for (const l of snap.lockers) {
      const m = P.lockers[l.id], door = m.userData.raw && m.userData.raw.userData.door;
      if (door) door.rotation.y += ((l.open ? -1.15 : 0) - door.rotation.y) * .25;
      else { m.userData.anim.play(l.open ? 'open' : 'idle'); m.userData.anim.update(1 / 60); }
    }
    this._reconcile(P.chests, snap.chests.map(x => x.id), id => {
      const c = snap.chests.find(x => x.id === id);
      const s = assets.spawn('chest');
      s.root.position.set(c.x, 0, c.z); s.root.userData.anim = s;
      this.scene.add(s.root); return s.root;
    });
    for (const c of snap.chests) {
      const m = P.chests[c.id], lid = m.userData.raw && m.userData.raw.userData.lid;
      if (lid) lid.rotation.x += ((c.opened ? -1.2 : 0) - lid.rotation.x) * .2;
      else { m.userData.anim.play(c.opened ? 'open' : 'idle'); m.userData.anim.update(1 / 60); }
    }
    this._reconcile(P.totems, snap.totems.map(x => x.id), id => {
      const tt = snap.totems.find(x => x.id === id);
      const s = assets.spawn(tt.hexed ? 'totem_hex' : 'totem');
      s.root.position.set(tt.x, 0, tt.z);
      const light = this._lamp(new THREE.PointLight(tt.hexed ? 0x8a5cc4 : 0xd99a3c, 5, 8, 2), 18);
      light.position.y = 1; s.root.add(light);
      Object.assign(s.root.userData, { light, anim: s });
      this.scene.add(s.root); return s.root;
    });
    for (const tt of snap.totems) {
      const m = P.totems[tt.id];
      m.visible = !tt.gone;
      if (!m.visible) continue;
      const f = .5 + .5 * Math.sin(t / 160 + tt.id);
      const flame = m.userData.raw && m.userData.raw.userData.flame;
      if (flame) flame.material.emissiveIntensity = 2 + f * 1.4;
      m.userData.light.intensity = 4 + f * 2.4;
      m.userData.anim.update(1 / 60);
    }
    if (snap.hatch) {
      if (!this.hatch) {
        const s = assets.spawn('hatch');
        const halo = new THREE.Sprite(new THREE.SpriteMaterial({
          map: glowTex('rgba(143,209,79,.55)', 'rgba(143,209,79,0)'),
          transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
        halo.position.y = .4; halo.scale.set(4.4, 4.4, 1); s.root.add(halo);
        const light = this._lamp(new THREE.PointLight(0x8fd14f, 8, 11, 2), 30);
        light.position.y = .6; s.root.add(light);
        s.root.userData.halo = halo;
        this.hatch = s.root; this.scene.add(this.hatch);
      }
      this.hatch.visible = true;
      this.hatch.position.set(snap.hatch.x, 0, snap.hatch.z);
      const lid = this.hatch.userData.raw && this.hatch.userData.raw.userData.lid;
      if (lid) lid.rotation.z = Math.sin(t / 900) * .05;
      this.hatch.userData.halo.material.opacity = .5 + .2 * Math.sin(t / 500);
    } else if (this.hatch) this.hatch.visible = false;
    for (const s of this.propInstances) if (s.update) s.update(1 / 60);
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
    const s = assets.spawn(entity, { slot, state: 'idle', noCull: true });
    const grp = s.root;
    Object.assign(grp.userData, {
      key: `${team}|${monster || ''}`, team, phase: Math.random() * 6,
      anim: s, custom: s.custom, height: s.height, entity,
      poseMode: 'stand', origMats: null,
    });
    const mats = [];
    grp.traverse(o => {
      if (!o.isMesh) return;
      (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { if (m) mats.push(m); });
    });
    grp.userData.veilMats = mats;
    this.scene.add(grp);
    const c = new THREE.Mesh(geo('contact', () => new THREE.CircleGeometry(.55, 20)),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: .34, depthWrite: false }));
    c.rotation.x = -Math.PI / 2; c.position.y = .022; c.renderOrder = 1;
    this.contacts[slot] = c; this.scene.add(c);
    return grp;
  },

  dropRig(slot) {
    const r = this.rigs[slot];
    if (r) { this.restoreRigMaterials(r); this.scene.remove(r); delete this.rigs[slot]; }
    const c = this.contacts[slot];
    if (c) { this.scene.remove(c); delete this.contacts[slot]; }
    this.clearScratch(slot); this.clearBlood(slot);
  },

  applyVeil(rig, amount) {
    const u = rig.userData;
    if (amount <= .02) { this.restoreRigMaterials(rig); return; }
    if (!u.origMats) {
      u.origMats = [];
      const uniforms = this._veilUniforms();
      u.veilUniforms = uniforms;
      u.veilPlain = this._veilMaterial(uniforms, false);
      u.veilSkin = this._veilMaterial(uniforms, true);
      u.veilUniforms.uBody.value = new THREE.Color(u.bodyColor || 0x4e5347);
      rig.traverse(o => {
        if (!o.isMesh) return;
        if (o.name === 'stain' || o.userData.noVeil) return;
        u.origMats.push([o, o.material]);
      });
    }
    for (const [o] of u.origMats) o.material = o.isSkinnedMesh ? u.veilSkin : u.veilPlain;
    const un = u.veilUniforms;
    un.uAmount.value = amount;
    un.uStrength.value = .02 * amount * this.veilGain;
    un.uTime.value = performance.now() / 1000;
    this.renderer.getDrawingBufferSize(this._res);
    un.uRes.value.copy(this._res);
    un.tScene.value = this.rt.texture;
  },

  restoreRigMaterials(rig) {
    const u = rig.userData;
    if (!u.origMats) return;
    for (const [o, m] of u.origMats) o.material = m;
    u.origMats = null;
    if (u.veilPlain) { u.veilPlain.dispose(); u.veilPlain = null; }
    if (u.veilSkin) { u.veilSkin.dispose(); u.veilSkin = null; }
    u.veilUniforms = null;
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
        q.rotation.x = -Math.PI / 2; pad.add(q);
      }
      q.position.set(m[0], .03, m[1]);
      q.material.opacity = Math.max(0, 1 - (now - m[2]) / 10) * .75;
    });
  },
  clearScratch(slot) { const p = this.scratchPad[slot]; if (p) { this.scene.remove(p); delete this.scratchPad[slot]; } },
  blood(slot, x, z) {
    let m = this.bloodPad[slot];
    if (!m) {
      m = this.bloodPad[slot] = new THREE.Mesh(geo('bld', () => new THREE.CircleGeometry(.55, 16)),
        new THREE.MeshBasicMaterial({ color: 0x4a0d0b, transparent: true, opacity: .55, depthWrite: false }));
      m.rotation.x = -Math.PI / 2; this.scene.add(m);
    }
    m.position.set(x, .02, z);
  },
  clearBlood(slot) { const m = this.bloodPad[slot]; if (m) { this.scene.remove(m); delete this.bloodPad[slot]; } },
  puff(x, z) {
    if (this.puffs.length > 24) return;
    const m = new THREE.Mesh(geo('puff', () => new THREE.PlaneGeometry(.34, .34)),
      new THREE.MeshBasicMaterial({ color: 0x8fb0d0, transparent: true, opacity: .26, depthWrite: false }));
    m.rotation.x = -Math.PI / 2; m.position.set(x, .05, z); m.userData.life = .6;
    this.scene.add(m); this.puffs.push(m);
  },
  gore(x, z) {
    if (x === undefined) return;
    for (let i = 0; i < 8; i++) {
      const m = new THREE.Mesh(geo('gore', () => new THREE.PlaneGeometry(.2, .2)),
        new THREE.MeshBasicMaterial({ color: 0x8f2f2a, transparent: true, opacity: .9, depthWrite: false }));
      m.rotation.x = -Math.PI / 2;
      m.position.set(x + (Math.random() - .5), .06 + Math.random() * .4, z + (Math.random() - .5));
      m.userData.life = .7; m.userData.vx = (Math.random() - .5) * 3; m.userData.vz = (Math.random() - .5) * 3;
      this.scene.add(m); this.gore.push(m);
    }
  },

  step(dt, focus, opts) {
    const o = opts || {};
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const m = this.puffs[i]; m.userData.life -= dt;
      m.material.opacity = Math.max(0, m.userData.life / .6 * .26); m.position.y += dt * .5;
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
    if (this.motes && this.motes.visible) {
      const p = this.motes.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) { let y = p.getY(i) + dt * .16; if (y > 6.5) y = .3; p.setY(i, y); }
      p.needsUpdate = true;
    }
    if (this.sparks && this.sparks.visible) {
      const p = this.sparks.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) p.setY(i, 1.2 + Math.sin(t / 900 + i) * .5);
      p.needsUpdate = true;
    }
    for (const m of this.mist) {
      if (!m.visible) continue;
      m.position.x += Math.sin(t / 4000 + m.userData.sp) * dt * m.userData.sp;
      m.material.opacity = .06 + Math.sin(t / 3000 + m.userData.sp) * .022;
    }
    if (focus) {
      this.moon.position.set(focus.x + 24, 74, focus.z + 14);
      this.moon.target.position.set(focus.x, 0, focus.z);
      this.moon.target.updateMatrixWorld();
    }
    const b = o.beam;
    if (b && b.on) {
      const flick = .93 + Math.sin(t / 78) * .045 + Math.sin(t / 31) * .025;
      this.beam.visible = true;
      this.beam.position.copy(b.origin);
      this.beamTarget.position.copy(b.origin).addScaledVector(b.dir, 14);
      this.beamTarget.updateMatrixWorld();
      this.beam.intensity = 26 * this.beamGain * (b.gain == null ? 1 : b.gain) * flick;
      this.beam.color.setHex(b.color == null ? 0xffdcae : b.color);
      this.beam.angle = b.angle == null ? .4 : b.angle;
      this.beam.penumbra = b.penumbra == null ? .58 : b.penumbra;
      this.beam.distance = b.distance == null ? 30 : b.distance;
      const len = Math.min(16, this.beam.distance * .55);
      const rad = Math.tan(this.beam.angle) * len;
      this.beamCone.visible = this.quality !== 'low';
      this.beamCone.position.copy(b.origin);
      this.beamCone.scale.set(rad, rad, len);
      this._v3.copy(b.origin).addScaledVector(b.dir, len);
      this.beamCone.lookAt(this._v3);
      this.beamCone.material.color.setHex(b.color == null ? 0xffdcae : b.color);
      this.beamCone.material.opacity = .05 * (b.gain == null ? 1 : b.gain);
      this.beamDust.visible = this.quality === 'high';
      this.beamDust.position.copy(b.origin);
      this.beamDust.scale.set(rad * .8, rad * .8, len * .9);
      this.beamDust.lookAt(this._v3);
      this.beamDust.material.opacity = .42 * (b.gain == null ? 1 : b.gain);
    } else {
      this.beam.visible = false; this.beamCone.visible = false; this.beamDust.visible = false;
    }
    this.camLamp.intensity = o.lamp == null ? 1.2 : o.lamp;
    this.camLamp.color.setHex(o.lampColor == null ? 0xc3d2e6 : o.lampColor);
    for (const slot in this.rigs) {
      const rig = this.rigs[slot], c = this.contacts[slot];
      if (!c) continue;
      const mode = rig.userData.poseMode;
      c.visible = rig.visible && mode !== 'hook' && mode !== 'carry';
      if (!c.visible) continue;
      c.position.set(rig.position.x, .022, rig.position.z);
      const s = (rig.userData.team === 'killer' ? 1.25 : 1) * (mode === 'lie' ? 1.4 : 1);
      c.scale.setScalar(s);
    }
    const cp = this.camera.position, list = [];
    for (const l of this.lamps) {
      if (!l.parent || !l.parent.visible) { if (l.visible) l.visible = false; continue; }
      l.getWorldPosition(this._v2);
      list.push([this._v2.distanceTo(cp), l]);
    }
    list.sort((a, b2) => a[0] - b2[0]);
    for (let i = 0; i < list.length; i++) {
      const [d, l] = list[i];
      const on = i < 6 && d < (l.userData.reach || 24);
      if (l.visible !== on) l.visible = on;
    }
  },

  render() {
    if (this._anyVeil && this.quality !== 'low') {
      const hidden = [];
      for (const k in this.rigs) {
        const r = this.rigs[k];
        if (r.userData.origMats && r.visible) { r.visible = false; hidden.push(r); }
      }
      const coneWas = this.beamCone.visible, dustWas = this.beamDust.visible, vmWas = this.vm.visible;
      this.beamCone.visible = false; this.beamDust.visible = false; this.vm.visible = false;
      this.renderer.setRenderTarget(this.rt);
      this.renderer.clear();
      this.renderer.render(this.scene, this.camera);
      this.renderer.setRenderTarget(null);
      for (const r of hidden) r.visible = true;
      this.beamCone.visible = coneWas; this.beamDust.visible = dustWas; this.vm.visible = vmWas;
    }
    this.renderer.render(this.scene, this.camera);
  },

  markVeil(flag) { this._anyVeil = !!flag; },
};