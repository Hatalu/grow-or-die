"""Builds models/props.glb: food, power-ups and map scenery, one mesh each, standing on z = 0."""
import sys
from math import pi, sin
from pathlib import Path

import bpy
import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from sculpt import GLOW, Geo, basis, decimate, ell, grad, mix, polygonise, rgb, smin, smooth  # noqa: E402

props = {}


def prop(fn):
    g = Geo()
    fn(g)
    props[fn.__name__] = g


def blob(g, f, lo, hi, h, colour, mat=0):
    p, q = polygonise(f, lo, hi, h)
    p, q = decimate(f, p, q, .4)
    g.add(p, q, colour(p, grad(f, p)), 'x', mat)


def leaf(g, base, d, length, width, colour='#5cc23a', droop=-.1):
    base, d = np.array(base, float), np.array(d, float) / np.linalg.norm(d)
    s = np.linspace(0, 1, 6)
    pts = base + s[:, None] * d * length + (s ** 2)[:, None] * np.array([0, 0, droop])
    g.tube(pts, width * np.array([.25, .8, 1, .85, .5, 0]), mix(rgb(colour) * .7, rgb(colour) * 1.2, s), 'x', 8, squash=.3)


# ---------- food (about 0.7 tall) ----------
@prop
def apple(g):
    def f(p):
        d = smin(ell((0, 0, .33), (.36, .36, .33))(p), ell((0, 0, .2), (.27, .27, .2))(p), .1)
        return -smin(-d, ell((0, 0, .72), (.13, .13, .16))(p), .09)
    blob(g, f, (-.45, -.45, -.05), (.45, .45, .75), .055, lambda p, n: mix(rgb('#b3131c'), rgb('#ff4a35'), smooth(-.5, .9, n[:, 2] - .4 * n[:, 1])))
    g.tube([(0, 0, .52), (.02, 0, .66), (.07, 0, .76)], [.03, .028, .038], rgb('#7a4a22'), 'x', 7)
    leaf(g, (.03, 0, .66), (1, -.2, .5), .32, .1)


@prop
def berry(g):
    rng = np.random.default_rng(2)
    for z, r, n in ((.12, .1, 4), (.27, .2, 7), (.43, .22, 8), (.56, .12, 5)):
        for i in range(n):
            a = i * 2 * pi / n + z * 9
            c = mix(rgb('#e02a5c'), rgb('#9a3fd0'), rng.random())
            g.ball((r * np.cos(a), r * np.sin(a), z), .115, c, 'x', seg=10, rings=7)
    for i in range(5):
        a = i * 2 * pi / 5
        leaf(g, (0, 0, .62), (np.cos(a), np.sin(a), .3), .24, .07)
    g.tube([(0, 0, .6), (.02, 0, .74), (.08, 0, .82)], [.03, .025, .03], rgb('#6fae35'), 'x', 7)


@prop
def banana(g):
    s = np.linspace(0, 1, 11)
    a = -pi * .92 + s * pi * .78
    pts = np.c_[.1 + .52 * np.cos(a), 0 * s, .66 + .52 * np.sin(a)]
    c = [rgb('#6b4a1c'), rgb('#c9c43a')] + [rgb('#ffdb35')] * 6 + [rgb('#ffe25a'), rgb('#b9cc45'), rgb('#7a5a28')]
    g.tube(pts, np.array([.035, .07, .12, .15, .165, .17, .16, .135, .085, .045, .05]), c, 'x', 9)


@prop
def goldfruit(g):
    def f(p):
        a = np.arctan2(p[:, 1], p[:, 0])
        q = p / np.stack([1 + .1 * np.cos(5 * a)] * 2 + [np.ones(len(p))], 1)
        return smin(ell((0, 0, .36), (.38, .38, .34))(q), ell((0, 0, .18), (.27, .27, .18))(q), .1) * .85
    blob(g, f, (-.55, -.55, -.05), (.55, .55, .78), .055, lambda p, n: mix(rgb('#e08a10'), rgb('#ffe45a'), smooth(-.4, .8, n[:, 2])))
    for i in range(5):
        a = i * 2 * pi / 5
        leaf(g, (0, 0, .66), (np.cos(a), np.sin(a), .25), .28, .08, '#ffc21f')
    g.tube([(0, 0, .64), (.02, 0, .78), (.08, 0, .86)], [.04, .035, .045], rgb('#e89a18'), 'x', 7)


