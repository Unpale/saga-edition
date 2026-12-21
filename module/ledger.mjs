/**
 * A character's ledger: every change to their credits with what it was for, what they owe and what they are owed.
 *
 *     It is kept on the character. A change to their credits writes a line by itself, with the reason when the
 *     system knows it (a purchase, a payment) and as a plain change when a number was typed. An invoice is a line
 *     that waits to be paid; paying it moves the credits and closes it on both sides.
 */
import { relay, onRelay } from "./relay.mjs";
import { creditText } from "./config.mjs";

const ID = "saga-edition";
export const LEDGER_MAX = 200;
const L = (key, data) => data ? game.i18n.format(`SAGA.Ledger.${key}`, data) : game.i18n.localize(`SAGA.Ledger.${key}`);
const escape = text => foundry.utils.escapeHTML(String(text ?? ""));
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const signed = n => `${n < 0 ? "\u2212" : "+"}${Math.abs(n).toLocaleString("en-US")}`;

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** The ledger with one more line; the oldest settled lines go first once it is full. */
export function withLine(list = [], line, max = LEDGER_MAX) {
  const out = [...list, { id: line.id ?? "", on: line.on ?? "", kind: line.kind ?? "change", text: String(line.text ?? ""), amount: Number(line.amount) || 0,
    balance: (line.balance ?? null), status: line.status ?? "", party: line.party ?? "", partyName: line.partyName ?? "", fee: Number(line.fee) || 0, lines: line.lines ?? [] }];
  while ( out.length > max ) { const at = out.findIndex(e => e.status !== "due"); if ( at < 0 ) break; out.splice(at, 1); }
  return out;
}

/** What is still to be paid, and what is still owed to the character. */
export function dues(list = []) {
  const due = list.filter(e => e.status === "due");
  const owe = due.filter(e => e.kind === "invoice"), owed = due.filter(e => e.kind === "bill");
  return { owe, owed, oweTotal: owe.reduce((sum, e) => sum + Math.abs(e.amount), 0), owedTotal: owed.reduce((sum, e) => sum + Math.abs(e.amount), 0) };
}

/** An invoice's total: its lines and the fee for the work. */
export function invoiceTotal(lines = [], fee = 0) {
  return lines.reduce((sum, l) => sum + (Number(l.amount) || 0), 0) + (Number(fee) || 0);
}

/* -------------------------------------------- */

const ledgerOf = actor => (actor.getFlag(ID, "ledger") ?? []).map(e => ({ ...e }));

/** Change a character's credits, saying what for. */
export function changeCredits(actor, by, why) {
  return actor.update({ "system.credits": (actor.system.credits ?? 0) + by }, { sagaWhy: why });
}

/** Send an invoice: a line to pay on one character, and its twin on the one who is owed. */
export async function sendInvoice({ from, to, text, lines = [], fee = 0 }) {
  const total = invoiceTotal(lines, fee);
  if ( !(total > 0) ) return false;
  return relay("invoice", { id: foundry.utils.randomID(), from: from.uuid, fromName: from.name, to: to.uuid, toName: to.name, text, lines, fee, total });
}

/** Pay an invoice: the whole of it leaves the payer and reaches the one who did the work, who paid for the parts as they went. */
export function payInvoice(actor, id) {
  const line = ledgerOf(actor).find(e => (e.id === id) && (e.kind === "invoice") && (e.status === "due"));
  if ( !line ) return false;
  const total = Math.abs(line.amount);
  if ( total > (actor.system.credits ?? 0) ) { ui.notifications.warn(L("cannotPay", { total: total.toLocaleString("en-US"), credits: (actor.system.credits ?? 0).toLocaleString("en-US") })); return false; }
  return relay("pay", { payer: actor.uuid, id });
}

/** Give credits to another character. */
export function payCharacter(actor, to, amount, text) {
  if ( !(amount > 0) ) return false;
  if ( amount > (actor.system.credits ?? 0) ) { ui.notifications.warn(L("cannotPay", { total: amount.toLocaleString("en-US"), credits: (actor.system.credits ?? 0).toLocaleString("en-US") })); return false; }
  return relay("give", { from: actor.uuid, to: to.uuid, amount, text });
}

