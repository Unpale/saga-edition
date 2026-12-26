/**
 * Gear a species must wear among others: goggles it is blind without, a mask it cannot breathe without. Which gear, and what
 * its wearer is without it, is the species' field "needsWorn" ("Goggles: blind", "Breath Mask: suffocating").
 *
 * Taking it off puts an effect on the creature and putting it on takes the effect away. In air of its own the effect is ended by
 * hand, like any other. Whoever cannot breathe (an effect with "suffocates") holds their breath for as many of their turns as
 * their Constitution score, and then checks Endurance each turn, 2 harder each time.
 */
const ID = "saga-edition";
const W = (key, data) => data ? game.i18n.format(`SAGA.WornGear.${key}`, data) : game.i18n.localize(`SAGA.WornGear.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const low = text => String(text ?? "").trim().toLowerCase();

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** "Breath Mask: suffocating" as { gear, without }. */
export function parseNeeds(entries) {
  return [...(entries ?? [])].map(e => /^\s*(.+?)\s*:\s*(\w+)\s*$/.exec(e)).filter(Boolean).map(m => ({ gear: m[1], without: m[2].toLowerCase() }));
}

/** Whether one of these items is that gear, worn. */
export const isWorn = (items, gear) => items.some(i => (low(i.name) === low(gear)) && (i.system?.carry === "worn"));

/** A turn without air: null while the breath is held, then the DC of the check to hold it on. turns: this one counted. */
export function breathDc(turns, con) {
  return (turns <= con) ? null : 10 + (2 * (turns - con - 1));
}

/* -------------------------------------------- */

/** Put right what a creature is without one piece of gear. `without`: what it needs, or null when its species is gone. */
async function setRight(actor, gear) {
  const need = (actor.itemTypes.species ?? []).flatMap(s => parseNeeds(s.system.needsWorn)).find(n => low(n.gear) === low(gear));
  const there = actor.effects.filter(e => low(e.flags?.[ID]?.missing) === low(gear)).map(e => e.id);
  const fine = !need || isWorn([...(actor.itemTypes.equipment ?? []), ...(actor.itemTypes.armor ?? [])], gear);
  if ( fine ) return there.length ? actor.deleteEmbeddedDocuments("ActiveEffect", there) : null;
  if ( there.length ) return;
  const chokes = need.without === "suffocating";
  return actor.createEmbeddedDocuments("ActiveEffect", [{ name: W("without", { gear: need.gear }), img: chokes ? "icons/svg/unconscious.svg" : "icons/svg/blind.svg", description: W(chokes ? "chokes" : "blind"), ...(chokes ? {} : { statuses: [need.without] }),
    flags: { [ID]: { missing: need.gear, suffocates: chokes, modifiers: [], rules: [] } } }]);
}

/** Everything a creature's species needs worn, put right: no worn mask means the effect, with or without the item among its things. */
export async function settleWorn(actor) {
  for ( const n of (actor?.itemTypes?.species ?? []).flatMap(s => parseNeeds(s.system.needsWorn)) ) await setRight(actor, n.gear);
}

/** A turn begins for somebody who cannot breathe. Run by the GM's client. */
async function breathe(actor) {
  const airless = actor.effects.filter(e => e.active && e.flags?.[ID]?.suffocates);
  if ( !airless.length || actor.statuses.has("dead") ) return;
  const turns = Math.max(0, ...airless.map(e => e.flags[ID].airless ?? 0)) + 1, con = (actor.system.abilities?.con?.value ?? 10) * (1 + (actor.system.modifiers?.totals?.["breath.times"] ?? 0)), dc = breathDc(turns, con);
  await actor.updateEmbeddedDocuments("ActiveEffect", airless.map(e => ({ _id: e.id, [`flags.${ID}.airless`]: turns })));
  const out = actor.system.condition >= CONFIG.SAGA.conditionTrack.length - 1, speaker = foundry.documents.ChatMessage.implementation.getSpeaker({ actor });
  const text = out ? W("dies", { name: actor.name }) : (dc === null) ? W("holds", { name: actor.name, n: con - turns + 1 }) : W("must", { name: actor.name });
  await foundry.documents.ChatMessage.implementation.create({ speaker, content: `<div class="saga-effect-card"><p>${esc(text)}</p>${(!out && (dc !== null)) ? `<button type="button" data-saga-breath>${esc(W("roll", { dc }))}</button>` : ""}</div>`,
    flags: { [ID]: { breath: { actor: actor.uuid, dc } } } });
}

/** Called once, at init. */
export function registerWornGear() {
  const mine = (item, userId) => (userId === game.user.id) && (item.parent instanceof foundry.documents.Actor), gear = item => ["equipment", "armor"].includes(item.type);
  Hooks.on("createItem", (item, options, userId) => {
    if ( !mine(item, userId) ) return;
    if ( gear(item) ) setRight(item.parent, item.name);
    // (A species that needs gear worn: without it from the first, whether or not the creature owns the things at all.)
    else if ( item.type === "species" ) settleWorn(item.parent);
  });
  // (A creature made before this, or brought in whole: looked at as it is put on a map.)
  Hooks.on("createToken", (token, options, userId) => { if ( (userId === game.user.id) && token.actor?.isOwner ) settleWorn(token.actor); });
  Hooks.on("updateItem", (item, changed, options, userId) => { if ( mine(item, userId) && gear(item) && (changed.system?.carry !== undefined) ) setRight(item.parent, item.name); });
  Hooks.on("deleteItem", (item, options, userId) => {
    if ( !mine(item, userId) ) return;
    if ( gear(item) ) setRight(item.parent, item.name);
    else if ( item.type === "species" ) for ( const n of parseNeeds(item.system.needsWorn) ) setRight(item.parent, n.gear);
  });
  Hooks.on("combatTurnChange", (combat, was, is) => {
    // (Only going forward.)
    if ( !game.users.activeGM?.isSelf || (((is.round ?? 0) * 1000) + (is.turn ?? 0) <= ((was?.round ?? 0) * 1000) + (was?.turn ?? -1)) ) return;
    if ( combat.combatant?.actor ) breathe(combat.combatant.actor);
  });
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const b = message.flags?.[ID]?.breath, button = b ? html.querySelector("[data-saga-breath]") : null;
    if ( !button ) return;
    const actor = fromUuidSync(b.actor);
    if ( !actor?.isOwner ) { button.disabled = true; return; }
    button.addEventListener("click", async () => {
      const { rollUse, findUse } = await import("./skilluse.mjs"), { promptCheck } = await import("./rolls.mjs");
      button.disabled = true;
      // (Failed, the use itself moves them down the track.)
      if ( !(await rollUse(actor, "endurance", findUse("endurance-hold-breath", actor), { prompt: promptCheck, call: { id: null, dc: b.dc, hidden: false }, on: actor })) ) button.disabled = false;
    });
  });
}