@prop
def shard(g):
    g.crystal((0, 0, .03), (0, 0, 1), .8, .19, '#b9a5f5', 'x', tip='#d9fff2')
    for i, (l, r, c) in enumerate(((.5, .12, '#8fe8dc'), (.42, .11, '#ffb0dc'), (.52, .12, '#a5c8ff'), (.36, .1, '#ffe0a5'), (.44, .11, '#d5a5ff'))):
        a = i * 2 * pi / 5
        g.crystal((.14 * np.cos(a), .14 * np.sin(a), .03), (.75 * np.cos(a), .75 * np.sin(a), 1), l, r, c, 'x', tip='#ffffff')


@prop
def egg(g):
    def f(p):
        return ell((0, 0, .42), (.33, .33, .42))(p * np.stack([1 + .28 * (p[:, 2] - .42)] * 2 + [np.ones(len(p))], 1)) * .85

    def c(p, n):
        a, z = np.arctan2(p[:, 1], p[:, 0]), p[:, 2]
        k = mix(rgb('#3a1a78'), rgb('#c05ac8'), smooth(.1, .8, z))
        s = np.sin(3 * a + 9 * z) * np.sin(11 * z - 2 * a)
        return mix(mix(k, rgb('#4df0f0'), smooth(.35, .55, s)), rgb('#ff7af0'), smooth(.45, .65, -s))
    blob(g, f, (-.45, -.45, -.05), (.45, .45, .95), .04, c)


# ---------- power-ups (about 1.1 tall) ----------
def slab(g, outline, depth, front, side, z=0, bevel=.86):
    """Extruded, bevelled outline facing -Y."""
    o = np.array(outline, float)
    mid = o.mean(0)
    n = len(o)
    rings = [((o - mid) * bevel + mid, -depth), (o, -depth * .45), (o, depth * .45), ((o - mid) * bevel + mid, depth)]
    v = np.concatenate([np.c_[r[:, 0], np.full(n, y), r[:, 1] + z] for r, y in rings])
    f = [[k * n + i, k * n + (i + 1) % n, (k + 1) * n + (i + 1) % n, (k + 1) * n + i] for k in range(3) for i in range(n)]
    f += [list(range(n))[::-1], [3 * n + i for i in range(n)]]
    area = np.sum(o[:, 0] * np.roll(o[:, 1], -1) - np.roll(o[:, 0], -1) * o[:, 1])
    if area < 0:
        f = [q[::-1] for q in f]
    f = [q[::-1] for q in f]
    c = np.concatenate([np.tile(rgb(front), (n, 1)), np.tile(rgb(side), (2 * n, 1)), np.tile(rgb(front), (n, 1))])
    g.add(v, f, c, 'x', flat=.08)


@prop
def shield(g):
    o = np.array([(0, .55), (.2, .45), (.42, .44), (.42, .1), (.33, -.2), (.17, -.42), (0, -.55), (-.17, -.42), (-.33, -.2), (-.42, .1), (-.42, .44), (-.2, .45)])
    slab(g, o, .1, '#ffcf4a', '#b8741a', .6, .82)
    slab(g, o * .7, .13, '#d9962a', '#c07a1a', .6, .95)
    for y in (-1, 1):
        g.gem((0, y * .13, .62), (0, 0, 1), .52, .15, '#4adcff', 'x')
    for s in (1, -1):
        for i in range(4):
            g.tube([(s * .3, 0, .62 - i * .06), (s * (.55 - i * .03), 0, .74 - i * .1), (s * (.74 - i * .07), 0, .98 - i * .17)], [.05, .075, 0], rgb('#ffc73a'), 'x', 8)


@prop
def bolt(g):
    slab(g, [(-.02, .58), (.36, .58), (.12, .14), (.38, .14), (-.24, -.6), (-.04, -.06), (-.34, -.06)], .13, '#6fe4ff', '#2b6df0', .62, .8)


@prop
def magnet(g):
    a = np.linspace(pi, 2 * pi, 15)
    pts = np.r_[[(-.3, 0, .95)], np.c_[.3 * np.cos(a), 0 * a, .42 + .3 * np.sin(a)], [(.3, 0, .95)]]
    red, blue = rgb('#f03a3a'), rgb('#2f74f0')
    g.tube(pts, np.full(17, .13), [red] * 8 + [blue] * 9, 'x', 12)
    for x in (-.3, .3):
        g.tube([(x, 0, .9), (x, 0, 1.12)], [.14, .14], rgb('#e6ebf2'), 'x', 12)


