// game/static/game/js/admin.js
// Панель болота: Ctrl+Alt+M или F9. Подключения, комнаты, пользователи, баны,
// доступ к ателье и рассылка плашек в комнаты.
const $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const TOKEN_KEY = 'morok.admin.token';

function ago(t) {
  if (!t) return '—';
  const d = Math.max(0, Date.now() / 1000 - t);
  if (d < 60) return Math.round(d) + ' с назад';
  if (d < 3600) return Math.floor(d / 60) + ' мин назад';
  if (d < 86400) return Math.floor(d / 3600) + ' ч назад';
  return Math.floor(d / 86400) + ' дн назад';
}
function dur(s) {
  s = Math.max(0, Math.round(s || 0));
  const m = Math.floor(s / 60), h = Math.floor(m / 60);
  return h ? `${h}ч ${m % 60}м` : m ? `${m}м ${s % 60}с` : `${s}с`;
}
function shortUA(ua) {
  if (!ua) return '—';
  const br = /Edg\/([\d.]+)/.exec(ua) ? 'Edge' : /OPR\/([\d.]+)/.exec(ua) ? 'Opera'
    : /Chrome\/([\d.]+)/.exec(ua) ? 'Chrome' : /Firefox\/([\d.]+)/.exec(ua) ? 'Firefox'
      : /Safari\/([\d.]+)/.exec(ua) ? 'Safari' : 'браузер';
  const os = /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'macOS'
    : /Android/.test(ua) ? 'Android' : /Linux/.test(ua) ? 'Linux'
      : /iPhone|iPad/.test(ua) ? 'iOS' : '—';
  return `${br} · ${os}`;
}
const PHASE_LABEL = { lobby: 'лобби', prep: 'отсчёт', trial: 'испытание', over: 'итог' };
const PRESETS = [
  ['Начало', 'Испытание начинается. Приготовьтесь.'],
  ['Пауза', 'Пауза. Оставайтесь на местах.'],
  ['Внимание', 'Внимание всем участникам.'],
  ['Правила', 'Соблюдайте правила болота.'],
  ['Финал', 'Испытание завершается.'],
];

