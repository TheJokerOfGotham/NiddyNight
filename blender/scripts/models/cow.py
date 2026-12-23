"""
The dairy cow, one skin on the pivots of client/src/world/CowView.ts (JOINTS and LEGS there must match).
Tint slots, so that one body makes every coat:
    fabric coat   bark the head   hay tuft of the tail, poll   soil nose   grass muzzle   tile blaze   concrete socks
The patches of a coat are drawn by the game (CowView.blots).
"""
import math, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import numpy as np
from mathutils import Matrix, Vector
from niddy import SURFACES, bundle
from figure import FWD, Part, grey, ring
from flesh import Flesh, blend, ease, tone, two_bones

HOOF, HOOF_LIT, HORN, HORN_TIP = 0x2b2422, 0x4b4039, 0xcbbd9f, 0x5c4d40
PINK, TEAT, EAR_PINK, DARK = 0xc98f86, 0xb8776f, 0xb98078, 0x2a1d1c
SLOT = {s: i for i, s in enumerate(SURFACES)}

# Proportions measured from side and front photographs of Holsteins: as long as 1.1 times its height, the belly at
# 40% of it, the head 37% of it long and nearly half as wide between the eyes, carried above the back.
# Legs: hip (x, y, z), ankle (y, z), upper, lower, which way the middle joint points.
FORE = dict(hip=(0.185, 0.80, -0.45), ankle=(0.11, -0.45), upper=0.417, lower=0.273, way=-1, slack=0.012)
HIND = dict(hip=(0.185, 0.86, 0.55), ankle=(0.11, 0.72), upper=0.42, lower=0.40, way=1)
NECK, NECK_TILT, HEAD, HEAD_TILT = (0, 1.14, -0.55), 0.62, 0.36, -1.34


def joints(leg):
    knee, ankle = two_bones(leg["hip"][1:], leg["ankle"], leg["upper"], leg["lower"], leg["way"], leg.get("slack", 0.03))
    x = leg["hip"][0]
    return leg["hip"], (x, *knee), (x, *ankle)


def spot(at, tilt, p):
    return tuple(Matrix.Translation(at) @ Matrix.Rotation(tilt, 4, "X") @ Vector(p))


