/**
 * Devices put down on the map from a piece of gear's Use, and taken down again.
 *
 * A device is a Region flagged `device` ({ hazard, holds, text, item, by, strip, lingers, offAt }): what crossing its edge
 * does and whom it holds is module/hazards.mjs. Here: putting one down (a square of `placeSide`, or a strip `placeWide`
 * squares wide laid from one point toward another, up to `placeLong` squares: a plasma bridge), and the same Use again
 * on one that stands, which takes it down. Whoever a device held is let go. A strip that `lingers` stays so many rounds
 * after it is switched off (it can be switched back on meanwhile); when it goes, whoever stands on it falls.
 *
 * Everything a device does comes from the effect's own fields; nothing here knows any item.
 */

import { relay, onRelay } from "./relay.mjs";

const ID = "saga-edition";
const V = (key, data) => data ? game.i18n.format(`SAGA.Device.${key}`, data) : game.i18n.localize(`SAGA.Device.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));

/* -------------------------------------------- */
/*  Pure                                        */
/* -------------------------------------------- */

/**
 * The four corners of a strip laid from a toward b: `wide` squares across, as long as the two points are apart and no
 * longer than `long` squares. Null: the points are the same.
 * @returns {number[]|null} x and y of each corner in turn, as a Region's polygon takes them
 */
export function stripCorners(a, b, wide, long, size) {
  const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
  if ( !(d > 0) ) return null;
  const len = Math.min(d, long * size), ux = dx / d, uy = dy / d, hw = wide * size / 2, px = -uy * hw, py = ux * hw;
  const ex = a.x + (ux * len), ey = a.y + (uy * len);
  return [a.x + px, a.y + py, ex + px, ey + py, ex - px, ey - py, a.x - px, a.y - py].map(n => Math.round(n));
}

/** Whether a point lies inside a polygon given as x and y in turn. */
export function inPolygon(points, p) {
  let inside = false;
  for ( let i = 0, n = points.length / 2, j = n - 1; i < n; j = i++ ) {
    const xi = points[2 * i], yi = points[(2 * i) + 1], xj = points[2 * j], yj = points[(2 * j) + 1];
    if ( ((yi > p.y) !== (yj > p.y)) && (p.x < (((xj - xi) * (p.y - yi)) / (yj - yi)) + xi) ) inside = !inside;
  }
  return inside;
}

/** Whether a point lies on a device: its square, or its strip. */
export function onDevice(shape, p) {
  if ( !shape ) return false;
  if ( shape.type === "polygon" ) return inPolygon(shape.points, p);
  return (p.x >= shape.x) && (p.x < shape.x + shape.width) && (p.y >= shape.y) && (p.y < shape.y + shape.height);
}

/* -------------------------------------------- */
/*  On the map                                  */
/* -------------------------------------------- */

const deviceOf = region => region?.flags?.[ID]?.device ?? null;
/** The device this item has standing on a scene: its own, or one of its name put down before items were kept. */
const standing = (scene, item) => scene?.regions.find(r => { const d = deviceOf(r); return d && ((d.item === item.uuid) || (!d.item && (r.name === item.name))); }) ?? null;
const tokensOn = region => { const g = region.parent.grid.size, shape = region.shapes[0]?.toObject?.() ?? region.shapes[0];
  return region.parent.tokens.filter(t => t.actor && !t.flags?.[ID]?.thing && onDevice(shape, { x: t.x + (t.width * g / 2), y: t.y + (t.height * g / 2) })); };
const tell = content => foundry.documents.ChatMessage.implementation.create({ speaker: { alias: V("name") }, content });

/**
 * The Use of a device: one that stands is taken down (or switched back on while it lingers); else it is put down.
 * @returns {Promise<boolean>} whether anything was done
 */
export async function useDevice(actor, item, def) {
  if ( !canvas?.ready ) return false;
  const scene = canvas.scene, there = standing(scene, item);
  if ( there ) {
    const d = deviceOf(there);
    if ( d.offAt ) { await relay("deviceBack", { scene: scene.id, region: there.id }); return true; }
    const sure = await foundry.applications.api.DialogV2.confirm({ window: { title: item.name, icon: "fa-solid fa-power-off" }, rejectClose: false,
      content: `<p>${esc(V(d.strip ? "askOff" : "askDown", { name: item.name }))}</p>` });
    if ( !sure ) return false;
    await relay("deviceDown", { scene: scene.id, region: there.id });
    return true;
  }
  const token = actor.getActiveTokens?.()[0]?.document ?? null, flags = { hazard: def.crossHazard ?? "", holds: !!def.holdsInside, text: def.text ?? "", item: item.uuid, by: actor.uuid };
  const P = await import("./placement.mjs");
  if ( def.placeWide > 0 ) {
    const a = await P.pickCorner({ hint: V("stripFrom", { name: item.name }) });
    if ( !a ) return false;
    const b = await P.pickCorner({ hint: V("stripTo", { name: item.name, long: def.placeLong }) });
    const points = b ? stripCorners(a, b, def.placeWide, def.placeLong || Infinity, scene.grid.size) : null;
    if ( !points ) return false;
    await relay("devicePut", { scene: scene.id, name: item.name, shape: { type: "polygon", points }, flags: { ...flags, strip: true, lingers: def.lingers ?? 0 } });
    return true;
  }
  const at = await P.placeArea({ kind: "square", radius: def.placeSide / 2, token, hint: V("place", { name: item.name }) });
  if ( !at ) return false;
  const half = def.placeSide * scene.grid.size / 2;
  await relay("devicePut", { scene: scene.id, name: item.name, shape: { type: "rectangle", x: at.centre.x - half, y: at.centre.y - half, width: 2 * half, height: 2 * half }, flags });
  return true;
}

/** A device goes: whoever it held is let go, and whoever stood on a strip falls. (The GM's client.) */
async function gone(region) {
  const d = deviceOf(region), on = tokensOn(region), name = region.name;
  if ( d.holds ) for ( const t of on ) if ( t.actor.statuses.has("immobilized") ) await t.actor.toggleStatusEffect("immobilized", { active: false });
  await region.delete();
  if ( !d.strip ) return tell(`<p>${esc(V("down", { name }))}</p>`);
  await tell(`<p>${esc(on.length ? V("fall", { name, who: on.map(t => t.name).join(", ") }) : V("vanished", { name }))}</p>`);
  if ( !on.length ) return;
  // The fall itself is the hazard of that name: how far is asked there.
  const H = await import("./hazards.mjs"), fall = await H.hazardByName(V("fallHazard"));
  if ( fall ) await H.hazardAttack(fall, { tokens: on.map(t => t.object ?? t) });
}

/** Called once, at init. */
export function registerDevices() {
  onRelay("devicePut", async ({ scene: id, name, shape, flags }) => {
    const scene = game.scenes.get(id);
    if ( !scene ) return false;
    await scene.createEmbeddedDocuments("Region", [{ name, color: flags.strip ? "#6ad3e6" : "#3aa0d8", visibility: CONST.REGION_VISIBILITY.ALWAYS, shapes: [shape], flags: { [ID]: { device: flags } } }]);
    return true;
  });
  onRelay("deviceDown", async ({ scene: id, region: rid }) => {
    const region = game.scenes.get(id)?.regions.get(rid), d = deviceOf(region);
    if ( !d ) return false;
    // A strip that lingers holds a few rounds more while a fight goes on; outside one those seconds are gone at once.
    const fight = game.combats.find(c => c.started && (c.scene === region.parent));
    if ( d.strip && (d.lingers > 0) && fight ) {
      await region.update({ [`flags.${ID}.device.offAt`]: fight.round + d.lingers });
      await tell(`<p>${esc(V("lingers", { name: region.name, n: d.lingers }))}</p>`);
      return true;
    }
    await gone(region);
    return true;
  });
  onRelay("deviceBack", async ({ scene: id, region: rid }) => {
    const region = game.scenes.get(id)?.regions.get(rid);
    if ( !deviceOf(region)?.offAt ) return false;
    await region.update({ [`flags.${ID}.device.offAt`]: 0 });
    await tell(`<p>${esc(V("backOn", { name: region.name }))}</p>`);
    return true;
  });
  // The rounds a switched-off strip still holds run out.
  Hooks.on("updateCombat", async (combat, changed) => {
    if ( !("round" in changed) || !game.users.activeGM?.isSelf || !combat.scene ) return;
    for ( const r of [...combat.scene.regions] ) { const d = deviceOf(r); if ( d?.offAt && (combat.round >= d.offAt) ) await gone(r); }
  });
}
