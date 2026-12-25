/**
 * An item as the target of an attack: something a creature holds, wears or carries, or something lying unattended.
 *
 *     Attacking an object: it has damage reduction, hit points and a damage threshold (upgrades.mjs objectStats, by its size; a weapon's
 *     own). At 0 hit points it is disabled; if the damage that brings it there also reaches its threshold it is destroyed. Damage of one
 *     attack that reaches the threshold moves it a step down the condition track, and five steps disable it. A lightsaber ignores its
 *     damage reduction. An unattended object has Reflex Defense 5 + its size modifier; one held, carried or worn has 10 + its size
 *     modifier + the Reflex Defense of whoever has it, not counting an armor or natural armor bonus.
 *     Repair (Mechanics, trained, a tool kit, an hour, DC 20): an object regains 1d8 hit points and its steps are gone.
 *
 * It goes the road walls and consoles go (objects.mjs): the item is a kind of thing, a hidden stand-in token on its holder's square is
 * what is targeted, and damage dealt to the stand-in comes here. What it has taken is kept on the item (its flag `object`: taken, steps,
 * destroyed); disabled, it is "not working" (`system.broken`): a weapon does not attack, armor gives nothing, a device's Use is refused.
 * The attack window offers what on the target can be attacked (rolls.mjs calls partFieldset and aimAt).
 */

import { SAGA } from "./config.mjs";
import { relay } from "./relay.mjs";

