"""
The survivor and the hunter: one model per moving part, around the pivots of client/src/player/CharacterRig.ts.
Faces with the surface "fabric" take the player's colour. Right-hand parts; the game mirrors them.
"""
import math, os, sys
import bmesh
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
from niddy import bundle, preview, ROOT
from figure import FWD, Part, assemble, grey, ring, shade_together
from face import ball, bump, ear, lid, mix, sculpt, table
from niddy import linear

SKIN, IRIS_LIT, SCLERA = 0xc4956f, 0x6d4a26, 0xd9d2c4
WRAP, WRAP_LIT = 0x3a302b, 0x4a3e36
HAIR = 0x4a2f1e
TROUSERS, KNEE = 0x34333f, 0x4a4652
BOOTS, SOLE = 0x3a2b20, 0x5a4a3b
LEATHER, BRASS, BRASS_LIT, PEARL = 0x4a3524, 0x9a8048, 0xc9ae6c, 0xc9c0ae
DENIM, DENIM_LIT = 0x414d63, 0x54637d
BOOT, TOOLING, BELT = 0x6b4027, 0xa87a48, 0x3d291b
VEST, VEST_EDGE = 0x6a4a31, 0x8c6a48
FELT, HAT_EDGE, HAT_UNDER = 0xa98a60, 0x8a6c48, 0x7a6044
COAT, COAT_LIT, COAT_DARK, LINING = 0x2c201c, 0x3a2a24, 0x1c1411, 0x3a1714
HAT, HAT_BAND = 0x211b18, 0x5a1c16
WOOD, WOOD_DARK, IRON = 0x5a4029, 0x3c2a1b, 0x63666c
# Shades of the player's colour: the tint is multiplied by these.
SCARF, SHIRT, SHIRT_DARK, SHIRT_DEEP = grey(1.0), grey(0.7), grey(0.42), grey(0.44)
TINT = "fabric"


def front(j, sides, reach):
    """Is column j within `reach` columns of the middle of the front (angle -90 degrees)?"""
    return min(j, sides - 1 - j) < reach


def hand(name, skin, cuff=None, curl=0.5, thick=1.0, knuckle=None, fingers=4, sides=4):
    """Right hand hanging down: thin across (x), thumb in front (-z), fingers curling in toward the body (-x).
    curl: 0 straight .. 1 a fist."""
    m = Part(name)
    if cuff:
        m.loft([ring(0.012, 0, 0.046, 0.052, 2.2), ring(-0.012, 0, 0.044, 0.05, 2.2)], cuff, "flat", 8, half=True, caps=(False, True))
    t = thick
    m.loft([ring(0.02, 0, 0.026 * t, 0.03 * t, 2.2), ring(-0.012, 0, 0.026 * t, 0.034 * t, 2.3), ring(-0.05, 0, 0.025 * t, 0.046 * t, 2.6), ring(-0.075, 0, 0.02 * t, 0.044 * t, 2.6)], skin, "flat", 8, half=True, caps=(False, True))
    pitch = 0.088 * t / fingers
    for k in range(fingers):
        z = (k - (fingers - 1) / 2) * pitch
        long = (1.0, 1.06, 1.0, 0.82)[k] if fingers == 4 else (1.0, 1.05, 0.88)[k]
        r = pitch * 0.53
        # Each joint turns further inward.
        x, y, a, path = 0.004, -0.062, 0.0, []
        for part in (0.0, 0.03, 0.026, 0.022):
            x -= math.sin(a) * part * long
            y -= math.cos(a) * part * long
            path.append((x, y, z))
            a += curl * 1.25
        m.tube(path, [r, r, r * 0.95, r * 0.75], knuckle if knuckle and k % 2 else skin, "flat", sides, jitter=0)
    m.tube([(-0.004, -0.018, -0.03 * t), (-0.012, -0.045, -0.056 * t), (-0.02 - 0.012 * curl, -0.075, -0.052 * t)], [0.014 * t, 0.014 * t, 0.01 * t], skin, "flat", sides, jitter=0)
    return m


# ---------------------------------------------------------------- survivor
def survivor_shape(grow=0.0):
    """Shirt outline from the belt to the neck; the waistcoat is the same one a little larger."""
    g = grow
    return [ring(-0.05, 0, 0.158 + g, 0.11 + g, 2.5), ring(0.03, 0, 0.16 + g, (0.114 + g, 0.112 + g), 2.5), ring(0.12, 0, 0.17 + g, (0.122 + g, 0.115 + g), 2.5),
            ring(0.23, 0.002, 0.19 + g, (0.132 + g, 0.124 + g), 2.5), ring(0.34, 0.004, 0.21 + g, (0.136 + g, 0.13 + g), 2.4), ring(0.43, 0.008, 0.212 + g, (0.122 + g, 0.122 + g), 2.3),
            ring(0.495, 0.012, 0.165 + g, (0.092 + g, 0.1 + g), 2.1), ring(0.535, 0.012, 0.085 + g, (0.07 + g, 0.078 + g), 2.0)]


def nudge(m, start, move):
    """Moves the corners added since face `start`: move(v) changes v in place."""
    for f in m.faces[start:]:
        for v in f[0]:
            move(v)


def drop(m, start, hidden):
    """Leaves out faces nobody sees: those added since face `start` whose middle `hidden(x, y, z)` says is covered."""
    keep = lambda f: not hidden(*(sum(v[k] for v in f[0]) / len(f[0]) for k in range(3)))
    m.faces[start:] = [f for f in m.faces[start:] if keep(f)]


