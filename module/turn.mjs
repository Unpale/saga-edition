/**
 * The actions of a turn.
 *
 * On their turn a character has a standard action, a move action and a swift action, in any order.
 * A move or swift action may be taken in place of the standard action, and a swift action in place of
 * the move action, never the other way round. A full-round action takes all three. In a surprise round
 * a character has a single action: standard, move or swift.
 *
 * What is left of a turn is kept on the combatant. Things that take an action spend it by themselves;
 * the bar on the screen (hud.mjs) and the sheet show what is left and let it be corrected by hand. It is kept to
 * inform: nothing is ever refused, or asked about, because the actions for it are used up.
 *
 * The pure parts touch nothing of Foundry and can be tested on their own.
 */
import { squaresOf } from "./ground.mjs";
import { SAGA } from "./config.mjs";
import { actionFor } from "./modifiers.mjs";
import { entryFor, leaderOf, followersOf, ledOf, setLed, orderNeed, noteOrder, unwalk, movesFor, mayOrder, commandersOf, swiftsFor } from "./leading.mjs";

const ID = "saga-edition";
export const SLOTS = ["standard", "move", "swift"];

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** The actions a turn starts with. In a surprise round: one action, which may be taken as a move or a swift action. */
export function freshActions({ surprise = false, quick = false } = {}) {
  return surprise ? { standard: 1, move: 0, swift: quick ? 1 : 0, free: 0, moving: false, single: true, moved: 0 }
    : { standard: 1, move: 1, swift: 1, free: 0, moving: false, single: false, moved: 0 };
}

/** Swift actions something gives for checks of one skill alone (a droid's subprocessor, `extraSwift` with its chosen skill): added to a fresh turn and kept as tied. */
export function withTied(pool, skills = []) {
  return (!skills.length || pool.single) ? pool : { ...pool, swift: pool.swift + skills.length, extra: { ...pool.extra, swift: (pool.extra?.swift ?? 0) + skills.length }, tied: [...skills] };
}
/** Whether taking a swift action now would use one that is tied to a skill for something else: what is left after it is fewer than the tied ones. */
export const tiedMisused = (after, tied = [], targets = []) => (tied.length > 0) && ((after.swift ?? 0) < tied.length) && !tied.some(k => targets.includes(`skill.${k}`));

/** The slots an action of this kind may be taken from, best first. */
const FROM = { standard: ["standard"], move: ["move", "standard"], swift: ["swift", "move", "standard"] };

/**
 * Take an action from what is left of the turn.
 * @param {object} pool   What is left: { standard, move, swift, ... }
 * @param {string} kind   "standard", "move", "swift" or "fullRound". Anything else costs nothing.
 * @param {number} [times] How many of them ("two swift actions")
 * @returns {{ok: boolean, pool: object, took: string[]}}  ok false: not enough left, and the pool is unchanged
 */
export function spendAction(pool, kind, times = 1) {
  const next = { ...pool };
  const took = [];
  if ( kind === "fullRound" ) {
    // All of the turn: nothing of it may have been used, and a surprise round has no room for one.
    if ( pool.single || !SLOTS.every(slot => pool[slot] >= 1) ) return { ok: false, pool, took };
    for ( const slot of SLOTS ) { next[slot] = 0; took.push(slot); }
    next.moving = false;
    return { ok: true, pool: next, took };
  }
  if ( !FROM[kind] ) return { ok: true, pool, took };
  for ( let i = 0; i < Math.max(1, times); i++ ) {
    const slot = FROM[kind].find(s => next[s] >= 1);
    if ( !slot ) return { ok: false, pool, took: [] };
    next[slot] -= 1;
    took.push(slot);
  }
  next.moving = false;
  return { ok: true, pool: next, took };
}

/**
 * The token moved. Movement that goes on is one move action; movement taken up again after something
 * else was done is another.
 * @returns {{ok: boolean, pool: object, took: string[]}}
 */
export function spendMovement(pool) {
  if ( pool.moving ) return { ok: true, pool, took: [] };
  const spent = spendAction(pool, "move");
  if ( !spent.ok ) return spent;
  return { ok: true, pool: { ...spent.pool, moving: true, movedFrom: spent.took[0] }, took: spent.took };
}

/** What is left of a turn once it is over but for some kinds of action: nothing, or (with "swift" allowed) so many swift actions. */
export function turnOver(pool, why, may = []) {
  const swift = may.includes("swift") ? SLOTS.reduce((n, slot) => n + (pool[slot] ?? 0), 0) : 0;
  return { ...pool, standard: 0, move: 0, swift, moving: false, over: { why, may: [...may] } };
}

/**
 * Whether the last stretch of a path runs in one straight line. `points`: where the token went this turn, in order, each with what
 * getting there cost; `need`: how much of that cost, counted back from the end, the stretch is. Null: the path does not tell.
 */
export function straightStretch(points, need) {
  if ( !(need > 0) || ((points?.length ?? 0) < 2) ) return null;
  let at = points.length - 1, cost = 0;
  while ( (at > 0) && (cost < need - 1e-6) ) { cost += Number(points[at].cost) || 0; at--; }
  if ( cost < need - 1e-6 ) return null;
  const line = points.slice(at), a = line[0], b = line.at(-1), dx = b.x - a.x, dy = b.y - a.y, long = Math.hypot(dx, dy);
  if ( !long ) return false;
  // Every point on the line from the first to the last, and each no nearer the start than the one before it.
  let far = -1;
  for ( const p of line ) { const off = Math.abs(((p.x - a.x) * dy) - ((p.y - a.y) * dx)) / long, along = (((p.x - a.x) * dx) + ((p.y - a.y) * dy)) / long; if ( (off > 1) || (along < far - 1e-6) ) return false; far = along; }
  return true;
}

/** Whether a way through these points leaves the straight line from the first to the last. */
export function bentPath(points) {
  const line = (points ?? []).filter(Boolean);
  if ( line.length < 3 ) return false;
  const a = line[0], b = line.at(-1), dx = b.x - a.x, dy = b.y - a.y, long = Math.hypot(dx, dy);
  if ( !long ) return true;
  return line.some(p => (Math.abs(((p.x - a.x) * dy) - ((p.y - a.y) * dx)) / long) > 1);
}

