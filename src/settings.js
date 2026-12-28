// Saved settings, the settings page, the gift list on screen and the link to TikTok LIVE.
import { BINGO, EVENTS, assignGifts, effectText } from './events.js';
import { followFromBrowser } from './tiktok.js';
import { syncSettings } from './cloud.js';

const $ = (q) => document.querySelector(q);
const KEY = 'growOrDie';
const whole = (lo, hi) => (v) => { const n = Math.round(Number(v)); return v !== '' && Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : null; };
const FIELDS = {
  goal: [10, whole(1, 999)], wins: [0, whole(-999, 999)], target: [3000, whole(100, 1000000)],
  sfx: [70, whole(0, 100)], music: [35, whole(0, 100)], cancel: [true, (v) => !!v], bingo: [true, (v) => !!v],
  key: ['', (v) => String(v).trim().slice(0, 400)],
  user: ['', (v) => String(v).trim().replace(/^.*@/, '').replace(/[/?].*$/, '').slice(0, 30)],
};
export const store = { ...Object.fromEntries(Object.entries(FIELDS).map(([k, [d]]) => [k, d])), live: false, choices: {}, gifts: [], version: 2, token: '', at: {} };
try {
  const old = JSON.parse(localStorage.getItem(KEY)) ?? {};
  if (!old.version && old.target) old.target *= 10; // food used to be worth a tenth
  for (const k in FIELDS) store[k] = (old[k] === undefined ? null : FIELDS[k][1](old[k])) ?? store[k];
  store.live = !!old.live;
  for (const k of ['choices', 'gifts', 'token', 'at']) if (old[k]) store[k] = old[k];
} catch { /* damaged save: keep the defaults */ }

// Until a live room sends its own list, use one taken from a real room, so the pictures match TikTok.
if (!store.gifts.length) store.gifts = await fetch(new URL('gifts.json', import.meta.url)).then((r) => r.json()).catch(() => []);

export const save = () => localStorage.setItem(KEY, JSON.stringify(store));

// The private link carries the token after the #, which browsers never send to a server. It is hidden at once, in case the screen is live.
const invited = /^#sync=([\w-]+)$/.exec(location.hash)?.[1];
addEventListener('hashchange', () => location.reload()); // the link was opened in a tab that already has the game
if (invited) { history.replaceState(null, '', location.pathname); if (invited !== store.token) Object.assign(store, { token: invited, at: {} }); save(); }

let synced = '', syncing = Promise.resolve(), syncWait, redraw = () => {};
/** Shares this device's settings with the others, and takes theirs. The TikTok connection itself stays with the device. */
function sync() {
  let news = false;
  return syncing = syncing.then(async () => {
    const { token } = store;
    if (!token) { synced = ''; return; }
    try {
      const picked = store.gifts.filter((g) => Object.values(store.choices).includes(g.id));
      const mine = { values: { ...Object.fromEntries(Object.keys(FIELDS).map((k) => [k, store[k]])), choices: { map: store.choices, gifts: picked } } };
      // Something filled in before sharing began counts for more than a default, and for less than any later change.
      mine.at = Object.fromEntries(Object.keys(mine.values).map((k) => [k, store.at[k] ?? Number(k === 'choices' ? !!Object.keys(store.choices).length : store[k] !== FIELDS[k][0])]));
      const { values, at } = await syncSettings(token, mine);
      if (token !== store.token) return;
      for (const k in at) {
        if ((store.at[k] ?? 0) >= at[k]) continue; // the same, or changed here while waiting for GitHub
        store.at[k] = at[k];
        news = true;
        if (k === 'choices') {
          store.choices = values.choices.map;
          store.gifts.push(...values.choices.gifts.filter((g) => !store.gifts.some((o) => o.id === g.id)));
        } else if (FIELDS[k]) store[k] = FIELDS[k][1](values[k]) ?? store[k];
      }
      save();
      synced = 'ok';
    } catch (e) { console.warn(e); synced = e.status === 401 ? 'denied' : 'failed'; if (synced === 'denied' && token === store.token) { store.token = ''; save(); } }
  }).then(() => redraw(news));
}
function touched(key) { store.at[key] = Date.now(); save(); if (store.token) { clearTimeout(syncWait); syncWait = setTimeout(sync, 1500); } }
if (store.token) await Promise.race([sync(), new Promise((r) => setTimeout(r, 5000))]); // a slow network must not hold up the game
export let assigned = assignGifts(store.gifts, store.choices);

