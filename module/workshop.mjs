/**
 * The workshop: where a weapon, a suit of armor or a piece of equipment is modified.
 *
 * It shows the item as a schematic with a socket for each of its upgrade slots, a shop of the upgrades that
 * go on it with their prices, and a bill. "Purchase" takes the credits off the character and fits what was
 * chosen; "Apply" fits it and leaves the credits alone. What fitting does is module/upgrades.mjs: this is
 * the window in front of it.
 *
 * An item may be given a nickname. Without one it is shown by a name built from what is fitted to it: each
 * upgrade may say the word it adds ("Scoped", "Hair-Triggered"), a field of the upgrade.
 *
 * The pure parts touch nothing of Foundry and can be tested on their own.
 */

import { fits, slotCount, installCheck, fitNeed, clashes, fitUpgrade, gainSlot, stripsFor, mayEnlarge, unfitWords, roughTime, gainCost, alteredHost, alterResets } from "./upgrades.mjs";
import { creditText } from "./config.mjs";
import { ammoView, ammoGaugeHTML, reload } from "./ammo.mjs";
import { weaponNumbers, rollContext } from "./rolls.mjs";
import { describeModifier } from "./modifiers.mjs";
import { logHistory } from "./history.mjs";
import { roomFor } from "./heirloom.mjs";
import { SAGA } from "./config.mjs";

const ID = "saga-edition";
const HOSTS = ["weapon", "armor", "equipment"];
const escape = text => foundry.utils.escapeHTML(String(text ?? ""));
const W = (key, data) => data ? game.i18n.format(`SAGA.Workshop.${key}`, data) : game.i18n.localize(`SAGA.Workshop.${key}`);

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** The name an item has from what is fitted to it: each upgrade's word, once, before the item's own name. */
export function builtName(base, words = []) {
  const seen = new Set(), kept = [];
  for ( const word of words.map(w => String(w ?? "").trim()).filter(Boolean) ) { if ( !seen.has(word.toLowerCase()) ) { seen.add(word.toLowerCase()); kept.push(word); } }
  return [...kept, base].join(" ");
}

/** What an item goes by: its nickname in quotes if it has one, else its built name. */
export function shownName(base, nickname, words = []) {
  const nick = String(nickname ?? "").trim();
  return nick ? `“${nick}”` : builtName(base, words);
}

/**
 * The bill for what is in the basket.
 * @param {object[]} basket   { price, slots, owned }: something already owned costs nothing
 * @param {number} credits    What the character has
 * @param {number} free       Slots free on the item
 */
export function bill(basket, credits = 0, free = 0) {
  const total = basket.reduce((sum, e) => sum + Math.max(0, Number(e.price) || 0), 0);
  const slots = basket.reduce((sum, e) => sum + (e.slots ?? 0), 0);
  return { total, slots, left: credits - total, canPay: total <= credits, fits: slots <= free };
}

/** What an upgrade costs on an item: its own cost, and its share of what the item costs. */
export function priceOf(upgrade, itemCost = 0) {
  return Math.max(upgrade.costMin ?? 0, (upgrade.cost ?? 0) + Math.round((itemCost ?? 0) * (upgrade.costShare ?? 0) / 100));
}

/** Whether a modifier always counts: no condition, no choice to make, nothing it waits on. */
export function alwaysOn(m) {
  return !m.condition && !m.kind && !m.formula && !m.group && !m.confirm && !(m.when?.length) && !(m.whenAny?.length) && !m.on;
}

/** What a set of modifiers adds, always, to any of some targets. */
export function sumOf(mods, targets) {
  return mods.filter(m => alwaysOn(m) && targets.includes(m.target)).reduce((sum, m) => sum + (m.value ?? 0), 0);
}

/**
 * One line of the comparison: a number as it is and as it would be.
 * @returns {{label: string, before: string, after: string, changed: boolean, better: boolean}}
 */
export function specRow(label, before, after, show = n => String(n), { lowerIsBetter = false } = {}) {
  return { label, before: show(before), after: show(after), changed: before !== after, better: lowerIsBetter ? after < before : after > before };
}

/** Which socket holds what: the fitted upgrades first, then what is in the basket, then empty ones. */
export function sockets(total, fitted = [], basket = []) {
  const out = [];
  const fill = (list, state) => { for ( const e of list ) for ( let i = 0; i < (e.slots ?? 0); i++ ) out.push({ state, name: e.name, img: e.img, id: e.id ?? "", part: i, of: e.slots }); };
  fill(fitted, "fitted"); fill(basket, "chosen");
  while ( out.length < total ) out.push({ state: "empty" });
  // More than it has room for shows as overflowing, so the bill can say so.
  return out.map((s, i) => ({ ...s, over: i >= total }));
}

/** A nickname made of two words, for the dice beside the nickname box. */
export function randomNickname(rand = Math.random) {
  const first = ["Old", "Lucky", "Quiet", "Last", "Iron", "Second", "Crooked", "Honest", "Cold", "Bright", "Patient", "Hungry", "Faithful", "Stubborn", "Midnight", "Dusty", "Final", "Gentle", "Wicked", "True"];
  const second = ["Word", "Answer", "Promise", "Argument", "Friend", "Chance", "Opinion", "Reckoning", "Whisper", "Habit", "Favor", "Verdict", "Bargain", "Regret", "Sermon", "Welcome", "Farewell", "Remedy", "Insult", "Lullaby"];
  const pick = list => list[Math.floor(rand() * list.length)];
  return `${pick(first)} ${pick(second)}`;
}

/* -------------------------------------------- */
/*  Names                                       */
/* -------------------------------------------- */

const fittedTo = (actor, host) => (actor?.itemTypes?.upgrade ?? []).filter(u => u.system.fittedTo === host.id);

/** An item's names: its own, its nickname, the one built from its upgrades, and the one it is shown by. */
export function namesOf(item) {
  const words = HOSTS.includes(item.type) && item.parent ? fittedTo(item.parent, item).map(u => u.system.prefix) : [];
  const built = builtName(item.name, words);
  return { base: item.name, nickname: item.system.nickname ?? "", built, shown: shownName(item.name, item.system.nickname, words), changed: (built !== item.name) || !!item.system.nickname };
}

/* -------------------------------------------- */
/*  Schematics                                  */
/* -------------------------------------------- */

/**
 * The drawing behind the sockets, by what the item is. Each is a simple outline on a 400 x 220 field; "at"
 * is where on the outline each socket's lead ends, in order.
 */
