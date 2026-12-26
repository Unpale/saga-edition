/**
 * Taking damage, bonus hit points, damage reduction, the damage threshold, and second wind.
 * resolveDamage is pure, so the rules can be tested without Foundry.
 */

import { rollModifiers, actionFor } from "./modifiers.mjs";
import { immuneTo } from "./immunity.mjs";
import { takeAction } from "./turn.mjs";
import { SAGA } from "./config.mjs";
import { leaderOf, masterOf } from "./leading.mjs";
import { fightOf } from "./standing.mjs";
import { trackDamage } from "./protocol.mjs";
import { angledShield, under } from "./fleet.mjs";
import { isUnit, wornBy, unitDown } from "./battalion.mjs";

/**
 * Work out what one hit does to a creature.
 *   - Damage reduction comes off first, unless the attack ignores it (lightsabers do).
 *   - Bonus hit points are used up before real ones.
 *   - Damage that equals or exceeds the damage threshold moves the creature 1 step down the condition track.
 *   - At 0 hit points the creature goes to the bottom of the track: unconscious or disabled, or killed or
 *     destroyed if that same hit met the threshold.
 * @param {object} o
 * @param {number} o.amount     Damage rolled
 * @param {number} o.dr         The creature's damage reduction
 * @param {boolean} o.ignoreDR  The attack ignores damage reduction
 * @param {number} o.temp       Bonus hit points
 * @param {number} o.hp         Current hit points
 * @param {number} o.threshold  Damage threshold
 * @param {number} o.condition  Step on the condition track (0 is normal)
 * @param {number} o.bottom     The last step of the track
 * @param {string} [o.kind]     "stun" or "ion": half the damage comes off hit points. If it empties them the
 *                              creature is knocked out (not killed); if the full damage meets the threshold
 *                              it moves 2 steps down the track.
 * @param {boolean} [o.droid]   The creature is a droid: immune to stun, and the one ion's further effects are for.
 * @param {boolean} [o.massed]  A battalion hit by anything but an area attack: what gets past its damage reduction is halved.
 * @param {boolean} [o.immune]  It is immune to stun damage (a droid is, unless said otherwise)
 *                              Other creatures take the halved ion damage and nothing more.
 */
export function resolveDamage({ amount, dr = 0, ignoreDR = false, temp = 0, hp, threshold, condition, bottom = 5, kind = "", droid = false, cyber = false, immune = droid, afterHalf = 0, notHalved = false, killTimes = 1, massed = false, overwhelms = false }) {
  if ( (kind === "stun") || (kind === "ion") ) {
    if ( (kind === "stun") && immune ) {
      return { reduced: 0, taken: 0, fromTemp: 0, hp, temp, condition, steps: 0, overThreshold: false, outcome: "immune" };
    }
    const cut = ignoreDR ? 0 : Math.min(Math.max(0, dr), Math.max(0, amount));
    const full = Math.floor(Math.max(0, amount - cut) / (massed ? 2 : 1));
    const half = (notHalved ? full : Math.floor(full / 2)) + (full > 0 ? afterHalf : 0);
    const offTemp = Math.min(Math.max(0, temp), half);
    const left = Math.max(0, hp - (half - offTemp));
    // Ion's further effects are for droids and the like; stun's are for everything it can affect.
    // Ion does more than singe droids and anything with cybernetic parts.
    const special = (kind === "stun") || droid || cyber;
    const over = special && (full > 0) && (full >= threshold);
    let next = condition, result = "";
    // (Some stun damage knocks out whoever it would bring down before it is halved.)
    if ( ((left === 0) || (overwhelms && (kind === "stun") && (full >= hp))) && (hp > 0) ) { next = bottom; result = special ? (kind === "stun" ? "stunned" : "disabled") : "down"; }
    else if ( over ) next = Math.min(bottom, condition + 2);
    return { reduced: cut, taken: half, fromTemp: offTemp, hp: left, temp: temp - offTemp, condition: next, steps: next - condition,
      overThreshold: over, outcome: result };
  }
  const reduced = ignoreDR ? 0 : Math.min(Math.max(0, dr), Math.max(0, amount));
  const taken = Math.floor(Math.max(0, amount - reduced) / (massed ? 2 : 1));
  const fromTemp = Math.min(Math.max(0, temp), taken);
  const newHp = Math.max(0, hp - (taken - fromTemp));
  const overThreshold = (taken > 0) && (taken >= threshold);
  let newCondition = condition;
  let outcome = "";
  if ( (newHp === 0) && (hp > 0 || taken > fromTemp) ) {
    newCondition = bottom;
    // (Whether it kills may be weighed against a threshold that counts more than once.)
    outcome = (overThreshold && (taken >= threshold * Math.max(1, killTimes))) ? "dead" : "down";
  }
  else if ( overThreshold ) newCondition = Math.min(bottom, condition + 1);
  return {
    reduced, taken, fromTemp,
    hp: newHp,
    temp: temp - fromTemp,
    condition: newCondition,
    steps: newCondition - condition,
    overThreshold,
    outcome
  };
}

/**
 * The damage reduction that counts against an attack: the best of those its damage types do not get past.
 * "DR 5/energy" does nothing against energy damage; a plain "DR 1" always counts.
 * @param {{value: number, bypass: string[]}[]} reductions
 * @param {string[]} types   The damage types of the attack. Empty: unknown, so nothing is bypassed.
 * @param {string[]} when    What is true of the attack that dealt it ("cover": the defender has cover from it).
 *
 * A reduction may also work only against certain damage types ("only"), or only when something is true of
 * the attack ("when"). With the types or the attack unknown, such a reduction does not count.
 */
export function applicableDR(reductions, types = [], when = [], typed = []) {
  const whole = types.filter(t => !typed.some(p => p.type === t));
  const counts = reductions.filter(r => !(r.bypass ?? []).some(type => whole.includes(type))
    && (!(r.only ?? []).length || r.only.some(type => types.includes(type)))
    // (One against a type that only a part of the hit has takes nothing off the rest.)
    && (r.when ?? []).every(key => when.includes(key))).map(r => Math.min(r.value, r.only?.length ? (shareOf(r.only, types, typed) ?? Infinity) : Infinity));
  // The best one counts; whatever lowers damage reduction is taken off it, never below nothing.
  return Math.max(0, Math.max(0, ...counts.filter(value => value > 0)) + counts.filter(value => value < 0).reduce((sum, value) => sum + value, 0));
}

