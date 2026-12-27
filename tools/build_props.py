"""Builds models/props.glb: food, power-ups and map scenery, one mesh each, standing on z = 0."""
import sys
from math import pi, sin
from pathlib import Path

import bpy
import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from sculpt import GLOW, Geo, basis, cap, decimate, ell, grad, mix, polygonise, rgb, smin, smooth  # noqa: E402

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


# ---------- things viewers throw into the game, also drawn as icons (about 1.1 tall unless noted) ----------
def box(c, b, r):
    c, b = np.array(c, float), np.array(b, float) - r

    def f(p):
        q = np.abs(p - c) - b
        return np.linalg.norm(np.maximum(q, 0), axis=-1) + np.minimum(q.max(-1), 0) - r
    return f


def join(a, b, k):
    return lambda p: smin(a(p), b(p), k)


def stroke(g, pts, r, colour, seg=12, squash=1):
    """A round balloon line with rounded ends."""
    pts = np.array(pts, float)
    g.tube(pts, np.full(len(pts), r), rgb(colour), 'x', seg, squash=squash)
    for p in (pts[0], pts[-1]):
        g.ball(p, r * .99, rgb(colour), 'x', seg=12, rings=8)


def arrow(g, pts, r, colour, head=2.3):
    """A round line ending in a cone."""
    pts = np.array(pts, float)
    d = pts[-1] - pts[-2]
    d /= np.linalg.norm(d)
    g.tube(pts, np.full(len(pts), r), rgb(colour), 'x', 12)
    g.ball(pts[0], r * .99, rgb(colour), 'x', seg=12, rings=8)
    g.tube([pts[-1] - d * .02, pts[-1], pts[-1] + d * r * 3.2], [r * head * .9, r * head, 0], rgb(colour), 'x', 16)


def two_tone(low, top, a=-.5, b=.8):
    return lambda p, n: mix(rgb(low), rgb(top), smooth(a, b, n[:, 2] - .35 * n[:, 1]))


@prop
def foot(g):
    """Bare foot in a rolled-up trouser leg, toes to the front, 1.9 tall."""
    f = join(ell((0, .3, .27), (.3, .34, .27)), ell((0, -.32, .23), (.4, .46, .23)), .22)
    f = join(f, cap((0, .27, .35), (0, .3, 1.3), .23, .25), .22)
    toes = ((-.27, -.76, .17), (-.07, -.8, .13), (.09, -.77, .12), (.23, -.7, .11), (.35, -.61, .1))
    for x, y, r in toes:
        f = join(f, ell((x, y, r), (r, r * 1.25, r)), .05)
    blob(g, f, (-.6, -1.1, -.05), (.6, .75, 1.6), .045, lambda p, n: mix(mix(rgb('#e8895f'), rgb('#ffcf9f'), smooth(-.6, .6, n[:, 2] - .4 * n[:, 1])), rgb('#ff8f7a'), smooth(-.55, -.8, p[:, 1]) * .45))
    for x, y, r in toes:
        d = np.array([0, -.62, .78])
        g.ball(np.array([x, y, r]) + d * (r, r * 1.25, r) * 1.0, (r * .55, r * .5, r * .14), rgb('#fff0e6'), 'x', basis(d), 10, 5)
    g.tube([(0, .3, 1.12), (0, .3, 1.16), (0, .3, 1.36), (0, .3, 1.4)], [.32, .4, .4, .34], rgb('#6fa8ff'), 'x', 18)
    g.tube([(0, .3, 1.36), (0, .3, 1.6), (0, .3, 1.86), (0, .3, 1.9)], [.34, .35, .38, .3], rgb('#2f62d8'), 'x', 18)


