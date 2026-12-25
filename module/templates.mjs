/**
 * Templates: a pack, a swarm or a squad made of a creature; a beast changed by alchemy or shaping; a dark side spirit;
 * a vehicle made advanced, archaic, living...; the traits of a droid's maker.
 *
 *     A template is a trait item (the Templates compendium) whose `template` fields say what it changes once, as it is
 *     applied: size, hit points, challenge level, ability scores, speed, reach, damage reduction, the dice of natural
 *     weapons or weapon systems, the name, and what items it brings with it. Its own modifiers, rules, immunities and
 *     effects count while the creature has it, as any trait's do. What it changed is kept on the trait it leaves on
 *     the creature, so that taking the trait off puts everything back.
 *
 *     Applied from the right-click menu of a creature in the Actors sidebar or a compendium ("Make a squad", "Make a
 *     pack", "Make a swarm", "Apply a template"); a pack, a swarm or a squad is always a new creature, made from the one
 *     picked, and so is anything applied to a compendium's creature. On the map, three or more tokens of one creature,
 *     selected together, can be made into one: the button is on the token's right-click panel.
 */
import { SAGA } from "./config.mjs";
import { challengeLevel } from "./npc.mjs";
import { registerSpirit } from "./spirit.mjs";

const ID = "saga-edition";
const T = (key, data) => game.i18n.format(`SAGA.Template.${key}`, data ?? {});
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const PACK = "saga-edition.templates";

/** Whether a creature or a vehicle has a rule: of its own, or from a trait. */
export const hasRule = (actor, rule) => !!actor && (!!actor.system?.rules?.has?.(rule) || (actor.itemTypes?.trait ?? []).some(i => i.system.rules?.has?.(rule)));

/** What kind of thing an actor is, for what a template fits. */
export function kindOf(actor) {
  if ( actor.type === "vehicle" ) return "vehicle";
  if ( actor.system.hasDroidSystems ) return "droid";
  const beast = (actor.itemTypes?.class ?? []).some(c => c.system.beast) || (actor.flags?.[ID]?.listed?.kind === "beast");
  return beast ? "beast" : "character";
}

