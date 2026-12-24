/**
 * Area attacks: one attack roll against everybody in an area.
 *
 *   - The roll must reach 10. If it does, it is compared with the Reflex Defense of each creature in the
 *     area. A hit deals full damage and a miss half. A natural 20 hits everyone; a critical hit does not
 *     double the damage of an area attack.
 *   - A creature with cover takes no damage from a miss. For a burst or a splash, cover is judged from the
 *     centre of the area; for autofire, from the attacker.
 *   - Evasion: half damage from a hit, none from a miss.
 *   - Splash: the primary target takes full damage on a hit and half on a miss; those next to it take
 *     half on a hit and none on a miss.
 *
 * Autofire covers a 2x2-square area, which is a burst of radius 1 centred on the corner the four squares share.
 * Everything here is plain arithmetic, testable on its own. module/rolls.mjs reads the scene for it.
 */

import { COVER_BONUS } from "./cover.mjs";

/** The shares of damage a target can take, from all to none. */
export const SHARES = ["full", "half", "none"];

/** The lowest result an area attack roll needs for it to be compared with anyone's defense. */
export const AREA_MINIMUM = 10;

/**
 * Is a creature's space caught by a burst? It is if the middle of any square it occupies lies within
 * the radius of the centre, which is the corner of a square.
 * @param {{x,y,w,h}} rect       The creature's space, in pixels
 * @param {{x,y}} centre         The centre of the burst
 * @param {number} radius        The radius, in squares
 * @param {number} grid          The size of a square, in pixels
 */
export function inBurst(rect, centre, radius, grid) {
  const nx = Math.max(1, Math.round(rect.w / grid)), ny = Math.max(1, Math.round(rect.h / grid));
  const reach = (radius * grid) + 1e-6;
  for ( let i = 0; i < nx; i++ ) for ( let j = 0; j < ny; j++ ) {
    const cx = rect.x + ((i + 0.5) * rect.w / nx), cy = rect.y + ((j + 0.5) * rect.h / ny);
    if ( Math.hypot(cx - centre.x, cy - centre.y) <= reach ) return true;
  }
  return false;
}

/** The middles of the squares a space covers. */
function middles(rect, grid) {
  const nx = Math.max(1, Math.round(rect.w / grid)), ny = Math.max(1, Math.round(rect.h / grid));
  const out = [];
  for ( let i = 0; i < nx; i++ ) for ( let j = 0; j < ny; j++ ) out.push({ x: rect.x + ((i + 0.5) * rect.w / nx), y: rect.y + ((j + 0.5) * rect.h / ny) });
  return out;
}

/**
 * Is a creature's space caught by a cone? A cone starts at a corner and opens a quarter circle wide
 * towards one of eight directions. A square is in it if its middle lies within the cone's length of the
 * corner and no more than 45 degrees off the direction.
 * @param {{x,y,w,h}} rect
 * @param {{x,y}} origin       The corner the cone starts from
 * @param {number} direction   0 to 7, in steps of 45 degrees: 0 is east, 2 south, 4 west, 6 north
 * @param {number} length      In squares
 * @param {number} grid
 */
export function inCone(rect, origin, direction, length, grid) {
  const reach = (length * grid) + 1e-6;
  const facing = direction * Math.PI / 4;
  return middles(rect, grid).some(m => {
    const dx = m.x - origin.x, dy = m.y - origin.y;
    if ( Math.hypot(dx, dy) > reach ) return false;
    let off = Math.abs(Math.atan2(dy, dx) - facing) % (2 * Math.PI);
    if ( off > Math.PI ) off = (2 * Math.PI) - off;
    return off <= (Math.PI / 4) + 1e-6;
  });
}

/**
 * Is a creature's space caught by a splash round a primary target? It is if the middle of one of its
 * squares lies within the radius, counted from the edge of the target's space: radius 1 is every square
 * next to the target, diagonals included.
 */
export function inSplash(rect, primary, radius, grid) {
  const reach = ((radius + 0.5) * grid) + 1e-6;
  return middles(rect, grid).some(m => middles(primary, grid).some(p => Math.hypot(m.x - p.x, m.y - p.y) <= reach));
}

/** Is a creature's space caught by a line? It is if the middle of one of its squares lies on it. Pixels and degrees. */
export function inLine(rect, { origin, rotation, length, width }, grid) {
  const turn = rotation * Math.PI / 180, cos = Math.cos(turn), sin = Math.sin(turn);
  return middles(rect, grid).some(m => { const dx = m.x - origin.x, dy = m.y - origin.y, along = (dx * cos) + (dy * sin), off = (dy * cos) - (dx * sin);
    return (along > 1e-6) && (along <= length + (grid / 2)) && (Math.abs(off) <= (width / 2) + 1e-6); });
}

/**
 * Is a space inside an area? One test for every kind of area.
 * @param {object} area   { kind: "burst"|"autofire"|"cone"|"splash", centre, radius, origin, direction, primary: rect }
 */
