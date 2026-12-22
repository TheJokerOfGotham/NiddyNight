"""
The farm's animals: one model per moving part, around the pivots of client/src/world/DogView.ts,
HorseView.ts and CowView.ts. Horses and cows are one shape each; their coats are tints:
    fabric coat   hay mane, tail, tuft   soil muzzle   tile blaze   concrete socks   bark the head (cows)
Right-hand parts; the game mirrors them.
"""
import math, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
from niddy import bundle, preview, ROOT
from figure import FWD, Part, assemble, grey, ring, shade_together

HOOF, HOOF_LIT, NOSTRIL, EYE_RIM = 0x2c2523, 0x4a403a, 0x2a1d1c, 0x2a2220
PINK, TEAT, HORN, HORN_TIP = 0xc98f86, 0xb8776f, 0xcbbd9f, 0x6a5c4a
BLACK, SOOT, GREYS, PALE, SNOW = 0x2a2c32, 0x454850, 0x70757e, 0xb4b8be, 0xd2d5d9
NOSE, TONGUE, COLLAR, TAG = 0x15151a, 0xb5575f, 0x8f2f2a, 0x9a8048
COAT, HAIR, MUZZLE, BLAZE, SOCK, FACE = "fabric", "hay", "soil", "tile", "concrete", "bark"
LIT, MID, LOW = grey(1.0), grey(0.86), grey(0.66)


def across(j, n):
    """Columns from the middle of the underside (0) up to the middle of the back (n / 2), whichever side."""
    return min(j, n - 1 - j)


def lock(m, path, width, thick, color, surface, side=(0, 0, 1)):
    """A lock of hair: a flat, tapering strip."""
    m.strip(path, width, thick, color, surface, side, smooth=False, taper=[0.8, 1.0, 0.75, 0.2][:len(path)] if len(path) == 4 else [0.9, 1.0, 0.25])


