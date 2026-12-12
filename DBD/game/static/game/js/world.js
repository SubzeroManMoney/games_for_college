// game/static/game/js/world.js
// Renderer, marsh, props, actor rigs, particles. Geometry and materials are
// cached and reused; one shadow-casting light; point lights culled per frame.
const THREE = window.THREE;
const TAU = Math.PI * 2;

const G = {}, M = {};
const geo = (k, f) => (G[k] || (G[k] = f()));
const std = (o) => new THREE.MeshStandardMaterial(Object.assign({ roughness: .9, metalness: 0 }, o));

function tex(size, draw) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 2;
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

export const world = {
  renderer: null, scene: null, camera: null, clock: null,
  moon: null, camLamp: null, claws: null, clawArms: [],
  rigs: {}, props: { gens: {}, gates: {}, pallets: {}, traps: {}, lockers: {}, chests: {}, totems: {} },
  hatch: null, statics: [], lamps: [], mist: [], motes: null, sparks: null, grass: null,
  scratchPad: {}, bloodPad: {}, puffs: [], gore: [],
  built: false, quality: 'high',
  _v: new THREE.Vector3(), _v2: new THREE.Vector3(),

  init(canvas) {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x05080a);
    this.scene.fog = new THREE.FogExp2(0x05080a, 0.045);

    this.camera = new THREE.PerspectiveCamera(72, innerWidth / innerHeight, 0.1, 76);
    this.camera.position.set(50, 2.3, 18);
    this.scene.add(this.camera);

    this.renderer = new THREE.WebGLRenderer({
      canvas, antialias: false, stencil: false, powerPreference: 'high-performance',
    });
    this.renderer.setSize(innerWidth, innerHeight);
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.35));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.outputEncoding = THREE.sRGBEncoding;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.98;

    this.scene.add(new THREE.HemisphereLight(0x1b2a34, 0x060a07, 0.34));
    this.scene.add(new THREE.AmbientLight(0x0f1820, 0.34));

    this.moon = new THREE.DirectionalLight(0x93aacd, 0.9);
    this.moon.castShadow = true;
    this.moon.shadow.mapSize.set(1024, 1024);
    const sc = this.moon.shadow.camera;
    sc.left = -30; sc.right = 30; sc.top = 30; sc.bottom = -30; sc.near = 40; sc.far = 150;
    this.moon.shadow.bias = -0.0006;
    this.scene.add(this.moon); this.scene.add(this.moon.target);

    const rim = new THREE.DirectionalLight(0x2e4a6a, 0.3);
    rim.position.set(-40, 24, -56); this.scene.add(rim);

    this.camLamp = new THREE.PointLight(0xc3d2e6, 0.5, 12, 2);
    this.camera.add(this.camLamp);

    // moon disc + halo (unfogged so it reads as sky)
    const disc = new THREE.Mesh(geo('moon', () => new THREE.SphereGeometry(3, 16, 16)),
      new THREE.MeshBasicMaterial({ color: 0xe2e8d8, fog: false }));
    disc.position.set(50, 86, 26); this.scene.add(disc);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex('rgba(190,208,236,.4)', 'rgba(190,208,236,0)'),
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    }));
    halo.position.copy(disc.position); halo.scale.set(24, 24, 1); this.scene.add(halo);

    // stars
    const sg = new THREE.BufferGeometry(), sp = [];
    for (let i = 0; i < 220; i++) {
      const a = Math.random() * TAU, e = Math.random() * Math.PI * 0.4, r = 68;
      sp.push(50 + Math.cos(a) * Math.cos(e) * r, Math.sin(e) * r + 20, 50 + Math.sin(a) * Math.cos(e) * r);
    }
    sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
    this.scene.add(new THREE.Points(sg, new THREE.PointsMaterial({
      color: 0x9fb2cc, size: .34, transparent: true, opacity: .5, fog: false,
    })));

    // drifting motes
    const mg = new THREE.BufferGeometry(), mp = [];
    for (let i = 0; i < 100; i++) mp.push(Math.random() * 100, Math.random() * 6 + .3, Math.random() * 100);
    mg.setAttribute('position', new THREE.Float32BufferAttribute(mp, 3));
    this.motes = new THREE.Points(mg, new THREE.PointsMaterial({
      color: 0x7fa3c9, size: .05, transparent: true, opacity: .32, depthWrite: false,
    }));
    this.scene.add(this.motes);

    // witch-fire
    const fg = new THREE.BufferGeometry(), fp = [];
    for (let i = 0; i < 20; i++) fp.push(Math.random() * 100, 1 + Math.random() * 1.4, Math.random() * 100);
    fg.setAttribute('position', new THREE.Float32BufferAttribute(fp, 3));
    this.sparks = new THREE.Points(fg, new THREE.PointsMaterial({
      color: 0x8fd14f, size: .11, transparent: true, opacity: .75,
      depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    this.scene.add(this.sparks);

    // ground mist sheets
    const mt = glowTex('rgba(98,120,142,.34)', 'rgba(98,120,142,0)');
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(geo('mist', () => new THREE.PlaneGeometry(46, 46)),
        new THREE.MeshBasicMaterial({ map: mt, transparent: true, opacity: .07,
          depthWrite: false, blending: THREE.AdditiveBlending }));
      m.rotation.x = -Math.PI / 2;
      m.position.set(18 + i * 30, .5 + i * .14, 24 + (i % 2) * 48);
      m.userData.sp = .2 + Math.random() * .3;
      this.scene.add(m); this.mist.push(m);
    }

    this._claws();
    this.clock = new THREE.Clock();
    addEventListener('resize', () => {
      this.camera.aspect = innerWidth / innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(innerWidth, innerHeight);
    });
  },

  setQuality(q) {
    this.quality = q;
    const hi = q === 'high', mid = q === 'mid';
    this.renderer.shadowMap.enabled = hi || mid;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, hi ? 1.35 : mid ? 1.1 : .85));
    if (this.motes) this.motes.visible = hi || mid;
    if (this.sparks) this.sparks.visible = hi;
    if (this.grass) this.grass.visible = hi || mid;
    this.mist.forEach((m, i) => { m.visible = (hi || mid) && i < 2; });
    const s = hi ? 1024 : 512;
    if (this.moon.shadow.mapSize.x !== s) {
      this.moon.shadow.mapSize.set(s, s);
      if (this.moon.shadow.map) { this.moon.shadow.map.dispose(); this.moon.shadow.map = null; }
    }
  },

  _lamp(light, reach) { light.userData.reach = reach; this.lamps.push(light); return light; },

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
      arm.position.set(s * .5, -.55, -.9); arm.rotation.z = s * .15;
      this.claws.add(arm); this.clawArms.push(arm);
    }
    this.claws.visible = false;
    this.camera.add(this.claws);
  },

  // ───────────────────────── static marsh ─────────────────────────
  build(snap) {
    if (this.built) return;
    this.built = true;
    const S = snap.size;

    const soil = tex(256, (g, s) => {
      g.fillStyle = '#0d130d'; g.fillRect(0, 0, s, s);
      for (let i = 0; i < 3000; i++) {
        g.fillStyle = `rgba(${6 + Math.random() * 20 | 0},${15 + Math.random() * 24 | 0},${8 + Math.random() * 16 | 0},.6)`;
        g.fillRect(Math.random() * s, Math.random() * s, 2, 2);
      }
      g.strokeStyle = 'rgba(46,38,26,.5)'; g.lineWidth = 15;
      g.beginPath(); g.moveTo(0, s * .5);
      g.bezierCurveTo(s * .3, s * .42, s * .6, s * .58, s, s * .5); g.stroke();
    });
    soil.repeat.set(S / 12, S / 12);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(S, S),
      std({ map: soil, color: 0x5b6a50, roughness: 1 }));
    ground.rotation.x = -Math.PI / 2; ground.position.set(S / 2, 0, S / 2);
    ground.receiveShadow = true; this.scene.add(ground);

    this.grass = new THREE.InstancedMesh(
      geo('reed', () => new THREE.ConeGeometry(.055, .46, 3)),
      std({ color: 0x2c3b25, roughness: 1 }), 220);
    const d = new THREE.Object3D();
    for (let i = 0; i < 220; i++) {
      d.position.set(Math.random() * S, .22, Math.random() * S);
      d.rotation.y = Math.random() * Math.PI;
      d.scale.setScalar(.7 + Math.random() * .8);
      d.updateMatrix(); this.grass.setMatrixAt(i, d.matrix);
    }
    this.grass.instanceMatrix.needsUpdate = true; this.scene.add(this.grass);

    const plank = tex(128, (g, s) => {
      g.fillStyle = '#2b2219'; g.fillRect(0, 0, s, s);
      g.strokeStyle = 'rgba(0,0,0,.6)'; g.lineWidth = 3;
      for (let y = 0; y < s; y += 16) {
        g.beginPath(); g.moveTo(0, y); g.lineTo(s, y); g.stroke();
        for (let x = (y / 16 % 2) * 16; x < s; x += 32) {
          g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 16); g.stroke();
        }
      }
    });
    plank.repeat.set(2, 1);
    const wallMat = std({ map: plank, color: 0x6c5d47, roughness: .96 });
    const coverMat = std({ map: plank, color: 0x7b6b53, roughness: .96 });
    const frameMat = std({ color: 0x3b2f21, roughness: .9 });

    for (const w of snap.walls) {
      const h = 4;
      const win = snap.windows.find(v =>
        v.x >= w.x - .6 && v.x <= w.x + w.w + .6 && v.z >= w.z - .6 && v.z <= w.z + w.h + .6);
      if (!win) { this._box(w.w, h, w.h, w.x + w.w / 2, h / 2, w.z + w.h / 2, wallMat); continue; }
      const horiz = w.w >= w.h, hole = 1.8, sill = 1.0, gap = 1.4, cx = win.x, cz = win.z;
      if (horiz) {
        const lw = Math.max(.05, cx - hole / 2 - w.x), rw = Math.max(.05, w.x + w.w - (cx + hole / 2));
        this._box(lw, h, w.h, w.x + lw / 2, h / 2, w.z + w.h / 2, wallMat);
        this._box(rw, h, w.h, w.x + w.w - rw / 2, h / 2, w.z + w.h / 2, wallMat);
        this._box(hole, sill, w.h, cx, sill / 2, w.z + w.h / 2, wallMat);
        this._box(hole, h - sill - gap, w.h, cx, sill + gap + (h - sill - gap) / 2, w.z + w.h / 2, wallMat);
      } else {
        const lh = Math.max(.05, cz - hole / 2 - w.z), rh = Math.max(.05, w.z + w.h - (cz + hole / 2));
        this._box(w.w, h, lh, w.x + w.w / 2, h / 2, w.z + lh / 2, wallMat);
        this._box(w.w, h, rh, w.x + w.w / 2, h / 2, w.z + w.h - rh / 2, wallMat);
        this._box(w.w, sill, hole, w.x + w.w / 2, sill / 2, cz, wallMat);
        this._box(w.w, h - sill - gap, hole, w.x + w.w / 2, sill + gap + (h - sill - gap) / 2, cz, wallMat);
      }
      for (const y of [sill, sill + gap]) {
        const fr = new THREE.Mesh(
          new THREE.BoxGeometry(horiz ? hole + .24 : .24, .14, horiz ? .24 : hole + .24), frameMat);
        fr.position.set(cx, y, cz); this.scene.add(fr);
      }
    }
    for (const c of snap.cover) this._box(c.w, 1.2, c.h, c.x + c.w / 2, .6, c.z + c.h / 2, coverMat);

    // iron hooks
    const iron = std({ color: 0x1f1f23, metalness: .6, roughness: .45 });
    for (const h of snap.hooks) {
      const grp = new THREE.Group();
      const post = new THREE.Mesh(geo('hP', () => new THREE.CylinderGeometry(.13, .18, 3, 8)), iron);
      post.position.y = 1.5; post.castShadow = true; grp.add(post);
      const crook = new THREE.Mesh(geo('hC', () => new THREE.TorusGeometry(.38, .08, 8, 14, Math.PI)), iron);
      crook.position.y = 2.6; crook.rotation.x = Math.PI / 2; crook.rotation.z = Math.PI; grp.add(crook);
      const li = this._lamp(new THREE.PointLight(0x8f2f2a, .5, 6, 2), 16);
      li.position.y = 2.6; grp.add(li);
      grp.position.set(h.x, 0, h.z); this.scene.add(grp); this.statics.push(grp);
    }

    // dead pines, stones, grave markers, fences
    const bark = std({ color: 0x1d1710, roughness: 1 });
    const limb = std({ color: 0x251d15, roughness: 1 });
    const stone = std({ color: 0x34383c, roughness: 1 });
    const marker = std({ color: 0x3e434a, roughness: 1 });
    const fence = std({ color: 0x291f17, roughness: 1 });
    const taken = (x, z) => snap.walls.some(w => x > w.x - 2 && x < w.x + w.w + 2 && z > w.z - 2 && z < w.z + w.h + 2);
    for (let i = 0; i < 26; i++) {
      const x = 6 + Math.random() * (S - 12), z = 6 + Math.random() * (S - 12);
      if (taken(x, z)) continue;
      if (i % 4 < 2) {
        const t = new THREE.Group();
        const tr = new THREE.Mesh(geo('trunk', () => new THREE.CylinderGeometry(.19, .33, 3.4, 6)), bark);
        tr.position.y = 1.7; tr.castShadow = true; t.add(tr);
        for (let b = 0; b < 3; b++) {
          const br = new THREE.Mesh(geo('limb', () => new THREE.CylinderGeometry(.04, .09, 1.7, 4)), limb);
          br.position.set(Math.cos(b * 1.9) * .55, 2.4 + b * .4, Math.sin(b * 1.9) * .55);
          br.rotation.z = Math.cos(b * 1.9) * .95; br.rotation.x = Math.sin(b * 1.9) * .95;
          br.castShadow = true; t.add(br);
        }
        t.position.set(x, 0, z); this.scene.add(t); this.statics.push(t);
      } else if (i % 4 === 2) {
        const r = new THREE.Mesh(geo('rock', () => new THREE.IcosahedronGeometry(.76, 0)), stone);
        r.position.set(x, .35, z); r.rotation.set(Math.random(), Math.random(), 0);
        r.castShadow = true; this.scene.add(r); this.statics.push(r);
      } else {
        const g2 = new THREE.Mesh(geo('mark', () => new THREE.BoxGeometry(.66, 1.05, .13)), marker);
        g2.position.set(x, .52, z); g2.rotation.y = Math.random() * .6 - .3;
        g2.castShadow = true; this.scene.add(g2); this.statics.push(g2);
      }
    }
    for (const [x, z, rot] of [[32, 36, 0], [64, 44, 1.57], [22, 62, 0], [84, 58, 1.57], [50, 90, 0], [90, 24, 1.57]]) {
      const f = new THREE.Group();
      for (let i = 0; i < 4; i++) {
        const p = new THREE.Mesh(geo('fP', () => new THREE.BoxGeometry(.11, 1, .11)), fence);
        p.position.set(i * .9 - 1.35, .5, 0); p.castShadow = true; f.add(p);
      }
      for (const y of [.35, .75]) {
        const r = new THREE.Mesh(geo('fR', () => new THREE.BoxGeometry(3.2, .07, .05)), fence);
        r.position.y = y; f.add(r);
      }
      f.position.set(x, 0, z); f.rotation.y = rot; this.scene.add(f); this.statics.push(f);
    }
    const water = std({ color: 0x080d12, metalness: 1, roughness: .13 });
    for (const [x, z] of [[46, 46], [28, 56], [74, 66], [56, 22], [88, 88]]) {
      const p = new THREE.Mesh(geo('pool', () => new THREE.CircleGeometry(1.7, 18)), water);
      p.rotation.x = -Math.PI / 2; p.position.set(x, .015, z); this.scene.add(p);
    }
  },

  _box(w, h, d, x, y, z, mat) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true;
    this.scene.add(m); this.statics.push(m);
    return m;
  },

  // ───────────────────────── dynamic props ─────────────────────────
  sync(snap, killerView) {
    const P = this.props, t = performance.now();
    this._reconcile(P.gens, snap.gens.map(g => g.id), (id) => this._gen(snap.gens.find(g => g.id === id)));
    for (const g of snap.gens) {
      const m = P.gens[g.id], u = m.userData, live = g.pct > 0 && !g.done;
      for (let i = 0; i < u.pistons.length; i++) {
        const p = u.pistons[i], on = live && g.pct > i * 25;
        p.position.y = 1.3 + (on ? Math.sin(t / 118 + i) * .14 : 0);
        p.material.emissiveIntensity = on ? .75 : (g.done ? .25 : 0);
      }
      const blink = g.done ? 1 : .34 + .66 * Math.abs(Math.sin(t / 300));
      const col = g.done ? 0x8fd14f : (g.reg ? 0x8f2f2a : 0xd99a3c);
      u.bulb.material.emissive.setHex(col);
      u.bulb.material.emissiveIntensity = g.done ? 1.9 : blink;
      u.light.color.setHex(col);
      u.light.intensity = g.done ? 2.1 : .9 + g.pct / 100 * 1.2;
      u.halo.material.opacity = g.done ? .46 : .22 * blink + g.pct / 320;
      u.halo.material.color.setHex(col);
      u.aura.visible = killerView && !g.done;
      if (u.aura.visible) u.aura.material.opacity = .4 + .28 * Math.sin(t / 420);
    }

    const gateKeys = snap.gates.map((_, i) => i);
    this._reconcile(P.gates, gateKeys, (i) => this._gate(snap.gates[i]));
    snap.gates.forEach((g, i) => {
      const m = P.gates[i], u = m.userData;
      m.position.set(g.x, 0, g.z);
      u.bulbs.forEach((b, j) => {
        const lit = g.open || g.pct / 20 > (j + 1) / 4;
        b.material.emissive.setHex(g.open ? 0x8fd14f : 0x8f2f2a);
        b.material.emissiveIntensity = lit ? 1.9 : .3;
      });
      u.light.color.setHex(g.open ? 0x8fd14f : (snap.powered ? 0xd99a3c : 0x8f2f2a));
      u.light.intensity = g.open ? 2.1 : (snap.powered ? .95 : .5);
    });

    this._reconcile(P.pallets, snap.pallets.map(p => p.id), (id) => this._pallet(snap.pallets.find(p => p.id === id)));
    for (const p of snap.pallets) {
      const m = P.pallets[p.id];
      if (m.userData.state === p.state) continue;
      m.userData.state = p.state;
      const pv = m.userData.pivot;
      if (p.state === 'up') { pv.rotation.x = -1.32; pv.position.set(0, .09, -.5); m.visible = true; }
      else if (p.state === 'down') { pv.rotation.x = 0; pv.position.set(0, .02, .55); m.visible = true; }
      else m.visible = false;
    }

    this._reconcile(P.traps, snap.traps.map(x => x.id), (id) => this._trap(snap.traps.find(x => x.id === id)));
    this._reconcile(P.lockers, snap.lockers.map(x => x.id), (id) => this._locker(snap.lockers.find(x => x.id === id)));
    for (const l of snap.lockers) {
      const door = P.lockers[l.id].userData.door;
      door.rotation.y += ((l.open ? -1.15 : 0) - door.rotation.y) * .25;
    }
    this._reconcile(P.chests, snap.chests.map(x => x.id), (id) => this._chest(snap.chests.find(x => x.id === id)));
    for (const c of snap.chests) {
      const lid = P.chests[c.id].userData.lid;
      lid.rotation.x += ((c.opened ? -1.2 : 0) - lid.rotation.x) * .2;
    }
    this._reconcile(P.totems, snap.totems.map(x => x.id), (id) => this._totem(snap.totems.find(x => x.id === id)));
    for (const tt of snap.totems) {
      const m = P.totems[tt.id];
      m.visible = !tt.gone;
      if (!m.visible) continue;
      const f = .5 + .5 * Math.sin(t / 160 + tt.id);
      m.userData.flame.material.emissiveIntensity = 1.2 + f * .6;
      m.userData.light.intensity = .5 + f * .3;
    }

    if (snap.hatch) {
      if (!this.hatch) this.hatch = this._hatch(snap.hatch);
      this.hatch.visible = true;
      this.hatch.position.set(snap.hatch.x, 0, snap.hatch.z);
      this.hatch.userData.lid.rotation.z = Math.sin(t / 900) * .05;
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

  _gen(g) {
    const grp = new THREE.Group();
    const body = new THREE.Mesh(geo('gB', () => new THREE.BoxGeometry(1.7, 1.2, 1.7)),
      std({ color: 0x565656, roughness: .5, metalness: .6 }));
    body.position.y = .6; body.castShadow = true; grp.add(body);
    const pistons = [];
    for (let i = 0; i < 4; i++) {
      const p = new THREE.Mesh(geo('gP', () => new THREE.CylinderGeometry(.15, .15, .7, 8)),
        std({ color: 0x909090, metalness: .8, roughness: .3, emissive: 0xd99a3c, emissiveIntensity: 0 }));
      p.position.set(i < 2 ? -.5 : .5, 1.3, (i % 2) ? -.5 : .5); grp.add(p); pistons.push(p);
    }
    const mast = new THREE.Mesh(geo('gM', () => new THREE.CylinderGeometry(.06, .06, 3.4, 6)),
      std({ color: 0x2f2f2f, metalness: .5, roughness: .5 }));
    mast.position.y = 2.8; grp.add(mast);
    const bulb = new THREE.Mesh(geo('gL', () => new THREE.SphereGeometry(.22, 10, 10)),
      std({ color: 0x151515, emissive: 0xd99a3c, emissiveIntensity: .6 }));
    bulb.position.y = 4.5; grp.add(bulb);
    const light = this._lamp(new THREE.PointLight(0xd99a3c, 1.4, 13, 2), 30);
    light.position.y = 3.6; grp.add(light);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex('rgba(217,154,60,.5)', 'rgba(217,154,60,0)'),
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    halo.position.y = 4.5; halo.scale.set(3.1, 3.1, 1); grp.add(halo);
    const aura = new THREE.Mesh(geo('gA', () => new THREE.TorusGeometry(1.6, .045, 6, 24)),
      new THREE.MeshBasicMaterial({ color: 0xc4453f, transparent: true, opacity: .6, depthWrite: false }));
    aura.rotation.x = Math.PI / 2; aura.position.y = .08; grp.add(aura);
    grp.userData = { pistons, bulb, light, halo, aura };
    grp.position.set(g.x, 0, g.z); this.scene.add(grp); return grp;
  },

  _gate(g) {
    const iron = std({ color: 0x3e3e43, metalness: .5, roughness: .55 });
    const grp = new THREE.Group();
    for (const s of [-1, 1]) {
      const post = new THREE.Mesh(geo('gateP', () => new THREE.BoxGeometry(.6, 5, .6)), iron);
      post.position.set(s * 2, 2.5, 0); post.castShadow = true; grp.add(post);
    }
    const top = new THREE.Mesh(geo('gateT', () => new THREE.BoxGeometry(4.6, .8, .6)), iron);
    top.position.y = 4.6; grp.add(top);
    const bulbs = [];
    for (let i = 0; i < 3; i++) {
      const b = new THREE.Mesh(geo('gateB', () => new THREE.SphereGeometry(.15, 8, 8)),
        std({ color: 0x0e0e0e, emissive: 0x8f2f2a, emissiveIntensity: .4 }));
      b.position.set(-1 + i, 5.1, 0); grp.add(b); bulbs.push(b);
    }
    const light = this._lamp(new THREE.PointLight(0x8f2f2a, .7, 13, 2), 34);
    light.position.y = 5; grp.add(light);
    grp.userData = { bulbs, light };
    grp.position.set(g.x, 0, g.z); this.scene.add(grp); return grp;
  },

  _pallet(p) {
    const grp = new THREE.Group();
    const wood = std({ color: 0x6e5839, roughness: .94 });
    const dark = std({ color: 0x3b2f20, roughness: 1 });
    for (const s of [-1, 1]) {
      const post = new THREE.Mesh(geo('pF', () => new THREE.BoxGeometry(.16, 1.5, .16)), dark);
      post.position.set(s * 1.15, .75, 0); post.castShadow = true; grp.add(post);
    }
    const beam = new THREE.Mesh(geo('pB', () => new THREE.BoxGeometry(2.5, .12, .16)), dark);
    beam.position.y = 1.46; grp.add(beam);
    const pivot = new THREE.Group(); grp.add(pivot);
    const board = new THREE.Mesh(geo('pD', () => new THREE.BoxGeometry(2.3, .12, 1.05)), wood);
    board.position.y = .06; board.castShadow = true; pivot.add(board);
    for (const s of [-1, 1]) {
      const rail = new THREE.Mesh(geo('pR', () => new THREE.BoxGeometry(2.3, .09, .11)), wood);
      rail.position.set(0, .15, s * .46); pivot.add(rail);
    }
    grp.userData = { pivot, state: '' };
    grp.position.set(p.x, 0, p.z); grp.rotation.y = p.yaw * Math.PI / 180;
    this.scene.add(grp); return grp;
  },

  _trap(t) {
    const grp = new THREE.Group();
    const iron = std({ color: 0x4b4b4b, metalness: .85, roughness: .35 });
    const ring = new THREE.Mesh(geo('tR', () => new THREE.TorusGeometry(.42, .05, 6, 14)), iron);
    ring.rotation.x = Math.PI / 2; ring.position.y = .05; grp.add(ring);
    for (let i = 0; i < 8; i++) {
      const a = i / 8 * TAU;
      const jaw = new THREE.Mesh(geo('tJ', () => new THREE.ConeGeometry(.05, .24, 4)), iron);
      jaw.position.set(Math.cos(a) * .4, .16, Math.sin(a) * .4);
      jaw.rotation.z = Math.cos(a) * .5; jaw.rotation.x = -Math.sin(a) * .5; grp.add(jaw);
    }
    grp.position.set(t.x, 0, t.z); this.scene.add(grp); return grp;
  },

  _locker(l) {
    const grp = new THREE.Group();
    const shell = new THREE.Mesh(geo('lB', () => new THREE.BoxGeometry(1.1, 2.2, .8)),
      std({ color: 0x3a434b, metalness: .55, roughness: .55 }));
    shell.position.y = 1.1; shell.castShadow = true; grp.add(shell);
    const door = new THREE.Group(); door.position.set(-.55, 1.1, .4); grp.add(door);
    const panel = new THREE.Mesh(geo('lD', () => new THREE.BoxGeometry(1.1, 2.1, .06)),
      std({ color: 0x465059, metalness: .5, roughness: .5 }));
    panel.position.x = .55; door.add(panel);
    for (let i = 0; i < 4; i++) {
      const slat = new THREE.Mesh(geo('lS', () => new THREE.BoxGeometry(.7, .05, .04)),
        std({ color: 0x1c2127 }));
      slat.position.set(.55, .55 - i * .16, .05); door.add(slat);
    }
    const grip = new THREE.Mesh(geo('lG', () => new THREE.BoxGeometry(.06, .2, .06)),
      std({ color: 0x8b8b8b, metalness: .8, roughness: .3 }));
    grip.position.set(1.0, 0, .08); door.add(grip);
    grp.userData = { door };
    grp.position.set(l.x, 0, l.z); this.scene.add(grp); return grp;
  },

  _chest(c) {
    const grp = new THREE.Group();
    const wood = std({ color: 0x5b452d, roughness: .9 });
    const box = new THREE.Mesh(geo('cB', () => new THREE.BoxGeometry(1.1, .6, .7)), wood);
    box.position.y = .3; box.castShadow = true; grp.add(box);
    const lid = new THREE.Group(); lid.position.set(0, .6, -.35); grp.add(lid);
    const top = new THREE.Mesh(geo('cL', () => new THREE.BoxGeometry(1.1, .14, .7)), wood);
    top.position.z = .35; lid.add(top);
    const lock = new THREE.Mesh(geo('cK', () => new THREE.BoxGeometry(.14, .18, .08)),
      std({ color: 0xd99a3c, metalness: .7, roughness: .35 }));
    lock.position.set(0, .5, .36); grp.add(lock);
    grp.userData = { lid };
    grp.position.set(c.x, 0, c.z); this.scene.add(grp); return grp;
  },

  _totem(t) {
    const grp = new THREE.Group();
    const bone = std({ color: 0x908979, roughness: .8 });
    const pole = new THREE.Mesh(geo('ttP', () => new THREE.CylinderGeometry(.07, .09, 1.1, 6)),
      std({ color: 0x3b2f21, roughness: 1 }));
    pole.position.y = .55; grp.add(pole);
    const skull = new THREE.Mesh(geo('ttS', () => new THREE.SphereGeometry(.2, 10, 8)), bone);
    skull.position.y = 1.2; skull.scale.set(1, 1.15, .9); grp.add(skull);
    for (const s of [-1, 1]) {
      const horn = new THREE.Mesh(geo('ttH', () => new THREE.ConeGeometry(.05, .3, 4)), bone);
      horn.position.set(s * .16, 1.35, 0); horn.rotation.z = s * -.6; grp.add(horn);
    }
    const col = t.hexed ? 0x8a5cc4 : 0xd99a3c;
    const flame = new THREE.Mesh(geo('ttF', () => new THREE.SphereGeometry(.13, 8, 8)),
      std({ color: col, emissive: col, emissiveIntensity: 1.6 }));
    flame.position.y = .95; grp.add(flame);
    const light = this._lamp(new THREE.PointLight(col, .7, 7, 2), 18);
    light.position.y = 1; grp.add(light);
    grp.userData = { flame, light };
    grp.position.set(t.x, 0, t.z); this.scene.add(grp); return grp;
  },

  _hatch(h) {
    const grp = new THREE.Group();
    const iron = std({ color: 0x3b3b3f, metalness: .7, roughness: .4 });
    const rim = new THREE.Mesh(geo('haR', () => new THREE.TorusGeometry(.85, .12, 8, 20)), iron);
    rim.rotation.x = Math.PI / 2; rim.position.y = .1; grp.add(rim);
    const lid = new THREE.Mesh(geo('haL', () => new THREE.CylinderGeometry(.8, .8, .1, 20)),
      std({ color: 0x2b2b2f, metalness: .6, roughness: .5 }));
    lid.position.y = .06; grp.add(lid);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex('rgba(143,209,79,.55)', 'rgba(143,209,79,0)'),
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    halo.position.y = .4; halo.scale.set(4.2, 4.2, 1); grp.add(halo);
    const light = this._lamp(new THREE.PointLight(0x8fd14f, 1.2, 10, 2), 30);
    light.position.y = .6; grp.add(light);
    grp.userData = { lid, halo };
    grp.position.set(h.x, 0, h.z); this.scene.add(grp); return grp;
  },

  // ───────────────────────── actors ─────────────────────────
  rig(team, slot, monster) {
    const grp = team === 'killer' ? this._monster(monster) : this._wanderer(slot);
    grp.userData.key = `${team}|${monster || ''}`;
    grp.userData.team = team;
    grp.userData.phase = Math.random() * 6;
    this.scene.add(grp);
    return grp;
  },

  _veilable(grp, mat) { (grp.userData.veilMats || (grp.userData.veilMats = [])).push(mat); return mat; },

  _wanderer(slot) {
    const grp = new THREE.Group();
    const coat = this._veilable(grp, std({ color: COAT[slot % COAT.length], roughness: .88 }));
    const trousers = this._veilable(grp, std({ color: 0x24272d, roughness: .92 }));
    const skin = this._veilable(grp, std({ color: 0xba9b7d, roughness: .78 }));
    const hair = this._veilable(grp, std({ color: 0x1d1813, roughness: 1 }));
    const boot = this._veilable(grp, std({ color: 0x161410, roughness: .9 }));

    const hips = new THREE.Group(); hips.position.y = .85; grp.add(hips);
    const torso = new THREE.Mesh(geo('wT', () => new THREE.CylinderGeometry(.31, .27, .7, 10)), coat);
    torso.position.y = .4; torso.castShadow = true; hips.add(torso);
    const collar = new THREE.Mesh(geo('wC', () => new THREE.TorusGeometry(.17, .05, 6, 10)), coat);
    collar.position.y = .75; collar.rotation.x = Math.PI / 2; hips.add(collar);
    const pack = new THREE.Mesh(geo('wP', () => new THREE.BoxGeometry(.34, .42, .17)), trousers);
    pack.position.set(0, .42, .27); pack.castShadow = true; hips.add(pack);

    const head = new THREE.Group(); head.position.y = .95; hips.add(head);
    const skull = new THREE.Mesh(geo('wH', () => new THREE.SphereGeometry(.23, 12, 10)), skin);
    skull.scale.set(.92, 1.05, .95); skull.castShadow = true; head.add(skull);
    const cap = new THREE.Mesh(geo('wHair', () => new THREE.SphereGeometry(.24, 12, 10, 0, TAU, 0, Math.PI * .55)), hair);
    cap.position.y = .02; head.add(cap);

    const limbs = {};
    for (const s of [-1, 1]) {
      const sh = new THREE.Group(); sh.position.set(s * .35, .68, 0); hips.add(sh);
      const up = new THREE.Mesh(geo('wU', () => new THREE.CylinderGeometry(.072, .066, .34, 6)), coat);
      up.position.y = -.17; up.castShadow = true; sh.add(up);
      const el = new THREE.Group(); el.position.y = -.34; sh.add(el);
      const fo = new THREE.Mesh(geo('wF', () => new THREE.CylinderGeometry(.062, .056, .3, 6)), coat);
      fo.position.y = -.15; el.add(fo);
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
      ft.position.set(0, -.4, -.04); kn.add(ft);
      limbs[s < 0 ? 'legL' : 'legR'] = hip; limbs[s < 0 ? 'knL' : 'knR'] = kn;
    }

    const lampGrp = new THREE.Group();
    const cage = new THREE.Mesh(geo('wLa', () => new THREE.CylinderGeometry(.075, .075, .14, 6)),
      std({ color: 0x242424, metalness: .6, roughness: .45 }));
    lampGrp.add(cage);
    const fire = new THREE.Mesh(geo('wFl', () => new THREE.SphereGeometry(.045, 6, 6)),
      std({ color: 0xd99a3c, emissive: 0xd99a3c, emissiveIntensity: 2 }));
    lampGrp.add(fire);
    const lampLight = this._lamp(new THREE.PointLight(0xd99a3c, .9, 9, 2), 20);
    lampGrp.add(lampLight);
    lampGrp.position.set(.38, .34, -.14); hips.add(lampGrp);

    grp.userData.hips = hips; grp.userData.head = head; grp.userData.limbs = limbs;
    grp.userData.lamp = lampGrp; grp.userData.lampLight = lampLight;
    return grp;
  },

  _monster(kind) {
    const grp = new THREE.Group();
    const hide = kind === 'kapkan' ? 0x4b4539 : kind === 'kolotun' ? 0x5b4139 : 0x4c5145;
    const flesh = this._veilable(grp, std({ color: hide, roughness: .92 }));
    const dark = this._veilable(grp, std({ color: 0x1b1e18, roughness: 1 }));
    const rags = this._veilable(grp, std({ color: 0x13160f, roughness: 1, side: THREE.DoubleSide }));
    const bone = this._veilable(grp, std({ color: 0xa9a392, roughness: .62 }));
    const iron = this._veilable(grp, std({ color: 0x3e3e3e, metalness: .85, roughness: .35 }));

    const hips = new THREE.Group(); hips.position.y = 1;
    hips.scale.setScalar(kind === 'kolotun' ? 1.16 : 1); grp.add(hips);
    const torso = new THREE.Mesh(geo('mT', () => new THREE.CylinderGeometry(.4, .52, 1, 10)), flesh);
    torso.position.y = .55; torso.rotation.x = .22; torso.castShadow = true; hips.add(torso);
    const chest = new THREE.Mesh(geo('mC', () => new THREE.SphereGeometry(.47, 12, 10)), flesh);
    chest.position.set(0, .95, -.1); chest.scale.set(1.2, .85, .85); chest.castShadow = true; hips.add(chest);
    const shroud = new THREE.Mesh(geo('mS', () => new THREE.ConeGeometry(.7, 1.4, 10, 1, true)), rags);
    shroud.position.y = -.2; shroud.castShadow = true; hips.add(shroud);

    const head = new THREE.Group(); head.position.set(0, 1.35, -.15); hips.add(head);
    const skull = new THREE.Mesh(geo('mH', () => new THREE.SphereGeometry(.27, 12, 10)), flesh);
    skull.scale.set(.9, 1.25, 1.1); skull.castShadow = true; head.add(skull);
    if (kind === 'kapkan') {
      const mask = new THREE.Mesh(geo('mMk', () => new THREE.BoxGeometry(.42, .5, .2)), iron);
      mask.position.set(0, .02, -.16); head.add(mask);
      for (let i = 0; i < 5; i++) {
        const tooth = new THREE.Mesh(geo('mTo', () => new THREE.ConeGeometry(.03, .12, 4)), bone);
        tooth.position.set(-.14 + i * .07, -.16, -.26); tooth.rotation.x = Math.PI; head.add(tooth);
      }
    } else if (kind === 'kolotun') {
      const helm = new THREE.Mesh(geo('mHm', () => new THREE.SphereGeometry(.3, 12, 10, 0, TAU, 0, Math.PI * .6)), iron);
      helm.position.y = .06; head.add(helm);
      const jaw = new THREE.Mesh(geo('mJw', () => new THREE.BoxGeometry(.3, .16, .24)), bone);
      jaw.position.set(0, -.2, -.14); head.add(jaw);
    } else {
      const mask = new THREE.Mesh(geo('mMv', () => new THREE.SphereGeometry(.23, 12, 10, 0, TAU, 0, Math.PI * .6)), bone);
      mask.position.set(0, .06, -.08); mask.rotation.x = -.4; head.add(mask);
      const jaw = new THREE.Mesh(geo('mJv', () => new THREE.ConeGeometry(.15, .36, 6)), bone);
      jaw.position.set(0, -.2, -.2); jaw.rotation.x = Math.PI * .85; head.add(jaw);
      for (const s of [-1, 1]) {
        const horn = new THREE.Mesh(geo('mHn', () => new THREE.ConeGeometry(.065, .58, 5)), bone);
        horn.position.set(s * .18, .3, .05); horn.rotation.z = s * -.5; horn.rotation.x = -.3; head.add(horn);
      }
    }
    for (const s of [-1, 1]) {
      const eye = new THREE.Mesh(geo('mE', () => new THREE.SphereGeometry(.045, 6, 6)),
        this._veilable(grp, std({ color: 0xc4453f, emissive: 0xc4453f, emissiveIntensity: 2.4 })));
      eye.position.set(s * .1, .05, -.24); head.add(eye);
      const shoulder = new THREE.Mesh(geo('mSh', () => new THREE.SphereGeometry(.21, 10, 8)), flesh);
      shoulder.position.set(s * .52, 1.05, -.05); shoulder.castShadow = true; hips.add(shoulder);
      const arm = new THREE.Group(); arm.position.set(s * .52, 1, -.1);
      arm.rotation.x = .4; arm.rotation.z = s * .2; hips.add(arm);
      const up = new THREE.Mesh(geo('mU', () => new THREE.CylinderGeometry(.1, .08, .6, 6)), flesh);
      up.position.y = -.3; up.castShadow = true; arm.add(up);
      const el = new THREE.Group(); el.position.y = -.6; arm.add(el);
      const fo = new THREE.Mesh(geo('mF', () => new THREE.CylinderGeometry(.08, .06, .6, 6)), flesh);
      fo.position.y = -.3; el.add(fo);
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
      hoof.position.set(0, -.46, -.06); kn.add(hoof);
    }
    for (let i = 0; i < 3; i++) {
      const spike = new THREE.Mesh(geo('mSp', () => new THREE.ConeGeometry(.055, .38, 4)), bone);
      spike.position.set(0, .35 + i * .32, .4); spike.rotation.x = -.7; hips.add(spike);
    }
    const aura = this._lamp(new THREE.PointLight(0x8f2f2a, .6, 8, 2), 18);
    aura.position.y = 1.3; hips.add(aura);
    const stain = new THREE.Mesh(geo('stain', () => new THREE.CircleGeometry(3, 20, -Math.PI / 2 - .6, 1.2)),
      new THREE.MeshBasicMaterial({ color: 0x8f2f2a, transparent: true, opacity: .3,
        side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
    stain.rotation.x = -Math.PI / 2; stain.position.set(0, .04, -1.6);
    stain.name = 'stain'; grp.add(stain);
    grp.userData.hips = hips; grp.userData.head = head;
    return grp;
  },

  dropRig(slot) {
    const r = this.rigs[slot];
    if (r) { this.scene.remove(r); delete this.rigs[slot]; }
    this.clearScratch(slot); this.clearBlood(slot);
  },

  // ───────────────────────── marks & particles ─────────────────────────
  scratch(slot, marks) {
    let pad = this.scratchPad[slot];
    if (!pad) { pad = this.scratchPad[slot] = new THREE.Group(); this.scene.add(pad); }
    while (pad.children.length > marks.length) pad.remove(pad.children[pad.children.length - 1]);
    const now = Date.now() / 1000;
    marks.forEach((m, i) => {
      let q = pad.children[i];
      if (!q) {
        q = new THREE.Mesh(geo('scr', () => new THREE.PlaneGeometry(.5, .5)),
          new THREE.MeshBasicMaterial({ color: 0xc4453f, transparent: true, opacity: .6,
            blending: THREE.AdditiveBlending, depthWrite: false }));
        q.rotation.x = -Math.PI / 2; pad.add(q);
      }
      q.position.set(m[0], .03, m[1]);
      q.material.opacity = Math.max(0, 1 - (now - m[2]) / 10) * .75;
    });
  },
  clearScratch(slot) {
    const p = this.scratchPad[slot];
    if (p) { this.scene.remove(p); delete this.scratchPad[slot]; }
  },
  blood(slot, x, z) {
    let m = this.bloodPad[slot];
    if (!m) {
      m = this.bloodPad[slot] = new THREE.Mesh(geo('bld', () => new THREE.CircleGeometry(.55, 12)),
        new THREE.MeshBasicMaterial({ color: 0x4a0d0b, transparent: true, opacity: .55, depthWrite: false }));
      m.rotation.x = -Math.PI / 2; this.scene.add(m);
    }
    m.position.set(x, .02, z);
  },
  clearBlood(slot) {
    const m = this.bloodPad[slot];
    if (m) { this.scene.remove(m); delete this.bloodPad[slot]; }
  },

  puff(x, z) {
    if (this.puffs.length > 20) return;
    const m = new THREE.Mesh(geo('puff', () => new THREE.PlaneGeometry(.32, .32)),
      new THREE.MeshBasicMaterial({ color: 0x7fa3c9, transparent: true, opacity: .26, depthWrite: false }));
    m.rotation.x = -Math.PI / 2; m.position.set(x, .05, z); m.userData.life = .6;
    this.scene.add(m); this.puffs.push(m);
  },
  gore(x, z) {
    if (x === undefined) return;
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(geo('gore', () => new THREE.PlaneGeometry(.2, .2)),
        new THREE.MeshBasicMaterial({ color: 0x8f2f2a, transparent: true, opacity: .9, depthWrite: false }));
      m.rotation.x = -Math.PI / 2;
      m.position.set(x + (Math.random() - .5), .06 + Math.random() * .4, z + (Math.random() - .5));
      m.userData.life = .7;
      m.userData.vx = (Math.random() - .5) * 3; m.userData.vz = (Math.random() - .5) * 3;
      this.scene.add(m); this.gore.push(m);
    }
  },

  step(dt, focus) {
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const m = this.puffs[i]; m.userData.life -= dt;
      m.material.opacity = Math.max(0, m.userData.life / .6 * .26);
      m.position.y += dt * .5;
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
      for (let i = 0; i < p.count; i++) {
        let y = p.getY(i) + dt * .15; if (y > 6.5) y = .3; p.setY(i, y);
      }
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
      m.material.opacity = .055 + Math.sin(t / 3000 + m.userData.sp) * .02;
    }
    // shadow frustum follows the viewer
    if (focus) {
      this.moon.position.set(focus.x + 28, 78, focus.z + 16);
      this.moon.target.position.set(focus.x, 0, focus.z);
      this.moon.target.updateMatrixWorld();
    }
    // keep only the four nearest lamps alive
    const cp = this.camera.position, list = [];
    for (const l of this.lamps) {
      if (!l.parent || !l.parent.visible) { if (l.visible) l.visible = false; continue; }
      l.getWorldPosition(this._v2);
      list.push([this._v2.distanceTo(cp), l]);
    }
    list.sort((a, b) => a[0] - b[0]);
    for (let i = 0; i < list.length; i++) {
      const [d, l] = list[i];
      const on = i < 4 && d < (l.userData.reach || 24);
      if (l.visible !== on) l.visible = on;
    }
  },

  render() { this.renderer.render(this.scene, this.camera); },
};