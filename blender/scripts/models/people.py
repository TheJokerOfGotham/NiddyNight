"""
The survivor and the hunter: one model per moving part, around the pivots of client/src/player/CharacterRig.ts.
Faces with the surface "fabric" take the player's jacket colour. Right-hand parts; the game mirrors them.
"""
import math, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
from niddy import bundle, preview, ROOT
from figure import FWD, Part, assemble, grey, ring, shade_together

SKIN, SKIN_RED, STUBBLE, LIP = 0xb48c6e, 0xa87358, 0x8c6b56, 0x74493c
PALE, HOLLOW, WRAP, WRAP_LIT = 0x8f8a80, 0x231d1b, 0x3a302b, 0x4a3e36
TROUSERS, KNEE = 0x34333f, 0x4a4652
BOOTS, SOLE, LACE = 0x3a2b20, 0x5a4a3b, 0x8a7a60
GLOVE, GLOVE_CUFF, LEATHER = 0x3a302a, 0x4a3c32, 0x4a3524
BRASS, ZIP, STRAP, FRAME = 0x9a8048, 0x9aa0a8, 0x26201d, 0x4b4a48
PACK, PACK_LIT, CANVAS = 0x4a4632, 0x5c573f, 0x6e6547
COAT, COAT_LIT, COAT_DARK, LINING = 0x2c201c, 0x3a2a24, 0x1c1411, 0x3a1714
HAT, HAT_BAND = 0x211b18, 0x5a1c16
WOOD, WOOD_DARK, IRON = 0x5a4029, 0x3c2a1b, 0x63666c
# Shades of the jacket: the tint is multiplied by these.
JACKET, FOLD, DARK = grey(1.0), grey(0.8), grey(0.58)
TINT = "fabric"


def front(j, sides, reach):
    """Is column j within `reach` columns of the middle of the front (angle -90 degrees)?"""
    return min(j, sides - 1 - j) < reach


