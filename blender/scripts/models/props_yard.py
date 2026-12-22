"""
Barn and yard props (docs/ASSET_PIPELINE.md): blender -b --factory-startup -P blender/scripts/models/props_yard.py
Add `-- --preview <folder>` for contact sheets instead of the bundle, `--only a,b` to pick some of them.
Shapes and origins follow the kits in shared/src/map/furniture.ts.
"""
import math, os, random, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
from mathutils import Quaternion, Vector
from niddy import Model, bundle, linear, preview, _three_euler

PLANK, PLANK_DK, BARREL, HOOP, IRON, DARK = 0x7a5a3a, 0x5a4028, 0x6e4a2c, 0x3b3936, 0x6c7378, 0x2a2624
HAY, HAY_LT, HAY_DK, STRAW, TWINE = 0xc9a245, 0xd8b45c, 0xa8842f, 0xb89a4a, 0x6b5a3a
BRASS, RUST, BURLAP, GREEN, CUT = 0xb08d3a, 0x7b4a2e, 0x9a8462, 0x4f6b4a, 0xb89a6a
TAU = math.tau


def mix(a, b, t):
    """Blend of two palette colours."""
    return sum(round((a >> s & 255) * (1 - t) + (b >> s & 255) * t) << s for s in (16, 8, 0))


# ---- mesh helpers: everything below is a loft, so a prop has no hidden faces ----

def loft(m, rings, bands, ends=(None, None), around=True, loop=False, smooth=True, angle=42, jit=0.0, pos=(0, 0, 0), rot=(0, 0, 0), ao=True, out=None):
    """Skins a list of point rings (all n points, or a single point for a tip).
    bands: one (colour, surface[, tone]) for every gap between rings; colour may be f(i) for the i-th side,
    and a pair (from, to) fades along the loft.
    ends: the same for flat end caps. out: a point the surface faces away from (default: by volume)."""
    mat = _three_euler(rot)
    pts, ids = [], []
    for r in rings:
        ids.append(range(len(pts), len(pts) + len(r)))
        pts += [mat @ Vector(p) + Vector(pos) for p in r]
    n = max(len(r) for r in rings)
    polys = []
    pairs = list(zip(ids, ids[1:])) + ([(ids[-1], ids[0])] if loop else [])
    for k, (a, b) in enumerate(pairs):
        for i in range(n if around else n - 1):
            j = (i + 1) % n
            q = list(dict.fromkeys((a[i % len(a)], a[j % len(a)], b[j % len(b)], b[i % len(b)])))
            polys.append((q, bands[k % len(bands)], i, set(a)))
    for ring, spec, rev in ((ids[0], ends[0], True), (ids[-1], ends[1], False)):
        if spec:
            polys.append((list(ring)[::-1] if rev else list(ring), spec, 0, set()))

    def newell(q):
        c = Vector()
        for x, y in zip(q, q[1:] + q[:1]):
            c += (pts[x] - pts[polys_o]).cross(pts[y] - pts[polys_o])
        return c / 2
    polys_o = 0
    area = [newell(q) for q, *_ in polys]
    if out is None:
        mid = sum(pts, Vector()) / len(pts)
        vol = sum(a.dot(sum((pts[i] for i in q), Vector()) / len(q) - mid) for a, (q, *_) in zip(area, polys))
    else:
        vol = sum(a.dot(sum((pts[i] for i in q), Vector()) / len(q) - Vector(out)) for a, (q, *_) in zip(area, polys))
    if vol < 0:
        area = [-a for a in area]
        polys = [(q[::-1], *rest) for q, *rest in polys]
    share = {}
    for f, (q, *_) in enumerate(polys):
        for i in q:
            share.setdefault(i, []).append(f)
    unit = [a.normalized() if a.length > 1e-12 else Vector((0, 1, 0)) for a in area]
    cos = math.cos(math.radians(angle))
    for f, (q, spec, i, first) in enumerate(polys):
        if area[f].length < 1e-9:
            continue
        color, surface, tone = (*spec, 1.0)[:3]
        tone *= 1 + m.rng.uniform(-jit, jit)
        c = color(i) if callable(color) else color
        c0, c1 = (linear(x) * tone for x in (c if isinstance(c, tuple) else (c, c)))
        ns = []
        for v in q:
            s = sum((area[g] for g in share[v] if unit[g].dot(unit[f]) > cos), Vector()) if smooth else unit[f]
            ns.append(s.normalized())
        m.faces.append(([pts[v].copy() for v in q], ns, [(c0 if v in first else c1).copy() for v in q], surface, ao, unit[f].copy()))


def ring(r, y, n, phase=0.0, warp=None, cx=0.0, cz=0.0, rz=None):
    """Horizontal ring; warp(angle) scales the radius, rz makes it an ellipse."""
    out = []
    for i in range(n):
        a = TAU * i / n + phase
        k = warp(a) if warp else 1
        out.append((cx + math.cos(a) * r * k, y, cz + math.sin(a) * (rz or r) * k))
    return out


def turn(m, prof, bands, n=14, bottom=None, top=None, warp=None, phase=0.0, **k):
    """Lathe about Y through [(radius, y)...]; bottom / top close it with one flat face."""
    loft(m, [ring(r, y, n, phase, warp) if r > 1e-6 else [(0, y, 0)] for r, y in prof], bands, (bottom, top), **k)


def bar(m, a, b, w, h, color, surface="planks", ch=0.008, up=(0, 1, 0), end=None, tone=1.0, wear=1.16, cap=None):
    """Squared timber from a to b, w across and h along `up`, with worn (lighter) chamfers. end=(w, h) tapers it."""
    a, b = Vector(a), Vector(b)
    d = (b - a).normalized()
    u = Vector(up)
    if abs(u.dot(d)) > 0.95:
        u = Vector((0, 0, 1))
    u = (u - d * u.dot(d)).normalized()
    s = d.cross(u)
    rings = []
    for p, (ww, hh) in ((a, (w, h)), (b, end or (w, h))):
        x, y = ww / 2, hh / 2
        c = min(ch, x * 0.8, y * 0.8)
        o = [(x, y - c), (x - c, y), (-x + c, y), (-x, y - c), (-x, -y + c), (-x + c, -y), (x - c, -y), (x, -y + c)] if ch else [(x, y), (-x, y), (-x, -y), (x, -y)]
        rings.append([p + s * i + u * j for i, j in o])
    n = len(rings[0])
    shade = tone * (1 + m.rng.uniform(-0.07, 0.07))
    c0, c1 = color, mix(color, 0xd8cfc0, (wear - 1))
    e = cap or (color, surface, shade * 1.05)
    loft(m, rings, [(lambda i: c1 if ch and i % 2 == 0 else c0, surface, shade)], (e, e), smooth=False)


def leg(m, top, foot, w, d, color=PLANK_DK, surface="bark", tone=1.0):
    """Splayed leg with level ends."""
    rings = [[(x + i * w / 2, y, z + j * d / 2) for i, j in ((1, 1), (-1, 1), (-1, -1), (1, -1))] for x, y, z in (foot, top)]
    s = tone * (1 + m.rng.uniform(-0.07, 0.07))
    loft(m, rings, [(color, surface, s)], ((color, surface, s), (color, surface, s)), smooth=False)


def tube(m, path, r, color, surface="metal", n=5, tone=1.0, ends=True):
    """Round bar through points; r a number or one per point."""
    pts = [Vector(p) for p in path]
    rad = r if isinstance(r, (list, tuple)) else [r] * len(pts)
    rings, up = [], None
    for i, p in enumerate(pts):
        d = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        up = up or d.orthogonal().normalized()
        up = (up - d * up.dot(d)).normalized()
        s = d.cross(up)
        rings.append([p + (up * math.cos(t) + s * math.sin(t)) * rad[i] for t in (TAU * j / n for j in range(n))])
    e = (color, surface, tone) if ends else None
    loft(m, rings, [(color, surface, tone)], (e, e), angle=80)