def survivor_torso():
    m = Part("survivor.torso")
    n = 14
    m.loft(survivor_shape(), SHIRT, TINT, n, half=True, angle=50, caps=(False, False))
    drop(m, 0, lambda x, y, z: 0.06 < y < 0.45 and (z > -0.02 or abs(x) > 0.11 + 0.04 * (y > 0.3)))
    m.loft([ring(0.47, 0.01, 0.056, 0.058), ring(0.585, 0.0, 0.052, 0.054)], SKIN, "flat", 8, caps=(False, False))
    # Shirt placket and pearl snaps, in the opening of the waistcoat.
    m.strip([(0, 0.02, -0.114), (0, 0.12, -0.123), (0, 0.23, -0.132), (0, 0.33, -0.134)], 0.036, 0.012, SHIRT_DARK, TINT)
    for y, z in ((0.075, -0.127), (0.165, -0.135), (0.255, -0.141)):
        m.loft([ring(y, z + 0.005, 0.012, 0.012, 2, FWD), ring(y, z - 0.005, 0.009, 0.009, 2, FWD)], PEARL, "flat", 6, caps=(False, True))
    # Waistcoat: leather fronts that come over the shoulders to a pointed yoke; the back below it is cloth.
    start = len(m.faces)
    rows = survivor_shape(0.015)[1:7]
    gap = lambda i: (0.2, 0.2, 0.22, 0.3, 0.44, 0.66)[i]
    cloth = lambda i, j: i < 3 and 5 <= j <= 10
    m.loft(rows, lambda i, j: SHIRT_DEEP if cloth(i, j) else VEST, lambda i, j: TINT if cloth(i, j) else "flat", 16, arc=gap, angle=42, caps=(False, False))
    m.loft([ring(0.03, 0, 0.156, 0.108, 2.5), ring(0.03, 0, 0.175, (0.129, 0.127), 2.5)], VEST_EDGE, "flat", 16, arc=lambda i: 0.2, caps=(False, False))
    def cut(v):
        if v.y < 0.031 and v.z < 0:
            v.y -= 0.04 * max(0.0, 1 - abs(abs(v.x) - 0.055) / 0.07)  # two points in front
        elif abs(v.y - 0.34) < 1e-4 and v.z > 0:
            v.y -= 0.075 * max(0.0, 1 - abs(v.x) / 0.15)  # the yoke's point
    nudge(m, start, cut)
    # Rolled edges down the fronts and round the neck.
    for s in (-1, 1):
        path = []
        for i, r in enumerate(rows):
            th = -math.pi / 2 + s * gap(i)
            c, q, e = math.cos(th), math.sin(th), 2 / r["n"]
            path.append((math.copysign(abs(c) ** e, c) * r["a"], r["c"].y - (0.036 if i == 0 else 0), r["c"].z - abs(q) ** e * r["b"][0]))
        m.strip(path, 0.02, 0.02, VEST_EDGE, side=(1, 0, 0))
        # Welt pocket.
        m.box((s * 0.108, 0.135, -0.124), (0.07, 0.022, 0.014), VEST_EDGE, bevel=0, rot=(0, s * 0.36, s * 0.1))
    # Cinch on the back.
    m.strip([(-0.075, 0.1, 0.126), (0, 0.095, 0.134), (0.075, 0.1, 0.126)], 0.024, 0.012, VEST_EDGE, side=(0, 1, 0))
    m.box((0, 0.096, 0.141), (0.034, 0.036, 0.01), BRASS, bevel=0)
    # Belt, with a big oval buckle.
    m.loft([ring(-0.054, 0, 0.16, 0.108, 2.5), ring(-0.052, 0, 0.183, 0.129, 2.5), ring(-0.004, 0, 0.179, 0.128, 2.5), ring(-0.002, 0, 0.156, 0.106, 2.5)], BELT, "flat", 12, half=True, angle=30, caps=(False, False))
    m.loft([ring(-0.028, -0.125, 0.046, 0.031, 2.2, FWD), ring(-0.028, -0.14, 0.042, 0.027, 2.2, FWD)], BRASS, "flat", 8, caps=(False, True), angle=30, half=True)
    m.loft([ring(-0.028, -0.139, 0.024, 0.014, 2, FWD), ring(-0.028, -0.145, 0.018, 0.01, 2, FWD)], BRASS_LIT, "flat", 6, caps=(False, True), angle=30, half=True)
    # Neckerchief: a loose roll, a folded triangle on the chest, its two ends knotted behind.
    m.loft([ring(0.49, 0.004, 0.092, 0.09, 2.1), ring(0.515, -0.004, 0.112, 0.112, 2.1), ring(0.54, 0.002, 0.1, (0.099, 0.106), 2.1), ring(0.553, 0.006, 0.066, 0.068, 2.1)],
           lambda i, j: SCARF if i < 3 else SHIRT_DARK, TINT, 12, half=True, angle=70, caps=(False, False), fold=lambda i, j, t: 1 + (0.05 if j % 3 == 0 and i in (1, 2) else 0))
    drape(m, [(0.54, 0.09, -0.108), (0.475, 0.082, -0.129), (0.415, 0.046, -0.142), (0.355, 0.004, -0.149)])
    for s in (-1, 1):
        m.strip([(s * 0.01, 0.53, 0.112), (s * 0.035, 0.49, 0.132), (s * 0.05, 0.425, 0.152)], 0.05, 0.012, SCARF, TINT, side=(1, s * 0.4, 0), taper=[0.5, 1, 0.75])
    m.box((0, 0.532, 0.116), (0.045, 0.04, 0.032), SCARF, TINT, bevel=0)
    return m


def drape(m, rows):
    """The hanging corner of the neckerchief: rows of (height, half width, how far out its middle is)."""
    bm = bmesh.new()
    us = (-1, -0.72, 0, 0.72, 1)
    grid = [[bm.verts.new((u * w, y, z + 0.034 * abs(u) ** 1.5 * w / 0.1 + (0.007 if abs(u) == 0.72 else 0))) for u in us] for y, w, z in rows]
    tags, info = bm.faces.layers.int.new("tag"), []
    for i in range(len(rows) - 1):
        for j in range(4):
            f = bm.faces.new((grid[i][j], grid[i][j + 1], grid[i + 1][j + 1], grid[i + 1][j]))
            f[tags] = len(info)
            info.append((i, j))
    bm.normal_update()
    out = sum(f.normal.z for f in bm.faces)
    m.skin(bm, lambda i, j: PEARL if j in (0, 3) else SCARF, lambda i, j: "flat" if j in (0, 3) else TINT, True, 40, info, tags, flip=out > 0, caps=True)


def survivor_pelvis():
    m = Part("survivor.pelvis")
    m.loft([ring(-0.02, 0, 0.168, 0.114, 2.5), ring(-0.065, 0.002, 0.18, (0.117, 0.126), 2.5), ring(-0.105, 0.002, 0.172, (0.112, 0.125), 2.4), ring(-0.145, 0, 0.12, 0.088, 2.2)], DENIM, "flat", 12, half=True, caps=(False, True))
    for s in (-1, 1):
        m.box((s * 0.078, -0.098, 0.122), (0.078, 0.07, 0.014), DENIM_LIT, bevel=0, rot=(0.06, s * 0.16, 0))
    return m


def survivor_thigh():
    m = Part("survivor.thigh")
    m.loft([ring(-0.015, 0, 0.05, 0.066, x=-0.012), ring(-0.045, 0.002, 0.074, 0.094, 2.3, x=-0.004), ring(-0.1, 0, 0.084, 0.1, 2.3), ring(-0.22, -0.002, 0.076, 0.085, 2.3), ring(-0.34, -0.004, 0.068, 0.074, 2.2), ring(-0.4, -0.004, 0.066, 0.071, 2.2)],
           DENIM, "flat", 10, half=True, caps=(True, False), angle=50)
    return m


def survivor_shin():
    """Knee to ankle: jeans tucked into the shaft of a tall tooled boot, cut to a dip in front and behind."""
    m = Part("survivor.shin")
    m.loft([ring(0, -0.004, 0.066, 0.071, 2.2), ring(-0.06, -0.002, 0.065, 0.07, 2.2), ring(-0.13, 0.004, 0.067, 0.071, 2.2), ring(-0.2, 0.004, 0.06, 0.064, 2.2)],
           DENIM, "flat", 10, half=True, caps=(False, False), angle=50)
    start = len(m.faces)
    m.loft([ring(-0.16, 0.004, 0.062, 0.066, 2.1), ring(-0.142, 0.004, 0.077, 0.081, 2.1), ring(-0.158, 0.004, 0.077, 0.081, 2.1), ring(-0.18, 0.004, 0.076, 0.08, 2.1), ring(-0.19, 0.004, 0.0755, 0.0795, 2.1), ring(-0.235, 0.006, 0.073, 0.077, 2.1), ring(-0.32, 0.004, 0.059, 0.064, 2.1), ring(-0.4, 0.0, 0.052, 0.062, 2.2)],
           lambda i, j: TOOLING if i in (0, 1, 3) else BOOT, "flat", 10, half=True, caps=(False, False), angle=40)
    def scallop(v):
        if v.y > -0.2:
            v.y += 0.034 * (abs(v.x) / 0.077) ** 2 - 0.022
    nudge(m, start, scallop)
    return m


