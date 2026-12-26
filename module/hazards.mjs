/**
 * Hazards: dangers with no statistics of a creature. A poison, a blizzard, an exposed conduit.
 *
 *     A hazard is an item of its own type. Used, it makes one attack roll against a defense of each creature it is
 *     aimed at (the tokens targeted, or else those selected); a hit deals its damage and whatever else it does
 *     (steps down the condition track, persistent or not, knocked prone), a miss half the damage where it says so.
 *     What it does is applied at once to the creatures the user may edit, and offered as a button otherwise.
 *
 *     One that comes back each round leaves an effect on whoever it hit, and attacks that creature again by
 *     itself at the start of each of its turns, until the effect is taken off: by a suggested skill that ends it
 *     (treating a poison), by a miss where one miss ends it (a poison), or by hand. One that acts on an initiative
 *     count of its own can be put in the turn order, and asks the GM for its targets when its turn comes.
 *
 *     Everything it does comes from its fields. See HazardData in data/item.mjs.
 */
import { sfx, ownsOf } from "./sounds.mjs";
import { rollModifiers, rollOptions } from "./modifiers.mjs";
import { SAGA } from "./config.mjs";
import { immuneTo as turnedAway, immunityText } from "./immunity.mjs";
import { relay, onRelay } from "./relay.mjs";
import { applyDamageTo, reworkDamage, standingDamage, takeBackDamage } from "./damage.mjs";
import { tokensNear, coverFromPoint, coverForTokens, spaceOf } from "./cover.mjs";
import { areaOutcome, shareOf, inArea, groupDice } from "./area.mjs";
import { placeArea } from "./placement.mjs";
import { startFor } from "./effects.mjs";
import { under } from "./fleet.mjs";
import { takeAction } from "./turn.mjs";

import { persistentFor, persistentEnds } from "./recovery.mjs";
const ID = "saga-edition";
const H = (key, data) => data ? game.i18n.format(`SAGA.Hazard.${key}`, data) : game.i18n.localize(`SAGA.Hazard.${key}`);
const escape = text => foundry.utils.escapeHTML(String(text ?? ""));
const signed = n => `${n >= 0 ? "+" : "−"}${Math.abs(n)}`;

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** Whether a creature is untouched by a hazard that harms only the living. */
export function immuneTo(h, target) {
  // (One that works through bare skin spares whoever wears armor sealed against the air: `bareSkinOnly`.)
  return (!!h.livingOnly && (!!target.droid || !!target.vehicle)) || (!!h.bareSkinOnly && !!target.sealed) || !!immunityTo(h, target);
}

/** The immunity of the creature's that turns the hazard away, by the kinds of effect the hazard is. */
export function immunityTo(h, target) {
  return turnedAway(target.immune ?? [], [...(h.kinds ?? [])], h.grade ?? null);
}

/** The defense a hazard is set against: the creature's own, less what its armor adds where the hazard ignores that. */
export function defenseAgainst(h, target) {
  const d = target.defenses?.[h.defense];
  const total = (typeof d === "number") ? d : (d?.total ?? 10);
  // (What guards it against hazards, or against this kind of them, and is not in the figure on its sheet.)
  const more = target.guards?.(h.defense, ["hazard", ...[...(h.kinds ?? [])]]) ?? 0;
  // (Armor sealed against the air still counts against one that says so: leeches.)
  return total + more - ((h.ignoresEquipment && (typeof d === "object") && !(h.sealedCounts && target.sealed)) ? (d?.armor ?? 0) : 0);
}

/**
 * How one creature fares against a hazard's attack.
 * @param {object} h        The hazard's fields
 * @param {object} target   { defenses, droid, vehicle }
 * @param {object} roll     { natural, total }: null when the hazard makes no attack
 * @param {number} damage   What its damage dice came to
 * @returns {{immune: boolean, hit: boolean, defense: number|null, amount: number, steps: number}}
 */
export function judgeHazard(h, target, roll, damage = 0) {
  if ( immuneTo(h, target) ) return { immune: true, entry: immunityTo(h, target), hit: false, defense: null, amount: 0, steps: 0 };
  // What it is to a creature of this kind: left alone, hit without a roll, or attacked so much better or worse.
  const v = versusFor(h, target);
  if ( v.immune ) return { immune: true, spared: true, hit: false, defense: null, amount: 0, steps: 0 };
  if ( v.sure ) roll = null;
  else if ( roll && v.attack ) roll = { ...roll, total: roll.total + v.attack };
  if ( (h.attack === null) || (h.attack === undefined) || !h.defense || !roll ) return { immune: false, hit: true, defense: null, amount: damage, steps: h.steps ?? 0, by: null };
  const defense = defenseAgainst(h, target), told = v.attack ? { total: roll.total } : {};
  // Over an area it goes as any area attack: cover, Evasion, and a roll under 10 against nobody.
  if ( h.area && (h.defense === "reflex") ) {
    const o = areaOutcome({ ...roll, reflex: defense, cover: target.cover ?? "none", evasion: !!target.evasion, beside: !!target.beside });
    return { immune: false, hit: o.hit, defense, amount: (o.hit || h.halfOnMiss) ? shareOf(damage, o.share) : 0, steps: o.hit ? (h.steps ?? 0) : 0, reason: o.reason, by: o.hit ? roll.total - defense : null, ...told };
  }
  const hit = (roll.natural === 20) || ((roll.natural !== 1) && (roll.total >= defense));
  // (Worn against heat and cold: half the damage and no step on a hit, nothing on a miss.)
  const has = (list, key) => !!list && (list.has ? list.has(key) : [...list].includes(key));
  if ( has(target.rules, "halvesTemperature") && [...(h.kinds ?? [])].some(kind => ["heat", "cold"].includes(kind)) ) return { immune: false, hit, defense, amount: hit ? Math.floor(damage / 2) : 0, steps: 0, by: hit ? roll.total - defense : null, reason: "tempered", ...told };
  // (Evasion against what is no area but can be slipped: half on a hit, nothing on a miss.)
  if ( h.evasion && target.evasion ) return { immune: false, hit, defense, amount: hit ? Math.floor(damage / 2) : 0, steps: hit ? (h.steps ?? 0) : 0, by: hit ? roll.total - defense : null, reason: "evasion", ...told };
  return { immune: false, hit, defense, amount: hit ? damage : (h.halfOnMiss ? Math.floor(damage / 2) : 0), steps: hit ? (h.steps ?? 0) : 0, by: hit ? roll.total - defense : null, ...told };
}

/**
 * What a hazard is to a creature of a kind (its `versus` lines): every line whose conditions the creature meets counts.
 * @param {object} target   { species: string[], size, senses: string[], rules: Set|string[], statuses: Set|string[], attackMore }
 * @returns {{attack: number, immune: boolean, sure: boolean}}
 */
export function versusFor(h, target = {}) {
  const has = (list, key) => !!list && (list.has ? list.has(key) : [...list].includes(key));
  const order = Object.keys(SAGA.sizes ?? {}), low = s => String(s ?? "").trim().toLowerCase();
  const out = { attack: target.attackMore ?? 0, immune: false, sure: false, growDice: 0, killsAtThreshold: false };
  for ( const x of (h.versus ?? []) ) {
    if ( !(x.species || x.sizeUnder || x.sense || x.rule || x.status || x.armored) ) continue;
    if ( x.armored && !target.armored ) continue;
    if ( x.species && !(target.species ?? []).some(name => low(name) === low(x.species)) ) continue;
    if ( x.sizeUnder && !(target.size && (order.indexOf(target.size) >= 0) && (order.indexOf(target.size) < order.indexOf(x.sizeUnder))) ) continue;
    if ( x.sense && !(has(target.senses, x.sense) || has(target.rules, x.sense)) ) continue;
    if ( x.rule && !has(target.rules, x.rule) ) continue;
    if ( x.status && !has(target.statuses, x.status) ) continue;
    out.attack += x.attack ?? 0; out.immune ||= !!x.immune; out.sure ||= !!x.sure; out.growDice = Math.max(out.growDice, x.growDice ?? 0); out.killsAtThreshold ||= !!x.killsAtThreshold;
  }
  return out;
}

/**
 * The lines of "what else it does" that come about for one creature.
 * @param {object} r       How it fared (judgeHazard): { immune, hit, by, amount }
 * @param {object} state   The creature once that is done to it: { condition, bottom, hp, hits } (hits: how often it had hit it before)
 * @returns {object[]}     The riders, each with its place in the list (i)
 */
export function ridersFor(h, r, { condition = 0, bottom = 5, hp = null, hits = 0, size = "" } = {}) {
  if ( !r || r.immune ) return [];
  const order = Object.keys(SAGA.sizes ?? {}), small = x => !x.sizeUnder || (!!size && (order.indexOf(size) < order.indexOf(x.sizeUnder)));
  // (One that moves a creature down the track on a miss as well can bring it to the bottom that way.)
  const fell = !r.hit && (h.riders ?? []).some(x => (x.on === "miss") && (x.steps < 0));
  return (h.riders ?? []).map((x, i) => ({ ...x, i })).filter(x => small(x)).filter(x => (x.on === "always")
    || ((x.on === "hit") && r.hit) || ((x.on === "miss") && !r.hit)
    || ((x.on === "margin") && r.hit && (r.by !== null) && (r.by !== undefined) && (r.by >= (x.margin ?? 0)))
    || ((x.on === "damaged") && (r.amount > 0))
    || ((x.on === "bottom") && (r.hit || fell) && (condition >= (bottom - (x.margin ?? 0))))
    || ((x.on === "zero") && (r.amount > 0) && (hp !== null) && (hp <= 0))
    || ((x.on === "hits") && r.hit && ((hits + 1) === (x.margin ?? 0))));
}

/** A hazard as it comes one of its ways, with a number added to its damage: what changes of its fields. */
export function variantOf(h, v = null, plus = 0, moved = 0) {
  let damage = v?.damage || h.damage || "";
  // (By the squares its target moved this turn: nothing to one that stayed where it was, so many dice more for each square.)
  if ( v?.perMoved ) damage = (moved > 0) ? moreDice(damage, v.perMoved * moved) : "";
  if ( damage && ((v?.times ?? 1) > 1) ) damage = timesDamage(damage, v.times);
  const add = part => { const s = String(part).trim(); damage = damage ? `${damage} ${/^[-+\u2212]/.test(s) ? `${s[0] === "+" ? "+" : "-"} ${s.slice(1).trim()}` : `+ ${s}`}` : s.replace(/^\+\s*/, ""); };
  if ( v?.more ) add(v.more);
  if ( plus ) add((plus > 0) ? `${plus}` : `-${Math.abs(plus)}`);
  const attacks = (h.attack !== null) && (h.attack !== undefined);
  return { attack: v?.sure ? null : attacks ? h.attack + (v?.attack ?? 0) : h.attack, damage, damageType: v?.damageType || h.damageType || "", ignoresSR: !!h.ignoresSR || !!v?.ignoresSR, variant: v?.label ?? "", variants: [], plus: "" };
}

/** What those aboard a craft take of what a hazard did to it: all of it or half of it on a hit, less the craft's damage threshold where it covers them. */
export function aboardShare(h, r, { threshold = 0, covered = true } = {}) {
  if ( !h.aboard || !r || r.immune ) return { amount: 0, less: 0 };
  const base = (h.aboard === "half") ? (r.hit ? Math.floor((r.amount ?? 0) / 2) : 0) : (r.amount ?? 0), less = (h.aboardLess && covered) ? threshold : 0;
  return { amount: Math.max(0, base - less), less: Math.min(base, less) };
}

/** Damage for so many of something: each count of dice, and each plain number, that many times. */
export const timesDamage = (formula, n) => String(formula ?? "").replace(/(\d+)(d\d+)?/g, (m, a, die) => `${Number(a) * n}${die ?? ""}`);

/** So many dice more: added to the first dice of a formula. */
export const moreDice = (formula, n) => n ? String(formula ?? "").replace(/(\d+)(?=d\d)/, count => `${Math.max(0, Number(count) + n)}`) : formula;
/** Charges set off together: two dice more each time their number doubles. */
export const togetherDice = n => (n > 1) ? 2 * Math.floor(Math.log2(n)) : 0;

/** Those that come back when the GM says so (a mark on the creature's sheet), not by the count of a fight. */
const SAID_BACK = ["minute", "hour", "day", "once", "other"];
/** Whether a hazard comes back by itself for a creature it has hit. */
export const lingers = h => ["turnStart", "ownerTurn", "initiative", "forcePoint", "minute", "hour", "day"].includes(h.recurs) || (h.skills ?? []).some(s => s.ends) || !!h.persistent;

/** What a hazard is when it comes back: with no attack roll, against another defense, with neither damage nor steps, where it says so. */
export function whenBack(h, back = 0) {
  // (Its attack may rise each time it returns: a flood that deepens.)
  const rises = (h.againAttackPer ?? 0) * (back + 1), base = h.againAttack ?? h.attack;
  const out = { ...h, attack: h.againSure ? null : (((base === null) || (base === undefined)) ? base : base + rises), defense: h.againDefense || h.defense, damage: h.againDamage || h.damage, steps: h.againSteps || h.steps };
  return h.againHarmless ? { ...out, damage: "", steps: 0, prone: false, grabs: "", setsHazard: "", harmless: true } : out;
}
/** What a miss does to one that stays: "ends" it, leaves it to "stay" (or to come back for one it has not hit yet), or nothing (""). */
export function afterMiss(h, { by = 0, row = 0 } = {}) {
  if ( h.endsOnMiss || (h.endsAfterMisses && (row >= h.endsAfterMisses)) || (h.endsOnMissBy && (by >= h.endsOnMissBy)) ) return "ends";
  return (h.endsOnMissBy || (h.staysOnMiss && COMES_BACK.includes(h.recurs))) ? "stay" : "";
}
/** What comes back for a creature by the turn or the clock. */
const COMES_BACK = ["turnStart", "minute", "hour", "day"];
/** Whether a creature is of a size it can work on. */
export const fitsSize = (most, size) => { const order = Object.keys(SAGA.sizes); return !most || !size || (order.indexOf(size) <= order.indexOf(most)); };

/* -------------------------------------------- */

