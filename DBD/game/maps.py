# game/maps.py
"""Storage and validation for editor-made worlds, including custom model props."""
import json
import re
import time
from pathlib import Path

from django.conf import settings

from .engine import DEFAULT_WORLD, prop_rects

MAP_DIR = Path(settings.BASE_DIR) / 'maps'
POINT_KEYS = ('gens', 'hooks', 'lockers', 'chests', 'totems', 'hatches', 'gates', 'spawn_s')
RECT_KEYS = ('walls', 'cover')
MAX_RECTS = 500
MAX_POINTS = 160
MAX_PROPS = 300


def _num(v, lo, hi, default=0.):
    try:
        f = float(v)
    except (TypeError, ValueError):
        return default
    if f != f or f in (float('inf'), float('-inf')):
        return default
    return max(lo, min(hi, f))


def sanitise(raw):
    if not isinstance(raw, dict):
        return json.loads(json.dumps(DEFAULT_WORLD))
    size = _num(raw.get('size', 100), 40, 200, 100.)
    out = {'name': str(raw.get('name') or 'Карта')[:48], 'size': size}
    for key in RECT_KEYS:
        items = []
        for it in (raw.get(key) or [])[:MAX_RECTS]:
            if not isinstance(it, dict):
                continue
            w = _num(it.get('w', 2), .2, size, 2.)
            h = _num(it.get('h', 2), .2, size, 2.)
            x = _num(it.get('x', 0), 0, size - w, 0.)
            z = _num(it.get('z', 0), 0, size - h, 0.)
            items.append({'x': round(x, 3), 'z': round(z, 3), 'w': round(w, 3), 'h': round(h, 3)})
        out[key] = items
    wins = []
    for it in (raw.get('windows') or [])[:80]:
        if not isinstance(it, dict):
            continue
        nx = _num(it.get('nx', 0), -1, 1, 0.)
        nz = _num(it.get('nz', 1), -1, 1, 1.)
        mag = (nx * nx + nz * nz) ** .5 or 1.
        wins.append({'x': round(_num(it.get('x', 0), 0, size, 0.), 3),
                     'z': round(_num(it.get('z', 0), 0, size, 0.), 3),
                     'nx': round(nx / mag, 4), 'nz': round(nz / mag, 4)})
    out['windows'] = wins
    pal = []
    for it in (raw.get('pallets') or [])[:80]:
        if not isinstance(it, dict):
            continue
        pal.append({'x': round(_num(it.get('x', 0), 0, size, 0.), 3),
                    'z': round(_num(it.get('z', 0), 0, size, 0.), 3),
                    'yaw': round(_num(it.get('yaw', 0), -360, 360, 0.), 1)})
    out['pallets'] = pal
    for key in POINT_KEYS:
        items = []
        for it in (raw.get(key) or [])[:MAX_POINTS]:
            if not isinstance(it, dict):
                continue
            items.append({'x': round(_num(it.get('x', 0), 0, size, 0.), 3),
                          'z': round(_num(it.get('z', 0), 0, size, 0.), 3)})
        out[key] = items
    props = []
    for it in (raw.get('props') or [])[:MAX_PROPS]:
        if not isinstance(it, dict):
            continue
        model = re.sub(r'[^A-Za-z0-9_\-]', '', str(it.get('model') or ''))[:48]
        if not model:
            continue
        props.append({
            'model': model,
            'x': round(_num(it.get('x', 0), 0, size, 0.), 3),
            'z': round(_num(it.get('z', 0), 0, size, 0.), 3),
            'yaw': round(_num(it.get('yaw', 0), -360, 360, 0.), 1),
            'scale': round(_num(it.get('scale', 1), .1, 8, 1.), 3),
            'solid': bool(it.get('solid')),
            'r': round(_num(it.get('r', .6), .15, 4, .6), 3),
        })
    out['props'] = props
    sk = raw.get('spawn_k') or {}
    out['spawn_k'] = {'x': round(_num(sk.get('x', size / 2), 0, size, size / 2), 3),
                      'z': round(_num(sk.get('z', size - 8), 0, size, size - 8), 3)}
    if not out['gens']:
        out['gens'] = [{'x': size * .1, 'z': size * .1}, {'x': size * .9, 'z': size * .9}]
    if not out['hooks']:
        out['hooks'] = [{'x': size * .5, 'z': size * .3}]
    if not out['gates']:
        out['gates'] = [{'x': 0, 'z': size / 2}, {'x': size, 'z': size / 2}]
    if not out['spawn_s']:
        out['spawn_s'] = [{'x': size / 2, 'z': 8}]
    if not out['hatches']:
        out['hatches'] = [{'x': size / 2, 'z': size / 2}]
    return out


