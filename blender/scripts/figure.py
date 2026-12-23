"""
Helpers for bodies (blender/scripts/models): lofted limbs and trunks on top of niddy.Model.

A body is one model per moving part, built around the part's own pivot, so the game can hang it on
the same pivots it animates. The game's one character material has no detail patterns, so the surface
name of a face says instead what colours it (client/src/player/figure.ts):
    "flat"  the vertex colour as it is
    others  a tint chosen in code (jacket, coat, mane...) times the vertex colour, which is then grey
"""
import math
import bmesh
from mathutils import Vector
from niddy import Model, linear

WHITE = 0xffffff


def grey(k):
    """The hex grey whose linear value is k: what a tint is multiplied by."""
    s = 12.92 * k if k <= 0.0031308 else 1.055 * k ** (1 / 2.4) - 0.055
    return round(s * 255) * 0x010101


def ring(y, z, a, b, n=2.0, tilt=0.0, x=0.0, egg=0.0):
    """One cross-section of a loft: centre (x, y, z), half width a, half depth b (or (front/below, back/above)).
    n: 2 round .. 4 boxy. tilt (rad about X): 0 lies flat (a limb), -pi/2 faces -z (a trunk or a muzzle), and
    then "front/below" is below. egg: wider at the back/top (+) or the front/bottom (-)."""
    return dict(c=Vector((x, y, z)), a=a, b=b if isinstance(b, tuple) else (b, b), n=n, tilt=tilt, egg=egg)


FWD = -math.pi / 2