export const plain = doc => ({ sounds: doc.flags?.[ID]?.sounds ?? doc.sounds ?? null, name: doc.name, img: doc.img ?? "icons/svg/hazard.svg", uuid: doc.uuid ?? "", owner: doc.parent?.uuid ?? doc.owner ?? "", ownerName: doc.parent?.name ?? doc.ownerName ?? "", system: bare(doc.system?.toObject?.() ?? foundry.utils.deepClone(doc.system)) });
// (Its own effects are its owner's to use: a hazard on its way to somebody does without them.)
const bare = ({ effects, ...system }) => system;
/** The lower of two rolls for a creature that has everything set against a defense of its own rolled twice (Dual Mind). */
const rolledWorse = async (actor, h, roll) => {
  const m = actor.system.modifiers;
  if ( !roll || (rollModifiers((m?.reminders ?? []).filter(r => r.versusKinds?.length || r.onlyFor?.length), ["checkedWorst"], "", { tags: [h.defense], kinds: [...(h.kinds ?? [])] }).bonus <= 0) ) return null;
  const again = await new foundry.dice.Roll(`1d20 + ${h.attack}`).evaluate();
  return { dice: again, roll: (again.total < roll.total) ? { natural: again.dice[0].results[0].result, total: again.total } : roll };
};
const targetOf = (actor, { area = "", cover = "none" } = {}) => ({ cover: ((cover !== "none") && actor.system.rules?.has("areaCover")) ? "total" : cover, evasion: !!actor.system.rules?.has("evasion"), defenses: actor.system.defenses, droid: !!(actor.system.noConstitution || actor.system.hasDroidSystems), vehicle: actor.type === "vehicle", immune: actor.system.immune ?? [],
  species: (actor.items ?? []).filter(i => i.type === "species").map(i => i.name), size: actor.system.size ?? "", rules: actor.system.rules ?? new Set(), statuses: actor.statuses ?? new Set(), senses: sensesHad(actor), armored: (actor.items ?? []).some(i => (i.type === "armor") && i.system.equipped),
  // (Sealed: what it wears keeps the air out. Off the ground: a craft that flies.)
  sealed: (actor.items ?? []).some(i => (i.type === "armor") && i.system.equipped && [...(i.system.immune ?? [])].some(x => ["vacuum", "atmosphere"].includes(String(x?.kind ?? x?.key ?? x).toLowerCase()))),
  ...((actor.type === "vehicle") && SAGA.craftIs?.(actor, "flies") ? { rules: new Set([...(actor.system.rules ?? []), "offGround"]) } : {}),
  guards: (defense, kinds) => rollModifiers(actor.system.modifiers?.reminders ?? [], [`defense.${defense}`], "", { skipPlain: true, kinds, when: area ? ["area"] : [] }).bonus });
const sensesHad = actor => { const s = actor.system.sensed; return !s ? [] : (s instanceof Map) ? [...s.keys()] : Array.isArray(s) ? s.map(x => x.kind ?? x) : Object.keys(s); };
/** The cause a persistent condition of its making is listed under: its name, with what takes it away. */
const whyOf = hazard => hazard.system?.persistentNote ? `${hazard.name} (${hazard.system.persistentNote})` : hazard.name;
/** How much better it attacks a creature because of what it left on it. */
const attackMoreOn = (actor, hazard) => actor.effects.filter(e => (e.flags?.[ID]?.hazardRider === hazard.name)).reduce((n, e) => n + (e.flags[ID].attackMore ?? 0), 0);
const touches = (a, b) => (a.x + a.w > b.x + 1) && (a.x < b.x + b.w - 1) && (a.y + a.h > b.y + 1) && (a.y < b.y + b.h - 1);
const carried = actor => actor.effects.filter(e => e.flags?.[ID]?.hazard);
/** Whether what was left on a creature ends by itself after its rounds (one that does not goes with the hazard). */
const timed = e => Number.isFinite(e.duration?.value) && (e.duration.value > 0);

/** Do to one creature what a hazard did to it. */
export const applyHazard = (actor, hazard, r, o) => applyOne(actor, hazard, r, o);

async function applyOne(actor, hazard, r, o = {}) {
  if ( r.immune ) return [];
  const h = hazard.system, bottom = SAGA.conditionTrack.length - 1;
  // (How it stood before, where a check made in answer may take some of this back.)
  if ( !r.was && (h.skills ?? []).some(s => s.cuts) ) { const t = tokenOf(actor);
    r.was = { condition: actor.system.condition ?? 0, persistent: !!actor.system.conditionPersistent, prone: !!actor.statuses?.has("prone"), effects: actor.effects.map(e => e.id), ...(t ? { at: { uuid: t.uuid, x: t.x, y: t.y } } : {}) }; r.extra = []; }
  if ( r.was ) o = { ...o, log: (i, note) => { if ( note?.id ) r.extra.push({ i, note: note.id }); } };
  const hits = carried(actor).find(e => e.flags[ID].hazard.name === hazard.name)?.flags[ID].hits ?? 0;
  // (Put off by something on the creature: all of it waits.)
  if ( await applyMain(actor, hazard, r, o) ) return [];
  if ( r.again && h.againHarmless ) return [];
  // (Damage as high as its damage threshold kills one it says so of: the unconscious in vacuum.)
  if ( r.dies && !actor.statuses?.has("dead") ) await kills(actor, hazard);
  // What else it does: first what the roll decides, then what the creature's state after all that decides.
  const state = () => ({ condition: actor.system.condition ?? 0, bottom, hp: actor.system.hp?.value ?? null, hits, size: actor.system.size ?? "" }), late = ["bottom", "zero"], done = [], rode = [];
  for ( const x of dueRiders(h, r, state()).filter(x => !late.includes(x.on)) ) { rode.push(x.i); done.push(await ride(actor, hazard, x, o)); }
  for ( const x of dueRiders(h, r, state()).filter(x => late.includes(x.on)) ) { rode.push(x.i); done.push(await ride(actor, hazard, x, o)); }
  if ( r.was ) r.rode = rode;
  // One that spends itself once its victim is down: gone, with what it left and its hold on the condition.
  if ( h.endsAtBottom && (actor.system.condition >= bottom) ) {
    const gone = actor.effects.filter(e => (e.flags?.[ID]?.hazard?.name === hazard.name) || (e.flags?.[ID]?.hazardRider === hazard.name)).map(e => e.id);
    if ( gone.length ) await actor.deleteEmbeddedDocuments("ActiveEffect", gone);
    if ( h.persistent && actor.system.conditionPersistent ) await actor.update(persistentEnds(actor, whyOf(hazard)));
  }
  return done.filter(Boolean);
}

/**
 * The lines of "what else it does" that are due on a creature after the checks made in answer: none but those for everyone where the check left
 * only the damage (rest) or nothing (clear). (landed: it kept its feet; still: it is not moved.)
 */
export const dueRiders = (h, r, state = {}) => ridersFor(h, r, state).filter(x => (!r.rest && !r.clear) || (x.on === "always")).map(x => ({ ...x, ...(r.landed ? { prone: false } : {}), ...(r.still ? { move: 0 } : {}) }));

/** What a condition is called. */
const statusName = id => game.i18n.localize(CONFIG.statusEffects.find(s => s.id === id)?.name ?? id);
/** So many steps down the condition track, in words. */
const stepsText = (steps, persistent = false) => H(`${persistent ? "stepsPersistent" : "steps"}${(Math.abs(steps) === 1) ? "One" : ""}`, { steps: Math.abs(steps) });
/** What a line of "what else it does" is called on the card. */
const riderWord = x => x.label || [...(x.statuses ?? [])].map(statusName).join(", ") || (x.setsHazard ?? "") || (x.move ? H("movedShort", { n: x.move }) : "") || (x.kills ? H("riderKills") : "") || (x.steps ? stepsText(x.steps, x.persistent) : "") || (x.damage ?? "");

/** One line of what else a hazard does, done to a creature. Returns what the card says of it. */
async function ride(actor, hazard, x, { released = false, log = null } = {}) {
  const h = hazard.system, Roll = foundry.dice.Roll, said = [riderWord(x)];
  if ( x.damage && Roll.validate(x.damage) ) { const dice = await new Roll(x.damage).evaluate();
    const note = await applyDamageTo(actor, dice.total, { ignoreDR: !!h.ignoresDR, ignoreShield: !!h.ignoresSR, types: h.damageType ? [h.damageType] : [] });
    log?.(x.i, note);
    if ( said[0] !== x.damage ) said.push(`${dice.total}`); else said[0] = H("moreDamage", { n: dice.total }); }
  const update = {};
  if ( x.steps && ("condition" in actor.system) ) update["system.condition"] = Math.clamp(actor.system.condition - x.steps, 0, SAGA.conditionTrack.length - 1);
  if ( x.persistent && ("conditionPersistent" in actor.system) ) Object.assign(update, persistentFor(actor, whyOf(hazard)));
  if ( Object.keys(update).length ) await actor.update(update);
  if ( x.prone && !actor.statuses?.has("prone") && !(await import("./effects.mjs")).cannotFall(actor) ) { await actor.toggleStatusEffect("prone", { active: true }); (await import("./effects.mjs")).tellFallen(actor); }
  if ( x.kills && !actor.statuses?.has("dead") ) await kills(actor, hazard, { final: !!x.final });
  if ( x.setsHazard ) await sets(actor, hazard, x.setsHazard, released, log ? note => log(x.i, note) : null);
  const token = tokenOf(actor);
  if ( x.move && token && !(await moved(token, hazard, x)) ) said.push(H("notMoved"));
  // What it leaves: on the creature for its rounds, or as long as the hazard is.
  if ( [...(x.statuses ?? [])].length || [...(x.blocksActions ?? [])].length || [...(x.rules ?? [])].length || [...(x.immune ?? [])].length || x.target || x.attackMore ) {
    const old = actor.effects.filter(e => (e.flags?.[ID]?.hazardRider === hazard.name) && (e.flags[ID].riderKey === x.i)), more = (x.attackMore ?? 0) + (x.addsUp ? old.reduce((n, e) => n + (e.flags[ID].attackMore ?? 0), 0) : 0);
    if ( old.length ) await actor.deleteEmbeddedDocuments("ActiveEffect", old.map(e => e.id));
    const rounds = x.lasts || ((x.lastsDice && Roll.validate(x.lastsDice)) ? (await new Roll(x.lastsDice).evaluate()).total : 0);
    const data = { name: x.label ? `${hazard.name}: ${x.label}` : hazard.name, img: hazard.img, description: riderWord(x), statuses: [...(x.statuses ?? [])],
      flags: { [ID]: { hazardRider: hazard.name, riderKey: x.i, of: hazard.name, attackMore: more, immune: [...(x.immune ?? [])], blocksActions: [...(x.blocksActions ?? [])], from: hazard.ownerName || hazard.name, fromActor: hazard.owner ?? "", applies: "target",
        rules: [...(x.rules ?? [])], modifiers: x.target ? [{ target: x.target, value: x.value ?? 0, type: "", condition: "", group: "", useSkill: "" }] : [] } } };
    if ( rounds > 0 ) {
      data.duration = { value: rounds, units: "rounds", expiry: "turnStart" };
      const mine = game.combat?.started ? game.combat.getCombatantsByActor(actor)[0] : null;
      if ( mine ) data.start = startFor(game.combat, mine);
      if ( x.lastsDice && !x.lasts ) said.push(H("forRounds", { n: rounds }));
    }
    await actor.createEmbeddedDocuments("ActiveEffect", [data]);
  }
  return said.filter(Boolean).join(", ");
}

/** Another hazard comes with it, as if that one had hit. */
async function sets(actor, hazard, name, released = false, log = null) {
  if ( carried(actor).some(e => e.flags[ID].hazard.name === name) ) return;
  const found = await hazardByName(name), other = found ? { ...plain(found), owner: hazard.owner, ownerName: hazard.ownerName } : null;
  if ( !other || immuneTo(other.system, targetOf(actor)) ) return;
  const dice = other.system.damage && foundry.dice.Roll.validate(other.system.damage) ? await new foundry.dice.Roll(other.system.damage).evaluate() : null;
  const r = { hit: true, amount: dice?.total ?? 0, steps: other.system.steps ?? 0, by: null };
  await applyOne(actor, other, r, { released });
  if ( r.note ) log?.({ id: r.note });
}

/** A creature is moved by a hazard: to a square pointed at, no farther than it says, or a random way as far as the walls let it. */
async function moved(token, hazard, x) {
  const g = token.parent.grid.size, here = canvas?.ready && (token.parent === canvas.scene);
  const mid = p => ({ x: p.x + (token.width * g / 2), y: p.y + (token.height * g / 2) });
  const walled = to => here && !!CONFIG.Canvas.polygonBackends.move.testCollision(mid(token), mid(to), { type: "move", mode: "any" });
  let at = null;
  if ( x.moveWay === "random" ) {
    const way = (await new foundry.dice.Roll("1d8").evaluate()).total - 1, dx = [0, 1, 1, 1, 0, -1, -1, -1][way], dy = [-1, -1, 0, 1, 1, 1, 0, -1][way];
    for ( let n = x.move; (n > 0) && !at; n-- ) { const to = { x: token.x + (dx * n * g), y: token.y + (dy * n * g) }; if ( !walled(to) ) at = to; }
  } else if ( (x.moveWay === "flow") && ((await import("./dangers.mjs")).flowAt(token) !== null) ) {
    // The way its trap room flows, as far as the walls let it.
    const [dx, dy] = (await import("./ground.mjs")).flowStep((await import("./dangers.mjs")).flowAt(token));
    for ( let n = x.move; (n > 0) && !at; n-- ) { const to = { x: token.x + (dx * n * g), y: token.y + (dy * n * g) }; if ( !walled(to) ) at = to; }
  } else if ( here ) at = await (await import("./triggers.mjs")).pickPlace(token, x.move, H("movePick", { what: hazard.name }));
  if ( !at ) return false;
  await (await import("./ground.mjs")).displace(token.uuid, at);
  return true;
}

