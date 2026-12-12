// game/static/game/js/ui.js
// DOM layer. Rebuilt only when a cheap signature changes; continuous values
// (bars, clocks, overlays) are written directly every frame they matter.
const $ = (id) => document.getElementById(id);
const svg = (inner) => `<svg viewBox="0 0 24 24">${inner}</svg>`;

export const PERKS_S = [
  { n: 'Травник', d: 'Лечение на 50% быстрее.', s: '<path d="M12 3v18M5 8c4 0 7 3 7 7M19 8c-4 0-7 3-7 7" stroke="#8fd14f" stroke-width="2" fill="none"/>' },
  { n: 'Упрямство', d: 'Ремонт и ворота +9%, пока вы ранены.', s: '<path d="M4 18L12 4l8 14z" stroke="#d99a3c" stroke-width="2" fill="none"/>' },
  { n: 'Тихий шаг', d: 'Перелезание быстрее и без шума.', s: '<path d="M4 16h16M8 16V8l4-4 4 4v8" stroke="#7fa3c9" stroke-width="2" fill="none"/>' },
  { n: 'Рывок', d: '+50% скорости на 3с при старте бега. Усталость 40с.', s: '<path d="M6 20l6-16 6 16M9 14h6" stroke="#c4453f" stroke-width="2" fill="none"/>' },
];
export const PERKS_K = [
  { n: 'Лом', d: 'Паллеты ломаются на 20% быстрее.', s: '<path d="M6 6l12 12M18 6L6 18" stroke="#c4453f" stroke-width="2.5"/>' },
  { n: 'Волок', d: 'Несёте жертву на 12% быстрее.', s: '<path d="M4 18h16M8 18V9l4-5 4 5v9" stroke="#d99a3c" stroke-width="2" fill="none"/>' },
  { n: 'Порча', d: 'Пока цел проклятый тотем, брошенные генераторы гниют вдвое быстрее.', s: '<circle cx="12" cy="12" r="8" stroke="#8a5cc4" stroke-width="2" fill="none"/><path d="M12 8v5l3 2" stroke="#8a5cc4" stroke-width="2"/>' },
  { n: 'Ищейка', d: 'Царапины ярче и живут дольше.', s: '<path d="M5 19c3-6 6-9 14-14M8 19c2-4 5-7 11-11" stroke="#c4453f" stroke-width="2" fill="none"/>' },
];
const ITEM_ART = {
  aptechka: '<rect x="4" y="7" width="16" height="12" rx="2" fill="#8fd14f"/><path d="M12 10v6M9 13h6" stroke="#08110a" stroke-width="2"/>',
  instrumenty: '<rect x="4" y="9" width="16" height="10" rx="1" fill="#d99a3c"/><path d="M8 9V6h8v3" stroke="#d99a3c" stroke-width="2" fill="none"/>',
  fonar: '<rect x="7" y="4" width="6" height="9" rx="1" fill="#7fa3c9"/><path d="M10 13l-4 7h8z" fill="#d99a3c" opacity=".85"/>',
};
const MON_ART = {
  morok: '<path d="M12 3c4 3 6 6 6 10a6 6 0 01-12 0c0-4 2-7 6-10z" stroke="#c4453f" stroke-width="2" fill="none"/>',
  kapkan: '<circle cx="12" cy="12" r="6" stroke="#d99a3c" stroke-width="2" fill="none"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3" stroke="#d99a3c" stroke-width="2"/>',
  kolotun: '<path d="M4 18l5-12 3 6 3-6 5 12z" stroke="#e2703a" stroke-width="2" fill="none"/>',
};
const FACE = '<circle cx="12" cy="9" r="4" fill="#b6ad9d"/><path d="M5 21c1-5 4-7 7-7s6 2 7 7" fill="#b6ad9d"/>';
const FACE_DEAD = '<path d="M8 8l8 8M16 8l-8 8" stroke="#7b7b7b" stroke-width="2"/>';