@prop
def peel(g):
    """Dropped banana skin, .75 tall."""
    s = np.linspace(0, 1, 9)
    for i in range(4):
        a = i * pi / 2 + .5
        out = .1 + .85 * s ** .9
        z = .42 + .16 * np.sin(s * pi * .8) - .5 * s ** 2
        pts = np.c_[out * np.cos(a), out * np.sin(a), np.maximum(z, .05)]
        w = np.array([.13, .19, .22, .23, .22, .2, .16, .1, 0])
        g.tube(pts, w, [rgb('#ffd21f')] * 7 + [rgb('#c9a02a'), rgb('#6b4a1c')], 'x', 10, squash=.28)
        g.tube(pts + (0, 0, -.05), w * .8, rgb('#fff2c2'), 'x', 10, squash=.28)
    g.tube([(0, 0, .3), (0, 0, .5), (.02, 0, .64), (.07, 0, .78)], [.2, .19, .09, .07], [rgb('#ffd21f'), rgb('#ffdb35'), rgb('#c9c43a'), rgb('#6b4a1c')], 'x', 10)


@prop
def swap(g):
    for k, c in ((0, '#ff5fb0'), (pi, '#8a5bff')):
        a = np.linspace(.25, pi * .74, 14) + k
        arrow(g, np.c_[.44 * np.cos(a), 0 * a, .58 + .44 * np.sin(a)], .1, c)


@prop
def bulb(g):
    f = join(ell((0, 0, .72), (.4, .4, .4)), cap((0, 0, .5), (0, 0, .28), .22, .17), .16)
    blob(g, f, (-.5, -.5, .05), (.5, .5, 1.2), .05, lambda p, n: mix(rgb('#ffb520'), rgb('#fff3a0'), smooth(-.2, .8, n[:, 2] - .5 * n[:, 1])), GLOW)
    for i in range(3):
        g.tube([(0, 0, .25 - i * .075), (0, 0, .21 - i * .075)], [.2 - i * .015, .2 - i * .015], rgb('#c3cbd8'), 'x', 14)
    g.tube([(0, 0, .3), (0, 0, .02), (0, 0, -.02)], [.165, .14, .06], rgb('#7d879a'), 'x', 14)
    g.ball((-.17, -.31, .88), (.07, .04, .11), rgb('#ffffff'), 'x', seg=8, rings=6, mat=GLOW)


@prop
def icecube(g):
    blob(g, box((0, 0, .5), (.48, .48, .48), .13), (-.6, -.6, -.1), (.6, .6, 1.1), .06, lambda p, n: mix(rgb('#58b8f0'), rgb('#e8fbff'), smooth(-.6, .9, n[:, 2] + .5 * n[:, 0] * 0 + .5 * (p[:, 2] - .5) - .25 * n[:, 1])))
    for a, b, r in (((-.3, -.485, .78), (-.12, -.485, .84), .035), ((-.33, -.485, .62), (-.33, -.485, .7), .03), ((.2, -.485, .18), (.32, -.485, .3), .03)):
        stroke(g, [a, b], r, '#ffffff', 8)


@prop
def snowflake(g):
    c = np.array([0, 0, .56])
    for i in range(6):
        a = i * pi / 3 + pi / 6
        d = np.array([np.cos(a), 0, np.sin(a)])
        stroke(g, [c, c + d * .5], .065, '#9fe6ff', 10)
        for s in (1, -1):
            e = np.array([np.cos(a + s * .9), 0, np.sin(a + s * .9)])
            stroke(g, [c + d * .27, c + d * .27 + e * .2], .05, '#d8f8ff', 8)
    g.ball(c, .13, rgb('#ffffff'), 'x', seg=12, rings=8)