def cow():
    fh, fk, fa = joints(FORE)
    hh, hk, ha = joints(HIND)
    print("KNEE", fk, "HOCK", hk)
    head, ht = spot(NECK, NECK_TILT, (0, 0, -HEAD)), NECK_TILT + HEAD_TILT
    pivots = {"body": (0, 0, 0), "ribs": (0, 1.02, -0.1), "udder": (0, 0.74, 0.46), "neck": NECK, "head": head, "jaw": spot(head, ht, (0, -0.07, -0.1)),
              "tail": (0, 1.37, 0.85), "tail2": (0, 1.07, 0.87), "tail3": (0, 0.79, 0.87)}
    for side, s in (("r", 1), ("l", -1)):
        f = lambda p: (p[0] * s, p[1], p[2])
        pivots[f"ear.{side}"] = spot(head, ht, (s * 0.112, 0.07, -0.03))
        pivots[f"fore.{side}"], pivots[f"foreshin.{side}"], pivots[f"forefoot.{side}"] = f(fh), f(fk), f(fa)
        pivots[f"hind.{side}"], pivots[f"hindshin.{side}"], pivots[f"hindfoot.{side}"] = f(hh), f(hk), f(ha)
    b = Flesh("cow", pivots, soft=0.028)
    b.softness.update(neck=0.05, body=0.045, ribs=0.09)

    # Trunk: a deep box hung from a straight back, square at the hips, the brisket low between the forelegs.
    b.ell("ribs", (0, 1.0, -0.18), (0.31, 0.39, 0.42), 0.1)
    b.ell("ribs", (0, 0.94, 0.12), (0.345, 0.375, 0.42), 0.12)
    b.ell("body", (0, 1.02, -0.46), (0.235, 0.36, 0.24), 0.12)
    b.ell("body", (0, 0.78, -0.55), (0.125, 0.17, 0.15), 0.12)
    b.ell("body", (0, 1.14, 0.42), (0.25, 0.26, 0.33), 0.12)
    b.ell("body", (0, 1.12, 0.62), (0.225, 0.27, 0.22), 0.1)
    b.path("body", [((0, 1.33, -0.45), 0.065), ((0, 1.335, 0.0), 0.065), ((0, 1.345, 0.45), 0.07), ((0, 1.345, 0.72), 0.06), ((0, 1.35, 0.84), 0.036)], 0.13)
    b.ell("body", (0.2, 1.285, 0.42), (0.06, 0.062, 0.075), 0.09, pair=True)      # hip bones
    b.ell("body", (0.095, 1.25, 0.8), (0.05, 0.065, 0.05), 0.08, pair=True)       # pin bones
    b.ell("body", (0.34, 1.22, 0.22), (0.05, 0.09, 0.1), 0.12, pair=True, dent=True)   # the hollow before the hips
    b.ell("body", (0.165, 1.08, -0.47), (0.085, 0.28, 0.14), 0.08, (-0.15, 0, 0), pair=True)  # shoulder blade
    # Neck: rising from the withers, the throat sweeping down into the dewlap.
    b.within(NECK, NECK_TILT)
    b.cone("neck", (0, -0.02, 0.1), (0, -0.015, -0.32), 0.21, 0.13, 0.1, 0.7)
    b.cone("neck", (0, 0.11, 0.12), (0, 0.09, -0.33), 0.065, 0.062, 0.09)
    b.within()
    b.ell("neck", (0, 0.92, -0.62), (0.035, 0.17, 0.12), 0.09, (0.45, 0, 0))
    # Head: a broad flat forehead, eyes out at its corners, deep jaws, a long straight nose and a square wet muzzle.
    b.within(head, ht)
    b.ell("head", (0, 0.015, -0.06), (0.12, 0.12, 0.12), 0.05)
    b.ell("head", (0, 0.065, -0.14), (0.118, 0.052, 0.15), 0.04, (0.08, 0, 0))
    b.ell("head", (0, 0.112, 0.0), (0.09, 0.045, 0.05), 0.04)
    b.ell("head", (0.06, -0.06, -0.1), (0.05, 0.095, 0.115), 0.05, (-0.2, 0, 0), pair=True)
    b.cone("head", (0, 0.0, -0.2), (0, 0.0, -0.4), 0.098, 0.074, 0.05)
    b.cone("head", (0, 0.055, -0.2), (0, 0.036, -0.42), 0.044, 0.04, 0.045, 1.4)
    b.ell("head", (0, -0.004, -0.43), (0.09, 0.064, 0.056), 0.03)
    b.ell("head", (0.044, 0.018, -0.455), (0.042, 0.038, 0.036), 0.025, pair=True)
    b.ell("head", (0, 0.004, -0.47), (0.045, 0.036, 0.028), 0.02)
    b.ell("head", (0.054, 0.026, -0.494), (0.023, 0.017, 0.022), 0.01, (0, 0.5, 0.6), pair=True, dent=True)
    b.ell("head", (0.1, 0.084, -0.17), (0.026, 0.013, 0.05), 0.025, (0.05, 0, 0), pair=True)    # brow
    b.ell("head", (0.106, 0.02, -0.18), (0.022, 0.014, 0.04), 0.025, pair=True)                     # lower lid
    b.ell("head", (0.132, 0.05, -0.175), (0.022, 0.0215, 0.032), 0.018, pair=True, dent=True)
    b.ell("head", (0.098, -0.035, -0.29), (0.02, 0.035, 0.08), 0.04, pair=True, dent=True)
    b.within()
    # Udder: full, high between the legs; teats where the milker's hands go (client/src/player/milkPose.ts).
    b.ell("udder", (0, 0.69, 0.47), (0.2, 0.17, 0.215), 0.07)
    b.ell("udder", (0.088, 0.605, 0.405), (0.09, 0.09, 0.09), 0.05, pair=True)
    b.ell("udder", (0.088, 0.605, 0.58), (0.09, 0.09, 0.09), 0.05, pair=True)
    for z in (0.415, 0.585):
        b.path("udder", [((0.13, 0.54, z), 0.028), ((0.14, 0.46, z), 0.018), ((0.142, 0.425, z), 0.0165)], 0.025, pair=True)
    # Forelegs: forearm, a broad knee, a stout cannon with its tendon, fetlock.
    x = fh[0]
    b.cone("fore.r", (x - 0.02, 0.9, -0.46), (x, 0.44, -0.45), 0.108, 0.06, 0.07, pair=True)
    b.ell("fore.r", (x + 0.005, 0.74, -0.47), (0.076, 0.15, 0.1), 0.05, pair=True)
    b.ell("foreshin.r", (x, fk[1] + 0.005, fk[2] - 0.002), (0.062, 0.07, 0.06), 0.03, pair=True)
    b.cone("foreshin.r", (x, fk[1] - 0.03, fk[2]), (x, fa[1] + 0.02, fa[2]), 0.05, 0.043, 0.03, pair=True)
    b.cone("foreshin.r", (x, fk[1] - 0.04, fk[2] + 0.036), (x, fa[1] + 0.02, fa[2] + 0.028), 0.022, 0.022, 0.02, pair=True)
    b.ell("foreshin.r", (x, fa[1] + 0.012, fa[2] + 0.004), (0.054, 0.045, 0.056), 0.03, pair=True)
    b.cone("forefoot.r", (x, fa[1] - 0.005, fa[2] - 0.005), (x, 0.06, fa[2] - 0.028), 0.047, 0.05, 0.025, 1.1, pair=True)
    # Hind legs: a heavy thigh, the point of the hock standing out behind.
    x = hh[0]
    b.ell("hind.r", (x - 0.01, 0.98, 0.6), (0.11, 0.28, 0.19), 0.1, (0.15, 0, 0), pair=True)
    b.ell("hind.r", (x - 0.03, 0.88, 0.72), (0.08, 0.22, 0.085), 0.08, (-0.08, 0, 0), pair=True)
    b.cone("hind.r", (x + 0.005, 0.82, 0.56), (x, hk[1] + 0.05, hk[2] - 0.03), 0.112, 0.056, 0.07, pair=True)
    b.cone("hind.r", (x, 0.76, 0.75), (x, hk[1] + 0.07, hk[2] + 0.024), 0.042, 0.024, 0.05, pair=True)     # the tendon to the hock
    b.ell("hindshin.r", (x, hk[1] + 0.002, hk[2] - 0.006), (0.052, 0.07, 0.06), 0.03, pair=True)
    b.ell("hindshin.r", (x, hk[1] + 0.048, hk[2] + 0.034), (0.026, 0.038, 0.028), 0.03, pair=True)
    b.cone("hindshin.r", (x, hk[1] - 0.03, hk[2] - 0.004), (x, ha[1] + 0.02, ha[2]), 0.05, 0.044, 0.03, pair=True)
    b.cone("hindshin.r", (x, hk[1] - 0.02, hk[2] + 0.036), (x, ha[1] + 0.02, ha[2] + 0.03), 0.022, 0.022, 0.02, pair=True)
    b.ell("hindshin.r", (x, ha[1] + 0.012, ha[2] + 0.004), (0.054, 0.045, 0.057), 0.03, pair=True)
    b.cone("hindfoot.r", (x, ha[1] - 0.005, ha[2] - 0.005), (x, 0.06, ha[2] - 0.028), 0.047, 0.05, 0.025, 1.1, pair=True)

    b.surface("jaw")
    b.within(head, ht)
    b.cone("jaw", (0, -0.088, -0.12), (0, -0.056, -0.38), 0.06, 0.046, 0.03, 1.15)
    b.ell("jaw", (0, -0.055, -0.415), (0.066, 0.03, 0.045), 0.03)
    b.within()
    b.surface("tail")
    b.path("tail", [((0, 1.35, 0.8), 0.038), ((0, 1.34, 0.855), 0.034), ((0, 1.21, 0.875), 0.026), ((0, 1.07, 0.87), 0.021)], 0.02)
    b.cone("tail2", (0, 1.07, 0.87), (0, 0.78, 0.87), 0.021, 0.018, 0.02)
    b.path("tail3", [((0, 0.78, 0.87), 0.018), ((0, 0.68, 0.87), 0.028), ((0, 0.56, 0.87), 0.042), ((0, 0.45, 0.872), 0.03), ((0, 0.385, 0.875), 0.006)], 0.02)
    for n, (dx, dz) in enumerate(((0.018, 0.01), (-0.016, 0.014), (0.004, -0.02))):
        b.path("tail3", [((dx * 0.6, 0.66, 0.87 + dz * 0.6), 0.014), ((dx, 0.54, 0.87 + dz), 0.021), ((dx * 1.3, 0.41 + 0.02 * n, 0.87 + dz * 1.3), 0.005)], 0.008)

    # Ears: leaf-shaped shells, open to the front, hanging a little.
    for side, s in (("r", 1), ("l", -1)):
        ear = Part("ear")
        rows = []
        for t, wide, deep in ((-0.1, 0.018, 0.016), (0.08, 0.026, 0.02), (0.3, 0.054, 0.024), (0.55, 0.062, 0.02), (0.8, 0.044, 0.012), (0.95, 0.014, 0.005), (1.0, 0.003, 0.002)):
            rows.append(ring(0, 0, wide, deep, 2.0))
            rows[-1]["c"].y = t * 0.215
        ear.loft(rows, lambda i, j: EAR_PINK if j in (0, 9) and 1 <= i < 5 else grey(0.92), lambda i, j: "flat" if j in (0, 9) and 1 <= i < 5 else "bark", 10, half=True)
        px, py, pz = pivots[f"ear.{side}"]
        out = Part("ear")
        out.merge(ear, (px, py, pz), (0, s * 0.3, -s * 1.66))
        out.faces = [(vs, ns, cs, sf, ao, fn) for vs, ns, cs, sf, ao, fn in out.faces]
        b.add(out, f"ear.{side}", "fur")
        b.within(head, ht)
        horn = Part("horn")
        horn.tube([(s * 0.06, 0.118, 0.0), (s * 0.125, 0.14, 0.012), (s * 0.172, 0.18, 0.045), (s * 0.182, 0.214, 0.082), (s * 0.172, 0.243, 0.112), (s * 0.158, 0.264, 0.132)], [0.029, 0.027, 0.023, 0.017, 0.01, 0.003],
                  lambda v: HORN_TIP if v.y > 0.222 else HORN, segments=9, jitter=0)
        b.add(horn, "head", "flat", 0.45)
        eye = Part("eye")
        eye.lathe((0, 0, 0), [(0.0, 0.0245), (0.0135, 0.0205), (0.0215, 0.0105), (0.0245, 0.0)][::-1], 0x120b08, "flat", 12, jitter=0, caps=False)
        ball = Part("eye")
        ball.merge(eye, (s * 0.1095, 0.05, -0.182), (0, s * 0.25, -s * 1.5))
        b.add(ball, "head", "flat", 1.0)
        b.within()
        for bone, a in (("forefoot", fa), ("hindfoot", ha)):
            hoof = Part("hoof")
            for c in (-1, 1):  # cloven
                hoof.loft([ring(0.0, a[2] - 0.038, 0.0365, (0.08, 0.058), 2.5, x=s * a[0] + c * 0.038), ring(0.035, a[2] - 0.03, 0.034, (0.068, 0.058), 2.4, x=s * a[0] + c * 0.0345), ring(0.082, a[2] - 0.018, 0.028, (0.05, 0.05), 2.3, x=s * a[0] + c * 0.028)],
                          lambda i, j: HOOF if i == 0 else HOOF_LIT, "flat", 9, half=True, angle=45)
                hoof.blob((s * a[0] + c * 0.026, 0.108, a[2] + 0.055), (0.024, 0.032, 0.022), HOOF, "flat", 1, 0, smooth=True, jitter=0)
            b.add(hoof, f"{bone}.{side}", "leather", 0.3)

    white, pink, dark, teat = np.ones(3), tone(PINK), tone(DARK), tone(TEAT)
    inv = np.array((Matrix.Translation(head) @ Matrix.Rotation(ht, 4, "X")).inverted())

    def paint(p, n, body):
        count = len(p)
        c = np.ones((count, 3)) * 0.97
        slot = np.full(count, SLOT["fabric"])
        pattern = np.full(count, SURFACES.index("fur"))
        gloss = np.full(count, 0.1)
        x, y, z = np.abs(p[:, 0]), p[:, 1], p[:, 2]
        if body == "tail":
            hair = y < 0.74
            slot[hair], pattern[hair] = SLOT["hay"], SURFACES.index("hair")
            return c, slot, pattern, gloss
        h = p @ inv[:3, :3].T + inv[:3, 3]  # in the head's own space
        hx, hy, hz = np.abs(h[:, 0]), h[:, 1], h[:, 2]
        face = (hz < 0.02) & (z < -0.72) & (y > 0.95) if body == "" else np.full(count, True)
        slot[face] = SLOT["bark"]
        # Darker below.
        c *= (0.8 + 0.2 * ease(-0.75, 0.1, n[:, 1]))[:, None]
        # A broad blaze from the poll down the nose, a pale muzzle, a bare wet nose.
        blaze = face & (n @ inv[:3, :3].T[:, 1] > 0.2) & (hx < 0.05 + 0.03 * ease(-0.2, -0.02, hz) + 0.02 * ease(-0.24, -0.36, hz)) & (body == "") & ((hy < 0.15) | (hz < 0.03) & (p[:, 2] < head[2] - 0.0))
        slot[blaze] = SLOT["tile"]
        pale = face & (hz < -0.33 - 0.5 * np.clip(hy + 0.02, -0.06, 0.06))
        slot[pale] = SLOT["grass"]
        nose = face & (body == "") & (hz < -0.452) & (hy > -0.035)
        slot[nose], pattern[nose], gloss[nose] = SLOT["soil"], SURFACES.index("skin"), 0.75
        if body == "":
            on = lambda at, r: np.exp(-(((hx - at[0]) / r[0]) ** 2 + ((hy - at[1]) / r[1]) ** 2 + ((hz - at[2]) / r[2]) ** 2)) * face
            c = blend(c, np.ones(3) * 0.1, on((0.055, 0.026, -0.484), (0.021, 0.015, 0.024)) * 1.7)
            c = blend(c, np.ones(3) * 0.18, on((0.112, 0.05, -0.176), (0.022, 0.024, 0.034)) * 1.2)
            c = blend(c, np.ones(3) * 0.45, face * ease(-0.034, -0.05, hy) * ease(-0.3, -0.36, hz))
            bag = (y < 0.74 - 0.5 * np.maximum(0, np.abs(z - 0.48) - 0.18)) & (np.abs(z - 0.48) < 0.25) & (x < 0.2)
            bag &= b.weights(p)[1][:, udder_at()] > 0.5
            c[bag] = pink * 0.92 * (0.86 + 0.14 * ease(-1, 0.4, n[bag, 1]))[:, None]
            c = np.where((bag & (y < 0.52))[:, None], teat, c)
            slot[bag], pattern[bag], gloss[bag] = SLOT["flat"], SURFACES.index("skin"), 0.25
            sock = (y < 0.36) & ~bag
            slot[sock] = SLOT["concrete"]
        return c, slot, pattern, gloss

    def udder_at():
        return list(dict.fromkeys(s[0] for s in b.bodies[""] if not s[4])).index("udder")

    def dense(p):
        # The head and the lower legs are looked at closely, the flanks are smooth.
        return np.clip(0.85 * ease(0.03, -0.06, p @ inv[2, :3] + inv[2, 3]) * (p[:, 1] > 0.95) * (p[:, 2] < -0.7) + 0.45 * ease(0.62, 0.45, p[:, 1]) + 0.3 * ease(1.28, 1.36, p[:, 1]), 0, 0.95)

    return b.build({"": 9500, "@medium": 4600, "@low": 2300}, paint, voxel=0.011, dense=dense, ao=0.45, share={"jaw": 0.05, "tail": 0.07})


def hay():
    """What is left of the hay in front of it: a loose heap about its own middle."""
    heap = Part("cow.hay")
    heap.blob((0, -0.005, 0), (0.6, 0.14, 0.28), 0xa08c46, "hay", 2, 0.1, jitter=0, smooth=True)
    rng = heap.rng
    for _ in range(46):
        a, r = rng.uniform(0, math.tau), rng.uniform(0.1, 1) ** 0.5
        at = (math.cos(a) * 0.29 * r, 0.068 * math.sqrt(max(0, 1 - r * r)) + 0.004, math.sin(a) * 0.135 * r)
        heap.box(at, (rng.uniform(0.1, 0.2), 0.005, 0.006), rng.choice((0xc4ae62, 0xb09a4e, 0x8f7c3d)), "hay", 0, (0, rng.uniform(0, 3.1), rng.uniform(-0.35, 0.35)), jitter=0)
    heap.shaded = True
    return heap


if __name__ == "__main__":
    bundle("characters/cow", cow() + [hay()])
