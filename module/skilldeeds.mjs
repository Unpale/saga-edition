/**
 * Things an effect does that have to do with skills, Initiative and what one character lends another: Initiative rolled
 * again, friends shaken out of their surprise, a Force power handed over, one more use of something. Each is a field of
 * the effect (data/item.mjs); deeds.mjs sends them here once their price is paid.
 */
import { SAGA } from "./config.mjs";
import { relay, onRelay } from "./relay.mjs";
import { evalFormula, formulaData } from "./formula.mjs";
import { squaresApart } from "./threat.mjs";
import { placeOf } from "./near.mjs";

const ID = "saga-edition";
const D = (key, data) => data ? game.i18n.format(`SAGA.Deed.${key}`, data) : game.i18n.localize(`SAGA.Deed.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const tokenOf = actor => actor?.token ?? actor?.getActiveTokens?.(false, true)[0] ?? null;
const post = (actor, text) => foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), content: `<p>${esc(text)}</p>` });

/** The fields of an effect done here. */
export const SKILL_DEEDS = ["rerollsInitiative", "wakesSurprised", "givesPower", "addsUse"];

/** Do whichever of them an effect says. */
export async function doSkillDeed(actor, item, def, other) {
  if ( def.rerollsInitiative ) return rerollInitiative(actor, def.rerollsInitiative, item.name);
  if ( def.wakesSurprised ) return wakeSurprised(actor, item, def);
  if ( def.givesPower ) return givePower(actor, item, def, other);
  if ( def.addsUse ) return addUse(actor, item);
}

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** The Initiative count after a second roll: the new one, or the better of the two. */
export const secondCount = (was, now, how) => (how === "better") ? Math.max(was, now) : now;

/** How badly hurt a creature is, for one who can tell: below half its hit points, at half of them, better off. */
export const woundsOf = ({ value = 0, max = 0 } = {}) => (max < 1) ? "none" : (value * 2 < max) ? "below" : (value * 2 === max) ? "half" : "over";

/** One more use of whatever is used once an encounter: what of an item changes, or null when nothing of it is counted that way. */
export function oneMoreUse(system, by = 1) {
  const out = {};
  if ( system.limit === "encounter" ) out["system.maxUses"] = Math.max(1, (system.maxUses ?? 1) + by);
  if ( (system.effects ?? []).some(e => e.uses && ((e.usesPer || "encounter") === "encounter")) )
    out["system.effects"] = system.effects.map(e => (e.uses && ((e.usesPer || "encounter") === "encounter")) ? { ...e, uses: (by > 0) ? `${e.uses} + ${by}` : String(e.uses).replace(new RegExp(` \\+ ${-by}$`), "") } : e);
  if ( (system.modifiers ?? []).some(m => m.per === "encounter") ) out["system.modifiers"] = system.modifiers.map(m => (m.per === "encounter") ? { ...m, max: Math.max(1, (m.max || 1) + by) } : m);
  return Object.keys(out).length ? out : null;
}

/* -------------------------------------------- */

/** A creature rolls Initiative again: now, or as the next round begins. */
export async function rerollInitiative(actor, how, why = "") {
  const { entryIn } = await import("./waiting.mjs"), entry = entryIn(actor);
  if ( !entry || (entry.initiative === null) ) return ui.notifications.warn(D("noOrder", { name: actor.name }));
  if ( how === "nextRound" ) { await relay("rollNextRound", { combat: entry.parent.id, entry: entry.id, why }); return post(actor, D("rollsNext", { name: actor.name })); }
  const roll = await new foundry.dice.Roll("1d20 + @mod", { mod: actor.system.skills?.initiative?.total ?? 0 }).evaluate(), count = secondCount(entry.initiative, roll.total, how);
  await roll.toMessage({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), flavor: esc(D("rollsAgain", { was: entry.initiative, now: count, why })) });
  if ( count !== entry.initiative ) await relay("setCount", { combat: entry.parent.id, counts: { [entry.id]: count } });
}

/** Friends who were surprised are not: so many, near enough, picked by the one who was not. */
async function wakeSurprised(actor, item, def) {
  const { entryIn } = await import("./waiting.mjs"), { nearTo } = await import("./triggers.mjs"), mine = entryIn(actor), combat = mine?.parent;
  if ( !combat?.getFlag(ID, "surprise") || (mine.getFlag(ID, "aware") === false) ) return ui.notifications.info(D("noSurprise"));
  const most = Math.max(1, Math.floor(evalFormula(def.wakesSurprised, formulaData({ system: actor.system, classes: actor.itemTypes.class ?? [], talents: actor.itemTypes.talent ?? [] }))));
  const near = nearTo(actor, def.within || 999, "allies").filter(t => entryIn(t.actor)?.getFlag(ID, "aware") === false);
  if ( !near.length ) return ui.notifications.info(D("noSurprise"));
  const { chooseSome } = await import("./features.mjs"), who = (near.length <= most) ? near : await chooseSome(near, most, item.name);
  if ( !who.length ) return;
  await relay("notSurprised", { combat: combat.id, entries: who.map(t => entryIn(t.actor).id) });
  return post(actor, D("woken", { name: actor.name, who: who.map(t => t.name).join(", ") }));
}

/** One use of a Force power changes hands: one of its user's goes to a friend, or one of a friend's comes to its user. */
async function givePower(actor, item, def, other) {
  // (Where the item links its user to one friend, it is that friend's.)
  const linked = (item.system.effects ?? []).some(e => e.markLimit > 0);
  if ( linked ) other = (tokenOf(actor)?.parent?.tokens ?? []).find(t => t.actor?.effects.some(e => e.active && (e.origin === item.uuid) && (e.flags?.[ID]?.applies === "target")))?.actor ?? null;
  else other ??= [...game.user.targets].find(t => t.actor && (t.actor !== actor))?.actor ?? null;
  if ( !other ) return ui.notifications.warn(D(linked ? "noLink" : "noFriend", { name: actor.name }));
  if ( !linked && def.within ) {
    const { nearTo } = await import("./triggers.mjs");
    if ( !nearTo(actor, def.within, "allies").some(t => t.actor === other) ) { ui.notifications.warn(D("tooFar", { name: other.name, n: def.within })); if ( !game.user.isGM ) return; }
  }
  if ( !linked && def.inSight && !(await import("./minddeeds.mjs")).mayReach(actor, item, { inSight: true }, [{ actor: other, document: tokenOf(other), name: other.name }]) ) return;
  if ( !other.system.skills?.useTheForce?.trained && (def.givesPower === "ally") && !linked ) return ui.notifications.warn(D("notTrainedForce", { name: other.name }));
  const from = (def.givesPower === "ally") ? actor : other, to = (from === actor) ? other : actor;
  const powers = (from.itemTypes.forcePower ?? []).filter(p => !p.system.spent && !p.flags?.[ID]?.lent);
  if ( !powers.length ) return ui.notifications.warn(D("noPowers", { name: from.name }));
  const { pickFrom } = await import("./picker.mjs"), got = await pickFrom(powers.map(p => ({ id: p.id, name: p.name, img: p.img, words: "" })), { title: item.name }), power = got ? from.items.get(got.id) : null;
  if ( !power ) return;
  await relay("lendPower", { to: to.uuid, from: power.uuid, keep: true, spends: true });
  return post(actor, D("powerGiven", { from: from.name, to: to.name, power: power.name }));
}

/** One owned talent or feat used once an encounter is chosen: it has one more use. The one chosen before loses its own. */
async function addUse(actor, item) {
  const had = item.getFlag(ID, "moreUse"), able = actor.items.filter(i => ["talent", "feat"].includes(i.type) && (i !== item) && oneMoreUse(i.system.toObject()));
  if ( !able.length ) return ui.notifications.warn(D("nothingCounted", { name: actor.name }));
  const { pickFrom } = await import("./picker.mjs"), got = await pickFrom(able.map(i => ({ id: i.id, name: i.name, img: i.img, words: "" })), { title: item.name });
  if ( !got || (got.id === had) ) return;
  const before = had ? actor.items.get(had) : null, chosen = actor.items.get(got.id);
  if ( before ) await before.update(oneMoreUse(before.system.toObject(), -1) ?? {});
  await chosen.update({ ...oneMoreUse(chosen.system.toObject()), "system.used": false });
  await item.setFlag(ID, "moreUse", chosen.id);
  return post(actor, D("oneMore", { name: actor.name, what: chosen.name }));
}

/** One skill of several, by name. */
export async function pickSkill(keys, title) {
  if ( !keys.length ) return "";
  const { pickFrom } = await import("./picker.mjs"), got = await pickFrom(keys.map(k => ({ id: k, name: game.i18n.localize(`SAGA.Skill.${k}`), img: "icons/svg/book.svg", words: "" })), { title });
  return got?.id ?? "";
}

/** What a success tells that is for its maker and the GM alone: sent to them, not put on the card. */
export const PRIVATE_SCANS = new Set(["profile"]);

/** What is learned of one creature: its level, classes, ability scores, Force Points and Destiny Points. */
export function profileLine(them, name = them.name) {
  const s = them.system ?? {}, classes = (them.itemTypes?.class ?? []).map(c => `${c.name} ${c.system.levels ?? 0}`).join(", ");
  const scores = Object.keys(SAGA.abilities).map(key => `${game.i18n.localize(`SAGA.AbilityAbbr.${key}`)} ${((key === "con") && s.noConstitution) ? "\u2013" : (s.abilities?.[key]?.value ?? "\u2013")}`).join(", ");
  return game.i18n.format(classes ? "SAGA.Scan.profile" : "SAGA.Scan.profileNoClass", { name, level: s.level ?? 0, classes, scores, force: s.forcePoints?.value ?? 0, destiny: s.destinyPoints?.value ?? 0 });
}

/** What a look round a fight tells its maker: a line for each creature in sight, near enough. (Of one creature: of each it was made on.) */
export function scanLines(actor, system, tokens = []) {
  if ( system.scan === "profile" ) return tokens.filter(t => t.actor && (t.actor !== actor)).map(t => profileLine(t.actor, t.name));
  const me = tokenOf(actor), S = (key, data) => game.i18n.format(`SAGA.Scan.${key}`, data);
  if ( !me?.object ) return [];
  const g = me.parent.grid.size, seen = t => !CONFIG.Canvas.polygonBackends.sight.testCollision(me.object.center, t.object.center, { type: "sight", mode: "any" });
  const them = me.parent.tokens.filter(t => (t !== me) && t.actor?.system?.hp && t.object && !t.hidden && (t.actor.type !== "vehicle") && !t.actor.statuses.has("dead") && (!system.scanWithin || (squaresApart(placeOf(me), placeOf(t), g) <= system.scanWithin)) && seen(t));
  if ( system.scan === "wounds" ) {
    const hurt = them.filter(t => ["below", "half"].includes(woundsOf(t.actor.system.hp)));
    return [hurt.length ? S("atHalf", { names: hurt.map(t => t.name).join(", ") }) : S("nobody", {})];
  }
  const living = them.filter(t => !t.actor.system.hasDroidSystems && !t.actor.system.noConstitution);
  return living.length ? living.map(t => S(woundsOf(t.actor.system.hp) === "below" ? "below" : "above", { name: t.name, step: game.i18n.localize(SAGA.conditionTrack[t.actor.system.condition ?? 0]?.label ?? "") })) : [S("nobodyLiving", {})];
}

/** The same of vehicles in sight, where there are any: a second check, of the skill the use names. */
export async function scanVehicles(actor, item) {
  const s = item.system, key = s.scanVehiclesSkill, skill = actor.system.skills?.[key], me = tokenOf(actor), S = (k, data) => game.i18n.format(`SAGA.Scan.${k}`, data);
  if ( !skill || !me?.object ) return [];
  const { clearBetween } = await import("./minddeeds.mjs"), craft = me.parent.tokens.filter(t => (t !== me) && t.object && !t.hidden && (t.actor?.type === "vehicle") && (t.actor.system.hp?.max > 0) && clearBetween(me, t));
  if ( !craft.length ) return [];
  const { promptCheck } = await import("./rolls.mjs"), rolled = await promptCheck(actor, { mod: skill.total, flavor: `${item.name}: ${game.i18n.localize(`SAGA.Skill.${key}`)}`, targets: [`skill.${key}`, "skill.all"], untrained: !skill.trained,
    use: { tags: [item.name], when: [], resolve: () => ({ fixed: [], notes: [], dc: { value: s.scanVehiclesDc, label: "" }, outcome: null, gains: null }) } });
  if ( !((rolled?.flags?.[ID]?.roll?.total ?? -Infinity) >= s.scanVehiclesDc) ) return [];
  const hurt = craft.filter(t => ["below", "half"].includes(woundsOf(t.actor.system.hp)));
  return [hurt.length ? S("craftAtHalf", { names: hurt.map(t => t.name).join(", ") }) : S("noCraft", {})];
}

/** Called once, at init. */
export function registerSkillDeeds() {
  onRelay("rollNextRound", ({ combat, entry, why }) => game.combats.get(combat)?.combatants.get(entry)?.setFlag(ID, "rollNext", why || "-"));
  onRelay("notSurprised", async ({ combat, entries }) => {
    const c = game.combats.get(combat);
    for ( const id of entries ) {
      const entry = c?.combatants.get(id);
      if ( !entry ) continue;
      await entry.setFlag(ID, "aware", true);
      if ( entry.actor?.statuses.has("flatFooted") ) await entry.actor.toggleStatusEffect("flatFooted", { active: false });
      if ( entry.initiative === null ) await c.rollInitiative([id]);
    }
  });
  // Those who must roll again do so as the round begins; the first of the new order acts first.
  Hooks.on("updateCombat", async (combat, changed, options) => {
    if ( !game.users.activeGM?.isSelf || !("round" in changed) || (options.direction === -1) ) return;
    const again = combat.combatants.filter(c => c.getFlag(ID, "rollNext"));
    if ( !again.length ) return;
    for ( const c of again ) { const why = c.getFlag(ID, "rollNext"); await c.unsetFlag(ID, "rollNext"); if ( c.actor ) await rerollInitiative(c.actor, "stands", (why === "-") ? "" : why); }
    if ( combat.turn ) await combat.update({ turn: 0 });
  });
}
