/**
 * Zones: a square marked on the map round whoever makes it, for one encounter, inside which its maker's side has an edge.
 * All of it is read from effects (see data/item.mjs):
 *   placesZone  how many squares a side; the button marks it. One for each maker: a new one takes the old one's place.
 *   endsZone    the button gives it up; what the effect gives goes to the allies inside, and its maker marks no other until
 *               the start of its next turn.
 *   inZone      what something of its maker's does there, by itself:
 *                 "start"       is given to each ally who starts a turn in it
 *                 "left"        the same; its modifiers say when they count (outside every zone of its side: "outsideZone")
 *                 "shields"     its amount goes on ranged attacks made from outside, by the other side, on whoever is in it
 *                 "secondWind"  its amount is added to a second wind an ally catches in it
 *                 "rough"       it is difficult ground for the other side (see ground.mjs)
 * The zone itself is a region of the scene. It must take in a square of its maker's own, shares none with the one it takes the
 * place of, and does not overlap another's: a player is refused, the GM is told and may go on.
 */
import { relay, onRelay } from "./relay.mjs";
import { effectData } from "./effects.mjs";
import { takeAction } from "./turn.mjs";
import { placeArea } from "./placement.mjs";
import { placeOf } from "./near.mjs";

const ID = "saga-edition";
const Z = (key, data) => game.i18n.format(`SAGA.Zone.${key}`, data ?? {});

/* -------------------------------------------- */
/*  Pure                                        */
/* -------------------------------------------- */

/** The square so many squares a side round a point, in pixels. */
export const zoneRect = (centre, side, grid) => ({ x: centre.x - (side * grid / 2), y: centre.y - (side * grid / 2), w: side * grid, h: side * grid });
/** Whether two spaces share any ground. (Edges that only touch share none.) */
export const overlaps = (a, b) => (a.x < b.x + b.w - 1) && (b.x < a.x + a.w - 1) && (a.y < b.y + b.h - 1) && (b.y < a.y + a.h - 1);
/** What is wrong with marking a zone here: "mustHold", "overlapsOwn", "overlapsOther" with whose it is, or null. */
export function wrongWith(rect, own, zones, owner) {
  if ( !overlaps(rect, own) ) return { key: "mustHold" };
  const hit = zones.filter(z => overlaps(rect, z.rect));
  if ( hit.some(z => z.owner === owner) ) return { key: "overlapsOwn" };
  return hit.length ? { key: "overlapsOther", owner: hit[0].owner } : null;
}

/* -------------------------------------------- */

const tokenOf = actor => actor?.token ?? actor?.getActiveTokens?.(false, true)[0] ?? null;
/** The zones of a scene: whose, on which side, and the ground they cover. */
function zonesOf(scene) {
  return (scene?.regions ?? []).filter(r => r.flags?.[ID]?.zone).map(r => { const s = r.shapes[0], z = r.flags[ID].zone; return { id: r.id, owner: z.owner, side: z.side, name: r.name, rect: { x: s.x, y: s.y, w: s.width, h: s.height } }; });
}
/** The zones a token stands in. */
const zonesAt = token => zonesOf(token?.parent).filter(z => overlaps(z.rect, placeOf(token)));
/** What a zone's maker has that works in it, of one kind: { item, def, index }. */
function worksOf(owner, kinds) {
  return [...(owner?.items ?? [])].filter(item => !owner.system.suspended?.has?.(item.id))
    .flatMap(item => [...(item.system.effects ?? [])].map((def, index) => ({ item, def, index })).filter(x => kinds.includes(x.def.inZone)));
}
const amountOf = (owner, { item, def }) => effectData(item, { ...def }, owner).flags[ID].modifiers.reduce((n, m) => n + (m.value ?? 0), 0);

/** Whether an attacker is outside every zone of its side, while there is one. */
export function outsideZones(token) {
  const mine = zonesOf(token?.parent).filter(z => z.side === token.disposition);
  return (mine.length > 0) && !mine.some(z => overlaps(z.rect, placeOf(token)));
}

/** The zones that are difficult ground for a token: those of the other side whose maker has made them so. */
globalThis.SAGA_roughZones = token => zonesOf(token?.parent).filter(z => (z.side !== token.disposition) && worksOf(fromUuidSync(z.owner), ["rough"]).length).map(z => z.rect);

/** What zones take off an attack from outside on somebody standing in one: { value, label }. The worst of one name counts. */
export function zoneNotes(from, target, when = []) {
  if ( !when.includes("ranged") || !from || !target ) return [];
  const names = new Map();
  for ( const z of zonesAt(target) ) {
    if ( (z.side === from.disposition) || overlaps(z.rect, placeOf(from)) ) continue;
    const owner = fromUuidSync(z.owner);
    for ( const x of worksOf(owner, ["shields"]) ) { const value = amountOf(owner, x); if ( value && !(names.get(x.item.name)?.value <= value) ) names.set(x.item.name, { value, label: x.item.name }); }
  }
  return [...names.values()];
}

/** What a second wind caught here gives besides: { n, notes }. */
export function secondWindIn(actor) {
  const token = tokenOf(actor), out = { n: 0, notes: [] };
  if ( !token?.parent ) return out;
  for ( const z of zonesAt(token) ) {
    if ( (z.side !== token.disposition) || (z.owner === actor.uuid) ) continue;
    const owner = fromUuidSync(z.owner);
    for ( const x of worksOf(owner, ["secondWind"]) ) { const n = amountOf(owner, x); if ( n > 0 ) { out.n += n; out.notes.push(Z("secondWind", { zone: x.item.name, n })); } }
  }
  return out;
}

