"""Builds the rigged characters: one GLB each with a skeleton and idle / run / eat clips.

blender -b --factory-startup -P tools/build_characters.py -- [name ...]
"""
import sys
from math import pi, sin
from pathlib import Path

import bpy
import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from sculpt import GLOW, Geo, basis, cap, decimate, ell, grad, hit, mix, polygonise, rgb, smin, smooth  # noqa: E402

BONES = {'root': None, 'body': 'root', 'head': 'body', 'jaw': 'head', 'eyes': 'head', 'extra': 'body',
         'arm_L': 'body', 'arm_R': 'body', 'leg_L': 'root', 'leg_R': 'root'}
X = np.array([1, 0, 0.])


def mirror(p):
    return (-p[0], *p[1:])


class Body:
    """Blended parts plus a mouth cavity that bends with the face."""

    def __init__(self, parts, neck, mouth=None, inner='#3a0d18'):
        self.parts, self.neck, self.mouth, self.inner = parts, neck, mouth, rgb(inner)
        if mouth:
            w, up, down, z, curve = mouth['w'], mouth['up'], mouth['down'], mouth['z'], mouth.get('curve', .3)
            self.y0 = hit(self.solid, (0, -2, z), (0, 1, 0))[1]
            bend = (hit(self.solid, (w * .9, -2, z + curve * w * w), (0, 1, 0))[1] - self.y0) / (w * .9) ** 2
            deep = mouth.get('deep', .45)

            def cavity(p):
                q = np.stack([p[..., 0], p[..., 1] - self.y0 - bend * p[..., 0] ** 2, p[..., 2] - z - curve * p[..., 0] ** 2], -1)
                r = np.stack([np.full(q.shape[:-1], w), np.full(q.shape[:-1], deep), np.where(q[..., 2] > 0, up, down)], -1)
                k0 = np.linalg.norm(q / r, axis=-1)
                k1 = np.linalg.norm(q / (r * r), axis=-1)
                return np.where(k1 < 1e-6, -min(up, down), k0 * (k0 - 1) / np.maximum(k1, 1e-6))
            self.cavity = cavity

    def solid(self, p):
        d = None
        for _, f, k in self.parts:
            d = f(p) if d is None else smin(d, f(p), k)
        return d

    def surface(self, p):
        d = self.solid(p)
        return d if not self.mouth else -smin(-d, self.cavity(p), .035)

    def weights(self, p):
        d = {}
        for b, f, _ in self.parts:
            v = f(p)
            d[b] = np.minimum(d[b], v) if b in d else v
        low = np.min(list(d.values()), 0)
        w = {b: np.exp(-(v - low) / .05) for b, v in d.items()}
        trunk = w.pop('body', 0) + w.pop('head', 0)
        up = smooth(self.neck - .16, self.neck + .16, p[:, 2])
        w['body'], w['head'] = trunk * (1 - up), trunk * up
        if self.mouth:
            m = self.mouth
            line = m['z'] + m.get('curve', .3) * p[:, 0] ** 2
            chin = m['z'] - m['down']
            low_end = m.get('chin', .3)
            j = (1 - smooth(-.05, .04, p[:, 2] - line)) * smooth(chin - low_end, chin - .04, p[:, 2])
            j = j * (1 - smooth(m['w'] * m.get('lip', .85), m['w'] * 1.55, np.abs(p[:, 0])))
            j = j * (1 - smooth(self.y0 + .22, self.y0 + .55, p[:, 1]))
            w['jaw'] = j * (w['body'] + w['head'])
            w['body'], w['head'] = w['body'] * (1 - j), w['head'] * (1 - j)
        total = sum(w.values())
        return {b: v / total for b, v in w.items()}

    def front(self, x, z):
        return hit(self.solid, (x, -2, z), (0, 1, 0))


def skin(geo, body, colour, h):
    p, quads = polygonise(body.surface, (-1.5, -1.35, -.08), (1.5, 1.35, 2.35), h)
    p, faces = decimate(body.surface, p, quads, .42)
    n = grad(body.surface, p)
    c = colour(p, n)
    if body.mouth:
        inside = 1 - smooth(-.005, .03, body.cavity(p))
        deep = smooth(0, .3, p[:, 1] - body.y0)
        c = mix(c, mix(body.inner * 1.6, body.inner * .6, deep), inside)
    geo.add(p, faces, c, body.weights(p))


def shades(top, base, low, zmax=2.0):
    """Lit from above: bright crown, saturated middle, deeper underside."""
    a, b, c = rgb(top), rgb(base), rgb(low)

    def f(p, n):
        t = p[:, 2] / zmax * .55 + n[:, 2] * .3 + .12
        return np.where((t > .5)[:, None], mix(b, a, smooth(.5, 1, t)), mix(c, b, smooth(0, .5, t)))
    return f


def patch(c, p, n, colour, z, rx, rz, power=1.0):
    q = (p[:, 0] / rx) ** 2 + ((p[:, 2] - z) / rz) ** 2
    return mix(c, rgb(colour), (1 - smooth(.35, 1.1, q)) * smooth(0, -.4, n[:, 1]) * power)


def blush(geo, body, x, z, r, colour):
    for s in (1, -1):
        p = body.front(s * x, z)
        geo.ball(p, (r, r * .7, .012), rgb(colour), 'head', basis(grad(body.solid, p[None])[0]), 16, 6)