/** The actions something keeps a creature from, of those not had in spite of it: `blocked` is { slot: why }, `pool.freed` what the GM gave back. */
export const shutSlots = (pool, blocked = {}) => SLOTS.filter(slot => blocked[slot] && (pool.freed?.[slot] !== blocked[slot]));

/**
 * Take an action when some of the turn's actions are shut: only what is left open is there to take from (a standard action left to it
 * may still be taken as a move or a swift one). The shut ones stay in the pool as they were, to be shown as barred.
 */
export function spendBarred(pool, kind, times, shut) {
  const open = { ...pool, ...Object.fromEntries(shut.map(slot => [slot, 0])) }, spent = spendAction(open, kind, times);
  return spent.ok ? { ...spent, pool: { ...spent.pool, ...Object.fromEntries(shut.map(slot => [slot, pool[slot] ?? 0])) } } : { ok: false, pool, took: [] };
}

/** A charge is one standard action that includes its movement: the move actions that movement took are given back (at most so many). */
export function refundMovement(pool, most = Infinity) {
  const slots = [pool.movedFrom ?? []].flat().slice(0, most);
  if ( !slots.length ) return pool;
  const next = { ...pool, moving: false };
  for ( const slot of slots ) next[slot] = (next[slot] ?? 0) + 1;
  delete next.movedFrom;
  return next;
}

/**
 * The token has moved this many squares this turn, counting what the ground costs. Movement that goes on
 * is one stretch; a stretch takes one move action for each time it covers the creature's speed.
 * Movement taken up again after something else was done is a new stretch.
 * @param {object} pool    What is left of the turn
 * @param {number} moved   Squares moved this turn in all, by cost
 * @param {number} speed   Squares one move action covers
 * @param {number} [credit] Moves already paid for: a follower walked first, on an action the leader now walks on too
 * @returns {{ok: boolean, pool: object, took: number, credited: number}}  ok false: more was moved than the actions left allow
 */
export function chargeMovement(pool, moved, speed, credit = 0) {
  let took = 0, credited = 0;
  let next = { ...pool };
  if ( !next.moving ) Object.assign(next, { segStart: next.moved ?? 0, segMoves: 0, movedFrom: [], moving: true });
  next.moved = moved;
  const needed = Math.max(1, Math.ceil((moved - next.segStart) / Math.max(1, speed)));
  let ok = true;
  while ( next.segMoves < needed ) {
    took++;
    if ( credited < credit ) { credited++; next = { ...next, segMoves: next.segMoves + 1 }; continue; }
    const spent = spendAction(next, "move");
    if ( !spent.ok ) { ok = false; took--; break; }
    next = { ...spent.pool, moving: true, segMoves: next.segMoves + 1, movedFrom: [...(next.movedFrom ?? []), spent.took[0]] };
  }
  return { ok, pool: next, took, credited };
}

/**
 * What it takes to move a thing from where it is to somewhere else on the body or off it.
 * @param {string} from     held, worn, carried, stowed, dropped
 * @param {string} to
 * @param {object} [o]
 * @param {boolean} [o.weapon]     The thing is a weapon: it is drawn and holstered
 * @param {boolean} [o.quickDraw]  The character draws and holsters weapons as a swift action
 * @param {string} [o.draw]        The action drawing or holstering this very weapon takes, where a part of it says (drawOf)
 * @param {object} [o.costs]       SAGA.carryActions
 * @returns {{action: string, provokes: boolean, what: string}}  action "": nothing; "none": not something done in a fight
 */
export function carryAction(from, to, { weapon = false, quickDraw = false, draw = "", costs = SAGA.carryActions } = {}) {
  if ( from === to ) return { action: "", provokes: false, what: "" };
  if ( (from === "worn") || (to === "worn") ) return { action: "none", provokes: false, what: "wear" };
  if ( to === "dropped" ) return { action: costs.drop, provokes: false, what: "drop" };
  if ( from === "dropped" ) return { action: costs.pickUp, provokes: true, what: "pickUp" };
  // Out of a closed container: one move action to open it, one to get the thing.
  if ( from === "stowed" ) return { action: costs.retrieve, times: 2, provokes: true, what: "retrieve" };
  if ( to === "stowed" ) return { action: costs.stow, provokes: false, what: "stow" };
  if ( weapon && draw && ((from === "held") !== (to === "held")) ) return { action: draw, provokes: false, what: to === "held" ? "draw" : "holster" };
  if ( weapon ) return { action: quickDraw ? costs.quickDraw : (to === "held" ? costs.draw : costs.holster), provokes: false, what: to === "held" ? "draw" : "holster" };
  return { action: costs.handle, provokes: false, what: "handle" };
}

/** The action drawing or holstering this very weapon takes, where a part of it says so (a line `action.draw` tied to it); "": as any weapon. */
export const drawOf = (actor, item) => (actor?.system?.modifiers?.reminders ?? []).filter(r => (r.target === "action.draw") && r.action && (r.weapons ?? []).includes(`id:${item.id}`.toLowerCase())).sort((a, b) => ["free", "swift", "move"].indexOf(a.action) - ["free", "swift", "move"].indexOf(b.action))[0]?.action ?? "";

/**
 * What was used, and what for: kept beside the pool, to be shown and to be undone. Compares two states of it: each action
 * gone is written down, each one given back strikes out the last of its kind. `back`: how what was done is put back when it is undone
 * ({ id, item, to, set }: the item that was moved, where it went, and what of it to set as it was).
 */
export function noted(was, now, what = "", back = null) {
  let log = [...(was.log ?? [])];
  for ( const slot of SLOTS ) {
    const n = (was[slot] ?? 0) - (now[slot] ?? 0);
    for ( let i = 0; i < n; i++ ) log.push({ s: slot, w: what, ...(back ? { b: back } : {}) });
    for ( let i = 0; i > n; i-- ) { const at = log.findLastIndex(l => l.s === slot); if ( at >= 0 ) log.splice(at, 1); }
  }
  return { ...now, log: log.slice(-12) };
}