def straw(m, spots, length=0.07, width=0.02, colors=(HAY_LT, HAY, STRAW), lim=None):
    """Loose straws: thin blades (point, direction) sticking out of hay. The game's material draws one side, so each is a sliver with two.
    lim: (min, max) corners the tips stay inside (the kit's bounds and a little)."""
    for p, d in spots:
        p, d = Vector(p), Vector(d).normalized()
        s = d.orthogonal().normalized() * width / 2
        s.rotate(Quaternion(d, m.rng.uniform(0, TAU)))
        l = length * m.rng.uniform(0.7, 1.15)
        c = linear(m.rng.choice(colors)) * m.rng.uniform(0.85, 1.1)
        tip = p + d * l
        if lim:
            tip = Vector(max(a, min(b, t)) for a, b, t in zip(*lim, tip))
        for q in ([p - s, p + s, tip], [p + s, p - s, tip]):
            n = (q[1] - q[0]).cross(q[2] - q[0]).normalized()
            m.faces.append((q, [n] * 3, [c * 0.7, c * 0.7, c.copy()], "hay", False, n))


def stave_tone(seed, base, n, amount=0.16):
    """A slightly different tone for each stave / board."""
    r = random.Random(seed)
    t = [mix(base, 0xb08a5a if r.random() < 0.5 else 0x2a1c12, r.uniform(0, amount)) for _ in range(n)]
    return lambda i: t[i % n]


# ---- hay ----

def hay_bale():
    m = Model("hay_bale")
    r = m.rng

    def section(x, hy, hz, wob=0.006):
        c = 0.045
        o = [(hy, hz - c), (hy - c, hz), (-hy + c, hz), (-hy, hz - c), (-hy, -hz + c), (-hy + c, -hz), (hy - c, -hz), (hy, -hz + c)]
        return [(x, max(0.0, 0.25 + y + r.uniform(-wob, wob)) if y > -hy else 0.0, z + r.uniform(-wob, wob)) for y, z in o]
    xs = [(-0.6, .215, .265), (-0.575, .245, .295), (-0.44, .252, .303), (-0.325, .243, .292), (-0.295, .243, .292),
          (-0.15, .25, .3), (0.0, .254, .306), (0.15, .25, .3), (0.295, .243, .292), (0.325, .243, .292), (0.44, .252, .303), (0.575, .245, .295), (0.6, .215, .265)]
    tones = [HAY_DK, HAY, HAY_LT, TWINE, HAY, mix(HAY, HAY_DK, .5), HAY_LT, HAY, TWINE, mix(HAY, HAY_DK, .4), HAY, HAY_DK]
    # The bands between are the flakes a baler presses, each its own tone.
    loft(m, [section(*x) for x in xs], [(c, "fabric" if c == TWINE else "hay") for c in tones], ((HAY_LT, "hay"), (HAY, "hay")), smooth=False, jit=0.04)
    for x in (-0.31, 0.31):  # knots
        loft(m, [[(x - .02, .5, -.06), (x + .02, .5, -.06), (x + .02, .5, -.02), (x - .02, .5, -.02)], [(x, .52, -.04)]], [(TWINE, "fabric", 1.2)], smooth=False)
    straw(m, [((r.uniform(-.55, .55), .49, s * .27), (r.uniform(-.8, .8), .25, s * .3)) for s in (1, -1) for _ in range(5)]
          + [((s * .585, r.uniform(.08, .42), r.uniform(-.2, .2)), (s * .35, r.uniform(-.6, .6), r.uniform(-1, 1))) for s in (1, -1) for _ in range(5)]
          + [((r.uniform(-.5, .5), r.uniform(.05, .3), s * .29), (r.uniform(-1, 1), r.uniform(-.5, .5), s * .25)) for s in (1, -1) for _ in range(5)], .1, lim=((-.618, .004, -.322), (.618, .523, .322)))
    return m


def round_bale():
    m = Model("round_bale")
    r, n = m.rng, 18
    warp = lambda a: 1 + 0.008 * math.sin(3 * a + 1)
    h = [HAY, mix(HAY, HAY_DK, .45), HAY_LT]
    prof = [(.555, 0), (.592, .04), (.6, .2), (.592, .215), (.592, .24), (.602, .44), (.594, .455), (.594, .48), (.602, .68), (.592, .695), (.592, .72), (.59, .86), (.55, .9),
            (.41, .897), (.4, .907), (.25, .9), (.24, .91)]
    bands = [(HAY_DK, "hay"), (h[0], "hay"), (h[0], "hay"), (TWINE, "fabric"), (h[1], "hay"), (h[1], "hay"), (TWINE, "fabric"), (h[0], "hay"), (h[0], "hay"), (TWINE, "fabric"), (h[1], "hay"), (h[2], "hay"),
             (h[0], "hay"), (HAY_DK, "hay", .7), (h[2], "hay"), (HAY_DK, "hay", .7)]
    # Fold the tiny lips away: a wrap is a darker band pressed into the hay.
    keep = [i for i in range(len(prof)) if i not in (2, 5, 8)]
    turn(m, [prof[i] for i in keep], [bands[i] for i in keep[:-1]], n, (HAY_DK, "hay"), (h[1], "hay"), warp, jit=0.05, angle=35)
    spots = []
    for _ in range(16):
        a, y = r.uniform(0, TAU), r.uniform(.06, .84)
        spots.append(((math.cos(a) * .59, y, math.sin(a) * .59), (math.cos(a) * .3 - math.sin(a), r.uniform(-.5, .5), math.sin(a) * .3 + math.cos(a))))
    for _ in range(8):
        a = r.uniform(0, TAU)
        spots.append(((math.cos(a) * .4, .895, math.sin(a) * .4), (-math.sin(a), .22, math.cos(a))))
    straw(m, spots, 0.1, 0.022, lim=((-.62, 0, -.62), (.62, .928, .62)))
    return m


# ---- coopered things ----

def cask(m, length, end_r, belly, hoops, n, wood, seed, hoop_w, **k):
    """Barrel shell along Y from 0 to length: bulging staves, hoops, recessed heads."""
    rad = lambda y: end_r + (belly - end_r) * (1 - (2 * y / length - 1) ** 2)
    st = stave_tone(seed, wood, n, .38)
    s = (st, "bark")
    head = (mix(wood, PLANK, .5), "planks", .9)
    e = 0.035 * (1 if length > 1 else .7)
    prof, bands = [(end_r - .045, e), (end_r - .03, 0), (end_r, 0)], [(wood, "bark", .8), (wood, "bark", 1.2)]
    for y in hoops:
        a, b = y - hoop_w / 2, y + hoop_w / 2
        up = y > length / 2
        # Each hoop is a band with one lip, on the side people see: its upper (outer) edge.
        if up:
            prof += [(rad(a) + .008, a), (rad(b) + .010, b), (rad(b) - .004, b + .002)]
            bands += [s, (HOOP, "metal", 1.15), (HOOP, "metal", 1.5)]
        else:
            prof += [(rad(a) - .004, a - .002), (rad(a) + .010, a), (rad(b) + .008, b)]
            bands += [s, (HOOP, "metal", 1.5), (HOOP, "metal", 1.15)]
    prof += [(end_r, length), (end_r - .03, length), (end_r - .045, length - e)]
    bands += [s, (wood, "bark", 1.25), (wood, "bark", .8)]
    turn(m, prof, bands, n, head, head, angle=35, **k)


def barrel():
    m = Model("barrel")
    cask(m, 1.2, .35, .402, (.14, .42, .78, 1.06), 14, BARREL, 5, .06)
    # Bung in the belly
    turn(m, [(.036, 0), (.03, .022)], [(CUT, "bark")], 7, None, (CUT, "bark", 1.1), pos=(0, .6, -.388), rot=(-math.pi / 2, 0, 0))
    return m