def eyes(geo, body, x, z, r, layers, tall=1.1, face=.6, sink=0):
    """layers: (relative radius, colour, unlit) from the outside in, then a catchlight."""
    for s in (1, -1):
        p = body.front(s * x, z)
        n = grad(body.solid, p[None])[0] * (1 - face) + np.array([0, -1, 0]) * face
        R = basis(n)
        n = R[:, 2]
        centre, thick, radius = -sink, .42 * r, r
        for k, colour, *glow in layers:
            rk = r * k
            if rk < radius:
                rim = centre + thick * np.sqrt(1 - (rk / radius) ** 2)
                pole = centre + thick + .025 * r
                centre, thick = rim - .01 * r, pole - rim + .01 * r
            radius = rk
            geo.ball(p + n * centre, (rk, rk * tall, thick), rgb(colour), 'eyes', R, 20, 9, GLOW if glow else 0)
        top = centre + thick
        for dx, dy, k in ((-.3, .38, .27), (.28, -.3, .12)):
            geo.ball(p + R @ np.array([dx * radius, dy * radius * tall, top - centre - .12 * thick]) + n * centre,
                     (r * k, r * k, r * .1), rgb('#ffffff'), 'eyes', R, 10, 6, GLOW)


def brow(geo, body, colour, x0, z0, x1, z1, r):
    for s in (1, -1):
        pts = [body.front(s * (x0 + (x1 - x0) * t), z0 + (z1 - z0) * t + .05 * sin(pi * t)) + np.array([0, -r * .5, 0]) for t in np.linspace(0, 1, 7)]
        geo.tube(pts, r * np.array([.35, .8, 1, 1.05, .95, .7, .25]), rgb(colour), 'head', 9)


def teeth(geo, body, xs, size, colour='#fff3d6', lower=False, sharp=1.35):
    m = body.mouth
    for x in xs:
        k = np.sqrt(max(0, 1 - (x / m['w']) ** 2))
        z = m['z'] + m.get('curve', .3) * x * x + (-m['down'] if lower else m['up']) * k
        d = -1 if lower else 1
        p = body.front(x, z + d * .05)
        s = size * (1 if abs(x) > .04 else .8)
        geo.ball((x, p[1] + s * .75, z - d * -s * .25 if lower else z - s * .25), (s * .8, s * .65, s * sharp), rgb(colour), 'jaw' if lower else 'head', seg=10, rings=7)


def tongue(geo, body, colour, w=.62):
    m = body.mouth
    geo.ball((0, body.y0 + .24, m['z'] - m['down'] * .78), (m['w'] * w, .2, m['down'] * .34), rgb(colour), 'jaw', seg=14, rings=8)


def limbs(shoulder, hand, ra, rh, hip, foot, rl, fingers=.055, toes=.06, elbow=None):
    """Arms and legs for both sides, with little finger and toe bumps."""
    out = []
    for s, side in ((1, 'L'), (-1, 'R')):
        f = (lambda q: q) if s > 0 else mirror
        a, b = f(shoulder), f(hand)
        arm, leg = 'arm_' + side, 'leg_' + side
        mid = f(elbow) if elbow else tuple((np.array(a) + b) / 2 + np.array([s * .03, 0, .03]))
        out += [(arm, cap(a, mid, ra, (ra + rh) / 2), .09), (arm, cap(mid, b, (ra + rh) / 2, rh), .05)]
        if fingers:
            for k in (-1, 0, 1):
                tip = np.array(b) + np.array([s * .02, k * rh * .62, -rh * .85])
                out.append((arm, cap(b, tip, fingers, fingers * .85), .04))
        h, t = f(hip), f(foot)
        out += [(leg, cap(h, t, rl, rl * .95), .07), (leg, ell((t[0], t[1] - .06, rl * .42), (rl * 1.08, rl * 1.25, rl * .5)), .05)]
        if toes:
            for k in (-1, 0, 1):
                out.append((leg, ell((t[0] + k * rl * .55, t[1] - .06 - rl * 1.12 + abs(k) * .03, toes * .8), (toes, toes * 1.1, toes * .85)), .025))
    return out


