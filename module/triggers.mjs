/**
 * What something of a creature's does because of how an attack went: "when you bring an enemy to 0 hit points, attack
 * another", "when an attack misses you, move 2 squares", "on damage past its threshold, the target is at -5".
 *
 * An effect of a talent, feat or class says what sets it off (`trigger`) and what the attack must have been
 * (`triggerWhen`, `triggerUnless`, `triggerGroup`, `triggerSize`, `triggerDefense`, `triggerNear`). What it then does is the
 * effect itself, and besides that:
 *   grants    an attack or movement that costs no action (`grantSquares`, `grantSafe`: it provokes nothing)
 *   regains   a spent power, all of them, a Force Point for this encounter, a second wind
 *   pushes    squares the other creature is moved, to where its user points
 * Anything that is a choice (a price, an action, a move, an attack, or one marked `asks`) is offered as a button to whoever
 * owns the creature; the rest simply happens. Its uses are counted as any effect's are, by the round or turn as well.
 *
 * What follows damage is settled when the damage is applied, by the GM's client. What follows an attack that missed, or
 * any attack at all, is offered on that attack's own card.
 */
import { sameFloor } from "./cover.mjs";
import { areaReaches } from "./area.mjs";
import { canPayForce } from "./darksite.mjs";
import { wentSomewhere, squaresOf as squaresTaken, standsRough } from "./ground.mjs";
import { SAGA } from "./config.mjs";
import { relay, onRelay } from "./relay.mjs";
import { travelOf } from "./attacks.mjs";
import { effectName, kindOf, usesOf, useEffect, answersDamage, startFor, spendItemUse, countsApart, followsOwnUse, markTaken, EFFECT_DURATIONS, aidOnRoll } from "./effects.mjs";
import { reworkDamage } from "./damage.mjs";
import { placeOf } from "./near.mjs";
import { squaresApart, squaresOff } from "./threat.mjs";
import { evalFormula, formulaData, readyDice } from "./formula.mjs";
import { turnOf, giveExtra, owe, takeSlot } from "./turn.mjs";
import { largerDice, bandsOf } from "./traits.mjs";
import { rangeLimits } from "./range.mjs";
import { rollModifiers } from "./modifiers.mjs";
import { isDeed, doDeed, followersBeside } from "./deeds.mjs";
import { mountOf, mountFor } from "./riding.mjs";
import { crewOf } from "./leading.mjs";
import { linkedTo, mostOf, pickSome, squadFor, pushAround } from "./allies.mjs";
import { hasItem, underAll } from "./powerfields.mjs";
import { unleashedNamed } from "./unleashed.mjs";
import { tokenIn, fightOf } from "./standing.mjs";
import { partAnswers } from "./parts.mjs";

