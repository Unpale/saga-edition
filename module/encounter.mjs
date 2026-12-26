/**
 * The GM's encounter builder. Enemies and hazards are dropped in; beside them stand the book's own measure and what the fight is likely to
 * cost the party (forecast.mjs). Here the fighters are read from their sheets, and what heroes really do is learned from the fights played.
 *
 *     Setting "encounters": { list: [{ id, name, foes: [{ uuid, name, img, n, cover }], hazards: [{ uuid, name, img, reach }] }], now, out: [ids], more: [uuids], ships, tired }
 *     Setting "encounterLog": { foot, ships }: what the fights played say of the party (learn() in forecast.mjs). It does not matter who did the damage:
 *     it is counted where it lands, on the enemies' hit points, by the round. So talents, powers and teamwork are all in it.
 *     Actor flag "record": { fights, turns, attacks, bonus, edge, hits, damage, expected }, older fights fading: a hero's own averages, to be read
 *     Combat flag "start": { at, hp: { uuid (its dots as _): [hp, condition, winds] } }, of everyone in it
 */
import { addTool } from "./toolbar.mjs";
import { SAGA } from "./config.mjs";
import { masterOf, apprenticesOf } from "./leading.mjs";
import * as F from "./forecast.mjs";
import { weaponNumbers } from "./rolls.mjs";
import { vehicleView, weaponView, systemsOf, occupantOf, isVehicle, aboard, groupDamage } from "./vehicle.mjs";
import { armed } from "./refit.mjs";
import { secondWindHealing } from "./damage.mjs";
import { clOf } from "./templates.mjs";

const ID = "saga-edition";
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
/** What an entry of the plan counts as: an enemy in cover, or a hazard that reaches more or fewer of them, is worth more or less. */
const worthOf = e => e.reach ? Math.max(0, e.cl + R().reach[e.reach].cl) : e.cl + (e.cover ? R().cover.cl : 0);
const E = (key, data) => data ? game.i18n.format(`SAGA.Encounter.${key}`, data) : game.i18n.localize(`SAGA.Encounter.${key}`);
const chip = (on, attrs, label, more = "") => `<button type="button" class="saga-chip${more}${on ? " on" : ""}" ${attrs}><span>${label}</span></button>`;
const signed = n => (n < 0) ? `−${Math.abs(n)}` : `+${n}`;
const number = n => Math.round(n).toLocaleString(game.i18n.lang);
const R = () => SAGA.encounter;

/* -------------------------------------------- */
/*  Reading who fights                          */
/* -------------------------------------------- */

/** A character or creature as a fighter. hero: it can be killed and has a record; rested: as after a night's sleep. */
export function personOf(actor, { hero = false, rested = true, cover = false } = {}) {
  const s = actor.system, off = s.conditionPenalty ?? 0, attacks = [];
  const multi = (s.modifiers?.reminders ?? []).filter(r => (r.type === "multiattack") && (r.when ?? []).includes("fullAttack"));
  for ( const w of actor.itemTypes.weapon ?? [] ) {
    if ( w.system.carry === "dropped" ) continue;
    const q = w.system, n = weaponNumbers(actor, w), { dice, flat } = F.readDice(n.formula), area = !!q.area, count = q.stackable ? (q.quantity ?? 1) : null;
    if ( !dice.length || (count === 0) ) continue;
    // Attacks more in a full attack, each at a penalty of its own; what eases the penalty counts against it.
    const mine = area ? [] : multi.filter(r => [`attack.${n.kind}`, "attack.all"].includes(r.target) && (!r.group || (r.group.toLowerCase() === String(n.group).toLowerCase())));
    const worse = mine.filter(r => r.value < 0), ease = mine.filter(r => r.value > 0).reduce((t, r) => t + r.value, 0), pay = Math.min(0, worse.reduce((t, r) => t + r.value, 0) + ease), bonus = n.attack - off;
    const base = { item: w.id, name: w.name, against: "reflex", dice, flat: flat + n.damage, crit: n.critRange, pierces: n.ignoreDR, times: (q.ion || (q.stun === "only")) ? 0.5 : 1, ...(area ? { half: true, targets: 2 } : {}), ...(count !== null ? { uses: count } : {}) };
    attacks.push({ ...base, bonus });
    if ( worse.length ) attacks.push({ ...base, bonus: bonus + pay, extra: worse.map(() => bonus + pay), full: true });
  }
  // Powers that do damage: each once in a fight.
  const force = (s.skills?.useTheForce?.total ?? 0) - off;
  for ( const p of actor.itemTypes.forcePower ?? [] ) {
    const q = p.system, tiers = (q.tiers ?? []).filter(t => t.damage).map(t => ({ dc: t.dc, ...F.readDice(t.damage) }));
    if ( !q.versus || (!q.damage && !tiers.length) || (!rested && q.spent) ) continue;
    const steps = (q.effects ?? []).some(e => (e.applies === "target") && (e.steps < 0) && !e.cost) ? 1 : 0;
    attacks.push({ item: p.id, name: p.name, bonus: force, against: q.versus, ...F.readDice(q.damage), ...(tiers.length ? { tiers } : {}), half: !!q.halfOnMiss, steps, uses: 1, targets: q.area ? 2 : 1, crit: 21 });
  }
  if ( !attacks.length ) attacks.push({ name: "", bonus: (s.attack?.melee ?? 0) - off, against: "reflex", dice: [[1, 4]], flat: s.damage?.melee ?? 0, crit: 20, bare: true });
  const d = Object.fromEntries(["reflex", "fortitude", "will"].map(k => [k, (s.defenses?.[k]?.total ?? 10) - off]));
  if ( cover ) d.reflex += R().cover.reflex;
  const max = s.hp?.max ?? 1, wind = s.secondWind;
  return { id: actor.uuid, name: actor.name, hp: rested ? max : Math.max(0, s.hp.value), max, condition: rested ? 0 : (s.condition ?? 0), defenses: d, threshold: s.threshold?.total ?? 10, dr: s.dr ?? 0, shield: s.shield?.rating ?? 0,
    initiative: s.skills?.initiative?.total ?? 0, machine: !!s.hasDroidSystems, life: hero, fate: hero ? (s.forcePoints?.value ?? 0) : 0,
    wind: (wind?.max > 0) ? { left: Math.max(0, wind.max - (rested ? 0 : wind.used)), heal: secondWindHealing({ hpMax: max, conScore: s.noConstitution ? 0 : (s.abilities?.con?.value ?? 0) }) } : null,
    guns: [attacks] };
}