const SCHEMATICS = {
  pistol: { at: [[70, 96], [175, 78], [285, 150], [150, 114], [236, 126], [205, 96]],
    art: `<path d="M48 84h214l18 8h34v20h-22l-10 10 22 66-10 8h-40l-10-8-12-52h-36l-8-12H48z"/><path d="M232 122c4 18 14 26 30 26"/><path d="M48 96h-14v-8h14"/><path d="M96 84v-8h70v8"/><path d="M246 136l8 28"/><path d="M62 86v24M74 86v24"/><path d="M108 92h44M108 100h44"/><path d="M214 112v14q0 12 14 12h18"/><path d="M256 134l12 40h20l-12-40z"/><circle cx="296" cy="98" r="4"/>` },
  rifle: { at: [[34, 100], [150, 82], [232, 140], [110, 112], [205, 124], [330, 108]],
    art: `<path d="M26 94h170l14-10h58l16 10h34l52 6v34l-48 2-20-14h-30l10 44-8 8h-28l-8-8-10-36h-30l-10-12H26z"/><path d="M26 100h-12v-6h12"/><path d="M108 84v-10h66v10"/><path d="M200 122c4 14 12 20 26 20"/><path d="M82 114l-10 34h18l8-34"/><path d="M40 96v12M52 96v12"/><path d="M120 98h60M120 106h60"/><path d="M300 112h60"/><circle cx="246" cy="104" r="4"/><path d="M196 122v10q0 10 12 10h16"/>` },
  melee: { at: [[60, 66], [150, 96], [246, 122], [300, 148], [340, 176], [200, 110]],
    art: `<path d="M32 44l196 62-14 20L40 62z"/><path d="M228 96l22 10-20 34-22-10z"/><path d="M236 122l96 44-10 20-96-46z"/><path d="M332 166l14 6-10 20-14-6z"/><path d="M70 62l120 40"/>` },
  armor: { at: [[200, 40], [200, 108], [128, 96], [272, 96], [200, 168], [150, 150]],
    art: `<path d="M176 22h48l10 16v22l-12 12h-44l-12-12V38z"/><path d="M178 44h44"/><path d="M166 72l-46 14-18 46 22 10 20-30v64l12 14h88l12-14v-64l20 30 22-10-18-46-46-14z"/><path d="M168 112h64"/><path d="M200 112v82"/><path d="M156 170h88"/><path d="M186 30h28"/><path d="M176 126h20v14h-20z"/><circle cx="226" cy="132" r="6"/><path d="M130 100l16 6M270 100l-16 6"/>` },
  gear: { at: [[124, 70], [276, 70], [124, 150], [276, 150], [200, 110], [200, 52]],
    art: `<path d="M112 56h176l14 14v80l-14 14H112l-14-14V70z"/><path d="M130 76h84v44h-84z"/><path d="M232 80h44M232 96h44M232 112h28"/><circle cx="150" cy="142" r="8"/><circle cx="180" cy="142" r="8"/><path d="M228 136h48v12h-48z"/><path d="M176 56V44h48v12"/>` }
};

/** Where the sockets sit around the drawing, in order (per cent of the stage). */
const SOCKET_SPOTS = [[4, 6], [70, 6], [70, 70], [4, 70], [37, 78], [37, 0]];

function schematicFor(item) {
  if ( item.type === "armor" ) return "armor";
  if ( item.type === "equipment" ) return "gear";
  if ( !item.system.ranged ) return "melee";
  return /pistol/i.test(item.system.group ?? "") ? "pistol" : "rifle";
}

/* -------------------------------------------- */
/*  The window                                  */
/* -------------------------------------------- */

let catalog = null;

/** The parts of the shop kept apart from the upgrades. */
const SHELVES = ["lightsaber", "template"];

