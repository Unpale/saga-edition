/**
 * What a fight is likely to cost: it is fought many times over with the numbers of both sides, and what was lost is counted.
 * Nothing here knows of Foundry (the tests run it alone); who the fighters are is read in encounter.mjs.
 *
 *     A fight is not meant to be a coin toss: heroes are expected to win nearly all of them, and have one life. So the
 *     answer is never a chance of winning. It is what the fight takes out of them (hit points, second winds, Force Points),
 *     and how many of a hundred such fights would kill somebody.
 *
 * A fighter: { id, name, hp, max, condition, defenses: { reflex, fortitude, will }, threshold, dr, shield, attacks: [], wind: { left, heal },
 *     thing (a hazard: it strikes, and cannot be struck), fate (Force Points that can avoid death), life (true: one that can be killed, a hero; a ship: destroyed), acts, recharge, guns }
 * An attack: { name, bonus, against, dice: [[2, 8]], flat, times, crit, pierces, extra: [], uses, half, steps, tiers, targets }
 * guns: a craft's attacks come in groups, one from each group every round. A creature has the one group.
 */

export const PENALTY = [0, -1, -2, -5, -10], OUT = 5;

/** "3d8+4" as dice and a number. */
export function readDice(formula) {
  const dice = []; let flat = 0;
  for ( const m of String(formula ?? "").replace(/\s/g, "").matchAll(/([+-]?)(\d*)d(\d+)|([+-]?\d+)/gi) ) { if ( m[3] ) dice.push([Number(m[2] || 1), Number(m[3])]); else flat += Number(m[4]); }
  return { dice, flat };
}
export const meanOf = a => (a.dice.reduce((s, [n, f]) => s + (n * (f + 1) / 2), a.flat ?? 0)) * (a.times ?? 1);
export const mostOf = a => (a.dice.reduce((s, [n, f]) => s + (n * f), a.flat ?? 0)) * (a.times ?? 1);

/** The same numbers every time for the same fight, so the answer does not flicker. */
export function seeded(seed = 1) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const bestTier = (tiers, total) => tiers.reduce((best, t) => ((total >= t.dc) && (!best || (t.dc > best.dc))) ? t : best, null);

/** What an attack is worth against somebody, on average. */
export function worth(attack, them, mine = 0) {
  const need = (them.defenses[attack.against] ?? 10) - attack.bonus - mine, p = Math.min(0.95, Math.max(0.05, (21 - need) / 20));
  const soak = attack.pierces ? 0 : them.dr, deal = a => Math.max(0, meanOf(a) - soak - (them.shield ?? 0));
  if ( attack.tiers?.length ) return p * deal(bestTier(attack.tiers, attack.bonus + 11) ?? attack.tiers[0]);
  let sum = p * deal(attack);
  if ( attack.half ) sum += (1 - p) * Math.max(0, (meanOf(attack) / 2) - soak - (them.shield ?? 0));
  return sum * (attack.targets ?? 1);
}

/** Whether anything one has can hurt another at all. */
export const canHurt = (one, them) => one.guns.some(g => g.some(a => (a.tiers?.length ? Math.max(...a.tiers.map(mostOf)) : mostOf(a)) * ((a.crit ?? 20) <= 20 ? 2 : 1) > (a.pierces ? 0 : them.dr) + (them.shield ?? 0)));

/** One fight. heroes and foes are fighters; wear: how much harder or softer foes hit than their numbers say, at this table; punch: how much
 * more the party really does in a round than its sheets say (its talents, powers and teamwork), as attacks more or fewer. */
