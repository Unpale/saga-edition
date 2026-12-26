/**
 * Firing a vehicle's weapons, and what the crews have to say to a hit.
 *
 *   fireWeapon      one weapon system from one seat: the dialog, the roll, and its card
 *   openBroadside   every battery of a capital ship at once, fired by the crew's quality, with no seat for each
 *   focusedFire     a capital ship rakes a block of space: whoever ends a turn there is hit
 *   onHurt          after damage: shields traded for damage, a step not taken, the hit passed on, a system knocked out
 *
 * What an attack is worth comes from four places: the gunner's own modifiers (rolled as their own attacks are), the
 * craft's (fitted systems, maneuvers, effects on it), what sits on the target, and the plain rules of vehicle
 * combat. shotNumbers puts them together for one target; everything that fires uses it.
 */
import { SAGA } from "./config.mjs";
import { hasRule } from "./templates.mjs";
import { rollModifiers, rollOptions } from "./modifiers.mjs";
import { takeAction } from "./turn.mjs";
import { rollCheck, rollContext } from "./rolls.mjs";
import { areaOutcome, shareRows, groupDice } from "./area.mjs";
import { terrainCover, COVER_BONUS } from "./cover.mjs";
import { runAllowed } from "./craftrules.mjs";
import { spendItemUse, markUsed, flatFootedTo } from "./effects.mjs";
import { fightOf } from "./standing.mjs";
import { undoDamage, applyDamageTo } from "./damage.mjs";
import { relay, onRelay } from "./relay.mjs";
import { paintLine, paintBlock } from "./paint.mjs";
import { isUnit, unitDistance, sameSquare, waiting } from "./battalion.mjs";
import { craftToken, craftWhen, craftRoll, craftCrit, againstMe, around, under, wingmates, biggerDice, tierAt, change, putOn, craftEffect, holdsFire, onSquares, spaceIn, apart, reaches, markSquares, craftRules, underFocus, tacticOn, temptersOf } from "./fleet.mjs";
import { holdLock, isMissile, quarryOf, flyBy, course, aloft } from "./missiles.mjs";
import { armed, isRefit, switched, shotsWith, linkWords } from "./refit.mjs";
import { crewKnows, crewLines, crewItem, ownBurst, burstPlain, burstEases, inZone, boredInto, boreOn, fasten, snare, mayAim, drainPower } from "./specials.mjs";
import { squaresText, weaponGroupOf as groupOf, groupDamage, vehicleView, weaponView, aiderOf, aidFor, useAid, rangeBand, squaresApart, moreDice, batteryHits, crewNumbers, occupantOf, systemsOf, isVehicle, crewCheck, shotsLeft, stationName, firesFrom } from "./vehicle.mjs";

const ID = "saga-edition";
const R = () => SAGA.vehicleRules;
const V = (key, data) => data ? game.i18n.format(`SAGA.Vehicle.${key}`, data) : game.i18n.localize(`SAGA.Vehicle.${key}`);
const escape = text => foundry.utils.escapeHTML(String(text ?? ""));
const signed = n => (n >= 0 ? `+${n}` : `${n}`);
const Msg = () => foundry.documents.ChatMessage.implementation;
const speakerOf = actor => Msg().getSpeaker({ actor });
const say = (vehicle, text, more = "") => Msg().create({ speaker: speakerOf(vehicle), content: `<p>${escape(text)}</p>${more}` });
const lookup = uuid => { try { return uuid ? fromUuidSync(uuid) : null; } catch { return null; } };
const reflexOf = actor => actor?.system?.defenses?.reflex?.total ?? null;
const at = t => ({ scene: t.parent.id, token: t.id });
const tokenAt = t => game.scenes.get(t?.scene)?.tokens.get(t?.token) ?? null;
const BANDS = ["pointBlank", "short", "medium", "long"];

/** The creatures and vehicles the user is targeting, as token documents. */
export const targeted = () => [...(game.user?.targets ?? [])].filter(t => t.actor).map(t => t.document);

/** The item of a talent or feat that gives an actor a rule, and whether it may be used now. */
export const ruleItem = (actor, rule) => [...(actor?.items ?? [])].find(i => i.system.rules?.has?.(rule)) ?? null;
export const ruleReady = (actor, rule) => { const item = ruleItem(actor, rule); return item && !item.system.used; };
export const useRule = async (actor, rule) => { const item = ruleItem(actor, rule); if ( item ) await spendItemUse(item); };

/** Whether a craft's attacks ignore this one's damage reduction: a vehicle's, or that of a thing. */
const throughArmor = (vehicle, them) => !!them && ((isVehicle(them) && !!under(vehicle, "ignoresReduction")) || (!!them.token?.flags?.[ID]?.thing && !!under(vehicle, "breaksObjects")));

/** An enemy craft in sight tries to have this one shoot at it instead: its pilot's Persuasion check, against a hero pilot's Will Defense where that is higher. */
async function tempted(vehicle, mine, target) {
  for ( const token of temptersOf(mine, target) ) {
    // (One check for each craft that attacks: it holds for the round, however often the shot is thought over.)
    const round = game.combat?.started ? `${token.uuid}|${mine.uuid}|${game.combat.id}|${game.combat.round}` : "";
    if ( round && drawnFire.has(round) ) { if ( drawnFire.get(round) ) return token; continue; }
    const by = token.actor, hero = occupantOf(vehicle, "pilot"), name = tacticOn(by).item.name;
    const r = await crewCheck(by, crewNumbers(by, occupantOf(by, "pilot")), { skill: "persuasion", dc: Math.max(R().temptDc, hero?.system.defenses?.will?.total ?? 0), title: name });
    if ( round ) drawnFire.set(round, !!r?.pass);
    if ( r?.pass ) return token;
  }
  return null;
}
const drawnFire = new Map();

/** Whether a capital ship's guns find a target hard to hit: smaller than Colossal, or built to count so. */
const slight = them => isUnit(them) || !(SAGA.vehicleSizes[them?.system.size]?.threshold >= SAGA.vehicleSizes.colossal.threshold) || (isVehicle(them) && systemsOf(them).some(i => i.system.slightTarget && !i.flags?.[ID]?.out));

/** Someone else's craft draws the fire meant for this one. */
function redirected(mine, target) {
  const e = under(target.actor, "drawsFire"), by = e ? lookup(e.flags[ID].fromActor) : null, token = by ? craftToken(by) : null;
  if ( !token || (token === target) || (token.parent !== target.parent) || !mine ) return null;
  // (A Battlefield Effect draws only the fire of those inside it.)
  const aura = by.items.get(e.flags[ID].tactic?.split("|")[1])?.system.aura;
  return (aura?.creatures && !reaches(spaceIn(token), spaceIn(mine), aura.radius, aura.wholly)) ? null : token;
}

/**
 * What the ground of trap rooms makes of a weapon fired in one or into one (a black hole's event horizon): whether it does nothing there, and
 * the penalty on its attacks. What homes in counts as a missile.
 * @param {object} w          The weapon's fields: weaponKind, guided
 * @param {object[]} grounds  SAGA_groundAt of the firer and of the target
 */
export function inGround(w, grounds) {
  const kinds = [w?.weaponKind, w?.guided ? "missile" : ""].filter(Boolean), of = key => (grounds ?? []).filter(g => (g[key] ?? []).some(k => kinds.includes(k)));
  const out = of("out")[0] ?? null, worse = of("worse").filter(g => g.worseBy < 0).sort((a, b) => a.worseBy - b.worseBy)[0] ?? null;
  return { out: out?.name ?? "", less: worse?.worseBy ?? 0, name: worse?.name ?? "" };
}
const groundOf = (vehicle, w, target) => inGround(w, [craftToken(vehicle), target].filter(Boolean).flatMap(t => globalThis.SAGA_groundAt?.(t) ?? []));

/** The cover the squares between two craft give (asteroids, debris). Two that share a square, or are next to each other, have none. */
const coverOn = (vehicle, target) => { const from = craftToken(vehicle); return (from && target && (from !== target)) ? terrainCover(from, target).level : "none"; };

/* -------------------------------------------- */
/*  What a shot is worth                        */
/* -------------------------------------------- */

/**
 * Everything that counts for one attack of a vehicle weapon against one target, before the die.
 * @param {Actor} vehicle
 * @param {Item} weapon
 * @param {object} wv        weaponView of it
 * @param {TokenDocument|null} target
 * @param {object} how       band, guns, capital, autofire, line (squares strafed), spread, again, sources (options ticked), strike (a maneuver's), attack, dice, other
 */
export function shotNumbers(vehicle, weapon, wv, target, how = {}) {
  const rule = R(), w = armed(weapon), them = target?.actor ?? null, g = wv.gunner, role = wv.station?.role ?? "gunner";
  const band = Math.max(0, how.band ?? 0);
  // Great Shot: the target counts as one range category closer.
  // Far Shot (what its user has for `weapon.closer`): the penalty of a range one category nearer, for the first roll of a shot
  // (a missile coming round again has none of it; Great Shot still holds for it). Where both hold they stack: Great Shot moves
  // the band, Far Shot then takes the penalty of one band nearer still.
  const farLines = (g.actor && !how.again) ? (g.actor.system.modifiers?.reminders ?? []).filter(r => r.target === "weapon.closer") : [];
  const far = farLines.length ? Math.max(0, rollModifiers(farLines, ["weapon.closer"], groupOf(w), { when: ["ranged"], weaponNames: ["vehicle weapon", weapon.name.trim().toLowerCase()] }).bonus) : 0;
  const { near, paid } = rangeCounted(band, { great: g.has("greatShot"), far });
  const area = !!(how.autofire && !how.burst) || !!how.line || !!how.spread;
  const when = [...new Set([...craftWhen(vehicle, { role, target: them, weapon }), "ranged", near === 0 ? "pointBlank" : "beyondPointBlank", ...(near <= 1 ? ["shortOrCloser"] : []),
    ...(how.autofire || how.line ? ["autofire"] : []), ...(area ? ["area"] : []), ...(how.full ? ["fullAttack"] : []), ...(w.ion ? ["ion"] : []), ...(w.damageType ? [w.damageType] : [])])];
  // Feinted by this pilot: flat-footed against the attack the pilot makes, not against the gunners'.
  const caught = !!them && (role === "pilot") && flatFootedTo(them, g.actor ?? vehicle);
  if ( caught ) when.push("targetFlatFooted");
  const fixed = [];
  // (`stays`: true of any attack on that target from here, so a missile coming round again has it anew and not from its first pass.)
  let recurring = 0;
  const add = (label, value, stays = false) => { if ( value ) { fixed.push({ label, value }); if ( stays ) recurring += value; } };
  // An archaic craft's scanners against a modern one; an antiquated craft's against anything.
  if ( them && hasRule(vehicle, "archaic") && !hasRule(them, "archaic") ) add(V("tpl.archaic"), -2, true);
  if ( hasRule(vehicle, "antiquated") ) add(V("tpl.antiquated"), -2, true);
  const eased = (paid !== band) ? [...((g.has("greatShot") && (near !== band)) ? [ruleItem(g.actor, "greatShot")?.name] : []), ...((far > 0) ? farLines.map(r => r.source) : [])].filter(Boolean) : [];
  add(V(`band.${BANDS[band]}`) + (eased.length ? ` (${[...new Set(eased)].join(", ")})` : ""), SAGA.vehicleRangePenalties[paid], true);
  add(V("part.autofire"), (how.autofire && !how.line && !how.burst) ? rule.autofire : 0);
  add(V("part.strafe"), -(how.line ?? 0));
  add(V("part.spread"), how.spread ? rule.spread : 0);
  add(V("part.capital"), how.capital ? rule.capitalPenalty : 0);
  add(V("part.again"), (how.again && !under(vehicle, "missileSteady") && !under(them, "missileSteady")) ? rule.lockedAgain : 0);
  add(V("part.battery"), ((how.guns ?? 1) - 1) * rule.battery.perGun);
  add(V("part.aided"), (how.aid?.attack ?? 0) + (how.helped ?? 0));
  add(how.strike?.name ?? V("part.other"), how.attack ?? 0);
  add(V("part.pierce"), how.pierce ? (w.pierce?.attack ?? 0) : 0);
  add(V("part.burstOwn"), how.ownBurst?.attack ?? 0);
  // The zone its commander set: a shot at a single target there.
  const zoned = !!target && !area && inZone(vehicle, target);
  add(V("part.zone"), zoned ? vehicle.system.zoneAttack : 0, true);
  const ground = groundOf(vehicle, w, target);
  add(ground.name, ground.less, true);
  // What of the craft's own, and on the target, counts for this very shot.
  const against = them ? [them.uuid] : [], group = groupOf(w), kind = SAGA.craftKinds(vehicle);
  const ours = craftRoll(vehicle, ["attack.ranged"], { when, against, group });
  add(V("part.craft"), ours.bonus, true);
  const exposed = them ? againstMe(them, vehicle, when) : { attack: 0, dice: 0, damage: 0, critRange: 20, notes: [] };
  for ( const n of exposed.notes ) add(n.label, n.value, true);
  // Then damage: the gunner's own, the craft's, and the target's.
  const drained = overcharged(weapon) && !how.overcharge;
  const actor = g.actor, names = ["vehicle weapon", weapon.name.trim().toLowerCase()], sources = new Set(how.sources ?? []);
  // (At a seat nobody sits in, what the craft's own crew knows: its part of the attack is added here, since no character rolls.)
  const lines = actor ? actor.system.modifiers.reminders : crewLines(vehicle).reminders;
  const own = lines.length ? rollModifiers(lines, ["damage.ranged"], group, { ...(actor ? rollContext(actor) : {}), against, when, sources, riders: sources, weaponNames: names, distance: how.distance ?? null, craft: kind, skipPlain: !!actor }) : { bonus: 0, dice: 0, notes: [] };
  // (Coming round again, that is in the bonus of its first pass already.)
  if ( !actor && lines.length && !how.again ) add([...sources].join(", ") || V("part.crew"), rollModifiers(lines, ["attack.ranged"], group, { against, when, sources, riders: sources, weaponNames: names, distance: how.distance ?? null, craft: kind }).bonus);
  // What the one firing has that goes through damage reduction or lowers the threshold (Penetrating Attack, Devastating Attack).
  const goesPast = key => (actor?.system.modifiers.totals?.[key] ?? 0) + (lines.length ? rollModifiers(lines, [key], group, { against, when, sources, riders: sources, weaponNames: names, craft: kind }).bonus : 0);
  const joins = !!actor && (rollModifiers(actor.system.modifiers.reminders, ["damage.joins"], group, { when, sources, riders: sources, weaponNames: names }).bonus > 0);
  const craft = craftRoll(vehicle, ["damage.ranged"], { when, against, group });
  // (A living craft's dovin basal made stronger: a die more with it, the weapon that only wears shields down.)
  // (And where its pilot's swift choice is its strength: state.boost.)
  const dovin = (((vehicle.flags?.[ID]?.trait === "dovinDamage") && (w.wearsShield > 0)) ? (SAGA.yard?.biotech?.dovin?.dice ?? 1) : 0) + (((vehicle.system.state?.boost === "dice") && (w.wearsShield > 0)) ? (vehicle.system.boostDice ?? 0) : 0);
  // (A burst of the firer's own, with a weapon whose burst is for close range and farther than that: what that burst adds in dice does not count.)
  const kept = how.plainBurst?.length ? new Set([...sources].filter(name => !how.plainBurst.includes(name))) : null;
  const bare = (kept && lines.length) ? rollModifiers(lines, ["damage.ranged"], group, { ...(actor ? rollContext(actor) : {}), against, when, sources: kept, riders: kept, weaponNames: names, distance: how.distance ?? null, craft: kind, skipPlain: !!actor }) : null;
  const lost = bare ? own.dice - bare.dice : 0;
  // (And on the attack it costs what the weapon asks of one who has a burst of their own.)
  if ( kept && lines.length ) { const costs = from => rollModifiers(lines, ["attack.ranged"], group, { ...(actor ? rollContext(actor) : {}), against, when, sources: from, riders: from, weaponNames: names, distance: how.distance ?? null, craft: kind, skipPlain: !!actor }).bonus; add(V("part.burstEased"), burstEases(w, costs(sources) - costs(kept))); }
  const dice = own.dice - lost + craft.dice + exposed.dice + (how.dice ?? 0) + (how.aid?.dice ?? 0) + dovin + (how.ownBurst?.dice ?? 0) + (zoned ? (vehicle.system.zoneDice ?? 0) : 0) - (drained ? 1 : 0);
  return { when, fixed, recurring, caught, ground: ground.less, lessDR: goesPast("ignore.dr"), lessThreshold: goesPast("ignore.threshold"), ranged: SAGA.vehicleRangePenalties[paid] ?? 0, names, joins, sources: [...sources], craft: kind, group, dice, damage: own.bonus + (actor?.system.modifiers.totals["damage.ranged"] ?? 0) + craft.bonus + exposed.damage,
    notes: [...(bare ?? own).notes, ...craft.notes, ...(drained ? [V("fire.drained")] : []), ...(kept ? [V("fire.burstPlain", { band: V(`band.${BANDS[Math.min(BANDS.length, w.burstOwn.bands) - 1]}`) })] : [])], critRange: Math.min(exposed.critRange, craftCrit(vehicle, group)) };
}

