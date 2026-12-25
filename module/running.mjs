/**
 * Upgrades that run on an energy cell: a holoshroud, a powered exoskeleton, a shield generator.
 *
 *     An upgrade with a running time ("runs") uses a round of its cell at the start of each of its owner's turns
 *     in combat while it is switched on. With nothing left it switches itself off, and needs a new cell before it
 *     can be switched on again. Out of combat nothing is counted: the time left is a field of the upgrade.
 *     A shield generator has no switch of its own: it runs while the armor's shield is up.
 */
import { followersOf, commandedBy } from "./leading.mjs";

const ID = "saga-edition";
const R = (key, data) => data ? game.i18n.format(`SAGA.Run.${key}`, data) : game.i18n.localize(`SAGA.Run.${key}`);

/** Rounds in a minute. */
export const ROUNDS = 10;

/** How many rounds a full cell runs it. */
export const fullRun = s => Math.max(0, s.runs ?? 0) * ((s.runUnit === "minute") ? ROUNDS : 1);

/** The time left in words: rounds, or minutes for one that is counted in minutes. */
export function runWords(s) {
  const left = s.runLeft ?? 0;
  return (s.runUnit === "minute") ? { left: Math.ceil(left / ROUNDS), of: s.runs ?? 0, unit: "minute" } : { left, of: s.runs ?? 0, unit: "round" };
}

/** Whether an upgrade is running now: fitted, not switched off by a bad removal, and on. */
export function isRunning(actor, upgrade) {
  const s = upgrade.system;
  if ( !(s.runs > 0) || s.off ) return false;
  const host = actor.items.get(s.fittedTo);
  if ( !host ) return false;
  return s.activatable ? !!s.active : ((s.shieldRating > 0) ? !!host.system.active : false);
}

/** The name of what has no power left and so cannot be switched on: the upgrade itself, or the generator of an armor's shield. */
export function noPower(actor, item) {
  const dry = u => (u.system.runs > 0) && !(u.system.runLeft > 0);
  if ( item.type === "upgrade" ) return dry(item) ? item.name : "";
  if ( item.type !== "armor" ) return "";
  return (actor.itemTypes.upgrade ?? []).find(u => (u.system.fittedTo === item.id) && (u.system.shieldRating > 0) && !u.system.off && dry(u))?.name ?? "";
}

/**
 * A new energy cell: one that is carried is used up, and it runs its full time again. With none carried the
 * player is asked, as when a weapon is reloaded with no spare.
 */
export async function newCell(actor, upgrade) {
  const s = upgrade.system, name = String(s.runOn ?? "").trim();
  // A generator on the same item, switched on and with something stored, is drawn on before anything carried.
  const store = actor ? (actor.itemTypes.upgrade ?? []).find(g => (g.id !== upgrade.id) && (g.system.fittedTo === s.fittedTo) && (g.system.stores > 0) && g.system.active && !g.system.off && (g.system.storesLeft > 0)) : null;
  if ( store ) await store.update({ "system.storesLeft": store.system.storesLeft - 1 });
  else if ( name && actor ) {
    const { spareFor } = await import("./ammo.mjs");
    const spare = spareFor(actor.items.contents, name);
    if ( !spare ) {
      const sure = await foundry.applications.api.DialogV2.confirm({ window: { title: R("newCell") }, rejectClose: false,
        content: `<p>${foundry.utils.escapeHTML(R("noSpare", { cell: name, name: upgrade.name }))}</p>` });
      if ( !sure ) return null;
    }
    else await spare.update({ "system.quantity": spare.system.quantity - 1 });
  }
  return upgrade.update({ "system.runLeft": fullRun(s) });
}

/** One use of something that drains its cell each time (a discharge): so many rounds go, and it switches off when spent. */
export async function useCharge(actor, upgrade) {
  const s = upgrade.system;
  if ( !(s.runPerUse > 0) || !isRunning(actor, upgrade) ) return null;
  const left = Math.max(0, (s.runLeft ?? 0) - s.runPerUse);
  await upgrade.update({ "system.runLeft": left, ...((left <= 0) && s.activatable ? { "system.active": false } : {}) });
  return foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }),
    content: `<p>${foundry.utils.escapeHTML(R((left <= 0) ? "usedOut" : "used", { name: upgrade.name, ...runWords({ ...s, runLeft: left }) }))}</p>` });
}