async function applyMain(actor, hazard, r, { released = false, log = null } = {}) {
  const h = hazard.system, line = r;
  if ( r.immune ) return;
  // Something on the creature puts off what is done to it: all of this waits for the end of its next turn.
  const delay = (!released && (hazard.owner !== actor.uuid)) ? actor.effects.find(e => e.flags?.[ID]?.delaysDamage && !e.flags[ID].held) : null;
  if ( delay ) {
    await delay.update({ [`flags.${ID}.held`]: { kind: "hazard", hazard, r, ownTurn: game.combat?.combatant?.actor?.uuid === actor.uuid } });
    return foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }),
      content: `<p>${escape(game.i18n.format("SAGA.Damage.delayedEffect", { name: actor.name, what: hazard.name, effect: delay.name }))}</p>` });
  }
  if ( (h.explosive === "mine") && (r.amount > 0) && under(actor, "halfMines") ) r = { ...r, amount: Math.floor(r.amount / 2) };
  // (A fall made shorter beforehand: that is used up by it.)
  if ( r.softened && actor.effects.has(r.softened) ) await actor.deleteEmbeddedDocuments("ActiveEffect", [r.softened]);
  // (The note of it is kept with its line on the card: a check that cuts it has it dealt again.)
  if ( r.amount > 0 ) line.note = (await applyDamageTo(actor, r.amount, { ignoreDR: !!h.ignoresDR && !r.keepsDR, ignoreShield: !!h.ignoresSR, kind: ["ion", "stun"].includes(h.damageType) ? h.damageType : "", types: [...(h.damageType ? [h.damageType] : []), ...[...(h.kinds ?? [])].map(kind => `tag:${kind.toLowerCase()}`)] }))?.id ?? "";
  const now = carried(actor).find(e => e.flags[ID].hazard.name === hazard.name);
  if ( !r.hit ) {
    // One miss is the end of a hazard that says so (a poison): it is gone from the creature, and what it left with it.
    const row = (now?.flags[ID].misses ?? 0) + 1, then = afterMiss(h, { by: (r.defense ?? 0) - (r.total ?? 0), row });
    if ( now && (then === "ends") ) { await actor.deleteEmbeddedDocuments("ActiveEffect", [now.id]); if ( h.persistent && actor.system.conditionPersistent ) await actor.update(persistentEnds(actor, whyOf(hazard))); }
    else if ( now && h.endsAfterMisses ) await now.update({ [`flags.${ID}.misses`]: row });
    // (A first miss that was not wide enough: it is on the creature all the same.)
    else if ( !now && !r.immune && (then === "stay") ) await stays(actor, hazard, 0, { missed: true });
    return;
  }
  if ( now?.flags[ID].misses ) await now.update({ [`flags.${ID}.misses`]: 0 });
  // (On it since a miss, without what only a hit does to its actions: this is the hit.)
  if ( now?.flags[ID].missed ) await now.update({ [`flags.${ID}.missed`]: false, [`flags.${ID}.blocksActions`]: [...(h.blocksActions ?? [])] });
  // Coming back, some darken whoever they hit.
  if ( r.again && h.againDarkSide && ("darkSide" in actor.system) ) {
    await actor.update({ "system.darkSide": (actor.system.darkSide ?? 0) + h.againDarkSide });
    await foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), content: `<p>${escape(H("darkens", { name: actor.name, what: hazard.name, n: h.againDarkSide }))}</p>` });
  }
  if ( r.again && h.againHarmless ) return;
  const update = {};
  if ( r.steps && ("condition" in actor.system) ) update["system.condition"] = Math.clamp(actor.system.condition - r.steps, 0, SAGA.conditionTrack.length - 1);
  // (One that leaves its victim conscious at the bottom: one step short, and held by its condition.)
  const bottomed = h.bottomStatus && (update["system.condition"] === SAGA.conditionTrack.length - 1);
  if ( bottomed ) update["system.condition"] = SAGA.conditionTrack.length - 2;
  // (Some kinds never recover the less for it: radiation, to those bred to it.)
  const shrugs = [...(h.kinds ?? [])].some(kind => actor.items?.some(i => [...(i.system.noPersistentFrom ?? [])].includes(kind)));
  if ( h.persistent && r.steps && !shrugs && ("conditionPersistent" in actor.system) ) Object.assign(update, persistentFor(actor, whyOf(hazard)));
  if ( Object.keys(update).length ) await actor.update(update);
  if ( h.prone && !r.landed && !r.rest && !actor.statuses?.has("prone") && !(await import("./effects.mjs")).cannotFall(actor) ) { await actor.toggleStatusEffect("prone", { active: true }); (await import("./effects.mjs")).tellFallen(actor); }
  if ( bottomed && !actor.statuses?.has(h.bottomStatus) ) { await actor.toggleStatusEffect(h.bottomStatus, { active: true }); await foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), content: `<p>${escape(H("bottomed", { name: actor.name, what: hazard.name }))}</p>` }); }
  // (Conscious there, but good for nothing until it is a step better.)
  if ( bottomed && h.bottomBlocks && !actor.effects.some(e => e.flags?.[ID]?.endsOnStepUp && (e.flags[ID].of === hazard.name)) ) await actor.createEmbeddedDocuments("ActiveEffect", [{ name: hazard.name, img: hazard.img, description: H("noActions"),
    flags: { [ID]: { of: hazard.name, from: hazard.ownerName || hazard.name, fromActor: hazard.owner ?? "", applies: "target", rules: [], modifiers: [], blocksActions: ["standard", "move", "swift"], endsOnStepUp: true } } }]);
  // It kills whatever it leaves with no hit points: a Force Point may still save it.
  if ( h.killsAtZero && actor.system.hp && (actor.system.hp.value <= 0) && !actor.statuses?.has("dead") ) await kills(actor, hazard);
  // Another hazard comes with it, as if that one had hit.
  if ( h.setsHazard && !r.rest ) await sets(actor, hazard, h.setsHazard, released, log ? note => log("sets", note) : null);
  // A hit that takes hold: its owner grabs the creature, or grapples it at once (for whoever runs the owner).
  if ( h.grabs && hazard.owner && !r.rest ) {
    const owner = fromUuidSync(hazard.owner), token = actor.token ?? actor.getActiveTokens()[0]?.document;
    if ( owner?.isOwner && token ) { const { grapple, grabHold } = await import("./grapple.mjs"); if ( h.grabs === "grab" ) await grabHold(owner, token); else await grapple(owner, { free: true, held: true, token }); }
  }
  // Conditions and modifiers a hit leaves, for their rounds; a second hit renews them.
  if ( !r.rest && ([...(h.statuses ?? [])].length || (h.modifiers ?? []).length || ([...(h.blocksActions ?? [])].length && !lingers(h)) || ((h.lasts > 0) && h.effect)) ) {
    const old = actor.effects.filter(e => e.flags?.[ID]?.hazardLeft === hazard.name).map(e => e.id);
    if ( old.length ) await actor.deleteEmbeddedDocuments("ActiveEffect", old);
    const data = { name: hazard.name, img: hazard.img, description: h.effect ?? "", statuses: [...(h.statuses ?? [])],
      flags: { [ID]: { hazardLeft: hazard.name, untilRepaired: !!h.endsRepaired, of: hazard.name, burnsAway: h.burnsAway ?? "", blocksActions: lingers(h) ? [] : [...(h.blocksActions ?? [])], from: hazard.ownerName || hazard.name, fromActor: hazard.owner ?? "", applies: "target", rules: [],
        modifiers: (h.modifiers ?? []).map(m => ({ ...m, versus: (m.versus === "source") ? (hazard.owner ?? "") : (m.versus ?? "") })) } } };
    if ( h.lasts > 0 ) {
      data.duration = { value: h.lasts, units: "rounds", expiry: "turnStart" };
      const mine = game.combat?.started ? game.combat.getCombatantsByActor(actor)[0] : null;
      if ( mine ) data.start = startFor(game.combat, mine);
    }
    await actor.createEmbeddedDocuments("ActiveEffect", [data]);
  }
  // What stays on the creature: the hazard itself, to come back for it or to be treated. It keeps count of its hits.
  if ( !now && lingers(h) ) await stays(actor, hazard, 1);
  else if ( now ) await now.update({ [`flags.${ID}.hits`]: (now.flags[ID].hits ?? 0) + 1 });
}
/** The hazard itself, on the creature. */
const stays = (actor, hazard, hits = 0, { missed = false } = {}) => { const h = hazard.system;
  return actor.createEmbeddedDocuments("ActiveEffect", [{ name: hazard.name, img: hazard.img, description: [h.recurrence, h.special].filter(Boolean).join(" "), flags: { [ID]: { hazard, hits, of: hazard.name, ...(missed ? { missed } : {}), blocksActions: missed ? [] : [...(h.blocksActions ?? [])], modifiers: [], rules: [...(h.carries ?? [])] } } }]); };

/** A creature with no hit points left dies of it. The card is the one a killing blow has: a Force Point still avoids it. */
async function kills(actor, hazard, { final = false } = {}) {
  if ( actor.statuses?.has("unconscious") ) await actor.toggleStatusEffect("unconscious", { active: false });
  await actor.toggleStatusEffect("dead", { active: true, overlay: true });
  // (A death no Force Point turns away: the card offers none.)
  if ( final ) return foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), content: `<div class="saga-damage-result"><p>${escape(H("killsFinal", { name: actor.name, what: hazard.name }))}</p></div>` });
  const { leaderOf } = await import("./leading.mjs"), saver = leaderOf(actor) ?? actor, may = (saver.system.forcePoints?.value ?? 0) > 0;
  const label = (saver === actor) ? game.i18n.localize("SAGA.Recovery.avoidDeath") : game.i18n.format("SAGA.Follower.saveWithForce", { leader: saver.name });
  return foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), flags: { [ID]: may ? { avoidDeath: { actor: actor.uuid } } : {} },
    content: `<div class="saga-damage-result"><p>${escape(H("kills", { name: actor.name, what: hazard.name }))}</p>${may ? `<div class="saga-card-buttons"><button type="button" data-saga-avoid-death="1"><i class="fa-solid fa-star" inert></i> ${escape(label)}</button></div>` : ""}</div>` });
}

/** What somebody has that counts for an explosive or a mine they set. */
export function chargeTotal(setter, what, kind) {
  const m = setter?.system.modifiers;
  return (m?.totals?.[what] ?? 0) + rollModifiers(m?.reminders ?? [], [what], "", { tags: [kind] }).bonus;
}

/** What may be added to one explosive if whoever sets it says so, as often as it may still be used: { label, dice, ... } (see rollOptions). */
export async function chargeExtras(setter, kind) {
  if ( !setter ) return [];
  const { isSpent } = await import("./effects.mjs");
  return rollOptions(setter.system.modifiers?.reminders ?? [], ["charge.dice"], "", { tags: [kind] }).bonuses.filter(e => !isSpent(setter, e));
}

/** The choices of whoever can shape a blast, or do something to the ground with it. "" when they cannot. */
export function askShape(hazard, setter) {
  const h = hazard.system, shapes = (h.area === "burst") && (chargeTotal(setter, "charge.shape", h.explosive) > 0), ground = chargeTotal(setter, "charge.ground", h.explosive) > 0;
  const radius = h.areaRadius + (["burst", "cord"].includes(h.area) ? chargeTotal(setter, "charge.radius", h.explosive) : 0);
  const shape = !shapes ? "" : `<fieldset><legend>${escape(H("shape"))}</legend><div class="saga-pills">${[["", "shapeBurst", radius], ["line", "shapeLine", radius * 2], ["cone", "shapeCone", radius * 3]].map(([key, word, n]) =>
    `<label class="saga-pill"><input type="radio" name="shape" value="${key}"${key ? "" : " checked"}><span>${escape(H(word, { n }))}</span></label>`).join("")}</div></fieldset>`;
  const after = !ground ? "" : `<fieldset><legend>${escape(H("ground"))}</legend><div class="saga-pills">${["", "rough", "clear"].map(key => `<label class="saga-pill"><input type="radio" name="ground" value="${key}"${key ? "" : " checked"}><span>${escape(H(`groundKind.${key || "none"}`))}</span></label>`).join("")}</div></fieldset>`;
  return shape + after;
}

/** Have the user place a hazard's area on the map. Null: called off. */
export async function placeHazard(h, shape, from = null) {
  const pick = key => game.i18n.localize(`SAGA.Area.pick.${key}`), g = canvas.grid.size;
  if ( (h.area === "burst") && !shape ) return placeArea({ kind: "burst", radius: h.areaRadius, hint: pick("burst") });
  if ( h.area === "square" ) return placeArea({ kind: "square", radius: h.areaRadius / 2, hint: pick("burst") });
  const { placeLine } = await import("./ground.mjs");
  // (A burst from each square of the cord: as wide as that burst, and as much longer at both ends.)
  if ( h.area === "cord" ) return placeLine({ length: h.areaLength + (2 * h.areaRadius), width: (2 * h.areaRadius) + 1, hint: H("pickCord") });
  if ( from && (h.area === "cone") ) return placeArea({ kind: "cone", radius: h.areaRadius, token: from, hint: pick("cone") });
  // A line or a cone starts from the square the thing lies in: that first, then which way.
  const at = await placeArea({ kind: "square", radius: 0.5, hint: H("pickSquare") });
  if ( !at ) return null;
  const start = { x: at.centre.x - (g / 2), y: at.centre.y - (g / 2), width: 1, height: 1, parent: canvas.scene };
  const area = (shape === "line") ? await placeLine({ length: 2 * h.areaRadius, token: start, hint: pick("line") }) : await placeArea({ kind: "cone", radius: h.areaRadius * (shape === "cone" ? 3 : 1), token: start, hint: pick("cone") });
  return area ? { ...area, centre: area.centre ?? at.centre } : null;
}

/**
 * A hazard attacks: whoever is in its area once that is placed on the map; with none, the creatures targeted, or else those selected.
 * @param {Item|object} source   A hazard item, or what one left on a creature
 * @param {object} [o]
 * @param {Token[]} [o.tokens]   Whom it attacks, when not the user's targets
 * @param {boolean} [o.again]    It comes back for a creature it has hit before
 * @param {object} [o.at]        Where it already lies: { scene, level, area, ground, near, breach, also }. also: a token it hits wherever it is; ground: what becomes of the ground; near: what it does to the
 *                               structure it was put against ({ point, times, ignoreDR }); breach: past the damage threshold of walls and doors; core: the square it
 *                               lands on, outside of which everyone takes a share less
 */
