/**
 * Craft among other craft: who is beside whom, what that is worth, and what one craft does to everyone near it.
 *
 * A craft reads modifiers from what is fitted to it, from the maneuvers it is flying and from the effects on it, in
 * the same form a character's talents have them. A modifier may be tied to how the craft stands at the moment
 * ("besideFighter", "allOut", "attackRun": see craftWhen), and one whose target begins with "against." sits on the
 * craft attacked and counts for whoever attacks it ("against.attack", "against.damage", "against.critRange").
 *
 * Tactical Fire and Battlefield Effects are vehicle systems of the category "tactic". While one is on, everyone it
 * reaches carries an effect with its modifiers and what it does (aura.does); the GM's client puts those effects on
 * and takes them off as tokens move. Focused Fire marks squares of the map, and whoever ends a turn there is hit.
 *
 * The pure parts touch nothing of Foundry and can be tested on their own.
 */
import { sameFloor, inSight } from "./cover.mjs";
import { craftLoad } from "./craftrules.mjs";
import { SAGA } from "./config.mjs";
import { collectModifiers, rollModifiers, critThreshold } from "./modifiers.mjs";
import { relay, onRelay } from "./relay.mjs";
import { pickToken } from "./standing.mjs";

const ID = "saga-edition";

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** How many squares apart two spaces are: beside each other is 1 (a corner too), sharing a square is 0; beyond that a diagonal step counts as two. */
export function apart(a, b) {
  const off = gap => (gap < -1e-6) ? 0 : Math.round(gap) + 1;
  const across = off(Math.max(a.i - (b.i + b.w), b.i - (a.i + a.w))), down = off(Math.max(a.j - (b.j + b.h), b.j - (a.j + a.h)));
  return (Math.max(across, down) <= 1) ? Math.max(across, down) : across + down;
}

/** Whether a space is reached by an area this many squares round another: any of it, or (wholly) all of it. */
export function reaches(from, space, radius, wholly = false) {
  if ( !wholly ) return apart(from, space) <= radius;
  const far = Math.max((space.i + space.w) - (from.i + from.w), from.i - space.i, (space.j + space.h) - (from.j + from.h), from.j - space.j);
  return far <= radius + 1e-6;
}

/** The squares of a straight line from one square towards another, between min and max squares long. */
export function lineSquares(from, to, min, max) {
  const di = to.i - from.i, dj = to.j - from.j, steps = Math.max(Math.abs(di), Math.abs(dj));
  const length = Math.max(min, Math.min(max, steps + 1));
  const ui = steps ? di / steps : 1, uj = steps ? dj / steps : 0;
  return Array.from({ length }, (unused, n) => ({ i: from.i + Math.round(ui * n), j: from.j + Math.round(uj * n) }));
}

/** A block of squares, n on a side, round the point of the map the pointer is at (in squares). */
export function blockSquares(at, n) {
  const first = x => (n % 2) ? Math.floor(x) - ((n - 1) / 2) : Math.round(x) - (n / 2);
  return Array.from({ length: n * n }, (unused, k) => ({ i: first(at.i) + (k % n), j: first(at.j) + Math.floor(k / n) }));
}

/** Whether a space covers any of these squares. */
export const onSquares = (space, squares) => squares.some(s => (s.i + 1 > space.i + 1e-6) && (s.i < space.i + space.w - 1e-6)
  && (s.j + 1 > space.j + 1e-6) && (s.j < space.j + space.h - 1e-6));

/**
 * Where a craft may come to rest when something moves it so many squares (top left corners, in squares):
 *   free     anywhere within reach
 *   toward   on the straight line at the other craft, as far as alongside it
 *   through  on that line, beyond the other craft's space
 *   past     anywhere within reach clear of the other craft's space, the straight way there crossing it
 */
export function moveSpots(kind, me, them, squares) {
  const out = [], n = Math.max(0, Math.floor(squares));
  const clear = s => !them || (s.i + me.w <= them.i + 1e-6) || (s.i >= them.i + them.w - 1e-6) || (s.j + me.h <= them.j + 1e-6) || (s.j >= them.j + them.h - 1e-6);
  if ( (kind === "free") || (kind === "past") ) {
    const crosses = s => { for ( let k = 1; k < 24; k++ ) { const x = me.i + (me.w / 2) + ((s.i - me.i) * k / 24), y = me.j + (me.h / 2) + ((s.j - me.j) * k / 24);
      if ( (x > them.i) && (x < them.i + them.w) && (y > them.j) && (y < them.j + them.h) ) return true; } return false; };
    for ( let di = -n; di <= n; di++ ) for ( let dj = -n; dj <= n; dj++ ) {
      const s = { i: me.i + di, j: me.j + dj };
      if ( (di || dj) && ((kind === "free") || (them && clear(s) && crosses(s))) ) out.push(s);
    }
    return out;
  }
  if ( !them ) return out;
  const di = (them.i + (them.w / 2)) - (me.i + (me.w / 2)), dj = (them.j + (them.h / 2)) - (me.j + (me.h / 2)), steps = Math.max(Math.abs(di), Math.abs(dj));
  if ( !steps ) return out;
  let met = false;
  for ( let k = 1; k <= n; k++ ) {
    const s = { i: me.i + Math.round(di / steps * k), j: me.j + Math.round(dj / steps * k) };
    if ( !clear(s) ) { met = true; if ( kind === "toward" ) break; continue; }
    if ( (kind === "toward") || met ) out.push(s);
  }
  return out;
}

