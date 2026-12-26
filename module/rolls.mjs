/**
 * Every roll a character makes: checks, attacks and damage.
 *
 * A roll looks at who is targeted (for bonuses and penalties against one particular creature), notices a
 * natural 20 or a critical hit, and puts on its chat card whatever follows from that: reminders, a damage
 * button, buttons for talents that trigger, and buttons to apply the damage.
 */

import { penaltiesFor, autofireOf, bandsOf, largerDice } from "./traits.mjs";
import { modeView, modePicked } from "./firemode.mjs";
import { warnOut, isOut, attunedBonus } from "./blades.mjs";
import { coverAboard } from "./vehicle.mjs";
import { againstMe, under, pilotOf } from "./fleet.mjs";
import { bareDamage } from "./unarmed.mjs";
import { SAGA } from "./config.mjs";
import { unfamiliarLine } from "./biotech.mjs";
import { withThings, weaponFacts } from "./usedwith.mjs";
import { barredBy, classKeys, rollModifiers, rollOptions, critThreshold, critMargin, collectModifiers, forceDiceFor, actionFor, forceInsteadOf, deflectionLost, circumstancesHold } from "./modifiers.mjs";
import { relay } from "./relay.mjs";
import { mergePaid } from "./mindfields.mjs";
import { useEffect, tradesFor, setTrade, isSpent as optionSpent, markUsed, applyRuleEffect, flatFootedTo, endSpentEffects, bearsOn, applyGains } from "./effects.mjs";
import { applyDamageTo } from "./damage.mjs";
import { unawareNow } from "./combat.mjs";
import { goOnAnyway, takeAction, turnOf, endTurn, straightStretch, tracking, mayAct, outOfTurn } from "./turn.mjs";
import { standing, critStands } from "./verdict.mjs";
import { useOpportunity, onDistracted, squaresApart } from "./threat.mjs";
import { useShots, enoughShots, shotsFor, ammoView } from "./ammo.mjs";
import { usesOneUp, throwOne, returnOne, thrownByHand } from "./stacks.mjs";
import { immuneTo, immunitiesAgainst, immuneLine } from "./immunity.mjs";
import { spendForcePoint, rollForceBonus, mayCallDarkSide } from "./forcepoints.mjs";
import { coverForTokens, coverFromPoint, flankedBy, flanksFromAfar, alliesNear, spaceOf, COVER_BONUS, COVER_LEVELS, sameFloor } from "./cover.mjs";
import { inArea, areaOutcome, shareRows, keepMore, groupDice } from "./area.mjs";
import { placeArea, showArea, clearArea } from "./placement.mjs";
import { mayAttackWith, heldWith } from "./grapple.mjs";
import { besideWall, besideNotes, foeNotes } from "./near.mjs";
import { outsideZones, zoneNotes } from "./zone.mjs";
import { rangeLimits, rangeBand, bandPenalty, weaponHandling } from "./range.mjs";
import { actionIcon } from "./actions.mjs";
import { concealmentForTokens, CONCEALMENT_LEVELS } from "./concealment.mjs";
import { noticeWith, stoodStill, onGround } from "./senses.mjs";
import { logEvent, amendEvent, recentCircumstances } from "./events.mjs";
import { entryFor, followersOf } from "./leading.mjs";
import { armedInSight } from "./cover.mjs";
import { partFieldset, partSelect, aimAt } from "./itemtargets.mjs";
import { spendOverloaded } from "./overload.mjs";
import { neverAttacks, mayAttack, sequenceOn, travelOf, turnKey, sameSpot } from "./attacks.mjs";
import { countsAsOne, weaponFumbles, weaponUnfumbles, tooHot, makeCrit } from "./parts.mjs";

const ID = "saga-edition";
/** What the log of a fight says of an attacker and a target (see events.mjs): read again for every attack. */
const EVENT_KEYS = ["targetNotAttackedMe", "targetNotAttackedLately", "targetDamagedLately", "targetDamagedByAlly", "targetDamagedAlly", "missedTargetLately"];
/** What a target has more on its Reflex Defense against an attempt to disarm it. */
const DISARM_REFLEX = 10;
const escape = text => foundry.utils.escapeHTML(String(text));
const speakerFor = actor => foundry.documents.ChatMessage.implementation.getSpeaker({ actor });
const list = notes => (notes.length
  ? `<ul class="saga-roll-notes">${notes.map(note => `<li>${escape(note)}</li>`).join("")}</ul>` : "");

/** Set up the chat card buttons. */
/** What a weapon is called on a card: its nickname if it has one. */
const called = item => { const nick = String(item?.system?.nickname ?? "").trim(); return nick ? `\u201c${nick}\u201d` : (item?.name ?? ""); };

export function configureRolls() {
  Hooks.on("renderChatMessageHTML", onRenderChatMessage);
}

/**
 * The marks a creature carries, as an attacker's lines look for them: the talents of the attacker's own whose mark is on it, and
 * everyone's marks on it as "whose|which", for what an ally gave against the creature they marked.
 */
const marksOn = (actor, them) => them.effects.filter(e => e.active && e.flags?.[ID]?.mark)
  .flatMap(e => [...((e.flags[ID].fromActor === actor.uuid) ? [e.flags[ID].mark] : []), `${e.flags[ID].fromActor}|${e.flags[ID].mark}`]);

/** Who a roll is aimed at, so bonuses and penalties against one particular creature can apply themselves. */
export function rollContext(actor) {
  const targets = [...game.user.targets].map(token => token.actor).filter(Boolean);
  const marks = targets.flatMap(target => marksOn(actor, target));
  return {
    marks: [...new Set(marks)],
    against: targets.map(target => target.uuid),
    abilities: Object.fromEntries(Object.entries(actor.system.abilities).map(([key, ability]) => [key, ability.mod]))
  };
}

/** Whether a character is proficient with a weapon of this kind (its group; an exotic one, its own name). */
export const weaponProficient = (actor, s, name = "") => { const has = actor.system.weaponProficiencies, g = String(s?.group ?? "").trim().toLowerCase(); return !g || !!has?.has(g) || !!has?.has(String(name).trim().toLowerCase()); };

/** Whether a weapon group is that of an exotic weapon. */
const exoticGroup = name => SAGA.groupsOf.exotic.has(String(name ?? "").trim().toLowerCase());

/**
 * A character's lines as they count for one weapon. For a master of all exotic weapons, what is said of one exotic weapon is said
 * of every exotic weapon: such a line is read as naming the weapon in hand.
 */
function linesFor(actor, item, asClub = false, group = item?.system?.group ?? "") {
  const all = actor.system.modifiers.reminders;
  if ( !item?.system?.exotic || asClub || !group || !actor.system.rules?.has("exoticAlike") ) return all;
  return all.map(r => (r.group && exoticGroup(r.group) && (r.group.trim().toLowerCase() !== group.trim().toLowerCase())) ? { ...r, group } : r);
}

/**
 * The cover a creature has, after what it does to make more of it: every 5 of cover.more is cover taken for improved cover (and no
 * further), anything less is so much more on the bonus; cover.max is a step up that goes as far as total cover (hunkered down).
 */
export function coverMade(c, them) {
  if ( !them || (c.level === "none") || (c.level === "total") ) return c;
  const totals = them.system.modifiers?.totals ?? {}, more = totals["cover.more"] ?? 0, up = totals["cover.max"] ?? 0;
  if ( !more && !up ) return c;
  const level = (up > 0) ? COVER_LEVELS[Math.min(COVER_LEVELS.length - 1, COVER_LEVELS.indexOf(c.level) + 1)] : ((more >= 5) && (c.level === "cover")) ? "improved" : c.level;
  return { ...c, level, more: (level === "total") ? 0 : more % 5 };
}

/** Attack and damage numbers for one weapon, with weapon-group talents added and reminders gathered. */
export function weaponNumbers(actor, item, context, { asClub = false, thrown = false } = {}) {
  item = strikeWith(actor, item, { asClub, thrown });
  const system = actor.system;
  // Thrown, a melee weapon attacks as a ranged one but still deals its melee damage.
  const hurled = thrown && !item.system.ranged && !asClub;
  // Swung as a club (Gun Club), a ranged weapon is a melee weapon of the club's group and damage.
  const kind = ((item.system.ranged || hurled) && !asClub) ? "ranged" : "melee";
  const damageKind = hurled ? "melee" : kind;
  // (A weapon its species knows as one of a group counts as that group's.)
  const knownAs = asClub ? "" : [...(system.familiarWeapons ?? [])].map(e => String(e).split("|")).find(([n, g]) => g && item.name.trim().toLowerCase().startsWith(n.trim()))?.[1]?.trim() ?? "";
  const group = asClub ? SAGA.club.group : knownAs ? knownAs.replace(/\b\w/g, c => c.toUpperCase()) : (item.system.group ?? "");
  const reminders = linesFor(actor, item, asClub, group);
  // What the weapon is comes from its own fields, never from what its group is called.
  const lightsaber = (damageKind === "melee") && !asClub && !!item.system.lightsaber;
  // A melee weapon held in two hands adds the damage ability's bonus a second time. That ability is
  // Strength, or Dexterity for a lightsaber with Ataru when it is the higher.
  const ab = system.abilities;
  const damageAbility = (lightsaber && system.rules.has("ataru")) ? Math.max(ab.str.mod, ab.dex.mod) : ab.str.mod;
  // How the weapon sits in this wielder's hands, from its size against theirs. A weapon with no size set
  // goes by its own Light and Two-Handed boxes.
  const handling = weaponHandling(item.system.size, system.size, Object.keys(SAGA.sizes));
  const light = (!asClub && (!!item.system.natural || !!item.flags?.[ID]?.bare)) || (handling ? (handling === "light") : !!item.system.light);
  const loose = (handling === "twoHanded") && (item.system.hands === 1) && system.rules.has("oneHandGrip");
  const bothHands = ((handling === "twoHanded") && !loose) || (item.system.hands === 2);
  // A weapon that is not in hand has to be drawn first; one made for two hands is clumsy in one.
  const inHand = !!item.system.natural || !!item.system.mounted || (item.system.carry === "held");
  const oneHanded = item.system.oneHandPenalty && inHand && !bothHands ? SAGA.oneHandPenalty : 0;
  const grip = ((kind === "melee") && bothHands && !light && !asClub) ? Math.max(0, damageAbility) : 0;
  // A beast's natural weapons deal half its beast level more (heroic levels are in the half level all damage has).
  const beastly = (item.system.natural && !asClub) ? Math.floor((actor.itemTypes?.class ?? []).filter(c => c.system.beast).reduce((sum, c) => sum + (c.system.levels ?? 0), 0) / 2) : 0;
  // The form the weapon is in may adjust its attacks and has a rule of its own to remember.
  const formAttack = asClub ? 0 : (item.system.formAttack ?? 0);
  // What is worn on the hands and strikes as the bare hand does (combat gloves: a weapon with no damage of its own that changes unarmed
  // attacks) brings its own Misc figures to the unarmed strike, and what it gives attacks made with it counts for the strike (`names`).
  const worn = (item.flags?.[ID]?.bare && !asClub) ? wornOnHands(actor) : [];
  const wornAttack = worn.reduce((n, w) => n + (w.system.attackMisc ?? 0), 0), wornDamage = worn.reduce((n, w) => n + (w.system.damageMisc ?? 0), 0);
  const formNote = asClub ? "" : (item.system.formNote ?? "");
  // (One that fires other weapons goes by what is in its chamber as well.)
  const formLabel = asClub ? "" : (item.system.activeForm?.label || item.system.loadedName || "");
  // What the weapon is and how it is held are circumstances of every attack with it, so whatever is tied
  // to them (a bonus with lightsabers, with a weapon in two hands, with slashing weapons) counts by itself.
  const sy = item.system;
  const props = asClub ? ["melee", "asClub", "bludgeoning", bothHands ? "twoHanded" : "oneHanded", ...weaponFacts(actor, item)] : [
    kind, ...(hurled ? ["thrown"] : []), ...(sy.natural ? ["natural", "unarmed"] : item.flags?.[ID]?.bare ? ["unarmed"] : []), ...(sy.improvised ? ["improvised"] : []),
    ...((hurled || thrownByHand(sy)) ? ["thrownWeapon"] : []), ...(lightsaber ? ["lightsaber"] : []), ...(sy.exotic ? ["exotic"] : []), ...(light ? ["light"] : []),
    bothHands ? "twoHanded" : "oneHanded", ...(sy.damage2 ? ["doubleWeapon"] : []), ...(sy.ion ? ["ion"] : []), ...(sy.selfBuilt ? ["selfBuilt"] : []), ...(attunedBonus(actor, item) ? ["attuned"] : []),
    ...(actor.itemTypes?.weapon ?? []).filter(w => (w !== item) && (w.system.carry === "held") && w.system.group).map(w => `besides:${w.system.group.trim().toLowerCase()}`),
    // (On foot aboard a starship, where the scene says it is one.)
    ...(((actor.token?.parent ?? actor.getActiveTokens?.(false, true)?.find(t => t.parent === globalThis.canvas?.scene)?.parent)?.flags?.[ID]?.aboardStarship) ? ["aboardStarship"] : []), ...((sy.stock === "extended") ? ["stockExtended"] : []),
    ...weaponFacts(actor, item, !!item.flags?.[ID]?.bare),
    ...[sy.damageType, sy.damageTypeMode === "and" ? sy.damageTypeAlt : ""].filter(type => ["energy", "bludgeoning", "piercing", "slashing"].includes(type))];
  const names = asClub ? [SAGA.club.group.toLowerCase()] : [item.name, group, item.system.activeForm?.label ?? "", item.system.loadedName ?? "", `id:${item.id}`, ...worn.map(w => `id:${w.id}`), ...(item.system.tags ?? []), ...(item.id ? (actor.itemTypes?.upgrade ?? []).filter(u => u.system.fittedTo === item.id).map(u => u.name) : [])].map(text => text.trim().toLowerCase()).filter(Boolean);
  // Aimed at a vehicle: true of the attack and of its damage, even when damage is rolled by itself.
  const atVehicle = [...(game.user?.targets ?? [])].some(token => token.actor?.type === "vehicle") ? ["targetVehicle"] : [];
  // (For a master of all of them, what counts for one exotic weapon counts for this one.)
  if ( item.system.exotic && !asClub && system.rules.has("exoticAlike") ) for ( const r of system.modifiers.reminders ) if ( r.group && exoticGroup(r.group) ) names.push(r.group.trim().toLowerCase());
  const within = { ...(context ?? {}), when: [...new Set([...(context?.when ?? []), ...props, ...atVehicle])], weaponNames: names };
  const attack = rollModifiers(reminders, [`attack.${kind}`], group, within);
  // (Thrown, a melee weapon's damage is that of a ranged attack: what is said of melee damage is not said of it.)
  // (A reroll of the whole damage is a button on its card, no part of the numbers.)
  const damage = rollModifiers(reminders.filter(r => r.kind !== "reroll"), [`damage.${hurled ? "ranged" : damageKind}`], group, within);
  // (One known as of an ordinary group is no exotic weapon in these hands.)
  if ( knownAs && props.includes("exotic") ) props.splice(props.indexOf("exotic"), 1);
  // Without proficiency in the weapon's group, attacks take a penalty. A weapon with no group, or one
  // swung as a club with Gun Club, is not checked.
  const wanted = group.trim().toLowerCase();
  const familiar = [...(system.familiarWeapons ?? [])].some(entry => { const [n, g] = String(entry).split("|"); return item.name.trim().toLowerCase().startsWith(n.trim()) && (!g || system.weaponProficiencies.has(g.trim())); });
  const exotic = !!item.system.exotic && (familiar || system.rules.has("exoticMastery") || (system.rules.has("exoticAlike") && [...system.weaponProficiencies].some(exoticGroup)));
  // A weapon that a template made exotic keeps its group, but proficiency with the group is not proficiency with it: that takes the feat for
  // the weapon itself, except in the hands of the species the template names.
  const madeExotic = !asClub && !!item.system.exotic && !item._source?.system?.exotic, kin = String(system.speciesName ?? "").split("(")[0].trim().toLowerCase();
  const native = madeExotic && !!kin && (actor.itemTypes?.upgrade ?? []).some(u => (u.system.fittedTo === item.id) && !u.system.off && [...(u.system.nativeTo ?? [])].some(n => String(n).trim().toLowerCase() === kin));
  const proficient = !wanted || (((item.system.attackFixed ?? null) !== null) && !asClub) || asClub || exotic || native || (!!item.system.improvised && system.rules.has("improvisedProficient")) || (!!item.system.natural && !item.system.exotic && !asClub) || !!item.flags?.[ID]?.bare || !!item.flags?.[ID]?.borrowed || (!madeExotic && system.weaponProficiencies.has(wanted))
    // (Mounted as a bayonet where that is said of it: whoever knows the weapon it is on.)
    || (!!item.system.proficientAs && system.weaponProficiencies.has(item.system.proficientAs.trim().toLowerCase()))
    || system.weaponProficiencies.has(item.name.trim().toLowerCase())
    // (A weapon its species knows as its own, or as one of a group it is proficient with.)
    || familiar;
  if ( !proficient ) props.push("notProficient");
  const proficiency = proficient ? 0 : Math.min(0, SAGA.nonProficientPenalty + Math.max(0, system.modifiers?.totals?.["nonProficient.less"] ?? 0));
  if ( !proficient ) attack.notes.unshift(game.i18n.format("SAGA.Roll.notProficient", { group, penalty: proficiency }));
  if ( oneHanded ) attack.notes.unshift(game.i18n.format("SAGA.Carry.oneHandPenalty", { penalty: oneHanded }));
  if ( !inHand && !asClub ) attack.notes.unshift(game.i18n.localize(`SAGA.Carry.notInHand.${item.system.carry}`));
  // Weapon Finesse: Dexterity instead of Strength on attacks with light melee weapons and lightsabers.
  const finesse = ((kind === "melee") && system.rules.has("weaponFinesse") && (light || lightsaber || (sy.tags?.has?.("finesse") && !asClub)))
    ? Math.max(0, ab.dex.mod - ab.str.mod) : 0;
  // What of it a window names in a box of its own: what the weapon and the way it is held add to the attack or take off it.
  const fixedAttack = (sy.attackFixed ?? null) !== null && !asClub;
  const attackParts = fixedAttack ? [] : [...(proficiency ? [[game.i18n.format("SAGA.AttackDialog.unskilled", { group }), proficiency]] : []), ...(oneHanded ? [[game.i18n.localize("SAGA.AttackDialog.oneHanded"), oneHanded]] : []),
    ...(loose ? [[game.i18n.localize("SAGA.AttackDialog.looseGrip"), SAGA.looseGrip]] : []), ...(formAttack ? [[formLabel || item.name, formAttack]] : [])];
  return {
    kind,
    damageKind,
    hurled,
    attackParts,
    props,
    names,
    // Extra dice of the weapon's own kind that its damage gains, and extra dice of a fixed kind.
    damageDice: damage.dice,
    // (Those of them added once a critical hit is doubled.)
    damageLate: damage.late ?? 0,
    damageExtra: damage.extra,
    damageTypes: damage.extraTypes ?? [], damageTyped: damage.typed ?? [],
    group,
    handling,
    proficient,
    proficiency,
    formLabel,
    attackAdjust: proficiency + finesse + oneHanded + formAttack + (loose ? SAGA.looseGrip : 0) + (asClub ? 0 : (sy.attackMisc ?? 0)) + wornAttack,
    attackWarnings: [...(formNote ? [`${formLabel}: ${formNote}`] : []),
      ...((!inHand && !asClub) ? [game.i18n.localize(`SAGA.Carry.notInHand.${item.system.carry}`)] : [])],
    formula: asClub ? SAGA.club.damage : item.system.damage,
    // A weapon that attacks by itself uses its own bonus and nothing of its wielder's.
    fixed: (sy.attackFixed ?? null) !== null && !asClub,
    attack: ((sy.attackFixed ?? null) !== null && !asClub) ? sy.attackFixed : system.attack[kind] + attack.bonus + proficiency + finesse + oneHanded + formAttack + (loose ? SAGA.looseGrip : 0) + (asClub ? 0 : (sy.attackMisc ?? 0)) + wornAttack,
    attackNotes: attack.notes,
    damage: (sy.plainDamage && !asClub) ? 0 : (lightsaber ? system.damage.lightsaber : system.damage[damageKind]) + damage.bonus + grip + beastly + (asClub ? 0 : (sy.damageMisc ?? 0)) + wornDamage,
    damageNotes: damage.notes,
    critRange: Math.min(critThreshold(reminders, group), (!asClub && (sy.critRange >= 2)) ? sy.critRange : 20),
    // A weapon marked as ignoring damage reduction does (lightsabers are).
    ignoreDR: !asClub && !!item.system.ignoresDR
  };
}

/** Remember, for this combat, that the actor has made an attack: some bonuses last until their target has. */
async function markAttacked(actor) {
  // Something on it costs it for attacking.
  const paid = actor.isOwner ? actor.effects.filter(e => e.active && e.flags?.[ID]?.attackSteps) : [];
  if ( paid.length ) {
    const steps = paid.reduce((n, e) => n + e.flags[ID].attackSteps, 0);
    actor.update({ "system.condition": Math.clamp((actor.system.condition ?? 0) - steps, 0, SAGA.conditionTrack.length - 1) }).then(() => actor.deleteEmbeddedDocuments("ActiveEffect", paid.map(e => e.id)));
  }
  const entry = fightOf(actor)?.combatants.find(c => c.actor === actor);
  if ( entry && entry.isOwner && !entry.getFlag(ID, "attacked") ) await entry.setFlag(ID, "attacked", true);
}

/**
 * The fight under way that a creature is in: the one being viewed first, then any other. (Right after a change to a fight, such as
 * an action taken, the viewed one is not to be had for a moment: what an attack needs of its fight is read from here.)
 */
function fightOf(actor) {
  const running = [game.combat, ...(game.combats ?? [])].filter(c => c?.started);
  return running.find(c => c.combatants.some(x => x.actor === actor)) ?? running.find(c => !!entryFor(c, actor)) ?? null;
}

/** A grab or an attempt to disarm deals no damage, unless something of the attacker's says what damage it then does. */
const harmlessDeed = (reminders, when, group) => ["grapple", "disarm"].some(key => when.includes(key) && !reminders.some(r => String(r.target ?? "").startsWith("damage.") && (r.when ?? []).includes(key) && r.when.every(k => when.includes(k)) && (!r.group || (group && (r.group.trim().toLowerCase() === group.trim().toLowerCase())))));
/**
 * An option taken for this attack says that a hit with it deals no damage (a field of the option's own line), or the weapon itself deals
 * none: a tongue that only takes hold. Its own fields say so: no damage of any kind written on it.
 */
const gentleWay = (actor, reminders, item, sources) => bareWeapon(item) || reminders.some(r => r.item && sources.includes(r.source) && actor.items.get(r.item)?.system.modifiers?.[r.index]?.noDamage);

/** How much a low die is raised by: 0 when the rule does not apply to this result. */
function liftFor(floor, natural) {
  return (floor && (natural >= floor.from) && (natural <= floor.to)) ? floor.as - natural : 0;
}

/** The same roll with a fixed amount added, so the card shows the die as rolled and what it was raised by. */
async function raised(roll, amount) {
  const Roll = foundry.dice.Roll;
  return Roll.fromTerms([...roll.terms,
    new foundry.dice.terms.OperatorTerm({ operator: "+" }),
    new foundry.dice.terms.NumericTerm({ number: amount })].map(term => { if ( !term._evaluated ) term._evaluated = true; return term; }));
}

/** Add dice of a formula's own kind to it: 3d8 with one more die is 4d8. A formula that is not plain dice is left alone. */
export function addDice(formula, extra) {
  if ( !extra ) return formula;
  const m = /^\s*(\d+)d(\d+)(.*)$/.exec(formula ?? "");
  return m ? `${Math.max(1, Number(m[1]) + extra)}d${m[2]}${m[3]}` : formula;
}

/** Does an effect that waits for a trigger belong to this roll? */
function offeredOn(effect, targets, group) {
  const want = effect.rollTarget;
  const hit = targets.some(t => (t === want)
    || ((want === "attack.all") && t.startsWith("attack."))
    || ((want === "skill.all") && t.startsWith("skill.")));
  if ( !hit ) return false;
  return !effect.group || (group && (effect.group.trim().toLowerCase() === group.trim().toLowerCase()));
}

/**
 * Roll d20 plus a modifier.
 * @param {Actor} actor
 * @param {object} o
 * @param {number} o.mod         The modifier before anything aimed at a particular target
 * @param {string} o.flavor      What the roll is
 * @param {string[]} o.targets   Modifier targets this roll counts as, e.g. ["skill.stealth", "skill.all"]
 * @param {string} [o.group]     Weapon group, for attacks with a weapon
 * @param {boolean} [o.attack]   An attack roll: a natural 20 is a critical hit
 * @param {Item} [o.item]        The weapon, so the card can offer its damage
 * @param {number} [o.critRange] Lowest natural roll that threatens a critical hit
 * @param {object} [o.area]      An area attack: { kind, centre, radius, primary }. The roll is compared with
 *                               everyone in the area, and a critical hit does not double the damage.
 * @param {object} [o.choices]   What the player picked in the roll dialog (see promptCheck). Without it,
 *                               every conditional reminder is listed on the card, as for attacks.
 */