@prop
def potion(g):
    def c(p, n):
        z = p[:, 2] + .03 * np.sin(8 * p[:, 0])
        stops = np.array([rgb(k) for k in ('#6a3ae0', '#e8453a', '#ff9a2a', '#ffe04a', '#4fe07a', '#3ac8f5', '#e05ae8', '#dff6ff')])
        t = np.clip((z - .05) / .72 * 7, 0, 6.99)
        i = t.astype(int)
        return mix(stops[i], stops[i + 1], smooth(.2, .8, t - i))
    blob(g, ell((0, 0, .42), (.4, .4, .4)), (-.5, -.5, -.05), (.5, .5, .9), .05, c)
    g.tube([(0, 0, .76), (0, 0, .92), (0, 0, .94), (0, 0, 1.0)], [.15, .14, .2, .2], rgb('#cdefff'), 'x', 14)
    g.tube([(0, 0, .98), (0, 0, 1.16)], [.12, .15], rgb('#c58a4e'), 'x', 12)
    g.tube([(0, 0, .8), (0, 0, .85)], [.18, .18], rgb('#a8662c'), 'x', 12)


# ---------- scenery ----------
def tree(name, top, base, low):
    def fn(g):
        g.tube([(0, 0, -.1), (.03, 0, .5), (-.02, 0, 1.3)], [.36, .22, .2], [rgb('#5c3a22'), rgb('#7d5230'), rgb('#6b4527')], 'x', 9)
        for i in range(4):
            a = i * pi / 2 + .4
            g.tube([(0, 0, .3), (.3 * np.cos(a), .3 * np.sin(a), .06), (.55 * np.cos(a), .55 * np.sin(a), -.05)], [.14, .11, .03], rgb('#6b4527'), 'x', 6)
        c = np.array([0, 0, 2.2])
        g.ball(c, (1.12, 1.12, .98), rgb(base), 'x', shade=low, seg=14, rings=9)
        for lat, n in ((1.25, 5), (.8, 10), (.35, 13), (-.1, 14), (-.5, 11)):  # scalloped tufts
            for i in range(n):
                a = (i + (lat * 10 % 2) / 2) * 2 * pi / n
                d = np.array([np.cos(a) * np.cos(lat), np.sin(a) * np.cos(lat), np.sin(lat)])
                k = smooth(-.7, 1, d[2] - .25 * d[1])
                g.ball(c + d * (1.08, 1.08, .95), (.34, .3, .17), mix(rgb(low), rgb(top), k), 'x', basis(d), 8, 5)
        g.ball(c + (0, 0, .95), (.4, .4, .2), rgb(top), 'x', seg=10, rings=6)
    fn.__name__ = name
    prop(fn)


tree('tree_pink', '#ff9aa8', '#e8657d', '#a83a62')
tree('tree_purple', '#c9a0ff', '#9160d8', '#58369e')
tree('tree_teal', '#7cf0c4', '#35b59a', '#17707a')


def mushroom(name, cap_c, low):
    def fn(g):
        g.tube([(0, 0, -.05), (0, 0, .2), (.02, 0, .62)], [.2, .15, .13], [rgb('#d9c7a5'), rgb('#fff1d9'), rgb('#f5e2c0')], 'x', 10)
        g.ball((0, 0, .68), (.5, .5, .36), rgb(cap_c), 'x', shade=low, seg=16, rings=9)
        for i in range(8):
            a, e = i * 2.4, .35 + .35 * (i % 3)
            d = np.array([np.cos(a) * np.cos(e), np.sin(a) * np.cos(e), np.sin(e)])
            g.ball((0, 0, .68) + d * (.49, .49, .35), (.08, .08, .02), rgb('#fff0fa'), 'x', basis(d / (.5, .5, .36)), 9, 4)
    fn.__name__ = name
    prop(fn)


mushroom('mushroom_purple', '#a45ae8', '#5f2fa8')
mushroom('mushroom_red', '#ff5a6e', '#b52a50')


@prop
def rock(g):
    rng = np.random.default_rng(5)
    planes = rng.normal(size=(13, 3)) * (1, 1, .8)
    planes /= np.linalg.norm(planes, axis=1, keepdims=True)
    size = rng.uniform(.5, .72, 13)

    def f(p):
        return np.maximum(np.max((p - (0, 0, .3)) @ planes.T - size, 1), ell((0, 0, .25), (.95, .85, .72))(p))
    blob(g, f, (-1.1, -1.1, -.2), (1.1, 1.1, 1.2), .1, lambda p, n: mix(mix(rgb('#5f6a72'), rgb('#a9b0ac'), smooth(-.4, .8, n[:, 2] - .3 * n[:, 1])), rgb('#8bc43f'), smooth(.55, .85, n[:, 2]) * smooth(.45, .75, p[:, 2])))