/** Of those spots, the one whose middle is nearest a point of the map (in squares). Null: there is none. */
export const nearestSpot = (spots, me, at) => spots.reduce((best, s) => (!best || (Math.hypot(s.i + (me.w / 2) - at.i, s.j + (me.h / 2) - at.j) < Math.hypot(best.i + (me.w / 2) - at.i, best.j + (me.h / 2) - at.j))) ? s : best, null);

/** The best of a maneuver's results that a number reaches. Null: none. */
export function tierAt(tiers, value) {
  return [...(tiers ?? [])].sort((a, b) => a.dc - b.dc).filter(t => value >= t.dc).at(-1) ?? null;
}

/** A Shield Rating angled toward one craft: twice as much against it, half against everyone else. */
export function angledShield(rating, angled, attackers = []) {
  if ( !angled ) return rating;
  return attackers.includes(angled) ? rating * 2 : Math.floor(rating / 2);
}

/** Each die of a formula a size larger: "4d10" is "4d12". */
export function biggerDice(formula) {
  const sizes = [2, 3, 4, 6, 8, 10, 12];
  return String(formula).replace(/d(\d+)/g, (all, n) => { const at = sizes.indexOf(Number(n)); return ((at < 0) || (at === sizes.length - 1)) ? all : `d${sizes[at + 1]}`; });
}

/** How large a size is, for comparing one with another. A creature's smaller sizes come before a vehicle's. */
export const sizeRank = size => ["fine", "diminutive", "tiny", "small", ...Object.keys(SAGA.vehicleSizes)].indexOf(size);

/** What sits on the one attacked and counts for an attacker of this side: on the attack, on damage, dice, and the roll that is a critical hit. */
export function againstTotals(effects, side, when = []) {
  const out = { attack: 0, dice: 0, damage: 0, critRange: 20, notes: [] };
  for ( const e of effects ) {
    if ( e.side && (e.side !== side) ) continue;
    for ( const m of e.modifiers ?? [] ) {
      if ( !String(m.target ?? "").startsWith("against.") || ![...(m.when ?? [])].every(key => when.includes(key)) ) continue;
      const kind = m.target.slice(8);
      if ( kind === "critRange" ) out.critRange = Math.min(out.critRange, m.value || 20);
      else if ( kind === "damage" ) { out.damage += m.value ?? 0; out.dice += m.dice ?? 0; }
      else if ( kind === "attack" ) { out.attack += m.value ?? 0; if ( m.value ) out.notes.push({ label: e.name, value: m.value }); }
    }
  }
  return out;
}

/** Whether an area's effect is for a craft or creature of this size and kind. */
export function auraFits(aura, { size = "", kind = "", vehicle = true, starship = false } = {}) {
  if ( vehicle ? aura.onlyCreatures : !aura.creatures ) return false;
  if ( aura.starships && vehicle && !starship ) return false;
  if ( aura.smallest && (sizeRank(size) < sizeRank(aura.smallest)) ) return false;
  if ( aura.largest && (sizeRank(size) > sizeRank(aura.largest)) ) return false;
  const kinds = [...(aura.kinds ?? [])];
  return !kinds.length || !vehicle || kinds.includes(kind);
}

/* -------------------------------------------- */
/*  Where craft are                             */
/* -------------------------------------------- */

const lookup = uuid => { try { return uuid ? fromUuidSync(uuid) : null; } catch { return null; } };
const isVehicle = actor => actor?.type === "vehicle";

/** The place of a craft in a started fight, whichever one this client has in view: its own, else its pilot's, else that of anyone aboard. */
function placeInFight(vehicle) {
  const all = [...(globalThis.game?.combats ?? [])].filter(c => c.started).flatMap(c => [...c.combatants]);
  const pilot = pilotOf(vehicle);
  return all.find(c => c.actor === vehicle) ?? (pilot ? all.find(c => c.actor === pilot) : null) ?? all.find(c => vehicle.uuid && (c.actor?.flags?.[ID]?.vehicle === vehicle.uuid)) ?? null;
}

/**
 * A craft's token: the one it has in the fight it is in, else the one on the map in view, else the one on the active scene, else any.
 * (Read from the world's documents: the GM's client settles a craft's turn and its moves whichever scene it is looking at.)
 */
export function craftToken(vehicle) {
  if ( !vehicle ) return null;
  if ( vehicle.token ) return vehicle.token;
  const on = scene => scene?.tokens?.find(x => x.actorId === vehicle.id) ?? null, place = placeInFight(vehicle);
  return ((place?.actor === vehicle) ? place.token : null) ?? on(place?.token?.parent) ?? on(place?.parent?.scene) ?? on(globalThis.canvas?.scene) ?? on(globalThis.game?.combat?.scene)
    ?? pickToken(vehicle.getDependentTokens?.() ?? []);
}

