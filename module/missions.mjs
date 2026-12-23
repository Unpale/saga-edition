/**
 * Missions for an organization: who goes and who leads, the special orders the leader may give, and the gear that is issued for it.
 *
 *     It is kept on the organization (org.mission) and changed by the GM's client only. A player who leads gives an order by pressing it
 *     (relay "missionOrder"): it is used up, and the GM has a card to carry it out with or to turn it down, which gives it back.
 *     Issued gear is taken from the shops' own window (a vendor with `issue`, see shop.mjs) against what the mission may draw. It carries the
 *     flag "issued", so that ending the mission can take back what is left of it and say what is missing.
 *     The same window serves a rank's right to order gear for a Force Point: that is theirs to keep.
 */
import { ORDERS, TIERS, RATION, STARSHIPS, ISSUE, KITS, CRITERIA, GAINS } from "./organization-data.mjs";
import { T, esc, signed, organization, organizations, change, factsOf, actorOf, standing, ordersLeft, poolOf, levelInNotes, gainsAt, putDown, membership } from "./organizations.mjs";
import { relay, onRelay } from "./relay.mjs";
import { products, costTo, goodsOf, setDepot, cr } from "./shop.mjs";
import { challengeLevel } from "./npc.mjs";
import { addCountdown, endCountdown } from "./clock.mjs";

const ID = "saga-edition", LICENCES = ["", "licensed", "restricted", "military", "illegal"];
const Chat = () => foundry.documents.ChatMessage.implementation, gms = () => game.users.filter(u => u.isGM).map(u => u.id);
const dice = async formula => (await new foundry.dice.Roll(formula).evaluate()).total;

/** Something said in chat. gm: only to the GM. buttons: [{ act, label }], for the GM alone; data: what they need to know. */
const card = (title, text = "", { gm = false, buttons = [], data = {}, by = "" } = {}) => Chat().create({ speaker: { alias: by || game.user.name }, whisper: gm ? gms() : [], flags: { [ID]: { orgCard: { ...data, buttons } } },
  content: `<div class="saga-effect-card"><p><strong>${esc(title)}</strong></p>${text ? `<p>${esc(text)}</p>` : ""}</div>` });

/* -------------------------------------------- */
/*  A mission as it stands                      */
/* -------------------------------------------- */

/** What a mission comes to: its heroes, who leads, the orders left, and what may still be drawn. */
export function missionView(org) {
  const m = org.mission;
  if ( !m ) return null;
  const heroes = m.heroes.map(uuid => { const actor = actorOf(uuid), member = org.members.find(x => x.uuid === uuid), s = member ? standing(org, member) : null; return { uuid, actor, s, level: factsOf(actor).level, bonus: s?.rank?.bonus ?? 0 }; }).filter(h => h.actor);
  const lead = heroes.find(h => h.uuid === m.lead) ?? null, pool = poolOf(heroes, m.ships);
  return { heroes, lead, orders: ordersLeft(lead?.s?.rank, m.used, ORDERS), pool, left: { gear: pool.gear - m.spent, ...(m.ships ? { ships: pool.ships - m.spentShips } : {}) } };
}
export async function startMission(id, uuids) {
  return change(id, org => {
    const scores = uuids.map(uuid => { const m = org.members.find(x => x.uuid === uuid); return { uuid, n: m ? standing(org, m).total : -Infinity }; }).sort((a, b) => b.n - a.n);
    org.mission = { id: foundry.utils.randomID(8), name: "", lead: scores[0]?.uuid ?? "", heroes: uuids, used: {}, ships: false, most: "restricted", free: false, open: false, spent: 0, spentShips: 0, issued: [] };
  });
}

/* -------------------------------------------- */
/*  Special orders                              */
/* -------------------------------------------- */

/** What an order does, in a line, for this leader. */
export function orderText(key, level) {
  const o = ORDERS[key], n = troopsOf(o, level);
  return T(`order.${key}.text`, { bonus: signed(o.attack ?? o.bonus ?? 0), damage: String(o.damage ?? "").replace(" * ", "×"), n, cl: o.cl ?? level });
}
const troopsOf = (o, level) => Math.max(1, Math.floor(level * (o.each ?? 0)) + (o.plus ?? 0));