# ---------------------------------------------------------------- survivor
def survivor_torso():
    m = Part("survivor.torso")
    n = 14
    # A blouson: gathered into a dark waistband, full over the belly and shoulder blades.
    fold = lambda i, j, t: 1 + (0.035 if (i in (2, 3)) and j % 2 else 0) - (0.02 if i == 5 and j % 3 == 0 else 0)
    m.loft([
        ring(-0.075, 0.0, 0.175, 0.118, 2.6), ring(-0.02, 0.0, 0.182, 0.122, 2.6), ring(0.0, 0.0, 0.208, 0.14, 2.6),
        ring(0.07, 0.0, 0.21, (0.146, 0.135), 2.6), ring(0.2, 0.0, 0.2, (0.132, 0.122), 2.7), ring(0.33, 0.0, 0.217, (0.14, 0.13), 2.7),
        ring(0.42, 0.004, 0.23, (0.132, 0.13), 2.6), ring(0.51, 0.008, 0.215, (0.1, 0.105), 2.3), ring(0.56, 0.01, 0.11, 0.085, 2.0),
    ], lambda i, j: DARK if i < 1 else FOLD if i == 1 else JACKET, TINT, n, half=True, fold=fold, angle=38, caps=(False, False))
    # Collar: turned up, open at the throat.
    m.loft([ring(0.49, 0.008, 0.118, 0.105, 2.2), ring(0.545, 0.006, 0.112, 0.108, 2.2), ring(0.6, 0.012, 0.122, 0.112, 2.2)],
           DARK, TINT, 10, arc=lambda i: 0.25 + 0.17 * i, caps=(False, False), angle=40)
    m.loft([ring(0.6, 0.012, 0.122, 0.112, 2.2), ring(0.53, 0.008, 0.095, 0.09, 2.2)],
           grey(0.45), TINT, 10, arc=lambda i: 0.59, caps=(False, False), flip=True)
    m.loft([ring(0.47, 0.01, 0.06, 0.06), ring(0.585, 0.0, 0.055, 0.055)], SKIN, "flat", 8, caps=(False, False))
    # Zip, pockets with flaps, waistband buckle.
    m.strip([(0, 0.0, -0.15), (0, 0.07, -0.156), (0, 0.2, -0.143), (0, 0.33, -0.15), (0, 0.46, -0.124)], 0.02, 0.02, ZIP)
    for s in (-1, 1):
        m.box((s * 0.125, 0.09, -0.142), (0.085, 0.09, 0.02), FOLD, TINT, 0, (0, s * 0.18, 0))
        m.box((s * 0.125, 0.135, -0.144), (0.094, 0.03, 0.026), DARK, TINT, 0, (0, s * 0.18, 0))
        # Pack straps: down the chest and back under the arm.
        m.strip([(s * 0.105, 0.49, 0.11), (s * 0.12, 0.548, 0.015), (s * 0.128, 0.49, -0.106), (s * 0.135, 0.36, -0.146), (s * 0.15, 0.24, -0.136), (s * 0.205, 0.18, -0.05)], 0.036, 0.016, PACK_LIT)
    m.box((0, -0.047, -0.121), (0.05, 0.04, 0.016), BRASS, bevel=0)
    # Backpack: a small canvas satchel, its flap in the jacket's colour, a rolled blanket below.
    m.loft([ring(0.13, 0.2, 0.115, 0.058, 3.2), ring(0.17, 0.2, 0.128, 0.072, 3.2), ring(0.34, 0.195, 0.125, 0.068, 3.2), ring(0.41, 0.185, 0.115, 0.052, 3.0)],
           lambda i, j: PACK, "flat", 10, half=True, angle=40)
    m.loft([ring(0.425, 0.175, 0.112, 0.045, 3.0), ring(0.415, 0.19, 0.132, 0.068, 3.2), ring(0.31, 0.2, 0.136, 0.08, 3.2)], JACKET, TINT, 10, half=True, angle=40, caps=(True, False))
    m.strip([(0, 0.33, 0.28), (0, 0.27, 0.279), (0, 0.22, 0.274)], 0.028, 0.014, LEATHER)
    m.box((0, 0.27, 0.286), (0.04, 0.03, 0.012), BRASS, bevel=0)
    m.cyl((0, 0.1, 0.2), 0.052, 0.27, CANVAS, "flat", 8, rot=(0, 0, math.pi / 2), jitter=0)
    for s in (-1, 1):
        m.cyl((s * 0.08, 0.1, 0.2), 0.057, 0.022, LEATHER, "flat", 8, rot=(0, 0, math.pi / 2), jitter=0)
    return m


def survivor_pelvis():
    m = Part("survivor.pelvis")
    m.loft([ring(0.02, 0, 0.168, 0.11, 2.5), ring(-0.07, 0, 0.176, 0.118, 2.5), ring(-0.1, 0, 0.166, 0.112, 2.4), ring(-0.128, 0, 0.13, 0.086, 2.3)], TROUSERS, "flat", 10, half=True, caps=(False, True))
    m.box((0.165, -0.1, 0.03), (0.045, 0.1, 0.08), LEATHER, bevel=0.01)
    m.box((0.17, -0.065, 0.03), (0.05, 0.035, 0.086), LEATHER, bevel=0)
    return m


def thigh():
    m = Part("person.thigh")
    m.loft([ring(0.05, 0, 0.055, 0.07), ring(0.0, 0, 0.082, 0.098, 2.3), ring(-0.1, -0.004, 0.085, 0.096, 2.3), ring(-0.24, -0.004, 0.075, 0.082, 2.3), ring(-0.345, -0.004, 0.068, 0.073, 2.3), ring(-0.4, -0.004, 0.066, 0.072, 2.3)],
           lambda i, j: KNEE if i == 4 and front(j, 8, 2) else TROUSERS, "flat", 8, half=True, caps=(True, False), angle=50)
    return m


def hunter_thigh():
    """Only ever glimpsed through the split of the coat."""
    m = Part("hunter.thigh")
    m.loft([ring(-0.02, 0, 0.066, 0.075, 2.2), ring(-0.4, -0.004, 0.066, 0.072, 2.3)], TROUSERS, "flat", 8, half=True, caps=(False, False))
    return m