/**
 * What range a shot counts as being at. Great Shot: one category nearer for bonuses and penalties alike. Far Shot (`far` categories):
 * the penalty of a nearer category, the band itself unchanged. Both: they stack, Great Shot first and Far Shot's step on top.
 * @returns {{near: number, paid: number}}  near: the band its circumstances go by; paid: the band whose penalty is taken
 */
export function rangeCounted(band, { great = false, far = 0 } = {}) {
  const at = Math.max(0, band ?? 0), near = (great && (at > 0)) ? at - 1 : at;
  return { near, paid: Math.max(0, near - Math.max(0, far)) };
}

/** The band the window opens on: the one measured; long for a target beyond every band (never point-blank by default). */
export const bandShown = band => (band === -1) ? BANDS.length - 1 : band;

/** Whether an overcharged weapon is still spent: it has not yet gone a full round without firing. */
function overcharged(weapon) {
  // (The craft's own fight: the one on screen is not to be had for a moment after any change to a fight.)
  const was = weapon.flags?.[ID]?.overcharged, combat = fightOf(weapon.parent) ?? (game.combat?.started ? game.combat : null);
  return !!(was && combat && (was.combat === combat.id) && ((combat.round - was.round) <= 1));
}

/** What of a target's Reflex Defense is lost while it is flat-footed: nothing where whoever flies or stands there cannot be caught so. */
function caughtBy(actor) {
  const sure = isVehicle(actor) ? crewNumbers(actor, occupantOf(actor, "pilot")).has("uncannyDodge") : actor.system.rules?.has("uncannyDodge");
  return sure ? 0 : (actor.system.defenses?.reflex?.dexBonus ?? 0);
}
/** The opening a feint left was for one attack: one made from a seat nobody sits in ends it here (a character's own roll does: rolls.mjs). */
async function openingSpent(target, by) {
  const ids = [...(target?.actor?.effects ?? [])].filter(e => (e.flags?.[ID]?.flatFootedTo === by.uuid) && (e.flags[ID].endsOn === "attack")).map(e => e.id);
  if ( ids.length ) await relay("endEffects", { actor: target.actor.uuid, ids });
}

/** Who hits whom: the attack's total against a target, with what makes a hit critical. */
function verdict(total, natural, target, { critRange = 20, capital = false, cover = 0, caught = false } = {}) {
  const plain = reflexOf(target?.actor), defense = (plain === null) ? null : plain + cover - (caught ? caughtBy(target.actor) : 0);
  if ( defense === null ) return { defense, hit: null, crit: natural === 20 };
  // Small Target: a capital ship's guns need more than luck for a critical hit on it.
  const small = capital && isVehicle(target.actor) && crewNumbers(target.actor, occupantOf(target.actor, "pilot")).has("smallTarget");
  const reached = total >= defense;
  const hit = (natural !== 1) && ((natural === 20) || reached);
  // (Against a battalion only a natural 20 is worth more: its damage is not halved.)
  if ( isUnit(target.actor) ) critRange = 20;
  return { defense, hit, crit: hit && ((natural === 20) ? (!small || reached) : (natural >= critRange)) };
}

/** What an area attack leaves each of those in it. */
const shareFor = (token, total, natural, cover = "none") => ({ ...at(token), name: token.name, cover,
  share: areaOutcome({ total, natural, cover, reflex: reflexOf(token.actor) ?? 10, evasion: !!token.actor.system.rules?.has("evasion") }).share });

/** How many points over the defense bring another gun of a battery to bear. */
const everyFor = target => (target && craftRules(target.actor).includes("combinedFire")) ? R().combinedFire : R().battery.hitEvery;

/** The multiplier of a critical hit on a target. */
function critTimes(g, weapon, target) {
  if ( isUnit(target?.actor) ) return 1;
  const item = g.actor ? ruleItem(g.actor, "tripleCrit") : crewItem(weapon.parent, "tripleCrit"), group = (item?.system.weaponGroup ?? "").trim().toLowerCase();
  const triple = item && [weapon.name.trim().toLowerCase(), (weapon.system.group ?? "").trim().toLowerCase()].includes(group);
  return 2 + (triple ? 1 : 0) + (under(target?.actor, "critMore") ? 1 : 0);
}

/* -------------------------------------------- */
/*  Firing one weapon                           */
/* -------------------------------------------- */

const chip = (name, label, { checked = false, small = "", tip = "", value = "" } = {}) =>
  `<label class="saga-chip"${tip ? ` data-tooltip="${escape(tip)}"` : ""}><input type="checkbox" name="${name}"${value ? ` value="${escape(value)}"` : ""}${checked ? " checked" : ""}><span>${escape(label)}${small ? `<small>${escape(small)}</small>` : ""}</span></label>`;

/**
 * Fire a weapon system: ask what is true of the shot, roll it, and say what it hits.
 * @param {Actor} vehicle
 * @param {Item} weapon
 * @param {object} view      vehicleView
 * @param {object} [o]
 * @param {object} [o.again] A locked missile coming round again
 * @param {object} [o.from]  The station it is fired from
 * @param {object} [o.strike] A maneuver that makes this attack: { name, attack, dice, tiers, ignoresShield, spreads, free }
 * @returns {Promise<ChatMessage|null>}  null: called off
 */