def keg():
    m = Model("keg")
    cask(m, .67, .222, .268, (.1, .235, .435, .57), 14, mix(BARREL, 0x8a5a30, .5), 9, .042, pos=(0, .4, -.335), rot=(math.pi / 2, 0, 0))
    # Tap on the front head, bung on top
    turn(m, [(.03, 0), (.026, .03), (.018, .032), (.016, .055)], [(BRASS, "metal")], 7, None, (BRASS, "metal"), pos=(0, .27, -.31), rot=(-math.pi / 2, 0, 0))
    tube(m, [(0, .285, -.352), (0, .205, -.354)], [.015, .013], BRASS)
    bar(m, (-.035, .315, -.35), (.035, .315, -.35), .016, .018, PLANK, ch=0)
    turn(m, [(.034, 0), (.028, .022)], [(CUT, "bark")], 7, None, (CUT, "bark", 1.1), pos=(0, .66, 0))
    # Cradle: two rails and two saddles with raised cheeks
    for x in (-.19, .19):
        bar(m, (x, .035, -.31), (x, .035, .31), .07, .07, PLANK_DK, "boards", .01)
    for z in (-.2, .2):
        o = [(-.25, .07), (.25, .07), (.25, .175), (.2, .19), (.1, .135), (-.1, .135), (-.2, .19), (-.25, .175)]
        loft(m, [[(x, y, z + d) for x, y in o] for d in (-.035, .035)], [(PLANK, "planks")], ((PLANK, "planks"), (PLANK, "planks")), smooth=False)
    return m


# ---- sheet metal ----

def drum():
    m = Model("drum")
    n, blue = 14, 0x4a6a86
    r = random.Random(3)
    rusty = [r.random() < .4 for _ in range(n)]
    low = lambda i: (mix(blue, RUST, .85), mix(blue, RUST, .45 if rusty[i] else .05))
    worn = mix(blue, 0xb9b2a4, .22)
    prof = [(.284, 0), (.3, .012), (.3, .032), (.284, .042), (.284, .275), (.303, .3), (.284, .325), (.284, .575), (.303, .6), (.284, .625), (.284, .845), (.3, .856), (.3, .882), (.275, .885), (.27, .862)]
    b = (blue, "metal")
    bands = [(RUST, "metal", .8), (RUST, "metal"), (RUST, "metal", .8), (low, "metal"), (worn, "metal"), (worn, "metal"), (mix(blue, 0xb9b2a4, .1), "metal"), (worn, "metal"), (worn, "metal"),
             b, (worn, "metal"), (worn, "metal"), (IRON, "metal", 1.2), (IRON, "metal", .7)]
    turn(m, prof, bands, n, (RUST, "metal", .6), (mix(IRON, RUST, .25), "metal"), angle=35)
    for x, z, s in ((.14, -.1, .042), (-.12, .14, .026)):  # bungs
        turn(m, [(s, 0), (s, .014), (s * .6, .02)], [(HOOP, "metal"), (HOOP, "metal", 1.5)], 7, None, (HOOP, "metal", 1.3), pos=(x, .862, z))
    # Faded paint label on the front
    a0 = -math.pi / 2
    pts = lambda y: [(math.cos(a0 + d) * .2875, y, math.sin(a0 + d) * .2875) for d in (-.45, -.2244, .2244, .45)]
    loft(m, [pts(.37), pts(.53)], [(0xb9b2a4, "metal", .85)], around=False, out=(0, .45, 0))
    return m


def churn(name, k, big):
    """Dairy churn: k scales the kit's proportions; the big one has hoops and a brass plate."""
    m = Model(name)
    n = 14 if big else 12
    met = mix(IRON, 0x9aa3a6, .4) if big else mix(IRON, 0xb9b2a4, .22)
    s, w, d = (met, "metal"), (met, "metal", 1.18), (HOOP, "metal", 1.3)
    if big:
        prof = [(.158, 0), (.172, .012), (.172, .045), (.164, .05), (.164, .235), (.173, .245), (.173, .27), (.164, .28), (.164, .485), (.172, .5), (.16, .54), (.1, .607), (.084, .64), (.082, .7), (.1, .712), (.1, .738), (.075, .756), (.035, .764)]
        bands = [d, d, d, s, d, d, d, s, w, w, s, s, s, w, w, w, w]
    else:
        prof = [(.16, 0), (.171, .012), (.171, .04), (.163, .046), (.165, .47), (.17, .49), (.155, .535), (.1, .598), (.08, .63), (.079, .7), (.1, .713), (.1, .738), (.07, .758), (.03, .765)]
        bands = [d, d, d, s, w, w, s, s, s, w, w, w, w]
    turn(m, [(r * k, y * k) for r, y in prof], bands, n, (HOOP, "metal"), w, angle=38)
    for q in (-1, 1):  # D handles on the shoulders
        tube(m, [(q * .15 * k, .56 * k, 0), (q * .19 * k, .55 * k, 0), (q * .191 * k, .46 * k, 0), (q * .16 * k, .44 * k, 0)], .0125 * k, HOOP, n=5, tone=1.3, ends=False)
    tube(m, [(-.045 * k, .757 * k, 0), (-.03 * k, .77 * k, 0), (.03 * k, .77 * k, 0), (.045 * k, .757 * k, 0)], .009 * k, HOOP, n=4, tone=1.3, ends=False)
    if big:
        a0 = -math.pi / 2
        pts = lambda y: [(math.cos(a0 + a) * .2675, y, math.sin(a0 + a) * .2675) for a in (-.36, -.2244, .2244, .36)]
        loft(m, [pts(.55), pts(.66)], [(BRASS, "metal", .95)], around=False, out=(0, .6, 0))
    return m


def watering_can():
    m = Model("watering_can")
    g, w = (GREEN, "metal"), (mix(GREEN, 0xb9b2a4, .25), "metal")
    prof = [(.128, 0), (.136, .01), (.13, .022), (.124, .13), (.13, .138), (.124, .146), (.118, .235), (.125, .245), (.108, .247), (.104, .2)]
    turn(m, prof, [w, w, g, w, w, g, w, w, (GREEN, "metal", .7)], 12, (GREEN, "metal", .7), (0x26302a, "metal"), angle=38, pos=(0, 0, .03))
    # Half hood over the mouth at the front
    hood = [[(math.cos(a) * r, y, .03 - math.sin(a) * r) for a in (0.15, .8, 1.57, 2.34, 2.99)] for r, y in ((.118, .247), (.06, .285))]
    loft(m, hood, [g], around=False, out=(0, .2, .03))
    loft(m, [hood[1], [(0, .285, .03)]], [w], around=False, out=(0, .2, .03))
    loft(m, [hood[0][::-1], hood[1][::-1]], [(GREEN, "metal", .5)], around=False, out=(0, .6, -.4))
    # Spout, brace and rose
    tube(m, [(0, .06, -.075), (0, .17, -.175), (0, .262, -.24)], [.034, .024, .019], GREEN, n=6)
    tube(m, [(0, .235, -.085), (0, .212, -.2)], .008, GREEN, n=4, tone=1.2)
    d = math.atan2(.8, 1)
    turn(m, [(.017, 0), (.05, .05), (.052, .062)], [(BRASS, "metal", .9), (BRASS, "metal", 1.2)], 9, None, (BRASS, "metal", .8), pos=(0, .25, -.232), rot=(-d, 0, 0))
    # One hoop handle from the front of the mouth over to the back
    tube(m, [(0, .28, -.03), (0, .345, .0), (0, .362, .06), (0, .33, .125), (0, .24, .163), (0, .13, .15)], .0125, HOOP, n=5, tone=1.5)
    return m


