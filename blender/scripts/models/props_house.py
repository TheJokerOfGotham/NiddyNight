"""House and workshop props (docs/ASSET_PIPELINE.md): blender -b --factory-startup -P blender/scripts/models/props_house.py
Sizes come from the kits in shared/src/map/furniture.ts; names are the type ids in shared/src/props/catalog.ts.
Set PREVIEW=<file.png> to render contact sheets as well."""
import math, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import bmesh
from mathutils import Vector
from niddy import Model, bundle, preview

OAK, DARK, HONEY, PALE = 0x86633F, 0x644A30, 0x977247, 0xB3966A
RUSSET = 0x74492B
IRON, ZINC, ZINC_DARK, BRASS = 0x48443F, 0x868D90, 0x565B5D, 0xB08D3A
CREAM, RED, BRICK, BLUE = 0xD2C7B2, 0x8A3A2C, 0x86443C, 0x4A6A86
SOIL, LEAF, STRAW, HOLE = 0x4A3A2C, 0x477539, 0xB79A55, 0x1E1A18
TAU = math.tau


# ---- cheap building blocks: bevels only where they show, no hidden faces --------------------------
def loft(m, rings, color, surface="flat", caps=(True, True), smooth=True, worn=(), closed=False, flip=False, **k):
    """Skin over rings of points (a one-point ring closes to a tip). worn: side indices that are bevels.
    flip: turn it inside out (hollows and dished tops, where the enclosed volume says nothing)."""
    bm = bmesh.new()
    wear = bm.faces.layers.int.new("wear")
    vs = [[bm.verts.new(p) for p in r] for r in rings]
    n = max(map(len, vs))
    for a, b in list(zip(vs, vs[1:])) + ([(vs[-1], vs[0])] if closed else []):
        for i in range(n):
            q = list(dict.fromkeys((a[i % len(a)], a[(i + 1) % len(a)], b[(i + 1) % len(b)], b[i % len(b)])))
            if len(q) > 2:
                bm.faces.new(q)[wear] = 1 if i in worn else 0
    ends = []
    if not closed:
        for r, keep, turned in ((vs[0], caps[0], True), (vs[-1], caps[1], False)):
            if len(r) > 2:
                f = bm.faces.new(r[::-1] if turned else r)
                if not keep:
                    ends.append(f)
    bm.normal_update()
    if (sum(f.calc_center_median().dot(f.normal) * f.calc_area() for f in bm.faces) < 0) != flip:
        bmesh.ops.reverse_faces(bm, faces=list(bm.faces))
    if ends:
        bmesh.ops.delete(bm, geom=ends, context="FACES_ONLY")
    return m.add(bm, color, surface, smooth=smooth, fix_normals=False, **k)


def bar(m, pos, size, color, surface="flat", axis="x", b=0.01, caps=(True, True), rot=(0, 0, 0), taper=1.0, **k):
    """Squared timber with its four long edges chamfered. taper scales the section at the + end."""
    ax = "xyz".index(axis)
    u, v = [i for i in range(3) if i != ax]
    b = min(b, size[u] * 0.45, size[v] * 0.45)
    rings = []
    for s in (-1, 1):
        t = taper if s > 0 else 1.0
        hu, hv, ring = size[u] / 2 * t, size[v] / 2 * t, []
        for x, y in ((-hu + b, -hv), (hu - b, -hv), (hu, -hv + b), (hu, hv - b), (hu - b, hv), (-hu + b, hv), (-hu, hv - b), (-hu, -hv + b)):
            p = [0, 0, 0]
            p[ax], p[u], p[v] = s * size[ax] / 2, x, y
            ring.append(Vector(p))
        rings.append(ring)
    return loft(m, rings, color, surface, caps, smooth=False, worn=(1, 3, 5, 7), pos=pos, rot=rot, **k)


def block(m, pos, size, color, surface="flat", **k):
    """Plain box for small or half-hidden pieces."""
    return m.box(pos, size, color, surface, bevel=0, **k)


