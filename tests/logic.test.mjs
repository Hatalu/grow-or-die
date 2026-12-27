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
