"""
The horses, one skin on the pivots of client/src/world/HorseView.ts (its joints must match), with a western
saddle, blanket, bridle and stirrups; the reins are drawn by the game, between the bit and a rider's hand.
Tint slots:
    fabric coat   grass the darker points (lower legs, ears' rims)   hay mane and tail   soil muzzle   tile blaze
    concrete socks (three legs)   stone the fourth leg   shingles the blanket   siding its stripes
"""
import math, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import numpy as np
from mathutils import Matrix, Vector
from niddy import SURFACES, bundle
from figure import FWD, Part, grey, ring
from flesh import Flesh, blend, ease, tone, two_bones

HOOF, HOOF_LIT = 0x2b2422, 0x574b42
LEATHER, LEATHER_LIT, LEATHER_DARK, STEEL, WOOL = 0x5a3319, 0x7a4a26, 0x33200f, 0x8d8f94, 0xcdbf9f
SLOT = {s: i for i, s in enumerate(SURFACES)}

FORE = dict(hip=(0.165, 1.108, -0.505), ankle=(0.165, -0.505), upper=0.608, lower=0.34, way=-1, slack=0.01)
HIND = dict(hip=(0.165, 1.10, 0.525), ankle=(0.165, 0.625), upper=0.55, lower=0.42, way=1, slack=0.03)
NECK, NECK_TILT = (0, 1.40, -0.605), -0.62
MID = 0.42           # the neck bends again this far up
HEAD, HEAD_TILT = 0.80, -0.1
SCALE = 1.08         # of the head


def spot(at, tilt, p):
    return tuple(Matrix.Translation(at) @ Matrix.Rotation(tilt, 4, "X") @ Vector(p))


