"""
Machinery, round sites and yard fixtures -> environment/machinery.glb (docs/ASSET_PIPELINE.md).

    blender -b --factory-startup -P blender/scripts/models/machinery.py
    PREVIEW=<dir> blender ...     also renders contact sheets of every group into <dir>

Every model stands where the shapes it replaces stand (shared/src/map/farm/*.ts, furniture.ts, truck.ts):
same origin, same bounds within 8 cm, front (the side players use) to -Z.
"""
import sys, os; sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import math
import bmesh
from mathutils import Matrix, Vector, noise
from niddy import Model as NiddyModel, bundle, preview

PI = math.pi
# Palette C (furniture.ts) and tones mixed from it.
PLANK, PLANK_D, METAL, RUST, DARK, HOOP = 0x7a5a3a, 0x5a4028, 0x6c7378, 0x7b4a2e, 0x2a2624, 0x3b3936
RED, RED_D, CREAM, HAY, ROOF, STONE = 0x8a3a24, 0x6e2c1c, 0xb9b2a4, 0xc9a245, 0x3d3434, 0x5d5a55
BRASS, RUBBER, LENS, RUSTY, SILO, BARREL = 0xa8862e, 0x24211f, 0xffc46b, 0x6b4128, 0x8f9294, 0x6e4a2c
SOOT, TRUCK, PRIMER, ODD_DOOR, LEVER, TAPE = 0x1f1c1a, 0x3e5560, 0x6a6864, 0x6b6a45, 0xb3261e, 0x9a9c98


# ---- helpers ---------------------------------------------------------------------------------
def overlap(p, q, n):
    """Area two convex faces share, seen along `n`."""
    u = n.orthogonal().normalized()
    w = n.cross(u)
    flat = lambda f: [(v.dot(u), v.dot(w)) for v in f]
    a, b = flat(p), flat(q)
    if min(x for x, _ in a) >= max(x for x, _ in b) or min(x for x, _ in b) >= max(x for x, _ in a) or min(y for _, y in a) >= max(y for _, y in b) or min(y for _, y in b) >= max(y for _, y in a):
        return 0
    side = lambda s, e, v: (e[0] - s[0]) * (v[1] - s[1]) - (e[1] - s[1]) * (v[0] - s[0])
    for s, e in zip(b, b[1:] + b[:1]):
        out = []
        for c, d in zip(a, a[1:] + a[:1]):
            k, l = side(s, e, c), side(s, e, d)
            if k >= 0:
                out.append(c)
            if k * l < 0:
                t = k / (k - l)
                out.append((c[0] + (d[0] - c[0]) * t, c[1] + (d[1] - c[1]) * t))
        a = out
        if len(a) < 3:
            return 0
    return abs(sum(c[0] * d[1] - d[0] * c[1] for c, d in zip(a, a[1:] + a[:1]))) / 2


class Model(NiddyModel):
    """niddy's Model with thrifty boxes: only blocks get all twelve edges bevelled (44 triangles). Beams and
    boards are bevelled along their length (28), and what is too small to show a bevel stays plain (12)."""

    def box(self, pos, size, color, surface="flat", bevel=0.01, rot=(0, 0, 0), taper=1.0, segments=1, **k):
        small, _, long = sorted(size)
        if surface == "planks" and size[1] == long and abs(rot[0]) + abs(rot[2]) < 0.3:
            surface = "boards"  # upright timber: the grain and seams run up it
        if bevel <= 0 or long < 0.14 or small < 0.028 or taper != 1.0:
            return super().box(pos, size, color, surface, 0 if taper == 1.0 else bevel, rot, taper, segments, **k)
        if small >= 0.2:
            return super().box(pos, size, color, surface, bevel, rot, taper, segments, **k)
        ax = max(range(3), key=lambda i: size[i])
        u, v = [i for i in range(3) if i != ax]
        a, b, c = size[u] / 2, size[v] / 2, min(bevel, small * 0.3)
        outline = [(a - c, -b), (a, -b + c), (a, b - c), (a - c, b), (-a + c, b), (-a, b - c), (-a, -b + c), (-a + c, -b)]
        bm = bmesh.new()
        ends = []
        for s in (-1, 1):
            ends.append([])
            for p, q in outline:
                co = [0, 0, 0]
                co[ax], co[u], co[v] = s * size[ax] / 2, p, q
                ends[-1].append(bm.verts.new(co))
        wear = bm.faces.layers.int.new("wear")
        for i in range(8):
            j = (i + 1) % 8
            bm.faces.new((ends[0][i], ends[0][j], ends[1][j], ends[1][i]))[wear] = 1 - i % 2
        bm.faces.new(ends[0]); bm.faces.new(ends[1])
        return self.add(bm, color, surface, pos, rot, **k)

    def tube(self, path, radius, color, surface="flat", segments=6, closed=False, smooth=True, **k):
        """Thin rods get four sides: smooth shading hides it."""
        thin = (max(radius) if isinstance(radius, (list, tuple)) else radius) < 0.031
        return super().tube(path, radius, color, surface, min(segments, 4) if thin else segments, closed, smooth, **k)


    # ---- finishing: which part each face came from, so that touching parts can be told apart
    def add(self, *a, **k):
        super().add(*a, **k)
        return self._tag()

    def merge(self, other, pos=(0, 0, 0), rot=(0, 0, 0), scale=1.0):
        super().merge(other, pos, rot, scale)
        return self._tag(getattr(other, "part", None))

    def _tag(self, parts=None):
        part = self.__dict__.setdefault("part", [])
        new, base = len(self.faces) - len(part), max(part, default=-1) + 1
        part += [base + q for q in parts] if parts else [base] * new
        return self

    def finish(self, stands):
        """Two parts that meet in one plane would flicker: the smaller one is moved out by a hair. stands: a
        fixture on the ground, whose underside and buried faces go."""
        self._apart()
        if stands:
            keep = [i for i, f in enumerate(self.faces) if not (f[5].y < -0.99 and max(abs(v.y) for v in f[0]) < 0.004)]
            self.faces = [self.faces[i] for i in keep]
        return self.drop_hidden(ground=stands, least=2 if stands else 1)

    def _apart(self, hair=0.0014, near=0.0009):
        faces, part = self.faces, self.part
        weight = {}
        for f, q in zip(faces, part):
            weight[q] = weight.get(q, 0) + sum(((b - f[0][0]).cross(c - f[0][0])).length for b, c in zip(f[0][1:], f[0][2:])) / 2
        for _ in range(12):
            planes, move = {}, {}
            for i, f in enumerate(faces):
                n, d = f[5], f[5].dot(f[0][0])
                for e in {math.floor((d - near) / 0.01), math.floor((d + near) / 0.01)}:
                    planes.setdefault((round(n.x, 1), round(n.y, 1), round(n.z, 1), e), []).append(i)
            for ids in planes.values():
                for x, i in enumerate(ids):
                    for j in ids[x + 1:]:
                        a, b = part[i], part[j]
                        if a == b or a in move or b in move or faces[i][5].dot(faces[j][5]) < 0.9998:
                            continue
                        n = faces[i][5]
                        if abs(n.dot(faces[j][0][0] - faces[i][0][0])) > near or overlap(faces[i][0], faces[j][0], n) < 2e-5:
                            continue
                        move[a if (weight[a], a) < (weight[b], b) else b] = n * hair
            if not move:
                return
            for i, q in enumerate(part):
                if q in move:
                    faces[i] = ([v + move[q] for v in faces[i][0]], *faces[i][1:])
        print("STILL TOUCHING", self.name, len(move))

    def arrays(self):
        """Vertices that differ in nothing one can see are shared: plain colour has no pattern to place, and
        shades of less than half a percent are the same."""
        verts, index = super().arrays()
        seen, out, to = {}, [], []
        for v in verts:
            if v[11] == 0:
                v = (*v[:9], 0.0, 0.0, 0)
            key = (*(round(x, 4) for x in v[:3]), *(round(x, 2) for x in v[3:6]), *(round(x * 200) for x in v[6:9]), round(v[9], 3), round(v[10], 3), v[11])
            if key not in seen:
                seen[key] = len(out)
                out.append(v)
            to.append(seen[key])
        return out, [to[i] for i in index]


def mix(a, b, t):
    t = max(0.0, min(1.0, t))
    return sum(round((a >> s & 255) * (1 - t) + (b >> s & 255) * t) << s for s in (16, 8, 0))


def worn(base, other=RUST, amount=0.5, scale=2.0, low=None):
    """Paint that gives way to rust in soft patches; `low`: (y0, y1) also rusts upwards from the ground."""
    def f(v):
        n = noise.noise(Vector(v) * scale + Vector((3.1, 7.7, 1.3))) * 0.5 + 0.5
        t = (n - (1 - amount)) * 3
        if low:
            t = max(t, 0.85 * (1 - (v[1] - low[0]) / (low[1] - low[0])))
        return mix(base, other, min(t, 0.85))
    return f


def loft(m, rings, color, surface="metal", caps=True, closed=False, smooth=True, **k):
    """Skin over rings of equally many points (each ring a closed outline): hoods, fenders, roofs."""
    bm = bmesh.new()
    rs = [[bm.verts.new(p) for p in r] for r in rings]
    n = len(rs[0])
    pairs = list(zip(rs, rs[1:])) + ([(rs[-1], rs[0])] if closed else [])
    for a, b in pairs:
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((a[i], a[j], b[j], b[i]))
    if caps and not closed:
        bm.faces.new(rs[0][::-1]); bm.faces.new(rs[-1])
    return m.add(bm, color, surface, smooth=smooth, **k)


def slabs(m, matrix, size, color, surface="flat", drop=(), **k):
    """Box placed by a matrix, without the faces named in drop (hidden ones: 'x-', 'y+'...)."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bm.normal_update()
    axis = {"x": 0, "y": 1, "z": 2}
    gone = [f for f in bm.faces for d in drop if f.normal[axis[d[0]]] * (1 if d[1] == "+" else -1) > 0.9]
    if gone:
        bmesh.ops.delete(bm, geom=gone, context="FACES")
    bm.transform(matrix @ Matrix.Diagonal((*size, 1)))
    bm.normal_update()
    return m.add(bm, color, surface, fix_normals=False, **k)


def arc(cx, cy, r, a0, a1, n, ry=None):
    ry = r if ry is None else ry
    return [(cx + math.cos(a0 + (a1 - a0) * i / n) * r, cy + math.sin(a0 + (a1 - a0) * i / n) * ry) for i in range(n + 1)]


def hump(w, y0, y1, r, n=3, crown=0.0):
    """Outline (x, y) of a hood: flat bottom at y0, rounded shoulders of radius r, top at y1, slightly crowned."""
    h = w / 2
    pts = [(-h, y0), (h, y0)] + arc(h - r, y1 - r - crown, r, 0, PI / 2, n) + ([(0, y1)] if crown else []) + arc(-h + r, y1 - r - crown, r, PI / 2, PI, n)
    return pts


def at_z(pts, z):
    return [(x, y, z) for x, y in pts]


def ring(m, pos, r, t, color, surface="metal", rot=(0, 0, 0), n=12, sides=5, **k):
    """A torus round the local Y axis."""
    rm = Matrix.Translation(pos) @ Matrix.Rotation(rot[0], 4, "X") @ Matrix.Rotation(rot[1], 4, "Y") @ Matrix.Rotation(rot[2], 4, "Z")
    return m.tube([rm @ Vector((math.cos(a) * r, 0, math.sin(a) * r)) for a in (math.tau * i / n for i in range(n))], t, color, surface, sides, closed=True, **k)


def disc(m, x, y, z, r, color, n=10):
    """One flat polygon facing -Z: lenses, gauge faces, holes."""
    bm = bmesh.new()
    bm.faces.new([bm.verts.new((x + math.cos(math.tau * i / n) * r, y - math.sin(math.tau * i / n) * r, z)) for i in range(n)])
    m.add(bm, color, "flat", ao=False, fix_normals=False)


def dial(m, x, y, z, r=0.06, turn=0.6):
    """A cream gauge facing -Z with a dark needle, its face at z."""
    m.cyl((x, y, z + 0.015), r * 1.2, 0.03, HOOP, "metal", 10, rot=(PI / 2, 0, 0), caps=False)
    disc(m, x, y, z, r * 1.2, HOOP)
    disc(m, x, y, z - 0.005, r, CREAM)
    d, q = Vector((math.sin(turn), math.cos(turn), 0)) * r, Vector((math.cos(turn), -math.sin(turn), 0)) * 0.009
    c = Vector((x, y, z - 0.01))
    m.cards([[c - d * 0.25 - q, c + d * 0.85 - q * 0.6, c + d * 0.85 + q * 0.6, c - d * 0.25 + q]], DARK)


def panel(m, y=0.72, z=-0.43, w=0.5, h=0.34):
    """The control panel every free-standing station shares: dark plate in a pale frame, two gauges, a
    yellow lever and switches. The frame is what is read from across a field."""
    m.box((0, y, z + 0.02), (w, h, 0.04), DARK, "metal", bevel=0.008)
    for sx in (-1, 1):
        m.box((sx * (w / 2 - 0.012), y, z - 0.004), (0.03, h + 0.03, 0.035), CREAM, "metal", bevel=0.006)
        m.box((0, y + sx * (h / 2 - 0.0), z - 0.004), (w - 0.03, 0.03, 0.035), CREAM, "metal", bevel=0.006)
    dial(m, -w * 0.26, y + h * 0.17, z - 0.012, 0.058, -0.7)
    dial(m, 0.0, y + h * 0.17, z - 0.012, 0.045, 0.5)
    m.box((w * 0.3, y, z - 0.004), (0.05, h * 0.62, 0.012), HOOP, "metal", bevel=0)
    m.tube([(w * 0.3, y - 0.02, z), (w * 0.3, y + h * 0.2, z - 0.035)], 0.013, METAL, "metal", 5)
    m.cyl((w * 0.3, y + h * 0.22, z - 0.037), 0.026, 0.05, HAY, "flat", 7, rot=(0, 0, PI / 2))
    for i in range(3):
        m.box((-w * 0.33 + i * w * 0.17, y - h * 0.24, z - 0.012), (0.035, 0.055, 0.03), (BRASS, METAL, METAL)[i], "metal", bevel=0.004)


def lamp_seat(m, y, z):
    """The little bracket a station's state lamp stands on (the lamp itself is drawn by RoundView)."""
    m.cyl((0, y, z), 0.09, 0.04, HOOP, "metal", 8, top=0.07)


