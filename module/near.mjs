/**
 * Bonuses decided by who stands near: "+1 to Reflex Defense for each ally beside you", "while an ally is within 10
 * squares". A modifier says whom it counts (nearWho), how far (nearSquares), whether each of them adds its amount
 * (nearEach), the most it can come to (nearMax), and whether only those with the same talent or feat count (nearSame).
 *
 * They are measured on the map whenever a creature's numbers are worked out, and again each time a token moves. With no
 * map to measure on, nothing is claimed: the modifier stays a reminder in words.
 */
import { spaceOf, sameFloor, throughRect, wallCoverKind } from "./cover.mjs";
import { squaresApart } from "./threat.mjs";
import { masterOf, levelsOf, vehicleOf } from "./leading.mjs";
import { SAGA } from "./config.mjs";
import { tokenIn } from "./standing.mjs";

/**
 * How many of those that stand about count for one modifier.
 * @param {object} m          The modifier
 * @param {string} name       The item it is on
 * @param {object} me         { space, side }
 * @param {object[]} others   Each: { space, side, out, has: (name) => boolean }
 */
export function countNear(m, name, me, others, grid, giver = "") {
  const friend = o => o.side === me.side;
  return others.filter(o => !o.out && ((m.nearWho === "any") || ((m.nearWho === "enemy") ? !friend(o) : friend(o)))
    && (squaresApart(me.space, o.space, grid) <= m.nearSquares) && (!m.nearSame || o.has(name)) && (!m.nearOnly || o.is?.(m.nearOnly, giver))).length;
}

/** Where a token is going to be: one that moves is drawn on the way there for a while. */
export const placeOf = t => ({ ...spaceOf(t), x: t._source?.x ?? t.x, y: t._source?.y ?? t.y });

/** Working out one creature can ask about another, whose own numbers may not be worked out yet: never twice round. */
let busy = false;

/** Whether a token is of the squad somebody leads in this fight, or its leader. */
const inSquad = (t, leader) => { if ( t.actor?.uuid === leader ) return true; let had = null; try { had = fromUuidSync(leader)?.flags?.["saga-edition"]?.squad; } catch { return false; } return !!had && (had.fight === game.combat?.id) && had.who.includes(t.id); };

/** The counter for one actor: (modifier, item) => number, or null when there is no map to measure on. */
export function nearOf(actor) {
  if ( busy || !actor || !globalThis.canvas?.ready ) return null;
  const token = tokenIn(actor);
  const scene = token?.parent;
  if ( !scene?.tokens ) return null;
  let others = null;
  return (m, item) => {
    busy = true;
    try {
      others ??= scene.tokens.filter(t => (t !== token) && !t.hidden && sameFloor(token, t)).map(t => ({ space: placeOf(t), side: t.disposition,
        get out() { return !!t.actor?.statuses?.has("dead") || !!t.actor?.statuses?.has("unconscious"); },
        has: name => !!t.actor?.items?.some(i => i.name === name),
        is: (what, giver) => (what === "giver") ? (!!giver && (t.actor?.uuid === giver)) : (what === "squad") ? inSquad(t, giver || actor.uuid) : (what === "minion") ? (t.actor?.flags?.["saga-edition"]?.minionOf === actor.uuid) : (what === "lightsaber") ? !!t.actor?.items?.some(i => (i.type === "weapon") && i.system.lightsaber && (i.system.carry === "held"))
          : (what === "darker") ? ((t.actor?.system?.darkSide ?? 0) >= (actor.system.darkSide ?? 0)) : true }));
      return countNear(m, item.name, { space: placeOf(token), side: token.disposition }, others, scene.grid.size, item.giver ?? "");
    }
    catch ( err ) { console.error(err); return null; }
    finally { busy = false; }
  };
}

/** What an apprentice's master adds to its defenses while they are close: { name, bonus }. Null: no master near. */
export function guardOf(actor) {
  const master = masterOf(actor);
  if ( !master || master.statuses?.has("dead") ) return null;
  const guard = { name: master.name, bonus: levelsOf(master).heroic }, craft = vehicleOf(actor);
  if ( craft && (craft === vehicleOf(master)) ) return guard;
  return besideMaster(actor, SAGA.apprentice.within) ? guard : null;
}

/** Whether an apprentice's master stands within so many squares of it. */
export function besideMaster(actor, squares) {
  const master = masterOf(actor);
  if ( !master || !globalThis.canvas?.ready ) return false;
  const token = tokenIn(actor), scene = token?.parent;
  return !!scene?.tokens?.some(t => t.actorLink && (t.actorId === master.id) && sameFloor(token, t) && (squaresApart(placeOf(token), placeOf(t), scene.grid.size) <= squares));
}

