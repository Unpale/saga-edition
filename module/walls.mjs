/**
 * Walls: the cover setting, and walls that can be broken.
 *
 * Cover. An ordinary wall is a barrier if it blocks movement. A wall can instead be marked as a low object (cover, but
 * shot over by anyone next to it) or as a narrow opening (improved cover). The choice is kept on the wall itself, in
 * its flags, and is read by module/cover.mjs.
 *
 * Breaking. A wall is breakable only where the GM gives it hit points (flags.saga-edition.wall.hp, for each square of its
 * length) and, if they like, damage reduction (wall.dr). Area damage (an area attack's damage roll, an explosive or a
 * mine that goes off) hurts each square-long stretch of it whose square on either side is in the area, by itself: what
 * each stretch has taken is kept (wall.taken, one number a stretch). A stretch brought to 0 breaks: the wall is cut
 * there, and that stretch stops blocking anything; the rest stands as it was. A broken stretch remembers what it
 * blocked (wall.broken), and the GM can mend it from its settings.
 */

import { SAGA } from "./config.mjs";
import { inArea } from "./area.mjs";
import { relay, onRelay } from "./relay.mjs";

const ID = "saga-edition";
const B = (key, data) => data ? game.i18n.format(`SAGA.Wall.${key}`, data) : game.i18n.localize(`SAGA.Wall.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const BLOCKS = ["move", "sight", "light", "sound"];

export function configureCover() {
  Hooks.on("renderWallConfig", onRenderWallConfig);
  onRelay("damageWalls", data => damageWalls(data));
  onRelay("mendWall", async ({ scene, wall }) => mend(game.scenes.get(scene)?.walls.get(wall)));
}

/** Add the cover choice and the wall's toughness to its settings window. Their names make them part of the form. */
function onRenderWallConfig(app, element) {
  const body = element.querySelector(".standard-form.scrollable") ?? element.querySelector(".standard-form");
  if ( !body || body.querySelector(".saga-wall-cover") ) return;
  const doc = app.document, current = doc.flags?.[ID]?.cover ?? "", w = doc.flags?.[ID]?.wall ?? {};
  const L = key => game.i18n.localize(`SAGA.Cover.wall.${key}`);
  const group = document.createElement("fieldset");
  group.className = "saga-wall-cover";
  const parts = sections(doc), hurt = (w.taken ?? []).some(n => n > 0);
  group.innerHTML = `<legend>${L("title")}</legend>
    <div class="form-group">
      <label>${L("label")}</label>
      <div class="form-fields"><select name="flags.${ID}.cover">
        ${SAGA.wallCover.map(kind => `<option value="${kind}"${kind === current ? " selected" : ""}>${L(kind || "ordinary")}</option>`).join("")}
      </select></div>
      <p class="hint">${L("hint")}</p>
    </div>
    <div class="form-group">
      <label>${esc(B("hp"))}</label>
      <div class="form-fields"><input type="number" min="0" step="1" name="flags.${ID}.wall.hp" value="${Number(w.hp) || 0}"></div>
      <p class="hint">${esc(B("hpHint"))}</p>
    </div>
    <div class="form-group">
      <label>${esc(B("dr"))}</label>
      <div class="form-fields"><input type="number" min="0" step="1" name="flags.${ID}.wall.dr" value="${Number(w.dr) || 0}"></div>
    </div>
    ${w.broken ? `<p class="hint">${esc(B("isBroken"))}</p>` : (hurt && (w.hp > 0)) ? `<p class="hint">${esc(B("left", { list: parts.map((p, i) => `${Math.max(0, w.hp - ((w.taken ?? [])[i] ?? 0))}`).join(" · "), hp: w.hp }))}</p>` : ""}
    ${(w.broken || hurt) ? `<button type="button" data-saga-mend><i class="fa-solid fa-trowel-bricks" inert></i> ${esc(B("mend"))}</button>` : ""}`;
  body.append(group);
  group.querySelector("[data-saga-mend]")?.addEventListener("click", async () => { await mend(doc); app.close(); });
}

/** The square-long stretches of a wall, as fractions of its length from its first end. */
export function sections(wall, grid = wall?.parent?.grid?.size ?? 100) {
  const [x1, y1, x2, y2] = wall.c, length = Math.hypot(x2 - x1, y2 - y1), n = Math.max(1, Math.round(length / grid));
  return Array.from({ length: n }, (_, i) => ({ from: i / n, to: (i + 1) / n }));
}

/** The squares on either side of the middle of a stretch, as rectangles. */
function besides(c, part, grid) {
  const [x1, y1, x2, y2] = c, t = (part.from + part.to) / 2, mx = x1 + (x2 - x1) * t, my = y1 + (y2 - y1) * t;
  const len = Math.hypot(x2 - x1, y2 - y1) || 1, nx = -(y2 - y1) / len, ny = (x2 - x1) / len;
  return [1, -1].map(s => ({ x: Math.floor((mx + nx * s * grid / 2) / grid) * grid, y: Math.floor((my + ny * s * grid / 2) / grid) * grid, w: grid, h: grid }));
}

/** The stretches of this wall the area reaches. */
export function stretchesIn(wall, area, grid) {
  return sections(wall, grid).map((p, i) => ({ ...p, i })).filter(p => besides(wall.c, p, grid).some(r => inArea(r, area, grid)));
}

/** Area damage on the map: breakable walls in it take it, stretch by stretch. Done by the GM's client. */
export async function damageArea(scene, area, amount, { ignoreDR = false } = {}) {
  if ( !scene || !area || !(amount > 0) ) return;
  if ( !scene.walls.some(w => (w.flags?.[ID]?.wall?.hp > 0) && !w.flags[ID].wall.broken) ) return;
  return relay("damageWalls", { scene: scene.id, area, amount, ignoreDR });
}

async function damageWalls({ scene: id, area, amount, ignoreDR }) {
  const scene = game.scenes.get(id), g = scene?.grid.size;
  if ( !scene ) return;
  const lines = [];
  for ( const wall of [...scene.walls] ) {
    const w = wall.flags?.[ID]?.wall;
    if ( !(w?.hp > 0) || w.broken ) continue;
    const parts = sections(wall, g), struck = stretchesIn(wall, area, g);
    if ( !struck.length ) continue;
    const dealt = Math.max(0, amount - (ignoreDR ? 0 : (Number(w.dr) || 0)));
    const taken = parts.map((p, i) => ((w.taken ?? [])[i] ?? 0) + (struck.some(s => s.i === i) ? dealt : 0));
    const down = taken.map(n => n >= w.hp);
    lines.push(B(down.some(Boolean) ? "breaks" : dealt ? "holds" : "unhurt", { n: struck.length, dealt, left: Math.max(0, w.hp - Math.max(...struck.map(s => taken[s.i]))) }));
    if ( !down.some(Boolean) ) { await wall.update({ [`flags.${ID}.wall.taken`]: taken }); continue; }
    await cut(wall, parts, taken, down);
  }
  if ( lines.length ) await foundry.documents.ChatMessage.implementation.create({ speaker: { alias: B("title") }, content: `<div class="saga-effect-card">${lines.map(l => `<p>${esc(l)}</p>`).join("")}</div>` });
}

/** Cut a wall at the stretches that broke: runs of whole stretches stay walls as they were, broken runs stop blocking. */
async function cut(wall, parts, taken, down) {
  const [x1, y1, x2, y2] = wall.c, at = t => [x1 + (x2 - x1) * t, y1 + (y2 - y1) * t].map(Math.round);
  const base = wall.toObject(); delete base._id;
  const runs = [];
  for ( let i = 0; i < parts.length; i++ ) { const last = runs.at(-1); if ( last && (last.down === down[i]) ) last.to = i; else runs.push({ from: i, to: i, down: down[i] }); }
  const made = runs.map(r => {
    const data = foundry.utils.deepClone(base);
    data.c = [...at(parts[r.from].from), ...at(parts[r.to].to)];
    const w = data.flags[ID].wall;
    if ( r.down ) {
      // (What it blocked, so that it can be mended.)
      w.broken = Object.fromEntries([...BLOCKS, "door"].map(k => [k, base[k]])); w.taken = [];
      for ( const k of BLOCKS ) data[k] = CONST.WALL_SENSE_TYPES?.NONE ?? 0;
      data.door = 0;
    } else w.taken = taken.slice(r.from, r.to + 1);
    return data;
  });
  await wall.parent.createEmbeddedDocuments("Wall", made);
  await wall.delete();
}

/** A broken or worn stretch made whole again. */
async function mend(wall) {
  if ( !wall ) return;
  if ( !game.user.isGM ) return relay("mendWall", { scene: wall.parent.id, wall: wall.id });
  const w = wall.flags?.[ID]?.wall ?? {};
  return wall.update({ ...(w.broken ?? {}), [`flags.${ID}.wall.broken`]: null, [`flags.${ID}.wall.taken`]: [] });
}
