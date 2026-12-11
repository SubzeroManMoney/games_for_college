"""Константы The Forest 3D (метры). Бесконечный мир, большой крафт/стройка."""
import math

CH = 24.0
WATER_Y = -0.6
LAND_MIN = WATER_Y + 0.25
VIEW_CHUNKS = 2

DT = 1.0 / 20.0
BROADCAST_EVERY = 2
MAX_PLAYERS = 8
MIN_START = 1
STALE = 30.0

DAY_LEN = 120.0
NIGHT_LEN = 80.0
CYCLE = DAY_LEN + NIGHT_LEN
START_T = 10.0
WIN_NIGHTS = 7

WALK = 4.3
SPRINT = 7.0
CROUCH = 2.0
PR = 0.42
EYE = 1.66
EYE_CROUCH = 1.0
GRAVITY = 22.0
JUMP_V = 7.2
ACCEL = 14.0
STAM_DRAIN = 20.0
STAM_REGEN = 15.0
EXHAUST_RECOVER = 20.0
HUNGER_DECAY = 0.30
STARVE_DPS = 1.2

FIRE_HEAL = 2.0
FIRE_RADIUS = 6.0
INTERACT_RANGE = 3.2
INTERACT_CD = 0.32
BUILD_RANGE = 6.5
BUILD_CD = 0.22
EAT_CD = 0.4
CHAT_CD = 0.6

# 0 сосна, 1 камень, 2 куст, 3 ящик, 4 папоротник, 5 валежник, 6 берёза, 7 кости, 8 валун
RES_HP   = [6, 6, 1, 1, 1, 4, 5, 1, 10]
RES_R    = [0.38, 0.95, 0.0, 0.62, 0.0, 0.7, 0.34, 0.0, 1.4]
REGROW   = {0: 150, 1: 180, 2: 70, 4: 50, 5: 200, 6: 150, 8: 240}
RES_YIELD = {
    0: [("wood", 4), ("resin", 1)],
    1: [("stone", 4)],
    2: [("berries", 3), ("fiber", 2)],
    3: [("cloth", 3), ("rope", 2), ("berries", 2)],
    4: [("fiber", 3)],
    5: [("wood", 3), ("stick", 2)],
    6: [("wood", 3), ("fiber", 2)],
    7: [("bone", 3)],
    8: [("stone", 8)],
}
RES_NAMES = {0: "Сосна", 1: "Камень", 2: "Куст", 3: "Ящик", 4: "Папоротник",
             5: "Валежник", 6: "Берёза", 7: "Кости", 8: "Валун"}

WEAPONS = {
    "fists":     {"dmg": 5,  "range": 2.0, "arc": 1.6, "cd": 0.40, "gather": 1, "kind": "melee"},
    "stone_axe": {"dmg": 10, "range": 2.3, "arc": 1.4, "cd": 0.50, "gather": 2, "kind": "melee"},
    "axe":       {"dmg": 18, "range": 2.5, "arc": 1.4, "cd": 0.48, "gather": 3, "kind": "melee"},
    "club":      {"dmg": 14, "range": 2.4, "arc": 1.5, "cd": 0.55, "gather": 1, "kind": "melee"},
    "spear":     {"dmg": 26, "range": 3.4, "arc": 0.9, "cd": 0.62, "gather": 1, "kind": "melee"},
    "bow":       {"dmg": 30, "range": 60,  "arc": 0.2, "cd": 0.9,  "gather": 1, "kind": "bow"},
    "torch":     {"dmg": 8,  "range": 2.2, "arc": 1.6, "cd": 0.5,  "gather": 1, "kind": "melee"},
}
ARMOR = {"none": 1.0, "cloth": 0.8, "bone": 0.6}