@prop
def comet(g):
    """Flaming rock flying down to the left."""
    rng = np.random.default_rng(3)
    d = np.array([.72, 0, .7])
    for i, (r, l) in enumerate(((.3, .95), (.2, .8), (.2, .8), (.16, .6), (.16, .6))):
        s = (0, .17, -.17, .24, -.24)[i]
        g.flame(np.array([-.18, .04, .36]) + s * np.array([-.7, 0, .72]), d, l, r, 'x')

    def f(p):
        return ell((-.2, -.05, .34), (.33, .31, .32))(p) + .025 * np.sin(p[:, 0] * 13) * np.sin(p[:, 2] * 12 + 1) * np.cos(p[:, 1] * 11)
    blob(g, f, (-.65, -.5, -.1), (.25, .4, .8), .045, lambda p, n: mix(rgb('#4a2a2a'), rgb('#b06a4a'), smooth(-.3, .8, n[:, 2] - .5 * n[:, 1])))
    for _ in range(5):
        n = rng.normal(size=3) * (1, .3, 1) + (0, -1.2, 0)
        n /= np.linalg.norm(n)
        g.ball(np.array([-.2, -.05, .34]) + n * (.32, .3, .31), (.07, .07, .025), rgb('#ff7a2a'), 'x', basis(n), 9, 5, GLOW)


def star(g, c, r, colour='#ffc92e', depth=.05):
    a = np.arange(10) * pi / 5 + pi / 2
    k = r * np.where(np.arange(10) % 2, .5, 1)
    n = Geo()
    slab(n, np.c_[k * np.cos(a), k * np.sin(a)], depth, colour, '#e08a10', 0, .8)
    g.add(n.v[0] + np.array(c, float), n.f, n.c[0], 'x')


@prop
def hammer(g):
    """Squeaky toy hammer, handle down, 1.7 tall."""
    g.tube([(0, 0, 0), (0, 0, .05), (0, 0, 1.2)], [.07, .09, .08], rgb('#ffd23a'), 'x', 14)
    g.tube([(0, 0, 0), (0, 0, .04), (0, 0, .4), (0, 0, .44)], [.1, .13, .12, .09], rgb('#3a7bf0'), 'x', 14)
    xs = [-.62, -.58, -.4, -.36, -.32, -.27, -.22, .22, .27, .32, .36, .4, .58, .62]
    rs = [.3, .36, .36, .27, .33, .27, .31, .31, .27, .33, .27, .36, .36, .3]
    red, cream = rgb('#ff4a4a'), rgb('#ffe08a')
    g.tube([(x, 0, 1.33) for x in xs], rs, [cream if abs(x) > .37 else red for x in xs], 'x', 22)
    star(g, (0, -.31, 1.33), .15, '#ffd23a')


@prop
def goldstar(g):
    star(g, (0, 0, .5), .55, '#ffd83a', .13)


@prop
def trophy(g):
    gold, dark = rgb('#ffcf3a'), rgb('#d98a14')
    z = [0, .03, .14, .17, .19, .3, .4, .46, .56, .72, .9, 1.02, 1.05]
    r = [.3, .33, .33, .28, .13, .08, .1, .22, .34, .4, .42, .44, .4]
    g.tube([(0, 0, k) for k in z], r, [rgb('#7a3fd0')] * 3 + [rgb('#5a2aa8')] + [mix(dark, gold, smooth(.2, .7, np.array([k])))[0] for k in z[4:]], 'x', 24)
    g.ball((0, 0, 1.05), (.36, .36, .03), rgb('#a8620c'), 'x', seg=20, rings=4)
    for s in (1, -1):
        a = np.linspace(-1.3, 1.5, 9)
        g.tube(np.c_[s * (.36 + .24 * np.cos(a)), 0 * a, .77 + .2 * np.sin(a)], np.full(9, .055), gold, 'x', 10)
    star(g, (0, -.4, .77), .19, '#fff3a8', .06)


