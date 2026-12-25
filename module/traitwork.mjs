/**
 * Work on traits that a skill use stands for, beyond what techtraits.mjs does for the gear a character carries.
 *
 *     A droid or a vehicle as its maker's signature device (Signature Device, Scum and Villainy): "a single weapon, suit of armor,
 *     vehicle, or other item". A droid or vehicle is an actor of its own, so the choice is kept on both: the character's flag
 *     `signatureMachine` (the machine's uuid) and the machine's flag `signatureOf`. Such a machine may hold a second Tech Specialist
 *     trait (yard.mjs keeps the working one in its flag `trait`; the one not working is kept here, in `traitSpare`), fitted at DC 30;
 *     one works at a time and the other is brought in with a swift action. Naming another device ends the one before: a carried thing
 *     loses the trait that was not working, a machine its spare one.
 *
 *     The trait a Biotech Specialist gives (Legacy Era Campaign Guide): chosen from the traits marked `biotech` in the upgrades
 *     compendium, paid for and checked as the feat says, and fitted to the thing as the upgrade it is (upgrades.mjs), so what it
 *     changes is on the thing, is shown with it and comes off with it.
 *
 * A skill use reaches this through its field `traitWork` (skilluse.mjs rollUse): "nameMachine" and "switchMachine" roll nothing.
 */
import { useChange } from "./skilluse.mjs";