def plate(m, pos, n, w, h, depth, color, surface="flat", b=0.008, ends=True, **k):
    """A board nailed to a face: front and chamfered edges only. pos: centre of its front; n: +x -x +y +z -z;
    w runs along the horizontal of that face (x for +y), h along its other axis. ends=False: no chamfer on the w ends."""
    nrm = dict(x=Vector((1, 0, 0)), y=Vector((0, 1, 0)), z=Vector((0, 0, 1)))[n[1]] * (1 if n[0] == "+" else -1)
    U = Vector((0, 0, 1)) if n[1] == "x" else Vector((1, 0, 0))
    V = Vector((0, 0, 1)) if n[1] == "y" else Vector((0, 1, 0))
    p, e = Vector(pos), b if ends else 0
    f = [p + U * s * (w / 2 - e) + V * t * (h / 2 - b) for s, t in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    g = [p - nrm * depth + U * s * w / 2 + V * t * h / 2 for s, t in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    bm = bmesh.new()
    wear = bm.faces.layers.int.new("wear")
    F, G = [bm.verts.new(q) for q in f], [bm.verts.new(q) for q in g]
    bm.faces.new(F)
    for i in ((0, 1, 2, 3) if ends else (0, 2)):
        bm.faces.new((F[i], F[(i + 1) % 4], G[(i + 1) % 4], G[i]))[wear] = 1
    bm.normal_update()
    inside = p - nrm * (w + h)
    for q in bm.faces:
        if q.normal.dot(q.calc_center_median() - inside) < 0:
            q.normal_flip()
    return m.add(bm, color, surface, fix_normals=False, **k)


def turn(m, a, b, prof, color, surface="flat", seg=6, caps=(True, True), **k):
    """Turned (lathe) piece between two points. prof: [(share of the length, radius)...]."""
    a, b = Vector(a), Vector(b)
    d = (b - a).normalized()
    up = d.cross(Vector((0, 0, 1)) if abs(d.z) < 0.9 else Vector((1, 0, 0))).normalized()
    side = d.cross(up)
    rings = [[a.lerp(b, t) + (up * math.cos(TAU * i / seg) + side * math.sin(TAU * i / seg)) * r for i in range(seg)] if r > 1e-5 else [a.lerp(b, t)] for t, r in prof]
    return loft(m, rings, color, surface, caps, **k)


def rod(m, a, b, r, color, surface="flat", seg=6, caps=(False, False), **k):
    return turn(m, a, b, [(0, r), (1, r)], color, surface, seg, caps, **k)


def wire(m, path, r, color, surface="metal", seg=5, closed=False, **k):
    return m.tube(path, r, color, surface, segments=seg, closed=closed, **k)


def front(m, outline, z, depth, color, surface="flat", **k):
    """Outline of (x, y) with thickness along Z, centred on z."""
    return loft(m, [[Vector((x, y, z + s * depth / 2)) for x, y in outline] for s in (-1, 1)], color, surface, smooth=False, **k)


def side(m, outline, x, depth, color, surface="flat", **k):
    """Outline of (z, y) with thickness along X, centred on x."""
    return loft(m, [[Vector((x + s * depth / 2, y, z)) for z, y in outline] for s in (-1, 1)], color, surface, smooth=False, **k)


def plan(m, outline, y, height, color, surface="flat", **k):
    """Outline of (x, z) from y up to y + height."""
    return loft(m, [[Vector((x, h, z)) for x, z in outline] for h in (y, y + height)], color, surface, smooth=False, **k)


def limb(m, rings, color, surface="flat", seg=8, caps=(True, True), x=0.0, **k):
    """Body shape in the ZY plane. rings: (z, y, angle in degrees up from -Z, half thickness in the plane, half width in X)."""
    out = []
    for z, y, deg, rn, rx in rings:
        n = Vector((0, math.cos(math.radians(deg)), math.sin(math.radians(deg))))
        out.append([Vector((x + rx * math.cos(TAU * (i + 0.5) / seg), y, z)) + n * rn * math.sin(TAU * (i + 0.5) / seg) for i in range(seg)])
    return loft(m, out, color, surface, caps, **k)


def quads(m, polys, color, surface="flat", two=False, to=None, **k):
    """Loose polygons (paint, leaves). to: direction they must face; two: visible from both sides."""
    bm = bmesh.new()
    for q in polys:
        if to and (q[1] - q[0]).cross(q[2] - q[0]).dot(Vector(to)) < 0:
            q = q[::-1]
        bm.faces.new([bm.verts.new(p) for p in q])
        if two:
            bm.faces.new([bm.verts.new(p) for p in reversed(q)])
    return m.add(bm, color, surface, fix_normals=False, **k)


def mix(a, b, t):
    t = min(1, max(0, t))
    return sum(int((a >> s & 255) * (1 - t) + (b >> s & 255) * t) << s for s in (16, 8, 0))


def arc(n, a0, a1, rx, ry, cx=0.0, cy=0.0):
    return [(cx + rx * math.cos(math.radians(a0 + (a1 - a0) * i / (n - 1))), cy + ry * math.sin(math.radians(a0 + (a1 - a0) * i / (n - 1)))) for i in range(n)]


def rocker(m, x, half, y0, lift, thick, width, color, n=7):
    """Curved runner: lowest in the middle, both ends up."""
    zs = [half * (2 * i / (n - 1) - 1) for i in range(n)]
    low = [(z, y0 + lift * (z / half) ** 2) for z in zs]
    side(m, low + [(z * 0.985, y + thick) for z, y in reversed(low)], x, width, color, "planks")


# ---- seats ----------------------------------------------------------------------------------------
LEG = [(0, 0.017), (0.08, 0.023), (0.5, 0.027), (0.62, 0.018), (0.68, 0.028), (0.76, 0.02), (1, 0.025)]


def chair():
    m = Model("chair")
    for s in (-1, 1):
        turn(m, (s * 0.2, 0, -0.2), (s * 0.192, 0.5, -0.19), LEG[:-1] + [(0.92, 0.026), (1, 0.012)], OAK, "bark")
        # Back posts lean back and end in a turned knob.
        p = [(s * 0.2, 0, 0.2), (s * 0.196, 0.45, 0.183), (s * 0.198, 0.97, 0.203), (s * 0.198, 0.985, 0.203), (s * 0.198, 1.02, 0.205), (s * 0.198, 1.055, 0.206)]
        m.tube(p, [0.019, 0.025, 0.021, 0.014, 0.026, 0.008], OAK, "bark", segments=6)
        for y in (0.16, 0.3):
            rod(m, (s * 0.198, y, -0.19), (s * 0.198, y, 0.19), 0.013, DARK, seg=5)
    for y, h in ((0.58, 0.075), (0.73, 0.085), (0.88, 0.11)):
        z = 0.186 + (y - 0.45) * 0.035
        front(m, [(-0.19, y), (0.19, y), (0.19, y + h * 0.6), (0.1, y + h * 0.92), (0, y + h), (-0.1, y + h * 0.92), (-0.19, y + h * 0.6)], z, 0.02, HONEY, "planks")
    rod(m, (-0.19, 0.2, -0.197), (0.19, 0.2, -0.197), 0.015, DARK, seg=6)
    rod(m, (-0.19, 0.33, -0.194), (0.19, 0.33, -0.194), 0.015, DARK, seg=6)
    rod(m, (-0.19, 0.22, 0.19), (0.19, 0.22, 0.19), 0.013, DARK, seg=5)
    # Rush seat: bands woven round the frame towards the middle.
    q = math.sqrt(2)
    rush = lambda v: mix(0xA98B4E, 0x7D6538, 0.5 + 0.5 * math.cos(max(abs(v.x), abs(v.z)) * TAU / 0.09))
    m.lathe((0, 0, 0), [(0.2 * q, 0.43), (0.222 * q, 0.452), (0.21 * q, 0.478), (0.18 * q, 0.476), (0.135 * q, 0.472), (0.09 * q, 0.468), (0.045 * q, 0.465), (0, 0.463)],
            rush, "fabric", segments=4, rot=(0, math.pi / 4, 0), smooth=False)
    return m


def rocking_chair():
    m = Model("rocking_chair")
    for s in (-1, 1):
        x = s * 0.225
        rocker(m, x, 0.385, 0.01, 0.075, 0.042, 0.045, DARK)
        turn(m, (x, 0.05, -0.2), (s * 0.21, 0.7, -0.17), [(0, 0.02), (0.3, 0.027), (0.42, 0.018), (0.56, 0.026), (0.8, 0.017), (1, 0.021)], OAK, "bark", caps=(False, False))
        m.tube([(x, 0.05, 0.2), (s * 0.215, 0.45, 0.2), (s * 0.215, 1.13, 0.315)], [0.021, 0.026, 0.02], OAK, "bark", segments=6)
        # Arm: broad and flat, wider at the hand.
        plan(m, [(s * 0.19, 0.235), (s * 0.235, 0.235), (s * 0.255, -0.14), (s * 0.25, -0.22), (s * 0.215, -0.245), (s * 0.175, -0.22), (s * 0.172, -0.14)], 0.69, 0.028, HONEY, "bark")
        rod(m, (x, 0.2, -0.19), (x, 0.2, 0.2), 0.013, DARK, seg=5)
    rod(m, (-0.21, 0.24, -0.19), (0.21, 0.24, -0.19), 0.016, DARK, seg=6)
    rod(m, (-0.21, 0.24, 0.2), (0.21, 0.24, 0.2), 0.014, DARK, seg=5)
    m.box((0, 0.445, 0), (0.49, 0.045, 0.47), HONEY, "planks", bevel=0.014)
    for i in range(5):
        x = (i - 2) * 0.075
        rod(m, (x, 0.46, 0.2), (x * 1.08, 1.1, 0.305), 0.012, OAK, seg=5)
    crest = [(-0.25, 1.08), (0.25, 1.08), (0.25, 1.15), (0.17, 1.17), (0.09, 1.215), (0, 1.225), (-0.09, 1.215), (-0.17, 1.17), (-0.25, 1.15)]
    front(m, crest, 0.318, 0.035, HONEY, "planks")
    m.box((0, 0.49, -0.015), (0.37, 0.06, 0.37), BRICK, "fabric", bevel=0.024, taper=0.94)
    return m


def stool():
    m = Model("stool")
    m.lathe((0, 0, 0), [(0.148, 0.425), (0.178, 0.44), (0.178, 0.466), (0.162, 0.48), (0.08, 0.473), (0, 0.471)], HONEY, "planks", segments=14)
    at = []
    for i in range(3):
        a = TAU * i / 3
        d = Vector((math.sin(a), 0, math.cos(a)))
        top, foot = d * 0.1 + Vector((0, 0.44, 0)), d * 0.156
        turn(m, foot, top, [(0, 0.017), (0.1, 0.022), (0.45, 0.026), (0.58, 0.018), (0.68, 0.026), (1, 0.02)], DARK, "bark", caps=(True, False))
        # The leg's wedged end, showing through the seat.
        turn(m, d * 0.1 + Vector((0, 0.46, 0)), d * 0.1 + Vector((0, 0.481, 0)), [(0, 0.021), (1, 0.019)], PALE, caps=(False, True))
        at.append(foot.lerp(top, 0.36))
    for i in range(3):
        rod(m, at[i], at[(i + 1) % 3], 0.012, OAK, seg=5)
    return m


def milking_stool():
    m = Model("milking_stool")
    # A slice of log on three stubby legs: bark round the edge, pale growth rings on top.
    rng = m.rng
    lump = [1 + rng.uniform(-0.045, 0.03) for _ in range(13)]
    ring = lambda r, y: [Vector((math.cos(TAU * i / 13) * r * lump[i], y, math.sin(TAU * i / 13) * r * lump[i])) for i in range(13)]
    loft(m, [ring(0.128, 0.215), ring(0.147, 0.232), ring(0.149, 0.28), ring(0.139, 0.292)], 0x5E4229, "bark", caps=(True, False))
    loft(m, [ring(0.139, 0.292), ring(0.128, 0.3)], PALE, "flat", caps=(False, False), smooth=False)
    tone = {0.128: PALE, 0.1: 0x8D7048, 0.07: PALE, 0.04: 0x8D7048}
    grow = lambda v: tone[min(tone, key=lambda r: abs(r - math.hypot(v.x, v.z)))]
    loft(m, [ring(0.128, 0.3), ring(0.1, 0.2985), ring(0.07, 0.298), ring(0.04, 0.2975), [Vector((0, 0.297, 0))]], grow, "flat", caps=(False, False), smooth=False, flip=True)
    for i in range(3):
        a = TAU * i / 3 + 0.5
        d = Vector((math.sin(a), 0, math.cos(a)))
        turn(m, d * 0.13, d * 0.078 + Vector((0, 0.225, 0)), [(0, 0.016), (0.12, 0.022), (1, 0.031)], OAK, "bark", caps=(True, False))
    return m


def bench():
    m = Model("bench")
    for z, l, dx, tone in ((-0.087, 1.3, 0, HONEY), (0.087, 1.285, 0.006, OAK)):
        m.box((dx, 0.442, z), (l, 0.055, 0.164), tone, "planks", bevel=0.014)
    for s in (-1, 1):
        # Trestle ends cut from one wide board, with an arch between the feet.
        x = s * 0.52
        side(m, [(-0.16, 0), (-0.085, 0), (-0.06, 0.07), (0, 0.1), (0.06, 0.07), (0.085, 0), (0.16, 0), (0.12, 0.2), (0.135, 0.415), (-0.135, 0.415), (-0.12, 0.2)], x, 0.06, DARK, "bark")
        bar(m, (x, 0.395, 0), (0.1, 0.045, 0.31), OAK, "bark", axis="z", b=0.01)
        block(m, (s * 0.585, 0.245, 0), (0.022, 0.11, 0.03), PALE, rot=(0, 0, s * 0.08))  # wedge through the tenon
        bar(m, (s * 0.41, 0.32, 0), (0.2, 0.034, 0.037), DARK, "planks", b=0.007, caps=(False, False), rot=(0, 0, s * 0.72))
        for z in (-0.087, 0.087):
            block(m, (x, 0.4705, z), (0.022, 0.004, 0.022), IRON, "metal")
    bar(m, (0, 0.245, 0), (1.24, 0.085, 0.045), OAK, "planks", b=0.01)
    return m


# ---- tables and cases -----------------------------------------------------------------------------
def table():
    m = Model("table")
    for i, (z, l) in enumerate(((-0.225, 0.9), (-0.075, 0.888), (0.075, 0.9), (0.225, 0.892))):
        bar(m, (0, 0.715 - (i % 2) * 0.002, z), (l, 0.05, 0.146), (HONEY, OAK)[i % 2], "planks", b=0.011)
    for z in (-0.21, 0.21):
        block(m, (0, 0.635, z), (0.72, 0.11, 0.025), OAK, "planks")
    for x in (-0.36, 0.36):
        block(m, (x, 0.6365, 0), (0.025, 0.107, 0.42), OAK, "bark")
    plate(m, (0, 0.633, -0.235), "-z", 0.32, 0.085, 0.012, HONEY, "planks", b=0.008)  # drawer
    turn(m, (0, 0.633, -0.23), (0, 0.633, -0.268), [(0, 0.01), (0.4, 0.01), (0.65, 0.019), (1, 0.011)], BRASS, "metal", caps=(False, True))
    for x in (-0.375, 0.375):
        for z in (-0.225, 0.225):
            bar(m, (x, 0.625, z), (0.078, 0.13, 0.078), DARK, "bark", axis="y", b=0.009, caps=(True, False))
            turn(m, (x, 0, z), (x, 0.565, z), [(0, 0.02), (0.05, 0.03), (0.16, 0.024), (0.72, 0.036), (0.84, 0.024), (0.92, 0.038), (1, 0.03)], DARK, "bark", seg=7, caps=(True, False))
    return m


def cupboard():
    m = Model("cupboard")
    for s in (-1, 1):
        bar(m, (s * 0.335, 0.56, 0.02), (0.034, 1.0, 0.37), OAK, "bark", axis="y", b=0.008, caps=(False, False))
        for z in (-0.135, 0.175):
            turn(m, (s * 0.305, 0, z), (s * 0.305, 0.075, z), [(0, 0.018), (0.45, 0.032), (1, 0.022)], DARK, "flat", caps=(True, False))
    m.box((0, 1.074, 0.02), (0.72, 0.032, 0.42), DARK, "planks", bevel=0.01)
    bar(m, (0, 1.049, 0.018), (0.69, 0.022, 0.39), OAK, "planks", b=0.009, caps=(True, True))
    block(m, (0, 0.075, 0.02), (0.64, 0.03, 0.36), OAK, "planks")
    block(m, (0, 0.56, 0.2), (0.634, 0.98, 0.022), DARK, "bark")
    block(m, (0, 0.58, 0.04), (0.64, 0.025, 0.3), HONEY, "planks")
    # Scalloped skirt under the doors.
    front(m, [(-0.33, 0.078), (-0.33, 0.035), (-0.24, 0.04), (-0.13, 0.06), (0, 0.045), (0.13, 0.06), (0.24, 0.04), (0.33, 0.035), (0.33, 0.078)], -0.15, 0.025, DARK, "planks")
    # Inside: a flour sack, a crock and two plates against the back.
    m.lathe((-0.12, 0.09, 0.04), [(0.07, 0), (0.088, 0.05), (0.07, 0.13), (0.03, 0.155), (0.05, 0.19)], 0x9A8462, "fabric", segments=7)
    m.lathe((0.14, 0.5925, 0.05), [(0.05, 0), (0.068, 0.05), (0.062, 0.12), (0.045, 0.14), (0.055, 0.155)], 0x9A5236, "flat", segments=8)
    for x in (-0.19, -0.06):
        turn(m, (x, 0.69, 0.178), (x, 0.7, 0.155), [(0, 0.05), (1, 0.092)], CREAM, seg=9, caps=(False, True))
    return m


def cupboard_door(s):
    m = Model("cupboard.door_" + ("l" if s < 0 else "r"))
    x = s * 0.17
    plate(m, (x, 0.56, -0.163), "+z", 0.325, 0.955, 0.012, DARK, "bark", b=0.004)
    plate(m, (x, 0.56, -0.176), "-z", 0.27, 0.88, 0.004, OAK, "bark", b=0.001)
    for dx in (-1, 1):
        bar(m, (x + dx * 0.1375, 0.56, -0.178), (0.052, 0.955, 0.024), HONEY, "bark", axis="y", b=0.007)
    for y, h in ((0.112, 0.062), (0.56, 0.05), (1.008, 0.062)):
        plate(m, (x, y, -0.188), "-z", 0.225, h, 0.014, HONEY, "planks", b=0.006, ends=False)
    # Painted heart on the top panel, brass knob, strap hinges at the outer edge.
    heart = [(0, -0.062), (0.05, -0.008), (0.058, 0.026), (0.036, 0.05), (0, 0.028), (-0.036, 0.05), (-0.058, 0.026), (-0.05, -0.008)]
    quads(m, [[Vector((x - a, 0.785 + b, -0.1775)) for a, b in heart]], BRICK, to=(0, 0, -1))
    turn(m, (s * 0.032, 0.6, -0.185), (s * 0.032, 0.6, -0.218), [(0, 0.01), (0.35, 0.009), (0.65, 0.018), (1, 0.01)], BRASS, "metal", caps=(False, True))
    for y in (0.22, 0.9):
        plate(m, (s * 0.292, y, -0.196), "-z", 0.08, 0.03, 0.007, IRON, "metal", b=0.004)
    return m


def grandfather_clock():
    m = Model("grandfather_clock")
    W = 0x6A4429
    # Plinth with bracket feet and a raised panel.
    for x in (-1, 1):
        front(m, [(x * 0.275, 0), (x * 0.275, 0.07), (x * 0.1, 0.07), (x * 0.15, 0.04), (x * 0.185, 0)], -0.155, 0.03, DARK, "planks")
        bar(m, (x * 0.255, 0.035, 0.02), (0.04, 0.07, 0.3), DARK, "bark", axis="z", b=0.006)
    m.box((0, 0.175, 0), (0.52, 0.22, 0.32), W, "bark", bevel=0.012)
    plate(m, (0, 0.18, -0.17), "-z", 0.37, 0.14, 0.012, RUSSET, "planks", b=0.018)
    m.box((0, 0.3, 0), (0.545, 0.04, 0.345), DARK, "planks", bevel=0.014)
    # Hollow trunk: the pendulum swings inside the door frame, in front of the weights.
    for x in (-1, 1):
        block(m, (x * 0.2, 0.86, 0.005), (0.03, 1.1, 0.29), W, "bark")
        bar(m, (x * 0.193, 0.86, -0.153), (0.054, 1.1, 0.034), RUSSET, "bark", axis="y", b=0.009, caps=(False, False))
        turn(m, (x * 0.075, 0.76, -0.06), (x * 0.075, 1.0, -0.06), [(0, 0.03), (0.92, 0.032), (1, 0.02)], BRASS, "metal")
        rod(m, (x * 0.075, 1.0, -0.06), (x * 0.075, 1.4, -0.06), 0.008, IRON, seg=3)
    block(m, (0, 0.86, 0.13), (0.4, 1.094, 0.026), W, "bark")
    plate(m, (0, 0.86, 0.0), "-z", 0.39, 1.1, 0.02, 0x2E211A, "bark", b=0.001)
    plate(m, (0, 0.36, -0.17), "-z", 0.335, 0.08, 0.03, RUSSET, "planks", b=0.008)
    front(m, [(-0.17, 1.41), (0.17, 1.41), (0.17, 1.26)] + arc(5, 0, 180, 0.15, 0.075, 0, 1.27) + [(-0.17, 1.26)], -0.153, 0.032, RUSSET, "planks")
    # Hood: cornices, corner columns, dial.
    m.box((0, 1.405, 0), (0.53, 0.04, 0.35), DARK, "planks", bevel=0.014)
    m.box((0, 1.63, 0.012), (0.48, 0.43, 0.305), W, "bark", bevel=0.01)
    for x in (-1, 1):
        turn(m, (x * 0.228, 1.425, -0.155), (x * 0.228, 1.84, -0.155), [(0, 0.026), (0.07, 0.026), (0.12, 0.017), (0.88, 0.017), (0.93, 0.026), (1, 0.026)], RUSSET, "bark", seg=5, caps=(False, False))
    turn(m, (0, 1.635, -0.135), (0, 1.635, -0.176), [(0, 0.182), (0.75, 0.182), (1, 0.17), (0.8, 0.155)], BRASS, "metal", seg=14, caps=(False, False))
    turn(m, (0, 1.635, -0.13), (0, 1.635, -0.168), [(0, 0.16), (1, 0.158)], 0xD8CFC0, "flat", seg=14, caps=(False, True))
    marks = []
    for i in range(12):
        a, big = TAU * i / 12, i % 3 == 0
        d, t = Vector((math.sin(a), math.cos(a), 0)), Vector((math.cos(a), -math.sin(a), 0)) * (0.009 if big else 0.005)
        c = Vector((0, 1.635, -0.1695))
        i0, i1 = c + d * (0.1 if big else 0.115), c + d * 0.14
        marks.append([i0 - t, i1 - t, i1 + t, i0 + t])
    quads(m, marks, IRON, to=(0, 0, -1), ao=False)
    for a, l, w in ((-0.99, 0.075, 0.02), (0.65, 0.112, 0.015)):  # seven to two
        front(m, [(math.sin(a) * r + math.cos(a) * q, 1.635 + math.cos(a) * r - math.sin(a) * q) for r, q in ((-0.02, 0), (l * 0.6, w / 2), (l, 0), (l * 0.6, -w / 2))], -0.176, 0.008, IRON, ao=False)
    # Crown: cornice, arched top and a brass ball.
    m.box((0, 1.858, 0), (0.56, 0.045, 0.38), DARK, "planks", bevel=0.016)
    front(m, [(-0.25, 1.875), (0.25, 1.875), (0.25, 1.895)] + arc(7, 0, 180, 0.2, 0.065, 0, 1.895) + [(-0.25, 1.895)], -0.01, 0.31, RUSSET, "planks")
    m.lathe((0, 1.955, -0.12), [(0.014, 0), (0.026, 0.018), (0.02, 0.033), (0, 0.04)], BRASS, "metal", segments=7)
    return m


def clock_pendulum():
    m = Model("grandfather_clock.pendulum")
    block(m, (0, 1.0, -0.15), (0.018, 0.6, 0.01), BRASS, "metal")
    turn(m, (0, 0.66, -0.142), (0, 0.66, -0.16), [(0, 0.05), (0.35, 0.069), (0.65, 0.069), (1, 0.045)], 0xC09A42, "metal", seg=10, smooth=False)
    return m


# ---- boxes ----------------------------------------------------------------------------------------
def crate():
    m = Model("crate")
    h, f = 0.35, 0.062
    block(m, (0, 0.35, 0), (0.61, 0.64, 0.61), 0x2E231A)
    tones = (OAK, HONEY, OAK, 0x7A5A3A)
    for n in ("-z", "+z", "-x", "+x"):
        s = -1 if n[0] == "-" else 1
        for i in range(4):
            y = f + 0.072 + i * 0.144
            p = (0, y, s * (h - 0.018)) if n[1] == "z" else (s * (h - 0.018), y, 0)
            plate(m, p, n, 0.6, 0.132, 0.02, tones[(i + (n[1] == "x")) % 4], "planks", b=0.008, ends=False)
        a = math.atan2(0.57, 0.57)
        p = (0, 0.35, s * (h - 0.012)) if n[1] == "z" else (s * (h - 0.012), 0.35, 0)
        r = (0, 0, s * a) if n[1] == "z" else (s * a, 0, 0)
        bar(m, p, (0.78, 0.07, 0.022) if n[1] == "z" else (0.022, 0.07, 0.78), DARK, "planks", axis="x" if n[1] == "z" else "z", b=0.007, caps=(False, False), rot=r)
    for i in range(4):
        plate(m, (0, 0.688, -0.216 + i * 0.144), "+y", 0.6, 0.132, 0.02, tones[(i + 1) % 4], "planks", b=0.008, ends=False)
    for x in (-1, 1):
        for z in (-1, 1):
            bar(m, (x * (h - f / 2), 0.35, z * (h - f / 2)), (f, 0.7, f), DARK, "bark", axis="y", b=0.012)
    # Rails a hair behind the posts, so the two never share a plane.
    g = 0.0025
    for y in (f / 2 + g, 0.7 - f / 2 - g):
        for s in (-1, 1):
            bar(m, (0, y, s * (h - f / 2 - g)), (0.724 - 2 * f, f, f), DARK, "planks", b=0.012, caps=(False, False))
            bar(m, (s * (h - f / 2 - g), y, 0), (f, f, 0.724 - 2 * f), DARK, "bark", axis="z", b=0.012, caps=(False, False))
    return m


def wooden_box():
    m = Model("wooden_box")
    block(m, (0, 0.2, 0), (0.54, 0.37, 0.39), 0x2E231A)
    for i, y in enumerate((0.075, 0.2, 0.325)):
        for s in (-1, 1):
            plate(m, (0, y, s * 0.215), "+z" if s > 0 else "-z", 0.59, 0.12, 0.022, (OAK, HONEY, OAK)[(i + (s > 0)) % 3], "planks", b=0.008)
            plate(m, (s * 0.29, y, 0), "+x" if s > 0 else "-x", 0.42, 0.12, 0.022, (HONEY, OAK, 0x7A5A3A)[i], "planks", b=0.008)
    for x in (-0.215, 0.215):
        for s in (-1, 1):
            bar(m, (x, 0.2, s * 0.218), (0.07, 0.4, 0.028), DARK, "bark", axis="y", b=0.008, caps=(True, False))
    for i, z in enumerate((-0.157, 0, 0.157)):
        bar(m, (0, 0.419, z), (0.62 - (i == 1) * 0.012, 0.04, 0.153), (HONEY, OAK, HONEY)[i], "planks", b=0.01)
    # Rope handles on the ends, iron hasp in front.
    for s in (-1, 1):
        wire(m, [(s * 0.288, 0.3, -0.09), (s * 0.312, 0.255, -0.075), (s * 0.318, 0.225, 0), (s * 0.312, 0.255, 0.075), (s * 0.288, 0.3, 0.09)], 0.012, 0xA08A5E, "fabric", seg=5)
    plate(m, (0, 0.415, -0.243), "-z", 0.07, 0.045, 0.012, IRON, "metal", b=0.005)
    plate(m, (0, 0.355, -0.236), "-z", 0.045, 0.1, 0.025, IRON, "metal", b=0.006)
    turn(m, (0, 0.335, -0.232), (0, 0.335, -0.252), [(0, 0.014), (1, 0.011)], BRASS, "metal", caps=(False, True))
    return m


def milk_crate():
    m = Model("milk_crate")
    block(m, (0, 0.02, 0), (0.4, 0.03, 0.4), ZINC_DARK, "metal")
    for x in (-1, 1):
        for z in (-1, 1):
            block(m, (x * 0.197, 0.14, z * 0.197), (0.026, 0.28, 0.026), ZINC_DARK, "metal")
    for y, h in ((0.045, 0.05), (0.145, 0.045)):
        for s in (-1, 1):
            block(m, (0, y, s * 0.2), (0.37, h, 0.014), ZINC, "metal")
            block(m, (s * 0.2, y, 0), (0.014, h, 0.37), ZINC, "metal")
    for s in (-1, 1):  # rolled top rail
        bar(m, (0, 0.255, s * 0.2), (0.37, 0.04, 0.02), ZINC, "metal", b=0.007, caps=(False, False))
        bar(m, (s * 0.2, 0.255, 0), (0.02, 0.04, 0.37), ZINC, "metal", axis="z", b=0.007, caps=(False, False))
    for x, z in ((-0.1, -0.1), (0.1, -0.1), (-0.1, 0.1)):
        milk = lambda v: 0xDDD6C6 if v.y < 0.2 else 0xA9B0AA
        m.lathe((x, 0.03, z), [(0.05, 0), (0.05, 0.135), (0.022, 0.19), (0.022, 0.215)], milk, "flat", segments=8, caps=False)
        m.lathe((x, 0.243, z), [(0.027, 0), (0.027, 0.02), (0.018, 0.028)], BRICK, "flat", segments=8)
    return m


def toolbox():
    m = Model("toolbox")
    paint = lambda v: mix(0x6E2A20, 0x963C2C, v.y / 0.16)
    m.box((0, 0.125, 0), (0.49, 0.22, 0.23), paint, "metal", bevel=0.012)
    bar(m, (0, 0.022, 0), (0.5, 0.044, 0.24), IRON, "metal", b=0.008)
    plate(m, (0, 0.241, 0), "+y", 0.45, 0.19, 0.012, HOLE, b=0.001)
    for x in (-0.15, 0.15):  # catches
        plate(m, (x, 0.195, -0.13), "-z", 0.05, 0.08, 0.018, ZINC, "metal", b=0.007)
        block(m, (x, 0.172, -0.132), (0.036, 0.022, 0.014), IRON, "metal")
    plate(m, (0, 0.13, -0.119), "-z", 0.17, 0.075, 0.006, CREAM, "metal", b=0.004)  # name plate
    for s in (-1, 1):
        wire(m, [(s * 0.243, 0.18, -0.055), (s * 0.268, 0.165, -0.05), (s * 0.268, 0.165, 0.05), (s * 0.243, 0.18, 0.055)], 0.009, IRON, seg=4)
    return m


def toolbox_lid():
    m = Model("toolbox.lid")
    rings = [[Vector((sx * x, y, sz * z)) for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1))] for x, z, y in ((0.25, 0.125, 0.24), (0.25, 0.125, 0.256), (0.237, 0.11, 0.264), (0.215, 0.05, 0.284))]
    loft(m, rings, 0x8A3527, "metal", smooth=False)
    wire(m, [(-0.13, 0.275, 0), (-0.115, 0.313, 0), (0.115, 0.313, 0), (0.13, 0.275, 0)], 0.01, IRON, seg=5)
    turn(m, (-0.085, 0.313, 0), (0.085, 0.313, 0), [(0, 0.012), (0.12, 0.018), (0.88, 0.018), (1, 0.012)], HONEY, "planks")
    for x in (-0.15, 0.15):
        block(m, (x, 0.254, -0.127), (0.05, 0.02, 0.01), ZINC, "metal")
    return m