export async function rollCheck(actor, { mod, flavor, targets, group = "", attack = false, item = null, critRange = 20, asClub = false, choices = null, area = null, stun = false, thrown = false, versusDefense = "" }) {
  const reminders = (attack && item) ? linesFor(actor, item, asClub, group) : actor.system.modifiers.reminders;
  if ( attack ) await markAttacked(actor);
  const fight = attack ? fightOf(actor) : null;
  // (What is read below of the fight on screen, here and by the log of who struck whom, waits for it to be there again.)
  if ( fight && !game.combat ) await new Promise(resolve => setTimeout(resolve, 30));
  // An aimed attack switches on whatever of theirs waits for one.
  const aimed = !!choices?.aim;
  // (What it has already hit this turn.)
  const run = (attack && !area && (game.user.targets.size === 1)) ? sequenceOn(actor, [...game.user.targets][0].actor) : [];
  // (And what has happened between the two since the window was answered: an earlier attack of this same action missed.)
  if ( attack && !area && choices?.when && (game.user.targets.size === 1) ) choices = { ...choices, when: [...choices.when.filter(key => !EVENT_KEYS.includes(key)), ...recentCircumstances(actor, [...game.user.targets][0].actor)] };
  const context = { ...rollContext(actor), have: actor.system.modifiers?.byType ?? null, skipPlain: !!choices, when: [...new Set([...(aimed ? ["aim"] : []), ...(choices?.when ?? []), ...run])],
    riders: new Set(choices?.sources ?? []), distance: choices?.distance ?? null, twoWeaponPenalty: choices?.twoWeaponPenalty ?? 0,
    weaponNames: choices?.weaponNames ?? [], allies: choices?.allies ?? null, tags: choices?.tags ?? [], craft: choices?.craft ?? "",
    // Options of a full attack that add attacks: their penalty is weighed with the others for several attacks.
    ...(choices?.confirmed?.length ? { sources: new Set(choices.confirmed) } : {}) };
  // (An area is aimed at no one creature: what counts against one of those in it is added on that one's own line.)
  const before = rollModifiers(reminders, targets, group, (area && attack) ? { ...context, marks: [], against: [] } : context);
  // What a target makes of the cover it has: every 5 of it is cover taken for improved cover, and anything less is so much more on the bonus.
  const aims = [...game.user.targets];
  const coverNow = (choices?.cover ?? []).map((c, i) => coverMade(c, (aims.length === choices.cover.length) ? aims[i]?.actor : null));
  // The dialog's choices: a typed bonus, ticked conditional bonuses, and how the die is rolled.
  const chosen = [];
  let extra = 0;
  let dice = "1d20";
  const mode = choices?.mode ?? "roll";
  if ( choices ) {
    const sign = n => `${n >= 0 ? "+" : "\u2212"}${Math.abs(n)}`;
    if ( mode === "take10" ) { dice = "10"; chosen.push(game.i18n.localize("SAGA.Check.took10")); }
    else if ( mode === "take20" ) { dice = "20"; chosen.push(game.i18n.localize("SAGA.Check.took20")); }
    else if ( mode === "twice" ) {
      const count = Math.max(2, choices.twice.count ?? 2);
      dice = `${count}d20kh`;
      chosen.push(game.i18n.format((count > 2) ? "SAGA.Check.rolledTimes" : choices.twice.keep === "either" ? "SAGA.Check.rolledTwiceEither" : "SAGA.Check.rolledTwiceBetter", { source: choices.twice.source, count }));
      if ( choices.twice.dropCompetence && choices.competence ) {
        extra -= choices.competence;
        chosen.push(game.i18n.format("SAGA.Check.competenceDropped", { amount: sign(-choices.competence) }));
      }
    }
    for ( const used of (choices.traits ?? []) ) chosen.push(used);
    // Penalties for making several attacks, after whatever of theirs reduces them.
    if ( before.several ) chosen.push(game.i18n.format("SAGA.Situation.several", { penalty: before.several }));
    else if ( choices.twoWeaponPenalty ) chosen.push(game.i18n.localize("SAGA.Situation.severalNone"));
    // Fixed adjustments that come with how the attack is made (autofire).
    for ( const fixed of (choices.fixed ?? []) ) { extra += fixed.value; chosen.push(`${sign(fixed.value)} ${fixed.label}`); }
    if ( aimed ) chosen.push(game.i18n.localize("SAGA.Cover.aimed"));
    if ( stun ) chosen.push(game.i18n.localize("SAGA.Area.stunSet"));
    // Cover: a bonus to the target's Reflex Defense, which aiming ignores.
    for ( const c of coverNow ) {
      if ( c.level === "none" ) continue;
      const who = c.name || game.i18n.localize("SAGA.Cover.theTarget");
      if ( c.level === "total" ) chosen.push(game.i18n.format("SAGA.Cover.cardTotal", { name: who }));
      else if ( aimed ) chosen.push(game.i18n.format("SAGA.Cover.cardIgnored", { name: who, level: game.i18n.localize(`SAGA.Cover.level.${c.level}`) }));
      else chosen.push(game.i18n.format("SAGA.Cover.card", { name: who, level: game.i18n.localize(`SAGA.Cover.level.${c.level}`), bonus: COVER_BONUS[c.level] + (c.more ?? 0) })
        + (c.why ? ` (${c.why})` : ""));
    }
    if ( choices.manual ) { extra += choices.manual; chosen.push(game.i18n.format("SAGA.Check.manualBonus", { amount: sign(choices.manual) })); }
    for ( const b of (choices.bonuses ?? []) ) { extra += b.value; chosen.push(`${sign(b.value)} ${b.label}`); }
    for ( const n of (choices.notes ?? []) ) chosen.push(n);
  }
  // The target's concealment from this attacker: a penalty on the attack. An area attack is not aimed at a creature.
  const hidden = context.when.includes("targetTotalConcealment") ? "total" : context.when.includes("targetConcealed") ? "concealment" : "";
  if ( attack && !area && hidden ) {
    extra += SAGA.concealment[hidden];
    const why = choices?.concealWhy ? ` (${choices.concealWhy})` : "";
    chosen.push(game.i18n.format(`SAGA.Concealment.card.${hidden}`, { penalty: SAGA.concealment[hidden] }) + why);
    if ( (hidden === "total") && context.when.includes("opportunity") ) chosen.push(game.i18n.localize("SAGA.Concealment.noOpportunity"));
  }
  // Motion Vision: a target that has kept still is hard for the attacker to make out.
  if ( attack && !area && context.when.includes("targetNotMoved") ) {
    extra += SAGA.motionVisionPenalty;
    chosen.push(game.i18n.format("SAGA.Sense.card.motionVision", { penalty: SAGA.motionVisionPenalty }));
  }
  // What an enemy craft's tactic makes of the one aimed at, for this attacker's side.
  // (A vehicle's weapon has had it counted already.)
  const aimedNow = (attack && !choices?.ownArea && !context.when.includes("vehicleWeapon") && (game.user.targets.size === 1)) ? [...game.user.targets][0].actor : null;
  const exposed = aimedNow ? againstMe(aimedNow, actor, context.when) : null;
  // (And what allies next to it lend, and the zone it stands in takes off.)
  const lentNow = aimedNow ? [...besideNotes(actor, aimedNow, context.when), ...foeNotes(attackerToken(actor), [...game.user.targets][0].document), ...zoneNotes(attackerToken(actor), [...game.user.targets][0].document, context.when)] : [];
  for ( const n of [...(exposed?.notes ?? []), ...lentNow] ) { extra += n.value; chosen.push(`${n.value >= 0 ? "+" : "\u2212"}${Math.abs(n.value)} ${n.label}`); }
  if ( exposed ) critRange = Math.min(critRange, exposed.critRange);
  // A threat range that depends on this very attack, or is so much wider.
  if ( attack ) {
    const said = { when: context.when, sources: new Set(choices?.sources ?? []), weaponNames: choices?.weaponNames ?? [] };
    critRange = Math.min(critRange, critThreshold(reminders, group, said)) - ((actor.system.modifiers?.totals?.["crit.wider"] ?? 0) + rollModifiers(reminders, ["crit.wider"], group, { ...context, twoWeaponPenalty: 0, sources: said.sources }).bonus);
  }
  let finalMod = mod + before.bonus + extra;
  // Made by somebody else, the check comes to a number that stands.
  if ( mode === "fixed" ) { dice = String(choices.fixedTotal - finalMod); chosen.push(choices.fixedBy); }
  // The creature it is set against makes it be rolled twice, and the worse kept.
  // (An attack too, of a kind something of the target's names: a fear effect's attack roll.)
  const worstFor = attack ? { defense: versusDefense || item?.system?.attackDefense || "reflex", kinds: choices?.kinds ?? [] } : choices?.versus;
  if ( (dice === "1d20") && worstFor?.defense && (game.user.targets.size === 1) ) {
    const them = [...game.user.targets][0].actor, m = them?.system.modifiers;
    const lent = attack ? [] : (await import("./cover.mjs")).lentNear(them, "checkedWorst").filter(x => ![...(x.onlyFor ?? [])].length || [...x.onlyFor].includes(worstFor.defense));
    if ( (them !== actor) && ((((attack ? 0 : (m?.totals?.["checkedWorst"] ?? 0) + lent.length)) + rollModifiers((m?.reminders ?? []).filter(r => !attack || r.versusKinds?.length || r.onlyFor?.length), ["checkedWorst"], "", { tags: [worstFor.defense], kinds: worstFor.kinds ?? [] }).bonus) > 0) ) {
      dice = "2d20kl"; chosen.push(game.i18n.format("SAGA.Check.rolledTwiceWorse", { name: [...game.user.targets][0].name })); }
  }
  let roll = await new foundry.dice.Roll(`${dice} + @mod`, { mod: finalMod }).evaluate();
  const kept = roll.dice[0]?.results?.find(r => r.active) ?? roll.dice[0]?.results?.[0];
  let natural = kept?.result ?? 0;
  // A low die that counts as a higher one (Exceptional Skill): the difference is shown as its own term, and the raised die is the one that counts.
  const lift = liftFor(choices?.floor, natural);
  if ( lift ) {
    roll = await raised(roll, lift);
    chosen.push(game.i18n.format("SAGA.Check.lifted", { source: choices.floor.source, natural, as: choices.floor.as }));
    natural = choices.floor.as;
  }
  // A low die that counts as a natural 1 with this weapon (a part of it says up to which: a prototype): judged as a 1 from here on.
  const asOne = (attack && item && !asClub) ? countsAsOne(item, natural) : "", dieShown = asOne ? natural : null;
  if ( asOne ) { chosen.push(asOne); natural = 1; }
  let verdict = null, helped = false;
  // What holds only if the roll comes to so much (the number is on the item's own line): left out of what a lower roll ignores.
  const minOf = r => r.item ? (actor.items.get(r.item)?.system.modifiers?.[r.index]?.minTotal ?? 0) : 0;
  const reaching = reminders.filter(r => !(minOf(r) > roll.total));
  // One target: the attack is set against its Reflex Defense, with whatever of the target's own counts
  // against an attack like this one, and its cover.
  // An attack that works out its own area (a vehicle's strafing run) is not judged here against the one creature marked.
  // (A parry is set against the attack it meets, not against a creature.)
  const aimedAt = (attack && !area && !choices?.parry && !choices?.ownArea && (game.user.targets.size === 1)) ? [...game.user.targets][0] : null;
  const covers = coverNow.map(c => c.level);
  // The defense attacked: Reflex Defense unless the weapon says another.
  // A hit that is a critical hit by how far it beat the defense, where something says so of this attack.
  // (Whether it hit the one creature it was set against: null where it was set against none.)
  let marginCrit = false, marginBy = null, beatBy5 = false, beatsFort = false, landed = null;
  const helping = attack && !area && (context.when.includes("aidAlly") ? "aidAlly" : context.when.includes("hinder") ? "hinder" : "");
  if ( helping ) {
    const sure = ((actor.system.modifiers?.totals?.["aid.sure"] ?? 0) + rollModifiers(reminders, ["aid.sure"], group, { ...context, tags: ["attack"] }).bonus) > 0, works = sure || ((natural !== 1) && ((natural === 20) || (roll.total >= SAGA.aidDefense)));
    const heavy = (helping === "hinder") ? heavyHinder(actor.system.modifiers).value : 0;
    chosen.push(game.i18n.format((helping === "hinder") ? (works ? (heavy ? "SAGA.Situation.hinderHeavy" : "SAGA.Situation.hinderWorks") : "SAGA.Situation.hinderFails") : works ? "SAGA.Situation.helpWorks" : "SAGA.Situation.helpFails",
      { defense: SAGA.aidDefense, name: aimedAt?.name ?? game.i18n.localize("SAGA.Cover.theTarget"), n: heavy || SAGA.aidBonus }));
    verdict = { kind: "help", defense: SAGA.aidDefense, how: helping };
    helped = works;
  }
  const versusKey = versusDefense ? versusDefense : (item?.system?.attackDefense && !asClub) ? item.system.attackDefense : "reflex";
  if ( !helping && aimedAt?.actor?.system.defenses?.reflex && !covers.includes("total") ) {
    const about = context.when.filter(key => SAGA.attackKeys.includes(key));
    // Whatever of the target's is against the creature it has marked: this attacker, if its mark is on them.
    const theirMarks = [...new Set(actor.effects.filter(e => e.active && e.flags?.[ID]?.mark).flatMap(e => [...((e.flags[ID].fromActor === aimedAt.actor.uuid) ? [e.flags[ID].mark] : []), `${e.flags[ID].fromActor}|${e.flags[ID].mark}`]))];
    // (What the attack is made with is known to it too: a defense against some weapons alone counts by itself.)
    const theirs = rollModifiers(aimedAt.actor.system.modifiers?.reminders ?? [], [`defense.${versusKey}`], "", { when: [...about, ...classKeys(actor)], skipPlain: true, marks: theirMarks, weaponNames: choices?.weaponNames ?? [],
      against: [actor.uuid], kinds: [...(stun ? ["stun"] : []), ...(choices?.kinds ?? [])] });
    // What this attack ignores of it: cover (so many steps, or what creatures give), the armor worn, dodge and deflection.
    // (Asked without the penalty for two weapons, which the answer would otherwise carry: it is no part of what is ignored.)
    const shed = key => (actor.system.modifiers?.totals?.[`ignore.${key}`] ?? 0) + rollModifiers(reaching, [`ignore.${key}`], group, { ...context, twoWeaponPenalty: 0, sources: new Set(choices?.sources ?? []) }).bonus;
    const cut = shed("cover"), soft = shed("softCover");
    const softOnly = !!choices?.cover?.length && choices.cover.every(c => c.soft);
    const eased = level => (soft && softOnly) ? "none" : COVER_LEVELS[Math.max(0, COVER_LEVELS.indexOf(level) - cut)] ?? level;
    let cover = aimed ? 0 : Math.max(0, ...covers.map(level => COVER_BONUS[eased(level)] ?? 0));
    const m2 = aimedAt.actor.system.modifiers, mineNow = attackerToken(actor);
    // The attacker shelters behind a creature: so does one who knows how to use that.
    if ( !aimed && !cover && aimedAt.actor.system.rules?.has("sharesCover") && mineNow && (mineNow.parent === aimedAt.document.parent)
      && coverForTokens(aimedAt.document, mineNow).reasons.some(x => x.startsWith("creature:")) ) { cover = COVER_BONUS.cover; chosen.push(game.i18n.format("SAGA.Roll.sharedCover", { name: aimedAt.name, bonus: cover })); }
    if ( cover ) cover += Math.max(0, ...coverNow.map(c => c.more ?? 0));
    // (A cover bonus of its own, already in its defense, is the same bonus: the better one counts.)
    if ( cover && (versusKey === "reflex") ) cover = Math.max(0, cover - (m2?.byType?.["defense.reflex"]?.cover ?? 0));
    if ( (cut || soft) && covers.some(level => (COVER_BONUS[level] ?? 0) > (COVER_BONUS[eased(level)] ?? 0)) ) chosen.push(game.i18n.localize("SAGA.Roll.coverIgnored"));
    // (A vehicle's pilot is caught off guard, or flanked, for it.)
    const theirRules = (aimedAt.actor.type === "vehicle") ? pilotOf(aimedAt.actor)?.system?.rules : aimedAt.actor.system.rules;
    const their = aimedAt.actor.system, bared = (versusKey === "reflex") ? ((shed("armor") ? (their.defenses.reflex.armor ?? 0) : 0) + (shed("dodge") ? (their.dodgeBonus ?? 0) : 0)) : 0;
    // (Its deflection bonus, or that of one thing alone: not twice, where dodge and deflection are both ignored.)
    const turned = ((versusKey === "reflex") && !shed("dodge")) ? deflectionLost(reminders, their.modifiers?.deflections, context.tags ?? []) : 0;
    if ( turned ) chosen.push(game.i18n.format("SAGA.Roll.deflected", { name: aimedAt.name, bonus: turned }));
    const dodges = their.modifiers?.byType?.["defense.reflex"]?.dodge ?? 0;
    if ( bared ) chosen.push(game.i18n.format("SAGA.Roll.bared", { name: aimedAt.name, bonus: bared }));
    // Flanked by one who knows how, or pressed from three sides: as good as flat-footed to this attacker.
    const pressed = (versusKey === "reflex") && !theirRules?.has("noFlank") && ((actor.system.rules?.has("flankersFlat") && context.when.includes("flanking"))
      || (actor.system.rules?.has("crowdFlat") && context.when.includes("adjacent") && ((choices?.allies?.counts?.allyNearTarget ?? choices?.allies?.allyNearTarget ?? 0) >= 2)));
    const open = !!shed("dex");
    const denied = (versusKey === "reflex") && (pressed || open || context.when.includes("targetUnaware") || context.when.includes("targetFlatFooted"))
      && (pressed || open || !theirRules?.has("uncannyDodge") || !!their.helpless);
    const instead = denied ? (their.modifiers?.totals?.["defense.denied"] ?? 0) : 0;
    const caught = denied ? (aimedAt.actor.system.defenses.reflex.dexBonus ?? 0) + (shed("dodge") ? 0 : dodges) - instead : 0;
    const dodged = denied && !shed("dodge") ? theirs.bonus - rollModifiers(aimedAt.actor.system.modifiers?.reminders ?? [], [`defense.${versusKey}`], "", { when: [...about, ...classKeys(actor)], skipPlain: true, marks: theirMarks, weaponNames: choices?.weaponNames ?? [], against: [actor.uuid], kinds: [...(stun ? ["stun"] : []), ...(choices?.kinds ?? [])], leaves: ["dodge"] }).bonus : 0;
    const was = ((versusKey === "reflex") && (context.when.includes("targetUnaware") || context.when.includes("targetFlatFooted"))) ? (aimedAt.actor.system.defenses.reflex.dexBonus ?? 0) : 0;
    void was;
    if ( caught > 0 ) chosen.push(game.i18n.format("SAGA.Roll.noDex", { name: aimedAt.name, bonus: caught }));
    // (Against another defense where the attack says so, a larger creature's size counts for it.)
    const bulk = choices?.sizeBonus ? (SAGA.powerSizeBonus?.[aimedAt.actor.system.size] ?? 0) : 0;
    if ( bulk ) chosen.push(game.i18n.format("SAGA.Roll.sizeBonus", { name: aimedAt.name, bonus: bulk }));
    // An attempt to disarm it: so much more on its Reflex Defense.
    const gripped = ((versusKey === "reflex") && context.when.includes("disarm")) ? DISARM_REFLEX : 0;
    if ( gripped ) chosen.push(game.i18n.format("SAGA.Roll.disarmReflex", { name: aimedAt.name, bonus: gripped }));
    const defense = aimedAt.actor.system.defenses[versusKey].total + theirs.bonus + ((versusKey === "reflex") ? cover : 0) - caught - bared - turned - dodged + bulk + gripped;
    // (A spirit: no attack touches it.)
    const ghost = (!!item && !!aimedAt.actor.system.rules?.has("incorporeal")) || !!aimedAt.actor.system.rules?.has("hologram");
    // A coup de grace hits a helpless creature by itself.
    const coup = context.when.includes("coupDeGrace") && (!!aimedAt.actor.system.helpless || !!aimedAt.actor.statuses?.has("unconscious"));
    const hit = !ghost && (coup || ((natural !== 1) && ((natural === 20) || (roll.total >= defense))));
    if ( ghost ) chosen.push(game.i18n.format(`SAGA.Template.passes${aimedAt.actor.system.rules?.has("hologram") ? "Hologram" : "Through"}`, { name: aimedAt.name }));
    const byMargin = critMargin(reminders, context.tags ?? []);
    beatBy5 = hit && ((roll.total - defense) >= 5);
    beatsFort = hit && (roll.total >= (aimedAt.actor.system.defenses.fortitude?.total ?? Infinity));
    landed = hit;
    marginCrit = hit && (byMargin !== null) && ((roll.total - defense) >= byMargin);
    marginBy = byMargin;
    // (Where on the card this is said: the card says it by the result as it then stands.)
    const judgedAt = chosen.push(game.i18n.format(hit ? "SAGA.Roll.hits" : "SAGA.Roll.misses", { name: aimedAt.name, defense: game.i18n.localize(`SAGA.Defense.${versusKey}`) })) - 1;
    await logEvent(actor, hit ? "attack" : "miss", [aimedAt.actor]);
    // (Only what the throw took from the stack comes back.)
    if ( !hit && item?.parent && !asClub && usesOneUp(item.system, !!thrown) && (rollModifiers(reminders, ["throw.returns"], group, context).bonus > 0) ) { await returnOne(item); chosen.push(game.i18n.format("SAGA.Roll.returned", { name: item.name })); }
    verdict = { kind: "attack", name: aimedAt.name, defense, target: aimedAt.actor.uuid, versus: versusKey, label: game.i18n.localize(`SAGA.Defense.${versusKey}`), ...(cover && (versusKey === "reflex") ? { cover } : {}), ...(ghost ? { never: true } : coup ? { sure: true } : {}), line: judgedAt };
    for ( const note of theirs.notes ) chosen.push(`${aimedAt.name}: ${note}`);
    // What of the target's needs its player's say-so against an attack like this one: named, not counted.
    const maybe = rollOptions(aimedAt.actor.system.modifiers?.reminders ?? [], [`defense.${versusKey}`], "", { when: about });
    for ( const b of maybe.bonuses ) chosen.push(game.i18n.format("SAGA.Roll.targetMay", { name: aimedAt.name, what: `${b.value > 0 ? "+" : ""}${b.value} ${b.label}` }));
  }
  // A check used on a creature: set against the defense chosen, with whatever of the creature's counts
  // against a check of this kind.
  // (A check in a skill challenge is against its DC, whoever is targeted.)
  const versus = String(choices?.call ?? "").startsWith("challenge:") ? "" : choices?.versus;
  const onto = (!attack && versus?.defense && (game.user.targets.size === 1)) ? [...game.user.targets][0] : null;
  // What the creature is immune to does nothing to it: by the kinds of effect this is, and the defense it is set against.
  const ofKinds = [...new Set([...(versus?.kinds ?? []), ...(choices?.kinds ?? [])])];
  const immune = onto?.actor ? immuneTo(immunitiesAgainst(onto.actor, actor), [...ofKinds, `${versus.defense}Defense`]) : null;
  if ( immune ) chosen.push(immuneLine(onto.name, immune));
  // Set against no defense, or an attack of such a kind: said of each creature targeted that is immune to it.
  if ( !onto && ofKinds.length ) for ( const aimed of game.user.targets ) {
    const entry = aimed.actor ? immuneTo(immunitiesAgainst(aimed.actor, actor), ofKinds) : null;
    if ( entry ) chosen.push(immuneLine(aimed.name, entry));
  }
  if ( !immune && onto?.actor?.system.defenses?.[versus.defense] ) {
    const lost = ["insight", "morale"].filter(type => ((actor.system.modifiers?.totals?.[`ignore.${type}`] ?? 0) + rollModifiers(reminders, [`ignore.${type}`], "", { tags: [...(choices?.tags ?? []), ...targets.map(t => t.replace("skill.", ""))] }).bonus) > 0);
    const left = lost.reduce((sum, type) => sum + (onto.actor.system.modifiers?.byType?.[`defense.${versus.defense}`]?.[type] ?? 0), 0);
    const theirs = rollModifiers(onto.actor.system.modifiers?.reminders ?? [], [`defense.${versus.defense}`], "", { leaves: lost, skipPlain: true, kinds: versus.kinds ?? [], when: [...classKeys(actor), ...(choices?.useKey ? [`use:${choices.useKey}`] : [])], tags: (choices?.tags ?? []).map(t => String(t).toLowerCase()), against: [actor.uuid] });
    if ( left ) chosen.push(game.i18n.format("SAGA.Roll.leftOut", { name: onto.name, bonus: left }));
    const defense = onto.actor.system.defenses[versus.defense].total - left + theirs.bonus + (versus.extra?.(onto.actor) ?? 0);
    const what = game.i18n.localize(`SAGA.Defense.${versus.defense}`);
    const judgedAt = chosen.push(game.i18n.format(roll.total >= defense ? "SAGA.Roll.beats" : "SAGA.Roll.fails", { name: onto.name, defense: what })) - 1;
    verdict = { kind: "versus", name: onto.name, defense, label: what, on: onto.actor.uuid, versus: versusDefense || versus.defense, line: judgedAt };
    for ( const note of theirs.notes ) chosen.push(`${onto.name}: ${note}`);
  }
  // A check against a difficulty: said on the card, with what the result brings.
  if ( (!attack || choices?.parry) && choices?.dc && (choices.dc.value !== null) ) {
    const d = choices.dc;
    const judgedAt = chosen.push(d.sure && (roll.total < d.value) ? game.i18n.format("SAGA.SkillUse.sureHelp", { dc: d.value }) : game.i18n.format(roll.total >= d.value ? "SAGA.SkillUse.succeeds" : "SAGA.SkillUse.failsDc", { dc: d.value, why: d.label ? ` (${d.label})` : "" })) - 1;
    if ( !verdict ) verdict = { kind: "dc", dc: d.value, ...(d.sure ? { sure: true } : {}), ...(d.label ? { why: d.label } : {}), line: judgedAt };
  }
  if ( choices?.outcome ) for ( const line of (choices.outcome(roll.total) ?? []) ) chosen.push(line);
  // A use that switches something on for whoever succeeds: until the start of their next turn.
  if ( choices?.gains ) await applyGains(actor, choices.gains, roll.total);
  if ( choices?.charged ) {
    await applyRuleEffect(actor, { name: game.i18n.localize("SAGA.Situation.chargeEffect"), text: game.i18n.localize("SAGA.Situation.chargeText"),
      modifiers: [{ target: "defense.reflex", value: SAGA.charge.reflex, formula: "", type: "", condition: "", group: "", useSkill: "" }], duration: "round" });
  }
  // An Initiative check made during an encounter is the character's place in it.
  // (Rolled as another skill that stands in for it, it is an Initiative check all the same.)
  // (One made to trick somebody, or in answer to somebody's trick, leaves the order as it is.)
  const asked = choices?.call ? (String(choices.call).includes(":") || !!game.messages.get(choices.call)?.flags?.[ID]?.call?.opposes) : false;
  const initiative = (targets.includes("skill.initiative") || targets.includes("initiative")) && !asked && (!choices?.useKey || (choices.useKey === SAGA.initiativeUse));
  if ( initiative ) await setInitiative(actor, roll.total);
  // An area attack: who is in the area, and what each of them takes.
  // (What the attack leaves out of a defense is kept with its area, for when it is judged again.)
  const ignores = (area && attack) ? Object.fromEntries(["cover", "armor", "dodge"].map(key => [key, (actor.system.modifiers?.totals?.[`ignore.${key}`] ?? 0) + rollModifiers(reminders.filter(r => !minOf(r)), [`ignore.${key}`], group, { ...context, twoWeaponPenalty: 0, sources: new Set(choices?.sources ?? []) }).bonus])) : {};
  if ( area ) area.ignores = ignores;
  // (And what it leaves out only if the roll comes to so much: judged with the total that stands.)
  if ( area && attack ) area.ignoresIf = reminders.filter(r => minOf(r) && String(r.target).startsWith("ignore.")).map(r => ({ key: r.target.slice(7), min: minOf(r), value: rollModifiers([r], [r.target], group, { ...context, twoWeaponPenalty: 0, sources: new Set(choices?.sources ?? []) }).bonus })).filter(x => x.value);
  // (And what the roll was made with, so that what counts against one creature in it alone can be added for that one.)
  if ( area && attack ) area.rolled = { targets, group, when: context.when, weaponNames: context.weaponNames, tags: context.tags, sources: [...(choices?.sources ?? [])], confirmed: [...(choices?.confirmed ?? [])], distance: context.distance, twoWeaponPenalty: context.twoWeaponPenalty };
  // Several creatures attacked one by one with the one damage: each after the first has an attack roll of its own.
  if ( area?.exact && attack && (area.tokens?.length > 1) && !area.dice ) { area.dice = {}; for ( const id of area.tokens.slice(1) ) area.dice[id] = (await new foundry.dice.Roll("1d20").evaluate()).total; }
  // (A weapon set against another defense than Reflex is so over an area as well: kept with the area, for when it is judged again.)
  if ( area && item?.system?.attackDefense ) area.versus = item.system.attackDefense;
  const struck = area ? resolveArea(actor, area, { total: roll.total, natural, ignores, types: item ? [item.system.damageType, item.system.damageTypeAlt].filter(Boolean) : [] }) : null;
  // Rerolls are decided after seeing the die, so they wait on the card. A die rolled twice, or not
  // rolled at all, has none.
  const rerolls = (choices && (mode === "roll")) ? (choices.rerolls ?? []).filter(r => (r.keep === "ten") ? (natural < 10) : (r.keep !== "twenty") || ((natural >= r.least) && (natural < 20))) : [];

  // What this roll set off.
  const triggers = [];
  let banner = "";
  // A natural 1 on a check that is not an attack is only worth a banner if something reacts to it.
  const after1 = (natural === 1) ? rollModifiers(reminders, targets, group, { ...context, triggers: ["natural1"] }).triggered : [];
  if ( natural === 20 ) triggers.push("natural20");
  if ( natural === 1 ) triggers.push("natural1");
  if ( natural >= 19 ) triggers.push("natural19");
  if ( attack && !area && context.when.includes("coupDeGrace") && (verdict?.kind === "attack") ) { triggers.push("crit"); banner = "SAGA.Roll.coupDeGrace"; }
  else if ( area && (natural === 20) ) banner = "SAGA.Area.natural20";
  else if ( attack && (natural === 20) ) { triggers.push("crit"); banner = "SAGA.Roll.critical"; }
  else if ( attack && marginCrit ) { triggers.push("crit"); banner = "SAGA.Roll.criticalMargin"; }
  // (Inside a threat range made wider, it is a critical hit only if it hits. Set against nobody, it is said as a threat.)
  else if ( attack && (natural >= critRange) && (landed !== false) ) { triggers.push("crit"); banner = "SAGA.Roll.criticalThreat"; }
  else if ( attack && (natural === 1) ) banner = "SAGA.Roll.natural1";
  else if ( natural === 20 ) banner = "SAGA.Roll.natural20";
  else if ( (natural === 1) && after1.length ) banner = "SAGA.Roll.natural1Plain";
  // One short of the weapon's critical range, on an attack that did not miss: what widens the range once the die is seen is offered.
  if ( attack && !area && (natural === critRange - 1) && (landed !== false) && !triggers.includes("crit") ) triggers.push("nearCrit");
  const after = rollModifiers(reminders, targets, group, { ...context, triggers });

  // Talents with something to apply when this happens.
  const offers = offersOn(actor, triggers, targets, group, item?.id ?? "");

  const crit = triggers.includes("crit");
  const buttons = [];
  const harmless = attack && harmlessDeed(reminders, context.when, group);
  const gentle = attack && gentleWay(actor, reminders, item, choices?.sources ?? []);
  if ( item && !helping && !harmless && !gentle ) {
    buttons.push(`<button type="button" data-saga-damage="normal">${game.i18n.localize("SAGA.Roll.rollDamage")}</button>`);
    // A double weapon's other end has damage of its own. (An attack made with that end deals that, and has no button for the first.)
    if ( item.system.damage2 && !asClub && !choices?.secondEnd ) buttons.push(`<button type="button" data-saga-damage="second">${game.i18n.localize("SAGA.Roll.rollDamageSecond")}</button>`);
    if ( crit && !area ) buttons.push(`<button type="button" data-saga-damage="crit">${game.i18n.localize("SAGA.Roll.rollCritDamage")}</button>`);
  }
  const damageKinds = (item && !helping && !harmless && !gentle) ? ["normal", ...((item.system.damage2 && !asClub && !choices?.secondEnd) ? ["second"] : []), ...((crit && !area) ? ["crit"] : [])] : [];
  // A Force Point is spent after seeing the roll: a button on the card, for a character that has Force Points.
  if ( actor.system.forcePoints ) buttons.push(forceButton());
  offers.forEach((offer, i) => buttons.push(`<button type="button" data-saga-offer="${i}">${escape(offer.label)}</button>`));
  rerolls.forEach((r, i) => buttons.push(`<button type="button" class="saga-reroll" data-saga-reroll="${i}" data-tooltip="${escape(r.label)}"><i class="fa-solid fa-${(r.keep === "add") ? "plus" : "dice-d20"}" inert></i> ${escape((r.keep === "add") ? game.i18n.format("SAGA.Check.addButton", { source: r.source, bonus: r.bonus ?? 0 }) : game.i18n.format("SAGA.Check.rerollButton", { source: r.costsForce ? game.i18n.format("SAGA.Check.forAPoint", { source: r.source }) : r.source, keep: game.i18n.localize(`SAGA.Check.keep.${r.keep}`) }))}${r.action ? ` ${actionIcon(r.action)}` : ""}</button>`));

  // What lasts for one attack is used up by this one.
  // What lasts for a whole attack action is used up by its last attack; until then it only lends its damage.
  const carried = attack ? [...await endSpentEffects(actor, "attack", context.marks ?? [], { ranged: attack.kind === "ranged", tags: context.tags }),
    ...await endSpentEffects(actor, "attackAction", context.marks ?? [], { keep: choices?.lastOfAction === false })] : [];
  // Something that lasts while its user goes on attacking (Combat Trance): this was an attack.
  if ( attack && actor.isOwner ) for ( const e of actor.effects.filter(x => x.flags?.[ID]?.eachRound && !x.flags[ID].struck) ) await e.setFlag(ID, "struck", true);
  // What ends once its bonus is chosen: chosen now.
  const ticked = new Set((choices?.bonuses ?? []).map(e => e?.source).filter(Boolean));
  const usedUp = ticked.size ? actor.effects.filter(e => e.flags?.[ID]?.endsWhenChosen && (ticked.has(e.name) || ticked.has(e.flags[ID].from))).map(e => e.id) : [];
  if ( usedUp.length && actor.isOwner ) await actor.deleteEmbeddedDocuments("ActiveEffect", usedUp);
  const made = await roll.toMessage({
    speaker: speakerFor(actor),
    flavor: escape(flavor),
    flags: { [ID]: { roll: { actor: actor.uuid, round: fight ? `${fight.id}.${fight.round}` : "", turn: fight ? `${fight.id}.${fight.round}.${fight.turn}` : attack ? turnKey() : "", critRange: attack ? critRange : null, ...((attack && (marginBy !== null)) ? { critMargin: marginBy } : {}), ...(gentle ? { noDamage: true } : {}), item: item?.id ?? null, itemFrom: item?.flags?.[ID]?.borrowed ?? "", targets, group, weaponNames: choices?.weaponNames ?? [], tags: choices?.tags ?? [], offers, asClub, aimed, stun, thrown, secondEnd: !!choices?.secondEnd && !!item?.system.damage2 && !asClub, when: [...(choices?.when ?? []), ...run, ...(beatBy5 ? ["beatBy5"] : []), ...(beatsFort ? ["beatsFortitude"] : [])], sources: choices?.sources ?? [...new Set((choices?.bonuses ?? []).map(e => e?.source).filter(Boolean))], distance: choices?.distance ?? null, allies: choices?.allies ?? null, damageType: choices?.damageType ?? "", area: struck?.targets ?? null,
      name: flavor, total: roll.total, natural, verdict, gains: choices?.gains ?? null, fixedDamage: choices?.fixedDamage ?? null, call: choices?.call ?? null, areaIn: area ?? null, damageKinds, initiative, maim: !!choices?.maim, forceDie: choices?.forceDie ?? null, power: choices?.power ?? null, ship: choices?.ship ?? null,
      // What an effect used up by this attack said of its damage: the damage roll from this card still has it.
      carried,
      // What the card is drawn from (module/card.mjs). A reroll or a Force Point adds to "history".
      card: { title: flavor, sub: actor.name, banner: banner ? game.i18n.format(banner, { natural, margin: marginBy }) : "", crit, lines: chosen, notes: [...after.triggered, ...before.notes],
        remember: choices?.remember ?? [], mod: finalMod, dice, ...(dieShown ? { die: dieShown } : {}), attack: !!attack, areaKind: area?.kind ?? "",
        // (What is on the weapon: a poison.)
        ...((attack && item?.flags?.[ID]?.coated?.name && !asClub) ? { tags: [game.i18n.format("SAGA.Hazard.onIt", { poison: item.flags[ID].coated.name })] } : {}) },
      history: [],
      check: rerolls.length ? { name: flavor, mod: finalMod, natural, total: roll.total, rerolls, rerolled: "", floor: choices?.floor ?? null } : null } } }
  }, choices?.private ? { messageMode: "gm" } : {});
  // A natural 1 with a weapon whose parts answer that: its blade goes out, or it stops working.
  // (What it did is kept on the card: a reroll that takes the 1's place undoes it, see rerollCheck.)
  if ( attack && item && !asClub && (natural === 1) ) { const did = await weaponFumbles(actor, item); if ( did && made?.canUserModify?.(game.user, "update") ) await made.update({ [`flags.${ID}.roll.fumbled`]: did }); }
  // Help with an attack that came off: given once its card is there, so that whoever answers it has something to answer.
  if ( helped ) setTimeout(() => helpAttack(actor, helping, aimedAt, made), 50);
  return made;
}

/* -------------------------------------------- */
/*  The roll dialog                             */
/* -------------------------------------------- */

/**
 * What an attack's damage asks the player about, when nothing of the same item is asked about the attack itself: an option of
 * the attack like any other, whose damage then counts ("Mighty Swing: +1 die").
 */
export function damageChoices(reminders, kind, group, context, have) {
  const named = new Set([...have.bonuses, ...have.notes].map(e => e.source));
  const about = [`damage.${kind}`, "ignore.dr", "ignore.threshold", "ignore.cover", "ignore.softCover", "ignore.armor", "ignore.dodge", "ignore.dex", "damage.times", "damage.max", "damage.afterStun", "damage.stun", "crit.times", "crit.wider", "critRange", "force.toDamage", "attack.shape", "aid.damage"];
  const found = rollOptions(reminders.filter(r => r.confirm && !r.kind && !named.has(r.source)), about, group, context), once = new Set();
  return [...found.bonuses, ...found.notes].filter(e => !once.has(e.source) && once.add(e.source)).map(({ value, dice, ...e }) => ({ ...e, damageOnly: true }));
}

/** What a defense is raised by for one check: what the use says of the creature, and what was picked in its window (rows that raise its DC). */
const extraOf = (use, picked) => (use?.versusExtra || picked?.versusMore) ? them => (use?.versusExtra?.(them) ?? 0) + (picked?.versusMore ?? 0) : null;

/**
 * Ask how a skill or ability check is made, then roll it. The dialog offers only what this character
 * has: a typed bonus, their conditional bonuses and special uses as tick boxes, taking 10 or 20, and
 * any way they have to roll twice. Rerolls are not asked about here: they become buttons on the card.
 * @param {Actor} actor
 * @param {object} o   As for rollCheck: mod, flavor, targets
 * @param {boolean} [o.fast]  Skip the dialog and roll at once (shift-click)
 * @param {boolean} [o.untrained]  A skill used untrained: taking 10 is then not allowed, unless a trait of theirs says otherwise
 * @param {string[]} [o.optionTargets]  A check of one skill made with another's modifier is still a check of the first: what lets that
 *   one be taken as 10 or 20, or be rolled twice, is offered here too. Never part of the number rolled.
 */
