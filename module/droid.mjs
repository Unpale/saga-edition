/**
 * Droids.
 *
 *   - A droid has no Constitution. Its ability modifiers come from its degree and its size, or from its
 *     chassis when it was built from one (a chassis is taken like a species).
 *   - It is built from systems: locomotion (which sets its speed), a processor (a heuristic one lets it
 *     use skills untrained), appendages (which set its unarmed damage), and accessories (armor, a shield
 *     generator, sensors ...).
 *   - It is not alive: immune to poison, disease, radiation, mind-affecting and stunning effects; it does
 *     not heal by resting and makes no check to wake. It is repaired: an hour and a DC 20 Mechanics check
 *     restore hit points equal to its level and clear persistent conditions.
 *   - It can be shut down, and is then helpless.
 *
 * The pure parts touch nothing of Foundry and can be tested on their own.
 */
import { SAGA } from "./config.mjs";
import { takeAction } from "./turn.mjs";

const ID = "saga-edition";

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** The ability modifiers of a droid built to order: its degree's and its size's together. */
export function droidAbilities(degree, size) {
  const out = {};
  for ( const source of [SAGA.droidDegrees[degree] ?? {}, SAGA.droidSizes[size]?.abilities ?? {}] ) {
    for ( const [key, value] of Object.entries(source) ) out[key] = (out[key] ?? 0) + value;
  }
  return out;
}

/** Which of a locomotion system's speeds a droid of this size has: up to Small, Medium, or Large and bigger. */
export function speedFor(speeds, size) {
  const order = Object.keys(SAGA.sizes);
  const at = order.indexOf(size), medium = order.indexOf("medium");
  return (at < medium ? speeds?.small : at === medium ? speeds?.medium : speeds?.large) ?? 0;
}

/**
 * The speed a droid moves at: that of the locomotion system in use, or the fastest it has when none is
 * marked. Null: it has no locomotion system with a speed, and its typed speed stands.
 * @param {{speeds: object, active: boolean}[]} systems
 */
export function droidSpeed(systems, size) {
  const withSpeed = systems.map(s => ({ ...s, speed: speedFor(s.speeds, size) })).filter(s => s.speed > 0);
  if ( !withSpeed.length ) return null;
  const inUse = withSpeed.filter(s => s.active);
  return Math.max(...(inUse.length ? inUse : withSpeed).map(s => s.speed));
}

/**
 * What a droid's systems cost together. A system's cost is its number, times the droid's cost factor where
 * it says so, times what its cost is based on (the square of the speed its locomotion gives, or the cost of
 * the droid's locomotion in use), times how many there are. Systems priced only in words are named, not counted.
 * @param {object[]} systems  Each: { name, category, cost, costFactor, costText, costBasis, quantity, speeds }
 * @returns {{total: number, uncounted: string[]}}
 */
export function droidCost(systems, size) {
  const factor = SAGA.droidSizes[size]?.cost ?? 1;
  const own = s => (s.cost ?? 0) * (s.costFactor ? factor : 1) * ((s.costBasis === "speed") ? speedFor(s.speeds, size) ** 2 : 1);
  // The locomotion an extra is priced on: the one in use, or the cheapest the droid has when none is marked.
  const movers = systems.filter(s => (s.category === "locomotion") && (s.costBasis !== "locomotion") && (own(s) > 0));
  const inUse = movers.filter(s => s.active);
  const locomotion = movers.length ? Math.min(...(inUse.length ? inUse : movers).map(own)) : 0;
  let total = 0; const uncounted = [];
  for ( const s of systems ) {
    if ( s.category === "quirk" ) continue;
    if ( !s.cost && s.costText && !s.costBasis ) { uncounted.push(s.name); continue; }
    total += ((s.costBasis === "locomotion") ? (s.cost ?? 0) * locomotion : own(s)) * Math.max(1, s.quantity ?? 1);
  }
  return { total: Math.round(total), uncounted };
}