def gas_can():
    m = Model("gas_can")
    red, wr = 0x9a2620, mix(0x9a2620, 0xb9b2a4, .22)
    # Jerry can: side outline (z, y), sloped shoulder at the spout
    o = [(-.13, 0), (.13, 0), (.17, .04), (.17, .4), (.13, .44), (-.05, .44), (-.17, .36), (-.17, .04)]
    c = Vector((0, .21))

    def sect(x, k):
        return [(x, max(0, c.y + (y - c.y) * (1 - k / .22)), c.x + (z - c.x) * (1 - k / .17)) for z, y in o]
    rings = [sect(-.076, .055), sect(-.09, .042), sect(-.09, .02), sect(-.072, 0), sect(-.008, 0), sect(-.008, -.007), sect(.008, -.007), sect(.008, 0), sect(.072, 0), sect(.09, .02), sect(.09, .042), sect(.076, .055)]
    r, w, dk = (red, "metal"), (wr, "metal"), (red, "metal", .7)
    loft(m, rings, [dk, r, w, r, w, w, w, r, w, r, dk], ((red, "metal", .85), (red, "metal", .85)), smooth=False)
    for s in (-1, 1):  # the pressed cross
        for d in (-1, 1):
            a, b = Vector((s * .076, .09, -.085 * d)), Vector((s * .076, .325, .085 * d))
            u = (b - a).normalized().cross(Vector((1, 0, 0))) * .014
            t = Vector((s * .011, 0, 0))
            loft(m, [[a - u, a + u, b + u, b - u], [a - u * .6 + t, a + u * .6 + t, b + u * .6 + t, b - u * .6 + t]], [w], (None, w), smooth=False)
    for x in (-.045, .045):  # twin carrying bars
        bar(m, (x, .495, -.02), (x, .495, .125), .022, .022, 0x7a1e1a, "metal", 0)
    for z in (-.02, .125):
        bar(m, (0, .435, z), (0, .5, z), .108, .02, 0x7a1e1a, "metal", 0)
    d = math.radians(38)
    turn(m, [(.03, 0), (.028, .05), (.041, .052), (.041, .078), (.03, .086)], [r, (HOOP, "metal"), (HOOP, "metal"), (HOOP, "metal", 1.4)], 8, None, (HOOP, "metal", 1.2), pos=(0, .4, -.095), rot=(-d * .5, 0, 0))
    return m


def propane_tank():
    m = Model("propane_tank")
    n, cr = 14, 0xaaa594
    b, dk = (cr, "metal"), (DARK, "metal", 1.2)
    prof = [(.15, 0), (.165, .008), (.165, .07), (.15, .075), (.178, .105), (.189, .15), (.189, .44), (.194, .447), (.194, .463), (.189, .47), (.189, .72), (.176, .79), (.14, .84), (.08, .868)]
    rr = random.Random(4)
    st = [rr.random() < .35 for _ in range(n)]
    bands = [dk, dk, dk, (mix(cr, RUST, .6), "metal"), (lambda i: (mix(cr, RUST, .5), mix(cr, RUST, .25 if st[i] else .05)), "metal"), b, (cr, "metal", .9), (cr, "metal", 1.08), (cr, "metal", .9), (0x7a3a34, "metal"), b, b, b]
    turn(m, prof, bands, n, dk, b, angle=36)
    # Valve and hand wheel
    turn(m, [(.035, 0), (.035, .03), (.02, .032), (.02, .075)], [(BRASS, "metal", .8)], 7, None, None, pos=(0, .864, 0))
    turn(m, [(.03, 0), (.042, .01), (.042, .022), (.03, .03)], [(0x7a3a34, "metal", 1.1)], 8, (0x7a3a34, "metal"), (0x7a3a34, "metal", 1.2), pos=(0, .93, 0))
    bar(m, (0, .905, 0), (0, .905, -.075), .03, .03, BRASS, "metal", 0)
    # Valve guard: two curved plates with a gap at the front and back
    for side in (0, math.pi):
        arc = [side + a for a in (-1.12, -.56, 0, .56, 1.12)]
        P = lambda r, y: [(math.cos(a) * r, y, math.sin(a) * r) for a in arc]
        prof2 = [P(.122, .845), P(.112, .985), P(.106, 1.0), P(.094, .985), P(.104, .845)]
        e = lambda i: [q[i] for q in prof2]
        loft(m, prof2, [b, (cr, "metal", 1.1), (cr, "metal", 1.1), (cr, "metal", .75)], around=False, angle=50, out=(math.cos(side) * .108, .92, math.sin(side) * .108))
        for i in (0, -1):
            q = e(i)
            loft(m, [q[:2][::1], [q[4], q[3]]], [b], around=False, smooth=False, out=(math.cos(side) * .108, .92, math.sin(side) * .108))
    return m


# ---- rubber ----

def tire():
    m = Model("tire")
    n, rub = 16, 0x2e2a28
    rim, rim_dk = 0x8a7038, mix(0x8a7038, RUST, .55)
    t, side = (rub, "flat"), (mix(rub, 0x5d5a55, .22), "flat")
    prof = [(.31, .045), (.35, .02), (.47, 0), (.535, .045), (.55, .1), (.55, .23), (.535, .285), (.47, .33), (.35, .31), (.31, .285),
            (.295, .285), (.27, .2), (.12, .185)]
    # Closed shell: tyre, then a dished wheel with a hub; the underside mirrors it.
    prof = [(.12, .145), (.27, .13), (.295, .045)] + prof
    d, r = (rim_dk, "metal"), (rim, "metal")
    bands = [r, d, (rim, "metal", 1.2), side, side, t, t, t, t, t, side, side, (rim, "metal", 1.2), d, r]
    turn(m, prof, bands, n, (HOOP, "metal"), (HOOP, "metal"), angle=40)
    turn(m, [(.075, .18), (.07, .235), (.04, .245)], [r, (rim, "metal", 1.2)], 8, None, (DARK, "metal"), angle=30)
    for i in range(5):  # wheel nuts
        a = TAU * i / 5 + .3
        turn(m, [(.018, .18), (.014, .207)], [(HOOP, "metal", 1.4)], 4, None, (HOOP, "metal", 1.6), pos=(math.cos(a) * .15, 0, math.sin(a) * .15))
    # Tractor lugs: slanted bars reaching in from alternate shoulders
    k = 12
    for i in range(2 * k):
        a, up = TAU * i / (2 * k), i % 2
        y0, y1 = (.315, .135) if up else (.015, .195)
        lugs = []
        for y, r0, r1, w, sh in ((y0, .5, .562, .05, 0), (y1, .54, .59, .038, .17)):
            lugs.append([(math.cos(a + sh + q * w) * rr, y, math.sin(a + sh + q * w) * rr) for q, rr in ((-1.3, r0 - .02), (-.8, r1), (.8, r1), (1.3, r0 - .02))])
        loft(m, lugs, [(lambda i: mix(rub, 0x77746e, .3 if i == 1 else .08), "flat")], ((rub, "flat", 1.1), (rub, "flat")), around=False, smooth=False, out=(math.cos(a + .08) * .52, .165, math.sin(a + .08) * .52))
    return m


def hose_coil():
    m = Model("hose_coil")
    n, g = 13, 0x3a5c3e
    t = [(g, "flat"), (g, "flat", .85)]
    # Three turns outside, two inside; only the outer skin of the stack is modelled
    prof = [(.23, 0), (.3, 0), (.322, .024), (.3, .047), (.322, .071), (.3, .094), (.272, .118), (.244, .094), (.2, .1), (.18, .05)]
    turn(m, prof, t, n, loop=True, angle=62)
    # The last turn lies loose on top and runs out to the brass nozzle
    path = []
    for i in range(11):
        a = .35 + TAU * .93 * i / 10
        r = .215 + .035 * math.sin(a * 1.5 + .5)
        path.append((math.cos(a) * r, .117 + (.006 if i % 3 else 0), math.sin(a) * r))
    path += [(.302, .085, -.13), (.285, .031, -.235), (.25, .026, -.31)]
    tube(m, path, .024, g, "flat", 4, 1.15)
    tube(m, [(.252, .027, -.3), (.249, .032, -.345), (.247, .034, -.395)], [.026, .022, .032], BRASS, "metal", 7)
    return m


