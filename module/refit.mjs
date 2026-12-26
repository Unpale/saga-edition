/**
 * Upgrades that change another weapon of a vehicle: double and quad mounts, fire-links, enhancements, autoblasters,
 * point-defense.
 *
 *   - Such an upgrade is a system of its own on the vehicle. It names the weapon it is on (fittedTo), and what it does is
 *     in its own fields: dice, rounds used, what it may go on, what gains autofire, what it multiplies the price by.
 *   - The weapon's own fields are never written to. What it is with its upgrades is worked out when it is asked for
 *     (armed), so that taking one off leaves the weapon as it was.
 *   - What a ready-made weapon has in its numbers already is said on it (builtIn), so that it is not given twice.
 *
 * The pure parts touch nothing of Foundry.
 */

import { SAGA } from "./config.mjs";

const ID = "saga-edition";
const T = (key, data) => data ? game.i18n.format(`SAGA.Refit.${key}`, data) : game.i18n.localize(`SAGA.Refit.${key}`);
const escape = text => foundry.utils.escapeHTML(String(text ?? ""));

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** Whether a system is an upgrade of another weapon. */
export const isRefit = s => !!s?.refit;
/** Whether a system is a weapon such an upgrade can go on. */
export const isHost = s => (s?.category === "weapon") && !s.refit && !!s.damage && !s.tractor;

const more = (formula, n) => n ? String(formula).replace(/(\d+)d(\d+)/, (all, k, faces) => `${Number(k) + n}d${faces}`) : formula;

/** What a weapon is with its upgrades: only the fields that change, with what one attack uses and whether it has a link to switch. */
export function refitted(w, refits = []) {
  // (A ready-made weapon may have such a link of its own. Two linked for one die more, four for two.)
  const own = w.linkAdds ?? 0;
  const has = kind => refits.some(r => r.refit === kind), canUnlink = (own > 0) || (has("linkSwitch") && has("link")), linked = !(canUnlink && w.linkOff);
  const counted = refits.filter(r => linked || (r.refit !== "link"));
  const out = { damage: w.damage ? more(w.damage, counted.reduce((sum, r) => sum + (r.addsDice ?? 0), (linked ? own : 0) - (w.linkCounted ? own : 0))) : w.damage,
    shotsEach: counted.reduce((n, r) => n * Math.max(1, r.shotsEach ?? 1), Math.max(1, w.shotsEach ?? 1) * ((own && linked) ? 2 * own : 1)), canUnlink, linked };
  if ( !w.neverAutofire && refits.some(r => [...(r.autofireFor ?? [])].includes(w.weaponKind)) ) out.autofire = true;
  // A point-defense weapon has ranges of its own.
  if ( has("pointDefense") ) Object.assign(out, { pointDefense: true, range: "pointDefense", rangesCharacter: "", rangesStarship: "" });
  return out;
}

/** The fewest rounds an attack can use: those of a link that can be switched off are not counted. */
export const leastShots = (w, refits = []) => refitted({ shotsEach: w.shotsEach, linkOff: true }, refits).shotsEach;

/** What a weapon costs with its upgrades: each multiplies the price of the weapon, or adds to it. */
export const refitWorth = (base, refits = []) => Math.round(refits.reduce((n, r) => n * Math.max(1, r.costTimes ?? 1), base) + refits.reduce((n, r) => n + (r.costBase ?? 0), 0));
/** What one more upgrade costs on a weapon that has these. */
export const refitPrice = (r, base, others = []) => refitWorth(base, [...others, r]) - refitWorth(base, others);

/** Why an upgrade does not suit a weapon: "kind", "taken", "noLink", "single", or nothing. */
export function unsuited(r, w, others = []) {
  const built = [...(w.builtIn ?? []), ...(w.pointDefense ? ["pointDefense"] : []), ...others.map(o => o.refit)], fits = [...(r.fits ?? [])];
  if ( fits.length && !fits.includes(w.weaponKind) ) return "kind";
  if ( built.includes(r.refit) ) return "taken";
  if ( (r.refit === "linkSwitch") && !others.some(o => o.refit === "link") ) return "noLink";
  if ( (r.refit === "rapid") ? built.some(k => ["barrels", "link"].includes(k)) : (["barrels", "link"].includes(r.refit) && built.includes("rapid")) ) return "single";
  return "";
}

/** The more restrictive of some availabilities. */
export function strictest(list) {
  const order = ["common", ...SAGA.availabilities], at = a => order.indexOf(String(a ?? "").trim().toLowerCase());
  return list.filter(Boolean).reduce((worst, a) => (at(a) > at(worst)) ? a : worst, "");
}

/* -------------------------------------------- */
/*  On a vehicle                                */
/* -------------------------------------------- */

const systems = vehicle => vehicle?.itemTypes?.vehicleSystem ?? [];
/** The weapon an upgrade is on, if it is still there. */
export const hostOf = item => { const w = isRefit(item?.system) ? item.parent?.items?.get(item.system.fittedTo) : null; return (w && isHost(w.system)) ? w : null; };
/** The upgrades on a weapon. */
export const refitsOn = weapon => (weapon?.id && weapon.parent) ? systems(weapon.parent).filter(i => isRefit(i.system) && (i.system.fittedTo === weapon.id)) : [];
const manyOf = s => Math.max(1, s.quantity ?? 1);
/** How many of a system there are to find room and money for: an upgrade is on every weapon of the system it is on. */
export function countOf(item) {
  if ( !isRefit(item.system) ) return manyOf(item.system);
  const w = hostOf(item)?.system;
  return w ? manyOf(w) * Math.max(1, w.battery ?? 1) : manyOf(item.system);
}
/** What a system on a vehicle costs, for all of them. An upgrade's price is that of the weapon it is on. */
export function systemCost(item, bySize = 1) {
  const s = item.system, w = hostOf(item);
  if ( !isRefit(s) ) return (s.costBase ?? 0) * (s.costBySize ? bySize : 1) * manyOf(s);
  if ( !w ) return s.costBase ?? 0;
  const on = refitsOn(w).map(i => i.system), at = on.indexOf(s);
  return refitPrice(s, w.system.costBase ?? 0, on.slice(0, at)) * countOf(item);
}

