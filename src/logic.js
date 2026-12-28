// Rules with no rendering, so `node --test tests/` can check them.

/** Body scale for a given mass: 10 is the starting size of 1. */
export const sizeOf = (mass) => Math.sqrt(mass / 10);
export const massOf = (size) => size * size * 10;

/** You must be clearly bigger to swallow someone. */
export const EAT_MARGIN = 1.1;
export const canEat = (a, b) => a >= b * EAT_MARGIN;

// points: what a bite adds to the target bar.
export const FOODS = {
  apple: { points: 10, chance: 34 },
  berry: { points: 10, chance: 30 },
  banana: { points: 20, chance: 20 },
  shard: { points: 40, chance: 7 },
  goldfruit: { points: 50, chance: 6 },
  egg: { points: 100, chance: 3 },
};
// Nothing here appears by itself: viewers send them. damage 0 never attacks.
export const MONSTERS = {
  jelly: { chance: 0, speed: 4.2, damage: 0 },
  spiky: { chance: 40, speed: 4.6, damage: 22 },
  frosty: { chance: 30, speed: 4.2, damage: 14, slow: 2.5 },
  ember: { chance: 30, speed: 4.4, damage: 18, dash: true },
};
// stay: seconds before it gives up and leaves. points: the reward for beating it.
export const BOSSES = {
  king: { label: 'ราชาสไลม์ม่วง', size: 2.2, bites: 5, speed: 4.6, damage: 26, stay: 30, points: 400 },
  galaxy: { label: 'กาแล็กซี่', size: 3, bites: 7, speed: 5, damage: 30, stay: 40, points: 800 },
};

/** The body shows the bar: every point eaten grows it, every point lost shrinks it. */
export const SPARE = 1.25; // points above the target are kept as a cushion against pranks, up to this much
/** Below zero the body gets smaller than it started, down to about half. */
export const sizeFor = (score, target) => 1 + 2.4 * Math.max(-0.2, Math.min(SPARE, score / target));
/** Points lost to one hit. damage is 14 to 30, so about 3 to 6 percent of the target. */
export const hitLoss = (damage, target) => Math.round(damage * 0.002 * target);

export const COUNT = 5;
/**
 * Runs the countdown to a win. round.left is null while the target is not reached.
 * Returns what just happened: 'start', 'tick', 'cancel', 'win' or null.
 */
export function tickRound(round, full, dt, cancel) {
  if (round.left === null) {
    if (!full) return null;
    round.left = COUNT;
    return 'start';
  }
  if (!full && cancel) { round.left = null; return 'cancel'; }
  const shown = Math.ceil(round.left);
  round.left -= dt;
  if (round.left <= 1e-9) { round.left = null; return 'win'; }
  return Math.ceil(round.left) < shown ? 'tick' : null;
}

export function pick(table, roll = Math.random()) {
  const all = Object.entries(table);
  let left = roll * all.reduce((s, [, v]) => s + v.chance, 0);
  for (const [k, v] of all) if ((left -= v.chance) < 0) return k;
  return all[all.length - 1][0];
}

/**
 * Where the player walks when nobody steers. Runs from every boss and from monsters too big to eat, goes for the rest and for food.
 * p, monsters and boss have pos, size and radius. Returns { x, z, goal }; pass the last answer back in so it does not dither between two.
 */
export function autopilot(p, food, monsters, boss, arena, last = { x: 0, z: 0, goal: null }) {
  const threats = monsters.filter((m) => !canEat(p.size, m.size));
  if (boss) threats.push(boss);
  const gap = (x, z, o) => Math.hypot(x - o.pos.x, z - o.pos.z) - o.radius - p.radius;
  let goal = null, best = 0;
  const consider = (o, worth) => {
    const away = Math.hypot(o.pos.x - p.pos.x, o.pos.z - p.pos.z);
    if (threats.some((t) => gap(o.pos.x, o.pos.z, t) < 1.5 + away)) return; // a threat would get there first
    const value = worth / (away + 1) * (o === last.goal ? 1.6 : 1);
    if (value > best) { best = value; goal = o; }
  };
  for (const f of food) if (!f.fly && f.pos.y < 1.5) consider(f, FOODS[f.kind].points);
  for (const m of monsters) if (canEat(p.size, m.size)) consider(m, 100 * m.size);

  const gx = goal ? goal.pos.x - p.pos.x : 0, gz = goal ? goal.pos.z - p.pos.z : 0, far = Math.hypot(gx, gz) || 1;
  // Try steps all around, plus the straight line to the goal, and take the one that is closest to the goal and safe.
  let out = { x: 0, z: 0, goal }, top = -Infinity;
  for (let i = -1; i < 24; i++) {
    const a = i < 0 ? Math.atan2(gz, gx) : (i * Math.PI) / 12, x = Math.cos(a), z = Math.sin(a);
    let score = (x * gx + z * gz) / far + (x * last.x + z * last.z) * 0.4;
    for (const ahead of [2, 5]) {
      const qx = p.pos.x + x * ahead, qz = p.pos.z + z * ahead;
      score -= Math.max(0, Math.hypot(qx, qz) - (arena - p.radius)) * 0.8;
      for (const t of threats) score -= 8 * Math.max(0, 1 - gap(qx, qz, t) / (t === boss ? 11 : 8)) ** 2;
    }
    if (score > top) { top = score; out = { x, z, goal }; }
  }
  return goal || threats.length ? out : { x: 0, z: 0, goal };
}

/** A shock ring hurts only while its edge passes over you. */
export const ringHits = (distance, ringRadius, bodyRadius) => Math.abs(distance - ringRadius) < bodyRadius * 0.6 + 0.4;
