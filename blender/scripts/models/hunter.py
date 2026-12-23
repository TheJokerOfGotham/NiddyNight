"""
The hunter: one skin on the pivots of client/src/player/CharacterRig.ts, modelled standing with the arms
hanging straight and the club in the right hand. The ember eyes are drawn by the game, unlit.
"""
import math, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from niddy import SURFACES, bundle, linear
from figure import FWD, Part, nudge, ring
from face import bump, lid, mix, sculpt, table
from flesh import Flesh, blend, ease, tone
from survivor import glove, pivots, placed

NECK, X = (0, 1.4, 0), 0.3
COAT, COAT_LIT, COAT_DARK, LINING = 0x33271f, 0x40312a, 0x211815, 0x431b17
HAT, HAT_EDGE, HAT_BAND = 0x241d1a, 0x171210, 0x4a1713
WRAP, WRAP_LIT, GLOVE, LEATHER, BRASS, IRON = 0x3a302b, 0x4a3e36, 0x3b291e, 0x4a3524, 0x8f7640, 0x5d6066
WOOD, WOOD_DARK, TROUSERS, BOOT = 0x5a4029, 0x3c2a1b, 0x34333f, 0x33251b
SLOT = {s: i for i, s in enumerate(SURFACES)}
clamp = lambda v: np.clip(v, 0, 1)
ALL, FINE, COARSE = ("", "@medium", "@low"), ("", "@medium"), ("@low",)


def skirt_weights(p):
    """Belt: hips and chest; lower down pushed by the thighs, each side by its own, behind it by the calves; the rest swings (hem)."""
    x, y, z = p[:, 0], p[:, 1] - 0.86, p[:, 2]
    bones = ["hips", "chest", "leg.l", "leg.r", "knee.l", "knee.r", "hem"]
    w = np.zeros((len(p), 7))
    k = clamp(0.5 - y / 0.24)
    low = np.minimum(1, (-0.04 - y) / 0.32)
    right = clamp(0.5 + x / 0.3)
    right = right * right * (3 - 2 * right)
    legs, calf = 0.88 * low, 0.65 * clamp((-0.36 - y) / 0.2) * clamp(z / 0.1)
    top, back = y > -0.04, (y <= -0.04) & (calf > 0)
    rest = ~top & ~back
    w[top, 0], w[top, 1] = k[top], 1 - k[top]
    w[back, 2], w[back, 3], w[back, 4], w[back, 5] = ((1 - calf) * (1 - right))[back], ((1 - calf) * right)[back], (calf * (1 - right))[back], (calf * right)[back]
    w[rest, 2], w[rest, 3], w[rest, 6], w[rest, 0] = (legs * (1 - right))[rest], (legs * right)[rest], ((1 - legs) * low)[rest], ((1 - legs) * (1 - low))[rest]
    return bones, w


def cape_weights(p):
    """Over the shoulders; it lifts with the arms."""
    k = clamp((np.abs(p[:, 0]) - 0.17) / 0.2)
    k = 0.5 * k * k * (3 - 2 * k) * clamp((1.46 - p[:, 1]) / 0.12)
    left = p[:, 0] < 0
    return ["chest", "arm.l", "arm.r"], np.stack([1 - k, k * left, k * ~left], axis=1)


def torn(m, low, by, seed):
    """A ragged hem: points hang lower than others."""
    for f in m.faces:
        for v in f[0]:
            if v.y < low:
                a = math.atan2(v.z, v.x) * 1.0 + seed
                v.y += by * (math.sin(a * 13) * 0.5 + math.sin(a * 23 + 1) * 0.35 + math.sin(a * 41 + 2) * 0.25)


def skirt(low):
    m, n = Part("skirt"), 18 if low else 44
    rows = [ring(0.88, 0, 0.207, 0.142, 2.5), ring(0.77, 0.002, 0.232, 0.166, 2.4), ring(0.62, 0.008, 0.27, 0.205, 2.3), ring(0.46, 0.016, 0.31, 0.245, 2.2), ring(0.35, 0.021, 0.332, 0.266, 2.2), ring(0.26, 0.026, 0.352, 0.285, 2.2)]
    deep, gap = (0, 0.012, 0.028, 0.045, 0.055, 0.062), lambda i: (0.0, 0.03, 0.09, 0.16, 0.2, 0.24)[i]
    fold = lambda i, j, t: 1 + deep[i] * (math.sin(j / n * math.tau * 9 + 0.7 * i) * 0.75 + math.sin(j / n * math.tau * 17 + 2) * 0.35)
    m.loft(rows, lambda i, j: COAT, "flat", n, arc=gap, fold=fold, caps=(False, False), angle=80)
    inner = [ring(r["c"].y, r["c"].z, r["a"] - 0.012, r["b"][0] - 0.012, r["n"]) for r in rows]
    m.loft(inner, LINING, "flat", n, arc=gap, fold=fold, caps=(False, False), angle=80, flip=True)
    torn(m, 0.262, 0.035, 0.4)
    return m