const ID = "saga-edition";
const I = (key, data) => data ? game.i18n.format(`SAGA.ItemTarget.${key}`, data) : game.i18n.localize(`SAGA.ItemTarget.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const TYPES = ["weapon", "armor", "equipment"];

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/**
 * The Reflex Defense of an item.
 * @param {object} o
 * @param {string} o.size        The item's size
 * @param {boolean} o.unattended Nobody has it
 * @param {object} o.holder      { reflex, armor, natural }: the holder's Reflex Defense and what of it is armor and natural armor
 */
export function itemReflex({ size = "medium", unattended = false, holder = {} } = {}, R = SAGA.objects.reflex, sizes = SAGA.sizes) {
  const mod = sizes[size]?.reflex ?? 0;
  if ( unattended ) return R.unattended + mod;
  return R.held + mod + Math.max(0, (holder.reflex ?? 10) - (holder.armor ?? 0) - (holder.natural ?? 0));
}

/** How an item is had: held, worn, carried, or unattended (dropped, or on something that is no creature). Empty: it cannot be reached. */
export function hadAs(s = {}, type = "", { loose = false } = {}) {
  if ( loose || (s.carry === "dropped") ) return "unattended";
  if ( s.container ) return "";
  if ( s.carry === "held" ) return "held";
  if ( (s.carry === "worn") || ((type === "armor") && s.equipped) ) return "worn";
  return ["carried", "dragged", undefined, ""].includes(s.carry) ? "carried" : "";
}

/** What an item has taken: { taken, steps, destroyed }. */
export const hurtOf = flags => ({ taken: flags?.[ID]?.object?.taken ?? 0, steps: flags?.[ID]?.object?.steps ?? 0, destroyed: !!flags?.[ID]?.object?.destroyed });

/** An item's figures as an object, or null when it has none (no size: a natural weapon, a thing with no body). */
export const statsOf = s => ((s?.objectHp ?? 0) > 0) ? { dr: s.objectDr ?? 0, hp: s.objectHp, threshold: s.objectThreshold ?? 0, breakDc: s.objectBreak ?? 0 } : null;

/** What a repair gives back: so many hit points, the steps gone, and whether it works again. */
export function mended({ taken = 0 }, back, hp) {
  const now = Math.max(0, Math.min(taken, hp) - Math.max(0, back));
  return { taken: now, steps: 0, works: now < hp };
}

/* -------------------------------------------- */
/*  The kind of thing                           */
/* -------------------------------------------- */

const itemOf = thing => { try { return fromUuidSync(thing?.id ?? ""); } catch { return null; } };
const holderToken = item => item?.parent?.token ?? item?.parent?.getActiveTokens?.(false, true)?.find(t => t.parent === canvas?.scene) ?? item?.parent?.getActiveTokens?.(false, true)?.[0] ?? null;
/** Whether whoever has it holds nothing any more (the dead): everything on them is unattended. */
const loose = actor => !!actor?.statuses?.has?.("dead");

/** What it is called to everyone: whose it is and its name. */
const called = item => (item.parent && (hadAs(item.system, item.type, { loose: loose(item.parent) }) !== "unattended")) ? I("of", { name: item.parent.token?.name ?? item.parent.name, item: item.name }) : item.name;

/** The Reflex Defense of the item a stand-in stands for. */
export function reflexOf(thing) {
  const item = itemOf(thing), actor = item?.parent, d = actor?.system?.defenses?.reflex;
  if ( !item ) return SAGA.objects.reflex.unattended;
  return itemReflex({ size: item.system.size || item.system.fit || "medium", unattended: !actor || (hadAs(item.system, item.type, { loose: loose(actor) }) === "unattended"),
    holder: { reflex: d?.total ?? 10, armor: d?.armor ?? 0, natural: d?.naturalArmor ?? 0 } });
}

/** The entry of THINGS in objects.mjs. */
export const itemThing = {
  // (Nothing on the map to click: it is chosen in the attack window.)
  at: () => null,
  box: true,
  noKeep: true,
  /** A box round whoever has it. */
  line(scene, thing) {
    const t = holderToken(itemOf(thing));
    if ( !t || (t.parent !== scene) ) return [];
    const g = scene.grid.size, x = t.x, y = t.y, w = t.width * g, h = t.height * g, p = [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]].map(([px, py]) => ({ x: px, y: py }));
    return p.slice(0, 4).map((a, i) => ({ a, b: p[i + 1] }));
  },
  name: (scene, thing) => { const item = itemOf(thing); return (item && !hurtOf(item.flags).destroyed && statsOf(item.system)) ? called(item) : ""; },
  state(scene, thing) {
    const item = itemOf(thing), stats = statsOf(item?.system), h = hurtOf(item?.flags);
    return (stats && !h.destroyed) ? { stats, taken: h.taken, steps: h.steps } : null;
  },
  /** What is said of a blow: its name stands as it is, a name being no common word. */
  outcome(scene, thing, r) { const item = itemOf(thing), name = item ? called(item) : ""; return I(r.destroyed ? "destroyed" : r.down ? "disabled" : r.dealt ? "takes" : "holds", { name, dealt: r.dealt }); },
  async set(scene, thing, now) {
    const item = itemOf(thing);
    if ( !item ) return;
    const was = hurtOf(item.flags), destroyed = !!now.destroyed, down = !!now.down || destroyed, hp = statsOf(item.system)?.hp ?? Infinity;
    // (It has no fewer than no hit points.)
    await item.update({ [`flags.${ID}.object`]: { taken: Math.min(hp, Math.max(now.taken ?? 0, was.taken)), steps: Math.max(now.steps ?? 0, was.steps), destroyed }, ...(down ? { "system.broken": true } : {}),
      // (Switched on, it is so no more.)
      ...((down && item.system.active) ? { "system.active": false } : {}) });
  }
};

/* -------------------------------------------- */
/*  In the attack window                        */
/* -------------------------------------------- */

/** The things of a creature's that an attack may be made on, as the user may know them: [{ id, name, how }]. */
export function attackable(actor, user = game.user) {
  if ( !actor?.items ) return [];
  const all = user.isGM || actor.testUserPermission?.(user, "OBSERVER"), bare = loose(actor);
  return TYPES.flatMap(type => actor.itemTypes?.[type] ?? []).filter(i => !i.system.natural && statsOf(i.system) && !hurtOf(i.flags).destroyed && ((i.system.quantity ?? 1) > 0))
    .map(i => ({ id: i.id, name: i.name, how: hadAs(i.system, i.type, { loose: bare }) }))
    // (What somebody merely carries is not in plain sight: only whoever may look at their sheet is offered it.)
    .filter(x => x.how && (all || (x.how !== "carried"))).sort((a, b) => a.name.localeCompare(b.name));
}

/** The one creature targeted, and the item of its that is targeted now (a stand-in of an item stands for its holder). */
export function aimedHolder() {
  if ( game.user.targets.size !== 1 ) return null;
  const token = [...game.user.targets][0], thing = token.document.flags?.[ID]?.thing;
  if ( !thing ) return token.actor ? { token: token.document, actor: token.actor, item: "" } : null;
  if ( thing.kind !== "item" ) return null;
  const item = itemOf(thing), t = holderToken(item);
  return (item?.parent && t) ? { token: t, actor: item.parent, item: item.id } : null;
}

/** The choice of what on the target is attacked: the creature, or one of its things, by how it has them. Nothing when it has nothing to attack. */
export function partSelect() {
  const aim = aimedHolder(), list = aim ? attackable(aim.actor) : [];
  if ( !list.length ) return "";
  const groups = ["held", "worn", "carried", "unattended"].map(how => ({ how, rows: list.filter(x => x.how === how) })).filter(g => g.rows.length);
  return `<select name="part"><option value=""${aim.item ? "" : " selected"}>${esc(aim.token.name)}</option>
    ${groups.map(g => `<optgroup label="${esc(I(`how.${g.how}`))}">${g.rows.map(x => `<option value="${esc(x.id)}"${x.id === aim.item ? " selected" : ""}>${esc(x.name)}</option>`).join("")}</optgroup>`).join("")}</select>`;
}

/** The same as a line of a plain roll window. */
export function partFieldset() {
  const select = partSelect();
  return select ? `<div class="form-group saga-attack-part"><label>${esc(I("attack"))}</label><div class="form-fields">${select}</div></div>` : "";
}

/**
 * Aim at what the window said: the creature itself (""), or an item of its, for which a stand-in is put on its square and targeted.
 * @returns {Promise<boolean>} false: it could not be done, and the attack is off
 */
export async function aimAt(part = "") {
  const aim = aimedHolder();
  if ( !aim || ((part ?? "") === aim.item) ) return true;
  if ( !part ) { canvas.tokens.setTargets([aim.token.id], { mode: "replace" }); return true; }
  const item = aim.actor.items.get(part);
  if ( !item ) return false;
  const id = await relay("standIn", { scene: aim.token.parent.id, thing: { kind: "item", id: item.uuid, i: 0 }, x: aim.token.x, y: aim.token.y, level: aim.token.level ?? null });
  for ( let n = 0; (typeof id === "string") && !canvas.tokens.get(id) && (n < 40); n++ ) await new Promise(r => setTimeout(r, 50));
  if ( (typeof id !== "string") || !canvas.tokens.get(id) ) { ui.notifications.warn(I("noAim", { item: item.name })); return false; }
  canvas.tokens.setTargets([id], { mode: "replace" });
  // (The figures of what stands for it are its own from the first.)
  canvas.tokens.get(id).actor?.reset?.();
  return true;
}

/* -------------------------------------------- */
/*  Repair                                      */
/* -------------------------------------------- */

/** A line for an item's row: destroyed, or how much it has taken. Empty: it is whole. */
export function objectNote(item) {
  const h = hurtOf(item?.flags), stats = statsOf(item?.system);
  if ( h.destroyed ) return I("rowDestroyed");
  return (stats && ((h.taken > 0) || (h.steps > 0))) ? I("rowHurt", { left: Math.max(0, stats.hp - h.taken), hp: stats.hp }) : "";
}

/** Whether an item has damage a repair would mend. */
export const mendable = item => { const h = hurtOf(item?.flags); return !h.destroyed && ((h.taken > 0) || (h.steps > 0)); };

/** Repair an item: the Mechanics use, and what its success gives back. The GM may put it right at once. */
export async function repairItem(actor, item) {
  const h = hurtOf(item.flags), stats = statsOf(item.system);
  if ( h.destroyed ) return void ui.notifications.warn(I("pastRepair", { item: item.name }));
  if ( !stats || !mendable(item) ) return;
  const { findUse, rollUse } = await import("./skilluse.mjs"), use = findUse(SAGA.objects.repair.use, actor);
  if ( !use ) return void ui.notifications.warn(I("noRepair", { name: actor.name }));
  const { promptCheck } = await import("./rolls.mjs"), dc = use.dc || SAGA.objects.repair.dc;
  const message = await rollUse(actor, use.skills?.[0] ?? "mechanics", use, { prompt: promptCheck });
  const total = message?.flags?.[ID]?.roll?.total;
  if ( !Number.isFinite(total) || (total < dc) ) return;
  const roll = await new foundry.dice.Roll(SAGA.objects.repair.heals).evaluate(), now = mended(h, roll.total, stats.hp);
  await item.update({ [`flags.${ID}.object`]: { taken: now.taken, steps: 0, destroyed: false }, ...((now.works && item.system.broken && !item.system.pendingStrip) ? { "system.broken": false } : {}) });
  return roll.toMessage({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), flavor: esc(I(now.works ? "repaired" : "repairedStill", { item: item.name, left: stats.hp - now.taken, hp: stats.hp })) });
}

/* -------------------------------------------- */

/** Called once, at init (from objects.mjs): what stands for an item goes where its holder goes. Done by the GM's client. */
export function registerItemTargets() {
  Hooks.on("updateToken", async (doc, changed) => {
    if ( !game.users.activeGM?.isSelf || !(("x" in changed) || ("y" in changed)) || doc.flags?.[ID]?.thing || !doc.actor ) return;
    const with_ = doc.parent.tokens.filter(t => { const thing = t.flags?.[ID]?.thing; return (thing?.kind === "item") && (itemOf(thing)?.parent === doc.actor); });
    if ( with_.length ) await doc.parent.updateEmbeddedDocuments("Token", with_.map(t => ({ _id: t.id, x: doc.x, y: doc.y })), { animate: false });
  });
}