/** Its effect put on tokens. The one the same thing gave before goes first: it is renewed, not added. */
async function give(owner, { item, def }, tokens) {
  for ( const t of tokens ) {
    const old = t.actor.effects.filter(e => (e.origin === item.uuid) && (e.flags?.[ID]?.fromActor === owner.uuid)).map(e => e.id);
    if ( old.length ) await relay("endEffects", { actor: t.actor.uuid, ids: old });
    await relay("applyEffects", { keep: true, tempHp: null, targets: [{ scene: t.parent.id, token: t.id, data: effectData(item, { ...def }, owner, { target: t.actor.uuid }), steps: 0 }] });
  }
}
const say = (actor, text) => foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), content: `<p>${foundry.utils.escapeHTML(text)}</p>` });

/** The button of an effect that marks a zone, or gives it up. */
export async function useZone(actor, item, index) {
  const def = item.system.effects[index], token = tokenOf(actor), scene = token?.parent, action = def.action || item.system.action;
  if ( !scene || !canvas?.ready || (canvas.scene !== scene) ) { ui.notifications.warn(Z("noToken", { name: actor.name })); return false; }
  const zones = zonesOf(scene), mine = zones.find(z => z.owner === actor.uuid);
  // Refused to a player; the GM is told and goes on.
  const stopped = (key, data = {}) => { ui.notifications.warn(Z(key, { name: actor.name, ...data })); return !game.user.isGM; };
  if ( def.endsZone ) {
    if ( !mine ) { ui.notifications.warn(Z("none", { name: actor.name })); return false; }
    if ( action && !(await takeAction(actor, action, { what: item.name })) ) return false;
    const inside = scene.tokens.filter(t => t.actor && (t !== token) && (t.disposition === token.disposition) && !t.actor.statuses?.has("dead") && overlaps(mine.rect, placeOf(t)));
    await relay("clearZone", { scene: scene.id, id: mine.id });
    if ( game.combat?.started ) await actor.setFlag(ID, "zoneWait", game.combat.id);
    if ( def.modifiers?.length ) await give(actor, { item, def }, inside);
    await say(actor, Z("ended", { name: actor.name }));
    return true;
  }
  const wait = actor.getFlag(ID, "zoneWait");
  if ( wait && (wait === game.combat?.id) && stopped("notYet") ) return false;
  const at = await placeArea({ kind: "square", radius: def.placesZone / 2, token, hint: Z("place", { name: item.name }) });
  if ( !at ) return false;
  const rect = zoneRect(at.centre, def.placesZone, scene.grid.size), wrong = wrongWith(rect, placeOf(token), zones, actor.uuid);
  if ( wrong && stopped(wrong.key, { other: wrong.owner ? (fromUuidSync(wrong.owner)?.name ?? "") : "" }) ) return false;
  if ( action && !(await takeAction(actor, action, { what: item.name })) ) return false;
  await relay("markZone", { scene: scene.id, rect, name: `${item.name} (${actor.name})`, owner: actor.uuid, side: token.disposition, combat: game.combat?.id ?? "", level: canvas.level?.id ?? "" });
  await say(actor, Z("placed", { name: actor.name, zone: item.name }));
  return true;
}

export function registerZones() {
  const gm = () => game.users.activeGM?.isSelf;
  onRelay("clearZone", ({ scene, id }) => { const s = game.scenes.get(scene); return s?.regions.has(id) ? s.deleteEmbeddedDocuments("Region", [id]) : null; });
  onRelay("markZone", async ({ scene: id, rect, name, owner, side, combat, level }) => {
    const scene = game.scenes.get(id);
    if ( !scene ) return;
    const old = zonesOf(scene).filter(z => z.owner === owner).map(z => z.id);
    if ( old.length ) await scene.deleteEmbeddedDocuments("Region", old);
    await scene.createEmbeddedDocuments("Region", [{ name, color: "#4a8fb0", visibility: CONST.REGION_VISIBILITY.ALWAYS, ...(level ? { levels: [level] } : {}),
      shapes: [{ type: "rectangle", x: rect.x, y: rect.y, width: rect.w, height: rect.h, rotation: 0 }], flags: { [ID]: { zone: { owner, side, combat } } } }]);
  });
  // A turn begins: whoever starts it in a zone of their side has what it gives; a maker who gave one up may mark another.
  Hooks.on("updateCombat", async (combat, changed) => {
    if ( !gm() || !combat.started || !(("turn" in changed) || ("round" in changed)) ) return;
    const token = combat.combatant?.token, actor = token?.actor;
    if ( !actor ) return;
    if ( actor.getFlag(ID, "zoneWait") ) await actor.unsetFlag(ID, "zoneWait");
    for ( const z of zonesAt(token) ) {
      const owner = fromUuidSync(z.owner);
      if ( !owner || (owner === actor) || (z.side !== token.disposition) ) continue;
      for ( const x of worksOf(owner, ["start", "left"]) ) await give(owner, x, [token]);
    }
  });
  // The fight is over, and its zones with it (one marked before it began, too).
  Hooks.on("deleteCombat", combat => {
    if ( !gm() ) return;
    for ( const scene of game.scenes ) { const gone = scene.regions.filter(r => { const z = r.flags?.[ID]?.zone; return z && (!z.combat || (z.combat === combat.id)); }).map(r => r.id); if ( gone.length ) scene.deleteEmbeddedDocuments("Region", gone); }
    for ( const c of combat.combatants ) if ( c.actor?.getFlag(ID, "zoneWait") ) c.actor.unsetFlag(ID, "zoneWait");
  });
}