def cape(low):
    m, n = Part("cape"), 16 if low else 40
    fold = lambda i, j, t: 1 + (0, 0.004, 0.012, 0.028, 0.04)[i] * (math.sin(j / n * math.tau * 8 + 1) * 0.8 + math.sin(j / n * math.tau * 15) * 0.4)
    rows = [ring(1.435, 0.012, 0.1, 0.095, 2.1), ring(1.428, 0.012, 0.215, 0.145, 2.1), ring(1.382, 0.01, 0.345, 0.178, 2.3), ring(1.27, 0.01, 0.398, 0.198, 2.4), ring(1.13, 0.012, 0.41, 0.222, 2.4)]
    arc = lambda i: 0.1 + 0.14 * i
    m.loft(rows, lambda i, j: COAT_LIT, "flat", n, arc=arc, caps=(False, False), angle=80, fold=fold)
    m.loft([ring(r["c"].y - 0.004, r["c"].z, r["a"] - 0.012, r["b"][0] - 0.012, r["n"]) for r in rows[1:]], COAT_DARK, "flat", n, arc=lambda i: arc(i + 1), fold=lambda i, j, t: fold(i + 1, j, t), caps=(False, False), angle=80, flip=True)
    torn(m, 1.132, 0.03, 1.7)
    collar, c = Part("collar"), 10 if low else 22
    collar.loft([ring(1.385, 0.012, 0.135, 0.115, 2.2), ring(1.48, 0.016, 0.148, 0.132, 2.2), ring(1.565, 0.024, 0.176, 0.16, 2.2)], COAT_LIT, "flat", c, arc=lambda i: 0.42 + 0.2 * i, caps=(False, False), angle=70)
    collar.loft([ring(1.565, 0.024, 0.176, 0.16, 2.2), ring(1.48, 0.016, 0.138, 0.122, 2.2), ring(1.405, 0.012, 0.118, 0.1, 2.2)], LINING, "flat", c, arc=lambda i: 0.82 - 0.2 * i, caps=(False, False), angle=70, flip=True)
    return m, collar


def trimmings(b):
    """Belt and buckle, the double-breasted front with two rows of buttons, turned-back cuffs."""
    belt = Part("belt")
    belt.loft([ring(0.853, 0, 0.207, 0.142, 2.5), ring(0.855, 0, 0.222, 0.157, 2.5), ring(0.915, 0, 0.222, 0.157, 2.5), ring(0.917, 0, 0.205, 0.14, 2.5)], LEATHER, "flat", 24, half=True, angle=40, caps=(False, False))
    b.add(belt, "chest", "leather", 0.4)
    metal = Part("buckle")
    metal.box((0, 0.885, -0.16), (0.078, 0.07, 0.016), BRASS, "flat", 0.006, jitter=0)
    for x in (-0.075, 0.035):
        for y in (0.99, 1.1, 1.21):
            at = b.onto([(x, y, -0.2)], 0.004, "coat")[0]
            metal.cyl(tuple(at), 0.0165, 0.014, BRASS, "flat", 10, rot=(-math.pi / 2, 0, 0), jitter=0)
    b.add(metal, "chest", "metal", 0.8)
    inner = Part("plate")
    inner.box((0, 0.885, -0.169), (0.046, 0.038, 0.008), LEATHER, "flat", 0.003, jitter=0)
    b.add(inner, "chest", "leather", 0.4)
    front = Part("front")
    ys = np.linspace(0.93, 1.37, 7)
    path = [tuple(v) for v in b.onto([(0.07 + 0.006 * math.sin(i), y, -0.2) for i, y in enumerate(ys)], 0.006, "coat")]
    front.strip(path, 0.024, 0.014, COAT_LIT, "flat", (1, 0, 0), smooth=True)
    b.add(front, "chest", "cloth", 0.0)
    for side, s in (("r", 1), ("l", -1)):
        cuff = Part("cuff")
        r = lambda y, a, c: ring(y, 0, a, c, 2.1, x=s * X)
        cuff.loft([r(0.8, 0.034, 0.037), r(0.79, 0.06, 0.063), r(0.788, 0.077, 0.08), r(0.795, 0.0815, 0.0845), r(0.868, 0.0755, 0.079), r(0.874, 0.069, 0.072), r(0.868, 0.06, 0.063)], COAT_LIT, "flat", 16, half=True, caps=(False, False), angle=60)
        b.add(cuff, f"elbow.{side}", "cloth", 0.0)