def skid(m, w=1.4, d=1.1, h=0.12, color=PLANK_D):
    """Two runners under cross planks."""
    for s in (-1, 1):
        m.box((0, h * 0.4, s * (d / 2 - 0.1)), (w, h * 0.8, 0.16), color, "planks", bevel=0.012)
    n = 4
    for i in range(n):
        x = (i - (n - 1) / 2) * (w - 0.08) / n
        m.box((x, h * 0.72, 0), ((w - 0.08) / n - 0.02, h * 0.5, d - 0.02), mix(color, PLANK, i % 2 * 0.4), "planks", bevel=0.01)


def stack(m, x, z, y0, y1, r=0.05):
    m.cyl((x, (y0 + y1 - 0.06) / 2, z), r, y1 - 0.06 - y0, worn(HOOP, RUST, 0.55, 5), "metal", 8, caps=False)
    m.cyl((x, y1 - 0.2, z), r * 1.35, 0.03, HOOP, "metal", 8)
    m.cyl((x, y1 - 0.065, z), r * 0.8, 0.012, SOOT, "flat", 8, ao=False)
    m.cyl((x + 0.02, y1 - 0.02, z), r * 1.25, 0.02, RUST, "metal", 8, rot=(0, 0, -0.5))  # rain flap


def barrel_x(m, pos, r, length, color, axis="x", seg=14, bevel=0.03, **k):
    m.cyl(pos, r, length, color, "metal", seg, bevel=bevel, rot=(0, 0, PI / 2) if axis == "x" else (PI / 2, 0, 0), **k)


# ---- wheels ----------------------------------------------------------------------------------
def wheel(name, r, w, rim, lugs=0, lug=0.035, seg=16, both=False, dish=0.05, slots=5, rimr=0.6, plain=False, slot_sides=None):
    """A wheel round its own Y axis (local +Y is the outside). lugs: chevron pairs of a drive tyre."""
    m = Model(name)
    h, tread = w / 2, r - (lug if lugs else 0)
    m.lathe((0, 0, 0), [(r * (rimr - 0.03), -h + 0.02), (r * 0.86, -h), (tread, -h + w * 0.1), (tread, h - w * 0.1), (r * 0.86, h), (r * (rimr - 0.03), h - 0.02)], RUBBER, "flat", seg, caps=False, jitter=0)
    for i in range(lugs):
        for s in (-1, 1):
            a = math.tau * (i + (0.25 if s > 0 else -0.25)) / lugs
            mat = Matrix.Rotation(-a, 4, "Y") @ Matrix.Translation((r - lug / 2 - 0.012, s * w * 0.21, 0)) @ Matrix.Rotation(s * 0.7, 4, "X")
            slabs(m, mat, (lug + 0.024, w * 0.52, 0.075), 0x35302c, "flat", drop=("x-",), jitter=0.08, ao=False)
    R = r * rimr
    face = [(R, h - 0.03), (R * 0.86, h - 0.02), (R * 0.8, h - dish), (R * 0.42, h - dish * 0.7), (R * 0.36, h - 0.005), (0, h + 0.012)]
    if plain:
        face = [face[0], face[2], face[4], face[5]]
    back = [(a, -b) for a, b in reversed(face)] if both else [(0, -h + 0.04), (R, -h + 0.04)]
    m.lathe((0, 0, 0), back + face, rim, "metal", seg, caps=False, smooth_angle=30)
    # Dark slots in the rim, so the turning shows.
    for side in slot_sides or ((1, -1) if both else (1,)):
        for i in range(slots):
            a = math.tau * i / slots
            mat = Matrix.Rotation(-a, 4, "Y") @ Matrix.Translation((R * 0.61, side * (h - dish * 0.82), 0))
            slabs(m, mat, (R * 0.2, 0.012, R * 0.3), SOOT, "flat", drop=("y-" if side > 0 else "y+", "x-", "x+"), ao=False)
    return m


def put_wheel(m, wh, x, y, z, turn=0.0, lean=0.0, steer=0.0):
    """Wheel on the side its x says, outside outwards."""
    s = 1 if x > 0 else -1
    q = Model("tmp"); q.merge(wh, rot=(0, turn, 0))
    p = Model("tmp"); p.merge(q, rot=(0, 0, -s * PI / 2 + lean))
    m.merge(p, pos=(x, y, z), rot=(0, steer, 0))


# ---- the tractors ----------------------------------------------------------------------------
def tractor_nose(m, z0, z1, w, y0, y1, paint, fine=True):
    """Radiator shell, grille and hood from the nose (z0) back to the dash (z1)."""
    n = 3 if fine else 2
    r = w * 0.3
    loft(m, [at_z(hump(w * 0.8, y0 + 0.03, y1 - 0.07, r * 0.8, n), z0 + 0.02), at_z(hump(w * 0.97, y0, y1 - 0.015, r, n), z0 + 0.09),
             at_z(hump(w * 1.02, y0, y1, r, n), z0 + 0.22), at_z(hump(w * 1.02, y0, y1, r, n), z0 + 0.3)], paint, "metal", smooth_angle=50)
    mid = y0 + (y1 - y0) * 0.38
    loft(m, [at_z(hump(w * 0.92, mid, y1 - 0.02, r, n), z0 + 0.28), at_z(hump(w * 0.96, mid, y1 - 0.01, r, n), (z0 + z1) / 2), at_z(hump(w * 1.0, mid, y1, r, n), z1)], paint, "metal", smooth_angle=50)
    # Grille: a dark mouth with pale upright bars and a centre strip up over the nose.
    gh, gy = (y1 - y0) * 0.66, y0 + (y1 - y0) * 0.45
    m.box((0, gy, z0 + 0.012), (w * 0.62, gh, 0.03), SOOT, "flat", bevel=0.01)
    k = 6 if fine else 4
    for i in range(k):
        x = (i - (k - 1) / 2) * w * 0.6 / k
        m.box((x, gy, z0 - 0.002), (0.022, gh * 0.94, 0.022), METAL if fine else RUST, "metal", bevel=0.004 if fine else 0)
    m.box((0, gy + gh * 0.52, z0 - 0.002), (w * 0.64, 0.035, 0.03), CREAM if fine else RUST, "metal", bevel=0.008)


def headlight(m, x, y, z, r, lens, stalk):
    m.lathe((x, y, z), [(0, -r * 1.1), (r * 0.6, -r * 0.8), (r, 0), (r, r * 0.25)], HOOP, "metal", 10, rot=(-PI / 2, 0, 0))
    disc(m, x, y, z - r * 0.29, r * 0.86, lens)
    if stalk:
        m.tube([(x, y, z + 0.02), stalk], 0.016, HOOP, "metal", 5)


def fender(m, x0, x1, cy, cz, R, a0, a1, paint, n=9, skirt=True):
    """Round mudguard over a rear wheel (x0 inside, x1 outside), closed towards the driver."""
    s = 1 if x1 > x0 else -1
    rings = []
    for i in range(n + 1):
        a = a0 + (a1 - a0) * i / n
        P = lambda x, r: (x, cy + math.sin(a) * r, cz - math.cos(a) * r)
        rings.append([P(x0, R), P(x1 - s * 0.05, R), P(x1, R - 0.05), P(x1 - s * 0.055, R - 0.025), P(x0, R - 0.025)])
    loft(m, rings, paint, "metal", smooth_angle=40)
    if skirt:
        edge = [(cy + math.sin(a0 + (a1 - a0) * i / n) * (R - 0.01), cz - math.cos(a0 + (a1 - a0) * i / n) * (R - 0.01)) for i in range(n + 1)]
        loft(m, [[(x0 + d, y, z) for y, z in edge] for d in (0, s * 0.02)], paint, "metal", smooth=False)


def engine(m, z0, z1, w, y0, y1, fine=True):
    """Block, head, manifold and pulley: seen from the side under the hood."""
    c, l = (z0 + z1) / 2, z1 - z0
    m.box((0, (y0 + y1) / 2, c), (w, y1 - y0, l), mix(HOOP, METAL, 0.25), "metal", bevel=0.02)
    if fine:
        for s in (-1, 1):
            for i in range(4):
                m.box((s * w / 2, y0 + (y1 - y0) * 0.62, z0 + l * (0.2 + i * 0.2)), (0.07, (y1 - y0) * 0.42, 0.07), DARK, "metal", bevel=0)
        m.tube([(w / 2 + 0.05, y1 - 0.06, z0 + l * 0.15), (w / 2 + 0.05, y1 - 0.06, z1 - l * 0.15)], 0.035, RUST, "metal", 6)
        m.cyl((-w / 2 - 0.05, y0 + 0.16, c + 0.1), 0.05, 0.2, BRASS, "metal", 8, bevel=0.012)  # oil filter


def tractor():
    m = Model("tractor")
    paint = worn(RED, RUSTY, 0.36, 2.4)
    tractor_nose(m, -1.74, 0.02, 0.66, 0.72, 1.43, paint)
    m.box((0, 1.437, -0.78), (0.05, 0.014, 1.5), RED_D, "metal", bevel=0.004)
    engine(m, -1.38, 0.0, 0.42, 0.5, 1.0)
    m.box((0, 0.62, 0.45), (0.36, 0.34, 1.1), DARK, "metal", bevel=0.03)  # gearbox
    m.box((0, 0.74, 0.98), (0.56, 0.5, 0.52), mix(DARK, HOOP, 0.5), "metal", bevel=0.05)  # rear axle housing
    barrel_x(m, (0, 0.75, 0.85), 0.13, 1.4, HOOP, seg=10, bevel=0)
    for s in (-1, 1):
        m.box((s * 0.23, 0.6, -0.85), (0.07, 0.12, 1.7), DARK, "metal", bevel=0.01)  # frame rails
    # Front axle: a cranked beam and kingpins.
    m.tube([(-0.56, 0.47, -1.3), (-0.3, 0.6, -1.3), (0.3, 0.6, -1.3), (0.56, 0.47, -1.3)], 0.045, HOOP, "metal", 6)
    for s in (-1, 1):
        m.cyl((s * 0.53, 0.5, -1.3), 0.04, 0.24, HOOP, "metal", 6)
        m.tube([(s * 0.3, 0.56, -0.7), (s * 0.5, 0.44, -1.22)], 0.02, HOOP, "metal", 5)
        headlight(m, s * 0.4, 1.2, -1.52, 0.1, LENS, (s * 0.28, 1.12, -1.42))
    # Exhaust stack with its silencer, and the air cleaner's cap on the other side.
    m.tube([(0.26, 0.98, -1.25), (0.3, 1.2, -1.25), (0.3, 2.28, -1.25)], 0.036, worn(HOOP, RUST, 0.6, 4), "metal", 8)
    m.lathe((0.3, 1.78, -1.25), [(0.036, -0.24), (0.072, -0.19), (0.072, 0.19), (0.036, 0.24)], worn(HOOP, RUST, 0.6, 5), "metal", 10, caps=False)
    m.cyl((0.31, 2.31, -1.235), 0.05, 0.016, RUST, "metal", 8, rot=(0.55, 0, 0))
    m.cyl((-0.17, 1.53, -1.0), 0.025, 0.24, HOOP, "metal", 6, caps=False)
    m.lathe((-0.17, 1.66, -1.0), [(0.06, -0.05), (0.075, 0.0), (0.05, 0.045), (0, 0.06)], RED_D, "metal", 10)
    m.cyl((0, 1.445, -1.5), 0.045, 0.05, METAL, "metal", 8)  # radiator cap
    # Dash, column, wheel. The wheel's face looks up and back at the driver.
    m.box((0, 1.27, 0.035), (0.44, 0.3, 0.05), DARK, "metal", bevel=0.02)
    for x in (-0.12, 0.12):
        m.cards([[(x + math.cos(a) * 0.045, 1.31 + math.sin(a) * 0.045, 0.064) for a in (math.tau * i / 8 for i in range(8))]], CREAM)
    c, tilt = Vector((0, 1.48, 0.12)), 0.5  # where a seated CharacterRig (drive) holds its hands
    axis = Vector((0, math.cos(tilt), math.sin(tilt)))
    m.tube([c - axis * 0.42, c], 0.026, HOOP, "metal", 6)
    ring(m, c, 0.24, 0.019, SOOT, "flat", rot=(tilt, 0, 0), n=14)
    side = axis.cross(Vector((1, 0, 0)))
    for i in range(3):
        a = PI / 2 + math.tau * i / 3
        m.tube([c, c + (Vector((1, 0, 0)) * math.cos(a) + side * math.sin(a)) * 0.24], 0.012, METAL, "metal", 4)
    m.cyl(c, 0.04, 0.03, HOOP, "metal", 8, rot=(tilt, 0, 0))
    # Platform either side of the gearbox, with pedals; the driver's boots hang down to it.
    for s in (-1, 1):
        m.box((s * 0.37, 0.66, 0.28), (0.46, 0.05, 0.62), worn(HOOP, RUST, 0.5, 5), "metal", bevel=0.012)
        m.box((s * 0.3, 0.8, 0.02), (0.09, 0.12, 0.025), METAL, "metal", bevel=0.006, rot=(-0.4, 0, 0))
        m.tube([(s * 0.3, 0.78, 0.0), (s * 0.22, 0.62, -0.12)], 0.014, HOOP, "metal", 4)
    m.tube([(0.1, 0.76, 0.36), (0.13, 1.0, 0.3), (0.17, 1.12, 0.34)], 0.014, METAL, "metal", 5)
    m.blob((0.17, 1.14, 0.34), (0.06, 0.06, 0.06), SOOT, "flat", 1, 0, smooth=True)
    # Pan seat on a leaf spring.
    m.tube([(0, 0.92, 1.02), (0, 1.02, 1.0), (0, 1.06, 0.8)], 0.03, HOOP, "metal", 5)
    m.lathe((0, 1.09, 0.72), [(0.0, -0.02), (0.18, -0.015), (0.27, 0.05), (0.17, 0.005), (0, 0.0)], worn(RED_D, HOOP, 0.5, 6), "metal", 12, caps=False)
    for sx in (-1, 1):
        m.tube([(sx * 0.17, 1.1, 0.92), (sx * 0.17, 1.42, 1.01)], 0.016, HOOP, "metal", 5)
    loft(m, [[(x, y, 1.0 + d - 0.35 * x * x) for d in (0, 0.03) for y in ((1.24, 1.5) if d == 0 else (1.5, 1.24))] for x in (-0.25, -0.1, 0.1, 0.25)], worn(RED_D, HOOP, 0.5, 6), "metal")
    for s in (-1, 1):
        fender(m, s * 0.6, s * 1.06, 0.75, 0.85, 0.845, 0.35, PI - 0.3, paint)
    # Canopy: four thin posts and a curved tin sheet.
    for s in (-1, 1):
        m.tube([(s * 0.55, 0.67, 0.1), (s * 0.55, 2.95, 0.1)], 0.024, DARK, "metal", 6)
        m.tube([(s * 0.55, 1.4, 1.3), (s * 0.55, 2.95, 1.3)], 0.024, DARK, "metal", 6)
        m.tube([(s * 0.55, 2.93, 0.0), (s * 0.55, 2.93, 1.4)], 0.022, DARK, "metal", 5)
    top = arc(0, 2.4, 1.12, PI / 2 + 0.64, PI / 2 - 0.64, 8, 0.64)
    under = [(x * 0.985, y - 0.03) for x, y in reversed(top)]
    loft(m, [at_z([(x, y + d) for x, y in top + under], z) for z, d in ((-0.06, -0.03), (0.02, 0), (0.7, 0), (1.38, 0), (1.46, -0.03))], worn(RED_D, RUST, 0.45, 2.2), "metal", smooth_angle=40)
    # Behind: drawbar, number plate, tail lamp, and a toolbox on the left fender.
    m.box((0, 0.42, 1.38), (0.1, 0.05, 0.7), HOOP, "metal", bevel=0.01)
    m.box((0.38, 1.36, 1.46), (0.07, 0.09, 0.05), 0x7a2a22, "flat", bevel=0.01)
    m.box((-0.5, 0.78, 0.15), (0.12, 0.18, 0.34), RED_D, "metal", bevel=0.015)
    big = wheel("rear", 0.75, 0.36, worn(BRASS, RUST, 0.35, 5), lugs=12, seg=16)
    small = wheel("front", 0.45, 0.22, worn(BRASS, RUST, 0.35, 5), seg=14, slots=4)
    for s in (-1, 1):
        put_wheel(m, big, s * 0.86, 0.75, 0.85, turn=0.4 * s)
        put_wheel(m, small, s * 0.69, 0.45, -1.3, turn=0.3)
    return m