const ID = "saga-edition";
const T = (key, data) => data ? game.i18n.format(`SAGA.Upgrade.trait.${key}`, data) : game.i18n.localize(`SAGA.Upgrade.trait.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const GEAR = ["weapon", "armor", "equipment"];

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** The traits a signature machine holds: the one that works, and the one that waits. */
export const machineTraits = flags => ({ now: flags?.trait || "", spare: flags?.traitSpare || "" });

/** The DC of a trait for a signature device: a second one is never easier than the feat's own number. */
export const secondNeed = (dc, hasOne, second = 30) => hasOne ? Math.max(dc ?? 0, second) : (dc ?? 0);

/** The traits a machine could still be given: its kind's list, less what it holds. */
export const traitsLeft = (list, flags) => { const h = machineTraits(flags); return list.filter(t => (t !== h.now) && (t !== h.spare)); };

/** The other trait brought in. */
export const turned = flags => { const h = machineTraits(flags); return { now: h.spare, spare: h.now }; };

/** What a trait costs to fit: the upgrade's own price for this thing, halved for one who works at half the cost. */
export const traitPrice = (price, half = false) => half ? Math.ceil(price / 2) : price;

/* -------------------------------------------- */

const say = (actor, text) => foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), content: `<p>${esc(text)}</p>` });
const pick = async (list, title) => (await import("./picker.mjs")).pickFrom(list, { title });
const gearOf = actor => GEAR.flatMap(type => actor?.itemTypes?.[type] ?? []).filter(i => !i.system.natural);

/** The droid or vehicle a character has named their signature device, if it is still there. */
export function signatureMachineOf(actor) {
  const uuid = actor?.getFlag?.(ID, "signatureMachine");
  let it = null;
  try { it = uuid ? fromUuidSync(uuid) : null; } catch { it = null; }
  return (it && (it.getFlag(ID, "signatureOf") === actor.uuid)) ? it : null;
}

/** Whether a machine is this crafter's signature device (for whatever asks whether a check on it may be taken at 10). */
export const isSignatureOf = (crafter, machine) => !!machine && (signatureMachineOf(crafter) === machine);

/** The droids and vehicles a character could name: those whoever plays the character owns (all of them for a GM's own). */
async function machinesFor(actor) {
  const { yardSubject } = await import("./yard.mjs");
  const players = game.users.filter(u => !u.isGM && actor.testUserPermission(u, "OWNER"));
  const theirs = a => players.length ? players.some(u => a.testUserPermission(u, "OWNER")) : true;
  // (What the character built themselves comes first, whoever has it now.)
  const { builderOf } = await import("./yard.mjs"), built = a => builderOf(a).uuid === actor.uuid;
  return game.actors.filter(a => (a !== actor) && yardSubject(a) && a.isOwner && (built(a) || theirs(a))).sort((a, b) => (Number(built(b)) - Number(built(a))) || a.name.localeCompare(b.name));
}

/** What a machine is worth, as the yard reckons a trait's price. */
async function worthOf(machine) {
  const { isVehicle, costOf } = await import("./yard.mjs");
  if ( isVehicle(machine) ) return costOf(machine.system.cost);
  const { droidCost } = await import("./droid.mjs");
  return droidCost((machine.itemTypes.droidSystem ?? []).map(i => ({ name: i.name, ...i.system })), machine.system.size).total;
}

/** A machine is no longer anybody's signature device: the trait that waited is gone. */
async function release(machine) {
  if ( !machine?.isOwner ) return;
  await machine.unsetFlag(ID, "traitSpare");
  await machine.unsetFlag(ID, "signatureOf");
}

/** The carried things that were the signature device are so no more: a trait that was not working goes with it. */
async function releaseGear(actor) {
  const { traitsOn } = await import("./techtraits.mjs");
  for ( const i of gearOf(actor).filter(i => i.system.signature) ) {
    const idle = traitsOn(i, { set: true }).filter(u => u.system.off).map(u => u.id);
    if ( idle.length ) await actor.deleteEmbeddedDocuments("Item", idle, { sagaUndone: true });
    await i.update({ "system.signature": false });
  }
}

/** Name a droid or a vehicle one's signature device. */
async function nameMachine(actor, use) {
  const was = signatureMachineOf(actor), list = (await machinesFor(actor)).filter(a => a !== was);
  if ( !list.length ) return void ui.notifications.warn(T("noMachine", { name: actor.name }));
  const named = t => t ? game.i18n.localize(`SAGA.Yard.trait.${t}`) : "";
  // (The search window orders by name: what the character built says so in its line, and "built" typed there finds it.)
  const { builderOf } = await import("./yard.mjs"), mine = a => (builderOf(a).uuid === actor.uuid) ? T("builtByYou") : "";
  const got = await pick(list.map(a => ({ id: a.id, name: a.name, img: a.img, first: !!mine(a), words: [mine(a), named(a.getFlag(ID, "trait"))].filter(Boolean).join(" \u00b7 ") })), use.name), machine = got ? game.actors.get(got.id) : null;
  if ( !machine ) return;
  const { traitsOn } = await import("./techtraits.mjs");
  const gear = gearOf(actor).filter(i => i.system.signature), losing = [...gear.flatMap(i => traitsOn(i, { set: true }).filter(u => u.system.off).map(u => u.name)), ...(was?.getFlag(ID, "traitSpare") ? [named(was.getFlag(ID, "traitSpare"))] : [])];
  const before = [...gear.map(i => i.name), ...(was ? [was.name] : [])];
  if ( losing.length && !(await foundry.applications.api.DialogV2.confirm({ window: { title: use.name }, rejectClose: false, content: `<p>${esc(T("loses", { item: before.join(", "), traits: losing.join(", ") }))}</p>` })) ) return;
  await releaseGear(actor);
  if ( was ) await release(was);
  // (Somebody else's signature device until now: theirs no longer.)
  await machine.setFlag(ID, "signatureOf", actor.uuid);
  await actor.setFlag(ID, "signatureMachine", machine.uuid);
  return say(actor, T("designated", { name: actor.name, item: machine.name }));
}

/** Bring in the other trait of a signature machine: a swift action. */
async function switchMachine(actor) {
  const machine = signatureMachineOf(actor);
  if ( !machine ) return void ui.notifications.warn(T("noSignature", { name: actor.name }));
  const h = machineTraits(machine.flags?.[ID]);
  if ( !h.spare ) return void ui.notifications.warn(T("noSpare", { item: machine.name }));
  const named = t => game.i18n.localize(`SAGA.Yard.trait.${t}`), { takeAction } = await import("./turn.mjs");
  if ( !(await takeAction(actor, "swift", { what: `${machine.name}: ${named(h.spare)}` })) ) return;
  const { giveTrait } = await import("./yard.mjs");
  if ( h.now ) await giveTrait(machine, h.now, true);
  await giveTrait(machine, h.spare);
  if ( h.now ) await machine.setFlag(ID, "traitSpare", h.now); else await machine.unsetFlag(ID, "traitSpare");
  return say(actor, T("switched", { item: machine.name, trait: named(h.spare) }));
}

/** A trait for the signature machine: its first as any Tech Specialist trait, its second at the feat's DC. The new one is the one that works. */
async function planMachineFit(actor, machine) {
  const Y = await import("./yard.mjs"), h = machineTraits(machine.flags?.[ID]), named = t => game.i18n.localize(`SAGA.Yard.trait.${t}`);
  if ( h.now && h.spare ) return void ui.notifications.warn(T("full", { item: machine.name }));
  // (With Superior Tech taken for this kind of machine, its advanced traits too: a fifth of the cost, DC 30.)
  const left = traitsLeft(Y.traitsFor(machine, actor), machine.flags?.[ID]);
  if ( !left.length ) return void ui.notifications.warn(T("noOther", { item: machine.name }));
  const worth = await worthOf(machine), needFor = t => Y.traitNeed(worth, Y.superiorTrait(t)), { creditText } = await import("./config.mjs");
  const got = await pick(left.map(t => ({ id: t, name: named(t), img: machine.img, words: creditText(needFor(t).price.toLocaleString(game.i18n.lang)) })), T("fitWhich", { item: machine.name }));
  if ( !got ) return null;
  const need = needFor(got.id);
  if ( need.price > (actor.system.credits ?? 0) ) { ui.notifications.warn(T("tooDear", { trait: named(got.id), price: need.price.toLocaleString(game.i18n.lang) })); if ( !game.user.isGM ) return null; }
  return { dc: secondNeed(need.dc, !!h.now), price: need.price, done: async ok => {
    if ( !ok ) return;
    if ( h.now ) { await Y.giveTrait(machine, h.now, true); await machine.setFlag(ID, "traitSpare", h.now); }
    await Y.giveTrait(machine, got.id);
    return say(actor, T("fitted", { item: machine.name, trait: named(got.id) }));
  } };
}

/** A Biotech Specialist's trait: for which thing, and which of the feat's traits. */
async function planBiotech(actor, use) {
  const { traitsOn, TRAIT } = await import("./techtraits.mjs"), U = await import("./upgrades.mjs");
  // (Biotech alone: gear carrying the tag "biotech".)
  const hosts = gearOf(actor).filter(i => [...(i.system.tags ?? [])].some(t => String(t).trim().toLowerCase() === "biotech") && !traitsOn(i, { set: true }).length);
  if ( !hosts.length ) return void ui.notifications.warn(game.i18n.format("SAGA.SkillUse.nothingToWork", { name: actor.name }));
  const got = await pick(hosts.map(i => ({ id: i.id, name: i.name, img: i.img, words: "" })), game.i18n.format("SAGA.SkillUse.workOnWhich", { name: use.name })), host = got ? actor.items.get(got.id) : null;
  if ( !host ) return null;
  // (The compendium's, and any of the world's own.)
  const docs = [...((await game.packs.get(`${ID}.upgrades`)?.getDocuments()) ?? []), ...game.items.filter(i => i.type === "upgrade")].filter(u => (u.type === "upgrade") && u.system.biotech && (u.system.alone === TRAIT.set) && U.fits(u.system.kind, host.type) && !U.unfitFor(u.system, host).length);
  if ( !docs.length ) return void ui.notifications.warn(T("noOther", { item: host.name }));
  const { priceOf } = await import("./workshop.mjs"), { creditText } = await import("./config.mjs"), half = useChange(actor, use, "halfCost") > 0;
  const price = u => traitPrice(priceOf(u.system, host.system.cost ?? 0), half);
  const which = await pick(docs.map(u => ({ id: u.id, name: u.name, img: u.img, words: creditText(price(u).toLocaleString(game.i18n.lang)) })), T("fitWhich", { item: host.name }));
  if ( !which ) return null;
  const doc = docs.find(u => u.id === which.id), cost = price(doc);
  if ( cost > (actor.system.credits ?? 0) ) { ui.notifications.warn(T("tooDear", { trait: doc.name, price: cost.toLocaleString(game.i18n.lang) })); if ( !game.user.isGM ) return null; }
  return { dc: doc.system.fitDc || use.dc || 20, price: cost, done: async ok => {
    if ( !ok ) return;
    const data = doc.toObject();
    delete data._id;
    const [made] = await actor.createEmbeddedDocuments("Item", [data]), went = await U.fitUpgrade(actor, made, host.id, { byHand: true, quiet: true });
    if ( went !== true ) { await made.delete(); return; }
    return say(actor, T("fitted", { item: host.name, trait: made.name }));
  } };
}

/**
 * What a skill use that works on traits is about, asked before it is rolled.
 * @returns {Promise<{dc: number|null, price: number, done: Function}|null>}  null: nothing is rolled (called off, or done already)
 */
export async function planWork(actor, use) {
  if ( use.traitWork === "nameMachine" ) return (await nameMachine(actor, use)) && null;
  if ( use.traitWork === "switchMachine" ) return (await switchMachine(actor)) && null;
  if ( use.traitWork === "biotech" ) return (await planBiotech(actor, use)) ?? null;
  const machine = (use.traitWork === "fit") ? signatureMachineOf(actor) : null;
  if ( machine ) return (await planMachineFit(actor, machine)) ?? null;
  return (await import("./techtraits.mjs")).planTrait(actor, use);
}

/** Called once, at init. */
export function registerTraitWork() {
  // A carried thing named the signature device (techtraits.mjs designate): the machine that was it is so no more.
  Hooks.on("updateItem", async (item, changed, options, userId) => {
    if ( (userId !== game.user.id) || (changed.system?.signature !== true) || !(item.parent instanceof foundry.documents.Actor) ) return;
    const was = signatureMachineOf(item.parent);
    if ( !was ) return;
    await release(was);
    await item.parent.unsetFlag(ID, "signatureMachine");
  });
}