/**
 * The Endurance check of a droid that goes on past its running hours: one each hour, at 10 for the first and 1 more for each hour
 * after it. Null: it is not past them.
 */
export function overdueDc(hours, limit = SAGA.droidMaintenance.hours, base = SAGA.droidMaintenance.dc ?? 10) {
  return (hours >= limit) ? base + (hours - limit) : null;
}

/** Hours a droid has run since it last recharged, and whether it is overdue. Null: not being counted. */
export function runningHours(since, now) {
  if ( since === null || since === undefined ) return null;
  const hours = Math.max(0, Math.floor((now - since) / 3600));
  return { hours, overdue: hours >= SAGA.droidMaintenance.hours };
}

/** Unarmed damage of an appendage on a droid of this size. Empty: it cannot strike with it. */
export function appendageDamage(kind, size) {
  const die = SAGA.appendageDamage[size]?.[kind];
  return die && (die !== "-") ? die : "";
}

/** Whether a droid may make this skill check untrained. */
export function droidMayUseUntrained(skill, { trained = false, heuristic = false } = {}) {
  return trained || heuristic || SAGA.droidUntrained.includes(skill);
}

/** Which of these kinds of effect a droid is immune to. */
export function droidImmuneTo(kinds = []) {
  return kinds.filter(kind => SAGA.droidImmune.includes(kind));
}

/** Whether hits only wear a droid down the condition track (protocol.mjs). */
const plain = actor => !!actor.system.protocol?.on && (actor.system.protocol.damage === "track");

/** What a repair does: hit points equal to the droid's level, and persistent conditions gone. */
export function repairOutcome({ hp, hpMax, level, total, dc = SAGA.droidRepair.dc }) {
  if ( total < dc ) return { ok: false, hp, healed: 0 };
  const healed = Math.min(hpMax - hp, level);
  return { ok: true, hp: hp + healed, healed };
}

/* -------------------------------------------- */

const D = (key, data) => game.i18n.format(`SAGA.Droid.${key}`, data);
const escape = text => foundry.utils.escapeHTML(String(text ?? ""));
const say = (actor, text) => foundry.documents.ChatMessage.implementation.create({
  speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), content: `<p>${escape(text)}</p>`
});

export const isDroid = actor => !!(actor?.system?.hasDroidSystems);

/** The parts a species that is no droid may have built in (a Shard in its shell). */
export const partsOf = actor => new Set((actor?.itemTypes?.species ?? []).flatMap(s => [...(s.system.takesParts ?? [])]));
/** Whether a droid system is one of those parts. */
export const isPartOf = (system, parts) => parts.has((system?.category === "appendage") ? "appendage" : (system?.part || "none"));
/** The kinds of system there is room for on such a creature's sheet. */
export const partCategories = parts => ["appendage", "accessory"].filter(c => (c === "appendage") ? parts.has("appendage") : [...parts].some(p => p !== "appendage"));

/** Repair a droid: someone trained in Mechanics works on it for an hour. The droid itself takes -5. */
/**
 * Optional rule, droid quirks. A repair of a droid that has a quirk waiting gives it one: the GM rolls on the quirk table or
 * picks one. A memory wipe takes away its software quirks (one that may be either asks which it was). Called by whoever made the use.
 */
