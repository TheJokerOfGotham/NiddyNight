"""
NiddyNight model kit: builds low-poly models in Blender and exports them in the format
the game's one shared material reads (docs/ASSET_PIPELINE.md).

Everything is in GAME coordinates: metres, +Y up, front facing -Z, base at y = 0.
Colours are the sRGB hex values used in shared/src/map/furniture.ts (palette C).
Runs headless (`blender -b --factory-startup -P file.py`) or inside a live Blender (MCP).

    from niddy import Model, bundle
    m = Model("chair", seed=1)
    m.box((0, 0.45, 0), (0.45, 0.05, 0.45), 0x7a5a3a, "planks", bevel=0.012)
    bundle("props/props-house", [m])
"""
import json, math, os, random, struct, zlib
import bpy, bmesh
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
# Order and tile sizes must match client/src/render/detailTextures.ts (checked by tests/models-unit.ts).
SURFACES = ["flat", "planks", "boards", "siding", "shingles", "corrugated", "stone", "concrete",
            "soil", "grass", "fabric", "bark", "metal", "hay", "tile", "wallpaper",
            "fur", "skin", "leather", "cloth", "hair"]
TILE = dict(flat=4, planks=1.4, boards=1.8, siding=1.4, shingles=1.1, corrugated=1.2, stone=1.6, concrete=2.5,
            soil=3, grass=3, fabric=0.7, bark=1.2, metal=1.4, hay=0.9, tile=0.8, wallpaper=1.2,
            fur=0.5, skin=0.35, leather=0.4, cloth=0.22, hair=0.3)


def linear(hexcol):
    def f(c):
        c /= 255
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return Vector((f(hexcol >> 16 & 255), f(hexcol >> 8 & 255), f(hexcol & 255)))