export async function hazardAttack(source, { tokens = null, again = false, from = null, at = null, trap = false, back: turns = null } = {}) {
  const hazard = source.system?.toObject || source.uuid ? plain(source) : foundry.utils.deepClone(source);
  // (Kept as it is on what stays: only this return of it goes by its later form.)
  // (How often it has come back for the creature it stays on: some grow worse each time.)
  const firstOf = list => { const t = list?.[0]?.document ?? list?.[0]; return t?.actor ?? null; };
  const kept = (again && firstOf(tokens)) ? carried(firstOf(tokens)).find(e => e.flags[ID].hazard.name === hazard.name) : null, back = turns ?? kept?.flags[ID].returns ?? 0;
  const h = again ? whenBack(hazard.system, back) : hazard.system, own = ownsOf(hazard);
  const covers = new Map();
  let placed = null;
  if ( h.area && !tokens && !again && (at || canvas?.ready) ) {
    const scene = at?.scene ?? canvas.scene;
    placed = at ? at.area : await placeHazard(h, "", from);
    if ( !placed ) return;
    // Placed farther than it reaches: said, not refused.
    if ( (h.areaWithin > 0) && from && placed.centre ) { const g = scene.grid.size, f = from.document ?? from, far = (await import("./threat.mjs")).squaresOff((placed.centre.x - (f.x + g / 2)) / g, (placed.centre.y - (f.y + g / 2)) / g);
      if ( far > h.areaWithin ) ui.notifications.warn(H("tooFar", { name: hazard.name, n: far, most: h.areaWithin })); }
    if ( at?.ground && placed.centre ) { const { roughGround } = await import("./ground.mjs"); await roughGround({ scene: scene.id, centre: placed.centre, radius: h.areaRadius, name: hazard.name, clear: at.ground === "clear" }); if ( at.ground === "clear" ) h.damage = ""; }
    // (Ground it leaves hard to cross.)
    if ( h.rough && !at?.ground && placed.centre ) { const { roughGround } = await import("./ground.mjs"); await roughGround({ scene: scene.id, centre: placed.centre, radius: h.areaRadius, name: hazard.name }); }
    const floor = at ? at.level : (canvas.level?.id ?? "");
    tokens = scene.tokens.filter(t => t.actor && (t !== from) && !t.hidden && (!floor || !t.level || (t.level === floor)) && ((t.id === at?.also) || inArea(spaceOf(t), placed, scene.grid.size)));
    for ( const t of tokens ) covers.set(t.id, (placed.kind === "line" && h.area === "cord") ? "none" : placed.centre ? coverFromPoint(placed.centre, t).level : from ? coverForTokens(from, t).level : "none");
  }
  const aimed = (tokens ?? (game.user.targets.size ? [...game.user.targets] : canvas.tokens.controlled)).map(t => t.document ?? t).filter(t => t.actor);
  if ( !aimed.length && !placed ) return ui.notifications.warn(H("noTargets", { name: hazard.name }));
  // A station's hazard used by hand, not by a trap room: at the level the GM gives it, and whoever may avoid it is asked for that check first
  // (module/dangers.mjs: it strikes those who fail).
  if ( !trap && !again && !at && !placed && aimed.length && (h.scales || (h.skills ?? []).some(s => s.avoids)) ) {
    const went = await (await import("./dangers.mjs")).byHand(hazard, aimed);
    if ( !went ) return;
    Object.assign(h, went.system);
    if ( went.asked ) return;
  }
  // Damage for each of something: how many is asked, once. (What stays on a creature has its damage already worked out.)
  if ( h.each && h.damage && !again ) {
    const n = await foundry.applications.api.DialogV2.prompt({ window: { title: hazard.name }, rejectClose: false, position: { width: 340 },
      content: `<label class="saga-each"><span>${escape(H("howMany", { what: h.each }))}</span><input type="number" name="n" value="1" min="1" step="1"${h.eachMax ? ` max="${h.eachMax}"` : ""} autofocus></label>`,
      ok: { label: H("attackButton"), callback: (event, button) => Number(button.form.elements.n.value) } });
    if ( !(n >= 1) ) return;
    const count = Math.min(Math.floor(n), h.eachMax || Infinity);
    h.damage = timesDamage(h.damage, count); h.each = "";
  }
  // The way it comes this time, where it has several, and a number that goes on its damage: asked where it is used.
  if ( !again && ((h.variants ?? []).length || h.plus) ) {
    const ways = (h.variants ?? []).length ? `<fieldset><legend>${escape(H("whichWay"))}</legend><div class="saga-pills">${[{ label: H("asWritten") }, ...h.variants].map((v, i) =>
      `<label class="saga-pill"><input type="radio" name="way" value="${i - 1}"${i ? "" : " checked"}><span>${escape(v.label)}</span></label>`).join("")}</div></fieldset>` : "";
    const plus = h.plus ? `<label class="saga-each"><span>${escape(H("plusAsk", { what: h.plus }))}</span><input type="number" name="plus" value="0" step="1"></label>` : "";
    // (How far its target moved this turn, for a way that goes by that: what the turn has counted, to be put right by hand.)
    const went = aimed[0]?.actor ? (fightOn(aimed[0].parent)?.getCombatantsByActor(aimed[0].actor)[0]?.getFlag(ID, "actions")?.moved ?? 0) : 0;
    const moved = (h.variants ?? []).some(v => v.perMoved) ? `<label class="saga-each"><span>${escape(H("movedAsk"))}</span><input type="number" name="moved" value="${went}" min="0" step="1"></label>` : "";
    const got = await foundry.applications.api.DialogV2.prompt({ window: { title: hazard.name }, rejectClose: false, position: { width: 440 }, content: ways + plus + moved,
      ok: { label: H("attackButton"), callback: (event, button) => ({ way: Number(button.form.elements.way?.value ?? -1), plus: Number(button.form.elements.plus?.value ?? 0) || 0, moved: Number(button.form.elements.moved?.value ?? 0) || 0 }) } });
    if ( !got ) return;
    const way = (h.variants ?? [])[got.way] ?? null;
    if ( way?.perMoved && !(got.moved > 0) ) return ui.notifications.info(H("stayedStill", { name: aimed.map(t => t.name).join(", "), what: hazard.name }));
    Object.assign(h, variantOf(h, way, got.plus, got.moved));
  }
  // Dice that go by the gravity where it happens: that of the scene of whoever it falls on.
  const pull = h.gravityDice ? SAGA.gravity[(aimed[0]?.parent ?? canvas?.scene)?.flags?.[ID]?.gravity]?.die : null;
  if ( pull && h.damage ) h.damage = h.damage.replace(/d6\b/g, pull);
  // (What explodes on the map is heard as it goes: module/explosives.mjs.)
  if ( (trap || own.some(o => o.use?.files?.length)) && !again && !at ) sfx("trap", { own });
  const attacks = (h.attack !== null) && (h.attack !== undefined) && !!h.defense;
  const attack = attacks ? await new foundry.dice.Roll(`1d20 + ${h.attack}`).evaluate() : null;
  const damage = h.damage && foundry.dice.Roll.validate(h.damage) ? await new foundry.dice.Roll(h.damage).evaluate() : null;
  const roll = attack ? { natural: attack.dice[0].results[0].result, total: attack.total } : null;
  // (Breakable walls in the area it fills take its damage.)
  if ( placed && damage?.total ) { const { damageArea } = await import("./walls.mjs"); await damageArea(at?.scene ?? canvas.scene, placed, damage.total, { ignoreDR: !!h.ignoresDR && !h.drOnlyFixed, near: at?.near ?? null, breach: !!at?.breach }); }
  const those = aimed.map(t => ({ scene: t.parent.id, token: t.id, name: t.name })), hurt = (h.area && damage && !again) ? await groupDice(those, h.damage) : those;
  const twice = [], grown = [];
  for ( const t of aimed ) twice.push(await rolledWorse(t.actor, h, roll));
  // Coming back for a creature of a kind it grows on (the unconscious in vacuum): dice of its own for it, more each time, and death at its threshold.
  for ( const t of aimed ) { const v = again ? versusFor(hazard.system, targetOf(t.actor)) : null, on = (v?.growDice > 0) ? carried(t.actor).find(e => e.flags[ID].hazard.name === hazard.name) : null;
    if ( !on && !(v?.growDice > 0) ) { grown.push(null); continue; }
    const n = (on?.flags[ID].grown ?? 0) + 1, formula = moreDice(hazard.system.damage || "1d6", v.growDice * (n - 1)), dice = await new foundry.dice.Roll(formula).evaluate();
    if ( on?.isOwner ) await on.update({ [`flags.${ID}.grown`]: n });
    grown.push({ n, formula, total: dice.total, dies: v.killsAtThreshold && (dice.total >= (t.actor.system.threshold?.total ?? Infinity)) }); }
  const rows = aimed.map((t, i) => { const mine = twice[i]?.roll ?? roll, { entry, ...j } = t.actor.effects.some(e => e.flags?.[ID]?.hazardCured === hazard.name) ? { immune: true, spared: true, hit: false, defense: null, amount: 0, steps: 0 } : judgeHazard(h, { ...targetOf(t.actor, { area: h.area, cover: covers.get(t.id) }), attackMore: attackMoreOn(t.actor, hazard), beside: !!at?.core && !touches(spaceOf(t), at.core) }, (at?.sure === t.id) ? null : mine, grown[i] ? grown[i].total : (damage?.total ?? 0) + (hurt[i].more ?? 0));
    // A check made before the fall has made it shorter.
    const soft = (!again && damage && (h.skills ?? []).some(s => s.cuts === "fall")) ? t.actor.effects.find(e => e.active && (e.flags?.[ID]?.fallShorter > 0)) : null;
    if ( soft && (j.amount > 0) ) Object.assign(j, { amount: fallLeft({ dice: diceOf(damage), total: damage.total, whole: j.amount, n: soft.flags[ID].fallShorter }), whole: j.amount, cut: true, softened: soft.id });
    if ( j.softened && !j.amount ) j.landed = true;
    if ( grown[i] ) { j.steps = 0; j.grown = grown[i].formula; if ( grown[i].dies && !j.immune ) j.dies = true; }
    // (by: how far over the defense; from: the immunity that turned it away.)
    return { ...hurt[i], ...j, total: j.total ?? mine?.total ?? null, ...((h.ignoresDR && h.drOnlyFixed && (at?.fixed !== t.id)) ? { keepsDR: true } : {}), ...(again ? { again: true } : {}), ...(twice[i] ? { worse: mine.total } : {}), from: entry ? immunityText(entry) : "" }; });
  // Whoever the user may edit takes it at once; for the rest there is a button.
  const mine = !rows.length || rows.every((r, i) => aimed[i].actor.isOwner), bottom = SAGA.conditionTrack.length - 1;
  // (What else it will do, as far as the roll tells: on the card from the start. Where it is applied here that is done once the card is
  // posted, so that every note of it comes after the card and waits for the card's dice: see `linking`.)
  const todo = [], over = (i, r) => H("overThreshold", { name: aimed[i].name, n: r.amount, threshold: aimed[i].actor.system.threshold?.total ?? 0 });
  if ( mine ) for ( const [i, r] of rows.entries() ) todo.push(async () => { r.also = [...(r.grown ? [r.grown] : []), ...((await applyOne(aimed[i].actor, hazard, r)) ?? []), ...(r.dies ? [over(i, r)] : [])]; });
  for ( const [i, r] of rows.entries() ) { const s = aimed[i].actor.system; r.also = ridersFor(h, r, { condition: Math.min(bottom, (s.condition ?? 0) + Math.abs(r.steps ?? 0)), bottom, hp: s.hp ? s.hp.value - (r.amount ?? 0) : null, size: s.size ?? "",
    hits: carried(aimed[i].actor).find(e => e.flags[ID].hazard.name === hazard.name)?.flags[ID].hits ?? 0 }).map(riderWord).filter(Boolean); }
  for ( const [i, r] of rows.entries() ) { if ( r.grown ) (r.also ??= []).unshift(r.grown); if ( r.dies ) r.also.push(over(i, r)); }
  // Those aboard a craft it struck: their share of it, less the craft's damage threshold where it covers them.
  if ( h.aboard ) for ( const [i, r] of [...rows.entries()] ) {
    const craft = aimed[i].actor, seen = new Set();
    if ( (craft.type !== "vehicle") || r.immune ) continue;
    for ( const st of (craft.system.stations ?? []) ) {
      const who = st.actor ? fromUuidSync(st.actor) : null;
      if ( !who || seen.has(who.uuid) ) continue;
      seen.add(who.uuid);
      const share = aboardShare(h, r, { threshold: craft.system.threshold?.total ?? 0, covered: (st.cover || craft.system.cover || "total") !== "none" });
      // (Kept for when an answer takes some of it off the craft: `shareAgain`.)
      const covered = (st.cover || craft.system.cover || "total") !== "none", over = covered ? craft.system.threshold?.total ?? 0 : null, row = {};
      if ( share.amount > 0 && who.isOwner ) todo.push(async () => { row.note = (await applyDamageTo(who, share.amount, { types: [h.aboardType || h.damageType].filter(Boolean) }))?.id; });
      rows.push(Object.assign(row, { scene: "", token: "", actor: who.uuid, name: who.name, immune: false, hit: r.hit, defense: null, amount: share.amount, steps: 0, aboard: true, of: i, over, done: who.isOwner,
        also: [H("aboardRow", { craft: aimed[i].name }), share.less ? H("aboardLessBy", { n: share.less }) : ""].filter(Boolean) }));
    }
  }
  // (Readied for this one attack of it: used up.)
  for ( const t of aimed ) for ( const e of t.actor.effects.filter(x => (x.flags?.[ID]?.hazardRider === hazard.name) && x.flags[ID].guardOnce) ) if ( e.isOwner ) await e.delete();
  if ( kept && kept.parent?.effects?.has(kept.id) && kept.isOwner ) await kept.update({ [`flags.${ID}.returns`]: back + 1 });
  // The hazard that follows it, and when: rolled once, pressed by the GM on the card.
  const after = (h.then && !again) ? { name: h.then, rounds: (h.thenAfter && foundry.dice.Roll.validate(h.thenAfter)) ? (await new foundry.dice.Roll(h.thenAfter).evaluate()).total : 0 } : null;
  if ( after?.rounds && game.combat?.started ) after.round = game.combat.round + after.rounds;
  const thing = Object.entries(h.object ?? {}).filter(([, n]) => (n !== null) && (n !== undefined)).map(([key, n]) => H(`objectLine.${key}`, { n }));
  const does = [h.steps ? stepsText(h.steps, h.persistent) : "", h.prone ? H("prone") : "", h.effect].filter(Boolean);
  const unusedFacts = [attacks ? H("attackLine", { bonus: signed(h.attack), defense: game.i18n.localize(`SAGA.Defense.${h.defense}`) }) : H("noAttack"), damage ? H("damageLine", { formula: h.damage, total: damage.total }) : "",
    h.ignoresDR ? H("ignoresDR") : "", h.ignoresSR ? H("ignoresSR") : "", h.ignoresEquipment ? H("ignoresEquipment") : ""].filter(Boolean);
  const ignores = [h.ignoresDR ? H("ignoresDR") : "", h.ignoresSR ? H("ignoresSR") : "", h.ignoresEquipment ? H("ignoresEquipment") : ""].filter(Boolean);
  // The card is drawn from this (module/card.mjs): what each viewer may see is decided there.
  const card = await foundry.documents.ChatMessage.implementation.create({
    speaker: { alias: hazard.ownerName ? `${hazard.ownerName}: ${hazard.name}` : hazard.name }, rolls: [attack, damage, ...twice.map(x => x?.dice)].filter(Boolean), content: escape(hazard.name),
    flags: { [ID]: { hazardCard: { hazard, rows, applied: mine, again, nobody: !!placed && !rows.length,
      attack: attacks ? { total: roll.total, natural: roll.natural, bonus: h.attack, defense: game.i18n.localize(`SAGA.Defense.${h.defense}`) } : null,
      damage: damage ? { total: damage.total, formula: h.damage } : null,
      said: { cl: (h.cl && !hazard.ownerName) ? H("cl", { cl: h.cl }) : "", ignores, onHit: does.join("; "), onMiss: h.missEffect ?? "", recurs: h.recurs ? (h.recurrence ?? "") : "", special: h.special ?? "", variant: h.variant ?? "", thing: thing.join(" \u00b7 "),
        then: !after ? "" : after.round ? H("thenInRound", { name: after.name, n: after.rounds, round: after.round }) : after.rounds ? H("thenIn", { name: after.name, n: after.rounds }) : "" },
      then: after, saidRiders: again ? [] : (h.riders ?? []).map((x, i) => ({ i, label: riderWord(x), on: x.on })).filter(x => x.on === "said"),
      // (A charge that has gone off is past disarming: only what answers or treats it is offered.)
      skills: (h.skills ?? []).map((s, i) => ({ s, i })).filter(({ s }) => !h.explosive || s.cuts || s.ends || s.helps || s.use || s.avoids).map(({ s, i }) => ({ i, label: `${game.i18n.localize(`SAGA.Skill.${s.skill}`)} ${H("dc", { dc: ((s.opposed ?? null) !== null) ? `1d20 ${signed(s.opposed)}` : s.dc })}`, tip: [s.text, s.requires ? H("requires", { what: s.requires }) : ""].filter(Boolean).join(" ") })),
      endAction: h.endAction ?? "", join: (h.recurs === "initiative") && !!fightOn(aimed[0]?.parent ?? at?.scene ?? canvas?.scene) && !again, scene: (aimed[0]?.parent ?? at?.scene ?? canvas?.scene)?.id ?? "" } } }
  // (Posted as its user's own rolls are: blind or private when that is the way they roll now.)
  }, { messageMode: game.settings.get("core", "messageMode") });
  // Now what it does, each note of it tied to the card; and the card says what in fact came about.
  if ( todo.length ) {
    const said = JSON.stringify(rows.map(r => r.also ?? []));
    await tiedTo(card, async () => { for ( const act of todo ) await act(); });
    if ( card && (rows.some(r => r.note || r.was) || (JSON.stringify(rows.map(r => r.also ?? [])) !== said)) ) await card.update({ [`flags.${ID}.hazardCard.rows`]: rows });
  }
  return card;
}

