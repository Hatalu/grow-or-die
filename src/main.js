import * as THREE from 'three';
import { loadCharacters, loadProps, Character, setupLook } from './assets.js';
import { buildWorld, ARENA } from './world.js';
import { Effects } from './effects.js';
import { BOSSES, FOODS, MONSTERS, SPARE, autopilot, canEat, hitLoss, massOf, pick, ringHits, sizeFor, sizeOf, tickRound } from './logic.js';
import { effectText, eventById, eventForGift, markBingo, pointsOf } from './events.js';
import { PAGE_SECONDS, assigned, bingoIds, drawLegend, eventPictures, picture, set, setupSettings, store, turnPage } from './settings.js';
import { play as sound, setTense, setVolume, wake } from './sound.js';

const $ = (q) => document.querySelector(q);
const { damp, clamp, randFloat: rand } = THREE.MathUtils;
const FOOD_COUNT = 85, FOOD_MAX = 170, HEART_MAX = 40, MONSTER_MAX = 8;

const renderer = new THREE.WebGLRenderer({ canvas: $('#view'), antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(42, 1, 0.5, 260);
const sun = setupLook(renderer, scene);
const fx = new Effects(scene);
let props, heartPicture;

// One coloured ring per monster shows who can eat whom.
const ringGeo = new THREE.RingGeometry(0.82, 0.95, 40).rotateX(-Math.PI / 2);
const ringMat = Object.fromEntries(Object.entries({ eat: '#5cf07a', run: '#ff4a3a', same: '#ffd84a' }).map(([k, color]) => [k, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, depthWrite: false })]));

const game = { on: false, player: null, monsters: [], food: [], boss: null, time: 0, score: 0, shake: 0, pause: 0, likes: [], likeGap: 0, queue: [], gap: 0, bingo: new Set(), bingoWins: 0, round: { left: null } };

/** The sender's name floats over what they sent, with a heart above it for likes. */
function nameTag(text, heart = false) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = heart ? 224 : 96;
  const g = c.getContext('2d');
  g.font = '500 54px Mitr, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  g.lineWidth = 14; g.strokeStyle = '#4a0f24'; g.fillStyle = '#ffe27a';
  const y = c.height - 46;
  g.strokeText(text, 256, y, 480); g.fillText(text, 256, y, 480);
  if (heart) g.drawImage(heartPicture, 186, 0, 140, 140);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthTest: false }));
  tag.center.y = 0;
  fitTag(tag, heart ? 3.4 : 5.2);
  return tag;
}
/** Names keep the same size on screen while the camera moves in and out with the player. */
function fitTag(tag, width) {
  const w = width * (11 + (game.player?.shown ?? 1) * 5.2) / 16.2, { image } = tag.material.map;
  tag.scale.set(w, (w * image.height) / image.width, 1);
}
function dropTag(tag) { scene.remove(tag); tag.material.map.dispose(); tag.material.dispose(); }

const MIDDLE = 1.05;
class Actor {
  constructor(kind, size, x, z, owner = '') {
    this.kind = kind;
    this.info = MONSTERS[kind] ?? BOSSES[kind];
    this.ch = new Character(kind);
    // The body hangs on a pivot in its middle, so it can tumble, lie down and stand on its head.
    this.pivot = new THREE.Group();
    this.pivot.add(this.ch.root);
    this.ch.root.position.y = -MIDDLE;
    this.obj = new THREE.Group().add(this.pivot);
    this.pos = this.obj.position.set(x, 0, z);
    this.mass = massOf(size);
    this.shown = size * 0.2; // pops in
    this.push = new THREE.Vector3();
    this.dir = new THREE.Vector3(); // wanted direction, length 0..1
    this.heading = rand(0, 6.28);
    this.think = rand(0, 0.4);
    this.wander = rand(0, 6.28);
    this.biteWait = 0;
    this.spin = 0;
    this.hop = this.roll = this.flat = this.dizzy = this.drop = 0;
    this.tired = 0;
    this.chasing = 0;
    this.dash = 0;
    if (kind !== 'slime') {
      this.ring = new THREE.Mesh(ringGeo, ringMat.same);
      this.ring.position.y = 0.09;
      scene.add(this.ring);
    }
    if (owner) scene.add(this.tag = nameTag(owner));
    scene.add(this.obj);
  }

  get size() { return sizeOf(this.mass); }
  get radius() { return 0.75 * this.size; }
  dist(o) { return Math.hypot(this.pos.x - o.pos.x, this.pos.z - o.pos.z); }

  move(dt, speed) {
    const going = this.dir.lengthSq() > 0.01;
    this.pos.addScaledVector(this.dir, speed * dt).addScaledVector(this.push, dt);
    this.push.multiplyScalar(Math.exp((this.roll > 0 ? -2.4 : -5) * dt));
    const r = Math.hypot(this.pos.x, this.pos.z), max = ARENA - this.radius * 0.6;
    if (r > max) { this.pos.x *= max / r; this.pos.z *= max / r; }
    if (going) {
      const want = Math.atan2(this.dir.x, this.dir.z);
      const turn = Math.atan2(Math.sin(want - this.heading), Math.cos(want - this.heading));
      this.heading += turn * (1 - Math.exp(-11 * dt));
    }
    this.spin = Math.max(0, this.spin - dt);
    this.obj.rotation.y = this.heading + this.spin * 13;
    if (this.hop > 0) { this.hop = Math.max(0, this.hop - dt); this.pos.y = Math.sin((this.hop / 0.7) * Math.PI) * 3; }
    this.shown = damp(this.shown, this.size, 7, dt);
    this.pose(dt);
    // Bigger bodies take slower, longer strides.
    // Out of view: keep thinking and moving, skip the drawing work.
    this.obj.visible = this === game.player || this.dist(game.player) - this.radius < 26 + game.player.shown * 9;
    if (this.obj.visible) this.ch.update(dt, going, clamp((speed * 0.2) / Math.sqrt(this.size), 0.6, 2.2));
    if (this.tag) { fitTag(this.tag, 5.2); this.tag.position.set(this.pos.x, this.pos.y + this.shown * 2.4, this.pos.z); }
    if (this.ring) {
      this.ring.position.set(this.pos.x, 0.09, this.pos.z);
      this.ring.scale.setScalar(this.shown * 1.15);
      const p = game.player.size;
      this.ring.material = canEat(p, this.size) ? ringMat.eat : canEat(this.size, p) ? ringMat.run : ringMat.same;
    }
  }

  /** Sends the body flying and rolling head over heels. */
  launch(dir, speed, seconds, turns) {
    this.push.copy(dir).multiplyScalar(speed);
    this.heading = Math.atan2(dir.x, dir.z);
    this.roll = this.rollFor = seconds;
    this.turns = turns;
  }
  /** No control while flying or flattened. */
  get helpless() { return this.roll > 0 || this.flat > 0; }

  pose(dt) {
    const { rotation, position } = this.pivot, me = this === game.player, t = game.timers;
    if (this.roll > 0) {
      const before = 1 - this.roll / this.rollFor;
      this.roll = Math.max(0, this.roll - dt);
      const u = 1 - this.roll / this.rollFor;
      // Three bounces, each lower than the last.
      const [from, to, high] = u < 0.5 ? [0, 0.5, 3.6] : u < 0.8 ? [0.5, 0.8, 1.4] : [0.8, 1, 0.5];
      this.pos.y = Math.sin(((u - from) / (to - from)) * Math.PI) * high * (0.7 + this.shown * 0.3);
      if ((before < 0.5 && u >= 0.5) || (before < 0.8 && u >= 0.8)) { fx.spray(this.pos, ['#fff3d0', '#d8c08a', '#a9d86a'], 14, 6, 1.6); fx.ring(this.pos, this.shown * 2, '#fff3d0', 0.35); sound('squeak'); game.shake = Math.max(game.shake, 0.45); }
      rotation.x = this.roll > 0 ? this.turns * Math.PI * 2 * (1 - (1 - u) ** 1.7) : 0;
    } else rotation.x = damp(rotation.x, me && t.slip > 0 ? -1.45 : 0, 9, dt); // on its back
    rotation.z = damp(rotation.z, me && t.reverse > 0 ? Math.PI : 0, 7, dt); // on its head
    position.y = MIDDLE - 0.35 * Math.abs(Math.sin(this.roll > 0 ? 0 : rotation.x));
    this.flat = Math.max(0, this.flat - dt);
    this.dizzy = Math.max(0, this.dizzy - dt);
    const q = Math.min(1, this.flat / 0.12), wide = this.shown * (1 + 0.8 * q);
    this.obj.scale.set(wide, this.shown * (1 - 0.87 * q), wide);
  }