/** How much of a hit is of one of these types: null for all of it. typed: { type, amount } of the parts that alone have theirs. */
export function shareOf(only, types, typed = []) {
  if ( types.some(t => only.includes(t) && !typed.some(p => p.type === t)) ) return null;
  return typed.filter(p => only.includes(p.type)).reduce((n, p) => n + p.amount, 0);
}

/**
 * What an energy shield does to a hit. Damage up to the Shield Rating is stopped outright. Damage above
 * it loses that much and wears the shield down by 5.
 * @param {number} amount   Damage of the hit
 * @param {number} rating   The shield's rating now
 * @returns {{amount: number, rating: number, absorbed: number}}
 */
export function applyShield(amount, rating, wear = 5) {
  if ( (rating <= 0) || (amount <= 0) ) return { amount, rating: Math.max(0, rating), absorbed: 0 };
  if ( amount <= rating ) return { amount: 0, rating, absorbed: amount };
  return { amount: amount - rating, rating: Math.max(0, rating - wear), absorbed: rating };
}

/** The hit points a blow really took: none beyond those that were left, and none from somebody already out of the fight (wasted). */
export function lostTo(before, hp) {
  const took = Math.max(0, Math.max(0, before.hp) - Math.max(0, hp ?? before.hp));
  return ((before.condition ?? 0) >= 5) ? { lost: 0, wasted: took } : { lost: took };
}

/**
 * Whether what halves or stops "the next damage" is for this damage: made against one attack, it is for that attack's own
 * card, and where the damage names no attack, for damage from the one who made it.
 */
export function wardCounts(f, { from = "", message = "", isAttack = false } = {}) {
  if ( !f?.nextDamage ) return false;
  if ( f.nextDamageOf && message && (isAttack || (f.nextDamageOf === message)) ) return f.nextDamageOf === message;
  return !f.nextDamageFrom || (f.nextDamageFrom === from);
}

/** Whether half of what was turned aside comes through all the same: autofire, or a Force power, that hit. (`power.half`: it missed the one it was aimed at.) */
export const comesThrough = ({ when = [], areaHit = false, inArea = false, power = null } = {}) => power ? (inArea ? areaHit : !power.half) : (when.includes("autofire") && areaHit);

/** What a power's own steps down the condition track have taken off a creature's threshold since it was used: `then` and `now`, its places on the track; the track's penalties. */
export const stepsSince = (then, now, track) => (Number.isFinite(then) && (now > then)) ? (track[then]?.penalty ?? 0) - (track[now]?.penalty ?? 0) : 0;

/** Whether damage dealt again counts as stun damage for what it brought down (`again.stun`): only a drop is changed by it. */
export const stunsInstead = (again, outcome, { vehicle = false, immune = false } = {}) => !!again?.stun && !vehicle && !immune && ["down", "dead", "disabled"].includes(outcome);

/** How a creature stands: what damage changes, noted before it is dealt and after. */
function standing(actor) {
  const s = actor.system;
  return { actor: actor.uuid, defenses: Object.fromEntries(["reflex", "fortitude", "will"].map(k => [k, s.defenses?.[k]?.total ?? null])), hp: s.hp.value, temp: s.hp.temp ?? 0, condition: s.condition, persistent: !!s.conditionPersistent, persistentFrom: [...(s.persistentFrom ?? [])], downAt: s.downAt ?? null, wakeTries: s.wakeTries ?? 0, downBy: s.downBy ?? "",
    ...(isUnit(actor) ? { unit: { lost: s.unit.lost, disbanded: s.unit.disbanded, persistent: s.conditionPersistent } } : {}),
    statuses: ["prone", "unconscious", "dead"].filter(id => actor.statuses.has(id)), shield: s.shield ? { item: s.shield.item ?? null, rating: s.shield.own ?? s.shield.rating, effects: (s.shield.effects ?? []).map(id => [id, actor.effects.get(id)?.flags?.["saga-edition"]?.shieldNow ?? 0]) } : null };
}

/**
 * What a creature goes back to when one damage is taken from it: how it stood before, with whatever came in between kept (healing, other harm, a step of
 * its own). Pure. was, after: how it stood before and right after that damage; now: how it stands. A note of older make has no `after`: all goes back.
 */
export function backFrom(was, after, now, { max = Infinity, bottom = 5 } = {}) {
  const a = after ?? now, moved = k => (now[k] ?? 0) - (a[k] ?? 0), kept = !!after;
  return { hp: Math.max(0, Math.min(Math.max(max, was.hp), was.hp + moved("hp"))), temp: Math.max(0, (was.temp ?? 0) + moved("temp")),
    condition: Math.max(0, Math.min(bottom, was.condition + moved("condition"))),
    // (Something else has changed it since: that stands.)
    persistent: (kept && (now.persistent !== a.persistent)) ? null : was.persistent,
    // Marks it put on go; what was on the creature before, or came later, stays.
    off: ["prone", "unconscious", "dead"].filter(id => now.statuses.includes(id) && !was.statuses.includes(id) && (!kept || a.statuses.includes(id))),
    on: ["prone", "unconscious", "dead"].filter(id => !now.statuses.includes(id) && was.statuses.includes(id) && (!kept || !a.statuses.includes(id))),
    lost: was.unit ? Math.max(0, was.unit.lost + (now.unit?.lost ?? 0) - (a.unit?.lost ?? 0)) : null,
    shield: was.shield?.item ? Math.max(0, was.shield.rating + (kept ? (now.shield?.rating ?? 0) - (a.shield?.rating ?? 0) : 0)) : null };
}