def survivor_foot():
    """A riding boot: pointed toe, arched sole, stacked heel."""
    m = Part("survivor.foot")
    # The ankle ring matches the shin's last one, so the two bend as one.
    m.loft([ring(0, 0.0, 0.052, 0.062, 2.2), ring(-0.014, -0.004, 0.051, (0.076, 0.064), 2.2), ring(-0.032, -0.016, 0.048, (0.1, 0.082), 2.3)], BOOT, "flat", 10, half=True, caps=(False, False))
    m.loft([ring(-0.006, -0.03, 0.046, (0.034, 0.03), 2.2, FWD), ring(-0.018, -0.075, 0.051, (0.03, 0.026), 2.3, FWD), ring(-0.028, -0.12, 0.049, (0.022, 0.02), 2.3, FWD), ring(-0.034, -0.165, 0.032, (0.016, 0.014), 2.2, FWD), ring(-0.036, -0.198, 0.012, (0.012, 0.008), 2, FWD)],
           lambda i, j: TOOLING if i == 3 else BOOT, "flat", 8, half=True, caps=(False, True))
    m.loft([ring(-0.036, 0.068, 0.036, 0.007, 3, FWD), ring(-0.036, 0.015, 0.045, 0.008, 3, FWD), ring(-0.051, -0.07, 0.054, 0.009, 3, FWD), ring(-0.051, -0.125, 0.052, 0.009, 3, FWD), ring(-0.05, -0.17, 0.036, 0.009, 3, FWD), ring(-0.048, -0.21, 0.013, 0.008, 3, FWD)],
           SOLE, "flat", 6, angle=30)
    m.box((0, -0.047, 0.042), (0.078, 0.026, 0.056), SOLE, bevel=0, taper=1.12)
    return m


def survivor_arm():
    m = Part("survivor.arm")
    # The shoulder slopes out of the chest instead of standing beside it.
    m.loft([ring(0.014, 0.006, 0.02, 0.045, x=-0.1), ring(-0.004, 0.004, 0.046, 0.058, x=-0.058), ring(-0.046, 0.002, 0.059, 0.066, 2.1, x=-0.021), ring(-0.11, 0, 0.059, 0.065, 2.1, x=-0.004), ring(-0.19, 0, 0.055, 0.06, 2.1), ring(-0.262, 0, 0.054, 0.059, 2.1), ring(-0.3, 0, 0.051, 0.056, 2.1)],
           SHIRT, TINT, 9, half=True, caps=(True, False), angle=60, fold=lambda i, j, t: 1 + (0.05 if i == 5 and j % 2 else 0))
    return m


def survivor_forearm():
    m = Part("survivor.forearm")
    m.loft([ring(0, 0, 0.051, 0.056, 2.1), ring(-0.05, 0, 0.056, 0.06, 2.1), ring(-0.14, 0, 0.051, 0.055, 2.1), ring(-0.215, 0, 0.044, 0.048, 2.1)],
           SHIRT, TINT, 9, half=True, caps=(False, False), angle=60, fold=lambda i, j, t: 1 + (0.05 if i == 1 and j % 2 else 0))
    # A deep cuff with two snaps on its outside.
    m.loft([ring(-0.196, 0, 0.044, 0.048, 2.2), ring(-0.2, 0, 0.053, 0.057, 2.2), ring(-0.262, 0, 0.049, 0.053, 2.2), ring(-0.266, 0, 0.036, 0.039, 2.2)], SHIRT_DARK, TINT, 9, half=True, caps=(False, True), angle=40)
    for y, x in ((-0.216, 0.052), (-0.244, 0.05)):
        m.cyl((x, y, 0), 0.008, 0.01, SCARF, TINT, 5, rot=(0, 0, -math.pi / 2), jitter=0)
    return m


def felt_hat():
    """Cattleman's hat round the origin, the brim at y = 0: rolled at the sides, dipping fore and aft, a creased crown."""
    m = Part("hat")
    k = 16
    m.loft([ring(-0.006, 0, 0.1, 0.112), ring(-0.006, 0, 0.165, 0.182), ring(-0.002, 0, 0.217, 0.242), ring(0.01, 0, 0.219, 0.244), ring(0.012, 0, 0.165, 0.182), ring(0.014, 0, 0.11, 0.122)],
           lambda i, j: HAT_UNDER if i < 2 else HAT_EDGE if i == 2 else FELT, "flat", k, half=True, caps=(False, False), angle=55)
    def roll(v):
        d = math.hypot(v.x / 0.219, v.z / 0.244)
        q = max(0.0, d - 0.55) / 0.45
        side = abs(v.x) / 0.219 / max(d, 1e-6)
        v.y += q * q * (0.062 * side ** 3 - 0.022 * (1 - side))
        v.x *= 1 - 0.1 * q * q * side ** 3
    nudge(m, 0, roll)
    m.loft([ring(0.008, 0, 0.118, 0.13, 2.1), ring(0.011, 0, 0.123, 0.135, 2.1), ring(0.04, 0, 0.12, 0.132, 2.1), ring(0.042, 0, 0.11, 0.122, 2.1)][1:], SCARF, TINT, 14, half=True, caps=(False, False), angle=40)
    start = len(m.faces)
    m.loft([ring(0.03, 0, 0.115, 0.127, 2.1), ring(0.075, 0.002, 0.109, 0.122, 2.2), ring(0.118, 0.004, 0.099, 0.114, 2.3), ring(0.137, 0.006, 0.084, 0.099, 2.3), ring(0.139, 0.007, 0.055, 0.074, 2.2), ring(0.137, 0.008, 0.02, 0.045, 2)], FELT, "flat", 14, caps=(False, True), angle=50)
    def crease(v):
        h = max(0.0, (v.y - 0.03) / 0.1)
        if v.y > 0.1:
            v.y -= 0.034 * math.exp(-(v.x / 0.034) ** 2) * min(1.0, (v.y - 0.1) / 0.03)
        if v.z < 0:  # the pinch in front, and the crown lower behind it
            v.x *= 1 - 0.24 * h * min(1.0, -v.z / 0.1)
        v.y -= 0.1 * h * max(0.0, v.z) * 0.8
    nudge(m, start, crease)
    return m