# ---- vessels --------------------------------------------------------------------------------------
def leaf(base, az, length, width, rise, drop):
    d, s = Vector((math.sin(az), 0, math.cos(az))), Vector((math.cos(az), 0, -math.sin(az)))
    b = Vector(base)
    mid, tip = b + d * length * 0.55 + Vector((0, rise, 0)), b + d * length + Vector((0, rise - drop, 0))
    L, R = mid + s * width / 2 - Vector((0, width * 0.22, 0)), mid - s * width / 2 - Vector((0, width * 0.22, 0))
    return [[b, L, mid], [L, tip, mid], [mid, tip, R], [b, mid, R]]


def flower_pot():
    m = Model("flower_pot")
    clay = lambda v: mix(0x84452E, 0xA65C3E, v.y / 0.22)
    m.lathe((0, 0, 0), [(0.112, 0), (0.12, 0.01), (0.147, 0.195), (0.172, 0.2), (0.18, 0.285), (0.17, 0.295), (0.152, 0.288), (0.15, 0.255)], clay, "flat", segments=12, caps=False)
    m.lathe((0, 0, 0), [(0.151, 0.262), (0, 0.285)], SOIL, "soil", segments=12, caps=False)
    rng = m.rng
    green = lambda v: mix(0x2F5229, 0x5F8C49, (math.hypot(v.x, v.z) / 0.19) * 0.7 + (v.y - 0.3) * 0.9)
    tiers = ((7, 0.28, 0.165, 0.1, 0.1, 0.07), (6, 0.33, 0.16, 0.09, 0.14, 0.05), (5, 0.38, 0.12, 0.08, 0.17, 0.01))
    for t, (n, y, l, w, up, drop) in enumerate(tiers):
        for i in range(n):
            az = TAU * (i + 0.5 * (t % 2)) / n + rng.uniform(-0.15, 0.15)
            quads(m, leaf((0, y, 0), az, l * rng.uniform(0.98, 1.1), w, up * rng.uniform(0.9, 1.1), drop), green, "flat", two=True, jitter=0.12)
    # Three cream daisies.
    for x, y, z, r in ((0.02, 0.635, 0.0, 0.06), (-0.085, 0.575, -0.075, 0.05), (0.09, 0.56, -0.065, 0.048)):
        n = Vector((x * 1.6, 0.16, z * 1.6 - 0.05)).normalized()
        c = Vector((x, y, z))
        rod(m, (x * 0.2, 0.34, z * 0.2), c, 0.009, 0x46683A, seg=3)
        turn(m, c - n * 0.008, c + n * 0.01, [(0, 0.012), (1, r)], CREAM, seg=7, caps=(True, True), smooth=False)
        turn(m, c + n * 0.008, c + n * 0.024, [(0, r * 0.45), (1, r * 0.25)], 0xC9A245, seg=5, caps=(False, True))
    return m