/** Apply damage to an actor and say in chat what happened. */
export async function applyDamageTo(actor, amount, { ignoreDR = false, ignoreShield = false, kind = "", types = [], when = [], maim = false, from = "", noThreshold = false, source = null, extraStep = 0, attackers = [], drainsShield = 0, lessDR = 0, lessThreshold = 0, message = "", again = null, afterHalf = 0, notHalved = false, halfThreshold = false, inArea = false, whole = false, crit = false, areaHit = false, lessShield = 0, shieldWear = 0, halfPastShield = false, drBeaten = false, typed = [], overwhelms = false } = {}) {
  const s = actor.system;
  if ( !s?.hp ) return;
  // A projection: there is nothing there to hurt.
  if ( s.rules?.has("hologram") ) return ui.notifications.info(game.i18n.format("SAGA.Template.passesHologram", { name: actor.name }));
  // The fight and the round it happens in, noted before anything it brings about.
  const fight = fightOf(actor), inRound = fight?.round ?? 0;
  // Not a creature but a thing (a stretch of wall): what the token stands for takes it.
  if ( actor.token?.flags?.["saga-edition"]?.thing ) return (await import("./objects.mjs")).hurtThing(actor, amount, { ignoreDR, lessDR, kind, types, source, message });
  // As it was dealt, so that something answering it can have it taken back and dealt again (see reworkDamage).
  const dealt = { amount, opts: { ignoreDR, ignoreShield, kind, types, when, maim, from, noThreshold, source, extraStep, attackers, drainsShield, lessDR, lessThreshold, message, afterHalf, notHalved, halfThreshold, inArea, whole, crit, areaHit, lessShield, shieldWear, halfPastShield, drBeaten, typed, overwhelms }, ...(again ? { again } : {}) };
  if ( again ) {
    amount = Math.max(0, Math.floor(amount * (again.times ?? 1)) - (again.less ?? 0) + (again.more ?? 0));
    if ( again.noSteps ) noThreshold = true;
  }
  // Damage of a kind that is halved for this creature.
  // (Not when the damage is all of the types it spares: a weapon of energy alone.)
  const eased = (amount > 0) ? (s.modifiers?.softened ?? []).find(x => (!x.only.length || x.only.some(t => types.includes(t))) && x.when.every(k => when.includes(k))
    && !((x.except ?? []).length && types.some(t => !t.startsWith("tag:")) && types.filter(t => !t.startsWith("tag:")).every(t => x.except.includes(t)))) : null;
  // (Only a part of the hit is of that kind: only that part is halved.)
  const easy = eased?.only.length ? shareOf(eased.only, types, typed) : null;
  if ( eased ) amount = (easy === null) ? Math.floor(amount / 2) : Math.max(0, amount - Math.ceil(Math.min(easy, amount) / 2));
  if ( easy !== null ) typed = typed.map(p => eased.only.includes(p.type) ? { ...p, amount: Math.floor(p.amount / 2) } : p);
  // A craft weak to this kind of damage (ion vulnerability: its field weakTo) takes twice as much of it.
  if ( (amount > 0) && (actor.type === "vehicle") && [...(s.weakTo ?? [])].some(t => (t === kind) || types.includes(t)) ) amount *= 2;
  // Something on the creature puts its next damage off: kept on that effect until the end of its next turn.
  const delay = (amount > 0) ? actor.effects.find(e => e.flags?.["saga-edition"]?.delaysDamage && !e.flags["saga-edition"].held) : null;
  if ( delay ) {
    await delay.update({ "flags.saga-edition.held": { amount, kind: "damage", opts: { ignoreDR, ignoreShield, kind, types, when, maim, from, noThreshold, source }, ownTurn: game.combat?.combatant?.actor?.uuid === actor.uuid } });
    return foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }),
      content: `<p>${foundry.utils.escapeHTML(game.i18n.format("SAGA.Damage.delayed", { name: actor.name, amount, effect: delay.name }))}</p>` });
  }
  // How the creature stood before this: what undoing the damage puts back.
  // (Its defenses too: a check made in answer to this damage is set against what they were.)
  const before = standing(actor);
  // The threshold the hit is measured against: what it was before the hit changed anything.
  // Something on the creature halves the next damage it takes, or brings it to nothing: used up by this damage.
  // (One that answers a particular attack is for that attack's damage alone.)
  const card = message ? game.messages.get(message)?.flags?.["saga-edition"] : null, power = card?.power ?? null;
  const wards = (amount > 0) ? actor.effects.filter(e => wardCounts(e.flags?.["saga-edition"], { from, message, isAttack: (card?.roll?.verdict?.kind === "attack") || !!power })) : [];
  // (Autofire that is turned aside still comes through, and a Force power that is turned aside as it is: half of it on a hit, none on a miss.)
  const through = comesThrough({ when, areaHit, inArea, power });
  const warded = !wards.length ? "" : wards.some(e => e.flags["saga-edition"].nextDamage === "none") || (wards.some(e => e.flags["saga-edition"].nextDamage === "autofire") && !through) ? "none" : "half";
  let toSuit = null;
  if ( warded ) {
    // (Turned away by a suit that takes the hit in its wearer's place, by a part of it: the suit takes it. parts.mjs)
    if ( warded === "none" ) toSuit = await (await import("./parts.mjs")).hitToItem(actor, wards.find(e => e.flags["saga-edition"].nextDamage === "none"), amount, { lightsaber: !!ignoreDR, lessDR, kind, types });
    if ( toSuit ) before.suit = toSuit.was;
    amount = (warded === "none") ? 0 : Math.floor(amount / 2);
    await actor.deleteEmbeddedDocuments("ActiveEffect", wards.map(e => e.id));
    // (Stopped outright: whoever dealt it may have something that answers that.)
    if ( (warded === "none") && from ) Hooks.callAll("saga.negated", actor, { from, message });
  }
  // (Less whatever of it the attack ignores.)
  // (An archaic craft has half its threshold against a modern one's weapons.)
  const { hasRule } = await import("./templates.mjs"), shooter = from ? fromUuidSync(from) : null;
  const oldAgainstNew = (actor.type === "vehicle") && hasRule(actor, "archaic") && (shooter?.type === "vehicle") && !hasRule(shooter, "archaic");
  // (And what it has against this kind of damage alone: stun, ion, fire.)
  const againstKind = rollModifiers(s.modifiers?.reminders ?? [], ["threshold"], "", { kinds: [kind, ...types].filter(Boolean) }).bonus;
  const thresholdWas = Math.max(0, Math.floor((s.threshold.total + againstKind + stepsSince(power?.ctx?.stoodAt?.[actor.token?.id ?? actor.id], s.condition ?? 0, CONFIG.SAGA.conditionTrack) - lessThreshold + (again?.threshold ?? 0)) / ((oldAgainstNew ? 2 : 1) * (halfThreshold ? 2 : 1))));
  // An energy shield that is up stops energy damage before anything else; other damage goes straight through it.
  let shielded = null, failedShield = false;
  // A shield stops all damage, or only the types it is set for.
  if ( !ignoreShield && s.shield && (!(s.shield.against ?? []).length || s.shield.against.some(type => types.includes(type))) ) {
    // (A vehicle's may be angled toward one attacker; a creature's is halved by an enemy craft's shield breaker. Either way what
    // a hit wears off comes off the shield's own rating.)
    const facing = (!s.shield.angled && (actor.type !== "vehicle") && under(actor, "halfShield")) ? Math.floor(s.shield.rating / 2) : angledShield(s.shield.rating, s.shield.angled, attackers);
    // (What the attack ignores of it is not stopped by it, and not worn off it either.)
    const pierced = Math.min(facing, lessShield);
    shielded = applyShield(amount, facing - pierced, shieldWear || 5);
    shielded.rating += pierced;
    // A living craft's shield is not worn down by one hit, only by autofire. An archaic one, overcome by a modern craft, may fail outright.
    if ( hasRule(actor, "livingShield") && !(when ?? []).includes("autofire") ) shielded.rating = facing;
    if ( oldAgainstNew && (shielded.rating < facing) && ((await new foundry.dice.Roll("1d2").evaluate()).total === 1) ) { shielded.rating = 0; failedShield = true; }
    amount = shielded.amount;
    if ( facing !== s.shield.rating ) shielded.rating = Math.max(0, s.shield.rating - (facing - shielded.rating));
    if ( s.shield.item ) await actor.items.get(s.shield.item)?.update({ "system.shieldCurrent": Math.max(0, Math.min(s.shield.own ?? Infinity, (s.shield.own ?? s.shield.rating) - (s.shield.rating - shielded.rating))) });
    else if ( s.shield.effects ) {
      // One given by effects: what it lost comes off them in turn. Worn down to nothing, whatever made it ends.
      let lost = s.shield.rating - shielded.rating;
      const held = s.shield.effects.map(id => actor.effects.get(id)).filter(Boolean);
      for ( const e of held ) {
        const now = e.flags["saga-edition"].shieldNow, take = Math.min(now, lost);
        lost -= take;
        if ( take ) await e.update({ "flags.saga-edition.shieldNow": now - take });
      }
      if ( shielded.rating <= 0 ) {
        const origins = new Set(held.map(e => e.origin));
        const keeping = actor.effects.filter(e => e.flags?.["saga-edition"]?.maintains && origins.has(e.origin));
        // (Ending what keeps the power going takes everything it gave with it; with nothing keeping it, the shield alone goes.)
        for ( const marker of keeping ) await marker.delete({ sagaEnd: true });
        const left = keeping.length ? [] : held.map(e => e.id).filter(id => actor.effects.has(id));
        if ( left.length ) await actor.deleteEmbeddedDocuments("ActiveEffect", left);
      }
    }
  }
  // (Made to break shields, it does half to whatever is behind one.)
  if ( halfPastShield ) amount = Math.floor(amount / 2);
  // An attack that ignores damage reduction it does more damage than.
  if ( drBeaten && !ignoreDR && s.reductions && (amount > Math.max(0, applicableDR(s.reductions, types, when, typed) - lessDR)) ) ignoreDR = true;
  // An attack that ignores damage reduction still meets whatever of it holds against such attacks.
  const firm = ignoreDR ? applicableDR((s.reductions ?? []).filter(x => x.firm || (x.value < 0)), types, when) : 0;
  if ( firm ) ignoreDR = false;
  const r = resolveDamage({
    overwhelms, kind, droid: !!(s.noConstitution || s.hasDroidSystems), immune: !!(s.noConstitution || s.hasDroidSystems) || !!immuneTo(s.immune, ["stun"]), cyber: !!(s.ionVulnerable ?? s.cybernetic),
    amount, ignoreDR, dr: Math.max(0, (firm ? firm : s.reductions ? applicableDR(s.reductions, types, when, typed) : (s.dr ?? 0)) - lessDR), temp: s.hp.temp ?? 0, hp: s.hp.value, threshold: noThreshold ? Infinity : thresholdWas,
    condition: s.condition, bottom: CONFIG.SAGA.conditionTrack.length - 1, afterHalf, notHalved, killTimes: s.modifiers?.totals?.["threshold.killTimes"] || 1,
    // Half of anything but an area attack is lost on a battalion; a natural 20 is not.
    massed: isUnit(actor) && !inArea && !whole
  });
  // A simple droid may have only its condition to lose: a step for a hit, five for one that meets its threshold.
  const plain = !!(s.protocol?.on && (s.protocol.damage === "track") && (r.outcome !== "immune"));
  if ( plain ) {
    const full = Math.max(0, amount - r.reduced);
    Object.assign(r, trackDamage({ full, threshold: noThreshold ? Infinity : thresholdWas, condition: s.condition, bottom: CONFIG.SAGA.conditionTrack.length - 1 }), { taken: full, fromTemp: 0, hp: s.hp.value, temp: s.hp.temp ?? 0 });
  }
  // Its hit points falling below an attrition number wear it down for good.
  const worn = isUnit(actor) ? wornBy({ hp: r.hp, max: s.hp.max, lost: s.unit.lost, condition: r.condition, bottom: CONFIG.SAGA.conditionTrack.length - 1 }) : null;
  if ( worn ) { r.condition = worn.condition; r.steps = worn.condition - s.condition; }
  // A coup de grace: a creature it brings to 0 hit points, or one that was unconscious or disabled, dies.
  if ( (when ?? []).includes("coupDeGrace") && (r.taken > 0) && ((r.hp === 0) || s.helpless || actor.statuses?.has("unconscious")) && (actor.type !== "vehicle") ) Object.assign(r, { coup: true, outcome: "dead", condition: CONFIG.SAGA.conditionTrack.length - 1, steps: CONFIG.SAGA.conditionTrack.length - 1 - s.condition });
  // Answered so: one step of it at most; or the bottom of the track is not reached by it.
  if ( again?.oneStep && (r.steps > 1) && !r.outcome ) { r.condition = s.condition + 1; r.steps = 1; }
  if ( again?.notBottom && (r.condition === CONFIG.SAGA.conditionTrack.length - 1) && (r.hp > 0) ) { r.condition = Math.max(s.condition, r.condition - 1); r.steps = r.condition - s.condition; r.outcome = ""; }
  // Something keeps it on its feet: it is left with so many hit points and no worse off.
  if ( again?.leavesAt && ["down", "stunned", "disabled", "dead"].includes(r.outcome) ) Object.assign(r, { outcome: "", hp: Math.min(s.hp.value, again.leavesAt), condition: s.condition, steps: 0 });
  // An implant in an untrained brain: whatever moves the creature down the track moves it one step more.
  if ( s.implantStep && (r.steps > 0) && (r.condition < CONFIG.SAGA.conditionTrack.length - 1) ) { r.condition += 1; r.steps += 1; r.implant = true; }
  // A hit that met the threshold and moves its target further (a gunner's talent, an enemy craft's tactic).
  const further = ((r.overThreshold && (r.steps > 0)) ? (extraStep + (under(actor, "extraStep") ? 1 : 0)) : 0);
  if ( further ) { const to = Math.min(CONFIG.SAGA.conditionTrack.length - 1, r.condition + further); r.steps += to - r.condition; r.furtherBy = to - r.condition; r.condition = to; }
  // Answered so: what it brought down counts as brought to 0 hit points by stun damage, whatever dealt it. The blow stands as it
  // was dealt; the creature is knocked out and stable, not dying or dead. (Not one that stun damage does nothing to.)
  const takenAlive = stunsInstead(again, r.outcome, { vehicle: actor.type === "vehicle", immune: !!(s.noConstitution || s.hasDroidSystems) || !!immuneTo(s.immune, ["stun"]) });
  if ( takenAlive ) r.outcome = "stunned";
  // Inside an area where nothing is merely disabled.
  if ( (r.outcome === "down") && (actor.type === "vehicle") && under(actor, "destroysAtZero") ) r.outcome = "dead";
  // One that regenerates does not die of damage: it lies inert (see creatures.mjs).
  if ( (r.outcome === "dead") && s.rules?.has?.("regenerates") && !(when ?? []).includes("coupDeGrace") ) r.outcome = "down";
  // A blow that would kill an apprentice knocks it out. (Down already, it dies like anyone else.)
  const spared = (r.outcome === "dead") && !!masterOf(actor) && (s.hp.value > 0) && !(when ?? []).includes("coupDeGrace");
  if ( spared ) r.outcome = "down";
  // Optional rule: an attack meant to maim does not kill. What would have, leaves the target crippled and alive.
  const maimed = maim && (r.outcome === "dead");
  if ( maimed ) r.outcome = "down";
  // (Something of its own makes a step that damage over its threshold brought persistent: a droid's faulty wiring.)
  const lasts = (r.overThreshold && (r.steps > 0) && (r.outcome !== "dead") && s.rules?.has?.("persistentOverThreshold")) ? { "system.conditionPersistent": true,
    "system.persistentFrom": [...new Set([...(s.persistentFrom ?? []), ...[...actor.items].filter(i => [...(i.system.rules ?? [])].includes("persistentOverThreshold")).map(i => i.name)])] } : {};
  await actor.update({ "system.hp.value": r.hp, "system.hp.temp": r.temp, "system.condition": r.condition, ...lasts, ...(worn ? { "system.unit.lost": worn.lost, ...(r.steps ? { "system.conditionPersistent": true } : {}) } : {}) }, { sagaDamage: true });
  const t = (key, data) => game.i18n.format(`SAGA.Damage.${key}`, data);
  const lines = [t(r.outcome === "immune" ? "immune" : (kind ? `taken${kind === "stun" ? "Stun" : "Ion"}` : "taken"), { name: actor.name, taken: r.taken })];
  if ( shielded?.absorbed ) lines.unshift(t("shield", { absorbed: shielded.absorbed, rating: shielded.rating }));
  if ( eased ) lines.push(t("halvedFor", { source: eased.source }));
  if ( again?.why ) lines.push(t("again", { why: again.why }));
  if ( spared ) lines.push(game.i18n.format("SAGA.Apprentice.spared", { name: actor.name }));
  if ( warded ) lines.push(t((warded === "none") ? "wardedNone" : "wardedHalf", { effect: (e => e.flags["saga-edition"].of || e.name)(wards.find(e => e.flags["saga-edition"].nextDamage === warded) ?? wards[0]) }));
  if ( toSuit ) lines.push(toSuit.line);
  if ( ignoreDR && (s.dr > 0) ) lines.push(t("ignoredDR", { dr: s.dr }));
  else if ( r.reduced ) lines.push(t("reduced", { reduced: r.reduced }));
  if ( r.fromTemp ) lines.push(t("fromTemp", { fromTemp: r.fromTemp }));
  if ( isUnit(actor) && !inArea && (r.taken > 0) ) lines.push(game.i18n.localize(whole ? "SAGA.Unit.notHalved" : "SAGA.Unit.halved"));
  if ( worn?.more && (r.hp > 0) ) lines.push(game.i18n.format("SAGA.Unit.wears", { n: worn.more }));
  if ( worn && !r.outcome && r.overThreshold ) lines.push(t("threshold", { threshold: thresholdWas }));
  if ( plain ) { lines.length = 0; if ( shielded?.absorbed ) lines.push(t("shield", { absorbed: shielded.absorbed, rating: shielded.rating })); if ( r.reduced ) lines.push(t("reduced", { reduced: r.reduced }));
    lines.push(game.i18n.format(`SAGA.Protocol.hit.${!r.taken ? "nothing" : r.outcome ? (r.overThreshold ? "wrecked" : "worn") : "step"}`, { name: actor.name, threshold: thresholdWas })); }
  else if ( (r.outcome === "immune") || worn ) { /* nothing more to say */ }
  else if ( r.outcome ) lines.push(t(((r.outcome === "dead") && r.coup) ? "coup" : (["dead", "down"].includes(r.outcome) && (s.hasDroidSystems || (actor.type === "vehicle"))) ? `${r.outcome}Machine` : r.outcome, { threshold: thresholdWas }));
  else if ( kind && r.steps ) lines.push(t("thresholdTwo", { threshold: thresholdWas }));
  else if ( r.steps ) lines.push(t("threshold", { threshold: thresholdWas }));
  // Down: unconscious (or disabled) and prone, from now. Dead: marked so, and out of the fight.
  const down = ["down", "stunned", "disabled"].includes(r.outcome);
  // A vehicle is not knocked out or killed: it is disabled or destroyed, and those aboard may be hurt with it.
  if ( worn && (r.hp <= 0) && !s.unit.disbanded ) await unitDown(actor, r);
  else if ( worn ) { /* a battalion is not knocked out: it breaks up */ }
  else if ( (actor.type === "vehicle") && (down || (r.outcome === "dead")) ) Hooks.callAll("saga.vehicleDown", actor, { ...r, threshold: thresholdWas });
  else if ( down || (r.outcome === "dead") ) {
    await actor.update({ "system.downAt": game.time.worldTime, "system.wakeTries": 0, "system.downBy": ((kind === "stun") || takenAlive) ? "stun" : "" });
    if ( !actor.statuses.has("prone") ) await actor.toggleStatusEffect("prone", { active: true });
    const status = down ? "unconscious" : "dead";
    if ( !actor.statuses.has(status) ) await actor.toggleStatusEffect(status, { active: true, overlay: !down });
  }
  // Hurt while keeping a power going: a check to hold on to it, where the power says so.
  const holds = (r.taken > 0) ? actor.effects.filter(e => e.flags?.["saga-edition"]?.maintains && e.flags["saga-edition"].hurtCheck)
    .map(e => ({ actor: actor.uuid, effect: e.id, power: e.flags["saga-edition"].power, dc: 15 + r.taken })) : [];
  for ( const h of holds ) lines.push(game.i18n.format("SAGA.ForcePower.hurtCheck", h));
  if ( r.furtherBy ) lines.push(game.i18n.format("SAGA.Damage.further", { steps: r.furtherBy }));
  // A hit on the shield generators, after its damage.
  if ( drainsShield && s.shield?.item ) {
    const gen = actor.items.get(s.shield.item), now = Math.max(0, (gen?.system.shieldCurrent ?? 0) - drainsShield);
    if ( gen ) { await gen.update({ "system.shieldCurrent": now }); lines.push(game.i18n.format("SAGA.Damage.drained", { amount: drainsShield, rating: now })); }
  }
  if ( r.implant ) lines.push(game.i18n.localize("SAGA.Implant.extraStep"));
  if ( maimed ) { lines.push(game.i18n.format("SAGA.Damage.maimed", { name: actor.name })); await (await import("./templates.mjs")).maim(actor); }
  // Optional rule: a droid brought to 0 hit points may come back from repair with a quirk.
  if ( SAGA.options?.droidQuirks && s.hasDroidSystems && down ) {
    const quirk = await new foundry.dice.Roll("1d20 + @bonus", { bonus: SAGA.droidQuirkAttack }).evaluate();
    const fort = s.defenses.fortitude.total;
    lines.push(game.i18n.format(quirk.total > fort ? "SAGA.Droid.quirkGained" : "SAGA.Droid.quirkAvoided", { name: actor.name, total: quirk.total, fortitude: fort }));
    if ( quirk.total > fort ) await actor.setFlag("saga-edition", "quirkDue", true);
  }
  // Optional rule: a droid brought to 0 hit points may lose a limb instead and keep going on 1 hit point.
  const sacrifice = SAGA.options?.sacrificialAppendage && !plain && s.hasDroidSystems && (down || (r.outcome === "dead"))
    && (actor.itemTypes.droidSystem ?? []).some(item => item.system.appendage);
  // Killed, with a Force Point to spend: death can be avoided at once, even if one was spent earlier in the round.
  // (A follower is saved by a Force Point of its leader's.)
  const saver = leaderOf(actor) ?? actor;
  const avoid = (r.outcome === "dead") && ((saver.system.forcePoints?.value ?? 0) > 0);
  // Killed, Force-sensitive and with a destiny: dying in fulfilling it may make a Force spirit of them (the GM's call).
  const spirit = (r.outcome === "dead") && (actor.type !== "vehicle") && !!s.rules?.has?.("forceSensitivity") && (actor.itemTypes?.destiny ?? []).length > 0;
  // Anything of the creature's that matters when it is hit: evasion, reactions, immunities.
  const notes = rollModifiers(s.modifiers?.reminders ?? [], ["damageTaken"], "", { when: r.overThreshold ? ["overThreshold"] : [] }).notes;
  const escape = foundry.utils.escapeHTML;
  const note = await foundry.documents.ChatMessage.implementation.create({
    speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }),
    flags: { "saga-edition": { undo: before, after: standing(actor), dealt, came: { outcome: r.outcome ?? "", over: !!r.overThreshold }, ...(shielded?.absorbed ? { absorbed: actor.uuid } : {}), ...lostTo(before, r.hp), fight: fight?.id ?? "", round: inRound, ...(holds.length ? { holdOn: holds } : {}), ...(avoid ? { avoidDeath: { actor: actor.uuid } } : {}), ...(spirit ? { forceSpirit: actor.uuid } : {}), ...(sacrifice ? { sacrifice: { actor: actor.uuid, condition: s.condition } } : {}) } },
    content: `<div class="saga-damage-result">${lines.map(line => `<p>${escape(line)}</p>`).join("")}
      ${sacrifice ? `<div class="saga-card-buttons"><button type="button" data-saga-sacrifice="1"><i class="fa-solid fa-hand" inert></i> ${game.i18n.localize("SAGA.Droid.sacrifice")}</button></div>` : ""}
      ${holds.length ? `<div class="saga-card-buttons">${holds.map((h, i) => `<button type="button" data-saga-hold-on="${i}"><i class="fa-solid fa-dice-d20" inert></i> ${escape(game.i18n.format("SAGA.ForcePower.holdOn", h))}</button>`).join("")}</div>` : ""}
      ${avoid ? `<div class="saga-card-buttons"><button type="button" data-saga-avoid-death="1"><i class="fa-solid fa-star" inert></i> ${escape((saver === actor) ? game.i18n.localize("SAGA.Recovery.avoidDeath") : game.i18n.format("SAGA.Follower.saveWithForce", { leader: saver.name }))}</button></div>` : ""}
      ${notes.length ? `<ul class="saga-roll-notes">${notes.map(n => `<li>${escape(n)}</li>`).join("")}</ul>` : ""}</div>`
  });
  // A vehicle that was hurt: its crew, and whoever hurt it, may have something to say to that.
  if ( (actor.type === "vehicle") && (r.taken > 0) ) Hooks.callAll("saga.vehicleHurt", actor, { ...r, threshold: thresholdWas, note, source, kind, types, ignoreDR, shieldLeft: shielded?.rating ?? 0 });
  // What lasted only until its owner was next hurt has met that damage, and is over: those it was are told with it.
  const met = (r.taken > 0) || (amount > 0) ? actor.effects.filter(e => e.flags?.["saga-edition"]?.endsWhenHurt) : [];
  if ( met.length ) { r.met = [...new Set(met.flatMap(e => [e.name, e.flags["saga-edition"].of, e.flags["saga-edition"].from]).filter(Boolean))]; if ( actor.isOwner ) await actor.deleteEmbeddedDocuments("ActiveEffect", met.map(e => e.id)); }
  // What this sets off, for whoever dealt it and whoever took it.
  if ( r.outcome !== "immune" ) Hooks.callAll("saga.damaged", actor, r, { from, message, note: note?.id ?? "", again: !!again, types, kind });
  return note;
}

