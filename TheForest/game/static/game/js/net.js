export const net = {
  pid: null, ws: null, handlers: {}, backoff: 1000, closedByUser: false, pingTimer: null,
  init(handlers) { this.handlers = handlers; },
  async join(nick) {
    const r = await fetch("/api/join", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ nick }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || "Сервер недоступен");
    this.pid = d.player_id; localStorage.setItem("forest_pid", this.pid);
    return d.state;
  },
  async fetchState(pid) {
    const r = await fetch("/api/state?player_id=" + encodeURIComponent(pid));
    if (r.status === 403) return null;
    if (!r.ok) throw new Error("Сервер недоступен");
    return r.json();
  },
  connect(pid) { this.pid = pid; this.closedByUser = false; this.backoff = 1000; this._open(); },
  _open() {
    if (this.closedByUser || !this.pid) return;
    const proto = location.protocol === "https:" ? "wss" : "ws";
    const ws = new WebSocket(`${proto}://${location.host}/ws/game/?player_id=${encodeURIComponent(this.pid)}`);
    this.ws = ws;
    ws.onopen = () => {
      this.backoff = 1000; this.handlers.conn?.(true);
      clearInterval(this.pingTimer);
      this.pingTimer = setInterval(() => this.send({ type: "ping", ts: performance.now() }), 5000);
      this.send({ type: "ping", ts: performance.now() });
    };
    ws.onmessage = (e) => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.type === "state") this.handlers.state?.(m);
      else if (m.type === "event") this.handlers.event?.(m);
      else if (m.type === "error") this.handlers.error?.(m.error);
      else if (m.type === "pong") this.handlers.pong?.(performance.now() - (m.ts || performance.now()));
      else if (m.type === "fatal") this.handlers.fatal?.(m.error);
    };
    ws.onclose = (e) => {
      clearInterval(this.pingTimer);
      if (this.closedByUser) return;
      this.handlers.conn?.(false);
      if (e.code === 4003) return;
      setTimeout(() => this._open(), this.backoff);
      this.backoff = Math.min(this.backoff * 2, 10000);
    };
    ws.onerror = () => ws.close();
  },
  send(obj) { if (this.ws && this.ws.readyState === WebSocket.OPEN) { this.ws.send(JSON.stringify(obj)); return true; } return false; },
  logout() {
    this.closedByUser = true; clearInterval(this.pingTimer);
    try { this.ws?.close(); } catch {}
    this.ws = null; this.pid = null; localStorage.removeItem("forest_pid");
  },
};