/** A round passes for everything of a character's that is running. */
export async function tickRunning(actor, rounds = 1) {
  for ( const u of (actor?.itemTypes?.upgrade ?? []) ) {
    if ( !isRunning(actor, u) ) continue;
    const s = u.system, left = Math.max(0, (s.runLeft ?? 0) - Math.max(1, rounds));
    if ( left > 0 ) { await u.update({ "system.runLeft": left }); continue; }
    // Its cell is spent: it goes off.
    await u.update({ "system.runLeft": 0, ...(s.activatable ? { "system.active": false } : {}) });
    const host = actor.items.get(s.fittedTo);
    if ( !s.activatable && host ) await host.update({ "system.active": false, "system.shieldCurrent": 0 });
    await foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }),
      content: `<p>${foundry.utils.escapeHTML(R("out", { name: u.name, host: host?.name ?? "" }))}</p>` });
  }
}

/** What the Equipment tab shows: every fitted upgrade with a switch or a running time. */
export function poweredContext(actor) {
  return (actor.itemTypes.upgrade ?? []).filter(u => u.system.fittedTo && actor.items.get(u.system.fittedTo) && (u.system.activatable || (u.system.runs > 0) || (u.system.stores > 0))).map(u => {
    const s = u.system, w = runWords(s);
    return { id: u.id, name: u.name, img: u.img, host: actor.items.get(s.fittedTo).name, canSwitch: !!s.activatable && !s.off, active: !!s.active, running: isRunning(actor, u),
      store: (s.stores > 0) ? R("stored", { left: s.storesLeft ?? 0, of: s.stores }) : "",
      runs: s.runs > 0, empty: (s.runs > 0) && !(s.runLeft > 0), canUse: (s.runPerUse > 0) && isRunning(actor, u), run: (s.runs > 0) ? R(`left.${w.unit}`, w) : "" };
  });
}

/**
 * A day passes: every energy store fills up again. (A unit comes back each hour, and a store holds only a few.)
 */
export async function rechargeStores(units = Infinity) {
  for ( const actor of game.actors ) for ( const u of (actor.itemTypes?.upgrade ?? []) ) {
    if ( (u.system.stores > 0) && ((u.system.storesLeft ?? 0) < u.system.stores) ) await u.update({ "system.storesLeft": Math.min(u.system.stores, (u.system.storesLeft ?? 0) + units) });
  }
}

/** The rounds that go by in a stretch of the world's time, and the whole hours it crosses: pure. */
export const passed = (from, to, round = 6) => ({ rounds: Math.max(0, Math.floor((to - from) / round)), hours: Math.max(0, Math.floor(to / 3600) - Math.floor(from / 3600)) });

/**
 * The world's clock moved on outside a fight: what is running uses its rounds, and goes off when its cell is spent; each
 * whole hour gives an energy store a unit back. (In a fight the turns count instead.) Run by the active GM's client.
 */
export async function timePassed(from, to) {
  const { rounds, hours } = passed(from, to);
  if ( rounds > 0 ) for ( const actor of game.actors ) if ( (actor.itemTypes?.upgrade ?? []).some(u => isRunning(actor, u)) ) await tickRunning(actor, rounds);
  if ( hours > 0 ) await rechargeStores(hours);
}

export function registerRunning() {
  Hooks.on("updateWorldTime", (now, delta) => {
    if ( !(delta > 0) || !game.users.activeGM?.isSelf || game.combats?.some(c => c.started) ) return;
    timePassed(now - delta, now);
  });
  // The start of a turn uses a round of whatever its owner has running. One client does it: the GM's.
  Hooks.on("updateCombat", (combat, changed, options) => {
    if ( !(("turn" in changed) || ("round" in changed)) || (options?.direction === -1) || !combat.started ) return;
    if ( !game.users.activeGM?.isSelf ) return;
    const actor = combat.combatant?.actor;
    for ( const a of [actor, ...followersOf(actor), ...commandedBy(actor, { own: true })] ) if ( a ) tickRunning(a);
  });
}
