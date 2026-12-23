"""Fittings of the farm's buildings, placed by client/src/world/architecture.ts and only drawn: ventilators, hay
hoists and chimney pots, lamp fittings, gutters, shutters, ivy, repairs and what people nail to a barn. Each stands
within a hand's breadth of its wall or over head height, because nothing here collides.

Lamp fittings have their origin in the middle of the glowing cube they hold and leave its sides open. What hangs on
a wall has its origin on the wall's face and sticks out to -Z.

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


# ---- lamps --------------------------------------------------------------------------------------------

ENAMEL, CREAM, DARK_IRON = 0x34423c, 0xb9b2a4, 0x2f2c2a
# The light hangs 0.4 under the dish: any paler and its inside glares, which only High turns into a haze (bloom).
SOOTED = 0x2a2520


def frame(m, w, y, z, t, d, color, surface="metal", bevel=0.004):
    """A level square ring of bars, w wide outside."""
    for s in (-1, 1):
        m.box((0, y, z + s * (d / 2 - t / 2)), (w, t, t), color, surface, bevel=bevel)
        m.box((s * (w / 2 - t / 2), y, z), (t, t, d - 2 * t), color, surface, bevel=bevel)


def lamp_shade():
    """Enamelled dish over a bulb of 0.3 x 0.25 x 0.3: the rim ends where the bulb begins to show."""
    m = Model("lamp-shade", seed=11)
    outer = [(0.4, 0.085), (0.39, 0.115), (0.24, 0.2), (0.1, 0.245), (0.075, 0.33), (0.03, 0.35)]
    m.lathe((0, 0, 0), outer, ENAMEL, "metal", segments=14, caps=False)
    m.lathe((0, 0, 0), [(0.03, 0.225), (0.1, 0.225), (0.23, 0.18), (0.37, 0.105), (0.4, 0.085)], SOOTED, "flat", segments=14, caps=False, fix_normals=False)  # listed downwards: its faces look at the bulb
    m.cyl((0, 0.36, 0), 0.035, 0.06, IRON, "metal", segments=8)
    return m


def lamp_lantern():
    """Yard lantern round a flame of 0.16 x 0.24 x 0.16: a hipped cap, four posts, an open foot."""
    m = Model("lamp-lantern", seed=12)
    frame(m, 0.25, -0.14, 0, 0.03, 0.25, DARK_IRON)
    for sx in (-1, 1):
        for sz in (-1, 1):
            m.box((sx * 0.11, 0, sz * 0.11), (0.022, 0.26, 0.022), DARK_IRON, "metal", bevel=0)
    s = math.sqrt(2) / 2
    m.lathe((0, 0.125, 0), [(0.36 * s, 0), (0.36 * s, 0.022), (0.1 * s, 0.075), (0.1 * s, 0.1), (0.13 * s, 0.105), (0.03, 0.13)], DARK_IRON, "metal", segments=4, rot=(0, math.pi / 4, 0), smooth=False)
    return m


def lamp_bracket():
    """Wall iron for a lantern 0.42 off the wall: a plate and a scroll up to the arm the map already has."""
    m = Model("lamp-bracket", seed=13)
    m.box((0, 0.09, 0.405), (0.12, 0.5, 0.03), DARK_IRON, "metal", bevel=0.008)
    m.tube([(0, -0.08, 0.4), (0, -0.05, 0.3), (0, 0.05, 0.22), (0, 0.16, 0.16), (0, 0.205, 0.1)], 0.016, DARK_IRON, "metal", segments=5)
    for y in (-0.1, 0.28):
        m.cyl((0, y, 0.386), 0.02, 0.02, IRON, "metal", segments=6, rot=(math.pi / 2, 0, 0))
    return m


def porch_lantern():
    """Box lantern on the wall round a flame of 0.2 x 0.25 x 0.12, 2 cm off the wall (z = 0.08)."""
    m = Model("lamp-porch", seed=14)
    m.box((0, 0.02, 0.073), (0.3, 0.4, 0.014), DARK_IRON, "metal", bevel=0.004)
    for sx in (-1, 1):
        m.box((sx * 0.122, -0.005, -0.075), (0.02, 0.25, 0.02), DARK_IRON, "metal", bevel=0)
    m.box((0, -0.143, -0.082), (0.28, 0.024, 0.024), DARK_IRON, "metal", bevel=0.004)
    for sx in (-1, 1):
        m.box((sx * 0.127, -0.143, 0.0), (0.024, 0.022, 0.14), DARK_IRON, "metal", bevel=0.004)
    m.box((0, 0.147, -0.012), (0.31, 0.03, 0.185), DARK_IRON, "metal", bevel=0.006)
    m.box((0, 0.185, 0.0), (0.24, 0.05, 0.14), DARK_IRON, "metal", bevel=0.0, taper=0.45)
    return m


def lamp_cage():
    """Ceiling fitting with a wire basket for a bulb of about 0.2 a side; the plate is 0.2 over the bulb's middle."""
    m = Model("lamp-cage", seed=15)
    m.cyl((0, 0.17, 0), 0.17, 0.06, IRON, "metal", segments=12, bevel=0.012)
    for i in range(4):
        a = math.pi / 2 * i
        c, s = math.cos(a), math.sin(a)
        m.tube([(c * 0.155, 0.145, s * 0.155), (c * 0.165, -0.06, s * 0.165), (c * 0.1, -0.165, s * 0.1), (0, -0.185, 0)], 0.008, IRON, "metal", segments=4)
    ring = [(math.cos(t) * 0.17, -0.03, math.sin(t) * 0.17) for t in (math.tau * i / 12 for i in range(12))]
    m.tube(ring, 0.008, IRON, "metal", segments=4, closed=True)
    return m