/** The templates that fit an actor, of one kind of template or any. */
export async function templatesFor(actor, kind = "") {
  const pack = game.packs.get(PACK);
  if ( !pack ) return [];
  const all = await pack.getDocuments(), mine = kindOf(actor), had = new Set((actor.itemTypes?.trait ?? []).map(i => i.name));
  return all.filter(t => { const tp = t.system.template ?? {};
    return tp.kind && (!kind || (tp.kind === kind)) && (!tp.fits?.size || tp.fits.has(mine)) && !had.has(t.name); })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** The size so many steps from this one, along the right ladder: as far as the ladder goes. */
const stepSize = (actor, size, steps) => {
  const ladder = Object.keys(actor.type === "vehicle" ? SAGA.vehicleSizes : SAGA.sizes), at = ladder.indexOf(size);
  if ( at < 0 ) return { size, top: false };
  const to = Math.clamp(at + steps, 0, ladder.length - 1);
  return { size: ladder[to], top: (at + steps) > (ladder.length - 1) };
};
/** How many squares a side a token of this size is. */
const sideOf = (actor, size) => (actor.type === "vehicle") ? (SAGA.vehicleSizes[size]?.space ?? 1) : ({ large: 2, huge: 3, gargantuan: 4, colossal: 6 }[size] ?? 1);

/** The challenge level of an actor as it stands. */
export function clOf(actor) {
  if ( actor.type === "vehicle" ) return actor.system.cl ?? 0;
  const classes = actor.itemTypes.class.map(c => ({ levels: c.system.levels ?? 0, nonheroic: !!c.system.nonheroic, beast: !!c.system.beast }));
  return challengeLevel(classes, actor.system.clManual) ?? (actor.system.level ?? 0);
}

/** One more die (or fewer) on a damage formula: "2d6+3" with 1 is "3d6+3". */
const moreDice = (formula, n) => String(formula ?? "").replace(/(\d+)(?=d\d)/, count => `${Math.max(1, Number(count) + n)}`);

/** A craft's price as written, in credits: { fresh, used }; null where there is none. "150,000 (65,000 Used)", "3.5 million (1 million Used)", "40,000 Used". */
export function pricesOf(text) {
  const num = s => { const m = /(\d[\d,.]*)\s*(million)?/i.exec(s ?? ""); return m ? Math.round(Number(m[1].replace(/,/g, "")) * (m[2] ? 1e6 : 1)) : null; };
  const t = String(text ?? ""), hit = /(\d[\d,.]*\s*(?:million)?)\s*used/i.exec(t), rest = hit ? t.slice(0, hit.index) : t;
  return { fresh: /\d/.test(rest) ? num(rest) : null, used: hit ? num(hit[1]) : null };
}

/**
 * What a craft is sold for under a template that changes that: its used price, changed by a share; with no used price, a share of its price
 * new; and only used where the template says so. Null: nothing changes (no price to go by, or one that is not for sale).
 */
export function templatePrice(text, { usedOnly = false, usedPercent = 0, noUsedPercent = 0 } = {}) {
  if ( !/^\s*\d/.test(String(text ?? "")) ) return null;
  const p = pricesOf(text), say = n => n.toLocaleString("en-US");
  let used = p.used ?? (((p.fresh !== null) && noUsedPercent) ? Math.floor(p.fresh * noUsedPercent / 100) : null);
  if ( used === null ) return null;
  used = Math.floor(used * (100 + usedPercent) / 100);
  return (usedOnly || (p.fresh === null)) ? `${say(used)} Used` : `${say(p.fresh)} (${say(used)} Used)`;
}

/** The first amount in a line of words, so many times over: "100 Tons" by 1.5 is "150 Tons". */
export const scaleText = (text, times) => String(text ?? "").replace(/\d[\d,]*(?:\.\d+)?/, m => (Math.round(Number(m.replace(/,/g, "")) * times * 100) / 100).toLocaleString("en-US"));

/** The craft a ship carries, a quarter more or fewer: each count in the words, the first by at least one. One that carries none gains room for a starfighter. */
export function carriedChange(text, up) {
  const t = String(text ?? "").trim();
  let first = true;
  const out = t.replace(/(?<![\w-])\d[\d,]*(?=\s+[A-Za-z\d])/g, m => { const n = Number(m.replace(/,/g, "")), by = Math.max(first ? 1 : 0, Math.floor(n * 0.25)); first = false; return Math.max(0, up ? n + by : n - by).toLocaleString("en-US"); });
  return first ? ((up && !t) ? "1 Starfighter" : t) : out;
}

/** A d% roll on a table of { upTo, key }. */
const onTable = (table, roll) => table.find(row => roll <= row.upTo)?.key ?? table.at(-1).key;

/**
 * Put a template on an actor. A pack, swarm or squad, and anything put on a compendium's creature, is a new actor.
 * @returns {Promise<Actor|null>} the actor that now has it
 */
export async function applyTemplate(base, template) {
  const tp = template.system.template;
  let actor = base;
  const fresh = !!base.pack || !!tp.newActor;
  if ( fresh ) {
    const data = base.toObject(); delete data._id;
    data.folder = null;
    actor = await foundry.documents.Actor.implementation.create(data);
    if ( !actor ) return null;
  }
  if ( !actor.isOwner ) return null;
  // (What is written is the stored number: s is what it is worked out to, src what is kept.)
  const s = actor.system, src = actor._source.system, upd = {}, undo = {};
  const set = (path, value) => { if ( !(path in undo) ) undo[path] = { old: foundry.utils.deepClone(foundry.utils.getProperty(actor._source, path)) }; undo[path].now = value; upd[path] = value; };
  const said = [];
  // Size, and the space its token takes.
  let topThreshold = 0;
  if ( tp.sizeStep ) {
    const to = stepSize(actor, s.size, tp.sizeStep);
    if ( to.size !== s.size ) set("system.size", to.size);
    const side = sideOf(actor, to.size);
    set("prototypeToken.width", side); set("prototypeToken.height", side);
    // Already as big as it gets: stronger instead.
    if ( to.top && (actor.type !== "vehicle") ) for ( const [key, n] of [["str", tp.topStr], ["con", tp.topCon]] ) if ( n ) set(`system.abilities.${key}.value`, (src.abilities[key]?.value ?? 10) + n);
    if ( to.top ) topThreshold = tp.topThreshold ?? 0;
  }
  // Hit points: times a number, a share more, so many per level. Kept as typed extra where levels decide them.
  if ( tp.hpTimes || tp.hpPercent || tp.hpPerLevel ) {
    const max = s.hp.max ?? 0;
    let want = max * (tp.hpTimes || 1);
    want += (tp.hpRoundUp ? Math.ceil : Math.trunc)(max * (tp.hpPercent || 0) / 100);
    want += (tp.hpPerLevel || 0) * (s.level ?? 0);
    const more = Math.round(want) - max;
    if ( s.hasProgression ) set("system.hp.bonus", (src.hp.bonus ?? 0) + more);
    else set("system.hp.max", (src.hp.max ?? max) + more);
    set("system.hp.value", Math.max(0, (src.hp.value ?? 0) + more));
  }
  // Challenge level.
  if ( tp.clPlus || tp.clPercent ) {
    const now = clOf(actor);
    const to = Math.max(0, (tp.clPercent ? ((tp.clPercent >= 100) ? Math.ceil(now * tp.clPercent / 100) : (tp.clRoundUp ? Math.ceil(now * tp.clPercent / 100) : Math.floor(now * tp.clPercent / 100))) : now) + (tp.clPlus || 0));
    const path = (actor.type === "vehicle") ? "system.cl" : "system.clManual";
    // (Kept as the number it was, even where it was worked out from the classes, so that it can be taken back.)
    if ( !(path in undo) ) undo[path] = { old: now };
    set(path, to);
  }
  // Ability scores; some by the vehicle's size.
  const row = (tp.bySize ?? []).find(r => r.size === (upd["system.size"] ?? s.size));
  for ( const key of ["str", "dex", "con", "int", "wis", "cha"] ) {
    const n = (tp.abilities?.[key] ?? 0) + (row?.[key] ?? 0);
    if ( !n || !(key in (src.abilities ?? {})) ) continue;
    const was = upd[`system.abilities.${key}.value`] ?? src.abilities[key].value ?? 10;
    set(`system.abilities.${key}.value`, Math.max(tp.abilityFloor && (n < 0) ? Math.min(was, tp.abilityFloor) : 0, was + n));
  }
  if ( tp.noConstitution && ("noConstitution" in s) ) set("system.noConstitution", true);
  if ( tp.darkSideIsWisdom && ("darkSide" in s) ) set("system.darkSide", upd["system.abilities.wis.value"] ?? s.abilities?.wis?.value ?? 0);
  // Speed, damage reduction.
  if ( tp.speedPlus && (actor.type !== "vehicle") ) {
    set("system.speed", (src.speed ?? 6) + tp.speedPlus);
    // Its other ways of moving too.
    if ( src.speeds?.length ) set("system.speeds", src.speeds.map(w => ({ ...w, squares: w.squares ? w.squares + tp.speedPlus : 0 })));
  }
  if ( tp.speedPlus && (actor.type === "vehicle") ) set("system.speed.starship", (src.speed?.starship ?? 0) + tp.speedPlus);
  // A craft's sale: rarer, sold only used, at another price.
  if ( (actor.type === "vehicle") && tp.availability && !String(src.availability ?? "").toLowerCase().includes(tp.availability.toLowerCase()) ) set("system.availability", [src.availability, tp.availability].filter(Boolean).join(", "));
  if ( (actor.type === "vehicle") && (tp.usedOnly || tp.usedPercent || tp.noUsedPercent) ) {
    const to = templatePrice(src.cost, tp);
    if ( to && (to !== src.cost) ) set("system.cost", to);
    if ( tp.usedOnly && ("used" in src) && !src.used ) set("system.used", true);
  }
  if ( tp.drPlus || tp.drAtLeast ) set("system.damageReduction", Math.max((src.damageReduction ?? 0) + (tp.drPlus || 0), tp.drAtLeast || 0));
  // From now on only the GM runs it (what the players had is kept, to give back if the trait is taken off).
  if ( tp.gmOnly ) set("ownership", Object.fromEntries(Object.entries(actor._source.ownership ?? {}).map(([k, v]) => [k, game.users.get(k)?.isGM ? v : 0])));
  // A persistent step or more down the condition track: a number to put back, and a cause to end.
  if ( tp.persistentSteps && ("condition" in src) ) {
    set("system.condition", Math.min(SAGA.conditionTrack.length - 1, (src.condition ?? 0) + tp.persistentSteps));
    upd["system.conditionPersistent"] = true; upd["system.persistentFrom"] = [...new Set([...(src.persistentFrom ?? []), template.name])];
  }
  if ( tp.rename ) { set("name", tp.rename.replace("{name}", actor.name)); set("prototypeToken.name", tp.rename.replace("{name}", actor.prototypeToken?.name || actor.name)); }
  // An ability score of the user's choice.
  if ( tp.choosesAbility && s.abilities ) {
    const keys = Object.keys(src.abilities);
    const key = await foundry.applications.api.DialogV2.prompt({ window: { title: template.name }, classes: ["saga", "saga-roll-window"], rejectClose: false,
      content: `<div class="saga-roll-dialog"><p>${esc(T("whichAbility", { n: tp.choosesAbility }))}</p><select name="key">${keys.map(k => `<option value="${k}">${esc(game.i18n.localize(`SAGA.Ability.${k}`))}</option>`).join("")}</select></div>`,
      ok: { callback: (event, button) => button.form.elements.key.value } });
    if ( key ) set(`system.abilities.${key}.value`, (upd[`system.abilities.${key}.value`] ?? src.abilities[key].value ?? 10) + tp.choosesAbility);
  }
  // Prototypes: one benefit and one drawback, rolled, in different places.
  const lines = [];
  let rolled = null;
  if ( tp.rollsPrototype ) rolled = await rollPrototype(actor, set, lines, upd);
  // The trait itself, with what it changed.
  const data = template.toObject(); delete data._id;
  data.flags = { ...(data.flags ?? {}), [ID]: { ...(data.flags?.[ID] ?? {}), templateUndo: { changes: [] } } };
  if ( rolled ) data.system.description = `${data.system.description ?? ""}<p>${esc(rolled.text)}</p>`;
  // A threshold changed by a share of what it is, by an amount for the size, or for one that cannot grow: a modifier of the trait's own.
  const less = topThreshold + (tp.thresholdPercent ? Math.trunc((s.threshold?.total ?? 0) * tp.thresholdPercent / 100) : 0) + (row?.threshold ?? 0);
  if ( less ) data.system.modifiers = [...(data.system.modifiers ?? []), { target: "threshold", value: less, formula: "", type: "", condition: "", group: "", useSkill: "" }];
  if ( Object.keys(upd).length ) await actor.update(upd);
  const [made] = await actor.createEmbeddedDocuments("Item", [data]);
  const extras = { items: [], weapons: [], systems: [] };
  // Natural weapons with more dice; weapon systems with more dice; energy damage turned to fire.
  if ( tp.naturalDice ) for ( const w of (actor.itemTypes.weapon ?? []).filter(w => w.system.natural && w.system.damage) ) { extras.weapons.push({ id: w.id, damage: w.system.damage }); await w.update({ "system.damage": moreDice(w.system.damage, tp.naturalDice) }); }
  for ( const v of (actor.itemTypes.vehicleSystem ?? []).filter(i => i.system.damage) ) {
    const change = {};
    if ( tp.weaponDice ) change["system.damage"] = moreDice(v.system.damage, tp.weaponDice);
    if ( tp.energyToFire && (v.system.damageType === "energy") ) change["system.damageType"] = "fire";
    if ( Object.keys(change).length ) { extras.systems.push({ id: v.id, damage: v.system.damage, damageType: v.system.damageType }); await v.update(change); }
  }
  // Shield generators stronger by the size; a ship with none is given one.
  const sr = (row?.sr ?? 0);
  if ( sr && (actor.type === "vehicle") ) {
    const gens = actor.itemTypes.vehicleSystem.filter(i => i.system.shieldRating > 0);
    for ( const g of gens ) { extras.systems.push({ id: g.id, shieldRating: g.system.shieldRating }); await g.update({ "system.shieldRating": g.system.shieldRating + sr, "system.shieldCurrent": g.system.shieldRating + sr }); }
    if ( !gens.length ) { const [g] = await actor.createEmbeddedDocuments("Item", [{ name: T("shields"), type: "vehicleSystem", system: { category: "shield", shieldRating: (2 * sr) + 10, shieldCurrent: (2 * sr) + 10, active: true } }]); if ( g ) extras.items.push(g.id); }
  }
  // A prototype's shields, better or worse by a quarter.
  if ( rolled?.shields ) for ( const g of actor.itemTypes.vehicleSystem.filter(i => i.system.shieldRating > 0) ) {
    const rating = Math.max(0, g.system.shieldRating + Math.trunc(g.system.shieldRating * rolled.shields / 100));
    extras.systems.push({ id: g.id, shieldRating: g.system.shieldRating }); await g.update({ "system.shieldRating": rating, "system.shieldCurrent": rating });
  }
  // A prototype with a weapon system more or fewer: which one is the GM's to say.
  if ( rolled?.weapons ) {
    const own = actor.itemTypes.vehicleSystem.filter(i => i.system.category === "weapon");
    const { pickFrom } = await import("./picker.mjs");
    const p = own.length ? await pickFrom(own.map(w => ({ id: w.id, name: w.name, img: w.img, words: w.system.damage ?? "" })), { title: T((rolled.weapons > 0) ? "proto.whichMore" : "proto.whichLess", { name: actor.name }) }) : null;
    const w = p ? actor.items.get(p.id) : null;
    if ( w && (rolled.weapons > 0) ) { const d = w.toObject(); delete d._id; const [got] = await actor.createEmbeddedDocuments("Item", [d]); if ( got ) extras.items.push(got.id); }
    if ( w && (rolled.weapons < 0) ) { extras.removed = [w.toObject()]; await w.delete(); }
  }
  // What it brings: abilities, feats; and what it brings a craft of this size.
  for ( const want of [...(tp.brings ?? []), ...(row?.brings ? [row.brings] : [])] ) {
    const [pack, name] = String(want).split(":").map(x => x.trim());
    const p = game.packs.get(`saga-edition.${pack}`), entry = p?.index.find(i => i.name === name);
    const doc = entry ? await p.getDocument(entry._id) : null;
    if ( !doc || actor.items.some(i => (i.name === name) && (i.type === doc.type)) ) continue;
    const [got] = await actor.createEmbeddedDocuments("Item", [doc.toObject()]);
    if ( got ) extras.items.push(got.id);
  }
  // (A list, not an object keyed by paths: a flag would take the dots in them apart.)
  if ( made ) await made.setFlag(ID, "templateUndo", { changes: Object.entries(undo).map(([path, v]) => ({ path, ...v })), ...extras });
  await foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), whisper: game.users.filter(u => u.isGM).map(u => u.id),
    content: `<p>${esc(T(fresh ? "madeNew" : "applied", { name: actor.name, template: template.name, from: base.name }))}</p>${lines.length ? `<ul>${lines.map(l => `<li>${esc(l)}</li>`).join("")}</ul>` : ""}` });
  if ( fresh ) actor.sheet?.render(true);
  return actor;
}

