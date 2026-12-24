/**
 * Raising a battalion: the window that turns a creature into a battalion of them, or a vehicle into a unit of four.
 * What it makes is a new actor, whose every number can still be changed on its sheet. The rules of one are in battalion.mjs.
 */
import { SAGA } from "./config.mjs";
import { attrition, unitHp, unitCl, marchSpeed, isUnit } from "./battalion.mjs";
import { weaponNumbers, rollContext, unarmedStrike } from "./rolls.mjs";
import { rollOptions } from "./modifiers.mjs";
import { weaponHandling } from "./range.mjs";
import { moreDice, vehicleView, weaponView } from "./vehicle.mjs";
import { armed } from "./refit.mjs";
import { clOf, kindOf } from "./templates.mjs";
import { pickFrom } from "./picker.mjs";

const ID = "saga-edition";
const U = (key, data) => data ? game.i18n.format(`SAGA.Unit.${key}`, data) : game.i18n.localize(`SAGA.Unit.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const signed = n => (n >= 0 ? `+${n}` : `${n}`);
const chip = (on, attrs, label, small = "") => `<button type="button" class="saga-chip${on ? " on" : ""}" aria-pressed="${!!on}" ${attrs}><span>${esc(label)}</span>${small ? ` <small>${esc(small)}</small>` : ""}</button>`;
const act = (attrs, label, small = "", icon = "fa-magnifying-glass") => `<button type="button" class="saga-chip act" ${attrs}><i class="fa-solid ${icon}" inert></i><span>${esc(label)}</span>${small ? ` <small>${esc(small)}</small>` : ""}</button>`;

/** The attacks of a creature as a battalion makes them, each with its ways of trading accuracy for damage (Rapid Shot) as a line of its own. */
export function attackLines(actor) {
  const bare = unarmedStrike(actor), out = [];
  for ( const item of [...actor.itemTypes.weapon, ...(bare ? [bare] : [])] ) {
    const w = item.system, n = weaponNumbers(actor, item, rollContext(actor));
    if ( !n.formula || !foundry.dice.Roll.validate(n.formula) ) continue;
    const damage = moreDice(n.formula, n.damageDice ?? 0), handling = weaponHandling(w.size, actor.system.size, Object.keys(SAGA.sizes));
    const line = { key: item.id, name: item.name, img: item.img, attack: n.attack, damage, more: n.damage, ranged: !!w.ranged, range: w.ranged ? (SAGA.unit.range[w.range] ?? "troopRifle") : "troopMelee", natural: !!w.natural,
      autofire: !!w.autofire, area: w.area || "", type: w.damageType || "", ion: !!w.ion, twoHanded: handling ? (handling === "twoHanded") : (w.hands === 2), on: true };
    out.push(line);
    // Only what costs nothing but accuracy, and is the same every time: anything with an action, a use or a point to it is left out.
    const flat = target => rollOptions(actor.system.modifiers.reminders, [target], n.group, { when: n.props, weaponNames: n.names }).bonuses.filter(b => !b.per && !b.costsForce && !b.attacks && !["swift", "move", "fullRound"].includes(b.action));
    const hits = flat(`attack.${n.kind}`), hurts = flat(`damage.${n.damageKind}`), sum = (list, source, key) => list.filter(b => b.source === source).reduce((s, b) => s + (b[key] ?? 0), 0);
    for ( const source of new Set(hurts.map(b => b.source)) ) if ( sum(hits, source, "value") < 0 ) out.push({ ...line, key: `${item.id}|${source}`, name: `${item.name} (${source})`, attack: line.attack + sum(hits, source, "value"),
      damage: moreDice(damage, sum(hurts, source, "dice")), more: line.more + sum(hurts, source, "value"), on: false });
  }
  return out;
}

const id = () => foundry.utils.randomID(8);
const system = (l, times = SAGA.unit.times, more = {}) => ({ type: "vehicleSystem", name: l.name, img: l.img, ...more,
  system: { category: "weapon", damage: l.damage, damageBonus: l.more, multiplier: times, damageType: l.type, ion: l.ion, attackBonus: l.attack, range: l.range, autofire: l.autofire, area: ["burst", "splash", "cone"].includes(l.area) ? l.area : "", group: "", stock: true } });
const token = (base, name) => ({ name, actorLink: false, width: 0.5, height: 0.5, disposition: base.prototypeToken?.disposition ?? -1, texture: { src: base.prototypeToken?.texture?.src || base.img } });

/** The battalion made of a creature, as data. */
export function troopsOf(base, c) {
  const s = base.system, best = c.strength === "advantaged", q = best ? [...c.qualities] : [], hp = unitHp(s.hp.max, c.strength), reflex = s.defenses.reflex, mount = c.mount;
  const speed = mount ? mount.speed : c.flies ? (s.movement.modes?.fly ?? s.movement.total) : s.movement.total, lines = c.lines.filter(l => l.on), two = lines.some(l => l.twoHanded);
  const skill = key => s.skills?.[key]?.total ?? 0, size = SAGA.grappleSize[s.size] ?? 0;
  const items = [...lines.map(l => system(l)), ...(mount?.line ? [system(mount.line)] : [])];
  if ( best && c.qualities.has("vehicleContingent") && c.contingent?.line ) items.push(system(c.contingent.line, c.contingent.line.times, { flags: { [ID]: { contingent: true } } }));
  if ( s.shield?.rating ) items.push({ type: "vehicleSystem", name: s.shield.name || U("shield"), img: "icons/svg/shield.svg", system: { category: "shield", shieldRating: s.shield.rating, shieldCurrent: s.shield.rating, active: true, stock: true } });
  return { name: c.name, type: "vehicle", img: base.img, prototypeToken: token(base, c.name), items,
    system: { kind: "battalion", size: "colossal", scale: "starship", cover: "total", cl: unitCl(clOf(base), c.strength, q.length), damageReduction: SAGA.unit.dr, hp: { value: hp, max: hp }, speed: { character: speed, starship: marchSpeed(speed) },
      abilities: Object.fromEntries(["str", "dex", "int"].map(k => [k, { value: s.abilities?.[k]?.total ?? s.abilities?.[k]?.value ?? 10 }])), stations: SAGA.unitRoles.map(role => ({ id: id(), role, label: "", actor: "", cover: "" })),
      unit: { kind: "troops", base: base.name, strength: c.strength, qualities: q, officer: c.officer, flies: !!c.flies, droid: !!s.hasDroidSystems, reflex: reflex.total, flatFooted: c.flatFooted, fortitude: s.defenses.fortitude.total, will: s.defenses.will.total,
        initiative: skill("initiative"), perception: skill("perception"), knowledgeTactics: skill("knowledgeTactics"), treatInjury: skill("treatInjury"), ride: skill("ride"), tacticsTrained: !!s.skills?.knowledgeTactics?.trained,
        bab: s.bab, grapple: (s.grapple?.total ?? s.bab) - size + SAGA.unit.grapple, mountDc: (mount && !c.trained) ? (two ? SAGA.unit.mount.twoHanded : SAGA.unit.mount.dc) : 0 } } };
}

/** Four of a vehicle, as data. */
export function craftOf(base, c) {
  const data = base.toObject(), hp = unitHp(data.system.hp.max, "standard");
  for ( const key of ["_id", "folder", "sort", "ownership", "_stats", "effects"] ) delete data[key];
  data.flags = {}; data.name = c.name; data.prototypeToken = { ...data.prototypeToken, ...token(base, c.name) };
  for ( const item of data.items ) if ( (item.type === "vehicleSystem") && (item.system.category === "weapon") && ((item.system.multiplier ?? 1) < 2) ) item.system.multiplier = SAGA.unit.times;
  Object.assign(data.system, { scale: "starship", cover: "total", condition: 0, conditionPersistent: false, hp: { ...data.system.hp, value: hp, max: hp, temp: 0 }, cl: unitCl(data.system.cl, "standard"), group: { members: [], benefit: "battery", leader: "" },
    stations: data.system.stations.map(st => ({ ...st, actor: "", cover: "" })), speed: { ...data.system.speed, starship: data.system.speed.starship || marchSpeed(data.system.speed.character) }, unit: { ...data.system.unit, kind: "vehicles", base: base.name } });
  delete data.system.state;
  return data;
}

/** Actors to choose from, the world's and every compendium's: { id, name, img, words }. */
async function actorsFor(test, words) {
  const out = game.actors.filter(test).map(a => ({ id: a.uuid, name: a.name, img: a.img, words: words(a) }));
  for ( const pack of game.packs.filter(p => p.documentName === "Actor") ) for ( const e of await pack.getIndex({ fields: ["type", "system.cl", "system.size", "system.unit.kind", `flags.${ID}.listed`] }) ) if ( test(e) ) out.push({ id: e.uuid, name: e.name, img: e.img, words: words(e) });
  return out;
}

class BattalionMaker extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = { classes: ["saga", "saga-attack", "saga-muster"], tag: "div", window: { icon: "fa-solid fa-person-military-rifle", resizable: true }, position: { width: 620, height: "auto" } };

  constructor(base) {
    super({ id: `saga-muster-${base.id}` });
    this.base = base; this.craft = base.type === "vehicle";
    const s = base.system;
    this.c = { name: U(this.craft ? (SAGA.craftIs(base, "dogfight") ? "nameSquadron" : "namePlatoon") : "nameBattalion", { name: base.name }), strength: "standard", qualities: new Set(), officer: "firstOfficer", flies: false, trained: true, mount: null, contingent: null,
      lines: this.craft ? [] : attackLines(base), flatFooted: this.craft ? 10 : s.defenses.reflex.total - Math.max(0, s.defenses.reflex.dexBonus ?? 0) - Math.max(0, s.dodgeBonus ?? 0) };
  }
  get title() { return U(this.craft ? "makeCraft" : "makeTroops"); }
  get data() { return this.craft ? craftOf(this.base, this.c) : troopsOf(this.base, this.c); }

  /** @override */
  async _renderHTML() {
    const c = this.c, d = this.data, s = d.system, best = c.strength === "advantaged", tile = (value, label) => `<div class="readout"><span class="value">${esc(value)}</span><span class="eyebrow">${esc(label)}</span></div>`;
    const v = this.craft ? vehicleView(this.base) : null, fort = this.craft ? v.fortitude : s.unit.fortitude, threshold = this.craft ? v.threshold : fort + SAGA.unit.threshold, plus = (best && c.qualities.has("superiorFormation")) ? SAGA.unit.formation : 0;
    const L = key => game.i18n.localize(key);
    return `<div class="muster"><header><img src="${esc(d.img)}" alt=""><input type="text" data-name value="${esc(c.name)}" aria-label="${esc(L("SAGA.Name"))}"></header>
      ${this.craft ? "" : `<h4>${esc(U("strength"))}</h4><div class="chips set">${Object.keys(SAGA.unit.hpTimes).map(k => chip(c.strength === k, `data-strength="${k}"`, U(`strengths.${k}`), U("hpTimes", { n: SAGA.unit.hpTimes[k] }))).join("")}</div>
      ${best ? `<h4>${esc(U("qualities"))}</h4><div class="chips">${SAGA.unitQualities.map(k => chip(c.qualities.has(k), `data-quality="${k}" data-tooltip="${esc(U(`qualityTip.${k}`))}"`, U(`quality.${k}`))).join("")}</div>
        ${c.qualities.has("dedicatedOfficer") ? `<h4>${esc(U("officer"))}</h4><div class="chips set">${SAGA.unitRoles.filter(r => r !== "commander").map(r => chip(c.officer === r, `data-officer="${r}"`, L(`SAGA.Vehicle.roles.${r}`))).join("")}</div>` : ""}
        ${c.qualities.has("vehicleContingent") ? `<h4>${esc(U("quality.vehicleContingent"))}</h4><div class="chips">${act("data-contingent", c.contingent ? c.contingent.name : U("chooseVehicle"))}${(c.contingent?.lines ?? []).map((l, i) => chip(c.contingent.line === l, `data-gun="${i}"`, l.name, `${signed(l.attack)} · ${l.damage}`)).join("")}</div>` : ""}` : ""}
      <h4>${esc(U("weapons"))}</h4><div class="chips">${c.lines.map((l, i) => chip(l.on, `data-line="${i}"`, l.name, `${signed(l.attack)} · ${l.damage}${l.more ? ` ${signed(l.more)}` : ""} ×${SAGA.unit.times}`)).join("")}</div>
      <h4>${esc(U("moves"))}</h4><div class="chips">${this.base.system.movement?.modes?.fly ? chip(c.flies, "data-flies", U("flies")) : ""}${act("data-mount", c.mount ? c.mount.name : U("chooseMount"))}${c.mount ? `${chip(c.trained, "data-trained", U("combatTrained"))}${act("data-unmount", U("onFoot"), "", "fa-shoe-prints")}` : ""}</div>`}
      <div class="readouts">${tile(s.cl, L("SAGA.Vehicle.cl"))}${tile(s.hp.max, L("SAGA.HP"))}${tile((this.craft ? v.reflex : s.unit.reflex) + plus, L("SAGA.Defense.reflex"))}${tile(fort, L("SAGA.Defense.fortitude"))}${tile(this.craft ? fort : s.unit.will, L("SAGA.Defense.will"))}${tile(threshold, L("SAGA.Threshold"))}${tile(s.speed.starship, L("SAGA.Speed"))}${tile(attrition(s.hp.max).join(" / "), U("attrition"))}</div>
      <button type="button" class="primary" data-make>${esc(U("raise"))}</button></div>`;
  }
  /** @override */
  _replaceHTML(result, content) {
    content.innerHTML = result;
    const c = this.c, on = (selector, run) => content.querySelectorAll(selector).forEach(el => el.addEventListener("click", async () => { await run(el.dataset); this.render(); }));
    content.querySelector("[data-name]").addEventListener("change", event => { c.name = event.target.value.trim() || c.name; });
    on("[data-strength]", d => { c.strength = d.strength; });
    on("[data-quality]", d => { if ( !c.qualities.delete(d.quality) ) c.qualities.add(d.quality); });
    on("[data-officer]", d => { c.officer = d.officer; });
    on("[data-line]", d => { c.lines[d.line].on = !c.lines[d.line].on; });
    on("[data-gun]", d => { c.contingent.line = c.contingent.lines[d.gun]; });
    on("[data-flies]", () => { c.flies = !c.flies; });
    on("[data-trained]", () => { c.trained = !c.trained; });
    on("[data-unmount]", () => { c.mount = null; });
    on("[data-mount]", () => this.#mount());
    on("[data-contingent]", () => this.#contingent());
    content.querySelector("[data-make]").addEventListener("click", async event => {
      event.currentTarget.disabled = true;
      const made = await foundry.documents.Actor.implementation.create(this.data);
      await this.close();
      made?.sheet.render(true);
    });
  }
  async #mount() {
    const sizes = Object.keys(SAGA.sizes), tooBig = size => size && (sizes.indexOf(size) >= sizes.indexOf("colossal")) && (sizes.indexOf("colossal") >= 0);
    const one = await pickFrom(await actorsFor(a => ((a.flags?.[ID]?.listed?.kind ?? ((a instanceof foundry.documents.Actor) ? kindOf(a) : "")) === "beast") && !tooBig(a.system?.size), () => ""), { title: U("chooseMount") });
    const mount = one ? await fromUuid(one.id) : null;
    if ( !mount ) return;
    const line = attackLines(mount).find(l => l.natural) ?? null;
    this.c.mount = { name: mount.name, speed: mount.system.movement?.total ?? 6, line: line ? { ...line, name: `${mount.name}: ${line.name}` } : null };
  }
  async #contingent() {
    const most = unitCl(clOf(this.base), this.c.strength, this.c.qualities.size) + SAGA.unit.contingentCl;
    const one = await pickFrom(await actorsFor(a => (a.type === "vehicle") && !a.system?.unit?.kind && ((a.system?.cl ?? 0) <= most), a => `CL ${a.system?.cl ?? 0}`), { title: U("chooseVehicle") });
    const v = one ? await fromUuid(one.id) : null;
    if ( !v ) return;
    const view = vehicleView(v), lines = v.itemTypes.vehicleSystem.filter(i => (i.system.category === "weapon") && i.system.damage && !i.system.tractor).map(i => { const n = weaponView(v, i, view), w = armed(i);
      return { name: `${v.name}: ${i.name}`, img: i.img, attack: n.attack.total, damage: w.damage, more: n.bonus, times: w.multiplier, range: w.range, autofire: w.autofire, area: w.area, type: w.damageType, ion: w.ion }; });
    if ( !lines.length ) return ui.notifications.warn(U("noGuns", { name: v.name }));
    this.c.contingent = { name: v.name, lines, line: lines[0] };
  }
}

/** Open it for a creature or a vehicle, from the world or a compendium. */
export function openBattalionMaker(base) {
  if ( isUnit(base) ) return;
  if ( (base.type === "vehicle") && !SAGA.massedSizes.includes(base.system.size) ) return ui.notifications.warn(U("tooLarge", { name: base.name }));
  return new BattalionMaker(base).render({ force: true });
}