export async function fireWeapon(vehicle, weapon, view, { again = null, from = null, strike = null } = {}) {
  if ( !weapon ) return null;
  if ( weapon.system.lays && !again && !strike ) return layMine(vehicle, weapon, view, from);
  await crewKnows(vehicle);
  const s = vehicle.system, w = armed(weapon), rule = R(), kind = SAGA.vehicleKinds[s.kind] ?? {};
  const wv = weaponView(vehicle, weapon, view, from), g = wv.gunner;
  const blocked = (again || (strike && ["dogfight"].includes(wv.blocked))) ? "" : wv.blocked;
  if ( blocked ) { ui.notifications.warn(V(`blocked.${blocked}`)); return null; }
  let marked = again ? (again.targets ?? []).map(tokenAt).filter(Boolean) : targeted().sort((a, b) => isMissile(a) - isMissile(b));
  const mine = craftToken(vehicle);
  let target = marked[0] ?? null;
  const said = [];
  const drawn = (target && !again && !isMissile(target)) ? (redirected(mine, target) ?? await tempted(vehicle, mine, target)) : null;
  if ( drawn ) { said.push(V("fire.drawn", { name: target.name, by: drawn.name })); target = drawn; marked = [drawn];
    // (The roll is judged against whoever the user targets.)
    drawn.object?.setTarget(true, { releaseOthers: true }); }
  // In a dogfight, only those in it can be shot at.
  if ( target && !isMissile(target) && s.state.dogfight && s.state.dogfightWith && (target.actor.uuid !== s.state.dogfightWith) ) { ui.notifications.warn(V("refuse.outsideDogfight")); return null; }
  // (The end of an attack run: flown as the rules have it.)
  if ( target && wv.pilotWeapon && (s.state.shotDue === "free") && !strike && !again && !(await runAllowed(vehicle, target, g)) ) return null;
  const onMap = !!(target && mine && (mine.parent === target.parent));
  // (A missile is as far as what it is after.)
  const there = quarryOf(target) ?? target;
  const massed = isUnit(target?.actor) || isUnit(vehicle);
  const distance = (onMap && massed && !quarryOf(target)) ? unitDistance(mine, target) : onMap ? squaresApart({ ...mine._source, width: mine.width, height: mine.height }, { ...there._source, width: there.width, height: there.height }, mine.parent.grid.size) : null;
  // A weapon that bores: fastened to this target already, it is a grapple check; before that it reaches only a ship alongside.
  if ( w.bores && !again && !strike && target ) {
    if ( boredInto(vehicle, target) ) return boreOn(vehicle, weapon, wv, target);
    if ( !isVehicle(target.actor) || (onMap && (apart(spaceIn(mine), spaceIn(target)) > 1)) ) { ui.notifications.warn(V("bore.alongside")); if ( !game.user.isGM ) return null; }
  }
  // One made for some kinds of craft only (a harpoon and its cable for walkers): a player is refused, the GM told.
  if ( !again && target && !mayAim(w, target) ) { ui.notifications.warn(V("refuse.onlyAgainst", { kinds: [...w.onlyAgainst].map(k => V(`kinds.${k}`)).join(", ") })); if ( !game.user.isGM ) return null; }
  // What does nothing where the craft or its target is (missiles inside an event horizon): a player is refused, the GM told.
  const dead = groundOf(vehicle, w, target).out;
  if ( dead ) { ui.notifications.warn(V("refuse.uselessThere", { weapon: weapon.name, what: dead })); if ( !game.user.isGM ) return null; }
  // A tractor beam that already holds its target does not attack again: it is a grapple check to keep hold.
  if ( w.tractor && isVehicle(target?.actor) && (target.actor.system.state.heldBy === vehicle.uuid) ) return tractorGrapple(vehicle, target.actor, true, weapon);
  const band = rangeBand(distance, wv.ranges), starship = s.scale === "starship";
  // Farther than its long range the weapon does not reach: a player is refused, the GM told (and may fire on, at long range).
  if ( (band === -1) && !again ) { ui.notifications.warn(`${V("fire.outOfRange")} (${distance} > ${wv.ranges.at(-1)})`); if ( !game.user.isGM ) return null; }
  const small = !!target && slight(target.actor);
  const capital = !!view.size.capital && !w.pointDefense;
  const mayStrafe = !strike && !!w.autofire && !!kind.dogfight && s.state.attackRun && !starship && !!canvas?.ready && !!mine;
  const shooter = aiderOf(vehicle, g, wv.station, true), aid = again ? null : aidFor(vehicle.flags?.[ID]?.aid, shooter);
  // What the one firing may choose to do with this shot, of their own feats and talents.
  const role = wv.station?.role ?? "gunner", group = groupOf(w), names = ["vehicle weapon", weapon.name.trim().toLowerCase()];
  const known = craftWhen(vehicle, { role, target: target?.actor ?? null, weapon });
  // (At a seat nobody sits in: what the crew its statistics give the craft knows.)
  const theirs = g.actor ? g.actor.system.modifiers.reminders : crewLines(vehicle).reminders;
  const offered = (theirs.length && !again) ? rollOptions(theirs, ["attack.ranged", "damage.ranged"], group, { when: ["ranged", ...known, ...(w.damageType ? [w.damageType] : [])], undecided: ["autofire", "fullAttack", "pointBlank", "beyondPointBlank", "shortOrCloser"], weaponNames: names, craft: s.kind }) : null;
  const options = new Map();
  for ( const o of (offered ? [...offered.bonuses, ...offered.notes.filter(n => n.action || n.shots || n.per)] : []) ) if ( !options.has(o.source) ) options.set(o.source, o);
  const overcharge = !again && g.has("overcharge") && (w.damageType === "energy") && !overcharged(weapon);
  if ( overcharge ) options.delete(ruleItem(g.actor, "overcharge")?.name);
  // Overwhelming Assault: so much off every attack for twice as much damage on the craft it is set on.
  const assault = (vehicle.flags?.[ID]?.maneuvers ?? []).find(m => m.does === "focus"), assaultSet = vehicle.flags?.[ID]?.assault ?? null;
  // (A burst is several lines of one feat: the chip stands for all of them, whichever came first.)
  const bursts = o => [...(offered?.bonuses ?? []), ...(offered?.notes ?? [])].some(x => (x.source === o.source) && (x.shots > 1));
  const hasBurst = [...options.values()].some(bursts);
  // (At the range measured, what a burst of the firer's own comes to with this weapon.)
  const plainFar = burstPlain(w, bandShown(band));
  const loose = [w.autofire ? chip("autofire", V("fire.autofire"), { checked: w.autofireOnly || w.autofireOn, small: `${rule.autofire}`, tip: V("fire.autofireHint") }) : "",
    w.canUnlink ? chip("link", V("fire.link"), { checked: w.linked, small: linkWords(weapon), tip: V("fire.linkHint") }) : "",
    mayStrafe ? chip("strafe", V("fire.strafe"), { small: `−${rule.strafe.min}…−${rule.strafe.max}`, tip: V("fire.strafeHint", rule.strafe) }) : "",
    (starship && (w.battery > 1 || wv.guns > 1) && !w.tractor) ? chip("spread", V("fire.spread"), { small: `${rule.spread}`, tip: V("fire.spreadHint") }) : "",
    capital ? chip("capital", V("fire.capital"), { checked: small, small: `${rule.capitalPenalty}` }) : "",
    (w.guided && !isMissile(target)) ? chip("locked", V("fire.locked"), { small: V("fire.lockedCost"), tip: V("fire.lockedHint", { penalty: rule.lockedAgain }) }) : "",
    overcharge ? chip("overcharge", V("fire.overcharge"), { small: V("fire.overchargeCost"), tip: V("fire.overchargeHint") }) : "",
    (!again && (w.pierce?.penetration > 0)) ? chip("pierce", V("fire.pierce"), { small: signed(w.pierce.attack ?? 0), tip: V("fire.pierceHint", { n: w.pierce.penetration }) }) : "",
    (!again && !strike && w.autofire && (w.burstOwn?.bands > 0)) ? chip("burstOwn", V("fire.burstOwn"), { small: `${signed(hasBurst ? w.burstOwn.trained : w.burstOwn.attack)} ${signed(w.burstOwn.dice)} ${V("fire.diceShort")}`, tip: V("fire.burstOwnHint", { band: V(`band.${BANDS[Math.min(BANDS.length, w.burstOwn.bands) - 1]}`) }) }) : "",
    ...[...options.values()].map((o, i) => chip(`option.${i}`, o.source, { small: (plainFar && bursts(o)) ? signed(w.burstOwn.trained) : [o.value ? signed(o.value) : "", o.dice ? `${signed(o.dice)} ${V("fire.diceShort")}` : ""].filter(Boolean).join(" "), tip: o.label }))].filter(Boolean).join("");
  const asks = [(wv.guns > 1) ? `<div class="form-group"><label>${escape(V("fire.battery", { bonus: signed(rule.battery.perGun) }))}</label><div class="form-fields"><input type="number" name="guns" value="${wv.guns}" min="1" max="${wv.guns}"></div></div>` : "",
    assault ? `<div class="form-group"><label>${escape(V("fire.assault"))}</label><div class="form-fields"><input type="number" name="assault" value="${assaultSet ?? 0}" min="0" ${assaultSet !== null ? "disabled" : ""}></div></div>` : "",
    `<div class="form-group"><label>${escape(V("fire.other"))}</label><div class="form-fields"><input type="number" name="other" value="0"></div></div>`].join("");
  const helped = again ? { value: 0 } : waiting(vehicle.flags?.[ID]?.helped, target?.uuid ?? "");
  const known2 = [...(helped.value ? [`${signed(helped.value)} ${V("part.aided")}`] : []), ...(aid?.attack ? [`${signed(aid.attack)} ${V("part.aided")}`] : []), ...(strike ? [strike.name] : []), ...said];
  const picked = again ? { band: again.band, guns: 1, other: 0 } : await foundry.applications.api.DialogV2.prompt({
    window: { title: `${weapon.name} – ${vehicle.name}`, icon: "fa-solid fa-crosshairs" }, classes: ["saga", "saga-attack", "saga-roll-window"], position: { width: 460 }, rejectClose: false,
    content: `<div class="saga-roll-dialog">
      <p class="headline"><span>${escape(g.name)}${wv.station ? ` – ${escape(stationName(wv.station))}` : ""}</span><strong>${signed(wv.attack.total)}</strong></p>
      <p class="hint">${escape(wv.attack.parts.map(([key, value]) => `${V(`part.${key}`)} ${signed(value)}`).join(", "))}</p>
      ${known2.length ? `<p class="saga-known">${known2.map(text => `<span>${escape(text)}</span>`).join("")}</p>` : ""}
      <fieldset><legend>${escape(V("fire.range"))}</legend>
        <div class="form-group"><label>${escape(target ? V("fire.rangeTo", { name: target.name, distance: squaresText(distance ?? "?") }) : V("fire.rangeNone"))}</label><div class="form-fields">
          <select name="band">${BANDS.map((key, i) => `<option value="${i}"${(bandShown(band) === i) ? " selected" : ""}>${escape(V(`band.${key}`))} (${signed(SAGA.vehicleRangePenalties[i])})${wv.ranges ? ` ≤ ${wv.ranges[i]}` : ""}</option>`).join("")}</select></div></div>
        ${(band === -1) ? `<p class="hint">${escape(V("fire.outOfRange"))}</p>` : ""}
      </fieldset>
      <fieldset><legend>${escape(V("fire.shot"))}</legend>${loose ? `<div class="chips">${loose}</div>` : ""}${asks}</fieldset></div>`,
    ok: { label: V("fire.button"), callback: (event, button) => new foundry.applications.ux.FormDataExtended(button.form).object } });
  if ( !picked ) return null;
  // The weapon's own burst: within its reach it takes the place of the gunner's own, at what the weapon asks.
  const mineBurst = picked.burstOwn ? ownBurst(w, Number(picked.band) || 0, hasBurst) : null;
  if ( picked.burstOwn && !mineBurst ) { ui.notifications.warn(V("fire.burstFar")); return null; }
  const ticked = [...options.values()].filter((o, i) => picked[`option.${i}`] && !(mineBurst && bursts(o)));
  const burst = ticked.some(bursts) || !!mineBurst, extra = ticked.reduce((sum, o) => sum + (o.attacks ?? 0), 0);
  // (Farther than the weapon's own burst reaches, a burst of the gunner's own adds no dice with it: the weapon's field.)
  const plainBurst = (!mineBurst && burstPlain(w, Number(picked.band) || 0)) ? ticked.filter(bursts).map(o => o.source) : [];
  // Its settings (autofire, a fire-link): changing one is a swift action. A burst or a strafing run is autofire.
  const settings = (again || strike) ? {} : switched(w, { ...picked, autofire: picked.autofire || (mayStrafe && picked.strafe) || (burst && w.autofireOn) });
  const uses = shotsWith(weapon, settings);
  if ( wv.counted && !again && (w.ammoLeft < uses) ) { ui.notifications.warn(V("fire.tooFew", { left: w.ammoLeft, uses, what: w.ammoType || weapon.name })); return null; }
  // A strafing run: the line it flies over is painted on the map before anything is spent.
  let squares = null;
  if ( mayStrafe && picked.strafe ) {
    squares = await paintLine({ min: rule.strafe.min, max: rule.strafe.max, say: list => V("fire.strafeSays", { squares: list.length }), hint: V("fire.strafePaint") });
    if ( !squares ) return null;
  }
  // What it takes: nothing after an attack run's approach or for a maneuver's own attack, a swift action after winning a
  // dogfight's exchange, else a standard action; several attacks with one weapon are a full-round action.
  const due = wv.pilotWeapon ? s.state.shotDue : "";
  const quick = (extra > 0) && g.has("fastAttack") && wv.pilotWeapon && !view.size.capital && (s.size !== "colossal") && ruleReady(g.actor, "fastAttack");
  const cost = (again || strike?.free || (due === "free")) ? "" : (due === "swift") ? "swift" : ((extra > 0) && !quick) ? "fullRound" : "standard";
  // (A maneuver's attack from a seat nobody sits in, by the optional rule: that seat's own action in the ship's turn.)
  if ( !g.actor && strike && cost && from && !(await takeAction((await import("./maneuvers.mjs")).seatOf(vehicle, from), cost, { what: `${weapon.name} (${vehicle.name})` })) ) return null;
  if ( g.actor ) {
    for ( const key of Object.keys(settings) ) if ( !(await takeAction(g.actor, "swift", { what: V((key === "system.linkOff") ? "fire.link" : "fire.autofire") })) ) return null;
    if ( picked.locked && !(await takeAction(g.actor, "swift", { times: 2, what: V("fire.locked") })) ) return null;
    if ( picked.overcharge && !(await takeAction(g.actor, "swift", { what: V("fire.overcharge") })) ) return null;
    for ( const o of ticked ) if ( ["swift", "move"].includes(o.action) && !(await takeAction(g.actor, o.action, { what: o.source })) ) return null;
    if ( cost && !(await takeAction(g.actor, cost, { what: `${weapon.name} (${vehicle.name})` })) ) return null;
    if ( quick ) await useRule(g.actor, "fastAttack");
    await markUsed(g.actor, ticked);
  }
  if ( Object.keys(settings).length ) await weapon.update(settings);
  if ( due ) await vehicle.update({ "system.state.shotDue": "" });
  if ( holdsFire(vehicle) && !again ) await vehicle.setFlag(ID, "holdFire", "spent");
  if ( aid ) await useAid(vehicle, shooter);
  if ( helped.value ) await vehicle.setFlag(ID, "helped", helped.left);
  if ( assault && (assaultSet === null) ) await vehicle.setFlag(ID, "assault", Math.max(0, Number(picked.assault) || 0));
  // One more of its weapons has fired this round.
  if ( !again ) await noteFired(weapon, 1);
  // (Fired while drained, it stays so: it must go a full round without firing.)
  const fightNow = fightOf(vehicle) ?? (game.combat?.started ? game.combat : null);
  if ( !again && (picked.overcharge || overcharged(weapon)) && fightNow ) await weapon.setFlag(ID, "overcharged", { combat: fightNow.id, round: fightNow.round });
  const trade = assault ? (vehicle.flags?.[ID]?.assault ?? 0) : 0;
  const how = { band: Number(picked.band) || 0, guns: Math.max(1, Math.min(wv.guns, Number(picked.guns) || 1)), capital: !!picked.capital, autofire: (!!picked.autofire || burst || !!strike?.spreads) && !squares, burst, overcharge: !!picked.overcharge, pierce: !!picked.pierce,
    line: squares?.length ?? 0, spread: !!picked.spread, again, sources: ticked.map(o => o.source), ownBurst: mineBurst, plainBurst, strike, attack: strike?.attack ?? 0, aid, helped: helped.value, distance, full: extra > 0,
    dice: (strike?.dice ?? 0) + (picked.overcharge ? 1 : 0), other: (Number(picked.other) || 0) - trade };
  const struck = squares ? mine.parent.tokens.filter(t => (t !== mine) && t.actor && !t.hidden && (reflexOf(t.actor) !== null) && onSquares(spaceIn(t), squares))
    // Among battalions an area is one square: everything in it on the ground, or in the air, as what is aimed at is.
    : (massed && onMap && isVehicle(target.actor) && (how.spread || (how.autofire && !burst) || w.area)) ? sameSquare(target, { also: t => t !== mine })
    : how.spread ? (onMap ? mine.parent.tokens.filter(t => (t !== mine) && t.actor && !t.hidden && (reflexOf(t.actor) !== null) && ((t === target) || (apart(spaceIn(t), spaceIn(target)) === 0))) : [])
    // At starship scale a maneuver's area is the square aimed at, and every craft in it.
    : strike?.spreads ? ((onMap && starship) ? mine.parent.tokens.filter(t => (t !== mine) && t.actor && !t.hidden && (reflexOf(t.actor) !== null) && ((t === target) || (apart(spaceIn(t), spaceIn(target)) === 0))) : marked) : (!starship && ((how.autofire && !burst) || w.area)) ? marked.filter(t => reflexOf(t.actor) !== null) : [];
  let last = null;
  for ( let n = 0; n <= (again ? 0 : extra); n++ ) last = await roll(vehicle, weapon, wv, target, struck, how, { said, offered, again, trade, focus: assault?.target ?? "", locked: !!picked.locked, strike, name: (extra > 0) ? ` (${n + 1}/${extra + 1})` : "" });
  return last;
}

/** A weapon of a system has fired once more this round. */
export async function noteFired(weapon, n) {
  const combat = fightOf(weapon.parent) ?? (game.combat?.started ? game.combat : null);
  if ( !combat ) return;
  const was = weapon.flags?.[ID]?.fired, so = ((was?.combat === combat.id) && (was.round === combat.round)) ? was.n : 0;
  return weapon.setFlag(ID, "fired", { combat: combat.id, round: combat.round, n: so + n });
}

