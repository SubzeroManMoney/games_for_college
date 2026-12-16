# game/admin.py
"""Панель управления МОРОКом.

Учётные данные владельца лежат здесь открытым текстом — правьте под себя.
Вход: Ctrl+Shift+A (или ?admin=1). Права выдаются пользователям из панели.

  view   — видеть подключения, комнаты, журнал
  models — править трансформы, позы и вид от первого лица
  maps   — управлять файлами карт
  users  — создавать пользователей и менять права
  bans   — банить и разбанивать IP
  kick   — отключать игроков и закрывать комнаты
  dev    — песочница: noclip, god, телепорты, управление миром
"""
import asyncio
import hashlib
import hmac
import ipaddress
import json
import re
import secrets
import socket
import time
from pathlib import Path

from django.conf import settings

# ── владелец сервера: поменяйте эти две строки ────────────────────────────────
ADMIN_LOGIN = 'sabzirko'
ADMIN_PASSWORD = 'QwErTyUiOp645725'
# ──────────────────────────────────────────────────────────────────────────────

SESSION_TTL = 12 * 3600
DATA_DIR = Path(settings.BASE_DIR) / 'serverdata'
DATA_FILE = DATA_DIR / 'admin.json'
PERMS = ('view', 'models', 'maps', 'users', 'bans', 'kick', 'dev')
PERM_LABEL = {
    'view': 'Наблюдение', 'models': 'Модели', 'maps': 'Карты',
    'users': 'Пользователи', 'bans': 'Баны', 'kick': 'Отключение и комнаты',
    'dev': 'Песочница',
}
LOGIN_RE = re.compile(r'^[A-Za-z0-9_.\-]{3,24}$')

_sessions = {}
_connections = {}
_host_cache = {}


def _now():
    return time.time()


def _load():
    try:
        data = json.loads(DATA_FILE.read_text('utf-8'))
    except (OSError, ValueError):
        data = {}
    data.setdefault('users', [])
    data.setdefault('bans', [])
    data.setdefault('log', [])
    return data


def _save(data):
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    data['log'] = data['log'][-500:]
    DATA_FILE.write_text(json.dumps(data, ensure_ascii=False, indent=2), 'utf-8')


def _hash(pw, salt):
    return hashlib.sha256((salt + '|' + pw).encode('utf-8')).hexdigest()


def _clean_perms(raw):
    if isinstance(raw, dict):
        return {p: bool(raw.get(p)) for p in PERMS}
    if isinstance(raw, (list, tuple)):
        return {p: p in raw for p in PERMS}
    return {p: False for p in PERMS}


def _profile(login, perms, root=False, uid='root'):
    return {'id': uid, 'login': login, 'root': root, 'perms': perms, 'perm_labels': PERM_LABEL}


def root_profile():
    return _profile(ADMIN_LOGIN, {p: True for p in PERMS}, True)


def log_event(kind, text, by='система'):
    data = _load()
    data['log'].append({'t': _now(), 'kind': kind, 'text': text, 'by': by})
    _save(data)


def client_ip(scope):
    headers = dict(scope.get('headers') or {})
    fwd = headers.get(b'x-forwarded-for', b'').decode('latin-1')
    if fwd:
        first = fwd.split(',')[0].strip()
        if first:
            return first
    real = headers.get(b'x-real-ip', b'').decode('latin-1').strip()
    if real:
        return real
    peer = scope.get('client') or ('0.0.0.0', 0)
    return peer[0] or '0.0.0.0'


def _is_local(ip):
    try:
        a = ipaddress.ip_address(ip)
        return a.is_private or a.is_loopback or a.is_link_local
    except ValueError:
        return False


async def resolve_host(ip):
    if ip in _host_cache:
        return _host_cache[ip]
    name = ''
    if _is_local(ip):
        try:
            loop = asyncio.get_event_loop()
            name = await asyncio.wait_for(
                loop.run_in_executor(None, lambda: socket.gethostbyaddr(ip)[0]), timeout=1.2)
        except Exception:
            name = ''
    _host_cache[ip] = name
    return name


def conn_open(cid, ip, room, scope):
    headers = dict(scope.get('headers') or {})
    ua = headers.get(b'user-agent', b'').decode('latin-1', 'replace')
    _connections[cid] = {'id': cid, 'ip': ip, 'room': room, 'nick': '', 'slot': None,
                         'ua': ua, 'host': _host_cache.get(ip, ''), 'device': {},
                         'at': _now(), 'seen': _now(), 'msgs': 0}
    return _connections[cid]