class Part(Model):
    def loft(self, rings, color, surface="flat", sides=10, half=False, fold=None, caps=(True, True), smooth=True, angle=60, arc=None, flip=False):
        """Skin through cross-sections. fold(i, j, theta) -> radial factor. half: turns the points by half a step (a flat
        front, back or top). color / surface: a value, or f(i, j) of the band and the column.
        arc(i) -> gap (rad): leaves an opening at the front that wide to each side of the middle."""
        bm = bmesh.new()
        rows = []
        for i, r in enumerate(rings):
            row = []
            count = sides + 1 if arc else sides
            for j in range(count):
                if arc:
                    g = arc(i)
                    th = -math.pi / 2 + g + (math.tau - 2 * g) * j / sides
                else:
                    th = math.tau * (j + (0.5 if half else 0)) / sides - math.pi / 2
                c, s = math.cos(th), math.sin(th)
                e = 2 / r["n"]
                u = math.copysign(abs(c) ** e, c) * r["a"] * (1 + r["egg"] * s)
                w = math.copysign(abs(s) ** e, s) * (r["b"][0] if s < 0 else r["b"][1])
                k = fold(i, j, th) if fold else 1
                t = r["tilt"]
                row.append(bm.verts.new(r["c"] + Vector((u * k, -math.sin(t) * w * k, math.cos(t) * w * k))))
            rows.append(row)
        tags = bm.faces.layers.int.new("tag")
        info = []
        for i in range(len(rows) - 1):
            m = len(rows[i])
            for j in range(m - 1 if arc else m):
                k = (j + 1) % m
                f = bm.faces.new((rows[i][j], rows[i][k], rows[i + 1][k], rows[i + 1][j]))
                f[tags] = len(info)
                info.append((i, j))
        for end, i in ((0, 0), (1, len(rows) - 1)):
            if caps[end]:
                # A fan about the middle, so the end is even whatever its outline.
                mid = bm.verts.new(sum((v.co for v in rows[i]), Vector()) / len(rows[i]))
                m = len(rows[i])
                for j in range(m):
                    a, b = rows[i][j], rows[i][(j + 1) % m]
                    f = bm.faces.new((a, b, mid) if end else (b, a, mid))
                    f[tags] = len(info)
                    info.append((min(i, len(rows) - 2), j))
        # Outward is away from the line through the middles (Blender's own guess fails on open shells).
        bm.normal_update()
        faces = list(bm.faces)
        out = 0.0
        for f, (i, j) in zip(faces, info):
            if len(f.verts) == 4:
                mid = (rings[i]["c"] + rings[i + 1]["c"]) / 2
                out += f.normal.dot(f.calc_center_median() - mid) * f.calc_area()
        self.skin(bm, color, surface, smooth, angle, info, tags, flip != (out < 0), caps=caps)
        return self

    def skin(self, bm, color, surface="flat", smooth=True, angle=60, info=None, tags=None, flip=False, caps=None):
        """Takes a bmesh in, coloured face by face. caps: wound consistently already (a loft); else outward is worked out."""
        if caps is None:
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        if flip:
            bmesh.ops.reverse_faces(bm, faces=bm.faces)
        bm.normal_update()
        cos = math.cos(math.radians(angle))
        for f in bm.faces:
            at = info[f[tags]] if info else (0, 0)
            col = color(*at) if callable(color) else color
            surf = surface(*at) if callable(surface) else surface
            normals = []
            for v in f.verts:
                n = f.normal.copy()
                if smooth:
                    n = sum((g.normal * g.calc_area() for g in v.link_faces if g.normal.dot(f.normal) > cos), Vector())
                    n = n.normalized() if n.length > 1e-9 else f.normal.copy()
                normals.append(n)
            self.faces.append(([v.co.copy() for v in f.verts], normals, [linear(col) for _ in f.verts], surf, True, f.normal.copy()))
        bm.free()
        return self

    def strip(self, path, width, thick, color, surface="flat", side=(1, 0, 0), smooth=False, taper=None):
        """A strap, lock of hair or strip of cloth: flat bar along points; `side` is the direction of its width."""
        pts = [Vector(p) for p in path]
        s = Vector(side).normalized()
        bm = bmesh.new()
        rows = []
        for i, p in enumerate(pts):
            d = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
            out = d.cross(s).normalized()
            k = taper[i] if taper else 1
            a, b = s * width / 2 * k, out * thick / 2 * (k if k > 0.3 else 0.3)
            rows.append([bm.verts.new(p + o) for o in (a + b, b - a, -a - b, a - b)])
        for r, q in zip(rows, rows[1:]):
            for j in range(4):
                bm.faces.new((r[j], r[(j + 1) % 4], q[(j + 1) % 4], q[j]))
        bm.faces.new(rows[0])
        bm.faces.new(rows[-1][::-1])
        return self.skin(bm, color, surface, smooth)

    def mirrored(self):
        """A copy with left and right swapped (only for shading the whole body and for pictures)."""
        out = Part(self.name + "'")
        for vs, ns, cols, s, ao, fn in self.faces:
            f = lambda v: Vector((-v.x, v.y, v.z))
            out.faces.append(([f(v) for v in vs][::-1], [f(n) for n in ns][::-1], [c.copy() for c in cols][::-1], s, ao, f(fn)))
        return out


def assemble(name, placed, tint=None):
    """The whole body from (part, position, x-rotation) triples; tint: {surface: hex} as the game would colour it."""
    whole = Part(name)
    for part, pos, rx in placed:
        whole.merge(part, pos, (rx, 0, 0))
    if tint:
        for vs, ns, cols, s, ao, fn in whole.faces:
            if s in tint:
                t = linear(tint[s])
                for c in cols:
                    for k in range(3):
                        c[k] *= t[k]
    return whole


def shade_together(placed, strength=0.5, distance=0.16):
    """Ambient occlusion of the assembled body, written back into its parts (each shaded once, as first placed)."""
    whole = assemble("whole", placed)
    whole.shade(strength, distance, ground=False)
    at, done = 0, set()
    for part, _, _ in placed:
        n = len(part.faces)
        if part.name not in done and not part.name.endswith("'"):
            done.add(part.name)
            for f, g in zip(part.faces, whole.faces[at:at + n]):
                f[2][:] = g[2]
            part.shaded = True
        at += n


def nudge(m, start, move):
    """Moves the corners added since face `start`: move(v) changes v in place."""
    for f in m.faces[start:]:
        for v in f[0]:
            move(v)