  mouth(out = new THREE.Vector3()) {
    const s = this.shown;
    return out.set(this.pos.x + Math.sin(this.heading) * s * 0.5, this.pos.y + s * 1.3, this.pos.z + Math.cos(this.heading) * s * 0.5);
  }

  /** Takes away the ring and name, leaving the body for the swallow effect. */
  strip() {
    if (this.ring) scene.remove(this.ring);
    if (this.tag) dropTag(this.tag);
    this.tag = this.ring = null;
  }

  remove() {
    this.strip();
    scene.remove(this.obj);
    this.ch.dispose();
  }
}

// ---------- the field ----------
function spot(awayFrom = 0) {
  for (let i = 0; ; i++) {
    const a = rand(0, 6.28), r = Math.sqrt(Math.random()) * (ARENA - 2.5);
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (i > 30 || Math.hypot(x - game.player.pos.x, z - game.player.pos.z) > awayFrom) return [x, z];
  }
}

/** A place between near and far from the player, inside the arena. A narrow screen shows little to the sides, so there it is above or below. */
function around(near, far) {
  const p = game.player.pos, a = camera.aspect < 1 ? rand(-0.65, 0.65) + (Math.random() < 0.5 ? 1.57 : -1.57) : rand(0, 6.28), r = rand(near, far);
  const v = new THREE.Vector3(p.x + Math.cos(a) * r, 0, p.z + Math.sin(a) * r);
  return v.clampLength(0, ARENA - 2);
}

function addFood(kind = pick(FOODS), x, z, drop = 0) {
  if (x === undefined) [x, z] = spot(3);
  const obj = props[kind].clone();
  obj.position.set(x, drop, z);
  obj.rotation.y = rand(0, 6.28);
  scene.add(obj);
  const f = { kind, obj, pos: obj.position, bob: rand(0, 6.28) };
  game.food.push(f);
  return f;
}
function rain(n, kind, far = 9) {
  for (let i = 0; i < n && game.food.length < FOOD_MAX; i++) { const at = around(1.5, far + game.player.size); addFood(kind, at.x, at.z, rand(8, 20)); }
}

/** Food thrown in an arc. It can be eaten once it lands. */
function toss(kind, from, to) {
  const t = 0.9, f = addFood(kind, from.x, from.z, from.y);
  f.fly = new THREE.Vector3((to.x - from.x) / t, 11 * t - from.y / t, (to.z - from.z) / t);
  return f;
}

/** One like is one piece of food that pops out of the player, with a heart and the viewer's name on it. */
function popHeart(user) {
  const p = game.player, f = toss(['apple', 'berry', 'banana'][Math.floor(rand(0, 3))], p.mouth(), around(3.5 + p.size * 1.5, 6 + p.size * 2.2));
  f.tag = nameTag(user, true);
  scene.add(f.tag);
  sound('pop');
}
function serveLikes(dt) {
  if ((game.likeGap -= dt) > 0 || !game.likes.length || game.food.filter((f) => f.tag).length >= HEART_MAX) return;
  game.likeGap = 0.12;
  const like = game.likes[0];
  popHeart(like.user);
  if (--like.count <= 0) game.likes.shift();
}

function addMonster(kind, size, seconds, owner) {
  const at = around(6 + size * 2, 9 + size * 2);
  const m = new Actor(kind, size, at.x, at.z, owner);
  m.left = seconds;
  m.hop = 0.7;
  game.monsters.push(m);
  fx.portal(m.pos, size * 2.6, MONSTERS[kind].damage ? '#ff6a8a' : '#8affb0');
  fx.ring(m.pos, size * 3, MONSTERS[kind].damage ? '#ff5a4a' : '#5cf07a');
}
function leave(a) {
  fx.spray(a.mouth(), ['#ffffff', '#c9b6ff'], 16, 5, 1.5);
  a.remove();
}

// ---------- eating and hurting ----------
/** The thing flies into the eater's mouth and shrinks away. */
function swallow(eater, obj) {
  eater.ch.eatAction.isRunning() && eater.ch.eatAction.time < 0.4 || eater.ch.eat();
  obj.userData.shared = true;
  const from = obj.position.clone(), size = obj.scale.x, to = new THREE.Vector3();
  fx.run(0.22, (k) => { obj.position.lerpVectors(from, eater.mouth(to), k * k); obj.scale.setScalar(size * (1 - 0.85 * k)); }, null, obj);
}

/** Every change to the target bar goes through here. */
function gain(points) {
  if (points > 0 && game.timers.double > 0) points *= 2;
  const before = game.score / store.target;
  game.score = Math.min(game.score + points, Math.round(store.target * SPARE)); // may go below zero
  const now = game.score / store.target;
  if (points < 0) $('.bar.target').classList.add('hit');
  if (before < 0.5 && now >= 0.5) fx.levelUp(game.player.pos, game.player.size);
  if (before < 0.8 && now >= 0.8 && now < 1) { say('ใกล้เต็มหลอดแล้ว! ใครจะแกล้ง ใครจะช่วย', 2.6); fx.levelUp(game.player.pos, game.player.size); sound('big'); }
}

/** Knocks points out of the player, unless shielded. Some fall on the ground and can be eaten again. */
function spill(lost) {
  if (game.timers.shield > 0) return;
  gain(-lost);
  rain(4, 'berry', 5);
}

function eatFood(f) {
  const p = game.player, { points } = FOODS[f.kind];
  game.food.splice(game.food.indexOf(f), 1);
  if (f.tag) dropTag(f.tag);
  swallow(p, f.obj);
  gain(points);
  sound('bite', f.kind);
  fx.spray(p.mouth(), { apple: ['#ff5a4a', '#fff0d0'], berry: ['#8a6cff', '#e0d4ff'], banana: ['#ffe14a', '#fff6c0'] }[f.kind] ?? ['#ffd84a', '#7af4ff', '#ffffff'], points >= 40 ? 14 : 5, 3 + p.size, 0.6 + p.size * 0.15);
  if (points >= 40) fx.burst(p.mouth(), p.size);
}

function eatMonster(m) {
  const p = game.player;
  game.monsters.splice(game.monsters.indexOf(m), 1);
  m.strip();
  swallow(p, m.obj);
  fx.run(0.23, () => {}, () => m.ch.dispose());
  fx.spray(p.mouth(), ['#ffd84a', '#ff7ad0', '#7af4ff', '#ffffff'], 16, 4 + p.size, 0.8 + p.size * 0.3);
  fx.burst(p.mouth(), p.size * 1.1);
  gain(Math.round(100 * m.size));
  sound('gulp');
}

function hurt(damage, from, slow = 0) {
  const p = game.player;
  if (!game.on || game.safe > 0) return;
  const away = new THREE.Vector3(p.pos.x - from.x, 0, p.pos.z - from.z);
  if (away.lengthSq() < 0.01) away.set(1, 0, 0);
  p.push.copy(away.normalize().multiplyScalar(15 + p.size * 3));
  game.safe = 1.1;
  if (game.timers.shield > 0) { fx.ring(p.pos, p.size * 2.5, '#7af4ff'); sound('crack'); return; }
  game.timers.slow = Math.max(game.timers.slow, slow);
  game.shake = Math.max(game.shake, 0.6);
  flash('#ff2a2a');
  fx.spray(p.mouth(), slow ? ['#c9f6ff', '#6fd3ee'] : ['#ff5a4a', '#ffd0c0'], 14, 6, 1 + p.size * 0.2);
  sound('hurt');
  spill(hitLoss(damage, store.target));
}

