import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../src/logic.js';

test('size and mass are inverse, starting at size 1', () => {
  assert.equal(L.sizeOf(10), 1);
  assert.ok(Math.abs(L.sizeOf(L.massOf(3.7)) - 3.7) < 1e-9);
});
test('only a clearly bigger body can eat, never both ways', () => {
  assert.ok(L.canEat(1.1, 1));
  assert.ok(!L.canEat(1.05, 1));
  for (let a = 0.3; a < 5; a += 0.13) for (let b = 0.3; b < 5; b += 0.17) assert.ok(!(L.canEat(a, b) && L.canEat(b, a)));
});
test('the body follows the bar and stops at the cushion', () => {
  assert.equal(L.sizeFor(0, 300), 1);
  assert.ok(L.sizeFor(200, 300) > L.sizeFor(100, 300));
  assert.ok(L.sizeFor(-60, 300) < 1);
  assert.ok(L.sizeFor(-1e9, 300) > 0.4, 'never vanishes, however far below zero');
  assert.equal(L.sizeFor(1e9, 300), L.sizeFor(300 * L.SPARE, 300));
  for (const b of Object.values(L.BOSSES)) assert.ok(L.canEat(L.sizeFor(300, 300), b.size), 'a full bar can beat every boss');
});
test('five full seconds at the target give one win', () => {
  const r = { left: null }, seen = [];
  assert.equal(L.tickRound(r, false, 0.1, true), null);
  let t = 0, what;
  while ((what = L.tickRound(r, true, 0.1, true)) !== 'win') { if (what) seen.push(what); t += 0.1; assert.ok(t < 9); }
  assert.deepEqual(seen, ['start', 'tick', 'tick', 'tick', 'tick']); // 5 4 3 2 1
  assert.ok(Math.abs(t - 5) < 0.11, `took ${t}`);
  assert.equal(r.left, null);
});
test('falling under the target stops the countdown, and it starts over from five', () => {
  const r = { left: null };
  L.tickRound(r, true, 0.1, true);
  for (let i = 0; i < 40; i++) L.tickRound(r, true, 0.1, true);
  assert.equal(L.tickRound(r, false, 0.1, true), 'cancel');
  assert.equal(L.tickRound(r, true, 0.1, true), 'start');
  assert.equal(r.left, 5);
  assert.notEqual(L.tickRound(r, false, 0.1, false), 'cancel'); // the setting is off
});
test('pick covers the whole table, edges included', () => {
  assert.equal(L.pick(L.FOODS, 0), 'apple');
  assert.equal(L.pick(L.FOODS, 0.99999), 'egg');
  assert.equal(L.pick(L.FOODS, 1), 'egg');
});
test('shock ring hurts at its edge only', () => {
  assert.ok(L.ringHits(5, 5, 0.75));
  assert.ok(!L.ringHits(5, 2, 0.75));
  assert.ok(!L.ringHits(5, 8, 0.75));
});

const at = (x, z, size = 1, kind = 'apple') => ({ kind, pos: { x, y: 0, z }, size, radius: 0.75 * size });
const go = (food, monsters = [], boss = null, me = at(0, 0), last) => L.autopilot(me, food, monsters, boss, 40, last);
test('walks to food and to monsters small enough to eat', () => {
  assert.ok(go([at(5, 0)]).x > 0.95);
  const prey = at(0, -6, 0.6);
  assert.equal(go([at(5, 0)], [prey]).goal, prey);
  assert.deepEqual(go([]), { x: 0, z: 0, goal: null });
  assert.equal(go([{ ...at(5, 0), fly: {} }]).goal, null, 'food in the air is left alone');
});
test('runs from monsters it cannot eat, equal ones too, and from bosses at any size', () => {
  for (const size of [1, 1.3]) assert.ok(go([at(4, 0)], [at(3, 0, size)]).x < 0, `monster of size ${size}`);
  assert.ok(go([at(-9, 0)], [], at(-5, 0, 2.2), at(0, 0, 3.4)).x > 0);
  const between = go([], [at(3, 0, 1.3), at(-3, 0, 1.3)]);
  assert.ok(Math.abs(between.z) > 0.8, 'slips out between two');
});
test('does not run into the wall', () => {
  const d = go([], [at(34, 0, 1.3)], null, at(39, 0));
  assert.ok(39 + d.x * 2 < 40.5 && Math.abs(d.z) > 0.5, JSON.stringify(d));
});
test('keeps its goal when another is about as good', () => {
  const a = at(5, 0), b = at(-4.8, 0);
  assert.equal(go([a, b]).goal, b);
  assert.equal(go([a, b], [], null, at(0, 0), { x: 0, z: 0, goal: a }).goal, a);
});