/**
 * The actions of a turn as cells to show: the ones every turn has, and any given on top of them.
 * @param {object} pool       What is left: the counts, `log`, `extra` (given this turn), `lost` ({slot: why}), `freed` ({slot: what it is had in spite of})
 * @param {object} [blocked]  Actions its user cannot take now: { slot: why }
 * @returns {{slot: string, state: string, extra: boolean, used: string, why: string}[]}  state "on", "off" or "bad"
 */
export function cellsOf(pool, blocked = {}) {
  const out = [];
  for ( const slot of SLOTS ) {
    const left = pool[slot] ?? 0, used = (pool.log ?? []).filter(l => l.s === slot), extra = pool.extra?.[slot] ?? 0, lost = pool.lost?.[slot] || "";
    const usual = (pool.single && (slot !== "standard")) ? 0 : 1, n = Math.max(usual + extra, left + used.length), own = n - extra;
    const why = (blocked[slot] && (pool.freed?.[slot] !== blocked[slot])) ? blocked[slot] : "";
    // What was given on top is the last to go.
    const litExtra = Math.min(left, extra), litOwn = left - litExtra, spent = [...used];
    for ( let i = 0; i < n; i++ ) {
      const on = (i < own) ? (i >= (own - litOwn)) : ((i - own) >= (extra - litExtra)), was = on ? null : spent.shift();
      const state = on ? (why ? "bad" : "on") : (!was && lost) ? "bad" : "off";
      out.push({ slot, state, extra: i >= own, used: was?.w ?? "", why: (state === "bad") ? (on ? why : lost) : "" });
    }
  }
  return out;
}

/** Optional rule: free actions in a round, 1 plus the better of the Charisma and Intelligence modifiers, at least 1. */
export function freeActionLimit(cha, int) {
  return Math.max(1, 1 + Math.max(cha ?? 0, int ?? 0));
}

/* -------------------------------------------- */

/** The combatant whose turn it is, when it is this actor's turn in a fight under way. */
export function turnOf(actor, { crew = true } = {}) {
  // A follower acts on its leader's turn, with its leader's actions. It never waits by itself.
  const leader = leaderOf(actor);
  if ( leader ) { const base = crew ? turnOf(leader) : null; return base ? followerEntry(base, leader, actor) : null; }
  for ( const combat of [game.combat, ...(game.combats ?? [])].filter(Boolean) ) {
    if ( combat.started && (combat.combatant?.actor === actor) ) return combat.combatant;
  }
  // Aboard a vehicle that has the turn: its turn is its crew's too, each with their own actions.
  if ( !crew ) return null;
  let vehicle = null;
  try { const uuid = actor?.flags?.[ID]?.vehicle; vehicle = uuid ? fromUuidSync(uuid) : null; } catch { vehicle = null; }
  if ( vehicle ) for ( const combat of [game.combat, ...(game.combats ?? [])].filter(Boolean) ) {
    if ( combat.started && (combat.combatant?.actor === vehicle) ) return crewEntry(combat.combatant, actor);
  }
  return null;
}

/** What an update of a combatant's flags comes to, written one flag at a time: for entries that stand in for one. */
const writeFlags = entry => async changes => { for ( const [key, value] of Object.entries(changes) ) await entry.setFlag(ID, key.replace(`flags.${ID}.`, ""), value); };

/** A follower's place in its leader's turn: the leader's combatant, with what followers recover counted apart. */
function followerEntry(base, leader, actor) {
  const own = key => ["recover", "recharge"].includes(key) ? `followers-${key}` : key;
  const entry = { follower: true, base, leader, isOwner: base.isOwner, parent: base.parent, actor, name: actor.name, token: null,
    getFlag: (scope, key) => base.getFlag(scope, own(key)), setFlag: (scope, key, value) => base.setFlag(scope, own(key), value) };
  entry.update = writeFlags(entry);
  return entry;
}

/** A crew member's share of their vehicle's turn: read and written like a combatant, kept on the vehicle's. */
function crewEntry(entry, actor) {
  const mine = { crew: true, isOwner: entry.isOwner, parent: entry.parent, actor, name: actor.name, token: null,
    getFlag: (scope, key) => (key === "actions") ? entry.getFlag(scope, "crew")?.[actor.id] : entry.getFlag(scope, key),
    setFlag: (scope, key, value) => (key === "actions") ? entry.setFlag(scope, "crew", { ...(entry.getFlag(scope, "crew") ?? {}), [actor.id]: value }) : entry.setFlag(scope, key, value) };
  mine.update = writeFlags(mine);
  return mine;
}

const poolOf = entry => entry.getFlag(ID, "actions") ?? freshActions({ surprise: !!entry.parent?.getFlag(ID, "surprise"), quick: !!entry.actor?.system.rules?.has("surprisingQuick") });

/** Whether the actions of a turn are counted at all: the GM's setting. */
export const tracking = () => SAGA.options?.actionTracking !== false;

/** Whether an action of this kind is still there to take, on the turn that is this actor's now. Out of a fight, off their turn, or with nothing counted: yes. */
export function actionLeft(actor, kind, times = 1) {
  const entry = turnOf(actor);
  return (!tracking() || !entry) ? true : spendAction(poolOf(entry), kind, times).ok;
}

/**
 * What the count of a turn says stands against something: the GM is told, a player asked whether to go on. The count informs, it does not enforce:
 * a slip of it (a move taken back, a token moved by hand) must never keep anybody from what is theirs to do.
 */
export async function goOnAnyway(words) {
  if ( game.user.isGM ) { ui.notifications.warn(words); return true; }
  return !!(await foundry.applications.api.DialogV2.confirm({ window: { title: game.i18n.localize("SAGA.Turn.goOnTitle"), icon: "fa-solid fa-stopwatch" }, rejectClose: false,
    content: `<p>${foundry.utils.escapeHTML(words)}</p><p>${game.i18n.localize("SAGA.Turn.goOn")}</p>` }));
}

