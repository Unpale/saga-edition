/**
 * Things that run on charges and stay switched on, such as a jet pack. Switching one on takes the action it is marked
 * with and one charge. In a fight, each turn of its owner's that begins with it still on takes another charge, with no
 * action: a flight kept up from round to round. With none left it switches itself off. Charges are filled again by hand.
 *
 * An energy shield counts its charges in its own way (one for each time it is raised): see the sheet's toggle.
 */
const ID = "saga-edition";
const C = (key, data) => game.i18n.format(`SAGA.Charge.${key}`, data ?? {});

/** Whether an item is one of them. */
export const runsOnCharges = item => !!item?.system && (item.system.charges > 0) && item.system.activatable && !(item.system.shieldRating > 0);

/** The turn now being played, as a key: a charge is spent once for it. */
const turnKey = () => { const c = game.combats.find(x => x.started && (x === game.combat)) ?? game.combats.find(x => x.started); return c ? `${c.id}.${c.round}.${c.turn}` : ""; };

const say = (actor, text) => foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), content: `<p>${foundry.utils.escapeHTML(text)}</p>` });

/** It is switched on: a charge goes. (Its action has been taken already.) */
export async function switchOn(actor, item) {
  const left = item.system.chargesLeft ?? 0;
  if ( left <= 0 ) return ui.notifications.warn(C("none", { name: item.name }));
  await item.update({ "system.active": true, "system.chargesLeft": left - 1, [`flags.${ID}.chargedFor`]: turnKey() });
  return say(actor, C("on", { name: actor.name, item: item.name, n: left - 1, of: item.system.charges }));
}

/** A turn of its owner's begins: what is still on takes a charge for it, or switches off with none left. Called on the GM's client. */
export async function chargeTurn(actor) {
  const key = turnKey();
  for ( const item of actor?.items ?? [] ) {
    if ( !runsOnCharges(item) || !item.system.active || (item.getFlag(ID, "chargedFor") === key) ) continue;
    const left = item.system.chargesLeft ?? 0;
    if ( left <= 0 ) { await item.update({ "system.active": false }); await say(actor, C("out", { name: actor.name, item: item.name })); continue; }
    await item.update({ "system.chargesLeft": left - 1, [`flags.${ID}.chargedFor`]: key });
    await say(actor, C("kept", { name: actor.name, item: item.name, n: left - 1, of: item.system.charges }));
  }
}