const ID = "saga-edition";
const T = (key, data) => data ? game.i18n.format(`SAGA.Trigger.${key}`, data) : game.i18n.localize(`SAGA.Trigger.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/**
 * Whether what happened sets an effect off.
 * @param {object} def     The effect
 * @param {object} ev      { keys: Set, when: string[], group, sizeDiff, distance, beats: {fortitude, will} }
 * @param {string} [chosen]  The weapon group chosen on the item
 */
export function setsOff(def, ev, chosen = "", power = "", special = "", skill = "") {
  if ( !def.trigger || !ev.keys.has(def.trigger) ) return false;
  if ( def.triggerDamageOver && !((ev.damage ?? 0) > (ev.ownDefenses?.[def.triggerDamageOver] ?? Infinity)) ) return false;
  const when = new Set(ev.when ?? []);
  if ( [...(def.triggerWhen ?? [])].some(k => !when.has(k)) || [...(def.triggerUnless ?? [])].some(k => when.has(k)) ) return false;
  // "@specialized": a group the owner has Weapon Specialization in.
  const group = (def.triggerGroup === "@chosen") ? (chosen || "?") : (def.triggerGroup === "@specialized") ? (special || "?") : (def.triggerGroup ?? "");
  if ( group && !group.split(",").some(g => g.trim().toLowerCase() === String(ev.group ?? "").trim().toLowerCase()) ) return false;
  if ( ((def.triggerSize ?? null) !== null) && ((ev.sizeDiff ?? 0) > def.triggerSize) ) return false;
  if ( (def.triggerNth > 0) && !((ev.nth ?? 0) >= def.triggerNth) ) return false;
  if ( def.triggerDefense && !ev.beats?.[def.triggerDefense] ) return false;
  if ( def.triggerVersus && (ev.versus !== def.triggerVersus) ) return false;
  if ( (def.triggerFailBy > 0) && !((ev.dc ?? 0) - (ev.total ?? 0) <= def.triggerFailBy) ) return false;
  if ( def.triggerOtherDark && !((ev.otherDark ?? 0) > 0) ) return false;
  if ( def.triggerLower && !((ev.levelDiff ?? 0) < 0) ) return false;
  if ( def.triggerNotLower && ((ev.levelDiff ?? 0) < 0) ) return false;
  // One thing alone (a use, a power, a descriptor): any of those named.
  const only = [...(def.triggerTags ?? [])].map(t => (t === "@chosenPower") ? (power || "?") : (t === "@chosenSkill") ? (skill || "?") : t).map(t => String(t).trim().toLowerCase()).filter(Boolean), tags = (ev.tags ?? []).map(t => String(t).toLowerCase());
  if ( only.length && !only.some(t => tags.includes(t)) ) return false;
  if ( [...(def.triggerNotTags ?? [])].some(t => tags.includes(String(t).trim().toLowerCase())) ) return false;
  if ( def.triggerOtherHas && !(ev.otherHas ?? []).some(n => String(n).toLowerCase().includes(def.triggerOtherHas.toLowerCase())) ) return false;
  if ( def.triggerAboutHas && !(ev.aboutHas ?? []).some(n => String(n).toLowerCase().includes(def.triggerAboutHas.toLowerCase())) ) return false;
  // (Only between two creatures one of whom carries an effect of this name from the other: Link, either way round.)
  if ( def.triggerBound && !(ev.bound ?? []).some(n => String(n).toLowerCase().includes(def.triggerBound.toLowerCase())) ) return false;
  if ( def.sizeUpTo && ev.otherSize ) { const order = Object.keys(SAGA.sizes); if ( order.indexOf(ev.otherSize) > order.indexOf(def.sizeUpTo) ) return false; }
  const far = def.nearDealer ? ev.dealerFar : ev.distance;
  // (Within the point-blank range of the weapon in hand: `pointBlank` is that range for whoever it is told to, see pointBlankOf.)
  if ( def.triggerPointBlank && !(Number.isFinite(ev.pointBlank) && Number.isFinite(far) && (far <= ev.pointBlank)) ) return false;
  return !((def.triggerNear > 0) && ((far === null) || (far === undefined) || (far > def.triggerNear)));
}

/** What damage that was applied sets off, for whoever dealt it and for whoever took it. */
export function damageKeys(r, crit = false) {
  const down = ["down", "stunned", "disabled", "dead"].includes(r.outcome);
  return { dealt: new Set(["hit", ...(crit ? ["crit"] : []), ...((r.taken > 0) ? ["damage"] : []), ...(r.over ? ["threshold"] : []), ...(down ? ["drop"] : []), ...((down && r.over) ? ["destroyed"] : [])]),
    // (Brought down by it, there is nothing left to answer with.)
    taken: new Set([...(down ? ["hurtDrop"] : []), ...(((r.taken > 0) && !down) ? ["hurt"] : []), ...((r.over && !down) ? ["hurtThreshold"] : []), ...((crit && (r.taken > 0)) ? ["hurtCrit"] : [])]) };
}

/** Hits settled in the round under way, by attacker, weapon and target: the second of a full attack is told as "hitAgain". Kept by the GM's client. */
const strikes = { round: "", hits: new Map() };
function secondHit(card, them) {
  const r = card?.flags?.[ID]?.roll;
  if ( !r?.round || !r.item || !them || !(r.when ?? []).includes("fullAttack") ) return false;
  if ( strikes.round !== r.round ) { strikes.round = r.round; strikes.hits.clear(); }
  const key = `${r.actor}|${r.item}|${them.uuid}`, had = strikes.hits.get(key) ?? new Set();
  if ( had.has(card.id) ) return false;
  strikes.hits.set(key, had.add(card.id));
  return had.size === 2;
}

/**
 * Whether what follows a success with the item's own skill use is done without asking: it is not marked as a choice (`asks`),
 * costs nothing (no Force or Destiny Point, no action but a free one) and waits on no further check of its own.
 */
export const straightOn = (item, def) => followsOwnUse(item, def) && !def.asks && !def.cost && !(def.action && (def.action !== "free")) && !def.checkSkill && !def.amountMax;

/** Whether it is a choice of its owner's. */
export const isOffer = (def, item) => !!(def.asks || answersDamage(def) || def.cost || def.grants || def.pushes || def.pushesFormula || def.addsToRoll || def.negates || def.makesReroll || def.parries || def.takesReadied || isDeed(def) && !(def.lowerTier && !def.asks) && !def.setsHazard && !def.hurtsNear || def.freeTrip || def.undoesPush || def.forgoesPowers || def.checkSkill || def.landsOn || def.placesBeyond || (def.regains === "power") || (def.action && (def.action !== "free")) || (def.amountMax && item));

/* -------------------------------------------- */

/** Everyone of one side within so many squares of a creature, in the shape effects take their targets in. */
export function nearTo(actor, squares, who = "allies") {
  const mine = tokenOf(actor), scene = mine?.parent;
  if ( !scene ) return [];
  return scene.tokens.filter(t => (t !== mine) && t.actor && !t.hidden && !t.actor.statuses?.has("dead") && ((who === "allies") === (t.disposition === mine.disposition)) && sameFloor(mine, t)
    && (squaresApart(placeOf(mine), placeOf(t), scene.grid.size) <= squares)).map(t => aimAt(t.actor));
}

/** A creature's token; for one aboard a vehicle, the vehicle's. */
// (From the world's documents, so that what the GM's client settles does not hang on the scene it has in view: see standing.mjs.)
const tokenOf = actor => tokenIn(actor) ?? tokenIn(rideOf(actor));
export const rideOf = actor => { try { const u = actor?.flags?.[ID]?.vehicle; return u ? fromUuidSync(u) : null; } catch { return null; } };
/** Who hears of what is done near a token: the creature, or those aboard a vehicle. */
export const listenersOf = t => (t?.actor?.type === "vehicle") ? crewOf(t.actor) : (t?.actor ? [t.actor] : []);
const hears = (actor, keys) => !!actor?.items?.some(i => (i.system.effects ?? []).some(e => keys.includes(e.trigger)));
/** What an effect may read of the other creature: its defenses, and the effects it carries. */
const defensesOf = a => ({ level: a?.system?.level ?? 0, will: a?.system?.defenses?.will?.total ?? 0, reflex: a?.system?.defenses?.reflex?.total ?? 0, fortitude: a?.system?.defenses?.fortitude?.total ?? 0 });
/** The effects that bind two creatures: those one of them carries from the other, by name. */
export const boundBy = (a, b) => (a && b) ? [[a, b], [b, a]].flatMap(([one, from]) => [...(one.effects ?? [])].filter(e => e.active && (e.flags?.[ID]?.fromActor === from.uuid)).map(e => e.name)) : [];
const aboutOther = other => ({ foe: defensesOf(other), otherSize: other?.system?.size ?? "", otherDark: other?.system?.darkSide ?? 0, otherHas: [...(other?.effects ?? [])].filter(e => e.active).map(e => e.name) });
/** A creature's mount, when it rides a living one (not a vehicle it is aboard). */
const steedOf = actor => { try { const u = actor?.flags?.[ID]?.mount; return u ? fromUuidSync(u) : null; } catch { return null; } };
/** A creature in the shape the effects take their targets in, whether or not its scene is the one in view. */
export const aimAt = actor => { const doc = tokenOf(actor); return { actor, document: doc, id: doc?.id ?? "", name: doc?.name ?? actor.name }; };

/** Whether something may be used at all now: switched on, high enough a level, uses left. */
function ready(actor, item, index) {
  const def = item.system.effects[index], s = item.system;
  // (What follows from an effect already in place, "To Me!", was paid for when that one was used.)
  // (So was what follows from the check the item itself gives: its use went with the check.)
  if ( (s.activatable && !s.active) || (s.limit && s.used && !def.needsEffect && !countsApart(item, def) && !followsOwnUse(item, def)) ) return false;
  if ( (def.fromLevel > 0) && (item.type === "class") && ((s.levels ?? 0) < def.fromLevel) ) return false;
  if ( def.cost && !canPayForce(actor, item) ) return false;
  if ( (def.redirects === "mount") && !mountFor(actor, def) ) return false;
  if ( def.whileWorn && !s.equipped ) return false;
  if ( def.takesReadied && fightOf(actor) && !fightOf(actor).getCombatantsByActor?.(actor)?.some(c => c.getFlag(ID, "readied")) ) return false;
  if ( actor.system.suspended?.has(item.id) || (def.needsState && !actor.system.states?.has(def.needsState)) ) return false;
  if ( def.needsEffect && !underAll(def.needsEffect, n => actor.effects.some(e => carries(e, n))) ) return false;
  if ( def.needsItem && !hasItem(actor.items, def.needsItem) ) return false;
  if ( def.onRoughGround && !standsRough(tokenOf(actor)) ) return false;
  // (A move its formula brings to no squares at all is nothing to offer.)
  if ( (def.grants === "move") && def.grantSquares && (squaresOf(actor, def) === 0) ) return false;
  if ( def.oneAtATime && markTaken(actor, item, def) ) return false;
  if ( def.spendsCharge && !chargeOf(actor, def.spendsCharge) ) return false;
  if ( def.spendsPower && !unspentPower(actor, def.spendsPower) ) return false;
  // (An ally must carry its link; the weapon it is for must be in hand; and some things are for its owner's first turn alone.)
  if ( (def.takesFor === "linked") && !linkedTo(actor, item) ) return false;
  if ( def.grantGroup && !weaponsFor(actor, item, def).length ) return false;
  if ( def.firstTurnOnly && !onFirstTurn(actor) ) return false;
  // (Something that ends effects of a kind, set off with none of them on its owner, has nothing to do: unless that is not all it does.)
  if ( def.trigger && [...(def.endsKinds ?? [])].length && onlyEnds(def) && !actor.effects.some(e => kindsOf(e).some(k => def.endsKinds.has?.(k) ?? [...def.endsKinds].includes(k))) ) return false;
  const count = usesOf(actor, item, index);
  return !count || (count.left > 0);
}

/** Whether ending effects of a kind is all an effect does: it moves nobody on the track, heals, gives or changes nothing besides. */
export const onlyEnds = def => !(def.steps || def.heal || def.tempHp || def.damage || def.grants || def.regains || def.givesAction || (def.modifiers ?? []).length || [...(def.statuses ?? [])].length);

/** The kinds of effect an Active Effect is: its own, or its hazard's. */
const kindsOf = e => [...(e.flags?.[ID]?.kinds ?? []), ...(e.flags?.[ID]?.hazard?.system?.kinds ?? [])];

/** Whether an effect a creature carries is the one named: of that item, or of that name. */
export const carries = (e, name) => e.active && ((e.flags?.[ID]?.of === name) || e.name.toLowerCase().includes(String(name).toLowerCase()));
/** A carried thing of this name with a charge left. */
const chargeOf = (actor, name) => (actor.itemTypes?.equipment ?? []).find(i => i.name.toLowerCase().includes(name.toLowerCase()) && (i.system.chargesLeft > 0) && !["stowed", "dropped"].includes(i.system.carry));

/** A Force power of this name still to be used. */
export const unspentPower = (actor, name) => (actor.itemTypes?.forcePower ?? []).find(p => !p.system.spent && ((String(name).trim() === "*") || (p.name.toLowerCase() === String(name).trim().toLowerCase()))) ?? null;
/** The weapons in hand of the group or the kind an effect's attack is tied to ("@chosen": what its item was taken for). Never heavy ones or a craft's. */
const weaponsFor = (actor, item, def) => { const want = String((def.grantGroup === "@chosen") ? (item.system.weaponGroup || "?") : (def.grantGroup ?? "")).trim().toLowerCase();
  return (actor.itemTypes?.weapon ?? []).filter(w => (w.system.natural || (w.system.carry === "held")) && !/^(heavy|vehicle)/i.test(w.system.group ?? "") && ([w.system.group, w.name].some(n => String(n ?? "").trim().toLowerCase() === want))); };
/** Whether it is a creature's first turn of the fight: the first round, or the second for one the first caught by surprise. */
const onFirstTurn = actor => { const c = fightOf(actor), e = c?.started ? turnOf(actor) : null; return !!e && ((c.round <= 1) || ((c.round === 2) && c.getFlag(ID, "surprise") && (c.combatants.find(x => x.actor === actor)?.getFlag(ID, "aware") === false))); };

/** Whether something is only used up: it would answer if any of its uses were left. */
const spentOut = (actor, item, index) => { const s = item.system, count = usesOf(actor, item, index); return ((s.limit && s.used && !countsApart(item, s.effects[index]) && !followsOwnUse(item, s.effects[index])) || (count && (count.left <= 0))) && !(s.activatable && !s.active) && !((s.effects[index].fromLevel > 0) && (item.type === "class") && ((s.levels ?? 0) < s.effects[index].fromLevel)); };

/** The effect of its user's that one is taken in place of: with the weapon it is for, where it is for one. */
export const givenUp = (actor, item, def, weapon) => def.spendsEffect ? actor.effects.find(e => e.active && (e.origin === item.uuid) && e.name.startsWith(`${item.name}: ${def.spendsEffect}`) && (!e.flags?.[ID]?.onWeapon || (e.flags[ID].onWeapon === weapon))) ?? null : null;

/** Everything of a creature's that an event sets off: { item, index, def }. With `spent`, what is used up too, marked `gone`. */
function answering(actor, ev, { spent = false } = {}) {
  const out = [];
  const special = (actor?.items ?? []).filter(i => i.system.rules?.has?.("weaponSpecialization")).map(i => (i.system.weaponGroup ?? "").trim()).filter(Boolean).join(",");
  // (What is offered to its owner's allies is not the owner's own to take.)
  // (What an Unleashed Ability that bears on this roll does as it comes off is heard too: it is no item of its user's.)
  for ( const item of [...(actor?.items ?? []), ...(actor?.items ? unleashedNamed(ev.tags).filter(u => !actor.items.some(i => i.name === u.name)) : [])] ) for ( const [index, def] of (item.system.effects ?? []).entries() ) {
    // (Asked only of what needs it: how far point-blank reaches for this creature now.)
    if ( def.triggerPointBlank && (ev.pointBlank === undefined) ) ev.pointBlank = pointBlankOf(actor);
    // (A part's or template's effect answers what was done with the weapon it is on, or to the wearer of the armor it is on.)
    if ( (item.type === "upgrade") && def.trigger && !partAnswers(actor, item, ev) ) continue;
    // (What a weapon's own hit brings, that weapon's hit brings.)
    if ( (item.type === "weapon") && ["attack", "landed", "miss", "hit", "crit", "natural20", "damage", "threshold", "drop", "destroyed"].includes(def.trigger) && (ev.weapon !== item.id) ) continue;
    // (Nor in another of its forms than the one it belongs to.)
    if ( def.inForm && (item.type === "weapon") && (item.system.activeForm?.label !== def.inForm) ) continue;
    if ( !(def.forAllies > 0) && setsOff(def, ev, item.system.weaponGroup, item.system.chosenPower, special, item.system.chosenSkill) && (!def.spendsEffect || givenUp(actor, item, def, ev.weapon)) && followerBy(actor, def, ev.whom) ) { if ( ready(actor, item, index) ) out.push({ item, index, def }); else if ( spent && spentOut(actor, item, index) ) out.push({ item, index, def, gone: true }); }
  }
  return out;
}

/** What a follower does about somebody (`grantTo` "follower") is set off only with such a follower standing beside them. */
const followerBy = (actor, def, whom) => !((def.grantTo === "follower") && def.trigger && whom) || followersBeside(actor, whom).some(f => !def.followerSpecies || (f.itemTypes.species ?? []).some(s => s.name.trim().toLowerCase() === def.followerSpecies.trim().toLowerCase()));

/**
 * How far "point-blank" reaches, from the limits of the weapons a creature could use: the far end of the first range band.
 *   aboard a craft at a station with weapons: those weapons' (at the craft's own scale), the longest of them;
 *   else with ranged weapons in hand: theirs, the longest of them (which one is used is the attacker's choice afterwards);
 *   else: its melee reach (what it threatens: an attack of opportunity with a melee weapon reaches no farther).
 * @param {object} o   { station: number[][], ranged: number[][], reach: number }: range limits as rangeLimits / weaponRanges give them
 * @returns {number|null}  In squares of the map; null: not known
 */
export function pointBlankFrom({ station = [], ranged = [], reach = null } = {}) {
  const first = list => list.map(l => l?.[0]).filter(n => Number.isFinite(n) && (n > 0));
  const craft = first(station), held = first(ranged);
  return craft.length ? Math.max(...craft) : held.length ? Math.max(...held) : (Number.isFinite(reach) ? reach : null);
}

/** Whether a craft fights at starship scale (its own `scale`: it picks the speed and the weapon ranges used). */
export const aboardStarship = ship => ship?.system?.scale === "starship";

/** The same for a creature as it stands now: the weapons of its station aboard a craft, the ranged weapons it holds, its reach. */
export function pointBlankOf(actor) {
  const ship = rideOf(actor), seats = (ship?.system?.stations ?? []).filter(st => st.actor === actor.uuid);
  let station = [];
  if ( ship && seats.length && craft ) try { station = craft.systemsOf(ship).filter(w => (w.system.category === "weapon") && seats.some(st => craft.firesFrom(ship, w, st))).map(w => craft.weaponRanges(w.system, ship.system.scale)); } catch { station = []; }
  // (Aboard a craft on a starship-scale map nothing in hand reaches another craft: only its station's weapons count, and with none there is no such range.)
  if ( aboardStarship(ship) ) return pointBlankFrom({ station });
  const ranged = (actor?.itemTypes?.weapon ?? []).filter(w => w.system.ranged && (w.system.carry === "held")).map(w => bandsOf(w.system, rangeLimits(w.system, SAGA.weaponRanges)));
  return pointBlankFrom({ station, ranged, reach: actor?.system?.reach ?? 1 });
}
/** (A craft's weapons are read by vehicle.mjs: loaded beside this module, not before it.) */
let craft = null;
import("./vehicle.mjs").then(m => { craft = m; }).catch(() => {});

/** The weapon an attack was made with. Bare hands are no item: what is asked of them here is known. */
const weaponBy = (actor, id) => actor?.items?.get(id) ?? ((id === "sagaUnarmedStrik") ? { system: { ranged: false, group: "Unarmed" } } : null);

/** What an attack's card says of it, as an event. */
function eventOf(message, owner, other, keys) {
  const r = message?.flags?.[ID]?.roll ?? {}, weapon = owner && r.actor ? weaponBy(fromUuidSync(r.actor), r.item) : null, order = Object.keys(SAGA.sizes);
  const a = tokenOf(owner), b = tokenOf(other), total = r.total ?? 0;
  return { keys, whom: other ?? null, when: [...(r.when ?? []), ...(r.aimed ? ["aim"] : []), ...(r.stun ? ["stun"] : []), ...(r.forceBonus ? ["forceSpent"] : []), ...(r.area?.length ? ["area"] : []), ...(weapon ? [weapon.system.ranged ? "ranged" : "melee"] : [])], group: weapon?.system.group ?? r.group ?? "",
    sizeDiff: order.indexOf(other?.system.size) - order.indexOf(owner?.system.size), weapon: r.item ?? "",
    // (What was traded on the attack, and the dice of damage given up, by the item it was done with: "@paid" for that item.)
    paid: { ...Object.fromEntries((r.carried ?? []).filter(c => c.amount).map(c => [c.of, c.amount])), ...(r.damageRoll?.gaveUp ?? {}) }, natural: r.natural ?? 0,
    tags: [...(r.tags ?? []), ...(r.sources ?? []), ...(r.carried ?? []).map(c => c.name.split(":")[0]), ...(r.carried ?? []).map(c => c.of).filter(Boolean), ...Object.keys(r.damageRoll?.gaveUp ?? {}), ...(r.damageType ? [r.damageType] : [])], levelDiff: (other?.system.level ?? 0) - (owner?.system.level ?? 0), distance: (a && b && (a.parent === b.parent)) ? squaresApart(placeOf(a), placeOf(b), a.parent.grid.size) : null,
    versus: r.verdict?.versus ?? "reflex", defense: r.verdict?.defense ?? 0, force: r.forceBonus ?? 0, total,
    ownDefenses: Object.fromEntries(Object.entries(owner?.system?.defenses ?? {}).map(([k, d]) => [k, d?.total ?? 0])), die: Number(/d(\d+)/.exec(weapon?.system.damage ?? "")?.[1] ?? 6),
    beats: { fortitude: total >= (other?.system.defenses?.fortitude?.total ?? Infinity), will: total >= (other?.system.defenses?.will?.total ?? Infinity),
      // (With the size bonus a larger creature has to it; and its damage threshold.)
      fortitudeSize: total >= (other?.system.defenses?.fortitude?.total ?? Infinity) + (SAGA.powerSizeBonus?.[other?.system.size] ?? 0), threshold: total >= (other?.system.threshold?.total ?? Infinity) }, ...aboutOther(other) };
}

/** What has been told of by words alone (a use, a power, a turn): an event with no attack behind it. */
function eventFrom(owner, other, keys, { tags = [], versus = "", when = [], total = 0, damage = 0, dc = 0, message = "", from = null, skill = "", power = "", distance = undefined } = {}) {
  const a = tokenOf(owner), b = tokenOf(other), order = Object.keys(SAGA.sizes);
  return { keys: new Set(keys), whom: other ?? null, when, damage, dc, total, message, from, skill, power, bound: boundBy(owner, other), ownDefenses: Object.fromEntries(Object.entries(owner?.system?.defenses ?? {}).map(([k, d]) => [k, d?.total ?? 0])), levelDiff: (other?.system.level ?? 0) - (owner.system.level ?? 0), group: "", tags, versus, weapon: "", sizeDiff: other ? order.indexOf(other.system.size) - order.indexOf(owner.system.size) : 0,
    // (`distance`: said by whoever tells it, where the other has already gone from the place that counts: it left a square.)
    distance: (distance !== undefined) ? distance : (a && b && (a.parent === b.parent)) ? squaresApart(placeOf(a), placeOf(b), a.parent.grid.size) : null,
    beats: { fortitude: total >= (other?.system.defenses?.fortitude?.total ?? Infinity), will: total >= (other?.system.defenses?.will?.total ?? Infinity),
      // (With the size bonus a larger creature has to it; and its damage threshold.)
      fortitudeSize: total >= (other?.system.defenses?.fortitude?.total ?? Infinity) + (SAGA.powerSizeBonus?.[other?.system.size] ?? 0), threshold: total >= (other?.system.threshold?.total ?? Infinity) }, ...aboutOther(other) };
}

/** Something happened to or by a creature, and is told to whatever of its own answers it. */
export const tell = (owner, other, keys, about = {}) => owner?.items ? settle(owner, other, eventFrom(owner, other, keys, about), about) : null;

/** One check against several is told of once for each: what it gives the allies is still offered once. */
const givenOnce = new Set();
function firstOf({ item, index, def }, ev, actor) {
  if ( (def.grantTo !== "allies") || !ev.message ) return true;
  const key = [ev.message, actor.uuid, item.id, index, [...ev.keys].join()].join("|");
  if ( givenOnce.has(key) ) return false;
  givenOnce.add(key);
  return true;
}

/** What it offers, in words: the attack or the move, with its name. */
function offerText(actor, item, def) {
  const more = def.grants === "move" ? T((squaresOf(actor, def) === 1) ? "toMoveOne" : "toMove", { n: squaresOf(actor, def) }) : def.grants ? T(`to.${def.grants}`).replace(T("noAction"), def.action ? `: ${game.i18n.localize(`SAGA.Action.${def.action}`).toLowerCase()}` : T("noAction")) : def.pushes ? T((def.pushes === 1) ? "toPushOne" : "toPush", { n: def.pushes }) : def.pushesFormula ? T("toPushSome") : def.takesFor ? T(`takes.${def.takesFor}`) : ((def.cutTimes ?? null) !== null) ? (!def.cutTimes ? T("cutAll") : def.label ? "" : T((def.cutTimes === 0.5) ? "cutHalf" : "cutTimes", { n: def.cutTimes })) : def.cutBy ? T("cutBy") : "";
  return [effectName(item, def), more].filter(Boolean).join(" · ") + (def.cost ? ` (${T("costsForce")})` : "");
}
const squaresOf = (actor, def) => Math.max(0, Math.floor(evalFormula(def.grantSquares || "@speed", { speed: actor.system.movement?.total ?? actor.system.speed ?? 6, level: actor.system.level ?? 1,
  abilities: Object.fromEntries(Object.entries(actor.system.abilities ?? {}).map(([k, a]) => [k, { mod: a.mod, value: a.value }])) })));

/** What an effect's formulas may read of what set it off: the damage, the Force Point's roll, the check's total and DC, the weapon's die. */
const varsOf = ev => ({ damage: ev.damage ?? 0, force: ev.force ?? 0, total: ev.total ?? 0, dc: ev.dc ?? 0, die: ev.die ?? 6, about: ev.about ?? "", message: ev.message ?? "", defense: ev.defense ?? 0, other: ev.foe ?? {}, skill: ev.skill ?? "", power: ev.power ?? "", when: [...(ev.when ?? [])], paid: ev.paid ?? {}, ...(ev.from ? { from: ev.from } : {}) });

/** What one creature takes up of the room under another, a Small one or smaller being 1; and whether so much is left for one more. */
const bulkOf = size => { const order = Object.keys(SAGA.sizes); return 2 ** Math.max(0, order.indexOf(size) - order.indexOf("small")); };
export const roomLeft = (most, size, held) => held.reduce((n, s) => n + bulkOf(s), bulkOf(size)) <= most;
/** The sizes of those an effect of a creature's is on already, one of them left out. */
const heldUnder = (actor, but, def) => [...(tokenOf(actor)?.parent?.tokens ?? [])].filter(t => t.actor && (t.actor !== but) && (t.actor !== actor) && t.actor.effects.some(e => e.active && (e.flags?.[ID]?.fromActor === actor.uuid) && (e.flags[ID].holdsUpTo > 0) && (e.flags[ID].holdsUpTo === def.holdsUpTo))).map(t => t.actor.system.size);

/** The numbers for one item: what was paid with it, of all that was paid. */
const forItem = (vars, item) => ({ ...vars, paid: (typeof vars?.paid === "object") ? (vars.paid?.[item.name] ?? 0) : (vars?.paid ?? 0) });

/** Whether a push by an attack fails on somebody hard to move: the roll no longer hits with what they have against it. */
export const standsFirm = (ev, steady) => (steady > 0) && (ev.defense > 0) && (ev.natural !== 20) && ((ev.total - steady) < ev.defense);

/** Let what was set off take its course: what is no choice happens, the rest goes on a card with its buttons. */
async function settle(actor, other, ev, { note = "", attacker = null, only = null } = {}) {
  if ( !actor?.items ) return;
  // Nobody to strike back at (a fall, a trap): no attack is offered. And nothing lifts up again what the hit brought down.
  // (What answers damage needs the note of it. One brought down can only answer that.)
  const full = def => (def.holdsUpTo > 0) && other && !roomLeft(def.holdsUpTo, other.system.size, heldUnder(actor, other, def));
  // (`only`: told again for a narrower reason, to what asks for that reason alone.)
  // (What goes by the hit alone has been done as the attack hit: settleForgets.)
  let all = answering(actor, ev).filter(x => !(x.def.forgetsRepeat && (x.def.trigger === "hit"))).filter(x => !only || only(x.def)).filter(x => !full(x.def) || void ui.notifications.info(T("noRoom", { name: actor.name, other: other.name }))).filter(x => (!answersDamage(x.def) || note) &&  (other || !["attack", "meleeAttack", "rangedAttack"].includes(x.def.grants) || ["secondWind", "useSuccess"].includes(x.def.trigger)) && !(ev.keys.has("drop") && (x.def.applies === "target") && (x.def.steps > 0)));
  // (What works on the living alone is not set off by anything else.)
  if ( other && (kindOf(other) !== "living") ) all = all.filter(x => !((x.def.applies === "target") && [...(x.def.targetNeeds ?? [])].includes("living")));
  // What hangs on the target's Grapple check: one is rolled for it, for all of them.
  if ( other && all.some(x => x.def.rollsGrapple) ) {
    const beat = await (await import("./duel.mjs")).beatsGrapple(other, ev.total ?? 0, all.find(x => x.def.rollsGrapple).item.name);
    if ( !beat ) all = all.filter(x => !x.def.rollsGrapple);
  }
  // Pushed by an attack, one who is hard to move stands where the attack would then have missed.
  const pushed = other ? all.filter(x => (x.def.pushes || x.def.pushesFormula) && x.def.trigger) : [];
  if ( pushed.length && standsFirm(ev, other.system.modifiers?.totals?.steady ?? 0) ) {
    all = all.filter(x => !pushed.includes(x));
    await foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor: other }), content: `<p>${esc(T("standsFirm", { name: other.name, what: pushed.map(x => x.item.name).join(", ") }))}</p>` });
  }
  let offers = all.filter(x => isOffer(x.def, x.item)).filter(x => firstOf(x, ev, actor));
  // What a check of the item's own brings at once, with nothing left to decide, is done at once: no card to press.
  const atOnce = actor.isOwner ? offers.filter(x => straightOn(x.item, x.def)) : [];
  offers = offers.filter(x => !atOnce.includes(x));
  for ( const x of atOnce ) await take(actor, x.item, x.index, other, ev.weapon ?? "", { note, attacker, vars: varsOf(ev) });
  const stood = other?.system?.condition ?? 0;
  for ( const x of all ) if ( !offers.includes(x) && !atOnce.includes(x) ) await useEffect(actor, x.item, x.index, { tokens: other ? [aimAt(other)] : [aimAt(actor)], trigger: true, note, attacker, vars: forItem(varsOf(ev), x.item) });
  // (What follows on another item's step down the track: only if that item just moved it.)
  offers = offers.filter(x => !x.def.followsSteps || (all.some(y => y.item.name.toLowerCase() === x.def.followsSteps.trim().toLowerCase()) && ((other?.system?.condition ?? 0) > stood)));
  if ( !offers.length ) return;
  const list = offers.map(x => ({ item: x.item.id, index: x.index, label: offerText(actor, x.item, x.def) }));
  return foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }),
    content: `<div class="saga-effect-card"><p><strong>${esc(T("may", { name: actor.name }))}</strong></p>${list.map((o, i) => `<button type="button" data-saga-trigger="${i}">${esc(o.label)}</button>`).join("")}</div>`,
    flags: { [ID]: { triggers: { actor: actor.uuid, other: other?.uuid ?? "", weapon: ev.weapon ?? "", note, attacker: attacker?.uuid ?? "", vars: varsOf(ev), list } } } });
}

/** What somebody's doing brings to the one it was done with, at once: put to them on a card of their own. */
export async function goesTo(actor, other, keys, { attacker = null } = {}) {
  for ( const x of answering(actor, eventFrom(actor, other, keys)) ) await giveBesides(actor, x.item, x.def, { other, attacker });
}

/** Something that comes from no attack (a second wind): what it sets off. */
export const fire = (actor, key) => settle(actor, null, { keys: new Set([key]), when: [], group: "", distance: null });

/** Everyone on a creature's side in its sight who answers something of the kind hears of it. */
export async function friendsHear(actor, key) {
  for ( const t of nearTo(actor, 999, "allies") ) for ( const who of listenersOf(t.document) ) if ( hears(who, [key]) ) await tell(who, actor, [key]);
}

/** What an effect uses up besides itself: a charge of something carried, a use of a Force power. False: none is left. */
export async function payWith(actor, def) {
  const thing = def.spendsCharge ? chargeOf(actor, def.spendsCharge) : null, want = (def.spendsPower ?? "").trim().toLowerCase();
  let power = want ? (actor.itemTypes.forcePower ?? []).find(p => !p.system.spent && (p.name.toLowerCase() === want)) : null;
  // ("*": whichever its user can spare, picked now.)
  if ( want === "*" ) {
    const left = (actor.itemTypes.forcePower ?? []).filter(p => !p.system.spent);
    if ( !left.length ) { ui.notifications.warn(T("noPower", { name: actor.name })); return false; }
    const { pickFrom } = await import("./picker.mjs"), got = await pickFrom(left.map(p => ({ id: p.id, name: p.name, img: p.img, words: "" })), { title: T("givesUp") });
    power = got ? actor.items.get(got.id) : null;
    if ( !power ) return false;
  }
  if ( def.spendsCharge && !thing ) { ui.notifications.warn(T("noCharge", { name: actor.name, thing: def.spendsCharge })); return false; }
  if ( want && !power ) { ui.notifications.warn(T("noPowerLeft", { name: actor.name, power: def.spendsPower })); return false; }
  if ( thing ) await thing.update({ "system.chargesLeft": thing.system.chargesLeft - 1 });
  if ( power ) await power.update({ "system.spent": true });
  return true;
}

/** A Force power used in answer to an attack is a use of that power all the same: with what is true of the attack, where it worked. */
const answeredWith = (actor, item, def, other, vars, worked) => ((item.type === "forcePower") && (String(def.spendsPower ?? "").trim().toLowerCase() === item.name.toLowerCase()))
  ? tell(actor, other, ["powerUsed"], { tags: powerTags(item), when: worked ? (vars.when ?? []) : [], total: vars.check ?? 0, power: item.name }) : null;

/** One of a creature's offers was taken up. */
async function take(actor, item, index, other, weapon, { note = "", attacker = null, vars = {} } = {}) {
  if ( !ready(actor, item, index) ) return ui.notifications.warn(T("notNow", { name: item.name }));
  // Only if a check of its user's comes off. (Failed, its use is gone all the same.)
  const def = item.system.effects[index], skill = (def.checkSkill === "@skill") ? (vars.skill || "") : def.checkSkill;
  // Between two attacks of a power: not once the last of them is made.
  if ( (def.trigger === "betweenAttacks") && !attackToCome(game.messages.get(vars.message)?.flags?.[ID]?.power) ) return ui.notifications.warn(T("betweenOver", { name: item.name }));
  // For somebody else, set off by nobody in particular (a fight beginning): whoever is targeted, or picked on the map now.
  if ( !other && (def.applies === "target") ) {
    const { pickTarget } = await import("./effects.mjs");
    other = ([...(game.user.targets ?? [])].find(t => t.actor && (t.actor !== actor)) ?? await pickTarget(actor, def.label || item.name))?.actor ?? null;
    if ( !other || (other === actor) ) return;
  }
  const gone = givenUp(actor, item, def, weapon);
  if ( def.spendsEffect && !gone ) return ui.notifications.warn(T("notNow", { name: item.name }));
  if ( !(await payWith(actor, def)) ) return;
  await gone?.delete();
  vars = forItem(vars, item);
  if ( def.takesReadied && fightOf(actor) ) await (await import("./waiting.mjs")).takeReadied(actor);
  // A second attack with the weapon decides it.
  if ( def.attackAgain && other ) { const hit = await (await import("./grapple.mjs")).holdAgain(actor, tokenOf(other), item, effectName(item, def)); if ( !hit ) return; }
  if ( skill && actor.system.skills?.[skill] && !["askAid", "groupCheck"].includes(def.grants) ) {
    // (In answer to damage it took: made as it stood before that damage, not as the blow has left it.)
    const stood = note ? game.messages.get(note)?.flags?.[ID]?.undo : null;
    const got = await checkFor(actor, item, { ...def, checkSkill: skill }, vars, other, { stoodAt: (stood?.actor === actor.uuid) ? (stood.condition ?? null) : null });
    if ( !got ) return;
    if ( !got.ok ) {
      await answeredWith(actor, item, def, other, vars, false);
      if ( def.keepsUse ) return;
      await spendItemUse(item);
      const n = usesOf(actor, item, index);
      if ( n ) await item.setFlag(ID, `uses.${n.key}`, { n: n.used + 1, per: def.usesPer || "encounter" });
      return;
    }
    vars = { ...vars, check: got.total };
  }
  if ( def.parries && !(await parried(actor, item, vars, def.parriesFreely)) ) return;
  const done = await useEffect(actor, item, index, { tokens: other ? [aimAt(other)] : [aimAt(actor)], trigger: true, weapon, note, attacker, vars });
  // Something the other creature holds or wears ends in its user's hand.
  if ( def.seizes && other ) await seize(actor, item, other);
  await answeredWith(actor, item, def, other, vars, true);
  // (Turned aside by it: what answers that is told, with whoever attacked.)
  if ( def.parries && other ) await tell(actor, other, ["parried", ...(def.negates ? ["negatesAttack"] : [])], { tags: [item.name], message: vars.message ?? "" });
  return done;
}

/** How much less the condition track took off a creature's checks at one step than it does at another. */
export const trackEase = (track, then, now) => (track[then]?.penalty ?? 0) - (track[now]?.penalty ?? 0);

/** A line for the GM with its names put in. */
export const gmLine = (text, name, other) => String(text ?? "").replaceAll("{name}", name).replaceAll("{other}", other);

/** What of a creature's may be taken out of its hands or off it: things held or worn, never a natural weapon or what is stowed or dropped. */
export const seizable = items => [...(items ?? [])].filter(i => ["weapon", "equipment", "armor"].includes(i.type) && !i.system?.natural && ((i.system?.carry === "held") || ((i.type !== "weapon") && (i.system?.equipped || (i.system?.carry === "worn")))));

/** One thing a creature holds or wears goes into its taker's hand (picked, where there are several). */
async function seize(actor, item, other) {
  const able = seizable(other.items).sort((a, b) => (b.system.carry === "held") - (a.system.carry === "held"));
  if ( !able.length ) return ui.notifications.warn(T("nothingToSeize", { name: other.name }));
  const { pickFrom } = await import("./picker.mjs"), got = (able.length === 1) ? able[0] : other.items.get((await pickFrom(able.map(w => ({ id: w.id, name: w.name, img: w.img, words: "" })), { title: item.name }))?.id);
  if ( !got ) return;
  const data = got.toObject(); delete data._id; data.system.carry = "held"; if ( "equipped" in data.system ) data.system.equipped = false; if ( "active" in data.system ) data.system.active = false;
  await relay("loseItem", { item: got.uuid });
  await actor.createEmbeddedDocuments("Item", [data]);
  return foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), content: `<p>${esc(T("seized", { name: actor.name, other: other.name, what: got.name }))}</p>` });
}

/**
 * The check an effect hangs on: its skill, or the better or other one its user picks, against its DC or a defense of the
 * creature it is for. Null: called off, or the creature is immune to what it is.
 */
export async function checkFor(actor, item, def, vars = {}, other = null, { stoodAt = null } = {}) {
  const { promptCheck } = await import("./rolls.mjs"), S = actor.system.skills ?? {}, words = k => game.i18n.localize(`SAGA.Skill.${k}`);
  let skill = def.checkSkill;
  if ( !S[skill] ) return { ok: true, total: 0 };
  if ( def.checkVersus && !other ) { ui.notifications.warn(T("noOne", { name: item.name })); return null; }
  const kinds = [...(def.strikeKinds ?? [])];
  if ( other && kinds.length ) { const { immuneTo, immunitiesAgainst } = await import("./immunity.mjs"); if ( immuneTo(immunitiesAgainst(other, actor), kinds) ) { ui.notifications.warn(T("strikeImmune", { name: other.name, what: item.name })); return null; } }
  if ( def.checkSkillAlt && S[def.checkSkillAlt] ) {
    const both = [skill, def.checkSkillAlt].sort((a, b) => S[b].total - S[a].total);
    skill = await foundry.applications.api.DialogV2.wait({ window: { title: def.label || item.name }, classes: ["saga", "saga-roll-window"], rejectClose: false, content: "",
      buttons: both.map((k, i) => ({ action: k, label: `${words(k)} ${(S[k].total < 0) ? "\u2212" : "+"}${Math.abs(S[k].total)}`, default: !i })) });
    if ( !S[skill] ) return null;
  }
  // (Made as a use of the skill: what bears on that use bears on it.)
  const as = def.checkUse ? (await import("./skilluse.mjs")).findUse(def.checkUse, actor) : null;
  const s = S[skill], dc = def.checkVersus ? (other.system.defenses?.[def.checkVersus]?.total ?? 10)
    : Math.floor(evalFormula(def.checkDc || "10", { ...formulaData({ system: actor.system, classes: actor.itemTypes.class ?? [], talents: [] }), ...vars }));
  // (What the condition track took off its checks since: given back for this one.)
  const before = (stoodAt === null) ? 0 : trackEase(SAGA.conditionTrack, stoodAt, actor.system.condition ?? 0);
  const rolled = await promptCheck(actor, { mod: s.total + before, flavor: `${item.name}: ${words(skill)}`, targets: [`skill.${skill}`, "skill.all"], untrained: !s.trained,
    use: { tags: [item.name, ...(as ? [as.name, as.key, ...(as.tags ?? [])] : [])], when: as ? [`use:${as.key}`] : [], kinds: as ? [...new Set([...kinds, ...(as.effectKinds ?? [])])] : kinds, versus: false, resolve: () => ({ fixed: [], notes: before ? [T("asItStood")] : [], dc: { value: dc, label: "" }, outcome: null, gains: null }) } });
  if ( !rolled ) return null;
  const total = rolled.flags?.[ID]?.roll?.total ?? 0;
  return { ok: total >= dc, total };
}

/**
 * An attack is met with a bare-handed attack roll that must equal or beat it, by somebody fighting defensively. Each one since
 * its maker's last turn makes the next 2 worse.
 */
async function parried(actor, item, vars, freely = false) {
  if ( !freely && fightOf(actor) && !actor.effects.some(e => e.flags?.[ID]?.defending) ) { ui.notifications.warn(T("notDefending", { name: actor.name })); return false; }
  const { promptCheck } = await import("./rolls.mjs"), n = freely ? 0 : (actor.getFlag(ID, "repeats.parry") ?? 0);
  const rolled = await promptCheck(actor, { mod: actor.system.attack.melee - (2 * n), flavor: `${item.name} (${vars.total ?? 0})`, targets: ["attack.melee"],
    attack: { kind: "melee", group: "Unarmed", props: ["melee", "unarmed"] }, use: { free: true, parry: vars.total || 10, tags: [item.name] } });
  if ( !rolled ) return false;
  if ( !freely && fightOf(actor) ) await actor.setFlag(ID, "repeats.parry", n + 1);
  return (rolled.flags?.[ID]?.roll?.total ?? 0) >= (vars.total ?? Infinity);
}

/* -------------------------------------------- */
/*  What an effect gives besides itself         */
/* -------------------------------------------- */

/** A creature's place in the fight: its own turn's when it has the turn, or else where it waits for it. */
const entryOf = actor => turnOf(actor) ?? (fightOf(actor)?.getCombatantsByActor?.(actor)?.[0] ?? null);

/** Movement that costs no action: kept on the creature's place in the fight until it is used or its turn is over. */
export async function giveMove(actor, squares, safe, why, costThreatened = 0, near = null, between = "") {
  const entry = entryOf(actor);
  if ( entry && !entry.follower ) {
    const had = entry.getFlag(ID, "freeMove");
    const now = { left: squares + (freeMoveOf(entry)?.left ?? 0), safe: !!safe, round: entry.parent.round, turn: entry.parent.turn, costThreatened: costThreatened || 0, near, between: between ? { message: between, had: freeMoveOf(entry)?.left ?? 0 } : null };
    if ( entry.isOwner ) await entry.setFlag(ID, "freeMove", now);
  }
  return foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }),
    content: `<p>${esc(T((safe ? "movesSafe" : "moves") + ((squares === 1) ? "One" : ""), { name: actor.name, n: squares, why }))}</p>` });
}

/** Whether a power has made an attack of those it grants and has another still to make. */
export const attackToCome = pw => ((pw?.attacksMade ?? 0) > 0) && (pw.attacksMade < (pw.attacks ?? 0));

/** The next attack of a power is made: what is left of the squares given between two of them is gone. */
export async function endBetween(actor, message) {
  const entry = entryOf(actor), free = freeMoveOf(entry);
  if ( free?.between && (free.between.message === message) && entry.isOwner ) await entry.setFlag(ID, "freeMove", { ...free, left: Math.min(free.left, free.between.had), between: null });
}

/** Free squares a combatant still has, in this very turn. */
export function freeMoveOf(entry) {
  const f = entry?.getFlag?.(ID, "freeMove");
  return (f && (f.left > 0) && (f.round === entry.parent.round) && (f.turn === entry.parent.turn)) ? f : null;
}

/** A Force Point that is gone when the encounter ends, if it was not spent. */
export async function giveTempForce(actor, why, lasts = "") {
  // (To the end of the encounter, or of the turn under way.)
  const brief = (lasts === "thisTurn") && !!fightOf(actor), entry = brief ? turnOf(actor) : null;
  await actor.update({ "system.forcePoints.value": (actor.system.forcePoints?.value ?? 0) + 1 });
  return actor.createEmbeddedDocuments("ActiveEffect", [{ name: T("tempForce"), img: "icons/svg/sun.svg", description: T("tempForceText", { why }),
    duration: brief ? { ...EFFECT_DURATIONS.thisTurn } : { value: null, units: "seconds", expiry: "combatEnd" }, ...(entry?.id ? { start: startFor(entry.parent, entry) } : {}), flags: { [ID]: { tempForce: true, modifiers: [], rules: [] } } }]);
}

/** Point at a place on the map, no further than so many squares from a creature. Null: called off. */
export function pickPlace(token, squares, what) {
  const view = canvas.app.view;
  return new Promise(resolve => {
    const note = ui.notifications.info(T(Number.isFinite(squares) && (squares < 999) ? ((squares === 1) ? "pointOne" : "point") : "pointAnywhere", { name: token.name, n: squares, what }), { permanent: true });
    const done = at => { view.removeEventListener("pointerdown", onDown, true); window.removeEventListener("keydown", onKey, true); document.body.classList.remove("saga-picking"); ui.notifications.remove?.(note); resolve(at); };
    const onDown = event => {
      event.preventDefault(); event.stopImmediatePropagation();
      if ( event.button !== 0 ) return done(null);
      const p = canvas.canvasCoordinatesFromClient({ x: event.clientX, y: event.clientY }), g = canvas.grid.size;
      const at = { x: Math.floor((p.x - canvas.dimensions.sceneX % g) / g) * g + canvas.dimensions.sceneX % g, y: Math.floor((p.y - canvas.dimensions.sceneY % g) / g) * g + canvas.dimensions.sceneY % g };
      const far = squaresOff((at.x - token.x) / g, (at.y - token.y) / g);
      if ( (far <= squares) && (far > 0) ) done(at); else ui.notifications.warn(T((squares === 1) ? "tooFarOne" : "tooFar", { n: squares }));
    };
    const onKey = event => { if ( event.key === "Escape" ) { event.preventDefault(); event.stopImmediatePropagation(); done(null); } };
    document.body.classList.add("saga-picking");
    view.addEventListener("pointerdown", onDown, true); window.addEventListener("keydown", onKey, true);
  });
}

/** An attack that costs no action, with the weapon of the attack that brought it on or another in hand. */
async function giveAttack(actor, item, def, other, weapon, back, vars = {}) {
  const { rollWeaponAttack, promptCheck, weaponOf, unarmedStrike, UNARMED } = await import("./rolls.mjs");
  // A melee weapon in hand, thrown: no farther than it says.
  // The shot just turned aside, sent on at somebody else.
  if ( def.grants === "theirAttack" ) {
    // (Offered on the attack's own card, that card is the shot; on a card that answered it, the one it answered.)
    const told = game.messages.get(vars?.message), shot = (game.messages.get(vars?.shot || (told?.flags?.[ID]?.answers ?? "")) ?? told)?.flags?.[ID]?.roll, by = shot ? fromUuidSync(shot.actor) : null, gun = by?.items?.get(shot.item);
    if ( !gun ) return ui.notifications.warn(T("noShot"));
    const { pickTarget } = await import("./effects.mjs"), { borrowed, rollWeaponAttack } = await import("./rolls.mjs"), at = await pickTarget(actor, item.name);
    if ( !at ) return;
    // (No farther than it says.)
    const here = tokenOf(actor), there = at.document ?? at;
    if ( (def.strikeWithin > 0) && here && (there.parent === here.parent) && (squaresApart(placeOf(here), placeOf(there), here.parent.grid.size) > def.strikeWithin) ) { ui.notifications.warn(T("tooFar", { n: def.strikeWithin })); if ( !game.user.isGM ) return; }
    (at.object ?? at).setTarget?.(true, { releaseOthers: true });
    return rollWeaponAttack(actor, borrowed(actor, gun.uuid), { granted: { tags: [item.name.toLowerCase(), item.name] } });
  }
  if ( def.grants === "thrownAttack" ) {
    const held = (actor.itemTypes.weapon ?? []).filter(w => (w.system.carry === "held") && !w.system.ranged && !w.system.natural), far = def.strikeWithin || 6;
    if ( !held.length ) return ui.notifications.warn(T("noWeapon", { name: actor.name }));
    const at = [...game.user.targets][0]?.document, me = tokenOf(actor);
    if ( at && me && (at.parent === me.parent) && (squaresApart(placeOf(me), placeOf(at), me.parent.grid.size) > far) ) return ui.notifications.warn(T((far === 1) ? "tooFarOne" : "tooFar", { n: far }));
    const { pickFrom } = await import("./picker.mjs"), got = (held.length === 1) ? held[0] : actor.items.get((await pickFrom(held.map(w => ({ id: w.id, name: w.name, img: w.img, words: "" })), { title: item.name }))?.id);
    return got ? rollWeaponAttack(actor, got, { thrown: true, granted: { tags: [item.name.toLowerCase(), item.name] } }) : null;
  }
  // A grab at no action; a grapple for one who knows how to grapple, if that is what they want.
  if ( def.grants === "grab" ) {
    const G = await import("./grapple.mjs"), at = tokenOf(other)?.object;
    if ( back ) at?.setTarget(true, { releaseOthers: true });
    if ( !["pin", "trip"].some(r => actor.system.rules?.has(r)) ) return G.grab(actor, { free: true });
    const which = await foundry.applications.api.DialogV2.wait({ window: { title: item.name }, classes: ["saga", "saga-roll-window"], rejectClose: false, content: "",
      buttons: [{ action: "grapple", label: game.i18n.localize("SAGA.Grapple.grapple"), default: true }, { action: "grab", label: game.i18n.localize("SAGA.Grapple.grab") }] });
    return (which === "grapple") ? G.grapple(actor, { free: true }) : (which === "grab") ? G.grab(actor, { free: true }) : null;
  }
  // The gun it has set up fires.
  if ( def.grants === "gunAttack" ) return (await import("./turret.mjs")).fireGun(actor, item, def);
  // A weapon of the craft it is aboard, at whoever brought it on.
  if ( def.grants === "vehicleAttack" ) return (await import("./gunnery.mjs")).answerFire(actor, other, { name: item.name, attack: def.grantBonus ?? 0 });
  // A charge: the way there first, and its attack on a card, for when it stands beside its foe.
  if ( def.grants === "charge" ) {
    await giveMove(actor, squaresOf(actor, def), def.grantSafe, item.name);
    return foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }),
      content: `<div class="saga-effect-card"><p><strong>${esc(T("may", { name: actor.name }))}</strong></p><button type="button" data-saga-trigger="0">${esc(`${item.name} · ${T("chargeAttack")}`)}</button></div>`,
      flags: { [ID]: { triggers: { actor: actor.uuid, other: other?.uuid ?? "", weapon: "", list: [{ item: item.id, index: Math.max(0, item.system.effects.findIndex(e => (e.grants === "charge") && (e.label === def.label))), from: item.parent.uuid, charges: true, label: item.name }] } } } });
  }
  const kind = { meleeAttack: "melee", rangedAttack: "ranged" }[def.grants] ?? "", tags = [item.name.toLowerCase(), item.name, ...(def.label ? [def.label.toLowerCase()] : [])];
  // What the attack is: aimed, of a kind, against another defense with the size bonus, for an amount of damage.
  const granted = { tags, aimed: !!def.grantAimed, as: def.grantAs ?? "", versus: def.grantVersus ?? "", sizeBonus: !!def.grantSizeBonus,
    fixedDamage: def.grantDamage ? Math.max(0, Math.floor(evalFormula(def.grantDamage, { ...formulaData({ system: actor.system, classes: actor.itemTypes.class ?? [], talents: actor.itemTypes.talent ?? [] }), ...vars }))) : null };
  const tied = def.grantGroup ? weaponsFor(actor, item, def) : null;
  const fits = w => (!tied || tied.includes(w)) && (w.system.natural || (w.system.carry === "held")) && (!kind || ((kind === "ranged") === !!w.system.ranged));
  // What follows an unarmed attack is another: with the same natural weapon, or with bare hands.
  const bare = def.grantUnarmed || [...(def.triggerWhen ?? [])].includes("unarmed"), own = (actor.itemTypes.weapon ?? []).filter(w => fits(w) && (!bare || w.system.natural));
  // (Of any kind, at whoever brought it on: one that reaches them.)
  const near = tokenOf(actor), at = tokenOf(other), away = (near && at && (near.parent === at.parent)) ? squaresApart(placeOf(near), placeOf(at), near.parent.grid.size) : 1;
  if ( back && !kind && !weapon && !tied ) own.sort((a, b) => ((away > (actor.system.reach ?? 1)) ? 1 : -1) * ((b.system.ranged ? 1 : 0) - (a.system.ranged ? 1 : 0)));
  const pick = def.grantUnarmed ? (own[0] ?? unarmedStrike(actor)) : ((weapon === UNARMED) && (kind !== "ranged")) ? weaponOf(actor, weapon) : own.find(w => w.id === weapon) ?? own[0] ?? ((kind === "ranged") ? null : unarmedStrike(actor));
  // Against whoever brought it on, when it answers them; otherwise the player targets whom they please.
  if ( back ) tokenOf(other)?.object?.setTarget(true, { releaseOthers: true });
  if ( pick ) return rollWeaponAttack(actor, pick, { granted });
  if ( kind === "ranged" ) return ui.notifications.warn(T("noWeapon", { name: actor.name }));
  return promptCheck(actor, { mod: actor.system.attack.melee, flavor: item.name, targets: ["attack.melee"], attack: { kind: "melee", group: "" }, use: { free: true, tags } });
}

/**
 * What an effect gives its user besides the effect itself. Called once its price is paid.
 * @param {object} o   { other: the creature it is about, weapon: the weapon's id }
 */
export async function giveBesides(actor, item, def, { other = null, weapon = "", note = "", attacker = null, vars = {} } = {}) {
  const name = def.label || item.name;
  // A Force Point of its user's own goes to somebody else: it is taken now.
  if ( def.grantTo && (def.regains === "lastingPoint") && !vars.given ) { const fp = actor.system.forcePoints?.value ?? 0; if ( fp < 1 ) return ui.notifications.warn(T("noForce", { name: actor.name })); await actor.update({ "system.forcePoints.value": fp - 1 }); }
  // It waits for the start of its user's next turn.
  if ( def.nextTurn && fightOf(actor) ) {
    const index = item.system.effects.findIndex(e => (e.label === def.label) && (e.grants === def.grants));
    return actor.createEmbeddedDocuments("ActiveEffect", [{ name, img: item.img, description: "", flags: { [ID]: { modifiers: [], rules: [], waits: { item: item.id, index } } } }]);
  }
  // The lightsaber that struck goes out; a mover is stopped where it was struck.
  if ( def.bladeOut && other ) await (await import("./duel.mjs")).putOut(actor, other, { rounds: def.bladeOutFor ?? 0, message: vars.message ?? "", why: item.name });
  if ( def.stopsMove && other ) await relay("haltMove", { actor: other.uuid, by: actor.uuid });
  if ( def.undoesPush && vars.from ) { const t = tokenOf((def.trigger === "allyPushed") ? other : actor); if ( t ) await relay("pushToken", { uuid: t.uuid, ...vars.from }); }
  // Stopped short: at a square no further than it was pushed, pointed at.
  if ( def.stopsPush && vars.from ) {
    const t = tokenOf(actor), g = t?.parent?.grid.size ?? 1, far = t ? squaresOff((t._source.x - vars.from.x) / g, (t._source.y - vars.from.y) / g) : 0;
    const at = (far > 0) && (t.parent === canvas?.scene) ? await pickPlace(t, far, name) : null;
    if ( at ) await relay("pushToken", { uuid: t.uuid, ...at });
  }
  const tellChat = text => foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), content: `<p>${esc(text)}</p>` });
  // A line for the GM alone: what is theirs to settle about it ({name}: its user, {other}: the creature it is about).
  if ( def.tellsGm ) await foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), whisper: game.users.filter(u => u.isGM).map(u => u.id),
    content: `<p><strong>${esc(item.name)}</strong> ${esc(gmLine(def.tellsGm, actor.name, other?.name ?? ""))}</p>` });
  // The steps down the track that set it off, taken back.
  if ( def.undoesSteps && (vars.damage > 0) ) { await actor.update({ "system.condition": Math.max(0, (actor.system.condition ?? 0) - vars.damage) }, { sagaUndo: true }); await tellChat(T("stepsUndone", { name: actor.name, n: vars.damage, why: name })); }
  if ( def.raisesDarkSide > 0 ) { await actor.update({ "system.darkSide": (actor.system.darkSide ?? 0) + def.raisesDarkSide }); await tellChat(T("darker", { name: actor.name, n: def.raisesDarkSide, why: name })); }
  // A suit of armor of its user's, attuned to them.
  if ( def.attunesArmor ) {
    const suits = (actor.itemTypes.armor ?? []).filter(a => !a.system.attuned && (a.system.armorType !== "shield"));
    const { pickFrom } = await import("./picker.mjs");
    const got = !suits.length ? null : (suits.length === 1) ? suits[0] : actor.items.get((await pickFrom(suits.map(a => ({ id: a.id, name: a.name, img: a.img, words: "" })), { title: name }))?.id);
    if ( !suits.length ) ui.notifications.warn(T("noArmor", { name: actor.name }));
    if ( got ) { await got.update({ "system.attuned": true }); await tellChat(T("attuned", { name: actor.name, armor: got.name })); }
  }
  // Effects of a kind on its user, ended: all of them, or so many, picked when there are more.
  if ( [...(def.endsKinds ?? [])].length ) {
    // (On whoever it goes on: its user, or the ally it is for.)
    const want = [...def.endsKinds], whose = ((def.applies === "target") && other) ? other : actor;
    let over = whose.effects.filter(e => kindsOf(e).some(k => want.includes(k)));
    if ( (def.endsCount > 0) && (over.length > def.endsCount) ) {
      const { pickFrom } = await import("./picker.mjs"), got = await pickFrom(over.map(e => ({ id: e.id, name: e.name, img: e.img, words: "" })), { title: name });
      over = got ? over.filter(e => e.id === got.id) : [];
    }
    if ( over.length ) {
      // An action one of them took from this turn, given back.
      const back = over.map(e => e.flags?.[ID]?.tookAction).filter(Boolean), entry = (back.length && (whose === actor)) ? turnOf(actor) : null, pool = entry?.getFlag(ID, "actions");
      if ( whose.isOwner ) await whose.deleteEmbeddedDocuments("ActiveEffect", over.map(e => e.id)); else await relay("endEffects", { actor: whose.uuid, ids: over.map(e => e.id) });
      if ( pool ) { const now = {}; for ( const slot of back ) { now[`flags.${ID}.actions.${slot}`] = (pool[slot] ?? 0) + back.filter(s => s === slot).length; now[`flags.${ID}.actions.lost.-=${slot}`] = null; } await entry.update(now); }
      await tellChat(T("kindsEnded", { name: whose.name, what: over.map(e => e.name).join(", ") }));
    }
    else ui.notifications.info(T("noKinds", { name: whose.name }));
  }
  if ( def.forgetsRepeat ) { const n = actor.getFlag(ID, `repeats.${def.forgetsRepeat}`) ?? 0; if ( n > 0 ) await actor.setFlag(ID, `repeats.${def.forgetsRepeat}`, n - 1); }
  if ( def.forgoesPowers && actor.getFlag(ID, "regainAtTurnEnd") ) await actor.unsetFlag(ID, "regainAtTurnEnd");
  if ( def.strikes || def.strikeOnHit ) return strike(actor, item, def, other);
  if ( isDeed(def) && !(def.grantTo && def.rerollsInitiative) ) await doDeed(actor, item, def, { other, weapon, vars });
  // What its user rides attacks, or a follower who stands beside whoever brought it on.
  if ( (def.grants === "mountAttack") || (def.grantTo === "follower") ) {
    const { rollWeaponAttack, unarmedStrike } = await import("./rolls.mjs"), mount = mountOf(actor), list = (def.grants === "mountAttack") ? (mount ? [mount] : []) : followersBeside(actor, other)
      .filter(f => !def.followerSpecies || (f.itemTypes.species ?? []).some(s => s.name.trim().toLowerCase() === def.followerSpecies.trim().toLowerCase()));
    if ( !list.length ) return ui.notifications.warn(T("nobodyNear", { name: actor.name, n: 1 }));
    if ( def.grantTo === "follower" ) tokenOf(other)?.object?.setTarget(true, { releaseOthers: true });
    for ( const a of list ) { const w = (a.itemTypes.weapon ?? []).find(x => x.system.natural || (x.system.carry === "held")) ?? unarmedStrike(a); if ( w ) await rollWeaponAttack(a, w, { granted: { tags: [item.name] } }); }
    return;
  }
  // One of its user's followers moves straight at whoever brought it on, no farther than its speed: picked and placed on the map.
  if ( (def.grants === "move") && (def.grantTo === "followerToward") ) return void await (await import("./followers.mjs")).moveFollowerAt(actor, attacker ?? other, name);
  // Friends asked for a check: to help with its user's next one, or so that the best of all counts.
  if ( ["askAid", "groupCheck"].includes(def.grants) ) return askFriends(actor, item, def);
  // For somebody else on its user's side: it is put to them, on a card of their own.
  if ( def.grantTo && (def.grants || def.givesAction || def.rerollsInitiative || ["forcePoint", "lastingPoint", "power"].includes(def.regains)) ) {
    const most = mostOf(actor, item, def.grantMost);
    let to = ((def.grantTo === "allies") && def.squad) ? (await squadFor(actor, def.squad, mostOf(actor, item, def.squadMost), item.name)).map(t => t.actor)
      : (def.grantTo === "allies") ? (await pickSome(nearTo(actor, def.within || 999), most, name)).map(t => t.actor) : ((def.grantTo === "other") && other) ? [other] : [];
    if ( def.grantTo === "ally" ) { const { pickTarget } = await import("./effects.mjs"), token = await pickTarget(actor, name); if ( token?.actor ) to = [token.actor]; }
    for ( const ally of to ) await foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor: ally }),
      content: `<div class="saga-effect-card"><p><strong>${esc(T("may", { name: ally.name }))}</strong></p><button type="button" data-saga-trigger="0">${esc(offerText(ally, item, { ...def, cost: "" }) || name)}</button></div>`,
      flags: { [ID]: { triggers: { actor: ally.uuid, other: ((attacker ?? other) === ally) ? "" : ((attacker ?? other)?.uuid ?? ""), weapon: "", list: [{ item: item.id, index: item.system.effects.indexOf(def) < 0 ? item.system.effects.findIndex(e => (e.label === def.label) && (e.trigger === def.trigger) && (e.grants === def.grants)) : item.system.effects.indexOf(def), from: actor.uuid, label: name }] } } } });
    return;
  }
  if ( note && answersDamage(def) ) await answerDamage(actor, item, def, note, vars);
  // ("tradeMoveNext": on their next turn a standard action in place of the move action, not besides it.)
  if ( def.givesAction === "tradeMoveNext" ) await relay("giveAction", { actor: actor.uuid, kinds: ["standard"], later: true, costs: "move", why: name });
  else if ( def.givesAction ) await relay("giveAction", { actor: actor.uuid, kinds: (def.givesAction === "standardMove") ? ["standard", "move"] : [def.givesAction.replace(/Next$/, "")], later: def.givesAction.endsWith("Next") });
  if ( def.restoresShield ) {
    // (The shield that is up, or one worn down to nothing: worn armor, or a droid's own generator.)
    const shield = actor.items.get(actor.system.shield?.item ?? "") ?? [...(actor.itemTypes.armor ?? []), ...(actor.itemTypes.droidSystem ?? [])].find(a => (a.system.shieldRating > 0) && a.system.active);
    if ( shield ) await shield.update({ "system.shieldCurrent": Math.min(shield.system.shieldRating, (shield.system.shieldCurrent ?? 0) + def.restoresShield) });
    else ui.notifications.warn(T("noShield", { name: actor.name }));
  }
  if ( (def.addsToRoll || def.negates) && vars.message ) {
    let amount = 0;
    if ( def.addsToRoll ) { let text = String(def.addsToRoll); for ( const d of text.match(/\d+d\d+/g) ?? [] ) text = text.replace(d, String((await new foundry.dice.Roll(d).evaluate()).total));
      amount = Math.floor(evalFormula(text, { ...formulaData({ system: actor.system, classes: actor.itemTypes.class ?? [], talents: actor.itemTypes.talent ?? [], tree: item.system.tree, ownLevel: (item.type === "class") ? item.system.levels : null }),
        // (Help given as a reaction: what its giver adds to the help they give, on that skill and for that friend ("2 + @aidMore").)
        aidMore: text.includes("@aidMore") ? (sk => aidOnRoll(actor, other, `skill.${sk}`, [sk]))((def.checkSkill === "@skill") ? (vars.skill || "") : (def.checkSkill || vars.skill || "")) : 0,
        ...vars, target: { darkSide: other?.system.darkSide ?? 0, level: other?.system.level ?? 0 } })); }
    await relay("changeRoll", { message: vars.message, gift: { amount, negates: !!def.negates, source: item.name } });
  }
  // The die rolled again, the worse kept.
  if ( def.makesReroll && vars.message ) {
    const r = game.messages.get(vars.message)?.flags?.[ID]?.roll, die = await new foundry.dice.Roll("1d20").evaluate();
    // (For a friend the new roll stands; against a foe the worse of the two does.)
    const stands = !!def.rerollStands;
    if ( r ) await relay("changeRoll", { message: vars.message, gift: { amount: stands ? die.total - (r.natural ?? 0) : Math.min(0, die.total - (r.natural ?? 0)), natural: stands ? die.total : Math.min(die.total, r.natural ?? 20), line: T(stands ? "madeRerollStands" : "madeReroll", { source: item.name, first: r.natural ?? 0, second: die.total }), source: item.name } });
  }
  if ( def.setsInitiative || def.swapsInitiative ) await changeOrder(actor, item, def, other);
  if ( def.regainsUse ) {
    const spent = (actor.items ?? []).find(i => (i.name.toLowerCase() === def.regainsUse.trim().toLowerCase()) && ((i.system.usedCount > 0) || i.system.used));
    // (Or counted on an effect of something else its user has: a class's feature, by the name its effects go by.)
    const back = spent ? null : usesNamed([...(actor.items ?? [])].map(i => ({ id: i.id, name: i.name, effects: i.system.effects ?? [], uses: i.flags?.[ID]?.uses ?? {} })), def.regainsUse);
    if ( spent ) await spent.update({ "system.usedCount": Math.max(0, (spent.system.usedCount ?? 1) - 1), "system.used": false });
    else if ( back ) await actor.items.get(back.id).setFlag(ID, `uses.${back.key}`, { ...back.had, n: back.had.n - 1 });
    else ui.notifications.info(T("nothingUsed", { name: def.regainsUse }));
  }
  if ( def.regains === "secondWind" ) await actor.update({ "system.secondWind.used": Math.max(0, (actor.system.secondWind?.used ?? 0) - 1) });
  if ( def.regains === "forcePoint" ) await giveTempForce(actor, name, def.duration);
  if ( def.takesForce && other ) await relay("loseForce", { actor: other.uuid });
  if ( def.pushesAround > 0 ) await pushAround(actor, item, def.pushesAround, [...(def.strikeKinds ?? [])], { self: !!def.pushesAboutSelf, beats: def.pushesBeats || "", spare: def.pushesAboutSelf ? other : null });
  // Put down anywhere so many squares beyond its user's reach.
  if ( (def.placesBeyond > 0) && other ) {
    const doc = tokenOf(other), mine = tokenOf(actor), far = (actor.system.reach?.total ?? actor.system.reach ?? 1) + def.placesBeyond;
    const at = (doc && mine && (doc.parent === canvas?.scene)) ? await pickPlace({ x: mine.x, y: mine.y, name: other.name }, Number.isFinite(far) ? far : 1 + def.placesBeyond, name) : null;
    if ( at ) await relay("pushToken", { uuid: doc.uuid, ...at });
  }
  if ( def.regains === "lastingPoint" ) { const fp = actor.system.forcePoints; if ( (fp.max === null) || (fp.value < fp.max) ) await actor.update({ "system.forcePoints.value": fp.value + 1 }); }
  if ( def.makesRough > 0 ) { const t = tokenOf(actor), p = t ? placeOf(t) : null; if ( p ) await relay("roughGround", { scene: t.parent.id, centre: { x: p.x + (p.w / 2), y: p.y + (p.h / 2) }, radius: def.makesRough / 2, name, maker: def.ownRough ? actor.uuid : "" }); }
  if ( def.swaps ) { const a = tokenOf(actor), b = tokenOf(other); if ( a && b && (a.parent === b.parent) ) { const [p, q] = [placeOf(a), placeOf(b)]; await relay("pushToken", { uuid: a.uuid, x: q.x, y: q.y }); await relay("pushToken", { uuid: b.uuid, x: p.x, y: p.y }); } }
  if ( (def.regains === "power") || (def.regains === "allPowers") ) {
    const only = String((def.regainsOnly === "@chosenPower") ? (item.system.chosenPower || "?") : (def.regainsOnly ?? "")).trim().toLowerCase();
    const spent = (actor.itemTypes.forcePower ?? []).filter(p => p.system.spent && (!only || (p.name.toLowerCase() === only) || ((only === "selfonly") && p.system.selfOnly) || ((only === "lightsaber form") && p.system.form) || [...(p.system.descriptors ?? [])].some(d => String(d).toLowerCase() === only)));
    if ( !spent.length ) ui.notifications.info(T("noneSpent", { name: actor.name }));
    else if ( def.regains === "allPowers" ) await actor.updateEmbeddedDocuments("Item", spent.map(p => ({ _id: p.id, "system.spent": false })));
    else for ( let n = 0, left = spent; (n < (def.regainsTimes || 1)) && left.length; n++ ) {
      const { pickFrom } = await import("./picker.mjs");
      const got = (left.length === 1) ? { id: left[0].id } : await pickFrom(left.map(p => ({ id: p.id, name: p.name, img: p.img, words: "" })), { title: T("whichPower") });
      if ( !got ) break;
      await actor.items.get(got.id)?.update({ "system.spent": false });
      left = left.filter(p => p.id !== got.id);
    }
  }
  if ( def.grants === "move" ) await giveMove(actor, squaresOf(actor, def), def.grantSafe, name, def.grantCostThreatened ?? 0, (def.grantEndsNear > 0) && other ? { to: tokenOf(other)?.uuid ?? "", within: def.grantEndsNear } : null, (def.trigger === "betweenAttacks") ? (vars.message ?? "") : "");
  if ( def.pushesFormula && !(def.pushes > 0) ) def = { ...def, pushes: Math.max(0, Math.floor(evalFormula(def.pushesFormula, { ...formulaData(actor), ...forItem(vars, item) }))) };
  if ( def.pushes > 0 ) {
    const token = tokenOf(other), forced = item.type.startsWith("force"), n = (forced && (other?.system.modifiers?.totals?.["push.half"] > 0)) ? Math.floor(def.pushes / 2) : def.pushes;
    if ( !n ) return ui.notifications.info(T("notMoved", { name: other.name }));
    const stood = token ? { x: token._source.x, y: token._source.y } : null;
    if ( token && (token.parent === canvas?.scene) ) { 
      const at = await pickPlace(token, n, name);
      if ( at ) {
        await relay("pushToken", { uuid: token.uuid, ...at }); await relay("tellCheck", { actor: other.uuid, others: [actor.uuid], keys: ["pushed"], about: { from: stood } });
        if ( hears(actor, ["pushes"]) ) await tell(actor, other, ["pushes"], { tags: [item.name, name] });
        for ( const t of token.parent.tokens ) if ( t.actor && (t !== token) && (t.disposition === token.disposition) ) for ( const who of listenersOf(t) ) if ( hears(who, ["allyPushed"]) ) await relay("tellCheck", { actor: who.uuid, others: [other.uuid], keys: ["allyPushed"], about: { from: stood } });
      }
    }
    // (Where it goes is pointed at on the map: only with that scene in view.)
    else if ( token ) ui.notifications.warn(T("needsView", { name: other.name }));
  }
  // One of its user's Force powers, or a use of a skill, at once and at no action.
  if ( def.grants === "power" ) {
    const only = String(def.regainsOnly ?? "").trim().toLowerCase(), have = (actor.itemTypes.forcePower ?? []).filter(p => !p.system.spent && (!only || powerTags(p).some(t => String(t).toLowerCase() === only)));
    if ( !have.length ) return ui.notifications.info(T("noPower", { name: actor.name }));
    const { pickFrom } = await import("./picker.mjs"), got = (have.length === 1) ? have[0] : await pickFrom(have.map(p => ({ id: p.id, name: p.name, img: p.img, words: "" })), { title: T("whichUse") });
    if ( got ) await (await import("./force.mjs")).usePower(actor, actor.items.get(got.id), { free: true, plain: !!def.plain });
    return;
  }
  if ( def.grants === "use" ) {
    const { findUse, rollUse } = await import("./skilluse.mjs"), { promptCheck } = await import("./rolls.mjs"), use = findUse(def.grantUse, actor);
    if ( !use ) return;
    // (A feint that opens its target to an ally: which one is pointed at first.)
    let openTo = "";
    if ( def.feintFor > 0 ) {
      const { pickTarget } = await import("./effects.mjs"), at = (await pickTarget(actor, T("feintFor", { n: def.feintFor })))?.document, me = tokenOf(actor);
      if ( !at?.actor || (at === me) ) return;
      if ( me && ((at.disposition !== me.disposition) || (squaresApart(placeOf(me), placeOf(at), me.parent.grid.size) > def.feintFor)) ) { ui.notifications.warn(T("feintFor", { n: def.feintFor })); if ( !game.user.isGM ) return; }
      openTo = at.actor.uuid;
    }
    // (A use that says how far its own target may be is aimed by its user: at the one creature they have targeted, if they have;
    // otherwise, and for every other use, at whoever brought it on.)
    // (One made on every enemy in sight finds them itself: whoever the effect went on is not whom the check is made on.)
    const aimed = (use.reach > 0) ? [...(game.user.targets ?? [])].map(t => t.actor).filter(a => a && (a !== actor)) : [], on = use.everyEnemy ? null : (aimed.length === 1) ? aimed[0] : other;
    if ( on && (on === other) ) tokenOf(other)?.object?.setTarget(true, { releaseOthers: true });
    // (Made about damage that has since brought its target low: set against the defense it had before that damage.)
    const stood = note ? game.messages.get(note)?.flags?.[ID]?.undo : null, was = (stood && on && (stood.actor === on.uuid) && (use.against === "defense")) ? stood.defenses?.[use.defense] : null;
    const eased = Number.isFinite(was) ? was - (on.system.defenses?.[use.defense]?.total ?? was) : 0;
    const adjust = eased ? [...(use.adjust ?? []), { label: T("asTheyStood"), value: eased, to: "dc", auto: "always" }] : (use.adjust ?? []);
    // (The button that gives the check counted its item's use.)
    const made = await rollUse(actor, [...use.skills][0], { ...use, adjust, action: "", openTo }, { prompt: promptCheck, on, paid: true });
    // Its result is kept for as long as the effect lasts: whoever it is set against later is judged by it, with no new roll (see heldResult in effects.mjs).
    const total = made?.flags?.[ID]?.roll?.total;
    if ( def.keepsResult && Number.isFinite(total) ) {
      const old = actor.effects.filter(e => e.flags?.[ID]?.heldResult?.item === item.id).map(e => e.id), entry = entryOf(actor);
      if ( old.length ) await actor.deleteEmbeddedDocuments("ActiveEffect", old);
      await actor.createEmbeddedDocuments("ActiveEffect", [{ name: game.i18n.format("SAGA.Effect.resultKept", { name: item.name, n: total }), img: item.img, origin: item.uuid,
        duration: { ...(EFFECT_DURATIONS[def.duration] ?? EFFECT_DURATIONS.encounter) }, ...(entry?.id ? { start: startFor(entry.parent, entry) } : {}),
        flags: { [ID]: { heldResult: { total, item: item.id, use: made.flags[ID].useResult?.use ?? "", key: use.key }, fromActor: actor.uuid, endsTogether: !!def.endsTogether, of: item.name, modifiers: [], rules: [] } } }]);
    }
    return made;
  }
  // (Given by somebody, it is at no action, and may heal more by the giver's numbers.)
  if ( def.grants === "secondWind" ) { const { catchSecondWind } = await import("./damage.mjs"); return catchSecondWind(actor, [], { free: true, more: def.windMore ? Math.max(0, mostOf(item.parent, item, def.windMore)) : 0 }); }
  if ( def.grants === "vehicleMove" ) { const craft = rideOf(actor); return craft ? giveMove(craft, Math.max(1, Math.floor(evalFormula(def.grantSquares || "@speed", { speed: craft.system.movement?.total ?? craft.system.speed ?? 0 }))), def.grantSafe, name) : ui.notifications.warn(T("noCraft", { name: actor.name })); }
  if ( def.grants && (def.grants !== "move") ) await giveAttack(actor, item, def, other, weapon, ["", "hurt", "hurtThreshold", "hurtCrit", "missed", "attacked", "resisted", "powered", "foeTurnStart", "foeWithdraws", "foeProvokesAlly", "allyHurt", "allyThreshold", "allyDrop", "foeMoves", "allyAttacked", "vehicleAttacked", "vehicleHurt", "mountAttacked", "foiled", "negatesAttack", "parried"].includes(def.trigger), vars);
}

/**
 * The count of uses a name stands for, where it is no item's own: an effect labelled with it ("Independent Spirit: Reflex" for
 * "Independent Spirit"), on its own or after its item's name, of which a use has been spent.
 * @param {{id: string, name: string, effects: object[], uses: object}[]} items   uses: the counts kept on the item, by key
 * @returns {{id: string, key: string, had: object}|null}
 */
export function usesNamed(items, name) {
  const want = String(name ?? "").trim().toLowerCase();
  if ( !want ) return null;
  for ( const item of items ) for ( const [index, def] of (item.effects ?? []).entries() ) {
    if ( !def.uses || ![def.label ?? "", `${item.name}: ${def.label ?? ""}`].some(l => l.trim().toLowerCase().startsWith(want)) ) continue;
    const key = def.usesKey || `e${index}`, had = item.uses?.[key];
    if ( had?.n > 0 ) return { id: item.id, key, had };
  }
  return null;
}

/** An attack made by an effect itself: against one defense, for damage of its own, which its user may be healed by. */
/** Why a strike may not be made on this creature: too far, an attitude it is never made on, immune; null when it may. */
export async function strikeRefused(actor, item, def, them) {
  const m = actor.system.modifiers?.totals ?? {}, a = tokenOf(actor), b = tokenOf(them), far = (def.strikeWithin || 6) + (m["strike.further"] ?? 0);
  if ( a && b && (a.parent === b.parent) && (squaresApart(placeOf(a), placeOf(b), a.parent.grid.size) > far) ) return T((far === 1) ? "tooFarOne" : "tooFar", { n: far });
  const label = def.label || item.name, kinds = [...(def.strikeKinds ?? [])];
  if ( def.strikeNotAttitude && (them.system.attitude === def.strikeNotAttitude) ) return T("strikeAttitude", { name: them.name, attitude: game.i18n.localize(`SAGA.Attitude.${def.strikeNotAttitude}`) });
  if ( them.effects.some(e => e.active && (e.flags?.[ID]?.strikeImmune?.from === actor.uuid) && (e.flags[ID].strikeImmune.of === label)) ) return T("strikeImmune", { name: them.name, what: label });
  const { immuneTo, immunitiesAgainst } = await import("./immunity.mjs");
  if ( kinds.length && immuneTo(immunitiesAgainst(them, actor), kinds) ) return T("strikeImmune", { name: them.name, what: label });
  return null;
}

async function strike(actor, item, def, other) {
  const { pickTarget } = await import("./effects.mjs"), { promptCheck } = await import("./rolls.mjs"), m = actor.system.modifiers?.totals ?? {};
  const aimed = [...(game.user.targets ?? [])].find(t => t.actor && (t.actor !== actor)) ?? await pickTarget(actor, item.name), them = aimed?.actor ?? other;
  if ( !them || (them === actor) ) return;
  const b = tokenOf(them);
  // Never against a creature of this attitude; nor one a miss of it has left immune, nor one immune to what it is.
  const label = def.label || item.name, kinds = [...(def.strikeKinds ?? [])], refused = await strikeRefused(actor, item, def, them);
  if ( refused ) return ui.notifications.warn(refused);
  b?.object?.setTarget(true, { releaseOthers: true });
  const close = (def.strikeWithin || 6) <= 1;
  const rolled = await promptCheck(actor, { mod: def.strikeAttack ? Math.floor(evalFormula(def.strikeAttack, formulaData({ system: actor.system, classes: actor.itemTypes.class ?? [], talents: actor.itemTypes.talent ?? [], tree: item.system.tree }))) : actor.system.attack[close ? "melee" : "ranged"], flavor: label, targets: def.strikeAttack ? [] : [close ? "attack.melee" : "attack.ranged"], attack: { kind: close ? "melee" : "ranged", group: "", props: [close ? "melee" : "ranged"], versus: def.strikeVersus || "fortitude" }, use: { free: true, tags: [item.name, label], kinds } });
  const r = rolled?.flags?.[ID]?.roll;
  if ( !r || !r.verdict ) return;
  // (Some have to reach another defense as well, with the same roll.)
  const hit = (r.natural !== 1) && ((r.natural === 20) || ((r.total >= (r.verdict?.defense ?? Infinity)) && (!def.strikeAlso || (r.total >= (them.system.defenses?.[def.strikeAlso]?.total ?? Infinity)))));
  // What it does is the effect itself, put on the creature it hit. A miss may leave that creature immune to it for a day.
  if ( def.strikeOnHit ) {
    if ( hit ) await useEffect(actor, item, item.system.effects.findIndex(e => e.strikeOnHit && ((e.label || item.name) === label)), { free: true, tokens: [aimAt(them)] });
    else if ( def.strikeMissImmune && b ) await relay("applyEffects", { keep: true, tempHp: null, targets: [{ scene: b.parent.id, token: b.id, steps: 0, data: { name: T("strikeImmuneName", { what: label }), img: item.img,
      duration: { value: 24, units: "hours" }, flags: { [ID]: { strikeImmune: { from: actor.uuid, of: label }, modifiers: [], rules: [] } } } }] });
    if ( !def.strikes ) return;
  }
  if ( !hit && !(m["strike.half"] > 0) ) return;
  const step = (m["strike.dieStep"] ?? 0) + rollModifiers(actor.system.modifiers?.reminders ?? [], ["strike.dieStep"], "", { tags: [item.name.toLowerCase()] }).bonus;
  const dice = largerDice(readyDice(def.strikes, formulaData({ system: actor.system, classes: actor.itemTypes.class ?? [], talents: actor.itemTypes.talent ?? [], tree: item.system.tree })), step), roll = await new foundry.dice.Roll(dice).evaluate();
  const dealt = hit ? roll.total : Math.floor(roll.total / 2);
  await roll.toMessage({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), flavor: esc(T(hit ? "struck" : "struckHalf", { name: item.name, target: them.name, n: dealt })) });
  if ( b ) await relay("applyEffects", { keep: false, tempHp: null, targets: [{ scene: b.parent.id, token: b.id, steps: 0, data: { name: item.name, flags: { [ID]: { harm: dealt, harmKind: def.damageKind ?? "", fromActor: actor.uuid } } } }] });
  if ( def.strikeHeals ) await actor.update({ "system.hp.value": Math.min(actor.system.hp.max, actor.system.hp.value + dealt) });
}

/** Friends near enough are asked for a check, on a card with a button for each. */
async function askFriends(actor, item, def) {
  // (Only those who have what the rule asks of them: asksOnly, names of powers, talents or feats.)
  const wanted = String(def.asksOnly ?? "").split(",").map(n => n.trim().toLowerCase()).filter(Boolean);
  const { postCall } = await import("./skilluse.mjs"), near = nearTo(actor, def.within || 1, "allies").map(t => t.actor).filter(a => !wanted.length || a.items.some(i => wanted.includes(i.name.trim().toLowerCase())));
  if ( !near.length ) return ui.notifications.warn(T("nobodyNear", { name: actor.name, n: def.within || 1 }));
  let skill = def.checkSkill;
  if ( !skill ) {
    const { pickFrom } = await import("./picker.mjs"), got = await pickFrom(Object.keys(SAGA.skills).map(k => ({ id: k, name: game.i18n.localize(`SAGA.Skill.${k}`), img: item.img, words: "" })), { title: item.name });
    if ( !got ) return;
    skill = got.id;
  }
  return postCall((def.grants === "askAid") ? { skill, use: "aid-another", dc: 10, actors: near, on: actor.uuid } : { skill, dc: null, actors: [actor, ...near] });
}

/** A creature's place in the turn order becomes another. */
async function changeOrder(actor, item, def, other) {
  const { entryIn, SLOT } = await import("./waiting.mjs"), entry = entryIn(actor);
  if ( !entry ) return ui.notifications.warn(T("noOrder", { name: actor.name }));
  if ( def.swapsInitiative ) {
    const theirs = other ? entryIn(other) : null;
    // (One of the two has yet to roll: as soon as both have.)
    if ( theirs && (theirs !== entry) && (theirs.parent === entry.parent) && ((theirs.initiative === null) || (entry.initiative === null)) ) { await relay("swapLater", { combat: entry.parent.id, one: entry.id, two: theirs.id }); return saysOrder(actor, T("swapWaits", { name: entry.name, other: theirs.name })); }
    if ( !theirs || (theirs === entry) || (theirs.initiative === null) || (entry.initiative === null) ) return ui.notifications.warn(T("noOrder", { name: other?.name ?? "?" }));
    const [a, b] = [entry.initiative, theirs.initiative];
    await relay("setCount", { combat: entry.parent.id, counts: { [entry.id]: b, [theirs.id]: a } });
    return saysOrder(actor, T("swapped", { name: entry.name, other: theirs.name }));
  }
  const friends = entry.parent.combatants.filter(c => (c !== entry) && (c.initiative !== null) && (c.token?.disposition === entry.token?.disposition));
  const first = Math.max(entry.initiative ?? 0, ...friends.map(c => Math.round((c.initiative + SLOT) * 100) / 100));
  // (A place taken for one round is given back before another is taken.)
  if ( def.oneRound && entry.getFlag(ID, "countBack") ) return ui.notifications.warn(T("notNow", { name: item.name }));
  // ("@initiative": the count it acts on now.)
  const count = def.setsInitiative.includes("@first") ? first : evalFormula(def.setsInitiative, { ...formulaData({ system: actor.system, classes: actor.itemTypes.class ?? [], talents: [] }), initiative: entry.initiative ?? 0 });
  await relay("setCount", { combat: entry.parent.id, counts: { [entry.id]: count }, back: def.oneRound ? { [entry.id]: entry.initiative } : null });
  if ( def.turnNeeds ) await entry.setFlag(ID, "turnNeeds", { needs: def.turnNeeds, item: item.name, met: false });
  return saysOrder(actor, T("newCount", { name: entry.name, count, why: item.name }));
}
/**
 * Whether a change of counts puts somebody who had yet to act this round right ahead of whoever has the turn.
 * @param {string[]} was     The order before, by combatant id
 * @param {number} turn      Whose turn it was, as a place in it
 * @param {string[]} is      The order now
 * @param {string} acting    Who has the turn
 * @param {string[]} moved   Whose count was changed
 */
export function jumpsIn(was, turn, is, acting, moved) {
  const at = is.indexOf(acting), ahead = (at > 0) ? is[at - 1] : null;
  return !!ahead && moved.includes(ahead) && (was.indexOf(ahead) > turn) && (was.indexOf(acting) === turn);
}
/** What a turn begins for whoever's it is: set in registerTriggers. */
let turnBegins = async () => {};
const saysOrder = (actor, text) => foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), content: `<p>${esc(text)}</p>` });

/** Damage that was dealt is answered:/** Damage that was dealt is answered: less of it, none, as stun damage, or taken by somebody else. */
async function answerDamage(actor, item, def, note, vars = {}) {
  const message = game.messages.get(note), f = message?.flags?.[ID], them = f?.undo ? fromUuidSync(f.undo.actor) : null;
  if ( !them || f.undone ) return ui.notifications.warn(T("tooLate", { name: item.name }));
  // Held off until the round is over: taken back now, dealt again then (see registerTriggers).
  if ( def.holdsDamage ) {
    const combat = fightOf(them) ?? game.combats.find(c => c.started) ?? game.combat;
    await foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), content: `<p>${esc(T("heldOff", { name: them.name, n: f.dealt?.amount ?? 0, why: item.name }))}</p>`,
      flags: { [ID]: { delayed: { actor: them.uuid, amount: f.dealt?.amount ?? 0, types: f.dealt?.opts?.types ?? [], from: f.dealt?.opts?.from ?? "", why: item.name, combat: combat?.id ?? "", round: combat?.round ?? 0 } } } });
    return relay("reworkDamage", { note, change: { why: item.name, times: 0, less: 0, more: 0, threshold: 0, leavesAt: 0 } });
  }
  const numbers = { ...formulaData({ system: actor.system, classes: actor.itemTypes.class ?? [], talents: actor.itemTypes.talent ?? [], feats: actor.itemTypes.feat ?? [], tree: item.system.tree, ownLevel: (item.type === "class") ? item.system.levels : null }), damage: f.dealt?.amount ?? 0, ...vars, used: Math.max(0, (usesOf(actor, item, item.system.effects.findIndex(e => (e.label === def.label) && (e.trigger === def.trigger)))?.used ?? 1) - 1) };
  const rolled = async text => { let s = readyDice(text, numbers); for ( const d of s.match(/\d+d\d+/g) ?? [] ) s = s.replace(d, String((await new foundry.dice.Roll(d).evaluate()).total)); return evalFormula(s, numbers); };
  // Taken off the shields that are up, a point of Shield Rating for each point of damage.
  let shieldCut = 0;
  if ( def.cutFromShield ) {
    const { vehicleView } = await import("./vehicle.mjs"), info = (them.type === "vehicle") ? vehicleView(them).shieldInfo : null, sr = info?.up ? (info.current ?? 0) : 0;
    if ( !sr ) return ui.notifications.warn(T("noShield", { name: them.name }));
    shieldCut = Math.min(sr, f.dealt?.amount ?? 0);
    await them.items.get(info.item)?.update({ "system.shieldCurrent": sr - shieldCut });
  }
  const change = { why: effectName(item, def), times: def.cutTimes ?? 1, less: shieldCut + (def.cutBy ? Math.max(0, await rolled(def.cutBy)) : 0), more: def.addsTaken ? Math.max(0, await rolled(def.addsTaken)) : 0,
    steps: def.cutSteps ?? 0, oneStep: !!def.oneStep, notBottom: !!def.notBottom, noSteps: !!def.noSteps, stun: !!def.asStun, threshold: def.raiseThreshold ? await rolled(def.raiseThreshold) : 0, leavesAt: def.leavesAt || 0 };
  if ( def.takesFor ) {
    const whole = f.dealt?.amount ?? 0;
    const linked = (def.takesFor === "linked") ? linkedTo(actor, item) : null;
    if ( (def.takesFor === "linked") && !linked ) return;
    let share = ["half", "linked"].includes(def.takesFor) ? Math.floor(whole / 2) : whole;
    if ( def.takesFor === "some" ) { const { chooseAmount } = await import("./effects.mjs"); share = await chooseAmount(item.name, whole, whole); if ( !share ) return; }
    Object.assign(change, { taker: (linked ?? actor).uuid, share });
  }
  // A step down the track that goes with it, for the one who was hurt: taking the damage back takes back a step moved before
  // it, so the step is moved once the damage has been dealt again. (Once the effect itself is in place.)
  const stepsToo = (def.steps < 0) && (def.applies === "target"), there = () => them.effects.some(e => e.origin === item.uuid);
  for ( let i = 0; stepsToo && (i < 20) && !there(); i++ ) await new Promise(r => setTimeout(r, 100));
  const made = await relay("reworkDamage", { note, change });
  const at = stepsToo ? tokenOf(them) : null;
  if ( at && ((them.system.hp?.value ?? 0) > 0) ) await relay("applyEffects", { keep: false, tempHp: null, targets: [{ scene: at.parent.id, token: at.id, data: { name: change.why, flags: { [ID]: {} } }, steps: def.steps }] });
  return made;
}

/* -------------------------------------------- */
/*  On the cards                                */
/* -------------------------------------------- */

/** Those an area attack's own effect goes on: with "landed" those it hit, else everybody it reached. */
export const reachedBy = (r, def) => (r?.area ?? []).filter(t => ((def.trigger === "landed") ? t.hit : areaReaches(t, r)) && beatsToo(t, r, def));
/** One that asks for another defense beaten besides (`triggerDefense`) is judged against each of them. */
const beatsToo = (t, r, def) => !["fortitude", "will"].includes(def.triggerDefense) || ((r.total ?? 0) >= (globalThis.game?.scenes?.get(t.scene)?.tokens.get(t.token)?.actor?.system.defenses?.[def.triggerDefense]?.total ?? Infinity));

/** What an area attack's own effect does, to all it goes on at once: each that has a Grapple check against it makes that first. */
async function takeForArea(actor, item, index, message) {
  const r = message.flags[ID].roll, def = item.system.effects[index], done = message.flags[ID].areaDone ?? [], on = [];
  if ( done.includes(index) ) return;
  if ( message.canUserModify(game.user, "update") ) await message.update({ [`flags.${ID}.areaDone`]: [...done, index] });
  for ( const t of reachedBy(r, def) ) {
    const doc = game.scenes.get(t.scene)?.tokens.get(t.token);
    if ( doc?.actor && (!def.rollsGrapple || await (await import("./duel.mjs")).beatsGrapple(doc.actor, r.total ?? 0, item.name)) ) on.push({ actor: doc.actor, document: doc, id: doc.id, name: doc.name, isOwner: doc.isOwner });
  }
  // (A hazard is set on all of them by one attack of its own.)
  if ( on.length && def.setsHazard ) return (await import("./deeds.mjs")).burn(actor, item, def, on.map(t => t.document));
  if ( on.length ) return useEffect(actor, item, index, { tokens: on, trigger: true, weapon: item.id, vars: { message: message.id, total: r.total ?? 0 } });
}

/** What an attack's card offers the one who made it and the one it was made against (`answer`). */
export function cardOffers(message, { spent = false, old = false } = {}) {
  const r = message.flags?.[ID]?.roll, v = r?.verdict;
  // (`old`: whoever asks has seen for themselves that it may still be answered.)
  // An attack on an area has no one outcome and nobody it was made against. What follows the use of an option it was made with
  // (an effect set off by an attack, narrowed by names: `triggerTags`) is still offered to whoever made it.
  if ( r?.area?.length ) {
    const by = (r.card?.attack && (old || game.messages.contents.slice(-12).includes(message))) ? fromUuidSync(r.actor) : null;
    if ( !by?.isOwner || !by.items ) return [];
    // (What the weapon itself does to those it reached, or hit: for all of them at once, and once.)
    const own = x => (x.item.id === r.item) && (x.def.applies === "target"), done = message.flags[ID].areaDone ?? [];
    // (Another defense it asks for besides is judged for each of them: reachedBy.)
    const ev = eventOf(message, by, null, new Set(["attack", "landed"])); ev.beats = { ...ev.beats, fortitude: true, will: true };
    return answering(by, ev).filter(x => own(x) ? (!done.includes(x.index) && reachedBy(r, x.def).length) : ((x.def.trigger === "attack") && [...(x.def.triggerTags ?? [])].length))
      .map(x => ({ actor: by.uuid, other: "", item: x.item.id, index: x.index, label: offerText(by, x.item, x.def), answer: false, gone: false }));
  }
  if ( (v?.kind !== "attack") || !(old || game.messages.contents.slice(-12).includes(message)) ) return [];
  const natural = r.natural ?? 0, good = (natural !== 1) && ((natural === 20) || (r.total >= v.defense)), by = fromUuidSync(r.actor), them = v.target ? fromUuidSync(v.target) : null, out = [];
  // (Which attack of its kind on the same creature this is, in this fight.)
  const fight = String(r.round ?? "").split(".")[0], near1 = r.when?.includes("melee"), here = game.messages.contents.indexOf(message);
  const nth = fight ? 1 + game.messages.contents.slice(0, here).filter(m => { const o = m.flags?.[ID]?.roll; return (o?.verdict?.kind === "attack") && (o.actor === r.actor) && (o.verdict.target === v.target) && String(o.round ?? "").startsWith(`${fight}.`) && (!!o.when?.includes("melee") === !!near1); }).length : 1;
  const add = (actor, other, keys, answer, near = other) => {
    if ( !actor?.isOwner || !actor.items ) return;
    const ev = eventOf(message, actor, other, new Set(keys));
    // (A natural 1 on the attacker's roll.)
    if ( (natural === 1) && (actor === by) ) ev.when = [...(ev.when ?? []), "natural1"];
    // (A natural 20, for whoever it is told to: what may not answer one says so with triggerUnless.)
    if ( natural === 20 ) ev.when = [...(ev.when ?? []), "natural20"];
    ev.aboutHas = [...(near?.effects ?? [])].filter(e => e.active).map(e => e.name);
    if ( answer ) ev.nth = nth;
    // (Measured to the friend it is about, not to the other creature.)
    if ( near !== other ) { const a = tokenOf(actor), b = tokenOf(near); ev.distance = (a && b && (a.parent === b.parent)) ? squaresApart(placeOf(a), placeOf(b), a.parent.grid.size) : null; if ( near?.type === "vehicle" ) ev.when.push("targetVehicle"); }
    for ( const x of answering(actor, ev, { spent: spent && answer }) ) if ( !((x.def.triggerNth > 0) && (x.item.getFlag?.(ID, "answered") === message.id)) && !x.def.failsWeapon && !((x.def.grazes || x.def.takesWeapon) && (r.tags ?? []).some(t => String(t).toLowerCase() === x.item.name.toLowerCase())) ) out.push({ actor: actor.uuid, other: other?.uuid ?? "", item: x.item.id, index: x.index, label: offerText(actor, x.item, x.def), answer, gone: !!x.gone });
  };
  add(by, them, ["attack", ...(good ? ["landed"] : ["miss"]), ...((natural === 20) ? ["natural20"] : [])], false);
  if ( them !== by ) add(them, by, ["attacked", ...(good ? [] : ["missed", "resisted"]), ...((natural === 1) ? ["fumbled", "anyNatural1"] : [])], true);
  if ( !them || (them === by) ) return out;
  // Those aboard a vehicle attacked; whoever rides a creature attacked.
  if ( them.type === "vehicle" ) for ( const a of crewOf(them) ) add(a, by, ["vehicleAttacked", ...((natural === 20) ? ["vehicleCrit"] : [])], true);
  const at = tokenOf(them), from = tokenOf(by);
  for ( const t of at?.parent?.tokens ?? [] ) {
    if ( !t.actor || (t === at) || (t === from) || t.hidden || t.actor.statuses?.has("dead") ) continue;
    if ( steedOf(t.actor) === them ) add(t.actor, by, ["mountAttacked"], true);
    // Friends of the one attacked, and of the one who missed.
    // (And whoever sees a natural 1; and friends of one who rolls a 1 or a 20.)
    const keys = [...((t.disposition === at.disposition) ? ["allyAttacked", ...(good ? [] : ["allyMissed"])] : []), ...((!good && from && (t.disposition === from.disposition)) ? ["allyMiss"] : []),
      ...(([1, 20].includes(natural) && from && (t.disposition === from.disposition)) ? ["allyNatural"] : []), ...((natural === 1) ? ["anyNatural1"] : [])];
    for ( const who of keys.length ? listenersOf(t) : [] ) if ( (who !== them) && (who !== by) && hears(who, keys) ) {
      if ( keys.includes("allyAttacked") ) add(who, by, ["allyAttacked", ...(good ? [] : ["allyMissed"])], true, them);
      // (A miss on a friend was told with the attack on it, about whoever made it: not a second time about the friend.)
      const theirs = keys.filter(k => !["allyAttacked", "allyMissed"].includes(k));
      if ( theirs.length ) add(who, them, theirs, true, by);
    }
  }
  return out;
}

/** Used by hand, as an answer to nothing in particular: with its check and its price, as when something sets it off. */
export { take as takeUp, ready as readyNow };
/** Whether an attack hit, by what its card says: the die, and its total against the defense it met. */
export const cardHits = r => (r?.verdict?.kind === "attack") && (r.natural !== 1) && ((r.natural === 20) || ((r.total ?? 0) >= (r.verdict.defense ?? Infinity)));

/**
 * What keeps the use behind an attack from counting (`forgetsRepeat`) goes by the hit itself, whether or not any damage is dealt from it:
 * done as the card shows a hit, and taken back if something turns that hit into a miss. On the GM's client.
 */
const forgetting = new Set();
async function settleForgets(message) {
  const f = message.flags?.[ID], v = f?.roll?.verdict, had = f?.forgot ?? null;
  if ( !game.users.activeGM?.isSelf || (v?.kind !== "attack") || !v.target || forgetting.has(message.id) || (cardHits(f.roll) === !!had) ) return;
  const by = fromUuidSync(f.roll.actor), them = fromUuidSync(v.target);
  if ( !by?.items || !them ) return;
  forgetting.add(message.id);
  try {
    if ( had ) {
      await message.update({ [`flags.${ID}.forgot`]: null });
      for ( const o of had ) {
        const item = by.items.get(o.item), key = item?.system.effects?.[o.index]?.forgetsRepeat, n = item ? usesOf(by, item, o.index) : null;
        if ( key ) await by.setFlag(ID, `repeats.${key}`, (by.getFlag(ID, `repeats.${key}`) ?? 0) + 1);
        if ( n?.used ) await item.setFlag(ID, `uses.${n.key}.n`, n.used - 1);
      }
      return;
    }
    const ev = eventOf(message, by, them, new Set(["hit"])), found = answering(by, ev).filter(x => x.def.forgetsRepeat);
    if ( !found.length ) return;
    await message.update({ [`flags.${ID}.forgot`]: found.map(x => ({ item: x.item.id, index: x.index })) });
    for ( const x of found ) await useEffect(by, x.item, x.index, { tokens: [aimAt(them)], trigger: true, attacker: by, vars: forItem(varsOf(ev), x.item) });
  }
  finally { forgetting.delete(message.id); }
}

/** Whether anything of a creature's waits for this. */
export const listensFor = (actor, key) => hears(actor, [key]);
export const useAnswer = (actor, item, index) => take(actor, item, index, null, "", {});

/** One of an attack card's offers is taken. */
export async function takeCardOffer(message, o) {
  // (What it answers may be no roll at all: a note of damage dealt, a turn that ended.)
  const actor = fromUuidSync(o.actor), item = actor?.items?.get(o.item), r = message?.flags?.[ID]?.roll ?? {}, other = o.other ? fromUuidSync(o.other) : null;
  // (One check an attack.)
  if ( item && message && (item.system.effects[o.index]?.triggerNth > 0) ) await item.setFlag(ID, "answered", message.id);
  if ( item && r.area?.length && (item.id === r.item) && (item.system.effects[o.index]?.applies === "target") ) return takeForArea(actor, item, o.index, message);
  if ( item ) return take(actor, item, o.index, other, r.item ?? "", { vars: { message: message?.id ?? "", total: r.total ?? 0, defense: r.verdict?.defense ?? 0, about: r.verdict?.target ?? "", other: defensesOf(other) } });
}

/** One of the offers on a card of what something set off is taken, and marked there as done. */
export async function takeTrigger(message, index) {
  const t = message.flags?.[ID]?.triggers, o = t?.list?.[index], actor = t ? fromUuidSync(t.actor) : null, item = (o?.from ? fromUuidSync(o.from) : actor)?.items?.get(o?.item);
  if ( !item || !actor.isOwner || o.done ) return;
  const other = t.other ? fromUuidSync(t.other) : null, more = { note: t.note ?? "", attacker: t.attacker ? fromUuidSync(t.attacker) : null, vars: t.vars ?? {} };
  // (Given by somebody else's talent: it is theirs for nothing.)
  if ( o.charges ) await giveAttack(actor, item, { ...item.system.effects[o.index], grants: "meleeAttack", grantAs: "charge" }, other, "", !!other, {});
  else if ( o.from ) await giveBesides(actor, item, { ...item.system.effects[o.index], nextTurn: false, grantTo: "", trigger: other ? "attacked" : "" }, { other, note: t.note ?? "", attacker: more.attacker, vars: more.vars });
  else await take(actor, item, o.index, other, t.weapon, more);
  // (Whoever let them act may have something that goes with it.)
  if ( o.from && !o.charges && (item.parent !== actor) && (item.system.effects[o.index].givesAction || (item.system.effects[o.index].grants === "move")) && hears(item.parent, ["gaveAction"]) ) await relay("tellCheck", { actor: item.parent.uuid, others: [actor.uuid], keys: ["gaveAction"], about: { tags: [item.name] } });
  if ( message.canUserModify(game.user, "update") ) await message.update({ [`flags.${ID}.triggers.list`]: t.list.map(x => (x === o) ? { ...x, done: true } : x) });
}

/** Whoever this user runs that may spend a Force Point of their own on an ally's roll: near enough, and the better at it. */
export function lendersFor(actor, r) {
  const out = [];
  for ( const a of game.actors ) {
    if ( !a.isOwner || (a === actor) || !a.system.modifiers?.reminders?.some?.(m => m.target === "force.lend") && !(a.system.modifiers?.totals?.["force.lend"] > 0) ) continue;
    if ( (a.system.forcePoints?.value ?? 0) < 1 ) continue;
    const far = a.system.modifiers.totals?.["force.lend"] || Math.max(0, ...a.system.modifiers.reminders.filter(m => (m.target === "force.lend") && (!m.onlyFor?.length || m.onlyFor.some(t => (r.targets ?? []).some(x => x.toLowerCase() === String(t).toLowerCase())))).map(m => m.value));
    if ( !far || !nearTo(a, far, "allies").some(t => t.actor === actor) ) continue;
    const skill = (r.targets ?? []).find(t => t.startsWith("skill.") && (t !== "skill.all"))?.slice(6);
    if ( skill && !((a.system.skills?.[skill]?.total ?? 0) > (actor.system.skills?.[skill]?.total ?? 0)) ) continue;
    out.push(a);
  }
  return out;
}

/** The words a Force power goes by: its name, its descriptors. */
export const powerTags = item => item ? [item.name, "force power", ...(item.system.descriptors ?? []), ...(item.system.form ? ["lightsaber form"] : []), ...(item.system.tags ?? [])] : [];

/** Damage, or hit points, that an effect brings each turn. */
export async function runOn(actor, moment) {
  const { applyDamageTo } = await import("./damage.mjs");
  for ( const e of [...(actor.effects ?? [])] ) {
    const f = e.flags?.[ID] ?? {};
    // Bonus hit points at the start of each of its turns: up to so many, never added up.
    if ( (moment === "start") && f.turnTempHp && ((actor.system.hp?.temp ?? 0) < f.turnTempHp) ) await actor.update({ "system.hp.temp": f.turnTempHp });
    if ( (moment === "end") && f.turnForce ) { await e.delete(); await giveTempForce(actor, e.name); continue; }
    if ( ((f.turnWhen ?? "start") !== moment) || !(f.turnDamage || f.turnHeal || f.turnSteps) || !actor.effects.has(e.id) ) continue;
    if ( f.turnSteps && ("condition" in (actor.system ?? {})) ) await actor.update({ "system.condition": Math.clamp((actor.system.condition ?? 0) - f.turnSteps, 0, CONFIG.SAGA.conditionTrack.length - 1) });
    if ( !(f.turnDamage || f.turnHeal) ) continue;
    // (At 0 hit points, what it does by then: swallowed, not chewed.)
    const down = !!f.turnDamageDown && ((actor.system.hp?.value ?? 1) <= 0);
    const roll = await new foundry.dice.Roll(down ? f.turnDamageDown : (f.turnDamage || f.turnHeal)).evaluate();
    // ("none": damage of no kind.)
    if ( f.turnDamage ) await applyDamageTo(actor, roll.total, { types: [down ? f.turnDamageDownType : (f.turnDamageType || "force")].filter(t => t && (t !== "none")), from: "", again: { why: e.name } });
    // (Damage it deals once, where it says so: dealt, it is over.)
    if ( f.turnDamage ) { if ( f.turnOnce && actor.effects.has(e.id) ) await e.delete(); continue; }
    if ( actor.system.hp?.value < actor.system.hp?.max ) {
      const most = f.turnHealMost || actor.system.hp.max, to = Math.min(actor.system.hp.max, Math.max(actor.system.hp.value, Math.min(most, actor.system.hp.value + roll.total)));
      if ( f.turnHealMost && (to >= most) ) await actor.deleteEmbeddedDocuments("ActiveEffect", [e.id]);
      if ( to === actor.system.hp.value ) continue;
      await foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), content: `<p>${esc(T("healed", { name: actor.name, n: to - actor.system.hp.value, why: e.name }))}</p>` });
      await actor.update({ "system.hp.value": to });
    }
  }
}

/** An action somebody's effect takes from the turn that begins. Used up by it. */
async function loseActions(entry) {
  const gone = (entry?.actor?.effects ?? []).filter(e => e.flags?.[ID]?.losesAction);
  if ( !gone.length ) return;
  // (After the turn's actions are given out afresh.)
  await new Promise(r => setTimeout(r, 250));
  const pool = { ...(entry.getFlag(ID, "actions") ?? {}) };
  for ( const e of gone ) { const slot = e.flags[ID].losesAction; pool[slot] = Math.max(0, (pool[slot] ?? 0) - 1); pool.lost = { ...pool.lost, [slot]: e.flags[ID].of || e.name }; }
  await entry.setFlag(ID, "actions", pool);
  // (One that does more than that stays, and takes no second action.)
  const more = gone.filter(e => e.flags[ID].persistent || e.flags[ID].modifiers?.length || e.statuses.size);
  // (One its owner may yet end as the turn begins stays to the turn's end: ended, the action comes back.)
  const answered = e => entry.actor.items.some(i => (i.system.effects ?? []).some((d, n) => (d.trigger === "turnStart") && [...(d.endsKinds ?? [])].some(k => kindsOf(e).includes(k)) && ready(entry.actor, i, n)));
  const held = gone.filter(e => !more.includes(e) && answered(e)), over = gone.filter(e => !more.includes(e) && !held.includes(e));
  if ( more.length ) await entry.actor.updateEmbeddedDocuments("ActiveEffect", more.map(e => ({ _id: e.id, [`flags.${ID}.losesAction`]: "" })));
  if ( held.length ) await entry.actor.updateEmbeddedDocuments("ActiveEffect", held.map(e => ({ _id: e.id, [`flags.${ID}.losesAction`]: "", [`flags.${ID}.tookAction`]: e.flags[ID].losesAction })));
  if ( over.length ) await entry.actor.deleteEmbeddedDocuments("ActiveEffect", over.map(e => e.id));
}

/** The one creature a power was used on, where an option of its user's took it to those around that creature as well. */
function widenedFrom(pw) {
  let def = null;
  try { def = pw?.ctx?.option?.item ? fromUuidSync(pw.ctx.option.item)?.system?.effects?.[pw.ctx.option.index] : null; } catch { def = null; }
  const first = pw?.targets?.[0];
  return ((def?.aroundTarget > 0) && first) ? (game.scenes.get(first.scene)?.tokens.get(first.token)?.actor?.uuid ?? null) : null;
}

/**
 * A check was settled: what its success or failure sets off, for whoever made it and whoever it was made on. Told once for
 * each way it can stand: a failure turned into a success by a reroll sets off what a success does.
 */
export async function afterCheck(message, actor, { success, tokens = [], tags = [], versus = "", total = 0, power = false, held = [], when = [], powerName = "" }) {
  if ( success === null ) return;
  const told = message?.flags?.[ID]?.told ?? [], key = success ? "yes" : "no";
  if ( told.includes(key) ) return;
  if ( message?.canUserModify(game.user, "update") ) await message.update({ [`flags.${ID}.told`]: [...told, key] });
  const others = tokens.map(t => t.actor?.uuid).filter(Boolean);
  const own = power ? [...(told.length ? [] : ["powerUsed"]), ...((success && others.length) ? ["powerHit"] : [])] : [success ? "useSuccess" : "useFailure"];
  const r = message?.flags?.[ID]?.roll ?? {}, about = { tags: [...tags, ...((r.natural === 20) ? ["natural20"] : [])], versus, total, dc: r.verdict?.dc ?? r.verdict?.defense ?? 0, message: message?.id ?? "", when: [...when, ...(r.forceBonus ? ["forceSpent"] : [])], power: powerName };
  // (A check that answered an attack: about whoever made that attack, with what is true of it.)
  const met = message?.sagaAnswers ? game.messages.get(message.sagaAnswers)?.flags?.[ID]?.roll : null;
  // (A Force power turned aside is turned aside as autofire is: what waits for a single shot does not answer it.)
  if ( met ) about.when = [...about.when, ...(met.when ?? []), ...(game.messages.get(message.sagaAnswers).flags[ID].power ? ["autofire"] : [])];
  // (A power that an option widened to those around its target: what its hit sets off is about that target alone.)
  const pw = power ? message?.flags?.[ID]?.power : null, chief = widenedFrom(pw);
  if ( own.length ) for ( const u of (others.length ? others : [met?.actor ?? null]) ) await tell(actor, u ? fromUuidSync(u) : null, (chief && (u !== chief)) ? own.filter(k => k !== "powerHit") : own, about);
  // Those it was set against, whoever runs them.
  for ( const u of others ) { const keys = [success ? "beaten" : "resisted", ...((power && !told.length) ? ["powered"] : [])]; if ( keys.length ) await relay("tellCheck", { actor: u, others: [actor.uuid], keys, about }); }
  // (Made on several, some of whom held out against it.)
  for ( const u of held.map(t => t.actor?.uuid).filter(Boolean) ) await relay("tellCheck", { actor: u, others: [actor.uuid], keys: ["resisted", ...((power && !told.length) ? ["powered"] : [])], about });
}

/**
 * A check result lent by somebody's power (Enlighten): its carrier may use it in place of a roll of theirs, or of the defense an
 * attack on them was made against. Offered on those cards to whoever runs the carrier; used, the effect is gone.
 */
function lentButtons(message, html) {
  const r = message.flags?.[ID]?.roll;
  if ( !r?.actor || !game.messages.contents.slice(-12).includes(message) || r.lentUsed ) return;
  const mine = fromUuidSync(r.actor), them = (r.verdict?.target || r.verdict?.on) ? fromUuidSync(r.verdict.target || r.verdict.on) : null, out = [];
  // (Lent in place of one defense alone, it is of no use for another, nor for a roll.)
  const lent = (a, defense = "") => [...(a?.effects ?? [])].find(e => e.active && (e.flags?.[ID]?.lentResult > 0) && (!e.flags[ID].lentFor || (e.flags[ID].lentFor === defense) || ((e.flags[ID].lentFor === "any") && (defense !== null))));
  const own = lent(mine, null), cover = ["attack", "versus"].includes(r.verdict?.kind) && Number.isFinite(r.verdict.defense) && lent(them, r.verdict.versus || r.versus || "");
  if ( own && mine.isOwner && (own.flags[ID].lentResult > (r.total ?? 0)) ) out.push({ e: own, amount: own.flags[ID].lentResult - (r.total ?? 0), text: T("useLent", { n: own.flags[ID].lentResult, why: own.name }) });
  if ( cover && them.isOwner && (cover.flags[ID].lentResult > (r.verdict.defense ?? 0)) ) out.push({ e: cover, amount: (r.verdict.defense ?? 0) - cover.flags[ID].lentResult, text: T("useLentDefense", { n: cover.flags[ID].lentResult, why: cover.name }) });
  if ( !out.length ) return;
  const box = document.createElement("div");
  box.className = "saga-card-buttons";
  for ( const o of out ) {
    const b = document.createElement("button");
    b.type = "button"; b.textContent = o.text;
    b.addEventListener("click", async () => { b.disabled = true; await relay("changeRoll", { message: message.id, gift: { amount: o.amount, source: o.e.name } }); await o.e.delete(); });
    box.append(b);
  }
  (html.querySelector(".message-content") ?? html).append(box);
}

/** Called once, at init. */
export function registerTriggers() {
  // A natural 1 that disables the weapon (Unexpected Results): done at once, on the GM's client.
  Hooks.on("createChatMessage", async message => {
    const r = message.flags?.[ID]?.roll, v = r?.verdict;
    if ( !game.users.activeGM?.isSelf || (v?.kind !== "attack") || (r.natural !== 1) || !v.target ) return;
    const them = fromUuidSync(v.target), by = fromUuidSync(r.actor);
    if ( !them?.items || !by ) return;
    const ev = eventOf(message, them, by, new Set(["attacked", "missed", "resisted", "fumbled"]));
    const { failWeapon } = await import("./features.mjs");
    for ( const item of them.items ) for ( const def of (item.system.effects ?? []) ) if ( def.failsWeapon && setsOff(def, ev, item.system.weaponGroup, item.system.chosenPower, "", item.system.chosenSkill) ) { await failWeapon(them, item, { message: message.id }); return; }
  });
  Hooks.on("saga.damaged", (actor, r, { from = "", message = "", note = "", again = false } = {}) => {
    // (Dealt again after something answered it: what it sets off has had its turn.)
    if ( again ) return;
    const data = { target: actor.uuid, dealer: from, message, note, r: { taken: r.taken, over: !!r.overThreshold, outcome: r.outcome ?? "", met: r.met ?? [] } };
    return (game.user.isGM || !game.users.activeGM) ? settled(data) : relay("afterDamage", data);
  });
  const settled = async ({ target, dealer, message, note, r }) => {
    { const gun = tokenOf(fromUuidSync(target)); if ( gun?.flags?.[ID]?.gun && (gun.actor.system.hp?.value <= 0) ) await (await import("./turret.mjs")).gunDown(gun); }
    const them = fromUuidSync(target), by = dealer ? fromUuidSync(dealer) : null, card = game.messages.get(message), keys = damageKeys(r, !!card?.flags?.[ID]?.roll?.damageRoll?.crit), again = secondHit(card, them);
    if ( again ) keys.dealt.add("hitAgain");
    // What holds it burns away: energy or fire damage, and a little more of it.
    if ( (r.taken > 0) && /energy|fire/i.test(card?.flags?.[ID]?.roll?.damageType ?? "") ) for ( const e of (them?.effects ?? []).filter(x => x.flags?.[ID]?.burnsAway) ) {
      const roll = await new foundry.dice.Roll(e.flags[ID].burnsAway).evaluate(), at = tokenOf(them);
      await roll.toMessage({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor: them }), flavor: esc(T("burnsAway", { name: them.name, what: e.name, n: roll.total })) });
      await e.delete();
      if ( at ) await (await import("./deeds.mjs")).harm(at, roll.total, by ?? them, e.name, "");
    }
    // In an area, only those the attack truly hit count as hit; the rest merely had some of it.
    const rows = card?.flags?.[ID]?.roll?.area ?? [], row = rows.find(x => x.token === tokenOf(them)?.id), missed = !!row && (row.share !== "full");
    const power = card?.flags?.[ID]?.power, tags = power ? [...powerTags(fromUuidSync(card.flags[ID].roll?.power ?? "")), ...((card.flags[ID].roll?.natural === 20) ? ["natural20"] : [])] : [];
    // What a power's damage sets off is its own: one for weapons does not hear it, and the other way round.
    if ( by && power && !missed && (by !== them) ) await tell(by, them, [...((r.taken > 0) ? ["powerDamage"] : []), ...((r.over && (r.taken > 0)) ? ["powerThreshold"] : []), ...(keys.dealt.has("drop") ? ["powerDrop"] : [])], { tags, when: [...(rows.length > 1 ? ["area"] : []), ...(them.system.rules?.has("forceSensitivity") ? ["targetForce"] : [])], damage: r.taken, total: card.flags[ID].roll?.total ?? 0 });
    if ( by && !missed && (by !== them) && card?.flags?.[ID]?.roll?.card?.attack ) { const ev = eventOf(card, by, them, keys.dealt);
      // (Which weapon it was is asked only of the second hit.)
      await settle(by, them, { ...ev, damage: r.taken, ...(again ? { tags: [...ev.tags, ...(card.flags[ID].roll.weaponNames ?? [])] } : {}) }, { note, attacker: by }); }
    // (Damage of a power that fell later is that power's all the same.)
    const later = !power && card?.flags?.[ID]?.pulseOf ? fromUuidSync(card.flags[ID].pulseOf) : null;
    if ( by !== them ) await settle(them, by, { ...eventOf(card, them, by, keys.taken), tags: [...tags, ...powerTags(later), ...(r.met ?? [])], damage: r.taken, power: power?.name ?? later?.name ?? "" }, { note, attacker: by });
    // What of the creature's its friends near may take on for it (an adjacent ally taking its damage).
    if ( (by !== them) && note ) {
      const ev = { ...eventOf(card, them, by, keys.taken), tags };
      for ( const item of them?.items ?? [] ) for ( const [index, def] of (item.system.effects ?? []).entries() ) {
        if ( !(def.forAllies > 0) || !setsOff(def, ev, item.system.weaponGroup, item.system.chosenPower, "", item.system.chosenSkill) ) continue;
        for ( const ally of nearTo(them, def.forAllies, "allies").map(t => t.actor).filter(a => a && (a !== them) && (a !== by)) )
          await foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor: ally }),
            content: `<div class="saga-effect-card"><p><strong>${esc(T("may", { name: ally.name }))}</strong></p><button type="button" data-saga-trigger="0">${esc(offerText(ally, item, { ...def, cost: "" }))}</button></div>`,
            flags: { [ID]: { triggers: { actor: ally.uuid, other: by?.uuid ?? "", weapon: "", note, attacker: by?.uuid ?? "", vars: varsOf(ev), list: [{ item: item.id, index, from: them.uuid, label: offerText(ally, item, def) }] } } } });
      }
    }
    // Those aboard a vehicle that was hit hear of what it took.
    if ( (by !== them) && (them?.type === "vehicle") && (r.taken > 0) ) {
      const aboard = new Set(["vehicleHurt", ...(r.over ? ["vehicleThreshold"] : [])]);
      for ( const a of crewOf(them) ) await settle(a, by, { ...eventOf(card, a, by, aboard), damage: r.taken }, { note, attacker: by });
    }
    // What somebody put on it grows each time a friend of theirs hurts it.
    if ( by && (r.taken > 0) ) for ( const e of them.effects.filter(x => x.flags?.[ID]?.grows && (x.flags[ID].fromActor !== by.uuid) && (String(tokenOf(by)?.disposition ?? "") === x.flags[ID].side)) ) {
      const f = e.flags[ID], n = Math.min(f.grows.most, (f.stacked ?? 0) + 1);
      if ( n !== f.stacked ) await e.update({ [`flags.${ID}.stacked`]: n, [`flags.${ID}.modifiers`]: f.modifiers.map((m, i) => ({ ...m, value: (f.grows.each[i] ?? 0) * n })) });
    }
    // Those on its side who stand near enough to answer, and those on the other side whose friend brought it down.
    const down = ["down", "stunned", "disabled", "dead"].includes(r.outcome), mine = tokenOf(them);
    const byToken = by ? tokenOf(by) : null;
    // Whether it brought the creature to half its hit points, and down the track, by how it stood before.
    const stood = game.messages.get(note)?.flags?.[ID]?.undo, half = (them.system.hp?.max ?? 0) / 2;
    const halved = (stood?.hp > half) && (them.system.hp?.value <= half), moved = stood ? ((them.system.condition ?? 0) > (stood.condition ?? 0)) : r.over;
    for ( const t of mine?.parent?.tokens ?? [] ) {
      if ( !t.actor || (t === mine) || t.hidden || t.actor.statuses?.has("dead") ) continue;
      const friend = t.disposition === mine.disposition, withDealer = !friend && byToken && (t !== byToken) && (t.disposition === byToken.disposition);
      const told = friend ? [...((r.taken > 0) ? ["allyHurt"] : []), ...(r.over ? ["allyThreshold"] : []), ...(down ? ["allyDrop"] : [])]
        : [...((down && (t.actor !== by)) ? ["foeDrop"] : []), ...((withDealer && (r.taken > 0)) ? ["allyDealt"] : []), ...((withDealer && moved) ? ["allyMovesFoe"] : [])];
      // (Told to whoever dealt it as well.)
      if ( !friend && halved ) for ( const who of listenersOf(t) ) if ( hears(who, ["foeHalf"]) ) await tell(who, them, ["foeHalf"], { tags, damage: r.taken });
      if ( !told.length ) continue;
      for ( const who of listenersOf(t) ) {
        if ( (who === by) || !hears(who, told) ) continue;
        const ev = eventFrom(who, them, told, { tags }); ev.when = [...eventOf(card, them, by, keys.taken).when, ...((them.type === "vehicle") ? ["targetVehicle", ...(SAGA.vehicleSizes?.[them.system.size]?.capital ? ["targetCapital"] : [])] : []),
          // (A foe brought down by somebody else that this one had damaged in the fight.)
          ...((told.includes("foeDrop") && (await import("./events.mjs")).damagedThisFight(who, them)) ? ["damagedByMe"] : []),
          // (Whoever did it is on the side of the one told.)
          ...((byToken && (t.disposition === byToken.disposition)) ? ["dealerAlly"] : [])];
        ev.aboutHas = [...(them.effects ?? [])].filter(e => e.active).map(e => e.name);
        { const a = tokenOf(who); ev.dealerFar = (a && byToken && (a.parent === byToken.parent)) ? squaresApart(placeOf(a), placeOf(byToken), a.parent.grid.size) : null; }
        await settle(who, friend ? by : them, ev, { note, attacker: by });
      }
    }
  };
  onRelay("changeRoll", async ({ message, gift }) => {
    const m = game.messages.get(message), { forceOnCard } = await import("./rolls.mjs"), r = m?.flags?.[ID]?.roll;
    if ( !r ) return;
    const hitBefore = (r.verdict?.kind === "attack") && (r.natural !== 1) && ((r.natural === 20) || ((r.total ?? 0) >= (r.verdict.defense ?? Infinity)));
    await forceOnCard(m, fromUuidSync(r.actor), { gift });
    // A hit negated: whoever made it may have something that answers that.
    if ( gift?.negates && hitBefore ) Hooks.callAll("saga.negated", r.verdict.target ? fromUuidSync(r.verdict.target) : null, { from: r.actor, message });
  });
  Hooks.on("saga.negated", async (them, { from = "", message = "" } = {}) => {
    const by = from ? fromUuidSync(from) : null, card = game.messages.get(message);
    if ( !by?.items || !card?.flags?.[ID]?.roll || (by === them) ) return;
    await settle(by, them, eventOf(card, by, them, new Set(["negated"])), { attacker: by });
  });
  // Moved down the condition track by anything but damage (a power, a hazard, what an effect leaves behind).
  Hooks.on("preUpdateActor", (actor, changed, options) => { const to = changed.system?.condition; if ( (to !== undefined) && (to < (actor.system.condition ?? 0)) && !options.sagaUndo ) options.sagaStepUp = (actor.system.condition ?? 0) - to; if ( (to !== undefined) && (to > (actor.system.condition ?? 0)) && !options.sagaDamage && !options.sagaUndo ) options.sagaStepFrom = actor.system.condition ?? 0; });
  Hooks.on("updateActor", (actor, changed, options, userId) => {
    // Back at full hit points: what lasted until then is over.
    if ( (changed.system?.hp?.value !== undefined) && (userId === game.user.id) && (actor.system.hp?.max > 0) && (actor.system.hp.value >= actor.system.hp.max) ) {
      const healed = actor.effects.filter(e => e.flags?.[ID]?.endsAtFullHp).map(e => e.id);
      if ( healed.length ) actor.deleteEmbeddedDocuments("ActiveEffect", healed);
    }
    if ( options.sagaStepUp && (userId === game.user.id) ) {
      const over = actor.effects.filter(e => e.flags?.[ID]?.endsOnStepUp || ((actor.system.condition === 0) && e.flags?.[ID]?.endsAtTop)).map(e => e.id);
      if ( over.length ) actor.deleteEmbeddedDocuments("ActiveEffect", over);
      if ( hears(actor, ["conditionUp"]) ) tell(actor, null, ["conditionUp"], { damage: options.sagaStepUp });
    }
    if ( (options.sagaStepFrom === undefined) || (userId !== game.user.id) || !hears(actor, ["conditionStep"]) ) return;
    const steps = (actor.system.condition ?? 0) - options.sagaStepFrom;
    if ( steps > 0 ) tell(actor, null, ["conditionStep"], { damage: steps });
  });
  onRelay("lendForce", async ({ message, force }) => { const m = game.messages.get(message), { applyToCard } = await import("./rolls.mjs"); if ( m?.flags?.[ID]?.roll && !m.flags[ID].roll.forced ) await applyToCard(m, fromUuidSync(m.flags[ID].roll.actor), force); });
  onRelay("swapLater", ({ combat, one, two }) => game.combats.get(combat)?.combatants.get(one)?.setFlag(ID, "swapWith", two));
  // Two who change places, waiting for the second to roll: both have.
  Hooks.on("updateCombatant", async (entry, changed) => {
    if ( !game.users.activeGM?.isSelf || !Number.isFinite(changed.initiative) ) return;
    for ( const one of entry.parent.combatants.filter(c => c.getFlag(ID, "swapWith") && ((c === entry) || (c.getFlag(ID, "swapWith") === entry.id))) ) {
      const two = entry.parent.combatants.get(one.getFlag(ID, "swapWith"));
      if ( two && ((one.initiative === null) || (two.initiative === null)) ) continue;
      await one.unsetFlag(ID, "swapWith");
      if ( !two ) continue;
      await entry.parent.updateEmbeddedDocuments("Combatant", [{ _id: one.id, initiative: two.initiative }, { _id: two.id, initiative: one.initiative }]);
      if ( one.actor ) await saysOrder(one.actor, T("swapped", { name: one.name, other: two.name }));
    }
  });
  onRelay("setCount", async ({ combat, counts, back = null }) => {
    const fight = game.combats.get(combat), now = fight?.combatant?.id;
    if ( !fight ) return;
    const order = fight.turns.map(c => c.id), turn = fight.turn ?? 0;
    await fight.updateEmbeddedDocuments("Combatant", Object.entries(counts).map(([id, initiative]) => ({ _id: id, initiative, ...(back?.[id] !== undefined ? { [`flags.${ID}.countBack`]: { count: back[id], round: fight.round } } : {}) })));
    // (Whoever's turn it is keeps it, wherever the order now puts them.)
    const at = fight.turns.findIndex(c => c.id === now);
    // One who had yet to act this round, and now stands right ahead of whoever has the turn, would be passed over: the turn is
    // theirs at once, and the other's comes after it. (Nobody's turn has ended.)
    if ( fight.started && jumpsIn(order, turn, fight.turns.map(c => c.id), now, Object.keys(counts)) ) {
      await fight.update({ turn: at - 1 }, { diff: false, direction: -1, turnEvents: false });
      return turnBegins(fight);
    }
    if ( fight.started && (at >= 0) && (at !== fight.turn) ) await fight.update({ turn: at }, { direction: 0, turnEvents: false });
  });
  // A place in the order that was for one round: given back as the next begins.
  Hooks.on("updateCombat", (combat, changed) => {
    if ( !game.users.activeGM?.isSelf || !("round" in changed) ) return;
    // Damage held off until the round was over.
    for ( const m of game.messages.contents.slice(-80) ) {
      const d = m.flags?.[ID]?.delayed, them = d && !d.done && (!d.combat || (d.combat === combat.id)) && (d.round < combat.round) ? fromUuidSync(d.actor) : null;
      if ( !them ) continue;
      m.update({ [`flags.${ID}.delayed.done`]: true });
      import("./damage.mjs").then(({ applyDamageTo }) => applyDamageTo(them, d.amount, { types: d.types ?? [], from: d.from ?? "", again: { why: d.why } }));
    }
    const due = combat.combatants.filter(c => { const b = c.getFlag(ID, "countBack"); return b && (b.round < combat.round); });
    if ( due.length ) combat.updateEmbeddedDocuments("Combatant", due.map(c => ({ _id: c.id, initiative: c.getFlag(ID, "countBack").count, [`flags.${ID}.countBack`]: new foundry.data.operators.ForcedDeletion() })));
  });
  onRelay("reworkDamage", ({ note, change }) => reworkDamage(note, change));
  // Given now: on their own turn it is added to what they have left; on another's it is lent, and the order shows them
  // acting beside whoever is (Impel Ally). Given for their next turn: kept until it begins (Trust).
  onRelay("loseForce", async ({ actor }) => { const a = fromUuidSync(actor), have = a?.system.forcePoints?.value ?? 0; if ( have > 0 ) await a.update({ "system.forcePoints.value": have - 1 }); });
  onRelay("giveAction", async ({ actor, kind = "", kinds = [kind], later = false, costs = "", why = "" }) => { const who = fromUuidSync(actor), entry = turnOf(who) ?? fightOf(who)?.getCombatantsByActor?.(who)?.[0]; if ( !entry ) return; const waits = later && (entry.parent?.combatant !== entry); for ( const kind of kinds ) { if ( waits ) await owe(entry, kind); else await giveExtra(entry, kind); } if ( costs ) { if ( waits ) await owe(entry, costs, -1, why); else await takeSlot(entry, costs, why); } });
  onRelay("tellCheck", async ({ actor, others, keys, about }) => { const a = fromUuidSync(actor); for ( const u of (others?.length ? others : [null]) ) await tell(a, u ? fromUuidSync(u) : null, keys, about); });
  // Each turn: what it begins or ends for whoever's it is, for their enemies near, and what runs on from turn to turn.
  Hooks.on("preUpdateCombatant", (entry, changed, options) => { if ( ("initiative" in changed) && (entry.initiative === null) && (changed.initiative !== null) ) options.sagaFirst = true; });
  Hooks.on("updateCombatant", (entry, changed, options) => { if ( options.sagaFirst && game.users.activeGM?.isSelf && entry.actor ) tell(entry.actor, null, ["initiative"], { when: entry.parent?.getFlag(ID, "surprise") ? ["surpriseRound"] : [] }); });
  Hooks.on("combatTurnChange", async (combat, was, is) => {
    // (Only going forward: stepping back begins nothing.)
    if ( !game.users.activeGM?.isSelf || (((is.round ?? 0) * 1000) + (is.turn ?? 0) <= ((was?.round ?? 0) * 1000) + (was?.turn ?? -1)) ) return;
    const ended = was?.combatantId ? combat.combatants.get(was.combatantId)?.actor : null, now = combat.combatant?.actor;
    if ( ended && (ended !== now) ) {
      await runOn(ended, "end"); await tell(ended, null, ["turnEnd"], { when: travelOf(combat.combatants.get(was.combatantId)) });
      const spent = ended.effects.filter(e => e.flags?.[ID]?.tookAction).map(e => e.id);
      if ( spent.length ) await ended.deleteEmbeddedDocuments("ActiveEffect", spent);
    }
    return turnBegins(combat);
  });
  // What a turn begins for whoever's it is. (Also for one who takes the turn out of its order: see "setCount".)
  turnBegins = async combat => {
    const now = combat.combatant?.actor;
    if ( !now ) return;
    await loseActions(combat.combatant);
    await (await import("./charges.mjs")).chargeTurn(now);
    await runOn(now, "start");
    await tell(now, null, ["turnStart"]);
    // What counts for the first attack of each round: given afresh. A whole round gone by with no attack at all, it is over.
    for ( const e of now.effects.filter(x => x.flags?.[ID]?.eachRound) ) {
      const left = now.effects.find(x => x.flags?.[ID]?.roundOf === e.id);
      if ( e.flags[ID].issued && !e.flags[ID].struck ) { await now.deleteEmbeddedDocuments("ActiveEffect", [left?.id, e.id].filter(Boolean)); continue; }
      if ( left ) await left.delete();
      await e.update({ [`flags.${ID}.issued`]: true, [`flags.${ID}.struck`]: false });
      await now.createEmbeddedDocuments("ActiveEffect", [{ name: e.name, img: e.img, flags: { [ID]: { roundOf: e.id, endsOn: "attack", applies: "self", rules: [], modifiers: e.flags[ID].eachRound.modifiers } } }]);
    }
    // What its user put off to this turn.
    for ( const e of now.effects.filter(x => x.flags?.[ID]?.waits) ) {
      const w = e.flags[ID].waits;
      await foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor: now }),
        content: `<div class="saga-effect-card"><p><strong>${esc(T("may", { name: now.name }))}</strong></p><button type="button" data-saga-trigger="0">${esc((() => { const from = now.items.get(w.item) ?? fromUuidSync(w.item), def = from?.system.effects?.[w.index]; return def ? offerText(now, from, { ...def, label: "", cost: "" }) : e.name; })())}</button></div>`,
        flags: { [ID]: { triggers: { actor: now.uuid, other: "", weapon: "", list: [{ item: w.item, index: w.index, from: now.uuid, label: e.name }] } } } });
      await e.delete();
    }
    const mine = tokenOf(now);
    for ( const t of mine?.parent?.tokens ?? [] ) if ( t.actor && (t.disposition !== mine.disposition) && !t.hidden && !t.actor.system.helpless && t.actor.items.some(i => (i.system.effects ?? []).some(e => e.trigger === "foeTurnStart")) ) await tell(t.actor, now, ["foeTurnStart"]);
  };
  onRelay("afterDamage", settled);
  // A bonus of the morale kind put on somebody.
  Hooks.on("createActiveEffect", (effect, options, userId) => {
    const a = effect.parent;
    if ( (userId === game.user.id) && a?.items && hears(a, ["moraleGained"]) && (effect.flags?.[ID]?.modifiers ?? []).some(m => (String(m.type).toLowerCase() === "morale") && ((m.value > 0) || m.formula)) ) tell(a, null, ["moraleGained"]);
  });
  // A state its owner enters (a rage): told by the status that brings it.
  Hooks.on("createActiveEffect", (effect, options, userId) => {
    const a = effect.parent;
    if ( (userId === game.user.id) && a?.items && effect.statuses?.size && hears(a, ["stateBegins"]) && ![...a.effects].some(e => (e !== effect) && e.active && [...effect.statuses].every(s => e.statuses.has(s))) ) tell(a, null, ["stateBegins"], { tags: [...effect.statuses] });
  });
  // An enemy moved: whoever answers that may.
  Hooks.on("updateToken", (doc, changed, options) => {
    if ( !game.users.activeGM?.isSelf || options?.sagaPushed || !(("x" in changed) || ("y" in changed)) || !doc.actor || !game.combats.some(c => c.started) ) return;
    for ( const t of doc.parent?.tokens ?? [] ) {
      if ( !t.actor || (t === doc) || t.hidden || t.actor.statuses?.has("dead") || t.actor.system.helpless ) continue;
      const key = (t.disposition === doc.disposition) ? "allyMoves" : "foeMoves";
      for ( const who of listenersOf(t) ) if ( hears(who, [key]) ) tell(who, doc.actor, [key]);
    }
  });
  Hooks.on("createChatMessage", settleForgets);
  Hooks.on("updateChatMessage", settleForgets);
  // A check made by somebody else: their friends and their enemies near may answer it.
  Hooks.on("createChatMessage", message => {
    const r = message.flags?.[ID]?.roll;
    if ( !game.users.activeGM?.isSelf || !r?.actor || (r.verdict?.kind === "attack") || r.initiative ) return;
    const skill = (r.targets ?? []).find(t => t.startsWith("skill.") && (t !== "skill.all"))?.slice(6);
    if ( !skill || (skill === "initiative") ) return;
    const by = fromUuidSync(r.actor), mine = tokenOf(by);
    if ( !mine?.parent ) return;
    const failed = (r.verdict?.kind === "dc") && (r.natural !== 20) && ((r.total ?? 0) < (r.verdict.dc ?? 0)), tags = [skill, ...(r.tags ?? [])];
    for ( const t of mine.parent.tokens ) {
      if ( !t.actor || (t === mine) || t.hidden || t.actor.statuses?.has("dead") ) continue;
      const keys = (t.disposition === mine.disposition) ? ["allyCheck", ...(failed ? ["allyFails"] : [])] : ["foeCheck"];
      for ( const who of listenersOf(t) ) if ( (who !== by) && hears(who, keys) ) tell(who, by, keys, { tags, total: r.total ?? 0, dc: r.verdict?.dc ?? 0, message: message.id, skill });
    }
  });
  Hooks.on("renderChatMessageHTML", (message, html) => {
    // (Rolled out of this viewer's sight, a blind roll: nothing is added that would tell of it.)
    if ( message.isContentVisible === false ) return;
    const t = message.flags?.[ID]?.triggers;
    for ( const button of html.querySelectorAll("[data-saga-trigger]") ) {
      const o = t?.list?.[Number(button.dataset.sagaTrigger)], actor = t ? fromUuidSync(t.actor) : null, item = (o?.from ? fromUuidSync(o.from) : actor)?.items?.get(o?.item);
      if ( !item || !actor.isOwner || o.done ) { button.disabled = true; continue; }
      // (A creature takes one reaction to any one action: reactions.mjs says whether this one goes ahead.)
      button.addEventListener("click", async () => { if ( !(await (await import("./reactions.mjs")).gateTrigger(message, Number(button.dataset.sagaTrigger))) ) return; button.disabled = true; return takeTrigger(message, Number(button.dataset.sagaTrigger)); });
    }
    for ( const button of html.querySelectorAll("[data-saga-lend]") ) button.addEventListener("click", async () => {
      button.disabled = true;
      const { forceOnCard } = await import("./rolls.mjs"), payer = fromUuidSync(button.dataset.sagaLend), owner = fromUuidSync(message.flags[ID].roll.actor);
      return forceOnCard(message, owner, { payer });
    });
    for ( const button of html.querySelectorAll("[data-saga-card-trigger]") ) button.addEventListener("click", async () => { const o = JSON.parse(button.dataset.sagaCardTrigger); if ( !(await (await import("./reactions.mjs")).gateCardOffer(message, o)) ) return; button.disabled = true; return takeCardOffer(message, o); });
    lentButtons(message, html);
  });
  // A Force Point for this encounter alone is the first to be spent; one left over goes when its time is up.
  Hooks.on("preUpdateActor", (actor, changed, options) => { const to = changed.system?.forcePoints?.value; if ( (to !== undefined) && (to < (actor.system.forcePoints?.value ?? 0)) ) options.sagaForceSpent = true; });
  Hooks.on("updateActor", (actor, changed, options, userId) => {
    if ( !options.sagaForceSpent || options.sagaTempOver || (userId !== game.user.id) ) return;
    actor.effects.find(e => e.flags?.[ID]?.tempForce)?.delete({ sagaTempSpent: true });
  });
  Hooks.on("deleteActiveEffect", (effect, options, userId) => {
    if ( !effect.flags?.[ID]?.tempForce || options.sagaTempSpent || (userId !== game.user.id) ) return;
    const actor = effect.parent, have = actor?.system?.forcePoints?.value ?? 0;
    if ( have > 0 ) actor.update({ "system.forcePoints.value": have - 1 }, { sagaTempOver: true, sagaTempted: true });
  });
  // A move somebody else set off must end near them: a player is held to it, the GM is told.
  Hooks.on("preMoveToken", (token, movement, options) => {
    const free = token.actor ? freeMoveOf(entryOf(token.actor)) : null, to = free?.near?.to ? fromUuidSync(free.near.to) : null;
    if ( !to || options?.sagaPushed || (to.parent !== token.parent) || (token.parent.tokens.get(fightOf(token.actor)?.combatant?.tokenId) === token) ) return;
    const g = token.parent.grid.size, end = movement.destination;
    if ( squaresApart({ ...placeOf(token), x: end.x, y: end.y }, placeOf(to), g) <= free.near.within ) return;
    ui.notifications.warn(T("endNear", { name: token.name, n: free.near.within, other: to.name }));
    return game.user.isGM;
  });
  // Free squares used on somebody else's turn. (On their own, the turn's count of movement takes them: see turn.mjs.)
  Hooks.on("moveToken", (token, movement, options) => {
    if ( !game.users.activeGM?.isSelf || options?.sagaPushed || !wentSomewhere(movement) || !token.actor ) return;
    const entry = entryOf(token.actor), free = freeMoveOf(entry);
    if ( !free || (entry.parent?.combatant === entry) ) return;
    entry.setFlag(ID, "freeMove", { ...free, left: Math.max(0, free.left - squaresTaken(token, movement)) });
  });
}