def tractor_old():
    """A wreck: rust to the windows, a side panel gone, one front wheel folding under."""
    m = Model("tractor_old")
    paint = worn(mix(RED, RUSTY, 0.25), mix(RUST, DARK, 0.35), 0.6, 1.8, low=(0.4, 1.1))
    tractor_nose(m, -1.68, 0.42, 0.78, 0.7, 1.41, paint, fine=False)
    engine(m, -1.35, 0.35, 0.5, 0.52, 1.0, fine=False)
    m.box((-0.36, 0.96, -0.62), (0.04, 0.42, 1.0), paint, "metal", bevel=0.01, rot=(0, 0, 0.06))  # the side panel that is left
    m.box((0, 0.6, 0.7), (0.5, 0.4, 1.3), DARK, "metal", bevel=0.03)
    barrel_x(m, (0, 0.75, 1.0), 0.13, 1.4, HOOP, seg=8, bevel=0)
    m.tube([(-0.6, 0.45, -1.3), (0.6, 0.42, -1.3)], 0.05, RUST, "metal", 6)
    headlight(m, -0.42, 1.18, -1.5, 0.1, mix(CREAM, DARK, 0.5), (-0.3, 1.1, -1.4))
    m.tube([(0.42, 1.12, -1.42), (0.5, 0.98, -1.55), (0.49, 0.8, -1.56)], 0.014, DARK, "flat", 4)  # the wire of the other
    m.tube([(0.24, 1.3, -1.0), (0.24, 1.72, -1.0), (0.29, 1.98, -1.02)], 0.04, worn(HOOP, RUST, 0.8, 4), "metal", 7)
    # Cab: a tin lower half, pillars, blind dusty panes and a dished roof.
    cab = lambda w, y, z0, z1: [(-w, y, z0), (w, y, z0), (w, y, z1), (-w, y, z1)]
    loft(m, [cab(0.56, 0.8, 0.4, 1.4), cab(0.6, 0.95, 0.4, 1.4), cab(0.6, 1.56, 0.4, 1.4)], paint, "metal", smooth=False)
    glass = mix(DARK, 0x4a5a66, 0.55)
    loft(m, [cab(0.55, 1.56, 0.44, 1.36), cab(0.53, 2.4, 0.46, 1.34)], lambda v: mix(glass, CREAM, 0.28 * max(0, 1 - (v[1] - 1.56) * 2)), "flat", smooth=False)
    for sx in (-1, 1):
        for z in (0.44, 1.36):
            m.box((sx * 0.57, 1.97, z), (0.075, 0.86, 0.075), paint, "metal", bevel=0.012)
        m.box((sx * 0.585, 1.6, 0.9), (0.04, 0.06, 0.96), paint, "metal", bevel=0)
        m.box((sx * 0.62, 1.36, 0.62), (0.03, 0.035, 0.16), HOOP, "metal", bevel=0)
    m.box((0, 2.0, 0.42), (0.04, 0.8, 0.04), paint, "metal", bevel=0)
    m.box((0.2, 1.98, 0.415), (0.46, 0.4, 0.03), PLANK, "planks", bevel=0.008, rot=(0, 0, 0.1))  # boarded where the screen went
    loft(m, [[(x * w, y, 0.9 + z * w) for x, z in ((-0.63, -0.53), (0, -0.57), (0.63, -0.53), (0.65, 0), (0.63, 0.53), (0, 0.55), (-0.63, 0.53), (-0.65, 0))] for w, y in ((0.97, 2.39), (1.0, 2.42), (1.0, 2.46), (0.8, 2.51))], worn(DARK, RUST, 0.55, 2.5), "metal", smooth_angle=30)
    for s in (-1, 1):
        fender(m, s * 0.6, s * 1.0, 0.75, 1.0, 0.82, 0.5, PI - 0.75, paint, n=6, skirt=False)
    rust = worn(RUST, HOOP, 0.5, 5)
    big = wheel("rear", 0.75, 0.34, rust, lugs=9, seg=12, plain=True)
    small = wheel("front", 0.45, 0.24, rust, seg=10, slots=4, plain=True)
    for s in (-1, 1):
        put_wheel(m, big, s * 0.85, 0.75, 1.0, turn=0.7 * s)
    put_wheel(m, small, -0.7, 0.45, -1.3, steer=0.12)
    put_wheel(m, small, 0.7, 0.45, -1.3, steer=0.2, lean=0.12)
    return m


# ---- the pickup ------------------------------------------------------------------------------
def pontoon(m, x0, x1, cz, cy, ri, top, z_front, z_back, base, paint, n=10):
    """A pickup's fender: a swollen shell from x0 (at the body) to x1 (outside) with an arched cut-out for the wheel."""
    s = 1 if x1 > x0 else -1
    rings = []
    for i in range(n + 1):
        t = i / n
        a = PI * t
        iz, iy = cz - math.cos(a) * ri, max(base, cy + math.sin(a) * ri)
        # The outer line is a fuller curve than the wheel arch: superellipse from nose to tail.
        ca, sa = math.cos(a), math.sin(a)
        oz = (cz - z_front if ca > 0 else z_back - cz) * -math.copysign(abs(ca) ** 0.62, ca) + cz
        oy = base + (top - base) * abs(sa) ** 0.62
        lo = 0.55  # where the shoulder turns into the side
        rings.append([(x0, oy, oz), (x1 - s * 0.13, oy, oz), (x1 - s * 0.035, oy + (iy - oy) * 0.22, oz + (iz - oz) * 0.22), (x1, oy + (iy - oy) * lo, oz + (iz - oz) * lo),
                      (x1 - s * 0.01, iy, iz), (x1 - s * 0.05, iy + 0.015, iz), (x0, iy + 0.015, iz)])
    loft(m, rings, paint, "metal", smooth_angle=55)


