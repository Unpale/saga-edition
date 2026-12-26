/**
 * Modifiers: what talents and feats add to a character's numbers.
 *
 * Each item carries a list of modifiers: { target, value, condition, group, useSkill }.
 *   target     what it touches: "defense.reflex", "defense.all", "skill.stealth", "skill.all",
 *              "attack.melee", "attack.all", "damage.ranged", "ability.wis", "speed", "threshold" ...
 *              "damageTaken" and "speed" hold reminders only: the first shows whenever the character
 *              takes damage, the second beside their speed.
 *              "forcePoints" adds to the Force Points gained each level; its reminders show beside them.
 *              "dr" is damage reduction (the highest applies, they never add up), "secondWind" is extra
 *              second winds per day, and "critRange" is the lowest natural roll that threatens a critical
 *              hit (19 for a 19-20 range), usually limited to a weapon group.
 *              "defense.@chosen" reads the item's chosen defence.
 *   value      the bonus (0 for a pure reminder)
 *   formula    an amount that scales with the character, added to value: "@classLevel",
 *              "floor(@classLevel / 2)", "max(1, @abilities.cha.mod)". See module/formula.mjs.
 *   amountOf   the name of a talent or feat whose effect asks for an amount: the formula's "@amount" is then the
 *              number chosen for that effect while it lasts on the character, and 0 otherwise.
 *   onlyFor    names or tags of Force powers and skill uses: the modifier exists only on rolls of those. With no
 *              condition it then counts by itself; with one it is an option on those rolls and no others.
 *   targetDegree  it counts only against a droid of the degree chosen on the item.
 *   goesWith   with rider: the other item whose option it goes with ("no penalty with Rapid Shot").
 *   targetClasses  names of classes: the modifier counts only against a creature with levels in one of them.
 *   marked     the modifier applies only against a creature carrying an effect this same talent put
 *              there (your Hunter's Target, your acquired target). It is then added automatically when
 *              that creature is targeted.
 *   markedBy   with marked: the name of another talent whose mark counts instead (a talent that builds
 *              on Ambush Specialist's Prime Target, say).
 *   markOf     with marked: the uuid of the creature whose mark it must be, when not the character's own. A bonus
 *              given to allies "against the target I spotted" is one. (An effect's definition writes "source";
 *              it becomes the uuid of whoever applied the effect.)
 *   condition  when it applies, in words. A modifier with a condition is never added to the sheet's
 *              numbers; it is shown as a reminder on the stat and on its rolls.
 *   group      a weapon group, or "@chosen" for the group typed on the item. The modifier then applies
 *              only to weapons of that group, where it is added to the roll automatically.
 *   useSkill   another skill whose modifier may be used in place of the target skill's.
 *   versus     the uuid of one creature. The modifier then applies only to rolls made while that creature
 *              is targeted, where it is added automatically. With no target chosen it shows as a reminder.
 *              (An effect's definition writes "source"; it becomes the uuid of whoever applied the effect.)
 *   special    a computed amount instead of a fixed value: "noStrength" removes the roller's Strength bonus.
 *   on         a trigger: "crit" (a critical hit), "natural20" or "natural1" (that natural roll on the die). The modifier is
 *              then a reminder that appears on the chat card only when that happens.
 *   type       the bonus's descriptor: "competence", "insight", "morale", "force", "equipment" ...
 *              Two bonuses of the same type to the same number do not add up: the larger one is used.
 *              Bonuses with no type, and circumstance and dodge bonuses, do add up. Penalties always add up.
 *              (A typed bonus that comes in on one roll, by circumstance or against one creature, is weighed against the roller's
 *              standing bonus of that type where rollModifiers is told it: "have", the sheet's byType.)
 *   until      on "aid.hinder" (a heavier penalty on an enemy suppressed with Aid Another): "turnStart" or "turnEnd" of the helper's
 *              next turn. See heavyHinder in rolls.mjs.
 *
 * An item that must be switched on (activatable) contributes only while it is active.
 * Nothing here touches Foundry, so it can be tested on its own.
 */
import { readyDice } from "./formula.mjs";
import { tiedTo } from "./usedwith.mjs";
import { modifierWords } from "./itemwords.mjs";

const DEFENSES = ["reflex", "fortitude", "will"];

/** Types that only ever work against a penalty: see SAGA.offsetTypes. */
const OFFSET_TYPES = new Set(["dual weapon", "multiattack", "into melee"]);

/** Bonus types that add up with others of the same type. */
const STACKING = new Set(["", "circumstance", "dodge"]);

/** The kinds of the organizations a creature is a member of. (Read from the world's setting; nothing outside a running game.) */
export function orgKinds(them) {
  try {
    const uuid = them?.uuid, list = uuid ? (globalThis.game?.settings?.get("saga-edition", "organizations")?.list ?? []) : [];
    return [...new Set(list.filter(org => (org.members ?? []).some(m => m.uuid === uuid)).map(org => org.type).filter(Boolean))];
  } catch { return []; }
}

/**
 * Whether something of a character's rules out rolling a skill at all (kind "barred"): the line that does, or null. One for
 * certain uses alone (onlyFor) rules out those. A line of the kind "unbarred" takes a bar away again.
 */
export function barredBy(reminders, skill, tags = []) {
  const low = tags.map(t => String(t).trim().toLowerCase()), targets = [`skill.${skill}`, "skill.all"];
  // What lifts a bar (kind "unbarred"): one of its own bonus type, and, where the line names items ("under"), one an effect of those put.
  const lifts = (reminders ?? []).filter(r => (r.kind === "unbarred") && targets.includes(r.target));
  const lifted = bar => lifts.some(u => (!u.type || (u.type === bar.type)) && (!u.under?.length || u.under.includes(bar.of)));
  // (What an effect bars never rules out the check that puts that effect there: the rage a power starts begins after its own check.)
  return (reminders ?? []).find(r => (r.kind === "barred") && targets.includes(r.target) && (!r.onlyFor?.length || r.onlyFor.some(t => low.includes(t))) && !(r.lasting && low.includes(r.of)) && !lifted(r)) ?? null;
}