def floodlight():
    """Visor and yoke of the yard light (0.5 x 0.35 x 0.3), on the pole 0.3 behind and beside it."""
    m = Model("lamp-flood", seed=16)
    m.box((0, 0.2, -0.05), (0.62, 0.03, 0.5), IRON, "metal", bevel=0.008, rot=(0.12, 0, 0))
    for x in (-0.16, 0, 0.16):
        m.box((x, 0.24, 0.02), (0.025, 0.06, 0.3), IRON, "metal", bevel=0.005)
    for s in (-1, 1):
        m.box((s * 0.285, -0.02, 0.06), (0.03, 0.42, 0.05), IRON, "metal", bevel=0.006)
    m.box((0, -0.235, 0.06), (0.6, 0.03, 0.05), IRON, "metal", bevel=0.006)
    m.tube([(-0.05, -0.24, 0.07), (-0.3, -0.3, 0.28)], 0.028, IRON, "metal", segments=6)
    m.cyl((-0.3, -0.3, 0.3), 0.155, 0.12, IRON, "metal", segments=8)
    return m


ZINC = 0x5e5c58


# ---- on the walls ------------------------------------------------------------------------------------

def nails(m, pts, z, r=0.014):
    for x, y in pts:
        m.cyl((x, y, z), r, 0.012, DARK_IRON, "metal", segments=5, rot=(math.pi / 2, 0, 0))


def shutter(name, lean=0.0, gone=()):
    """Louvred shutter of 0.52 x 1.32, over the plain board the map hangs there. gone: slats that fell out."""
    m = Model(name, seed=17)
    G, IN = 0x36443e, 0x262f2b
    m.box((0, 0, -0.045), (0.46, 1.26, 0.056), IN, "boards", bevel=0)
    for s in (-1, 1):
        m.box((s * 0.225, 0, -0.05), (0.075, 1.32, 0.084), G, "planks", bevel=0.008)
    for y, h in ((0.615, 0.09), (-0.6, 0.12), (0.02, 0.08)):
        m.box((0, y, -0.05), (0.38, h, 0.078), G, "planks", bevel=0)
    for k, (y0, n) in enumerate(((0.105, 6), (-0.495, 6))):
        for i in range(n):
            if k * n + i in gone:
                continue
            m.box((0, y0 + i * 0.08, -0.078), (0.38, 0.072, 0.012), G, "planks", bevel=0, rot=(-0.45, 0, 0), jitter=0.12)
    for y in (0.45, -0.4):
        m.box((0.2, y, -0.096), (0.16, 0.035, 0.01), IRON, "metal", bevel=0)
    if not lean:
        return m
    out = Model(name, seed=17)
    return out.merge(m, rot=(0, 0, lean))


