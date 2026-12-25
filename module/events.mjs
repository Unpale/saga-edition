/**
 * What has happened lately in a combat: who attacked, missed or damaged whom, and when each
 * combatant's turns began. Rules that speak of "since your last turn" are checked against it.
 *
 * Each combatant carries the log of what its own creature did, as flags, so whoever owns the creature
 * can write it. Nothing here knows any rule by name: it only answers questions about the log.
 */
import { entryFor } from "./leading.mjs";

const ID = "saga-edition";

/** A moment of the combat as one number that grows: later moments are larger. */
export const stampOf = combat => (combat.round * 1000) + (combat.turn ?? 0);

/**
 * The started fight a creature is in: the one on screen first, then any other. (Right after a change to a fight the one on screen is
 * not to be had for a moment whenever it is not the world's active one, so it is looked for by the creature.)
 */
const running = actor => {
  const on = [game.combat, ...(game.combats ?? [])].filter(c => c?.started);
  return (actor ? on.find(c => !!entryFor(c, actor)) : null) ?? on[0] ?? null;
};
const entryOf = (combat, actor) => entryFor(combat, actor);

/**
 * Remember that a creature did something to others.
 * @param {Actor} actor
 * @param {"attack"|"miss"|"damage"} type   "attack" is an attack that hit
 * @param {Actor[]} targets
 */
export async function logEvent(actor, type, targets) {
  const combat = running(actor), entry = entryOf(combat, actor);
  if ( !entry?.isOwner || !targets.length ) return;
  const now = stampOf(combat);
  // Three rounds back is further than any rule looks.
  const log = (entry.getFlag(ID, "log") ?? []).filter(e => e.s > now - 3000);
  for ( const target of targets ) log.push({ t: target.uuid, type, s: now, a: actor.uuid });
  await entry.setFlag(ID, "log", log);
  // (Whom it has damaged is kept for the whole fight.)
  if ( type === "damage" ) { const hurt = new Set(entry.getFlag(ID, "hurtAll") ?? []); for ( const target of targets ) hurt.add(target.uuid); await entry.setFlag(ID, "hurtAll", [...hurt]); }
}

/**
 * An attack already logged turned out otherwise (a reroll or a Force Point made a miss of a hit, or a hit of a miss): its last entry
 * on that creature is put right, so that what is asked of the log later goes by the result that stands.
 */
export async function amendEvent(actor, type, target) {
  const combat = running(), entry = entryOf(combat, actor);
  if ( !entry?.isOwner || !target ) return;
  const log = [...(entry.getFlag(ID, "log") ?? [])];
  const at = log.findLastIndex(e => (e.t === target.uuid) && ["attack", "miss"].includes(e.type) && ((e.a ?? actor.uuid) === actor.uuid));
  if ( at < 0 ) return logEvent(actor, type, [target]);
  if ( log[at].type === type ) return;
  log[at] = { ...log[at], type };
  await entry.setFlag(ID, "log", log);
}

/** Whether a creature has damaged another at any time in the fight now under way. */
export function damagedThisFight(actor, them) {
  const combat = running(actor), entry = entryOf(combat, actor);
  return !!entry && (entry.getFlag(ID, "hurtAll") ?? []).includes(them?.uuid);
}

/* -------------------------------------------- */
/*  What marking a creature asks                */
/* -------------------------------------------- */

/** What an effect may ask of the creature it is put on (its `markNeeds`). */
export const MARK_NEEDS = ["damaged", "hit", "inSight", "beyondPointBlank", "noCover"];

/** Those of an effect's conditions that are known not to hold. What cannot be told (no fight, no map) is not held against it. */
export const markUnmet = (needs, facts) => [...(needs ?? [])].filter(n => MARK_NEEDS.includes(n) && (facts?.[n] === false));

/**
 * What is known of a creature another would mark: whether that one has damaged it, and whether its last attack on it hit, since its
 * own latest turn began, from the log; sight, cover and distance are the caller's, from the map.
 * @returns {{damaged?: boolean, hit?: boolean}}
 */
export function markFacts(actor, them) {
  const combat = running(actor), mine = entryOf(combat, actor);
  if ( !mine || !them ) return {};
  const since = (mine.getFlag(ID, "turns") ?? {}).now ?? -1;
  const log = (mine.getFlag(ID, "log") ?? []).filter(e => (e.t === them.uuid) && (e.s >= since) && ((e.a ?? actor.uuid) === actor.uuid));
  const struck = log.filter(e => ["attack", "miss"].includes(e.type));
  return { damaged: log.some(e => e.type === "damage"), hit: !!struck.length && (struck.at(-1).type === "attack") };
}

/** A combatant's turn begins: remember when, and when the one before began. */
export async function markTurn(combat) {
  const entry = combat.combatant;
  if ( !entry ) return;
  const turns = entry.getFlag(ID, "turns") ?? {};
  await entry.setFlag(ID, "turns", { last: turns.now ?? null, now: stampOf(combat) });
}

/**
 * What the log says about an attacker and their target, as circumstances modifiers can be tied to.
 * "Lately" is since the attacker's last turn ended: on their own turn, after the turn before it began.
 * @returns {string[]}
 */
export function recentCircumstances(actor, them) {
  const combat = running(actor), mine = entryOf(combat, actor), theirs = entryOf(combat, them);
  if ( !mine || !theirs ) return [];
  const turns = mine.getFlag(ID, "turns") ?? {};
  const since = ((combat.combatant === mine) ? turns.last : turns.now) ?? -1;
  const logOf = entry => (entry.getFlag(ID, "log") ?? []).filter(e => e.s > since);
  // Whoever did it: the combatant, or a follower on its turn.
  const did = (e, who, entry) => (e.a ?? entry.actor?.uuid) === who.uuid;
  const side = entry => entry.token?.disposition;
  const allies = combat.combatants.filter(c => (c !== mine) && c.actor && (side(c) === side(mine)));
  const all = combat.combatants.contents.flatMap(c => logOf(c).map(e => ({ ...e, by: c })));
  const keys = [];
  const struck = e => (e.type === "attack") || (e.type === "miss");
  if ( !logOf(theirs).some(e => struck(e) && did(e, them, theirs) && (e.t === actor.uuid)) ) keys.push("targetNotAttackedMe");
  if ( !all.some(e => struck(e) && (e.t === them.uuid)) ) keys.push("targetNotAttackedLately");
  const hurt = all.filter(e => (e.type === "damage") && (e.t === them.uuid));
  if ( hurt.length ) keys.push("targetDamagedLately");
  const helpers = new Set(hurt.filter(e => allies.includes(e.by)).map(e => e.by.id)).size;
  if ( helpers ) keys.push("targetDamagedByAlly");
  // (How many of them, for what counts each.)
  keys.helpers = helpers;
  if ( logOf(theirs).some(e => (e.type === "damage") && did(e, them, theirs) && allies.some(c => c.actor.uuid === e.t)) ) keys.push("targetDamagedAlly");
  // The attacker's last attack on this target, this turn or the one before, was a miss.
  const own = (mine.getFlag(ID, "log") ?? []).filter(e => struck(e) && did(e, actor, mine) && (e.t === them.uuid) && (e.s >= (turns.last ?? -1)));
  if ( own.length && (own.at(-1).type === "miss") ) keys.push("missedTargetLately");
  return keys;
}
