"""
The dairy cow, one skin on the pivots of client/src/world/CowView.ts (JOINTS and LEGS there must match).
Tint slots, so that one body makes every coat:
    fabric coat   bark the head   hay tuft of the tail, poll   soil muzzle   tile blaze   concrete socks
The patches of a coat are drawn by the game (CowView.blots).
"""
import math, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import numpy as np
from niddy import SURFACES, bundle
from figure import FWD, Part, grey, ring
from flesh import Flesh, blend, ease, tone, two_bones

HOOF, HOOF_LIT, HORN, HORN_TIP = 0x2b2422, 0x4b4039, 0xcbbd9f, 0x5c4d40
PINK, TEAT, EAR_PINK, DARK = 0xc98f86, 0xb8776f, 0xb98078, 0x2a1d1c
SLOT = {s: i for i, s in enumerate(SURFACES)}

# Legs: hip (x, y, z), ankle (y, z), upper, lower, which way the middle joint points.
FORE = dict(hip=(0.185, 0.80, -0.50), ankle=(0.11, -0.50), upper=0.417, lower=0.273, way=-1, slack=0.012)
HIND = dict(hip=(0.185, 0.86, 0.62), ankle=(0.11, 0.79), upper=0.42, lower=0.40, way=1)


def joints(leg):
    knee, ankle = two_bones(leg["hip"][1:], leg["ankle"], leg["upper"], leg["lower"], leg["way"], leg.get("slack", 0.03))
    x = leg["hip"][0]
    return leg["hip"], (x, *knee), (x, *ankle)


