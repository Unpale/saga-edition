/**
 * A lightsaber's blade: lit or not, its colour, and the glow it gives off on the map.
 *
 * Lighting it is a swift action; drawing it lights it for someone proficient with it; putting it out is free, and it goes
 * out when it leaves the hand. Parts of the hilt change that by their own fields (a blade lock, a trap, a hilt lit through the Force), and a
 * crystal may put the blade out on a natural 1 (parts.mjs). One its wielder built can be attuned to them (a Force Point, a full-round action). The glow is worked out each time a token's data is prepared, so nothing is written to the token.
 */
import { SAGA } from "./config.mjs";
import { partsOn, bladeShut, registerParts } from "./parts.mjs";

const ID = "saga-edition";
const B = (key, data) => data ? game.i18n.format(`SAGA.Blade.${key}`, data) : game.i18n.localize(`SAGA.Blade.${key}`);

/** Whether a weapon is a lit lightsaber in someone's hand. */
export const isLit = item => !!item?.system?.lightsaber && !!item.system.lit && (item.system.carry === "held");
/** A lightsaber in hand whose blade is out. */
export const isOut = item => !!item?.system?.lightsaber && !item.system.lit && (item.system.carry === "held");

/**
 * The blade's colour and how far it glows, in squares. The colour picked on the weapon comes first, then its crystal's, then
 * the ordinary one; an upgrade that makes it shine further does so while it is switched on, if it is one that is.
 * @param {object} s            The weapon's fields
 * @param {object[]} upgrades   The fields of the upgrades fitted to it
 * @returns {{key: string, color: string, glow: number}}
 */
export function bladeOf(s, upgrades = []) {
  const { colors, usual, glow } = SAGA.blade;
  const key = [s.bladeColor, ...upgrades.map(u => u.bladeColor), usual].find(k => k && (k in colors));
  return { key, color: colors[key], glow: Math.max(glow, ...upgrades.filter(u => !u.activatable || u.active).map(u => u.bladeGlow ?? 0)) };
}

/** The same, for a weapon a character carries. */
export const bladeView = item => bladeOf(item.system, fittedTo(item).map(u => u.system));
const fittedTo = item => (item.parent?.itemTypes?.upgrade ?? []).filter(u => (u.system.fittedTo === item.id) && !u.system.off);
/** The crystal in a lightsaber: the one upgrade of the set "crystal" on it. */
const crystalOf = item => fittedTo(item).find(u => u.system.alone === "crystal") ?? null;

/** Whether this character is attuned to a lightsaber. */
export const attuned = (actor, item) => !!(item?.system?.lightsaber && item.system.selfBuilt && (!item.system.attunedTo || (item.system.attunedTo === actor?.uuid)));
/** ... and has the ordinary +1 of it: a crystal fitted gives what it gives in place of that. */
export const attunedBonus = (actor, item) => attuned(actor, item) && !crystalOf(item);
/** An heirloom somebody else built, in the hands of one who feels the Force: theirs to attune to, with a day's meditation. */
export const inherits = (actor, item) => !!(item?.system?.lightsaber && item.system.heirloom && (item.system.madeBy !== actor?.uuid) && actor?.system.rules?.has("forceSensitivity"));
/** Whether to offer it: one of their own making, or an heirloom, not attuned yet. */
export const mayAttune = (actor, item) => !!(item?.system?.lightsaber && ((item.system.madeBy && (item.system.madeBy === actor?.uuid)) || inherits(actor, item)) && !attuned(actor, item));

/** Attune to a lightsaber of one's own making: a Force Point and a full-round action. Its crystal's benefit begins with it. */
export async function attune(actor, item) {
  const s = item?.system;
  if ( !s?.lightsaber ) return;
  const heir = inherits(actor, item);
  if ( s.madeBy && (s.madeBy !== actor.uuid) && !heir ) { ui.notifications.warn(B("notMaker", { name: item.name })); if ( !game.user.isGM ) return; }
  if ( (actor.system.forcePoints?.value ?? 0) < 1 ) return ui.notifications.warn("SAGA.Force.none", { localize: true });
  const crystal = crystalOf(item), text = foundry.utils.escapeHTML(crystal ? B("attuneCrystal", { name: item.name, crystal: crystal.name }) : B("attunePlain", { name: item.name }));
  if ( !(await foundry.applications.api.DialogV2.confirm({ window: { title: B("attune") }, rejectClose: false, content: `${heir ? `<p>${B("attuneHeir")}</p>` : ""}<p>${text}</p>` })) ) return;
  const { takeAction } = await import("./turn.mjs"), { spendForcePoint } = await import("./forcepoints.mjs");
  if ( (!heir && !(await takeAction(actor, SAGA.blade.attune, { what: B("attuning", { name: item.name }) }))) || !(await spendForcePoint(actor)) ) return;
  const updates = [{ _id: item.id, "system.selfBuilt": true, "system.attunedTo": actor.uuid,
    // (From then on it counts as theirs in every way: quick modifications, a crystal's benefit.)
    ...(heir ? { "system.madeBy": actor.uuid, "system.madeByName": actor.name } : {}) }];
  if ( heir ) await (await import("./history.mjs")).logHistory(item, B("attunedTo", { name: actor.name }));
  if ( crystal?.system.activatable ) updates.push({ _id: crystal.id, "system.active": true });
  return actor.updateEmbeddedDocuments("Item", updates);
}

