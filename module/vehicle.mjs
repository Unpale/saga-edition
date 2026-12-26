/**
 * Vehicles.
 *
 * A vehicle has few numbers of its own in play. Nearly all are the vehicle's combined with whoever sits in a
 * station: Reflex Defense takes the pilot's heroic level if that beats its armor, a weapon attacks with its
 * gunner's base attack bonus and the vehicle's Intelligence, damage adds half the pilot's heroic level before
 * the multiplier, Initiative and Pilot checks add the vehicle's size and Dexterity. A station nobody sits in is
 * run by a generic crew of the vehicle's crew quality.
 *
 * A character's rolls from a station go through the same roll code as their own (rollCheck), so they have
 * their Force Points, their feats' bonuses with the weapon's group and at its range, and proficiency.
 *
 * What its neighbours and the effects on it are worth is fleet.mjs; firing and answering a hit is gunnery.mjs; dogfights
 * and starship maneuvers are maneuvers.mjs.
 *
 * Nothing about a particular vehicle or weapon is written here: sizes, ranges, crew quality and the numbers of
 * each rule are tables in config.mjs, and what a vehicle is fitted with are items whose fields say what they do.
 *
 * The pure parts touch nothing of Foundry and can be tested on their own.
 */
import { SAGA } from "./config.mjs";
import { rollModifiers, rollOptions } from "./modifiers.mjs";
import { takeAction, needAction } from "./turn.mjs";
import { promptCheck, rerollCheck, forceOnCard } from "./rolls.mjs";
import { isSpent, spendItemUse, fightOf, aidGiven } from "./effects.mjs";
import { craftTotals, craftRoll, craftRules, craftWhen, craftToken, around, wingmates, sizeRank, under, fittedNumbers, holdsFire, tacticOn, tacticOptions, startTactic, stopTactic, tacticsAtTurn, clearSquares, putOn, craftEffect, plainText } from "./fleet.mjs";
import { bayAct, bayOpen, bayCost, carrierOf, flyingItself, SELF_FLOWN, keelBonus, fuelGathered, gatherFuel } from "./fitted.mjs";
import { tractorPull } from "./gunnery.mjs";
import { fireWeapon, rollShotDamage, tractorGrapple, secondPass, openBroadside, focusedFire, endInFocus, answerHit, ruleItem, ruleReady, crewWeapons, targeted } from "./gunnery.mjs";
import { armed, isRefit } from "./refit.mjs";
import { dogfight, useManeuver, mayDogfight } from "./maneuvers.mjs";
import { isUnit, isTroops, troopView, troopWeapon, troopStation, unitAct, lend, bombard, unitOrders } from "./battalion.mjs";
import { craftLoad, allOutTimes, measuredFacts, socketLeave, intoWall } from "./craftrules.mjs";
import { modeCost, modeStep, modeWorked, crewLines, crewRules, boostChoice, setFireZone, ramOwn, breakSnare, noRestore, noSprint, hyperTimes, shieldShare } from "./specials.mjs";

const ID = "saga-edition";
const R = () => SAGA.vehicleRules;
const BOTTOM = () => SAGA.conditionTrack.length - 1;

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

export const abilityMod = score => Math.floor(((score ?? 10) - 10) / 2);

/** The penalty a vehicle's condition puts on everyone aboard: none once it is disabled. */
export function occupantPenalty(condition) {
  return (condition >= BOTTOM()) ? 0 : (SAGA.conditionTrack[condition]?.penalty ?? 0);
}

/** The weapon group a craft's weapon belongs to: its own where it names one; else Heavy Weapons, which every vehicle weapon is of. */
export const VEHICLE_WEAPON_GROUP = "Heavy Weapons";
export const weaponGroupOf = w => String(w?.group ?? "").trim() || VEHICLE_WEAPON_GROUP;

/** A weapon's four range limits at a scale: its own numbers if it has them, else those of its range type. */
export function weaponRanges(weapon, scale) {
  const own = String((scale === "starship" ? weapon.rangesStarship : weapon.rangesCharacter) ?? "").split("/").map(n => Number(n.trim())).filter(n => n > 0);
  return (own.length === 4) ? own : (SAGA.vehicleRanges[weapon.range]?.[scale] ?? null);
}

/** Which range band a distance falls in: 0 point-blank to 3 long, -1 out of range, null when there are no ranges. */
export function rangeBand(distance, ranges) {
  if ( !ranges || (distance === null) || (distance === undefined) ) return null;
  return ranges.findIndex(limit => distance <= limit);
}

/** More dice of the weapon's own kind: "6d10" with 2 more is "8d10". */
export function moreDice(formula, extra) {
  if ( !extra ) return formula;
  return String(formula).replace(/(\d+)d(\d+)/, (all, n, faces) => `${Number(n) + extra}d${faces}`);
}

/** How many more weapons of a battery hit: one for every three points the attack beats the defense by. */
export function batteryHits(total, defense, guns, every = R().battery.hitEvery) {
  if ( (guns <= 1) || (total < defense) ) return 0;
  return Math.min(guns - 1, Math.floor((total - defense) / (every || R().battery.hitEvery)));
}

/**
 * A vehicle's defenses.
 * @param {object} o
 * @param {string} o.size            Key of SAGA.vehicleSizes
 * @param {number} o.str             Strength modifier
 * @param {number} o.dex             Dexterity modifier
 * @param {number} o.armor           Armor bonus
 * @param {number} o.pilotLevel      The pilot's heroic level: it replaces the armor bonus when higher
 * @param {boolean} o.pilotTrained   The pilot is trained in Pilot (flying defensively is then worth more)
 * @param {object} o.state           fullStop, powered, allOut, attackRun, defensive, held
 * @param {number} o.condition       Step on the condition track
 * @param {object} [o.bonus]         reflex, fortitude, threshold: from what is fitted
 * @param {boolean} [o.master]       The pilot is a master at flying defensively
 * @param {number} [o.least]         Reflex Defense is at least this (a check that stands in for it)
 */
export function vehicleDefenses({ size, str, dex, armor = 0, pilotLevel = 0, pilotTrained = false, state = {}, condition = 0, bonus = {}, master = false, least = -Infinity }) {
  const s = SAGA.vehicleSizes[size] ?? SAGA.vehicleSizes.large;
  const disabled = condition >= BOTTOM();
  const penalty = SAGA.conditionTrack[condition]?.penalty ?? 0;
  // At a full stop, disabled or powered down it is as if its Dexterity were 0. At all-out speed, or held
  // fast by a tractor beam, it loses its bonus.
  const still = !!state.fullStop || disabled || (state.powered === false);
  const dexPart = still ? R().stoppedDex : ((state.allOut || state.held) ? Math.min(0, dex) : dex);
  const flying = SAGA.vehicleRules.defensive[state.defensive];
  const dodge = !flying ? 0 : Math.max(pilotTrained ? flying.trained : flying.reflex, master ? SAGA.vehicleRules.masterDefensive[state.defensive].reflex : 0);
  const run = state.attackRun ? R().attackRun.reflex : 0;
  const base = 10 + s.reflex + Math.max(armor, pilotLevel) + dodge + run + (bonus.reflex ?? 0) + penalty;
  const fortitude = 10 + str + (bonus.fortitude ?? 0) + penalty;
  return {
    reflex: Math.max(least, base + dexPart), flatFooted: Math.max(least, base + Math.min(0, dexPart)), dexBonus: Math.max(0, dexPart),
    usesLevel: pilotLevel > armor, fortitude, threshold: fortitude + s.threshold + (bonus.threshold ?? 0), still, disabled
  };
}

/**
 * The attack bonus of a vehicle weapon, before range.
 * @param {object} o
 * @param {number} o.bab            The gunner's base attack bonus (a generic crew's attack bonus)
 * @param {number} o.int            The vehicle's Intelligence modifier
 * @param {number} [o.weapon]       The weapon's own bonus
 * @param {number} [o.misc]         The gunner's own bonuses to ranged attacks, and what is fitted to the vehicle
 * @param {number} [o.condition]    Condition penalties on the gunner (their own and the vehicle's)
 * @param {boolean} [o.pilotWeapon] Fired from the pilot's station
 * @param {boolean} [o.trainedPilot] The one firing is trained in Pilot
 * @param {boolean} [o.proficient]  The one firing is proficient with the weapon
 * @param {object} [o.state]        The vehicle's state: defensive, attackRun, gunnersHindered
 */
export function vehicleAttack({ bab, int, weapon = 0, misc = 0, condition = 0, pilotWeapon = false, trainedPilot = false, proficient = true, state = {} }) {
  const parts = [["bab", bab], ["int", int], ["weapon", weapon], ["misc", misc], ["condition", condition]];
  if ( !proficient ) parts.push(["notProficient", R().notProficient]);
  if ( pilotWeapon && trainedPilot ) parts.push(["pilotWeapon", R().pilotWeaponBonus]);
  if ( state.defensive ) parts.push(["defensive", (state.master ? R().masterDefensive : R().defensive)[state.defensive].gunners]);
  if ( state.attackRun && pilotWeapon ) parts.push(["attackRun", R().attackRun.attack]);
  if ( state.gunnersHindered && !pilotWeapon ) parts.push(["hindered", R().gunnersHindered]);
  const kept = parts.filter(([, value]) => value);
  return { total: kept.reduce((sum, [, value]) => sum + value, 0), parts: kept };
}

/** Collision damage: the dice for the size of what collides, and how many times over. */
export function collisionDamage(size, str, { allOut = false } = {}) {
  return { dice: SAGA.vehicleSizes[size]?.collision ?? "2d6", bonus: str, times: allOut ? 2 : 1 };
}

/**
 * Squares between two tokens' spaces at their nearest: next to each other is 1 (corner to corner too, and never less). Beyond that a
 * diagonal step counts as two squares, at starship scale as at character scale: so many across and so many down are added.
 */
export function squaresApart(a, b, grid) {
  const off = (a0, a1, b0, b1) => { const gap = Math.max(b0 - a1, a0 - b1); return (gap < -1e-6) ? 0 : Math.round(gap / grid) + 1; };
  const across = off(a.x, a.x + (a.width * grid), b.x, b.x + (b.width * grid));
  const down = off(a.y, a.y + (a.height * grid), b.y, b.y + (b.height * grid));
  return Math.max(1, (Math.max(across, down) <= 1) ? Math.max(across, down) : across + down);
}

/** Reading where a ship jumped to from the radiation it left: the DC, harder for each hour since. */
export const jumpTraceDc = (hours, rule = SAGA.jumpTrace) => rule.dc + rule.perHour * Math.max(0, Math.floor(hours || 0));

/** Astrogation: the DC, and what the plotting conditions add to the check. */
export function astrogation({ data = "current", navicomputer = true, holonet = true, rushed = false } = {}) {
  const a = R().astrogation;
  return { dc: data === "none" ? a.none : a.current,
    mod: (navicomputer ? a.navicomputer : a.noNavicomputer) + (holonet ? 0 : a.noHolonet) + (rushed ? a.rushed : 0) };
}

/** A failed jump the second check did not catch: damage is a share of the ship's hit points for every point it failed by. */
export function mishapDamage(maxHp, dc, total) {
  return Math.round(maxHp * R().astrogation.damagePerPoint * Math.max(0, dc - total));
}

/** The worst of a fighter group's defenses. */
export function groupDefenses(list) {
  const out = {};
  for ( const key of ["reflex", "flatFooted", "fortitude", "threshold"] ) out[key] = Math.min(...list.map(d => d[key]));
  return out;
}

/* -------------------------------------------- */
/*  The vehicle and its crew                    */
/* -------------------------------------------- */

const V = (key, data) => data ? game.i18n.format(`SAGA.Vehicle.${key}`, data) : game.i18n.localize(`SAGA.Vehicle.${key}`);
const escape = text => foundry.utils.escapeHTML(String(text ?? ""));
const signed = n => (n >= 0 ? `+${n}` : `${n}`);
const Msg = () => foundry.documents.ChatMessage.implementation;
/** So many squares, in words: "1 square", "4 squares". */
export const squaresText = n => (Number(n) === 1) ? V("soMany.one") : V("soMany.many", { n });
const speakerOf = actor => Msg().getSpeaker({ actor });
export const stationName = station => station.label?.trim() || V(`roles.${station.role}`);
const say = (vehicle, text, more = "") => Msg().create({ speaker: speakerOf(vehicle), content: `<p>${escape(text)}</p>${more}` });
const lookup = uuid => { try { return uuid ? fromUuidSync(uuid) : null; } catch { return null; } };
const notes = lines => lines.length ? `<ul class="saga-roll-notes">${lines.map(l => `<li>${escape(l)}</li>`).join("")}</ul>` : "";

export const isVehicle = actor => actor?.type === "vehicle";
export const systemsOf = vehicle => vehicle?.itemTypes?.vehicleSystem ?? [];

const flying = vehicle => vehicle.flags?.[ID]?.maneuvers ?? [];
const isOut = item => !!item.flags?.[ID]?.out;

const stationOf = (vehicle, id) => vehicle.system.stations.find(st => st.id === id) ?? null;
const stationByRole = (vehicle, role) => vehicle.system.stations.find(st => st.role === role) ?? null;

/** Whoever sits in a station (by its id, or the first of a role), as an actor. Null: nobody, or no such station. */
export function occupantOf(vehicle, idOrRole) {
  const station = stationOf(vehicle, idOrRole) ?? stationByRole(vehicle, idOrRole);
  const actor = lookup(station?.actor);
  return (actor && !isVehicle(actor)) ? actor : null;
}

/** Everyone aboard: the actors in its stations. */
export const occupantsOf = vehicle => [...new Set(vehicle.system.stations.map(st => lookup(st.actor)).filter(a => a && !isVehicle(a)))];

/** The vehicle a character is aboard, and the stations they hold in it. */
export function aboard(actor) {
  const vehicle = lookup(actor?.flags?.[ID]?.vehicle);
  if ( !isVehicle(vehicle) ) return null;
  return { vehicle, stations: vehicle.system.stations.filter(st => st.actor === actor.uuid) };
}

/** The other vehicles of the fighter group this one leads. */
const groupOf = vehicle => (vehicle.system.group?.members ?? []).map(lookup).filter(v => isVehicle(v) && (v !== vehicle));

/** The average of a damage formula, to tell the worse of two. */
const meanOf = formula => { try { const lo = new foundry.dice.Roll(formula).evaluateSync({ minimize: true }).total, hi = new foundry.dice.Roll(formula).evaluateSync({ maximize: true }).total; return (lo + hi) / 2; } catch { return Infinity; } };

/**
 * The damage dice a weapon deals: for the leader of a fighter group, the worst of that weapon's among the group's craft
 * (a craft without the weapon does not count).
 */
export function groupDamage(vehicle, weapon) {
  const own = armed(weapon).damage ?? "", group = groupOf(vehicle);
  if ( !group.length || !own ) return own;
  const theirs = group.map(v => v.items.find(i => (i.type === weapon.type) && (i.name === weapon.name))).filter(Boolean).map(i => armed(i).damage).filter(Boolean);
  return [own, ...theirs].reduce((worst, d) => (meanOf(d) < meanOf(worst)) ? d : worst, own);
}

/**
 * What a crew member brings to the vehicle: a character's own numbers, or a generic crew's for an empty station.
 * @param {Actor} vehicle
 * @param {Actor|null} actor   Who sits there
 */
