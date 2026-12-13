// game/static/game/js/ui.js
const $ = (id) => document.getElementById(id);
const svg = (inner) => `<svg viewBox="0 0 24 24">${inner}</svg>`;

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

const DEV_TOGGLES = [
  ['noclip', 'NOCLIP · сквозь стены'],
  ['god', 'GOD · неуязвимость'],
  ['reveal', 'REVEAL · видеть всех'],
  ['auto', 'AUTO · идеальные проверки'],
  ['inf', '∞ · бесконечный снаряд'],
  ['nocd', '0 CD · без откатов'],
];
const DEV_GROUPS = [
  ['Перемещение', [['tp_aim', 'Прыжок вперёд 12 м'], ['tp_gen', 'К генератору'], ['tp_hook', 'К хуку'],
    ['tp_gate', 'К воротам'], ['tp_hatch', 'К люку'], ['tp_foe', 'К противнику']]],
  ['Генераторы и ворота', [['gen_one', 'Дочинить один'], ['gen_half', 'Все по 50%'], ['gen_all', 'Дочинить все'],
    ['gen_zero', 'Обнулить всё'], ['power', 'Запитать ворота'], ['gates', 'Открыть ворота'], ['collapse', 'Исход через 8 с']]],
  ['Мир', [['hatch', 'Создать люк'], ['hex_on', 'Включить порчу'], ['hex_off', 'Снять порчу'],
    ['pal_down', 'Уронить паллеты'], ['pal_up', 'Поднять паллеты'], ['pal_break', 'Сломать паллеты'],
    ['trap_here', 'Капкан под себя'], ['traps_clear', 'Убрать капканы'], ['chests', 'Закрыть сундуки']]],
  ['Состояния', [['heal_all', 'Вылечить всех'], ['hurt_all', 'Ранить всех'], ['down_all', 'Положить всех'],
    ['hook_all', 'Повесить всех'], ['unhook_all', 'Снять с хуков'], ['revive_all', 'Воскресить всех'],
    ['kill_all', 'Забрать всех', true], ['skill', 'Проверка себе'], ['stun', 'Оглушить себя'], ['blind', 'Ослепить себя']]],
  ['Прочее', [['bp', '+5000 очков'], ['prep', 'Вернуть отсчёт'], ['end', 'Завершить испытание']]],
];