def conn_touch(cid, **kw):
    c = _connections.get(cid)
    if not c:
        return
    c['seen'] = _now()
    c['msgs'] += 1
    for k in ('nick', 'slot', 'room', 'pid'):
        if k in kw and kw[k] is not None:
            c[k] = kw[k]
    if isinstance(kw.get('device'), dict):
        c['device'] = {k: str(v)[:120] for k, v in list(kw['device'].items())[:14]}


def conn_close(cid):
    _connections.pop(cid, None)


def conn_list():
    out = []
    for c in _connections.values():
        d = dict(c)
        d['idle'] = round(_now() - c['seen'], 1)
        d['online'] = round(_now() - c['at'], 1)
        out.append(d)
    out.sort(key=lambda x: -x['at'])
    return out


def banned(ip):
    now = _now()
    for b in _load()['bans']:
        if b['ip'] == ip and (not b['until'] or b['until'] > now):
            return b
    return None


def sweep_bans():
    data = _load()
    now = _now()
    keep = [b for b in data['bans'] if not b['until'] or b['until'] > now]
    if len(keep) != len(data['bans']):
        data['bans'] = keep
        _save(data)


def login(login_name, password, ip):
    login_name = (login_name or '').strip()
    password = password or ''
    if hmac.compare_digest(login_name, ADMIN_LOGIN) and hmac.compare_digest(password, ADMIN_PASSWORD):
        prof = root_profile()
    else:
        data = _load()
        u = next((x for x in data['users'] if x['login'].lower() == login_name.lower()), None)
        if not u or not hmac.compare_digest(_hash(password, u['salt']), u['hash']):
            log_event('auth', f'Неудачный вход «{login_name}» с {ip}')
            return None, 'Неверный логин или пароль'
        prof = _profile(u['login'], u['perms'], False, u['id'])
        u['last'] = _now()
        _save(data)
    token = secrets.token_urlsafe(32)
    _sessions[token] = {'profile': prof, 'at': _now(), 'ip': ip}
    log_event('auth', f'Вход «{prof["login"]}» с {ip}', prof['login'])
    return token, prof


def logout(token):
    s = _sessions.pop(token, None)
    if s:
        log_event('auth', f'Выход «{s["profile"]["login"]}»', s['profile']['login'])


def whoami(token):
    if not token:
        return None
    s = _sessions.get(token)
    if not s:
        return None
    if _now() - s['at'] > SESSION_TTL:
        _sessions.pop(token, None)
        return None
    s['at'] = _now()
    return s['profile']


def can(token, perm):
    p = whoami(token)
    return bool(p and (p['root'] or p['perms'].get(perm)))


def require(token, perm):
    p = whoami(token)
    if not p:
        return None, 'Нужен вход в панель'
    if not (p['root'] or p['perms'].get(perm)):
        return None, f'Нет права «{PERM_LABEL.get(perm, perm)}»'
    return p, None


def users_list(token):
    p, err = require(token, 'view')
    if err:
        return None, err
    data = _load()
    return [dict(root_profile(), created=0, last=0)] + [
        {'id': u['id'], 'login': u['login'], 'root': False, 'perms': u['perms'],
         'created': u.get('created', 0), 'last': u.get('last', 0)} for u in data['users']], None


def user_create(token, login_name, password, perms):
    p, err = require(token, 'users')
    if err:
        return None, err
    login_name = (login_name or '').strip()
    if not LOGIN_RE.match(login_name):
        return None, 'Логин: 3–24 символа, буквы/цифры/._-'
    if len(password or '') < 4:
        return None, 'Пароль от 4 символов'
    if login_name.lower() == ADMIN_LOGIN.lower():
        return None, 'Этот логин занят владельцем'
    data = _load()
    if any(u['login'].lower() == login_name.lower() for u in data['users']):
        return None, 'Такой пользователь уже есть'
    salt = secrets.token_hex(8)
    u = {'id': secrets.token_hex(6), 'login': login_name, 'salt': salt,
         'hash': _hash(password, salt), 'perms': _clean_perms(perms),
         'created': _now(), 'last': 0}
    data['users'].append(u)
    _save(data)
    log_event('users', f'Создан пользователь «{login_name}»', p['login'])
    return {'id': u['id'], 'login': u['login'], 'perms': u['perms']}, None


def user_update(token, uid, perms=None, password=None):
    p, err = require(token, 'users')
    if err:
        return None, err
    data = _load()
    u = next((x for x in data['users'] if x['id'] == uid), None)
    if not u:
        return None, 'Пользователь не найден'
    if perms is not None:
        u['perms'] = _clean_perms(perms)
    if password:
        if len(password) < 4:
            return None, 'Пароль от 4 символов'
        u['salt'] = secrets.token_hex(8)
        u['hash'] = _hash(password, u['salt'])
    _save(data)
    for s in _sessions.values():
        if s['profile']['id'] == uid:
            s['profile']['perms'] = u['perms']
    log_event('users', f'Изменён пользователь «{u["login"]}»', p['login'])
    return {'id': u['id'], 'login': u['login'], 'perms': u['perms']}, None