/** An action that has to be there to take: with none left the GM is told, a player asked whether to go on (it is then taken as `takeAction` takes it). */
export async function needAction(actor, kind, { times = 1, what = "", deed = "" } = {}) {
  if ( !["standard", "move", "swift", "fullRound"].includes(kind) ) return true;
  // (With its turn over, that is what `takeAction` asks about: one question.)
  const entry = turnOf(actor), over = entry ? poolOf(entry).over : null;
  if ( !actionLeft(actor, kind, times) && !(over && !(over.may ?? []).includes(kind)) ) {
    const name = game.i18n.localize(`SAGA.Action.${kind}`);
    if ( !(await goOnAnyway(game.i18n.format("SAGA.Turn.lacks", { name: actor.name, action: (times > 1) ? `${times} × ${name}` : name, what: what || actor.name }))) ) return false;
  }
  return takeAction(actor, kind, { times, what, deed });
}

/** The actions a creature cannot take now, and what keeps it from them: { slot: why }. */
export function blockedFor(actor) {
  const out = {};
  for ( const e of actor?.effects ?? [] ) if ( e.active ) for ( const slot of (e.flags?.[ID]?.blocksActions ?? []) ) out[slot] ??= e.flags[ID].of || e.name;
  const state = SAGA.noActions.find(id => actor?.statuses?.has(id)) ?? (actor?.system?.helpless ? "helpless" : "");
  if ( state ) { const known = CONFIG.statusEffects.find(s => s.id === state), why = game.i18n.localize(known?.name ?? state); for ( const slot of SLOTS ) out[slot] ??= why; }
  return out;
}

/** Whether a creature is in a fight under way (a follower is in its leader's). */
export const inFight = actor => [game.combat, ...(game.combats ?? [])].some(c => c?.started && !!entryFor(c, actor));

/** What a creature is in that lets it do nothing at all: dead, unconscious, shut down (its word). "" when it may act. */
export function outCold(actor) {
  const state = ["dead", "unconscious", "shutDown"].find(id => actor?.statuses?.has?.(id));
  return state ? game.i18n.localize(CONFIG.statusEffects.find(s => s.id === state)?.name ?? state) : "";
}
/** Out cold, it neither attacks nor uses a skill: a player is refused, the GM is told and may go on. */
export function mayAct(actor) {
  const state = outCold(actor);
  if ( state ) ui.notifications.warn(game.i18n.format("SAGA.Turn.outCold", { name: actor.name, state }));
  return !state || game.user.isGM;
}

/**
 * In a fight under way and not on its turn, with nothing that lets it act now: no action lent to it, none readied or just taken so, and no
 * commander of its own whose turn it is. (With the actions of a turn not counted, nobody asks.)
 */
export function outOfTurn(actor) {
  if ( !tracking() || turnOf(actor) || commandersOf(actor).some(a => turnOf(a)) ) return false;
  const fights = [game.combat, ...(game.combats ?? [])].filter(c => c?.started), combat = fights.find(c => c.combatants.some(x => x.actor === actor));
  if ( !combat ) return false;
  const entry = combat.combatants.find(c => c.actor === actor), now = `${combat.round}.${combat.combatant?.id ?? ""}`, lent = entry.getFlag(ID, "lent");
  return !((lent?.round === combat.round) && (lent.turn === combat.turn)) && !entry.getFlag(ID, "readied") && (entry.getFlag(ID, "tookReady") !== now);
}

/** The cells of whoever's turn it is, with the words on them. */
export function cellsFor(actor) {
  const entry = turnOf(actor);
  if ( !entry ) return [];
  return cellsOf(poolOf(entry), blockedFor(actor)).map(c => ({ ...c,
    label: c.why || (c.state === "off" ? (c.used || game.i18n.localize("SAGA.Turn.cell.used")) : c.extra ? game.i18n.format("SAGA.Turn.cell.extra", { action: game.i18n.localize(`SAGA.Turn.cell.${c.slot}`) }) : game.i18n.localize(`SAGA.Turn.cell.${c.slot}`)) }));
}

/** A cell turned over by hand: used, given back, or had after all where something stood in the way. */
export async function toggleCell(actor, slot, state) {
  const entry = turnOf(actor);
  if ( !entry?.isOwner || !SLOTS.includes(slot) ) return;
  const pool = poolOf(entry), why = blockedFor(actor)[slot], blocked = why && (pool.freed?.[slot] !== why);
  if ( (state === "bad") && blocked && (pool[slot] >= 1) ) return entry.setFlag(ID, "actions", { ...pool, freed: { ...pool.freed, [slot]: why } });
  if ( state === "bad" ) return entry.setFlag(ID, "actions", { ...pool, [slot]: pool[slot] + 1, lost: { ...pool.lost, [slot]: "" } });
  const next = { ...pool, moving: false, [slot]: Math.max(0, pool[slot] + ((state === "on") ? -1 : 1)) };
  return entry.setFlag(ID, "actions", noted(pool, next));
}

/** The log and the pool with the last thing done taken out: every action it took is there again. */
export function withoutLast(pool) {
  const last = pool?.log?.at(-1);
  if ( !last ) return null;
  const mine = l => (l === last) || (!!last.b?.id && (l.b?.id === last.b.id)), next = { ...pool, log: pool.log.filter(l => !mine(l)) };
  for ( const l of pool.log ) if ( mine(l) ) next[l.s] = (next[l.s] ?? 0) + 1;
  return { pool: next, back: last.b ?? null };
}

/** The last thing that took an action gives it back. A thing that was moved goes back where it was, unless it has gone somewhere else since; anything else it did stays done. */
export async function undoLast(actor) {
  const entry = turnOf(actor), without = entry ? withoutLast(poolOf(entry)) : null;
  if ( !entry?.isOwner || !without ) return;
  await entry.setFlag(ID, "actions", without.pool);
  const back = without.back, item = back?.item ? await fromUuid(back.item) : null;
  if ( item?.isOwner && (item.system.carry === back.to) ) await item.update(back.set);
}

/** One action more: on their turn added to what is left of it; on another's, theirs to take there and then. */
export async function giveExtra(entry, slot) {
  const combat = entry.parent;
  if ( combat?.combatant === entry ) { const pool = poolOf(entry); return entry.setFlag(ID, "actions", { ...pool, [slot]: pool[slot] + 1, extra: { ...pool.extra, [slot]: (pool.extra?.[slot] ?? 0) + 1 } }); }
  const had = entry.getFlag(ID, "lent"), live = had && (had.round === combat.round) && (had.turn === combat.turn);
  return entry.setFlag(ID, "lent", { standard: 0, move: 0, swift: 0, ...(live ? had : {}), [slot]: (live ? (had[slot] ?? 0) : 0) + 1, round: combat.round, turn: combat.turn });
}