# ---------- the cast ----------
def slime():
    body = Body([
        ('body', ell((0, 0, .66), (.7, .66, .56)), .1),
        ('head', ell((0, .0, 1.42), (.64, .56, .58)), .16),
        ('head', ell((0, -.1, 1.27), (.72, .54, .36)), .12),
        ('head', ell((0, -.2, 1.05), (.5, .46, .16)), .06),
        *limbs((.56, 0, 1.0), (.86, -.04, .68), .15, .11, (.34, 0, .32), (.35, 0, .12), .18, .05, .055),
    ], neck=.95, mouth=dict(w=.44, up=.16, down=.27, z=1.38, curve=.12, deep=.62, chin=.24), inner='#0c4a56')
    base = shades('#6fe6cf', '#25b3a6', '#0d7f8c')

    def colour(p, n):
        c = patch(base(p, n), p, n, '#a5e3a2', .62, .52, .42, .85)
        for x, y, z in np.random.default_rng(4).uniform((-.8, -.7, .2), (.8, .7, 2), (22, 3)):
            c = mix(c, rgb('#7fe6a0'), .4 * (1 - smooth(.02, .2, np.linalg.norm(p - (x, y, z), axis=1))))
        hand = smooth(.72, .95, np.abs(p[:, 0])) * (1 - smooth(.9, 1.05, p[:, 2]))
        return mix(c, rgb('#8ff0c0'), hand * .8)
    g = Geo()
    skin(g, body, colour, .04)
    eyes(g, body, .28, 1.69, .09, [(1, '#0b0d12')], face=.5)
    teeth(g, body, (-.33, -.2, -.07, .07, .2, .33), .062, sharp=1.15)
    teeth(g, body, (-.3, -.16, 0, .16, .3), .066, lower=True, sharp=1.15)
    tongue(g, body, '#3fb6c4', .7)
    for s in (1, -1):
        a = np.array([s * .6, .05, 1.62])
        for dz, dx in ((.17, .26), (-.03, .3)):
            g.tube([a, a + (s * .1, 0, .05), a + (s * dx * .7, 0, dz * .8 + .03), a + (s * dx, 0, dz), a + (s * (dx + .03), 0, dz)],
                   [.05, .035, .045, .05, .0], [rgb('#3fc9b5')] * 2 + [rgb('#a6f5da')] * 3, 'head', 9)
    # food pouch
    y = hit(body.solid, (0, 2, 1.05), (0, -1, 0))[1]
    pouch = np.array([0, y + .16, 1.0])
    g.ball(pouch, (.25, .2, .25), rgb('#9fb4d8'), 'extra', shade='#7d5fb0', seg=18, rings=11)
    g.tube([pouch + (0, 0, .2), pouch + (0, 0, .27), pouch + (0, 0, .31)], [.17, .19, .23], rgb('#7fc4cf'), 'extra', 14)
    for (x, dy, dz), c in zip(((-.12, .03, .33), (.02, .09, .35), (.13, .0, .33), (-.02, -.07, .36), (.1, .1, .31)), ('#f58a2a', '#e8413e', '#7ed348', '#8c4fc4', '#ffd84a')):
        g.ball(pouch + (x, dy, dz), .075, rgb(c), 'extra', seg=10, rings=7)
    g.tube([pouch + (-.12, .06, .3), pouch + (-.19, .06, .46), pouch + (-.24, .05, .52)], [.022, .022, .012], rgb('#7a4a25'), 'extra', 6)
    return g, body, dict(eye=1.66, arm=(.58, 0, 1.0), hip=.34, close=-.72, rest=-.05, open=.22, extra=(0, y, 1.1))


def jelly():
    body = Body([
        ('body', ell((0, 0, 1.08), (.84, .8, .84)), .1),
        *limbs((.78, 0, 1.0), (.94, -.02, .72), .1, .11, (.36, 0, .4), (.36, 0, .14), .17, 0, 0),
    ], neck=.85, mouth=dict(w=.155, up=.035, down=.13, z=1.07, curve=1.2, deep=.3, lip=.1, chin=.3), inner='#8a1f12')
    base = shades('#ffc94d', '#ff9a1f', '#f0660d')
    g = Geo()
    skin(g, body, lambda p, n: patch(base(p, n), p, n, '#ffc23a', .72, .5, .3, .7), .042)
    eyes(g, body, .4, 1.25, .15, [(1, '#17100f'), (.8, '#2a1a17')], tall=1.12, face=.25)
    blush(g, body, .58, 1.0, .1, '#ff6b3d')
    tongue(g, body, '#ff7f8a', .6)
    return g, body, dict(eye=1.25, arm=(.8, 0, .98), hip=.36, close=.0, rest=0, open=.62, extra=(0, .5, 1.1))


def spiky():
    body = Body([
        ('body', ell((0, 0, .88), (.75, .7, .73)), .1),
        ('head', ell((0, .02, 1.35), (.64, .62, .64)), .2),
        *limbs((.62, 0, 1.0), (.88, -.06, .5), .16, .14, (.36, 0, .36), (.37, 0, .14), .2, .06, .07),
    ], neck=1.0, mouth=dict(w=.46, up=.07, down=.25, z=1.03, curve=.42, deep=.5, chin=.28), inner='#5c1220')
    base = shades('#63cf57', '#2f9d48', '#14703a')
    g = Geo()
    skin(g, body, lambda p, n: patch(base(p, n), p, n, '#8fdc5a', .62, .5, .34, .9), .042)
    eyes(g, body, .29, 1.44, .175, [(1, '#ffffff'), (.72, '#1c6b3c'), (.56, '#0a1512')], tall=1.05)
    brow(g, body, '#9be04a', .1, 1.58, .47, 1.74, .062)
    teeth(g, body, (-.32, -.16, 0, .16, .32), .062)
    teeth(g, body, (-.2, .2), .07, lower=True)
    tongue(g, body, '#e8616a', .7)
    for el, count, off in ((1.57, 1, 0), (1.12, 6, .5), (.72, 9, 0), (.34, 10, .5), (-.02, 9, 0), (-.36, 6, .5)):
        for i in range(count):
            a = (i + off) * 2 * pi / count + pi / 2
            d = np.array([np.cos(a) * np.cos(el), np.sin(a) * np.cos(el), np.sin(el)])
            if d[1] < -.3 and el < 1:  # keep the face clear
                continue
            if el < 0 and d[1] < .35:  # and the arms
                continue
            p = hit(body.solid, np.array([0, 0, 1.15]) + 2 * d, -d)
            n = grad(body.solid, p[None])[0]
            k = 1.25 if el > 1.5 else 1
            b = 'head' if p[2] > 1.0 else 'body'
            g.tube([p - n * .04, p + n * .05 * k, p + n * .15 * k, p + n * .22 * k, p + n * .245 * k], np.array([.115, .105, .06, .025, 0]) * k,
                   [rgb('#58b83c'), rgb('#8fd63c'), rgb('#c0e63f'), rgb('#e2f25a'), rgb('#eef77a')], b, 10)
    return g, body, dict(eye=1.44, arm=(.64, 0, 1.0), hip=.36, close=-.42, rest=0, open=.22, extra=(0, .5, 1.1))


