"""
Farmhouse and barn furniture, the door leaves and the little device meshes (environment/interior).
Each model fills the kit of the same name in shared/src/map/furniture.ts. Run:

    blender -b --factory-startup -P blender/scripts/models/interior.py [-- preview.png]
"""
import math, os, random, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import bmesh
from mathutils import Vector
from mathutils.bvhtree import BVHTree
import niddy
from niddy import bundle, preview

PLANK, PLANK_DARK, OAK, WALNUT = 0x7a5a3a, 0x5a4028, 0x8a6c4a, 0x6a4a30
CREAM, LINEN, DARK, IRON, METAL = 0xd8cfc0, 0xb9b2a4, 0x2a2624, 0x3b3936, 0x6c7378
BRASS, PLUM, BRICK, BLUE, HAY = 0x9a7c3c, 0x5b4a6e, 0x7a3a34, 0x4f6478, 0xc9a245
GREEN, STONE, TWINE, RED = 0x4f6b4a, 0x5d5a55, 0x6b5a3a, 0x7e2f26
TAU = math.tau


# ---------------------------------------------------------------- helpers

class Model(niddy.Model):
    def lathe(self, *args, caps=True, **k):
        # Recalculated normals of an open surface can come out inside-out. A profile that runs up the
        # outside is wound the right way already.
        return super().lathe(*args, caps=caps, **{"fix_normals": caps, **k})


def mix(a, b, t):
    return sum(round((a >> s & 255) * (1 - t) + (b >> s & 255) * t) << s for s in (16, 8, 0))


def cull(m, *tests):
    """Drops faces nobody can see: each test gets (centre, normal)."""
    m.faces = [f for f in m.faces if not any(t(sum(f[0], Vector()) / len(f[0]), f[5]) for t in tests)]
    return m


def drop_hidden(m, ground=True, rays=36):
    """Drops faces buried in other parts: from points spread over each, no ray gets out."""
    rng = random.Random(3)
    dirs = [Vector([rng.gauss(0, 1) for _ in range(3)]).normalized() for _ in range(rays)]
    verts, polys = [], []
    for f in m.faces:
        polys.append(tuple(range(len(verts), len(verts) + len(f[0]))))
        verts += f[0]
    if ground:
        polys.append(tuple(range(len(verts), len(verts) + 4)))
        verts += [Vector((x, -0.002, z)) for x, z in ((-50, -50), (-50, 50), (50, 50), (50, -50))]
    tree = BVHTree.FromPolygons(verts, polys)

    def seen(f):
        mid = sum(f[0], Vector()) / len(f[0])
        for v in [mid] + [v.lerp(mid, t) for t in (0.08, 0.4, 0.7) for v in f[0]]:
            for d in dirs:
                d = d if d.dot(f[5]) > 0 else -d
                if tree.ray_cast(v + f[5] * 0.0005, d, 20)[0] is None:
                    return True
        return False

    m.faces = [f for f in m.faces if seen(f)]
    return m


def on_floor(c, n):
    return n.y < -0.9 and c.y < 0.004


def soft(m, pos, size, r, color, surface="fabric", mids=(0, 0, 0), warp=None, rot=(0, 0, 0), smooth=True, **k):
    """A padded box: rounded edges of radius r, split `mids` times along each axis so `warp`
    (f(Vector) -> Vector, in the box's own space) can make it sag or bulge."""
    h = [s / 2 for s in size]
    r = min(r, *(x * 0.98 for x in h))
    lv = []
    for a in range(3):
        inner = h[a] - r
        lv.append([-h[a], -inner] + [-inner + 2 * inner * (i + 1) / (mids[a] + 1) for i in range(mids[a])] + [inner, h[a]])
    bm, seen = bmesh.new(), {}

    def vert(p):
        key = tuple(round(x, 5) for x in p)
        if key not in seen:
            c = Vector([max(-(h[i] - r), min(h[i] - r, p[i])) for i in range(3)])
            d = Vector(p) - c
            v = c + d.normalized() * r if d.length > 1e-6 else c
            seen[key] = bm.verts.new(warp(v) if warp else v)
        return seen[key]

    for a in range(3):
        b, c = (a + 1) % 3, (a + 2) % 3
        for s in (0, -1):
            for i in range(len(lv[b]) - 1):
                for j in range(len(lv[c]) - 1):
                    q = []
                    for di, dj in ((0, 0), (1, 0), (1, 1), (0, 1)):
                        p = [0, 0, 0]
                        p[a], p[b], p[c] = lv[a][s], lv[b][i + di], lv[c][j + dj]
                        q.append(vert(p))
                    bm.faces.new(q)
    return m.add(bm, color, surface, pos, rot, smooth=smooth, smooth_angle=62, **k)


def loft(m, rings, color, surface="flat", segments=16, pos=(0, 0, 0), rot=(0, 0, 0), **k):
    """Stacked super-ellipses, closed at both ends. Ring: (y, rx, rz[, cz, exponent, tilt]):
    exponent 2 is an ellipse, 4 a rounded rectangle; tilt raises the ring towards +z."""
    bm, prev = bmesh.new(), None
    first = None
    for ring in rings:
        y, rx, rz, cz, e, tilt = (*ring, 0, 2, 0)[:6] if len(ring) == 3 else (*ring, 2, 0)[:6] if len(ring) == 4 else (*ring, 0)[:6]
        vs = []
        for i in range(segments):
            a = TAU * (i + 0.5) / segments
            c, s = math.cos(a), math.sin(a)
            x, z = (math.copysign(abs(t) ** (2 / e), t) for t in (c, s))
            vs.append(bm.verts.new((x * rx, y + tilt * max(0, z) ** 2, cz + z * rz)))
        if prev:
            for i in range(segments):
                j = (i + 1) % segments
                bm.faces.new((prev[i], vs[i], vs[j], prev[j]))
        else:
            first = vs
        prev = vs
    bm.faces.new(first)
    bm.faces.new(prev[::-1])
    return m.add(bm, color, surface, pos, rot, smooth=True, smooth_angle=55, **k)


def turned(m, x, z, y0, y1, r, color, segments=8):
    """A turned wooden leg: foot, swell and a square block at the top."""
    h = y1 - y0
    m.lathe((x, y0, z), [(r * 0.62, 0), (r * 0.95, h * 0.05), (r * 0.6, h * 0.12), (r * 1.05, h * 0.5), (r * 0.65, h * 0.74), (r * 1.1, h * 0.79)], color, "flat", segments, caps=False)
    m.box((x, y0 + h * 0.9, z), (r * 2, h * 0.22, r * 2), color, "flat", bevel=0.006)


def panel(m, x, y, z, w, h, color, side=-1, rail=0.055, depth=0.018, inner=None, surface="flat"):
    """A framed door or drawer front whose back lies on z; side = which way it faces."""
    f = z + side * depth / 2
    for px, py, pw, ph in ((x - w / 2 + rail / 2, y, rail, h), (x + w / 2 - rail / 2, y, rail, h), (x, y + h / 2 - rail / 2, w - rail * 2, rail), (x, y - h / 2 + rail / 2, w - rail * 2, rail)):
        m.box((px, py, f), (pw, ph, depth), color, surface, bevel=0)
    iw, ih = w - rail * 2 - 0.02, h - rail * 2 - 0.02
    m.box((x, y, z + side * depth * 0.1), (iw, ih, depth * 1.1), inner or color, surface, bevel=0.012)


def knob(m, x, y, z, color=BRASS, side=-1, r=0.019):
    m.lathe((x, y, z), [(r * 0.5, 0), (r * 0.5, r * 0.7), (r, r * 1.1), (r * 0.8, r * 1.9), (0, r * 2.1)], color, "metal", 6, rot=(side * math.pi / 2, 0, 0), caps=False)


# ---------------------------------------------------------------- living room

