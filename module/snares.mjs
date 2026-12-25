/**
 * Wires strung by hand across an opening (Tripwire): put down by whoever set the snare, noticed or not by whoever comes through, and what they do.
 *
 * One is a "wire" among the scene's consoles (module/dangers.mjs) with a `snare`: { actor, item, index: the effect that says what it does, dc: the
 * check it was hidden with, side: whose it is, watched: the tokens that saw it set, seen: those who know of it }. The kinds are its item's own
 * effects marked `snare`. A player's client asks and rolls; the GM's puts it down, and says who is caught.
 */

import { SAGA } from "./config.mjs";
import { sfx } from "./sounds.mjs";
import { relay, onRelay } from "./relay.mjs";
import { changeConsole, deleteConsole, pickPoint, toAll } from "./consoles.mjs";
import { spaceOf } from "./cover.mjs";

const ID = "saga-edition";
const D = (key, data) => data ? game.i18n.format(`SAGA.Danger.${key}`, data) : game.i18n.localize(`SAGA.Danger.${key}`);
const tokenOf = actor => actor?.token ?? actor?.getActiveTokens?.(false, true)[0] ?? null;

/** Which square of a way (their middles) holds the wire it goes across, or -1. Strung on the line between two, it is the further one; one that starts on the wire steps off it. Pure. */
export function crossedAt(path, a, b) {
  const side = (p, q, r) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  for ( let i = 1; i < path.length; i++ ) {
    const p = path[i - 1], q = path[i], from = side(a, b, p), to = side(a, b, q);
    if ( !from || (from * to > 0) ) continue;
    if ( side(p, q, a) * side(p, q, b) <= 0 ) return (from / (from - to) < 0.499) ? i - 1 : i;
  }
  return -1;
}

/** What has to be beaten to notice it: the check it was hidden with, less for one who watched it being set. */
export const noticeDc = (snare, id) => snare.dc - (snare.watched?.includes(id) ? SAGA.wire.watched : 0);

/** Its owner chooses the kind and where it goes, then hides it. */
export async function layWire(actor, item) {
  const kinds = (item.system.effects ?? []).map((def, index) => ({ def, index })).filter(k => k.def.snare), scene = canvas?.scene, token = tokenOf(actor), g = scene?.grid.size;
  if ( !kinds.length || !scene || !token || (token.parent !== scene) ) return;
  const which = await foundry.applications.api.DialogV2.wait({ window: { title: item.name }, classes: ["saga", "saga-roll-window"], rejectClose: false, content: `<p>${D("snareWhich")}</p>`,
    buttons: kinds.map(k => ({ action: String(k.index), label: k.def.label })) });
  const kind = kinds.find(k => String(k.index) === which);
  if ( !kind ) return;
  const space = spaceOf(token), away = p => Math.max(space.x - p.x, p.x - space.x - space.w, space.y - p.y, p.y - space.y - space.h, 0) / g;
  let a = null, b = null;
  while ( !b ) {
    a = await pickPoint(D(kind.def.blastOf ? "snareFromBlast" : "snareFrom", { name: token.name }));
    b = a ? await pickPoint(D("snareTo", { n: SAGA.wire.spans })) : null;
    if ( !b || (canvas.scene !== scene) ) return;
    const wrong = ((d => (Math.max(d.x, d.y) <= 1.3) ? Math.max(d.x, d.y) : d.x + d.y)({ x: Math.abs(a.x - b.x) / g, y: Math.abs(a.y - b.y) / g }) > SAGA.wire.spans + 0.3) ? D("snareFar", { n: SAGA.wire.spans }) : (Math.min(away(a), away(b)) > 1.3) ? D("snareBeside", { name: token.name }) : "";
    if ( wrong ) { ui.notifications.warn(wrong); if ( !game.user.isGM ) b = null; }
  }
  const { promptCheck } = await import("./rolls.mjs"), s = actor.system.skills.deception;
  const rolled = await promptCheck(actor, { mod: s.total + kind.def.hideBonus, flavor: `${game.i18n.localize("SAGA.Skill.deception")}: ${D("snareHide")}`, targets: ["skill.deception", "skill.all"], untrained: !s.trained,
    use: { tags: [item.name], resolve: () => ({ dc: null, notes: [], outcome: null, gains: null }) } });
  if ( !rolled ) return;
  // Enemies who had it in sight as it was set know what to look for.
  const clear = t => !CONFIG.Canvas.polygonBackends.sight.testCollision(token.object.center, t.object.center, { type: "sight", mode: "any" });
  const watched = scene.tokens.filter(t => t.actor && t.object && (t.disposition !== token.disposition) && !["blind", "unconscious", "dead"].some(x => t.actor.statuses.has(x)) && clear(t)).map(t => t.id);
  const round = p => ({ x: Math.round(p.x), y: Math.round(p.y) });
  return relay("snareLay", { scene: scene.id, wire: { ...round(a), to: round(b), name: `${item.name}: ${kind.def.label}`, level: token.level ?? null,
    snare: { actor: actor.uuid, item: item.id, index: kind.index, dc: rolled.flags?.[ID]?.roll?.total ?? 10, side: token.disposition, watched, seen: [], message: rolled.id } } });
}