def truck_body():
    m = Model("truck_body")
    paint = worn(TRUCK, RUST, 0.4, 1.9, low=(0.2, 0.75))
    rusty = worn(RUST, TRUCK, 0.35, 2.2)
    # Frame, axles and the engine bay.
    for s in (-1, 1):
        m.box((s * 0.4, 0.42, 0), (0.12, 0.14, 4.3), DARK, "metal", bevel=0.01)
        m.box((s * 0.6, 0.78, -1.62), (0.04, 0.5, 1.2), mix(DARK, TRUCK, 0.4), "metal", bevel=0)  # inner wings
    for z in (-1.45, 1.4):
        barrel_x(m, (0, 0.41, z), 0.05, 1.5, HOOP, seg=7, bevel=0)
    barrel_x(m, (0, 0.42, 1.4), 0.14, 0.28, HOOP, axis="z", seg=8)
    m.box((0, 0.7, -1.6), (0.46, 0.42, 0.74), METAL, "metal", bevel=0.03)
    m.box((0, 0.93, -1.6), (0.2, 0.08, 0.66), RED_D, "metal", bevel=0.02)  # valve cover
    m.cyl((0.02, 1.01, -1.52), 0.15, 0.09, HOOP, "metal", 12, bevel=0.02)  # air cleaner
    m.box((-0.42, 0.85, -1.22), (0.24, 0.2, 0.2), SOOT, "flat", bevel=0)  # battery
    m.tube([(0.2, 0.9, -1.95), (0.26, 1.0, -2.0), (0.12, 0.98, -2.12)], 0.03, SOOT, "flat", 5)
    m.box((0, 0.78, -2.1), (1.1, 0.5, 0.05), SOOT, "flat", bevel=0)  # radiator
    # Nose: a rounded shell with five sagging bars, a letterbox of chrome long gone dull.
    shell = lambda k, z, y1: at_z(hump(1.3 * k, 0.5, y1, 0.2, 2), z)
    hole = lambda k, z: at_z([(x * 0.86, 0.56 + (y - 0.5) * 0.76) for x, y, _ in shell(k, z, 1.05)], z)
    loft(m, [shell(1.0, -2.06, 1.07), shell(1.0, -2.2, 1.06), shell(0.95, -2.27, 1.02), hole(0.95, -2.27), hole(0.95, -2.1)], paint, "metal", caps=False, smooth_angle=50)
    for i in range(4):
        m.box((0.02 * (i == 1), 0.62 + i * 0.105, -2.27), (1.1 - 0.05 * i, 0.04, 0.04), worn(METAL, RUST, 0.4, 6), "metal", bevel=0.01, rot=(0, 0, -0.07 if i == 1 else 0))
    # Fenders: front ones carry the lamps, the right one is all rust.
    pontoon(m, -0.6, -0.985, -1.45, 0.42, 0.46, 1.06, -2.3, -0.86, 0.36, paint, n=8)
    pontoon(m, 0.6, 0.985, -1.45, 0.42, 0.46, 1.06, -2.28, -0.86, 0.36, rusty, n=8)
    pontoon(m, -0.88, -1.02, 1.4, 0.42, 0.45, 0.98, 0.72, 2.1, 0.4, paint, n=5)
    pontoon(m, 0.88, 1.02, 1.4, 0.42, 0.45, 0.98, 0.72, 2.1, 0.4, worn(PRIMER, RUST, 0.4, 3), n=5)
    # Lamp pods: the left one works (its lens is TruckView's), the right one is a hole with the lamp on its wire.
    for s in (-1, 1):
        m.lathe((s * 0.74, 0.88, -2.18), [(0.05, -0.17), (0.125, -0.03), (0.14, 0.1), (0.115, 0.135), (0.1, 0.1)], paint if s < 0 else rusty, "metal", 12, rot=(-PI / 2, 0, 0), caps=False)
    disc(m, 0.74, 0.88, -2.29, 0.1, SOOT)
    m.box((-0.62, 0.52, -2.29), (0.07, 0.07, 0.2), HOOP, "metal", bevel=0)  # the bracket that still holds the bumper
    m.box((0.62, 0.52, -2.2), (0.07, 0.07, 0.1), RUST, "metal", bevel=0)  # and the one that gave up
    # Cab: cowl, rolled lower body, doors, pillars, domed roof. No glass left.
    # The floor, with a well for the driver's boots: they hang to 0.42.
    m.box((0.38, 0.55, -0.34), (0.86, 0.1, 1.5), DARK, "metal", bevel=0.01)
    m.box((-0.43, 0.55, 0.1), (0.76, 0.1, 0.62), DARK, "metal", bevel=0)
    m.box((-0.43, 0.33, -0.63), (0.76, 0.03, 0.92), DARK, "metal", bevel=0)
    for x in (-0.8, -0.06):
        m.box((x, 0.46, -0.63), (0.03, 0.28, 0.92), DARK, "metal", bevel=0)
    for z in (-1.08, -0.18):
        m.box((-0.43, 0.46, z), (0.76, 0.28, 0.03), DARK, "metal", bevel=0)
    loft(m, [at_z(hump(1.7, 0.56, 1.13, 0.12, 2), -1.1), at_z(hump(1.8, 0.56, 1.17, 0.12, 2), -1.0)], paint, "metal")
    m.box((0, 1.1, -0.95), (1.62, 0.18, 0.08), mix(TRUCK, DARK, 0.4), "metal", bevel=0.02)  # dashboard
    m.cards([[(-0.36 + math.cos(a) * 0.06, 1.12 + math.sin(a) * 0.06, -0.905) for a in (math.tau * i / 9 for i in range(9))]], CREAM)
    m.box((0.35, 1.09, -0.906), (0.3, 0.1, 0.01), SOOT, "flat", bevel=0)  # glovebox without a lid
    for s in (-1, 1):
        door = worn(TRUCK, RUST, 0.42, 2.6, low=(0.45, 0.72))
        prof = [(0.86, 0.5), (0.915, 0.58), (0.93, 0.8), (0.925, 1.02), (0.89, 1.13), (0.84, 1.13), (0.84, 0.5)]
        loft(m, [[(s * x, y, z) for x, y in prof] for z in (-1.0, -0.84)], paint, "metal", smooth_angle=35)
        if s > 0:  # the odd one is a part of its own: it doesn't fit, so it flaps
            loft(m, [[(s * (x + 0.006), y, z) for x, y in prof] for z in (-0.82, 0.2)], door, "metal", smooth_angle=35)
        loft(m, [[(s * x, y, z) for x, y in prof] for z in (0.22, 0.43)], paint, "metal", smooth_angle=35)
        if s > 0:
            m.tube([(0.94, 0.98, 0.02), (0.975, 0.99, 0.04), (0.975, 0.99, 0.16)], 0.016, METAL, "metal", 5)
        # Pillars lean in to the roof; running board between the fenders.
        for zb, zt in ((-1.02, -0.86), (0.36, 0.34)):
            if s > 0 and zb < 0:  # one pillar is a fence post, taped on
                m.box((0.825, 1.53, -0.94), (0.085, 0.98, 0.08), PLANK, "planks", bevel=0.012, rot=(0.17, 0, 0.085))
                for y in (1.17, 1.24, 1.82):
                    m.box((0.862 - (y - 1.1) * 0.08, y, -1.0 + (y - 1.1) * 0.17), (0.105, 0.05, 0.1), TAPE, "flat", bevel=0, rot=(0.17, 0, 0.1))
                continue
            m.tube([(s * 0.86, 1.1, zb), (s * 0.79, 1.98, zt)], 0.045, paint, "metal", 6)
        m.box((s * 0.88, 0.37, -0.1), (0.2, 0.05, 1.56), worn(DARK, RUST, 0.6, 3), "metal", bevel=0.012, rot=(0, 0, 0.12 if s > 0 else 0))
    m.box((0.945, 0.76, -0.3), (0.02, 0.3, 0.5), PRIMER, "flat", bevel=0.006)
    loft(m, [at_z(hump(1.8, 0.54, 1.36, 0.06, 1), 0.36), at_z(hump(1.8, 0.54, 1.36, 0.06, 1), 0.43)], paint, "metal", smooth=False)
    # Roof: a dome that slumped towards the passenger, with a dent somebody could sit in.
    roof = lambda w, y, h: [(-w, y), (-w * 0.93, y + h * 0.55), (-w * 0.5, y + h * 0.93), (0, y + h), (w * 0.5, y + h * 0.8), (w * 0.93, y + h * 0.5), (w, y), (w * 0.5, y + 0.005), (-w * 0.5, y + 0.005)]
    def dent(p):
        x, y, z = p
        d = math.hypot((x - 0.42) / 0.42, (z + 0.3) / 0.5)
        return (x, y - 0.045 * (x + 0.9) - (0.1 * (1 - d * d) if d < 1 else 0), z)
    rows = ((-1.12, 0.8, 1.985, 0.03), (-1.04, 0.87, 1.975, 0.08), (-0.75, 0.9, 1.975, 0.12), (0.05, 0.9, 1.975, 0.12), (0.34, 0.87, 1.975, 0.09), (0.45, 0.8, 1.975, 0.04))
    loft(m, [[dent(p) for p in at_z(roof(w, y, h), z)] for z, w, y, h in rows], worn(TRUCK, RUST, 0.5, 1.7), "metal", smooth_angle=55)
    m.tube([(-0.85, 1.2, -1.05), (-0.9, 1.32, -1.12), (-0.87, 1.4, -1.12)], 0.012, HOOP, "metal", 4)  # mirror arm
    m.cyl((-0.87, 1.44, -1.12), 0.075, 0.025, HOOP, "metal", 9, rot=(PI / 2, 0, 0.4))
    # Repairs: tape over a hole in the good door, a board bolted over what was the right wing's side.
    for a in (0.7, -0.8):
        m.box((0.952, 0.82, -0.02), (0.012, 0.055, 0.36), TAPE, "flat", bevel=0, rot=(a, 0, 0))
    m.box((0.62, 1.055, -1.5), (0.3, 0.03, 0.62), PLANK, "planks", bevel=0.008, rot=(0, 0.12, -0.1))
    for z in (-1.72, -1.28):
        m.cyl((0.62, 1.075, z), 0.022, 0.02, HOOP, "metal", 6)
    # Bench, wheel, stick.
    m.box((0, 0.7, -0.02), (1.5, 0.16, 0.56), 0x4a3a2e, "fabric", bevel=0.04)
    m.box((0, 1.0, 0.27), (1.5, 0.54, 0.13), 0x4a3a2e, "fabric", bevel=0.04, rot=(0.1, 0, 0))
    m.blob((0.42, 0.98, 0.19), (0.3, 0.22, 0.1), 0x9a8462, "fabric", 1, 0.2)  # stuffing coming out
    c, tilt = Vector((-0.36, 1.14, -0.68)), 0.65
    axis = Vector((0, math.cos(tilt), math.sin(tilt)))
    m.tube([c - axis * 0.42, c], 0.025, HOOP, "metal", 5)
    ring(m, c, 0.235, 0.018, SOOT, "flat", rot=(tilt, 0, 0), n=14)
    up = axis.cross(Vector((1, 0, 0)))
    for k in (0, PI / 2, PI):
        m.tube([c, c + (Vector((1, 0, 0)) * math.cos(k) + up * math.sin(k)) * 0.235], 0.012, METAL, "metal", 4)
    m.tube([(0.05, 0.6, -0.55), (0.02, 0.98, -0.42)], 0.014, METAL, "metal", 5)
    m.blob((0.02, 1.0, -0.42), (0.06, 0.06, 0.06), SOOT, "flat", 1, 0, smooth=True)
    # Bed: slats with a gap where one is missing, tin sides with a rolled rail, one side mended with a board.
    for i, x in enumerate((-0.7, -0.42, -0.14, 0.14, 0.42, 0.7)):
        m.box((x, 0.73 + 0.01 * (i % 2), 1.36 - (0.12 if i == 3 else 0)), (0.255, 0.05, 1.84 - (0.24 if i == 3 else 0)), mix(PLANK_D, PLANK, (i * 0.37) % 1), "planks", bevel=0.01)
    for z in (0.6, 1.4, 2.16):
        m.box((0, 0.66, z), (1.7, 0.08, 0.1), DARK, "metal", bevel=0)
    m.box((-0.88, 0.88, 1.36), (0.05, 0.46, 1.84), paint, "metal", bevel=0.012)
    m.tube([(-0.9, 1.11, 0.45), (-0.9, 1.11, 2.28)], 0.035, paint, "metal", 6)
    m.box((0.88, 0.88, 0.95), (0.05, 0.46, 1.02), paint, "metal", bevel=0.012)
    m.tube([(0.9, 1.11, 0.45), (0.9, 1.11, 1.46)], 0.035, paint, "metal", 6)
    m.box((0.92, 0.82, 1.84), (0.05, 0.17, 0.98), PLANK, "planks", bevel=0.01, rot=(0.06, 0, 0))
    m.box((0.92, 1.03, 1.86), (0.045, 0.15, 0.92), mix(PLANK, HAY, 0.15), "planks", bevel=0.01, rot=(-0.05, 0, 0))
    m.box((0, 0.93, 0.47), (1.72, 0.36, 0.04), paint, "metal", bevel=0.01)
    for s in (-1, 1):
        m.box((s * 0.88, 0.86, 2.27), (0.09, 0.56, 0.07), paint, "metal", bevel=0.012)
    m.box((0.05, 0.63, 2.31), (1.6, 0.12, 0.05), worn(RUST, DARK, 0.4, 3), "metal", bevel=0.012, rot=(0, 0, 0.05))
    # The load nobody collected: a broken bale and a flat spare.
    m.box((-0.4, 0.93, 1.5), (0.78, 0.36, 0.48), HAY, "hay", bevel=0.05, rot=(0, 0.35, 0))
    for d in (-0.2, 0.2):
        m.box((-0.4 + d * math.cos(0.35), 0.93, 1.5 - d * math.sin(0.35)), (0.02, 0.375, 0.495), PLANK_D, "flat", bevel=0, rot=(0, 0.35, 0))
    spare = wheel("spare", 0.3, 0.2, RUST, seg=9, slots=0, plain=True)
    m.merge(spare, pos=(0.45, 0.87, 1.05), rot=(0.06, 0, 0.05))
    m.box((-0.76, 0.9, 2.315), (0.1, 0.12, 0.03), 0x7a2a22, "flat", bevel=0.01)
    return m


def truck_hood():
    """Hinged at its rear edge (origin); a shell, since it flies open."""
    m = Model("truck_hood")
    def sec(w, h, y=0.0):
        top = [(-w, y), (-w * 0.93, y + h * 0.5), (-w * 0.55, y + h * 0.85), (-w * 0.1, y + h), (0, y + h + 0.018), (w * 0.1, y + h), (w * 0.55, y + h * 0.85), (w * 0.93, y + h * 0.5), (w, y)]
        return top + [(x * 0.96, yy - 0.022) for x, yy in reversed(top)]
    loft(m, [at_z(sec(w, h, y), z) for z, w, h, y in ((0.0, 0.66, 0.1, 0), (-0.4, 0.66, 0.11, 0), (-0.85, 0.65, 0.105, 0), (-1.1, 0.62, 0.08, -0.01), (-1.2, 0.56, 0.045, -0.025))], worn(TRUCK, RUST, 0.52, 2.1), "metal", smooth_angle=50)
    m.box((0, 0.125, -1.0), (0.05, 0.05, 0.24), METAL, "metal", bevel=0.015, taper=0.6)  # what is left of the mascot
    m.box((-0.3, 0.105, -0.72), (0.44, 0.02, 0.46), BRASS, "metal", bevel=0.005, rot=(0, 0.4, 0.1))  # a road sign, riveted on
    for a in (0.5, -0.6):
        m.box((0.3, 0.112, -0.45), (0.34, 0.012, 0.055), TAPE, "flat", bevel=0, rot=(0, a, -0.1))
    for s in (-1, 1):
        m.box((s * 0.5, 0.0, -0.02), (0.12, 0.03, 0.08), HOOP, "metal", bevel=0.006)
        for i in range(3):
            m.box((s * 0.61, 0.045, -0.4 - i * 0.16), (0.025, 0.03, 0.11), SOOT, "flat", bevel=0)  # louvres
    return m


def truck_bumper():
    """Hangs from its one bolt (the origin, at (-0.62, 0.52, -2.4) of the truck); TruckView swings it."""
    m = Model("truck_bumper")
    bend = [(-0.97, -0.1), (-0.86, 0.02), (-0.4, 0.05), (0.25, 0.05), (0.42, 0.0), (0.6, 0.05), (0.86, 0.02), (0.97, -0.1)]
    loft(m, [[(x + 0.64, y - 0.02, 0.02 - z + d) for y, d in ((-0.08, 0), (-0.05, -0.03), (0.05, -0.03), (0.08, 0), (0.08, 0.02), (-0.08, 0.02))] for x, z in bend], worn(METAL, RUST, 0.45, 3), "metal", smooth_angle=35)
    m.cyl((0, 0, -0.07), 0.035, 0.03, RUST, "metal", 6, rot=(PI / 2, 0, 0))
    # A number plate by its last screw.
    m.box((0.66, -0.06, -0.075), (0.3, 0.14, 0.012), CREAM, "metal", bevel=0, rot=(0, 0, -0.35))
    return m


def truck_lamp():
    """The lamp that fell out of its socket (the origin), on its wire."""
    m = Model("truck_lamp")
    m.tube([(0, 0, 0.02), (0.02, -0.03, -0.07), (0.0, -0.16, -0.08), (0.0, -0.26, -0.08)], 0.013, SOOT, "flat", 4)
    m.lathe((0, -0.33, -0.09), [(0, -0.1), (0.075, -0.06), (0.11, 0.02), (0.095, 0.03), (0, 0.02)], METAL, "metal", 8, rot=(-1.15, 0, 0.4), caps=False)
    return m


def truck_door():
    """The driver's door, from some other truck: a size too small, on one hinge and a loop of wire. Origin at the hinge line."""
    m = Model("truck_door")
    door = worn(ODD_DOOR, RUST, 0.42, 2.6, low=(-0.1, 0.18))
    prof = [(0.0, 0.0), (0.055, 0.08), (0.07, 0.3), (0.065, 0.48), (0.03, 0.55), (-0.02, 0.55), (-0.02, 0.0)]
    loft(m, [[(-x, y, z) for x, y in prof] for z in (0.0, 0.94)], door, "metal", smooth_angle=35)
    m.tube([(-0.065, 0.42, 0.76), (-0.1, 0.43, 0.78), (-0.1, 0.4, 0.9)], 0.016, METAL, "metal", 5)
    m.box((-0.076, 0.3, 0.4), (0.012, 0.2, 0.42), mix(ODD_DOOR, CREAM, 0.4), "flat", bevel=0, rot=(0.12, 0, 0))  # whatever was written there
    for a in (0.0, 0.5):
        m.box((-0.045, 0.52, 0.95), (0.075, 0.03, 0.12), TAPE, "flat", bevel=0, rot=(a, 0, 0))
    m.box((-0.01, 0.42, 0.0), (0.06, 0.1, 0.05), RUST, "metal", bevel=0)
    return m


def truck_exhaust():
    """The tail of the exhaust, sagging from its front hanger (the origin, at (0.5, 0.42, 0.9) of the truck)."""
    m = Model("truck_exhaust")
    m.tube([(0, 0, 0), (0.03, -0.06, 0.55), (0.04, -0.15, 0.95), (0.05, -0.16, 1.2), (0.05, -0.04, 1.56)], 0.045, worn(RUST, DARK, 0.4, 5), "metal", 7)
    m.lathe((0.035, -0.08, 0.62), [(0.045, -0.24), (0.095, -0.2), (0.095, 0.2), (0.045, 0.24)], worn(RUST, HOOP, 0.5, 5), "metal", 9, rot=(PI / 2 + 0.13, 0, 0), caps=False)
    m.tube([(0.05, -0.12, 1.32), (0.05, 0.12, 1.3)], 0.012, HAY, "flat", 4)  # baler twine
    return m


def _pickup_wheel(name, rim, **k):
    m = Model(name)
    m.merge(wheel("w", 0.42, 0.25, rim, seg=12, both=True, **k), rot=(0, 0, PI / 2))
    return m