def frosty():
    body = Body([
        ('body', ell((0, 0, .78), (.69, .64, .62)), .1),
        ('head', ell((0, 0, 1.38), (.68, .62, .6)), .2),
        *limbs((.6, 0, 1.0), (.88, -.06, .5), .16, .13, (.34, 0, .34), (.35, 0, .14), .19, .055, .065),
    ], neck=1.02, mouth=dict(w=.37, up=.045, down=.2, z=1.12, curve=.5, deep=.45, chin=.26), inner='#0f4660')
    base = shades('#c9f6ff', '#7fd4ea', '#3a9fc9')
    seeds = np.random.default_rng(7).normal(size=(110, 3))
    seeds = seeds / np.linalg.norm(seeds, axis=1, keepdims=True) * (.75, .7, .95) + (0, 0, 1.05)

    def colour(p, n):  # cracked-ice cells
        d = np.linalg.norm(p[:, None] - seeds[None], axis=2)
        o = np.argsort(d, 1)
        d1, d2 = np.take_along_axis(d, o[:, :2], 1).T
        c = base(p, n) * (1 + .26 * np.sin(o[:, 0] * 2.4))[:, None]
        return np.clip(mix(c, rgb('#effdff'), .5 * (1 - smooth(.0, .07, d2 - d1))), 0, 1)
    g = Geo()
    skin(g, body, colour, .038)
    eyes(g, body, .29, 1.42, .16, [(1, '#ffffff'), (.76, '#1a9c94'), (.52, '#07202a')], tall=1.1)
    brow(g, body, '#eafcff', .15, 1.66, .44, 1.66, .055)
    teeth(g, body, (-.25, .25), .055)
    teeth(g, body, (-.19, .19), .05, lower=True)
    tongue(g, body, '#5fb6d6', .6)
    for s in (1, -1):
        g.crystal((s * .42, 0, 1.82), (s * .28, 0, 1), .38, .145, '#6fd3ee', 'head', tip='#eaffff')
        g.crystal((s * .64, 0, 1.55), (s, 0, .5), .2, .08, '#7fdcf2', 'head', tip='#eaffff')
        for dx, dz in ((.0, 0), (.09, -.12), (.03, -.16)):
            g.crystal((s * (.78 + dx), 0, .98 + dz), (s, -.1, .7), .13, .05, '#8fe2f5', 'arm_L' if s > 0 else 'arm_R', tip='#ffffff')
    for x, z in ((-.2, 1.85), (.2, 1.85), (0, 1.62), (-.36, 1.6), (.36, 1.6), (-.2, 1.4), (.2, 1.4), (0, 1.22), (-.42, 1.25), (.42, 1.25), (-.2, 1.02), (.2, 1.02)):
        p = hit(body.solid, (x, 2, z), (0, -1, 0))
        n = grad(body.solid, p[None])[0]
        g.crystal(p, n, .2, .09, '#74d5ef', 'head' if z > 1.02 else 'body', tip='#f2ffff')
    return g, body, dict(eye=1.42, arm=(.62, 0, 1.0), hip=.34, close=-.3, rest=0, open=.35, extra=(0, .5, 1.1))