/** The leader (or the GM) gives an order. */
export async function giveOrder(org, key) {
  const o = ORDERS[key];
  let crate = 0;
  if ( o.crates?.length > 1 ) {
    crate = await foundry.applications.api.DialogV2.wait({ window: { title: T(`order.${key}.name`) }, classes: ["saga", "saga-roll-window"], rejectClose: false, content: "", buttons: o.crates.map((c, i) => ({ action: String(i), label: crateText(c), default: !i })) });
    if ( crate === null ) return;
  }
  return relay("missionOrder", { org: org.id, key, crate: Number(crate) });
}
const crateText = c => [...c.items.map(([name, n]) => `${n} × ${name}`), ...(c.rations ? [T(c.rations === 1 ? "rationsOne" : "rations", { n: c.rations })] : []), ...(c.droid ? [c.droid] : [])].join(", ");

async function onOrder({ org: id, key, crate }, user) {
  const org = organization(id), o = ORDERS[key], v = org && missionView(org);
  if ( !v?.lead || !o || (!user.isGM && !v.lead.actor.testUserPermission(user, "OWNER")) ) return false;
  let ok = false;
  await change(id, x => { if ( !x.mission || (missionView(x).orders[o.tier].left < 1) ) return false; x.mission.used[key] = (x.mission.used[key] ?? 0) + 1; ok = true; });
  if ( !ok ) return false;
  const name = T(`order.${key}.name`), data = { org: id, key, crate, lead: v.lead.uuid, level: v.lead.level };
  await card(T("calls", { name: v.lead.actor.name, what: name }), "", { by: v.lead.actor.name });
  if ( user.isGM ) return carryOut(data);
  await card(name, orderText(key, v.lead.level) + (o.crates ? ` ${crateText(o.crates[crate])}` : ""), { gm: true, by: org.name, data, buttons: [{ act: "carry", label: T("carryOut") }, { act: "refuse", label: T("turnDown") }] });
}
const takeBack = ({ org, key }) => change(org, x => { if ( !x.mission?.used[key] ) return false; x.mission.used[key]--; });

/** Choose an actor out of the compendiums: a vehicle of one of these kinds, or an NPC of one Challenge Level. */
async function chooseActor({ kinds = null, most = 0, cl = null, title }) {
  const { pickFrom } = await import("./picker.mjs"), pack = game.packs.get(`${ID}.${kinds ? "vehicles" : "npcs"}`);
  const list = [...await pack.getIndex({ fields: ["img", "system.kind", "system.cl", "system.clManual", "system.notes"] })].map(e => ({ e, cl: kinds ? (e.system?.cl ?? 0) : (e.system?.clManual ?? levelInNotes(e.system?.notes, challengeLevel)) }))
    .filter(x => kinds ? (kinds.includes(x.e.system?.kind) && (x.cl <= most)) : (x.cl === cl));
  const got = await pickFrom(list.map(x => ({ id: x.e.uuid ?? `Compendium.${pack.collection}.${x.e._id}`, name: x.e.name, img: x.e.img, words: T("cl", { n: x.cl }) })), { title });
  return got ? fromUuid(got.id) : null;
}
async function bring(source, ownership = null) {
  const data = source.toObject();
  delete data._id; delete data.folder;
  return foundry.documents.Actor.implementation.create({ ...data, ...(ownership ? { ownership } : {}) });
}