def hunter_face(m, scale, lift, coarse=False):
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
    sculpt(m, ys, wide, deep, back, relief, tone, lift, scale, coarse=coarse)


def head(b, low):
    levels = COARSE if low else FINE
    face, hair, wrap, hat, band = (Part(n) for n in ("face", "hair", "wrap", "hat", "band"))
    hunter_face(face, 1.05, 0.028, low)
    face.loft([ring(-0.03, 0.002, 0.052, 0.056), ring(0.07, 0.0, 0.056, 0.064)], 0x5e544b, "flat", 10, caps=(False, False))
    for s in (-1, 1):
        at, turn, steps = (s * 0.0385, 0.147, -0.0845), s * 0.12, 5 if low else 9
        lid(face, at, 0.0192, lambda u: 13 + 4 * u - 18 * u * u, 88, 0x4a3b35, 0x120c0b, s, turn, thick=0.0022, steps=steps)
        lid(face, at, 0.019, lambda u: -19 + 5 * u + 16 * u * u, -80, 0x5c4038, 0x1d1311, s, turn, thick=0.002, steps=steps)
        for up, out, wide, c in ((0.0, 0.0, 0.012, 0x3f3a35), (0.0055, 0.0012, 0.0075, 0x6b655c))[:1 if low else 2]:
            hair.strip([(s * 0.0135, 0.1655 + up, -0.1175 - out), (s * 0.0265, 0.1715 + up, -0.1205 - out), (s * 0.041, 0.1775 + up, -0.1155 - out), (s * 0.0545, 0.1815 + up, -0.1035 - out), (s * 0.068, 0.1805 + up * 0.4, -0.088 - out)], wide, 0.007, c, "flat", (-0.3 * s, 1, 0.2), smooth=True, taper=[0.8, 1.0, 0.95, 0.75, 0.2])
    n = 14 if low else 30
    hair.loft([ring(0.03, 0.022, 0.086, 0.096, 2.2), ring(0.09, 0.014, 0.1, 0.112, 2.2), ring(0.16, 0.006, 0.103, 0.116, 2.2), ring(0.262, 0.002, 0.103, 0.114, 2.2)], lambda i, j: (0x4b4742, 0x57524c, 0x45413c)[j % 3], "flat", n,
              arc=lambda i: (1.9, 1.65, 1.4, 1.2)[i], fold=lambda i, j, t: (0.94 if j in (0, n) else 1.0) + 0.018 * (1 if j % 2 else -1), caps=(False, False), angle=70)
    for s in (-1, 1):
        for z, x, long, c in ((-0.052, 0.09, 0.165, 0x55504a), (-0.03, 0.1, 0.215, 0x3f3b36), (-0.006, 0.105, 0.19, 0x625d55)):
            y = 0.235
            hair.strip([(s * x, y, z), (s * (x + 0.005), y - long * 0.4, z - 0.004), (s * (x + 0.001), y - long * 0.75, z - 0.001), (s * (x - 0.006), y - long, z - 0.008)], 0.021, 0.006, c, "flat", (0.25 * s, 0, 1), smooth=True, taper=[1, 0.9, 0.7, 0.15])
    k = 14 if low else 32
    creases = lambda p: lambda i, j, t: 1 + 0.014 * math.sin(j / k * 48 + p + i * 1.3)
    for q, (y, z, a, c, tilt, col) in enumerate(((-0.004, -0.004, 0.083, 0.098, 0.12, WRAP), (0.03, -0.006, 0.09, 0.104, -0.13, WRAP_LIT), (0.066, -0.005, 0.0955, 0.108, 0.13, WRAP))):
        wrap.loft([ring(y - 0.024, z, a - 0.005, (c - 0.004, c + 0.006), 2.2, tilt), ring(y - 0.006, z, a + 0.003, (c + 0.004, c + 0.01), 2.2, tilt), ring(y + 0.014, z, a + 0.0035, (c + 0.004, c + 0.011), 2.2, tilt), ring(y + 0.027, z, a, (c, c + 0.008), 2.2, tilt), ring(y + 0.03, z, a - 0.012, (c - 0.014, c - 0.004), 2.2, tilt)],
                  col, "flat", k, angle=60, caps=(False, False), fold=creases(q * 2.1))
    wrap.strip([(0.05, 0.04, -0.104), (0.06, -0.01, -0.128), (0.054, -0.07, -0.142), (0.066, -0.145, -0.15)], 0.052, 0.008, WRAP_LIT, smooth=True, taper=[1, 1, 0.85, 0.45])
    # The hat: a wide brim, dipping in front and curling at the edge, a tall pinched crown.
    h = 18 if low else 40
    hat.loft([ring(0.252, 0, 0.09, 0.095), ring(0.232, 0, 0.2, 0.205), ring(0.236, 0, 0.3, 0.31), ring(0.244, 0, 0.306, 0.316), ring(0.25, 0, 0.301, 0.311), ring(0.254, 0, 0.2, 0.205), ring(0.27, 0, 0.125, 0.135)],
             lambda i, j: HAT_EDGE if i < 3 else HAT, "flat", h, half=True, caps=(False, False), angle=70)
    def wave(v):
        d = math.hypot(v.x, v.z)
        if d > 0.16:
            q, a = (d - 0.16) / 0.15, math.atan2(v.z, v.x)
            v.y += q * (0.03 * abs(v.x) / d - 0.028 * max(0, -v.z) / d - 0.012 * max(0, v.z) / d) + 0.007 * q * math.sin(a * 5 + 1) + 0.003 * q * math.sin(a * 11)
    nudge(hat, 0, wave)
    c = 12 if low else 28
    band.loft([ring(0.256, 0.0, 0.133, 0.143, 2.1), ring(0.26, 0.0, 0.136, 0.146, 2.1), ring(0.304, 0.003, 0.131, 0.141, 2.1), ring(0.308, 0.003, 0.12, 0.13, 2.1)], HAT_BAND, "flat", c, half=True, caps=(False, False), angle=40)
    pinch = lambda i, j, t: 1 - (0.16 * math.exp(-(min(j + 0.5, c - 0.5 - j) / c * 8) ** 2) if i in (2, 3) else 0)
    hat.loft([ring(0.3, 0, 0.125, 0.135, 2.1), ring(0.33, 0.006, 0.122, 0.132, 2.2), ring(0.405, 0.016, 0.1, 0.12, 2.4), ring(0.435, 0.02, 0.082, 0.102, 2.6), ring(0.42, 0.018, 0.045, 0.07, 2.2)], HAT, "flat", c, half=True, caps=(False, True), angle=70, fold=pinch)
    for p in (hat, band):
        nudge(p, 0, lambda v: setattr(v, "y", v.y - 0.018 + 0.05 * v.z))
    for p, pattern, gloss in ((face, "flat", 0.12), (hair, "hair", 0.2), (wrap, "cloth", 0.0), (hat, "leather", 0.22), (band, "cloth", 0.0)):
        b.add(placed(p, NECK), "head", pattern, gloss, levels)