export function crewNumbers(vehicle, actor) {
  const s = vehicle.system;
  // Whoever has no hero over them: the battalion's own people.
  if ( isTroops(vehicle) && !actor ) return troopView(vehicle).pilot;
  const size = SAGA.vehicleSizes[s.size] ?? SAGA.vehicleSizes.large;
  const totals = craftTotals(vehicle), dex = abilityMod(s.abilities.dex.value + (totals["score.dex"] ?? 0)), lent = craftRules(vehicle);
  let n;
  if ( actor?.system?.skills ) {
    const a = actor.system;
    n = { actor, name: actor.name, generic: false, bab: a.bab ?? 0, level: a.damageLevel ?? a.heroicLevel ?? 0, condition: a.conditionPenalty ?? 0,
      misc: a.modifiers?.totals?.["attack.ranged"] ?? 0, trained: key => !!a.skills[key]?.trained, skill: key => a.skills[key]?.total ?? 0,
      has: rule => !!a.rules?.has(rule) || lent.includes(rule),
      // What the pilot's own abilities add to the Reflex Defense of a vehicle they fly (an ace pilot's dodge), some of it only
      // as the craft stands now (at all-out speed, sharing a larger one's space).
      get vehicleReflex() {
        const tied = (a.modifiers?.reminders ?? []).filter(r => r.target === "vehicleReflex");
        return (a.modifiers?.totals?.vehicleReflex ?? 0) + (tied.length ? rollModifiers(tied, ["vehicleReflex"], "", { when: craftWhen(vehicle, { role: "pilot" }), craft: s.kind, skipPlain: true }).bonus : 0);
      },
      proficient: group => !group.trim() || !!a.weaponProficiencies?.has(group.trim().toLowerCase()) };
  }
  else {
    // (Under a legendary commander a capital ship's crew is one quality better.)
    const ranks = Object.keys(SAGA.crewQuality), raised = size.capital && lookup(stationByRole(vehicle, "commander")?.actor)?.system?.rules?.has("legendaryCommander");
    // (Round 9, U: a craft flying itself (a recall switched on) has the crew that system names.)
    const quality = flyingItself(vehicle)?.system.selfFlies || (raised ? ranks[Math.min(ranks.length - 1, ranks.indexOf(s.quality) + 1)] : s.quality);
    const q = SAGA.crewQuality[quality] ?? SAGA.crewQuality.normal, penalty = occupantPenalty(s.condition);
    // (What the crew its statistics give it knows counts where nobody sits: system.crewFeats.)
    const knows = crewRules(vehicle), theirs = crewLines(vehicle).totals;
    n = { actor: null, name: V(`qualities.${quality}`), generic: true, bab: q.attack, level: 0, condition: penalty, misc: theirs["attack.ranged"] ?? 0,
      trained: () => quality !== "untrained", skill: () => q.check + penalty, has: rule => (!!q[rule] && ((rule !== "vehicularCombat") || !!SAGA.options?.genericManeuvers)) || lent.includes(rule) || knows.includes(rule), proficient: () => true, vehicleReflex: 0 };
  }
  // Four craft fly as one: a hero in one of them does no better than the rest.
  if ( n.actor && (s.unit?.kind === "vehicles") ) {
    const q = SAGA.crewQuality[s.quality] ?? SAGA.crewQuality.normal, own = n.skill, usual = q.check + occupantPenalty(s.condition);
    n.bab = Math.min(n.bab, q.attack); n.level = 0; n.skill = key => Math.min(own(key), usual);
  }
  const handling = size.reflex + dex;
  n.handling = handling;
  // Unified Squadron: one more for each friend near who flies as they do.
  const squad = n.actor?.system.rules?.has("unifiedSquadron") ? Math.min(R().unified.max, around(vehicle, R().unified.within).filter(x => x.ally && isVehicle(x.actor) && occupantOf(x.actor, "pilot")?.system.rules?.has("unifiedSquadron")).length) : 0;
  if ( squad ) { const skill = n.skill; n.skill = key => skill(key) + ((key === "pilot") ? squad : 0); }
  // (With what counts as the craft stands now, a heavy load among it: a check made there has it from crewCheck.)
  n.pilot = n.skill("pilot") + handling + (totals["skill.pilot"] ?? 0) + (totals["skill.all"] ?? 0) + craftRoll(vehicle, ["skill.pilot", "skill.all"], { when: craftWhen(vehicle, { role: "pilot" }) }).bonus;
  // Trained in Pilot, a Pilot check may stand in for the Initiative check.
  n.initiative = (n.trained("pilot") ? Math.max(n.skill("initiative"), n.skill("pilot")) : n.skill("initiative")) + handling + (totals["skill.initiative"] ?? 0) + (totals["skill.all"] ?? 0);
  return n;
}

/** What a hit may put out for a turn besides a weapon (an effect's flag "disables": { kind, item }), and the squares a craft is slowed to. */
export const DISABLES = ["shields", "hyperdrive", "speed"];
const SLOWED = 2;
/** Whether something on a craft is out of order for now: "weapon" with its id, "shields", "hyperdrive", "speed". */
export const isDisabled = (vehicle, kind, item = "") => [...(vehicle?.effects ?? [])].some(e => e.active && (e.flags?.[ID]?.disables?.kind === kind) && (e.flags[ID].disables.item === item));

/** Every number the vehicle shows, with the crew as they sit now. solo: without its fighter group. */
/** A jammed fire control takes from what the vehicle's Intelligence adds to attacks, never below +0. */
export const fireControlInt = (int, jam = 0) => (int > 0) ? Math.max(0, int + Math.min(0, jam)) : int;
/** The best share (per cent) among systems fitted since the craft was built and working: bulkheads for hit points, thrusters for speed. They do not stack. */
export const bestPercent = (systems, key) => Math.max(0, ...[...systems].filter(i => !i.system.stock && !i.flags?.[ID]?.out).map(i => i.system[key] ?? 0));
/** A number with so many per cent more, rounded down. */
export const withPercent = (n, percent) => n + Math.floor(n * percent / 100);

export function vehicleView(vehicle, { solo = false } = {}) {
  if ( isTroops(vehicle) ) return troopView(vehicle);
  const s = vehicle.system, mods = craftTotals(vehicle), numbers = fittedNumbers(vehicle), size = SAGA.vehicleSizes[s.size] ?? SAGA.vehicleSizes.large;
  const score = key => s.abilities[key].value + (mods[`score.${key}`] ?? 0);
  const str = abilityMod(score("str")), dex = abilityMod(score("dex")), int = abilityMod(score("int"));
  const pilot = crewNumbers(vehicle, occupantOf(vehicle, "pilot"));
  const systems = systemsOf(vehicle);
  // Armor fitted adds to the armor the vehicle was built with: the best of what is fitted counts.
  // (And what is on it changes that: a modifier `armor`, as a hull warped by a black hole.)
  const armor = s.armor + Math.max(0, ...systems.map(item => item.system.armorBonus ?? 0)) + (mods.armor ?? 0);
  // Held by a tractor beam of something its own size or bigger, it cannot move and loses its Dexterity bonus.
  const holder = lookup(s.state.heldBy);
  const sizes = Object.keys(SAGA.vehicleSizes);
  const held = isVehicle(holder) && (sizes.indexOf(holder.system.size) >= sizes.indexOf(s.size));
  // A legendary commander on the bridge of a capital ship: their level and half its armor may do better than the pilot.
  const captain = size.capital ? occupantOf(vehicle, "commander") : null, legend = captain?.system.rules?.has("legendaryCommander") ? (captain.system.heroicLevel ?? 0) : 0;
  // An escort beside it, or whom it escorts itself, makes both harder to break.
  const beside = wingmates(vehicle), escorted = (pilot.has("escortPilot") && beside.length) || (!size.capital && beside.some(x => occupantOf(x.actor, "pilot")?.system.rules?.has("escortPilot")));
  let d = vehicleDefenses({ size: s.size, str, dex, armor, pilotLevel: Math.max(pilot.level, legend ? legend + Math.floor(armor / 2) : 0), pilotTrained: pilot.trained("pilot"), master: pilot.has("masterDefender"),
    least: Math.max(-Infinity, ...flying(vehicle).map(m => m.reflexSet ?? -Infinity)), state: { ...s.state, held }, condition: s.condition,
    // A pilot's dodge bonus is lost whenever the vehicle's Dexterity bonus is.
    bonus: { reflex: (mods["defense.reflex"] ?? 0) + (mods["defense.all"] ?? 0) + ((s.state.fullStop || s.state.allOut || held || !s.state.powered) ? (s.state.allOut ? (pilot.vehicleReflex ?? 0) : 0) : (pilot.vehicleReflex ?? 0)), fortitude: (mods["defense.fortitude"] ?? 0) + (mods["defense.all"] ?? 0), threshold: (mods.threshold ?? 0) + (escorted ? R().escort : 0) } });
  // A fighter group has the worst defenses among its craft.
  const group = solo ? [] : groupOf(vehicle);
  if ( group.length ) d = { ...d, ...groupDefenses([d, ...group.map(member => vehicleView(member, { solo: true }))]) };
  // The shield generator in use: the first that is raised. Its rating is what is left of it.
  const generators = systems.filter(item => (item.system.shieldRating > 0) && !isOut(item));
  const raised = generators.find(item => item.system.active) ?? null;
  const starship = s.scale === "starship";
  const drives = systems.filter(item => !isOut(item)).map(item => item.system.hyperdriveClass ?? 0).filter(n => n > 0);
  // What is flown or given for a while adds to the Shield Rating on top of what the generator has left, and is never written back to it.
  // (And what its pilot's swift choice gives it: state.boost.)
  const lift = (s.state.boost === "shield") ? s.boostShield : 0, share = shieldShare(vehicle);
  const rating = raised ? raised.system.shieldCurrent + numbers.shield + lift : 0;
  // One given by a power: the better of it and the generator's stands.
  const warded = [...vehicle.effects].filter(e => !e.disabled && ((e.flags?.[ID]?.shieldNow ?? 0) > 0));
  const fromEffects = warded.reduce((n, e) => n + e.flags[ID].shieldNow, 0);
  const byEffects = (fromEffects > ((raised?.system.shieldCurrent > 0) ? rating : 0)) ? { effects: warded.map(e => e.id), name: warded[0].name, rating: fromEffects, angled: "", against: [] } : null;
  const stuck = held || (s.firingMode && (s.state.firing || !!vehicle.flags?.[ID]?.modeWork)) || [...vehicle.effects].some(e => e.active && (e.flags?.[ID]?.engines === "out"));
  // (Atmospheric thrusters add their share at character scale, where a craft flies in atmosphere; nothing among the stars.)
  const full = (starship ? Math.max(s.speed.starship, ...systems.map(item => item.system.driveSpeed ?? 0)) : withPercent(s.speed.character, bestPercent(systems, "speedPercent"))), less = starship ? (mods.speedStarship ?? 0) : (mods.speed ?? 0);
  // (Slowed, a craft keeps at least a square of its speed.)
  const fast = stuck ? 0 : Math.floor((Math.max(Math.min(1, full), full + less) + (s.state.speedBoost ?? 0) + ((starship && (s.state.boost === "speed")) ? s.boostSpeed : 0)) * Math.min(1, ...flying(vehicle).map(m => m.speedTimes ?? 1)) * (craftLoad(vehicle).heavy ? SAGA.arrayLoad.speed : 1));
  // (Two squares on the ground's scale is as slow as a craft among the stars can go.)
  // (Four steps down the condition track it moves at half speed, as anything does: never under 1 where it moves at all.)
  const halfPace = n => (SAGA.conditionTrack[s.condition]?.halfSpeed && (n > 0)) ? Math.max(1, Math.floor(n / 2)) : n;
  const most = starship ? Math.min(Infinity, ...systems.filter(i => (i.system.speedMost > 0) && i.system.active && !isOut(i)).map(i => i.system.speedMost)) : Infinity;
  const speed = halfPace(Math.min(most, isDisabled(vehicle, "speed") ? Math.min(fast, starship ? 1 : SLOWED) : fast)), noShield = isDisabled(vehicle, "shields");
  const dr = Math.max(0, Math.max(s.damageReduction, numbers.dr) + numbers.drMore);
  return {
    ...d, str, dex, int, armor, pilot, legend, mods, held, holder: isVehicle(holder) ? holder : null, group,
    dr: under(vehicle, "halfReduction") ? Math.floor(dr / 2) : dr,
    shield: noShield ? null : byEffects ?? ((raised && (raised.system.shieldCurrent > 0)) ? { item: raised.id, name: raised.name, own: raised.system.shieldCurrent, rating: Math.min(under(vehicle, "halfShield") ? Math.floor(rating / 2) : rating, (share > 1) ? Math.floor((raised.system.shieldRating + lift) / share) : Infinity),
      angled: flying(vehicle).find(m => m.does === "angle")?.target ?? "", against: [] } : null),
    shieldInfo: generators.length ? { item: (raised ?? generators[0]).id, up: !!raised, current: (raised ?? generators[0]).system.shieldCurrent,
      max: Math.floor(((raised ?? generators[0]).system.shieldRating + ((mods.shieldRating ?? 0) - numbers.shield) + lift) / share) } : null,
    speed,
    grapple: pilot.bab + str + size.grapple,
    hyperdrive: (drives.length && !isDisabled(vehicle, "hyperdrive")) ? Math.min(...drives) * hyperTimes(vehicle) : null,
    starship, size
  };
}

/**
 * Whether a weapon system is fired from a station: its own, any other gunner's seat of the same name (a ship with
 * five batteries has five such seats), or the pilot's when the weapon names no station.
 */
export function firesFrom(vehicle, weapon, station) {
  const own = stationOf(vehicle, weapon.system.station);
  if ( !own ) return station.role === "pilot";
  return (own.id === station.id) || ((station.role === "gunner") && (own.role === "gunner") && !!own.label && (station.label === own.label));
}

/**
 * How many of a system's weapons have yet to fire this round. A system is as many weapons (or batteries) as its
 * quantity, each fired once a round. Counted in a fight only: null when there is none, or only one weapon (always: counted as well).
 */
export function shotsLeft(weapon, always = false) {
  const many = Math.max(1, weapon.system.quantity ?? 1), combat = game.combat?.started ? game.combat : null;
  if ( ((many < 2) && !always) || !combat ) return null;
  const f = weapon.flags?.[ID]?.fired;
  return many - (((f?.combat === combat.id) && (f.round === combat.round)) ? f.n : 0);
}

