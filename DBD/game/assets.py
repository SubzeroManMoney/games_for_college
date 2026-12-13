# game/assets.py
"""Scans the drop-in asset folders and describes what the client may load.

Two roots are merged, project-level `assets/` wins over the app's static copy:
    <project>/assets/...
    game/static/game/assets/...
Everything is optional. Missing pieces fall back to procedural stand-ins.
"""
import json
import mimetypes
import os
from pathlib import Path

from django.conf import settings

MODEL_PRIORITY = ('.glb', '.gltf', '.fbx', '.obj')
ANIM_EXT = ('.fbx', '.glb', '.gltf')
TEX_EXT = ('.png', '.jpg', '.jpeg', '.webp')

ENTITIES = (
    'survivor', 'monster_morok', 'monster_kapkan', 'monster_kolotun',
    'generator', 'pallet', 'locker', 'chest', 'totem', 'totem_hex',
    'hook', 'hatch', 'gate', 'window', 'tree', 'rock', 'grave', 'fence',
    'wall', 'ground', 'trap',
)

# Canonical animation states -> filename / clip-name fragments worth guessing.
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


def roots():
    out = []
    ext = getattr(settings, 'MOROK_ASSETS_DIR', None)
    if ext:
        out.append((Path(ext), '/assets/'))
    out.append((Path(settings.BASE_DIR) / 'game' / 'static' / 'game' / 'assets',
                settings.STATIC_URL + 'game/assets/'))
    return out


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
                    hits = sorted(folder.glob(f'*{ext}'))
                    hits = [h for h in hits if 'anim' not in h.parts]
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
    }


def resolve(rel):
    """Safe path lookup across the asset roots; returns Path or None."""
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