/**
 * Undo damage that was applied, from the note that says it was: what it did is taken off the creature, and what came after it stays.
 * Offered in the note's right-click menu to whoever may edit the creature. With other damage dealt since, that is dealt again as it was (takeBackDamage).
 */
export async function undoDamage(message, { quiet = false } = {}) {
  const f = message?.flags?.["saga-edition"], was = f?.undo;
  const actor = was ? fromUuidSync(was.actor) : null;
  if ( !was || f.undone ) return;
  if ( !actor?.isOwner ) return ui.notifications.warn("SAGA.Damage.nobody", { localize: true });
  if ( !quiet && f.dealt && (standingDamage(actor).at(-1)?.id !== message.id) ) {
    await takeBackDamage([message]);
    return ui.notifications.info(game.i18n.format("SAGA.Damage.undone", { name: actor.name }));
  }
  const back = backFrom(was, f.after ?? null, standing(actor), { max: actor.system.hp.max, bottom: CONFIG.SAGA.conditionTrack.length - 1 });
  await actor.update({ "system.hp.value": back.hp, "system.hp.temp": back.temp, "system.condition": back.condition,
    ...(((was.persistent !== undefined) && (back.persistent !== null)) ? { "system.conditionPersistent": was.persistent, "system.persistentFrom": was.persistentFrom ?? [] } : {}),
    ...(was.unit ? { "system.unit.lost": back.lost, "system.unit.disbanded": was.unit.disbanded, "system.conditionPersistent": was.unit.persistent } : {}) }, { sagaQuiet: true, sagaUndo: true });
  if ( was.unit && !was.unit.disbanded ) await game.combat?.combatants.find(c => (c.actor === actor) && c.defeated && c.isOwner)?.update({ defeated: false });
  // (Another client may take the same mark off as the track moves: whoever is second finds it gone, and that is all right.)
  for ( const [ids, active] of [[back.off, false], [back.on, true]] ) for ( const id of ids ) {
    if ( actor.statuses.has(id) !== active ) try { await actor.toggleStatusEffect(id, { active }); } catch (err) { if ( actor.statuses.has(id) !== active ) throw err; }
  }
  if ( was.shield?.item ) await actor.items.get(was.shield.item)?.update({ "system.shieldCurrent": back.shield });
  for ( const [id, now] of (was.shield?.effects ?? []) ) await actor.effects.get(id)?.update({ "flags.saga-edition.shieldNow": now });
  if ( was.suit ) await (await import("./parts.mjs")).suitBack(actor, was.suit);
  if ( message.canUserModify(game.user, "update") ) await message.update({ "flags.saga-edition.undone": true });
  // (The card it was dealt from no longer counts this creature among those who have had it.)
  const card = quiet ? null : game.messages.get(message.flags["saga-edition"].dealt?.opts?.message ?? ""), had = card?.flags?.["saga-edition"]?.damage?.taken ?? [];
  const still = had.filter(key => { const [scene, token] = String(key).split("."); return game.scenes.get(scene)?.tokens.get(token)?.actor?.uuid !== actor.uuid; });
  if ( (still.length < had.length) && card.canUserModify(game.user, "update") ) await card.update({ "flags.saga-edition.damage.taken": still });
  if ( !quiet ) ui.notifications.info(game.i18n.format("SAGA.Damage.undone", { name: actor.name }));
}

