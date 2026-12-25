/**
 * The air a species is made for.
 *
 *     Some species need gear among others: a Kel Dor "suffers limitations outside its native atmosphere" (blind without goggles,
 *     suffocating without an antiox breath mask), a Skakoan without its pressure suit "takes 1d6 points of damage each round and
 *     begins to suffocate", and so a Gand, an Ubese and a Defel away from home. What each is without its gear is worngear.mjs: an
 *     effect on the creature for each thing it lacks. This file decides where that need holds at all, and adds what the rule adds:
 *
 *       - A species names its home in `nativeWorld`. In a scene on that world (the scene's "On which world", galaxy.mjs) that is
 *         not sealed off from the world's air, or in any scene the GM marks as having air for every species (the scene's flag
 *         `nativeAir`: a Kel Dor dwelling's tanks, a suit locker, a story's convenience), the effects are switched off; elsewhere
 *         they are switched on again. The creature's player is told which, and why.
 *       - A species' `unsuitedDamage` (dice) is dealt to it at the start of each of its turns while it cannot breathe for want of
 *         its gear: put on that effect as its damage by the turn, which triggers.mjs deals like any other.
 *
 * Done by the GM's client, whenever such an effect appears, a token is put on a scene, or a scene's world or air is changed.
 */
import { stateNow, worldOf } from "./galaxy.mjs";