def survivor_face(m, lift):
    """Broad brow, straight nose, high cheekbones, square jaw with a day's stubble, and the start of a smile."""
    wide = table([(-0.034, 0.05), (-0.014, 0.058), (0.0, 0.0605), (0.016, 0.0695), (0.04, 0.0785), (0.07, 0.0868), (0.095, 0.092), (0.12, 0.0925), (0.15, 0.092), (0.18, 0.09), (0.215, 0.083)])
    deep = table([(-0.034, 0.045), (-0.018, 0.072), (-0.006, 0.09), (0.006, 0.0985), (0.018, 0.1), (0.03, 0.098), (0.05, 0.1), (0.07, 0.099), (0.095, 0.0975), (0.118, 0.098), (0.14, 0.1025), (0.165, 0.102), (0.19, 0.097), (0.215, 0.089)])
    nose = table([(0.06, 0.0), (0.066, 0.002), (0.0705, 0.014), (0.076, 0.0245), (0.082, 0.0275), (0.09, 0.0235), (0.1, 0.0165), (0.112, 0.01), (0.122, 0.0055), (0.134, 0.0)])
    nose_wide = table([(0.066, 0.0125), (0.076, 0.0125), (0.086, 0.0105), (0.1, 0.0085), (0.125, 0.0085)])
    back = table([(-0.034, 0.03), (0.0, 0.05), (0.04, 0.08), (0.07, 0.098), (0.215, 0.1)])
    skin, warm, pale, dark, stubble, lip, seam = (linear(c) for c in (SKIN, 0xc27a5c, 0xd3a680, 0x9a6c50, 0x86654f, 0xa3604c, 0x552c24))
    ys = [-0.034, -0.022, -0.012, -0.003, 0.006, 0.014, 0.021, 0.028, 0.034, 0.039, 0.0435, 0.0475, 0.0505, 0.0535, 0.057, 0.0615, 0.0665, 0.071, 0.0755, 0.081, 0.087, 0.094, 0.1015, 0.109, 0.1165, 0.124, 0.131, 0.138, 0.146, 0.156, 0.17, 0.188, 0.215]
    def relief(x, ax, y):
        out = nose(y) * math.exp(-(ax / nose_wide(y)) ** 2.4)
        out += 0.0085 * bump(ax, y, (0.0145, 0.0755), (0.0062, 0.0062)) + 0.0075 * bump(ax, y, (0.03, 0.1385), (0.021, 0.0085))
        out -= 0.0155 * bump(ax, y, (0.0335, 0.1135), (0.0185, 0.0125)) + 0.003 * bump(ax, y, (0.078, 0.15), (0.02, 0.02))
        out += 0.0055 * bump(ax, y, (0.056, 0.088), (0.02, 0.013)) + 0.004 * bump(ax, y, (0.041, 0.069), (0.012, 0.011))
        out -= 0.003 * bump(ax, y, (0.0315, 0.0565), (0.006, 0.011)) + 0.0025 * bump(ax, y, (0.06, 0.05), (0.018, 0.016))
        lips = max(0.0, 1 - (ax / 0.0275) ** 2)
        out += 0.004 * bump(x, y, (0, 0.05), (0.024, 0.017)) + 0.0045 * lips * bump(0, y, (0, 0.0555), (1, 0.0038)) + 0.0062 * lips * bump(0, y, (0, 0.0445), (1, 0.0046))
        out -= 0.0062 * max(0.0, 1 - (ax / 0.031) ** 4) * bump(0, y, (0, 0.0503), (1, 0.0019)) + 0.003 * bump(x, y, (0, 0.0325), (0.018, 0.0045)) + 0.0012 * bump(x, y, (0, 0.0625), (0.0035, 0.005))
        out += 0.0085 * bump(x, y, (0, 0.012), (0.019, 0.0115)) + 0.003 * bump(ax, y, (0.05, 0.006), (0.018, 0.012))
        return out

    def tone(x, ax, y):
        lips = max(0.0, 1 - (ax / 0.0275) ** 2)
        t = mix(skin, pale, 0.5 * bump(x, y, (0, 0.165), (0.05, 0.025)) + 0.5 * bump(x, y, (0, 0.1), (0.006, 0.02)))
        t = mix(t, warm, 0.5 * bump(ax, y, (0.048, 0.077), (0.02, 0.014)) + 0.5 * bump(x, y, (0, 0.078), (0.014, 0.009)))
        t = mix(t, dark, 0.6 * bump(ax, y, (0.0335, 0.118), (0.02, 0.013)) + 0.75 * bump(ax, y, (0.0085, 0.0695), (0.0045, 0.0032)))
        # Stubble: along the jaw, over the chin and the upper lip, thin on the cheek.
        beard = max(max(0.0, min(1.0, (0.046 - y + 0.6 * max(0.0, ax - 0.04)) / 0.022)), 0.9 * bump(ax, y, (0.012, 0.0635), (0.02, 0.005)), min(1.0, max(0.0, (ax - 0.068) / 0.012)) * max(0.0, min(1.0, (0.11 - y) / 0.03)))
        t = mix(t, stubble, 0.62 * beard)
        t = mix(t, lip, 0.85 * min(1.0, 1.5 * lips) * max(bump(0, y, (0, 0.0552), (1, 0.0034)), bump(0, y, (0, 0.045), (1, 0.0044))))
        t = mix(t, seam, 0.95 * max(0.0, 1 - (ax / 0.031) ** 6) * bump(0, y, (0, 0.0503), (1, 0.0017)))
        return t

    # The mouth's corners are drawn up, a little more on one side, and the rows with them.
    smile = lambda x, ax, y: (3.4 + 12 * x) * min(ax, 0.034) ** 2 * bump(0, y, (0, 0.05), (1, 0.016))
    sculpt(m, ys, wide, deep, back, relief, tone, lift, warp=smile)


def survivor_head():
    m = Part("survivor.head")
    lift = 0.012
    survivor_face(m, lift)
    for s in (-1, 1):
        at, turn = (s * 0.0335, 0.1135 + lift, -0.0805), s * 0.1
        ball(m, at, 0.0138, ((0, 0x0c0808), (13, 0x0c0808), (14, IRIS_LIT), (27, IRIS_LIT), (31, 0x2b1a10), (33, SCLERA), (80, SCLERA)), 12, turn=s * 0.05)
        # The light in it.
        m.loft([ring(at[1] + 0.0045, -0.0938, 0.0019, 0.0021, 2, FWD, x=at[0] - 0.0035), ring(at[1] + 0.0045, -0.0945, 0.0014, 0.0016, 2, FWD, x=at[0] - 0.0035)], 0xffffff, "flat", 5, caps=(False, True))
        lid(m, at, 0.0153, lambda u: 31 - 25 * u * u - 3 * u, 88, 0xb98764, 0x2a1a12, s, turn)
        lid(m, at, 0.0151, lambda u: -25 + 20 * u * u - 2 * u, -80, 0xbd8a68, 0x8a5a45, s, turn)
        # The brow: thick by the nose, tapering out over the bone.
        m.strip([(s * 0.0135, 0.1385 + lift, -0.1085), (s * 0.026, 0.143 + lift, -0.1092), (s * 0.0405, 0.1442 + lift, -0.1022), (s * 0.0555, 0.1375 + lift, -0.088)], 0.0095, 0.006, HAIR, "flat", (0.12 * s, 1, 0.25), smooth=True, taper=[0.75, 1, 0.8, 0.3])
        ear(m, (0.0955, 0.105 + lift, 0.008), s, 0xba8563, 0x8f5c46)
    # Hair: cut short at the nape, sideburns in front of the ears, combed back under the hat.
    n = 20
    def shade(i, j):
        return (HAIR, 0x573926, HAIR, 0x3f2819, 0x50331f)[j * 3 % 5]
    start = len(m.faces)
    m.loft([ring(0.02, 0.016, 0.072, 0.082, 2.2), ring(0.045, 0.012, 0.088, 0.1, 2.2), ring(0.085, 0.008, 0.0945, 0.11, 2.2), ring(0.13, 0.004, 0.0965, 0.114, 2.2), ring(0.172, 0.002, 0.0965, 0.113, 2.2), ring(0.214, 0.002, 0.094, 0.108, 2.2)], shade, "flat", n,
           arc=lambda i: (2.1, 1.98, 1.72, 1.3, 1.12, 1.02)[i], fold=lambda i, j, t: (0.94 if j in (0, n) else 1.0) + 0.02 * (1 if j % 2 else -1), caps=(False, False), angle=75)
    nudge(m, start, lambda v: setattr(v, "y", v.y + lift))
    for s in (-1, 1):
        # Sideburn, and a few locks the hat has pushed out over the ear and at the nape.
        m.strip([(s * 0.0935, 0.168 + lift, -0.024), (s * 0.0938, 0.13 + lift, -0.022), (s * 0.0925, 0.103 + lift, -0.0195), (s * 0.089, 0.08 + lift, -0.0165)], 0.026, 0.005, HAIR, "flat", (-0.25 * s, 0.1, 1), smooth=True, taper=[1, 0.95, 0.75, 0.35])
        for z, y, long, c in ((0.03, 0.166, 0.05, HAIR), (0.066, 0.16, 0.06, 0x5a3b27)):
            r = 0.099 * math.sqrt(max(0.1, 1 - (z / 0.118) ** 2))
            m.strip([(s * r, y + lift, z), (s * (r + 0.006), y - long * 0.5 + lift, z + 0.008), (s * (r + 0.001), y - long + lift, z + 0.018)], 0.028, 0.007, c, "flat", (0, 0.2, 1), smooth=True, taper=[1, 0.95, 0.3])
    # Pushed back a little, so the face is seen.
    m.merge(felt_hat(), (0, 0.187 + lift, 0.004), (0.11, 0, 0.03), 0.93)
    return m