/**
 * How much a second wind heals: a quarter of maximum hit points, or the Constitution score if that is more.
 */
export function secondWindHealing({ hpMax, conScore }) {
  return Math.max(Math.floor(hpMax / 4), conScore ?? 0);
}

/** Catch a second wind: only at half hit points or less, and only while uses remain. */
/**
 * @param {string[]} [notes]   Lines for its card
 * @param {object} [gift]      Given by somebody: { free: at no action, more: hit points besides }
 */
export async function catchSecondWind(actor, notes = [], { free = false, more = 0 } = {}) {
  const s = actor.system;
  if ( s.secondWind.spent && !s.rules?.has("secondWindRepeat") ) return ui.notifications.warn("SAGA.SecondWind.thisEncounter", { localize: true });
  if ( (s.hp.value > Math.floor(s.hp.max / 2)) && !s.rules?.has("secondWindAnytime") ) return ui.notifications.warn("SAGA.SecondWind.tooHealthy", { localize: true });
  // None left today. Optional rule: another may be had by moving one persistent step down the condition track.
  let exhausted = false;
  if ( s.secondWind.used >= s.secondWind.max ) {
    const bottom = SAGA.conditionTrack.length - 1;
    if ( !SAGA.options?.edgeOfExhaustion || (s.condition >= bottom - 1) ) return ui.notifications.warn("SAGA.SecondWind.none", { localize: true });
    exhausted = !!(await foundry.applications.api.DialogV2.confirm({ window: { title: "SAGA.SecondWind.label" },
      content: `<p>${game.i18n.localize("SAGA.SecondWind.exhaustAsk")}</p>`, rejectClose: false }));
    if ( !exhausted ) return;
  }
  // Other ways its creature has of catching one: half the hit points or none of them, for something else.
  const { useEffect, usesOf } = await import("./effects.mjs");
  const ways = [...actor.items].flatMap(item => (item.system.effects ?? []).map((def, index) => ({ item, index, def })))
    .filter(w => w.def.windShare && !((usesOf(actor, w.item, w.index)?.left ?? 1) <= 0) && !(w.item.system.limit && w.item.system.used));
  let way = null;
  if ( ways.length ) {
    const usual = game.i18n.localize("SAGA.SecondWind.label"), picked = await foundry.applications.api.DialogV2.wait({ window: { title: usual }, classes: ["saga", "saga-roll-window"], rejectClose: false, content: "",
      buttons: [{ action: "usual", label: usual, default: true }, ...ways.map((w, i) => ({ action: `way${i}`, label: w.def.label ? `${w.item.name}: ${w.def.label}` : w.item.name }))] });
    if ( !picked ) return;
    way = ways[Number(picked.slice(3))] ?? null;
  }
  // Catching a second wind is a swift action.
  const cost = actionFor(s.modifiers?.reminders, "secondWind", "swift");
  // (Lying unconscious, some catch one all the same: at no action, and it brings them up the track.)
  const lying = actor.statuses?.has("unconscious") && s.rules?.has("secondWindUnconscious");
  if ( !lying && !free && !(await takeAction(actor, cost.kind, { times: cost.times, what: game.i18n.localize("SAGA.SecondWind.label") })) ) return;
  setTimeout(() => import("./triggers.mjs").then(T => T.fire(actor, "secondWind").then(() => T.friendsHear(actor, "allySecondWind"))), 400);
  const zoned = (await import("./zone.mjs")).secondWindIn(actor);
  notes = [...notes, ...zoned.notes];
  const whole = zoned.n + secondWindHealing({ hpMax: s.hp.max, conScore: s.noConstitution ? 0 : s.abilities.con.value }) + Math.max(0, more);
  const heal = !way ? whole : (way.def.windShare === "half") ? Math.floor(whole / 2) : 0;
  const hp = Math.min(s.hp.max, s.hp.value + heal);
  await actor.update(exhausted
    ? { "system.hp.value": hp, "system.secondWind.spent": true, "system.condition": Math.min(SAGA.conditionTrack.length - 1, s.condition + 1 + (s.implantStep ? 1 : 0)), "system.conditionPersistent": true, "system.persistentFrom": [...new Set([...(s.persistentFrom ?? []), game.i18n.localize("SAGA.SecondWind.label")])] }
    : { "system.hp.value": hp, "system.secondWind.used": s.secondWind.used + 1, "system.secondWind.spent": true, ...(lying ? { "system.condition": Math.max(0, s.condition - 3) } : {}) });
  if ( way ) await useEffect(actor, way.item, way.index, { trigger: true });
  const escape = foundry.utils.escapeHTML;
  return foundry.documents.ChatMessage.implementation.create({
    speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }),
    content: `<div class="saga-damage-result"><p>${escape(game.i18n.format("SAGA.SecondWind.caught", { name: actor.name, heal: hp - s.hp.value }))}</p>
      ${notes.length ? `<ul class="saga-roll-notes">${notes.map(n => `<li>${escape(n)}</li>`).join("")}</ul>` : ""}</div>`
  });
}

