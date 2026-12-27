"""Sculpting helpers: signed-distance bodies, small hard-surface parts, and Blender mesh output.

Blender axes: +X = character's left, -Y = front, +Z = up.
"""
import bpy
import numpy as np
import openvdb


# ---------- colour ----------
def rgb(h):
    c = np.array([int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)])
    return np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    return a + (b - a) * np.asarray(t)[..., None]


# ---------- signed distances ----------
def ell(c, r):
    c, r = np.array(c, float), np.array(r, float)

    def f(p):
        q = p - c
        k0 = np.linalg.norm(q / r, axis=-1)
        k1 = np.linalg.norm(q / (r * r), axis=-1)
        return np.where(k1 < 1e-6, -r.min(), k0 * (k0 - 1) / np.maximum(k1, 1e-6))
    return f


def cap(a, b, ra, rb=None):
    a, b = np.array(a, float), np.array(b, float)
    rb = ra if rb is None else rb

    def f(p):
        ab = b - a
        t = np.clip(((p - a) @ ab) / (ab @ ab), 0, 1)
        return np.linalg.norm(p - a - t[..., None] * ab, axis=-1) - (ra + (rb - ra) * t)
    return f


def smin(a, b, k):
    h = np.clip(.5 + .5 * (b - a) / k, 0, 1)
    return b + (a - b) * h - k * h * (1 - h)


def grad(f, p, e=.004):
    g = np.stack([f(p + np.eye(3)[i] * e) - f(p - np.eye(3)[i] * e) for i in range(3)], -1)
    return g / np.maximum(np.linalg.norm(g, axis=-1, keepdims=True), 1e-9)


def hit(f, origin, direction, far=4):
    """First surface point along a ray."""
    o, d = np.array(origin, float), np.array(direction, float)
    d /= np.linalg.norm(d)
    s = np.linspace(0, far, 1600)
    v = f(o + s[:, None] * d)
    i = np.argmax(v < 0)
    if v[i] >= 0:
        raise ValueError(f'ray misses body: {origin} {direction}')
    return o + s[i] * d


def polygonise(f, lo, hi, h):
    lo = np.array(lo, float)
    n = np.ceil((np.array(hi) - lo) / h).astype(int)
    g = np.stack(np.meshgrid(*[np.arange(k) for k in n], indexing='ij'), -1) * h + lo
    field = f(g.reshape(-1, 3)).reshape(n)
    grid = openvdb.FloatGrid(3 * h)
    grid.copyFromArray(np.clip(field, -3 * h, 3 * h).astype(np.float32))
    pts, quads = grid.convertToQuads(isovalue=0)
    p = pts.astype(float) * h + lo
    for _ in range(3):
        p -= grad(f, p) * np.clip(f(p), -h, h)[:, None] * .7
    a, b, c = p[quads[:, 0]], p[quads[:, 1]], p[quads[:, 2]]
    outward = np.einsum('ij,ij->i', np.cross(b - a, c - a), grad(f, p[quads].mean(1)))
    if np.median(outward) < 0:
        quads = quads[:, ::-1]
    return p, quads


def decimate(f, p, quads, ratio):
    """Fewer triangles where the surface is calm; keeps detail around the mouth and fingers."""
    me = bpy.data.meshes.new('tmp')
    me.from_pydata(p.tolist(), [], quads.tolist())
    ob = bpy.data.objects.new('tmp', me)
    bpy.context.collection.objects.link(ob)
    ob.modifiers.new('d', 'DECIMATE').ratio = ratio
    out = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    v = np.empty(len(out.vertices) * 3, np.float32)
    out.vertices.foreach_get('co', v)
    v = v.reshape(-1, 3).astype(float)
    faces = [list(q.vertices) for q in out.polygons]
    bpy.data.objects.remove(ob)
    return v - grad(f, v) * np.clip(f(v), -.01, .01)[:, None], faces


def basis(n):
    """Columns x, y, n; y points as far up as it can."""
    n = np.array(n, float)
    n /= np.linalg.norm(n)
    up = np.array([0, 0, 1.]) if abs(n[2]) < .95 else np.array([0, 1., 0])
    x = np.cross(up, n)
    x /= np.linalg.norm(x)
    return np.stack([x, np.cross(n, x), n], 1)