def club(b, low):
    """A root burr on a haft, split and lumpy, bound and studded with iron."""
    n, levels = 7 if low else 14, COARSE if low else FINE
    wood, iron, grip = Part("wood"), Part("iron"), Part("grip")
    iron.loft([ring(0.09, 0, 0.02, 0.02), ring(0.08, 0, 0.036, 0.036), ring(0.06, 0, 0.041, 0.041), ring(0.03, 0, 0.026, 0.026)], IRON, "flat", n, caps=(True, False), angle=50)
    grip.loft([ring(0.04, 0, 0.027, 0.027)] + [ring(0.02 - 0.026 * i, 0, 0.0325 if i % 2 else 0.0285, 0.0325 if i % 2 else 0.0285) for i in range(6)] + [ring(-0.14, 0, 0.026, 0.026)], LEATHER, "flat", n, angle=70, caps=(False, False))
    wood.loft([ring(-0.125, 0, 0.027, 0.027), ring(-0.35, 0.006, 0.035, 0.035, x=0.008), ring(-0.58, 0.0, 0.044, 0.044, x=-0.004), ring(-0.62, 0.0, 0.062, 0.06), ring(-0.7, 0.0, 0.076, 0.074), ring(-0.76, 0.004, 0.086, 0.08), ring(-0.82, 0.0, 0.085, 0.084), ring(-0.875, 0.0, 0.073, 0.073), ring(-0.91, 0, 0.042, 0.042)],
              lambda i, j: WOOD_DARK if j % 5 == 0 else WOOD, "flat", n, caps=(False, True), angle=60, fold=lambda i, j, t: 1 + (0.085 if i > 2 else 0.03) * math.sin(j / n * 21 + i * 1.7))
    for y, r in ((-0.665, 0.079), (-0.835, 0.094)):
        iron.loft([ring(y + 0.022, 0, r - 0.012, r - 0.012), ring(y + 0.018, 0, r, r), ring(y - 0.018, 0, r, r), ring(y - 0.022, 0, r - 0.012, r - 0.012)], IRON, "flat", n + 4, angle=40, caps=(False, False))
    for i in range(6):
        a = math.tau * i / 6
        iron.tube([(math.cos(a) * 0.07, -0.752, math.sin(a) * 0.07), (math.cos(a) * 0.09, -0.752, math.sin(a) * 0.09), (math.cos(a) * 0.13, -0.752, math.sin(a) * 0.13)], [0.02, 0.016, 0.002], IRON, "flat", 4 if low else 7, jitter=0)
    for p, pattern, gloss in ((wood, "bark", 0.15), (iron, "metal", 0.75), (grip, "leather", 0.35)):
        b.add(placed(p, (X, 0.7, -0.02), (0.55, 0, 0)), "club", pattern, gloss, levels)