/** A weapon system's numbers as it would be fired now, from the station it belongs to. */
export function weaponView(vehicle, weapon, view = vehicleView(vehicle), from = null) {
  if ( isTroops(vehicle) ) return troopWeapon(vehicle, weapon, view);
  const s = vehicle.system, w = armed(weapon);
  // Fired from the seat it was asked from, where that seat is one of the weapon's.
  const station = (from && firesFrom(vehicle, weapon, from) ? from : null) ?? stationOf(vehicle, w.station) ?? stationByRole(vehicle, "pilot") ?? null;
  const gunner = crewNumbers(vehicle, lookup(station?.actor));
  const pilotWeapon = station?.role === "pilot";
  // Vehicular Combat makes its pilot proficient with the weapons the pilot fires.
  const starship = !!SAGA.vehicleKinds[s.kind]?.starship;
  const proficient = gunner.proficient(weaponGroupOf(w)) || (pilotWeapon && gunner.has("vehicularCombat")) || (!pilotWeapon && gunner.has("gunneryTraining")) || (starship && gunner.has("starshipWeapons"));
  // Aiming by the Force and not by the ship's computer: the pilot's Charisma in place of its Intelligence.
  const sensed = flying(vehicle).some(m => (m.does === "charisma") && (m.by === gunner.actor?.uuid));
  // (Starship Raider is switched on by hand on foot aboard a ship; at its guns it counts by itself.)
  const raider = (starship && gunner.actor && gunner.has("starshipRaider") && !ruleItem(gunner.actor, "starshipRaider")?.system.active) ? 1 : 0;
  const attack = vehicleAttack({ bab: gunner.bab, int: sensed ? Math.max(0, gunner.actor.system.abilities.cha.mod) : fireControlInt(view.int, view.mods.fireControl ?? 0), weapon: w.attackBonus, misc: gunner.misc + raider + (view.mods["attack.ranged"] ?? 0) + (view.mods["attack.all"] ?? 0),
    condition: gunner.condition, pilotWeapon, trainedPilot: gunner.trained("pilot"), proficient,
    state: { ...s.state, master: view.pilot.has("masterDefender"), gunnersHindered: s.state.gunnersHindered && !gunner.has("dogfightGunner") } });
  const counted = w.ammoCapacity > 0;
  const shots = shotsLeft(weapon);
  const held = holdsFire(vehicle), mayOne = (vehicle.flags?.[ID]?.holdFire !== "spent") && occupantOf(vehicle, "commander")?.system.rules?.has("combinedFire");
  const reeling = [...vehicle.effects].some(e => e.active && e.flags?.[ID]?.noFire);
  const blocked = (isOut(weapon) || isDisabled(vehicle, "weapon", weapon.id)) ? "out" : (s.firingMode && vehicle.flags?.[ID]?.modeWork) ? "changing" : (s.firingMode && !s.state.firing) ? "notFiring" : (w.scaleOnly && (w.scaleOnly !== s.scale)) ? "wrongScale" : reeling ? "reeling" : (held && !mayOne) ? "holdFire" : (pilotWeapon && s.state.dogfight && (s.state.shotDue !== "swift")) ? "dogfight" : view.disabled ? "disabled" : !s.state.powered ? "unpowered" : s.state.allOut ? "allOut" : (counted && (w.ammoLeft < w.least)) ? "empty" : (shots === 0) ? "allFired" : "";
  const bonus = Math.floor((view.legend ? Math.max(view.legend, view.pilot.level, gunner.level) : view.pilot.level) / 2) + w.damageBonus + (view.mods["damage.ranged"] ?? 0) + (view.mods["damage.all"] ?? 0);
  return {
    id: weapon.id, name: weapon.name, img: weapon.img, station, gunner, pilotWeapon, attack, blocked, counted, bonus, proficient,
    // Of several of the weapon: how many have yet to fire this round (null: not counted now).
    several: Math.max(1, w.quantity ?? 1), shots,
    ranges: weaponRanges(w, s.scale),
    // In a fighter group acting as a battery, every craft adds its like weapon.
    guns: w.battery + ((s.group?.benefit === "battery") ? view.group.length : 0),
    damageText: w.tractor ? V("tractorShort") : `${groupDamage(vehicle, weapon) || "–"}${bonus ? ` ${signed(bonus)}` : ""}${w.multiplier > 1 ? ` ×${w.multiplier}` : ""}${w.ion ? ` ${game.i18n.localize("SAGA.DamageType.ion")}` : ""}`
  };
}

/* -------------------------------------------- */
/*  Seating                                     */
/* -------------------------------------------- */

const newId = () => foundry.utils.randomID(8);

/** Add a station of a role. A vehicle has one pilot, one copilot, one commander, one system operator and one engineer. */
export async function addStation(vehicle, role = "gunner") {
  if ( SAGA.crewSingleRoles.includes(role) && stationByRole(vehicle, role) ) return ui.notifications.warn(V("oneOnly", { role: V(`roles.${role}`) }));
  const stations = vehicle.system.toObject().stations;
  stations.push({ id: newId(), role, label: "", actor: "", cover: "" });
  return vehicle.update({ "system.stations": stations });
}

/** Change one field of a station, or remove it. */
export async function editStation(vehicle, id, changes) {
  const stations = vehicle.system.toObject().stations;
  const at = stations.findIndex(st => st.id === id);
  if ( at < 0 ) return;
  if ( changes === null ) {
    const who = lookup(stations[at].actor);
    stations.splice(at, 1);
    await vehicle.update({ "system.stations": stations });
    if ( who ) await tidyFlag(vehicle, who);
    return;
  }
  if ( changes.role && (changes.role !== stations[at].role) && SAGA.crewSingleRoles.includes(changes.role) && stationByRole(vehicle, changes.role) ) {
    return ui.notifications.warn(V("oneOnly", { role: V(`roles.${changes.role}`) }));
  }
  Object.assign(stations[at], changes);
  return vehicle.update({ "system.stations": stations });
}

/** The character's note of which vehicle they are aboard follows the stations they hold. */
async function tidyFlag(vehicle, actor) {
  if ( !actor?.isOwner ) return;
  const still = vehicle.system.stations.some(st => st.actor === actor.uuid);
  // Whoever sits in a station may work it: their players have the craft while they are aboard.
  await lend(vehicle, actor, still);
  if ( still ) { if ( actor.flags?.[ID]?.vehicle !== vehicle.uuid ) await actor.setFlag(ID, "vehicle", vehicle.uuid); }
  else if ( actor.flags?.[ID]?.vehicle === vehicle.uuid ) await actor.unsetFlag(ID, "vehicle");
}

/** Put a character in a station, or empty it (actor: null). Taking a seat in another vehicle leaves the first. */
export async function seat(vehicle, id, actor, { free = false } = {}) {
  if ( !vehicle.isOwner ) return ui.notifications.warn(V("notYours", { name: vehicle.name }));
  const station = stationOf(vehicle, id);
  if ( !station ) return;
  const before = lookup(station.actor);
  if ( actor ) {
    if ( isVehicle(actor) ) return;
    const other = aboard(actor);
    if ( other && (other.vehicle !== vehicle) ) {
      for ( const st of other.stations ) await editStation(other.vehicle, st.id, { actor: "" });
      // (What they were lent of the craft they leave goes back.)
      await lend(other.vehicle, actor, false);
    }
    if ( isUnit(vehicle) ) {
      if ( vehicle.system.unit.disbanded ) return ui.notifications.warn(game.i18n.localize("SAGA.Unit.blocked.disbanded"));
      // Joining a battalion takes a move action; one hero has one place in it, and may change it from round to round.
      if ( (other?.vehicle !== vehicle) && !free && !(await takeAction(actor, "move", { what: game.i18n.format("SAGA.Unit.joins", { name: vehicle.name }) })) ) return;
      if ( isTroops(vehicle) && (other?.vehicle === vehicle) ) for ( const st of other.stations ) if ( st.id !== id ) await editStation(vehicle, st.id, { actor: "" });
    }
  }
  await editStation(vehicle, id, { actor: actor?.uuid ?? "" });
  if ( before && (before !== actor) ) await tidyFlag(vehicle, before);
  if ( actor ) await tidyFlag(vehicle, actor);
  return say(vehicle, actor ? V("seated", { name: actor.name, station: stationName(station) }) : V("leftSeat", { name: before?.name ?? "", station: stationName(station) }));
}

/** Bring another craft into the fighter group this vehicle leads, or take one out (remove: true). */
export async function editGroup(leader, member, { remove = false } = {}) {
  if ( !leader.isOwner ) return ui.notifications.warn(V("notYours", { name: leader.name }));
  const members = [...(leader.system.group?.members ?? [])].filter(uuid => uuid !== member.uuid);
  if ( !remove ) {
    const kind = { dogfight: SAGA.craftIs(leader, "dogfight") };
    if ( !kind.dogfight || !SAGA.craftKinds(member).some(k => SAGA.craftKinds(leader).includes(k)) || (member.system.size !== leader.system.size) || (member === leader) ) return ui.notifications.warn(V("group.refuse"));
    if ( members.length + 2 > R().group.max ) return ui.notifications.warn(V("group.full", { max: R().group.max }));
    members.push(member.uuid);
  }
  await leader.update({ "system.group.members": members });
  if ( member.isOwner ) await member.update({ "system.group.leader": remove ? "" : leader.uuid });
  return say(leader, V(remove ? "group.left" : "group.joined", { name: member.name, leader: leader.name }));
}

/* -------------------------------------------- */
/*  What the sheets show                        */
/* -------------------------------------------- */

/** One station as the vehicle sheet and the occupant's own sheet show it. */
export function stationView(vehicle, station, view = vehicleView(vehicle), { own = false } = {}) {
  if ( isTroops(vehicle) ) return troopStation(vehicle, station, view, { own });
  const s = vehicle.system, kind = SAGA.vehicleKinds[s.kind] ?? {};
  const actor = lookup(station.actor);
  const crew = crewNumbers(vehicle, isVehicle(actor) ? null : actor);
  const cover = station.cover || s.cover;
  const on = {
    fullStop: s.state.fullStop, allOut: s.state.allOut, attackRun: s.state.attackRun, flyDefensively: !!s.state.defensive, dogfight: s.state.dogfight,
    power: s.state.powered, shields: !!view.shieldInfo?.up, move: s.state.moved, firingMode: s.state.firing, bay: !!carrierOf(vehicle)
  };
  const actions = (SAGA.crewActions[station.role] ?? []).filter(a => (!a.has || s[a.has]) && (!a.only || kind[a.only] || SAGA.craftIs(vehicle, a.only)) && (!a.needs || crew.has(a.needs)) && ((a.when !== "hurtSystems") || toRepair(vehicle).length) && ((a.when !== "bay") || bayOpen(vehicle))).map(a => { const times = timesOf(vehicle, crew, a); return {
    ...a, times, label: V(`act.${a.id}`), tip: V(`actTip.${a.id}`), on: !!on[a.id], cost: a.kind,
    costLabel: ["reaction", "free"].includes(a.kind) ? V(`cost.${a.kind}`) : `${times > 1 ? `${times} × ` : ""}${game.i18n.localize(`SAGA.Action.${a.kind}`)}`
  }; });
  // (The bay action costs what the bay asks: two move actions, or two full-round actions for a concealed one.)
  for ( const a of actions ) if ( a.id === "firingMode" ) { const c = modeCost(s), work = vehicle.flags?.[ID]?.modeWork; if ( c ) Object.assign(a, { cost: c.kind, times: c.times, costLabel: `${c.times > 1 ? `${c.times} × ` : ""}${game.i18n.localize(`SAGA.Action.${c.kind}`)}${work ? ` (${work.n}/${c.times})` : ""}` }); }
  for ( const a of actions ) if ( a.id === "bay" ) { const b = bayCost(vehicle); if ( b ) Object.assign(a, { cost: b.kind, times: b.times, costLabel: `${b.times} × ${game.i18n.localize(`SAGA.Action.${b.kind}`)}` }); }
  const weapons = systemsOf(vehicle).filter(item => (item.system.category === "weapon") && !isRefit(item.system) && firesFrom(vehicle, item, station))
    .map(item => { const w = weaponView(vehicle, item, view, station); return { ...w, attackText: signed(w.attack.total), blockedText: w.blocked ? V(`blocked.${w.blocked}`) : "",
      ammo: w.counted ? `${item.system.ammoLeft} / ${item.system.ammoCapacity}` : "", battery: w.guns > 1 ? w.guns : 0, unskilled: !w.proficient,
      severalText: (w.several > 1) ? ((w.shots === null) ? V("several", { n: w.several }) : V("severalLeft", { left: w.shots, n: w.several })) : "" }; });
  // The starship maneuvers of whoever sits here. A pilot's are for craft that can dogfight; a gunner's for a starship or an airspeeder, from a gunner's, pilot's or copilot's seat.
  // (With the maneuvers switched off for the game, nobody has any. A generic crew's, by the optional rule, are the ship's own: the GM picked them.)
  const known = (SAGA.options?.starshipManeuvers === false) ? [] : crew.generic ? (crewManeuvers(vehicle).open ? (vehicle.itemTypes?.maneuver ?? []) : []) : (crew.actor?.itemTypes?.maneuver ?? []);
  const maneuvers = known.filter(item => {
    const who = item.system.crew || "pilot";
    return (who === "gunner") ? (["gunner", "pilot", "copilot"].includes(station.role) && SAGA.craftIs(vehicle, "starship")) : ((station.role === "pilot") && SAGA.craftIs(vehicle, "dogfight"));
  }).map(item => { const m = item.system, d = [...(m.descriptors ?? [])];
    const flown = flying(vehicle).some(x => x.pattern && (x.id === item.id));
    const blocked = flown ? "" : m.spent ? "spent" : (d.includes("dogfight") && !s.state.dogfight) ? "noDogfight" : (d.includes("force") && !crew.trained("useTheForce")) ? "noForce" : "";
    // (Spent, it may be had back at once for a Force Point: its key stays live for whoever has one.)
    const regain = (blocked === "spent") && !!crew.actor && ((crew.actor.system.forcePoints?.value ?? 0) > 0);
    return { id: item.id, name: item.name, spent: !!m.spent, blocked, regain, action: m.action || "standard", pattern: d.includes("attackPattern"),
      flying: flown, aimed: flown ? (flying(vehicle).find(x => x.id === item.id)?.targetName ?? "") : "",
      tip: [d.map(key => V(`maneuver.descriptor.${key}`)).join(", "), game.i18n.localize(`SAGA.Action.${m.action || "standard"}`), m.targets, blocked ? V(`maneuver.${blocked}`) : ""].filter(Boolean).join(" · ") }; });
  return {
    id: station.id, role: station.role, roleLabel: V(`roles.${station.role}`), label: station.label, name: stationName(station),
    occupant: crew.generic ? null : { name: actor.name, img: actor.img, uuid: actor.uuid },
    genericName: crew.name, crew, cover, coverStored: station.cover, socket: !!station.socket, coverLabel: V(`covers.${cover}`),
    summary: (station.role === "pilot") ? V("pilotSummary", { pilot: signed(crew.pilot), initiative: signed(crew.initiative) })
      : (station.role === "passenger") ? "" : V("crewSummary", { bab: signed(crew.bab) }),
    actions, weapons, maneuvers, vehicle: vehicle.uuid, vehicleName: vehicle.name
  };
}

/**
 * Optional rule: what a generic crew has of starship maneuvers. open: the rule is on and the crew is good enough; pilot, gunner: how many of each
 * kind it may have, and how many the ship holds now.
 */
export function crewManeuvers(vehicle) {
  const each = (SAGA.options?.genericManeuvers && (SAGA.options?.starshipManeuvers !== false)) ? (SAGA.crewManeuvers[vehicle?.system?.quality] ?? 0) : 0;
  const own = vehicle?.itemTypes?.maneuver ?? [], gunner = own.filter(i => i.system.crew === "gunner").length;
  return { open: each > 0, each, pilot: own.length - gunner, gunner };
}
/** Whether one more maneuver of a kind fits a generic crew: "" or why not ("off", "full"). */
export const crewManeuverRoom = ({ open, each, pilot, gunner }, kind) => !open ? "off" : (((kind === "gunner") ? gunner : pilot) >= each) ? "full" : "";

