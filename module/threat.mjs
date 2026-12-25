/**
 * Reach, the squares a creature threatens, and what provokes an attack of opportunity.
 *
 *   - A creature threatens every square within its reach while it is armed with a melee weapon, a
 *     natural weapon, or a ranged weapon that can make attacks of opportunity (pistols, a carbine with
 *     its stock folded). Unarmed, it threatens only with a rule that says so (Martial Arts I).
 *   - A flat-footed creature makes no attacks of opportunity, unless a rule lets it (Combat Reflexes).
 *   - Moving out of a threatened square provokes one. So does an action that lets the guard down in a
 *     threatened square: aiming, loading, picking something up, getting out a stored item, an unarmed
 *     attack by someone untrained in it.
 *   - One attack of opportunity a round, or one plus the Dexterity modifier with Combat Reflexes.
 *
 * The system says when one is provoked; whether to take it is the player's call. It cannot tell a
 * withdrawal, a tumble or a forced move from an ordinary one, so the notice says so.
 *
 * The pure parts touch nothing of Foundry and can be tested on their own.
 */
import { wentSomewhere, placesLeft } from "./ground.mjs";
import { SAGA } from "./config.mjs";
import { spaceOf, sameFloor } from "./cover.mjs";
import { entryFor, leaderOf } from "./leading.mjs";
import { tokenIn } from "./standing.mjs";

const ID = "saga-edition";

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/**
 * How many squares apart two spaces are: next to each other is 1 (corner to corner too), sharing a square is 0. Beyond that every
 * diagonal step counts as two squares, as the rules count along a diagonal: so many across and so many down are added.
 * Spaces are { x, y, w, h } in pixels.
 */
export function squaresApart(a, b, grid) {
  const off = gap => (gap < -1e-6) ? 0 : Math.round(gap / grid) + 1;
  const across = off(Math.max(a.x - (b.x + b.w), b.x - (a.x + a.w))), down = off(Math.max(a.y - (b.y + b.h), b.y - (a.y + a.h)));
  return (Math.max(across, down) <= 1) ? Math.max(across, down) : across + down;
}

/**
 * Whether a creature threatens the squares within its reach.
 * @param {object} o
 * @param {boolean} o.flatFooted
 * @param {boolean} o.helpless
 * @param {Set<string>|string[]} o.rules      The creature's rule flags
 * @param {{held: boolean, ranged: boolean, natural: boolean, opportunity: boolean}[]} o.weapons
 */
export function threatens({ flatFooted = false, helpless = false, rules = [], weapons = [] }) {
  const has = key => (rules instanceof Set) ? rules.has(key) : rules.includes(key);
  if ( helpless || has("threatensNothing") || (flatFooted && !has("combatReflexes")) ) return false;
  return has("martialArts") || weapons.some(w => w.natural || (w.held && (!w.ranged || w.opportunity)) || (has("concealedThreatens") && w.hidden && !w.ranged));
}

/** Whether this weapon can make an attack of opportunity at all. */
export function canOpportunity(weapon, rules = []) {
  const has = key => (rules instanceof Set) ? rules.has(key) : rules.includes(key);
  if ( !weapon ) return has("martialArts");
  if ( weapon.unarmed ) return has("martialArts") || !!weapon.natural;
  return !!weapon.natural || !weapon.ranged || !!weapon.opportunity;
}

/** Attacks of opportunity a creature may make in a round. */
export function opportunityLimit(rules = [], dexMod = 0) {
  const has = key => (rules instanceof Set) ? rules.has(key) : rules.includes(key);
  return 1 + (has("combatReflexes") ? Math.max(0, dexMod) : 0);
}

/**
 * How far one place is from another, in squares, by so many across and so many down: the next square is 1 (a corner too); beyond that
 * every diagonal step counts as two, so the two are added.
 */
