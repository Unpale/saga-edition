/**
 * Squadron Tactics: once an encounter, the starship maneuver somebody has just used is passed to the pilots of their squadron,
 * who may each use it once on their next turn with checks of their own.
 *
 * What a pilot gets is a copy of the maneuver marked as lent. It is gone once used, once that turn is over, or with the fight.
 */
import { relay, onRelay } from "./relay.mjs";

const ID = "saga-edition", RULE = "squadronTactics";
const S = (key, data) => data ? game.i18n.format(`SAGA.SquadTactics.${key}`, data) : game.i18n.localize(`SAGA.SquadTactics.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));

/** The round in which a taker's next turn comes: this one while their place in the order is still ahead. */
export const lentUntil = (round, turn, place) => ((place >= 0) && (place > turn)) ? round : round + 1;

/** Whether something lent is over as a turn of its taker's in this round ends. */
export const lentOver = (lent, round) => !!lent && (lent.round <= round);

/** After a maneuver has been used: a card to pass it on with, for whoever still may. */
export async function offerManeuver(actor, item) {
  const { ruleReady } = await import("./gunnery.mjs");
  if ( item.flags?.[ID]?.lent || item.system.descriptors?.has?.("attackPattern") || !ruleReady(actor, RULE) ) return;
  const Msg = foundry.documents.ChatMessage.implementation;
  return Msg.create({ speaker: Msg.getSpeaker({ actor }), content: `<div class="saga-effect-card"><button type="button" data-saga-squad>${esc(S("pass", { name: item.name }))}</button></div>`, flags: { [ID]: { squadTactics: { actor: actor.uuid, item: item.uuid } } } });
}

async function passOn(actor, item) {
  const [{ squadFor }, { ruleItem, ruleReady, useRule }, { occupantOf }] = await Promise.all([import("./allies.mjs"), import("./gunnery.mjs"), import("./vehicle.mjs")]);
  const talent = ruleItem(actor, RULE);
  if ( !talent || !ruleReady(actor, RULE) ) return ui.notifications.warn(S("used"));
  // (Its size is what Squadron Maneuvers gives the leader: what was picked for it already stands.)
  const craft = await squadFor(actor, "squadron", 99, talent.name), pilots = craft.map(t => ({ craft: t, pilot: occupantOf(t.actor, "pilot") })).filter(x => x.pilot && (x.pilot !== actor));
  if ( !pilots.length ) return craft.length ? ui.notifications.warn(S("noPilots")) : null;
  await useRule(actor, RULE);
  for ( const x of pilots ) await relay("lendManeuver", { to: x.pilot.uuid, craft: x.craft.actor.uuid, from: item.uuid });
  const Msg = foundry.documents.ChatMessage.implementation;
  await Msg.create({ speaker: Msg.getSpeaker({ actor }), content: `<p>${esc(S("passed", { name: item.name, who: pilots.map(x => x.pilot.name).join(", ") }))}</p>` });
  return true;
}

/** Called once, at init. */
export function registerSquadTactics() {
  onRelay("lendManeuver", async ({ to, craft, from }) => {
    const taker = await fromUuid(to), ship = await fromUuid(craft), item = await fromUuid(from);
    if ( !taker || (item?.type !== "maneuver") ) return;
    const data = item.toObject(), fight = game.combat?.started ? game.combat : null;
    delete data._id;
    data.system.spent = false;
    // The turn that counts is the pilot's own, or their craft's where the craft is in the order.
    const place = fight ? fight.turns.findIndex(c => (c.actor === taker) || (c.actor === ship)) : -1;
    data.flags = { ...(data.flags ?? {}), [ID]: { ...(data.flags?.[ID] ?? {}), lent: { combat: fight?.id ?? "", round: fight ? lentUntil(fight.round, fight.turn ?? 0, place) : 0 } } };
    await taker.createEmbeddedDocuments("Item", [data]);
  });
  const clear = async (actor, over) => {
    const gone = (actor?.itemTypes.maneuver ?? []).filter(i => i.flags?.[ID]?.lent && over(i.flags[ID].lent)).map(i => i.id);
    if ( gone.length ) await actor.deleteEmbeddedDocuments("Item", gone);
  };
  const aboard = async actor => (actor?.type === "vehicle") ? [(await import("./vehicle.mjs")).occupantOf(actor, "pilot")] : [actor];
  Hooks.on("combatTurnChange", async (combat, was) => {
    if ( !game.users.activeGM?.isSelf || !was?.combatantId ) return;
    for ( const a of await aboard(combat.combatants.get(was.combatantId)?.actor) ) await clear(a, lent => lentOver(lent, was.round ?? 0));
  });
  Hooks.on("deleteCombat", async combat => {
    if ( !game.users.activeGM?.isSelf ) return;
    for ( const c of combat.combatants ) for ( const a of await aboard(c.actor) ) await clear(a, () => true);
  });
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const s = message.flags?.[ID]?.squadTactics, button = s ? html.querySelector("[data-saga-squad]") : null;
    if ( !button ) return;
    const actor = fromUuidSync(s.actor);
    if ( !actor?.isOwner ) { button.remove(); return; }
    button.addEventListener("click", async () => {
      button.disabled = true;
      const item = await fromUuid(s.item);
      if ( !item || !(await passOn(actor, item)) ) button.disabled = false;
    });
  });
}
