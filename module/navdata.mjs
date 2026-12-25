/**
 * Navigation data: what a course through hyperspace is plotted from.
 *
 *     The Astrogate DC goes by the age of the data for the two worlds: under a day 10, under a week 15, under a month 20, under
 *     a year 25, older 30 (GALAXY.ages). A ship's own data is as old as its last finished journey between the two.
 *     Data is a thing, a datacard: an equipment item for one pair of worlds, with the moment it was got, how old it was then
 *     and where it came from (flags.saga-edition.nav = { a, b, aName, bName, at, age0, source }). Its age is counted from the
 *     world clock. A ship plots with the freshest of its own data and the cards aboard: in its hold or carried by whoever
 *     sits at one of its stations.
 *
 *     Vendors. The GM says what a vendor is (spaceport control, 150 credits, both the captain's licence and the ship's
 *     operating licence needed; the Navigators' Guild, 500; a bribed official, 300 and a DC 10 Gather Information check), on
 *     which world it is, and which destinations it has data for: nothing is on offer that the GM did not put there. For each
 *     destination the rules' own age and price are filled in (suggested): spaceport data is under a day old along the same
 *     major hyperlane, under a month for the Outer Rim, under a week elsewhere, and there is none for the Deep Core, the
 *     Unknown Regions and Wild Space; the Guild's is under a week, under a month for Wild Space and the Deep Core, under a
 *     year for the Unknown Regions. The GM may change either, and may add what the rules say is not to be had: it is marked.
 *     A card sold is as old as the youngest its band allows (a day's worth of "under a week" is a day old), so that it gives
 *     the DC the rule promises when it is bought and keeps it for as long as that band lasts.
 *
 * On a vendor: navSource ("port", "guild", "bribe" or ""), navWorld (a chart world's id), nav: [{ w, age, price }] (age and
 * price only where the GM changed them), authority (a spaceport authority, which files ships' papers: ship-licences.mjs).
 */
import { GALAXY, ageOf, worldOf } from "./galaxy.mjs";
import { LANES, squareOfWorld, laneSquares } from "./galaxy-grid.mjs";

const ID = "saga-edition", DAY = 86400;

/** The sources, what each asks, where the rules say each has nothing, the worst band each lists, and how old a band's card is when sold (days). */
export const NAV = {
  sources: { port: { price: 150, licences: true, none: ["deepCore", "unknown", "wildSpace"], worst: "month" }, guild: { price: 500, none: [], worst: "year" },
    bribe: { price: 300, skill: "gatherInformation", dc: 10, none: ["deepCore", "unknown", "wildSpace"], worst: "month" } },
  start: { day: 0, week: 1, month: 5, year: 35, old: 368 }
};

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** The major hyperlanes a square lies on, and a world: by its own record where the GM said so, else by its square if it is a known world. */
const ON_LANE = new Map(LANES.map(l => [l.id, laneSquares(l)]));
export const lanesOfSquare = square => square ? LANES.filter(l => ON_LANE.get(l.id).has(square)).map(l => l.id) : [];
export const lanesOf = world => world?.lanes?.length ? [...world.lanes] : lanesOfSquare(world?.known ? squareOfWorld({ slug: world.known }) : null);
export const sameLane = (a, b) => { const mine = lanesOf(a); return lanesOf(b).some(l => mine.includes(l)); };

/**
 * What the rules give for data to a world from a source: { age: a band, or null where the source has none; price; whenAvailable }.
 * @param {string} source          "port", "guild" or "bribe" (a bribed official hands over what spaceport control has)
 * @param {object} o
 * @param {string} o.region        The destination's region
 * @param {boolean} o.sameLane     Both worlds lie on one major hyperlane
 */
export function suggested(source, { region = "", sameLane: lane = false } = {}, nav = NAV) {
  const s = nav.sources[source];
  if ( !s ) return null;
  if ( source === "guild" ) return { price: s.price, age: ["wildSpace", "deepCore"].includes(region) ? "month" : (region === "unknown") ? "year" : "week", whenAvailable: region === "unknown" };
  return { price: s.price, age: s.none.includes(region) ? null : lane ? "day" : (region === "outerRim") ? "month" : "week", whenAvailable: false };
}