# ---------------------------------------------------------------- horse
def horse():
    n = 14
    # Trunk, rump (+z) to chest (-z), from the hips: croup, dipped back, withers, deep girth, tucked flank.
    trunk = Part("horse.trunk")
    trunk.loft([
        ring(0.2, 0.275, 0.07, (0.1, 0.11), 2, FWD), ring(0.17, 0.235, 0.17, (0.23, 0.22), 2.1, FWD), ring(0.14, 0.13, 0.245, (0.28, 0.33), 2.2, FWD),
        ring(0.13, -0.04, 0.262, (0.26, 0.365), 2.2, FWD, egg=-0.04), ring(0.12, -0.22, 0.245, (0.25, 0.325), 2.1, FWD, egg=-0.06), ring(0.1, -0.45, 0.265, (0.3, 0.315), 2.1, FWD, egg=-0.08),
        ring(0.1, -0.7, 0.268, (0.32, 0.335), 2.1, FWD, egg=-0.08), ring(0.12, -0.9, 0.245, (0.32, 0.385), 2.1, FWD, egg=-0.12), ring(0.14, -1.06, 0.225, (0.29, 0.34), 2.1, FWD, egg=-0.06),
        ring(0.13, -1.2, 0.175, (0.22, 0.23), 2.1, FWD), ring(0.12, -1.27, 0.09, (0.12, 0.12), 2, FWD),
    ], lambda i, j: LOW if across(j, n) < 2 and 1 < i < 9 else LIT, COAT, n, half=True)
    # Neck, upright from the withers; the crest is behind (+z). It leans forward in every pose.
    neck = Part("horse.neck")
    neck.loft([
        ring(-0.16, 0.0, 0.15, (0.2, 0.2), 2.1), ring(0.0, 0.02, 0.15, (0.215, 0.22), 2.1), ring(0.18, 0.02, 0.128, (0.185, 0.2), 2.1), ring(0.38, 0.015, 0.104, (0.145, 0.17), 2.1),
        ring(0.58, 0.005, 0.09, (0.115, 0.145), 2.1), ring(0.74, 0.0, 0.086, (0.105, 0.125), 2.1), ring(0.86, 0.01, 0.07, (0.075, 0.09), 2.0),
    ], LIT, COAT, 10, caps=(False, True))
    # Mane: a crest of hair and broad locks falling to the right, lying over each other. "Down" is forward here, as the neck leans.
    neck.loft([ring(0.02, 0.235, 0.02, 0.03), ring(0.12, 0.23, 0.036, 0.05), ring(0.38, 0.185, 0.034, 0.05), ring(0.6, 0.15, 0.032, 0.048), ring(0.8, 0.13, 0.034, 0.045), ring(0.92, 0.09, 0.022, 0.03)], LIT, HAIR, 5, angle=30)
    for k in range(9):
        y = 0.1 + k * 0.094
        crest = 0.235 - 0.125 * (y / 0.86)
        w = 0.15 - 0.078 * (y / 0.86)
        drop = (0.25, 0.3, 0.24, 0.29, 0.23, 0.27, 0.22, 0.24, 0.17)[k]
        out = 0.004 * (k % 2)
        lock(neck, [(0.005, y + 0.03, crest + 0.035), (w * 0.66 + 0.012 + out, y + 0.005, crest - 0.02), (w + 0.02 + out, y - drop * 0.38, crest - drop * 0.42), (w + 0.012 + out, y - drop * 0.8, crest - drop * 0.86)],
             0.135, 0.022, LIT if k % 2 else grey(0.92), HAIR, (0, 0.69, -0.73))
    # Head, straight ahead: flat forehead, deep round cheeks, narrow bridge, soft wide muzzle.
    head = Part("horse.head")
    h = 10
    def tone(i, j):
        return LIT
    def skin(i, j):
        if i >= 6:
            return MUZZLE
        return BLAZE if across(j, h) == 4 and 1 <= i else COAT
    head.loft([
        ring(0.02, 0.12, 0.05, (0.07, 0.07), 2, FWD), ring(0.015, 0.08, 0.092, (0.125, 0.115), 2.2, FWD), ring(0.0, -0.02, 0.112, (0.15, 0.135), 2.4, FWD, egg=0.04), ring(0.0, -0.1, 0.106, (0.14, 0.128), 2.4, FWD, egg=0.08),
        ring(0.002, -0.19, 0.082, (0.1, 0.112), 2.4, FWD, egg=0.04), ring(-0.004, -0.31, 0.068, (0.078, 0.095), 2.4, FWD), ring(-0.012, -0.385, 0.068, (0.072, 0.082), 2.3, FWD), ring(-0.018, -0.45, 0.077, (0.068, 0.072), 2.3, FWD),
        ring(-0.022, -0.498, 0.062, (0.05, 0.05), 2.2, FWD),
    ], tone, skin, h, half=True, angle=50)
    head.loft([ring(-0.075, -0.33, 0.032, 0.02, 2, FWD), ring(-0.088, -0.4, 0.046, 0.03, 2, FWD), ring(-0.085, -0.455, 0.03, 0.02, 2, FWD)], LOW, MUZZLE, 6)
    for s in (-1, 1):
        head.blob((s * 0.058, -0.004, -0.478), (0.026, 0.032, 0.036), NOSTRIL, "flat", 1, 0, (0, 0, 0), smooth=True, jitter=0)
        head.loft([ring(0.074, -0.115, 0.014, 0.01, 2, FWD, x=s * 0.098), ring(0.078, -0.07, 0.022, 0.016, 2, FWD, x=s * 0.1), ring(0.07, -0.025, 0.012, 0.01, 2, FWD, x=s * 0.1)], LIT, COAT, 5)
    # Forelock.
    # `under`: each lies a little below the one before, so no two share a plane.
    for x, under, l in ((0.0, 0.0, 0.2), (0.028, 0.007, 0.15), (-0.03, 0.014, 0.16)):
        lock(head, [(x * 0.4, 0.13 - under, 0.085 - under), (x, 0.155 - under, 0.02 - under), (x * 1.3, 0.138, -l * 0.55), (x * 1.5, 0.116, -l)], 0.05, 0.022, LIT if x == 0 else MID, HAIR, (1, 0, 0))
    ear = Part("horse.ear")
    ear.loft([ring(-0.02, 0, 0.024, 0.02), ring(0.035, 0, 0.034, 0.024), ring(0.09, -0.004, 0.026, 0.016), ring(0.145, -0.014, 0.004, 0.004, x=-0.012)], lambda i, j: LOW if j in (0, 5) else LIT, COAT, 6, half=True)
    # Tail: a dock of hair, then a long tapering fall with split ends.
    strands = lambda i, j, t: 1.12 if j % 2 else 0.86
    tail = Part("horse.tail")
    tail.loft([ring(0.03, -0.03, 0.035, 0.035), ring(-0.02, 0.01, 0.05, 0.046), ring(-0.15, 0.02, 0.062, 0.054), ring(-0.3, 0.02, 0.08, 0.066)], LIT, HAIR, 8, fold=strands, angle=35, caps=(True, False))
    end = Part("horse.tailend")
    end.loft([ring(0, 0, 0.08, 0.066), ring(-0.16, 0.0, 0.092, 0.074), ring(-0.36, 0.0, 0.08, 0.062, x=0.008), ring(-0.54, 0.0, 0.05, 0.04, x=-0.004), ring(-0.7, 0.0, 0.012, 0.012)], LIT, HAIR, 8, fold=strands, angle=35, caps=(False, True))
    for x, l in ((0.05, 0.62), (-0.055, 0.56)):
        lock(end, [(x, -0.2, 0.0), (x * 1.2, -0.4, 0.0), (x * 0.9, -l, 0.0)], 0.06, 0.03, MID, HAIR, (0, 0, 1))
    # Legs: a heavy haunch or shoulder, a flat knee or hock, a thin cannon, fetlock, pastern and hoof.
    front = Part("horse.foreleg")
    front.loft([ring(0.32, 0.03, 0.04, (0.07, 0.07), x=-0.055), ring(0.18, 0.02, 0.085, (0.125, 0.125), 2.1, x=-0.024), ring(0.04, 0.0, 0.1, (0.15, 0.145), 2.1), ring(-0.1, 0.0, 0.094, (0.12, 0.125), 2.1), ring(-0.26, 0.0, 0.07, (0.08, 0.085), 2.1), ring(-0.44, 0, 0.055, 0.06, 2.1), ring(-0.52, 0, 0.056, 0.06, 2.3), ring(-0.56, 0, 0.056, (0.064, 0.056), 2.3)], LIT, COAT, 9, half=True, caps=(True, False))
    hind = Part("horse.hindleg")
    hind.loft([ring(0.32, 0.0, 0.04, (0.1, 0.07), x=-0.07), ring(0.19, -0.015, 0.095, (0.18, 0.14), 2.1, x=-0.03), ring(0.06, -0.025, 0.114, (0.215, 0.18), 2.1), ring(-0.08, -0.035, 0.115, (0.2, 0.16), 2.1), ring(-0.22, -0.025, 0.09, (0.15, 0.122), 2.1), ring(-0.38, 0.01, 0.062, (0.085, 0.08), 2.1), ring(-0.5, 0.02, 0.05, (0.06, 0.075), 2.2), ring(-0.56, 0.015, 0.053, (0.058, 0.074), 2.3)], LIT, COAT, 9, half=True, caps=(True, False))
    def lower(name, top):
        m = Part(name)
        m.loft([top, ring(-0.07, 0.004, 0.046, (0.05, 0.052), 2.3), ring(-0.13, 0.004, 0.036, (0.038, 0.046), 2.2), ring(-0.32, 0.004, 0.035, (0.037, 0.046), 2.2), ring(-0.39, 0.002, 0.046, (0.048, 0.056), 2.2), ring(-0.44, -0.008, 0.038, (0.042, 0.044), 2.1), ring(-0.475, -0.014, 0.05, (0.056, 0.05), 2.2)],
               LIT, lambda i, j: SOCK if i >= 3 else COAT, 8, half=True, caps=(False, False))
        m.loft([ring(-0.472, -0.014, 0.054, (0.06, 0.054), 2.2), ring(-0.56, -0.022, 0.07, (0.09, 0.066), 2.3)], HOOF, "flat", 9, half=True, angle=40)
        return m
    foreshin = lower("horse.foreshin", ring(0, 0, 0.056, (0.064, 0.056), 2.3))
    hindshin = lower("horse.hindshin", ring(0, 0.015, 0.053, (0.058, 0.074), 2.3))
    parts = [trunk, neck, head, ear, tail, end, front, hind, foreshin, hindshin]
    H, f = 1.12, -1.05
    placed = [(trunk, (0, H, 0), 0), (neck, (0, H + 0.28, f - 0.08), -0.7), (tail, (0, H + 0.36, 0.24), -0.12), (end, (0, H + 0.06, 0.28), -0.12),
              (head, (0, H + 0.28 + 0.8 * math.cos(0.7), f - 0.08 - 0.8 * math.sin(0.7)), -0.8)]
    c, s8 = math.cos(-0.8), math.sin(-0.8)
    for s in (1, -1):
        side = lambda q: q if s > 0 else q.mirrored()
        placed += [(side(front), (s * 0.17, H, f + 0.02), 0), (side(foreshin), (s * 0.17, H - 0.56, f + 0.02), 0), (side(hind), (s * 0.17, H, 0), 0), (side(hindshin), (s * 0.17, H - 0.56, 0), 0)]
        hx = placed[4][1]
        placed.append((side(ear), (s * 0.084, hx[1] + 0.145 * c - 0.08 * s8, hx[2] + 0.145 * s8 + 0.08 * c), -0.8))
    return parts, placed