/** A prototype's benefit and drawback: two rolls, never the same line. What can be changed on the ship is. */
export async function rollPrototype(actor, set, lines, upd = {}, roll = null) {
  const table = ["armor", "hp", "shields", "speed", "crew", "passengers", "cargo", "carried", "weapons"];
  const d20 = roll ?? (async () => (await new foundry.dice.Roll("1d20").evaluate()).total);
  const pick = async () => { for ( ;; ) { const r = await d20(); if ( r <= 18 ) return table[Math.ceil(r / 2) - 1]; } };
  const good = await pick();
  let bad = await pick();
  while ( bad === good ) bad = await pick();
  // (On top of what the template itself has already changed: its own faster speed stays.)
  const s = actor.system, now = path => upd[`system.${path}`] ?? foundry.utils.getProperty(actor._source.system, path) ?? 0;
  let shields = 0, weapons = 0;
  for ( const [key, up] of [[good, true], [bad, false]] ) {
    const sign = up ? 1 : -1;
    if ( (key === "armor") && ("armor" in s) ) set("system.armor", now("armor") + (2 * sign));
    if ( key === "hp" ) { const n = Math.trunc((s.hp.max ?? 0) * 0.1) * sign; set("system.hp.max", now("hp.max") + n); set("system.hp.value", Math.max(0, now("hp.value") + n)); }
    if ( key === "speed" ) set("system.speed.starship", Math.max(0, now("speed.starship") + sign));
    if ( key === "shields" ) shields = 25 * sign;
    // (Shares of a count are rounded down; a crew is never fewer than one.)
    if ( (key === "crew") && (now("crew") > 0) ) set("system.crew", up ? Math.max(1, Math.floor(now("crew") * 0.3)) : Math.floor(now("crew") * 1.3));
    if ( (key === "passengers") && (now("passengers") > 0) ) set("system.passengers", Math.floor(now("passengers") * (up ? 1.5 : 0.5)));
    if ( (key === "cargo") && (typeof s.cargo === "string") ) { const was = upd["system.cargo"] ?? actor._source.system.cargo ?? "", to = scaleText(was, up ? 1.5 : 0.5); if ( to !== was ) set("system.cargo", to); }
    if ( (key === "carried") && (typeof s.carriedCraft === "string") ) { const was = upd["system.carriedCraft"] ?? actor._source.system.carriedCraft ?? "", to = carriedChange(was, up); if ( to !== was ) set("system.carriedCraft", to); }
    if ( key === "weapons" ) weapons = sign;
    lines.push(T(`proto.${up ? "good" : "bad"}.${key}`));
  }
  return { text: lines.join(" "), shields, weapons };
}