/** Whether anything of a creature's asks about a wall beside it. */
export const wallWatched = actor => [...(actor?.items ?? [])].some(i => (i.system?.modifiers ?? []).some(m => [...(m.state ?? []), ...(m.stateAny ?? [])].includes("besideWall")));

/** Whether a creature stands next to a wall, a closed door or a low barrier on its scene. */
export function besideWall(actor, token = tokenIn(actor)) {
  const scene = token?.parent;
  if ( !scene?.walls?.size ) return false;
  const g = scene.grid.size, p = placeOf(token), half = g / 2, box = { x: p.x - half + 1, y: p.y - half + 1, w: p.w + g - 2, h: p.h + g - 2 };
  return scene.walls.some(w => wallCoverKind(w) && throughRect({ x: w.c[0], y: w.c[1] }, { x: w.c[2], y: w.c[3] }, box));
}

/** What allies lend an attack on a creature they stand next to, however far off the attacker is: { value, label }, one of a name. */
export function besideNotes(actor, target, when = []) {
  const at = t => tokenIn(t), me = at(actor), them = at(target), scene = me?.parent;
  if ( !scene || (them?.parent !== scene) ) return [];
  const wanted = ["attack.all", when.includes("melee") ? "attack.melee" : "attack.ranged"], names = new Map();
  for ( const t of scene.tokens ) {
    if ( !t.actor || (t === me) || (t === them) || t.hidden || (t.disposition !== me.disposition) || t.actor.system.helpless || !sameFloor(t, them) ) continue;
    if ( squaresApart(placeOf(t), placeOf(them), scene.grid.size) > 1 ) continue;
    for ( const item of t.actor.items ) for ( const m of item.system.modifiers ?? [] )
      if ( m.lentBeside && m.value && wanted.includes(m.target) && !t.actor.system.suspended?.has?.(item.id) ) names.set(item.name, { value: m.value, label: item.name });
  }
  return [...names.values()];
}

/**
 * What one attacked does to the attack roll of an enemy near it (a reputation that frightens): of its own lines, those that count for this
 * attacker. them: { heroic: its heroic level }, me: { level, apart: squares between the two }. One of a name.
 */
export function foeLines(items, me, them) {
  const names = new Map();
  for ( const item of items ?? [] ) for ( const m of item.system.modifiers ?? [] )
    if ( (m.target === "foe.attack") && m.value && (!(m.within > 0) || (me.apart <= m.within)) && (!m.foeLower || (me.level <= them.heroic)) ) names.set(item.name, { value: m.value, label: item.name });
  return [...names.values()];
}
export function foeNotes(from, on) {
  const me = from?.actor, them = on?.actor;
  if ( !me || !them || (from.parent !== on.parent) || (from.disposition === on.disposition) || them.system.helpless ) return [];
  return foeLines([...them.items].filter(i => !them.system.suspended?.has?.(i.id) && !(i.system.activatable && !i.system.active)), { level: me.system.level ?? 0, apart: squaresApart(placeOf(from), placeOf(on), on.parent.grid.size) }, { heroic: levelsOf(them).heroic });
}

/** Called once, at init: whoever such a modifier touches is worked out again when somebody moves. */
export function registerNear() {
  let soon = null;
  const stirred = new Set();
  const again = doc => { if ( doc?.parent?.tokens ) stirred.add(doc.parent); clearTimeout(soon); soon = setTimeout(() => {
    // (On every scene that was touched since: a creature on a scene this client does not view is worked out again too.)
    const scenes = new Set([canvas?.scene, ...stirred].filter(Boolean)); stirred.clear();
    for ( const actor of new Set([...scenes].flatMap(s => [...s.tokens]).map(t => t.actor).filter(a => a?.system?.hasNear)) ) {
      const was = JSON.stringify([actor.system.modifiers?.totals, actor.system.dr]);
      actor.reset();
      if ( JSON.stringify([actor.system.modifiers?.totals, actor.system.dr]) !== was ) for ( const app of Object.values(actor.apps ?? {}) ) app.render();
    }
  }, 120); };
  Hooks.on("updateToken", (token, changed) => { if ( ["x", "y", "disposition", "hidden"].some(k => k in changed) ) again(token); });
  for ( const hook of ["createWall", "updateWall", "deleteWall", "createToken", "deleteToken", "canvasReady"] ) Hooks.on(hook, again);
}
