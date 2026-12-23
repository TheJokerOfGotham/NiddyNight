"""
Living bodies as one skin (docs/ASSET_PIPELINE.md, "Skins"): bones, muscles and fat are laid down as soft
shapes that melt into each other, their common surface is meshed, thinned to three levels of detail and
bound to the bones by what lies under it. Body space: metres, +Y up, front -Z, the ground at y = 0.

    b = Flesh("cow", pivots)             # pivots: bone -> its place in the pose the body is modelled in
    b.ell("trunk", (0, 1, 0), (.3, .35, .6))
    b.cone("fore.r", (.2, .8, -.5), (.2, .4, -.5), .09, .05, pair=True)
    skins = b.build({"": 9000, "@medium": 4500, "@low": 2200}, paint)

A bone whose name ends in ".r" has a partner ".l"; `pair=True` lays the shape down on both sides.
"""
import math
import bpy, bmesh
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
from niddy import SURFACES, linear, _three_euler

LEVELS = ("", "@medium", "@low")


def other(bone):
    return bone[:-2] + ".l" if bone.endswith(".r") else bone


def melt(a, b, k):
    """The smaller of two distances, rounded where they are within k of each other."""
    h = np.maximum(k - np.abs(a - b), 0) / k
    return np.minimum(a, b) - h * h * k / 4