def truck_wheels():
    """The four that don't match, each radius 0.42 round the X axis (TruckView scales them): a rusty dish,
    a mustard one with a spoke's worth of wobble, a bare steel one that kept its hubcap, and a cart wheel."""
    rust = _pickup_wheel("truck_wheel_0", worn(mix(RUST, METAL, 0.25), DARK, 0.45, 6), slots=5, dish=0.06, plain=True, slot_sides=(1,))
    mustard = _pickup_wheel("truck_wheel_1", worn(BRASS, RUST, 0.3, 5), slots=3, dish=0.03, rimr=0.66, plain=True, slot_sides=(-1,))
    for i in range(5):
        a = math.tau * i / 5
        if i != 2:  # one nut short
            mustard.box((0.128, math.cos(a) * 0.075, math.sin(a) * 0.075), (0.03, 0.035, 0.035), SOOT, "metal", bevel=0)
    steel = _pickup_wheel("truck_wheel_2", worn(mix(METAL, CREAM, 0.25), RUST, 0.25, 5), slots=6, dish=0.07, rimr=0.56, plain=True, slot_sides=(1,))
    # Its hubcap, dented and off centre.
    steel.lathe((-0.12, 0.025, 0.01), [(0.12, 0), (0.1, 0.03), (0, 0.045)], mix(METAL, CREAM, 0.7), "metal", 10, rot=(0, 0, PI / 2 + 0.12), caps=False)
    cart = Model("truck_wheel_3")
    ring_ = [(0.33, -0.05), (0.4, -0.05), (0.42, -0.045), (0.42, 0.045), (0.4, 0.05), (0.33, 0.05), (0.33, -0.05)]
    cart.lathe((0, 0, 0), ring_, lambda v: HOOP if math.hypot(v[1], v[2]) > 0.41 else PLANK, "planks", 12, rot=(0, 0, PI / 2), caps=False, smooth_angle=30)
    for i in range(8):
        if i == 3:
            continue  # lost
        a = math.tau * i / 8
        cart.box((0, math.cos(a) * 0.2, -math.sin(a) * 0.2), (0.055, 0.29, 0.05), PLANK if i % 3 else HAY, "planks", bevel=0, rot=(-a, 0, 0))
    cart.cyl((0, 0, 0), 0.085, 0.24, PLANK_D, "planks", 9, bevel=0.02, rot=(0, 0, PI / 2))
    cart.cyl((0, 0, 0), 0.095, 0.05, HOOP, "metal", 9, rot=(0, 0, PI / 2))
    return [rust, mustard, steel, cart]


# ---- round sites: stations -------------------------------------------------------------------
def station_water_pump():
    m = Model("station_water_pump")
    blue = worn(0x3f5a6a, RUST, 0.35, 3, low=(0.05, 0.3))
    skid(m)
    loft(m, [at_z(hump(0.62, 0.12, y, 0.1, 2), z) for z, y in ((-0.4, 1.0), (-0.36, 1.08), (0.36, 1.08), (0.4, 1.02))], blue, "metal")  # engine cover
    panel(m)
    lamp_seat(m, 1.09, -0.3)
    for i in range(4):
        m.box((0, 1.16, -0.1 + i * 0.1), (0.5 - 0.03 * (i % 2), 0.17, 0.05), METAL, "metal", bevel=0.01)  # finned head
    # The pump: a snail-shaped housing on the right, suction pipe to the ground, delivery pipe up and back.
    barrel_x(m, (0.42, 0.52, -0.02), 0.36, 0.2, blue, seg=16, bevel=0.05)
    barrel_x(m, (0.53, 0.52, -0.02), 0.17, 0.06, METAL, seg=10, bevel=0)
    for i in range(5):
        a = math.tau * i / 5
        barrel_x(m, (0.525, 0.52 + math.sin(a) * 0.29, -0.02 + math.cos(a) * 0.29), 0.028, 0.03, BRASS, seg=5, bevel=0)
    m.tube([(0.42, 0.74, 0.2), (0.42, 1.0, 0.3), (0.4, 1.05, 0.34), (0.38, 0.86, 0.4), (0.38, 0.2, 0.4)], 0.075, RUST, "metal", 8)
    m.cyl((0.38, 0.3, 0.4), 0.11, 0.05, HOOP, "metal", 8)
    # Flywheel on the left behind a guard rail.
    barrel_x(m, (-0.47, 0.56, 0.0), 0.37, 0.1, HOOP, seg=16, bevel=0)
    barrel_x(m, (-0.52, 0.56, 0.0), 0.29, 0.04, worn(0x3f5a6a, DARK, 0.6, 3), seg=14, bevel=0)
    barrel_x(m, (-0.52, 0.56, 0.0), 0.08, 0.09, BRASS, seg=8, bevel=0)
    stack(m, 0.35, 0.25, 1.05, 1.7)
    return m


def station_fuel_pump():
    m = Model("station_fuel_pump")
    paint = worn(mix(0x6a4a2e, RED, 0.45), RUSTY, 0.4, 3, low=(0.05, 0.3))
    skid(m)
    # An old forecourt pump: a round-shouldered cabinet with a pale band.
    loft(m, [at_z(hump(w, 0.12, y, 0.16, 3), z) for z, w, y in ((-0.4, 0.58, 1.04), (-0.35, 0.64, 1.08), (0.3, 0.64, 1.08), (0.36, 0.58, 1.04))], paint, "metal")
    m.box((0, 0.36, -0.4), (0.5, 0.16, 0.02), CREAM, "metal", bevel=0.006)
    panel(m)
    lamp_seat(m, 1.09, -0.3)
    m.box((0, 1.15, 0.06), (0.4, 0.16, 0.4), METAL, "metal", bevel=0.03)
    m.cyl((0.1, 1.25, 0.1), 0.05, 0.04, BRASS, "metal", 8)
    # Fuel drum on the right.
    drum = worn(0x4a6a86, RUST, 0.45, 3)
    m.lathe((0.45, 0.55, 0.06), [(0.225, -0.43), (0.225, -0.16), (0.24, -0.14), (0.225, -0.12), (0.225, 0.12), (0.24, 0.14), (0.225, 0.16), (0.225, 0.43)], drum, "metal", 12, smooth_angle=35)
    m.tube([(0.45, 0.97, 0.06), (0.45, 1.07, 0.06), (0.3, 1.1, 0.06)], 0.03, HOOP, "metal", 6)
    # Hose from the left flank to a brass nozzle in its holster.
    m.tube([(-0.31, 0.92, 0.12), (-0.44, 0.9, 0.12), (-0.52, 0.62, 0.05), (-0.5, 0.3, -0.06), (-0.44, 0.26, -0.2), (-0.41, 0.5, -0.27), (-0.4, 0.74, -0.27)], 0.032, SOOT, "flat", 6)
    m.box((-0.38, 0.72, -0.26), (0.12, 0.22, 0.12), HOOP, "metal", bevel=0.015)
    m.tube([(-0.4, 0.8, -0.27), (-0.42, 0.93, -0.27), (-0.46, 0.98, -0.34)], 0.026, BRASS, "metal", 6)
    m.box((-0.45, 0.22, 0.2), (0.2, 0.2, 0.34), HOOP, "metal", bevel=0.02)
    stack(m, -0.35, 0.25, 0.9, 1.7)
    return m


def station_press():
    m = Model("station_press")
    wood, dark = mix(0x5a4632, PLANK, 0.4), PLANK_D
    skid(m)
    for s in (-1, 1):
        m.box((s * 0.48, 0.62, 0.06), (0.14, 1.0, 0.2), wood, "planks", bevel=0.018)
        m.box((s * 0.48, 0.2, 0.0), (0.12, 0.14, 0.76), dark, "planks", bevel=0.015)
        m.tube([(s * 0.44, 0.24, 0.34), (s * 0.46, 0.8, 0.14)], 0.035, dark, "planks", 5)
        m.box((s * 0.48, 1.06, 0.06), (0.17, 0.05, 0.23), HOOP, "metal", bevel=0.008)
    m.box((0, 1.16, 0.06), (1.1, 0.17, 0.2), wood, "planks", bevel=0.02)
    # Slatted basket with iron hoops, the tray under it, and pulp pressed out between the slats.
    m.cyl((0, 0.36, 0.06), 0.42, 0.07, dark, "planks", 14)
    m.cyl((0, 0.66, 0.06), 0.33, 0.5, mix(BARREL, SOOT, 0.55), "flat", 12, caps=False)
    n = 16
    for i in range(n):
        a = math.tau * i / n
        if math.sin(a) < -0.75: continue  # behind the panel
        slabs(m, Matrix.Translation((math.cos(a) * 0.35, 0.67, 0.06 + math.sin(a) * 0.35)) @ Matrix.Rotation(-a, 4, "Y"), (0.035, 0.52, 0.1), mix(PLANK, BARREL, i * 0.37 % 1), "planks", drop=("x-", "y-"), jitter=0.1)
    for y in (0.5, 0.84):
        m.lathe((0, y, 0.06), [(0.385, -0.025), (0.385, 0.025)], HOOP, "metal", 14, caps=False)
    m.cyl((0, 0.95, 0.06), 0.31, 0.07, wood, "planks", 12)
    m.cyl((0, 1.1, 0.06), 0.045, 0.4, METAL, "metal", 8)  # screw
    m.tube([(-0.3, 1.285, 0.1), (0.3, 1.285, 0.02)], 0.026, HOOP, "metal", 6)
    # Control box on its own legs in front, spout and pail beside it.
    m.box((0, 0.72, -0.355), (0.5, 0.36, 0.1), worn(0x5a4632, RUST, 0.5, 4), "metal", bevel=0.012)
    for s in (-1, 1):
        m.box((s * 0.2, 0.33, -0.35), (0.06, 0.44, 0.06), HOOP, "metal", bevel=0)
    panel(m)
    m.tube([(0, 0.88, -0.3), (0, 1.09, -0.3)], 0.03, HOOP, "metal", 6)
    lamp_seat(m, 1.09, -0.3)
    m.box((0.4, 0.33, -0.3), (0.12, 0.05, 0.3), HOOP, "metal", bevel=0.01, rot=(-0.25, 0, 0))
    m.cyl((0.42, 0.2, -0.38), 0.09, 0.17, METAL, "metal", 10, top=0.115)
    # Little motor behind, with the chimney.
    m.box((-0.33, 0.36, 0.33), (0.3, 0.42, 0.26), worn(0x4a5a46, RUST, 0.5, 4), "metal", bevel=0.025)
    stack(m, -0.35, 0.25, 0.5, 1.7)
    return m


def station_generator():
    """Barn generator: 0.7 wide, 1.0 deep, panel on the end (-Z). The lamp sits on top at the middle."""
    m = Model("station_generator")
    green = worn(0x3d5a3a, RUST, 0.38, 3.5, low=(0.0, 0.25))
    for s in (-1, 1):
        m.box((s * 0.28, 0.05, 0), (0.1, 0.1, 1.0), HOOP, "metal", bevel=0.012)
    barrel_x(m, (0, 0.42, -0.14), 0.33, 0.5, green, axis="z", seg=16, bevel=0.03)  # alternator
    for z in (-0.3, -0.14, 0.02):
        barrel_x(m, (0, 0.42, z), 0.345, 0.03, mix(0x3d5a3a, DARK, 0.4), axis="z", seg=16, bevel=0, caps=False)
    m.box((0, 0.45, 0.28), (0.6, 0.7, 0.4), green, "metal", bevel=0.03)  # engine
    for s in (-1, 1):
        for i in range(3):
            m.box((s * 0.31, 0.42 + i * 0.1, 0.28), (0.06, 0.05, 0.32), METAL, "metal", bevel=0.01)
    barrel_x(m, (0, 0.4, 0.485), 0.24, 0.04, HOOP, axis="z", seg=12, bevel=0)
    m.box((0, 0.16, -0.36), (0.5, 0.16, 0.2), green, "metal", bevel=0.02)
    panel(m, y=0.55, z=-0.5, w=0.46, h=0.32)
    m.box((0, 0.55, -0.42), (0.42, 0.3, 0.1), green, "metal", bevel=0.02)
    # Tank strapped on top, clear of the lamp.
    tank = worn(RUST, RED, 0.5, 5)
    barrel_x(m, (0.21, 0.83, 0.0), 0.1, 0.56, tank, axis="z", seg=10, bevel=0.03)
    for z in (-0.16, 0.16):
        barrel_x(m, (0.21, 0.83, z), 0.106, 0.03, HOOP, axis="z", seg=10, bevel=0, caps=False)
    m.cyl((0.21, 0.94, -0.14), 0.035, 0.03, BRASS, "metal", 7)
    m.box((0, 0.78, 0), (0.2, 0.1, 0.24), HOOP, "metal", bevel=0.015)
    lamp_seat(m, 0.85, 0)
    stack(m, -0.2, 0.25, 0.75, 1.3)
    m.tube([(-0.2, 0.3, -0.5), (-0.27, 0.12, -0.52), (-0.32, 0.03, -0.4)], 0.02, SOOT, "flat", 5)
    return m


def station_auger():
    m = Model("station_auger")
    grey = worn(METAL, RUST, 0.35, 3, low=(0.0, 0.5))
    m.box((0, 0.05, 0), (0.5, 0.1, 0.3), 0x77746e, "concrete", bevel=0.015)
    m.box((0, 0.36, 0.02), (0.36, 0.56, 0.2), mix(METAL, DARK, 0.5), "metal", bevel=0.015)
    loft(m, [[(sx * 0.25, y, z) for y, z in ((0.6, -0.12), (1.22, -0.14), (1.3, -0.1), (1.3, 0.15), (0.6, 0.15))] for sx in (-1, 1)], grey, "metal", smooth=False)
    m.box((0, 1.3, -0.0), (0.56, 0.03, 0.34), HOOP, "metal", bevel=0.01, rot=(0, 0, 0))
    panel(m, y=1.0, z=-0.155, w=0.42, h=0.32)
    m.box((0, 0.72, -0.13), (0.34, 0.1, 0.02), HAY, "metal", bevel=0.005)
    for i in range(4):
        m.box((-0.13 + i * 0.09, 0.72, -0.142), (0.035, 0.1, 0.006), DARK, "flat", bevel=0, rot=(0, 0, -0.5))
    for s in (-1, 1):
        m.tube([(s * 0.18, 0.62, 0.05), (s * 0.18, 0.08, 0.05)], 0.028, HOOP, "metal", 6)
    m.cyl((0, 1.325, 0), 0.07, 0.03, HOOP, "metal", 8)
    return m


def station_fuse_box():
    m = Model("station_fuse_box")
    grey = worn(METAL, RUST, 0.25, 5)
    m.box((0, 1.3, 0.005), (0.45, 0.6, 0.13), grey, "metal", bevel=0.018)
    # The door hangs on, its window open on four porcelain fuses.
    m.box((0, 1.3, -0.066), (0.39, 0.54, 0.02), mix(METAL, CREAM, 0.25), "metal", bevel=0.008)
    m.box((0, 1.42, -0.074), (0.3, 0.2, 0.016), SOOT, "flat", bevel=0)
    for i in range(4):
        m.cyl((-0.105 + i * 0.07, 1.42, -0.088), 0.024, 0.13, CREAM if i != 2 else mix(SOOT, RUST, 0.5), "flat", 7, bevel=0.006)
    m.extrude([(-0.06, 0), (0.06, 0), (0, 0.1)], 0.012, HAY, "flat", pos=(-0.1, 1.12, -0.08))
    m.extrude([(-0.008, 0.02), (0.02, 0.05), (0.004, 0.052), (0.012, 0.08), (-0.018, 0.045), (0, 0.043)], 0.006, SOOT, "flat", pos=(-0.1, 1.12, -0.088))
    m.box((0.03, 1.18, -0.08), (0.05, 0.2, 0.02), HOOP, "metal", bevel=0.005)
    m.tube([(0.03, 1.14, -0.08), (0.03, 1.22, -0.12)], 0.016, DARK, "metal", 5)
    m.cyl((0.03, 1.235, -0.122), 0.024, 0.07, RED, "flat", 7, rot=(0, 0, PI / 2))
    for y in (1.12, 1.48):
        m.cyl((-0.21, y, -0.066), 0.016, 0.08, HOOP, "metal", 6)
    for x in (-0.15, 0.15):
        m.tube([(x, 1.58, 0.02), (x, 1.66, 0.02)], 0.024, HOOP, "metal", 6)
    m.tube([(0.1, 1.02, 0.02), (0.1, 0.96, 0.02)], 0.02, HOOP, "metal", 6)
    return m