def user_delete(token, uid):
    p, err = require(token, 'users')
    if err:
        return None, err
    data = _load()
    u = next((x for x in data['users'] if x['id'] == uid), None)
    if not u:
        return None, 'Пользователь не найден'
    data['users'] = [x for x in data['users'] if x['id'] != uid]
    _save(data)
    for tok, s in list(_sessions.items()):
        if s['profile']['id'] == uid:
            _sessions.pop(tok, None)
    log_event('users', f'Удалён пользователь «{u["login"]}»', p['login'])
    return {'ok': True}, None


def ban_add(token, ip, reason, minutes):
    p, err = require(token, 'bans')
    if err:
        return None, err
    ip = (ip or '').strip()
    try:
        ipaddress.ip_address(ip)
    except ValueError:
        return None, 'Не похоже на IP-адрес'
    data = _load()
    data['bans'] = [b for b in data['bans'] if b['ip'] != ip]
    try:
        mins = max(0, int(minutes or 0))
    except (TypeError, ValueError):
        mins = 0
    b = {'ip': ip, 'reason': (reason or 'без причины')[:120], 'by': p['login'],
         'at': _now(), 'until': (_now() + mins * 60) if mins else 0}
    data['bans'].append(b)
    _save(data)
    log_event('bans', f'Забанен {ip} ({b["reason"]})', p['login'])
    return b, None


def ban_remove(token, ip):
    p, err = require(token, 'bans')
    if err:
        return None, err
    data = _load()
    before = len(data['bans'])
    data['bans'] = [b for b in data['bans'] if b['ip'] != ip]
    _save(data)
    if len(data['bans']) == before:
        return None, 'Такого бана нет'
    log_event('bans', f'Разбанен {ip}', p['login'])
    return {'ok': True}, None


async def kick(token, cid, reason):
    p, err = require(token, 'kick')
    if err:
        return None, err
    c = _connections.get(cid)
    if not c:
        return None, 'Подключение не найдено'
    from channels.layers import get_channel_layer
    layer = get_channel_layer()
    try:
        await layer.send(cid, {'type': 'admin_kick', 'reason': (reason or 'отключён оператором')[:120]})
    except Exception:
        return None, 'Не удалось отправить команду'
    log_event('kick', f'Отключён {c.get("nick") or "?"} ({c["ip"]})', p['login'])
    return {'ok': True}, None


async def close_room(token, rid, reason):
    p, err = require(token, 'kick')
    if err:
        return None, err
    from .engine import engine
    ok = await engine.close_room(rid, (reason or 'комната закрыта оператором')[:120])
    if not ok:
        return None, 'Комната не найдена'
    log_event('rooms', f'Закрыта комната «{rid}»', p['login'])
    return {'ok': True}, None


def rooms_view():
    from .engine import engine
    out = []
    for rid, r in engine.rooms.items():
        out.append({
            'id': rid, 'phase': r.phase, 'map': r.world.get('name'),
            'difficulty': r.difficulty, 'tick': r.tick,
            'frozen': r.frozen, 'world_speed': r.world_speed, 'gen_speed': r.gen_speed,
            'connected': sum(1 for a in r.actors.values() if a.chan),
            'people': [{'nick': a.nick, 'slot': a.slot, 'team': a.team,
                        'host': a.id == r.host, 'killer': a.id == r.killer,
                        'hp': a.hp, 'dead': a.dead, 'escaped': a.escaped,
                        'online': bool(a.chan), 'x': round(a.x, 1), 'z': round(a.z, 1)}
                       for a in r.actors.values()],
        })
    return out


def state(token):
    p = whoami(token)
    if not p:
        return None, 'Нужен вход'
    sweep_bans()
    data = _load()
    return {
        'me': p, 'perm_labels': PERM_LABEL,
        'users': [dict(root_profile(), created=0, last=0)] + [
            {'id': u['id'], 'login': u['login'], 'root': False, 'perms': u['perms'],
             'created': u.get('created', 0), 'last': u.get('last', 0)} for u in data['users']],
        'bans': data['bans'], 'connections': conn_list(), 'rooms': rooms_view(),
        'log': list(reversed(data['log'][-160:])),
        'server': {'time': _now(), 'sessions': len(_sessions)},
    }, None