/** Somebody's way goes across one: unseen, it catches them; seen, they may step over it. Its setter's own side was told where it is. */
export async function nearSnare(scene, wire, token, path) {
  const snare = wire.snare, at = crossedAt(path, wire, wire.to);
  if ( (at < 0) || (token.disposition === snare.side) || token.actor.statuses?.has("dead") ) return;
  const g = scene.grid.size, here = { x: path[at].x - token.width * g / 2, y: path[at].y - token.height * g / 2 };
  if ( !snare.seen.includes(token.id) ) {
    const roll = await new foundry.dice.Roll("1d20 + @b", { b: token.actor.system.skills?.perception?.total ?? 0 }).evaluate();
    // (Its hiding raised afterwards by a Force Point counts.)
    const dc = noticeDc({ ...snare, dc: Math.max(snare.dc, game.messages.get(snare.message)?.flags?.[ID]?.roll?.total ?? 0) }, token.id);
    if ( roll.total < dc ) return spring(scene, wire, token, here);
    await changeConsole(scene, wire.id, c => { c.snare.seen = [...c.snare.seen, token.id]; if ( token.actor.hasPlayerOwner ) c.found = true; });
  }
  stoodAt.set(`${wire.id}|${token.id}`, here);
  return (await import("./dangers.mjs")).askSnare(scene, wire, token);
}
/** Where each of those asked would fall. */
const stoodAt = new Map();

/** It is walked into: its victim lies in that square, done for the turn, and takes what the wire's kind gives. */
export async function spring(scene, wire, token, at = null) {
  if ( !wire || wire.broken || !token?.actor ) return;
  const snare = wire.snare, actor = fromUuidSync(snare.actor), item = actor?.items.get(snare.item), def = item?.system.effects?.[snare.index], key = `${wire.id}|${token.id}`;
  at ??= stoodAt.get(key); stoodAt.delete(key);
  await deleteConsole(scene, wire.id);
  sfx("trap", { scene });
  await toAll(D("snared", { name: token.name }), D("snareTitle"));
  if ( !def ) return;
  if ( def.blastOf ) return blast(scene, wire, token, def);
  if ( at ) await relay("pushToken", { uuid: token.uuid, ...at });
  const { useEffect } = await import("./effects.mjs"), { aimAt } = await import("./triggers.mjs");
  await useEffect(actor, item, snare.index, { free: true, tokens: [{ ...aimAt(token.actor), document: token, id: token.id }] });
  // (Its turn is over. Tripped in somebody else's, it had no actions to lose.)
  if ( game.combat?.started && (game.combat.combatant?.token === token) ) await token.actor.createEmbeddedDocuments("ActiveEffect", [{ name: wire.name, img: item.img, description: def.text ?? "", duration: { value: 0, units: "rounds", expiry: "turnEnd" },
    flags: { [ID]: { of: item.name, fromActor: actor.uuid, applies: "target", rules: [], modifiers: [], blocksActions: ["standard", "move", "swift"] } } }]);
}

/** A charge on the end of the wire: whoever tripped it is hit for certain, those around it by its attack roll. */
async function blast(scene, wire, token, def) {
  const low = def.blastOf.trim().toLowerCase(), pack = game.packs.get(`${ID}.weapons`), entry = pack?.index.find(e => e.name.toLowerCase() === low), like = entry ? (await pack.getDocument(entry._id)).system : null;
  if ( !like ) return;
  const { hazardAttack } = await import("./hazards.mjs"), { flash } = await import("./explosives.mjs"), g = scene.grid.size, corner = { x: Math.round(wire.x / g) * g, y: Math.round(wire.y / g) * g };
  if ( scene === canvas?.scene ) flash({ ...corner, size: like.areaRadius + 1 });
  return hazardAttack({ name: wire.name, img: entry.img, uuid: "", owner: "", ownerName: "", system: { cl: 0, attack: SAGA.wire.attack, defense: "reflex", damage: like.damage, damageType: like.damageType, halfOnMiss: true, area: "burst", areaRadius: like.areaRadius,
    steps: 0, skills: [], kinds: [], statuses: [], modifiers: [], recurrence: "", special: "" } }, { at: { scene, level: wire.level ?? "", area: { kind: "burst", radius: like.areaRadius, centre: corner }, also: token.id, sure: token.id } });
}

/** Its owner takes it down again. */
export async function takeDown(scene, wire) {
  const go = await foundry.applications.api.DialogV2.wait({ window: { title: wire.name }, classes: ["saga", "saga-roll-window"], position: { width: 380 }, rejectClose: false, content: `<p>${D("snareIs")}</p>`,
    buttons: [{ action: "go", label: D("snareDown"), icon: "fa-solid fa-hand" }] });
  return go ? relay("snareTake", { scene: scene.id, id: wire.id }) : null;
}

/** Called at init. */
export function registerSnares() {
  onRelay("snareLay", async ({ scene: sid, wire }, user) => {
    const scene = game.scenes.get(sid), actor = await fromUuid(wire.snare.actor), id = foundry.utils.randomID();
    if ( !scene || !actor?.testUserPermission(user, "OWNER") ) return false;
    await scene.update({ [`flags.${ID}.consoles.${id}`]: { id, kind: "wire", sets: "tell", beams: 0, found: !!actor.hasPlayerOwner, anyone: true, hurt: 0, broken: "", ...wire } });
    if ( actor.hasPlayerOwner ) await toAll(D("snareSet", { name: actor.name }), D("snareTitle"));
    return true;
  });
  onRelay("snareTake", async ({ scene: sid, id }, user) => {
    const scene = game.scenes.get(sid), snare = scene?.flags?.[ID]?.consoles?.[id]?.snare;
    if ( !snare || !(await fromUuid(snare.actor))?.testUserPermission(user, "OWNER") ) return false;
    await deleteConsole(scene, id);
    return true;
  });
}