/**
 * Notes posted beside a rolled card (the damage taken, a death, a move) belong after it. With the Dice So Nice module on, a message that is
 * no roll and carries flags["dice-so-nice"].linkedTo = the id of a rolled message is held back until that message's dice have settled
 * (the module's createChatMessage handling: CompanionLink.register). While `run` goes on, everything this user posts is flagged so.
 */
let linking = null;
async function tiedTo(card, run) {
  const was = linking;
  linking = card?.rolls?.length ? card.id : was;
  try { return await run(); } finally { linking = was; }
}

/** The creature or craft a line of a hazard's card is about. */
const rowActor = r => r.actor ? fromUuidSync(r.actor) : (game.scenes.get(r.scene)?.tokens.get(r.token)?.actor ?? null);

/**
 * How much of a hazard's damage is left once a check has cut it (a skill's `cuts`): half, or for a collision none at all at starship scale.
 */
export const cutShare = (cuts, scale = "", hit = true) => (cuts === "half") ? 0.5 : (cuts === "all") ? 0 : (cuts === "lesser") ? (hit ? 0.5 : 0) : (cuts === "collision") ? ((scale === "starship") ? 0 : 0.5) : 1;

/** By how many lengths of 3 meters, a die each, a check makes a fall shorter: one, and one more for every 10 points over its DC. */
export const fallSteps = (by, once = false) => (by < 0) ? 0 : once ? 1 : 1 + Math.floor(by / 10);
/** What is left of a fall's damage without its last `n` dice. whole: what was dealt of the roll (all of it, or half on a miss). */
export function fallLeft({ dice = [], total = 0, whole = 0, n = 0 }) {
  if ( n >= dice.length ) return 0;
  const left = Math.max(0, total - dice.slice(dice.length - n).reduce((a, b) => a + b, 0));
  return (whole === total) ? left : (whole === Math.floor(total / 2)) ? Math.floor(left / 2) : Math.floor(left * whole / Math.max(1, total));
}
/** The dice of a roll as they fell. */
const diceOf = roll => (roll?.dice ?? []).flatMap(d => d.results.filter(x => x.active !== false).map(x => x.result));

/**
 * What the checks made in answer to a hazard's attack leave of it for one creature (its row on the card). r.tries: { key: { index, pass, by } }, by the
 * line of the hazard's skills each was. Worked out afresh from how the attack fell each time, so it does not matter in what order they were made.
 * "defense": so much more on the defense, all of them together, and what no longer hits is a miss, its extra lines by the smaller margin. "all": none
 * of it. "rest": the damage and nothing besides. "prone" and "move": it keeps its feet, or its place.
 */
export function answeredBy(h, r, { natural = null, scale = "", fall = null } = {}) {
  const made = Object.values(r.tries ?? {}).filter(t => t.pass).map(t => ({ ...(h.skills?.[t.index] ?? {}), by: t.by ?? 0 })), any = kind => made.some(s => s.cuts === kind);
  const struck = r.struck ?? !!r.hit, whole = r.whole ?? r.amount ?? 0, overBy = (r.overBy === undefined) ? (r.by ?? null) : r.overBy, clear = any("all");
  const more = made.reduce((n, s) => n + ((s.cuts === "defense") ? (s.more ?? 0) : 0), 0), judged = Number.isFinite(r.total) && Number.isFinite(r.defense);
  const spared = struck && (more > 0) && judged && (natural !== 20) && (r.total < r.defense + more), hit = struck && !clear && !spared;
  let amount = clear ? 0 : !spared ? whole : (h.halfOnMiss && !["evasion", "tempered"].includes(r.reason)) ? Math.floor(whole / 2) : 0;
  for ( const s of made ) {
    if ( ["fall", "fallOnce"].includes(s.cuts) && fall ) amount = Math.min(amount, fallLeft({ ...fall, whole, n: fallSteps(s.by, s.cuts === "fallOnce") }));
    else if ( ["half", "lesser", "collision"].includes(s.cuts) ) amount = Math.floor(amount * cutShare(s.cuts, scale, hit));
  }
  const falls = any("fall") || any("fallOnce");
  return { struck, whole, overBy, hit, amount, by: (overBy === null) ? null : hit ? overBy - more : null, clear, rest: any("rest"), still: any("move"), landed: any("prone") || (falls && !amount),
    noSteps: !hit || any("rest") || made.some(s => s.noSteps), cut: spared || made.some(s => s.cuts && (s.cuts !== "defense")) };
}

/** What a hazard did to a creature, brought into line with what the checks made in answer leave of it. */
async function settleAnswer(message, card, r, why) {
  const h = card.hazard.system, name = card.hazard.name, who = rowActor(r), bottom = SAGA.conditionTrack.length - 1;
  const { noSteps, ...out } = answeredBy(h, r, { natural: card.attack?.natural ?? null, scale: who?.system.scale ?? "", fall: card.damage ? { dice: diceOf(message.rolls[card.attack ? 1 : 0]), total: card.damage.total } : null });
  const had = { amount: r.amount ?? 0, steps: r.steps ?? 0, still: !!r.still };
  Object.assign(r, out, noSteps ? { steps: 0 } : {});
  const state = () => ({ condition: who?.system.condition ?? 0, bottom, hp: who?.system.hp?.value ?? null, size: who?.system.size ?? "" }), late = ["bottom", "zero"];
  const word = list => { r.also = [...(r.grown ? [r.grown] : []), ...list.map(riderWord).filter(Boolean)]; };
  // (Not done to it yet: the button does what is left.)
  if ( !r.was || !who ) return r.was ? null : word(dueRiders(h, r, state()));
  const rode = r.rode ?? [], due = dueRiders(h, r, state()).filter(x => rode.includes(x.i) || !late.includes(x.on)), stay = due.filter(x => rode.includes(x.i)), gone = rode.filter(i => !stay.some(x => x.i === i));
  const missed = !r.hit, bare = missed || r.rest, line = i => h.riders?.[i] ?? {}, stepsOf = list => list.reduce((n, i) => n + Math.abs(line(i).steps ?? 0), 0);
  // Damage that came besides, then its own.
  const notes = (r.extra ?? []).filter(x => (x.i === "sets") ? bare : gone.includes(x.i)).map(x => game.messages.get(x.note)).filter(m => m && !m.flags?.[ID]?.undone);
  if ( notes.length ) await takeBackDamage(notes);
  const lay = !!who.statuses?.has("prone");
  let fresh = false;
  if ( r.note && (r.amount !== had.amount) ) {
    const dealt = game.messages.get(r.note)?.flags?.[ID]?.dealt?.amount ?? r.whole;
    const note = await reworkDamage(r.note, (dealt === r.whole) ? { why, less: r.whole - r.amount } : { why, times: r.whole ? r.amount / r.whole : 0 });
    if ( note ) { r.note = note.id; fresh = true; }
  }
  // Steps down the track. (Dealt again, the damage has put the creature back to how it stood before all of it.)
  const now = Math.abs(r.steps ?? 0) + stepsOf(stay.map(x => x.i)), were = Math.abs(had.steps) + stepsOf(rode), shift = fresh ? now : now - were, update = {};
  if ( shift && ("condition" in who.system) ) update["system.condition"] = Math.clamp(who.system.condition + shift, 0, bottom);
  if ( h.persistent && !r.was.persistent && ("conditionPersistent" in who.system) ) { if ( !now && who.system.conditionPersistent ) Object.assign(update, persistentEnds(who, whyOf(card.hazard))); else if ( now && fresh ) Object.assign(update, persistentFor(who, whyOf(card.hazard))); }
  if ( Object.keys(update).length ) await who.update(update);
  // On its feet, or still down.
  const falls = !r.landed && ((h.prone && !bare) || stay.some(x => x.prone));
  if ( !r.was.prone && (falls ? (lay && !who.statuses.has("prone")) : who.statuses.has("prone")) ) await who.toggleStatusEffect("prone", { active: falls });
  // What it left on the creature.
  const sets = [...(bare ? [h.setsHazard] : []), ...gone.map(i => line(i).setsHazard)].filter(Boolean), of = f => [f.hazard?.name, f.hazardLeft, f.hazardRider];
  const ids = who.effects.filter(e => { const f = e.flags?.[ID]; if ( !f || r.was.effects.includes(e.id) || f.guard ) return false;
    return ((f.hazardRider === name) && gone.includes(f.riderKey)) || ((f.hazardLeft === name) && bare) || ((f.hazard?.name === name) && missed && (afterMiss(h) !== "stay")) || of(f).some(n => n && sets.includes(n)); }).map(e => e.id);
  if ( ids.length ) await who.deleteEmbeddedDocuments("ActiveEffect", ids);
  // Back where it stood.
  const { displace } = await import("./ground.mjs");
  if ( r.was.at && !had.still && rode.some(i => line(i).move) && (r.still || gone.some(i => line(i).move)) ) await displace(r.was.at.uuid, { x: r.was.at.x, y: r.was.at.y });
  // What a miss does instead.
  const fresher = due.filter(x => !rode.includes(x.i)), log = (i, note) => { if ( note?.id ) r.extra.push({ i, note: note.id }); };
  for ( const x of fresher ) await ride(who, card.hazard, x, { log });
  r.rode = due.map(x => x.i);
  word(due);
}

/** What is left of it for those aboard, once an answer has taken some of it off the craft they are in. n: the craft's row. */
async function shareAgain(rows, n, h, why) {
  for ( const b of rows.filter(x => x.aboard && (x.of === n)) ) {
    const share = aboardShare(h, rows[n], { threshold: b.over ?? 0, covered: (b.over ?? null) !== null });
    if ( share.amount === b.amount ) continue;
    b.dealt ??= b.amount;
    if ( b.note ) b.note = (await reworkDamage(b.note, { why, less: b.dealt - share.amount }))?.id ?? b.note;
    b.amount = share.amount;
    b.also = [b.also?.[0], share.less ? H("aboardLessBy", { n: share.less }) : ""].filter(Boolean);
  }
}

/** What a check readies for more than the attack it answers: until its maker's next turn, for the hazard's next attack, or for an hour. */
async function readied(hazard, s, index, who) {
  if ( !who || !s.stays || !["all", "defense"].includes(s.cuts) && !s.helps ) return;
  const old = who.effects.filter(e => (e.flags?.[ID]?.guard === `${hazard.name}|${index}`)).map(e => e.id);
  if ( old.length ) await who.deleteEmbeddedDocuments("ActiveEffect", old);
  const mine = game.combat?.started ? game.combat.getCombatantsByActor(who)[0] : null, hour = s.stays === "hour";
  const data = { name: H("guarded", { name: hazard.name }), img: hazard.img, description: s.text, duration: hour ? { value: 1, units: "hours" } : { value: 1, units: "rounds", expiry: (s.stays === "next") ? "turnEnd" : "turnStart" }, ...((mine && !hour) ? { start: startFor(game.combat, mine) } : {}),
    flags: { [ID]: { guard: `${hazard.name}|${index}`, of: hazard.name, applies: "self", rules: [], modifiers: [],
      ...((s.cuts === "all") ? { hazardCured: hazard.name } : (s.cuts === "defense") ? { hazardRider: hazard.name, riderKey: "guard", attackMore: -(s.more ?? 0), guardOnce: s.stays === "next" } : {}),
      ...((s.helps && !s.cuts) ? { modifiers: [...(s.helpsWith ?? [])].map(skill => ({ target: (skill === "strength") ? "ability.str" : skill.includes(".") ? skill : `skill.${skill}`, value: s.helps, type: "", condition: s.helpsNote ?? "", group: "", useSkill: "" })) } : {}) } } };
  await who.createEmbeddedDocuments("ActiveEffect", [data]);
}

