// Every sound is synthesised here, so there are no audio files to load or license.
let ctx, sfx, music, hiss, beat = 0, nextBeat = 0, tense = false, lastBite = 0, bites = 0;
const vol = { sfx: 0.7, music: 0.35 };
const hz = (n) => 440 * 2 ** ((n - 69) / 12); // MIDI note to frequency

/** Browsers only allow sound after a click, so the first click calls this. */
export function wake() {
  if (!ctx) {
    ctx = new AudioContext();
    const out = ctx.createDynamicsCompressor();
    out.connect(ctx.destination);
    [sfx, music] = [ctx.createGain(), ctx.createGain()];
    sfx.connect(out); music.connect(out);
    hiss = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = hiss.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    nextBeat = ctx.currentTime + 0.1;
    setInterval(tune, 60);
    setVolume(vol.sfx, vol.music);
  }
  ctx.resume();
}
export function setVolume(s, m) {
  Object.assign(vol, { sfx: s, music: m });
  if (ctx) { sfx.gain.value = s * s; music.gain.value = m * m; }
}
export const setTense = (on) => { tense = on; };

function shape(node, bus, at, dur, level) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(level, at + Math.min(0.012, dur / 4));
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  node.connect(g).connect(bus);
}
/** A note sliding from one pitch to another. */
function tone(from, to, dur, { type = 'sine', level = 0.3, wait = 0, bus = sfx, at = ctx.currentTime + wait } = {}) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(from, at);
  o.frequency.exponentialRampToValueAtTime(to, at + dur);
  shape(o, bus, at, dur, level);
  o.start(at); o.stop(at + dur + 0.02);
}
function noise(from, to, dur, { level = 0.4, wait = 0, bus = sfx, at = ctx.currentTime + wait } = {}) {
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter();
  s.buffer = hiss; s.loop = true;
  f.type = 'bandpass'; f.Q.value = 0.8;
  f.frequency.setValueAtTime(from, at);
  f.frequency.exponentialRampToValueAtTime(to, at + dur);
  shape(s.connect(f), bus, at, dur, level);
  s.start(at, Math.random() * 0.5); s.stop(at + dur + 0.02);
}
const notes = (list, gap, opt) => list.forEach((n, i) => tone(hz(n), hz(n), gap * 1.8, { ...opt, wait: i * gap }));