function biteBoss() {
  const { player: p, boss: b } = game;
  b.bites--;
  b.stun = 1.2;
  b.skill = Math.min(b.skill, 1.3); // it answers every bite
  p.ch.eat();
  sound('gulp');
  const away = new THREE.Vector3().subVectors(b.pos, p.pos).setY(0).normalize();
  b.push.copy(away).multiplyScalar(20);
  p.push.copy(away).multiplyScalar(-9);
  fx.burst(p.mouth(), p.size * 1.2);
  fx.spray(b.mouth(), b.kind === 'king' ? ['#c98bff', '#ffc62e'] : ['#6fdcff', '#ff9ae6'], 26, 9, 2.2);
  if (b.bites > 0) return;
  game.boss = null;
  b.strip();
  swallow(p, b.obj);
  fx.run(0.23, () => {}, () => b.ch.dispose());
  say(`ล้ม${b.info.label}แล้ว! +${b.info.points}`, 2.4);
  gain(b.info.points);
  rain(24, undefined, 11);
}

// ---------- minds ----------
function steer(m, dt) {
  m.think -= dt;
  m.tired -= dt;
  m.dash -= dt;
  if (m.think > 0) return;
  m.think = 0.25 + Math.random() * 0.15;
  const p = game.player, r = Math.hypot(m.pos.x, m.pos.z);
  if (canEat(p.size, m.size) && m.dist(p) - p.radius < 6 + m.size * 2) {
    m.dir.set(m.pos.x - p.pos.x, 0, m.pos.z - p.pos.z).normalize();
    // Slide along the edge instead of running into the wall.
    if (r > ARENA - 5) m.dir.add(new THREE.Vector3(-m.pos.x, 0, -m.pos.z).multiplyScalar(0.9 / r)).normalize();
    return;
  }
  if (m.info.damage && m.tired <= 0 && canEat(m.size, p.size)) {
    m.chasing += 0.3;
    if (m.chasing > 6) { m.chasing = 0; m.tired = 1.8; } // a breather, so it can be outrun
    if (m.info.dash && Math.random() < 0.12) m.dash = 0.7;
    m.dir.set(p.pos.x - m.pos.x, 0, p.pos.z - m.pos.z).normalize();
    return;
  }
  m.wander += rand(-0.7, 0.7);
  if (r > ARENA - 6) m.wander = Math.atan2(-m.pos.x, -m.pos.z);
  m.dir.set(Math.sin(m.wander), 0, Math.cos(m.wander)).multiplyScalar(0.55);
}

/** A falling rock whistles, then shakes the ground. */
const fall = () => { sound('fall'); return true; };
function impact(at, damage) {
  const p = game.player;
  sound('boom');
  game.shake = Math.max(game.shake, 0.7);
  if (Math.hypot(p.pos.x - at.x, p.pos.z - at.z) < 2.6 + p.radius * 0.5) hurt(damage, at);
}

function bossTurn(b, dt) {
  const p = game.player, d = b.dist(p);
  if ((b.left -= dt) <= 0) { leave(b); game.boss = null; say(`${b.info.label}ยอมแพ้กลับไปแล้ว`, 2); return; }
  b.stun -= dt;
  b.biteWait -= dt;
  b.skill -= dt;
  b.leap = Math.max(0, b.leap - dt);
  if (b.stun > 0 || b.leap > 0) b.dir.set(0, 0, 0);
  else b.dir.set(p.pos.x - b.pos.x, 0, p.pos.z - b.pos.z).normalize();
  b.move(dt, b.info.speed);
  if (b.drop > 0) {
    b.drop -= dt;
    b.pos.y = Math.max(0, b.drop / 0.8) ** 2 * 26;
    if (b.drop > 0) return;
    sound('boom');
    game.shake = 1.1;
    fx.shockwave(b.pos.clone(), 10, () => {});
    fx.spray(b.pos, ['#fff3d0', '#c9a0ff', '#a9d86a'], 40, 12, 2.4);
  }
  b.pos.y = b.leap > 0 ? Math.sin((b.leap / 0.8) * Math.PI) * 3.2 : 0;

  if (b.stun <= 0 && b.skill <= 0 && d < 20) {
    b.skill = 6;
    if (b.kind === 'king') {
      b.leap = 0.8;
      fx.warning(b.pos, 4, 0.8, () => {
        if (game.boss !== b) return;
        let hit = false;
        sound('boom');
        game.shake = 0.8;
        fx.shockwave(b.pos.clone(), 13, (r) => { if (!hit && ringHits(b.dist(p), r, p.radius)) { hit = true; hurt(18, b.pos); } });
      });
    } else if ((b.turn = !b.turn)) {
      const at = p.pos.clone().add(new THREE.Vector3(rand(-3, 3), 0, rand(-3, 3)));
      fx.warning(at, 3, 0.8, () => game.boss === b && fx.blackHole(at, 9, 4.5, (step) => {
        const pull = new THREE.Vector3().subVectors(at, p.pos).setY(0), far = pull.length();
        if (far > 9) return;
        if (game.timers.shield <= 0) p.pos.addScaledVector(pull.normalize(), (5.4 - far * 0.3) * step);
        if (far < 1.6) hurt(16, at);
      }));
    } else {
      for (let i = 0; i < 6; i++) {
        const lead = p.dir.clone().multiplyScalar(i ? 0 : 5);
        const at = p.pos.clone().add(lead).add(new THREE.Vector3(rand(-7, 7), 0, rand(-7, 7)).multiplyScalar(i ? 1 : 0));
        fx.run(0.05 + i * 0.22, () => {}, () => game.boss === b && fall(at) && fx.meteor(at, 2.6, () => impact(at, 18)));
      }
    }
  }
  if (d < (b.radius + p.radius) * 0.92 && b.pos.y < 0.5) {
    if (canEat(p.size, b.size)) { if (b.stun <= 0) biteBoss(); } else if (b.biteWait <= 0 && b.stun <= 0) {
      b.biteWait = 1.6;
      b.ch.eat();
      hurt(b.info.damage, b.pos);
    }
  }
}

// ---------- what viewers send ----------
const timed = (key, seconds, note = key) => (n) => { game.timers[key] = Math.min(60, game.timers[key] + seconds * n); sound(note); return n; };
const SHOUTS = { 'ป้าบ!': '#ff3d6a', 'ลื่นปรื๊ด!': '#ffb01f', 'กลับหัว!': '#a23aff', 'พรึ่บ!': '#3a2a7a', 'แข็งโป๊ก!': '#2a9be8', 'โฮกกก!': '#e0352a', 'ตู้มมม!': '#ff6a1f', 'แบนแต๊ดแต๋!': '#8a3aff', 'ดูดดด!': '#e0352a', 'เปรี้ยง!': '#2a8be8', 'กันได้หมด!': '#1fae7a', 'คูณสอง!': '#ff7a2a', 'อิ่มจุก!': '#1fae7a' };
/** A comic shout over someone's head. */
function yell(text, who = game.player) {
  const wide = 5.8 * (11 + game.player.shown * 5.2) / 16.2;
  // High enough to leave the action below it in view.
  fx.shout(text, new THREE.Vector3(who.pos.x, who.pos.y + who.shown * 2.4 + wide * 0.6, who.pos.z), wide, SHOUTS[text]);
}
/** The blow lands: everything stops for a blink, then shakes. */
function smack(text, shake = 1) {
  game.shake = Math.max(game.shake, shake);
  game.pause = 0.1;
  fx.burst(game.player.mouth(), game.player.size * 1.8);
  if (text) yell(text);
}
const ease = (a, b, x) => THREE.MathUtils.smoothstep(x, a, b);
/** Something falls from the sky, bounces once, then calls burst(position). */
function parcel(name, at, size, burst) {
  const o = props[name].clone();
  sound('fall');
  fx.warning(at, size * 0.8, 0.5);
  fx.prop(o, 1.05, (k) => {
    const t = k * 1.05, y = t < 0.5 ? (1 - (t / 0.5) ** 2) * 20 : Math.sin(Math.min(1, (t - 0.5) / 0.4) * Math.PI) * 1.6;
    if (t >= 0.5 && !o.userData.down) { o.userData.down = true; sound('bonk'); game.shake = Math.max(game.shake, 0.5); fx.ring(at, size * 1.8, '#fff3d0', 0.4); fx.spray(at, ['#fff3d0', '#a9d86a'], 12, 6, 1.5); }
    const q = Math.max(0, 1 - Math.abs(t - 0.53) / 0.09) + ease(0.9, 1.05, t) * -0.5; // squash on landing, swell before bursting
    o.position.set(at.x, y, at.z);
    o.rotation.y = 0.5 + t * 2.5;
    o.scale.set(size * (1 + 0.35 * q * (q > 0 ? 1 : -1)), size * (1 - 0.4 * q), size * (1 + 0.35 * q * (q > 0 ? 1 : -1)));
  }, () => { const from = at.clone().setY(size * 0.6); fx.burst(from, size * 1.3); fx.spray(from, ['#ffd84a', '#ff7ad0', '#7af4ff', '#ffffff'], 34, 9, 2); sound('big'); burst(from); });
}
const treats = (from, list) => { for (const kind of list) if (game.food.length < FOOD_MAX) toss(kind ?? pick(FOODS), from, from.clone().setY(0).add(new THREE.Vector3(rand(-1, 1), 0, rand(-1, 1)).setLength(rand(1.5, 6.5))).clampLength(0, ARENA - 2)); };