/**
 * A check against a hazard was made in answer to its card: what it saves is taken off, or given back where it was done already. Done by the GM's client.
 * lines: the rows it counts for (its maker's own, their side's, everyone's); key: whose check of which line it is; roll: the message it was made on.
 */
async function cutDamage({ message: id, line = -1, lines = null, index, pass, by = 0, roll = "", key = `use_${index}`, from = "" }) {
  const message = game.messages.get(id), card = message?.flags?.[ID]?.hazardCard, rows = foundry.utils.deepClone(card?.rows ?? []), s = card?.hazard.system.skills?.[index];
  if ( !s ) return false;
  const why = game.i18n.localize(`SAGA.Skill.${s.skill}`), now = (s.cuts && (s.stays !== "next")) ? (lines ?? [line]) : [];
  let did = false;
  for ( const r of now.map(n => rows[n]).filter(Boolean) ) {
    const before = r.tries?.[key];
    // (Its own total changed since, by a Force Point: worked out again.)
    if ( before?.pass && !(roll && (before.roll === roll)) ) continue;
    r.tries = { ...(r.tries ?? {}), [key]: { index, pass: !!pass, by, roll } };
    did = true;
    if ( pass && !r.immune ) { await settleAnswer(message, card, r, why); await shareAgain(rows, rows.indexOf(r), card.hazard.system, why); }
  }
  const helps = (pass && s.helps && !s.stays && !(card.helps ?? []).some(x => x.key === key)) ? [...(card.helps ?? []), { key, n: s.helps, skills: [...(s.helpsWith ?? [])], from: s.who ? "" : from, why }] : null;
  if ( did || helps ) await message.update({ ...(did ? { [`flags.${ID}.hazardCard.rows`]: rows } : {}), ...(helps ? { [`flags.${ID}.hazardCard.helps`]: helps } : {}) });
  if ( pass ) {
    const them = [...new Set([...(lines ?? [line]).map(n => rows[n]).filter(Boolean).map(rowActor), ...((s.helps || !(lines ?? [line]).some(n => rows[n])) ? [fromUuidSync(from)] : [])].filter(Boolean))];
    for ( const who of them ) {
      if ( s.stays ) await readied(card.hazard, s, index, who);
      // (Each time it was made, the next is harder.)
      const mark = s.dcMore && !s.dcMoreFor ? carried(who).find(e => e.flags[ID].hazard.name === card.hazard.name) : null;
      if ( mark ) await mark.update({ [`flags.${ID}.answered.${index}`]: (mark.flags[ID].answered?.[index] ?? 0) + 1 });
    }
  }
  return true;
}

/**
 * A skill use that cuts damage was made (useresults.mjs): in answer to a line of a hazard's card (`on`), or to the last thing that hurt its user, where
 * that names this check. A fall that has not happened yet is made shorter by it when it comes, until its user's next turn.
 */
export async function cutByUse(actor, message, { cuts, skill, pass, by, on = null }) {
  const fits = (m, line) => { const c = m?.flags?.[ID]?.hazardCard, r = c?.rows?.[line], index = (c?.hazard.system.skills ?? []).findIndex(s => (s.cuts === cuts) && (s.skill === skill));
    const tried = r?.tries?.[`use_${index}`];
    return (r && (index >= 0) && !r.aboard && (rowActor(r) === actor) && (tried ? (tried.roll === message.id) : !r.softened)) ? { message: m.id, line, index } : null; };
  let found = on ? fits(game.messages.get(on.message), on.line) : null;
  if ( !found && !on ) {
    const last = standingDamage(actor).at(-1)?.id;
    for ( const m of game.messages.contents.slice(-25).toReversed() ) for ( const [line, r] of (m.flags?.[ID]?.hazardCard?.rows ?? []).entries() )
      if ( !found && (Object.values(r.tries ?? {}).some(t => t.roll === message.id) || (r.note && (r.note === last))) ) found = fits(m, line);
  }
  if ( found ) return relay("hazardCut", { ...found, pass, by, roll: message.id });
  if ( on || (cuts !== "fall") ) return;
  const old = actor.effects.filter(e => e.flags?.[ID]?.fallShorter).map(e => e.id);
  if ( old.length ) await actor.deleteEmbeddedDocuments("ActiveEffect", old);
  if ( !pass ) return;
  const n = fallSteps(by), mine = game.combat?.started ? game.combat.getCombatantsByActor(actor)[0] : null;
  await actor.createEmbeddedDocuments("ActiveEffect", [{ name: H("fallShorter", { n: n * 3 }), img: "icons/svg/falling.svg", duration: { value: 1, units: "rounds", expiry: "turnStart" }, ...(mine ? { start: startFor(game.combat, mine) } : {}),
    flags: { [ID]: { fallShorter: n, of: message.speaker?.alias ?? "", modifiers: [], rules: [] } } }]);
}

/** The skills a craft's crew rolls for it, and whose station it is where nobody in particular presses the button. */
const CREW_CHECKS = { pilot: "pilot", useComputer: "systemOperator", mechanics: "engineer", perception: "copilot" };

/** A suggested skill against a hazard: a check by the character the user is acting for, which ends the hazard or takes some of it away where it says so. */
async function rollSkill(hazard, index, card = null) {
  const s = hazard.system.skills?.[index], k = card?.flags?.[ID]?.hazardCard, rows = k?.rows ?? [];
  let actor = canvas.tokens.controlled[0]?.actor ?? game.user.character;
  const V = await import("./vehicle.mjs"), role = s?.station || ((s?.skill === "pilot") ? "pilot" : "");
  // (Whoever is aboard a craft it struck makes the craft's check, from the station it asks for.)
  const self = (actor && (actor.type !== "vehicle")) ? actor : null, craft = (self && (s?.skill in CREW_CHECKS)) ? rows.map(rowActor).find(a => (a?.type === "vehicle") && (role ? (V.occupantOf(a, role) === self) : V.occupantsOf(a).includes(self))) : null;
  if ( craft ) actor = craft;
  const flies = (actor?.type !== "vehicle") ? null : craft ? self : (V.occupantOf(actor, role || CREW_CHECKS[s?.skill] || "pilot") ?? V.occupantOf(actor, "pilot"));
  if ( !s || !(actor?.isOwner || flies?.isOwner) ) return ui.notifications.warn(H("whoRolls"));
  // Whom it counts for: its maker, their side, everyone, or (one who holds on to somebody) the creature targeted.
  const those = rows.map((r, n) => ({ r, n, a: r.aboard ? null : rowActor(r) })).filter(x => x.a), side = tokenOf(actor)?.disposition;
  const other = (s.who === "one") ? those.find(x => (x.a !== actor) && [...game.user.targets].some(t => t.id === x.r.token)) : null, line = (other ?? those.find(x => x.a === actor))?.n ?? -1;
  const lines = !s.cuts ? [] : (s.who === "all") ? those.map(x => x.n) : (s.who === "allies") ? those.filter(x => (x.n === line) || (tokenOf(x.a)?.disposition === side)).map(x => x.n) : (line >= 0) ? [line] : [];
  const key = `${(flies ?? actor).id}_${index}`, at = rows[lines.includes(line) ? line : lines[0]];
  // A check that takes some of it away is made once by each, in answer to it.
  if ( s.cuts && (s.stays !== "next") && at && (at.clear || at.softened || (at.cut && !at.hit && !at.amount)) ) return ui.notifications.warn(H("cutAlready", { name: actor.name }));
  const refused = at?.tries?.[key] ? "cutTried" : ((s.cuts === "collision") && actor.system.state?.allOut) ? "cutAllOut" : "";
  if ( refused ) { ui.notifications.warn(H(refused, { name: actor.name })); if ( !game.user.isGM ) return; }
  const answer = { message: card?.id, line, lines, index, key, from: (flies ?? actor).uuid }, counts = !!card && (lines.length || s.helps || s.stays);
  const cut = (pass, by = 0, roll = "") => counts ? relay("hazardCut", { ...answer, pass, by, roll }) : null;
  // Its DC: what the other side rolls, or more for each round of something.
  let dc = s.dc, dcLabel = H("dc", { dc: s.dc });
  if ( (s.opposed !== null) && (s.opposed !== undefined) ) { dc = (await new foundry.dice.Roll(`1d20 + ${s.opposed}`).evaluate()).total; dcLabel = `1d20 ${signed(s.opposed)}`; }
  if ( s.dcMore ) {
    let n = carried(actor).find(e => e.flags[ID].hazard.name === hazard.name)?.flags[ID].answered?.[index] ?? 0;
    if ( s.dcMoreFor ) { n = await foundry.applications.api.DialogV2.prompt({ window: { title: hazard.name }, rejectClose: false, position: { width: 340 },
      content: `<label class="saga-each"><span>${escape(s.dcMoreFor)}</span><input type="number" name="n" value="0" min="0" step="1" autofocus></label>`, ok: { label: game.i18n.localize(`SAGA.Skill.${s.skill}`), callback: (event, button) => Number(button.form.elements.n.value) } });
      if ( !Number.isFinite(n) ) return; }
    dc += s.dcMore * Math.max(0, Math.floor(n)); dcLabel = H("dc", { dc });
  }
  // Help somebody's check against this same hazard has given.
  const helped = (k?.helps ?? []).filter(x => x.skills.includes(s.skill) && (!x.from || (x.from === (flies ?? actor).uuid))), aid = helped.reduce((n, x) => n + x.n, 0);
  if ( actor.type === "vehicle" ) {
    if ( s.action && !(await takeAction(flies ?? actor, s.action, { what: hazard.name })) ) return;
    const crew = V.crewNumbers(actor, flies), r = await V.crewCheck(actor, crew, { skill: s.skill, role: role || (craft ? "" : CREW_CHECKS[s.skill] ?? "pilot"), extra: aid + ((s.skill === "pilot") ? (crew.handling ?? 0) : 0), dc, wall: !s.cuts,
      title: H("skillFlavor", { skill: game.i18n.localize(`SAGA.Skill.${s.skill}`), name: hazard.name }), lines: [...helped.map(x => `${signed(x.n)} ${x.why}`), s.text, s.requires ? H("requires", { what: s.requires }) : ""].filter(Boolean) });
    if ( !r ) return;
    await cut(r.pass, r.total - dc, r.message?.id ?? "");
    if ( !r.pass && counts && r.message?.isAuthor ) await r.message.update({ [`flags.${ID}.hazardAnswer`]: { ...answer, dc: dc + (r.harder ?? 0) } });
    return (r.pass && s.ends && actor.isOwner) ? endFor(hazard, r.message, [actor], actor) : null;
  }
  const { promptCheck } = await import("./rolls.mjs");
  // (A plain Strength check: the modifier alone, with what the condition track takes off.)
  const skill = (s.skill === "strength") ? { total: (actor.system.abilities?.str?.mod ?? 0) + (actor.system.conditionPenalty ?? 0), trained: true } : actor.system.skills?.[s.skill];
  if ( !skill ) return;
  if ( s.trained && !skill.trained ) { const { untrainedWays } = await import("./skilluse.mjs"); if ( !untrainedWays(actor, s.skill).length ) { ui.notifications.warn(H("trainedOnly", { name: actor.name, skill: game.i18n.localize(`SAGA.Skill.${s.skill}`) })); if ( !game.user.isGM ) return; } }
  // (One that is a skill use of the system's own: that use, with its own DC and what follows it.)
  if ( s.use ) { const { findUse, rollUse } = await import("./skilluse.mjs"), use = findUse(s.use, actor); if ( use ) return rollUse(actor, s.skill, use, { prompt: promptCheck, ...((line >= 0) ? { cutOn: { message: card.id, line } } : {}) }); }
  if ( s.action && !(await takeAction(actor, s.action, { what: hazard.name })) ) return;
  // Made by going slowly: at half speed for the rest of the turn, whether it comes off or not.
  if ( s.slows && !actor.effects.some(e => e.active && (e.flags?.[ID]?.mark === H("slowed", { name: hazard.name }))) ) await (await import("./effects.mjs")).applyRuleEffect(actor, { name: H("slowed", { name: hazard.name }), modifiers: [{ target: "halfSpeed", value: 1 }], duration: "thisTurn" });
  const message = await promptCheck(actor, { mod: skill.total ?? 0, flavor: H("skillFlavor", { skill: game.i18n.localize(`SAGA.Skill.${s.skill}`), name: hazard.name }), targets: (s.skill === "strength") ? ["ability.str"] : [`skill.${s.skill}`, "skill.all"], untrained: !skill.trained,
    use: { resolve: () => ({ dc: { value: dc, label: dcLabel }, fixed: helped.map(x => ({ value: x.n, label: x.why })), notes: [s.text, s.requires ? H("requires", { what: s.requires }) : ""].filter(Boolean) }) } });
  const total = message?.flags?.[ID]?.roll?.total ?? message?.rolls?.[0]?.total;
  if ( message ) await cut(total >= dc, total - dc, message.id);
  // (A total raised on its card afterwards is judged again: see registerHazards.)
  const tended = [...game.user.targets].map(t => t.actor).filter(a => a && carriedOf(hazard, a).length);
  if ( message && !(total >= dc) && (counts || s.ends) && message.isAuthor ) await message.update({ [`flags.${ID}.hazardAnswer`]: { ...answer, dc, counts, ends: s.ends ? (tended.length ? tended : [actor]).map(a => a.uuid) : null, name: hazard.name } });
  if ( !message || !(total >= dc) || !s.ends ) return;
  // It is over for whoever was being seen to: the creatures targeted that carry it, or else the one who rolled.
  // (With what it left on them, where that lasts as long as it does: a web's hold.)
  return endFor(hazard, message, tended.length ? tended : [actor], actor);
}