export async function quirksAfter(use, droids) {
  // A repair also ends what a reactivation left: the droid works again.
  if ( use.bringsQuirk ) for ( const droid of droids.filter(a => a?.system?.hasDroidSystems) ) {
    const left = droid.effects.filter(e => e.flags?.[ID]?.reactivated || /^Reactivate a Destroyed Droid/.test(e.flags?.[ID]?.of ?? "")).map(e => e.id);
    if ( left.length ) await droid.deleteEmbeddedDocuments("ActiveEffect", left);
  }
  if ( !SAGA.options?.droidQuirks ) return;
  for ( const droid of droids.filter(a => a?.system?.hasDroidSystems) ) {
    if ( use.bringsQuirk && droid.getFlag(ID, "quirkDue") ) await quirkCard(droid);
    if ( use.wipesQuirks ) {
      const soft = (droid.itemTypes.droidSystem ?? []).filter(i => (i.system.category === "quirk") && ["software", "either"].includes(i.system.origin));
      if ( !soft.length ) continue;
      await droid.deleteEmbeddedDocuments("Item", soft.map(i => i.id));
      await foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor: droid }),
        content: `<p>${foundry.utils.escapeHTML(game.i18n.format("SAGA.Droid.quirksWiped", { name: droid.name, quirks: soft.map(i => i.name).join(", ") }))}</p>` });
    }
  }
}

/** The GM is asked for the quirk a droid comes back with: from the table, or one chosen. */
async function quirkCard(droid) {
  return foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor: droid }), whisper: game.users.filter(u => u.isGM).map(u => u.id),
    content: `<div class="saga-effect-card"><p><strong>${foundry.utils.escapeHTML(game.i18n.format("SAGA.Droid.quirkComes", { name: droid.name }))}</strong></p>
      <button type="button" data-saga-quirk="roll">${foundry.utils.escapeHTML(game.i18n.localize("SAGA.Droid.quirkRoll"))}</button><button type="button" data-saga-quirk="pick">${foundry.utils.escapeHTML(game.i18n.localize("SAGA.Droid.quirkPick"))}</button></div>`,
    flags: { [ID]: { quirkFor: droid.uuid } } });
}

async function giveQuirk(message, how) {
  const droid = fromUuidSync(message.flags[ID].quirkFor), pack = game.packs.get(`${ID}.droid-systems`);
  if ( !droid || !pack || !droid.getFlag(ID, "quirkDue") ) return;
  let doc = null;
  if ( how === "roll" ) {
    const table = (await game.packs.get(`${ID}.tables`)?.getDocuments({ name: "Droid Quirks" }))?.[0];
    const drawn = table ? (await table.draw({ displayChat: true })).results?.[0] : null;
    doc = drawn?.documentUuid ? await fromUuid(drawn.documentUuid) : null;
  } else {
    const quirks = (await pack.getDocuments()).filter(d => d.system.category === "quirk"), { pickFrom } = await import("./picker.mjs");
    const got = await pickFrom(quirks.map(q => ({ id: q.id, name: q.name, img: q.img, words: game.i18n.localize(`SAGA.Droid.origin${(q.system.origin || "none").replace(/^./, c => c.toUpperCase())}`) })), { title: droid.name });
    doc = got ? quirks.find(q => q.id === got.id) : null;
  }
  if ( !doc ) return;
  await droid.createEmbeddedDocuments("Item", [doc.toObject()]);
  await droid.unsetFlag(ID, "quirkDue");
  await message.update({ [`flags.${ID}.quirkDone`]: doc.name });
  return foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor: droid }),
    content: `<p>${foundry.utils.escapeHTML(game.i18n.format("SAGA.Droid.quirkGiven", { name: droid.name, quirk: doc.name }))}</p>` });
}