# ---------------------------------------------------------------- hunter
def ragged(j, by):
    return by * (((j * 7) % 5) / 4 - 0.5)


def hunter_torso():
    m = Part("hunter.torso")
    n = 14
    m.loft([
        ring(0.0, 0.0, 0.205, 0.14, 2.5), ring(0.07, 0.0, 0.205, 0.14, 2.5), ring(0.2, 0.0, 0.225, (0.152, 0.146), 2.5), ring(0.36, 0.002, 0.262, (0.158, 0.158), 2.5),
        ring(0.45, 0.008, 0.27, (0.142, 0.15), 2.4), ring(0.54, 0.012, 0.17, (0.1, 0.11), 2.1),
    ], COAT, "flat", n, half=True, angle=36, caps=(False, False), fold=lambda i, j, t: 1 + (0.03 if i in (2, 3) and j % 2 else 0))
    m.loft([ring(0.47, 0.01, 0.055, 0.055), ring(0.59, 0.0, 0.05, 0.05)], WRAP, "flat", 7, caps=(False, False))
    # Belt.
    m.loft([ring(-0.005, 0, 0.21, 0.145, 2.5), ring(-0.005, 0, 0.222, 0.156, 2.5), ring(0.055, 0, 0.222, 0.156, 2.5), ring(0.055, 0, 0.205, 0.14, 2.5)], LEATHER, "flat", 10, half=True, angle=30, caps=(False, False))
    m.box((0, 0.025, -0.158), (0.075, 0.066, 0.018), BRASS, bevel=0)
    m.box((0, 0.025, -0.166), (0.045, 0.036, 0.012), LEATHER, bevel=0)
    # Double-breasted front: the overlapping edge and two rows of buttons.
    m.strip([(0.062, 0.06, -0.146), (0.066, 0.2, -0.16), (0.07, 0.36, -0.166), (0.06, 0.45, -0.15)], 0.03, 0.012, COAT_DARK)
    for x in (-0.07, 0.03):
        for y, z in ((0.12, -0.155), (0.22, -0.164), (0.32, -0.168)):
            m.cyl((x, y, z), 0.016, 0.014, BRASS, "flat", 5, rot=(-math.pi / 2, 0, 0), jitter=0)
    return m


def hunter_cape():
    """Shoulder cape and turned-up collar, over the tops of the arms."""
    m = Part("hunter.cape")
    n = 13
    m.loft([ring(0.575, 0.012, 0.1, 0.095, 2.1), ring(0.562, 0.012, 0.22, 0.135, 2.1), ring(0.525, 0.01, 0.362, 0.172, 2.3), ring(0.42, 0.01, 0.41, 0.202, 2.4), ring(0.27, 0.012, 0.412, 0.222, 2.4)],
           lambda i, j: COAT_LIT if i == 3 and j in (2, 8) else COAT, "flat", n, arc=lambda i: 0.1 + 0.14 * i, caps=(False, False), angle=36,
           fold=lambda i, j, t: 1 + (0.045 * (i - 1) / 3 * (1 if j % 2 else -1) if i > 1 else 0))
    m.loft([ring(0.5, 0.01, 0.335, 0.16, 2.3), ring(0.27, 0.012, 0.398, 0.21, 2.4)], COAT_DARK, "flat", n, arc=lambda i: 0.38 + 0.28 * i, caps=(False, False), flip=True)
    # The hem is torn: points hang lower than others.
    low = min(v.y for f in m.faces for v in f[0])
    for vs, ns, cols, s, ao, fn in m.faces:
        for v in vs:
            if v.y < low + 0.002:
                v.y += 0.03 * math.sin(v.x * 41 + v.z * 23)
    c = 10
    outer = [ring(0.525, 0.012, 0.135, 0.115, 2.2), ring(0.62, 0.016, 0.148, 0.132, 2.2), ring(0.705, 0.024, 0.176, 0.16, 2.2)]
    inner = [ring(0.705, 0.024, 0.176, 0.16, 2.2), ring(0.62, 0.016, 0.136, 0.12, 2.2), ring(0.545, 0.012, 0.118, 0.1, 2.2)]
    m.loft(outer, COAT_LIT, "flat", c, arc=lambda i: 0.42 + 0.2 * i, caps=(False, False), angle=40)
    m.loft(inner, LINING, "flat", c, arc=lambda i: 0.82 - 0.2 * i, caps=(False, False), angle=40, flip=True)
    return m


def hunter_thigh():
    """Only ever glimpsed through the split of the coat."""
    m = Part("hunter.thigh")
    m.loft([ring(-0.02, 0, 0.066, 0.075, 2.2), ring(-0.4, -0.004, 0.066, 0.072, 2.3)], TROUSERS, "flat", 8, half=True, caps=(False, False))
    return m


def hunter_shin():
    """Knee to ankle: trousers bloused into a laced boot."""
    m = Part("hunter.shin")
    m.loft([ring(0, -0.004, 0.066, 0.072, 2.3), ring(-0.055, -0.002, 0.067, 0.072, 2.3), ring(-0.14, 0.008, 0.07, 0.075, 2.2), ring(-0.215, 0.006, 0.073, 0.075, 2.2), ring(-0.235, 0.004, 0.055, 0.058, 2.2)],
           lambda i, j: KNEE if i == 0 and front(j, 8, 2) else TROUSERS, "flat", 8, half=True, caps=(False, False), angle=50)
    m.loft([ring(-0.215, 0.004, 0.064, 0.066, 2.2), ring(-0.24, 0.004, 0.066, 0.068, 2.2), ring(-0.33, 0.004, 0.056, 0.06, 2.2), ring(-0.4, 0.0, 0.054, 0.064, 2.2)],
           lambda i, j: SOLE if i == 0 else BOOTS, "flat", 8, half=True, caps=(False, False))
    return m