export function fightOnce(heroes, foes, rng, { wear = 1, punch = 1, rounds: most = 30 } = {}) {
  const d = n => 1 + Math.floor(rng() * n), roll = a => { let s = a.flat ?? 0; for ( const [n, f] of a.dice ) for ( let i = 0; i < n; i++ ) s += d(f); return Math.max(1, s) * (a.times ?? 1); };
  const set = (x, side, i) => ({ x, i, side, hp: x.hp, condition: x.condition ?? 0, shield: x.shield ?? 0, out: (x.hp <= 0) || ((x.condition ?? 0) >= OUT), dead: false, lost: 0, winds: 0, saved: 0, uses: new Map(), last: null, dealt: 0 });
  const H = heroes.map((x, i) => set(x, 0, i)), F = foes.map((x, i) => set(x, 1, i));
  const order = [...H, ...F].map(c => [d(20) + (c.x.initiative ?? 0) + rng(), c]).sort((a, b) => b[0] - a[0]).map(e => e[1]);
  // (A hazard strikes but cannot be fought: thing.)
  const standing = side => (side ? F : H).filter(c => !c.out && !c.x.thing);

  const hurt = (by, them, amount, a) => {
    if ( by.side ) amount = Math.round(amount * wear);
    if ( them.shield > 0 ) { if ( amount <= them.shield ) return; amount -= them.shield; them.shield = Math.max(0, them.shield - 5); }
    if ( !a.pierces ) amount -= them.x.dr;
    if ( amount <= 0 ) return;
    const over = amount >= them.x.threshold, took = Math.min(amount, them.hp);
    them.hp -= took; them.lost += took; by.dealt += took;
    if ( them.hp <= 0 ) {
      them.out = true; them.condition = OUT;
      // Killed only by a hit that also meets the damage threshold; a Force Point turns that into being knocked out.
      if ( over ) { if ( them.x.life && ((them.x.fate ?? 0) - them.saved > 0) ) them.saved += 1; else them.dead = true; }
      return;
    }
    if ( over ) them.condition += 1;
    if ( a.steps && !them.x.machine ) them.condition += a.steps;
    if ( them.condition >= OUT ) them.out = true;
  };
  const strike = (by, them, a) => {
    const n = d(20), total = n + a.bonus + PENALTY[Math.min(4, by.condition)], need = (them.x.defenses[a.against] ?? 10) + PENALTY[Math.min(4, them.condition)];
    const hit = (n === 20) || ((n !== 1) && (total >= need));
    if ( a.tiers?.length ) { const t = bestTier(a.tiers, total); if ( hit && t ) hurt(by, them, roll(t), a); return; }
    if ( hit ) hurt(by, them, roll(a) * ((n >= (a.crit ?? 20)) ? 2 : 1), a);
    else if ( a.half ) hurt(by, them, Math.floor(roll(a) / 2), { ...a, steps: 0 });
  };
  const pick = (by, list) => {
    if ( by.last && !by.last.out && (rng() < 0.4) ) return by.last;
    // Heroes finish what is hurt more often than their enemies do.
    if ( rng() < (by.side ? 0.25 : 0.5) ) return list.reduce((low, c) => (c.hp < low.hp) ? c : low);
    return list[Math.floor(rng() * list.length)];
  };

  let round = 0;
  while ( (round < most) && standing(0).length && standing(1).length ) {
    round++;
    for ( const c of order ) {
      if ( c.out ) continue;
      const x = c.x;
      if ( x.wind?.left > c.winds && !c.caught && (c.hp <= Math.floor(x.max / 2)) ) { const heal = Math.min(x.wind.heal, x.max - c.hp); c.hp += heal; c.lost -= heal; c.winds += 1; c.caught = true; }
      if ( x.recharge && (c.shield < (x.shield ?? 0)) && (rng() < x.recharge) ) c.shield = Math.min(x.shield, c.shield + 5);
      const acts = (x.acts ?? 1) * (c.side ? 1 : punch), times = Math.floor(acts) + Number(rng() < (acts % 1));
      for ( let t = 0; t < times; t++ ) for ( const group of x.guns ) {
        const list = standing(1 - c.side);
        if ( !list.length || c.out ) break;
        const them = pick(c, list), able = group.filter(a => (a.uses ?? Infinity) > (c.uses.get(a) ?? 0) && !(a.full && (round === 1)));
        if ( !able.length ) continue;
        const a = able.reduce((best, y) => { const v = worth(y, them.x) * (1 + (y.extra?.length ?? 0)); return (!best || (v > best.v)) ? { y, v } : best; }, null).y;
        c.uses.set(a, (c.uses.get(a) ?? 0) + 1); c.last = them;
        strike(c, them, a);
        for ( const less of a.extra ?? [] ) { const left = them.out ? standing(1 - c.side)[0] : them; if ( left ) strike(c, left, { ...a, bonus: less }); }
        for ( let k = 1; k < (a.targets ?? 1); k++ ) { const other = standing(1 - c.side).find(o => o !== them); if ( other ) strike(c, other, a); }
      }
    }
  }
  return { round, won: !standing(1).length, lost: !standing(0).length, H, F };
}