/** The classes a creature has levels in, as circumstances of a roll made on it ("class:jedi"). */
export const classKeys = them => [...(them?.items?.filter(i => (i.type === "class") && (i.system.levels > 0)) ?? []).map(i => `class:${i.name.trim().toLowerCase()}`),
  ...(them?.system?.speciesName ? [`species:${them.system.speciesName.trim().toLowerCase()}`] : []),
  // (A species with variants in brackets is also its plain self: "species:near-human".)
  ...(/\(/.test(them?.system?.speciesName ?? "") ? [`species:${them.system.speciesName.split("(")[0].trim().toLowerCase()}`] : []),
  // The kinds of organization it belongs to ("org:enforcement"), from the world's organizations.
  ...orgKinds(them).map(kind => `org:${kind}`),
  ...((them?.system?.hasDroidSystems && them.system.droid?.degree) ? [`degree:${them.system.droid.degree}`] : [])];

/** Dice so many sizes larger: d6 and 1 is d8. */
const bigger = (formula, steps) => { const sizes = [2, 3, 4, 6, 8, 10, 12]; return String(formula).replace(/d(\d+)/g, (all, n) => { const at = sizes.indexOf(Number(n)); return (at < 0) ? all : `d${sizes[Math.min(sizes.length - 1, at + steps)]}`; }); };

/** Spread an "all" target over the stats it covers. Skills keep "skill.all" as its own bucket. */
function expand(target) {
  if ( target === "defense.all" ) return DEFENSES.map(key => `defense.${key}`);
  if ( target === "attack.all" ) return ["attack.melee", "attack.ranged"];
  if ( target === "damage.all" ) return ["damage.melee", "damage.ranged"];
  return [target];
}

/**
 * @param {object[]} items  Owned talents and feats: { name, system }
 * @param {(item: object, formula: string) => number} [resolve]  Works out a formula for one item
 * @returns {{totals: Record<string, number>, reminders: object[], substitutions: object[], pending: string[]}}
 */
export function collectModifiers(items, resolve = () => 0, { states = null, trained = null, scores = null, without = [], near = null, robbed = [], lost = [] } = {}) {
  // Distance limits raised by another item ("widen"): item name to squares.
  const widened = new Map(), larger = new Map();
  const flat = [];
  const reminders = [];
  const substitutions = [];
  const pending = [];
  const reductions = [];
  const softened = [], moreDice = [], perDie = [];
  // A type of bonus this creature receives higher (Inspired): type to how much.
  const boosts = {};
  for ( const item of items ) {
    const s = item.system;
    if ( s.activatable && !s.active ) continue;
    const itemId = item.id ?? item._id ?? "";
    for ( const [index, modifier] of (s.modifiers ?? []).entries() ) {
      // A class's line gained at a later class level does not exist before it.
      if ( (modifier.fromLevel > 0) && (item.type === "class") && ((s.levels ?? 0) < modifier.fromLevel) ) continue;
      // One of several things its item may be: only the one picked exists.
      if ( modifier.ofChoice && (modifier.ofChoice !== (s.pickedChoice ?? "")) ) continue;
      // Tied to a state of the character (the armor worn, what is in hand): out of that state it does not exist.
      const needs = [...(modifier.state ?? [])];
      if ( needs.length && states && !needs.every(key => states.has(key)) ) continue;
      // Only for one trained in a skill it names.
      if ( modifier.needsTrained && trained && !trained(modifier.needsTrained) ) continue;
      // Only for one who also has a feat or talent of this name.
      if ( modifier.needsOwned && !items.some(x => (x.name ?? "").trim().toLowerCase() === modifier.needsOwned.trim().toLowerCase()) ) continue;
      // Only for a character whose ability score is under, or at least, some number.
      if ( modifier.ability && scores && (modifier.ability in scores) ) {
        const score = scores[modifier.ability];
        if ( modifier.abilityBelow && !(score < modifier.abilityBelow) ) continue;
        if ( modifier.abilityAtLeast && !(score >= modifier.abilityAtLeast) ) continue;
      }
      if ( modifier.kind === "widen" ) {
        if ( modifier.forItem ) widened.set(modifier.forItem, Math.max(widened.get(modifier.forItem) ?? 0, modifier.value ?? 0));
        continue;
      }
      // (Lent to allies near its owner: read where it counts, off the owner's items.)
      if ( (modifier.lentWithin > 0) || modifier.lentBeside ) continue;
      if ( modifier.kind === "dieUp" ) { if ( modifier.forItem ) larger.set(modifier.forItem, (larger.get(modifier.forItem) ?? 0) + (modifier.value || 1)); continue; }
      // Decided by who stands near: with nobody there it does not exist. With no map to count on, its words remain.
      let count = null;
      if ( modifier.nearSquares > 0 ) {
        count = near ? near(modifier, item) : null;
        if ( (count === 0) && !modifier.nearBase ) continue;
        if ( (count === null) && !modifier.condition && !modifier.nearBase ) continue;
      }
      // Only aboard a vehicle of the kind chosen on the item.
      const craft = [...(modifier.vehicleKinds ?? [])].map(kind => (kind === "@chosen") ? (s.chosenVehicle ?? "") : kind);
      const eitherState = [...(modifier.stateAny ?? [])];
      if ( eitherState.length && states && !eitherState.some(key => states.has(key)) ) continue;
      // Only with one of these weapons in hand, or one of these suits worn.
      const holding = [...(modifier.holding ?? [])].map(n => `holds:${String(n).trim().toLowerCase()}`), wearing = [...(modifier.wearing ?? [])].map(n => `wears:${String(n).trim().toLowerCase()}`);
      if ( holding.length && states && !holding.some(key => states.has(key)) ) continue;
      if ( wearing.length && states && !wearing.some(key => states.has(key)) ) continue;
      // Only while an effect of one of these is on the character.
      const under = [...(modifier.under ?? [])].map(n => `under:${String(n).trim().toLowerCase()}`);
      if ( under.length && states && !under.some(key => states.has(key)) ) continue;
      // (What it is made with, or whose controls these are: the fact names the item meant.)
      const mine = key => tiedTo(key, itemId, s.chosenItem, s.leaning);
      const whens = [...(modifier.when ?? [])].map(mine).filter(Boolean);
      if ( whens.includes("never") ) continue;
      // Only for one use of a skill. With nothing else to decide it counts by itself on a roll of that use;
      // with a condition, or as a reroll or the like, it is offered on rolls of that use and no others.
      const useTag = modifier.skillUse ? `use:${modifier.skillUse}` : "";
      if ( useTag && !modifier.condition && !modifier.kind ) whens.push(useTag);
      const either = [...(modifier.whenAny ?? [])].map(mine);
      const weapons = [...(modifier.weaponNames ?? [])].map(name => name.trim().toLowerCase()).filter(Boolean);
      // Never with a weapon of these groups ("cannot be used with Heavy Weapons").
      const notGroups = [...(modifier.notGroups ?? [])].map(name => String(name).trim().toLowerCase()).filter(Boolean);
      const onlyFor = [...(modifier.onlyFor ?? [])].map(name => (name === "@chosenPower") ? (s.chosenPower || "?") : name).map(name => name.trim().toLowerCase()).filter(Boolean);
      const foes = [...(modifier.targetClasses ?? [])].map(name => `class:${name.trim().toLowerCase()}`).filter(key => key !== "class:");
      if ( modifier.targetDegree ) foes.push(`degree:${s.chosenDegree || 0}`);
      // (Or one of these: a species, a kind of organization.)
      foes.push(...[...(modifier.targetIs ?? [])].map(key => String(key).trim().toLowerCase()).filter(Boolean));
      const stateOnly = ((needs.length > 0) || (eitherState.length > 0) || (holding.length > 0) || (wearing.length > 0) || (count > 0) || !!modifier.nearBase) && !whens.length && !either.length && !weapons.length && !foes.length && !modifier.confirm && !modifier.kind;
      // Where this modifier lives and how often it may be used. "span" is the period that ends its
      // uses: its own, or the item's when it shares the item's uses.
      const link = {
        item: itemId, index, of: String(item.of ?? item.name ?? "").trim().toLowerCase(), lasting: item.of !== undefined, under: [...(modifier.under ?? [])].map(n => String(n).trim().toLowerCase()).filter(Boolean), kind: modifier.kind ?? "", keep: modifier.keep ?? "second", rerollBonus: modifier.rerollBonus ?? 0, forceBack: !!modifier.forceBack, rerollSkill: modifier.rerollSkill ?? "", perTarget: !!modifier.perTarget, holdingGroup: String(modifier.holdingGroup ?? "").trim().toLowerCase(),
        notSpecies: [...(modifier.notSpecies ?? [])].map(name => `species:${name.trim().toLowerCase()}`),
        dropCompetence: !!modifier.dropCompetence, dieFrom: modifier.dieFrom ?? 0, dieTo: modifier.dieTo ?? 0, dieAs: modifier.dieAs ?? 0,
        beyond: modifier.beyond ?? 0, inLight: modifier.inLight ?? "", until: modifier.until ?? "",
        action: modifier.action ?? "", actionTimes: modifier.actionTimes ?? 1, perStep: modifier.perStep ?? 0, forItem: modifier.forItem ?? "", afterCrit: !!modifier.afterCrit, against: [...(modifier.against ?? [])], insteadOf: [...(modifier.insteadOf ?? [])], switchesOff: !!modifier.switchesOff, replaces: !!modifier.replaces, shape: modifier.shape ?? "", skillUse: (useTag && !whens.includes(useTag)) ? useTag : "", when: whens, whenAny: either, weapons, foes, onlyFor, notFor: [...(modifier.notFor ?? [])].map(name => String(name).trim().toLowerCase()).filter(Boolean), notGroups, perAlly: modifier.perAlly ?? "", perAllyMost: modifier.perAllyMost ?? 0, extraType: modifier.extraType ?? "", extraTypeDice: modifier.extraTypeDice ?? 0, allyNamed: String(modifier.allyNamed ?? "").trim().toLowerCase(), unless: [...(modifier.unless ?? [])], within: modifier.within ?? 0, allyWithin: modifier.allyWithin ?? 0, allyMin: modifier.allyMin ?? 0, craft, versusKinds: [...(modifier.versusKinds ?? [])], rider: !!modifier.rider, goesWith: modifier.goesWith ?? "",
        differentTargets: !!modifier.differentTargets, heirloom: !!modifier.heirloom, costsForce: !!modifier.costsForce, onePoint: !!modifier.onePoint, extraDamage: String(modifier.extraDamage ?? "").includes("@") ? readyDice(String(modifier.extraDamage).replace(/@[a-zA-Z][\w.]*/g, name => (name === "@otherWeapon") ? name : String(resolve(item, name, modifier)))) : (modifier.extraDamage ?? ""), confirm: !!modifier.confirm, attacks: modifier.attacks ?? 0, darkSide: modifier.darkSide ?? 0, dice: modifier.dice ?? 0, shots: modifier.shots ?? 0, per: modifier.per ?? "", max: modifier.max ?? 1, span: modifier.per === "item" ? (s.limit ?? "") : (modifier.per ?? "")
      };
      let target = modifier.target;
      // A bonus of a type made higher (received or given): weighed where bonuses of that type are added up.
      if ( (target === "bonus.more") || (target === "bonus.gives") ) {
        const amount = (modifier.value ?? 0) + (modifier.formula ? resolve(item, modifier.formula, modifier) : 0);
        if ( target === "bonus.more" ) boosts[(modifier.type ?? "").toLowerCase()] = (boosts[(modifier.type ?? "").toLowerCase()] ?? 0) + amount;
        reminders.push({ target, value: amount, condition: "", group: "", type: (modifier.type ?? "").toLowerCase(), source: item.name, versus: "", special: "", ...link });
        continue;
      }
      if ( target === "defense.@chosen" ) target = `defense.${s.chosenDefense || "reflex"}`;
      if ( target === "skill.@chosen" ) {
        if ( !s.chosenSkill ) { pending.push(item.name); continue; } // no skill chosen yet
        target = `skill.${s.chosenSkill}`;
      }
      let group = modifier.group ?? "";
      if ( group === "@chosen" ) {
        group = (s.weaponGroup ?? "").trim();
        if ( !group ) { pending.push(item.name); continue; } // nothing chosen yet: cannot apply
      }
      if ( modifier.useSkill ) {
        substitutions.push({ skill: target.replace("skill.", ""), from: modifier.useSkill, source: item.name, use: modifier.skillUse ?? "", asks: !!modifier.confirm, when: [...(modifier.when ?? [])], unless: [...(modifier.unless ?? [])], untrained: !!modifier.onlyUntrained, keeps: !!modifier.keepsSkill, per: modifier.per ?? "", max: modifier.max ?? 1, item: itemId, index });
        continue;
      }
      // Damage reduction from different sources never adds up: treating it as one bonus type keeps the best.
      // (A speed of one kind is the best given, not their sum.)
      // (A Dark Side Score that counts for more is so many higher, however many things say so.)
      const type = /^(dr|darkSide\.counts|speed\.cap|moves\.(fly|swim|climb|burrow))$/.test(target) ? target : (modifier.type ?? "").toLowerCase();
      let amount = (modifier.value ?? 0) + (modifier.formula ? resolve(item, modifier.formula, modifier) : 0);
      if ( count > 0 ) {
        if ( modifier.nearEach ) amount *= count;
        if ( modifier.nearMax ) amount = Math.sign(amount) * Math.min(Math.abs(amount), Math.max(0, resolve(item, modifier.nearMax, modifier)));
      }
      if ( modifier.nearSquares > 0 && modifier.nearBase ) amount = modifier.nearBase + ((count > 0) ? amount : 0);
      // Bonuses of a kind something takes away while it lasts (an enemy that robs those near it of morale).
      if ( (amount > 0) && (without.includes(type) || lost.includes(type)) ) continue;
      for ( const key of expand(target) ) {
        // (Taken off attack rolls alone.)
        if ( (amount > 0) && robbed.includes(type) && key.startsWith("attack.") ) continue;
        // Damage reduction that depends on the hit: only against some damage types, or only when something is
        // true of the attack (the defender has cover from it). It is weighed when damage is applied.
        const only = [...(modifier.against ?? []), ...[...(modifier.againstTags ?? [])].map(tag => `tag:${String(tag).trim().toLowerCase()}`)];
        if ( (key === "dr") && !modifier.on && (whens.length || only.length) ) {
          reductions.push({ value: amount, bypass: [...(modifier.bypass ?? [])], only, when: whens, firm: !!modifier.firm, source: item.name });
          reminders.push({ target: key, value: amount, condition: modifier.condition ?? "", group, type, source: item.name, versus: "", special: "", ...link });
          continue;
        }
        // Damage of some kinds is halved: weighed when it lands.
        if ( key === "taken.half" ) { softened.push({ only, when: whens, except: [...(modifier.bypass ?? [])], source: item.name }); continue; }
        // So many more dice of damage from attacks of these types (a vulnerability): read by the attacker's damage roll.
        if ( key === "taken.dice" ) { moreDice.push({ only, value: amount, source: item.name }); continue; }
        // So much less for every die of damage of these types: read by the attacker's damage roll too.
        if ( key === "taken.perDie" ) { perDie.push({ only, value: amount, source: item.name }); continue; }
        if ( key.startsWith("action.") ) { reminders.push({ target: key, value: amount, condition: modifier.condition ?? "", group, type, source: item.name, versus: "", special: "", ...link }); continue; }
        if ( modifier.on || (key === "critRange") ) {
          reminders.push({ target: key, value: amount, condition: modifier.condition ?? "", group, type,
            source: item.name, versus: "", special: "", on: modifier.on ?? "", ...((key === "critRange") ? link : {}),
            // (What a line set off by a roll adds to that roll's damage, and the weapons it is tied to.)
            ...(modifier.on ? { dice: link.dice, afterCrit: link.afterCrit, extraType: link.extraType, weapons: link.weapons, when: whens } : {}) });
        }
        // Tied only to a state of the character, a bonus is simply in force while the state holds: its
        // condition text is then just the name of the rule, and it goes on the sheet like any plain bonus.
        else if ( (modifier.condition && !stateOnly) || group || modifier.versus || modifier.marked || modifier.kind || whens.length || modifier.confirm || modifier.dice
          || modifier.attacks || onlyFor.length || [...(modifier.notFor ?? [])].length || notGroups.length || modifier.rider || modifier.within || modifier.extraDamage || modifier.extraType || [...(modifier.unless ?? [])].length || either.length || weapons.length || foes.length || craft.length || modifier.perAlly || modifier.allyWithin || modifier.allyMin || [...(modifier.notSpecies ?? [])].length || modifier.holdingGroup || modifier.beyond || modifier.inLight || modifier.until || [...(modifier.versusKinds ?? [])].length || OFFSET_TYPES.has(type) ) {
          reminders.push({ target: key, value: amount, condition: modifier.condition ?? "", group, type,
            source: item.name, versus: modifier.versus ?? "", special: modifier.special ?? "", marked: !!modifier.marked,
            markSource: modifier.markedBy || item.name, markOwner: modifier.markOf ?? "", ...link });
        }
        else {
          flat.push({ target: key, value: amount, type, source: item.name });
          if ( key === "dr" ) reductions.push({ value: amount, bypass: [...(modifier.bypass ?? [])], firm: !!modifier.firm, source: item.name });
        }
      }
    }
  }
  // A distance limit another item raises.
  for ( const r of reminders ) if ( r.within && widened.has(r.source) ) r.within = Math.max(r.within, widened.get(r.source));
  // Dice another item makes larger.
  for ( const r of reminders ) if ( r.extraDamage && larger.has(r.source) ) r.extraDamage = bigger(r.extraDamage, larger.get(r.source));
  return {
    totals: stack(flat, boosts), reminders, substitutions, softened, moreDice, perDie, byType: bestByType(flat),
    // Each deflection bonus to Reflex Defense, with whose it is: for what ignores that of one thing alone.
    deflections: flat.filter(m => (m.target === "defense.reflex") && (m.type === "deflection") && (m.value > 0)).map(m => ({ source: m.source, value: m.value })),
    // Dodge and deflection bonuses to Reflex Defense, for what ignores them.
    dodge: flat.filter(m => (m.target === "defense.reflex") && ["dodge", "deflection"].includes(m.type) && (m.value > 0)).reduce((sum, m) => sum + m.value, 0), pending: [...new Set(pending)],
    // Each damage reduction with the damage types that get past it: see applicableDR in module/damage.mjs.
    reductions,
    // The competence bonuses inside the totals, for options that give them up (Assured Skill).
    competence: stack(flat.filter(entry => (entry.type === "competence") && (entry.value > 0)))
  };
}

/** The best bonus of each named type to each number: what is lost where something leaves that type out. Dodge bonuses add up. */
function bestByType(flat) {
  const out = {};
  for ( const e of flat ) {
    if ( !(e.value > 0) || !e.type ) continue;
    const t = out[e.target] ??= {};
    (t[e.type] ??= {})[e.source] = (t[e.type][e.source] ?? 0) + e.value;
  }
  for ( const t of Object.values(out) ) for ( const [type, by] of Object.entries(t) ) t[type] = STACKING.has(type) ? Object.values(by).reduce((a, b) => a + b, 0) : Math.max(...Object.values(by));
  return out;
}

/**
 * Add bonuses up by the stacking rules. Per number: every penalty counts; untyped, circumstance and dodge
 * bonuses all count; of each other type only the largest counts. Several copies of one talent count as
 * one source whose bonus is their sum (a talent taken twice says its bonus grows).
 */
export function stack(entries, more = {}) {
  const byTarget = new Map();
  for ( const e of entries ) {
    if ( !byTarget.has(e.target) ) byTarget.set(e.target, []);
    byTarget.get(e.target).push(e);
  }
  const totals = {};
  for ( const [target, list] of byTarget ) {
    let total = 0;
    const typed = new Map(); // type -> source -> summed bonus
    for ( const e of list ) {
      if ( (e.value < 0) || STACKING.has(e.type) ) { total += e.value; continue; }
      if ( !typed.has(e.type) ) typed.set(e.type, new Map());
      const sources = typed.get(e.type);
      sources.set(e.source, (sources.get(e.source) ?? 0) + e.value);
    }
    // (A type this creature receives higher: the bonus that counts is raised.)
    for ( const [type, sources] of typed ) { const best = Math.max(...sources.values()); total += best + ((best > 0) ? (more[type] ?? 0) : 0); }
    totals[target] = total;
  }
  return totals;
}

/** Whether a line is ruled out by the group of the weapon in use (a group that takes in another, heavy weapons and vehicle weapons, rules that one out too). */
const barred = (r, weaponGroup) => !!r.notGroups?.length && !!weaponGroup && r.notGroups.some(g => sameGroup(g, weaponGroup));

const sameGroup = (a, b) => { const x = a.trim().toLowerCase(), y = b.trim().toLowerCase(); return (x === y) || !!globalThis.CONFIG?.SAGA?.proficiencyIncludes?.[x]?.includes(y); };

/**
 * A line as it is shown on a roll: whose it is, then what it says. Words that already begin with their item's
 * name ("Cleave: once per round...") are not given it a second time.
 */
export function labelled(r, lead = "") {
  const source = String(r.source ?? ""), words = String(r.condition ?? "");
  const own = words.toLowerCase().startsWith(`${source.toLowerCase()}:`) ? words.slice(source.length + 1).trim() : words;
  return `${source}: ${lead}${own}`;
}

/**
 * What applies to one roll.
 * @param {object[]} reminders       From collectModifiers
 * @param {string[]} targets         Targets this roll counts as, e.g. ["skill.stealth", "skill.all"]
 * @param {string} [weaponGroup]     The weapon's group, for weapon rolls
 * @param {object} [context]        Who the roll is aimed at and who is rolling
 * @param {string[]} [context.against]  Uuids of the creatures the roller has targeted
 * @param {object} [context.abilities]  The roller's ability modifiers, for computed amounts
 * @param {string[]} [context.marks]    Names of the roller's own talents that have an effect on a targeted creature
 * @param {string[]} [context.triggers] What this roll set off: "crit", "natural20"
 * @returns {{bonus: number, notes: string[], triggered: string[]}}
 *   bonus: added to this roll with no one having to remember it; notes: reminders that may apply;
 *   triggered: what the roll's triggers set off
 */
export function rollModifiers(reminders, targets, weaponGroup = "", { against = [], abilities = {}, triggers = [], marks = [], skipPlain = false, when = [], sources = null, riders = null, distance = null, twoWeaponPenalty = 0, weaponNames = [], tags = [], allies = null, kinds = [], craft = "", leaves = [], have = null } = {}) {
  let bonus = 0;
  let dice = 0, late = 0;
  const extra = [], extraTypes = new Set(), typedDamage = [];
  // Which of the damage is of the type that comes with it: dice of its own, or so many of the weapon's.
  const typedPart = r => { if ( r.extraDamage || r.extraTypeDice ) typedDamage.push({ type: r.extraType, extra: r.extraDamage, dice: r.extraTypeDice }); };
  // A mark is a talent's name when it is the roller's own, and "uuid|name" when it is someone else's.
  const isMarked = r => marks.includes(r.markOwner ? `${r.markOwner}|${r.markSource ?? r.source}` : (r.markSource ?? r.source));
  // Penalties for making several attacks, and what works against them. Nothing here can turn into a bonus.
  let dualOffset = 0, multiPenalty = 0, multiOffset = 0, meleePenalty = 0, meleeOffset = 0;
  // Bonuses of a named type that come in by circumstance: the best of each type counts, as on the sheet.
  const typed = new Map();
  const add = raw => {
    // (A reroll's number, or one added once the roll is seen, is for the card's button: never part of the roll by itself.)
    if ( raw.kind === "reroll" ) return;
    // Counted once for each ally that stands where the rule says. With no map to count on, once.
    const kin = list => (list ?? []).filter(n => n.startsWith(raw.allyNamed)).length;
    const times = raw.perAlly ? Math.min(raw.perAllyMost || Infinity, Math.max(0, raw.allyNamed ? (allies?.named ? kin(allies.named[raw.perAlly]) : 1) : (allies?.[raw.perAlly] ?? 1))) : 1;
    const r = times === 1 ? raw : { ...raw, value: raw.value * times, dice: (raw.dice ?? 0) * times };
    if ( r.extraDamage ) for ( let i = 0; i < times; i++ ) extra.push(r.extraDamage);
    if ( r.extraType && times ) { extraTypes.add(r.extraType); typedPart(r); }
    if ( r.type === "dual weapon" ) { dualOffset = Math.max(dualOffset, r.value); dice += r.dice ?? 0; return; }
    if ( r.type === "into melee" ) { if ( r.value < 0 ) meleePenalty += r.value; else meleeOffset = Math.max(meleeOffset, r.value); return; }
    if ( r.type === "multiattack" ) { if ( r.value < 0 ) multiPenalty += r.value; else multiOffset += r.value; dice += r.dice ?? 0; return; }
    const stacks = (r.value < 0) || !r.type || STACKING.has(r.type);
    if ( stacks ) bonus += r.value;
    else typed.set(r.type, Math.max(typed.get(r.type) ?? 0, r.value));
    dice += r.dice ?? 0;
    if ( r.afterCrit ) late += r.dice ?? 0;
  };
  // Bonuses of one named type do not add up: only the best is counted, so only the best is named.
  const named = new Map();
  const say = r => {
    const value = r.value ? `${r.value > 0 ? "+" : ""}${r.value}` : "";
    const more = [r.dice ? `${r.dice > 0 ? "+" : ""}${r.dice} ${Math.abs(r.dice) === 1 ? "die" : "dice"}` : "", r.extraDamage ? `+${r.extraDamage}` : ""].filter(Boolean).join(" ");
    // (A line that only ties something to its item, a use's action say, has nothing to tell.)
    if ( !value && !more && !r.condition ) return;
    const line = [`${r.source}:`, value, more, r.condition].filter(Boolean).join(" ");
    const alone = (r.value > 0) && r.type && !STACKING.has(r.type) && !OFFSET_TYPES.has(r.type) && !r.dice && !r.extraDamage;
    if ( !alone ) return notes.push(line);
    const best = named.get(r.type);
    if ( best && (best.value >= r.value) ) return;
    if ( best ) notes[best.at] = line; else notes.push(line);
    named.set(r.type, { value: r.value, at: best ? best.at : notes.length - 1 });
  };
  const notes = [];
  const triggered = [], setOff = [];
  for ( const r of reminders ) {
    if ( !targets.includes(r.target) || (leaves.length && (r.value > 0) && leaves.includes(r.type)) ) continue;
    // (What it does to a Force Point's dice is no part of the roll itself.)
    if ( ["forceAdds", "forcePlus", "forceStep", "forceReroll", "forceInstead", "quicker", "asTwenty", "asTen", "fixed", "rerollDie", "rerollLowest", "untrained", "barred", "unbarred"].includes(r.kind) ) continue;
    if ( r.skillUse && !when.includes(r.skillUse) ) continue;
    if ( r.group && !(weaponGroup && sameGroup(r.group, weaponGroup)) ) continue;
    if ( barred(r, weaponGroup) ) continue;
    // Only for rolls of certain powers or uses: any other roll never sees it. (Or for all but some.)
    if ( r.onlyFor?.length && !r.onlyFor.some(tag => tags.includes(tag)) ) continue;
    if ( r.notFor?.length && r.notFor.some(tag => tags.includes(tag)) ) continue;
    if ( r.on ) {
      // (One tied to a weapon is set off by that weapon's rolls alone, where the roll says which weapon it is.)
      if ( r.weapons?.length && weaponNames.length && !r.weapons.some(name => weaponNames.includes(name)) ) continue;
      if ( triggers.includes(r.on) ) {
        triggered.push(labelled(r));
        // Dice it adds to the damage of a roll that set it off (a crystal's die more on a critical hit): of the weapon's own kind, or of a type of their own.
        // (Or a number, where the line is tied to circumstances that all hold: a Strength bonus counted once more in two hands.)
        if ( r.dice > 0 ) setOff.push({ dice: r.dice, late: !!r.afterCrit, type: r.extraType ?? "" });
        else if ( r.value && r.when?.length && !r.condition && r.when.every(key => when.includes(key)) ) setOff.push({ dice: 0, bonus: r.value, late: false, type: "", source: r.source });
      }
      continue;
    }
    // Ruled out by something that is true of this attack, or by a target too far off for it.
    if ( (r.unless ?? []).some(key => when.includes(key)) ) continue;
    if ( (r.notSpecies ?? []).some(key => when.includes(key)) || (r.holdingGroup && !when.includes(`besides:${r.holdingGroup}`)) ) continue;
    if ( r.within && when.includes("ranged") && (distance !== null) && (distance > r.within) ) continue;
    // Only aboard a vehicle of certain kinds.
    if ( r.craft?.length && !r.craft.some(k => [craft].flat().includes(k)) ) continue;
    // A defense that is only against certain kinds of effect.
    if ( r.versusKinds?.length && !r.versusKinds.some(kind => kinds.includes(kind)) ) continue;
    // Only with enough allies next to the target, counted on the map; with no map, one the player ticks is taken at their word.
    if ( r.allyMin && !(allies ? (((r.allyNamed && allies.named) ? allies.named.allyNearTarget.filter(n => n.startsWith(r.allyNamed)).length : (allies.allyNearTarget ?? 0)) >= r.allyMin) : r.confirm) ) continue;
    // Only with an ally near enough. With no map to measure on, one the player ticks is taken at their word.
    if ( r.allyWithin && !(allies ? ((allies.nearest ?? 9999) <= r.allyWithin) : r.confirm) ) continue;
    // Only with certain weapons, by name or group; and where it names several circumstances of which one is enough.
    if ( r.weapons?.length && !r.weapons.some(name => weaponNames.includes(name)) ) continue;
    if ( r.whenAny?.length && !r.whenAny.some(key => when.includes(key)) ) continue;
    if ( r.foes?.length && !r.foes.some(key => when.includes(key)) ) continue;
    // It goes with an option of the same item: it counts when that option was ticked, and only then.
    if ( r.rider ) {
      if ( !(r.goesWith ? r.goesWith.split(",").some(n => riders?.has(n.trim())) : riders?.has(r.source)) || !(r.when ?? []).every(key => when.includes(key)) ) continue;
      add(r);
      say(r);
      continue;
    }
    // Tied to circumstances of the attack: it counts when all of them hold, and not at all otherwise.
    // One that needs the player's say-so counts only once they have ticked it (its source is then among "sources").
    if ( r.when?.length || r.whenAny?.length || r.weapons?.length || r.foes?.length || (r.craft?.length && !r.condition && !r.kind) || r.perAlly || r.allyWithin || r.allyMin || r.versusKinds?.length || ((r.notSpecies?.length || r.holdingGroup) && !r.condition) || r.confirm ) {
      if ( !(r.when ?? []).every(key => when.includes(key)) ) continue;
      if ( r.perAlly && !when.includes(r.perAlly) ) continue;
      if ( r.confirm && !sources?.has(r.source) ) continue;
      // Tied to the creature this item (or another) has marked as well: then it must be that creature.
      if ( r.marked && !isMarked(r) ) continue;
      // (And one against a single creature, or anyone but it, only then.)
      if ( r.versus && !(r.versus.startsWith("!") ? (against.length && !against.includes(r.versus.slice(1))) : against.includes(r.versus)) ) continue;
      add(r);
      say(r);
      continue;
    }
    // An option ticked on the attack carries its damage with it: the same item's lines for this roll count too.
    if ( sources?.has(r.source) && r.condition && !r.kind && !r.marked && !r.versus ) {
      add(r);
      say(r);
      continue;
    }
    if ( r.marked ) {
      const value = r.value ? `${r.value > 0 ? "+" : ""}${r.value} ` : "";
      if ( isMarked(r) ) {
        // The target is the one this talent marked: add it (its dice and extra damage too), and say so.
        add(r);
        notes.push(r.value ? `${r.source}: ${value}applied against ${r.markOwner ? "the" : "your"} marked target` : labelled(r));
      }
      // Nobody targeted: it cannot be told who this is aimed at, so remind. Someone else targeted: silent.
      else if ( !against.length && r.condition ) notes.push(labelled(r, value));
      continue;
    }
    // Against anyone but one creature: only once it is known whom this is aimed at.
    if ( r.versus?.startsWith("!") ) {
      if ( against.length && !against.includes(r.versus.slice(1)) ) { add(r); say(r); }
      else if ( !against.length && r.condition ) notes.push(labelled(r, r.value ? `${r.value > 0 ? "+" : ""}${r.value} ` : ""));
      continue;
    }
    if ( r.versus ) {
      if ( against.includes(r.versus) ) {
        // Aimed at the very creature this applies against: add it, and say so.
        const amount = (r.kind === "reroll") ? 0 : (r.value ?? 0) + (r.special === "noStrength" ? -Math.max(0, abilities.str ?? 0) : 0);
        // (A bonus of a named type is weighed with the others of its type: the best counts.)
        if ( (amount > 0) && r.type && !STACKING.has(r.type) && !OFFSET_TYPES.has(r.type) ) typed.set(r.type, Math.max(typed.get(r.type) ?? 0, amount)); else bonus += amount;
        // (Its dice and extra damage count against that creature as its number does.)
        if ( r.kind !== "reroll" ) { dice += r.dice ?? 0; if ( r.afterCrit ) late += r.dice ?? 0; if ( r.extraDamage ) extra.push(r.extraDamage); if ( r.extraType ) { extraTypes.add(r.extraType); typedPart(r); } }
        if ( amount ) notes.push(`${r.source}: ${amount > 0 ? "+" : ""}${amount} applied against this target`);
        else if ( r.condition ) notes.push(labelled(r));
      }
      else if ( !against.length && r.condition ) {
        // Nobody targeted, so it cannot be told who this is aimed at: remind, in case.
        const value = r.value ? `${r.value > 0 ? "+" : ""}${r.value} ` : "";
        notes.push(labelled(r, value));
      }
      // Aimed at somebody else: it does not apply, and nothing is said.
      continue;
    }
    // Tied to this kind of roll and to nothing else: it simply counts, and is named.
    if ( r.onlyFor?.length && !r.condition && !r.kind ) { add(r); say(r); continue; }
    if ( r.condition ) {
      // With skipPlain the player chooses these in the roll dialog (see rollOptions), so nothing is said here.
      if ( skipPlain ) continue;
      const value = r.value ? `${r.value > 0 ? "+" : ""}${r.value} ` : "";
      notes.push(labelled(r, value));
    }
    // (Bonuses of one type do not add up: two Weapon Focus feats that both fit this weapon.)
    else if ( r.type && !OFFSET_TYPES.has(r.type) ) add(r);
    else if ( r.kind !== "reroll" ) { bonus += r.value; dice += r.dice ?? 0; if ( r.extraDamage ) extra.push(r.extraDamage); if ( r.extraType ) { extraTypes.add(r.extraType); typedPart(r); } }
  }
  // (A type this creature receives higher: what counts of it is raised.)
  const more = {};
  for ( const r of reminders ) if ( r.target === "bonus.more" ) more[r.type] = (more[r.type] ?? 0) + (r.value ?? 0);
  // (Where the roller's standing bonuses of each type are told (have: the sheet's best by type), one that comes in by circumstance counts
  // only by what it is over the standing one of its type: two insight bonuses to one roll do not add up.)
  const held = type => have ? Math.max(0, ...targets.map(t => have[t]?.[type] ?? 0)) : 0;
  for ( const [type, value] of typed ) bonus += held(type) ? Math.max(0, value - held(type)) : value + ((value > 0) ? (more[type] ?? 0) : 0);
  // Two weapons: the penalty, less the best mastery, never better than nothing. Then every multiple-attack
  // penalty together, less whatever reduces them, again never better than nothing.
  // (Only an attack roll is asked the price of two weapons: a side question about the same attack, such as what it ignores, is not.)
  const dual = Math.min(0, (targets.some(t => String(t).startsWith("attack.")) ? twoWeaponPenalty : 0) + dualOffset);
  const several = Math.min(0, dual + multiPenalty + multiOffset);
  // Shooting into a melee: the penalty, less whatever offsets it. Never a bonus.
  bonus += Math.min(0, meleePenalty + meleeOffset);
  bonus += several;
  // (late: those of its dice a critical hit does not double.)
  return { bonus, dice, ...(late ? { late } : {}), extra, ...(extraTypes.size ? { extraTypes: [...extraTypes] } : {}), ...(typedDamage.length ? { typed: typedDamage } : {}), several, notes: [...new Set(notes)], triggered: [...new Set(triggered)], ...(setOff.length ? { setOff } : {}) };
}

/**
 * The lowest natural roll that threatens a critical hit with a weapon of this group. 20 unless a talent
 * widens it. Only a natural 20 hits automatically; a lower threat is a critical hit only if it hits.
 */
/**
 * The margin by which an attack that beats its target's defense is a critical hit, from whatever says so for
 * this roll (by its tags). Null: nothing does.
 */
export function critMargin(reminders, tags = []) {
  let least = null;
  for ( const r of reminders ) {
    if ( (r.target !== "critMargin") || r.on ) continue;
    if ( r.onlyFor?.length && !r.onlyFor.some(tag => tags.includes(tag)) ) continue;
    if ( (least === null) || (r.value < least) ) least = r.value;
  }
  return least;
}

/**
 * What a target's Reflex Defense loses to an attack that ignores deflection bonuses: all of them, or those of the things named alone
 * (another's then still stands). The best bonus is the one that counted.
 */
export function deflectionLost(reminders, theirs, tags = []) {
  const on = (reminders ?? []).filter(r => (r.target === "ignore.deflection") && (r.value > 0) && (!r.onlyFor?.length || r.onlyFor.some(t => tags.includes(t))));
  if ( !on.length || !theirs?.length ) return 0;
  // (One thing's bonuses add up: a talent taken twice.)
  const best = list => { const by = new Map(); for ( const d of list ) by.set(d.source, (by.get(d.source) ?? 0) + d.value); return Math.max(0, ...by.values()); };
  const names = on.map(r => String(r.forItem ?? "").trim().toLowerCase());
  return best(theirs) - (names.includes("") ? 0 : best(theirs.filter(d => !names.some(n => d.source.toLowerCase().startsWith(n)))));
}

export function critThreshold(reminders, weaponGroup = "", { when = null, sources = null, weaponNames = [] } = {}) {
  let lowest = 20;
  for ( const r of reminders ) {
    if ( (r.target !== "critRange") || r.on ) continue;
    if ( r.foes?.length && !r.foes.some(key => when?.includes(key)) ) continue;
    // (Asked about, or tied to circumstances: only where the roll says they hold.)
    if ( r.confirm ? !sources?.has(r.source) : r.condition ) continue;
    if ( (r.when?.length || r.unless?.length) && (!when || !(r.when ?? []).every(k => when.includes(k)) || (r.unless ?? []).some(k => when.includes(k))) ) continue;
    if ( r.weapons?.length && !r.weapons.some(name => weaponNames.includes(name)) ) continue;
    if ( r.group && !(weaponGroup && sameGroup(r.group, weaponGroup)) ) continue;
    if ( barred(r, weaponGroup) ) continue;
    if ( (r.value >= 2) && (r.value < lowest) ) lowest = r.value;
  }
  return lowest;
}

/** A one-line description of a modifier, for the item sheet ("" for one with nothing to tell). */
export const describeModifier = (modifier, labelFor) => modifierWords(modifier, labelFor);

/**
 * A modifier's option and limit as short tags for the item sheet: ["reroll", "keep the better", "2 per encounter"].
 * @param {object} modifier
 * @param {(key: string, data?: object) => string} loc   Localizer for keys under SAGA.Edit
 */
export function modifierTags(modifier, loc) {
  const tags = [];
  if ( modifier.kind ) tags.push(loc(`kinds.${modifier.kind}`));
  if ( ["reroll", "rollTwice"].includes(modifier.kind) ) tags.push(loc(`keeps.${modifier.keep}`));
  if ( modifier.kind === "minDie" ) tags.push(loc("dieSays", { from: modifier.dieFrom, to: modifier.dieTo, as: modifier.dieAs }));
  if ( modifier.per === "item" ) tags.push(loc("periods.item"));
  else if ( modifier.per ) tags.push(loc("perSays", { max: modifier.max, per: loc(`periodWords.${modifier.per}`) }));
  return tags;
}

/* -------------------------------------------- */
/*  What a check's dialog offers                */
/* -------------------------------------------- */

/**
 * Sort the reminders that touch a check into what the roll dialog and the chat card offer, going by each
 * modifier's "kind". Nothing is read from its wording. Reminders aimed at one creature, at a marked target or waiting for a trigger are left to
 * rollModifiers, which applies them by itself.
 * @param {object[]} reminders   From collectModifiers
 * @param {string[]} targets     Modifier targets this roll counts as
 * @param {string} [weaponGroup] The group of the weapon in use
 * @param {object} [o]
 * @param {string[]} [o.when]       Circumstances of the attack already known
 * @param {string[]} [o.undecided]  Circumstances the player has yet to choose
 * @returns {{bonuses: object[], notes: object[], take10: object[], take20: object[], twice: object[], rerolls: object[]}}
 *   bonuses  a number to add if the player says the condition holds
 *   notes    special uses and rules in words
 *   take10 / take20  traits that widen when the character may take 10 or 20
 *   twice    ways to roll two dice and keep one, chosen before rolling
 *   rerolls  rerolls decided after seeing the roll; they become buttons on the chat card
 *   floor    low die results that count as a higher one (Exceptional Skill), applied by the roll
 */
export function rollOptions(reminders, targets, weaponGroup = "", { when = [], undecided = [], distance = null, weaponNames = [], tags = [], craft = "", marks = [], sources = null } = {}) {
  const out = { bonuses: [], notes: [], take10: [], take20: [], twice: [], rerolls: [], forceDice: [], fixed: [], dieRerolls: [], quicker: [], floor: null };
  // "Whenever you reroll this, keep the better result": gives no reroll, and decides which result stands on every reroll there is.
  let keepsBetter = "";
  for ( let r of reminders ) {
    if ( !targets.includes(r.target) || r.on || r.versus || r.rider ) continue;
    // Tied to a marked creature: a way of rolling it is offered when that creature is the one aimed at; anything else is rollModifiers'.
    if ( r.marked && !(r.kind && marks.includes(r.markOwner ? `${r.markOwner}|${r.markSource ?? r.source}` : (r.markSource ?? r.source))) ) continue;
    // A reroll that waits for a Force Point spent on the roll: offered, and shown on the card once one is.
    const waitsForce = (r.kind === "reroll") && (r.when ?? []).includes("forceSpent");
    if ( waitsForce ) r = { ...r, when: r.when.filter(k => k !== "forceSpent") };
    // One for a single use of a skill belongs only to rolls of that use.
    if ( r.skillUse && !when.includes(r.skillUse) ) continue;
    if ( barred(r, weaponGroup) ) continue;
    if ( r.onlyFor?.length && !r.onlyFor.some(tag => tags.includes(tag)) ) continue;
    if ( r.craft?.length && !r.craft.some(k => [craft].flat().includes(k)) ) continue;
    if ( (r.unless ?? []).some(key => when.includes(key)) ) continue;
    if ( (r.notSpecies ?? []).some(key => when.includes(key)) || (r.holdingGroup && !when.includes(`besides:${r.holdingGroup}`)) ) continue;
    if ( r.within && when.includes("ranged") && (distance !== null) && (distance > r.within) ) continue;
    if ( r.weapons?.length && !r.weapons.some(name => weaponNames.includes(name)) ) continue;
    if ( r.foes?.length && !r.foes.some(key => when.includes(key)) ) continue;
    // Only on a roll made with another item's option taken (a reroll of the damage of a Rapid Shot), where the roll says what was taken.
    if ( r.goesWith && sources && !sources.some(name => String(name).trim().toLowerCase() === r.goesWith.trim().toLowerCase()) ) continue;
    // Tied to circumstances of the attack. Unless it needs the player's say-so it counts by itself, so it
    // is no option. If it does, it is offered where its circumstances hold, or may yet be chosen.
    if ( r.when?.length || r.whenAny?.length || r.weapons?.length || r.foes?.length || r.perAlly || r.allyWithin || r.allyMin || r.confirm ) {
      if ( !r.confirm && !r.kind ) continue;
      if ( !(r.when ?? []).every(key => when.includes(key) || (!r.kind && undecided.includes(key))) ) continue;
      if ( r.whenAny?.length && !r.whenAny.some(key => when.includes(key) || undecided.includes(key)) ) continue;
    }
    // One for a weapon group belongs only to attacks with that group.
    if ( r.group && !(weaponGroup && sameGroup(r.group, weaponGroup)) ) continue;
    if ( !r.kind && !r.condition ) continue;
    const label = r.condition ? labelled(r) : r.source;
    // Enough to find the modifier again and count its uses.
    const use = { label, source: r.source, item: r.item, index: r.index, per: r.per, max: r.max, span: r.span, action: r.action, actionTimes: r.actionTimes ?? 1, replaces: !!r.replaces, shape: r.shape ?? "", shapeSize: r.value ?? 0, sprays: (r.when ?? []).includes("autofire"), skillUse: r.skillUse ?? "", shots: r.shots ?? 0, attacks: r.attacks ?? 0, differentTargets: !!r.differentTargets, short: r.heirloom ? r.condition : r.source, costsForce: !!r.costsForce, onePoint: !!r.onePoint, raisesDark: (r.kind === "forceDie") ? 0 : (r.darkSide ?? 0) };
    switch ( r.kind ) {
      // "add": no new die, an amount added to the result after seeing it (Hyperdriven).
      case "reroll": out.rerolls.push({ ...use, keep: r.keep, bonus: (r.keep === "add") ? (r.value ?? 0) : (r.rerollBonus ?? 0) + (r.value ?? 0), forceBack: !!r.forceBack, withSkill: r.rerollSkill ?? "", costsForce: !!r.costsForce, needsForce: waitsForce }); break;
      case "rerollKeeps": keepsBetter = r.source; break;
      // One die of a damage roll rolled again.
      case "rerollDie": case "rerollLowest": out.dieRerolls.push({ ...use, kind: r.kind }); break;
      // (Tied to this very roll by a tag: it is not a choice, it is how the roll is made. Unless it takes a Force Point.)
      case "rollTwice": out.twice.push({ ...use, keep: r.keep === "second" ? "better" : r.keep, dropCompetence: r.dropCompetence, tied: !!r.onlyFor?.length && !r.costsForce, count: Math.max(2, r.dice || 2) }); break;
      // More dice when a Force Point is spent on the roll, the best one kept.
      case "forceDie": out.forceDice.push({ ...use, dice: Math.max(1, r.value || 1), darkSide: r.darkSide ?? 0 }); break;
      // What they do to a Force Point's dice is asked for when one is spent.
      case "forceAdds": case "forcePlus": case "forceStep": case "forceReroll": case "forceInstead": break;
      // A die that already shows so much counts as a 20; somebody else makes the check, at a number that stands.
      case "asTen": out.rerolls.push({ ...use, keep: "ten" }); break;
      // (Opens a skill to one untrained: asked before the roll, see untrainedWays in skilluse.mjs.)
      case "untrained": break;
      // (Rules the roll out before it is made: see barredBy.)
      case "barred": case "unbarred": break;
      case "asTwenty": out.rerolls.push({ ...use, keep: "twenty", least: r.value || 20 }); break;
      case "fixed": out.fixed.push({ ...use, value: r.value }); break;
      // (Offered where what the use takes is chosen; on an attack, as a choice that makes another option cost less.)
      case "quicker": if ( targets.some(t => t.startsWith("attack.")) ) out.quicker.push(use); break;
      case "take10": out.take10.push(use); break;
      case "take20": out.take20.push(use); break;
      // Always in force, so the roll applies it by itself.
      case "minDie": out.floor = { source: r.source, from: r.dieFrom, to: r.dieTo, as: r.dieAs }; break;
      default:
        if ( r.value || r.dice || r.attacks ) out.bonuses.push({ ...use, value: r.value, dice: r.dice ?? 0 });
        else out.notes.push(use);
    }
  }
  if ( keepsBetter ) out.rerolls = out.rerolls.map(o => (o.keep === "second") ? { ...o, keep: "better", keptBy: keepsBetter } : o);
  return out;
}

/**
 * Whether an option's own circumstances hold for a roll as its window has it: all of "when", and one at least of "whenAny". Only a
 * circumstance the window settles ("settled") can rule it out by being absent.
 */
export function circumstancesHold(modifier, when, settled) {
  const may = key => when.includes(key) || !settled.has(key), any = modifier?.whenAny ?? [];
  return (modifier?.when ?? []).every(may) && (!any.length || any.some(may));
}

/**
 * What something of a character's does to the dice of a Force Point spent on a roll: so many sizes larger, dice that
 * come up below a number rolled again, and dice added to the result ("plus", with whose they are).
 */
export function forceDiceFor(reminders, targets, { group = "", when = [], tags = [], weaponNames = [] } = {}) {
  let step = 0, atLeast = 0, plus = 0, plusFrom = "", adds = 0, addsFrom = "";
  for ( const r of reminders ) {
    if ( !["forceAdds", "forcePlus", "forceStep", "forceReroll"].includes(r.kind) || !targets.includes(r.target) ) continue;
    if ( r.skillUse && !when.includes(r.skillUse) ) continue;
    if ( (r.when ?? []).some(k => !when.includes(k)) || (r.unless ?? []).some(k => when.includes(k)) ) continue;
    if ( r.group && !(group && sameGroup(r.group, group)) ) continue;
    if ( r.weapons?.length && !r.weapons.some(name => weaponNames.includes(name)) ) continue;
    if ( r.onlyFor?.length && !r.onlyFor.some(tag => tags.includes(tag)) ) continue;
    if ( r.kind === "forceAdds" ) { adds += r.value || 0; addsFrom = r.source; }
    else if ( r.kind === "forcePlus" ) { plus += r.value || 1; plusFrom = r.source; }
    else if ( r.kind === "forceStep" ) step += r.value || 1; else atLeast = Math.max(atLeast, r.value || 2);
  }
  return { step, atLeast, ...(plus ? { plus, plusFrom } : {}), ...(adds ? { adds, addsFrom } : {}) };
}

/** A fixed number, or the most the dice can show, that may stand in for a Force Point's roll. */
export function forceInsteadOf(reminders, targets, { group = "", tags = [] } = {}) {
  return reminders.filter(r => (r.kind === "forceInstead") && targets.includes(r.target) && !(r.group && !(group && sameGroup(r.group, group))) && !(r.onlyFor?.length && !r.onlyFor.some(t => tags.includes(t))));
}

/** What a thing costs of the turn, after whatever of the character's makes it cost something else. */
export function actionFor(reminders, deed, kind, times = 1, { when = [], tags = [] } = {}) {
  const r = (reminders ?? []).find(x => (x.target === `action.${deed}`) && x.action && (x.when ?? []).every(k => when.includes(k)) && (!x.onlyFor?.length || x.onlyFor.some(t => tags.includes(t))));
  return r ? { kind: r.action, times: r.actionTimes ?? 1, source: r.source } : { kind, times, source: "" };
}