/** A token's space, in squares. (Where it is saved to be, while it glides there.) */
export const spaceIn = token => { const g = token.parent.grid.size, s = token._source ?? token; return { i: s.x / g, j: s.y / g, w: token.width, h: token.height }; };

/** The tokens round a craft: { token, actor, away, ally }. */
export function around(vehicle, within = Infinity) {
  const mine = craftToken(vehicle);
  if ( !mine?.parent ) return [];
  const here = spaceIn(mine);
  return mine.parent.tokens.filter(t => (t !== mine) && t.actor && !t.hidden && !t.flags?.[ID]?.thing && sameFloor(mine, t))
    .map(t => ({ token: t, actor: t.actor, away: apart(here, spaceIn(t)), ally: t.disposition === mine.disposition })).filter(x => x.away <= within);
}

/** Who pilots a craft, as an actor. */
export const pilotOf = vehicle => { const who = lookup(vehicle?.system?.stations?.find(st => st.role === "pilot")?.actor); return (who && !isVehicle(who)) ? who : null; };

const fightsClose = actor => isVehicle(actor) && SAGA.craftIs(actor, "dogfight");
const notCapital = actor => isVehicle(actor) && !SAGA.vehicleSizes[actor.system.size]?.capital;

/** The friendly craft next to this one that are not capital ships. */
export const wingmates = vehicle => around(vehicle, 1).filter(x => x.ally && notCapital(x.actor));

/**
 * What is true of a craft right now, as the circumstances a modifier can be tied to.
 * @param {Actor} vehicle
 * @param {object} [o]
 * @param {string} [o.role]        The station a roll is made from
 * @param {Actor|null} [o.target]  Who is aimed at
 * @param {Item|null} [o.weapon]   The weapon fired
 */
export function craftWhen(vehicle, { role = "", target = null, weapon = null } = {}) {
  const s = vehicle.system, st = s.state, kind = SAGA.vehicleKinds[s.kind] ?? {}, size = SAGA.vehicleSizes[s.size] ?? {};
  const out = [];
  const add = (key, yes) => { if ( yes ) out.push(key); };
  add("vehicleWeapon", weapon); add("missile", weapon?.system.guided);
  add("asPilot", role === "pilot"); add("asGunner", role && !["pilot", "passenger"].includes(role));
  add("inDogfight", st.dogfight); add("allOut", st.allOut); add("attackRun", st.attackRun); add("flyingDefensively", !!st.defensive);
  add("craftMoving", st.moved || st.movedLast); add("aboardStarship", kind.starship);
  add("capitalCraft", size.capital); add("smallCraft", !size.capital);
  add("heavyLoad", craftLoad(vehicle).heavy);
  const near = around(vehicle, 1), friends = near.filter(x => x.ally && isVehicle(x.actor));
  add("besideFighter", friends.some(x => fightsClose(x.actor)));
  add("besideAlly", friends.some(x => notCapital(x.actor)));
  add("sharingSpace", near.some(x => (x.away === 0) && isVehicle(x.actor) && (sizeRank(x.actor.system.size) > sizeRank(s.size))));
  // An attack pattern the craft beside it flies as well.
  const mine = (vehicle.flags?.[ID]?.maneuvers ?? []).filter(m => m.pattern).map(m => m.name);
  add("besideSamePattern", mine.length && friends.some(x => (x.actor.flags?.[ID]?.maneuvers ?? []).some(m => m.pattern && mine.includes(m.name))));
  if ( target ) {
    const theirs = target.system?.size;
    add("targetVehicle", isVehicle(target)); add("targetCapital", !!SAGA.vehicleSizes[theirs]?.capital);
    add("targetSmallCraft", sizeRank(theirs) <= sizeRank("gargantuan"));
    add("targetDroid", !!target.system?.hasDroidSystems);
    // Shooting at someone in a dogfight one is not part of is shooting into a melee.
    add("intoMelee", isVehicle(target) && target.system.state.dogfight && (st.dogfightWith !== target.uuid));
  }
  return out;
}

/* -------------------------------------------- */
/*  What a craft's modifiers come to            */
/* -------------------------------------------- */

const effectsOn = actor => [...(actor?.effects ?? [])].filter(e => e.active && e.flags?.[ID]);

/** The rules switched on by what a craft carries (a talent lent to its crew). */
export const craftRules = vehicle => effectsOn(vehicle).flatMap(e => e.flags[ID].rules ?? []);

/** The effect of an area that does this to an actor, by key of SAGA.auraDoes. Null: none. */
export const under = (actor, key) => effectsOn(actor).find(e => (e.flags[ID].fleet ?? []).includes(key)) ?? null;