def hunter_foot():
    m = Part("hunter.foot")
    # The ankle ring matches the shin's last one, so the two bend as one.
    m.loft([ring(0, 0.0, 0.054, 0.064, 2.2), ring(-0.02, -0.006, 0.055, (0.08, 0.068), 2.2), ring(-0.042, -0.03, 0.056, (0.125, 0.094), 2.4)], BOOTS, "flat", 8, half=True, caps=(False, False))
    m.loft([ring(0, -0.05, 0.045, (0.04, 0.02), 2, FWD), ring(-0.012, -0.1, 0.053, (0.035, 0.018), 2.3, FWD), ring(-0.02, -0.145, 0.05, (0.026, 0.014), 2.3, FWD), ring(-0.028, -0.17, 0.034, (0.014, 0.008), 2.2, FWD)], BOOTS, "flat", 7)
    m.loft([ring(-0.06, -0.045, 0.054, (0.125, 0.115), 2.5), ring(-0.036, -0.045, 0.06, (0.134, 0.122), 2.5)], SOLE, "flat", 10, angle=30, caps=(True, True))
    return m


def upper_arm(name, color, surface, big=1.0, cap=None):
    m = Part(name)
    m.loft([ring(0.042, 0, 0.04, 0.045, x=-0.055), ring(0.022, 0, 0.066 * big, 0.068 * big, x=-0.022), ring(-0.035, 0, 0.073 * big, 0.079 * big, 2.2, x=-0.004), ring(-0.1, 0, 0.068 * big, 0.074 * big, 2.2), ring(-0.18, 0, 0.061 * big, 0.065 * big, 2.2), ring(-0.255, 0, 0.06 * big, 0.064 * big, 2.2), ring(-0.3, 0, 0.056 * big, 0.06 * big, 2.2)],
           (lambda i, j: cap if i < 1 else color) if cap else color, surface, 8, half=True, caps=(True, False), angle=50,
           fold=lambda i, j, t: 1 + (0.05 if i == 4 and j % 2 else 0))
    return m


def forearm(name, color, surface, dark, big=1.0, flare=1.0, elbow=None):
    m = Part(name)
    m.loft([ring(0, 0, 0.056 * big, 0.06 * big, 2.2), ring(-0.05, 0, 0.061 * big, 0.065 * big, 2.2), ring(-0.14, 0, 0.056 * big, 0.06 * big, 2.2), ring(-0.225, 0, 0.05 * big, 0.054 * big, 2.2)],
           (lambda i, j: elbow if i == 0 and 3 <= j <= 4 else color) if elbow else color, surface, 8, half=True, caps=(False, False), angle=50,
           fold=lambda i, j, t: 1 + (0.05 if i == 1 and j % 2 else 0))
    m.loft([ring(-0.2, 0, 0.05 * big, 0.053 * big, 2.2), ring(-0.205, 0, 0.061 * big, 0.065 * big, 2.2), ring(-0.27, 0, 0.056 * big * flare, 0.06 * big * flare, 2.2), ring(-0.268, 0, 0.04, 0.042, 2.2)],
           dark, surface, 8, half=True, caps=(False, True), angle=40)
    return m


def hunter_skirt():
    """The coat below the belt: flared, creased, split in front, lined."""
    m = Part("hunter.skirt")
    n = 16
    rows = [ring(0.02, 0, 0.207, 0.142, 2.5), ring(-0.09, 0.002, 0.232, 0.166, 2.4), ring(-0.24, 0.008, 0.27, 0.205, 2.3), ring(-0.4, 0.016, 0.31, 0.245, 2.2), ring(-0.6, 0.026, 0.352, 0.285, 2.2)]
    gap = lambda i: [0.0, 0.03, 0.09, 0.16, 0.24][i]
    crease = lambda i, j, t: 1 + [0, 0.015, 0.03, 0.05, 0.07][i] * (1 if j % 2 else -1)
    m.loft(rows, lambda i, j: COAT if j % 2 else COAT_LIT, "flat", n, arc=gap, fold=crease, caps=(False, False), angle=34)
    # Lined from the belt down: through the split you see cloth, not daylight.
    at = (0, 2, 3, 4)
    inner = [rows[i] for i in at]
    m.loft([ring(r["c"].y, r["c"].z, r["a"] - 0.014, r["b"][0] - 0.014, r["n"]) for r in inner], LINING, "flat", n, arc=lambda i: gap(at[i]), fold=lambda i, j, t: crease(at[i], j, t), caps=(False, False), angle=34, flip=True)
    for vs, ns, cols, s, ao, fn in m.faces:
        for v in vs:
            if v.y < -0.59:
                v.y += 0.028 * math.sin(v.x * 31 + v.z * 17)
    return m


def hunter_face(m, scale, lift):
    """Gaunt and weathered: a heavy brow over sunken sockets, hollow cheeks, a nose broken more than once, a scar through one eye."""
    wide = table([(-0.03, 0.05), (0.0, 0.062), (0.02, 0.07), (0.045, 0.079), (0.07, 0.09), (0.095, 0.0965), (0.12, 0.095), (0.145, 0.096), (0.18, 0.096), (0.22, 0.09)])
    deep = table([(-0.03, 0.05), (0.0, 0.092), (0.02, 0.1), (0.05, 0.1), (0.07, 0.1), (0.095, 0.0985), (0.118, 0.099), (0.14, 0.105), (0.165, 0.103), (0.19, 0.099), (0.22, 0.092)])
    back = table([(-0.03, 0.05), (0.04, 0.085), (0.07, 0.1), (0.22, 0.104)])
    nose = table([(0.064, 0.0), (0.0695, 0.011), (0.0745, 0.0275), (0.0815, 0.0315), (0.09, 0.0285), (0.099, 0.0255), (0.107, 0.0205), (0.117, 0.011), (0.128, 0.006), (0.138, 0.0)])
    nose_wide = table([(0.068, 0.0105), (0.078, 0.0115), (0.088, 0.0085), (0.099, 0.0095), (0.112, 0.0075), (0.13, 0.0085)])
    bent = table([(0.066, 0.0025), (0.082, 0.002), (0.099, -0.0035), (0.118, 0.0), (0.14, 0.0)])
    skin, lit, shadow, pit, sore, scar, grime = (linear(c) for c in (0x91877a, 0xaaa091, 0x5e544b, 0x1c1513, 0x6e4038, 0xb58b7e, 0x4c443d))
    ys = [0.03, 0.045, 0.056, 0.063, 0.068, 0.0725, 0.077, 0.082, 0.0875, 0.093, 0.0985, 0.104, 0.1095, 0.115, 0.1205, 0.126, 0.131, 0.136, 0.141, 0.147, 0.1535, 0.16, 0.167, 0.176, 0.19, 0.22]

    def cut(x, y):
        """How deep in the scar a point is: from the brow down across the left of the picture's right eye to the cheek."""
        (ax, ay), (bx, by) = (0.047, 0.164), (0.031, 0.066)
        k = max(0.0, min(1.0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)))
        return math.exp(-(math.hypot(x - ax - (bx - ax) * k, y - ay - (by - ay) * k) / 0.0036) ** 2)

    def relief(x, ax, y):
        out = nose(y) * math.exp(-(abs(x - bent(y)) / nose_wide(y)) ** 2.4)
        out += 0.008 * bump(ax, y, (0.0135, 0.0745), (0.0055, 0.006))
        # The brow is lowest over the nose and climbs outward: a scowl.
        brow = 0.1295 + 0.22 * ax
        out += 0.0125 * bump(ax, y, (0.034, brow), (0.024, 0.0075)) + 0.004 * bump(x, y, (0, 0.134), (0.012, 0.008))
        out -= 0.021 * bump(ax, y, (0.0365, 0.1135), (0.02, 0.0145)) + 0.004 * bump(ax, y, (0.08, 0.152), (0.02, 0.022))
        out += 0.0095 * bump(ax, y, (0.057, 0.093), (0.02, 0.0085)) - 0.011 * bump(ax, y, (0.057, 0.06), (0.02, 0.018))
        out -= 0.0035 * bump(ax, y, (0.027 + 0.35 * max(0.0, 0.078 - y), 0.07), (0.0045, 0.014))
        out -= 0.0022 * (bump(x, y, (0, 0.1535 + 3 * ax * ax), (0.045, 0.0026)) + bump(x, y, (0, 0.167 + 3 * ax * ax), (0.05, 0.0026)))
        out -= 0.003 * bump(ax, y, (0.0065, 0.139), (0.0022, 0.009))
        return out - 0.0028 * cut(x, y)

    def tone(x, ax, y):
        t = mix(skin, lit, 0.7 * bump(ax, y, (0.055, 0.0955), (0.018, 0.006)) + 0.6 * bump(x - bent(y), y, (0, 0.092), (0.006, 0.02)) + 0.5 * bump(ax, y, (0.034, 0.139), (0.024, 0.005)))
        t = mix(t, shadow, 0.85 * bump(ax, y, (0.058, 0.066), (0.022, 0.017)) + 0.5 * bump(ax, y, (0.08, 0.15), (0.02, 0.02)) + 0.6 * bump(ax, y, (0.027, 0.07), (0.005, 0.014)))
        t = mix(t, sore, 0.75 * bump(ax, y, (0.0365, 0.106), (0.022, 0.0125)) + 0.35 * bump(x, y, (0, 0.08), (0.012, 0.009)))
        t = mix(t, pit, 0.95 * bump(ax, y, (0.036, 0.1165), (0.019, 0.0115)) + 0.8 * bump(ax, y, (0.008, 0.069), (0.0045, 0.0035)))
        t = mix(t, grime, 0.55 * bump(x, y, (0, 0.1535 + 3 * ax * ax), (0.045, 0.0024)) + 0.55 * bump(x, y, (0, 0.167 + 3 * ax * ax), (0.05, 0.0024)) + 0.7 * bump(ax, y, (0.0065, 0.139), (0.0022, 0.009)))
        return mix(t, scar, 0.9 * cut(x, y))
    sculpt(m, ys, wide, deep, back, relief, tone, lift, scale)