def gutter():
    """Four metres of half-round gutter along X, hung from the eaves board (z = 0) on two irons."""
    m = Model("gutter", seed=18)
    r, n = 0.075, 5
    arc = [math.pi * i / n for i in range(n + 1)]
    outer = [(-0.085 - math.cos(a) * r, -math.sin(a) * r) for a in arc]
    inner = [(-0.085 - math.cos(a) * (r - 0.012), -math.sin(a) * (r - 0.012)) for a in arc]
    L = 2.0
    quads = []
    for prof, flip in ((outer, False), (inner, True)):
        for (z0, y0), (z1, y1) in zip(prof, prof[1:]):
            q = [(-L, y0, z0), (L, y0, z0), (L, y1, z1), (-L, y1, z1)]
            quads.append(q[::-1] if flip else q)
    for i in (0, n):
        (z0, y0), (z1, y1) = outer[i], inner[i]
        q = [(-L, y0, z0), (-L, y1, z1), (L, y1, z1), (L, y0, z0)]
        quads.append(q if i else q[::-1])
    m.cards([[(x, y, z) for x, y, z in q] for q in quads], ZINC, "metal")
    for x in (-1.2, 0.85):
        m.box((x, -0.02, -0.006), (0.04, 0.16, 0.012), IRON, "metal", bevel=0)
        m.tube([(x, -0.08, -0.012), (x, -0.093, -0.085), (x, -0.045, -0.166), (x, 0.02, -0.172)], 0.011, IRON, "metal", segments=4)
    m.box((L - 0.03, -0.043, -0.085), (0.07, 0.1, 0.17), 0x6a5140, "metal", bevel=0.01)  # joint
    return m


def downpipe(name, top, reach):
    """Rainwater pipe down a wall: from the gutter `reach` in front of it at height `top`, a swan neck back to the wall,
    straps, and a shoe. A band has slipped and it leans a little."""
    m = Model(name, seed=19)
    r, z = 0.045, -0.07
    y = top - 0.28 - reach * 0.75  # clear of the eaves board before it turns in
    m.tube([(0, top, -reach), (0, top - 0.3, -reach), (0, y, z), (0, y - 0.1, z)], r, ZINC, "metal", segments=7)
    mid = y * 0.52
    m.tube([(0, y - 0.09, z), (0.012, mid, z - 0.006), (0.0, 0.32, z), (0.0, 0.2, z), (0.0, 0.1, z - 0.1)], r, lambda v: 0x6a4c38 if v.y < 0.5 else ZINC, "metal", segments=7)
    for h in (y - 0.14, mid, 0.42):
        m.box((0.006 if h == mid else 0, h, -0.06), (0.15, 0.045, 0.12), IRON, "metal", bevel=0.006)
    return m


def louvre():
    """Louvred vent for a gable: 0.9 x 1.0, dark behind, one slat slipped."""
    m = Model("louvre", seed=20)
    m.box((0, 0, -0.006), (0.84, 0.94, 0.012), 0x1d1815, "flat", bevel=0)
    for s in (-1, 1):
        m.box((s * 0.43, 0, -0.03), (0.1, 1.06, 0.06), PAINT, "planks", bevel=0.008)
    m.box((0, 0.5, -0.032), (1.04, 0.1, 0.066), PAINT, "planks", bevel=0.008)
    m.box((0, -0.5, -0.036), (1.04, 0.08, 0.08), PAINT, "planks", bevel=0.008)
    for i in range(7):
        slip = 0.13 if i == 2 else 0
        m.box((0, -0.38 + i * 0.125, -0.036), (0.78, 0.115, 0.014), 0x8f8678, "planks", bevel=0, rot=(-0.6, 0, slip), jitter=0.1)
    return m