const SOUNDS = {
  bite() {
    const now = ctx.currentTime;
    if (now - lastBite < 0.05) return;
    bites = now - lastBite < 0.6 ? Math.min(12, bites + 1) : 0; // quick eating climbs in pitch
    lastBite = now;
    tone(hz(66 + bites), hz(76 + bites), 0.09, { type: 'triangle', level: 0.3 });
    noise(2400, 900, 0.05, { level: 0.16 });
  },
  pop() { tone(420, 980, 0.09, { level: 0.14 }); },
  big() { notes([72, 76, 79, 84], 0.05, { type: 'triangle', level: 0.25 }); noise(3000, 700, 0.12, { level: 0.2 }); },
  hurt() { tone(320, 80, 0.28, { type: 'square', level: 0.2 }); noise(900, 200, 0.2); },
  prank() { notes([64, 63, 64, 70], 0.07, { type: 'square', level: 0.2 }); },
  help() { notes([76, 79, 83, 88], 0.07, { level: 0.22 }); },
  kick() { tone(140, 720, 0.35, { type: 'triangle', level: 0.4 }); noise(400, 2600, 0.3, { level: 0.25 }); },
  slip() { tone(1300, 260, 0.7, { level: 0.25 }); },
  reverse() { [0, 0.13, 0.26].forEach((wait) => tone(300, 900, 0.12, { type: 'sawtooth', level: 0.22, wait })); },
  dark() { tone(220, 40, 0.9, { type: 'sawtooth', level: 0.2 }); },
  freeze() { notes([96, 91, 98, 93, 100], 0.045, { level: 0.16 }); noise(6000, 2500, 0.35, { level: 0.25 }); },
  whoosh() { noise(300, 3200, 0.32, { level: 0.5 }); tone(180, 520, 0.3, { level: 0.12 }); },
  bonk() { noise(1800, 200, 0.12, { level: 0.9 }); tone(260, 60, 0.3, { type: 'square', level: 0.4 }); tone(980, 420, 0.22, { type: 'triangle', level: 0.3, wait: 0.03 }); },
  squeak() { tone(700, 1700, 0.09, { level: 0.35 }); tone(1700, 500, 0.2, { level: 0.35, wait: 0.09 }); },
  zap() { for (let i = 0; i < 4; i++) { noise(7000, 900, 0.1, { level: 0.5, wait: i * 0.09 }); tone(1900, 90, 0.12, { type: 'sawtooth', level: 0.2, wait: i * 0.09 }); } },
  siren() { [0, 0.45, 0.9].forEach((wait) => { tone(520, 980, 0.22, { type: 'square', level: 0.14, wait }); tone(980, 520, 0.22, { type: 'square', level: 0.14, wait: wait + 0.22 }); }); },
  crack() { noise(5000, 1500, 0.09, { level: 0.35 }); },
  fall() { tone(1500, 220, 1.1, { level: 0.1 }); },
  boom() { noise(500, 60, 0.6, { level: 0.9 }); tone(120, 32, 0.5, { level: 0.6 }); },
  shrink() { tone(900, 110, 0.6, { type: 'square', level: 0.16 }); },
  roar() { tone(110, 45, 1.1, { type: 'sawtooth', level: 0.4 }); tone(83, 38, 1.1, { type: 'square', level: 0.2 }); noise(300, 120, 1, { level: 0.4 }); },
  power() { tone(300, 1200, 0.35, { type: 'triangle', level: 0.3 }); notes([79, 84], 0.12, { level: 0.18 }); },
  loseWin() { notes([62, 61, 60, 59], 0.22, { type: 'sawtooth', level: 0.18 }); },
  tick() { tone(hz(81), hz(81), 0.16, { type: 'square', level: 0.2 }); tone(hz(57), hz(57), 0.3, { type: 'triangle', level: 0.4 }); },
  cancel() { notes([70, 69, 68, 61], 0.15, { type: 'sawtooth', level: 0.17 }); },
  win() { notes([72, 76, 79, 84, 79, 84, 88], 0.1, { type: 'square', level: 0.15 }); notes([48, 55, 60, 64], 0.18, { type: 'triangle', level: 0.3 }); },
};
export const play = (name) => { if (ctx?.state === 'running') SOUNDS[name](); };

/** Endless little tune: bass, arpeggio and a soft shaker. It speeds up during the countdown. */
function tune() {
  if (ctx.state !== 'running') return;
  if (nextBeat < ctx.currentTime - 0.3) nextBeat = ctx.currentTime; // the tab was asleep
  while (nextBeat < ctx.currentTime + 0.15) {
    const chord = (tense ? [[57, 60, 64], [58, 62, 65]] : [[60, 64, 67], [57, 60, 64], [65, 69, 72], [67, 71, 74]])[Math.floor(beat / 8) % (tense ? 2 : 4)];
    const at = nextBeat, bus = music, step = beat % 8;
    if (step % 4 === 0) tone(hz(chord[0] - 24), hz(chord[0] - 24), 0.3, { type: 'triangle', level: 0.5, bus, at });
    if (step !== 3 && step !== 6) { const n = hz(chord[[0, 1, 2, 1, 2, 0, 1, 2][step]] + (step > 4 ? 12 : 0)); tone(n, n, 0.16, { type: 'square', level: 0.1, bus, at }); }
    if (step % 2) noise(7000, 6000, 0.04, { level: 0.12, bus, at });
    beat++;
    nextBeat += tense ? 0.13 : 0.21;
  }
}