def shin():
    """Knee to ankle: trousers bloused into a laced boot."""
    m = Part("person.shin")
    m.loft([ring(0, -0.004, 0.066, 0.072, 2.3), ring(-0.055, -0.002, 0.067, 0.072, 2.3), ring(-0.14, 0.008, 0.07, 0.075, 2.2), ring(-0.215, 0.006, 0.073, 0.075, 2.2), ring(-0.235, 0.004, 0.055, 0.058, 2.2)],
           lambda i, j: KNEE if i == 0 and front(j, 8, 2) else TROUSERS, "flat", 8, half=True, caps=(False, False), angle=50)
    m.loft([ring(-0.215, 0.004, 0.064, 0.066, 2.2), ring(-0.24, 0.004, 0.066, 0.068, 2.2), ring(-0.33, 0.004, 0.056, 0.06, 2.2), ring(-0.4, 0.0, 0.054, 0.064, 2.2)],
           lambda i, j: SOLE if i == 0 else BOOTS, "flat", 8, half=True, caps=(False, False))
    return m


def foot():
    m = Part("person.foot")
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


def survivor_head():
    m = Part("survivor.head")
    n = 12
    face = lambda i, j: STUBBLE if i < 2 or (i == 2 and not front(j, n, 1)) and i < 3 and front(j, n, 4) else SKIN
    m.loft([
        ring(-0.012, -0.03, 0.045, (0.05, 0.05)), ring(0.004, -0.022, 0.066, (0.082, 0.07), 2.5), ring(0.04, -0.008, 0.086, (0.1, 0.09), 2.6),
        ring(0.085, 0.0, 0.098, (0.103, 0.104), 2.5), ring(0.13, 0.002, 0.104, (0.104, 0.112), 2.4), ring(0.175, 0.002, 0.106, (0.106, 0.114), 2.3), ring(0.205, 0.002, 0.1, 0.108, 2.2),
    ], face, "flat", n, half=True, angle=45, caps=(True, False))
    # A broad nose, a mouth pulled to one side, ears under the cap.
    m.loft([ring(0.145, -0.1, 0.012, (0.012, 0.01)), ring(0.1, -0.106, 0.019, (0.03, 0.01), 2.2), ring(0.078, -0.104, 0.026, (0.034, 0.01), 2.2), ring(0.066, -0.102, 0.018, (0.014, 0.01))],
           lambda i, j: SKIN_RED if i else SKIN, "flat", 7, half=True)
    m.box((0.006, 0.043, -0.107), (0.052, 0.009, 0.012), LIP, bevel=0, rot=(0, 0, 0.1))
    for s in (-1, 1):
        m.blob((s * 0.107, 0.108, 0.012), (0.026, 0.062, 0.045), SKIN_RED, "flat", 1, 0.0, (0, s * 0.3, 0), smooth=True, jitter=0)
        # Goggles: a round leather-rimmed eyepiece each side, turned out a little.
        m.cyl((s * 0.05, 0.14, -0.112), 0.047, 0.03, FRAME, "flat", 10, top=0.041, rot=(-math.pi / 2, 0, -s * 0.22), jitter=0)
    m.box((0, 0.146, -0.122), (0.03, 0.014, 0.016), BRASS, bevel=0)
    m.loft([ring(0.122, 0.002, 0.112, (0.106, 0.121), 2.4), ring(0.158, 0.002, 0.114, (0.107, 0.123), 2.4)], STRAP, "flat", n, half=True, caps=(True, True))
    # Knit cap: a ribbed turn-up and a soft crown leaning back.
    k = 18
    rib = lambda i, j, t: 1.0 if j % 2 else 0.955
    m.loft([ring(0.168, 0.004, 0.112, 0.121, 2.2), ring(0.172, 0.004, 0.124, 0.132, 2.2), ring(0.222, 0.006, 0.121, 0.129, 2.2), ring(0.224, 0.006, 0.108, 0.115, 2.2)],
           lambda i, j: DARK, TINT, k, half=True, fold=rib, angle=30, caps=(False, False))
    m.loft([ring(0.215, 0.006, 0.112, 0.119, 2.1), ring(0.25, 0.01, 0.103, 0.111), ring(0.276, 0.018, 0.075, 0.083), ring(0.29, 0.024, 0.035, 0.04)],
           JACKET, TINT, 12, half=True, caps=(False, True), fold=lambda i, j, t: 1 + (0.03 if i == 1 and j % 2 else 0))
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


