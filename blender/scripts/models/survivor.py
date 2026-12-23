"""
The survivor, a drifter in a poncho: one skin on the pivots of client/src/player/CharacterRig.ts, modelled
standing with the arms hanging straight. "survivor.own" is what a survivor sees of their own body while milking:
no chest or head in the way, hands closed. The poncho (slot "fabric") takes the player's colour; the bands
woven into it are drawn by the game.
"""
import math, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from niddy import SURFACES, bundle, linear
from figure import FWD, Part, grey, nudge, ring
from face import ball, bump, ear, lid, mix, sculpt, table
from flesh import Flesh, blend, ease, tone

LIFT, NECK = 0.012, (0, 1.4, 0)
HAIR, HAIR_LIT, TASH = 0x35241a, 0x46301f, 0x3a271b
HAT, HAT_EDGE, BAND, SILVER = 0x2b2624, 0x1d1918, 0x8a6a45, 0xa9adb3
IRIS_LIT, SCLERA = 0x6d4a26, 0xd9d2c4
SKIN_TONE, SHIRT, TROUSERS, GLOVE, BOOT, SOLE, BELT = 0xc4956f, 0x2b2c31, 0x54412c, 0x3f2a1d, 0x4b2f1e, 0x241a13, 0x5b3821
SLOT = {s: i for i, s in enumerate(SURFACES)}


def pivots(shoulder=0.26):
    out = {"hips": (0, 0.86, 0), "chest": (0, 0.86, 0), "head": NECK}
    for side, s in (("r", 1), ("l", -1)):
        out.update({f"arm.{side}": (s * shoulder, 1.36, 0), f"elbow.{side}": (s * shoulder, 1.06, 0), f"hand.{side}": (s * shoulder, 0.78, 0),
                    f"leg.{side}": (s * 0.1, 0.86, 0), f"knee.{side}": (s * 0.1, 0.46, 0), f"foot.{side}": (s * 0.1, 0.06, 0)})
    return out


def glove(b, x, curl, side="r", thick=1.0, pair=True, cuff=0.0):
    """A hand in a glove hanging at x, the fingers curling toward the body: 0 straight .. 1 a fist."""
    s = 1 if side == "r" else -1
    t, bone = thick, f"hand.{side}"
    at = lambda dx, y, z: (s * (x + dx), y, z)
    b.cone(f"elbow.{side}", at(0, 0.9, 0), at(0, 0.8, 0), 0.05 * t + cuff, 0.037 * t, 0.015, pair=pair)
    b.cone(bone, at(0, 0.8, 0), at(0, 0.765, 0), 0.034 * t, 0.031 * t, 0.02, 0.85, pair=pair)
    b.ell(bone, at(-0.001, 0.725, 0), (0.0215 * t, 0.05, 0.044 * t), 0.02, pair=pair)
    b.ell(bone, at(-0.012, 0.74, -0.026 * t), (0.018 * t, 0.032, 0.022 * t), 0.02, pair=pair)
    for k, (z, long) in enumerate(((-0.031, 0.98), (-0.0105, 1.08), (0.0105, 1.02), (0.0305, 0.84))):
        px, py, a, path = 0.004, 0.692, 0.12 + 0.05 * k * (1 - curl), []
        for i, seg in enumerate((0.0, 0.036, 0.027, 0.022)):
            px -= math.sin(a) * seg * long
            py -= math.cos(a) * seg * long
            path.append((at(px, py, z * t), (0.0116, 0.0112, 0.0102, 0.0086)[i] * t))
            a += (0.18 + curl * 1.35)
        b.path(bone, path, 0.004, pair=pair)
    b.path(bone, [(at(-0.006, 0.762, -0.03 * t), 0.0135 * t), (at(-0.014, 0.722, -0.054 * t), 0.0122 * t), (at(-0.02 - 0.014 * curl, 0.69, -0.056 * t + 0.012 * curl), 0.0095 * t)], 0.012, pair=pair)