# ---- wood ----

def log_stump():
    m = Model("log_stump")
    n = 16
    bark, r = 0x54402c, m.rng
    flute = lambda a: 1 + .028 * math.sin(5 * a) + .018 * math.sin(3 * a + 1.3)
    tones = [mix(bark, 0x2a1c12 if i % 2 else 0x8a7354, r.uniform(.05, .32)) for i in range(n)]
    moss = lambda i: (mix(tones[i], 0x46582f, .6 if 3 <= i <= 9 else .15), tones[i])
    prof = [(.307, 0), (.299, .07), (.294, .22), (.291, .36), (.297, .478), (.287, .503), (.262, .507), (.17, .507), (.158, .508), (.07, .51)]
    bands = [(lambda i: (moss(i)[0],) * 2, "bark", .85), (moss, "bark"), (lambda i: tones[i], "bark"), (lambda i: tones[(i + 1) % n], "bark"), (bark, "bark", 1.25), (0x8a6c44, "flat"), (CUT, "bark"), (0x9a7a4c, "flat"), (CUT, "flat", 1.05)]
    turn(m, prof, bands, n, (bark, "bark", .6), (0x9a7a4c, "flat"), flute, angle=30)
    # A drying crack across the rings
    m.cards([[(.02, .5125, -.015), (.24, .5105, .03), (.262, .5095, .055), (.225, .5105, .062)]], 0x2f2216)
    m.faces[-1] = tuple(m.faces[-1]) if m.faces[-1][5].y > 0 else (m.faces[-1][0][::-1], [Vector((0, 1, 0))] * 4, *m.faces[-1][2:5], Vector((0, 1, 0)))
    # Bracket fungus on the shady side
    for a, y, s in ((-1.95, .33, .062), (-1.62, .25, .078), (-1.98, .19, .05)):
        c = Vector((math.cos(a) * .285, y, math.sin(a) * .285))
        out, sd = Vector((math.cos(a), 0, math.sin(a))), Vector((-math.sin(a), 0, math.cos(a)))
        k = .031 / .078
        rim = [c + sd * (math.cos(t) * s) + out * (math.sin(t) * s * k * 1.0) for t in (0, .8, 1.57, 2.34, 3.14)]
        up = Vector((0, .022, 0))
        loft(m, [[c - up * 1.0], rim, [p + up * .5 for p in rim], [c + up * 1.3]], [(0x8a6a48, "flat"), (0xc4ad86, "flat"), (0xa8814f, "flat")], around=False, smooth=False, out=c - out * .02)
    return m


def anvil():
    m = Model("anvil")
    n = 12
    bark = 0x5a4028
    st = stave_tone(12, bark, n, .3)
    warp = lambda a: 1 + .02 * math.sin(4 * a + .6)
    turn(m, [(.238, 0), (.228, .1), (.236, .1), (.234, .145), (.224, .145), (.222, .57), (.205, .597)],
         [(st, "bark"), (HOOP, "metal", 1.4), (HOOP, "metal", 1.2), (HOOP, "metal", 1.4), (st, "bark"), (CUT, "bark", .8)], n, (bark, "bark"), (CUT, "bark", .85), warp, angle=30)

    def plate(y, hx, z0, z1, c=.018):
        return [(hx, y, z0 + c), (hx, y, z1 - c), (hx - c, y, z1), (-hx + c, y, z1), (-hx, y, z1 - c), (-hx, y, z0 + c), (-hx + c, y, z0), (hx - c, y, z0)]
    ir, wi = (0x43413f, "metal"), (0x7d7f80, "metal")
    loft(m, [plate(.597, .125, -.16, .17), plate(.628, .125, -.16, .17), plate(.655, .065, -.09, .1), plate(.69, .058, -.08, .1), plate(.735, .092, -.155, .235), plate(.805, .096, -.165, .24), plate(.818, .085, -.155, .23)],
         [ir, (0x43413f, "metal", 1.25), ir, ir, ir, wi], (None, wi), smooth=False)
    # Horn, slightly up-swept, and the hardy hole
    path, rad = [(0, .765, -.15), (0, .772, -.22), (0, .785, -.29), (0, .797, -.358)], [.05, .044, .029, .009]
    tube(m, path, rad, 0x565656, "metal", 8, 1.1)
    m.box((.035, .818, .185), (.026, .004, .026), 0x1c1a18, bevel=0)
    # A hammer left leaning on the block
    bar(m, (.175, .02, -.222), (.12, .44, -.235), .024, .03, PLANK, "bark", 0)
    bar(m, (.065, .45, -.236), (.178, .463, -.236), .05, .05, 0x4b4947, "metal", .01, tone=1.2)
    return m


def saw_horse():
    m = Model("saw_horse")
    # Beam with two saw cuts in its top edge
    def sec(x, top=.76):
        return [(x, .682, .045), (x, top - .012, .05), (x, top, .038), (x, top, -.038), (x, top - .012, -.05), (x, .682, -.045)]
    xs = [(-.55, .76), (.12, .76), (.13, .735), (.14, .76), (.235, .76), (.245, .742), (.255, .76), (.55, .76)]
    w = (lambda i: mix(PLANK, 0xd8cfc0, .16 if i in (1, 3) else 0), "planks")
    loft(m, [sec(*x) for x in xs], [w, (CUT, "flat"), (CUT, "flat"), w, (CUT, "flat"), (CUT, "flat"), w], ((CUT, "flat", .9), (CUT, "flat", .9)), smooth=False)
    for s in (-1, 1):
        for z in (-1, 1):
            leg(m, (s * .42, .73, z * .062), (s * .475, 0, z * .265), .062, .056, tone=1.05)
        o = [(.09, .7), (-.09, .7), (-.158, .49), (.158, .49)]  # plywood gusset
        x = s * .462
        loft(m, [[(x + d + (.7 - y) * .075 * s, y, z) for z, y in o] for d in (-.011, .011)], [(PLANK, "boards", 1.15)], ((PLANK, "boards", 1.05),) * 2, smooth=False)
        bar(m, (s * .458, .25, -.225), (s * .458, .25, .225), .03, .06, PLANK_DK, "planks", 0)
    bar(m, (-.46, .285, 0), (.46, .295, 0), .05, .035, PLANK, "planks")
    return m


def pallet():
    m = Model("pallet")
    r = m.rng
    # Top boards along Z, hand-nailed: small gaps, uneven ends, one snapped short
    x, i = -.6, 0
    for w in (.17, .15, .165, .15, .17, .15, .165):
        gap = (1.2 - 1.12) / 6
        z0, z1 = -.5 + r.uniform(0, .012), .5 - r.uniform(0, .012)
        if i == 4:
            z1 = .17
        c = mix(PLANK, 0x8d7d6a, r.uniform(0, .55))
        bar(m, (x + w / 2, .1365 + r.uniform(-.001, .002), z0), (x + w / 2, .1365 + r.uniform(-.002, .001), z1), w, .027, c, "boards", .006)
        if i == 4:  # the splintered end
            loft(m, [[(x + .006, .123, z1), (x + w - .006, .123, z1), (x + w - .006, .149, z1), (x + .006, .149, z1)], [(x + .05, .125, z1 + .09), (x + .06, .125, z1 + .09), (x + .06, .145, z1 + .09), (x + .05, .145, z1 + .09)]], [(CUT, "boards", .9)], (None, (CUT, "flat")), smooth=False)
        x += w + gap
        i += 1
    for z in (-.44, 0, .44):  # runners: blocks on a bottom board
        bar(m, (-.6, .012, z), (.6, .012, z), .1, .024, PLANK_DK, "planks", 0)
        for bx in (-.525, 0, .525):
            bar(m, (bx - .072, .0735, z), (bx + .072, .0735, z), .09, .099, PLANK_DK, "planks", 0, tone=.95)
    for bx in (-.515, -.02, .33, .515):  # nail heads
        for z in (-.44, .44) if bx != .33 else (-.44, 0):
            m.box((bx, .1515, z), (.022, .004, .022), HOOP, "metal", bevel=0)
    return m