/** A template taken off: what it changed goes back, and what it brought goes with it. */
async function revert(item) {
  const u = item.flags?.[ID]?.templateUndo, actor = item.parent;
  if ( !u || !actor?.isOwner ) return;
  // Numbers go back by what this template added, whatever came after; anything else only if it is still what this template made it.
  const back = {}, ladder = Object.keys(actor.type === "vehicle" ? SAGA.vehicleSizes : SAGA.sizes);
  for ( const { path, ...v } of (u.changes ?? []) ) {
    const now = foundry.utils.getProperty(actor._source, path);
    if ( !v || (typeof v !== "object") || !("old" in v) ) continue;
    if ( path === "system.size" ) { const by = ladder.indexOf(v.now) - ladder.indexOf(v.old); back[path] = ladder[Math.clamp(ladder.indexOf(now) - by, 0, ladder.length - 1)]; continue; }
    if ( /prototypeToken.(width|height)/.test(path) ) continue;
    if ( (typeof now === "number") && (typeof v.now === "number") && (typeof v.old === "number") ) back[path] = now - (v.now - v.old);
    else if ( (typeof v.old === "number") && (v.now !== undefined) && (now === null) ) back[path] = null;
    else if ( (now === v.now) || (JSON.stringify(now) === JSON.stringify(v.now)) ) back[path] = v.old;
  }
  if ( back["system.size"] ) { const side = sideOf(actor, back["system.size"]); back["prototypeToken.width"] = side; back["prototypeToken.height"] = side; }
  if ( Object.keys(back).length ) await actor.update(back);
  for ( const w of (u.weapons ?? []) ) await actor.items.get(w.id)?.update({ "system.damage": w.damage });
  for ( const v of (u.systems ?? []) ) { const i = actor.items.get(v.id); if ( !i ) continue; const c = {}; if ( "damage" in v ) c["system.damage"] = v.damage; if ( v.damageType ) c["system.damageType"] = v.damageType; if ( "shieldRating" in v ) Object.assign(c, { "system.shieldRating": v.shieldRating, "system.shieldCurrent": Math.min(i.system.shieldCurrent, v.shieldRating) }); await i.update(c); }
  // (A cause it gave the condition track ends with it.)
  if ( (actor._source.system.persistentFrom ?? []).includes(item.name) ) { const { persistentEnds } = await import("./recovery.mjs"); await actor.update(persistentEnds(actor, item.name)); }
  const gone = (u.items ?? []).filter(id => actor.items.has(id));
  if ( gone.length ) await actor.deleteEmbeddedDocuments("Item", gone);
  // (A weapon system it took away comes back.)
  const lost = (u.removed ?? []).filter(d => !actor.items.has(d._id));
  if ( lost.length ) await actor.createEmbeddedDocuments("Item", lost, { keepId: true });
}

