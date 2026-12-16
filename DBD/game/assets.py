# game/assets.py
"""Сканер папок, браузерные правки моделей, портрет, витрина и ростер."""
import json
import mimetypes
import re
from pathlib import Path

from django.conf import settings

MODEL_PRIORITY = ('.glb', '.gltf', '.fbx', '.obj')
ANIM_EXT = ('.fbx', '.glb', '.gltf')
TEX_EXT = ('.png', '.jpg', '.jpeg', '.webp')
OVERRIDE_FILE = 'overrides.json'
ROSTER_FILE = 'roster.json'

ENTITIES = (
    'survivor', 'monster_morok', 'monster_kapkan', 'monster_kolotun',
    'generator', 'pallet', 'locker', 'chest', 'totem', 'totem_hex',
    'hook', 'hatch', 'gate', 'window', 'tree', 'rock', 'grave', 'fence',
    'wall', 'ground', 'trap', 'lantern_post', 'shrine', 'cart', 'stump',
    'reed_clump', 'barrel', 'crate', 'bones',
)
GAME_STATES = (
    'idle', 'idle_menu', 'bow', 'walk', 'run', 'crouch', 'crawl',
    'veil_idle', 'veil_walk', 'veil_run', 'veil_enter', 'veil_exit',
    'attack', 'attack_in', 'attack_miss', 'attack_wipe', 'lunge', 'power',
    'power_charge', 'power_entry', 'power_exit',
    'hit', 'stun', 'down', 'getup', 'death', 'mori', 'land',
    'vault', 'interact', 'repair', 'heal', 'pickup', 'drop', 'grab',
    'carry', 'carry_idle', 'carry_walk', 'carry_walk_bk', 'carry_walk_l', 'carry_walk_r',
    'carry_attack', 'carried', 'hooked',
    'break', 'break_wall', 'damage_gen', 'close_hatch', 'kick_prop',
    'locker_grab', 'working', 'done', 'open',
)
STATE_GROUPS = (
    ('Ожидание', ('idle', 'idle_menu', 'bow')),
    ('Движение', ('walk', 'run', 'crouch', 'crawl', 'land', 'getup')),
    ('Пелена', ('veil_idle', 'veil_walk', 'veil_run', 'veil_enter', 'veil_exit')),
    ('Атака', ('attack', 'attack_in', 'attack_miss', 'attack_wipe', 'lunge', 'mori')),
    ('Сила', ('power', 'power_charge', 'power_entry', 'power_exit')),
    ('Урон', ('hit', 'stun', 'down', 'death')),
    ('Действия', ('vault', 'interact', 'repair', 'heal', 'pickup', 'drop', 'grab', 'locker_grab')),
    ('Переноска', ('carry', 'carry_idle', 'carry_walk', 'carry_walk_bk', 'carry_walk_l',
                   'carry_walk_r', 'carry_attack', 'carried', 'hooked')),
    ('Мир', ('break', 'break_wall', 'damage_gen', 'close_hatch', 'kick_prop', 'working', 'done', 'open')),
)
ANIM_ALIASES = {
    'idle': ('qk_idle', 'idle', 'stand', 'breathing', 'ожидание'),
    'idle_menu': ('idlemenulobby', 'idlemenu', 'menu_idle', 'lobby'),
    'bow': ('_bow', 'bow'),
    'walk': ('walkft', 'walkf', 'walking', 'walk', 'ходьба'),
    'run': ('run', 'sprint', 'бег'),
    'crouch': ('crouch', 'sneak', 'присед'),
    'crawl': ('crawl', 'ползание'),
    'veil_idle': ('veil_idle', 'idle_veil', 'portal_exit1', 'invisible_idle'),
    'veil_walk': ('veil_walk', 'walk_veil', 'portal_exit', 'invisible_walk'),
    'veil_run': ('veil_run', 'run_veil', 'invisible_run'),
    'veil_enter': ('portal_entry', 'veil_enter', 'cloak_on'),
    'veil_exit': ('portal_charge', 'veil_exit', 'cloak_off'),
    'attack': ('attack01_swing', 'attack01', 'slash', 'swing', 'punch', 'удар', 'атака'),
    'attack_in': ('attack01_in', 'attack_in'),
    'attack_miss': ('attack01_miss', 'attack_miss', 'miss'),
    'attack_wipe': ('attack01_wipe', 'wipe'),
    'lunge': ('pounce_hit', 'pounce', 'lunge', 'heavy', 'выпад'),
    'power': ('ability', 'cast', 'сила'),
    'power_charge': ('portal_charge', 'charge'),
    'power_entry': ('portal_entry', 'entry'),
    'power_exit': ('portal_exit', 'exit'),
    'hit': ('hit', 'impact', 'damage', 'урон'),
    'stun': ('stunned', 'stun', 'оглушение'),
    'down': ('qk_fall', 'fall', 'knock', 'падение'),
    'getup': ('fall2walk', 'getup', 'подъём'),
    'death': ('death', 'die', 'смерть'),
    'mori': ('mori', 'finisher'),
    'land': ('landlight', 'land'),
    'vault': ('grab_obstacles', 'vault', 'climb', 'перелезание'),
    'interact': ('interact', 'use', 'действие'),
    'repair': ('repair', 'fix', 'ремонт'),
    'heal': ('heal', 'mend', 'лечение'),
    'pickup': ('pickup', 'подбор'),
    'drop': ('qk_drop', 'drop'),
    'grab': ('grab_generic', 'grab'),
    'carry': ('carry', 'нести'),
    'carry_idle': ('carry_idle',),
    'carry_walk': ('carry_walkft', 'carry_walkf'),
    'carry_walk_bk': ('carry_walkbk',),
    'carry_walk_l': ('carry_walklt', 'carry_walkl'),
    'carry_walk_r': ('carry_walkrt', 'carry_walkr'),
    'carry_attack': ('carry_attack01_swing', 'carry_attack'),
    'carried': ('carried', 'struggle', 'wiggle', 'вырывается'),
    'hooked': ('hooked', 'hang', 'хук'),
    'break': ('destroy_pallet', 'break', 'слом'),
    'break_wall': ('destroy_wall',),
    'damage_gen': ('damage_generator', 'kick_gen'),
    'close_hatch': ('close_hatch',),
    'kick_prop': ('kickgnome', 'kickpumpkin', 'kick'),
    'locker_grab': ('grab_locker',),
    'working': ('working', 'active', 'run_loop', 'работа'),
    'done': ('done', 'complete', 'finished', 'готово'),
    'open': ('open', 'открытие'),
}