def feed_trough():
    m = Model("feed_trough")
    # Sides lean out; two boards each
    for s in (-1, 1):
        for (y0, z0), (y1, z1), c in (((.3, .12), (.42, .165), PLANK), ((.425, .167), (.54, .21), mix(PLANK, 0x8d7d6a, .35))):
            mid = ((y0 + y1) / 2, s * (z0 + z1) / 2)
            up = (0, y1 - y0, s * (z1 - z0))
            bar(m, (-.575, *mid), (.575, *mid), .03, math.hypot(y1 - y0, z1 - z0), c, "planks", .007, up=up)
        # End board, shaped, standing proud of the sides
        o = [(-.13, .28), (.13, .28), (.222, .53), (.19, .56), (-.19, .56), (-.222, .53)]
        loft(m, [[(s * .585 + d, y, z) for z, y in o] for d in (-.018, .018)], [(mix(PLANK, 0xd8cfc0, .1), "planks", 1.05)], ((PLANK_DK, "boards", 1.1),) * 2, smooth=False)
        for z in (-1, 1):
            leg(m, (s * .5, .32, z * .12), (s * .51, 0, z * .19), .062, .062)
        bar(m, (s * .507, .14, -.16), (s * .507, .14, .16), .03, .05, PLANK, "planks", 0)
    bar(m, (-.56, .293, 0), (.56, .293, 0), .235, .028, PLANK_DK, "planks", 0)
    # Grain, heaped a little to one end
    r, rows = m.rng, []
    for i in range(7):
        x = -.565 + 1.13 * i / 6
        h = .055 * math.sin(math.pi * (i + 1.3) / 7.5)
        rows.append([(x, .44, -.165), (x, .455 + h + r.uniform(-.008, .008), -.06), (x, .455 + h + r.uniform(-.008, .008), .06), (x, .44, .165)])
    loft(m, rows, [(0xa08040, "hay")], around=False, jit=.06, out=(0, 0, 0))
    straw(m, [((r.uniform(-.45, .45), .48, r.uniform(-.1, .1)), (r.uniform(-1, 1), .45, r.uniform(-1, 1))) for _ in range(8)], .09, .018)
    return m


# ---- wheelbarrow ----

def wheelbarrow():
    m = Model("wheelbarrow")
    g, w, inn = GREEN, mix(GREEN, 0xb9b2a4, .25), mix(GREEN, RUST, .45)

    def tray(y, hx, z0, z1, c, front=1.0):
        f = hx * front  # the nose is narrower
        return [(hx, y, z1 - c), (hx - c, y, z1), (-hx + c, y, z1), (-hx, y, z1 - c), (-f, y, z0 + c), (-f + c, y, z0), (f - c, y, z0), (f, y, z0 + c)]
    rings = [tray(.372, .185, -.27, .24, .05, .85), tray(.6, .295, -.455, .345, .07, .9), tray(.605, .312, -.472, .362, .075, .9), tray(.628, .312, -.472, .362, .075, .9), tray(.63, .285, -.445, .335, .07, .9), tray(.395, .175, -.258, .228, .05, .85)]
    loft(m, rings, [(g, "metal"), (w, "metal"), (w, "metal", 1.1), (w, "metal", 1.1), (inn, "metal", .9)], ((g, "metal", .7), (mix(RUST, 0x4a3a2c, .5), "soil")), smooth=False)
    for s in (-1, 1):
        # One ash shaft each side, axle to grip
        bar(m, (s * .078, .198, -.578), (s * .212, .372, .1), .04, .05, PLANK, "planks", .008, end=(.042, .052))
        bar(m, (s * .212, .372, .1), (s * .262, .53, .58), .042, .052, PLANK, "planks", .008, end=(.036, .04))
        tube(m, [(s * .259, .52, .55), (s * .274, .567, .715)], [.026, .024], DARK, "fabric", 7, 1.3)
        # Legs: bent bar with a skid
        tube(m, [(s * .2, .4, .03), (s * .222, .016, .13), (s * .222, .016, .27), (s * .205, .41, .23)], .0155, HOOP, n=5, tone=1.3)
        # Nose stay from the tray to the shaft
        tube(m, [(s * .13, .5, -.375), (s * .085, .215, -.52)], .013, HOOP, n=4, tone=1.3)
    tube(m, [(-.215, .15, .125), (.215, .15, .125)], .012, HOOP, n=4, tone=1.3)
    return m


def wheelbarrow_wheel():
    m = Model("wheelbarrow.wheel")
    k = dict(pos=(0, .2, -.55), rot=(0, 0, math.pi / 2))
    rub, rim = (0x2e2a28, "flat"), (0x8a3a24, "metal")
    turn(m, [(.142, -.03), (.178, -.034), (.194, -.018), (.194, .018), (.178, .034), (.142, .034), (.128, .016), (.128, -.016)],
         [(0x3a3634, "flat"), rub, (0x3a3634, "flat", 1.2), rub, (0x3a3634, "flat"), rim, (0x8a3a24, "metal", .8), rim], 14, loop=True, angle=40, **k)
    for i in range(3):
        a = math.pi * i / 3 + .4
        d = Vector((0, math.cos(a), math.sin(a))) * .134
        c = Vector((0, .2, -.55))
        bar(m, c - d, c + d, .024, .03, 0x8a3a24, "metal", 0, up=(1, 0, 0), tone=1.1)
    turn(m, [(.034, -.05), (.034, .05)], [(HOOP, "metal", 1.4)], 7, (HOOP, "metal", 1.6), (HOOP, "metal", 1.6), **k)
    return m


# ---- soft and grown things ----

def sack():
    m = Model("sack")
    n, r = 14, m.rng
    c, dk = mix(BURLAP, TWINE, .3), mix(BURLAP, TWINE, .6)
    stripe = mix(0x7a3a34, c, .5)
    # Two faded stripes front and back, as on a feed sack
    col = lambda i: stripe if i in (10, 3) else c
    lump = [r.uniform(-.018, .018) for _ in range(8)]

    def body(rad, y, amt, k, cx=0, cz=0):
        return [(cx + x, yy, cz + z) for x, yy, z in ring(rad, y, n, 0, lambda a: 1 + amt * (math.cos(4 * a + .5) * .6 + .5 * math.sin(3 * a + k)))]
    pleat = lambda rad, y, amt, cx, cz: [(cx + x, y + (.012 if i % 2 else -.012) * (amt > .15), cz + z) for i, (x, _, z) in enumerate(ring(rad, y, n, 0, None))] if amt == 0 else \
        [(cx + math.cos(TAU * i / n) * rad * (1 + (amt if i % 2 else -amt)), y + (.013 if i % 2 else -.013), cz + math.sin(TAU * i / n) * rad * (1 + (amt if i % 2 else -amt))) for i in range(n)]
    rings = [body(.185, 0, .03, 0), body(.232, .045, .05, .3), body(.24, .15, .045, .8), body(.228, .28, .05, 1.6, .006), body(.19, .39, .06, 2.4, .012, .004), body(.115, .46, .08, 3, .016, .006),
             ring(.056, .492, n, cx=.018, cz=.008), ring(.056, .522, n, cx=.02, cz=.008), pleat(.098, .572, .2, .024, .006), pleat(.105, .598, .2, .026, .004), pleat(.05, .55, .1, .022, .006)]
    loft(m, rings, [(col, "fabric", .85), (col, "fabric"), (col, "fabric"), (col, "fabric"), (col, "fabric"), (dk, "fabric"), (dk, "fabric", .8), (c, "fabric"), (c, "fabric", 1.15), (dk, "fabric", .7)],
         ((dk, "fabric", .7), (dk, "fabric", .4)), angle=50)
    turn(m, [(.054, 0), (.068, .008), (.068, .022), (.054, .03)], [(0x4a3a24, "fabric", 1.2)], 8, pos=(.019, .492, .008), angle=60)
    tube(m, [(.02, .507, -.05), (.0, .49, -.082), (-.012, .43, -.12)], .009, 0x4a3a24, "fabric", 4, 1.2)
    tube(m, [(.02, .507, -.05), (.045, .485, -.08), (.05, .445, -.108)], .009, 0x4a3a24, "fabric", 4, 1.2)
    return m


