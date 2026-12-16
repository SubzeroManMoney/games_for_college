// game/static/game/js/preview.js
// Витрина персонажа: лесная диорама, живая анимация, настраиваемая камера
// и цвет основного/контрового света. Фабрика даёт независимые сцены.
const THREE = window.THREE;
import { assets, BLANK_STAGE } from './assets.js';

export function makeStage() {
  return {
    renderer: null, scene: null, camera: null, inst: null,
    raf: 0, running: false, canvas: null, entity: '', tint: '',
    cfg: BLANK_STAGE(), paused: false, drift: 0,
    embers: null, mist: [], shafts: [], key: null, rim: null, fill: null, moon: null,
    _tmp: new THREE.Vector3(),

    mount(canvas) {
      if (!canvas) return;
      this.canvas = canvas;
      if (!this.renderer) this._build(canvas);
      this.running = true;
      this.resize();
      cancelAnimationFrame(this.raf);
      let last = performance.now();
      const tick = now => {
        this.raf = requestAnimationFrame(tick);
        if (!this.running) return;
        const dt = Math.min(.08, (now - last) / 1000); last = now;
        this._atmosphere(dt, now);
        if (this.inst && !this.paused) this.inst.update(dt);
        this.drift += dt * (this.cfg.spin || 0);
        this._place();
        this.renderer.render(this.scene, this.camera);
      };
      this.raf = requestAnimationFrame(tick);
    },

    _build(canvas) {
      this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
      this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
      this.renderer.outputEncoding = THREE.sRGBEncoding;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.04;
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

      this.scene = new THREE.Scene();
      this.scene.background = new THREE.Color(0x060a0c);
      this.scene.fog = new THREE.FogExp2(0x060a0c, .062);
      this.camera = new THREE.PerspectiveCamera(34, 1, .05, 90);
      this.scene.add(this.camera);

      this.scene.add(new THREE.HemisphereLight(0x24384a, 0x080d0a, .5));
      this.moon = new THREE.DirectionalLight(0xa8c0e0, 1.5);
      this.moon.position.set(-7, 12, -9); this.scene.add(this.moon);
      this.key = new THREE.DirectionalLight(0xffdcae, 2.5);
      this.key.position.set(2.6, 4.4, 4.2);
      this.key.castShadow = true;
      this.key.shadow.mapSize.set(1024, 1024);
      const sc = this.key.shadow.camera;
      sc.left = -3; sc.right = 3; sc.top = 4.2; sc.bottom = -.8; sc.near = .5; sc.far = 18;
      this.key.shadow.bias = -.0007; this.key.shadow.normalBias = .02;
      this.scene.add(this.key);
      this.scene.add(this.key.target);
      this.rim = new THREE.DirectionalLight(0xc4453f, 2.4);
      this.rim.position.set(-3.4, 2, -3); this.scene.add(this.rim);
      this.fill = new THREE.DirectionalLight(0x7fa3c9, .8);
      this.fill.position.set(-2, 1.6, 4); this.scene.add(this.fill);

      const soil = document.createElement('canvas'); soil.width = soil.height = 256;
      const sg = soil.getContext('2d');
      sg.fillStyle = '#10160f'; sg.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 5200; i++) {
        sg.fillStyle = `rgba(${8 + Math.random() * 26 | 0},${18 + Math.random() * 30 | 0},${10 + Math.random() * 18 | 0},.6)`;
        sg.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
      }
      const soilTex = new THREE.CanvasTexture(soil);
      soilTex.wrapS = soilTex.wrapT = THREE.RepeatWrapping;
      soilTex.repeat.set(9, 9);
      const ground = new THREE.Mesh(new THREE.CircleGeometry(26, 64),
        new THREE.MeshStandardMaterial({ map: soilTex, color: 0x5d6b52, roughness: 1, metalness: .02 }));
      ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; this.scene.add(ground);

      const bark = new THREE.MeshStandardMaterial({ color: 0x1b1811, roughness: 1 });
      const limb = new THREE.MeshStandardMaterial({ color: 0x241d15, roughness: 1 });
      const canopy = new THREE.MeshStandardMaterial({ color: 0x142016, roughness: 1 });
      const trunkGeo = new THREE.CylinderGeometry(.12, .3, 1, 7);
      const limbGeo = new THREE.CylinderGeometry(.03, .08, 1.5, 5);
      const coneGeo = new THREE.ConeGeometry(1, 2.4, 7);
      let seed = 21;
      const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
      for (let i = 0; i < 46; i++) {
        const a = rnd() * Math.PI * 2;
        const r = 3.4 + rnd() * 17;
        const x = Math.sin(a) * r, z = Math.cos(a) * r;
        if (Math.abs(x) < 1.5 && z > 0 && z < 4) continue;
        const h = 3.6 + rnd() * 5.4;
        const tr = new THREE.Mesh(trunkGeo, bark);
        tr.scale.set(1, h, 1); tr.position.set(x, h / 2, z);
        tr.rotation.z = (rnd() - .5) * .1;
        tr.castShadow = r < 9; tr.receiveShadow = true;
        this.scene.add(tr);
        const cr = new THREE.Mesh(coneGeo, canopy);
        cr.scale.setScalar(.8 + rnd() * .9);
        cr.position.set(x, h * .9, z);
        this.scene.add(cr);
        for (let b = 0; b < 3; b++) {
          const br = new THREE.Mesh(limbGeo, limb);
          br.position.set(x + (rnd() - .5) * .7, h * (.4 + b * .18), z + (rnd() - .5) * .7);
          br.rotation.set((rnd() - .5) * 1.4, rnd() * 3, (rnd() - .5) * 1.4);
          this.scene.add(br);
        }
      }
      const reedMat = new THREE.MeshStandardMaterial({ color: 0x2c3a24, roughness: 1 });
      const reeds = new THREE.InstancedMesh(new THREE.ConeGeometry(.05, .62, 3), reedMat, 420);
      const d = new THREE.Object3D();
      for (let i = 0; i < 420; i++) {
        const a = rnd() * Math.PI * 2, r = 1.4 + rnd() * 14;
        d.position.set(Math.sin(a) * r, .3, Math.cos(a) * r);
        d.rotation.set((rnd() - .5) * .3, rnd() * 3, (rnd() - .5) * .3);
        d.scale.setScalar(.7 + rnd());
        d.updateMatrix(); reeds.setMatrixAt(i, d.matrix);
      }
      reeds.instanceMatrix.needsUpdate = true; reeds.receiveShadow = true;
      this.scene.add(reeds);

      const glow = document.createElement('canvas'); glow.width = glow.height = 64;
      const gg = glow.getContext('2d');
      const rad = gg.createRadialGradient(32, 32, 0, 32, 32, 32);
      rad.addColorStop(0, 'rgba(255,220,170,.9)');
      rad.addColorStop(1, 'rgba(255,220,170,0)');
      gg.fillStyle = rad; gg.fillRect(0, 0, 64, 64);
      const glowTex = new THREE.CanvasTexture(glow);

      const eg = new THREE.BufferGeometry(), ep = [];
      for (let i = 0; i < 150; i++) {
        const a = rnd() * Math.PI * 2, r = 1 + rnd() * 12;
        ep.push(Math.sin(a) * r, .3 + rnd() * 4.4, Math.cos(a) * r);
      }
      eg.setAttribute('position', new THREE.Float32BufferAttribute(ep, 3));
      this.embers = new THREE.Points(eg, new THREE.PointsMaterial({
        map: glowTex, color: 0xffb85c, size: .1, transparent: true, opacity: .75,
        depthWrite: false, blending: THREE.AdditiveBlending }));
      this.scene.add(this.embers);

      const mistTex = (() => {
        const c = document.createElement('canvas'); c.width = c.height = 64;
        const g2 = c.getContext('2d');
        const r2 = g2.createRadialGradient(32, 32, 0, 32, 32, 32);
        r2.addColorStop(0, 'rgba(120,146,170,.4)');
        r2.addColorStop(1, 'rgba(120,146,170,0)');
        g2.fillStyle = r2; g2.fillRect(0, 0, 64, 64);
        return new THREE.CanvasTexture(c);
      })();
      for (let i = 0; i < 5; i++) {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(22, 22),
          new THREE.MeshBasicMaterial({ map: mistTex, transparent: true, opacity: .1,
            depthWrite: false, blending: THREE.AdditiveBlending }));
        m.rotation.x = -Math.PI / 2;
        m.position.set((rnd() - .5) * 14, .3 + i * .22, -2 - i * 3);
        m.userData.sp = .12 + rnd() * .2;
        this.scene.add(m); this.mist.push(m);
      }
      const shaftGeo = new THREE.ConeGeometry(1, 1, 20, 1, true);
      shaftGeo.translate(0, -.5, 0);
      for (let i = 0; i < 3; i++) {
        const s = new THREE.Mesh(shaftGeo, new THREE.MeshBasicMaterial({
          color: 0xbcd2ee, transparent: true, opacity: .045, depthWrite: false,
          blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
        s.position.set(-4 + i * 4.5, 13, -7 - i * 2);
        s.scale.set(2.4, 13, 2.4);
        s.rotation.z = .18 - i * .1;
        this.scene.add(s); this.shafts.push(s);
      }
      this._lights();
    },

    _lights() {
      const c = this.cfg;
      if (this.key) {
        this.key.color.set(c.keyColor || '#ffdcae');
        this.key.intensity = 2.5 * (c.key == null ? 1 : c.key);
      }
      if (this.rim) {
        this.rim.color.set(c.rimColor || '#c4453f');
        this.rim.intensity = 2.4 * (c.rim == null ? 1 : c.rim);
      }
      if (this.fill) this.fill.intensity = .8 * (c.key == null ? 1 : c.key);
      if (this.embers) this.embers.material.color.set(c.keyColor || '#ffb85c');
      for (const s of this.shafts) s.material.color.set(c.rimColor || '#bcd2ee');
    },

    _atmosphere(dt, now) {
      if (this.embers) {
        const p = this.embers.geometry.attributes.position;
        for (let i = 0; i < p.count; i++) {
          let y = p.getY(i) + dt * (.14 + (i % 5) * .04);
          if (y > 5) y = .25;
          p.setY(i, y);
          p.setX(i, p.getX(i) + Math.sin(now / 2600 + i) * dt * .05);
        }
        p.needsUpdate = true;
        this.embers.material.opacity = .6 + Math.sin(now / 1400) * .12;
      }
      for (const m of this.mist) {
        m.position.x += Math.sin(now / 5200 + m.userData.sp) * dt * m.userData.sp;
        m.material.opacity = .08 + Math.sin(now / 3400 + m.userData.sp) * .03;
      }
      for (let i = 0; i < this.shafts.length; i++) {
        this.shafts[i].material.opacity = (.035 + Math.sin(now / 4200 + i) * .014)
          * (this.cfg.rim == null ? 1 : this.cfg.rim);
      }
      if (this.key) this.key.intensity = 2.5 * (this.cfg.key || 0) + Math.sin(now / 3000) * .08;
    },

    resize() {
      if (!this.renderer || !this.canvas) return;
      const r = this.canvas.parentElement.getBoundingClientRect();
      const w = Math.max(60, Math.floor(r.width)), h = Math.max(60, Math.floor(r.height));
      this.renderer.setSize(w, h, false);
      this.canvas.style.width = w + 'px';
      this.canvas.style.height = h + 'px';
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this._place();
    },

    _place() {
      if (!this.camera) return;
      const c = this.cfg;
      const h = this.inst ? (this.inst.root.userData.height || 1.85) : 1.85;
      const aimY = h * c.aim + c.oy;
      const d = c.dist * Math.max(.72, h / 1.85);
      const py = c.pitch * Math.PI / 180;
      const yaw = this.drift;
      this.camera.fov = c.fov;
      this.camera.updateProjectionMatrix();
      this.camera.position.set(
        Math.sin(yaw) * Math.cos(py) * d + c.ox,
        aimY + Math.sin(py) * d,
        Math.cos(yaw) * Math.cos(py) * d + c.oz);
      this.camera.up.set(0, 1, 0);
      this.camera.lookAt(c.ox, aimY, c.oz);
      if (this.key) {
        this.key.target.position.set(c.ox, h * .5, c.oz);
        this.key.target.updateMatrixWorld();
      }
    },

    configure(cfg) {
      this.cfg = Object.assign(BLANK_STAGE(), cfg || {});
      this._lights();
      if (this.inst) {
        this.inst.root.scale.setScalar(this.cfg.scale);
        this.inst.root.position.set(0, 0, 0);
        this.inst.root.rotation.set(0, Math.PI + this.cfg.yaw * Math.PI / 180, 0, 'YXZ');
        this.applyClip();
      }
      this._place();
    },

    applyClip() {
      if (!this.inst) return;
      const name = this.cfg.clip;
      const ok = name && this.inst.soloName(name);
      if (!ok) this.inst.solo('idle_menu');
      this.inst.setLoop(true);
      this.inst.setSpeed(this.cfg.speed);
      this.inst.setPaused(this.paused);
    },

    setPaused(v) {
      this.paused = !!v;
      if (this.inst) this.inst.setPaused(this.paused);
    },

    unmount() {
      this.running = false;
      cancelAnimationFrame(this.raf); this.raf = 0;
      this.clear();
    },

    clear() {
      if (!this.inst) return;
      this.scene.remove(this.inst.root);
      this.inst.root.traverse(n => {
        if (n.isMesh && n.material) (Array.isArray(n.material) ? n.material : [n.material]).forEach(m => m.dispose());
      });
      this.inst = null; this.entity = ''; this.tint = '';
    },

    async show(entity, state, tint) {
      if (!this.renderer) return;
      if (this.entity === entity && this.tint === (tint || '') && this.inst) {
        this.configure(this.cfg);
        return;
      }
      this.clear();
      this.entity = entity; this.tint = tint || '';
      if (assets.manifest && assets.manifest.entities[entity]
        && assets.manifest.entities[entity].model && !assets.protos[entity]) {
        try { await assets.loadEntity(entity); } catch (e) { /* заглушка */ }
      }
      if (this.entity !== entity) return;
      const inst = assets.spawn(entity, { slot: 0, state: 'idle', noCull: true });
      if (tint) assets.tintRig(inst.root, tint);
      this.inst = inst;
      this.scene.add(inst.root);
      inst.setAutoIdle(false);
      inst.root.scale.setScalar(this.cfg.scale);
      inst.root.position.set(0, 0, 0);
      inst.root.rotation.set(0, Math.PI + this.cfg.yaw * Math.PI / 180, 0, 'YXZ');
      this.applyClip();
      this._lights();
      this._place();
    },
  };
}

export const preview = makeStage();