/** A craft as a fighter: one attack a round from each gun with somebody at it. On the heroes' side only heroes fire. */
export function craftOf(vehicle, { hero = false, rested = true, cover = false } = {}) {
  const s = vehicle.system, view = vehicleView(vehicle), off = F.PENALTY[Math.min(4, s.condition ?? 0)] ?? 0, seats = new Map(); let empty = 0;
  for ( const w of systemsOf(vehicle).filter(i => (i.system.category === "weapon") && !i.system.tractor) ) {
    const q = armed(w), x = weaponView(vehicle, w, view), { dice, flat } = F.readDice(groupDamage(vehicle, w));
    if ( !dice.length ) continue;
    if ( hero && !(x.station && occupantOf(vehicle, x.station.id)) ) { empty += Math.max(1, q.quantity ?? 1); continue; }
    const key = x.station?.id ?? "pilot", a = { item: w.id, name: w.name, bonus: x.attack.total - off, against: "reflex", dice, flat: flat + x.bonus, times: (q.multiplier || 1) * (q.ion ? 0.5 : 1), crit: 20, half: !!q.area, ...(q.ammoCapacity > 0 ? { uses: Math.floor((rested ? q.ammoCapacity : q.ammoLeft) / q.shotsEach) } : {}) };
    if ( !seats.has(key) ) seats.set(key, []);
    // Several of the same gun each fire once a round, where there is a crew for them; one hero fires one.
    seats.get(key).push([a, hero ? 1 : Math.max(1, q.quantity ?? 1)]);
  }
  const guns = [];
  for ( const list of seats.values() ) for ( let i = 0; i < Math.max(...list.map(e => e[1])); i++ ) guns.push(list.filter(e => e[1] > i).map(e => e[0]));
  // Somebody at the shields brings them back.
  const engineer = s.stations.find(st => st.role === "engineer"), who = engineer ? occupantOf(vehicle, engineer.id) : null, mend = who ? (who.system.skills?.mechanics?.total ?? 0) : (!hero && engineer) ? (SAGA.crewQuality[s.quality]?.check ?? 0) : null;
  const d = { reflex: view.reflex - off + (cover ? R().cover.reflex : 0), fortitude: view.fortitude - off, will: 99 };
  return { id: vehicle.uuid, name: vehicle.name, craft: true, machine: true, hp: rested ? s.hp.max : Math.max(0, s.hp.value), max: s.hp.max, condition: rested ? 0 : (s.condition ?? 0), defenses: d, threshold: view.threshold, dr: view.dr,
    shield: rested ? (view.shieldInfo?.max ?? 0) : (view.shield?.rating ?? 0), initiative: view.pilot.initiative ?? 0, life: hero, fate: 0, wind: null, guns, empty, speed: view.speed, starship: view.starship,
    ...((mend !== null) ? { recharge: Math.min(0.95, Math.max(0, (1 + mend) / 20)) } : {}) };
}

/** A hazard: it strikes as often as its reach lets it, and cannot be fought. */
export function hazardOf(item, reach = "part") {
  const h = item.system, { dice, flat } = F.readDice(h.damage), sure = (h.attack === null) || !h.defense;
  return { id: item.uuid, name: item.name, thing: true, hp: 1, max: 1, condition: 0, defenses: { reflex: 10, fortitude: 10, will: 10 }, threshold: 99, dr: 0, shield: 0, initiative: 10, acts: R().reach[reach].acts,
    guns: [dice.length ? [{ name: item.name, bonus: sure ? 99 : h.attack, against: h.defense || "reflex", dice, flat, half: !!h.halfOnMiss, times: ["stun", "ion"].includes(h.damageType) ? 0.5 : 1, crit: 21 }] : []] };
}

const fighterOf = (actor, how) => isVehicle(actor) ? craftOf(actor, how) : personOf(actor, how);
/** A craft with a hero at any of its stations. */
const heroesIn = vehicle => [...new Set(vehicle.system.stations.map(st => occupantOf(vehicle, st.id)).filter(a => a?.type === "character"))];
const mostWorth = f => { const usual = { defenses: { reflex: 20, fortitude: 18, will: 16 }, dr: 0, shield: 0 }; return f.guns.flat().filter(a => !a.uses).sort((a, b) => F.worth(b, usual) - F.worth(a, usual))[0] ?? f.guns[0]?.[0] ?? null; };