SURVIVORS = [
    {'id': 'scout', 'name': 'Дозорный', 'model': 'survivor', 'tint': '#4d6377', 'desc': 'Быстрые ноги, тихий шаг.'},
    {'id': 'medic', 'name': 'Полевой врач', 'model': 'survivor', 'tint': '#5e6b47', 'desc': 'Лечит себя и соседей быстрее.'},
    {'id': 'smith', 'name': 'Кузнец', 'model': 'survivor', 'tint': '#7a4e39', 'desc': 'Крепкие руки — ремонт спорится.'},
    {'id': 'seer', 'name': 'Знахарка', 'model': 'survivor', 'tint': '#5c4f66', 'desc': 'Чует беду раньше других.'},
]
KILLERS = [
    {'id': 'morok', 'name': 'Морок', 'model': 'monster_morok', 'power': 'veil', 'desc': 'Пелена гнёт пространство за собой.'},
    {'id': 'kapkan', 'name': 'Капканщик', 'model': 'monster_kapkan', 'power': 'traps', 'desc': 'Капканы калечат и держат.'},
    {'id': 'kolotun', 'name': 'Колотун', 'model': 'monster_kolotun', 'power': 'rush', 'desc': 'Налёт валит насмерть.'},
]

HEX = re.compile(r'^#[0-9a-fA-F]{6}$')
KEY_RE = re.compile(r'[^A-Za-z0-9_\-]')


def roots():
    out = []
    ext = getattr(settings, 'MOROK_ASSETS_DIR', None)
    if ext:
        out.append((Path(ext), '/assets/'))
    out.append((Path(settings.BASE_DIR) / 'game' / 'static' / 'game' / 'assets',
                settings.STATIC_URL + 'game/assets/'))
    return out