def star_sign():
    """Barn sign: a faded eight-pointed star on a round board. Layers of wood, so no two share a plane."""
    m = Model("star-sign", seed=21)
    def ngon(r, n, a0=0.0):
        return [(math.cos(a0 + math.tau * i / n) * r, math.sin(a0 + math.tau * i / n) * r) for i in range(n)]
    m.extrude(ngon(0.78, 20), 0.03, 0x5a4a38, "planks", pos=(0, 0, -0.015), bevel=0.006)
    m.extrude(ngon(0.7, 20), 0.012, 0x9c9384, "planks", pos=(0, 0, -0.036))
    for k, (c, r, w, z) in enumerate(((0x3f5468, 0.64, 0.2, -0.045), (0x9a7a3e, 0.52, 0.16, -0.052))):
        for i in range(4):
            a = math.pi / 2 * i + (math.pi / 4 if k else 0)
            q = [(math.cos(a) * r, math.sin(a) * r), (math.cos(a + 0.6) * w, math.sin(a + 0.6) * w), (0, 0), (math.cos(a - 0.6) * w, math.sin(a - 0.6) * w)]
            m.extrude(q, 0.012, c, "planks", pos=(0, 0, z - 0.0006 * i), jitter=0.1)
    m.cyl((0, 0, -0.062), 0.09, 0.012, 0x6e3a30, "planks", segments=10, rot=(math.pi / 2, 0, 0))
    nails(m, ((0.0, 0.73), (0.0, -0.73)), -0.034)
    return m


DIGITS = {"1": "cf", "8": "abcdefg", "9": "abcdfg", "7": "abc"}


def date_board():
    """1897, in slats on a plank, one end dropped."""
    m = Model("date-board", seed=22)
    m.box((0, 0, -0.02), (1.7, 0.52, 0.04), 0x4e3826, "planks", bevel=0.01)
    seg = {"a": (0, 1, 1), "g": (0, 0, 1), "d": (0, -1, 1), "b": (1, 0.5, 0), "c": (1, -0.5, 0), "f": (-1, 0.5, 0), "e": (-1, -0.5, 0)}
    for i, ch in enumerate("1897"):
        x = 0.57 - i * 0.38  # read from the front, where +X is on the left
        for k in ("bc" if ch == "1" else DIGITS[ch]):
            u, v, flat = seg[k]
            size = (0.2, 0.045, 0.014) if flat else (0.045, 0.125, 0.014)
            m.box((x - (u * 0.0775 if ch != "1" else 0), v * 0.17, -0.046), size, CREAM, "planks", bevel=0, jitter=0.1)
    nails(m, ((-0.8, 0.2), (-0.8, -0.2), (0.8, 0.2), (0.8, -0.2)), -0.044)
    out = Model("date-board", seed=22)
    return out.merge(m, rot=(0, 0, -0.035))


def horseshoe():
    m = Model("horseshoe", seed=23)
    pts = [(math.cos(t) * 0.1, math.sin(t) * 0.12, -0.016) for t in (math.radians(a) for a in (120, 160, 200, 235, 270, 305, 340, 380, 420))]
    m.tube(pts, 0.019, 0x5c5a58, "metal", segments=5)
    return m