/** Every upgrade that can be bought: the compendium's, and any the GM has made in the world. */
async function loadCatalog() {
  const pack = game.packs.get(`${ID}.upgrades`);
  const docs = pack ? await pack.getDocuments() : [];
  catalog = [...docs, ...game.items.filter(i => i.type === "upgrade")].filter(d => d.type === "upgrade")
    .map(d => ({ uuid: d.uuid, name: d.name, img: d.img, kind: d.system.kind, slots: d.system.slots, cost: d.system.cost, costText: d.system.costText, costShare: d.system.costShare ?? 0, costMin: d.system.costMin ?? 0, scratchBuilt: d.system.scratchBuilt, needsRule: d.system.needsRule ?? "", fitDc: d.system.fitDc ?? 0, fitDaysPer: d.system.fitDaysPer ?? 0,
      failLoses: !!d.system.failLoses, worthTimes: d.system.worthTimes ?? 1, alone: d.system.alone ?? "", oneMoreOf: d.system.oneMoreOf ?? "", shelf: d.system.shelf ?? "", once: !!d.system.once, only: d.system.only,
      availability: d.system.availability, prefix: d.system.prefix ?? "", limits: d.system.toObject(), mods: d.system.toObject().modifiers ?? [], sr: d.system.shieldRating ?? 0, text: String(d.system.description ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return catalog;
}

/** A line of a job being planned, in words. */
const planLabel = p => (p.kind === "remove") ? W("planRemove", { name: p.name }) : (p.kind === "strip") ? W("planStrip", { what: game.i18n.localize(`SAGA.Upgrade.area.${p.what}`) }) : W("planEnlarge");

class Workshop extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = {
    classes: ["saga", "saga-workshop-window"], tag: "div",
    window: { icon: "fa-solid fa-wrench", resizable: true },
    position: { width: 980, height: 700 }
  };

  constructor({ actor, item, onPlan = null }) {
    super({ id: `saga-workshop-${item.id}` });
    this.actor = actor; this.item = item; this.onPlan = onPlan;
    this.basket = []; this.query = ""; this.selfFit = false; this.shown = "all"; this.misfits = false; this.scratch = false;
    // Planning a job for someone else to do: what is to come off and what room is to be made, in the order asked for.
    this.planning = !!onPlan; this.plan = [];
  }

  get title() { return W("title", { name: this.item.name }); }

  get fitted() { return fittedTo(this.actor, this.item); }

  /** @override */
  async _renderHTML() {
    const { actor, item } = this, s = item.system;
    const list = catalog ?? await loadCatalog();
    // A job being planned is shown as it would be once done: what is to come off is gone, the room asked for is there.
    const plan = this.planning ? this.plan : [];
    const leaving = new Set(plan.filter(p => p.kind === "remove").map(p => p.id));
    const fitted = this.fitted.filter(u => !leaving.has(u.id));
    const strips = plan.filter(p => p.kind === "strip").map(p => p.what), growing = plan.some(p => p.kind === "enlarge");
    const had = slotCount(s, fitted.map(u => u.system.slots)), more = strips.length + (growing ? 1 : 0);
    const count = { total: had.total + more, used: had.used, free: had.free + more };
    const base = item._source.system.cost ?? 0;
    const planned = strips.length ? { type: item.type, name: item.name, system: { ...s.toObject(), stripped: [...(s.stripped ?? []), ...strips] } } : item;
    const names = namesOf(item);
    const credits = actor.system.credits ?? 0;
    const b = bill(this.basket, credits, count.free);
    const room = count.free - b.slots;
    // The name it would have with what is in the basket fitted too.
    const preview = builtName(item.name, [...fitted.map(u => u.system.prefix), ...this.basket.map(e => e.prefix)]);
    const signed = n => n.toLocaleString("en-US");

    // The schematic: the outline, a lead from each socket to its place on it, and the sockets.
    const kind = schematicFor(item), art = SCHEMATICS[kind];
    const all = sockets(count.total, fitted.map(u => ({ id: u.id, name: u.system.off ? `${u.name} (${W("off")})` : u.name, img: u.img, slots: u.system.slots })), this.basket);
    const onStage = all.slice(0, SOCKET_SPOTS.length), spill = all.slice(SOCKET_SPOTS.length);
    const leads = onStage.map((sock, i) => { const [x, y] = SOCKET_SPOTS[i], [ax, ay] = art.at[i]; return `<path class="lead ${sock.state}" d="M${(x + 13) * 4} ${(y + 9) * 2.2}L${ax} ${ay}"/><circle class="pin ${sock.state}" cx="${ax}" cy="${ay}" r="3.5"/>`; }).join("");
    const socket = (sock, i, spot) => {
      const label = sock.state === "empty" ? W("socket.empty") : sock.name;
      const inner = sock.state === "empty" ? `<i class="fa-solid fa-plus" inert></i><span>${escape(W("socket.free"))}</span>`
        : `<img src="${escape(sock.img)}" alt=""><span>${escape(sock.name)}${sock.of > 1 ? ` <small>${sock.part + 1}/${sock.of}</small>` : ""}</span>`;
      const act = sock.state === "fitted" ? `data-unfit="${escape(sock.id)}"` : sock.state === "chosen" ? `data-drop-name="${escape(sock.name)}"` : "";
      return `<div class="socket ${sock.state}${sock.over ? " over" : ""}" ${spot ? `style="left:${spot[0]}%;top:${spot[1]}%"` : ""} ${act}
        data-tooltip="${escape(sock.state === "fitted" ? W("socket.remove", { name: label }) : sock.state === "chosen" ? W("socket.chosen", { name: label }) : W("socket.emptyTip"))}"><b>${i + 1}</b>${inner}</div>`;
    };
    const noSlot = [...fitted.filter(u => !u.system.slots).map(u => ({ id: u.id, name: u.system.off ? `${u.name} (${W("off")})` : u.name, state: "fitted" })), ...this.basket.filter(e => !e.slots).map(e => ({ name: e.name, state: "chosen" }))];
    // The item's numbers as they are and as they would be with the basket fitted.
    const modsNow = fitted.flatMap(u => u.system.toObject().modifiers ?? []), modsThen = [...modsNow, ...this.basket.flatMap(e => e.mods ?? [])];
    const plus = n => `${n >= 0 ? "+" : "\u2212"}${Math.abs(n)}`;
    const spec = [];
    if ( item.type === "weapon" ) {
      // At the workstation nobody holds it: the figures are the weapon's own, from nothing.
      const w = actor.system.skills ? weaponNumbers(actor, item, rollContext(actor)) : { attack: 0, damage: 0 };
      const way = s.ranged ? "ranged" : "melee";
      const atk = [`attack.${way}`, "attack.all"], dmg = [`damage.${way}`, "damage.all"];
      // What is fitted already counts in the weapon's own numbers; the basket is what would be added.
      const inBasket = this.basket.flatMap(e => e.mods ?? []);
      spec.push(specRow(W("spec.attack"), w.attack, w.attack + sumOf(inBasket, atk), plus));
      if ( s.damage ) spec.push(specRow(W("spec.damage"), (w.damage ?? 0), (w.damage ?? 0) + sumOf(inBasket, dmg), n => `${s.damage} ${plus(n)}`));
    }
    if ( item.type === "armor" ) {
      spec.push(specRow(W("spec.reflex"), (s.reflex ?? 0) + sumOf(modsNow, ["defense.reflex", "defense.all"]), (s.reflex ?? 0) + sumOf(modsThen, ["defense.reflex", "defense.all"]), plus));
      spec.push(specRow(W("spec.fortitude"), (s.fortitude ?? 0) + sumOf(modsNow, ["defense.fortitude", "defense.all"]), (s.fortitude ?? 0) + sumOf(modsThen, ["defense.fortitude", "defense.all"]), plus));
      const srThen = Math.max(s.shieldRating ?? 0, ...this.basket.map(e => e.sr ?? 0));
      if ( srThen > 0 ) spec.push(specRow(W("spec.shield"), s.shieldRating ?? 0, srThen));
      const drNow = sumOf(modsNow, ["dr"]), drThen = sumOf(modsThen, ["dr"]);
      if ( drNow || drThen ) spec.push(specRow(W("spec.dr"), drNow, drThen));
    }
    // What the basket would change on the item itself.
    const then = alteredHost(item.type, s, item._source.system, this.basket.flatMap(e => e.alters ?? []));
    const yes = v => (typeof v === "boolean") ? game.i18n.localize(v ? "Yes" : "No") : ((v === null) || (v === undefined) || (v === "")) ? "\u2013" : String(v);
    for ( const [key, value] of Object.entries(then) ) if ( (key !== "upgradeSlots") && (value !== s[key]) ) spec.push({ label: game.i18n.localize(`SAGA.Upgrade.alter.field.${key}`), before: yes(s[key]), after: yes(value), changed: true, better: true });
    spec.push(specRow(W("spec.slots"), count.used, count.used + b.slots, n => `${n} / ${count.total}`, { lowerIsBetter: true }));
    const worthNow = (s.cost ?? 0) + fitted.reduce((sum, u) => sum + (u.system.cost ?? 0) * (u.system.worthTimes ?? 1), 0);
    spec.push(specRow(W("spec.worth"), worthNow, worthNow + this.basket.reduce((sum, e) => sum + (Number(e.price) || 0) * (e.worthTimes ?? 1), 0), n => `${creditText(signed(n))}`));
    // What each thing in the basket brings: what always counts, and what counts only when its moment comes.
    const labelFor = target => { const [kind, key] = target.split("."); const map = { skill: "SAGA.Skill", defense: "SAGA.Defense", ability: "SAGA.Ability" };
      return (map[kind] && !["all", "@chosen"].includes(key)) ? game.i18n.localize(`${map[kind]}.${key}`) : game.i18n.localize(`SAGA.Target.${SAGA.targetWords[target] ?? target}`); };
    const gains = this.basket.map(e => ({ name: e.name, lines: (e.mods ?? []).map(m => ({ text: describeModifier(m, labelFor), always: alwaysOn(m) })), text: e.text ?? "" }));
    const stripped = [...(s.stripped ?? [])].map(key => game.i18n.localize(`SAGA.Upgrade.strip.${key}`)).concat(s.enlarged ? [game.i18n.localize("SAGA.Upgrade.isEnlarged")] : []);
    const canGain = (stripsFor(item.type, s).length > 0) || mayEnlarge(item.type, s);

    // The shop: what goes on this kind of item, what the character already carries loose first.
    const words = this.query.toLowerCase().split(/\s+/).filter(Boolean);
    // What does not go on this item is left out, unless it is asked for.
    // What is on the item, and in the basket for it, that another upgrade might not sit beside.
    const beside = key => [...roomFor(item), ...fitted.map(u => ({ name: u.name, alone: u.system.alone, oneMoreOf: u.system.oneMoreOf })), ...this.basket.filter(e => e.key !== key).map(e => ({ name: e.name, alone: e.alone, oneMoreOf: e.oneMoreOf }))];
    const whyNot = (limits, name, key) => [...unfitWords(limits, planned), ...clashes({ ...limits, name }, beside(key)).map(r => game.i18n.format(`SAGA.Upgrade.unfit.${r.key}`, r.data))];
    const goesOn = (limits, name, key) => this.misfits || !whyNot(limits, name, key).length;
    // At the workstation, a part a project holds (one being built, or waiting for its fitting to be tried again) is not loose.
    const loose = (actor.itemTypes.upgrade ?? []).filter(u => !u.system.fittedTo && !u.getFlag(ID, "held") && fits(u.system.kind, item.type) && goesOn(u.system, u.name, `own:${u.id}`));
    const has = rule => !rule || !!actor.system.rules?.has(rule);
    const inBasket = key => this.basket.some(e => e.key === key);
    const card = (e, owned) => {
      const key = owned ? `own:${e.id}` : e.uuid;
      const sys = owned ? e.system : e;
      // Built from scratch, a part costs twice as much and is harder and slower to fit. Trying again after a
      // failed fitting costs half of what it cost.
      const scr = this.scratch && !owned && !(sys.fitDc > 0);
      const retry = owned && !!e.getFlag?.(ID, "retry");
      const cost = owned ? (retry ? Math.round((sys.cost ?? 0) / 2) : 0) : priceOf(sys, s.cost) * (scr ? SAGA.upgrades.scratchCost : 1);
      const price = owned ? (retry ? `${creditText(signed(cost))}` : W("owned")) : (cost > 0) ? `${creditText(signed(cost))}` : (sys.costText || W("free"));
      const need = fitNeed({ slots: sys.slots, scratchBuilt: scr || !!sys.scratchBuilt, fitDc: sys.fitDc, fitDaysPer: sys.fitDaysPer }, owned ? (sys.cost ?? 0) : cost);
      const made = !!sys.needsRule;
      const chosen = inBasket(key);
      // What it says it goes on is held to: one that does not go on this item cannot be added.
      const why = whyNot(owned ? sys : e.limits, e.name, key);
      const tooBig = (sys.slots > room) || (why.length > 0);
      const text = owned ? String(sys.description ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() : e.text;
      return `<article class="ware${chosen ? " chosen" : ""}${tooBig && !chosen ? " toobig" : ""}" data-search="${escape(`${e.name} ${text}`.toLowerCase())}" data-kind="${escape(sys.kind)}">
        <img src="${escape(e.img)}" alt="">
        <div class="what"><h4>${escape(e.name)}</h4>
          <p class="meta"><span class="pips" data-tooltip="${escape(W("slots", { slots: sys.slots }))}">${sys.slots ? "■".repeat(sys.slots) : "□"}</span>
            <span>${escape(game.i18n.localize(`SAGA.Upgrade.kind.${sys.kind}`))}</span>${sys.only ? `<span class="only${why.length ? " no" : ""}">${escape(sys.only)}</span>` : ""}
            <span data-tooltip="${escape(W("fitTip", need))}">DC ${need.dc}${need.days ? ` · ${escape(need.time)}` : ""}</span>
            ${made ? `<span class="made${has(sys.needsRule) ? "" : " lacks"}" data-tooltip="${escape(W(has(sys.needsRule) ? "madeTip" : "madeLacks", { rule: game.i18n.localize(`SAGA.Rule.${sys.needsRule}`) }))}"><i class="fa-solid fa-screwdriver-wrench" inert></i> ${escape(W("made"))}</span>` : ""}</p>
          <p class="text">${escape(text)}</p></div>
        <div class="buy"><span class="price${(owned && !retry) ? " owned" : ""}" ${retry ? `data-tooltip="${escape(W("retryTip"))}"` : scr ? `data-tooltip="${escape(W("scratchPrice"))}"` : (!owned && sys.costShare) ? `data-tooltip="${escape(W("shareTip", { share: sys.costShare, cost: signed(s.cost ?? 0) }))}"` : ""}>${escape(price)}</span>
          <button type="button" data-add="${escape(key)}" ${(tooBig && !chosen) ? "disabled" : ""} data-tooltip="${escape(chosen ? W("takeOut") : why.length ? why.join("; ") : tooBig ? W("noRoom", { slots: sys.slots, room }) : W("addTip"))}">
            <i class="fa-solid ${chosen ? "fa-check" : "fa-plus"}" inert></i> ${escape(chosen ? W("inBasket") : W("add"))}</button></div>
      </article>`;
    };
    const ofKind = list.filter(e => fits(e.kind, item.type) && (SHELVES.includes(this.shown) ? (e.shelf === this.shown) : e.shelf ? false : (this.shown === "all") ? true : (this.shown === "made") ? !!e.needsRule : (!e.needsRule && (e.kind === this.shown))));
    const wares = ofKind.filter(e => goesOn(e.limits, e.name, e.uuid));
    const left = this.misfits ? ofKind.filter(e => whyNot(e.limits, e.name, e.uuid).length).length : ofKind.length - wares.length;
    // (A shelf is there when something on it goes on this item.)
    const shelves = SHELVES.filter(shelf => list.some(e => (e.shelf === shelf) && fits(e.kind, item.type) && goesOn(e.limits, e.name, e.uuid)));
    const tabs = (item.type === "equipment" ? ["all", "universal", "made", ...shelves] : ["all", item.type, "universal", "made", ...shelves]).map(key => `<button type="button" data-shown="${key}" class="${key === this.shown ? "on" : ""}">${escape(key === "all" ? W("all") : key === "made" ? W("made") : SHELVES.includes(key) ? W(`shelf.${key}`) : game.i18n.localize(`SAGA.Upgrade.kind.${key}`))}</button>`).join("");

    const lines = this.basket.map((e, i) => `<li><span class="name">${escape(e.name)}${e.scratch ? ` <small>${escape(W("scratchTag"))}</small>` : ""}</span>
        ${e.owned ? `<span class="price owned">${escape(e.price ? `${creditText(signed(e.price))}` : W("owned"))}</span>` : `<input type="number" min="0" step="1" value="${Number(e.price) || 0}" data-price="${i}" ${e.fixed ? "" : `class="ask" data-tooltip="${escape(W("priceTip", { text: e.costText || "?" }))}"`}><span class="cr">cr</span>`}
        <a data-drop="${i}" data-tooltip="${escape(W("takeOut"))}"><i class="fa-solid fa-xmark" inert></i></a></li>`).join("");

    return `<div class="saga-workshop">
      <section class="bench">
        <header class="plate">
          <div class="names">
            <label class="nick"><span>${escape(W("nickname"))}</span>
              <span class="nick-row"><input type="text" name="nickname" value="${escape(names.nickname)}" placeholder="${escape(W("nicknameHint"))}" autocomplete="off">
              <button type="button" data-dice data-tooltip="${escape(W("diceTip"))}"><i class="fa-solid fa-dice" inert></i></button></span></label>
            <p class="built"><span>${escape(W("builtName"))}</span><strong>${escape(preview)}</strong>${(preview !== names.built) ? `<small>${escape(W("afterFitting"))}</small>` : ""}</p>
          </div>
          <div class="purse" data-tooltip="${escape(W("creditsTip"))}"><span>${creditText(signed(credits))}</span><small>${escape(W("credits"))}</small></div>
        </header>
        <div class="stage ${kind}">
          <svg viewBox="0 0 400 220" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
            <defs><pattern id="saga-grid-${item.id}" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M20 0H0V20" class="grid"/></pattern></defs>
            <rect width="400" height="220" fill="url(#saga-grid-${item.id})"/>
            <g class="art">${art.art}</g><g class="leads">${leads}</g>
          </svg>
          ${onStage.map((sock, i) => socket(sock, i, SOCKET_SPOTS[i])).join("")}
          <span class="count">${escape(W("slotCount", count))}</span>
        </div>
        ${spill.length ? `<div class="spill">${spill.map((sock, i) => socket(sock, i + SOCKET_SPOTS.length, null)).join("")}</div>` : ""}
        <div class="spec">
          <table><tbody>${spec.map(r => `<tr class="${r.changed ? (r.better ? "up" : "down") : ""}"><th>${escape(r.label)}</th><td class="was">${escape(r.before)}</td>
            <td class="arrow">${r.changed ? "\u2192" : ""}</td><td class="then">${r.changed ? escape(r.after) : ""}</td></tr>`).join("")}</tbody></table>
          ${gains.length ? `<div class="gains"><h4>${escape(W("spec.gains"))}</h4>${gains.map(g => `<div class="gain"><b>${escape(g.name)}</b>
            ${g.lines.length ? `<ul>${g.lines.map(l => `<li class="${l.always ? "always" : "when"}" data-tooltip="${escape(W(l.always ? "spec.alwaysTip" : "spec.whenTip"))}">${escape(l.text)}</li>`).join("")}</ul>` : `<p>${escape(g.text)}</p>`}</div>`).join("")}</div>` : `<p class="hint">${escape(W("spec.hint"))}</p>`}
        </div>
        ${noSlot.length ? `<p class="noslot"><span>${escape(W("noSlot"))}</span>${noSlot.map(u => `<a class="${u.state}" ${u.id ? `data-unfit="${escape(u.id)}"` : `data-drop-name="${escape(u.name)}"`}>${escape(u.name)} <i class="fa-solid fa-xmark" inert></i></a>`).join("")}</p>` : ""}
        ${(item.type === "weapon") ? `<div class="ammo-bay">${ammoGaugeHTML(ammoView(actor, item), { reload: true })}</div>` : ""}
        <footer class="bench-foot">
          ${stripped.length ? `<span class="stripped" data-tooltip="${escape(W("strippedTip"))}"><i class="fa-solid fa-scissors" inert></i> ${escape(stripped.join("; "))}</span>` : ""}
          ${s.broken ? `<span class="broken"><i class="fa-solid fa-triangle-exclamation" inert></i> ${escape(W("broken"))}</span>` : ""}
          <button type="button" data-gain ${(canGain || s.broken) ? "" : "disabled"} data-tooltip="${escape(W(s.broken ? "fixTip" : "gainTip"))}"><i class="fa-solid fa-screwdriver-wrench" inert></i> ${escape(W(s.broken ? "fix" : "gain"))}</button>
        </footer>
      </section>
      <section class="shop">
        <header class="shop-bar"><input type="search" name="q" value="${escape(this.query)}" placeholder="${escape(W("search"))}" autocomplete="off">${tabs ? `<div class="seg">${tabs}</div>` : ""}<button type="button" class="scratch${this.scratch ? " on" : ""}" data-scratch data-tooltip="${escape(W("scratchTip", { times: SAGA.upgrades.scratchCost }))}"><i class="fa-solid fa-hammer" inert></i> ${escape(W("scratch"))}</button>${game.user.isGM ? `<button type="button" class="new" data-new data-tooltip="${escape(W("newTip"))}"><i class="fa-solid fa-plus" inert></i> ${escape(W("new"))}</button>` : ""}</header>
        <div class="wares">
          ${loose.length ? `<h3>${escape(W("yours"))}</h3>${loose.map(u => card(u, true)).join("")}` : ""}
          <h3>${escape(W("forSale"))} <small>${wares.length}</small></h3>
          ${wares.map(e => card(e, false)).join("") || `<p class="hint">${escape(W("nothing"))}</p>`}
          ${left ? `<p class="misfits"><a data-misfits>${escape(W(this.misfits ? "misfitsHide" : "misfitsShow", { count: left }))}</a></p>` : ""}
        </div>
        <footer class="till">
          ${plan.length ? `<ul class="basket plan">${plan.map((p, i) => `<li><span class="name"><i class="fa-solid ${p.kind === "remove" ? "fa-minus" : p.kind === "strip" ? "fa-scissors" : "fa-up-right-and-down-left-from-center"}" inert></i> ${escape(planLabel(p))}</span>
            ${p.kind === "remove" ? `<a class="rough${p.rough ? " on" : ""}" data-plan-rough="${i}" data-tooltip="${escape(W("planRoughTip"))}"><i class="fa-solid fa-hammer" inert></i></a>` : `<span class="price owned">${creditText(signed(gainCost(p.kind === "strip" ? p.what : "enlarge", base)))}</span>`}
            <a data-plan-drop="${i}" data-tooltip="${escape(W("takeOut"))}"><i class="fa-solid fa-xmark" inert></i></a></li>`).join("")}</ul>` : ""}
          ${this.basket.length ? `<ul class="basket">${lines}</ul>` : plan.length ? "" : `<p class="hint">${escape(W(this.planning ? "emptyPlan" : "emptyBasket"))}</p>`}
          ${this.planning ? `<div class="sum"><span>${escape(W("estimate"))}</span><strong>${creditText(signed(b.total + plan.reduce((sum, p) => sum + (p.kind === "remove" ? 0 : gainCost(p.kind === "strip" ? p.what : "enlarge", base)), 0)))}</strong><small>${escape(W("estimateHint"))}</small></div>`
            : `<div class="sum${b.canPay ? "" : " short"}"><span>${escape(W("total"))}</span><strong>${creditText(signed(b.total))}</strong><small>${escape(b.canPay ? W("leaves", { left: signed(b.left) }) : W("short", { short: signed(-b.left) }))}</small></div>`}
          ${b.fits ? "" : `<p class="hint warn">${escape(W("tooMany", { slots: b.slots, free: count.free }))}</p>`}
          <label class="selffit" ${this.planning ? "hidden" : ""} data-tooltip="${escape(W("selfFitTip"))}"><input type="checkbox" name="selfFit" ${this.selfFit ? "checked" : ""}><span>${escape(W("selfFit"))}</span></label>
          ${this.planning ? `<div class="pay"><button type="button" class="purchase" data-send ${(plan.length || this.basket.length) && b.fits ? "" : "disabled"} data-tooltip="${escape(W("sendTip"))}"><i class="fa-solid ${this.onPlan ? "fa-clipboard-check" : "fa-truck-fast"}" inert></i> ${escape(W(this.onPlan ? "toProject" : "send"))}</button></div>` : ""}
          <div class="pay" ${this.planning ? "hidden" : ""}>
            <button type="button" class="apply" data-apply ${(this.basket.length && b.fits) ? "" : "disabled"} data-tooltip="${escape(W("applyTip"))}">${escape(W("apply"))}</button>
            <button type="button" class="purchase" data-purchase ${(this.basket.length && b.fits && b.canPay) ? "" : "disabled"} data-tooltip="${escape(W("purchaseTip", { total: signed(b.total) }))}"><i class="fa-solid fa-coins" inert></i> ${escape(W("purchase"))}</button>
          </div>
        </footer>
      </section>
    </div>`;
  }

  /** @override */
  _replaceHTML(result, content) {
    const scroll = content.querySelector(".wares")?.scrollTop ?? 0;
    content.innerHTML = result;
    const wares = content.querySelector(".wares");
    wares.scrollTop = scroll;
    const filter = () => {
      const words = this.query.toLowerCase().split(/\s+/).filter(Boolean);
      for ( const el of content.querySelectorAll(".ware") ) el.hidden = !words.every(word => el.dataset.search.includes(word));
    };
    filter();
    const search = content.querySelector("input[name=q]");
    search.addEventListener("input", () => { this.query = search.value; filter(); });
    content.querySelector("input[name=nickname]").addEventListener("change", async event => { await this.item.update({ "system.nickname": event.target.value.trim() }); this.render(); });
    content.querySelector("input[name=selfFit]").addEventListener("change", event => { this.selfFit = event.target.checked; });
    for ( const input of content.querySelectorAll("[data-price]") ) input.addEventListener("change", () => { this.basket[Number(input.dataset.price)].price = Math.max(0, Number(input.value) || 0); this.render(); });
    content.addEventListener("click", this.#onClick);
  }

  #onClick = async event => {
    const t = event.target;
    const at = sel => t.closest(sel);
    if ( at("[data-shown]") ) { this.shown = at("[data-shown]").dataset.shown; return this.render(); }
    if ( at("[data-scratch]") ) { this.scratch = !this.scratch; return this.render(); }
    if ( at("[data-misfits]") ) { this.misfits = !this.misfits; return this.render(); }
    if ( at("[data-new]") ) {
      // A new upgrade of the GM's own: made in the world, where the shop finds it, and opened ready to fill in.
      const made = await foundry.documents.Item.implementation.create({ name: W("newName"), type: "upgrade", system: { kind: (this.item.type === "equipment") ? "universal" : this.item.type } });
      made?.sheet?.startEditing?.(); made?.sheet?.render({ force: true });
      return;
    }
    if ( at("[data-dice]") ) { await this.item.update({ "system.nickname": randomNickname() }); return this.render(); }
    if ( at("[data-reload]") ) { await reload(this.actor, this.item); return this.render(); }
    if ( at("[data-plan-drop]") ) { this.plan.splice(Number(at("[data-plan-drop]").dataset.planDrop), 1); return this.render(); }
    if ( at("[data-plan-rough]") ) { const p = this.plan[Number(at("[data-plan-rough]").dataset.planRough)]; if ( p ) p.rough = !p.rough; return this.render(); }
    const planning = this.planning;
    if ( at("[data-gain]") && planning ) {
      // Room to be made is put on the job sheet, not made now.
      const s = this.item.system, base = this.item._source.system.cost ?? 0;
      const taken = this.plan.filter(p => p.kind === "strip").map(p => p.what);
      const options = [...stripsFor(this.item.type, s).filter(key => !taken.includes(key)).map(key => ({ key, label: `${game.i18n.localize(`SAGA.Upgrade.strip.${key}`)} \u2013 ${creditText(gainCost(key, base).toLocaleString("en-US"))}` })),
        ...((mayEnlarge(this.item.type, s) && !this.plan.some(p => p.kind === "enlarge")) ? [{ key: "enlarge", label: `${game.i18n.localize(this.item.type === "armor" ? "SAGA.Upgrade.enlargeArmor" : "SAGA.Upgrade.enlarge")} \u2013 ${creditText(gainCost("enlarge", base).toLocaleString("en-US"))}` }] : [])];
      if ( !options.length ) return ui.notifications.warn(game.i18n.format("SAGA.Upgrade.nothingToStrip", { item: this.item.name }));
      const picked = await foundry.applications.api.DialogV2.prompt({ window: { title: W("planRoom"), icon: "fa-solid fa-screwdriver-wrench" }, classes: ["saga", "saga-roll-window"], position: { width: 460 }, rejectClose: false,
        content: `<div class="saga-roll-dialog"><p class="hint">${escape(W("planRoomHint"))}</p><div class="form-group"><label>${escape(game.i18n.localize("SAGA.Upgrade.gainWhat"))}</label><div class="form-fields"><select name="what">${options.map(o => `<option value="${o.key}">${escape(o.label)}</option>`).join("")}</select></div></div></div>`,
        ok: { label: W("planAdd"), callback: (ev, button) => new foundry.applications.ux.FormDataExtended(button.form).object } });
      if ( picked?.what ) this.plan.push((picked.what === "enlarge") ? { kind: "enlarge" } : { kind: "strip", what: picked.what });
      return this.render();
    }
    if ( at("[data-unfit]") && planning ) {
      // What is to come off is put on the job sheet; clicking it again leaves it where it is.
      const u = this.actor.items.get(at("[data-unfit]").dataset.unfit);
      if ( u ) this.plan.push({ kind: "remove", id: u.id, name: u.name, slots: u.system.slots, scratch: !!u.system.scratchBuilt, rough: false });
      return this.render();
    }
    if ( at("[data-gain]") ) { await gainSlot(this.actor, this.item); return this.render(); }
    if ( at("[data-add]") ) {
      const key = at("[data-add]").dataset.add;
      const had = this.basket.findIndex(e => e.key === key);
      if ( had >= 0 ) this.basket.splice(had, 1);
      else if ( key.startsWith("own:") ) { const u = this.actor.items.get(key.slice(4)); if ( u ) this.basket.push({ key, name: u.name, img: u.img, slots: u.system.slots, price: u.getFlag(ID, "retry") ? Math.round((u.system.cost ?? 0) / 2) : 0, owned: true, fixed: true, prefix: u.system.prefix ?? "", alone: u.system.alone ?? "", oneMoreOf: u.system.oneMoreOf ?? "", needsRule: u.system.needsRule ?? "", worthTimes: 0, alters: u.system.toObject().alters ?? [],
        mods: u.system.toObject().modifiers ?? [], sr: u.system.shieldRating ?? 0, text: String(u.system.description ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() }); }
      else { const e = catalog.find(c => c.uuid === key); const scr = this.scratch && !(e?.fitDc > 0); if ( e ) this.basket.push({ key, name: e.name, img: e.img, slots: e.slots, scratch: scr, price: priceOf(e, this.item.system.cost) * (scr ? SAGA.upgrades.scratchCost : 1), owned: false, fixed: (e.cost > 0) || (e.costShare > 0) || (e.costMin > 0) || !e.costText, costText: e.costText, prefix: e.prefix, alone: e.alone, oneMoreOf: e.oneMoreOf, needsRule: e.needsRule, failLoses: e.failLoses, worthTimes: e.worthTimes, shared: (e.costShare > 0) || (e.costMin > 0), mods: e.mods, alters: e.limits?.alters ?? [], sr: e.sr, text: e.text }); }
      return this.render();
    }
    if ( at("[data-drop]") ) { this.basket.splice(Number(at("[data-drop]").dataset.drop), 1); return this.render(); }
    if ( at("[data-drop-name]") ) { const i = this.basket.findIndex(e => e.name === at("[data-drop-name]").dataset.dropName); if ( i >= 0 ) this.basket.splice(i, 1); return this.render(); }
    if ( at("[data-unfit]") ) {
      const u = this.actor.items.get(at("[data-unfit]").dataset.unfit);
      if ( !u ) return;
      // Three ways off: with care, ripped out (quicker, and destroyed if the check fails), or done for the
      // character with no roll at all.
      const need = installCheck(u.system.slots, { scratch: u.system.scratchBuilt, remove: true });
      const how = await foundry.applications.api.DialogV2.wait({ window: { title: W("unfitTitle", { name: u.name }), icon: "fa-solid fa-wrench" }, classes: ["saga", "saga-roll-window"], position: { width: 460 }, rejectClose: false,
        content: `<div class="saga-roll-dialog"><p>${escape(W("unfitHow", { name: u.name, item: this.item.name }))}</p><ul class="unfit-ways">
          <li><b>${escape(W("unfitCareful"))}</b> ${escape(W("unfitCarefulHint", { dc: need.dc, time: need.time }))}</li>
          <li><b>${escape(W("unfitRough"))}</b> ${escape(W("unfitRoughHint", { dc: need.dc, time: roughTime(need.time) }))}</li>
          <li><b>${escape(W("unfitPlain"))}</b> ${escape(W("unfitPlainHint"))}</li></ul></div>`,
        buttons: [{ action: "careful", label: W("unfitCareful"), icon: "fa-solid fa-screwdriver", default: true }, { action: "rough", label: W("unfitRough"), icon: "fa-solid fa-hammer" }, { action: "plain", label: W("unfitPlain"), icon: "fa-solid fa-hand" }] });
      if ( !how ) return;
      await fitUpgrade(this.actor, u, "", { byHand: how === "plain", rough: how === "rough" });
      return this.render();
    }
    if ( at("[data-send]") ) {
      // What is in the basket is what is wanted done; nothing is paid until the bill comes back.
      const base = this.item._source.system.cost ?? 0;
      // The job sheet, in the order it has to be done: what comes off, the room to be made, then what goes on.
      const steps = [
        ...this.plan.filter(p => p.kind === "remove").map(p => ({ kind: "remove", name: p.name, part: p.id, slots: p.slots, scratch: p.scratch, rough: p.rough })),
        ...this.plan.filter(p => p.kind === "strip").map(p => ({ kind: "strip", what: p.what, name: game.i18n.localize(`SAGA.Upgrade.area.${p.what}`), price: gainCost(p.what, base) })),
        ...this.plan.filter(p => p.kind === "enlarge").map(() => ({ kind: "enlarge", name: "", price: gainCost("enlarge", base) })),
        ...this.basket.filter(e => !e.owned).map(e => ({ kind: "fit", uuid: e.key, name: e.name, price: Number(e.price) || 0, slots: e.slots, scratch: !!e.scratch }))];
      // For the workstation: the steps go on its project, and its own loose parts may be among them.
      if ( this.onPlan ) { await this.onPlan([...steps, ...this.basket.filter(e => e.owned).map(e => ({ kind: "fit", uuid: this.actor.items.get(e.key.slice(4))?.uuid ?? "", part: e.key.slice(4), name: e.name, price: 0, slots: e.slots }))]); return this.close(); }
      return;
    }
    if ( at("[data-purchase]") ) return this.#commit(true);
    if ( at("[data-apply]") ) return this.#commit(false);
  };

  /** Fit what is in the basket, taking the credits for it or not. */
  async #commit(charge) {
    const { actor, item } = this;
    const count = slotCount(item.system, this.fitted.map(u => u.system.slots));
    const b = bill(this.basket, actor.system.credits ?? 0, count.free);
    if ( !this.basket.length || !b.fits ) return;
    if ( charge && !b.canPay ) return ui.notifications.warn(W("cannotPay", { total: b.total, credits: actor.system.credits ?? 0 }));
    // Doing the work oneself takes the feat for it; left unticked, someone who has it did the work.
    const lacks = this.selfFit ? this.basket.find(e => e.needsRule && !actor.system.rules?.has(e.needsRule)) : null;
    if ( lacks ) return ui.notifications.warn(W("lacksFeat", { name: lacks.name, rule: game.i18n.localize(`SAGA.Rule.${lacks.needsRule}`) }));
    const done = [];
    for ( const entry of this.basket ) {
      let doc = entry.owned ? actor.items.get(entry.key.slice(4)) : null;
      if ( !entry.owned ) {
        const source = await fromUuid(entry.key);
        if ( !source ) continue;
        const data = source.toObject(); data.system.fittedTo = "";
        // What was paid is what it is worth from now on.
        if ( entry.scratch ) data.system.scratchBuilt = true;
        if ( !entry.fixed || entry.shared || entry.scratch || data.system.costShare ) { data.system.cost = Number(entry.price) || 0; data.system.costShare = 0; data.system.costMin = 0; data.system.costText = ""; }
        [doc] = await actor.createEmbeddedDocuments("Item", [data]);
      }
      if ( !doc ) continue;
      const went = await fitUpgrade(actor, doc, item.id, { byHand: !this.selfFit, quiet: true });
      // Called off, or it does not go on after all: nothing was tried, so nothing is charged or left behind.
      if ( (went === "cancelled") || (went === "refused") ) { if ( !entry.owned ) await actor.items.get(doc.id)?.delete(); entry.skipped = true; continue; }
      const fitted = actor.items.get(doc.id)?.system.fittedTo === item.id;
      // Work that failed leaves nothing behind: the credits are gone and the item is as it was.
      const lost = !fitted && !entry.owned && !!entry.failLoses;
      if ( lost ) await actor.items.get(doc.id)?.delete();
      // A part that would not go on stays loose; fitting it again costs half. Once on, that is forgotten.
      else if ( !fitted ) await actor.items.get(doc.id)?.setFlag(ID, "retry", true);
      else if ( doc.getFlag(ID, "retry") ) await doc.unsetFlag(ID, "retry");
      done.push({ name: entry.name, price: Number(entry.price) || 0, fitted, lost });
    }
    const owed = done.reduce((sum, d) => sum + d.price, 0);
    // What was called off stays in the basket, to be tried again or taken out.
    if ( !done.length ) { this.basket = this.basket.filter(e => e.skipped).map(e => ({ ...e, skipped: false })); return this.render(); }
    if ( charge && owed ) await actor.update({ "system.credits": (actor.system.credits ?? 0) - owed }, { sagaWhy: W("why", { item: namesOf(item).shown, names: done.map(d => d.name).join(", ") }) });
    // The receipt.
    const names = namesOf(item);
    await foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }),
      content: `<div class="saga-receipt"><p class="head"><i class="fa-solid fa-wrench" inert></i> <strong>${escape(names.shown)}</strong></p>
        <ul>${done.map(d => `<li><span>${escape(d.name)}${d.fitted ? "" : ` <em>${escape(W(d.lost ? "lost" : "notFitted"))}</em>`}</span><span>${charge ? `${creditText(d.price.toLocaleString("en-US"))}` : ""}</span></li>`).join("")}</ul>
        <p class="foot">${escape(charge ? W("paid", { total: owed.toLocaleString("en-US"), left: (actor.system.credits ?? 0).toLocaleString("en-US") }) : W("applied"))}</p></div>` });
    const on = done.filter(d => d.fitted);
    if ( on.length ) await logHistory(item, W(charge ? "log.bought" : "log.fitted", { names: on.map(d => d.name).join(", "), total: on.reduce((sum, d) => sum + d.price, 0).toLocaleString("en-US") }));
    this.basket = this.basket.filter(e => e.skipped).map(e => ({ ...e, skipped: false }));
    return this.render();
  }
}