def validate(world):
    W = sanitise(world)
    warns = []
    size = W['size']
    if len(W['gens']) < 4:
        warns.append('Генераторов меньше четырёх — испытание будет очень коротким.')
    if len(W['hooks']) < 2:
        warns.append('Хуков меньше двух — монстру будет неудобно.')
    if len(W['gates']) < 2:
        warns.append('Ворот меньше двух — побег возможен только через люк.')
    if len(W['spawn_s']) < 4:
        warns.append('Точек появления странников меньше четырёх — они появятся вплотную.')
    if len(W['pallets']) < 4:
        warns.append('Паллет мало — убежать от монстра будет тяжело.')
    for key in RECT_KEYS:
        for r in W[key]:
            if r['x'] < 0 or r['z'] < 0 or r['x'] + r['w'] > size or r['z'] + r['h'] > size:
                warns.append(f'Прямоугольник {key} выходит за границу карты.')
                break
    for w in W['windows']:
        on_wall = any(r['x'] - .8 <= w['x'] <= r['x'] + r['w'] + .8 and
                      r['z'] - .8 <= w['z'] <= r['z'] + r['h'] + .8 for r in W['walls'])
        if not on_wall:
            warns.append('Есть окно, не приставленное к стене — через него нельзя перелезть.')
            break
    solids = prop_rects(W)
    for p in W['props']:
        if not p['solid']:
            continue
        for s in solids:
            if s['x'] <= p['x'] <= s['x'] + s['w'] and s['z'] <= p['z'] <= s['z'] + s['h']:
                continue
        for sp in W['spawn_s'] + [W['spawn_k']]:
            if abs(sp['x'] - p['x']) < p['r'] + .6 and abs(sp['z'] - p['z']) < p['r'] + .6:
                warns.append('Твёрдая модель стоит на точке появления — там можно застрять.')
                break
    return warns


def ensure_dir():
    MAP_DIR.mkdir(parents=True, exist_ok=True)
    return MAP_DIR


def slug(name):
    base = re.sub(r'[^A-Za-z0-9А-Яа-яЁё _\-]', '', str(name or 'map')).strip()[:48] or 'map'
    return base


def list_maps():
    d = ensure_dir()
    out = []
    for p in sorted(d.glob('*.json')):
        try:
            data = json.loads(p.read_text('utf-8'))
        except (ValueError, OSError):
            continue
        out.append({'file': p.name, 'name': data.get('name') or p.stem,
                    'size': data.get('size', 100), 'mtime': p.stat().st_mtime,
                    'bytes': p.stat().st_size,
                    'counts': {k: len(data.get(k) or []) for k in ('walls', 'pallets', 'gens', 'hooks', 'props')}})
    return out


def load_map(file):
    p = ensure_dir() / Path(file).name
    if not p.is_file() or p.suffix != '.json':
        return None
    try:
        return sanitise(json.loads(p.read_text('utf-8')))
    except (ValueError, OSError):
        return None


def save_map(name, world):
    W = sanitise(world)
    W['name'] = slug(name or W.get('name'))
    W['saved'] = time.time()
    p = ensure_dir() / (W['name'] + '.json')
    p.write_text(json.dumps(W, ensure_ascii=False, indent=2), 'utf-8')
    return {'file': p.name, 'name': W['name'], 'world': W}


def delete_map(file):
    p = ensure_dir() / Path(file).name
    if p.is_file() and p.suffix == '.json':
        p.unlink()
        return True
    return False