def ember():
    body = Body([
        ('body', ell((0, 0, .68), (.62, .58, .54)), .1),
        ('head', ell((0, 0, 1.3), (.72, .62, .54)), .15),
        *limbs((.54, 0, .92), (.84, -.05, .56), .14, .12, (.31, 0, .3), (.33, 0, .13), .175, .05, .055),
    ], neck=.95, mouth=dict(w=.2, up=.035, down=.15, z=1.08, curve=.9, deep=.32, lip=.1, chin=.22), inner='#7a1a10')
    base = shades('#ff8a2b', '#f0521c', '#c22a12')

    def colour(p, n):
        c = patch(base(p, n), p, n, '#ffb636', .62, .44, .36)
        c = patch(c, p, n, '#ff9d2e', 1.2, .55, .3, .7)
        lick = np.sin(p[:, 0] * 9 + 2.2 * np.sin(p[:, 2] * 6)) * .5 + .5
        return mix(c, rgb('#ffc23d'), .55 * smooth(.72, 1, lick) * smooth(-.1, .4, n[:, 1]))
    g = Geo()
    skin(g, body, colour, .04)
    eyes(g, body, .32, 1.32, .165, [(1, '#fff6e6'), (.84, '#c25a10'), (.62, '#1c0c08')], tall=1.12)
    brow(g, body, '#ffcf4a', .16, 1.56, .46, 1.58, .05)
    blush(g, body, .5, 1.1, .08, '#ff7a3a')
    tongue(g, body, '#ff6f62', .6)
    for s in (1, -1):
        g.flame((s * .5, .04, 1.6), (s * .75, 0, .8), .5, .15, bend=(-s * .22, 0, .22))
        for z, l in ((1.36, .22), (1.18, .17)):
            g.flame((s * .66, .05, z), (s, .15, .45), l, .09, bend=(0, 0, .06), mat=0, colors=('#e8481a', '#f7631d', '#ff9a30'))
    for x, y, l, r, b in ((0, -.12, .42, .17, .06), (.2, -.02, .3, .13, .1), (-.2, -.02, .3, .13, -.1), (0, .18, .36, .17, .0), (.14, .34, .24, .12, .08), (-.14, .34, .24, .12, -.08)):
        g.flame((x, y, 1.72 - .3 * y * y), (x * .8, y * .5, 1), l, r, bend=(b, .1, 0), colors=('#f0521c', '#ff8a1c', '#ffd84a'))
    y = hit(body.solid, (0, 2, .5), (0, -1, 0))[1]
    g.tube([(0, y - .08, .48), (0, y + .14, .42), (0, y + .32, .5), (0, y + .38, .68)], [.1, .09, .075, .06], rgb('#e8481a'), 'extra', 10)
    g.flame((0, y + .38, .66), (0, .1, 1), .42, .13, 'extra', bend=(.07, 0, 0))
    return g, body, dict(eye=1.32, arm=(.56, 0, .92), hip=.32, close=-.05, rest=0, open=.55, extra=(0, y, .48))