const open = new Map();

/** Open the workshop for one of a character's items. */
export function openWorkshop(actor, item, { onPlan = null } = {}) {
  if ( !actor || !item || !HOSTS.includes(item.type) || item.system.useOnly ) return null;
  if ( !actor.isOwner ) { ui.notifications.warn("SAGA.Roll.notYours", { localize: true }); return null; }
  let app = open.get(item.id);
  if ( !app || !app.rendered ) { app = new Workshop({ actor, item, onPlan }); open.set(item.id, app); }
  app.render({ force: true });
  return app;
}

export function registerWorkshop() {
  // A fitted upgrade thrown away takes what it changed on its item with it.
  Hooks.on("deleteItem", (item, options, userId) => {
    if ( (userId !== game.user.id) || options.sagaUndone || (item.type !== "upgrade") || !item.parent || !item.system.fittedTo ) return;
    const undo = item.getFlag(ID, "undo"), host = item.parent.items.get(item.system.fittedTo);
    if ( host && undo && Object.keys(undo).length ) host.update(undo);
    const resets = host ? alterResets(item.system.toObject().alters ?? []) : {};
    if ( Object.keys(resets).length ) host.update(resets);
  });
  // The shop's list is read again when an upgrade is made or changed.
  for ( const hook of ["createItem", "updateItem", "deleteItem"] ) Hooks.on(hook, item => {
    if ( item.type === "upgrade" && !item.parent ) catalog = null;
    // An open workshop follows what happens to its item and to the upgrades on its character.
    for ( const app of open.values() ) if ( app.rendered && ((item.id === app.item.id) || ((item.type === "upgrade") && (!item.parent || (item.parent === app.actor)))) ) app.render();
  });
  Hooks.on("updateActor", actor => { for ( const app of open.values() ) if ( app.rendered && (app.actor === actor) ) app.render(); });
}