def table_lamp():
    m = Model("table_lamp")
    m.lathe((0, 0, 0), [(0.105, 0), (0.11, 0.014), (0.1, 0.03), (0.06, 0.036)], DARK, "flat", segments=12)
    glaze = lambda v: mix(0x33506A, 0x5D7F9A, (v.y - 0.04) / 0.16)
    m.lathe((0, 0, 0), [(0.045, 0.034), (0.052, 0.045), (0.085, 0.1), (0.082, 0.15), (0.045, 0.21), (0.03, 0.235)], glaze, "flat", segments=12, caps=False)
    m.lathe((0, 0, 0), [(0.034, 0.232), (0.034, 0.248), (0.016, 0.256), (0.014, 0.37)], BRASS, "metal", segments=7, caps=False)
    # Shade: open below and above, with a darker band at both edges.
    cloth = lambda v: 0xD9C9A0
    m.lathe((0, 0, 0), [(0.167, 0.345), (0.102, 0.525)], cloth, "fabric", segments=12, caps=False)
    m.lathe((0, 0, 0), [(0.094, 0.522), (0.159, 0.347)], 0xE0CFA2, "flat", segments=12, caps=False, fix_normals=False)
    m.lathe((0, 0, 0), [(0.158, 0.336), (0.171, 0.336), (0.166, 0.36)], BRICK, "fabric", segments=12, caps=False)
    m.lathe((0, 0, 0), [(0.108, 0.516), (0.104, 0.531), (0.093, 0.531)], BRICK, "fabric", segments=12, caps=False)
    for a in range(3):
        b = TAU * a / 3
        rod(m, (0, 0.5, 0), (math.cos(b) * 0.1, 0.52, math.sin(b) * 0.1), 0.007, BRASS, seg=3)
    m.lathe((0, 0, 0), [(0.016, 0.37), (0.03, 0.4), (0.032, 0.44), (0.012, 0.48), (0.012, 0.52), (0.018, 0.53), (0, 0.542)], lambda v: BRASS if v.y > 0.475 or v.y < 0.38 else 0xE2DAC4, "flat", segments=6, caps=False)
    return m