/** The notes of damage that still stands on a creature, oldest first. */
export const standingDamage = actor => game.messages.contents.filter(m => { const f = m.flags?.["saga-edition"]; return (f?.undo?.actor === actor.uuid) && f.dealt && !f.undone; });

const dealAgain = (actor, m) => { const d = m.flags["saga-edition"].dealt; return applyDamageTo(actor, d.amount, { ...d.opts, again: d.again ?? {} }); };
/**
 * Damage is taken off a creature, the last first, and dealt again in its order by `deal`. What its hit points did since the last of it (a healing) is
 * put back at the very end, where it belongs: given back before, it would be lost on whoever stands at full in between.
 */
async function replay(actor, notes, deal) {
  const last = notes.at(-1)?.flags["saga-edition"], since = last?.after ? actor.system.hp.value - last.after.hp : 0;
  if ( since ) await actor.update({ "system.hp.value": last.after.hp }, { sagaQuiet: true, sagaUndo: true });
  for ( const m of notes.toReversed() ) await undoDamage(m, { quiet: true });
  let first = null;
  for ( const m of notes ) { const made = await deal(m); first ??= made; }
  if ( since ) await actor.update({ "system.hp.value": Math.max(0, Math.min(actor.system.hp.max, actor.system.hp.value + since)) }, { sagaQuiet: true, sagaUndo: true });
  return first;
}