/**
 * The fight, many times over.
 * @returns {Promise<{runs, drain, low, high, winds, fate, down, death, lost, stuck, rounds, heroes: object[], foes: object[]}>}
 *   drain: the share of the hit points they came with that is gone at the end (low and high: one fight in ten is easier, one in ten worse)
 *   pace: the hit points the party takes off its enemies in a round, all together
 *   down, death, lost: the share of fights in which somebody goes down, somebody dies, nobody is left standing
 */
export async function forecast(heroes, foes, { runs = 1000, seed = 7, wear = 1, punch = 1, rounds = 30, pause = null, stop = null } = {}) {
  const rng = seeded(seed), drains = [], sum = { winds: 0, fate: 0, down: 0, death: 0, lost: 0, stuck: 0, rounds: 0, dealt: 0 };
  const each = heroes.map(() => ({ drain: 0, down: 0, death: 0 })), by = foes.map(() => 0), had = heroes.reduce((s, h) => s + h.hp, 0) || 1;
  for ( let i = 0; i < runs; i++ ) {
    if ( pause && i && !(i % 50) ) { await pause(); if ( stop?.() ) return null; }
    const f = fightOnce(heroes, foes, rng, { wear, punch, rounds });
    drains.push(f.H.reduce((s, c) => s + c.lost, 0) / had);
    sum.winds += f.H.reduce((s, c) => s + c.winds, 0); sum.fate += f.H.reduce((s, c) => s + c.saved, 0); sum.rounds += f.round; sum.dealt += f.F.reduce((s, c) => s + c.lost, 0);
    sum.down += Number(f.H.some((c, k) => c.out && (heroes[k].hp > 0))); sum.death += Number(f.H.some(c => c.dead)); sum.lost += Number(f.lost); sum.stuck += Number(!f.won && !f.lost);
    f.H.forEach((c, k) => { each[k].drain += c.lost / (heroes[k].hp || 1); each[k].down += Number(c.out); each[k].death += Number(c.dead); });
    f.F.forEach((c, k) => { by[k] += c.dealt; });
  }
  drains.sort((a, b) => a - b);
  const all = by.reduce((s, n) => s + n, 0) || 1, at = q => drains[Math.min(runs - 1, Math.floor(q * runs))];
  return { runs, drain: drains.reduce((s, n) => s + n, 0) / runs, low: at(0.1), high: at(0.9), ...Object.fromEntries(Object.entries(sum).map(([k, v]) => [k, v / runs])),
    heroes: each.map((e, k) => ({ id: heroes[k].id, name: heroes[k].name, drain: e.drain / runs, down: e.down / runs, death: e.death / runs })),
    // What the party takes off the enemies' hit points in a round.
    pace: sum.dealt / (sum.rounds || 1),
    foes: foes.map((x, k) => ({ id: x.id, name: x.name, share: by[k] / all })) };
}

/** The punch with which a party does so much damage a round to these enemies. (Not a plain ratio: who hits harder also stays standing.) */
export async function punchFor(heroes, foes, pace, { runs = 200, pause = null } = {}) {
  let low = 0.2, high = 5;
  for ( let i = 0; i < 7; i++ ) { const mid = Math.sqrt(low * high), r = await forecast(heroes, foes, { runs, punch: mid, pause }); if ( r.pace < pace ) low = mid; else high = mid; }
  return Math.sqrt(low * high);
}

