/**
 * What a weapon's or an armor's parts and templates do that is not a number on the item: a die that puts the blade out or leaves
 * the weapon not working, a barrel that overheats, a poison that bites better off this blade, a suit that takes a hit for its
 * wearer, a weapon repaired, powers that come back on a natural roll, a critical range made wider after the roll.
 *
 * Everything goes by the part's own fields (UpgradeData: fumble, fumbleUpTo, overheats, poisonAttack, takesHitsAs, tethered,
 * asLightsaber, firmsReduction) and by lines and effects of the part, never by its name. The pure parts come first.
 */
import { SAGA } from "./config.mjs";

const ID = "saga-edition";
const P = (key, data) => data ? game.i18n.format(`SAGA.Part.${key}`, data) : game.i18n.localize(`SAGA.Part.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const say = (actor, text, flags = {}) => foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), content: `<p>${esc(text)}</p>`, flags: { [ID]: flags } });

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** The parts of an item that count now: fitted to it, not switched off by a failed removal, and on where they are switched on and off. `all`: plain objects { id, name, system }. */
export const countingParts = (all, hostId) => (all ?? []).filter(u => hostId && (u.system?.fittedTo === hostId) && !u.system.off && (!u.system.activatable || u.system.active));

/** The part that makes this natural roll count as a natural 1 with its weapon (a prototype: 1 to 4), or null. A 1 is a 1 by itself. */
export const lowAsOne = (parts, natural) => (natural > 1) ? (parts.find(u => (u.system.fumbleUpTo ?? 0) >= natural) ?? null) : null;

/** What a natural 1 does to the weapon, by its parts: the part that puts the blade out, and the one that leaves it not working. */
export const fumbleOf = parts => ({ out: parts.find(u => u.system.fumble === "out") ?? null, disabled: parts.find(u => u.system.fumble === "disabled") ?? null });

/**
 * The round in which a creature's next turn falls: this round if its turn is still to come, the next otherwise.
 * @param {{round: number, turn: number, order: string[]}} fight   The order as ids of the actors
 */
export function nextTurnRound(fight, actorId) {
  const at = (fight?.order ?? []).indexOf(actorId);
  return (fight?.round ?? 0) + (((at >= 0) && (at > (fight.turn ?? 0))) ? 0 : 1);
}

/** For how many rounds more something waits that is over once its owner's turn of a round has passed ({ fight, round }): 0 out of that fight. */
export const roundsLeft = (mark, fight) => (mark?.fight && fight && (fight.id === mark.fight) && (fight.round <= mark.round)) ? (mark.round - fight.round + 1) : 0;

/** Shots that left a weapon in one turn of a round, counted: { key: that turn, n }. */
export const shotsCounted = (had, key, shots) => ({ key, n: (((had?.key === key) ? had.n : 0) ?? 0) + Math.max(0, shots) });

/** A formula of a part's line that reads the item it is fitted to ("@host.fortitude"): the figures filled in. */
export const hostNumbers = (formula, host) => String(formula ?? "").replace(/@host\.(\w+)/g, (all, key) => String(Number(host?.[key]) || 0));

/** A part's line that exists only on an item of certain sizes. */
export const fitsHostSize = (line, host) => { const only = [...(line?.hostSizes ?? [])]; return !only.length || only.includes(host?.size ?? ""); };

/** The figures a suit takes a hit with: a weapon's of its wearer's size, or its own as an object. */
export function hitFigures(how, armor, wearerSize) {
  const row = (how === "weapon") ? (SAGA.objects.weapon[wearerSize] ?? SAGA.objects.manufactured[wearerSize]) : null;
  return row ? { dr: row.dr, hp: row.hp, threshold: row.threshold, strength: row.strength, breakDc: row.breakDc }
    : { dr: armor?.objectDr ?? 0, hp: armor?.objectHp ?? 0, threshold: armor?.objectThreshold ?? 0, strength: armor?.objectStrength ?? 0, breakDc: armor?.objectBreak ?? 0 };
}

/** What of a creature's damage reaches a thing: stun does nothing to it, ion damage half (as objects.mjs has it for things on the map). */
export const harmsThing = (amount, kind = "", types = []) => ((kind === "stun") || types.includes("stun")) ? 0 : (kind === "ion") ? Math.floor(amount / 2) : amount;

/** The descriptors of the spent powers a natural roll gives back, by the Dark Side Score. `lines`: the creature's "power.regainOn" lines that count (value: the natural roll; onlyFor: the descriptors; when: hasDarkSide / noDarkSide). */
export function regainedBy(lines, natural, darkSide) {
  const now = (darkSide > 0) ? "hasDarkSide" : "noDarkSide";
  return [...new Set(lines.filter(r => (natural >= (r.value || 20)) && [...(r.when ?? [])].every(k => !["hasDarkSide", "noDarkSide"].includes(k) || (k === now))).flatMap(r => [...(r.onlyFor ?? [])]).map(t => String(t).toLowerCase()))];
}

/** Which of a creature's powers those are: spent, with one of the descriptors. */
export const powersOf = (powers, wanted) => powers.filter(p => p.spent && (p.descriptors ?? []).some(d => wanted.includes(String(d).toLowerCase())));

/* -------------------------------------------- */
/*  In the game                                 */
/* -------------------------------------------- */

/** The parts of a weapon or armor a creature carries that count now. */
export const partsOn = item => countingParts(item?.parent?.itemTypes?.upgrade ?? [], item?.id);

const fightView = (fight, actor) => fight ? { id: fight.id, round: fight.round ?? 0, turn: fight.turn ?? 0, order: fight.turns.map(c => c.actorId) } : null;
const fightWith = actor => [game.combat, ...(game.combats ?? [])].filter(Boolean).find(c => c.started && c.combatants.some(x => x.actorId === actor?.id)) ?? null;

/** A low die that counts as a natural 1 with this weapon: the line for the card, or "". */
export function countsAsOne(item, natural) {
  const part = lowAsOne(partsOn(item), natural);
  return part ? P("asOne", { source: part.name, natural }) : "";
}

/** A natural 1 was rolled on an attack with this weapon: what its parts make of that. Done once, by whoever rolled. */
export async function weaponFumbles(actor, item) {
  if ( !item?.parent || !item.isOwner ) return null;
  const { out, disabled } = fumbleOf(partsOn(item)), did = { out: false, broken: false };
  if ( out && item.system.lightsaber && item.system.lit ) {
    did.out = true;
    const fight = fightWith(actor), mark = fight ? { fight: fight.id, round: nextTurnRound(fightView(fight), actor.id) } : null;
    await item.update({ "system.lit": false, [`flags.${ID}.outTurn`]: mark, [`flags.${ID}.bladeLocked`]: false });
    await say(actor, game.i18n.format("SAGA.Blade.wentOut", { source: out.name, name: actor.name, weapon: item.name }));
  }
  if ( disabled && !item.system.broken ) {
    did.broken = true;
    await item.update({ "system.broken": true });
    const { logHistory } = await import("./history.mjs");
    await logHistory(item, P("logDisabled", { source: disabled.name }));
    await say(actor, P("disabled", { source: disabled.name, name: actor.name, weapon: item.name }));
  }
  return (did.out || did.broken) ? did : null;
}

/**
 * The natural 1 no longer stands (a reroll took its place): what it did to the weapon is undone. `did` is what weaponFumbles answered
 * for that roll (kept on its card): a blade it put out is lit again, a weapon it stopped works again.
 */
export async function weaponUnfumbles(actor, item, did) {
  if ( !item?.parent || !item.isOwner || !did ) return;
  if ( did.out && item.system.lightsaber && !item.system.lit ) {
    await item.update({ "system.lit": true, [`flags.${ID}.outTurn`]: null });
    await say(actor, game.i18n.format("SAGA.Blade.relit", { name: actor.name, weapon: item.name }));
  }
  if ( did.broken && item.system.broken ) {
    await item.update({ "system.broken": false });
    const { logHistory } = await import("./history.mjs");
    await logHistory(item, P("logMended"));
    await say(actor, P("mended", { name: actor.name, weapon: item.name }));
  }
}

/** For how many rounds more a blade put out by its own crystal stays out. */
export const bladeShut = item => roundsLeft(item?.flags?.[ID]?.outTurn, fightWith(item?.parent));

/** For how many rounds more a weapon that overheated cannot be fired. */
export const coolingFor = item => roundsLeft(item?.flags?.[ID]?.cooling, fightWith(item?.parent));

/** Shots left a weapon: with a part that overheats, more than one in a round and it cannot be fired until its wielder's next turn is over. */
export async function shotsLeft(item, shots) {
  const actor = item?.parent, part = partsOn(item).find(u => u.system.overheats > 0), fight = part ? fightWith(actor) : null;
  if ( !part || !fight || !item.isOwner || !(shots > 0) ) return;
  const had = item.getFlag(ID, "shots"), now = shotsCounted(had, `${fight.id}.${fight.round}.${fight.turn}`, shots);
  const hot = (now.n > 1) && !coolingFor(item);
  await item.update({ [`flags.${ID}.shots`]: now, ...(hot ? { [`flags.${ID}.cooling`]: { fight: fight.id, round: nextTurnRound(fightView(fight), actor.id) + part.system.overheats - 1 } } : {}) });
  if ( hot ) await say(actor, P("overheated", { source: part.name, weapon: item.name, n: part.system.overheats }));
}

/** Said of a weapon that cannot be fired yet. True: a player is refused (the GM is told, and may go on). */
export function tooHot(item) {
  const n = coolingFor(item);
  if ( !n ) return false;
  ui.notifications.warn(P("cooling", { weapon: item.name, n }));
  return !game.user.isGM;
}

/** A weapon or armor that is not working, with nothing half-done on it: an hour and the Repair check put it right. */
export async function repairBroken(actor, item, mechanics) {
  // (Damaged as an object, it is repaired as one: hit points back, its steps gone.)
  const { hurtOf, repairItem } = await import("./itemtargets.mjs"), h = hurtOf(item.flags);
  if ( h.destroyed || h.taken || h.steps ) return repairItem(actor, item);
  const { findUse } = await import("./skilluse.mjs"), use = findUse(SAGA.blade.repairUse, actor), dc = use?.system?.dc ?? use?.dc ?? 20, time = use?.system?.time ?? use?.time ?? "";
  const go = await foundry.applications.api.DialogV2.confirm({ window: { title: P("repairTitle", { item: item.name }), icon: "fa-solid fa-screwdriver-wrench" }, rejectClose: false, content: `<p>${esc(P("repairHint", { item: item.name, dc, time }))}</p>` });
  if ( !go ) return;
  const mended = await mechanics(actor, P("repairing", { item: item.name }), dc);
  if ( mended === null ) return;
  if ( !mended ) return say(actor, P("repairFailed", { name: actor.name, item: item.name }));
  await item.update({ "system.broken": false });
  const { logHistory } = await import("./history.mjs");
  await logHistory(item, P("logRepaired", { name: actor.name }));
  return say(actor, P("repaired", { name: actor.name, item: item.name }));
}

/** What a weapon's parts add to the attack of a poison on it: a melee weapon's alone. */
export const poisonMore = weapon => weapon?.system?.ranged ? 0 : partsOn(weapon).reduce((n, u) => n + (u.system.poisonAttack ?? 0), 0);

/** Whether a weapon hangs by a cord: whoever disarms its wielder cannot take it. */
export const tetheredBy = weapon => partsOn(weapon).find(u => u.system.tethered) ?? null;

/** Whether a weapon in hand counts as a lightsaber for Block and Deflect: a part says so, for one proficient with it. `known`: the wielder's proficiencies, lower case. */
export const bladeForBlock = (weapon, parts, known) => (!!weapon.system.asLightsaber || countingParts(parts, weapon.id).some(u => u.system.asLightsaber)) && !!known && [weapon.system.group, weapon.name].some(t => known.has(String(t ?? "").trim().toLowerCase()));

/** Whether what a part's effect answers was done with its own weapon (or, for armor, while it is worn). */
export function partAnswers(actor, part, ev) {
  const s = part.system, host = s.fittedTo ? actor.items.get(s.fittedTo) : null;
  if ( !host || s.off || (s.activatable && !s.active) ) return false;
  if ( host.type === "weapon" ) return !!ev.weapon && (ev.weapon === host.id);
  return (host.type === "armor") ? (!!host.system.equipped && !host.system.broken) : true;
}

/**
 * An effect that turned damage away was a suit's own ("the armor takes the hit"): the suit takes it, as an object that was hit does
 * (its hit points, and a step down its condition track for damage that reaches its threshold).
 * @returns {Promise<{line: string, was: object}|null>} the line for the card, and how the suit was before (undoing the damage puts it back)
 */
export async function hitToItem(actor, effect, amount, { lightsaber = false, lessDR = 0, kind = "", types = [] } = {}) {
  const part = effect?.origin ? fromUuidSync(effect.origin) : null, how = (part?.type === "upgrade") ? part.system.takesHitsAs : "";
  const armor = how ? actor.items.get(part.system.fittedTo) : null;
  if ( !armor || !(amount > 0) ) return null;
  const { figuresOf, hurtOf, hurtItem, suitPenalty } = await import("./itemtargets.mjs"), { hitStretch } = await import("./walls.mjs");
  const stats = figuresOf(armor), had = hurtOf(armor.flags), holds = partsOn(armor).some(u => u.system.holdsReduction);
  if ( !stats ) return null;
  const was = { item: armor.id, ...had, broken: !!armor.system.broken, active: !!armor.system.active };
  const now = hitStretch(stats, had, harmsThing(amount, kind, types), lightsaber && !holds, lessDR);
  await hurtItem(armor, now);
  if ( now.down ) { const { logHistory } = await import("./history.mjs"); was.logged = P(now.destroyed ? "logDestroyed" : "logBroken"); await logHistory(armor, was.logged); }
  const line = P(now.destroyed ? "armorDestroyed" : now.down ? "armorBroken" : "armorTook", { armor: armor.name, n: now.dealt, left: Math.max(0, stats.hp - now.taken), hp: stats.hp });
  return { line: (!now.down && (now.steps > had.steps)) ? `${line} ${P("armorStep", { penalty: suitPenalty(armor) })}` : line, was };
}

/** The suit as it was before it took that hit: the damage was undone. */
export async function suitBack(actor, was) {
  const armor = was ? actor.items.get(was.item) : null;
  if ( !armor ) return;
  // (With the line its history got of it.)
  const lines = (armor.system.history ?? []).map(e => ({ on: e.on, who: e.who, text: e.text })), at = was.logged ? lines.findLastIndex(e => e.text === was.logged) : -1;
  if ( at >= 0 ) { lines.splice(at, 1); await armor.update({ "system.history": lines }); }
  return armor.update({ [`flags.${ID}.object`]: { taken: was.taken, steps: was.steps, destroyed: was.destroyed }, "system.broken": was.broken, "system.active": was.active });
}

/**
 * A natural roll on a power's check that gives spent powers back (a crystal in the lightsaber in hand): which, and whose line.
 * (The target is "power.regainOn". "power.regain" is another thing, one more power back for a Force Point; a crystal fitted before the
 * two were told apart still carries that name with descriptors in Only for, and is read here too.)
 */
export function regainOn(actor, natural) {
  const lines = (actor.system.modifiers?.reminders ?? []).filter(r => ((r.target === "power.regainOn") || ((r.target === "power.regain") && r.onlyFor?.length)) && (r.value > 0) && (!r.item || (actor.items.get(actor.items.get(r.item)?.system?.fittedTo)?.system.carry ?? "held") === "held"));
  if ( !lines.length || (natural >= 20) ) return null;
  const wanted = regainedBy(lines, natural, actor.system.darkSide ?? 0), met = lines.find(r => natural >= r.value);
  return (met && wanted.length) ? { wanted, source: met.source } : null;
}

/** Give those back now. Returns how many. */
export async function regainSome(actor, wanted) {
  const back = powersOf((actor.itemTypes.forcePower ?? []).map(p => ({ id: p.id, spent: p.system.spent, descriptors: [...(p.system.descriptors ?? [])] })), wanted);
  if ( back.length ) await actor.updateEmbeddedDocuments("Item", back.map(p => ({ _id: p.id, "system.spent": false })));
  return back.length;
}

/** An attack just short of a critical hit is made one by a part of its weapon (declared once the die is seen): the card is a critical hit from now. */
export async function makeCrit(message, actor, item, index) {
  const r = message.flags?.[ID]?.roll, def = item?.system.effects?.[index];
  if ( !r || !def?.makesCrit || !message.canUserModify(game.user, "update") ) return;
  const { usesOf } = await import("./effects.mjs"), uses = usesOf(actor, item, index);
  if ( uses && (uses.left < 1) ) return ui.notifications.warn(P("spent", { name: item.name }));
  // (It widens the range, and no more: an attack that missed is no critical hit.)
  const hit = (r.verdict?.kind !== "attack") || ((r.natural !== 1) && (r.total >= r.verdict.defense));
  if ( !hit ) return ui.notifications.warn(P("missedAnyway", { name: item.name }));
  if ( uses ) await item.setFlag(ID, `uses.${uses.key}`, { n: uses.used + 1, per: def.usesPer || "encounter", at: "" });
  await message.update({ [`flags.${ID}.roll.card.crit`]: true, [`flags.${ID}.roll.critRange`]: r.natural, [`flags.${ID}.roll.card.banner`]: game.i18n.format("SAGA.Roll.criticalThreat", { natural: r.natural }),
    [`flags.${ID}.roll.damageKinds`]: [...new Set([...(r.damageKinds ?? []), "crit"])], [`flags.${ID}.roll.offers`]: (r.offers ?? []).filter(o => !((o.item === item.id) && (o.index === index))),
    [`flags.${ID}.roll.history`]: [...(r.history ?? []), { tag: "", line: P("madeCrit", { source: item.name, natural: r.natural }) }] });
}

/** A condition an effect keeps its carrier under while so far down the track (`stepStatus` from `stepStatusAt`): put on and taken off as the track moves. */
export async function syncStepStatus(actor) {
  if ( !actor?.isOwner || !("condition" in (actor.system ?? {})) ) return;
  const wanted = new Set(actor.effects.filter(e => e.active && e.flags?.[ID]?.stepStatus && ((actor.system.condition ?? 0) >= (e.flags[ID].stepStatusAt || 0))).map(e => e.flags[ID].stepStatus));
  const had = new Set(actor.getFlag(ID, "stepStatuses") ?? []);
  for ( const id of wanted ) if ( !actor.statuses?.has(id) ) await actor.toggleStatusEffect(id, { active: true });
  for ( const id of had ) if ( !wanted.has(id) && actor.statuses?.has(id) ) await actor.toggleStatusEffect(id, { active: false });
  if ( (wanted.size !== had.size) || [...wanted].some(id => !had.has(id)) ) await actor.setFlag(ID, "stepStatuses", [...wanted]);
}

/** Hooks of this file: the conditions of the track that effects ask for. Called once (from blades.mjs, at init). */
export function registerParts() {
  const mine = userId => userId === game.user.id;
  // (Persistent conditions taken off by any road: what lasted until the repair goes too.)
  Hooks.on("updateActor", (actor, changed, options, userId) => { if ( mine(userId) && (changed.system?.conditionPersistent === false) ) repairedNow(actor); });
  Hooks.on("updateActor", (actor, changed, options, userId) => { if ( mine(userId) && (changed.system?.condition !== undefined) && (actor.effects.some(e => e.flags?.[ID]?.stepStatus) || actor.flags?.[ID]?.stepStatuses?.length) ) syncStepStatus(actor); });
  Hooks.on("createActiveEffect", (effect, options, userId) => { if ( mine(userId) && effect.flags?.[ID]?.stepStatus && (effect.parent instanceof foundry.documents.Actor) ) syncStepStatus(effect.parent); });
  Hooks.on("deleteActiveEffect", (effect, options, userId) => { if ( mine(userId) && effect.flags?.[ID]?.stepStatus && (effect.parent instanceof foundry.documents.Actor) ) syncStepStatus(effect.parent); });
}

/** A creature or craft has been repaired, its persistent conditions removed: what a hazard left on it until then is over (`untilRepaired`). */
export async function repairedNow(actor) {
  const over = (actor?.effects ?? []).filter(e => e.flags?.[ID]?.untilRepaired).map(e => e.id);
  if ( over.length && actor.isOwner ) await actor.deleteEmbeddedDocuments("ActiveEffect", over);
  return over.length;
}
