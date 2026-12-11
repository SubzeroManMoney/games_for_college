import { net } from "./net.js";
import { store } from "./store.js";
import { ui } from "./ui.js";
import { input } from "./input.js";
import { scene3d } from "./scene.js";
import { sounds } from "./sounds.js";

async function onJoin(nick) {
  ui.setJoinPending(true); ui.joinError("");
  try {
    const state = await net.join(nick || "Игрок");
    localStorage.setItem("forest_nick", nick || "Игрок");
    store.merge(state);
    ui.onState();
    net.connect(net.pid);
  } catch (e) {
    ui.joinError(e.message || "Не удалось подключиться");
  } finally {
    ui.setJoinPending(false);
  }
}

const handlers = {
  state(m) {
    const prevHp = store.me ? store.me.hp : null;
    const prevNight = store.time ? store.time.night : null;
    const prevStatus = store.status;
    const changed = store.merge(m);
    if (!changed) return;
    ui.onState();
    if (store.me && prevHp !== null && store.me.hp < prevHp - 1) {
      sounds.play("hurt"); ui.flashHurt(); scene3d.addShake(0.12);
    }
    if (store.time && prevNight !== null && store.time.night !== prevNight) sounds.play(store.time.night ? "night" : "dawn");
    if (store.status === "finished" && prevStatus !== "finished") sounds.play(store.result === "victory" ? "victory" : "defeat");
  },
  event(m) {
    if (m.kind === "chat") { ui.addChat(m.nick, m.slot, m.text); sounds.play("pop"); }
    else if (m.kind === "system") ui.addSystem(m.text);
  },
  error(text) { ui.toast(text, "err"); sounds.play("deny"); },
  fatal(text) {
    net.logout(); store.reset();
    ui.prevInv = null; ui.cache = {};
    document.exitPointerLock?.();
    ui.showJoin(); ui.toast(text || "Сессия сброшена", "err");
  },
  conn(ok) { ui.banner(ok); },
  pong(ms) { ui.ping(ms); },
};

async function restore() {
  const pid = localStorage.getItem("forest_pid");
  if (!pid) { ui.showJoin(); return; }
  try {
    const st = await net.fetchState(pid);
    if (!st) { localStorage.removeItem("forest_pid"); ui.showJoin(); return; }
    net.pid = pid;
    store.merge(st);
    ui.onState();
    net.connect(pid);
  } catch {
    ui.showJoin(); ui.joinError("Сервер недоступен — попробуйте позже");
  }
}

ui.init({ store, input, sounds, onJoin });
scene3d.init({ store, input, ui, sounds });
input.init({ net, store, ui, sounds, scene: scene3d });
net.init(handlers);
window.addEventListener("pointerdown", () => sounds.unlock(), { once: true });
restore();