/** An action given to someone on their next turn: kept on their place in the order until that turn begins. */
export async function owe(entry, slot, n = 1, why = "") {
  const had = entry.getFlag(ID, "owedActions") ?? {};
  // (Fewer than none: an action of that turn is what the one given costs, traded away for it.)
  return entry.setFlag(ID, "owedActions", { ...had, [slot]: (had[slot] ?? 0) + n, ...((n < 0) && why ? { why } : {}) });
}

/** An action of this turn is given up for another: gone from what is left, and marked with what took it. */
export async function takeSlot(entry, slot, why = "") {
  const pool = poolOf(entry);
  return entry.setFlag(ID, "actions", { ...pool, [slot]: Math.max(0, (pool[slot] ?? 0) - 1), lost: { ...pool.lost, [slot]: why || game.i18n.localize("SAGA.Turn.traded") } });
}

/** A turn begins: its actions are all there again. */
export async function beginTurnActions(combat) {
  const entry = combat.combatant;
  if ( entry ) await entry.update({ [`flags.${ID}.actions`]: new foundry.data.operators.ForcedReplacement(withTied(freshActions({ surprise: !!combat.getFlag(ID, "surprise"), quick: !!entry.actor?.system.rules?.has("surprisingQuick") }), (entry.actor?.items ?? []).filter(i => i.system.extraSwift && i.system.chosenSkill && !i.system.broken).map(i => i.system.chosenSkill))) });
  // Actions given to it for this turn by someone else (Trust): added now, and the promise kept no longer.
  const owed = entry?.getFlag(ID, "owedActions");
  if ( owed ) { for ( const [slot, n] of Object.entries(owed) ) { if ( slot === "why" ) continue; for ( let i = 0; i < n; i++ ) await giveExtra(entry, slot); for ( let i = 0; i > n; i-- ) await takeSlot(entry, slot, owed.why ?? ""); } await entry.unsetFlag(ID, "owedActions"); }
  // A vehicle's crew start its turn afresh as well.
  if ( entry?.getFlag(ID, "crew") ) await entry.unsetFlag(ID, "crew");
  if ( entry?.getFlag(ID, "led") ) await entry.unsetFlag(ID, "led");
}

/** The leader whose turn this is and the ledger kept for it, when there are followers to share it with. */
function squadOf(entry, actor) {
  if ( entry.follower ) return { base: entry.base, leader: entry.leader };
  return followersOf(actor).length ? { base: entry, leader: actor } : null;
}

/** A deed that costs nothing more, because the action for it has been taken by someone of the same group: done on it. */
export async function joinDeed(actor, deed) {
  const entry = turnOf(actor), squad = (entry?.isOwner) ? squadOf(entry, actor) : null;
  if ( !squad ) return false;
  const led = ledOf(squad.base, squad.leader);
  if ( orderNeed(led, actor.id, deed) > 0 ) return false;
  await setLed(squad.base, squad.leader, noteOrder(led, actor.id, deed));
  return true;
}

/** A deed paid for elsewhere (the three swift actions of Recover): the others of the group may now take part in it. */
export async function shareDeed(actor, deed) {
  const entry = turnOf(actor), squad = (entry?.isOwner) ? squadOf(entry, actor) : null;
  if ( squad ) await setLed(squad.base, squad.leader, noteOrder(ledOf(squad.base, squad.leader), actor.id, deed, 1, 1));
}

/**
 * Something that takes an action is being done. On the actor's own turn in a fight, the action is taken
 * from what is left of the turn; with not enough left that is said, and it is done all the same.
 * Out of a fight, or out of turn, nothing is counted.
 * @param {Actor} actor
 * @param {string} kind       One of SAGA.actions
 * @param {object} [o]
 * @param {number} [o.times]  How many of them
 * @param {string} [o.what]   What is being done, for the question
 * @param {boolean} [o.charge] A charge: the movement before it is part of this action
 * @param {string} [o.deed]   What sort of thing it is, where a leader and followers do it together on one action (see leading.mjs)
 * @param {object} [o.back]   How what is done is put back if the action is undone (see noted)
 * @returns {Promise<boolean>} Always true: callers go on. (Kept as an answer so that one could ever call it off.)
 */