def write_root():
    for root, _ in roots():
        try:
            root.mkdir(parents=True, exist_ok=True)
            probe = root / '.write_probe'
            probe.write_text('ok', 'utf-8')
            probe.unlink()
            return root
        except OSError:
            continue
    return None


def _num(v, lo, hi, default=0.):
    try:
        f = float(v)
    except (TypeError, ValueError):
        return default
    if f != f or f in (float('inf'), float('-inf')):
        return default
    return max(lo, min(hi, f))


def _hex(v, default):
    s = str(v or '')
    return s if HEX.match(s) else default


def blank_fp():
    return {'x': 0., 'y': -2.06, 'z': .22, 'pitch': 0., 'yaw': 0., 'roll': 0.,
            'scale': 1., 'spread': 1., 'bob': 1., 'sway': 1., 'punch': 1.}


def blank_portrait():
    return {'yaw': 14., 'pitch': 4., 'dist': 2.5, 'fov': 30., 'aim': .62, 'frame': 0.,
            'scale': 1., 'ox': 0., 'oy': 0., 'oz': 0., 'key': 1., 'rim': 1.,
            'bg': 'forest', 'clip': '', 'keyColor': '#ffe0b4', 'rimColor': '#c4453f'}


def blank_stage():
    return {'yaw': 17., 'pitch': 5., 'dist': 3.1, 'fov': 34., 'aim': .56,
            'ox': 0., 'oy': 0., 'oz': 0., 'scale': 1., 'speed': 1.,
            'key': 1., 'rim': 1., 'spin': 0., 'clip': '',
            'keyColor': '#ffdcae', 'rimColor': '#c4453f'}


def blank_anchor(kind='carry'):
    if kind == 'hook':
        return {'ox': 0., 'oy': 0., 'oz': -.62, 'pitch': 6., 'yaw': 0., 'roll': 0.}
    if kind == 'lie':
        return {'ox': 0., 'oy': 0., 'oz': 0., 'pitch': 0., 'yaw': 0., 'roll': 0.}
    return {'ox': 0., 'oy': 1.35, 'oz': -.35, 'pitch': 78., 'yaw': 0., 'roll': 0.}


def blank_pose():
    return {'ox': 0., 'oy': 0., 'oz': 0., 'pitch': 0., 'yaw': 0., 'roll': 0., 'scale': 1.}


def _pose(raw):
    if not isinstance(raw, dict):
        return None
    p = {k: round(_num(raw.get(k, 1 if k == 'scale' else 0),
                      .2 if k == 'scale' else (-180 if k in ('pitch', 'yaw', 'roll') else -8),
                      3 if k == 'scale' else (180 if k in ('pitch', 'yaw', 'roll') else 8),
                      1 if k == 'scale' else 0.), 3) for k in blank_pose()}
    return None if p == blank_pose() else p


def _anchor(raw, kind):
    if not isinstance(raw, dict):
        return None
    b = blank_anchor(kind)
    a = {k: round(_num(raw.get(k, b[k]), -180 if k in ('pitch', 'yaw', 'roll') else -4,
                       180 if k in ('pitch', 'yaw', 'roll') else 5, b[k]), 3) for k in b}
    return None if a == b else a


def _clip_name(raw, key):
    v = raw.get(key)
    return str(v).strip()[:120] if isinstance(v, str) else ''