/** Everything on a craft that carries modifiers. A tactic of its own works on others, not on the craft itself. */
function sourcesOf(vehicle) {
  const systems = [...(vehicle.itemTypes?.vehicleSystem ?? [])].filter(i => i.system.modifiers?.length && (i.system.category !== "tactic") && !i.flags?.[ID]?.out);
  // (However many arrays make up a heavy load, it is one load: the first of them speaks for all.)
  const arrays = systems.filter(i => i.system.mounts > 0), loads = m => [...(m.when ?? [])].includes("heavyLoad");
  for ( const i of arrays.slice(1) ) systems[systems.indexOf(i)] = { id: i.id, name: i.name, type: i.type, system: { modifiers: [...i.system.modifiers].filter(m => !loads(m)) } };
  const flown = (vehicle.flags?.[ID]?.maneuvers ?? []).map(m => ({ name: m.name, system: { modifiers: m.modifiers ?? [] } }));
  const effects = effectsOn(vehicle).filter(e => e.flags[ID].modifiers?.length).map(e => ({ name: e.name, system: { modifiers: e.flags[ID].modifiers } }));
  const traits = (vehicle.itemTypes?.trait ?? []).filter(i => i.system.modifiers?.length);
  return [...systems, ...traits, ...flown, ...effects];
}

/** The kinds of bonus an area takes away from whoever is in it. */
export const lostTypes = actor => under(actor, "noMorale") ? ["morale", "insight"] : [];

/** What cannot be read off the totals: damage reduction fitted (the best counts) and given for a while (added), and what is flown or given of Shield Rating. */
export function fittedNumbers(vehicle) {
  const sum = (list, target) => list.flatMap(m => m.modifiers ?? []).filter(m => (m.target === target) && !m.condition && ![...(m.when ?? [])].length).reduce((total, m) => total + (m.value ?? 0), 0);
  const flown = vehicle.flags?.[ID]?.maneuvers ?? [], given = effectsOn(vehicle).map(e => e.flags[ID]);
  const fitted = [...(vehicle.itemTypes?.vehicleSystem ?? [])].filter(i => (i.system.category !== "tactic") && !i.flags?.[ID]?.out).flatMap(i => [...(i.system.modifiers ?? [])]).filter(m => m.target === "dr").map(m => m.value ?? 0);
  return { dr: Math.max(0, ...fitted), drMore: sum(given, "dr"), shield: sum(flown, "shieldRating") + sum(given, "shieldRating") };
}

const collected = vehicle => collectModifiers(sourcesOf(vehicle), undefined, { without: lostTypes(vehicle) });

/** Its modifiers as a creature's are kept, for a check that somebody makes on it. */
export const craftModifiers = vehicle => collected(vehicle);

/** Numbers of a craft that a modifier tied to circumstances can change. */
const STANDING = ["defense.reflex", "defense.fortitude", "threshold", "dr", "speed", "speedStarship", "shieldRating", "skill.initiative"];

/** The plain totals, with what is tied to how the craft stands now counted in. */
export function craftTotals(vehicle) {
  const c = collected(vehicle), totals = { ...c.totals };
  if ( c.reminders.some(r => r.when?.length) ) {
    const when = craftWhen(vehicle);
    for ( const key of STANDING ) {
      const more = rollModifiers(c.reminders, [key], "", { when, skipPlain: true }).bonus;
      if ( more ) totals[key] = (totals[key] ?? 0) + more;
    }
  }
  return totals;
}

/**
 * What is on a craft and counts for every check of those aboard, whichever sheet it is rolled from (an effect flagged `aboard`:
 * "Use Computer checks aboard take -5"): lines { value, label } for a roll's fixed adjustments. A check made at a station has them
 * already, through craftRoll.
 */
export function aboardLines(vehicle, targets) {
  return effectsOn(vehicle).filter(e => e.flags[ID].aboard).flatMap(e => (e.flags[ID].modifiers ?? []).filter(m => targets.includes(m.target) && m.value).map(m => ({ value: m.value, label: e.name })));
}

/** What the craft adds to one roll made from it, beyond its plain totals: { bonus, dice, notes }. */
export function craftRoll(vehicle, targets, { when = [], against = [], tags = [], group = "" } = {}) {
  return rollModifiers(collected(vehicle).reminders, targets, group, { when, against, tags: tags.map(t => t.toLowerCase()), skipPlain: true });
}

/** The lowest natural roll that is a critical hit with the craft's weapons of a group, by what is on the craft. */
export const craftCrit = (vehicle, group) => critThreshold(collected(vehicle).reminders, group);

/** What sits on the one attacked and counts for this attacker. */
export function againstMe(target, attacker, when = []) {
  const token = isVehicle(attacker) ? craftToken(attacker) : (attacker?.token ?? attacker?.getActiveTokens?.(false, true)[0] ?? null);
  return againstTotals(effectsOn(target).map(e => ({ name: e.name, side: e.flags[ID].side ?? "", modifiers: e.flags[ID].modifiers ?? [] })), String(token?.disposition ?? ""), when);
}

/* -------------------------------------------- */
/*  Putting things on a craft                   */
/* -------------------------------------------- */

/** Who takes the craft's turn: itself when it has one, else its pilot. */
export function turnTaker(vehicle) {
  const place = placeInFight(vehicle);
  return (place && ((place.actor === vehicle) || (place.actor === pilotOf(vehicle)))) ? place : null;
}

/**
 * The data of an effect on a craft.
 * @param {object} o  { name, text, modifiers, rules, lasts: "round" (to the start of `from`'s next turn), "encounter" or "manual",
 *                      from: the craft whose turn it is counted on, more: further flags }
 */
