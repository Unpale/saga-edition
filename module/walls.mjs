/**
 * Walls: the cover setting, and walls that can be broken.
 *
 * Cover. An ordinary wall is a barrier if it blocks movement. A wall can instead be marked as a low object (cover, but
 * shot over by anyone next to it) or as a narrow opening (improved cover). The choice is kept on the wall itself, in
 * its flags, and is read by module/cover.mjs.
 *
 * Breaking. A wall (a door, a window) can be broken only where the GM says what it is (flags.saga-edition.wall.kind): one of the
 * rules' barriers, a substance of so many centimetres, or figures of the GM's own. That gives it damage reduction, hit points for
 * each square-long stretch of its length (a very large object has hit points for each section) and a damage threshold.
 * Area damage (an area attack's damage roll, an explosive or a mine that goes off) hurts each stretch whose square on either
 * side is in the area, by itself, less its damage reduction (a lightsaber ignores that). Damage at least the threshold moves the
 * stretch a step down its condition track. A stretch at 0 hit points, or 5 steps down, is disabled; at 0 by damage at least its
 * threshold, destroyed. Either way it opens: the wall is cut there, and that stretch stops blocking anything while the rest
 * stands. A broken stretch remembers what it blocked (wall.broken), and the GM can mend it from its settings.
 * One stretch attacked by itself (a wall is a target like any other) is module/objects.mjs.
 */

import { sfx } from "./sounds.mjs";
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

/** What a wall is as an object: { dr, hp, threshold, breakDc }. Null: it cannot be broken. */
export function wallStats(w) {
  if ( !w ) return null;
  const kind = w.kind ?? ((w.hp > 0) ? "custom" : "");
  if ( SAGA.wallKinds[kind] ) return { ...SAGA.wallKinds[kind] };
  if ( kind === "substance" ) { const s = SAGA.wallSubstances[w.substance]; const hp = s ? Math.max(1, Math.round(s.perCm * (Number(w.cm) || 0))) : 0;
    return (s && (Number(w.cm) > 0)) ? { dr: s.dr, hp, threshold: 0, breakDc: 0 } : null; }
  if ( kind === "custom" ) return (Number(w.hp) > 0) ? { dr: Number(w.dr) || 0, hp: Number(w.hp), threshold: Number(w.threshold) || 0, breakDc: 0 } : null;
  return null;
}