def cow():
    fh, fk, fa = joints(FORE)
    hh, hk, ha = joints(HIND)
    print("KNEE", fk, "HOCK", hk)
    pivots = {"body": (0, 0, 0), "ribs": (0, 1.02, -0.1), "udder": (0, 0.74, 0.5), "neck": (0, 1.14, -0.62), "head": (0, 1.14, -0.88), "jaw": (0, 1.07, -0.98),
              "tail": (0, 1.36, 0.93), "tail2": (0, 1.06, 0.95), "tail3": (0, 0.78, 0.95)}
    for side, s in (("r", 1), ("l", -1)):
        f = lambda p: (p[0] * s, p[1], p[2])
        pivots[f"ear.{side}"] = (s * 0.098, 1.232, -0.885)
        pivots[f"fore.{side}"], pivots[f"foreshin.{side}"], pivots[f"forefoot.{side}"] = f(fh), f(fk), f(fa)
        pivots[f"hind.{side}"], pivots[f"hindshin.{side}"], pivots[f"hindfoot.{side}"] = f(hh), f(hk), f(ha)
    b = Flesh("cow", pivots, soft=0.028)
    b.softness.update(neck=0.05, body=0.045, ribs=0.09)

    # Trunk: a barrel hung from a straight back, wide hips, deep chest.
    b.ell("ribs", (0, 1.03, -0.2), (0.31, 0.355, 0.46), 0.1)
    b.ell("ribs", (0, 0.93, 0.14), (0.345, 0.35, 0.46), 0.12)
    b.ell("body", (0, 1.02, -0.52), (0.235, 0.34, 0.27), 0.12)
    b.ell("body", (0, 0.8, -0.63), (0.12, 0.17, 0.16), 0.12)
    b.ell("body", (0, 1.15, 0.48), (0.235, 0.24, 0.36), 0.12)
    b.ell("body", (0, 1.1, 0.7), (0.205, 0.26, 0.22), 0.12)
    b.path("body", [((0, 1.325, -0.5), 0.06), ((0, 1.335, -0.1), 0.055), ((0, 1.345, 0.45), 0.06), ((0, 1.345, 0.78), 0.055), ((0, 1.345, 0.92), 0.036)], 0.14)
    b.ell("body", (0, 1.3, -0.47), (0.09, 0.11, 0.2), 0.1)                       # withers
    b.ell("body", (0.205, 1.275, 0.47), (0.055, 0.06, 0.075), 0.08, pair=True)    # hip bones
    b.ell("body", (0.085, 1.235, 0.89), (0.045, 0.06, 0.05), 0.07, pair=True)     # pin bones
    b.ell("body", (0.33, 1.23, 0.26), (0.05, 0.1, 0.12), 0.12, pair=True, dent=True)   # the hollow before the hips
    b.ell("body", (0.155, 1.08, -0.52), (0.085, 0.27, 0.14), 0.08, (-0.2, 0, 0), pair=True)  # shoulder blade
    # Neck and dewlap.
    b.cone("neck", (0, 1.12, -0.58), (0, 1.165, -0.9), 0.185, 0.112, 0.1, 0.72)
    b.cone("neck", (0, 1.27, -0.56), (0, 1.245, -0.86), 0.06, 0.05, 0.08)
    b.ell("neck", (0, 0.94, -0.7), (0.035, 0.15, 0.17), 0.09, (0.5, 0, 0))
    # Head: a broad flat forehead, a long face, a wide wet muzzle.
    b.ell("head", (0, 1.175, -0.93), (0.092, 0.1, 0.115), 0.05)
    b.ell("head", (0, 1.225, -0.965), (0.092, 0.05, 0.1), 0.04, (0.1, 0, 0))
    b.ell("head", (0, 1.268, -0.885), (0.066, 0.04, 0.045), 0.04)
    b.cone("head", (0, 1.16, -1.0), (0, 1.13, -1.19), 0.078, 0.06, 0.05)
    b.cone("head", (0, 1.21, -1.0), (0, 1.166, -1.2), 0.036, 0.034, 0.04, 1.3)
    b.ell("head", (0, 1.126, -1.215), (0.076, 0.048, 0.045), 0.035)
    b.ell("head", (0.032, 1.14, -1.232), (0.03, 0.029, 0.03), 0.028, pair=True)
    b.ell("head", (0.066, 1.115, -0.955), (0.034, 0.075, 0.085), 0.04, (0.35, 0, 0), pair=True)
    b.ell("head", (0.094, 1.226, -0.975), (0.022, 0.013, 0.044), 0.022, pair=True)
    b.ell("head", (0.116, 1.192, -0.985), (0.02, 0.0235, 0.03), 0.02, pair=True, dent=True)
    b.ell("head", (0.05, 1.146, -1.258), (0.016, 0.0105, 0.016), 0.012, (0, 0.5, 0.5), pair=True, dent=True)
    b.ell("head", (0.07, 1.115, -1.085), (0.018, 0.035, 0.06), 0.04, pair=True, dent=True)
    # Udder: teats where the milker's hands go (client/src/player/milkPose.ts).
    b.ell("udder", (0, 0.68, 0.5), (0.195, 0.15, 0.2), 0.07)
    b.ell("udder", (0.085, 0.6, 0.42), (0.085, 0.09, 0.085), 0.05, pair=True)
    b.ell("udder", (0.085, 0.6, 0.585), (0.085, 0.09, 0.085), 0.05, pair=True)
    for z in (0.415, 0.585):
        b.path("udder", [((0.13, 0.54, z), 0.026), ((0.14, 0.45, z), 0.0165), ((0.142, 0.405, z), 0.0155)], 0.025, pair=True)
    # Forelegs: forearm, knee, cannon with its tendon, fetlock.
    x = fh[0]
    b.cone("fore.r", (x - 0.02, 0.9, -0.51), (x, 0.44, -0.5), 0.098, 0.05, 0.07, pair=True)
    b.ell("fore.r", (x + 0.005, 0.74, -0.52), (0.066, 0.14, 0.088), 0.05, pair=True)
    b.ell("foreshin.r", (x, fk[1] + 0.005, fk[2] - 0.004), (0.05, 0.062, 0.05), 0.03, pair=True)
    b.cone("foreshin.r", (x, fk[1] - 0.03, fk[2]), (x, fa[1] + 0.02, fa[2]), 0.04, 0.033, 0.03, pair=True)
    b.cone("foreshin.r", (x, fk[1] - 0.04, fk[2] + 0.028), (x, fa[1] + 0.02, fa[2] + 0.022), 0.018, 0.018, 0.02, pair=True)
    b.ell("foreshin.r", (x, fa[1] + 0.008, fa[2] + 0.004), (0.043, 0.038, 0.045), 0.03, pair=True)
    b.cone("forefoot.r", (x, fa[1] - 0.01, fa[2] - 0.005), (x, 0.055, fa[2] - 0.026), 0.038, 0.042, 0.025, 1.1, pair=True)
    # Hind legs: a heavy thigh, a thin gaskin, the point of the hock standing out behind.
    x = hh[0]
    b.ell("hind.r", (x - 0.01, 0.98, 0.66), (0.1, 0.27, 0.19), 0.1, (0.15, 0, 0), pair=True)
    b.ell("hind.r", (x - 0.03, 0.85, 0.79), (0.07, 0.2, 0.085), 0.08, (-0.1, 0, 0), pair=True)
    b.cone("hind.r", (x + 0.005, 0.82, 0.63), (x, hk[1] + 0.05, hk[2] - 0.03), 0.105, 0.046, 0.07, pair=True)
    b.cone("hind.r", (x, 0.74, 0.83), (x, hk[1] + 0.07, hk[2] + 0.022), 0.035, 0.02, 0.05, pair=True)     # the tendon to the hock
    b.ell("hindshin.r", (x, hk[1] + 0.002, hk[2] - 0.006), (0.042, 0.062, 0.052), 0.03, pair=True)
    b.ell("hindshin.r", (x, hk[1] + 0.045, hk[2] + 0.03), (0.022, 0.035, 0.026), 0.03, pair=True)
    b.cone("hindshin.r", (x, hk[1] - 0.03, hk[2] - 0.004), (x, ha[1] + 0.02, ha[2]), 0.041, 0.034, 0.03, pair=True)
    b.cone("hindshin.r", (x, hk[1] - 0.02, hk[2] + 0.03), (x, ha[1] + 0.02, ha[2] + 0.024), 0.018, 0.018, 0.02, pair=True)
    b.ell("hindshin.r", (x, ha[1] + 0.008, ha[2] + 0.004), (0.043, 0.038, 0.046), 0.03, pair=True)
    b.cone("hindfoot.r", (x, ha[1] - 0.01, ha[2] - 0.005), (x, 0.055, ha[2] - 0.026), 0.038, 0.042, 0.025, 1.1, pair=True)

    b.surface("jaw")
    b.cone("jaw", (0, 1.095, -0.94), (0, 1.076, -1.15), 0.05, 0.04, 0.03, 1.25)
    b.ell("jaw", (0, 1.078, -1.19), (0.055, 0.026, 0.042), 0.03)
    b.surface("tail")
    b.path("tail", [((0, 1.345, 0.88), 0.034), ((0, 1.33, 0.935), 0.03), ((0, 1.2, 0.955), 0.022), ((0, 1.06, 0.95), 0.0175)], 0.02)
    b.cone("tail2", (0, 1.06, 0.95), (0, 0.78, 0.95), 0.0175, 0.014, 0.02)
    b.path("tail3", [((0, 0.78, 0.95), 0.014), ((0, 0.68, 0.95), 0.022), ((0, 0.56, 0.95), 0.032), ((0, 0.45, 0.952), 0.022), ((0, 0.385, 0.955), 0.006)], 0.02)
    for n, (dx, dz) in enumerate(((0.018, 0.01), (-0.016, 0.014), (0.004, -0.02))):
        b.path("tail3", [((dx * 0.6, 0.66, 0.95 + dz * 0.6), 0.014), ((dx, 0.54, 0.95 + dz), 0.021), ((dx * 1.3, 0.41 + 0.02 * n, 0.95 + dz * 1.3), 0.005)], 0.008)

    # Ears: leaf-shaped shells, open to the front, hanging a little.
    for side, s in (("r", 1), ("l", -1)):
        ear = Part("ear")
        rows = []
        for t, wide, deep in ((-0.1, 0.018, 0.016), (0.08, 0.026, 0.02), (0.3, 0.045, 0.022), (0.55, 0.052, 0.018), (0.8, 0.036, 0.011), (0.95, 0.014, 0.005), (1.0, 0.003, 0.002)):
            rows.append(ring(0, 0, wide, deep, 2.0))
            rows[-1]["c"].y = t * 0.17
        ear.loft(rows, lambda i, j: EAR_PINK if j in (0, 9) and 1 <= i < 5 else grey(0.92), lambda i, j: "flat" if j in (0, 9) and 1 <= i < 5 else "bark", 10, half=True)
        px, py, pz = pivots[f"ear.{side}"]
        out = Part("ear")
        out.merge(ear, (px, py, pz), (0, s * 0.35, -s * 1.72))
        out.faces = [(vs, ns, cs, sf, ao, fn) for vs, ns, cs, sf, ao, fn in out.faces]
        b.add(out, f"ear.{side}", "fur")
        horn = Part("horn")
        horn.tube([(s * 0.052, 1.27, -0.885), (s * 0.095, 1.292, -0.888), (s * 0.135, 1.318, -0.905), (s * 0.155, 1.355, -0.93), (s * 0.158, 1.39, -0.95)], [0.021, 0.0195, 0.016, 0.011, 0.003],
                  lambda v: HORN_TIP if v.y > 1.36 else HORN, segments=8, jitter=0)
        b.add(horn, "head", "leather", 0.45)
        eye = Part("eye")
        eye.lathe((0, 0, 0), [(0.0, 0.021), (0.0115, 0.0175), (0.0185, 0.009), (0.021, 0.0)][::-1], 0x120b08, "flat", 10, jitter=0, caps=False)
        ball = Part("eye")
        ball.merge(eye, (s * 0.0915, 1.194, -0.986), (0, s * 0.3, -s * 1.5))
        b.add(ball, "head", "flat", 1.0)
        for bone, a in (("forefoot", fa), ("hindfoot", ha)):
            hoof = Part("hoof")
            for c in (-1, 1):  # cloven
                hoof.loft([ring(0.0, a[2] - 0.036, 0.0275, (0.064, 0.046), 2.5, x=s * a[0] + c * 0.03), ring(0.03, a[2] - 0.028, 0.026, (0.055, 0.046), 2.4, x=s * a[0] + c * 0.027), ring(0.068, a[2] - 0.018, 0.022, (0.04, 0.04), 2.3, x=s * a[0] + c * 0.022)],
                          lambda i, j: HOOF if i == 0 else HOOF_LIT, "flat", 9, half=True, angle=45)
                hoof.blob((s * a[0] + c * 0.022, 0.098, a[2] + 0.04), (0.018, 0.026, 0.018), HOOF, "flat", 1, 0, smooth=True, jitter=0)
            b.add(hoof, f"{bone}.{side}", "leather", 0.3)

    white, pink, dark, teat = np.ones(3), tone(PINK), tone(DARK), tone(TEAT)
    base = np.array(pivots["head"])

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
        front = z < -0.72 - 0.35 * np.clip(y - 1.1, -0.3, 0.2)
        slot[front] = SLOT["bark"]
        if body == "jaw":
            slot[:] = SLOT["bark"]
        # Darker below, dust on the legs.
        c *= (0.8 + 0.2 * ease(-0.75, 0.1, n[:, 1]))[:, None]
        # Blaze down the face, a pale ring round the muzzle.
        blaze = (z < -0.93) & (n[:, 1] > 0.35) & (x < 0.03 + 0.03 * ease(-1.05, -0.95, z) + 0.02 * ease(-1.1, -1.18, z)) & (body == "")
        slot[blaze] = SLOT["tile"]
        nose = z < (-1.195 - 0.25 * np.clip(1.15 - y, -0.1, 0.1) if body == "" else -1.18)
        slot[nose], pattern[nose], gloss[nose] = SLOT["soil"], SURFACES.index("skin"), 0.75
        if body == "":
            hole = np.exp(-(((x - 0.052) / 0.014) ** 2 + ((y - 1.146) / 0.011) ** 2 + ((z + 1.258) / 0.02) ** 2))
            c = blend(c, np.ones(3) * 0.12, hole * 1.3)
            socket = np.exp(-(((x - 0.1) / 0.02) ** 2 + ((y - 1.193) / 0.02) ** 2 + ((z + 0.985) / 0.028) ** 2))
            c = blend(c, np.ones(3) * 0.2, socket * 1.2)
            c = blend(c, np.ones(3) * 0.45, ease(1.108, 1.09, y) * (z < -1.02))
            bag = (y < 0.74 - 0.5 * np.maximum(0, np.abs(z - 0.5) - 0.17)) & (np.abs(z - 0.5) < 0.23) & (x < 0.2) & ~((x > 0.13) & (np.abs(n[:, 0]) < 0.0))
            leg = np.minimum(np.abs(x - 0.185), 1) < 0.0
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
        return np.clip(0.85 * ease(-0.82, -0.95, p[:, 2]) + 0.45 * ease(0.62, 0.45, p[:, 1]) + 0.3 * ease(1.28, 1.36, p[:, 1]), 0, 0.95)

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