def gourd(m, prof, ribs, depth, color, dark, pos=(0, 0, 0), rot=(0, 0, 0), squash=1.0):
    """Ribbed pumpkin with dark creases (per-corner colour)."""
    n = ribs * 2
    at = len(m.faces)
    rings = []
    for r, y in prof:
        rings.append([(math.cos(TAU * i / n) * r * (1 - depth * (i % 2)), y, math.sin(TAU * i / n) * r * squash * (1 - depth * (i % 2))) for i in range(n)])
    loft(m, rings, [(color, "flat")], ((dark, "flat"), (dark, "flat")), angle=60, pos=pos, rot=rot)
    inv = _three_euler(rot).inverted()
    dk, lt = linear(dark), linear(color)
    for f in m.faces[at:]:
        for i, v in enumerate(f[0]):
            p = inv @ (v - Vector(pos))
            a = math.atan2(p.z / squash, p.x) / (TAU / n)
            crease = abs(round(a)) % 2 == 1
            f[2][i] = (dk if crease else lt) * m.rng.uniform(.97, 1.03)


def pumpkin():
    m = Model("pumpkin")
    gourd(m, [(.12, .012), (.2, 0), (.252, .075), (.262, .165), (.24, .26), (.17, .325), (.085, .335), (.045, .305)], 10, .085, 0xb5651d, 0x7c3d14)
    tube(m, [(0, .3, 0), (.004, .35, 0), (.012, .4, .008), (.05, .452, .02)], [.05, .03, .023, .03], 0x5a6a34, "bark", 6)
    # A leaf and a curl of vine
    p = [(-.01, .345, -.03), (-.075, .366, -.05), (-.15, .345, -.045), (-.185, .3, -.105), (-.115, .335, -.13), (-.06, .355, -.1)]
    for q in (p, p[::-1]):
        m.cards([[q[k] for k in t] for t in (((0, 1, 5), (1, 4, 5), (1, 2, 4), (2, 3, 4)))], 0x4a5f30)
    tube(m, [(.02, .345, -.01), (.09, .37, -.05), (.12, .345, -.1), (.17, .335, -.09)], [.012, .011, .01, .008], 0x5a6a34, "flat", 4)
    return m


def apple_basket():
    m = Model("apple_basket")
    n = 12
    lt, dk = 0x8a6c44, 0x664e30
    weave = lambda k: (lambda i: lt if (i + k) % 2 else dk)
    prof = [(.19, 0), (.205, .066), (.217, .132), (.229, .198), (.24, .262), (.254, .27), (.254, .3), (.228, .3), (.222, .27)]
    bands = [(weave(k), "fabric") for k in range(4)] + [(lt, "fabric"), (lt, "fabric", 1.1), (lt, "fabric", 1.15), (dk, "fabric", .6)]
    turn(m, prof, bands, n, (dk, "fabric", .6), (0x4a1f16, "flat", .7), angle=30)
    r = m.rng
    spots = [(0, .322, .0)] + [(math.cos(TAU * i / 6 + .3) * .142, .285 + r.uniform(0, .012), math.sin(TAU * i / 6 + .3) * .138) for i in range(6)]
    cols = [0x9a2f22, 0x8a2a1e, 0xa34a28, 0x8a2a1e, 0x9a7f34, 0x96301f, 0x7e251c]
    for i, (p, c) in enumerate(zip(spots, cols)):
        t = (r.uniform(-.35, .35), 0, r.uniform(-.35, .35))
        turn(m, [(.056, -.02), (.069, .012), (.05, .05), (0, .036)], [(c, "flat", .85), (c, "flat"), ((c, 0x3e2a18), "flat", 1.1)], 6, pos=p, rot=t, angle=75, phase=r.uniform(0, 1))
    # Bent-wood handle, side to side
    path = [(math.cos(a) * .238, .285 + math.sin(a) * .178, 0) for a in (0, .45, 1.0, 1.57, 2.14, 2.69, math.pi)]
    rings = []
    for i, p in enumerate(path):
        o = (Vector(p) - Vector((0, .24, 0))).normalized()
        q = Vector(p)
        rings.append([q + o * .012 + Vector((0, 0, .019)), q + o * .012 - Vector((0, 0, .019)), q - o * .01 - Vector((0, 0, .019)), q - o * .01 + Vector((0, 0, .019))])
    loft(m, rings, [(lambda i: mix(PLANK, 0xd8cfc0, .15) if i == 0 else PLANK_DK, "planks")], smooth=False)
    return m


# ---- scarecrow ----

HEAD_AT, HEAD_ROT = (0.0, 1.715, -0.01), (-0.1, 0, 0.13)
HEAD = [(.125, -.004), (.178, .07), (.188, .155), (.17, .24), (.11, .295)]


def head_point(x, y, lift=.006):
    """The point on the front of the pumpkin head at local (x, y), lifted off the skin."""
    for (r0, y0), (r1, y1) in zip(HEAD, HEAD[1:]):
        if y0 <= y <= y1:
            r = r0 + (r1 - r0) * (y - y0) / (y1 - y0)
            break
    r += lift
    return Vector(HEAD_AT) + _three_euler(HEAD_ROT) @ Vector((x, y, -math.sqrt(max(r * r - x * x, 0)) * .97))