def legs(b):
    b.surface("")
    b.cone("leg.r", (0.1, 0.87, 0), (0.1, 0.48, -0.004), 0.084, 0.063, 0.05, pair=True)
    b.ell("knee.r", (0.1, 0.46, -0.01), (0.063, 0.066, 0.066), 0.035, pair=True)
    b.cone("knee.r", (0.1, 0.45, 0.0), (0.1, 0.28, 0.008), 0.064, 0.075, 0.04, pair=True)
    b.folds[""] = lambda p: 0.004 * np.sin(p[:, 1] * 70 + 2 * np.sin(p[:, 2] * 21 + np.abs(p[:, 0]) * 13))
    b.trims[""] = lambda p: 0.22 - p[:, 1]
    b.surface("boots")
    b.cone("knee.r", (0.1, 0.27, 0.008), (0.1, 0.1, 0.006), 0.068, 0.052, 0.03, pair=True)
    b.cone("foot.r", (0.1, 0.11, 0.004), (0.1, 0.055, 0.008), 0.052, 0.05, 0.03, pair=True)
    b.ell("foot.r", (0.1, 0.052, -0.02), (0.05, 0.045, 0.085), 0.03, pair=True)
    b.ell("foot.r", (0.1, 0.04, -0.105), (0.055, 0.037, 0.085), 0.03, pair=True)
    b.folds["boots"] = lambda p: 0.0025 * np.sin(p[:, 1] * 95) * ease(0.06, 0.1, p[:, 1])
    b.trims["boots"] = lambda p: np.maximum(0.014 - p[:, 1], p[:, 1] - 0.265)
    for side, s in (("r", 1), ("l", -1)):
        sole = Part("sole")
        sole.loft([ring(0.0, -0.05, 0.057, (0.137, 0.118), 2.5, x=s * 0.1), ring(0.018, -0.05, 0.061, (0.142, 0.122), 2.5, x=s * 0.1)], 0x1c1410, "flat", 14, angle=30, caps=(True, True))
        b.add(sole, f"foot.{side}", "leather", 0.1)