class Flesh:
    def __init__(self, name, pivots, soft=0.022):
        self.name, self.pivots, self.soft = name, dict(pivots), soft
        self.softness = {}
        self.bodies = {"": []}  # separate surfaces (a jaw that must open): name -> shapes
        self.hard = []          # (Part, bone, pattern, gloss, levels)
        self.trims = {}         # surface -> f(p): cut away where it is positive (a hem)
        self.folds = {}         # surface -> f(p): metres added to the distance (creases)
        self.fine = {}          # surface -> size of the grid it is meshed on
        self.apart = {}         # bone -> f(p): metres further than it is (a sleeve hanging beside the hip)
        self.sheets = []        # leather and cloth lying on the body
        self.body = ""
        self.frame = Matrix.Identity(4)

    def within(self, at=(0, 0, 0), tilt=0.0):
        """What follows is given in the space of a bone at `at`, tilted (rad about X) in the pose the body is modelled in."""
        self.frame = Matrix.Translation(at) @ Matrix.Rotation(tilt, 4, "X")

    def _at(self, p):
        return np.array(self.frame @ Vector(p))

    def surface(self, name):
        """What follows is a surface of its own."""
        self.body = name
        self.bodies.setdefault(name, [])

    # ---- shapes -----------------------------------------------------------------
    def _put(self, bone, kind, data, k, pair, dent):
        self.bodies[self.body].append((bone, kind, data, k, dent))
        if pair:
            flip = lambda p: np.array((-p[0], p[1], p[2]))
            if kind == "ell":
                at, r, m = data
                s = np.diag((-1.0, 1.0, 1.0))
                data = (flip(at), r, s @ m @ s)
            else:
                data = (flip(data[0]), flip(data[1]), *data[2:])
            self.bodies[self.body].append((other(bone), kind, data, k, dent))

    def ell(self, bone, at, r, k=0.06, rot=(0, 0, 0), pair=False, dent=False):
        """An ellipsoid; `k`: how far it melts into the rest. rot: (x, y, z) radians. dent: taken away instead."""
        r = np.array(r if isinstance(r, (tuple, list)) else (r, r, r), float)
        m = np.array(self.frame.to_3x3() @ _three_euler(rot).to_3x3())
        self._put(bone, "ell", (self._at(at), r, m), k, pair, dent)

    def cone(self, bone, a, b, ra, rb, k=0.05, flat=1.0, pair=False, dent=False):
        """A limb from a to b, its radius going from ra to rb. flat: its width (x) over its depth."""
        self._put(bone, "cone", (self._at(a), self._at(b), ra, rb, flat), k, pair, dent)

    def path(self, bone, points, k=0.05, flat=1.0, pair=False):
        """Cones through (point, radius) pairs."""
        for (a, ra), (b, rb) in zip(points, points[1:]):
            self.cone(bone, a, b, ra, rb, k, flat, pair)

    def drape(self, grid, thick, color, slot="flat", pattern="leather", gloss=0.3, bone=None, closed=False):
        """A sheet lying on the body: rows of points (body space) near where it goes, `thick` metres of cloth or leather.
        color: linear, or one per point (rows, columns, 3). bone: rigid to that one instead of following the flesh."""
        g = np.array([[self._at(v) for v in row] for row in grid])
        rows, cols = g.shape[:2]
        top = self.onto(g.reshape(-1, 3), thick)
        i = np.arange(rows * cols).reshape(rows, cols)
        t = []
        last = cols if closed else cols - 1
        for a in range(rows - 1):
            for b in range(last):
                c = (b + 1) % cols
                t += [(i[a, b], i[a, c], i[a + 1, c]), (i[a, b], i[a + 1, c], i[a + 1, b])]
        t = np.array(t)
        n = np.cross(top[t[:, 1]] - top[t[:, 0]], top[t[:, 2]] - top[t[:, 0]])
        if (n * self.normals(top[t].mean(axis=1))).sum() < 0:
            t = t[:, ::-1]
        # An edge all round, down into the skin.
        rim = [list(i[0]), list(i[-1])] if closed else [list(i[0]) + list(i[1:, -1]) + list(i[-1, -2::-1]) + list(i[-2:0:-1, 0])]
        p, c = [top], [np.tile(color, (len(top), 1)) if np.ndim(color) == 1 else np.array(color, float).reshape(-1, 3)]
        count = len(top)
        for loop in rim:
            low = self.onto(top[loop], -0.004)
            m = len(loop)
            p += [top[loop], low]
            c += [c[0][loop] * 0.75, c[0][loop] * 0.5]
            side = []
            for k in range(m):
                j = (k + 1) % m
                side += [(count + k, count + j, count + m + j), (count + k, count + m + j, count + m + k)]
            side = np.array(side)
            q = np.concatenate(p)
            f = np.cross(q[side[:, 1]] - q[side[:, 0]], q[side[:, 2]] - q[side[:, 0]])
            out = q[side].mean(axis=1) - top.mean(axis=0) if not closed else q[side].mean(axis=1) - top[i[rows // 2]].mean(axis=0)
            # Away from the middle of the sheet.
            mids = top.reshape(rows, cols, 3)
            near = mids.reshape(-1, 3)[np.argmin(((q[side].mean(axis=1)[:, None] - mids.reshape(-1, 3)[None]) ** 2).sum(axis=2) + 1e3 * np.isin(np.arange(len(top)), loop)[None], axis=1)] if rows * cols > len(loop) else top.mean(axis=0)[None]
            flip = (f * (q[side].mean(axis=1) - near)).sum(axis=1) < 0
            side[flip] = side[flip][:, ::-1]
            t = np.concatenate([t, side])
            count += 2 * m
        self.sheets.append((np.concatenate(p), t, np.concatenate(c), slot, pattern, gloss, bone))

    def add(self, part, bone, pattern="flat", gloss=0.0, levels=LEVELS):
        """A rigid piece (horn, hoof, eye); or `bone` is f(points) -> (bones, weights) for one that bends.
        levels: the levels of detail it belongs to."""
        if self.frame != Matrix.Identity(4):
            moved = type(part)(part.name)
            r = self.frame.to_3x3()
            for vs, ns, cs, s, ao, fn in part.faces:
                moved.faces.append(([self.frame @ v for v in vs], [r @ n for n in ns], cs, s, ao, r @ fn))
            part = moved
        self.hard.append((part, bone, pattern, gloss, levels))

    # ---- distance ---------------------------------------------------------------
    @staticmethod
    def _far(shape, p):
        _, kind, data, _, _ = shape
        if kind == "ell":
            at, r, m = data
            q = (p - at) @ m
            k0 = np.linalg.norm(q / r, axis=1)
            k1 = np.linalg.norm(q / (r * r), axis=1)
            return np.where(k1 > 1e-9, k0 * (k0 - 1) / np.maximum(k1, 1e-9), -r.min())
        a, b, ra, rb, flat = data
        q = p.copy()
        mid = a[0] + (b[0] - a[0]) * 0.5
        q[:, 0] = mid + (q[:, 0] - mid) / flat
        ab = b - a
        t = np.clip(((q - a) @ ab) / max(ab @ ab, 1e-9), 0, 1)
        return (np.linalg.norm(q - a - t[:, None] * ab, axis=1) - (ra + (rb - ra) * t)) * min(1.0, flat)

    def distance(self, p, body=""):
        d = np.full(len(p), 9.0)
        for s in self.bodies[body]:
            if not s[4]:
                d = melt(d, self._far(s, p), s[3])
        for s in self.bodies[body]:
            if s[4]:
                d = -melt(-d, self._far(s, p), s[3])
        if body in self.folds:
            d = d + self.folds[body](p)
        if body in self.trims:
            d = np.maximum(d, self.trims[body](p))
        return d

    def normals(self, p, body="", h=0.0015):
        n = np.stack([self.distance(p + e, body) - self.distance(p - e, body) for e in np.eye(3) * h], axis=1)
        return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)

    def onto(self, p, out=0.0, body=""):
        """Points moved onto the surface, `out` metres off it (straps, blankets)."""
        p = np.array(p, float)
        for _ in range(12):
            p = p - self.normals(p, body) * (self.distance(p, body) - out)[:, None] * 0.8
        return p

    def weights(self, p, body=""):
        """Bones by how close their flesh is: rows of {bone: share}."""
        bones = list(dict.fromkeys(s[0] for s in self.bodies[body] if not s[4]))
        d = np.full((len(p), len(bones)), 9.0)
        for s in self.bodies[body]:
            if not s[4]:
                i = bones.index(s[0])
                d[:, i] = np.minimum(d[:, i], self._far(s, p))
        for i, bone in enumerate(bones):
            if bone in self.apart:
                d[:, i] += self.apart[bone](p)
        soft = np.array([self.softness.get(b, self.soft) for b in bones])
        w = np.exp(-(d - d.min(axis=1, keepdims=True)) / soft)
        return bones, w / w.sum(axis=1, keepdims=True)

    # ---- mesh -------------------------------------------------------------------
    def _mesh(self, body, voxel):
        import openvdb
        lo, hi = np.full(3, 9.0), np.full(3, -9.0)
        for _, kind, data, _, dent in self.bodies[body]:
            if dent:
                continue
            ends = [(data[0], np.full(3, data[1].max()))] if kind == "ell" else [(data[0], np.full(3, data[2] * max(1, data[4]))), (data[1], np.full(3, data[3] * max(1, data[4])))]
            for at, r in ends:
                lo, hi = np.minimum(lo, at - r), np.maximum(hi, at + r)
        lo, hi = lo - 4 * voxel, hi + 4 * voxel
        # Even about the middle: both sides are the same.
        if abs(lo[0] + hi[0]) < 0.05:
            n = math.ceil(max(-lo[0], hi[0]) / voxel)
            lo[0], hi[0] = -n * voxel, n * voxel
        axes = [np.arange(a, b + voxel / 2, voxel) for a, b in zip(lo, hi)]
        size = [len(a) for a in axes]
        out = np.empty(size, np.float32)
        yy, zz = np.meshgrid(axes[1], axes[2], indexing="ij")
        for i, x in enumerate(axes[0]):
            out[i] = self.distance(np.stack([np.full(yy.size, x), yy.ravel(), zz.ravel()], axis=1), body).reshape(yy.shape)
        band = 3 * voxel
        grid = openvdb.FloatGrid(band)
        grid.copyFromArray(np.clip(out, -band, band))
        points, quads = grid.convertToQuads(0.0)
        return points.astype(float) * voxel + lo, quads

    def _thin(self, points, quads, count, dense, body):
        """Down to `count` triangles, keeping more where dense(p) is higher (0..1)."""
        me = bpy.data.meshes.new("thin")
        me.from_pydata(points.tolist(), [], quads.tolist())
        ob = bpy.data.objects.new("thin", me)
        bpy.context.scene.collection.objects.link(ob)
        tri = ob.modifiers.new("t", "TRIANGULATE")
        mod = ob.modifiers.new("d", "DECIMATE")
        mod.ratio = min(1.0, count / (len(quads) * 2))
        mod.use_symmetry = bool(abs(points[:, 0].min() + points[:, 0].max()) < 1e-3)
        if dense:
            group = ob.vertex_groups.new(name="dense")
            for i, k in enumerate(dense(points)):
                group.add([i], float(max(0.02, 1 - k)), "REPLACE")
            mod.vertex_group, mod.vertex_group_factor = "dense", 1.0
        bpy.context.view_layer.update()
        done = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
        done.calc_loop_triangles()
        p = np.array([v.co for v in done.vertices])
        t = np.array([x.vertices for x in done.loop_triangles])
        ob.to_mesh_clear()
        bpy.data.objects.remove(ob)
        bpy.data.meshes.remove(me)
        for _ in range(3):  # back onto the true surface
            p = p - self.normals(p, body) * self.distance(p, body)[:, None]
        # Outward.
        n = np.cross(p[t[:, 1]] - p[t[:, 0]], p[t[:, 2]] - p[t[:, 0]])
        if (n * self.normals(p[t].mean(axis=1), body)).sum() < 0:
            t = t[:, ::-1]
        return p, t

    def build(self, counts, paint, voxel=0.012, dense=None, ao=0.55, reach=0.3, share=None, prepare=None):
        """One Skin per level. counts: {suffix: triangles of the main surface}; share: {surface: part of that count}.
        paint(p, n, body) -> (colours (n, 3) linear, slots, patterns, gloss) as arrays."""
        meshes = {b: self._mesh(b, self.fine.get(b, voxel if not b else voxel * 0.55)) for b in self.bodies}
        skins = []
        for suffix, count in counts.items():
            skin = Skin(self.name + suffix, self.pivots)
            for b, (points, quads) in meshes.items():
                p, t = self._thin(points, quads, max(24, int(count * (share or {}).get(b, 1))), dense, b)
                n = self.normals(p, b)
                bones, w = self.weights(p, b)
                w = smooth(w, t, 2)
                skin.put(p, n, t, bones, w, *paint(p, n, b))
            for part, bone, pattern, gloss, levels in self.hard:
                if suffix not in levels:
                    continue
                skin.put_part(part, bone, pattern, gloss)
            for p, t, color, slot, pattern, gloss, bone in self.sheets:
                bones, w = self.weights(p) if bone is None else ([bone], np.ones((len(p), 1)))
                n = vertex_normals(p, t)
                full = lambda v: np.full(len(p), v)
                skin.put(p, n, t, bones, w, np.tile(color, (len(p), 1)) if np.ndim(color) == 1 else color, full(SURFACES.index(slot)), full(SURFACES.index(pattern)), full(gloss))
            skin.occlude(ao, reach)
            skins.append(skin)
        return skins


def vertex_normals(p, t):
    n = np.zeros_like(p)
    f = np.cross(p[t[:, 1]] - p[t[:, 0]], p[t[:, 2]] - p[t[:, 0]])
    for k in range(3):
        np.add.at(n, t[:, k], f)
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)