/** One destination as a vendor offers it: the GM's own age and price where set, else the rules'. `own`: the rules say there is none, the GM put it there. */
export function offerOf(entry, source, facts, nav = NAV) {
  const rule = suggested(source, facts, nav);
  if ( !rule ) return null;
  return { w: entry.w, age: entry.age || rule.age || nav.sources[source].worst, price: Number.isFinite(entry.price) ? entry.price : rule.price, rule, own: !rule.age, changed: !!entry.age || Number.isFinite(entry.price) };
}

/** The destinations a bulk key adds: a region's worlds, a lane's, those the party has visited, or all. Never the vendor's own world. */
export function bulkOf(chart, kind, arg = "", home = "") {
  const all = chart.worlds.filter(w => w.id !== home);
  const got = (kind === "region") ? all.filter(w => w.region === arg) : (kind === "lane") ? all.filter(w => lanesOf(w).includes(arg))
    : (kind === "visited") ? all.filter(w => chart.visits.some(v => v.world === w.id)) : (kind === "all") ? all : [];
  return got.map(w => w.id);
}
/** A vendor's list with destinations added (once each), or one taken out. */
export const withDestinations = (list = [], ids = []) => [...list, ...[...new Set(ids)].filter(id => !list.some(e => e.w === id)).map(w => ({ w }))];
export const withoutDestination = (list = [], id) => list.filter(e => e.w !== id);

/** A datacard's own data, for data of a band got now. */
export const cardData = ({ a, b, aName = "", bName = "", age, source, now }, nav = NAV) => ({ a, b, aName, bName, at: now, age0: nav.start[age] ?? 0, source });
/** Whether a card is for these two worlds (either way), and how old its data is now, in days. */
export const cardFits = (nav, a, b) => !!nav && (((nav.a === a) && (nav.b === b)) || ((nav.a === b) && (nav.b === a)));
export const cardAge = (nav, now) => Math.max(0, (Number(nav.age0) || 0) + ((now - (Number(nav.at) || 0)) / DAY));

/** A ship's own data with a journey just finished: the latest for each pair of worlds. */
export function withOwn(list = [], a, b, at) {
  if ( !a || !b || (a === b) ) return list;
  return [...list.filter(o => !cardFits(o, a, b)), { a, b, at }];
}

/**
 * The freshest data a ship has for two worlds: of the cards aboard ({ id, name, nav }) and its own journeys ({ a, b, at }).
 * @returns {{kind: "card" | "own", days: number, band: string, dc: number, name: string, id: string, source: string} | null}
 */
export function freshest({ cards = [], own = [], a, b, now }, g = GALAXY) {
  const all = [...cards.filter(c => cardFits(c.nav, a, b)).map(c => ({ kind: "card", days: cardAge(c.nav, now), name: c.name, id: c.id, source: c.nav.source ?? "" })),
    ...own.filter(o => cardFits(o, a, b)).map(o => ({ kind: "own", days: Math.max(0, (now - o.at) / DAY), name: "", id: "", source: "own" }))].sort((x, y) => x.days - y.days);
  if ( !all.length ) return null;
  const band = ageOf(all[0].days, g);
  return { ...all[0], band, dc: g.ages.find(x => x.id === band).dc };
}

/* -------------------------------------------- */
/*  What a ship has                             */
/* -------------------------------------------- */