export async function takeAction(actor, kind, { times = 1, what = "", charge = false, deed = "", attack = false, targets = [], named = "", back = null } = {}) {
  // Pinned, a creature takes no action until its holder's next turn begins.
  if ( actor?.statuses?.has("pinned") && ["standard", "move", "swift", "fullRound"].includes(kind) ) {
    ui.notifications.warn(game.i18n.format(game.user.isGM ? "SAGA.Grapple.pinnedGM" : "SAGA.Grapple.pinnedNo", { name: actor.name }));
    if ( !game.user.isGM ) return false;
  }
  const entry = turnOf(actor);
  // A follower has no actions of its own: at a station of a craft whose turn it is, off its leader's turn, what it does is not its to do. A player is refused, the GM is told and may go on.
  if ( !entry && tracking() && ["standard", "move", "swift", "fullRound"].includes(kind) && leaderOf(actor) ) {
    let craft = null;
    try { const uuid = actor?.flags?.[ID]?.vehicle; craft = uuid ? fromUuidSync(uuid) : null; } catch { craft = null; }
    if ( craft && [game.combat, ...(game.combats ?? [])].filter(Boolean).some(c => c.started && (c.combatant?.actor === craft)) ) {
      ui.notifications.warn(game.i18n.format("SAGA.Follower.notOnCraftTurn", { name: actor.name, leader: leaderOf(actor).name, craft: craft.name, what: what || game.i18n.localize(`SAGA.Action.${kind}`) }));
      if ( !game.user.isGM ) return false;
    }
  }
  // A simple droid has no actions: whatever it does besides what it was ordered to costs whoever has it on their turn.
  if ( !entry && ["standard", "move", "swift", "fullRound"].includes(kind) ) { const boss = commandersOf(actor).find(a => turnOf(a)); if ( boss ) return takeAction(boss, "swift", { times: swiftsFor(kind, times), what: what ? `${actor.name}: ${what}` : actor.name }); }
  if ( !tracking() || !entry || !entry.isOwner || !["standard", "move", "swift", "fullRound"].includes(kind) ) return true;
  const squad = squadOf(entry, actor);
  let led = squad ? ledOf(squad.base, squad.leader) : null;
  // A follower does only what followers can be told to do.
  if ( entry.follower && !mayOrder(kind, deed) ) ui.notifications.info(game.i18n.format("SAGA.Follower.notAnOrder", { what: what || actor.name, leader: entry.leader.name }));
  const had = poolOf(entry);
  // (`named`: the item whose use this is, where `what` says more than its name: a Force power's check.)
  // (Round 10, C) In the surprise round though surprised, and for one thing alone (combat.mjs surprisedOnly): a player is refused anything else, the GM is told and may go on.
  if ( entry.parent?.getFlag?.(ID, "surprise") && entry.getFlag?.(ID, "only") && !(await import("./combat.mjs")).allowedSurprised(entry.parent, actor, named || what) ) {
    ui.notifications.warn(game.i18n.format("SAGA.Combat.onlyThis", { name: actor.name, only: [...entry.getFlag(ID, "only")].join(", ") }));
    if ( !game.user.isGM ) return false;
  }
  // The turn is over for it (a charge was resolved): the GM is told, a player asked whether to go on.
  if ( had.over && !(had.over.may ?? []).includes(kind) ) {
    if ( !(await goOnAnyway(game.i18n.format(`SAGA.Turn.over.${had.over.why}`, { name: actor.name }))) ) return false;
  }
  let pool = had;
  if ( charge && !squad ) pool = refundMovement(pool);
  else if ( charge ) {
    const undone = unwalk(led, actor.id);
    led = undone.led;
    if ( entry.follower ) for ( const slot of (led.paid?.[actor.id] ?? []).slice(0, undone.back) ) pool = { ...pool, [slot]: pool[slot] + 1 };
    else pool = refundMovement(pool, undone.back);
  }
  // The action somebody of the group has already taken for the same thing covers this one too.
  const need = led ? orderNeed(led, actor.id, deed, times) : times;
  const note = async () => { if ( !squad ) return;
    led = noteOrder(led, actor.id, deed, times, need);
    if ( entry.follower && (kind === "standard") ) led = { ...led, acted: { ...led.acted, [actor.id]: true } };
    await setLed(squad.base, squad.leader, led); };
  if ( !need ) { await note(); return true; }
  // What something on it keeps it from (fear, a grip: an effect's `blocksActions`): those actions are not there to take, though the one it
  // is left may still be taken as a lesser one. A player is refused, the GM is told and may go on.
  const shut = shutSlots(pool, blockedFor(actor));
  if ( shut.length && !spendBarred(pool, kind, need, shut).ok && spendAction(pool, kind, need).ok ) {
    ui.notifications.warn(game.i18n.format("SAGA.Turn.barred", { name: actor.name, action: game.i18n.localize(`SAGA.Action.${kind}`), why: blockedFor(actor)[shut[0]] }));
    if ( !game.user.isGM ) return false;
  }
  const within = shut.length ? spendBarred(pool, kind, need, shut) : null;
  const spent = within?.ok ? within : spendAction(pool, kind, need);
  // (Round 9, U) The swift action that is for checks of one skill alone is the last to go, and goes on nothing else: a player is refused, the GM told.
  if ( spent.ok && (kind === "swift") && tiedMisused(spent.pool, pool.tied, targets) ) {
    ui.notifications.warn(game.i18n.format("SAGA.Fitted.tiedSwift", { name: actor.name, skill: pool.tied.map(k => game.i18n.localize(`SAGA.Skill.${k}`)).join(", ") }));
    if ( !game.user.isGM ) return false;
  }
  if ( !spent.ok ) {
    const name = game.i18n.localize(`SAGA.Action.${kind}`);
    ui.notifications.info(game.i18n.format(pool.single ? "SAGA.Turn.noneSurprise" : "SAGA.Turn.none", { action: times > 1 ? `${times} × ${name}` : name, what: what || actor.name }));
    // Done anyway: whatever it would have used is used up.
    const emptied = { ...pool, moving: false };
    for ( const slot of (kind === "fullRound" ? SLOTS : [kind]) ) emptied[slot] = 0;
    await entry.setFlag(ID, "actions", noted(had, emptied, what, back));
    await note();
    return true;
  }
  await entry.setFlag(ID, "actions", noted(had, spent.pool, what, back));
  await note();
  // Something on it makes a standard action, or an attack made with one, cost its swift action too.
  const slowed = (kind === "standard") ? actor.effects.find(e => e.active && ((e.flags?.[ID]?.costsSwift === "standard") || (attack && (e.flags?.[ID]?.costsSwift === "attack")))) : null;
  if ( slowed ) await takeAction(actor, "swift", { what: slowed.name });
  return true;
}

/**
 * The rest of a creature's turn is spent (a charge was resolved): what is left of it is taken. `may`: the kinds of action it may
 * still take; with "swift" among them, what was left of the turn stays as swift actions.
 */
export async function endTurn(actor, why, { may = [] } = {}) {
  const entry = turnOf(actor);
  if ( !tracking() || !entry?.isOwner ) return;
  const pool = poolOf(entry);
  await entry.setFlag(ID, "actions", turnOver(pool, why, may));
}

/**
 * How far a token has moved this turn, in squares. Foundry keeps the path of a combatant's turn with what
 * each stretch cost, difficult ground included; where it has none, the straight distance of this move is added.
 */
export function squaresMoved(token, movement, before = 0) {
  const scene = token.parent;
  const history = token.movementHistory ?? [];
  const cost = history.reduce((sum, waypoint) => sum + (Number.isFinite(waypoint.cost) ? waypoint.cost : 0), 0);
  if ( cost > 0 ) return Math.round(cost / scene.grid.distance);
  return movement ? before + squaresOf(token, movement) : before;
}

