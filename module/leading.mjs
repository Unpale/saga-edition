/**
 * Who leads whom, and whose actions a follower spends.
 *
 * A follower is an NPC that names its leader (system.follower.leader). It has no initiative and no actions of its
 * own: it acts on its leader's turn. A standard action given to one follower is the leader's standard action. Any
 * other action is shared: the move action the leader takes to move lets every follower move as well, and so does
 * one given up for a follower who moves first. What was shared is kept in a ledger for the leader's turn:
 *
 *     did    how many times each deed ("walk", "draw", "recover" ...) has been paid for this turn
 *     used   how many times each of them, leader and followers, has taken part in it
 *     acted  the followers given a standard action
 *     moved  squares each follower has moved, and "free" the squares an order gave it at no further cost
 *
 * This file depends on nothing else of the system, so that everything can ask it. The pure parts touch nothing of
 * Foundry and can be tested on their own.
 */

const ID = "saga-edition";

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** The deeds followers can share in, besides a standard action. */
export const SHARED = ["walk", "run", "draw", "handle", "activate", "drop", "prone", "recover", "mode"];

/** Whether a follower may be given this action at all: any standard action, and the shared deeds. */
export function mayOrder(kind, deed) {
  return (kind === "standard") || SHARED.includes(deed) || String(deed ?? "").startsWith("vehicle:");
}

export const freshLed = () => ({ did: {}, used: {}, acted: {}, moved: {}, free: {} });

/** How many of the leader's actions this deed still costs, for one of them. A deed with no name is never shared. */
export function orderNeed(led, who, deed, times = 1) {
  if ( !deed ) return times;
  return Math.max(0, (led.used?.[who]?.[deed] ?? 0) + times - (led.did?.[deed] ?? 0));
}

/** The deed was done: `paid` of the leader's actions went into it. */
export function noteOrder(led, who, deed, times = 1, paid = 0) {
  if ( !deed ) return led;
  return { ...led, did: { ...led.did, [deed]: (led.did?.[deed] ?? 0) + paid },
    used: { ...led.used, [who]: { ...led.used?.[who], [deed]: (led.used?.[who]?.[deed] ?? 0) + times } } };
}

/**
 * A charge includes its movement: what one of them walked is given back, as far as nobody else walked on it.
 * @returns {{led: object, back: number}}  back: how many of the leader's actions are freed again
 */
export function unwalk(led, who) {
  const mine = led.used?.[who]?.walk ?? 0, did = led.did?.walk ?? 0;
  const others = Math.max(0, ...Object.entries(led.used ?? {}).filter(([id]) => id !== who).map(([, u]) => u.walk ?? 0));
  const left = Math.min(did, Math.max(others, did - mine));
  return { led: { ...led, did: { ...led.did, walk: left }, used: { ...led.used, [who]: { ...led.used?.[who], walk: 0 } }, moved: { ...led.moved, [who]: 0 } }, back: did - left };
}

/** How many moves this many squares take, some of them free. */
export function movesFor(squares, speed, free = 0) {
  return Math.max(0, Math.ceil((squares - free) / Math.max(1, speed)));
}

/** Base attack bonus of a follower at a level. */
export function followerBab(progression, level) {
  return (progression === "full") ? level : Math.floor((level * 3) / 4);
}

/**
 * A leader's levels, read from what is stored: the leader may not have been worked out yet when its followers are.
 * @param {object} system    The leader's stored data: { level, progression }
 * @param {Map<string, {levels: number, nonheroic: boolean}>} classes   By id
 */
export function leaderLevels(system, classes) {
  const rows = (system?.progression ?? []).map(row => classes.get(row.classId)).filter(Boolean);
  if ( rows.length ) return { level: rows.length, heroic: rows.filter(c => !c.nonheroic).length };
  const held = [...classes.values()].filter(c => c.levels > 0);
  if ( !held.length ) return { level: system?.level ?? 0, heroic: system?.level ?? 0 };
  const sum = list => list.reduce((total, c) => total + c.levels, 0);
  return { level: sum(held), heroic: sum(held.filter(c => !c.nonheroic)) };
}

/* -------------------------------------------- */

/** The actor a follower follows. Null: it follows nobody (any more). */
export function leaderOf(actor) {
  const f = actor?.system?.follower;
  if ( !f?.leader || f.released ) return null;
  try { return fromUuidSync(f.leader) ?? null; } catch { return null; }
}

/** The followers of an actor, the dead among them too. */
export function followersOf(actor) {
  if ( !actor || !globalThis.game?.actors ) return [];
  return game.actors.filter(a => (a.type === "npc") && a.system.follower?.leader && !a.system.follower.released && (a.system.follower.leader === actor.uuid));
}