export async function repairDroid(actor) {
  const s = actor.system;
  const able = game.actors.filter(other => other.isOwner && other.system.skills?.mechanics?.trained);
  if ( !able.length ) return ui.notifications.warn("SAGA.Droid.noMechanic", { localize: true });
  const content = `<div class="saga-roll-dialog"><p class="hint">${escape(D(plain(actor) ? "repairPlain" : "repairHint", { dc: SAGA.droidRepair.dc, level: s.level }))}</p>
    <div class="form-group"><label>${escape(D("repairer"))}</label><div class="form-fields"><select name="who">
      ${able.map(other => `<option value="${other.id}">${escape(other.name)} (${other.system.skills.mechanics.total + (other === actor ? SAGA.droidRepair.self : 0) >= 0 ? "+" : ""}${other.system.skills.mechanics.total + (other === actor ? SAGA.droidRepair.self : 0)})${other === actor ? ` – ${escape(D("itself"))}` : ""}</option>`).join("")}
    </select></div></div></div>`;
  const picked = await foundry.applications.api.DialogV2.prompt({
    window: { title: D("repairTitle"), icon: "fa-solid fa-screwdriver-wrench" }, classes: ["saga", "saga-roll-window"], position: { width: 420 }, content,
    ok: { label: D("repairButton"), callback: (event, button) => new foundry.applications.ux.FormDataExtended(button.form).object }, rejectClose: false });
  if ( !picked ) return;
  const who = game.actors.get(picked.who);
  if ( !who ) return;
  const mod = who.system.skills.mechanics.total + (who === actor ? SAGA.droidRepair.self : 0);
  const roll = await new foundry.dice.Roll("1d20 + @mod", { mod }).evaluate();
  const out = repairOutcome({ hp: s.hp.value, hpMax: s.hp.max, level: s.level, total: roll.total });
  await roll.toMessage({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor: who }),
    flavor: `${escape(D("repairCheck", { name: actor.name, dc: SAGA.droidRepair.dc }))}<p class="saga-banner">${escape(D(out.ok ? (plain(actor) ? "goodAsNew" : "repaired") : "notRepaired", { name: actor.name, healed: out.healed }))}</p>` });
  if ( !out.ok ) return;
  // One with no hit points to lose is as it was before it was hit. (Leaving the bottom of the track is what wakes it: see registerRecovery.)
  if ( plain(actor) ) { await actor.update({ "system.condition": 0, "system.conditionPersistent": false }); if ( actor.statuses.has("prone") ) await actor.toggleStatusEffect("prone", { active: false }); return; }
  // Hit points going up from 0 is what brings a disabled droid back: see wakeOnHealing.
  const was = s.condition;
  await actor.update({ "system.hp.value": out.hp, "system.conditionPersistent": false });
  if ( (was === actor.system.condition) && actor.statuses.has("unconscious") && (actor.system.condition < SAGA.conditionTrack.length - 1) ) await actor.toggleStatusEffect("unconscious", { active: false });
}

/** Shut a willing droid down (a standard action), or start it up again. */
export async function toggleShutDown(actor) {
  const down = actor.statuses.has("shutDown");
  if ( !down && !(await takeAction(actor, "standard", { what: D("shutDown") })) ) return;
  await actor.toggleStatusEffect("shutDown", { active: !down });
  return say(actor, D(down ? "startedUp" : "wasShutDown", { name: actor.name }));
}

/**
 * The droid's appendages give it unarmed attacks: one natural weapon for each kind of appendage it has,
 * with the damage for its size. They follow the appendages: added, changed or removed with them.
 */
export async function syncAppendages(actor) {
  if ( !actor?.isOwner || (!isDroid(actor) && !partsOf(actor).size) ) return;
  const size = actor.system.size;
  const kinds = new Set((actor.itemTypes.droidSystem ?? []).map(item => item.system.appendage).filter(kind => kind && appendageDamage(kind, size)));
  const have = (actor.itemTypes.weapon ?? []).filter(w => w.getFlag(ID, "appendage"));
  // One weapon for each kind: any extra is cleared away.
  const firsts = new Map();
  for ( const w of have ) if ( !firsts.has(w.getFlag(ID, "appendage")) ) firsts.set(w.getFlag(ID, "appendage"), w);
  const gone = have.filter(w => !kinds.has(w.getFlag(ID, "appendage")) || (firsts.get(w.getFlag(ID, "appendage")) !== w)).map(w => w.id);
  if ( gone.length ) await actor.deleteEmbeddedDocuments("Item", gone);
  const updates = [], creates = [];
  for ( const kind of kinds ) {
    const damage = appendageDamage(kind, size);
    const old = firsts.get(kind);
    if ( old ) { if ( old.system.damage !== damage ) updates.push({ _id: old.id, "system.damage": damage }); continue; }
    creates.push({ name: D(`appendage.${kind}`), type: "weapon", img: "icons/svg/sword.svg",
      system: { group: "Simple Weapons", damage, damageType: "bludgeoning", carry: "worn", single: true, natural: true,
        description: `<p>${escape(D("appendageText"))}</p>` },
      flags: { [ID]: { appendage: kind } } });
  }
  if ( updates.length ) await actor.updateEmbeddedDocuments("Item", updates);
  if ( creates.length ) await actor.createEmbeddedDocuments("Item", creates);
  await syncBuiltIn(actor);
}

