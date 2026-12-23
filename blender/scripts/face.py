"""
A sculpted face for figure.Part: one skin over the front of the head, whose shape is a side profile and a
width by height plus soft bumps and hollows (brow, sockets, nose, cheeks, lips, chin), with its colours
blended from corner to corner. Eyes are balls behind lids. Head space: pivot at the neck, the face is -z.
"""
import math
from mathutils import Vector
from niddy import linear


def table(points):
    """Smooth curve through (at, value) pairs."""
    def f(t):
        if t <= points[0][0]:
            return points[0][1]
        for i, ((a, u), (b, v)) in enumerate(zip(points, points[1:])):
            if t <= b:
                p, q = points[max(i - 1, 0)], points[min(i + 2, len(points) - 1)]
                k, d = (t - a) / (b - a), b - a
                m0 = (v - p[1]) / (b - p[0]) * d
                m1 = (q[1] - u) / (q[0] - a) * d
                return (2 * k ** 3 - 3 * k * k + 1) * u + (k ** 3 - 2 * k * k + k) * m0 + (3 * k * k - 2 * k ** 3) * v + (k ** 3 - k * k) * m1
        return points[-1][1]
    return f


def bump(x, y, at, size):
    return math.exp(-((x - at[0]) / size[0]) ** 2 - ((y - at[1]) / size[1]) ** 2)


def mix(a, b, k):
    k = max(0.0, min(1.0, k))
    return Vector([p + (q - p) * k for p, q in zip(a, b)])


def sheet(part, grid, colors, surface="flat", closed=False, flip=False, ao=True):
    """Rows of points as one smooth skin, a colour (linear) for each corner."""
    rows, cols = len(grid), len(grid[0])
    normals = [[Vector() for _ in range(cols)] for _ in range(rows)]
    quads = []
    for i in range(rows - 1):
        for j in range(cols if closed else cols - 1):
            k = (j + 1) % cols
            q = [(i, j), (i, k), (i + 1, k), (i + 1, j)]
            if flip:
                q.reverse()
            a, b, c, d = (grid[u][v] for u, v in q)
            n = (c - a).cross(d - b)
            if n.length < 1e-12:
                continue
            quads.append((q, n.normalized()))
            for u, v in q:
                normals[u][v] += n
    for q, n in quads:
        # A ring drawn together to a point: a triangle.
        q = [c for m, c in enumerate(q) if (grid[c[0]][c[1]] - grid[q[m - 1][0]][q[m - 1][1]]).length > 1e-7]
        if len(q) >= 3:
            part.faces.append(([grid[u][v].copy() for u, v in q], [normals[u][v].normalized() for u, v in q], [Vector(colors[u][v]) for u, v in q], surface, ao, n.copy()))


def ball(part, at, r, rings, sides=12, turn=0.0, flip=False):
    """The front of an eyeball: rings of (angle from its axis in degrees, colour)."""
    grid, cols = [], []
    for deg, col in rings:
        a = math.radians(deg)
        row = []
        for j in range(sides):
            t = math.tau * j / sides
            p = Vector((math.sin(a) * math.cos(t), math.sin(a) * math.sin(t), -math.cos(a))) * r
            c, s = math.cos(turn), math.sin(turn)
            row.append(Vector(at) + Vector((p.x * c + p.z * s, p.y, p.z * c - p.x * s)))
        grid.append(row)
        cols.append([linear(col)] * sides)
    sheet(part, grid, cols, closed=True, flip=flip, ao=False)


def lid(part, at, r, edge, back, skin, lash, side, turn, thick=0.0016, steps=9):
    """An eyelid: a strip of a sphere round the ball, from its edge (degrees up at a place across, -1..1) back into the socket."""
    grid, cols = [], []
    for k, (rad, up, col) in enumerate(((r - thick, 0.0, lash), (r, 0.0, lash), (r + 0.0004, 0.16, skin), (r + 0.0002, 0.5, skin), (r - 0.001, 1.0, skin))):
        row = []
        for j in range(steps):
            u = -1 + 2 * j / (steps - 1)
            az = math.radians(u * 78) + turn
            el = math.radians(edge(u * side) + (back - edge(u * side)) * up)
            row.append(Vector(at) + Vector((math.sin(az) * math.cos(el), math.sin(el), -math.cos(az) * math.cos(el))) * rad)
        grid.append(row)
        cols.append([linear(col)] * steps)
    sheet(part, grid, cols, flip=back > 0)


def ear(part, at, side, skin, inner, high=0.031, deep=0.018, lean=0.22):
    """A shell with a rolled rim, a hollow and a lobe, standing a little off the head."""
    rings = ((0.8, -0.006, skin), (1.0, 0.004, skin), (1.0, 0.0105, skin), (0.86, 0.0125, skin), (0.72, 0.008, inner), (0.5, 0.0035, inner), (0.2, 0.0025, inner), (0.0, 0.0025, inner))
    grid, cols = [], []
    n = 12
    for scale, out, col in rings:
        row = []
        for j in range(n):
            t = math.tau * j / n
            c, s = math.cos(t), math.sin(t)
            # Broad above, narrowing to the lobe.
            z, y = c * deep * scale * (1 + 0.22 * s), s * high * scale
            y, z = y * math.cos(lean) - z * math.sin(lean), z * math.cos(lean) + y * math.sin(lean)
            row.append(Vector((at[0] * side + side * (out + 0.42 * max(0.0, z + 0.012)), at[1] + y, at[2] + z)))
        grid.append(row)
        cols.append([linear(col)] * n)
    sheet(part, grid, cols, closed=True, flip=side > 0)


def sculpt(part, ys, wide, deep, back, relief, tone, lift=0.0, scale=1.0, half=14, warp=None, coarse=False):
    """The skin: `wide`, `deep` and `back` (behind the ears) by height, `relief(x, ax, y)` out from that and
    `tone(x, ax, y)` its colour. `ax` is |x|. Heights are the design's; the part gets y * scale + lift."""
    if coarse:  # every other row and fewer sides, for the lowest level of detail
        ys, half = ys[::2] + ys[-1:] * (len(ys) % 2 == 0), 9
    grid, colors = [], []
    for y in ys:
        row, tones = [], []
        for k in range(-half, half + 1):
            u = k / half
            th = math.radians(112) * (0.42 * u + 0.58 * u ** 3)
            e = 2 / 2.25
            x = math.copysign(abs(math.sin(th)) ** e, th) * wide(y)
            c = math.cos(th)
            z = -math.copysign(abs(c) ** e, c) * (deep(y) if c > 0 else back(y))
            ax, ahead = abs(x), max(0.0, c)
            out = relief(x, ax, y)
            z -= out * (0.35 + 0.65 * ahead)
            px = x
            if ax > 0.02:
                px += math.copysign(out * 0.35 * (1 - ahead) + 0.35 * max(0.0, out) * abs(math.sin(th)), x)
            row.append(Vector((px, (y + (warp(x, ax, y) if warp else 0)) * scale + lift, z)))
            tones.append(tone(x, ax, y))
        grid.append(row)
        colors.append(tones)
    sheet(part, grid, colors, flip=True)