/** Maimed: what being maimed leaves, put on the creature. */
export async function maim(actor) {
  const tpl = (await templatesFor(actor, "maim"))[0];
  const made = tpl ? await applyTemplate(actor, tpl) : null;
  // A creature that grows lost limbs back: how long it takes is rolled and said; the maiming is taken off by hand then.
  if ( made && actor.system.rules?.has?.("regrowsLimbs") ) {
    const roll = await new foundry.dice.Roll(SAGA.regrowTime ?? "1d10").evaluate();
    await roll.toMessage({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), flavor: foundry.utils.escapeHTML(T("regrows", { name: actor.name, n: roll.total })) });
  }
  return made;
}


/** Pick a template of a kind for an actor, and apply it. */
export async function chooseTemplate(actor, kind = "") {
  const list = (await templatesFor(actor, kind)).filter(t => kind || (t.system.template.kind !== "unit"));
  if ( !list.length ) return ui.notifications.warn(T("none", { name: actor.name }));
  const got = (list.length === 1) ? list[0] : await (async () => { const { pickFrom } = await import("./picker.mjs"); const p = await pickFrom(list.map(t => ({ id: t.id, name: t.name, img: t.img, words: t.system.template.summary ?? "" })), { title: T("pick", { name: actor.name }) }); return p ? list.find(t => t.id === p.id) : null; })();
  return got ? applyTemplate(actor, got) : null;
}

