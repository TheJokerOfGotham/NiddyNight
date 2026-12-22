"""Trees: three pines and a dead tree for the tree line (instanced by client/src/world/decor.ts), and
the orchard's apple trees, one per trunk height (skins of the shapes in shared/src/map/farm/orchard.ts).

    blender -b --factory-startup -P blender/scripts/models/nature.py [-- preview.png]
"""
import math, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import bmesh
from mathutils import Vector
from niddy import Model, bundle, preview

BARK, BARK_DARK, DEAD, MOSS = 0x4a3626, 0x33261c, 0x463b31, 0x3c4028
NEEDLE_IN, NEEDLE_TIP, NEEDLE_UNDER = 0x16271c, 0x365440, 0x0f1b14
LEAVES = [0x34452a, 0x3d4b2a, 0x2f3f28]
APPLE = 0x7a2a1e


def mix(a, b, t):
    t = min(1, max(0, t))
    return sum(round((a >> s & 255) * (1 - t) + (b >> s & 255) * t) << s for s in (16, 8, 0))


# ---------------------------------------------------------------- pines
def tier(m, centre, y, radius, height, lobes, turn, droop, lean):
    """One layer of boughs: a ragged skirt whose long boughs hang and whose gaps show the layer below."""
    r = m.rng
    cx, cz = centre
    top = Vector((cx, y + height, cz))
    ring = []
    for i in range(lobes * 2):
        a = turn + math.tau * (i + r.uniform(-0.2, 0.2)) / (lobes * 2)
        long = i % 2 == 0
        d = radius * (r.uniform(0.82, 1.0) if long else r.uniform(0.5, 0.64))
        dy = (-droop * r.uniform(0.6, 1.25) if long else height * 0.13) + lean * math.cos(a - turn)
        ring.append((Vector((cx + math.cos(a) * d, y + dy, cz + math.sin(a) * d)), long))
    under = Vector((cx, y + height * 0.3, cz))
    bm = bmesh.new()
    vt, vu = bm.verts.new(top), bm.verts.new(under)
    vr = [bm.verts.new(p) for p, _ in ring]
    for i in range(len(vr)):
        j = (i + 1) % len(vr)
        bm.faces.new((vt, vr[j], vr[i]))
        bm.faces.new((vu, vr[i], vr[j]))
    tone = r.uniform(-0.12, 0.12)

    def colour(p):
        out = math.hypot(p.x - cx, p.z - cz) / radius
        if out < 0.01:
            return NEEDLE_UNDER if p.y < y + height * 0.5 else NEEDLE_IN
        return mix(NEEDLE_IN, NEEDLE_TIP, out * 0.95 + tone)
    m.add(bm, colour, "flat", fix_normals=False, jitter=0.06)


def pine(name, seed, tiers, bend=0.0, top=6.8, snag=False):
    """tiers: (y, radius, height, boughs) from the ground up. Inside the old pine's 1.7 m radius and 6.8 m height."""
    m = Model(name, seed=seed)
    at = lambda y: (bend * math.sin(y * 0.55), bend * 0.6 * (1 - math.cos(y * 0.6)))
    path = [(at(y)[0], y, at(y)[1]) for y in (0, 0.45, 2.6, top - 1.0)]
    m.tube(path, [0.3, 0.19, 0.15, 0.05], lambda p: mix(BARK_DARK, BARK, p.y / 2), "bark", segments=5, smooth=False)
    turn = 0.0
    for y, radius, height, lobes in tiers:
        tier(m, at(y), y, radius, height, lobes, turn, radius * 0.17, radius * 0.07)
        turn += 2.4
    if snag:  # a dead stub under the boughs
        m.tube([(0, 1.0, 0), (0.45, 1.25, 0.15)], [0.05, 0.02], BARK_DARK, "bark", segments=3, smooth=False)
    return m