@prop
def hand(g):
    """Thief's glove reaching down, sleeve up, 1.9 tall."""
    f = ell((0, 0, .92), (.42, .3, .36))
    for x, y, tx, ty in ((-.3, .1, -.42, .16), (-.02, .16, -.02, .26), (.27, .1, .4, .16), (.05, -.2, .1, -.34)):
        f = join(f, join(cap((x, y, .82), (tx, ty * 1.25, .45), .14, .13), cap((tx, ty * 1.25, .45), (tx * .75, ty * .8, .14), .13, .11), .03), .07)
    blob(g, f, (-.75, -.65, -.05), (.75, .65, 1.4), .045, lambda p, n: mix(rgb('#b9c2e0'), rgb('#ffffff'), smooth(-.6, .5, n[:, 2] - .5 * n[:, 1])))
    g.tube([(0, 0, 1.14), (0, 0, 1.18), (0, 0, 1.32), (0, 0, 1.36)], [.26, .34, .34, .26], rgb('#ffffff'), 'x', 18)
    g.tube([(0, 0, 1.3), (0, 0, 1.6), (0, 0, 1.86), (0, 0, 1.9)], [.29, .33, .4, .3], rgb('#7a35c8'), 'x', 18)
    for x in (-.14, 0, .14):
        stroke(g, [(x, -.285, .98), (x, -.29, .84)], .02, '#7f88b0', 6)


@prop
def giftbox(g):
    blob(g, box((0, 0, .34), (.44, .44, .34), .06), (-.55, -.55, -.05), (.55, .55, .8), .06, two_tone('#d8265f', '#ff6a94'))
    blob(g, box((0, 0, .72), (.5, .5, .1), .05), (-.6, -.6, .55), (.6, .6, .9), .05, two_tone('#e8336c', '#ff8aac'))
    for b in ((.1, .455, .345), (.455, .1, .345)):
        blob(g, box((0, 0, .34), b, .02), (-.55, -.55, -.05), (.55, .55, .8), .05, two_tone('#e89a18', '#ffe066'))
    for b in ((.11, .515, .11), (.515, .11, .11)):
        blob(g, box((0, 0, .725), b, .02), (-.6, -.6, .55), (.6, .6, .9), .05, two_tone('#e89a18', '#ffe066'))
    for s in (1, -1):
        a = np.linspace(0, 2 * pi, 13)
        q = np.c_[s * (.24 - .22 * np.cos(a)), 0 * a, .96 + .14 * np.sin(a) + .06 * (1 - np.cos(a)) / 2]
        g.tube(q, np.full(13, .06), rgb('#ffd23a'), 'x', 9)
    g.ball((0, 0, .92), .1, rgb('#ffe58a'), 'x', seg=12, rings=8)


@prop
def times2(g):
    stroke(g, [(-.6, 0, .2), (-.18, 0, .72)], .1, '#ff7a2a')
    stroke(g, [(-.6, 0, .72), (-.18, 0, .2)], .1, '#ff7a2a')
    a = np.linspace(pi * .95, -.55, 10)
    pts = np.r_[np.c_[.34 + .23 * np.cos(a), 0 * a, .8 + .23 * np.sin(a)], [(.12, 0, .16)]]
    stroke(g, pts, .115, '#ffcf2a')
    stroke(g, [(.12, 0, .14), (.62, 0, .14)], .115, '#ffcf2a')