def bucket():
    m = Model("bucket")
    zinc = lambda v: mix(ZINC_DARK, ZINC, 0.25 + v.y / 0.2)
    m.lathe((0, 0, 0), [(0.118, 0), (0.127, 0.0), (0.127, 0.022), (0.121, 0.028), (0.142, 0.185), (0.15, 0.195), (0.145, 0.208), (0.155, 0.285), (0.17, 0.288), (0.17, 0.305), (0.152, 0.305), (0.112, 0.03), (0, 0.03)],
            zinc, "metal", segments=12)
    for s in (-1, 1):
        block(m, (s * 0.157, 0.27, 0), (0.02, 0.066, 0.05), IRON, "metal")
    wire(m, [(-0.163, 0.285, 0)] + [(x, y, 0) for x, y in arc(6, 170, 10, 0.158, 0.108, 0, 0.293)] + [(0.163, 0.285, 0)], 0.0095, IRON, seg=4)
    turn(m, (-0.055, 0.398, 0), (0.055, 0.398, 0), [(0, 0.013), (0.2, 0.019), (0.8, 0.019), (1, 0.013)], HONEY, "planks")
    return m


def paint_can():
    m = Model("paint_can")
    m.lathe((0, 0, 0), [(0.113, 0), (0.121, 0.003), (0.121, 0.014), (0.115, 0.02), (0.115, 0.2), (0.122, 0.206), (0.122, 0.224), (0.104, 0.224), (0.102, 0.208)], 0xB9B5A8, "metal", segments=12)
    m.lathe((0, 0, 0), [(0.103, 0.21), (0, 0.21)], 0x456B8A, "flat", segments=12, caps=False)
    m.lathe((0, 0, 0), [(0.1175, 0.05), (0.1175, 0.14)], CREAM, "flat", segments=12, caps=False)
    m.lathe((0, 0, 0), [(0.1185, 0.065), (0.1185, 0.1)], 0x3D5F7A, "flat", segments=12, caps=False)
    # Paint that ran over the rim.
    for deg, w, y in ((-75, 0.03, 0.1), (-58, 0.024, 0.15), (-105, 0.026, 0.13), (40, 0.03, 0.12)):
        a = math.radians(deg)
        o, t = Vector((math.cos(a), 0, math.sin(a))), Vector((-math.sin(a), 0, math.cos(a))) * w / 2
        up = lambda r, h: o * r + Vector((0, h, 0))
        quads(m, [[up(0.104, 0.2255) + t, up(0.104, 0.2255) - t, up(0.1255, 0.2255) - t, up(0.1255, 0.2255) + t],
                  [up(0.1255, 0.2255) + t, up(0.1255, 0.2255) - t, up(0.1225, y + 0.02) - t * 0.8, up(0.1225, y + 0.02) + t * 0.8],
                  [up(0.1225, y + 0.02) + t * 0.8, up(0.1225, y + 0.02) - t * 0.8, up(0.12, y)]], 0x4B7494, two=True)
    # Brush left across the top, bail hanging at the back.
    q = 0.5
    put = lambda l: (math.cos(q) * l, 0.233, -math.sin(q) * l)
    plate_ = lambda l, size, c, s="flat": block(m, put(l), size, c, s, rot=(0, q, 0))
    plate_(-0.035, (0.13, 0.016, 0.022), HONEY, "planks")
    plate_(0.05, (0.04, 0.02, 0.05), ZINC, "metal")
    plate_(0.095, (0.05, 0.018, 0.05), 0x3D5F7A, "fabric")
    for s in (-1, 1):
        block(m, (s * 0.12, 0.178, 0), (0.014, 0.026, 0.026), ZINC_DARK, "metal")
    wire(m, [(x, 0.178 - 0.075 * math.sin(math.radians(d)), z) for d, (x, z) in ((d, (math.cos(math.radians(d)) * 0.126, math.sin(math.radians(d)) * 0.128)) for d in (0, 36, 72, 108, 144, 180))], 0.007, IRON, seg=4)
    return m