def hunter_skirt():
    """The coat below the belt: flared, creased, split in front, lined."""
    m = Part("hunter.skirt")
    n = 16
    rows = [ring(0.02, 0, 0.207, 0.142, 2.5), ring(-0.09, 0.002, 0.232, 0.166, 2.4), ring(-0.24, 0.008, 0.27, 0.205, 2.3), ring(-0.4, 0.016, 0.31, 0.245, 2.2), ring(-0.6, 0.026, 0.352, 0.285, 2.2)]
    gap = lambda i: [0.0, 0.03, 0.09, 0.16, 0.24][i]
    crease = lambda i, j, t: 1 + [0, 0.015, 0.03, 0.05, 0.07][i] * (1 if j % 2 else -1)
    m.loft(rows, lambda i, j: COAT if j % 2 else COAT_LIT, "flat", n, arc=gap, fold=crease, caps=(False, False), angle=34)
    m.loft([ring(r["c"].y, r["c"].z, r["a"] - 0.014, r["b"][0] - 0.014, r["n"]) for r in rows[1:]], LINING, "flat", n, arc=lambda i: gap(i + 1), fold=lambda i, j, t: crease(i + 1, j, t), caps=(False, False), angle=34, flip=True)
    for vs, ns, cols, s, ao, fn in m.faces:
        for v in vs:
            if v.y < -0.59:
                v.y += 0.028 * math.sin(v.x * 31 + v.z * 17)
    return m