def horse():
    joints = {}
    for name, leg in (("fore", FORE), ("hind", HIND)):
        knee, ankle = two_bones(leg["hip"][1:], leg["ankle"], leg["upper"], leg["lower"], leg["way"], leg["slack"])
        x = leg["hip"][0]
        joints[name] = (leg["hip"], (x, *knee), (x, *ankle))
    print("KNEE", joints["fore"][1:], "HOCK", joints["hind"][1:])
    neck2, head = spot(NECK, NECK_TILT, (0, MID, 0)), spot(NECK, NECK_TILT, (0, HEAD, 0))
    ht = NECK_TILT + HEAD_TILT
    pivots = {"body": (0, 1.12, 0.525), "back": (0, 1.35, 0.0), "neck": NECK, "neck2": neck2, "head": head, "jaw": spot(head, ht, (0, -0.06 * SCALE, -0.06 * SCALE)),
              "tail": (0, 1.47, 0.765), "tail2": (0, 1.2, 0.83), "tail3": (0, 0.9, 0.86)}
    for side, s in (("r", 1), ("l", -1)):
        pivots[f"ear.{side}"] = spot(head, ht, (s * 0.06 * SCALE, 0.118 * SCALE, 0.05 * SCALE))
        pivots[f"stirrup.{side}"] = (s * 0.262, 1.43, -0.2)
        for name, js in joints.items():
            for bone, p in zip((name, f"{name}shin", f"{name}foot"), js):
                pivots[f"{bone}.{side}"] = (s * p[0], p[1], p[2])
    b = Flesh("horse", pivots, soft=0.03)
    b.softness.update(neck=0.09, neck2=0.08, head=0.035, body=0.05, back=0.12)

    # ---- trunk: deep girth, tucked flank, a rounded croup with its muscle
    b.ell("back", (0, 1.24, -0.12), (0.25, 0.325, 0.44), 0.1)
    b.ell("back", (0, 1.2, 0.14), (0.245, 0.285, 0.4), 0.12)
    b.ell("body", (0, 1.24, -0.45), (0.2, 0.31, 0.25), 0.12)
    b.ell("body", (0.085, 1.19, -0.655), (0.09, 0.14, 0.1), 0.06, pair=True)
    b.ell("back", (0, 1.31, 0.3), (0.2, 0.19, 0.28), 0.12)
    b.ell("body", (0, 1.3, 0.53), (0.18, 0.23, 0.26), 0.12)
    b.path("body", [((0, 1.525, -0.44), 0.05), ((0, 1.5, -0.26), 0.05)], 0.12)
    b.path("back", [((0, 1.5, -0.26), 0.05), ((0, 1.465, 0.0), 0.055), ((0, 1.47, 0.25), 0.065)], 0.12)
    b.path("body", [((0, 1.47, 0.25), 0.065), ((0, 1.5, 0.48), 0.07), ((0, 1.44, 0.74), 0.045)], 0.12)
    b.ell("body", (0.13, 1.24, -0.49), (0.09, 0.28, 0.13), 0.09, (-0.35, 0, 0), pair=True)
    b.ell("body", (0.105, 1.36, 0.5), (0.1, 0.15, 0.2), 0.09, pair=True)
    # ---- legs
    hip, knee, ankle = joints["fore"]
    x = hip[0]
    b.cone("fore.r", (x - 0.012, 1.13, -0.5), (x, knee[1] + 0.06, knee[2] + 0.005), 0.098, 0.052, 0.08, pair=True)
    b.ell("fore.r", (x + 0.006, 0.95, -0.525), (0.062, 0.17, 0.082), 0.05, pair=True)
    b.ell("fore.r", (x - 0.01, 0.98, -0.42), (0.055, 0.12, 0.06), 0.06, pair=True)
    b.ell("foreshin.r", (x, knee[1] + 0.003, knee[2] - 0.006), (0.047, 0.066, 0.049), 0.03, pair=True)
    shank = lambda n, k, a: (
        b.cone(f"{n}shin.r", (x, k[1] - 0.03, k[2]), (x, a[1] + 0.02, a[2]), 0.0375, 0.031, 0.03, 0.9, pair=True),
        b.cone(f"{n}shin.r", (x, k[1] - 0.04, k[2] + 0.034), (x, a[1] + 0.02, a[2] + 0.027), 0.017, 0.017, 0.018, pair=True),
        b.ell(f"{n}shin.r", (x, a[1] + 0.006, a[2] + 0.006), (0.04, 0.04, 0.046), 0.03, pair=True),
        b.cone(f"{n}foot.r", (x, a[1] - 0.012, a[2] - 0.008), (x, 0.075, a[2] - 0.058), 0.034, 0.041, 0.025, pair=True))
    shank("fore", knee, ankle)
    hip, knee, ankle = joints["hind"]
    b.ell("hind.r", (0.13, 1.2, 0.56), (0.105, 0.27, 0.21), 0.1, (0.1, 0, 0), pair=True)
    b.ell("hind.r", (0.125, 1.08, 0.7), (0.075, 0.24, 0.09), 0.08, (-0.12, 0, 0), pair=True)
    b.ell("hind.r", (0.155, 0.99, 0.46), (0.075, 0.12, 0.1), 0.08, pair=True)     # the stifle
    b.cone("hind.r", (0.155, 1.0, 0.54), (x, knee[1] + 0.06, knee[2] - 0.035), 0.108, 0.045, 0.08, pair=True)
    b.cone("hind.r", (x - 0.01, 0.9, 0.67), (x, knee[1] + 0.09, knee[2] + 0.022), 0.04, 0.018, 0.05, pair=True)
    b.ell("hindshin.r", (x, knee[1] + 0.002, knee[2] - 0.008), (0.043, 0.068, 0.054), 0.03, pair=True)
    b.ell("hindshin.r", (x, knee[1] + 0.058, knee[2] + 0.034), (0.02, 0.035, 0.024), 0.03, pair=True)
    shank("hind", knee, ankle)

    # ---- neck: arched crest, a slighter throat
    b.within(NECK, NECK_TILT)
    b.cone("neck", (0, -0.1, 0.06), (0, MID, 0.0), 0.185, 0.115, 0.1, 0.66)
    b.cone("neck2", (0, MID, 0.0), (0, 0.76, 0.0), 0.115, 0.088, 0.08, 0.7)
    b.path("neck", [((0, -0.12, 0.17), 0.05), ((0, 0.12, 0.185), 0.045), ((0, MID, 0.135), 0.042)], 0.09)
    b.path("neck2", [((0, MID, 0.135), 0.042), ((0, 0.64, 0.105), 0.04), ((0, 0.78, 0.07), 0.036)], 0.07)
    # ---- head: broad between the eyes, round jowls, a straight bony nose, soft nostrils and lips
    b.within(head, ht)
    b.frame = b.frame @ Matrix.Scale(SCALE, 4)
    k = SCALE
    ell = lambda at, r, *a, **o: b.ell("head", at, tuple(v * k for v in r), *a, **o)
    cone = lambda p, q, r, s, *a, **o: b.cone("head", p, q, r * k, s * k, *a, **o)
    ell((0, 0.01, 0.0), (0.088, 0.108, 0.1), 0.05)
    ell((0, 0.062, -0.075), (0.083, 0.055, 0.115), 0.04, (0.12, 0, 0))
    ell((0.042, -0.05, -0.02), (0.043, 0.09, 0.105), 0.04, (-0.25, 0, 0), pair=True)
    cone((0, 0.015, -0.12), (0, -0.018, -0.4), 0.079, 0.052, 0.05, 0.86)
    cone((0, 0.066, -0.13), (0, 0.022, -0.4), 0.034, 0.03, 0.04, 1.25)
    ell((0, -0.014, -0.435), (0.052, 0.05, 0.06), 0.035)
    ell((0, -0.03, -0.482), (0.042, 0.034, 0.03), 0.03)
    ell((0.036, 0.004, -0.462), (0.024, 0.028, 0.034), 0.022, (0, 0.25, 0), pair=True)
    ell((0.057, 0.004, -0.482), (0.011, 0.017, 0.02), 0.01, (0, 0.6, 0), pair=True, dent=True)
    ell((0.078, 0.066, -0.1), (0.018, 0.012, 0.044), 0.022, (0.1, 0, 0), pair=True)
    ell((0.098, 0.04, -0.105), (0.019, 0.021, 0.028), 0.018, pair=True, dent=True)
    cone((0.066, 0.002, -0.15), (0.05, -0.008, -0.28), 0.012, 0.007, 0.025, pair=True)
    ell((0.068, -0.02, -0.235), (0.013, 0.03, 0.08), 0.04, pair=True, dent=True)
    b.surface("jaw")
    b.cone("jaw", (0, -0.066, -0.07), (0, -0.052, -0.4), 0.062 * k, 0.034 * k, 0.03, 0.95)
    b.ell("jaw", (0, -0.056, -0.435), (0.036 * k, 0.022 * k, 0.034 * k), 0.025)

    # ---- mane and forelock: locks lying over each other, falling to the right
    b.surface("mane")
    b.within(head, ht)
    for i, (x0, l, out) in enumerate(((0.0, 0.27, 0.0), (0.026, 0.22, 0.006), (-0.028, 0.23, 0.004), (0.012, 0.18, 0.014))):
        b.path("head", [((x0 * 0.4, 0.13, 0.07), 0.022), ((x0, 0.15 + out, 0.0), 0.022), ((x0 * 1.7, 0.122 + out, -l * 0.55), 0.016), ((x0 * 2.1 + 0.01, 0.088 + out, -l), 0.004)], 0.012, 1.25)
    b.within(NECK, NECK_TILT)
    crest = lambda y: 0.225 - 0.13 * max(0.0, y / 0.8) ** 1.1
    for y0, y1, bone in ((-0.08, MID, "neck"), (MID, 0.86, "neck2")):
        b.path(bone, [((0, y0 + (y1 - y0) * t, crest(y0 + (y1 - y0) * t) + 0.012), 0.036) for t in (0, 0.33, 0.66, 1)], 0.02, 0.9)
    rng = np.random.default_rng(5)
    n = 19
    for i in range(n):
        y = -0.05 + 0.88 * i / (n - 1)
        drop = rng.uniform(0.24, 0.36) * (1 - 0.25 * y)
        c, w, r = crest(y), 0.122 - 0.05 * y / 0.86, rng.uniform(0.027, 0.034)
        # The neck leans, so down is forward here.
        d = Vector((0, -math.cos(NECK_TILT) * 0.62, -math.sin(-NECK_TILT) * 1.15)).normalized()
        q = [Vector((0.0, y, c + 0.02)), Vector((w * 0.6, y - 0.01, c + 0.004))]
        for f, o in ((0.45, 0.02), (1.0, 0.012)):
            q.append(Vector((w + o + rng.uniform(0, 0.008), y, c)) + d * drop * f + Vector((0, rng.uniform(-0.015, 0.015), 0)))
        b.path("neck" if y < MID - 0.05 else "neck2", [(tuple(q[0]), r * 0.8), (tuple(q[1]), r), (tuple(q[2]), r * 0.95), (tuple(q[3]), 0.005)], 0.012, 0.7)
    b.within()
    # ---- tail: a dock, then a long fall of hair
    b.surface("tail")
    b.path("tail", [((0, 1.475, 0.73), 0.036), ((0, 1.44, 0.8), 0.036), ((0, 1.32, 0.835), 0.045), ((0, 1.2, 0.845), 0.055)], 0.03)
    b.path("tail2", [((0, 1.2, 0.845), 0.055), ((0, 1.05, 0.855), 0.062), ((0, 0.9, 0.86), 0.058)], 0.03)
    b.path("tail3", [((0, 0.9, 0.86), 0.058), ((0, 0.75, 0.865), 0.045), ((0, 0.58, 0.87), 0.02), ((0, 0.5, 0.87), 0.005)], 0.03)
    for i in range(9):
        a = math.tau * i / 9 + 0.3
        dx, dz, l = math.cos(a) * 0.043, math.sin(a) * 0.038, rng.uniform(0.44, 0.62)
        b.cone("tail", (dx * 0.6, 1.36, 0.825 + dz * 0.6), (dx, 1.2, 0.845 + dz), 0.016, 0.022, 0.01)
        b.cone("tail2", (dx, 1.2, 0.845 + dz), (dx * 1.25, 0.9, 0.86 + dz * 1.2), 0.022, 0.021, 0.01)
        b.path("tail3", [((dx * 1.25, 0.9, 0.86 + dz * 1.2), 0.021), ((dx * 1.1, 0.74, 0.865 + dz), 0.016), ((dx * 0.9, l, 0.87 + dz * 0.8), 0.004)], 0.01)
    b.surface("")

    # ---- hard parts
    for side, s in (("r", 1), ("l", -1)):
        b.within(head, ht)
        ear = Part("ear")
        ear.loft([ring(-0.03, 0, 0.022, 0.022), ring(0.02, 0, 0.03, 0.026), ring(0.065, -0.002, 0.032, 0.022), ring(0.11, -0.007, 0.02, 0.013), ring(0.14, -0.013, 0.007, 0.005), ring(0.15, -0.015, 0.001, 0.001)],
                 lambda i, j: grey(0.3) if j in (0, 9) and 1 <= i < 4 else grey(1), lambda i, j: "grass" if (j in (0, 9) and 1 <= i < 4) or i >= 3 else "fabric", 10, half=True)
        out = Part("ear")
        out.merge(ear, (s * 0.06 * k, 0.118 * k, 0.05 * k), (0, -s * 0.35, -s * 0.16), 1.08)
        b.add(out, f"ear.{side}", "fur")
        eye = Part("eye")
        eye.lathe((0, 0, 0), [(0.0, 0.0205), (0.0112, 0.017), (0.018, 0.009), (0.0205, 0.0)][::-1], 0x100a08, "flat", 10, jitter=0, caps=False)
        ball = Part("eye")
        ball.merge(eye, (s * 0.0785 * k, 0.04 * k, -0.105 * k), (0, s * 0.3, -s * 1.5))
        b.add(ball, "head", "flat", 1.0)
        b.within()
        for name in ("fore", "hind"):
            hx, _, hz = joints[name][2]
            hoof = Part("hoof")
            hoof.loft([ring(0.0, hz - 0.075, 0.062, (0.075, 0.06), 2.2, x=s * hx), ring(0.012, hz - 0.074, 0.062, (0.074, 0.06), 2.2, x=s * hx), ring(0.075, hz - 0.056, 0.047, (0.05, 0.05), 2.1, x=s * hx), ring(0.088, hz - 0.052, 0.038, (0.04, 0.042), 2.1, x=s * hx)],
                      lambda i, j: STEEL if i == 0 else HOOF_LIT if i == 1 else HOOF, "flat", 12, half=True, angle=40)
            b.add(hoof, f"{name}foot.{side}", "leather", 0.35)
    tack(b, head, ht)

    base = {n: joints[n][2] for n in joints}
    names = lambda body: list(dict.fromkeys(s[0] for s in b.bodies[body] if not s[4]))
    inv = np.array((Matrix.Translation(head) @ Matrix.Rotation(ht, 4, "X") @ Matrix.Scale(SCALE, 4)).inverted())

    def paint(p, n, body):
        count = len(p)
        c = np.ones((count, 3))
        slot = np.full(count, SLOT["fabric"])
        pattern = np.full(count, SURFACES.index("fur"))
        gloss = np.full(count, 0.34)  # a brushed coat
        if body in ("mane", "tail"):
            slot[:], pattern[:], gloss[:] = SLOT["hay"], SURFACES.index("hair"), 0.3
            return c * 0.96, slot, pattern, gloss
        c *= (0.72 + 0.28 * ease(-0.9, 0.05, n[:, 1]))[:, None]
        h = p @ inv[:3, :3].T + inv[:3, 3]  # in the head's own space
        hx, hy, hz = np.abs(h[:, 0]), h[:, 1], h[:, 2]
        on_head = (p[:, 2] < -0.95) & (p[:, 1] > 1.5) if body == "" else np.full(count, True)
        nose = on_head & (hz < -0.375 - 0.25 * (hy + 0.02))
        slot[nose], pattern[nose], gloss[nose] = SLOT["soil"], SURFACES.index("skin"), 0.4
        if body == "":
            blaze = on_head & (hz < 0.0) & (hz > -0.44) & (hx < 0.014 + 0.03 * ease(-0.17, -0.05, hz) + 0.012 * ease(-0.3, -0.42, hz)) & (n[:, 1] > 0.1)
            slot[blaze] = SLOT["tile"]
            dark = lambda at, r: np.exp(-(((hx - at[0]) / r[0]) ** 2 + ((hy - at[1]) / r[1]) ** 2 + ((hz - at[2]) / r[2]) ** 2)) * on_head
            c = blend(c, np.ones(3) * 0.1, 1.3 * dark((0.055, 0.004, -0.482), (0.014, 0.014, 0.018)))
            c = blend(c, np.ones(3) * 0.16, 1.2 * dark((0.084, 0.04, -0.105), (0.018, 0.018, 0.028)))
            low = p[:, 1]
            slot[low < 0.62] = SLOT["grass"]
            socks = low < 0.33
            slot[socks] = SLOT["concrete"]
            slot[socks & (p[:, 0] < 0) & (p[:, 2] < 0)] = SLOT["stone"]
        if body == "jaw" or body == "":
            c = blend(c, np.ones(3) * 0.4, on_head * np.exp(-((hy + 0.052) / 0.007) ** 2) * ease(-0.3, -0.36, hz))
        return c, slot, pattern, gloss

    def dense(p):
        h = p @ inv[:3, :3].T + inv[:3, 3]
        return np.clip(0.88 * ease(0.16, 0.06, h[:, 2]) * (p[:, 1] > 1.45) * (p[:, 2] < -0.9) + 0.45 * ease(0.75, 0.6, p[:, 1]), 0, 0.95)

    return b.build({"": 9000, "@medium": 4300, "@low": 2100}, paint, voxel=0.0115, dense=dense, ao=0.45, share={"jaw": 0.05, "mane": 0.2, "tail": 0.11})