const summon = (kind) => (n, e) => {
  const at = around(9, 11), b = new Actor(kind, BOSSES[kind].size, at.x, at.z, `บอสของ ${e.user}`);
  game.boss = Object.assign(b, { bites: b.info.bites, left: b.info.stay, stun: 1.8, skill: 3.6, leap: 0, drop: 0.8 });
  b.pos.y = 26;
  fx.warning(at, b.size * 1.6, 0.8);
  splash('บอสบุก!', b.info.label, 1.8, 'bad');
  edge('siren', 2.6);
  sound('siren');
  sound('roar');
  return 1;
};
/** Each one carries out up to n of the same event and returns how many it did. The rest wait their turn. */
const ACTS = {
  /** A giant foot swings in from behind and boots the player across the field. */
  kick() {
    const p = game.player, s = p.size, a = rand(-0.5, 0.5), size = s * 0.9 + 1.3;
    const dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    if (p.pos.x > ARENA * 0.3 || (p.pos.x > -ARENA * 0.3 && Math.random() < 0.5)) dir.x *= -1; // never straight into the near wall
    const leg = new THREE.Group(), foot = props.foot.clone();
    foot.position.y = -2.1;
    leg.add(foot);
    leg.rotation.set(0, Math.atan2(dir.x, dir.z), 0, 'YXZ');
    sound('whoosh');
    let hit = false;
    fx.prop(leg, 1.3, (k) => {
      const t = k * 1.3;
      // Back, a short hold, then through.
      leg.rotation.x = 1.3 * ease(0, 0.34, t) - 2.3 * ease(0.44, 0.6, t);
      leg.scale.setScalar(Math.max(0.01, size * Math.min(1, t / 0.14) * (1 - ease(1, 1.3, t))));
      if (!hit) leg.position.copy(p.pos).addScaledVector(dir, -(s * 0.7 + size * 0.75)).setY(size * 2.1 + s * 0.15);
      if (hit || t < 0.52) return;
      hit = true;
      p.launch(dir, 34, 1.35, 4);
      p.dizzy = 3.2;
      smack('ป้าบ!');
      sound('bonk'); sound('kick');
      fx.spray(p.mouth(), ['#ffd84a', '#ffffff', '#ff7ad0'], 30, 11, 2);
      rain(3, 'berry', 5);
    });
    return 1;
  },
  slip(n) {
    const p = game.player;
    p.launch(new THREE.Vector3(Math.sin(p.heading), 0, Math.cos(p.heading)), 16, 0.7, -1);
    p.dizzy = 5 * n + 1;
    smack('ลื่นปรื๊ด!', 0.5);
    for (let i = 0; i < 5; i++) { // skins scattered about, only for show
      const at = around(2, 5.5 + p.size), o = props.peel.clone();
      o.rotation.y = rand(0, 6);
      fx.prop(o, 5, (k) => { o.position.set(at.x, Math.max(0, 9 - k * 90), at.z); o.scale.setScalar(Math.max(0.01, (0.9 + p.size * 0.2) * Math.min(1, (1 - k) * 8))); });
    }
    return timed('slip', 5)(n);
  },
  reverse(n) {
    fx.portal(game.player.pos, game.player.size * 4, '#ff9ae6', 1.4);
    smack('กลับหัว!', 0.5);
    return timed('reverse', 8)(n);
  },
  /** A bulb comes down, flickers and pops. Then it is dark. */
  dark(n) {
    const p = game.player, o = props.bulb.clone();
    sound('whoosh');
    fx.prop(o, 1.15, (k) => {
      const t = k * 1.15;
      o.position.set(p.pos.x, p.shown * 2.3 + (1 - ease(0, 0.35, t)) * 12, p.pos.z);
      o.scale.setScalar(p.shown * (1.5 + 0.5 * ease(0.9, 1.15, t)));
      o.rotation.z = Math.sin(t * 14) * 0.18;
      const off = t > 0.45 && Math.floor(t * 11) % 2 === 0;
      if (off !== !!o.userData.off) { o.userData.off = off; $('#dark').classList.toggle('on', off || game.timers.dark > 0); if (off) sound('crack'); }
    }, () => {
      fx.spray(o.position, ['#fff3a0', '#ffffff', '#ffb520'], 40, 9, 1.8);
      fx.burst(o.position, p.size * 1.6);
      sound('crack');
      smack('พรึ่บ!', 0.6);
      timed('dark', 8)(n);
    });
    return n;
  },
  /** A block of ice drops on the player and spikes shoot up around it. */
  freeze(n) {
    const p = game.player, o = props.icecube.clone(), at = p.pos.clone().setY(0);
    sound('fall');
    fx.prop(o, 0.4, (k) => { o.position.set(p.pos.x, (1 - k * k) * 18, p.pos.z); o.scale.setScalar(p.shown * 2.4); }, () => {
      timed('freeze', 3.5)(n);
      at.copy(p.pos).setY(0);
      sound('boom');
      smack('แข็งโป๊ก!');
      fx.spray(p.mouth(), ['#c9f6ff', '#ffffff', '#6fd3ee'], 44, 10, 2);
      fx.ring(at, p.size * 5, '#c9f6ff', 0.7);
      for (let i = 0; i < 9; i++) {
        const c = props.crystal_blue.clone(), a = (i * Math.PI * 2) / 9, r = p.shown * 1.9;
        c.position.set(at.x + Math.cos(a) * r, 0, at.z + Math.sin(a) * r);
        c.rotation.set(Math.sin(a) * 0.35, a, -Math.cos(a) * 0.35);
        let up = 0;
        fx.prop(c, 3.6 * n + 0.6, (k, dt) => { up = damp(up, game.timers.freeze > 0 ? 1 : 0, 16, dt); c.scale.setScalar(Math.max(0.01, up * p.shown * (0.75 + 0.3 * (i % 2)))); });
      }
    });
    return n;
  },
  monster(n, e) {
    const k = Math.min(n, MONSTER_MAX - game.monsters.length);
    for (let i = 0; i < k; i++) addMonster(pick(MONSTERS), game.player.size * rand(1.15, 1.35), 20, e.user);
    sound('roar');
    game.shake = Math.max(game.shake, 0.6);
    yell('โฮกกก!', game.monsters.at(-1));
    return k;
  },
  meteor() {
    const p = game.player;
    edge('siren', 3);
    sound('siren');
    for (let i = 0; i < 9; i++) fx.run(0.05 + i * 0.3, () => {}, () => { const at = i % 3 ? around(1, 8) : p.pos.clone().addScaledVector(p.dir, 5).setY(0); fall(); fx.meteor(at, 2.6, () => { if (!i) yell('ตู้มมม!'); impact(at, 14); }); });
    return 1;
  },
  /** A squeaky hammer flattens the player, who springs back smaller. */
  half(n) {
    const p = game.player, s = p.size, size = s * 1.5 + 1.2, side = p.pos.x > 0 ? 1 : -1, o = props.hammer.clone();
    sound('whoosh');
    let hit = false;
    fx.prop(o, 1.35, (k) => {
      const t = k * 1.35;
      o.rotation.z = side * (0.75 * ease(0, 0.4, t) - (0.75 + Math.PI / 2) * ease(0.5, 0.62, t) ** 2 + 0.9 * ease(1, 1.35, t));
      o.scale.setScalar(Math.max(0.01, size * Math.min(1, t / 0.14) * (1 - ease(1.1, 1.35, t))));
      if (!hit) o.position.set(p.pos.x - side * 1.33 * size, 0.62 * size + s * 0.28, p.pos.z);
      if (hit || t < 0.62) return;
      hit = true;
      p.flat = 1.15;
      p.dizzy = 3;
      flash('#8a3aff');
      smack('แบนแต๊ดแต๋!', 1.2);
      sound('bonk'); sound('squeak'); sound('shrink');
      fx.ring(p.pos, s * 5, '#fff3d0', 0.5);
      fx.spray(p.pos, ['#c98bff', '#ffffff', '#fff3d0'], 44, 11, 2.2);
    });
    return n;
  },
  king: summon('king'),
  galaxy: summon('galaxy'),
  /** A thief's hand comes down, takes the trophy off the player's head and is gone. */
  winDown(n) {
    addWins(-n); // counted at once, so a new round cannot cancel it
    const p = game.player, o = new THREE.Group(), cup = props.trophy.clone(), hand = props.hand.clone();
    o.add(cup, hand);
    let took = false;
    fx.prop(o, 1.9, (k) => {
      const t = k * 1.9, s = p.shown;
      o.position.set(p.pos.x, p.pos.y + s * 2.15 + ease(1, 1.8, t) ** 2 * 20, p.pos.z);
      o.scale.setScalar(s * 1.35);
      cup.scale.setScalar(Math.max(0.01, Math.min(1, t / 0.2)));
      hand.position.y = 0.55 + (1 - ease(0.15, 0.65, t)) * 9;
      o.rotation.z = took ? Math.sin(t * 26) * 0.14 : 0;
      if (took || t < 0.7) return;
      took = true;
      sound('loseWin');
      flash('#ff0040');
      smack('');
      splash(`WIN -${n}`, `${store.wins} / ${store.goal}`, 2, 'bad');
    });
    sound('whoosh');
    return n;
  },
  snack(n) {
    const k = Math.min(n, 4);
    for (let i = 0; i < k; i++) parcel('giftbox', around(2.5 + game.player.size, 4 + game.player.size), 1.6, (from) => treats(from, Array(8)));
    return k;
  },
  magnet(n) { smack('ดูดดด!', 0.3); return timed('magnet', 10, 'power')(n); },
  bolt(n) {
    const p = game.player;
    for (let i = 0; i < 4; i++) fx.run(0.02 + i * 0.13, () => {}, () => { fx.lightning(p.pos, 0.8 + p.size * 0.35); flash('#bff4ff'); });
    sound('zap');
    smack('เปรี้ยง!', 0.8);
    return timed('bolt', 8, 'power')(n);
  },
  shield(n) {
    for (const k of ['slip', 'reverse', 'dark', 'freeze', 'slow']) game.timers[k] = 0;
    fx.levelUp(game.player.pos, game.player.size);
    smack('กันได้หมด!', 0.3);
    return timed('shield', 12, 'power')(n);
  },
  double(n) {
    fx.levelUp(game.player.pos, game.player.size);
    fx.spray(game.player.mouth(), ['#ffcf2a', '#ff7a2a', '#ffffff'], 40, 9, 2);
    smack('คูณสอง!', 0.3);
    return timed('double', 15, 'power')(n);
  },
  feast(n, e) {
    parcel('burger', around(3 + game.player.size, 4 + game.player.size), 3.2 + game.player.size * 0.5, (from) => {
      treats(from, [...Array(24), ...Array(8).fill('goldfruit'), 'egg', 'egg', 'egg']);
      for (let i = 0; i < 4 && game.monsters.length < MONSTER_MAX; i++) addMonster('jelly', game.player.size * 0.6, 25, `ของ ${e.user}`);
      game.shake = 1;
      yell('อิ่มจุก!');
    });
    return 1;
  },
  winUp(n) {
    const p = game.player, o = props.trophy.clone();
    fx.prop(o, 3, (k) => { const t = k * 3; o.position.set(p.pos.x, p.pos.y + p.shown * 2.2 + (1 - ease(0, 0.6, t)) * 12, p.pos.z); o.rotation.y = t * 4; o.scale.setScalar(Math.max(0.01, p.shown * 1.7 * (1 - ease(2.7, 3, t)))); });
    fx.levelUp(p.pos, p.size);
    winBy(n, 'แถมให้!');
    return n;
  },
};
const READY = {
  monster: () => game.monsters.length < MONSTER_MAX, snack: () => game.food.length < FOOD_MAX - 20, feast: () => game.food.length < FOOD_MAX - 40,
  king: () => !game.boss, galaxy: () => !game.boss,
};