# ---------------------------------------------------------------- dead tree
def dead_tree():
    m = Model("tree_dead", seed=5)
    tone = lambda p: mix(BARK_DARK, DEAD, 0.25 + p.y / 5)
    m.tube([(0, -0.02, 0), (0.05, 0.5, 0.02), (-0.12, 1.7, 0.08), (0.16, 2.9, -0.06), (0.02, 3.9, -0.2), (0.24, 4.65, -0.12)],
           [0.31, 0.2, 0.17, 0.13, 0.08, 0.015], tone, "bark", segments=5, smooth=False)
    limbs = [
        ([(-0.1, 1.8, 0.08), (-0.75, 2.25, 0.35), (-1.0, 2.95, 0.3), (-1.55, 3.3, 0.55)], [0.09, 0.065, 0.045, 0.012]),
        ([(0.12, 2.6, -0.04), (0.75, 2.85, -0.35), (1.15, 3.5, -0.3), (1.3, 4.1, -0.65)], [0.08, 0.06, 0.04, 0.012]),
        ([(0.14, 3.1, -0.08), (-0.1, 3.5, -0.65), (0.15, 4.0, -1.05)], [0.06, 0.04, 0.012]),
        ([(0.08, 3.4, -0.1), (0.35, 3.75, 0.45), (0.2, 4.4, 0.8)], [0.06, 0.035, 0.012]),
        ([(-0.75, 2.25, 0.35), (-1.3, 2.3, 0.05), (-1.6, 2.6, -0.25)], [0.045, 0.03, 0.01]),
        ([(1.15, 3.5, -0.3), (1.6, 3.65, 0.05)], [0.035, 0.01]),
    ]
    for path, rad in limbs:
        m.tube(path, rad, tone, "bark", segments=3, smooth=False)
    return m


# ---------------------------------------------------------------- apple trees
def crown_radius(y, h):
    """The two crown shapes that collide: a frustum from h + 0.1 and a cone on top."""
    y -= h
    return max(1.6 - 0.7 * (y - 0.1) / 1.6 if y < 1.7 else 0, 1.0 * (2.65 - y) / 1.1 if y > 1.55 else 0)


def clump(m, c, size, h, tone, detail=1, spill=0.14):
    """A craggy, flattened pad of leaves, kept to the crown's collision (give or take a few leaves). Returns its corners."""
    r = m.rng
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=detail, radius=0.5)
    turn = r.uniform(0, 6)
    for v in bm.verts:
        s = r.uniform(0.7, 1.28)
        x, z = v.co.x * math.cos(turn) - v.co.z * math.sin(turn), v.co.x * math.sin(turn) + v.co.z * math.cos(turn)
        p = Vector((c[0] + x * size[0] * s, c[1] + v.co.y * size[1] * r.uniform(0.85, 1.15), c[2] + z * size[0] * s))
        p.y = min(h + 2.64, max(h + 0.1 + r.uniform(0, 0.2), p.y))
        d, most = math.hypot(p.x, p.z), min(1.56, crown_radius(p.y, h) + spill)
        if d > most:
            p.x, p.z = p.x * most / d, p.z * most / d
        v.co = p
    corners = [v.co.copy() for v in bm.verts]
    base = LEAVES[tone % 3]
    m.add(bm, lambda p: mix(0x26341f, mix(mix(base, 0x4c5c33, 0.4), 0x69733f, 0.5 * (p.y - c[1]) / size[1] + 0.12 * (p.y - h)), 0.62 + (p.y - c[1]) / size[1] * 0.75), "flat", jitter=0.12)
    return corners


