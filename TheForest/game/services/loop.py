import asyncio, logging, time
from channels.layers import get_channel_layer
from . import constants as C
from . import engine
from .state import GAME

log = logging.getLogger("game.loop")
_task = None


async def ensure_loop():
    global _task
    if _task is None or _task.done():
        _task = asyncio.get_running_loop().create_task(_run())


async def cancel_loop():
    global _task
    if _task is not None:
        _task.cancel()
        _task = None


async def _run():
    layer = get_channel_layer()
    tick_n = 0
    last_res, last_bld, last_ter, last_keys = -1, -1, -1, None
    while True:
        start = time.monotonic()
        with GAME.lock:
            try:
                engine.tick(GAME, C.DT)
            except Exception:
                log.exception("tick failed")
            events = GAME.pop_events()
            payload = None
            tick_n += 1
            if tick_n % C.BROADCAST_EVERY == 0:
                payload = GAME.public_snapshot()
                res = payload.pop("_res")
                keys = payload.get("res_keys")
                if GAME.res_rev != last_res or keys != last_keys:
                    payload["resources"] = [[r["id"], r["k"], round(r["x"], 2), round(r["z"], 2), r["hp"], 1 if r["a"] else 0] for r in res]
                    last_res, last_keys = GAME.res_rev, keys
                if GAME.bld_rev != last_bld:
                    payload["buildings"] = GAME.buildings_payload()
                    last_bld = GAME.bld_rev
                if GAME.terrain_rev != last_ter:
                    last_ter = GAME.terrain_rev
        if payload is not None:
            await layer.group_send("game", {"type": "game.state", "payload": payload})
        for ev in events:
            await layer.group_send("game", {"type": "game.event", "payload": ev})
        await asyncio.sleep(max(0.001, C.DT - (time.monotonic() - start)))