def survivor_face(m, lift, coarse=False):
    """Broad brow, straight nose, high cheekbones, square jaw with a day's stubble, and the start of a smile."""
    wide = table([(-0.034, 0.05), (-0.014, 0.058), (0.0, 0.0605), (0.016, 0.0695), (0.04, 0.0785), (0.07, 0.0868), (0.095, 0.092), (0.12, 0.0925), (0.15, 0.092), (0.18, 0.09), (0.215, 0.083)])
    deep = table([(-0.034, 0.045), (-0.018, 0.072), (-0.006, 0.09), (0.006, 0.0985), (0.018, 0.1), (0.03, 0.098), (0.05, 0.1), (0.07, 0.099), (0.095, 0.0975), (0.118, 0.098), (0.14, 0.1025), (0.165, 0.102), (0.19, 0.097), (0.215, 0.089)])
    nose = table([(0.06, 0.0), (0.066, 0.002), (0.0705, 0.014), (0.076, 0.0245), (0.082, 0.0275), (0.09, 0.0235), (0.1, 0.0165), (0.112, 0.01), (0.122, 0.0055), (0.134, 0.0)])
    nose_wide = table([(0.066, 0.0125), (0.076, 0.0125), (0.086, 0.0105), (0.1, 0.0085), (0.125, 0.0085)])
    back = table([(-0.034, 0.03), (0.0, 0.05), (0.04, 0.08), (0.07, 0.098), (0.215, 0.1)])
    skin, warm, pale, dark, stubble, lip, seam = (linear(c) for c in (SKIN_TONE, 0xc27a5c, 0xd3a680, 0x9a6c50, 0x86654f, 0xa3604c, 0x552c24))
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
    sculpt(m, ys, wide, deep, back, relief, tone, lift, warp=smile, coarse=coarse)


def hat(low=False):
    """A black flat-brimmed hat with a low round crown, a braided band and a feather; the brim at y = 0."""
    m = Part("hat")
    k = 14 if low else 32
    m.loft([ring(-0.006, 0, 0.1, 0.112), ring(-0.0065, 0, 0.165, 0.18), ring(-0.005, 0, 0.226, 0.24), ring(0.001, 0, 0.23, 0.244), ring(0.0065, 0, 0.226, 0.24), ring(0.007, 0, 0.165, 0.18), ring(0.01, 0, 0.11, 0.122)],
           lambda i, j: HAT_EDGE if i in (0, 1, 2, 3) else HAT, "flat", k, half=True, caps=(False, False), angle=70)
    def sway(v):
        d = max(0.0, math.hypot(v.x / 0.23, v.z / 0.244) - 0.55) / 0.45
        v.y += d * d * (0.02 * abs(v.x) / 0.23 - 0.012 * max(0.0, -v.z) / 0.244) + 0.0035 * d * math.sin(3 * math.atan2(v.z, v.x) + 0.6)
    nudge(m, 0, sway)
    start = len(m.faces)
    m.loft([ring(0.006, 0, 0.114, 0.126, 2.1), ring(0.06, 0.001, 0.111, 0.123, 2.2), ring(0.1, 0.002, 0.107, 0.119, 2.3), ring(0.112, 0.002, 0.099, 0.111, 2.3), ring(0.114, 0.002, 0.086, 0.098, 2.3), ring(0.107, 0.002, 0.07, 0.082, 2.2), ring(0.106, 0.002, 0.03, 0.04, 2.0)],
           HAT, "flat", 12 if low else 28, half=True, caps=(False, True), angle=70)
    band = Part("band")
    band.loft([ring(0.008, 0, 0.116, 0.128, 2.1), ring(0.011, 0, 0.1205, 0.1325, 2.1), ring(0.036, 0, 0.119, 0.131, 2.1), ring(0.039, 0, 0.112, 0.124, 2.1)], BAND, "flat", 12 if low else 28, half=True, caps=(False, False), angle=40)
    quill = Part("feather")
    path = [(0.113, 0.012, 0.03), (0.126, 0.07, 0.044), (0.134, 0.125, 0.066), (0.136, 0.168, 0.096)]
    quill.strip(path, 0.034, 0.004, grey(0.9), "fabric", (0.15, 0.35, -1), smooth=True, taper=[0.35, 1.0, 1.05, 0.3])
    quill.tube([(x + 0.003, y, z) for x, y, z in path], [0.0025, 0.002, 0.0016, 0.001], 0xcdbf9f, "flat", 5, jitter=0)
    return m, band, quill


