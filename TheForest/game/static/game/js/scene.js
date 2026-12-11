// The Forest 3D: бесконечный чанковый мир, реалистичный свет, анимации, ощущения.
import THREE from "./three.js";
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
function hash2(x, y, s) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 974634)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
export const SLOT_COLORS = ["#4fc3f7", "#81c784", "#ffb74d", "#ba68c8", "#f06292", "#fff176", "#4db6ac", "#ff8a65"];
function canvasTex(w, h, draw) {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export const scene3d = {
  store: null, input: null, ui: null, sounds: null,
  canvas: null, renderer: null, scene: null, camera: null,
  sun: null, hemi: null, flash: null, flashOn: false, torchLight: null,
  sky: null, skyU: null, water: null, waterU: null,
  terrainChunks: new Map(), grassMat: null, grassShader: null, grassChunks: new Map(),
  resInst: {}, resPrevAlive: new Map(), falling: [],
  buildGroups: new Map(), players: new Map(), enemies: new Map(), critters: new Map(),
  pickups: new Map(), projMeshes: new Map(), fireMeshes: new Map(),
  view: null, viewParts: {}, ghost: null, ghostKind: null, ring: null, wreckGroup: null,
  chips: null, glow: null, fireflies: null, clouds: [], birds: [],
  myR: null, myY: 0, myVy: 0, localExhausted: false, vx: 0, vz: 0,
  bob: 0, bobPhase: 0, landDip: 0, shake: 0, fov: 72, prev: 0, lastFxRecv: 0,
  lastResRev: -1, lastBldRev: -1, lastFpKey: "", stepT: 0, dayF: 1,
  mini: null, mctx: null, miniT: 0,
  dummy: new THREE.Object3D(), tmpC: new THREE.Color(),

  init(deps) {
    Object.assign(this, deps);
    this.canvas = document.getElementById("game");
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0xa9c9e6, 0.012);
    this.camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.1, 700);
    this.camera.rotation.order = "YXZ";
    this.scene.add(this.camera);
    this.hemi = new THREE.HemisphereLight(0xbcd8ff, 0x3a4a2a, 0.6);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff2d8, 3.0);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = -50; sc.right = 50; sc.top = 50; sc.bottom = -50; sc.near = 1; sc.far = 260;
    this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.03;
    this.scene.add(this.sun); this.scene.add(this.sun.target);
    this.flash = new THREE.SpotLight(0xfff0d0, 0, 45, 0.5, 0.5, 1.6);
    this.flash.castShadow = true; this.flash.shadow.mapSize.set(1024, 1024); this.flash.shadow.bias = -0.0003;
    this.flash.position.set(0.15, -0.15, 0); this.flash.target.position.set(0, -0.1, -1);
    this.camera.add(this.flash); this.camera.add(this.flash.target); this.flash.visible = false;
    this.torchLight = new THREE.PointLight(0xff9a3c, 0, 16, 2);
    this.torchLight.position.set(0.3, -0.2, -0.5); this.camera.add(this.torchLight);
    this.buildSky(); this.buildViewmodel(); this.buildParticles(); this.buildClouds(); this.buildBirds();
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(0.7, 0.05, 8, 24),
      new THREE.MeshBasicMaterial({ color: 0x8fe09a, transparent: true, opacity: 0.8 }));
    this.ring.rotation.x = -Math.PI / 2; this.ring.visible = false; this.scene.add(this.ring);
    this.initTextures();
    this.mini = document.getElementById("minimap"); this.mctx = this.mini.getContext("2d");
    window.addEventListener("resize", () => this.resize());
    this.prev = performance.now();
    this.renderer.setAnimationLoop((t) => this.frame(t));
  },

  resize() {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  },
  toggleFlash() { this.flashOn = !this.flashOn; this.flash.visible = this.flashOn; return this.flashOn; },

  initTextures() {
    this.woodTex = canvasTex(128, 128, (c, w, h) => {
      c.fillStyle = "#7a5a38"; c.fillRect(0, 0, w, h);
      for (let i = 0; i < 4; i++) {
        c.fillStyle = i % 2 ? "#6e5030" : "#82603c"; c.fillRect(i * 32, 0, 30, h);
        c.strokeStyle = "#5a4228"; c.lineWidth = 2; c.strokeRect(i * 32, 0, 30, h);
        c.strokeStyle = "rgba(60,42,24,.5)";
        for (let y = 8; y < h; y += 18) { c.beginPath(); c.moveTo(i * 32 + 3, y); c.lineTo(i * 32 + 27, y + 4); c.stroke(); }
      }
    });
    this.woodTex.wrapS = this.woodTex.wrapT = THREE.RepeatWrapping;
    this.barkTex = canvasTex(64, 128, (c, w, h) => {
      c.fillStyle = "#5b4230"; c.fillRect(0, 0, w, h);
      for (let i = 0; i < 40; i++) {
        c.strokeStyle = `rgba(${40 + Math.random() * 40},${28 + Math.random() * 25},${15 + Math.random() * 15},.6)`;
        c.lineWidth = 1 + Math.random() * 2;
        const x = Math.random() * w; c.beginPath(); c.moveTo(x, 0); c.lineTo(x + (Math.random() - 0.5) * 8, h); c.stroke();
      }
    });
    this.barkTex.wrapS = this.barkTex.wrapT = THREE.RepeatWrapping;
    this.grassTex = canvasTex(64, 64, (c) => {
      c.clearRect(0, 0, 64, 64);
      for (let i = 0; i < 7; i++) {
        const x = 8 + i * 7 + (i % 2) * 3;
        const g = c.createLinearGradient(0, 64, 0, 10);
        g.addColorStop(0, "#2f5a28"); g.addColorStop(1, "#79b854");
        c.strokeStyle = g; c.lineWidth = 3;
        c.beginPath(); c.moveTo(x, 64); c.quadraticCurveTo(x + (i % 2 ? 6 : -6), 34, x + (i % 2 ? 9 : -9), 8); c.stroke();
      }
    });
    this.fernTex = canvasTex(64, 64, (c) => {
      c.clearRect(0, 0, 64, 64);
      for (let f = 0; f < 4; f++) {
        const bx = 12 + f * 12;
        c.strokeStyle = "#3f7a34"; c.lineWidth = 2;
        c.beginPath(); c.moveTo(bx, 62); c.quadraticCurveTo(bx + (f % 2 ? 8 : -8), 30, bx + (f % 2 ? 12 : -12), 8); c.stroke();
        for (let i = 0; i < 6; i++) {
          const t = i / 6, x = bx + (f % 2 ? 1 : -1) * (8 * t + 2), y = 58 - t * 48;
          c.strokeStyle = "#4f8a3f"; c.lineWidth = 1.5;
          c.beginPath(); c.moveTo(x, y); c.lineTo(x + 7, y - 3); c.moveTo(x, y); c.lineTo(x - 7, y - 3); c.stroke();
        }
      }
    });
  },

  buildSky() {
    this.skyU = {
      uTop: { value: new THREE.Color(0x2f6fb0) }, uHorizon: { value: new THREE.Color(0xbfd8ea) },
      uSunDir: { value: new THREE.Vector3(0.4, 0.7, 0.3).normalize() },
      uSunColor: { value: new THREE.Color(0xfff0c8) }, uNight: { value: 0 },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.skyU, side: THREE.BackSide, depthWrite: false, fog: false,
      vertexShader: `varying vec3 vDir; void main(){ vDir=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: `
        uniform vec3 uTop,uHorizon,uSunDir,uSunColor; uniform float uNight; varying vec3 vDir;
        float hash(vec3 p){ return fract(sin(dot(p,vec3(12.9898,78.233,37.719)))*43758.5453); }
        void main(){
          vec3 d=normalize(vDir);
          float t=clamp(d.y,0.0,1.0);
          vec3 col=mix(uHorizon,uTop,pow(t,0.55));
          float s=max(dot(d,uSunDir),0.0);
          col+=uSunColor*(pow(s,800.0)*1.6+pow(s,16.0)*0.28+pow(s,3.0)*0.06);
          vec3 g=floor(d*280.0);
          float star=step(0.997,hash(g))*uNight*smoothstep(0.02,0.2,d.y);
          col+=vec3(star)*(0.6+0.4*hash(g+1.0));
          gl_FragColor=vec4(col,1.0);
        }`,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(420, 32, 16), mat);
    this.scene.add(this.sky);
  },

  terrainColor(x, z, y, slope, out) {
    const s = this.store;
    const n = hash2(Math.floor(x * 2), Math.floor(z * 2), s.seed);
    const cG = new THREE.Color(0x3f7a34), cG2 = new THREE.Color(0x5d9a4a);
    const cSand = new THREE.Color(0xc2b083), cRock = new THREE.Color(0x6b6f75), cDirt = new THREE.Color(0x6b5636);
    if (y < s.cfg.water_y + 0.7) out.copy(cSand).offsetHSL(0, 0, (n - 0.5) * 0.05);
    else if (slope > 1.15 || y > 3.4) out.copy(cRock).offsetHSL(0, 0, (n - 0.5) * 0.07);
    else {
      out.copy(cG).lerp(cG2, n);
      if (n > 0.88) out.lerp(cDirt, 0.45);
      out.offsetHSL(0, 0, (n - 0.5) * 0.05);
    }
    return out;
  },

  buildChunk(cx, cz) {
    const s = this.store, CH = s.cfg.ch, seg = 24;
    const x0 = cx * CH, z0 = cz * CH;
    const pos = [], col = [], idx = [];
    const cc = new THREE.Color();
    for (let iz = 0; iz <= seg; iz++) for (let ix = 0; ix <= seg; ix++) {
      const x = x0 + ix / seg * CH, z = z0 + iz / seg * CH;
      const y = s.height(x, z);
      pos.push(x, y, z);
      const slope = Math.abs(s.height(x + 1, z) - s.height(x - 1, z)) + Math.abs(s.height(x, z + 1) - s.height(x, z - 1));
      this.terrainColor(x, z, y, slope, cc);
      col.push(cc.r, cc.g, cc.b);
    }
    for (let iz = 0; iz < seg; iz++) for (let ix = 0; ix < seg; ix++) {
      const a = iz * (seg + 1) + ix, b = a + 1, c = a + seg + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    geo.setIndex(idx); geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 }));
    mesh.receiveShadow = true;
    this.scene.add(mesh);
    this.terrainChunks.set(cx + "," + cz, mesh);
    this.buildGrassChunk(cx, cz);
  },

  buildGrassChunk(cx, cz) {
    const s = this.store, CH = s.cfg.ch, N = 140;
    const geo = new THREE.PlaneGeometry(0.6, 0.55); geo.translate(0, 0.27, 0);
    if (!this.grassMat) {
      this.grassMat = new THREE.MeshLambertMaterial({ map: this.grassTex, alphaTest: 0.4, side: THREE.DoubleSide });
      this.grassMat.onBeforeCompile = (shader) => {
        shader.uniforms.uTime = { value: 0 };
        shader.vertexShader = "uniform float uTime;\n" + shader.vertexShader.replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\n float sw = sin(uTime*1.6 + instanceMatrix[3][0]*0.6 + instanceMatrix[3][2]*0.6)*0.14*position.y; transformed.x += sw; transformed.z += sw*0.5;");
        this.grassShader = shader;
      };
    }
    const mesh = new THREE.InstancedMesh(geo, this.grassMat, N);
    mesh.receiveShadow = true;
    const d = this.dummy, col = new THREE.Color();
    let placed = 0;
    for (let i = 0; i < N * 2 && placed < N; i++) {
      const x = cx * CH + hash2(i + cx * 91, cz * 57 + 1, s.seed) * CH;
      const z = cz * CH + hash2(i + cx * 91, cz * 57 + 2, s.seed) * CH;
      const y = s.height(x, z);
      if (y < s.cfg.water_y + 0.75 || y > 3.2) continue;
      const sc = 0.7 + hash2(i, cx + cz, s.seed) * 0.9;
      d.position.set(x, y, z); d.rotation.set(0, hash2(i, 3, s.seed) * Math.PI, 0); d.scale.set(sc, sc, sc);
      d.updateMatrix(); mesh.setMatrixAt(placed, d.matrix);
      col.setHSL(0.27 + hash2(i, 5, s.seed) * 0.06, 0.5, 0.3 + hash2(i, 6, s.seed) * 0.14);
      mesh.setColorAt(placed, col); placed++;
    }
    mesh.count = placed; mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    this.scene.add(mesh);
    this.grassChunks.set(cx + "," + cz, mesh);
  },

  streamTerrain() {
    const s = this.store, CH = s.cfg.ch, R = 4;
    const px = this.myR ? this.myR.x : 0, pz = this.myR ? this.myR.z : 0;
    const ccx = Math.floor(px / CH), ccz = Math.floor(pz / CH);
    for (let dz = -R; dz <= R; dz++) for (let dx = -R; dx <= R; dx++) {
      const key = (ccx + dx) + "," + (ccz + dz);
      if (!this.terrainChunks.has(key)) this.buildChunk(ccx + dx, ccz + dz);
    }
    for (const [key, mesh] of [...this.terrainChunks]) {
      const [cx, cz] = key.split(",").map(Number);
      if (Math.abs(cx - ccx) > R + 1 || Math.abs(cz - ccz) > R + 1) {
        this.scene.remove(mesh); mesh.geometry.dispose(); this.terrainChunks.delete(key);
        const gm = this.grassChunks.get(key);
        if (gm) { this.scene.remove(gm); this.grassChunks.delete(key); }
      }
    }
    if (!this.water) {
      this.waterU = { uTime: { value: 0 }, uDeep: { value: new THREE.Color(0x123a52) },
                      uShallow: { value: new THREE.Color(0x2f7fa0) }, uSun: { value: new THREE.Vector3(0.4, 0.7, 0.3) } };
      const wmat = new THREE.ShaderMaterial({
        uniforms: this.waterU, transparent: true, depthWrite: false,
        vertexShader: `uniform float uTime; varying vec3 vPos; varying vec3 vN;
          void main(){ vec4 wp=modelMatrix*vec4(position,1.0);
            float w1=sin(wp.x*0.35+uTime*1.2)*0.08+cos(wp.z*0.3+uTime*0.9)*0.08;
            wp.y+=w1; vPos=wp.xyz;
            vN=normalize(vec3(-cos(wp.x*0.35+uTime*1.2)*0.03,1.0,sin(wp.z*0.3+uTime*0.9)*0.03));
            gl_Position=projectionMatrix*viewMatrix*wp; }`,
        fragmentShader: `uniform vec3 uDeep,uShallow,uSun; uniform float uTime; varying vec3 vPos; varying vec3 vN;
          void main(){ vec3 V=normalize(cameraPosition-vPos);
            float fres=pow(1.0-max(dot(V,vN),0.0),3.0);
            float spec=pow(max(dot(reflect(-normalize(uSun),vN),V),0.0),60.0);
            float sparkle=pow(max(0.0,sin(vPos.x*2.0+uTime*2.0)*sin(vPos.z*2.0+uTime*1.6)),12.0)*0.4;
            vec3 col=mix(uDeep,uShallow,0.3+fres*0.5)+vec3(spec*0.8+sparkle);
            gl_FragColor=vec4(col,0.86); }`,
      });
      const wgeo = new THREE.PlaneGeometry(700, 700, 1, 1); wgeo.rotateX(-Math.PI / 2);
      this.water = new THREE.Mesh(wgeo, wmat); this.scene.add(this.water);
    }
    this.water.position.set(px, s.cfg.water_y, pz);
  },

  ensureResGeo() {
    if (this.resGeo) return;
    const bark = new THREE.MeshStandardMaterial({ map: this.barkTex, roughness: 0.95 });
    const pine = new THREE.MeshStandardMaterial({ color: 0x2d5a3a, roughness: 0.9, flatShading: true });
    const pine2 = new THREE.MeshStandardMaterial({ color: 0x35704a, roughness: 0.9, flatShading: true });
    const birchBark = new THREE.MeshStandardMaterial({ color: 0xd8d4c8, roughness: 0.85 });
    const birchLeaf = new THREE.MeshStandardMaterial({ color: 0x7fb85a, roughness: 0.9, flatShading: true });
    const rock = new THREE.MeshStandardMaterial({ color: 0x7d8590, roughness: 0.9, flatShading: true });
    const bush = new THREE.MeshStandardMaterial({ color: 0x357a3a, roughness: 0.9, flatShading: true });
    const berry = new THREE.MeshStandardMaterial({ color: 0xd84545, roughness: 0.6 });
    const fern = new THREE.MeshLambertMaterial({ map: this.fernTex, alphaTest: 0.4, side: THREE.DoubleSide });
    const log = new THREE.MeshStandardMaterial({ map: this.barkTex, roughness: 0.95 });
    const bone = new THREE.MeshStandardMaterial({ color: 0xe8e0d0, roughness: 0.8 });
    const crate = new THREE.MeshStandardMaterial({ map: this.woodTex, roughness: 0.9 });
    const stump = new THREE.MeshStandardMaterial({ color: 0x6b4f35, roughness: 0.95 });
    const fg = new THREE.PlaneGeometry(0.9, 0.7); fg.translate(0, 0.35, 0);
    this.resGeo = {
      trunk: new THREE.CylinderGeometry(0.16, 0.28, 2.6, 7),
      cone1: new THREE.ConeGeometry(1.7, 2.2, 8), cone2: new THREE.ConeGeometry(1.3, 1.8, 8), cone3: new THREE.ConeGeometry(0.85, 1.5, 8),
      btrunk: new THREE.CylinderGeometry(0.13, 0.2, 3.0, 7), bcanopy: new THREE.IcosahedronGeometry(1.4, 1),
      rock: new THREE.IcosahedronGeometry(1, 0), boulder: new THREE.IcosahedronGeometry(1.4, 1),
      bush: new THREE.IcosahedronGeometry(0.7, 1), berry: new THREE.SphereGeometry(0.08, 6, 5),
      fern: fg, log: new THREE.CylinderGeometry(0.28, 0.32, 2.4, 8),
      bone: new THREE.SphereGeometry(0.16, 6, 5), crate: new THREE.BoxGeometry(0.9, 0.9, 0.9),
      stump: new THREE.CylinderGeometry(0.24, 0.3, 0.5, 7),
    };
    this.resMat = { bark, pine, pine2, birchBark, birchLeaf, rock, bush, berry, fern, log, bone, crate, stump };
  },
  mkInst(geo, mat, n, shadow = true) {
    const m = new THREE.InstancedMesh(geo, mat, Math.max(0, n));
    m.count = n;
    m.castShadow = shadow; m.receiveShadow = true;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scene.add(m);
    return m;
  },
  rebuildResources() {
    this.ensureResGeo();
    const s = this.store, d = this.dummy;
    for (const key in this.resInst) { this.scene.remove(this.resInst[key]); this.resInst[key].dispose?.(); }
    this.resInst = {};
    const byKind = {};
    for (const r of s.resources.values()) (byKind[r.k] = byKind[r.k] || []).push(r);
    const set = (mesh, i, x, y, z, sx, sy, sz, ry = 0, rz = 0) => {
      d.position.set(x, y, z); d.rotation.set(0, ry, rz); d.scale.set(sx, sy, sz);
      d.updateMatrix(); mesh.setMatrixAt(i, d.matrix);
    };
    const H = (x, z) => s.height(x, z);
    const pines = byKind[0] || [], birches = byKind[6] || [], rocks = byKind[1] || [], boulders = byKind[8] || [];
    const bushes = byKind[2] || [], ferns = byKind[4] || [], logs = byKind[5] || [], bones = byKind[7] || [], crates = byKind[3] || [];
    const I = this.resInst, G = this.resGeo, M = this.resMat;
    I.trunk = this.mkInst(G.trunk, M.bark, pines.length);
    I.c1 = this.mkInst(G.cone1, M.pine, pines.length);
    I.c2 = this.mkInst(G.cone2, M.pine2, pines.length);
    I.c3 = this.mkInst(G.cone3, M.pine, pines.length);
    I.stump = this.mkInst(G.stump, M.stump, pines.length + birches.length);
    I.btrunk = this.mkInst(G.btrunk, M.birchBark, birches.length);
    I.bcan = this.mkInst(G.bcanopy, M.birchLeaf, birches.length);
    I.rock = this.mkInst(G.rock, M.rock, rocks.length);
    I.boulder = this.mkInst(G.boulder, M.rock, boulders.length);
    I.bush = this.mkInst(G.bush, M.bush, bushes.length);
    I.berry = this.mkInst(G.berry, M.berry, bushes.length * 5, false);
    I.fern = this.mkInst(G.fern, M.fern, ferns.length * 2, false);
    I.log = this.mkInst(G.log, M.log, logs.length);
    I.bone = this.mkInst(G.bone, M.bone, bones.length * 3, false);
    I.crate = this.mkInst(G.crate, M.crate, crates.length);
    let stumpI = 0;
    pines.forEach((r, i) => {
      const h = H(r.x, r.z), sc = 0.8 + hash2(r.id, 3, s.seed) * 0.6, ry = hash2(r.id, 4, s.seed) * 6;
      const alive = r.a ? 1 : 0;
      set(I.trunk, i, r.x, h + 1.3 * sc, r.z, sc * alive, sc * alive, sc * alive, ry);
      set(I.c1, i, r.x, h + 2.4 * sc, r.z, sc * alive, sc * alive, sc * alive, ry);
      set(I.c2, i, r.x, h + 3.5 * sc, r.z, sc * alive, sc * alive, sc * alive, ry);
      set(I.c3, i, r.x, h + 4.4 * sc, r.z, sc * alive, sc * alive, sc * alive, ry);
      if (!r.a) set(I.stump, stumpI++, r.x, h + 0.25, r.z, 1, 1, 1);
      this.checkFall(r, h, sc);
    });
    birches.forEach((r, i) => {
      const h = H(r.x, r.z), sc = 0.8 + hash2(r.id, 5, s.seed) * 0.5, alive = r.a ? 1 : 0;
      set(I.btrunk, i, r.x, h + 1.5 * sc, r.z, sc * alive, sc * alive, sc * alive);
      set(I.bcan, i, r.x, h + 3.4 * sc, r.z, sc * alive, sc * alive, sc * alive);
      if (!r.a) set(I.stump, stumpI++, r.x, h + 0.25, r.z, 1, 1, 1);
      this.checkFall(r, h, sc, true);
    });
    rocks.forEach((r, i) => {
      const h = H(r.x, r.z), sc = (r.a ? 1 : 0.32) * (0.8 + hash2(r.id, 6, s.seed) * 0.6);
      set(I.rock, i, r.x, h + 0.35 * sc, r.z, sc, sc * 0.75, sc, hash2(r.id, 7, s.seed) * 6);
    });
    boulders.forEach((r, i) => {
      const h = H(r.x, r.z), sc = (r.a ? 1 : 0.3) * (1.0 + hash2(r.id, 8, s.seed) * 0.5);
      set(I.boulder, i, r.x, h + 0.6 * sc, r.z, sc, sc * 0.8, sc, hash2(r.id, 9, s.seed) * 6);
    });
    bushes.forEach((r, i) => {
      const h = H(r.x, r.z), sc = r.a ? 1 : 0.55;
      set(I.bush, i, r.x, h + 0.45, r.z, sc, sc * 0.8, sc, hash2(r.id, 10, s.seed) * 3);
      for (let b = 0; b < 5; b++) {
        const a = b * 1.256 + r.id, bs = r.a ? 1 : 0;
        set(I.berry, i * 5 + b, r.x + Math.cos(a) * 0.5, h + 0.55 + Math.sin(b * 2.1) * 0.2, r.z + Math.sin(a) * 0.5, bs, bs, bs);
      }
    });
    ferns.forEach((r, i) => {
      const h = H(r.x, r.z), sc = r.a ? 1 : 0.4, ry = hash2(r.id, 11, s.seed) * 3;
      set(I.fern, i * 2, r.x, h, r.z, sc, sc, sc, ry);
      set(I.fern, i * 2 + 1, r.x, h, r.z, sc, sc, sc, ry + Math.PI / 2);
    });
    logs.forEach((r, i) => {
      const h = H(r.x, r.z), sc = r.a ? 1 : 0.4;
      set(I.log, i, r.x, h + 0.28, r.z, sc, sc, sc, hash2(r.id, 12, s.seed) * 3, Math.PI / 2);
    });
    bones.forEach((r, i) => {
      const h = H(r.x, r.z), sc = r.a ? 1 : 0;
      for (let b = 0; b < 3; b++) set(I.bone, i * 3 + b, r.x + (b - 1) * 0.25, h + 0.12, r.z + (b % 2) * 0.2, sc, sc, sc);
    });
    crates.forEach((r, i) => {
      const h = H(r.x, r.z), sy = r.a ? 1 : 0.45;
      set(I.crate, i, r.x, h + 0.45 * sy, r.z, 1, sy, 1, hash2(r.id, 13, s.seed) * 0.6);
    });
    I.stump.count = stumpI;
    for (const key in I) I[key].instanceMatrix.needsUpdate = true;
  },
  checkFall(r, h, sc, birch = false) {
    const prev = this.resPrevAlive.get(r.id);
    if (prev === true && !r.a) {
      const g = new THREE.Group();
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.28, 2.6, 6),
        new THREE.MeshStandardMaterial({ color: birch ? 0xd8d4c8 : 0x5b4230, roughness: 0.95 }));
      trunk.position.y = 1.3; trunk.castShadow = true; g.add(trunk);
      const can = new THREE.Mesh(new THREE.ConeGeometry(1.6, 3.4, 7),
        new THREE.MeshStandardMaterial({ color: birch ? 0x7fb85a : 0x2d5a3a, roughness: 0.9, flatShading: true }));
      can.position.y = 3.4; can.castShadow = true; g.add(can);
      g.position.set(r.x, h, r.z); g.scale.setScalar(sc);
      this.scene.add(g);
      this.falling.push({ g, t: 0, dir: hash2(r.id, 20, this.store.seed) * Math.PI * 2 });
      this.spawnBurst(this.chips, r.x, h + 2.5, r.z, 0x4f8a3f, 20, 3, 2, 0.9, 4);
      this.sounds.play("fall");
    }
    this.resPrevAlive.set(r.id, r.a);
  },
  updateFalling(dt) {
    for (const f of [...this.falling]) {
      f.t += dt;
      const p = Math.min(1, f.t / 1.1);
      f.g.rotation.z = Math.sin(f.dir) * p * p * 1.5;
      f.g.rotation.x = Math.cos(f.dir) * p * p * 1.5;
      if (p > 0.7) f.g.position.y -= (p - 0.7) * 2 * dt * 3;
      if (f.t > 1.6) {
        this.scene.remove(f.g);
        f.g.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
        this.falling.splice(this.falling.indexOf(f), 1);
      }
    }
  },
  buildWreck() {
    if (this.wreckGroup) return;
    const s = this.store, g = new THREE.Group();
    const metal = new THREE.MeshStandardMaterial({ color: 0x9aa3ad, roughness: 0.45, metalness: 0.65 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x2f3a44, roughness: 0.7 });
    const h = s.height(0, -10);
    const body = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.1, 10, 16), metal);
    body.rotation.z = Math.PI / 2; body.position.set(0, h + 1.5, -10); body.castShadow = true; g.add(body);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(1.1, 2, 16), metal);
    nose.rotation.z = -Math.PI / 2; nose.position.set(6, h + 1.5, -10); nose.castShadow = true; g.add(nose);
    const wing = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.25, 11), metal);
    wing.position.set(-1, h + 1.4, -10); wing.castShadow = true; g.add(wing);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.3, 2.2, 1.8), metal);
    tail.position.set(-5.5, h + 2.4, -10); tail.castShadow = true; g.add(tail);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(9.5, 0.3, 2.62), new THREE.MeshStandardMaterial({ color: 0xc0392b, roughness: 0.6 }));
    stripe.position.set(0, h + 1.5, -10); g.add(stripe);
    for (let i = 0; i < 5; i++) {
      const win = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), dark);
      win.position.set(-3.5 + i * 1.6, h + 2.1, -8.85); g.add(win);
    }
    const scorch = new THREE.Mesh(new THREE.CircleGeometry(7, 24), new THREE.MeshBasicMaterial({ color: 0x1a1a1a, transparent: true, opacity: 0.35 }));
    scorch.rotation.x = -Math.PI / 2; scorch.position.set(0, h + 0.03, -10); g.add(scorch);
    this.scene.add(g); this.wreckGroup = g;
  },

  makeBuilding(b) {
    const s = this.store, name = Object.keys(s.cfg.build_kind).find(k => s.cfg.build_kind[k] === b.k);
    const g = new THREE.Group();
    const h = s.height(b.x, b.z);
    const wood = new THREE.MeshStandardMaterial({ map: this.woodTex, roughness: 0.9 });
    const logM = new THREE.MeshStandardMaterial({ map: this.barkTex, roughness: 0.95 });
    const stone = new THREE.MeshStandardMaterial({ color: 0x565c66, roughness: 0.95, flatShading: true });
    const cloth = new THREE.MeshStandardMaterial({ color: 0xb8a878, roughness: 0.95, side: THREE.DoubleSide });
    const out = { g, kind: name };
    const add = (mesh) => { mesh.castShadow = true; mesh.receiveShadow = true; g.add(mesh); return mesh; };
    if (name === "wall" || name === "spike_wall" || name === "door") {
      for (let i = 0; i < 7; i++) {
        const log = add(new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 2.4, 6), logM));
        log.position.set(-0.85 + i * 0.28, 1.2, 0);
        if (name === "spike_wall") {
          const tip = add(new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.4, 6), logM));
          tip.position.set(-0.85 + i * 0.28, 2.55, 0);
        }
      }
      const beam = add(new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.12, 0.1), wood));
      beam.position.set(0, 1.0, 0.14);
      const beam2 = beam.clone(); beam2.position.y = 1.9; g.add(beam2);
      if (name === "door") {
        const panel = new THREE.Group();
        const pl = add(new THREE.Mesh(new THREE.BoxGeometry(1.6, 2.2, 0.1), wood));
        pl.position.set(0.8, 1.1, 0); panel.add(pl);
        panel.position.set(-0.8, 0, 0);
        if (b.open) panel.rotation.y = -Math.PI / 2;
        g.add(panel); out.panel = panel;
      }
      g.rotation.y = b.rot * Math.PI / 2;
    } else if (name === "barricade") {
      for (let i = 0; i < 3; i++) {
        const log = add(new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 2.0, 6), logM));
        log.rotation.z = Math.PI / 2; log.position.set(0, 0.2 + i * 0.28, 0);
      }
      g.rotation.y = b.rot * Math.PI / 2;
    } else if (name === "campfire" || name === "torch_post") {
      if (name === "campfire") {
        for (let i = 0; i < 3; i++) {
          const log = add(new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.9, 6), logM));
          log.rotation.z = Math.PI / 2; log.rotation.y = i * Math.PI / 3; log.position.y = 0.1;
        }
        const stones = add(new THREE.Mesh(new THREE.TorusGeometry(0.7, 0.12, 6, 14), stone));
        stones.rotation.x = Math.PI / 2; stones.position.y = 0.08;
      } else {
        const pole = add(new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 1.8, 6), logM));
        pole.position.y = 0.9;
      }
      const fy = name === "campfire" ? 0.5 : 1.85;
      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.75, 8), new THREE.MeshBasicMaterial({ color: 0xff9d3c, transparent: true, opacity: 0.9 }));
      flame.position.y = fy; g.add(flame);
      const flame2 = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.5, 8), new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.95 }));
      flame2.position.y = fy; g.add(flame2);
      const light = new THREE.PointLight(0xff8a3c, 26, 22, 2); light.position.y = fy + 0.3; g.add(light);
      out.flame = flame; out.flame2 = flame2; out.light = light;
    } else if (name === "shelter") {
      const tent = add(new THREE.Mesh(new THREE.ConeGeometry(1.6, 1.8, 4), cloth));
      tent.position.y = 0.9; tent.rotation.y = Math.PI / 4;
      const pole = add(new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.9, 6), logM));
      pole.position.y = 0.95;
    } else if (name === "drying_rack") {
      for (const sx of [-0.7, 0.7]) {
        const pole = add(new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.6, 6), logM));
        pole.position.set(sx, 0.8, 0);
      }
      const bar = add(new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.5, 6), logM));
      bar.rotation.z = Math.PI / 2; bar.position.y = 1.5;
      for (let i = 0; i < 3; i++) {
        const meat = add(new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.4, 0.06), new THREE.MeshStandardMaterial({ color: 0x9a4a34, roughness: 0.8 })));
        meat.position.set(-0.4 + i * 0.4, 1.25, 0);
      }
    } else if (name === "farm") {
      const soil = add(new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.2, 2.0), new THREE.MeshStandardMaterial({ color: 0x4a3520, roughness: 1 })));
      soil.position.y = 0.1;
      for (let i = 0; i < 4; i++) {
        const plant = add(new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.4, 6), new THREE.MeshStandardMaterial({ color: 0x3f7a34, roughness: 0.9 })));
        plant.position.set(-0.5 + (i % 2) * 1.0, 0.35, -0.5 + Math.floor(i / 2) * 1.0);
        if (b.ready) {
          const ber = new THREE.Mesh(new THREE.SphereGeometry(0.08, 6, 5), new THREE.MeshStandardMaterial({ color: 0xd84545 }));
          ber.position.set(plant.position.x, 0.5, plant.position.z); g.add(ber);
        }
      }
    } else if (name === "spike_trap") {
      for (let i = 0; i < 5; i++) {
        const a = i * 1.256;
        const spike = add(new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.5, 5), logM));
        spike.position.set(Math.cos(a) * 0.4, 0.25, Math.sin(a) * 0.4);
        spike.rotation.z = Math.cos(a) * 0.3; spike.rotation.x = -Math.sin(a) * 0.3;
      }
    } else if (name === "workbench") {
      const top = add(new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.12, 1.0), wood));
      top.position.y = 0.9;
      for (const sx of [-0.8, 0.8]) for (const sz of [-0.4, 0.4]) {
        const leg = add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.9, 0.1), wood));
        leg.position.set(sx, 0.45, sz);
      }
      const tool = add(new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.08, 0.12), new THREE.MeshStandardMaterial({ color: 0xb8c2cc, metalness: 0.7, roughness: 0.4 })));
      tool.position.set(0.3, 1.0, 0);
    }
    g.position.set(b.x, h, b.z);
    this.scene.add(g);
    return out;
  },
  syncBuildings(now) {
    const s = this.store;
    if (this.lastBldRev === s.bldRev) {
      for (const bg of this.buildGroups.values()) {
        if (bg.flame) {
          bg.flame.scale.y = 1 + Math.sin(now * 11 + bg.g.position.x) * 0.2;
          bg.flame2.scale.y = 1 + Math.cos(now * 15 + bg.g.position.z) * 0.25;
          bg.light.intensity = 24 + Math.sin(now * 13 + bg.g.position.x) * 6 + Math.random() * 3;
        }
      }
      return;
    }
    this.lastBldRev = s.bldRev;
    for (const [, bg] of this.buildGroups) this.scene.remove(bg.g);
    this.buildGroups.clear();
    for (const b of s.buildings.values()) this.buildGroups.set(b.id, this.makeBuilding(b));
  },

  nameSprite(nick) {
    const tex = canvasTex(256, 64, (c) => {
      c.clearRect(0, 0, 256, 64);
      c.font = "bold 30px system-ui"; c.textAlign = "center"; c.textBaseline = "middle";
      c.lineWidth = 6; c.strokeStyle = "rgba(0,0,0,.8)";
      c.strokeText(nick, 128, 32); c.fillStyle = "#fff"; c.fillText(nick, 128, 32);
    });
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
    sp.scale.set(1.7, 0.42, 1); return sp;
  },
  makePlayer(p) {
    const g = new THREE.Group();
    const color = new THREE.Color(SLOT_COLORS[p.slot % 8]);
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.75, 4, 10), new THREE.MeshStandardMaterial({ color, roughness: 0.8 }));
    body.position.y = 0.95; body.castShadow = true; g.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10), new THREE.MeshStandardMaterial({ color: 0xe0b088, roughness: 0.8 }));
    head.position.y = 1.62; head.castShadow = true; g.add(head);
    const armL = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 0.5, 4, 6), new THREE.MeshStandardMaterial({ color, roughness: 0.8 }));
    armL.position.set(-0.4, 1.1, 0); g.add(armL);
    const armR = armL.clone(); armR.position.x = 0.4; g.add(armR);
    const weapon = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.7), new THREE.MeshStandardMaterial({ color: 0x8a6a48 }));
    weapon.position.set(0.4, 1.1, -0.35); g.add(weapon);
    const name = this.nameSprite(p.nick); name.position.y = 2.2; g.add(name);
    const hpBg = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0x000000, transparent: true, opacity: 0.6, depthWrite: false }));
    hpBg.scale.set(0.9, 0.09, 1); hpBg.position.y = 1.98; g.add(hpBg);
    const hpFill = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0x58d68d, depthWrite: false }));
    hpFill.scale.set(0.9, 0.07, 1); hpFill.position.y = 1.98; g.add(hpFill);
    this.scene.add(g);
    return { g, body, head, armL, armR, weapon, hpFill, rx: p.x, rz: p.z, ry: p.y, yaw: p.yaw, walk: 0 };
  },
  makeEnemy(e) {
    const g = new THREE.Group();
    const big = e.k === 1, col = big ? 0x6e1f1f : 0xa83232;
    const mat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.85 });
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(big ? 0.45 : 0.32, big ? 1.0 : 0.75, 4, 10), mat);
    body.position.y = big ? 1.15 : 0.95; body.castShadow = true; g.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(big ? 0.28 : 0.22, 12, 10), mat);
    head.position.y = big ? 1.95 : 1.62; head.castShadow = true; g.add(head);
    const eyeMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffe9a8, emissiveIntensity: 0.4 });
    for (const sx of [-0.09, 0.09]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), eyeMat);
      eye.position.set(sx, big ? 1.98 : 1.65, -0.19); g.add(eye);
    }
    const paint = new THREE.Mesh(new THREE.TorusGeometry(big ? 0.46 : 0.33, 0.03, 6, 16), new THREE.MeshStandardMaterial({ color: 0xe8e0d0 }));
    paint.rotation.x = Math.PI / 2; paint.position.y = big ? 1.2 : 1.0; g.add(paint);
    const armL = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 0.55, 4, 6), mat);
    armL.position.set(big ? -0.55 : -0.4, big ? 1.3 : 1.1, 0); g.add(armL);
    const armR = armL.clone(); armR.position.x = big ? 0.55 : 0.4; g.add(armR);
    if (big) {
      const club = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.13, 1.1, 8), new THREE.MeshStandardMaterial({ color: 0xd8cfc0 }));
      club.position.set(0.6, 1.3, -0.2); club.rotation.x = 0.6; club.castShadow = true; g.add(club);
    }
    this.scene.add(g);
    return { g, body, armL, armR, eyeMat, rx: e.x, rz: e.z, dir: 0, big };
  },
  makeCritter(cr) {
    const g = new THREE.Group();
    const deer = cr.k === 1;
    const mat = new THREE.MeshStandardMaterial({ color: deer ? 0x9a7a52 : 0xcfc8bd, roughness: 0.9 });
    const body = new THREE.Mesh(new THREE.SphereGeometry(deer ? 0.4 : 0.22, 10, 8), mat);
    body.scale.set(1, 0.85, deer ? 1.5 : 1.2); body.position.y = deer ? 0.55 : 0.2; body.castShadow = true; g.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(deer ? 0.2 : 0.13, 8, 6), mat);
    head.position.set(0, deer ? 0.85 : 0.32, deer ? -0.55 : -0.2); g.add(head);
    for (const sx of [-0.07, 0.07]) {
      const ear = new THREE.Mesh(new THREE.ConeGeometry(0.05, deer ? 0.18 : 0.22, 6), mat);
      ear.position.set(sx * (deer ? 1.5 : 1), deer ? 1.0 : 0.45, deer ? -0.5 : -0.15); g.add(ear);
    }
    if (deer) for (const sx of [-0.08, 0.08]) {
      const ant = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.3, 5), new THREE.MeshStandardMaterial({ color: 0xd8cfc0 }));
      ant.position.set(sx, 1.1, -0.5); ant.rotation.z = sx * 3; g.add(ant);
    }
    this.scene.add(g);
    return { g, rx: cr.x, rz: cr.z, deer };
  },
  makePickup(pk) {
    const s = this.store;
    const colors = { meat: 0xb0503c, hide: 0x8a6a48, bone: 0xe8e0d0, cloth: 0xd8cfc0, resin: 0xd8a030 };
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.16, 0.22),
      new THREE.MeshStandardMaterial({ color: colors[pk.k] || 0xd8cfc0, roughness: 0.8 }));
    mesh.castShadow = true;
    mesh.position.set(pk.x, s.height(pk.x, pk.z) + 0.25, pk.z);
    this.scene.add(mesh);
    return mesh;
  },
  syncEntities(dt, now) {
    const s = this.store, k = 1 - Math.exp(-dt * 12);
    const aliveP = new Set();
    for (const p of s.players) {
      if (p.is_me) continue;
      aliveP.add(p.slot);
      let e = this.players.get(p.slot);
      if (!e) { e = this.makePlayer(p); this.players.set(p.slot, e); }
      if (Math.hypot(p.x - e.rx, p.z - e.rz) > 6) { e.rx = p.x; e.rz = p.z; }
      const moved = Math.hypot(p.x - e.rx, p.z - e.rz);
      e.rx = lerp(e.rx, p.x, k); e.rz = lerp(e.rz, p.z, k); e.ry = lerp(e.ry, p.y, k);
      let dy = p.yaw - e.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); e.yaw += dy * k;
      e.walk += dt * (moved > 0.02 ? 8 : 0);
      const h = s.height(e.rx, e.rz);
      e.g.position.set(e.rx, h + e.ry, e.rz);
      e.g.rotation.set(0, e.yaw, p.dead ? Math.PI / 2 : 0);
      e.body.material.color.set(p.dead ? 0x6b6b6b : SLOT_COLORS[p.slot % 8]);
      e.head.visible = !p.dead;
      const sw = Math.sin(e.walk) * 0.5;
      e.armL.rotation.x = sw; e.armR.rotation.x = -sw;
      e.weapon.visible = !p.dead && p.weapon !== "fists";
      e.weapon.scale.z = p.weapon === "spear" ? 1.8 : (p.weapon === "bow" ? 0.5 : 1);
      const frac = Math.max(0, p.hp) / 100;
      e.hpFill.scale.x = 0.9 * frac; e.hpFill.position.x = -(0.9 * (1 - frac)) / 2;
      e.hpFill.material.color.set(p.hp > 40 ? 0x58d68d : 0xe74c3c);
      e.hpFill.visible = !p.dead;
    }
    for (const [slot, e] of [...this.players]) if (!aliveP.has(slot)) { this.scene.remove(e.g); this.players.delete(slot); }
    const aliveE = new Set();
    for (const en of s.enemies) {
      aliveE.add(en.id);
      let e = this.enemies.get(en.id);
      if (!e) { e = this.makeEnemy(en); this.enemies.set(en.id, e); }
      const dx = en.x - e.rx, dz = en.z - e.rz;
      if (Math.hypot(dx, dz) > 8) { e.rx = en.x; e.rz = en.z; }
      e.rx = lerp(e.rx, en.x, k); e.rz = lerp(e.rz, en.z, k);
      if (Math.hypot(dx, dz) > 0.02) e.dir = Math.atan2(dx, dz);
      const h = s.height(e.rx, e.rz);
      e.g.position.set(e.rx, h, e.rz);
      e.g.rotation.y = e.dir + Math.PI;
      const sw = Math.sin(en.anim) * 0.6;
      e.armL.rotation.x = sw; e.armR.rotation.x = -sw;
      e.body.position.y = (e.big ? 1.15 : 0.95) + Math.abs(Math.sin(en.anim)) * 0.05;
      e.eyeMat.emissiveIntensity = s.time && s.time.night ? 1.8 : 0.3;
    }
    for (const [id, e] of [...this.enemies]) if (!aliveE.has(id)) { this.scene.remove(e.g); this.enemies.delete(id); }
    const aliveR = new Set();
    for (const cr of s.critters) {
      aliveR.add(cr.id);
      let e = this.critters.get(cr.id);
      if (!e) { e = this.makeCritter(cr); this.critters.set(cr.id, e); }
      e.rx = lerp(e.rx, cr.x, k); e.rz = lerp(e.rz, cr.z, k);
      const h = s.height(e.rx, e.rz);
      e.g.position.set(e.rx, h + Math.abs(Math.sin(now * 7 + cr.id)) * 0.12, e.rz);
    }
    for (const [id, e] of [...this.critters]) if (!aliveR.has(id)) { this.scene.remove(e.g); this.critters.delete(id); }
    const alivePk = new Set();
    for (const pk of s.pickups) {
      alivePk.add(pk.id);
      let m = this.pickups.get(pk.id);
      if (!m) { m = this.makePickup(pk); this.pickups.set(pk.id, m); }
      m.rotation.y = now * 1.5 + pk.id;
      m.position.y = s.height(pk.x, pk.z) + 0.25 + Math.sin(now * 3 + pk.id) * 0.06;
    }
    for (const [id, m] of [...this.pickups]) if (!alivePk.has(id)) { this.scene.remove(m); this.pickups.delete(id); }
    const alivePr = new Set();
    for (const pr of s.projectiles) {
      alivePr.add(pr.id);
      let m = this.projMeshes.get(pr.id);
      if (!m) {
        m = pr.k === "arrow"
          ? new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.7, 5), new THREE.MeshStandardMaterial({ color: 0x8a6a48 }))
          : new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), new THREE.MeshStandardMaterial({ color: pr.k === "bomb" ? 0x333333 : 0xd8a030 }));
        this.scene.add(m); this.projMeshes.set(pr.id, m);
      }
      m.position.set(pr.x, pr.y, pr.z);
      if (pr.k === "arrow") m.rotation.x = Math.PI / 2;
    }
    for (const [id, m] of [...this.projMeshes]) if (!alivePr.has(id)) { this.scene.remove(m); this.projMeshes.delete(id); }
    const fpKey = s.firePatches.map(f => f.x + "," + f.z).join("|");
    if (this.lastFpKey !== fpKey) {
      this.lastFpKey = fpKey;
      for (const [, f] of this.fireMeshes) this.scene.remove(f.g);
      this.fireMeshes.clear();
      for (const fp of s.firePatches) {
        const g = new THREE.Group();
        const flame = new THREE.Mesh(new THREE.ConeGeometry(fp.r * 0.6, 1.2, 8), new THREE.MeshBasicMaterial({ color: 0xff7a2c, transparent: true, opacity: 0.7 }));
        flame.position.y = 0.6; g.add(flame);
        const light = new THREE.PointLight(0xff6a2c, 30, 18, 2); light.position.y = 1; g.add(light);
        g.position.set(fp.x, s.height(fp.x, fp.z), fp.z);
        this.scene.add(g);
        this.fireMeshes.set(fp.x + "," + fp.z, { g, flame, light });
      }
    }
    for (const f of this.fireMeshes.values()) {
      f.flame.scale.y = 1 + Math.sin(now * 12 + f.g.position.x) * 0.25;
      f.light.intensity = 28 + Math.random() * 8;
    }
  },

  buildViewmodel() {
    this.view = new THREE.Group();
    this.camera.add(this.view);
    const skin = new THREE.MeshStandardMaterial({ color: 0xe0b088, roughness: 0.8 });
    const wood = new THREE.MeshStandardMaterial({ color: 0x8a6a48, roughness: 0.9 });
    const steel = new THREE.MeshStandardMaterial({ color: 0xb8c2cc, roughness: 0.35, metalness: 0.75 });
    const stone = new THREE.MeshStandardMaterial({ color: 0x8a8f96, roughness: 0.9, flatShading: true });
    const mk = () => { const g = new THREE.Group(); this.view.add(g); g.visible = false; return g; };
    const P = this.viewParts;
    P.fists = mk();
    for (const sx of [-0.28, 0.28]) {
      const f = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), skin);
      f.position.set(sx, -0.32, -0.5); P.fists.add(f);
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.4, 8), skin);
      arm.position.set(sx, -0.45, -0.35); arm.rotation.x = 0.7; P.fists.add(arm);
    }
    const axeBuild = (headMat) => {
      const g = mk();
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.75, 8), wood);
      handle.rotation.x = 0.5; handle.position.set(0.3, -0.3, -0.55); g.add(handle);
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.17, 0.06), headMat);
      head.position.set(0.3, -0.02, -0.74); g.add(head);
      const wedge = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.14, 4), headMat);
      wedge.rotation.z = Math.PI / 2; wedge.position.set(0.44, -0.02, -0.74); g.add(wedge);
      return g;
    };
    P.stone_axe = axeBuild(stone);
    P.axe = axeBuild(steel);
    P.club = mk();
    const club = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.09, 0.8, 8), wood);
    club.rotation.x = 0.5; club.position.set(0.3, -0.25, -0.6); P.club.add(club);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), wood);
    knob.position.set(0.3, 0.02, -0.78); P.club.add(knob);
    P.spear = mk();
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 1.7, 8), wood);
    shaft.rotation.x = Math.PI / 2 - 0.25; shaft.position.set(0.28, -0.28, -0.7); P.spear.add(shaft);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.24, 6), steel);
    tip.rotation.x = -Math.PI / 2 + 0.25; tip.position.set(0.28, -0.06, -1.5); P.spear.add(tip);
    const bind = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.012, 6, 10), new THREE.MeshStandardMaterial({ color: 0xb8a878 }));
    bind.position.set(0.28, -0.1, -1.38); bind.rotation.x = Math.PI / 2 - 0.25; P.spear.add(bind);
    P.bow = mk();
    const bowArc = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.025, 8, 20, Math.PI * 1.1), wood);
    bowArc.position.set(0.3, -0.25, -0.6); bowArc.rotation.z = Math.PI * 0.95; P.bow.add(bowArc);
    const string = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.75, 4), new THREE.MeshBasicMaterial({ color: 0xdddddd }));
    string.position.set(0.3, -0.25, -0.6); P.bow.add(string);
    P.bowString = string;
    P.torch = mk();
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.6, 8), wood);
    stick.rotation.x = 0.4; stick.position.set(0.3, -0.3, -0.5); P.torch.add(stick);
    const wrap = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.12, 8), new THREE.MeshStandardMaterial({ color: 0xb8a878 }));
    wrap.position.set(0.3, -0.05, -0.62); P.torch.add(wrap);
    const tflame = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.28, 8), new THREE.MeshBasicMaterial({ color: 0xff9d3c, transparent: true, opacity: 0.95 }));
    tflame.position.set(0.3, 0.1, -0.66); P.torch.add(tflame);
    P.torchFlame = tflame;
    P.fists.visible = true;
  },
  updateViewmodel(now) {
    const me = this.store.me;
    if (!me) return;
    const P = this.viewParts;
    for (const key in P) if (P[key].isGroup) P[key].visible = false;
    const cur = P[me.weapon] || P.fists;
    cur.visible = !me.dead;
    const since = performance.now() - this.input.mySwing;
    const swing = since < 240 ? Math.sin(since / 240 * Math.PI) : 0;
    if (me.weapon === "bow") {
      this.view.rotation.x = -swing * 0.3;
      P.bowString.position.z = -0.6 + swing * 0.25;
    } else {
      this.view.rotation.x = -swing * 1.15;
      this.view.rotation.z = swing * 0.2;
    }
    this.view.position.y = this.bob * 0.6 + Math.sin(this.bobPhase) * 0.008;
    this.view.position.x = Math.sin(this.bobPhase * 0.5) * 0.012;
    if (me.weapon === "torch") {
      P.torchFlame.scale.y = 1 + Math.sin(now * 14) * 0.25;
      this.torchLight.intensity = 18 + Math.sin(now * 12) * 4 + Math.random() * 2;
    } else this.torchLight.intensity = 0;
    this.view.visible = !me.dead;
  },

  buildParticles() {
    const mk = (n, size, blending) => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(n * 3).fill(-999), 3));
      geo.setAttribute("color", new THREE.Float32BufferAttribute(new Float32Array(n * 3), 3));
      const mat = new THREE.PointsMaterial({ size, vertexColors: true, transparent: true, opacity: 0.95, depthWrite: false, blending, sizeAttenuation: true });
      const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; this.scene.add(pts);
      return { pts, geo, n, vel: new Float32Array(n * 3), life: new Float32Array(n), grav: new Float32Array(n), head: 0 };
    };
    this.chips = mk(500, 0.12, THREE.NormalBlending);
    this.glow = mk(500, 0.22, THREE.AdditiveBlending);
    this.fireflies = mk(80, 0.16, THREE.AdditiveBlending);
  },
  spawnBurst(sys, x, y, z, color, n, spread, up, life, grav) {
    const c = this.tmpC.set(color);
    const pos = sys.geo.attributes.position.array, col = sys.geo.attributes.color.array;
    for (let i = 0; i < n; i++) {
      const j = sys.head; sys.head = (sys.head + 1) % sys.n;
      pos[j * 3] = x; pos[j * 3 + 1] = y; pos[j * 3 + 2] = z;
      col[j * 3] = c.r; col[j * 3 + 1] = c.g; col[j * 3 + 2] = c.b;
      sys.vel[j * 3] = (Math.random() - 0.5) * spread;
      sys.vel[j * 3 + 1] = up + Math.random() * up * 0.6;
      sys.vel[j * 3 + 2] = (Math.random() - 0.5) * spread;
      sys.life[j] = life; sys.grav[j] = grav;
    }
    sys.geo.attributes.color.needsUpdate = true;
  },
  updateParticles(sys, dt) {
    const pos = sys.geo.attributes.position.array;
    let dirty = false;
    for (let j = 0; j < sys.n; j++) {
      if (sys.life[j] <= 0) continue;
      sys.life[j] -= dt;
      if (sys.life[j] <= 0) { pos[j * 3 + 1] = -999; dirty = true; continue; }
      sys.vel[j * 3 + 1] -= sys.grav[j] * dt;
      pos[j * 3] += sys.vel[j * 3] * dt;
      pos[j * 3 + 1] += sys.vel[j * 3 + 1] * dt;
      pos[j * 3 + 2] += sys.vel[j * 3 + 2] * dt;
      dirty = true;
    }
    if (dirty) sys.geo.attributes.position.needsUpdate = true;
  },
  buildClouds() {
    const tex = canvasTex(128, 64, (c, w, h) => {
      c.clearRect(0, 0, w, h);
      for (let i = 0; i < 14; i++) {
        const x = 20 + Math.random() * 88, y = 24 + Math.random() * 20, r = 12 + Math.random() * 18;
        const g = c.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, "rgba(255,255,255,.85)"); g.addColorStop(1, "rgba(255,255,255,0)");
        c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
      }
    });
    for (let i = 0; i < 10; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 0.7, depthWrite: false, fog: false }));
      sp.scale.set(50 + Math.random() * 40, 18 + Math.random() * 12, 1);
      sp.position.set((Math.random() - 0.5) * 300, 70 + Math.random() * 25, (Math.random() - 0.5) * 300);
      this.scene.add(sp); this.clouds.push(sp);
    }
  },
  buildBirds() {
    for (let i = 0; i < 5; i++) {
      const g = new THREE.Group();
      const wingMat = new THREE.MeshBasicMaterial({ color: 0x222222, side: THREE.DoubleSide });
      const w1 = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.2), wingMat);
      w1.position.x = -0.4; g.add(w1);
      const w2 = w1.clone(); w2.position.x = 0.4; g.add(w2);
      g.userData = { a: Math.random() * 6.28, r: 30 + Math.random() * 40, h: 35 + Math.random() * 20, sp: 0.2 + Math.random() * 0.2, w1, w2 };
      this.scene.add(g); this.birds.push(g);
    }
  },
  updateBirds(now, dt) {
    const px = this.myR ? this.myR.x : 0, pz = this.myR ? this.myR.z : 0;
    for (const b of this.birds) {
      const u = b.userData;
      u.a += dt * u.sp;
      b.position.set(px + Math.cos(u.a) * u.r, u.h + Math.sin(now * 0.5 + u.r) * 2, pz + Math.sin(u.a) * u.r);
      b.rotation.y = -u.a;
      const flap = Math.sin(now * 8 + u.r) * 0.6;
      u.w1.rotation.y = flap; u.w2.rotation.y = -flap;
      b.visible = this.dayF > 0.3;
    }
  },

  updatePrediction(dt) {
    const s = this.store, me = s.me;
    if (!me) { this.myR = null; return; }
    if (!this.myR) { this.myR = { x: me.x, z: me.z }; this.myY = me.y; this.myVy = 0; this.vx = 0; this.vz = 0; }
    if (s.status !== "playing" || me.dead) { this.myR.x = me.x; this.myR.z = me.z; this.myY = me.y; return; }
    const mv = this.input.getMove();
    const moving = Math.hypot(mv.x, mv.y) > 0.01;
    if (me.stamina <= 0) this.localExhausted = true;
    else if (me.stamina >= 20) this.localExhausted = false;
    const crouch = this.input.isCrouch();
    const sprint = this.input.isSprint() && moving && !this.localExhausted && me.stamina > 0 && !crouch;
    const spd = crouch ? s.cfg.crouch : (sprint ? s.cfg.sprint : s.cfg.walk);
    const cy = Math.cos(this.input.yaw), sy = Math.sin(this.input.yaw);
    const tx = (mv.x * cy - mv.y * sy) * spd;
    const tz = (-mv.x * sy - mv.y * cy) * spd;
    const k = Math.min(1, s.cfg.accel * dt);
    this.vx += (tx - this.vx) * k; this.vz += (tz - this.vz) * k;
    if (Math.abs(this.vx) > 0.01 || Math.abs(this.vz) > 0.01) {
      const [nx, nz] = s.moveEntity(this.myR.x, this.myR.z, s.cfg.pr, this.vx * dt, this.vz * dt);
      this.myR.x = nx; this.myR.z = nz;
      this.bobPhase += dt * spd * 1.6;
      this.stepT -= dt;
      if (this.stepT <= 0 && this.myY <= 0.01) { this.sounds.play("step"); this.stepT = sprint ? 0.3 : (crouch ? 0.6 : 0.42); }
    }
    this.myVy -= s.cfg.gravity * dt;
    this.myY += this.myVy * dt;
    if (this.myY <= 0) {
      if (this.myVy < -7) { this.landDip = 0.12; this.sounds.play("land"); this.spawnBurst(this.chips, this.myR.x, s.height(this.myR.x, this.myR.z) + 0.1, this.myR.z, 0x8a7a5a, 8, 1.5, 0.8, 0.4, 4); }
      this.myY = 0; this.myVy = 0;
    }
    const err = Math.hypot(me.x - this.myR.x, me.z - this.myR.z);
    if (err > 3) { this.myR.x = me.x; this.myR.z = me.z; this.vx = 0; this.vz = 0; }
    else {
      const pull = Math.min(1, dt * 8);
      this.myR.x += (me.x - this.myR.x) * pull; this.myR.z += (me.z - this.myR.z) * pull;
    }
    if (Math.abs(me.y - this.myY) > 1.5) { this.myY = me.y; this.myVy = 0; }
    this.bob = moving && this.myY <= 0.01 ? Math.sin(this.bobPhase * 2) * (sprint ? 0.055 : 0.04) : this.bob * 0.9;
    this.landDip *= Math.pow(0.001, dt);
    const targetFov = sprint ? 80 : (crouch ? 66 : 72);
    this.fov = lerp(this.fov, targetFov, Math.min(1, dt * 6));
    if (Math.abs(this.camera.fov - this.fov) > 0.05) { this.camera.fov = this.fov; this.camera.updateProjectionMatrix(); }
  },
  sunDir() {
    const tm = this.store.time, D = this.store.cfg.day_len;
    if (tm.night) return new THREE.Vector3(-0.4, 0.6, -0.5).normalize();
    const phase = tm.t / D;
    const elev = Math.sin(phase * Math.PI) * 1.15;
    const az = phase * Math.PI;
    return new THREE.Vector3(Math.cos(az) * Math.cos(elev), Math.sin(elev), Math.sin(az) * Math.cos(elev)).normalize();
  },
  updateDayNight() {
    const s = this.store, tm = s.time, D = s.cfg.day_len;
    let dayF;
    if (tm.t < 8) dayF = tm.t / 8;
    else if (tm.t < D - 14) dayF = 1;
    else if (tm.t < D) dayF = 1 - (tm.t - (D - 14)) / 14;
    else dayF = 0;
    dayF = clamp(dayF, 0, 1);
    this.dayF = dayF;
    const dir = this.sunDir();
    const px = this.myR ? this.myR.x : 0, pz = this.myR ? this.myR.z : 0;
    const ph = s.height(px, pz);
    this.sun.position.set(px + dir.x * 100, ph + dir.y * 100, pz + dir.z * 100);
    this.sun.target.position.set(px, ph, pz);
    this.sun.intensity = 0.25 + 2.9 * dayF;
    const lowSun = tm.night ? 0 : clamp(1 - Math.sin((tm.t / D) * Math.PI) * 1.4, 0, 1);
    this.sun.color.copy(new THREE.Color(0xfff2d8)).lerp(new THREE.Color(0xff9a50), lowSun * dayF).lerp(new THREE.Color(0x8fa8d8), 1 - dayF);
    this.hemi.intensity = 0.08 + 0.55 * dayF;
    this.scene.fog.color.copy(new THREE.Color(0xa9c9e6)).lerp(new THREE.Color(0xffb070), lowSun * dayF * 0.5).lerp(new THREE.Color(0x070b16), 1 - dayF);
    this.scene.fog.density = 0.018 - 0.008 * dayF;
    this.skyU.uTop.value.copy(new THREE.Color(0x2f6fb0)).lerp(new THREE.Color(0x05070f), 1 - dayF);
    this.skyU.uHorizon.value.copy(new THREE.Color(0xbfd8ea)).lerp(new THREE.Color(0xff9a50), lowSun * dayF * 0.6).lerp(new THREE.Color(0x0a0e1a), 1 - dayF);
    this.skyU.uSunDir.value.copy(dir);
    this.skyU.uSunColor.value.copy(new THREE.Color(0xfff0c8)).lerp(new THREE.Color(0xff8a40), lowSun).lerp(new THREE.Color(0xcfd8f0), 1 - dayF);
    this.skyU.uNight.value = 1 - dayF;
    this.waterU.uSun.value.copy(dir);
    this.flash.intensity = this.flashOn ? 65 : 0;
    for (const c of this.clouds) c.material.opacity = 0.65 * dayF + 0.04;
    this.sounds.setNight(1 - dayF);
  },

  addShake(v) { this.shake = Math.min(0.5, this.shake + v); },
  spawnFx() {
    const s = this.store;
    if (s.fxRecv === this.lastFxRecv) return;
    this.lastFxRecv = s.fxRecv;
    for (const f of s.fx) {
      if (f.age > 0.15) continue;
      const y = s.height(f.x, f.z) + 1.0;
      const nearMe = this.myR && Math.hypot(f.x - this.myR.x, f.z - this.myR.z) < 5;
      if (f.k === 0) { this.spawnBurst(this.glow, f.x, y, f.z, 0xff5a46, 10, 2, 1.5, 0.4, 3); if (nearMe) { this.ui.hitmarker(); this.addShake(0.05); } }
      else if (f.k === 1) this.spawnBurst(this.chips, f.x, y, f.z, 0x8b6946, 12, 2.5, 2, 0.6, 6);
      else if (f.k === 2) this.spawnBurst(this.chips, f.x, y, f.z, 0x969ea8, 12, 2.5, 2, 0.6, 6);
      else if (f.k === 3) this.spawnBurst(this.chips, f.x, y, f.z, 0xe05252, 8, 2, 2, 0.5, 5);
      else if (f.k === 4) this.spawnBurst(this.chips, f.x, y - 0.5, f.z, 0xd2be8c, 16, 3, 1.5, 0.6, 5);
      else if (f.k === 5) this.spawnBurst(this.glow, f.x, y, f.z, 0xffffff, 8, 0.6, 1.5, 0.8, -0.5);
      else if (f.k === 6) this.spawnBurst(this.chips, f.x, y, f.z, 0x7a1414, 16, 3, 2, 0.7, 6);
      else if (f.k === 7) this.spawnBurst(this.glow, f.x, y, f.z, 0x6ee68c, 10, 0.8, 1.5, 0.7, -0.5);
      else if (f.k === 8) this.spawnBurst(this.glow, f.x, y - 0.5, f.z, 0xffe678, 8, 1, 1.5, 0.5, 1);
      else if (f.k === 9) this.spawnBurst(this.chips, f.x, y, f.z, 0xb49664, 12, 2.5, 2, 0.6, 6);
      else if (f.k === 10) this.spawnBurst(this.chips, f.x, y - 0.8, f.z, 0x8a7a5a, 10, 2, 1, 0.5, 5);
      else if (f.k === 11) { this.spawnBurst(this.glow, f.x, y, f.z, 0xff7a2c, 24, 4, 3, 0.8, 2); this.addShake(0.1); }
      else if (f.k === 12) { this.spawnBurst(this.glow, f.x, y, f.z, 0xffd166, 30, 6, 4, 0.7, 3); this.spawnBurst(this.chips, f.x, y, f.z, 0x555555, 20, 5, 3, 0.8, 6); this.addShake(0.25); this.sounds.play("explode"); }
    }
  },
  updateFireflies(now) {
    const ff = this.fireflies;
    const pos = ff.geo.attributes.position.array, col = ff.geo.attributes.color.array;
    const night = 1 - this.dayF;
    const px = this.myR ? this.myR.x : 0, pz = this.myR ? this.myR.z : 0;
    for (let j = 0; j < ff.n; j++) {
      if (night < 0.5) { pos[j * 3 + 1] = -999; continue; }
      const bx = px + Math.sin(j * 12.9898) * 30, bz = pz + Math.cos(j * 78.233) * 30;
      pos[j * 3] = bx + Math.sin(now * 0.7 + j * 2.1) * 2.5;
      pos[j * 3 + 1] = this.store.height(bx, bz) + 1.2 + Math.sin(now * 0.9 + j) * 0.6;
      pos[j * 3 + 2] = bz + Math.cos(now * 0.8 + j * 1.7) * 2.5;
      const tw = 0.4 + 0.6 * Math.abs(Math.sin(now * 2 + j * 3));
      col[j * 3] = 0.7 * tw; col[j * 3 + 1] = tw; col[j * 3 + 2] = 0.5 * tw;
    }
    ff.geo.attributes.position.needsUpdate = true;
    ff.geo.attributes.color.needsUpdate = true;
  },
  aimDir() {
    const cy = Math.cos(this.input.yaw), sy = Math.sin(this.input.yaw);
    const cp = Math.cos(this.input.pitch), sp = Math.sin(this.input.pitch);
    return new THREE.Vector3(-sy * cp, sp, -cy * cp);
  },
  updatePrompt() {
    const s = this.store, me = s.me;
    if (!me || me.dead || s.status !== "playing") { this.ui.setPrompt(""); this.ring.visible = false; return; }
    const dir = this.aimDir();
    const ex = me.x, ey = s.height(me.x, me.z) + me.y + (me.crouch ? s.cfg.eye_crouch : s.cfg.eye), ez = me.z;
    let best = 1e9, target = null, label = "";
    const consider = (x, z, ty, rr, text) => {
      const d = Math.hypot(x - me.x, z - me.z);
      if (d > s.cfg.interact + Math.max(rr, 0.5)) return;
      const vx = x - ex, vy = ty - ey, vz = z - ez;
      const len = Math.sqrt(vx * vx + vy * vy + vz * vz) || 1;
      if ((vx * dir.x + vy * dir.y + vz * dir.z) / len < 0.35) return;
      if (d < best) { best = d; target = [x, z]; label = text; }
    };
    for (const r of s.resources.values()) {
      if (!r.a) continue;
      const ty = s.height(r.x, r.z) + 1.0;
      consider(r.x, r.z, ty, s.cfg.res_r[r.k], `E — ${s.cfg.res_names[r.k]} (${r.hp}/${s.cfg.res_hp[r.k]})`);
    }
    for (const b of s.buildings.values()) {
      const name = Object.keys(s.cfg.build_kind).find(k => s.cfg.build_kind[k] === b.k);
      if (name === "campfire") consider(b.x, b.z, s.height(b.x, b.z) + 0.5, 0.5, "E — Жарить мясо");
      else if (name === "drying_rack") consider(b.x, b.z, s.height(b.x, b.z) + 0.5, 0.5, "E — Сушить мясо");
      else if (name === "farm") consider(b.x, b.z, s.height(b.x, b.z) + 0.3, 0.5, b.ready ? "E — Собрать ягоды" : "Грядка (растёт…)");
      else if (name === "door") consider(b.x, b.z, s.height(b.x, b.z) + 1.0, 0.5, b.open ? "E — Закрыть ворота" : "E — Открыть ворота");
    }
    this.ui.setPrompt(label);
    if (target) {
      this.ring.visible = true;
      this.ring.position.set(target[0], s.height(target[0], target[1]) + 0.05, target[1]);
    } else this.ring.visible = false;
  },
  getBuildPoint() {
    const s = this.store;
    if (!this.myR) return null;
    const eye = this.camera.position, dir = this.aimDir();
    for (let t = 0.5; t <= s.cfg.build_range + 1; t += 0.2) {
      const x = eye.x + dir.x * t, y = eye.y + dir.y * t, z = eye.z + dir.z * t;
      if (y <= s.height(x, z)) {
        const sx = Math.round(x / 0.25) * 0.25, sz = Math.round(z / 0.25) * 0.25;
        if (Math.hypot(sx - this.myR.x, sz - this.myR.z) <= s.cfg.build_range) return { x: sx, z: sz };
        return null;
      }
    }
    return null;
  },
  setGhost(kind) {
    if (this.ghost) { this.scene.remove(this.ghost); this.ghost.geometry.dispose(); this.ghost = null; }
    this.ghostKind = kind;
    if (!kind) return;
    const geo = (kind === "wall" || kind === "door" || kind === "spike_wall")
      ? new THREE.BoxGeometry(2.0, 2.4, 0.35)
      : new THREE.CylinderGeometry(0.8, 0.8, 0.4, 16);
    this.ghost = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0x58d68d, transparent: true, opacity: 0.4, depthWrite: false }));
    this.scene.add(this.ghost);
  },
  updateGhost() {
    if (!this.ghost || !this.ghostKind) return;
    const pt = this.getBuildPoint();
    if (!pt) { this.ghost.visible = false; return; }
    const s = this.store;
    const rot = ((Math.round(this.input.yaw / (Math.PI / 2)) % 4) + 4) % 4;
    const ok = s.placementValid(this.ghostKind, pt.x, pt.z, rot);
    const h = s.height(pt.x, pt.z);
    const tall = ["wall", "door", "spike_wall"].includes(this.ghostKind);
    this.ghost.visible = true;
    this.ghost.position.set(pt.x, h + (tall ? 1.2 : 0.2), pt.z);
    this.ghost.rotation.y = tall ? rot * Math.PI / 2 : 0;
    this.ghost.material.color.set(ok ? 0x58d68d : 0xe74c3c);
  },
  drawMinimap() {
    const s = this.store, mc = this.mctx;
    if (!this.myR) return;
    const px = this.myR.x, pz = this.myR.z, R = 60;
    const img = mc.createImageData(144, 144);
    for (let j = 0; j < 144; j++) for (let i = 0; i < 144; i++) {
      const x = px + (i / 144 - 0.5) * R * 2, z = pz + (j / 144 - 0.5) * R * 2;
      const y = s.height(x, z);
      const idx = (j * 144 + i) * 4;
      let r, g, b;
      if (y < s.cfg.water_y + 0.3) { r = 29; g = 78; b = 107; }
      else if (y > 3.4) { r = 107; g = 111; b = 117; }
      else { r = 47; g = 107; b = 51; }
      img.data[idx] = r; img.data[idx + 1] = g; img.data[idx + 2] = b; img.data[idx + 3] = 255;
    }
    mc.putImageData(img, 0, 0);
    const k = 144 / (R * 2);
    const toMap = (x, z) => [(x - px) * k + 72, (z - pz) * k + 72];
    mc.fillStyle = "#ff9d3c";
    for (const b of s.buildings.values()) {
      const name = Object.keys(s.cfg.build_kind).find(n => s.cfg.build_kind[n] === b.k);
      if (name === "campfire" || name === "torch_post") {
        const [mx, mz] = toMap(b.x, b.z); mc.beginPath(); mc.arc(mx, mz, 2.4, 0, Math.PI * 2); mc.fill();
      }
    }
    mc.fillStyle = "rgba(255,80,60,.9)";
    for (const en of s.enemies) { const [mx, mz] = toMap(en.x, en.z); mc.beginPath(); mc.arc(mx, mz, 1.8, 0, Math.PI * 2); mc.fill(); }
    for (const p of s.players) {
      mc.fillStyle = p.dead ? "#777" : SLOT_COLORS[p.slot % 8];
      const [mx, mz] = toMap(p.x, p.z);
      mc.beginPath(); mc.arc(mx, mz, p.is_me ? 3.4 : 2.6, 0, Math.PI * 2); mc.fill();
    }
    const a = this.input.yaw;
    mc.strokeStyle = "rgba(255,255,255,.8)"; mc.lineWidth = 1.5;
    mc.beginPath(); mc.moveTo(72, 72);
    mc.lineTo(72 - Math.sin(a - 0.4) * 12, 72 - Math.cos(a - 0.4) * 12);
    mc.moveTo(72, 72);
    mc.lineTo(72 - Math.sin(a + 0.4) * 12, 72 - Math.cos(a + 0.4) * 12);
    mc.stroke();
    if (s.time && s.time.night) { mc.fillStyle = "rgba(5,5,25,.4)"; mc.fillRect(0, 0, 144, 144); }
  },

  frame(t) {
    const dt = Math.min(0.05, Math.max(0.001, (t - this.prev) / 1000));
    this.prev = t;
    const s = this.store, now = t / 1000;
    if (!s.cfg) { this.renderer.render(this.scene, this.camera); return; }
    if (s.terrainChanged) {
      for (const [, m] of this.terrainChunks) { this.scene.remove(m); m.geometry.dispose(); }
      for (const [, m] of this.grassChunks) this.scene.remove(m);
      this.terrainChunks.clear(); this.grassChunks.clear();
      for (const key in this.resInst) this.scene.remove(this.resInst[key]);
      this.resInst = {}; this.resPrevAlive.clear();
      for (const [, bg] of this.buildGroups) this.scene.remove(bg.g);
      this.buildGroups.clear();
      for (const [, e] of this.players) this.scene.remove(e.g);
      for (const [, e] of this.enemies) this.scene.remove(e.g);
      for (const [, e] of this.critters) this.scene.remove(e.g);
      for (const [, m] of this.pickups) this.scene.remove(m);
      for (const [, m] of this.projMeshes) this.scene.remove(m);
      for (const [, f] of this.fireMeshes) this.scene.remove(f.g);
      this.players.clear(); this.enemies.clear(); this.critters.clear();
      this.pickups.clear(); this.projMeshes.clear(); this.fireMeshes.clear();
      if (this.wreckGroup) { this.scene.remove(this.wreckGroup); this.wreckGroup = null; }
      this.myR = null; this.lastResRev = -1; this.lastBldRev = -1; this.lastFpKey = "";
      s.terrainChanged = false;
    }
    this.streamTerrain();
    if (this.lastResRev !== s.resRev) { this.lastResRev = s.resRev; this.rebuildResources(); }
    this.buildWreck();
    this.updatePrediction(dt);
    const px = this.myR ? this.myR.x : 0, pz = this.myR ? this.myR.z : 0;
    const me = s.me;
    const eye = me && me.crouch ? s.cfg.eye_crouch : s.cfg.eye;
    this.shake *= Math.pow(0.001, dt);
    const shx = (Math.random() - 0.5) * this.shake, shy = (Math.random() - 0.5) * this.shake;
    this.camera.position.set(px, s.height(px, pz) + eye + this.myY + this.bob - this.landDip, pz);
    this.camera.rotation.y = this.input.yaw + shx;
    this.camera.rotation.x = this.input.pitch + shy;
    this.sky.position.copy(this.camera.position);
    this.updateDayNight();
    this.waterU.uTime.value = now;
    if (this.grassShader) this.grassShader.uniforms.uTime.value = now;
    for (const c of this.clouds) { c.position.x += dt * 1.5; if (c.position.x > (this.myR ? this.myR.x : 0) + 160) c.position.x -= 320; }
    this.syncBuildings(now);
    this.syncEntities(dt, now);
    this.updateViewmodel(now);
    this.spawnFx();
    this.updateFalling(dt);
    this.updateBirds(now, dt);
    this.updateFireflies(now);
    this.updateParticles(this.chips, dt);
    this.updateParticles(this.glow, dt);
    this.updatePrompt();
    this.updateGhost();
    this.miniT -= dt;
    if (this.miniT <= 0) { this.miniT = 0.5; this.drawMinimap(); }
    this.renderer.render(this.scene, this.camera);
  },
};