def cluster(name, a, b):
    def fn(g):
        g.crystal((0, 0, 0), (0, 0, 1), 1.5, .3, a, 'x', GLOW, tip=b)
        for i in range(6):
            t = i * pi / 3
            g.crystal((.24 * np.cos(t), .24 * np.sin(t), 0), (.6 * np.cos(t), .6 * np.sin(t), 1), .65 + .35 * abs(sin(i * 1.7)), .17, a, 'x', GLOW, tip=b)
        for i in range(6):
            t = i * pi / 3 + .5
            g.ball((.55 * np.cos(t), .55 * np.sin(t), .02), (.24, .2, .15), rgb('#7d8790'), 'x', seg=7, rings=4)
    fn.__name__ = name
    prop(fn)


cluster('crystal_blue', '#2fa8ea', '#b5f6ff')
cluster('crystal_pink', '#c455e8', '#ffc8ff')


def flower(g, c, r, colour):
    for i in range(5):
        a = i * 2 * pi / 5
        g.ball(np.array(c) + (r * .8 * np.cos(a), r * .8 * np.sin(a), 0), (r * .62, r * .62, r * .25), rgb(colour), 'x', seg=6, rings=4)
    g.ball(np.array(c) + (0, 0, r * .15), r * .42, rgb('#ffe15a'), 'x', seg=6, rings=4)


@prop
def bush(g):
    for x, y, r in ((0, 0, .62), (.45, .1, .45), (-.45, .05, .46), (.1, -.35, .42), (-.1, .38, .42)):
        g.ball((x, y, r * .6), (r, r, r * .85), rgb('#4aa53a'), 'x', shade='#1d6a45', seg=10, rings=7)
    for i in range(12):
        a, e = i * 2.4, .25 + .22 * (i % 5)
        flower(g, (.72 * np.cos(a) * np.cos(e), .66 * np.sin(a) * np.cos(e), .3 + .58 * np.sin(e)), .1, ('#ff8fb8', '#c98bff', '#ffd34a')[i % 3])


@prop
def flowers(g):
    for i, c in enumerate(('#ff6f91', '#ffc83a', '#5fd8f0', '#ff9a4a', '#f59af0')):
        a, r = i * 2.4, .16 + .09 * i
        x, y, h = r * np.cos(a), r * np.sin(a), .22 + .05 * (i % 3)
        g.tube([(x * .8, y * .8, 0), (x, y, h)], [.02, .015], rgb('#4a9a35'), 'x', 5)
        flower(g, (x, y, h), .1, c)


@prop
def grass(g):
    for i in range(7):
        a = i * 2 * pi / 7
        d = np.array([np.cos(a), np.sin(a), 2.2])
        pts = np.array([d * 0, d * .1 + (0, 0, .03), d * .19]) + (.05 * np.cos(a), .05 * np.sin(a), 0)
        g.tube(pts, [.045, .032, 0], [rgb('#4f9a2c'), rgb('#7cc63c'), rgb('#b4e455')], 'x', 4)


@prop
def hill(g):
    """Mossy cliff boulder that rings the arena."""
    def f(p):
        return smin(ell((0, 0, .4), (2.6, 1.5, 1.7))(p), ell((.9, .3, .9), (1.4, 1.2, 1.5))(p), .4)

    def c(p, n):
        stone = mix(rgb('#6b5a48'), rgb('#a08a6c'), smooth(-.2, .5, np.sin(p[:, 0] * 5 + 2 * np.sin(p[:, 2] * 4)) * .3 + n[:, 2]))
        return mix(stone, mix(rgb('#4d9a35'), rgb('#9ad645'), smooth(.5, 1, n[:, 2])), smooth(.42, .6, n[:, 2] + .12 * np.sin(p[:, 0] * 7)))
    blob(g, f, (-2.9, -1.8, -.3), (2.9, 1.9, 2.8), .2, c)


bpy.ops.wm.read_factory_settings(use_empty=True)
for name, g in props.items():
    ob = g.to_object(name)
    print('BUILT', name, len(ob.data.polygons), 'faces')
out = HERE.parent / 'models' / 'props.glb'
bpy.ops.export_scene.gltf(filepath=str(out), export_format='GLB', export_vertex_color='ACTIVE', export_animations=False, export_texcoords=False)
print('BUILT props.glb', out.stat().st_size // 1024, 'KB')