def apple_tree(name, h, seed):
    m = Model(name, seed=seed)
    r = m.rng
    bark = lambda p: mix(BARK_DARK, mix(BARK, MOSS, 0.5 if p.x + p.z > 0.05 else 0), 0.35 + p.y / 2.4)
    s = r.choice((-1, 1))
    # Gnarled trunk round the straight one that collides: flared foot, a kink, a burl.
    m.tube([(0, 0, 0), (0.02 * s, 0.2, 0.01), (0.07 * s, 0.75, -0.05), (-0.06 * s, 1.25, 0.05), (0.02 * s, h, 0)],
           [0.29, 0.19, 0.15, 0.19, 0.14], bark, "bark", segments=7, smooth=False)
    for i in range(3):  # limbs forking into the crown
        a = math.tau * i / 3 + r.uniform(-0.5, 0.5)
        m.tube([(0, h - 0.45 + 0.1 * i, 0), (math.cos(a) * 0.42, h + 0.05, math.sin(a) * 0.42), (math.cos(a) * 0.95, h + 0.55, math.sin(a) * 0.95)],
               [0.11, 0.08, 0.05], bark, "bark", segments=4, smooth=False)
    # Leaves: a core, wide pads round it at different heights, smaller ones stepping up to an uneven top.
    first = len(m.faces)
    clump(m, (0, h + 1.15, 0), (2.0, 1.7), h, seed, 1)
    outer = []
    n, turn = 7, r.uniform(0, 6)
    for i in range(n):
        a = turn + math.tau * (i + r.uniform(-0.18, 0.18)) / n
        low = i % 2 == 0
        outer += clump(m, (math.cos(a) * 1.02, h + (0.5 if low else 0.92) + r.uniform(-0.05, 0.08), math.sin(a) * 1.02),
                       (r.uniform(1.25, 1.55), r.uniform(0.8, 1.0)), h, i + seed)
    for i in range(4):
        a = turn + 0.5 + math.tau * (i + r.uniform(-0.15, 0.15)) / 4
        clump(m, (math.cos(a) * 0.66, h + 1.55 + 0.13 * (i % 3), math.sin(a) * 0.66), (r.uniform(1.0, 1.25), 0.75), h, i + seed + 1, 1, 0.3)
    top = len(m.faces)
    clump(m, (0.12 * s, h + 2.2, -0.1), (1.15, 0.9), h, seed + 2, 1, 0.32)
    ps = list({id(v): v for f in m.faces[top:] for v in f[0]}.values())
    peak = max(p.y for p in ps)
    for p in ps:  # exactly as tall as the crown that collides
        if p.y > h + 2.2:
            p.y = h + 2.2 + (p.y - h - 2.2) * 0.42 / (peak - h - 2.2)
    # The crown is as wide as the one that collides, whichever way the tree is turned.
    for axis in (0, 2):
        ps = [v for f in m.faces[first:] for v in f[0]]
        lo, hi = min(p[axis] for p in ps), max(p[axis] for p in ps)
        for p in {id(p): p for p in ps + outer}.values():
            p[axis] *= 1.52 / (hi if p[axis] > 0 else -lo)
    for f in m.faces[first:]:  # dappled, like leaves lying different ways
        tone = r.uniform(0.82, 1.2)
        for c in f[2]:
            c *= tone
    # Apples among the lowest leaves at the edge.
    spots = sorted((p for p in outer if math.hypot(p.x, p.z) > 1.0 and p.y < h + 0.75), key=lambda p: math.atan2(p.z, p.x))
    for i in range(7):
        p = spots[int(len(spots) * (i + r.uniform(0.1, 0.8)) / 7)]
        m.lathe((p.x * 0.93, max(h + 0.14, p.y - 0.03), p.z * 0.93), [(0, -0.075), (0.08, 0.01), (0, 0.065)], mix(APPLE, 0x8a6a2a, 0.4 * (i % 3 == 0)), "flat", segments=5, smooth=False)
    return m


models = [
    pine("pine_a", 1, [(1.45, 1.68, 1.75, 6), (2.45, 1.45, 1.6, 6), (3.4, 1.15, 1.5, 5), (4.3, 0.88, 1.35, 5), (5.2, 0.55, 1.6, 4)], bend=0.08),
    pine("pine_b", 2, [(1.75, 1.35, 1.35, 5), (2.75, 1.2, 1.35, 5), (3.7, 0.98, 1.2, 5), (4.55, 0.72, 1.15, 4), (5.35, 0.45, 1.4, 4)], bend=-0.12, snag=True),
    pine("pine_c", 3, [(1.4, 1.65, 1.9, 6), (2.6, 1.25, 1.35, 5), (3.35, 1.3, 1.6, 5), (4.6, 0.75, 1.9, 4)], bend=0.22, top=6.5),
    dead_tree(),
    # The five trunk heights in orchard.ts.
    *(apple_tree(f"apple_tree_{180 + 8 * k}", 1.8 + 0.08 * k, 11 + k) for k in range(5)),
]
# A crown in the open gets light from all round: baked less dark than furniture is.
for m in models:
    if m.name.startswith("apple"):
        m.drop_hidden(ground=True)
    m.shade(0.42 if m.name.startswith("apple") else 0.6)
    m.shaded = True
if "--" in sys.argv:
    preview(models, sys.argv[-1], cols=5, size=(1800, 860), cell=5.6)
bundle("environment/nature", models)
