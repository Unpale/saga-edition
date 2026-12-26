/**
 * The shops' two windows: the market, where the players choose a vendor and fill a bill, and the GM's workbench,
 * where vendors and packs of stock are made. What they show and do is in shop.mjs.
 */
import { shopLines, shopAct, stockKey } from "./navdata.mjs";
import { SAGA } from "./config.mjs";
import { STARSHIPS } from "./organization-data.mjs";
import { T, escape, cr, products, productOf, leftOf, vendors, vendor, changeVendors, changeVendor, blankVendor, packs, packStock, savePack, dropPack, withStock, filtered, drawn, licenceOf, priceFor, costTo, waiveFees, forSale,
  haggle, haggleBonus, mayHaggle, haggleDc, bargainOf, dealOf, haggledBy, clearHaggling, sizeName, snapshot, docOf, checkout, callPlayers, locked, setLocked, mayDeal } from "./shop.mjs";

import { sellable, saleOf, sell } from "./selling.mjs";
const ID = "saga-edition", SHOWN = 400, SELL = "#sell";
const sign = n => `${n < 0 ? "−" : "+"}${Math.abs(n)}`;
const D2 = () => foundry.applications.api.DialogV2;
const form = (event, button) => new foundry.applications.ux.FormDataExtended(button.form).object;
/** How many there are of what came from somebody's hands. */
const leftWord = p => (leftOf(p) > 1) ? T("onlyN", { n: leftOf(p) }) : T("onlyOne");
const tag = av => [licenceOf(av), av?.includes("rare") ? "rare" : ""].filter(Boolean).map(k => `<span class="lic ${k}">${escape(game.i18n.localize(`SAGA.Shop.licence.${k}`))}</span>`).join("");
const option = (list, at) => list.map(([k, label]) => `<option value="${escape(k)}" ${k === at ? "selected" : ""}>${escape(label)}</option>`).join("");

/* -------------------------------------------- */
/*  What a thing is                             */
/* -------------------------------------------- */

const rich = html => foundry.applications.ux.TextEditor.implementation.enrichHTML(String(html ?? ""));

/** Everything there is to say of a product: its numbers, what is true of it, what is fitted to it and its whole description. */
async function detailOf(p) {
  const doc = p ? await docOf(p) : null, s = doc?.system, F = key => T(`fact.${key}`);
  const draw = ({ tiles = [], chips = [], facts = [], fitted = [], text = "" }) => `<div class="detail">
    ${tiles.length ? `<div class="tiles">${tiles.map(t => `<div><span>${escape(t.label)}</span><b>${escape(t.value)}</b>${t.sub ? `<small>${escape(t.sub)}</small>` : ""}</div>`).join("")}</div>` : ""}
    ${chips.length ? `<p class="traits">${chips.map(c => `<span>${escape(c)}</span>`).join("")}</p>` : ""}
    ${facts.length ? `<dl>${facts.map(f => `<div><dt>${escape(f.label)}</dt><dd>${escape(f.value)}</dd></div>`).join("")}</dl>` : ""}
    ${text}${fitted.length ? `<ul class="mods">${fitted.join("")}</ul>` : ""}</div>`;
  if ( !doc ) return draw({ text: `<p>${escape(p?.text || T("noText"))}</p>` });
  const said = p.text && (p.data || (p.from === "own")) && (p.said ?? false) ? `<p>${escape(p.text)}</p>` : "";
  if ( doc.documentName === "Actor" ) {
    const tile = (key, value) => value || (value === 0) ? { label: F(key), value: String(value) } : null, names = type => [...new Set((doc.itemTypes[type] ?? []).map(i => i.name))].join(", "), fact = (key, value) => value ? { label: F(key), value } : null;
    const craft = doc.type === "vehicle", skills = craft ? "" : Object.entries(s.skills ?? {}).filter(([, k]) => k?.trained).map(([k, x]) => `${game.i18n.localize(`SAGA.Skill.${k}`)} ${sign(x.total ?? 0)}`).join(", ");
    return draw({ tiles: [tile("size", sizeName(s.size)), tile("hp", s.hp?.max), tile("dr", s.damageReduction || ""), tile("speed", craft ? (s.speed?.character || "") : (s.speed || "")), ...(craft ? [tile("space", s.speed?.starship || ""), tile("velocity", s.maxVelocity), tile("hyperdrive", s.hyperdrive), tile("crew", s.crew), tile("passengers", s.passengers || ""), tile("cargo", s.cargo), tile("consumables", s.consumables)] : [tile("level", s.level)])].filter(Boolean),
      facts: [fact("systems", craft ? names("vehicleSystem") : names("droidSystem")), fact("weapons", names("weapon")), fact("gear", names("equipment")), fact("skills", skills), fact("feats", craft ? "" : [names("feat"), names("talent")].filter(Boolean).join(", "))].filter(Boolean), text: said + await rich(s.notes) });
  }
  // The very numbers the thing's own sheet opens on.
  const shown = (await doc.sheet._prepareContext({ parts: [] })).display ?? {}, fitted = (doc.parent?.itemTypes.upgrade ?? []).filter(u => (u !== doc) && (u.system.fittedTo === doc.id));
  return draw({ ...shown, tiles: (shown.tiles ?? []).filter(t => t.label !== game.i18n.localize("SAGA.Sheet.tile.cost")), text: said + ((await rich(s.description)) || `<p>${escape(T("noText"))}</p>`),
    fitted: await Promise.all(fitted.map(async u => `<li><strong>${escape(u.name)}</strong>${await rich(u.system.description)}</li>`)) });
}

/** What both windows share: one listener for everything pressed, places kept when they are drawn again. */
class ShopWindow extends foundry.applications.api.ApplicationV2 {
  /** Lists that keep their place, and fields that keep the cursor. */
  static KEEP = [".scrolls"];

  /** Open a product to read all there is about it, or close it. */
  detail = "";
  async look(k, holder) { const on = this.open !== k; this.open = on ? k : ""; this.detail = on ? await detailOf(productOf(await products(), holder, k)) : ""; }