const N = (key, data) => data ? game.i18n.format(`SAGA.Nav.${key}`, data) : game.i18n.localize(`SAGA.Nav.${key}`);
const G = (key, data) => data ? game.i18n.format(`SAGA.Galaxy.${key}`, data) : game.i18n.localize(`SAGA.Galaxy.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const Msg = () => foundry.documents.ChatMessage.implementation;
const lookup = uuid => { try { return uuid ? fromUuidSync(uuid) : null; } catch { return null; } };
const navOf = item => item?.flags?.[ID]?.nav ?? null;

/** The cards aboard a ship: in its hold, or carried by whoever sits at one of its stations. */
export function cardsAboard(ship) {
  const crew = [...new Set((ship?.system?.stations ?? []).map(st => lookup(st.actor)).filter(a => a && (a.type !== "vehicle")))];
  return [ship, ...crew].flatMap(a => (a?.items ?? []).filter(navOf).map(i => ({ id: i.uuid, name: i.name, nav: navOf(i), with: a.name })));
}

/** The freshest data a ship has for two worlds of the chart, now. `journeys`: the chart's own record, for the party's ship. */
export function dataFor(ship, a, b, journeys = []) {
  const own = [...(ship?.flags?.[ID]?.navOwn ?? []), ...journeys.map(j => ({ a: j.from, b: j.to, at: j.time }))];
  return freshest({ cards: cardsAboard(ship), own, a, b, now: game.time.worldTime });
}

/** Whether one of these droids carries current data (under a day old) for two worlds: it spares a ship without a navicomputer the penalty. */
export const storedFor = (droids, a, b) => droids.some(d => (d.items ?? []).some(i => cardFits(navOf(i), a, b) && (cardAge(navOf(i), game.time.worldTime) < 1)));

/** What that data is, in words. */
export const dataText = found => !found ? N("none") : (found.kind === "own") ? N("ownData", { age: G(`age.${found.band}`) }) : N("cardData", { name: found.name, age: G(`age.${found.band}`) });

/** A journey finished: the ship has its own data for the two worlds, dated now. */
export async function journeyDone(ship, a, b) {
  if ( !ship?.isOwner || !a || !b || (a === b) ) return;
  return ship.setFlag(ID, "navOwn", withOwn(ship.flags?.[ID]?.navOwn ?? [], a, b, game.time.worldTime));
}

/** A datacard as an item's data. */
export function cardItem({ from, to, age, source, price = 0 }) {
  return { name: N("cardName", { a: from.name, b: to.name }), type: "equipment", img: "icons/svg/book.svg", system: { cost: price, description: `<p>${esc(N("cardText", { a: from.name, b: to.name, source: N(`source.${source}`) }))}</p>` },
    flags: { [ID]: { nav: cardData({ a: from.id, b: to.id, aName: from.name, bName: to.name, age, source, now: game.time.worldTime }) } } };
}

/* -------------------------------------------- */
/*  At a vendor                                 */
/* -------------------------------------------- */

const chart = async () => (await import("./galaxy.mjs")).stateNow();
const bandWords = age => G(`age.${age}`);
const cr = n => game.i18n.format("SAGA.Shop.credits", { n: Math.round(n).toLocaleString("en-US") });
/** The world a vendor is on: the one set, else the world of the scene in view. */
export const homeOf = (v, data) => worldOf(data, v.navWorld) ?? worldOf(data, canvas?.scene?.flags?.[ID]?.world) ?? null;
/** A vendor's destinations as offered: [{ world, age, price, own, rule }]. */
export function offersOf(v, data) {
  const home = homeOf(v, data);
  return (v.nav ?? []).map(e => { const world = worldOf(data, e.w), o = world ? offerOf(e, v.navSource, { region: world.region, sameLane: !!home && sameLane(home, world) }) : null; return o ? { ...o, world } : null; }).filter(Boolean)
    .sort((x, y) => x.world.name.localeCompare(y.world.name));
}

/** Buy the data for one destination: the licences spaceport control asks for, the bribe's check, the price through the ledger, and the card. */
export async function buyData(actor, v, w, { free = false } = {}) {
  const data = await chart(), home = homeOf(v, data), offer = offersOf(v, data).find(o => o.w === w), src = NAV.sources[v.navSource];
  if ( !actor || !offer || !src ) return false;
  if ( !home ) { ui.notifications.warn(N("warn.noHome")); if ( !game.user.isGM ) return false; }
  if ( src.licences && !free ) {
    const { papersFor } = await import("./ship-licences.mjs"), lack = papersFor(actor);
    if ( lack.length ) { ui.notifications.warn(N("warn.papers", { what: lack.join(", ") })); if ( !game.user.isGM ) return false; }
  }
  const price = free ? 0 : offer.price, have = actor.system.credits ?? 0;
  if ( price > have ) { ui.notifications.warn(game.i18n.format("SAGA.Shop.tooDear", { total: cr(price), have: cr(have) })); return false; }
  if ( src.skill && !free ) {
    const { promptCheck } = await import("./rolls.mjs"), { settle } = await import("./upgrades.mjs"), s = actor.system.skills[src.skill], title = N("bribeCheck", { name: offer.world.name });
    const message = await promptCheck(actor, { mod: s?.total ?? 0, flavor: title, targets: [`skill.${src.skill}`, "skill.all"], untrained: !s?.trained, use: { take10: false, take20: false, tags: ["bribe"], resolve: () => ({ dc: { value: src.dc, label: `DC ${src.dc}` }, notes: [N("bribeNote", { price: cr(price) })] }) } });
    if ( !message ) return false;
    const total = await settle(message, actor, { title, text: t => N("bribeShort", { total: t, dc: src.dc }), enough: t => t >= src.dc });
    // (The bribe is spent whether or not anybody deals.)
    if ( total < src.dc ) { if ( price ) await actor.update({ "system.credits": have - price }, { sagaWhy: N("bribeLost", { name: v.name }), sagaPartyName: v.keeper || v.name }); return false; }
  }
  const name = N("cardName", { a: home?.name ?? "?", b: offer.world.name });
  if ( price ) await actor.update({ "system.credits": have - price }, { sagaWhy: game.i18n.format("SAGA.Shop.boughtAt", { name: v.name }), sagaPartyName: v.keeper || v.name, sagaLines: [{ text: name, amount: price }] });
  await actor.createEmbeddedDocuments("Item", [cardItem({ from: home ?? { id: "", name: "?" }, to: offer.world, age: offer.age, source: v.navSource, price })]);
  await Msg().create({ speaker: Msg().getSpeaker({ actor }), whisper: Msg().getWhisperRecipients("GM").map(u => u.id),
    content: `<div class="saga-receipt"><p class="head"><i class="fa-solid fa-receipt" inert></i> <strong>${esc(v.name)}</strong></p><ul><li><span>${esc(name)} (${esc(bandWords(offer.age))})</span><span>${esc(cr(price))}</span></li></ul></div>` });
  return true;
}

/** The buyer's counter: the destinations this vendor has data for, each with its age and price. */
class NavCounter extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = { classes: ["saga", "saga-attack", "saga-nav"], tag: "div", window: { icon: "fa-solid fa-sd-card", resizable: true }, position: { width: 520, height: "auto" } };
  constructor(v, actor, shop) { super({ id: `saga-nav-${v.id}` }); this.v = v; this.actor = actor; this.shop = shop; }
  get title() { return N("title"); }
  /** @override */
  async _renderHTML() {
    const { vendor } = await import("./shop.mjs"), sliced = !!this.v.sliced, v = { ...(vendor(this.v.id) ?? this.v), ...(sliced ? { navSource: "port", sliced } : {}) }, data = await chart(), home = homeOf(v, data), offers = offersOf(v, data).map(o => sliced ? { ...o, price: 0 } : o), src = sliced ? null : NAV.sources[v.navSource];
    this.v = v;
    return `<div class="nav-counter"><div class="readout nav-head"><div class="name">${esc(N(`source.${v.navSource}`))}</div><div class="sub">${esc(home ? N("from", { name: home.name }) : N("warn.noHome"))}${src?.licences ? ` · ${esc(N("needsPapers"))}` : ""}${src?.skill ? ` · ${esc(N("needsCheck", { dc: src.dc }))}` : ""}</div></div>
      ${offers.length ? `<ul class="nav-list">${offers.map(o => `<li><span class="n">${esc(o.world.name)}${o.world.region ? `<small>${esc(G(`region.${o.world.region}`))}</small>` : ""}</span><span class="tag">${esc(bandWords(o.age))}</span><b>${esc(cr(o.price))}</b>
        <button type="button" class="saga-chip act" data-buy="${esc(o.w)}"${this.actor ? "" : " disabled"}><span>${esc(N("buy"))}</span></button></li>`).join("")}</ul>` : `<p class="hint">${esc(N("nothing"))}</p>`}
      ${this.actor ? `<p class="hint">${esc(N("buyer", { name: this.actor.name, have: cr(this.actor.system.credits ?? 0) }))}</p>` : ""}</div>`;
  }
  /** @override */
  _replaceHTML(result, content) {
    content.innerHTML = result;
    content.onclick = async event => { const b = event.target.closest("[data-buy]"); if ( !b ) return; b.disabled = true; if ( await buyData(this.actor, this.v, b.dataset.buy, { free: !!this.v.sliced }) ) ui.notifications.info(N("bought")); this.render(); this.shop?.render(); };
  }
}
export function openCounter(v, actor, shop = null) { const app = new NavCounter(v, actor, shop); app.render({ force: true }); return app; }

/** The GM's side: what this vendor is, where, and which destinations it has data for. */
class NavStock extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = { classes: ["saga", "saga-attack", "saga-nav"], tag: "div", window: { icon: "fa-solid fa-sd-card", resizable: true }, position: { width: 640, height: 640 } };
  constructor(id) { super({ id: `saga-navstock-${id}` }); this.vid = id; }
  get title() { return N("stockTitle"); }
  async #edit(fn) { const { changeVendor } = await import("./shop.mjs"); await changeVendor(this.vid, fn); return this.render(); }
  /** @override */
  async _renderHTML() {
    const { vendor } = await import("./shop.mjs"), v = vendor(this.vid), data = await chart();
    if ( !v ) return `<p class="hint">${esc(N("nothing"))}</p>`;
    const home = homeOf(v, data), offers = offersOf(v, data), chip = (on, attrs, label) => `<button type="button" class="saga-chip${on ? " on" : ""}" aria-pressed="${!!on}" ${attrs}><span>${esc(label)}</span></button>`;
    const act = (attrs, label, off = false) => `<button type="button" class="saga-chip act" ${attrs}${off ? " disabled" : ""}><span>${esc(label)}</span></button>`;
    const regions = [...new Set(data.worlds.map(w => w.region).filter(Boolean))], lanes = LANES.filter(l => data.worlds.some(w => lanesOf(w).includes(l.id)));
    return `<div class="nav-stock"><h4>${esc(N("source.title"))}</h4><div class="chips set">${["port", "guild", "bribe"].map(k => chip(v.navSource === k, `data-source="${k}"`, N(`source.${k}`))).join("")}${chip(!!v.authority, "data-authority", N("authority"))}</div>
      <div class="shiprow"><span>${esc(N("home"))}</span>${act("data-home", v.navWorld ? (worldOf(data, v.navWorld)?.name ?? N("pickWorld")) : home ? N("homeScene", { name: home.name }) : N("pickWorld"))}</div>
      <h4>${esc(N("destinations"))}</h4>
      <div class="chips">${act("data-add", N("add.one"), !v.navSource)}${lanes.map(l => act(`data-bulk="lane" data-arg="${l.id}"`, l.name, !v.navSource)).join("")}</div>
      <div class="chips">${regions.map(r => act(`data-bulk="region" data-arg="${r}"`, G(`region.${r}`), !v.navSource)).join("")}${act('data-bulk="visited"', N("add.visited"), !v.navSource)}${act('data-bulk="all"', N("add.all"), !v.navSource)}</div>
      ${offers.length ? `<table class="nav-table"><thead><tr><th>${esc(N("col.world"))}</th><th>${esc(N("col.age"))}</th><th>${esc(N("col.price"))}</th><th></th></tr></thead><tbody>${offers.map(o => `<tr data-w="${esc(o.w)}"><td><b>${esc(o.world.name)}</b>${o.world.region ? `<small>${esc(G(`region.${o.world.region}`))}</small>` : ""}
          ${o.own ? `<small class="warn"><i class="fa-solid fa-triangle-exclamation" inert></i> ${esc(N("againstRule", { source: N(`source.${v.navSource}`) }))}</small>` : o.rule.whenAvailable ? `<small>${esc(N("whenAvailable"))}</small>` : ""}</td>
          <td><select data-age aria-label="${esc(N("col.age"))}">${GALAXY.ages.filter(a => a.id !== "none").map(a => `<option value="${a.id}"${(a.id === o.age) ? " selected" : ""}>${esc(bandWords(a.id))}${(a.id === o.rule.age) ? ` · ${esc(N("byRule"))}` : ""}</option>`).join("")}</select></td>
          <td><input type="number" data-price min="0" step="10" value="${o.price}" aria-label="${esc(N("col.price"))}"></td>
          <td><button type="button" data-drop aria-label="${esc(N("remove"))}" data-tooltip="${esc(N("remove"))}"><i class="fa-solid fa-xmark" inert></i></button></td></tr>`).join("")}</tbody></table>
        <div class="chips">${act("data-clear", N("removeAll"))}</div>` : `<p class="hint">${esc(N(v.navSource ? "emptyStock" : "noSource"))}</p>`}</div>`;
  }
  /** @override */
  _replaceHTML(result, content) {
    content.innerHTML = result;
    content.onclick = async event => {
      const b = event.target.closest("button"); if ( !b ) return;
      const d = b.dataset, data = await chart(), { vendor } = await import("./shop.mjs"), v = vendor(this.vid), home = homeOf(v, data)?.id ?? "";
      if ( d.source ) return this.#edit(x => { x.navSource = (x.navSource === d.source) ? "" : d.source; });
      if ( "authority" in d ) return this.#edit(x => { x.authority = !x.authority; });
      if ( d.bulk ) { const ids = bulkOf(data, d.bulk, d.arg ?? "", home); return this.#edit(x => { x.nav = withDestinations(x.nav, ids); }); }
      if ( "clear" in d ) return this.#edit(x => { x.nav = []; });
      if ( "drop" in d ) { const w = b.closest("tr").dataset.w; return this.#edit(x => { x.nav = withoutDestination(x.nav, w); }); }
      if ( ("add" in d) || ("home" in d) ) {
        const { pickFrom } = await import("./picker.mjs"), has = new Set((v.nav ?? []).map(e => e.w));
        const list = data.worlds.filter(w => ("home" in d) || ((w.id !== home) && !has.has(w.id))).map(w => ({ id: w.id, name: w.name, img: w.img || "icons/svg/sun.svg", words: w.region ? G(`region.${w.region}`) : "" }));
        const got = await pickFrom(list, { title: N(("home" in d) ? "home" : "add.one") });
        if ( got ) return this.#edit(x => { if ( "home" in d ) x.navWorld = got.id; else x.nav = withDestinations(x.nav, [got.id]); });
      }
    };
    content.onchange = event => {
      const w = event.target.closest("tr")?.dataset.w, el = event.target; if ( !w ) return;
      return this.#edit(x => { const e = (x.nav ?? []).find(n => n.w === w); if ( !e ) return; if ( "age" in el.dataset ) e.age = el.value; if ( "price" in el.dataset ) e.price = Math.max(0, Number(el.value) || 0); });
    };
  }
}
export function openStock(id) { const app = new NavStock(id); app.render({ force: true }); return app; }

/** A vendor's lines in the shop: what it has beside its shelves. */
export function shopLines(v) {
  return `${(v.navSource && (v.nav ?? []).length) ? `<button type="button" class="line" data-do="navData"><span><i class="fa-solid fa-sd-card" inert></i> ${esc(N("title"))}</span><small>${v.nav.length}</small></button>` : ""}
    ${v.authority ? `<button type="button" class="line" data-do="navPapers"><span><i class="fa-solid fa-id-card" inert></i> ${esc(game.i18n.localize("SAGA.Papers.title"))}</span></button>` : ""}`;
}
/** One of those lines was pressed. True: it was. */
export async function shopAct(what, v, actor, shop) {
  if ( what === "navData" ) { openCounter(v, actor, shop); return true; }
  if ( what === "navPapers" ) { (await import("./ship-licences.mjs")).openPapers({ actor, authority: true }); return true; }
  if ( what === "navStock" ) { openStock(v.id); return true; }
  return false;
}
/** The GM's key to it, in a vendor's set-up. */
export const stockKey = v => `<h3>${esc(N("title"))}</h3><button type="button" data-do="navStock">${esc(N("stockKey", { n: (v.nav ?? []).length }))}</button>`;

/** In a console's file, for the GM: whose navigation data it is (a vendor that has some), if any. */
export function navFileSelect(file) {
  let list = [];
  try { list = (game.settings.get(ID, "vendors")?.list ?? []).filter(v => v.navSource && v.nav?.length); } catch { /* not there yet */ }
  if ( !list.length && !file.nav ) return "";
  return `<select data-f="nav" aria-label="${esc(N("fileOf"))}" data-tooltip="${esc(N("fileOf"))}"><option value="">${esc(N("fileNone"))}</option>${list.map(v => `<option value="${esc(v.id)}"${(file.nav === v.id) ? " selected" : ""}>${esc(N("fileIs", { name: v.name }))}</option>`).join("")}</select>`;
}

/** Called at init (from galaxy.mjs). */
export function registerNav() {
  // What a datacard is, on its own sheet: the two worlds, where it is from, how old it is now and the DC that gives.
  Hooks.on("renderItemSheetV2", (app, element) => {
    const nav = navOf(app.document);
    if ( !nav || element.querySelector(".saga-navcard") ) return;
    const days = cardAge(nav, game.time.worldTime), band = ageOf(days), box = document.createElement("div");
    box.className = "saga-navcard";
    box.innerHTML = `<span>${esc(nav.aName)} <i class="fa-solid fa-angles-right" inert></i> ${esc(nav.bName)}</span><span>${esc(N(`source.${nav.source}`))}</span><b>${esc(G(`age.${band}`))} · DC ${GALAXY.ages.find(a => a.id === band).dc}</b>`;
    // A route of the party's own charting: what it is worth is the GM's to say (0: not for sale in the shops).
    if ( nav.source === "mapped" ) {
      box.insertAdjacentHTML("beforeend", game.user.isGM ? `<label class="worth">${esc(N("worth"))} <input type="number" min="0" step="50" value="${Number(nav.worth) || 0}"></label>` : (Number(nav.worth) > 0) ? `<span>${esc(N("worthIs", { n: cr(nav.worth) }))}</span>` : `<span>${esc(N("worthNone"))}</span>`);
      box.querySelector(".worth input")?.addEventListener("change", ev => app.document.setFlag(ID, "nav", { worth: Math.max(0, Math.floor(Number(ev.target.value) || 0)) }));
    }
    (element.querySelector(".window-content") ?? element).prepend(box);
  });
  // Sliced out of a spaceport's computer: what that place has, for nothing. consoles.mjs calls this (on the GM's client) when a file marked as
  // navigation data has been downloaded; the card in the chat lets whoever got it take the datacards.
  Hooks.on("saga.consoleNavData", async ({ vendor: id, console: name = "" }) => {
    const { vendor } = await import("./shop.mjs"), v = vendor(id);
    if ( !game.users.activeGM?.isSelf || !v?.nav?.length ) return;
    await Msg().create({ speaker: { alias: name || N("title") }, flags: { [ID]: { navSliced: v.id } }, content: `<div class="saga-effect-card"><p>${esc(N("sliced", { name: v.name }))}</p><button type="button" data-saga-nav-sliced><i class="fa-solid fa-sd-card" inert></i> ${esc(N("takeData"))}</button></div>` });
  });
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const id = message.flags?.[ID]?.navSliced;
    if ( id ) html.querySelector("[data-saga-nav-sliced]")?.addEventListener("click", async () => {
      const { vendor } = await import("./shop.mjs"), v = vendor(id), actor = canvas.tokens?.controlled[0]?.actor ?? game.user.character;
      if ( !v ) return;
      if ( !actor?.isOwner ) return ui.notifications.warn(N("warn.whoTakes"));
      openCounter({ ...v, sliced: true }, actor);
    });
  });
}