/** A spent maneuver had back for a Force Point, as a reaction: asked first, since the point is gone with it. */
export async function regainManeuver(actor, item) {
  if ( !actor?.isOwner || !item?.system.spent ) return null;
  const have = actor.system.forcePoints?.value ?? 0;
  if ( !(have > 0) ) return ui.notifications.warn(V("maneuverSpent", { name: item.name }));
  const yes = await foundry.applications.api.DialogV2.confirm({ window: { title: item.name, icon: "fa-solid fa-rotate-left" }, classes: ["saga", "saga-roll-window"], rejectClose: false,
    content: `<p>${escape(V("maneuver.regainAsk", { name: item.name, n: have }))}</p>`, yes: { label: V("maneuver.regainYes") } });
  if ( !yes || !(await (await import("./forcepoints.mjs")).spendForcePoint(actor, { ask: false, item })) ) return null;
  await item.update({ "system.spent": false });
  return say(actor, V("maneuver.regained", { name: actor.name, maneuver: item.name }));
}

/** How many of its action one of the crew's doings takes: work on power and shields goes quicker for some. */
function timesOf(vehicle, crew, def) {
  if ( !["rechargeShields", "regulatePower"].includes(def.id) ) return def.times ?? 1;
  if ( (def.id === "regulatePower") && under(vehicle, "quickPower") ) return 1;
  return crew.has("quickSystems") ? 2 : (def.times ?? 1);
}

/** What an engineer can put right in the middle of a fight: { label, dc, effect } or { label, dc, item }. */
function toRepair(vehicle) {
  return [...[...vehicle.effects].filter(e => e.active && e.flags?.[ID]?.repair).map(e => ({ label: e.name, dc: e.flags[ID].repair, effect: e.id })),
    ...systemsOf(vehicle).filter(i => i.flags?.[ID]?.out?.until === "repair").map(i => ({ label: i.name, dc: R().regulate.dc, item: i.id }))];
}

/** What a whole ship can do at a word from the bridge: its Tactical Fire or Battlefield Effect, Focused Fire, all batteries at once. */
export function shipOrders(vehicle, view = vehicleView(vehicle)) {
  if ( isTroops(vehicle) ) return [];
  const on = tacticOn(vehicle), out = unitOrders(vehicle, view);
  for ( const item of systemsOf(vehicle).filter(i => i.system.category === "tactic") ) {
    out.push({ act: "tactic", item: item.id, label: item.name, icon: "fa-tower-observation", on: on?.item === item, action: "standard", tip: `${escape(plainText(item.system.description))}` });
  }
  // Its statistics give it a Battlefield Effect and none is chosen yet: the GM picks the one it has.
  if ( vehicle.system.battlefield && game.user.isGM && !systemsOf(vehicle).some(i => (i.system.category === "tactic") && !i.system.aura.starships) ) out.push({ act: "chooseEffect", item: "", label: V("act.chooseEffect"), icon: "fa-list-check", on: false, action: "", tip: V("actTip.chooseEffect") });
  if ( vehicle.system.zoneReach > 0 ) out.push({ act: "fireZone", item: "", label: V("act.fireZone"), icon: "fa-crosshairs", on: !!vehicle.flags?.[ID]?.zone, action: "standard", tip: V("actTip.fireZone", { n: vehicle.system.zoneReach, attack: signed(vehicle.system.zoneAttack), dice: vehicle.system.zoneDice }) });
  // (Round 9, U) Fuel gathered in realspace by something fitted for it: an hour of the pilot's.
  if ( fuelGathered(vehicle) ) out.push({ act: "gatherFuel", item: "", label: V("act.gatherFuel"), icon: "fa-gas-pump", on: false, action: "", tip: V("actTip.gatherFuel", { n: fuelGathered(vehicle) }) });
  if ( view.size.capital && view.starship ) out.push({ act: "focusedFire", item: "", label: V("act.focusedFire"), icon: "fa-burst", on: !!vehicle.flags?.[ID]?.focus, action: "standard", tip: V("actTip.focusedFire", { n: R().focus[vehicle.system.size] }) });
  if ( view.size.capital && crewWeapons(vehicle, view).length ) out.push({ act: "broadside", item: "", label: V("act.broadside"), icon: "fa-explosion", on: false, action: "", tip: V("actTip.broadside") });
  return out;
}

/** The craft whose com jammer reaches this one (its own included). Null: none. */
export function comJammer(vehicle) {
  const jams = (craft, away) => systemsOf(craft).some(i => (i.system.comJam > 0) && (!i.system.activatable || i.system.active) && !isOut(i) && (away <= i.system.comJam));
  if ( jams(vehicle, 0) ) return vehicle;
  return around(vehicle, 99).find(x => isVehicle(x.actor) && jams(x.actor, x.away))?.actor ?? null;
}

/** The one Battlefield Effect a craft has, chosen by search among the compendium's (and the world's own) and put on it as its tactic. */
export async function chooseBattlefield(vehicle) {
  const pack = game.packs.get(`${ID}.vehicle-systems`), index = pack ? await pack.getIndex({ fields: ["img", "system.category", "system.aura.starships"] }) : [];
  const fits = x => (x.system?.category === "tactic") && !x.system?.aura?.starships;
  const list = [...game.items.filter(i => (i.type === "vehicleSystem") && fits(i)), ...[...index].filter(fits)].map(e => ({ id: e.uuid, name: e.name, img: e.img, words: "" }));
  const { pickFrom } = await import("./picker.mjs"), got = await pickFrom(list, { title: `${V("act.chooseEffect")}: ${vehicle.name}` });
  const source = got ? await fromUuid(got.id) : null;
  if ( !source ) return null;
  const data = source.toObject(); delete data._id;
  const [item] = await vehicle.createEmbeddedDocuments("Item", [data]);
  await say(vehicle, V("did.effectChosen", { name: vehicle.name, effect: item.name }));
  return item;
}

/** One of those orders, given. */
export async function shipOrder(vehicle, act, id = "") {
  if ( !vehicle.isOwner ) return ui.notifications.warn(V("notYours", { name: vehicle.name }));
  if ( act === "broadside" ) return openBroadside(vehicle);
  if ( act === "chooseEffect" ) return chooseBattlefield(vehicle);
  if ( act === "gatherFuel" ) return gatherFuel(vehicle, occupantOf(vehicle, "pilot"));
  if ( act === "fireZone" ) return setFireZone(vehicle);
  if ( ["disband", "reform"].includes(act) ) return unitAct(vehicle, null, act);
  const view = vehicleView(vehicle);
  if ( act === "focusedFire" && vehicle.flags?.[ID]?.focus ) return clearSquares(vehicle);
  const item = vehicle.items.get(id);
  if ( (act === "tactic") && (tacticOn(vehicle)?.item === item) ) return stopTactic(vehicle);
  if ( view.disabled || !vehicle.system.state.powered ) return ui.notifications.warn(V(view.disabled ? "blocked.disabled" : "blocked.unpowered"));
  const combat = game.combat?.started ? game.combat : null;
  if ( combat && systemsOf(vehicle).some(i => (i.flags?.[ID]?.fired?.combat === combat.id) && (i.flags[ID].fired.round === combat.round) && i.flags[ID].fired.n) ) return ui.notifications.warn(V("refuse.hasFired"));
  if ( act === "focusedFire" ) return focusedFire(vehicle);
  if ( act === "bombard" ) return bombard(vehicle);
  if ( !item ) return;
  // Where the commander chooses what those near it have of it.
  const choices = (item.system.aura.choose === "commander") ? tacticOptions(item) : [];
  let option = choices[0] ?? "";
  if ( choices.length > 1 ) option = await foundry.applications.api.DialogV2.wait({ window: { title: item.name, icon: "fa-solid fa-tower-observation" }, classes: ["saga", "saga-roll-window"], rejectClose: false, content: "",
    buttons: choices.map((label, i) => ({ action: `o${i}`, label, callback: () => label })) });
  if ( choices.length && !option ) return;
  const captain = occupantOf(vehicle, "commander");
  if ( captain && !(await takeAction(captain, "standard", { what: `${item.name} (${vehicle.name})` })) ) return;
  return startTactic(vehicle, item, option);
}

/** The crew cover a character has aboard their vehicle: the best of the stations they hold. Null: not aboard. */
export function coverAboard(actor) {
  const at = aboard(actor);
  if ( !at ) return null;
  const order = Object.keys(SAGA.crewCover);
  const levels = (at.stations.length ? at.stations : [{ cover: "" }]).map(st => st.cover || at.vehicle.system.cover);
  return { level: levels.sort((a, b) => order.indexOf(b) - order.indexOf(a))[0], name: at.vehicle.name };
}

/** What a character's own sheet shows while they are aboard a vehicle. */
export function aboardContext(actor) {
  const at = aboard(actor);
  if ( !at ) return null;
  const view = vehicleView(at.vehicle);
  const s = at.vehicle.system;
  return {
    uuid: at.vehicle.uuid, name: at.vehicle.name, img: at.vehicle.img,
    penalty: occupantPenalty(s.condition),
    stations: at.stations.map(st => ({ ...stationView(at.vehicle, st, view, { own: true }), orders: ((st.role === "commander") || (isUnit(at.vehicle) && (st.role === "pilot"))) ? shipOrders(at.vehicle, view) : [] })),
    line: V("aboardLine", { reflex: view.reflex, hp: s.hp.value, max: s.hp.max, speed: view.speed })
  };
}

/* -------------------------------------------- */
/*  Checks                                      */
/* -------------------------------------------- */

/**
 * A check made by whoever is at a station: a skill of theirs (or a generic crew's), plus whatever the vehicle and
 * what is on it add. A character's check is made as their own checks are: their options are asked where they have any,
 * and the card has their Force Point and reroll buttons.
 * @param {object} o
 * @param {string} [o.skill]     Or mod: the whole modifier
 * @param {number} [o.dc]        Failing it, whatever they can still do about the roll is asked before anything comes of it
 * @param {string} [o.use]       The skill use this is, for modifiers tied to it
 * @param {string[]} [o.tags]    What the check is, by name, for modifiers tied to those ("Disengage", "Starship maneuver")
 * @param {string} [o.role]      The station it is made from
 * @param {string[]} [o.against] Whom it is made against
 * @param {boolean} [o.quiet]    Rolled without asking anything: the other side of an opposed check
 * @returns {Promise<{total: number, pass: boolean|null, natural: number, message: ChatMessage}|null>}  null: called off
 */
/**
 * Aid given by one of the crew is Aid Another like any other (Core Rulebook, Aid Another; Starships of the Galaxy, crew actions): the
 * craft's enemies are told of it as "foeCheck" with the tags "aid-another" / "Aid Another", as helpAttack (rolls.mjs) tells of help with
 * an attack. The card keeps what it gave the craft (roll.crewAid), so that applyToCard takes it back when the check is made to fail.
 */
async function tellAid(vehicle, crew, made, gave) {
  const card = made?.message;
  if ( !card?.flags?.[ID]?.roll ) return;
  if ( card.canUserModify(game.user, "update") ) await card.update({ [`flags.${ID}.roll.crewAid`]: { vehicle: vehicle.uuid, ...gave } });
  const mine = craftToken(vehicle), T = await import("./triggers.mjs"), by = crew.actor ?? vehicle;
  for ( const t of mine?.parent?.tokens ?? [] ) if ( t.actor && (t !== mine) && !t.hidden && (t.disposition !== mine.disposition) ) for ( const who of T.listenersOf(t) ) T.tell(who, by, ["foeCheck"], { tags: ["aid-another", "Aid Another"], total: made.total ?? 0, dc: R().aid.dc, message: card.id });
}

export async function crewCheck(vehicle, crew, { skill = null, mod = null, extra = 0, dc = null, title, lines = [], computer = false, use = "", tags = [], role = "", against = [], quiet = false, aiding = false, wall = true, ask: always = false }) {
  if ( skill && crew.actor && !crew.trained(skill) ) tags = [...tags, "untrained"];
  let bonus = (mod ?? crew.skill(skill)) + extra;
  const said = [...lines], targets = skill ? [`skill.${skill}`, "skill.all"] : [], when = [...craftWhen(vehicle, { role }), ...measuredFacts(vehicle, crew.actor, role), ...(crew.actor && (role === "pilot") ? [`using:${vehicle.uuid}`] : []), ...(use ? [`use:${use}`] : [])];
  // A friendly ship's computer lends its Intelligence to Use Computer checks, as an equipment bonus.
  if ( (computer || (skill === "useComputer")) && vehicle.system.computerFriendly ) {
    const int = Math.max(0, vehicleView(vehicle, { solo: true }).int);
    if ( int ) { bonus += int; said.unshift(V("computerHelps", { bonus: signed(int) })); }
  }
  // What is fitted to the craft, what it is flying and what is on it.
  if ( targets.length ) {
    const totals = craftTotals(vehicle), more = craftRoll(vehicle, targets, { when, tags, against });
    const own = targets.reduce((sum, key) => sum + (totals[key] ?? 0), 0) + more.bonus;
    if ( own ) { bonus += own; said.push(`${V("part.craft")} ${signed(own)}`); }
    // Aid given by the rest of the crew is used up by the check it was given for.
    const aid = vehicle.flags?.[ID]?.aid?.[skill];
    if ( aid && !aiding ) { bonus += aid; said.push(`${V("part.aided")} ${signed(aid)}`); await vehicle.setFlag(ID, "aid", { [skill]: 0 }); }
  }
  // Flown next to a protrusion: every Pilot check is so much harder. (One with no number of its own is told of it: `harder` on what it gives back.)
  const juts = ((skill === "pilot") && !against.length) ? (globalThis.SAGA_groundAt?.(craftToken(vehicle), true) ?? []).filter(g => g.protrudes && (g.pilotDc > 0)).sort((a, b) => b.pilotDc - a.pilotDc)[0] : null, harder = juts?.pilotDc ?? 0;
  if ( harder ) { said.unshift(V("harderBeside", { n: harder, what: juts.name })); if ( dc !== null ) dc += harder; }
  const flavor = `${title} (${crew.name}, ${vehicle.name})`, actor = crew.actor;
  let message;
  if ( actor?.system?.modifiers ) {
    const craft = SAGA.craftKinds(vehicle), o = rollOptions(actor.system.modifiers.reminders, targets, "", { when, tags: tags.map(x => x.toLowerCase()), craft });
    const ask = !quiet && (always || o.bonuses.length || o.take10.length || o.take20.length || o.twice.some(x => !x.tied));
    message = await promptCheck(actor, { mod: bonus, flavor, targets, fast: !ask, use: { tags, when, craft, notice: false, free: true, named: title, opposed: against.length > 0, resolve: () => ({ dc: (dc === null) ? null : { value: dc }, notes: said }) } });
    if ( !message?.flags ) return null;
    // Flawless Pilot: whatever lets them roll a Pilot check again, the better result stands. (The talent says so itself now, with a line
    // of kind rerollKeeps; this is kept for a copy of it taken before that, which has the rule key alone.)
    const again = message.flags[ID]?.roll?.check;
    if ( again?.rerolls?.some(r => r.keep !== "better") && (skill === "pilot") && crew.has("flawlessPilot") ) await message.update({ [`flags.${ID}.roll.check.rerolls`]: again.rerolls.map(r => ({ ...r, keep: "better" })) });
  }
  else {
    // Nobody on record in that seat: the craft's own card, drawn as a character's is (card.mjs).
    const roll = await new foundry.dice.Roll("1d20 + @bonus", { bonus }).evaluate();
    message = await roll.toMessage({ speaker: speakerOf(vehicle), flavor: escape(flavor),
      flags: { [ID]: { roll: { actor: vehicle.uuid, item: null, name: flavor, total: roll.total, natural: roll.dice[0]?.results?.[0]?.result ?? 0, tags, targets: [], damageKinds: [], history: [], check: null,
        verdict: (dc === null) ? null : { kind: "dc", dc, line: 0 },
        card: { title: flavor, sub: vehicle.name, banner: "", crit: false, lines: [...((dc === null) ? [] : [""]), ...said], notes: [], remember: [], mod: bonus, dice: "1d20", attack: false, areaKind: "" } } } } });
  }
  const r = { message, total: message.rolls[0].total, natural: message.rolls[0].dice[0]?.results?.find(x => x.active)?.result ?? 0, pass: null, harder, craft: ((skill === "pilot") && wall) ? vehicle : null };
  return (dc === null) ? r : settle(crew, r, dc);
}