def _portrait(raw):
    if not isinstance(raw, dict):
        return None
    b = blank_portrait()
    p = {
        'yaw': round(_num(raw.get('yaw', b['yaw']), -180, 180, b['yaw']), 2),
        'pitch': round(_num(raw.get('pitch', b['pitch']), -60, 60, b['pitch']), 2),
        'dist': round(_num(raw.get('dist', b['dist']), .8, 12, b['dist']), 3),
        'fov': round(_num(raw.get('fov', b['fov']), 12, 70, b['fov']), 2),
        'aim': round(_num(raw.get('aim', b['aim']), 0, 1.2, b['aim']), 3),
        'frame': round(_num(raw.get('frame', 0), 0, 1, 0.), 4),
        'scale': round(_num(raw.get('scale', 1), .2, 3, 1.), 3),
        'ox': round(_num(raw.get('ox'), -3, 3, 0.), 3),
        'oy': round(_num(raw.get('oy'), -3, 3, 0.), 3),
        'oz': round(_num(raw.get('oz'), -3, 3, 0.), 3),
        'key': round(_num(raw.get('key', 1), 0, 3, 1.), 3),
        'rim': round(_num(raw.get('rim', 1), 0, 3, 1.), 3),
        'bg': raw.get('bg') if raw.get('bg') in ('forest', 'dark', 'ember') else 'forest',
        'clip': _clip_name(raw, 'clip'),
        'keyColor': _hex(raw.get('keyColor'), b['keyColor']),
        'rimColor': _hex(raw.get('rimColor'), b['rimColor']),
    }
    return None if p == b else p


def _stage(raw):
    if not isinstance(raw, dict):
        return None
    b = blank_stage()
    s = {
        'yaw': round(_num(raw.get('yaw', b['yaw']), -180, 180, b['yaw']), 2),
        'pitch': round(_num(raw.get('pitch', b['pitch']), -50, 70, b['pitch']), 2),
        'dist': round(_num(raw.get('dist', b['dist']), 1.2, 14, b['dist']), 3),
        'fov': round(_num(raw.get('fov', b['fov']), 14, 75, b['fov']), 2),
        'aim': round(_num(raw.get('aim', b['aim']), 0, 1.3, b['aim']), 3),
        'ox': round(_num(raw.get('ox'), -4, 4, 0.), 3),
        'oy': round(_num(raw.get('oy'), -3, 3, 0.), 3),
        'oz': round(_num(raw.get('oz'), -4, 4, 0.), 3),
        'scale': round(_num(raw.get('scale', 1), .2, 3, 1.), 3),
        'speed': round(_num(raw.get('speed', 1), 0, 3, 1.), 3),
        'key': round(_num(raw.get('key', 1), 0, 3, 1.), 3),
        'rim': round(_num(raw.get('rim', 1), 0, 3, 1.), 3),
        'spin': round(_num(raw.get('spin', 0), -.6, .6, 0.), 3),
        'clip': _clip_name(raw, 'clip'),
        'keyColor': _hex(raw.get('keyColor'), b['keyColor']),
        'rimColor': _hex(raw.get('rimColor'), b['rimColor']),
    }
    return None if s == b else s


def clean_override(raw):
    if not isinstance(raw, dict):
        return None
    tint = str(raw.get('tint') or '')
    out = {
        'yaw': round(_num(raw.get('yaw'), -360, 360, 0.), 2),
        'pitch': round(_num(raw.get('pitch'), -360, 360, 0.), 2),
        'roll': round(_num(raw.get('roll'), -360, 360, 0.), 2),
        'scale': round(_num(raw.get('scale', 1), .05, 20, 1.), 3),
        'ox': round(_num(raw.get('ox'), -60, 60, 0.), 3),
        'oy': round(_num(raw.get('oy'), -60, 60, 0.), 3),
        'oz': round(_num(raw.get('oz'), -60, 60, 0.), 3),
        'ground': bool(raw.get('ground', True)),
        'shadow': bool(raw.get('shadow', True)),
        'tint': tint if HEX.match(tint) else '',
    }
    clips = {st: str(n).strip()[:120] for st, n in (raw.get('clips') or {}).items()
             if st in GAME_STATES and isinstance(n, str) and n.strip()}
    if clips:
        out['clips'] = clips
    poses = {}
    for st, p in (raw.get('poses') or {}).items():
        if st in GAME_STATES:
            c = _pose(p)
            if c:
                poses[st] = c
    if poses:
        out['poses'] = poses
    fp_raw = raw.get('fp')
    if isinstance(fp_raw, dict):
        b = blank_fp()
        fp = {k: round(_num(fp_raw.get(k, b[k]), -180 if k in ('pitch', 'yaw', 'roll') else -8,
                            180 if k in ('pitch', 'yaw', 'roll') else 6, b[k]), 3) for k in b}
        if fp != b:
            out['fp'] = fp
    pr = _portrait(raw.get('portrait'))
    if pr:
        out['portrait'] = pr
    st = _stage(raw.get('stage'))
    if st:
        out['stage'] = st
    for kind in ('carry', 'hook', 'lie'):
        a = _anchor(raw.get(kind), kind)
        if a:
            out[kind] = a
    return out


