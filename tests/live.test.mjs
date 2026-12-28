import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BINGO, EVENTS, assignGifts, effectText, eventForGift, markBingo } from '../src/events.js';
import { Streaks, flatten, followFromBrowser, plain } from '../src/tiktok.js';
import { follow } from '../live.mjs';
import { UserOfflineError } from 'tiktok-live-connector';

const G = (id, name, coins) => ({ id, name, coins });
const room = [G('1', 'Rose', 1), G('2', 'TikTok', 1), G('3', 'Finger Heart', 5), G('4', 'Perfume', 20), G('5', 'Doughnut', 30), G('6', 'Galaxy', 1000), G('7', 'Something 95', 95)];

test('gifts match by name first, then by price, and never serve two events', () => {
  const a = assignGifts(room);
  assert.equal(a.snack.name, 'Rose'); assert.equal(a.kick.name, 'TikTok'); assert.equal(a.galaxy.name, 'Galaxy');
  assert.equal(a.freeze.name, 'Something 95');
  const ids = Object.values(a).map((g) => g.id);
  assert.equal(new Set(ids).size, ids.length);
});
test('the streamer choice wins and off means off', () => {
  const a = assignGifts(room, { half: '1', kick: 'off' });
  assert.equal(a.half.name, 'Rose');
  assert.equal(a.kick, undefined);
  assert.notEqual(eventForGift(room[1], a, { half: '1', kick: 'off' }), 'kick');
});
test('every gift does something, known room list or not', () => {
  assert.equal(eventForGift(room[0], assignGifts(room)), 'snack');
  assert.equal(eventForGift(room[0], {}), 'snack'); // by name before the list has arrived
  assert.equal(eventForGift(G('x', 'New', 3), assignGifts(room)), 'kick');
  assert.equal(eventForGift(G('x', 'New', 120), assignGifts(room)), 'meteor');
  assert.ok(eventForGift(G('x', 'New', 0), {}));
  assert.equal(eventForGift(room[0], {}, Object.fromEntries(EVENTS.map((e) => [e.id, 'off']))), null);
});

const rose = (n, end = 0, over = {}) => ({ giftId: '1', groupId: '9', repeatCount: n, repeatEnd: end, user: { id: 'u', nickname: 'Nat' }, gift: { id: '1', name: 'Rose', diamondCount: 1, combo: true, type: 1 }, ...over });
test('a streak of five roses counts exactly five', () => {
  const s = new Streaks();
  const sum = [rose(1), rose(2), rose(2), rose(4), rose(5), rose(5, 1), rose(5, 1)].reduce((n, d) => n + s.added(d), 0);
  assert.equal(sum, 5);
  assert.equal(s.added(rose(1)), 1, 'a new streak after the end starts over');
  assert.equal(s.added(rose(3, 1, { groupId: '10' })), 3, 'only the final message seen');
});
test('a single gift counts once even if the message is repeated', () => {
  const s = new Streaks(), one = (msgId) => rose(1, 1, { gift: { name: 'Galaxy', diamondCount: 1000, combo: false, type: 2 }, common: { msgId } });
  assert.deepEqual([s.added(one('a')), s.added(one('a')), s.added(one('b'))], [1, 0, 1]);
});
test('messages become flat events, with gift details from either place', () => {
  const a = flatten('gift', rose(2), new Streaks());
  assert.deepEqual([a.kind, a.user, a.count, a.gift.name, a.gift.coins], ['gift', 'Nat', 2, 'Rose', 1]);
  const b = flatten('gift', rose(1, 0, { gift: undefined, extendedGiftInfo: { id: 1, name: 'Rose', diamond_count: 1, image: { url_list: ['https://x/y.png'] } } }), new Streaks());
  assert.deepEqual([b.gift.name, b.gift.coins, b.gift.image], ['Rose', 1, 'https://x/y.png']);
  assert.equal(flatten('like', { count: 15, user: {} }, null).count, 15);
  assert.equal(flatten('follow', {}, null).user, 'ผู้ชม');
});
test('the link reports offline, passes gifts on, and stops cleanly', async () => {
  const make = (fail) => () => ({ on(k, f) { this[k] = f; }, async connect() { if (fail) throw new UserOfflineError('x'); this.gift(rose(3)); }, async disconnect() { this.closed = true; }, availableGifts: [{ id: 1, name: 'Rose', diamond_count: 1 }] });
  const run = async (fail) => { const got = []; const stop = follow('a', (e) => got.push(e), make(fail)); await new Promise((r) => setTimeout(r, 20)); stop(); return got; };
  assert.deepEqual((await run(true)).map((e) => e.state), ['connecting', 'offline']);
  const ok = await run(false);
  assert.deepEqual(ok.map((e) => e.kind), ['status', 'gift', 'gifts', 'status']);
  assert.equal(ok[1].count, 3); assert.equal(ok[2].list[0].coins, 1); assert.equal(ok[3].state, 'live');
});