/**
 * Damage that was dealt is taken back for good (the attack missed after all, or somebody else takes it), whatever happened since: what
 * was dealt after it is dealt again as it was, and hit points given back since are kept.
 * @param {ChatMessage[]} notes   The notes that say it was dealt, all of one creature
 */
export async function takeBackDamage(notes) {
  const actor = notes.length ? fromUuidSync(notes[0].flags["saga-edition"].undo.actor) : null, all = actor ? standingDamage(actor) : [];
  const from = all.findIndex(m => notes.some(n => n.id === m.id)), since = (from < 0) ? [] : all.slice(from);
  if ( !since.length ) return;
  await replay(actor, since, async m => notes.some(n => n.id === m.id) ? null : dealAgain(actor, m));
}

/**
 * Damage that was dealt is taken back and dealt again, changed by whatever answered it.
 * @param {string} id        The note that says it was dealt
 * @param {object} change    { times, less, more, stun, noSteps, oneStep, notBottom, threshold, leavesAt, why, taker, share }
 *                           taker: the uuid of one who takes some of it in the other's place, share: how much
 */
export async function reworkDamage(id, change) {
  const note = game.messages.get(id), f = note?.flags?.["saga-edition"], actor = f?.undo ? fromUuidSync(f.undo.actor) : null;
  if ( !actor || !f.dealt || f.undone ) return null;
  const { amount, opts } = f.dealt, taker = change.taker ? fromUuidSync(change.taker) : null, share = taker ? Math.min(amount, Math.max(0, change.share ?? amount)) : 0;
  // (What was dealt to it since comes off first and is dealt again after, as it was.)
  const all = standingDamage(actor), later = all.slice(all.findIndex(m => m.id === note.id) + 1);
  const made = await replay(actor, [note, ...later], m => (m === note) ? applyDamageTo(actor, amount, { ...opts, again: { ...change, less: (change.less ?? 0) + share } }) : dealAgain(actor, m));
  // The step it costs whoever cut it so.
  if ( (change.steps > 0) && !actor.system.helpless ) await actor.update({ "system.condition": Math.min(CONFIG.SAGA.conditionTrack.length - 1, (actor.system.condition ?? 0) + change.steps) });
  if ( taker && share ) {
    const more = (taker.system.modifiers?.totals?.["taken.forAlly"] ?? 0);
    await applyDamageTo(taker, share, { ...opts, again: { why: change.why, threshold: more } });
    await import("./triggers.mjs").then(T => T.fire(taker, "tookForAlly"));
  }
  return made;
}