/**
 * A check against a number. While it falls short and the one who rolled has a Force Point or a reroll left, they are
 * asked whether to use it before anything comes of the failure.
 * @param {boolean} [o.strict]  It must beat the number, not only meet it (an opposed check)
 */
export async function settle(crew, r, need, { strict = false } = {}) {
  const beats = () => strict ? (r.total > need) : (r.total >= need), actor = crew.actor;
  while ( !beats() && actor?.isOwner && r.message?.flags?.[ID]?.roll ) {
    const roll = r.message.flags[ID].roll, was = JSON.stringify([roll.total, !!roll.forced, roll.check?.rerolled]);
    const rerolls = (roll.check && !roll.check.rerolled) ? (roll.check.rerolls ?? []).map((o, i) => ({ o, i })).filter(x => !isSpent(actor, x.o) && (!x.o.needsForce || roll.forced)) : [];
    const force = !roll.forced && ((actor.system.forcePoints?.value ?? 0) > 0);
    if ( !rerolls.length && !force ) break;
    const how = await foundry.applications.api.DialogV2.wait({ window: { title: roll.name, icon: "fa-solid fa-dice-d20" }, classes: ["saga", "saga-roll-window"], rejectClose: false,
      content: `<p>${escape(V("settle.ask", { name: actor.name, total: r.total, need }))}</p>`,
      buttons: [...rerolls.map(({ o, i }) => ({ action: `r${i}`, label: V("settle.reroll", { source: o.source }) })), ...(force ? [{ action: "force", label: V("settle.force", { n: actor.system.forcePoints.value }) }] : []), { action: "stand", label: V("settle.stand"), default: true }] });
    if ( !how || (how === "stand") ) break;
    if ( how === "force" ) await forceOnCard(r.message, actor); else await rerollCheck(r.message, actor, Number(how.slice(1)));
    const now = r.message.flags[ID].roll;
    r.total = now.total; r.natural = now.natural ?? r.natural;
    if ( JSON.stringify([now.total, !!now.forced, now.check?.rerolled]) === was ) break;
  }
  r.pass = beats();
  if ( r.craft && !r.pass ) await intoWall(r.craft, need - r.total);
  return r;
}

/** Who gives or takes aid, as the craft's flag "aid" keeps it: the character, or the seat nobody sits in. */
export function aiderOf(vehicle, crew, station, firing = false) {
  if ( crew?.actor ) return crew.actor.id;
  // (On a ship with more crew than stations, a seat nobody is named for stands for several people: one of them can help another.)
  const several = (vehicle.system.crew ?? 0) > (vehicle.system.stations?.length ?? 0);
  return several ? (firing ? "" : "crew") : `seat-${station?.id ?? ""}`;
}

/** What aid there is for an attack of one of the crew: all that others gave. Null: none. What each gave is in `from` (aid without it is anybody's). */
export function aidFor(aid, who) {
  if ( !aid?.attack ) return null;
  if ( !aid.from ) return aid;
  const others = Object.entries(aid.from).filter(([key]) => key !== who).map(([, x]) => x), attack = Math.min(aid.attack, others.reduce((n, x) => n + (x.value ?? 0), 0));
  return (attack > 0) ? { attack, dice: Math.min(aid.dice ?? 0, Math.max(0, ...others.map(x => x.dice ?? 0))) } : null;
}

/** That attack has been made: what is left is what the one who made it gave to others, and the aid for other checks. */
export async function useAid(vehicle, who) {
  const aid = vehicle.flags?.[ID]?.aid, own = aid?.from?.[who];
  if ( !aid?.attack ) return;
  const from = Object.fromEntries(Object.keys(aid.from ?? {}).filter(key => key !== who).map(key => [`-=${key}`, null]));
  return vehicle.update({ [`flags.${ID}.aid`]: { attack: Math.min(aid.attack, own?.value ?? 0), dice: own?.dice ?? 0, ...(aid.from ? { from } : {}) } });
}

/** Whether the other craft of a dogfight is out of it: at no hit points it holds nobody. */
const foeGone = uuid => { const foe = lookup(uuid); return isVehicle(foe) && (foe.system.hp.value <= 0); };

const AIDS = ["aidGunner", "aidAttack", "aidAttackSensors", "aidPilot", "aidComputer"];
/** Whether there is anybody aboard but the one who gives it whom this aid could help: someone else at a weapon, in the pilot's seat, at the ship's computer. */
function othersToAid(vehicle, crew, from, act, view) {
  if ( !crew.actor && (aiderOf(vehicle, crew, from) !== aiderOf(vehicle, crew, from, true)) ) return true;
  const other = st => !st || (crew.actor ? (lookup(st.actor) !== crew.actor) : (st.id !== from.id));
  if ( act === "aidPilot" ) return other(stationByRole(vehicle, "pilot"));
  if ( act === "aidComputer" ) return other(stationByRole(vehicle, "systemOperator"));
  const seats = vehicle.system.stations, guns = systemsOf(vehicle).filter(i => (i.system.category === "weapon") && !isRefit(i.system));
  const fires = seats.filter(st => guns.some(g => firesFrom(vehicle, g, st) || (weaponView(vehicle, g, view).station?.id === st.id)));
  return fires.some(other);
}

/** The creatures and vehicles the user is targeting. */
const targetTokens = () => [...(game.user?.targets ?? [])].filter(token => token.actor);
const targetToken = () => targetTokens()[0] ?? null;
const reflexOf = actor => actor?.system?.defenses?.reflex?.total ?? null;

/** Put a check's result on the tracker: the vehicle's own turn, or the pilot's, as the GM has set it. */
async function setInitiative(actor, total) {
  const mine = [game.combat, ...game.combats].filter(Boolean).map(combat => combat.combatants.find(c => c.actor === actor)).find(Boolean);
  if ( !mine?.isOwner ) return false;
  await mine.update({ initiative: total });
  return true;
}

/* -------------------------------------------- */
/*  What a station does                         */
/* -------------------------------------------- */

/**
 * Do one of a station's actions.
 * @param {Actor} vehicle
 * @param {string} stationId
 * @param {string} act        An id from SAGA.crewActions, "fire" with a weapon, or "maneuver" with one of the occupant's
 */