/** Add the cover choice and what the wall is made of to its settings window. Their names make them part of the form. */
function onRenderWallConfig(app, element) {
  const body = element.querySelector(".standard-form.scrollable") ?? element.querySelector(".standard-form");
  if ( !body || body.querySelector(".saga-wall-cover") ) return;
  const doc = app.document, current = doc.flags?.[ID]?.cover ?? "", w = doc.flags?.[ID]?.wall ?? {};
  const kind = w.kind ?? ((w.hp > 0) ? "custom" : ""), stats = wallStats(w);
  const L = key => game.i18n.localize(`SAGA.Cover.wall.${key}`);
  const opt = (value, label, now) => `<option value="${value}"${value === now ? " selected" : ""}>${esc(label)}</option>`;
  const group = document.createElement("fieldset");
  group.className = "saga-wall-cover";
  const parts = sections(doc), hurt = (w.taken ?? []).some(n => n > 0) || (w.steps ?? []).some(n => n > 0);
  group.innerHTML = `<legend>${L("title")}</legend>
    <div class="form-group">
      <label>${L("label")}</label>
      <div class="form-fields"><select name="flags.${ID}.cover">
        ${SAGA.wallCover.map(k => opt(k, L(k || "ordinary"), current)).join("")}
      </select></div>
      <p class="hint">${L("hint")}</p>
    </div>
    <div class="form-group">
      <label>${esc(B("kind"))}</label>
      <div class="form-fields"><select name="flags.${ID}.wall.kind" data-saga-wallkind>
        ${opt("", B("kinds.none"), kind)}
        <optgroup label="${esc(B("barriers"))}">${Object.keys(SAGA.wallKinds).map(k => opt(k, B(`kinds.${k}`), kind)).join("")}</optgroup>
        ${opt("substance", B("kinds.substance"), kind)}${opt("custom", B("kinds.custom"), kind)}
      </select></div>
    </div>
    <div class="form-group" data-saga-for="substance">
      <label>${esc(B("substance"))}</label>
      <div class="form-fields"><select name="flags.${ID}.wall.substance">${Object.keys(SAGA.wallSubstances).map(k => opt(k, B(`substances.${k}`), w.substance ?? "metal")).join("")}</select>
        <input type="number" min="1" step="1" name="flags.${ID}.wall.cm" value="${Number(w.cm) || 10}" aria-label="${esc(B("cm"))}"><span class="units">${esc(B("cmShort"))}</span></div>
    </div>
    <div class="form-group" data-saga-for="custom">
      <label>${esc(B("figures"))}</label>
      <div class="form-fields">
        <label>${esc(B("dr"))} <input type="number" min="0" step="1" name="flags.${ID}.wall.dr" value="${Number(w.dr) || 0}"></label>
        <label>${esc(B("hp"))} <input type="number" min="0" step="1" name="flags.${ID}.wall.hp" value="${Number(w.hp) || 0}"></label>
        <label>${esc(B("threshold"))} <input type="number" min="0" step="1" name="flags.${ID}.wall.threshold" value="${Number(w.threshold) || 0}"></label>
      </div>
    </div>
    ${stats ? `<p class="hint" data-saga-wallstats>${esc(B("stats", { dr: stats.dr || "\u2014", hp: stats.hp, threshold: stats.threshold || "\u2014" }))}${stats.breakDc ? ` ${esc(B("breakDc", { dc: stats.breakDc }))}` : ""}</p>` : ""}
    <p class="hint">${esc(B("hint"))}</p>
    ${w.broken ? `<p class="hint">${esc(B("isBroken"))}</p>` : (hurt && stats) ? `<p class="hint">${esc(B("left", { list: parts.map((p, i) => `${Math.max(0, stats.hp - ((w.taken ?? [])[i] ?? 0))}`).join(" \u00b7 "), hp: stats.hp }))}</p>` : ""}
    ${(w.broken || hurt) ? `<button type="button" data-saga-mend><i class="fa-solid fa-trowel-bricks" inert></i> ${esc(B("mend"))}</button>` : ""}`;
  body.append(group);
  // Only the rows for what is chosen are shown.
  const select = group.querySelector("[data-saga-wallkind]");
  const show = () => { for ( const row of group.querySelectorAll("[data-saga-for]") ) row.hidden = row.dataset.sagaFor !== select.value; };
  select.addEventListener("change", () => { show(); group.querySelector("[data-saga-wallstats]")?.remove(); });
  show();
  group.querySelector("[data-saga-mend]")?.addEventListener("click", async () => { await mend(doc); app.close(); });
}

/** The stretches of a wall that break by themselves, as fractions of its length from its first end: a square long each. A door is one. */
export function sections(wall, grid = wall?.parent?.grid?.size ?? 100) {
  const [x1, y1, x2, y2] = wall.c, length = Math.hypot(x2 - x1, y2 - y1), n = (wall.door === CONST.WALL_DOOR_TYPES.DOOR) ? 1 : Math.max(1, Math.round(length / grid));
  return Array.from({ length: n }, (_, i) => ({ from: i / n, to: (i + 1) / n }));
}

/** The squares on either side of a stretch, as rectangles. */
export function besides(c, part, grid) {
  const [x1, y1, x2, y2] = c, len = Math.hypot(x2 - x1, y2 - y1) || 1, nx = -(y2 - y1) / len, ny = (x2 - x1) / len;
  const n = Math.max(1, Math.round(len * (part.to - part.from) / grid));
  return Array.from({ length: n }, (_, k) => part.from + (part.to - part.from) * (k + 0.5) / n).flatMap(t => { const mx = x1 + (x2 - x1) * t, my = y1 + (y2 - y1) * t;
    return [1, -1].map(s => ({ x: Math.floor((mx + nx * s * grid / 2) / grid) * grid, y: Math.floor((my + ny * s * grid / 2) / grid) * grid, w: grid, h: grid })); });
}

/** The stretches of this wall the area reaches. */
export function stretchesIn(wall, area, grid) {
  return sections(wall, grid).map((p, i) => ({ ...p, i })).filter(p => besides(wall.c, p, grid).some(r => inArea(r, area, grid)));
}

/**
 * What one hit does to one stretch. Pure.
 * @returns {{dealt: number, taken: number, steps: number, down: boolean, destroyed: boolean}}
 */