export const ui = {
  el: {}, sig: '', prepSig: '', devSig: '',
  skillOn: false, skillData: null, skillFlash: 0, skillPressed: false, skillSeq: -1,
  skillAngle: 0, skillLocal: 0,
  pings: [], _toastT: null,

  init() {
    const ids = ['btnSound', 'meter', 'blood', 'loadBar', 'devBadge', 'scLobby', 'scPrep', 'scPick', 'scOver',
      'scStudio', 'panelSettings', 'panelDev', 'scrim', 'joinBox', 'roster', 'hostTools', 'diffRow',
      'prepClock', 'prepRole', 'prepChoices', 'prepKeys', 'objective', 'objText', 'objPips', 'objHex',
      'objCollapse', 'squad', 'kit', 'hookPips', 'itemSlot', 'perksSurvivor', 'perksKiller', 'statusRow',
      'action', 'chanBar', 'chanFill', 'actionText', 'skill', 'skillCv', 'skillTip', 'plate', 'pings',
      'pulse', 'reticle', 'toast', 'log', 'hint', 'gradeTerror', 'gradeBlind', 'gradeCaught',
      'gradeLocker', 'gradeHit', 'gradeFlash', 'verdict', 'verdictLine', 'rankLine', 'tally',
      'btnRematch', 'btnStart', 'btnPick', 'pickWho', 'inNick', 'inRoom',
      'setSound', 'setSens', 'setSensVal', 'setQuality', 'setFx', 'setFxVal', 'setExp', 'setExpVal',
      'setLantern', 'setFull', 'setResume', 'setLeave', 'setStudio', 'setKeys', 'setDev', 'lockNote',
      'devClose', 'devToggles', 'devGroups', 'devSpeed', 'devSpeedVal', 'devTelemetry',
      'paneStatus', 'paneFolders', 'paneManual', 'paneConfig', 'studioReload', 'studioApply', 'studioClose'];
    for (const id of ids) this.el[id] = $(id);
    this.skillCtx = this.el.skillCv.getContext('2d');
    this.el.setKeys.innerHTML =
      '<b>Управление</b><br><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> ход · <kbd>Shift</kbd> бег · <kbd>Ctrl</kbd> присесть<br>'
      + '<kbd>E</kbd> действие · <kbd>Q</kbd> снаряд или сила монстра · <kbd>F</kbd> фонарь<br>'
      + '<kbd>ЛКМ</kbd> удар монстра (удерж. — выпад) · <kbd>SPACE</kbd>/<kbd>ЛКМ</kbd> проверка<br>'
      + 'Клик по обзору захватывает мышь; без захвата осмотр — перетаскиванием. <kbd>ESC</kbd> — эта панель.';
    this.el.devToggles.innerHTML = DEV_TOGGLES.map(([k, label]) =>
      `<button data-dev="${k}" data-toggle="1">${label}</button>`).join('');
    this.el.devGroups.innerHTML = DEV_GROUPS.map(([title, items]) =>
      `<div class="devGroup"><h4>${title}</h4><div class="grid">`
      + items.map(([k, label, warn]) => `<button data-dev="${k}"${warn ? ' class="warn"' : ''}>${label}</button>`).join('')
      + '</div></div>').join('');
  },

  showScreen(name) {
    for (const s of ['scLobby', 'scPrep', 'scPick', 'scOver', 'scStudio']) this.el[s].hidden = (s !== name);
    const inTrial = name === null;
    this.el.btnSound.hidden = !(inTrial || name === 'scPrep' || name === 'scLobby');
    this.el.objective.hidden = !inTrial;
    this.el.squad.hidden = !inTrial;
    this.el.kit.hidden = !inTrial;
    this.el.reticle.hidden = !inTrial;
    this.el.blood.hidden = !inTrial;
    this.el.meter.hidden = !inTrial;
    if (!inTrial) {
      this.el.action.hidden = true;
      this.el.plate.hidden = true;
      this.el.hint.hidden = true;
      this.el.perksKiller.hidden = true;
      this.el.pings.innerHTML = '';
      this.el.devBadge.hidden = true;
      this.setPanel(false);
      this.setDevPanel(false);
      this.overlays({});
    }
  },

  setPanel(open) {
    this.el.panelSettings.hidden = !open;
    this.el.scrim.hidden = !open;
  },
  setDevPanel(open) { this.el.panelDev.hidden = !open; },
  lockNote(text) { this.el.lockNote.textContent = text; },
  meterText(text) { this.el.meter.textContent = text; },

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
    if (on) this.lockNote('Мышь захвачена. ESC — вернуться в панель.');
  },
  qualityState(mode) { if (this.el.setQuality.value !== mode) this.el.setQuality.value = mode; },
  sensState(v) { this.el.setSensVal.textContent = v.toFixed(2); },
  fxState(v) { this.el.setFxVal.textContent = v.toFixed(2); },
  expState(v) { this.el.setExpVal.textContent = v.toFixed(2); },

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
    if (this.el.diffRow.dataset.sig !== snap.difficulty) {
      this.el.diffRow.dataset.sig = snap.difficulty;
      this.el.diffRow.innerHTML = Object.entries(snap.difficulties).map(([k, v]) =>
        `<div class="diff${snap.difficulty === k ? ' on' : ''}" data-diff="${k}"><b>${v.name}</b><span>${v.desc}</span></div>`).join('');
    }
  },

  prep(snap, onItem, onMonster) {
    this.el.prepClock.textContent = Math.ceil(snap.prep_left);
    const me = snap.people.find(p => p.me);
    if (!me) return;
    const killer = me.team === 'killer';
    this.el.prepRole.innerHTML = killer
      ? 'Ваше обличье: <b style="color:var(--blood3)">МОНСТР</b>'
      : 'Ваша доля: <b style="color:var(--moon)">СТРАННИК</b>';
    const sig = `${me.team}|${me.item ? me.item.id : ''}|${me.monster}`;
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
      ? '<b>Монстр — вид от первого лица</b><br><kbd>WASD</kbd> ход · клик по обзору захватывает мышь<br>'
        + '<kbd>ЛКМ</kbd> удар (удерж. — выпад) · <kbd>SPACE</kbd> удар или проверка · <kbd>Q</kbd> сила<br>'
        + '<kbd>E</kbd> поднять / повесить / шкаф / сломать паллету / перелезть<br>'
        + 'Паллеты стоят в проходах между стенами — упавшая перекрывает путь.'
      : '<b>Странник — вид от третьего лица</b><br><kbd>WASD</kbd> · <kbd>Shift</kbd> бег · <kbd>Ctrl</kbd> присесть<br>'
        + '<kbd>E</kbd> чинить / лечить / спасать / ворота / паллета / окно / шкаф / сундук / тотем / люк<br>'
        + '<kbd>Q</kbd> снаряд · <kbd>SPACE</kbd> или <kbd>ЛКМ</kbd> — проверка · <kbd>F</kbd> фонарь<br>'
        + 'Проверка считается на вашем компьютере и видна даже с открытой панелью.';
  },

  trial(snap, fps, extra) {
    const me = snap.people.find(p => p.me);
    if (!me) return;
    this.el.blood.textContent = `${me.bp} · ${me.rank}`;
    const killer = me.team === 'killer';
    const sig = snap.people.map(p => `${p.slot}:${p.hp}:${p.hooked ? p.stage : -1}:${p.dead ? 1 : 0}:${p.escaped ? 1 : 0}:${p.carried ? 1 : 0}:${p.hidden ? 1 : 0}:${p.nick}`).join('|')
      + '#' + (me.item ? me.item.id + Math.round(me.item.charges) : me.monster + Math.round(me.power ? me.power.traps : 0))
      + '#' + snap.gens.map(g => Math.round(g.pct) + (g.done ? 'c' : '') + (g.reg ? 'r' : '') + (g.crew ? 'b' : '')).join(',')
      + '#' + (snap.hexed ? 1 : 0) + (snap.host_slot === snap.my_slot ? 'H' : '') + me.team
      + '#' + snap.stats.taken + '/' + snap.stats.survivors;

    if (sig !== this.sig) {
      this.sig = sig;
      let sh = '';
      for (const p of snap.people.filter(p => p.team === 'survivor')) {
        const cls = p.dead ? 'gone' : p.escaped ? 'free' : p.hooked ? 'hook'
          : p.hidden ? 'hide' : p.hp === 0 ? 'down' : p.hp === 1 ? 'hurt' : '';
        const st = p.dead ? 'ЗАБРАН' : p.escaped ? (p.way === 'hatch' ? 'ЛЮК' : 'УШЁЛ')
          : p.hooked ? `ХУК ${p.stage + 1}` : p.carried ? 'НЕСУТ' : p.caught ? 'КАПКАН'
          : p.hidden ? 'В ШКАФУ' : p.hp === 0 ? 'ЛЕЖИТ' : p.hp === 1 ? 'РАНЕН' : 'ЦЕЛ';
        const sc = p.dead ? '' : p.escaped ? 'free' : p.hooked ? 'hook' : p.hidden ? 'hide' : p.hp === 0 ? 'down' : '';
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
          ih += `<div class="bar"><i style="width:${pw.rush_cd > 0 ? Math.max(0, 100 - pw.rush_cd / 10 * 100) : 100}%"></i></div>`;
        } else {
          ih += `<div class="bar"><i style="width:${pw.veiled ? 100 : Math.max(0, 100 - (pw.veil_cd || 0) / 2 * 100)}%"></i></div>`;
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
    }

    let fx = '';
    if (me.blinded) fx += '<span class="sfx bl">ОСЛЕПЛЁН</span>';
    if (me.caught) fx += '<span class="sfx ca">КАПКАН</span>';
    if (me.stunned) fx += '<span class="sfx bl">ОГЛУШЁН</span>';
    if (me.veiled) fx += '<span class="sfx ve">ПЕЛЕНА</span>';
    if (me.tired > 0) fx += `<span class="sfx ti">УСТАЛОСТЬ ${Math.ceil(me.tired)}с</span>`;
    if (me.carried) fx += `<span class="sfx ca">ВЫРЫВАНИЕ ${Math.round((me.wiggle || 0) / 18 * 100)}%</span>`;
    if (me.hp === 1 && me.mend > 0) fx += `<span class="sfx ti">ЛЕЧЕНИЕ ${Math.round(me.mend / 16 * 100)}%</span>`;
    if (this.el.statusRow.dataset.sig !== fx) { this.el.statusRow.dataset.sig = fx; this.el.statusRow.innerHTML = fx; }

    this.el.objCollapse.hidden = snap.collapse_left <= 0;
    if (snap.collapse_left > 0) this.el.objCollapse.textContent = `ИСХОД ${Math.ceil(snap.collapse_left)}с`;

    const dev = snap.dev;
    this.el.setDev.hidden = !dev;
    if (dev) {
      const dsig = JSON.stringify(dev);
      if (dsig !== this.devSig) {
        this.devSig = dsig;
        this.el.devToggles.querySelectorAll('[data-toggle]').forEach(b => {
          b.classList.toggle('on', !!dev[b.dataset.dev]);
        });
        if (document.activeElement !== this.el.devSpeed) {
          this.el.devSpeed.value = dev.speed;
          this.el.devSpeedVal.textContent = Number(dev.speed).toFixed(2);
        }
        const tags = [];
        if (dev.noclip) tags.push('NOCLIP');
        if (dev.god) tags.push('GOD');
        if (dev.reveal) tags.push('REVEAL');
        if (dev.auto) tags.push('AUTO-SKILL');
        if (dev.inf) tags.push('∞ ITEM');
        if (dev.nocd) tags.push('0 CD');
        if (dev.speed !== 1) tags.push('×' + Number(dev.speed).toFixed(2));
        this.el.devBadge.hidden = tags.length === 0;
        this.el.devBadge.innerHTML = tags.map(t => `<span>${t}</span>`).join('');
      }
      if (!this.el.panelDev.hidden) {
        const perf = (extra && extra.perf) || null;
        this.el.devTelemetry.textContent =
          `фаза ${snap.phase}   тик ${snap.tick}   v${snap.version}\n`
          + `fps ${fps}   ping ${extra && extra.ping != null ? Math.round(extra.ping) + ' мс' : '—'}\n`
          + (perf ? `графика ${perf.mode}:${perf.tier} ×${perf.scale.toFixed(2)}\nвызовы ${perf.calls}   треугольники ${perf.tris.toLocaleString('ru')}\n` : '')
          + `x ${(me.x ?? 0).toFixed(2)}   z ${(me.z ?? 0).toFixed(2)}   yaw ${(me.yaw ?? 0).toFixed(2)}\n`
          + `генераторы ${snap.stats.gens}/${snap.need_gens}   ворота ${snap.powered ? 'питание' : 'нет'}\n`
          + `паллеты ↑${snap.pallets.filter(p => p.state === 'up').length} ↓${snap.pallets.filter(p => p.state === 'down').length} ✕${snap.pallets.filter(p => p.state === 'gone').length}\n`
          + `капканы ${snap.traps.length}   порча ${snap.hexed ? 'да' : 'нет'}   люк ${snap.hatch ? 'да' : 'нет'}\n`
          + `жертвы ${snap.stats.taken}/${snap.stats.survivors}   побеги ${snap.stats.escapes}`;
      }
    } else {
      this.el.devBadge.hidden = true;
      this.setDevPanel(false);
    }
  },

  overlays(o) {
    this.el.gradeTerror.style.opacity = o.terror || 0;
    this.el.gradeBlind.style.opacity = o.blind ? .85 : 0;
    this.el.gradeCaught.style.display = o.caught ? 'flex' : 'none';
    this.el.gradeLocker.style.display = o.locker ? 'block' : 'none';
  },
  flash(el, peak, ms) {
    el.style.transition = 'none'; el.style.opacity = String(peak);
    requestAnimationFrame(() => { el.style.transition = `opacity ${ms}ms ease-out`; el.style.opacity = '0'; });
  },
  hitFlash() { this.flash(this.el.gradeHit, .85, 450); },
  goodFlash() { this.flash(this.el.gradeFlash, .5, 300); },
  beat() { const p = this.el.pulse; p.classList.remove('beat'); void p.offsetWidth; p.classList.add('beat'); },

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

  skillStart(sk) {
    this.skillSeq = sk.seq; this.skillOn = true; this.skillData = sk;
    this.skillPressed = false; this.skillLocal = 0; this.skillAngle = 0;
    this.el.skillTip.textContent = 'SPACE / ЛКМ';
    this.el.skill.hidden = false;
  },
  skillVerdict(res) {
    this.skillOn = false; this.skillPressed = true;
    this.skillFlash = res === 'fail' ? -1 : (res === 'great' ? 2 : 1);
    this.el.skillTip.textContent = res === 'great' ? 'ТОЧНО! +2%' : res === 'good' ? 'ЧИСТО' : 'СРЫВ';
    setTimeout(() => { this.skillFlash = 0; this.el.skillTip.textContent = 'SPACE / ЛКМ'; }, 480);
  },
  skillTick(dt) {
    if (!this.skillOn || !this.skillData) return null;
    this.skillLocal += dt;
    this.skillAngle = this.skillLocal * this.skillData.v;
    if (this.skillAngle >= Math.PI * 2) return 'fail';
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
    const g = this.skillCtx, W = 360, c = W / 2, R = 140;
    g.clearRect(0, 0, W, W);
    g.save(); g.translate(c, c);
    g.beginPath(); g.arc(0, 0, R + 18, 0, 7); g.fillStyle = 'rgba(5,8,7,.94)'; g.fill();
    g.lineWidth = 4;
    g.strokeStyle = this.skillFlash < 0 ? '#c4453f' : this.skillFlash === 2 ? '#8fd14f'
      : this.skillFlash > 0 ? '#d99a3c' : this.skillPressed ? '#d99a3c' : '#4e6355';
    g.stroke();
    g.strokeStyle = 'rgba(148,162,154,.35)'; g.lineWidth = 2;
    for (let i = 0; i < 36; i++) {
      const a = i / 36 * Math.PI * 2;
      g.beginPath();
      g.moveTo(Math.cos(a) * (R + 6), Math.sin(a) * (R + 6));
      g.lineTo(Math.cos(a) * (R + 13), Math.sin(a) * (R + 13));
      g.stroke();
    }
    const d = this.skillData;
    if (d) {
      g.beginPath(); g.arc(0, 0, R, d.good[0], d.good[1]);
      g.lineWidth = 22; g.strokeStyle = 'rgba(222,214,195,.9)'; g.stroke();
      g.beginPath(); g.arc(0, 0, R, d.great[0], d.great[1]);
      g.lineWidth = 22; g.strokeStyle = '#ffffff'; g.stroke();
      g.rotate(Math.min(Math.PI * 2, this.skillAngle));
      g.beginPath(); g.moveTo(0, 20); g.lineTo(0, -R - 6);
      g.lineWidth = 5; g.strokeStyle = this.skillPressed ? '#f0b95c' : '#f6f1e4';
      g.shadowColor = 'rgba(0,0,0,.9)'; g.shadowBlur = 8; g.stroke(); g.shadowBlur = 0;
      g.beginPath(); g.arc(0, 0, 11, 0, 7); g.fillStyle = '#ded6c3'; g.fill();
      g.beginPath(); g.arc(0, 0, 5, 0, 7); g.fillStyle = '#0d1411'; g.fill();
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
      Остальное рисуют процедурные заглушки — игра играбельна в любом случае.</p>`;
    h += `<table class="assetTable"><thead><tr><th>Сущность</th><th>Источник</th><th>Формат</th><th>Геометрия</th><th>Анимации</th></tr></thead><tbody>`;
    for (const r of rows) {
      const pill = r.error ? '<span class="pill err">ОШИБКА</span>'
        : r.custom ? '<span class="pill ok">СВОЯ</span>' : '<span class="pill fb">ЗАГЛУШКА</span>';
      const geo2 = r.custom ? `${r.meshes || 0} меш · ${(r.tris || 0).toLocaleString('ru')} тр.${r.skinned ? ' · скелет' : ''}` : '—';
      const have = new Set(r.states || []);
      const need = r.entity.startsWith('monster') || r.entity === 'survivor' ? ALL_STATES : ['idle', 'working', 'done', 'open'];
      const clips = need.map(s => `<span class="clipTag${have.has(s) ? ' have' : ''}">${s}</span>`).join('');
      const extra = (r.animFiles || []).length ? `<div style="font-size:10px;color:var(--dim);margin-top:3px">файлов анимаций: ${r.animFiles.length}${r.hasConfig ? ' · entity.json' : ''}</div>` : '';
      const note = r.error ? `<div style="color:var(--blood3);font-size:11px">${this.esc(r.error)}</div>`
        : (!r.custom && r.reason ? `<div style="font-size:11px;color:var(--dim)">${this.esc(r.reason)}</div>` : '');
      h += `<tr class="${r.custom ? 'custom' : ''}"><td><span class="ent">${r.entity}</span>${note}</td>`
        + `<td>${pill}<div style="font-size:11px;margin-top:3px">${this.esc(r.source || '')}</div></td>`
        + `<td>${r.format ? r.format.toUpperCase() : '—'}${r.mb ? `<div style="font-size:10px;color:var(--dim)">${r.mb} МБ</div>` : ''}</td>`
        + `<td>${geo2}</td><td><div class="clipList">${clips}</div>${extra}</td></tr>`;
    }
    h += '</tbody></table><h3>Ключевые слова для имён анимаций</h3><div class="clipList">';
    for (const st in (aliases || {})) h += `<span class="clipTag have">${st} ← ${(aliases[st] || []).join(', ')}</span>`;
    h += '</div>';
    this.el.paneStatus.innerHTML = h;
    this.el.paneFolders.innerHTML = folders.map(f =>
      `<div class="folderRow"><div><code>${this.esc(f.path)}</code>
        <div style="font-size:11px;color:var(--dim);margin-top:4px">URL: ${this.esc(f.url)}${f.exists ? '' : ' · папки пока нет — создайте её'}</div></div>
        <div class="meta">${f.exists ? `${f.files} файлов · ${f.mb} МБ` : 'нет'}</div></div>`).join('')
      + `<p class="warn">Корневая папка <code>assets/</code> имеет приоритет. Файлы отдаются без кэша.</p>`;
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
      [s.taken, 'ЖЕРТВЫ'], [me ? me.bp : 0, 'ВАШИ ОЧКИ'], [total, 'ОЧКИ ВСЕХ'],
      [snap.people.length, 'ЛЮДЕЙ'],
    ].map(([v, l]) => `<div class="cell"><b>${v}</b><span>${l}</span></div>`).join('');
    this.el.btnRematch.hidden = snap.host_slot !== snap.my_slot;
  },

  esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); },
};