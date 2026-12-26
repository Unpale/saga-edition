/**
 * Vendors: shops the GM opens, with their stock, prices and haggling.
 *
 * Vendors and the GM's own packs of stock are world settings, which only the GM writes and everyone reads. What a vendor
 * sells is a list of { k: the product, on: whether it is for sale, price: in place of the listed one }. A product is
 * named by its compendium and id ("weapons:saga…"), "service:…" for a service, or an entry of the vendor's own.
 *
 * Haggling is a Persuasion check, once for each product of a vendor and each character. The result is kept on the
 * character, so it needs no GM at hand, and stands until the GM clears it. A purchase is the buyer's own doing as well.
 *
 * The windows are shop-window.mjs. The pure parts touch nothing of Foundry and can be tested on their own.
 */
import { addTool } from "./toolbar.mjs";
import { SAGA } from "./config.mjs";
import { SERVICES, PACKS } from "./shop-data.mjs";
import { rollOptions, rollModifiers } from "./modifiers.mjs";
import { speedFor } from "./droid.mjs";
import { relay, onRelay } from "./relay.mjs";
import { STARSHIPS } from "./organization-data.mjs";
import { favorAt } from "./organizations.mjs";
import { OBJECTS } from "./loot-rules.mjs";

const ID = "saga-edition";

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

const round = n => Math.max(0, Math.round(n));

/** The licence a thing needs: the hardest of its ratings. "": none. */
export function licenceOf(av = []) {
  return ["illegal", "military", "restricted", "licensed"].find(key => av.includes(key)) ?? "";
}

/**
 * What a product costs one buyer at one vendor.
 * @param {object} o
 * @param {number} o.list        Its listed price
 * @param {number} [o.price]     The vendor's own price for it (null: the listed one)
 * @param {number} [o.times]     What the size it is for multiplies either by
 * @param {string} [o.licence]   What licence it needs
 * @param {string} [o.law]       How the vendor deals with that: "fee" (the fee is added), "black" (black market price), "none"
 * @param {number} [o.discount]  Per cent off everything here
 * @param {boolean} [o.won]      Haggled down
 * @returns {{was: number, full: number, price: number, fee: number}}   was: before any discount; full: before haggling
 */
export function priceFor({ list, price = null, times = 1, licence = "", law = "none", discount = 0, won = false, less = 0 }) {
  const rule = SAGA.shop.licences[licence], base = (price ?? list) * times * ((law === "black" && rule) ? Math.max(1, rule.black - less) : 1);
  const full = round(base * (1 - (Math.min(100, Math.max(0, discount)) / 100)));
  return { was: round(base), full, price: won ? round(full * SAGA.shop.haggled) : full, fee: ((law === "fee") && rule) ? round(list * times * rule.fee) : 0 };
}

/** Whether a product answers one line of a pack. */
export function answers(p, pick) {
  const some = (want, has) => [want].flat().some(has), av = p.av ?? [];
  if ( p.from !== pick.from ) return false;
  if ( !!pick.used !== !!p.used ) return false;
  if ( pick.names ) return pick.names.includes(p.name);
  if ( pick.like && !new RegExp(pick.like).test(p.name) ) return false;
  if ( pick.shelf && !some(pick.shelf, s => s === p.shelf) ) return false;
  if ( pick.notShelf?.includes(p.shelf) ) return false;
  if ( (pick.max !== undefined) && (p.price > pick.max) ) return false;
  if ( (pick.min !== undefined) && (p.price < pick.min) ) return false;
  if ( pick.av && !pick.av.includes(licenceOf(av)) ) return false;
  return !(pick.no ?? []).some(key => av.includes(key));
}

/** A pack's stock: kept as a list once a GM has changed it, otherwise whatever answers its lines. */
export const packStock = (pack, products) => pack.stock ?? [...products.values()].filter(p => pack.pick.some(line => answers(p, line))).map(p => ({ k: p.key, on: true }));

/** A vendor's stock with these on it and for sale; what was there keeps its price. */
export function withStock(stock, entries) {
  const add = new Map(entries.map(e => [e.k, e])), has = new Set(stock.map(s => s.k));
  return [...stock.map(s => add.has(s.k) ? { ...s, on: true } : s), ...[...add.values()].filter(e => !has.has(e.k)).map(e => ({ ...e, on: true }))];
}

/** So many of a list, drawn at random, none twice: all of it when there are not that many. */
export function drawn(list, n, rand = Math.random) {
  const left = [...list], out = [];
  while ( left.length && (out.length < n) ) out.push(...left.splice(Math.floor(rand() * left.length), 1));
  return out;
}