/** What a creature carries of a hazard, with what it left on them where that lasts as long as it does. */
const carriedOf = (hazard, a) => (a?.effects ?? []).filter(e => (e.flags?.[ID]?.hazard?.name === hazard.name) || (!(hazard.system.lasts > 0) && (e.flags?.[ID]?.hazardLeft === hazard.name)) || ((e.flags?.[ID]?.hazardRider === hazard.name) && !timed(e)));

/** A hazard is over for these: `actor` made the check. */
async function endFor(hazard, message, those, actor) {
  await tiedTo(message, async () => { for ( const who of those ) {
    const ids = carriedOf(hazard, who).map(e => e.id);
    if ( !ids.length ) continue;
    await relay("endEffects", { actor: who.uuid, ids });
    // (Cured of it once, it never takes hold again: a mark on the creature says so.)
    if ( hazard.system.curedForGood && who.isOwner ) await who.createEmbeddedDocuments("ActiveEffect", [{ name: H("cured", { name: hazard.name }), img: hazard.img, flags: { [ID]: { hazardCured: hazard.name, modifiers: [], rules: [] } } }]);
    if ( hazard.system.persistent && who.isOwner && who.system.conditionPersistent ) await who.update(persistentEnds(who, whyOf(hazard)));
    await foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), content: `<p>${escape(H("ended", { name: hazard.name, who: who.name }))}</p>` });
  } });
}

/** Whoever carries a hazard ends it with an action and no check (flames put out): the user's selected token or character. */
async function endByAction(hazard) {
  const actor = canvas.tokens.controlled[0]?.actor ?? game.user.character, action = hazard.system.endAction;
  const ids = (actor?.effects ?? []).filter(e => (e.flags?.[ID]?.hazard?.name === hazard.name) || ((e.flags?.[ID]?.hazardRider === hazard.name) && !timed(e))).map(e => e.id);
  if ( !actor?.isOwner || !action ) return ui.notifications.warn(H("whoRolls"));
  if ( !ids.length ) return ui.notifications.warn(H("notCarried", { name: hazard.name, who: actor.name }));
  if ( !(await takeAction(actor, action, { what: hazard.name })) ) return;
  // (Its own to take off: whoever acts here owns the creature.)
  await actor.deleteEmbeddedDocuments("ActiveEffect", ids);
  return foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), content: `<p>${escape(H("ended", { name: hazard.name, who: actor.name }))}</p>` });
}

/* -------------------------------------------- */
/*  A hazard a creature owns: something it does */
/* -------------------------------------------- */

const ownedHazards = actor => (actor?.items ?? []).filter(item => item.type === "hazard");
const tokenOf = actor => actor?.token ?? actor?.getActiveTokens?.()[0]?.document ?? null;
/** Those near a token that a hazard of its actor's is for: everyone, or only the other side. */
function nearFor(token, squares, who) {
  return tokensNear(token, squares).filter(other => other.actor && (other.id !== token.id) && !other.actor.statuses?.has("dead")
    && ((who !== "enemies") || (other.disposition !== token.disposition)));
}
/** Whether a creature has the same thing of its own: one that spares its kind leaves such a creature alone. */
const hasLike = (actor, item) => ownedHazards(actor).some(other => other.name === item.name);

/**
 * A creature uses a hazard of its own: the action it takes, how often it may, and whom it is set against
 * (everyone within its reach, or whoever is targeted).
 */
export async function useOwnedHazard(actor, item) {
  const h = item.system;
  if ( h.limit && h.used ) return ui.notifications.warn(H("spent", { name: item.name }));
  let tokens = null;
  if ( h.reach > 0 ) {
    const token = tokenOf(actor);
    if ( !token ) return ui.notifications.warn(H("noToken", { name: actor.name }));
    tokens = nearFor(token, h.reach, h.who).filter(other => (h.who !== "unlike") || !hasLike(other.actor, item));
    // (Only those it can see.)
    if ( h.needsSight ) { const { inSight } = await import("./cover.mjs"); tokens = tokens.filter(other => inSight(token, other)); }
    if ( !tokens.length ) return ui.notifications.warn(H("nobodyNear", { name: item.name, squares: h.reach }));
  } else if ( !h.area && !game.user.targets.size && !canvas.tokens.controlled.length ) return ui.notifications.warn(H("noTargets", { name: item.name }));
  // A single target no farther than it reaches: a player is refused, the GM is told and may go on.
  if ( (h.range > 0) && !(h.reach > 0) && !h.area && tokenOf(actor) ) {
    const me = tokenOf(actor), { squaresApart } = await import("./threat.mjs");
    for ( const t of game.user.targets ) { const n = squaresApart(spaceOf(me), spaceOf(t.document), me.parent.grid.size);
      if ( n > h.range ) { ui.notifications.warn(H("outOfRange", { name: item.name, most: h.range, target: t.name, n })); if ( !game.user.isGM ) return; } }
  }
  if ( h.action && !(await takeAction(actor, h.action, { times: h.actionTimes ?? 1, what: item.name })) ) return;
  if ( h.limit ) await item.update({ "system.used": true });
  // (An area of its own is placed on the map, a cone from the creature's side.)
  if ( h.area && !tokens ) return hazardAttack(item, { from: tokenOf(actor) });
  return hazardAttack(item, { tokens: tokens ?? [...game.user.targets] });
}

/** A dose of a contact poison goes on a weapon in hand, for its next hit that deals damage. One of the stack is used up. */
export async function coatWeapon(actor, item, weapon) {
  if ( !weapon ) return;
  await weapon.setFlag(ID, "coated", { hazard: item.system.hazard, name: item.name });
  if ( (item.system.quantity ?? 1) > 1 ) await item.update({ "system.quantity": item.system.quantity - 1 }); else await item.delete();
  return foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }),
    content: `<p>${foundry.utils.escapeHTML(H("coated", { name: actor.name, weapon: weapon.name, poison: item.name }))}</p>` });
}

/** Damage was dealt with a weapon: whatever its wielder has that follows that weapon's damage attacks the one damaged. */
export async function ridersAfterDamage(roll, actor) {
  const dealer = roll?.actor ? fromUuidSync(roll.actor) : null;
  const weapon = dealer?.items?.get(roll?.item ?? "");
  const token = tokenOf(actor);
  if ( !dealer || !weapon || !token ) return;
  // A poison on the blade: this hit carries it, and it is gone.
  const coat = weapon.getFlag(ID, "coated"), { asUsedBy, poisoner } = await import("./poison.mjs");
  // (A part of the weapon may add to the attack of a poison on it: parts.mjs.)
  const { poisonMore } = await import("./parts.mjs"), venom = () => { const p = poisoner(dealer); return { ...p, attack: p.attack + poisonMore(weapon) }; };
  if ( coat?.hazard ) {
    await weapon.unsetFlag(ID, "coated");
    const poison = await hazardByName(coat.hazard);
    if ( poison ) await hazardAttack(asUsedBy(poison, venom()), { tokens: [token] });
  }
  // (One of its wielder's own making gets in where the hit meets Fortitude Defense too, and works on each turn from then on.)
  else if ( coat?.inline ) {
    await weapon.unsetFlag(ID, "coated");
    const { kindOf } = await import("./effects.mjs"), { immunitiesAgainst } = await import("./immunity.mjs");
    if ( (kindOf(actor) === "living") && !turnedAway(immunitiesAgainst(actor, dealer), ["poison"]) && ((roll?.total ?? 0) >= (actor.system.defenses?.fortitude?.total ?? Infinity)) ) {
      const poison = asUsedBy(coat.inline, venom());
      for ( const old of actor.effects.filter(e => e.flags?.[ID]?.hazard && (e.flags[ID].of === poison.name)) ) await old.delete();
      await stays(actor, poison);
      await foundry.documents.ChatMessage.implementation.create({ content: `<p>${foundry.utils.escapeHTML(game.i18n.format("SAGA.Effect.poisoned", { name: token.name, poison: poison.name }))}</p>` });
    }
  }
  const name = weapon.name.trim().toLowerCase();
  for ( const item of ownedHazards(dealer) ) {
    const on = [...(item.system.onDamage ?? [])].map(n => String(n).trim().toLowerCase());
    if ( !(on.includes("*") || on.some(n => (n === name) || name.startsWith(n))) || !fitsSize(item.system.sizeUpTo, actor.system.size) ) continue;
    // (Set against the attack roll: only when it reaches that defense too. Its dice are the weapon's.)
    const h = item.system;
    if ( h.versusAttackRoll && !((roll?.total ?? 0) >= (actor.system.defenses?.[h.versusAttackRoll]?.total ?? Infinity)) ) continue;
    const die = /d\d+/.exec(weapon.system.damage ?? "")?.[0] ?? "d6";
    // One that waits: carried by the creature until its next turn begins.
    // (On it already, it goes on: no second one.)
    if ( h.waits && actor.effects.some(e => (e.flags?.[ID]?.waitingHazard?.name === item.name) || (e.flags?.[ID]?.hazard?.name === item.name)) ) continue;
    if ( h.waits ) { await actor.createEmbeddedDocuments("ActiveEffect", [{ name: item.name, img: item.img, description: H("waiting", { name: item.name }),
      flags: { [ID]: { waitingHazard: { ...item.toObject(), uuid: item.uuid, owner: dealer.uuid, ownerName: dealer.name }, modifiers: [], rules: [] } } }]); continue; }
    await hazardAttack(h.weaponDice ? { ...item.toObject(), uuid: item.uuid, system: { ...h.toObject(), damage: `${h.weaponDice}${die}` } } : item, { tokens: [token] });
  }
  // A part of the weapon that leaves whoever it damages under a hazard (a crystal whose blade sets what it cuts on fire): the hazard is on them
  // from now, and works as it does on anyone. One who is under it already is not put under it twice.
  const { workingParts } = await import("./upgrades.mjs");
  for ( const part of workingParts(weapon) ) {
    const set = part.system.setsHazard ? await hazardByName(part.system.setsHazard) : null;
    if ( !set || actor.effects.some(e => e.flags?.[ID]?.hazard && (e.flags[ID].of === set.name)) ) continue;
    await stays(actor, { ...set.toObject(), uuid: set.uuid });
    await foundry.documents.ChatMessage.implementation.create({ content: `<p>${foundry.utils.escapeHTML(game.i18n.format("SAGA.Upgrade.setOn", { name: token.name, hazard: set.name, source: part.name }))}</p>` });
  }
}

/** A turn begins: whatever stands near enough with something that reaches whoever starts a turn there, sets it on them. */
async function auras(combat) {
  const token = combat.combatant?.token;
  if ( !token?.actor || !token.parent ) return;
  // Several of one kind attack it once: the first that reaches it.
  const struck = new Set(), { inSight } = await import("./cover.mjs");
  for ( const other of token.parent.tokens ) {
    if ( (other.id === token.id) || !other.actor || other.actor.statuses?.has("dead") || other.actor.statuses?.has("unconscious") ) continue;
    for ( const item of ownedHazards(other.actor) ) {
      const h = item.system;
      if ( !(h.aura > 0) || ((h.who === "enemies") && (other.disposition === token.disposition)) || ((h.who === "unlike") && hasLike(token.actor, item)) ) continue;
      if ( struck.has(item.name) || !tokensNear(other, h.aura).some(t => t.id === token.id) || !inSight(other, token) ) continue;
      struck.add(item.name);
      await hazardAttack(item, { tokens: [token] });
    }
  }
}

/** The fight on a scene: the one this user has in the tracker if it is there, or else that scene's own (begun before one that waits). */
export const fightOn = scene => { const id = scene?.id ?? scene ?? null, on = c => !id || !c.scene || (c.scene.id === id);
  if ( game.combat && on(game.combat) ) return game.combat;
  const there = (game.combats?.contents ?? []).filter(c => id && (c.scene?.id === id));
  return there.find(c => c.started) ?? there[0] ?? game.combat ?? null; };

/** Put a hazard that acts on a count of its own into the turn order. */
async function joinFight(hazard, scene = null) {
  const combat = fightOn(scene);
  if ( !combat || !game.user.isGM ) return;
  if ( combat.combatants.some(c => c.getFlag(ID, "hazard")?.name === hazard.name) ) return ui.notifications.info(H("joined", { name: hazard.name }));
  const fixed = hazard.system.initiativeFixed;
  if ( (fixed !== null) && (fixed !== undefined) ) return combat.createEmbeddedDocuments("Combatant", [{ name: hazard.name, img: hazard.img, initiative: fixed, flags: { [ID]: { hazard } } }]);
  const roll = await new foundry.dice.Roll(`1d20 + ${hazard.system.initiative ?? 0}`).evaluate();
  await combat.createEmbeddedDocuments("Combatant", [{ name: hazard.name, img: hazard.img, initiative: roll.total, flags: { [ID]: { hazard } } }]);
  await roll.toMessage({ speaker: { alias: hazard.name }, flavor: escape(H("joinCard", { name: hazard.name })) });
}

/**
 * Use a hazard by its name: a poison a character carries points at the hazard it is. The GM's hazards are in the pack
 * "hazards"; what a mine a player sets does when it goes off is in its own pack, "mines", apart from them.
 */
export async function hazardByName(name) {
  const want = String(name ?? "").trim().toLowerCase();
  if ( !want ) return null;
  const world = game.items.find(i => (i.type === "hazard") && (i.name.trim().toLowerCase() === want));
  if ( world ) return world;
  for ( const key of ["hazards", "mines"] ) {
    const pack = game.packs.get(`${ID}.${key}`), entry = pack ? (await pack.getIndex()).find(e => e.name.trim().toLowerCase() === want) : null;
    if ( entry ) return pack.getDocument(entry._id);
  }
  return null;
}

/** Whether a point lies in a placed device's square. */
const inDevice = (r, p) => { const s = r.shapes[0]; return s && (p.x >= s.x) && (p.x < s.x + s.width) && (p.y >= s.y) && (p.y < s.y + s.height); };