def is_default(o):
    if not o:
        return True
    base = (abs(o['yaw']) < 1e-6 and abs(o['pitch']) < 1e-6 and abs(o['roll']) < 1e-6
            and abs(o['scale'] - 1) < 1e-6 and abs(o['ox']) < 1e-6
            and abs(o['oy']) < 1e-6 and abs(o['oz']) < 1e-6
            and o['ground'] and o['shadow'] and not o['tint'])
    return (base and not o.get('clips') and not o.get('poses') and not o.get('fp')
            and not o.get('portrait') and not o.get('stage')
            and not o.get('carry') and not o.get('hook') and not o.get('lie'))


def load_overrides():
    for root, _ in roots():
        p = root / OVERRIDE_FILE
        if not p.is_file():
            continue
        try:
            data = json.loads(p.read_text('utf-8'))
        except (ValueError, OSError):
            continue
        if isinstance(data, dict):
            out = {}
            for k, v in data.items():
                key = KEY_RE.sub('', str(k))[:48]
                c = clean_override(v)
                if key and c and not is_default(c):
                    out[key] = c
            return out
    return {}


def save_override(entity, raw):
    key = KEY_RE.sub('', str(entity or ''))[:48]
    if not key:
        return None, 'не указано имя модели'
    data = load_overrides()
    c = clean_override(raw)
    if c is None or is_default(c):
        data.pop(key, None)
    else:
        data[key] = c
    root = write_root()
    if root is None:
        return None, 'папка assets недоступна для записи'
    (root / OVERRIDE_FILE).write_text(json.dumps(data, ensure_ascii=False, indent=2), 'utf-8')
    return data, None


def reset_overrides():
    root = write_root()
    if root is None:
        return None, 'папка assets недоступна для записи'
    (root / OVERRIDE_FILE).write_text('{}', 'utf-8')
    return {}, None


def _clean_char(raw, killer):
    if not isinstance(raw, dict):
        return None
    cid = KEY_RE.sub('', str(raw.get('id') or ''))[:24]
    if not cid:
        return None
    tint = str(raw.get('tint') or '')
    out = {'id': cid, 'name': str(raw.get('name') or cid)[:28],
           'model': KEY_RE.sub('', str(raw.get('model') or ('monster_' + cid if killer else 'survivor')))[:48],
           'desc': str(raw.get('desc') or '')[:120],
           'tint': tint if HEX.match(tint) else ''}
    if killer:
        out['power'] = raw.get('power') if raw.get('power') in ('veil', 'traps', 'rush') else 'veil'
    return out


def load_roster():
    surv = [dict(s) for s in SURVIVORS]
    kill = [dict(k) for k in KILLERS]
    for root, _ in roots():
        p = root / ROSTER_FILE
        if not p.is_file():
            continue
        try:
            data = json.loads(p.read_text('utf-8'))
        except (ValueError, OSError):
            continue
        if not isinstance(data, dict):
            continue
        for key, base, killer in (('survivors', surv, False), ('killers', kill, True)):
            for raw in (data.get(key) or []):
                c = _clean_char(raw, killer)
                if not c:
                    continue
                hit = next((x for x in base if x['id'] == c['id']), None)
                if hit:
                    hit.update(c)
                else:
                    base.append(c)
        break
    return {'survivors': surv, 'killers': kill}


def save_roster(raw):
    if not isinstance(raw, dict):
        return None, 'битый ростер'
    out = {'survivors': [], 'killers': []}
    for key, killer in (('survivors', False), ('killers', True)):
        seen = set()
        for r in (raw.get(key) or [])[:64]:
            c = _clean_char(r, killer)
            if c and c['id'] not in seen:
                seen.add(c['id'])
                out[key].append(c)
    if not out['survivors'] or not out['killers']:
        return None, 'нужен хотя бы один выживший и один убийца'
    root = write_root()
    if root is None:
        return None, 'папка assets недоступна для записи'
    (root / ROSTER_FILE).write_text(json.dumps(out, ensure_ascii=False, indent=2), 'utf-8')
    return out, None


