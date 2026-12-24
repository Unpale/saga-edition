/** The window the GM turns a droid into a simple one in: whose it is, how it is damaged, and its orders. What they do is in protocol.mjs. */
import { SAGA } from "./config.mjs";
import { commanderOf } from "./leading.mjs";
import { arms, trained, skillName, orderName, startingOrders, usualFor, setProtocol } from "./protocol.mjs";

const P = (key, data) => data ? game.i18n.format(`SAGA.Protocol.${key}`, data) : game.i18n.localize(`SAGA.Protocol.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const signed = n => `${n >= 0 ? "+" : "\u2212"}${Math.abs(n)}`;

export class ProtocolWindow extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = { classes: ["saga", "saga-attack", "saga-protocol"], tag: "div", window: { icon: "fa-solid fa-robot", resizable: true }, position: { width: 720, height: "auto" } };

  constructor(droid, token = null) {
    super({ id: `saga-protocol-${droid.id}` });
    const p = droid.system.toObject().protocol;
    this.droid = droid; this.token = token; this.was = p.on;
    const heroes = this.#heroes();
    this.p = { ...p, master: p.master || ((heroes.length === 1) ? heroes[0].uuid : ""), orders: p.orders.length ? p.orders : startingOrders({ weapon: arms(droid)[0]?.id ?? "", skills: trained(droid).length }).map(o => ({ id: foundry.utils.randomID(8), ...o })) };
  }

  get title() { return P("window", { name: this.droid.name }); }

  /** Whose it can be: the players' characters, or every character when there are none. */
  #heroes() { const all = game.actors.filter(a => (a.type === "character") && (a !== this.droid)), played = all.filter(a => a.hasPlayerOwner || [this.droid.system.protocol.master, ...this.droid.system.protocol.also].includes(a.uuid)); return (played.length ? played : all).sort((a, b) => a.name.localeCompare(b.name)); }

  /** What an order is about: a weapon, a kind of attack, a skill, or some words. */
  #detail(o) {
    const pick = (list, any) => `<select data-order="what" aria-label="${esc(P("about"))}">${any ? `<option value="">${esc(any)}</option>` : ""}${list.map(([k, n]) => `<option value="${k}"${k === o.what ? " selected" : ""}>${esc(n)}</option>`).join("")}</select>`;
    const skills = Object.keys(this.droid.system.skills).map(k => [k, `${skillName(k)} ${signed(this.droid.system.skills[k].total)}`]);
    if ( ["attack", "full"].includes(o.does) ) return pick(arms(this.droid).map(w => [w.id, w.name]), P("anyWeapon"));
    if ( o.does === "aidAttack" ) return pick(["melee", "ranged"].map(k => [k, P(`kind.${k}`)]), P("kind.all"));
    if ( ["aidSkill", "check"].includes(o.does) ) return pick(skills, P("anyTrained"));
    return (o.does === "other") ? `<input type="text" data-order="text" value="${esc(o.text)}" placeholder="${esc(P("whatItDoes"))}">` : `<span class="none">${esc(P("say.move", { n: this.droid.system.movement.total }))}</span>`;
  }

  /** @override */
  async _renderHTML() {
    const p = this.p, chip = (on, attrs, label, tip = "") => `<button type="button" class="saga-chip${on ? " on" : ""}" aria-pressed="${!!on}" ${attrs}${tip ? ` data-tooltip="${esc(tip)}"` : ""}><span>${esc(label)}</span></button>`;
    const heroes = this.#heroes(), number = (key, o, max) => `<input type="number" data-order="${key}" value="${o[key]}" min="0" max="${max}" aria-label="${esc(P(`head.${key}`))}">`;
    return `<div class="protocol"><h4>${esc(P("owner"))}</h4><div class="chips">${heroes.map(a => chip(a.uuid === p.master, `data-master="${a.uuid}"`, a.name)).join("") || `<p class="none">${esc(P("noHeroes"))}</p>`}</div>
      ${(p.master && (heroes.length > 1)) ? `<h4>${esc(P("others"))}</h4><div class="chips">${heroes.filter(a => a.uuid !== p.master).map(a => chip(p.also.includes(a.uuid), `data-also="${a.uuid}"`, a.name)).join("")}</div>` : ""}
      <h4>${esc(P("damage"))}</h4><div class="chips">${["hp", "track"].map(k => chip(p.damage === k, `data-damage="${k}"`, P(`damageBy.${k}`), (k === "track") ? P("trackTip") : "")).join("")}</div>
      <h4>${esc(P("orders"))}</h4>
      ${p.orders.length ? `<table class="orders"><thead><tr><th>${esc(P("head.does"))}</th><th></th><th>${esc(P("head.label"))}</th><th>${esc(P("head.swift"))}</th><th>${esc(P("head.per"))}</th><th></th></tr></thead><tbody>${p.orders.map(o => `<tr data-id="${o.id}">
        <td><select data-order="does" aria-label="${esc(P("head.does"))}">${Object.keys(SAGA.protocol.costs).map(k => `<option value="${k}"${k === o.does ? " selected" : ""}>${esc(P(`does.${k}`))}</option>`).join("")}</select></td>
        <td>${this.#detail(o)}</td><td><input type="text" data-order="label" value="${esc(o.label)}" placeholder="${esc(orderName(this.droid, { ...o, label: "" }))}" aria-label="${esc(P("head.label"))}"></td>
        <td>${number("swift", o, 4)}</td><td>${number("per", o, 9)}</td><td><button type="button" class="fold" data-drop aria-label="${esc(game.i18n.localize("COMMON.Delete"))}"><i class="fa-solid fa-xmark" inert></i></button></td></tr>`).join("")}</tbody></table>` : ""}
      <div class="chips"><button type="button" class="saga-chip act" data-add><span>${esc(P("add"))}</span></button></div>
      ${(p.orders.length > SAGA.protocol.most) ? `<p class="hint">${esc(P("tooMany", { n: SAGA.protocol.most }))}</p>` : ""}
      <footer>${this.was ? `<button type="button" data-stop>${esc(P("stop"))}</button>` : ""}<button type="button" class="primary" data-save${p.master ? "" : " disabled"}>${esc(P(this.was ? "save" : "start"))}</button></footer></div>`;
  }

  /** @override */
  _replaceHTML(result, content) {
    content.innerHTML = result;
    const p = this.p, redraw = () => this.render();
    content.onclick = event => {
      const b = event.target.closest("button");
      if ( !b ) return;
      if ( b.dataset.master ) { p.master = b.dataset.master; p.also = p.also.filter(u => u !== p.master); return redraw(); }
      if ( b.dataset.also ) { p.also = p.also.includes(b.dataset.also) ? p.also.filter(u => u !== b.dataset.also) : [...p.also, b.dataset.also]; return redraw(); }
      if ( b.dataset.damage ) { p.damage = b.dataset.damage; return redraw(); }
      if ( "add" in b.dataset ) { p.orders.push({ id: foundry.utils.randomID(8), does: "check", what: "", label: "", text: "", ...usualFor("check") }); return redraw(); }
      if ( "drop" in b.dataset ) { p.orders = p.orders.filter(o => o.id !== b.closest("tr").dataset.id); return redraw(); }
      if ( "save" in b.dataset ) { b.disabled = true; return this.#save(); }
      if ( "stop" in b.dataset ) { b.disabled = true; return setProtocol(this.droid, { ...p, on: false }).then(() => this.close()); }
    };
    content.onchange = event => {
      const key = event.target.dataset.order, o = p.orders.find(x => x.id === event.target.closest("tr")?.dataset.id);
      if ( !key || !o ) return;
      if ( key === "does" ) Object.assign(o, { does: event.target.value, what: "", ...usualFor(event.target.value) });
      else o[key] = ["swift", "per"].includes(key) ? Math.clamp(Math.trunc(Number(event.target.value)) || 0, 0, 9) : event.target.value;
      return redraw();
    };
  }

  async #save() {
    await setProtocol(this.droid, { ...this.p, on: true }, this.token);
    const master = commanderOf(this.droid);
    if ( !this.was && master ) ui.notifications.info(P("started", { name: this.droid.name, master: master.name }));
    return this.close();
  }
}