/**
 * Systems that are weapons bring them: each weapon a system names is copied from the weapons compendium,
 * kept while the system is fitted and removed with it. A built-in weapon with a form named after a size
 * is used in the form for the droid's size.
 */
async function syncBuiltIn(actor) {
  const wanted = new Map();
  for ( const item of (actor.itemTypes.droidSystem ?? []) ) {
    for ( const name of (item.system.builtInWeapons ?? []) ) if ( name.trim() ) wanted.set(name.trim().toLowerCase(), name.trim());
  }
  const have = (actor.itemTypes.weapon ?? []).filter(w => w.getFlag(ID, "builtIn"));
  const firsts = new Map();
  for ( const w of have ) if ( !firsts.has(w.getFlag(ID, "builtIn")) ) firsts.set(w.getFlag(ID, "builtIn"), w);
  const gone = have.filter(w => !wanted.has(w.getFlag(ID, "builtIn")) || (firsts.get(w.getFlag(ID, "builtIn")) !== w)).map(w => w.id);
  if ( gone.length ) await actor.deleteEmbeddedDocuments("Item", gone);
  const missing = [...wanted.keys()].filter(key => !firsts.has(key));
  const pack = missing.length ? game.packs.get("saga-edition.weapons") : null;
  const creates = [];
  for ( const key of (pack ? missing : []) ) {
    const entry = pack.index.find(e => e.name.trim().toLowerCase() === key);
    if ( !entry ) continue;
    const data = (await pack.getDocument(entry._id)).toObject();
    delete data._id;
    foundry.utils.mergeObject(data, { "system.mounted": true, "system.carry": "worn", [`flags.${ID}.builtIn`]: key });
    creates.push(data);
  }
  if ( creates.length ) await actor.createEmbeddedDocuments("Item", creates);
  // The form for the droid's size, where the weapon has one.
  const size = actor.system.size;
  const sizeNames = [size, game.i18n.localize(SAGA.sizes[size]?.label ?? "")].map(text => text.trim().toLowerCase());
  const forms = [];
  for ( const w of (actor.itemTypes.weapon ?? []).filter(w => w.getFlag(ID, "builtIn")) ) {
    const form = (w.system.forms ?? []).find(f => sizeNames.includes(f.label.trim().toLowerCase()));
    if ( form && (w.system.form !== form.label) ) forms.push({ _id: w.id, "system.form": form.label });
  }
  if ( forms.length ) await actor.updateEmbeddedDocuments("Item", forms);
}

