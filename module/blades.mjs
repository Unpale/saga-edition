/**
 * A lightsaber's blade: lit or not, its colour, and the glow it gives off on the map.
 *
 * Lighting it is a swift action; drawing it lights it for someone proficient with it; putting it out is free, and it goes
 * out when it leaves the hand. The glow is worked out each time a token's data is prepared, so nothing is written to the token.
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
export const bladeView = item => bladeOf(item.system, (item.parent?.itemTypes?.upgrade ?? []).filter(u => (u.system.fittedTo === item.id) && !u.system.off).map(u => u.system));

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
  Object.assign(token.light, { dim: reach, bright: reach / 2, color: foundry.utils.Color.from(blade.color), alpha: SAGA.blade.strength, angle: 360 });
}

/** Light the blade (a swift action) or put it out (free). */
export async function switchBlade(actor, item) {
  if ( !item?.system.lightsaber ) return;
  if ( item.system.carry !== "held" ) return ui.notifications.warn(B("notInHand", { name: item.name }));
  if ( item.system.lit ) return item.update({ "system.lit": false });
  const { takeAction } = await import("./turn.mjs");
  if ( !(await takeAction(actor, SAGA.blade.action, { what: B("did", { name: item.name }), deed: "handle" })) ) return;
  return item.update({ "system.lit": true });
}

/** Said when something is done with a lightsaber whose blade is out. Nothing is refused. */
export const warnOut = item => { if ( isOut(item) ) ui.notifications.warn(B("out", { name: item.name })); };

export function registerBlades() {
  Hooks.on("preUpdateItem", (item, change) => {
    const to = foundry.utils.getProperty(change, "system.carry"), from = item.system?.carry;
    if ( !item.system?.lightsaber || !item.actor || !to || (to === from) || foundry.utils.hasProperty(change, "system.lit") ) return;
    if ( to !== "held" ) { if ( item.system.lit ) foundry.utils.setProperty(change, "system.lit", false); }
    // Drawn, not picked up or dug out of a bag.
    else if ( (from === "carried") && item.actor.system.weaponProficiencies && proficient(item) ) foundry.utils.setProperty(change, "system.lit", true);
  });
}

const proficient = item => { const known = item.actor.system.weaponProficiencies, low = t => String(t ?? "").trim().toLowerCase(); return known.has(low(item.system.group)) || known.has(low(item.name)); };