RECIPES = {
    "stick":       {"cost": {"wood": 1},                    "give": {"stick": 2},  "needs": None,   "icon": "🥢", "name": "Палки",        "desc": "основа всего"},
    "rope":        {"cost": {"fiber": 3},                   "give": {"rope": 1},   "needs": None,   "icon": "🪢", "name": "Верёвка",      "desc": "из волокон"},
    "cloth":       {"cost": {"fiber": 5},                   "give": {"cloth": 1},  "needs": None,   "icon": "🧵", "name": "Ткань",        "desc": "сплетите волокна"},
    "leather":     {"cost": {"hide": 2},                    "give": {"leather": 1},"needs": None,   "icon": "🟫", "name": "Кожа",         "desc": "выделанная шкура"},
    "bandage":     {"cost": {"cloth": 2},                   "give": {"bandage": 1},"needs": None,   "icon": "🩹", "name": "Бинт",         "desc": "+40 ❤️ (H)"},
    "medkit":      {"cost": {"cloth": 2, "berries": 2, "resin": 1}, "give": {"medkit": 1}, "needs": "bench", "icon": "⛑️", "name": "Аптечка", "desc": "+75 ❤️"},
    "stone_axe":   {"cost": {"stick": 1, "stone": 2, "rope": 1}, "give": {"weapon:stone_axe": 1}, "needs": None, "icon": "🪓", "name": "Каменный топор", "desc": "добыча ×2 · урон 10"},
    "axe":         {"cost": {"stick": 2, "stone": 3, "rope": 1}, "give": {"weapon:axe": 1}, "needs": "bench", "icon": "🪓", "name": "Топор", "desc": "добыча ×3 · урон 18"},
    "club":        {"cost": {"stick": 2, "rope": 1},        "give": {"weapon:club": 1}, "needs": None, "icon": "🏏", "name": "Дубина", "desc": "урон 14"},
    "spear":       {"cost": {"stick": 2, "stone": 2, "rope": 1}, "give": {"weapon:spear": 1}, "needs": None, "icon": "🗡️", "name": "Копьё", "desc": "урон 26 · далеко"},
    "bow":         {"cost": {"stick": 2, "rope": 2},        "give": {"weapon:bow": 1}, "needs": "bench", "icon": "🏹", "name": "Лук", "desc": "стрелы · урон 30"},
    "arrow":       {"cost": {"stick": 1, "stone": 1, "fiber": 1}, "give": {"arrow": 5}, "needs": None, "icon": "➶", "name": "Стрелы ×5", "desc": "для лука"},
    "torch":       {"cost": {"stick": 1, "cloth": 1, "resin": 1}, "give": {"weapon:torch": 1}, "needs": None, "icon": "🔥", "name": "Факел", "desc": "свет в руке (7)"},
    "molotov":     {"cost": {"resin": 2, "cloth": 1},       "give": {"molotov": 1}, "needs": "bench", "icon": "🍾", "name": "Коктейль", "desc": "бросок G · огонь"},
    "bomb":        {"cost": {"resin": 3, "stone": 2, "rope": 1}, "give": {"bomb": 1}, "needs": "bench", "icon": "💣", "name": "Бомба", "desc": "бросок V · взрыв"},
    "cloth_armor": {"cost": {"cloth": 4, "rope": 2},        "give": {"armor:cloth": 1}, "needs": "bench", "icon": "🦺", "name": "Тканевая броня", "desc": "−20% урона"},
    "bone_armor":  {"cost": {"bone": 6, "rope": 2, "leather": 1}, "give": {"armor:bone": 1}, "needs": "bench", "icon": "🛡️", "name": "Костяная броня", "desc": "−40% урона"},
    "stew":        {"cost": {"cooked": 1, "berries": 2},    "give": {"stew": 1}, "needs": "fire", "icon": "🍲", "name": "Похлёбка", "desc": "+60 🍖 +20 ❤️"},
}

BUILDINGS = {
    "wall":       {"cost": {"wood": 4},                 "hp": 140, "icon": "🧱", "name": "Частокол",   "desc": "стена 2×2.4"},
    "barricade":  {"cost": {"wood": 3},                 "hp": 90,  "icon": "🪵", "name": "Баррикада",  "desc": "низкое укрытие"},
    "door":       {"cost": {"wood": 6, "rope": 2},      "hp": 120, "icon": "🚪", "name": "Ворота",     "desc": "E — открыть/закрыть"},
    "spike_wall": {"cost": {"wood": 4, "stone": 2},     "hp": 120, "icon": "🌵", "name": "Шипы",       "desc": "ранят атакующих"},
    "campfire":   {"cost": {"wood": 5, "stone": 3},     "hp": 80,  "icon": "🔥", "name": "Костёр",     "desc": "свет · лечение · готовка"},
    "torch_post": {"cost": {"stick": 2, "cloth": 1, "resin": 1}, "hp": 50, "icon": "🕯️", "name": "Факел-столб", "desc": "свет"},
    "shelter":    {"cost": {"wood": 6, "cloth": 4, "rope": 2}, "hp": 150, "icon": "⛺", "name": "Укрытие", "desc": "точка возрождения · лечение"},
    "drying_rack":{"cost": {"wood": 4, "rope": 2},      "hp": 70,  "icon": "🥓", "name": "Сушилка",    "desc": "E — мясо → вяленое"},
    "farm":       {"cost": {"wood": 2, "fiber": 4},     "hp": 60,  "icon": "🌱", "name": "Грядка",     "desc": "ягоды каждые 90 с"},
    "spike_trap": {"cost": {"stick": 4, "rope": 1},     "hp": 50,  "icon": "🪤", "name": "Ловушка",    "desc": "25 урона врагам"},
    "workbench":  {"cost": {"wood": 8, "stone": 4},     "hp": 120, "icon": "🛠️", "name": "Верстак",    "desc": "открывает adv. крафт"},
}
BUILD_KIND = {name: i for i, name in enumerate(BUILDINGS)}
BUILD_BY_KIND = {i: name for name, i in BUILD_KIND.items()}