/** One of the user's characters trained in a skill: the only one, or the one picked. */
async function pickTrained(skill, title) {
  const able = game.actors.filter(other => other.isOwner && other.system.skills?.[skill]?.trained);
  if ( !able.length ) { ui.notifications.warn(D("noneTrained", { skill: game.i18n.localize(`SAGA.Skill.${skill}`) })); return null; }
  if ( able.length === 1 ) return able[0];
  // The token in hand, where it can do the work.
  const held = canvas?.tokens?.controlled.map(token => token.actor).find(other => able.includes(other));
  if ( held ) return held;
  const id = await foundry.applications.api.DialogV2.prompt({
    window: { title, icon: "fa-solid fa-screwdriver-wrench" }, classes: ["saga", "saga-roll-window"], position: { width: 380 },
    content: `<div class="saga-roll-dialog"><div class="cover-line"><span class="who">${escape(D("repairer"))}</span><select name="who">${able.map(other => `<option value="${other.id}">${escape(other.name)}</option>`).join("")}</select></div></div>`,
    ok: { label: D("fitPick"), callback: (event, button) => new foundry.applications.ux.FormDataExtended(button.form).object.who }, rejectClose: false });
  return id ? game.actors.get(id) : null;
}

/** Fit or replace one of a droid's systems: the check that kind of system takes, by someone trained (the droid itself at -5). */
export async function fitDroidSystem(actor, category, skill) {
  const step = (SAGA.droidFit[category] ?? []).find(s => s.skill === skill);
  if ( !step ) return;
  const who = await pickTrained(skill, D("fitTitle"));
  if ( !who ) return;
  const { rollUse, findUse } = await import("./skilluse.mjs");
  const { promptCheck } = await import("./rolls.mjs");
  return rollUse(who, skill, findUse(SAGA.droidUses[skill], who), { prompt: promptCheck, call: { id: null, dc: step.dc, hidden: false }, on: actor });
}

/** A droid past its running hours that keeps going: its Endurance check for this hour (the GM says the DC). Failing leaves a mark that a recharge takes off. */
export async function maintenanceCheck(actor) {
  const { rollUse, findUse } = await import("./skilluse.mjs");
  const { promptCheck } = await import("./rolls.mjs");
  // (Counted from the world's clock, the hour's own difficulty is known.)
  const run = runningHours(actor.system.droid?.runSince, game.time.worldTime);
  return rollUse(actor, "endurance", findUse(SAGA.droidUses.maintenance, actor), { prompt: promptCheck, call: { id: null, dc: run ? overdueDc(run.hours) : null, hidden: false }, on: actor });
}

/** Whether a droid's running hours are counted from the world's clock: switched for this droid (the GM's say for one that is no player's). */
export const countRunning = (actor, on = actor.system.droid?.runSince === null) => actor.update({ "system.droid.runSince": on ? game.time.worldTime : null });

/** The droid has recharged: its running hours start again, and what going without a recharge did to it is over. */
export async function rechargeDroid(actor) {
  const { findUse } = await import("./skilluse.mjs");
  const use = findUse(SAGA.droidUses.maintenance, actor);
  const worn = use ? actor.effects.filter(e => e.origin === use.uuid).map(e => e.id) : [];
  if ( worn.length ) {
    await actor.deleteEmbeddedDocuments("ActiveEffect", worn);
    // (The steps it took for going without one are taken off with it: only a recharge removes them.)
    if ( actor.system.conditionPersistent ) await actor.update({ "system.conditionPersistent": false, "system.condition": Math.max(0, (actor.system.condition ?? 0) - worn.length) });
  }
  // Its running hours start again: counted for a player's droid, and for any other the GM has switched them on for.
  if ( (actor.system.droid?.runSince !== null) || actor.hasPlayerOwner ) await actor.update({ "system.droid.runSince": game.time.worldTime });
  return say(actor, D("recharged", { name: actor.name, hours: SAGA.droidMaintenance.recharge }));
}

