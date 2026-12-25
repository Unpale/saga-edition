/**
 * A hypoinjector and its doses.
 *
 *     A hypoinjector wristband holds up to eight doses of vaccines, antidotes or other medication and gives its wearer the right one by
 *     itself; putting a dose in is a standard action (four rounds fill it).
 *
 * Something that holds doses says how many (equipment field `holdsDoses`); a dose is equipment marked `dose`. What is loaded are real
 * things of the wearer's, stowed in the injector (carry "stowed", container: the injector), one to an item. The injector's Use shows what
 * it holds: a dose chosen is given (its own effect, used as the dose itself would be, with no action: the injector does it) and is used
 * up; a dose carried is chosen by search and loaded.
 */

import { SAGA } from "./config.mjs";

const ID = "saga-edition";
const D = (key, data) => data ? game.i18n.format(`SAGA.Dose.${key}`, data) : game.i18n.localize(`SAGA.Dose.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** What an injector holds: the doses stowed in it. items: [{ id, type, system }] */
export const loadedIn = (items, injectorId) => [...(items ?? [])].filter(i => (i.type === "equipment") && (i.system.carry === "stowed") && (i.system.container === injectorId) && ((i.system.quantity ?? 1) > 0));

/** The doses of a creature's that could be loaded: marked as a dose, some left, and not in an injector already. */
export const loadable = (items, injectorIds = []) => [...(items ?? [])].filter(i => (i.type === "equipment") && !!i.system.dose && ((i.system.quantity ?? 1) > 0) && !((i.system.carry === "stowed") && injectorIds.includes(i.system.container)) && (i.system.carry !== "dropped"));

/** How many more an injector takes. */
export const roomIn = (holds, loaded) => Math.max(0, (holds ?? 0) - loaded.reduce((n, i) => n + (i.system.quantity ?? 1), 0));

/* -------------------------------------------- */

const say = (actor, text) => foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), content: `<div class="saga-effect-card"><p>${esc(text)}</p></div>` });

/** Put one dose of a carried stack into the injector: a standard action in a fight. */
async function load(actor, injector) {
  const injectors = actor.items.filter(i => (i.system.holdsDoses ?? 0) > 0).map(i => i.id), list = loadable(actor.items, injectors);
  if ( !roomIn(injector.system.holdsDoses, loadedIn(actor.items, injector.id)) ) return void ui.notifications.warn(D("full", { item: injector.name }));
  if ( !list.length ) return void ui.notifications.warn(D("nothing", { name: actor.name }));
  const got = await (await import("./picker.mjs")).pickFrom(list.map(i => ({ id: i.id, name: i.name, img: i.img, words: ((i.system.quantity ?? 1) > 1) ? `\u00d7${i.system.quantity}` : "" })), { title: D("loadWhich", { item: injector.name }) });
  const dose = got ? actor.items.get(got.id) : null;
  if ( !dose ) return;
  const inFight = !!(game.combat?.started && game.combat.combatants.some(c => c.actor === actor));
  if ( inFight && !(await (await import("./turn.mjs")).takeAction(actor, SAGA.doses.loadAction, { what: D("loading", { dose: dose.name }) })) ) return;
  // One of a stack goes in by itself; the last of it goes in as it is.
  if ( (dose.system.quantity ?? 1) > 1 ) {
    const data = dose.toObject(); delete data._id;
    Object.assign(data.system, { quantity: 1, carry: "stowed", container: injector.id });
    await dose.update({ "system.quantity": dose.system.quantity - 1 });
    // (Kept apart from the stack it came from.)
    await actor.createEmbeddedDocuments("Item", [data], { sagaNoStack: true });
  }
  else await dose.update({ "system.carry": "stowed", "system.container": injector.id });
  return say(actor, D("loaded", { name: actor.name, dose: dose.name, item: injector.name }));
}

/** Give a loaded dose: its own effect on whoever wears the injector, and the dose is gone. */
async function inject(actor, injector, dose) {
  await say(actor, D("injects", { item: injector.name, dose: dose.name, name: actor.name }));
  if ( (dose.system.effects ?? []).length ) {
    const { useEffect } = await import("./effects.mjs"), token = actor.token?.object ?? actor.getActiveTokens()[0] ?? null;
    await useEffect(actor, dose, 0, { free: true, tokens: token ? [token] : null });
  }
  if ( actor.items.has(dose.id) ) { if ( (dose.system.quantity ?? 1) > 1 ) await dose.update({ "system.quantity": dose.system.quantity - 1 }); else await dose.delete(); }
}

/** The Use of something that holds doses: what is in it, to give or to add to. */
export async function useDoses(actor, injector) {
  const holds = injector.system.holdsDoses ?? 0, loaded = loadedIn(actor.items, injector.id), room = roomIn(holds, loaded);
  const content = `<div class="saga-roll-dialog"><p class="headline"><span>${esc(D("holds"))}</span><strong>${holds - room} / ${holds}</strong></p>
    ${loaded.length ? "" : `<p class="hint">${esc(D("empty"))}</p>`}</div>`;
  const buttons = [...loaded.map(i => ({ action: `give:${i.id}`, label: D("give", { dose: i.name }), icon: "fa-solid fa-syringe" })),
    ...(room ? [{ action: "load", label: D("load"), icon: "fa-solid fa-plus" }] : [])];
  if ( !buttons.length ) return void ui.notifications.warn(D("full", { item: injector.name }));
  const picked = await foundry.applications.api.DialogV2.wait({ window: { title: injector.name, icon: "fa-solid fa-syringe" }, classes: ["saga", "saga-roll-window"], position: { width: 400 }, rejectClose: false, content, buttons });
  if ( !picked ) return;
  if ( picked === "load" ) return load(actor, injector);
  const dose = actor.items.get(String(picked).slice(5));
  return dose ? inject(actor, injector, dose) : null;
}

/** Called once, at init. */
export function registerDoses() {
  // An injector that leaves its wearer leaves its doses loose in their gear.
  Hooks.on("deleteItem", async (item, options, userId) => {
    if ( (userId !== game.user.id) || !(item.system?.holdsDoses > 0) || !item.parent?.items ) return;
    const left = loadedIn(item.parent.items, item.id).map(i => ({ _id: i.id, "system.carry": "carried", "system.container": "" }));
    if ( left.length ) await item.parent.updateEmbeddedDocuments("Item", left);
  });
}