/** Gifts wait in a line so each one is seen landing. Repeats from one person join up. */
function enqueue(e) {
  const same = game.queue.find((q) => q.id === e.id && q.user === e.user && q.how === e.how);
  if (same) same.count += e.count;
  else game.queue.push(e);
}
function serve(dt) {
  if ((game.gap -= dt) > 0) return;
  const i = game.queue.findIndex((e) => READY[e.id]?.() ?? true);
  if (i < 0) return;
  const [e] = game.queue.splice(i, 1);
  announce(e);
  const done = ACTS[e.id](e.count, e);
  gain(pointsOf(eventById[e.id], store.target) * done);
  e.told = e.count -= done;
  if (e.count > 0) game.queue.push(e); // back of the line, so one big streak does not block everyone
  game.gap = Math.max(0.45, 1.7 - game.queue.length * 0.12); // long enough to enjoy each one, quicker when a crowd is waiting
}

/** Everything from TikTok arrives here: { kind, user, avatar, count, gift }. */
function receive(e) {
  if (e.kind === 'gift') {
    const id = eventForGift(e.gift, assigned, store.choices);
    if (!id) return;
    enqueue({ id, user: e.user, avatar: e.avatar, count: e.count, how: `ส่ง ${e.gift.name}`, image: e.gift.image });
    if (store.bingo) { if (markBingo(game.bingo, id, bingoIds())) game.bingoWins++; drawLegend(game.bingo); }
  } else if (e.kind === 'like') {
    // shortcut: only the newest 60 likers wait their turn, a bigger crowd than the field can show.
    const mine = game.likes.find((l) => l.user === e.user);
    if (mine) mine.count = Math.min(30, mine.count + e.count); else game.likes.push({ user: e.user, count: Math.min(30, e.count) });
    if (game.likes.length > 60) game.likes.shift();
  } else if (e.kind === 'follow') {
    enqueue({ id: 'snack', user: e.user, avatar: e.avatar, count: 1, how: 'กดติดตาม', image: eventPictures.follow });
  } else if (e.kind === 'share') enqueue({ id: 'magnet', user: e.user, avatar: e.avatar, count: 1, how: 'แชร์ไลฟ์', image: eventPictures.share });
}

// ---------- wins ----------
function addWins(n) { set('wins', store.wins + n); }
function winBy(n, note) {
  const before = store.wins;
  addWins(n);
  const all = before < store.goal && store.wins >= store.goal;
  splash(all ? `ครบ ${store.goal} WIN!` : `WIN +${n}`, all ? 'สำเร็จแล้ว ขอบคุณทุกคน!' : `${note} ${store.wins}/${store.goal}`, all ? 9 : 2.6, 'good');
  sound('win');
  const party = (k) => { const at = around(0, 7).setY(2 + k); fx.spray(at, ['#ffd84a', '#ff7ad0', '#7af4ff', '#8bea62'], 30, 10, 2); };
  for (let i = 0; i < (all ? 24 : 6); i++) fx.run(0.05 + i * 0.33, () => {}, () => { party(i % 3); if (all && i % 5 === 4) sound('win'); });
}
function countdown(dt) {
  const what = tickRound(game.round, game.score >= store.target, dt, store.cancel);
  const { left } = game.round;
  if (what === 'start' || what === 'tick') {
    const c = $('#count');
    c.hidden = false;
    c.textContent = Math.ceil(left);
    c.classList.remove('pop'); void c.offsetWidth; c.classList.add('pop');
    sound('tick');
  }
  if (what === 'start') setTense(true);
  if (what === 'cancel' || what === 'win') { $('#count').hidden = true; setTense(false); }
  if (what === 'cancel') { sound('cancel'); splash('หลุดเป้า!', 'แต้มตก ต้องกินใหม่ให้เต็ม', 1.8, 'bad'); }
  if (what === 'win') { reset(); winBy(1, 'รอดแล้ว!'); } else if (game.bingoWins > 0) { game.bingoWins--; winBy(1, 'บิงโกครบ!'); }
}

