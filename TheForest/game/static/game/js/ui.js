// DOM-UI: экраны, HUD, большой крафт/стройка, чат, тосты, прицел, хитмаркер.
import { SLOT_COLORS } from "./scene.js";
const $ = (id) => document.getElementById(id);
const mmss = (sec) => { sec = Math.max(0, Math.ceil(sec)); return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`; };
const costStr = (cost, icons) => Object.entries(cost).map(([k, n]) => `${n}${icons[k] || k}`).join(" + ");
const clampPct = (v) => Math.max(0, Math.min(100, v));
const WEAPON_ORDER = ["fists", "stone_axe", "axe", "club", "spear", "bow", "torch"];
const WEAPON_ICONS = { fists: "👊", stone_axe: "🪓", axe: "🪓", club: "🏏", spear: "🗡️", bow: "🏹", torch: "🔥" };
const ARMOR_NAMES = { none: "нет", cloth: "тканевая", bone: "костяная" };

export const ui = {
  store: null, input: null, sounds: null, onJoin: null,
  panelsBuilt: false, prevInv: null, cache: {}, icons: {},

  init(deps) {
    Object.assign(this, deps);
    $("joinForm").addEventListener("submit", (e) => { e.preventDefault(); this.sounds.unlock(); this.onJoin($("nickInput").value.trim()); });
    $("nickInput").value = localStorage.getItem("forest_nick") || "";
    $("startBtn").addEventListener("click", () => this.input.start());
    $("restartBtn").addEventListener("click", () => this.input.restart());
    $("eatBtn").addEventListener("click", () => this.input.eat());
    $("healBtn").addEventListener("click", () => this.input.heal());
    $("craftBtn").addEventListener("click", () => this.toggleCraft());
    $("buildBtn").addEventListener("click", () => this.toggleBuild());
    $("flashBtn").addEventListener("click", () => this.input.toggleFlash());
    $("muteBtn").addEventListener("click", () => { $("muteBtn").textContent = this.sounds.toggleMute() ? "🔇" : "🔊"; });
    $("muteBtn").textContent = this.sounds.muted ? "🔇" : "🔊";
    $("helpBtn").addEventListener("click", () => $("helpModal").classList.remove("hidden"));
    document.querySelectorAll(".closeBtn").forEach((b) => b.addEventListener("click", () => $(b.dataset.close).classList.add("hidden")));
    $("chatForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const text = $("chatInput").value.trim();
      if (text) this.input.chat(text);
      $("chatInput").value = ""; $("chatInput").blur();
    });
    const bindMobile = (id, fn) => $(id).addEventListener("pointerdown", (e) => { e.preventDefault(); this.sounds.unlock(); fn(); });
    bindMobile("btnAttack", () => this.input.attack());
    bindMobile("btnInteract", () => this.input.interact());
    bindMobile("btnJump", () => this.input.jump());
    bindMobile("btnEat", () => this.input.eat());
    $("buildHint").addEventListener("click", (e) => { if (e.target.id === "buildCancel") this.input.setBuild(null); });
  },

  buildPanels() {
    const s = this.store;
    if (this.panelsBuilt || !s.cfg) return;
    this.panelsBuilt = true;
    this.icons = {};
    for (const k of s.cfg.item_order) this.icons[k] = (s.cfg.item_names[k] || k).split(" ")[0];
    const bar = $("invBar"); bar.innerHTML = ""; this.chipEls = {};
    for (const k of s.cfg.item_order) {
      const chip = document.createElement("span");
      chip.className = "chip zero"; chip.title = s.cfg.item_names[k];
      chip.textContent = `${this.icons[k]} 0`;
      bar.appendChild(chip); this.chipEls[k] = chip;
    }
    const wb = $("weaponBar"); wb.innerHTML = ""; this.weaponBtns = {};
    WEAPON_ORDER.forEach((wk, i) => {
      const b = document.createElement("button");
      b.className = "wbtn"; b.dataset.w = wk;
      b.innerHTML = `${WEAPON_ICONS[wk]}<i>${i + 1}</i>`;
      b.title = `${wk} · урон ${s.cfg.weapons[wk].dmg}`;
      b.addEventListener("click", () => this.input.weapon(wk));
      wb.appendChild(b); this.weaponBtns[wk] = b;
    });
    const rows = $("craftRows"); rows.innerHTML = ""; this.craftBtns = {};
    for (const key of Object.keys(s.cfg.recipes)) {
      const r = s.cfg.recipes[key];
      const row = document.createElement("div"); row.className = "craftRow";
      const left = document.createElement("div"); left.className = "info";
      const nm = document.createElement("div"); nm.className = "name";
      nm.textContent = `${r.icon} ${r.name}` + (r.needs === "bench" ? " 🛠️" : r.needs === "fire" ? " 🔥" : "");
      const cs = document.createElement("div"); cs.className = "cost";
      cs.textContent = `${costStr(r.cost, this.icons)} · ${r.desc}`;
      left.append(nm, cs);
      const btn = document.createElement("button"); btn.textContent = "Создать";
      btn.addEventListener("click", () => this.input.craft(key));
      row.append(left, btn); rows.appendChild(row);
      this.craftBtns[key] = btn;
    }
    const cards = $("buildCards"); cards.innerHTML = ""; this.buildBtns = {};
    for (const key of Object.keys(s.cfg.buildings)) {
      const bd = s.cfg.buildings[key];
      const card = document.createElement("div"); card.className = "buildCard";
      const left = document.createElement("div"); left.className = "info";
      const nm = document.createElement("div"); nm.className = "name"; nm.textContent = `${bd.icon} ${bd.name}`;
      const cs = document.createElement("div"); cs.className = "cost"; cs.textContent = `${costStr(bd.cost, this.icons)} · ${bd.desc}`;
      left.append(nm, cs);
      const btn = document.createElement("button"); btn.textContent = "Выбрать";
      btn.addEventListener("click", () => { this.input.setBuild(key); this.closePanels(); });
      card.append(left, btn); cards.appendChild(card);
      this.buildBtns[key] = btn;
    }
  },

  setScreen(name) {
    $("joinScreen").classList.toggle("hidden", name !== "join");
    $("lobbyScreen").classList.toggle("hidden", name !== "lobby");
    $("hud").classList.toggle("hidden", name === "join" || name === "lobby");
    $("chat").classList.toggle("hidden", name === "join");
    $("crosshair").classList.toggle("hidden", name !== "game");
    if (name !== "game") {
      $("finishOverlay").classList.add("hidden");
      $("deathOverlay").classList.add("hidden");
      $("lockHint").classList.add("hidden");
      this.setPrompt("");
    }
    if (name === "join" || name === "lobby") this.closePanels();
  },
  showJoin() { this.setScreen("join"); $("connBanner").classList.add("hidden"); },
  joinError(msg) { $("joinError").textContent = msg || ""; },
  setJoinPending(b) { $("joinBtn").disabled = b; $("joinBtn").textContent = b ? "⏳ Подключение…" : "▶ Играть"; },

  onState() {
    const s = this.store;
    if (!s.myId || !s.me) return;
    this.buildPanels();
    if (s.status === "waiting") { this.setScreen("lobby"); this.updateLobby(); return; }
    this.setScreen("game");
    this.updateHud();
    this.updateTeam();
    $("deathOverlay").classList.toggle("hidden", !(s.status === "playing" && s.me.dead));
    if (s.me.dead && s.time) {
      const toDawn = s.time.night ? s.time.left : s.time.left + s.cfg.night_len;
      $("deathTimer").textContent = "через " + mmss(toDawn);
    }
    $("finishOverlay").classList.toggle("hidden", s.status !== "finished");
    if (s.status === "finished") this.updateFinish();
    this.updateLockHint(this.input.locked);
  },

  updateHud() {
    const s = this.store, me = s.me;
    const setBar = (id, numId, val, warnAt) => {
      const pct = clampPct(val);
      $(id).style.width = pct + "%"; $(numId).textContent = Math.round(pct);
      $(id).closest(".bar").classList.toggle("warn", pct < warnAt);
    };
    setBar("barHp", "hpNum", me.hp, 30);
    setBar("barHunger", "hungerNum", me.hunger, 25);
    setBar("barStam", "stamNum", me.stamina, 15);
    const tm = s.time;
    $("dayText").textContent = tm.night ? `🌙 Ночь ${tm.day} · до рассвета ${mmss(tm.left)}` : `☀️ День ${tm.day} · до заката ${mmss(tm.left)}`;
    $("nightCount").textContent = `Ночей: ${tm.nights}/${tm.win}`;
    $("nightFill").style.width = (tm.nights / tm.win * 100) + "%";
    $("armorInfo").textContent = `🛡️ ${ARMOR_NAMES[me.armor] || me.armor}`;
    if (this.prevInv) {
      for (const k of s.cfg.item_order) {
        const d = (me.inv[k] || 0) - (this.prevInv[k] || 0);
        if (d > 0) this.toast(`+${d} ${this.icons[k]} ${s.cfg.item_names[k].split(" ").slice(1).join(" ")}`, "gain");
      }
    }
    this.prevInv = { ...me.inv };
    for (const k of s.cfg.item_order) {
      const n = me.inv[k] || 0;
      this.chipEls[k].textContent = `${this.icons[k]} ${n}`;
      this.chipEls[k].classList.toggle("zero", n === 0);
    }
    const owned = me.owned || ["fists"];
    for (const wk of WEAPON_ORDER) {
      const b = this.weaponBtns[wk];
      b.disabled = !owned.includes(wk) || me.dead;
      b.classList.toggle("active", me.weapon === wk);
    }
    const food = s.cfg.food_order.reduce((a, k) => a + (me.inv[k] || 0), 0);
    $("eatBtn").disabled = me.dead || food === 0 || me.hunger > 95;
    $("healBtn").disabled = me.dead || ((me.inv.bandage || 0) + (me.inv.medkit || 0)) === 0 || me.hp >= 100;
    $("craftBtn").disabled = me.dead;
    $("buildBtn").disabled = me.dead;
    if (this.craftBtns) {
      for (const key of Object.keys(s.cfg.recipes)) {
        const r = s.cfg.recipes[key];
        const have = (key in s.cfg.weapons && owned.includes(key)) ||
                     (key === "cloth_armor" && me.armor !== "none") ||
                     (key === "bone_armor" && me.armor === "bone");
        const afford = Object.entries(r.cost).every(([k, n]) => (me.inv[k] || 0) >= n);
        this.craftBtns[key].disabled = me.dead || have || !afford;
        this.craftBtns[key].textContent = have ? "✓" : "Создать";
      }
      for (const key of Object.keys(s.cfg.buildings)) {
        const bd = s.cfg.buildings[key];
        const afford = Object.entries(bd.cost).every(([k, n]) => (me.inv[k] || 0) >= n);
        this.buildBtns[key].disabled = me.dead || !afford;
      }
    }
  },

  updateLobby() {
    const s = this.store;
    $("lobbyCount").textContent = `Выживших: ${s.players.length}/${s.cfg.max_players}`;
    const sig = s.players.map(p => p.slot + p.nick).join("|") + "#" + s.hostSlot;
    if (this.cache.lobby !== sig) {
      this.cache.lobby = sig;
      const ul = $("lobbyPlayers"); ul.innerHTML = "";
      for (const p of s.players) {
        const li = document.createElement("li");
        const dot = document.createElement("span"); dot.className = "dot"; dot.style.background = SLOT_COLORS[p.slot % 8];
        const name = document.createElement("span"); name.textContent = p.nick + (p.is_me ? " (вы)" : "");
        li.append(dot, name);
        if (p.slot === s.hostSlot) { const c = document.createElement("span"); c.textContent = "👑 хост"; c.style.marginLeft = "auto"; li.appendChild(c); }
        ul.appendChild(li);
      }
    }
    const isHost = s.me.slot === s.hostSlot;
    $("startBtn").classList.toggle("hidden", !isHost);
    $("lobbyWait").classList.toggle("hidden", isHost);
  },

  updateTeam() {
    const s = this.store;
    const sig = s.players.map(p => `${p.slot}:${p.nick}:${Math.round(p.hp)}:${p.dead}`).join("|");
    if (this.cache.team === sig) return;
    this.cache.team = sig;
    const box = $("teamList"); box.innerHTML = "";
    for (const p of s.players) {
      const row = document.createElement("div"); row.className = "teamRow";
      const dot = document.createElement("span"); dot.className = "dot"; dot.style.width = "8px"; dot.style.height = "8px";
      dot.style.background = SLOT_COLORS[p.slot % 8];
      const name = document.createElement("span"); name.className = "tname";
      name.textContent = (p.dead ? "☠ " : "") + p.nick + (p.is_me ? " (вы)" : "");
      const bar = document.createElement("span"); bar.className = "tbar";
      const fill = document.createElement("span"); fill.className = "tfill"; fill.style.display = "block";
      fill.style.width = Math.max(0, p.hp) + "%";
      bar.appendChild(fill); row.append(dot, name, bar); box.appendChild(row);
    }
  },

  updateFinish() {
    const s = this.store;
    const win = s.result === "victory";
    const sig = `${s.result}:${s.stats.kills}:${s.stats.gathered}:${s.stats.built}:${s.time.nights}:${s.hostSlot}:` +
                s.players.map(p => p.nick + p.kills + p.gathered + p.dead).join("|");
    if (this.cache.finish === sig) return;
    this.cache.finish = sig;
    $("finishTitle").textContent = win ? "🏆 Победа! Лагерь выстоял!" : "💀 Лагерь пал…";
    $("finishTitle").style.color = win ? "#8fe09a" : "#ff8a76";
    const stats = $("finishStats"); stats.innerHTML = "";
    for (const text of [`🌙 Ночей: ${s.time.nights}/${s.time.win}`, `⚔️ Убийств: ${s.stats.kills}`,
                        `📦 Собрано: ${s.stats.gathered}`, `🏗️ Построек: ${s.stats.built}`]) {
      const div = document.createElement("div"); div.textContent = text; stats.appendChild(div);
    }
    const tbody = $("finishTable").querySelector("tbody"); tbody.innerHTML = "";
    for (const p of s.players) {
      const tr = document.createElement("tr");
      const td1 = document.createElement("td");
      td1.textContent = (p.dead ? "☠ " : "") + p.nick + (p.is_me ? " (вы)" : "");
      td1.style.color = SLOT_COLORS[p.slot % 8];
      const td2 = document.createElement("td"); td2.textContent = p.kills;
      const td3 = document.createElement("td"); td3.textContent = p.gathered;
      tr.append(td1, td2, td3); tbody.appendChild(tr);
    }
    const isHost = s.me.slot === s.hostSlot;
    $("restartBtn").classList.toggle("hidden", !isHost);
    $("finishWait").classList.toggle("hidden", isHost);
  },

  toast(text, cls = "") {
    const box = $("toasts");
    while (box.children.length >= 5) box.removeChild(box.firstChild);
    const div = document.createElement("div"); div.className = "toast " + cls; div.textContent = text;
    box.appendChild(div); setTimeout(() => div.remove(), 3000);
  },
  addChat(nick, slot, text) {
    const log = $("chatLog");
    const nb = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
    const div = document.createElement("div"); div.className = "msg";
    const n = document.createElement("span"); n.className = "nick"; n.style.color = SLOT_COLORS[slot % 8]; n.textContent = nick + ":";
    const t = document.createElement("span"); t.textContent = text;
    div.append(n, t); log.appendChild(div);
    while (log.children.length > 60) log.removeChild(log.firstChild);
    if (nb) log.scrollTop = log.scrollHeight;
  },
  addSystem(text) {
    const log = $("chatLog");
    const nb = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
    const div = document.createElement("div"); div.className = "sys"; div.textContent = text;
    log.appendChild(div);
    while (log.children.length > 60) log.removeChild(log.firstChild);
    if (nb) log.scrollTop = log.scrollHeight;
  },
  focusChat() { if (!$("chat").classList.contains("hidden")) $("chatInput").focus(); },
  blurChat() { $("chatInput").blur(); },
  chatFocused() { return document.activeElement === $("chatInput"); },
  panelOpen() { return !$("craftPanel").classList.contains("hidden") || !$("buildPanel").classList.contains("hidden"); },
  toggleCraft() { if (this.store.status !== "playing") return; $("buildPanel").classList.add("hidden"); $("craftPanel").classList.toggle("hidden"); document.exitPointerLock?.(); },
  toggleBuild() { if (this.store.status !== "playing") return; $("craftPanel").classList.add("hidden"); $("buildPanel").classList.toggle("hidden"); document.exitPointerLock?.(); },
  closePanels() { $("craftPanel").classList.add("hidden"); $("buildPanel").classList.add("hidden"); },
  escape() {
    if (!$("helpModal").classList.contains("hidden")) { $("helpModal").classList.add("hidden"); return; }
    if (this.panelOpen()) { this.closePanels(); return; }
    this.blurChat();
  },
  updateBuildHint(kind) {
    const el = $("buildHint");
    if (!kind) { el.classList.add("hidden"); el.innerHTML = ""; return; }
    const bd = this.store.cfg.buildings[kind];
    el.innerHTML = "";
    const span = document.createElement("span");
    span.textContent = `${bd.icon} ${bd.name} (${costStr(bd.cost, this.icons)}): ЛКМ — поставить · `;
    const btn = document.createElement("button");
    btn.id = "buildCancel"; btn.textContent = "✕ Выйти (B / ПКМ / Esc)";
    el.append(span, btn);
    el.classList.remove("hidden");
  },
  setPrompt(text) { const el = $("prompt"); el.textContent = text || ""; el.classList.toggle("hidden", !text); },
  updateLockHint(locked) {
    const show = this.store.status === "playing" && this.store.me && !this.store.me.dead
      && !locked && !this.input.touchMode && !this.panelOpen() && !this.chatFocused()
      && $("finishOverlay").classList.contains("hidden");
    $("lockHint").classList.toggle("hidden", !show);
  },
  setFlash(on) { $("flashBtn").classList.toggle("active", on); },
  hitmarker() { const c = $("crosshair"); c.classList.remove("hit"); void c.offsetWidth; c.classList.add("hit"); },
  banner(ok) { $("connBanner").classList.toggle("hidden", ok || !this.store.myId); },
  ping(ms) { $("ping").textContent = Math.round(ms) + " мс"; },
  flashHurt() {
    const v = $("vignette");
    v.classList.remove("hurt"); void v.offsetWidth; v.classList.add("hurt");
    setTimeout(() => v.classList.remove("hurt"), 500);
  },
};