/* -------------------------------------------- */
/*  What was seen at the table                  */
/* -------------------------------------------- */

/** An average that is only trusted as far as there is something behind it. usual: what the sheet says; prior: how many the sheet counts for. */
export const lean = (sum, n, usual, prior) => ((sum ?? 0) + (usual * prior)) / ((n ?? 0) + prior);

/** A record with one more fight in it. Older fights fade, so it follows a hero who grows. */
export const recorded = (old, now, keep = 0.85) => Object.fromEntries(["fights", "turns", "attacks", "bonus", "edge", "hits", "damage", "expected"].map(k => [k, Math.round((((old?.[k] ?? 0) * ((k === "fights") ? 1 : keep)) + (now[k] ?? 0)) * 100) / 100]));

/**
 * What the fights played say of this table. log: { fights, n (fights, fading), punch, wear (sums of how each fight went against its sheets), dealt, rounds }
 *     punch: the damage a round the party really did, over what its sheets alone would have done to the same enemies
 *     wear: the hit points it lost, over what it was expected to lose while hitting that hard
 *     pace: the damage a round it does, as counted on the enemies' hit points
 */
export const learned = log => ({ fights: log?.fights ?? 0, punch: Math.min(4, Math.max(0.3, lean(log?.punch, log?.n, 1, 0.7))), wear: Math.min(2, Math.max(0.4, lean(log?.wear, log?.n, 1, 1.5))), pace: log?.rounds ? log.dealt / log.rounds : null });
export function learn(log, { punch, wear, dealt, rounds }, keep = 0.85) {
  const cap = (x, top) => Math.min(top, Math.max(0.2, x)), old = k => (log?.[k] ?? 0) * keep;
  return { fights: (log?.fights ?? 0) + 1, n: old("n") + 1, punch: old("punch") + cap(punch, 5), wear: old("wear") + cap(wear, 3), dealt: old("dealt") + dealt, rounds: old("rounds") + rounds };
}

/* -------------------------------------------- */
/*  By the book                                 */
/* -------------------------------------------- */

/**
 * The encounter's challenge level: the sum over 3, one less for each hero above four and one more for each missing. An enemy more
 * than five levels below the heroes does not count towards it.
 * @param {{cl: number, n: number}[]} list   With what cover and a hazard's reach do to each already in
 */
export function encounterLevel(list, level, heroes) {
  const sum = list.filter(e => e.cl >= level - 5).reduce((s, e) => s + (e.cl * e.n), 0), cl = Math.floor(sum / 3) + (sum ? (4 - heroes) : 0), over = cl - level;
  return { sum, cl: Math.max(0, cl), over, says: (over >= 4) ? "deadly" : (over >= 2) ? "hard" : (over >= -1) ? "fair" : "easy" };
}

/** Experience for all of it: 200 for each challenge level, a tenth for what is five or more below the heroes. */
export const experience = (list, level) => list.reduce((s, e) => s + (e.n * e.cl * 200 * ((e.cl <= level - 5) ? 0.1 : 1)), 0);

/** What a forecast amounts to, by what it takes: a death in more than one fight of a hundred is never a light matter. */
export function toll({ drain, death, lost }, { light = 0.1, fair = 0.35, heavy = 0.6, dies = 0.01, wiped = 0.05 } = {}) {
  if ( lost >= wiped ) return "deadly";
  // What it costs them in health, one step worse for a risk that somebody dies, two for a grave one: a lucky shot does not make a stroll desperate.
  const bands = ["light", "drain", "costly", "heavy", "deadly"], worn = (drain >= heavy) ? 3 : (drain >= fair) ? 2 : (drain >= light) ? 1 : 0;
  return bands[Math.min(4, worn + ((death >= wiped) ? 2 : (death >= dies) ? 1 : 0))];
}
