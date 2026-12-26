/**
 * Getting better: the Recover action, regaining consciousness, and eight hours of rest.
 *
 * The pure parts touch nothing of Foundry and can be tested on their own.
 */
import { SAGA } from "./config.mjs";
import { turnOf, noted, spendAction, freshActions, joinDeed, shareDeed } from "./turn.mjs";
import { leaderOf } from "./leading.mjs";
import { spendForcePoint } from "./forcepoints.mjs";

const ID = "saga-edition";
const R = (key, data) => game.i18n.format(`SAGA.Recovery.${key}`, data);
const escape = text => foundry.utils.escapeHTML(String(text ?? ""));
const say = (actor, text) => foundry.documents.ChatMessage.implementation.create({
  speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), content: `<p>${escape(text)}</p>`
});

/** Swift actions the Recover action takes, how long unconsciousness lasts before the first check, and its DC. */
export const RECOVER_SWIFTS = 3;
export const WAKE_AFTER = 60;        // seconds: 1 minute, 10 rounds
export const WAKE_AGAIN = 3600;      // seconds: an hour between later checks
export const WAKE_DC = 10;
export const DAY = 86400;

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/**
 * The Constitution check to regain consciousness.
 * @returns {"wake"|"sleep"|"dead"}  fail by 5 or more, or a natural 1: dead
 */
export function wakeOutcome({ total, natural, dc = WAKE_DC }) {
  if ( (natural === 1) || (total <= dc - 5) ) return "dead";
  return total >= dc ? "wake" : "sleep";
}

/**
 * Swift actions put toward Recover. They may be spread over consecutive rounds, so what was put in
 * the round before still counts; anything older is lost.
 * @param {{count: number, round: number}|null} progress   What was put in so far
 * @param {number} round    The round now
 * @param {number} swifts   Swift actions that can be taken now
 * @returns {{count: number, spend: number, done: boolean}}
 */
export function recoverProgress(progress, round, swifts, of = RECOVER_SWIFTS) {
  const had = (progress && ((round - progress.round) <= 1)) ? progress.count : 0;
  const spend = Math.max(0, Math.min(of - had, swifts));
  return { count: had + spend, spend, done: (had + spend) >= of };
}

/**
 * Eight hours of uninterrupted rest: hit points equal to character level, once in 24 hours, and the
 * condition track back to normal. A persistent condition stops both unless the rest is what removes it.
 */
export function restOutcome({ hp, hpMax, level, condition, persistent, clears, sinceLast, double = false, living = true }) {
  const blocked = persistent && !clears;
  // Only the living heal by resting: a droid is repaired.
  const healed = (living && !blocked && ((sinceLast === null) || (sinceLast >= DAY))) ? Math.min(hpMax - hp, level * (double ? 2 : 1)) : 0;
  return { hp: hp + Math.max(0, healed), healed: Math.max(0, healed), condition: blocked ? condition : 0, persistent: blocked };
}

/** Swift actions that could still be taken from what is left of a turn. */
export function swiftsLeft(pool) {
  let left = 0, next = pool;
  for ( ;; ) { const spent = spendAction(next, "swift"); if ( !spent.ok ) break; next = spent.pool; left++; }
  return left;
}

/* -------------------------------------------- */

/** Told to whatever answers it, once it is done. */
const fire = (actor, key) => setTimeout(() => import("./triggers.mjs").then(T => T.fire(actor, key)), 60);