/** The token whose turn it is was moved by something that paid for itself (a ride along a line): its squares are known, and no move action is charged for them. Run by the GM's client. */
export async function movedPaid(entry, movement = null) {
  if ( !tracking() ) return;
  const pool = poolOf(entry), was = pool.raw ?? pool.moved ?? 0, raw = squaresMoved(entry.token, movement, was);
  return entry.setFlag(ID, "actions", { ...pool, raw, gifted: (pool.gifted ?? 0) + Math.max(0, raw - was), moving: false });
}

/** The token whose turn it is moved. Run by the GM's client. */
export async function takeMovement(entry, movement = null) {
  if ( !tracking() ) return;
  const pool = { ...poolOf(entry) };
  if ( pool.over ) ui.notifications.warn(game.i18n.format(`SAGA.Turn.over.${pool.over.why}`, { name: entry.name }));
  const plain = entry.actor?.system.movement?.total ?? entry.actor?.system.speed ?? 6;
  // In zero gravity a creature moves in straight lines only, changing course by pushing off something larger: a move that bends is said, for the GM to judge.
  if ( movement && (entry.token?.parent?.flags?.[ID]?.gravity === "zero") && bentPath([movement.origin, ...(movement.passed?.waypoints ?? [movement.destination])]) ) ui.notifications.warn(game.i18n.format("SAGA.Turn.zeroBent", { name: entry.name }));
  // Running takes the whole turn, once, and covers the run distance the sheet shows.
  const running = (entry.token?.movementAction === "sagaRun") || !!movement?.passed?.waypoints?.some?.(w => w.action === "sagaRun");
  if ( running ) {
    const moved = squaresMoved(entry.token, movement, pool.raw ?? pool.moved ?? 0);
    let next = { ...pool, raw: moved, moved };
    if ( !pool.running ) {
      const spent = spendAction(pool, "fullRound");
      if ( !spent.ok ) ui.notifications.info(game.i18n.format("SAGA.Turn.noRun", { name: entry.name }));
      else next = { ...spent.pool, raw: moved, moved, running: true, runFrom: pool.moved ?? 0 };
    }
    const far = entry.actor?.system.movement?.run ?? (plain * 4);
    // A run goes in a straight line.
    if ( next.running && (straightStretch(entry.token?.movementHistory ?? [], (moved - (next.runFrom ?? 0)) * (entry.token?.parent?.grid?.distance || 1)) === false) ) ui.notifications.warn(game.i18n.format("SAGA.Turn.runBent", { name: entry.name }));
    if ( next.running && ((moved - (next.runFrom ?? 0)) > far) ) ui.notifications.info(game.i18n.format("SAGA.Turn.runFar", { name: entry.name, moved: moved - (next.runFrom ?? 0), run: far }));
    return entry.setFlag(ID, "actions", noted(pool, next, game.i18n.localize("SAGA.Turn.ran")));
  }
  // Overloaded (carrying more than it can lift): the one square it makes is a full-round action.
  if ( entry.actor?.system.load?.overloaded ) {
    const moved = squaresMoved(entry.token, movement, pool.raw ?? pool.moved ?? 0);
    let next = { ...pool, raw: moved, moved };
    if ( !pool.hauling ) {
      const spent = spendAction(pool, "fullRound");
      if ( !spent.ok ) ui.notifications.info(game.i18n.format("SAGA.Turn.noHaul", { name: entry.name }));
      else next = { ...spent.pool, raw: moved, moved, hauling: true };
    }
    return entry.setFlag(ID, "actions", noted(pool, next, game.i18n.localize("SAGA.Turn.hauled")));
  }
  // (So many squares more for a move that ends beside a creature it marked for that: a quarry.)
  const marking = (entry.actor?.system.modifiers?.reminders ?? []).filter(r => (r.target === "speed") && r.marked && (r.value > 0));
  const tok = entry.token, g = tok?.parent?.grid?.size ?? 1, near = (a, b) => (Math.max(0, Math.abs(a.x - b.x) - (g * ((a.x < b.x) ? (a.width ?? 1) : (b.width ?? 1)))) < 1) && (Math.max(0, Math.abs(a.y - b.y) - (g * ((a.y < b.y) ? (a.height ?? 1) : (b.height ?? 1)))) < 1);
  const quarry = (marking.length && tok) ? Math.max(0, ...marking.filter(r => tok.parent.tokens.some(t => t.actor && (t !== tok) && near(tok, t)
    && t.actor.effects.some(e => e.active && (e.flags?.[ID]?.mark === (r.markSource ?? r.source)) && (e.flags[ID].fromActor === entry.actor.uuid)))).map(r => r.value)) : 0;
  const speed = plain + quarry;
  const leader = entry.actor, squad = leader && followersOf(leader).length;
  const led = squad ? ledOf(entry, leader) : null;
  const credit = led ? Math.max(0, (led.did.walk ?? 0) - (led.used[leader.id]?.walk ?? 0)) : 0;
  // Squares given at no action (see triggers.mjs) are used before any that a move action pays for.
  const was = pool.moved ?? 0, raw = squaresMoved(entry.token, movement, pool.raw ?? was), given = entry.getFlag(ID, "freeMove");
  const free = (given && (given.left > 0) && (given.round === entry.parent.round) && (given.turn === entry.parent.turn)) ? Math.min(given.left, Math.max(0, raw - (pool.raw ?? was))) : 0;
  if ( free ) await entry.setFlag(ID, "freeMove", { ...given, left: given.left - free });
  // Withdrawing as a swift action, for one who may: each swift action covers a move's worth.
  let quick = 0;
  if ( (entry.token?.movementAction === "sagaWithdraw") || movement?.passed?.waypoints?.some?.(w => w.action === "sagaWithdraw") ) {
    if ( actionFor(entry.actor?.system.modifiers?.reminders ?? [], "withdraw", "move").kind === "swift" ) {
      const want = Math.max(0, raw - (pool.raw ?? was) - free);
      let left = pool.quickLeft ?? 0;
      while ( want > left ) { const paid = spendAction(pool, "swift", 1); if ( !paid.ok ) break; Object.assign(pool, paid.pool); left += speed; }
      quick = Math.min(want, left); pool.quickLeft = left - quick;
    }
  }
  const net = raw - (pool.gifted ?? 0) - free - quick;
  pool.raw = raw; pool.gifted = (pool.gifted ?? 0) + free + quick;
  if ( (free || quick) && (net <= was) ) return entry.setFlag(ID, "actions", pool);
  // Movement taken up again after the attack is the same move, for one who can break it off and go on.
  if ( !pool.moving && pool.segMoves && leader?.system.rules?.has("splitMove") && ((net - (pool.segStart ?? 0)) <= (pool.segMoves * speed)) ) pool.moving = true;
  const charged = chargeMovement(pool, net, speed, credit);
  await entry.setFlag(ID, "actions", noted(pool, charged.pool, game.i18n.localize("SAGA.Turn.moved")));
  if ( led && charged.took ) await setLed(entry, leader, noteOrder(led, leader.id, "walk", charged.took, charged.took - charged.credited));
  if ( !charged.ok ) ui.notifications.info(game.i18n.format("SAGA.Turn.noMove", { name: entry.name }));
}