export async function craftEffect({ name, text = "", modifiers = [], rules = [], lasts = "round", from = null, more = {} }) {
  const { EFFECT_DURATIONS, startFor } = await import("./effects.mjs");
  const line = m => ({ value: 0, formula: "", type: "", condition: "", group: "", useSkill: "", ...m });
  const data = { name, img: "icons/svg/aura.svg", description: text,
    flags: { [ID]: { modifiers: modifiers.map(line), rules, from: from?.name ?? "", fromActor: from?.uuid ?? "", ...more } } };
  const span = EFFECT_DURATIONS[lasts];
  if ( span ) {
    data.duration = { ...span };
    const turn = from ? turnTaker(from) : null;
    if ( turn && ["turnStart", "turnEnd"].includes(span.expiry) ) data.start = startFor(turn.parent, turn);
  }
  return data;
}

/** Put an effect on a craft or creature, whoever owns it. instead: the flag whose effects it replaces. */
export async function putOn(actor, data, { instead = "" } = {}) {
  if ( !actor ) return;
  if ( !actor.isOwner ) return relay("craftEffect", { actor: actor.uuid, data, instead });
  const old = instead ? actor.effects.filter(e => e.flags?.[ID]?.[instead]).map(e => e.id) : [];
  if ( old.length ) await actor.deleteEmbeddedDocuments("ActiveEffect", old);
  return data ? actor.createEmbeddedDocuments("ActiveEffect", [data]) : null;
}

/** Change a craft's own data, whoever owns it. */
export async function change(actor, changes) {
  if ( !actor ) return;
  return actor.isOwner ? actor.update(changes) : relay("craftUpdate", { actor: actor.uuid, changes });
}

/* -------------------------------------------- */
/*  Tactical Fire and Battlefield Effects       */
/* -------------------------------------------- */

const V = (key, data) => data ? game.i18n.format(`SAGA.Vehicle.${key}`, data) : game.i18n.localize(`SAGA.Vehicle.${key}`);
const escape = text => foundry.utils.escapeHTML(String(text ?? ""));
const Msg = () => foundry.documents.ChatMessage.implementation;
const speaker = actor => Msg().getSpeaker({ actor });

/** The tactic a craft has on: { item, option }. Null: none. */
export function tacticOn(vehicle) {
  const on = vehicle?.flags?.[ID]?.tactic, item = on ? vehicle.items.get(on.item) : null;
  return item ? { item, option: on.option ?? "", ending: !!on.ending } : null;
}

/** The options of a tactic that gives one of several things: the words of its modifiers. */
export const tacticOptions = item => [...new Set((item.system.modifiers ?? []).map(m => m.condition).filter(Boolean))];

/** Whether a craft has given its attacks up until its next turn (for a tactic, or Focused Fire). */
export const holdsFire = vehicle => !!vehicle.flags?.[ID]?.holdFire;

export const plainText = html => { const d = document.createElement("div"); d.innerHTML = html ?? ""; return d.textContent.trim(); };

/** Switch a tactic on. What it gives at once (a step up the condition track) is given here. */
export async function startTactic(vehicle, item, option = "") {
  await vehicle.update({ [`flags.${ID}.tactic`]: { item: item.id, option, ending: false }, [`flags.${ID}.holdFire`]: true });
  const aura = item.system.aura, reached = whoIn(vehicle, item);
  if ( aura.steps ) for ( const { actor } of reached ) {
    if ( actor.system.conditionPersistent || !("condition" in actor.system) ) continue;
    await change(actor, { "system.condition": Math.max(0, Math.min(SAGA.conditionTrack.length - 1, actor.system.condition - aura.steps)) });
  }
  return Msg().create({ speaker: speaker(vehicle), content: `<p><strong>${escape(item.name)}</strong></p><p>${escape(plainText(item.system.description))}</p>${
    (reached.length && !turnOnly(item)) ? `<p class="hint">${escape(V("tactic.reaches", { names: reached.map(t => t.name).join(", ") }))}</p>` : ""}` });
}

export const stopTactic = vehicle => vehicle.unsetFlag(ID, "tactic");

/** Whether a tactic is given as a craft's turn begins (always so where each craft chooses), and not by standing inside. */
const turnOnly = item => item.system.aura.atTurn || (item.system.aura.choose === "each");

/** Whether a craft has shields of its own that are up. */
const shieldsUp = vehicle => (vehicle.itemTypes?.vehicleSystem ?? []).some(i => (i.system.shieldCurrent > 0) && !i.flags?.[ID]?.out)
  && ![...(vehicle.effects ?? [])].some(e => e.active && (e.flags?.[ID]?.disables?.kind === "shields"));

/** Whether one token has the shelter of a friendly craft against another: it is within the craft's area, and the other is not. */
function sheltered(attacker, target) {
  const e = under(target.actor, "shelters"), by = e ? lookup(e.flags[ID].fromActor) : null, token = by ? craftToken(by) : null;
  const aura = by?.items.get(e.flags[ID].tactic?.split("|")[1])?.system.aura;
  return !!(token && aura && (token.parent === attacker.parent) && (attacker !== token) && !reaches(spaceIn(token), spaceIn(attacker), aura.radius, aura.wholly));
}