/** The lightsaber a crystal is in, when switching the crystal on is attuning to it. */
export const crystalIn = item => { const w = (item?.system?.alone === "crystal") ? item.parent?.items?.get(item.system.fittedTo) : null; return w?.system.lightsaber ? w : null; };

/** The glow of whatever lit blades a creature holds: the one that reaches furthest. Null: none. */
export function glowOf(actor) {
  const lit = (actor?.itemTypes?.weapon ?? []).filter(isLit).map(bladeView);
  return lit.length ? lit.reduce((best, b) => (b.glow > best.glow) ? b : best) : null;
}

/** A token's light, from the blade its creature holds. A stronger light of its own is left as it is. */
export function shineOn(token) {
  const blade = glowOf(token.actor);
  if ( !blade ) return;
  const reach = blade.glow * (token.parent?.grid?.distance ?? 1);
  if ( Math.max(token.light.dim, token.light.bright) >= reach ) return;
  // A faint glow, fading from the token outwards. Only a crystal made to shine lights things up as a lamp does.
  const lamp = blade.glow > SAGA.blade.glow;
  Object.assign(token.light, { dim: reach, bright: lamp ? reach : 0, color: foundry.utils.Color.from(blade.color), alpha: SAGA.blade.strength, luminosity: lamp ? SAGA.blade.brightens * 3 : SAGA.blade.brightens, attenuation: 1, angle: 360 });
}

/** For how many rounds more a blade that was put out cannot be lit: shut down from outside for so long, or put out by its own crystal until its wielder's next turn is over. */
export const outFor = item => Math.max(bladeShut(item), Math.ceil(((item?.flags?.[ID]?.outUntil ?? 0) - (game.time?.worldTime ?? 0)) / (CONFIG.time?.roundTime || 6)), 0);

/** What of a lightsaber's hilt bears on switching it: a blade lock, a trap, a hilt with no switch (parts with those fields). */
const hiltOf = item => { const parts = partsOn(item); return { lock: parts.find(u => u.system.bladeLock) ?? null, trap: parts.find(u => u.system.trapDamage) ?? null, force: parts.find(u => u.system.lightDc > 0) ?? null }; };
/** Whether a blade is locked on: it stays lit out of the hand. */
export const isLocked = item => !!item?.flags?.[ID]?.bladeLocked && hiltOf(item).lock !== null;
/** Whether a creature knows a hilt's trap: its maker, the one attuned to it, and whoever found it. */
export const knowsTrap = (actor, item) => !!actor && ((item.system.madeBy === actor.uuid) || (item.system.attunedTo === actor.uuid) || (item.flags?.[ID]?.trapKnown ?? []).includes(actor.uuid));
const trapOn = (actor, item) => actor.effects.find(e => e.flags?.[ID]?.trapOf === item.id) ?? null;
const said = (actor, text) => foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), content: `<p>${foundry.utils.escapeHTML(text)}</p>` });

/** A check of the one holding it, against a DC: true when made. Null: called off. */
async function hiltCheck(actor, skill, dc, flavor) {
  const { promptCheck } = await import("./rolls.mjs"), sk = actor.system.skills?.[skill];
  const made = await promptCheck(actor, { mod: sk?.total ?? 0, flavor, targets: [`skill.${skill}`, "skill.all"], untrained: !sk?.trained, use: { take10: true, take20: false, resolve: () => ({ dc: { value: dc, label: "" } }) } });
  return made ? ((made.flags?.[ID]?.roll?.total ?? 0) >= dc) : null;
}