def placed(part, at, rot=(0, 0, 0), size=1.0):
    out = Part(part.name)
    out.merge(part, at, rot, size)
    return out


def head(b, low=False):
    levels = ("@low",) if low else ("", "@medium")
    face, eyes, hair = Part("face"), Part("eyes"), Part("hair")
    survivor_face(face, LIFT, low)
    for s in (-1, 1):
        at, turn = (s * 0.0335, 0.1135 + LIFT, -0.0805), s * 0.1
        ball(eyes, at, 0.0138, ((0, 0x0c0808), (13, 0x0c0808), (14, IRIS_LIT), (27, IRIS_LIT), (31, 0x2b1a10), (33, SCLERA), (80, SCLERA)), 8 if low else 16, turn=s * 0.05)
        lid(face, at, 0.0153, lambda u: 27 - 25 * u * u - 3 * u, 88, 0xb98764, 0x2a1a12, s, turn, steps=5 if low else 9)
        lid(face, at, 0.0151, lambda u: -25 + 20 * u * u - 2 * u, -80, 0xbd8a68, 0x8a5a45, s, turn, steps=5 if low else 9)
        hair.strip([(s * 0.0125, 0.138 + LIFT, -0.109), (s * 0.026, 0.1435 + LIFT, -0.11), (s * 0.0405, 0.1445 + LIFT, -0.1035), (s * 0.057, 0.137 + LIFT, -0.088)], 0.0125, 0.007, HAIR, "flat", (0.12 * s, 1, 0.25), smooth=True, taper=[0.8, 1, 0.85, 0.3])
        ear(face, (0.0955, 0.105 + LIFT, 0.008), s, 0xba8563, 0x8f5c46)
        # A heavy moustache, drooping past the corners of the mouth.
        for k, (up, out, r) in enumerate(((0.0, 0.0, 1.0), (-0.004, 0.0035, 0.8), (0.003, 0.002, 0.7))[:1 if low else 3]):
            hair.tube([(s * 0.0005, 0.0655 + LIFT + up, -0.1085 - out), (s * 0.013, 0.0665 + LIFT + up, -0.1085 - out), (s * 0.0275, 0.0595 + LIFT + up, -0.1035 - out), (s * 0.04, 0.0475 + LIFT + up * 1.4, -0.094 - out), (s * 0.0475, 0.0335 + LIFT + up * 1.6, -0.0855 - out)],
                      [0.0062 * r, 0.0098 * r, 0.0094 * r, 0.0068 * r, 0.0012], TASH if k else HAIR_LIT, "flat", 5 if low else 8, jitter=0)
    n = 14 if low else 28
    start = len(hair.faces)
    hair.loft([ring(0.045, 0.014, 0.084, 0.097, 2.2), ring(0.062, 0.011, 0.0905, 0.105, 2.2), ring(0.085, 0.008, 0.0945, 0.111, 2.2), ring(0.13, 0.004, 0.0965, 0.114, 2.2), ring(0.172, 0.002, 0.0965, 0.113, 2.2), ring(0.214, 0.002, 0.094, 0.108, 2.2)],
              lambda i, j: (HAIR, HAIR_LIT, HAIR)[j % 3], "flat", n, arc=lambda i: (2.1, 1.98, 1.72, 1.3, 1.12, 1.02)[i], fold=lambda i, j, t: (0.94 if j in (0, n) else 1.0) + 0.012 * (1 if j % 2 else -1), caps=(False, False), angle=75)
    nudge(hair, start, lambda v: setattr(v, "y", v.y + LIFT))
    for s in (-1, 1):
        hair.strip([(s * 0.0935, 0.168 + LIFT, -0.024), (s * 0.0938, 0.12 + LIFT, -0.022), (s * 0.0925, 0.085 + LIFT, -0.0195), (s * 0.087, 0.055 + LIFT, -0.021)], 0.03, 0.006, HAIR, "flat", (-0.25 * s, 0.1, 1), smooth=True, taper=[1, 0.95, 0.85, 0.35])
    b.add(placed(face, NECK), "head", "flat", 0.26, levels)
    b.add(placed(eyes, NECK), "head", "flat", 1.0, levels)
    b.add(placed(hair, NECK), "head", "hair", 0.35, levels)
    for p, pattern, gloss in zip(hat(low), ("cloth", "leather", "hair"), (0.0, 0.3, 0.2)):
        b.add(placed(p, (0, NECK[1] + 0.186 + LIFT, 0.004), (0.1, 0, 0.02), 0.95), "head", pattern, gloss, levels)


