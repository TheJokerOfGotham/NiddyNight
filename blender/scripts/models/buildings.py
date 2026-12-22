"""Hero pieces on the farm's buildings, placed by client/src/world/architecture.ts. All out of reach and
only drawn: the ventilators on the red barns' ridges, the hay hoists over their loft doors, the chimney pots.

    blender -b --factory-startup -P blender/scripts/models/buildings.py [-- preview.png]
"""
import sys, os, math
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
from niddy import Model, bundle, preview

RED, PAINT, DARK, ROOF, IRON, CLAY, ROPE = 0x7e2f26, 0xa49c8e, 0x4e3826, 0x4a3e3a, 0x3b3936, 0x9a5236, 0x8a7648


def cupola():
    """Louvred ventilator astride a ridge along Z. The origin is the ridge."""
    m = Model("cupola", seed=5)
    m.box((0, 0.19, 0), (1.4, 0.94, 1.4), RED, "boards", bevel=0.015)
    m.box((0, 0.68, 0), (1.66, 0.09, 1.66), PAINT, "planks", bevel=0.015)
    m.box((0, 1.12, 0), (1.12, 0.87, 1.12), 0x241d18, "flat", bevel=0)
    for sx in (-1, 1):
        for sz in (-1, 1):
            m.box((sx * 0.6, 1.12, sz * 0.6), (0.17, 0.84, 0.17), PAINT, "planks", bevel=0.015)
    for side in range(4):
        a = side * math.pi / 2
        for i in range(5):
            y = 0.8 + i * 0.16
            m.box((math.sin(a) * 0.6, y, math.cos(a) * 0.6), (1.06, 0.13, 0.03), 0x8f8678, "planks", bevel=0.006, rot=(0, a, 0) if side % 2 else (0.5 * math.cos(a), 0, 0))
    m.box((0, 1.58, 0), (1.62, 0.1, 1.62), PAINT, "planks", bevel=0.015)
    # A flared pyramid roof: two slopes, square, with a ball on top.
    s = math.sqrt(2) / 2
    m.lathe((0, 1.63, 0), [(1.85 * s, 0), (1.05 * s, 0.26), (0.12, 0.86)], ROOF, "metal", segments=4, rot=(0, math.pi / 4, 0), smooth=False)
    m.cyl((0, 2.52, 0), 0.07, 0.1, IRON, "metal", segments=8)
    m.blob((0, 2.62, 0), (0.17, 0.17, 0.17), IRON, "metal", noise=0, smooth=True)
    return m


def hoist():
    """Hay hoist sticking out of a gable towards -Z, with a pulley, a rope and a hook. Origin on the wall under the ridge."""
    m = Model("hoist", seed=6)
    m.box((0, 0, -0.55), (0.17, 0.2, 1.3), DARK, "planks", bevel=0.02)
    m.box((0, 0.14, -0.6), (0.42, 0.05, 1.36), ROOF, "metal", bevel=0.012)
    m.tube([(0, -0.55, 0.0), (0, -0.1, -0.62)], 0.045, DARK, "planks", segments=6)
    m.box((0, -0.55, -0.03), (0.2, 0.28, 0.06), DARK, "planks", bevel=0.012)
    # Pulley: two cheeks, the wheel, its strap.
    m.tube([(0, -0.1, -1.0), (0, -0.2, -1.0)], 0.018, IRON, "metal", segments=6)
    for x in (-0.05, 0.05):
        m.box((x, -0.27, -1.0), (0.022, 0.24, 0.11), IRON, "metal", bevel=0.006)
    m.cyl((0, -0.29, -1.0), 0.09, 0.06, 0x7b4a2e, "metal", segments=12, rot=(0, 0, math.pi / 2), bevel=0.01)
    m.tube([(0, -0.29, -1.09), (0.01, -0.62, -1.09), (0, -0.92, -1.08)], 0.016, ROPE, "fabric", segments=5)
    m.tube([(0, -0.29, -0.91), (0, -0.44, -0.78), (0.02, -0.52, -0.4), (0, -0.4, -0.05)], 0.016, ROPE, "fabric", segments=5)
    hook = [(0, -0.92 - 0.05, -1.08)] + [(0, -1.05 - 0.07 * math.sin(t), -1.08 + 0.07 * math.cos(t)) for t in (0.0, 0.8, 1.6, 2.4, 3.2, 3.9)]
    m.tube(hook, 0.016, IRON, "metal", segments=5)
    return m


def chimney_pots():
    """Two clay pots, one leaning, bedded in mortar on the chimney's cap."""
    m = Model("chimney-pots", seed=7)
    m.box((0, 0.03, 0), (0.95, 0.08, 0.95), 0x5d5a55, "stone", bevel=0.02)
    for x, z, lean, h in ((-0.2, 0.05, 0.05, 1.0), (0.24, -0.08, -0.03, 0.8)):
        m.lathe((x, 0.06, z), [(0.2, 0), (0.17, 0.08), (0.14, 0.42 * h), (0.145, 0.52 * h), (0.185, 0.55 * h), (0.185, 0.62 * h), (0.13, 0.62 * h), (0.12, 0.45 * h)], CLAY, "concrete", segments=12, rot=(0, 0, lean), caps=False)
        m.cyl((x - math.sin(lean) * 0.45 * h, 0.06 + 0.46 * h, z), 0.125, 0.01, 0x1a1614, "flat", segments=12)
    return m


models = [m.drop_hidden() for m in (cupola(), hoist(), chimney_pots())]
bundle("environment/buildings", models)
if "--" in sys.argv:
    preview(models, sys.argv[sys.argv.index("--") + 1])