def tack(b, head, ht):
    """Blanket, saddle, girth, stirrups and bridle."""
    leather, lit, dark = tone(LEATHER), tone(LEATHER_LIT), tone(LEATHER_DARK)
    barrel = lambda z, a, r=0.3: (math.sin(a) * r, 1.24 + math.cos(a) * (r + 0.05), z)
    # Blanket: striped wool, over the back.
    zs, angles = np.linspace(-0.47, 0.2, 9), np.linspace(-1.75, 1.75, 21)
    color = np.ones((9, 21, 3)) * 0.95
    b.drape([[barrel(z, a) for a in angles] for z in zs], 0.014, color, "shingles", "cloth", 0.0)
    for z0, z1 in ((-0.445, -0.405), (0.135, 0.175)):
        b.drape([[barrel(z, a) for a in np.linspace(-1.74, 1.74, 21)] for z in (z0, z1)], 0.0165, np.ones(3) * 0.95, "siding", "cloth", 0.0)
    # Skirts and fenders of the saddle, then the girth.
    b.drape([[barrel(z, a) for a in np.linspace(-1.12 + 0.3 * abs(t - 0.5), 1.12 - 0.3 * abs(t - 0.5), 17)] for t, z in zip(np.linspace(0, 1, 7), np.linspace(-0.41, 0.12, 7))], 0.026, leather, "flat", "leather", 0.45)
    for s in (-1, 1):
        b.drape([[barrel(z + 0.03 * t, s * (0.55 + 1.05 * t)) for t in np.linspace(0, 1, 7)] for z in np.linspace(-0.3, -0.1, 4)], 0.034, lit, "flat", "leather", 0.45)
    b.drape([[barrel(z, a) for a in np.linspace(1.5, math.tau - 1.5, 23)] for z in (-0.36, -0.3)], 0.012, dark, "flat", "leather", 0.3)
    # Seat: pommel with its horn in front, a dip, the cantle behind.
    seat = Part("saddle")
    seat.loft([
        ring(1.565, 0.115, 0.13, (0.05, 0.075), 2.2, FWD), ring(1.57, 0.085, 0.155, (0.06, 0.09), 2.2, FWD), ring(1.55, 0.03, 0.16, (0.06, 0.055), 2.3, FWD), ring(1.545, -0.06, 0.15, (0.06, 0.035), 2.3, FWD),
        ring(1.55, -0.16, 0.14, (0.06, 0.035), 2.3, FWD), ring(1.565, -0.23, 0.13, (0.07, 0.055), 2.2, FWD), ring(1.575, -0.29, 0.12, (0.07, 0.085), 2.1, FWD), ring(1.57, -0.34, 0.09, (0.06, 0.055), 2.1, FWD),
    ], lambda i, j: LEATHER_LIT if i in (2, 3, 4) else LEATHER, "flat", 14, half=True, angle=70)
    seat.lathe((0, 1.68, -0.295), [(0.022, -0.05), (0.016, 0.0), (0.017, 0.035), (0.032, 0.045), (0.032, 0.058), (0.0, 0.064)], LEATHER_DARK, "flat", 10, rot=(0.25, 0, 0), jitter=0)
    b.add(seat, "back", "leather", 0.5)
    roll = Part("roll")  # a bedroll behind the cantle
    roll.tube([(-0.2, 1.575, 0.175), (-0.1, 1.612, 0.178), (0.0, 1.625, 0.18), (0.1, 1.612, 0.178), (0.2, 1.575, 0.175)], 0.056, WOOL, "flat", 10, jitter=0)
    b.add(roll, "back", "cloth", 0.0)
    ties = Part("ties")
    for s in (-1, 1):
        ties.tube([(s * 0.11 + 0.0, 1.608 + math.sin(a) * 0.0595, 0.178 + math.cos(a) * 0.0595) for a in np.linspace(0, math.tau, 13)[:-1]], 0.008, LEATHER_DARK, "flat", 5, closed=True, jitter=0)
    b.add(ties, "back", "leather", 0.3)
    for side, s in (("r", 1), ("l", -1)):
        # A stirrup hangs from its leather: the bone swings with the foot in it. Its tread is at y 0.92.
        x = s * 0.318
        st = Part("stirrup")
        st.strip([(s * 0.268, 1.44, -0.2), (s * 0.306, 1.3, -0.2), (x, 1.18, -0.2), (x, 1.065, -0.2)], 0.05, 0.012, LEATHER, "flat", (0, 0, 1), smooth=True)
        st.tube([(x + 0.0, 1.07, -0.2), (x - 0.045, 1.045, -0.2), (x - 0.062, 0.98, -0.2), (x - 0.056, 0.925, -0.2)], 0.0085, STEEL, "flat", 6, jitter=0)
        st.tube([(x + 0.0, 1.07, -0.2), (x + 0.045, 1.045, -0.2), (x + 0.062, 0.98, -0.2), (x + 0.056, 0.925, -0.2)], 0.0085, STEEL, "flat", 6, jitter=0)
        st.box((x, 0.92, -0.2), (0.12, 0.014, 0.062), LEATHER_DARK, "flat", 0.004, jitter=0)
        b.add(st, f"stirrup.{side}", "leather", 0.5)
    # Bridle: crown behind the ears, cheekpieces, browband, noseband, the bit's rings.
    b.within(head, ht)
    k = SCALE
    loop = lambda y0, z0, y1, z1, r, n=18: [((math.sin(a) * r), (y0 + y1) / 2 + math.cos(a) * (y0 - y1) / 2, (z0 + z1) / 2 + math.cos(a) * (z0 - z1) / 2) for a in np.linspace(0, math.tau, n + 1)[:-1]]
    def band(pts, wide, axis, closed=True):
        a = np.array(axis) * wide / 2
        b.drape([[tuple(np.array(p) + a) for p in pts], [tuple(np.array(p) - a) for p in pts]], 0.006, dark, "flat", "leather", 0.45, "head", closed)
    band(loop(0.09 * k, -0.29 * k, -0.07 * k, -0.25 * k, 0.08), 0.022, (0, 0.12, 1))
    for s in (-1, 1):
        band([(s * 0.085, 0.125 * k, 0.02 * k), (s * 0.1, 0.07 * k, -0.03 * k), (s * 0.095, 0.0, -0.1 * k), (s * 0.08, -0.03 * k, -0.24 * k), (s * 0.06, -0.045 * k, -0.375 * k)], 0.016, (0, 0.75, -0.5), False)
        band([(s * 0.098, 0.08 * k, -0.02 * k), (s * 0.06, 0.13 * k, -0.045 * k), (0.0, 0.135 * k, -0.05 * k)], 0.018, (0, 0.2, 1), False)
        ring_ = Part("bit")
        c = b.onto([np.array(b.frame @ Vector((s * 0.06, -0.05 * k, -0.385 * k)))], 0.009)[0]
        c = b.frame.inverted() @ Vector(c)
        ring_.tube([(c.x, c.y + math.sin(a) * 0.024, c.z + math.cos(a) * 0.024) for a in np.linspace(0, math.tau, 13)[:-1]], 0.0045, STEEL, "flat", 5, closed=True, jitter=0)
        b.add(ring_, "head", "metal", 0.9)
        print("BIT", s, tuple(round(v, 3) for v in c))
    b.within()


if __name__ == "__main__":
    bundle("characters/horse", horse())