def legs(b):
    """Trousers with turn-ups over a pair of worn boots."""
    b.surface("")
    b.ell("hips", (0, 0.875, 0.002), (0.152, 0.095, 0.102), 0.06)
    b.ell("hips", (0.072, 0.835, 0.05), (0.078, 0.085, 0.07), 0.05, pair=True)
    b.cone("leg.r", (0.092, 0.83, 0.0), (0.1, 0.48, -0.006), 0.092, 0.062, 0.05, pair=True)
    b.ell("leg.r", (0.1, 0.68, -0.022), (0.076, 0.15, 0.076), 0.05, pair=True)
    b.ell("knee.r", (0.1, 0.46, -0.01), (0.06, 0.066, 0.064), 0.035, pair=True)
    b.cone("knee.r", (0.1, 0.45, -0.002), (0.1, 0.12, 0.004), 0.061, 0.063, 0.04, pair=True)
    b.ell("knee.r", (0.1, 0.33, 0.022), (0.056, 0.1, 0.052), 0.04, pair=True)
    b.softness.update({"hips": 0.05, "leg.r": 0.04, "leg.l": 0.04, "knee.r": 0.03, "knee.l": 0.03})
    b.folds[""] = lambda p: 0.0032 * np.sin(p[:, 1] * 74 + 2.2 * np.sin(p[:, 2] * 21 + np.abs(p[:, 0]) * 13)) * (0.35 + np.exp(-((p[:, 1] - 0.44) / 0.07) ** 2) + np.exp(-((p[:, 1] - 0.16) / 0.06) ** 2) + 0.8 * np.exp(-((p[:, 1] - 0.79) / 0.05) ** 2)) * ease(0.96, 0.9, p[:, 1])
    b.trims[""] = lambda p: 0.1 - p[:, 1]
    b.surface("boots")
    b.cone("foot.r", (0.1, 0.13, 0.004), (0.1, 0.055, 0.008), 0.046, 0.044, 0.02, 0.92, pair=True)
    b.ell("foot.r", (0.1, 0.05, -0.02), (0.044, 0.04, 0.075), 0.03, pair=True)
    b.ell("foot.r", (0.1, 0.036, -0.095), (0.0475, 0.031, 0.085), 0.03, pair=True)
    b.ell("foot.r", (0.1, 0.032, -0.155), (0.036, 0.024, 0.05), 0.02, pair=True)
    b.trims["boots"] = lambda p: 0.013 - p[:, 1]
    for side, s in (("r", 1), ("l", -1)):
        cuff = Part("cuff")
        cuff.loft([ring(0.098, 0.004, 0.056, 0.058, x=s * 0.1), ring(0.094, 0.004, 0.0665, 0.0675, x=s * 0.1), ring(0.1, 0.004, 0.0715, 0.0725, x=s * 0.1), ring(0.142, 0.004, 0.0705, 0.0715, x=s * 0.1), ring(0.147, 0.004, 0.066, 0.067, x=s * 0.1), ring(0.142, 0.004, 0.058, 0.059, x=s * 0.1)],
                  lambda i, j: 0x6a5338, "flat", 18, half=True, caps=(False, False), angle=60, fold=lambda i, j, t: 1 + 0.014 * math.sin(j * 1.9))
        b.add(cuff, f"knee.{side}", "cloth", 0.0)
        sole = Part("sole")
        sole.loft([ring(0.008, 0.062, 0.036, 0.008, 3, FWD, x=s * 0.1), ring(0.008, 0.01, 0.043, 0.008, 3, FWD, x=s * 0.1), ring(0.008, -0.08, 0.052, 0.008, 3, FWD, x=s * 0.1), ring(0.008, -0.14, 0.046, 0.008, 3, FWD, x=s * 0.1), ring(0.009, -0.195, 0.028, 0.007, 3, FWD, x=s * 0.1), ring(0.01, -0.21, 0.012, 0.005, 3, FWD, x=s * 0.1)], SOLE, "flat", 8, angle=30)
        b.add(sole, f"foot.{side}", "leather", 0.1)