export function hitStretch(stats, { taken = 0, steps = 0 }, amount, ignoreDR = false, lessDR = 0, breach = false) {
  const dealt = Math.max(0, amount - (ignoreDR ? 0 : Math.max(0, (stats.dr || 0) - lessDR)));
  const over = (stats.threshold > 0) && (dealt > 0) && (breach || (dealt >= stats.threshold));
  const t = taken + dealt, s = steps + (over ? 1 : 0), zero = t >= stats.hp;
  return { dealt, taken: t, steps: s, down: zero || (s >= SAGA.objectDisabledSteps), destroyed: zero && over };
}

/** Area damage on the map: breakable walls in it take it, stretch by stretch. Done by the GM's client. */
export async function damageArea(scene, area, amount, { ignoreDR = false, lessDR = 0, near = null, breach = false } = {}) {
  if ( !scene || !area || !(amount > 0) ) return;
  if ( !scene.walls.some(w => wallStats(w.flags?.[ID]?.wall) && !w.flags[ID].wall.broken) ) return;
  return relay("damageWalls", { scene: scene.id, area, amount, ignoreDR, lessDR, near, breach });
}

/** How far a point is from a wall, in pixels. */
function gapTo([x1, y1, x2, y2], p) {
  const dx = x2 - x1, dy = y2 - y1, t = Math.min(1, Math.max(0, ((p.x - x1) * dx + (p.y - y1) * dy) / ((dx * dx + dy * dy) || 1)));
  return Math.hypot(p.x - x1 - dx * t, p.y - y1 - dy * t);
}

/** The structure something lies against: the walls within reach of the point, and those of the same make that go on from their ends. Pure. */
export function structureAt(walls, point, reach) {
  const key = w => { const k = w.flags?.[ID]?.wall ?? {}; return [k.kind, k.substance, k.cm, w.door > 0].join("|"); }, near = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by) <= 2;
  const joined = (a, b) => [[a.c[0], a.c[1]], [a.c[2], a.c[3]]].some(([x, y]) => near(x, y, b.c[0], b.c[1]) || near(x, y, b.c[2], b.c[3]));
  const found = walls.filter(w => gapTo(w.c, point) <= reach), out = new Set(found);
  while ( found.length ) { const a = found.pop(); for ( const b of walls ) if ( !out.has(b) && (key(a) === key(b)) && joined(a, b) ) { out.add(b); found.push(b); } }
  return out;
}

/** near: { point, times, ignoreDR }: the structure at that point takes so many times as much. breach: any damage at all counts as past the threshold. */
async function damageWalls({ scene: id, area, amount, ignoreDR, lessDR = 0, near = null, breach = false }) {
  const scene = game.scenes.get(id), g = scene?.grid.size;
  if ( !scene ) return;
  const lines = [], open = [];
  const structure = near?.point ? structureAt([...scene.walls].filter(w => wallStats(w.flags?.[ID]?.wall) && !w.flags[ID].wall.broken), near.point, g * 0.75) : null;
  for ( const wall of [...scene.walls] ) {
    const w = wall.flags?.[ID]?.wall, stats = wallStats(w);
    if ( !stats || w.broken ) continue;
    const parts = sections(wall, g), struck = stretchesIn(wall, area, g);
    if ( !struck.length ) continue;
    const taken = parts.map((p, i) => (w.taken ?? [])[i] ?? 0), steps = parts.map((p, i) => (w.steps ?? [])[i] ?? 0), down = parts.map(() => false);
    let dealt = 0, destroyed = false;
    const against = structure?.has(wall) ? near : null;
    const door = wall.door === CONST.WALL_DOOR_TYPES.DOOR;
    for ( const s of struck ) {
      const r = hitStretch(stats, { taken: taken[s.i], steps: steps[s.i] }, amount * (against?.times ?? 1), ignoreDR || !!against?.ignoreDR, lessDR, breach);
      dealt = r.dealt;
      taken[s.i] = r.taken; steps[s.i] = r.steps; down[s.i] = r.down; destroyed ||= r.destroyed;
    }
    const left = Math.max(0, stats.hp - Math.max(...struck.map(s => taken[s.i])));
    lines.push(B(down.some(Boolean) ? (destroyed ? "destroyed" : "disabled") : dealt ? "holds" : "unhurt", { n: struck.length, dealt, left, name: wallName(w) }));
    if ( !down.some(Boolean) ) { await wall.update({ [`flags.${ID}.wall.taken`]: taken, [`flags.${ID}.wall.steps`]: steps }); firstBlow(wall, w); continue; }
    open.push(game.i18n.format("SAGA.Thing.givesWay", { name: game.i18n.localize(`SAGA.Thing.${door ? "door" : "wall"}`).toLowerCase() }));
    await cut(wall, parts, taken, steps, down);
  }
  // (Everyone sees that it gave way. Its figures are the GM's.)
  const card = (list, more = {}) => foundry.documents.ChatMessage.implementation.create({ speaker: { alias: B("title") }, content: `<div class="saga-effect-card">${list.map(l => `<p>${esc(l)}</p>`).join("")}</div>`, ...more });
  if ( open.length ) await card([...new Set(open)]);
  if ( lines.length ) await card([...new Set(lines)], { whisper: game.users.filter(u => u.isGM).map(u => u.id) });
}