/** One attack roll and its card. */
async function roll(vehicle, weapon, wv, target, struck, how, { said, offered, again, trade, focus, locked, strike, name }) {
  const w = armed(weapon), g = wv.gunner, rule = R(), area = struck.length > 1 || !!how.line || !!how.spread || (struck.length && ((how.autofire && !how.burst) || (w.area && isUnit(target?.actor))));
  const single = area ? null : target;
  const shot = shotNumbers(vehicle, weapon, wv, target, how), flavor = V("fire.card", { weapon: weapon.name, vehicle: vehicle.name }) + name;
  const breakdown = wv.attack.parts.map(([key, value]) => `${V(`part.${key}`)} ${signed(value)}`).join(", ");
  // (Of the map only the squares that give cover by themselves count between craft.)
  const behind = single ? coverOn(vehicle, single) : "none", covered = (behind === "none") ? [] : [{ name: single.name, token: single.id, level: behind, why: game.i18n.localize("SAGA.Cover.why.terrain"), detected: true, soft: false }];
  let message, total, natural, shelter = COVER_BONUS[behind] ?? 0;
  if ( g.actor?.system?.modifiers && !again ) {
    // The gunner's own roll: their feats with this weapon's group and at this range count by themselves.
    message = await rollCheck(g.actor, { mod: wv.attack.total, flavor, targets: ["attack.ranged"], group: groupOf(w), attack: true, critRange: shot.critRange,
      choices: { when: shot.when, fixed: shot.fixed, manual: how.other, notes: [breakdown, ...said], distance: how.distance, cover: covered, ownArea: !single, confirmed: shot.sources, sources: shot.sources, weaponNames: shot.names,
        craft: shot.craft, ship: weapon.uuid, rerolls: offered?.rerolls ?? [] } });
    total = message?.rolls?.[0]?.total ?? 0;
    natural = message?.flags?.[ID]?.roll?.natural ?? 0;
    // (What the gunner's own feats left of the cover.)
    if ( shelter && message?.flags?.[ID]?.roll?.verdict ) shelter = message.flags[ID].roll.verdict.cover ?? 0;
  }
  else {
    const parts = [...shot.fixed, { label: V("part.other"), value: how.other }].filter(p => p.value);
    const die = await new foundry.dice.Roll("1d20 + @bonus", { bonus: (again ? again.bonus : wv.attack.total) + parts.reduce((sum, p) => sum + p.value, 0) }).evaluate();
    total = die.total; natural = die.dice[0]?.total ?? 0;
    const v = verdict(total, natural, single, { critRange: shot.critRange, capital: how.capital, cover: shelter, caught: shot.caught });
    if ( shot.caught ) await openingSpent(single, g.actor ?? vehicle);
    // The same card a character's attack posts (module/card.mjs), made of the crew's own numbers.
    message = await die.toMessage({ speaker: speakerOf(vehicle), flavor: escape(flavor),
      flags: { [ID]: { roll: { actor: vehicle.uuid, item: null, ship: weapon.uuid, name: flavor, total, natural, damageKinds: [], history: [],
        verdict: (single && (v.defense !== null)) ? { kind: "attack", name: single.name, defense: v.defense, target: single.actor.uuid, label: game.i18n.localize("SAGA.Defense.reflex") } : null,
        card: { title: flavor, sub: vehicle.name, banner: "", crit: v.crit, lines: [again ? V("fire.sameBonus", { bonus: signed(again.bonus) }) : breakdown, ...parts.map(p => `${p.label} ${signed(p.value)}`), ...(shelter ? [game.i18n.format("SAGA.Cover.card", { name: single.name, level: game.i18n.localize(`SAGA.Cover.level.${behind}`), bonus: shelter })] : []), ...said], notes: [], remember: [], mod: total - natural, dice: "1d20", attack: true, areaKind: "" } } } } });
  }
  if ( !message ) return null;
  const v = verdict(total, natural, single, { critRange: shot.critRange, capital: how.capital, cover: shelter, caught: shot.caught });
  // An archaic craft scores no critical hit on a modern one.
  if ( single && hasRule(vehicle, "archaic") && !hasRule(single.actor, "archaic") ) v.crit = false;
  // A battery brackets its target: another of its weapons hits for every few points over the defense.
  const extra = (v.hit && single) ? batteryHits(total, v.defense, how.guns, everyFor(single)) : 0;
  if ( wv.counted && !again ) await weapon.update({ "system.ammoLeft": Math.max(0, w.ammoLeft - ((how.burst ? 5 : 1) * w.shotsEach)) });
  const lines = [];
  if ( extra ) lines.push(V("fire.batteryHits", { extra }));
  if ( how.line ) lines.push(V("fire.strafed", { squares: how.line }));
  // (One still on its way, or that destroys itself, does not burst.)
  const unburst = w.guided && (locked || again) && (v.hit === false);
  if ( (area || struck.length) && !unburst ) lines.push(V("fire.area"));
  const shares = unburst ? [] : (area || (struck.length && !single)) ? struck.map(t => shareFor(t, total, natural, coverOn(vehicle, t))) : [];
  // One locked on that missed comes round on the firer's next turn, unless it was shaken off.
  if ( locked && !again && (v.hit === false) && !isMissile(single) ) {
    const shaken = isVehicle(single?.actor) && ((v.defense - total) >= rule.missileMiss) && crewNumbers(single.actor, occupantOf(single.actor, "pilot")).has("missilesMiss");
    lines.push(V(shaken ? "fire.shaken" : "fire.comesRound", { penalty: under(vehicle, "missileSteady") ? 0 : rule.lockedAgain, name: single?.name ?? "" }));
    const from = craftToken(vehicle), pending = { id: foundry.utils.randomID(8), vehicle: vehicle.uuid, weapon: weapon.id, bonus: total - natural - shot.recurring, band: how.band, gunner: g.actor?.uuid ?? "", message: message.id, from: from ? at(from) : null, targets: single ? [at(single)] : [] };
    // In a fight it is on the map and in the turn order until then; out of one, its second attack is a button.
    if ( shaken ) flyBy(from, single);
    else if ( !(await holdLock(pending)) ) {
      flyBy(from, single);
      await vehicle.setFlag(ID, "missiles", [...(vehicle.flags?.[ID]?.missiles ?? []), pending]);
      await Msg().create({ speaker: speakerOf(vehicle), content: `<div class="saga-card-buttons"><button type="button" data-saga-vehicle-missile="${pending.id}">${escape(V("fire.secondPass"))}</button></div>`, flags: { [ID]: { vehicleMissile: vehicle.uuid } } });
    }
  }
  const up = !!again && aloft(again.id), way = (w.guided && single && !up) ? course(craftToken(vehicle), single) : null;
  if ( way && (v.hit === false) && (!locked || again) ) flyBy(craftToken(vehicle), single);
  // A hit: it holds just short of its target until the damage is rolled, for whoever may still answer it (module/missiles.mjs).
  const flight = ((v.hit === false) || !(up || way)) ? null : { id: again?.id ?? foundry.utils.randomID(8), up, ...way };
  if ( again && !v.hit ) lines.push(V("fire.selfDestructs"));
  if ( wv.counted ) lines.push(V("fire.left", { left: weapon.system.ammoLeft, what: w.ammoType || weapon.name }));
  // "I Have You Now": a hit that also beats Fortitude Defense pushes the target down the condition track once it hurts it.
  const eyed = [...vehicle.effects].find(e => e.active && e.flags?.[ID]?.pushes && (e.flags[ID].pushes === single?.actor.uuid));
  const push = !!eyed && v.hit && (total > (single.actor.system.defenses?.fortitude?.total ?? Infinity));
  // An enemy craft's fire support: a hit brings bonus hit points, once a turn.
  const cheer = v.hit ? under(vehicle, "bonusHpOnHit") : null, turn = `${game.combat?.round ?? 0}.${game.combat?.turn ?? 0}`;
  if ( cheer && (vehicle.flags?.[ID]?.cheered !== turn) ) {
    await vehicle.update({ "system.hp.temp": Math.max(vehicle.system.hp.temp ?? 0, cheer.flags[ID].amount), [`flags.${ID}.cheered`]: turn });
    lines.push(V("fire.cheered", { amount: cheer.flags[ID].amount, what: cheer.name }));
  }
  if ( (natural === 20) && g.has("tacticalGenius") && g.actor ) { await g.actor.setFlag(ID, "maneuversBack", true); lines.push(V("maneuver.natural20")); }
  // What one attack uses up of the craft's own effects.
  const used = [...vehicle.effects].filter(e => (e.flags?.[ID]?.endsOn === "attack") && (!e.flags[ID].aimedAt || (e.flags[ID].aimedAt === single?.actor.uuid))).map(e => e.id);
  if ( used.length ) await vehicle.deleteEmbeddedDocuments("ActiveEffect", used);
  // What the card needs for the damage: which rolls it offers, and who is in the area with what share.
  const kinds = (w.tractor || w.bores || w.snares || unburst) ? [] : (v.crit && !shares.length && isUnit(single?.actor)) ? ["crit"] : ["hit", ...((shares.length || !(v.crit || (single === null && natural === 20))) ? [] : ["crit"])];
  const was = message.flags?.[ID]?.roll?.card ?? {};
  await message.update({
    [`flags.${ID}.roll.card.outcome`]: [...(was.outcome ?? []), ...lines], [`flags.${ID}.roll.card.crit`]: single ? v.crit : !!was.crit,
    [`flags.${ID}.roll.area`]: shares.length ? shares : null,
    [`flags.${ID}.vehicleShot`]: { vehicle: vehicle.uuid, weapon: weapon.id, gunner: g.actor?.uuid ?? "", extra, guns: how.guns, every: everyFor(single), crit: v.crit, critTimes: critTimes(g, weapon, single), shares, kinds, tractor: !!w.tractor, flight,
      lessDR: shot.lessDR ?? 0, lessThreshold: shot.lessThreshold ?? 0,
      dice: shot.dice, bonus: shot.damage + (((trade > 0) && (focus === single?.actor.uuid)) ? trade * 2 : 0), notes: shot.notes, bigger: !!under(vehicle, "biggerDice"), heavy: g.has("heavyHitter"),
      extraStep: g.has("systemHit") ? 1 : 0, ignoresShield: !!strike?.ignoresShield || !!w.ignoresShield, shieldPierce: w.shieldPierce ?? 0, shieldWear: w.shieldWear ?? 0, halfPastShield: !!w.halfPastShield, penetration: Math.max(w.penetration ?? 0, how.pierce ? (w.pierce?.penetration ?? 0) : 0), ignoreDR: throughArmor(vehicle, single?.actor), strike: strike?.tiers?.length ? { name: strike.name, tiers: strike.tiers } : null, push,
      autofire: how.autofire || !!how.line, joins: shot.joins && !!single, wearsShield: w.wearsShield ?? 0, collides: strike?.collides ? { target: single?.actor.uuid ?? "" } : null,
      targets: (single ? [single] : struck).map(at) }
  });
  // What a hit with it does by itself: a borer fastens to the hull, a snare takes hold. And what using it costs the craft.
  if ( v.hit && single && !again ) {
    if ( w.bores && isVehicle(single.actor) ) await fasten(vehicle, weapon, single);
    if ( w.snares ) await snare(vehicle, weapon, single);
  }
  if ( !again ) await drainPower(vehicle, weapon);
  return message;
}

/* -------------------------------------------- */
/*  Damage                                      */
/* -------------------------------------------- */

/** The damage of a shot: its roll, and the words of what made it. */
async function damageOf(vehicle, weapon, shot, { crit = false, margin = null } = {}) {
  const w = armed(weapon), wv = weaponView(vehicle, weapon);
  // By how far it beat the defense: what a gunner's maneuver adds, and Heavy Hitter's.
  const tier = (shot.strike && (margin !== null)) ? tierAt(shot.strike.tiers, margin) : null;
  const heavy = (shot.heavy && (margin > 0)) ? Math.floor(margin / R().heavyHitter) : 0;
  const plain = groupDamage(vehicle, weapon), base = shot.bigger ? biggerDice(plain) : plain, dice = moreDice(base, (shot.extra ?? 0) + (shot.dice ?? 0) + (tier?.dice ?? 0));
  if ( !foundry.dice.Roll.validate(dice) ) return null;
  // Everything is added before the multiplier. A critical hit multiplies the result once more.
  const bonus = wv.bonus + (shot.bonus ?? 0) + heavy, times = w.multiplier * (crit ? (shot.critTimes ?? 2) : 1);
  const die = await new foundry.dice.Roll(`(${dice} + @bonus) * @times`, { bonus, times }).evaluate();
  return { die, dice, bonus, times, drains: tier?.shield ?? 0, total: Math.max(1, die.total), types: [w.damageType, ...(w.ion ? ["ion"] : [])].filter(Boolean), kind: w.ion ? "ion" : "",
    notes: [V("fire.damageHow", { dice, bonus: signed(bonus), times }), ...(shot.notes ?? []), ...(heavy ? [V("fire.heavy", { bonus: signed(heavy) })] : []), ...(tier?.text ? [`${shot.strike.name}: ${tier.text}`] : [])] };
}

/** Roll the damage of a shot from its chat card. */
export async function rollShotDamage(shot, how, message) {
  const vehicle = lookup(shot.vehicle), weapon = vehicle?.items.get(shot.weapon);
  if ( !weapon ) return ui.notifications.warn(V("weaponGone"));
  if ( !vehicle.isOwner ) return ui.notifications.warn(V("notYours", { name: vehicle.name }));
  const r = message?.flags?.[ID]?.roll;
  if ( r?.damageRoll ) return;
  // (From what the card says now: a reroll or a Force Point may have raised it.)
  const margin = (r?.verdict?.kind === "attack") ? r.total - r.verdict.defense : null;
  const extra = (margin !== null) ? batteryHits(r.total, r.verdict.defense, shot.guns ?? 1, shot.every) : (shot.extra ?? 0);
  const d = await damageOf(vehicle, weapon, { ...shot, extra }, { crit: how === "crit", margin });
  if ( !d ) return ui.notifications.warn(game.i18n.format("SAGA.Roll.NoDamage", { weapon: weapon.name }));
  // In an area each takes its own share: all of it, half of it, or none.
  const area = shareRows(await groupDice(r?.area ?? shot.shares, d.dice, d.times), d.total);
  const damageRoll = { total: d.total, formula: d.die.formula, crit: how === "crit", whole: (how === "crit") && (shot.critTimes === 1), types: d.types, kind: d.kind, notes: d.notes };
  // (Penetration: so much of the damage reduction and of the Shield Rating it goes through as if they were not there.)
  const damage = { total: d.total, ignoreDR: !!shot.ignoreDR, ...(((shot.penetration ?? 0) + (shot.lessDR ?? 0)) ? { lessDR: (shot.penetration ?? 0) + (shot.lessDR ?? 0) } : {}), ...((shot.penetration || shot.shieldPierce) ? { lessShield: Math.max(shot.penetration ?? 0, shot.shieldPierce ?? 0) } : {}), ...(shot.shieldWear ? { shieldWear: shot.shieldWear } : {}), ...(shot.halfPastShield ? { halfPastShield: true } : {}), ...(shot.lessThreshold ? { lessThreshold: shot.lessThreshold } : {}), kind: d.kind, types: d.types, area, actor: vehicle.uuid, when: shot.autofire ? ["autofire"] : [], targets: area.length ? [] : (shot.targets ?? []), ...(shot.joins ? { joins: true } : {}) };
  const changes = { [`flags.${ID}.roll.damageRoll`]: damageRoll, [`flags.${ID}.damage`]: damage, ...(d.drains ? { [`flags.${ID}.vehicleShot.drains`]: d.drains } : {}) };
  // Into the shot's own card.
  if ( message?.canUserModify(game.user, "update") ) {
    foundry.audio.AudioHelper.play({ src: CONFIG.sounds.dice });
    return message.update({ rolls: [...message.rolls.map(x => x.toJSON()), d.die.toJSON()], ...changes });
  }
  const title = V(how === "crit" ? "fire.critCard" : "fire.damageCard", { weapon: weapon.name, vehicle: vehicle.name });
  return d.die.toMessage({ speaker: speakerOf(vehicle), flavor: escape(title),
    flags: { [ID]: { roll: { actor: vehicle.uuid, item: null, name: title, total: null, natural: 0, verdict: null, damageKinds: [], history: [],
      card: { title, sub: vehicle.name, damageOnly: true, lines: [], notes: [], remember: [] }, damageRoll }, damage, vehicleShot: { ...shot, drains: d.drains } } } });
}