def smooth(w, tris, times):
    e = np.concatenate([tris[:, [0, 1]], tris[:, [1, 2]], tris[:, [2, 0]]])
    e = np.concatenate([e, e[:, ::-1]])
    n = np.maximum(np.bincount(e[:, 0], minlength=len(w)), 1)[:, None]
    for _ in range(times):
        s = np.zeros_like(w)
        np.add.at(s, e[:, 0], w[e[:, 1]])
        w = 0.5 * w + 0.5 * s / n
    return w / w.sum(axis=1, keepdims=True)


class Skin:
    """A skinned model for niddy.bundle(): colours, and per corner pattern, tint slot and gloss, and four bones."""
    shaded = True

    def __init__(self, name, pivots):
        self.name, self.pivots = name, pivots
        self.bones = list(pivots)
        self.p, self.n, self.c, self.s, self.b, self.w, self.t = [], [], [], [], [], [], []
        self.count = 0

    def put(self, p, n, tris, bones, weights, colors, slots, patterns, gloss):
        order = np.argsort(-weights, axis=1)[:, :4]
        w = np.take_along_axis(weights, order, axis=1)
        w[w < 0.02] = 0
        w /= w.sum(axis=1, keepdims=True)
        ids = np.array([self.bones.index(b) for b in bones])[order]
        if w.shape[1] < 4:
            pad = 4 - w.shape[1]
            w, ids = np.pad(w, ((0, 0), (0, pad))), np.pad(ids, ((0, 0), (0, pad)))
        self.p.append(p); self.n.append(n); self.c.append(np.array(colors, float).copy())
        self.s.append(np.stack([patterns, slots, np.zeros(len(p)), np.round(np.asarray(gloss) * 255)], axis=1).astype(np.uint8))
        self.b.append(ids.astype(np.uint8)); self.w.append(w); self.t.append(np.asarray(tris) + self.count)
        self.count += len(p)

    def put_part(self, part, bone, pattern, gloss):
        verts, idx = part.arrays()
        v = np.array(verts)
        layer = SURFACES.index(pattern)
        slots = v[:, 11].astype(int)
        bones, w = bone(v[:, 0:3]) if callable(bone) else ([bone], np.ones((len(v), 1)))
        self.put(v[:, 0:3], v[:, 3:6], np.array(idx).reshape(-1, 3), bones, w, v[:, 6:9], slots, np.full(len(v), layer), np.full(len(v), gloss))

    def occlude(self, strength, reach, rays=48):
        """Soft contact shading, baked into the colours."""
        p, n, t = np.concatenate(self.p), np.concatenate(self.n), np.concatenate(self.t)
        tree = BVHTree.FromPolygons([Vector(v) for v in p], t.tolist())
        rng = np.random.default_rng(7)
        dirs = rng.normal(size=(rays, 3))
        dirs /= np.linalg.norm(dirs, axis=1, keepdims=True)
        dirs = [Vector(d) for d in dirs]
        tone = np.empty(len(p))
        for i in range(len(p)):
            m = Vector(n[i])
            o = Vector(p[i]) + m * 0.006
            shut = total = 0.0
            for d in dirs:
                k = d.dot(m)
                if k < 0:
                    d, k = -d, -k
                total += k
                hit = tree.ray_cast(o, d, reach)
                if hit[0] is not None:
                    shut += k * (1 - hit[3] / reach)
            tone[i] = max(0.6, 1 - strength * shut / total) if shut < total else 0.6
        at = 0
        for c in self.c:
            c *= tone[at:at + len(c), None]
            at += len(c)

    # ---- what niddy.bundle() asks for ---------------------------------------------
    def bounds(self):
        p = np.concatenate(self.p)
        return tuple(p.min(axis=0)), tuple(p.max(axis=0))

    def triangles(self):
        return sum(len(t) for t in self.t)

    def streams(self):
        """GLB attributes: name -> (bytes, component type, type, normalised)."""
        cat = np.concatenate
        w = np.round(cat(self.w) * 255).astype(int)
        w[:, 0] += 255 - w.sum(axis=1)
        c = np.concatenate([np.clip(cat(self.c), 0, 1), np.ones((self.count, 1))], axis=1)
        return dict(
            POSITION=(cat(self.p).astype("<f4").tobytes(), 5126, "VEC3", False),
            NORMAL=(cat(self.n).astype("<f4").tobytes(), 5126, "VEC3", False),
            COLOR_0=(np.round(c * 65535).astype("<u2").tobytes(), 5123, "VEC4", True),
            _SURF=(cat(self.s).tobytes(), 5121, "VEC4", False),
            _BONE=(cat(self.b).tobytes(), 5121, "VEC4", False),
            _WEIGHT=(w.astype(np.uint8).tobytes(), 5121, "VEC4", True),
        ), cat(self.t).ravel().tolist(), self.count

    def extras(self):
        return dict(bones=self.bones, pivots=[[round(float(x), 5) for x in self.pivots[b]] for b in self.bones])

    def to_object(self):
        p, t, c = np.concatenate(self.p), np.concatenate(self.t), np.concatenate(self.c)
        me = bpy.data.meshes.new(self.name)
        me.from_pydata([(x, -z, y) for x, y, z in p.tolist()], [], t.tolist())
        att = me.color_attributes.new("Color", "FLOAT_COLOR", "POINT")
        att.data.foreach_set("color", np.concatenate([c, np.ones((len(c), 1))], axis=1).ravel())
        for f in me.polygons:
            f.use_smooth = True
        ob = bpy.data.objects.new(self.name, me)
        # Its bones as vertex groups, to look at and to test in Blender.
        ids, w = np.concatenate(self.b), np.concatenate(self.w)
        groups = [ob.vertex_groups.new(name=b) for b in self.bones]
        for i in range(len(p)):
            for b, k in zip(ids[i], w[i]):
                if k > 0:
                    groups[b].add([i], float(k), "REPLACE")
        from niddy import _farm_material
        me.materials.append(bpy.data.materials.get("farm") or _farm_material())
        bpy.context.scene.collection.objects.link(ob)
        return ob


# ---- helpers for paint() --------------------------------------------------------
def tone(hexcol):
    return np.array(linear(hexcol))


def blend(a, b, k):
    k = np.clip(k, 0, 1)[:, None]
    return a * (1 - k) + b * k


def ease(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def two_bones(hip, ankle, upper, lower, way, slack=0.03):
    """Where the middle joint of a leg is (y, z): the same as bend() in client/src/world/gait.ts. way 1: it points behind."""
    y, z = ankle[0] - hip[0], ankle[1] - hip[1]
    long, reach = upper + lower, math.hypot(y, z)
    give = long * slack
    far = max(abs(upper - lower) + 0.02, reach if reach < long - give else long - give * math.exp((long - give - reach) / give))
    along = (upper ** 2 - lower ** 2 + far ** 2) / (2 * far)
    out = math.sqrt(max(0.0, upper ** 2 - along ** 2))
    uy, uz = y / reach, z / reach
    # Square to the leg, towards +z for way 1.
    oy, oz = uz * way, -uy * way
    return (hip[0] + uy * along + oy * out, hip[1] + uz * along + oz * out), (hip[0] + uy * far, hip[1] + uz * far)