export function squaresOff(across, down) {
  const a = Math.abs(across), d = Math.abs(down);
  return (Math.max(a, d) <= 1) ? Math.round(Math.max(a, d)) : Math.round(a + d);
}

/**
 * Who gets an attack of opportunity when a creature leaves a space.
 * @param {object} from     The space it leaves
 * @param {{id: string, space: object, reach: number, threatens: boolean}[]} others
 * @returns {string[]} ids
 */
export function provokedBy(from, others, grid) {
  return others.filter(o => o.threatens && (squaresApart(from, o.space, grid) <= o.reach)).map(o => o.id);
}

/* -------------------------------------------- */

const T = (key, data) => game.i18n.format(`SAGA.Threat.${key}`, data);
const escape = text => foundry.utils.escapeHTML(String(text ?? ""));

/** A creature's reach, in squares: its own, or that of a weapon in its hands if longer. */
export function reachOf(actor) {
  const held = (actor.itemTypes.weapon ?? []).filter(w => w.system.natural || (w.system.carry === "held"));
  return Math.max(actor.system.reach ?? SAGA.defaultReach, ...held.map(w => w.system.reach ?? 0));
}

/** How far a ranged weapon fit for attacks of opportunity makes its holder threaten. */
const farOf = actor => (actor.itemTypes.weapon ?? []).some(w => (w.system.carry === "held") && w.system.ranged && (w.system.opportunity || (w.system.stock === "folded"))) ? (actor.system.modifiers?.totals?.["threat.ranged"] ?? 0) : 0;

/** Whether this actor threatens the squares it reaches, right now. */
export function actorThreatens(actor) {
  const s = actor.system;
  return threatens({
    flatFooted: !!actor.statuses?.has("flatFooted"), helpless: !!s.helpless, rules: s.rules ?? new Set(),
    weapons: (actor.itemTypes.weapon ?? []).map(w => ({ held: w.system.carry === "held", hidden: !!w.system.concealed && ["carried", "worn"].includes(w.system.carry), ranged: !!w.system.ranged, natural: !!w.system.natural, opportunity: !!w.system.opportunity || (w.system.stock === "folded") }))
  });
}

/** The combatant of an actor in the fight under way, if any. */
function entryOf(actor) {
  for ( const combat of [game.combat, ...(game.combats ?? [])].filter(Boolean) ) {
    if ( !combat.started ) continue;
    const entry = entryFor(combat, actor);
    if ( entry ) return entry;
  }
  return null;
}

/** How many attacks of opportunity an actor may make in a round. One a follower makes counts as its leader's own. */
function limitOf(actor) {
  const s = (leaderOf(actor) ?? actor).system;
  return opportunityLimit(s.rules, s.abilities?.dex?.mod ?? 0);
}

/** How many attacks of opportunity a combatant has made this round. */
function usedThisRound(entry) {
  const used = entry?.getFlag(ID, "aoo");
  return (used && (used.round === entry.parent.round)) ? used.count : 0;
}

/** The attacks of opportunity a combatant has this round: how many, and how many are left. */
export const opportunitiesOf = entry => { const max = entry?.actor && actorThreatens(entry.actor) ? limitOf(entry.actor) : 0; return { max, left: Math.max(0, max - usedThisRound(entry)) }; };

/** The tokens that threaten a space and are no friends of whoever stands in it. */
export function threateners(token, space = null) {
  const scene = token.parent;
  if ( !scene ) return [];
  const grid = scene.grid.size;
  const where = space ?? spaceOf(token);
  const others = scene.tokens.filter(other => (other !== token) && other.actor && !other.hidden && !other.flags?.[ID]?.thing && (other.disposition !== token.disposition) && sameFloor(token, other)
    // (Something the mover did to it keeps it from striking at the mover.)
    && !other.actor.system.rules?.has("noOpportunities")
    && !other.actor.effects?.some(e => e.active && e.flags?.[ID]?.noOpportunityOn && (!e.flags[ID].noOpportunityBeside || (squaresApart(spaceOf(token), spaceOf(other), grid) <= 1)) && (e.flags[ID].fromActor === token.actor?.uuid)))
    .map(other => ({ id: other.id, space: spaceOf(other), reach: Math.max(reachOf(other.actor), farOf(other.actor)), threatens: actorThreatens(other.actor) }));
  return provokedBy(where, others, grid).map(id => scene.tokens.get(id));
}