/** Several tokens of one creature, selected together: one token of its pack, swarm or squad in their place. */
export async function mergeTokens(tokens, kind) {
  const base = tokens[0]?.actor;
  if ( !base || (tokens.length < 3) ) return ui.notifications.warn(T("needThree"));
  const list = (await templatesFor(base, "unit")).filter(t => !kind || (t.system.template.unit === kind));
  const got = (list.length === 1) ? list[0] : await (async () => { const { pickFrom } = await import("./picker.mjs"); const p = await pickFrom(list.map(t => ({ id: t.id, name: t.name, img: t.img, words: "" })), { title: T("pick", { name: base.name }) }); return p ? list.find(t => t.id === p.id) : null; })();
  if ( !got ) return;
  const source = base.isToken ? base : (game.actors.get(base.id) ?? base);
  const unit = await applyTemplate(source.isToken ? source : source, got);
  if ( !unit ) return;
  const first = tokens[0].document, scene = first.parent;
  const td = (await unit.getTokenDocument({ x: first.x, y: first.y, disposition: first.disposition, hidden: first.hidden })).toObject();
  await scene.createEmbeddedDocuments("Token", [td]);
  await scene.deleteEmbeddedDocuments("Token", tokens.map(t => t.id));
  await foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor: unit }), whisper: game.users.filter(u => u.isGM).map(u => u.id), content: `<p>${esc(T("merged", { n: tokens.length, name: base.name, unit: unit.name }))}</p>` });
}

