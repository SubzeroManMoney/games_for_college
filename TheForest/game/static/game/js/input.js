// Управление FPS: Pointer Lock, прыжок, присед, инерция, надёжный выход из стройки.
const MOVE_KEYS = {
  w: [0, 1], s: [0, -1], a: [-1, 0], d: [1, 0],
  arrowup: [0, 1], arrowdown: [0, -1], arrowleft: [-1, 0], arrowright: [1, 0],
  ц: [0, 1], ы: [0, -1], ф: [-1, 0], в: [1, 0],
};
const WEAPON_KEYS = { "1": "fists", "2": "stone_axe", "3": "axe", "4": "club", "5": "spear", "6": "bow", "7": "torch" };
const SENS = 0.0022;
const clampPitch = (p) => Math.max(-1.5, Math.min(1.5, p));

export const input = {
  net: null, store: null, ui: null, sounds: null, scene: null,
  keys: new Set(),
  yaw: 0, pitch: 0,
  buildKind: null,
  mySwing: 0,
  locked: false,
  joy: { active: false, id: null, x: 0, y: 0 },
  look: { id: null, x: 0, y: 0 },
  touchMode: false,
  lastSig: "", lastSent: 0,

  init(deps) {
    Object.assign(this, deps);
    const canvas = this.scene.canvas;
    window.addEventListener("keydown", (e) => this.onKey(e, true));
    window.addEventListener("keyup", (e) => this.onKey(e, false));
    window.addEventListener("blur", () => this.reset());
    document.addEventListener("visibilitychange", () => { if (document.hidden) this.reset(); });
    document.addEventListener("pointerlockchange", () => {
      this.locked = document.pointerLockElement === canvas;
      this.ui.updateLockHint(this.locked);
      if (!this.locked) this.keys.clear();
    });
    document.addEventListener("mousemove", (e) => {
      if (!this.locked) return;
      this.yaw -= e.movementX * SENS;
      this.pitch = clampPitch(this.pitch - e.movementY * SENS);
      this.throttledPush(30);
    });
    canvas.addEventListener("mousedown", (e) => {
      if (this.touchMode) return;
      this.ui.blurChat();
      this.sounds.unlock();
      if (!this.locked) { this.requestLock(); return; }
      if (e.button === 0) this.attack();
      else if (e.button === 2) { if (this.buildKind) this.setBuild(null); else this.interact(); }
    });
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    canvas.addEventListener("pointerdown", (e) => {
      if (e.pointerType !== "touch") return;
      this.touchMode = true; this.sounds.unlock();
      if (e.clientX > window.innerWidth * 0.45) {
        this.look.id = e.pointerId; this.look.x = e.clientX; this.look.y = e.clientY;
        canvas.setPointerCapture(e.pointerId);
      }
    });
    canvas.addEventListener("pointermove", (e) => {
      if (e.pointerType !== "touch" || e.pointerId !== this.look.id) return;
      this.yaw -= (e.clientX - this.look.x) * SENS * 1.7;
      this.pitch = clampPitch(this.pitch - (e.clientY - this.look.y) * SENS * 1.7);
      this.look.x = e.clientX; this.look.y = e.clientY;
      this.throttledPush(40);
    });
    const endLook = (e) => { if (e.pointerId === this.look.id) this.look.id = null; };
    canvas.addEventListener("pointerup", endLook);
    canvas.addEventListener("pointercancel", endLook);
    const zone = document.getElementById("joyZone");
    const base = document.getElementById("joyBase");
    const knob = document.getElementById("joyKnob");
    const setJoy = (e) => {
      const r = base.getBoundingClientRect();
      let dx = (e.clientX - (r.left + r.width / 2)) / 48;
      let dy = (e.clientY - (r.top + r.height / 2)) / 48;
      const len = Math.hypot(dx, dy);
      if (len > 1) { dx /= len; dy /= len; }
      this.joy.x = dx; this.joy.y = -dy;
      knob.style.transform = `translate(${dx * 34}px, ${dy * 34}px)`;
      this.throttledPush(40);
    };
    zone.addEventListener("pointerdown", (e) => {
      this.touchMode = true; this.sounds.unlock();
      this.joy.active = true; this.joy.id = e.pointerId;
      zone.setPointerCapture(e.pointerId); setJoy(e); e.preventDefault();
    });
    zone.addEventListener("pointermove", (e) => { if (this.joy.active && e.pointerId === this.joy.id) setJoy(e); });
    const endJoy = (e) => {
      if (e.pointerId !== this.joy.id) return;
      this.joy.active = false; this.joy.x = 0; this.joy.y = 0;
      knob.style.transform = ""; this.pushInput();
    };
    zone.addEventListener("pointerup", endJoy);
    zone.addEventListener("pointercancel", endJoy);
    setInterval(() => { if (this.store.status === "playing") this.pushInput(true); }, 90);
  },

  requestLock() {
    if (this.store.status === "playing" && this.store.me && !this.store.me.dead
        && !this.ui.panelOpen() && !this.ui.chatFocused()) {
      this.scene.canvas.requestPointerLock?.();
    }
  },

  onKey(e, down) {
    const tag = (e.target.tagName || "").toLowerCase();
    if (tag === "input" || tag === "textarea") {
      if (down && e.key === "Escape") e.target.blur();
      return;
    }
    if (!this.store.myId) return;
    const k = e.key.toLowerCase();
    if (down && e.key === "Enter") { this.ui.focusChat(); document.exitPointerLock?.(); e.preventDefault(); return; }
    if (MOVE_KEYS[k]) {
      e.preventDefault();
      if (down) this.keys.add(k); else this.keys.delete(k);
      this.pushInput(); return;
    }
    if (k === "shift") { if (down) this.keys.add("shift"); else this.keys.delete("shift"); this.pushInput(); return; }
    if (k === "control" || k === "ctrl") { if (down) this.keys.add("crouch"); else this.keys.delete("crouch"); this.pushInput(); e.preventDefault(); return; }
    if (!down || e.repeat) return;
    if (k === " ") { e.preventDefault(); this.jump(); }
    else if (k === "e" || k === "у") this.interact();
    else if (k === "q" || k === "й") this.eat();
    else if (k === "h" || k === "р") this.heal();
    else if (k === "f" || k === "а") this.toggleFlash();
    else if (k === "g" || k === "п") this.throwItem("molotov");
    else if (k === "v" || k === "м") this.throwItem("bomb");
    else if (k === "b" || k === "и") { if (this.buildKind) this.setBuild(null); else this.ui.toggleBuild(); }
    else if (k === "c" || k === "с") this.ui.toggleCraft();
    else if (WEAPON_KEYS[k]) this.weapon(WEAPON_KEYS[k]);
    else if (k === "escape") this.escape();
  },

  escape() {
    if (this.buildKind) { this.setBuild(null); return; }
    this.ui.escape();
  },

  getMove() {
    if (this.joy.active) return { x: this.joy.x, y: this.joy.y };
    let x = 0, y = 0;
    for (const k of this.keys) { const v = MOVE_KEYS[k]; if (v) { x += v[0]; y += v[1]; } }
    const len = Math.hypot(x, y);
    if (len > 1) { x /= len; y /= len; }
    return { x, y };
  },
  isSprint() { return this.joy.active ? Math.hypot(this.joy.x, this.joy.y) > 0.95 : this.keys.has("shift"); },
  isCrouch() { return this.keys.has("crouch"); },
  throttledPush(ms) { const now = performance.now(); if (now - this.lastSent >= ms) this.pushInput(); },
  pushInput(force = false) {
    if (!this.store.myId || this.store.status !== "playing") return;
    const mv = this.getMove();
    const msg = {
      type: "input",
      mx: Math.round(mv.x * 100) / 100, my: Math.round(mv.y * 100) / 100,
      sprint: this.isSprint(), crouch: this.isCrouch(),
      yaw: Math.round(this.yaw * 1000) / 1000, pitch: Math.round(this.pitch * 1000) / 1000,
    };
    const sig = JSON.stringify(msg);
    const now = performance.now();
    if (!force && sig === this.lastSig && now - this.lastSent < 90) return;
    this.lastSig = sig; this.lastSent = now;
    this.net.send(msg);
  },

  playing() { return this.store.status === "playing" && this.store.me && !this.store.me.dead; },
  canAct() { return this.playing() && (this.locked || this.touchMode); },

  attack() {
    if (!this.canAct()) return;
    if (this.buildKind) {
      const pt = this.scene.getBuildPoint();
      if (pt) { this.net.send({ type: "build", kind: this.buildKind, x: pt.x, z: pt.z }); this.sounds.play("build"); }
      return;
    }
    this.pushInput();
    this.net.send({ type: "attack" });
    this.mySwing = performance.now();
    this.sounds.play(this.store.me && this.store.me.weapon === "bow" ? "bow" : "swing");
  },
  jump() { if (this.canAct()) { this.net.send({ type: "jump" }); this.sounds.play("jump"); } },
  interact() { if (this.canAct()) { this.net.send({ type: "interact" }); this.sounds.play("chop"); } },
  eat() { if (this.playing()) { this.net.send({ type: "eat" }); this.sounds.play("eat"); } },
  heal() { if (this.playing()) { this.net.send({ type: "heal" }); this.sounds.play("heal"); } },
  weapon(w) { if (this.playing()) this.net.send({ type: "weapon", w }); },
  craft(item) { if (this.playing()) { this.net.send({ type: "craft", item }); this.sounds.play("craft"); } },
  throwItem(kind) { if (this.canAct()) { this.net.send({ type: "throw", kind }); this.sounds.play("throw"); } },
  toggleFlash() { if (this.playing()) { const on = this.scene.toggleFlash(); this.ui.setFlash(on); this.sounds.play("pop"); } },
  start() { this.net.send({ type: "start" }); },
  restart() { this.net.send({ type: "restart" }); },
  chat(text) { this.net.send({ type: "chat", text }); },

  setBuild(kind) {
    this.buildKind = kind;
    this.ui.updateBuildHint(kind);
    this.scene.setGhost(kind);
    if (kind) this.requestLock();
  },

  reset() {
    this.keys.clear();
    this.joy.active = false; this.joy.x = 0; this.joy.y = 0;
    if (this.store.myId && this.store.status === "playing") {
      this.net.send({ type: "input", mx: 0, my: 0, sprint: false, crouch: false, yaw: this.yaw, pitch: this.pitch });
    }
  },
};