def wagon_wheel():
    """An old spoked wheel hung up under the eaves, two spokes gone."""
    m = Model("wagon-wheel", seed=24)
    R = 0.62
    rim = [(math.cos(t) * R, math.sin(t) * R, -0.06) for t in (math.tau * i / 16 for i in range(16))]
    m.tube(rim, 0.042, 0x5f4a34, "planks", segments=5, closed=True)
    for i in range(10):
        if i in (3, 4):
            continue
        a = math.tau * i / 10 + 0.1
        c, s = math.cos(a), math.sin(a)
        m.tube([(c * 0.08, s * 0.08, -0.07), (c * (R - 0.02), s * (R - 0.02), -0.06)], [0.026, 0.019], 0x6b543a, "planks", segments=5, jitter=0.1)
    m.cyl((0, 0, -0.08), 0.1, 0.15, 0x4e3826, "planks", segments=10, rot=(math.pi / 2, 0, 0), bevel=0.015)
    m.cyl((0, 0, -0.165), 0.045, 0.03, IRON, "metal", segments=8, rot=(math.pi / 2, 0, 0))
    m.tube([(0.0, R + 0.02, 0), (0.0, R - 0.06, -0.11)], 0.014, IRON, "metal", segments=5)
    return m


def crosscut_saw():
    """A two-man saw on two pegs, too long and too rusty to be of use."""
    m = Model("crosscut-saw", seed=25)
    n, L = 12, 1.5
    top = [(-L / 2 + L * i / n, 0.05 + 0.05 * math.sin(math.pi * i / n)) for i in range(n + 1)]
    teeth = []
    for i in range(n, -1, -1):
        x = -L / 2 + L * i / n
        teeth.append((x, -0.06 - 0.05 * math.sin(math.pi * i / n)))
        if i:
            teeth.append((x - L / n / 2, -0.015 - 0.05 * math.sin(math.pi * (i - 0.5) / n)))
    m.extrude(top + teeth, 0.02, 0x7b5a44, "metal", pos=(0, 0, -0.04))
    for s in (-1, 1):
        m.cyl((s * (L / 2 - 0.02), 0.1, -0.045), 0.024, 0.28, 0x7a5a3a, "planks", segments=7)
        m.cyl((s * 0.42, -0.0, -0.045), 0.016, 0.09, DARK, "planks", segments=6, rot=(math.pi / 2, 0, 0))
    return m


def scythe():
    m = Model("scythe", seed=26)
    m.tube([(-0.62, -0.32, -0.05), (-0.2, -0.16, -0.055), (0.2, 0.08, -0.05), (0.62, 0.2, -0.055)], [0.022, 0.022, 0.021, 0.019], 0x7a5a3a, "planks", segments=6)
    m.tube([(-0.18, -0.15, -0.055), (-0.22, 0.0, -0.075)], 0.017, 0x7a5a3a, "planks", segments=5)
    blade = [(0.6, 0.22), (0.72, 0.18), (0.68, -0.02), (0.55, -0.24), (0.32, -0.42), (0.5, -0.18), (0.6, 0.02)]
    m.extrude(blade, 0.02, 0x6a5f56, "metal", pos=(0, 0, -0.07))
    m.cyl((0.1, 0.055, -0.03), 0.014, 0.06, IRON, "metal", segments=5, rot=(math.pi / 2, 0, 0))
    return m


def repair_boards():
    """A hole in a wall, boarded over with whatever was left. 1.5 x 1.3."""
    m = Model("repair-boards", seed=27)
    m.box((0.02, 0, -0.005), (1.12, 1.04, 0.01), 0x1d1815, "flat", bevel=0)
    rng = m.rng
    x = -0.62
    for i, (w, h, dy, tilt, c) in enumerate(((0.2, 1.26, 0.02, 0.012, 0x6b5842), (0.24, 1.3, -0.03, -0.01, 0x75624c), (0.17, 1.16, 0.05, 0.03, 0x5b4a38), (0.23, 0.62, 0.36, -0.02, 0x7d6a52), (0.2, 1.28, -0.01, 0.008, 0x665440))):
        x += w / 2
        m.box((x, dy, -0.022 - 0.0012 * i), (w - 0.018, h, 0.022), c, "planks", bevel=0.004, rot=(0, 0, tilt), jitter=0.1)
        x += w / 2 + 0.03
    # The short one broke off: its splintered lower half still hangs there.
    m.extrude([(-0.1, -0.2), (0.1, -0.2), (0.1, 0.05), (0.05, 0.12), (0.02, 0.02), (-0.04, 0.09), (-0.1, -0.02)], 0.022, 0x7d6a52, "planks", pos=(0.265, -0.42, -0.024), rot=(0, 0, 0.12))
    m.box((-0.04, 0.4, -0.05), (1.36, 0.13, 0.024), 0x7a664e, "planks", bevel=0.004, rot=(0, 0, 0.035))
    m.box((0.05, -0.36, -0.05), (1.3, 0.12, 0.024), 0x5f4e3c, "planks", bevel=0.004, rot=(0, 0, -0.06))
    nails(m, [(px, 0.4 + px * 0.035) for px in (-0.55, -0.26, 0.5)] + [(px, -0.36 - px * 0.06) for px in (-0.5, 0.1, 0.6)], -0.066)
    return m