# ---------------------------------------------------------------- cow
def cow():
    n = 14
    # In the cow's own space (feet at y = 0): square and bony, hips and spine showing, a barrel of a belly.
    trunk = Part("cow.trunk")
    def bones(i, j, t):
        up = across(j, n)
        spine = 0.035 if up == 6 else 0.0
        hooks = 0.05 if up == 5 and i in (2, 3) else 0.0          # hip bones
        hollow = -0.05 if up in (4, 5) and i in (4, 5) else -0.025 if up == 5 and i == 6 else 0.0  # flank, behind the ribs
        blade = 0.03 if up in (3, 4) and i == 9 else 0.0          # shoulder
        return 1 + spine + hooks + hollow + blade
    # Along the top: tail head, high hips, a dipped back, withers; below: the belly hangs, and tucks up before the udder.
    trunk.loft([
        ring(1.14, 0.94, 0.1, (0.15, 0.17), 2.3, FWD), ring(1.1, 0.885, 0.23, (0.27, 0.235), 2.4, FWD), ring(1.07, 0.77, 0.3, (0.31, 0.31), 2.4, FWD), ring(1.05, 0.6, 0.325, (0.33, 0.345), 2.4, FWD),
        ring(1.03, 0.4, 0.33, (0.35, 0.335), 2.3, FWD, egg=-0.05), ring(1.01, 0.18, 0.345, (0.375, 0.337), 2.2, FWD, egg=-0.08), ring(1.0, -0.04, 0.35, (0.385, 0.348), 2.2, FWD, egg=-0.09), ring(1.01, -0.24, 0.338, (0.37, 0.35), 2.2, FWD, egg=-0.08),
        ring(1.03, -0.42, 0.305, (0.345, 0.345), 2.2, FWD, egg=-0.06), ring(1.05, -0.57, 0.275, (0.345, 0.335), 2.2, FWD, egg=-0.04), ring(1.05, -0.71, 0.225, (0.325, 0.285), 2.2, FWD), ring(1.03, -0.81, 0.125, (0.21, 0.18), 2.1, FWD),
    ], lambda i, j: MID if across(j, n) < 2 else LIT, COAT, n, half=True, fold=bones)
    # Udder: teats exactly where the milker's hands go (client/src/player/milkPose.ts).
    trunk.loft([ring(0.76, 0.5, 0.2, (0.2, 0.2), 2.6), ring(0.67, 0.5, 0.262, (0.215, 0.2), 2.6), ring(0.57, 0.5, 0.268, (0.2, 0.19), 2.7), ring(0.505, 0.5, 0.235, (0.155, 0.15), 2.6), ring(0.478, 0.5, 0.15, 0.09, 2.3)], PINK, "flat", 10, half=True, caps=(False, True))
    for x in (-0.204, 0.204):
        for z in (0.415, 0.585):
            trunk.loft([ring(0.525, z, 0.032, 0.032, x=x), ring(0.47, z, 0.023, 0.023, x=x), ring(0.405, z, 0.02, 0.02, x=x), ring(0.385, z, 0.011, 0.011, x=x)], TEAT, "flat", 5, caps=(False, True))
    # Neck: deep and short, with a dewlap; it runs forward from its pivot at the shoulders.
    neck = Part("cow.neck")
    neck.loft([
        ring(-0.02, 0.12, 0.2, (0.27, 0.23), 2.3, FWD), ring(-0.01, 0.0, 0.172, (0.27, 0.19), 2.2, FWD), ring(0.0, -0.1, 0.14, (0.235, 0.165), 2.2, FWD), ring(0.01, -0.2, 0.12, (0.18, 0.145), 2.2, FWD), ring(0.01, -0.29, 0.1, (0.12, 0.12), 2.1, FWD),
    ], lambda i, j: MID if across(j, 10) < 1 else LIT, lambda i, j: COAT if i < 1 else FACE, 10, half=True, caps=(False, True))
    head = Part("cow.head")
    h = 10
    head.loft([
        ring(0.02, 0.08, 0.075, (0.08, 0.09), 2.2, FWD), ring(0.015, 0.03, 0.115, (0.115, 0.125), 2.6, FWD), ring(0.01, -0.06, 0.118, (0.12, 0.118), 2.6, FWD), ring(0.0, -0.14, 0.096, (0.1, 0.098), 2.5, FWD),
        ring(-0.004, -0.23, 0.08, (0.07, 0.088), 2.4, FWD), ring(-0.006, -0.275, 0.088, (0.066, 0.08), 2.4, FWD), ring(-0.01, -0.33, 0.1, (0.062, 0.074), 2.5, FWD), ring(-0.012, -0.365, 0.078, (0.045, 0.055), 2.4, FWD),
    ], LIT, lambda i, j: MUZZLE if i >= 5 else BLAZE if across(j, h) == 4 and i >= 1 else FACE, h, half=True, angle=50)
    for s in (-1, 1):
        head.blob((s * 0.052, 0.012, -0.362), (0.036, 0.03, 0.02), NOSTRIL, "flat", 1, 0, (0, 0, s * 0.4), smooth=True, jitter=0)
        head.tube([(s * 0.07, 0.125, 0.035), (s * 0.14, 0.15, 0.035), (s * 0.19, 0.195, 0.02), (s * 0.195, 0.25, 0.0)], [0.03, 0.026, 0.02, 0.006], HORN, "flat", 6, jitter=0)
        head.loft([ring(0.066, -0.125, 0.012, 0.01, 2, FWD, x=s * 0.1), ring(0.076, -0.075, 0.024, 0.018, 2, FWD, x=s * 0.104), ring(0.066, -0.025, 0.012, 0.01, 2, FWD, x=s * 0.108)], LIT, FACE, 5)
    head.blob((0, 0.142, 0.015), (0.13, 0.075, 0.12), MID, HAIR, 1, 0.12, jitter=0)
    jaw = Part("cow.jaw")
    jaw.loft([ring(0.02, 0.05, 0.07, 0.03, 2.2, FWD), ring(-0.004, -0.06, 0.068, (0.034, 0.03), 2.3, FWD), ring(-0.008, -0.17, 0.062, (0.024, 0.03), 2.3, FWD), ring(-0.002, -0.24, 0.05, (0.018, 0.02), 2.2, FWD)], LOW, lambda i, j: MUZZLE if i else FACE, 7)
    ear = Part("cow.ear")
    ear.loft([ring(0, 0, 0.02, 0.018), ring(0.05, 0, 0.046, 0.022), ring(0.11, 0, 0.05, 0.02), ring(0.175, 0, 0.012, 0.008)], lambda i, j: PINK if j in (0, 5) and i else LIT, lambda i, j: "flat" if j in (0, 5) and i else FACE, 6, half=True)
    turn(ear)
    tail = Part("cow.tail")
    tail.loft([ring(0.04, -0.03, 0.04, 0.035), ring(0.0, 0.0, 0.036, 0.034), ring(-0.1, 0, 0.026, 0.026), ring(-0.36, 0, 0.02, 0.02)], LIT, COAT, 6, caps=(True, False))
    end = Part("cow.tailend")
    end.loft([ring(0, 0, 0.02, 0.02), ring(-0.24, 0, 0.018, 0.018)], LIT, COAT, 6, caps=(False, False))
    end.loft([ring(-0.22, 0, 0.022, 0.022), ring(-0.32, 0, 0.044, 0.042), ring(-0.42, 0, 0.038, 0.036), ring(-0.52, 0, 0.006, 0.006)], LIT, HAIR, 7, fold=strands_of(0.15), angle=35)
    front = Part("cow.foreleg")
    front.loft([ring(0.46, 0.05, 0.03, 0.06, x=-0.1), ring(0.31, 0.035, 0.08, (0.12, 0.11), 2.2, x=-0.04), ring(0.15, 0.015, 0.097, (0.145, 0.13), 2.2, x=-0.008), ring(-0.02, 0, 0.09, (0.11, 0.105), 2.2), ring(-0.2, 0, 0.066, (0.07, 0.072), 2.2), ring(-0.31, 0, 0.06, 0.062, 2.4), ring(-0.355, 0, 0.063, 0.065, 2.3), ring(-0.4, 0, 0.03, 0.03)], LIT, COAT, 8, half=True)
    hind = Part("cow.hindleg")
    hind.loft([ring(0.46, -0.09, 0.03, 0.07, x=-0.12), ring(0.33, -0.065, 0.085, (0.15, 0.1), 2.2, x=-0.05), ring(0.18, -0.04, 0.11, (0.18, 0.11), 2.2, x=-0.012), ring(0.06, -0.025, 0.114, (0.18, 0.115), 2.2, x=-0.004), ring(-0.16, 0.0, 0.068, (0.09, 0.09), 2.2), ring(-0.29, 0.0, 0.056, (0.058, 0.074), 2.3), ring(-0.355, 0.0, 0.062, (0.063, 0.074), 2.3), ring(-0.4, 0, 0.03, 0.03)], LIT, COAT, 8, half=True)
    def lower(name, back):
        m = Part(name)
        m.loft([ring(0.05, 0, 0.03, 0.03), ring(0.01, 0, 0.058, (0.06, 0.056 + back), 2.3), ring(-0.05, 0.002, 0.052, (0.052, 0.054 + back), 2.3), ring(-0.1, 0.002, 0.04, 0.045, 2.2), ring(-0.2, 0.002, 0.04, 0.045, 2.2), ring(-0.245, 0.0, 0.052, 0.056, 2.2), ring(-0.275, -0.008, 0.05, 0.052, 2.2)],
               LIT, lambda i, j: SOCK if i >= 3 else COAT, 8, half=True, caps=(True, False))
        for s in (-1, 1):  # cloven
            m.loft([ring(-0.262, -0.012, 0.026, (0.055, 0.048), 2.4, x=s * 0.028), ring(-0.35, -0.02, 0.034, (0.085, 0.056), 2.4, x=s * 0.035)], HOOF, "flat", 7, half=True, angle=40)
        return m
    foreshin, hindshin = lower("cow.foreshin", 0.0), lower("cow.hindshin", 0.012)
    # What is left of the hay in front of it: a loose heap about its own middle.
    heap = Part("cow.hay")
    heap.blob((0, -0.005, 0), (0.6, 0.14, 0.28), 0xb09a4e, "flat", 1, 0.12, jitter=0)
    for x, z, a in ((-0.18, 0.02, 0.5), (0.14, -0.04, -0.4)):
        heap.box((x, 0.045, z), (0.17, 0.012, 0.014), 0xc4ae62, "flat", 0, (0, a, 0.25), jitter=0)
    heap.shaded = True
    parts = [trunk, neck, head, jaw, ear, tail, end, front, hind, foreshin, hindshin, heap]
    placed = [(trunk, (0, 0, 0), 0), (neck, (0, 1.14, -0.62), 0), (head, (0, 1.14, -0.88), 0), (jaw, (0, 1.07, -0.98), 0), (tail, (0, 1.34, 0.94), 0), (end, (0, 0.98, 0.94), 0)]
    for s in (1, -1):
        side = lambda q: q if s > 0 else q.mirrored()
        placed += [(side(front), (s * 0.22, 0.7, -0.55), 0), (side(foreshin), (s * 0.22, 0.35, -0.55), 0), (side(hind), (s * 0.22, 0.7, 0.8), 0), (side(hindshin), (s * 0.22, 0.35, 0.8), 0), (side(ear), (s * 0.115, 1.22, -0.85), 0)]
    return parts, placed


