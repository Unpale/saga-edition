/**
 * A check set against a creature's Strength: Force Thrust, Repulse and the like. The creature rolls Strength with its base
 * attack bonus, its size and its footing; beaten, it is driven straight away from whoever did it, a square and one more
 * for every so many points, and takes damage if something larger stops it.
 */
import { SAGA } from "./config.mjs";
import { relay } from "./relay.mjs";
import { readyDice, formulaData } from "./formula.mjs";

const ID = "saga-edition";
const C = (key, data) => data ? game.i18n.format(`SAGA.Contest.${key}`, data) : game.i18n.localize(`SAGA.Contest.${key}`);

/* ---- Pure parts ---- */

/**
 * What a creature adds to its Strength check against being moved (Core Rulebook, Force Thrust; Force Unleashed, Repulse): its Strength
 * modifier, its base attack bonus, its size and its footing. No level: an ability check has none. `noSize`: a bonus for size does not count, a penalty still does.
 */
export function strengthBonus({ str = 0, bab = 0, size = "medium", steady = 0, other = 0, less = 0 }, sizes, { noSize = false } = {}) {
  const big = sizes[size] ?? 0;
  return str + bab + (noSize ? Math.min(0, big) : big) + steady + other - Math.abs(less);
}

/** Squares driven back for beating the check by so much. It must be beaten: a tie moves nobody. */
export const squaresBack = (margin, { every = 5, times = 1 } = {}) => (margin > 0) ? (1 + Math.floor(margin / Math.max(1, every))) * Math.max(1, times || 1) : 0;

/** The way straight back from one point past another, a square at a time: offsets from where the creature stands. */
export function wayBack(from, to, squares) {
  const dx = to.x - from.x, dy = to.y - from.y, most = Math.max(Math.abs(dx), Math.abs(dy));
  if ( !most ) return [];
  // (A step on the diagonal counts as two squares once it is past the first: no farther than the squares it was driven.)
  const off = p => { const a = Math.abs(p.x), d = Math.abs(p.y); return (Math.max(a, d) <= 1) ? Math.max(a, d) : a + d; };
  return Array.from({ length: squares }, (_, i) => ({ x: Math.round((dx / most) * (i + 1)) || 0, y: Math.round((dy / most) * (i + 1)) || 0 })).filter(p => off(p) <= squares);
}

/* ---- On the map ---- */

/** A creature's Strength check: rolled once for one use, whatever becomes of the check against it. */
export async function strengthCheck(them, { noSize = false, less = 0 } = {}) {
  const s = them.system, t = s.modifiers?.totals ?? {};
  const mod = strengthBonus({ str: s.abilities?.str?.mod ?? 0, bab: s.bab ?? 0, size: s.size, steady: t.steady ?? 0, other: (s.conditionPenalty ?? 0) + (t["ability.str"] ?? 0), less }, SAGA.grappleSize, { noSize });
  const roll = await new foundry.dice.Roll("1d20 + @mod", { mod }).evaluate();
  return { total: roll.total, die: roll.total - mod, mod };
}

/** How far back a creature can go before a wall, the edge of the map or another creature stops it, and whether what stopped it is larger. */
export function roomBehind(doc, from, squares) {
  const scene = doc.parent, g = scene.grid.size, w = doc.width * g, h = doc.height * g, order = Object.keys(SAGA.sizes);
  const at = { x: doc.x + (w / 2), y: doc.y + (h / 2) }, d = scene.dimensions, test = globalThis.CONFIG?.Canvas?.polygonBackends?.move;
  let last = { x: 0, y: 0, n: 0 };
  for ( const [i, step] of wayBack(from, at, squares).entries() ) {
    const x = doc.x + (step.x * g), y = doc.y + (step.y * g);
    const before = { x: at.x + (last.x * g), y: at.y + (last.y * g), elevation: doc.elevation ?? 0 }, next = { x: at.x + (step.x * g), y: at.y + (step.y * g), elevation: doc.elevation ?? 0 };
    if ( d && ((x < d.sceneX) || (y < d.sceneY) || (x + w > d.sceneX + d.sceneWidth) || (y + h > d.sceneY + d.sceneHeight)) ) return { ...last, stopped: true, larger: false };
    if ( test && (scene === canvas?.scene) && test.testCollision(before, next, { type: "move", mode: "any", level: canvas.level ?? undefined }) ) return { ...last, stopped: true, larger: true };
    const there = [...scene.tokens].find(t => (t !== doc) && t.actor && !t.hidden && (x < t.x + (t.width * g)) && (x + w > t.x) && (y < t.y + (t.height * g)) && (y + h > t.y));
    if ( there ) return { ...last, stopped: true, larger: order.indexOf(there.actor.system.size) > order.indexOf(doc.actor?.system.size), by: there.name };
    last = { ...step, n: i + 1 };
  }
  return { ...last, stopped: false, larger: false };
}

/**
 * Drive a creature back, and hurt it when something larger stops it.
 * @param {object} o   from: the pusher's token; n: squares; damage: dice; extra: more dice; perSquare: the dice once for each square moved
 * @returns {Promise<string>}  A line for the card
 */
export async function driveBack(actor, doc, { from, n, damage = "", extra = "", perSquare = false, name = "" }) {
  const them = doc.actor, half = (them.system.modifiers?.totals?.["push.half"] ?? 0) > 0, squares = half ? Math.floor(n / 2) : n;
  if ( !(squares > 0) || !from || (from.parent !== doc.parent) ) return C("holds", { name: doc.name });
  const g = doc.parent.grid.size, room = roomBehind(doc, { x: from.x + (from.width * g / 2), y: from.y + (from.height * g / 2) }, squares);
  if ( room.n ) {
    const stood = { x: doc._source.x, y: doc._source.y };
    await relay("pushToken", { uuid: doc.uuid, x: doc.x + (room.x * g), y: doc.y + (room.y * g) });
    await relay("tellCheck", { actor: them.uuid, others: [actor.uuid], keys: ["pushed"], about: { from: stood } });
  }
  const line = C((room.n === 1) ? "drivenOne" : "driven", { name: doc.name, n: room.n });
  if ( !room.larger || !damage ) return line;
  // (For each square it was moved: with none, it was not driven into anything.)
  const base = perSquare ? damage.replace(/(\d+)d/g, (all, count) => `${Number(count) * room.n}d`) : damage;
  if ( perSquare && !room.n ) return line;
  const roll = await new foundry.dice.Roll(readyDice([base, extra].filter(Boolean).join(" + "), formulaData({ system: actor.system, classes: actor.itemTypes.class ?? [], talents: [] }))).evaluate();
  await roll.toMessage({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), flavor: foundry.utils.escapeHTML(C("struck", { name: doc.name, what: room.by || C("wall"), power: name })) });
  const { harm } = await import("./deeds.mjs");
  await harm(doc, roll.total, actor, name);
  return `${line} ${C("hurt", { n: roll.total })}`;
}