def tin_patch():
    """A flattened oil tin and a bit of corrugated sheet nailed over a gap."""
    m = Model("tin-patch", seed=28)
    waves, L, H = 9, 1.1, 0.8
    prof = [(-L / 2 + L * i / (waves * 2), -0.012 - (0.022 if i % 2 else 0.0)) for i in range(waves * 2 + 1)]
    quads = [[(x1, -H / 2, z1), (x0, -H / 2, z0), (x0, H / 2, z0), (x1, H / 2, z1)] for (x0, z0), (x1, z1) in zip(prof, prof[1:])]
    part = Model("tin-patch", seed=28)
    part.cards(quads, lambda v: 0x7b5038 if v.y < 0 else 0x7f7d78, "metal")
    m.merge(part, rot=(0, 0, 0.05))
    m.box((0.36, -0.3, -0.046), (0.56, 0.42, 0.014), 0x5f6a62, "metal", bevel=0.003, rot=(0, 0, -0.09))
    nails(m, ((-0.48, 0.33), (0.0, 0.35), (0.47, 0.37), (-0.46, -0.36)), -0.04)
    nails(m, ((0.13, -0.12), (0.59, -0.17), (0.12, -0.46), (0.57, -0.49)), -0.058)
    return m


def loose_siding():
    """A clapboard that came off at one end, and the dark sheathing where it was."""
    m = Model("loose-siding", seed=29)
    m.box((0, 0, -0.004), (1.7, 0.19, 0.008), 0x2c241d, "planks", bevel=0)
    m.box((-0.06, -0.2, -0.024), (1.66, 0.17, 0.018), 0x877763, "siding", bevel=0.003, rot=(0, 0, 0.24))
    nails(m, ((0.7, 0.0),), -0.036)
    return m


def stovepipe():
    """Stove pipe through a roof: the flashing at the origin sits on the slope."""
    m = Model("stovepipe", seed=30)
    m.lathe((0, 0, 0), [(0.24, -0.12), (0.2, 0.04), (0.105, 0.16)], 0x5a5450, "metal", segments=10, caps=False)
    m.cyl((0.012, 0.52, 0), 0.09, 0.96, RUST, "metal", segments=10, rot=(0, 0, -0.03))
    m.cyl((0.012, 0.5, 0), 0.105, 0.05, IRON, "metal", segments=10, rot=(0, 0, -0.03))
    for i in range(3):
        a = math.tau * i / 3
        m.box((0.026 + math.cos(a) * 0.09, 1.04, math.sin(a) * 0.09), (0.02, 0.14, 0.02), IRON, "metal", bevel=0)
    m.lathe((0.026, 1.09, 0), [(0.2, 0), (0.2, 0.02), (0.03, 0.12)], RUST, "metal", segments=10, rot=(0, 0, -0.05))
    return m