/** The Recover action: three swift actions, in one round or over consecutive ones, to move one step toward normal. */
export async function recover(actor) {
  const s = actor.system;
  if ( !(s.condition > 0) ) return ui.notifications.info(R("normal"));
  if ( s.helpless ) return ui.notifications.warn(R("helpless"));
  if ( s.conditionPersistent ) return ui.notifications.warn(R("persistent"));
  if ( s.rules?.has("cannotRecover") ) return ui.notifications.warn(R("barred", { name: actor.name }));
  const entry = turnOf(actor);
  // Out of a fight there is time enough.
  if ( !entry ) {
    await actor.update({ "system.condition": s.condition - 1 });
    fire(actor, "recovered");
    return say(actor, R("done", { name: actor.name }));
  }
  if ( !entry.isOwner ) return;
  // A leader and followers recover together, on the same three swift actions.
  if ( await joinDeed(actor, "recover") ) { await actor.update({ "system.condition": s.condition - 1 }); fire(actor, "recovered"); return say(actor, R("done", { name: actor.name })); }
  const pool = entry.getFlag(ID, "actions") ?? freshActions({ surprise: !!entry.parent.getFlag(ID, "surprise"), quick: !!entry.actor?.system.rules?.has("surprisingQuick") });
  // How many it takes this one (Shake It Off: one fewer).
  const of = Math.max(1, RECOVER_SWIFTS - (s.modifiers?.totals?.["recover.swift"] ?? 0));
  // A Force Point in place of one of the three, for one who may.
  let had = entry.getFlag(ID, "recover") ?? null;
  if ( (s.modifiers?.totals?.["recover.less"] > 0) && !had?.eased && ((s.forcePoints?.value ?? 0) > 0)
    && (await foundry.applications.api.DialogV2.confirm({ window: { title: actor.name }, rejectClose: false, content: `<p>${R("lessAsk")}</p>` })) ) {
    const { spendForcePoint } = await import("./forcepoints.mjs");
    if ( await spendForcePoint(actor) ) had = { count: (((had?.round ?? -9) >= entry.parent.round - 1) ? had.count : 0) + 1, round: entry.parent.round, eased: true };
  }
  // Something on it lets only so many swift actions a turn go to recovering (a weapon made to prolong pain): what went in this round counts against that.
  const most = s.modifiers?.totals?.["recover.most"] ?? 0, gone = (had?.round === entry.parent.round) ? (had.now ?? 0) : 0;
  const step = recoverProgress(had, entry.parent.round, (most > 0) ? Math.max(0, Math.min(swiftsLeft(pool), most - gone)) : swiftsLeft(pool), of);
  if ( !step.spend && !step.done ) return ui.notifications.warn(R((most > 0) && (gone >= most) ? "noMore" : "noSwift", { n: most }));
  await entry.update({ [`flags.${ID}.actions`]: noted(pool, spendAction(pool, "swift", step.spend).pool, game.i18n.localize("SAGA.Follower.recover")),
    [`flags.${ID}.recover`]: step.done ? null : { count: step.count, round: entry.parent.round, now: gone + step.spend, ...(had?.eased ? { eased: true } : {}) } });
  if ( !step.done ) return say(actor, R("progress", { name: actor.name, count: step.count, of }));
  await shareDeed(actor, "recover");
  await actor.update({ "system.condition": s.condition - 1 });
  fire(actor, "recovered");
  return say(actor, R("done", { name: actor.name }));
}

/** The update that makes a creature's condition persistent, for a cause by name. */
export const persistentFor = (actor, why) => ({ "system.conditionPersistent": true,
  "system.persistentFrom": [...new Set([...(actor.system.persistentFrom ?? []), ...(why ? [why] : [])])] });
/** The update that ends one cause of it (or all): it stays persistent while another cause holds. */
export const persistentEnds = (actor, why = "") => { const left = why ? (actor.system.persistentFrom ?? []).filter(x => x !== why) : [];
  return { "system.persistentFrom": left, "system.conditionPersistent": left.length > 0 }; };