/* -------------------------------------------- */
/*  The window                                  */
/* -------------------------------------------- */

const KINDS = ["reward", "payout", "income", "expense", "other"];

class Ledger extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = { classes: ["saga", "saga-ledger-window"], tag: "div", window: { icon: "fa-solid fa-book-open", resizable: true }, position: { width: 560, height: 620 } };

  constructor(actor) { super({ id: `saga-ledger-${actor.id}` }); this.actor = actor; }

  get title() { return L("title", { name: this.actor.name }); }

  /** @override */
  async _renderHTML() {
    const actor = this.actor, list = ledgerOf(actor), d = dues(list);
    const credits = actor.system.credits ?? 0;
    const row = e => `<tr class="${e.amount < 0 ? "out" : "in"}${e.status === "due" ? " due" : ""}">
      <td class="on">${escape(e.on)}</td>
      <td class="what"><span>${escape(e.text)}</span>${e.partyName ? `<small>${escape(e.partyName)}</small>` : ""}
        ${e.lines?.length ? `<ul>${e.lines.map(l => `<li><span>${escape(l.text)}</span><span>${(Number(l.amount) || 0).toLocaleString("en-US")}</span></li>`).join("")}${e.fee ? `<li><span>${escape(L("fee"))}</span><span>${e.fee.toLocaleString("en-US")}</span></li>` : ""}</ul>` : ""}</td>
      <td class="amount">${e.status === "due" ? `<em>${escape(L(e.kind === "invoice" ? "toPay" : "owedYou"))}</em> ` : ""}${signed(e.amount)}</td>
      <td class="balance">${(e.balance === null || e.status === "due") ? "" : e.balance.toLocaleString("en-US")}</td></tr>`;
    const due = e => `<li><div><strong>${escape(e.text)}</strong><small>${escape(e.partyName)} \u00b7 ${escape(e.on)}</small>
        ${e.lines?.length ? `<ul>${e.lines.map(l => `<li><span>${escape(l.text)}</span><span>${creditText((Number(l.amount) || 0).toLocaleString("en-US"))}</span></li>`).join("")}${e.fee ? `<li><span>${escape(L("fee"))}</span><span>${creditText(e.fee.toLocaleString("en-US"))}</span></li>` : ""}</ul>` : ""}</div>
      <div class="pay"><b>${creditText(Math.abs(e.amount).toLocaleString("en-US"))}</b>${e.kind === "invoice" ? `<button type="button" data-pay="${escape(e.id)}" ${Math.abs(e.amount) > credits ? "disabled" : ""} data-tooltip="${escape(L("payTip"))}"><i class="fa-solid fa-coins" inert></i> ${escape(L("pay"))}</button>` : `<span class="hint">${escape(L("waiting"))}</span>`}</div></li>`;
    return `<div class="saga-ledger">
      <header><div class="purse"><span>${creditText(credits.toLocaleString("en-US"))}</span><small>${escape(L("credits"))}</small></div>
        <div class="sums">${d.oweTotal ? `<span class="owe">${escape(L("youOwe", { total: d.oweTotal.toLocaleString("en-US") }))}</span>` : ""}${d.owedTotal ? `<span class="owed">${escape(L("youAreOwed", { total: d.owedTotal.toLocaleString("en-US") }))}</span>` : ""}</div>
        <div class="tools"><button type="button" data-give><i class="fa-solid fa-hand-holding-dollar" inert></i> ${escape(L("give"))}</button><button type="button" data-entry><i class="fa-solid fa-plus" inert></i> ${escape(L("entry"))}</button></div></header>
      ${d.owe.length ? `<section class="dues"><h3>${escape(L("toPayHead"))}</h3><ul>${d.owe.map(due).join("")}</ul></section>` : ""}
      ${d.owed.length ? `<section class="dues owed"><h3>${escape(L("owedHead"))}</h3><ul>${d.owed.map(due).join("")}</ul></section>` : ""}
      <section class="book"><table><thead><tr><th>${escape(L("on"))}</th><th>${escape(L("what"))}</th><th>${escape(L("amount"))}</th><th>${escape(L("balance"))}</th></tr></thead>
        <tbody>${list.filter(e => e.status !== "due").reverse().map(row).join("") || `<tr><td colspan="4" class="hint">${escape(L("empty"))}</td></tr>`}</tbody></table></section>
    </div>`;
  }

  /** @override */
  _replaceHTML(result, content) {
    content.innerHTML = result;
    content.addEventListener("click", this.#onClick);
  }

  #onClick = async event => {
    const at = sel => event.target.closest(sel);
    if ( at("[data-pay]") ) return payInvoice(this.actor, at("[data-pay]").dataset.pay);
    if ( at("[data-give]") ) {
      const others = game.actors.filter(a => (a !== this.actor) && (a.type === this.actor.type) && ("credits" in (a.system ?? {})));
      if ( !others.length ) return ui.notifications.warn(L("nobody"));
      const picked = await foundry.applications.api.DialogV2.prompt({ window: { title: L("give"), icon: "fa-solid fa-hand-holding-dollar" }, classes: ["saga", "saga-roll-window"], position: { width: 420 }, rejectClose: false,
        content: `<div class="saga-roll-dialog"><div class="form-group"><label>${escape(L("giveTo"))}</label><div class="form-fields"><select name="to">${others.map(a => `<option value="${a.id}">${escape(a.name)}</option>`).join("")}</select></div></div>
          <div class="form-group"><label>${escape(L("amount"))}</label><div class="form-fields"><input type="number" name="amount" min="1" step="1" value="0"></div></div>
          <div class="form-group"><label>${escape(L("whatFor"))}</label><div class="form-fields"><input type="text" name="text"></div></div></div>`,
        ok: { label: L("give"), callback: (ev, button) => new foundry.applications.ux.FormDataExtended(button.form).object } });
      if ( !picked ) return;
      return payCharacter(this.actor, game.actors.get(picked.to), Math.floor(Number(picked.amount) || 0), String(picked.text ?? "").trim());
    }
    if ( at("[data-entry]") ) {
      const picked = await foundry.applications.api.DialogV2.prompt({ window: { title: L("entry"), icon: "fa-solid fa-plus" }, classes: ["saga", "saga-roll-window"], position: { width: 420 }, rejectClose: false,
        content: `<div class="saga-roll-dialog"><div class="form-group"><label>${escape(L("kind"))}</label><div class="form-fields"><select name="kind">${KINDS.map(k => `<option value="${k}">${escape(L(`kinds.${k}`))}</option>`).join("")}</select></div></div>
          <div class="form-group"><label>${escape(L("amount"))}</label><div class="form-fields"><input type="number" name="amount" min="0" step="1" value="0"></div></div>
          <div class="form-group"><label>${escape(L("whatFor"))}</label><div class="form-fields"><input type="text" name="text"></div></div></div>`,
        ok: { label: L("entry"), callback: (ev, button) => new foundry.applications.ux.FormDataExtended(button.form).object } });
      const amount = Math.floor(Math.abs(Number(picked?.amount) || 0));
      if ( !picked || !amount ) return;
      const out = picked.kind === "expense";
      if ( out && (amount > (this.actor.system.credits ?? 0)) ) return ui.notifications.warn(L("cannotPay", { total: amount.toLocaleString("en-US"), credits: (this.actor.system.credits ?? 0).toLocaleString("en-US") }));
      return changeCredits(this.actor, out ? -amount : amount, [L(`kinds.${picked.kind}`), String(picked.text ?? "").trim()].filter(Boolean).join(": "));
    }
  };
}

