/**
 * Selling a piece of gear: a right-click on it in the sheet offers "Sell it for so much", and after "are you sure?" it is
 * gone and the credits are the character's. What it fetches is half of what it cost (with its fitted
 * upgrades, when the whole of it is sold). One of a stack, or all of it. A player cannot sell while the GM has the shops
 * closed. The GM is told, as of a purchase.
 */
import { creditText } from "./config.mjs";
import { countOf } from "./loot-rules.mjs";

const ID = "saga-edition";
const L = (key, data) => data ? game.i18n.format(`SAGA.Sell.${key}`, data) : game.i18n.localize(`SAGA.Sell.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));

/** What can be sold: gear of a price of which there is some left; not an upgrade fitted to something, nor a part that is in a body. */
const SELLABLE = ["weapon", "armor", "equipment", "upgrade"];
export const sellable = item => !!item && SELLABLE.includes(item.type) && (((Number(item.system.cost) || 0) > 0) || (chartedWorth(item) > 0)) && !item.system.fittedTo && !item.system.useOnly && !item.system.implant && (countOf(item) > 0);
/** What is still on a credit chip (chips.mjs): sold with it, that would be lost, so such a chip is not sold. */
export const stillOn = item => item?.system?.holdsCredits ? Math.max(0, Number(item.system.credits) || 0) : 0;
/** A route the party charted themselves (navdata.mjs) fetches what the GM says it is worth, no more and no less; nothing while the GM has said nothing. */
export const chartedWorth = item => (item?.flags?.[ID]?.nav?.source === "mapped") ? Math.max(0, Math.floor(Number(item.flags[ID].nav.worth) || 0)) : 0;

/** A thing sells for half of what it costs, to a vendor or to nobody in particular. */
export const SELL_SHARE = 0.5;

/** What so many of it fetch, in whole credits. */
export function saleOf(item, count = 1) {
  if ( item?.flags?.[ID]?.nav?.source === "mapped" ) return chartedWorth(item) * count;
  const rate = SELL_SHARE, all = count >= (item.system.quantity ?? 1);
  const fitted = all ? (item.parent?.items ?? []).filter(u => (u.type === "upgrade") && (u.system.fittedTo === item.id)) : [];
  const worth = ((Number(item.system.cost) || 0) * count) + fitted.reduce((sum, u) => sum + (Number(u.system.cost) || 0), 0);
  return Math.floor(worth * rate);
}

const money = n => creditText(n.toLocaleString("en-US"));
/** So many of it, in words: "2 Medpacs", or "2 × Medpac" where nothing says what several are called. */
const several = item => item.system.plural || "";
const named = (item, count) => (count > 1) ? (several(item) ? `${count} ${several(item)}` : `${count} × ${item.name}`) : item.name;

/** How many of a stack to sell, and the price of so many as the number changes. Null: called off. */
async function howMany(item) {
  const qty = item.system.quantity ?? 1;
  return foundry.applications.api.DialogV2.prompt({ window: { title: L("titleOf", { name: several(item) || item.name }), icon: "fa-solid fa-coins" }, rejectClose: false,
    content: `<div class="saga-roll-dialog"><div class="form-group"><label>${esc(L("howMany"))}</label><div class="form-fields">
      <input type="number" name="count" min="1" max="${qty}" step="1" value="${qty}" autofocus> <span>${esc(L("ofStack", { n: qty }))}</span></div></div>
      <p class="hint" data-sale>${esc(L("fetches", { price: money(saleOf(item, qty)) }))}</p></div>`,
    ok: { label: L("sellButton"), icon: "fa-solid fa-coins", callback: (event, button) => Math.clamp(Math.floor(Number(button.form.elements.count.value) || 0), 1, qty) },
    render: (event, dialog) => {
      const input = dialog.element.querySelector('[name="count"]'), out = dialog.element.querySelector("[data-sale]");
      input?.addEventListener("input", () => { const n = Math.clamp(Math.floor(Number(input.value) || 0), 0, qty); out.textContent = L("fetches", { price: money(n ? saleOf(item, n) : 0) }); });
    } });
}

/** Sell so many of it, once its owner is sure: a stack asks how many, anything else whether. */
export async function sell(actor, item, count = null, { to = null } = {}) {
  if ( !game.user.isGM && (await import("./shop.mjs")).locked() ) return ui.notifications.warn(L("closed"));
  if ( !sellable(item) ) return;
  if ( stillOn(item) ) return ui.notifications.warn(L("loaded", { name: item.name, amount: money(stillOn(item)) }));
  if ( count === null ) {
    if ( (item.system.quantity ?? 1) > 1 ) count = await howMany(item);
    else count = (await foundry.applications.api.DialogV2.confirm({ window: { title: L("title"), icon: "fa-solid fa-coins" }, rejectClose: false,
      content: `<p>${esc(L("ask", { what: item.name, price: money(saleOf(item, 1)) }))}</p>` })) ? 1 : null;
  }
  // (It may have been used up while the question stood open.)
  if ( !count || !actor.items.has(item.id) || stillOn(item) || !sellable(item) ) return;
  count = Math.min(count, Math.max(1, countOf(item)));
  const price = saleOf(item, count), what = named(item, count);
  const { changeCredits } = await import("./ledger.mjs");
  await changeCredits(actor, price, to ? L("whyTo", { what, vendor: to.name }) : L("why", { what }));
  const qty = item.system.quantity ?? 1;
  // Sold to a vendor whole, a single thing goes on that vendor's shelf as it stands, at its price.
  if ( to && (qty === 1) && !chartedWorth(item) ) {
    const { snapshot } = await import("./shop.mjs"), data = snapshot(item), { relay } = await import("./relay.mjs");
    await relay("shopBuy", { vendor: to.id, name: item.name, img: item.img, data, av: [...(item.system.availability ?? [])],
      price: data.reduce((sum, d) => sum + (Number(d.system.cost) || 0), 0) });
  }
  if ( count >= qty ) {
    const fitted = actor.items.filter(u => (u.type === "upgrade") && (u.system.fittedTo === item.id)).map(u => u.id);
    await actor.deleteEmbeddedDocuments("Item", [item.id, ...fitted]);
  }
  else await item.update({ "system.quantity": qty - count });
  return foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }),
    whisper: game.users.filter(u => u.isGM).map(u => u.id), content: `<p>${esc(to ? L("toldTo", { who: actor.name, what, price: money(price), vendor: to.name }) : L("told", { who: actor.name, what, price: money(price) }))}</p>` });
}

/** The right-click menu on a sheet's gear: "Sell it for so much", or for a stack "Sell it…" (how many is asked). */
export function sellMenu(sheet) {
  const itemOf = li => sheet.actor.items.get(li?.closest?.("[data-item-id]")?.dataset.itemId);
  const entry = { label: "", icon: '<i class="fa-solid fa-coins"></i>', visible: li => sellable(itemOf(li)), onClick: (event, li) => sell(sheet.actor, itemOf(li)) };
  return new foundry.applications.ux.ContextMenu(sheet.element, "[data-item-id]", [entry], { jQuery: false, fixed: true,
    onOpen: li => {
      const item = itemOf(li);
      if ( !sellable(item) ) return;
      entry.label = ((item.system.quantity ?? 1) > 1) ? L("stack", { name: several(item) || item.name }) : L("one", { name: item.name, price: money(saleOf(item, 1)) });
    } });
}