/** The trap goes off on whoever lit the blade without disarming it: its damage now, and as each of their turns begins until it is disarmed or the weapon leaves their hand. */
async function trapBites(actor, item, trap) {
  const t = trap.system, roll = await new foundry.dice.Roll(t.trapDamage).evaluate(), { applyDamageTo } = await import("./damage.mjs");
  await said(actor, B("trapBites", { weapon: item.name, name: actor.name, n: roll.total }));
  await applyDamageTo(actor, roll.total, { types: t.trapType ? [t.trapType] : [], from: "", again: { why: trap.name } });
  if ( !trapOn(actor, item) ) await actor.createEmbeddedDocuments("ActiveEffect", [{ name: B("trapEffect", { weapon: item.name }), img: trap.img, origin: trap.uuid,
    flags: { [ID]: { trapOf: item.id, turnDamage: t.trapDamage, turnWhen: "start", turnDamageType: t.trapType || "none", modifiers: [], rules: [] } } }]);
}

/** The GM has whoever holds it look the hilt over: the Perception check that finds a trap and how to disarm it. */
async function lookOver(actor, item, trap) {
  const found = await hiltCheck(actor, "perception", trap?.system.trapDc || 20, B("looking", { name: actor.name }));
  if ( found === null ) return;
  if ( found && trap ) await item.setFlag(ID, "trapKnown", [...new Set([...(item.getFlag(ID, "trapKnown") ?? []), actor.uuid])]);
  return foundry.documents.ChatMessage.implementation.create({ whisper: [...game.users.filter(u => u.isGM || actor.testUserPermission(u, "OWNER")).map(u => u.id)], speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }),
    content: `<p>${foundry.utils.escapeHTML(B((found && trap) ? "trapFound" : "nothingFound", { name: actor.name, weapon: item.name }))}</p>` });
}

/**
 * Light the blade (a swift action) or put it out (free). A hilt with more to it asks what is done: a blade lock (a swift action to lock
 * or unlock; a locked blade takes two to put out), a trap (disarmed free as it is lit by one who knows it; it burns anyone else), and
 * a hilt with no switch (a Use the Force check to light it). `free`: lit as part of drawing it.
 */
export async function switchBlade(actor, item, { free = false } = {}) {
  if ( !item?.system.lightsaber ) return;
  if ( item.system.carry !== "held" ) return ui.notifications.warn(B("notInHand", { name: item.name }));
  const { takeAction } = await import("./turn.mjs"), hilt = hiltOf(item), locked = isLocked(item), burning = trapOn(actor, item), knows = knowsTrap(actor, item);
  const ask = async buttons => (buttons.length < 2) ? (buttons[0]?.action ?? "") : foundry.applications.api.DialogV2.wait({ window: { title: item.name, icon: "fa-solid fa-wand-magic-sparkles" }, classes: ["saga", "saga-roll-window"], rejectClose: false,
    content: locked ? `<p class="hint">${foundry.utils.escapeHTML(B("lockedNote"))}</p>` : "", buttons });
  if ( item.system.lit ) {
    const what = await ask([...(locked ? [{ action: "unlock", label: B("unlock") }, { action: "unlockOut", label: B("unlockOut") }] : [{ action: "out", label: B("putOut"), default: true }, ...(hilt.lock ? [{ action: "lock", label: B("lock") }] : [])]),
      ...((burning && knows) ? [{ action: "disarm", label: B("disarmTrap") }] : [])]);
    if ( what === "lock" ) { await takeAction(actor, SAGA.blade.action, { what: B("locking", { name: item.name }), deed: "handle" }); return item.setFlag(ID, "bladeLocked", true); }
    if ( what === "unlock" ) { await takeAction(actor, SAGA.blade.action, { what: B("unlocking", { name: item.name }), deed: "handle" }); return item.setFlag(ID, "bladeLocked", false); }
    if ( what === "unlockOut" ) { await takeAction(actor, SAGA.blade.action, { times: 2, what: B("unlocking", { name: item.name }), deed: "handle" }); return item.update({ "system.lit": false, [`flags.${ID}.bladeLocked`]: false }); }
    if ( what === "disarm" ) { await burning.delete(); return said(actor, B("trapOff", { name: actor.name, weapon: item.name })); }
    return (what === "out") ? item.update({ "system.lit": false }) : null;
  }
  const wait = outFor(item);
  if ( wait ) { ui.notifications.warn(bladeShut(item) ? B("shutTurn", { name: item.name }) : B("shut", { name: item.name, n: wait })); if ( !game.user.isGM ) return; }
  // (Looking a hilt over is the GM's to ask for, of any lightsaber its holder did not make: nothing tells a player there is a reason to.)
  const what = await ask([{ action: "light", label: B((hilt.trap && knows) ? "lightDisarmed" : "light"), default: true },
    ...((game.user.isGM && !knows) ? [{ action: "look", label: `${B("lookOver")} (DC ${hilt.trap?.system.trapDc || 20})` }] : []),
    // (Whoever carried it from the start knows its trap without looking: the GM says so.)
    ...((game.user.isGM && !knows && hilt.trap) ? [{ action: "knows", label: B("knowsTrap", { name: actor.name }) }] : [])]);
  if ( what === "look" ) return lookOver(actor, item, hilt.trap);
  if ( what === "knows" ) return item.setFlag(ID, "trapKnown", [...new Set([...(item.getFlag(ID, "trapKnown") ?? []), actor.uuid])]);
  if ( what !== "light" ) return;
  if ( !free && !(await takeAction(actor, SAGA.blade.action, { what: B("did", { name: item.name }), deed: "handle" })) ) return;
  // A hilt with no switch: lit through the Force, or not at all.
  if ( hilt.force ) {
    const lit = await hiltCheck(actor, SAGA.blade.lightSkill, hilt.force.system.lightDc, B("lightCheck", { name: actor.name, weapon: item.name }));
    if ( !lit ) return (lit === false) ? said(actor, B("lightFails", { weapon: item.name })) : null;
  }
  await item.update({ "system.lit": true });
  if ( hilt.trap && !knows ) await trapBites(actor, item, hilt.trap);
  // (Lit again by one who knows the trap while it still burns them: disarming it is part of lighting the weapon.)
  else if ( hilt.trap && burning ) { await burning.delete(); await said(actor, B("trapOff", { name: actor.name, weapon: item.name })); }
}

