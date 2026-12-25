/**
 * What a dark side spirit does as a standard action (Jedi Academy Training Manual, Dark Side Spirits): go at once to any place it knows
 * where the dark side is present, and enter the body of a willing creature next to it that has a Dark Side Score.
 *
 * Both are effects of the template's trait with a field of their own: `travelsTo: "darkSite"` and `possesses`. `notWithRule` on an effect
 * names a rule that bars it (travel under Sever Force). In a body the spirit has that body's Strength, Dexterity and Constitution and none
 * of what its template gave it beside its Charisma: the trait's rules, immunities and lines are put aside and come back as it leaves. The
 * body's own creature takes no actions meanwhile. Leaving is ending the effect "in a body" on the spirit.
 */
import { SAGA } from "./config.mjs";
import { relay, onRelay } from "./relay.mjs";
import { squaresApart } from "./threat.mjs";
import { placeOf } from "./near.mjs";

const ID = "saga-edition";
const T = (key, data) => data ? game.i18n.format(`SAGA.Spirit.${key}`, data) : game.i18n.localize(`SAGA.Spirit.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const say = (actor, text) => foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), content: `<p>${esc(text)}</p>` });
const tokenOf = actor => actor?.token ?? actor?.getActiveTokens?.(false, true)?.[0] ?? null;

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** The places the dark side is present in: scenes marked as such, or with a region that is. `scenes`: { id, name, site, regions: [{ site, x, y }] }. */
export const darkPlaces = scenes => scenes.map(s => ({ id: s.id, name: s.name, site: [s.site, ...(s.regions ?? []).map(r => r.site)].filter(Boolean).sort((a, b) => (SAGA.darkSites[b] ?? 0) - (SAGA.darkSites[a] ?? 0))[0] ?? "",
  at: (s.regions ?? []).find(r => r.site) ?? null })).filter(p => p.site);

/** Why a spirit cannot enter a creature: "" when it can. */
export function possessRefusal({ distance = null, darkSide = 0, inBody = false, taken = false } = {}) {
  if ( inBody ) return "inBody";
  if ( taken ) return "taken";
  if ( (distance === null) || (distance > 1) ) return "notAdjacent";
  return (darkSide >= 1) ? "" : "noDarkSide";
}

/** What the spirit's stored abilities become in a body, and what they were: Strength, Dexterity and Constitution are the body's. */
export function bodyScores(own, body) {
  const keys = ["str", "dex", "con"];
  return { now: Object.fromEntries(keys.map(k => [k, body[k] ?? 10])), was: Object.fromEntries(keys.map(k => [k, own[k] ?? 10])) };
}

/* -------------------------------------------- */
/*  In the game                                 */
/* -------------------------------------------- */

const possessing = actor => actor?.effects?.find(e => e.flags?.[ID]?.possesses) ?? null;
/** Barred by a rule its effect names (Sever Force leaves its target "severed"). */
const barred = (actor, def) => def.notWithRule && actor.system.rules?.has(def.notWithRule);

/** Go to a place where the dark side is present: chosen from those the world has. */
export async function travel(actor, item, def) {
  if ( possessing(actor) ) return ui.notifications.warn(T("inBody", { name: actor.name }));
  if ( barred(actor, def) ) { ui.notifications.warn(T("barred", { name: actor.name, rule: game.i18n.localize(`SAGA.Rule.${def.notWithRule}`) })); if ( !game.user.isGM ) return; }
  const here = tokenOf(actor);
  const places = darkPlaces(game.scenes.map(s => ({ id: s.id, name: s.name, site: s.flags?.[ID]?.darkSite ?? "", regions: s.regions.map(r => ({ site: r.flags?.[ID]?.darkSite ?? "", id: r.id })) })));
  if ( !places.length ) return ui.notifications.warn(T("noPlace"));
  const { pickFrom } = await import("./picker.mjs");
  const got = await pickFrom(places.map(p => ({ id: p.id, name: p.name, img: game.scenes.get(p.id).thumb || "icons/svg/mystery-man.svg", words: game.i18n.localize(`SAGA.DarkSite.${p.site}`) })), { title: item.name });
  if ( !got ) return;
  const { takeAction } = await import("./turn.mjs");
  if ( def.action ) await takeAction(actor, def.action, { what: item.name });
  const place = places.find(p => p.id === got.id);
  await relay("spiritTravel", { actor: actor.uuid, token: here?.uuid ?? "", scene: place.id, region: place.at?.id ?? "" });
  return say(actor, T("travelled", { name: actor.name, place: place.name }));
}

/** Enter the body of the creature targeted. */
export async function possess(actor, item, def) {
  const mine = tokenOf(actor), aimed = [...game.user.targets].map(t => t.document).filter(t => t.actor && (t.actor !== actor));
  if ( aimed.length !== 1 ) return ui.notifications.warn(T("pickOne"));
  const them = aimed[0], body = them.actor;
  const why = possessRefusal({ distance: (mine && (mine.parent === them.parent)) ? squaresApart(placeOf(mine), placeOf(them), mine.parent.grid.size) : null,
    darkSide: body.system.darkSideTargeted ?? body.system.darkSide ?? 0, inBody: !!possessing(actor), taken: body.effects.some(e => e.flags?.[ID]?.possessedBy) });
  if ( why ) { ui.notifications.warn(T(`no.${why}`, { name: actor.name, other: them.name })); if ( !game.user.isGM || ["inBody", "taken"].includes(why) ) return; }
  if ( !(await foundry.applications.api.DialogV2.confirm({ window: { title: item.name }, rejectClose: false, content: `<p>${esc(T("willing", { other: them.name, name: actor.name }))}</p>` })) ) return;
  const { takeAction } = await import("./turn.mjs");
  if ( def.action ) await takeAction(actor, def.action, { what: item.name });
  return relay("spiritPossess", { actor: actor.uuid, trait: item.id, body: body.uuid, token: mine?.uuid ?? "", bodyToken: them.uuid });
}

/** Leave the body: everything put aside comes back, and the body's creature acts again. Run by the GM as the effect "in a body" ends. */
async function leave(effect) {
  const actor = effect.parent, f = effect.flags[ID], body = fromUuidSync(f.possesses), trait = actor.items.get(f.trait);
  await actor.update({ ...Object.fromEntries(Object.entries(f.was.scores).map(([k, v]) => [`system.abilities.${k}.value`, v])), "system.noConstitution": f.was.noConstitution });
  if ( trait ) await trait.update({ "system.rules": f.was.rules, "system.immune": f.was.immune, "system.modifiers": f.was.modifiers });
  for ( const e of (body?.effects ?? []).filter(x => x.flags?.[ID]?.possessedBy === actor.uuid) ) await e.delete();
  // (The body stands where the spirit took it; the spirit is beside it again.)
  const mine = f.token ? fromUuidSync(f.token) : null, theirs = f.bodyToken ? fromUuidSync(f.bodyToken) : null;
  if ( mine && theirs && (mine.parent === theirs.parent) ) await theirs.update({ x: mine.x, y: mine.y, hidden: false }, { animate: false, teleport: true });
  return say(actor, T("left", { name: actor.name, other: body?.name ?? "?" }));
}

export function registerSpirit() {
  onRelay("spiritTravel", async ({ actor: uuid, token, scene, region }) => {
    const actor = fromUuidSync(uuid), from = token ? fromUuidSync(token) : null, to = game.scenes.get(scene);
    if ( !actor || !to ) return false;
    const zone = region ? to.regions.get(region) : null, box = zone?.shapes?.[0], g = to.grid.size;
    // (Into the marked part of the map where there is one, else the middle of it.)
    const d = to.dimensions, x = Math.floor(((box?.x ?? (d.sceneX + d.sceneWidth / 2)) + ((box?.width ?? 0) / 2)) / g) * g, y = Math.floor(((box?.y ?? (d.sceneY + d.sceneHeight / 2)) + ((box?.height ?? 0) / 2)) / g) * g;
    const data = from ? { ...from.toObject(), x, y } : (await actor.getTokenDocument({ x, y })).toObject(); delete data._id;
    if ( from && (from.parent === to) ) return from.update({ x, y }, { animate: false, teleport: true });
    await to.createEmbeddedDocuments("Token", [data]);
    if ( from ) await from.delete();
    return true;
  });
  onRelay("spiritPossess", async ({ actor: uuid, trait: traitId, body: bodyUuid, token, bodyToken }) => {
    const actor = fromUuidSync(uuid), body = fromUuidSync(bodyUuid), trait = actor?.items.get(traitId);
    if ( !actor || !body || !trait || possessing(actor) ) return false;
    const own = Object.fromEntries(["str", "dex", "con"].map(k => [k, actor._source.system.abilities[k].value])), theirs = Object.fromEntries(["str", "dex", "con"].map(k => [k, body._source.system.abilities[k].value]));
    const scores = bodyScores(own, theirs), all = SAGA.actions.filter(a => a && (a !== "free"));
    await actor.createEmbeddedDocuments("ActiveEffect", [{ name: T("inBodyOf", { other: body.name }), img: trait.img, origin: trait.uuid,
      flags: { [ID]: { possesses: body.uuid, trait: trait.id, token, bodyToken, modifiers: [], rules: [],
        was: { scores: scores.was, noConstitution: !!actor._source.system.noConstitution, rules: [...(trait._source.system.rules ?? [])], immune: foundry.utils.deepClone(trait._source.system.immune ?? []), modifiers: foundry.utils.deepClone(trait._source.system.modifiers ?? []) } } } }]);
    await trait.update({ "system.rules": [], "system.immune": [], "system.modifiers": [] });
    await actor.update({ ...Object.fromEntries(Object.entries(scores.now).map(([k, v]) => [`system.abilities.${k}.value`, v])), "system.noConstitution": false });
    await body.createEmbeddedDocuments("ActiveEffect", [{ name: T("possessedBy", { name: actor.name }), img: trait.img, origin: trait.uuid, flags: { [ID]: { possessedBy: actor.uuid, blocksActions: all, modifiers: [], rules: [] } } }]);
    // (On the map the spirit is the body now: it stands where the body stood, and the body's own token is put away.)
    const mine = token ? fromUuidSync(token) : null, theirsAt = bodyToken ? fromUuidSync(bodyToken) : null;
    if ( mine && theirsAt && (mine.parent === theirsAt.parent) ) { await mine.update({ x: theirsAt.x, y: theirsAt.y }, { animate: false, teleport: true }); await theirsAt.update({ hidden: true }); }
    await say(actor, T("entered", { name: actor.name, other: body.name }));
    return true;
  });
  Hooks.on("deleteActiveEffect", (effect, options, userId) => { if ( (userId === game.user.id) && effect.flags?.[ID]?.possesses && (effect.parent instanceof foundry.documents.Actor) ) leave(effect); });
}