def station_cellar_pump():
    """Origin on the floor at the wall (z = 0) under the valve; the riser stands at x = 0.42."""
    m = Model("station_cellar_pump")
    pipe = worn(RUST, mix(HOOP, METAL, 0.4), 0.45, 4)
    m.cyl((0.42, 1.15, -0.065), 0.06, 2.3, pipe, "metal", 10, caps=False)
    for y in (0.05, 0.62, 1.85, 2.25):
        m.cyl((0.42, y, -0.065), 0.085, 0.045, HOOP, "metal", 10)
    m.tube([(0.42, 1.2, -0.065), (0.0, 1.2, -0.065)], 0.05, pipe, "metal", 8)
    barrel_x(m, (0.27, 1.2, -0.065), 0.075, 0.04, HOOP, seg=10, bevel=0)
    m.tube([(0.0, 1.12, -0.065), (0.0, 0.5, -0.065), (0.06, 0.42, -0.07), (0.06, 0.0, -0.07)], 0.045, pipe, "metal", 8)
    m.lathe((0, 1.2, -0.07), [(0.05, -0.13), (0.09, -0.06), (0.1, 0.0), (0.09, 0.06), (0.06, 0.1), (0, 0.11)], METAL, "metal", 10)
    m.cyl((0, 1.2, -0.13), 0.03, 0.09, BRASS, "metal", 7, rot=(PI / 2, 0, 0))
    ring(m, (0, 1.2, -0.17), 0.195, 0.026, RED, "metal", rot=(PI / 2, 0, 0), n=16, sides=6)
    for i in range(5):
        a = math.tau * i / 5 + 0.3
        m.tube([(0, 1.2, -0.17), (math.cos(a) * 0.19, 1.2 + math.sin(a) * 0.19, -0.17)], 0.014, RED, "metal", 5)
    m.cyl((0, 1.2, -0.17), 0.04, 0.05, HOOP, "metal", 8, rot=(PI / 2, 0, 0))
    # Gauge on the crosspipe, bracket for the lamp above.
    m.tube([(0.2, 1.2, -0.065), (0.2, 1.42, -0.065)], 0.016, BRASS, "metal", 5)
    dial(m, 0.2, 1.47, -0.1, 0.055, 1.1)
    m.box((0, 1.64, -0.06), (0.2, 0.04, 0.12), HOOP, "metal", bevel=0.006)
    m.box((0, 1.56, -0.015), (0.05, 0.16, 0.03), HOOP, "metal", bevel=0)
    return m


# ---- round sites: cage and gate --------------------------------------------------------------
def cage():
    """3 x 3 m cage, lock side to -Z. Bars where the old ones stood, round and a little thinner: the
    flat straps take back no more than that, so it is as see-through as before."""
    m = Model("prison_cage")
    iron = worn(mix(HOOP, METAL, 0.18), RUST, 0.45, 2.5, low=(0.0, 0.45))
    lo, hi, e = 0.08, 2.4, 1.5
    line = [-e + 3 * i / 8 for i in range(9)]
    side = [-1.1 + 2.2 * i / 6 for i in range(7)]
    spots = [(x, z) for z in (-e, e) for x in line[1:-1]] + [(x, z) for x in (-e, e) for z in side]
    for i, (x, z) in enumerate(spots):
        if i in (2, 24):  # two bars somebody tried to bend
            dx = 0.05 if z in (-e, e) else 0
            m.tube([(x, lo, z), (x + dx, 0.9, z + (0.05 - dx)), (x + dx, 1.4, z + (0.05 - dx)), (x, hi, z)], 0.031, iron, "metal", 6)
        else:
            m.cyl((x, (lo + hi) / 2, z), 0.031, hi - lo, iron, "metal", 6, caps=False)
    for x in (-e, e):
        for z in (-e, e):
            m.box((x, 1.2, z), (0.095, 2.4, 0.095), iron, "metal", bevel=0.014)
    # Straps: a rail under the roof and one at knee height, riveted at the corners.
    for y, h in ((0.62, 0.05), (2.24, 0.07)):
        for s in (-1, 1):
            m.box((0, y, s * e), (3.0, h, 0.026 + 0.05), iron, "metal", bevel=0)
            m.box((s * e, y, 0), (0.026 + 0.05, h, 3.0), iron, "metal", bevel=0)
    # Floor: boards in an iron sill. Roof: boards with a rusted edge and two bands across.
    for i in range(6):
        m.box((-1.25 + i * 0.5, 0.035, 0), (0.485, 0.07, 3.0), mix(PLANK_D, DARK, 0.15 + 0.1 * (i % 3)), "planks", bevel=0)
        m.box((-1.25 + i * 0.5, 2.45, 0), (0.49, 0.07, 3.02), mix(PLANK_D, PLANK, 0.25 * (i % 3)), "planks", bevel=0)
    for s in (-1, 1):
        for y, h in ((0.045, 0.09), (2.45, 0.1)):
            m.box((0, y, s * 1.525), (3.1, h, 0.05), iron, "metal", bevel=0.01)
            m.box((s * 1.525, y, 0), (0.05, h, 3.0), iron, "metal", bevel=0.01)
        m.box((s * 0.75, 2.495, 0), (0.09, 0.02, 3.06), RUST, "metal", bevel=0)
    # Door: from the lock post (x = 0) to its hinges at x = 1.125.
    f = -e - 0.045
    for x in (0.0, 1.125):
        m.box((x, 1.16, f), (0.075, 2.06, 0.03), mix(HOOP, METAL, 0.45), "metal", bevel=0.008)
    for y in (0.17, 1.72, 2.13):
        m.box((0.5625, y, f), (1.125, 0.06, 0.03), mix(HOOP, METAL, 0.45), "metal", bevel=0.008)
    for y in (0.4, 1.9):
        m.cyl((1.19, y, f + 0.01), 0.032, 0.18, RUST, "metal", 7)
        m.box((1.24, y, f + 0.01), (0.12, 0.09, 0.03), RUST, "metal", bevel=0)
    # Lock: a case with a brass keyhole plate, a bolt into the post and a padlock hanging from it.
    m.box((0, 1.1, -1.55), (0.3, 0.3, 0.1), METAL, "metal", bevel=0.018)
    m.box((0, 1.11, -1.605), (0.14, 0.2, 0.015), BRASS, "metal", bevel=0.005)
    disc(m, 0, 1.14, -1.616, 0.022, SOOT, 8)
    m.box((0, 1.1, -1.614), (0.016, 0.06, 0.01), SOOT, "flat", bevel=0, ao=False)
    m.tube([(-0.26, 1.18, -1.56), (0.24, 1.18, -1.56)], 0.022, HOOP, "metal", 6)
    m.tube([(0.2, 1.16, -1.575), (0.2, 1.02, -1.575)], 0.012, METAL, "metal", 5)
    m.box((0.2, 0.96, -1.575), (0.1, 0.11, 0.045), BRASS, "metal", bevel=0.012)
    # The lamp's little hood, on the post above the lock.
    m.box((0, 1.555, -1.6), (0.2, 0.025, 0.14), HOOP, "metal", bevel=0.005)
    m.box((0, 1.345, -1.59), (0.14, 0.025, 0.12), HOOP, "metal", bevel=0.005)
    return m


def gate_frame():
    """Posts, beam and switch of an escape gate. The farm side is -Z, the post with the switch at +X."""
    m = Model("gate_frame")
    for s in (-1, 1):
        m.box((s * 2.3, 1.1, 0), (0.29, 2.2, 0.29), PLANK_D, "planks", bevel=0.03)
        m.box((s * 2.3, 0.14, 0), (0.33, 0.28, 0.33), STONE, "stone", bevel=0.03)
        for y in (0.55, 1.75):
            m.box((s * 2.3, y, 0), (0.31, 0.06, 0.31), HOOP, "metal", bevel=0.006)
        m.box((s * 1.98, 2.02, 0), (0.09, 0.6, 0.09), PLANK_D, "planks", bevel=0.012, rot=(0, 0, s * 0.85))  # braces
    # The beam stops short of the lamp (RoundView's, over the switch post) so it can be seen from both sides.
    m.box((-0.15, 2.3, 0), (4.6, 0.23, 0.12), PLANK_D, "planks", bevel=0.02)
    m.box((2.3, 2.21, 0), (0.33, 0.04, 0.33), HOOP, "metal", bevel=0.008)
    # A pale signboard with three chevrons pointing on, through the gate: what says "way out" across a field.
    m.box((0, 2.29, -0.075), (1.5, 0.26, 0.03), CREAM, "planks", bevel=0.01, rot=(0, 0, 0.012))
    for x in (-0.34, 0.0, 0.34):
        m.extrude([(-0.13, -0.09), (-0.05, -0.09), (0, -0.03), (0.05, -0.09), (0.13, -0.09), (0, 0.09)], 0.012, DARK, "flat", pos=(x, 2.29 + x * 0.012, -0.093))
    for x in (-0.6, 0.6):
        m.cyl((x, 2.29, -0.092), 0.02, 0.012, RUST, "metal", 6, rot=(PI / 2, 0, 0))
    # Switch: steel case, slot, and the red handle. Conduit up to the lamp.
    m.box((2.3, 1.15, -0.165), (0.26, 0.36, 0.05), METAL, "metal", bevel=0.012)
    m.box((2.24, 1.15, -0.192), (0.05, 0.28, 0.01), SOOT, "flat", bevel=0)
    m.box((2.36, 1.24, -0.192), (0.09, 0.1, 0.008), HAY, "flat", bevel=0)
    m.box((2.24, 1.15, -0.205), (0.045, 0.16, 0.04), LEVER, "metal", bevel=0.01, rot=(0.15, 0, 0))
    m.cyl((2.24, 1.245, -0.22), 0.034, 0.1, LEVER, "flat", 8, rot=(0, 0, PI / 2), bevel=0.008)
    m.tube([(2.36, 1.32, -0.165), (2.36, 2.2, -0.16)], 0.018, HOOP, "metal", 5)
    return m


def gate_leaf():
    """One leaf: hinge at the origin, running along +Z, the same from both sides (one mesh serves every leaf)."""
    m = Model("gate_leaf")
    L, frame, board = 2.15, mix(PLANK, PLANK_D, 0.3), mix(PLANK_D, PLANK, 0.35)
    n = 9
    for i in range(n):
        z = 0.12 + (i + 0.5) * (L - 0.2) / n
        top = 1.74 + 0.03 * ((i * 7) % 3 - 1)
        m.box((0, (0.12 + top) / 2, z), (0.034, top - 0.12, (L - 0.2) / n - 0.006), mix(board, DARK, (i * 0.31) % 0.3), "planks", bevel=0.004, jitter=0.09)
    m.box((0, 0.93, 0.06), (0.08, 1.7, 0.12), frame, "planks", bevel=0.012)
    m.box((0, 0.92, L - 0.06), (0.08, 1.66, 0.12), frame, "planks", bevel=0.012)
    for y in (0.36, 1.44):
        m.box((0, y, L / 2), (0.075, 0.13, L - 0.24), frame, "planks", bevel=0.01)
    a, ln = math.atan2(0.95, L - 0.24), math.hypot(0.95, L - 0.24)
    m.box((0, 0.9, L / 2), (0.066, 0.11, ln - 0.1), frame, "planks", bevel=0.01, rot=(-a, 0, 0))
    for y in (0.36, 1.44):
        m.box((0, y, 0.34), (0.088, 0.05, 0.62), HOOP, "metal", bevel=0.006)
        m.cyl((0, y, 0.01), 0.045, 0.12, HOOP, "metal", 7)
    m.box((0, 1.0, L - 0.05), (0.095, 0.1, 0.1), HOOP, "metal", bevel=0.008)
    return m