/** Whoever owns a droid that is run as a piece of equipment (protocol.mjs). Null: it is nobody's, or a character of its own. */
export function commanderOf(actor) {
  const p = actor?.system?.protocol;
  if ( !p?.on || !p.master ) return null;
  try { return fromUuidSync(p.master) ?? null; } catch { return null; }
}

/** What an action of a simple droid's own costs whoever orders it, in swift actions: up to two swift, a move or a standard action one, more than that two. */
export const swiftsFor = (kind, times = 1) => (kind === "swift") ? ((times > 2) ? 2 : 1) : (kind === "fullRound") ? 2 : Math.max(1, times);

/** Everyone who may order a simple droid about, its owner first. */
export function commandersOf(actor) {
  const p = actor?.system?.protocol;
  if ( !p?.on ) return [];
  return [p.master, ...p.also].map(uuid => { try { return uuid ? fromUuidSync(uuid) : null; } catch { return null; } }).filter(Boolean);
}

/** The simple droids an actor may give orders to; with `own`, only those that are its own. */
export function commandedBy(actor, { own = false } = {}) {
  if ( !actor || !globalThis.game?.actors ) return [];
  return game.actors.filter(a => a.system.protocol?.on && ((a.system.protocol.master === actor.uuid) || (!own && a.system.protocol.also.includes(actor.uuid))));
}

/** Whoever trains an apprentice (a Padawan). Null: nobody, or it has been knighted. */
export function masterOf(actor) {
  const a = actor?.system?.apprentice;
  if ( !a?.master || a.knighted ) return null;
  try { return fromUuidSync(a.master) ?? null; } catch { return null; }
}

/** Those an actor trains; and, asked for, those they have trained to knighthood. */
export function apprenticesOf(actor, { knighted = false } = {}) {
  if ( !actor || !globalThis.game?.actors ) return [];
  return game.actors.filter(a => a.system.apprentice?.master && (a.system.apprentice.master === actor.uuid) && (knighted || !a.system.apprentice.knighted));
}

/** A leader's levels, now. */
export function levelsOf(leader) {
  const source = leader?._source?.system ?? {};
  const classes = new Map((leader?.items ?? []).filter(i => i.type === "class").map(i => [i.id, { levels: i._source.system.levels ?? 0, nonheroic: !!i._source.system.nonheroic }]));
  return leaderLevels(source, classes);
}

const craftOf = actor => { try { const uuid = actor?.flags?.[ID]?.vehicle, v = uuid ? fromUuidSync(uuid) : null; return (v?.type === "vehicle") ? v : null; } catch { return null; } };
/** The actors at a vehicle's stations. */
export const crewOf = actor => (actor?.type !== "vehicle") ? [] : [...new Set(actor.system.stations.map(st => { try { return st.actor ? fromUuidSync(st.actor) : null; } catch { return null; } }).filter(a => a && (a.type !== "vehicle")))];

/** The vehicle an actor is aboard of. Null: none. */
export const vehicleOf = craftOf;

/** Whoever acts when this actor's turn comes: itself, its followers, the crew of a vehicle, or the vehicle it pilots. */
export function groupOn(actor) {
  if ( !actor ) return [];
  const craft = craftOf(actor);
  const flies = craft?.system.stations.some(st => (st.role === "pilot") && (st.actor === actor.uuid)) ? [craft] : [];
  return [...new Set([actor, ...followersOf(actor), ...commandedBy(actor, { own: true }), ...crewOf(actor), ...flies])];
}

/** An actor's combatant in a combat: its own, or its leader's when it is a follower. */
export function entryFor(combat, actor) {
  if ( !combat || !actor ) return null;
  const own = combat.combatants.find(c => c.actor === actor);
  if ( own ) return own;
  const leader = leaderOf(actor) ?? commanderOf(actor);
  return leader ? (combat.combatants.find(c => c.actor === leader) ?? null) : null;
}

/** Everyone in a fight: the combatants, their followers, and the crews and vehicles that act on their turns. */
export function fighters(combat) {
  const own = combat.combatants.map(c => c.actor).filter(Boolean);
  return new Set([...own, ...own.flatMap(groupOn)]);
}

/** A follower's token on a scene. */
export function tokenOn(actor, scene) {
  return scene?.tokens?.find(t => (t.actor === actor) || (t.actorId === actor?.id)) ?? null;
}

const nested = (base, leader) => base.getFlag(ID, "led")?.[leader.id];

/** The ledger of a leader's turn. */
export const ledOf = (base, leader) => ({ ...freshLed(), ...(nested(base, leader) ?? {}) });

/** Keep it. */
export const setLed = (base, leader, led) => base.setFlag(ID, "led", { [leader.id]: led });
