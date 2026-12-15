# game/assets.py
"""Scans drop-in asset folders and describes what the client may load.

Two roots are merged, project-level `assets/` wins over the app's static copy:
    <project>/assets/...
    game/static/game/assets/...
Everything is optional; missing pieces fall back to procedural stand-ins.

`overrides.json` stores browser-made transforms (rotation, scale, offset, tint,
shadows) so a model can be fixed without touching the source file.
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


def clean_override(raw):
    if not isinstance(raw, dict):
        return None
    tint = str(raw.get('tint') or '')
    return {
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


def is_default(o):
    return (not o or (abs(o['yaw']) < 1e-6 and abs(o['pitch']) < 1e-6 and abs(o['roll']) < 1e-6
                      and abs(o['scale'] - 1) < 1e-6 and abs(o['ox']) < 1e-6
                      and abs(o['oy']) < 1e-6 and abs(o['oz']) < 1e-6
                      and o['ground'] and o['shadow'] and not o['tint']))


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
                key = re.sub(r'[^A-Za-z0-9_\-]', '', str(k))[:48]
                cleaned = clean_override(v)
                if key and cleaned and not is_default(cleaned):
                    out[key] = cleaned
            return out
    return {}


def save_override(entity, raw):
    key = re.sub(r'[^A-Za-z0-9_\-]', '', str(entity or ''))[:48]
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
        'entities': entities,
        'textures': textures,
        'known': list(ENTITIES),
        'aliases': ANIM_ALIASES,
        'roots': [str(r) for r, _ in roots()],
        'overrides': load_overrides(),
        'writable': write_root() is not None,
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
        count = 0
        size = 0
        if exists:
            for p in root.rglob('*'):
                if p.is_file():
                    count += 1
                    size += p.stat().st_size
        rows.append({'path': str(root), 'url': url, 'exists': exists,
                     'files': count, 'mb': round(size / 1048576, 2)})
    return rows