test('the saved TikTok gift list has every gift the events ask for, at the right price', () => {
  const list = JSON.parse(readFileSync(new URL('../src/gifts.json', import.meta.url)));
  const a = assignGifts(list);
  for (const e of EVENTS) { assert.equal(a[e.id].name, e.gift); assert.equal(a[e.id].coins, e.coins, e.gift); assert.match(a[e.id].image, /^https:/); }
});
test('the screen shows the points an event is worth', () => {
  assert.equal(effectText({ share: -0.04 }, 3000), '-120');
  assert.equal(effectText({ share: 0.3 }, 3000), '+900');
  assert.equal(effectText({ note: 'x2' }, 3000), 'x2');
});
test('bingo pays once when all nine are in, then starts over', () => {
  const card = new Set();
  assert.ok(!markBingo(card, 'winUp', BINGO));
  BINGO.slice(1).forEach((id) => assert.ok(!markBingo(card, id, BINGO)));
  assert.ok(!markBingo(card, BINGO[1], BINGO), 'a repeat does not fill the last box');
  assert.ok(markBingo(card, BINGO[0], BINGO));
  assert.equal(card.size, 0);
});
test('the browser link reads gifts, likes and follows, and stops on a bad key', () => {
  const got = [], made = [];
  class Fake { constructor(url) { this.url = new URL(url); made.push(this); } close() { this.shut = true; } readyState = 1; }
  const stop = followFromBrowser('me', 'k&y', (e) => got.push(e), Fake), w = made[0], say = (...messages) => w.onmessage({ data: JSON.stringify({ messages }) });
  assert.equal(w.url.searchParams.get('uniqueId'), 'me'); assert.equal(w.url.searchParams.get('apiKey'), 'k&y');
  const user = { userId: '7', uniqueId: 'nat', nickname: 'Nat' }; // field names of schema v2
  const gift = (repeatCount, repeatEnd) => ({ type: 'WebcastGiftMessage', data: { giftId: 5655, groupId: '1', repeatCount, repeatEnd, user, giftDetails: { id: '5655', giftName: 'Rose', diamondCount: 1, giftType: 1, giftImage: { url: ['https://x/r.webp'] } } } });
  say({ type: 'workerInfo', data: {} });
  assert.equal(got.length, 1, 'a greeting is not a live room yet');
  say({ type: 'roomInfo', data: {} });
  say(gift(1, 0), gift(3, 0), gift(3, 1));
  say({ type: 'WebcastLikeMessage', data: { likeCount: 12, user } }, { type: 'WebcastSocialMessage', data: { user, action: '1', common: { displayText: { displayType: 'pm_main_follow_message_viewer_2' } } } }, { type: 'WebcastSocialMessage', data: { user, action: '3', common: { displayText: { displayType: 'pm_mt_guidance_share', piecesList: [{ userValue: { user: { followInfo: {} } } }] } } } }, { type: 'WebcastChatMessage', data: {} });
  assert.deepEqual(got.map((e) => e.state ?? `${e.kind}${e.count}`), ['connecting', 'live', 'gift1', 'gift2', 'like12', 'follow1', 'share1']);
  assert.deepEqual(got[2].gift, { id: '5655', name: 'Rose', coins: 1, image: 'https://x/r.webp' });
  w.onclose({ code: 4401 });
  assert.equal(got.at(-1).state, 'error'); assert.equal(made.length, 1);
  stop.again();
  assert.equal(made.length, 1, 'an open link gets a moment to prove it is alive');
  w.readyState = 3;
  stop.again();
  assert.ok(w.shut); assert.equal(made.length, 2);
  made[1].onmessage({ data: JSON.stringify({ messages: [gift(3, 1)] }) });
  assert.equal(got.filter((e) => e.kind === 'gift').length, 2, 'a gift seen before the break is not counted again');
  stop(); stop.again();
  assert.ok(made[1].shut); assert.equal(made.length, 2);
});

test('the game contains no emoji, and viewers\' names lose theirs', () => {
  const emoji = /[\p{Extended_Pictographic}\p{Regional_Indicator}\ufe0f]/u;
  const files = ['index.html', 'README.md', 'server.mjs', 'live.mjs', ...['main', 'settings', 'events', 'effects', 'sound', 'tiktok', 'logic', 'world', 'assets', 'cloud'].map((n) => `src/${n}.js`), 'src/style.css', 'src/gifts.json'];
  for (const f of files) assert.doesNotMatch(readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'), emoji, f);
  assert.equal(plain('\u{1F338} Nat\u2764\ufe0f 99 \u{1F1F9}\u{1F1ED}'), 'Nat 99');
  const like = (user) => flatten('like', { likeCount: 1, user }, new Streaks()).user;
  assert.equal(like({ nickname: '\u{1F525}\u{1F525}', uniqueId: 'fire' }), 'fire');
});