def oil_lantern():
    m = Model("oil_lantern")
    m.lathe((0, 0, 0), [(0.094, 0), (0.1, 0.008), (0.1, 0.045), (0.082, 0.066), (0.048, 0.074), (0.048, 0.098)], RED, "metal", segments=10)
    m.lathe((0, 0, 0), [(0.06, 0.094), (0.06, 0.106), (0.04, 0.112)], BRASS, "metal", segments=10, caps=False)
    glass = lambda v: mix(0xB8BDA6, 0x6B6A60, (v.y - 0.16) / 0.09)  # sooty at the top
    m.lathe((0, 0, 0), [(0.042, 0.106), (0.066, 0.14), (0.07, 0.175), (0.058, 0.22), (0.042, 0.25)], glass, "flat", segments=10, caps=False)
    m.lathe((0, 0, 0), [(0.05, 0.243), (0.078, 0.248), (0.05, 0.278), (0.034, 0.284), (0.045, 0.305), (0.02, 0.322), (0, 0.325)], RED, "metal", segments=10)
    for s in (-1, 1):  # air tubes up both sides
        wire(m, [(s * 0.082, 0.05, 0), (s * 0.091, 0.1, 0), (s * 0.091, 0.23, 0), (s * 0.05, 0.268, 0)], 0.0095, 0x74301F, seg=5)
    wire(m, [(x, y, 0) for x, y in arc(7, 180, 0, 0.09, 0.145, 0, 0.255)], 0.0075, IRON, seg=4)
    turn(m, (0.052, 0.062, -0.045), (0.062, 0.084, -0.054), [(0, 0.016), (1, 0.014)], BRASS, "metal", caps=(False, True))
    return m