/**
 * A launcher that lays mines: one is put down on the square picked on the map, armed, for everyone to run into. What a mine is, is the hazard
 * the launcher names (its attack, damage, squares and what sets it off); explosives.mjs keeps it on the map and sets it off.
 */
export async function layMine(vehicle, weapon, view = vehicleView(vehicle), from = null) {
  const w = weapon.system, wv = weaponView(vehicle, weapon, view, from), g = wv.gunner;
  if ( wv.blocked && !["dogfight", "allFired"].includes(wv.blocked) ) { ui.notifications.warn(V(`blocked.${wv.blocked}`)); return null; }
  const hazard = await fromUuid(w.lays).catch(() => null);
  if ( hazard?.type !== "hazard" ) { ui.notifications.warn(V("mine.none", { name: weapon.name })); return null; }
  if ( !canvas?.ready ) return null;
  if ( wv.counted && (w.ammoLeft < 1) ) { ui.notifications.warn(V("fire.tooFew", { left: w.ammoLeft, uses: 1, what: w.ammoType || weapon.name })); return null; }
  const { placeHazard, plain } = await import("./hazards.mjs"), h = plain(hazard);
  if ( w.laysSparing ) h.system.sparesSetter = true;
  const area = await placeHazard({ ...h.system, area: h.system.area || "square" }, "");
  if ( !area ) return null;
  const who = g.actor ?? (from ? (await import("./maneuvers.mjs")).seatOf(vehicle, from) : null);
  if ( who && !(await takeAction(who, w.laysAction || "swift", { what: `${weapon.name} (${vehicle.name})` })) ) return null;
  const id = await relay("explosiveLay", { scene: canvas.scene.id, item: "", count: 1, detonator: "", by: "own", explosive: { hazard: h, area, centre: area.centre ?? area.origin, by: "own", seconds: 0, count: 1, level: canvas.level?.id ?? "",
    state: "armed", end: null, dc: SAGA.charges.disarm, setDc: 0, setter: g.actor?.uuid ?? vehicle.uuid, setterName: vehicle.name, side: craftToken(vehicle)?.disposition ?? null, safe: false, breach: false, ground: "", place: { times: 1, ignoreDR: false }, seen: craftToken(vehicle)?.disposition === CONST.TOKEN_DISPOSITIONS.FRIENDLY } });
  if ( typeof id !== "string" ) return null;
  if ( wv.counted ) await weapon.update({ "system.ammoLeft": Math.max(0, w.ammoLeft - 1) });
  await noteFired(weapon, 1);
  return Msg().create({ speaker: speakerOf(vehicle), content: `<p>${escape(V("mine.laid", { name: vehicle.name, mine: hazard.name }))}</p>`, whisper: (craftToken(vehicle)?.disposition === CONST.TOKEN_DISPOSITIONS.FRIENDLY) ? [] : Msg().getWhisperRecipients("GM").map(u => u.id) });
}

/** A tractor beam that has hit, or that holds its target: opposed grapple checks. */
export async function tractorGrapple(vehicle, target, holding = false, weapon = null) {
  if ( !isVehicle(target) ) return ui.notifications.warn(V("tractor.noTarget"));
  const w = weapon?.system ?? {}, whole = vehicleView(vehicle).grapple;
  const mine = (w.grappleHalf ? Math.floor(whole / 2) : whole) + (holding ? (w.grappleHold ?? 0) : 0), theirs = vehicleView(target).grapple;
  const a = await new foundry.dice.Roll("1d20 + @bonus", { bonus: mine }).evaluate();
  const b = await new foundry.dice.Roll("1d20 + @bonus", { bonus: theirs }).evaluate();
  const won = a.total > b.total, sizes = Object.keys(SAGA.vehicleSizes);
  const smaller = sizes.indexOf(target.system.size) <= sizes.indexOf(vehicle.system.size);
  const pull = (vehicle.system.scale === "starship") ? R().tractor.pullStarship : R().tractor.pull;
  const lines = [V("tractor.theirs", { name: target.name, total: b.total }), V(won ? (smaller ? "tractor.held" : "tractor.heldBigger") : (holding ? "tractor.slips" : "tractor.fails"), { name: target.name, pull: squaresText(pull) })];
  await a.toMessage({ speaker: speakerOf(vehicle), flavor: `${escape(V("tractor.check", { name: vehicle.name, target: target.name }))}<ul class="saga-roll-notes">${lines.map(l => `<li>${escape(l)}</li>`).join("")}</ul>`
    + ((won && smaller) ? `<div class="saga-card-buttons"><button type="button" data-saga-vehicle-pull="1">${escape(V("tractor.pull", { name: target.name, pull: squaresText(pull) }))}</button></div>` : ""),
    flags: { [ID]: (won && smaller) ? { vehiclePull: { holder: vehicle.uuid, target: target.uuid, pull } } : {} } });
  return change(target, { "system.state.heldBy": won ? vehicle.uuid : "" });
}

/** A craft held by a tractor beam is drawn so many squares toward the one holding it, no nearer than alongside. */
export async function tractorPull({ holder, target, pull }) {
  const from = craftToken(fromUuidSync(holder)), them = craftToken(fromUuidSync(target));
  if ( !from || !them || (from.parent !== them.parent) ) return ui.notifications.warn(V("tractor.noTarget"));
  if ( fromUuidSync(target)?.system.state?.heldBy !== holder ) return ui.notifications.warn(V("tractor.notHeld", { name: them.name }));
  const to = nearer(them, from, pull, from.parent.grid.size);
  await relay("pushToken", { uuid: them.uuid, x: to.x, y: to.y });
  return say(fromUuidSync(holder), V(to.alongside ? "tractor.alongside" : "tractor.pulled", { name: them.name, n: squaresText(to.steps) }));
}

/** Where a token stands after so many squares toward another, no nearer than alongside. (x and y in pixels, width and height in squares.) */
export function nearer(them, from, squares, g) {
  const dx = Math.sign(from.x - them.x), dy = Math.sign(from.y - them.y);
  const room = { x: Math.max(0, Math.round((Math.abs(from.x - them.x) - (dx > 0 ? them.width : from.width) * g) / g)), y: Math.max(0, Math.round((Math.abs(from.y - them.y) - (dy > 0 ? them.height : from.height) * g) / g)) };
  const steps = Math.min(squares, Math.max(room.x, room.y)), by = { x: Math.min(steps, room.x), y: Math.min(steps, room.y) };
  return { x: them.x + (dx * by.x * g), y: them.y + (dy * by.y * g), steps, alongside: (by.x === room.x) && (by.y === room.y) };
}

/* -------------------------------------------- */
/*  A shot somebody may take now                */
/* -------------------------------------------- */

/** One of the weapons fired from a seat: the only one, or the one chosen. Null: none, or called off. */
export async function pickWeapon(vehicle, station, title, spreads = false) {
  const list = systemsOf(vehicle).filter(i => (i.system.category === "weapon") && i.system.damage && firesFrom(vehicle, i, station) && !i.flags?.[ID]?.out && ![...vehicle.effects].some(e => e.active && (e.flags?.[ID]?.disables?.item === i.id)) && (!spreads || i.system.autofire));
  if ( !list.length ) { ui.notifications.warn(V(spreads ? "refuse.noAutofire" : "refuse.noWeapon")); return null; }
  if ( list.length === 1 ) return list[0];
  const id = await foundry.applications.api.DialogV2.prompt({ window: { title, icon: "fa-solid fa-crosshairs" }, classes: ["saga", "saga-roll-window"], rejectClose: false,
    content: `<div class="saga-roll-dialog"><div class="chips set">${list.map((i, n) => `<label class="saga-chip"><input type="radio" name="weapon" value="${i.id}"${n ? "" : " checked"}><span>${escape(i.name)}</span></label>`).join("")}</div></div>`,
    ok: { label: V("fire.choose"), callback: (event, button) => button.form.elements.weapon.value } });
  return list.find(i => i.id === id) ?? null;
}

/** An answer from a craft's guns by one aboard it: the weapon is picked, whoever brought it on is targeted, at no action. */
export async function answerFire(actor, other, strike) {
  const craft = actor.flags?.[ID]?.vehicle ? await fromUuid(actor.flags[ID].vehicle) : null, at = other ? craftToken(other) : null;
  if ( !craft ) return ui.notifications.warn(game.i18n.format("SAGA.Trigger.noCraft", { name: actor.name }));
  const view = vehicleView(craft), seat = craft.system.stations.find(st => (st.actor === actor.uuid) && (st.role === "gunner")) ?? craft.system.stations.find(st => st.actor === actor.uuid);
  const weapon = await pickWeapon(craft, seat, strike.name);
  if ( !weapon ) return null;
  at?.object?.setTarget(true, { releaseOthers: true });
  return fireWeapon(craft, weapon, view, { from: seat, strike: { dice: 0, ...strike, free: true } });
}

/**
 * A message with a button for each shot that may be taken now, at no action.
 * @param {Actor} vehicle   The craft it is fired from
 * @param {string} text
 * @param {object[]} shots  { station, target (a token document), name (what gives it), attack, ignoresShield, opportunity }
 */
export function offerShots(vehicle, text, shots) {
  const list = shots.map(s => ({ ...s, vehicle: vehicle.uuid, target: at(s.target) }));
  const who = s => lookup(vehicle.system.stations.find(st => st.id === s.station)?.actor)?.name ?? vehicle.name;
  return Msg().create({ speaker: speakerOf(vehicle), flags: { [ID]: { shotOffers: list } }, content: `<div class="saga-effect-card"><p>${escape(text)}</p>${
    list.map((s, i) => `<button type="button" data-saga-shot-offer="${i}"><i class="fa-solid fa-crosshairs" inert></i> ${escape(V("fire.offered", { name: who(s) }))}</button>`).join("")}</div>` });
}

/** One of those shots is taken: a weapon of that seat, at the one it was offered against. */
async function takeShot(message, index) {
  const o = message.flags?.[ID]?.shotOffers?.[index], vehicle = lookup(o?.vehicle), station = vehicle?.system.stations.find(st => st.id === o.station), target = tokenAt(o?.target), gunner = lookup(station?.actor);
  if ( !station || !target || o.done ) return;
  if ( !vehicle.isOwner || (gunner && !gunner.isOwner) ) return ui.notifications.warn(V("notYours", { name: gunner?.name ?? vehicle.name }));
  target.object?.setTarget(true, { releaseOthers: true });
  const weapon = await pickWeapon(vehicle, station, o.name);
  const shot = weapon ? await fireWeapon(vehicle, weapon, vehicleView(vehicle), { from: station, strike: { name: o.name, attack: o.attack ?? 0, dice: 0, ignoresShield: !!o.ignoresShield, free: true } }) : null;
  if ( !shot ) return;
  if ( o.opportunity && gunner?.system.rules ) { const { useOpportunity } = await import("./threat.mjs"); for ( const line of await useOpportunity(gunner, { opportunity: true }) ) ui.notifications.info(line); }
  return relay("shotTaken", { message: message.id, index });
}

/** What is left of a Shield Rating after a weapon that only wears shields down: so much less once its damage gets past it. */
export const wornShield = (rating, amount, by, { living = false, autofire = false } = {}) => ((amount > rating) && !(living && !autofire)) ? Math.max(0, rating - by) : rating;

/** A weapon that hurts nothing but shields (a dovin basal) hits a craft. */
export async function wearShield(actor, amount, by, { autofire = false } = {}) {
  const s = actor.system.shield, gen = s?.item ? actor.items.get(s.item) : null, rating = s?.rating ?? 0;
  const now = wornShield(rating, amount, by, { living: hasRule(actor, "livingShield"), autofire });
  if ( gen && (now < rating) ) await gen.update({ "system.shieldCurrent": Math.max(0, gen.system.shieldCurrent - (rating - now)) });
  return say(actor, V((now < rating) ? "fire.wornShield" : "fire.heldShield", { name: actor.name, rating: now }));
}

/** A locked missile that missed comes round again: the same attack bonus at a penalty, with no action. */
export async function secondPass(vehicle, pending) {
  const weapon = vehicle.items.get(pending.weapon);
  if ( !weapon ) return ui.notifications.warn(V("weaponGone"));
  await vehicle.setFlag(ID, "missiles", (vehicle.flags?.[ID]?.missiles ?? []).filter(m => m.id !== pending.id));
  return fireWeapon(vehicle, weapon, vehicleView(vehicle), { again: pending });
}

/* -------------------------------------------- */
/*  Every battery at once                       */
/* -------------------------------------------- */

/** The weapons a capital ship's own crew fires: those no seated character has. */
export function crewWeapons(vehicle, view = vehicleView(vehicle)) {
  const station = { id: "", role: "gunner", label: "", actor: "" };
  return systemsOf(vehicle).filter(i => (i.system.category === "weapon") && !i.system.tractor && i.system.damage).map(weapon => {
    const seats = vehicle.system.stations.filter(st => st.actor && (st.role === "gunner") && ((st.id === weapon.system.station) || (st.label && (st.label === vehicle.system.stations.find(x => x.id === weapon.system.station)?.label))));
    const wv = weaponView(vehicle, weapon, view, null, station), all = Math.max(1, weapon.system.quantity ?? 1);
    const left = shotsLeft(weapon, true) ?? all;
    return { weapon, wv, left: Math.max(0, Math.min(left, all - seats.length)), all };
  }).filter(x => x.all);
}

/** The window a whole ship fires from: its batteries against whoever is targeted. */
export async function openBroadside(vehicle) {
  if ( !vehicle.isOwner ) return ui.notifications.warn(V("notYours", { name: vehicle.name }));
  const { BroadsideWindow } = await import("./broadside.mjs");
  return new BroadsideWindow(vehicle).render({ force: true });
}