export async function crewAct(vehicle, stationId, act, { weapon = null, item = null } = {}) {
  if ( !isVehicle(vehicle) ) return;
  if ( !vehicle.isOwner ) return ui.notifications.warn(V("notYours", { name: vehicle.name }));
  const station = stationOf(vehicle, stationId);
  if ( !station ) return;
  if ( isTroops(vehicle) ) return unitAct(vehicle, station, act, { weapon });
  const s = vehicle.system, view = vehicleView(vehicle);
  const actor = lookup(station.actor);
  const crew = crewNumbers(vehicle, isVehicle(actor) ? null : actor);
  const state = changes => vehicle.update(Object.fromEntries(Object.entries(changes).map(([key, value]) => [`system.state.${key}`, value])));
  // (A droid in its socket works the craft by the pilot's leave.)
  if ( crew.actor && !(await socketLeave(vehicle, crew.actor, station.role, act)) ) return;
  if ( act === "fire" ) return fireWeapon(vehicle, vehicle.items.get(weapon), view, { from: station });
  if ( (act === "maneuver") && crew.actor && crew.actor.items.get(item)?.system.spent ) return regainManeuver(crew.actor, crew.actor.items.get(item));
  if ( act === "maneuver" ) return useManeuver(vehicle, crew, (crew.generic ? vehicle : crew.actor)?.items.get(item), station);
  const def = (SAGA.crewActions[station.role] ?? []).find(a => a.id === act);
  if ( !def ) return;
  // (Round 9, U) A craft that flies itself (a recall switched on) does nothing but move: a player is refused, the GM told. The bay action: fitted.mjs.
  if ( flyingItself(vehicle) && !SELF_FLOWN.includes(act) ) { ui.notifications.warn(V("refuse.fliesItself", { name: vehicle.name, system: flyingItself(vehicle).name })); if ( !game.user.isGM ) return; }
  if ( act === "bay" ) return bayAct(vehicle, crew);
  const label = V(`act.${act}`);
  const inFight = !!game.combat?.started;
  // What has to be true before the action is paid for.
  if ( ["evade", "closeScrape"].includes(act) ) return answerHit(vehicle, crew, act, station.role);
  if ( act === "boost" ) return boostChoice(vehicle, crew);
  const role = station.role, times = timesOf(vehicle, crew, def);
  if ( act === "surge" ) {
    if ( view.size.capital ) return ui.notifications.warn(V("refuse.tooLarge"));
    if ( !ruleReady(crew.actor, "vehicularSurge") ) return ui.notifications.warn(V("refuse.surgeUsed"));
    if ( s.hp.value >= (s.hp.max / 2) ) return ui.notifications.warn(V("refuse.surgeHealthy"));
  }
  if ( act === "rechargeShields" ) { const was = vehicle.flags?.[ID]?.noRecharge, c = fightOf(vehicle) ?? (game.combat?.started ? game.combat : null); if ( was && c && (was.combat === c.id) && ((c.round - was.round) <= 1) ) return ui.notifications.warn(V("refuse.surged")); }
  const broken = (act === "repairHit") ? toRepair(vehicle) : [];
  let mend = broken[0] ?? null;
  if ( broken.length > 1 ) mend = await foundry.applications.api.DialogV2.wait({ window: { title: label, icon: "fa-solid fa-screwdriver-wrench" }, classes: ["saga", "saga-roll-window"], rejectClose: false, content: "",
    buttons: broken.map((b, i) => ({ action: `b${i}`, label: `${b.label} (DC ${b.dc})`, callback: () => b })) });
  if ( (act === "repairHit") && !mend?.dc ) return;
  // Work on power or shields in a single swift action, once an encounter, at a harder check.
  let rushed = false;
  const expert = ["rechargeShields", "regulatePower"].includes(act) ? ruleItem(crew.actor, "quickSystems") : null;
  if ( expert?.system.limit && !expert.system.used && (times > 1) ) {
    const how = await foundry.applications.api.DialogV2.wait({ window: { title: label, icon: "fa-solid fa-bolt" }, classes: ["saga", "saga-roll-window"], rejectClose: false, content: "",
      buttons: [{ action: "steady", label: V("rush.steady", { times, dc: R().recharge.dc }), default: true }, { action: "rush", label: V("rush.rush", { dc: R().quickRecharge }) }] });
    if ( !how ) return;
    rushed = how === "rush";
  }
  if ( (act === "allOut") && inFight && !s.state.movedLast && !s.state.moved ) return ui.notifications.warn(V("refuse.allOut"));
  if ( (act === "fullStop") && !s.state.fullStop && (s.state.moved || s.state.allOutLast) ) return ui.notifications.warn(V(s.state.allOutLast ? "refuse.stopAfterAllOut" : "refuse.stopAfterMove"));
  if ( (act === "increaseSpeed") && !crew.trained("pilot") ) return ui.notifications.warn(V("refuse.untrainedPilot"));
  if ( ["shields", "rechargeShields"].includes(act) && !view.shieldInfo ) return ui.notifications.warn(V("refuse.noShields"));
  if ( (act === "astrogate") && !view.hyperdrive ) return ui.notifications.warn(V("refuse.noHyperdrive"));
  // Whom a feint is for; a dogfight starts with a craft alongside; and aid is for somebody else.
  const feinted = (act === "feint") ? feintedAt(vehicle) : null;
  if ( (act === "feint") && !feinted ) return ui.notifications.warn(V("refuse.feintTarget"));
  if ( (act === "dogfight") && !s.state.dogfight && !mayDogfight(vehicle, targetTokens().find(t => t.actor !== vehicle)?.document) ) return;
  if ( AIDS.includes(act) && !othersToAid(vehicle, crew, station, act, view) ) { ui.notifications.warn(V("refuse.nobodyToAid", { name: crew.name })); if ( !game.user.isGM ) return; }
  if ( ["move", "allOut", "attackRun", "ram"].includes(act) ) {
    if ( view.disabled || !s.state.powered ) return ui.notifications.warn(V(view.disabled ? "blocked.disabled" : "blocked.unpowered"));
    if ( s.state.dogfight && (act !== "ram") && !(foeGone(s.state.dogfightWith)) ) { ui.notifications.warn(V("blocked.dogfightMove", { name: vehicle.name })); if ( !game.user.isGM ) return; }
    if ( view.held ) return ui.notifications.warn(V("blocked.held", { name: view.holder.name }));
    if ( s.firingMode && vehicle.flags?.[ID]?.modeWork ) return ui.notifications.warn(V("blocked.changing"));
    if ( s.firingMode && s.state.firing ) return ui.notifications.warn(V("blocked.firing"));
    // (An unreliable craft's engines out; something that has snared it: a Pilot check before it moves.)
    if ( ["allOut", "attackRun"].includes(act) && noSprint(vehicle) ) return ui.notifications.warn(V("refuse.noSprint"));
    if ( !(await breakSnare(vehicle, crew, view)) ) return;
  }
  if ( (act === "rechargeShields") && noRestore(vehicle) ) return ui.notifications.warn(V("refuse.noRestore"));
  // Switching one of these off again costs nothing.
  const undo = { fullStop: s.state.fullStop, flyDefensively: !!s.state.defensive, attackRun: s.state.attackRun, allOut: s.state.allOut }[act];
  if ( !undo && crew.actor && ["standard", "move", "swift", "fullRound"].includes(def.kind)
    && !(await takeAction(crew.actor, def.kind, { times: rushed ? 1 : times, what: `${label} (${vehicle.name})`, deed: (def.kind === "standard") ? "" : `vehicle:${act}` })) ) return;
  // In a fighter group set to help its checks, every other craft adds to dogfights and to sensors.
  const together = (s.group?.benefit === "checks") ? view.group.length * R().group.bonus : 0;
  if ( rushed ) await spendItemUse(expert);
  // Aid for another of the crew stays on the craft until the roll it is for.
  const aidBonus = crew.has("adeptAssistant") ? R().aidAdept : R().aid.bonus;
  // (One of the crew who is a character gives what they give anywhere: the +2 and all that is theirs to add to it, on an attack or with that skill.)
  const aidOf = (tag, bare) => { if ( !crew.actor ) return bare; const given = aidGiven(crew.actor, [tag]); return R().aid.bonus + given.plain + Object.values(given.typed).reduce((a, b) => a + b, 0); };
  const giveAid = async (key, value, what, more = {}, made = null) => { const had = vehicle.flags?.[ID]?.aid ?? {}, by = aiderOf(vehicle, crew, station);
    // (Who gave what is kept beside it: nobody's aid is for their own attack.)
    await vehicle.setFlag(ID, "aid", { [key]: (had[key] ?? 0) + value, ...more, ...((key === "attack") ? { from: { [by]: { value: (had.from?.[by]?.value ?? 0) + value, dice: Math.max(had.from?.[by]?.dice ?? 0, more.dice ?? 0) } } } : {}) });
    await tellAid(vehicle, crew, made, { key, value, dice: more.dice ?? 0, ...((key === "attack") ? { by } : {}) }); return say(vehicle, V("did.aided", { bonus: signed(value), what: V(`aidWhat.${what}`) })); };
  // Plotting a jump and reading sensors: some pilots do it by feel for the craft, or by the Force.
  const piloting = crew.actor && (occupantOf(vehicle, "pilot") === crew.actor);
  const byHand = ["useComputer", ...((piloting && crew.has("hyperspacePilot")) ? ["pilot"] : []), ...((piloting && crew.has("hyperspaceForce")) ? ["useTheForce"] : [])].reduce((best, key) => (crew.skill(key) > crew.skill(best)) ? key : best);

  // Sensors aimed at a craft, and hiding from them: module/scan.mjs. (With no craft targeted, the plain checks below.)
  if ( ["useSensors", "searchShip", "identifyShip", "starshipStealth"].includes(act) ) { const done = await (await import("./scan.mjs")).sensorAct(vehicle, crew, act, { role, skill: byHand, together, label }); if ( done !== undefined ) return done; }

  switch ( act ) {
    case "initiative": {
      const r = await crewCheck(vehicle, crew, { mod: crew.initiative, title: V("act.initiative") });
      const one = !!SAGA.options?.vehicleInitiative;
      if ( !(await setInitiative(one ? vehicle : (crew.actor ?? vehicle), r.total)) && inFight ) ui.notifications.info(V("notInFight", { name: one ? vehicle.name : crew.name }));
      return;
    }
    case "pilotCheck": return crewCheck(vehicle, crew, { skill: "pilot", role, extra: crew.handling, title: game.i18n.localize("SAGA.Skill.pilot") });
    case "move": await state({ moved: true, fullStop: false }); return say(vehicle, V("did.move", { name: vehicle.name, speed: squaresText(view.speed) }));
    case "allOut":
      if ( s.state.allOut ) return state({ allOut: false });
      await state({ allOut: true, moved: true, fullStop: false });
      return say(vehicle, V("did.allOut", { name: vehicle.name, speed: squaresText(view.speed * allOutTimes(vehicle, crew.has("fullThrottle") ? R().fullThrottle : R().allOutSpeed)) }));
    case "fullStop":
      await state({ fullStop: !s.state.fullStop });
      return say(vehicle, V(s.state.fullStop ? "did.underWay" : "did.fullStop", { name: vehicle.name }));
    // Set up to fire, it stays where it is; under way again, its weapons are silent.
    // What the change costs is the craft's own field: none, and the key costs nothing. Until the last of several is paid it is in neither mode.
    case "firingMode": {
      const cost = modeCost(s), work = vehicle.flags?.[ID]?.modeWork ?? null, step = modeStep(cost, work?.n ?? 0), fight = fightOf(vehicle) ?? (inFight ? game.combat : null);
      if ( step.pay ) {
        const what = `${label} (${vehicle.name})`;
        if ( crew.actor ) { if ( !(await needAction(crew.actor, step.pay.kind, { times: step.pay.times, what, deed: `vehicle:${act}` })) ) return; }
        // (A seat nobody sits in has no actions to count: one turn's work in a round.)
        else if ( modeWorked(work, fight) ) { ui.notifications.warn(V("refuse.modeWorked", { name: vehicle.name })); if ( !game.user.isGM ) return; }
      }
      if ( !step.changed ) {
        await vehicle.setFlag(ID, "modeWork", { n: step.n, fight: fight?.id ?? "", round: fight?.round ?? 0 });
        return say(vehicle, V(s.state.firing ? "did.modeWorkOff" : "did.modeWorkOn", { name: vehicle.name, n: step.n, of: cost.times, action: game.i18n.localize(`SAGA.Action.${cost.kind}`) }));
      }
      await vehicle.update({ "system.state.firing": !s.state.firing, [`flags.${ID}.-=modeWork`]: null });
      return say(vehicle, V(s.state.firing ? "did.underWayMode" : "did.firingMode", { name: vehicle.name }));
    }
    case "power":
      await state({ powered: !s.state.powered });
      return say(vehicle, V(s.state.powered ? "did.poweredDown" : "did.poweredUp", { name: vehicle.name }));
    case "increaseSpeed": {
      const rule = R().increaseSpeed;
      const r = await crewCheck(vehicle, crew, { skill: "pilot", role, extra: crew.handling, dc: rule.dc, title: label, use: "pilot-increase-vehicle-speed", tags: ["Increase speed"], wall: false });
      if ( !r ) return;
      if ( r.pass ) { const more = 1 + Math.floor((r.total - rule.dc) / rule.every); await state({ speedBoost: more }); return say(vehicle, V("did.faster", { name: vehicle.name, more })); }
      await vehicle.update({ "system.condition": Math.min(BOTTOM(), s.condition + 1) });
      await say(vehicle, V("did.strained", { name: vehicle.name }));
      // (Strained first, then into the wall it flies beside: what answers the crash gives back what the crash did, and no more.)
      return intoWall(vehicle, rule.dc + (r.harder ?? 0) - r.total);
    }
    case "attackRun":
      if ( s.state.attackRun ) return state({ attackRun: false, shotDue: "" });
      // (The attack at the end of the approach is part of it.)
      await state({ attackRun: true, moved: true, fullStop: false, shotDue: "free" });
      return say(vehicle, V(crew.has("attackRunAnyLine") ? "did.attackRunFree" : "did.attackRun", { name: vehicle.name, speed: squaresText(view.speed), attack: signed(R().attackRun.attack), reflex: R().attackRun.reflex }));
    case "flyDefensively": {
      if ( s.state.defensive ) return state({ defensive: "" });
      const trained = crew.trained("pilot"), plain = R().defensive, best = R().masterDefensive;
      const rule = crew.has("masterDefender") ? Object.fromEntries(Object.keys(plain).map(key => [key, { ...plain[key], reflex: Math.max(plain[key].reflex, best[key].reflex), trained: Math.max(plain[key].trained, best[key].reflex), gunners: best[key].gunners }])) : plain;
      const how = await foundry.applications.api.DialogV2.wait({ window: { title: label, icon: "fa-solid fa-shield-halved" }, classes: ["saga", "saga-roll-window"], rejectClose: false,
        content: `<p>${escape(V("defensiveAsk"))}</p>`,
        buttons: ["attacks", "noAttacks"].map(key => ({ action: key, label: V(`defensive.${key}`, { reflex: signed(trained ? rule[key].trained : rule[key].reflex), gunners: rule[key].gunners }) })) });
      if ( !rule[how] ) return;
      await state({ defensive: how });
      return say(vehicle, V("did.defensive", { name: vehicle.name, reflex: signed(trained ? rule[how].trained : rule[how].reflex), gunners: rule[how].gunners }));
    }
    case "dogfight":
    case "disengage": return dogfight(vehicle, crew, act, { together });
    case "feint": {
      const extra = view.size.feint + view.dex + (crew.trained("pilot") ? 0 : R().feintUntrained);
      return feint(vehicle, crew, feinted, { role, extra, title: label });
    }
    case "ram": return ram(vehicle, crew, view, state);
    case "avoidCollision": {
      if ( s.state.allOut ) return ui.notifications.warn(V("refuse.avoidAllOut"));
      // Its own maneuver brought the collision about, this very turn.
      const bound = vehicle.flags?.[ID]?.noAvoid, fight = game.combat?.started ? game.combat : null;
      if ( bound && fight && (bound.combat === fight.id) && (bound.round === fight.round) && (bound.turn === fight.turn) ) { ui.notifications.warn(V("collisionNoAvoid", { name: vehicle.name })); if ( !game.user.isGM ) return; }
      const r = await crewCheck(vehicle, crew, { skill: "pilot", role, extra: crew.handling, dc: R().avoidCollision, title: label, tags: ["Avoid collision"] });
      if ( !r ) return;
      return say(vehicle, V(r.pass ? (view.starship ? "did.avoidedNone" : "did.avoidedHalf") : "did.notAvoided", { name: vehicle.name }));
    }
    case "surge": {
      const more = Math.floor(s.hp.max / R().surge);
      await spendItemUse(ruleItem(crew.actor, "vehicularSurge"));
      await vehicle.update({ "system.hp.temp": Math.max(s.hp.temp ?? 0, more) });
      return say(vehicle, V("did.surged", { name: vehicle.name, more }));
    }
    case "repairHit": {
      // (A living craft is healed.)
      const { hasRule } = await import("./templates.mjs"), r = await crewCheck(vehicle, crew, { skill: hasRule(vehicle, "livingCraft") ? "treatInjury" : "mechanics", role, dc: mend.dc, use: "mechanics-repair", title: `${label}: ${mend.label}` });
      if ( !r?.pass ) return;
      if ( mend.effect ) await vehicle.deleteEmbeddedDocuments("ActiveEffect", [mend.effect]); else await vehicle.items.get(mend.item)?.unsetFlag(ID, "out");
      return say(vehicle, V("did.repaired", { name: vehicle.name, what: mend.label }));
    }
    case "aidPilot": {
      const r = await crewCheck(vehicle, crew, { skill: "pilot", role, dc: R().aid.dc, title: label, aiding: true });
      return r?.pass ? giveAid("pilot", aidOf("pilot", aidBonus), "pilot", {}, r) : null;
    }
    case "aidGunner": {
      const mine = vehicleAttack({ bab: crew.bab, int: view.int, misc: crew.misc, condition: crew.condition, state: s.state });
      const r = await crewCheck(vehicle, crew, { mod: mine.total, role, dc: R().aid.dc, title: label });
      // (Concentrate All Fire: the attack aided deals a die more.)
      return r?.pass ? giveAid("attack", aidOf("attack", R().aid.bonus), "attack", crew.has("concentrateFire") ? { dice: 1 } : {}, r) : null;
    }
    case "aidAttack":
    case "aidAttackSensors":
    case "aidComputer": {
      const skill = (act === "aidAttack") ? "knowledgeTactics" : "useComputer";
      const r = await crewCheck(vehicle, crew, { skill, role, dc: R().aid.dc, title: `${label}: ${game.i18n.localize(`SAGA.Skill.${skill}`)}`, aiding: true });
      if ( !r?.pass ) return null;
      return (act === "aidComputer") ? giveAid("useComputer", aidOf("usecomputer", aidBonus), "computer", {}, r) : giveAid("attack", aidOf("attack", R().aid.bonus), "attack", crew.has("concentrateFire") ? { dice: 1 } : {}, r);
    }
    case "shields": {
      const gen = vehicle.items.get(view.shieldInfo.item), up = !view.shieldInfo.up;
      // Raised for the first time, a shield is at its full rating.
      await gen.update({ "system.active": up, ...((up && !gen.system.shieldCurrent) ? { "system.shieldCurrent": gen.system.shieldRating } : {}) });
      return say(vehicle, V(up ? "did.shieldsUp" : "did.shieldsDown", { name: vehicle.name }));
    }
    case "rechargeShields": {
      const rule = R().recharge, gen = vehicle.items.get(view.shieldInfo.item);
      const r = await crewCheck(vehicle, crew, { skill: "mechanics", role, dc: rushed ? R().quickRecharge : rule.dc, title: label });
      if ( !r?.pass ) return;
      const now = Math.min(view.shieldInfo.max, gen.system.shieldCurrent + rule.amount + Math.max(0, ...systemsOf(vehicle).filter(i => !isOut(i)).map(i => i.system.rechargeMore ?? 0)));
      await gen.update({ "system.shieldCurrent": now });
      return say(vehicle, V("did.recharged", { name: vehicle.name, rating: now }));
    }
    case "regulatePower": {
      // (Some never fail at it.)
      const r = crew.has("surePower") ? { pass: true } : await crewCheck(vehicle, crew, { skill: "mechanics", role, dc: rushed ? R().quickRecharge : R().regulate.dc, title: label });
      if ( !r?.pass || (s.condition <= 0) ) return;
      if ( s.conditionPersistent ) return say(vehicle, V("did.persistent", { name: vehicle.name }));
      await vehicle.update({ "system.condition": s.condition - 1 });
      return say(vehicle, V("did.regulated", { name: vehicle.name }));
    }
    case "useSensors": return crewCheck(vehicle, crew, { skill: byHand, role, extra: together, title: label, lines: [V("note.sensors")] });
    case "searchShip": return crewCheck(vehicle, crew, { skill: "useComputer", title: label, lines: [V("note.search")] });
    // (What jams the craft counts by itself: a com jammer near enough makes the check harder, a jammed operator's penalty is tied to this use.)
    case "communications": { const c = R().comms, jam = comJammer(vehicle); return crewCheck(vehicle, crew, { skill: "useComputer", role, dc: jam ? c.jammedDc : c.dc, title: label, use: c.use, tags: ["Use communications"], lines: [jam ? V("note.comJammed", { name: jam.name, dc: c.jammedDc }) : V("note.communications")] }); }
    // A ship entering or leaving hyperspace in the same system: found by its burst of radiation (a reaction), and its likeliest destination read from what lingers (a full round; harder by the hour).
    case "detectJump": { const u = SAGA.jumpTrace; const r = await crewCheck(vehicle, crew, { skill: "useComputer", role, dc: u.dc, title: label, use: u.detect }); return r ? say(vehicle, V(r.pass ? "did.jumpSeen" : "did.jumpMissed", { name: vehicle.name })) : null; }
    case "trackJump": {
      const u = SAGA.jumpTrace, hours = await foundry.applications.api.DialogV2.prompt({ window: { title: label, icon: "fa-solid fa-location-crosshairs" }, classes: ["saga", "saga-roll-window"], position: { width: 360 }, rejectClose: false,
        content: `<div class="form-group"><label>${escape(V("jumpHours"))}</label><div class="form-fields"><input type="number" name="h" value="0" min="0" step="1" autofocus></div></div>`, ok: { label: V("jumpRoll"), callback: (ev, button) => Math.max(0, Math.floor(Number(button.form.elements.h.value) || 0)) } });
      if ( (hours === null) || (hours === undefined) ) return null;
      const dc = jumpTraceDc(hours), r = await crewCheck(vehicle, crew, { skill: "useComputer", role, dc, title: label, use: u.track });
      return r ? say(vehicle, V(r.pass ? "did.jumpTracked" : "did.jumpLost", { name: vehicle.name })) : null;
    }
    case "intercept": return crewCheck(vehicle, crew, { skill: "useComputer", dc: 20, title: label, lines: [V("note.intercept")] });
    case "astrogate": return astrogate(vehicle, crew, view, byHand);
  }
}