def hunter_head():
    m = Part("hunter.head")
    scale, lift = 1.05, 0.028
    hunter_face(m, scale, lift)
    m.loft([ring(-0.02, -0.004, 0.05, 0.056), ring(0.07, 0.0, 0.056, 0.064)], 0x5e544b, "flat", 8, caps=(False, False))
    for s in (-1, 1):
        # Lids narrowed to a slit round the ember eyes (CharacterRig), lower toward the nose; bristling brows.
        at, turn = (s * 0.0385, 0.147, -0.0845), s * 0.12
        lid(m, at, 0.0192, lambda u: 13 + 4 * u - 18 * u * u, 88, 0x4a3b35, 0x120c0b, s, turn, thick=0.0022)
        lid(m, at, 0.019, lambda u: -19 + 5 * u + 16 * u * u, -80, 0x5c4038, 0x1d1311, s, turn, thick=0.002)
        for up, out, wide, c in ((0.0, 0.0, 0.012, 0x3f3a35), (0.0055, 0.0012, 0.0075, 0x6b655c)):
            m.strip([(s * 0.0135, 0.1655 + up, -0.1175 - out), (s * 0.0265, 0.1715 + up, -0.1205 - out), (s * 0.041, 0.1775 + up, -0.1155 - out), (s * 0.0545, 0.1815 + up, -0.1035 - out), (s * 0.068, 0.1805 + up * 0.4, -0.088 - out)], wide, 0.007, c, "flat", (-0.3 * s, 1, 0.2), smooth=True, taper=[0.8, 1.0, 0.95, 0.75, 0.2])
    # Lank grey hair, down to the collar behind and in strings beside the face.
    n = 18
    m.loft([ring(0.03, 0.022, 0.086, 0.096, 2.2), ring(0.09, 0.014, 0.1, 0.112, 2.2), ring(0.16, 0.006, 0.103, 0.116, 2.2), ring(0.262, 0.002, 0.103, 0.114, 2.2)], lambda i, j: (0x4b4742, 0x5f5a53, 0x3a3632, 0x55504a)[j * 3 % 4], "flat", n,
           arc=lambda i: (1.9, 1.65, 1.4, 1.2)[i], fold=lambda i, j, t: (0.94 if j in (0, n) else 1.0) + 0.028 * (1 if j % 2 else -1), caps=(False, False), angle=40)
    for s in (-1, 1):
        for z, x, long, c in ((-0.052, 0.09, 0.165, 0x55504a), (-0.03, 0.1, 0.215, 0x3f3b36), (-0.006, 0.105, 0.19, 0x625d55)):
            y = 0.235
            m.strip([(s * x, y, z), (s * (x + 0.005), y - long * 0.4, z - 0.004), (s * (x + 0.001), y - long * 0.75, z - 0.001), (s * (x - 0.006), y - long, z - 0.008)], 0.021, 0.006, c, "flat", (0.25 * s, 0, 1), smooth=True, taper=[1, 0.9, 0.7, 0.15])
    # A rag wound over the mouth and jaw: creased bands, each at its own angle, the last tucked under the nose.
    def creases(p):
        return lambda i, j, t: 1 + 0.016 * math.sin(j * 2.4 + p + i * 1.3) + (0.012 if j % 3 == 0 else 0)
    for q, (y, z, a, b, tilt, c) in enumerate(((-0.004, -0.004, 0.083, 0.098, 0.12, WRAP), (0.03, -0.006, 0.09, 0.104, -0.13, WRAP_LIT), (0.066, -0.005, 0.0955, 0.108, 0.13, WRAP))):
        m.loft([ring(y - 0.024, z, a - 0.005, (b - 0.004, b + 0.006), 2.2, tilt), ring(y - 0.006, z, a + 0.003, (b + 0.004, b + 0.01), 2.2, tilt), ring(y + 0.014, z, a + 0.0035, (b + 0.004, b + 0.011), 2.2, tilt), ring(y + 0.027, z, a, (b, b + 0.008), 2.2, tilt), ring(y + 0.03, z, a - 0.012, (b - 0.014, b - 0.004), 2.2, tilt)],
               c, "flat", 20, angle=60, caps=(False, False), fold=creases(q * 2.1))
    m.strip([(0.05, 0.04, -0.104), (0.06, -0.01, -0.128), (0.054, -0.07, -0.142), (0.066, -0.145, -0.15)], 0.052, 0.01, WRAP_LIT, smooth=True, taper=[1, 1, 0.85, 0.45])
    # Hat: a wide brim that dips in front and lifts at the sides, a tall pinched crown.
    k = 15
    def wave(p):
        for f in p.faces[start:]:
            for v in f[0]:
                d = math.hypot(v.x, v.z)
                if d > 0.16 and v.y < 0.3:
                    q = (d - 0.16) / 0.15
                    v.y += q * (0.03 * abs(v.x) / d - 0.028 * max(0, -v.z) / d - 0.012 * max(0, v.z) / d) + 0.006 * q * math.sin(math.atan2(v.z, v.x) * 5 + 1)
    start = len(m.faces)
    m.loft([ring(0.252, 0, 0.09, 0.095), ring(0.232, 0, 0.2, 0.205), ring(0.236, 0, 0.3, 0.31), ring(0.25, 0, 0.302, 0.312), ring(0.254, 0, 0.2, 0.205), ring(0.27, 0, 0.125, 0.135)],
           HAT, "flat", k, half=True, caps=(False, False), angle=50)
    wave(m)
    m.loft([ring(0.258, 0.0, 0.135, 0.145, 2.1), ring(0.304, 0.003, 0.131, 0.141, 2.1), ring(0.308, 0.003, 0.12, 0.13, 2.1)], HAT_BAND, "flat", 12, half=True, caps=(False, False), angle=40)
    m.loft([ring(0.3, 0, 0.125, 0.135, 2.1), ring(0.33, 0.006, 0.122, 0.132, 2.2), ring(0.405, 0.016, 0.1, 0.12, 2.4), ring(0.435, 0.02, 0.082, 0.102, 2.6), ring(0.42, 0.018, 0.045, 0.07, 2.2)], HAT, "flat", 10, half=True, caps=(False, True), angle=45,
           fold=lambda i, j, t: 1 - (0.16 if i in (2, 3) and front(j, 10, 2) else 0))
    # Pulled down over the brow.
    nudge(m, start, lambda v: setattr(v, "y", v.y - 0.018 + 0.05 * v.z))
    return m