/** Writes a value and shows it in every input bound to it. */
export function set(key, value) {
  const v = FIELDS[key][1](value);
  if (v !== null && v !== store[key]) { store[key] = v; touched(key); }
  for (const el of document.querySelectorAll(`[data-set="${key}"]`)) if (el !== document.activeElement || !['text', 'password'].includes(el.type)) { if (el.type === 'checkbox') el.checked = store[key]; else el.value = store[key]; }
}

const make = (tag, props = {}, ...kids) => { const el = Object.assign(document.createElement(tag), props); el.append(...kids); return el; };
/** A picture that turns into `spare` (a wrapped present unless given) when there is none or it fails to load. */
export function picture(url, spare = eventPictures.gift) {
  return make('img', { alt: '', referrerPolicy: 'no-referrer', onerror() { this.onerror = null; this.src = spare; }, src: url || spare });
}

/** Pictures of what each event does, drawn from the game's own models by main.js. */
export const eventPictures = {};
const PAGE = 7, PAGE_SECONDS = 6;
let page = 0;
/** The bingo card and "this gift does that", a few rows at a time. */
export function drawLegend(card = new Set()) {
  const row = (side, from, to, text, label) => make('li', { className: side, ariaLabel: label }, from, make('i'), to, make('strong', { textContent: text }));
  const on = EVENTS.filter((e) => assigned[e.id]);
  const rows = on.map((e) => row(e.side, picture(assigned[e.id].image), picture(eventPictures[e.id]), effectText(e, store.target), `${assigned[e.id].name}: ${e.label}`));
  // Three pranks, then one help, so every page shows both.
  const pranks = rows.filter((r) => r.className === 'prank'), helps = rows.filter((r) => r.className === 'help');
  helps.push(...[['like', 'apple', 'กดใจ'], ['follow', 'snack', 'ติดตาม'], ['share', 'magnet', 'แชร์']].map(([from, id, text]) => row('help', picture(eventPictures[from]), picture(eventPictures[id]), text, text)));
  const mixed = [];
  const share = pranks.length / Math.max(1, helps.length);
  while (pranks.length || helps.length) mixed.push(...((pranks.length / Math.max(1, helps.length) >= share && pranks.length) || !helps.length ? pranks : helps).splice(0, 1));
  const pages = Math.max(1, Math.ceil(mixed.length / PAGE));
  page %= pages;
  $('#gifts ul').replaceChildren(...mixed.slice(page * PAGE, (page + 1) * PAGE));
  const ids = bingoIds();
  $('#bingo').hidden = !store.bingo || !ids.length;
  $('#bingo div').replaceChildren(...ids.map((id) => make('span', { className: card.has(id) ? 'got' : '', title: assigned[id].name }, picture(assigned[id].image))));
}
export const bingoIds = () => BINGO.filter((id) => assigned[id]);
export function turnPage(card) { page++; drawLegend(card); }
export { PAGE_SECONDS };

function drawChoices(test) {
  const sorted = [...store.gifts].sort((a, b) => a.coins - b.coins), option = (g) => new Option(`${g.name} ${g.coins} เหรียญ`, g.id);
  $('#choices').replaceChildren(...EVENTS.map((e) => {
    const auto = assigned[e.id];
    const select = make('select', { ariaLabel: `ของขวัญของ ${e.label}` },
      new Option(`อัตโนมัติ: ${auto ? `${auto.name} ${auto.coins} เหรียญ` : `ประมาณ ${e.coins} เหรียญ`}`, ''), new Option('ปิด', 'off'),
      ...sorted.filter((g) => g.id === store.choices[e.id]).map(option));
    // A room offers almost 900 gifts, so each list is filled only when it is opened.
    select.addEventListener('focus', () => { const was = select.value; select.replaceChildren(select.options[0], select.options[1], ...sorted.map(option)); select.value = was; }, { once: true });
    select.value = store.choices[e.id] ?? '';
    select.onchange = () => { if (select.value) store.choices[e.id] = select.value; else delete store.choices[e.id]; touched('choices'); refresh(test); };
    return make('li', { className: e.side }, picture(eventPictures[e.id]), make('span', { textContent: e.label }), select, make('button', { type: 'button', textContent: 'ลอง', onclick: () => test(e.id) }));
  }));
}

function refresh(test) {
  assigned = assignGifts(store.gifts, store.choices);
  save();
  drawLegend();
  drawChoices(test);
}

