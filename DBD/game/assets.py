# game/assets.py
"""Сканер папок с моделями и хранилище браузерных правок.

overrides.json хранит трансформ тела, переназначение клипов, поправки поз по
состояниям, вид от первого лица и якоря тела: переноска, крюк, лежачее положение.
"""
import json
import mimetypes
import re
from pathlib import Path

from django.conf import settings

MODEL_PRIORITY = ('.glb', '.gltf', '.fbx', '.obj')
ANIM_EXT = ('.fbx', '.glb', '.gltf')
TEX_EXT = ('.png', '.jpg', '.jpeg', '.webp')
OVERRIDE_FILE = 'overrides.json'

ENTITIES = (
    'survivor', 'monster_morok', 'monster_kapkan', 'monster_kolotun',
    'generator', 'pallet', 'locker', 'chest', 'totem', 'totem_hex',
    'hook', 'hatch', 'gate', 'window', 'tree', 'rock', 'grave', 'fence',
    'wall', 'ground', 'trap', 'lantern_post', 'shrine', 'cart', 'stump',
    'reed_clump', 'barrel', 'crate', 'bones',
)
GAME_STATES = (
    'idle', 'walk', 'run', 'crouch', 'crawl', 'attack', 'lunge', 'hit', 'down',
    'death', 'vault', 'interact', 'repair', 'heal', 'carry', 'carried',
    'hooked', 'stun', 'power', 'working', 'done', 'open',
)
ANIM_ALIASES = {
    'idle': ('idle', 'stand', 'breathing', 'ожидание'),
    'walk': ('walk', 'walking', 'ходьба'),
    'run': ('run', 'running', 'sprint', 'бег'),
    'crouch': ('crouch', 'sneak', 'присед'),
    'crawl': ('crawl', 'dying', 'ползание'),
    'attack': ('attack', 'slash', 'swing', 'punch', 'удар', 'атака'),
    'lunge': ('lunge', 'heavy', 'jump_attack', 'выпад'),
    'hit': ('hit', 'impact', 'damage', 'урон'),
    'down': ('down', 'fall', 'knock', 'падение'),
    'death': ('death', 'die', 'смерть'),
    'vault': ('vault', 'climb', 'jump', 'перелезание'),
    'interact': ('interact', 'use', 'pick', 'действие'),
    'repair': ('repair', 'fix', 'work', 'ремонт'),
    'heal': ('heal', 'mend', 'лечение'),
    'carry': ('carry', 'hold', 'нести'),
    'carried': ('carried', 'struggle', 'wiggle', 'вырывается'),
    'hooked': ('hooked', 'hang', 'хук'),
    'stun': ('stun', 'stunned', 'оглушение'),
    'power': ('power', 'ability', 'cast', 'сила'),
    'working': ('working', 'active', 'run_loop', 'работа'),
    'done': ('done', 'complete', 'finished', 'готово'),
    'open': ('open', 'открытие'),
}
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


def blank_fp():
    return {'x': 0., 'y': -2.06, 'z': .22, 'pitch': 0., 'yaw': 0., 'roll': 0.,
            'scale': 1., 'spread': 1., 'bob': 1., 'sway': 1., 'punch': 1.}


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
    p = {'ox': round(_num(raw.get('ox'), -8, 8, 0.), 3),
         'oy': round(_num(raw.get('oy'), -8, 8, 0.), 3),
         'oz': round(_num(raw.get('oz'), -8, 8, 0.), 3),
         'pitch': round(_num(raw.get('pitch'), -180, 180, 0.), 2),
         'yaw': round(_num(raw.get('yaw'), -180, 180, 0.), 2),
         'roll': round(_num(raw.get('roll'), -180, 180, 0.), 2),
         'scale': round(_num(raw.get('scale', 1), .2, 3, 1.), 3)}
    return None if p == blank_pose() else p


def _anchor(raw, kind):
    if not isinstance(raw, dict):
        return None
    b = blank_anchor(kind)
    a = {'ox': round(_num(raw.get('ox', b['ox']), -4, 4, b['ox']), 3),
         'oy': round(_num(raw.get('oy', b['oy']), -4, 5, b['oy']), 3),
         'oz': round(_num(raw.get('oz', b['oz']), -4, 4, b['oz']), 3),
         'pitch': round(_num(raw.get('pitch', b['pitch']), -180, 180, b['pitch']), 2),
         'yaw': round(_num(raw.get('yaw', b['yaw']), -180, 180, b['yaw']), 2),
         'roll': round(_num(raw.get('roll', b['roll']), -180, 180, b['roll']), 2)}
    return None if a == b else a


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
    clips = {}
    for st, name in (raw.get('clips') or {}).items():
        if st in GAME_STATES and isinstance(name, str) and name.strip():
            clips[st] = name.strip()[:120]
    if clips:
        out['clips'] = clips
    poses = {}
    for st, p in (raw.get('poses') or {}).items():
        if st in GAME_STATES:
            cleaned = _pose(p)
            if cleaned:
                poses[st] = cleaned
    if poses:
        out['poses'] = poses
    fp_raw = raw.get('fp')
    if isinstance(fp_raw, dict):
        b = blank_fp()
        fp = {'x': round(_num(fp_raw.get('x', b['x']), -4, 4, b['x']), 3),
              'y': round(_num(fp_raw.get('y', b['y']), -8, 4, b['y']), 3),
              'z': round(_num(fp_raw.get('z', b['z']), -4, 4, b['z']), 3),
              'pitch': round(_num(fp_raw.get('pitch'), -180, 180, 0.), 2),
              'yaw': round(_num(fp_raw.get('yaw'), -180, 180, 0.), 2),
              'roll': round(_num(fp_raw.get('roll'), -180, 180, 0.), 2),
              'scale': round(_num(fp_raw.get('scale', 1), .05, 6, 1.), 3),
              'spread': round(_num(fp_raw.get('spread', 1), 0, 3, 1.), 3),
              'bob': round(_num(fp_raw.get('bob', 1), 0, 3, 1.), 3),
              'sway': round(_num(fp_raw.get('sway', 1), 0, 3, 1.), 3),
              'punch': round(_num(fp_raw.get('punch', 1), 0, 3, 1.), 3)}
        if fp != b:
            out['fp'] = fp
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
                cleaned = clean_override(v)
                if key and cleaned and not is_default(cleaned):
                    out[key] = cleaned
            return out
    return {}


def save_override(entity, raw):
    key = KEY_RE.sub('', str(entity or ''))[:48]
    if not key:
        return None, 'не указано имя модели'
    data = load_overrides()
    cleaned = clean_override(raw)
    if cleaned is None or is_default(cleaned):
        data.pop(key, None)
    else:
        data[key] = cleaned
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


def _guess_state(stem):
    low = stem.lower().replace('-', '_').replace(' ', '_')
    for state, keys in ANIM_ALIASES.items():
        for k in keys:
            if k in low:
                return state
    return None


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
                    state = _guess_state(f.stem)
                    if state and state not in anims:
                        anims[state] = url + f.relative_to(root).as_posix()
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
        'states': list(GAME_STATES), 'aliases': ANIM_ALIASES,
        'roots': [str(r) for r, _ in roots()],
        'overrides': load_overrides(), 'writable': write_root() is not None,
        'defaults': {'fp': blank_fp(), 'carry': blank_anchor('carry'),
                     'hook': blank_anchor('hook'), 'lie': blank_anchor('lie'),
                     'pose': blank_pose()},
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