/** (For the cost of a move through threatened squares: see ground.mjs.) */
globalThis.SAGA_threateners = (token, space) => threateners(token, space);

/** Say who may make an attack of opportunity, and whether they still have one this round. */
async function notice(token, by, text) {
  if ( !by.length ) return;
  const { sacrificesOf } = await import("./attacks.mjs"), { readyNow } = await import("./triggers.mjs");
  const lines = by.map(other => {
    const entry = entryOf(other.actor);
    const left = limitOf(other.actor) - usedThisRound(entry);
    return `<li>${escape(other.name)}${(entry && (left <= 0)) ? ` <em>${escape(T("spent"))}</em>` : sacrificesOf(other.actor, token.actor, readyNow)}</li>`;
  });
  return foundry.documents.ChatMessage.implementation.create({
    speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ token }),
    content: `<div class="saga-threat-card"><p><strong>${escape(T("title"))}</strong> ${escape(text)}</p><ul>${lines.join("")}</ul></div>`
  });
}

/**
 * A token moved, in a fight: whoever threatened the space it left may attack. Moving any number of
 * squares is one provoking act, so each threatener is named once for the mover's turn.
 * Run by the GM's client.
 */
export async function onTokenLeft(token, movement) {
  const entry = entryOf(token.actor);
  if ( !entry || !movement ) return;
  // Movement something gave them that provokes nothing (see triggers.mjs).
  const given = entry.getFlag(ID, "freeMove");
  if ( given?.safe && (given.left > 0) && (given.round === entry.parent.round) && (given.turn === entry.parent.turn) ) return;
  // Something on it makes its movement provoke nothing for now.
  if ( token.actor?.system?.rules?.has?.("noOpportunity") ) return;
  const stamp = `${entry.parent.round}.${entry.parent.turn}`;
  const told = entry.getFlag(ID, "provoked");
  const already = (told?.stamp === stamp) ? told.ids : [];
  // (Kept apart for each token: a leader and followers all move on one combatant's turn.)
  const key = other => (entry.tokenId === token.id) ? other.id : `${token.id}:${other.id}`;
  // Every square passed through on the way counts, not only the one it set out from.
  const by = [], at = (told?.stamp === stamp) ? { ...told.at } : {};
  // (And the square it was on as each of them could strike: where one that stops it leaves it.)
  for ( const left of placesLeft(token, movement) ) for ( const other of threateners(token, left) ) if ( !already.includes(key(other)) && !by.includes(other) ) { by.push(other); at[key(other)] = { x: left.x, y: left.y }; }
  if ( !by.length ) return;
  await entry.setFlag(ID, "provoked", { stamp, ids: [...already, ...by.map(key)], at });
  // Friends of those it provoked may have an answer of their own.
  import("./triggers.mjs").then(async T => { for ( const t of token.parent.tokens ) if ( t.actor && !by.includes(t) && (t.disposition !== token.disposition) && !t.hidden && !t.actor.system.helpless && t.actor.items.some(i => (i.system.effects ?? []).some(e => e.trigger === "foeProvokesAlly")) ) await T.tell(t.actor, token.actor, ["foeProvokesAlly"], { distance: nearestLeft(t, token, movement) }); });
  return notice(token, by, T("moved", { name: token.name }));
}

/** Something that lets the guard down was done in a threatened square. `why`: aim, load, pickUp, retrieve, unarmed. */
export async function onDistracted(actor, why) {
  const entry = entryOf(actor);
  const token = (entry?.actor === actor) ? entry.token : tokenIn(actor);
  if ( !entry || !token ) return;
  return notice(token, threateners(token), T(`did.${why}`, { name: token.name }));
}