// ---------- input ----------
const keys = new Set();
const MOVES = { KeyW: [0, -1], ArrowUp: [0, -1], KeyS: [0, 1], ArrowDown: [0, 1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0] };
addEventListener('keydown', (e) => { if (MOVES[e.code] && game.on && !e.target.closest?.('input, select')) { if (!e.repeat) struggle(); keys.add(e.code); e.preventDefault(); } });
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
const stick = { id: null, x: 0, y: 0, dx: 0, dy: 0 };
const view = $('#view');
view.addEventListener('pointerdown', (e) => {
  if (!game.on || stick.id !== null) return;
  struggle();
  view.setPointerCapture(e.pointerId);
  Object.assign(stick, { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0 });
  $('#stick').hidden = false;
  $('#stick').style.cssText = `left:${e.clientX}px;top:${e.clientY}px`;
  $('#stick i').style.transform = '';
});
view.addEventListener('pointermove', (e) => {
  if (e.pointerId !== stick.id) return;
  const x = e.clientX - stick.x, y = e.clientY - stick.y, l = Math.max(50, Math.hypot(x, y));
  stick.dx = x / l; stick.dy = y / l;
  $('#stick i').style.transform = `translate(${stick.dx * 50}px,${stick.dy * 50}px)`;
});
function dropStick(e) { if (!e || e.pointerId === stick.id) { stick.id = null; stick.dx = stick.dy = 0; $('#stick').hidden = true; } }
for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) view.addEventListener(n, dropStick);

/** Mashing keys or tapping breaks the ice sooner. */
function struggle() {
  if (game.timers?.freeze > 0) { game.timers.freeze -= 0.15; sound('crack'); fx.spray(game.player.mouth(), ['#c9f6ff', '#ffffff'], 4, 4, 1); }
}
let auto = { x: 0, z: 0, goal: null }, autoWait = 0;
/** The player walks by itself until a key or a finger steers. */
function wish(out, dt) {
  out.set(stick.dx, 0, stick.dy);
  if (out.length() < 0.15) out.set(0, 0, 0);
  for (const k of keys) { out.x += MOVES[k][0]; out.z += MOVES[k][1]; }
  if ((autoWait -= dt) <= 0) { autoWait = 0.12; auto = autopilot(game.player, game.food, game.monsters, game.boss, ARENA, auto); }
  if (stick.id === null && !keys.size) out.set(auto.x, 0, auto.z);
  if (out.lengthSq() > 1) out.normalize();
  if (game.timers.reverse > 0) out.negate();
  if (game.timers.freeze > 0 || game.player.helpless) out.set(0, 0, 0);
  return out;
}

// ---------- a frame of play ----------
const want = new THREE.Vector3();
let pageWait = PAGE_SECONDS;
function play(dt) {
  const p = game.player, t = game.timers;
  game.time += dt;
  game.safe -= dt;
  const frozen = t.freeze > 0;
  for (const k in t) t[k] = Math.max(0, t[k] - dt);
  if (frozen && !t.freeze) { sound('crack'); game.shake = Math.max(game.shake, 0.5); fx.spray(p.mouth(), ['#c9f6ff', '#ffffff', '#6fd3ee'], 50, 9, 2.4); }

  wish(want, dt);
  if (t.slip > 0) { p.dir.lerp(want, 1 - Math.exp(-1.3 * dt)); p.spin = Math.max(p.spin, 0.5); p.heading += dt * 14; } else p.dir.copy(want);
  p.mass = massOf(sizeFor(game.score, store.target));
  p.move(dt, (6.4 + p.size * 0.9) * (t.bolt > 0 ? 1.55 : 1) * (t.slow > 0 ? 0.6 : 1));
  p.obj.visible = (game.safe <= 0 || Math.floor(game.safe * 12) % 2 === 0);
  if (t.bolt > 0 && p.dir.lengthSq() > 0.1) fx.spray(p.pos, ['#7af4ff', '#fff6a0', '#ffffff'], 3, 3, 1.5);
  if (t.slip > 0) fx.spray(p.pos, ['#ffe14a', '#fff6c0'], 1, 3, 1);

  for (const m of [...game.monsters]) {
    if ((m.left -= dt) <= 0) { game.monsters.splice(game.monsters.indexOf(m), 1); leave(m); continue; }
    steer(m, dt);
    m.biteWait -= dt;
    m.move(dt, (m.info.speed + m.size * 0.7) * (m.dash > 0 ? 1.9 : 1));
    for (const o of game.monsters) { // keep bodies apart
      const d = m.dist(o), touch = (m.radius + o.radius) * 0.9;
      if (o !== m && d < touch && d > 0.01) { m.pos.x += ((m.pos.x - o.pos.x) / d) * (touch - d) * 0.5; m.pos.z += ((m.pos.z - o.pos.z) / d) * (touch - d) * 0.5; }
    }
    const d = m.dist(p);
    if (d >= (m.radius + p.radius) * 0.95) continue;
    if (canEat(p.size, m.size)) { eatMonster(m); continue; }
    if (canEat(m.size, p.size) && m.info.damage && m.biteWait <= 0) {
      m.biteWait = m.tired = 1.5;
      m.ch.eat();
      hurt(m.info.damage, m.pos, m.info.slow);
    }
    const n = new THREE.Vector3().subVectors(m.pos, p.pos).setY(0).normalize();
    m.pos.addScaledVector(n, (m.radius + p.radius) * 0.95 - d);
  }
  if (game.boss) bossTurn(game.boss, dt);

  const grown = 1 + (p.size - 1) * 0.22;
  for (const f of [...game.food]) {
    if (f.tag) { fitTag(f.tag, 3.4); f.tag.position.set(f.pos.x, f.pos.y + 0.7 * grown, f.pos.z); }
    if (f.fly) { // still in the air: cannot be eaten yet
      f.pos.addScaledVector(f.fly, dt);
      f.fly.y -= 22 * dt;
      f.obj.rotation.y += dt * 9;
      f.obj.scale.setScalar(grown);
      if (f.pos.y > 0.2) continue;
      f.fly = null;
    }
    f.pos.y = f.pos.y > 0.3 ? f.pos.y - 14 * dt : 0.1 + 0.1 * Math.sin(game.time * 3 + f.bob);
    f.obj.rotation.y += dt;
    f.obj.scale.setScalar(grown * (FOODS[f.kind].points >= 40 ? 1.25 : 0.95));
    if (f.pos.y > 1.5) continue;
    let d = p.dist(f);
    if (t.magnet > 0 && d < 9 + p.size) {
      const step = Math.min(d, 15 * dt);
      f.pos.x += ((p.pos.x - f.pos.x) / d) * step;
      f.pos.z += ((p.pos.z - f.pos.z) / d) * step;
      d -= step;
    }
    if (d < p.radius + 0.5 * grown) eatFood(f);
  }
  while (game.food.length < FOOD_COUNT) addFood();

  carry(dt);
  bubble.visible = t.shield > 0 && (t.shield > 2 || Math.floor(t.shield * 6) % 2 === 0);
  bubble.position.set(p.pos.x, p.pos.y + p.shown * 1.05, p.pos.z);
  bubble.scale.setScalar(p.shown * 1.45);
  ice.visible = t.freeze > 0;
  ice.position.copy(bubble.position);
  ice.scale.setScalar(p.shown * 2.3);

  serve(dt);
  serveLikes(dt);
  countdown(dt);
  if ((pageWait -= dt) <= 0) { pageWait = PAGE_SECONDS; turnPage(game.bingo); }
}
/** What is working on the player right now floats around them until it wears off. */
const carried = {};
const OVERHEAD = { reverse: 'swap', magnet: 'magnet', bolt: 'bolt', double: 'times2' };
let pulse = 0;
function carry(dt) {
  const p = game.player, s = p.shown, t = game.timers, now = game.time;
  const put = (key, prop, on, x, y, z, size) => {
    let o = carried[key];
    if (!o) { if (!on) return null; o = carried[key] = props[prop].clone(); o.scale.setScalar(0.01); scene.add(o); }
    o.scale.setScalar(damp(o.scale.x, on ? size : 0, 10, dt));
    o.visible = o.scale.x > 0.02;
    o.position.set(p.pos.x + x, p.pos.y + y, p.pos.z + z);
    return o;
  };
  const above = Object.keys(OVERHEAD).filter((k) => t[k] > 0);
  for (const k in OVERHEAD) {
    const i = above.indexOf(k), a = now * 1.6 + (i * Math.PI * 2) / above.length, r = above.length > 1 ? s * 0.95 : 0;
    const o = put(k, OVERHEAD[k], i >= 0, Math.cos(a) * r, s * 2.35 + Math.sin(now * 4 + i) * s * 0.12, Math.sin(a) * r, s * 0.95);
    if (o) o.rotation.y = k === 'double' ? Math.sin(now * 3) * 0.5 : now * 3;
  }
  for (let i = 0; i < 3; i++) {
    const a = now * 2.4 + (i * Math.PI * 2) / 3, o = put(`shield${i}`, 'shield', t.shield > 0, Math.sin(a) * s * 1.7, s * 0.55, Math.cos(a) * s * 1.7, s * 0.75);
    if (o) o.rotation.y = a;
  }
  for (let i = 0; i < 4; i++) {
    const a = now * 5 + (i * Math.PI) / 2, o = put(`star${i}`, 'goldstar', p.dizzy > 0 && !p.roll, Math.sin(a) * s * 0.85, s * (p.flat > 0 ? 0.7 : 1.95), Math.cos(a) * s * 0.85, s * 0.42);
    if (o) o.rotation.y = a * 1.5;
  }
  const skin = put('peel', 'peel', t.slip > 0, 0, 0, 0, s * 1.5);
  if (skin) skin.rotation.y = now * 10;
  if (t.magnet > 0 && (pulse -= dt) <= 0) { pulse = 0.4; fx.ring(p.pos, -(9 + p.size), '#ff6a6a', 0.7); }
}
const glass = (color, emissive, opacity) => new THREE.MeshPhysicalMaterial({ color, transparent: true, opacity, roughness: 0.05, emissive, emissiveIntensity: 0.5, depthWrite: false });
const bubble = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 18), glass('#7ae6ff', '#2a9fd8', 0.28));
const ice = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), glass('#c9f4ff', '#5ab8e8', 0.5));
bubble.visible = ice.visible = false;
scene.add(bubble, ice);