/** What the droid tab shows beside the lists of systems. */
export function droidContext(actor) {
  const s = actor.system;
  // In a shell, not a droid: what is built in costs the same whatever the size, and that is all there is to show.
  if ( !isDroid(actor) && partsOf(actor).size ) {
    const c = droidCost((actor.itemTypes.droidSystem ?? []).map(item => ({ name: item.name, ...item.system, costFactor: false })), s.size);
    return { shell: true, cost: { total: c.total.toLocaleString(), uncounted: c.uncounted.join(", ") } };
  }
  if ( !isDroid(actor) ) return null;
  const size = SAGA.droidSizes[s.size] ?? {};
  return {
    costFactor: size.cost ?? 1, carry: size.carry ?? 1,
    heuristic: !!s.rules?.has("heuristicProcessor"),
    inhibited: s.droid.degree !== 4,
    shutDown: actor.statuses.has("shutDown"),
    damaged: (s.hp.value < s.hp.max) || !!s.conditionPersistent || (plain(actor) && (s.condition > 0)),
    custom: !s.droidChassis,
    cost: (() => {
      const c = droidCost((actor.itemTypes.droidSystem ?? []).map(item => ({ name: item.name, ...item.system })), s.size);
      return { total: c.total.toLocaleString(), uncounted: c.uncounted.join(", ") };
    })(),
    running: (() => {
      const run = runningHours(s.droid?.runSince, game.time.worldTime), dc = run ? overdueDc(run.hours) : null;
      return { text: D("maintenanceNote", { limit: SAGA.droidMaintenance.hours, hours: SAGA.droidMaintenance.recharge }), counted: !!run, gm: game.user.isGM,
        since: run ? D("runFor", { hours: run.hours, limit: SAGA.droidMaintenance.hours }) : "",
        // Past its hours: what the rule asks is said to the GM, and nothing is done by itself (the clock may have leapt weeks).
        overdue: (run?.overdue && game.user.isGM) ? D("overdue", { name: actor.name, over: run.hours - SAGA.droidMaintenance.hours + 1, dc }) : "" };
    })(),
    abilities: Object.entries(s.droidAbilities ?? {}).filter(([, v]) => v).map(([key, v]) => `${v > 0 ? "+" : ""}${v} ${game.i18n.localize(`SAGA.AbilityAbbr.${key}`)}`).join(", "),
    install: SAGA.droidSystemCategories.map(category => ({ category, text: D(`install.${category}`) }))
  };
}

/**
 * Optional rule, sacrificial appendage: a droid that would be reduced to 0 hit points has a limb severed
 * instead. It keeps 1 hit point and stays where it was on the condition track; the limb is gone until refitted.
 */
async function sacrificeAppendage(actor, conditionBefore) {
  if ( !actor?.isOwner ) return ui.notifications.warn("SAGA.Roll.notYours", { localize: true });
  if ( actor.system.hp.value > 0 ) return;
  const limbs = (actor.itemTypes.droidSystem ?? []).filter(item => item.system.appendage);
  if ( !limbs.length ) return;
  const picked = await foundry.applications.api.DialogV2.prompt({
    window: { title: D("sacrifice"), icon: "fa-solid fa-hand" }, classes: ["saga", "saga-roll-window"], position: { width: 400 },
    content: `<div class="saga-roll-dialog"><p class="hint">${escape(D("sacrificeHint"))}</p><div class="form-group"><label>${escape(D("sacrificeWhich"))}</label><div class="form-fields">
      <select name="limb">${limbs.map(item => `<option value="${item.id}">${escape(item.name)}${item.system.quantity > 1 ? ` (${item.system.quantity})` : ""}</option>`).join("")}</select></div></div></div>`,
    ok: { label: D("sacrificeButton"), callback: (event, button) => new foundry.applications.ux.FormDataExtended(button.form).object }, rejectClose: false });
  const limb = actor.items.get(picked?.limb);
  if ( !limb ) return;
  if ( limb.system.quantity > 1 ) await limb.update({ "system.quantity": limb.system.quantity - 1 }); else await limb.delete();
  await actor.update({ "system.hp.value": 1, "system.condition": Math.min(conditionBefore ?? 0, SAGA.conditionTrack.length - 2) });
  // Coming off the bottom of the track already clears "unconscious": only the rest is taken off here.
  for ( const status of ["dead", "prone"] ) if ( actor.statuses.has(status) ) await actor.toggleStatusEffect(status, { active: false });
  return say(actor, D("sacrificed", { name: actor.name, limb: limb.name }));
}