def strands_of(k):
    return lambda i, j, t: 1 + (k if j % 2 else -k)


def turn(part):
    """An ear modelled upright, laid out to the side: +y becomes +x, its face stays forward."""
    from mathutils import Vector
    for k, (vs, ns, cols, s, ao, fn) in enumerate(part.faces):
        t = lambda v: Vector((v.y, -v.x, v.z))
        part.faces[k] = ([t(v) for v in vs], [t(v) for v in ns], cols, s, ao, t(fn))


# ---------------------------------------------------------------- dog
def dog():
    n = 12
    # Husky: black back, sooty edge, pale belly; deep chest, tucked waist, thick ruff.
    trunk = Part("dog.trunk")
    def coat(i, j):
        up = across(j, n)
        edge = 2 if i >= 2 else 1
        if i >= 8:
            return PALE
        return PALE if up < edge else SOOT if up == edge else BLACK
    trunk.loft([
        ring(0.09, 0.165, 0.05, 0.06, 2, FWD), ring(0.06, 0.12, 0.115, (0.12, 0.125), 2.1, FWD), ring(0.05, 0.02, 0.142, (0.145, 0.15), 2.1, FWD), ring(0.065, -0.12, 0.128, (0.12, 0.13), 2.1, FWD), ring(0.05, -0.28, 0.138, (0.145, 0.135), 2.1, FWD),
        ring(0.045, -0.42, 0.158, (0.175, 0.15), 2.1, FWD), ring(0.05, -0.53, 0.178, (0.185, 0.175), 2.1, FWD), ring(0.055, -0.63, 0.165, (0.18, 0.17), 2.1, FWD), ring(0.05, -0.7, 0.115, (0.135, 0.12), 2.1, FWD), ring(0.05, -0.735, 0.05, 0.06, 2, FWD),
    ], coat, "flat", n, half=True, fold=lambda i, j, t: 1 + (0.045 * (1 if j % 2 else -1) if i in (6, 7) else 0.015 * (1 if (i + j) % 2 else -1)), angle=40)
    # Neck: up and forward to the back of the head, furred.
    neck = Part("dog.neck")
    m = 10
    neck.loft([
        ring(-0.07, 0.05, 0.15, (0.17, 0.16), 2.1, -0.75), ring(0.02, -0.01, 0.146, (0.155, 0.15), 2.1, -0.65), ring(0.1, -0.055, 0.134, (0.135, 0.13), 2.1, -0.55), ring(0.19, -0.085, 0.115, (0.11, 0.115), 2.1, -0.5), ring(0.26, -0.1, 0.07, 0.07, 2, -0.5),
    ], lambda i, j: PALE if across(j, m) < 2 else SOOT if across(j, m) == 2 else BLACK, "flat", m, half=True, fold=strands_of(0.035), angle=40)
    neck.loft([ring(0.04, -0.025, 0.15, (0.158, 0.15), 2.1, -0.62), ring(0.08, -0.047, 0.146, (0.15, 0.144), 2.1, -0.6)], COLLAR, "flat", m, half=True)
    neck.cyl((0, -0.045, -0.178), 0.024, 0.01, TAG, "flat", 8, rot=(-1.2, 0, 0), jitter=0)
    # Head: broad skull and cheek fur, a stop, a straight muzzle with a dark bridge.
    head = Part("dog.head")
    h = 12
    def face(i, j):
        up = across(j, h)
        if i >= 5:
            return SOOT if up >= 4 else PALE
        if i == 4:
            return BLACK if up >= 3 else PALE  # the mask, round the eyes
        if i == 3 and up == 4:
            return PALE  # brows
        return PALE if up < 2 else SNOW if up == 2 and i > 1 else BLACK
    head.loft([
        ring(0.05, 0.14, 0.06, 0.06, 2, FWD), ring(0.04, 0.09, 0.125, (0.115, 0.1), 2.1, FWD, egg=-0.12), ring(0.035, 0.02, 0.146, (0.125, 0.12), 2.2, FWD, egg=-0.16), ring(0.04, -0.055, 0.13, (0.115, 0.113), 2.2, FWD, egg=-0.08), ring(0.035, -0.11, 0.102, (0.092, 0.092), 2.2, FWD),
        ring(0.012, -0.145, 0.066, (0.055, 0.062), 2.2, FWD), ring(0.0, -0.215, 0.054, (0.036, 0.05), 2.3, FWD), ring(-0.002, -0.275, 0.044, (0.032, 0.042), 2.3, FWD), ring(0.0, -0.296, 0.028, (0.02, 0.026), 2.1, FWD),
    ], face, "flat", h, half=True, angle=45)
    head.blob((0, 0.024, -0.297), (0.052, 0.036, 0.034), NOSE, "flat", 1, 0, smooth=True, jitter=0)
    jaw = Part("dog.jaw")
    jaw.loft([ring(-0.01, 0.03, 0.045, 0.02, 2.2, FWD), ring(-0.016, -0.06, 0.045, (0.018, 0.018), 2.3, FWD), ring(-0.012, -0.13, 0.036, (0.015, 0.014), 2.3, FWD), ring(-0.008, -0.152, 0.02, 0.01, 2, FWD)], PALE, "flat", 7)
    jaw.strip([(0, 0.004, -0.02), (0, 0.009, -0.09), (0, 0.004, -0.14)], 0.05, 0.012, TONGUE, taper=[0.9, 1, 0.8])
    ear = Part("dog.ear")
    ear.loft([ring(-0.02, 0, 0.046, 0.03), ring(0.03, 0, 0.044, 0.026), ring(0.085, 0, 0.026, 0.016), ring(0.13, 0, 0.004, 0.004)], lambda i, j: GREYS if j in (0, 5) and i else BLACK, "flat", 6, half=True, angle=40)
    # Tail: a plume up from the rump, curling forward over the back to a white tip.
    fur = strands_of(0.09)
    tail = Part("dog.tail")
    tail.loft([ring(-0.05, 0.01, 0.035, 0.035), ring(0.03, 0.01, 0.05, 0.05), ring(0.12, 0.008, 0.062, 0.06), ring(0.2, 0.0, 0.064, 0.064, 2, -0.35)], lambda i, j: PALE if j in (0, 7) else BLACK, "flat", 8, half=True, fold=fur, angle=35, caps=(True, False))
    tip = Part("dog.tailtip")
    tip.loft([ring(0.0, 0.0, 0.064, 0.064, 2, -0.35), ring(0.06, -0.035, 0.066, 0.064, 2, -1.0), ring(0.075, -0.1, 0.062, 0.058, 2, -1.7), ring(0.045, -0.165, 0.05, 0.046, 2, -2.1), ring(-0.005, -0.21, 0.01, 0.01, 2, -2.4)],
             lambda i, j: SNOW if i >= 2 else PALE if j in (0, 7) else BLACK, "flat", 8, half=True, fold=fur, angle=35, caps=(False, True))
    front = Part("dog.foreleg")
    front.loft([ring(0.08, 0, 0.03, 0.05), ring(0.02, 0, 0.056, 0.07), ring(-0.07, 0, 0.052, 0.058, 2.1), ring(-0.17, 0, 0.042, 0.044, 2.1), ring(-0.235, 0, 0.041, 0.044, 2.1), ring(-0.255, 0, 0.018, 0.018)], PALE, "flat", 8, half=True)
    hind = Part("dog.hindleg")
    hind.loft([ring(0.1, 0.0, 0.03, 0.06), ring(0.04, -0.004, 0.06, (0.1, 0.085)), ring(-0.05, -0.008, 0.062, (0.095, 0.075), 2.1), ring(-0.14, 0.0, 0.046, (0.06, 0.055), 2.1), ring(-0.23, 0.003, 0.041, (0.042, 0.046), 2.1), ring(-0.255, 0.0, 0.018, 0.018)], lambda i, j: BLACK if i < 2 else GREYS if i < 3 else PALE, "flat", 8, half=True)
    shin = Part("dog.shin")
    shin.loft([ring(0.02, 0, 0.018, 0.018), ring(-0.005, 0, 0.037, 0.04, 2.1), ring(-0.08, 0.002, 0.032, 0.034, 2.1), ring(-0.165, 0.0, 0.032, 0.034, 2.1), ring(-0.195, -0.006, 0.042, (0.05, 0.042), 2.2), ring(-0.23, -0.018, 0.047, (0.066, 0.05), 2.4)], SNOW, "flat", 8, half=True)
    for x in (-0.024, 0, 0.024):  # toes
        shin.blob((x, -0.212, -0.076 + abs(x) * 0.3), (0.028, 0.034, 0.036), SNOW, "flat", 1, 0, smooth=True, jitter=0)
    parts = [trunk, neck, head, jaw, ear, tail, tip, front, hind, shin]
    H, f = 0.46, -0.56
    placed = [(trunk, (0, H, 0), 0), (neck, (0, H + 0.13, f - 0.06), 0), (head, (0, H + 0.33, f - 0.16), 0), (jaw, (0, H + 0.285, f - 0.29), 0), (tail, (0, H + 0.17, 0.12), 0), (tip, (0, H + 0.37, 0.12), 0)]
    for s in (1, -1):
        side = lambda q: q if s > 0 else q.mirrored()
        placed += [(side(front), (s * 0.1, H, f), 0), (side(shin), (s * 0.1, H - 0.23, f), 0), (side(hind), (s * 0.1, H, 0), 0), (side(shin), (s * 0.1, H - 0.23, 0), 0), (side(ear), (s * 0.085, H + 0.46, f - 0.14), 0)]
    return parts, placed