let stop = () => {};
const local = ['localhost', '127.0.0.1'].includes(location.hostname); // server.mjs is there to bridge
function status(state, text) {
  for (const el of document.querySelectorAll('.status:not(#synced)')) { el.dataset.state = state; el.textContent = text; }
  $('#connect').textContent = store.live ? 'ตัดการเชื่อมต่อ' : 'เชื่อมต่อ';
}
function connect(receive, test) {
  stop();
  stop = () => {};
  if (!store.live) { status('off', 'ยังไม่ได้เชื่อม TikTok'); return; }
  const got = (e) => {
    if (e.kind === 'status') status(e.state, e.text);
    else if (e.kind === 'gifts') { if (e.list.length) { store.gifts = e.list; refresh(test); } } else receive(e);
  };
  if (!local) { stop = followFromBrowser(store.user, store.key, got); return; }
  status('connecting', 'กำลังเชื่อมต่อ…');
  const source = new EventSource(`/live?user=${encodeURIComponent(store.user)}`);
  stop = () => source.close();
  source.onmessage = ({ data }) => got(JSON.parse(data));
  source.onerror = () => {
    if (source.readyState === EventSource.CLOSED) { store.live = false; save(); status('error', 'ชื่อผู้ใช้ไม่ถูกต้อง ใช้ชื่อหลัง @ เท่านั้น'); } else status('error', 'ตัวเชื่อมหยุดทำงาน เปิด play.bat ค้างไว้');
  };
}

/** receive(event) gets every gift, like, follow and share. test(id) plays one event. */
export function setupSettings({ receive, test, changed }) {
  for (const el of document.querySelectorAll('[data-set]')) {
    el.addEventListener(el.type === 'range' ? 'input' : 'change', () => { set(el.dataset.set, el.type === 'checkbox' ? el.checked : el.value); el.value = store[el.dataset.set]; changed(); });
  }
  for (const k in FIELDS) set(k, store[k]);
  for (const el of document.querySelectorAll('.web-only')) el.hidden = local;
  // Tablets cut the connection while another app is in front, often without telling the page.
  let left = 0;
  document.addEventListener('visibilitychange', () => { if (document.hidden) left = Date.now(); else if (Date.now() - left > 3000) stop.again?.(); });
  const drawer = $('#settings');
  for (const b of document.querySelectorAll('.open-settings')) b.onclick = () => { drawer.hidden = !drawer.hidden; if (!drawer.hidden) $('#close').focus(); };
  $('#close').onclick = () => { drawer.hidden = true; };
  drawer.addEventListener('keydown', (e) => { if (e.key === 'Escape') drawer.hidden = true; });
  $('#link').onsubmit = (e) => {
    e.preventDefault();
    if (!store.live) { set('user', $('#user').value); set('key', $('#key').value); }
    const missing = !store.user ? 'ใส่ชื่อผู้ใช้ TikTok ก่อน' : !local && !store.key ? 'ใส่คีย์ Euler Stream ก่อน' : '';
    store.live = !store.live && !missing;
    save();
    connect(receive, test);
    if (missing) status('error', missing);
  };
  const say = { '': 'ยังไม่ได้เปิดใช้', ok: 'ทุกเครื่องใช้ตั้งค่าเดียวกันแล้ว', denied: 'GitHub ไม่รับโทเค็นนี้ สร้างใหม่แล้ววางอีกครั้ง', failed: 'ติดต่อ GitHub ไม่ได้ ตอนนี้ใช้ตั้งค่าในเครื่องนี้ไปก่อน' };
  const drawSync = () => {
    $('#synced').textContent = say[synced];
    $('#synced').dataset.state = { ok: 'live', '': 'off' }[synced] ?? 'error';
    $('#token').parentElement.hidden = !!store.token;
    $('#sync button').textContent = store.token ? 'เลิกใช้ในเครื่องนี้' : 'เปิดใช้';
    $('#share').hidden = synced !== 'ok';
  };
  redraw = (news) => { if (news) { for (const k in FIELDS) set(k, store[k]); refresh(test); changed(); } drawSync(); };
  $('#sync').onsubmit = (e) => {
    e.preventDefault();
    const token = store.token ? '' : $('#token').value.trim();
    if (!store.token && !token) { $('#synced').textContent = 'วางโทเค็นก่อน'; return; }
    $('#token').value = '';
    Object.assign(store, { token, at: {} });
    save();
    $('#synced').textContent = 'กำลังติดต่อ GitHub…';
    sync();
  };
  $('#share').onclick = async () => {
    const link = `${local ? 'https://hatalu.github.io/grow-or-die/' : location.origin + location.pathname}#sync=${store.token}`;
    $('#synced').textContent = await navigator.clipboard.writeText(link).then(() => 'คัดลอกแล้ว ส่งให้ตัวเองแล้วเปิดในเครื่องอื่น', () => 'เบราว์เซอร์ไม่ยอมให้คัดลอก');
  };
  document.addEventListener('visibilitychange', () => { if (!document.hidden && store.token) sync(); });
  drawSync();
  $('#restart').onclick = () => { set('wins', 0); changed(); };
  refresh(test);
  connect(receive, test);
}