const ID = "saga-edition";
const A = (key, data) => data ? game.i18n.format(`SAGA.NativeAir.${key}`, data) : game.i18n.localize(`SAGA.NativeAir.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** A world's name as it is compared: "Af'El" and "af el" are one. */
export const worldKey = text => String(text ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "");

/**
 * Whether a creature needs none of its special gear in a scene.
 * @param {string[]} natives   The home worlds of its species (those that name one)
 * @param {object} scene       { nativeAir: the GM's switch, sealed: sealed off from the world's air, world: { name, known } | null }
 * @returns {""|"scene"|"world"}  why it needs none, or "" when it needs it
 */
export function breathesFreely(natives, { nativeAir = false, sealed = false, world = null } = {}) {
  if ( nativeAir ) return "scene";
  const here = world ? [worldKey(world.name), worldKey(world.known)].filter(Boolean) : [];
  return (!sealed && natives.some(n => worldKey(n) && here.includes(worldKey(n)))) ? "world" : "";
}

/** The dice a creature takes each turn without its gear: its species' own, the first that names any. */
export const unsuitedDice = species => species.map(s => String(s.unsuitedDamage ?? "").trim()).find(Boolean) ?? "";

/** Whether gear made for one species is on somebody of another: its name, the wearer's species names. */
export const notMadeFor = (madeFor, species) => !!worldKey(madeFor) && !species.some(name => worldKey(name) === worldKey(madeFor));

/* -------------------------------------------- */

/** Gear made for one species, given to or put on somebody of another: said once to their player and the GM. Nothing else comes of it. */
async function warnNotFor(item) {
  const actor = item.parent, made = item.system?.madeFor;
  if ( !made || !(actor instanceof foundry.documents.Actor) || !notMadeFor(made, (actor.itemTypes?.species ?? []).map(s => s.name)) ) return;
  const to = game.users.filter(u => u.isGM || actor.testUserPermission(u, "OWNER")).map(u => u.id);
  return foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), whisper: to, content: `<p>${esc(A("notFor", { item: item.name, species: made, name: actor.name }))}</p>` });
}

/** The scene a creature is in: the one of a fight it is in, the active one if it stands there, else any it stands in. */
function sceneOf(actor) {
  if ( actor.token?.parent ) return actor.token.parent;
  const has = scene => scene?.tokens.some(t => t.actorId === actor.id);
  const fight = game.combats.find(c => c.started && c.combatants.some(k => k.actorId === actor.id))?.scene;
  return [fight, game.scenes.active, ...game.scenes].find(has) ?? null;
}

/** What a scene is, for this. */
export const sceneAir = scene => { const f = scene?.flags?.[ID] ?? {}; return { nativeAir: !!f.nativeAir, sealed: !!f.sealed, world: f.world ? worldOf(stateNow(), f.world) : null }; };

/** Put a creature's effects for missing gear in line with where it is. */
export async function settleAir(actor, { quiet = false } = {}) {
  const missing = actor?.effects?.filter(e => e.flags?.[ID]?.missing) ?? [];
  if ( !missing.length ) return null;
  const species = (actor.itemTypes?.species ?? []).map(s => s.system), scene = sceneOf(actor);
  const why = scene ? breathesFreely(species.map(s => s.nativeWorld).filter(Boolean), sceneAir(scene)) : "";
  const dice = unsuitedDice(species), changes = [];
  for ( const e of missing ) {
    const f = e.flags[ID], change = {};
    if ( e.disabled !== !!why ) change.disabled = !!why;
    // (Only what stops its breath hurts it besides.)
    const want = (f.suffocates && dice) ? dice : "";
    if ( (f.turnDamage ?? "") !== want ) Object.assign(change, { [`flags.${ID}.turnDamage`]: want, [`flags.${ID}.turnWhen`]: "start", [`flags.${ID}.turnDamageType`]: "none" });
    if ( Object.keys(change).length ) changes.push({ _id: e.id, ...change });
  }
  if ( !changes.length ) return why;
  const turned = changes.some(c => "disabled" in c);
  await actor.updateEmbeddedDocuments("ActiveEffect", changes);
  if ( turned && !quiet ) {
    const gear = missing.map(e => e.flags[ID].missing).join(", ");
    const text = (why === "world") ? A("homeWorld", { name: actor.name, world: sceneAir(scene).world?.name ?? "", gear }) : (why === "scene") ? A("homeScene", { name: actor.name, scene: scene.name, gear }) : A("needs", { name: actor.name, gear });
    const to = game.users.filter(u => u.isGM || actor.testUserPermission(u, "OWNER")).map(u => u.id);
    await foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), whisper: to, content: `<p>${esc(text)}</p>` });
  }
  return why;
}

/** Called once, at init. */
export function registerNativeAir() {
  // (By whoever gave it or put it on.)
  Hooks.on("createItem", (item, options, userId) => { if ( userId === game.user.id ) warnNotFor(item); });
  Hooks.on("updateItem", (item, changed, options, userId) => { if ( (userId === game.user.id) && (changed.system?.carry === "worn") ) warnNotFor(item); });
  const gm = () => !!game.users.activeGM?.isSelf;
  const all = async scene => { for ( const actor of new Set(scene.tokens.map(t => t.actor).filter(Boolean)) ) await settleAir(actor); };
  Hooks.on("createActiveEffect", effect => { if ( gm() && effect.flags?.[ID]?.missing && (effect.parent instanceof foundry.documents.Actor) ) settleAir(effect.parent); });
  Hooks.on("createToken", token => { if ( gm() && token.actor ) settleAir(token.actor); });
  Hooks.on("deleteToken", token => { if ( gm() && token.actor ) settleAir(token.actor); });
  Hooks.on("updateScene", (scene, changed) => { const f = changed.flags?.[ID]; if ( gm() && (("active" in changed) || (f && ["nativeAir", "sealed", "world"].some(k => k in f))) ) all(scene); });
  Hooks.on("combatStart", combat => { if ( gm() ) for ( const c of combat.combatants ) if ( c.actor ) settleAir(c.actor); });
  // The GM's switch, where the scene is set up: beside its world.
  Hooks.on("renderSceneConfig", (app, html) => setTimeout(() => {
    const root = (html instanceof HTMLElement) ? html : html?.[0], scene = app.document;
    const home = root?.querySelector(".saga-scene-world") ?? root?.querySelector(".saga-scene-gravity");
    if ( !home || root.querySelector(".saga-scene-air") ) return;
    const row = document.createElement("div");
    row.className = "form-group saga-scene-air";
    row.innerHTML = `<label>${esc(A("scene.label"))}</label><div class="form-fields"><input type="checkbox" name="flags.${ID}.nativeAir"${scene.flags?.[ID]?.nativeAir ? " checked" : ""}></div><p class="hint">${esc(A("scene.hint"))}</p>`;
    home.append(row);
  }, 60));
}