def coat(b):
    b.surface("coat")
    b.softness.update({"chest": 0.045, "arm.r": 0.04, "arm.l": 0.04, "elbow.r": 0.03, "elbow.l": 0.03})
    b.ell("chest", (0, 1.22, 0.004), (0.215, 0.2, 0.142), 0.1)
    b.ell("chest", (0, 1.31, 0.012), (0.2, 0.08, 0.105), 0.08)
    b.cone("chest", (0, 1.15, 0), (0, 0.84, 0), 0.138, 0.137, 0.08, 1.45)
    b.cone("chest", (0.05, 1.385, 0.008), (0.23, 1.32, 0.004), 0.055, 0.062, 0.06, pair=True)
    b.cone("arm.r", (X - 0.02, 1.3, 0), (X, 1.07, 0.004), 0.074, 0.066, 0.05, pair=True)
    b.ell("elbow.r", (X, 1.06, 0.008), (0.065, 0.06, 0.068), 0.04, pair=True)
    b.cone("elbow.r", (X, 1.05, 0.0), (X, 0.79, 0.0), 0.067, 0.06, 0.04, pair=True)
    x, y, z = (lambda p: np.abs(p[:, 0])), (lambda p: p[:, 1]), (lambda p: p[:, 2])
    # The sleeves hang against the body without belonging to it.
    b.apart["chest"] = lambda p: ease(0.212, 0.23, x(p)) * ease(1.22, 1.12, y(p))
    for bone in ("arm.r", "arm.l", "elbow.r", "elbow.l"):
        b.apart[bone] = lambda p: ease(0.23, 0.212, x(p)) * ease(1.22, 1.12, y(p))
    def fold(p):
        sleeve = ease(0.225, 0.25, x(p))
        crease = 0.0055 * np.sin(y(p) * 62 + 3 * np.sin(z(p) * 16 + x(p) * 9)) * (0.3 + 1.0 * np.exp(-((y(p) - 1.06) / 0.07) ** 2) + 0.7 * np.exp(-((y(p) - 1.24) / 0.05) ** 2))
        body = 0.005 * np.sin(np.arctan2(z(p), p[:, 0]) * 10 + y(p) * 7) * ease(1.3, 0.95, y(p))
        return sleeve * crease + (1 - sleeve) * body
    b.folds["coat"] = fold
    b.trims["coat"] = lambda p: np.where(x(p) > 0.225, 0.8, 0.86) - y(p)
    b.surface("gloves")
    b.fine["gloves"] = 0.0046
    glove(b, X, 0.95, "r", 1.18, False)
    glove(b, X, 0.35, "l", 1.18, False)
    b.trims["gloves"] = lambda p: p[:, 1] - 0.86


FLAT = {"": (TROUSERS, "cloth", 0.0), "boots": (BOOT, "leather", 0.45), "coat": (COAT, "cloth", 0.0), "gloves": (GLOVE, "leather", 0.4)}


def paint(p, n, body):
    count = len(p)
    color, pattern, gloss = FLAT[body]
    c = np.tile(tone(color), (count, 1)) * (0.75 + 0.25 * ease(-0.8, 0.1, n[:, 1]))[:, None]
    if body == "coat":  # rubbed pale at the elbows, shoulders and down the back
        c = blend(c, tone(0x54443a), 0.5 * np.exp(-((p[:, 1] - 1.05) / 0.05) ** 2) * ease(0.1, 0.8, n[:, 2]) + 0.25 * ease(0.5, 1, n[:, 1]))
    if body == "boots":
        c = blend(c, tone(0x6b5a45), 0.45 * ease(0.07, 0.015, p[:, 1]))
    return c, np.full(count, SLOT["flat"]), np.full(count, SLOT[pattern]), np.full(count, gloss)


def hunter():
    at = pivots(X)
    at.update(hem=(0, 0.86, 0), club=(X, 0.7, -0.02))
    b = Flesh("hunter", at, soft=0.025)
    legs(b)
    coat(b)
    trimmings(b)
    for low, levels in ((False, FINE), (True, COARSE)):
        b.add(skirt(low), skirt_weights, "cloth", 0.0, levels)
        for p in cape(low):
            b.add(p, cape_weights, "cloth", 0.0, levels)
        head(b, low)
        club(b, low)
    return b.build({"": 2600, "@medium": 1300, "@low": 500}, paint, voxel=0.012, ao=0.55, reach=0.2, share={"": 0.5, "boots": 0.5, "coat": 1.5, "gloves": 0.8})


if __name__ == "__main__":
    bundle("characters/hunter", hunter())