def king():
    lobes = [('leg_L' if x > 0 else 'leg_R', ell((x, y, .12), (r, r * .95, .15)), .09)
             for x, y, r in ((.5, -.62, .3), (-.5, -.62, .3), (.88, -.12, .32), (-.88, -.12, .32), (.62, .5, .34), (-.62, .5, .34))]
    arms = []
    for s, side in ((1, 'arm_L'), (-1, 'arm_R')):
        arms += [(side, cap((s * .66, 0, 1.2), (s * 1.0, -.04, .92), .22, .17), .1), (side, cap((s * 1.0, -.04, .92), (s * 1.06, -.1, .6), .16, .15), .06)]
        arms += [(side, cap((s * 1.06, -.1, .6), (s * (1.06 + dx), -.1 + dy, .42), .065, .055), .04) for dx, dy in ((.06, .07), (.03, -.06), (-.08, -.08))]
    drips = [('body', cap((r * np.sin(a), -r * .86 * np.cos(a), 1.2), (r * 1.1 * np.sin(a), -r * .95 * np.cos(a), z), .1, .07), .07)
             for a, r, z in ((.0, .5, 1.04), (.45, .58, .98), (-.5, .58, 1.0), (1.0, .62, 1.06), (-1.05, .62, 1.04), (pi, .55, .84), (2.6, .6, .98), (-2.5, .6, .94), (2.0, .62, 1.05), (-2.0, .62, 1.0))]
    body = Body([
        ('body', ell((0, 0, .62), (.84, .78, .6)), .1),
        ('body', ell((0, 0, .1), (1.0, .86, .14)), .12),
        ('body', ell((0, .02, 1.18), (.74, .58, .28)), .12),
        ('head', ell((0, -.05, 1.62), (.44, .42, .46)), .1),
        ('head', ell((0, -.12, 1.46), (.5, .4, .24)), .08),
        *drips, *arms, *lobes,
    ], neck=1.3, mouth=dict(w=.29, up=.04, down=.16, z=1.5, curve=.6, deep=.36, chin=.16), inner='#3d0b33')
    base = shades('#d08cf5', '#9a4bd0', '#5f2a9e')

    def colour(p, n):
        c = base(p, n)
        for a, z, k in ((-.75, .55, '#f2a63c'), (.8, .62, '#ef8fd0'), (2.4, .6, '#f2a63c'), (-2.5, .6, '#6f8ff0')):
            q = np.array([.84 * np.sin(a), -.78 * np.cos(a), z])
            c = mix(c, rgb(k), .6 * (1 - smooth(.05, .36, np.linalg.norm((p - q) * (1, 1, .8), axis=1))))
        return c
    g = Geo()
    skin(g, body, colour, .046)
    eyes(g, body, .19, 1.73, .105, [(1, '#ffd23a'), (.55, '#c05a10'), (.34, '#2a0d0a')], tall=1.0)
    brow(g, body, '#7a36b4', .05, 1.79, .32, 1.91, .05)
    teeth(g, body, (-.2, .2), .045)
    teeth(g, body, (-.13, .13), .042, '#ffd86a', lower=True)
    tongue(g, body, '#e06a9c', .65)
    gold, dark = rgb('#ffc62e'), rgb('#b8741a')
    # crown: a band, eight points, gems
    ring = np.linspace(0, 2 * pi, 33)[:-1]
    v, k = [], []
    for j, a in enumerate(ring):
        r = .345
        near = 4 * round(j / 4)
        point = (.36 if near % 8 == 0 else .26) * (1, .42, .06)[abs(j - near)]
        for rr, z in ((r, 0), (r * 1.04, .12), (r * (1.06 + point * .3), .16 + point)):
            v.append((rr * np.sin(a), -rr * np.cos(a), z))
            k.append(gold if z else dark)
        for rr, z in ((r * (1.06 + point * .3) - .04, .16 + point - .02), (r - .05, 0)):
            v.append((rr * np.sin(a), -rr * np.cos(a), z))
            k.append(dark)
    f = [[i * 5 + a, ((i + 1) % 32) * 5 + a, ((i + 1) % 32) * 5 + (a + 1) % 5, i * 5 + (a + 1) % 5] for i in range(32) for a in range(5)]
    top = np.array([0, -.03, 1.93])
    g.add(np.array(v) + top, f, np.array(k), 'head', flat=.12)
    for j in range(8):
        a = j * pi / 4
        d = np.array([np.sin(a), -np.cos(a), 0])
        big = j % 2 == 0
        g.gem(top + d * (.37 if not big else .385) + (0, 0, .13), (0, 0, 1), .15 if big else .1, .05 if big else .035, ('#ff3d7a', '#3ad6f0', '#4fe07a', '#3ad6f0')[j % 4], 'head')
        g.ball(top + d * (.345 * (1.06 + (.108 if big else .078))) + (0, 0, .18 + (.36 if big else .26)), .038, rgb('#58e0f5' if big else '#ffe27a'), 'head', seg=8, rings=6)
    # shoulder crystals, bracelets, collar gems
    for s in (1, -1):
        for x, y, z, d, l, r, c, t in ((.52, .08, 1.36, (.45, .1, 1), .48, .13, '#9a4be0', '#ffcf7a'), (.68, -.12, 1.3, (.9, -.3, .7), .32, .1, '#38c5ee', '#e0ffff'),
                                       (.4, .2, 1.4, (.1, .4, 1), .3, .08, '#f5a82a', '#ffe9a0'), (.72, .16, 1.28, (1, .4, .5), .26, .08, '#f5a82a', '#ffe9a0'),
                                       (.44, .36, 1.32, (.4, 1, .8), .36, .11, '#9a4be0', '#ffcf7a'), (.2, .46, 1.24, (.2, 1, .5), .22, .07, '#38c5ee', '#e0ffff')):
            g.crystal((s * x, y, z), (s * d[0], d[1], d[2]), l, r, c, 'body', tip=t)
        arm = 'arm_L' if s > 0 else 'arm_R'
        a, b = np.array([s * 1.0, -.04, .93]), np.array([s * 1.045, -.08, .7])
        g.tube([a, a + (b - a) * .15, a + (b - a) * .85, b], [.175, .215, .205, .165], [dark, gold, gold, dark], arm, 16)
        R = basis(b - a)
        for j in range(7):
            o = R @ np.array([np.cos(j * 2 * pi / 7), np.sin(j * 2 * pi / 7), 0])
            g.crystal((a + b) / 2 + o * .19, o, .08, .05, '#ffd860', arm, sides=4)
    for x, z, c, r in ((0, 1.2, '#ffc62e', .08), (.16, 1.24, '#38d0e8', .055), (-.16, 1.24, '#38d0e8', .055), (.29, 1.29, '#ffc62e', .05), (-.29, 1.29, '#ffc62e', .05)):
        g.gem(body.front(x, z) + (0, -.02, 0), (0, -.25, 1), r * 2.6, r, c, 'body')
    return g, body, dict(eye=1.73, arm=(.68, 0, 1.2), hip=.55, close=-.2, rest=0, open=.5, extra=(0, .4, 1.1), blob=True)