# ---------- mesh accumulator ----------
SKIN, GLOW = 0, 1


class Geo:
    def __init__(self):
        self.v, self.c, self.f, self.w, self.m, self.n = [], [], [], [], [], 0

    def add(self, v, f, color, bone, mat=SKIN, flat=0):
        """flat > 0 gives hard facets, each tinted by up to that amount."""
        v = np.asarray(v, float)
        c = np.broadcast_to(np.asarray(color, float), v.shape).copy()
        w = bone if isinstance(bone, dict) else {bone: np.ones(len(v))}
        if flat:
            idx = np.concatenate([np.asarray(q) for q in f])
            sizes = [len(q) for q in f]
            rng = np.random.default_rng(len(idx))
            tint = np.repeat(rng.uniform(-flat, flat, len(f)), sizes)
            v, c = v[idx], np.clip(c[idx] * (1 + tint[:, None]), 0, 1)
            w = {b: x[idx] for b, x in w.items()}
            ends = np.cumsum(sizes)
            f = [list(range(e - s, e)) for e, s in zip(ends, sizes)]
        self.f += [[int(i) + self.n for i in q] for q in f]
        self.m += [mat] * len(f)
        self.v.append(v)
        self.c.append(c)
        self.w.append((self.n, w))
        self.n += len(v)

    def ball(self, c, r, color, bone='body', R=None, seg=14, rings=9, mat=SKIN, shade=None):
        r = np.broadcast_to(np.array(r, float), 3)
        th = np.linspace(0, np.pi, rings + 1)[1:-1]
        ph = np.arange(seg) * 2 * np.pi / seg
        u = [[0, 0, 1.]] + [[np.sin(t) * np.cos(a), np.sin(t) * np.sin(a), np.cos(t)] for t in th for a in ph] + [[0, 0, -1.]]
        u = np.array(u)
        f = [[0, 1 + i, 1 + (i + 1) % seg] for i in range(seg)]
        for k in range(len(th) - 1):
            a = 1 + k * seg
            f += [[a + i, a + seg + i, a + seg + (i + 1) % seg, a + (i + 1) % seg] for i in range(seg)]
        a, e = 1 + (len(th) - 1) * seg, len(u) - 1
        f += [[a + i, e, a + (i + 1) % seg] for i in range(seg)]
        p = u * r
        if R is not None:
            p = p @ np.asarray(R).T
        col = color if shade is None else mix(rgb(shade) if isinstance(shade, str) else shade, color, smooth(-1, .7, p[:, 2] / np.abs(p[:, 2]).max()))
        self.add(p + np.array(c, float), f, col, bone, mat)

    def tube(self, pts, radii, colors, bone='body', seg=10, mat=SKIN, flat=0, squash=1):
        """Swept round section; a zero radius at an end makes a point. colors: one, or one per ring."""
        pts, radii = np.array(pts, float), np.array(radii, float)
        t = np.gradient(pts, axis=0)
        t /= np.linalg.norm(t, axis=1, keepdims=True)
        x = np.cross([0, 0, 1.], t[0])
        if np.linalg.norm(x) < 1e-3:
            x = np.array([1., 0, 0])
        v = []
        for p, d, r in zip(pts, t, radii):
            x = x - d * (x @ d)
            x /= np.linalg.norm(x)
            y = np.cross(d, x)
            a = np.arange(seg) * 2 * np.pi / seg
            v.append(p + max(r, 1e-4) * (np.cos(a)[:, None] * x + squash * np.sin(a)[:, None] * y))
        n = len(pts)
        f = [[k * seg + i, k * seg + (i + 1) % seg, (k + 1) * seg + (i + 1) % seg, (k + 1) * seg + i] for k in range(n - 1) for i in range(seg)]
        f += [list(range(seg))[::-1], [(n - 1) * seg + i for i in range(seg)]]
        colors = np.asarray(colors, float)
        if colors.ndim == 2:
            colors = np.repeat(colors, seg, 0)
        self.add(np.concatenate(v), f, colors, bone, mat, flat)

    def crystal(self, base, d, length, r, color, bone='body', mat=SKIN, tip=None, sides=6):
        """Faceted gem growing from base along d."""
        base, d = np.array(base, float), np.array(d, float)
        d /= np.linalg.norm(d)
        c = rgb(color)
        t = rgb(tip) if tip else np.clip(c * 1.5 + .12, 0, 1)
        self.tube([base - d * r * .4, base + d * length * .6, base + d * length], [r * .75, r, 0], [c, mix(c, t, .5), t], bone, sides, mat, flat=.22)

    def gem(self, c, d, length, r, color, bone='body', mat=SKIN):
        c, d = np.array(c, float), np.array(d, float)
        d /= np.linalg.norm(d)
        k = rgb(color)
        self.tube([c - d * length / 2, c + d * length * .12, c + d * length / 2], [0, r, 0], [k * .8, k, np.clip(k * 1.4 + .15, 0, 1)], bone, 6, mat, flat=.25)

    def flame(self, base, d, length, r, bone='head', bend=(0, 0, 0), colors=('#e0350f', '#ff8a1c', '#ffe76a'), mat=GLOW):
        """Tapered curl from base, dark root to bright tip."""
        base, d, bend = (np.array(x, float) for x in (base, d, bend))
        d /= np.linalg.norm(d)
        s = np.linspace(0, 1, 9)
        pts = base + s[:, None] * d * length + (s ** 2)[:, None] * bend
        a, b, c = map(rgb, colors)
        cols = np.where((s < .5)[:, None], mix(a, b, s * 2), mix(b, c, s * 2 - 1))
        self.tube(pts, r * np.array([.8, 1, 1.02, .95, .8, .6, .4, .18, 0]), cols, bone, 9, mat)

    def disc(self, f, c, r, colfn, bone='body', mat=GLOW, rings=16, seg=56, lift=.012):
        """Round decal wrapped on the front of body f. colfn(radius 0..1, angle) -> colours."""
        c = np.array(c, float)
        v, k = [], []
        for i in range(rings + 1):
            for j in range(seg):
                a = j * 2 * np.pi / seg
                q = i / rings
                x, z = c[0] + r * q * np.cos(a), c[1] + r * q * np.sin(a)
                p = hit(f, (x, -2, z), (0, 1, 0))
                v.append(p + grad(f, p[None])[0] * lift)
                k.append((q, a))
        q, a = np.array(k).T
        fs = [[i * seg + j, i * seg + (j + 1) % seg, (i + 1) * seg + (j + 1) % seg, (i + 1) * seg + j][::-1] for i in range(rings) for j in range(seg)]
        self.add(v, fs, colfn(q, a), bone, mat)

    def to_object(self, name, bones=()):
        me = bpy.data.meshes.new(name)
        me.from_pydata(np.concatenate(self.v).tolist(), [], self.f)
        me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
        me.polygons.foreach_set('material_index', self.m)
        col = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
        c = np.concatenate(self.c)
        col.data.foreach_set('color', np.c_[c, np.ones(len(c))].ravel().astype(np.float32))
        me.color_attributes.active_color = col
        for mat in ('skin', 'glow'):
            m = bpy.data.materials.get(mat) or make_material(mat)
            me.materials.append(m)
        ob = bpy.data.objects.new(name, me)
        bpy.context.collection.objects.link(ob)
        groups = {b: ob.vertex_groups.new(name=b) for b in bones}
        if bones:
            for start, ws in self.w:
                for b, w in ws.items():
                    for i in np.nonzero(w > .004)[0]:
                        groups[b].add([start + int(i)], float(w[i]), 'REPLACE')
        return ob


def make_material(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    p = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    a = nt.nodes.new('ShaderNodeVertexColor')
    a.layer_name = 'Col'
    nt.links.new(a.outputs['Color'], p.inputs['Base Color'])
    p.inputs['Roughness'].default_value = .28
    if name == 'glow':  # the game swaps this material for an unlit one
        nt.links.new(a.outputs['Color'], p.inputs['Emission Color'])
        p.inputs['Emission Strength'].default_value = .7
    return m