/** What a feint throws off is a craft or creature that can be caught flat-footed: a target with an Initiative modifier. */
const feintedAt = vehicle => { const t = targetTokens().find(x => x.actor !== vehicle && (isVehicle(x.actor) || x.actor.system.skills?.initiative)); return t?.actor ?? null; };

/**
 * A feint from the pilot's seat: the Deception check is the DC of the other's Initiative check. Beaten, it is flat-footed against the first
 * attack the pilot makes on it (flag "flatFootedTo", as any feint leaves it; the craft's gunners have nothing of it).
 */
async function feint(vehicle, crew, other, { role, extra, title }) {
  const slow = !isVehicle(other) && ((other.system.abilities?.int?.value ?? 10) < R().feintDull.below) ? R().feintDull.penalty : 0;
  const mine = await crewCheck(vehicle, crew, { skill: "deception", role, extra: extra + slow, title: `${title}: ${other.name}`, against: [other.uuid], lines: slow ? [V("part.feintDull", { n: slow })] : [] });
  if ( !mine ) return null;
  const said = V("feintOpposed"), pilot = isVehicle(other) ? occupantOf(other, "pilot") : null, them = isVehicle(other) ? crewNumbers(other, pilot) : null;
  let theirs;
  if ( them ) theirs = await crewCheck(other, them, { mod: them.initiative, title: said, against: [vehicle.uuid], quiet: true });
  else { const m = await promptCheck(other, { mod: other.system.skills.initiative.total, flavor: `${said} (${other.name})`, targets: ["skill.initiative", "skill.all"], fast: true, use: { tags: ["initiative-avoid-feint"], when: ["use:initiative-avoid-feint"], free: true, notice: false, named: said, opposed: true } }); theirs = m?.rolls ? { total: m.rolls[0].total } : null; }
  if ( !theirs ) return null;
  const won = (await settle(crew, mine, theirs.total, { strict: true })).pass;
  if ( won ) await putOn(other, await craftEffect({ name: `${title}: ${vehicle.name}`, text: V("feinted", { name: crew.name }), lasts: "turnEnd", from: vehicle, more: { flatFootedTo: (crew.actor ?? vehicle).uuid, endsOn: "attack", applies: "target" } }));
  await say(vehicle, V(won ? "did.feinted" : "did.notFeinted", { name: other.name, by: crew.name }));
  return won;
}

/** Ram whatever is targeted: a Pilot check against its Reflex Defense, then the collision. */
async function ram(vehicle, crew, view, state) {
  const target = targetToken();
  const defense = reflexOf(target?.actor);
  // (What it rams is not flown into besides: craftrules.mjs.)
  if ( target ) await vehicle.setFlag(ID, "rams", target.actor.uuid);
  const r = await crewCheck(vehicle, crew, { skill: "pilot", role: "pilot", extra: crew.handling + R().ram, dc: defense, title: V("act.ram") + (target ? `: ${target.name}` : ""), tags: ["Ram"] });
  if ( !r ) return;
  await state({ moved: true, fullStop: false });
  return collide(vehicle, crew, target?.document ?? null, { hit: (r.pass === null) ? true : r.pass, view, rams: true });
}

/** A craft runs into another: what both take, on a card. `hit`: false for half of it. */
export async function collide(vehicle, crew, target, { hit = true, view = vehicleView(vehicle), lines = [], rams = false } = {}) {
  const s = vehicle.system, usual = collisionDamage(s.size, view.str, { allOut: s.state.allOut || s.state.allOutLast });
  // (A craft with a ramming figure of its own deals that when it rams and strikes: system.ramDamage.)
  const own0 = (rams && hit) ? await ramOwn(vehicle, target, usual.times) : null, c = own0 ?? usual;
  if ( own0 ) lines = [...lines, ...own0.lines];
  // (Round 9, U) A keel made for ramming: more for each die of a ram's damage, half of any collision's for the craft itself, and a ram that moves
  // its target down the condition track locks the two together (the card's flag "keelLock": fitted.mjs follows the target).
  const keels = systemsOf(vehicle).filter(i => !isOut(i)), keelMore = rams ? keelBonus(c.dice, Math.max(0, ...keels.map(i => i.system.ramPerDie ?? 0))) : 0, keelHalf = keels.some(i => i.system.collisionHalf), keelLocks = rams && isVehicle(target?.actor) && keels.some(i => i.system.ramLocks);
  c.bonus = (c.bonus ?? 0) + keelMore;
  const roll = await new foundry.dice.Roll(`(${c.dice} + @bonus) * @times`, c).evaluate();
  const dealt = Math.max(1, hit ? roll.total : Math.floor(roll.total / 2));
  // Clip: the craft takes what one two sizes smaller would deal. Intentional Crash: half, and what it struck goes nowhere for a round.
  let own = dealt;
  if ( crew.has("clip") ) {
    const sizes = Object.keys(SAGA.vehicleSizes), less = collisionDamage(sizes[Math.max(0, sizes.indexOf(s.size) - 2)], view.str, { allOut: c.times > 1 });
    const mine = await new foundry.dice.Roll(`(${less.dice} + @bonus) * @times`, less).evaluate();
    own = Math.min(dealt, Math.max(1, hit ? mine.total : Math.floor(mine.total / 2)));
  }
  if ( crew.has("intentionalCrash") ) {
    own = Math.floor(own / 2);
    if ( isVehicle(target?.actor) && (sizeRank(target.actor.system.size) <= sizeRank(s.size)) ) await putOn(target.actor, await craftEffect({ name: ruleItem(crew.actor, "intentionalCrash").name, text: V("rammed"), from: vehicle, more: { engines: "out" } }));
  }
  if ( keelHalf ) own = Math.floor(own / 2);
  if ( keelMore ) lines = [...lines, V("keelMore", { n: keelMore })];
  if ( keelLocks ) lines = [...lines, V("keelLocks", { name: target.name })];
  const aboardTakes = Math.max(0, own - view.threshold);
  return roll.toMessage({ speaker: speakerOf(vehicle),
    flavor: `${escape(V("collision", { name: vehicle.name }))}
      <p class="saga-banner">${escape(V(hit ? "collisionFull" : rams ? "collisionHalf" : "collisionAvoided", { dealt }))}</p>
      ${notes([V("collisionBoth"), s.cover === "none" ? V("collisionAboardAll", { dealt: own }) : V("collisionAboard", { amount: aboardTakes, threshold: view.threshold }), ...(c.times > 1 ? [V("collisionDoubled")] : []), ...lines])}
      <div class="saga-card-buttons">
        ${target ? `<button type="button" data-saga-apply-damage="full" data-who="targets">${escape(game.i18n.format("SAGA.Damage.applyTargets", { names: target.name }))}</button>` : ""}
        <button type="button" data-saga-apply-damage="full" data-who="selected">${escape(game.i18n.localize("SAGA.Damage.applySelected"))}</button>
        <button type="button" data-saga-vehicle-self="${own}">${escape(V("applySelf", { name: vehicle.name }))}${(own !== dealt) ? ` (${own})` : ""}</button>
      </div>`,
    flags: { [ID]: { damage: { total: dealt, ignoreDR: false, kind: "", types: ["bludgeoning"], area: [], actor: vehicle.uuid, when: [],
      targets: target ? [{ scene: target.parent.id, token: target.id }] : [] }, vehicleSelf: vehicle.uuid, ...(keelLocks ? { keelLock: { holder: vehicle.uuid, target: target.actor.uuid } } : {}) } } });
}

/** Plot a jump through hyperspace: the same way as from the star chart (galaxy.mjs), so the two never differ. */
async function astrogate(vehicle, crew, view, skill = "useComputer") {
  return (await import("./galaxy.mjs")).astrogate(vehicle, crew, view, { skill });
}

/** A space travel hazard for a ship a bad course disabled: its severity, then the mishap, from the Tables compendium. On a 20, two more. */
export async function spaceHazard(depth = 0) {
  const pack = game.packs.get(`${ID}.tables`), docs = pack ? await pack.getDocuments() : [];
  const byName = name => docs.find(t => t.name === name);
  const severity = byName("Space Travel Hazards");
  if ( !severity ) return;
  const drawn = await severity.draw({ displayChat: true });
  const total = drawn.roll?.total ?? 0;
  if ( (total >= 20) && (depth < 3) ) { await spaceHazard(depth + 1); return spaceHazard(depth + 1); }
  const which = (total <= 8) ? "Minor" : (total <= 14) ? "Moderate" : "Major";
  return byName(`Space Travel Hazards (${which})`)?.draw({ displayChat: true });
}

/**
 * A disabled flyer starts to fall. With its height on the map (its token's elevation), it drops so far this round and
 * so far each round after, and hits the ground once there is no height left. With none, it hits at once.
 */
async function startFall(vehicle) {
  const token = craftToken(vehicle), rule = R().falling, per = token?.parent?.grid.distance || 1;
  const up = token ? Math.floor((token._source.elevation ?? 0) / per) : 0;
  if ( !token || (up <= rule.first) || !game.combat?.started ) { if ( token && up ) await token.update({ elevation: 0 }); return fall(vehicle); }
  await token.update({ elevation: (up - rule.first) * per });
  await vehicle.setFlag(ID, "falling", { round: game.combat.round });
  return say(vehicle, V("falling.drops", { name: vehicle.name, n: squaresText(rule.first), left: squaresText(up - rule.first) }));
}

/** Each new round, a falling craft drops further; reaching the ground, it hits. Run by the GM. */
async function keepFalling(combat) {
  const rule = R().falling;
  for ( const c of combat.combatants ) {
    const vehicle = c.actor, f = vehicle?.flags?.[ID]?.falling;
    if ( !f || (f.round >= combat.round) ) continue;
    const token = craftToken(vehicle), per = token?.parent?.grid.distance || 1, up = token ? Math.floor((token._source.elevation ?? 0) / per) : 0;
    if ( up > rule.then ) { await token.update({ elevation: (up - rule.then) * per }); await vehicle.setFlag(ID, "falling", { round: combat.round }); await say(vehicle, V("falling.drops", { name: vehicle.name, n: squaresText(rule.then), left: squaresText(up - rule.then) })); continue; }
    if ( token ) await token.update({ elevation: 0 });
    await vehicle.unsetFlag(ID, "falling");
    await fall(vehicle);
  }
}

/** A disabled flyer falls: an attack against its Fortitude Defense, and the damage of a long fall. */
async function fall(vehicle) {
  const rule = R().falling, fort = vehicle.system.defenses.fortitude.total;
  const attack = await new foundry.dice.Roll("1d20 + @bonus", { bonus: rule.attack }).evaluate();
  const hit = attack.total >= fort;
  const roll = await new foundry.dice.Roll(rule.dice).evaluate();
  const dealt = hit ? roll.total : Math.floor(roll.total / 2);
  return roll.toMessage({ speaker: speakerOf(vehicle),
    flavor: `${escape(V("falling.card", { name: vehicle.name }))}
      ${notes([V("falling.attack", { total: attack.total, fortitude: fort }), V(hit ? "falling.full" : "falling.half", { dealt }), V("falling.more", { first: rule.first, then: rule.then })])}
      <div class="saga-card-buttons"><button type="button" data-saga-vehicle-self="${dealt}">${escape(V("applySelf", { name: vehicle.name }))}</button></div>`,
    flags: { [ID]: { vehicleSelf: vehicle.uuid } } });
}

/* -------------------------------------------- */
/*  Hooks                                       */
/* -------------------------------------------- */

/** The squares along a side of a craft's fighting space, at the scale it is flown at. */
export const sideOf = s => ((s.scale === "starship") && (s.space?.starship > 0)) ? s.space.starship : (s.space?.character ?? 1);

/** Its token, and those of it that stand on maps, take the fighting space of the scale it is flown at. */
async function fitTokens(vehicle) {
  const side = sideOf(vehicle.system), size = { width: side, height: side };
  if ( vehicle.token ) return vehicle.token.update(size, { sagaPushed: true, animate: false });
  if ( (vehicle.prototypeToken.width !== side) || (vehicle.prototypeToken.height !== side) ) await vehicle.update({ prototypeToken: size });
  for ( const t of vehicle.getDependentTokens() ) if ( t.isOwner && ((t.width !== side) || (t.height !== side)) ) await t.update(size, { sagaPushed: true, animate: false });
}

/** A vehicle brought to 0 hit points: it stops. Destroyed, those aboard take half of what went over its threshold. */
async function onVehicleDown(vehicle, result) {
  await vehicle.update({ "system.state.fullStop": true, "system.state.allOut": false, "system.state.attackRun": false, "system.state.defensive": "" });
  // Something that flies may have been in the air.
  if ( SAGA.craftIs(vehicle, "flies") ) {
    await Msg().create({ speaker: speakerOf(vehicle), content: `<p>${escape(V("falling.offer", { name: vehicle.name, first: R().falling.first, then: R().falling.then }))}</p>
      <div class="saga-card-buttons"><button type="button" data-saga-vehicle-fall="1">${escape(V("falling.button"))}</button></div>`, flags: { [ID]: { vehicleFall: vehicle.uuid } } });
  }
  if ( result.outcome !== "dead" ) return;
  // Destroyed, not only disabled: said on its token and its sheet.
  if ( !vehicle.statuses.has("dead") ) await vehicle.toggleStatusEffect("dead", { active: true, overlay: true });
  const over = Math.floor(Math.max(0, result.taken - (result.threshold ?? vehicle.system.threshold.total)) / 2);
  const crew = occupantsOf(vehicle);
  if ( !over || !crew.length ) return;
  return Msg().create({ speaker: speakerOf(vehicle),
    content: `<p>${escape(V("destroyed", { name: vehicle.name, amount: over, names: crew.map(a => a.name).join(", ") }))}</p>
      <div class="saga-card-buttons"><button type="button" data-saga-vehicle-crew="${over}">${escape(V("applyCrew", { amount: over }))}</button></div>`,
    flags: { [ID]: { vehicleCrew: vehicle.uuid } } });
}

