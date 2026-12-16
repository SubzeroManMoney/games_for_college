// game/static/game/js/net.js
export const net = {
  ws: null, room: 'boloto', pid: null, offset: 0,
  onState: null, onSound: null, onJoined: null, onLost: null, onFail: null,
  onOpen: null, onBlocked: null, onRoomClosed: null, onDevDenied: null,
  _delay: 900, _timer: null, _ping: 0, _hb: null, _nick: null, _halt: false,

  connect(room) {
    this.room = room;
    if (this._timer) { clearTimeout(this._timer); this._timer = null; }
    if (this.ws) {
      this.ws.onopen = this.ws.onmessage = this.ws.onclose = this.ws.onerror = null;
      try { this.ws.close(); } catch (e) { /* уже закрыт */ }
      this.ws = null;
    }
    const scheme = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${scheme}//${location.host}/ws/morok/${room}/`);
    this.ws = ws;
    ws.onopen = () => {
      this._delay = 900;
      this._halt = false;
      if (this.onOpen) this.onOpen();
      this.sync();
      if (this.pid) this.send({ type: 'rejoin', player_id: this.pid });
      else if (this._nick) this.send({ type: 'join', nick: this._nick });
      if (!this._hb) this._hb = setInterval(() => this.sync(), 4000);
    };
    ws.onmessage = ev => {
      let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
      if (m.type === 'state') this.onState && this.onState(m.snapshot);
      else if (m.type === 'sound') this.onSound && this.onSound(m.sound, m.x, m.z);
      else if (m.type === 'joined') {
        this.pid = m.player_id;
        localStorage.setItem('morok.pid', this.pid);
        localStorage.setItem('morok.room', this.room);
        this.onJoined && this.onJoined(m.snapshot);
      } else if (m.type === 'pong') {
        if (m.echo) {
          const rtt = Date.now() / 1000 - m.echo;
          this.offset = (m.t + rtt / 2) - Date.now() / 1000;
        }
      } else if (m.type === 'join_error') { this._nick = null; this.onFail && this.onFail(m.error); }
      else if (m.type === 'dev_denied') { this.onDevDenied && this.onDevDenied(m.error); }
      else if (m.type === 'rejoin_failed') {
        localStorage.removeItem('morok.pid');
        this.pid = null;
        this.onLost && this.onLost();
      } else if (m.type === 'banned') {
        this._halt = true; this._nick = null; this.pid = null;
        localStorage.removeItem('morok.pid');
        this.onBlocked && this.onBlocked('Доступ закрыт: ' + (m.reason || 'бан'));
      } else if (m.type === 'kicked') {
        this._halt = true; this._nick = null; this.pid = null;
        localStorage.removeItem('morok.pid');
        this.onBlocked && this.onBlocked('Отключён оператором: ' + (m.reason || ''));
      } else if (m.type === 'room_closed') {
        this._halt = true; this._nick = null; this.pid = null;
        localStorage.removeItem('morok.pid');
        this.onRoomClosed && this.onRoomClosed(m.reason || 'комната закрыта');
      }
    };
    ws.onclose = () => {
      if (this._hb) { clearInterval(this._hb); this._hb = null; }
      if (this._halt) { this._halt = false; return; }
      this.onLost && this.onLost('Связь с болотом оборвалась. Возвращаемся…');
      this._timer = setTimeout(() => this.connect(this.room), this._delay);
      this._delay = Math.min(this._delay * 2, 9000);
    };
    ws.onerror = () => { /* переподключение делает onclose */ };
  },

  join(nick, room) { this._nick = nick; this.connect(room); },
  send(o) { if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(o)); },
  sync() {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this._ping = Date.now() / 1000;
      this.send({ type: 'ping', t: this._ping });
    }
  },
  serverNow() { return Date.now() / 1000 + this.offset; },
};