/** The craft that try to draw an enemy craft's fire to themselves: on the other side, in its sight, and not the one it shoots at. */
export const temptersOf = (mine, target) => !mine?.parent ? [] : mine.parent.tokens.filter(t => (t !== target) && isVehicle(t.actor) && !t.hidden && (t.disposition !== mine.disposition)
  && [...(tacticOn(t.actor)?.item.system.aura.does ?? [])].includes("temptsFire") && inSight(mine, t));

/** The tokens a tactic reaches now. */
export function whoIn(vehicle, item) {
  const mine = craftToken(vehicle), aura = item.system.aura;
  if ( !mine?.parent || ([...aura.does].includes("whileShielded") && !shieldsUp(vehicle)) ) return [];
  const here = spaceIn(mine);
  return mine.parent.tokens.filter(t => {
    if ( !t.actor || t.hidden || t.flags?.[ID]?.thing || !sameFloor(mine, t) ) return false;
    const self = t === mine, ally = t.disposition === mine.disposition;
    if ( self && !aura.self ) return false;
    if ( (aura.who === "allies") ? !ally : (aura.who === "enemies") ? ally : false ) return false;
    const s = t.actor.system, v = isVehicle(t.actor);
    return auraFits(aura, { size: s.size, kind: s.kind, vehicle: v, starship: v && !!SAGA.vehicleKinds[s.kind]?.starship }) && (self || reaches(here, spaceIn(t), aura.radius, aura.wholly));
  });
}

/** The effect a tactic puts on one it reaches. */
function tacticEffect(vehicle, item, option, token) {
  const aura = item.system.aura, mine = craftToken(vehicle), all = item.system.toObject().modifiers;
  const own = option;
  // (Where it reaches friend and foe alike, a modifier may be for one side only: its "versus" says "friends" or "foes".)
  const side = (token.disposition === mine?.disposition) ? "friends" : "foes";
  const modifiers = (aura.choose ? all.filter(m => m.condition === own).map(m => ({ ...m, condition: "" })) : all)
    .filter(m => !["friends", "foes"].includes(m.versus) || (m.versus === side)).map(m => ["friends", "foes"].includes(m.versus) ? { ...m, versus: "" } : m);
  return { name: (aura.choose && own) ? `${item.name}: ${own}` : item.name, img: item.img, description: plainText(item.system.description),
    flags: { [ID]: { modifiers, rules: [], tactic: `${vehicle.uuid}|${item.id}|${own}`, side: String(mine?.disposition ?? ""), fleet: [...aura.does], amount: aura.amount,
      dc: aura.dc, damage: aura.damage, times: aura.times, from: vehicle.name, fromActor: vehicle.uuid } } };
}

let syncing = null, again = false;

/** Every tactic that is on gives its effect to whoever it reaches, and to nobody else. Run by the GM's client. */
export async function syncTactics() {
  if ( !game.users.activeGM?.isSelf ) return;
  // One run at a time: asked for meanwhile, it runs once more.
  if ( syncing ) { again = true; return syncing; }
  syncing = (async () => {
    do {
      again = false;
      const want = new Map();
      for ( const vehicle of game.actors.filter(isVehicle) ) {
        const on = tacticOn(vehicle);
        if ( !on || turnOnly(on.item) ) continue;
        for ( const token of whoIn(vehicle, on.item) ) {
          const key = token.actor.uuid;
          if ( !want.has(key) ) want.set(key, { actor: token.actor, list: [] });
          want.get(key).list.push(tacticEffect(vehicle, on.item, on.option, token));
        }
      }
      const held = [...game.actors, ...game.scenes.contents.flatMap(s => s.tokens.filter(t => !t.actorLink).map(t => t.actor))].filter(a => a?.effects?.some(e => e.flags?.[ID]?.tactic));
      for ( const actor of new Set([...held, ...[...want.values()].map(w => w.actor)]) ) {
        const list = want.get(actor.uuid)?.list ?? [], has = actor.effects.filter(e => e.flags?.[ID]?.tactic);
        const gone = has.filter(e => !list.some(d => d.flags[ID].tactic === e.flags[ID].tactic)).map(e => e.id).filter(id => actor.effects.has(id));
        const fresh = list.filter(d => !has.some(e => e.flags[ID].tactic === d.flags[ID].tactic));
        if ( gone.length ) await actor.deleteEmbeddedDocuments("ActiveEffect", gone);
        if ( fresh.length ) { await actor.createEmbeddedDocuments("ActiveEffect", fresh); await entered(actor, fresh); }
      }
    } while ( again );
  })().finally(() => { syncing = null; });
  return syncing;
}

/** Someone has come into an area that tries to stop them, or fires on them: a check for its pilot to make. */
async function entered(actor, effects) {
  for ( const e of effects ) {
    const f = e.flags[ID], kind = ["stopsEntry", "shootsEntry"].find(key => f.fleet.includes(key));
    if ( kind && isVehicle(actor) ) await gauntlet(actor, e.name, f, kind);
    if ( f.fleet.includes("halts") ) await Msg().create({ speaker: speaker(actor), content: `<p>${escape(V("tactic.halted", { name: actor.name, what: e.name }))}</p>` });
  }
}

