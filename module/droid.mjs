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
import { SAGA, creditText } from "./config.mjs";
import { takeAction, outCold } from "./turn.mjs";
import { relay, onRelay } from "./relay.mjs";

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

/** Whether a locomotion system is the only one its droid moves with. */
export const onlyWay = (actor, item) => (item.type === "droidSystem") && (item.system.category === "locomotion") && ((actor.itemTypes.droidSystem ?? []).filter(i => (i.system.category === "locomotion") && i.system.activatable).length === 1);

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

/** Whether this creature is a droid that cannot make a check of this skill, for want of training and of a heuristic processor. (Initiative is rolled by everyone in a fight.) */
export function untrainedDroid(actor, skill) {
  const s = actor?.system;
  return !!s?.hasDroidSystems && (skill !== "initiative") && !droidMayUseUntrained(skill, { trained: !!s.skills?.[skill]?.trained, heuristic: !!s.rules?.has("heuristicProcessor") });
}

/**
 * Why a use of a skill does nothing for those it is made on: it is for the living and this one is a droid (or the other way round); something
 * of theirs stands against it while they are not helpless; it mends, and the droid is destroyed.
 */
export function refusedOn(actor, use, targets) {
  const out = [], U = (key, data) => game.i18n.format(`SAGA.SkillUse.${key}`, data);
  for ( const them of targets ?? [] ) {
    const t = them?.system;
    if ( !t || !["character", "npc"].includes(them.type) ) continue;
    const droid = !!(t.hasDroidSystems || t.noConstitution);
    // (One whose Force powers reach droids' minds reaches them by the Force as it would the living.)
    const reaches = droid && actor?.system.rules?.has("droidMinds") && [...(use.skills ?? [])].includes("useTheForce");
    if ( ((use.targetKind === "living") && droid && !reaches) || ((use.targetKind === "droid") && !droid) ) out.push(U("notKind", { name: them.name, kind: game.i18n.localize(`SAGA.SkillUse.targetKinds.${use.targetKind}`) }));
    if ( use.barredByRule && t.rules?.has(use.barredByRule) && !t.helpless ) out.push(U("barredBy", { name: them.name, rule: game.i18n.localize(`SAGA.Rule.${use.barredByRule}`) }));
    const mends = [...(use.effects ?? [])].filter(e => e.heal && (e.applies !== "self") && ["", "droid", "mechanical"].includes(e.onlyKind ?? ""));
    if ( droid && them.statuses?.has("dead") && mends.length && !mends.some(e => [...(e.removes ?? [])].includes("dead")) ) out.push(D("destroyed", { name: them.name }));
  }
  return out;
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

/** The GM is asked for the quirk a droid comes back with, or that failed work has left in it: from the table, or one chosen. */
async function quirkCard(droid, says = "quirkComes") {
  return foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor: droid }), whisper: game.users.filter(u => u.isGM).map(u => u.id),
    content: `<div class="saga-effect-card"><p><strong>${foundry.utils.escapeHTML(game.i18n.format(`SAGA.Droid.${says}`, { name: droid.name }))}</strong></p>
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

/**
 * Repair a droid: the Mechanics use for it, made by somebody trained (the droid itself at -5) in that use's own window. The droid is the one
 * whose sheet it was pressed on, whoever is targeted, so what the repair gives is given here and not by the use's effects.
 */
export async function repairDroid(actor) {
  const s = actor.system, wrecked = actor.statuses.has("dead");
  // A destroyed droid is past repair: a player is refused at once, the GM is told as the check is made and may go on (it is then no longer destroyed).
  if ( wrecked && !game.user.isGM ) return ui.notifications.warn(D("destroyed", { name: actor.name }));
  const { rollUse, findUse } = await import("./skilluse.mjs"), { promptCheck } = await import("./rolls.mjs"), { settle } = await import("./vehicle.mjs");
  const who = await pickTrained("mechanics", D("repairTitle"), actor);
  if ( !who ) return;
  const aimed = [...game.user.targets];
  for ( const t of aimed ) t.setTarget(false, { releaseOthers: false });
  let message;
  try { message = await rollUse(who, "mechanics", findUse("mechanics-repair", who), { prompt: promptCheck, on: actor }); }
  finally { for ( const t of aimed ) if ( !t.destroyed ) t.setTarget(true, { releaseOthers: false }); }
  const made = message?.flags?.[ID]?.roll;
  if ( !Number.isFinite(made?.total) ) return message;
  const r = await settle({ actor: who }, { message, total: made.total, natural: made.natural ?? 0, pass: null }, SAGA.droidRepair.dc);
  const out = repairOutcome({ hp: s.hp.value, hpMax: s.hp.max, level: s.level, total: r.total });
  await say(actor, D(out.ok ? (plain(actor) ? "goodAsNew" : "repaired") : "notRepaired", { name: actor.name, healed: out.healed }));
  if ( !out.ok ) return message;
  if ( wrecked && actor.statuses.has("dead") ) await actor.toggleStatusEffect("dead", { active: false });
  // One with no hit points to lose is as it was before it was hit. (Leaving the bottom of the track is what wakes it: see registerRecovery.)
  if ( plain(actor) ) { await actor.update({ "system.condition": 0, "system.conditionPersistent": false, "system.persistentFrom": [] }); if ( actor.statuses.has("prone") ) await actor.toggleStatusEffect("prone", { active: false }); return quirksAfter({ bringsQuirk: true }, [actor]); }
  // Hit points going up from 0 is what brings a disabled droid back: see wakeOnHealing.
  const was = s.condition;
  await actor.update({ "system.hp.value": out.hp, "system.conditionPersistent": false, "system.persistentFrom": [] });
  if ( (was === actor.system.condition) && actor.statuses.has("unconscious") && (actor.system.condition < SAGA.conditionTrack.length - 1) ) await actor.toggleStatusEffect("unconscious", { active: false });
  return quirksAfter({ bringsQuirk: true }, [actor]);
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
    creates.push({ name: D(`appendage.${kind}`), type: "weapon", img: "systems/saga-edition/icons/items/gauntlet.svg",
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

/**
 * Who may be offered for a piece of work, of all the user can roll for that are trained: a player's own; for the GM (who can roll for
 * everybody) those with a token on the scene in view or on the scene of the one worked on, and the players' characters.
 */
export function workersNear(able, { gm = false, scenes = [], owned = a => !!a.hasPlayerOwner } = {}) {
  if ( !gm ) return [...able];
  const here = new Set(scenes.filter(Boolean).flatMap(s => [...(s.tokens ?? [])].map(t => t.actor?.id ?? t.actorId)));
  return able.filter(a => here.has(a.id) || owned(a));
}

/** One of the user's characters trained in a skill: the only one, the one whose token is in hand, or the one picked by search. The GM is offered who is near, and anybody else behind one more search. */
async function pickTrained(skill, title, on = null) {
  // (Nobody who is out cold, the droid to be worked on among them.)
  const able = game.actors.filter(other => other.isOwner && other.system.skills?.[skill]?.trained && !other.system.helpless && !outCold(other));
  if ( !able.length ) { ui.notifications.warn(D("noneTrained", { skill: game.i18n.localize(`SAGA.Skill.${skill}`) })); return null; }
  if ( able.length === 1 ) return able[0];
  // The token in hand, where it can do the work.
  const held = canvas?.tokens?.controlled.map(token => token.actor).find(other => able.includes(other));
  if ( held ) return held;
  const near = workersNear(able, { gm: game.user.isGM, scenes: [canvas?.scene, on?.token?.parent ?? on?.getActiveTokens?.(false, true)[0]?.parent] });
  if ( (near.length === 1) && (near.length === able.length) ) return near[0];
  const row = a => ({ id: a.id, name: a.name, img: a.img, words: `${game.i18n.localize(`SAGA.Skill.${skill}`)} ${(a.system.skills[skill].total >= 0) ? "+" : "\u2212"}${Math.abs(a.system.skills[skill].total)}` });
  const by = (a, b) => a.name.localeCompare(b.name), rest = able.filter(a => !near.includes(a));
  let got = near.length ? await pickOne([...near.sort(by).map(a => ({ ...row(a), first: true })), ...(rest.length ? [{ id: "", name: D("someoneElse"), img: "icons/svg/mystery-man.svg", words: D("someoneElseWords", { n: rest.length }) }] : [])], `${title}: ${D("repairer")}`) : { id: "" };
  if ( got && !got.id ) got = await pickOne(rest.sort(by).map(row), `${title}: ${D("repairer")}`);
  return got ? game.actors.get(got.id) : null;
}

/**
 * Where a job of fitting or taking off a system stands after one of its checks: a kind that takes two checks (a processor) is done when both are made.
 * @param {{skill: string, dc: number}[]} steps  The checks its kind takes
 * @param {string[]} done   The skills already made for this job
 * @returns {{ok: boolean, done: string[], complete: boolean}}
 */
export function fitProgress(steps, done, skill, total) {
  const step = steps.find(s => s.skill === skill), ok = !!step && (total >= step.dc), now = ok ? [...new Set([...done, skill])] : done;
  return { ok, done: now, complete: steps.every(s => now.includes(s.skill)) };
}

/** What is to be fitted or taken off: asked once, and kept on the droid (flags.saga-edition.fitting) until every check of its kind is made. */
/** Whether a coupling of this kind swaps this part freely: a tool-sized one a tool or an instrument, an appendage-sized one any other appendage. */
export const swapsFreely = (kind, part) => (part?.category === "appendage") && ((kind === "tool") ? ["tool", "instrument"].includes(part.appendage) : (kind === "appendage") ? !["tool", "instrument"].includes(part.appendage) : false);
async function askFit(actor, category) {
  const own = (actor.itemTypes.droidSystem ?? []).filter(i => i.system.category === category), { pickFrom } = await import("./picker.mjs");
  const how = !own.length ? "fit" : await foundry.applications.api.DialogV2.wait({ window: { title: D("fitTitle"), icon: "fa-solid fa-screwdriver-wrench" }, classes: ["saga", "saga-roll-window"], position: { width: 380 }, rejectClose: false, content: "",
    buttons: [{ action: "fit", label: D("fitNew"), icon: "fa-solid fa-plus", default: true }, { action: "remove", label: D("fitOff"), icon: "fa-solid fa-minus" }] });
  if ( !how ) return null;
  if ( how === "remove" ) { const got = await pickFrom(own.map(i => ({ id: i.id, name: i.name, img: i.img, words: "" })), { title: D("fitOff") }); return got ? { category, how, id: got.id, name: got.name, done: [] } : null; }
  const pack = game.packs.get(`${ID}.droid-systems`), index = pack ? await pack.getIndex({ fields: ["img", "system.category"] }) : [];
  const list = [...game.items.filter(i => (i.type === "droidSystem") && (i.system.category === category)).map(i => ({ id: i.uuid, name: i.name, img: i.img, words: "" })),
    ...[...index].filter(e => e.system?.category === category).map(e => ({ id: e.uuid, name: e.name, img: e.img, words: "" }))];
  const got = await pickFrom(list, { title: D("fitNew") });
  return got ? { category, how, uuid: got.id, name: got.name, done: [] } : null;
}

/**
 * Fit a system to a droid or take one off: the check that kind of system takes, by someone trained (the droid itself at -5). What is fitted is chosen
 * by search; with the check made (both, for a processor) it is on the droid, or off it. A check failed fits nothing, and may be made again.
 */
export async function fitDroidSystem(actor, category, skill) {
  // (A quirk worked on, or brought back by the GM: the same buttons of the droid tab.)
  if ( category === "quirkBack" ) return quirkReturns(actor, skill);
  if ( category === "quirk" ) return SAGA.options?.droidQuirks ? repairQuirk(actor, skill) : ui.notifications.warn(D("work.ruleOff"));
  let steps = SAGA.droidFit[category] ?? [], step = steps.find(s => s.skill === skill);
  if ( !step ) return;
  const kept = actor.getFlag(ID, "fitting"), job = (kept?.category === category) ? kept : await askFit(actor, category);
  if ( !job ) return;
  // (Round 9, U) A quick-release coupling on the droid (a system with `swapsFree`): a part of its kind goes on or comes off with no check, in two
  // standard actions (a tool) or two full-round actions (an appendage), taken from whoever does it where a fight is on.
  const coupling = (actor.itemTypes.droidSystem ?? []).find(i => i.system.swapsFree && !i.system.broken);
  const part = coupling ? ((job.how === "remove") ? actor.items.get(job.id) : await fromUuid(job.uuid)) : null;
  if ( part && swapsFreely(coupling.system.swapsFree, part.system) ) {
    const quick = SAGA.droidSwap[coupling.system.swapsFree], what = coupling.name + ": " + part.name;
    // (In a fight the actions are counted one to a turn: a turn has one standard action, and a full-round action is all of it.)
    if ( game.combats?.some(c => c.started && c.combatants.some(x => x.actorId === actor.id)) ) {
      const had = actor.getFlag(ID, "swapWork"), n = ((had?.part === part.name) ? had.n : 0) + 1;
      if ( !(await takeAction(actor, quick.action, { what })) ) return;
      if ( n < quick.times ) { await actor.setFlag(ID, "swapWork", { part: part.name, n }); if ( kept !== job ) await actor.setFlag(ID, "fitting", job); return say(actor, D("swapUnder", { what: part.name, n, of: quick.times, action: game.i18n.localize(`SAGA.Action.${quick.action}`) })); }
      await actor.unsetFlag(ID, "swapWork");
    }
    if ( job.how === "remove" ) await part.delete(); else { const data = part.toObject(); delete data._id; await actor.createEmbeddedDocuments("Item", [data]); }
    if ( kept ) await actor.unsetFlag(ID, "fitting");
    return say(actor, D((job.how === "remove") ? "swapOff" : "swapOn", { name: actor.name, what: part.name, coupling: coupling.name, n: quick.times, action: game.i18n.localize(`SAGA.Action.${quick.action}`) }));
  }
  const { rollUse, findUse } = await import("./skilluse.mjs");
  const { promptCheck } = await import("./rolls.mjs");
  // One with a use of its own (a restraining bolt): that use's one check and its DC, whichever of the category's checks was pressed.
  const source = (job.how === "remove") ? actor.items.get(job.id) : await fromUuid(job.uuid), ownUse = source?.system.fitBy ? findUse(SAGA.droidFitBy[source.system.fitBy]) : null;
  if ( ownUse ) { skill = [...ownUse.skills][0]; step = { skill, dc: ownUse.dc }; steps = [step]; }
  const who = await pickTrained(skill, D("fitTitle"), actor);
  if ( !who ) return;
  const message = await rollUse(who, skill, ownUse ?? findUse(SAGA.droidUses[skill], who), { prompt: promptCheck, call: { id: null, dc: step.dc, hidden: false }, on: actor });
  const total = message?.flags?.[ID]?.roll?.total;
  if ( !Number.isFinite(total) ) return message;
  const p = fitProgress(steps, job.done ?? [], skill, total);
  if ( !p.ok ) { if ( kept !== job ) await actor.setFlag(ID, "fitting", job); return say(actor, D((job.how === "remove") ? "fitOffFailed" : "fitFailed", { name: actor.name, what: job.name })); }
  if ( !p.complete ) { await actor.setFlag(ID, "fitting", { ...job, done: p.done }); return say(actor, D("fitMore", { what: job.name, skill: game.i18n.localize(`SAGA.Skill.${steps.find(s => !p.done.includes(s.skill)).skill}`) })); }
  if ( job.how === "remove" ) await actor.items.get(job.id)?.delete();
  else { if ( source ) { const data = source.toObject(); delete data._id; await actor.createEmbeddedDocuments("Item", [data]); } }
  await actor.unsetFlag(ID, "fitting");
  return say(actor, D((job.how === "remove") ? "fitTaken" : "fitDone", { name: actor.name, what: job.name, who: who.name }));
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
    // Quirks a poor repair only put off: nobody counts the days, the GM brings them back.
    quirksBack: (actor.getFlag(ID, "quirksBack") ?? []).map(q => ({ id: q.id, text: D("work.backNote", { quirk: q.name, days: q.days }) })), quirkBackLabel: D("work.backButton"), gm: game.user.isGM, quirksOn: !!SAGA.options?.droidQuirks,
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

/* -------------------------------------------- */
/*  Reprogramming, memory wipes, a new chassis  */
/* -------------------------------------------- */

/**
 * What a hardware quirk's repair comes to: failed; done, but the quirk (or one like it) comes back days later; or gone for good
 * (the check beats the part's DC by 10 or more).
 */
export const quirkRepair = (total, dc, margin = SAGA.droidWork.quirk.forGood) => (total < dc) ? "failed" : (total >= dc + margin) ? "gone" : "back";

/** The DC to load a droid's memory into a chassis: the same model, another of its degree, or another degree. */
export const transferDc = (sameModel, sameDegree, rule = SAGA.droidWork.transfer) => sameModel ? rule.same : sameDegree ? rule.degree : rule.other;

/**
 * Class levels erased: what is left of each class, and of the level history (the last levels of each class go first).
 * @param {{id: string, levels: number}[]} classes
 * @param {Object<string, number>} erase   How many levels of each class, by its id
 * @param {{classId: string}[]} [history]
 * @returns {{classes: {id: string, levels: number}[], history: object[], dropped: object[]}}
 */
export function eraseLevels(classes, erase, history = []) {
  const left = { ...erase }, kept = [], dropped = [];
  for ( const entry of [...history].reverse() ) { if ( (left[entry.classId] ?? 0) > 0 ) { left[entry.classId]--; dropped.push(entry); } else kept.unshift(entry); }
  return { classes: classes.map(c => ({ id: c.id, levels: Math.max(0, c.levels - Math.min(c.levels, erase[c.id] ?? 0)) })), history: kept, dropped };
}

const W = (key, data) => D(`work.${key}`, data);
const mechOpts = { window: { icon: "fa-solid fa-microchip" }, classes: ["saga", "saga-roll-window"], position: { width: 440 }, rejectClose: false };
const pickOne = async (list, title) => (await import("./picker.mjs")).pickFrom(list, { title });
const playersOf = actor => game.users.filter(u => !u.isGM && actor?.testUserPermission(u, "OWNER"));

/** Feats or talents to choose from: the compendium's and the world's own. */
async function catalog(type, words = () => "") {
  const pack = game.packs.get(`${ID}.${type}s`), index = pack ? await pack.getIndex({ fields: ["img"] }) : [];
  return [...game.items.filter(i => i.type === type).map(i => ({ id: i.uuid, name: i.name, img: i.img, words: words(i.name) })), ...[...index].map(e => ({ id: e.uuid, name: e.name, img: e.img, words: words(e.name) }))];
}

/** What a reprogramming is to change, asked before the check. Null: called off. */
async function planReprogram(actor, droid) {
  const R = SAGA.droidWork.reprogram, trained = Object.entries(droid.system.skills ?? {}).filter(([, s]) => s.trained).map(([key]) => key);
  const what = await foundry.applications.api.DialogV2.wait({ ...mechOpts, window: { ...mechOpts.window, title: W("reprogramTitle", { name: droid.name }) }, content: `<p class="hint">${escape(W("reprogramHint"))}</p>`,
    buttons: ["master", "skill", "feat", "talent", "copy", "erase"].map((key, i) => ({ action: key, label: W(`change.${key}`), default: !i })) });
  if ( !what ) return null;
  const plan = { kind: "reprogram", what };
  // (A package bought for a check that failed is still there for the next one.)
  const bought = actor.getFlag(ID, "programPackages") ?? [], priced = (price, name) => price ? W("package", { price: creditText(price.toLocaleString("en-US")) }) : bought.includes(name) ? W("packageHeld") : "";
  const short = (price, name) => { if ( price <= (actor.system.credits ?? 0) ) return false;
    ui.notifications.warn(W("packageShort", { name: actor.name, what: name, price: creditText(price.toLocaleString("en-US")), credits: creditText((actor.system.credits ?? 0).toLocaleString("en-US")) })); return !game.user.isGM; };
  if ( what === "master" ) {
    const got = await pickOne(game.actors.filter(a => ["character", "npc"].includes(a.type) && (a !== droid)).map(a => ({ id: a.uuid, name: a.name, img: a.img, words: "" })), W("newMaster", { name: droid.name }));
    if ( !got ) return null;
    Object.assign(plan, { master: got.id, masterName: got.name });
  }
  if ( what === "skill" ) {
    const label = key => game.i18n.localize(`SAGA.Skill.${key}`), row = key => ({ id: key, name: label(key), img: "", words: "" });
    if ( !trained.length ) { ui.notifications.warn(W("noSkill", { name: droid.name })); return null; }
    const off = await pickOne(trained.map(row), W("skillOff", { name: droid.name }));
    // (Someone not trained in it buys the package. Use the Force is no skill of a droid's.)
    const cost = key => (actor.system.skills?.[key]?.trained || bought.includes(key)) ? 0 : R.skillPackage;
    const on = off ? await pickOne(Object.keys(droid.system.skills).filter(key => !trained.includes(key) && (key !== "useTheForce") && (key in (SAGA.skills ?? droid.system.skills))).map(key => ({ ...row(key), words: priced(cost(key), key) })), W("skillOn", { name: droid.name })) : null;
    if ( !on || short(cost(on.id), label(on.id)) ) return null;
    Object.assign(plan, { off: off.id, on: on.id, price: cost(on.id), package: on.id, packageName: label(on.id) });
  }
  if ( ["feat", "talent"].includes(what) ) {
    const own = (droid.itemTypes[what] ?? []).map(i => ({ id: i.id, name: i.name, img: i.img, words: "" }));
    if ( !own.length ) { ui.notifications.warn(W("noneToChange", { name: droid.name })); return null; }
    const off = await pickOne(own, W("itemOff", { name: droid.name }));
    const has = name => (actor.itemTypes[what] ?? []).some(i => i.name === name) || (actor.system.namedFeats ?? []).some(f => f.name === name), cost = name => (has(name) || bought.includes(name)) ? 0 : R.package;
    const on = off ? await pickOne(await catalog(what, name => priced(cost(name), name)), W("itemOn", { name: droid.name })) : null;
    if ( !on || short(cost(on.name), on.name) ) return null;
    Object.assign(plan, { off: off.id, offName: off.name, on: on.id, onName: on.name, price: cost(on.name), penalty: R.featPenalty, package: on.name, packageName: on.name });
  }
  return plan;
}

/** How many levels of each class a memory wipe erases, and what goes with them. Null: called off. */
async function planWipe(droid) {
  const classes = droid.itemTypes.class ?? [], lost = [...(droid.itemTypes.talent ?? []), ...(droid.itemTypes.feat ?? [])];
  const rows = classes.map(c => `<div class="form-group"><label>${escape(c.name)} (${c.system.levels})</label><div class="form-fields"><input type="number" name="lv.${c.id}" value="${c.system.nonheroic ? 0 : c.system.levels}" min="0" max="${c.system.levels}" step="1"></div></div>`).join("");
  const chips = lost.map(i => `<label class="saga-chip"><input type="checkbox" name="it.${i.id}"${(i.type === "talent") ? " checked" : ""}><span>${escape(i.name)}</span></label>`).join("");
  // The trained skills that go too (marked where no level is left by the window's own figures), and the hit points left where no history of its levels says.
  const skillName = key => game.i18n.localize(`SAGA.Skill.${key}`), trained = Object.keys(droid.system.skills ?? {}).filter(key => droid._source.system.skills?.[key]?.trained).sort((a, b) => skillName(a).localeCompare(skillName(b)));
  const bare = !classes.some(c => c.system.nonheroic), typed = bare || !(droid.system.progression ?? []).length;
  const skills = trained.map(key => `<label class="saga-chip"><input type="checkbox" name="sk.${key}"${bare ? " checked" : ""}><span>${escape(skillName(key))}</span></label>`).join("");
  const picked = await foundry.applications.api.DialogV2.prompt({ ...mechOpts, window: { ...mechOpts.window, title: W("wipeTitle", { name: droid.name }) },
    content: `<div class="saga-roll-dialog"><p class="hint">${escape(W("wipeHint"))}</p><fieldset><legend>${escape(W("wipeLevels"))}</legend>${rows || `<p class="hint">${escape(W("noClasses"))}</p>`}</fieldset>
      ${chips ? `<fieldset><legend>${escape(W("wipeLoses"))}</legend><div class="chips">${chips}</div></fieldset>` : ""}
      ${skills ? `<fieldset><legend>${escape(W("wipeSkills"))}</legend><div class="chips">${skills}</div></fieldset>` : ""}
      ${typed ? `<div class="form-group"><label>${escape(W("wipeHp", { n: droid.system.hp.max }))}</label><div class="form-fields"><input type="number" name="hp" min="1" max="${droid.system.hp.max}" step="1" required></div></div>` : ""}</div>`,
    // (Nobody can work the hit points out but whoever knows the model: the button waits for them.)
    render: (event, dialog) => { const hp = dialog.element.querySelector("input[name=hp]"), ok = dialog.element.querySelector("button[data-action=ok]"); if ( !hp || !ok ) return;
      const ready = () => { ok.disabled = !hp.value || !hp.checkValidity(); }; hp.addEventListener("input", ready); ready(); },
    ok: { label: W("wipeButton"), callback: (event, button) => new foundry.applications.ux.FormDataExtended(button.form).object } });
  if ( !picked ) return null;
  const erase = Object.fromEntries(classes.map(c => [c.id, Math.max(0, Math.min(c.system.levels, Math.floor(Number(picked[`lv.${c.id}`]) || 0)))]).filter(([, n]) => n > 0));
  return { kind: "wipe", erase, items: lost.filter(i => picked[`it.${i.id}`]).map(i => i.id), skills: trained.filter(key => picked[`sk.${key}`]), hp: (typed && (Number(picked.hp) > 0)) ? Math.min(droid.system.hp.max, Math.floor(Number(picked.hp))) : null, minutes: Object.values(erase).reduce((a, b) => a + b, 0) };
}

/** The chassis a droid's memory is loaded into, and what that asks. Null: called off. */
async function planTransfer(droid) {
  const pack = game.packs.get(`${ID}.droids`), index = pack ? await pack.getIndex({ fields: ["img"] }) : [];
  const got = await pickOne([...game.actors.filter(a => isDroid(a) && (a !== droid)).map(a => ({ id: a.uuid, name: a.name, img: a.img, words: "" })), ...[...index].map(e => ({ id: e.uuid, name: e.name, img: e.img, words: "" }))], W("chassis", { name: droid.name }));
  const body = got ? await fromUuid(got.id) : null;
  if ( !body ) return null;
  const sameDegree = (body.system.droid?.degree ?? 0) === (droid.system.droid?.degree ?? 0), T = SAGA.droidWork.transfer;
  const same = !sameDegree ? "other" : await foundry.applications.api.DialogV2.wait({ ...mechOpts, window: { ...mechOpts.window, title: W("transferTitle", { name: droid.name }) }, content: `<p>${escape(W("sameAsk", { name: droid.name, body: body.name }))}</p>`,
    buttons: [{ action: "same", label: W("sameModel", { dc: T.same }), default: true }, { action: "degree", label: W("otherModel", { dc: T.degree }) }] });
  if ( !same ) return null;
  const plan = { kind: "transfer", body: body.uuid, bodyName: body.name, same: same === "same", dc: transferDc(same === "same", sameDegree), loses: "" };
  // In another model it loses a class level: which, where it has levels in more than one class.
  const classes = (droid.itemTypes.class ?? []).filter(c => c.system.levels > 0);
  if ( !plan.same && classes.length ) {
    const which = (classes.length === 1) ? { id: classes[0].id } : await pickOne(classes.map(c => ({ id: c.id, name: `${c.name} (${c.system.levels})`, img: c.img, words: "" })), W("losesLevel", { name: droid.name }));
    if ( !which ) return null;
    plan.loses = which.id;
  }
  // Each attempt may corrupt what is loaded: the droid's own Intelligence check, and what failing it costs for good.
  const mod = droid.system.abilities.int.mod ?? 0, check = await new foundry.dice.Roll("1d20 + @mod", { mod }).evaluate(), ok = check.total >= T.intDc;
  const loss = ok ? null : await new foundry.dice.Roll(T.intLoss).evaluate();
  await check.toMessage({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor: droid }), flavor: `${escape(W("intCheck", { name: droid.name, dc: T.intDc }))}<p class="saga-banner">${escape(ok ? W("intHeld") : W("intLost", { name: droid.name, n: loss.total }))}</p>` });
  plan.intLoss = loss?.total ?? 0;
  return plan;
}

/**
 * Work on a droid's programming, as its skill use says (`droidWork`): what is to change is chosen before the check, and comes of it when the
 * check is made. skilluse.mjs calls this from rollUse; what it returns is paid for and done there (see settleUse).
 */
export async function planDroidWork(actor, use, droid) {
  if ( !isDroid(droid) ) { ui.notifications.warn(W("noDroid", { name: use.name })); return null; }
  // (Off for the work: disabled will do, and one that reprograms itself stays on. A player is refused, the GM is told and may go on.)
  if ( ["reprogram", "wipe"].includes(use.droidWork) && !["shutDown", "unconscious"].some(k => droid.statuses.has(k)) && !((use.droidWork === "reprogram") && (droid === actor)) ) {
    ui.notifications.warn(W("notOff", { name: droid.name, use: use.name }));
    if ( !game.user.isGM ) return null;
  }
  const plan = (use.droidWork === "reprogram") ? await planReprogram(actor, droid) : (use.droidWork === "wipe") ? await planWipe(droid) : (use.droidWork === "transfer") ? await planTransfer(droid) : null;
  if ( !plan ) return null;
  // (A feat or a talent is harder to change, and takes longer: said on the check itself.)
  const harder = plan.penalty ? { ...use, takes: String(SAGA.droidWork.reprogram.featMinutes), takesUnit: "minute", adjust: [...(use.adjust ?? []), { label: W("featRow"), value: plan.penalty, to: "check", auto: "always" }] } : null;
  // (A corrupted memory is corrupted whatever comes of the loading.)
  if ( plan.intLoss ) await relay("droidWork", { droid: droid.uuid, by: actor.uuid, plan: { kind: "corrupt", intLoss: plan.intLoss } });
  const held = () => actor.getFlag(ID, "programPackages") ?? [];
  const paid = async () => { await actor.setFlag(ID, "programPackages", [...held(), plan.package]); return say(actor, W("packageBought", { name: actor.name, what: plan.packageName, price: creditText(plan.price.toLocaleString("en-US")) })); };
  return { ...(plan.dc ? { dc: plan.dc } : {}), ...(plan.price ? { price: plan.price, paid } : {}), ...(harder ? { use: harder } : (plan.dc ? { use: { ...use, dcs: [] } } : {})),
    done: async () => { if ( plan.package && held().includes(plan.package) ) await actor.setFlag(ID, "programPackages", held().filter(name => name !== plan.package)); return relay("droidWork", { droid: droid.uuid, by: actor.uuid, use: use.name, plan }); } };
}

/** A droid as it stands, to be put back by the GM: its own numbers, everything it has, and who may use it. */
const snapshot = droid => ({ system: droid.toObject().system, items: droid.items.map(i => i.toObject()), ownership: foundry.utils.deepClone(droid.ownership) });

/** What takes the training in some skills off a droid. */
const untrain = keys => Object.fromEntries(keys.flatMap(key => [[`system.skills.${key}.trained`, false], [`system.skills.${key}.focus`, false]]));

/** The levels of its classes go, and what was chosen with them. */
async function loseLevels(droid, erase, items = []) {
  const classes = droid.itemTypes.class ?? [], out = eraseLevels(classes.map(c => ({ id: c.id, levels: c.system.levels })), erase, droid.toObject().system.progression ?? []);
  const chosen = out.dropped.flatMap(e => Object.values(e.choices ?? {}).flat()).filter(id => (typeof id === "string") && droid.items.has(id));
  if ( (droid.system.progression ?? []).length ) await droid.update({ "system.progression": out.history });
  const gone = out.classes.filter(c => c.levels <= 0).map(c => c.id), kept = out.classes.filter(c => (c.levels > 0) && (c.levels !== droid.items.get(c.id).system.levels));
  if ( kept.length ) await droid.updateEmbeddedDocuments("Item", kept.map(c => ({ _id: c.id, "system.levels": c.levels })));
  const ids = [...new Set([...gone, ...items, ...chosen])].filter(id => droid.items.has(id));
  if ( ids.length ) await droid.deleteEmbeddedDocuments("Item", ids);
}

/**
 * How many trained skills a droid loses when its Intelligence falls from one score to another: those it now has over what it may have;
 * where nothing says what it may have (no class history), as many as its modifier fell. Never more when it had too many already.
 */
export function skillsToLose({ was, now, picked = 0, allowed = null, allowedWas = null }) {
  const mod = n => Math.floor((n - 10) / 2), fell = Math.max(0, mod(was) - mod(now));
  if ( !fell ) return 0;
  if ( allowed === null ) return fell;
  return Math.max(0, Math.min(picked - allowed, (allowedWas ?? (allowed + fell)) - allowed));
}

/** Which of its trained skills go: picked by whoever does the work (the GM's client), exactly so many. */
async function whichSkills(droid, trained, n) {
  if ( trained.length <= n ) return trained;
  const name = key => game.i18n.localize(`SAGA.Skill.${key}`), list = [...trained].sort((a, b) => name(a).localeCompare(name(b)));
  for ( ;; ) {
    const got = await foundry.applications.api.DialogV2.prompt({ window: { title: W("skillsGo.title", { name: droid.name }), icon: "fa-solid fa-memory" }, classes: ["saga", "saga-roll-window"], rejectClose: false,
      content: `<div class="saga-roll-dialog"><p>${escape(W("skillsGo.ask", { name: droid.name, n }))}</p><div class="chips">${list.map((key, i) => `<label class="saga-chip"><input type="checkbox" name="off" value="${key}"${(i >= list.length - n) ? " checked" : ""}><span>${escape(name(key))}</span></label>`).join("")}</div></div>`,
      ok: { label: W("skillsGo.ok"), callback: (event, button) => [...button.form.querySelectorAll("input[name=off]:checked")].map(i => i.value) } });
    // (Closed without an answer: the last of them go.)
    if ( !got ) return list.slice(-n);
    if ( got.length === n ) return got;
    ui.notifications.warn(W("skillsGo.count", { n }));
  }
}

/** On the GM's client: the droid is changed as planned, and the card that says so can put it back. */
async function doDroidWork({ droid: uuid, by, use = "", plan }) {
  const droid = await fromUuid(uuid), worker = by ? await fromUuid(by) : null;
  if ( !droid || !plan ) return false;
  const before = snapshot(droid), said = [];
  if ( plan.kind === "corrupt" ) {
    const was = droid._source.system.abilities.int.value, now = Math.max(1, was - plan.intLoss), picksWas = droid.system.trainedSkills?.allowed ?? null;
    await droid.update({ "system.abilities.int.value": now });
    said.push(W("did.corrupt", { name: droid.name, n: plan.intLoss }));
    // With a lower Intelligence modifier it has fewer trained skills: as many go as it has too many (where its classes do not say, as many as the modifier fell).
    const trained = Object.keys(droid._source.system.skills ?? {}).filter(key => droid._source.system.skills[key]?.trained);
    const over = Math.min(trained.length, skillsToLose({ was, now, picked: droid.system.trainedSkills?.picked ?? trained.length, allowed: droid.system.trainedSkills?.allowed ?? null, allowedWas: picksWas }));
    if ( over > 0 ) {
      const off = await whichSkills(droid, trained, over);
      await droid.update(untrain(off));
      said.push(W("did.skillsLost", { name: droid.name, skills: off.map(key => game.i18n.localize(`SAGA.Skill.${key}`)).join(", ") }));
    }
    // Feats that ask for more Intelligence than it has left are gone.
    const gone = (droid.itemTypes.feat ?? []).filter(i => (i.system.needScores?.int ?? 0) > now);
    if ( gone.length ) { await droid.deleteEmbeddedDocuments("Item", gone.map(i => i.id)); said.push(W("did.featsLost", { name: droid.name, feats: gone.map(i => i.name).join(", ") })); }
  }
  if ( (plan.kind === "reprogram") && (plan.what === "master") ) {
    const was = droid.system.protocol?.master ? await fromUuid(droid.system.protocol.master) : null, now = await fromUuid(plan.master);
    const ownership = { ...droid.ownership };
    for ( const u of playersOf(was) ) ownership[u.id] = CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE;
    for ( const u of playersOf(now) ) ownership[u.id] = CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER;
    await droid.update({ "system.protocol.master": plan.master, ownership });
    said.push(W("did.master", { name: droid.name, master: plan.masterName }));
  }
  if ( (plan.kind === "reprogram") && (plan.what === "skill") ) {
    await droid.update({ [`system.skills.${plan.off}.trained`]: false, [`system.skills.${plan.on}.trained`]: true });
    said.push(W("did.skill", { name: droid.name, off: game.i18n.localize(`SAGA.Skill.${plan.off}`), on: game.i18n.localize(`SAGA.Skill.${plan.on}`) }));
  }
  if ( (plan.kind === "reprogram") && ["feat", "talent"].includes(plan.what) ) {
    const source = await fromUuid(plan.on);
    if ( droid.items.has(plan.off) ) await droid.deleteEmbeddedDocuments("Item", [plan.off]);
    if ( source ) { const data = source.toObject(); delete data._id; await droid.createEmbeddedDocuments("Item", [data]); }
    said.push(W("did.item", { name: droid.name, off: plan.offName, on: plan.onName }));
  }
  if ( (plan.kind === "reprogram") && ["copy", "erase"].includes(plan.what) ) said.push(W(`did.${plan.what}`, { name: droid.name }));
  if ( plan.kind === "wipe" ) {
    await loseLevels(droid, plan.erase, plan.items);
    const off = (plan.skills ?? []).filter(key => droid._source.system.skills?.[key]?.trained);
    if ( off.length ) await droid.update(untrain(off));
    // (With a history of its levels the most it can have is worked out from what is left of it; without one it is what was said.)
    if ( plan.hp ) await droid.update({ "system.hp.max": plan.hp });
    if ( droid.system.hp.value > droid.system.hp.max ) await droid.update({ "system.hp.value": droid.system.hp.max });
    if ( off.length ) said.push(W("did.skillsLost", { name: droid.name, skills: off.map(key => game.i18n.localize(`SAGA.Skill.${key}`)).join(", ") }));
    said.push(W("did.wipe", { name: droid.name, n: plan.minutes }));
  }
  if ( plan.kind === "transfer" ) {
    const body = await fromUuid(plan.body);
    if ( !body ) return false;
    if ( !plan.same ) {
      // Another model: its Strength and Dexterity, its size and degree, its chassis and everything built into it; the mind keeps the rest, less a class level.
      const b = body.toObject(), keepTypes = new Set(["droidSystem", "species"]);
      const mine = droid.items.filter(i => keepTypes.has(i.type) || i.getFlag(ID, "appendage") || i.getFlag(ID, "builtIn")).map(i => i.id);
      if ( mine.length ) await droid.deleteEmbeddedDocuments("Item", mine);
      await droid.update({ "system.abilities.str.value": b.system.abilities.str.value, "system.abilities.dex.value": b.system.abilities.dex.value, "system.size": b.system.size, "system.droid.degree": b.system.droid.degree,
        "system.droid.maker": b.system.droid.maker, "system.speed": b.system.speed, img: b.img, "prototypeToken.texture.src": b.prototypeToken?.texture?.src ?? droid.prototypeToken.texture.src,
        "prototypeToken.width": b.prototypeToken?.width ?? 1, "prototypeToken.height": b.prototypeToken?.height ?? 1 });
      const parts = b.items.filter(i => keepTypes.has(i.type)).map(i => { const d = { ...i }; delete d._id; return d; });
      if ( parts.length ) await droid.createEmbeddedDocuments("Item", parts);
      if ( plan.loses ) await loseLevels(droid, { [plan.loses]: 1 });
    }
    // A new body is whole: the damage and the conditions of the old one are not its own.
    await droid.update({ "system.hp.value": droid.system.hp.max, "system.condition": 0, "system.conditionPersistent": false });
    for ( const status of ["dead", "unconscious", "shutDown", "prone"] ) if ( droid.statuses.has(status) ) await droid.toggleStatusEffect(status, { active: false });
    said.push(W(plan.same ? "did.sameBody" : "did.newBody", { name: droid.name, body: plan.bodyName }));
  }
  if ( !said.length ) return false;
  await foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor: worker ?? droid }), flags: { [ID]: { droidUndo: { droid: droid.uuid, before } } },
    content: `<div class="saga-effect-card">${use ? `<p><strong>${escape(use)}</strong></p>` : ""}${said.map(t => `<p>${escape(t)}</p>`).join("")}<button type="button" data-saga-droid-undo><i class="fa-solid fa-rotate-left" inert></i> ${escape(W("undo"))}</button></div>` });
  return true;
}

/** The GM puts a droid back as it was before the work on it. */
async function undoDroidWork(message) {
  const u = message.flags?.[ID]?.droidUndo, droid = u ? await fromUuid(u.droid) : null;
  if ( !droid || !game.user.isGM || u.undone ) return;
  await droid.deleteEmbeddedDocuments("Item", droid.items.map(i => i.id));
  await droid.update({ system: u.before.system, ownership: u.before.ownership }, { diff: false, recursive: false });
  await droid.createEmbeddedDocuments("Item", u.before.items, { keepId: true });
  await message.update({ [`flags.${ID}.droidUndo.undone`]: true });
  return say(droid, W("undone", { name: droid.name }));
}

/* -------------------------------------------- */
/*  Quirks repaired                             */
/* -------------------------------------------- */

/**
 * Optional rule, droid quirks: a quirk taken out by work. A hardware quirk goes with the repair or replacement of the faulty part, at that part's
 * own DC: beaten by 10 or more it is gone for good, otherwise it comes back days later (kept on the droid for the GM to bring back: nobody
 * counts the days). A software quirk without a memory wipe: a harder Use Computer check, and another quirk when it fails.
 */
export async function repairQuirk(actor, skill) {
  const Q = SAGA.droidWork.quirk, soft = skill === "useComputer";
  const quirks = (actor.itemTypes.droidSystem ?? []).filter(i => (i.system.category === "quirk") && (soft ? ["software", "either"] : ["hardware", "either", ""]).includes(i.system.origin));
  if ( !quirks.length ) return ui.notifications.warn(W(soft ? "noSoftQuirk" : "noHardQuirk", { name: actor.name }));
  const got = await pickOne(quirks.map(i => ({ id: i.id, name: i.name, img: i.img, words: "" })), W("whichQuirk", { name: actor.name }));
  const quirk = got ? actor.items.get(got.id) : null;
  if ( !quirk ) return;
  let dc = Q.softwareDc, part = null;
  if ( !soft ) {
    const parts = (actor.itemTypes.droidSystem ?? []).filter(i => SAGA.droidFit[i.system.category]?.some(s => (s.skill === "mechanics") && s.dc));
    const chosen = await pickOne(parts.map(i => ({ id: i.id, name: i.name, img: i.img, words: "" })), W("whichPart", { quirk: quirk.name }));
    part = chosen ? actor.items.get(chosen.id) : null;
    if ( !part ) return;
    dc = SAGA.droidFit[part.system.category].find(s => s.skill === "mechanics").dc;
  }
  const who = await pickTrained(skill, W("quirkTitle"), actor);
  if ( !who ) return;
  const { rollUse, findUse } = await import("./skilluse.mjs"), { promptCheck } = await import("./rolls.mjs");
  // (Taking out a software quirk is a use of its own, with its own DC; the other goes by the faulty part's.)
  const own = soft ? findUse(SAGA.droidUses.softQuirk, who) : null;
  const message = await rollUse(who, skill, own ?? findUse(SAGA.droidUses[skill], who), { prompt: promptCheck, call: own ? null : { id: null, dc, hidden: false }, on: actor });
  const total = message?.flags?.[ID]?.roll?.total;
  if ( !Number.isFinite(total) ) return message;
  return relay("quirkWork", { droid: actor.uuid, quirk: quirk.id, part: part?.name ?? "", soft, out: soft ? ((total >= dc) ? "gone" : "failed") : quirkRepair(total, dc) });
}

async function doQuirkWork({ droid: uuid, quirk: id, part, soft, out }) {
  const droid = await fromUuid(uuid), quirk = droid?.items.get(id);
  if ( !quirk ) return false;
  if ( out === "failed" ) {
    // A software quirk worked on and not removed leaves another.
    if ( soft ) { await droid.setFlag(ID, "quirkDue", true); await quirkCard(droid, "quirkLeft"); }
    await say(droid, W(soft ? "did.softFailed" : "did.quirkFailed", { name: droid.name, quirk: quirk.name }));
    return true;
  }
  const data = quirk.toObject(); delete data._id;
  await quirk.delete();
  if ( out === "back" ) {
    const days = (await new foundry.dice.Roll(SAGA.droidWork.quirk.backIn).evaluate()).total, key = foundry.utils.randomID(8);
    await droid.setFlag(ID, "quirksBack", [...(droid.getFlag(ID, "quirksBack") ?? []), { id: key, name: data.name, days, data }]);
    await foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor: droid }), whisper: game.users.filter(u => u.isGM).map(u => u.id), flags: { [ID]: { quirkBack: { droid: droid.uuid, id: key } } },
      content: `<div class="saga-effect-card"><p>${escape(W("did.quirkBackGm", { name: droid.name, quirk: data.name, days }))}</p><button type="button" data-saga-quirk-back><i class="fa-solid fa-rotate-left" inert></i> ${escape(W("backButton"))}</button></div>` });
  }
  await say(droid, W("did.quirkGone", { name: droid.name, quirk: data.name, part }));
  return true;
}

/** The GM brings back a quirk that a poor repair only put off. */
export async function quirkReturns(actor, id) {
  const list = actor.getFlag(ID, "quirksBack") ?? [], entry = list.find(q => q.id === id);
  if ( !entry || !game.user.isGM ) return;
  await actor.createEmbeddedDocuments("Item", [entry.data]);
  await actor.setFlag(ID, "quirksBack", list.filter(q => q.id !== id));
  return say(actor, W("did.quirkBack", { name: actor.name, quirk: entry.name }));
}

/** Several systems fitted at once must not each build the weapons: one pass at a time for each droid. */
const waiting = new Map();
function queueSync(actor) {
  const next = (waiting.get(actor.id) ?? Promise.resolve()).then(() => syncAppendages(actor)).catch(error => console.error(error));
  waiting.set(actor.id, next);
  return next;
}

/** A restraining bolt switched on cuts the droid's motor control: held where it is, it attacks nobody. (The skills it cannot use are lines of the bolt.) */
async function holdByBolt(actor, item, on) {
  const held = actor.effects.filter(e => e.flags?.[ID]?.boltOf);
  if ( on && !held.length ) return actor.createEmbeddedDocuments("ActiveEffect", [{ name: item.name, img: item.img, statuses: ["immobilized"], flags: { [ID]: { boltOf: item.id, of: item.name, bars: { on: "any" } } } }]);
  if ( !on && held.length ) return actor.deleteEmbeddedDocuments("ActiveEffect", held.map(e => e.id));
}

/* -------------------------------------------- */
/*  A quirk that is one of several things       */
/* -------------------------------------------- */

/** What an item's lines are a choice between (each line's `ofChoice`), each once. */
export const choicesOf = item => [...new Set([...(item?.system?.modifiers ?? [])].map(m => m.ofChoice).filter(Boolean))];

/** Which of them it is: asked as the quirk comes, and again from its button. */
export async function chooseLine(item) {
  const got = await pickOne(choicesOf(item).map(name => ({ id: name, name, img: item.img, words: "" })), `${item.actor.name}: ${item.name}`);
  return got ? item.update({ "system.pickedChoice": got.id }) : null;
}

function choiceButton(item) {
  const now = item.system.pickedChoice, button = document.createElement("button");
  button.type = "button"; button.className = `tag${now ? "" : " fault"} saga-part-pick`; button.dataset.choiceOf = item.id;
  button.innerHTML = `<i class="fa-solid fa-magnifying-glass" inert></i> ${escape(now || D("chooseLine"))}`;
  button.addEventListener("click", event => { event.preventDefault(); event.stopPropagation(); return chooseLine(item); });
  return button;
}

function choicesOnSheet(app, html) {
  const root = (html instanceof HTMLElement) ? html : html?.[0], actor = app.document;
  if ( !root || !(actor instanceof foundry.documents.Actor) || !actor.isOwner ) return;
  for ( const item of (actor.itemTypes.droidSystem ?? []).filter(i => choicesOf(i).length) ) for ( const name of root.querySelectorAll(`[data-item-id="${item.id}"] .item-name, [data-quirk-id="${item.id}"]`) ) {
    if ( !name.parentElement.querySelector(`[data-choice-of="${item.id}"]`) ) name.after(choiceButton(item));
  }
}

/** On the item's own sheet: a list of them in place of a box to type in. */
function choiceOnItem(app, html) {
  const root = (html instanceof HTMLElement) ? html : html?.[0], item = app.item ?? app.document, input = root?.querySelector('input[name="system.pickedChoice"]');
  if ( !input ) return;
  const list = choicesOf(item), select = document.createElement("select"); select.name = input.name; select.disabled = input.disabled;
  if ( !list.length ) { const group = input.closest(".form-group") ?? input.parentElement; if ( group ) group.hidden = true; return; }
  select.innerHTML = ["", ...list].map(name => `<option value="${escape(name)}"${(name === item.system.pickedChoice) ? " selected" : ""}>${escape(name || "—")}</option>`).join("");
  input.replaceWith(select);
}

/** Keep the appendage weapons in step, on the client that made the change. Called once, at init. */
/** The creatures and craft of the world that carry a Remote Processor (a droid system with link "processor"). */
export const processorHolders = () => game.actors.filter(a => a.items.some(i => (i.type === "droidSystem") && (i.system.link === "processor")));

/** A receiver is linked to a Remote Processor: its carrier is picked by search among those that have one. */
export async function chooseProcessor(item) {
  const holders = processorHolders();
  if ( !holders.length ) return ui.notifications.warn(D("noProcessors"));
  const { pickFrom } = await import("./picker.mjs");
  const got = await pickFrom(holders.map(a => ({ id: a.uuid, name: a.name, img: a.img, words: a.items.find(i => (i.type === "droidSystem") && (i.system.link === "processor"))?.name ?? "" })), { title: D("chooseProcessor", { name: item.parent?.name ?? item.name }) });
  if ( !got ) return;
  await item.update({ "system.linkedTo": got.id });
  ui.notifications.info(D("linkedNow", { droid: item.parent?.name ?? item.name, name: got.name }));
}

/**
 * A command station's pool (Scavenger's Guide to Droids, Droid Command Station): the droids it directs. A pooled droid keeps in touch by
 * a comlink or a Remote Processor: one with neither is said so in the list and may still be picked (the GM's to judge).
 */
const inTouch = a => !!a.system.rules?.has?.("comlink") || a.items.some(i => (i.type === "droidSystem") && i.system.link);
export const stationsOf = actor => (actor?.items ?? []).filter(i => (i.type === "droidSystem") && i.system.runsPool);
export const pooled = station => [...(station?.system.pool ?? [])].map(u => { try { return fromUuidSync(u); } catch { return null; } }).filter(a => a?.items);

/** A droid is added to a station's pool: picked by search among the world's droids not in it yet. */
export async function choosePool(station) {
  const had = new Set(station.system.pool ?? []), droids = game.actors.filter(a => a.system?.hasDroidSystems && !had.has(a.uuid) && (a !== station.parent));
  if ( !droids.length ) return ui.notifications.warn(D("noDroidsToPool"));
  const { pickFrom } = await import("./picker.mjs");
  const got = await pickFrom(droids.sort((a, b) => a.name.localeCompare(b.name)).map(a => ({ id: a.uuid, name: a.name, img: a.img, words: inTouch(a) ? "" : D("noComlink") })), { title: D("choosePool", { name: station.name }) });
  if ( got ) await station.update({ "system.pool": [...had, got.id] });
}

/**
 * The pool its user works: that of the station they carry, or of the craft they are aboard; with none of their own (somebody at the
 * console of a station that is no part of them), the station is picked by search among those of the world.
 * @returns {Promise<Actor[]|null>} null: called off
 */
export async function poolFor(actor) {
  const { vehicleOf } = await import("./leading.mjs");
  let stations = [...stationsOf(actor), ...stationsOf(vehicleOf(actor))];
  if ( !stations.length ) {
    const all = game.actors.contents.flatMap(a => stationsOf(a).map(s => ({ id: s.uuid, name: `${a.name}: ${s.name}`, img: s.img, words: D("poolCount", { n: pooled(s).length }) })));
    if ( !all.length ) return [];
    const got = (all.length === 1) ? all[0] : await (await import("./picker.mjs")).pickFrom(all, { title: D("whichStation") });
    if ( !got ) return null;
    stations = [fromUuidSync(got.id)];
  }
  return [...new Set(stations.flatMap(pooled))];
}

export function registerDroid() {
  // A command station's pool on its sheet: the droids by name, each to be taken out, and one more added by search.
  Hooks.on("renderSagaItemSheet", (app, element) => {
    const item = app.document ?? app.item, box = element?.querySelector?.("input[name='system.runsPool']");
    if ( !box || (item.type !== "droidSystem") ) return;
    const group = box.closest(".form-group") ?? box.parentElement;
    if ( group.nextElementSibling?.dataset?.pool !== undefined ) group.nextElementSibling.remove();
    // (The field's own input holds uuids: what is shown in its place is the names.)
    const raw = element.querySelector("[name='system.pool']"), rawGroup = raw?.closest(".form-group") ?? raw?.parentElement;
    if ( rawGroup ) rawGroup.hidden = true;
    if ( raw ) raw.disabled = true;
    if ( !item.system.runsPool ) return;
    const esc = foundry.utils.escapeHTML, list = document.createElement("div");
    list.dataset.pool = ""; list.className = "form-group"; list.style.cssText = "align-items:flex-start";
    list.innerHTML = `<label>${esc(D("pool"))}</label><div class="form-fields" style="flex-wrap:wrap;gap:4px;justify-content:flex-start">${pooled(item).map(a => `<span class="tag" data-uuid="${esc(a.uuid)}">${esc(a.name)}${item.isOwner ? ` <a role="button" tabindex="0" data-pool-out aria-label="${esc(D("poolOut", { name: a.name }))}" data-tooltip="${esc(D("poolOut", { name: a.name }))}"><i class="fa-solid fa-xmark" inert></i></a>` : ""}</span>`).join("")}${item.isOwner ? `<a class="find-name" role="button" tabindex="0" data-pool-add aria-label="${esc(D("choosePool", { name: item.name }))}" data-tooltip="${esc(D("choosePool", { name: item.name }))}"><i class="fa-solid fa-magnifying-glass" inert></i></a>` : ""}</div>`;
    list.addEventListener("click", event => {
      const out = event.target.closest("[data-pool-out]"), add = event.target.closest("[data-pool-add]");
      if ( !out && !add ) return;
      event.preventDefault(); event.stopPropagation();
      if ( add ) return choosePool(item);
      item.update({ "system.pool": [...item.system.pool].filter(u => u !== out.closest("[data-uuid]").dataset.uuid) });
    });
    list.addEventListener("keydown", event => { if ( (event.key === "Enter") && event.target.closest("[data-pool-out], [data-pool-add]") ) event.target.click(); });
    group.after(list);
  });
  // A receiver's Remote Processor is chosen by search as the receiver is added to a droid, and from the receiver's own sheet: never typed.
  Hooks.on("createItem", (item, options, userId) => {
    if ( (userId !== game.user.id) || !(item.parent instanceof foundry.documents.Actor) || (item.type !== "droidSystem") || (item.system.link !== "receiver") || item.system.linkedTo || !processorHolders().length ) return;
    chooseProcessor(item);
  });
  Hooks.on("renderSagaItemSheet", (app, element) => {
    const item = app.document ?? app.item, input = element?.querySelector?.("input[name='system.linkedTo']");
    if ( !input ) return;
    const group = input.closest(".form-group") ?? input.parentElement;
    if ( item.system.link !== "receiver" ) { if ( group ) group.hidden = true; return; }
    // (What is kept is who carries it; what is shown is their name.)
    input.type = "hidden";
    if ( input.nextElementSibling?.dataset?.linked !== undefined ) input.nextElementSibling.remove();
    const holder = item.system.linkedTo ? fromUuidSync(item.system.linkedTo) : null, shown = document.createElement("span");
    shown.dataset.linked = ""; shown.style.cssText = "display:flex;align-items:center;flex:1;gap:4px";
    shown.innerHTML = `<input type="text" readonly value="${foundry.utils.escapeHTML(holder?.name ?? "")}" placeholder="${foundry.utils.escapeHTML(D("chooseProcessorHint"))}">`;
    if ( item.isOwner && (item.parent instanceof foundry.documents.Actor) ) {
      const button = document.createElement("a");
      button.className = "find-name"; button.setAttribute("role", "button"); button.tabIndex = 0;
      button.dataset.tooltip = D("chooseProcessor", { name: item.parent.name }); button.setAttribute("aria-label", button.dataset.tooltip);
      button.innerHTML = '<i class="fa-solid fa-magnifying-glass" inert></i>';
      const open = event => { event.preventDefault(); event.stopPropagation(); chooseProcessor(item); };
      button.addEventListener("click", open); shown.firstElementChild.addEventListener("click", open);
      button.addEventListener("keydown", event => { if ( event.key === "Enter" ) open(event); });
      shown.append(button);
    }
    input.after(shown);
  });
  onRelay("droidWork", doDroidWork);
  onRelay("quirkWork", doQuirkWork);
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const back = message.flags?.[ID]?.quirkBack, button = back ? html.querySelector("[data-saga-quirk-back]") : null;
    if ( !button ) return;
    const droid = fromUuidSync(back.droid);
    if ( !game.user.isGM || !(droid?.getFlag(ID, "quirksBack") ?? []).some(q => q.id === back.id) ) return void (button.disabled = true);
    button.addEventListener("click", () => { button.disabled = true; return quirkReturns(droid, back.id); });
  });
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const button = message.flags?.[ID]?.droidUndo ? html.querySelector("[data-saga-droid-undo]") : null;
    if ( !button ) return;
    if ( !game.user.isGM ) return void button.remove();
    if ( message.flags[ID].droidUndo.undone ) return void (button.disabled = true);
    button.addEventListener("click", () => { button.disabled = true; return undoDroidWork(message); });
  });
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
    await holdByBolt(actor, item, on);
    say(actor, D(on ? "boltOn" : "boltOff", { name: actor.name }));
  });
  Hooks.on("deleteItem", (item, options, userId) => { if ( mine(userId) && about(item) && item.system.active && item.system.rules?.has("restrainingBolt") ) return holdByBolt(item.parent, item, false); });
  // Droids are not killed, they are destroyed: what marks one so has that name.
  Hooks.on("preCreateActiveEffect", effect => { if ( effect.statuses?.has("dead") && (isDroid(effect.parent) || (effect.parent?.type === "vehicle")) ) effect.updateSource({ name: game.i18n.localize("SAGA.Status.destroyed") }); });
  // A quirk whose lines are a choice: asked as it comes, and shown beside its name with the way to change it.
  Hooks.on("createItem", (item, options, userId) => { if ( mine(userId) && !item.pack && about(item) && choicesOf(item).length && !item.system.pickedChoice ) chooseLine(item); });
  Hooks.on("renderActorSheetV2", choicesOnSheet);
  Hooks.on("renderItemSheetV2", choiceOnItem);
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