  /** @override */
  _replaceHTML(result, content) {
    const scrolls = [...content.querySelectorAll(".scrolls")].map(el => [el.dataset.keep, el.scrollTop]), on = document.activeElement;
    const focus = content.contains(on) ? (on.dataset.f ? `[data-f="${on.dataset.f}"]` : (on.dataset.price ? `[data-price="${CSS.escape(on.dataset.price)}"]` : (on.dataset.do && on.dataset.k) ? `[data-do="${on.dataset.do}"][data-k="${CSS.escape(on.dataset.k)}"]` : "")) : "";
    const at = focus && on.setSelectionRange && (on.type !== "number") ? on.selectionStart : null;
    content.innerHTML = result;
    for ( const [keep, top] of scrolls ) { const el = content.querySelector(`.scrolls[data-keep="${keep}"]`); if ( el ) el.scrollTop = top; }
    const back = focus && content.querySelector(focus);
    if ( back ) { back.focus(); if ( at !== null ) try { back.setSelectionRange(at, at); } catch { /* a field with no cursor */ } }
    if ( content.dataset.wired ) return;
    content.dataset.wired = "1";
    content.addEventListener("click", async event => {
      const hit = event.target.closest("[data-do]");
      if ( !hit || hit.disabled || !content.contains(hit) ) return;
      hit.disabled = true;
      try { await this.act(hit.dataset.do, hit.dataset, event); } finally { hit.disabled = false; }
    });
    content.addEventListener("input", event => this.typed?.(event.target));
    content.addEventListener("change", event => this.changed?.(event.target));
    content.addEventListener("dragover", event => event.preventDefault());
    content.addEventListener("drop", event => this.dropped?.(event));
  }
}

/* -------------------------------------------- */
/*  The market                                  */
/* -------------------------------------------- */

class Market extends ShopWindow {
  static DEFAULT_OPTIONS = { id: "saga-market", classes: ["saga", "saga-shop"], tag: "div", window: { icon: "fa-solid fa-store", resizable: true }, position: { width: 1060, height: 700 } };

  at = ""; shelf = ""; find = ""; open = ""; who = ""; fresh = ""; carts = {}; sizes = {};

  get title() { return T("title"); }

  /** The characters this user can shop for. */
  get buyers() {
    const issue = this.vendor?.issue;
    if ( issue ) return game.actors.filter(a => a.isOwner && issue.for.includes(a.uuid));
    const mine = game.actors.filter(a => (a.type === "character") && a.isOwner), led = game.user.isGM ? mine.filter(a => a.hasPlayerOwner) : mine;
    return led.length ? led : mine;
  }
  get actor() {
    const own = game.actors.get(this.who), list = this.buyers;
    if ( own?.isOwner && (!this.vendor?.issue || list.includes(own)) ) return own;
    if ( this.vendor?.issue ) return list.find(a => a === game.user.character) ?? list[0] ?? null;
    const mine = game.user.character;
    return (mine?.isOwner && (mine.type === "character")) ? mine : (list[0] ?? null);
  }
  /** The vendor that is open; the GM may look into one that is hidden. */
  get vendor() { const v = this.at ? vendor(this.at) : null; return v && mayDeal(v) ? v : null; }
  get cart() { return this.carts[`${this.at}|${this.actor?.id ?? ""}`] ??= {}; }

  /** @override */
  async _renderHTML() {
    const all = await products(), v = this.vendor, actor = this.actor;
    const buyers = this.buyers, purse = v?.issue ? `<div class="purse"><span>${escape(cr(v.issue.left.gear))}</span><small>${escape(T("toDraw"))}</small></div>${(v.issue.left.ships !== undefined) ? `<div class="purse"><span>${escape(cr(v.issue.left.ships))}</span><small>${escape(T("shipsToDraw"))}</small></div>` : ""}` : actor ? `<div class="purse"><span>${escape(cr(actor.system.credits ?? 0))}</span><small>${escape(game.i18n.localize("SAGA.Credits"))}</small></div>` : "";
    const who = (buyers.length > 1) ? `<label class="who">${escape(T("buyer"))} <select data-f="who">${option(buyers.map(a => [a.id, a.name]), actor?.id)}</select></label>` : `<span class="who">${escape(actor?.name ?? "")}</span>`;
    const bar = inner => `<header class="sh-bar">${inner}<span class="grow"></span>${who}${purse}</header>`;
    if ( !v ) {
      const shut = locked() && !game.user.isGM, list = shut ? [] : vendors().filter(x => x.open);
      return `<div class="sh market">${bar(`<b>${escape(T("whereTo"))}</b>`)}<div class="cards scrolls" data-keep="cards">${list.map(x => {
        const wares = forSale(x, all), shelves = [...new Set(wares.map(p => p.shelf))].sort((a, b) => wares.filter(p => p.shelf === b).length - wares.filter(p => p.shelf === a).length);
        return `<button type="button" class="vcard" data-do="enter" data-k="${x.id}"><img src="${escape(x.img)}" alt=""><span class="in"><strong>${escape(x.name)}</strong>${x.keeper ? `<small>${escape(x.keeper)}</small>` : ""}<span class="say">${escape(x.text)}</span>
          <span class="sells">${shelves.slice(0, 4).map(s => `<i>${escape(s)}</i>`).join("")}${shelves.length > 4 ? `<i>+${shelves.length - 4}</i>` : ""}</span></span>${x.discount > 0 ? `<em class="off">${escape(T("off", { n: x.discount }))}</em>` : ""}</button>`;
      }).join("") || `<p class="hint none">${escape(T(shut ? "closed" : "noVendors"))}</p>`}</div></div>`;
    }
    const wares = forSale(v, all), shelves = [...new Set(wares.map(p => p.shelf))].sort();
    if ( !shelves.includes(this.shelf) && !(this.shelf === SELL && actor && !v.issue) ) this.shelf = "";
    const mine = (actor && !v.issue) ? actor.items.filter(sellable) : [];
    return `<div class="sh shop">${bar(`<button type="button" data-do="leave"><i class="fa-solid fa-chevron-left" inert></i> ${escape(T("allVendors"))}</button><b>${escape(v.name)}</b>${v.discount > 0 ? `<em class="off">${escape(T("off", { n: v.discount }))}</em>` : ""}`)}
      <div class="sh-cols">
        <aside class="keeper scrolls" data-keep="keeper"><img src="${escape(v.img)}" alt="">${v.keeper ? `<strong>${escape(v.keeper)}</strong>` : ""}<p>${escape(v.text)}</p>
          ${mayHaggle(v) ? `<p class="mood ${v.mood}">${escape(T(`mood.${v.mood}`))}</p>` : v.issue ? "" : `<p class="mood">${escape(T("noHaggling"))}</p>`}
          <nav>${[["", T("everything"), wares.length], ...shelves.map(s => [s, s, wares.filter(p => p.shelf === s).length])].map(([k, label, n]) => `<button type="button" class="line${this.shelf === k ? " on" : ""}" data-do="shelf" data-k="${escape(k)}"><span>${escape(label)}</span><small>${n}</small></button>`).join("")}${(actor && !v.issue) ? `<button type="button" class="line${this.shelf === SELL ? " on" : ""}" data-do="shelf" data-k="${SELL}"><span><i class="fa-solid fa-coins" inert></i> ${escape(T("sellYours"))}</span><small>${mine.length}</small></button>` : ""}${shopLines(v)}</nav></aside>
        <section class="wares"><div class="seek"><input type="search" data-f="find" value="${escape(this.find)}" placeholder="${escape(T("search"))}" autocomplete="off"></div><ul class="scrolls" data-keep="wares">${this.shelf === SELL ? this.#mine(mine) : this.#rows(v, wares, actor)}</ul></section>
        <aside class="slip">${this.#bill(v, all, actor)}</aside>
      </div></div>`;
  }