/** A weapon's system data as its upgrades make it. Reads like the system itself; nothing is written. */
export function armed(weapon) {
  const w = weapon.system, on = refitsOn(weapon).map(i => i.system), now = refitted(w, on);
  return Object.create(w, Object.fromEntries(Object.entries({ ...now, least: leastShots(w, on) }).map(([key, value]) => [key, { value, enumerable: true }])));
}

/** The weapons of a vehicle an upgrade could go on, as the choice shows them. extra: ones only planned yet, in the same shape. */
export function hostsFor(vehicle, r, { but = "", extra = [], leaving = new Set(), planned = {} } = {}) {
  return [...systems(vehicle).filter(i => isHost(i.system) && !leaving.has(i.id)).map(i => ({ id: i.id, name: i.name, system: i.system, others: refitsOn(i).filter(o => (o.id !== but) && !leaving.has(o.id)).map(o => o.system) })), ...extra].map(h => {
    const others = [...h.others, ...(planned[h.id] ?? [])];
    return { ...h, others, why: unsuited(r, h.system, others) };
  }).sort((a, b) => !!a.why - !!b.why);
}

/** Ask which weapon an upgrade goes on. What does not suit it is said; only the GM may choose it. */
export async function askHost(item, hosts) {
  const r = item.system, gm = game.user.isGM, open = hosts.filter(h => gm || !h.why);
  if ( !open.length ) { ui.notifications.warn(T("noWeapon", { name: item.name })); return ""; }
  const row = h => {
    const was = refitted(h.system, h.others), now = refitted(h.system, [...h.others, r]), times = (h.system.multiplier > 1) ? ` ×${h.system.multiplier}` : "", many = manyOf(h.system) * Math.max(1, h.system.battery ?? 1);
    const price = refitPrice(r, h.system.costBase ?? 0, h.others) * many, legal = strictest([h.system.availability, ...h.others.map(o => o.availability), r.availability]);
    const words = [was.damage !== now.damage ? `${was.damage}${times} → ${now.damage}${times}` : `${now.damage}${times}`, price ? T("price", { price: price.toLocaleString("en-US") }) : "", legal].filter(Boolean).join(" · ");
    return `<label class="saga-pick${h.why ? " is-off" : ""}"><input type="radio" name="host" value="${escape(h.id)}"${h === open[0] ? " checked" : ""}${(h.why && !gm) ? " disabled" : ""}><span><b>${escape(h.name)}${manyOf(h.system) > 1 ? ` ×${h.system.quantity}` : ""}</b><small>${escape(words)}</small>${h.why ? `<small class="overdue">${escape(T(`why.${h.why}`))}</small>` : ""}</span></label>`;
  };
  return (await foundry.applications.api.DialogV2.prompt({ window: { title: T("choose", { name: item.name }), icon: "fa-solid fa-wrench" }, classes: ["saga", "saga-roll-window"], position: { width: 440 }, rejectClose: false,
    content: `<div class="saga-roll-dialog"><div class="saga-picks">${hosts.map(row).join("")}</div></div>`,
    ok: { label: T("fit"), callback: (event, button) => button.form.elements.host?.value ?? "" } })) ?? "";
}

/** Put an upgrade that is aboard on another of the vehicle's weapons, or on none. */
export async function moveRefit(item, hostId) {
  const host = hostId ? hostsFor(item.parent, item.system, { but: item.id }).find(h => h.id === hostId) : null;
  if ( host?.why ) {
    ui.notifications.warn(`${item.name}: ${T(`why.${host.why}`)}`);
    if ( !game.user.isGM ) return null;
  }
  return item.update({ "system.fittedTo": host?.id ?? "" });
}

/** The same weapon under each of its settings: what the attack window offers, and what changing one takes. */
export const switched = (w, picked) => ({
  ...((w.autofire && !w.autofireOnly && (!!picked.autofire !== !!w.autofireOn)) ? { "system.autofireOn": !!picked.autofire } : {}),
  ...((w.canUnlink && (!!picked.link === !!w.linkOff)) ? { "system.linkOff": !picked.link } : {})
});

/** How many rounds an attack uses once these settings are on it. */
export const shotsWith = (weapon, settings = {}) => refitted({ ...plainOf(weapon.system), ...("system.linkOff" in settings ? { linkOff: settings["system.linkOff"] } : {}) }, refitsOn(weapon).map(i => i.system)).shotsEach;
const plainOf = w => ({ damage: w.damage, shotsEach: w.shotsEach, linkOff: w.linkOff, weaponKind: w.weaponKind, linkAdds: w.linkAdds, linkCounted: w.linkCounted });

/** What a fire-link gives and takes, in a few words. */
export function linkWords(weapon) {
  const own = weapon.system.linkAdds, r = own ? { addsDice: own, shotsEach: 2 * own } : refitsOn(weapon).find(i => i.system.refit === "link")?.system;
  return r ? [(r.addsDice === 1) ? T("die") : r.addsDice ? T("dice", { n: r.addsDice }) : "", ((weapon.system.ammoCapacity > 0) && (r.shotsEach > 1)) ? T("rounds", { n: r.shotsEach * Math.max(1, weapon.system.shotsEach ?? 1) }) : ""].filter(Boolean).join(", ") : "";
}