export function registerHazards() {
  Hooks.on("preCreateChatMessage", (message, data, options, userId) => {
    if ( !linking || (userId !== game.user.id) || message.rolls?.length || message.flags?.["dice-so-nice"]?.linkedTo ) return;
    message.updateSource({ "flags.dice-so-nice.linkedTo": linking });
  });
  onRelay("hazardCut", cutDamage);
  // A check made in answer to a hazard's card that a Force Point or a reroll has brought to its DC after all.
  Hooks.on("updateChatMessage", async (message, changed, options, userId) => {
    const a = message.flags?.[ID]?.hazardAnswer, total = message.flags?.[ID]?.roll?.total;
    if ( !a || (userId !== game.user.id) || !changed.flags?.[ID]?.roll || !(total >= a.dc) ) return;
    const { dc, ends, counts = true, name, ...answer } = a;
    await message.update({ [`flags.${ID}.hazardAnswer`]: null });
    if ( counts ) await relay("hazardCut", { ...answer, pass: true, by: total - dc, roll: message.id });
    const them = (ends ?? []).map(uuid => fromUuidSync(uuid)).filter(Boolean), hazard = them.flatMap(carried).map(e => e.flags[ID].hazard).find(h => h.name === name), by = fromUuidSync(a.from);
    if ( hazard && by ) await endFor(hazard, message, them, by);
  });
  onRelay("placeDevice", async ({ scene: id, centre, side, name, hazard, holds, text }) => {
    const scene = game.scenes.get(id), half = side * (scene?.grid.size ?? 100) / 2;
    if ( !scene ) return;
    await scene.createEmbeddedDocuments("Region", [{ name, color: "#3aa0d8", visibility: CONST.REGION_VISIBILITY.ALWAYS,
      shapes: [{ type: "rectangle", x: centre.x - half, y: centre.y - half, width: 2 * half, height: 2 * half }], flags: { [ID]: { device: { hazard, holds, text } } } }]);
  });
  // One that comes back by the minute, the hour or the day is not counted by the clock: the GM says when, on the creature's own sheet
  // (the mark of what it carries), and sees there how many times it has hit.
  Hooks.on("renderActorSheetV2", (sheet, element) => {
    const actor = sheet.document;
    for ( const chip of element.querySelectorAll?.(".effect-chip[data-effect-id]") ?? [] ) {
      const effect = actor?.effects?.get(chip.dataset.effectId), hazard = effect?.flags?.[ID]?.hazard;
      if ( !hazard || !SAID_BACK.includes(hazard.system?.recurs) || chip.querySelector(".hazard-back") ) continue;
      const hits = effect.flags[ID].hits ?? 0;
      if ( hits ) chip.querySelector("a[data-action=removeEffect]")?.insertAdjacentHTML("beforebegin", ` <small class="hazard-hits" data-tooltip="${escape(H("hitsSoFar", { n: hits }))}">${hits}</small>`);
      if ( !game.user.isGM ) continue;
      chip.querySelector("a[data-action=removeEffect]")?.insertAdjacentHTML("beforebegin", `<a class="hazard-back" data-tooltip="${escape(H("backNow", { name: hazard.name }))}" aria-label="${escape(H("backNow", { name: hazard.name }))}"><i class="fa-solid fa-rotate-right" inert></i></a>`);
      chip.querySelector(".hazard-back")?.addEventListener("click", event => { event.preventDefault(); event.stopPropagation();
        const token = tokenOf(actor);
        if ( !token ) return ui.notifications.warn(H("backNeedsToken", { name: actor.name }));
        hazardAttack(effect.flags[ID].hazard, { tokens: [token], again: true }); });
    }
  });
  // A weapon that deals no damage of its own (a tongue that only takes hold): what follows its damage follows its hit, for whoever rolled it.
  Hooks.on("createChatMessage", (message, options, userId) => {
    if ( userId !== game.user.id ) return;
    const r = message.flags?.[ID]?.roll, v = r?.verdict;
    if ( !r?.item || (v?.kind !== "attack") || !v.target || r.areaIn ) return;
    const dealer = r.actor ? fromUuidSync(r.actor) : null, weapon = dealer?.items?.get(r.item);
    if ( (weapon?.type !== "weapon") || weapon.system.damage ) return;
    if ( (r.natural === 1) || !((r.natural === 20) || (r.total >= v.defense)) ) return;
    const struck = fromUuidSync(v.target);
    if ( struck ) ridersAfterDamage(r, struck);
  });
  // Under something that turns a natural 1 on an attack roll against its own side (the rule "natural1AtAlly"): the next attack roll of the
  // encounter must be at an ally. Marked on the creature; the attack that follows is looked at, and said where it was at somebody else.
  Hooks.on("createChatMessage", async (message, options, userId) => {
    if ( userId !== game.user.id ) return;
    const r = message.flags?.[ID]?.roll, v = r?.verdict, actor = r?.actor ? fromUuidSync(r.actor) : null;
    if ( (v?.kind !== "attack") || !actor?.isOwner || !(actor.system.rules?.has?.("natural1AtAlly") || actor.effects.some(e => e.flags?.[ID]?.mustAttackAlly)) ) return;
    const Msg = foundry.documents.ChatMessage.implementation, say = text => Msg.create({ speaker: Msg.getSpeaker({ actor }), content: `<p>${escape(text)}</p>` });
    const mark = actor.effects.find(e => e.flags?.[ID]?.mustAttackAlly), what = mark?.flags[ID].mustAttackAlly ?? carried(actor).find(e => [...(e.flags[ID].hazard.system?.carries ?? [])].includes("natural1AtAlly"))?.name ?? game.i18n.localize("SAGA.Rule.natural1AtAlly");
    if ( mark ) {
      const struck = v.target ? fromUuidSync(v.target) : null, mine = tokenOf(actor), theirs = tokenOf(struck?.actor ?? struck);
      if ( struck && mine && theirs && (theirs.disposition === mine.disposition) && (theirs.id !== mine.id) ) { await mark.delete(); await say(H("allyDone", { name: actor.name, what })); }
      else await say(H("mustBeAlly", { name: actor.name, what, target: theirs?.name ?? struck?.name ?? "?" }));
    }
    else if ( r.natural === 1 ) {
      await actor.createEmbeddedDocuments("ActiveEffect", [{ name: `${what}: ${H("nextAtAlly")}`, img: "icons/svg/hazard.svg", description: H("nextAtAlly"), flags: { [ID]: { mustAttackAlly: what, modifiers: [], rules: [] } } }]);
      await say(H("turnsOnAlly", { name: actor.name, what }));
    }
  });
  // (It holds to the end of the encounter.)
  Hooks.on("deleteCombat", combat => { if ( game.users.activeGM?.isSelf ) for ( const c of combat.combatants ) for ( const e of (c.actor?.effects ?? []).filter(x => x.flags?.[ID]?.mustAttackAlly) ) e.delete(); });
  // Crossing a device's edge: its hazard. Coming in: held, if it holds.
  Hooks.on("moveToken", async (token, movement, options) => {
    if ( !game.users.activeGM?.isSelf || !token.actor || options?.sagaPushed ) return;
    const g = token.parent.grid.size, mid = p => ({ x: p.x + (token.width * g / 2), y: p.y + (token.height * g / 2) });
    for ( const r of token.parent.regions ) {
      const d = r.flags?.[ID]?.device;
      if ( !d ) continue;
      const was = inDevice(r, mid(movement.origin)), now = inDevice(r, mid(movement.destination));
      if ( was === now ) continue;
      if ( d.hazard ) { const h = await hazardByName(d.hazard); if ( h ) await hazardAttack(h, { tokens: [token.object ?? token] }); }
      if ( now && d.holds && !token.actor.statuses.has("immobilized") ) {
        await token.actor.toggleStatusEffect("immobilized", { active: true });
        await foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor: token.actor }),
          content: `<p>${escape(game.i18n.format("SAGA.Device.held", { name: token.name, device: r.name }))}</p>${d.text ? `<p class="hint">${escape(d.text)}</p>` : ""}` });
      }
    }
  });
  // The hazard taken off a creature (treated, escaped, ended by a miss): the conditions it left for as long as it lasted go too.
  Hooks.on("deleteActiveEffect", effect => {
    const gone = effect.flags?.[ID]?.hazard, actor = effect.parent;
    if ( !gone || (gone.system?.lasts > 0) || !game.users.activeGM?.isSelf || !actor?.effects || carried(actor).some(e => e.flags[ID].hazard.name === gone.name) ) return;
    const left = actor.effects.filter(e => (e.flags?.[ID]?.hazardLeft === gone.name) || ((e.flags?.[ID]?.hazardRider === gone.name) && !timed(e))).map(e => e.id);
    if ( left.length ) actor.deleteEmbeddedDocuments("ActiveEffect", left);
  });
  // A Force Point spent by somebody who carries a hazard that waits for it (Sith poison).
  Hooks.on("updateActor", async (actor, changed, options) => {
    if ( !options?.sagaForceSpent || options.sagaTempOver || !game.users.activeGM?.isSelf ) return;
    const token = tokenOf(actor);
    if ( token ) for ( const e of carried(actor) ) if ( e.flags[ID].hazard.system.recurs === "forcePoint" ) await hazardAttack(e.flags[ID].hazard, { tokens: [token], again: true });
  });
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const card = message.flags?.[ID]?.hazardCard;
    if ( !card ) return;
    html.querySelector("[data-saga-hazard-apply]")?.addEventListener("click", async event => {
      // (The event forgets its button once this waits for anything.)
      const button = event.currentTarget, rows = foundry.utils.deepClone(card.rows);
      let done = 0;
      await tiedTo(message, async () => { for ( const r of rows ) {
        if ( r.aboard ) { const who = r.done ? null : fromUuidSync(r.actor); if ( who?.isOwner && (r.amount > 0) ) { r.note = (await applyDamageTo(who, r.amount, { types: [card.hazard.system.aboardType || card.hazard.system.damageType].filter(Boolean) }))?.id; r.done = true; done++; } continue; }
        const actor = game.scenes.get(r.scene)?.tokens.get(r.token)?.actor; if ( !actor?.isOwner ) continue; await applyOne(actor, card.hazard, r); done++; } });
      if ( !done ) return ui.notifications.warn("SAGA.Damage.nobody", { localize: true });
      button.disabled = true;
      if ( rows.some(r => r.note || r.was) && message.canUserModify(game.user, "update") ) await message.update({ [`flags.${ID}.hazardCard.rows`]: rows });
    });
    for ( const button of html.querySelectorAll("[data-saga-hazard-skill]") ) button.addEventListener("click", () => rollSkill(card.hazard, Number(button.dataset.sagaHazardSkill), message));
    // What it does when the GM says so (it has reached the plant: swallowed): to the creature selected, or else targeted.
    for ( const button of html.querySelectorAll("[data-saga-hazard-said]") ) button.addEventListener("click", async () => {
      const x = card.hazard.system.riders?.[Number(button.dataset.sagaHazardSaid)], actor = canvas.tokens.controlled[0]?.actor ?? [...game.user.targets][0]?.actor;
      if ( !x || !actor?.isOwner ) return ui.notifications.warn(H("saidNobody"));
      const said = await ride(actor, card.hazard, { ...x, i: Number(button.dataset.sagaHazardSaid) });
      return foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), content: `<p>${escape(`${actor.name}: ${said || riderWord(x)} (${card.hazard.name})`)}</p>` });
    });
    html.querySelector("[data-saga-hazard-join]")?.addEventListener("click", () => joinFight(card.hazard, game.scenes.get(card.scene) ?? null));
    html.querySelector("[data-saga-hazard-end]")?.addEventListener("click", () => endByAction(card.hazard));
    // The hazard that follows this one: set against the same creatures, when the GM says its time has come.
    html.querySelector("[data-saga-hazard-then]")?.addEventListener("click", async () => {
      const next = await hazardByName(card.then?.name);
      if ( !next ) return ui.notifications.warn(H("thenMissing", { name: card.then?.name ?? "" }));
      const those = (card.rows ?? []).map(r => game.scenes.get(r.scene)?.tokens.get(r.token)).filter(Boolean);
      return hazardAttack(next, those.length ? { tokens: those } : {});
    });
  });

  // The start of a turn: whatever a creature carries that comes back each round attacks it again; and a hazard
  // whose own turn it is asks for its targets. One client does it: the GM's.
  Hooks.on("updateCombat", async (combat, changed, options) => {
    if ( !(("turn" in changed) || ("round" in changed)) || (options?.direction === -1) || !combat.started || !game.users.activeGM?.isSelf ) return;
    const c = combat.combatant;
    const own = c?.getFlag(ID, "hazard");
    if ( own ) {
      return foundry.documents.ChatMessage.implementation.create({ speaker: { alias: own.name }, whisper: game.users.filter(u => u.isGM).map(u => u.id),
        content: `<div class="saga-hazard-card"><p class="head"><i class="fa-solid fa-triangle-exclamation" inert></i> <strong>${escape(H("itsTurn", { name: own.name }))}</strong></p><p>${escape(H("itsTurnHint"))}</p>
          <div class="saga-card-buttons"><button type="button" data-saga-hazard-turn="1">${escape(H("attackTargets"))}</button></div></div>`, flags: { [ID]: { hazardTurn: own } } });
    }
    const token = c?.token;
    if ( !token?.actor ) return;
    // What it may do once a round is ready again.
    for ( const item of ownedHazards(token.actor) ) if ( (item.system.limit === "round") && item.system.used ) await item.update({ "system.used": false });
    for ( const e of carried(token.actor) ) if ( e.flags[ID].hazard.system.recurs === "turnStart" ) await hazardAttack(e.flags[ID].hazard, { tokens: [token], again: true });
    // What waited for this turn attacks now, once.
    for ( const e of token.actor.effects.filter(x => x.flags?.[ID]?.waitingHazard) ) { const w = e.flags[ID].waitingHazard; await e.delete(); await hazardAttack(w, { tokens: [token] }); }
    await auras(combat);
    // What comes back on the turn of the creature that gave it: for everyone here who carries one of its.
    for ( const other of (token.parent?.tokens ?? []) ) {
      if ( !other.actor ) continue;
      for ( const e of carried(other.actor) ) if ( (e.flags[ID].hazard.system.recurs === "ownerTurn") && (e.flags[ID].hazard.owner === token.actor.uuid) ) await hazardAttack(e.flags[ID].hazard, { tokens: [other], again: true });
    }
  });
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const own = message.flags?.[ID]?.hazardTurn;
    // (Its turns are counted on its place in the turn order: one that grows worse each round does so from its second.)
    if ( own ) html.querySelector("[data-saga-hazard-turn]")?.addEventListener("click", async () => {
      const c = game.combat?.combatants.find(x => x.getFlag(ID, "hazard")?.name === own.name), n = c?.getFlag(ID, "turns") ?? 0;
      if ( c?.isOwner ) await c.setFlag(ID, "turns", n + 1);
      return hazardAttack(own, { again: true, back: n - 1 });
    });
  });
}
