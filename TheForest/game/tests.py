"""Тесты: python manage.py test"""
import json, math, time
from asgiref.sync import async_to_sync
from channels.testing import WebsocketCommunicator
from django.test import Client, SimpleTestCase
from .services import constants as C, engine, world as W
from .services.constants import GameError
from .services.state import GAME, Game


class EngineTests(SimpleTestCase):
    def setUp(self):
        self.g = Game()
        self.pid = self.g.add_player("Герой")
        self.p = self.g.players[self.pid]

    def test_spawn_land(self):
        self.assertTrue(W.land(self.p["x"], self.p["z"], self.g.seed))

    def test_chunks_loaded(self):
        self.assertGreaterEqual(len(self.g.chunks), 25)

    def test_height_infinite(self):
        for x, z in [(500, 500), (-800, 300), (1200, -1200)]:
            h = W.height(x, z, self.g.seed)
            self.assertTrue(-10 < h < 10)

    def test_move_inertia(self):
        self.g.status = "playing"
        engine.set_input(self.g, self.p, {"mx": 0, "my": 1, "yaw": -math.pi / 2, "pitch": 0})
        x0 = self.p["x"]
        for _ in range(40):
            self.p["last_seen"] = time.time()
            engine.tick(self.g, C.DT)
        self.assertGreater(self.p["x"], x0 + 3)

    def test_jump(self):
        self.g.status = "playing"
        engine.handle_action(self.g, self.pid, {"type": "jump"})
        self.assertGreater(self.p["vy"], 0)
        ys = []
        for _ in range(60):
            self.p["last_seen"] = time.time()
            engine.tick(self.g, C.DT)
            ys.append(self.p["y"])
        self.assertGreater(max(ys), 0.8)
        self.assertEqual(ys[-1], 0.0)

    def test_gather(self):
        self.g.status = "playing"
        self.p["yaw"] = -math.pi / 2
        tree = None
        for ck in W.chunks_near(self.p["x"], self.p["z"], 6):
            for r in self.g.chunks.get(ck, ()):
                if r["k"] == 0 and r["a"]:
                    r["x"] = self.p["x"] + 1.5; r["z"] = self.p["z"]; tree = r; break
            if tree: break
        self.assertIsNotNone(tree)
        for _ in range(6):
            engine.handle_action(self.g, self.pid, {"type": "interact"}); self.g.clock += 0.5
        self.assertFalse(tree["a"])
        self.assertEqual(self.p["inv"]["wood"], 4)

    def test_craft_bench_gate(self):
        self.g.status = "playing"
        self.p["inv"].update(stick=2, stone=3, rope=1)
        with self.assertRaises(GameError):
            engine.handle_action(self.g, self.pid, {"type": "craft", "item": "axe"})
        self.p["inv"].update(wood=20, stone=20)
        engine.handle_action(self.g, self.pid, {"type": "build", "kind": "workbench", "x": self.p["x"] + 2, "z": self.p["z"]})
        engine.handle_action(self.g, self.pid, {"type": "craft", "item": "axe"})
        self.assertIn("axe", self.p["owned"])

    def test_bow(self):
        self.g.status = "playing"
        self.p["owned"].add("bow"); self.p["weapon"] = "bow"; self.p["inv"]["arrow"] = 2
        engine.handle_action(self.g, self.pid, {"type": "attack"})
        self.assertEqual(len(self.g.projectiles), 1)
        self.assertEqual(self.p["inv"]["arrow"], 1)

    def test_door(self):
        self.g.status = "playing"
        self.p["inv"].update(wood=20, rope=5)
        engine.handle_action(self.g, self.pid, {"type": "build", "kind": "door", "x": self.p["x"] + 2.5, "z": self.p["z"]})
        b = self.g.buildings[-1]
        self.assertFalse(b["open"])
        engine.handle_action(self.g, self.pid, {"type": "toggle_door"})
        self.assertTrue(b["open"])

    def test_armor(self):
        self.g.status = "playing"
        self.p["armor"] = "bone"
        engine._hurt(self.g, self.p, 50, "т")
        self.assertAlmostEqual(self.p["hp"], 70)

    def test_victory(self):
        self.g.status = "playing"
        self.g.nights = C.WIN_NIGHTS - 1; self.g.t = C.CYCLE - 0.001
        engine.tick(self.g, C.DT)
        self.assertEqual((self.g.status, self.g.result), ("finished", "victory"))

    def test_defeat(self):
        self.g.status = "playing"
        engine._die(self.g, self.p, "т")
        self.assertEqual(self.g.result, "defeat")

    def test_privacy(self):
        self.g.add_player("Друг")
        s = self.g.private_full(self.pid)
        ids = [e["id"] for e in s["players"]]
        self.assertEqual(ids.count(None), 1)
        json.dumps(s)

    def test_long_sim(self):
        self.g.status = "playing"
        self.p["my"] = 1.0
        for _ in range(1200):
            self.p["last_seen"] = time.time()
            engine.tick(self.g, C.DT)
        self.assertIn(self.g.status, ("playing", "finished"))


class RestTests(SimpleTestCase):
    def setUp(self):
        with GAME.lock:
            for pid in list(GAME.players):
                GAME.remove_player(pid)

    def test_join_state(self):
        c = Client()
        r = c.post("/api/join", data=json.dumps({"nick": "Вася"}), content_type="application/json")
        self.assertEqual(r.status_code, 200)
        pid = r.json()["player_id"]
        self.assertGreater(len(r.json()["state"]["resources"]), 50)
        self.assertEqual(c.get("/api/state", {"player_id": "nope"}).status_code, 403)
        with GAME.lock:
            GAME.remove_player(pid)


class WsTests(SimpleTestCase):
    def test_ws_flow(self):
        async def scenario():
            from forest.asgi import application
            from .services import loop as game_loop
            with GAME.lock:
                for pid in list(GAME.players):
                    GAME.remove_player(pid)
                pid = GAME.add_player("WS")
            comm = WebsocketCommunicator(application, f"/ws/game/?player_id={pid}")
            connected, _ = await comm.connect()
            self.assertTrue(connected)
            init = json.loads(await comm.receive_from(timeout=5))
            self.assertEqual(init["my_id"], pid)
            await comm.send_json_to({"type": "ping", "ts": 7})
            for _ in range(30):
                m = json.loads(await comm.receive_from(timeout=5))
                if m.get("type") == "pong":
                    self.assertEqual(m["ts"], 7); break
            await comm.send_json_to({"type": "start"})
            saw = False
            for _ in range(40):
                m = json.loads(await comm.receive_from(timeout=5))
                if m.get("type") == "state" and m.get("status") == "playing":
                    saw = True; break
            self.assertTrue(saw)
            await comm.disconnect()
            with GAME.lock:
                GAME.remove_player(pid)
            await game_loop.cancel_loop()
        async_to_sync(scenario)()