/** The GM lets an order happen. False: called off, and it is given back. */
async function carryOut(d) {
  const o = ORDERS[d.key], org = organization(d.org), lead = await fromUuid(d.lead), name = T(`order.${d.key}.name`), by = org?.name ?? "";
  if ( o.does === "strike" ) return barrage({ ...d, until: 0 });
  if ( o.does === "intel" ) {
    const roll = await new foundry.dice.Roll(`1d20 + ${o.bonus}`).evaluate();
    return roll.toMessage({ speaker: { alias: by }, flavor: T("intelFlavor") });
  }
  if ( o.does === "override" ) {
    const roll = await new foundry.dice.Roll(`1d20 + ${o.bonus}`).evaluate();
    return roll.toMessage({ speaker: { alias: by }, flavor: `${game.i18n.localize("SAGA.Skill.useComputer")}: ${name}` });
  }
  if ( o.does === "drop" ) {
    const all = [...(await products()).values()], c = o.crates[d.crate] ?? o.crates[0], heads = org?.mission?.heroes.length || 1;
    const find = (what, from) => all.find(p => (p.name === what) && (p.from === from)), lines = [...c.items, ...(c.rations ? [[RATION, c.rations * heads]] : [])].map(([what, n]) => ({ product: find(what, "equipment"), n, size: "" })).filter(l => l.product);
    const goods = await goodsOf(lines);
    if ( goods?.items.length ) await lead.createEmbeddedDocuments("Item", goods.items);
    if ( c.droid ) { const p = find(c.droid, "droids"); if ( p ) await bring(await fromUuid(p.uuid), lead.ownership); }
    return card(T("dropped", { name: lead.name }), crateText(c), { by });
  }
  const source = await chooseActor({ kinds: o.kinds, most: d.level, cl: o.cl, title: name });
  if ( !source ) { await takeBack(d); return ui.notifications.info(T("calledOff", { what: name })); }
  const n = (o.does === "troops") ? troopsOf(o, d.level) : 1, actor = await bring(source, (o.does === "ride") ? lead.ownership : null), minutes = await dice("2d10");
  await addCountdown({ label: `${actor.name}${n > 1 ? ` × ${n}` : ""}`, seconds: minutes * 60 });
  await card(T("onTheWay", { what: `${n > 1 ? `${n} × ` : ""}${actor.name}`, n: minutes }), "", { by });
  return card(actor.name, "", { gm: true, by, data: { place: actor.uuid, n }, buttons: [{ act: "place", label: T("placeThem") }] });
}

/** One salvo: placed on the map by the GM, and the next one promised in a round or two. */
async function barrage(d) {
  const o = ORDERS[d.key], name = T(`order.${d.key}.name`), { hazardAttack } = await import("./hazards.mjs");
  const hit = await hazardAttack({ name, img: "icons/svg/explosion.svg", system: { attack: o.attack, defense: "reflex", damage: o.damage, area: "burst", areaRadius: o.radius, halfOnMiss: true, damageType: "", kinds: [], skills: [], keywords: [] } });
  // Nowhere to fall: the first one is given back, a later one still waits.
  if ( !hit ) { if ( !d.until ) { await takeBack(d); ui.notifications.info(T("calledOff", { what: name })); } return false; }
  const now = game.time.worldTime, until = d.until || (o.rounds ? now + (o.rounds * 6) : -1), next = await dice("1d2");
  if ( (until > 0) && (now + (next * 6) > until) ) return card(T("lastShell", { what: name }), "", { gm: true });
  const count = foundry.utils.randomID();
  await addCountdown({ id: count, label: T("nextShell", { what: name }), seconds: next * 6, shown: false, quiet: true });
  return card(T(next === 1 ? "nextInOne" : "nextIn", { what: name, n: next }), "", { gm: true, data: { ...d, until, count }, buttons: [{ act: "again", label: T("fireAgain") }, { act: "cease", label: T("ceaseFire") }] });
}

/** Tokens of somebody, around a square the GM picks. */
async function place(uuid, n) {
  const actor = await fromUuid(uuid), scene = canvas?.scene;
  if ( !actor || !scene ) return false;
  const { placeArea } = await import("./placement.mjs"), { besideOf } = await import("./followers.mjs"), g = scene.grid.size, wide = actor.prototypeToken.width || 1;
  const at = await placeArea({ kind: "square", radius: wide / 2, hint: T("placeHint", { name: actor.name }) });
  if ( !at ) return false;
  const first = { x: at.centre.x - (wide * g / 2), y: at.centre.y - (wide * g / 2) }, taken = scene.tokens.map(t => ({ x: t.x, y: t.y, w: t.width * g, h: t.height * g })), made = [];
  for ( let i = 0; i < n; i++ ) {
    const spot = i ? besideOf(first, taken, g, wide) : first;
    if ( !spot ) break;
    taken.push({ ...spot, w: wide * g, h: wide * g });
    made.push((await actor.getTokenDocument({ ...spot, ...(canvas.level?.id ? { level: canvas.level.id } : {}) }, { parent: scene })).toObject());
  }
  await scene.createEmbeddedDocuments("Token", made);
  return true;
}

/* -------------------------------------------- */
/*  Issued gear                                 */
/* -------------------------------------------- */