/* -------------------------------------------- */
/*  What is kept                                */
/* -------------------------------------------- */

const blank = () => ({ list: [], now: "", out: [], more: [], ships: false, tired: false });
const kept = () => foundry.utils.mergeObject(blank(), foundry.utils.deepClone(game.settings.get(ID, "encounters") ?? {}));
const fresh = () => ({ id: foundry.utils.randomID(8), name: "", foes: [], hazards: [] });

/** Everyone who may be of the party: the players' characters, and whoever the GM added. */
const partyAll = st => [...new Set([...game.actors.filter(a => (a.type === "character") && a.hasPlayerOwner), ...st.more.map(u => fromUuidSync(u)).filter(a => a?.system)])];

/** Give each of them so much experience, and say so. */
export async function giveXp(actors, xp, from = E("title")) {
  // (An apprentice gains what its master gains, by itself: see apprentice.mjs.)
  actors = actors.filter(a => !masterOf(a));
  if ( !xp || !actors.length ) return;
  for ( const a of actors ) if ( a.system.xp !== undefined ) await a.update({ "system.xp": a.system.xp + xp });
  await foundry.documents.ChatMessage.implementation.create({ speaker: { alias: from }, content: `<p>${esc(E("gave", { xp: number(xp) }))}</p><p>${esc([...actors, ...actors.flatMap(a => apprenticesOf(a)).filter(a => !a.statuses.has("dead"))].map(a => a.name).join(", "))}</p>` });
}

/* -------------------------------------------- */
/*  The window                                  */
/* -------------------------------------------- */