class Model:
    """One named mesh. Each add-method takes a colour, a detail surface and optional extras:
    rot=(rx, ry, rz) radians (three.js XYZ order), smooth=True for round things,
    jitter=0..0.1 colour variation, wear=1.12 brightness of bevelled edges, ao=False to skip shading."""

    def __init__(self, name, seed=None):
        self.name = name
        self.rng = random.Random(zlib.crc32(name.encode()) if seed is None else seed)
        self.faces = []  # (verts [Vector], normals [Vector], linear colour, surface, ao)

    # ---- primitives -------------------------------------------------------------
    def box(self, pos, size, color, surface="flat", bevel=0.01, rot=(0, 0, 0), taper=1.0, segments=1, **k):
        """Box centred on pos. taper scales the top face's x/z (0.8 = narrower top)."""
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1)
        for v in bm.verts:
            t = taper if v.co.y > 0 else 1.0
            v.co = Vector((v.co.x * size[0] * t, v.co.y * size[1], v.co.z * size[2] * t))
        self._bevel(bm, min(bevel, min(size) * 0.45), segments)
        return self.add(bm, color, surface, pos, rot, **k)

    def cyl(self, pos, radius, height, color, surface="flat", segments=12, top=None, bevel=0.0, rot=(0, 0, 0), caps=True, smooth=True, **k):
        """Vertical cylinder / frustum (top = top radius) centred on pos."""
        r2 = radius if top is None else top
        prof = [(radius, -height / 2), (r2, height / 2)]
        if bevel > 0:
            b = min(bevel, height * 0.45, max(radius, r2) * 0.9)
            prof = [(max(radius - b, 0), -height / 2), (radius, -height / 2 + b), (r2, height / 2 - b), (max(r2 - b, 0), height / 2)]
        return self.lathe(pos, prof, color, surface, segments, rot=rot, caps=caps, smooth=smooth, **k)

    def lathe(self, pos, profile, color, surface="flat", segments=12, rot=(0, 0, 0), caps=True, smooth=True, **k):
        """Surface of revolution about Y. profile: [(radius, y)...] from bottom to top."""
        bm = bmesh.new()
        rings = []
        for r, y in profile:
            if r < 1e-5:
                rings.append([bm.verts.new((0, y, 0))])
            else:
                rings.append([bm.verts.new((math.cos(a) * r, y, math.sin(a) * r)) for a in (math.tau * i / segments for i in range(segments))])
        for a, b in zip(rings, rings[1:]):
            for i in range(segments):
                j = (i + 1) % segments
                q = [a[i % len(a)], b[i % len(b)], b[j % len(b)], a[j % len(a)]]
                q = list(dict.fromkeys(q))
                if len(q) > 2:
                    bm.faces.new(q)
        if caps:
            if len(rings[0]) > 2: bm.faces.new(rings[0])
            if len(rings[-1]) > 2: bm.faces.new(rings[-1][::-1])
        return self.add(bm, color, surface, pos, rot, smooth=smooth, **k)

    def tube(self, path, radius, color, surface="flat", segments=6, closed=False, smooth=True, **k):
        """Round bar along a list of points. radius: number, or one per point (tapering limbs, branches)."""
        pts = [Vector(p) for p in path]
        rad = radius if isinstance(radius, (list, tuple)) else [radius] * len(pts)
        n = len(pts)
        bm = bmesh.new()
        rings, up = [], None
        for i, p in enumerate(pts):
            a = pts[(i - 1) % n] if (i > 0 or closed) else p
            b = pts[(i + 1) % n] if (i < n - 1 or closed) else p
            d = (b - a).normalized()
            if up is None:
                up = d.orthogonal().normalized()
            up = (up - d * up.dot(d)).normalized()
            side = d.cross(up)
            rings.append([bm.verts.new(p + (up * math.cos(t) + side * math.sin(t)) * rad[i]) for t in (math.tau * j / segments for j in range(segments))])
        for i in range(n if closed else n - 1):
            a, b = rings[i], rings[(i + 1) % n]
            for j in range(segments):
                bm.faces.new((a[j], a[(j + 1) % segments], b[(j + 1) % segments], b[j]))
        if not closed:
            bm.faces.new(rings[0][::-1])
            bm.faces.new(rings[-1])
        return self.add(bm, color, surface, smooth=smooth, **k)

    def extrude(self, outline, depth, color, surface="flat", pos=(0, 0, 0), rot=(0, 0, 0), bevel=0.0, **k):
        """Flat outline [(x, y)...] in the XY plane, extruded `depth` along Z, centred."""
        bm = bmesh.new()
        f = bm.faces.new([bm.verts.new((x, y, -depth / 2)) for x, y in outline])
        r = bmesh.ops.extrude_face_region(bm, geom=[f])
        for v in r["geom"]:
            if isinstance(v, bmesh.types.BMVert):
                v.co.z += depth
        self._bevel(bm, bevel, 1)
        return self.add(bm, color, surface, pos, rot, **k)

    def blob(self, pos, size, color, surface="flat", subdiv=1, noise=0.1, rot=(0, 0, 0), smooth=False, **k):
        """Lumpy icosphere of full extents `size` (foliage, sacks, stones)."""
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=0.5)
        for v in bm.verts:
            s = 1 + self.rng.uniform(-noise, noise)
            v.co = Vector((v.co.x * size[0] * s, v.co.y * size[1] * s, v.co.z * size[2] * s))
        return self.add(bm, color, surface, pos, rot, smooth=smooth, **k)

    def cards(self, quads, color, surface="flat", tip=None, **k):
        """Loose polygons (leaves, blades): lists of points. Not AO-shaded. The map material is single-sided:
        there, add each one in both windings."""
        bm = bmesh.new()
        for q in quads:
            bm.faces.new([bm.verts.new(p) for p in q])
        return self.add(bm, color, surface, fix_normals=False, ao=False, **k)

    @staticmethod
    def _bevel(bm, width, segments):
        if width > 1e-5:
            bmesh.ops.bevel(bm, geom=list(bm.edges), offset=width, segments=segments, profile=0.5, affect="EDGES", clamp_overlap=True)
            big = max(f.calc_area() for f in bm.faces)
            layer = bm.faces.layers.int.new("wear")
            for f in bm.faces:
                # Bevel strips and corners are the faces whose normal is not an original flat's.
                f[layer] = 1 if f.calc_area() < big * 0.5 and max(abs(c) for c in f.normal) < 0.98 else 0

    def add(self, bm, color, surface="flat", pos=(0, 0, 0), rot=(0, 0, 0), smooth=False, jitter=0.05, wear=1.12, ao=True, fix_normals=True, smooth_angle=45, scale=(1, 1, 1)):
        """Takes any bmesh (game coordinates) into the model, and frees it. color: hex, or f(Vector)->hex by position."""
        assert surface in SURFACES, surface
        m = Matrix.Translation(pos) @ _three_euler(rot) @ Matrix.Diagonal((*scale, 1))
        bm.transform(m)
        if fix_normals:
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.normal_update()
        layer = bm.faces.layers.int.get("wear")
        shade = 1 + self.rng.uniform(-jitter, jitter)
        cos = math.cos(math.radians(smooth_angle))
        for f in bm.faces:
            tone = shade * (wear if layer and f[layer] else 1)
            normals = []
            for v in f.verts:
                n = f.normal.copy()
                if smooth:
                    n = sum((g.normal * g.calc_area() for g in v.link_faces if g.normal.dot(f.normal) > cos), Vector())
                    n = n.normalized() if n.length > 1e-9 else f.normal.copy()
                normals.append(n)
            cols = [(linear(color(v.co) if callable(color) else color)) * tone for v in f.verts]
            self.faces.append(([v.co.copy() for v in f.verts], normals, cols, surface, ao, f.normal.copy()))
        bm.free()
        return self

    def merge(self, other, pos=(0, 0, 0), rot=(0, 0, 0), scale=1.0):
        """Adds a transformed copy of another model's faces."""
        r = _three_euler(rot)
        m = Matrix.Translation(pos) @ r @ Matrix.Scale(scale, 4)
        for vs, ns, cols, s, ao, fn in other.faces:
            self.faces.append(([m @ v for v in vs], [(r @ n).normalized() for n in ns], [c.copy() for c in cols], s, ao, (r @ fn).normalized()))
        return self

    # ---- finishing --------------------------------------------------------------
    def bounds(self):
        ps = [v for f in self.faces for v in f[0]]
        return tuple(tuple(fn(p[i] for p in ps) for i in range(3)) for fn in (min, max))

    def triangles(self):
        return sum(len(f[0]) - 2 for f in self.faces)

    def shade(self, strength=0.6, distance=None, ground=True, rays=40):
        """Bakes ambient occlusion into the vertex colours (free at run time)."""
        lo, hi = map(Vector, self.bounds())
        distance = distance or max(0.12, min(0.8, (hi - lo).length * 0.35))
        verts, polys = [], []
        for f in self.faces:
            if f[4]:
                polys.append(range(len(verts), len(verts) + len(f[0])))
                verts.extend(f[0])
        if ground:
            polys.append(range(len(verts), len(verts) + 4))
            verts += [Vector((x, lo.y - 0.002, z)) for x, z in ((-50, -50), (-50, 50), (50, 50), (50, -50))]
        tree = BVHTree.FromPolygons(verts, [tuple(p) for p in polys])
        rng = random.Random(7)
        dirs = []
        while len(dirs) < rays:
            d = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-1, 1)))
            if 0.01 < d.length < 1:
                dirs.append(d.normalized())
        cache = {}
        for vs, ns, cols, s, ao, fn in self.faces:
            if not ao:
                continue
            mid = sum(vs, Vector()) / len(vs)
            for i, v in enumerate(vs):
                # Sample a little inside the face, off the surface: corners don't shadow themselves.
                o = v.lerp(mid, 0.06) + fn * 0.004
                key = (*(round(c, 3) for c in o), *(round(c, 2) for c in fn))
                if key not in cache:
                    occ = tot = 0.0
                    for d in dirs:
                        w = d.dot(fn)
                        d, w = (d, w) if w > 0 else (-d, -w)
                        tot += w
                        hit = tree.ray_cast(o, d, distance)
                        if hit[0] is not None:
                            occ += w * (1 - hit[3] / distance)
                    cache[key] = 1 - strength * occ / tot
                cols[i] *= cache[key]
        return self

    def drop_hidden(self, ground=False, rays=36, least=1):
        """Drops faces buried in other parts: from points spread over each, fewer than `least` rays get out. ground: it always
        stands on the floor (a fixture); leave it off for anything that can be picked up or tipped over."""
        rng = random.Random(3)
        dirs = [Vector([rng.gauss(0, 1) for _ in range(3)]).normalized() for _ in range(rays)]
        verts, polys = [], []
        for f in self.faces:
            polys.append(tuple(range(len(verts), len(verts) + len(f[0]))))
            verts += f[0]
        if ground:
            polys.append(tuple(range(len(verts), len(verts) + 4)))
            verts += [Vector((x, -0.002, z)) for x, z in ((-50, -50), (-50, 50), (50, 50), (50, -50))]
        tree = BVHTree.FromPolygons(verts, polys)

        def seen(f):
            mid = sum(f[0], Vector()) / len(f[0])
            out = 0
            for v in [mid] + [v.lerp(mid, t) for t in (0.08, 0.4, 0.7) for v in f[0]]:
                for d in dirs:
                    d = d if d.dot(f[5]) > 0 else -d
                    hit = tree.ray_cast(v + f[5] * 0.0005, d, 20)
                    # Room to look up from under it counts as seen: players crawl.
                    if hit[0] is None or (hit[2] == len(self.faces) and hit[3] > 0.3):
                        out += 1
                        if out >= least:
                            return True
            return False

        self.faces = [f for f in self.faces if seen(f)]
        return self

    def arrays(self):
        """Indexed, de-duplicated vertex streams."""
        index, seen, verts = [], {}, []
        for vs, ns, cols, s, ao, n in self.faces:
            # Planar detail UVs exactly as Builder.tri() in client/src/world/staticGeometry.ts.
            u, w = Vector((1, 0, 0)), Vector((0, 0, 1))
            if abs(n.y) < 0.7:
                l = math.hypot(n.z, n.x) or 1
                u = Vector((n.z / l, 0, -n.x / l))
                w = n.cross(u)
            t, layer = TILE[s], SURFACES.index(s)
            ids = []
            for v, vn, c in zip(vs, ns, cols):
                rec = (*v, *vn, *(min(1.0, max(0.0, x)) for x in c), v.dot(u) / t, v.dot(w) / t, layer)
                key = tuple(round(x, 5) for x in rec)
                if key not in seen:
                    seen[key] = len(verts)
                    verts.append(rec)
                ids.append(seen[key])
            for i in _triangulate(vs, n):
                index.extend(ids[k] for k in i)
        return verts, index

    def to_object(self):
        """A Blender object (Z up) to look at and to save as the source."""
        verts, faces, cols = [], [], []
        for vs, ns, cs, s, ao, n in self.faces:
            faces.append(tuple(range(len(verts), len(verts) + len(vs))))
            verts += [(v.x, -v.z, v.y) for v in vs]
            cols += cs
        me = bpy.data.meshes.new(self.name)
        me.from_pydata(verts, [], faces)
        att = me.color_attributes.new("Color", "FLOAT_COLOR", "POINT")
        for i, c in enumerate(cols):
            att.data[i].color = (*c, 1)
        mat = bpy.data.materials.get("farm") or _farm_material()
        me.materials.append(mat)
        ob = bpy.data.objects.new(self.name, me)
        bpy.context.scene.collection.objects.link(ob)
        return ob