def arms(b, own):
    b.surface("arms")
    x = 0.26
    b.ell("arm.r", (x - 0.012, 1.31, 0), (0.06, 0.09, 0.062), 0.05, pair=True)
    b.cone("arm.r", (x, 1.3, 0), (x, 1.07, 0.004), 0.051, 0.0425, 0.04, pair=True)
    b.ell("arm.r", (x, 1.19, -0.014), (0.043, 0.08, 0.044), 0.04, pair=True)
    b.ell("elbow.r", (x, 1.055, 0.006), (0.0405, 0.045, 0.043), 0.03, pair=True)
    b.cone("elbow.r", (x, 1.04, -0.003), (x, 0.8, 0), 0.0445, 0.029, 0.03, pair=True)
    b.ell("elbow.r", (x + 0.004, 0.975, -0.006), (0.043, 0.075, 0.046), 0.04, pair=True)
    if not own:  # the poncho hides the rest
        b.trims["arms"] = lambda p: p[:, 1] - 1.22
    b.surface("gloves")
    b.fine["gloves"] = 0.0042
    glove(b, x, 0.95 if own else 0.28, cuff=0.004)
    b.trims["gloves"] = lambda p: p[:, 1] - 0.885 - 0.012 * np.sin(np.arctan2(p[:, 2], np.abs(p[:, 0]) - x))