const gauntlet = (actor, name, f, kind) => Msg().create({ speaker: speaker(actor),
  content: `<p><strong>${escape(name)}</strong></p><p>${escape(V(`tactic.${kind}`, { name: actor.name, dc: f.dc }))}</p>
    <div class="saga-card-buttons"><button type="button" data-saga-gauntlet="1">${escape(V("tactic.check", { dc: f.dc }))}</button></div>`,
  flags: { [ID]: { gauntlet: { vehicle: actor.uuid, name, dc: f.dc, kind, damage: f.damage, times: f.times || 1 } } } });

/** Give a craft what a tactic has for those who begin a turn inside it: its own until its next turn begins, wherever it goes. */
async function giveForTurn(source, item, option, vehicle, token) {
  const made = tacticEffect(source, item, option, token), key = `${source.uuid}|${item.id}`, { tactic, ...flags } = made.flags[ID];
  const data = await craftEffect({ name: made.name, text: made.description, modifiers: flags.modifiers, from: vehicle, more: { ...flags, tacticTurn: key } });
  // (Chosen again in the same turn: the earlier choice goes. One from its last turn is ending by itself.)
  const now = (turnTaker(vehicle)?.parent ?? game.combat)?.round ?? null;
  const old = vehicle.effects.filter(e => (e.flags?.[ID]?.tacticTurn === key) && ((e.start?.round ?? null) === now)).map(e => e.id);
  if ( old.length ) await vehicle.deleteEmbeddedDocuments("ActiveEffect", old);
  return vehicle.createEmbeddedDocuments("ActiveEffect", [{ ...data, img: item.img }]);
}

/** A craft's turn begins inside areas: those for whoever begins a turn there, those that fire on it each turn, those that offer it a choice. */
export async function tacticsAtTurn(vehicle) {
  // (What its last turn's beginning gave it ends by itself.)
  const token = craftToken(vehicle);
  for ( const source of game.actors.filter(isVehicle) ) {
    const on = tacticOn(source);
    if ( !on || !token || !turnOnly(on.item) || !whoIn(source, on.item).includes(token) ) continue;
    if ( on.item.system.aura.choose !== "each" ) { await giveForTurn(source, on.item, on.option, vehicle, token); continue; }
    await Msg().create({ speaker: speaker(vehicle),
      content: `<p><strong>${escape(on.item.name)}</strong></p><p>${escape(V("tactic.pickOne", { name: vehicle.name }))}</p><div class="saga-card-buttons">${
        tacticOptions(on.item).map(o => `<button type="button" data-saga-tactic-pick="${escape(o)}">${escape(o)}</button>`).join("")}</div>`,
      flags: { [ID]: { tacticPick: { vehicle: vehicle.uuid, source: source.uuid, item: on.item.id } } } });
  }
  for ( const e of effectsOn(vehicle).filter(x => x.flags[ID].tactic) ) {
    const f = e.flags[ID];
    if ( f.fleet.includes("shootsEntry") ) await gauntlet(vehicle, e.name, f, "shootsEntry");
    if ( f.fleet.includes("drifts") ) await (await import("./triggers.mjs")).giveMove(vehicle, 1, false, e.name);
  }
}

/* -------------------------------------------- */
/*  Focused Fire                                */
/* -------------------------------------------- */

/** Squares marked on the map under fire, shown to everyone as a region while it lasts. */
export async function markSquares(vehicle, { scene, squares, ...rest }) {
  await clearSquares(vehicle);
  await vehicle.update({ [`flags.${ID}.focus`]: { scene, squares, ...rest }, [`flags.${ID}.holdFire`]: true });
  return relay("focusRegion", { vehicle: vehicle.uuid });
}

export async function clearSquares(vehicle) {
  const was = vehicle.flags?.[ID]?.focus;
  if ( !was ) return;
  if ( was.region ) await relay("dropRegion", { scene: was.scene, region: was.region });
  return vehicle.unsetFlag(ID, "focus");
}

/** The craft whose fire falls on a token. */
export function underFocus(token) {
  return game.actors.filter(a => isVehicle(a) && (a.flags?.[ID]?.focus?.scene === token.parent.id) && onSquares(spaceIn(token), a.flags[ID].focus.squares));
}

/* -------------------------------------------- */

