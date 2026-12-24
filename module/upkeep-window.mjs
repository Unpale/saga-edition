/** A ship's two windows: the bill it settles in port, and the loan it was bought on. What they reckon with is in upkeep.mjs. */
import { SAGA, creditText } from "./config.mjs";
import { portNow } from "./ideas-window.mjs";
import { billFor, billTotal, settled, shares, owing, mouths, destroyed, replacePart, loanTerms, priceIn, sizeFactor, seatedIn } from "./upkeep.mjs";

const U = (key, data) => data ? game.i18n.format(`SAGA.Upkeep.${key}`, data) : game.i18n.localize(`SAGA.Upkeep.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const cr = n => n.toLocaleString("en-US");
/** Those who pay a sum between them, what each pays, and who has not got it. */
const split = (ids, total) => { const who = [...ids].map(id => game.actors.get(id)).filter(Boolean), each = shares(total, who.length || 1); return { who, each, poor: who.filter((a, i) => (a.system.credits ?? 0) < each[i]) }; };
const whoLine = ({ who, each, poor }) => poor.length ? `<p class="hint warn">${esc(U("short", { names: poor.map(a => a.name).join(", ") }))}</p>` : (who.length > 1) ? `<p class="hint">${esc(U("eachPays", { amount: cr(each[0]) }))}</p>` : "";
const chip = (on, attrs, label) => `<button type="button" class="saga-chip${on ? " on" : ""}" aria-pressed="${!!on}" ${attrs}><span>${esc(label)}</span></button>`;

/** Who could pay: a player's own characters; for the GM the players' characters, and whoever is seated aboard. */
const purses = ship => (game.user.isGM ? [...new Set([...game.actors.filter(a => (a.type === "character") && a.hasPlayerOwner), ...seatedIn(ship).filter(a => a.type === "character")])]
  : game.actors.filter(a => (a.type === "character") && a.isOwner)).sort((a, b) => a.name.localeCompare(b.name));

class PortWindow extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = { classes: ["saga", "saga-attack", "saga-upkeep"], tag: "div", window: { icon: "fa-solid fa-anchor", resizable: true }, position: { width: 560, height: "auto" } };

  constructor(ship) {
    super({ id: `saga-upkeep-${ship.id}` });
    this.ship = ship; this.monthly = false;
    const mine = purses(ship), aboard = seatedIn(ship), first = mine.filter(a => aboard.includes(a));
    this.payers = new Set((first.length ? first : (mine.length === 1) ? mine : []).map(a => a.id));
    this.#fill();
  }

  get title() { const at = portNow()?.name; return at ? U("portAt", { name: this.ship.name, at }) : U("port", { name: this.ship.name }); }

  #fill() {
    const s = this.ship.system;
    this.rows = billFor({ size: s.size, upkeep: s.upkeep, people: mouths(this.ship), due: owing(s.upkeep.loan, game.time.worldTime).due, monthly: this.monthly, port: portNow() });
    this.rows.push(...destroyed(this.ship).map(d => ({ id: `part.${d.id}`, part: d.id, name: d.name, n: 0, each: d.each })));
  }

  /** @override */
  async _renderHTML() {
    const ship = this.ship, u = ship.system.upkeep, total = billTotal(this.rows), pays = split(this.payers, total), { who, poor } = pays, mine = purses(ship), gm = game.user.isGM;
    const out = portNow()?.out ?? [];
    const note = r => (out.includes(r.id) && !this.monthly) ? U("noneToday") : ({ fuel: U("note.fuel"), supplies: U("note.supplies", { people: mouths(ship) }), maintenance: U("note.maintenance", { n: u.jumps, every: SAGA.upkeep.jumps }),
      loan: U("note.loan", { left: u.loan.left }), month: U("note.month") })[r.id] ?? "";
    const name = r => r.name ? U("replace", { name: r.name }) : (r.id === "loan") ? U("row.loanTo", { lender: u.loan.lender || U(`lender.${u.loan.kind}`) }) : U(`row.${r.id}`);
    return `<div class="port">
      ${(sizeFactor(ship.system.size) === 1) ? `<div class="chips">${chip(!this.monthly, 'data-by="stop"', U("byStop"))}${chip(this.monthly, 'data-by="month"', U("byMonth"))}</div>` : ""}
      <table class="orders"><thead><tr><th></th><th>${esc(U("head.n"))}</th><th>${esc(U("head.each"))}</th><th>${esc(U("head.sum"))}</th></tr></thead><tbody>${this.rows.map((r, i) => `<tr data-row="${i}"><td><b>${esc(name(r))}</b>${note(r) ? `<small>${esc(note(r))}</small>` : ""}</td>
        <td><input type="number" data-key="n" min="0" step="1" value="${r.n}" aria-label="${esc(`${name(r)}: ${U("head.n")}`)}"></td><td>${gm ? `<input type="number" class="price" data-key="each" min="0" step="1" value="${r.each}" aria-label="${esc(`${name(r)}: ${U("head.each")}`)}">` : cr(r.each)}</td><td class="sum">${cr(r.n * r.each)}</td></tr>`).join("")}</tbody></table>
      <p class="total"><span>${esc(U("total"))}</span><b>${creditText(cr(total))}</b></p>
      <h4>${esc(U("paidBy"))}</h4><div class="chips">${mine.map(a => chip(this.payers.has(a.id), `data-payer="${a.id}"`, `${a.name} (${cr(a.system.credits ?? 0)})`)).join("") || `<p class="none">${esc(U("nobody"))}</p>`}</div>
      ${whoLine(pays)}
      <footer><button type="button" class="primary" data-pay${(poor.length || (!who.length && !gm)) ? " disabled" : ""}>${esc((who.length || !gm) ? U("pay", { total: cr(total) }) : U("payFree"))}</button></footer></div>`;
  }

  /** @override */
  _replaceHTML(result, content) {
    content.innerHTML = result;
    content.onclick = event => {
      const b = event.target.closest("button");
      if ( !b ) return;
      if ( b.dataset.by ) { this.monthly = b.dataset.by === "month"; this.#fill(); return this.render(); }
      if ( b.dataset.payer ) { this.payers.has(b.dataset.payer) ? this.payers.delete(b.dataset.payer) : this.payers.add(b.dataset.payer); return this.render(); }
      if ( "pay" in b.dataset ) { b.disabled = true; return this.#pay(); }
    };
    content.onchange = event => {
      const r = this.rows[Number(event.target.closest("tr")?.dataset.row)], key = event.target.dataset.key;
      if ( !r || !key ) return;
      r[key] = Math.max(0, Math.floor(Number(event.target.value) || 0));
      if ( r.id === "loan" ) r.n = Math.min(r.n, this.ship.system.upkeep.loan.left);
      if ( r.part ) r.n = Math.min(1, r.n);
      return this.render();
    };
  }

  async #pay() {
    const ship = this.ship, rows = this.rows.filter(r => r.n > 0), total = billTotal(rows), { who, each, poor } = split(this.payers, total);
    if ( poor.length ) return this.render();
    const u = ship.system.toObject().upkeep, lines = rows.map(r => ({ text: `${r.name ? U("replace", { name: r.name }) : U(`row.${r.id}`)}${(r.n > 1) ? ` × ${r.n}` : ""}`, amount: r.n * r.each }));
    for ( const [i, a] of who.entries() ) if ( each[i] ) await a.update({ "system.credits": (a.system.credits ?? 0) - each[i] }, { sagaWhy: U("why", { name: ship.name }), sagaLines: lines });
    await ship.update({ "system.upkeep": settled(u, rows, this.monthly) });
    for ( const r of rows ) if ( r.part ) await replacePart(ship, r.part);
    const C = foundry.documents.ChatMessage.implementation;
    await C.create({ speaker: { alias: ship.name }, content: `<div class="saga-receipt"><p class="head"><i class="fa-solid fa-anchor" inert></i> <strong>${esc(U("receipt", { name: ship.name }))}</strong></p>
      <ul>${lines.map(l => `<li><span>${esc(l.text)}</span><span>${creditText(cr(l.amount))}</span></li>`).join("")}</ul><p class="foot">${esc(who.length ? U("receiptBy", { total: cr(total), names: who.map(a => a.name).join(", ") }) : U("receiptFree", { total: cr(total) }))}</p></div>` });
    return this.close();
  }
}

class LoanWindow extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = { classes: ["saga", "saga-attack", "saga-upkeep"], tag: "div", window: { icon: "fa-solid fa-file-signature", resizable: true }, position: { width: 460, height: "auto" } };

  constructor(ship) {
    super({ id: `saga-loan-${ship.id}` });
    this.ship = ship;
    const loan = ship.system.toObject().upkeep.loan;
    this.has = !!loan.kind; this.price = priceIn(ship.system.cost, ship.system.used); this.payers = new Set();
    this.loan = this.has ? { ...loan, down: 0, days: Math.ceil((loan.due - game.time.worldTime) / 86400) } : { kind: "bank", lender: "", days: SAGA.upkeep.month, ...loanTerms("bank", this.price) };
  }

  get title() { return U("loanTitle", { name: this.ship.name }); }

  /** @override */
  async _renderHTML() {
    const l = this.loan, field = (key, value, min = 0) => `<label><span>${esc(U(`loan.${key}`))}</span><input type="number" data-key="${key}" value="${value}"${(min === null) ? "" : ` min="${min}"`} step="1"></label>`;
    const pays = split(this.has ? [] : this.payers, l.down), poor = pays.poor.length;
    return `<div class="port"><h4>${esc(U("loan.from"))}</h4><div class="chips">${Object.keys(SAGA.upkeep.loans).map(k => chip(l.kind === k, `data-kind="${k}"`, U(`lender.${k}`))).join("")}</div>
      <div class="fields"><label class="wide"><span>${esc(U("loan.lender"))}</span><input type="text" data-key="lender" value="${esc(l.lender)}" placeholder="${esc(U(`lender.${l.kind}`))}"></label>
        ${this.has ? "" : field("price", this.price) + field("down", l.down)}${field("monthly", l.monthly)}${field("left", l.left)}${field("days", l.days, null)}</div>
      ${(!this.has && l.down) ? `<h4>${esc(U("loan.downBy"))}</h4><div class="chips">${purses(this.ship).map(a => chip(this.payers.has(a.id), `data-payer="${a.id}"`, `${a.name} (${cr(a.system.credits ?? 0)})`)).join("")}</div>` : ""}
      ${whoLine(pays)}
      <footer>${this.has ? `<button type="button" data-clear>${esc(U("loan.clear"))}</button>` : ""}<button type="button" class="primary" data-save${(poor || !(l.monthly > 0) || !(l.left > 0)) ? " disabled" : ""}>${esc(this.has ? U("loan.save") : (pays.who.length && l.down) ? U("loan.signPay", { amount: cr(l.down) }) : U("loan.sign"))}</button></footer></div>`;
  }

  /** @override */
  _replaceHTML(result, content) {
    content.innerHTML = result;
    content.onclick = event => {
      const b = event.target.closest("button"), l = this.loan;
      if ( !b ) return;
      if ( b.dataset.kind ) { l.kind = b.dataset.kind; if ( !this.has ) Object.assign(l, loanTerms(l.kind, this.price)); return this.render(); }
      if ( b.dataset.payer ) { this.payers.has(b.dataset.payer) ? this.payers.delete(b.dataset.payer) : this.payers.add(b.dataset.payer); return this.render(); }
      if ( "clear" in b.dataset ) { b.disabled = true; return this.ship.update({ "system.upkeep.loan": { kind: "", lender: "", monthly: 0, left: 0, due: 0 } }).then(() => this.close()); }
      if ( "save" in b.dataset ) { b.disabled = true; return this.#save(); }
    };
    content.onchange = event => {
      const key = event.target.dataset.key, l = this.loan;
      if ( !key ) return;
      if ( key === "lender" ) l.lender = event.target.value.trim();
      else { const n = Math.floor(Number(event.target.value) || 0); if ( key === "price" ) { this.price = Math.max(0, n); Object.assign(l, loanTerms(l.kind, this.price)); } else l[key] = (key === "days") ? n : Math.max(0, n); }
      return this.render();
    };
  }

  async #save() {
    const l = this.loan, { who, each, poor } = split(this.has ? [] : this.payers, l.down);
    if ( poor.length ) return this.render();
    for ( const [i, a] of who.entries() ) if ( each[i] ) await a.update({ "system.credits": (a.system.credits ?? 0) - each[i] }, { sagaWhy: U("whyDown", { name: this.ship.name }), sagaPartyName: l.lender });
    await this.ship.update({ "system.upkeep.loan": { kind: l.kind, lender: l.lender, monthly: l.monthly, left: l.left, due: game.time.worldTime + (l.days * 86400) } });
    return this.close();
  }
}

export const openPort = ship => ship?.isOwner ? new PortWindow(ship).render({ force: true }) : null;
export const openLoan = ship => game.user.isGM ? new LoanWindow(ship).render({ force: true }) : null;