class EncounterWindow extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = { id: "saga-encounter", classes: ["saga", "saga-attack", "saga-encounter"], tag: "div", window: { icon: "fa-solid fa-crosshairs", resizable: true, title: "SAGA.Encounter.title" }, position: { width: 920, height: 700 } };
  #docs = new Map(); #run = 0; #timer = null;

  async #doc(uuid) { if ( !this.#docs.has(uuid) ) this.#docs.set(uuid, await fromUuid(uuid).catch(() => null)); return this.#docs.get(uuid); }
  get #state() { const st = kept(); if ( !st.list.length ) st.list.push(fresh()); if ( !st.list.some(e => e.id === st.now) ) st.now = st.list[0].id; return st; }
  async #change(fn) { const st = this.#state, enc = st.list.find(e => e.id === st.now); await fn(enc, st); await game.settings.set(ID, "encounters", st); this.render(); }

  /** Everything of it as it stands: who is in, the rows, the book's measure. */
  async #gather() {
    const st = this.#state, enc = st.list.find(e => e.id === st.now), rested = !st.tired, all = partyAll(st), ships = all.filter(isVehicle), people = all.filter(a => !isVehicle(a)), heroes = people.filter(a => !st.out.includes(a.id));
    const foes = [], hazards = [];
    for ( const f of enc.foes ) { const actor = await this.#doc(f.uuid); foes.push({ ...f, actor, cl: actor ? clOf(actor) : 0 }); }
    for ( const h of enc.hazards ) { const item = await this.#doc(h.uuid); hazards.push({ ...h, item, cl: item?.system.cl ?? 0 }); }
    // Their ships: any with one of them at a station, and any the GM added.
    const craft = st.ships ? [...new Set([...heroes.map(a => aboard(a)?.vehicle).filter(Boolean), ...ships.filter(v => !st.out.includes(v.id))])] : [], crew = new Set(craft.flatMap(heroesIn));
    const mine = st.ships ? craft.map(v => craftOf(v, { hero: true, rested })) : heroes.map(a => personOf(a, { hero: true, rested }));
    const counted = [...foes.filter(f => f.actor).map(f => ({ name: f.name, n: f.n, cl: worthOf(f) })), ...hazards.filter(h => h.item).map(h => ({ name: h.name, n: 1, thing: true, cl: worthOf(h) }))];
    // (An apprentice fights at its master's side and takes no share.)
    const takers = heroes.filter(a => !masterOf(a)), level = takers.length ? Math.round(takers.reduce((s, a) => s + (a.system.heroicLevel || a.system.level || 1), 0) / takers.length) : 1;
    const theirs = [...foes.filter(f => f.actor).flatMap(f => { const x = fighterOf(f.actor, { cover: f.cover }); return Array.from({ length: f.n }, () => ({ ...x, id: f.uuid, name: f.name })); }), ...hazards.filter(h => h.item).map(h => hazardOf(h.item, h.reach))];
    return { st, enc, people, ships, heroes, foes, hazards, craft, crew, mine, theirs, counted, level, book: F.encounterLevel(counted, level, takers.length || R().heroes), xp: takers.length ? Math.floor(F.experience(counted, level) / takers.length) : 0 };
  }

  #warnings(g) {
    const W = (key, data) => E(`warn.${key}`, data), out = [], foes = g.counted.filter(c => !c.thing), many = foes.reduce((s, f) => s + f.n, 0), boss = [...foes].sort((a, b) => b.cl - a.cl)[0];
    if ( (many === 1) && (boss.cl > g.level) ) out.push(W("alone"));
    if ( (many > 1) && (boss.cl >= g.level) ) out.push(W("boss", { name: boss.name, cl: boss.cl }));
    if ( many > 12 ) out.push(W("many"));
    for ( const f of g.theirs.filter((x, i) => !x.thing && x.guns.flat().every(a => a.bare) && (g.theirs.findIndex(y => y.id === x.id) === i)) ) out.push(W("noAttack", { name: f.name }));
    const kinds = g.theirs.filter((x, i) => !x.thing && (g.theirs.findIndex(y => y.id === x.id) === i));
    if ( g.st.ships ) {
      if ( !g.craft.length ) out.push(W("noShip"));
      for ( const c of g.mine ) {
        if ( !c.guns.length ) out.push(W("unarmed", { name: c.name })); else if ( c.empty ) out.push(W("guns", { name: c.name, n: c.empty }));
        const fast = kinds.filter(k => k.craft && (k.starship === c.starship) && (k.speed > c.speed)).sort((a, b) => b.speed - a.speed)[0];
        if ( fast ) out.push(W("slow", { name: c.name, them: fast.name }));
      }
      const idle = g.craft.length ? g.heroes.filter(a => !g.crew.has(a) || (aboard(a)?.stations.every(s => s.role === "passenger") ?? true)) : [];
      if ( idle.length ) out.push(W("seatless", { names: idle.map(a => a.name).join(", ") }));
    }
    for ( const c of g.mine ) for ( const k of kinds ) if ( c.guns.length && !F.canHurt(c, k) ) out.push(W("cannot", { name: c.name, them: k.name }));
    return out;
  }

  /** @override */
  async _renderHTML() {
    const g = this.seen = await this.#gather(), { st, enc } = g;
    const about = a => {
      const r = a.flags?.[ID]?.record, best = mostWorth(personOf(a, { hero: true })), known = r?.attacks >= 5;
      const bonus = known ? Math.round(r.bonus / r.attacks) : (best?.bonus ?? 0), damage = (known && r.hits) ? r.damage / r.hits : (best ? (best.tiers ? F.meanOf(best.tiers[0]) : F.meanOf(best)) : 0);
      return { said: E("figures", { level: a.system.heroicLevel || a.system.level || 1, bonus: signed(bonus), damage: number(damage) }), tip: known ? E("seen", { name: a.name, bonus: signed(bonus), damage: number(damage), acts: (r.attacks / Math.max(1, r.turns)).toFixed(1), fights: r.fights }) : E("unseen", { name: a.name }) };
    };
    const hero = a => { const w = about(a); return `<button type="button" class="saga-chip${st.out.includes(a.id) ? "" : " on"}" data-hero="${a.id}" data-tooltip="${esc(w.tip)}"><span>${esc(a.name)}</span><small>${esc(w.said)}</small></button>`; };
    const row = (e, i, kind) => `<li data-${kind}="${i}"><img src="${esc(e.img || "icons/svg/mystery-man.svg")}" alt=""><a role="button" tabindex="0" data-open="${esc(e.uuid)}">${esc(e.name)}</a><small>${esc(E("cl", { n: worthOf(e) }))}</small>
      ${(kind === "foe") ? `${chip(e.cover, "data-cover", esc(E("cover")))}<span class="count"><button type="button" data-n="-1" aria-label="${esc(E("less"))}">−</button><b>${e.n}</b><button type="button" data-n="1" aria-label="${esc(E("more"))}">+</button></span>`
        : `<span class="chips set">${Object.keys(R().reach).map(k => chip(e.reach === k, `data-reach="${k}"`, esc(E(`reach.${k}`)))).join("")}</span>`}
      <button type="button" class="fold" data-gone aria-label="${esc(E("drop"))}"><i class="fa-solid fa-xmark" inert></i></button></li>`;
    const some = g.foes.length || g.hazards.length;
    return `<div class="enc"><div class="left">
      <div class="chips tabs">${st.list.map(e => chip(e.id === st.now, `data-enc="${e.id}"`, esc(e.name || E("unnamed")))).join("")}${chip(false, "data-new", esc(E("new")), " act")}</div>
      <div class="nameline"><input type="text" name="name" value="${esc(enc.name)}" placeholder="${esc(E("name"))}"><button type="button" class="fold" data-del aria-label="${esc(E("remove"))}" data-tooltip="${esc(E("remove"))}"><i class="fa-solid fa-trash" inert></i></button></div>
      <h4>${esc(E("party"))}</h4><div class="chips party" data-drop="party">${g.people.map(hero).join("")}${g.ships.map(v => `<button type="button" class="saga-chip${st.out.includes(v.id) ? "" : " on"}" data-hero="${v.id}"><span>${esc(v.name)}</span></button>`).join("")}${chip(false, "data-add-hero", esc(E("addHero")), " act")}</div>${g.people.length ? "" : `<p class="none">${esc(E("noParty"))}</p>`}
      <div class="chips set">${chip(!st.ships, "data-ships=\"0\"", esc(E("foot")))}${chip(st.ships, "data-ships=\"1\"", esc(E("ships")))}<span class="gap"></span>${chip(!st.tired, "data-tired=\"0\"", esc(E("rested")))}${chip(st.tired, "data-tired=\"1\"", esc(E("now")))}</div>
      <h4>${esc(E("enemies"))}</h4><ul class="foes" data-drop="foes">${g.foes.map((f, i) => row(f, i, "foe")).join("")}${g.hazards.map((h, i) => row(h, i, "hazard")).join("")}${some ? "" : `<li class="none">${esc(E("empty"))}</li>`}</ul>
      <div class="chips">${chip(false, "data-add", esc(E("add")), " act")}${chip(false, "data-map", esc(E("fromMap")), " act")}</div></div>
      <div class="right"><h4>${esc(E("cost"))}</h4><div class="toll">${(some && g.mine.length) ? `<p class="none">${esc(E("working"))}</p>` : ""}</div>
      <ul class="warn">${some ? this.#warnings(g).map(w => `<li>${esc(w)}</li>`).join("") : ""}</ul>
      <h4>${esc(E("book"))}</h4><div class="tiles"><div><b>${some ? g.book.cl : "–"}</b><small>${esc(E("level"))}</small></div><div><b>${g.heroes.length ? g.level : "–"}</b><small>${esc(E("partyLevel"))}</small></div><div class="wide"><b class="${g.book.says}">${some ? esc(E(`says.${g.book.says}`)) : "–"}</b><small>${some ? `${number(g.xp)} ${esc(E("xpEach"))}` : ""}</small></div></div>
      ${(g.xp > 0) ? `<div class="chips">${chip(false, "data-xp=\"1\"", esc(E("giveXp", { xp: number(g.xp) })), " act")}${chip(false, "data-xp=\"0.5\"", esc(E("giveHalf")), " act")}</div>` : ""}</div></div>`;
  }

  /** @override */
  _replaceHTML(result, content) {
    const top = content.querySelector(".foes")?.scrollTop ?? 0;
    content.innerHTML = result;
    content.querySelector(".foes").scrollTop = top;
    const on = (sel, fn, type = "click") => content.querySelectorAll(sel).forEach(el => el.addEventListener(type, event => fn(el, event)));
    const at = el => { const li = el.closest("li"); return li.dataset.foe !== undefined ? ["foes", Number(li.dataset.foe)] : ["hazards", Number(li.dataset.hazard)]; };
    on("[data-enc]", el => this.#change((e, st) => { st.now = el.dataset.enc; }));
    on("[data-new]", () => this.#change((e, st) => { const n = fresh(); st.list.push(n); st.now = n.id; }));
    on("[data-del]", async () => {
      const e = this.seen.enc;
      if ( (e.foes.length || e.hazards.length) && !(await foundry.applications.api.DialogV2.confirm({ window: { title: E("remove") }, content: `<p>${esc(e.name || E("unnamed"))}</p>`, rejectClose: false })) ) return;
      this.#change((x, st) => { st.list = st.list.filter(y => y.id !== e.id); });
    });
    on("[name=name]", el => this.#change(e => { e.name = el.value.trim(); }), "change");
    on("[data-hero]", el => this.#change((e, st) => { const id = el.dataset.hero; st.out = st.out.includes(id) ? st.out.filter(x => x !== id) : [...st.out, id]; }));
    on("[data-add-hero]", async () => { const got = await this.#search(game.actors.filter(a => ["character", "npc", "vehicle"].includes(a.type)), false); if ( got ) this.addHero(got); });
    on("[data-ships]", el => this.#change((e, st) => { st.ships = el.dataset.ships === "1"; }));
    on("[data-tired]", el => this.#change((e, st) => { st.tired = el.dataset.tired === "1"; }));
    on("[data-n]", el => this.#change(e => { const [k, i] = at(el); e[k][i].n = Math.clamp(e[k][i].n + Number(el.dataset.n), 1, 40); }));
    on("[data-cover]", el => this.#change(e => { const [k, i] = at(el); e[k][i].cover = !e[k][i].cover; }));
    on("[data-reach]", el => this.#change(e => { const [k, i] = at(el); e[k][i].reach = el.dataset.reach; }));
    on("[data-gone]", el => this.#change(e => { const [k, i] = at(el); e[k].splice(i, 1); }));
    on("[data-open]", async el => (await this.#doc(el.dataset.open))?.sheet.render({ force: true }));
    on("[data-add]", async () => { const got = await this.#search(null, true); if ( got ) this.add(await fromUuid(got)); });
    on("[data-map]", () => this.#fromMap());
    on("[data-xp]", async el => { el.disabled = true; await giveXp(this.seen.heroes, Math.floor(this.seen.xp * Number(el.dataset.xp))); this.render(); });
    for ( const zone of content.querySelectorAll("[data-drop]") ) {
      zone.addEventListener("dragover", event => event.preventDefault());
      zone.addEventListener("drop", async event => {
        event.preventDefault();
        const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event), doc = data?.uuid ? await fromUuid(data.uuid) : null;
        if ( doc ) (zone.dataset.drop === "party") ? this.addHero(doc.uuid) : this.add(doc);
      });
    }
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.#forecast(), 120);
  }

  /** The fight, fought over; what it takes is written in when it is known. */
  async #forecast() {
    const run = ++this.#run, g = this.seen, box = this.element?.querySelector(".toll");
    if ( !box || !g.mine.length || !g.theirs.length ) return;
    const known = F.learned(game.settings.get(ID, "encounterLog")?.[g.st.ships ? "ships" : "foot"]), S = key => E(g.st.ships ? `ship.${key}` : key);
    const r = await F.forecast(g.mine, g.theirs, { runs: R().runs, wear: known.wear, punch: known.punch, pause: () => new Promise(done => setTimeout(done)), stop: () => (run !== this.#run) || !this.rendered });
    if ( !r || (run !== this.#run) ) return;
    this.result = r;
    const pct = x => Math.round(x * 100), few = x => (x <= 0) ? E("none") : (x < 0.01) ? E("under") : String(pct(x)), how = F.toll(r), kinds = new Map();
    for ( const f of r.foes ) kinds.set(f.name, (kinds.get(f.name) ?? 0) + f.share);
    const worst = [...kinds].sort((a, b) => b[1] - a[1]).slice(0, 3).filter(e => e[1] >= 0.01), more = [];
    if ( r.stuck >= 0.05 ) more.push(E("warn.stuck", { n: pct(r.stuck) }));
    if ( r.fate >= 0.01 ) more.push(E("warn.fate", { n: pct(r.fate) }));
    if ( r.lost >= 0.01 ) more.push(E(g.st.ships ? "ship.wiped" : "warn.wiped", { n: pct(r.lost) }));
    box.innerHTML = `<p class="says ${how}">${esc(E(`toll.${how}`))}</p>
      <div class="bar" role="img" aria-label="${pct(r.drain)}%"><i style="left:${pct(Math.min(1, r.low))}%;right:${100 - pct(Math.min(1, r.high))}%"></i><b style="left:${pct(Math.min(1, r.drain))}%"></b></div>
      <div class="tiles"><div><b>${pct(r.drain)}%</b><small>${esc(S("hp"))}<br>${esc((pct(r.low) === pct(r.high)) ? E("always") : E("range", { low: pct(r.low), high: pct(r.high) }))}</small></div><div class="${r.death >= 0.01 ? "bad" : ""}"><b>${esc(few(r.death))}</b><small>${esc(S("deaths"))}</small></div>
        ${g.st.ships ? "" : `<div><b>${r.winds.toFixed(1)}</b><small>${esc(E("winds"))}</small></div>`}<div><b>${Math.round(r.rounds)}</b><small>${esc(E("rounds"))}</small></div><div><b>${Math.round(known.pace ?? r.pace)}</b><small>${esc(E("pace"))}</small></div></div>
      <ul class="each">${r.heroes.map(h => `<li><span>${esc(h.name)}</span><span class="meter"><i style="width:${Math.min(100, pct(h.drain))}%"></i></span><em>${pct(h.drain)}%</em><small>${(h.down >= 0.01) ? esc(E(g.st.ships ? "ship.downs" : "downs", { n: pct(h.down) })) : ""}</small></li>`).join("")}</ul>
      ${(worst.length && (kinds.size > 1)) ? `<p class="worst"><small>${esc(E("danger"))}</small> ${worst.map(([n, s]) => `${esc(n)} <em>${esc(E("share", { n: pct(s) }))}</em>`).join(", ")}</p>` : ""}
      ${more.length ? `<ul class="warn">${more.map(w => `<li>${esc(w)}</li>`).join("")}</ul>` : ""}<p class="fine">${esc(!known.fights ? E("sheetsOnly") : (known.fights < 3) ? E("fewFights", { n: known.fights }) : E("learned", { n: known.fights, times: known.punch.toFixed(1) }))}</p>`;
  }

  /** Choose an actor by search: from the world, or from the compendiums as well (with hazards). */
  async #search(own, everything) {
    const { pickFrom } = await import("./picker.mjs"), kind = t => game.i18n.localize(CONFIG.Actor.typeLabels[t] ?? CONFIG.Item.typeLabels[t] ?? t), clWord = n => ((n ?? "") !== "") ? E("cl", { n }) : "";
    const list = (own ?? game.actors.filter(a => ["character", "npc", "vehicle"].includes(a.type))).map(a => ({ id: a.uuid, name: a.name, img: a.img, words: [kind(a.type), clWord(clOf(a))].filter(Boolean).join(" · ") }));
    if ( everything ) for ( const pack of game.packs ) {
      if ( !(pack.documentName === "Actor") && (pack.collection !== `${ID}.hazards`) ) continue;
      // A droid model carries the Challenge Level it is listed with; elsewhere it is in the entry itself.
      const cl = e => e.system?.clManual ?? e.system?.cl ?? e.flags?.[ID]?.listed?.cl;
      for ( const e of await pack.getIndex({ fields: ["img", "system.cl", "system.clManual", `flags.${ID}.listed.cl`] }) ) if ( !["workstation", "base"].includes(e.type) ) list.push({ id: e.uuid, name: e.name, img: e.img, words: [kind(e.type), clWord(cl(e))].filter(Boolean).join(" · ") });
    }
    return (await pickFrom(list, { title: E(everything ? "enemies" : "party") }))?.id ?? null;
  }

  /** Put an enemy or a hazard in; one already there is counted once more. */
  add(doc, n = 1, reach = "part") {
    const foe = (doc?.documentName === "Actor") && ["character", "npc", "vehicle"].includes(doc.type), hazard = (doc?.documentName === "Item") && (doc.type === "hazard");
    if ( !foe && !hazard ) return;
    return this.#change(e => {
      if ( hazard ) return void e.hazards.push({ uuid: doc.uuid, name: doc.name, img: doc.img, reach });
      const had = e.foes.find(f => f.uuid === doc.uuid);
      if ( had ) had.n = Math.min(40, had.n + n); else e.foes.push({ uuid: doc.uuid, name: doc.name, img: doc.img, n, cover: false });
    });
  }
  addHero(uuid) { return this.#change((e, st) => { const a = fromUuidSync(uuid); if ( !a?.system || (a.documentName !== "Actor") || a.pack ) return; st.out = st.out.filter(x => x !== a.id); if ( !st.more.includes(uuid) ) st.more.push(uuid); }); }

  /** The hostile tokens of the map on screen, and its trap rooms. */
  async #fromMap() {
    const scene = canvas?.scene, foes = new Map(), { zonesOf, zoneData } = await import("./dangers.mjs"), { hazardByName } = await import("./hazards.mjs"), traps = [];
    for ( const t of scene?.tokens ?? [] ) { const a = t.baseActor; if ( !a || (t.disposition !== CONST.TOKEN_DISPOSITIONS.HOSTILE) || !["character", "npc", "vehicle"].includes(a.type) || !a.inCompendium && t.flags?.[ID]?.thing ) continue; foes.set(a, (foes.get(a) ?? 0) + 1); }
    for ( const z of zonesOf(scene) ) { const d = zoneData(z); if ( d.does === "hazard" ) for ( const name of d.hazards ) { const h = await hazardByName(name); if ( h ) traps.push({ uuid: h.uuid, name: h.name, img: h.img, reach: d.on ? "part" : "trigger" }); } }
    return this.#change(e => { e.foes = [...foes].map(([a, n]) => ({ uuid: a.uuid, name: a.name, img: a.img, n, cover: e.foes.find(f => f.uuid === a.uuid)?.cover ?? false })); e.hazards = traps; if ( !e.name ) e.name = scene?.name ?? ""; });
  }

  /** @override */
  _onClose(options) { super._onClose?.(options); this.#run++; this.#docs.clear(); app = null; }
}

let app = null;
export function openEncounters() { if ( !game.user.isGM ) return null; app ??= new EncounterWindow(); app.render({ force: true }); return app; }

/* -------------------------------------------- */
/*  Fights that were played                     */
/* -------------------------------------------- */

const lead = () => !!game.users.activeGM?.isSelf;
/** The heroes of a fight: players' characters in it, and those aboard a craft in it. */
function heroesOf(combat) {
  const out = new Set();
  for ( const c of combat.combatants ) { const a = c.actor; if ( !a ) continue; if ( (a.type === "character") && a.hasPlayerOwner ) out.add(a); else if ( isVehicle(a) ) for ( const h of heroesIn(a) ) if ( h.hasPlayerOwner ) out.add(h); }
  return [...out];
}
const sidesOf = combat => {
  const heroes = heroesOf(combat), mine = new Set(heroes.map(a => a.uuid)), list = combat.combatants.contents.filter(c => c.actor && !mine.has(c.actor.uuid));
  return { heroes, foes: list.filter(c => (c.token?.disposition === CONST.TOKEN_DISPOSITIONS.HOSTILE) && !(isVehicle(c.actor) && heroesIn(c.actor).some(h => mine.has(h.uuid)))) };
};
const beaten = c => { const s = c.actor.system; return c.isDefeated || (s.hp?.value <= 0) || ((s.condition ?? 0) >= F.OUT) || c.actor.statuses.has("dead") || c.actor.statuses.has("unconscious"); };

/** What each hero did in a fight, from its rolls. Pure but for the messages it is given. */
export function tallyOf(messages, combat, uuid, attacks) {
  const t = { fights: 1, turns: combat.round, attacks: 0, bonus: 0, edge: 0, hits: 0, damage: 0, expected: 0 }, base = id => attacks.find(a => (a.item === id) && !a.full);
  for ( const m of messages ) {
    const f = m.flags?.[ID], r = f?.roll;
    if ( !r || !String(r.round ?? "").startsWith(`${combat.id}.`) || (r.actor !== uuid) ) continue;
    const usual = base(r.item);
    if ( (r.total !== null) && r.natural ) { const bonus = r.total - r.natural; t.attacks++; t.bonus += bonus; if ( usual ) t.edge += bonus - usual.bonus; }
    // A hit counts for the hit points it took, not for what was rolled past them.
    if ( usual ) for ( const n of messages ) { const g = n.flags?.[ID]; if ( !g?.undo || g.undone || (g.dealt?.opts?.source?.card !== m.id) || g.wasted ) continue; t.hits++; t.damage += g.lost ?? 0; t.expected += F.meanOf(usual) * (r.damageRoll?.crit ? 2 : 1); }
  }
  return t;
}

/** The notes of damage that belong to one fight: done in it, to somebody in it, and not taken back. (A note with no fight on it is older than that.) */
export const fightNotes = (messages, fight, actors) => messages.filter(m => { const f = m.flags?.[ID]; return f?.undo && !f.undone && ((f.fight ?? fight) === fight) && actors.includes(f.undo.actor); });
/** How many rounds were fought: up to the last one in which somebody was hurt; with no notes, all there were. */
export const roundsFought = (notes, all) => Math.max(0, ...notes.map(m => m.flags[ID].round ?? 0)) || all;

async function fightOver(combat) {
  const start = combat.flags?.[ID]?.start;
  if ( !lead() || !start || (combat.round < 1) ) return;
  const { heroes, foes } = sidesOf(combat);
  if ( !heroes.length || !foes.length ) return;
  const since = game.messages.contents.filter(m => m.timestamp >= start.at);
  const fighters = heroes.filter(a => combat.combatants.some(c => c.actor === a));
  // Whoever takes the hits for them: themselves, or the craft they fly in.
  const crafts = [...new Set(combat.combatants.map(c => c.actor).filter(a => isVehicle(a) && heroesIn(a).some(h => heroes.includes(h))))], ships = !!crafts.length, ours = ships ? crafts : fighters, whole = ships ? heroes.every(h => crafts.some(v => heroesIn(v).includes(h))) : true;
  for ( const a of fighters ) {
    const t = tallyOf(since, { id: combat.id, round: combat.round }, a.uuid, personOf(a, { hero: true }).guns.flat());
    if ( t.attacks || (t.turns > 1) ) await a.setFlag(ID, "record", F.recorded(a.flags?.[ID]?.record, t));
  }
  // What it took and what was dealt, against what the sheets alone would have done: only a fight that was fought out says anything.
  // Counted from the notes of damage, or from the hit points themselves where that is more (the chat was cleared, or a number typed).
  let said = "";
  const notes = fightNotes(since, combat.id, [...ours, ...foes.map(c => c.actor)].map(a => a.uuid)), began = a => start.hp[a.uuid.replaceAll(".", "_")] ?? [a.system.hp.max, 0, 0];
  const lostBy = a => { const own = notes.filter(m => m.flags[ID].undo.actor === a.uuid).map(m => m.flags[ID]), sum = k => own.reduce((s, f) => s + (f[k] ?? 0), 0); return Math.max(began(a)[0] - Math.max(0, a.system.hp.value) - sum("wasted"), sum("lost")); };
  const lost = ours.reduce((s, a) => s + lostBy(a), 0), dealt = foes.reduce((s, c) => s + lostBy(c.actor), 0), rounds = roundsFought(notes, combat.round);
  if ( whole && (foes.filter(beaten).length * 2 >= foes.length) ) {
    const mine = ours.map(a => { const [hp, condition, winds] = began(a), x = fighterOf(a, { hero: true }); return { ...x, hp, condition, wind: x.wind ? { ...x.wind, left: Math.max(0, x.wind.left - winds) } : null }; });
    const had = mine.reduce((s, x) => s + x.hp, 0), them = foes.map(c => fighterOf(c.actor, {})), logs = game.settings.get(ID, "encounterLog") ?? {}, key = ships ? "ships" : "foot", log = logs[key], was = F.learned(log);
    if ( had && dealt ) {
      const again = how => F.forecast(mine, them, { runs: 300, pause: () => new Promise(done => setTimeout(done)), ...how }), punch = await F.punchFor(mine, them, dealt / rounds, { pause: () => new Promise(done => setTimeout(done)) }), hard = await again({ punch }), told = await again({ punch: was.punch, wear: was.wear }), actual = lost / had;
      await game.settings.set(ID, "encounterLog", { ...logs, [key]: F.learn(log, { punch, wear: (actual + 0.05) / (hard.drain + 0.05), dealt, rounds }) });
      said = E(ships ? "after.costShips" : "after.cost", { actual: Math.round(actual * 100), forecast: Math.round(told.drain * 100), pace: Math.round(dealt / rounds) });
    }
  }
  if ( !game.settings.get(ID, "encounterXp") ) return;
  const level = Math.round(heroes.reduce((s, a) => s + (a.system.heroicLevel || a.system.level || 1), 0) / heroes.length), list = foes.map(c => ({ n: 1, cl: clOf(c.actor) })), xp = Math.floor(F.experience(list, level) / heroes.length);
  if ( !xp ) return;
  await foundry.documents.ChatMessage.implementation.create({ whisper: game.users.filter(u => u.isGM).map(u => u.id), speaker: { alias: E("after.title") }, flags: { [ID]: { xp: { each: xp, to: heroes.map(a => a.uuid), given: false } } },
    content: `<p>${esc(E("after.foes", { cl: F.encounterLevel(list, level, heroes.length).cl, xp: number(xp) }))}</p>${said ? `<p>${esc(said)}</p>` : ""}<div class="saga-card-buttons"><button type="button" data-saga-xp="1">${esc(E("giveXp", { xp: number(xp) }))}</button><button type="button" data-saga-xp="0.5">${esc(E("giveHalf"))}</button></div>` });
}

export function registerEncounters() {
  game.settings.register(ID, "encounters", { scope: "world", config: false, type: Object, default: blank() });
  game.settings.register(ID, "encounterLog", { scope: "world", config: false, type: Object, default: {} });
  game.settings.register(ID, "encounterXp", { name: "SAGA.Encounter.setting.name", hint: "SAGA.Encounter.setting.hint", scope: "world", config: true, type: Boolean, default: true });
  addTool("sagaEncounter", { group: "encounter", title: "SAGA.Encounter.title", icon: "saga-art saga-art-encounter", gm: true, open: () => openEncounters() });
  Hooks.on("combatStart", combat => { if ( game.user.isGM ) combat.setFlag(ID, "start", { at: Date.now(), hp: Object.fromEntries([...new Set([...heroesOf(combat), ...combat.combatants.map(c => c.actor).filter(a => a?.system?.hp)])].map(a => [a.uuid.replaceAll(".", "_"), [a.system.hp.value, a.system.condition ?? 0, a.system.secondWind?.used ?? 0]])) }); });
  Hooks.on("deleteCombat", combat => fightOver(combat).catch(err => console.error(err)));
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const x = message.flags?.[ID]?.xp;
    if ( !x ) return;
    for ( const button of html.querySelectorAll("[data-saga-xp]") ) {
      if ( x.given ) { button.disabled = true; continue; }
      button.addEventListener("click", async () => { html.querySelectorAll("[data-saga-xp]").forEach(b => { b.disabled = true; }); await message.update({ [`flags.${ID}.xp.given`]: true }); await giveXp(x.to.map(u => fromUuidSync(u)).filter(Boolean), Math.floor(x.each * Number(button.dataset.sagaXp))); });
    }
  });
}