export async function promptCheck(actor, { mod, flavor, targets, fast = false, untrained = false, attack = null, use = null, optionTargets = [] }) {
  shotAt = (attack && use?.from) || null;
  // Dead, unconscious or shut down, it attacks nobody and uses no skill.
  if ( (attack || targets.some(t => t.startsWith("skill."))) && !mayAct(actor) ) return null;
  // (Kept from every attack: a player is refused before anything is chosen; the GM is told as it is rolled.)
  if ( attack && !game.user.isGM && neverAttacks(actor) ) return null;
  // (What asks for a check of its own and names no defense has nothing to do with whoever happens to be targeted.)
  if ( !attack && use && (use.versus === undefined) ) use = { ...use, versus: false, notice: use.notice ?? false };
  // (Kept from noticing somebody: no such check on them.)
  if ( targets.includes("skill.perception") && (await import("./minddeeds.mjs")).mayNotNotice(actor, targets, use?.call ?? null) ) return null;
  // A mind too simple for a weapon it was not made for: a player is refused, the GM told.
  if ( attack?.item && attack.props?.includes("notProficient") && actor.system.rules?.has("onlyProficient") ) { ui.notifications.warn(game.i18n.format("SAGA.Roll.onlyProficient", { name: actor.name, weapon: attack.item.name })); if ( !game.user.isGM ) return null; }
  // (No Use the Force check without Force Sensitivity, nor where the Force fails.)
  if ( !attack && targets.includes("skill.useTheForce") && !(await import("./creatures.mjs")).mayUseForce(actor, (use?.when ?? []).find(k => k.startsWith("use:"))?.slice(4)) ) return null;
  // Something of theirs rules the skill out (a rage): a player is refused, the GM is told and may go on. (A named use has asked already: skilluse.mjs.)
  const ruledOut = (attack || use?.barAsked) ? null : targets.filter(t => t.startsWith("skill.") && (t !== "skill.all")).map(t => ({ skill: t.slice(6), by: barredBy(actor.system.modifiers?.reminders, t.slice(6), use?.tags ?? []) })).find(x => x.by);
  if ( ruledOut ) { ui.notifications.warn(game.i18n.format("SAGA.SkillUse.barredSkill", { name: actor.name, skill: game.i18n.localize(`SAGA.Skill.${ruledOut.skill}`), source: ruledOut.by.source })); if ( !game.user.isGM ) return null; }
  // A skill check made with biotech its user is not trained for (biotech.mjs): what it takes off, said on the roll.
  // What it is made with and where, as far as something of theirs asks: known by itself, or one choice in this window (usedwith.mjs).
  if ( !attack ) use = withThings(actor, use, targets, [...(use?.tags ?? []), ...targets.filter(t => t.startsWith("skill.") && (t !== "skill.all")).map(t => t.slice(6))]);
  const unfamiliar = sources => attack ? [] : unfamiliarLine(actor, { targets, needs: use?.needs ?? [], useKey: use?.key ?? "", sources });
  const mods = attack?.item ? { ...actor.system.modifiers, reminders: linesFor(actor, attack.item, !!attack.asClub, attack.group ?? "") } : actor.system.modifiers;
  // What is already known about the attack when the dialog opens: the weapon, and where the target is.
  const early = attack ? detectRange(actor, attack.item, attack.thrown) : null;
  const props = attack ? (attack.props ?? [attack.kind, "unarmed"]) : [];
  // What this roll is, by name: modifiers tied to particular powers or uses look for these.
  // (The skill itself is one of them: what counts for some skills only is tied to those.)
  const tags = [...(use?.tags ?? []), ...(untrained ? ["untrained"] : []), ...targets.filter(t => t.startsWith("skill.") && (t !== "skill.all")).map(t => t.slice(6))].map(tag => String(tag).trim().toLowerCase()).filter(Boolean);
  const options = rollOptions(mods.reminders, targets, attack?.group ?? "", { tags, craft: use?.craft ?? "", marks: attack ? (rollContext(actor).marks ?? []) : [], when: [...props, ...(use?.when ?? []), ...(attack ? detectSituation(actor, attack.kind === "melee").fixed : [])],
    undecided: [...SAGA.whenUndecided, "pointBlank", "beyondPointBlank", "shortOrCloser", "adjacent", "cover"], distance: early?.distance ?? null, weaponNames: attack?.names ?? [] });
  if ( optionTargets.length ) {
    const also = rollOptions(mods.reminders, optionTargets, "", { tags: [...tags, ...optionTargets.filter(t => t.startsWith("skill.")).map(t => t.slice(6).toLowerCase())], when: use?.when ?? [], undecided: SAGA.whenUndecided });
    for ( const key of ["take10", "take20", "twice"] ) options[key] = [...options[key], ...also[key].filter(e => !options[key].some(o => (o.item === e.item) && (o.index === e.index)))];
  }
  options.bonuses = mergePaid(options.bonuses);
  if ( attack ) options.notes.push(...damageChoices(mods.reminders, attack.kind, attack.group ?? "", { tags, when: [...props, ...(use?.when ?? []), ...detectSituation(actor, attack.kind === "melee").fixed],
    undecided: [...SAGA.whenUndecided, "pointBlank", "beyondPointBlank", "shortOrCloser", "adjacent", "cover"], distance: early?.distance ?? null, weaponNames: attack.names ?? [] }, options));
  // Rolled twice by what it is ("to start a dogfight, roll twice"): no choice of the player's.
  const tied = attack ? null : use?.twice ? { source: use.twice, label: use.twice, keep: "better", count: 2 } : (options.twice.filter(e => e.tied).sort((a, b) => (b.count ?? 2) - (a.count ?? 2))[0] ?? null);
  // Two weapons in hand, or a double weapon: both may be attacked with, at a penalty.
  // Two weapons are chosen in the dialog, as part of a full attack: an attack rolled at once is a single one.
  const twoOn = false;
  // What it costs this attack, after whatever of theirs reduces it.
  const twoNet = twoOn ? rollModifiers(mods.reminders, targets, attack.group ?? "", { when: [...props, "twoWeapons"], weaponNames: attack.names ?? [], twoWeaponPenalty: SAGA.twoWeaponPenalty, skipPlain: true }).several : 0;
  // Trades of an amount for something else (so much off the attack for as much damage): made in this dialog.
  const trades = fast ? [] : tradesFor(actor, targets);
  // The circumstances something of this character's is tied to: only those are worth showing or asking about.
  // Being unaware or flat-footed costs the target its Dexterity bonus whoever attacks, so those always count.
  const usedKeys = new Set(["targetUnaware", "targetFlatFooted", ...mods.reminders.flatMap(r => [...(r.when ?? []), ...(r.whenAny ?? []), ...(r.unless ?? []), r.perAlly ?? ""])]);
  // A note is a choice when ticking it does something: it uses up a use, takes an action or shots, or brings
  // its item's damage with it. Anything else is only a rule to remember, and is listed without a box.
  const carriesDamage = new Set(mods.reminders.filter(r => (r.target ?? "").startsWith("damage.") && r.condition && (r.value || r.dice || r.extraDamage)).map(r => r.source));
  if ( attack?.item && (attack.item.system.carry === "carried") && !attack.item.system.natural ) {
    const found = rollOptions(mods.reminders, ["attack.draws"], attack.group ?? "", { tags, when: props, undecided: SAGA.whenUndecided, weaponNames: attack.names ?? [] });
    options.notes.push(...[...found.bonuses, ...found.notes].map(({ value, dice, ...e }) => ({ ...e, draws: true })));
  }
  // What can never be so with this weapon (autofire, stun) is not offered: only what is not so just now is shown switched off.
  const gun = attack?.item?.system ?? null, lineOf = new Map(mods.reminders.filter(r => r.item).map(r => [`${r.item}:${r.index}`, r]));
  const suits = (e, s = gun) => { const when = lineOf.get(`${e.item}:${e.index}`)?.when ?? []; return !((e.sprays || when.includes("autofire")) && !s?.autofire) && !(when.includes("stun") && !s?.stun); };
  // (One that fires a single shot a round has no use for what takes several.)
  const lone = (e, s = gun) => { const r = lineOf.get(`${e.item}:${e.index}`); return !!s?.oneShot && !!r && ((r.attacks > 0) || (r.shots > 1) || (r.type === "multiattack")); };
  if ( attack ) for ( const key of ["bonuses", "notes"] ) options[key] = options[key].filter(e => suits(e) && !lone(e));
  const isChoice = n => !!(n.damageOnly || n.draws || n.per || n.action || n.shots || carriesDamage.has(n.source));
  // (Another action for a use of a skill is chosen in the list of what the use takes, not ticked besides.)
  const inList = n => !!(use?.actionOf && n.action && ((n.skillUse && (n.action !== use.action)) || n.replaces));
  const choiceNotes = options.notes.filter(n => isChoice(n) && !inList(n)), plainNotes = options.notes.filter(n => !isChoice(n));
  // What rollCheck needs to know about an attack, besides the choices.
  const pass = attack ? { group: attack.group ?? "", attack: true, item: attack.item ?? null, critRange: attack.critRange ?? 20, asClub: !!attack.asClub, thrown: !!attack.thrown } : {};
  const covers = attack ? detectCover(actor, attack.kind === "melee") : [];
  const range = attack ? detectRange(actor, attack.item, attack.thrown) : null;
  const situation = attack ? detectSituation(actor, attack.kind === "melee") : null;
  const notice = (attack || (use?.notice === false)) ? null : detectNotice(actor, targets);
  const melee = (attack?.kind === "melee") ? detectReach(actor, attack.item) : null;
  if ( fast ) {
    if ( attack && !(await mayAttack(actor, { melee: attack.kind === "melee" })) ) return null;
    // It does not get that far: a player is refused, the GM told.
    if ( attack && !use?.free && !use?.parry && outOfTurn(actor) ) ui.notifications.warn(game.i18n.format("SAGA.Turn.notYours", { name: actor.name }));
    const fired = attack ? firingOf(attack.item) : null, short = (attack && !use?.parry && !overArea(actor, attack.item, fired)) ? tooFar(actor, attack.item, { kind: attack.kind, thrown: !!attack.thrown, stun: fired.stun }) : "";
    if ( short ) { ui.notifications.warn(short); if ( !game.user.isGM ) return null; }
    // Not enough loaded for it: known before anything is paid or placed.
    if ( attack?.item && !attack.thrown && !attack.asClub && !(await enoughShots(attack.item, shotsFor({ autofire: fired.autofire }), { stun: fired.stun })) ) return null;
    // An attack is a standard action of the turn.
    if ( attack && !use?.free && !(await takeAction(actor, "standard", { what: attack.item ? called(attack.item) : flavor, attack: true })) ) return null;
    // A use of a skill takes the action it says, with its usual difficulty.
    if ( use?.action && !(await takeAction(actor, use.action, { times: use.optionOf?.({})?.actionTimes ?? use.actionTimes ?? 1, what: flavor, targets, named: use?.named ?? "" })) ) return null;
    if ( use?.costsForce && !(await spendForcePoint(actor, { item: use.payer })) ) return null;
    const plainUse = use?.resolve ? use.resolve({}) : null;
    // Rolled at once, with no dialog. A burst or splash weapon is still an area attack; autofire needs the dialog.
    const firing = firingOf(attack?.item);
    const area = attack ? await chooseArea(actor, attack.item, firing) : null;
    if ( area === false ) return null;
    // Its shots are taken once the attack is on: a placement called off uses none.
    if ( attack && !attack.thrown && !attack.asClub && !(await useShots(attack.item, shotsFor({ autofire: firingOf(attack.item).autofire }), { stun: firingOf(attack.item).stun })) ) return null;
    // A grenade, or one of a handful of knives: thrown, it is gone.
    if ( attack?.item && !attack.asClub && usesOneUp(attack.item.system, !!attack.thrown) && !(await throwOne(attack.item)) ) return null;
    // One weapon thrown from the hand: it is on the floor now.
    if ( attack?.item && attack.thrown && !attack.item.system.stackable && attack.item.isOwner ) await attack.item.update({ "system.carry": "dropped" });
    const reach = attack ? rangeChoice(range, range?.band, { item: attack.item, stun: firing.stun, aim: !!use?.aimed, distance: placedDistance(actor, area) }) : { fixed: [], notes: [], band: "" };
    const outOfReach = (melee && (melee.away !== null) && (melee.away > melee.reach)) ? [game.i18n.format("SAGA.Range.reachOut", melee)] : [];
    return rollCheck(actor, { mod, flavor, targets, ...pass, area, stun: firing.stun,
      choices: { mode: tied ? "twice" : "roll", twice: tied, rerolls: [...options.rerolls, ...(plainUse?.rerolls ?? [])], floor: options.floor, cover: area ? [] : covers, notes: [...saidOf(attack), ...reach.notes, ...outOfReach, ...(plainUse?.notes ?? [])],
        dc: plainUse?.dc ?? null, outcome: plainUse?.outcome ?? null, gains: plainUse?.gains ?? null, call: use?.call ?? null, private: !!use?.private, power: use?.power ?? null, tags, useKey: use?.key ?? "", kinds: use?.kinds ?? [], versus: (use?.versus && !attack) ? { defense: use.versus, kinds: use.kinds ?? [], extra: extraOf(use, plainUse) } : null,
        distance: placedDistance(actor, area) ?? range?.distance ?? null, weaponNames: attack?.names ?? [], allies: situation?.allies ?? null,
        twoWeaponPenalty: twoOn ? SAGA.twoWeaponPenalty : 0,
        when: attack ? [...circumstances({ ranged: attack.kind === "ranged", band: reach.band, melee, range, cover: area ? [] : covers, firing, area, props, situation, twoWeapons: twoOn }), ...(use?.kind ? [use.kind] : [])] : [...(use?.when ?? []), ...(plainUse?.when ?? [])],
        fixed: [...(plainUse?.fixed ?? []), ...(firing.autofire ? [{ value: SAGA.autofirePenalty, label: game.i18n.localize("SAGA.Area.autofire") }] : []), ...reach.fixed, ...unfamiliar([])] } });
  }

  // What was already used this encounter or today is shown, but cannot be picked.
  const isSpent = e => optionSpent(actor, e);
  const spentNote = e => isSpent(e) ? ` <em class="spent">${game.i18n.localize(`SAGA.Check.used.${e.span || "encounter"}`)}</em>` : "";
  // Traits that allow taking 10 or 20 a limited number of times are options of their own, so their use can be counted.
  const free10 = options.take10.filter(t => !t.per), limited10 = options.take10.filter(t => t.per);
  const free20 = options.take20.filter(t => !t.per), limited20 = options.take20.filter(t => t.per);
  const competence = targets.reduce((sum, target) => sum + (mods.competence?.[target] ?? 0), 0);
  const L = key => game.i18n.localize(`SAGA.Check.${key}`);
  const tick = (name, label, e) => `<label class="saga-tick${isSpent(e) ? " off" : ""}"><input type="checkbox" name="${name}"${isSpent(e) ? " disabled" : ""}><span>${escape(label)}${e?.action ? ` ${actionIcon(e.action)}` : ""}${spentNote(e)}</span></label>`;
  const traits = entries => entries.map(e => `<small class="trait">${escape(e.label)}</small>`).join("");
  // Taking 10 is not allowed on a skill used untrained, unless something of theirs allows it.
  // Nor in a fight: threats and distractions rule it out, unless something of theirs says otherwise.
  const inFight = !!fightOf(actor) || (!!game.combat?.started && game.combat.combatants.some(c => c.actor?.uuid === actor.uuid));
  // (A use that cannot be made so can, where something of theirs says it of that very use.)
  const use10 = (use?.take10 === false) && !free10.some(t => t.skillUse);
  const no10 = ((untrained || inFight) && !free10.length) || use10;
  // Taking 20 needs time and no threat: not in a fight either, unless something of theirs allows it.
  // (Some skills allow no 20 at all, but for something of theirs that names the skill.)
  const never20 = targets.some(t => t.startsWith("skill.") && SAGA.noTake20.includes(t.slice(6))) && !free20.length;
  const no20 = never20 || (use?.take20 === false) || (inFight && !free20.length);
  const signed = n => `${n >= 0 ? "+" : "\u2212"}${Math.abs(n)}`;
  // The number at the top is the one on the sheet, so the two never disagree.
  const shown = attack?.shown ?? use?.shown ?? mod;
  // One of a few set amounts, by what each does to the roll.
  const stepPick = (t, i) => `<select name="trade.${i}">${[0, ...t.steps].map(n => `<option value="${n}"${n === t.current ? " selected" : ""}>${n ? signed(t.deltas[n]) : escape(game.i18n.localize("SAGA.AttackDialog.tradeNone"))}</option>`).join("")}</select>`;
  // What it is set against, where that is settled and nothing in the window asks about it.
  const set = (!attack && use?.resolve && (!use.key || use.given)) ? use.resolve({})?.dc?.value : null;
  const plainContent = () => `<div class="saga-roll-dialog">
    <p class="headline"><span>${escape(flavor)}</span><strong>${signed(shown)}</strong></p>
    ${Number.isFinite(set) ? `<p class="saga-known"><span>${escape(game.i18n.format("SAGA.SkillUse.dcIs", { dc: set }))}</span></p>` : ""}
    <div class="form-group"><label for="saga-manual">${L("manual")}</label>
      <div class="form-fields"><input id="saga-manual" type="number" name="manual" value="0" step="1" autofocus></div></div>
    ${trades.map((t, i) => `<div class="form-group saga-trade"><label>${escape(t.name)}${t.action ? ` ${actionIcon(t.action)}` : ""}</label>
      <div class="form-fields">${t.steps.length ? stepPick(t, i) : `<range-picker name="trade.${i}" min="0" max="${t.max}" step="1" value="${t.current}"></range-picker>`}</div></div>`).join("")}
    ${(attack && !use?.parry) ? partFieldset() : ""}
    ${attack ? fireFieldset(attack.item, { twoWeapons: twoOn ? twoNet : null }) : ""}
    ${attack ? rangeFieldset(range, attack.item) : ""}
    ${melee ? reachFieldset(melee) : ""}
    ${attack ? situationFieldset(situation, attack.kind, usedKeys) : ""}
    ${notice ? noticeFieldset(notice) : ""}
    ${use?.html ?? ""}
    ${attack ? "" : versusFieldset(targets, use?.versus)}
    ${attack ? coverFieldset(covers, attack.kind) : ""}
    ${options.bonuses.length ? `<fieldset><legend>${L("bonuses")}</legend>
      ${options.bonuses.map((b, i) => tick(`bonus.${i}`, `${signed(b.value)} ${b.label}`, b)).join("")}</fieldset>` : ""}
    ${choiceNotes.length ? `<fieldset><legend>${L("notes")}</legend>
      ${choiceNotes.map((n, i) => tick(`note.${i}`, n.label, n)).join("")}</fieldset>` : ""}
    ${plainNotes.length ? `<details class="saga-byhand saga-remember"><summary>${L("remember")} (${plainNotes.length})</summary><ul>${plainNotes.map(n => `<li>${escape(n.label)}</li>`).join("")}</ul></details>` : ""}
    ${options.rerolls.length ? `<p class="hint">${escape(game.i18n.format("SAGA.Check.rerollHint", { sources: [...new Set(options.rerolls.map(r => r.source))].join(", ") }))}</p>` : ""}
  </div>`;

  // ---- The attack dialog: choices on the left, what the attack comes to on the right ----
  const AD = (key, data) => data ? game.i18n.format(`SAGA.AttackDialog.${key}`, data) : game.i18n.localize(`SAGA.AttackDialog.${key}`);
  const offers = attack ? actor.items.filter(i => i.system.offerOnAttack) : [];
  // The second weapon of a full attack with two: the other one in hand, or the other end of a double weapon.
  // (A lightsaber whose blade is out is no weapon to a player.)
  const otherWeapon = attack?.item ? (actor.items.find(i => (i.type === "weapon") && (i.id !== attack.item.id) && (i.system.carry === "held") && (game.user.isGM || !isOut(i))) ?? (attack.item.system.damage2 ? attack.item : null)) : null;
  const canTwo = !use?.only && !!attack?.item && !attack.asClub && !!actor.system.canTwoWeapons && !!otherWeapon;

  const optionKey = o => `${o.item}:${o.index}`;
  const mainKeys = new Set([...options.bonuses, ...choiceNotes].map(optionKey));
  const second = (canTwo && (otherWeapon.id !== attack.item.id)) ? (() => {
    const w = weaponNumbers(actor, otherWeapon, rollContext(actor));
    const r = detectRange(actor, otherWeapon, false);
    const o = rollOptions(mods.reminders, [`attack.${w.kind}`], w.group, { tags, when: [...w.props, ...(situation?.fixed ?? [])],
      undecided: [...SAGA.whenUndecided, "pointBlank", "beyondPointBlank", "shortOrCloser", "adjacent", "cover"], distance: r?.distance ?? null, weaponNames: w.names });
    o.notes.push(...damageChoices(mods.reminders, w.kind, w.group, { tags, when: [...w.props, ...(situation?.fixed ?? [])],
      undecided: [...SAGA.whenUndecided, "pointBlank", "beyondPointBlank", "shortOrCloser", "adjacent", "cover"], distance: r?.distance ?? null, weaponNames: w.names }, o));
    for ( const key of ["bonuses", "notes"] ) o[key] = o[key].filter(e => suits(e, otherWeapon.system) && !lone(e, otherWeapon.system));
    const notes = o.notes.filter(isChoice);
    // What it shares with the first weapon follows that weapon's chips; the rest are its own.
    return { w, range: r, melee: (w.kind === "melee") ? detectReach(actor, otherWeapon) : null, bonuses: o.bonuses, notes,
      ownBonuses: o.bonuses.filter(e => !mainKeys.has(optionKey(e))), ownNotes: notes.filter(e => !mainKeys.has(optionKey(e))) };
  })() : null;

  /** Everything the dialog says, as rollCheck takes it. Nothing here costs or changes anything, so the preview uses it too. */
  const choicesFor = (p, area = null) => {
    const q = { ...p };
    const k = ["charge", "fullAttack", "opportunity", "coupDeGrace"].includes(q.kind) ? q.kind : (q.kind ? "" : (use?.kind ?? ""));
    if ( k ) q[`sit.${k}`] = true;
    if ( q.setting ) Object.assign(q, modePicked(q.setting));
    const full = k === "fullAttack";
    const two = full && canTwo && !!q.twoWeapons;
    const forceDie = options.forceDice.filter((n, i) => q[`force.${i}`]);
    const cover = covers.map((c, i) => ({ ...c, level: COVER_LEVELS.includes(q[`cover.${i}`]) ? q[`cover.${i}`] : c.level, why: (q[`cover.${i}`] === c.level) ? c.why : "" }));
    const firing = firingOf(attack.item, q);
    const reach = rangeChoice(range, q.band, { item: attack.item, stun: firing.stun, aim: !!q.aim, distance: placedDistance(actor, area) });
    const outOfReach = (melee && (melee.away !== null) && (melee.away > melee.reach)) ? [game.i18n.format("SAGA.Range.reachOut", melee)] : [];
    const usual = firing.autofire ? autofireOf(attack.item?.system, !!q.brace) : 0;
    // (At the squares it sprayed last turn, its penalty may be no more than something of the attacker's says.)
    const most = (firing.autofire && area?.same) ? rollModifiers(mods.reminders, ["autofire.most"], attack.group ?? "", { when: [...props, "autofire", "sameArea", ...(easedFire(q, attack.item) ? ["autofireEased"] : [])], weaponNames: attack.names ?? [] }).bonus : 0;
    const fireFixed = !usual ? [] : (most && (most > usual)) ? [{ value: most, label: game.i18n.localize("SAGA.Area.sameAgain") }] : [{ value: usual, label: game.i18n.localize(q.brace ? "SAGA.Area.braced" : "SAGA.Area.autofire") }];
    // (A grab said in this window is an unarmed attack at its penalty; one begun as a grab brings its own.)
    const grabbing = (q["sit.grapple"] && !props.includes("grapple")) ? Math.min(0, SAGA.grabPenalty + (mods.totals?.["grab.ease"] ?? 0)) : 0;
    const baseFixed = [...(q["sit.maim"] ? [{ value: SAGA.maimPenalty, label: game.i18n.localize("SAGA.Situation.maimed") }] : []),
      ...(grabbing ? [{ value: grabbing, label: game.i18n.localize("SAGA.Situation.short.grapple") }] : [])];
    // What the deed this attack is part of says of it (a grab's penalty, that it deals no damage).
    const deed = use?.resolve ? (use.resolve(q) ?? {}) : {};
    // (A granted attack may come with the benefit of aiming.)
    const aim = !area && (!!q.aim || !!use?.aimed);
    const when = circumstances({ ranged: attack.kind === "ranged", band: reach.band, melee, range, cover: area ? [] : cover, aim, firing, area, twoWeapons: two, props: (firing.autofire && easedFire(q, attack.item)) ? [...props, "autofireEased"] : props, situation, said: q });
    // What is ticked counts where its own circumstances hold for this attack.
    const ticked = options.bonuses.filter((b, i) => q[`bonus.${i}`] && holdsNow(b, when) && (!b.attacks || full || ["standard", "fullRound"].includes(b.action)));
    // An option that adds attacks is weighed with the other penalties for several attacks, not as a plain bonus.
    const extras = ticked.filter(b => b.attacks), bonuses = ticked.filter(b => !b.attacks);
    const notes = choiceNotes.filter((n, i) => q[`note.${i}`] && holdsNow(n, when));
    const picks = [...bonuses, ...extras, ...notes, ...forceDie];
    const damageType = SAGA.damageTypes.includes(q.damageType) ? q.damageType : "";
    const choices = {
      fixed: [...fireFixed, ...baseFixed, ...reach.fixed, ...(deed.fixed ?? [])], dc: null, outcome: null, gains: null, call: null, tags,
      charged: !!q["sit.charge"], maim: !!q["sit.maim"], kinds: [...(use?.kinds ?? []), ...(attack.item?.system.effectKinds ?? [])], versus: null, sizeBonus: !!use?.sizeBonus, fixedDamage: use?.fixedDamage ?? null,
      concealWhy: (situation && (q.conceal === situation.conceal.level)) ? situation.conceal.why : "",
      weaponNames: attack.names ?? [], allies: situation?.allies ?? null,
      twoWeaponPenalty: two ? SAGA.twoWeaponPenalty : 0,
      distance: placedDistance(actor, area) ?? range?.distance ?? null,
      cover: area ? [] : cover, aim,
      // An attack that is rolled twice by what grants it (a power's own attack) is rolled so.
      mode: options.twice.some(e => e.tied) ? "twice" : "roll", twice: options.twice.filter(e => e.tied).sort((a, b) => (b.count ?? 2) - (a.count ?? 2))[0] ?? null, competence: 0,
      manual: Number(q.manual) || 0, traits: [], bonuses,
      when,
      sources: [...new Set(picks.map(e => e.source))], confirmed: extras.map(e => e.source),
      notes: [...saidOf(attack), ...notes.map(n => n.label), ...reach.notes, ...outOfReach, ...(deed.notes ?? []),
        ...(damageType ? [game.i18n.format("SAGA.DamageTypes.chosen", { type: game.i18n.localize(`SAGA.DamageType.${damageType}`) })] : [])],
      damageType, rerolls: options.rerolls, floor: options.floor,
      forceDie: forceDie.length ? { dice: forceDie.reduce((sum, e) => sum + e.dice, 0), darkSide: forceDie.reduce((sum, e) => sum + e.darkSide, 0), source: forceDie.map(e => e.source).join(", ") } : null,
      remember: plainNotes.map(n => n.label)
    };
    return { q, full, two, bonuses, extras, notes, forceDie, picks, firing, baseFixed, choices, area, cover };
  };
  /**
   * Whether an option's own circumstances hold for the attack as the window has it. Only what the window itself settles can rule one
   * out: a distance nobody measured, or an area not yet placed, leaves it to the player's word.
   */
  const settled = new Set([...SAGA.whenUndecided.filter(key => key !== "area"), "pointBlank", "beyondPointBlank", "shortOrCloser", "cover",
    ...((((melee?.away ?? null) !== null) || ((range?.distance ?? null) !== null)) ? ["adjacent"] : [])]);
  const whenOf = new Map(mods.reminders.filter(r => r.item).map(r => [`${r.item}:${r.index}`, r]));
  const holdsNow = (e, when) => circumstancesHold(whenOf.get(`${e.item}:${e.index}`), when, settled);

  /** The attacks this comes to: one, more with what adds attacks to a full attack, and the other weapon's. */
  const planOf = (c, base) => {
    const main = { item: attack.item, kind: attack.kind, mod: base, parts: attack.parts ?? [], targets, group: attack.group ?? "", critRange: attack.critRange ?? 20, asClub: !!attack.asClub, thrown: !!attack.thrown,
      stun: c.firing.stun, choices: c.choices, picks: c.picks, name: attack.item ? called(attack.item) : flavor, shots: attack.item ? shotsFor({ autofire: c.firing.autofire, options: c.picks.map(e => e.shots ?? 0) }) : 0 };
    const plan = Array.from({ length: 1 + c.extras.reduce((sum, e) => sum + e.attacks, 0) }, () => main);
    if ( c.two && otherWeapon ) {
      if ( otherWeapon.id === attack.item.id ) plan.push({ ...main, name: AD("otherEnd", { weapon: called(attack.item) }), secondEnd: true });
      else {
        const q = c.q, w = weaponNumbers(actor, otherWeapon, rollContext(actor));
        // Its own setting, range and options; what it shares with the first weapon goes by that weapon's chips.
        const ticked = new Set([...c.bonuses, ...c.extras, ...c.notes].map(optionKey));
        const all = [...second.bonuses.filter(e => ticked.has(optionKey(e))), ...second.ownBonuses.filter((e, i) => q[`bonus2.${i}`])];
        const extras2 = all.filter(e => e.attacks), bonuses2 = all.filter(e => !e.attacks);
        const notes2 = [...second.notes.filter(e => ticked.has(optionKey(e))), ...second.ownNotes.filter((e, i) => q[`note2.${i}`])];
        const picks2 = [...bonuses2, ...extras2, ...notes2];
        const firing2 = firingOf(otherWeapon, q.setting2 ? { setting: q.setting2 } : {});
        const reach2 = rangeChoice(second.range, q.band2, { item: otherWeapon, stun: firing2.stun, aim: !!q.aim, distance: null });
        const fire2 = firing2.autofire ? [{ value: autofireOf(otherWeapon.system, false), label: game.i18n.localize("SAGA.Area.autofire") }] : [];
        const type2 = SAGA.damageTypes.includes(q.damageType2) ? q.damageType2 : "";
        const entry = { item: otherWeapon, kind: w.kind, mod: w.fixed ? w.attack : actor.system.attack[w.kind] + w.attackAdjust, parts: w.attackParts, targets: w.fixed ? [] : [`attack.${w.kind}`], group: w.group, critRange: w.critRange,
          asClub: false, thrown: false, stun: firing2.stun, name: called(otherWeapon), picks: picks2, firing: firing2,
          shots: shotsFor({ autofire: firing2.autofire, options: picks2.map(e => e.shots ?? 0) }),
          choices: { ...c.choices, fixed: [...fire2, ...c.baseFixed, ...reach2.fixed], weaponNames: w.names, damageType: type2, aim: false, bonuses: bonuses2,
            sources: [...new Set(picks2.map(e => e.source))], confirmed: extras2.map(e => e.source),
            notes: [...saidOf({ warnings: w.attackWarnings, parts: w.attackParts }), ...notes2.map(n => n.label), ...reach2.notes, ...(type2 ? [game.i18n.format("SAGA.DamageTypes.chosen", { type: game.i18n.localize(`SAGA.DamageType.${type2}`) })] : [])],
            when: circumstances({ ranged: w.kind === "ranged", band: reach2.band, melee: second.melee, range: second.range, cover: c.cover, aim: false, firing: firing2, area: null, twoWeapons: true, props: w.props, situation, said: q }) } };
        for ( let n = 1 + extras2.reduce((sum, e) => sum + e.attacks, 0); n > 0; n-- ) plan.push(entry);
      }
    }
    return plan;
  };

  const contextOf = ch => ({ ...rollContext(actor), have: actor.system.modifiers?.byType ?? null, skipPlain: true, tags, when: [...new Set([...(ch.aim ? ["aim"] : []), ...ch.when])], riders: new Set(ch.sources),
    sources: new Set(ch.confirmed ?? []), distance: ch.distance, twoWeaponPenalty: ch.twoWeaponPenalty, weaponNames: ch.weaponNames, allies: ch.allies });
  /** What the amounts set in the dialog, and not yet in force, add to a number. */
  const tradeDelta = (p, target, group, context) => trades.reduce((sum, t, i) => {
    const v = Math.clamp(Math.floor(Number(p[`trade.${i}`]) || 0), 0, t.max);
    if ( v === t.current ) return sum;
    const g = amount => { if ( !amount ) return 0; const col = t.collect(amount); return (col.totals[target] ?? 0) + rollModifiers(col.reminders, [target], group, context).bonus; };
    return sum + g(v) - g(t.current);
  }, 0);
  const mineOnly = e => e.active && !["target", "enemies"].includes(e.flags?.[ID]?.applies);
  /** Effects on the attacker that bear on attacks or their damage: named in the dialog so it is plain they count. */
  const inForce = () => actor.effects.filter(e => mineOnly(e) && bearsOn(e, tags) && (e.flags?.[ID]?.modifiers ?? []).some(m => /^(attack|damage)\./.test(m.target ?? "")));
  /** What the first attack uses up: the attacks after it do not have it. */
  const oneShot = () => collectModifiers(actor.effects.filter(e => mineOnly(e) && bearsOn(e, tags) && (e.flags?.[ID]?.endsOn === "attack")).map(e => ({ name: e.name, system: { modifiers: e.flags[ID].modifiers ?? [] } })));
  /**
   * What stands in an attack's plain bonus and would not be seen there: the weapon and how it is held, the condition track, an effect in
   * force or a state of the attacker's, and whatever counts only for an attack like this one. [label, value], none of them nothing.
   */
  const insideOf = (a, lines, context) => {
    const out = [...(a.parts ?? [])], add = (label, value) => { if ( value ) out.push([label, value]); };
    if ( !a.targets.length ) return out;
    const sum = (mods2, states = null) => { const col = collectModifiers([mods2], () => 0, { states }); return a.targets.reduce((n, target) => n + (col.totals[target] ?? 0), 0); };
    add(AD("track"), actor.system.conditionPenalty ?? 0);
    for ( const e of actor.effects ) if ( mineOnly(e) && bearsOn(e, tags) ) add(e.name, sum({ name: e.name, system: { modifiers: e.flags?.[ID]?.modifiers ?? [] } }));
    const states = actor.system.states ?? new Set();
    for ( const rule of SAGA.coreRules ) { const own = rule.modifiers.filter(m => m.state?.length); if ( own.length ) add(game.i18n.localize(rule.name), sum({ name: rule.name, system: { modifiers: own } }, states)); }
    // (One after another, so that two bonuses of which only the better counts are not both named with their full amount.)
    const tied = r => !!(r.when?.length || r.whenAny?.length || r.foes?.length || r.marked || r.versus || r.perAlly || r.allyWithin || r.allyMin);
    const worth = some => { const r = rollModifiers(some, a.targets, a.group, context); return r.bonus - r.several; };
    let some = lines.filter(r => !tied(r)), was = worth(some);
    for ( const source of new Set(lines.filter(r => a.targets.includes(r.target) && tied(r)).map(r => r.source)) ) {
      some = [...some, ...lines.filter(r => tied(r) && (r.source === source))];
      const now = worth(some);
      add(source, now - was);
      was = now;
    }
    return out;
  };
  /** What one attack of the plan comes to, and what it is made of. */
  const sumAttack = (a, p, c, i = 0) => {
    const ch = a.choices, context = contextOf(ch);
    const lines = a.item ? linesFor(actor, a.item, !!a.asClub, a.group) : mods.reminders, before = rollModifiers(lines, a.targets, a.group, context), inside = insideOf(a, lines, context);
    const hidden = context.when.includes("targetTotalConcealment") ? "total" : context.when.includes("targetConcealed") ? "concealment" : "";
    const parts = [[AD("base"), a.mod + before.bonus - before.several - inside.reduce((n, [, value]) => n + value, 0)], ...inside];
    if ( before.several ) parts.push([AD("several"), before.several]);
    for ( const fixed of ch.fixed ) parts.push([fixed.label, fixed.value]);
    for ( const b of ch.bonuses ) parts.push([b.short ?? b.label, b.value]);
    if ( ch.manual ) parts.push([AD("situational"), ch.manual]);
    if ( !c.area && (game.user.targets.size === 1) && !context.when.includes("vehicleWeapon") ) for ( const n of foeNotes(attackerToken(actor), [...game.user.targets][0].document) ) parts.push([n.label, n.value]);
    if ( hidden && !c.area ) parts.push([game.i18n.localize(`SAGA.Concealment.level.${hidden}`), SAGA.concealment[hidden]]);
    if ( !c.area && context.when.includes("targetNotMoved") ) parts.push([AD("unmoved"), SAGA.motionVisionPenalty]);
    const traded = a.targets.reduce((sum, target) => sum + tradeDelta(p, target, a.group, context), 0);
    if ( traded ) parts.push([AD("traded"), traded]);
    if ( i > 0 ) {
      const col = oneShot();
      // (Only what those effects themselves add: the penalty for two weapons is no part of them.)
      const gone = a.targets.reduce((sum, target) => sum + (col.totals[target] ?? 0) + rollModifiers(col.reminders, [target], a.group, { ...context, twoWeaponPenalty: 0 }).bonus, 0);
      if ( gone ) parts.push([AD("usedUp"), -gone]);
    }
    return { total: parts.reduce((sum, [, value]) => sum + value, 0), parts };
  };
  /** The damage one attack of the plan would roll. */
  const damageOf = (a, p, i = 0) => {
    if ( !a.item ) return "";
    const ch = a.choices;
    // An attack only to help or to hinder, a grab, a disarm: no damage.
    const lines0 = linesFor(actor, a.item, !!a.asClub, a.group);
    if ( ["aidAlly", "hinder"].some(key => ch.when.includes(key)) || harmlessDeed(lines0, ch.when, a.group) || gentleWay(actor, lines0, a.item, ch.sources) ) return "\u2013";
    const ctx = { ...rollContext(actor), tags, when: [...(ch.aim ? ["aim"] : []), ...ch.when], sources: new Set(ch.sources), riders: new Set(ch.sources), distance: ch.distance, allies: ch.allies };
    // (An option ticked in place of what other items add to the damage: their lines are left out, as when the damage is rolled.)
    const all = actor.system.modifiers.reminders, instead = new Set(all.filter(x => ch.sources.includes(x.source) && x.insteadOf?.length).flatMap(x => x.insteadOf.map(n => String(n).trim().toLowerCase())));
    if ( instead.size ) actor.system.modifiers = { ...actor.system.modifiers, reminders: all.filter(x => !(instead.has(String(x.source).trim().toLowerCase()) && String(x.target).startsWith("damage."))) };
    let w;
    try { w = weaponNumbers(actor, a.item, ctx, { asClub: a.asClub, thrown: a.thrown }); }
    finally { if ( instead.size ) actor.system.modifiers = { ...actor.system.modifiers, reminders: all }; }
    const sy = a.item.system;
    const base = (a.stun && sy.stunDamage) ? sy.stunDamage : w.formula;
    if ( !base ) return "";
    let bonus = w.damage + tradeDelta(p, `damage.${w.damageKind}`, w.group, { ...ctx, weaponNames: w.names, skipPlain: true });
    let dice = w.damageDice;
    const extra = [...(w.damageExtra ?? [])].filter(part => part !== "@otherWeapon");
    if ( i > 0 ) {
      const col = oneShot(), target = `damage.${w.damageKind}`;
      const gone = rollModifiers(col.reminders, [target], w.group, { ...ctx, when: [...new Set([...ctx.when, ...w.props])], weaponNames: w.names });
      bonus -= (col.totals[target] ?? 0) + gone.bonus;
      dice -= gone.dice;
      for ( const part of gone.extra ) { const at = extra.indexOf(part); if ( at >= 0 ) extra.splice(at, 1); }
    }
    return `${addDice(base, dice)}${bonus ? ` ${bonus > 0 ? "+" : "\u2212"} ${Math.abs(bonus)}` : ""}${extra.map(part => ` + ${part}`).join("")}`;
  };

  const attackContent = () => {
    const it = attack.item, s = it?.system;
    const S = key => game.i18n.localize(`SAGA.Situation.${key}`);
    const R = (key, data) => data ? game.i18n.format(`SAGA.Range.${key}`, data) : game.i18n.localize(`SAGA.Range.${key}`);
    const Ar = (key, data) => data ? game.i18n.format(`SAGA.Area.${key}`, data) : game.i18n.localize(`SAGA.Area.${key}`);
    const chip = (name, label, o = {}) => `<label class="saga-chip${o.cls ? ` ${o.cls}` : ""}${o.off ? " off" : ""}"${o.tip ? ` data-tooltip="${escape(o.tip)}"` : ""}><input type="${o.radio ? "radio" : "checkbox"}" name="${name}"${o.value ? ` value="${o.value}"` : ""}${o.on ? " checked" : ""}${o.off ? " disabled data-spent=\"1\"" : ""}><span>${o.icon ? `<i class="fa-solid ${o.icon}" inert></i>` : ""}${escape(label)}${o.small ? `<small>${escape(o.small)}</small>` : ""}</span></label>`;
    // A choice of one among a few is a row of the same chips.
    const seg = (name, entries) => `<div class="chips set">${entries.map(e => chip(name, e.label, { radio: true, value: e.value, on: e.on, tip: e.tip, icon: e.icon, small: e.small })).join("")}</div>`;
    // The weapon as it is set, which can be put right here.
    const rows = [];
    const modes = it ? modeView(it) : null;
    if ( modes ) rows.push([AD("setting"), seg("setting", modes.modes.map(m => ({ value: m.key, on: m.on, icon: m.icon, label: m.label, tip: `${m.tip}${m.on ? "" : ` ${Ar("switchMode")}`}` })))]);
    if ( s && (s.damageTypeMode === "or") && s.damageType && s.damageTypeAlt ) rows.push([AD("damageType"), seg("damageType", [s.damageType, s.damageTypeAlt].map((type, i) => ({ value: type, on: !i, label: game.i18n.localize(`SAGA.DamageType.${type}`) })))]);
    // What on the target is attacked: only where it has something that can be.
    const parts = use?.parry ? "" : partSelect();
    if ( parts ) rows.push([game.i18n.localize("SAGA.ItemTarget.attack"), parts]);
    if ( range ) {
      const bands = [...SAGA.rangeBands, "beyond"];
      const label = (band, i) => band === "beyond" ? R("band.beyond")
        : (s.arc && (band === "pointBlank")) ? `${R("band.pointBlank")} (0-${range.limits[0]}): ${R("arcNoFire")}`
        : `${R(`band.${band}`)} (${i ? range.limits[i - 1] + 1 : 0}-${range.limits[i]}): ${bandPenalty(band, { accuracy: s.accuracy, easyShort: !!s.shortNoPenalty, penalties: penaltiesFor(s) }).penalty || R("noPenalty")}`;
      rows.push([AD("range"), `<select name="band">${bands.map((band, i) => `<option value="${band}"${band === range.band ? " selected" : ""}>${escape(label(band, i))}</option>`).join("")}</select>
        <span data-far="setting"></span>`]);
    }
    if ( melee && (melee.away !== null) ) rows.push([AD("reach"), (melee.small ? `<span class="${melee.inside ? "" : "warn"}">${escape(R(melee.inside ? "insideSpace" : "enterSpace"))}</span>` : `<span class="${melee.away > melee.reach ? "warn" : ""}">${escape(reachText(melee))}</span>`)]);
    const hints = [...(((s?.stun === "only") && (s.stunRange > 0)) ? [Ar("stunOnly", { range: s.stunRange })] : []), ...(s?.area ? [Ar(`${s.area}Hint`, { radius: s.areaRadius })] : []),
      ...((s?.autofire && !s.single) ? [Ar("autofireOnly", { penalty: SAGA.autofirePenalty })] : [])];
    // What can be switched on for this attack.
    const amount = b => [b.value ? signed(b.value) : "", b.dice ? `${b.dice > 0 ? "+" : ""}${b.dice} ${AD(Math.abs(b.dice) === 1 ? "die" : "dice")}` : ""].filter(Boolean).join(", ");
    const opts = [
      ...(((attack.kind === "ranged") && !s?.area) ? [chip("aim", game.i18n.localize("SAGA.Cover.aim"), { tip: game.i18n.localize("SAGA.Cover.aimHint"), on: !!use?.aimed })] : []),
      ...((s?.autofire && (!s.single || s.canBrace)) ? [chip("brace", Ar("brace"), { off: s.stock === "folded", tip: s.stock === "folded" ? Ar("braceFolded") : Ar("braceHint", { penalty: SAGA.bracedPenalty }) })] : []),
      ...options.bonuses.map((b, i) => b.attacks ? "" : chip(`bonus.${i}`, b.short, { small: amount(b), tip: `${b.label}${isSpent(b) ? ` ${L(`used.${b.span || "encounter"}`)}` : ""}`, off: isSpent(b) })),
      ...choiceNotes.map((n, i) => chip(`note.${i}`, n.short, { tip: `${n.label}${isSpent(n) ? ` ${L(`used.${n.span || "encounter"}`)}` : ""}`, off: isSpent(n) })),
      ...options.forceDice.map((n, i) => chip(`force.${i}`, n.short, { small: AD("onForcePoint"), tip: n.label })),
      ...(![...options.bonuses, ...choiceNotes].some(e => ["fullRound", "standard", "move", "swift"].includes(e.action)) ? [] : (options.quicker ?? [])).map((n, i) => chip(`quick.${i}`, n.short, { small: AD("quicker"), tip: `${n.label}${isSpent(n) ? ` ${L(`used.${n.span || "encounter"}`)}` : ""}`, off: isSpent(n) })),
      ...trades.map((t, i) => t.steps.length ? `<span class="saga-chip step"><span>${escape(t.name)}${t.action ? ` ${actionIcon(t.action)}` : ""}</span>${stepPick(t, i)}</span>` : `<span class="saga-chip step" data-tooltip="${escape(AD("tradeTip", { max: t.max }))}"><span>${escape(t.name)}${t.action ? ` ${actionIcon(t.action)}` : ""}</span><button type="button" data-step="-1" aria-label="${escape(AD("less"))}">−</button><input type="number" name="trade.${i}" min="0" max="${t.max}" step="1" value="${t.current}"><button type="button" data-step="1" aria-label="${escape(AD("more"))}">+</button></span>`),
      ...offers.map(o => `<button type="button" class="saga-chip act" data-offer="${o.id}" data-tooltip="${escape(AD("offerTip"))}"><i class="fa-solid fa-bolt" inert></i><span>${escape(o.name)}</span><i class="fa-solid fa-angle-right go" inert></i></button>`)
    ].filter(Boolean);
    // What kind of attack it is: one of these, and what a full attack may add.
    // (An attack granted as something that is no kind of its own, such as a disarm, is a standard one with that set.)
    // (Between its turns the attack there usually is to make is one of opportunity.)
    const asKind = ["charge", "fullAttack", "opportunity", "coupDeGrace"].includes(use?.kind) ? use.kind : (!use?.free && !use?.kind && outOfTurn(actor)) ? "opportunity" : "standard";
    const kinds = [chip("kind", AD("standard"), { radio: true, value: "standard", on: asKind === "standard" }),
      ...(attack.kind === "melee" ? [chip("kind", S("short.charge"), { radio: true, value: "charge", tip: S("charge"), on: asKind === "charge" })] : []),
      chip("kind", S("short.fullAttack"), { radio: true, value: "fullAttack", tip: AD("fullTip"), on: asKind === "fullAttack" }),
      chip("kind", S("short.opportunity"), { radio: true, value: "opportunity", tip: S("opportunity"), on: asKind === "opportunity" }),
      // Against a helpless creature: a coup de grace.
      ...((situation?.fixed ?? []).includes("targetHelpless") ? [chip("kind", S("short.coupDeGrace"), { radio: true, value: "coupDeGrace", tip: S("coupDeGrace") })] : [])]
      // (Ordered as one kind of attack, it is that kind.)
      .filter((k, i, all) => !use?.only || (k === all.find(x => x.includes(`value="${asKind}"`))));
    const adds = [
      ...options.bonuses.map((b, i) => b.attacks ? chip(`bonus.${i}`, b.short, { cls: ["standard", "fullRound"].includes(b.action) ? "" : "needs-full", small: amount(b), tip: `${b.label}${isSpent(b) ? ` ${L(`used.${b.span || "encounter"}`)}` : ""}`, off: isSpent(b) }) : ""),
      ...(canTwo ? [chip("twoWeapons", Ar("twoWeapons"), { cls: "needs-full", small: otherWeapon.id === it.id ? AD("bothEnds") : otherWeapon.name, tip: Ar("twoWeaponsTip", { penalty: SAGA.twoWeaponPenalty }) })] : [])
    ].filter(Boolean);
    const also = [...(attack.kind === "melee" ? [chip("sit.grapple", S("short.grapple"), { tip: S("grapple"), on: props.includes("grapple") || (use?.kind === "grapple") })] : []),
      ...(((attack.kind === "melee") || actor.system.rules?.has("rangedDisarm")) ? [chip("sit.disarm", S("short.disarm"), { tip: S("disarm"), on: use?.kind === "disarm" })] : []),
      chip("sit.aidAlly", S("short.aidAlly"), { tip: S("aidAlly"), on: use?.kind === "aidAlly" }), chip("sit.hinder", S("short.hinder"), { tip: S("hinder"), on: use?.kind === "hinder" }),
      ...(SAGA.options?.maiming ? [chip("sit.maim", S("short.maim"), { tip: S("maim") })] : [])];
    return `<div class="saga-roll-dialog saga-attack">
      <div class="col choices">
        <div class="line"><label for="saga-manual">${L("manual")}</label><input id="saga-manual" type="number" name="manual" value="0" step="1"></div>
        ${rows.length || hints.length ? `<h4>${AD("weapon")}</h4>
          ${rows.length ? `<table class="settings">${rows.map(([key, value]) => `<tr><th>${escape(key)}</th><td>${value}</td></tr>`).join("")}</table>` : ""}
          ${hints.map(text => `<p class="hint">${escape(text)}</p>`).join("")}` : ""}
        ${opts.length ? `<h4>${AD("options")}</h4><div class="chips">${opts.join("")}</div>` : ""}
        <h4>${AD("thisAttack")}</h4>
        <div class="chips">${kinds.join("")}</div>
        ${adds.length ? `<div class="chips adds">${adds.join("")}</div>` : ""}
        ${also.length ? `<div class="chips">${also.join("")}</div>` : ""}
        ${second ? (() => {
          const o = otherWeapon, s2 = o.system, rows2 = [];
          const modes2 = modeView(o);
          if ( modes2 ) rows2.push([AD("setting"), seg("setting2", modes2.modes.map(m => ({ value: m.key, on: m.on, icon: m.icon, label: m.label, tip: `${m.tip}${m.on ? "" : ` ${Ar("switchMode")}`}` })))]);
          if ( (s2.damageTypeMode === "or") && s2.damageType && s2.damageTypeAlt ) rows2.push([AD("damageType"), seg("damageType2", [s2.damageType, s2.damageTypeAlt].map((type, i) => ({ value: type, on: !i, label: game.i18n.localize(`SAGA.DamageType.${type}`) })))]);
          if ( second.range ) rows2.push([AD("range"), `<select name="band2">${[...SAGA.rangeBands, "beyond"].map((band, i) => `<option value="${band}"${band === second.range.band ? " selected" : ""}>${escape(band === "beyond" ? R("band.beyond") : `${R(`band.${band}`)} (${i ? second.range.limits[i - 1] + 1 : 0}-${second.range.limits[i]}): ${bandPenalty(band, { accuracy: s2.accuracy, easyShort: !!s2.shortNoPenalty, penalties: penaltiesFor(s) }).penalty || R("noPenalty")}`)}</option>`).join("")}</select> <span data-far="setting2"></span>`]);
          if ( second.melee && (second.melee.away !== null) ) rows2.push([AD("reach"), `<span class="${second.melee.away > second.melee.reach ? "warn" : ""}">${escape(reachText(second.melee))}</span>`]);
          const chips2 = [...second.ownBonuses.map((b, i) => chip(`bonus2.${i}`, b.short, { small: amount(b), tip: b.label, off: isSpent(b) })),
            ...second.ownNotes.map((n, i) => chip(`note2.${i}`, n.short, { tip: n.label, off: isSpent(n) }))];
          return `<div class="second" data-second hidden><h4>${escape(AD("second", { weapon: called(o) }))}</h4>
            ${rows2.length ? `<table class="settings">${rows2.map(([key, value]) => `<tr><th>${escape(key)}</th><td>${value}</td></tr>`).join("")}</table>` : ""}
            ${chips2.length ? `<div class="chips">${chips2.join("")}</div>` : ""}
            ${(rows2.length || chips2.length) ? "" : `<p class="hint">${AD("secondPlain")}</p>`}</div>`;
        })() : ""}
        <div class="quiet">${situationFieldset(situation, attack.kind, usedKeys, true)}${coverFieldset(covers, attack.kind, true)}</div>
      </div>
      <div class="col readout">
        <p class="name">${escape(attack.item ? called(attack.item) : flavor)}</p>
        <p class="sub">${escape([...game.user.targets][0] ? AD("against", { name: [...game.user.targets].map(t => t.name).join(", ") }) : AD("noTarget"))}</p>
        ${(attack.warnings ?? []).map(text => `<p class="warnline"><i class="fa-solid fa-triangle-exclamation" inert></i>${escape(text)}</p>`).join("")}
        ${(it?.flags?.[ID]?.coated?.name && !attack.asClub) ? `<p class="saga-known"><span>${escape(game.i18n.format("SAGA.Hazard.onIt", { poison: it.flags[ID].coated.name }))}</span></p>` : ""}
        <div data-inforce></div>
        <h4>${AD("preview")}</h4>
        <div class="preview" data-preview></div>
        <p class="parts" data-parts></p>
        <div class="shots" data-shots></div>
        ${plainNotes.length ? `<details class="saga-byhand saga-remember"><summary>${L("remember")} (${plainNotes.length})</summary><ul>${plainNotes.map(n => `<li>${escape(n.label)}</li>`).join("")}</ul></details>` : ""}
      </div>
    </div>`;
  };

  const renderPreview = (el, p) => {
    const c = choicesFor(p), plan = planOf(c, mod);
    const sums = plan.map((a, i) => sumAttack(a, p, c, i));
    const active = inForce();
    el.querySelector("[data-inforce]").innerHTML = active.length ? `<h4>${escape(AD("inForce"))}</h4><p class="saga-known">${active.map(e => `<span>${escape(e.name)}${(e.flags[ID].endsOn === "attack") ? ` <small>${escape(AD(plan.length > 1 ? "firstOnly" : "thisAttack1"))}</small>` : ""}</span>`).join("")}</p>` : "";
    el.querySelector("[data-preview]").innerHTML = `<table><thead><tr><th></th><th></th><th>${escape(AD("attack"))}</th><th>${escape(AD("damage"))}</th></tr></thead>${plan.map((a, i) => `<tr><td class="n">${i + 1}</td><td class="who">${plan.some(o => o.name !== plan[0].name) ? escape(a.name) : ""}</td>
      <td class="b">${signed(sums[i].total)}</td><td class="d">${escape(damageOf(a, p, i))}</td></tr>`).join("")}</table>`;
    el.querySelector("[data-parts]").innerHTML = sums[0].parts.filter(([, value], i) => value || !i).map(([label, value]) => `<span><b>${signed(value)}</b> ${escape(label)}</span>`).join("");
    // Shots: what this uses of each weapon, and what is left in it afterwards.
    const used = new Map();
    for ( const a of plan ) if ( a.item && !a.asClub && !a.thrown ) used.set(a.item, (used.get(a.item) ?? 0) + a.shots);
    el.querySelector("[data-shots]").innerHTML = [...used].map(([item, n]) => {
      const view = ammoView(actor, item);
      if ( !view?.counted ) return "";
      const after = view.left - n;
      return `<div class="ammo${after < 0 ? " short" : ""}"><span>${escape(AD("uses", { n, weapon: used.size > 1 ? item.name : "" }).trim())}</span><span>${escape(after < 0 ? AD("notEnough", { left: view.left }) : AD("left", { left: after, capacity: view.capacity }))}</span>
        <i class="bar"><i style="width:${Math.round(Math.clamp(after / view.capacity, 0, 1) * 100)}%"></i></i></div>`;
    }).join("");
    const label = el.querySelector("button[data-action=roll] span");
    if ( label ) label.textContent = plan.length > 1 ? AD("rollMany", { n: plan.length }) : AD("rollOne");
  };

  const wireAttack = el => {
    const form = el.querySelector("form");
    const refresh = () => {
      try {
        const full = form.querySelector('input[name="kind"]:checked')?.value === "fullAttack";
        for ( const input of form.querySelectorAll(".needs-full input") ) { input.disabled = !full || !!input.dataset.spent; input.closest("label").classList.toggle("off", input.disabled); }
        for ( const step of form.querySelectorAll(".saga-chip.step") ) step.classList.toggle("on", (Number(step.querySelector("input, select")?.value) || 0) > 0);
        const block = form.querySelector("[data-second]");
        if ( block ) block.hidden = !(full && form.querySelector('input[name="twoWeapons"]')?.checked);
        // An option whose own circumstances are not those of this attack is not to be had for it.
        const now = choicesFor(new foundry.applications.ux.FormDataExtended(form).object).choices.when;
        for ( const [entries, name] of [[options.bonuses, "bonus"], [choiceNotes, "note"]] ) entries.forEach((e, i) => {
          const input = form.querySelector(`input[name="${name}.${i}"]`), label = input?.closest("label");
          if ( !input || input.dataset.spent ) return;
          const out = !holdsNow(e, now);
          if ( !label.classList.contains("needs-full") || out ) { input.disabled = out; label.classList.toggle("off", out); }
          if ( out && !("tip" in label.dataset) ) label.dataset.tip = label.dataset.tooltip ?? "";
          if ( "tip" in label.dataset ) label.dataset.tooltip = out ? `${label.dataset.tip} ${AD("notNow")}`.trim() : label.dataset.tip;
        });
        // How far the target is, for the setting picked: on stun the weapon has one distance and no range penalties to choose among.
        for ( const el2 of form.querySelectorAll("[data-far]") ) {
          const other = el2.dataset.far === "setting2", it = other ? otherWeapon : attack.item, set = form.querySelector(`input[name="${el2.dataset.far}"]:checked`)?.value, stun = firingOf(it, set ? { setting: set } : {}).stun, far = farText(other ? second.range : range, it, stun);
          el2.textContent = far.text; el2.classList.toggle("warn", far.warn);
          el2.parentElement.querySelector("select").hidden = stun;
        }
        // What aiming takes here, where something of theirs makes it less.
        const aimChip = form.querySelector('input[name="aim"]')?.closest("label"), aimNow = aimChip ? aimCost(now) : null;
        // (An area is aimed at no one creature: nothing to be had by it while the weapon sprays.)
        if ( aimChip ) { const said = new foundry.applications.ux.FormDataExtended(form).object, c = choicesFor(said), off = overArea(actor, attack.item, c.firing) && !atOne(c.picks); aimChip.querySelector("input").disabled = off; aimChip.classList.toggle("off", off); }
        if ( aimChip ) aimChip.dataset.tooltip = aimNow.source ? AD("aimCosts", { source: aimNow.source, cost: (aimNow.times > 1) ? game.i18n.format("SAGA.Action.several", { times: aimNow.times, action: game.i18n.localize(`SAGA.Action.${aimNow.kind}`) }) : game.i18n.localize(`SAGA.Action.${aimNow.kind}`) }) : game.i18n.localize("SAGA.Cover.aimHint");
        renderPreview(el, new foundry.applications.ux.FormDataExtended(form).object);
      }
      catch ( err ) { console.error(err); }
    };
    form.addEventListener("change", refresh);
    form.addEventListener("input", refresh);
    for ( const button of form.querySelectorAll("[data-step]") ) button.addEventListener("click", () => {
      const input = button.parentElement.querySelector("input");
      input.value = Math.clamp((Number(input.value) || 0) + Number(button.dataset.step), Number(input.min), Number(input.max));
      refresh();
    });
    // Something used as part of making the attack: it is used now, and the numbers follow.
    for ( const button of form.querySelectorAll("[data-offer]") ) button.addEventListener("click", async () => {
      const item = actor.items.get(button.dataset.offer);
      if ( !item ) return;
      button.disabled = true;
      if ( item.type === "forcePower" ) await (await import("./force.mjs")).usePower(actor, item);
      else await useEffect(actor, item, 0);
      if ( attack.remod ) mod = attack.remod();
      button.disabled = false;
      refresh();
    });
    refresh();
  };

  /** What aiming takes of the turn, under the circumstances of this attack (how far the target is, whether it knows of the attacker). */
  const aimCost = when => actionFor(mods.reminders, "aim", "swift", 2, { when: when.filter(key => key !== "aim"), tags });

  /** Everything decided: pay for it, then roll each attack. */
  const finishAttack = async p => {
    const first = choicesFor(p), q = first.q, sy = attack.item?.system;
    // Something on the attacker keeps it from attacking this one.
    if ( !(await mayAttack(actor, { melee: attack.kind === "melee", opportunity: !!q["sit.opportunity"] })) ) return null;
    // It does not get as far as its target: a player is refused, the GM told. (Several creatures, and as many attacks: each by its own.)
    const single = atOne(first.picks);
    if ( single && !game.user.targets.size ) { ui.notifications.warn("SAGA.Area.needOne", { localize: true }); return null; }
    if ( !use?.parry && (single || (!first.picks.some(e => e.shape) && !overArea(actor, attack.item, first.firing))) ) {
      const sketch = planOf(first, mod), aims = [...game.user.targets], each = aims.length === sketch.length;
      const short = new Set(sketch.map((a, i) => (a.firing && overArea(actor, a.item, a.firing)) ? "" : tooFar(actor, a.item, { kind: a.kind, thrown: a.thrown, stun: a.stun, band: (each && i) ? "" : (a.firing ? q.band2 : q.band) ?? "", at: each ? aims[i].document : null })).filter(Boolean));
      for ( const line of short ) ui.notifications.warn(line);
      if ( short.size && !game.user.isGM ) return null;
    }
    // Not its turn: said. (The order of turns informs, it does not bar: an attack somebody gave it by word of mouth is made so.)
    if ( !use?.free && !use?.parry && !q["sit.opportunity"] && outOfTurn(actor) ) ui.notifications.warn(game.i18n.format("SAGA.Turn.notYours", { name: actor.name }));
    // The weapon holds the shots the first attack takes: known before anything is paid, spent or placed on the map.
    const opening = planOf(first, mod)[0];
    if ( opening.item && !opening.thrown && !opening.asClub && !(await enoughShots(opening.item, opening.shots, { stun: opening.stun })) ) return null;
    // Stopped short this turn, it does not charge again.
    // Tiny or smaller, and not yet in its target's space: it cannot reach it. (A player is refused, the GM told.)
    if ( melee?.small && (melee.away !== null) && !melee.inside ) { ui.notifications.warn(game.i18n.localize("SAGA.Range.enterSpace")); if ( !game.user.isGM ) return null; }
    // Total cover: no line to it, and no attack. (What the target does with its cover counts: hunkered down behind improved cover.)
    const shut = (!single && (attack.item?.system.area || first.firing.autofire)) ? null : first.cover.map((x, i) => coverMade(x, (game.user.targets.size === first.cover.length) ? [...game.user.targets][i]?.actor : null)).find(x => x.level === "total");
    if ( shut ) { ui.notifications.warn(game.i18n.format("SAGA.Cover.cardTotal", { name: shut.name || game.i18n.localize("SAGA.Cover.theTarget") })); if ( !game.user.isGM ) return null; }
    if ( q["sit.charge"] && turnOf(actor)?.getFlag(ID, "actions")?.noCharge ) { ui.notifications.warn(game.i18n.format("SAGA.Duel.noCharge", { name: actor.name })); if ( !game.user.isGM ) return null; }
    // A charge: its speed at most, 2 squares at least, in a straight line: asked about before the roll where its token's way this turn is known.
    // (Asked, never refused: what is counted of a turn informs and does not enforce, so a slip of the count stops nobody.)
    const going = (q["sit.charge"] && tracking()) ? turnOf(actor) : null, run = going?.getFlag(ID, "actions");
    if ( run && !use?.free && (going.token ?? attackerToken(actor)) ) {
      const moved = run.moving ? Math.max(0, (run.moved ?? 0) - (run.segStart ?? 0)) : 0, speed = actor.system.movement?.total ?? actor.system.speed ?? 6, token = going.token ?? attackerToken(actor);
      const wrong = (moved < 2) ? "chargeShort" : (moved > speed) ? "chargeFar" : (straightStretch(token?.movementHistory ?? [], moved * (token?.parent?.grid?.distance || 1)) === false) ? "chargeBent" : "";
      if ( wrong && !(await goOnAnyway(game.i18n.format(`SAGA.Turn.${wrong}`, { name: actor.name, moved, speed }))) ) return null;
    }
    // An option whose attacks each go on a different creature, and fewer creatures targeted than it makes attacks (with none targeted, nothing is known).
    const apart = first.extras.find(e => e.differentTargets), wanted = 1 + first.extras.reduce((sum, e) => sum + e.attacks, 0);
    if ( apart && game.user.targets.size && (game.user.targets.size < wanted) ) { ui.notifications.warn(game.i18n.format("SAGA.Duel.differentTargets", { source: apart.source, n: wanted })); if ( !game.user.isGM ) return null; }
    // What grants the attack has a say in whom it is made at.
    if ( use?.mayAim && !use.mayAim() ) return null;
    // Switching the weapon between single shots and autofire, or to and from stun, is a swift action each.
    const switched = {};
    if ( sy?.autofire && sy.single && ((q.fire === "autofire") !== !!sy.autofireOn) ) switched["system.autofireOn"] = q.fire === "autofire";
    if ( (sy?.stun === "setting") && (!!q.stun !== !!sy.stunOn) ) switched["system.stunOn"] = !!q.stun;
    if ( Object.keys(switched).length ) {
      if ( !(await takeAction(actor, "swift", { what: game.i18n.localize("SAGA.Area.switchMode"), deed: "mode" })) ) return null;
      if ( attack.item.isOwner && attack.item.parent ) await attack.item.update(switched);
    }
    const bracing = actionFor(mods.reminders, "brace", "swift", 2, { when: [...props, "autofire", ...(situation?.fixed ?? [])] }), aiming = aimCost(first.choices.when);
    if ( q.brace && !(await takeAction(actor, bracing.kind, { times: bracing.times, what: game.i18n.localize("SAGA.Area.brace") })) ) return null;
    const opportunityNotes = [];
    if ( q["sit.opportunity"] ) {
      opportunityNotes.push(...await useOpportunity(actor, attack.item
        ? { ranged: !!sy.ranged, natural: !!sy.natural, opportunity: !!sy.opportunity, unarmed: props.includes("unarmed") } : { unarmed: true }));
    }
    if ( q.aim && !rollModifiers(mods.reminders, ["aim.safe"], attack.group ?? "", { when: [...props, "aim"], weaponNames: attack.names ?? [] }).bonus ) onDistracted(actor, "aim");
    if ( props.includes("unarmed") && !props.includes("natural") && !actor.system.rules?.has("martialArts") && !q["sit.opportunity"] && !use?.parry ) onDistracted(actor, "unarmed");
    const bank = actor.getFlag(ID, "aimBank"), banked = (q.aim && bank && (bank.on === ([...game.user.targets][0]?.actor?.uuid ?? ""))) ? bank.n : 0;
    if ( q.aim && !use?.aimed && (aiming.times > banked) && !(await takeAction(actor, aiming.kind, { times: aiming.times - banked, what: game.i18n.localize("SAGA.Cover.aim") })) ) return null;
    if ( q.aim && bank ) await actor.unsetFlag(ID, "aimBank");
    const early = planOf(first, mod);
    const allPicks = [...new Map([...first.forceDie, ...early.flatMap(a => a.picks ?? [])].map(e => [`${optionKey(e)}|${e.label}`, e])).values()];
    // One for autofire takes the weapon on that setting.
    const idle = first.firing.autofire ? null : [...options.bonuses.filter((b, i) => q[`bonus.${i}`]), ...choiceNotes.filter((n, i) => q[`note.${i}`])].find(e => e.shape && e.sprays);
    if ( idle ) { ui.notifications.warn(game.i18n.format("SAGA.Area.needsAutofire", { name: idle.source })); return null; }
    // The shot has one shape: a sweep is no burst fire besides.
    if ( new Set(allPicks.filter(e => e.shape).map(e => e.source)).size > 1 ) { ui.notifications.warn("SAGA.Area.oneShape", { localize: true }); return null; }
    // One option made an action quicker: the costliest of those that take one.
    const quick = (options.quicker ?? []).find((n, i) => q[`quick.${i}`] && !isSpent(n));
    if ( quick ) {
      const order = ["fullRound", "standard", "move", "swift"], slow = allPicks.filter(e => order.includes(e.action)).sort((a, b) => order.indexOf(a.action) - order.indexOf(b.action))[0];
      if ( slow ) { allPicks.splice(allPicks.indexOf(slow), 1, { ...slow, action: order[order.indexOf(slow.action) + 1] ?? "", replaces: (slow.replaces || ["standard", "fullRound"].includes(slow.action)) && (slow.action !== "swift") }); await markUsed(actor, [quick]); }
    }
    for ( const e of allPicks ) if ( e.costsForce && !(await spendForcePoint(actor, { item: actor.items.get(e.item) })) ) return null;
    // An option that says what the attack costs stands in for its usual action; any other costs its own besides.
    const instead = allPicks.find(e => e.replaces || ["standard", "fullRound"].includes(e.action));
    // (A coup de grace is a full-round action, unless something of theirs makes it less.)
    const coup = q["sit.coupDeGrace"] ? actionFor(mods.reminders, "coupDeGrace", "fullRound") : null;
    const cost = (q["sit.opportunity"] || use?.free) ? "" : instead ? instead.action : coup ? coup.kind : first.full ? "fullRound" : "standard";
    if ( cost && !(await takeAction(actor, cost, { times: instead?.actionTimes ?? coup?.times ?? 1, what: attack.item ? called(attack.item) : flavor, charge: !!q["sit.charge"], attack: !!attack, targets })) ) return null;
    for ( const used of allPicks ) if ( (used !== instead) && used.action && !(await takeAction(actor, used.action, { times: used.actionTimes ?? 1, what: used.label })) ) return null;
    await markUsed(actor, allPicks);
    if ( allPicks.some(e => e.draws) && attack.item?.isOwner ) await attack.item.update({ "system.carry": "held" });
    // The second weapon put on another setting: a swift action of its own.
    const other = early.find(a => a.firing);
    if ( other ) {
      const s2 = other.item.system, changed = {};
      if ( s2.autofire && s2.single && (other.firing.autofire !== !!s2.autofireOn) ) changed["system.autofireOn"] = other.firing.autofire;
      if ( (s2.stun === "setting") && (other.firing.stun !== !!s2.stunOn) ) changed["system.stunOn"] = other.firing.stun;
      if ( Object.keys(changed).length ) {
        if ( !(await takeAction(actor, "swift", { what: game.i18n.localize("SAGA.Area.switchMode"), deed: "mode" })) ) return null;
        if ( other.item.isOwner ) await other.item.update(changed);
      }
    }
    if ( first.firing.autofire && first.firing.stun && sy?.single && (sy.stun === "setting") ) { ui.notifications.warn("SAGA.Area.oneSetting", { localize: true }); return null; }
    // An area attack: where it lands is chosen on the map.
    // (A burst at one creature is none: it is judged as any single attack.)
    const area = (attack.item && !single) ? await chooseArea(actor, attack.item, first.firing, allPicks.find(e => e.shape)) : null;
    if ( area === false ) return null;
    // The very squares it sprayed with autofire on its last turn.
    if ( first.firing.autofire && (area?.kind === "autofire") ) area.same = sameSpot(area.centre, game.messages.contents.slice(-200).map(m => ({ ...m.flags?.[ID]?.roll, scene: m.speaker?.scene })), { actor: actor.uuid, fight: game.combat?.started ? game.combat.id : "", round: game.combat?.round ?? 0, scene: canvas.scene?.id });
    const c = choicesFor(p, area);
    c.choices.notes.push(...opportunityNotes);
    // Cover said by hand for a creature counts for it in an area too.
    if ( area ) { const said = Object.fromEntries(c.cover.filter((x, i) => x.token && (x.level !== "none") && (x.level !== covers[i].level)).map(x => [x.token, x.level])); if ( Object.keys(said).length ) area.coverSaid = said; }
    const plan = planOf(c, mod);
    // Several attacks, and as many creatures targeted: each attack is made on the next of them, in the order they were targeted.
    // (A burst goes at one of them: the first.)
    const aims = [...game.user.targets], spread = (!area && (plan.length > 1) && (aims.length === plan.length)) ? aims : (single && (aims.length > 1)) ? plan.map(() => aims[0]) : null;
    // What is true of the first of them was said in the window; of the others it is read off the map.
    const TARGET_KEYS = ["flanking", "targetFlatFooted", "targetProne", "targetUnaware", "intoMelee", "noAllyCloser", "targetNotMoved", "targetConcealed", "targetTotalConcealment", "cover", "softCover", "pointBlank", "beyondPointBlank", "shortOrCloser", "adjacent"];
    const onTarget = (a, i) => {
      if ( !i ) return { ...a.choices, cover: [c.cover[0]].filter(Boolean) };
      const close = a.kind === "melee", sit = detectSituation(actor, close), rg = a.item ? detectRange(actor, a.item, a.thrown) : null, ml = close ? detectReach(actor, a.item) : null;
      const far = rangeChoice(rg, rg?.band, { item: a.item, stun: a.stun }), cover = [c.cover[i]].filter(Boolean), old = new Set([...(situation?.fixed ?? []), ...TARGET_KEYS]);
      return { ...a.choices, cover, distance: rg?.distance ?? null, allies: sit.allies, concealWhy: sit.conceal.why, fixed: [...a.choices.fixed.filter(f => !f.range), ...far.fixed],
        when: [...new Set([...a.choices.when.filter(key => !old.has(key)), ...circumstances({ ranged: !close, band: far.band, melee: ml, range: rg, cover, aim: !!a.choices.aim, situation: sit })])] };
    };
    // What on the target is attacked: the creature, or something it holds, wears or carries (itemtargets.mjs).
    if ( !area && !spread && ("part" in q) && !(await aimAt(q.part)) ) return null;
    let last = null;
    try {
    for ( const [i, a] of plan.entries() ) {
      if ( spread ) spread[i].setTarget(true, { releaseOthers: true });
      // Its shots are taken as each attack is made: one that cannot fire ends the sequence.
      if ( a.item && !a.thrown && !a.asClub && !(await useShots(a.item, a.shots)) ) break;
      if ( a.item && !a.asClub && usesOneUp(a.item.system, !!a.thrown) && !(await throwOne(a.item)) ) break;
      if ( a.item && a.thrown && !a.item.system.stackable && a.item.isOwner ) await a.item.update({ "system.carry": "dropped" });
      // (Set to explode: thrown, it is destroyed. Its damage is still rolled from its card.)
      const blown = (a.item?.system.formDestroys && !a.asClub) ? a.item : null;
      const name = (a.item === attack.item) && (a.name === plan[0].name) ? flavor : game.i18n.format("SAGA.Roll.WeaponAttack", { weapon: a.name });
      // After the first attack, what it used up is gone from the numbers.
      const now = ((i > 0) && a.item) ? weaponNumbers(actor, a.item, rollContext(actor), { asClub: a.asClub, thrown: a.thrown }) : null;
      const modNow = now ? (now.fixed ? now.attack : actor.system.attack[now.kind] + now.attackAdjust) : a.mod;
      last = await rollCheck(actor, { mod: modNow, flavor: plan.length > 1 ? `${name} (${i + 1}/${plan.length})` : name, targets: a.targets, group: a.group, attack: true, item: a.item,
        critRange: a.critRange, asClub: a.asClub, thrown: a.thrown, versusDefense: attack.versus ?? "", area, stun: a.stun, choices: { ...(spread ? onTarget(a, (spread[i] === spread[0]) ? 0 : i) : a.choices), ...(use?.parry ? { parry: true, dc: { value: use.parry, label: "" } } : {}), ...(a.secondEnd ? { secondEnd: true } : {}), lastOfAction: i === plan.length - 1 } });
      if ( blown && last ) await spendOverloaded(blown);
    }
    }
    finally { if ( spread ) for ( const t of aims ) if ( !t.destroyed ) t.setTarget(true, { releaseOthers: false }); }
    // More attacks bought with a penalty on all attack rolls until the next turn: the attacks made outside this action have it too.
    // (Two weapons, or both ends of one, the same: at the penalty left of it after what makes it less.)
    const dual = c.two ? Math.min(0, ...plan.map(a => rollModifiers((a.item ? linesFor(actor, a.item, !!a.asClub, a.group) : mods.reminders).filter(r => r.type === "dual weapon"), a.targets, a.group, contextOf(a.choices)).several)) : 0;
    const hasty = c.extras.map(e => actor.items.get(e.item)?.system.modifiers?.[e.index]).filter(m => m && (m.type === "multiattack") && (m.value < 0) && m.attacks);
    if ( (hasty.length || dual) && last ) await applyRuleEffect(actor, { name: game.i18n.localize("SAGA.Situation.hasty"), text: game.i18n.localize("SAGA.Situation.hastyText"),
      modifiers: [{ target: "attack.all", value: hasty.reduce((sum, m) => sum + m.value, dual), formula: "", type: "multiattack", condition: "", group: "", useSkill: "", whenAny: ["melee", "ranged"] }], duration: "round" });
    // A charge resolved: no further actions this turn, but for one who goes on after it (swift actions; reactions and free actions take none).
    // (One made at no action too, where it is made on the charger's own turn: what gives it changes what it costs, not what follows it.
    // Made on somebody else's turn, as an ally sent in by a reaction, there is no turn of its own to end: endTurn finds none.)
    if ( q["sit.charge"] && last ) await endTurn(actor, "charge", { may: actor.system.rules?.has("chargeGoesOn") ? ["swift"] : [] });
    return last;
  };

  const content = attack ? attackContent() : plainContent();
  // How it is rolled is the button pressed: rolling the die, taking 10 or 20, or any way they have to roll twice.
  // One that is not open to them now is shown switched off, and says why when pointed at.
  const plainText = html => String(html ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const spentTip = e => isSpent(e) ? ` ${L(`used.${e.span || "encounter"}`)}` : "";
  const names = entries => entries.map(e => e.label).join("; ");
  const modes = [
    { value: "roll", label: L("roll"), icon: "fa-solid fa-dice-d20", primary: true },
    ...(attack ? [] : [
      { value: "take10", label: L("take10"), off: no10, tip: use10 ? L("notForUse") : (no10 && inFight && !untrained) ? L("take10Fight") : no10 ? L("take10Untrained") : [L("take10Hint"), names(free10)].filter(Boolean).join(" ") },
      ...limited10.map((e, i) => ({ value: `t10.${i}`, label: L("take10"), off: isSpent(e), tip: `${e.label}${spentTip(e)}`, more: e.label })),
      { value: "take20", label: L("take20"), off: no20, tip: (use?.take20 === false) ? L("notForUse") : never20 ? L("take20Never") : no20 ? L("take20Fight") : [L("take20Hint"), names(free20)].filter(Boolean).join(" ") },
      ...limited20.map((e, i) => ({ value: `t20.${i}`, label: L("take20"), off: isSpent(e), tip: `${e.label}${spentTip(e)}`, more: e.label }))
    ]),
    ...options.fixed.map((e, i) => ({ value: `fixed.${i}`, label: String(e.value), off: isSpent(e), icon: "fa-solid fa-user-check", tip: `${e.label}${spentTip(e)}`, more: e.source })),
    ...options.twice.map((e, i) => ({ value: `twice.${i}`, label: game.i18n.format("SAGA.Check.twice", { keep: game.i18n.localize(`SAGA.Check.keep.${e.keep}`) }), off: isSpent(e), icon: "fa-solid fa-dice",
      tip: [e.label, (e.dropCompetence && competence) ? game.i18n.format("SAGA.Check.competenceDropped", { amount: signed(-competence) }) : "", spentTip(e)].filter(Boolean).join(" "), more: e.costsForce ? game.i18n.format("SAGA.Check.forAPoint", { source: e.source }) : e.label }))
  ];
  const picked = await foundry.applications.api.DialogV2.wait({
    // (A check's own name stands large inside: the bar says whose it is.)
    window: { title: attack ? flavor : actor.name, icon: "fa-solid fa-dice-d20" },
    classes: ["saga", "saga-roll-window", ...(attack ? ["saga-attack-window"] : [])],
    position: { width: attack ? 780 : 420 },
    content,
    buttons: modes.map(m => ({ action: m.value, label: m.more ? `${m.label}: ${plainText(m.more)}` : m.label, icon: m.icon ?? "", default: !!m.primary, disabled: !!m.off, class: m.primary ? "primary" : "",
      callback: (event, button) => ({ ...new foundry.applications.ux.FormDataExtended(button.form).object, mode: m.value }) })),
    render: (event, dialog) => {
      const el = dialog.element ?? dialog;
      for ( const m of modes ) { const b = el.querySelector(`button[data-action="${m.value}"]`); if ( b && m.tip ) b.dataset.tooltip = plainText(m.tip); }
      // The number at the top follows what is traded.
      const head = el.querySelector(".headline strong");
      const refresh = () => { head.textContent = signed(shown + trades.reduce((sum, t, i) => sum + (t.deltas[Number(el.querySelector(`[name="trade.${i}"]`)?.value) || 0] ?? 0) - t.deltas[t.current], 0)); };
      if ( trades.length && head ) { el.addEventListener("change", refresh); el.addEventListener("input", refresh); }
      if ( attack ) wireAttack(el);
    },
    rejectClose: false
  });
  if ( !picked ) return null;

  // What was traded is set first: the roll is then made with it in force.
  for ( const [i, t] of trades.entries() ) {
    const amount = Math.clamp(Math.floor(Number(picked[`trade.${i}`]) || 0), 0, t.max);
    if ( amount === t.current ) continue;
    await setTrade(actor, t, amount);
    mod += t.deltas[amount] - t.deltas[t.current];
  }
  if ( attack ) return finishAttack(picked);
  const modeValue = String(picked.mode ?? "roll");
  const twice = modeValue.startsWith("twice.") ? options.twice[Number(modeValue.slice(6))] : (modeValue === "roll") ? tied : null;
  // A limited trait picked to take 10 or 20.
  const limitedTake = modeValue.startsWith("t10.") ? limited10[Number(modeValue.slice(4))]
    : modeValue.startsWith("t20.") ? limited20[Number(modeValue.slice(4))] : null;
  const stands = modeValue.startsWith("fixed.") ? options.fixed[Number(modeValue.slice(6))] : null;
  const mode = stands ? "fixed" : twice ? "twice" : modeValue.startsWith("t10.") ? "take10" : modeValue.startsWith("t20.") ? "take20" : modeValue;
  const bonuses = options.bonuses.filter((b, i) => picked[`bonus.${i}`]);
  const notes = choiceNotes.filter((n, i) => picked[`note.${i}`]);
  // What this takes of the turn: an attack is a standard action, a full attack a full-round action, an
  // attack of opportunity nothing; aiming first is two swift actions; a charge includes its movement.
  const opportunityNotes = [];
  if ( attack ) {
    // Switching the weapon between single shots and autofire, or to and from stun, is a swift action each.
    const sy = attack.item?.system, switched = {};
    if ( picked.setting ) Object.assign(picked, modePicked(picked.setting));
    if ( sy?.autofire && sy.single && ((picked.fire === "autofire") !== !!sy.autofireOn) ) switched["system.autofireOn"] = picked.fire === "autofire";
    if ( (sy?.stun === "setting") && (!!picked.stun !== !!sy.stunOn) ) switched["system.stunOn"] = !!picked.stun;
    if ( Object.keys(switched).length ) {
      if ( !(await takeAction(actor, "swift", { what: game.i18n.localize("SAGA.Area.switchMode"), deed: "mode" })) ) return null;
      if ( attack.item.isOwner && attack.item.parent ) await attack.item.update(switched);
    }
    // Bracing an autofire-only weapon: two swift actions immediately before the attack.
    if ( picked.brace && !(await takeAction(actor, "swift", { times: 2, what: game.i18n.localize("SAGA.Area.brace") })) ) return null;
    // An attack of opportunity is counted, and what stands against it is said.
    if ( picked["sit.opportunity"] ) {
      opportunityNotes.push(...await useOpportunity(actor, attack.item
        ? { ranged: !!sy.ranged, natural: !!sy.natural, opportunity: !!sy.opportunity, unarmed: props.includes("unarmed") } : { unarmed: true }));
    }
    // Aiming, or striking unarmed without the training for it, lets the guard down.
    if ( picked.aim ) onDistracted(actor, "aim");
    if ( props.includes("unarmed") && !props.includes("natural") && !actor.system.rules?.has("martialArts") && !picked["sit.opportunity"] && !use?.parry ) onDistracted(actor, "unarmed");
    if ( picked.aim && !(await takeAction(actor, "swift", { times: 2, what: game.i18n.localize("SAGA.Cover.aim") })) ) return null;
    const kind = picked["sit.opportunity"] ? "" : picked["sit.fullAttack"] ? "fullRound" : "standard";
    if ( kind && !(await takeAction(actor, kind, { what: flavor, charge: !!picked["sit.charge"], attack: !!attack })) ) return null;
  }
  // A use of a skill takes the action it says.
  const useAction = use?.actionOf ? use.actionOf(picked) : use?.action, otherway = use?.optionOf?.(picked) ?? null;
  if ( useAction && !(await takeAction(actor, useAction, { times: otherway ? (otherway.actionTimes ?? 1) : (use?.actionTimes ?? 1), what: flavor, charge: !!use?.chargeOf?.(picked), named: use?.named ?? "" })) ) return null;
  if ( use?.costsForce && !(await spendForcePoint(actor, { item: use.payer })) ) return null;
  if ( otherway?.per ) await markUsed(actor, [otherway]);
  await use?.remember?.(picked);
  const usePicked = use?.resolve ? use.resolve(picked) : null;
  // Options ticked that take an action of their own.
  for ( const used of [twice, stands, limitedTake, ...bonuses, ...notes] ) {
    if ( used?.costsForce && !(await spendForcePoint(actor, { item: actor.items.get(used.item) })) ) return null;
    if ( used?.action && !(await takeAction(actor, used.action, { times: used.actionTimes ?? 1, what: used.label })) ) return null;
  }
  // Whatever of this is limited has now been used, until the encounter or the day is over.
  await markUsed(actor, [twice, stands, limitedTake, ...bonuses, ...notes]);
  // The cover of each target as the dialog left it: what was detected, or what the player set instead.
  const cover = covers.map((c, i) => ({ ...c, level: COVER_LEVELS.includes(picked[`cover.${i}`]) ? picked[`cover.${i}`] : c.level,
    why: (picked[`cover.${i}`] === c.level) ? c.why : "" }));
  // An area attack: where it lands is chosen on the map, and cover is judged for each creature in it.
  const firing = firingOf(attack?.item, picked);
  // A weapon can be on only one setting other than its usual one. One that only fires on autofire may stun as well.
  if ( firing.autofire && firing.stun && attack.item.system.single && (attack.item.system.stun === "setting") ) {
    ui.notifications.warn("SAGA.Area.oneSetting", { localize: true });
    return null;
  }
  const area = attack ? await chooseArea(actor, attack.item, firing, null, { opportunity: !!picked["sit.opportunity"] }) : null;
  if ( area === false ) return null; // called off
  // Its shots are taken once the attack is on: a placement called off uses none.
  if ( attack && !attack.thrown && !attack.asClub && !(await useShots(attack.item, shotsFor({ autofire: firingOf(attack.item, picked).autofire, options: [...bonuses, ...notes].map(used => used.shots ?? 0) }))) ) return null;
  if ( attack?.item && !attack.asClub && usesOneUp(attack.item.system, !!attack.thrown) && !(await throwOne(attack.item)) ) return null;
  const reach = attack ? rangeChoice(range, picked.band, { item: attack.item, stun: firing.stun, aim: !!picked.aim, distance: placedDistance(actor, area) }) : { fixed: [], notes: [], band: "" };
  const outOfReach = (melee && (melee.away !== null) && (melee.away > melee.reach)) ? [game.i18n.format("SAGA.Range.reachOut", melee)] : [];
  return rollCheck(actor, { mod, flavor, targets, ...pass, area, stun: firing.stun, choices: {
    fixed: [...(firing.autofire ? [picked.brace ? { value: SAGA.bracedPenalty, label: game.i18n.localize("SAGA.Area.braced") } : { value: SAGA.autofirePenalty, label: game.i18n.localize("SAGA.Area.autofire") }] : []),
      ...(picked["sit.maim"] ? [{ value: SAGA.maimPenalty, label: game.i18n.localize("SAGA.Situation.maimed") }] : []),
      ...reach.fixed,
      ...(notice ? noticeFixed(picked.notice, picked.notice === notice.level ? notice.why : "") : []), ...(usePicked?.fixed ?? []), ...unfamiliar([...bonuses, ...notes].map(o => o.source))],
    dc: usePicked?.dc ?? null, outcome: usePicked?.outcome ?? null, gains: usePicked?.gains ?? null, call: use?.call ?? null, private: !!use?.private, power: use?.power ?? null, tags, useKey: use?.key ?? "",
    charged: !!picked["sit.charge"],
    maim: !!picked["sit.maim"],
    kinds: use?.kinds ?? [],
    versus: picked.versus ? { defense: picked.versus, kinds: SAGA.effectKinds.filter(kind => picked[`kind.${kind}`] || (use?.kinds ?? []).includes(kind)), extra: extraOf(use, usePicked) } : null,
    concealWhy: (situation && (picked.conceal === situation.conceal.level)) ? situation.conceal.why : "",
    weaponNames: attack?.names ?? [], allies: situation?.allies ?? null,
    twoWeaponPenalty: twoOn ? SAGA.twoWeaponPenalty : 0,
    distance: placedDistance(actor, area) ?? range?.distance ?? null,
    // Aiming and the cover of single targets do not apply to an area.
    cover: area ? [] : cover, aim: area ? false : !!picked.aim,
    mode, twice, competence, fixedTotal: stands?.value ?? 0, fixedBy: stands?.label ?? "",
    manual: Number(picked.manual) || 0,
    // The traits that let them take 10 or 20 here are named on the card, so the table can see why.
    traits: limitedTake ? [limitedTake.label] : (mode === "take10" ? free10 : mode === "take20" ? free20 : []).map(t => t.label),
    bonuses,
    when: attack ? circumstances({ ranged: attack.kind === "ranged", band: reach.band, melee, range, cover: area ? [] : cover, aim: !area && !!picked.aim, firing, area,
      twoWeapons: twoOn, props, situation, said: picked }) : [...(use?.when ?? []), ...(usePicked?.when ?? [])],
    // What was ticked carries over to the damage roll: the same items' damage lines then count there.
    sources: [...new Set([...bonuses, ...notes].map(entry => entry.source))],
    notes: [...notes.map(n => n.label), ...opportunityNotes, ...reach.notes, ...outOfReach, ...(usePicked?.notes ?? []),
      ...(SAGA.damageTypes.includes(picked.damageType) ? [game.i18n.format("SAGA.DamageTypes.chosen", { type: game.i18n.localize(`SAGA.DamageType.${picked.damageType}`) })] : [])],
    damageType: SAGA.damageTypes.includes(picked.damageType) ? picked.damageType : "",
    rerolls: [...options.rerolls, ...(usePicked?.rerolls ?? [])],
    floor: options.floor
  } });
}

/** Talents with something to apply when a roll does this (a natural 19 or better, a critical hit). */
function offersOn(actor, triggers, targets, group, weapon = "") {
  const offers = [];
  for ( const owned of actor.items ) {
    // (A part's or template's offer is for rolls of the weapon it is on.)
    if ( (owned.type === "upgrade") && !(weapon && (owned.system.fittedTo === weapon) && !owned.system.off) ) continue;
    (owned.system.effects ?? []).forEach((effect, index) => {
      if ( effect.on && triggers.includes(effect.on) && offeredOn((effect.rollTarget === "skill.@chosen") ? { ...effect, rollTarget: `skill.${owned.system.chosenSkill || "none"}` } : effect, targets, group) ) {
        offers.push({ item: owned.id, index, label: effect.label ? `${owned.name}: ${effect.label}` : owned.name });
      }
    });
  }
  return offers;
}

/** The die that counts has changed (a reroll that stands, a die taken for a 20): what answers the die is offered by the new one. */
function offersAfter(actor, r, natural) {
  const NATURAL = ["natural1", "natural19", "natural20"];
  const kept = (r.offers ?? []).filter(o => !NATURAL.includes(actor.items.get(o.item)?.system.effects?.[o.index]?.on));
  const now = [...((natural === 20) ? ["natural20"] : []), ...((natural === 1) ? ["natural1"] : []), ...((natural >= 19) ? ["natural19"] : [])];
  return [...kept, ...offersOn(actor, now, r.targets ?? [], r.group ?? "", r.item ?? "")];
}

/** The die already rolled is taken for a 20: the total goes up by the difference, and an attack is a critical hit. */
async function countsAsTwenty(message, actor, option) {
  const r = message.flags[ID].roll;
  if ( !message.canUserModify(game.user, "update") ) return;
  const was = r.card?.die ?? r.natural ?? 0;
  await message.update({ [`flags.${ID}.roll.natural`]: 20, ...(r.card ? { [`flags.${ID}.roll.card.die`]: null } : {}), [`flags.${ID}.roll.offers`]: offersAfter(actor, r, 20), [`flags.${ID}.roll.check.rerolled`]: option.source,
    ...((r.card?.attack && r.damageKinds?.length && !r.area) ? { [`flags.${ID}.roll.damageKinds`]: [...new Set([...r.damageKinds, "crit"])], [`flags.${ID}.roll.card.crit`]: true } : {}) });
  return applyToCard(message, actor, { bonus: 20 - was, line: game.i18n.format("SAGA.Check.asTwenty", { source: option.source, natural: was }) }, true);
}

/** The types of damage of the weapon a card's attack was made with. */
const typesFor = (actor, r) => { const s = (weaponOf(actor, r.item) ?? (r.itemFrom ? fromUuidSync(r.itemFrom) : null))?.system; return s ? [s.damageType, s.damageTypeAlt].filter(Boolean) : []; };

/** Use one of a check's rerolls from its chat card. */
export async function rerollCheck(message, actor, index) {
  const check = message.flags[ID].roll.check;
  const option = check?.rerolls?.[index];
  if ( !option || check.rerolled ) return;
  if ( optionSpent(actor, option) ) {
    return ui.notifications.warn(game.i18n.format("SAGA.Check.alreadyUsed", { source: option.source, when: game.i18n.localize(`SAGA.Check.used.${option.span || "encounter"}`) }));
  }
  // One that takes a Force Point of its own.
  if ( option.costsForce && !(await spendForcePoint(actor, { item: actor.items.get(option.item), tags: message.flags[ID].roll.tags ?? [] })) ) return;
  await markUsed(actor, [option]);
  const usedUp = actor.effects.filter(e => e.flags?.[ID]?.endsWhenChosen && ((e.name === option.source) || (e.flags[ID].from === option.source))).map(e => e.id);
  if ( usedUp.length && actor.isOwner ) await actor.deleteEmbeddedDocuments("ActiveEffect", usedUp);
  if ( option.keep === "twenty" ) return countsAsTwenty(message, actor, option);
  // The die turned to a 10.
  if ( option.keep === "ten" ) {
    const was = message.flags[ID].roll.card?.die ?? message.flags[ID].roll.natural ?? 0;
    if ( message.canUserModify(game.user, "update") ) await message.update({ [`flags.${ID}.roll.natural`]: 10, ...(message.flags[ID].roll.card ? { [`flags.${ID}.roll.card.die`]: null } : {}), [`flags.${ID}.roll.check.rerolled`]: option.source });
    return applyToCard(message, actor, { bonus: 10 - was, line: game.i18n.format("SAGA.Check.asTen", { source: option.source, natural: was }) }, true);
  }
  // An amount added to the result as it stands: no new die.
  if ( option.keep === "add" ) {
    const was = message.flags[ID].roll, total = (was.total ?? check.total) + (option.bonus ?? 0);
    if ( message.canUserModify(game.user, "update") ) await message.update({ [`flags.${ID}.roll.total`]: total, [`flags.${ID}.roll.rerollKeep`]: "add",
      [`flags.${ID}.roll.card.mod`]: (was.card?.mod ?? check.mod) + (option.bonus ?? 0), [`flags.${ID}.roll.check.rerolled`]: option.source,
      [`flags.${ID}.roll.history`]: [...(was.history ?? []), { tag: game.i18n.localize("SAGA.Card.added"), line: game.i18n.format("SAGA.Check.result.add", { first: was.total ?? check.total, bonus: option.bonus ?? 0, total, source: option.source }) }] });
    if ( message.flags[ID].roll.gains ) await applyGains(actor, message.flags[ID].roll.gains, total);
    if ( message.flags[ID].useResult ) await (await import("./useresults.mjs")).settleUse(actor, message, total, false);
    if ( was.initiative ) await setInitiative(actor, total);
    return;
  }
  // (Made with another skill in place of the one rolled: the difference between the two goes on it.)
  const other = option.withSkill ? actor.system.skills?.[option.withSkill] : null, usual = other ? actor.system.skills?.[message.flags[ID].useResult?.skill] : null;
  if ( other && usual ) option.bonus = (option.bonus ?? 0) + other.total - usual.total;
  let roll = await new foundry.dice.Roll("1d20 + @mod", { mod: check.mod + (option.bonus ?? 0) }).evaluate();
  let natural = roll.dice[0]?.results?.[0]?.result ?? 0;
  // (A 20 brings the Force Point it took back.)
  if ( option.costsForce && option.forceBack && (natural === 20) ) await actor.update({ "system.forcePoints.value": (actor.system.forcePoints?.value ?? 0) + 1 });
  const lift = liftFor(check.floor, natural);
  if ( lift ) { roll = await raised(roll, lift); natural = check.floor.as; }
  // (A low die counts as a natural 1 with this weapon here too.)
  const gun = message.flags[ID].roll.card?.attack ? actor.items.get(message.flags[ID].roll.item) : null, asOne = (gun && !message.flags[ID].roll.asClub) ? countsAsOne(gun, natural) : "", dieShown = asOne ? natural : null;
  if ( asOne ) natural = 1;
  // What was put on the roll since it was made (a Force Point's die) counts whichever die stands.
  const was = message.flags[ID].roll, first = was.total ?? check.total, since = first - check.total - ((was.natural ?? check.natural) - check.natural), second = roll.total + since;
  const numbers = { first, second };
  let verdict;
  if ( option.keep === "second" ) verdict = game.i18n.format("SAGA.Check.result.second", numbers);
  else if ( option.keep === "better" ) verdict = game.i18n.format("SAGA.Check.result.better", { ...numbers, kept: Math.max(first, second) });
  else verdict = game.i18n.format("SAGA.Check.result.either", numbers);
  // The result that stands goes on the same card; the first one is kept in its history.
  const standsNew = (option.keep === "second") || (second >= first), kept = standsNew ? second : first;
  // (A die inside a threat range made wider is a critical hit if the attack now hits.)
  const v0 = was.verdict, lands = (t, n) => (n !== 1) && ((n === 20) || (t >= v0.defense));
  const critNow = (natural === 20) || ((v0?.kind === "attack") && (natural >= (was.critRange ?? 21)) && lands(kept, natural)) || ((v0?.kind === "attack") && (was.critMargin !== undefined) && lands(kept, natural) && (kept - v0.defense >= was.critMargin));
  const noCrit = standsNew && !critNow && !!was.card?.crit && !v0?.sure;
  // (Everyone in an area is judged again by the result that stands.)
  const struck = (was.areaIn && standsNew) ? resolveArea(actor, was.areaIn, { total: kept, natural, ignores: was.areaIn.ignores ?? {}, types: typesFor(actor, was) }) : null, dealt = message.flags[ID].damage;
  if ( message.canUserModify(game.user, "update") ) {
    await message.update({ rolls: [...message.rolls.map(x => x.toJSON()), roll.toJSON()],
      [`flags.${ID}.roll.total`]: kept, [`flags.${ID}.roll.natural`]: standsNew ? natural : was.natural, [`flags.${ID}.roll.rerollKeep`]: option.keep ?? "either",
      // (The new die is the one that counts: what answers a natural 19 or 20 goes by it, and an attack's 20 is a critical hit.)
      ...(standsNew ? { [`flags.${ID}.roll.offers`]: offersAfter(actor, was, natural),
        ...(critNow && was.card?.attack && was.damageKinds?.length && !was.area ? { [`flags.${ID}.roll.damageKinds`]: [...new Set([...was.damageKinds, "crit"])], [`flags.${ID}.roll.card.crit`]: true } : {}),
        ...(noCrit ? { [`flags.${ID}.roll.damageKinds`]: (was.damageKinds ?? []).filter(k => k !== "crit"), [`flags.${ID}.roll.card.crit`]: false, [`flags.${ID}.roll.card.banner`]: "" } : {}), [`flags.${ID}.roll.card.die`]: dieShown } : {}),
      [`flags.${ID}.roll.card.mod`]: standsNew ? check.mod + (option.bonus ?? 0) : was.card?.mod,
      [`flags.${ID}.roll.history`]: [...(was.history ?? []), { tag: game.i18n.localize("SAGA.Card.rerolled"), line: [`${option.label}: ${verdict}`, asOne].filter(Boolean).join(" ") }],
      ...(struck ? { [`flags.${ID}.roll.area`]: struck.targets, ...(dealt ? { [`flags.${ID}.damage.area`]: shareRows(keepMore(struck.targets, dealt.area), dealt.total) } : {}) } : {}) });
    foundry.audio.AudioHelper.play({ src: CONFIG.sounds.dice });
  }
  // The die that stands is another: a natural 1 that is gone no longer put the blade out or stopped the weapon; a new one does.
  if ( was.card?.attack && was.item && standsNew && ((was.natural === 1) !== (natural === 1)) ) {
    const wpn = actor.items.get(was.item);
    if ( (natural !== 1) && was.fumbled ) { await weaponUnfumbles(actor, wpn, was.fumbled); if ( message.canUserModify(game.user, "update") ) await message.update({ [`flags.${ID}.roll.fumbled`]: null }); }
    else if ( (natural === 1) && wpn && !was.asClub ) { const did = await weaponFumbles(actor, wpn); if ( did && message.canUserModify(game.user, "update") ) await message.update({ [`flags.${ID}.roll.fumbled`]: did }); }
  }
  // A miss that has become a hit is an attack that landed.
  if ( (v0?.kind === "attack") && standsNew && (lands(kept, natural) !== lands(first, was.natural)) ) { const them = fromUuidSync(v0.target); if ( them ) await amendEvent(actor, lands(kept, natural) ? "attack" : "miss", them); if ( them && lands(kept, natural) ) await bareHit(message.flags?.[ID]?.roll, actor, them); }
  // What the result switches on goes by the result that stands.
  if ( message.flags[ID].roll.gains ) await applyGains(actor, message.flags[ID].roll.gains, kept);
  if ( message.flags[ID].roll.power ) {
    const v = message.flags[ID].roll.verdict, ctx = message.flags[ID].power?.ctx, F = await import("./force.mjs");
    // A power's whole result is worked out again from the result that stands.
    if ( ctx ) await F.settlePower(actor, await fromUuid(ctx.item), message, kept, ctx, false);
    else await F.applyPowerResult(actor, message.flags[ID].roll.power, kept, (v?.kind === "versus") ? kept >= v.defense : null);
  }
  // What a skill use's result does is worked out again from the result that stands.
  if ( message.flags[ID].useResult ) await (await import("./useresults.mjs")).settleUse(actor, message, kept, false);
  // An Initiative check: the result that stands is the character's place in the order.
  if ( was.initiative ) await setInitiative(actor, kept);
  // The second result had to stand, and it was the lower one.
  if ( (option.keep === "second") && (second < first) ) import("./triggers.mjs").then(T => T.tell(actor, null, ["rerolledLower"], { tags: message.flags[ID].roll.tags ?? [], total: second }));
  // One reroll per roll: the card remembers which was used.
  if ( message.canUserModify(game.user, "update") ) await message.update({ [`flags.${ID}.roll.check.rerolled`]: option.source });
}

/** Set the character's initiative in the encounter under way, if they are in it. */
async function setInitiative(actor, total) {
  // The encounter being viewed first, then any other the character is in.
  const mine = [game.combat, ...game.combats].filter(Boolean).map(combat => combat.combatants.find(c => c.actor === actor)).find(Boolean);
  if ( !mine?.isOwner ) return false;
  await mine.update({ initiative: total });
  return true;
}

const forceButton = () => `<button type="button" class="saga-force" data-saga-force="1"><i class="fa-solid fa-star" inert></i> ${game.i18n.localize("SAGA.Force.button")}</button>`;

/**
 * Spend a Force Point on a roll already made, from its chat card: the best of the dice for the character's
 * level is added to the roll's total, and the result is judged again against whatever the roll was set
 * against (the target's defense, or everyone in the area).
 */
export async function forceOnCard(message, actor, { payer = actor, gift = null } = {}) {
  const r = message.flags[ID].roll;
  if ( gift?.natural ) await message.update({ [`flags.${ID}.roll.natural`]: gift.natural });
  if ( gift?.line ) return applyToCard(message, actor, { bonus: gift.amount, line: gift.line }, true);
  if ( gift ) return applyToCard(message, actor, { bonus: gift.negates ? -Math.max(0, r.total ?? 0) : gift.amount, line: gift.negates ? game.i18n.format("SAGA.Force.negated", { source: gift.source }) : game.i18n.format("SAGA.Force.cardFixedBy", { bonus: `${gift.amount >= 0 ? "+" : "\u2212"}${Math.abs(gift.amount)}`, source: gift.source }) }, true);
  if ( r.forced ) return;
  const F = (key, data) => game.i18n.format(`SAGA.Force.${key}`, data);
  if ( (payer.system.forcePoints?.value ?? 0) < 1 ) return ui.notifications.warn("SAGA.Force.none", { localize: true });
  // Optional rule: a character not yet far down the dark path may call on it for one more die.
  let dark = false;
  if ( SAGA.options?.darkSideTemptation && mayCallDarkSide(actor.system.darkSide ?? 0, actor.system.abilities?.wis?.value ?? 10) ) {
    dark = !!(await foundry.applications.api.DialogV2.confirm({ window: { title: "SAGA.Force.title" }, content: `<p>${F("darkAsk")}</p>`, rejectClose: false }));
  }
  // Something of theirs may stand in for the roll of the dice: chosen before they are rolled.
  const about = { group: r.group ?? "", when: r.when ?? [], tags: r.tags ?? [], weaponNames: r.weaponNames ?? [] }, stand = forceInsteadOf(payer.system.modifiers?.reminders ?? [], r.targets ?? [], about).filter(x => !optionSpent(payer, { ...x, per: x.per }));
  let fixed = null;
  if ( stand.length ) {
    const how = await foundry.applications.api.DialogV2.wait({ window: { title: "SAGA.Force.title", icon: "fa-solid fa-star" }, classes: ["saga", "saga-roll-window"], rejectClose: false, content: "",
      buttons: [{ action: "roll", label: game.i18n.localize("SAGA.Force.rollDice"), default: true }, ...stand.map((x, i) => ({ action: `s${i}`, label: `${x.source}: ${x.value ? `+${x.value}` : game.i18n.localize("SAGA.Force.most")}` }))] });
    // (So much more for each size something of theirs makes the Force Point's dice larger.)
    const steps = forceDiceFor(payer.system.modifiers?.reminders ?? [], r.targets ?? [], { group: r.group ?? "", when: r.when ?? [], tags: r.tags ?? [], weaponNames: r.weaponNames ?? [] }).step;
    stand.forEach(x => { if ( x.perStep && x.value ) x.value += x.perStep * steps; });
    if ( !how ) return;
    fixed = how.startsWith("s") ? stand[Number(how.slice(1))] : null;
    if ( fixed?.per ) await markUsed(payer, [fixed]);
  }
  if ( !(await spendForcePoint(payer, { tags: [...(r.tags ?? []), ...(r.power ? ["force power"] : [])] })) ) return;
  // Something of theirs that gives more dice on this roll's Force Point (chosen when the roll was made).
  const more = forceDiceFor(payer.system.modifiers?.reminders ?? [], r.targets ?? [], about);
  if ( r.verdict?.kind === "attack" ) {
    const { lentNear } = await import("./cover.mjs"), { evalFormula, formulaData } = await import("./formula.mjs"), given = lentNear(payer, "attack.all").filter(x => x.kind === "forceAdds").map(x => ({ from: x.source, n: (x.value ?? 0) + (x.formula ? evalFormula(x.formula, formulaData({ system: x.giver.system, classes: x.giver.itemTypes.class ?? [], talents: x.giver.itemTypes.talent ?? [] })) : 0) })).sort((a, b) => b.n - a.n)[0];
    if ( given?.n > 0 ) { more.adds = (more.adds ?? 0) + given.n; more.addsFrom = given.from; }
  }
  const force = await rollForceBonus(payer, { dark, fixed, more: r.forceDie?.dice ?? 0, darkSide: r.forceDie?.darkSide ?? 0, source: r.forceDie?.source ?? "",
    ...more });
  await showDice(force.rolls, message);
  // (On somebody else's card, what was rolled is put on it by the GM's client.)
  if ( !message.canUserModify(game.user, "update") ) return relay("lendForce", { message: message.id, force: { bonus: force.bonus, line: `${payer.name}: ${force.line}` } });
  return applyToCard(message, actor, force);
}

/** Creatures of an area ("scene.token") that have had their share of a card's damage: kept on the card, by the GM's client where it is somebody else's. */
const shareTaken = (message, tokens) => message.canUserModify(game.user, "update")
  ? message.update({ [`flags.${ID}.damage.taken`]: [...new Set([...(message.flags?.[ID]?.damage?.taken ?? []), ...tokens])] })
  : relay("shareTaken", { message: message.id, tokens });

/** Cards a Force Point is being spent on at this moment, by their id. */
const forcing = new Set();

/**
 * Dice rolled for a card that is already there and that take no place among its rolls (a Force Point's): where a module shows 3D dice
 * (Dice So Nice), they are shown to whoever may see the card, and the card takes their result when they have settled.
 */
async function showDice(rolls, message) {
  const shown = (rolls ?? []).filter(roll => roll?.dice?.length);
  if ( !game.dice3d?.showForRoll || !shown.length ) return;
  const whisper = message.whisper?.length ? [...message.whisper] : null;
  try { await Promise.race([Promise.all(shown.map(roll => game.dice3d.showForRoll(roll, game.user, true, whisper, !!message.blind))), new Promise(done => setTimeout(done, 10000))]); }
  catch ( err ) { console.warn(`${ID} | dice`, err); }
}

/** A roll's total changes after the fact, and everything that hangs on it is worked out again. `gift`: no Force Point of its maker's was spent. */
export async function applyToCard(message, actor, force, gift = false) {
  const r = message.flags[ID].roll;
  const total = (r.total ?? 0) + force.bonus;
  const lines = [force.line];
  const v = r.verdict;
  let critNow = false;
  if ( v?.kind === "attack" ) {
    const was = (r.natural !== 1) && ((r.natural === 20) || (r.total >= v.defense));
    const hit = (r.natural !== 1) && ((r.natural === 20) || (total >= v.defense));
    lines.push(game.i18n.format(hit ? "SAGA.Roll.hits" : "SAGA.Roll.misses", { name: v.name, defense: v.label ?? game.i18n.localize("SAGA.Defense.reflex") }));
    const them = fromUuidSync(v.target);
    if ( (hit !== was) && them ) await amendEvent(actor, hit ? "attack" : "miss", them);
    if ( hit && !was && them ) await bareHit(r, actor, them);
    // (A die inside a threat range made wider, on an attack that now hits: a critical hit.)
    critNow = hit && !was && !r.area && !!r.damageKinds?.length && !r.damageKinds.includes("crit") && ((r.natural ?? 0) >= (r.critRange ?? 21));
  }
  else if ( v?.kind === "versus" ) lines.push(game.i18n.format(total >= v.defense ? "SAGA.Roll.beats" : "SAGA.Roll.fails", { name: v.name, defense: v.label }));
  // Help with an attack that no longer comes to enough (somebody made it fail): what it gave is taken back.
  else if ( (v?.kind === "help") && (total < v.defense) && !r.helpUndone ) {
    lines.push(game.i18n.format((v.how === "hinder") ? "SAGA.Situation.hinderFails" : "SAGA.Situation.helpFails", { defense: v.defense }));
    for ( const t of game.scenes.contents.flatMap(s => s.tokens.contents) ) { const gone = t.actor?.isOwner ? t.actor.effects.filter(e => e.flags?.[ID]?.helpOf === message.id).map(e => e.id) : []; if ( gone.length ) await t.actor.deleteEmbeddedDocuments("ActiveEffect", gone); }
    if ( message.canUserModify(game.user, "update") ) await message.update({ [`flags.${ID}.roll.helpUndone`]: true });
  }
  else if ( v?.kind === "dc" ) lines.push(game.i18n.format((v.sure || (total >= v.dc)) ? "SAGA.SkillUse.succeeds" : "SAGA.SkillUse.failsDc", { dc: v.dc, why: "" }));
  // Aid one of a craft's crew gave by a check that no longer comes to enough: taken back from the craft (vehicle.mjs tellAid).
  if ( r.crewAid && !r.crewAid.undone && (v?.kind === "dc") && !v.sure && (total < v.dc) ) {
    const craft = fromUuidSync(r.crewAid.vehicle), had = craft?.flags?.[ID]?.aid ?? {};
    if ( craft?.isOwner ) await craft.setFlag(ID, "aid", { [r.crewAid.key]: Math.max(0, (had[r.crewAid.key] ?? 0) - r.crewAid.value), ...(r.crewAid.dice ? { dice: 0 } : {}), ...(r.crewAid.by ? { from: { [r.crewAid.by]: { value: Math.max(0, (had.from?.[r.crewAid.by]?.value ?? 0) - r.crewAid.value), dice: 0 } } } : {}) });
    if ( message.canUserModify(game.user, "update") ) await message.update({ [`flags.${ID}.roll.crewAid.undone`]: true });
  }
  // What the result switches on is worked out again from the new total.
  if ( r.gains ) { const gained = await applyGains(actor, r.gains, total); if ( gained?.text ) lines.push(gained.text); }
  const again = r.power ? message.flags[ID].power?.ctx : null;
  if ( r.power && !again ) { const aim = v?.target ? canvas.tokens?.placeables.find(t => t.actor?.uuid === v.target) : null;
    const line = await (await import("./force.mjs")).applyPowerResult(actor, r.power, total, (v?.kind === "versus") ? total >= v.defense : null,
      { kept: !!r.kept, margins: ((v?.kind === "versus") && aim && (total >= v.defense)) ? [{ token: aim, margin: total - v.defense }] : [] }); if ( line ) lines.push(line); }
  const struck = r.areaIn ? resolveArea(actor, r.areaIn, { total, natural: r.natural, ignores: r.areaIn.ignores ?? {}, types: typesFor(actor, r) }) : null;
  if ( r.initiative && await setInitiative(actor, total) ) lines.push(game.i18n.format("SAGA.Force.initiative", { total }));
  // The same card takes the new total; what was already rolled for damage stays, shared out again over an area.
  if ( message.canUserModify(game.user, "update") ) {
    const damage = message.flags[ID].damage;
    const said = lines.filter((line, i) => !i || !(v && (i === 1)));
    await message.update({ [`flags.${ID}.roll.total`]: total, ...(critNow ? { [`flags.${ID}.roll.damageKinds`]: [...r.damageKinds, "crit"], [`flags.${ID}.roll.card.crit`]: true } : {}), ...(gift ? {} : { [`flags.${ID}.roll.forced`]: true, [`flags.${ID}.roll.forceBonus`]: force.bonus }), ...(again ? {} : { [`flags.${ID}.roll.area`]: struck ? struck.targets : (r.area ?? null) }),
      [`flags.${ID}.roll.history`]: [...(r.history ?? []), { tag: game.i18n.localize(gift ? "SAGA.Card.changed" : "SAGA.Card.forceSpent"), line: said.join(" ") }],
      ...((damage && struck) ? { [`flags.${ID}.damage.area`]: shareRows(keepMore(struck.targets, damage.area), damage.total) } : {}) });
    foundry.audio.AudioHelper.play({ src: CONFIG.sounds.dice });
  }
  // A power's whole result is worked out again from the new total: its lines, its effects, each creature's share.
  if ( again ) await (await import("./force.mjs")).settlePower(actor, await fromUuid(again.item), message, total, again, false);
  if ( message.flags[ID].useResult ) await (await import("./useresults.mjs")).settleUse(actor, message, total, false);
}

/**
 * What each part of a hit that has a type of its own comes to.
 * @param {Roll} roll      The damage rolled: the weapon's dice first, then each of `extras`
 * @param {object[]} parts { type, extra: the dice of its own it is, dice: or so many of the weapon's }
 */
export function typedShares(roll, dice, extras, parts, times, most) {
  const count = text => (String(text).match(/\d*d\d+/gi) ?? []).length, sum = list => list.filter(r => r.active !== false).reduce((n, r) => n + r.result, 0);
  const own = count(dice), used = new Set();
  return parts.map(p => {
    let amount = 0;
    if ( p.extra ) {
      const i = extras.findIndex((e, k) => (e === p.extra) && !used.has(k));
      if ( i < 0 ) return null;
      used.add(i);
      const from = own + extras.slice(0, i).reduce((n, e) => n + count(e), 0);
      amount = roll.dice.slice(from, from + count(p.extra)).reduce((n, d) => n + sum(d.results), 0);
    }
    else amount = sum((roll.dice[0]?.results ?? []).filter(r => r.active !== false).slice(-p.dice));
    return { type: p.type, amount: Math.min(most, Math.floor(amount * times)) };
  }).filter(p => p?.amount > 0);
}

/** The id a bare-handed strike goes by: it is no item of anyone's. */
export const UNARMED = "sagaUnarmedStrik";

/** A creature's unarmed strike, in the shape of a weapon: the damage its size gives it. Null: none is listed for that size. */
export function unarmedStrike(actor) {
  const damage = bareDamage(actor);
  if ( !damage ) return null;
  return new foundry.documents.Item.implementation({ _id: UNARMED, name: game.i18n.localize("SAGA.Roll.unarmedStrike"), type: "weapon", img: "icons/svg/combat.svg",
    system: { group: "Unarmed", damage, damageType: "bludgeoning", carry: "held" }, flags: { [ID]: { bare: true } } }, { parent: actor });
}
/** A weapon of a creature's by its id, its bare hands included. */
/** Somebody else's weapon as it is for one who sends its shot on: its damage and its range, and nothing of its load. */
export function borrowed(actor, uuid) {
  const from = uuid ? fromUuidSync(uuid) : null;
  if ( !from?.system || !actor ) return null;
  const data = from.toObject();
  Object.assign(data.system, { carry: "held", ammoCapacity: 0, autofire: false, single: true, stackable: false, attackFixed: null, stun: (from.system.stun === "only") ? "only" : "" });
  data.flags = { [ID]: { borrowed: uuid } };
  return new foundry.documents.Item.implementation(data, { parent: actor });
}
export const weaponOf = (actor, id) => actor?.items?.get(id) ?? ((id === UNARMED) ? unarmedStrike(actor) : null);

/** Roll a weapon's attack. */
export function rollWeaponAttack(actor, item, { asClub = false, fast = false, thrown = false, granted = null, loaded = false } = {}) {
  // One that fires other weapons: which of those in it, first of all.
  if ( item?.system?.loads && !asClub && !thrown && !loaded ) return import("./loads.mjs").then(L => L.chooseLoad(actor, item)).then(ok => ok ? rollWeaponAttack(actor, item, { fast, granted, loaded: true }) : null);
  // One that holds somebody strikes nobody else meanwhile: a player is refused, the GM is told and may go on.
  if ( item?.system?.onlyHeld && !granted && !asClub ) {
    const held = heldWith(actor, item), aimed = [...(game.user?.targets ?? [])].map(t => t.document);
    if ( held.length && aimed.some(t => !held.includes(t)) ) { ui.notifications.warn(game.i18n.format("SAGA.Roll.onlyHeld", { weapon: called(item), name: held.map(t => t.name).join(", ") })); if ( !game.user.isGM ) return null; }
  }
  // Somebody on their own can do nothing to a battalion. (The GM is told, and goes on.)
  const massed = [...(game.user?.targets ?? [])].find(t => t.actor?.system.unit?.kind);
  if ( massed ) { ui.notifications.warn(game.i18n.format("SAGA.Unit.tooMany", { name: massed.document.name })); if ( !game.user.isGM ) return null; }
  // Every attack with it is a grab (a garrote).
  if ( (item?.system?.grabsWith === "always") && !granted ) return import("./grapple.mjs").then(m => m.grab(actor, { weapon: item }));
  // A stripping that went badly leaves it not working until it is fixed.
  if ( item?.system?.broken ) { ui.notifications.warn(game.i18n.format("SAGA.Upgrade.brokenNoUse", { item: item.name })); return null; }
  item = strikeWith(actor, item, { asClub, thrown });
  // Overheated (a part of it says for how long): it cannot be fired yet.
  if ( item?.system?.ranged && !asClub && !thrown && tooHot(item) ) return null;
  // An unlit lightsaber has no blade: a player is refused, the GM told.
  if ( isOut(item) && !asClub ) { warnOut(item); if ( !game.user.isGM ) return null; }
  const w = weaponNumbers(actor, item, rollContext(actor), { asClub, thrown });
  // (Its maw is full: no biting till it lets go or has swallowed.)
  if ( !mayAttackWith(actor, item?.name ?? "") ) return null;
  // Two or more sizes larger than its wielder: it cannot be used.
  if ( w.handling === "tooLarge" ) {
    return ui.notifications.warn(game.i18n.format("SAGA.Handling.cannot", { weapon: item.name, name: actor.name }));
  }
  return promptCheck(actor, {
    // "shown" is the number on the sheet: what the roll comes to before anything is decided in the dialog.
    fast, attack: { kind: w.kind, group: w.group, item, critRange: w.critRange, asClub, thrown: w.hurled, props: w.props, names: w.names, shown: w.attack, warnings: w.attackWarnings, parts: w.attackParts, ...(granted?.versus ? { versus: granted.versus } : {}),
      // The plain bonus worked out afresh, for when something used from the dialog changes it.
      remod: () => { const now = weaponNumbers(actor, item, rollContext(actor), { asClub, thrown }); return now.fixed ? now.attack : actor.system.attack[now.kind] + now.attackAdjust; } },
    // rollCheck adds weapon-group bonuses and anything aimed at the target, so start from the plain bonus.
    mod: w.fixed ? w.attack : actor.system.attack[w.kind] + w.attackAdjust,
    flavor: game.i18n.format(asClub ? "SAGA.Roll.ClubAttack" : (w.hurled ? "SAGA.Roll.ThrownAttack" : "SAGA.Roll.WeaponAttack"),
      { weapon: w.formLabel ? `${called(item)} (${w.formLabel})` : called(item) }),
    targets: w.fixed ? [] : [`attack.${w.kind}`],
    // An attack something else grants (a Force power): its tags, and no action of its own.
    use: granted ? { tags: granted.tags ?? [], free: true, aimed: !!granted.aimed, kind: granted.as ?? "", only: !!granted.only, sizeBonus: !!granted.sizeBonus, fixedDamage: granted.fixedDamage ?? null, mayAim: granted.mayAim ?? null, ...(granted.fixed ? { resolve: () => ({ fixed: granted.fixed, notes: [], dc: null, outcome: null, gains: null }) } : {}), from: granted.from ?? null } : null
  }).then(made => made);
}

/* -------------------------------------------- */
/*  Cover                                       */
/* -------------------------------------------- */

/** How far an area placed on the map is from the attacker, in squares: to the centre of a burst or an autofire spray. */
function placedDistance(actor, area) {
  const from = attackerToken(actor);
  if ( !area?.centre || !from || !canvas?.ready ) return null;
  return squaresBetween(middleOf(from), area.centre);
}

/** The token an actor attacks from: one they have selected, or else their first on the scene. */
function attackerToken(actor) {
  const own = actor.getActiveTokens(false, true);
  return own.find(token => token.object?.controlled) ?? own[0] ?? null;
}

/**
 * The cover of each creature the user is targeting, worked out from the scene.
 * With nobody targeted there is one line for "the target", for the player to set by hand.
 * @returns {{name: string, level: string, why: string, detected: boolean}[]}
 */
const COVER_ORDER = ["none", "cover", "improved", "total"];
function detectCover(actor, melee) {
  const from = attackerToken(actor);
  const targets = [...game.user.targets].map(token => token.document).filter(Boolean);
  if ( !targets.length ) return [{ name: "", level: "none", why: "", detected: false }];
  return targets.map(target => ({ ...coverOf(target), token: target.id }));
  function coverOf(target) {
    if ( !from || (from.parent !== target.parent) ) return { name: target.name, level: "none", why: "", detected: false };
    const eye = melee ? null : (shotAt?.scene === target.parent.id) ? shotAt : actor.effects.find(e => e.active && (e.flags?.[ID]?.shotFrom?.scene === target.parent.id))?.flags[ID].shotFrom;
    const found = eye ? { reasons: [], ...coverFromPoint(eye, target) } : coverForTokens(from, target, { melee });
    const why = found.reasons.map(reason => reason.startsWith("creature:")
      ? game.i18n.format("SAGA.Cover.why.creature", { name: reason.slice(9) })
      : game.i18n.localize(`SAGA.Cover.why.${reason}`));
    if ( SAGA.options?.proneTotalCover && target.actor?.statuses?.has("prone") && ["cover", "improved"].includes(found.level) ) {
      return { name: target.name, level: "total", why: [...new Set([...why, game.i18n.localize("SAGA.Cover.why.prone")])].join(", "), detected: true };
    }
    // Aboard a vehicle, its crew cover counts when it is better than what the map gives.
    const riding = coverAboard(target.actor);
    if ( riding && (COVER_ORDER.indexOf(riding.level) > COVER_ORDER.indexOf(found.level)) ) {
      return { name: target.name, level: riding.level, why: [...new Set([...why, riding.name])].join(", "), detected: true };
    }
    return { name: target.name, level: found.level, why: [...new Set(why)].join(", "), detected: true, soft: !!found.reasons.length && found.reasons.every(reason => reason.startsWith("creature:")) };
  }
}

/* -------------------------------------------- */
/*  Area attacks                                */
/* -------------------------------------------- */

/** How a weapon is being fired, from its own settings and what the dialog said. */
function firingOf(item, picked = {}) {
  const s = item?.system;
  if ( !s ) return { autofire: false, stun: false };
  // A weapon that cannot fire single shots is always on autofire; one that only stuns always stuns.
  if ( picked.setting ) picked = { ...picked, ...modePicked(picked.setting) };
  const fire = picked.fire ?? (s.autofireOn ? "autofire" : "single");
  const autofire = !!s.autofire && (!s.single || (fire === "autofire"));
  const stun = (s.stun === "only") || ((s.stun === "setting") && (("stun" in picked) ? !!picked.stun : !!s.stunOn));
  return { autofire, stun };
}

/** The dialog's section for how the weapon is fired: single shot or autofire, stun, and what area it has. */
function fireFieldset(item, { twoWeapons = null } = {}) {
  const s = item?.system;
  if ( !s ) return "";
  const A = (key, data) => data ? game.i18n.format(`SAGA.Area.${key}`, data) : game.i18n.localize(`SAGA.Area.${key}`);
  const parts = [];
  if ( twoWeapons !== null ) parts.push(`<p class="saga-known"><span>${A("twoWeaponsNow", { penalty: twoWeapons || game.i18n.localize("SAGA.Area.noPenalty") })}</span></p>`);
  // The setting it is on, as the switch on its row has it; another can be picked here, for a swift action.
  const modes = modeView(item);
  if ( modes ) parts.push(`<div class="saga-seg">${modes.modes.map(m => `<label data-tooltip="${escape(m.tip)}${m.on ? "" : ` ${escape(A("switchMode"))}`}"><input type="radio" name="setting" value="${m.key}"${m.on ? " checked" : ""}><span><i class="fa-solid ${m.icon}" inert></i> ${escape(m.label)}</span></label>`).join("")}</div>`);
  // A weapon that only fires on autofire can be braced first, for a lighter penalty.
  if ( s.autofire && !s.single ) parts.push(`<p class="hint">${A("autofireOnly", { penalty: SAGA.autofirePenalty })}</p>
    ${s.stock === "folded" ? `<p class="hint">${A("braceFolded")}</p>` : ""}
    <label class="saga-tick${s.stock === "folded" ? " off" : ""}"><input type="checkbox" name="brace"${s.stock === "folded" ? " disabled" : ""}><span>${A("brace")}<small>${A("braceHint", { penalty: SAGA.bracedPenalty })}</small></span></label>`);
  // A weapon with two damage types to choose between: one is picked before the attack roll.
  if ( (s.damageTypeMode === "or") && s.damageType && s.damageTypeAlt ) {
    parts.push(`<div class="saga-seg">${[s.damageType, s.damageTypeAlt].map((type, i) => `<label><input type="radio" name="damageType" value="${type}"${i ? "" : " checked"}><span>${escape(game.i18n.format("SAGA.DamageTypes.deal", { type: game.i18n.localize(`SAGA.DamageType.${type}`) }))}</span></label>`).join("")}</div>`);
  }
  if ( (s.stun === "only") && (s.stunRange > 0) ) parts.push(`<p class="hint">${A("stunOnly", { range: s.stunRange })}</p>`);
  if ( s.area ) parts.push(`<p class="hint">${A(`${s.area}Hint`, { radius: s.areaRadius })}</p>`);
  return parts.length ? `<fieldset><legend>${A("title")}</legend>${parts.join("")}</fieldset>` : "";
}

/**
 * Work out the area of an attack, having the user place it on the map where it has a place to choose.
 * @returns {Promise<object|null|false>}  null: not an area attack. false: called off.
 */
async function chooseArea(actor, item, firing, option = null, { opportunity = false } = {}) {
  // A pack, a swarm or a squad: a melee attack is an area attack on all within its reach (not an attack of opportunity).
  if ( !option && !opportunity && item && !item.system.ranged && actor.system.rules?.has("unitMelee") ) return unitReach(actor, item);
  const area = await placeShot(actor, item, firing, option);
  const at = area?.centre ?? (area?.primarySpace ? { x: area.primarySpace.x + (area.primarySpace.w / 2), y: area.primarySpace.y + (area.primarySpace.h / 2) } : null);
  if ( !at || !["burst", "splash", "autofire"].includes(area.kind) ) return area;
  // Squares something of the attacker's adds to a burst or a splash, each pointed out.
  const mods = actor.system.modifiers ?? {}, from = attackerToken(actor), limits = bandsOf(item.system, rangeLimits(item.system, SAGA.weaponRanges));
  const far = !!(from && limits && canvas?.ready) && (squaresBetween(middleOf(from), at) > limits[0]);
  // (Followers whose weapon is set on autofire and who see where the area lies: what their leader's autofire may be worth a square more for each.)
  const barrage = (area.kind === "autofire") ? (await import("./cover.mjs")).autofireInSight(followersOf(actor), at, from?.parent).length : 0;
  const more = (mods.totals?.["area.squares"] ?? 0) + rollModifiers(mods.reminders ?? [], ["area.squares"], item.system.group ?? "", { when: ["area", ...((area.kind === "autofire") ? ["autofire"] : []), ...(barrage ? ["followerAutofire"] : []), far ? "beyondPointBlank" : "pointBlank"],
    allies: { followerAutofire: barrage }, weaponNames: [item.name.toLowerCase()] }).bonus;
  // Each lies next to the area as it stands, and not in it: a player is told to pick again, the GM is told and may go on.
  const g = canvas.grid.size, taken = more ? (await import("./area.mjs")).areaSquares(area, g).map(q => ({ x: q.x, y: q.y })) : [];
  for ( let n = 0; n < more; n++ ) {
    const one = await placeArea({ kind: "square", radius: 0.5, hint: game.i18n.format("SAGA.Area.pickExtra", { n: more - n }) });
    if ( !one ) break;
    const sq = { x: one.centre.x - (g / 2), y: one.centre.y - (g / 2) }, off = q => Math.max(Math.abs(q.x - sq.x), Math.abs(q.y - sq.y));
    if ( taken.length && (taken.some(q => off(q) < 1) || !taken.some(q => off(q) <= g + 1)) ) { ui.notifications.warn(game.i18n.localize("SAGA.Area.notBeside")); if ( !game.user.isGM ) { n--; continue; } }
    taken.push(sq);
    (area.also ??= []).push(one);
  }
  return area;
}

/**
 * The melee area of a pack, a swarm or a squad: those within its reach. A pack or a swarm takes in allies too, all but
 * allied packs and swarms; a squad picks whom, with its enemies ticked.
 */
async function unitReach(actor, item) {
  const from = attackerToken(actor);
  if ( !from ) return null;
  const { reachOf } = await import("./threat.mjs"), { tokensNear } = await import("./cover.mjs");
  const far = Math.max(1, item.system.reach || 0, reachOf(actor));
  let near = tokensNear(from, far, { adjacent: far === 1 }).filter(t => t.actor && !t.hidden);
  const chooses = actor.system.rules?.has("unitMeleeChooses");
  if ( !chooses ) near = near.filter(t => (t.disposition !== from.disposition) || !t.actor.system.rules?.has("unitMelee"));
  else if ( near.length ) {
    const got = await foundry.applications.api.DialogV2.prompt({ window: { title: item.name }, classes: ["saga", "saga-roll-window"], rejectClose: false,
      content: `<div class="saga-roll-dialog"><p>${escape(game.i18n.localize("SAGA.Template.whomToStrike"))}</p><div class="chips">${near.map(t => `<label class="saga-chip"><input type="checkbox" name="${t.id}"${(t.disposition !== from.disposition) ? " checked" : ""}><span>${escape(t.name)}</span></label>`).join("")}</div></div>`,
      ok: { label: game.i18n.localize("SAGA.Template.strike"), callback: (event, button) => [...button.form.querySelectorAll("input:checked")].map(i => i.name) } });
    if ( !got ) return false;
    near = near.filter(t => got.includes(t.id));
  }
  if ( !near.length ) { ui.notifications.info(game.i18n.localize("SAGA.Template.nobodyInReach")); return false; }
  return { kind: "list", radius: far, centre: null, spaces: near.map(t => spaceOf(t)), primarySpace: spaceOf(from) };
}

/** The area of a shot itself: see chooseArea. */
async function placeShot(actor, item, firing, option = null) {
  const s = item?.system;
  if ( !s ) return null;
  // Made over another area by an option of its own: everyone in reach, those targeted, a line, a cone, a single square.
  if ( option?.shape ) {
    const from = attackerToken(actor), size = Math.max(1, option.shapeSize || 1), pick = key => game.i18n.localize(`SAGA.Area.pick.${key}`);
    if ( (option.shape === "reach") && from ) {
      const { reachOf } = await import("./threat.mjs"), far = Math.max(1, item.system.reach || 0, reachOf(actor)), { tokensNear } = await import("./cover.mjs");
      const near = tokensNear(from, far, { adjacent: far === 1 }).filter(t => t.actor && (t.disposition !== from.disposition));
      return { kind: "list", radius: far, centre: null, spaces: near.map(t => spaceOf(t)), primarySpace: spaceOf(from) };
    }
    if ( (option.shape === "targets") || (option.shape === "each") ) {
      const those = [...game.user.targets].slice(0, size).map(t => t.document);
      if ( !those.length ) { ui.notifications.warn("SAGA.Area.needTarget", { localize: true }); return false; }
      // ("each": no area at all, only one roll for several creatures: each is hit or missed, and takes all of it or none.)
      return { kind: "list", radius: 1, centre: null, spaces: those.map(t => spaceOf(t)), primarySpace: spaceOf(those[0]), exact: option.shape === "each", ...((option.shape === "each") ? { tokens: those.map(t => t.id) } : {}) };
    }
    // A line lies anywhere the weapon reaches, as its usual area does: the square it runs from is pointed out first, then which way it runs.
    if ( option.shape === "line" ) {
      const start = await placeArea({ kind: "square", radius: 0.5, hint: pick("lineFrom") });
      if ( !start ) return false;
      const g = canvas.grid.size, line = await (await import("./ground.mjs")).placeLine({ length: size, token: { x: start.centre.x - (g / 2), y: start.centre.y - (g / 2), width: 1, height: 1 }, hint: pick("line") });
      return line ? { ...line, centre: start.centre } : false;
    }
    if ( (option.shape === "cone") && from ) return (await placeArea({ kind: "cone", radius: size, token: from, hint: pick("cone") })) ?? false;
    // (From a corner pointed out first: of a square in sight, and within point-blank range.)
    if ( (option.shape === "coneAway") && from ) {
      const { pickCorner } = await import("./placement.mjs"), at = await pickCorner({ hint: pick("coneFrom") }), g = from.parent.grid.size, limits = bandsOf(s, rangeLimits(s, SAGA.weaponRanges));
      if ( !at ) return false;
      const mine = middleOf(from), open = [[-1, -1], [0, -1], [-1, 0], [0, 0]].map(([i, j]) => ({ x: at.x + ((i + 0.5) * g), y: at.y + ((j + 0.5) * g) }))
        .some(p => (squaresBetween(mine, p) <= (limits?.[0] ?? Infinity)) && !CONFIG.Canvas.polygonBackends.sight.testCollision(mine, p, { type: "sight", mode: "any" }));
      if ( !open ) { ui.notifications.warn(game.i18n.format("SAGA.Area.coneFar", { n: limits?.[0] ?? 0 })); if ( !game.user.isGM ) return false; }
      const swept = await placeArea({ kind: "cone", radius: size, origin: at, hint: pick("cone") });
      return swept ? { ...swept, sprays: true } : false;
    }
    if ( option.shape === "single" ) return (await placeArea({ kind: "square", radius: 0.5, token: from, hint: pick("single") })) ?? false;
  }
  // The weapon's own area comes first; otherwise autofire sprays the four squares round a corner.
  // (A pack, a swarm or a squad: its ranged attacks splash 1 square, or 1 more.)
  const splashes = !!s.ranged && actor.system.rules?.has("unitSplash");
  const kind = (s.area === "square") ? "autofire" : (s.area || (firing.autofire ? "autofire" : (splashes ? "splash" : "")));
  if ( !kind ) return null;
  const A = key => game.i18n.localize(`SAGA.Area.${key}`);
  const wider = (actor.system.modifiers?.totals?.["area.radius"] ?? 0) + rollModifiers(actor.system.modifiers?.reminders ?? [], ["area.radius"], s.group ?? "", { when: ["area", ...(weaponProficient(actor, s, item.name) ? [] : ["notProficient"])], weaponNames: [item.name.toLowerCase(), ...[...(s.tags ?? [])].map(t => String(t).toLowerCase())] }).bonus;
  if ( kind === "splash" ) {
    const primary = [...game.user.targets][0]?.document;
    if ( !primary ) { ui.notifications.warn("SAGA.Area.needTarget", { localize: true }); return false; }
    const area = { kind, radius: ((s.area === "splash") ? s.areaRadius : 0) + (splashes ? 1 : 0) + wider, primary: primary.uuid, primarySpace: spaceOf(primary) };
    showArea(area);
    clearArea(8000);
    return area;
  }
  const token = attackerToken(actor);
  if ( (kind === "cone") && !token ) { ui.notifications.warn("SAGA.Area.needToken", { localize: true }); return false; }
  // Put down farther than the weapon reaches (or too near for one that throws high): a player picks again, the GM is told and may go on.
  const range = (kind === "cone") ? null : detectRange(actor, item, !s.ranged);
  for ( ;; ) {
    const placed = await placeArea({ kind, radius: kind === "autofire" ? 1 : s.areaRadius + ((kind === "burst") ? wider : 0), token, hint: A(`pick.${kind}`) });
    if ( !placed ) return false;
    const far = placedDistance(actor, placed), short = ((far === null) || !range) ? "" : (rangeChoice(range, "", { item, stun: firing.stun, distance: far }).notes[0] ?? "");
    if ( short ) ui.notifications.warn(short);
    if ( !short || game.user.isGM ) return placed;
  }
}

/**
 * Compare an area attack's roll with everyone in the area.
 * @returns {{html: string, targets: {scene: string, token: string, name: string, share: string}[]}}
 */
function resolveArea(actor, area, { total, natural, ignores = {}, types = [] }) {
  const shedding = key => (ignores[key] ?? 0) + (area.ignoresIf ?? []).filter(x => (x.key === key) && (total >= x.min)).reduce((sum, x) => sum + x.value, 0);
  const from = attackerToken(actor);
  const primary = area.primary ? fromUuidSync(area.primary) : null;
  const scene = primary?.parent ?? from?.parent ?? canvas.scene;
  if ( !scene ) return { html: "", targets: [] };
  const grid = scene.grid.size;
  const rows = [];
  // What the attacker has against one creature and not another (its mark on it, a bonus against it alone) counts on that one's line.
  const lines = actor.system.modifiers?.reminders ?? [], rolled = area.rolled ?? null;
  const withFor = (marks, against) => rollModifiers(lines, rolled.targets, rolled.group, { skipPlain: true, when: rolled.when, weaponNames: rolled.weaponNames, tags: rolled.tags, riders: new Set(rolled.sources), ...(rolled.confirmed.length ? { sources: new Set(rolled.confirmed) } : {}),
    distance: rolled.distance, twoWeaponPenalty: rolled.twoWeaponPenalty, abilities: Object.fromEntries(Object.entries(actor.system.abilities ?? {}).map(([key, ability]) => [key, ability.mod])), marks, against }).bonus;
  const plain = rolled ? withFor([], []) : 0, against = area.versus || "reflex", dodges = against === "reflex";
  for ( const token of scene.tokens ) {
    if ( !token.actor || token.hidden || !sameFloor(primary ?? from, token) ) continue;
    const space = spaceOf(token);
    let beside = false, cover = { level: "none" };
    if ( area.kind === "splash" ) {
      if ( token === primary ) { if ( from ) cover = coverForTokens(from, token); }
      else if ( inArea(space, area, grid) ) {
        // Those round the target: half or nothing, with cover judged from the target's middle.
        beside = true;
        const p = area.primarySpace;
        cover = coverFromPoint({ x: p.x + (p.w / 2), y: p.y + (p.h / 2) }, token, [primary]);
      }
      else continue;
    }
    else {
      if ( !inArea(space, area, grid) ) continue;
      // A burst is judged from its centre. Autofire and cones come from the attacker.
      if ( area.kind === "burst" ) cover = coverFromPoint(area.centre, token);
      else if ( from && (from !== token) ) cover = coverForTokens(from, token);
    }
    // (Cover said for it by hand, where that is more than the map gives it.)
    const said = area.coverSaid?.[token.id];
    if ( said && (COVER_LEVELS.indexOf(said) > COVER_LEVELS.indexOf(cover.level)) ) cover = { ...cover, level: said };
    const own = (rolled && (token.actor !== actor)) ? withFor(marksOn(actor, token.actor), [token.actor.uuid]) - plain : 0;
    // (One attacked by a roll of its own.)
    const die = area.dice?.[token.id] ?? null, rowNatural = die ?? natural, rowTotal = total + own + ((die === null) ? 0 : die - natural);
    // The attacker's -2 or -5 against a concealed creature, set against that creature alone.
    const hidden = (from && (from !== token) && (from.parent === token.parent)) ? concealmentForTokens(from, token).level : "none";
    const bared = !dodges ? 0 : (shedding("dodge") ? (token.actor.system.dodgeBonus ?? 0) : 0) + ((cover.level !== "none") ? Math.min(COVER_BONUS[cover.level] ?? 0, token.actor.system.modifiers?.byType?.["defense.reflex"]?.cover ?? 0) : 0) + (shedding("armor") ? (token.actor.system.defenses?.reflex?.armor ?? 0) : 0);
    if ( (cover.level !== "none") && shedding("cover") ) cover = { ...cover, level: COVER_LEVELS[Math.max(0, COVER_LEVELS.indexOf(cover.level) - shedding("cover"))] ?? cover.level };
    const guard = (token.actor === actor) ? 0 : -bared - (from ? foeNotes(from, token) : []).reduce((n, x) => n + x.value, 0) + rollModifiers(token.actor.system.modifiers?.reminders ?? [], [`defense.${against}`], "", { skipPlain: true, when: ["area", ...(((area.kind === "autofire") || area.sprays) ? ["autofire", "ranged"] : [])], weaponNames: rolled?.weaponNames ?? [], against: [actor.uuid] }).bonus;
    const sheltered = (cover.level !== "none") && token.actor.system.rules?.has("areaCover");
    // Friends of whoever made it are spared a share, where something of theirs says so.
    const friend = !!from && (token !== from) && (token.disposition === from.disposition) && !!(actor.system.modifiers?.totals?.["area.sparesAllies"]);
    // (Of a kind that misses for nothing, by something of the creature's that works against that damage: half on a hit, none on a miss.)
    const missNone = !area.exact && (token.actor.system.modifiers?.reminders ?? []).some(x => (x.target === "area.missNone") && (x.value > 0) && (!x.against?.length || x.against.some(t => types.includes(t))));
    const judged = sheltered ? { hit: false, share: "none", reason: "cover" } : areaOutcome({ total: rowTotal, natural: rowNatural, reflex: (token.actor.system.defenses?.[against]?.total ?? 10) + guard - (SAGA.concealment[hidden] ?? 0), cover: cover.level, coverBonus: dodges,
      evasion: !area.exact && (!!token.actor.system.rules?.has("evasion") || friend || (rollModifiers(token.actor.system.modifiers?.reminders ?? [], ["area.evasion"], "", { skipPlain: true, when: ["area", ...(((area.kind === "autofire") || area.sprays) ? ["autofire", "ranged"] : [])], against: [actor.uuid] }).bonus > 0)), beside, ...(area.exact ? { minimum: 0 } : {}) });
    const result = area.exact ? { ...judged, share: judged.hit ? "full" : "none", reason: "" } : (missNone && !judged.hit) ? { ...judged, share: "none", reason: "evasion" } : judged;
    const note = [(die === null) ? "" : game.i18n.format("SAGA.Area.ownRoll", { natural: die, total: rowTotal }), own ? game.i18n.format("SAGA.Area.ownBonus", { bonus: `${own > 0 ? "+" : "\u2212"}${Math.abs(own)}` }) : ""].filter(Boolean).join(", ");
    rows.push({ token, cover: cover.level, hidden, ...result, ...(note ? { note } : {}) });
  }
  const A = key => game.i18n.localize(`SAGA.Area.${key}`);
  const line = r => `<tr><td>${escape(r.token.name)}</td><td class="${r.hit ? "hit" : "miss"}">${A(r.hit ? "hit" : "miss")}</td>
    <td>${A(`share.${r.share}`)}${r.reason ? ` <small>(${A(`reason.${r.reason}`)})</small>` : ""}${(r.hidden && (r.hidden !== "none")) ? ` <small>(${game.i18n.format(`SAGA.Concealment.card.${r.hidden}`, { penalty: SAGA.concealment[r.hidden] })})</small>` : ""}</td></tr>`;
  const html = `<p class="saga-banner">${A(`card.${area.kind}`)}</p>`
    + (rows.length ? `<table class="saga-area">${rows.map(line).join("")}</table>` : `<p class="saga-roll-notes">${A("nobody")}</p>`);
  return { html, targets: rows.map(r => ({ scene: scene.id, token: r.token.id, name: r.token.name, share: r.share, cover: r.cover, hit: !!r.hit, ...(r.note ? { note: r.note } : {}) })) };
}

/* -------------------------------------------- */
/*  Range                                       */
/* -------------------------------------------- */

/** A weapon that deals no damage of its own: nothing is written on it for damage, its other end, or stunning. */
export const bareWeapon = item => (item?.type === "weapon") && !item.system.damage && !item.system.damage2 && !item.system.stunDamage;
/** The weapons of a creature's that strike as its bare hands do: no damage of their own, something of theirs changes unarmed attacks, and they are on the body. */
export const wornOnHands = actor => (actor?.itemTypes?.weapon ?? []).filter(w => bareWeapon(w) && ["held", "worn", "carried"].includes(w.system.carry ?? "carried")
  && [...(w.system.modifiers ?? [])].some(m => [...(m.when ?? [])].includes("unarmed")));

/** Used itself, such a weapon is the bare hands it is worn on: the unarmed strike, with what the weapon brings to it. */
const strikeWith = (actor, item, { asClub = false, thrown = false } = {}) => (!asClub && !thrown && bareWeapon(item) && wornOnHands(actor).some(w => w.id === item.id)) ? (unarmedStrike(actor) ?? item) : item;

/** Such a weapon's hit sets off what follows that weapon (hazards.mjs), also a hit that a reroll or a Force Point made of a miss. */
async function bareHit(r, actor, them) {
  const weapon = (r?.actor ? fromUuidSync(r.actor) : actor)?.items?.get(r?.item ?? "");
  if ( !bareWeapon(weapon) || r?.areaIn ) return;
  const { ridersAfterDamage } = await import("./hazards.mjs");
  await ridersAfterDamage(r, them);
}

/** The distance between two points of the scene, in squares, counted the way the scene counts. */
function squaresBetween(a, b) {
  const measured = canvas.grid.measurePath([a, b]).distance;
  return Math.round(measured / (canvas.scene.grid.distance || 1));
}

const middleOf = token => { const sp = spaceOf(token); return { x: sp.x + (sp.w / 2), y: sp.y + (sp.h / 2) }; };

/**
 * What the weapon's range does to this attack. With a target and the attacker's token on the scene the
 * distance is measured; without, the player says which band it is.
 * @returns {{limits: number[], distance: number|null, band: string}|null}  null: the weapon has no range to check
 */
let shotAt = null;
function detectRange(actor, item, thrown = false, at = null) {
  const s = item?.system;
  if ( !(s?.ranged || thrown) || (s.area === "cone") ) return null;
  const limits = bandsOf(s, rangeLimits(s, SAGA.weaponRanges));
  if ( !limits ) return null;
  const from = attackerToken(actor);
  const target = at ?? [...game.user.targets][0]?.document;
  // (A shot that comes from somewhere else than its maker, a banked one: measured from there.)
  const distance = (from && target && canvas?.ready && (from.parent === target.parent)) ? squaresBetween((shotAt?.scene === target.parent.id) ? shotAt : middleOf(from), middleOf(target)) : null;
  const band = distance === null ? "pointBlank" : rangeBand(distance, limits, { accuracy: s.accuracy, easyShort: !!s.shortNoPenalty, penalties: penaltiesFor(s), lost: s.rangeBandsLost ?? 0 }).band;
  return { limits, distance, band };
}

/**
 * Whether a melee attack reaches its target: the creature's reach or the weapon's, whichever is longer,
 * against how many squares away the target's space is.
 * @returns {{reach: number, away: number|null, adjacent: boolean}}
 */
function detectReach(actor, item, at = null) {
  const reach = Math.max(actor.system.reach ?? SAGA.defaultReach, item?.system?.reach ?? 0);
  const from = attackerToken(actor);
  const target = at ?? [...game.user.targets][0]?.document;
  if ( !from || !target || (from.parent !== target.parent) ) return { reach, away: null, adjacent: false };
  const a = spaceOf(from), b = spaceOf(target), grid = from.parent.grid.size;
  // Squares between the two spaces, plus one: next to each other is 1 square away.
  const gap = Math.max(0, a.x - (b.x + b.w), b.x - (a.x + a.w), a.y - (b.y + b.h), b.y - (a.y + a.h));
  const away = Math.round(gap / grid) + 1;
  // Tiny or smaller: it attacks from inside its target's space (getting there provokes, as leaving any threatened square does).
  const sizes = Object.keys(SAGA.sizes), small = sizes.indexOf(actor.system.size) >= 0 && (sizes.indexOf(actor.system.size) <= sizes.indexOf("tiny"));
  if ( small && !(item?.system?.reach > 1) ) {
    const inside = (a.x < b.x + b.w - 1) && (b.x < a.x + a.w - 1) && (a.y < b.y + b.h - 1) && (b.y < a.y + a.h - 1);
    return { reach: 0, away: inside ? 0 : away, adjacent: inside, inside, small: true };
  }
  return { reach, away, adjacent: away <= 1 };
}

/**
 * Why an attack does not get as far as its target (the first creature targeted, or `at`): out of reach, or past what the weapon
 * or its stun setting reaches. "" when it does, and when the map does not tell. `band`: the range said in the window, where one was.
 */
export function tooFar(actor, item, { kind = "melee", thrown = false, stun = false, band = "", at = null } = {}) {
  // (A weapon the Force holds up is somewhere else than its user.)
  if ( item?.flags?.[ID]?.wieldedBy ) return "";
  if ( kind === "melee" ) {
    const m = detectReach(actor, item, at);
    return ((m.away !== null) && !m.small && (m.away > m.reach)) ? game.i18n.format("SAGA.Range.reachOut", m) : "";
  }
  const range = detectRange(actor, item, thrown, at);
  return ((range?.distance ?? null) === null) ? "" : (rangeChoice(range, band || range.band, { item, stun }).notes[0] ?? "");
}
/** Whether an attack with this weapon as it is fired takes in an area rather than the creature targeted. */
const overArea = (actor, item, firing) => !!item?.system.area || !!firing?.autofire || !!actor.system.rules?.has(item?.system.ranged ? "unitSplash" : "unitMelee");
/** An option that makes one attack at one creature of what would be an area (a burst): no area attack at all. */
export const atOne = picks => { const o = (picks ?? []).find(e => e.shape); return (o?.shape === "each") && ((o.shapeSize || 1) <= 1); };

/** What a card says of the weapon as it was used: what it cost the attack, and what stands against using it so. */
const saidOf = attack => [...(attack?.parts ?? []).map(([label, value]) => `${(value >= 0) ? "+" : "\u2212"}${Math.abs(value)} ${label}`), ...(attack?.warnings ?? [])];
/** How far off the target of a melee attack is, in words. */
const reachText = melee => game.i18n.format(`SAGA.Range.${(melee.away > melee.reach) ? "reachOut" : (melee.away === 1) ? "reachInOne" : "reachIn"}`, melee);
/** What the window says of how far the target is, with the weapon on this setting: a weapon set to stun reaches a set distance. */
function farText(range, item, stun) {
  const R = (key, data) => data ? game.i18n.format(`SAGA.Range.${key}`, data) : game.i18n.localize(`SAGA.Range.${key}`), distance = range.distance, reaches = item.system.stunRange;
  if ( !stun || !reaches ) return { text: (distance === null) ? R("unmeasured") : R((distance === 1) ? "measuredOne" : "measured", { distance }), warn: false };
  if ( distance === null ) return { text: R("stunReach", { range: reaches }), warn: false };
  return (distance > reaches) ? { text: R("beyondStun", { range: reaches, distance }), warn: true } : { text: R((distance === 1) ? "stunInOne" : "stunIn", { range: reaches, distance }), warn: false };
}

/** The dialog's reach section, for a melee attack. */
function reachFieldset(melee) {
  const R = (key, data) => data ? game.i18n.format(`SAGA.Range.${key}`, data) : game.i18n.localize(`SAGA.Range.${key}`);
  if ( melee.away === null ) return "";
  if ( melee.small ) return `<fieldset><legend>${R("reachTitle")}</legend><p class="hint${melee.inside ? "" : " warn"}">${escape(R(melee.inside ? "insideSpace" : "enterSpace"))}</p></fieldset>`;
  const line = reachText(melee);
  return `<fieldset><legend>${R("reachTitle")}</legend><p class="hint${(melee.away !== null) && (melee.away > melee.reach) ? " warn" : ""}">${escape(line)}</p></fieldset>`;
}

/** Whether its autofire penalty is lowered already: an autofire-only weapon braced, or something of its wielder's. */
const easedFire = (said, item) => (!!said?.brace && !item?.system.single) || ((item?.system.autofireEased ?? 0) > 0);
/** The circumstances of an attack that switch modifiers on by themselves: see SAGA.modifierWhen. */
function circumstances({ ranged, band, melee, range, cover = [], aim = false, firing = {}, area = null, twoWeapons = false, props = [], situation = null, said = null }) {
  const when = [...props];
  // What is known of the target, and what the dialog said (or, with no dialog, what was detected).
  if ( situation ) {
    when.push(...situation.fixed);
    const yes = key => said ? !!said[`sit.${key}`] : false;
    // Asked only when there is no target on the map to read them from.
    const asked = !!said;
    if ( asked ? yes("flanking") : situation.flanking ) when.push("flanking");
    if ( asked ? yes("targetFlatFooted") : situation.flatFooted ) when.push("targetFlatFooted");
    if ( asked ? yes("targetProne") : situation.prone ) when.push("targetProne");
    if ( said ? yes("targetUnaware") : situation.unaware ) when.push("targetUnaware");
    if ( ranged && (asked ? yes("intoMelee") : situation.intoMelee) ) when.push("intoMelee");
    if ( said ? yes("noAllyCloser") : situation.closest ) when.push("noAllyCloser");
    if ( situation.motion && (said ? yes("targetNotMoved") : situation.unmoved) ) when.push("targetNotMoved");
    const hidden = said ? (CONCEALMENT_LEVELS.includes(said.conceal) ? said.conceal : "none") : situation.conceal.level;
    if ( hidden === "concealment" ) when.push("targetConcealed");
    if ( hidden === "total" ) when.push("targetTotalConcealment");
    for ( const key of ["charge", "fullAttack", "opportunity", "grapple", "disarm", "aidAlly", "hinder", "coupDeGrace"] ) if ( yes(key) ) when.push(key);
  }
  if ( aim ) when.push("aim");
  if ( firing.autofire ) when.push("autofire");
  if ( firing.stun ) when.push("stun");
  if ( firing.autofire && said?.brace ) when.push("braced");
  if ( area ) when.push("area");
  if ( area?.same ) when.push("sameArea");
  if ( twoWeapons ) when.push("twoWeapons");
  // Cover that counts: aiming ignores it.
  if ( !aim && cover.some(c => ["cover", "improved"].includes(c.level)) ) when.push("cover");
  // (Given by creatures alone.)
  if ( !aim && cover.length && cover.every(c => c.soft && (c.level !== "none")) ) when.push("softCover");
  if ( ranged && band ) when.push(band === "pointBlank" ? "pointBlank" : "beyondPointBlank");
  if ( ranged && ["pointBlank", "short"].includes(band) ) when.push("shortOrCloser");
  // Next to the attacker: measured for a melee attack, or a ranged one at a distance of 1 square.
  if ( melee?.adjacent || (ranged && (range?.distance !== null) && (range?.distance !== undefined) && (range.distance <= 1)) ) when.push("adjacent");
  return when;
}

/** The dialog's range section. */
function rangeFieldset(range, item) {
  if ( !range ) return "";
  const R = (key, data) => data ? game.i18n.format(`SAGA.Range.${key}`, data) : game.i18n.localize(`SAGA.Range.${key}`);
  const s = item.system;
  const bands = [...SAGA.rangeBands, "beyond"];
  const label = (band, i) => band === "beyond" ? R("band.beyond")
    : (s.arc && (band === "pointBlank")) ? `${R("band.pointBlank")} (0-${range.limits[0]}): ${R("arcNoFire")}`
    : `${R(`band.${band}`)} (${i ? range.limits[i - 1] + 1 : 0}-${range.limits[i]}): ${bandPenalty(band, { accuracy: s.accuracy, easyShort: !!s.shortNoPenalty, penalties: penaltiesFor(s) }).penalty || R("noPenalty")}`;
  return `<fieldset><legend>${R("title")}</legend>
    <div class="cover-line"><span class="who">${range.distance === null ? R("unmeasured") : R((range.distance === 1) ? "measuredOne" : "measured", { distance: range.distance })}</span>
      <select name="band">${bands.map((band, i) => `<option value="${band}"${band === range.band ? " selected" : ""}>${escape(label(band, i))}</option>`).join("")}</select>
      ${s.accuracy ? `<small>${R(`accuracy.${s.accuracy}`)}</small>` : ""}
    </div></fieldset>`;
}

/**
 * The range adjustment of an attack as rollCheck takes it: a fixed penalty with its label, or a note.
 * @param {object} range     From detectRange
 * @param {string} band      The band chosen in the dialog
 * @param {object} o         { item, stun, aim, distance } - distance replaces the measured one (an area placed on the map)
 */
function rangeChoice(range, band, { item, stun, distance = null, aim = false }) {
  if ( !range ) return { fixed: [], notes: [], band: "" };
  const s = item.system;
  const R = (key, data) => data ? game.i18n.format(`SAGA.Range.${key}`, data) : game.i18n.localize(`SAGA.Range.${key}`);
  const measured = distance ?? range.distance;
  // On stun a weapon reaches a set distance and takes no range penalty.
  // (A stun range of 0: it stuns as far as it shoots, at the penalties of any shot.)
  if ( stun && (s.stunRange > 0) ) {
    return { fixed: [], band: "pointBlank", notes: ((measured !== null) && (measured > s.stunRange)) ? [R("beyondStun", { range: s.stunRange, distance: measured })] : [] };
  }
  // A distance measured after the dialog (an area placed on the map) decides the band.
  const result = (distance !== null) ? rangeBand(distance, range.limits, { accuracy: s.accuracy, easyShort: !!s.shortNoPenalty, penalties: penaltiesFor(s, aim), lost: s.rangeBandsLost ?? 0 })
    : bandPenalty(band || range.band, { accuracy: s.accuracy, easyShort: !!s.shortNoPenalty, penalties: penaltiesFor(s, aim) });
  const where = measured === null ? R(`band.${result.band}`) : R((result.band === "beyond") ? "beyondAt" : "at", { band: R(`band.${result.band}`), distance: measured });
  if ( s.arc && (result.band === "pointBlank") ) return { fixed: [], band: result.band, notes: [R("tooClose", { where })] };
  if ( result.band === "beyond" ) return { fixed: [], band: result.band, notes: [R("outOfRange", { where })] };
  return { fixed: result.penalty ? [{ value: result.penalty, label: where, range: true }] : [], notes: [], band: result.band };
}

/**
 * What can be told about the target of an attack and how it stands to the attacker: the first creature
 * targeted. Some of it the player may correct in the dialog (see situationFieldset).
 * @returns {{flanking: boolean, flatFooted: boolean, prone: boolean, fixed: string[]}}
 */
function detectSituation(actor, melee) {
  const from = attackerToken(actor);
  const target = [...game.user.targets][0]?.document;
  const them = target?.actor;
  const fixed = [];
  let allyCounts = null, closest = false;
  let conceal = { level: "none", why: "", detected: false };
  const motion = (actor.system.sensed ?? []).some(sense => sense.kind === "motionVision");
  let unmoved = false;
  const combat = fightOf(actor) ?? (game.combat?.started ? game.combat : null);
  // On the attacker's own turn: whether their token has moved since it began (see onTokenMove).
  const mine = combat?.combatants.find(c => c.actor === actor);
  if ( mine && (combat.combatant === mine) ) fixed.push(mine.getFlag(ID, "moved") ? "moved" : "notMoved", ...travelOf(mine));
  // (The first round in which everybody acts: after a surprise round, that is the second.)
  const opening = combat?.combatants.some(c => c.getFlag(ID, "aware") === false) ? 2 : 1;
  if ( combat?.getFlag(ID, "surprise") || (combat && (combat.round === opening) && actor.system.rules?.has("firstRoundSurprise") && (mine?.getFlag(ID, "aware") !== false)) ) fixed.push("surpriseRound");
  // Its own hit points: at half or fewer, below half.
  const own = actor.system.hp;
  if ( own?.max && (own.value <= own.max / 2) ) fixed.push("meHalfHp");
  if ( own?.max && (own.value < own.max / 2) ) fixed.push("meBelowHalf");
  if ( from && from.parent.tokens.some(t => t.actor && (t !== from) && !t.hidden && (t.disposition !== from.disposition) && !t.actor.system.helpless && flankedBy(t, from)) ) fixed.push("meFlanked");
  if ( from && target && (from.parent === target.parent) && flankedBy(target, from) ) fixed.push("targetFlanksMe");
  if ( from && outsideZones(from) ) fixed.push("outsideZone");
  if ( them ) {
    const ts = them.system, sizes = Object.keys(SAGA.sizes);
    fixed.push(...recentCircumstances(actor, them));
    // Its movement this turn let this attacker strike (threat.mjs keeps who was told of it): an attack of opportunity now is one for that.
    const moved = combat ? entryFor(combat, them) : null, told = moved?.getFlag(ID, "provoked");
    if ( told && from && target && (told.stamp === `${combat.round}.${combat.turn}`) && (told.ids ?? []).includes((moved.tokenId === target.id) ? from.id : `${target.id}:${from.id}`) ) fixed.push("provokedByMove");
    if ( them.token?.flags?.[ID]?.thing ) fixed.push("targetObject");
    if ( ts.condition > 0 ) fixed.push("targetConditionDown");
    if ( ts.hp && (ts.hp.value < ts.hp.max) ) fixed.push("targetHurt");
    if ( ts.hp && (ts.hp.value <= ts.hp.max / 2) ) fixed.push("targetHalfHp");
    if ( (ts.darkSideTargeted ?? ts.darkSide) > 0 ) fixed.push("targetDarkSide");
    fixed.push(...classKeys(them));
    if ( them.statuses?.has("grabbed") || them.statuses?.has("grappled") ) fixed.push("targetGrappled");
    if ( ts.hands?.twoHanded ) fixed.push("targetTwoHanded");
    const theirs = sizes.indexOf(ts.size), own = sizes.indexOf(actor.system.size);
    if ( (theirs >= 0) && (own >= 0) && (theirs !== own) ) fixed.push(theirs > own ? "targetLarger" : "targetSmaller");
    if ( (theirs >= 0) && (theirs >= sizes.indexOf("huge")) ) fixed.push("targetHuge");
    if ( them.system.noConstitution || them.system.hasDroidSystems ) fixed.push("targetDroid");
    if ( them.type === "vehicle" ) fixed.push("targetVehicle");
    if ( them.system.rules?.has("forceSensitivity") ) fixed.push("targetForce");
    if ( them.system.helpless || them.statuses?.has("unconscious") ) fixed.push("targetHelpless");
    // The first attack on it this round.
    const round = combat ? `${combat.id}.${combat.round}` : "";
    if ( !round || !game.messages.contents.slice(-60).some(m => { const r = m.flags?.[ID]?.roll; return r && (r.round === round) && (r.actor === actor.uuid) && (r.verdict?.target === them.uuid); }) ) fixed.push("firstOnTarget");
    // It has not yet had a turn in this combat: the first round, with its turn still to come.
    const place = combat ? combat.turns.findIndex(c => c.actor === them) : -1;
    if ( combat && (place >= 0) && !combat.turns[place].getFlag(ID, "acted") ) fixed.push("targetNotActed");
    // It has made no attack in this combat (see markAttacked).
    if ( combat && (place >= 0) && !combat.turns[place].getFlag(ID, "attacked") ) fixed.push("targetNotAttacked");
    // An attacker that sees only movement: whether the target has moved in the last round (see onTokenMove).
    if ( motion && combat && (place >= 0) ) unmoved = stoodStill(combat.turns[place].getFlag(ID, "movedRound") ?? null, combat.round);
  }
  if ( from ) {
    const allies = alliesNear(from, target ?? null);
    allyCounts = allies.counts;
    // Followers with a ranged weapon in hand who can see the target: what some of their leader's actions are worth.
    allyCounts.targetDamagedByAlly = them ? (recentCircumstances(actor, them).helpers ?? 0) : 0;
    allyCounts.followerArmed = target ? armedInSight(followersOf(actor), target).length : 0;
    if ( allyCounts.followerArmed ) fixed.push("followerArmed");
    closest = !!target && (allies.closer === 0);
    // Concealment is between two creatures: what the target has from the attacker, and the other way round.
    if ( target && (target.parent === from.parent) ) {
      const found = concealmentForTokens(from, target, { melee });
      conceal = { level: found.level, why: found.why.join(", "), detected: true };
      if ( concealmentForTokens(target, from, { melee }).level !== "none" ) fixed.push("concealedFromTarget");
    }
    if ( target && (target.parent === from.parent) && besideWall(actor, from) && coverForTokens(target, from).reasons.some(x => !x.startsWith("creature:")) ) fixed.push("meCovered");
    if ( allies.nearAttacker ) fixed.push("allyAdjacent");
    if ( allies.nearTarget ) fixed.push("allyNearTarget");
    if ( allies.counts.allyBoth ) fixed.push("allyBoth");
  }
  const guarded = !!((target?.actor?.type === "vehicle") ? pilotOf(target.actor) : target?.actor)?.system?.rules?.has("noFlank");
  const flanking = !!((melee || (from && target && flanksFromAfar(from, target))) && from && target && !guarded && !backed(target) && flankedBy(from, target));
  // Flanked by one who knows how, or pressed by the attacker and two friends beside it: flat-footed to this attacker.
  const beside = !!(from && target && (from.parent === target.parent) && (squaresApart(spaceOf(from), spaceOf(target), from.parent.grid.size) <= 1));
  const pressed = !!them && !guarded && ((!!actor.system.rules?.has("flankersFlat") && flanking) || (!!actor.system.rules?.has("crowdFlat") && beside && ((allyCounts?.allyNearTarget ?? 0) >= 2)));
  return {
    flanking,
    flatFooted: !!(them?.statuses?.has("flatFooted") || them?.system.helpless || flatFootedTo(them, actor) || pressed),
    prone: !!them?.statuses?.has("prone"),
    // A target on the map: its state and where the allies stand are read, not asked.
    targeted: !!them && !!from,
    intoMelee: !melee && fixed.includes("allyNearTarget"),
    // It cannot know the attacker is there: the attacker's token is hidden, or the attacker is invisible.
    // Or it was caught unaware when the fight began, and this is still the surprise round.
    unaware: !!(from?.hidden || actor.statuses?.has("invisible") || (them && unawareNow(combat, them))),
    conceal,
    motion, unmoved,
    allies: allyCounts,
    // No ally stands nearer the target than the attacker.
    closest,
    fixed
  };
}

/** Whether someone beside a creature (or itself, with a friend beside it) lets nobody gain from flanking it. */
function backed(target) {
  const g = target.parent.grid.size, friends = target.parent.tokens.filter(t => (t !== target) && t.actor && !t.hidden && (t.disposition === target.disposition) && !t.actor.system.helpless && !t.actor.statuses?.has("dead") && (squaresApart(spaceOf(t), spaceOf(target), g) <= 1));
  return friends.length > 0 && (!!target.actor?.system.rules?.has("watchesBacks") || friends.some(t => t.actor.system.rules?.has("watchesBacks")));
}

/** The duration of an effect that lasts until the end of its maker's next turn. */
async function lastsToTurnEnd(actor, until = "turnEnd") {
  const { EFFECT_DURATIONS, startFor } = await import("./effects.mjs"), combat = game.combat?.started ? game.combat : null, mine = combat?.getCombatantsByActor(actor)[0];
  return { duration: { ...EFFECT_DURATIONS[(until === "turnStart") ? "round" : "turnEnd"] }, ...(mine ? { start: startFor(combat, mine) } : {}) };
}

/**
 * The heavier penalty a helper's talents put on an enemy they suppress (aid.hinder), and how long it lasts. Each such line takes the
 * place of the usual -2, so the largest counts and they never add up; it lasts as that line says (until), to the end of the helper's
 * next turn when nothing is said, and the longer of two equal ones holds.
 */
export function heavyHinder(modifiers) {
  const lines = [...(modifiers?.reminders ?? []).filter(r => (r.target === "aid.hinder") && (r.value > 0)).map(r => ({ value: r.value, until: r.until || "turnEnd" })),
    ...((modifiers?.totals?.["aid.hinder"] > 0) ? [{ value: modifiers.totals["aid.hinder"], until: "turnEnd" }] : [])];
  const value = Math.max(0, ...lines.map(l => l.value));
  return { value, until: !value ? "" : lines.some(l => (l.value === value) && (l.until === "turnEnd")) ? "turnEnd" : "turnStart" };
}

/** Help with an attack came off: a friend is better against that creature on their next attack, or that creature worse on its own. */
async function helpAttack(actor, how, at, card = null) {
  // Aid for a friend's attack is something that friend's enemies may answer (and make fail: see applyToCard).
  if ( (how === "aidAlly") && card ) { const mine = attackerToken(actor), T = await import("./triggers.mjs");
    for ( const t of mine?.parent?.tokens ?? [] ) if ( t.actor && (t !== mine) && !t.hidden && (t.disposition !== mine.disposition) ) for ( const who of T.listenersOf(t) ) T.tell(who, actor, ["foeCheck"], { tags: ["aid-another", "Aid Another", "attack"], total: card.flags?.[ID]?.roll?.total ?? 0, dc: SAGA.aidDefense, message: card.id }); }
  // (What the helper adds to the +2 they give a friend; a part with a type is a line of its own, so the friend's own bonus of that type does not add to it.)
  const { pickTarget, aidGiven } = await import("./effects.mjs"), name = game.i18n.localize(`SAGA.Situation.short.${how}`);
  if ( (how === "hinder") && at?.actor ) { const last = game.messages.contents.toReversed().find(m => (m.flags?.[ID]?.roll?.actor === actor.uuid) && (m.flags[ID].roll.verdict?.kind === "help")), t = last?.flags[ID].roll.total ?? 0;
    import("./triggers.mjs").then(T => T.tell(actor, at.actor, ["useSuccess"], { tags: ["hinder", ...((t > (at.actor.system.defenses?.will?.total ?? Infinity)) ? ["hinder-will"] : [])], total: t })); }
  const whom = (how === "hinder") ? at : await pickTarget(actor, game.i18n.localize("SAGA.Situation.helpWhom"));
  if ( !whom?.actor ) return;
  // (Made to fail while its friend was being picked: nothing is given.)
  const stands = card ? game.messages.get(card.id)?.flags?.[ID]?.roll : null;
  if ( stands?.helpUndone ) return;
  // (A friend whose allies cannot aid it, Cast Suspicion: a player is refused, the GM told.)
  if ( (how === "aidAlly") && whom.actor.system.rules?.has("cannotBeAided") ) { ui.notifications.warn(game.i18n.format("SAGA.Situation.cannotBeAided", { name: whom.name ?? whom.actor.name })); if ( !game.user.isGM ) return; }
  const given = aidGiven(actor, ["attack"], whom.actor), amount = SAGA.aidBonus + given.plain;
  // Something of the helper's makes hindering an enemy worse, and last to the end of their next turn.
  const hindered = (how === "hinder") ? heavyHinder(actor.system.modifiers) : { value: 0 }, heavy = hindered.value, lasting = heavy ? await lastsToTurnEnd(actor, hindered.until) : {};
  // Damage added for a friend who carries an effect of the helper's (the one named on the modifier).
  // (One that is the helper's to choose, a line with `confirm` ticked in the attack window with "Help an ally": by the card's sources. Its
  // `allyWithin` is how near the friend must be: farther, a player's is left out and the GM is told.)
  const took = new Set((stands?.sources ?? []).map(String)), mine = attackerToken(actor), wd = whom.document ?? whom;
  const near = r => { if ( !(r.allyWithin > 0) || !mine || (mine.parent !== wd.parent) || (squaresApart(spaceOf(mine), spaceOf(wd), mine.parent.grid.size) <= r.allyWithin) ) return true;
    ui.notifications.warn(game.i18n.format("SAGA.Situation.aidTooFar", { source: r.source, name: whom.name ?? whom.actor.name, n: r.allyWithin })); return game.user.isGM; };
  const more = (how === "aidAlly") ? (actor.system.modifiers?.reminders ?? []).filter(r => (r.target === "aid.damage") && (r.confirm ? (took.has(r.source) && near(r)) : whom.actor.effects.some(e => e.active && (e.flags?.[ID]?.fromActor === actor.uuid) && [...(r.onlyFor ?? [])].some(name => name.toLowerCase() === String(e.flags[ID].of ?? "").toLowerCase()))))
    .map(r => ({ target: "damage.all", value: r.value, formula: "", type: "", condition: "", group: "", useSkill: "", ...(at ? { versus: at.actor.uuid } : {}) })) : [];
  const doc = whom.document ?? whom, mod = { target: "attack.all", value: (how === "hinder") ? -(heavy || SAGA.aidBonus) : amount, formula: "", type: "", condition: "", group: "", useSkill: "" };
  const typedLines = (how === "aidAlly") ? Object.entries(given.typed).map(([type, value]) => ({ ...mod, value, type, ...(at ? { versus: at.actor.uuid } : {}) })) : [];
  await relay("applyEffects", { keep: true, tempHp: null, targets: [{ scene: doc.parent.id, token: doc.id, steps: 0,
    data: { name, img: "icons/svg/sword.svg", origin: actor.uuid, description: "", ...lasting, flags: { [ID]: { helpOf: card?.id ?? "", fromActor: actor.uuid, rules: [], endsOn: heavy ? "" : "attack", modifiers: [...more, (how === "aidAlly" && at) ? { ...mod, versus: at.actor.uuid } : mod, ...typedLines, ...(((how === "aidAlly") && ((actor.system.modifiers?.totals?.["aid.barrage"] ?? 0) > 0)) ? [{ target: "damage.all", value: 0, marginDice: 1, formula: "", type: "", condition: "", group: "", useSkill: "", ...(at ? { versus: at.actor.uuid } : {}) }] : [])] } } } }] });
}

/** The dialog's section for what kind of attack this is and how the target stands. Each line is a circumstance modifiers can be tied to. */
function situationFieldset(situation, kind, used = null, bare = false) {
  const rel = key => !used || used.has(key);
  const T = key => game.i18n.localize(`SAGA.Situation.${key}`);
  // What only the player can say (a charge, a full attack) is a button pressed in or not.
  const pill = name => `<label class="saga-pill" data-tooltip="${escape(T(name))}"><input type="checkbox" name="sit.${name}"><span>${escape(T(`short.${name}`))}</span></label>`;
  const tick = (name, on) => rel(name) ? `<label class="saga-tick"><input type="checkbox" name="sit.${name}"${on ? " checked" : ""}><span>${T(name)}</span></label>` : "";
  const pills = [...(kind === "melee" ? ["charge"] : []), "fullAttack", "opportunity", ...(kind === "melee" ? ["grapple", "disarm"] : []), ...(SAGA.options?.maiming ? ["maim"] : [])];
  // What was read off the map is said in a line. It is asked about only where the map cannot tell, and
  // that is folded away: every answer starts as what was detected.
  const known = [
    ...(situation.targeted ? [["flanking", (kind === "melee") && situation.flanking], ["targetFlatFooted", situation.flatFooted], ["targetProne", situation.prone],
      ["targetHelpless", situation.fixed.includes("targetHelpless")], ["intoMelee", (kind === "ranged") && situation.intoMelee]] : []),
    ["targetUnaware", situation.unaware], ["noAllyCloser", situation.closest], ["targetNotMoved", situation.motion && situation.unmoved]
  ].filter(([key, on]) => on && rel(key)).map(([key]) => T(`short.${key}`));
  if ( situation.conceal.detected && (situation.conceal.level !== "none") ) known.push(`${game.i18n.localize(`SAGA.Concealment.level.${situation.conceal.level}`)}${situation.conceal.why ? ` (${situation.conceal.why})` : ""}`);
  const line = situation.targeted
    ? (known.length ? `<p class="saga-known">${known.map(k => `<span>${escape(k)}</span>`).join("")}</p>` : `<p class="hint">${T("nothingSpecial")}</p>`)
    : `<p class="hint">${T("noTarget")}</p>`;
  // With a target on the map its own state is read and not asked; without one, it may be said by hand.
  const byHand = `${kind === "melee" ? tick("flanking", situation.flanking) : ""}${tick("targetFlatFooted", situation.flatFooted)}${tick("targetProne", situation.prone)}${kind === "ranged" ? tick("intoMelee", situation.intoMelee) : ""}`;
  return `${bare ? `<div class="group"><h4>${T("title")}</h4>` : `<fieldset class="saga-sit"><legend>${T("title")}</legend>`}
    ${bare ? "" : `<div class="saga-pills">${pills.map(pill).join("")}</div>`}
    ${line}
    <details class="saga-byhand"><summary>${T(situation.targeted ? "adjust" : "byHand")}</summary>
      ${byHand}${tick("targetUnaware", situation.unaware)}${tick("noAllyCloser", situation.closest)}${situation.motion ? tick("targetNotMoved", situation.unmoved) : ""}
      <div class="cover-line"><span class="who">${T("concealment")}</span>
        <select name="conceal">${CONCEALMENT_LEVELS.map(level => `<option value="${level}"${level === situation.conceal.level ? " selected" : ""}>${game.i18n.localize(`SAGA.Concealment.level.${level}`)}</option>`).join("")}</select></div>
    </details>
  ${bare ? "</div>" : "</fieldset>"}`;
}

/**
 * For a Perception check: the concealment of the creature the user is targeting, from the one checking.
 * @returns {{level: string, why: string, detected: boolean}|null}  null when the check is not Perception
 */
function detectNotice(actor, targets) {
  const found = concealedFrom(actor, targets), from = attackerToken(actor), target = [...game.user.targets][0]?.document;
  // (Cover hides it as much as concealment does, and the worse of the two counts; a scent goes round either.)
  if ( !found?.detected || found.auto || (found.by === "scent") || !from || !target ) return found;
  const cover = coverForTokens(from, target).level, behind = (cover === "total") ? "total" : ((cover ?? "none") === "none") ? "none" : "concealment";
  if ( CONCEALMENT_LEVELS.indexOf(behind) <= CONCEALMENT_LEVELS.indexOf(found.level) ) return found;
  return { ...found, level: behind, why: game.i18n.localize(`SAGA.Concealment.byCover.${cover}`) };
}
function concealedFrom(actor, targets) {
  if ( !targets.includes("skill.perception") ) return null;
  const from = attackerToken(actor), target = [...game.user.targets][0]?.document;
  if ( !from || !target || (from.parent !== target.parent) ) return { level: "none", why: "", detected: false };
  const found = concealmentForTokens(from, target);
  // Senses other than sight: smell and warmth make nothing of concealment up close, and tremors need no check.
  const sense = noticeWith({ senses: actor.system.sensed ?? [], level: found.level, distance: found.distance, grounded: onGround(target) });
  if ( !sense.by && (found.level !== "none") && actor.system.rules?.has("perceiveConcealed") ) {
    return { level: "none", detected: true, why: game.i18n.localize("SAGA.Sense.noticeRule") };
  }
  if ( !sense.by && (found.level !== "none") && (found.distance <= (actor.system.modifiers?.totals?.["notice.within"] ?? 0)) ) return { level: "none", detected: true, why: game.i18n.localize("SAGA.Sense.noticeRule") };
  if ( sense.by ) {
    return { level: sense.level, detected: true, auto: sense.auto, by: sense.by,
      why: game.i18n.format(`SAGA.Sense.${sense.auto ? "noticeAuto" : "noticeBy"}`, { sense: game.i18n.localize(`SAGA.Sense.${sense.by}`), distance: found.distance }) };
  }
  return { level: found.level, why: found.why.join(", "), detected: true };
}

/** The dialog's section for it. */
function noticeFieldset(notice) {
  const L = key => game.i18n.localize(`SAGA.Concealment.${key}`);
  return `<fieldset><legend>${L("noticeTitle")}</legend><div class="cover-line"><span class="who">${L("hiddenBy")}</span>
      <select name="notice">${CONCEALMENT_LEVELS.map(level => `<option value="${level}"${level === notice.level ? " selected" : ""}>${L(`hidden.${level}`)}${SAGA.concealmentNotice[level] ? ` (${SAGA.concealmentNotice[level]})` : ""}</option>`).join("")}</select>
      <small>${escape(notice.detected ? (notice.why || L("detectedNone")) : game.i18n.localize("SAGA.Cover.notDetected"))}</small>
    </div></fieldset>`;
}

/** What it costs the check, as rollCheck takes fixed adjustments. */
function noticeFixed(level, why) {
  const penalty = SAGA.concealmentNotice[level];
  return penalty ? [{ value: penalty, label: game.i18n.localize(`SAGA.Concealment.notice.${level}`) + (why ? ` (${why})` : "") }] : [];
}

/** The skill a check is of, from what it counts as: "skill.useTheForce" -> "useTheForce". */
const skillOf = targets => (targets.find(t => t.startsWith("skill.") && !["skill.all"].includes(t)) ?? "").slice(6);

/**
 * The dialog's section for a skill used on a creature: which of its defenses the check is set against,
 * and the kinds of effect this is, which its defenses may be better or worse against.
 */
function versusFieldset(targets, forUse = null) {
  // (One that says it is set against nothing has nothing to do with whoever happens to be targeted.)
  if ( (forUse === false) || (forUse === "") || (game.user.targets.size !== 1) ) return "";
  const skill = skillOf(targets);
  // (A place in the order is set against nobody.)
  if ( !skill || ((skill === "initiative") && !forUse) ) return "";
  const V = key => game.i18n.localize(`SAGA.Versus.${key}`);
  // A use of the skill says which defense it is set against; a plain check has the skill's usual one.
  const usual = (forUse !== null && forUse !== undefined) ? (forUse || "") : (SAGA.skillVersus[skill] ?? "");
  const defenses = ["", "reflex", "fortitude", "will"];
  return `<fieldset><legend>${escape(game.i18n.format("SAGA.Versus.title", { name: [...game.user.targets][0].name }))}</legend>
    <div class="cover-line"><span class="who">${V("defense")}</span>
      <select name="versus">${defenses.map(key => `<option value="${key}"${key === usual ? " selected" : ""}>${key ? game.i18n.localize(`SAGA.Defense.${key}`) : V("none")}</option>`).join("")}</select></div>
    <details><summary>${V("kinds")}</summary><div class="saga-kinds">${SAGA.effectKinds.map(kind => `<label class="saga-tick"><input type="checkbox" name="kind.${kind}"${kind === skill ? " checked" : ""}><span>${game.i18n.localize(`SAGA.EffectKind.${kind}`)}</span></label>`).join("")}</div></details>
  </fieldset>`;
}

/** The dialog's cover section: one line per target, and the choice to aim. */
function coverFieldset(covers, kind, bare = false) {
  const C = key => game.i18n.localize(`SAGA.Cover.${key}`);
  // Cover read off the map is said in a line; the choice itself is folded away, set to what was read.
  const said = covers.filter(c => c.detected).map(c => `<span>${escape(c.name || C("theTarget"))}: ${escape(c.level === "none" ? C("saidNone") : `${C(`option.${c.level}`)}${c.why ? ` (${c.why})` : ""}`)}</span>`);
  const rows = covers.map((c, i) => `<div class="cover-line">
      <span class="who">${escape(c.name || C("theTarget"))}</span>
      <select name="cover.${i}">${COVER_LEVELS.map(level => `<option value="${level}"${level === c.level ? " selected" : ""}>${C(`option.${level}`)}</option>`).join("")}</select>
    </div>`).join("");
  const aim = ((kind === "ranged") && !bare) ? `<div class="saga-pills"><label class="saga-pill" data-tooltip="${escape(C("aimHint"))}"><input type="checkbox" name="aim"><span>${C("aim")}</span></label></div>` : "";
  if ( !rows && !aim ) return "";
  return `${bare ? `<div class="group"><h4>${C("title")}</h4>` : `<fieldset class="cover saga-sit"><legend>${C("title")}</legend>`}
    ${aim}${said.length ? `<p class="saga-known">${said.join("")}</p>` : ""}
    ${rows ? `<details class="saga-byhand"><summary>${C(said.length ? "adjust" : "byHand")}</summary>${rows}</details>` : ""}
  ${bare ? "</div>" : "</fieldset>"}`;
}

/** Roll a weapon's damage. A critical hit doubles it. */
export async function rollWeaponDamage(actor, item, { crit = false, asClub = false, aimed = false, area = null, stun = false, second = false, damageType = "", thrown = false, when = [], sources = [], distance = null, allies = null, maim = false, carried = [], into = null, tags = [], fixed = null } = {}) {
  // (An attack made so as to deal no damage has none to roll.)
  if ( into?.flags?.[ID]?.roll?.noDamage ) return null;
  if ( !into && !asClub && isOut(item) ) { warnOut(item); if ( !game.user.isGM ) return null; }
  item = strikeWith(actor, item, { asClub, thrown });
  // (What is known of the one creature aimed at: damage reduction of its own, a Shield Rating that is up.)
  const aim1 = (game.user.targets.size === 1) ? [...game.user.targets][0].actor?.system : null;
  const facing = aim1 ? [...((((aim1.reductions ?? []).some(x => x.value > 0)) || (aim1.dr > 0)) ? ["targetHasDr"] : []), ...(((aim1.shield?.rating ?? 0) > 0) ? ["targetShielded"] : [])] : [];
  const context = { ...rollContext(actor), tags, when: [...(aimed ? ["aim"] : []), ...when, ...facing], sources: new Set(sources), riders: new Set(sources), distance, allies };
  // An option chosen in place of what other items add to the damage: their lines are left out of it.
  const reminders0 = actor.system.modifiers.reminders, instead = new Set(reminders0.filter(r => sources.includes(r.source) && r.insteadOf?.length).flatMap(r => r.insteadOf.map(n => String(n).trim().toLowerCase())));
  if ( instead.size ) actor.system.modifiers = { ...actor.system.modifiers, reminders: reminders0.filter(r => !(instead.has(String(r.source).trim().toLowerCase()) && String(r.target).startsWith("damage."))) };
  try {
  const w = weaponNumbers(actor, item, context, { asClub, thrown });
  // What a critical hit with this weapon sets off: its lines for the card, and the dice they add (a crystal's die more: once the damage is doubled
  // where the line says so; those of a type of their own are rolled apart).
  const critSet = crit ? rollModifiers(actor.system.modifiers.reminders, [`damage.${w.damageKind}`], w.group, { ...context, when: [...new Set([...context.when, ...w.props])], weaponNames: w.names, triggers: ["crit"] }) : null;
  const critTyped = (critSet?.setOff ?? []).filter(d => d.type);
  for ( const d of critSet?.setOff ?? [] ) if ( !d.type ) { w.damageDice += d.dice; if ( d.late ) w.damageLate = (w.damageLate ?? 0) + d.dice;
    // (A number it adds on a critical hit, before the doubling: a Strength bonus counted once more.)
    if ( d.bonus ) { w.damage += d.bonus; w.damageNotes = [...w.damageNotes, `${d.source}: ${d.bonus > 0 ? "+" : ""}${d.bonus}`]; } }
  // What the attack used up (a power that readied this one strike) still counts for its damage.
  if ( carried.length ) {
    const col = collectModifiers(carried.map(c => ({ name: c.name, system: { modifiers: c.modifiers } })));
    const more = rollModifiers(col.reminders, [`damage.${w.damageKind}`], w.group, { ...context, when: [...new Set([...context.when, ...w.props])], weaponNames: w.names });
    w.damage += (col.totals[`damage.${w.damageKind}`] ?? 0) + more.bonus;
    w.damageDice += more.dice; w.damageLate += more.late ?? 0;
    w.damageExtra = [...(w.damageExtra ?? []), ...more.extra];
    w.damageNotes = [...w.damageNotes, ...carried.map(c => c.name)];
  }
  // Each who helped with it so is worth a die for every 3 it beat its target by, up to their number and to 5.
  const helped = carried.reduce((n, c) => n + c.modifiers.reduce((s, m) => s + (m.marginDice ?? 0), 0), 0), onCard = into?.flags?.[ID]?.roll;
  if ( helped && (onCard?.verdict?.kind === "attack") ) w.damageDice += Math.max(0, Math.min(5, helped, Math.floor((onCard.total - onCard.verdict.defense) / 3)));
  // Against a target an enemy craft's tactic lays open, and for one whose own side's craft lets it ignore a vehicle's armor.
  const only = (game.user.targets.size === 1) ? [...game.user.targets][0].actor : null;
  if ( only ) {
    const exposed = againstMe(only, actor, [...context.when, ...w.props, ...(only.system.hasDroidSystems ? ["targetDroid"] : [])]);
    w.damage += exposed.damage; w.damageDice += exposed.dice;
    if ( (only.type === "vehicle") && under(actor, "ignoresReduction") ) w.ignoreDR = true;
    if ( only.token?.flags?.[ID]?.thing && under(actor, "breaksObjects") ) w.ignoreDR = true;
  }
  // A primed shot: its extra dice, this once.
  if ( item?.getFlag?.(ID, "primedShot") ) { w.damageDice += item.system.primeDice || 1; w.damageNotes = [...w.damageNotes, game.i18n.localize("SAGA.Item.PrimedShot")]; if ( item.isOwner ) await item.unsetFlag(ID, "primedShot"); }
  // Extra dice its wielder's feats and talents give, given up for something else: asked as the damage is rolled.
  let gaveUp = null;
  if ( only && !area?.length && (fixed === null) && actor.items.some(i => (i.system.effects ?? []).some(e => e.givesDice)) ) {
    const U = await import("./duel.mjs"), giver = U.giverOf(actor), theirs = actor.system.modifiers.reminders.filter(r => !r.item || ["feat", "talent"].includes(actor.items.get(r.item)?.type ?? "feat"));
    const own = giver ? rollModifiers(theirs, [`damage.${w.damageKind}`], w.group, { ...context, when: [...new Set([...context.when, ...w.props])], weaponNames: w.names }) : { dice: 0, extra: [] };
    const most = Math.min(U.countDice(own.dice, own.extra), U.countDice(w.damageDice, w.damageExtra ?? [])), n = most ? await U.askDice(giver.item, most) : 0;
    if ( n ) { const left = U.withoutDice(n, w.damageDice, w.damageExtra ?? []); w.damageDice = left.dice; w.damageLate = Math.min(w.damageLate ?? 0, Math.max(0, left.dice)); w.damageExtra = left.extra; gaveUp = { [giver.item.name]: n }; w.damageNotes = [...w.damageNotes, game.i18n.format((n === 1) ? "SAGA.Duel.gaveUpOne" : "SAGA.Duel.gaveUp", { what: giver.item.name, n })]; }
  }
  // "The other weapon's damage": the base dice of the other weapon of its kind in hand.
  if ( (w.damageExtra ?? []).includes("@otherWeapon") ) {
    const other = (actor.itemTypes.weapon ?? []).find(o => (o.id !== item.id) && (o.system.carry === "held") && !o.system.ranged && (!!o.system.lightsaber === !!item.system.lightsaber));
    w.damageExtra = w.damageExtra.map(part => (part === "@otherWeapon") ? (other?.system.damage ?? "") : part).filter(Boolean);
  }
  if ( !foundry.dice.Roll.validate((stun && item.system.stunDamage) ? item.system.stunDamage : w.formula) ) {
    return ui.notifications.warn(game.i18n.format("SAGA.Roll.NoDamage", { weapon: item.name }));
  }
  // What else of the wielder's bears on this damage: what it ignores, what multiplies it.
  const bare = { ...context, when: [...new Set([...context.when, ...w.props, ...([...(game.user.targets ?? [])].some(t => t.actor?.type === "vehicle") ? ["targetVehicle"] : [])])], weaponNames: w.names };
  const lent = carried.length ? collectModifiers(carried.map(c => ({ name: c.name, system: { modifiers: c.modifiers } }))) : null;
  const less = key => (actor.system.modifiers.totals?.[key] ?? 0) + rollModifiers(actor.system.modifiers.reminders, [key], w.group, bare).bonus
    + (lent ? (lent.totals[key] ?? 0) + rollModifiers(lent.reminders, [key], w.group, bare).bonus : 0);
  // On stun the weapon deals its stun damage, which is its normal damage unless it has one of its own.
  let dice = addDice((stun && item.system.stunDamage) ? item.system.stunDamage : ((second && item.system.damage2) ? item.system.damage2 : w.formula), w.damageDice - (crit ? w.damageLate : 0));
  // The damage types this hit deals, for damage reduction that some types get past.
  const sy = item.system;
  // (The other end of a weapon may deal damage of a type of its own: a club's.)
  const types = asClub ? ["bludgeoning"] : stun ? ["stun"] : [
    ...((second && sy.damage2 && sy.damage2Type) ? [sy.damage2Type] : (sy.damageTypeMode === "or") ? [damageType || sy.damageType] : [sy.damageType, ...(sy.damageTypeMode === "and" ? [sy.damageTypeAlt] : [])]),
    ...(sy.ion ? ["ion"] : []),
    // (What the weapon is tagged as: damage reduction against blasters alone goes by it.)
    ...[...(sy.tags ?? [])].map(tag => `tag:${String(tag).trim().toLowerCase()}`)].filter((type, i, all) => type && (all.indexOf(type) === i));
  // A target that takes more dice from these types (Sonic Vulnerability): one target only.
  const weak = only ? (only.system.modifiers?.moreDice ?? []).filter(x => x.only.some(t => types.includes(t))).reduce((n, x) => n + (x.value || 1), 0) : 0;
  // A critical hit on one whose armor makes it worse: so many dice more, before it is multiplied.
  const worse = (crit && only) ? (only.system.modifiers?.totals?.["taken.critDice"] ?? 0) : 0;
  if ( worse ) { dice = addDice(dice, worse); w.damageNotes = [...w.damageNotes, game.i18n.format("SAGA.Damage.moreDiceTaken", { name: only.name, n: worse })]; }
  if ( weak ) { dice = addDice(dice, weak); w.damageNotes = [...w.damageNotes, game.i18n.format("SAGA.Damage.moreDiceTaken", { name: only.name, n: weak })]; }
  // Plating that takes something off every die of damage of some kinds.
  const off = only ? (only.system.modifiers?.perDie ?? []).filter(x => x.only.some(t => types.includes(t))).reduce((n, x) => Math.max(n, x.value), 0) : 0;
  const typedOnes = stun ? [] : (w.damageTyped ?? []).filter(p => !types.includes(p.type));
  for ( const t of w.damageTypes ?? [] ) if ( !stun && !types.includes(t) ) types.push(t);
  // Its dice so many sizes larger, whatever the hit (a rifle that has been aimed).
  if ( less("damage.dieStep") ) dice = largerDice(dice, less("damage.dieStep"));
  // A critical hit's dice so many sizes larger; so much more for every 5 points the attack beat its defense by.
  if ( crit && less("crit.dieStep") ) dice = largerDice(dice, less("crit.dieStep"));
  const byMargin = less("damage.perFive"), beaten = (byMargin && (onCard?.verdict?.kind === "attack")) ? Math.max(0, Math.floor((onCard.total - onCard.verdict.defense) / 5)) * byMargin : 0;
  if ( beaten ) { w.damage += beaten; w.damageNotes = [...w.damageNotes, game.i18n.format("SAGA.Damage.byMargin", { n: beaten })]; }
  const kind = (stun || less("damage.stun")) ? "stun" : (item.system.ion ? "ion" : "");
  if ( (kind === "stun") && !stun ) types.splice(0, types.length, "stun");
  const more = (w.damageExtra ?? []).filter(part => foundry.dice.Roll.validate(part)).map(part => ` + ${part}`).join("");
  // What a Force Point added to the attack goes on its damage too, where something says so.
  const fromForce = (into?.flags?.[ID]?.roll?.forceBonus ?? 0) * less("force.toDamage");
  if ( fromForce ) w.damageNotes = [...w.damageNotes, game.i18n.format("SAGA.Damage.forceToo", { bonus: fromForce })];
  // Dice that show a 1, rolled again: once, or until they show something else.
  const ones = less("damage.ones");
  if ( ones ) dice = dice.replace(/(\d*d\d+)(?![\d\w])/g, `$1${(ones > 1) ? "rr1" : "r1"}`);
  if ( off && (fixed === null) ) {
    const dieCount = [...`${dice}${more}`.matchAll(/(\d*)d\d+/gi)].reduce((n, m) => n + (Number(m[1]) || 1), 0);
    w.damage -= off * dieCount;
    w.damageNotes = [...w.damageNotes, game.i18n.format("SAGA.Damage.perDieLess", { name: only.name, n: off * dieCount, each: off })];
  }
  // (Damage of an amount the attack was granted with: that, and nothing rolled.)
  const late = (crit && w.damageLate) ? ` + ${w.damageLate}${/d\d+(?:r{1,2}1)?/.exec(dice)?.[0] ?? "d6"}` : "";
  const dieOf = /d\d+(?:r{1,2}1)?/.exec(dice)?.[0] ?? "d6", typedIn = critTyped.filter(d => !d.late), typedOut = critTyped.filter(d => d.late);
  const formula = (fixed !== null) ? String(Math.max(0, fixed)) : crit ? `(${dice} + @bonus${more}${typedIn.map(d => ` + ${d.dice}${dieOf}`).join("")}) * ${2 + less("crit.times")}${late}${typedOut.map(d => ` + ${d.dice}${dieOf}`).join("")}${fromForce ? ` + ${fromForce}` : ""}` : `${dice} + @bonus${more}${fromForce ? ` + ${fromForce}` : ""}`;
  const most = less("damage.max") > 0;
  const roll = await new foundry.dice.Roll(formula, { bonus: w.damage }).evaluate(most ? { maximize: true } : {});
  if ( most ) w.damageNotes = [...w.damageNotes, game.i18n.localize("SAGA.Damage.atMost")];
  // What multiplies the whole of it.
  const times = less("damage.times") || 1;
  const dealt = Math.max(1, Math.floor((maim ? Math.floor(roll.total / 2) : roll.total) * times));
  // How much of it is of a type that only a part of it has.
  const typed = typedOnes.length ? typedShares(roll, dice, (w.damageExtra ?? []).filter(part => foundry.dice.Roll.validate(part)), typedOnes, ((crit ? 2 + less("crit.times") : 1) * times) / (maim ? 2 : 1), dealt) : [];
  // (The dice of a type of their own that the critical hit set off: the last of the dice rolled, those doubled before the die added after the doubling.)
  if ( critTyped.length && (fixed === null) ) {
    const sumOf = d => (d?.results ?? []).filter(x => x.active !== false).reduce((n, x) => n + x.result, 0), all = roll.dice, lateTerms = (crit && w.damageLate) ? 1 : 0;
    const inAt = all.length - typedOut.length - lateTerms - typedIn.length, outAt = all.length - typedOut.length;
    [...typedIn.map((d, i) => ({ d, n: sumOf(all[inAt + i]) * (2 + less("crit.times")) })), ...typedOut.map((d, i) => ({ d, n: sumOf(all[outAt + i]) }))].forEach(({ d, n }) => {
      const amount = Math.min(dealt, Math.floor((n * times) / (maim ? 2 : 1)));
      if ( amount > 0 ) typed.push({ type: d.type, amount });
      if ( !types.includes(d.type) ) types.push(d.type);
    });
  }
  const onCrit = critSet?.triggered ?? [];
  // (What this damage ignores is read before whatever it uses up is ended: an effect that lasts for this one damage roll may be what says so.)
  const eased = { dr: less("ignore.dr"), threshold: less("ignore.threshold"), shield: less("ignore.shield"), drBeaten: less("ignore.drBeaten") > 0, halfThreshold: less("threshold.half") > 0, joins: less("damage.joins") > 0, areaOne: less("area.one"), afterStun: less("damage.afterStun") };
  await endSpentEffects(actor, "damage", context.marks ?? []);
  const targets = [...game.user.targets].filter(token => token.actor);
  const names = targets.map(token => escape(token.name)).join(", ");
  // After an area attack: what each creature in the area takes, by the share the attack roll gave it.
  const shares = shareRows(await oneHarder(await groupDice(area, w.formula), eased.areaOne, item.name), dealt);
  const title = game.i18n.format(crit ? "SAGA.Roll.WeaponCritDamage" : "SAGA.Roll.WeaponDamage", { weapon: asClub ? game.i18n.format("SAGA.Roll.asClub", { weapon: called(item) }) : called(item) });
  // What the card says of the damage, and what the buttons that apply it need.
  const damageRoll = { ...(gaveUp ? { gaveUp } : {}), total: dealt, formula: roll.formula, crit, second, types, kind,
    notes: [...(w.ignoreDR ? [game.i18n.localize("SAGA.Damage.ignoresDR")] : []), ...(kind ? [game.i18n.localize(`SAGA.Damage.kind.${kind}`)] : []), ...onCrit, ...w.damageNotes,
      ...(maim ? [game.i18n.format("SAGA.Damage.maimHalf", { dealt })] : (times !== 1) ? [game.i18n.format("SAGA.Damage.times", { times })] : ((dealt !== roll.total) ? [game.i18n.localize("SAGA.Damage.atLeastOne")] : []))] };
  // So many dice more once stun damage has been halved.
  const afterDice = (kind === "stun") ? eased.afterStun : 0, after = afterDice ? (await new foundry.dice.Roll(`${afterDice}${/d\d+/.exec(w.formula)?.[0] ?? "d6"}`).evaluate()).total : 0;
  if ( after ) damageRoll.notes.push(game.i18n.format("SAGA.Damage.afterHalf", { n: after }));
  // A die of it may be rolled again; it may be added to an ally's hit; the target's threshold may count as half.
  const ways = rollOptions(actor.system.modifiers.reminders, [...new Set([`damage.${w.damageKind}`, `damage.${w.hurled ? "ranged" : w.damageKind}`])], w.group, { when: bare.when, weaponNames: w.names, tags, marks: context.marks ?? [], sources });
  // The whole of it may be rolled again, by something of theirs that is not used up: a button on the card (see rerollDamage).
  const wholes = (fixed !== null) ? [] : ways.rerolls.filter((o, i, all) => ["better", "second", "either"].includes(o.keep) && !optionSpent(actor, o) && (all.findIndex(x => x.source === o.source) === i));
  const offered = ways.dieRerolls
    .filter(o => !optionSpent(actor, o) && ((o.kind !== "rerollLowest") || ((roll.dice ?? []).reduce((n, d) => n + (d.results?.length ?? 0), 0) >= 2)));
  const damage = { total: dealt, after, lessDR: eased.dr, lessThreshold: eased.threshold, lessShield: eased.shield, drBeaten: eased.drBeaten, ...((item?.system?.stunOverwhelms && (kind === "stun")) ? { overwhelms: true } : {}), ignoreDR: w.ignoreDR, ignoreShield: !!item?.system?.ignoresShield, kind, types, ...((typed.length && !shares.length) ? { typed } : {}), area: shares, actor: actor.uuid, when: context.when, maim,
    halfThreshold: eased.halfThreshold, joins: eased.joins, dieRerolls: (fixed !== null) ? [] : offered, rerolls: wholes,
    // (What rolling it again needs: the dice as they were rolled, and what was made of their sum.)
    ...(wholes.length ? { again: { formula: roll.formula, most, times, maim, dice, extras: (w.damageExtra ?? []).filter(part => foundry.dice.Roll.validate(part)), typedOnes, factor: ((crit ? 2 + less("crit.times") : 1) * times) / (maim ? 2 : 1) } } : {}), perDie: (crit ? 2 + less("crit.times") : 1) * times,
    targets: targets.map(token => ({ scene: token.document.parent.id, token: token.id })) };
  // What gives up its bonus for this damage roll is switched off now.
  for ( const r of actor.system.modifiers.reminders.filter(x => x.switchesOff && sources.includes(x.source)) ) { const own = actor.items.get(r.item); if ( own?.system.active ) await own.update({ "system.active": false }); }
  // Rolled from an attack's card: it goes into that card.
  if ( into?.canUserModify(game.user, "update") ) {
    foundry.audio.AudioHelper.play({ src: CONFIG.sounds.dice });
    // The creatures the attack was made against are the ones the damage is for, whoever is targeted now.
    const aimed = into.flags[ID]?.roll?.verdict?.target ? canvas.tokens?.placeables.find(t => t.actor?.uuid === into.flags[ID].roll.verdict.target) : null;
    if ( aimed && !shares.length ) damage.targets = [{ scene: aimed.document.parent.id, token: aimed.id }];
    // (Breakable walls in the area take it too: once for the card, whatever is rolled again.)
    const areaIn = into.flags[ID]?.roll?.areaIn;
    if ( areaIn && !into.flags[ID]?.wallsHit && canvas?.scene ) { const { damageArea } = await import("./walls.mjs"); await damageArea(canvas.scene, areaIn, dealt, { ignoreDR: !!w.ignoreDR || !!item?.system?.lightsaber, lessDR: damage.lessDR ?? 0 }); }
    return into.update({ rolls: [...into.rolls.map(x => x.toJSON()), roll.toJSON()], [`flags.${ID}.roll.damageRoll`]: damageRoll, [`flags.${ID}.damage`]: damage, ...(areaIn ? { [`flags.${ID}.wallsHit`]: true } : {}) });
  }
  return roll.toMessage({
    speaker: speakerFor(actor),
    flavor: escape(title),
    flags: { [ID]: { roll: { actor: actor.uuid, item: item.id, name: title, total: null, natural: 0, verdict: null, damageKinds: [], history: [],
      card: { title, sub: actor.name, damageOnly: true, lines: [], notes: [], remember: [] }, damageRoll }, damage } }
  });
  } finally { if ( instead.size ) actor.system.modifiers = { ...actor.system.modifiers, reminders: reminders0 }; }
}

/** One creature an area attack hit, picked, takes so much more: added before its share is worked out. */
async function oneHarder(rows, more, what) {
  const hit = (rows ?? []).filter(r => r.hit ?? (r.share === "full"));
  if ( !more || !hit.length ) return rows ?? [];
  const { pickFrom } = await import("./picker.mjs"), got = (hit.length === 1) ? { id: hit[0].token } : await pickFrom(hit.map(r => ({ id: r.token, name: r.name, img: "", words: "" })), { title: what });
  return got ? rows.map(r => (r.token === got.id) ? { ...r, more: (r.more ?? 0) + more } : r) : rows;
}

/**
 * The whole of a damage roll rolled again, by something of its maker's that allows it: the same dice, and the better of the two stands
 * (or the second, where the item says so). What Apply uses follows; the use is counted.
 * @param {ChatMessage} message   The card with the damage on it
 * @param {number} index          Which of its offers (damage.rerolls)
 */
async function rerollDamage(message, index) {
  const f = message.flags[ID], damage = f.damage, o = damage?.rerolls?.[index], a = damage?.again, actor = fromUuidSync(damage?.actor ?? "");
  if ( !o || !a || damage.rerolled || !actor?.isOwner ) return;
  if ( optionSpent(actor, o) ) return ui.notifications.warn(game.i18n.format("SAGA.Check.alreadyUsed", { source: o.source, when: game.i18n.localize(`SAGA.Check.used.${o.span || "encounter"}`) }));
  if ( o.costsForce && !(await spendForcePoint(actor, { item: actor.items.get(o.item) })) ) return;
  await markUsed(actor, [o]);
  const roll = await new foundry.dice.Roll(a.formula).evaluate(a.most ? { maximize: true } : {});
  const now = Math.max(1, Math.floor((a.maim ? Math.floor(roll.total / 2) : roll.total) * (a.times || 1))), was = damage.total ?? 0;
  const stands = (o.keep === "second") || (now > was), total = stands ? now : was;
  const line = game.i18n.format("SAGA.Damage.rerolledAll", { source: o.source, was, now, total });
  const typed = (stands && damage.typed && a.typedOnes?.length) ? typedShares(roll, a.dice, a.extras ?? [], a.typedOnes, a.factor ?? 1, total) : null;
  foundry.audio.AudioHelper.play({ src: CONFIG.sounds.dice });
  await message.update({ ...(stands ? { rolls: [...message.rolls.map(x => x.toJSON()), roll.toJSON()] } : {}), [`flags.${ID}.damage.total`]: total, [`flags.${ID}.damage.rerolled`]: line, [`flags.${ID}.damage.area`]: shareRows(damage.area, total),
    ...(typed ? { [`flags.${ID}.damage.typed`]: typed } : {}),
    ...(f.roll?.damageRoll ? { [`flags.${ID}.roll.damageRoll.total`]: total, [`flags.${ID}.roll.damageRoll.notes`]: [...(f.roll.damageRoll.notes ?? []), line] } : {}) });
}

/**
 * A die of a damage roll rolled again (one chosen, or the lowest): the new result stands, and the damage follows it.
 * @param {ChatMessage} message   The card with the damage on it
 * @param {number} index          Which of its offers
 */
async function rerollDamageDie(message, index) {
  const f = message.flags[ID], damage = f.damage, o = damage?.dieRerolls?.[index], actor = fromUuidSync(damage?.actor ?? "");
  if ( !o || damage.dieRerolled || !actor?.isOwner ) return;
  const roll = message.rolls.at(-1), dice = (roll?.dice ?? []).flatMap(d => (d.results ?? []).filter(x => x.active !== false).map(x => ({ faces: d.faces, result: x.result })));
  if ( !dice.length ) return;
  let pick = dice.reduce((low, d) => (d.result < low.result) ? d : low, dice[0]);
  if ( o.kind === "rerollDie" && (dice.length > 1) ) {
    const at = await foundry.applications.api.DialogV2.wait({ window: { title: o.source }, rejectClose: false, content: `<p>${escape(game.i18n.localize("SAGA.Damage.whichDie"))}</p>`,
      buttons: dice.map((d, i) => ({ action: `d${i}`, label: `d${d.faces}: ${d.result}`, callback: () => i })) });
    if ( (at === null) || (at === undefined) ) return;
    pick = dice[at];
  }
  const again = await new foundry.dice.Roll(`1d${pick.faces}`).evaluate();
  const delta = (again.total - pick.result) * (damage.perDie ?? 1), total = Math.max(1, (damage.total ?? 0) + delta);
  await markUsed(actor, [o]);
  const line = game.i18n.format("SAGA.Damage.dieRerolled", { source: o.source, was: pick.result, now: again.total, total });
  await message.update({ [`flags.${ID}.damage.total`]: total, [`flags.${ID}.damage.dieRerolled`]: line, [`flags.${ID}.damage.area`]: shareRows(damage.area, total),
    ...(f.roll?.damageRoll ? { [`flags.${ID}.roll.damageRoll.total`]: total, [`flags.${ID}.roll.damageRoll.notes`]: [...(f.roll.damageRoll.notes ?? []), line] } : {}) });
}

/**
 * This hit's damage added to an ally's earlier one on the same creature, as one hit: the earlier one is taken back, and the two together
 * are dealt again (damage reduction, shields and the threshold once).
 */
async function joinDamage(message) {
  const damage = message.flags[ID].damage, me = fromUuidSync(damage?.actor ?? ""), t = damage?.targets?.[0];
  const them = t ? game.scenes.get(t.scene)?.tokens.get(t.token)?.actor : null;
  if ( !me || !them || damage.joined ) return ui.notifications.warn("SAGA.Damage.nothingToJoin", { localize: true });
  const side = d => (d?.token ?? d?.getActiveTokens?.(false, true)[0])?.disposition;
  const earlier = game.messages.contents.slice(-40).reverse().find(m => { const x = m.flags?.[ID]; const from = x?.dealt?.opts?.from ? fromUuidSync(x.dealt.opts.from) : null;
    return x?.undo && !x.undone && (x.undo.actor === them.uuid) && from && (from !== me) && (side(from) === side(me)); });
  if ( !earlier ) return ui.notifications.warn("SAGA.Damage.nothingToJoin", { localize: true });
  const was = earlier.flags[ID].dealt;
  const { undoDamage } = await import("./damage.mjs");
  await undoDamage(earlier, { quiet: true });
  await message.update({ [`flags.${ID}.damage.joined`]: true });
  await applyDamageTo(them, (was.amount ?? 0) + (damage.total ?? 0), { ...was.opts, types: [...new Set([...(was.opts.types ?? []), ...(damage.types ?? [])])], message: message.id, again: { why: game.i18n.format("SAGA.Damage.joined", { name: me.name }) } });
}

/** Whether damage of a card is dealt to these ("scene.token" of each) who have had it already: asked. */
async function dealAgain(message, keys) {
  const had = message.flags?.[ID]?.damage?.taken ?? [], names = keys.filter(key => had.includes(key)).map(key => { const [scene, token] = key.split("."); return game.scenes.get(scene)?.tokens.get(token)?.name ?? "?"; });
  return !names.length || askDeal("SAGA.Card.twiceTitle", game.i18n.format((names.length > 1) ? "SAGA.Card.twiceMany" : "SAGA.Card.twice", { names: names.join(", ") }), "SAGA.Card.dealAgain");
}
const askDeal = async (title, text, yes) => !!(await foundry.applications.api.DialogV2.wait({ window: { title, icon: "fa-solid fa-heart-crack" }, classes: ["saga", "saga-roll-window"], position: { width: 380 }, rejectClose: false,
  content: `<p>${escape(text)}</p>`, buttons: [{ action: "deal", label: yes, default: true, callback: () => true }, { action: "no", label: "Cancel", callback: () => false }] }));

/** Wire the buttons on roll and damage cards. */
function onRenderChatMessage(message, html) {
  const flags = message.flags?.[ID];
  if ( !flags ) return;

  const rolled = flags.roll;
  if ( rolled ) {
    const actorOf = () => {
      const actor = fromUuidSync(rolled.actor);
      if ( !actor?.isOwner ) { ui.notifications.warn("SAGA.Roll.notYours", { localize: true }); return null; }
      return actor;
    };
    for ( const button of html.querySelectorAll("[data-saga-damage]") ) {
      button.addEventListener("click", () => {
        const actor = actorOf();
        const item = weaponOf(actor, rolled.item) ?? borrowed(actor, rolled.itemFrom);
        if ( item ) rollWeaponDamage(actor, item, { fixed: rolled.fixedDamage ?? null, crit: (button.dataset.sagaDamage === "crit") || ((button.dataset.sagaDamage === "second") && (critStands(rolled) === true)), asClub: !!rolled.asClub, aimed: !!rolled.aimed, area: rolled.area, stun: !!rolled.stun, tags: rolled.tags ?? [], second: (button.dataset.sagaDamage === "second") || !!rolled.secondEnd, damageType: rolled.damageType ?? "", thrown: !!rolled.thrown, carried: rolled.carried ?? [], into: message, when: rolled.when ?? [], sources: rolled.sources ?? [], distance: rolled.distance ?? null, allies: rolled.allies ?? null, maim: !!rolled.maim });
      });
    }
    for ( const button of html.querySelectorAll("[data-saga-force]") ) {
      if ( rolled.forced ) { button.disabled = true; continue; }
      button.addEventListener("click", () => {
        const actor = actorOf();
        // (Not twice while its dice are still rolling: the card is drawn in more than one place, each with this key.)
        if ( !actor || forcing.has(message.id) ) return;
        forcing.add(message.id);
        forceOnCard(message, actor).finally(() => forcing.delete(message.id));
      });
    }
    for ( const button of html.querySelectorAll("[data-saga-reroll]") ) {
      if ( rolled.check?.rerolled ) {
        button.disabled = true;
        continue;
      }
      // A reroll limited to once per encounter or day that has been used since this card was made.
      const option = rolled.check?.rerolls?.[Number(button.dataset.sagaReroll)];
      // (One that waits for a Force Point spent on the roll.)
      if ( option?.needsForce && !rolled.forced ) { button.hidden = true; continue; }
      const owner = fromUuidSync(rolled.actor);
      if ( owner && optionSpent(owner, option) ) {
        button.disabled = true;
        button.dataset.tooltip = game.i18n.localize(`SAGA.Check.used.${option.span || "encounter"}`);
        continue;
      }
      button.addEventListener("click", () => {
        const actor = actorOf();
        if ( actor ) rerollCheck(message, actor, Number(button.dataset.sagaReroll));
      });
    }
    if ( rolled.check?.rerolled ) {
      const used = document.createElement("p");
      used.className = "saga-rerolled";
      used.textContent = game.i18n.format("SAGA.Check.rerolledWith", { source: rolled.check.rerolled });
      html.querySelector(".saga-card-buttons")?.after(used);
    }
    for ( const button of html.querySelectorAll("[data-saga-offer]") ) {
      button.addEventListener("click", () => {
        const actor = actorOf();
        const offer = rolled.offers?.[Number(button.dataset.sagaOffer)];
        const item = actor?.items.get(offer?.item);
        // (A part that makes the attack a critical hit after the die is seen changes this card.)
        if ( item?.system.effects?.[offer.index]?.makesCrit ) return makeCrit(message, actor, item, offer.index);
        if ( item ) useEffect(actor, item, offer.index);
      });
    }
  }

  const damage = flags.damage;
  // Damage that got through brings on what follows that weapon's damage (a creature's poison).
  const dealTo = async (actor, amount, o) => {
    const was = (actor.system.hp?.value ?? 0) + (actor.system.hp?.temp ?? 0);
    // (A vehicle weapon's shot says more of itself: who fired, from what craft, and what its hit does besides.)
    const shot = flags.vehicleShot;
    if ( shot?.negated ) return ui.notifications.info("SAGA.Vehicle.fire.negated", { localize: true });
    // A weapon whose attacks are of some kind (mind-affecting) does nothing to a creature immune to it.
    const maker = flags.roll?.actor ? fromUuidSync(flags.roll.actor) : null, kinds = [...(maker?.items?.get(flags.roll.item)?.system.effectKinds ?? [])];
    const proof = kinds.length ? immuneTo(immunitiesAgainst(actor, maker), kinds) : null;
    if ( proof ) return ui.notifications.info(immuneLine(actor.name, proof));
    // (A weapon that only wears shields down.)
    if ( shot?.wearsShield ) return (await import("./gunnery.mjs")).wearShield(actor, amount, shot.wearsShield, { autofire: !!shot.autofire });
    await applyDamageTo(actor, amount, { overwhelms: !!damage.overwhelms, typed: damage.typed ?? [], afterHalf: damage.after ?? 0, notHalved: !!damage.notHalved, halfThreshold: !!damage.halfThreshold, lessShield: damage.lessShield ?? 0, shieldWear: damage.shieldWear ?? 0, halfPastShield: !!damage.halfPastShield, drBeaten: !!damage.drBeaten, crit: !!flags.roll?.damageRoll?.crit, ...o, whole: !!shot && (shot.critTimes === 1) && !!flags.roll?.damageRoll?.crit, source: shot ? { actor: shot.vehicle, item: null, gunner: shot.gunner, weapon: shot.weapon, message: message.id } : flags.roll ? { actor: flags.roll.actor, item: flags.roll.item, card: message.id } : null,
      ...(shot ? { attackers: [shot.vehicle], extraStep: shot.extraStep ?? 0, ignoreShield: !!shot.ignoresShield, drainsShield: shot.drains ?? 0 } : {}) });
    if ( shot ) Hooks.callAll("saga.shotLanded", message, actor);
    if ( ((actor.system.hp?.value ?? 0) + (actor.system.hp?.temp ?? 0)) < was ) { const { ridersAfterDamage } = await import("./hazards.mjs"); await ridersAfterDamage(flags.roll, actor); }
  };
  if ( damage ) {
    // A die of it rolled again; this hit added to an ally's.
    const dealer = fromUuidSync(damage.actor ?? "");
    const extra = [...(damage.dieRerolled ? [] : (damage.dieRerolls ?? []).map((o, i) => ({ text: game.i18n.format(`SAGA.Damage.${o.kind}`, { source: o.source }), go: () => rerollDamageDie(message, i) }))),
      ...(damage.rerolled ? [] : (damage.rerolls ?? []).filter(o => !dealer || !optionSpent(dealer, o)).map(o => ({ text: game.i18n.format("SAGA.Damage.rerollAll", { source: o.costsForce ? game.i18n.format("SAGA.Check.forAPoint", { source: o.source }) : o.source }), go: () => rerollDamage(message, damage.rerolls.indexOf(o)) }))),
      ...((damage.joins && !damage.joined) ? [{ text: game.i18n.localize("SAGA.Damage.join"), go: () => joinDamage(message) }] : [])];
    if ( dealer?.isOwner && extra.length && game.messages.contents.slice(-12).includes(message) ) {
      const box = document.createElement("div");
      box.className = "saga-card-buttons";
      for ( const x of extra ) { const b = document.createElement("button"); b.type = "button"; b.textContent = x.text; b.addEventListener("click", () => { b.disabled = true; x.go(); }); box.append(b); }
      (html.querySelector(".message-content") ?? html).append(box);
    }
    if ( damage.rerolled ) { const p = document.createElement("p"); p.className = "saga-rerolled"; p.textContent = damage.rerolled; (html.querySelector(".message-content") ?? html).append(p); }
    if ( damage.dieRerolled ) { const p = document.createElement("p"); p.className = "saga-rerolled"; p.textContent = damage.dieRerolled; (html.querySelector(".message-content") ?? html).append(p); }
    for ( const button of html.querySelectorAll("[data-saga-apply-area]") ) {
      button.addEventListener("click", async () => {
        // Each creature of the area takes its own share. Only those the user may edit: the GM does them all.
        // (Whoever has had it already, by the button on its own line or by this one, is left out.)
        let done = 0;
        const given = [], had = message.flags?.[ID]?.damage?.taken ?? [];
        button.disabled = true;
        for ( const t of (damage.area ?? []) ) {
          const actor = game.scenes.get(t.scene)?.tokens.get(t.token)?.actor;
          if ( !actor?.isOwner ) continue;
          if ( had.includes(`${t.scene}.${t.token}`) ) { done++; continue; }
          if ( t.amount > 0 ) given.push(`${t.scene}.${t.token}`);
          // In an area each creature has its own cover from the blast.
          const whenHit = [...(damage.when ?? []).filter(key => key !== "cover"), ...((t.cover && (t.cover !== "none")) ? ["cover"] : [])];
          if ( t.amount > 0 ) await dealTo(actor, t.amount, { inArea: true, areaHit: t.hit ?? (t.share === "full"), ignoreDR: damage.ignoreDR, ...(damage.ignoreShield ? { ignoreShield: true } : {}), lessDR: damage.lessDR ?? 0, lessThreshold: damage.lessThreshold ?? 0, message: message.id, kind: damage.kind, types: damage.types ?? [], when: whenHit, maim: !!damage.maim, from: damage.actor ?? "" });
          if ( (t.amount > 0) && damage.actor ) { const dealer = fromUuidSync(damage.actor); if ( dealer ) await logEvent(dealer, "damage", [actor]); }
          done++;
        }
        if ( given.length ) await shareTaken(message, given); else button.disabled = false;
        if ( !done ) ui.notifications.warn("SAGA.Damage.nobody", { localize: true });
      });
    }
    // One creature of an area, by itself.
    for ( const button of html.querySelectorAll("[data-saga-apply-one]") ) {
      button.addEventListener("click", async () => {
        const t = (damage.area ?? [])[Number(button.dataset.sagaApplyOne)];
        const actor = t ? game.scenes.get(t.scene)?.tokens.get(t.token)?.actor : null;
        if ( !actor?.isOwner ) return ui.notifications.warn("SAGA.Damage.nobody", { localize: true });
        if ( button.disabled ) return;
        button.disabled = true;
        if ( (t.amount > 0) && !(await dealAgain(message, [`${t.scene}.${t.token}`])) ) { button.disabled = false; return; }
        button.disabled = t.amount > 0;
        const whenHit = [...(damage.when ?? []).filter(key => key !== "cover"), ...((t.cover && (t.cover !== "none")) ? ["cover"] : [])];
        if ( t.amount > 0 ) await dealTo(actor, t.amount, { inArea: true, areaHit: t.hit ?? (t.share === "full"), ignoreDR: damage.ignoreDR, ...(damage.ignoreShield ? { ignoreShield: true } : {}), lessDR: damage.lessDR ?? 0, lessThreshold: damage.lessThreshold ?? 0, message: message.id, kind: damage.kind, types: damage.types ?? [], when: whenHit, maim: !!damage.maim, from: damage.actor ?? "" });
        const dealer = damage.actor ? fromUuidSync(damage.actor) : null;
        if ( dealer && (t.amount > 0) ) await logEvent(dealer, "damage", [actor]);
        if ( t.amount > 0 ) await shareTaken(message, [`${t.scene}.${t.token}`]);
      });
    }
    for ( const button of html.querySelectorAll("[data-saga-apply-damage]") ) {
      button.addEventListener("click", async () => {
        const docs = (button.dataset.who === "targets")
          ? damage.targets.map(t => game.scenes.get(t.scene)?.tokens.get(t.token))
          : [...((button.dataset.who === "targeted") ? game.user.targets : canvas.tokens.controlled)].map(token => token.document);
        const mine = docs.filter((t, i, all) => t?.actor?.isOwner && (all.findIndex(x => x?.actor === t.actor) === i)), allowed = mine.map(t => t.actor), keys = mine.map(t => `${t.parent.id}.${t.id}`);
        if ( !allowed.length ) return ui.notifications.warn("SAGA.Damage.nobody", { localize: true });
        // It missed: it deals nothing to those it was made against. (A player is refused, the GM asked.) And nobody takes one hit twice unasked.
        const buttons = [...html.querySelectorAll("[data-saga-apply-damage]")], hold = off => buttons.forEach(b => { b.disabled = off; });
        if ( button.disabled ) return;
        hold(true);
        const missed = (button.dataset.who === "targets") && rolled && (rolled.verdict?.kind === "attack") && (standing(rolled).good === false), names = mine.map(t => t.name).join(", ");
        if ( missed && !game.user.isGM ) { ui.notifications.warn(game.i18n.format("SAGA.Card.missedNo", { names })); return hold(false); }
        if ( (missed && !(await askDeal("SAGA.Card.missedTitle", game.i18n.format("SAGA.Card.missedAsk", { names }), "SAGA.Card.dealAnyway"))) || !(await dealAgain(message, keys)) ) return hold(false);
        const amount = button.dataset.sagaApplyDamage === "half" ? Math.floor(damage.total / 2) : damage.total;
        for ( const actor of allowed ) await dealTo(actor, amount, { ignoreDR: damage.ignoreDR, ...(damage.ignoreShield ? { ignoreShield: true } : {}), lessDR: damage.lessDR ?? 0, lessThreshold: damage.lessThreshold ?? 0, message: message.id, kind: damage.kind, types: damage.types ?? [], when: damage.when ?? [], maim: !!damage.maim, from: damage.actor ?? "" });
        const dealer = damage.actor ? fromUuidSync(damage.actor) : null;
        if ( dealer && (amount > 0) ) await logEvent(dealer, "damage", allowed);
        hold(false);
        if ( amount > 0 ) await shareTaken(message, keys);
      });
    }
  }
}