def _three_euler(rot):
    # three.js order "XYZ": M = Rx * Ry * Rz
    return Matrix.Rotation(rot[0], 4, "X") @ Matrix.Rotation(rot[1], 4, "Y") @ Matrix.Rotation(rot[2], 4, "Z")


def _triangulate(vs, n):
    if len(vs) == 3:
        return [(0, 1, 2)]
    from mathutils.geometry import tessellate_polygon
    out = []
    for t in tessellate_polygon([vs]):
        a, b, c = (vs[i] for i in t)
        out.append(t if (b - a).cross(c - a).dot(n) >= 0 else (t[0], t[2], t[1]))
    return out


def _farm_material():
    mat = bpy.data.materials.new("farm")
    mat.use_backface_culling = True  # as in the game: an inside-out face must not look fine here
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    vc = nt.nodes.new("ShaderNodeVertexColor")
    vc.layer_name = "Color"
    nt.links.new(vc.outputs[0], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.9
    return mat


def bundle(path, models, ao=0.6, blend=True):
    """Shades every model and writes client/public/assets/<path>.glb plus blender/source/<path>.blend."""
    names = [m.name for m in models]
    assert len(set(names)) == len(names), "duplicate model names"
    for m in models:
        if ao and not getattr(m, "shaded", False):
            m.shade(ao)
            m.shaded = True
    out = os.path.join(ROOT, "client", "public", "assets", path + ".glb")
    os.makedirs(os.path.dirname(out), exist_ok=True)
    size = write_glb(out, models)
    for m in models:
        lo, hi = m.bounds()
        print(f"MODEL {m.name:24} {m.triangles():6} tris  min {tuple(round(v, 3) for v in lo)} max {tuple(round(v, 3) for v in hi)}")
    print(f"BUNDLE {path}: {len(models)} models, {sum(m.triangles() for m in models)} tris, {size / 1024:.0f} KB")
    if blend:
        # The source file holds only this bundle, in its own scene, laid out in a row.
        scene = bpy.data.scenes.new("bundle " + os.path.basename(path))
        x, obs = 0.0, []
        for m in models:
            ob = m.to_object()
            bpy.context.scene.collection.objects.unlink(ob)
            scene.collection.objects.link(ob)
            lo, hi = m.bounds()
            ob.location.x = x - lo[0]
            x += hi[0] - lo[0] + 0.4
            obs.append(ob)
        src = os.path.join(ROOT, "blender", "source", path + ".blend")
        os.makedirs(os.path.dirname(src), exist_ok=True)
        bpy.data.libraries.write(src, {scene}, compress=True, fake_user=True)


def write_glb(out, models):
    bin_, views, accs, meshes, nodes = bytearray(), [], [], [], []

    def add(data, comp, count, typ, target, norm=False, **extra):
        while len(bin_) % 4:
            bin_.append(0)
        views.append(dict(buffer=0, byteOffset=len(bin_), byteLength=len(data), target=target))
        bin_.extend(data)
        a = dict(bufferView=len(views) - 1, componentType=comp, count=count, type=typ, **extra)
        if norm:
            a["normalized"] = True
        accs.append(a)
        return len(accs) - 1

    for m in models:
        if hasattr(m, "streams"):  # a skin with bones (flesh.py)
            data, idx, n = m.streams()
            lo, hi = ([float(x) for x in b] for b in m.bounds())
            attrs = {k: add(raw, comp, n, typ, 34962, norm, **(dict(min=lo, max=hi) if k == "POSITION" else {})) for k, (raw, comp, typ, norm) in data.items()}
            ib = add(struct.pack(f"<{len(idx)}H", *idx), 5123, len(idx), "SCALAR", 34963)
            meshes.append(dict(name=m.name, primitives=[dict(attributes=attrs, indices=ib, material=0, mode=4)]))
            nodes.append(dict(name=m.name, mesh=len(meshes) - 1, extras=m.extras()))
            continue
        vs, idx = m.arrays()
        n = len(vs)
        f32 = lambda rows, k: struct.pack(f"<{n * k}f", *(x for r in rows for x in r))
        lo, hi = ([fn(v[i] for v in vs) for i in range(3)] for fn in (min, max))
        lo, hi = ([struct.unpack("<f", struct.pack("<f", x))[0] for x in b] for b in (lo, hi))
        attrs = dict(
            POSITION=add(f32([v[0:3] for v in vs], 3), 5126, n, "VEC3", 34962, min=lo, max=hi),
            NORMAL=add(f32([v[3:6] for v in vs], 3), 5126, n, "VEC3", 34962),
            COLOR_0=add(struct.pack(f"<{n * 4}H", *(x for v in vs for x in (*(round(c * 65535) for c in v[6:9]), 65535))), 5123, n, "VEC4", 34962, True),
            _DETAILUV=add(f32([v[9:11] for v in vs], 2), 5126, n, "VEC2", 34962),
            _DETAILLAYER=add(f32([v[11:12] for v in vs], 1), 5126, n, "SCALAR", 34962))
        wide = n > 65535
        ib = add(struct.pack(f"<{len(idx)}{'I' if wide else 'H'}", *idx), 5125 if wide else 5123, len(idx), "SCALAR", 34963)
        meshes.append(dict(name=m.name, primitives=[dict(attributes=attrs, indices=ib, material=0, mode=4)]))
        nodes.append(dict(name=m.name, mesh=len(meshes) - 1))
    doc = dict(asset=dict(version="2.0", generator="NiddyNight blender/scripts/niddy.py"), scene=0,
               scenes=[dict(nodes=list(range(len(nodes))))], nodes=nodes, meshes=meshes, accessors=accs, bufferViews=views,
               buffers=[dict(byteLength=len(bin_))],
               materials=[dict(name="farm", pbrMetallicRoughness=dict(metallicFactor=0, roughnessFactor=1))])
    js = json.dumps(doc, separators=(",", ":")).encode()
    js += b" " * (-len(js) % 4)
    bin_ += b"\0" * (-len(bin_) % 4)
    total = 28 + len(js) + len(bin_)
    with open(out, "wb") as f:
        f.write(struct.pack("<4sII", b"glTF", 2, total) + struct.pack("<I4s", len(js), b"JSON") + js + struct.pack("<I4s", len(bin_), b"BIN\0") + bin_)
    return total


def preview(models, out, size=(1600, 900), cols=6, cell=None):
    """Contact sheet of models from the front three-quarter (headless Workbench/EEVEE render) to judge silhouettes."""
    old = bpy.context.window.scene if bpy.context.window else None
    sc = bpy.data.scenes.new("preview")
    cell = cell or max(max(b - a for a, b in zip(*m.bounds())) for m in models) * 1.25
    rows = math.ceil(len(models) / cols)
    for i, m in enumerate(models):
        ob = m.to_object()
        bpy.context.scene.collection.objects.unlink(ob)
        sc.collection.objects.link(ob)
        lo, hi = m.bounds()
        ob.rotation_euler.z = math.radians(180 - 35)  # the -Z front turned to the camera
        ob.location = ((i % cols - (cols - 1) / 2) * cell, 0, ((rows - 1) / 2 - i // cols) * cell - (lo[1] + hi[1]) / 2)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = max(cols * cell, rows * cell * size[0] / size[1])
    cam.location, cam.rotation_euler = (0, -40, 14), (math.radians(70.7), 0, 0)
    for loc, e, c in (((-6, -10, 9), 3.0, (1, 0.93, 0.82)), ((8, -4, 3), 1.2, (0.7, 0.8, 1))):
        l = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
        l.data.energy, l.data.color = e, c
        l.rotation_euler = Vector(loc).to_track_quat("Z", "Y").to_euler()
        sc.collection.objects.link(l)
    sc.collection.objects.link(cam)
    sc.camera = cam
    w = bpy.data.worlds.new("w")
    w.use_nodes = True
    bg = next((n for n in w.node_tree.nodes if n.type == "BACKGROUND"), None)
    if bg:
        bg.inputs[0].default_value = (0.16, 0.18, 0.24, 1)
    sc.world = w
    sc.view_settings.view_transform = "Standard"
    sc.render.resolution_x, sc.render.resolution_y = size
    sc.render.filepath = out
    bpy.ops.render.render(write_still=True, scene=sc.name)
    for ob in list(sc.collection.objects):
        bpy.data.objects.remove(ob)
    bpy.data.scenes.remove(sc)
