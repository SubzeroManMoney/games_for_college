// game/static/game/js/audio.js
// Everything is synthesised — no asset fetches, no loading state. Sound is ON by
// default; one visible chip mutes the whole bus and reports its state.
const VOICES = {
  skill_warn: [1180, 880, 'sine', .13, .26], skill_ok: [780, 1240, 'sine', .16, .3],
  skill_fail: [300, 96, 'sawtooth', .42, .5], skill_tell: [430, 430, 'sine', .5, .28],
  hit: [156, 48, 'square', .3, .42], down: [200, 28, 'sawtooth', .62, .5],
  cry: [610, 210, 'sawtooth', .4, .34], whiff: [210, 190, 'triangle', .2, .2],
  hook: [410, 190, 'sawtooth', .42, .42], unhook: [580, 820, 'sine', .3, .3],
  lift: [300, 400, 'sine', .3, .3], kick: [124, 58, 'square', .3, .4],
  mend: [500, 720, 'sine', .3, .3], wiggle_free: [700, 940, 'triangle', .4, .4],
  gen_done: [430, 880, 'sine', .5, .42], powered: [280, 1220, 'sine', 1.0, .5],
  gate_open: [580, 920, 'sine', .5, .42], escape: [860, 1180, 'triangle', .55, .42],
  veil_on: [920, 190, 'sine', .5, .3], veil_off: [180, 58, 'sawtooth', .6, .5],
  collapse: [120, 38, 'sawtooth', 1.4, .6], taken: [400, 20, 'sawtooth', 1.2, .5],
  pallet: [220, 88, 'square', .3, .42], stun: [160, 56, 'sawtooth', .6, .5],
  vault: [400, 620, 'triangle', .25, .26], break_start: [180, 120, 'square', .3, .3],
  break: [140, 46, 'square', .5, .5], trap_set: [300, 176, 'square', .25, .3],
  trap_take: [260, 340, 'triangle', .2, .26], trap_hit: [220, 58, 'sawtooth', .5, .5],
  trap_off: [500, 780, 'sine', .3, .3], rush: [90, 230, 'sawtooth', .5, .46],
  locker: [240, 158, 'square', .25, .3], locker_grab: [300, 78, 'sawtooth', .5, .5],
  chest: [520, 900, 'triangle', .4, .36], totem: [300, 110, 'sine', .85, .42],
  hatch: [200, 720, 'sine', .9, .42], crow: [900, 480, 'sawtooth', .25, .3],
  noise: [600, 600, 'sine', .15, .2], trial_begin: [140, 300, 'sine', .9, .4],
};

export const audio = {
  ctx: null, bus: null, muted: false, ready: false,
  _wind: null, _drone: null,

  boot() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.bus = this.ctx.createGain();
    this.bus.gain.value = this.muted ? 0 : 0.85;
    this.bus.connect(this.ctx.destination);

    // marsh wind
    const n = this.ctx.sampleRate * 3;
    const buf = this.ctx.createBuffer(1, n, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[i] = last * 3.2; }
    const src = this.ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 300;
    const g = this.ctx.createGain(); g.gain.value = 0.075;
    src.connect(lp); lp.connect(g); g.connect(this.bus); src.start();
    this._wind = g;

    // low bog drone
    const o = this.ctx.createOscillator(); o.type = 'sine'; o.frequency.value = 47;
    const og = this.ctx.createGain(); og.gain.value = 0.035;
    const lfo = this.ctx.createOscillator(); lfo.frequency.value = 0.07;
    const lg = this.ctx.createGain(); lg.gain.value = 0.022;
    lfo.connect(lg); lg.connect(og.gain);
    o.connect(og); og.connect(this.bus); o.start(); lfo.start();
    this._drone = og;
    this.ready = true;
  },

  setMuted(v) {
    this.muted = v;
    if (this.bus) this.bus.gain.setTargetAtTime(v ? 0 : 0.85, this.ctx.currentTime, 0.05);
  },

  play(name, x, z, me) {
    if (!this.ctx || this.muted) return;
    const v = VOICES[name];
    if (!v) return;
    let vol = 0.32;
    if (x !== undefined && me && me.x !== undefined) {
      vol = Math.max(0, 1 - Math.hypot(x - me.x, z - me.z) / 42) * 0.55;
      if (vol <= 0.005) return;
    }
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = v[2];
    o.frequency.setValueAtTime(v[0], t);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, v[1]), t + v[3]);
    g.gain.setValueAtTime(vol * v[4], t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + v[3] + 0.12);
    o.connect(g); g.connect(this.bus);
    o.start(t); o.stop(t + v[3] + 0.16);
  },

  beat(dist) {
    if (!this.ctx || this.muted) return;
    const vol = Math.max(0, 1 - dist / 32) * 0.5;
    if (vol <= 0.01) return;
    const t = this.ctx.currentTime;
    for (const [dt, f, amp] of [[0, 57, 1], [0.16, 50, 0.62]]) {
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(vol * amp, t + dt);
      g.gain.exponentialRampToValueAtTime(0.0008, t + dt + 0.16);
      o.connect(g); g.connect(this.bus);
      o.start(t + dt); o.stop(t + dt + 0.2);
    }
  },

  tension(v) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this._wind.gain.setTargetAtTime(0.075 + v * 0.075, t, 0.4);
    this._drone.gain.setTargetAtTime(0.035 + v * 0.05, t, 0.4);
  },
};