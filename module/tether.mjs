/**
 * A tether fired from a weapon (an ascension gun's grappling dart on its rope).
 *
 * An effect with `tether` (the squares the dart reaches) fires it at a point picked on the map, so many squares up or
 * down; the rope then holds between the token and that point (the token's flag `tether`: { x, y, up, item }). Used again,
 * the wielder rides the line `tetherSpeed` squares toward the point, rising or sinking with it, or lets go. Each firing
 * uses one of the effect's `tetherRopes`. Nothing here knows any weapon: it is all the effect's fields.
 *
 * The rules give the speed along the line (so many squares a round) and no action for riding it: none is taken here.
 */

const ID = "saga-edition";
const T = (key, data) => data ? game.i18n.format(`SAGA.Tether.${key}`, data) : game.i18n.localize(`SAGA.Tether.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));

/* -------------------------------------------- */
/*  Pure                                        */
/* -------------------------------------------- */

/** How long a line is from a place to a point so many squares away along the ground and so many up or down: in squares. */
export const lineLength = (along, up) => Math.round(Math.hypot(along, up) * 100) / 100;

/**
 * One ride along the line: where it ends.
 * @param {{x: number, y: number, up: number}} from   Where the rider is: pixels, and squares of height
 * @param {{x: number, y: number, up: number}} to     The point the dart holds at
 * @param {number} speed                              Squares a ride covers
 * @param {number} size                               Pixels a square
 * @returns {{x: number, y: number, up: number, moved: number, there: boolean}}
 */
export function rideTo(from, to, speed, size) {
  const along = Math.hypot(to.x - from.x, to.y - from.y) / size, rise = to.up - from.up, left = Math.hypot(along, rise);
  if ( !(left > 0) || (speed >= left) ) return { x: to.x, y: to.y, up: to.up, moved: Math.round(left * 100) / 100, there: true };
  const f = speed / left;
  return { x: from.x + ((to.x - from.x) * f), y: from.y + ((to.y - from.y) * f), up: Math.round((from.up + (rise * f)) * 100) / 100, moved: speed, there: false };
}

/* -------------------------------------------- */
/*  On the map                                  */
/* -------------------------------------------- */

const say = (actor, text) => foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), content: `<p>${esc(text)}</p>` });
/** Height on the map is kept in the scene's own units: a square is so many of them. */
const perSquare = scene => scene.grid.distance || 1;

/**
 * The Use of a tether: fire it, or with one holding, ride it or let go.
 * @returns {Promise<boolean>} whether anything was done
 */
export async function useTether(actor, item, index, def) {
  if ( !canvas?.ready ) return false;
  const token = actor.getActiveTokens?.()[0]?.document ?? null;
  if ( !token ) { ui.notifications.warn(T("noToken", { name: actor.name })); return false; }
  const scene = token.parent, size = scene.grid.size, held = token.getFlag(ID, "tether");
  const mid = { x: token.x + (token.width * size / 2), y: token.y + (token.height * size / 2), up: (token.elevation ?? 0) / perSquare(scene) };
  if ( held && (held.item === item.uuid) ) {
    const how = await foundry.applications.api.DialogV2.wait({ window: { title: item.name, icon: "fa-solid fa-link" }, rejectClose: false,
      content: `<p>${esc(T("holds", { n: lineLength(Math.hypot(held.x - mid.x, held.y - mid.y) / size, held.up - mid.up), speed: def.tetherSpeed }))}</p>`,
      buttons: [...((def.tetherSpeed > 0) ? [{ action: "ride", label: T("ride", { speed: def.tetherSpeed }), icon: "fa-solid fa-angles-up", default: true }] : []), { action: "go", label: T("letGo"), icon: "fa-solid fa-link-slash" }] });
    if ( how === "go" ) { await token.unsetFlag(ID, "tether"); await say(actor, T("released", { name: actor.name })); return true; }
    if ( how !== "ride" ) return false;
    const r = rideTo(mid, held, def.tetherSpeed, size), spot = canvas.grid.getSnappedPoint({ x: r.x - (token.width * size / 2), y: r.y - (token.height * size / 2) }, { mode: CONST.GRID_SNAPPING_MODES.TOP_LEFT_VERTEX });
    await token.update({ x: spot.x, y: spot.y, elevation: Math.round(r.up * perSquare(scene) * 100) / 100, ...(r.there ? { [`flags.${ID}.tether`]: new foundry.data.operators.ForcedDeletion() } : {}) });
    await say(actor, T(r.there ? "arrived" : "rode", { name: actor.name, n: r.moved }));
    return true;
  }
  if ( !((def.tetherRopes ?? 0) > 0) ) { ui.notifications.warn(T("noRope", { name: item.name })); return false; }
  const P = await import("./placement.mjs"), at = await P.pickCorner({ hint: T("aim", { name: item.name, reach: def.tether }) });
  if ( !at ) return false;
  const picked = await foundry.applications.api.DialogV2.prompt({ window: { title: item.name, icon: "fa-solid fa-link" }, rejectClose: false,
    content: `<div class="saga-roll-dialog"><div class="form-group"><label>${esc(T("height"))}</label><div class="form-fields"><input type="number" name="up" step="1" value="0" autofocus></div></div></div>`,
    ok: { label: T("fire"), icon: "fa-solid fa-link", callback: (event, button) => Number(button.form.elements.up.value) || 0 } });
  if ( (picked === null) || (picked === undefined) ) return false;
  const up = mid.up + picked, long = lineLength(Math.hypot(at.x - mid.x, at.y - mid.y) / size, picked);
  // Farther than the rope reaches: a player is refused, the GM is told and may.
  if ( long > def.tether ) { ui.notifications.warn(T("tooFar", { n: long, reach: def.tether })); if ( !game.user.isGM ) return false; }
  const effects = item.system.toObject().effects;
  effects[index].tetherRopes = Math.max(0, (def.tetherRopes ?? 0) - 1);
  await item.update({ "system.effects": effects });
  await token.setFlag(ID, "tether", { x: at.x, y: at.y, up, item: item.uuid });
  await say(actor, T("fired", { name: actor.name, item: item.name, n: long, left: effects[index].tetherRopes }));
  return true;
}