/**
 * Fire a whole plan: so many of each weapon at each target.
 * @param {Actor} vehicle
 * @param {{weapon: string, target: {scene, token}, n: number, spread: boolean}[]} plan
 */
export async function fireAll(vehicle, plan) {
  const view = vehicleView(vehicle), mine = craftToken(vehicle), list = crewWeapons(vehicle, view), rows = [], rolls = [];
  const given = vehicle.flags?.[ID]?.aid ?? null, helped = new Set();
  for ( const p of plan ) {
    const entry = list.find(x => x.weapon.id === p.weapon), target = tokenAt(p.target);
    if ( !entry || !target || entry.wv.blocked ) continue;
    const { weapon, wv } = entry, w = armed(weapon), g = wv.gunner, dead = groundOf(vehicle, w, target).out, behind = coverOn(vehicle, target);
    if ( dead ) { ui.notifications.warn(V("refuse.uselessThere", { weapon: weapon.name, what: dead })); if ( !game.user.isGM ) continue; }
    // No more of them than there are rounds for.
    const shots = Math.min(p.n, entry.left, wv.counted ? Math.floor(w.ammoLeft / w.shotsEach) : Infinity);
    const distance = (mine?.parent === target.parent) ? squaresApart({ ...mine._source, width: mine.width, height: mine.height }, { ...target._source, width: target.width, height: target.height }, mine.parent.grid.size) : null;
    const reached = rangeBand(distance, wv.ranges);
    const capital = !!view.size.capital && !w.pointDefense && (isUnit(target.actor) || !(SAGA.vehicleSizes[target.actor.system.size]?.threshold >= SAGA.vehicleSizes.colossal.threshold));
    const shooter = aiderOf(vehicle, g, wv.station, true), aid = aidFor(given, shooter);
    if ( aid && shots ) helped.add(shooter);
    const how = { band: (reached === null) ? 0 : (reached < 0) ? 3 : reached, guns: wv.guns, capital, spread: p.spread, distance, aid };
    for ( let k = 0; k < shots; k++ ) {
      const shot = shotNumbers(vehicle, weapon, wv, target, how), bonus = wv.attack.total + shot.fixed.reduce((sum, f) => sum + f.value, 0);
      const die = await new foundry.dice.Roll("1d20 + @bonus", { bonus }).evaluate(), natural = die.dice[0]?.total ?? 0;
      rolls.push(die);
      if ( shot.caught ) await openingSpent(target, g.actor ?? vehicle);
      const v = verdict(die.total, natural, target, { critRange: shot.critRange, capital, cover: COVER_BONUS[behind] ?? 0, caught: shot.caught }), every = everyFor(target);
      const extra = (v.hit && !p.spread) ? batteryHits(die.total, v.defense, wv.guns, every) : 0;
      const share = p.spread ? shareFor(target, die.total, natural, behind).share : v.hit ? "full" : "none";
      let amount = 0, formula = "";
      if ( share !== "none" ) {
        const d = await damageOf(vehicle, weapon, { dice: shot.dice, bonus: shot.damage, notes: [], extra, critTimes: critTimes(g, weapon, target), bigger: !!under(vehicle, "biggerDice") }, { crit: v.crit && !p.spread });
        if ( d ) { rolls.push(d.die); amount = shareRows(p.spread ? await groupDice([{ ...at(target), share }], d.dice, d.times) : [{ share }], d.total)[0].amount; formula = `(${d.dice}${d.bonus ? ` ${signed(d.bonus)}` : ""}) ×${d.times}`; }
      }
      rows.push({ ...at(target), name: target.name, weapon: weapon.name, weaponId: weapon.id, total: die.total, natural, bonus, defense: v.defense, hit: v.hit, crit: v.crit && !p.spread, extra, share, amount, formula, area: !!p.spread,
        kind: w.ion ? "ion" : "", types: [w.damageType, ...(w.ion ? ["ion"] : [])].filter(Boolean), ignoreDR: throughArmor(vehicle, target.actor), applied: false, negated: false });
    }
    if ( shots ) await noteFired(weapon, shots);
    if ( wv.counted ) await weapon.update({ "system.ammoLeft": Math.max(0, w.ammoLeft - (shots * w.shotsEach)) });
  }
  if ( !rows.length ) return null;
  // (Fired together: what helped any of them is gone; aid for the crew's other checks stays.)
  if ( helped.size === 1 ) await useAid(vehicle, [...helped][0]);
  else if ( helped.size ) await vehicle.update({ [`flags.${ID}.aid`]: { attack: 0, dice: 0, ...(given.from ? { from: Object.fromEntries(Object.keys(given.from).map(key => [`-=${key}`, null])) } : {}) } });
  return Msg().create({ speaker: speakerOf(vehicle), rolls: rolls.map(r => r.toJSON()), sound: CONFIG.sounds.dice, content: `<p>${escape(V("broadside.title"))}</p>`, flags: { [ID]: { broadside: { vehicle: vehicle.uuid, rows } } } });
}

/** A broadside's card: its rows by target, each with its own Apply. */
function drawBroadside(message, html) {
  // (Rolled out of this viewer's sight, a blind roll: nothing is added that would tell of it.)
  if ( message.isContentVisible === false ) return;
  const b = message.flags?.[ID]?.broadside, body = html.querySelector(".message-content");
  if ( !b || !body ) return;
  const gm = game.user.isGM, C = key => game.i18n.localize(`SAGA.Card.${key}`), vehicle = lookup(b.vehicle);
  const groups = new Map();
  b.rows.forEach((r, i) => { const key = `${r.scene}.${r.token}`; if ( !groups.has(key) ) groups.set(key, []); groups.get(key).push({ ...r, i }); });
  const line = r => {
    const mine = tokenAt(r)?.actor?.isOwner, struck = (r.share !== "none") && !r.negated;
    const word = r.negated ? V("fire.negatedShort") : r.crit ? C("crit") : (r.share === "half") ? game.i18n.localize("SAGA.Area.share.half") : struck ? C("hit") : C("miss");
    return `<div class="sc-row${r.applied ? " is-done" : ""}"><b data-tooltip="${escape(r.formula)}">${escape(r.weapon)}</b><span class="${struck ? "good" : "bad"}">${r.total} · ${escape(word)}${r.extra && struck ? ` <small>+${r.extra}</small>` : ""}${gm && (r.defense !== null) ? ` <small>${r.defense}</small>` : ""}${struck ? ` · ${r.amount}` : ""}</span>
      ${struck && mine && !r.applied ? `<button type="button" class="sc-key" data-saga-salvo="${r.i}">${C("apply")}</button>` : ""}</div>`;
  };
  const left = b.rows.some(r => (r.share !== "none") && !r.negated && !r.applied && tokenAt(r)?.actor?.isOwner);
  html.classList.remove("saga-note-message"); html.classList.add("saga-card-message");
  body.innerHTML = `<div class="saga-card"><header class="sc-head"><b>${escape(V("broadside.title"))}</b><small>${escape(vehicle?.name ?? "")}</small></header>
    ${[...groups.values()].map(list => `<p class="sc-l">${escape(list[0].name)}</p><div class="sc-rows">${list.map(line).join("")}</div>`).join("")}
    ${left ? `<div class="sc-apply"><button type="button" class="sc-main" data-saga-salvo="all">${C("applyAll")}</button></div>` : ""}</div>`;
  for ( const button of body.querySelectorAll("[data-saga-salvo]") ) button.addEventListener("click", async () => {
    button.disabled = true;
    const which = (button.dataset.sagaSalvo === "all") ? b.rows.map((r, i) => i) : [Number(button.dataset.sagaSalvo)];
    const done = [];
    for ( const i of which ) {
      const r = b.rows[i], actor = tokenAt(r)?.actor;
      if ( !actor?.isOwner || r.applied || r.negated || (r.share === "none") || !r.amount ) continue;
      // Each hit meets the shields by itself.
      await applyDamageTo(actor, r.amount, { kind: r.kind, types: r.types, ignoreDR: r.ignoreDR, inArea: !!r.area, whole: r.crit && isUnit(actor), attackers: [b.vehicle], source: { actor: b.vehicle, item: null, weapon: r.weaponId, message: message.id } });
      done.push(i);
    }
    if ( done.length ) await relay("shotChanged", { message: message.id, rows: done.map(i => ({ i, change: { applied: true } })) });
  });
}

/* -------------------------------------------- */
/*  Focused Fire                                */
/* -------------------------------------------- */

/** A capital ship gives up its attacks to fill a block of space with one weapon's fire. */
export async function focusedFire(vehicle) {
  const view = vehicleView(vehicle), n = R().focus[vehicle.system.size], mine = craftToken(vehicle);
  if ( !n ) return ui.notifications.warn(V("refuse.focusCapital"));
  if ( !mine || !canvas?.ready ) return ui.notifications.warn(V("refuse.noToken"));
  const list = crewWeapons(vehicle, view).filter(x => ["laserCannon", "turbolaser", "ionCannon", "pointDefense"].includes(x.weapon.system.range) && !x.wv.blocked);
  if ( !list.length ) return ui.notifications.warn(V("refuse.focusWeapon"));
  const id = (list.length === 1) ? list[0].weapon.id : await foundry.applications.api.DialogV2.prompt({ window: { title: V("act.focusedFire"), icon: "fa-solid fa-burst" }, classes: ["saga", "saga-attack", "saga-roll-window"], rejectClose: false,
    content: `<div class="saga-roll-dialog"><div class="chips set">${list.map((x, i) => `<label class="saga-chip"><input type="radio" name="weapon" value="${x.weapon.id}"${i ? "" : " checked"}><span>${escape(x.weapon.name)}<small>${signed(x.wv.attack.total)}</small></span></label>`).join("")}</div></div>`,
    ok: { label: V("fire.choose"), callback: (event, button) => button.form.elements.weapon.value } });
  const entry = list.find(x => x.weapon.id === id);
  if ( !entry ) return;
  const squares = await paintBlock({ n, hint: V("fire.focusPaint", { n }) });
  if ( !squares ) return;
  const space = { i: Math.min(...squares.map(q => q.i)), j: Math.min(...squares.map(q => q.j)), w: n, h: n }, distance = Math.max(1, apart(spaceIn(mine), space));
  const reached = rangeBand(distance, entry.wv.ranges), band = (reached === null) ? 0 : reached;
  if ( band < 0 ) return ui.notifications.warn(V("fire.outOfRange"));
  const captain = occupantOf(vehicle, "commander");
  if ( captain && !(await takeAction(captain, "standard", { what: `${V("act.focusedFire")} (${vehicle.name})` })) ) return;
  const shot = shotNumbers(vehicle, entry.weapon, entry.wv, null, { band, guns: entry.wv.guns });
  const die = await new foundry.dice.Roll("1d20 + @bonus", { bonus: entry.wv.attack.total + shot.fixed.reduce((sum, f) => sum + f.value, 0) }).evaluate();
  const good = (die.dice[0].total !== 1) && ((die.dice[0].total === 20) || (die.total >= R().focus.defense));
  await die.toMessage({ speaker: speakerOf(vehicle), flavor: `${escape(V("act.focusedFire"))}: ${escape(entry.weapon.name)}<p class="saga-banner">${escape(V(good ? "fire.focusOn" : "fire.focusOff", { n }))}</p>` });
  if ( good ) return markSquares(vehicle, { scene: mine.parent.id, squares, total: die.total, natural: die.dice[0].total, weapon: entry.weapon.id, dice: shot.dice, bonus: shot.damage, ground: shot.ground });
  return vehicle.setFlag(ID, "holdFire", true);
}

/**
 * What a roll made before is worth against one craft: all that a plain shot at it would have and the roll had not, and the cover it is behind.
 * @returns {{less: {label: string, value: number}[], shelter: number}}
 */
export function focusAgainst(vehicle, weapon, token, counted = 0) {
  const w = armed(weapon), them = token.actor, size = SAGA.vehicleSizes, less = [], add = (label, value) => { if ( value ) less.push({ label, value }); };
  const ground = groundOf(vehicle, w, token), when = [...craftWhen(vehicle, { role: "gunner", target: them, weapon }), "ranged", ...(w.damageType ? [w.damageType] : [])];
  if ( hasRule(vehicle, "archaic") && !hasRule(them, "archaic") ) add(V("tpl.archaic"), -2);
  if ( size[vehicle.system.size]?.capital && !w.pointDefense && slight(them) ) add(V("part.capital"), R().capitalPenalty);
  add(ground.name, Math.min(0, ground.less - counted));
  for ( const n of againstMe(them, vehicle, when).notes ) add(n.label, n.value);
  return { less, shelter: COVER_BONUS[coverOn(vehicle, token)] ?? 0 };
}

/** A craft's turn has ended inside Focused Fire: it takes the weapon's damage, half of it if the roll does not beat its defense. */
export async function endInFocus(token) {
  if ( !token?.actor || !isVehicle(token.actor) ) return;
  for ( const vehicle of underFocus(token) ) {
    if ( vehicle === token.actor ) continue;
    const f = vehicle.flags[ID].focus, weapon = vehicle.items.get(f.weapon);
    if ( !weapon ) continue;
    const { less, shelter } = focusAgainst(vehicle, weapon, token, f.ground ?? 0), total = f.total + less.reduce((sum, x) => sum + x.value, 0);
    const defense = reflexOf(token.actor) + shelter, hit = total > defense, title = `${V("act.focusedFire")}: ${weapon.name}`;
    await Msg().create({ speaker: speakerOf(vehicle), content: `<p>${escape(title)}</p>`, flags: { [ID]: {
      roll: { actor: vehicle.uuid, item: null, name: title, total, natural: f.natural, damageKinds: [], history: [], verdict: null, area: [{ ...at(token), name: token.name, share: hit ? "full" : "half", cover: "none" }],
        card: { title, sub: vehicle.name, banner: "", crit: false, lines: [...less.map(x => `${x.label} ${signed(x.value)}`), ...(shelter ? [game.i18n.format("SAGA.Cover.card", { name: token.name, level: game.i18n.localize(`SAGA.Cover.level.${coverOn(vehicle, token)}`), bonus: shelter })] : [])], notes: [], remember: [], mod: total - f.natural, dice: "1d20", attack: true, areaKind: "", outcome: [V("fire.focusEnds", { name: token.name })] } },
      vehicleShot: { vehicle: vehicle.uuid, weapon: weapon.id, gunner: "", extra: 0, guns: 1, crit: false, kinds: ["hit"], dice: f.dice, bonus: f.bonus, notes: [], shares: [], targets: [at(token)] } } } });
  }
}