/** What a filter leaves of a list of products: words, shelves (any of them), licences turned off, highest price. */
export function filtered(products, { find = "", shelf = "", shelves = null, hide = new Set(), max = 0 } = {}) {
  const words = find.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return products.filter(p => (!shelf || (p.shelf === shelf)) && (!shelves?.size || shelves.has(p.shelf)) && !hide.has(licenceOf(p.av)) && (!(max > 0) || (p.price <= max)) && words.every(w => p.hay.includes(w)));
}

/* -------------------------------------------- */
/*  What there is to sell                       */
/* -------------------------------------------- */

export const T = (key, data) => data ? game.i18n.format(`SAGA.Shop.${key}`, data) : game.i18n.localize(`SAGA.Shop.${key}`);
export const escape = text => foundry.utils.escapeHTML(String(text ?? ""));
export const cr = n => T("credits", { n: Math.round(n).toLocaleString("en-US") });
const listed = text => Number(String(text ?? "").replace(/[,.\s](?=\d{3})/g, "").match(/\d+/)?.[0] ?? 0);
const levels = av => (Array.isArray(av) ? av : (av instanceof Set) ? [...av] : String(av ?? "").split(",")).map(s => s.trim().toLowerCase()).filter(s => SAGA.availabilities.includes(s));
const title = text => { const t = String(text ?? "").toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1); };
const plain = html => String(html ?? "").replace(/<li>/g, " · ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

const WEAPON_SHELF = { Pistols: "Pistols", Rifles: "Rifles", Grenades: "Grenades", Lightsabers: "Lightsabers", "Heavy Weapons": "Heavy weapons", "Simple Weapons": "Melee weapons", "Advanced Melee Weapons": "Melee weapons" };
const DROID_SHELF = { locomotion: "Droid locomotion", processor: "Droid processors", appendage: "Droid appendages", accessory: "Droid accessories" };
const SHIP_SHELF = { weapon: "Ship weapons", shield: "Ship shields and armor", armor: "Ship shields and armor", engine: "Engines and hyperdrives", hyperdrive: "Engines and hyperdrives", sensor: "Ship sensors", other: "Ship fittings" };
const CRAFT_SHELF = { speeder: "Speeders", airspeeder: "Airspeeders", starfighter: "Starfighters", spaceTransport: "Space transports", capitalShip: "Capital ships", spaceStation: "Space stations" };

/** What each size multiplies a ship part's price by; and a droid part's, against a Medium droid's. */
const shipSizes = () => ({ huge: 1, ...SAGA.vehicleCostModifier });
export function droidSizes(s) {
  const raw = size => (s.costFactor ? (SAGA.droidSizes[size].cost ?? 1) : 1) * ((s.costBasis === "speed") ? (speedFor(s.speeds, size) ** 2) : 1), base = raw("medium");
  return { base: base || 1, sizes: Object.fromEntries(Object.keys(SAGA.droidSizes).map(k => [k, raw(k) / (base || 1)]).filter(([, x]) => x > 0)) };
}

/** One compendium's entries as products. */
const READ = {
  weapons: e => e.system.natural ? null : { shelf: WEAPON_SHELF[e.system.group] ?? "Exotic weapons", what: [e.system.damage, e.system.damageType ? game.i18n.localize(`SAGA.DamageType.${e.system.damageType}`) : ""].filter(Boolean).join(" ") },
  armor: e => ({ shelf: /^Energy Shield/.test(e.name) ? "Energy shields" : `${title(e.system.armorType || "light")} armor`, what: e.system.reflex ? T("toReflex", { n: e.system.reflex }) : "" }),
  equipment: e => ({ shelf: title(e.system.category) || T("other"), what: "" }),
  upgrades: e => ({ shelf: { weapon: "Weapon upgrades", armor: "Armor upgrades" }[e.system.kind] ?? "Universal upgrades", what: e.system.slots ? T("slots", { n: e.system.slots }) : "" }),
  "droid-systems": e => (e.system.category === "quirk") ? null : (() => {
    const sized = e.system.costFactor || (e.system.costBasis === "speed"), { base, sizes } = sized ? droidSizes(e.system) : {};
    // (Priced on the droid's own locomotion: only the GM can say what that comes to.)
    return { shelf: DROID_SHELF[e.system.category] ?? "Droid accessories", what: sized ? T("bySize") : "", price: (e.system.costBasis === "locomotion") ? 0 : Math.round((Number(e.system.cost) || 0) * (base ?? 1)), ...(sized ? { sizes, size: "medium" } : {}) };
  })(),
  "vehicle-systems": e => (e.system.category === "tactic") ? null : { shelf: SHIP_SHELF[e.system.category] ?? "Ship fittings", price: e.system.costBase ?? 0, what: e.system.costBySize ? T("bySize") : "", ...(e.system.costBySize ? { sizes: shipSizes(), size: "huge" } : {}) },
  vehicles: e => { const c = String(e.system.cost ?? ""), used = /([\d,]+)\s*\(?used/i.exec(c), only = /^[\d,]+\s*used/i.test(c.trim());
    return /not available/i.test(c) ? null : { shelf: CRAFT_SHELF[e.system.kind] ?? "Ground vehicles", price: only ? 0 : listed(c), usedPrice: used ? listed(used[1]) : 0, what: T("cl", { n: e.system.cl ?? 0 }), actor: true }; },
  droids: e => { const head = plain(e.system.notes), price = /([\d,]+) credits/.exec(head); return { shelf: "Droids", price: price ? listed(price[1]) : 0, av: levels((/(Licensed|Restricted|Military|Illegal)/.exec(head.slice(0, 80)) ?? [""])[0]), what: /^CL \d+/.exec(head)?.[0] ?? "", text: head, actor: true }; }
};

let catalogue = null;

/** Everything the compendiums have that can be sold, once read: a Map by key. */
export function products() {
  catalogue ??= (async () => {
    const out = new Map(), add = p => out.set(p.key, { av: [], what: "", text: "", ...p, hay: `${p.name} ${p.shelf} ${p.what ?? ""} ${(p.av ?? []).join(" ")}`.toLowerCase() });
    await Promise.all(Object.entries(READ).map(async ([from, read]) => {
      const pack = game.packs.get(`${ID}.${from}`);
      if ( !pack ) return;
      for ( const e of await pack.getIndex({ fields: ["img", "system.plural", "system.cost", "system.costBase", "system.costBySize", "system.costFactor", "system.costBasis", "system.speeds", "system.availability", "system.group", "system.category", "system.kind", "system.armorType", "system.reflex", "system.damage", "system.damageType", "system.natural", "system.slots", "system.cl", "system.notes", "system.description"] }) ) {
        e.system ??= {};
        const made = read(e);
        if ( !made ) continue;
        const { usedPrice = 0, ...rest } = made, base = { key: `${from}:${e._id}`, from, uuid: e.uuid ?? `Compendium.${pack.collection}.${e._id}`, name: e.name, plural: e.system.plural || "", img: e.img || "icons/svg/item-bag.svg", price: Number(e.system.cost) || 0, av: levels(e.system.availability), text: plain(e.system.description ?? e.system.notes), ...rest };
        add(base);
        if ( usedPrice ) add({ ...base, key: `${base.key}#used`, name: T("usedName", { name: e.name }), price: usedPrice, used: true });
      }
    }));
    for ( const [slug, [name, price, shelf, img, text]] of Object.entries(SERVICES) ) add({ key: `service:${slug}`, from: "services", name, price, shelf, img, text, service: true });
    return out;
  })();
  return catalogue;
}

/** A product by key: out of the compendiums, or the vendor's (or pack's) own. */
export const productOf = (all, holder, key) => { const own = (holder?.own ?? []).find(o => o.key === key); return own ? { av: [], what: "", text: "", shelf: T("ownShelf"), img: "icons/svg/item-bag.svg", from: "own", ...own, hay: `${own.name} ${own.shelf ?? ""}`.toLowerCase() } : (all.get(key) ?? null); };

/** How many of a product there are to buy: no end of them, or for one that came from somebody's hands as many as did. */
export const leftOf = p => p?.one ? Math.max(1, p.left ?? 1) : Infinity;

/** Whether two things kept whole are alike in all but their ids, so that they stand on the shelf as one line. */
export function alike(a, b) {
  if ( (a?.length !== 1) || (b?.length !== 1) ) return false;
  const bare = ({ _id, effects = [], ...d }) => JSON.stringify([d.name, d.type, d.img, d.system, d.flags ?? {}, effects.map(e => e.name)]);
  return bare(a[0]) === bare(b[0]);
}

/** A thing as it stands, with what is fitted to it, kept whole so that it can be sold: its data first, then its upgrades'. Of a stack, one of it. */
export function snapshot(item) {
  const parts = ((item.system.quantity ?? 1) > 1) ? [] : (item.parent?.itemTypes?.upgrade ?? []).filter(u => u.system.fittedTo === item.id), ids = new Map([item, ...parts].map(d => [d.id, foundry.utils.randomID()]));
  return [item, ...parts].map(d => {
    const o = d.toObject(); o._id = ids.get(d.id);
    delete o.folder; delete o.ownership; delete o._stats; delete o.sort;
    if ( "fittedTo" in o.system ) o.system.fittedTo = ids.get(o.system.fittedTo) ?? "";
    if ( "container" in o.system ) o.system.container = "";
    if ( o.system.quantity > 1 ) o.system.quantity = 1;
    if ( o.flags?.[ID] ) for ( const key of ["held", "new", "lock", "order"] ) delete o.flags[ID][key];
    return o;
  });
}

/** The thing behind a product. One kept whole is put on a stand-in of its own, so that what is fitted to it counts. */
export async function docOf(p) {
  if ( !p?.data?.length ) return p?.uuid ? fromUuid(p.uuid) : null;
  const stand = new foundry.documents.Actor.implementation({ name: "-", type: "character", items: foundry.utils.deepClone(p.data) });
  return stand.items.get(p.data[0]._id) ?? null;
}

/* -------------------------------------------- */
/*  Vendors and packs                           */
/* -------------------------------------------- */

const copy = x => foundry.utils.deepClone(x);
export const vendors = () => copy(game.settings.get(ID, "vendors")?.list ?? []);
/** A store that is no vendor: gear issued to a mission, or asked of an organization (missions.mjs). Its vendor has `issue`: { of, left: { gear, ships }, allows, free }. */
let depot = null;
export const setDepot = fn => { depot = fn; };
export const vendor = id => String(id).startsWith("issue:") ? (depot?.(id) ?? null) : (vendors().find(v => v.id === id) ?? null);
const ownPacks = () => copy(game.settings.get(ID, "vendorPacks")?.list ?? []);

/** The GM's lock on the whole of it: while it is on, no player sees, haggles or buys anything anywhere. */
export const locked = () => !!game.settings.get(ID, "vendorsLocked");
export const setLocked = on => game.settings.set(ID, "vendorsLocked", !!on);
/** Whether this user may deal with a vendor now. */
export const mayDeal = v => game.user.isGM || !!v?.issue || (!locked() && !!vendor(v?.id)?.open);

/** One change at a time: what is stored is read again just before each is written. */
let queue = Promise.resolve();
const write = (key, fn) => { const run = async () => { const list = copy(game.settings.get(ID, key)?.list ?? []), out = await fn(list); await game.settings.set(ID, key, { list: Array.isArray(out) ? out : list }); }; queue = queue.then(run, run); return queue; };
export const changeVendors = fn => write("vendors", fn);
export const changeVendor = (id, fn) => write("vendors", list => { const v = list.find(x => x.id === id); if ( v ) fn(v); return list; });

export const blankVendor = () => ({ id: foundry.utils.randomID(8), name: T("newVendor"), keeper: "", img: "icons/svg/mystery-man.svg", text: "", open: false, haggles: true, mood: "indifferent", vs: "dc", skill: 5, discount: 0, law: "fee", stock: [], own: [] });

/** Every pack: the ready-made ones as they come or as the GM has changed them, then the GM's own. */
export function packs() {
  const own = ownPacks(), by = new Map(own.map(p => [p.id, p]));
  return [...PACKS.map(p => by.has(p.id) ? { ...p, ...by.get(p.id), changed: true, made: true } : { ...p, made: true }), ...own.filter(p => !PACKS.some(x => x.id === p.id))];
}

/** Keep a pack as the GM has made it. */
export const savePack = pack => write("vendorPacks", list => { const { made, changed, pick: rules, ...data } = pack; const i = list.findIndex(p => p.id === data.id); if ( i < 0 ) list.push(data); else list[i] = data; return list; });
/** Forget the GM's version: one of their own is gone, a ready-made one is as it came. */
export const dropPack = id => write("vendorPacks", list => list.filter(p => p.id !== id));

/* -------------------------------------------- */
/*  Haggling                                    */
/* -------------------------------------------- */

/** What a character has haggled: [{ v: vendor, k: product, ok, total, need, name }]. */
export const haggledBy = actor => actor?.getFlag(ID, "haggled") ?? [];
export const bargainOf = (actor, v, key) => haggledBy(actor).find(h => (h.v === v.id) && (h.k === key)) ?? null;
/** The one that counts now: none while the vendor's prices are fixed. (It is kept, for when they are not.) */
export const dealOf = (actor, v, key) => (actor && v?.haggles) ? bargainOf(actor, v, key) : null;

/** Clear what was haggled at a vendor: all of it, or one character's, or one product. The GM's doing. */
export async function clearHaggling(v, { actor = null, key = null } = {}) {
  for ( const a of (actor ? [actor] : game.actors.filter(x => haggledBy(x).some(h => h.v === v.id))) ) {
    await a.setFlag(ID, "haggled", haggledBy(a).filter(h => (h.v !== v.id) || (key && (h.k !== key))));
  }
}

/** The DC a vendor's attitude sets. Null: no haggling with them. */
export const haggleDc = v => SAGA.shop.haggleDc[v.mood] ?? null;
export const mayHaggle = v => v.haggles && (haggleDc(v) !== null);

/** What bears on a character's haggling over a product, for the check to look at. */
const haggling = product => ({ when: ["use:persuasion-haggle", "atVendor", ...(["", "licensed"].includes(licenceOf(product.av)) ? ["openGoods"] : [])], tags: ["haggle"] });
const HAGGLE = ["skill.persuasion", "skill.all"];
/** Their whole bonus to haggle over it, with what counts for haggling alone; and what they take off the DC. */
export const haggleBonus = (actor, product) => (actor.system.skills?.persuasion?.total ?? 0) + rollModifiers(actor.system.modifiers.reminders, HAGGLE, "", haggling(product)).bonus;
export const haggleEase = (actor, product) => rollModifiers(actor.system.modifiers.reminders, ["haggle.dc"], "", haggling(product)).bonus;

/**
 * Haggle over one product: a Persuasion check against the DC for the vendor's attitude, or against the vendor's own.
 * Whatever comes of it stands until the GM clears it.
 * @returns {Promise<object|null>}  null: called off
 */
export async function haggle(actor, v, product, { calm = false } = {}) {
  if ( !mayDeal(v) || !mayHaggle(v) || bargainOf(actor, v, product.key) ) return null;
  const { promptCheck, rollCheck } = await import("./rolls.mjs"), { settle } = await import("./vehicle.mjs");
  const skill = actor.system.skills.persuasion, targets = HAGGLE, { when, tags } = haggling(product), ease = haggleEase(actor, product);
  const flavor = T("haggleFor", { what: product.name }), opposed = v.vs === "skill";
  let need = haggleDc(v) + ease;
  const dc = opposed ? null : { value: need };
  let message;
  if ( calm ) message = await rollCheck(actor, { mod: skill.total, flavor, targets, choices: { mode: "take10", when, tags, dc, notes: [] } });
  else {
    const o = rollOptions(actor.system.modifiers.reminders, targets, "", { when, tags });
    const ask = o.bonuses.length || o.twice.some(x => !x.tied);
    message = await promptCheck(actor, { mod: skill.total, flavor, targets, fast: !ask, use: { tags, when, notice: false, free: true, resolve: () => ({ dc, notes: [] }) } });
  }
  if ( !message?.rolls ) return null;
  if ( opposed ) {
    const roll = await new foundry.dice.Roll("1d20 + @bonus", { bonus: v.skill }).evaluate();
    await roll.toMessage({ speaker: { alias: v.name }, flavor: escape(T("theirCheck", { name: v.keeper || v.name })) });
    need = roll.total + ease;
  }
  // (Taking 10, or rolling: whatever they can still do about a failure is asked before it stands.)
  const r = await settle({ actor }, { message, total: message.rolls[0].total, natural: 0 }, need, { strict: opposed });
  const entry = { v: v.id, k: product.key, name: product.name, ok: !!r.pass, total: r.total, need, vs: v.vs };
  await actor.setFlag(ID, "haggled", [...haggledBy(actor).filter(h => !((h.v === v.id) && (h.k === product.key))), entry]);
  return entry;
}

/* -------------------------------------------- */
/*  Buying                                      */
/* -------------------------------------------- */

/**
 * Licence fees waived (Connections), line by line, while the price of what has been bought that way stays within the
 * character's allowance. Changes the lines; returns what of the allowance they use.
 */
export function waiveFees(actor, lines) {
  const allowance = actor?.system?.modifiers?.totals?.["market.feeFree"] ?? 0;
  let left = Math.max(0, allowance - (actor?.getFlag?.(ID, "feeFreeUsed") ?? 0)), used = 0;
  for ( const l of lines ) {
    const cost = l.price * l.n;
    if ( !l.fee || (cost > left) ) continue;
    l.fee = 0; l.waived = true; left -= cost; used += cost;
  }
  return used;
}

/** What a character knows how to take off the black market's multiplier: for anything, or (a modifier's `onlyFor`) for one rating. */
const marketLess = (actor, licence) => actor ? (actor.system.modifiers?.totals?.["market.less"] ?? 0) + rollModifiers(actor.system.modifiers?.reminders ?? [], ["market.less"], "", { tags: [licence] }).bonus : 0;

/** The price of a product for a character at a vendor. */
export function costTo(actor, v, product, size = "") {
  if ( v.issue ) { const price = (v.issue.free && / armor$/.test(product.shelf)) ? 0 : Math.round(product.price * (product.sizes?.[size || product.size] ?? 1)); return { was: price, full: price, price, fee: 0 }; }
  const s = v.stock.find(x => x.k === product.key);
  // What the buyer knows whom to ask for: so much per cent off, by whether the goods are hard to come by.
  const plain = ["", "licensed"].includes(licenceOf(product.av)) && !(product.av ?? []).includes("rare");
  const cheaper = actor ? (actor.system.modifiers?.totals?.["shop.less"] ?? 0) + rollModifiers(actor.system.modifiers?.reminders ?? [], ["shop.less"], "", { when: ["atVendor", ...(plain ? ["openGoods"] : [])] }).bonus : 0;
  const favor = favorAt(actor, v.id), out = priceFor({ list: product.price, price: s?.price ?? null, times: product.sizes?.[size || product.size] ?? 1, licence: licenceOf(product.av), law: v.law, less: marketLess(actor, licenceOf(product.av)), discount: v.discount + favor.discount + cheaper, won: !!dealOf(actor, v, product.key)?.ok });
  if ( favor.free.includes(licenceOf(product.av)) ) out.fee = 0;
  return out;
}

/** Whether something is for sale: on the shelves, switched on, and with a price. */
const ISSUED = new Set(["weapons", "armor", "equipment", "upgrades", "vehicles", "droids"]);
export const forSale = (v, all) => v.issue ? [...all.values()].filter(p => ISSUED.has(p.from) && (p.price > 0) && v.issue.allows.includes(licenceOf(p.av)) && (v.issue.left.ships !== undefined || !STARSHIPS.includes(p.shelf)) && (p.used || !all.has(`${p.key}#used`))) : v.stock.filter(s => s.on).map(s => productOf(all, v, s.k)).filter(p => p && ((v.stock.find(s => s.k === p.key).price ?? p.price) > 0));

/** A part of a droid or a ship is carried home as a thing in a bag; dropped on a droid or a ship it becomes what it is. */
export const sizeName = size => game.i18n.localize((SAGA.sizes[size] ?? SAGA.sizes[String(size).replace(/(Frigate|Cruiser|Station)$/, "")])?.label ?? "") + (/(Frigate|Cruiser|Station)$/.exec(size ?? "") ? ` (${/(Frigate|Cruiser|Station)$/.exec(size)[1].toLowerCase()})` : "");
const loosePart = (product, source, size) => ({ name: product.sizes ? T("partFor", { name: source.name, size: sizeName(size || product.size) }) : source.name, type: "equipment", img: source.img, system: { category: "Parts", cost: Math.round(product.price * (product.sizes?.[size || product.size] ?? 1)), weight: Number(source.system.weight) || 0, description: source.system.description ?? "" }, flags: { [ID]: { part: source.uuid } } });

/**
 * Take things there are only so many of off the shelf, by the GM's client: all of them, or none if another was quicker.
 * @param {{k: string, n: number}[]} takes
 * @returns {Promise<boolean>}
 */
async function takeOnly(v, takes, actor) {
  const token = foundry.utils.randomID();
  await relay("shopTake", { vendor: v.id, takes, token, name: actor.name });
  // (Done by the time the GM's client answers. What is on this one may follow a moment later.)
  for ( let i = 0; i < 10; i++ ) {
    if ( vendor(v.id)?.own?.find(o => o.key === takes[0].k)?.took?.includes(token) ) return true;
    await new Promise(r => setTimeout(r, 100));
  }
  ui.notifications.warn(T("soldAlready"));
  return false;
}

/** The things in a cart, ready to be made: items, items kept whole, and droids and ships. Null: something of it is gone. */
export async function goodsOf(lines) {
  const items = [], crafts = [], whole = [];
  for ( const l of lines ) {
    if ( l.product.service ) continue;
    // Bought with its licence, or without one on the black market: the thing says so. (A licence somebody else had for it is theirs.)
    const permit = d => {
      if ( d.flags?.[ID] ) { delete d.flags[ID].holder; delete d.flags[ID].licenceDue; }
      if ( OBJECTS.includes(d.type) && (d.type !== "upgrade") && licenceOf([...(d.system.availability ?? [])]) ) d.system.licence = l.licence ?? "";
      return d;
    };
    // One kept whole is handed over as it stands, upgrades and all.
    if ( l.product.data ) {
      // (So many of a thing that stacks are one stack.)
      const [d] = l.product.data;
      if ( (l.product.data.length === 1) && ("quantity" in d.system) && ((d.type === "equipment") || d.system.stackable) ) { const o = permit(foundry.utils.deepClone(d)); delete o._id; o.system.quantity = l.n; items.push(o); continue; }
      for ( let i = 0; i < l.n; i++ ) {
        const ids = new Map(l.product.data.map(d => [d._id, foundry.utils.randomID()]));
        whole.push(...l.product.data.map(d => { const o = foundry.utils.deepClone(d); o._id = ids.get(d._id); if ( o.system.fittedTo ) o.system.fittedTo = ids.get(o.system.fittedTo) ?? ""; return permit(o); }));
      }
      continue;
    }
    // The GM's own product, with nothing behind it but its name and description: a piece of gear.
    if ( !l.product.uuid ) { items.push(permit({ name: l.product.name, type: "equipment", img: l.product.img, system: { category: l.product.shelf, cost: l.product.price, availability: l.product.av ?? [], quantity: l.n, description: l.product.text ? `<p>${escape(l.product.text)}</p>` : "" } })); continue; }
    const source = await fromUuid(l.product.uuid);
    if ( !source ) { ui.notifications.warn(T("gone", { name: l.product.name })); return null; }
    if ( source.documentName === "Actor" ) { for ( let i = 0; i < l.n; i++ ) { const data = source.toObject(); if ( l.product.used ) data.system.used = true; crafts.push(data); } continue; }
    let data = ["droidSystem", "vehicleSystem"].includes(source.type) ? loosePart(l.product, source, l.size) : source.toObject();
    delete data._id; delete data.folder; delete data.ownership;
    permit(data);
    if ( data.type === "upgrade" ) data.system = { ...data.system, fittedTo: "" };
    if ( ("quantity" in (data.system ?? {})) && ((data.type === "equipment") || data.system.stackable) ) { data.system.quantity = Math.max(1, data.system.quantity ?? 1) * l.n; items.push(data); }
    else for ( let i = 0; i < l.n; i++ ) items.push(foundry.utils.deepClone(data));
  }
  return { items, crafts, whole };
}

/**
 * Pay for a cart and hand the things over.
 * @param {{product: object, n: number, size: string}[]} cart
 */
export async function checkout(actor, v, cart) {
  if ( !mayDeal(v) ) { ui.notifications.warn(T("closed")); return false; }
  if ( v.issue ) return relay("missionIssue", { depot: v.id, actor: actor.uuid, cart: cart.map(c => ({ k: c.product.key, n: c.n, size: c.size })) });
  const lines = cart.map(c => ({ ...c, ...costTo(actor, v, c.product, c.size) })), waived = waiveFees(actor, lines), total = lines.reduce((sum, l) => sum + ((l.price + l.fee) * l.n), 0);
  const have = actor.system.credits ?? 0;
  if ( total > have ) { ui.notifications.warn(T("tooDear", { total: cr(total), have: cr(have) })); return false; }
  // A droid or a ship is a sheet of its own, which a player may need the GM's client for.
  if ( lines.some(l => l.product.actor) && !game.user.can("ACTOR_CREATE") && !game.users.activeGM ) { ui.notifications.warn(T("needsGM")); return false; }
  const goods = await goodsOf(lines.map(l => ({ ...l, licence: { fee: "held", black: "none" }[v.law] ?? "" })));
  if ( !goods ) return false;
  const { items, crafts, whole } = goods;
  const only = lines.filter(l => l.product.one).map(l => ({ k: l.product.key, n: l.n }));
  if ( only.length && !(await takeOnly(v, only, actor)) ) return false;
  const say = l => `${(l.n > 1) ? (l.product.plural ? `${l.n} ${l.product.plural}` : `${l.n} × ${l.product.name}`) : l.product.name}${l.product.sizes ? ` (${sizeName(l.size || l.product.size)})` : ""}`;
  const slip = lines.flatMap(l => [{ text: say(l), amount: l.price * l.n }, ...(l.fee ? [{ text: T("feeFor", { name: l.product.name }), amount: l.fee * l.n }] : [])]);
  if ( waived ) await actor.setFlag(ID, "feeFreeUsed", (actor.getFlag(ID, "feeFreeUsed") ?? 0) + waived);
  await actor.update({ "system.credits": have - total }, { sagaWhy: T("boughtAt", { name: v.name }), sagaPartyName: v.keeper || v.name, sagaLines: slip });
  if ( items.length ) await actor.createEmbeddedDocuments("Item", items);
  if ( whole.length ) await actor.createEmbeddedDocuments("Item", whole, { keepId: true, sagaNoStack: true });
  if ( crafts.length ) { const { makeActor } = await import("./workstation.mjs"); for ( const c of crafts ) await makeActor(c); }
  // The receipt is between the buyer and the GM.
  await foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), whisper: foundry.documents.ChatMessage.implementation.getWhisperRecipients("GM").map(u => u.id),
    content: `<div class="saga-receipt"><p class="head"><i class="fa-solid fa-receipt" inert></i> <strong>${escape(v.name)}</strong></p><ul>${slip.map(l => `<li><span>${escape(l.text)}</span><span>${escape(cr(l.amount))}</span></li>`).join("")}</ul><p class="foot">${escape(T("paidLeft", { total: cr(total), left: cr(have - total) }))}</p></div>` });
  return true;
}