export function registerTemplates() {
  registerSpirit();
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const uuid = message.flags?.[ID]?.forceSpirit;
    if ( !uuid || !game.user.isGM || html.querySelector("[data-saga-force-spirit]") ) return;
    const actor = fromUuidSync(uuid);
    if ( !actor ) return;
    const box = document.createElement("div"); box.className = "saga-card-buttons";
    box.innerHTML = `<button type="button" data-saga-force-spirit><i class="fa-solid fa-ghost" inert></i> ${esc(T("becomeSpirit", { name: actor.name }))}</button>`;
    (html.querySelector(".saga-damage-result") ?? html.querySelector(".message-content") ?? html).append(box);
    const button = box.querySelector("button");
    if ( (actor.itemTypes?.trait ?? []).some(t => t.system.template?.kind === "spirit") ) button.disabled = true;
    button.addEventListener("click", async () => {
      const tpl = (await templatesFor(actor, "spirit")).find(t => t.system.template.unit === "force");
      if ( tpl ) { button.disabled = true; await applyTemplate(actor, tpl); }
    });
  });
  // (A compendium knows a beast without loading it.)
  CONFIG.Actor.compendiumIndexFields = [...new Set([...(CONFIG.Actor.compendiumIndexFields ?? []), `flags.${ID}.listed.kind`])];
  // Taken off: undone.
  Hooks.on("preDeleteItem", (item, options, userId) => { if ( (userId === game.user.id) && item.flags?.[ID]?.templateUndo ) revert(item); });
  // The right-click menu of a creature, in the sidebar and in a compendium.
  Hooks.on("getActorContextOptions", (app, options) => {
    const actorOf = async li => { const id = li.dataset.entryId; return app.collection?.get?.(id) ?? (app.collection?.getDocument ? await app.collection.getDocument(id) : null); };
    // A battalion is made of creatures, or of vehicles from Large to Gargantuan; not of a battalion, nor of anything bigger.
    const mayMass = (app, li) => { const id = li.dataset.entryId, e = app.collection?.get?.(id) ?? app.collection?.index?.get?.(id), size = foundry.utils.getProperty(e ?? {}, "system.size"); return e && ((e.type === "vehicle") ? (!foundry.utils.getProperty(e, "system.unit.kind") && (!size || SAGA.massedSizes.includes(size))) : ["character", "npc"].includes(e.type)); };
    const kindIn = li => { const id = li.dataset.entryId, a = app.collection?.get?.(id); if ( a ) return kindOf(a); const e = app.collection?.index?.get?.(id);
      return (e?.type === "vehicle") ? "vehicle" : (foundry.utils.getProperty(e ?? {}, `flags.${ID}.listed.kind`) === "beast") ? "beast" : "character"; };
    const entry = (label, icon, when, run) => ({ label, icon: `fa-solid ${icon}`, visible: li => game.user.isGM && when(kindIn(li)), onClick: async (event, li) => run(await actorOf(li)) });
    options.push(
      entry(T("makeSquad"), "fa-people-group", k => ["character", "droid"].includes(k), a => a && unitFor(a, "squad")),
      entry(T("makePack"), "fa-paw", k => k === "beast", a => a && unitFor(a, "pack")),
      entry(T("makeSwarm"), "fa-bugs", k => k === "beast", a => a && unitFor(a, "swarm")),
      { label: game.i18n.localize("SAGA.Unit.make"), icon: "fa-solid fa-person-military-rifle", visible: li => game.user.isGM && !!mayMass(app, li), onClick: async (event, li) => { const a = await actorOf(li), { openBattalionMaker } = await import("./battalion-window.mjs"); return a && openBattalionMaker(a); } },
      entry(T("apply"), "fa-wand-magic-sparkles", () => true, a => a && chooseTemplate(a, "")));
  });
  // The token's right-click panel: with three or more tokens of this creature selected, make them one.
  Hooks.on("renderTokenHUD", (hud, html) => {
    if ( !game.user.isGM ) return;
    const token = hud.object, same = canvas.tokens.controlled.filter(t => t.actor && (t.document.actorId === token.document.actorId) && (t.actor.type !== "vehicle"));
    if ( (same.length < 3) || !same.includes(token) ) return;
    const kind = kindOf(token.actor), col = html.querySelector(".col.left") ?? html;
    const button = document.createElement("button");
    button.type = "button"; button.className = "control-icon"; button.dataset.tooltip = T(kind === "beast" ? "mergePack" : "mergeSquad", { n: same.length });
    button.innerHTML = `<i class="fa-solid ${kind === "beast" ? "fa-paw" : "fa-people-group"}" inert></i>`;
    button.addEventListener("click", () => mergeTokens(same, kind === "beast" ? "" : "squad"));
    col.append(button);
  });
}

/** A pack, a swarm or a squad of this creature: a new actor. */
async function unitFor(actor, unit) {
  const list = (await templatesFor(actor, "unit")).filter(t => t.system.template.unit === unit);
  if ( !list.length ) return ui.notifications.warn(T("none", { name: actor.name }));
  return applyTemplate(actor, list[0]);
}