def ivy(name, seed, width, height, leaves, lean=0.0):
    """Ivy flat against a wall, from a woody foot upwards, thinning out at the top. At most 0.1 deep."""
    m = Model(name, seed=seed)
    rng = m.rng
    runs = []
    for k in range(5):
        x = rng.uniform(-0.12, 0.12)
        reach = (k - 2) / 2 * width / 2
        top = height * (1 - 0.32 * abs(k - 2) / 2) * rng.uniform(0.88, 1)
        pts, n = [], 7
        for i in range(n + 1):
            t = i / n
            pts.append((x + (reach + lean * t) * t ** 0.7 + rng.uniform(-0.07, 0.07) * width * (0 < t), top * t, -0.018))
        runs.append(pts)
        m.tube(pts, [0.024 * (1 - 0.7 * i / n) + 0.004 for i in range(n + 1)], 0x40362a, "bark", segments=4)
    tones = (0x2b3a24, 0x33452a, 0x263420, 0x3b4b2f, 0x46502f)
    quads = {c: [] for c in tones}
    for i in range(leaves):
        pts = rng.choice(runs)
        t = rng.random() ** 0.85 * (len(pts) - 1.001)
        a, b = pts[int(t)], pts[int(t) + 1]
        f = t - int(t)
        spread = 0.2 * (1 - 0.45 * t / len(pts))
        x = a[0] + (b[0] - a[0]) * f + rng.gauss(0, spread)
        y = max(0.05, a[1] + (b[1] - a[1]) * f + rng.gauss(0, spread * 0.8))
        s = rng.uniform(0.095, 0.17)
        z = -rng.uniform(0.02, 0.062)
        ang = rng.gauss(-math.pi / 2, 0.7)  # tips hang down
        dx, dy = math.cos(ang), math.sin(ang)
        px, py = -dy, dx
        tilt, roll = rng.uniform(0.0, 0.03), rng.uniform(-0.015, 0.015)
        back, tip, l, r = ((x - dx * s * 0.45, y - dy * s * 0.45, z), (x + dx * s, y + dy * s, z - tilt),
                           (x + px * s * 0.62, y + py * s * 0.62, z + 0.014 + roll), (x - px * s * 0.62, y - py * s * 0.62, z + 0.014 - roll))
        # Folded along the rib; both halves face away from the wall.
        for q in ((back, tip, l), (back, r, tip)):
            u, v = [q[1][j] - q[0][j] for j in range(3)], [q[2][j] - q[0][j] for j in range(3)]
            q = q if u[0] * v[1] - u[1] * v[0] < 0 else (q[0], q[2], q[1])
            quads[tones[i % 5]].append(q)
    for c, q in quads.items():
        m.cards(q, c, "grass", jitter=0.0)
    return m


RUST = 0x6b4128


def on_wall(m):
    """Leaves out what faces the wall, and shades without a floor under it."""
    m.faces = [f for f in m.faces if f[5].z < 0.95]
    m.shade(0.6, ground=False)
    m.shaded = True
    return m


def hung(m):
    m.shade(0.5, ground=False)
    m.shaded = True
    return m


pieces = [m.drop_hidden() for m in (cupola(), hoist(), chimney_pots())]
lamps = [hung(m) for m in (lamp_shade(), lamp_lantern(), lamp_bracket(), porch_lantern(), lamp_cage(), floodlight(), stovepipe())]
walls = [on_wall(m.drop_hidden()) for m in (
    shutter("shutter", gone=(7,)), shutter("shutter-askew", lean=-0.35, gone=(2, 3, 9)),
    downpipe("downpipe-barn", 4.83, 0.58), downpipe("downpipe-stable", 4.33, 0.59), downpipe("downpipe-dairy", 4.72, 0.55),
    louvre(), star_sign(), date_board(), horseshoe(), wagon_wheel(), crosscut_saw(), scythe(), repair_boards(), tin_patch(), loose_siding())]
walls += [on_wall(m) for m in (gutter(), ivy("ivy-tall", 31, 1.5, 5.2, 340, lean=0.25), ivy("ivy-low", 32, 2.6, 2.7, 330))]
models = pieces + lamps + walls
bundle("environment/buildings", models)
if "--" in sys.argv:
    preview(models, sys.argv[sys.argv.index("--") + 1], cols=7, cell=2.2)