const blank = (id, name, img, text, issue) => ({ id, name, keeper: "", img, text, open: true, haggles: false, mood: "indifferent", vs: "dc", skill: 0, discount: 0, law: "none", stock: [], own: [], issue });
const upTo = most => LICENCES.slice(0, LICENCES.indexOf(most) + 1);
/** The store behind an id: "issue:m:<organization>", what a mission may draw; "issue:o:<organization>:<character>", what one member has ordered. */
function depot(id) {
  const [, kind, orgId, who] = id.split(":"), org = organization(orgId);
  if ( kind === "m" ) {
    const v = org && missionView(org);
    return v ? blank(id, org.name, org.img, T("issueText"), { of: orgId, left: v.left, allows: upTo(org.mission.most), free: org.mission.free, for: org.mission.heroes }) : null;
  }
  const m = org?.members.find(x => x.uuid === `Actor.${who}`);
  return m?.order ? blank(id, org.name, org.img, T("orderText"), { of: orgId, left: { gear: m.order.worth }, allows: m.order.allows, free: false, for: [m.uuid] }) : null;
}
/** Whether this user may take gear for the mission: the GM, and once the GM has opened the stores its heroes' players. */
export const mayDraw = org => !!org.mission && (game.user.isGM || (org.mission.open && org.mission.heroes.some(u => actorOf(u)?.isOwner)));
export async function openStores(id, actor = null) { const { openMarket } = await import("./shop-window.mjs"); return openMarket({ vendor: id, actor }); }

async function onIssue({ depot: id, actor: uuid, cart }, user) {
  const [, kind, orgId] = id.split(":"), actor = await fromUuid(uuid), all = await products();
  if ( !actor || !actor.testUserPermission(user, "OWNER") ) return false;
  let done = false;
  await change(orgId, async org => {
    const v = depot(id), mission = org.mission;
    if ( !v?.issue.for.includes(uuid) || ((kind === "m") && !mission.open && !user.isGM) ) return false;
    const lines = cart.map(c => ({ product: all.get(c.k), n: Math.max(1, Math.floor(c.n)), size: c.size })).filter(l => l.product).map(l => ({ ...l, worth: costTo(actor, v, l.product, l.size).price }));
    const space = l => (v.issue.left.ships !== undefined) && STARSHIPS.includes(l.product.shelf), sum = list => list.reduce((s, l) => s + (l.worth * l.n), 0), gear = sum(lines.filter(l => !space(l))), ships = sum(lines.filter(space));
    if ( !lines.length || (gear > v.issue.left.gear) || (ships > (v.issue.left.ships ?? 0)) ) return false;
    const goods = await goodsOf(lines);
    if ( !goods ) return false;
    const mark = kind === "m" ? { issued: { org: orgId, mission: mission.id } } : {}, flagged = d => { d.flags = { ...(d.flags ?? {}), [ID]: { ...(d.flags?.[ID] ?? {}), ...mark } }; return d; };
    if ( goods.items.length ) await actor.createEmbeddedDocuments("Item", goods.items.map(flagged), { sagaNoStack: kind === "m" });
    for ( const c of goods.crafts ) { const d = flagged(c.toObject()); delete d._id; delete d.folder; await foundry.documents.Actor.implementation.create({ ...d, ownership: { ...actor.ownership } }); }
    if ( kind === "m" ) { mission.spent += gear; mission.spentShips += ships; for ( const l of lines ) mission.issued.push({ name: l.product.name.replace(/ \(used\)$/, ""), craft: !!l.product.actor, n: l.n, to: uuid }); }
    else org.members.find(m => m.uuid === uuid).order = null;
    await card(T(kind === "m" ? "issued" : "ordered", { name: actor.name }), lines.map(l => `${l.n} × ${l.product.name}`).join(", "), { by: org.name });
    done = true;
  });
  return done;
}