export function inArea(rect, area, grid) {
  // (Squares added to it.)
  if ( area.also?.some(one => inArea(rect, one, grid)) ) return true;
  if ( area.kind === "cone" ) return inCone(rect, area.origin, area.direction, area.radius, grid);
  if ( area.kind === "square" ) { const half = area.radius * grid; return middles(rect, grid).some(m => (Math.abs(m.x - area.centre.x) < half) && (Math.abs(m.y - area.centre.y) < half)); }
  if ( area.kind === "line" ) return inLine(rect, area, grid);
  // Everyone in reach, or those pointed out: told by their places, worked out when the attack was made.
  if ( area.kind === "list" ) return (area.spaces ?? []).some(s => (Math.abs(s.x - rect.x) < 1) && (Math.abs(s.y - rect.y) < 1));
  if ( area.kind === "splash" ) return inSplash(rect, area.primarySpace, area.radius, grid);
  return inBurst(rect, area.centre, area.radius, grid);
}

/** The squares of an area, as their top-left corners, for drawing it on the map. */
export function areaSquares(area, grid) {
  const at = area.centre ?? area.origin ?? { x: area.primarySpace.x, y: area.primarySpace.y };
  const span = Math.ceil(area.radius) + 2;
  const x0 = Math.floor(at.x / grid) - span, y0 = Math.floor(at.y / grid) - span;
  const extra = area.primarySpace ? Math.ceil(Math.max(area.primarySpace.w, area.primarySpace.h) / grid) : 0;
  const out = [];
  for ( let i = 0; i <= (2 * span) + extra; i++ ) for ( let j = 0; j <= (2 * span) + extra; j++ ) {
    const sq = { x: (x0 + i) * grid, y: (y0 + j) * grid, w: grid, h: grid };
    if ( inArea(sq, area, grid) ) out.push({ x: sq.x, y: sq.y });
  }
  return out;
}

/** The direction, 0 to 7, from one point towards another, to the nearest 45 degrees. */
export function directionTo(from, to) {
  return ((Math.round(Math.atan2(to.y - from.y, to.x - from.x) / (Math.PI / 4)) % 8) + 8) % 8;
}

/** Do two spaces touch or overlap? Used for those next to the primary target of a splash. */
export function adjacentTo(a, b) {
  return Math.max(a.x - (b.x + b.w), b.x - (a.x + a.w), a.y - (b.y + b.h), b.y - (a.y + a.h)) < 1e-6;
}

/**
 * What one creature in the area takes.
 * @param {object} o
 * @param {number} o.total      The attack roll's result
 * @param {number} o.natural    What the die showed
 * @param {number} o.reflex     The creature's Reflex Defense, before cover
 * @param {string} [o.cover]    "none", "cover", "improved" or "total"
 * @param {boolean} [o.evasion] The creature has Evasion
 * @param {boolean} [o.beside]  Splash only: the creature is next to the primary target, not the target itself
 * @returns {{hit: boolean, share: "full"|"half"|"none", reason: string}}  reason: "", "low", "totalCover", "cover", "evasion", "beside"
 */
export function areaOutcome({ total, natural, reflex, cover = "none", evasion = false, beside = false, coverBonus = true, minimum = AREA_MINIMUM, halfOnMiss = true }) {
  // No line of effect from where the area is judged: nothing reaches the creature.
  if ( cover === "total" ) return { hit: false, share: "none", reason: "totalCover" };
  // A roll under 10 is compared with nobody. A natural 20 still hits everyone.
  if ( (natural !== 20) && (total < minimum) ) return { hit: false, share: "none", reason: "low" };
  const hit = (natural === 20) || ((natural !== 1) && (total >= reflex + (coverBonus ? (COVER_BONUS[cover] ?? 0) : 0)));
  let step = hit ? 0 : halfOnMiss ? 1 : 2;   // full on a hit, half on a miss (none, where a miss does nothing)
  let reason = "";
  if ( beside ) { step += 1; reason = "beside"; }                           // next to a splash: half on a hit, none on a miss
  if ( !hit && (cover !== "none") && (step < 2) ) { step = 2; reason = "cover"; }  // cover: nothing on a miss
  if ( evasion && (step < 2) ) { step += 1; reason = "evasion"; }           // Evasion: one share less
  return { hit, share: SHARES[Math.min(step, 2)], reason };
}

/** The damage a share comes to. Half is rounded down. */
export function shareOf(damage, share) {
  return share === "full" ? damage : (share === "half" ? Math.floor(damage / 2) : 0);
}

/** Everyone in an area with what the damage comes to for them: their share of it, with what falls on them alone (`more`) counted in first. */
export const shareRows = (rows, total) => (rows ?? []).map(t => ({ ...t, amount: shareOf(total + (t.more ?? 0), t.share) }));

/** Rows judged afresh, with what was rolled for each creature before. */
export const keepMore = (rows, old) => (rows ?? []).map(t => { const more = (old ?? []).find(o => (o.scene === t.scene) && (o.token === t.token))?.more; return more ? { ...t, more } : t; });

/**
 * A pack, a swarm or a squad takes two dice more from an area attack, of the attack's own kind (and multiplied as it is). Rolled once for all of
 * them, and kept on their rows, so that it is still there when the attack or its damage is rolled again.
 */
export async function groupDice(rows, formula, times = 1) {
  const tough = (rows ?? []).filter(t => game.scenes.get(t.scene)?.tokens.get(t.token)?.actor?.system.rules?.has("areaHurtsMore"));
  if ( !tough.length ) return rows ?? [];
  const more = (await new foundry.dice.Roll(`2${/d\d+/.exec(formula ?? "")?.[0] ?? "d6"}`).evaluate()).total * times;
  return rows.map(t => tough.includes(t) ? { ...t, more } : t);
}