@prop
def burger(g):
    bun = two_tone('#c06a1c', '#ffb552')
    g.tube([(0, 0, 0), (0, 0, .03), (0, 0, .1), (0, 0, .22), (0, 0, .27)], [.42, .5, .55, .56, .5], [rgb('#b8621a'), rgb('#c97422'), rgb('#e8923a'), rgb('#ffb552'), rgb('#ffd9a0')], 'x', 26)
    g.tube([(0, 0, .25), (0, 0, .28), (0, 0, .4), (0, 0, .43)], [.5, .56, .56, .5], rgb('#6b3318'), 'x', 24)
    a = np.linspace(0, 2 * pi, 49)
    g.tube(np.c_[.5 * np.cos(a), .5 * np.sin(a), .5 + .035 * np.sin(a * 9)], np.full(49, .085), mix(rgb('#3f9a2c'), rgb('#9be04a'), .5 + .5 * np.sin(a * 9)), 'x', 8, squash=.6)
    blob(g, box((0, 0, .44), (.5, .5, .035), .02), (-.6, -.6, .35), (.6, .6, .55), .035, two_tone('#ffb01f', '#ffd84a'))
    g.tube([(0, 0, .5), (0, 0, .52), (0, 0, .58), (0, 0, .6)], [.44, .5, .5, .44], rgb('#f0453a'), 'x', 24)

    def top(p):
        return np.maximum(ell((0, 0, .6), (.58, .58, .46))(p), .6 - p[:, 2]) * .9
    blob(g, top, (-.7, -.7, .5), (.7, .7, 1.2), .05, bun)
    for i in range(16):
        t, e = i * 2.4, .45 + .13 * (i % 7)
        d = np.array([np.cos(t) * np.cos(e), np.sin(t) * np.cos(e), np.sin(e)])
        g.ball(np.array([0, 0, .6]) + d * (.58, .58, .46), (.035, .055, .02), rgb('#fff3cf'), 'x', basis(d / (.58, .58, .46)), 7, 4)


@prop
def heart(g):
    f = None
    for s in (1, -1):
        h = join(ell((s * .23, 0, .7), (.3, .24, .29)), cap((s * .2, 0, .62), (0, 0, .13), .24, .07), .08)
        f = h if f is None else join(f, h, .06)
    blob(g, f, (-.65, -.4, -.05), (.65, .4, 1.1), .045, two_tone('#c8102e', '#ff4a63', -.7, .7))
    g.ball((-.29, -.2, .82), (.09, .035, .06), rgb('#ffd5dc'), 'x', basis((-.3, -1, .5)), 9, 5)


@prop
def crown(g):
    gold, dark = rgb('#ffd23a'), rgb('#e0941a')
    g.tube([(0, 0, 0), (0, 0, .03), (0, 0, .2), (0, 0, .23)], [.46, .52, .52, .46], [dark, gold, gold, dark], 'x', 28)
    for i in range(7):
        a = i * 2 * pi / 7 - pi / 2
        d = np.array([np.cos(a), np.sin(a), 0])
        g.tube([d * .46 + (0, 0, .15), d * .5 + (0, 0, .3), d * .6 + (0, 0, .7)], [.23, .2, .02], [dark, gold, rgb('#fff0a0')], 'x', 10, squash=.4)
        g.ball(d * .61 + (0, 0, .74), .085, rgb('#ff5a7a' if i % 2 else '#4adcff'), 'x', seg=12, rings=8)
        g.ball(d * .53 + (0, 0, .115), (.06, .06, .05), rgb('#4adcff' if i % 2 else '#ff5a7a'), 'x', seg=9, rings=6)


@prop
def follow(g):
    blob(g, join(ell((-.1, 0, .22), (.42, .26, .3)), ell((-.1, 0, .05), (.42, .26, .1)), .05), (-.65, -.4, -.1), (.45, .4, .65), .05, two_tone('#3a5fe0', '#6fb4ff'))
    g.ball((-.1, 0, .78), .27, rgb('#7cc0ff'), 'x', shade='#3a6fe8', seg=20, rings=14)
    for p, q in (((.18, -.3, .3), (.62, -.3, .3)), ((.4, -.3, .08), (.4, -.3, .52))):
        stroke(g, [p, q], .13, '#ffffff')
        stroke(g, [np.array(p) + (0, -.09, 0), np.array(q) + (0, -.09, 0)], .085, '#35c95a')


@prop
def share(g):
    a = np.linspace(pi, pi * .5, 9)
    arrow(g, np.r_[[(-.42, 0, .1)], np.c_[-.02 + .4 * np.cos(a), 0 * a, .3 + .36 * np.sin(a)], [(.14, 0, .66)]], .14, '#2fc7a0', 2.4)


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