/** The ready-made kits nearest to what is left: two of the dearest it covers. */
export const kitsFor = left => { const most = Math.max(0, ...KITS.map(k => k[1]).filter(n => n <= left)); return KITS.map((k, i) => ({ i, name: T(`kit.${k[0]}`), worth: k[1], things: k[2] })).filter(k => k.worth === most); };
/** One of them, all for whoever leads. What it is made up to is what it draws. */
export async function issueKit(org, i) {
  const all = [...(await products()).values()], cart = [], gone = [];
  for ( const [name, n] of Object.entries(KITS[i][2]) ) {
    const those = all.filter(p => (p.name.replace(/ \(used\)$/, "") === name) && ["weapons", "armor", "equipment", "vehicles", "droids"].includes(p.from)), p = those.find(x => x.used) ?? those[0];
    if ( p ) cart.push({ k: p.key, n, size: "" }); else gone.push(name);
  }
  if ( gone.length ) console.warn(`${ID} | kit without`, gone);
  return relay("missionIssue", { depot: `issue:m:${org.id}`, actor: org.mission.lead || org.mission.heroes[0], cart });
}

/** What of the issued gear is where: { back: [{ doc, n }], missing: [{ name, n }] }. No more goes back than was issued: what else has come to lie in the same pile is their own. */
export function issuedNow(org) {
  const mission = org.mission, ours = d => d.flags?.[ID]?.issued?.mission === mission.id, docs = [], back = [], had = {};
  for ( const a of game.actors ) { if ( ours(a) ) docs.push(a); for ( const i of a.items ) if ( ours(i) ) docs.push(i); }
  for ( const l of mission.issued ) had[l.name] = (had[l.name] ?? 0) + l.n;
  for ( const doc of docs ) {
    const n = ((doc.documentName === "Item") && ((doc.type === "equipment") || doc.system.stackable)) ? (doc.system.quantity ?? 1) : 1, take = (doc.name in had) ? Math.min(n, had[doc.name]) : n;
    if ( doc.name in had ) had[doc.name] -= take;
    back.push({ doc, n: take, all: take >= n });
  }
  return { back, missing: Object.entries(had).filter(([, n]) => n > 0).map(([name, n]) => ({ name, n })) };
}

/** The mission is over: how it went goes on everybody's record, and what was issued goes back. */
export async function endMission(id) {
  const org = organization(id), mission = org?.mission;
  if ( !mission ) return;
  const { back, missing } = issuedNow(org), has = key => org.criteria.find(c => c.key === key), won = has("mission"), lost = has("failed") ?? has("missionLost"), gear = has("gearLost"), radio = (v, label, on) => `<label class="saga-chip"><input type="radio" name="how" value="${v}"${on ? " checked" : ""}><span>${esc(label)}</span></label>`;
  const got = await foundry.applications.api.DialogV2.prompt({ window: { title: T("endMission"), icon: "fa-solid fa-flag-checkered" }, classes: ["saga", "saga-attack", "saga-roll-window"], position: { width: 460 }, rejectClose: false, ok: { label: T("endMission"), callback: (e, b) => new foundry.applications.ux.FormDataExtended(b.form).object },
    content: `<div class="saga-roll-dialog">${(won || lost) ? `<div class="chips set">${won ? radio(won.id, criterionLabel(won), true) : ""}${lost ? radio(lost.id, criterionLabel(lost)) : ""}${radio("", T("noDeed"), !won)}</div>` : ""}
      ${back.some(b => b.n) ? `<p>${esc(T("goesBack", { list: tally(back.filter(b => b.n)) }))}</p>` : ""}${missing.length ? `<p>${esc(T("isMissing", { list: missing.map(m => `${m.n} × ${m.name}`).join(", ") }))}</p>` : ""}
      ${(missing.length && gear) ? `<div class="chips"><label class="saga-chip"><input type="checkbox" name="gear"><span>${esc(criterionLabel(gear))}</span></label></div>` : ""}</div>` });
  if ( !got ) return;
  const those = mission.heroes.filter(u => org.members.some(m => m.uuid === u));
  if ( got.how ) await putDown(id, got.how, those);
  if ( got.gear && gear ) await putDown(id, gear.id, those);
  const crafts = back.map(b => b.doc).filter(d => d.documentName === "Actor"), items = back.filter(b => (b.doc.documentName === "Item") && !crafts.includes(b.doc.parent));
  for ( const actor of new Set(items.map(b => b.doc.parent)) ) {
    const its = items.filter(b => b.doc.parent === actor), rest = its.filter(b => !b.all), gone = its.filter(b => b.all);
    if ( rest.length ) await actor.updateEmbeddedDocuments("Item", rest.map(b => ({ _id: b.doc.id, "system.quantity": b.doc.system.quantity - b.n, [`flags.${ID}.issued`]: null })));
    if ( gone.length ) await actor.deleteEmbeddedDocuments("Item", gone.map(b => b.doc.id));
  }
  for ( const a of crafts ) { for ( const t of a.getActiveTokens?.(false, true) ?? [] ) await t.delete(); await a.delete(); }
  await change(id, x => { x.mission = null; });
  return true;
}
const criterionLabel = c => T(`short.${c.key}`);
const tally = back => { const n = {}; for ( const b of back ) n[b.doc.name] = (n[b.doc.name] ?? 0) + b.n; return Object.entries(n).map(([name, k]) => `${k} × ${name}`).join(", "); };

