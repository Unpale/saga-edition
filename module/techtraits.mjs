/**
 * What is done with the special traits a Tech Specialist gives a thing once they are on it: another put in the place of one for
 * an encounter (Hasty Modification), and two on one signature device, one of them working at a time.
 *
 * A trait is an ordinary upgrade fitted to the thing, one of the "alone" set below. What it changed on the thing is kept on it
 * as an undo (upgrades.mjs), so it can be switched off, switched on and taken away. A thing whose numbers were changed by hand,
 * without such an upgrade, has no trait here and is left as it is.
 */
import { relay, onRelay } from "./relay.mjs";

const ID = "saga-edition";
const T = (key, data) => data ? game.i18n.format(`SAGA.Upgrade.trait.${key}`, data) : game.i18n.localize(`SAGA.Upgrade.trait.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const TYPES = ["weapon", "armor", "equipment"];

/** The set a trait belongs to, and what a second one on a signature device takes. */
export const TRAIT = { set: "modification", secondDc: 30, rules: ["techSpecialist", "superiorTech"] };

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** Whether an upgrade is such a trait. */
export const isTrait = u => TRAIT.rules.includes(u?.needsRule ?? "");

/** What fitting this one to a signature device takes: its DC, whether it may be taken at 10, and whether it is the second. */
export function signatureNeed(u, dc, { signature = false, others = [] } = {}) {
  const mine = !!signature && (u.alone === TRAIT.set), second = mine && others.some(x => x.alone === TRAIT.set);
  return { dc: second ? Math.max(dc, TRAIT.secondDc) : dc, take10: mine, second };
}

/** Of the traits on a device: the one that works, and the one a switch would bring in. */
export function turnTo(traits) {
  const at = traits.findIndex(t => !t.off);
  return { now: traits[at] ?? null, next: (traits.length < 2) && (at === 0) ? null : traits[(at + 1) % traits.length] ?? null };
}

/* -------------------------------------------- */

const own = actor => TYPES.flatMap(type => actor?.itemTypes?.[type] ?? []).filter(i => !i.system.natural);
/** The traits on an item; "set" leaves out what sits beside them (a further slot). */
export const traitsOn = (item, { set = false } = {}) => (item?.parent?.items ?? []).filter(u => (u.type === "upgrade") && (u.system.fittedTo === item.id) && isTrait(u.system) && (!set || (u.system.alone === TRAIT.set)));

/** What the sheet shows on a signature device with more than one: the trait working now, and the next. */
export function traitView(item) {
  if ( !item.system.signature ) return null;
  const traits = traitsOn(item, { set: true }).map(u => ({ name: u.name, off: !!u.system.off })), turn = turnTo(traits);
  return (traits.length > 1) ? { now: turn.now?.name ?? T("none"), next: turn.next?.name ?? "" } : null;
}

const say = (actor, text) => foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), content: `<p>${esc(text)}</p>` });

/** What a trait changed goes back; the trait stays on the device, not working. */
async function turnOff(host, u) {
  const { alterResets } = await import("./upgrades.mjs"), back = { ...(u.getFlag(ID, "undo") ?? {}), ...alterResets(u.system.toObject().alters ?? []) };
  if ( Object.keys(back).length ) await host.update(back);
  await u.update({ "system.off": true, [`flags.${ID}.undo`]: new foundry.data.operators.ForcedDeletion() });
}
async function turnOn(host, u) {
  const { hostChange } = await import("./upgrades.mjs"), change = hostChange(u.system, host.type, host.system);
  if ( Object.keys(change.set).length ) await host.update(change.set);
  await u.update({ "system.off": false, [`flags.${ID}.undo`]: change.undo });
}

/** One trait works at a time: the others on a device are switched off. */
export async function onlyThis(host, keep = null) {
  for ( const u of traitsOn(host, { set: true }) ) if ( (u !== keep) && !u.system.off ) await turnOff(host, u);
}

/** Traits taken away for good, with what they changed. */
async function strip(host, traits) {
  for ( const u of traits ) if ( !u.system.off ) await turnOff(host, u);
  if ( traits.length ) await host.parent.deleteEmbeddedDocuments("Item", traits.map(u => u.id), { sagaUndone: true });
}

/** Switch a signature device to its other trait. */
export async function switchTrait(actor, item) {
  const traits = traitsOn(item, { set: true }), { now, next } = turnTo(traits.map(u => ({ u, off: !!u.system.off })));
  if ( !item.isOwner || !next ) return;
  const { takeAction } = await import("./turn.mjs");
  if ( !(await takeAction(actor, "swift", { what: `${item.name}: ${next.u.name}` })) ) return;
  if ( now ) await onlyThis(item);
  await turnOn(item, next.u);
  return say(actor, T("switched", { item: item.name, trait: next.u.name }));
}

const pick = async (list, title) => {
  const { pickFrom } = await import("./picker.mjs");
  return pickFrom(list, { title });
};
const cards = items => items.map(i => ({ id: i.id, name: i.name, img: i.img, words: traitsOn(i).map(u => u.name).join(", ") }));

/** Name one's signature device. The one before it goes back to being like any other: its second trait is gone. */
export async function designate(actor, feat) {
  const list = own(actor).filter(i => !i.system.signature);
  if ( !list.length ) return ui.notifications.warn(T("noGear", { name: actor.name }));
  const got = await pick(cards(list), feat.name), item = got ? actor.items.get(got.id) : null;
  if ( !item ) return;
  const before = own(actor).filter(i => i.system.signature), losing = before.flatMap(i => traitsOn(i, { set: true }).filter(u => u.system.off));
  if ( losing.length && !(await foundry.applications.api.DialogV2.confirm({ window: { title: feat.name }, rejectClose: false, content: `<p>${esc(T("loses", { item: before.map(i => i.name).join(", "), traits: losing.map(u => u.name).join(", ") }))}</p>` })) ) return;
  for ( const i of before ) { await strip(i, traitsOn(i, { set: true }).filter(u => u.system.off)); await i.update({ "system.signature": false }); }
  await item.update({ "system.signature": true });
  return say(actor, T("designated", { name: actor.name, item: item.name }));
}

/** The traits of the compendium this character can give a thing. */
async function catalogFor(actor, host, { set = true } = {}) {
  const { fits, unfitFor } = await import("./upgrades.mjs"), docs = await game.packs.get(`${ID}.upgrades`)?.getDocuments() ?? [];
  const on = new Set(traitsOn(host).map(u => u.name.trim().toLowerCase()));
  return docs.filter(u => (u.type === "upgrade") && isTrait(u.system) && (!set || (u.system.alone === TRAIT.set)) && (actor.system.rules?.has(u.system.needsRule) || game.user.isGM) && fits(u.system.kind, host.type) && !on.has(u.name.trim().toLowerCase()) && !unfitFor(u.system, host).length);
}

/** Fit a trait out of the compendium at once: the check has been made. */
async function put(actor, host, doc) {
  const { fitUpgrade } = await import("./upgrades.mjs"), data = doc.toObject();
  delete data._id;
  const [made] = await actor.createEmbeddedDocuments("Item", [data]), went = await fitUpgrade(actor, made, host.id, { byHand: true, quiet: true });
  if ( went !== true ) { await made.delete(); return null; }
  return made;
}

/**
 * What a skill use that works on traits is about, asked before it is rolled.
 * @returns {Promise<{dc: number|null, price: number, done: Function}|null>}  done(success) does what came of it
 */
export async function planTrait(actor, use) {
  return (use.traitWork === "swap") ? planSwap(actor, use) : planFit(actor, use);
}

/** Another trait in the place of one: until the encounter is over, and then the device has none. */
async function planSwap(actor, use) {
  // A droid or a craft targeted, with a trait of its own.
  const machine = [...(game.user.targets ?? [])].map(t => t.actor).find(a => a?.getFlag(ID, "trait"));
  if ( machine ) {
    const { traitsFor } = await import("./yard.mjs"), had = machine.getFlag(ID, "trait"), named = t => game.i18n.localize(`SAGA.Yard.trait.${t}`);
    const got = await pick(traitsFor(machine).filter(t => t !== had).map(t => ({ id: t, name: named(t), img: machine.img, words: "" })), T("swapFor", { trait: named(had) }));
    return !got ? null : { dc: null, price: 0, done: async ok => {
      if ( !ok ) return;
      await relay("hastyTrait", { actor: machine.uuid, trait: got.id });
      return say(actor, T("swapped", { item: machine.name, old: named(had), trait: named(got.id) }));
    } };
  }
  const hosts = own(actor).filter(i => traitsOn(i, { set: true }).length);
  if ( !hosts.length ) return void ui.notifications.warn(T("noTraits", { name: actor.name }));
  const host = (hosts.length === 1) ? hosts[0] : actor.items.get((await pick(cards(hosts), use.name))?.id);
  if ( !host ) return null;
  const on = traitsOn(host, { set: true }), old = (on.length === 1) ? on[0] : actor.items.get((await pick(on.map(u => ({ id: u.id, name: u.name, img: u.img, words: "" })), T("swapWhich", { item: host.name })))?.id);
  if ( !old ) return null;
  const docs = await catalogFor(actor, host);
  if ( !docs.length ) return void ui.notifications.warn(T("noOther", { item: host.name }));
  const got = await pick(docs.map(u => ({ id: u.id, name: u.name, img: u.img, words: "" })), T("swapFor", { trait: old.name }));
  if ( !got ) return null;
  return { dc: null, price: 0, done: async ok => {
    if ( !ok ) return;
    await strip(host, [old]);
    const made = await put(actor, host, docs.find(u => u.id === got.id));
    if ( !made ) return;
    await host.setFlag(ID, "hasty", true);
    return say(actor, T("swapped", { item: host.name, old: old.name, trait: made.name }));
  } };
}

/** A trait more for the signature device: paid for as any other, harder to fit when it is the second. */
async function planFit(actor, use) {
  const host = own(actor).find(i => i.system.signature);
  if ( !host ) return void ui.notifications.warn(T("noSignature", { name: actor.name }));
  if ( traitsOn(host, { set: true }).length > 1 ) return void ui.notifications.warn(T("full", { item: host.name }));
  const { priceOf } = await import("./workshop.mjs"), docs = await catalogFor(actor, host);
  if ( !docs.length ) return void ui.notifications.warn(T("noOther", { item: host.name }));
  const price = u => priceOf(u.system, host.system.cost ?? 0), { creditText } = await import("./config.mjs");
  const got = await pick(docs.map(u => ({ id: u.id, name: u.name, img: u.img, words: creditText(price(u).toLocaleString(game.i18n.lang)) })), T("fitWhich", { item: host.name }));
  if ( !got ) return null;
  const doc = docs.find(u => u.id === got.id), cost = price(doc), have = actor.system.credits ?? 0;
  if ( cost > have ) { ui.notifications.warn(T("tooDear", { trait: doc.name, price: cost.toLocaleString(game.i18n.lang) })); if ( !game.user.isGM ) return null; }
  return { dc: signatureNeed(doc.system, doc.system.fitDc, { signature: true, others: traitsOn(host).map(u => u.system) }).dc, price: cost, done: async ok => {
    if ( !ok ) return;
    const made = await put(actor, host, doc);
    if ( made ) return say(actor, T("fitted", { item: host.name, trait: made.name }));
  } };
}

/** Called once, at init. */
export function registerTechTraits() {
  onRelay("hastyTrait", async ({ actor, trait }) => {
    const it = await fromUuid(actor), { giveTrait } = await import("./yard.mjs"), had = it?.getFlag(ID, "trait");
    if ( !had ) return;
    await giveTrait(it, had, true); await giveTrait(it, trait);
    await it.setFlag(ID, "hasty", true);
  });
  // The encounter is over: what was modified in haste has none of its traits left.
  Hooks.on("deleteCombat", async combat => {
    if ( !game.users.activeGM?.isSelf ) return;
    for ( const actor of new Set([...game.actors, ...combat.combatants.map(c => c.actor)].filter(Boolean)) ) {
      if ( actor.flags?.[ID]?.hasty ) {
        const { giveTrait } = await import("./yard.mjs"), had = actor.getFlag(ID, "trait");
        if ( had ) await giveTrait(actor, had, true);
        await actor.unsetFlag(ID, "hasty");
        await say(actor, T("spent", { item: actor.name }));
      }
      for ( const host of actor.items.filter(i => i.flags?.[ID]?.hasty) ) {
        await strip(host, traitsOn(host));
        await host.unsetFlag(ID, "hasty");
        await say(actor, T("spent", { item: host.name }));
      }
    }
  });
}