def _guess_state(stem):
    low = stem.lower().replace('-', '_').replace(' ', '_').replace('|', '_')
    if low.startswith('demo_'):
        low = low[5:]
    best = None
    for state, keys in ANIM_ALIASES.items():
        for k in keys:
            if k in low and (best is None or len(k) > best[1]):
                best = (state, len(k))
    return best[0] if best else None


def scan():
    entities, textures = {}, {}
    for root, url in roots():
        mdir = root / 'models'
        if mdir.is_dir():
            for ent in sorted(p.name for p in mdir.iterdir() if p.is_dir()):
                folder = mdir / ent
                model, fmt = None, None
                for ext in MODEL_PRIORITY:
                    hits = [h for h in sorted(folder.glob(f'*{ext}')) if 'anim' not in h.parts]
                    if hits:
                        pick = next((h for h in hits if h.stem.lower() in ('model', ent, 'mesh')), hits[0])
                        model, fmt = pick, ext.lstrip('.')
                        break
                anims = {}
                adir = folder / 'anim'
                pool = list(adir.glob('*')) if adir.is_dir() else []
                pool += [p for p in folder.glob('*') if p.suffix.lower() in ANIM_EXT
                         and p != model and p.stem.lower() not in ('model', ent, 'mesh')]
                for f in sorted(pool):
                    if f.suffix.lower() not in ANIM_EXT:
                        continue
                    st = _guess_state(f.stem)
                    if st and st not in anims:
                        anims[st] = url + f.relative_to(root).as_posix()
                cfg = {}
                cf = folder / 'entity.json'
                if cf.is_file():
                    try:
                        cfg = json.loads(cf.read_text('utf-8'))
                    except (ValueError, OSError):
                        cfg = {'error': 'entity.json повреждён'}
                entry = entities.setdefault(ent, {'anims': {}, 'config': {}})
                if model:
                    entry['model'] = url + model.relative_to(root).as_posix()
                    entry['format'] = fmt
                    entry['bytes'] = model.stat().st_size
                entry['anims'].update(anims)
                if cfg:
                    entry['config'].update(cfg)
        tdir = root / 'textures'
        if tdir.is_dir():
            for f in sorted(tdir.rglob('*')):
                if f.suffix.lower() in TEX_EXT:
                    textures[f.stem.lower()] = url + f.relative_to(root).as_posix()
    return {
        'entities': entities, 'textures': textures, 'known': list(ENTITIES),
        'states': list(GAME_STATES), 'state_groups': [list(g) for g in STATE_GROUPS],
        'aliases': ANIM_ALIASES, 'roots': [str(r) for r, _ in roots()],
        'overrides': load_overrides(), 'writable': write_root() is not None,
        'roster': load_roster(),
        'defaults': {'fp': blank_fp(), 'portrait': blank_portrait(), 'stage': blank_stage(),
                     'carry': blank_anchor('carry'), 'hook': blank_anchor('hook'),
                     'lie': blank_anchor('lie'), 'pose': blank_pose()},
    }


def resolve(rel):
    rel = rel.replace('\\', '/').lstrip('/')
    if '..' in rel.split('/'):
        return None
    for root, _ in roots():
        p = (root / rel).resolve()
        try:
            p.relative_to(root.resolve())
        except ValueError:
            continue
        if p.is_file():
            return p
    return None


def guess_type(path):
    return mimetypes.guess_type(str(path))[0] or 'application/octet-stream'


def folder_report():
    rows = []
    for root, url in roots():
        exists = root.is_dir()
        count = size = 0
        if exists:
            for p in root.rglob('*'):
                if p.is_file():
                    count += 1
                    size += p.stat().st_size
        rows.append({'path': str(root), 'url': url, 'exists': exists,
                     'files': count, 'mb': round(size / 1048576, 2)})
    return rows