/** Called once, at init. */
export function registerVehicle({ applyDamageTo }) {
  // Set-up, in the game settings: craft and droids already in the world are given what their compendium entries have since gained (maker, unused emplacement points, escape pods).
  // The maneuvers system is the GM's to allow; a generic crew's maneuvers are an optional rule of the book's; a free feat for every hero is this table's own rule.
  for ( const [key, on] of [["starshipManeuvers", true], ["genericManeuvers", false], ["freeStarshipTactics", false]] ) {
    game.settings.register(ID, key, { name: `SAGA.Settings.${key}.name`, hint: `SAGA.Settings.${key}.hint`, scope: "world", config: true, type: Boolean, default: on, requiresReload: true, onChange: value => { SAGA.options[key] = !!value; } });
  }
  Hooks.once("setup", () => { for ( const key of ["starshipManeuvers", "genericManeuvers", "freeStarshipTactics"] ) SAGA.options[key] = !!game.settings.get(ID, key); });
  game.settings.registerMenu(ID, "craftFacts", { name: "SAGA.Yard.facts.title", label: "SAGA.Yard.facts.open", hint: "SAGA.Yard.facts.hint", icon: "fa-solid fa-industry", restricted: true,
    type: class extends foundry.applications.api.ApplicationV2 { async render() { (await import("./yard.mjs")).bringUpWorld(); return this; } } });
  Hooks.on("updateCombat", (combat, changed) => { if ( game.users.activeGM?.isSelf && ("round" in changed) ) keepFalling(combat); });
  Hooks.on("preUpdateActor", (actor, changes, options) => { if ( isVehicle(actor) && ("condition" in (changes.system ?? {})) ) options.sagaWasCondition = actor.system.condition; });
  Hooks.on("updateActor", async (actor, changed, options) => {
    if ( !game.users.activeGM?.isSelf || !isVehicle(actor) || !("condition" in (changed.system ?? {})) ) return;
    const { hasRule } = await import("./templates.mjs");
    if ( !hasRule(actor, "junker") ) return;
    const was = options.sagaWasCondition ?? 0, now = actor.system.condition, failed = actor.getFlag(ID, "junkerOut") ?? [];
    if ( now > was ) for ( let i = was; i < now; i++ ) {
      const r = (await new foundry.dice.Roll("1d100").evaluate()).total, kind = (r <= 30) ? "hyperdrive" : (r <= 60) ? "engines" : (r <= 85) ? "weapon" : (r <= 95) ? "computer" : "shields";
      const all = actor.itemTypes.vehicleSystem.filter(s => !s.flags?.[ID]?.out);
      const pick = { hyperdrive: all.filter(s => s.system.hyperdriveClass > 0), engines: all.filter(s => s.system.driveSpeed > 0), weapon: all.filter(s => s.system.damage), computer: [], shields: all.filter(s => s.system.shieldRating > 0) }[kind];
      const sys = pick.length ? pick[Math.floor(Math.random() * pick.length)] : null;
      if ( sys ) { await sys.setFlag(ID, "out", { until: "junker" }); failed.push(sys.id); }
      // (Engines with no system of their own: a square of starship speed less. A computer core: said.)
      const slows = !sys && (kind === "engines") && (actor._source.system.speed?.starship > 0), dims = !sys && (kind === "computer");
      if ( slows ) { await actor.update({ "system.speed.starship": actor._source.system.speed.starship - 1 }); failed.push("speed"); }
      if ( dims ) failed.push("computer");
      await say(actor, V(`junker.${(sys || slows || dims) ? "fails" : "lucky"}`, { name: actor.name, roll: r, what: sys?.name ?? V(`junker.kind.${kind}`) }) + (slows ? ` ${V("junker.slower")}` : dims ? ` ${V("junker.dimmer")}` : ""));
    }
    else if ( now < was ) for ( let i = now; i < was; i++ ) { const id = failed.pop(); if ( id === "speed" ) { await actor.update({ "system.speed.starship": (actor._source.system.speed?.starship ?? 0) + 1 }); await say(actor, V("junker.back", { name: actor.name, what: V("junker.kind.engines") })); continue; } if ( id === "computer" ) { await say(actor, V("junker.back", { name: actor.name, what: V("junker.kind.computer") })); continue; } const sys = id ? actor.items.get(id) : null; if ( sys ) { await sys.unsetFlag(ID, "out"); await say(actor, V("junker.back", { name: actor.name, what: sys.name })); } }
    await actor.setFlag(ID, "junkerOut", failed);
  });
  // A fighter group is one space on the map: its craft go where its leader goes, and join it there.
  Hooks.on("moveToken", (token, movement, options) => {
    if ( !game.users.activeGM?.isSelf || options?.sagaPushed || !isVehicle(token.actor) ) return;
    for ( const uuid of token.actor.system.group?.members ?? [] ) { const t = craftToken(lookup(uuid)); if ( t && (t.parent === token.parent) && (t !== token) ) t.update({ x: movement.destination.x, y: movement.destination.y, action: "displace" }, { sagaPushed: true, animate: true }); }
  });
  Hooks.on("updateActor", (actor, changed) => {
    if ( !game.users.activeGM?.isSelf || !isVehicle(actor) || !foundry.utils.hasProperty(changed, "system.group.members") ) return;
    const lead = craftToken(actor);
    for ( const uuid of actor.system.group.members ?? [] ) { const t = craftToken(lookup(uuid)); if ( lead && t && (t.parent === lead.parent) && ((t.x !== lead.x) || (t.y !== lead.y)) ) t.update({ x: lead.x, y: lead.y, action: "displace" }, { sagaPushed: true }); }
  });
  SAGA.options ??= {};
  game.settings.register(ID, "vehicleInitiative", { name: "SAGA.Settings.vehicleInitiative.name", hint: "SAGA.Settings.vehicleInitiative.hint", scope: "world", config: true,
    type: Boolean, default: true, onChange: value => { SAGA.options.vehicleInitiative = !!value; } });
  Hooks.once("setup", () => { SAGA.options.vehicleInitiative = !!game.settings.get(ID, "vehicleInitiative"); });

  // A new vehicle has a pilot's station, and a token of its fighting space that stands for the one vehicle.
  Hooks.on("preCreateActor", (actor, data) => {
    if ( !isVehicle(actor) ) return;
    // A battalion comes with its stations and its token as it was made.
    if ( data.system?.unit?.kind ) return;
    const side = data.system?.space ? sideOf(actor.system) : SAGA.vehicleSizes[data.system?.size ?? "large"]?.space ?? 2;
    const changes = { prototypeToken: { actorLink: true, width: data.prototypeToken?.width ?? side, height: data.prototypeToken?.height ?? side } };
    if ( !data.system?.stations?.length ) changes.system = { stations: [{ id: newId(), role: "pilot", label: "", actor: "", cover: "" }] };
    if ( !data.img || (data.img === "icons/svg/mystery-man.svg") ) changes.img = "icons/svg/target.svg";
    actor.updateSource(changes);
  });

  // One put on a map takes the space of the scale it is flown at, where it still has that of the other.
  Hooks.on("preCreateToken", token => {
    const s = isVehicle(token.actor) ? token.actor.system : null;
    if ( !s || s.unit?.kind ) return;
    const side = sideOf(s), other = sideOf({ space: s.space, scale: (s.scale === "starship") ? "character" : "starship" });
    if ( (side !== other) && (token.width === other) && (token.height === other) ) token.updateSource({ width: side, height: side });
  });

  const mine = userId => userId === game.user.id;
  const refresh = actor => { actor.reset(); if ( actor.sheet?.rendered ) actor.sheet.render(); };
  const redraw = actor => { if ( actor?.sheet?.rendered ) actor.sheet.render(); };
  Hooks.on("updateActor", (actor, changed, options, userId) => {
    if ( isVehicle(actor) ) {
      // Its token follows its fighting space; everyone aboard feels its condition and sees its state.
      if ( mine(userId) && ((changed.system?.space !== undefined) || (changed.system?.scale !== undefined)) && !actor.system.unit?.kind ) fitTokens(actor);
      for ( const who of occupantsOf(actor) ) refresh(who);
      // A craft of a fighter group changed: its leader shows the group's worst.
      redraw(lookup(actor.system.group?.leader));
      return;
    }
    // A crew member changed: the vehicle they are aboard shows other numbers.
    redraw(aboard(actor)?.vehicle);
  });
  for ( const hook of ["createItem", "updateItem", "deleteItem"] ) {
    Hooks.on(hook, item => {
      if ( isVehicle(item.parent) ) for ( const who of occupantsOf(item.parent) ) redraw(who);
      // A maneuver spent or regained shows on the station of whoever has it.
      else if ( item.type === "maneuver" ) redraw(aboard(item.parent)?.vehicle);
    });
  }
  // Once everything is loaded, those aboard pick up their vehicle's condition.
  Hooks.once("ready", () => { for ( const actor of game.actors ) if ( actor.flags?.[ID]?.vehicle ) refresh(actor); });
  // The crew's sheets follow the vehicle's turn, which is theirs.
  Hooks.on("updateCombatant", combatant => { if ( isVehicle(combatant.actor) ) for ( const who of occupantsOf(combatant.actor) ) redraw(who); });

  // What lasts until the pilot's next turn ends when that turn starts: the vehicle's own turn, or its pilot's.
  Hooks.on("updateCombat", async (combat, changed) => {
    if ( !("turn" in changed) && !("round" in changed) ) return;
    for ( const c of combat.combatants ) if ( isVehicle(c.actor) ) for ( const who of occupantsOf(c.actor) ) redraw(who);
    if ( game.users.activeGM !== game.user ) return;
    // Whoever's turn it was may have ended it under fire; and what lasted to the end of a craft's turn is over.
    const before = combat.combatants.get(combat.previous?.combatantId), ended = before ? (isVehicle(before.actor) ? before.actor : (aboard(before.actor)?.stations.some(st => st.role === "pilot") ? aboard(before.actor).vehicle : null)) : null;
    if ( ended ) { await endInFocus(craftToken(ended)); if ( tacticOn(ended)?.ending ) await stopTactic(ended); }
    const now = combat.combatant?.actor;
    if ( !now ) return;
    for ( const vehicle of new Set([...game.actors, ...combat.combatants.map(c => c.actor)].filter(a => isVehicle(a) && !isTroops(a))) ) {
      if ( (now !== vehicle) && (occupantOf(vehicle, "pilot") !== now) ) continue;
      const st = vehicle.system.state;
      await vehicle.update({ "system.state": { movedLast: st.moved, moved: false, allOutLast: st.allOut, allOut: false, attackRun: false, defensive: "", gunnersHindered: false, speedBoost: 0, shotDue: "" } });
      // Its crew may fire again; what it did to those near it ends now, or with this turn.
      const on = tacticOn(vehicle), f = vehicle.flags?.[ID] ?? {};
      if ( on && (on.item.system.aura.lasts === "turnEnd") && !on.ending ) await vehicle.setFlag(ID, "tactic", { ending: true });
      else if ( on ) await stopTactic(vehicle);
      if ( f.focus ) await clearSquares(vehicle);
      for ( const key of ["holdFire", "assault", "rams", "runWay"] ) if ( f[key] !== undefined ) await vehicle.unsetFlag(ID, key);
      await tacticsAtTurn(vehicle);
      // What a maneuver gave the craft is over; an attack pattern stays up until the fight ends.
      if ( vehicle.flags?.[ID]?.maneuvers?.length ) { const kept = vehicle.flags[ID].maneuvers.filter(x => x.pattern); if ( kept.length ) await vehicle.setFlag(ID, "maneuvers", kept); else await vehicle.unsetFlag(ID, "maneuvers"); }
    }
  });

  Hooks.on("saga.vehicleDown", (vehicle, result) => onVehicleDown(vehicle, result));
  // The fight is over: attack patterns come down, and so does everything else that was for the fight.
  Hooks.on("deleteCombat", async combat => {
    if ( !game.users.activeGM?.isSelf ) return;
    for ( const v of new Set(combat.combatants.map(c => isVehicle(c.actor) ? c.actor : aboard(c.actor)?.vehicle).filter(Boolean)) ) {
      const f = v.flags?.[ID] ?? {};
      if ( f.focus ) await clearSquares(v);
      for ( const key of ["maneuvers", "tactic", "holdFire", "assault", "aid", "missiles", "evaded", "cheered", "noRecharge", "noAvoid"] ) if ( f[key] !== undefined ) await v.unsetFlag(ID, key);
      if ( v.system.hp.temp ) await v.update({ "system.hp.temp": 0 });
    }
  });

  // A disabled ship's space travel hazard: the GM rolls it.
  Hooks.on("renderChatMessageHTML", (message, html) => {
    for ( const b of html.querySelectorAll("[data-saga-space-hazard]") ) {
      if ( !game.user.isGM ) { b.remove(); continue; }
      b.addEventListener("click", () => { b.disabled = true; spaceHazard(); });
    }
  });
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const flags = message.flags?.[ID];
    if ( !flags ) return;
    const wire = (selector, run) => { for ( const button of html.querySelectorAll(selector) ) button.addEventListener("click", () => run(button)); };
    const owned = uuid => { const v = lookup(uuid); if ( !v?.isOwner ) { ui.notifications.warn("SAGA.Damage.nobody", { localize: true }); return null; } return v; };
    if ( flags.vehicleShot ) {
      wire("[data-saga-vehicle-damage]", button => rollShotDamage(flags.vehicleShot, button.dataset.sagaVehicleDamage, message));
      wire("[data-saga-vehicle-tractor]", () => {
        const vehicle = owned(flags.vehicleShot.vehicle), t = flags.vehicleShot.targets?.[0];
        const target = t ? game.scenes.get(t.scene)?.tokens.get(t.token)?.actor : null;
        return vehicle ? tractorGrapple(vehicle, target, false, vehicle.items.get(flags.vehicleShot.weapon)) : null;
      });
    }
    if ( flags.vehicleSelf ) wire("[data-saga-vehicle-self]", button => { const v = owned(flags.vehicleSelf); return v ? applyDamageTo(v, Number(button.dataset.sagaVehicleSelf) || 0, { types: flags.selfTypes ?? ["bludgeoning"] }) : null; });
    // A craft that came into an enemy ship's field of fire: its pilot's check, and what failing it brings.
    if ( flags.gauntlet ) wire("[data-saga-gauntlet]", async button => {
      const g = flags.gauntlet, v = owned(g.vehicle);
      if ( !v ) return;
      button.disabled = true;
      const crew = crewNumbers(v, occupantOf(v, "pilot")), r = await crewCheck(v, crew, { skill: "pilot", role: "pilot", extra: crew.handling, dc: g.dc, title: g.name });
      if ( !r ) return;
      if ( r.pass ) return say(v, V("tactic.through", { name: v.name }));
      if ( g.kind === "stopsEntry" ) return say(v, V("tactic.halted", { name: v.name, what: g.name }));
      const roll = await new foundry.dice.Roll(`(${g.damage}) * ${g.times}`).evaluate();
      return roll.toMessage({ speaker: speakerOf(v), flavor: `${escape(g.name)}<div class="saga-card-buttons"><button type="button" data-saga-vehicle-self="${roll.total}">${escape(V("applySelf", { name: v.name }))}</button></div>`, flags: { [ID]: { vehicleSelf: v.uuid, selfTypes: ["energy"] } } });
    });
    if ( flags.vehicleFall ) wire("[data-saga-vehicle-fall]", () => { const v = owned(flags.vehicleFall); return v ? startFall(v) : null; });
    if ( flags.vehiclePull ) wire("[data-saga-vehicle-pull]", () => tractorPull(flags.vehiclePull));
    if ( flags.vehicleMissile ) wire("[data-saga-vehicle-missile]", button => {
      const v = owned(flags.vehicleMissile), pending = (v?.flags?.[ID]?.missiles ?? []).find(m => m.id === button.dataset.sagaVehicleMissile);
      return pending ? secondPass(v, pending) : ui.notifications.warn(V("fire.noPending"));
    });
    if ( flags.vehicleCrew ) wire("[data-saga-vehicle-crew]", async button => {
      const vehicle = lookup(flags.vehicleCrew);
      const crew = vehicle ? occupantsOf(vehicle).filter(a => a.isOwner) : [];
      if ( !crew.length ) return ui.notifications.warn("SAGA.Damage.nobody", { localize: true });
      for ( const who of crew ) await applyDamageTo(who, Number(button.dataset.sagaVehicleCrew) || 0, {});
    });
  });
}
