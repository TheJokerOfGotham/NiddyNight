"""
The farm dog, a tricolour beagle: one skin on the pivots of client/src/world/DogView.ts (its joints must match),
modelled standing square with neck and head level. The black of its saddle is drawn by the game (a patch, sharp
at any distance). Tint slots:
    fabric white   hay tan   tile ears and the root of the tail   soil nose and pads   siding collar
"""
import math, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import numpy as np
from niddy import SURFACES, bundle
from figure import Part
from flesh import Flesh, blend, ease, tone, two_bones

SLOT = {s: i for i, s in enumerate(SURFACES)}
FORE = dict(hip=(0.082, 0.45, -0.28), ankle=(0.06, -0.28), upper=0.3, lower=0.095, way=-1, slack=0.01)
HIND = dict(hip=(0.082, 0.45, 0.28), ankle=(0.135, 0.355), upper=0.185, lower=0.19, way=-1)
NECK, HEAD = (0, 0.59, -0.34), np.array((0, 0.785, -0.43))
PAW = 0.036


def dog():
    joints = {}
    for name, leg in (("fore", FORE), ("hind", HIND)):
        knee, ankle = two_bones(leg["hip"][1:], leg["ankle"], leg["upper"], leg["lower"], leg["way"], leg.get("slack", 0.03))
        joints[name] = (leg["hip"], (leg["hip"][0], *knee), (leg["hip"][0], *ankle))
    print("CARPUS", joints["fore"][1:], "STIFLE", joints["hind"][1:])
    at = lambda *p: tuple(HEAD + np.array(p))
    pivots = {"body": (0, 0.46, 0.28), "ribs": (0, 0.55, -0.05), "neck": NECK, "head": tuple(HEAD), "jaw": at(0, -0.04, -0.06),
              "tail": (0, 0.605, 0.42), "tail2": (0, 0.72, 0.478), "tail3": (0, 0.84, 0.488)}
    for side, s in (("r", 1), ("l", -1)):
        pivots[f"ear.{side}"] = at(s * 0.08, 0.055, 0.012)
        for name, js in joints.items():
            for bone, p in zip((name, f"{name}shin", f"{name}foot"), js):
                pivots[f"{bone}.{side}"] = (s * p[0], p[1], p[2])
        a = joints["hind"][2]
        pivots[f"hindpaw.{side}"] = (s * a[0], PAW, a[2] - 0.012)
    b = Flesh("dog", pivots, soft=0.022)
    b.softness.update(neck=0.06, head=0.035, ribs=0.07, tail=0.045, tail2=0.045, tail3=0.045)

    # Trunk: a deep chest, a level back, the belly tucked up a little.
    b.ell("ribs", (0, 0.505, -0.13), (0.125, 0.15, 0.2), 0.05)
    b.ell("body", (0, 0.49, -0.27), (0.108, 0.148, 0.12), 0.06)
    b.ell("body", (0, 0.44, -0.345), (0.06, 0.09, 0.055), 0.05)
    b.ell("ribs", (0, 0.535, 0.09), (0.103, 0.108, 0.19), 0.06)
    b.ell("body", (0, 0.535, 0.27), (0.104, 0.108, 0.145), 0.06)
    b.path("ribs", [((0, 0.622, -0.28), 0.035), ((0, 0.62, -0.05), 0.032), ((0, 0.626, 0.15), 0.034), ((0, 0.612, 0.36), 0.036)], 0.06)
    b.ell("body", (0.085, 0.5, -0.265), (0.05, 0.13, 0.075), 0.05, (-0.2, 0, 0), pair=True)
    # Forelegs: straight and stout, round cat feet.
    hip, knee, ankle = joints["fore"]
    x = hip[0]
    b.cone("fore.r", (x, 0.46, -0.268), (x, knee[1] + 0.03, knee[2]), 0.06, 0.033, 0.045, pair=True)
    b.ell("fore.r", (x - 0.004, 0.375, -0.238), (0.034, 0.055, 0.032), 0.035, pair=True)
    b.ell("foreshin.r", (x, knee[1] + 0.002, knee[2] - 0.002), (0.036, 0.034, 0.035), 0.02, pair=True)
    b.cone("foreshin.r", (x, knee[1] - 0.01, knee[2]), (x, ankle[1] - 0.005, ankle[2]), 0.0325, 0.033, 0.02, pair=True)
    paw = lambda bone, z: (
        b.ell(bone, (x, 0.032, z - 0.02), (0.039, 0.031, 0.048), 0.02, pair=True),
        [b.ell(bone, (x + dx, 0.024 - abs(dx) * 0.05, z - 0.068 + abs(dx) * 0.62), (0.0135, 0.0225, 0.026), 0.008, pair=True) for dx in (-0.031, -0.0115, 0.0115, 0.031)])
    paw("forefoot.r", ankle[2] + 0.004)
    # Hind legs: thigh, stifle in front, hock behind, a short upright shank to the foot.
    hip, knee, ankle = joints["hind"]
    b.ell("hind.r", (x - 0.004, 0.455, 0.285), (0.056, 0.13, 0.105), 0.05, (0.12, 0, 0), pair=True)
    b.cone("hind.r", (x, 0.42, 0.262), (x, knee[1] + 0.012, knee[2] + 0.022), 0.07, 0.05, 0.05, pair=True)
    b.cone("hind.r", (x - 0.006, 0.44, 0.35), (x - 0.002, 0.3, 0.33), 0.045, 0.028, 0.05, pair=True)
    b.ell("hindshin.r", (x, knee[1] + 0.004, knee[2] + 0.008), (0.044, 0.044, 0.04), 0.03, pair=True)
    b.cone("hindshin.r", (x, knee[1] - 0.012, knee[2] + 0.02), (x, ankle[1] + 0.012, ankle[2] - 0.004), 0.046, 0.024, 0.03, pair=True)
    b.ell("hindshin.r", (x, ankle[1] + 0.01, ankle[2] + 0.012), (0.02, 0.026, 0.02), 0.02, pair=True)
    b.cone("hindfoot.r", (x, ankle[1], ankle[2] + 0.001), (x, 0.045, ankle[2] - 0.01), 0.0265, 0.029, 0.02, pair=True)
    paw("hindpaw.r", ankle[2] - 0.006)
    # Neck and head: a domed skull, a clear stop, a square muzzle with hanging lips, big soft eyes.
    b.cone("neck", (0, 0.565, -0.285), (0, 0.765, -0.405), 0.112, 0.083, 0.06)
    b.ell("neck", (0, 0.6, -0.375), (0.05, 0.1, 0.05), 0.05, (0.5, 0, 0))
    ell = lambda p, r, *a, **o: b.ell("head", at(*p), r, *a, **o)
    ell((0, 0.03, 0.0), (0.09, 0.083, 0.11), 0.03)
    ell((0.032, 0.062, -0.062), (0.045, 0.036, 0.046), 0.03, pair=True)
    ell((0.052, -0.022, -0.03), (0.042, 0.05, 0.075), 0.035, pair=True)
    b.cone("head", at(0, -0.004, -0.09), at(0, -0.008, -0.205), 0.057, 0.045, 0.025, 0.96)
    b.cone("head", at(0, 0.022, -0.1), at(0, 0.017, -0.215), 0.03, 0.026, 0.025, 1.1)
    ell((0.027, -0.032, -0.19), (0.03, 0.036, 0.055), 0.02, pair=True)
    ell((0.024, -0.012, -0.228), (0.024, 0.024, 0.02), 0.015, pair=True)
    ell((0.047, 0.062, -0.09), (0.026, 0.011, 0.018), 0.022, (0, 0.35, -0.55), pair=True)
    ell((0.052, 0.03, -0.108), (0.021, 0.0165, 0.018), 0.012, (0, 0.4, 0), pair=True, dent=True)
    b.surface("jaw")
    b.cone("jaw", at(0, -0.046, -0.06), at(0, -0.05, -0.19), 0.034, 0.024, 0.02, 1.25)
    b.ell("jaw", at(0, -0.05, -0.2), (0.026, 0.017, 0.022), 0.015)
    # Ears: long, thin and rounded, folding down beside the cheeks.
    b.surface("ears")
    b.ell("ear.r", at(0.083, 0.048, 0.01), (0.018, 0.026, 0.045), 0.02, (0, 0, 0.45), pair=True)
    b.ell("ear.r", at(0.1, -0.005, 0.006), (0.0115, 0.07, 0.054), 0.025, (0, 0, 0.14), pair=True)
    b.ell("ear.r", at(0.107, -0.082, -0.004), (0.0095, 0.062, 0.05), 0.03, (0, 0, 0.02), pair=True)
    # Tail: carried up like a sabre.
    b.surface("tail")
    b.path("tail", [((0, 0.585, 0.385), 0.036), ((0, 0.63, 0.44), 0.031), ((0, 0.72, 0.478), 0.027)], 0.02)
    b.path("tail2", [((0, 0.72, 0.478), 0.027), ((0, 0.84, 0.488), 0.0245)], 0.02)
    b.path("tail3", [((0, 0.84, 0.488), 0.0245), ((0, 0.93, 0.47), 0.02), ((0, 0.99, 0.44), 0.012), ((0, 1.01, 0.425), 0.005)], 0.02)
    b.surface("")

    for side, s in (("r", 1), ("l", -1)):
        eye = Part("eye")
        eye.lathe((0, 0, 0), [(0.0, 0.0185), (0.0105, 0.0152), (0.0165, 0.008), (0.0185, 0.0)][::-1], lambda v: 0x080605 if v.y > 0.0128 else 0x4a2510, "flat", 12, jitter=0, caps=False)
        ball = Part("eye")
        ball.merge(eye, at(s * 0.0495, 0.0305, -0.1), (-math.pi / 2 + 0.05, 0, -s * 0.42))
        b.add(ball, "head", "flat", 1.0)
    nose = Part("nose")
    nose.blob(at(0, 0.011, -0.243), (0.054, 0.038, 0.034), 0x120f10, "flat", 2, 0, smooth=True, jitter=0)
    b.add(nose, "head", "skin", 1.0)
    tongue = Part("tongue")
    tongue.strip([at(0, -0.034, -0.075), at(0, -0.029, -0.14), at(0, -0.033, -0.205)], 0.04, 0.009, 0xb5575f, taper=[0.9, 1, 0.75])
    b.add(tongue, "jaw", "skin", 0.8)
    # Collar with a brass tag.
    mid, along, over = np.array((0, 0.672, -0.352)), np.array((0, 0.857, -0.515)), np.array((0, 0.515, 0.857))
    loop = [mid + np.array((math.sin(a), 0, 0)) * 0.14 + over * math.cos(a) * 0.14 for a in np.linspace(0, math.tau, 25)[:-1]]
    b.drape([[tuple(p + along * o) for p in loop] for o in (0.014, -0.014)], 0.007, np.ones(3), "siding", "leather", 0.4, "neck", True)
    front = b.onto([mid - over * 0.13], 0.012)[0]
    tag = Part("tag")
    tag.cyl(tuple(np.array(front) + np.array((0, -0.024, 0.001))), 0.018, 0.005, 0xb08d45, "flat", 12, rot=(math.pi / 2 - 0.1, 0, 0), jitter=0)
    b.add(tag, "neck", "metal", 0.9)

    def paint(p, n, body):
        count = len(p)
        c, slot = np.ones((count, 3)), np.full(count, SLOT["fabric"])
        pattern, gloss = np.full(count, SURFACES.index("fur")), np.full(count, 0.22)
        x, y, z = np.abs(p[:, 0]), p[:, 1], p[:, 2]
        tan = np.full(count, False)
        if body == "ears":
            slot[:] = SLOT["tile"]
            return c * (0.82 + 0.18 * ease(-0.2, 0.3, n[:, 1]))[:, None], slot, pattern, gloss
        if body == "tail":
            slot[y < 0.9] = SLOT["hay"]
            slot[y < 0.72] = SLOT["tile"]
            return c, slot, pattern, gloss
        wave = 0.012 * np.sin(z * 31 + 1) + 0.008 * np.sin(z * 57)
        if body == "":
            h = p - HEAD
            hx, hy, hz = np.abs(h[:, 0]), h[:, 1], h[:, 2]
            head = (y > 0.7) & (z < -0.33)
            # Trunk and hips: tan over the back, the shoulder and the thigh; chest, belly, legs white.
            tan = ~head & (y > 0.475 + wave - 0.1 * ease(0.2, 0.3, z) - 0.03 * ease(-0.2, -0.28, z)) & (z > -0.335 + 0.25 * (y - 0.5))
            tan |= ~head & (z > -0.24) & (z < 0.12) & (y > 0.4 + 0.12 * ease(0.02, 0.12, z) + wave * 0.5)  # all of what the saddle covers
            nape = ~head & (y > 0.6) & (z < -0.24)
            tan[nape] = ((p[nape] - mid) @ over > 0.03)
            # A white ring behind the collar.
            ring = (p - mid) @ along
            tan &= ~(nape & (ring < -0.03) & (ring > -0.075))
            tan[head] = ((hx > 0.0135 + 0.016 * ease(-0.05, -0.11, hz) + 0.012 * ease(0.03, 0.09, hz)) & (hz > -0.13 + 0.35 * np.clip(-hy, 0, 0.1)) & (hy > -0.055))[head]
            lids = np.exp(-(((hx - 0.051) / 0.0215) ** 2 + ((hy - 0.0305) / 0.0165) ** 2 + ((hz + 0.103) / 0.024) ** 2)) * head
            c = blend(c, np.ones(3) * 0.16, 1.25 * lids)
            lip = head * np.exp(-((hx / 0.005) ** 2)) * ease(0.0, -0.012, hy) * ease(-0.215, -0.23, hz)
            c = blend(c, np.ones(3) * 0.25, lip)
            pads = (n[:, 1] < -0.75) & (y < 0.012)
            slot[pads], pattern[pads] = SLOT["soil"], SURFACES.index("skin")
        slot[tan] = SLOT["hay"]
        return c * (0.8 + 0.2 * ease(-0.8, 0.1, n[:, 1]))[:, None], slot, pattern, gloss

    dense = lambda p: np.clip(0.8 * (p[:, 1] > 0.7) * (p[:, 2] < -0.38) + 0.5 * ease(0.1, 0.05, p[:, 1]), 0, 0.92)
    return b.build({"": 8000, "@medium": 4000, "@low": 1900}, paint, voxel=0.0065, dense=dense, ao=0.45, reach=0.16, share={"jaw": 0.05, "ears": 0.09, "tail": 0.06})


if __name__ == "__main__":
    bundle("characters/dog", dog())