def hunter_head():
    m = Part("hunter.head")
    n = 10
    # Gaunt: hollow round the eyes and under the cheekbones.
    def face(i, j):
        if i == 3 and front(j, n, 3):
            return HOLLOW
        if i == 1 and not front(j, n, 1):
            return 0x6f6a62
        return PALE
    m.loft([
        ring(0.0, -0.02, 0.055, (0.07, 0.06), 2.3), ring(0.05, -0.008, 0.078, (0.096, 0.09), 2.3), ring(0.105, 0, 0.1, (0.108, 0.104), 2.4), ring(0.122, 0, 0.104, (0.112, 0.108), 2.5),
        ring(0.172, 0, 0.104, (0.107, 0.112), 2.5), ring(0.2, 0, 0.106, (0.116, 0.112), 2.4), ring(0.26, 0, 0.1, 0.108, 2.2),
    ], face, "flat", n, half=True, angle=30, caps=(True, False))
    m.loft([ring(0.178, -0.1, 0.012, 0.012), ring(0.13, -0.112, 0.016, (0.024, 0.01), 2.2), ring(0.1, -0.11, 0.014, (0.012, 0.01))], PALE, "flat", 6, half=True)
    # Strips of cloth wound over the mouth and jaw, each at its own angle.
    for y, z, a, tilt, c in ((-0.012, -0.012, 0.094, 0.1, WRAP), (0.03, -0.008, 0.106, -0.12, WRAP_LIT), (0.068, -0.004, 0.115, 0.1, WRAP)):
        m.loft([ring(y - 0.02, z, a - 0.004, a + 0.008, 2.3, tilt), ring(y + 0.026, z, a, a + 0.012, 2.3, tilt), ring(y + 0.034, z, a - 0.016, a - 0.004, 2.3, tilt)],
               c, "flat", 10, angle=35, caps=(False, False))
    m.strip([(0.05, 0.04, -0.118), (0.058, -0.02, -0.135), (0.05, -0.08, -0.142), (0.06, -0.145, -0.15)], 0.06, 0.012, WRAP_LIT, taper=[1, 1, 0.85, 0.45])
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
    m.loft([ring(0.236, 0, 0.11, 0.115), ring(0.232, 0, 0.2, 0.205), ring(0.236, 0, 0.3, 0.31), ring(0.25, 0, 0.302, 0.312), ring(0.254, 0, 0.2, 0.205), ring(0.27, 0, 0.125, 0.135)],
           HAT, "flat", k, half=True, caps=(False, False), angle=50)
    wave(m)
    m.loft([ring(0.258, 0.0, 0.135, 0.145, 2.1), ring(0.304, 0.003, 0.131, 0.141, 2.1), ring(0.308, 0.003, 0.12, 0.13, 2.1)], HAT_BAND, "flat", 12, half=True, caps=(False, False), angle=40)
    m.loft([ring(0.3, 0, 0.125, 0.135, 2.1), ring(0.33, 0.006, 0.122, 0.132, 2.2), ring(0.405, 0.016, 0.1, 0.12, 2.4), ring(0.435, 0.02, 0.082, 0.102, 2.6), ring(0.42, 0.018, 0.045, 0.07, 2.2)], HAT, "flat", 10, half=True, caps=(False, True), angle=45,
           fold=lambda i, j, t: 1 - (0.16 if i in (2, 3) and front(j, 10, 2) else 0))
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
        torso=survivor_torso(), pelvis=survivor_pelvis(), head=survivor_head(), thigh=thigh(), shin=shin(), foot=foot(),
        arm=upper_arm("survivor.arm", JACKET, TINT, 1.0, FOLD), fore=forearm("survivor.forearm", JACKET, TINT, DARK, elbow=FOLD),
        hand=hand("survivor.hand", GLOVE, GLOVE_CUFF, 0.35, 1.12, fingers=3),
        bare=hand("survivor.barehand", SKIN, None, 0.95, 1.0, 0xa67d61, sides=6),
        htorso=hunter_torso(), cape=hunter_cape(), skirt=hunter_skirt(), hhead=hunter_head(),
        hthigh=hunter_thigh(), harm=upper_arm("hunter.arm", COAT, "flat", 0.98), hfore=forearm("hunter.forearm", COAT, "flat", COAT_LIT, 1.02, 1.3),
        hhand=hand("hunter.hand", LEATHER, None, 0.45, 1.2, fingers=3), fist=hand("hunter.fist", LEATHER, None, 0.98, 1.2, fingers=3), club=club())
    p = parts

    def body(torso, head, arm, fore, handr, handl, wide, leg, extra):
        out = [(torso, (0, 0.86, 0), 0), (head, (0, 1.4, 0), 0)] + extra
        for s in (1, -1):
            side = lambda q: q if s > 0 else q.mirrored()
            h = handr if s > 0 else handl.mirrored()
            out += [(side(leg), (s * 0.1, 0.86, 0), 0), (side(p["shin"]), (s * 0.1, 0.46, 0), 0), (side(p["foot"]), (s * 0.1, 0.06, 0), 0),
                    (side(arm), (s * wide, 1.36, 0), 0), (side(fore), (s * wide, 1.06, 0), 0), (h, (s * wide, 0.78, 0), 0)]
        return out
    survivor = body(p["torso"], p["head"], p["arm"], p["fore"], p["hand"], p["hand"], 0.26, p["thigh"], [(p["pelvis"], (0, 0.86, 0), 0)])
    hunter = body(p["htorso"], p["hhead"], p["harm"], p["hfore"], p["fist"], p["hhand"], 0.3, p["hthigh"], [(p["skirt"], (0, 0.86, 0), 0), (p["cape"], (0, 0.86, 0), 0)])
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
            for deg in (0, 90, 215):
                t = Part(f"{m.name}{deg}")
                t.merge(m, (0, 0, 0), (0, math.radians(deg), 0))
                turned.append(t)
        preview(turned, os.path.join(ROOT, "test-artifacts", "people.png"), (1800, 700), cols=6, cell=1.9)
    else:
        bundle("characters/people", parts)
