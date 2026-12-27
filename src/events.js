// What each gift does. Pure data and rules, shared by the game, the settings page and the tests.
// coins: the price the event is balanced for. gift: the TikTok gift that triggers it unless the streamer picks another.
// share: points given or taken at once, as a part of the target. note: shown instead when it is not about points.
export const EVENTS = [
  { id: 'kick', icon: '🦶', side: 'prank', coins: 1, label: 'ดีดกระเด็น', gift: 'TikTok', share: -0.01 },
  { id: 'slip', icon: '🍌', side: 'prank', coins: 5, label: 'ลื่นหมุนติ้ว', gift: 'Finger Heart', share: -0.02 },
  { id: 'reverse', icon: '🔄', side: 'prank', coins: 10, label: 'บังคับกลับทิศ', gift: 'Friendship Necklace', share: -0.025 },
  { id: 'monster', icon: '👾', side: 'prank', coins: 20, label: 'ส่งมอนไล่งับ', gift: 'Perfume', share: -0.03 },
  { id: 'dark', icon: '🌑', side: 'prank', coins: 30, label: 'ปิดไฟ', gift: 'Doughnut', share: -0.04 },
  { id: 'freeze', icon: '🧊', side: 'prank', coins: 99, label: 'แช่แข็ง', gift: 'Paper Crane', share: -0.06 },
  { id: 'meteor', icon: '☄️', side: 'prank', coins: 100, label: 'ฝนอุกกาบาต', gift: 'Confetti', share: -0.07 },
  { id: 'half', icon: '🤏', side: 'prank', coins: 199, label: 'ตัวหด', gift: 'Sunglasses', share: -0.15 },
  { id: 'king', icon: '👑', side: 'prank', coins: 299, label: 'ราชาสไลม์บุก', gift: 'Corgi', share: -0.2 },
  { id: 'winDown', icon: '💔', side: 'prank', coins: 500, label: 'ขโมย 1 Win', gift: 'Money Gun', note: '-1 WIN' },
  { id: 'galaxy', icon: '🌌', side: 'prank', coins: 1000, label: 'บอสกาแล็กซี่', gift: 'Galaxy', share: -0.5 },
  { id: 'snack', icon: '🍎', side: 'help', coins: 1, label: 'โปรยอาหาร', gift: 'Rose', share: 0.02 },
  { id: 'magnet', icon: '🧲', side: 'help', coins: 10, label: 'แม่เหล็กดูด', gift: 'Rosa', share: 0.03 },
  { id: 'bolt', icon: '⚡', side: 'help', coins: 20, label: 'วิ่งสายฟ้า', gift: 'Headphones', share: 0.04 },
  { id: 'shield', icon: '🛡️', side: 'help', coins: 30, label: 'โล่+ล้างแกล้ง', gift: 'Bouquet Flower', share: 0.05 },
  { id: 'double', icon: '✖️', side: 'help', coins: 99, label: 'คะแนน x2', gift: 'Hat and Mustache', note: 'x2' },
  { id: 'feast', icon: '🍱', side: 'help', coins: 199, label: 'บุฟเฟ่ต์ยักษ์', gift: 'Lots of Bread', share: 0.3 },
  { id: 'winUp', icon: '🏆', side: 'help', coins: 1500, label: 'แถม 1 Win', gift: 'Chasing the Dream', note: '+1 WIN' },
];
export const pointsOf = (e, target) => Math.round((e.share ?? 0) * target);
export const effectText = (e, target) => e.note ?? `${e.share > 0 ? '+' : ''}${pointsOf(e, target)}`;

/** Sending all nine of these gives the streamer a win. */
export const BINGO = ['snack', 'slip', 'reverse', 'monster', 'dark', 'freeze', 'meteor', 'half', 'king'];
/** Marks a gift on the card (a Set). Returns true when the card is full, and clears it. */
export function markBingo(card, id, ids) {
  if (!ids.includes(id)) return false;
  card.add(id);
  if (!ids.every((i) => card.has(i))) return false;
  card.clear();
  return true;
}
export const eventById = Object.fromEntries(EVENTS.map((e) => [e.id, e]));

const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Chooses one real gift per event. choices: { eventId: gift id | 'off' } set by the streamer.
 * Everything else is matched automatically: the usual gift by name first, then the closest price.
 */
export function assignGifts(gifts, choices = {}) {
  const out = {}, used = new Set();
  const take = (e, g) => { if (g) { out[e.id] = g; used.add(g.id); } };
  const open = EVENTS.filter((e) => choices[e.id] !== 'off');
  for (const e of open) if (choices[e.id]) take(e, gifts.find((g) => g.id === choices[e.id]));
  for (const e of open) if (!out[e.id]) take(e, gifts.find((g) => !used.has(g.id) && same(e.gift, g.name)));
  for (const e of open) {
    if (out[e.id]) continue;
    const off = (g) => Math.abs(Math.log(Math.max(1, g.coins) / e.coins));
    const best = gifts.filter((g) => !used.has(g.id)).sort((a, b) => off(a) - off(b))[0];
    if (best && off(best) < 0.7) take(e, best); // within about double or half the price
  }
  return out;
}

/** Every gift does something: its own event, or the dearest event it can pay for (pranks win ties). */
export function eventForGift(gift, assigned, choices = {}) {
  for (const id in assigned) if (assigned[id].id === gift.id) return id;
  const open = EVENTS.filter((e) => choices[e.id] !== 'off');
  const named = open.find((e) => !assigned[e.id] && same(e.gift, gift.name));
  if (named) return named.id;
  return open.filter((e) => e.coins <= Math.max(1, gift.coins)).sort((a, b) => b.coins - a.coins || (a.side === 'prank' ? -1 : 1))[0]?.id ?? null;
}