def fireplace():
    m = Model("fireplace")
    r = m.rng
    tones = [0x5d5a55, 0x6a655d, 0x54524f, 0x686058]
    # Hearth slab, back wall of the firebox and its cheeks.
    m.box((0, 0.045, 0.08), (1.8, 0.09, 0.7), 0x504d49, "stone", bevel=0.02)
    m.box((0, 0.42, 0.13), (1.1, 0.75, 0.3), 0x262220, "stone", bevel=0)
    # Two piers of rough blocks.
    for s in (-1, 1):
        y = 0.09
        for i, h in enumerate((0.27, 0.22, 0.26, 0.24)):
            split = i % 2 == 0
            for x, w in (((0.565, 0.21), (0.785, 0.22)) if split else ((0.66, 0.43),)):
                d = 0.56 + r.uniform(0, 0.035)
                m.box((s * x, y + h / 2, 0.385 - d / 2), (w - 0.008, h - 0.008, d), r.choice(tones), "flat", bevel=0.022, jitter=0.1)
            y += h
    # Flat arch of wedge stones over the opening.
    n = 7
    for i in range(n):
        a = (i - (n - 1) / 2) / ((n - 1) / 2)
        w, tall = 0.158, 0.30 + (0.05 if i == n // 2 else 0)
        m.box((a * 0.46, 0.92 - abs(a) * 0.045, 0.11 - (0.02 if i == n // 2 else 0)), (w - 0.006, tall, 0.6), tones[i % 4], "flat", bevel=0.018, rot=(0, 0, -a * 0.24), taper=1.06, jitter=0.1)
    m.box((0, 1.12, 0.12), (1.72, 0.17, 0.56), 0x57534e, "stone", bevel=0.02)
    # Mantel: one thick old beam on two corbels.
    m.box((0, 1.33, 0.09), (1.86, 0.13, 0.58), WALNUT, "bark", bevel=0.022, rot=(0, 0, 0.006), segments=1)
    for s in (-1, 1):
        m.extrude([(0, 0), (0.09, 0), (0.09, -0.05), (0, -0.17)], 0.1, WALNUT, "flat", pos=(s * 0.72, 1.262, -0.16), rot=(0, math.pi / 2, 0), bevel=0.008)
    # Chimney breast: courses of big stones that step in a little as they rise.
    y = 1.395
    for i, h in enumerate((0.3, 0.29, 0.31, 0.3)):
        w = 1.02 - i * 0.012
        cut = 0.5 + (0.13 if i % 2 else -0.13)
        for x0, x1 in ((0, cut), (cut, 1)):
            m.box((-w / 2 + (x0 + x1) / 2 * w, y + h / 2, 0.25 - r.uniform(0, 0.02)), ((x1 - x0) * w - 0.008, h - 0.008, 0.32), r.choice(tones), "flat", bevel=0.022, jitter=0.1)
        y += h
    m.box((0, 2.0, 0.27), (0.96, 1.19, 0.26), 0x3c3936, "flat", bevel=0)
    # Fire basket in front of the embers (which the game draws).
    for s in (-1, 1):
        m.tube([(s * 0.34, 0.09, -0.245), (s * 0.34, 0.36, -0.245), (s * 0.34, 0.41, -0.255)], 0.017, IRON, "metal", 5)
    for y in (0.16, 0.25):
        m.tube([(-0.36, y, -0.24), (0.36, y, -0.24)], 0.012, IRON, "metal", 5)
    m.cyl((0.05, 0.3, -0.243), 0.034, 0.56, 0x4a3524, "bark", 7, rot=(0, 0, math.pi / 2 + 0.05))
    return cull(m, on_floor, lambda c, n: n.z > 0.9 and c.z > 0.36)


def seat_warp(sag, w):
    return lambda v: Vector((v.x, v.y - sag * max(0, 1 - (2 * v.x / w) ** 2) * (1 if v.y > 0 else 0), v.z))


def sofa():
    m = Model("sofa")
    c, light, deep = PLUM, 0x695780, 0x48395a
    for x in (-1.0, 1.0):
        for z in (-0.36, 0.36):
            m.lathe((x, 0, z), [(0.035, 0), (0.055, 0.03), (0.035, 0.08)], PLANK_DARK, "flat", 8, caps=False)
    soft(m, (0, 0.2, 0.02), (2.16, 0.26, 0.84), 0.04, deep)
    # Two seat cushions that have been sat in.
    for s in (-1, 1):
        soft(m, (s * 0.435, 0.41, -0.09), (0.86, 0.2, 0.74), 0.06, light, mids=(2, 0, 1), warp=seat_warp(0.035, 0.86), rot=(0, 0, s * 0.012))
    # Back: a camel-back frame with two plump cushions.
    soft(m, (0, 0.6, 0.35), (2.1, 0.74, 0.2), 0.08, c, mids=(5, 0, 0), warp=lambda v: Vector((v.x, v.y + (0.045 * math.cos(v.x * 2.6) - 0.035 if v.y > 0 else 0), v.z)))
    for s in (-1, 1):
        soft(m, (s * 0.43, 0.69, 0.2), (0.82, 0.42, 0.17), 0.08, light, mids=(1, 1, 0), warp=lambda v: v * (1 if abs(v.x) > 0.3 else 1.04), rot=(-0.14, 0, s * 0.02))
    # Rolled arms.
    for s in (-1, 1):
        soft(m, (s * 0.99, 0.44, -0.01), (0.19, 0.5, 0.86), 0.035, c)
        m.cyl((s * 0.985, 0.7, -0.01), 0.115, 0.9, c, "fabric", 12, bevel=0.025, rot=(math.pi / 2, 0, 0))
        m.cyl((s * 0.985, 0.7, -0.463), 0.05, 0.012, deep, "fabric", 8, bevel=0.005, rot=(math.pi / 2, 0, 0))
    # One brick cushion, and a knitted throw over the arm.
    soft(m, (-0.7, 0.66, -0.03), (0.4, 0.4, 0.13), 0.062, BRICK, mids=(1, 1, 0), warp=lambda v: Vector((v.x, v.y, v.z * (1.25 if abs(v.x) < 0.1 and abs(v.y) < 0.1 else 0.85))), rot=(-0.32, 0.3, 0.1))
    knit(m, [(0.80, 0.46), (0.855, 0.62), (0.87, 0.74), (0.93, 0.823), (1.02, 0.826), (1.1, 0.76), (1.118, 0.62), (1.122, 0.36)], -0.32, 0.12)
    return cull(m, on_floor)


def knit(m, line, z0, z1, colors=(LINEN, 0x8f7f5c)):
    """A striped throw following a cross-section (x, y), from z0 to z1. Seen from outside only."""
    n = 5
    for i in range(n):
        a, b = z0 + (z1 - z0) * i / n, z0 + (z1 - z0) * (i + 1) / n
        bm = bmesh.new()
        rows = [[bm.verts.new((x, y - (0.012 * (i % 2) if k in (0, len(line) - 1) else 0), z)) for z in (a, b)] for k, (x, y) in enumerate(line)]
        for p, q in zip(rows, rows[1:]):
            bm.faces.new((p[0], p[1], q[1], q[0]))
        m.add(bm, colors[i % 2], "fabric", fix_normals=False, smooth=True, smooth_angle=70)


def armchair():
    m = Model("armchair")
    c, light, deep = BRICK, 0x8a463d, 0x5f2d29
    for x in (-0.37, 0.37):
        for z in (-0.37, 0.37):
            m.lathe((x, 0, z), [(0.028, 0), (0.045, 0.03), (0.032, 0.09)], PLANK_DARK, "flat", 7, caps=False)
    soft(m, (0, 0.2, 0.0), (0.86, 0.24, 0.84), 0.04, deep)
    soft(m, (0, 0.41, -0.09), (0.62, 0.2, 0.72), 0.065, light, mids=(2, 0, 1), warp=seat_warp(0.03, 0.62))
    # High back with a rounded crown, leaning a touch, and two wings.
    soft(m, (0, 0.68, 0.34), (0.8, 0.78, 0.19), 0.08, c, mids=(3, 1, 0), warp=lambda v: Vector((v.x, v.y - (0.55 * v.x * v.x if v.y > 0.2 else 0), v.z)), rot=(0.03, 0, 0))
    soft(m, (0, 0.72, 0.235), (0.56, 0.5, 0.1), 0.048, light, mids=(1, 1, 0), rot=(-0.06, 0, 0))
    for x, y in ((-0.17, 0.83), (0, 0.83), (0.17, 0.83), (-0.085, 0.7), (0.085, 0.7)):
        m.cyl((x, y, 0.187), 0.016, 0.02, deep, "flat", 6, rot=(math.pi / 2 - 0.06, 0, 0))
    for s in (-1, 1):
        soft(m, (s * 0.385, 0.76, 0.2), (0.1, 0.42, 0.24), 0.045, c, warp=lambda v: Vector((v.x, v.y, v.z + (0.05 if v.z < 0 and v.y > 0 else 0))))
        soft(m, (s * 0.385, 0.4, -0.02), (0.125, 0.4, 0.84), 0.035, c)
        m.cyl((s * 0.39, 0.6, -0.05), 0.075, 0.78, c, "fabric", 10, bevel=0.02, rot=(math.pi / 2, 0, 0))
    return cull(m, on_floor)


def bookshelf():
    m = Model("bookshelf")
    r = m.rng
    w = WALNUT
    for s in (-1, 1):
        m.box((s * 0.57, 1.0, 0.0), (0.06, 1.96, 0.38), w, "bark", bevel=0.01)
    m.box((0, 0.05, 0.01), (1.1, 0.1, 0.36), PLANK_DARK, "flat", bevel=0.006)
    m.box((0, 1.965, -0.01), (1.27, 0.06, 0.44), w, "flat", bevel=0.014)
    m.box((0, 1.91, -0.01), (1.22, 0.06, 0.41), PLANK_DARK, "flat", bevel=0.012)
    m.box((0, 1.0, 0.18), (1.1, 1.9, 0.03), 0x3c2a1c, "flat", bevel=0)
    ys = [0.11, 0.5, 0.87, 1.22, 1.56]
    tones = [BRICK, PLUM, GREEN, BLUE, 0x8f7f5c, 0x6b3f2c, 0x9a8a6c, 0x4a4238]
    for k, y in enumerate(ys):
        if k:
            m.box((0, y - 0.018, 0.01), (1.09, 0.036, 0.36), w, "flat", bevel=0.006)
        room = (ys + [1.9])[k + 1] - y - 0.07
        x, last = -0.53, None
        while x < 0.47:
            t = r.uniform(0.05, 0.088)
            if r.random() < 0.13 and x < 0.3:  # a short pile lying flat
                yy = y
                for _ in range(r.choice((2, 3))):
                    th, lw = r.uniform(0.04, 0.055), r.uniform(0.2, 0.25)
                    book(m, (x + 0.125, yy + th / 2, -0.02), (lw, th, 0.2), r.choice(tones), 0)
                    yy += th
                x += 0.26
                last = None
                continue
            h = min(room, r.uniform(0.2, 0.29))
            col = r.choice([c for c in tones if c != last])
            last = col
            lean = 0
            if r.random() < 0.16 and x > -0.5:
                lean, x = 0.16, x + 0.03
            book(m, (x + t / 2, y + h / 2, -0.03 - r.uniform(0, 0.03)), (t - 0.004, h, 0.21), col, lean)
            x += t + (0.03 if lean else 0) + (0.09 if r.random() < 0.07 else 0)
    return cull(m, on_floor, lambda c, n: n.z > 0.9 and c.z > 0.17)


def book(m, pos, size, color, lean):
    at = len(m.faces)
    m.box(pos, size, color, "flat", bevel=0, rot=(0, 0, lean), jitter=0.12)
    m.faces[at:] = [f for f in m.faces[at:] if f[5].z < 0.5 and f[5].y > -0.5]
    if size[1] > size[0]:  # a pale band on the spine
        m.cards([[(pos[0] + sx * size[0] / 2 - lean * size[1] * 0.25, pos[1] + size[1] * f, pos[2] - size[2] / 2 - 0.002) for sx, f in ((-1, 0.24), (-1, 0.32), (1, 0.32), (1, 0.24))]], mix(color, CREAM, 0.45))


def floor_lamp():
    m = Model("floor_lamp")
    m.lathe((0, 0, 0), [(0.12, 0), (0.12, 0.018), (0.1, 0.035), (0.045, 0.06), (0.024, 0.12)], IRON, "metal", 12, caps=False)
    m.lathe((0, 0.1, 0), [(0.018, 0), (0.018, 0.5), (0.034, 0.53), (0.034, 0.57), (0.018, 0.6), (0.018, 1.2), (0.036, 1.24), (0.05, 1.29), (0.02, 1.31), (0.02, 1.4)], BRASS, "metal", 8, caps=False)
    m.tube([(0.02, 1.37, 0), (0.075, 1.375, 0), (0.075, 1.25, 0)], 0.006, BRASS, "metal", 4)  # pull chain
    m.lathe((0.075, 1.225, 0), [(0, 0), (0.013, 0.012), (0, 0.03)], BRASS, "metal", 6)
    return m


# ---------------------------------------------------------------- kitchen

def fridge():
    m = Model("fridge")
    body, seam = CREAM, 0x8f887b
    m.box((0, 0.06, 0.02), (0.68, 0.12, 0.6), DARK, "flat", bevel=0.01)
    soft(m, (0, 0.955, 0.055), (0.8, 1.73, 0.58), 0.09, body, "metal", jitter=0.02)
    # Doors, rounder than the body, with a dark seal showing between.
    m.box((0, 0.95, -0.235), (0.72, 1.6, 0.03), seam, "flat", bevel=0.01)
    bulge = lambda v: Vector((v.x, v.y, v.z - (0.03 * (1 - (v.x / 0.38) ** 2) if v.z < 0 else 0)))
    soft(m, (0, 0.72, -0.285), (0.77, 1.12, 0.09), 0.04, body, "metal", mids=(3, 0, 0), warp=bulge, jitter=0.02)
    soft(m, (0, 1.535, -0.285), (0.77, 0.47, 0.09), 0.04, body, "metal", mids=(3, 0, 0), warp=bulge, jitter=0.02)
    for y, h in ((1.12, 0.26), (1.43, 0.16)):  # lever handles
        m.box((0.285, y, -0.385), (0.045, h, 0.03), 0x9aa0a2, "metal", bevel=0.012)
        for s in (-1, 1):
            m.box((0.285, y + s * h * 0.36, -0.355), (0.032, 0.035, 0.05), METAL, "metal", bevel=0.006)
    m.box((-0.16, 1.61, -0.362), (0.24, 0.05, 0.016), BLUE, "metal", bevel=0.006, rot=(0, 0.02, 0.04))  # badge
    for y in (0.24, 1.2, 1.4):
        m.cyl((-0.392, y, -0.285), 0.016, 0.07, METAL, "metal", 6)
    for i in range(3):
        m.box((0, 0.045 + i * 0.03, -0.285), (0.6, 0.012, 0.02), METAL, "metal", bevel=0)
    return cull(m, on_floor)


def stove():
    m = Model("stove")
    k, k2, trim = 0x3f3d3c, 0x4b4947, 0x8b8f90
    for x in (-0.33, 0.33):  # bowed feet
        for z in (-0.25, 0.25):
            m.tube([(x * 1.08, 0.0, z * 1.1), (x * 1.1, 0.035, z * 1.12), (x * 0.95, 0.09, z), (x, 0.17, z)], [0.03, 0.026, 0.03, 0.042], k, "metal", 6)
    m.box((0, 0.5, 0.01), (0.74, 0.7, 0.58), k, "metal", bevel=0.02)
    m.box((0, 0.17, 0.01), (0.79, 0.05, 0.63), k2, "metal", bevel=0.014)
    m.box((0, 0.875, 0), (0.82, 0.05, 0.67), k2, "metal", bevel=0.016)
    # Oven door, fire door with its grate, ash drawer.
    z = -0.28
    m.box((0.13, 0.45, z - 0.012), (0.42, 0.38, 0.035), k2, "metal", bevel=0.016)
    m.box((0.13, 0.45, z - 0.034), (0.28, 0.22, 0.02), k, "metal", bevel=0.012)
    m.box((-0.24, 0.52, z - 0.012), (0.24, 0.24, 0.035), k2, "metal", bevel=0.014)
    for i in range(3):
        m.box((-0.24, 0.46 + i * 0.06, z - 0.032), (0.15, 0.026, 0.01), 0x6e3320, "flat", bevel=0)  # rusty draught slots
    m.box((-0.24, 0.32, z - 0.012), (0.24, 0.1, 0.035), k2, "metal", bevel=0.012)
    knob(m, -0.24, 0.32, z - 0.028, trim)
    m.box((0.13, 0.73, z - 0.012), (0.42, 0.11, 0.035), k2, "metal", bevel=0.012)
    m.box((-0.24, 0.73, z - 0.012), (0.24, 0.11, 0.035), k2, "metal", bevel=0.012)
    knob(m, -0.24, 0.73, z - 0.028, trim)
    knob(m, 0.13, 0.73, z - 0.028, trim)
    m.tube([(-0.02, 0.6, z - 0.02), (-0.02, 0.6, z - 0.065), (0.28, 0.6, z - 0.065), (0.28, 0.6, z - 0.02)], 0.012, trim, "metal", 5, smooth=False)
    # Towel rail along the front, with a cloth on it.
    m.tube([(-0.36, 0.84, z - 0.03), (-0.36, 0.84, z - 0.09), (0.36, 0.84, z - 0.09), (0.36, 0.84, z - 0.03)], 0.013, trim, "metal", 6, smooth=False)
    for i in range(3):
        m.box((0.13 + i * 0.05, 0.75, z - 0.096), (0.05, 0.2, 0.034), LINEN if i % 2 else BRICK, "fabric", bevel=0.008)
    # Hot plates: rings and lids.
    for x, zz, r in ((-0.2, -0.13, 0.125), (0.19, -0.13, 0.125), (-0.2, 0.13, 0.095), (0.19, 0.13, 0.095)):
        m.lathe((x, 0.899, zz), [(r, 0), (r, 0.009), (r * 0.86, 0.012), (r * 0.8, 0.004), (r * 0.3, 0.006), (r * 0.24, 0.014), (0, 0.014)], 0x343231, "metal", 12, caps=False)
    m.box((0, 0.95, 0.29), (0.8, 0.12, 0.05), k2, "metal", bevel=0.012)
    m.box((0, 1.015, 0.26), (0.82, 0.025, 0.13), k2, "metal", bevel=0.008)
    return cull(m, on_floor)


def counter():
    m = Model("counter_300")
    face, inner = 0x7c8576, 0x6c7566  # faded sage paint
    m.box((0, 0.05, 0.03), (2.96, 0.1, 0.5), DARK, "flat", bevel=0)
    m.box((0, 0.5, 0.01), (3.0, 0.8, 0.56), 0x4e5449, "flat", bevel=0.008)
    z = -0.27
    # Bays from the left: double doors, drawers, curtained bay under the drainer, double doors.
    for x0 in (-1.48, 0.62):
        for i in range(2):
            x = x0 + 0.215 + i * 0.43
            panel(m, x, 0.42, z, 0.41, 0.58, face, inner=inner)
            knob(m, x + (0.14 if i == 0 else -0.14), 0.6, z - 0.018)
            m.box((x, 0.81, z - 0.009), (0.41, 0.13, 0.02), face, "flat", bevel=0.007)
            knob(m, x, 0.81, z - 0.018)
    for y, h in ((0.24, 0.24), (0.5, 0.24), (0.755, 0.23)):
        out = 0.05 if y == 0.5 else 0.0
        m.box((-0.36, y, z - 0.012 - out / 2), (0.48, h, 0.03 + out), face, "flat", bevel=0.008)
        for s in (-1, 1):
            knob(m, -0.36 + s * 0.12, y, z - 0.026 - out)
    m.box((1.49, 0.5, z), (0.03, 0.8, 0.03), face, "flat", bevel=0.006)
    # Curtain on a wire, gathered.
    m.box((0.24, 0.42, z + 0.005), (0.7, 0.62, 0.02), 0x2f2b28, "flat", bevel=0)
    bm = bmesh.new()
    n = 18
    pts = [(-0.1 + 0.68 * i / n, z - 0.012 - (0.026 if i % 2 else 0)) for i in range(n + 1)]
    lo = [bm.verts.new((x, 0.125, zz - (0.008 if i % 2 else 0))) for i, (x, zz) in enumerate(pts)]
    hi = [bm.verts.new((x, 0.735, zz * 0.98 - 0.004)) for x, zz in pts]
    for i in range(n):
        bm.faces.new((lo[i], hi[i], hi[i + 1], lo[i + 1]))
    m.add(bm, lambda v: BRICK if int((v.y + 0.02) * 40) % 2 else 0x8a463d, "fabric", fix_normals=False)
    m.tube([(-0.12, 0.735, z - 0.022), (0.6, 0.735, z - 0.022)], 0.012, BRASS, "metal", 5)
    # Enamel sink front, and the slatted drainer that covers the sink.
    soft(m, (0.24, 0.835, -0.16), (0.72, 0.19, 0.38), 0.03, CREAM, "metal", jitter=0.02)
    m.box((-0.8, 0.92, 0), (1.44, 0.045, 0.65), CREAM, "flat", bevel=0.012, jitter=0.02)
    m.box((1.07, 0.92, 0), (0.92, 0.045, 0.65), CREAM, "flat", bevel=0.012, jitter=0.02)
    m.box((0.265, 0.918, 0.29), (0.7, 0.045, 0.07), CREAM, "flat", bevel=0.01)
    for i in range(7):
        m.box((-0.03 + i * 0.09, 0.931, -0.04), (0.076, 0.024, 0.56), OAK if i % 3 else PLANK, "bark", bevel=0.006, jitter=0.1)
    m.box((0, 0.975, 0.305), (3.0, 0.08, 0.025), CREAM, "flat", bevel=0.008)  # upstand
    return cull(m, on_floor, lambda c, n: n.z > 0.9 and c.z > 0.25 and c.y < 0.88)


def table(w, d, h):
    m = Model(f"table_{round(w * 100)}x{round(d * 100)}x{round(h * 100)}")
    r = m.rng
    fine = h < 0.8  # house tables have turned legs; the tall ones are workbenches
    if h == 0.45 and w > 1.2:
        fine = False
    top, legs = (PLANK, WALNUT) if fine else (0x80654a, PLANK_DARK)
    t = 0.05 if fine else 0.06
    n = max(3, round(d / 0.2))
    for i in range(n):
        pw = d / n
        trim = 0 if fine else r.uniform(0, 0.02)
        m.box((r.choice((-1, 1)) * trim / 2, h - t / 2 - (0 if fine else r.uniform(0, 0.003)), -d / 2 + pw * (i + 0.5)), (w - trim, t, pw - 0.004), mix(top, legs, r.uniform(0, 0.25)), "flat", bevel=0.007, jitter=0.07)
    lx, lz = w / 2 - 0.06, d / 2 - 0.06
    apron = 0.07 if h > 0.6 else 0.05
    for s in (-1, 1):
        m.box((0, h - t - apron / 2, s * (lz - 0.005)), (w - 0.16, apron, 0.026), legs, "flat", bevel=0.005)
        m.box((s * (lx - 0.005), h - t - apron / 2, 0), (0.026, apron, d - 0.16), legs, "flat", bevel=0.005)
        for q in (-1, 1):
            if fine:
                turned(m, s * lx, q * lz, 0, h - t, 0.04, legs)
            else:
                m.box((s * lx, (h - t) / 2, q * lz), (0.085, h - t, 0.085), legs, "flat", bevel=0.011, rot=(0, 0, r.uniform(-0.008, 0.008)))
        if not fine:
            m.box((s * lx, 0.16 if h > 0.6 else 0.12, 0), (0.04, 0.07, d - 0.18), legs, "flat", bevel=0.007)
    if fine and h > 0.6:  # a cutlery drawer
        m.box((0, h - t - 0.045, -lz - 0.012), (0.4, 0.075, 0.02), top, "flat", bevel=0.006)
        knob(m, 0, h - t - 0.045, -lz - 0.02, r=0.016)
    if not fine and h > 0.6:  # a vice block and old saw cuts say "workbench"
        m.box((w / 2 - 0.3, h - 0.09, -d / 2 - 0.02), (0.2, 0.15, 0.05), OAK, "bark", bevel=0.01)
        m.cyl((w / 2 - 0.3, h - 0.1, -d / 2 - 0.05), 0.018, 0.05, IRON, "metal", 6, rot=(math.pi / 2, 0, 0))
        m.tube([(w / 2 - 0.36, h - 0.13, -d / 2 - 0.065), (w / 2 - 0.24, h - 0.07, -d / 2 - 0.065)], 0.009, IRON, "metal", 5)
    return cull(m, on_floor)


# ---------------------------------------------------------------- bedrooms

def bed():
    m = Model("bed")
    r = m.rng
    brass = BRASS
    for z, top, y1 in ((-1.0, 1.02, 0.96), (1.03, 0.78, 0.72)):
        for s in (-1, 1):
            m.lathe((s * 0.72, 0, z), [(0.03, 0), (0.038, 0.03), (0.026, 0.06), (0.026, top - 0.05), (0.038, top - 0.03), (0.026, top - 0.01), (0.045, top + 0.03), (0.032, top + 0.066), (0, top + 0.08)], brass, "metal", 8, caps=False)
        arch = 0.17 if z < 0 else 0.05
        m.tube([(-0.72 + 1.44 * i / 8, y1 - 0.02 + arch * math.sin(math.pi * i / 8) ** 0.8, z) for i in range(9)], 0.021, brass, "metal", 6)
        m.tube([(-0.72, 0.42, z), (0.72, 0.42, z)], 0.018, brass, "metal", 6)
        for i in (-2, -1, 0, 1, 2):
            x = i * 0.24
            yt = y1 - 0.02 + arch * math.cos(x / 1.44 * math.pi) ** 0.8
            m.tube([(x, 0.42, z), (x, yt, z)], 0.013, brass, "metal", 5)
            if i % 2 == 0:
                m.lathe((x, (yt + 0.68) / 2 if z < 0 else 0.6, z), [(0, -0.035), (0.03, 0), (0, 0.035)], brass, "metal", 6)
    # Mattress, valance down to the floor boards, the sheet turned over.
    m.box((0, 0.21, 0.01), (1.38, 0.34, 1.94), 0x7d6f60, "fabric", bevel=0.01)
    soft(m, (0, 0.54, 0.015), (1.39, 0.29, 1.93), 0.055, LINEN)
    for s in (-1, 1):  # side rails
        m.box((s * 0.71, 0.36, 0.01), (0.035, 0.09, 1.98), brass, "metal", bevel=0.008)
    # Patchwork quilt: puffed squares over the top and down three sides.
    pal = [BRICK, PLUM, 0xa89c84, BLUE, 0x8f7f4c, GREEN, 0x9a6a58]
    nx, nz = 6, 6
    X = [-0.735 + 1.47 * i / nx for i in range(nx + 1)]
    Z = [-0.32 + 1.33 * i / nz for i in range(nz + 1)]
    ytop = lambda x, z: 0.712 - 0.028 * (abs(x) > 0.7) - 0.028 * (z > 1.0) + 0.012 * math.sin(x * 7 + z * 5)
    top = [[Vector((x, ytop(x, z), z)) for z in Z] for x in X]
    color = lambda i, j: pal[(i * 3 + j * 5 + (i * j) % 3) % len(pal)]

    def patch(a, b, c, d, col, puff):
        n = (b - a).cross(d - a).normalized()
        mid = (a + b + c + d) / 4 + n * puff
        m.cards([(a, b, mid), (b, c, mid), (c, d, mid), (d, a, mid)], col, "fabric", jitter=0.06)
        for f in m.faces[-4:]:
            m.faces[m.faces.index(f)] = (*f[:4], True, f[5])

    for i in range(nx):
        for j in range(nz):
            patch(top[i][j], top[i][j + 1], top[i + 1][j + 1], top[i + 1][j], color(i, j), 0.016)
    hem = lambda k: 0.27 + 0.02 * math.sin(k * 2.1)
    for s, i in ((-1, 0), (1, nx)):
        for j in range(nz):
            a, b = top[i][j], top[i][j + 1]
            for u in range(2):
                p = [a.lerp(Vector((s * 0.765, hem(j), a.z)), (u + e) / 2) for e in (0, 1)]
                q = [b.lerp(Vector((s * 0.765, hem(j + 1), b.z)), (u + e) / 2) for e in (0, 1)]
                quad = (p[0], p[1], q[1], q[0]) if s < 0 else (p[0], q[0], q[1], p[1])
                patch(*quad, color(i + s * (u + 1) + 7, j), 0.014)
    for i in range(nx):
        a, b = top[i][nz], top[i + 1][nz]
        lo = [Vector((v.x, 0.5, 1.018)) for v in (a, b)]
        patch(a, lo[0], lo[1], b, color(i, nz), 0.0)
    soft(m, (0, 0.7, -0.38), (1.475, 0.045, 0.2), 0.02, CREAM, mids=(2, 0, 0), jitter=0.02)
    for s in (-1, 1):  # pillows, one thumped flatter than the other
        soft(m, (s * 0.35, 0.755, -0.7), (0.6, 0.17, 0.4), 0.08, CREAM if s < 0 else LINEN, mids=(1, 0, 1), warp=lambda v: Vector((v.x * (0.94 if abs(v.z) < 0.1 else 1), v.y * (1.12 if abs(v.x) < 0.1 else 0.8), v.z)), rot=(0.16, s * 0.07, s * 0.03))
    return cull(m, on_floor)


def cabinet_feet(m, w, d, color, h=0.09):
    for sx in (-1, 1):
        for sz in (-1, 1):
            m.lathe((sx * (w / 2 - 0.06), 0, sz * (d / 2 - 0.06)), [(0.034, 0), (0.05, h * 0.45), (0.036, h)], color, "flat", 8, caps=False)


def wardrobe():
    m = Model("wardrobe")
    wood, dark, inner = WALNUT, PLANK_DARK, 0x7d5a3c
    cabinet_feet(m, 1.18, 0.56, dark)
    m.box((0, 0.14, 0), (1.2, 0.12, 0.6), dark, "flat", bevel=0.016)
    m.box((0, 1.02, 0.02), (1.12, 1.68, 0.53), wood, "bark", bevel=0.01)
    # Cornice with a low carved crest.
    m.box((0, 1.86, 0), (1.18, 0.05, 0.59), dark, "flat", bevel=0.012)
    m.box((0, 1.915, 0), (1.26, 0.06, 0.64), wood, "flat", bevel=0.02)
    crest = [(-0.6, 0)] + [(-0.6 + 1.2 * i / 10, 0.03 + 0.095 * math.sin(math.pi * i / 10) ** 2) for i in range(11)] + [(0.6, 0)]
    m.extrude(crest, 0.05, wood, "flat", pos=(0, 1.943, -0.25), bevel=0.008)
    m.lathe((0, 1.985, -0.275), [(0.045, 0), (0.04, 0.012), (0, 0.018)], inner, "flat", 8, rot=(-math.pi / 2, 0, 0), caps=False)
    z = -0.245
    for s in (-1, 1):
        x = s * 0.272
        m.box((x, 1.02, z - 0.004), (0.53, 1.6, 0.02), dark, "flat", bevel=0.004)
        panel(m, x, 1.31, z - 0.012, 0.52, 0.98, wood, rail=0.075, depth=0.03, inner=inner)
        panel(m, x, 0.52, z - 0.012, 0.52, 0.56, wood, rail=0.075, depth=0.03, inner=inner)
        for y in (0.42, 1.55):
            m.cyl((s * 0.55, y, z - 0.03), 0.013, 0.09, BRASS, "metal", 6)
        knob(m, s * 0.05, 1.0, z - 0.042, r=0.022)
        # Panelled sides.
        for y, h in ((1.36, 0.82), (0.55, 0.6)):
            m.box((s * 0.563, y, 0.02), (0.02, h, 0.38), inner, "bark", bevel=0.009)
    m.box((0.05, 0.93, z - 0.044), (0.02, 0.05, 0.008), BRASS, "metal", bevel=0.002)
    return cull(m, on_floor, lambda c, n: n.z > 0.9 and c.z > 0.27)


def dresser():
    m = Model("dresser")
    wood, dark, front = 0x74543a, PLANK_DARK, 0x8a6847
    cabinet_feet(m, 1.08, 0.48, dark, 0.1)
    m.box((0, 0.13, 0), (1.08, 0.07, 0.48), dark, "flat", bevel=0.012)
    m.box((0, 0.5, 0), (1.04, 0.72, 0.43), wood, "bark", bevel=0.008)
    for sx in (-1, 1):
        for sz in (-1, 1):
            m.lathe((sx * 0.505, 0.165, sz * 0.205), [(0.03, 0), (0.034, 0.06), (0.024, 0.1), (0.03, 0.35), (0.024, 0.6), (0.034, 0.64), (0.03, 0.7)], dark, "flat", 7, caps=False)
    m.box((0, 0.877, 0), (1.12, 0.045, 0.52), wood, "flat", bevel=0.014)
    # Drawers on both long sides: the map stands one against a wall each way round.
    for side in (-1, 1):
        z = side * 0.215
        for y, h, cols in ((0.27, 0.2, 1), (0.485, 0.19, 1), (0.695, 0.18, 2)):
            out = 0.03 if (cols == 1 and y > 0.4) else 0
            for i in range(cols):
                w = 0.94 / cols - 0.012
                x = (i - (cols - 1) / 2) * 0.94 / cols
                m.box((x, y, z + side * (0.008 + out / 2)), (w, h - 0.014, 0.034 + out), front, "flat", bevel=0.01, rot=(0, 0.02 * side if out else 0, 0))
                for s in ((-1, 1) if cols == 1 else (0,)):
                    knob(m, x + s * 0.27, y, z + side * (0.023 + out), side=side, r=0.021)
    # Linen runner.
    m.box((0, 0.902, 0), (0.5, 0.006, 0.526), LINEN, "fabric", bevel=0)
    for side in (-1, 1):
        m.extrude([(-0.25, 0), (0.25, 0), (0.25, -0.05), (0.125, -0.09), (0, -0.05), (-0.125, -0.09), (-0.25, -0.05)], 0.008, LINEN, "fabric", pos=(0, 0.905, side * 0.265))
    return cull(m, on_floor)


def nightstand():
    m = Model("nightstand")
    wood, dark, front = 0x74543a, PLANK_DARK, 0x8a6847
    for sx in (-1, 1):
        for sz in (-1, 1):
            m.box((sx * 0.185, 0.28, sz * 0.185), (0.045, 0.56, 0.045), dark, "flat", bevel=0.007)
    m.box((0, 0.34, 0.005), (0.36, 0.44, 0.36), wood, "bark", bevel=0.006)
    m.box((0, 0.58, 0), (0.47, 0.04, 0.47), wood, "flat", bevel=0.012)
    m.box((0, 0.475, -0.185), (0.315, 0.13, 0.03), front, "flat", bevel=0.009)
    knob(m, 0, 0.475, -0.2)
    panel(m, 0, 0.265, -0.175, 0.315, 0.27, front, rail=0.05, inner=wood)
    knob(m, 0.115, 0.29, -0.193, r=0.016)
    m.box((0, 0.1, 0), (0.37, 0.05, 0.37), dark, "flat", bevel=0.008)
    return cull(m, on_floor)


# ---------------------------------------------------------------- bathroom

def bathtub():
    m = Model("bathtub")
    enamel, paint = CREAM, 0x5f7480
    e = 2.5
    T = 0.045  # the sloping end is higher
    loft(m, [(0.13, 0.2, 0.58, 0, e), (0.16, 0.28, 0.69, 0, e), (0.3, 0.345, 0.79, 0, e), (0.53, 0.365, 0.815, 0, e, T)], paint, "metal", 20)
    # Rolled rim and the inside, down to grey bath water.
    loft(m, [(0.52, 0.366, 0.816, 0, e, T), (0.545, 0.4, 0.85, 0, e, T), (0.578, 0.41, 0.86, 0, e, T), (0.6, 0.39, 0.84, 0, e, T), (0.59, 0.355, 0.805, 0, e, T), (0.505, 0.33, 0.77, 0, e)], enamel, "flat", 20, jitter=0.02)
    m.cards([[(math.copysign(abs(math.cos(a)) ** 0.8, math.cos(a)) * 0.331, 0.508, -math.copysign(abs(math.sin(a)) ** 0.8, math.sin(a)) * 0.771) for a in (TAU * (i + 0.5) / 20 for i in range(20))]], 0x4c5a5e, "flat")
    # Claw feet.
    for sx in (-1, 1):
        for sz in (-1, 1):
            x, z = sx * 0.25, sz * 0.58
            m.tube([(x * 0.86, 0.24, z * 0.97), (x * 1.16, 0.19, z * 1.05), (x * 1.2, 0.1, z * 1.07), (x * 1.24, 0.045, z * 1.09)], [0.05, 0.05, 0.028, 0.036], BRASS, "metal", 7)
            m.blob((x * 1.26, 0.034, z * 1.095), (0.085, 0.068, 0.085), BRASS, "metal", 1, 0, smooth=True)
    # Taps on the straight end.
    m.box((0, 0.6, -0.8), (0.2, 0.035, 0.06), BRASS, "metal", bevel=0.01)
    m.tube([(0, 0.6, -0.8), (0, 0.645, -0.79), (0, 0.655, -0.73), (0, 0.62, -0.69)], 0.018, BRASS, "metal", 6)
    for s in (-1, 1):
        m.cyl((s * 0.08, 0.64, -0.8), 0.012, 0.05, BRASS, "metal", 6)
        m.box((s * 0.08, 0.662, -0.8), (0.06, 0.016, 0.016), CREAM, "flat", bevel=0.005, rot=(0, 0.5 * s, 0))
    # A board across with a folded towel and a brush.
    m.box((0, 0.614, -0.2), (0.86, 0.024, 0.2), OAK, "bark", bevel=0.008, rot=(0, 0.04, 0))
    soft(m, (0.2, 0.645, -0.2), (0.26, 0.045, 0.17), 0.018, BRICK, rot=(0, 0.1, 0))
    m.box((-0.2, 0.64, -0.2), (0.1, 0.03, 0.06), 0xb7a98c, "flat", bevel=0.01, rot=(0, 0.5, 0))
    return cull(m, on_floor)


def toilet():
    m = Model("toilet")
    e = CREAM
    loft(m, [(0, 0.125, 0.19, 0.03, 3), (0.05, 0.12, 0.185, 0.03, 3), (0.14, 0.095, 0.15, 0.04, 2.6), (0.25, 0.13, 0.19, 0.0, 2.3), (0.34, 0.18, 0.245, -0.02, 2.2), (0.385, 0.19, 0.255, -0.02, 2.2)], e, "flat", 16, jitter=0.02)
    # Wooden seat and lid, shut.
    loft(m, [(0.385, 0.196, 0.26, -0.02, 2.2), (0.408, 0.2, 0.264, -0.02, 2.2)], PLANK_DARK, "flat", 16)
    loft(m, [(0.411, 0.194, 0.258, -0.02, 2.2), (0.43, 0.196, 0.26, -0.02, 2.2), (0.442, 0.17, 0.23, -0.02, 2.2)], PLANK, "flat", 16)
    for s in (-1, 1):
        m.cyl((s * 0.08, 0.42, 0.2), 0.014, 0.05, BRASS, "metal", 6, rot=(0, 0, math.pi / 2))
    m.box((0, 0.36, 0.23), (0.2, 0.14, 0.14), e, "flat", bevel=0.02)
    soft(m, (0, 0.585, 0.25), (0.4, 0.34, 0.17), 0.03, e, "flat", jitter=0.02)
    m.box((0, 0.775, 0.248), (0.44, 0.045, 0.2), e, "flat", bevel=0.014, jitter=0.02)
    m.tube([(-0.13, 0.68, 0.17), (-0.13, 0.68, 0.145), (-0.06, 0.672, 0.14)], 0.011, BRASS, "metal", 5)
    return cull(m, on_floor)


def sink():
    m = Model("sink")
    e = CREAM
    m.lathe((0, 0, 0.05), [(0.15, 0), (0.15, 0.04), (0.11, 0.08), (0.075, 0.2), (0.07, 0.42), (0.1, 0.56), (0.14, 0.62)], e, "flat", 12, caps=False, jitter=0.02)
    # Basin with a shallow bowl.
    x = 4
    loft(m, [(0.58, 0.15, 0.12, 0.03, 3), (0.64, 0.24, 0.18, 0.01, x), (0.7, 0.285, 0.215, 0, x), (0.785, 0.3, 0.225, 0, x), (0.8, 0.285, 0.21, 0, x), (0.798, 0.225, 0.135, -0.035, 3), (0.76, 0.2, 0.115, -0.035, 2.6), (0.72, 0.1, 0.06, -0.035, 2.2)], e, "flat", 20, jitter=0.02)
    m.cyl((0, 0.722, -0.035), 0.022, 0.008, BRASS, "metal", 8)
    m.tube([(0, 0.79, 0.16), (0, 0.85, 0.155), (0, 0.862, 0.1), (0, 0.835, 0.055)], 0.016, BRASS, "metal", 6)
    for s in (-1, 1):
        m.cyl((s * 0.13, 0.815, 0.16), 0.017, 0.04, BRASS, "metal", 6)
        m.box((s * 0.13, 0.842, 0.16), (0.07, 0.018, 0.018), e, "flat", bevel=0.005, rot=(0, 0.4 * s, 0))
    m.box((0.225, 0.81, 0.02), (0.075, 0.025, 0.05), 0x8f9a74, "flat", bevel=0.009, rot=(0, 0.3, 0))  # soap
    return cull(m, on_floor)


# ---------------------------------------------------------------- barn, sheds, cellar

def hay_block():
    m = Model("hay_block")
    r = m.rng
    # A bale is pressed in flakes: six uneven slices held by two twines.
    n, x = 6, -0.9
    for i in range(n):
        w = 1.8 / n
        s = r.uniform(0, 0.03)
        m.box((x + w / 2, 0.5 - s / 4, r.uniform(-0.008, 0.008)), (w + 0.004, 1.0 - s / 2, 1.0 - s), mix(HAY, 0x9c7a34, r.uniform(0, 0.4)), "hay", bevel=0.035, jitter=0.06, wear=1.08)
        x += w
    for s in (-1, 1):
        x = s * 0.42
        for pos, size in (((x, 1.0, 0), (0.03, 0.016, 1.0)), ((x, 0.5, -0.5), (0.03, 1.0, 0.016)), ((x, 0.5, 0.5), (0.03, 1.0, 0.016))):
            m.box(pos, size, TWINE, "flat", bevel=0)
    # Loose straws, three-sided so they need no double-sided material.
    for i in range(16):
        f = r.choice((0, 0, 1, 2, 2, 3))
        a, b = r.uniform(-0.85, 0.85), r.uniform(0.06, 0.94)
        p, d = ((Vector((a, b, -0.49)), Vector((0, 0, -1))), (Vector((a, 0.985, b - 0.5)), Vector((0, 1, 0))), (Vector((a, b, 0.49)), Vector((0, 0, 1))), (Vector((r.choice((-0.88, 0.88)), b, a * 0.5)), None))[f]
        d = d or Vector((math.copysign(1, p.x), 0, 0))
        tip = p + d * r.uniform(0.03, 0.05) + Vector((r.uniform(-0.05, 0.05), r.uniform(-0.09, 0.02), r.uniform(-0.05, 0.05)))
        side = d.orthogonal().normalized() * 0.014
        up = d.cross(side)
        ring = [p + side, p - side * 0.5 + up * 0.87, p - side * 0.5 - up * 0.87]
        m.cards([(ring[k], ring[(k + 1) % 3], tip) for k in range(3)], 0xd8b65c, "flat")
    return cull(m, on_floor, lambda c, n: abs(n.x) > 0.9 and abs(c.x) < 0.88)


def pallet_flat():
    m = Model("pallet_flat")
    r = m.rng
    for i in range(7):
        w = 1.2 / 7
        m.box((-0.6 + w * (i + 0.5), 0.145, r.uniform(-0.008, 0.008)), (w - 0.022, 0.03, 0.99), mix(OAK, PLANK_DARK, r.uniform(0.1, 0.6)), "bark", bevel=0.005, jitter=0.1, rot=(0, r.uniform(-0.01, 0.01), 0))
    for z in (-0.44, 0, 0.44):
        m.box((0, 0.075, z), (1.2, 0.11, 0.1), PLANK_DARK, "flat", bevel=0)
        m.box((0, 0.01, z), (1.2, 0.02, 0.12), PLANK, "flat", bevel=0)
    return cull(m, on_floor)


def shelf(length):
    m = Model(f"shelf_{round(length * 100)}")
    r = m.rng
    # Back of upright boards, so the detail pattern's own gaps don't fight the geometry.
    n = round(length / 0.29)
    for i in range(n):
        w = length / n
        top = 2.0 - r.uniform(0, 0.035)
        m.box((-length / 2 + w * (i + 0.5), top / 2, 0), (w - 0.006, top, 0.07), mix(PLANK_DARK, 0x46321f, r.uniform(0, 0.8)), "bark", bevel=0, jitter=0.08)
    # Shelves with a lip, on ladder-shaped ends.
    for y in (0.4, 1.1, 1.8):
        for z in (0.15, 0.375):
            m.box((0, y, z), (length - 0.05, 0.05, 0.22), mix(PLANK, OAK, r.uniform(0, 0.5)), "flat", bevel=0.007, jitter=0.06)
        m.box((0, y - 0.045, 0.45), (length - 0.05, 0.05, 0.03), PLANK_DARK, "flat", bevel=0)
    spans = [-1, 1] + ([0] if length >= 3 else [])
    for s in spans:
        x = s * length / 2
        for z in ((0.455, 0.06) if s else (0.47,)):
            m.box((x, 1.0, z), (0.075, 2.0 - (0.02 if z > 0.2 else 0), 0.075), PLANK_DARK, "flat", bevel=0.01, rot=(0, 0, r.uniform(-0.004, 0.004)))
        if s:
            for y in (0.33, 1.03, 1.73):
                m.box((x, y, 0.26), (0.045, 0.07, 0.34), PLANK_DARK, "flat", bevel=0)
            m.box((x, 0.72, 0.26), (0.03, 0.06, 0.72), PLANK_DARK, "flat", bevel=0, rot=(0.95 * s, 0, 0))
    # Preserves pushed to the back of the top board: a hand high, far smaller than any prop.
    x = -length / 2 + 0.16
    while x < length / 2 - 0.16:
        if r.random() < 0.42:
            for _ in range(r.choice((2, 3))):
                if x > length / 2 - 0.12:
                    break
                h, rad = r.uniform(0.09, 0.12), r.uniform(0.032, 0.038)
                glass = r.choice((0x6a4a2a, 0x5e6b4c, 0x7a4436))
                m.lathe((x, 1.825, 0.085), [(rad, 0), (rad, h * 0.72), (rad * 0.75, h * 0.84)], glass, "flat", 6, caps=False)
                m.lathe((x, 1.825 + h * 0.82, 0.085), [(rad * 0.95, 0), (rad * 0.85, h * 0.18), (0, h * 0.2)], r.choice((LINEN, BRICK, METAL)), "flat", 6, caps=False)
                x += 0.085
        x += r.uniform(0.12, 0.4)
    return cull(m, on_floor, lambda c, n: n.z < -0.9 and c.z < -0.03)


# ---------------------------------------------------------------- doors (drawn by DoorView)
# Hinge line at x = 0, leaf from x 0..W and y 0..H, 6 cm thick about z = 0. DoorView stretches it to each doorway.

def door_house():
    W, H, D = 1.15, 2.27, 0.06
    m = Model("door_house")
    frame, inner = 0x6f4c30, 0x835d3c
    st = 0.13
    m.box((st / 2, H / 2, 0), (st, H, D), frame, "bark", bevel=0.007)
    m.box((W - st / 2, H / 2, 0), (st, H, D), frame, "bark", bevel=0.007)
    for y, h in ((0.12, 0.24), (0.98, 0.17), (H - 0.075, 0.15)):
        m.box((W / 2, y, 0), (W - st * 2 + 0.004, h, D - 0.004), frame, "flat", bevel=0.006)
    m.box((W / 2, H / 2, 0), (0.1, H - 0.2, D - 0.006), frame, "bark", bevel=0.006)
    m.box((W / 2, H / 2, 0), (W - 0.2, H - 0.2, 0.014), 0x4c3422, "flat", bevel=0)
    pw = (W - st * 2 - 0.1) / 2
    for s in (-1, 1):
        x = W / 2 + s * (0.05 + pw / 2)
        for y0, y1 in ((0.24, 0.895), (1.065, H - 0.15)):
            m.box((x, (y0 + y1) / 2, 0), (pw - 0.03, y1 - y0 - 0.03, 0.044), inner, "bark", bevel=0.021)
    for side in (-1, 1):  # plate, knob and keyhole on both faces
        x = W - 0.075
        m.box((x, 1.02, side * 0.032), (0.055, 0.2, 0.01), BRASS, "metal", bevel=0.004)
        m.lathe((x, 1.05, side * 0.034), [(0.014, 0), (0.014, 0.018), (0.032, 0.03), (0.03, 0.048), (0, 0.056)], BRASS, "metal", 8, rot=(side * math.pi / 2, 0, 0), caps=False)
        m.box((x, 0.96, side * 0.038), (0.012, 0.03, 0.004), DARK, "flat", bevel=0)
        for y in (0.3, 1.2, 1.98):
            m.box((0.035, y, side * 0.031), (0.07, 0.11, 0.008), IRON, "metal", bevel=0.003)
    for y in (0.3, 1.2, 1.98):
        m.cyl((0.0, y, 0), 0.02, 0.12, IRON, "metal", 6)
    return m


def door_barn():
    W, H, D = 1.6, 2.5, 0.06
    m = Model("door_barn")
    r = m.rng
    t, trim = 0.13, 0xb0a592
    rails = ((0.0, 0.16), (1.125, 1.275), (H - 0.16, H))
    for x in (t / 2, W - t / 2):
        m.box((x, H / 2, 0), (t, H, D), trim, "bark", bevel=0.006, jitter=0.07)
    for y0, y1 in rails:
        m.box((W / 2, (y0 + y1) / 2, 0), (W - t * 2, y1 - y0, D - 0.003), trim, "bark", bevel=0.006, jitter=0.07)
    # Boards fill the two openings: split there so each keeps its own corner
    # shading. Every other one stands proud: a joint that shows and lets no light through.
    n = 6
    for i in range(n):
        w = (W - t * 2) / n
        color = mix(RED, 0x5c2a22, r.uniform(0, 0.55))
        for (_, y0), (y1, _) in zip(rails, rails[1:]):
            m.box((t + w * (i + 0.5), (y0 + y1) / 2, 0), (w, y1 - y0, 0.034 if i % 2 else 0.024), color, "bark", bevel=0, jitter=0.03)
    for side in (-1, 1):
        # Brace from the hinge foot up to the latch side, as it should carry the weight.
        dx, dy = W - t * 2 - 0.05, 1.2 - 0.085 - 0.17
        a = math.atan2(dy, dx)
        m.box((W / 2, 0.6425, side * 0.021), (math.hypot(dx, dy) - 0.02, 0.12, 0.013), trim, "flat", bevel=0.004, rot=(0, 0, a))
        for y in (0.4, 2.08):  # strap hinges
            m.extrude([(0, -0.035), (0, 0.035), (0.42, 0.022), (0.5, 0.036), (0.56, 0), (0.5, -0.036), (0.42, -0.022)], 0.012, IRON, "metal", pos=(0, y, side * 0.034))
            for x in (0.1, 0.28, 0.48):
                m.cyl((x, y, side * 0.042), 0.013, 0.008, METAL, "metal", 5, rot=(math.pi / 2, 0, 0))
        # Iron pull handle.
        x = W - 0.075
        for y in (1.02, 1.3):
            m.box((x, y, side * 0.034), (0.07, 0.06, 0.012), IRON, "metal", bevel=0.003)
        m.tube([(x, 1.03, side * 0.036), (x, 1.06, side * 0.078), (x, 1.26, side * 0.078), (x, 1.29, side * 0.036)], 0.016, IRON, "metal", 6)
    for y in (0.4, 2.08):
        m.cyl((0, y, 0), 0.026, 0.12, IRON, "metal", 6)
    return m


# ---------------------------------------------------------------- devices and the milking set

def device_bell():
    """Origin at the pivot under the post's arm."""
    m = Model("device_bell")
    bronze = 0x6e5528
    prof = [(0.055, -0.075), (0.105, -0.1), (0.128, -0.17), (0.145, -0.27), (0.18, -0.35), (0.235, -0.405), (0.258, -0.42), (0.235, -0.425), (0.16, -0.36), (0.12, -0.24), (0.05, -0.13)]
    m.lathe((0, 0, 0), prof[::-1], bronze, "metal", 14, caps=False)
    m.lathe((0, 0, 0), [(0.06, -0.085), (0.05, -0.068), (0.0, -0.06)], bronze, "metal", 10, caps=False)
    for y, rad in ((-0.115, 0.118), (-0.335, 0.178)):
        m.lathe((0, y, 0), [(rad - 0.012, -0.012), (rad + 0.004, 0), (rad - 0.014, 0.012)], 0x7d6230, "metal", 14, caps=False)
    m.box((0, -0.028, 0), (0.2, 0.05, 0.06), PLANK_DARK, "flat", bevel=0.01)  # yoke
    m.box((0, -0.03, 0), (0.05, 0.075, 0.072), IRON, "metal", bevel=0.005)
    m.tube([(0, -0.14, 0), (0, -0.4, 0)], 0.01, IRON, "metal", 5)
    m.blob((0, -0.425, 0), (0.075, 0.085, 0.075), IRON, "metal", 1, 0, smooth=True)
    m.tube([(0, -0.46, 0), (0.006, -0.56, 0.004), (-0.004, -0.66, 0)], 0.011, TWINE, "fabric", 5)
    m.blob((-0.004, -0.675, 0), (0.045, 0.05, 0.045), TWINE, "fabric", 1, 0.05)
    return m


def device_crate():
    """An apple crate, 55 cm: slats you can see between, unlike the solid prop crates."""
    m = Model("device_crate")
    r = m.rng
    s, t = 0.55, 0.018
    wood = lambda: mix(0x8f7350, PLANK, r.uniform(0, 0.7))
    m.box((0, s / 2, 0), (s - 0.05, s - 0.02, s - 0.05), 0x2c2119, "flat", bevel=0)
    for sx in (-1, 1):
        for sz in (-1, 1):
            m.box((sx * (s / 2 - 0.036), s / 2, sz * (s / 2 - 0.036)), (0.045, s - 0.004, 0.045), PLANK_DARK, "flat", bevel=0.006)
    for i in range(4):
        y = 0.07 + i * (s - 0.14) / 3
        for q in (-1, 1):
            m.box((0, y, q * (s / 2 - t / 2)), (s, 0.108, t), wood(), "flat", bevel=0, jitter=0.1)
            m.box((q * (s / 2 - t / 2), y, 0), (t, 0.108, s - t * 2), wood(), "flat", bevel=0, jitter=0.1)
        for q in (-1, 1):
            m.box((-s / 2 + 0.07 + i * (s - 0.14) / 3, s / 2 + q * (s / 2 - t / 2), 0), (0.112, t, s - t * 2), wood(), "flat", bevel=0, jitter=0.1)
    return m


def milking_stool(h=0.3):
    m = Model("milking_set.stool")
    m.lathe((0, h - 0.045, 0), [(0.135, 0), (0.158, 0.012), (0.16, 0.034), (0.145, 0.045), (0.06, 0.039), (0, 0.037)], PLANK, "flat", 12)
    for i in range(3):
        a = i / 3 * TAU + 0.5
        d = Vector((math.sin(a), 0, math.cos(a)))
        m.tube([d * 0.128, d * 0.108 + Vector((0, h * 0.5, 0)), d * 0.085 + Vector((0, h - 0.03, 0))], [0.017, 0.022, 0.017], PLANK_DARK, "flat", 6)
    return m


def milking_bucket(r=0.15, h=0.26):
    """Open tin pail, base at y = 0; the milk inside is drawn by MilkingSet."""
    m = Model("milking_set.bucket")
    tin, b = 0x8e9496, r * 0.76
    m.lathe((0, 0, 0), [(b * 0.94, 0.0), (b, 0.004), (b, 0.016), (r, h - 0.01), (r + 0.007, h - 0.004), (r + 0.006, h + 0.006), (r - 0.004, h + 0.004), (b - 0.005, 0.012), (0, 0.012)], tin, "metal", 14)
    for f in (0.3, 0.72):
        rr = b + (r - b) * f
        m.lathe((0, h * f, 0), [(rr - 0.002, -0.011), (rr + 0.004, -0.008), (rr + 0.007, 0.008), (rr, 0.011)], METAL, "metal", 14, caps=False)
    for s in (-1, 1):
        m.box((s * (r + 0.006), h - 0.022, 0), (0.012, 0.036, 0.04), METAL, "metal", bevel=0.003)
    # The bail lies back over the rim.
    m.tube([(math.cos(a) * (r + 0.01), h - 0.012 + math.sin(a) * r * 0.32, math.sin(a) * r * 0.95) for a in (math.pi * i / 9 for i in range(10))], 0.007, IRON, "metal", 5)
    return m


MODELS = [bed(), sofa(), armchair(), fireplace(), fridge(), stove(), counter(), sink(), wardrobe(), dresser(), nightstand(), bookshelf(),
          bathtub(), toilet(), floor_lamp(), hay_block(), pallet_flat(), *(shelf(n) for n in (2, 2.4, 3, 4)),
          *(table(*s) for s in ((1.0, 0.6, 0.45), (1.4, 0.9, 0.78), (2.0, 0.8, 0.9), (1.8, 0.8, 0.9), (1.8, 0.7, 0.9), (1.6, 0.6, 0.45))),
          door_house(), door_barn(), device_bell(), device_crate(), milking_stool(), milking_bucket()]

for model in MODELS:
    drop_hidden(model, ground=not model.name.startswith(("door", "device")))
bundle("environment/interior", MODELS)

if "--" in sys.argv:
    out = sys.argv[sys.argv.index("--") + 1]
    by = {m.name: m for m in MODELS}
    for i, (names, cols) in enumerate((
        (["bed", "sofa", "armchair", "fireplace", "bookshelf", "wardrobe"], 3),
        (["fridge", "stove", "counter_300", "sink", "bathtub", "toilet"], 3),
        (["dresser", "nightstand", "floor_lamp", "hay_block", "pallet_flat", "table_140x90x78", "table_200x80x90", "table_100x60x45"], 4),
        (["shelf_300", "door_house", "door_barn"], 3),
        (["device_bell", "device_crate", "milking_set.stool", "milking_set.bucket"], 4))):
        preview([by[n] for n in names], out.replace(".png", f"{i}.png"), cols=cols)
