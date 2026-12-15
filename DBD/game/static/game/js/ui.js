// game/static/game/js/ui.js
const $ = id => document.getElementById(id);
const svg = inner => `<svg viewBox="0 0 24 24">${inner}</svg>`;

export const PERKS_S = [
  { n: 'Травник', d: 'Лечение на 50% быстрее.', s: '<path d="M12 3v18M5 8c4 0 7 3 7 7M19 8c-4 0-7 3-7 7" stroke="#8fd14f" stroke-width="2" fill="none"/>' },
  { n: 'Упрямство', d: 'Ремонт и ворота +9%, пока вы ранены.', s: '<path d="M4 18L12 4l8 14z" stroke="#d99a3c" stroke-width="2" fill="none"/>' },
  { n: 'Тихий шаг', d: 'Перелезание быстрее и без шума.', s: '<path d="M4 16h16M8 16V8l4-4 4 4v8" stroke="#7fa3c9" stroke-width="2" fill="none"/>' },
  { n: 'Рывок', d: '+50% скорости на 3с при старте бега. Усталость 40с.', s: '<path d="M6 20l6-16 6 16M9 14h6" stroke="#c4453f" stroke-width="2" fill="none"/>' },
];
export const PERKS_K = [
  { n: 'Лом', d: 'Паллеты ломаются быстрее.', s: '<path d="M6 6l12 12M18 6L6 18" stroke="#e8635a" stroke-width="2.5"/>' },
  { n: 'Волок', d: 'Несёте жертву на 12% быстрее.', s: '<path d="M4 18h16M8 18V9l4-5 4 5v9" stroke="#f0b95c" stroke-width="2" fill="none"/>' },
  { n: 'Порча', d: 'Пока цел проклятый тотем, брошенные генераторы гниют вдвое быстрее.', s: '<circle cx="12" cy="12" r="8" stroke="#b58cf0" stroke-width="2" fill="none"/><path d="M12 8v5l3 2" stroke="#b58cf0" stroke-width="2"/>' },
  { n: 'Ищейка', d: 'Царапины ярче и живут дольше.', s: '<path d="M5 19c3-6 6-9 14-14M8 19c2-4 5-7 11-11" stroke="#e8635a" stroke-width="2" fill="none"/>' },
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
const HOOK_ART = '<path d="M12 3v9a4 4 0 11-4 4" stroke="#e8635a" stroke-width="2.4" fill="none" stroke-linecap="round"/><circle cx="12" cy="3" r="1.6" fill="#e8635a"/>';
const FACE = '<circle cx="12" cy="9" r="4" fill="#b6ad9d"/><path d="M5 21c1-5 4-7 7-7s6 2 7 7" fill="#b6ad9d"/>';
const FACE_DEAD = '<path d="M8 8l8 8M16 8l-8 8" stroke="#7b7b7b" stroke-width="2"/>';
const ALL_STATES = ['idle', 'walk', 'run', 'crouch', 'crawl', 'attack', 'lunge', 'hit', 'down',
  'death', 'vault', 'interact', 'repair', 'heal', 'carry', 'carried', 'hooked', 'stun', 'power'];

const DEV_GROUPS = [
  ['ОТСЧЁТ', [['prep_skip', 'Пропустить отсчёт'], ['prep_extend', 'Отсчёт +60с']]],
  ['МИР', [
    ['gen', 'Дочинить генератор'], ['repair_all', 'Все генераторы'], ['power', 'Запитать ворота'],
    ['gates_open', 'Открыть ворота'], ['collapse_now', 'Исход через 8с'],
    ['hatch', 'Люк случайно'], ['hatch_here', 'Люк здесь'],
    ['cleanse', 'Снять проклятие'], ['hex_back', 'Вернуть проклятие'],
  ]],
  ['СЕБЯ', [
    ['heal_self', 'Вылечить'], ['down_self', 'Уронить себя'], ['hook_self', 'На хук'],
    ['unhook_self', 'Снять с хука'], ['escape_self', 'Сбежать'], ['charges', 'Полный снаряд'],
    ['cooldowns', 'Сбросить КД'], ['skill', 'Проверка себе'], ['stun', 'Оглушить себя'], ['veil', 'Пелена вкл/выкл'],
  ]],
  ['ДВИЖЕНИЕ', [
    ['noclip', 'NOCLIP', 'toggle'], ['god', 'GOD MODE', 'toggle'], ['reveal', 'ВИДЕТЬ ВСЁ', 'toggle'],
    ['speed_up', 'Скорость +'], ['speed_down', 'Скорость −'], ['speed_reset', 'Скорость 1×'],
    ['tp_gen', 'К генератору'], ['tp_hook', 'К хуку'], ['tp_gate', 'К воротам'],
    ['tp_pallet', 'К паллете'], ['tp_killer', 'К монстру'], ['tp_hatch', 'К люку'],
  ]],
  ['РЕКВИЗИТ', [
    ['pallets_down', 'Уронить все'], ['pallets_up', 'Поднять все'], ['break_all', 'Сломать все'],
    ['traps_here', 'Капкан здесь'], ['clear_traps', 'Убрать капканы'], ['chests_reset', 'Закрыть сундуки'],
  ]],
  ['ЖЁСТКО', [['heal_all', 'Вылечить всех'], ['kill_all', 'Забрать всех', 'hot']]],
];
const VIEW_LABEL = { auto: 'от 1-го лица', third: 'от 3-го лица', free: 'свободная камера' };

function polar(cx, cy, r, deg) {
  const a = (deg - 90) * Math.PI / 180;
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
}
function arcPath(cx, cy, r, from, to) {
  const a0 = ((from % 360) + 360) % 360;
  let span = ((to - from) % 360 + 360) % 360;
  if (span <= .001) span = .001;
  const parts = [];
  const seg = (s, e) => {
    const [x0, y0] = polar(cx, cy, r, s);
    const [x1, y1] = polar(cx, cy, r, e);
    parts.push(`M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 ${(e - s) > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`);
  };
  if (a0 + span <= 360) seg(a0, a0 + span);
  else { seg(a0, 360); seg(0, a0 + span - 360); }
  return parts.join(' ');
}

export const ui = {
  el: {}, sig: '', prepSig: '', mapSig: '',
  skillOn: false, skillData: null, skillFlash: 0, skillPressed: false, skillSeq: -1,
  skillAngle: 0, skillLocal: 0, skillTurns: 2,
  pings: [], _toastT: null, _flashT: null,

  init() {
    const ids = ['btnSound', 'meter', 'blood', 'loadBar', 'lockCue', 'scLobby', 'scPrep', 'scPick',
      'scOver', 'scStudio', 'scSettings', 'scEditor', 'joinBox', 'roster', 'hostTools', 'diffRow',
      'mapLine', 'prepClock', 'prepRole', 'prepChoices', 'prepKeys', 'btnSkipPrep',
      'objective', 'objText', 'objPips', 'objHex', 'objCollapse',
      'squad', 'kit', 'hookPips', 'itemSlot', 'perksSurvivor', 'perksKiller', 'statusRow',
      'action', 'chanBar', 'chanFill', 'actionKey', 'actionText', 'skill', 'skillSvg', 'skTicks',
      'skGood', 'skGreat', 'skNeedle', 'skRing', 'skTurn', 'skillTip', 'plate', 'pings', 'pulse',
      'reticle', 'toast', 'log', 'hint', 'devTab', 'devBox', 'devRead', 'devBody', 'devClose', 'devView',
      'gradeTerror', 'gradeBlind', 'gradeCaught', 'gradeLocker', 'gradeHit', 'gradeFlash', 'gradeBeam',
      'verdict', 'verdictLine', 'rankLine', 'tally', 'btnRematch', 'btnStart', 'btnPick',
      'pickWho', 'inNick', 'inRoom', 'setSound', 'setSens', 'setSensVal', 'setQuality',
      'setLantern', 'setBeam', 'setBeamVal', 'setExposure', 'setExposureVal', 'setVeil', 'setVeilVal',
      'setFull', 'setResume', 'setLeave', 'setStudio', 'setEditor', 'setKeys', 'setNote',
      'paneStatus', 'paneFolders', 'paneManual', 'paneConfig', 'paneTransform',
      'studioReload', 'studioApply', 'studioClose', 'viewTag'];
    for (const id of ids) this.el[id] = $(id);
    let ticks = '';
    for (let i = 0; i < 36; i++) {
      const a = i * 10;
      const [x0, y0] = polar(100, 100, 84, a);
      const [x1, y1] = polar(100, 100, i % 3 === 0 ? 92 : 89, a);
      ticks += `<line x1="${x0.toFixed(2)}" y1="${y0.toFixed(2)}" x2="${x1.toFixed(2)}" y2="${y1.toFixed(2)}"/>`;
    }
    this.el.skTicks.innerHTML = ticks;
    this.el.setKeys.innerHTML =
      '<b>Управление</b><br><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> ход · <kbd>Shift</kbd> бег · <kbd>Ctrl</kbd> присесть<br>'
      + '<kbd>E</kbd> действие · <kbd>Q</kbd> снаряд или сила монстра · <kbd>F</kbd> фонарь<br>'
      + '<kbd>ЛКМ</kbd> удар монстра (удерж. — выпад) · <kbd>SPACE</kbd>/<kbd>ЛКМ</kbd> проверка<br>'
      + '<kbd>V</kbd> вид 1-е/3-е лицо · <kbd>C</kbd> свободная камера (только хост)<br>'
      + 'На отсчёте мышь свободна; когда он закончится — захват включится сам. <kbd>ESC</kbd> — это окно.';
    this.el.devBody.innerHTML = DEV_GROUPS.map(([title, items]) =>
      `<div class="devGroup"><span>${title}</span><div class="devBtns">`
      + items.map(([act, label, kind]) => `<button data-dev="${act}"${kind ? ` data-kind="${kind}"` : ''}>${label}</button>`).join('')
      + '</div></div>').join('');
    this.el.devView.innerHTML = Object.entries(VIEW_LABEL)
      .map(([k, v]) => `<button data-view="${k}">${v}</button>`).join('');
  },

  show(name) {
    for (const s of ['scLobby', 'scPrep', 'scPick', 'scOver', 'scStudio', 'scSettings', 'scEditor']) this.el[s].hidden = (s !== name);
    const inTrial = name === null;
    this.el.btnSound.hidden = !(inTrial || name === 'scPrep' || name === 'scLobby');
    this.el.objective.hidden = !inTrial;
    this.el.squad.hidden = !inTrial;
    this.el.kit.hidden = !inTrial;
    this.el.reticle.hidden = !inTrial;
    this.el.blood.hidden = !inTrial;
    this.el.meter.hidden = !inTrial;
    if (this.el.viewTag) this.el.viewTag.hidden = !inTrial;
    if (!inTrial) {
      this.el.action.hidden = true;
      this.el.skill.hidden = true;
      this.el.plate.hidden = true;
      this.el.hint.hidden = true;
      this.el.lockCue.hidden = true;
      this.el.perksKiller.hidden = true;
      this.el.pings.innerHTML = '';
      this.el.devTab.hidden = true; this.el.devBox.hidden = true;
      this.overlays({});
    }
  },

  loading(label, k) {
    const b = this.el.loadBar;
    if (k == null) { b.hidden = true; return; }
    b.hidden = false;
    b.querySelector('i').style.width = Math.round(k * 100) + '%';
    b.querySelector('span').textContent = label;
  },

  soundState(on) {
    this.el.btnSound.textContent = on ? 'Звук: вкл' : 'Звук: выкл';
    this.el.btnSound.dataset.on = String(on);
    this.el.setSound.textContent = on ? 'вкл' : 'выкл';
    this.el.setSound.dataset.on = String(on);
  },
  lanternState(on) { this.el.setLantern.textContent = on ? 'вкл' : 'выкл'; this.el.setLantern.dataset.on = String(on); },
  lockState(on) {
    document.body.classList.toggle('locked', on);
    this.el.setNote.textContent = on ? 'Мышь захвачена — осмотр активен.' : 'Мышь не захвачена.';
  },
  sensState(v) { this.el.setSensVal.textContent = v.toFixed(2); },
  beamState(v) { this.el.setBeamVal.textContent = v.toFixed(1); },
  exposureState(v) { this.el.setExposureVal.textContent = v.toFixed(2); },
  veilState(v) { this.el.setVeilVal.textContent = v.toFixed(1); },
  cue(on) { this.el.lockCue.hidden = !on; },

  viewState(mode, isHost, killer) {
    if (this.el.viewTag) {
      const show = mode !== 'auto' || !killer;
      this.el.viewTag.hidden = !show;
      this.el.viewTag.textContent = mode === 'free' ? 'СВОБОДНАЯ КАМЕРА · C'
        : mode === 'third' ? 'ВИД ОТ 3-ГО ЛИЦА · V' : '';
    }
    this.el.devView.querySelectorAll('[data-view]').forEach(b => b.classList.toggle('act', b.dataset.view === mode));
    this.el.devView.hidden = !isHost;
  },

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
    const W = snap.world || {};
    const line = `Карта: <b>${this.esc(W.name || 'Болото')}</b> · ${W.size || 100}м · стен ${(W.walls || []).length} · паллет ${(W.pallets || []).length} · моделей ${(W.props || []).length}`;
    if (this.mapSig !== line) { this.mapSig = line; this.el.mapLine.innerHTML = line; }
    this.el.mapLine.hidden = false;
    if (this.el.diffRow.dataset.sig !== snap.difficulty) {
      this.el.diffRow.dataset.sig = snap.difficulty;
      this.el.diffRow.innerHTML = Object.entries(snap.difficulties).map(([k, v]) =>
        `<div class="diff${snap.difficulty === k ? ' on' : ''}" data-diff="${k}"><b>${v.name}</b><span>${v.desc}</span></div>`).join('');
    }
  },

  prep(snap, onItem, onMonster, onSkip) {
    this.el.prepClock.textContent = Math.ceil(snap.prep_left);
    const me = snap.people.find(p => p.me);
    if (!me) return;
    const killer = me.team === 'killer';
    const host = snap.host_slot === snap.my_slot;
    this.el.btnSkipPrep.hidden = !host;
    this.el.btnSkipPrep.onclick = () => onSkip && onSkip();
    this.el.prepRole.innerHTML = killer
      ? 'Ваше обличье: <b style="color:var(--blood3)">МОНСТР</b>'
      : 'Ваша доля: <b style="color:var(--moon)">СТРАННИК</b>';
    const sig = `${me.team}|${me.item ? me.item.id : ''}|${me.monster}|${host}`;
    if (sig === this.prepSig) return;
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
      ? '<b>Монстр — вид от первого лица</b><br><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> ход · <kbd>ЛКМ</kbd> удар (удерж. — выпад)<br>'
        + '<kbd>Q</kbd> сила · <kbd>E</kbd> поднять / повесить / шкаф / сломать паллету / перелезть<br>'
        + 'Пелена: вход 1с, выход 3с, всё это время бить нельзя. Она гнёт пространство за силуэтом.'
      : '<b>Странник — вид от третьего лица</b><br><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> ход · <kbd>Shift</kbd> бег · <kbd>Ctrl</kbd> присесть<br>'
        + '<kbd>E</kbd> чинить / лечить / спасать / ворота / паллета / окно / шкаф / сундук / тотем / люк<br>'
        + '<kbd>Q</kbd> снаряд · <kbd>SPACE</kbd> или <kbd>ЛКМ</kbd> — проверка (два оборота) · <kbd>F</kbd> фонарь';
  },

  trial(snap, fps) {
    const me = snap.people.find(p => p.me);
    if (!me) return;
    this.el.meter.textContent = `${fps} FPS`;
    this.el.blood.textContent = `${me.bp} · ${me.rank}`;
    const killer = me.team === 'killer';
    const sig = snap.people.map(p => `${p.slot}:${p.hp}:${p.hooked ? p.stage : -1}:${p.dead ? 1 : 0}:${p.escaped ? 1 : 0}:${p.carried ? 1 : 0}:${p.locker >= 0 ? 1 : 0}:${p.nick}`).join('|')
      + '#' + (me.item ? me.item.id + Math.round(me.item.charges) : me.monster + Math.round(me.power ? me.power.traps : 0))
      + '#' + snap.gens.map(g => Math.round(g.pct) + (g.done ? 'c' : '') + (g.reg ? 'r' : '') + (g.crew ? 'b' : '')).join(',')
      + '#' + (snap.hexed ? 1 : 0) + (snap.host_slot === snap.my_slot ? 'H' : '') + me.team
      + '#' + snap.stats.taken + '/' + snap.stats.survivors;
    if (sig !== this.sig) {
      this.sig = sig;
      let sh = '';
      for (const p of snap.people.filter(p => p.team === 'survivor')) {
        const cls = p.dead ? 'gone' : p.escaped ? 'free' : p.hooked ? 'hook'
          : p.locker >= 0 ? 'hide' : p.hp === 0 ? 'down' : p.hp === 1 ? 'hurt' : '';
        const st = p.dead ? 'ЗАБРАН' : p.escaped ? (p.way === 'hatch' ? 'ЛЮК' : 'УШЁЛ')
          : p.hooked ? `ХУК ${p.stage + 1}` : p.carried ? 'НЕСУТ' : p.caught ? 'КАПКАН'
          : p.locker >= 0 ? 'В ШКАФУ' : p.hp === 0 ? 'ЛЕЖИТ' : p.hp === 1 ? 'РАНЕН' : 'ЦЕЛ';
        const sc = p.dead ? '' : p.escaped ? 'free' : p.hooked ? 'hook' : p.locker >= 0 ? 'hide' : p.hp === 0 ? 'down' : '';
        const badge = p.hooked ? `<span class="stage">${p.stage + 1}</span>` : '';
        sh += `<div class="mate${p.me ? ' me' : ''}"><div class="face ${cls}">${svg(p.dead ? FACE_DEAD : FACE)}${badge}</div>`
          + `<div><div class="nm">${this.esc(p.nick)}${p.me ? ' · вы' : ''}</div><div class="st ${sc}">${st}</div></div></div>`;
      }
      this.el.squad.innerHTML = sh;
      if (killer) {
        const total = Math.max(1, snap.stats.survivors);
        let hh = '';
        for (let i = 0; i < total; i++) hh += `<span class="hookPip${i < snap.stats.taken ? ' on' : ''}">${svg(HOOK_ART)}</span>`;
        hh += `<span class="hookLabel">ЖЕРТВЫ ${snap.stats.taken}/${total}</span>`;
        this.el.hookPips.innerHTML = hh;
      } else this.el.hookPips.innerHTML = '';
      let ih = '<div class="slot';
      if (killer) {
        const pw = me.power || {};
        ih += '">' + svg(MON_ART[me.monster] || MON_ART.morok) + '<span class="kk">Q</span>';
        if (pw.kind === 'traps') {
          const left = 3 - (pw.traps || 0);
          ih += `<span class="cnt">${left}</span><div class="bar"><i style="width:${left / 3 * 100}%"></i></div>`;
        } else if (pw.kind === 'rush') {
          ih += `<div class="bar"><i style="width:${pw.rush_cd > 0 ? Math.max(0, 100 - pw.rush_cd / 11 * 100) : 100}%"></i></div>`;
        } else {
          const pct = pw.veil === 'off' ? (pw.veil_cd > 0 ? Math.max(0, 100 - pw.veil_cd / 3 * 100) : 100) : 100;
          ih += `<div class="bar"><i style="width:${pct}%"></i></div>`;
        }
      } else {
        if (me.item.charges <= 0) ih += ' spent';
        ih += '">' + svg(ITEM_ART[me.item.id])
          + `<div class="bar"><i style="width:${me.item.charges / me.item.max * 100}%"></i></div><span class="kk">Q</span>`;
      }
      ih += '</div>';
      this.el.itemSlot.innerHTML = ih;
      const mk = (p, dia) => `<div class="perk ${dia ? 'di' : 'sq'}">${svg(p.s)}<span class="tip"><b>${p.n}</b>${p.d}</span></div>`;
      this.el.perksSurvivor.innerHTML = killer ? '' : PERKS_S.map(p => mk(p, false)).join('');
      this.el.perksKiller.innerHTML = killer ? PERKS_K.map(p => mk(p, true)).join('') : '';
      this.el.perksKiller.hidden = !killer;
      this.el.objPips.innerHTML = snap.gens.map(g =>
        `<span class="pip${g.done ? ' done' : (g.reg ? ' reg' : '')}${g.crew && !g.done ? ' busy' : ''}"><i style="opacity:${g.done ? 1 : .22 + g.pct / 160}"></i></span>`).join('');
      this.el.objText.textContent = killer
        ? `ГЕНЕРАТОРЫ ${snap.gens.filter(g => g.done).length}/${snap.need_gens}`
        : `ОСТАЛОСЬ ${Math.max(0, snap.need_gens - snap.gens.filter(g => g.done).length)}`;
      this.el.objHex.hidden = !snap.hexed;
      const host = snap.host_slot === snap.my_slot;
      this.el.devTab.hidden = !host;
      if (!host) this.el.devBox.hidden = true;
    }
    let fx = '';
    if (me.blinded) fx += '<span class="sfx bl">ОСЛЕПЛЁН</span>';
    if (me.caught) fx += '<span class="sfx ca">КАПКАН</span>';
    if (me.stunned) fx += '<span class="sfx bl">ОГЛУШЁН</span>';
    if (me.veil === 'entering') fx += `<span class="sfx ve">ВХОД ${(me.power?.veil_left || 0).toFixed(1)}с</span>`;
    if (me.veil === 'on') fx += '<span class="sfx ve">ПЕЛЕНА</span>';
    if (me.veil === 'exiting') fx += `<span class="sfx ve">ВЫХОД ${(me.power?.veil_left || 0).toFixed(1)}с</span>`;
    if (me.tired > 0) fx += `<span class="sfx ti">УСТАЛОСТЬ ${Math.ceil(me.tired)}с</span>`;
    if (me.carried) fx += `<span class="sfx ca">ВЫРЫВАНИЕ ${Math.round((me.wiggle || 0) / 18 * 100)}%</span>`;
    if (me.hp === 1 && me.mend > 0) fx += `<span class="sfx ti">ЛЕЧЕНИЕ ${Math.round(me.mend / 16 * 100)}%</span>`;
    if (me.noclip) fx += '<span class="sfx nc">NOCLIP</span>';
    if (me.god) fx += '<span class="sfx nc">GOD</span>';
    if (me.speed_mul && me.speed_mul !== 1) fx += `<span class="sfx nc">${me.speed_mul.toFixed(2)}×</span>`;
    if (this.el.statusRow.dataset.sig !== fx) { this.el.statusRow.dataset.sig = fx; this.el.statusRow.innerHTML = fx; }
    this.el.objCollapse.hidden = snap.collapse_left <= 0;
    if (snap.collapse_left > 0) this.el.objCollapse.textContent = `ИСХОД ${Math.ceil(snap.collapse_left)}с`;
    this.devPanel(snap, me, fps);
  },

  devPanel(snap, me, fps) {
    if (this.el.devBox.hidden) return;
    const on = v => v ? '<b class="on">ВКЛ</b>' : '<span class="off">выкл</span>';
    const read = `фаза <b>${snap.phase}</b> · тик ${snap.tick} · v${snap.version} · ${fps} FPS<br>`
      + `noclip ${on(me.noclip)} · god ${on(me.god)} · видеть всё ${on(me.reveal)}<br>`
      + `скорость <b>${(me.speed_mul || 1).toFixed(2)}×</b> · xyz <b>${me.x ?? '—'}, ${me.z ?? '—'}</b><br>`
      + `генераторы <b>${snap.gens.filter(g => g.done).length}/${snap.need_gens}</b> · ворота ${on(snap.powered)}<br>`
      + `паллеты ↑${snap.pallets.filter(p => p.state === 'up').length} ↓${snap.pallets.filter(p => p.state === 'down').length} ✕${snap.pallets.filter(p => p.state === 'gone').length}`
      + ` · модели <b>${(snap.props || []).length}</b> · люк ${on(!!snap.hatch)}`;
    if (this.el.devRead.dataset.sig !== read) { this.el.devRead.dataset.sig = read; this.el.devRead.innerHTML = read; }
    const toggles = { noclip: me.noclip, god: me.god, reveal: me.reveal };
    this.el.devBody.querySelectorAll('[data-kind="toggle"]').forEach(b => b.classList.toggle('act', !!toggles[b.dataset.dev]));
  },

  overlays(o) {
    this.el.gradeTerror.style.opacity = o.terror || 0;
    this.el.gradeBlind.style.opacity = o.blind ? .88 : 0;
    this.el.gradeCaught.style.display = o.caught ? 'flex' : 'none';
    this.el.gradeLocker.style.display = o.locker ? 'block' : 'none';
    this.el.gradeBeam.style.opacity = o.beamGlow || 0;
  },
  flash(el, peak, ms) {
    el.style.transition = 'none'; el.style.opacity = String(peak);
    requestAnimationFrame(() => { el.style.transition = `opacity ${ms}ms ease-out`; el.style.opacity = '0'; });
  },
  hitFlash() { this.flash(this.el.gradeHit, .8, 450); },
  goodFlash() { this.flash(this.el.gradeFlash, .45, 300); },
  beat() { const p = this.el.pulse; p.classList.remove('beat'); void p.offsetWidth; p.classList.add('beat'); },

  prompt(text, channel, serverNow, key) {
    if (!text) { this.el.action.hidden = true; return; }
    this.el.action.hidden = false;
    this.el.actionText.textContent = text;
    const k = this.el.actionKey;
    if (key === 'LMB') { k.className = 'keymouse'; k.textContent = ''; k.hidden = false; }
    else if (key) { k.className = 'keycap'; k.textContent = key; k.hidden = false; }
    else { k.hidden = true; }
    if (channel) {
      this.el.chanBar.style.display = 'block';
      const p = Math.max(0, Math.min(1, (serverNow - channel.at) / channel.dur));
      this.el.chanFill.style.width = (p * 100) + '%';
    } else this.el.chanBar.style.display = 'none';
  },

  skillStart(sk) {
    this.skillSeq = sk.seq; this.skillOn = true; this.skillData = sk;
    this.skillPressed = false; this.skillLocal = 0; this.skillAngle = 0;
    this.skillTurns = sk.turns || 2;
    const el = this.el.skill;
    el.classList.remove('good', 'great', 'fail', 'pressed');
    el.hidden = false;
    const deg = r => r * 180 / Math.PI;
    this.el.skGood.setAttribute('d', arcPath(100, 100, 72, deg(sk.good[0]), deg(sk.good[1])));
    this.el.skGreat.setAttribute('d', arcPath(100, 100, 72, deg(sk.great[0]), deg(sk.great[1])));
    this.el.skNeedle.setAttribute('transform', 'rotate(0 100 100)');
    this.el.skTurn.textContent = `1 / ${this.skillTurns}`;
    this.el.skillTip.textContent = 'SPACE / ЛКМ';
  },
  skillVerdict(res) {
    this.skillOn = false; this.skillPressed = true;
    this.skillFlash = res === 'fail' ? -1 : (res === 'great' ? 2 : 1);
    const el = this.el.skill;
    el.classList.add('pressed');
    el.classList.remove('good', 'great', 'fail');
    el.classList.add(res === 'fail' ? 'fail' : res === 'great' ? 'great' : 'good');
    this.el.skillTip.textContent = res === 'great' ? 'ТОЧНО! +2%' : res === 'good' ? 'ЧИСТО' : 'СРЫВ';
    if (this._flashT) clearTimeout(this._flashT);
    this._flashT = setTimeout(() => {
      this.skillFlash = 0;
      el.classList.remove('good', 'great', 'fail', 'pressed');
      this.el.skillTip.textContent = 'SPACE / ЛКМ';
    }, 520);
  },
  skillTick(dt) {
    if (!this.skillOn || !this.skillData) return null;
    this.skillLocal += dt;
    this.skillAngle = this.skillLocal * this.skillData.v;
    if (this.skillAngle >= Math.PI * 2 * this.skillTurns) return 'fail';
    return null;
  },
  skillJudge() {
    const d = this.skillData;
    if (!d) return 'fail';
    const TAU = Math.PI * 2;
    const a = ((this.skillAngle % TAU) + TAU) % TAU;
    const inArc = (s, e) => {
      s = ((s % TAU) + TAU) % TAU; e = ((e % TAU) + TAU) % TAU;
      return s <= e ? (a >= s && a <= e) : (a >= s || a <= e);
    };
    if (inArc(d.great[0], d.great[1])) return 'great';
    if (inArc(d.good[0], d.good[1])) return 'good';
    return 'fail';
  },
  skillDraw() {
    const wrap = this.el.skill;
    if (!this.skillOn && !this.skillFlash) { wrap.hidden = true; return; }
    wrap.hidden = false;
    const TAU = Math.PI * 2;
    this.el.skNeedle.setAttribute('transform', `rotate(${((this.skillAngle % TAU) * 180 / Math.PI).toFixed(2)} 100 100)`);
    this.el.skTurn.textContent = `${Math.min(this.skillTurns, Math.floor(this.skillAngle / TAU) + 1)} / ${this.skillTurns}`;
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
  addPing(x, z) { this.pings.push({ x, z, until: performance.now() + 4000 }); if (this.pings.length > 6) this.pings.shift(); },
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

  studio(rows, folders, aliases) {
    let h = `<p>Найдено своих моделей: <b style="color:var(--witch)">${rows.filter(r => r.custom).length}</b> из ${rows.length}.
      Остальное рисуют процедурные заглушки. Поворот, размер и сдвиг любой модели правятся
      во вкладке <b>Трансформы</b> — прямо здесь, без редактирования файлов.</p>`;
    h += '<table class="assetTable"><thead><tr><th>Сущность</th><th>Источник</th><th>Формат</th><th>Геометрия</th><th>Трансформ</th><th>Анимации</th></tr></thead><tbody>';
    for (const r of rows) {
      const pill = r.error ? '<span class="pill err">ОШИБКА</span>'
        : r.custom ? '<span class="pill ok">СВОЯ</span>' : '<span class="pill fb">ЗАГЛУШКА</span>';
      const geo2 = r.custom ? `${r.meshes || 0} меш · ${(r.tris || 0).toLocaleString('ru')} тр.${r.skinned ? ' · скелет' : ''}` : '—';
      const have = new Set(r.states || []);
      const need = r.entity.startsWith('monster') || r.entity === 'survivor' ? ALL_STATES : ['idle', 'working', 'done', 'open'];
      const clips = need.map(s => `<span class="clipTag${have.has(s) ? ' have' : ''}">${s}</span>`).join('');
      const extra = (r.animFiles || []).length
        ? `<div style="font-size:10px;color:var(--dim);margin-top:3px">файлов анимаций: ${r.animFiles.length}${r.hasConfig ? ' · entity.json' : ''}</div>` : '';
      const note = r.error ? `<div style="color:var(--blood3);font-size:11px">${this.esc(r.error)}</div>`
        : (!r.custom && r.reason ? `<div style="font-size:11px;color:var(--dim)">${this.esc(r.reason)}</div>` : '');
      const o = r.override;
      const tr = o
        ? `<span class="pill ok">изменён</span><div style="font-size:10px;color:var(--ash);margin-top:3px;font-family:var(--mono)">Y ${o.yaw}° · X ${o.pitch}° · Z ${o.roll}°<br>${o.scale}× · ${o.ox}/${o.oy}/${o.oz}</div>`
        : '<span class="pill fb">по умолчанию</span>';
      h += `<tr class="${r.custom ? 'custom' : ''}"><td><span class="ent">${this.esc(r.entity)}</span>${note}</td>`
        + `<td>${pill}<div style="font-size:11px;margin-top:3px">${this.esc(r.source || '')}</div></td>`
        + `<td>${r.format ? r.format.toUpperCase() : '—'}${r.mb ? `<div style="font-size:10px;color:var(--dim)">${r.mb} МБ</div>` : ''}</td>`
        + `<td>${geo2}</td><td>${tr}<button class="stEdit" data-edit="${this.esc(r.entity)}">править</button></td>`
        + `<td><div class="clipList">${clips}</div>${extra}</td></tr>`;
    }
    h += '</tbody></table>';
    h += '<h3>Ключевые слова для имён анимаций</h3><div class="clipList">';
    for (const st in (aliases || {})) h += `<span class="clipTag have">${st} ← ${(aliases[st] || []).join(', ')}</span>`;
    h += '</div>';
    this.el.paneStatus.innerHTML = h;

    let f = folders.map(row =>
      `<div class="folderRow"><div><code>${this.esc(row.path)}</code>`
      + `<div style="font-size:11px;color:var(--dim);margin-top:4px">URL: ${this.esc(row.url)}${row.exists ? '' : ' · папки пока нет — создайте её'}</div></div>`
      + `<div class="meta">${row.exists ? `${row.files} файлов · ${row.mb} МБ` : 'нет'}</div></div>`).join('');
    f += '<p class="warn">Корневая папка <code>assets/</code> имеет приоритет над <code>game/static/game/assets/</code>. Трансформы из браузера пишутся в <code>assets/overrides.json</code> и применяются поверх <code>entity.json</code>.</p>';
    this.el.paneFolders.innerHTML = f;
  },

  over(snap) {
    const me = snap.people.find(p => p.me);
    const won = (snap.winner === 'killer' && me && me.team === 'killer')
      || (snap.winner === 'survivors' && me && me.team === 'survivor');
    this.el.verdict.textContent = won ? 'ВЫ ВЫШЛИ' : 'БОЛОТО ВЗЯЛО';
    this.el.verdict.style.color = won ? 'var(--witch)' : 'var(--blood3)';
    this.el.verdictLine.textContent = snap.winner === 'killer'
      ? 'Монстр принёс всех в жертву. Болото сыто.' : 'Странники ушли за ворота. Болото голодно.';
    this.el.rankLine.textContent = me ? `${me.rank} · ${me.bp} очков крови` : '';
    const s = snap.stats;
    const mm = Math.floor(s.time / 60), ss = Math.floor(s.time % 60);
    const total = snap.people.reduce((a, p) => a + (p.bp || 0), 0);
    this.el.tally.innerHTML = [
      [`${mm}:${String(ss).padStart(2, '0')}`, 'ДЛИЛОСЬ'],
      [`${s.gens}/${s.need}`, 'ГЕНЕРАТОРЫ'], [s.hooks, 'ХУКИ'], [s.escapes, 'ПОБЕГИ'],
      [s.taken, 'ЖЕРТВЫ'], [me ? me.bp : 0, 'ВАШИ ОЧКИ'], [total, 'ОЧКИ ВСЕХ'], [snap.people.length, 'ЛЮДЕЙ'],
    ].map(([v, l]) => `<div class="cell"><b>${v}</b><span>${l}</span></div>`).join('');
    this.el.btnRematch.hidden = snap.host_slot !== snap.my_slot;
  },

  esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); },
};