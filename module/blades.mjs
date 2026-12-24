/**
 * A lightsaber's blade: lit or not, its colour, and the glow it gives off on the map.
 *
 * Lighting it is a swift action; drawing it lights it for someone proficient with it; putting it out is free, and it goes
 * out when it leaves the hand. One its wielder built can be attuned to them (a Force Point, a full-round action). The glow is worked out each time a token's data is prepared, so nothing is written to the token.
 */
import { SAGA } from "./config.mjs";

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

/** For how many rounds more a blade that was put out cannot be lit. */
export const outFor = item => Math.max(0, Math.ceil(((item?.flags?.[ID]?.outUntil ?? 0) - (game.time?.worldTime ?? 0)) / (CONFIG.time?.roundTime || 6)));

/** Light the blade (a swift action) or put it out (free). */
export async function switchBlade(actor, item) {
  if ( !item?.system.lightsaber ) return;
  if ( item.system.carry !== "held" ) return ui.notifications.warn(B("notInHand", { name: item.name }));
  if ( item.system.lit ) return item.update({ "system.lit": false });
  const wait = outFor(item);
  if ( wait ) { ui.notifications.warn(B("shut", { name: item.name, n: wait })); if ( !game.user.isGM ) return; }
  const { takeAction } = await import("./turn.mjs");
  if ( !(await takeAction(actor, SAGA.blade.action, { what: B("did", { name: item.name }), deed: "handle" })) ) return;
  return item.update({ "system.lit": true });
}

/** Said when something is done with a lightsaber whose blade is out. Nothing is refused. */
export const warnOut = item => { if ( isOut(item) ) ui.notifications.warn(outFor(item) ? B("shut", { name: item.name, n: outFor(item) }) : B("out", { name: item.name })); };

export function registerBlades() {
  Hooks.on("preUpdateItem", (item, change) => {
    const to = foundry.utils.getProperty(change, "system.carry"), from = item.system?.carry;
    if ( !item.system?.lightsaber || !item.actor || !to || (to === from) || foundry.utils.hasProperty(change, "system.lit") ) return;
    if ( to !== "held" ) { if ( item.system.lit ) foundry.utils.setProperty(change, "system.lit", false); }
    // Drawn, not picked up or dug out of a bag.
    else if ( (from === "carried") && !outFor(item) && item.actor.system.weaponProficiencies && proficient(item) ) foundry.utils.setProperty(change, "system.lit", true);
  });
}

const proficient = item => { const known = item.actor.system.weaponProficiencies, low = t => String(t ?? "").trim().toLowerCase(); return known.has(low(item.system.group)) || known.has(low(item.name)); };