/* -------------------------------------------- */
/*  Answering a hit                             */
/* -------------------------------------------- */

/** The hits lately made on these craft that can still be answered: { message, row, vehicle, label, total, crit }. */
export function incoming(vehicles, { crit = false } = {}) {
  const out = [], mine = t => vehicles.includes(tokenAt(t)?.actor);
  for ( const message of game.messages.contents.slice(-20).reverse() ) {
    const f = message.flags?.[ID], shot = f?.vehicleShot, r = f?.roll;
    if ( shot && !shot.negated && !shot.tractor ) {
      const label = r?.card?.title ?? "";
      if ( shot.targets?.length && !(r?.area ?? []).length && mine(shot.targets[0]) && (r?.verdict?.kind === "attack") && ((r.natural === 20) || ((r.natural !== 1) && (r.total >= r.verdict.defense))) && (!crit || shot.crit) )
        out.push({ message: message.id, row: null, actor: tokenAt(shot.targets[0]).actor, label, total: r.total, crit: !!shot.crit });
      if ( !crit ) (r?.area ?? []).forEach((t, i) => { if ( mine(t) && (t.share === "full") ) out.push({ message: message.id, area: i, row: null, actor: tokenAt(t).actor, label, total: r.total, crit: false }); });
    }
    (f?.broadside?.rows ?? []).forEach((row, i) => { if ( mine(row) && (row.share === "full") && !row.negated && !row.applied && (!crit || row.crit) ) out.push({ message: message.id, row: i, actor: tokenAt(row).actor, label: row.weapon, total: row.total, crit: row.crit }); });
  }
  return out;
}

/**
 * What a hit becomes when the craft's Reflex Defense rose by so much before anything came of it. Null: it hits as before.
 * @param {object} o  total, natural, defense; share of an area's row, "" for a plain attack
 */
export function outflown({ total, natural, defense, share = "" }, gain) {
  if ( !(gain > 0) || (natural === 20) || (total >= defense + gain) ) return null;
  return { defense: defense + gain, share: share ? "half" : "none" };
}

/** Its Reflex Defense went up in answer to an attack (a maneuver of the kind "reflex"): the last hit on it with no damage rolled yet is judged again. */
export async function rejudge(vehicle, name, gain) {
  if ( !(gain > 0) ) return;
  const hit = incoming([vehicle]).find(h => (h.row !== null) || !game.messages.get(h.message)?.flags?.[ID]?.damage);
  if ( hit ) return relay("shotChanged", { message: hit.message, higher: { gain, name, row: hit.row, area: hit.area ?? null, normal: reflexOf(vehicle) - gain } });
}

/** Ask which of several hits is meant. */
async function chooseHit(list, title) {
  if ( list.length < 2 ) return list[0] ?? null;
  const n = await foundry.applications.api.DialogV2.prompt({ window: { title, icon: "fa-solid fa-person-running" }, classes: ["saga", "saga-roll-window"], rejectClose: false,
    content: `<div class="saga-roll-dialog"><div class="chips set">${list.map((h, i) => `<label class="saga-chip"><input type="radio" name="hit" value="${i}"${i ? "" : " checked"}><span>${escape(h.label)}</span><small>${h.total}${(h.actor !== list[0].actor) ? ` · ${escape(h.actor.name)}` : ""}</small></label>`).join("")}</div></div>`,
    ok: { label: V("fire.choose"), callback: (event, button) => Number(button.form.elements.hit.value) } });
  return Number.isInteger(n) ? list[n] : null;
}

/** Dodge a hit (Vehicular Combat), or take the edge off a critical one (Close Scrape): a Pilot check against the attack roll. */
export async function answerHit(vehicle, crew, act, role) {
  const crit = act === "closeScrape", title = V(`act.${act}`);
  const round = game.combat?.started ? `${game.combat.id}.${game.combat.round}` : "";
  const used = vehicle.flags?.[ID]?.evaded, count = (round && (used?.round === round)) ? used.n : 0;
  const most = R().evades + ((crew.has("juke") && vehicle.system.state.defensive) ? 1 : 0);
  if ( !crit && round && (count >= most) ) return ui.notifications.warn(V("refuse.evadedAlready"));
  if ( crit && SAGA.vehicleSizes[vehicle.system.size]?.capital ) return ui.notifications.warn(V("refuse.tooLarge"));
  const list = incoming([vehicle, ...((!crit && crew.has("runInterference")) ? wingmates(vehicle).map(x => x.actor) : [])], { crit });
  if ( !list.length ) return ui.notifications.warn(V(crit ? "refuse.noCrit" : "refuse.noHit"));
  const hit = await chooseHit(list, title);
  if ( !hit ) return;
  if ( !crit && round ) await vehicle.setFlag(ID, "evaded", { round, n: count + 1 });
  const r = await crewCheck(vehicle, crew, { skill: "pilot", extra: crew.handling, dc: hit.total, title, role, use: crit ? "pilot-close-scrape" : "pilot-vehicular-combat" });
  if ( !r ) return;
  if ( r.pass ) await relay("shotChanged", (hit.row !== null) ? { message: hit.message, rows: [{ i: hit.row, change: crit ? { crit: false } : { negated: true } }], uncrit: crit } : { message: hit.message, area: hit.area ?? null, negated: !crit, uncrit: crit });
  return say(vehicle, V(r.pass ? (crit ? "did.scraped" : "did.evaded") : "did.notEvaded", { name: hit.actor.name }));
}

/* -------------------------------------------- */
/*  After a vehicle is hurt                     */
/* -------------------------------------------- */

/** What can be out of order on a craft: its systems, and its engines. */
const breakable = vehicle => systemsOf(vehicle).filter(i => ["weapon", "shield", "hyperdrive", "sensor"].includes(i.system.category) && !isRefit(i.system) && !i.flags?.[ID]?.out);

/** Knock a system out until the craft is back at the top of the condition track ("normal"), until it is repaired ("repair"), or for a while ("turn"). */
export const knockOut = (item, until) => relay("systemOut", { vehicle: item.parent.uuid, item: item.id, until });

/** Damage has been done to a craft: whatever the crews may do about it is offered on one note. Run by whoever applied it. */
async function onHurt(vehicle, r) {
  const pilot = occupantOf(vehicle, "pilot"), gunner = lookup(r.source?.gunner), shot = game.messages.get(r.source?.message)?.flags?.[ID]?.vehicleShot;
  // What does not survive such a hit (a hyperdrive ring).
  if ( r.overThreshold ) for ( const i of systemsOf(vehicle).filter(x => x.system.lostOverThreshold && !x.flags?.[ID]?.out) ) { await knockOut(i, "destroyed"); await say(vehicle, V("did.systemLost", { name: vehicle.name, system: i.name })); }
  const view = vehicleView(vehicle), has = rule => crewNumbers(vehicle, pilot).has(rule), dead = r.outcome === "dead";
  const hits = rule => !!gunner?.system.rules?.has(rule);
  // "I Have You Now" and its like: the hit that hurt it pushes it a step down.
  if ( shot?.push && !r.outcome ) { await change(vehicle, { "system.condition": Math.min(SAGA.conditionTrack.length - 1, vehicle.system.condition + 1) }); await say(vehicle, V("hurt.pushed", { name: vehicle.name })); }
  if ( hits("heavyHitter") && r.overThreshold && !r.outcome ) {
    const slower = (vehicle.system.scale === "starship") ? 1 : 2;
    await putOn(vehicle, await craftEffect({ name: ruleItem(gunner, "heavyHitter").name, text: V("hurt.reeling"), lasts: "round", from: vehicle, modifiers: [{ target: slower === 1 ? "speedStarship" : "speed", value: -slower }], more: { noFire: true } }));
  }
  const buttons = [], button = (key, label) => buttons.push(`<button type="button" data-saga-hurt="${key}">${escape(label)}</button>`);
  const surger = [...new Set(vehicle.system.stations.map(st => lookup(st.actor)).filter(a => a?.system?.rules?.has("shieldSurge")))][0];
  if ( surger && (view.shield?.own > 0) ) button("shieldSurge", V("hurt.shieldSurge"));
  if ( has("keepItTogether") && (r.steps > 0) && r.overThreshold && !r.outcome && ruleReady(pilot, "keepItTogether") ) button("keepItTogether", ruleItem(pilot, "keepItTogether").name);
  if ( has("shuntDamage") && ruleReady(pilot, "shuntDamage") && around(vehicle, 1).some(x => x.ally && isVehicle(x.actor)) ) button("shuntDamage", ruleItem(pilot, "shuntDamage").name);
  // Its damage put off to the end of the round.
  const holder = [...new Set(vehicle.system.stations.map(st => lookup(st.actor)).filter(a => a?.system?.rules?.has("holdTogether") && ((a.system.forcePoints?.value ?? 0) > 0)))][0];
  if ( holder && !SAGA.vehicleSizes[vehicle.system.size]?.capital && !vehicle.flags?.[ID]?.heldDamage && !r.source?.held && r.note ) button("holdTogether", ruleItem(holder, "holdTogether").name);
  const theirs = [];
  if ( hits("cripplingHit") && (r.steps > 0) && breakable(vehicle).length ) theirs.push(["cripplingHit", ruleItem(gunner, "cripplingHit").name]);
  // Once an encounter each, till the end of a turn: one thing aboard put out of order, or the aim at the shooter's own craft spoiled (a pilot's shot).
  const once = (rule, key) => !dead && !!shot && hits(rule) && !ruleItem(gunner, rule)?.flags?.[ID]?.uses?.[key], label = (rule, key) => `${ruleItem(gunner, rule).name}: ${V(`hurt.${key}`)}`;
  if ( once("disablingFire", "disabling") ) theirs.push(["disablingFire", label("disablingFire", "disabling")]);
  if ( once("coveringFire", "covering") && (occupantOf(lookup(shot.vehicle), "pilot") === gunner) ) theirs.push(["coveringFire", label("coveringFire", "covering")]);
  if ( once("clearsPath", "path") ) theirs.push(["clearsPath", label("clearsPath", "path")]);
  if ( hits("preservingShot") && dead ) theirs.push(["preservingShot", ruleItem(gunner, "preservingShot").name]);
  for ( const [key, label] of theirs ) button(key, label);
  if ( !buttons.length ) return;
  return Msg().create({ speaker: speakerOf(vehicle), content: `<p>${escape(V("hurt.may", { name: vehicle.name, taken: r.taken }))}</p><div class="saga-card-buttons">${buttons.join("")}</div>`,
    flags: { [ID]: { vehicleHurt: { vehicle: vehicle.uuid, note: r.note?.id ?? "", taken: r.taken, steps: r.steps, kind: r.kind ?? "", types: r.types ?? [], surger: surger?.uuid ?? "", holder: holder?.uuid ?? "", gunner: gunner?.uuid ?? "", by: shot?.vehicle ?? "" } } } });
}

/**
 * A hit of so much is made so much less after it landed: what comes back, and where. The hit came off bonus hit points first, then hit
 * points; what is taken off it is its last points, so hit points come back first and bonus hit points only for what they had absorbed.
 */
export function surgeBack(taken, less, tempWas = 0) {
  const n = Math.max(0, Math.min(less, taken)), offTemp = Math.min(taken, Math.max(0, tempWas)), hp = Math.min(n, taken - offTemp);
  return { hp, temp: n - hp };
}