/** Called once, at init. */
export function registerFleet() {
  onRelay("craftEffect", async ({ actor, data, instead }) => putOn(await fromUuid(actor), data, { instead }));
  onRelay("craftUpdate", async ({ actor, changes }) => (await fromUuid(actor))?.update(changes));
  onRelay("focusRegion", async ({ vehicle: uuid }) => {
    const vehicle = await fromUuid(uuid), focus = vehicle?.flags?.[ID]?.focus, scene = game.scenes.get(focus?.scene);
    if ( !scene ) return;
    const g = scene.grid.size, i0 = Math.min(...focus.squares.map(s => s.i)), j0 = Math.min(...focus.squares.map(s => s.j)), n = Math.round(Math.sqrt(focus.squares.length));
    const [region] = await scene.createEmbeddedDocuments("Region", [{ name: `${vehicle.name}: ${V("act.focusedFire")}`, color: "#f07a66", visibility: CONST.REGION_VISIBILITY.ALWAYS,
      shapes: [{ type: "rectangle", x: i0 * g, y: j0 * g, width: n * g, height: n * g }], flags: { [ID]: { focus: uuid } } }]);
    if ( region ) await vehicle.setFlag(ID, "focus", { region: region.id });
  });
  onRelay("dropRegion", async ({ scene, region }) => { const s = game.scenes.get(scene); if ( s?.regions.has(region) ) await s.deleteEmbeddedDocuments("Region", [region]); });

  // What friendly craft give of cover: asked by cover.mjs, which knows nothing of craft.
  globalThis.SAGA_sheltered = sheltered;
  // A ship's shields going down or up, where what it does depends on them.
  Hooks.on("updateItem", (item, changed) => { if ( (item.type === "vehicleSystem") && ("shieldCurrent" in (changed.system ?? {})) && tacticOn(item.parent) ) soon(); });
  // Whoever moves in or out of an area, and any change of what is switched on.
  const soon = foundry.utils.debounce(() => syncTactics(), 80);
  Hooks.on("updateToken", (token, changed) => { if ( ["x", "y", "hidden", "disposition", "width", "height"].some(key => key in changed) ) soon(); });
  for ( const hook of ["createToken", "deleteToken"] ) Hooks.on(hook, () => soon());
  Hooks.on("updateActor", (actor, changed) => { const f = changed.flags?.[ID]; if ( f && Object.keys(f).some(key => /tactic/.test(key)) ) soon(); });
  Hooks.on("deleteItem", item => { if ( (item.type === "vehicleSystem") && (item.system.category === "tactic") ) soon(); });
  // A smoke screen (an area that does "smoke"): whoever of the creatures inside makes a Stealth check has concealment while the smoke is on them.
  Hooks.on("createActiveEffect", (effect, options, userId) => {
    const f = effect.flags?.[ID], actor = effect.parent;
    if ( (userId !== game.user.id) || !(f?.fleet ?? []).includes("smoke") || !actor || isVehicle(actor) ) return;
    const ship = lookup(String(f.tactic ?? "").split("|")[0]);
    foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), flags: { [ID]: { smoke: { actor: actor.uuid, effect: effect.id } } },
      content: `<div class="saga-effect-card"><p>${foundry.utils.escapeHTML(V("did.inSmoke", { name: actor.name, ship: ship?.name ?? effect.name }))}</p><button type="button" data-saga-smoke><i class="fa-solid fa-dice-d20" inert></i> ${foundry.utils.escapeHTML(V("did.smokeCheck"))}</button></div>` });
  });
  Hooks.on("deleteActiveEffect", (effect, options, userId) => {
    if ( (userId !== game.user.id) || !(effect.flags?.[ID]?.fleet ?? []).includes("smoke") ) return;
    const mine = [...(effect.parent?.effects ?? [])].filter(e => e.flags?.[ID]?.smokeOf === effect.id).map(e => e.id);
    if ( mine.length ) effect.parent.deleteEmbeddedDocuments("ActiveEffect", mine);
  });
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const smoke = message.flags?.[ID]?.smoke, button = smoke ? html.querySelector("[data-saga-smoke]") : null;
    if ( button ) button.addEventListener("click", async () => {
      const actor = lookup(smoke.actor);
      if ( !actor?.isOwner ) return ui.notifications.warn("SAGA.Roll.notYours", { localize: true });
      if ( !actor.effects.has(smoke.effect) ) return ui.notifications.warn(V("refuse.noSmoke", { name: actor.name }));
      const { rollUse, findUse } = await import("./skilluse.mjs"), { promptCheck } = await import("./rolls.mjs");
      const card = await rollUse(actor, "stealth", findUse("stealth-sneak", actor), { prompt: promptCheck });
      const total = card?.flags?.[ID]?.roll?.total;
      if ( !Number.isFinite(total) ) return;
      // (Concealment from everyone, kept until the smoke is no longer on them.)
      const had = [...actor.effects].filter(e => e.flags?.[ID]?.smokeOf === smoke.effect).map(e => e.id);
      if ( had.length ) await actor.deleteEmbeddedDocuments("ActiveEffect", had);
      await actor.createEmbeddedDocuments("ActiveEffect", [{ name: V("did.smokeHides"), img: "icons/svg/blind.svg", statuses: ["concealed"], flags: { [ID]: { smokeOf: smoke.effect } } }]);
      return foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), content: `<p>${foundry.utils.escapeHTML(V("did.smokeHidden", { name: actor.name, total }))}</p>` });
    });
  });
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const pick = message.flags?.[ID]?.tacticPick;
    if ( pick ) for ( const button of html.querySelectorAll("[data-saga-tactic-pick]") ) button.addEventListener("click", async () => {
      const vehicle = lookup(pick.vehicle);
      if ( !vehicle?.isOwner ) return ui.notifications.warn(V("notYours", { name: vehicle?.name ?? "" }));
      const source = lookup(pick.source), item = source?.items.get(pick.item), token = craftToken(vehicle);
      if ( item && token ) await giveForTurn(source, item, button.dataset.sagaTacticPick, vehicle, token);
    });
  });
}