/* -------------------------------------------- */
/*  What a rank lets its holder ask for         */
/* -------------------------------------------- */

/** A member asks for something their rank brings. */
export async function askFor(actor, key) {
  const at = membership(actor), g = GAINS[key];
  if ( !at || !gainsAt(at.org, at.s.rank).includes(key) ) return;
  if ( g.do === "order" ) {
    const { spendForcePoint } = await import("./forcepoints.mjs");
    if ( at.m.order ) return openStores(`issue:o:${at.org.id}:${actor.id}`, actor);
    if ( !(await spendForcePoint(actor)) ) return;
    if ( await relay("orgAsk", { actor: actor.uuid, key }) ) setTimeout(() => openStores(`issue:o:${at.org.id}:${actor.id}`, actor), game.user.isGM ? 0 : 300);
    return;
  }
  if ( await relay("orgAsk", { actor: actor.uuid, key }) && !game.user.isGM ) ui.notifications.info(T("asked"));
}
async function onAsk({ actor: uuid, key }, user) {
  const actor = await fromUuid(uuid), at = membership(actor), g = GAINS[key];
  if ( !at || !actor.testUserPermission(user, "OWNER") || !gainsAt(at.org, at.s.rank).includes(key) ) return false;
  if ( g.do === "order" ) return change(at.org.id, org => { org.members.find(m => m.uuid === uuid).order = { worth: g.worth, allows: g.allows }; });
  await card(T("asks", { name: actor.name, what: T(`gain.${key}.name`) }), T(`gain.${key}.text`, { score: at.s.total, name: at.org.name }), { gm: true, by: at.org.name, data: { asker: actor.name, gain: key, name: at.org.name }, buttons: [{ act: "grant", label: T("grant") }, { act: "deny", label: T("turnDown") }] });
  return true;
}

/** What the GM presses on a card. */
const PRESSED = {
  carry: d => carryOut(d), again: async d => { const done = await barrage(d); if ( done !== false ) await endCountdown(d.count); return done; }, cease: d => endCountdown(d.count), place: d => place(d.place, d.n),
  refuse: async d => { await takeBack(d); return card(T("refused", { what: T(`order.${d.key}.name`) }), "", { by: organization(d.org)?.name }); },
  grant: d => card(T("granted", { name: d.asker, what: T(`gain.${d.gain}.name`) }), "", { by: d.name }), deny: d => card(T("refused", { what: T(`gain.${d.gain}.name`) }), "", { by: d.name })
};

export function registerMissions() {
  setDepot(depot);
  onRelay("missionOrder", onOrder);
  onRelay("missionIssue", onIssue);
  onRelay("orgAsk", onAsk);
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const d = message.flags?.[ID]?.orgCard;
    if ( !d?.buttons?.length || !game.user.isGM || d.done || html.querySelector("[data-saga-org]") ) return;
    const box = html.querySelector(".saga-effect-card");
    for ( const b of d.buttons ) {
      const el = document.createElement("button");
      el.type = "button"; el.dataset.sagaOrg = b.act; el.textContent = b.label;
      el.addEventListener("click", async () => {
        box.querySelectorAll("[data-saga-org]").forEach(x => { x.disabled = true; });
        // (Placing that was called off, or a salvo with nowhere to fall, can be tried again.)
        const done = await PRESSED[b.act](d);
        if ( (done === false) && ["place", "again"].includes(b.act) ) return box.querySelectorAll("[data-saga-org]").forEach(x => { x.disabled = false; });
        await message.update({ [`flags.${ID}.orgCard.done`]: true });
      });
      box.append(el);
    }
  });
}
export { TIERS, ORDERS, ISSUE, CRITERIA, organizations };