/** One of those buttons. */
async function answerHurt(message, key) {
  const h = message.flags[ID].vehicleHurt, vehicle = lookup(h.vehicle), pilot = occupantOf(vehicle, "pilot"), gunner = lookup(h.gunner), surger = lookup(h.surger);
  const holder = lookup(h.holder), who = { holdTogether: holder, shieldSurge: surger, keepItTogether: pilot, shuntDamage: pilot, cripplingHit: gunner, preservingShot: gunner, disablingFire: gunner, coveringFire: gunner, clearsPath: gunner }[key];
  if ( !who?.isOwner ) return ui.notifications.warn(V("notYours", { name: who?.name ?? vehicle.name }));
  const bottom = SAGA.conditionTrack.length - 1, note = game.messages.get(h.note), was = note?.flags?.[ID]?.undo;
  if ( (h.done ?? []).includes(key) ) return;
  const done = () => relay("shotChanged", { message: message.id, hurt: [...(h.done ?? []), key] });
  switch ( key ) {
    case "holdTogether": {
      const { spendForcePoint } = await import("./forcepoints.mjs");
      if ( !note || !(await spendForcePoint(holder)) ) return;
      await relay("holdDamage", { note: h.note, vehicle: vehicle.uuid });
      await done();
      return say(vehicle, V("hurt.putOff", { name: vehicle.name }));
    }
    case "keepItTogether": await useRule(pilot, "keepItTogether"); await change(vehicle, { "system.condition": Math.max(0, vehicle.system.condition - h.steps) }); await done(); return say(vehicle, V("hurt.held", { name: vehicle.name }));
    case "shieldSurge": {
      const view = vehicleView(vehicle), gen = vehicle.items.get(view.shield?.item), most = Math.min(h.taken, gen?.system.shieldCurrent ?? 0);
      if ( !most ) return;
      const { chooseAmount, fightOf } = await import("./effects.mjs"), n = await chooseAmount(V("hurt.shieldSurge"), most, most);
      if ( !n ) return;
      await relay("systemChange", { vehicle: vehicle.uuid, item: gen.id, changes: { "system.shieldCurrent": gen.system.shieldCurrent - n } });
      // The hit is judged again with that much less: the points come back, and the step it cost if it no longer meets the threshold.
      const left = h.taken - n, spared = (h.steps > 0) && (left < (vehicle.system.threshold.total + 0)) && !!was;
      // (Given back where the hit took them: what came off bonus hit points returns as bonus hit points. And no recharging the shields
      // until a full round has gone by: marked with the round of the fight the craft is in.)
      const back = surgeBack(h.taken, n, was?.temp ?? 0), fight = fightOf(vehicle) ?? (game.combat?.started ? game.combat : null);
      await change(vehicle, { "system.hp.value": Math.min(vehicle.system.hp.max, vehicle.system.hp.value + back.hp), ...(back.temp ? { "system.hp.temp": (vehicle.system.hp.temp ?? 0) + back.temp } : {}), ...(spared ? { "system.condition": Math.min(vehicle.system.condition, was.condition) } : {}),
        [`flags.${ID}.noRecharge`]: fight ? { combat: fight.id, round: fight.round } : null });
      await done();
      return say(vehicle, V("hurt.surged", { name: vehicle.name, n, rating: gen.system.shieldCurrent }));
    }
    case "shuntDamage": {
      const near = around(vehicle, 1).filter(x => x.ally && isVehicle(x.actor));
      const hit = await chooseHit(near.map(x => ({ label: x.actor.name, total: reflexOf(x.actor), actor: x.actor })), V("hurt.shuntTo"));
      if ( !hit ) return;
      await useRule(pilot, "shuntDamage");
      const crew = crewNumbers(vehicle, pilot), c = await crewCheck(vehicle, crew, { skill: "pilot", extra: crew.handling, dc: hit.total, title: ruleItem(pilot, "shuntDamage").name, role: "pilot", use: "pilot-shunt-damage" });
      await done();
      if ( !c?.pass ) return say(vehicle, V("hurt.notShunted", { name: vehicle.name }));
      await relay("shunt", { note: h.note, to: hit.actor.uuid, amount: h.taken, kind: h.kind, types: h.types });
      return say(vehicle, V("hurt.shunted", { name: vehicle.name, other: hit.actor.name }));
    }
    case "cripplingHit": {
      const list = breakable(vehicle), hit = await chooseHit(list.map(i => ({ label: i.name, total: V(`SystemOut.${i.system.category}`), actor: vehicle, item: i })), ruleItem(gunner, "cripplingHit").name);
      if ( !hit ) return;
      await knockOut(hit.item, "normal"); await done();
      return say(vehicle, V("hurt.crippled", { name: vehicle.name, what: hit.item.name }));
    }
    case "disablingFire": {
      const { pickFrom } = await import("./picker.mjs"), { DISABLES } = await import("./vehicle.mjs"), view = vehicleView(vehicle), img = "icons/svg/hazard.svg", what = [
        ...systemsOf(vehicle).filter(i => (i.system.category === "weapon") && !isRefit(i.system) && !i.flags?.[ID]?.out).map(i => ({ id: `weapon.${i.id}`, name: i.name, img: i.img, words: V("hurt.down.weapon") })),
        ...DISABLES.filter(k => (k === "speed") ? view.speed > 0 : (k === "shields") ? !!view.shield : !!view.hyperdrive).map(k => ({ id: k, name: V(`hurt.down.${k}`), img, words: "" }))];
      const got = await pickFrom(what, { title: ruleItem(gunner, "disablingFire").name });
      if ( !got ) return;
      const [kind, item = ""] = got.id.split("."), name = what.find(x => x.id === got.id).name;
      await ruleItem(gunner, "disablingFire").setFlag(ID, "uses.disabling", { n: 1, per: "encounter" });
      await putOn(vehicle, await craftEffect({ name: `${ruleItem(gunner, "disablingFire").name}: ${name}`, text: V(`hurt.down.${kind}`), lasts: "turnEnd", from: lookup(h.by) ?? vehicle, more: { disables: { kind, item } } }));
      await done();
      return say(vehicle, V("hurt.disabled", { name: vehicle.name, what: name }));
    }
    case "clearsPath": {
      const by = lookup(h.by), name = `${ruleItem(gunner, "clearsPath").name}: ${V("hurt.path")}`;
      if ( !by ) return;
      await ruleItem(gunner, "clearsPath").setFlag(ID, "uses.path", { n: 1, per: "encounter" });
      await putOn(vehicle, await craftEffect({ name, text: V("hurt.pathText", { name: by.name }), lasts: "turnEnd", from: by }));
      await done();
      return say(vehicle, V("hurt.pathText", { name: by.name }));
    }
    case "coveringFire": {
      const by = lookup(h.by);
      if ( !by ) return;
      await ruleItem(gunner, "coveringFire").setFlag(ID, "uses.covering", { n: 1, per: "encounter" });
      await putOn(vehicle, await craftEffect({ name: ruleItem(gunner, "coveringFire").name, text: V("hurt.covered", { name: by.name }), lasts: "thisTurn", from: by, modifiers: [{ target: "attack.ranged", value: -2, versus: by.uuid }] }));
      await done();
      return say(vehicle, V("hurt.coveredNow", { name: vehicle.name, other: by.name }));
    }
    case "preservingShot": {
      if ( !was ) return;
      const half = Math.floor(h.taken / 2);
      await change(vehicle, { "system.hp.value": Math.max(1, was.hp - half), "system.condition": Math.min(bottom, was.condition + 1), "system.state.fullStop": true });
      await putOn(vehicle, await craftEffect({ name: ruleItem(gunner, "preservingShot").name, text: V("hurt.enginesOut"), lasts: "manual", from: vehicle, more: { engines: "out", repair: 20 } }));
      for ( const i of systemsOf(vehicle).filter(x => x.system.category === "hyperdrive") ) await knockOut(i, "repair");
      await done();
      return say(vehicle, V("hurt.preserved", { name: vehicle.name }));
    }
  }
}

/* -------------------------------------------- */

/** Called once, at init. */
export function registerGunnery() {
  onRelay("shotChanged", async ({ message: id, rows = [], area = null, negated = false, uncrit = false, hurt = null, higher = null }) => {
    const message = game.messages.get(id), f = message?.flags?.[ID];
    if ( !f ) return;
    if ( hurt ) return message.setFlag(ID, "vehicleHurt", { done: hurt });
    if ( higher ) {
      const { gain, name, row, area: at, normal } = higher, said = outcome => ({ [`flags.${ID}.roll.card.outcome`]: [...(f.roll.card.outcome ?? []), V(outcome, { name, gain })] });
      if ( Number.isInteger(row) ) {
        const list = foundry.utils.deepClone(f.broadside.rows), r = list[row], now = r && outflown({ ...r, share: r.area ? r.share : "" }, gain);
        if ( now ) Object.assign(r, now, { hit: false, crit: false, amount: (now.share === "half") ? Math.floor(r.amount / 2) : 0 }); else if ( r ) r.defense += gain;
        return message.setFlag(ID, "broadside", { rows: list });
      }
      if ( Number.isInteger(at) ) {
        const list = foundry.utils.deepClone(f.roll.area ?? []), now = list[at] && outflown({ total: f.roll.total, natural: f.roll.natural, defense: normal + (COVER_BONUS[list[at].cover] ?? 0), share: list[at].share }, gain);
        if ( !now ) return;
        list[at].share = now.share;
        return message.update({ [`flags.${ID}.roll.area`]: list, ...said("fire.outflownHalf") });
      }
      const now = outflown({ total: f.roll.total, natural: f.roll.natural, defense: f.roll.verdict.defense }, gain), shot = f.vehicleShot, defense = f.roll.verdict.defense + gain, judged = key => game.i18n.format(`SAGA.Roll.${key}`, { name: f.roll.verdict.name, defense: f.roll.verdict.label });
      return message.update({ [`flags.${ID}.roll.verdict.defense`]: defense, [`flags.${ID}.vehicleShot.extra`]: now ? 0 : Math.min(shot.extra ?? 0, batteryHits(f.roll.total, defense, shot.guns ?? 1, shot.every)),
        ...said(now ? "fire.outflown" : "fire.stillHits"), ...(now ? { [`flags.${ID}.vehicleShot.crit`]: false, [`flags.${ID}.vehicleShot.kinds`]: ["hit"], [`flags.${ID}.vehicleShot.flight`]: null, [`flags.${ID}.roll.card.crit`]: false, [`flags.${ID}.roll.card.lines`]: (f.roll.card.lines ?? []).map(line => (line === judged("hits")) ? judged("misses") : line) } : {}) });
    }
    if ( rows.length ) {
      const list = foundry.utils.deepClone(f.broadside.rows);
      for ( const { i, change: c } of rows ) { if ( uncrit && list[i].crit ) list[i].amount = Math.floor(list[i].amount / 2); Object.assign(list[i], c); }
      return message.setFlag(ID, "broadside", { rows: list });
    }
    if ( area !== null ) {
      const list = foundry.utils.deepClone(f.roll.area ?? []);
      if ( list[area] ) list[area].share = "none";
      return message.update({ [`flags.${ID}.roll.area`]: list, ...(f.damage?.area ? { [`flags.${ID}.damage.area`]: f.damage.area.map((t, i) => (i === area) ? { ...t, share: "none", amount: 0 } : t) } : {}) });
    }
    const outcome = [...(f.roll.card.outcome ?? []), V(negated ? "fire.negated" : "fire.uncrit")];
    if ( negated ) return message.update({ [`flags.${ID}.vehicleShot.negated`]: true, [`flags.${ID}.roll.card.outcome`]: outcome });
    // No longer a critical hit. Damage already rolled as one is brought back to what a plain hit deals.
    const d = f.damage, times = f.vehicleShot.critTimes ?? 2, plain = d && f.roll.damageRoll?.crit ? Math.floor(d.total / times) : null;
    return message.update({ [`flags.${ID}.vehicleShot.crit`]: false, [`flags.${ID}.vehicleShot.kinds`]: ["hit"], [`flags.${ID}.roll.card.crit`]: false, [`flags.${ID}.roll.card.outcome`]: outcome,
      ...(plain !== null ? { [`flags.${ID}.damage.total`]: plain, [`flags.${ID}.roll.damageRoll.total`]: plain, [`flags.${ID}.roll.damageRoll.crit`]: false } : {}) });
  });
  onRelay("shotTaken", async ({ message: id, index }) => {
    const message = game.messages.get(id), list = foundry.utils.deepClone(message?.flags?.[ID]?.shotOffers ?? []);
    if ( list[index] ) { list[index].done = true; return message.setFlag(ID, "shotOffers", list); }
  });
  onRelay("systemOut", async ({ vehicle, item, until }) => { const i = (await fromUuid(vehicle))?.items.get(item); return until ? i?.setFlag(ID, "out", { until }) : i?.unsetFlag(ID, "out"); });
  onRelay("systemChange", async ({ vehicle, item, changes }) => (await fromUuid(vehicle))?.items.get(item)?.update(changes));
  // The hit a pilot turned aside: taken back from the one, dealt to the other.
  onRelay("shunt", async ({ note, to, amount, kind, types }) => {
    const message = game.messages.get(note), other = await fromUuid(to);
    if ( message ) await undoDamage(message);
    if ( other ) await applyDamageTo(other, amount, { kind, types, ignoreDR: true, ignoreShield: true });
  });
  Hooks.on("saga.vehicleHurt", (vehicle, r) => onHurt(vehicle, r));
  // Damage put off: taken back now, and dealt as the round ends.
  onRelay("holdDamage", async ({ note, vehicle }) => {
    const message = game.messages.get(note), v = await fromUuid(vehicle), dealt = message?.flags?.[ID]?.dealt;
    if ( !dealt || !v ) return;
    await undoDamage(message, { quiet: true });
    await v.setFlag(ID, "heldDamage", { amount: dealt.amount, opts: dealt.opts });
  });
  const land = async vehicles => { for ( const v of vehicles ) { const held = v?.flags?.[ID]?.heldDamage; if ( held ) { await v.unsetFlag(ID, "heldDamage"); await applyDamageTo(v, held.amount, { ...held.opts, source: { ...(held.opts.source ?? {}), held: true }, again: { why: V("hurt.landsNow") } }); } } };
  Hooks.on("updateCombat", (combat, changed) => { if ( game.users.activeGM?.isSelf && ("round" in changed) ) land(game.actors.filter(isVehicle)); });
  Hooks.on("deleteCombat", () => { if ( game.users.activeGM?.isSelf ) land(game.actors.filter(isVehicle)); });
  // A craft leaves the side of a gunner who is quick on the trigger.
  Hooks.on("moveToken", async (token, movement, options) => {
    if ( !game.users.activeGM?.isSelf || options?.sagaPushed || !isVehicle(token.actor) || !game.combats.some(c => c.started) ) return;
    const { placesLeft, wentSomewhere } = await import("./ground.mjs"), { squaresApart } = await import("./threat.mjs"), { spaceOf } = await import("./cover.mjs");
    if ( !wentSomewhere(movement) ) return;
    const left = placesLeft(token, movement), g = token.parent.grid.size;
    for ( const t of token.parent.tokens ) {
      if ( (t === token) || !isVehicle(t.actor) || (t.disposition === token.disposition) || t.hidden || !left.some(p => squaresApart(p, spaceOf(t), g) <= 1) ) continue;
      for ( const st of t.actor.system.stations ) {
        const item = ruleItem(lookup(st.actor), "quickTrigger");
        if ( item ) offerShots(t.actor, V("hurt.quickTrigger", { name: item.parent.name, at: token.name }), [{ station: st.id, target: token, name: item.name, opportunity: true }]);
      }
    }
  });
  // Back at the top of the condition track: what a crippling hit put out works again.
  Hooks.on("updateActor", (actor, changed) => {
    if ( !isVehicle(actor) || !game.users.activeGM?.isSelf || (changed.system?.condition !== 0) ) return;
    const list = systemsOf(actor).filter(i => i.flags?.[ID]?.out?.until === "normal").map(i => i.id);
    for ( const id of list ) actor.items.get(id).unsetFlag(ID, "out");
  });
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const f = message.flags?.[ID];
    if ( !f ) return;
    if ( f.broadside ) drawBroadside(message, html);
    if ( f.shotOffers ) for ( const button of html.querySelectorAll("[data-saga-shot-offer]") ) {
      const o = f.shotOffers[Number(button.dataset.sagaShotOffer)];
      if ( o?.done ) button.disabled = true;
      else button.addEventListener("click", async () => { button.disabled = true; try { await takeShot(message, Number(button.dataset.sagaShotOffer)); } finally { button.disabled = !!message.flags?.[ID]?.shotOffers?.[Number(button.dataset.sagaShotOffer)]?.done; } });
    }
    if ( f.vehicleHurt ) for ( const button of html.querySelectorAll("[data-saga-hurt]") ) {
      if ( (f.vehicleHurt.done ?? []).includes(button.dataset.sagaHurt) ) { button.disabled = true; continue; }
      button.addEventListener("click", () => answerHurt(message, button.dataset.sagaHurt));
    }
  });
}
