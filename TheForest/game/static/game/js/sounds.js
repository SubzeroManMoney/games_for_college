// Процедурный звук: ветер, шаги, прыжок/приземление, лук, взрывы.
let ctx = null, master = null, windGain = null, windSrc = null;
let muted = localStorage.getItem("forest_mute") === "1";
function ensure() {
  if (!ctx) {
    try {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      master = ctx.createGain(); master.gain.value = 0.5; master.connect(ctx.destination);
    } catch { return false; }
  }
  if (ctx.state === "suspended") ctx.resume();
  return true;
}
function tone(f, { f2 = null, type = "sine", d = 0.15, v = 0.2, delay = 0 } = {}) {
  const t0 = ctx.currentTime + delay;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t0);
  if (f2) o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t0 + d);
  g.gain.setValueAtTime(v, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
  o.connect(g).connect(master); o.start(t0); o.stop(t0 + d + 0.02);
}
function noise({ d = 0.1, v = 0.2, fc = 800, delay = 0 } = {}) {
  const t0 = ctx.currentTime + delay;
  const len = Math.max(1, Math.floor(ctx.sampleRate * d));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource(); src.buffer = buf;
  const f = ctx.createBiquadFilter(); f.type = "bandpass"; f.frequency.value = fc; f.Q.value = 0.8;
  const g = ctx.createGain();
  g.gain.setValueAtTime(v, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
  src.connect(f).connect(g).connect(master); src.start(t0);
}
function startWind() {
  if (windSrc || !ctx) return;
  const len = ctx.sampleRate * 2;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  windSrc = ctx.createBufferSource(); windSrc.buffer = buf; windSrc.loop = true;
  const f = ctx.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = 420;
  windGain = ctx.createGain(); windGain.gain.value = muted ? 0 : 0.035;
  windSrc.connect(f).connect(windGain).connect(master); windSrc.start();
}
export const sounds = {
  unlock() { if (ensure()) startWind(); },
  get muted() { return muted; },
  toggleMute() {
    muted = !muted; localStorage.setItem("forest_mute", muted ? "1" : "0");
    if (windGain) windGain.gain.value = muted ? 0 : 0.035;
    return muted;
  },
  setNight(f) { if (windGain && !muted) windGain.gain.value = 0.03 + 0.03 * f; },
  play(name) {
    if (muted || !ensure()) return;
    switch (name) {
      case "swing": noise({ d: 0.06, v: 0.08, fc: 2500 }); break;
      case "chop": noise({ d: 0.08, v: 0.3, fc: 300 }); tone(90, { type: "triangle", d: 0.09, v: 0.25 }); break;
      case "hit": tone(200, { f2: 80, type: "sawtooth", d: 0.12, v: 0.28 }); break;
      case "hurt": tone(150, { f2: 60, type: "sawtooth", d: 0.25, v: 0.32 }); noise({ d: 0.15, v: 0.18, fc: 500 }); break;
      case "eat": tone(320, { d: 0.07, v: 0.18 }); tone(400, { d: 0.07, v: 0.18, delay: 0.09 }); break;
      case "heal": tone(520, { f2: 780, d: 0.25, v: 0.18 }); break;
      case "build": tone(120, { type: "triangle", d: 0.05, v: 0.28 }); tone(120, { type: "triangle", d: 0.05, v: 0.28, delay: 0.1 }); break;
      case "craft": tone(880, { d: 0.2, v: 0.14 }); tone(1320, { d: 0.25, v: 0.09, delay: 0.05 }); break;
      case "step": noise({ d: 0.05, v: 0.06, fc: 220 }); break;
      case "jump": noise({ d: 0.08, v: 0.1, fc: 600 }); tone(220, { f2: 320, d: 0.1, v: 0.08 }); break;
      case "land": noise({ d: 0.1, v: 0.18, fc: 180 }); break;
      case "bow": noise({ d: 0.08, v: 0.15, fc: 1800 }); tone(400, { f2: 200, d: 0.1, v: 0.1 }); break;
      case "throw": noise({ d: 0.1, v: 0.1, fc: 900 }); break;
      case "explode": noise({ d: 0.5, v: 0.4, fc: 120 }); tone(60, { f2: 30, type: "sawtooth", d: 0.5, v: 0.3 }); break;
      case "fall": noise({ d: 0.4, v: 0.25, fc: 250 }); tone(100, { f2: 50, type: "triangle", d: 0.4, v: 0.2 }); break;
      case "deny": tone(140, { type: "square", d: 0.12, v: 0.12 }); break;
      case "night": tone(55, { f2: 46, type: "sawtooth", d: 1.4, v: 0.22 }); tone(600, { f2: 380, d: 1.0, v: 0.07, delay: 0.3 }); break;
      case "dawn": [523, 659, 784].forEach((f, i) => tone(f, { d: 0.3, v: 0.1, delay: i * 0.12 })); break;
      case "victory": [523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, { d: 0.35, v: 0.12, delay: i * 0.13 })); break;
      case "defeat": [220, 174, 138].forEach((f, i) => tone(f, { type: "sawtooth", d: 0.45, v: 0.14, delay: i * 0.25 })); break;
      case "pop": tone(500, { d: 0.04, v: 0.07 }); break;
    }
  },
};