/** The Constitution check an unconscious creature makes after a minute, and each hour after a failure. */
export async function tryToWake(actor) {
  const s = actor.system;
  if ( !s.helpless ) return;
  // A disabled droid does not come round by itself: it is repaired.
  if ( s.hasDroidSystems ) return ui.notifications.info("SAGA.Droid.needsRepair", { localize: true });
  const now = game.time.worldTime;
  const due = (s.downAt ?? null) === null ? now : s.downAt + (s.wakeTries ? WAKE_AGAIN : WAKE_AFTER);
  if ( now < due ) {
    const sure = await foundry.applications.api.DialogV2.confirm({
      window: { title: R("wakeTitle") },
      content: `<p>${escape(R(s.wakeTries ? "tooSoonHour" : "tooSoonMinute", { left: Math.ceil((due - now) / (s.wakeTries ? 60 : 6)) }))}</p>`, rejectClose: false });
    if ( !sure ) return;
  }
  // A Constitution check: the die and the modifier, no level (Core Rulebook, Combat: falling to 0 hit points).
  const mod = s.noConstitution ? 0 : s.abilities.con.mod;
  const roll = await new foundry.dice.Roll("1d20 + @mod", { mod }).evaluate();
  const natural = roll.dice[0].results[0].result;
  // Knocked out by stun damage, a creature that fails badly just stays unconscious.
  const rolled = wakeOutcome({ total: roll.total, natural });
  const outcome = ((rolled === "dead") && (s.downBy === "stun")) ? "sleep" : rolled;
  await roll.toMessage({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }),
    flavor: `${escape(R("wakeCheck", { dc: WAKE_DC }))}<p class="saga-banner">${escape(R(`outcome.${outcome}`, { name: actor.name, hp: s.level }))}</p>` });
  if ( outcome === "wake" ) {
    // Hit points going up from 0 is what brings them round: see wakeOnHealing.
    return actor.update({ "system.hp.value": Math.min(s.hp.max, Math.max(1, s.level)), "system.wakeTries": 0 });
  }
  if ( outcome === "sleep" ) return actor.update({ ...persistentFor(actor, R("persistentWake")), "system.wakeTries": (s.wakeTries ?? 0) + 1, "system.downAt": now });
  await actor.update(persistentFor(actor, R("persistentWake")));
  if ( !actor.statuses.has("dead") ) await actor.toggleStatusEffect("dead", { active: true, overlay: true });
}

/** Recharging a shield: three swift actions and a DC 20 check, to bring it 5 points back toward its rating. */
export const RECHARGE_DC = 20;

/** The shield a creature could recharge: one that is on and below its rating. */
export function rechargeable(actor) {
  return [...(actor.itemTypes.armor ?? []), ...(actor.itemTypes.droidSystem ?? [])].find(item => (item.system.shieldRating > 0) && item.system.active && (item.system.shieldCurrent < item.system.shieldRating)) ?? null;
}

/** A droid recharges its own shield with Endurance; anyone else works on the device with Mechanics. */
export async function rechargeShield(actor) {
  const shield = rechargeable(actor);
  if ( !shield ) return;
  const entry = turnOf(actor);
  if ( entry ) {
    if ( !entry.isOwner ) return;
    const pool = entry.getFlag(ID, "actions") ?? freshActions({ surprise: !!entry.parent.getFlag(ID, "surprise"), quick: !!entry.actor?.system.rules?.has("surprisingQuick") });
    const step = recoverProgress(entry.getFlag(ID, "recharge") ?? null, entry.parent.round, swiftsLeft(pool));
    if ( !step.spend ) return ui.notifications.warn(R("noSwift"));
    await entry.update({ [`flags.${ID}.actions`]: noted(pool, spendAction(pool, "swift", step.spend).pool, game.i18n.localize("SAGA.Follower.recover")),
      [`flags.${ID}.recharge`]: step.done ? null : { count: step.count, round: entry.parent.round } });
    if ( !step.done ) return say(actor, R("rechargeProgress", { name: actor.name, count: step.count, of: RECOVER_SWIFTS }));
  }
  const skill = actor.system.hasDroidSystems ? "endurance" : "mechanics";
  const roll = await new foundry.dice.Roll("1d20 + @mod", { mod: actor.system.skills[skill].total }).evaluate();
  const ok = roll.total >= RECHARGE_DC;
  const rating = Math.min(shield.system.shieldRating, shield.system.shieldCurrent + 5);
  await roll.toMessage({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }),
    flavor: `${escape(R("rechargeCheck", { skill: game.i18n.localize(`SAGA.Skill.${skill}`), dc: RECHARGE_DC }))}<p class="saga-banner">${escape(R(ok ? "recharged" : "rechargeFailed", { name: shield.name, rating }))}</p>` });
  if ( ok ) await shield.update({ "system.shieldCurrent": rating });
}