/**
 * A follower's token moved on its leader's turn. It moves on the leader's move action, or uses one up if the leader has
 * not moved. Run by the GM's client.
 */
export async function takeFollowerMovement(token, movement) {
  const actor = token.actor, entry = turnOf(actor);
  if ( !tracking() || !entry?.follower || !movement ) return;
  const { base, leader } = entry;
  let led = ledOf(base, leader);
  const moved = (led.moved[actor.id] ?? 0) + squaresOf(token, movement);
  led = { ...led, moved: { ...led.moved, [actor.id]: moved } };
  const more = movesFor(moved, actor.system.movement?.total ?? 6, led.free[actor.id] ?? 0) - (led.used[actor.id]?.walk ?? 0);
  let short = false;
  if ( more > 0 ) {
    const need = orderNeed(led, actor.id, "walk", more), spent = need ? spendAction(poolOf(entry), "move", need) : null;
    if ( spent?.ok ) { await base.setFlag(ID, "actions", noted(poolOf(entry), spent.pool, `${actor.name}: ${game.i18n.localize("SAGA.Turn.moved")}`)); led = { ...led, paid: { ...led.paid, [actor.id]: [...(led.paid?.[actor.id] ?? []), ...spent.took] } }; }
    else if ( spent ) short = true;
    led = noteOrder(led, actor.id, "walk", more, spent?.ok ? need : 0);
  }
  await setLed(base, leader, led);
  if ( short ) ui.notifications.info(game.i18n.format("SAGA.Follower.noMove", { name: actor.name, leader: leader.name }));
}

/** One free action more, under the optional rule that counts them. */
export async function takeFreeAction(actor) {
  const entry = turnOf(actor);
  if ( !entry?.isOwner ) return;
  const pool = poolOf(entry);
  return entry.setFlag(ID, "actions", { ...pool, free: (pool.free ?? 0) + 1 });
}

/** Mark an action of the turn used or unused by hand, from the sheet. */
export async function toggleSlot(actor, slot) {
  const entry = turnOf(actor);
  if ( !entry?.isOwner || !SLOTS.includes(slot) ) return;
  const cells = cellsFor(actor).filter(c => c.slot === slot), best = cells.find(c => c.state === "on") ?? cells.find(c => c.state === "bad") ?? cells[0];
  return toggleCell(actor, slot, best?.state ?? "off");
}

/** What the sheet shows of the turn. Null out of a fight or out of turn. */
export function turnContext(actor) {
  const entry = turnOf(actor);
  if ( !entry ) return null;
  const pool = poolOf(entry), cells = tracking() ? cellsFor(actor) : [];
  const s = actor.system;
  const flatFooted = !!actor.statuses?.has("flatFooted");
  const limit = SAGA.options?.limitedFreeActions ? freeActionLimit(s.abilities?.cha?.mod, s.abilities?.int?.mod) : null;
  return {
    surprise: !!pool.single, leader: entry.follower ? entry.leader.name : "",
    slots: cells.length ? SLOTS.map(slot => { const of = cells.filter(c => c.slot === slot), n = of.filter(c => c.state === "on").length, why = n ? "" : of.find(c => c.state === "bad")?.why ?? "";
      return { slot, left: n >= 1, why, count: n > 1 ? n : "", label: game.i18n.localize(`SAGA.Action.${slot}`) }; }) : [],
    free: ((limit === null) || entry.follower) ? null : { used: pool.free ?? 0, limit, none: flatFooted || ((pool.free ?? 0) >= limit) },
    flatFooted,
    moved: entry.follower ? (ledOf(entry.base, entry.leader).moved[actor.id] ?? 0) : (pool.moved ?? 0), speed: s.movement?.total ?? s.speed ?? 0
  };
}

/** The GM's option for free actions. Called once, at init. */
export function registerTurn() {
  SAGA.options ??= {};
  game.settings.register(ID, "limitedFreeActions", {
    name: "SAGA.Settings.limitedFreeActions.name", hint: "SAGA.Settings.limitedFreeActions.hint",
    scope: "world", config: true, type: Boolean, default: false,
    onChange: value => { SAGA.options.limitedFreeActions = !!value; for ( const actor of game.actors ) actor.sheet?.rendered && actor.sheet.render(); }
  });
  SAGA.options.limitedFreeActions = !!game.settings.get(ID, "limitedFreeActions");
  game.settings.register(ID, "actionTracking", {
    name: "SAGA.Settings.actionTracking.name", hint: "SAGA.Settings.actionTracking.hint",
    scope: "world", config: true, type: Boolean, default: true,
    onChange: value => { SAGA.options.actionTracking = !!value; for ( const actor of game.actors ) actor.sheet?.rendered && actor.sheet.render(); Hooks.callAll("saga.hud"); }
  });
  SAGA.options.actionTracking = !!game.settings.get(ID, "actionTracking");
  // The sheet of whoever's turn it is follows what is left of it.
  const draw = actor => { for ( const a of (actor ? [actor, ...followersOf(actor)] : []) ) if ( a.sheet?.rendered ) a.sheet.render(); };
  Hooks.on("updateCombatant", combatant => draw(combatant.actor));
  Hooks.on("updateCombat", combat => { for ( const c of combat.combatants ) draw(c.actor); });
  Hooks.on("deleteCombat", combat => { for ( const c of combat.combatants ) draw(c.actor); });
}