  #rows(v, wares, actor) {
    const list = filtered(wares, { find: this.find, shelf: this.shelf }).sort((a, b) => a.shelf.localeCompare(b.shelf) || a.name.localeCompare(b.name));
    let shelf = null;
    return list.slice(0, SHOWN).map(p => {
      const c = costTo(actor, v, p), n = this.cart[p.key] ?? 0, head = (!this.shelf && (shelf !== p.shelf)) ? `<li class="head"><h4>${escape(shelf = p.shelf)}</h4></li>` : "";
      return `${head}<li class="ware${n ? " in" : ""}"><img src="${escape(p.img)}" alt="" loading="lazy"><button type="button" class="name" data-do="look" data-k="${escape(p.key)}" aria-expanded="${this.open === p.key}">${escape(p.name)}</button><span class="what">${escape(p.what)}</span>${tag(p.av)}
        <span class="price">${c.price < c.was ? `<s>${escape(cr(c.was))}</s> ` : ""}${escape(cr(c.price))}</span><button type="button" class="put" data-do="add" data-k="${escape(p.key)}" aria-label="${escape(T("addOne", { name: p.name }))}">${n ? `<b>${n}</b>` : ""}<i class="fa-solid fa-plus" inert></i></button>
        ${p.one ? `<span class="one">${escape(leftWord(p))}</span>` : ""}${this.open === p.key ? this.detail : ""}</li>`;
    }).join("") + (list.length > SHOWN ? `<li class="more hint">${escape(T("more", { n: list.length - SHOWN }))}</li>` : "") || `<li class="hint none">${escape(T("nothing"))}</li>`;
  }

  /** What the character could sell here: each thing they carry that has a price, and what it fetches. */
  #mine(list) {
    const low = this.find.trim().toLowerCase();
    return list.filter(i => !low || i.name.toLowerCase().includes(low)).sort((a, b) => a.name.localeCompare(b.name)).map(i => { const n = i.system.quantity ?? 1;
      return `<li class="ware mine"><img src="${escape(i.img)}" alt="" loading="lazy"><span class="name">${escape(i.name)}${n > 1 ? ` <small>${n}</small>` : ""}</span>
        <span class="price">${escape(cr(saleOf(i, 1)))}</span><button type="button" class="put" data-do="sell" data-k="${i.id}" aria-label="${escape(T("sellThis", { name: i.name }))}" data-tooltip="${escape(T("sellThis", { name: i.name }))}"><i class="fa-solid fa-coins" inert></i></button></li>`; }).join("") || `<li class="hint none">${escape(T("sellNone"))}</li>`;
  }

  /** What is in the cart and still for sale. */
  #lines(v, all) { const sale = new Map(forSale(v, all).map(p => [p.key, p])); return Object.entries(this.cart).filter(([k, n]) => (n > 0) && sale.has(k)).map(([k, n]) => ({ product: sale.get(k), n: Math.min(n, leftOf(sale.get(k))), size: this.sizes[k] ?? sale.get(k).size ?? "" })); }

  #bill(v, all, actor) {
    const lines = this.#lines(v, all).map(l => ({ ...l, ...costTo(actor, v, l.product, l.size) }));
    if ( actor ) waiveFees(actor, lines);
    const ships = v.issue && (v.issue.left.ships !== undefined), space = l => ships && STARSHIPS.includes(l.product.shelf), total = lines.filter(l => !space(l)).reduce((sum, l) => sum + ((l.price + l.fee) * l.n), 0), have = v.issue ? v.issue.left.gear : (actor?.system.credits ?? 0);
    const fleet = lines.filter(space).reduce((sum, l) => sum + (l.price * l.n), 0), over = ships && (fleet > v.issue.left.ships);
    return `<h4>${escape(v.name)}</h4><div class="lines scrolls" data-keep="bill">${lines.map(l => {
      const bonus = actor ? haggleBonus(actor, l.product) : 0, b = dealOf(actor, v, l.product.key), k = escape(l.product.key);
      return `<div class="li"><div class="top"><span>${escape(l.product.name)}</span><span>${b?.ok ? `<s>${escape(cr(l.full * l.n))}</s> ` : ""}${escape(cr(l.price * l.n))}</span></div>
        ${l.product.sizes ? `<label class="fits">${escape(T("fits"))} <select data-size="${k}">${option(Object.keys(l.product.sizes).map(s => [s, sizeName(s)]), l.size)}</select></label>` : ""}
        ${l.fee ? `<div class="fee"><span>${escape(T("fee", { licence: T(`licence.${licenceOf(l.product.av)}`) }))}</span><span>${escape(cr(l.fee * l.n))}</span></div>` : ""}
        ${b ? `<div class="deal"><span class="stamp ${b.ok ? "good" : "bad"}${this.fresh === l.product.key ? " fresh" : ""}">${escape(T(b.ok ? "halfPrice" : "noDeal"))}</span><small>${escape(T(b.vs === "skill" ? "againstThem" : "againstDc", { total: b.total, need: b.need }))}</small></div>`
          : (actor && mayHaggle(v)) ? `<div class="deal"><button type="button" data-do="haggle" data-k="${k}">${escape(T("haggle", { bonus: sign(bonus) }))}</button><button type="button" data-do="calm" data-k="${k}">${escape(T("take10", { total: 10 + bonus }))}</button></div>` : ""}
        <div class="count"><button type="button" data-do="less" data-k="${k}" aria-label="${escape(T("oneLess", { name: l.product.name }))}">−</button><b>${l.n}</b><button type="button" data-do="add" data-k="${k}" aria-label="${escape(T("addOne", { name: l.product.name }))}">+</button><button type="button" class="rm" data-do="drop" data-k="${k}">${escape(T("remove"))}</button></div></div>`;
    }).join("") || `<p class="empty">${escape(T("emptyBill"))}</p>`}</div>
      <div class="total"><span>${escape(T("total"))}</span><b>${escape(cr(total))}</b></div>
      ${ships ? `<div class="total"><span>${escape(T("ships"))}</span><b>${escape(cr(fleet))}</b></div><p class="${over ? "short" : "left"}">${escape(T(over ? "short" : "leaves", { n: cr(Math.abs(v.issue.left.ships - fleet)) }))}</p>` : ""}
      ${total > have ? `<p class="short">${escape(T("short", { n: cr(total - have) }))}</p>` : lines.length ? `<p class="left">${escape(T("leaves", { n: cr(have - total) }))}</p>` : ""}
      <button type="button" class="pay" data-do="pay" ${!lines.length || (total > have) || over || !actor ? "disabled" : ""}>${escape(T(v.issue ? "take" : "pay"))}</button>`;
  }

  /** Typing narrows the list where it stands. */
  async typed(el) {
    if ( el.dataset.f !== "find" ) return;
    this.find = el.value;
    const v = this.vendor, all = await products();
    if ( v ) this.element.querySelector(".wares ul").innerHTML = this.#rows(v, forSale(v, all), this.actor);
  }
  changed(el) { if ( el.dataset.size ) { this.sizes[el.dataset.size] = el.value; return this.render(); } if ( el.dataset.f === "who" ) { this.who = el.value; this.render(); } }

  async act(what, { k }) {
    const v = this.vendor, all = await products(), actor = this.actor;
    if ( v && await shopAct(what, v, actor, this) ) return;
    switch ( what ) {
      case "enter": Object.assign(this, { at: k, shelf: "", find: "", open: "" }); break;
      case "leave": this.at = ""; break;
      case "shelf": this.shelf = k; { const ul = this.element.querySelector(".wares ul"); if ( ul ) ul.scrollTop = 0; } break;
      case "look": await this.look(k, v); break;
      case "add": this.cart[k] = Math.min(leftOf(productOf(all, v, k)), (this.cart[k] ?? 0) + 1); break;
      case "less": this.cart[k] = Math.max(0, (this.cart[k] ?? 0) - 1); break;
      case "sell": if ( v && actor?.items.get(k) ) await sell(actor, actor.items.get(k), null, { to: v }); break;
      case "drop": delete this.cart[k]; break;
      case "haggle": case "calm": if ( v && actor ) { const b = await haggle(actor, v, productOf(all, v, k), { calm: what === "calm" }); if ( !b ) return; this.fresh = k; await this.render(); this.fresh = ""; return; } break;
      case "pay": if ( v && actor && await checkout(actor, v, this.#lines(v, all)) ) { this.carts[`${v.id}|${actor.id}`] = {}; if ( !v.issue ) ui.notifications.info(T("thanks", { name: v.keeper || v.name })); } break;
    }
    return this.render();
  }
}

/* -------------------------------------------- */
/*  The GM's workbench                          */
/* -------------------------------------------- */

const SCOPES = ["stock", "on", "off", "all"];

class Workbench extends ShopWindow {
  static DEFAULT_OPTIONS = { id: "saga-shop-bench", classes: ["saga", "saga-shop"], tag: "div", window: { icon: "fa-solid fa-store", resizable: true }, position: { width: 1240, height: 780 } };

  tab = "vendors"; at = ""; pack = ""; group = "Weapons"; scope = "stock"; shelves = new Set(); many = 20; last = null; find = ""; max = 0; hide = new Set(); open = "";

  get title() { return T("title"); }

  /** What is being worked on: a vendor, or a pack in the same shape. */
  async holder() {
    const all = await products();
    if ( this.tab === "vendors" ) { const list = vendors(); return list.find(v => v.id === this.at) ?? list[0] ?? null; }
    const list = packs(), p = list.find(x => x.id === this.pack) ?? list[0];
    return { ...p, stock: packStock(p, all), own: p.own ?? [] };
  }

  /** Change it, and keep it. */
  async edit(fn) {
    const h = await this.holder();
    if ( !h ) return;
    if ( this.tab === "vendors" ) return changeVendor(h.id, fn);
    fn(h);
    h.stock = h.stock.filter(s => s.on);
    return savePack(h);
  }

  /** Everything the list is narrowed from: what is in the shop, or everything there is. */
  #pool(h, all) {
    const on = new Map(h.stock.map(s => [s.k, s.on]));
    const held = h.stock.map(s => productOf(all, h, s.k)).filter(Boolean);
    if ( this.scope === "all" ) return [...held.filter(p => p.from === "own"), ...all.values()];
    return held.filter(p => (this.scope === "stock") || (on.get(p.key) === (this.scope === "on")));
  }
  #found(h, all) { return filtered(this.#pool(h, all), this).sort((a, b) => a.shelf.localeCompare(b.shelf) || a.name.localeCompare(b.name)); }

  /** @override */
  async _renderHTML() {
    const all = await products(), h = await this.holder(), isV = this.tab === "vendors", list = isV ? vendors() : packs();
    const tabs = `<div class="tabs">${["vendors", "packs"].map(t => `<button type="button" class="${this.tab === t ? "on" : ""}" data-do="tab" data-k="${t}">${escape(T(`tab.${t}`))}</button>`).join("")}</div>`;
    const roster = isV ? list.map(v => `<div class="vend${v.id === h?.id ? " on" : ""}"><button type="button" class="line" data-do="go" data-k="${v.id}"><img src="${escape(v.img)}" alt=""><span>${escape(v.name)}</span></button><button type="button" class="lamp${v.open ? " on" : ""}" data-do="lamp" data-k="${v.id}" aria-pressed="${v.open}">${escape(T(v.open ? "open" : "hidden"))}</button></div>`).join("")
      : [...new Set(list.map(p => p.group))].map(g => `<h4>${escape(g)}</h4>${list.filter(p => p.group === g).map(p => `<button type="button" class="line${p.id === h?.id ? " on" : ""}" data-do="go" data-k="${p.id}"><span>${escape(p.name)}</span>${p.changed ? `<small>${escape(T("changedPack"))}</small>` : !p.made ? `<small>${escape(T("yours"))}</small>` : ""}</button>`).join("")}`).join("");
    return `<div class="sh bench"><nav class="roster">${tabs}<button type="button" class="new" data-do="new"><i class="fa-solid fa-plus" inert></i> ${escape(T(isV ? "newVendor" : "newPack"))}</button><div class="scrolls" data-keep="roster-${this.tab}">${roster}</div>
        <button type="button" class="shutter${locked() ? " shut" : ""}" data-do="lock" aria-pressed="${locked()}"><i class="fa-solid ${locked() ? "fa-lock" : "fa-lock-open"}" inert></i> ${escape(T(locked() ? "lockedAll" : "lockAll"))}</button>
        ${isV && !locked() && list.some(v => v.open) ? `<button type="button" data-do="call"><i class="fa-solid fa-bullhorn" inert></i> ${escape(T("callPlayers"))}</button>` : ""}</nav>
      ${h ? `<section class="stock">${isV ? this.#crates(h, all) : ""}${this.#tools(h, all)}<ul class="scrolls" data-keep="stock">${this.#rows(h, all)}</ul></section><aside class="about scrolls" data-keep="about">${isV ? this.#vendor(h) : this.#pack(h)}</aside>` : `<section class="stock"><p class="hint none">${escape(T("firstVendor"))}</p></section>`}</div>`;
  }

  #crates(v, all) {
    const list = packs(), groups = [...new Set(list.map(p => p.group))], on = new Set(v.stock.filter(s => s.on).map(s => s.k));
    if ( !groups.includes(this.group) ) this.group = groups[0];
    return `<h3>${escape(T("fill"))}</h3><div class="groups">${groups.map(g => `<button type="button" class="${g === this.group ? "on" : ""}" data-do="group" data-k="${escape(g)}">${escape(g)}</button>`).join("")}</div>
      <div class="crates">${list.filter(p => p.group === this.group).map(p => { const s = packStock(p, all), n = s.filter(e => on.has(e.k)).length, full = s.length && (n === s.length);
        return `<button type="button" class="crate${full ? " on" : ""}" data-do="crate" data-k="${escape(p.id)}" data-tooltip="${escape(s.slice(0, 12).map(e => productOf(all, p, e.k)?.name).filter(Boolean).join(", ") + (s.length > 12 ? "…" : ""))}"><strong>${escape(p.name)}</strong><small>${escape(full ? T("crateIn") : n ? T("cratePart", { n, of: s.length }) : T("crateN", { n: s.length }))}</small></button>`; }).join("")}</div>`;
  }

  #tools(h, all) {
    const shelves = [...new Set([...all.values(), ...this.#pool(h, all)].map(p => p.shelf))].sort(), sale = h.stock.filter(s => s.on).length;
    return `<h3>${escape(T("wares"))} <small>${escape(T(this.tab === "vendors" ? "forSaleN" : "crateN", { n: sale }))}</small></h3>
      <div class="filters"><input type="search" data-f="find" value="${escape(this.find)}" placeholder="${escape(T("search"))}" autocomplete="off">
        <select data-f="shelf" aria-label="${escape(T("shelf"))}">${option([["", T(this.shelves.size ? "addShelf" : "allShelves")], ...shelves.filter(s => !this.shelves.has(s)).map(s => [s, s])], "")}</select>
        <label>${escape(T("upTo"))} <input type="number" data-f="max" min="0" step="50" value="${this.max || ""}" placeholder="${escape(T("any"))}"></label></div>
      ${this.shelves.size ? `<div class="groups picked">${[...this.shelves].map(s => `<button type="button" class="on" data-do="unshelf" data-k="${escape(s)}" aria-label="${escape(T("dropShelf", { name: s }))}">${escape(s)} <i class="fa-solid fa-xmark" inert></i></button>`).join("")}</div>` : ""}
      <div class="filters"><div class="groups">${SCOPES.filter(s => (this.tab === "vendors") || ["stock", "all"].includes(s)).map(s => `<button type="button" class="${this.scope === s ? "on" : ""}" data-do="scope" data-k="${s}">${escape(T(`scope.${this.tab === "packs" && s === "stock" ? "pack" : s}`))}</button>`).join("")}</div>
        <div class="groups lics">${["", "licensed", "restricted", "military", "illegal"].map(k => `<button type="button" class="${this.hide.has(k) ? "" : "on"}" data-do="licence" data-k="${k}" aria-pressed="${!this.hide.has(k)}">${escape(T(`licence.${k || "none"}`))}</button>`).join("")}</div></div>
      <div class="bulk">${this.#bulk(h, all)}</div>
      <div class="bulk draw">${this.#draw(h, all)}</div>`;
  }

  #bulk(h, all) {
    const n = this.#found(h, all).length, isV = this.tab === "vendors";
    return `<span>${escape(T("shown", { n }))}</span><button type="button" data-do="allOn" ${n ? "" : "disabled"}>${escape(T(isV ? "allOn" : "packAll"))}</button><button type="button" data-do="allOff" ${n ? "" : "disabled"}>${escape(T(isV ? "allOff" : "packNone"))}</button><span class="grow"></span><button type="button" data-do="own"><i class="fa-solid fa-plus" inert></i> ${escape(T("ownProduct"))}</button>`;
  }

  /** What a random draw can draw from: everything the filters allow that has a price and is not here already. */
  #drawable(h, all) { const on = new Set(h.stock.filter(s => s.on).map(s => s.k)); return filtered([...all.values()], this).filter(p => (p.price > 0) && !on.has(p.key)); }

  #draw(h, all) {
    const n = this.#drawable(h, all).length, l = (this.last?.id === h.id) ? this.last : null;
    return `<button type="button" data-do="random" ${n ? "" : "disabled"}><i class="fa-solid fa-shuffle" inert></i> ${escape(T("random"))}</button><input type="number" data-f="many" min="1" value="${this.many}" aria-label="${escape(T("howMany"))}"><span>${escape(T("drawFrom", { n }))}</span>${l ? `<button type="button" data-do="undraw"><i class="fa-solid fa-rotate-left" inert></i> ${escape(T("undraw", { n: l.keys.length }))}</button>` : ""}`;
  }

  #rows(h, all) {
    const list = this.#found(h, all), stock = new Map(h.stock.map(s => [s.k, s])), isV = this.tab === "vendors";
    let shelf = null;
    return list.slice(0, SHOWN).map(p => {
      const s = stock.get(p.key), on = !!s?.on, k = escape(p.key), head = (shelf !== p.shelf) ? `<li class="head"><h4>${escape(shelf = p.shelf)}</h4></li>` : "", priceless = on && !((s?.price ?? p.price) > 0);
      return `${head}<li class="ware${on ? "" : " off"}"><button type="button" class="lamp${on ? " on" : ""}" data-do="flip" data-k="${k}" aria-pressed="${on}" aria-label="${escape(p.name)}">${escape((isV && !on && p.sold) ? T("sold") : T(isV ? (on ? "available" : "not") : (on ? "inPack" : "notIn")))}</button><img src="${escape(p.img)}" alt="" loading="lazy">
        <button type="button" class="name" data-do="look" data-k="${k}" aria-expanded="${this.open === p.key}">${escape(p.name)}</button><span class="what">${escape(p.what)}</span>${priceless ? `<span class="lic illegal">${escape(T("needsPrice"))}</span>` : ""}${tag(p.av)}
        <label class="cost">${escape(T("credits", { n: "" }).trim())} <input type="number" min="0" data-price="${k}" value="${s?.price ?? ""}" placeholder="${p.price || "?"}" aria-label="${escape(T("priceOf", { name: p.name }))}"></label>
        ${p.one ? `<span class="one">${escape((!on && p.sold) ? T("soldTo", { name: p.sold.name }) : leftWord(p))}</span>` : ""}
        ${this.open === p.key ? `${this.detail}<div class="text">${p.from === "own" ? `<button type="button" class="${p.one ? "on" : ""}" data-do="one" data-k="${k}" aria-pressed="${!!p.one}">${escape(T("onlyOne"))}</button>` : ""}${p.uuid ? `<button type="button" data-do="sheet" data-k="${k}">${escape(T("openSheet"))}</button>` : ""}${p.from === "own" ? `<button type="button" data-do="editOwn" data-k="${k}">${escape(T("change"))}</button>` : ""}${s ? `<button type="button" data-do="out" data-k="${k}">${escape(T("takeOut"))}</button>` : ""}</div>` : ""}</li>`;
    }).join("") + (list.length > SHOWN ? `<li class="more hint">${escape(T("more", { n: list.length - SHOWN }))}</li>` : "") || `<li class="hint none">${escape(T(h.stock.length ? "nothing" : "emptyShop"))}</li>`;
  }

  #vendor(v) {
    const dc = haggleDc(v), deals = game.actors.filter(a => haggledBy(a).some(x => x.v === v.id)), can = mayHaggle(v);
    const set = (f, list, at) => `<div class="groups">${list.map(([k, label]) => `<button type="button" class="${k === at ? "on" : ""}" data-do="set" data-f="${f}" data-k="${escape(k)}">${escape(label)}</button>`).join("")}</div>`;
    return `<button type="button" class="face" data-do="face" aria-label="${escape(T("picture"))}"><img src="${escape(v.img)}" alt=""></button>
      <label>${escape(T("name"))}<input type="text" data-f="name" value="${escape(v.name)}"></label><label>${escape(T("keeper"))}<input type="text" data-f="keeper" value="${escape(v.keeper)}"></label>
      <label>${escape(T("text"))}<textarea data-f="text" rows="3">${escape(v.text)}</textarea></label>
      <label class="side">${escape(T("discount"))}<span><input type="number" data-f="discount" min="0" max="100" value="${v.discount}"> %</span></label>
      <h3>${escape(T("haggling"))}</h3>${set("haggles", [["1", T("allowed")], ["", T("notAllowed")]], v.haggles ? "1" : "")}
      ${v.haggles ? `<label>${escape(T("attitude"))}<select data-f="mood">${option(SAGA.attitudes.map(m => [m, `${T(`mood.${m}`)}${SAGA.shop.haggleDc[m] ? ` · DC ${SAGA.shop.haggleDc[m]}` : ` · ${T("wont")}`}`]), v.mood)}</select></label>
        ${dc === null ? "" : `${set("vs", [["dc", T("vsDc", { dc })], ["skill", T("vsSkill")]], v.vs)}${v.vs === "skill" ? `<label class="side">${escape(T("theirBonus"))}<input type="number" data-f="skill" value="${v.skill}"></label>` : ""}`}` : ""}
      ${deals.length ? `<ul class="deals">${deals.flatMap(a => haggledBy(a).filter(x => x.v === v.id).map(x => `<li class="${x.ok ? "good" : "bad"}"><span>${escape(a.name)} · ${escape(x.name)}</span><b>${escape(T(x.ok ? "halfPrice" : "noDeal"))}</b><button type="button" data-do="clear" data-k="${escape(x.k)}" data-a="${a.id}" aria-label="${escape(T("clearOne"))}" data-tooltip="${escape(T("clearOne"))}"><i class="fa-solid fa-rotate-left" inert></i></button></li>`)).join("")}</ul><button type="button" data-do="clear">${escape(T("clearAll"))}</button>` : ""}
      <h3>${escape(T("licences"))}</h3>${set("law", ["fee", "black", "none"].map(k => [k, T(`law.${k}`)]), v.law)}
      ${stockKey(v)}
      <div class="ends"><button type="button" data-do="preview">${escape(T("preview"))}</button><button type="button" data-do="asPack">${escape(T("asPack"))}</button><button type="button" data-do="copy">${escape(T("copy"))}</button><button type="button" data-do="delete">${escape(T("delete"))}</button></div>`;
  }

  #pack(p) {
    const groups = [...new Set(packs().map(x => x.group))];
    return `<label>${escape(T("name"))}<input type="text" data-f="name" value="${escape(p.name)}"></label>
      <label>${escape(T("group"))}<input type="text" data-f="group" value="${escape(p.group)}" list="saga-shop-groups"></label><datalist id="saga-shop-groups">${groups.map(g => `<option value="${escape(g)}">`).join("")}</datalist>
      <div class="ends"><button type="button" data-do="copy">${escape(T("copy"))}</button>${p.made ? (p.changed ? `<button type="button" data-do="delete">${escape(T("restore"))}</button>` : "") : `<button type="button" data-do="delete">${escape(T("delete"))}</button>`}</div>`;
  }

  async typed(el) {
    if ( el.dataset.f === "many" ) { this.many = Math.max(1, Math.floor(Number(el.value) || 1)); return; }
    if ( el.dataset.f === "find" ) this.find = el.value;
    else if ( el.dataset.f === "max" ) this.max = Number(el.value) || 0;
    else return;
    const all = await products(), h = await this.holder();
    this.element.querySelector(".stock > ul").innerHTML = this.#rows(h, all);
    this.element.querySelector(".stock .bulk").innerHTML = this.#bulk(h, all);
    this.element.querySelector(".stock .draw").innerHTML = this.#draw(h, all);
  }

  async changed(el) {
    const f = el.dataset.f;
    if ( el.dataset.price !== undefined ) {
      const price = (el.value === "") ? null : Math.max(0, Math.round(Number(el.value) || 0)), k = el.dataset.price;
      return this.edit(h => { const s = h.stock.find(x => x.k === k); if ( s ) s.price = price; else if ( price !== null ) h.stock.push({ k, on: true, price }); });
    }
    if ( f === "shelf" ) { if ( el.value ) this.shelves.add(el.value); return this.render(); }
    if ( !f || ["find", "max", "many"].includes(f) ) return;
    const value = (f === "discount") ? Math.min(100, Math.max(0, Number(el.value) || 0)) : (f === "skill") ? Math.round(Number(el.value) || 0) : String(el.value).trim();
    if ( ["name", "group"].includes(f) && !value ) return this.render();
    return this.edit(h => { h[f] = value; });
  }

  /** An item or a craft dropped here is a product of this shop's. */
  async dropped(event) {
    event.preventDefault();
    let data; try { data = JSON.parse(event.dataTransfer.getData("text/plain")); } catch { return; }
    const doc = data?.uuid ? await fromUuid(data.uuid) : null, all = await products();
    if ( !["Item", "Actor"].includes(doc?.documentName) ) return;
    const known = [...all.values()].find(p => (p.uuid === doc.uuid) && !p.used);
    if ( known ) return this.edit(h => { h.stock = withStock(h.stock, [{ k: known.key }]); });
    if ( (doc.documentName === "Actor") && !["vehicle", "droid", "npc"].includes(doc.type) && !doc.system.hasDroidSystems ) return ui.notifications.warn(T("notForSale", { name: doc.name }));
    // A customised thing is sold as it stands: its nickname, its upgrades, whatever was changed on it. There is one of it.
    const { namesOf } = await import("./workshop.mjs"), craft = doc.documentName === "Actor", mine = !craft && !doc.pack, fitted = (doc.parent?.itemTypes?.upgrade ?? []).filter(u => u.system.fittedTo === doc.id);
    const key = `own:${foundry.utils.randomID(8)}`, text = String(doc.system.description ?? doc.system.notes ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    const cost = (Number(String(doc.system.cost ?? "").replace(/,/g, "").replace(/[^\d].*$/, "")) || 0) + fitted.reduce((sum, u) => sum + ((u.system.cost ?? 0) * (u.system.worthTimes ?? 1)), 0);
    Object.assign(this, { scope: "stock", shelves: new Set(), find: "", max: 0, open: "" });
    return this.edit(h => { (h.own ??= []).push({ key, name: (mine && ("nickname" in doc.system)) ? namesOf(doc).shown : doc.name, img: doc.img, price: cost, one: craft ? !doc.pack : mine, ...((mine && (doc.system.quantity > 1)) ? { left: doc.system.quantity } : {}), ...(mine ? { data: snapshot(doc) } : {}), what: (mine && doc.system.nickname) ? namesOf(doc).built : "", shelf: T("ownShelf"), text, ...(mine ? {} : { uuid: doc.uuid }), av: [...(doc.system.availability ?? [])].filter(a => SAGA.availabilities.includes(a)), actor: doc.documentName === "Actor" }); h.stock.push({ k: key, on: true }); });
  }

  /** The GM's own product: anything with a name and a price. */
  async #ask(own = {}) {
    return D2().prompt({ window: { title: T("ownProduct"), icon: "fa-solid fa-tag" }, classes: ["saga", "saga-roll-window"], position: { width: 440 }, rejectClose: false,
      content: `<div class="saga-roll-dialog"><div class="form-group"><label>${escape(T("name"))}</label><div class="form-fields"><input type="text" name="name" value="${escape(own.name ?? "")}" autofocus required></div></div>
        <div class="form-group"><label>${escape(T("price"))}</label><div class="form-fields"><input type="number" name="price" min="0" value="${own.price ?? ""}"></div></div>
        <div class="form-group"><label>${escape(T("shelf"))}</label><div class="form-fields"><input type="text" name="shelf" value="${escape(own.shelf ?? T("ownShelf"))}"></div></div>
        <div class="form-group"><label>${escape(T("licences"))}</label><div class="form-fields"><select name="av">${option(["", "licensed", "restricted", "military", "illegal"].map(k => [k, T(`licence.${k || "none"}`)]), licenceOf(own.av))}</select></div></div>
        ${own.uuid || own.data ? "" : `<div class="form-group"><label>${escape(T("kind"))}</label><div class="form-fields"><select name="service">${option([["", T("aThing")], ["1", T("aService")]], own.service ? "1" : "")}</select></div></div>`}
        <div class="form-group"><label>${escape(T("text"))}</label><div class="form-fields"><textarea name="text" rows="3">${escape(own.text ?? "")}</textarea></div></div></div>`,
      ok: { label: T("keep"), callback: form } });
  }

  async act(what, d) {
    const all = await products(), h = await this.holder(), isV = this.tab === "vendors", k = d.k;
    const shown = () => this.#found(h, all).map(p => ({ k: p.key }));
    switch ( what ) {
      case "tab": Object.assign(this, { tab: k, scope: "stock", shelves: new Set(), open: "" }); return this.render();
      case "go": this[isV ? "at" : "pack"] = k; Object.assign(this, { open: "", shelves: new Set() }); { const ul = this.element.querySelector(".stock > ul"); if ( ul ) ul.scrollTop = 0; } return this.render();
      case "group": this.group = k; return this.render();
      case "scope": this.scope = k; this.open = ""; return this.render();
      case "licence": if ( !this.hide.delete(k) ) this.hide.add(k); return this.render();
      case "look": await this.look(k, h); return this.render();
      case "one": return this.edit(v => { const o = (v.own ?? []).find(x => x.key === k); if ( o ) o.one = !o.one; });
      case "lock": return setLocked(!locked());
      case "call": callPlayers(); return ui.notifications.info(T("called"));
      case "lamp": return changeVendor(k, v => { v.open = !v.open; });
      case "new":
        if ( isV ) { const v = blankVendor(); this.at = v.id; Object.assign(this, { scope: "stock", shelves: new Set(), find: "", max: 0, hide: new Set() }); await changeVendors(list => { list.push(v); return list; }); }
        else { const p = { id: foundry.utils.randomID(8), group: T("yourPacks"), name: T("newPack"), stock: [], own: [] }; this.pack = p.id; this.scope = "all"; await savePack(p); }
        { const name = this.element.querySelector("[data-f=name]"); name?.focus(); name?.select(); } return;
      case "copy": { const c = foundry.utils.deepClone(h); c.id = foundry.utils.randomID(8); c.name = T("copyOf", { name: h.name }); this[isV ? "at" : "pack"] = c.id; if ( isV ) { c.open = false; return changeVendors(list => { list.push(c); return list; }); } delete c.made; delete c.changed; return savePack(c); }
      case "delete": {
        if ( !(await D2().confirm({ window: { title: h.name }, classes: ["saga"], content: `<p>${escape(T(isV ? "sureVendor" : h.made ? "sureRestore" : "surePack", { name: h.name }))}</p>`, rejectClose: false })) ) return;
        if ( !isV ) return dropPack(h.id);
        await clearHaggling(h); this.at = ""; return changeVendors(list => list.filter(v => v.id !== h.id));
      }
      case "asPack": { const p = { id: foundry.utils.randomID(8), group: T("yourPacks"), name: h.name, stock: foundry.utils.deepClone(h.stock.filter(s => s.on)), own: foundry.utils.deepClone(h.own ?? []) }; await savePack(p); Object.assign(this, { tab: "packs", pack: p.id, scope: "stock" }); return this.render(); }
      case "crate": {
        const p = packs().find(x => x.id === k), add = packStock(p, all), on = new Set(h.stock.filter(s => s.on).map(s => s.k)), full = add.every(s => on.has(s.k)), keys = new Set(add.map(s => s.k));
        return this.edit(v => { if ( full ) { v.stock = v.stock.filter(s => !keys.has(s.k)); v.own = (v.own ?? []).filter(o => !keys.has(o.key)); return; }
          for ( const o of p.own ?? [] ) if ( !(v.own ??= []).some(x => x.key === o.key) ) v.own.push(foundry.utils.deepClone(o));
          v.stock = withStock(v.stock, add); });
      }
      case "flip": return this.edit(v => { const s = v.stock.find(x => x.k === k); if ( s ) s.on = !s.on; else v.stock.push({ k, on: true }); });
      case "allOn": { const keys = shown(); return this.edit(v => { v.stock = withStock(v.stock, keys); }); }
      case "allOff": { const keys = new Set(shown().map(s => s.k)); return this.edit(v => { for ( const s of v.stock ) if ( keys.has(s.k) ) s.on = false; }); }
      case "unshelf": this.shelves.delete(k); return this.render();
      case "random": {
        const got = drawn(this.#drawable(h, all), this.many).map(p => p.key), was = h.stock.filter(s => got.includes(s.k)).map(s => s.k);
        this.last = { id: h.id, keys: got, was }; this.scope = "stock"; this.open = "";
        await this.edit(v => { v.stock = withStock(v.stock, got.map(x => ({ k: x }))); });
        return ui.notifications.info(T((got.length < this.many) ? "drewAll" : "drew", { n: got.length }));
      }
      case "undraw": { const { keys, was } = this.last; this.last = null; return this.edit(v => { v.stock = v.stock.filter(s => !keys.includes(s.k) || was.includes(s.k)).map(s => keys.includes(s.k) ? { ...s, on: false } : s); }); }
      case "out": return this.edit(v => { v.stock = v.stock.filter(s => s.k !== k); v.own = (v.own ?? []).filter(o => o.key !== k); });
      case "sheet": { const doc = await fromUuid(productOf(all, h, k)?.uuid); return doc?.sheet.render({ force: true }); }
      case "own": case "editOwn": {
        const old = (h.own ?? []).find(o => o.key === k), got = await this.#ask(old);
        if ( !got?.name?.trim() ) return;
        const made = { img: "icons/svg/item-bag.svg", ...old, key: old?.key ?? `own:${foundry.utils.randomID(8)}`, name: got.name.trim(), price: Math.max(0, Math.round(Number(got.price) || 0)), shelf: got.shelf.trim() || T("ownShelf"), av: got.av ? [got.av] : [], text: got.text.trim(), said: !!old && (old.said || (got.text.trim() !== old.text)), service: !!got.service };
        return this.edit(v => { v.own = [...(v.own ?? []).filter(o => o.key !== made.key), made]; v.stock = withStock(v.stock, [{ k: made.key }]); });
      }
      case "set": return this.edit(v => { v[d.f] = (d.f === "haggles") ? !!k : k; });
      case "face": return new foundry.applications.apps.FilePicker.implementation({ type: "image", current: h.img, callback: path => this.edit(v => { v.img = path; }) }).render({ force: true });
      case "clear": return clearHaggling(h, k ? { actor: game.actors.get(d.a), key: k } : {});
      case "navStock": return shopAct(what, h, null, this);
      case "preview": return openMarket({ vendor: h.id });
    }
  }
}

/* -------------------------------------------- */

let market = null, bench = null;

export function openMarket({ vendor: id = "", actor = null } = {}) {
  market ??= new Market();
  if ( id ) market.at = id;
  if ( actor ) market.who = actor.id;
  market.render({ force: true });
  return market;
}

export function openWorkbench() {
  if ( !game.user.isGM ) return openMarket();
  bench ??= new Workbench();
  bench.render({ force: true });
  return bench;
}

/** Both follow what is changed elsewhere: the stock, a purse, what was haggled. */
let soon = null;
const redraw = () => { clearTimeout(soon); soon = setTimeout(() => { for ( const w of [market, bench] ) if ( w?.rendered ) w.render(); }, 30); };
Hooks.on("saga.shopChanged", redraw);
Hooks.on("saga.orgChanged", redraw);
Hooks.on("updateActor", (actor, changed) => { if ( (changed.system?.credits !== undefined) || changed.system?.skills || changed.flags?.[ID] ) redraw(); });

/** priceFor is offered here for macros and tests. */
export { priceFor };