def chest(b, low=False):
    b.surface("shirt")
    b.ell("chest", (0, 1.15, 0), (0.14, 0.21, 0.09), 0.08)
    b.ell("chest", (0, 1.31, 0.006), (0.13, 0.085, 0.08), 0.08)
    b.cone("chest", (0, 1.36, 0.01), (0, 1.425, 0.004), 0.068, 0.066, 0.03)
    b.trims["shirt"] = lambda p: p[:, 1] - 1.402
    b.ell("hips", (0, 0.9, 0), (0.15, 0.09, 0.102), 0.05)
    b.surface("neck")
    b.cone("chest", (0, 1.35, 0.012), (0, 1.42, 0.004), 0.054, 0.052, 0.03)
    b.cone("head", (0, 1.42, 0.004), (0, 1.48, 0.0), 0.052, 0.054, 0.03)
    # The poncho: over the shoulders to above the elbows, front and back to the belt.
    b.surface("poncho")
    b.softness.update({"chest": 0.045, "arm.r": 0.05, "arm.l": 0.05})
    b.cone("chest", (0, 1.29, 0.0), (0, 0.88, 0.0), 0.128, 0.137, 0.08, 1.42)
    b.ell("chest", (0, 1.24, -0.035), (0.17, 0.13, 0.105), 0.07)
    b.cone("chest", (0.045, 1.41, 0.006), (0.205, 1.35, 0.0), 0.05, 0.062, 0.07, pair=True)
    b.cone("arm.r", (0.24, 1.33, 0), (0.274, 1.07, 0), 0.068, 0.085, 0.05, pair=True)
    b.cone("chest", (0, 1.4, 0.004), (0, 1.52, -0.02), 0.072, 0.09, 0.022, dent=True)
    around = lambda p: np.arctan2(p[:, 2], p[:, 0])
    # Folds run down from the shoulders and deepen toward the hem.
    b.folds["poncho"] = lambda p: (0.0075 * np.sin(around(p) * 9 + 1.3 * np.sin(p[:, 1] * 9)) + 0.004 * np.sin(around(p) * 17 + 2)) * ease(1.38, 1.0, p[:, 1])
    hem = lambda p: 0.925 + 0.215 * ease(0.175, 0.235, np.abs(p[:, 0])) + 0.009 * np.sin(around(p) * 9 + 1) - 0.02 * ease(0.14, 0.0, np.abs(p[:, 0]))
    b.trims["poncho"] = lambda p: hem(p) - p[:, 1]
    belt = Part("belt")
    belt.loft([ring(0.862, 0, 0.15, 0.1, 2.3), ring(0.864, 0, 0.1665, 0.1175, 2.3), ring(0.905, 0, 0.1655, 0.1165, 2.3), ring(0.907, 0, 0.15, 0.1, 2.3)], BELT, "flat", 20, half=True, angle=40, caps=(False, False))
    b.add(belt, "hips", "leather", 0.45)
    buckle = Part("buckle")
    buckle.box((0, 0.884, -0.1185), (0.066, 0.05, 0.012), SILVER, "flat", 0.006, jitter=0)
    buckle.box((0, 0.884, -0.126), (0.044, 0.03, 0.006), 0x6f7277, "flat", 0.003, jitter=0)
    b.add(buckle, "hips", "metal", 0.9)


FLAT = {"": (TROUSERS, "cloth", 0.0), "boots": (BOOT, "leather", 0.5), "arms": (SKIN_TONE, "flat", 0.26), "gloves": (GLOVE, "leather", 0.4), "shirt": (SHIRT, "cloth", 0.0), "neck": (SKIN_TONE, "flat", 0.26)}


def paint(p, n, body):
    count = len(p)
    full = lambda v: np.full(count, v)
    if body == "poncho":
        c = np.ones((count, 3)) * (0.8 + 0.2 * ease(-0.7, 0.1, n[:, 1]))[:, None]
        return c, full(SLOT["fabric"]), full(SLOT["cloth"]), full(0.0)
    color, pattern, gloss = FLAT[body]
    c = np.tile(tone(color), (count, 1)) * (0.8 + 0.2 * ease(-0.8, 0.1, n[:, 1]))[:, None]
    if body == "":  # worn pale over the knees and thighs, dusty at the ends
        c = blend(c, c * 1.35, 0.8 * np.exp(-((p[:, 1] - 0.47) / 0.07) ** 2) * ease(0.0, -0.5, n[:, 2]))
    if body == "boots":
        c = blend(c, tone(0x7d6a52), 0.35 * ease(0.06, 0.015, p[:, 1]) + 0.25 * ease(-0.12, -0.19, p[:, 2]))
    if body == "arms":
        c = blend(c, tone(0xb57a5c), 0.45 * np.exp(-((p[:, 1] - 1.05) / 0.035) ** 2) * ease(-0.2, 0.7, n[:, 2]))
    return c, full(SLOT["flat"]), full(SLOT[pattern]), full(gloss)


def survivor(own=False):
    b = Flesh("survivor.own" if own else "survivor", pivots(), soft=0.025)
    legs(b)
    arms(b, own)
    share = {"boots": 0.45, "arms": 0.4, "gloves": 1.05}
    if not own:
        chest(b)
        head(b)
        head(b, True)
        share.update(shirt=0.22, neck=0.08, poncho=1.15)
    return b.build({"": 1500} if own else {"": 2800, "@medium": 1350, "@low": 560}, paint, voxel=0.011, ao=0.5, reach=0.2, share=share)


if __name__ == "__main__":
    bundle("characters/survivor", survivor() + survivor(True))