if __name__ == "__main__":
    everything, bodies = [], []
    tints = dict(
        horse={COAT: 0x8a3f1c, HAIR: 0x1d1917, MUZZLE: 0x5b504b, BLAZE: 0xe6e1d8, SOCK: 0xe6e1d8},
        cow={COAT: 0xe4dfd5, HAIR: 0x8d4724, MUZZLE: 0xd99a92, BLAZE: 0xe4dfd5, SOCK: 0xe4dfd5, FACE: 0x8d4724}, dog={})
    for name, make in (("horse", horse), ("cow", cow), ("dog", dog)):
        parts, placed = make()
        shade_together(placed)
        print(name, {m.name.split(".")[1]: m.triangles() for m in parts})
        whole = assemble(name, placed, tints[name])
        print("TRIS", name, whole.triangles())
        everything += parts
        bodies.append(whole)
    if "--preview" in sys.argv:
        turned = []
        for deg in (0, 60, 180):
            for m in bodies:
                t = Part(f"{m.name}{deg}")
                t.merge(m, (0, 0, 0.4), (0, math.radians(deg), 0), 1.9 if m.name == "dog" else 1)
                turned.append(t)
        preview(turned, os.path.join(ROOT, "test-artifacts", "animals.png"), (1500, 1300), cols=3, cell=2.9)
    else:
        bundle("characters/animals", everything)