def galaxy():
    body = Body([
        ('body', ell((0, 0, .82), (.66, .6, .62)), .1),
        ('head', ell((0, 0, 1.55), (.5, .46, .46)), .2),
        ('head', ell((0, -.06, 1.42), (.53, .45, .28)), .12),
        *limbs((.5, 0, 1.16), (.84, -.06, .52), .19, .16, (.31, 0, .4), (.32, 0, .15), .21, .06, .075, elbow=(.74, 0, .86)),
    ], neck=1.2, mouth=dict(w=.27, up=.06, down=.17, z=1.45, curve=.35, deep=.4, chin=.16), inner='#2a0a4a')
    base = shades('#8d56c9', '#46278f', '#231552')

    def colour(p, n):
        c = base(p, n)
        neb = np.sin(p[:, 0] * 4 + 2 * np.sin(p[:, 2] * 3.1)) * np.sin(p[:, 2] * 4.3 + 1.7 * np.sin(p[:, 1] * 3))
        c = mix(c, rgb('#b04ac8'), .5 * smooth(.25, .9, neb))
        return mix(c, rgb('#2f6fd8'), .5 * smooth(.25, .9, -neb))
    g = Geo()
    skin(g, body, colour, .042)
    eyes(g, body, .22, 1.67, .135, [(1, '#35e0ee', 1), (.76, '#8a35c8'), (.55, '#120a2a')], tall=1.08)
    teeth(g, body, (-.17, .17), .042, '#fff0c0')
    teeth(g, body, (-.13, .13), .045, '#fff0c0', lower=True)
    tongue(g, body, '#9a4bc0', .6)

    def spiral(q, a):
        arm = np.cos(2 * a - 7.5 * q ** .6 * 1.6) * .5 + .5
        c = mix(np.broadcast_to(rgb('#2a1668'), (len(q), 3)), rgb('#54d8f5'), smooth(.45, 1, arm) * smooth(0, .3, q))
        c = mix(c, rgb('#f07ae0'), smooth(.2, .75, arm) * (1 - smooth(.3, .75, q)) * .8)
        c = mix(c, rgb('#fff2c0'), 1 - smooth(.05, .3, q))
        return mix(c, rgb('#ff9ae8'), smooth(.9, .97, q))
    g.disc(body.solid, (0, .8), .41, spiral)
    rng = np.random.default_rng(3)
    placed = 0
    while placed < 46:  # four-point stars
        d = rng.normal(size=3)
        d /= np.linalg.norm(d)
        c = np.array([0, 0, .85 if rng.random() < .65 else 1.55])
        p = hit(body.solid, c + d * 2.2, -d)
        if d[1] < -.3 and (np.hypot(p[0], p[2] - .8) < .5 or p[2] > 1.25) or p[2] < .3 or abs(p[0]) > .68:
            continue
        n = grad(body.solid, p[None])[0]
        R, r = basis(n), rng.uniform(.018, .055)
        a = np.arange(8) * pi / 4
        k = np.where(np.arange(8) % 2 == 0, 1, .28) * r
        v = np.c_[np.cos(a) * k, np.sin(a) * k, np.zeros(8)] @ R.T + p + n * .012
        g.add(np.r_[v, [p + n * .022]], [[i, (i + 1) % 8, 8] for i in range(8)], rgb(('#fff1b0', '#bff4ff', '#ffd0f5')[placed % 3]), 'head' if p[2] > 1.2 else 'body', GLOW)
        placed += 1
    for s in (1, -1):
        a = np.array([s * .2, -.02, 1.93])
        g.tube([a, a + (s * .03, 0, .12), a + (s * .1, 0, .22), a + (s * .13, 0, .27)], [.055, .035, .028, .035], rgb('#7a45c0'), 'head', 8)
        g.gem(a + (s * .17, 0, .36), (s * .4, 0, 1), .27, .075, '#9ad8ff', 'head', GLOW)
    for i in range(9):  # orbiting shards
        a = i * 2 * pi / 9
        r = 1.05 + .1 * (i % 2)
        g.gem((r * np.sin(a), r * np.cos(a), 1.25 + .16 * sin(i * 2.4)), (.3 * sin(i), .2, 1), (.3, .17, .22)[i % 3], (.085, .05, .062)[i % 3], ('#c77bff', '#6fdcff', '#ff9ae6')[i % 3], 'extra', GLOW)
    return g, body, dict(eye=1.67, arm=(.54, 0, 1.16), hip=.32, close=-.35, rest=0, open=.45, extra=(0, 0, 1.2), orbit=True)


# ---------- rig and clips ----------
def make_rig(name, body, r):
    data = bpy.data.armatures.new(name + '_rig')
    rig = bpy.data.objects.new(name + '_rig', data)
    bpy.context.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='EDIT')
    m = body.mouth
    eye_y = body.front(.3 if name != 'king' else .19, r['eye'])[1]
    at = {'root': (0, 0, 0), 'body': (0, 0, .3), 'head': (0, .05, body.neck), 'jaw': (0, body.y0 + min(.55, m.get('deep', .45) + .1), m['z']),
          'eyes': (0, eye_y, r['eye']), 'extra': r['extra'], 'arm_L': r['arm'], 'arm_R': mirror(r['arm']),
          'leg_L': (r['hip'], 0, .34), 'leg_R': (-r['hip'], 0, .34)}
    for b, parent in BONES.items():  # all bones point up, so local axes are: X side, Y up, Z front
        e = data.edit_bones.new(b)
        e.head = at[b]
        e.tail = np.array(at[b]) + (0, 0, .2)
        e.roll = 0
        if parent:
            e.parent = data.edit_bones[parent]
    bpy.ops.object.mode_set(mode='OBJECT')
    return rig


def ease(keys, t):
    """Smoothstep between (time, value) keys."""
    for (a, x), (b, y) in zip(keys, keys[1:]):
        if t <= b:
            k = (t - a) / (b - a)
            return x + (y - x) * k * k * (3 - 2 * k)
    return keys[-1][1]


def idle(t, r):
    s, c = sin(2 * pi * t), sin(2 * pi * t + 1.2)
    blink = ease([(0, 1), (.42, 1), (.46, .08), (.5, 1), (1, 1)], t)
    return {
        'body': dict(scale=(1 - .018 * s, 1 + .035 * s, 1 - .018 * s)),
        'head': dict(rot=(.03 * c, 0, .045 * sin(2 * pi * t + .5))),
        'jaw': dict(rot=(r['rest'] + .05 * s, 0, 0)),
        'eyes': dict(scale=(1, blink, 1)),
        'arm_L': dict(rot=(0, 0, .1 + .1 * c)), 'arm_R': dict(rot=(0, 0, -.1 - .1 * c)),
        'extra': dict(rot=(0, 2 * pi * t, 0)) if r.get('orbit') else dict(rot=(.05 * c, 0, .12 * s)),
    }