COSTS = {k: v["cost"] for k, v in RECIPES.items()}
COSTS.update({k: v["cost"] for k, v in BUILDINGS.items()})

ENEMY = {
    0: {"hp": 45,  "spd": 4.8, "dmg": 10, "cd": 1.1, "range": 1.7, "wall_dmg": 12, "r": 0.42},
    1: {"hp": 150, "spd": 3.2, "dmg": 24, "cd": 1.5, "range": 2.0, "wall_dmg": 30, "r": 0.62},
}
SENSE_DAY = 20.0
ENEMY_CAP = 30
TRICKLE = 8.0
RABBIT_HP = 10
DEER_HP = 30
CRITTER_TARGET = 12
PICKUP_R = 1.2
PICKUP_TTL = 90.0
FX_TTL = 1.0

FOOD = {
    "stew":    {"hunger": 60, "hp": 20},
    "cooked":  {"hunger": 35, "hp": 10},
    "dried":   {"hunger": 28, "hp": 5},
    "berries": {"hunger": 15, "hp": 0},
    "meat":    {"hunger": 10, "hp": -4},
}
FOOD_ORDER = ["stew", "cooked", "dried", "berries", "meat"]

ITEM_NAMES = {
    "wood": "🪵 дерево", "stone": "🪨 камень", "fiber": "🌿 волокно", "stick": "🥢 палка",
    "rope": "🪢 верёвка", "cloth": "🧵 ткань", "resin": "🫠 смола", "bone": "🦴 кость",
    "hide": "🟤 шкура", "leather": "🟫 кожа", "berries": "🫐 ягоды", "meat": "🥩 мясо",
    "cooked": "🍗 жареное", "dried": "🥓 вяленое", "stew": "🍲 похлёбка", "arrow": "➶ стрелы",
    "bandage": "🩹 бинт", "medkit": "⛑️ аптечка", "molotov": "🍾 коктейль", "bomb": "💣 бомба",
}
ITEM_ORDER = ["wood", "stone", "fiber", "stick", "rope", "cloth", "resin", "bone", "hide",
              "leather", "berries", "meat", "cooked", "dried", "stew", "arrow", "bandage",
              "medkit", "molotov", "bomb"]

ACTION_TYPES = {"attack", "interact", "eat", "heal", "craft", "build", "weapon",
                "start", "restart", "chat", "jump", "throw", "toggle_door"}

CFG = {
    "walk": WALK, "sprint": SPRINT, "crouch": CROUCH, "pr": PR, "eye": EYE, "eye_crouch": EYE_CROUCH,
    "gravity": GRAVITY, "jump_v": JUMP_V, "accel": ACCEL,
    "ch": CH, "water_y": WATER_Y, "land_min": LAND_MIN,
    "interact": INTERACT_RANGE, "build_range": BUILD_RANGE,
    "day_len": DAY_LEN, "night_len": NIGHT_LEN, "win_nights": WIN_NIGHTS,
    "max_players": MAX_PLAYERS,
    "res_hp": RES_HP, "res_r": RES_R, "res_names": RES_NAMES,
    "weapons": WEAPONS, "armor": ARMOR,
    "recipes": RECIPES, "buildings": BUILDINGS, "build_kind": BUILD_KIND,
    "item_names": ITEM_NAMES, "item_order": ITEM_ORDER, "food_order": FOOD_ORDER,
}


class GameError(Exception):
    pass


def wrap_angle(a):
    return math.atan2(math.sin(a), math.cos(a))


def clamp(v, lo, hi):
    return lo if v < lo else hi if v > hi else v


def smoothstep(t):
    t = clamp(t, 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def wall_half(rot):
    return (1.0, 0.18) if rot % 2 == 0 else (0.18, 1.0)