/** Several systems fitted at once must not each build the weapons: one pass at a time for each droid. */
const waiting = new Map();
function queueSync(actor) {
  const next = (waiting.get(actor.id) ?? Promise.resolve()).then(() => syncAppendages(actor)).catch(error => console.error(error));
  waiting.set(actor.id, next);
  return next;
}

/** Keep the appendage weapons in step, on the client that made the change. Called once, at init. */
export function registerDroid() {
  Hooks.on("renderChatMessageHTML", (message, html) => {
    if ( !message.flags?.[ID]?.quirkFor ) return;
    for ( const b of html.querySelectorAll("[data-saga-quirk]") ) {
      if ( !game.user.isGM || message.flags[ID].quirkDone ) { b.disabled = true; continue; }
      b.addEventListener("click", () => { for ( const x of html.querySelectorAll("[data-saga-quirk]") ) x.disabled = true; return giveQuirk(message, b.dataset.sagaQuirk); });
    }
  });
  // A creature that may have only some parts built in: a player is refused any other, the GM is told.
  Hooks.on("preCreateItem", item => {
    if ( (item.type !== "droidSystem") || (item.system.category === "quirk") || !(item.parent instanceof foundry.documents.Actor) || isDroid(item.parent) ) return;
    const parts = partsOf(item.parent);
    if ( !parts.size || isPartOf(item.system, parts) ) return;
    ui.notifications.warn(D("partNotFor", { name: item.parent.name, item: item.name }));
    if ( !game.user.isGM ) return false;
  });
  const mine = userId => userId === game.user.id;
  const about = item => (item.type === "droidSystem") && (item.parent instanceof foundry.documents.Actor);
  Hooks.on("createItem", (item, options, userId) => { if ( mine(userId) && about(item) ) queueSync(item.parent); });
  Hooks.on("deleteItem", (item, options, userId) => { if ( mine(userId) && about(item) ) queueSync(item.parent); });
  Hooks.on("updateItem", (item, changed, options, userId) => { if ( mine(userId) && about(item) && (changed.system?.appendage !== undefined) ) queueSync(item.parent); });
  Hooks.on("updateActor", (actor, changed, options, userId) => { if ( mine(userId) && (changed.system?.size !== undefined) ) queueSync(actor); });
  // A restraining bolt switched on holds the droid where it is; switched off, it lets go.
  Hooks.on("updateItem", async (item, changed, options, userId) => {
    if ( !mine(userId) || !about(item) || (changed.system?.active === undefined) || !item.system.rules?.has("restrainingBolt") || item.parent?.system.rules?.has("noBolt") ) return;
    const actor = item.parent, on = !!item.system.active;
    if ( actor.statuses.has("immobilized") !== on ) await actor.toggleStatusEffect("immobilized", { active: on });
    say(actor, D(on ? "boltOn" : "boltOff", { name: actor.name }));
  });
  // A droid brought into the world ready-made (a stock model from the compendium) gets its weapons too.
  Hooks.on("createActor", (actor, options, userId) => { if ( mine(userId) && isDroid(actor) && !actor.pack ) queueSync(actor); });
  Hooks.on("updateItem", (item, changed, options, userId) => { if ( mine(userId) && about(item) && (changed.system?.builtInWeapons !== undefined) ) queueSync(item.parent); });
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const offer = message.flags?.[ID]?.sacrifice;
    if ( !offer ) return;
    for ( const button of html.querySelectorAll("[data-saga-sacrifice]") ) {
      const actor = fromUuidSync(offer.actor);
      if ( !actor || (actor.system.hp.value > 0) ) { button.disabled = true; continue; }
      button.addEventListener("click", () => sacrificeAppendage(actor, offer.condition));
    }
  });
}
