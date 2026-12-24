/**
 * Things a class's feature does that are more than a number: a check that leads others, a weapon built on the spot, a talent
 * lent to allies, low cover put up, a weapon that fails, goods a class may have. The first five are fields of an effect, done
 * like the deeds of deeds.mjs; goods are a list on the class (data/item.mjs), drawn on from its button on the Core tab.
 *
 * What is made or lent for an encounter carries the flag "lasts" and is gone when the encounter is.
 */
import { SAGA } from "./config.mjs";
import { siteOf } from "./darksite.mjs";
import { creditText } from "./config.mjs";
import { relay, onRelay } from "./relay.mjs";
import { evalFormula, formulaData } from "./formula.mjs";
import { placeOf } from "./near.mjs";
import { squaresApart } from "./threat.mjs";

const ID = "saga-edition";
const C = (key, data) => data ? game.i18n.format(`SAGA.Feature.${key}`, data) : game.i18n.localize(`SAGA.Feature.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const tokenOf = actor => actor?.token ?? actor?.getActiveTokens?.(false, true)[0] ?? null;
const speaker = actor => foundry.documents.ChatMessage.implementation.getSpeaker({ actor });
const post = (actor, text) => foundry.documents.ChatMessage.implementation.create({ speaker: speaker(actor), content: `<p>${esc(text)}</p>` });
const warn = (key, data) => ui.notifications.warn(C(key, data));
const numbers = (actor, item) => formulaData({ system: actor.system, classes: actor.itemTypes?.class ?? [], talents: actor.itemTypes?.talent ?? [], feats: actor.itemTypes?.feat ?? [], tree: item?.system?.tree,
  ownLevel: (item?.type === "class") ? item.system.levels : null });

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/**
 * What a class may still have of one kind of goods.
 * @param {{each: string, adds: boolean, fromLevel: number}} goods  each: a formula; adds: every level's share adds up, or only the latest counts
 * @param {number} levels            Levels in the class
 * @param {(level: number) => number} worth   What the share of that class level comes to
 * @param {{spent: number, level: number}|null} had   What was taken, and the class level it was taken at
 */
export function goodsLeft(goods, levels, worth, had = null) {
  const first = Math.max(1, goods.fromLevel || 1);
  if ( levels < first ) return { total: 0, left: 0 };
  let total = 0;
  if ( goods.adds ) for ( let n = first; n <= levels; n++ ) total += worth(n);
  else total = worth(levels);
  const spent = (goods.adds || (had?.level === levels)) ? (had?.spent ?? 0) : 0;
  return { total, left: Math.max(0, total - spent), spent };
}

/** The heroic level a character had on reaching each level of a class: from its history, or as if this class came last. */
export function heroicAt(rows, classId, classLevel, { heroic, levels }) {
  let n = 0, mine = 0;
  for ( const row of rows ?? [] ) {
    if ( !row.nonheroic ) n++;
    if ( (row.classId === classId) && (++mine === classLevel) ) return n;
  }
  return Math.max(1, heroic - (levels - classLevel));
}

/* -------------------------------------------- */
/*  Goods a class may have                      */
/* -------------------------------------------- */

function standing(actor, cls, index) {
  const goods = cls.system.goods?.[index];
  if ( !goods ) return null;
  const rows = (actor.system.progression ?? []).map(e => ({ classId: e.classId, nonheroic: !!actor.items.get(e.classId)?.system.nonheroic })), levels = cls.system.levels ?? 0, base = numbers(actor, cls);
  const worth = n => Math.max(0, evalFormula(goods.each, { ...base, classLevel: n, heroicLevel: heroicAt(rows, cls.id, n, { heroic: actor.system.heroicLevel ?? 0, levels }) }));
  return { goods, levels, ...goodsLeft(goods, levels, worth, cls.flags?.[ID]?.goods?.[index] ?? null) };
}

/** A button for each, for the sheet. */
export function goodsContext(actor) {
  return (actor.itemTypes.class ?? []).flatMap(c => (c.system.goods ?? []).map((g, index) => ({ id: c.id, index, s: standing(actor, c, index) })).filter(x => x.s?.total > 0)
    .map(x => ({ id: x.id, index: x.index, label: C("goodsLeft", { name: x.s.goods.name, left: x.s.left.toLocaleString(game.i18n.lang) }), tooltip: C("goodsTip", { total: x.s.total.toLocaleString(game.i18n.lang) }) })));
}

/** Choose something within what is left, and have it. */
export async function takeGoods(actor, cls, index) {
  const s = standing(actor, cls, index);
  if ( !s ) return;
  if ( !(s.left > 0) ) return warn("goodsNone", { name: s.goods.name });
  const kinds = new Set(["weapon", "armor", "equipment", "upgrade", ...(s.goods.craft ? ["vehicle"] : [])]), wants = new Set([...(s.goods.availability ?? [])]), list = [];
  const avail = a => (typeof a === "string") ? SAGA.availabilities.filter(k => new RegExp(`\\b${k}\\b`, "i").test(a)) : [...(a ?? [])];
  for ( const pack of game.packs ) {
    if ( !["Item", "Actor"].includes(pack.documentName) || ((pack.documentName === "Actor") && !s.goods.craft) ) continue;
    const index = await pack.getIndex({ fields: ["system.cost", "system.availability"] });
    for ( const e of index ) {
      const cost = Number(String(e.system?.cost ?? "").replace(/[^\d].*$/s, m => /^,\d{3}/.test(m) ? m : "").replace(/,/g, "")) || 0, has = avail(e.system?.availability);
      if ( !kinds.has(e.type) || !(cost > 0) || (cost > s.left) || !has.some(k => wants.has(k)) ) continue;
      list.push({ id: e.uuid, name: e.name, img: e.img || "icons/svg/item-bag.svg", words: `${has.map(k => game.i18n.localize(`SAGA.Availability.${k}`)).join(", ")}`, cost, type: e.type });
    }
  }
  if ( !list.length ) return warn("goodsNothing", { name: s.goods.name });
  const { pickFrom } = await import("./picker.mjs"), got = await pickFrom(list.sort((a, b) => a.name.localeCompare(b.name)), { title: C("goodsPick", { name: s.goods.name, left: s.left.toLocaleString(game.i18n.lang) }) });
  if ( !got ) return;
  if ( s.goods.pays && ((actor.system.credits ?? 0) < got.cost) ) return warn("goodsCredits", { name: got.name, cost: got.cost.toLocaleString(game.i18n.lang) });
  const doc = await fromUuid(got.id), data = doc.toObject();
  delete data._id;
  if ( got.type === "vehicle" ) { const { Actor } = foundry.documents; if ( game.user.can("ACTOR_CREATE") ) await Actor.implementation.create({ ...data, ownership: { default: 0, [game.user.id]: 3 } }); else if ( !(await relay("stationActor", { ...data, ownership: { default: 0, [game.user.id]: 3 } }, { noGM: "SAGA.Relay.noGMNew" })) ) return; }
  else await actor.createEmbeddedDocuments("Item", [foundry.utils.mergeObject(data, { system: { carry: "carried" } })]);
  if ( s.goods.pays ) await actor.update({ "system.credits": (actor.system.credits ?? 0) - got.cost }, { sagaWhy: s.goods.name });
  await cls.setFlag(ID, `goods.${index}`, { spent: (s.spent ?? 0) + got.cost, level: s.levels });
  return post(actor, C(s.goods.pays ? "goodsPaid" : "goodsHad", { who: actor.name, what: got.name, cost: got.cost.toLocaleString(game.i18n.lang), name: s.goods.name }));
}

/* -------------------------------------------- */
/*  What the effects do                         */
/* -------------------------------------------- */

/** Some of those near, ticked in a list, when there are more than may be had. */
export async function chooseSome(tokens, most, title) {
  if ( tokens.length <= most ) return tokens;
  const got = await foundry.applications.api.DialogV2.prompt({ window: { title }, classes: ["saga", "saga-roll-window"], rejectClose: false,
    content: `<div class="saga-roll-dialog"><p>${esc(C("chooseUpTo", { n: most }))}</p><div class="chips">${tokens.map(t => `<label class="saga-chip"><input type="checkbox" name="${t.id}"><span>${esc(t.name)}</span></label>`).join("")}</div></div>`,
    ok: { label: C("choose"), callback: (event, button) => [...button.form.querySelectorAll("input:checked")].map(i => i.name).slice(0, most) } });
  return got ? tokens.filter(t => got.includes(t.id)) : [];
}

/** One check of a skill for several: its result stands in place of their own. */
export async function leadCheck(actor, item, def) {
  const { nearTo } = await import("./triggers.mjs"), { rollUse, findUse } = await import("./skilluse.mjs"), { promptCheck } = await import("./rolls.mjs");
  const most = Math.max(1, evalFormula(def.leadsMost || "1", numbers(actor, item))), [skill, key] = String(def.leads).split("|");
  const who = await chooseSome(nearTo(actor, 60, "allies").filter(t => t.actor?.system.skills), most, item.name);
  if ( !who.length ) return warn("nobody", { name: actor.name });
  const message = await rollUse(actor, skill, key ? findUse(key, actor) : null, { prompt: promptCheck }), total = message?.flags?.[ID]?.roll?.total;
  if ( !Number.isFinite(total) ) return;
  const word = game.i18n.localize(`SAGA.Skill.${skill}`);
  await relay("applyEffects", { keep: true, tempHp: null, targets: who.map(t => t.document ?? t).map(t => ({ scene: t.parent.id, token: t.id, steps: 0,
    data: { name: C("led", { skill: word, n: total, by: actor.name }), img: item.img, origin: item.uuid, description: "", flags: { [ID]: { fromActor: actor.uuid, of: item.name, rules: [], modifiers: [{ target: `skill.${skill}`, value: total, kind: "fixed", condition: "", formula: "", type: "", group: "", useSkill: "" }] } },
      duration: { value: null, units: "seconds", expiry: "combatEnd" } } })) });
  return post(actor, C("leads", { name: actor.name, skill: word, n: total, who: who.map(t => t.name).join(", ") }));
}

/** A weapon put together on the spot, gone when the encounter is. */
export async function buildWeapon(actor, item, def) {
  const { promptCheck, weaponProficient } = await import("./rolls.mjs"), { pickFrom } = await import("./picker.mjs"), n = numbers(actor, item), worth = evalFormula(def.buildsWeapon, n), dc = 20, s = actor.system.skills.mechanics;
  const message = await promptCheck(actor, { mod: s.total, flavor: `${game.i18n.localize("SAGA.Skill.mechanics")}: ${def.label || item.name}`, targets: ["skill.mechanics", "skill.all"], untrained: !s.trained,
    use: { tags: [def.label || item.name], resolve: () => ({ dc: { value: dc, label: "" }, notes: [], fixed: [], outcome: null, gains: null }) } });
  if ( !message || !((message.flags?.[ID]?.roll?.total ?? 0) >= dc) ) return;
  const sizes = Object.keys(SAGA.sizes), index = await game.packs.get(`${ID}.weapons`).getIndex({ fields: ["system.cost", "system.group", "system.exotic", "system.size", "system.natural"] });
  const list = index.filter(e => !e.system?.natural && (e.system?.cost > 0) && (e.system.cost <= worth) && weaponProficient(actor, e.system, e.name) && (sizes.indexOf(e.system.size || "medium") <= sizes.indexOf(actor.system.size)))
    .map(e => ({ id: e._id, name: e.name, img: e.img, words: `${e.system.group} · ${creditText(e.system.cost.toLocaleString(game.i18n.lang))}` })).sort((a, b) => a.name.localeCompare(b.name));
  const got = await pickFrom(list, { title: C("buildWhich", { worth: worth.toLocaleString(game.i18n.lang) }) });
  if ( !got ) return;
  const doc = await game.packs.get(`${ID}.weapons`).getDocument(got.id), data = doc.toObject();
  delete data._id;
  data.flags = { ...(data.flags ?? {}), [ID]: { ...(data.flags?.[ID] ?? {}), lasts: "encounter" } };
  Object.assign(data.system, { carry: "held", cost: 0 });
  const [made] = await actor.createEmbeddedDocuments("Item", [data]), bonus = evalFormula(def.buildsBonus || "0", n);
  if ( bonus ) await actor.createEmbeddedDocuments("ActiveEffect", [{ name: C("built", { name: made.name }), img: made.img, origin: item.uuid, duration: { value: null, units: "seconds", expiry: "combatEnd" },
    flags: { [ID]: { lasts: "encounter", rules: [], applies: "self", modifiers: ["attack.melee", "attack.ranged"].map(target => ({ target, value: bonus, type: "equipment", weaponNames: [`id:${made.id}`], condition: "", formula: "", group: "", useSkill: "" })) } } }]);
  // One modification of those that take the feat for them, put on as it is made.
  if ( actor.system.rules?.has("modifiesBuilt") ) {
    const { fits, fitUpgrade, unfitFor } = await import("./upgrades.mjs"), docs = (await game.packs.get(`${ID}.upgrades`).getDocuments()).filter(u => (u.system.needsRule === "techSpecialist") && fits(u.system.kind, "weapon") && !unfitFor(u.system, made).length);
    const mod = docs.length ? await pickFrom(docs.map(u => ({ id: u.id, name: u.name, img: u.img, words: "" })), { title: C("buildMod", { name: made.name }) }) : null;
    if ( mod ) { const u = docs.find(x => x.id === mod.id).toObject(); delete u._id; u.flags = { ...(u.flags ?? {}), [ID]: { ...(u.flags?.[ID] ?? {}), lasts: "encounter" } }; const [put] = await actor.createEmbeddedDocuments("Item", [u]); await fitUpgrade(actor, put, made.id, { byHand: true, quiet: true }); }
  }
  return post(actor, C("builds", { name: actor.name, what: made.name }));
}

/**
 * The talents a class has its character pick at some of its levels from trees of their own (an officer's shared talents):
 * those chosen in the level history, or, for a character with none there, those chosen on the sheet (flag "picks" on the class).
 * @returns {{id: string, label: string, picks: {id: string, name: string, here: boolean}[], open: number}[]}
 */
export function classPicks(actor) {
  return (actor.itemTypes.class ?? []).filter(c => [...(c.system.pickOwn ?? [])].length && [...(c.system.pickLevels ?? [])].length).map(c => {
    const due = [...c.system.pickLevels].filter(l => Number(l) <= (c.system.levels ?? 0)).length;
    const fromHistory = (actor.system.progression ?? []).filter(e => e.classId === c.id).map(e => e.choices?.classPick).filter(Boolean);
    const ids = fromHistory.length ? fromHistory : [...(c.getFlag(ID, "picks") ?? [])];
    const picks = ids.map(id => actor.items.get(id)).filter(Boolean).map(t => ({ id: t.id, name: t.name, here: !fromHistory.length }));
    return { id: c.id, label: (c.system.effects ?? []).find(e => e.sharesTalent)?.label || c.name, picks, open: fromHistory.length ? 0 : Math.max(0, due - picks.length) };
  }).filter(x => x.picks.length || x.open);
}

/** Choose one more of a class's picks on the sheet: from the character's own talents of its trees. */
export async function choosePick(actor, cls) {
  const trees = new Set([...(cls.system.pickOwn ?? [])].map(t => t.trim().toLowerCase())), had = new Set(cls.getFlag(ID, "picks") ?? []);
  const own = (actor.itemTypes.talent ?? []).filter(t => !t.flags?.[ID]?.lasts && trees.has(String(t.system.tree ?? "").trim().toLowerCase()) && !had.has(t.id));
  if ( !own.length ) return warn("pickNone", { name: actor.name, trees: [...(cls.system.pickOwn ?? [])].join(", ") });
  const { pickFrom } = await import("./picker.mjs"), got = await pickFrom(own.map(t => ({ id: t.id, name: t.name, img: t.img, words: t.system.tree })), { title: C("pickTitle", { name: cls.name }) });
  if ( got ) await cls.setFlag(ID, "picks", [...had, got.id]);
}
/** Take one back (a pick chosen on the sheet). */
export const unpick = (cls, id) => cls.setFlag(ID, "picks", (cls.getFlag(ID, "picks") ?? []).filter(x => x !== id));

/** A talent of one's own for allies near, until the encounter is over: each talent once a day. */
export async function shareTalent(actor, item, def) {
  const { pickFrom } = await import("./picker.mjs"), { nearTo } = await import("./triggers.mjs"), n = numbers(actor, item), trees = new Set([...(item.system.pickOwn ?? [])].map(t => t.trim().toLowerCase()));
  // Only the talents picked for it (in the level history, or chosen on the sheet).
  const chosen = new Set((classPicks(actor).find(x => x.id === item.id)?.picks ?? []).map(p => p.id));
  if ( !chosen.size ) return warn("pickFirst", { name: actor.name, label: def.label || item.name });
  const own = (actor.itemTypes.talent ?? []).filter(t => !t.flags?.[ID]?.lasts && chosen.has(t.id));
  const free = own.filter(t => !item.flags?.[ID]?.uses?.[`share-${t.id}`]);
  if ( !free.length ) return warn(own.length ? "shareSpent" : "shareNone", { name: actor.name });
  const got = await pickFrom(free.map(t => ({ id: t.id, name: t.name, img: t.img, words: t.system.tree })), { title: item.name }), talent = got ? actor.items.get(got.id) : null;
  if ( !talent ) return;
  const near = nearTo(actor, 10, "allies").filter(t => ["character", "npc"].includes(t.actor?.type)), who = await chooseSome(near, Math.max(1, evalFormula(def.sharesTalent, n)), talent.name);
  if ( !who.length ) return warn("nobody", { name: actor.name });
  await item.setFlag(ID, `uses.share-${talent.id}`, { n: 1, per: "day" });
  // (Used by its owner first, it is worth more to them.)
  const { wasUsed, exampleChoices } = await import("./example.mjs"), led = (await wasUsed(actor, talent)) && exampleChoices(talent.system.toObject()).length > 0;
  await relay("lendItem", { from: talent.uuid, to: who.map(t => t.actor.uuid), led });
  return post(actor, C(led ? "example.shares" : "shares", { name: actor.name, what: talent.name, who: who.map(t => t.name).join(", ") }));
}

/** Squares filled with low objects: so many an encounter, within 6 squares, one of them beside their maker. */
export async function placeCover(actor, item, def) {
  const me = tokenOf(actor), g = me?.parent.grid.size;
  if ( !me || !canvas?.ready ) return ui.notifications.warn("SAGA.Area.needToken", { localize: true });
  const most = evalFormula(def.placesCover, numbers(actor, item)), used = item.flags?.[ID]?.uses?.cover?.n ?? 0, left = most - used;
  if ( left < 1 ) return warn("coverNone", { name: actor.name });
  const { placeArea } = await import("./placement.mjs"), squares = [];
  while ( squares.length < left ) {
    const one = await placeArea({ kind: "square", radius: 0.5, hint: C("coverPick", { n: left - squares.length }) });
    if ( !one ) break;
    const at = { x: one.centre.x - (g / 2), y: one.centre.y - (g / 2), w: g, h: g };
    if ( squaresApart(placeOf(me), at, g) > 6 ) { warn("coverFar"); continue; }
    squares.push(at);
  }
  if ( !squares.length ) return;
  if ( !squares.some(s => squaresApart(placeOf(me), s, g) <= 1) ) return warn("coverBeside");
  await item.setFlag(ID, "uses.cover", { n: used + squares.length, per: "encounter" });
  return relay("lowCover", { scene: me.parent.id, name: def.label || item.name, squares });
}

/** The weapon of an attack fails: it does nothing until it is repaired. */
export async function failWeapon(actor, item, vars) {
  const r = game.messages.get(vars.message ?? "")?.flags?.[ID]?.roll, by = r ? fromUuidSync(r.actor) : null, weapon = r?.item ? by?.items?.get(r.item) : null;
  if ( !weapon || weapon.system.natural ) return;
  await relay("breakItem", { item: weapon.uuid });
  return post(actor, C("fails", { what: weapon.name, who: tokenOf(by)?.name ?? by.name }));
}

/* -------------------------------------------- */

/** What was made or lent for the encounter is gone with it. */
export async function clearLent(actor) {
  const items = actor.items.filter(i => i.flags?.[ID]?.lasts === "encounter").map(i => i.id), effects = actor.effects.filter(e => e.flags?.[ID]?.lasts === "encounter").map(e => e.id);
  if ( items.length ) await actor.deleteEmbeddedDocuments("Item", items, { sagaUndone: true });
  if ( effects.length ) await actor.deleteEmbeddedDocuments("ActiveEffect", effects.filter(id => actor.effects.has(id)));
}

export function registerFeatures() {
  onRelay("breakItem", async ({ item }) => (await fromUuid(item))?.update({ "system.broken": true }));
  onRelay("lendItem", async ({ from, to, led = false }) => {
    const item = await fromUuid(from), { ledData } = await import("./example.mjs");
    for ( const uuid of to ) {
      const actor = await fromUuid(uuid);
      if ( !item || !actor || actor.items.some(i => (i.type === item.type) && (i.name === item.name)) ) continue;
      const data = item.toObject(); delete data._id;
      data.flags = { [ID]: { lasts: "encounter" } };
      await actor.createEmbeddedDocuments("Item", [led ? ledData(data) : data]);
    }
  });
  onRelay("lowCover", async ({ scene, name, squares }) => game.scenes.get(scene)?.createEmbeddedDocuments("Region", [{ name, color: "#b9925a", visibility: CONST.REGION_VISIBILITY.ALWAYS,
    shapes: squares.map(s => ({ type: "rectangle", x: s.x, y: s.y, width: s.w, height: s.h, rotation: 0 })), flags: { [ID]: { rough: game.combat?.id ?? "loose", lowCover: true } } }]));
  Hooks.on("deleteCombat", async combat => { if ( game.users.activeGM?.isSelf ) for ( const a of new Set(combat.combatants.map(c => c.actor).filter(Boolean)) ) await clearLent(a); });

  // One who is tempted, or a Force-sensitive in a dark side site, spends a Force Point or a Destiny Point: they choose how they pay for it.
  const lure = actor => actor.effects.find(e => e.active && e.flags?.[ID]?.tempts)?.name || (actor.system.rules?.has("forceSensitivity") && siteOf(actor) ? game.i18n.localize(`SAGA.DarkSite.${siteOf(actor)}`) : "");
  Hooks.on("preUpdateActor", (actor, changes, options) => {
    const spent = key => { const now = foundry.utils.getProperty(changes, `system.${key}.value`); return (now !== undefined) && (now < (actor._source.system[key]?.value ?? 0)); };
    // (A level's new points are not points spent.)
    if ( options.sagaTempted || foundry.utils.hasProperty(changes, "system.forcePoints.grantedLevel") || !lure(actor) ) return;
    const n = spent("destinyPoints") ? 2 : spent("forcePoints") ? 1 : 0;
    if ( n ) options.sagaTempts = n;
  });
  Hooks.on("updateActor", (actor, changes, options, userId) => {
    if ( !options.sagaTempts || (userId !== game.user.id) ) return;
    const n = options.sagaTempts, name = lure(actor);
    foundry.documents.ChatMessage.implementation.create({ speaker: speaker(actor), content: `<div class="saga-effect-card"><p><strong>${esc(name)}</strong>: ${esc(actor.effects.some(e => e.active && e.flags?.[ID]?.tempts) ? C("tempted", { name: actor.name }) : game.i18n.format("SAGA.DarkSite.price", { name: actor.name }))}</p>
      <button type="button" data-saga-tempted="dark">${esc(C("temptedDark", { n }))}</button><button type="button" data-saga-tempted="step">${esc(C("temptedStep", { n }))}</button></div>`, flags: { [ID]: { tempted: { actor: actor.uuid, n } } } });
  });
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const t = message.flags?.[ID]?.tempted;
    if ( !t ) return;
    const actor = fromUuidSync(t.actor);
    for ( const button of html.querySelectorAll("[data-saga-tempted]") ) {
      if ( t.done || !actor?.isOwner ) { button.disabled = true; continue; }
      button.addEventListener("click", async () => {
        const dark = button.dataset.sagaTempted === "dark", most = SAGA.conditionTrack.length - 1;
        await actor.update(dark ? { "system.darkSide": (actor.system.darkSide ?? 0) + t.n } : { "system.condition": Math.min(most, (actor._source.system.condition ?? 0) + t.n) }, { sagaTempted: true });
        if ( message.canUserModify(game.user, "update") ) await message.update({ [`flags.${ID}.tempted.done`]: true });
        for ( const b of html.querySelectorAll("[data-saga-tempted]") ) b.disabled = true;
        post(actor, C(dark ? "tookDark" : "tookStep", { name: actor.name, n: t.n }));
      });
    }
  });
}