def wash_basin():
    m = Model("wash_basin")
    zinc = lambda v: mix(ZINC_DARK, 0x959C9E, 0.3 + v.y / 0.2)
    m.lathe((0, 0, 0), [(0.3, 0), (0.32, 0.012), (0.345, 0.1), (0.354, 0.108), (0.352, 0.12), (0.375, 0.205), (0.4, 0.21), (0.398, 0.232), (0.366, 0.228), (0.352, 0.165)], zinc, "metal", segments=14, caps=False)
    m.lathe((0, 0, 0), [(0.356, 0.182), (0.2, 0.184), (0, 0.183)], lambda v: mix(0x5F7276, 0x46565B, math.hypot(v.x, v.z) / 0.35), "flat", segments=14, caps=False, ao=False)
    for s in (-1, 1):
        wire(m, [(s * 0.352, 0.125, -0.07), (s * 0.4, 0.135, -0.055), (s * 0.4, 0.135, 0.055), (s * 0.352, 0.125, 0.07)], 0.011, IRON, seg=5)
    # Suds, and a cloth hung over the rim.
    for x, z, r in ((-0.1, 0.1, 0.11), (-0.2, 0.02, 0.075), (-0.02, 0.19, 0.07)):
        m.lathe((x, 0.18, z), [(r, 0), (r * 0.8, 0.018), (r * 0.4, 0.034), (0, 0.038)], 0xB4BAB4, "flat", segments=7, caps=False, smooth_angle=80, ao=False)
    path = ((0.31, 0.19), (0.362, 0.232), (0.392, 0.242), (0.412, 0.222), (0.396, 0.09))
    out, a0 = [], -1.05
    for r, y in path:
        out.append([Vector((math.cos(a0 + d) * r, y, math.sin(a0 + d) * r)) for d in (-0.2, 0.0, 0.21)])
    strips = [[a[i], b[i], b[i + 1], a[i + 1]] for a, b in zip(out, out[1:]) for i in range(2)]
    n = (strips[0][1] - strips[0][0]).cross(strips[0][3] - strips[0][0])
    quads(m, strips if n.y > 0 else [q[::-1] for q in strips], BLUE, "fabric")
    quads(m, [q[::-1] if n.y > 0 else q for q in strips[-2:]], BLUE, "fabric")
    return m


# ---- one-offs -------------------------------------------------------------------------------------
def rubber_boot():
    m = Model("rubber_boot")
    rubber = lambda v: mix(0x34463A, 0x4E6650, 0.2 + v.y * 0.9)
    # Leg, ankle, instep and toe in one skin; the leg is hollow at the top.
    limb(m, [(0.06, 0.79, -90, 0.15, 0.134), (0.063, 0.56, -90, 0.145, 0.127), (0.066, 0.36, -88, 0.14, 0.12), (0.052, 0.25, -68, 0.155, 0.12), (0.018, 0.185, -42, 0.17, 0.124),
             (-0.075, 0.145, -14, 0.122, 0.134), (-0.2, 0.128, 0, 0.098, 0.142), (-0.3, 0.115, 4, 0.082, 0.13), (-0.355, 0.1, 8, 0.05, 0.085)], rubber, "flat", seg=10, caps=(False, True))
    limb(m, [(0.06, 0.775, 90, 0.156, 0.14), (0.06, 0.785, 90, 0.168, 0.15), (0.06, 0.815, 90, 0.168, 0.15), (0.06, 0.822, 90, 0.15, 0.134), (0.06, 0.62, 90, 0.13, 0.115)],
         lambda v: 0x7C8A62 if v.y > 0.76 else 0x1C201B, "flat", seg=10, caps=(False, True), flip=True)
    sole = [(0.0, -0.378), (0.085, -0.355), (0.138, -0.285), (0.148, -0.18), (0.125, -0.06), (0.118, 0.06), (0.122, 0.15), (0.075, 0.215), (0, 0.23)]
    sole += [(-x, z) for x, z in reversed(sole[1:-1])]
    plan(m, sole, 0.034, 0.036, 0x7A6A4C, "flat")
    fore = [p for p in sole if p[1] < -0.05]
    heel = [p for p in sole if p[1] > 0.05]
    plan(m, fore, 0, 0.034, IRON, "flat", caps=(True, False))
    plan(m, heel, 0, 0.034, IRON, "flat", caps=(True, False))
    # Pull loop at the back.
    wire(m, [(-0.035, 0.75, 0.2), (-0.03, 0.8, 0.226), (0.03, 0.8, 0.226), (0.035, 0.75, 0.2)], 0.011, 0x7C8A62, "flat", seg=4)
    return m


def birdhouse():
    m = Model("birdhouse")
    bar(m, (0, 0.03, 0), (0.5, 0.06, 0.085), DARK, "planks", b=0.012)
    bar(m, (0, 0.032, 0), (0.085, 0.06, 0.5), DARK, "bark", axis="z", b=0.012)
    bar(m, (0, 0.72, 0), (0.07, 1.33, 0.07), OAK, "bark", axis="y", b=0.013, caps=(False, False))
    for s in (-1, 1):
        block(m, (s * 0.085, 0.125, 0), (0.035, 0.2, 0.035), DARK, "bark", rot=(0, 0, s * 0.75))
        block(m, (0, 0.125, s * 0.085), (0.035, 0.2, 0.035), DARK, "bark", rot=(-s * 0.75, 0, 0))
    # A little barn: boards, floor ledge, shingled red roof.
    front(m, [(-0.115, 1.39), (0.115, 1.39), (0.125, 1.6), (0, 1.69), (-0.125, 1.6)], 0, 0.235, 0xB9A98C, "bark")
    bar(m, (0, 1.382, -0.005), (0.28, 0.026, 0.28), DARK, "planks", b=0.007)
    ang = math.atan2(0.09, 0.125)
    for s in (-1, 1):
        for i, (d, l) in enumerate(((0.153, 0.305), (0.098, 0.295), (0.043, 0.305))):
            c = Vector((s * d * math.cos(ang), 1.716 - d * math.sin(ang) + i * 0.002, 0))
            block(m, c, (0.07, 0.022, l), (0x7A3024, 0x883829, 0x92402F)[i], "bark", rot=(0, 0, -s * (ang - 0.09)))
    bar(m, (0, 1.728, 0), (0.05, 0.024, 0.315), 0x6A2A20, "bark", axis="z", b=0.009)
    # Round door with a cream ring, perch, and straw poking out.
    turn(m, (0, 1.535, -0.11), (0, 1.535, -0.128), [(0, 0.062), (1, 0.058), (0.9, 0.042)], CREAM, seg=10, caps=(False, False))
    turn(m, (0, 1.535, -0.11), (0, 1.535, -0.1205), [(0, 0.045), (1, 0.045)], HOLE, seg=10, caps=(False, True))
    rod(m, (0, 1.445, -0.115), (0, 1.445, -0.19), 0.011, DARK, seg=5, caps=(False, True))
    for x, a in ((-0.018, -0.5), (0.004, 0.15), (0.022, 0.7)):
        rod(m, (x, 1.503, -0.115), (x + a * 0.05, 1.488, -0.165), 0.004, STRAW, seg=3)
    # Ivy climbing the post.
    lv = []
    for i, (y, az) in enumerate(((0.27, 2.6), (0.35, 4.0), (0.43, 1.7), (0.52, 3.3), (0.61, 5.0), (0.7, 2.4), (0.8, 3.6))):
        d = Vector((math.sin(az), 0, math.cos(az))) * 0.03
        lv += leaf((d.x, y, d.z), az, 0.085, 0.085, 0.015, 0.075)
    quads(m, lv, LEAF, two=True)
    return m


