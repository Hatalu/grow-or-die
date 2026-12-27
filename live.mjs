// Keeps a TikTok LIVE room connected and passes its events on.
import { TikTokLiveConnection, SignatureRateLimitError, UserOfflineError } from 'tiktok-live-connector';
import { Streaks, flatGift, flatten } from './src/tiktok.js';

function explain(e) {
  if (e instanceof UserOfflineError) return ['offline', 'บัญชีนี้ยังไม่ได้ไลฟ์ รอเชื่อมให้อัตโนมัติ', 30];
  if (e instanceof SignatureRateLimitError) return ['error', 'เชื่อมต่อถี่เกินไป ระบบให้พักก่อน', Math.min(600, Math.max(60, Number(e.retryAfter) / 1000 || 60))];
  return ['error', `เชื่อมไม่ได้ ตรวจชื่อผู้ใช้และอินเทอร์เน็ต (${String(e?.message ?? e).slice(0, 120)})`, 30];
}

/** Keeps one room connected until the returned stop() is called. */
export function follow(user, send, make = (u) => new TikTokLiveConnection(u, { processInitialData: false, enableExtendedGiftInfo: true, apiKey: process.env.EULER_API_KEY || undefined })) {
  let stopped = false, conn, timer;
  const streaks = new Streaks(); // outlives reconnects, so nothing is counted twice
  const again = (seconds) => { clearTimeout(timer); if (!stopped) timer = setTimeout(open, seconds * 1000); };
  async function open() {
    if (stopped) return;
    send({ kind: 'status', state: 'connecting', text: 'กำลังเชื่อมต่อ…' });
    let mine;
    try {
      mine = conn = make(user);
      mine.on('error', (e) => console.error('[tiktok]', e?.info ?? e?.message ?? e));
      for (const kind of ['gift', 'like', 'follow', 'share']) {
        mine.on(kind, (d) => { const e = !stopped && flatten(kind, d, streaks); if (e) send(e); });
      }
      mine.on('disconnected', () => { if (!stopped && mine === conn && live) { live = false; send({ kind: 'status', state: 'error', text: 'หลุดจากไลฟ์ กำลังเชื่อมใหม่' }); again(5); } });
      let live = false;
      await mine.connect();
      live = true;
      if (stopped) { mine.disconnect().catch(() => {}); return; }
      send({ kind: 'gifts', list: (Array.isArray(mine.availableGifts) ? mine.availableGifts : []).map(flatGift).filter((g) => g.name && g.coins > 0) });
      send({ kind: 'status', state: 'live', text: `เชื่อมกับ @${user} แล้ว` });
    } catch (e) {
      if (stopped) return;
      const [state, text, wait] = explain(e);
      send({ kind: 'status', state, text });
      again(wait);
    }
  }
  open();
  return () => { stopped = true; clearTimeout(timer); conn?.disconnect?.()?.catch?.(() => {}); };
}