/** Something a creature did lets some of those who threaten it strike, and no others: by their uuids. One with none left this round is not told. */
export async function provokes(token, who, why) {
  const may = threateners(token).filter(t => who.includes(t.actor?.uuid)).filter(t => { const e = entryOf(t.actor); return !e || (limitOf(t.actor) > usedThisRound(e)); });
  return may.length ? notice(token, may, T(`did.${why}`, { name: token.name })) : null;
}

/**
 * An attack of opportunity is being made: count it, and say what stands against it.
 * @param {Actor} actor
 * @param {object} weapon   { ranged, natural, opportunity, unarmed }
 * @returns {Promise<string[]>} lines for the roll's card
 */
export async function useOpportunity(actor, weapon) {
  const s = actor.system;
  const lines = [];
  if ( !canOpportunity(weapon, s.rules) ) lines.push(T(weapon?.unarmed ? "noUnarmed" : "noWeapon"));
  if ( actor.statuses?.has("flatFooted") && !s.rules?.has("combatReflexes") ) lines.push(T("flatFooted"));
  const entry = entryOf(actor);
  if ( entry?.isOwner ) {
    const limit = limitOf(actor);
    const count = usedThisRound(entry) + 1;
    await entry.setFlag(ID, "aoo", { round: entry.parent.round, count });
    lines.push(T(count > limit ? "over" : "count", { count, limit }));
  }
  return lines;
}

/** A creature withdrew from a space: those who threatened it, and their friends near, may have an answer to that. */
async function withdrew(token, movement) {
  if ( !placesLeft(token, movement).some(left => threateners(token, left).length) ) return;
  const { tell } = await import("./triggers.mjs");
  for ( const t of token.parent.tokens ) if ( t.actor && (t.disposition !== token.disposition) && !t.hidden && !t.actor.system.helpless && t.actor.items.some(i => (i.system.effects ?? []).some(e => e.trigger === "foeWithdraws")) ) await tell(t.actor, token.actor, ["foeWithdraws"], { distance: nearestLeft(t, token, movement) });
}

/** How near a creature was to another that has just moved: from the squares the mover left, not from where it stands now. */
function nearestLeft(t, token, movement) {
  const g = token.parent.grid.size, mine = spaceOf(t);
  return Math.min(...placesLeft(token, movement).map(left => squaresApart(mine, left, g)));
}

/** Whether a creature keeps those beside it from withdrawing: with a weapon of the group it was chosen for in hand, where one was chosen. */
export function holdsBack(actor) {
  if ( !actor?.system.rules?.has("stopsWithdrawal") ) return false;
  const low = x => String(x ?? "").trim().toLowerCase(), from = [...(actor.items ?? [])].filter(i => i.system.rules?.has?.("stopsWithdrawal"));
  return !from.length || from.some(i => !low(i.system.weaponGroup) || (actor.itemTypes?.weapon ?? []).some(w => (w.system.natural || (w.system.carry === "held")) && [w.system.group, w.name].some(n => low(n) === low(i.system.weaponGroup))));
}

/** Wire the notices. Called once, at init. */
export function registerThreat() {
  Hooks.on("moveToken", (token, movement, options) => {
    // Pushed, it has not moved; withdrawing, it gives nobody an opening, but is told of to whoever answers that.
    if ( !game.users.activeGM?.isSelf || options?.sagaPushed || !wentSomewhere(movement) ) return;
    const how = movement.passed.waypoints.at(-1).action;
    if ( how === "displace" ) return;
    if ( (how === "sagaWithdraw") && !placesLeft(token, movement).some(left => threateners(token, left).some(t => holdsBack(t.actor))) ) return withdrew(token, movement);
    onTokenLeft(token, movement);
  });
}