export const admin = {
  el: {}, token: null, me: null, data: null, tab: 'overview',
  open: false, timer: null, busy: false, sending: false,
  history: [], _bcSig: '',
  onToast: null, onAuth: null, onOpenStudio: null, onObserve: null, onClose: null,

  init() {
    const ids = ['scAdmin', 'admLogin', 'admLoginName', 'admLoginPass', 'admLoginBtn', 'admLoginErr',
      'admBody', 'admWho', 'admLogout', 'admClose', 'admTabs', 'admOverview', 'admUsers',
      'admBans', 'admLog', 'admRefresh', 'admModels', 'admNewLogin', 'admNewPass', 'admNewPerms',
      'admCreate', 'admUserList', 'admBanIp', 'admBanReason', 'admBanMin', 'admBanAdd', 'admBanList',
      'admConn', 'admRooms', 'admStat', 'admLogList', 'admModelsBtn', 'admModelsNote', 'admUserErr', 'admBanErr',
      'admBroadcast', 'admBcRoom', 'admBcText', 'admBcSec', 'admBcSecVal', 'admBcSend', 'admBcErr',
      'admBcPreview', 'admBcPreviewText', 'admBcCount', 'admBcHistory', 'admBcPresets', 'admBcClear'];
    for (const id of ids) this.el[id] = $(id);
    this.token = localStorage.getItem(TOKEN_KEY) || null;
    this.el.admLoginBtn.onclick = () => this.login();
    this.el.admLoginPass.addEventListener('keydown', e => { if (e.key === 'Enter') this.login(); });
    this.el.admLoginName.addEventListener('keydown', e => { if (e.key === 'Enter') this.el.admLoginPass.focus(); });
    this.el.admLogout.onclick = () => this.logout();
    this.el.admClose.onclick = () => this.hide();
    this.el.admRefresh.onclick = () => this.refresh(true);
    this.el.admCreate.onclick = () => this.createUser();
    this.el.admBanAdd.onclick = () => this.addBan();
    this.el.admModelsBtn.onclick = () => { if (this.can('models') && this.onOpenStudio) this.onOpenStudio(); };
    this.el.admTabs.onclick = e => { const b = e.target.closest('[data-atab]'); if (b) this.setTab(b.dataset.atab); };
    this.el.admNewPerms.innerHTML = this.permBoxes('new');

    this.el.admBcPresets.innerHTML = PRESETS.map(([l], i) => `<button data-bcp="${i}">${l}</button>`).join('');
    this.el.admBcPresets.querySelectorAll('[data-bcp]').forEach(b => b.onclick = () => {
      this.el.admBcText.value = PRESETS[+b.dataset.bcp][1];
      this.paintBroadcast();
      this.el.admBcText.focus();
    });
    this.el.admBcText.addEventListener('input', () => this.paintBroadcast());
    this.el.admBcText.addEventListener('keydown', e => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); this.sendBroadcast(); }
    });
    this.el.admBcSec.addEventListener('input', () => this.paintBroadcast());
    this.el.admBcRoom.addEventListener('change', () => this.paintBroadcast());
    this.el.admBcSend.onclick = () => this.sendBroadcast();
    this.el.admBcClear.onclick = () => {
      this.el.admBcText.value = '';
      this.el.admBcErr.textContent = '';
      this.paintBroadcast();
      this.el.admBcText.focus();
    };
    this.paintBroadcast();
    if (this.token) this.refresh();
  },

  permBoxes(prefix, perms) {
    const labels = (this.data && this.data.perm_labels) || {
      view: 'Наблюдение', models: 'Модели', maps: 'Карты',
      users: 'Пользователи', bans: 'Баны', kick: 'Отключение и комнаты', dev: 'Песочница',
    };
    return Object.entries(labels).map(([k, v]) =>
      `<label class="admPerm"><input type="checkbox" data-perm="${prefix}:${k}"${perms && perms[k] ? ' checked' : ''}><span>${v}</span></label>`).join('');
  },

  readPerms(prefix) {
    const out = {};
    this.el.admBody.querySelectorAll(`[data-perm^="${prefix}:"]`).forEach(c => {
      out[c.dataset.perm.split(':')[1]] = c.checked;
    });
    return out;
  },

  can(perm) { return !!this.me && (this.me.root || (this.me.perms && this.me.perms[perm])); },
  toggle() { this.open ? this.hide() : this.show(); },

  show() {
    this.open = true;
    this.el.scAdmin.hidden = false;
    if (this.me) { this.startPoll(); this.refresh(); }
    else { this.paintAuth(); setTimeout(() => this.el.admLoginName.focus(), 40); }
  },

  hide() {
    this.open = false;
    this.el.scAdmin.hidden = true;
    this.stopPoll();
    if (this.onClose) this.onClose();
  },

  paintAuth() {
    const authed = !!this.me;
    this.el.admLogin.hidden = authed;
    this.el.admBody.hidden = !authed;
    this.el.admWho.textContent = authed ? `${this.me.login}${this.me.root ? ' · владелец' : ''}` : 'не авторизован';
    this.el.admLogout.hidden = !authed;
    this.el.admRefresh.hidden = !authed;
    if (authed) {
      this.el.admTabs.querySelectorAll('[data-atab]').forEach(b => {
        const need = b.dataset.need;
        b.hidden = !!need && !this.can(need);
      });
      if (this.el.admTabs.querySelector(`[data-atab="${this.tab}"]`)?.hidden) this.setTab('overview');
    }
  },

  setTab(t) {
    this.tab = t;
    this.el.admTabs.querySelectorAll('[data-atab]').forEach(b => b.classList.toggle('on', b.dataset.atab === t));
    for (const [k, id] of [['overview', 'admOverview'], ['users', 'admUsers'], ['bans', 'admBans'],
      ['models', 'admModels'], ['broadcast', 'admBroadcast'], ['log', 'admLog']]) {
      this.el[id].hidden = k !== t;
    }
    this.paint();
    if (t === 'broadcast') setTimeout(() => this.el.admBcText.focus(), 30);
  },

  startPoll() { this.stopPoll(); this.timer = setInterval(() => { if (this.open && this.me) this.refresh(); }, 2500); },
  stopPoll() { if (this.timer) { clearInterval(this.timer); this.timer = null; } },

  async api(path, body, method) {
    const headers = { 'Content-Type': 'application/json' };
    if (this.token) headers['X-Morok-Admin'] = this.token;
    const r = await fetch(path, {
      method: method || (body ? 'POST' : 'GET'),
      headers, body: body ? JSON.stringify(body) : undefined, cache: 'no-store',
    });
    let j = {};
    try { j = await r.json(); } catch (e) { j = {}; }
    if (r.status === 401 || j.auth) {
      this.me = null; this.token = null;
      localStorage.removeItem(TOKEN_KEY);
      this.stopPoll(); this.paintAuth();
      if (this.onAuth) this.onAuth();
    }
    if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status));
    return j;
  },

  async login() {
    if (this.busy) return;
    this.busy = true;
    this.el.admLoginErr.textContent = '';
    this.el.admLoginBtn.disabled = true;
    try {
      const j = await this.api('/api/admin/login', {
        login: this.el.admLoginName.value.trim(),
        password: this.el.admLoginPass.value,
      });
      this.token = j.token; this.me = j.me;
      localStorage.setItem(TOKEN_KEY, this.token);
      this.el.admLoginPass.value = '';
      this.paintAuth();
      this.setTab('overview');
      this.startPoll();
      await this.refresh();
      if (this.onAuth) this.onAuth();
      if (this.onToast) this.onToast('Панель: вход выполнен', 'good');
    } catch (e) {
      this.el.admLoginErr.textContent = e.message;
    } finally {
      this.busy = false;
      this.el.admLoginBtn.disabled = false;
    }
  },

  async logout() {
    try { await this.api('/api/admin/logout', {}); } catch (e) { /* чистим локально */ }
    this.token = null; this.me = null; this.data = null;
    localStorage.removeItem(TOKEN_KEY);
    this.stopPoll(); this.paintAuth();
    if (this.onAuth) this.onAuth();
    if (this.onToast) this.onToast('Панель: выход', 'info');
  },

  async refresh(manual) {
    if (!this.token) return;
    try {
      this.data = await this.api('/api/admin/state');
      this.me = this.data.me;
      this.paintAuth();
      this.paint();
      if (manual && this.onToast) this.onToast('Обновлено', 'info');
    } catch (e) {
      if (manual && this.onToast) this.onToast(e.message);
    }
  },

  paintBroadcast() {
    const rooms = (this.data && this.data.rooms) || [];
    const sel = this.el.admBcRoom;
    const sig = rooms.map(r => r.id + ':' + r.connected).join('|');
    if (sel.dataset.sig !== sig) {
      sel.dataset.sig = sig;
      const cur = sel.value;
      sel.innerHTML = '<option value="*">все комнаты</option>'
        + rooms.map(r => `<option value="${esc(r.id)}">${esc(r.id)} · ${r.connected} в сети</option>`).join('');
      if (cur && [...sel.options].some(o => o.value === cur)) sel.value = cur;
    }
    const text = this.el.admBcText.value.trim();
    const sec = +this.el.admBcSec.value || 4;
    this.el.admBcSecVal.textContent = sec + ' с';
    this.el.admBcPreviewText.textContent = text || 'Текст плашки появится здесь';
    this.el.admBcPreview.classList.toggle('empty', !text);
    const target = sel.value === '*' ? rooms.length : (rooms.some(r => r.id === sel.value) ? 1 : 0);
    const people = sel.value === '*'
      ? rooms.reduce((a, r) => a + r.connected, 0)
      : (rooms.find(r => r.id === sel.value)?.connected || 0);
    this.el.admBcCount.textContent = `${target} комн. · ${people} чел.`;
    this.el.admBcSend.disabled = !text || !this.can('dev') || this.sending;
    this.el.admBcHistory.innerHTML = this.history.length
      ? this.history.map(h => `<div class="bcHist">
          <span class="bcHistRoom">${esc(h.room === '*' ? 'все' : h.room)}</span>
          <span class="bcHistText">${esc(h.text)}</span>
          <span class="admDim">${h.sec}с · ${ago(h.at)}</span></div>`).join('')
      : '<div class="admEmpty">Пока ничего не отправлено.</div>';
  },

  async sendBroadcast() {
    if (this.sending) return;
    const text = this.el.admBcText.value.trim();
    this.el.admBcErr.textContent = '';
    if (!text) { this.el.admBcErr.textContent = 'Введите текст плашки'; return; }
    if (!this.can('dev')) { this.el.admBcErr.textContent = 'Нужно право «Песочница»'; return; }
    const room = this.el.admBcRoom.value || '*';
    const seconds = +this.el.admBcSec.value || 4;
    this.sending = true;
    this.paintBroadcast();
    try {
      const j = await this.api('/api/admin/broadcast', { room: room === '*' ? '' : room, text, seconds });
      this.history.unshift({ room, text, sec: seconds, at: Date.now() / 1000 });
      this.history = this.history.slice(0, 8);
      this.el.admBcText.value = '';
      if (this.onToast) this.onToast(`Плашка отправлена в ${j.rooms} комн.`, 'good');
      await this.refresh();
    } catch (e) {
      this.el.admBcErr.textContent = e.message;
    } finally {
      this.sending = false;
      this.paintBroadcast();
    }
  },

  paint() {
    if (!this.data || !this.me) return;
    const d = this.data;
    this.el.admStat.innerHTML =
      `<div><span>Подключений</span><b>${d.connections.length}</b></div>`
      + `<div><span>Комнат</span><b>${d.rooms.length}</b></div>`
      + `<div><span>Пользователей</span><b>${d.users.length}</b></div>`
      + `<div><span>Банов</span><b>${d.bans.length}</b></div>`
      + `<div><span>Сессий панели</span><b>${d.server.sessions}</b></div>`;

    this.el.admConn.innerHTML = d.connections.length ? `
      <table class="admTable"><thead><tr>
        <th>Игрок</th><th>Комната</th><th>IP</th><th>Машина</th><th>Клиент</th><th>Экран</th>
        <th>FPS</th><th>Пинг</th><th>В сети</th><th>Простой</th><th></th>
      </tr></thead><tbody>${d.connections.map(c => {
        const dev = c.device || {};
        const pingCls = c.rtt > 180 ? 'bad' : c.rtt > 90 ? 'warn' : 'good';
        const fpsCls = c.fps && c.fps < 30 ? 'bad' : c.fps && c.fps < 50 ? 'warn' : 'good';
        return `<tr>
          <td><b>${esc(c.nick || '—')}</b>${c.slot != null ? `<i class="admSub">слот ${c.slot}</i>` : ''}</td>
          <td>${esc(c.room)}</td>
          <td class="mono">${esc(c.ip)}</td>
          <td>${esc(c.host || '—')}</td>
          <td>${esc(shortUA(c.ua))}${dev.platform ? `<i class="admSub">${esc(dev.platform)}</i>` : ''}</td>
          <td class="mono">${esc(dev.screen || '—')}${dev.lang ? `<i class="admSub">${esc(dev.lang)}${dev.tz ? ' · ' + esc(dev.tz) : ''}</i>` : ''}</td>
          <td class="mono ${fpsCls}">${c.fps || '—'}</td>
          <td class="mono ${pingCls}">${c.rtt ? c.rtt + ' мс' : '—'}</td>
          <td>${dur(c.online)}</td>
          <td class="${c.idle > 12 ? 'warn' : ''}">${c.idle} с</td>
          <td class="acts">
            ${this.can('kick') ? `<button data-kick="${esc(c.id)}">отключить</button>` : ''}
            ${this.can('bans') ? `<button data-banip="${esc(c.ip)}" class="hot">бан</button>` : ''}
          </td></tr>`;
      }).join('')}</tbody></table>` : '<div class="admEmpty">Сейчас никто не подключён.</div>';
    this.el.admConn.querySelectorAll('[data-kick]').forEach(b => b.onclick = () => this.kick(b.dataset.kick));
    this.el.admConn.querySelectorAll('[data-banip]').forEach(b => b.onclick = () => {
      this.el.admBanIp.value = b.dataset.banip;
      this.setTab('bans');
      this.el.admBanReason.focus();
    });

    this.el.admRooms.innerHTML = d.rooms.length ? d.rooms.map(r => `
      <div class="admRoom">
        <div class="admRoomHead">
          <b>${esc(r.id)}</b>
          <span class="admPill">${esc(PHASE_LABEL[r.phase] || r.phase)}</span>
          ${r.frozen ? '<span class="admPill warnPill">заморожена</span>' : ''}
          <span class="admDim">${esc(r.map || '')} · ${esc(r.difficulty)} · тик ${r.tick} · в сети ${r.connected}</span>
          <span class="admRoomBtns">
            ${this.can('dev') ? `<button class="admMsg" data-msg="${esc(r.id)}">плашка</button>` : ''}
            ${this.can('dev') ? `<button class="admGo" data-observe="${esc(r.id)}">войти наблюдателем</button>` : ''}
            ${this.can('kick') ? `<button class="admCloseRoom" data-closeroom="${esc(r.id)}">закрыть</button>` : ''}
          </span>
        </div>
        ${r.people.length ? `<div class="admPeople">${r.people.map(p =>
          `<span class="admWho ${p.killer ? 'k' : ''} ${p.dead ? 'd' : ''} ${p.escaped ? 'e' : ''} ${p.online ? '' : 'off'} ${p.spectator ? 'sp' : ''}">
            ${esc(p.nick)}${p.host ? ' ★' : ''}${p.killer ? ' ☠' : ''}${p.spectator ? ' ◈' : ''}
            <i>${p.spectator ? 'невидим' : p.escaped ? 'ушёл' : p.dead ? 'взят' : p.team === 'killer' ? 'монстр' : p.hp === 0 ? 'лежит' : p.hp === 1 ? 'ранен' : 'цел'} · ${p.fps || 0} fps · ${p.rtt || 0} мс</i>
          </span>`).join('')}</div>` : '<div class="admDim">пусто</div>'}
      </div>`).join('') : '<div class="admEmpty">Комнат нет — они удаляются сами, когда пустеют.</div>';
    this.el.admRooms.querySelectorAll('[data-closeroom]').forEach(b => b.onclick = () => this.closeRoom(b.dataset.closeroom));
    this.el.admRooms.querySelectorAll('[data-observe]').forEach(b => b.onclick = () => {
      if (this.onObserve) this.onObserve(b.dataset.observe);
    });
    this.el.admRooms.querySelectorAll('[data-msg]').forEach(b => b.onclick = () => {
      this.setTab('broadcast');
      this.el.admBcRoom.value = b.dataset.msg;
      this.paintBroadcast();
      this.el.admBcText.focus();
    });

    if (this.can('users') || this.me.root) {
      this.el.admNewPerms.innerHTML = this.permBoxes('new');
      this.el.admUserList.innerHTML = `
        <table class="admTable"><thead><tr><th>Логин</th><th>Права</th><th>Создан</th><th>Заходил</th><th></th></tr></thead>
        <tbody>${d.users.map(u => `<tr data-uid="${esc(u.id)}">
          <td><b>${esc(u.login)}</b>${u.root ? '<i class="admSub">владелец · из game/admin.py</i>' : ''}</td>
          <td>${u.root ? '<span class="admPill ok">все права</span>'
            : `<div class="admPerms">${this.permBoxes('u' + u.id, u.perms)}</div>`}</td>
          <td>${u.created ? ago(u.created) : '—'}</td>
          <td>${u.last ? ago(u.last) : '—'}</td>
          <td class="acts">${u.root ? '' :
            `<button data-save="${esc(u.id)}">сохранить</button>
             <button data-pass="${esc(u.id)}">пароль</button>
             <button data-del="${esc(u.id)}" class="hot">удалить</button>`}</td>
        </tr>`).join('')}</tbody></table>`;
      this.el.admUserList.querySelectorAll('[data-save]').forEach(b => b.onclick = () => this.saveUser(b.dataset.save));
      this.el.admUserList.querySelectorAll('[data-pass]').forEach(b => b.onclick = () => this.changePass(b.dataset.pass));
      this.el.admUserList.querySelectorAll('[data-del]').forEach(b => b.onclick = () => this.delUser(b.dataset.del));
    }

    this.el.admBanList.innerHTML = d.bans.length ? `
      <table class="admTable"><thead><tr><th>IP</th><th>Причина</th><th>Кем</th><th>Когда</th><th>Срок</th><th></th></tr></thead>
      <tbody>${d.bans.map(b => `<tr>
        <td class="mono">${esc(b.ip)}</td><td>${esc(b.reason)}</td><td>${esc(b.by)}</td>
        <td>${ago(b.at)}</td>
        <td>${b.until ? 'до ' + new Date(b.until * 1000).toLocaleTimeString('ru-RU') : 'навсегда'}</td>
        <td class="acts">${this.can('bans') ? `<button data-unban="${esc(b.ip)}">разбанить</button>` : ''}</td>
      </tr>`).join('')}</tbody></table>` : '<div class="admEmpty">Список банов пуст.</div>';
    this.el.admBanList.querySelectorAll('[data-unban]').forEach(b => b.onclick = () => this.unban(b.dataset.unban));

    this.el.admModelsBtn.disabled = !this.can('models');
    this.el.admModelsNote.textContent = this.can('models')
      ? 'Трансформы, гизмо в 3D, клипы, позы, вид от первого лица, якоря тела, портреты и ростер персонажей.'
      : 'Нужно право «Модели». Выдайте его во вкладке «Пользователи».';

    this.el.admLogList.innerHTML = d.log.length ? d.log.map(l =>
      `<div class="admLogRow"><span class="admKind ${esc(l.kind)}">${esc(l.kind)}</span>
        <span class="admLogText">${esc(l.text)}</span>
        <span class="admDim">${esc(l.by)} · ${ago(l.t)}</span></div>`).join('')
      : '<div class="admEmpty">Журнал пуст.</div>';

    this.paintBroadcast();
  },

  async createUser() {
    this.el.admUserErr.textContent = '';
    try {
      await this.api('/api/admin/users', {
        action: 'create',
        login: this.el.admNewLogin.value.trim(),
        password: this.el.admNewPass.value,
        perms: this.readPerms('new'),
      });
      this.el.admNewLogin.value = ''; this.el.admNewPass.value = '';
      await this.refresh();
      if (this.onToast) this.onToast('Пользователь создан', 'good');
    } catch (e) { this.el.admUserErr.textContent = e.message; }
  },

  async saveUser(id) {
    try {
      await this.api('/api/admin/users', { action: 'update', id, perms: this.readPerms('u' + id) });
      await this.refresh();
      if (this.onAuth) this.onAuth();
      if (this.onToast) this.onToast('Права обновлены', 'good');
    } catch (e) { if (this.onToast) this.onToast(e.message); }
  },

  async changePass(id) {
    const pw = prompt('Новый пароль (от 4 символов):');
    if (!pw) return;
    try {
      await this.api('/api/admin/users', { action: 'update', id, password: pw });
      if (this.onToast) this.onToast('Пароль изменён', 'good');
    } catch (e) { if (this.onToast) this.onToast(e.message); }
  },

  async delUser(id) {
    if (!confirm('Удалить пользователя?')) return;
    try {
      await this.api('/api/admin/users', { action: 'delete', id });
      await this.refresh();
      if (this.onToast) this.onToast('Пользователь удалён', 'info');
    } catch (e) { if (this.onToast) this.onToast(e.message); }
  },

  async addBan() {
    this.el.admBanErr.textContent = '';
    try {
      await this.api('/api/admin/bans', {
        ip: this.el.admBanIp.value.trim(),
        reason: this.el.admBanReason.value.trim(),
        minutes: parseInt(this.el.admBanMin.value, 10) || 0,
      });
      this.el.admBanIp.value = ''; this.el.admBanReason.value = '';
      await this.refresh();
      if (this.onToast) this.onToast('IP забанен', 'good');
    } catch (e) { this.el.admBanErr.textContent = e.message; }
  },

  async unban(ip) {
    try {
      await this.api('/api/admin/bans', { action: 'remove', ip });
      await this.refresh();
      if (this.onToast) this.onToast('Разбанен ' + ip, 'good');
    } catch (e) { if (this.onToast) this.onToast(e.message); }
  },

  async kick(id) {
    const reason = prompt('Причина отключения:', 'отключён оператором');
    if (reason === null) return;
    try {
      await this.api('/api/admin/kick', { id, reason });
      await this.refresh();
      if (this.onToast) this.onToast('Игрок отключён', 'info');
    } catch (e) { if (this.onToast) this.onToast(e.message); }
  },

  async closeRoom(id) {
    if (!confirm(`Закрыть комнату «${id}»? Все игроки вернутся ко входу.`)) return;
    try {
      await this.api('/api/admin/rooms', { id, reason: 'комната закрыта оператором' });
      await this.refresh();
      if (this.onToast) this.onToast('Комната закрыта: ' + id, 'info');
    } catch (e) { if (this.onToast) this.onToast(e.message); }
  },
};