/** A loose part dropped on a droid or a ship: the real system, in place of the thing in the bag. Null: it is no such part. */
export async function partOf(item, type) {
  const uuid = item?.flags?.[ID]?.part, source = uuid ? await fromUuid(uuid) : null;
  return (source?.type === type) ? source : null;
}
/** Once it is fitted, the bag is one lighter. */
export async function usePart(item) {
  if ( !item?.isOwner || !item.parent ) return;
  const n = item.system.quantity ?? 1;
  return (n > 1) ? item.update({ "system.quantity": n - 1 }) : item.delete();
}

/* -------------------------------------------- */

/** Called once, at init. */
export function registerShop() {
  // A vendor buys a thing from a character: it stands on the vendor's shelf, as many as were sold, at its price.
  onRelay("shopBuy", ({ vendor: id, name, img, price, data, av, n = 1 }) => changeVendor(id, v => {
    const there = (v.own ?? []).find(o => o.one && (o.price === price) && alike(o.data, data) && v.stock.some(s => (s.k === o.key) && s.on));
    if ( there ) { there.left = leftOf(there) + n; return; }
    const key = `own:${foundry.utils.randomID(8)}`;
    (v.own ??= []).push({ key, name, img, price, one: true, left: n, data, what: "", shelf: T("ownShelf"), text: "", av: [...(av ?? [])].filter(a => SAGA.availabilities.includes(a)), actor: false });
    v.stock.push({ k: key, on: true });
  }));
  onRelay("shopTake", ({ vendor: id, takes, token, name }) => changeVendor(id, v => {
    const at = takes.map(t => ({ n: t.n, s: v.stock.find(x => x.k === t.k), o: (v.own ?? []).find(x => x.key === t.k) }));
    if ( !at.every(x => x.s?.on && x.o && (x.n >= 1) && (leftOf(x.o) >= x.n)) ) return;
    // (The last few who took some: each looks for its own token.)
    for ( const { n, s, o } of at ) { o.left = leftOf(o) - n; o.took = [...(o.took ?? []), token].slice(-8); if ( !o.left ) { s.on = false; o.sold = { name }; } }
  }));
  for ( const key of ["vendors", "vendorPacks"] ) game.settings.register(ID, key, { scope: "world", config: false, type: Object, default: { list: [] }, onChange: () => Hooks.callAll("saga.shopChanged") });
  game.settings.register(ID, "vendorsLocked", { scope: "world", config: false, type: Boolean, default: false, onChange: () => { Hooks.callAll("saga.shopChanged"); ui.controls?.render({ reset: true }); for ( const a of game.actors ) if ( a.sheet?.rendered ) a.sheet.render(); } });
  addTool("sagaShop", { group: "downtime", title: "SAGA.Shop.title", icon: "saga-art saga-art-shop", when: () => game.user.isGM || !locked(), open: async () => { const W = await import("./shop-window.mjs"); return game.user.isGM ? W.openWorkbench() : W.openMarket(); } });
  // The GM calls everyone to the shops, or to one of them.
  Hooks.once("ready", () => game.socket?.on(`system.${ID}`, async ({ shop } = {}) => { if ( shop && !game.user.isGM && !locked() ) (await import("./shop-window.mjs")).openMarket({ vendor: shop.vendor ?? "" }); }));
}
export const callPlayers = (id = "") => game.socket.emit(`system.${ID}`, { shop: { vendor: id } });