// ---------- screen ----------
/** Shows an element for a while, replaying its entrance each time. */
const hideAt = {};
function show(q, seconds) {
  const el = $(q);
  el.hidden = false;
  el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop');
  clearTimeout(hideAt[q]);
  hideAt[q] = setTimeout(() => { el.hidden = true; }, seconds * 1000);
  return el;
}
function say(text, seconds) { show('#banner', seconds).textContent = text; }
function flash(color) { show('#flash', 0.4).style.background = color; }
function splash(title, small, seconds, mood) {
  const el = show('#splash', seconds);
  el.className = `pop ${mood}`;
  el.querySelector('strong').textContent = title;
  el.querySelector('span').textContent = small;
}

/** The gift itself rains over the screen, more of it for a longer streak. */
function shower(url, count) {
  const box = $('#shower');
  for (let i = 0, n = Math.min(26, 9 + count, 60 - box.childElementCount); i < n; i++) {
    const el = picture(url);
    el.style.cssText = `left:${rand(-2, 96)}%;width:${rand(5, 11)}vmin;animation-delay:${rand(0, 0.7)}s;animation-duration:${rand(1.3, 2.3)}s;--turn:${rand(-400, 400)}deg`;
    el.onanimationend = () => el.remove();
    box.append(el);
  }
}
/** Colours the rim of the screen for a while. */
function edge(mood, seconds) { show('#edge', seconds).className = mood; }

let last = { key: '', total: 0, at: 0 };
function announce(e) {
  const info = eventById[e.id], key = `${e.user}|${e.id}|${e.how}`, now = performance.now();
  // Only what has not been announced yet adds to the streak shown.
  const fresh = e.count - (e.told ?? 0);
  if (key === last.key && now - last.at < 5000) last.total += Math.max(0, fresh);
  else last = { key, total: e.count };
  last.at = now;
  const el = show('#alert', 4.2);
  el.className = `pop ${info.side}`;
  const photo = e.image || eventPictures.gift;
  el.querySelector('.tiles').style.backgroundImage = `url(${JSON.stringify(photo)})`;
  el.querySelector('.gift').replaceChildren(picture(photo));
  el.querySelector('.face').replaceChildren(...(e.avatar ? [picture(e.avatar, eventPictures.follow)] : []));
  const name = el.querySelector('strong'), letters = e.user.replace(/\p{M}/gu, '').length;
  name.textContent = e.user;
  name.style.setProperty('--size', `${THREE.MathUtils.clamp(19 / letters, 1.25, 2.1)}em`); // long names shrink before they are cut
  el.querySelector('.sent').textContent = `${e.how}${last.total > 1 ? ` x${last.total}` : ''}`;
  el.querySelector('.does').replaceChildren(picture(eventPictures[e.id]), `${info.label} `, Object.assign(document.createElement('b'), { textContent: effectText(info, store.target) }));
  shower(photo, last.total);
  sound(info.side);
}

function bar(q, value, text) {
  const el = $(q);
  el.classList.remove('hit');
  el.setAttribute('aria-valuenow', Math.round(value));
  el.setAttribute('aria-valuetext', text);
  el.querySelector('i').style.width = `${value}%`;
  el.querySelector('span').textContent = text;
}

function drawHud() {
  const part = (game.score / store.target) * 100;
  bar('.target', Math.min(100, Math.abs(part)), `${game.score.toLocaleString('en')} / ${store.target.toLocaleString('en')}`);
  $('.bar.target').classList.toggle('below', part < 0);
  $('.target').classList.toggle('near', game.score >= store.target * 0.8);
  $('#wins strong').textContent = store.wins;
  $('#wins .of').textContent = ` / ${store.goal}`;
  $('#dark').classList.toggle('on', game.timers.dark > 0);
  $('#frost').classList.toggle('on', game.timers.freeze > 0);
  $('#powers').innerHTML = Object.entries(game.timers).filter(([, t]) => t > 0)
    .map(([k, t]) => `<div><img src="${eventPictures[k]}" alt=""><b>${Math.ceil(t)}</b></div>`).join('');
  $('#boss').hidden = !game.boss;
  if (game.boss) {
    const b = game.boss;
    $('#boss strong').textContent = b.info.label;
    $('#boss .pips').innerHTML = Array.from({ length: b.info.bites }, (_, i) => `<i class="${i < b.bites ? 'on' : ''}"></i>`).join('');
    $('#boss small').textContent = canEat(game.player.size, b.size) ? 'ตัวใหญ่พอแล้ว เข้าไปกัดเลย!' : `หนีให้รอดอีก ${Math.ceil(b.left)} วิ หรือกินให้ตัวใหญ่กว่า`;
  }
}

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);

const look = new THREE.Vector3(), eye = new THREE.Vector3();
function aim(dt) {
  const p = game.player, s = p.shown;
  if (!game.on) { // close-up for the title and result screens
    const tall = camera.aspect < 1;
    eye.set(p.pos.x + 1.2 * s, 2.6 * s, p.pos.z + (tall ? 10 : 7.5) * s);
    look.lerp(new THREE.Vector3(p.pos.x, (tall ? -0.4 : -0.35) * s, p.pos.z), 1 - Math.exp(-5 * dt));
  } else {
    const far = (11 + s * 5.2) * (camera.aspect < 1 ? 1.7 : 1);
    eye.set(p.pos.x, far * 0.86, p.pos.z + far * 0.72);
    look.lerp(new THREE.Vector3(p.pos.x, s * 0.8, p.pos.z), 1 - Math.exp(-9 * dt));
  }
  camera.position.lerp(eye, 1 - Math.exp(-6 * dt));
  game.shake = Math.max(0, game.shake - dt * 2.5);
  const jolt = game.shake ** 2 * (0.5 + s * 0.35);
  camera.position.x += rand(-jolt, jolt);
  camera.position.y += rand(-jolt, jolt);
  camera.lookAt(look);
  sun.target.position.copy(p.pos);
  sun.position.set(p.pos.x - 14, 34, p.pos.z + 16);
  const reach = 16 + s * 7;
  if (Math.abs(sun.shadow.camera.right - reach) > 2) {
    Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, far: 110 });
    sun.shadow.camera.updateProjectionMatrix();
  }
}