/** Eight hours of rest. */
export async function restEightHours(actor) {
  const s = actor.system;
  const now = game.time.worldTime;
  const sinceLast = (s.lastRest ?? null) === null ? null : now - s.lastRest;
  const content = `<div class="saga-roll-dialog"><p class="hint">${escape(R("restHint", { level: s.level }))}</p>
    ${s.conditionPersistent ? `<label class="saga-tick"><input type="checkbox" name="clears" checked><span>${escape(R("restClears"))}<small>${escape(R("restClearsHint"))}</small></span></label>` : ""}
    ${(sinceLast !== null) && (sinceLast < DAY) ? `<p class="hint">${escape(R("restTooSoon"))}</p>` : ""}</div>`;
  const picked = await foundry.applications.api.DialogV2.prompt({
    window: { title: R("restTitle"), icon: "fa-solid fa-bed" }, classes: ["saga", "saga-roll-window"], position: { width: 400 }, content,
    ok: { label: R("restButton"), callback: (event, button) => new foundry.applications.ux.FormDataExtended(button.form).object }, rejectClose: false });
  if ( !picked ) return;
  const out = restOutcome({ hp: s.hp.value, hpMax: s.hp.max, level: s.level, condition: s.condition, persistent: !!s.conditionPersistent, clears: !!picked.clears, sinceLast, double: !!s.rules?.has("doubleNaturalHealing"), living: !s.hasDroidSystems && !(s.rules?.has("repairedOnly") && !s.rules.has("forceRepair")) });
  await actor.update({ "system.hp.value": out.hp, "system.condition": out.condition, "system.conditionPersistent": out.persistent,
    ...(out.healed ? { "system.lastRest": now } : {}) });
  return say(actor, R(out.persistent ? "restBlocked" : "rested", { name: actor.name, healed: out.healed }));
}

/**
 * Healing an unconscious creature brings it round: it moves one step up the track and can get up, prone.
 * Called from the actor's data when its hit points change.
 * @param {object} system    The actor's data now
 * @param {object} changes   The update being made (may be added to)
 */
export function wakeOnHealing(system, changes) {
  const hp = changes.system?.hp?.value;
  const bottom = SAGA.conditionTrack.length - 1;
  if ( (typeof hp !== "number") || (hp <= 0) || (system.hp.value > 0) || (system.condition !== bottom) ) return;
  if ( changes.system.condition === undefined ) changes.system.condition = bottom - 1;
}

/** A creature just killed spends a Force Point to live: unconscious at 0 hit points instead. */
export async function avoidDeath(actor) {
  if ( !actor?.isOwner ) return ui.notifications.warn("SAGA.Roll.notYours", { localize: true });
  if ( !actor.statuses.has("dead") ) return;
  // A follower has no Force Points: its leader spends one for it.
  if ( !(await spendForcePoint(leaderOf(actor) ?? actor, { ask: false })) ) return;
  await actor.toggleStatusEffect("dead", { active: false });
  if ( !actor.statuses.has("unconscious") ) await actor.toggleStatusEffect("unconscious", { active: true });
  const saver = leaderOf(actor);
  return say(actor, saver ? game.i18n.format("SAGA.Follower.savedWithForce", { name: actor.name, leader: saver.name }) : game.i18n.format("SAGA.Force.didDeath", { name: actor.name }));
}