# ---- yard ------------------------------------------------------------------------------------
def silo(name, r, y0, y1, base, eave, tip, seg, ladder):
    """A galvanised bin. The bands and the rusty foot come from dressing.ts and stay proud of it."""
    m = Model(name)
    H = y1 - y0
    tin = lambda v: mix(SILO, RUSTY, max(0, 0.5 - (v[1] - y0) / 2.2) + max(0, noise.noise(Vector(v) * 0.6)) * 0.35 + max(0, (v[1] - y1 + 1.6) / 1.6) * 0.12)
    steps = 5
    m.lathe((0, 0, 0), [(r, y0 + H * i / steps) for i in range(steps + 1)], tin, "corrugated", seg, caps=False)
    if base:
        m.cyl((0, y0 / 2, 0), base, y0, 0x77746e, "concrete", seg, bevel=0.06, smooth=False)
    # Roof: a shallow bell with standing seams and a rolled eave.
    prof = [(r - 0.02, y1 - 0.02), (eave, y1), (eave, y1 + 0.09), (eave * 0.62, y1 + (tip - y1) * 0.42), (eave * 0.12, tip - 0.06), (0, tip)]
    m.lathe((0, 0, 0), prof, mix(METAL, SILO, 0.35), "metal", seg, caps=False, smooth_angle=25)
    for i in range(seg // 2):
        a = math.tau * i / (seg // 2)
        c, s = math.cos(a), math.sin(a)
        m.tube([(c * q * 1.0, y + 0.02, s * q) for q, y in prof[2:5]], 0.045, METAL, "metal", 4)
    # Hatch at the foot, facing the yard (-X).
    m.box((-r + 0.03, y0 + 1.05, 0), (0.14, 1.3, 0.9), worn(METAL, RUST, 0.5, 2), "metal", bevel=0.03)
    m.box((-r - 0.05, y0 + 1.05, 0.3), (0.04, 0.2, 0.05), HOOP, "metal", bevel=0.01)
    for y in (y0 + 0.65, y0 + 1.45):
        m.box((-r - 0.045, y, -0.1), (0.03, 0.08, 0.7), HOOP, "metal", bevel=0)
    if ladder:
        x = r + 0.1
        for s in (-1, 1):
            m.tube([(x, 0.4, s * 0.24), (x, 12.5, s * 0.24), (r - 0.05, 13.0, s * 0.24)], 0.028, HOOP, "metal", 4)
        n = 20
        for i in range(n):
            slabs(m, Matrix.Translation((x, 0.75 + i * 0.59, 0)), (0.035, 0.035, 0.48), METAL, "metal", drop=("z+", "z-"))
        for i in range(5):
            y = 3.6 + i * 2.1
            ys = [(x - 0.02, y, 0.24), (x + 0.05, y, 0.36), (x + 0.05, y, -0.36), (x - 0.02, y, -0.24)]
            m.tube(ys, 0.022, HOOP, "metal", 4)
    return m


def auger():
    """Origin under the pipe's middle; the pipe leans towards the silo (+X)."""
    m = Model("grain_auger")
    a, b = Vector((-1.4, 0.4, 0)), Vector((1.4, 12.4, 0))
    d = (b - a).normalized()
    m.tube([a, b], 0.19, worn(RUST, RUSTY, 0.5, 0.9), "metal", 10)
    for i in range(6):
        p = a + (b - a) * (0.12 + i * 0.155)
        m.tube([p - d * 0.05, p + d * 0.05], 0.225, HOOP, "metal", 10)
    # A stay cable truss along the back, and the spout over the silo's edge.
    out = Vector((-d.y, d.x, 0))
    pts = [a + (b - a) * 0.12, a + (b - a) * 0.5 + out * 0.22, a + (b - a) * 0.89]
    m.tube(pts, 0.022, HOOP, "metal", 4)
    # Hopper: an open bin of grain with a motor on the side.
    c = Vector((-1.4, 0, 0))
    top, bot = 0.6, 0.4
    wall = worn(RUST, HOOP, 0.4, 3)
    sq = lambda x, z, y: [(c.x - x, y, -z), (c.x + x, y, -z), (c.x + x, y, z), (c.x - x, y, z)]
    loft(m, [sq(0.42, 0.26, 0.0), sq(0.42, 0.26, 0.12), sq(top, 0.4, 0.5), sq(top, 0.4, 0.6), sq(0.54, 0.34, 0.6), sq(0.5, 0.32, 0.5)], wall, "metal", smooth=False)
    m.blob((c.x, 0.5, 0), (0.95, 0.16, 0.6), HAY, "hay", 1, 0.08)
    barrel_x(m, (c.x + 0.62, 0.22, 0.2), 0.13, 0.26, 0x3d5a3a, axis="z", seg=10)
    return m


def fuel_tank():
    m = Model("fuel_tank")
    paint = worn(mix(METAL, CREAM, 0.12), RUST, 0.35, 1.2, low=(0.5, 1.1))
    prof = [(0, -2.1), (0.5, -2.05), (0.8, -1.93), (0.9, -1.72), (0.9, 1.72), (0.8, 1.93), (0.5, 2.05), (0, 2.1)]
    m.lathe((0, 1.55, 0), prof, paint, "metal", 16, rot=(0, 0, PI / 2), caps=False)
    for x in (-1.45, 1.45):
        m.lathe((x, 1.55, 0), [(0.895, -0.05), (0.92, -0.04), (0.92, 0.04), (0.895, 0.05)], HOOP, "metal", 16, rot=(0, 0, PI / 2), caps=False)
        # Saddle: a trestle of angle iron under each end.
        m.box((x, 0.62, 0), (0.3, 0.16, 1.3), RUST, "metal", bevel=0.02)
        for s in (-1, 1):
            m.box((x, 0.32, s * 0.55), (0.22, 0.64, 0.14), RUST, "metal", bevel=0.015, rot=(s * -0.12, 0, 0))
            m.box((x, 0.04, s * 0.6), (0.3, 0.08, 0.22), 0x77746e, "concrete", bevel=0.015)
    m.cyl((0.5, 2.46, 0), 0.16, 0.06, HOOP, "metal", 10, bevel=0.012)
    m.tube([(-0.7, 2.42, 0), (-0.7, 2.5, 0)], 0.035, HOOP, "metal", 6)
    # Tap and hose at the west end, a pale stripe round the middle.
    m.lathe((0, 1.55, 0), [(0.908, -0.16), (0.908, 0.16)], worn(RED, RUST, 0.4, 2), "metal", 16, rot=(0, 0, PI / 2), caps=False)
    m.tube([(-1.75, 0.72, 0), (-1.75, 0.5, 0), (-1.8, 0.4, -0.05)], 0.035, BRASS, "metal", 6)
    m.box((-1.75, 0.56, -0.07), (0.05, 0.03, 0.14), RED, "metal", bevel=0)
    return m


def plough():
    """Three-share trailed plough: 2.4 long, 0.8 wide, its lever at the left end."""
    m = Model("plough")
    iron, steel = worn(RUST, HOOP, 0.45, 2.5), worn(METAL, RUST, 0.6, 3)
    m.tube([(-1.18, 0.36, -0.2), (0.7, 0.46, -0.2), (1.18, 0.42, 0.0)], 0.045, iron, "metal", 5)
    m.tube([(-1.1, 0.38, 0.24), (0.7, 0.46, 0.14), (1.18, 0.42, 0.0)], 0.045, iron, "metal", 5)
    for x in (-0.8, -0.13, 0.54):
        m.box((x, 0.42, 0.0), (0.07, 0.07, 0.5), iron, "metal", bevel=0.01)
        m.box((x, 0.27, 0.02), (0.08, 0.34, 0.06), iron, "metal", bevel=0.01, rot=(0, 0, -0.25))
        # Mouldboard: a twisted blade.
        blade = [((x + 0.3, 0.02, -0.24), (x + 0.26, 0.1, -0.2)), ((x + 0.1, 0.0, 0.0), (x + 0.1, 0.32, -0.02)), ((x - 0.16, 0.04, 0.18), (x - 0.2, 0.4, 0.12)), ((x - 0.34, 0.12, 0.38), (x - 0.4, 0.4, 0.34))]
        loft(m, [[p, q, (q[0] - 0.01, q[1], q[2] + 0.025), (p[0] - 0.01, p[1], p[2] + 0.025)] for p, q in blade], steel, "metal", smooth_angle=50)
    m.tube([(-0.7, 0.42, 0.0), (-0.75, 0.8, 0.02), (-0.7, 1.08, 0.0)], 0.028, iron, "metal", 5)
    ring(m, (-0.65, 0.98, 0.0), 0.12, 0.02, HOOP, "metal", rot=(PI / 2, 0, 0), n=10, sides=4)
    # Land wheel: spoked iron.
    ring(m, (0.9, 0.24, -0.34), 0.22, 0.028, iron, "metal", rot=(PI / 2, 0, 0), n=12, sides=4)
    for i in range(3):
        a = PI * i / 3
        d = Vector((math.cos(a), math.sin(a), 0)) * 0.21
        m.tube([Vector((0.9, 0.24, -0.34)) - d, Vector((0.9, 0.24, -0.34)) + d], 0.014, iron, "metal", 4)
    m.tube([(0.9, 0.24, -0.38), (0.9, 0.24, -0.1), (0.8, 0.44, 0.0)], 0.022, HOOP, "metal", 4)
    # A sagging plank seat fills the frame.
    m.box((-0.1, 0.48, 0.0), (1.1, 0.035, 0.32), PLANK, "planks", bevel=0.008, rot=(0.05, 0.03, 0))
    return m


def trough(name, length):
    """Galvanised drinking trough on sleepers, with water in it."""
    m = Model(name)
    tin = worn(METAL, RUST, 0.35, 2.2, low=(0.05, 0.3))
    h, L = 0.6, length / 2
    def rr(x, z, y, r=0.18):
        q = [(x - r, z - r, 0), (-x + r, z - r, 1), (-x + r, -z + r, 2), (x - r, -z + r, 3)]
        return [(cx + math.cos(k * PI / 2 + a) * r, y, cz + math.sin(k * PI / 2 + a) * r) for cx, cz, k in q for a in (0, PI / 4, PI / 2)]
    loft(m, [rr(L - 0.08, 0.32, 0.1), rr(L - 0.02, 0.38, 0.54), rr(L, 0.4, 0.56), rr(L, 0.4, h), rr(L - 0.06, 0.34, h), rr(L - 0.08, 0.32, 0.46)], tin, "metal", smooth_angle=40, caps=False)
    bm = bmesh.new()
    bm.faces.new([bm.verts.new(p) for p in rr(L - 0.07, 0.33, 0.47)][::-1])
    m.add(bm, 0x2b3a44, "flat", ao=False, fix_normals=False)
    for s in (-1, 1):
        m.box((s * (L - 0.4), 0.06, 0), (0.16, 0.12, 0.76), PLANK_D, "planks", bevel=0.012)
    m.tube([(L - 0.2, 0.0, 0.36), (L - 0.2, 0.6, 0.36), (L - 0.2, 0.64, 0.24), (L - 0.2, 0.56, 0.2)], 0.022, HOOP, "metal", 5)
    return m


def water_tower():
    m = Model("water_tower")
    G, Y = 2.2, 7.5
    wood = PLANK_D
    for sx in (-1, 1):
        for sz in (-1, 1):
            m.box((sx * G, Y / 2, sz * G), (0.25, Y, 0.25), mix(wood, DARK, 0.1 * (sx + 1)), "planks", bevel=0.03)
            m.box((sx * G, 0.1, sz * G), (0.3, 0.2, 0.3), 0x77746e, "concrete", bevel=0.03)
            m.box((sx * G * 0.86, Y - 0.35, sz * G), (0.1, 0.9, 0.1), wood, "planks", bevel=0, rot=(0, 0, sx * 0.75))
    for y in (2.2, 4.8):
        for s in (-1, 1):
            m.box((0, y, s * G), (2 * G, 0.14, 0.1), wood, "planks", bevel=0)
            m.box((s * G, y, 0), (0.1, 0.14, 2 * G), wood, "planks", bevel=0)
    # Crossed iron rods between the rails: thin, and above head height.
    for s in (-1, 1):
        for a, b in ((2.2, 4.8), (4.8, 2.2), (4.8, 7.4), (7.4, 4.8)):
            m.tube([(-G, a, s * G), (G, b, s * G)], 0.022, HOOP, "metal", 4)
            m.tube([(s * G, a, -G), (s * G, b, G)], 0.022, HOOP, "metal", 4)
    # Deck, staves, hoops and a shingled cone.
    m.cyl((0, Y + 0.08, 0), 2.84, 0.16, wood, "planks", 16)
    for i in range(3):
        m.box((0, Y - 0.12, (i - 1) * 1.5), (4.9, 0.22, 0.16), wood, "planks", bevel=0)
    stave = lambda v: mix(BARREL, mix(PLANK_D, DARK, 0.4), 0.5 + 0.5 * math.sin(math.atan2(v[2], v[0]) * 8 + 1) - (v[1] - Y - 1.6) * 0.2)
    m.lathe((0, Y, 0), [(2.52, 0.16), (2.6, 1.6), (2.52, 3.2)], stave, "boards", 16, caps=False)
    for y in (0.55, 1.6, 2.65):
        rr = 2.62 - 0.05 * abs(y - 1.6)
        m.lathe((0, Y + y, 0), [(rr + 0.025, -0.05), (rr + 0.025, 0.05), (rr - 0.03, 0.05)], HOOP, "metal", 16, caps=False)
    m.lathe((0, Y, 0), [(2.5, 3.14), (2.8, 3.12), (2.8, 3.2), (1.5, 3.68), (0.2, 4.0), (0, 4.05)], ROOF, "shingles", 16, caps=False, smooth_angle=30)
    # Ladder (+X) and the downpipe.
    x = G + 0.13
    for s in (-1, 1):
        m.tube([(x, 0, s * 0.22), (x, Y + 0.1, s * 0.22)], 0.028, DARK, "metal", 4)
    for i in range(17):
        slabs(m, Matrix.Translation((x, 0.35 + i * 0.43, 0)), (0.03, 0.035, 0.44), HOOP, "metal", drop=("z+", "z-"))
    # It crosses to a post up in the timbers and hugs it down: nothing hangs in the open middle, which is walked through.
    m.tube([(0, Y, 0.6), (0, Y - 0.6, 0.6), (G - 0.02, Y - 1.5, G - 0.4), (G - 0.02, Y - 1.8, G - 0.17), (G - 0.02, 0.1, G - 0.17)], 0.05, RUST, "metal", 6)
    return m


def well():
    m = Model("well")
    # Ring of field stones: three courses, each stone its own tone.
    n = 10
    for c in range(3):
        y0, y1 = c * 0.27, (c + 1) * 0.27
        for i in range(n):
            a0, a1 = math.tau * (i + 0.5 * (c % 2)) / n, math.tau * (i + 1 + 0.5 * (c % 2)) / n
            r = 0.93 + m.rng.uniform(-0.02, 0.025)
            q = [(math.cos(a) * rr, math.sin(a) * rr) for a, rr in ((a0 + 0.02, r), (a1 - 0.02, r), (a1 - 0.02, 0.66), (a0 + 0.02, 0.66))]
            slab = [[(x * k, y, z * k) for x, z in q] for y, k in ((y0 + 0.008, 1.0), (y1 - 0.008, 0.99))]
            loft(m, slab, mix(STONE, 0x77746e, m.rng.random() * 0.6), "stone", smooth=False, jitter=0.16)
    rim = [(0.62, 0.8), (0.95, 0.8), (0.97, 0.83), (0.97, 0.89), (0.94, 0.92), (0.64, 0.92), (0.62, 0.89), (0.62, 0.8)]
    m.lathe((0, 0, 0), rim, mix(STONE, 0x77746e, 0.5), "stone", 12, caps=False, smooth=False)
    m.cyl((0, 0.55, 0), 0.67, 0.02, 0x141c24, "flat", 12, ao=False)
    for s in (-1, 1):
        m.box((s * 0.925, 1.215, 0), (0.15, 2.43, 0.17), PLANK_D, "planks", bevel=0.016)
        m.box((s * 0.72, 2.24, 0), (0.08, 0.5, 0.08), PLANK_D, "planks", bevel=0, rot=(0, 0, s * 0.8))
    # Windlass with rope and a pail over the shaft.
    barrel_x(m, (0, 1.72, 0), 0.075, 1.74, PLANK, seg=8, bevel=0)
    barrel_x(m, (0.05, 1.72, 0), 0.1, 0.42, 0x9a8462, seg=10, bevel=0.02)
    m.tube([(-0.9, 1.72, 0), (-1.08, 1.72, 0), (-1.08, 1.5, -0.12), (-1.2, 1.5, -0.12)], 0.022, HOOP, "metal", 5)
    m.tube([(0.05, 1.7, -0.09), (0.05, 1.32, -0.09)], 0.014, 0x9a8462, "fabric", 4)
    m.cyl((0.05, 1.12, -0.09), 0.12, 0.24, BARREL, "boards", 10, top=0.15)
    m.lathe((0.05, 1.16, -0.09), [(0.138, -0.02), (0.148, -0.02), (0.15, 0.02), (0.138, 0.02)], HOOP, "metal", 10, caps=False)
    ring(m, (0.05, 1.23, -0.09), 0.135, 0.01, HOOP, "metal", rot=(PI / 2, 0, 0), n=8, sides=3)
    # A shallow shingled roof.
    for s in (-1, 1):
        m.box((0, 2.5, s * 0.345), (2.4, 0.06, 0.74), ROOF, "shingles", bevel=0.012, rot=(s * 0.2, 0, 0))
    m.box((0, 2.585, 0), (2.42, 0.06, 0.12), PLANK_D, "planks", bevel=0.012)
    return m


def woodpile():
    """0.8 deep, 3.0 long (Z), 1.0 high; the cut ends show on +X. The house wall is behind."""
    m = Model("woodpile")
    core = mix(PLANK_D, DARK, 0.35)
    m.box((-0.08, 0.46, 0), (0.6, 0.86, 2.86), mix(DARK, PLANK_D, 0.25), "bark", bevel=0)
    rows = 4
    for r in range(rows):
        n = 11 - r % 2
        for i in range(n):
            q = m.rng.uniform(0.118, 0.138)
            z = (i - (n - 1) / 2) * 0.268
            y = 0.135 + r * 0.238
            x = m.rng.uniform(0.3, 0.38)
            side = lambda v: core
            bm = bmesh.new()
            k = 6
            back, front = [[bm.verts.new((bx, y + math.sin(math.tau * j / k + i) * q, z + math.cos(math.tau * j / k + i) * q)) for j in range(k)] for bx in (0.05, x)]
            for j in range(k):
                bm.faces.new((back[j], back[(j + 1) % k], front[(j + 1) % k], front[j]))
            m.add(bm, core, "bark", smooth=True, smooth_angle=70)
            bm = bmesh.new()
            bm.faces.new([bm.verts.new((x, y + math.sin(math.tau * j / k + i) * q, z + math.cos(math.tau * j / k + i) * q)) for j in range(k)][::-1])
            m.add(bm, mix(0x9a7a4e, PLANK, m.rng.random()), "flat", fix_normals=False, jitter=0.12)
    for s in (-1, 1):
        m.box((0.02, 0.5, s * 1.46), (0.7, 1.0, 0.07), PLANK_D, "planks", bevel=0.012)
    m.box((-0.02, 1.015, 0), (0.78, 0.04, 3.0), worn(ROOF, RUST, 0.45, 1.5), "corrugated", bevel=0.008, rot=(0, 0, -0.03))
    return m


def outhouse():
    """1.4 square, door to -Z with a moon cut in it. Leans a little."""
    m = Model("outhouse")
    H = 2.3
    for i in range(5):
        x = -0.56 + i * 0.28
        for s in (-1, 1):
            if s > 0 or i in (0, 4):
                m.box((x, H / 2, s * 0.665), (0.27, H, 0.05), mix(PLANK_D, PLANK, 0.2 * (i % 3)), "planks", bevel=0, jitter=0.1)
            m.box((s * 0.665, H / 2, x), (0.05, H, 0.27), mix(PLANK_D, PLANK, 0.2 * ((i + 1) % 3)), "planks", bevel=0, jitter=0.1)
    m.box((0, 0.06, 0), (1.42, 0.12, 1.42), STONE, "stone", bevel=0.02)
    m.box((0, 1.12, -0.63), (0.8, 1.98, 0.04), SOOT, "flat", bevel=0)
    for i in range(3):
        m.box((-0.25 + i * 0.25, 1.1, -0.685), (0.24, 1.86, 0.04), mix(PLANK, PLANK_D, 0.25 * i), "planks", bevel=0.008, jitter=0.1)
    for y in (0.4, 1.7):
        m.box((0, y, -0.712), (0.74, 0.1, 0.03), PLANK_D, "planks", bevel=0.006)
    m.box((0, 2.18, -0.69), (0.9, 0.16, 0.05), PLANK_D, "planks", bevel=0.01)
    moon = arc(0, 0, 0.11, 0.7, math.tau - 0.7, 9) + arc(0.05, 0, 0.076, math.tau - 1.15, 1.15, 6)
    m.extrude(moon, 0.012, SOOT, "flat", pos=(0, 1.44, -0.708), ao=False)
    m.box((0.31, 1.08, -0.72), (0.05, 0.14, 0.04), HOOP, "metal", bevel=0.008)
    m.box((0, 2.375, 0), (1.58, 0.08, 1.6), worn(ROOF, RUST, 0.4, 2), "corrugated", bevel=0.015, rot=(0.03, 0, 0.015))
    m.cyl((0.45, 2.4, 0.5), 0.05, 0.2, HOOP, "metal", 7)
    return m


def cart():
    """The broken cart in the corn: one wheel on, the other under it in pieces, a last load of straw."""
    m = Model("broken_cart")
    for i in range(5):
        m.box((0.0, 0.54, -0.54 + i * 0.27), (2.16, 0.05, 0.255), mix(PLANK, PLANK_D, (i * 0.4) % 1), "planks", bevel=0, jitter=0.1)
    for s in (-1, 1):
        for y in (0.65, 0.81):
            m.box((-0.0 if s < 0 or y < 0.7 else 0.25, y, s * 0.67), (2.18 if s < 0 or y < 0.7 else 1.6, 0.13, 0.045), mix(PLANK, PLANK_D, 0.6 if y > 0.7 else 0.2), "planks", bevel=0.01, jitter=0.1)
        for x in (-0.95, 0, 0.95):
            m.box((x, 0.7, s * 0.7), (0.08, 0.4, 0.05), PLANK_D, "planks", bevel=0.01)
        m.box((s * 1.07, 0.72, 0), (0.045, 0.34, 1.3), PLANK_D, "planks", bevel=0.01)
        m.box((0, 0.46, s * 0.4), (2.0, 0.1, 0.1), PLANK_D, "planks", bevel=0.012)
    for i in range(3):
        m.blob((-0.62 + i * 0.6, 0.7, 0.06 * (i - 1)), (0.86, 0.4, 1.1), mix(HAY, PLANK, 0.25), "hay", 1, 0.14)
    m.tube([(-0.6, 0.45, -0.78), (-0.6, 0.45, 0.84)], 0.045, HOOP, "metal", 6)
    def spoked(cx, cy, cz, r, rot, skip=()):
        q = Model("sp")
        ring(q, (0, 0, 0), r - 0.045, 0.045, PLANK_D, "planks", n=12, sides=4)
        q.lathe((0, 0, 0), [(r - 0.004, -0.035), (r - 0.004, 0.035)], HOOP, "metal", 12, caps=False)
        for i in range(8):
            if i in skip: continue
            a = math.tau * i / 8
            q.tube([(0, 0, 0), (math.cos(a) * (r - 0.06), 0, math.sin(a) * (r - 0.06))], 0.024, PLANK, "planks", 4)
        q.cyl((0, 0, 0), 0.085, 0.16, PLANK_D, "planks", 8, bevel=0.015)
        m.merge(q, pos=(cx, cy, cz), rot=rot)
    spoked(-0.6, 0.45, 0.8, 0.45, (PI / 2, 0, 0))
    spoked(-0.52, 0.12, -0.5, 0.37, (-0.25, 0.4, 0.1), skip=(2, 3))
    m.box((0.7, 0.25, -0.75), (0.17, 0.5, 0.17), PLANK_D, "planks", bevel=0.02)  # the prop holding it up
    m.box((0.7, 0.24, 0.55), (0.1, 0.48, 0.1), PLANK_D, "planks", bevel=0.012, rot=(0, 0, 0.12))
    return m


def coop():
    """The hut on its stilts (corner at the origin: 3.2 x 2.6 m, floor at 0.7) with nest hatch, pop hole and ladder."""
    m = Model("coop_hut")
    for x in (0.2, 3.0):
        for z in (0.2, 2.4):
            m.box((x, 0.36, z), (0.15, 0.72, 0.15), PLANK_D, "planks", bevel=0.014)
            m.cyl((x, 0.6, z), 0.16, 0.03, METAL, "metal", 6, top=0.08)  # rat guard
    m.box((1.6, 0.74, 1.3), (3.2, 0.1, 2.6), PLANK_D, "planks", bevel=0.015)
    loft(m, [[(x, 0.78, 0.04), (x, 2.36, 0.04), (x, 2.05, 2.56), (x, 0.78, 2.56)] for x in (0.04, 3.16)], PLANK, "boards", smooth=False)  # walls up to the sloping roof
    for x in (0.04, 3.16):
        for z in (0.04, 2.56):
            m.box((x, 1.42, z), (0.1, 1.38, 0.1), CREAM, "planks", bevel=0.012)
    # Pop hole on the ladder side (+X), nest hatch and window to the run (+Z).
    m.box((3.17, 1.08, 1.3), (0.03, 0.56, 0.5), SOOT, "flat", bevel=0)
    for z in (1.02, 1.58):
        m.box((3.19, 1.1, z), (0.05, 0.66, 0.06), CREAM, "planks", bevel=0.008)
    m.box((3.19, 1.42, 1.3), (0.05, 0.08, 0.64), CREAM, "planks", bevel=0.008)
    for side in (-1, 1):
        z = 1.3 + side * 1.275
        m.box((1.1, 1.5, z), (0.7, 0.46, 0.03), SOOT, "flat", bevel=0)
        m.box((1.1, 1.5, z + side * 0.015), (0.05, 0.46, 0.03), CREAM, "planks", bevel=0)
        for y in (1.25, 1.75):
            m.box((1.1, y, z + side * 0.015), (0.82, 0.06, 0.04), CREAM, "planks", bevel=0.008)
        for x in (0.72, 1.48):
            m.box((x, 1.5, z + side * 0.015), (0.06, 0.5, 0.04), CREAM, "planks", bevel=0)
        if side < 0: continue
        m.box((2.35, 1.3, z + side * 0.01), (0.9, 0.5, 0.04), mix(PLANK, PLANK_D, 0.5), "planks", bevel=0.01)
        for x in (2.1, 2.6):
            m.box((x, 1.5, z + side * 0.035), (0.05, 0.14, 0.02), HOOP, "metal", bevel=0)
    m.box((1.6, 2.25, 1.3), (3.6, 0.09, 3.0), worn(ROOF, RUST, 0.4, 1.4), "corrugated", bevel=0.015, rot=(0.12, 0, 0))
    # Ladder with cleats.
    q = Model("ramp")
    q.box((0, 0, 0), (1.6, 0.05, 0.48), PLANK_D, "planks", bevel=0.01)
    for i in range(6):
        q.box((-0.65 + i * 0.26, 0.035, 0), (0.05, 0.035, 0.46), PLANK, "planks", bevel=0)
    m.merge(q, pos=(3.9, 0.38, 1.3), rot=(0, 0, 0.45))
    return m


def feed_bin():
    m = Model("feed_bin")
    for i in range(4):
        y = 0.14 + i * 0.27
        for s in (-1, 1):
            m.box((0, y, s * 0.965), (2.3, 0.26, 0.06), mix(PLANK, PLANK_D, (i * 0.43 + s * 0.2) % 0.8), "planks", bevel=0, jitter=0.1)
            m.box((s * 1.165, y, 0), (0.06, 0.26, 1.88), mix(PLANK, PLANK_D, (i * 0.37 + s * 0.2) % 0.8), "planks", bevel=0, jitter=0.1)
    for sx in (-1, 1):
        for sz in (-1, 1):
            m.box((sx * 1.15, 0.58, sz * 0.95), (0.12, 1.16, 0.12), PLANK_D, "planks", bevel=0.014)
    m.box((0, 1.0, 0), (2.2, 0.06, 1.84), SOOT, "flat", bevel=0)
    # Sloping lid in two halves, strapped.
    for s in (-1, 1):
        m.box((s * 0.6, 1.21, 0), (1.17, 0.06, 2.0), mix(PLANK, PLANK_D, 0.35 + 0.2 * s), "planks", bevel=0.012, rot=(0.05, 0, 0))
        for d in (-0.35, 0.35):
            m.box((s * 0.6 + d, 1.245, 0), (0.07, 0.025, 1.98), HOOP, "metal", bevel=0, rot=(0.05, 0, 0))
        m.box((s * 0.6, 1.1, -1.005), (0.1, 0.16, 0.03), HOOP, "metal", bevel=0.006)
    return m


# ---- build -----------------------------------------------------------------------------------
GROUPS = {
    "tractors": (2, [tractor, tractor_old]),
    "truck": (5, [truck_body, truck_hood, truck_bumper, truck_lamp, truck_door, truck_exhaust, *[lambda i=i: truck_wheels()[i] for i in range(4)]]),
    "stations": (4, [station_water_pump, station_fuel_pump, station_press, station_generator, station_auger, station_fuse_box, station_cellar_pump]),
    "sites": (2, [cage, gate_frame, gate_leaf]),
    "big": (4, [lambda: silo("silo_big", 3.5, 0.4, 13.4, 3.9, 3.8, 15.8, 16, True), lambda: silo("silo_small", 2.2, 0.0, 9.0, 0, 2.4, 10.6, 12, False), auger, water_tower]),
    "yard": (4, [fuel_tank, plough, lambda: trough("trough", 2.92), well, woodpile, outhouse, cart, coop, feed_bin]),
}

if __name__ == "__main__":
    only = os.environ.get("ONLY")
    built = {g: (cols, [f() for f in fs]) for g, (cols, fs) in GROUPS.items() if not only or g in only.split(",")}
    models = [m for _, ms in built.values() for m in ms]
    for m in models:
        before = m.triangles()
        m.finish(not m.name.startswith(("truck_", "gate_leaf")) and m.name != "tractor" and m.bounds()[0][1] > -0.02)
        print("FINISH", m.name, before, "->", m.triangles())
    if not only:
        bundle("environment/machinery", models)
    else:
        for m in models:
            m.shade(0.6); print("MODEL", m.name, m.triangles(), m.bounds())
    out = os.environ.get("PREVIEW")
    if out:
        os.makedirs(out, exist_ok=True)
        for g, (cols, ms) in built.items():
            preview(ms, os.path.join(os.path.abspath(out), g + ".png"), cols=cols)