def run(t, r):
    s, c2 = sin(2 * pi * t), sin(4 * pi * t + pi / 2)
    up = abs(s)
    out = {
        'root': dict(loc=(0, .1 * up, 0)),
        'body': dict(rot=(.16, .1 * s, .07 * s), scale=(1 + .035 * c2, 1 - .05 * c2, 1 + .035 * c2)),
        'head': dict(rot=(-.08 + .04 * c2, -.06 * s, -.05 * s)),
        'jaw': dict(rot=(r['rest'] + .06 * c2, 0, 0)),
        'eyes': {},
        'arm_L': dict(rot=(-.95 * s, 0, .38)), 'arm_R': dict(rot=(.95 * s, 0, -.38)),
        'extra': dict(rot=(0, 2 * pi * t, 0)) if r.get('orbit') else dict(rot=(.18 * c2, .15 * s, .12 * s)),
    }
    if r.get('blob'):  # no legs under the king: the skirt lobes ripple instead
        out['leg_L'] = dict(loc=(.05 * s, .07 * max(0, s), .16 * s), scale=(1, 1 + .3 * s, 1))
        out['leg_R'] = dict(loc=(.05 * s, .07 * max(0, -s), -.16 * s), scale=(1, 1 - .3 * s, 1))
    else:
        out['leg_L'] = dict(rot=(.85 * s, 0, 0), loc=(0, .08 * max(0, -s), 0))
        out['leg_R'] = dict(rot=(-.85 * s, 0, 0), loc=(0, .08 * max(0, s), 0))
    return out


def eat(t, r):
    """Wind up with the jaw wide, snap shut, then two chews."""
    jaw = ease([(0, r['rest']), (.22, r['open']), (.32, r['open']), (.42, r['close']), (.54, r['open'] * .35 + r['close'] * .5), (.66, r['close']), (.78, r['open'] * .3 + r['close'] * .5), (.88, r['close']), (1, r['rest'])], t)
    lean = ease([(0, 0), (.22, -.3), (.42, .3), (.6, .06), (1, 0)], t)
    fat = ease([(0, 0), (.22, -.06), (.42, .12), (.54, -.03), (.66, .07), (.78, -.02), (.88, .04), (1, 0)], t)
    arms = ease([(0, .1), (.22, 1.15), (.42, .2), (.7, .45), (1, .1)], t)
    squint = ease([(0, 1), (.22, 1.12), (.42, .35), (.85, .4), (1, 1)], t)
    return {
        'root': {}, 'body': dict(rot=(lean * .45, 0, 0), scale=(1 + fat, 1 - fat, 1 + fat)),
        'head': dict(rot=(lean, 0, 0), scale=(1 + fat * .4, 1 - fat * .3, 1 + fat * .4)),
        'jaw': dict(rot=(jaw, 0, 0)), 'eyes': dict(scale=(1, squint, 1)),
        'arm_L': dict(rot=(-.5 * arms, 0, arms)), 'arm_R': dict(rot=(-.5 * arms, 0, -arms)),
        'extra': dict(rot=(0, 2 * pi * t, 0)) if r.get('orbit') else dict(rot=(lean * .5, 0, 0)),
        'leg_L': {}, 'leg_R': {},
    }


CLIPS = {'idle': (idle, 60), 'run': (run, 16), 'eat': (eat, 22)}  # frames at 24 fps


def animate(rig, r):
    rig.animation_data_create()
    for pb in rig.pose.bones:
        pb.rotation_mode = 'XYZ'
    for clip, (fn, frames) in CLIPS.items():
        rig.animation_data.action = bpy.data.actions.new(clip)
        for fr in range(0, frames + 1, 2 if frames > 30 else 1):
            pose = fn(fr / frames, r)
            for pb in rig.pose.bones:
                k = pose.get(pb.name, {})
                pb.location, pb.rotation_euler, pb.scale = k.get('loc', (0, 0, 0)), k.get('rot', (0, 0, 0)), k.get('scale', (1, 1, 1))
                for path in ('location', 'rotation_euler', 'scale'):
                    pb.keyframe_insert(path, frame=fr)
        action = rig.animation_data.action
        rig.animation_data.action = None
        track = rig.animation_data.nla_tracks.new()
        track.name = clip
        track.strips.new(clip, 0, action)


CAST = dict(slime=slime, jelly=jelly, spiky=spiky, frosty=frosty, ember=ember, king=king, galaxy=galaxy)


def build(name):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.fps = 24
    g, body, r = CAST[name]()
    ob = g.to_object(name, BONES)
    rig = make_rig(name, body, r)
    ob.parent = rig
    ob.modifiers.new('rig', 'ARMATURE').object = rig
    animate(rig, r)
    out = HERE.parent / 'models' / f'{name}.glb'
    bpy.ops.export_scene.gltf(filepath=str(out), export_format='GLB', export_animation_mode='NLA_TRACKS', export_vertex_color='ACTIVE',
                              export_force_sampling=True, export_optimize_animation_size=True, export_texcoords=False)
    print('BUILT', name, len(ob.data.vertices), 'verts', len(ob.data.polygons), 'faces', out.stat().st_size // 1024, 'KB')


if __name__ == '__main__':
    for n in sys.argv[sys.argv.index('--') + 1:] or CAST:
        build(n)