const open = new Map();

export function openLedger(actor) {
  if ( !actor?.isOwner ) return null;
  let app = open.get(actor.id);
  if ( !app || !app.rendered ) { app = new Ledger(actor); open.set(actor.id, app); }
  app.render({ force: true });
  return app;
}

/** What the sheet shows beside the credits: how much is waiting to be paid. */
export function ledgerContext(actor) {
  const d = dues(actor.getFlag(ID, "ledger") ?? []);
  return { owe: d.oweTotal, owed: d.owedTotal, count: d.owe.length };
}

export function registerLedger() {
  // Every change to a character's credits is written down, in the same update that makes it.
  Hooks.on("preUpdateActor", (actor, changed, options) => {
    const to = changed.system?.credits;
    if ( (to === undefined) || (to === null) ) return;
    const from = actor.system.credits ?? 0, by = Number(to) - from;
    if ( !by ) return;
    changed.flags ??= {}; changed.flags[ID] ??= {};
    changed.flags[ID].ledger = withLine(ledgerOf(actor), { id: foundry.utils.randomID(), on: today(), kind: by < 0 ? "out" : "in", text: options.sagaWhy || L("byHand"), amount: by, balance: Number(to),
      party: options.sagaParty ?? "", partyName: options.sagaPartyName ?? "", lines: options.sagaLines ?? [], fee: options.sagaFee ?? 0 });
  });
  Hooks.on("updateActor", actor => { const app = open.get(actor.id); if ( app?.rendered ) app.render(); });

  onRelay("invoice", async ({ id, from, fromName, to, toName, text, lines, fee, total }) => {
    const payer = await fromUuid(to), payee = await fromUuid(from);
    if ( !payer || !payee ) return;
    await payer.setFlag(ID, "ledger", withLine(ledgerOf(payer), { id, on: today(), kind: "invoice", status: "due", text, amount: -total, party: from, partyName: fromName, lines, fee }));
    await payee.setFlag(ID, "ledger", withLine(ledgerOf(payee), { id, on: today(), kind: "bill", status: "due", text, amount: total, party: to, partyName: toName, lines, fee }));
    await foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor: payee }),
      content: `<div class="saga-receipt"><p class="head"><i class="fa-solid fa-file-invoice" inert></i> <strong>${escape(L("invoiceFor", { name: toName }))}</strong></p><p>${escape(text)}</p>
        <ul>${lines.map(l => `<li><span>${escape(l.text)}</span><span>${creditText((Number(l.amount) || 0).toLocaleString("en-US"))}</span></li>`).join("")}${fee ? `<li><span>${escape(L("fee"))}</span><span>${creditText(fee.toLocaleString("en-US"))}</span></li>` : ""}</ul>
        <p class="foot">${escape(L("invoiceTotal", { total: total.toLocaleString("en-US") }))}</p></div>` });
  });
  onRelay("pay", async ({ payer, id }) => {
    const a = await fromUuid(payer);
    const line = a ? ledgerOf(a).find(e => (e.id === id) && (e.kind === "invoice") && (e.status === "due")) : null;
    if ( !line ) return;
    const total = Math.abs(line.amount), payee = await fromUuid(line.party);
    if ( total > (a.system.credits ?? 0) ) return;
    // The line that waited is struck; the payment itself is written by the change to the credits.
    await a.setFlag(ID, "ledger", ledgerOf(a).filter(e => !((e.id === id) && (e.status === "due"))));
    await a.update({ "system.credits": (a.system.credits ?? 0) - total }, { sagaWhy: L("paid", { text: line.text }), sagaPartyName: line.partyName, sagaLines: line.lines, sagaFee: line.fee });
    if ( payee ) {
      await payee.setFlag(ID, "ledger", ledgerOf(payee).filter(e => !((e.id === id) && (e.status === "due"))));
      await payee.update({ "system.credits": (payee.system.credits ?? 0) + total }, { sagaWhy: L("paidBy", { text: line.text }), sagaPartyName: a.name, sagaLines: line.lines, sagaFee: line.fee });
    }
  });
  onRelay("give", async ({ from, to, amount, text }) => {
    const a = await fromUuid(from), b = await fromUuid(to);
    if ( !a || !b || !(amount > 0) || (amount > (a.system.credits ?? 0)) ) return;
    await a.update({ "system.credits": (a.system.credits ?? 0) - amount }, { sagaWhy: text || L("gave"), sagaPartyName: b.name });
    await b.update({ "system.credits": (b.system.credits ?? 0) + amount }, { sagaWhy: text || L("got"), sagaPartyName: a.name });
  });
}
