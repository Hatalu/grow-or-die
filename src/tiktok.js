// Turns raw TikTok LIVE messages into the few flat events the game understands.
// Used by the Node bridge (live.mjs) and by the browser, which get the same messages with different field names.

const image = (m) => (m?.urlList ?? m?.url_list ?? m?.url ?? m?.mUrls ?? []).find((u) => /^https:\/\//.test(u)) ?? '';
/** The game shows no emoji, so names lose theirs. A name made only of emoji falls back to the account name. */
export const plain = (s) => String(s ?? '').replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\u200d\ufe0f\u20e3]/gu, '').replace(/\s+/g, ' ').trim();
const person = (u) => ({ user: (plain(u?.nickname) || u?.displayId || u?.uniqueId || 'ผู้ชม').slice(0, 40), avatar: image(u?.avatarThumb ?? u?.profilePicture) });
export const flatGift = (g) => ({ id: String(g.id), name: plain(g.name ?? g.giftName), coins: Number(g.diamondCount ?? g.diamond_count ?? 0), image: image(g.image ?? g.giftImage ?? g.icon) });

/** TikTok repeats a streak with a growing total. Reports only what is new, so five roses count as five. */
export class Streaks {
  seen = new Map();
  added(d) {
    const total = Math.max(1, Number(d.repeatCount) || 1), end = !!d.repeatEnd;
    const g = d.gift ?? d.giftDetails ?? d.extendedGiftInfo;
    const single = g && !(g.combo || Number(g.type ?? g.giftType) === 1);
    if (single) return this.swap(`msg|${d.common?.msgId || Math.random()}`, { n: total }) ? 0 : total;
    const key = `${d.user?.id ?? d.user?.userId}|${d.giftId}|${d.groupId}`;
    let before = this.seen.get(key);
    if (before?.end && !end) before = null; // the last streak was over, this is a new one
    this.swap(key, { n: Math.max(before?.n ?? 0, total), end });
    return Math.max(0, total - (before?.n ?? 0));
  }

  swap(key, value) {
    const old = this.seen.get(key);
    this.seen.delete(key);
    this.seen.set(key, value);
    if (this.seen.size > 2000) this.seen.delete(this.seen.keys().next().value);
    return old;
  }
}

export function flatten(kind, d, streaks) {
  const who = person(d.user);
  if (kind !== 'gift') return { kind, ...who, count: kind === 'like' ? Math.max(1, Number(d.count ?? d.likeCount) || 1) : 1 };
  const count = streaks.added(d);
  if (!count) return null;
  const all = [d.gift, d.giftDetails, d.extendedGiftInfo].filter(Boolean).map(flatGift);
  const first = (k) => all.map((g) => g[k]).find(Boolean);
  return { kind, ...who, count, gift: { id: String(d.giftId), name: first('name') ?? 'ของขวัญ', coins: first('coins') ?? 1, image: first('image') ?? '' } };
}

const kindOf = ({ type, data }) => {
  if (type === 'WebcastGiftMessage') return 'gift';
  if (type === 'WebcastLikeMessage') return 'like';
  if (type !== 'WebcastSocialMessage') return null;
  // Only the type: the text around it carries the whole user, who has "follow" fields of their own.
  const about = String(data?.common?.displayText?.displayType ?? ''), action = String(data?.action);
  return about.includes('follow') || action === '1' ? 'follow' : about.includes('share') || action === '3' ? 'share' : null;
};

// Close codes from eulerstream.com/docs/api/websockets: text, seconds until the next try (0 gives up).
const CLOSED = {
  4400: ['error', 'ชื่อผู้ใช้ไม่ถูกต้อง', 0], 4401: ['error', 'คีย์ Euler Stream ไม่ถูกต้อง', 0], 4403: ['error', 'คีย์นี้ไม่มีสิทธิ์ดูไลฟ์นี้', 0],
  4404: ['offline', 'ยังไม่พบไลฟ์ของบัญชีนี้ รอเชื่อมให้อัตโนมัติ', 30], 4005: ['offline', 'ไลฟ์จบแล้ว รอเชื่อมให้อัตโนมัติ', 30], 4429: ['error', 'เชื่อมต่อถี่เกินไป ระบบให้พักก่อน', 120],
};
/** Connects straight from the browser through Euler Stream, for pages with no bridge. Returns stop(), and stop.again() for when the page has been in the background. */
export function followFromBrowser(user, key, send, Socket = WebSocket) {
  let socket, timer, stopped = false;
  const streaks = new Streaks(); // outlives reconnects, so nothing is counted twice
  function open() {
    send({ kind: 'status', state: 'connecting', text: 'กำลังเชื่อมต่อ…' });
    let live = false;
    socket = new Socket(`wss://ws.eulerstream.com?${new URLSearchParams({ uniqueId: user, apiKey: key, schemaVersion: 'v2' })}`);
    socket.onmessage = ({ data }) => {
      let frame;
      try { frame = JSON.parse(data); } catch { send({ kind: 'status', state: 'error', text: 'อ่านข้อมูลจาก Euler Stream ไม่ได้' }); return; }
      clearTimeout(timer);
      // The service greets first and only then looks for the room, so wait for something from the room itself.
      if (!live && (frame.messages ?? [frame]).some((m) => /^(roomInfo|tiktok\.connect|Webcast)/.test(m.type))) { live = true; send({ kind: 'status', state: 'live', text: `เชื่อมกับ @${user} แล้ว` }); }
      for (const m of frame.messages ?? [frame]) {
        const kind = kindOf(m), e = kind && flatten(kind, m.data, streaks);
        if (e) send(e);
      }
    };
    socket.onclose = ({ code }) => {
      if (stopped) return;
      const [state, text, wait] = CLOSED[code] ?? ['error', `หลุดจากไลฟ์ กำลังเชื่อมใหม่ (${code})`, 10];
      send({ kind: 'status', state, text });
      if (wait) timer = setTimeout(open, wait * 1000);
    };
  }
  const drop = () => { clearTimeout(timer); socket.onclose = socket.onmessage = null; socket.close(); };
  open();
  return Object.assign(() => { stopped = true; drop(); }, {
    /** A live room is never quiet for long, so a link that stays silent is dead even if it looks open. */
    again() {
      if (stopped) return;
      const renew = () => { drop(); open(); };
      if (socket.readyState > 1) renew(); else { clearTimeout(timer); timer = setTimeout(renew, 8000); }
    },
  });
}