def ladder():
    m = Model("ladder")
    for s in (-1, 1):
        bar(m, (s * 0.222, 0.866, -0.12), (0.05, 1.735, 0.065), OAK, "bark", axis="y", b=0.01, rot=(0.16, 0, 0))
        bar(m, (s * 0.2, 0.846, 0.165), (0.046, 1.69, 0.05), DARK, "bark", axis="y", b=0.009, rot=(-0.18, 0, 0))
        # Iron spreader and the hinge under the cap.
        block(m, (s * 0.218, 0.64, 0.035), (0.012, 0.024, 0.34), IRON, "metal")
        plate(m, (s * 0.25, 1.62, 0.0), "+x" if s > 0 else "-x", 0.07, 0.07, 0.012, IRON, "metal", b=0.006)
    for i, y in enumerate((0.35, 0.7, 1.05, 1.4)):
        z = -0.12 - (0.87 - y) * 0.161
        bar(m, (0, y, z), (0.395, 0.04, 0.14), (HONEY, OAK)[i % 2], "planks", b=0.01, caps=(False, False))
        rod(m, (-0.2, y - 0.03, z), (0.2, y - 0.03, z), 0.008, IRON, "metal", seg=4)
    for y in (0.4, 1.0):
        z = 0.165 - (y - 0.846) * 0.182
        bar(m, (0, y, z), (0.36, 0.05, 0.024), DARK, "planks", b=0.007, caps=(False, False))
    m.box((0, 1.728, 0.02), (0.5, 0.05, 0.225), HONEY, "planks", bevel=0.012)
    # Old paint: drips on the cap and a step.
    for x, y, z, w, d in ((0.1, 1.7545, 0.03, 0.11, 0.08), (-0.09, 1.4215, -0.03, 0.09, 0.07)):
        ring = [Vector((x + math.cos(a) * w / 2 * r, y, z - math.sin(a) * d / 2 * r)) for a, r in ((TAU * i / 7, (1, 0.75, 1.1, 0.8, 1, 0.7, 1.05)[i]) for i in range(7))]
        quads(m, [ring], CREAM, to=(0, 1, 0), ao=False)
    quads(m, [[Vector((x, y, -0.0945)) for x, y in ((0.075, 1.742), (0.13, 1.742), (0.12, 1.69), (0.108, 1.665), (0.098, 1.7), (0.085, 1.68))]], CREAM, two=True)
    return m


def rocking_horse():
    m = Model("rocking_horse")
    coat = lambda v: mix(0xB5A98F, 0xDCD2BE, (v.y - 0.15) * 1.6)
    for s in (-1, 1):
        rocker(m, s * 0.138, 0.49, 0.024, 0.12, 0.048, 0.04, BRICK)
    for z in (-0.38, 0.38):
        bar(m, (0, 0.128, z), (0.3, 0.026, 0.075), HONEY, "planks", b=0.007)
    limb(m, [(0.325, 0.6, 0, 0.045, 0.045), (0.285, 0.59, 0, 0.1, 0.092), (0.12, 0.575, 0, 0.106, 0.105), (-0.1, 0.575, 0, 0.104, 0.103), (-0.25, 0.6, 0, 0.115, 0.1), (-0.315, 0.615, 0, 0.06, 0.055)], coat, "flat")
    limb(m, [(-0.17, 0.63, 60, 0.12, 0.078), (-0.255, 0.77, 62, 0.088, 0.06), (-0.3, 0.9, 65, 0.072, 0.052), (-0.31, 0.965, 70, 0.05, 0.042)], coat, "flat", caps=(False, True))
    limb(m, [(-0.262, 1.0, -32, 0.045, 0.04), (-0.3, 0.98, -32, 0.072, 0.06), (-0.385, 0.922, -32, 0.056, 0.05), (-0.46, 0.873, -32, 0.05, 0.047), (-0.498, 0.848, -32, 0.03, 0.032)],
         lambda v: 0x8C7766 if v.z < -0.45 else coat(v), "flat")
    for s in (-1, 1):
        loft(m, [[Vector((s * 0.018, 1.02, -0.275)), Vector((s * 0.05, 1.005, -0.275)), Vector((s * 0.036, 1.01, -0.3))], [Vector((s * 0.043, 1.072, -0.285))]], coat, caps=(False, False), smooth=False)
        turn(m, (s * 0.05, 0.965, -0.335), (s * 0.063, 0.967, -0.338), [(0, 0.014), (1, 0.009)], HOLE, seg=5, caps=(False, True), ao=False)
        for z in (-1, 1):
            hip, foot = Vector((s * 0.07, 0.55, z * 0.21)), Vector((s * 0.128, 0.09, z * 0.285))
            turn(m, foot.lerp(hip, 0.13), hip, [(0, 0.024), (0.45, 0.028), (1, 0.05)], coat, caps=(False, False))
            turn(m, foot, foot.lerp(hip, 0.15), [(0, 0.036), (1, 0.027)], IRON, caps=(False, True))
    # Yarn mane and tail.
    side(m, [(-0.345, 0.985), (-0.335, 1.035), (-0.27, 1.058), (-0.215, 1.0), (-0.205, 0.95), (-0.17, 0.9), (-0.165, 0.845), (-0.125, 0.8), (-0.125, 0.735), (-0.09, 0.69), (-0.18, 0.68), (-0.24, 0.85), (-0.27, 0.98)], 0, 0.04, IRON, "fabric")
    m.tube([(0, 0.62, 0.31), (0, 0.64, 0.375), (0, 0.56, 0.43), (0, 0.44, 0.44), (0, 0.38, 0.47)], [0.02, 0.028, 0.038, 0.032, 0.006], IRON, "fabric", segments=4)
    # Saddle on a blanket, rein, and the wooden grip through the neck.
    arch = lambda r, a: arc(8, a, 180 - a, r, r, 0, 0.576)
    front(m, arch(0.121, -25) + arch(0.1, -25)[::-1], 0.01, 0.27, HONEY, "fabric")
    front(m, arch(0.139, 5) + arch(0.115, 5)[::-1], 0.01, 0.19, BRICK, "fabric")
    turn(m, (-0.135, 0.86, -0.29), (0.135, 0.86, -0.29), [(0, 0.015), (1, 0.015)], HONEY)
    return m


MODELS = [chair(), table(), flower_pot(), table_lamp(), bucket(), stool(), rocking_chair(), oil_lantern(), paint_can(),
          cupboard(), cupboard_door(-1), cupboard_door(1), rocking_horse(), grandfather_clock(), clock_pendulum(),
          milking_stool(), milk_crate(), wash_basin(), rubber_boot(), toolbox(), toolbox_lid(), birdhouse(), crate(),
          wooden_box(), ladder(), bench()]
for model in MODELS:
    model.drop_hidden()
bundle("props/props-house", MODELS)

if os.environ.get("PREVIEW"):
    import bpy
    bpy.data.materials["farm"].use_backface_culling = True  # as in the game: shows faces turned the wrong way

    def joined(*names):
        out = Model(names[0])
        out.faces = [f for n in names for m in MODELS if m.name == n for f in m.faces]
        return out
    sheets = [
        [joined("chair"), joined("rocking_chair"), joined("table"), joined("rocking_horse"), joined("bench"), joined("ladder"), joined("cupboard", "cupboard.door_l", "cupboard.door_r"), joined("grandfather_clock", "grandfather_clock.pendulum")],
        [joined("crate"), joined("wooden_box"), joined("wash_basin"), joined("rubber_boot"), joined("toolbox", "toolbox.lid"), joined("milk_crate"), joined("stool"), joined("birdhouse")],
        [joined("flower_pot"), joined("table_lamp"), joined("bucket"), joined("oil_lantern"), joined("paint_can"), joined("milking_stool"), joined("stool"), joined("milk_crate")],
    ]
    for i, s in enumerate(sheets):
        preview(s, os.environ["PREVIEW"].replace(".png", f"{i}.png"), size=(1800, 1000), cols=4)