// ---------- rounds ----------
/** A fresh field. Wins, settings and gifts still waiting in line are kept. */
function reset() {
  fx.clear();
  for (const a of [game.player, game.boss, ...game.monsters]) a?.remove();
  for (const f of game.food) { scene.remove(f.obj); if (f.tag) dropTag(f.tag); }
  Object.assign(game, { monsters: [], food: [], boss: null, time: 0, score: 0, safe: 1.5, round: { left: null }, timers: { shield: 0, bolt: 0, magnet: 0, double: 0, slip: 0, reverse: 0, dark: 0, freeze: 0, slow: 0 } });
  game.player = new Actor('slime', 1, 0, 0);
  game.player.heading = 0.15;
  bubble.visible = ice.visible = false;
  for (let i = 0; i < FOOD_COUNT; i++) addFood();
}

/** Keeps a tablet's screen on during play. The browser lets go of it, and pauses sound, whenever another app is in front. */
function stayAwake() { if (game.on && !document.hidden) { wake(); navigator.wakeLock?.request('screen').catch(() => {}); } }
document.addEventListener('visibilitychange', stayAwake);
addEventListener('pointerup', () => { if (game.on) wake(); });

function start() {
  game.on = true;
  stayAwake();
  $('#panel').hidden = true;
  $('#hud').hidden = false;
  drawHud();
}
$('#play').addEventListener('click', () => { $('#settings').hidden = true; start(); });

/** Pictures for the screen, taken from the game's own models. */
function makeIcons() {
  const s = new THREE.Scene(), c = new THREE.PerspectiveCamera(30, 1, 0.1, 20), SIZE = 176, EDGE = 7;
  s.environment = scene.environment;
  s.add(new THREE.DirectionalLight('#fff', 2).translateZ(4).translateY(3));
  c.position.set(0, 0.55, 3);
  c.lookAt(0, 0, 0);
  renderer.setSize(SIZE, SIZE, false);
  renderer.setClearColor('#000', 0);
  const canvas = () => Object.assign(document.createElement('canvas'), { width: SIZE, height: SIZE });
  const tint = (from, color, alpha, how) => { const o = canvas(), g = o.getContext('2d'); g.drawImage(from, 0, 0, SIZE, SIZE); g.globalCompositeOperation = how; g.globalAlpha = alpha; g.fillStyle = color; g.fillRect(0, 0, SIZE, SIZE); return o; };
  /** Fits a model in the frame and cuts it out like a sticker with a white edge. */
  const shoot = (o, turn = -0.4, shade = 0, tilt = 0) => {
    const g = new THREE.Group().add(o), box = new THREE.Box3();
    g.rotation.set(tilt, turn, 0);
    box.setFromObject(g);
    const size = box.getSize(new THREE.Vector3()), k = 1.34 / Math.max(size.x, size.y);
    g.position.copy(box.getCenter(new THREE.Vector3())).multiplyScalar(-k);
    g.scale.setScalar(k);
    s.add(g); renderer.render(s, c); s.remove(g);
    const art = tint(renderer.domElement, '#0a1030', shade, 'source-atop'), white = tint(art, '#ffffff', 1, 'source-in'), out = canvas(), d = out.getContext('2d');
    for (let a = 0; a < 6.28; a += 0.3) d.drawImage(white, Math.cos(a) * EDGE, Math.sin(a) * EDGE);
    d.drawImage(art, 0, 0);
    return out;
  };
  const from = (k, ...how) => shoot(props[k].clone(), ...how), url = (o) => o.toDataURL();
  const cast = (k) => { const body = new Character(k), out = shoot(body.root); body.dispose(); return url(out); };
  heartPicture = from('heart', 0);
  const thief = new THREE.Group().add(props.trophy.clone(), props.hand.clone().translateY(0.9));
  Object.assign(eventPictures, {
    kick: url(from('foot', -0.9)), slip: url(from('peel', 0.2, 0, 0.55)), reverse: url(from('swap', 0)), monster: cast('spiky'), dark: url(from('bulb', 0, 0.62)), freeze: url(from('icecube', 0.5)),
    meteor: url(from('comet', 0)), half: url(from('hammer', 0.3)), king: cast('king'), winDown: url(shoot(thief)), galaxy: cast('galaxy'),
    snack: url(from('apple')), magnet: url(from('magnet')), bolt: url(from('bolt')), shield: url(from('shield')), double: url(from('times2', 0)), feast: url(from('burger')), winUp: url(from('trophy', -0.15)),
    apple: url(from('apple')), like: url(heartPicture), follow: url(from('follow', 0)), share: url(from('share', 0)), gift: url(from('giftbox', 0.5)), slow: url(from('snowflake', 0)), crown: url(from('crown', 0.2)),
  });
  $('#wins img').src = eventPictures.crown;
}

/** Draws one of everything behind the loading screen, so nothing stutters the first time a viewer sends it. */
function rehearse() {
  const at = game.player.pos;
  const cast = [...Object.keys(MONSTERS), ...Object.keys(BOSSES)].map((k) => new Actor(k, 1, 0, 0, 'ก'));
  bubble.visible = ice.visible = true;
  fx.blackHole(at, 3, 9, () => {}); fx.meteor(at, 2, () => {}); fx.levelUp(at, 1); fx.burst(at, 1); fx.shockwave(at, 3, () => {}); fx.explode(at, 2); fx.lightning(at, 1); fx.portal(at, 2, '#ffffff');
  for (const text in SHOUTS) fx.shout(text, at, 1, SHOUTS[text]);
  for (const k in props) fx.prop(props[k].clone(), 1, () => {});
  fx.update(0.1);
  renderer.render(scene, camera);
  for (const a of cast) a.remove();
  // Removed but not disposed: a living material keeps its compiled shader.
  for (const j of fx.jobs.splice(0)) if (j.object) scene.remove(j.object);
  bubble.visible = ice.visible = false;
}

let hudWait = 0;
/** Advances everything by dt seconds. Also used by automated play tests. */
function step(dt) {
  if (game.pause > 0) { game.pause -= dt; dt *= 0.06; }
  if (game.on) play(dt);
  else game.player.move(dt, 0);
  fx.update(dt);
  aim(dt);
  if (game.on && (hudWait -= dt) <= 0) { hudWait = 0.12; drawHud(); }
}

try {
  [props] = await Promise.all([loadProps(), loadCharacters(['slime', ...Object.keys(MONSTERS), ...Object.keys(BOSSES)]), ...['700 60px Mitr', '500 54px Mitr'].map((f) => document.fonts.load(f, 'กA').catch(() => {}))]);
  for (const k in props) props[k].position.set(0, 0, 0);
  makeIcons();
  buildWorld(scene, props);
  resize();
  reset();
  step(1);
  rehearse();
  const volume = () => setVolume(store.sfx / 100, store.music / 100);
  volume();
  setupSettings({
    receive,
    changed: () => { volume(); drawHud(); drawLegend(game.bingo); },
    test(id) {
      if (!game.on) start();
      enqueue({ id, user: 'ทดสอบ', count: 1, how: `ส่ง ${assigned[id]?.name ?? 'ของขวัญ'}`, image: assigned[id]?.image });
      if (innerWidth < 760) $('#settings').hidden = true;
    },
  });
  $('#play').textContent = 'เริ่มเล่น';
  $('#play').disabled = false;
  const timer = new THREE.Timer();
  renderer.setAnimationLoop((now) => {
    timer.update(now);
    // Slow frames are caught up in small steps, so the countdown keeps real time.
    for (let left = Math.min(timer.getDelta(), 0.5); left > 0; left -= 0.05) step(Math.min(left, 0.05));
    renderer.render(scene, camera);
  });
  window.growOrDie = { game, step, fx, renderer, scene, camera, receive, store };
} catch (e) {
  console.error(e);
  $('#play').textContent = 'โหลดเกมไม่สำเร็จ';
  $('#keys').textContent = 'ต้องเปิดผ่านเซิร์ฟเวอร์ ดับเบิลคลิกไฟล์ play.bat แล้วลองใหม่';
}