/** Said when something is done with a lightsaber whose blade is out. Nothing is refused. */
export const warnOut = item => { if ( isOut(item) ) ui.notifications.warn(outFor(item) ? B("shut", { name: item.name, n: outFor(item) }) : B("out", { name: item.name })); };

export function registerBlades() {
  registerParts();
  Hooks.on("preUpdateItem", (item, change, options) => {
    const to = foundry.utils.getProperty(change, "system.carry"), from = item.system?.carry;
    if ( !item.system?.lightsaber || !item.actor || !to || (to === from) || foundry.utils.hasProperty(change, "system.lit") ) return;
    // (A blade locked on stays lit out of the hand: thrown, dropped, knocked away.)
    if ( to !== "held" ) { if ( item.system.lit && !isLocked(item) ) foundry.utils.setProperty(change, "system.lit", false); }
    // Drawn, not picked up or dug out of a bag.
    // (A hilt with no switch, or a trapped one, is lit through its switch as it is drawn: see the hook below.)
    else if ( (from === "carried") && !outFor(item) && item.actor.system.weaponProficiencies && proficient(item) ) {
      const hilt = hiltOf(item);
      if ( hilt.force || (hilt.trap && !knowsTrap(item.actor, item)) ) options.sagaDrawn = true; else foundry.utils.setProperty(change, "system.lit", true);
    }
  });
  Hooks.on("updateItem", (item, change, options, userId) => { if ( options.sagaDrawn && (userId === game.user.id) && item.actor && !item.system.lit ) switchBlade(item.actor, item, { free: true }); });
  // A trapped hilt burns its wielder: out of that creature's hand (dropped, put away, knocked away, handed over) it burns them no longer.
  // Putting the blade out with the weapon still in hand changes nothing. Done by whoever moved the weapon, or by the GM for one who cannot.
  const letGo = async (actor, item, userId) => {
    const burning = actor ? trapOn(actor, item) : null, mover = game.users.get(userId);
    if ( !burning || !(actor.testUserPermission(mover, "OWNER") ? (userId === game.user.id) : game.users.activeGM?.isSelf) ) return;
    await burning.delete();
    return said(actor, B("trapLetGo", { name: actor.name, weapon: item.name }));
  };
  Hooks.on("updateItem", (item, change, options, userId) => { if ( item.system?.lightsaber && foundry.utils.hasProperty(change, "system.carry") && (item.system.carry !== "held") ) letGo(item.actor, item, userId); });
  Hooks.on("deleteItem", (item, options, userId) => { if ( item.system?.lightsaber && item.actor ) letGo(item.actor, item, userId); });
}

const proficient = item => { const known = item.actor.system.weaponProficiencies, low = t => String(t ?? "").trim().toLowerCase(); return known.has(low(item.system.group)) || known.has(low(item.name)); };