export const ui = {
  el: {}, sig: '', prepSig: '', lastBuild: 0,
  skillOn: false, skillData: null, skillFlash: 0, skillPressed: false, skillSeq: -1,
  pings: [], _toastT: null,

  init() {
    const ids = ['strip', 'meter', 'blood', 'scLobby', 'scPrep', 'scPick', 'scOver', 'joinBox',
      'roster', 'hostTools', 'diffRow', 'prepClock', 'prepRole', 'prepChoices', 'prepKeys',
      'objective', 'objText', 'objPips', 'objHex', 'objCollapse', 'squad', 'kit', 'action',
      'chanBar', 'chanFill', 'actionText', 'skill', 'skillCv', 'skillTip', 'plate', 'pings',
      'pulse', 'reticle', 'toast', 'log', 'hint', 'devTab', 'devBox', 'devInfo',
      'gradeTerror', 'gradeBlind', 'gradeCaught', 'gradeLocker', 'gradeHit',
      'verdict', 'verdictLine', 'rankLine', 'tally', 'btnRematch', 'btnStart', 'btnPick',
      'pickWho', 'btnSound', 'btnLock', 'rngSens', 'selQuality', 'btnFull', 'inNick', 'inRoom'];
    for (const id of ids) this.el[id] = $(id);
    this.skillCtx = this.el.skillCv.getContext('2d');
  },

  show(name) {
    for (const s of ['scLobby', 'scPrep', 'scPick', 'scOver']) this.el[s].hidden = (s !== name);
    const inTrial = name === null;
    this.el.strip.hidden = !inTrial && name !== 'scPrep';
    this.el.objective.hidden = !inTrial;
    this.el.squad.hidden = !inTrial;
    this.el.kit.hidden = !inTrial;
    this.el.reticle.hidden = !inTrial;
    this.el.blood.hidden = !inTrial;
    this.el.meter.hidden = !inTrial;
    if (!inTrial) {
      this.el.action.hidden = true;
      this.el.skill.hidden = true;
      this.el.plate.hidden = true;
      this.el.hint.hidden = true;
      this.el.pings.innerHTML = '';
      this.el.devTab.hidden = true; this.el.devBox.hidden = true;
      this.overlays({});
    }
  },

  // ── lobby ──
  lobby(snap) {
    const host = snap.host_slot === snap.my_slot;
    const r = this.el.roster;
    r.hidden = false;
    let html = '<h3>НА БОЛОТЕ</h3>';
    for (const p of snap.people) {
      const picked = host && snap.killer_pick === p.slot;
      html += `<div class="who${p.host ? ' host' : ''}"><span>${this.esc(p.nick)}${p.me ? ' · вы' : ''}</span>`
        + `<span class="badge${picked ? ' pick' : ''}">${picked ? 'ВЫБРАН ВАМИ' : (p.host ? 'ХОСТ' : 'СТРАННИК')}</span></div>`;
    }
    r.innerHTML = html;
    this.el.hostTools.hidden = !host;
    this.el.btnStart.disabled = snap.people.length < 2;
    let dh = '';
    for (const [k, v] of Object.entries(snap.difficulties)) {
      dh += `<div class="diff${snap.difficulty === k ? ' on' : ''}" data-diff="${k}"><b>${v.name}</b><span>${v.desc}</span></div>`;
    }
    if (this.el.diffRow.dataset.sig !== snap.difficulty) {
      this.el.diffRow.dataset.sig = snap.difficulty;
      this.el.diffRow.innerHTML = dh;
    }
  },

  // ── preparation ──
  prep(snap, onItem, onMonster) {
    this.el.prepClock.textContent = Math.ceil(snap.prep_left);
    const me = snap.people.find(p => p.me);
    if (!me) return;
    const killer = me.team === 'killer';
    this.el.prepRole.innerHTML = killer
      ? 'Ваше обличье: <b style="color:var(--blood3)">МОНСТР</b>'
      : 'Ваша доля: <b style="color:var(--moon)">СТРАННИК</b>';
    const sig = `${me.team}|${me.item ? me.item.id : ''}|${me.monster}`;
    if (sig !== this.prepSig) {
      this.prepSig = sig;
      const box = this.el.prepChoices;
      box.innerHTML = '';
      if (killer) {
        for (const [k, v] of Object.entries(snap.monsters)) {
          const d = document.createElement('div');
          d.className = 'choice' + (me.monster === k ? ' on' : '');
          d.innerHTML = `<div class="ct">${svg(MON_ART[k])}${v.name}</div><div class="cd">${v.desc}</div>`;
          d.onclick = () => onMonster(k);
          box.appendChild(d);
        }
      } else {
        for (const [k, v] of Object.entries(snap.items)) {
          const d = document.createElement('div');
          d.className = 'choice' + (me.item && me.item.id === k ? ' on' : '');
          d.innerHTML = `<div class="ct">${svg(ITEM_ART[k])}${v.name}<span class="cn">${v.charges}</span></div><div class="cd">${v.desc}</div>`;
          d.onclick = () => onItem(k);
          box.appendChild(d);
        }
      }
      this.el.prepKeys.innerHTML = killer
        ? '<b>Монстр — вид от первого лица</b><br><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> ход · мышь или стрелки — осмотр · <kbd>L</kbd> захват мыши<br>'
          + '<kbd>ЛКМ</kbd> удар · удерж. — выпад · <kbd>SPACE</kbd> тоже удар · <kbd>Q</kbd> сила<br>'
          + '<kbd>E</kbd> поднять / повесить / шкаф / сломать паллету / перелезть<br>'
          + 'Красные кольца — ауры генераторов. Восклицательные метки — шум.'
        : '<b>Странник — вид от третьего лица</b><br><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> ход · <kbd>Shift</kbd> бег · <kbd>Ctrl</kbd> присесть<br>'
          + '<kbd>E</kbd> чинить / лечить / спасать / ворота / паллета / окно / шкаф / сундук / тотем / люк<br>'
          + '<kbd>Q</kbd> снаряд · <kbd>SPACE</kbd> проверка · <kbd>F</kbd> фонарь<br>'
          + 'Долго стоите на месте — вороны выдадут вас монстру.';
    }
  },

  // ── trial HUD ──
  trial(snap, fps) {
    const me = snap.people.find(p => p.me);
    if (!me) return;
    this.el.meter.textContent = `${fps} FPS`;
    this.el.blood.textContent = `${me.bp} · ${me.rank}`;

    const sig = snap.people.map(p => `${p.slot}:${p.hp}:${p.hooked ? 1 : 0}:${p.dead ? 1 : 0}:${p.escaped ? 1 : 0}:${p.carried ? 1 : 0}:${p.locker >= 0 ? 1 : 0}:${p.nick}`).join('|')
      + '#' + (me.item ? me.item.id + Math.round(me.item.charges) : me.monster + Math.round(me.power ? me.power.traps : 0))
      + '#' + snap.gens.map(g => Math.round(g.pct) + (g.done ? 'c' : '') + (g.reg ? 'r' : '')).join(',')
      + '#' + (snap.hexed ? 1 : 0) + (snap.host_slot === snap.my_slot ? 'H' : '') + me.team;

    if (sig !== this.sig) {
      this.sig = sig;
      // squad
      let sh = '';
      for (const p of snap.people.filter(p => p.team === 'survivor')) {
        const cls = p.dead ? 'gone' : p.escaped ? 'free' : p.hooked ? 'hook'
          : p.locker >= 0 ? 'hide' : p.hp === 0 ? 'down' : p.hp === 1 ? 'hurt' : '';
        const st = p.dead ? 'ЗАБРАН' : p.escaped ? (p.way === 'hatch' ? 'ЛЮК' : 'УШЁЛ')
          : p.hooked ? `ХУК ${p.stage + 1}` : p.carried ? 'НЕСУТ' : p.caught ? 'КАПКАН'
          : p.locker >= 0 ? 'В ШКАФУ' : p.hp === 0 ? 'ЛЕЖИТ' : p.hp === 1 ? 'РАНЕН' : 'ЦЕЛ';
        const sc = p.dead ? '' : p.escaped ? 'free' : p.hooked ? 'hook' : p.locker >= 0 ? 'hide' : p.hp === 0 ? 'down' : '';
        sh += `<div class="mate${p.me ? ' me' : ''}"><div class="face ${cls}">${svg(p.dead ? FACE_DEAD : FACE)}</div>`
          + `<div><div class="nm">${this.esc(p.nick)}${p.me ? ' · вы' : ''}</div><div class="st ${sc}">${st}</div></div></div>`;
      }
      this.el.squad.innerHTML = sh;

      // kit
      const killer = me.team === 'killer';
      let kh = '<div class="slot';
      if (killer) {
        const pw = me.power || {};
        kh += '">' + svg(MON_ART[me.monster] || MON_ART.morok) + '<span class="kk">Q</span>';
        if (pw.kind === 'traps') kh += `<div class="bar"><i style="width:${(3 - (pw.traps || 0)) / 3 * 100}%"></i></div>`;
      } else {
        if (me.item.charges <= 0) kh += ' spent';
        kh += '">' + svg(ITEM_ART[me.item.id])
          + `<div class="bar"><i style="width:${me.item.charges / me.item.max * 100}%"></i></div><span class="kk">Q</span>`;
      }
      kh += '</div><div class="perks">';
      for (const p of (killer ? PERKS_K : PERKS_S)) {
        kh += `<div class="perk ${killer ? 'di' : 'sq'}">${svg(p.s)}<span class="tip"><b>${p.n}</b>${p.d}</span></div>`;
      }
      kh += '</div>';
      this.el.kit.innerHTML = kh;

      // objective pips
      this.el.objPips.innerHTML = snap.gens.map(g =>
        `<span class="pip${g.done ? ' done' : (g.reg ? ' reg' : '')}"><i style="opacity:${g.done ? 1 : .22 + g.pct / 160}"></i></span>`).join('');
      this.el.objText.textContent = `ГЕНЕРАТОРЫ ${snap.gens.filter(g => g.done).length}/${snap.need_gens}`;
      this.el.objHex.hidden = !snap.hexed;

      const host = snap.host_slot === snap.my_slot;
      this.el.devTab.hidden = !host;
      if (!host) this.el.devBox.hidden = true;
    }

    this.el.objCollapse.hidden = snap.collapse_left <= 0;
    if (snap.collapse_left > 0) this.el.objCollapse.textContent = `ИСХОД ${Math.ceil(snap.collapse_left)}с`;
    if (!this.el.devBox.hidden) {
      this.el.devInfo.innerHTML = `фаза ${snap.phase} · тик ${snap.tick} · v${snap.version}<br>`
        + `${fps} FPS · людей ${snap.people.length}<br>капканов ${snap.traps.length} · порча ${snap.hexed ? 'да' : 'нет'} · люк ${snap.hatch ? 'да' : 'нет'}`;
    }
  },

  overlays(o) {
    this.el.gradeTerror.style.opacity = o.terror || 0;
    this.el.gradeBlind.style.opacity = o.blind ? .85 : 0;
    this.el.gradeCaught.style.display = o.caught ? 'flex' : 'none';
    this.el.gradeLocker.style.display = o.locker ? 'block' : 'none';
  },

  hitFlash() {
    const el = this.el.gradeHit;
    el.style.transition = 'none'; el.style.opacity = '.85';
    requestAnimationFrame(() => {
      el.style.transition = 'opacity .45s ease-out'; el.style.opacity = '0';
    });
  },

  beat() {
    const p = this.el.pulse;
    p.classList.remove('beat'); void p.offsetWidth; p.classList.add('beat');
  },

  prompt(text, channel, serverNow) {
    if (!text) { this.el.action.hidden = true; return; }
    this.el.action.hidden = false;
    this.el.actionText.textContent = text;
    if (channel) {
      this.el.chanBar.style.display = 'block';
      const k = Math.max(0, Math.min(1, (serverNow - channel.at) / channel.dur));
      this.el.chanFill.style.width = (k * 100) + '%';
    } else this.el.chanBar.style.display = 'none';
  },

  // ── skill ring ──
  skillSync(sk) {
    if (!sk) return;
    if (sk.on && sk.seq !== this.skillSeq) {
      this.skillSeq = sk.seq; this.skillOn = true; this.skillData = sk; this.skillPressed = false;
      this.el.skillTip.textContent = 'SPACE';
    }
    if (!sk.on && this.skillOn) {
      this.skillOn = false;
      this.skillFlash = sk.res === 'fail' ? -1 : 1;
      this.el.skillTip.textContent = sk.res === 'great' ? 'ТОЧНО' : sk.res === 'good' ? 'ЧИСТО' : 'СРЫВ';
      setTimeout(() => { this.skillFlash = 0; this.el.skillTip.textContent = 'SPACE'; }, 450);
    }
  },
  skillDraw(serverNow) {
    const wrap = this.el.skill;
    if (!this.skillOn && !this.skillFlash) { wrap.hidden = true; return; }
    wrap.hidden = false;
    const g = this.skillCtx, W = 360, c = W / 2, R = 140;
    g.clearRect(0, 0, W, W);
    g.save(); g.translate(c, c);
    g.beginPath(); g.arc(0, 0, R + 16, 0, 7); g.fillStyle = 'rgba(6,10,8,.9)'; g.fill();
    g.lineWidth = 3;
    g.strokeStyle = this.skillFlash < 0 ? '#c4453f' : this.skillFlash > 0 ? '#8fd14f'
      : this.skillPressed ? '#d99a3c' : '#3a4b41';
    g.stroke();
    g.strokeStyle = 'rgba(148,162,154,.3)'; g.lineWidth = 2;
    for (let i = 0; i < 36; i++) {
      const a = i / 36 * Math.PI * 2;
      g.beginPath();
      g.moveTo(Math.cos(a) * (R + 5), Math.sin(a) * (R + 5));
      g.lineTo(Math.cos(a) * (R + 11), Math.sin(a) * (R + 11));
      g.stroke();
    }
    const d = this.skillData;
    if (d) {
      g.beginPath(); g.arc(0, 0, R, d.good[0], d.good[1]);
      g.lineWidth = 20; g.strokeStyle = 'rgba(222,214,195,.85)'; g.stroke();
      g.beginPath(); g.arc(0, 0, R, d.great[0], d.great[1]);
      g.lineWidth = 20; g.strokeStyle = '#fff'; g.stroke();
      const ang = Math.max(0, Math.min(Math.PI * 2, (serverNow - d.at) * d.v));
      g.rotate(ang);
      g.beginPath(); g.moveTo(0, 18); g.lineTo(0, -R - 3);
      g.lineWidth = 4; g.strokeStyle = this.skillPressed ? '#d99a3c' : '#f2ede0'; g.stroke();
      g.beginPath(); g.arc(0, 0, 9, 0, 7); g.fillStyle = '#ded6c3'; g.fill();
    }
    g.restore();
  },

  plate(nick, sub, killer, x, y) {
    const p = this.el.plate;
    if (!nick) { p.hidden = true; return; }
    p.hidden = false;
    p.querySelector('b').textContent = nick;
    p.querySelector('i').textContent = sub;
    p.style.borderLeftColor = killer ? 'var(--blood2)' : 'var(--lantern)';
    p.style.left = Math.min(innerWidth - 190, x + 16) + 'px';
    p.style.top = Math.max(8, y - 42) + 'px';
  },

  addPing(x, z) {
    this.pings.push({ x, z, until: performance.now() + 4000 });
    if (this.pings.length > 6) this.pings.shift();
  },
  drawPings(camera, active, v) {
    const host = this.el.pings, now = performance.now();
    this.pings = this.pings.filter(p => p.until > now);
    if (!active || !this.pings.length) { if (host.childNodes.length) host.innerHTML = ''; return; }
    let html = '';
    for (const p of this.pings) {
      v.set(p.x, 1.5, p.z).project(camera);
      let sx = (v.x + 1) / 2 * innerWidth, sy = (1 - v.y) / 2 * innerHeight;
      if (v.z > 1) { sx = innerWidth - sx; sy = innerHeight - sy; }
      sx = Math.max(28, Math.min(innerWidth - 28, sx));
      sy = Math.max(28, Math.min(innerHeight - 28, sy));
      html += `<div class="ping" style="left:${sx}px;top:${sy}px;opacity:${Math.max(.25, (p.until - now) / 4000)}">!</div>`;
    }
    host.innerHTML = html;
  },

  toast(text, tone) {
    const t = this.el.toast;
    t.textContent = text; t.className = tone || ''; t.hidden = false;
    if (this._toastT) clearTimeout(this._toastT);
    this._toastT = setTimeout(() => { t.hidden = true; }, 2600);
  },
  note(text, tone) {
    const d = document.createElement('div');
    d.className = 'note' + (tone ? ' ' + tone : '');
    d.textContent = text;
    this.el.log.appendChild(d);
    while (this.el.log.children.length > 5) this.el.log.removeChild(this.el.log.firstChild);
    setTimeout(() => { if (d.parentNode) d.parentNode.removeChild(d); }, 6000);
  },

  over(snap) {
    const me = snap.people.find(p => p.me);
    const won = (snap.winner === 'killer' && me && me.team === 'killer')
      || (snap.winner === 'survivors' && me && me.team === 'survivor');
    this.el.verdict.textContent = won ? 'ВЫ ВЫШЛИ' : 'БОЛОТО ВЗЯЛО';
    this.el.verdict.style.color = won ? 'var(--witch)' : 'var(--blood3)';
    this.el.verdictLine.textContent = snap.winner === 'killer'
      ? 'Монстр принёс всех в жертву. Болото сыто.'
      : 'Странники ушли за ворота. Болото голодно.';
    this.el.rankLine.textContent = me ? `${me.rank} · ${me.bp} очков крови` : '';
    const s = snap.stats;
    const mm = Math.floor(s.time / 60), ss = Math.floor(s.time % 60);
    const total = snap.people.reduce((a, p) => a + (p.bp || 0), 0);
    this.el.tally.innerHTML = [
      [`${mm}:${String(ss).padStart(2, '0')}`, 'ДЛИЛОСЬ'],
      [`${s.gens}/${s.need}`, 'ГЕНЕРАТОРЫ'],
      [s.hooks, 'ХУКИ'], [s.escapes, 'ПОБЕГИ'],
      [s.taken, 'ЖЕРТВЫ'], [me ? me.bp : 0, 'ВАШИ ОЧКИ'],
      [total, 'ОЧКИ ВСЕХ'], [snap.people.length, 'ЛЮДЕЙ'],
    ].map(([v, l]) => `<div class="cell"><b>${v}</b><span>${l}</span></div>`).join('');
    this.el.btnRematch.hidden = snap.host_slot !== snap.my_slot;
  },

  esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); },
};