/** What the wall is, in words. */
const wallName = w => { const kind = w.kind ?? "custom"; return (kind === "substance") ? B("ofSubstance", { what: B(`substances.${w.substance}`), cm: w.cm }) : B(`kinds.${kind}`); };

/** Cut a wall at the stretches that broke: runs of whole stretches stay walls as they were, broken runs stop blocking. */
async function cut(wall, parts, taken, steps, down) {
  const [x1, y1, x2, y2] = wall.c, at = t => [x1 + (x2 - x1) * t, y1 + (y2 - y1) * t].map(Math.round);
  const base = wall.toObject(); delete base._id;
  // (A door, a secret one too, is one thing: broken anywhere, all of it is open.)
  if ( base.door > 0 ) down = parts.map(() => true);
  const runs = [];
  for ( let i = 0; i < parts.length; i++ ) { const last = runs.at(-1); if ( last && (last.down === down[i]) ) last.to = i; else runs.push({ from: i, to: i, down: down[i] }); }
  const made = runs.map(r => {
    const data = foundry.utils.deepClone(base);
    data.c = [...at(parts[r.from].from), ...at(parts[r.to].to)];
    const w = data.flags[ID].wall;
    if ( r.down ) {
      // (What it blocked, so that it can be mended.)
      w.broken = Object.fromEntries([...BLOCKS, "door"].map(k => [k, base[k]])); w.taken = []; w.steps = [];
      for ( const k of BLOCKS ) data[k] = CONST.WALL_SENSE_TYPES?.NONE ?? 0;
      data.door = 0;
    } else { w.taken = taken.slice(r.from, r.to + 1); w.steps = steps.slice(r.from, r.to + 1); }
    return data;
  });
  const scene = wall.parent;
  await scene.createEmbeddedDocuments("Wall", made);
  await wall.delete();
  if ( down.some(Boolean) ) sfx("wallBroken", { scene });
}

/**
 * A blow is undone with Foundry's own undo on the walls layer (Ctrl+Z: one step for a blow, two for a stretch that gave way). A wall never
 * struck has no earlier figures for that step to go back to, so they are written into it. `was`: the wall's figures before the blow.
 */
function firstBlow(wall, was) {
  if ( was?.taken && was?.steps ) return;
  const step = globalThis.canvas?.walls?.history?.at(-1), data = (step?.type === "update") ? step.data.find(d => d._id === wall.id) : null;
  if ( data ) foundry.utils.setProperty(data, `flags.${ID}.wall`, { ...(was?.taken ? {} : { taken: [] }), ...(was?.steps ? {} : { steps: [] }) });
}

/** One stretch of a wall has taken so much now, or given way: { taken, steps, down }. Done by the GM's client. */
export async function setStretch(wall, i, { taken: t = 0, steps: s = 0, down: gone = false }) {
  const w = wall?.flags?.[ID]?.wall;
  if ( !wallStats(w) || w.broken ) return;
  const parts = sections(wall, wall.parent.grid.size), taken = parts.map((p, n) => (n === i) ? t : ((w.taken ?? [])[n] ?? 0)), steps = parts.map((p, n) => (n === i) ? s : ((w.steps ?? [])[n] ?? 0));
  if ( !gone ) { await wall.update({ [`flags.${ID}.wall.taken`]: taken, [`flags.${ID}.wall.steps`]: steps }); return firstBlow(wall, w); }
  return cut(wall, parts, taken, steps, parts.map((p, n) => n === i));
}

/** A broken or worn stretch made whole again. */
async function mend(wall) {
  if ( !wall ) return;
  if ( !game.user.isGM ) return relay("mendWall", { scene: wall.parent.id, wall: wall.id });
  const w = wall.flags?.[ID]?.wall ?? {};
  return wall.update({ ...(w.broken ?? {}), [`flags.${ID}.wall.broken`]: null, [`flags.${ID}.wall.taken`]: [], [`flags.${ID}.wall.steps`]: [] });
}