/** When a creature is no longer at the bottom of the track, it is no longer unconscious. Run by the GM's client. */
export function registerRecovery() {
  SAGA.options ??= {};
  for ( const key of ["multipleSecondWinds", "edgeOfExhaustion", "groupInitiative", "maiming", "proneTotalCover", "sacrificialAppendage", "droidQuirks", "saberLock", "droidReactivation", "droidSalvage", "heirloomItems"] ) {
    game.settings.register(ID, key, {
      name: `SAGA.Settings.${key}.name`, hint: `SAGA.Settings.${key}.hint`, scope: "world", config: true, type: Boolean, default: false,
      onChange: value => { SAGA.options[key] = !!value; for ( const actor of (game.actors ?? []) ) { actor.reset(); actor.sheet?.rendered && actor.sheet.render(); } }
    });
    SAGA.options[key] = !!game.settings.get(ID, key);
  }
  Hooks.on("renderChatMessageHTML", (message, html) => {
    // What a note of damage offers the creature hurt (to live, to give a limb, to hold on to a power) is its owner's to press: nobody else is shown it.
    const hurt = fromUuidSync(message.flags?.[ID]?.undo?.actor ?? message.flags?.[ID]?.avoidDeath?.actor ?? "");
    if ( hurt && !hurt.isOwner ) for ( const b of html.querySelectorAll("[data-saga-avoid-death], [data-saga-sacrifice], [data-saga-hold-on]") ) { const box = b.closest(".saga-card-buttons"); b.remove(); if ( box && !box.children.length ) box.remove(); }
    const offer = message.flags?.[ID]?.avoidDeath;
    if ( !offer ) return;
    for ( const button of html.querySelectorAll("[data-saga-avoid-death]") ) {
      const actor = fromUuidSync(offer.actor);
      if ( !actor?.statuses.has("dead") ) { button.disabled = true; continue; }
      button.addEventListener("click", () => avoidDeath(actor));
    }
  });
  // Persistent no more (by hand, a rest, a repair): no cause is left holding it.
  Hooks.on("preUpdateActor", (actor, changes) => {
    if ( (foundry.utils.getProperty(changes, "system.conditionPersistent") === false) && (foundry.utils.getProperty(changes, "system.persistentFrom") === undefined) && actor.system.persistentFrom?.length ) foundry.utils.setProperty(changes, "system.persistentFrom", []);
  });
  // An unconscious creature's minute (or hour) is up: whoever runs it is asked to roll.
  Hooks.on("updateWorldTime", async (now, delta) => {
    if ( !game.users.activeGM?.isSelf || !(delta > 0) ) return;
    const was = now - delta, who = new Set([...game.actors, ...(canvas?.scene?.tokens ?? []).filter(t => !t.actorLink && t.actor).map(t => t.actor)]);
    for ( const actor of who ) {
      const s = actor.system;
      if ( !s?.helpless || s.hasDroidSystems || actor.statuses?.has("dead") || ((s.downAt ?? null) === null) ) continue;
      const due = s.downAt + (s.wakeTries ? WAKE_AGAIN : WAKE_AFTER);
      if ( (now < due) || (was >= due) ) continue;
      const owners = game.users.filter(u => actor.testUserPermission(u, "OWNER")).map(u => u.id);
      await foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), whisper: owners,
        content: `<div class="saga-effect-card"><p>${escape(R("wakeDue", { name: actor.name }))}</p><button type="button" data-saga-wake>${escape(R("wake"))}</button></div>`,
        flags: { [ID]: { wake: actor.uuid } } });
    }
  });
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const uuid = message.flags?.[ID]?.wake;
    if ( !uuid ) return;
    const actor = fromUuidSync(uuid);
    for ( const button of html.querySelectorAll("[data-saga-wake]") ) {
      if ( !actor?.isOwner || !actor.system.helpless ) { button.disabled = true; continue; }
      button.addEventListener("click", () => tryToWake(actor));
    }
  });
  // Fighting defensively: an attack made after all brings the bonus down to what it is with attacks.
  Hooks.on("createChatMessage", async message => {
    const r = message.flags?.[ID]?.roll;
    if ( (r?.verdict?.kind !== "attack") || !r.actor ) return;
    const actor = fromUuidSync(r.actor), e = actor?.isOwner ? actor.effects.find(x => x.flags?.[ID]?.defending === "total") : null;
    if ( !e || (game.user.id !== message.author?.id) ) return;
    const rule = SAGA.fightDefensively.attacks, trained = !!actor.system.skills?.acrobatics?.trained;
    const mods = (e.flags[ID].modifiers ?? []).map(m => (m.target === "defense.reflex") ? { ...m, value: trained ? rule.trained : rule.reflex } : m);
    await e.update({ name: game.i18n.localize("SAGA.Follower.defending"), [`flags.${ID}.modifiers`]: mods, [`flags.${ID}.defending`]: true });
  });
  Hooks.on("updateActor", async (actor, changed) => {
    if ( !game.users.activeGM?.isSelf || (changed.system?.condition === undefined) ) return;
    const bottom = SAGA.conditionTrack.length - 1;
    if ( (actor.system.condition < bottom) && actor.statuses.has("unconscious") ) await actor.toggleStatusEffect("unconscious", { active: false });
  });
}