def club():
    m = Part("hunter.club")
    m.loft([ring(0.085, 0, 0.026, 0.026), ring(0.065, 0, 0.041, 0.041), ring(0.03, 0, 0.026, 0.026)], IRON, "flat", 6, caps=(True, False))
    m.loft([ring(0.04, 0, 0.027, 0.027), ring(-0.12, 0.0, 0.032, 0.032), ring(-0.13, 0, 0.027, 0.027), ring(-0.35, 0.006, 0.035, 0.035, x=0.008), ring(-0.58, 0.0, 0.044, 0.044, x=-0.004)],
           lambda i, j: LEATHER if i < 2 else WOOD, "flat", 7, angle=40, caps=(False, False))
    # The head: a root burr, split and lumpy.
    m.loft([ring(-0.57, 0, 0.044, 0.044), ring(-0.62, 0.0, 0.062, 0.06), ring(-0.7, 0.0, 0.076, 0.074), ring(-0.8, 0.0, 0.084, 0.082), ring(-0.87, 0.0, 0.074, 0.074), ring(-0.905, 0, 0.045, 0.045)],
           lambda i, j: WOOD_DARK if j % 4 == 0 else WOOD, "flat", 9, caps=(False, True), angle=35, fold=lambda i, j, t: 1 + 0.07 * math.sin(j * 2.4 + i * 1.7))
    for y, r in ((-0.665, 0.077), (-0.835, 0.092)):
        m.loft([ring(y + 0.022, 0, r - 0.01, r - 0.01), ring(y + 0.014, 0, r, r), ring(y - 0.02, 0, r - 0.002, r - 0.002)], IRON, "flat", 9, angle=30, caps=(False, False))
    for i in range(6):
        a = math.tau * i / 6
        c, s = math.cos(a), math.sin(a)
        m.tube([(c * 0.076, -0.752, s * 0.076), (c * 0.128, -0.752, s * 0.128)], [0.018, 0.003], IRON, "flat", 4, jitter=0)
    return m


def build():
    parts = dict(
        torso=survivor_torso(), pelvis=survivor_pelvis(), head=survivor_head(), thigh=survivor_thigh(), shin=survivor_shin(), foot=survivor_foot(),
        arm=survivor_arm(), fore=survivor_forearm(),
        hand=hand("survivor.hand", SKIN, None, 0.4, 1.0, sides=4),
        bare=hand("survivor.fist", SKIN, None, 0.95, 1.0, 0xb58763, sides=6),
        htorso=hunter_torso(), cape=hunter_cape(), skirt=hunter_skirt(), hhead=hunter_head(),
        hthigh=hunter_thigh(), hshin=hunter_shin(), hfoot=hunter_foot(), harm=upper_arm("hunter.arm", COAT, "flat", 0.98), hfore=forearm("hunter.forearm", COAT, "flat", COAT_LIT, 1.02, 1.3),
        hhand=hand("hunter.hand", LEATHER, None, 0.45, 1.2, fingers=3), fist=hand("hunter.fist", LEATHER, None, 0.98, 1.2, fingers=3), club=club())
    p = parts

    def body(torso, head, arm, fore, handr, handl, wide, leg, shin, foot, extra):
        out = [(torso, (0, 0.86, 0), 0), (head, (0, 1.4, 0), 0)] + extra
        for s in (1, -1):
            side = lambda q: q if s > 0 else q.mirrored()
            h = handr if s > 0 else handl.mirrored()
            out += [(side(leg), (s * 0.1, 0.86, 0), 0), (side(shin), (s * 0.1, 0.46, 0), 0), (side(foot), (s * 0.1, 0.06, 0), 0),
                    (side(arm), (s * wide, 1.36, 0), 0), (side(fore), (s * wide, 1.06, 0), 0), (h, (s * wide, 0.78, 0), 0)]
        return out
    survivor = body(p["torso"], p["head"], p["arm"], p["fore"], p["hand"], p["hand"], 0.26, p["thigh"], p["shin"], p["foot"], [(p["pelvis"], (0, 0.86, 0), 0)])
    hunter = body(p["htorso"], p["hhead"], p["harm"], p["hfore"], p["fist"], p["hhand"], 0.3, p["hthigh"], p["hshin"], p["hfoot"], [(p["skirt"], (0, 0.86, 0), 0), (p["cape"], (0, 0.86, 0), 0)])
    shade_together(survivor)
    shade_together(hunter)
    # Never in the hunter's right hand during that pass, or in the survivor's.
    shade_together([(p["club"], (0, 0, 0), 0)])
    shade_together([(p["bare"], (0, 0, 0), 0)])
    shade_together([(p["hhand"], (0, 0, 0), 0)])
    hunter.append((p["club"], (0.3, 0.7, -0.02), 0.55))
    return list(parts.values()), survivor, hunter


if __name__ == "__main__":
    parts, survivor, hunter = build()
    a, b = assemble("survivor", survivor, {TINT: 0xe8553a}), assemble("hunter", hunter)
    print({m.name: m.triangles() for m in parts})
    print("TRIS survivor", a.triangles(), "hunter", b.triangles())
    if "--preview" in sys.argv:
        turned = []
        for m in (a, b):
            for deg in (0, 45, 90, 180) if m is a else (0, 180):
                t = Part(f"{m.name}{deg}")
                t.merge(m, (0, 0, 0), (0, math.radians(deg), 0))
                turned.append(t)
        preview(turned, os.path.join(ROOT, "test-artifacts", "people.png"), (1800, 700), cols=6, cell=1.9)
    else:
        bundle("characters/people", parts)