def scarecrow():
    m = Model("scarecrow")
    r = m.rng
    # Foot: lapped cross with four braces; crooked pole
    bar(m, (-.3, .032, 0), (.3, .032, 0), .085, .064, PLANK_DK, "planks", 0)
    bar(m, (0, .034, -.3), (0, .034, .3), .085, .06, PLANK_DK, "boards", 0)
    for x, z in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        bar(m, (x * .2, .05, z * .2), (x * .03, .25, z * .03), .04, .035, PLANK, "bark", 0)
    tube(m, [(0, .04, 0), (.008, .9, 0), (0, 1.74, 0)], [.05, .044, .04], PLANK_DK, "bark", 6, 1.1)
    # Long coat: ragged hem, tied waist, sloping shoulders, open at the front over burlap
    coat, lining = 0x6b332e, 0x3a201d
    n = 12
    front = {8}  # the side that faces -Z: burlap shirt between the lapels

    def el(rx, rz, y, rag=0.0, cx=0.0):
        return [(cx + math.cos(TAU * i / n + .2618) * rx, y + (r.uniform(-rag, rag) + (rag if i % 2 else -rag)) if rag else y, math.sin(TAU * i / n + .2618) * rz) for i in range(n)]
    cc = [mix(coat, 0x2a1c1a if r.random() < .5 else 0x8a5a48, r.uniform(0, .22)) for _ in range(n)]
    cf = lambda i: mix(BURLAP, TWINE, .45) if i in front else cc[i]
    cl = lambda i: cc[(i + 3) % n]
    hem = el(.235, .165, .85, .035)
    loft(m, [[(x * .82, y + .02, z * .8) for x, y, z in hem], hem, el(.2, .135, 1.0), el(.176, .108, 1.075), el(.176, .108, 1.105), el(.212, .125, 1.24), el(.226, .125, 1.48), el(.2, .11, 1.6), el(.1, .075, 1.678)],
         [(lining, "fabric", .8), (cl, "fabric"), (cl, "fabric"), (TWINE, "fabric", 1.25), (cf, "fabric"), (cf, "fabric"), (cf, "fabric"), (cf, "fabric")], ((lining, "fabric", .5), (STRAW, "hay", .7)), angle=50)
    # Knotted belt ends, buttons, a patch
    tube(m, [(.02, 1.09, -.112), (.035, 1.02, -.142), (.03, .93, -.16)], .011, TWINE, "fabric", 4, 1.3)
    for p, s, c in (((-.125, 1.3, -.112), .1, 0x5b4a6e), ((.13, .97, -.128), .085, 0x7d6a48)):
        q = Vector(p)
        nx = Vector((p[0] * .55, 0, -.13)).normalized()
        sd = Vector((0, 1, 0)).cross(nx).normalized()
        o = [q + nx * .012 + sd * (i * s / 2) + Vector((0, j * s / 2, 0)) for i, j in ((-1, -.9), (.9, -1), (1, .9), (-.85, 1))]
        loft(m, [[v - nx * .02 for v in o], o], [(c, "fabric", 1.3)], (None, (c, "fabric")), smooth=False)
    # Straw at the hem and the collar
    straw(m, [((math.cos(a) * .17, .87, math.sin(a) * .11), (math.cos(a) * .35, -1, math.sin(a) * .3)) for a in (TAU * i / 11 + .1 for i in range(11))], .16, .03)
    straw(m, [((math.cos(a) * .07, 1.67, math.sin(a) * .06), (math.cos(a), r.uniform(-.1, .45), math.sin(a))) for a in (TAU * i / 9 for i in range(9))], .125, .028)
    # Pumpkin head, cocked to one side
    gourd(m, HEAD, 7, .07, 0xbf6420, 0x7c3a12, HEAD_AT, HEAD_ROT)
    ink, flesh = 0x1a100b, 0xd89a48

    def carve(top, bottom):
        """Cut opening between two polylines: pale cut edge behind, darkness in front."""
        for grow, lift, col in ((.009, .004, flesh), (0, .0085, ink)):
            rows = []
            for line, s in ((bottom, -1), (top, 1)):
                cx = sum(x for x, _ in line) / len(line)
                rows.append([head_point(x + math.copysign(grow, x - cx) * (abs(x - cx) > .01), y + s * grow, lift) for x, y in line])
            loft(m, rows, [(col, "flat")], around=False, smooth=False, ao=False, out=Vector(HEAD_AT) + Vector((0, .15, .1)))
    # Uneven slanted eyes and a stitched-wide jagged grin
    carve([(-.125, .222), (-.075, .2), (-.03, .166)], [(-.118, .17), (-.075, .15), (-.036, .152)])
    carve([(.03, .168), (.07, .214), (.112, .238)], [(.036, .15), (.07, .146), (.106, .178)])
    gx = [-.145, -.105, -.07, -.035, 0, .035, .07, .105, .14]
    carve([(x, y) for x, y in zip(gx, (.122, .088, .105, .07, .09, .066, .1, .09, .135))], [(x, y) for x, y in zip(gx, (.112, .07, .048, .056, .032, .05, .04, .066, .125))])
    # Slouched hat: drooping brim, band, crown bent over
    hr = (-.16, .3, .17)
    hat, hd = 0x3a3330, 0x2b2624
    hp = (-.028, 1.985, .0)
    brim = lambda rad, y, w: [(math.cos(TAU * i / 12) * rad, y + w * math.sin(TAU * i / 12 * 2 + .8), math.sin(TAU * i / 12) * rad) for i in range(12)]
    loft(m, [brim(.12, .012, 0), brim(.262, -.016, .02), brim(.268, .002, .02), brim(.155, .032, 0), brim(.146, .075, 0),
             [(x + .012, y + .01, z) for x, y, z in brim(.128, .14, .008)], [(x + .035, y + .01, z + .02) for x, y, z in brim(.07, .19, .01)]],
         [(hd, "fabric", .7), (hat, "fabric", 1.3), (hat, "fabric"), (0x6b332e, "fabric", 1.1), (hat, "fabric"), (hat, "fabric", 1.1)], (None, (hat, "fabric", .9)), angle=45, pos=hp, rot=hr)
    return m


def scarecrow_arms():
    m = Model("scarecrow.arms")
    r = m.rng
    coat = 0x6b332e
    bar(m, (-.53, 1.6, 0), (.53, 1.6, 0), .045, .045, PLANK_DK, "planks", 0)
    for s in (-1, 1):
        n = 7

        def cuff(x, ry, rz, rag=0.0, dy=0.0):
            return [(s * (x + (rag if i % 2 else -rag)), 1.6 + dy + math.cos(TAU * i / n) * ry, math.sin(TAU * i / n) * rz) for i in range(n)]
        cc = [mix(coat, 0x2a1c1a if r.random() < .5 else 0x8a5a48, r.uniform(0, .25)) for _ in range(n)]
        loft(m, [cuff(.12, .05, .06, dy=-.01), cuff(.24, .068, .068), cuff(.36, .062, .064), cuff(.5, .078, .078, .016, -.004), cuff(.475, .058, .058, .0, -.004)],
             [(lambda i: cc[i], "fabric")] * 3 + [(0x3a201d, "fabric", .8)], ((coat, "fabric"), (STRAW, "hay", .5)), angle=55)
        turn(m, [(.071, -.014), (.071, .014)], [(TWINE, "fabric", 1.3)], 8, pos=(s * .39, 1.6, 0), rot=(0, 0, math.pi / 2), angle=70)
        straw(m, [((s * .47, 1.6 + math.sin(a) * .025, math.cos(a) * .025), (s, math.sin(a) * .5, math.cos(a) * .5)) for a in (TAU * i / 7 for i in range(7))], .118, .03, lim=((-.605, 1.51, -.09), (.605, 1.69, .09)))
    return m


ALL = [hay_bale, barrel, watering_can, tire, drum, wheelbarrow, wheelbarrow_wheel, sack, lambda: churn("milk_can", 1, False), anvil, saw_horse, keg, pumpkin, apple_basket,
       gas_can, log_stump, propane_tank, feed_trough, scarecrow, scarecrow_arms, round_bale, hose_coil, pallet, lambda: churn("big_churn", 1.6, True)]

if __name__ == "__main__":
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    models = [f().drop_hidden() for f in ALL]
    if "--only" in args:
        want = args[args.index("--only") + 1].split(",")
        models = [m for m in models if m.name in want]
    if "--preview" in args:
        folder = args[args.index("--preview") + 1]
        for m in models:
            lo, hi = m.bounds()
            print(f"MODEL {m.name:20} {m.triangles():5} min {[round(v, 3) for v in lo]} max {[round(v, 3) for v in hi]}")
            m.shade(0.6)
        by = {m.name: m for m in models}
        for name, arms in (("wheelbarrow", "wheelbarrow.wheel"), ("scarecrow", "scarecrow.arms")):  # assembled, to judge
            if name in by and arms in by:
                by[name].merge(by[arms])
                models.remove(by[arms])
        tag = args[args.index("--tag") + 1] if "--tag" in args else "p"
        cols = int(args[args.index("--cols") + 1]) if "--cols" in args else 4
        per = cols * 2
        for i in range(0, len(models), per):
            preview(models[i:i + per], os.path.join(folder, f"{tag}{i // per}.png"), cols=min(cols, len(models[i:i + per])))
    else:
        bundle("props/props-yard", models)
