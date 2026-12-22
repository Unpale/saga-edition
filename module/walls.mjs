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
 *
 * Striking one. A character may attack one square-long stretch of a breakable wall within their reach (a scene control, shown only
 * where there are breakable walls): with a weapon they hold or unarmed, against Reflex Defense 5 (an unattended object of a
 * square's size), as a standard action; or try to break it with a Strength check against its Break DC, less the condition penalty
 * of the stretch. It is worked out here, by itself, and posted on one card: the ordinary attack is not involved.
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
  onRelay("hitOneStretch", data => hitOne(data));
  // Striking a wall: a control of its own, only on a scene with a breakable wall.
  Hooks.on("getSceneControlButtons", controls => {
    const tools = controls?.tokens?.tools, scene = globalThis.canvas?.scene;
    const any = !!scene?.walls.some(w => wallStats(w.flags?.[ID]?.wall) && !w.flags[ID].wall.broken);
    if ( tools && !Array.isArray(tools) && any ) tools.sagaStrikeWall = { name: "sagaStrikeWall", title: "SAGA.Wall.strike", icon: "fa-solid fa-hammer", order: Object.keys(tools).length, button: true, visible: true, onChange: () => strikeWall() };
  });
  // (A wall made breakable, or no longer, shows or hides the control.)
  for ( const hook of ["createWall", "updateWall", "deleteWall"] ) Hooks.on(hook, wall => { if ( wall.parent === globalThis.canvas?.scene ) ui.controls?.render?.({ reset: true }); });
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

/**
 * What one hit does to one stretch. Pure.
 * @returns {{dealt: number, taken: number, steps: number, down: boolean, destroyed: boolean}}
 */
export function hitStretch(stats, { taken = 0, steps = 0 }, amount, ignoreDR = false, lessDR = 0) {
  const dealt = Math.max(0, amount - (ignoreDR ? 0 : Math.max(0, (stats.dr || 0) - lessDR)));
  const over = (stats.threshold > 0) && (dealt >= stats.threshold);
  const t = taken + dealt, s = steps + (over ? 1 : 0), zero = t >= stats.hp;
  return { dealt, taken: t, steps: s, down: zero || (s >= SAGA.objectDisabledSteps), destroyed: zero && over };
}

/** Area damage on the map: breakable walls in it take it, stretch by stretch. Done by the GM's client. */
export async function damageArea(scene, area, amount, { ignoreDR = false, lessDR = 0 } = {}) {
  if ( !scene || !area || !(amount > 0) ) return;
  if ( !scene.walls.some(w => wallStats(w.flags?.[ID]?.wall) && !w.flags[ID].wall.broken) ) return;
  return relay("damageWalls", { scene: scene.id, area, amount, ignoreDR, lessDR });
}

async function damageWalls({ scene: id, area, amount, ignoreDR, lessDR = 0 }) {
  const scene = game.scenes.get(id), g = scene?.grid.size;
  if ( !scene ) return;
  const lines = [];
  for ( const wall of [...scene.walls] ) {
    const w = wall.flags?.[ID]?.wall, stats = wallStats(w);
    if ( !stats || w.broken ) continue;
    const parts = sections(wall, g), struck = stretchesIn(wall, area, g);
    if ( !struck.length ) continue;
    const taken = parts.map((p, i) => (w.taken ?? [])[i] ?? 0), steps = parts.map((p, i) => (w.steps ?? [])[i] ?? 0), down = parts.map(() => false);
    let dealt = 0, destroyed = false;
    for ( const s of struck ) {
      const r = hitStretch(stats, { taken: taken[s.i], steps: steps[s.i] }, amount, ignoreDR, lessDR);
      dealt = r.dealt;
      taken[s.i] = r.taken; steps[s.i] = r.steps; down[s.i] = r.down; destroyed ||= r.destroyed;
    }
    const left = Math.max(0, stats.hp - Math.max(...struck.map(s => taken[s.i])));
    lines.push(B(down.some(Boolean) ? (destroyed ? "destroyed" : "disabled") : dealt ? "holds" : "unhurt", { n: struck.length, dealt, left, name: wallName(w) }));
    if ( !down.some(Boolean) ) { await wall.update({ [`flags.${ID}.wall.taken`]: taken, [`flags.${ID}.wall.steps`]: steps }); continue; }
    await cut(wall, parts, taken, steps, down);
  }
  if ( lines.length ) await foundry.documents.ChatMessage.implementation.create({ speaker: { alias: B("title") }, content: `<div class="saga-effect-card">${lines.map(l => `<p>${esc(l)}</p>`).join("")}</div>` });
}

/** What the wall is, in words. */
const wallName = w => { const kind = w.kind ?? "custom"; return (kind === "substance") ? B("ofSubstance", { what: B(`substances.${w.substance}`), cm: w.cm }) : B(`kinds.${kind}`); };

/** Cut a wall at the stretches that broke: runs of whole stretches stay walls as they were, broken runs stop blocking. */
async function cut(wall, parts, taken, steps, down) {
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
      w.broken = Object.fromEntries([...BLOCKS, "door"].map(k => [k, base[k]])); w.taken = []; w.steps = [];
      for ( const k of BLOCKS ) data[k] = CONST.WALL_SENSE_TYPES?.NONE ?? 0;
      data.door = 0;
    } else { w.taken = taken.slice(r.from, r.to + 1); w.steps = steps.slice(r.from, r.to + 1); }
    return data;
  });
  await wall.parent.createEmbeddedDocuments("Wall", made);
  await wall.delete();
}

/* -------------------------------------------- */
/*  Striking one stretch                        */
/* -------------------------------------------- */

/** An unattended object of a square's size: its Reflex Defense. */
const STRETCH_REFLEX = 5;

/** The stretches of breakable walls a token touches, given its reach: { wall, i, a, b } with the stretch's ends. */
export function stretchesInReach(token, reach = 1) {
  const scene = token.parent, g = scene.grid.size, me = { x: token._source?.x ?? token.x, y: token._source?.y ?? token.y, w: token.width * g, h: token.height * g };
  const apart = r => { const gap = Math.max(me.x - (r.x + r.w), r.x - (me.x + me.w), me.y - (r.y + r.h), r.y - (me.y + me.h)); return (gap < 0) ? 0 : Math.round(gap / g) + 1; };
  const out = [];
  for ( const wall of scene.walls ) {
    const w = wall.flags?.[ID]?.wall;
    if ( !wallStats(w) || w.broken ) continue;
    const [x1, y1, x2, y2] = wall.c, at = t => ({ x: x1 + (x2 - x1) * t, y: y1 + (y2 - y1) * t });
    sections(wall, g).forEach((p, i) => { if ( Math.min(...besides(wall.c, p, g).map(apart)) <= Math.max(0, reach - 1) ) out.push({ wall, i, a: at(p.from), b: at(p.to) }); });
  }
  return out;
}

/** Which stretch: the one nearest the pointer, of those offered, drawn on the map. Null: called off. */
function pickStretch(list) {
  if ( list.length === 1 ) return Promise.resolve(list[0]);
  const stage = canvas.stage, layer = canvas.interface ?? stage, g = new PIXI.Graphics();
  layer.addChild(g);
  ui.notifications.info(B("pick"));
  const near = p => list.reduce((best, s) => { const mx = (s.a.x + s.b.x) / 2, my = (s.a.y + s.b.y) / 2, d = Math.hypot(mx - p.x, my - p.y); return (!best || (d < best.d)) ? { s, d } : best; }, null)?.s;
  const draw = on => { g.clear(); for ( const s of list ) { g.lineStyle((s === on) ? 10 : 5, (s === on) ? 0xff5a36 : 0xffc857, (s === on) ? 1 : 0.6); g.moveTo(s.a.x, s.a.y); g.lineTo(s.b.x, s.b.y); } };
  draw(null);
  return new Promise(resolve => {
    const finish = r => { stage.off("pointermove", move); stage.off("pointerdown", down); window.removeEventListener("keydown", key, true); g.destroy(); resolve(r); };
    const move = e => draw(near(e.getLocalPosition(stage)));
    const down = e => finish((e.button === 2) ? null : near(e.getLocalPosition(stage)));
    const key = e => { if ( e.key === "Escape" ) { e.stopPropagation(); finish(null); } };
    stage.on("pointermove", move); stage.on("pointerdown", down); window.addEventListener("keydown", key, true);
  });
}

/** The longest a character keeps at a wall by themselves, out of a fight: in rounds (an hour). */
const KEEP_AT_MOST = 600;

/** Whether a weapon's best damage could get past the wall's damage reduction at all. */
async function getsThrough(formula, stats, ignoreDR) {
  if ( ignoreDR || !(stats.dr > 0) ) return true;
  try { return (await new foundry.dice.Roll(formula).evaluate({ maximize: true })).total > stats.dr; } catch { return true; }
}

/** A duration in rounds, in words. */
const roundsText = n => { const s = n * 6, m = Math.floor(s / 60), r = s % 60; return m ? (r ? B("minutesSeconds", { m, s: r }) : B("minutes", { m })) : B("seconds", { s }); };

/**
 * Strike a stretch of wall within reach of the token one controls: with a weapon, unarmed, or by Strength. In a fight it is one
 * blow, a standard action. Out of one, the character keeps at it with that weapon until the stretch gives way (or an hour has
 * gone), and the clock moves on by as long as it took. A weapon that cannot get past the wall's damage reduction says so first.
 */
export async function strikeWall() {
  const token = canvas.tokens?.controlled.find(t => t.actor?.isOwner) ?? null, actor = token?.actor;
  if ( !actor ) return ui.notifications.warn(B("noToken"));
  const { reachOf } = await import("./threat.mjs"), list = stretchesInReach(token.document, reachOf(actor));
  if ( !list.length ) return ui.notifications.warn(B("noneInReach", { name: token.name }));
  const s = await pickStretch(list);
  if ( !s ) return;
  const w = s.wall.flags[ID].wall, stats = wallStats(w), R = await import("./rolls.mjs"), name = wallName(w);
  const fight = !!(game.combat?.started && game.combat.combatants.some(c => c.actor === actor));
  const weapons = [...(actor.itemTypes.weapon ?? []).filter(x => x.system.natural || (x.system.carry === "held")), R.unarmedStrike(actor)].filter(Boolean).map(weapon => {
    const n = R.weaponNumbers(actor, weapon, R.rollContext(actor));
    return { weapon, n, formula: [R.addDice(n.formula || "1d4", n.damageDice ?? 0), n.damage ? String(n.damage) : ""].filter(Boolean).join(" + "), ignoreDR: !!n.ignoreDR || !!weapon.system?.lightsaber };
  });
  for ( const x of weapons ) x.through = await getsThrough(x.formula, stats, x.ignoreDR);
  const steps = (w.steps ?? [])[s.i] ?? 0, dc = stats.breakDc ? stats.breakDc + (SAGA.conditionTrack[Math.min(steps, SAGA.conditionTrack.length - 1)]?.penalty ?? 0) : 0;
  const how = await foundry.applications.api.DialogV2.wait({ window: { title: B("strikeTitle", { name }), icon: "fa-solid fa-hammer" }, classes: ["saga", "saga-roll-window"], rejectClose: false,
    content: `<p class="hint">${esc(B(fight ? "oneBlow" : "keepAtIt"))}</p>`,
    buttons: [...weapons.map((x, n) => ({ action: `w${n}`, label: x.through ? x.weapon.name : B("tooWeak", { weapon: x.weapon.name }), disabled: !fight && !x.through })),
      ...(dc ? [{ action: "str", label: B("byStrength", { dc }) }] : [])] });
  if ( !how ) return;
  const speaker = foundry.documents.ChatMessage.implementation.getSpeaker({ token: token.document });
  const at = { scene: s.wall.parent.id, wall: s.wall.id, i: s.i, noise: fight ? "" : B("noise", { who: token.name, name }) };
  if ( fight ) { const { takeAction } = await import("./turn.mjs"); if ( !(await takeAction(actor, "standard", { what: B("strikeTitle", { name }) })) ) return; }
  if ( how === "str" ) {
    const roll = await new foundry.dice.Roll("1d20 + @mod", { mod: actor.system.abilities?.str?.mod ?? 0 }).evaluate(), ok = roll.total >= dc;
    await roll.toMessage({ speaker, flavor: esc(B(ok ? "brokeIt" : "heldFast", { name, dc })) });
    return relay("hitOneStretch", { ...at, broken: ok, seconds: fight ? 0 : 6 });
  }
  const x = weapons[Number(how.slice(1))];
  // Out of a fight: blow after blow, until it gives way or the hour is gone.
  if ( !fight ) {
    let state = { taken: (w.taken ?? [])[s.i] ?? 0, steps }, rounds = 0, done = false, destroyed = false;
    while ( !done && (rounds < KEEP_AT_MOST) ) {
      rounds++;
      const a = await new foundry.dice.Roll("1d20 + @mod", { mod: x.n.attack }).evaluate(), nat = a.dice[0].results[0].result;
      if ( !((nat === 20) || ((nat !== 1) && (a.total >= STRETCH_REFLEX))) ) continue;
      const r = hitStretch(stats, state, (await new foundry.dice.Roll(x.formula).evaluate()).total, x.ignoreDR);
      state = { taken: r.taken, steps: r.steps }; done = r.down; destroyed = r.destroyed;
    }
    const line = done ? B("keptGaveWay", { who: token.name, name, weapon: x.weapon.name, time: roundsText(rounds) })
      : B("keptStands", { who: token.name, name, weapon: x.weapon.name, time: roundsText(rounds), left: Math.max(0, stats.hp - state.taken) });
    await foundry.documents.ChatMessage.implementation.create({ speaker, content: `<div class="saga-effect-card"><p><strong>${esc(B("strikeTitle", { name }))}</strong></p><p>${esc(line)}</p></div>` });
    return relay("hitOneStretch", { ...at, set: { ...state, down: done, destroyed }, seconds: rounds * 6 });
  }
  // In a fight: one blow.
  const attack = await new foundry.dice.Roll("1d20 + @mod", { mod: x.n.attack }).evaluate(), natural = attack.dice[0].results[0].result;
  const hit = (natural === 20) || ((natural !== 1) && (attack.total >= STRETCH_REFLEX));
  const damage = hit ? await new foundry.dice.Roll(x.formula).evaluate() : null;
  const r = hit ? hitStretch(stats, { taken: (w.taken ?? [])[s.i] ?? 0, steps }, damage.total, x.ignoreDR) : null;
  const line = !hit ? B("missed", { name }) : !r.dealt ? B("noDent", { name, damage: damage.total }) : B("struck", { name, dealt: r.dealt, left: Math.max(0, stats.hp - r.taken) });
  await foundry.documents.ChatMessage.implementation.create({ speaker, rolls: [attack, ...(damage ? [damage] : [])],
    content: `<div class="saga-effect-card"><p><strong>${esc(B("strikeTitle", { name }))}</strong> ${esc(x.weapon.name)}</p><p>${esc(B("attackLine", { total: attack.total, reflex: STRETCH_REFLEX }))}${damage ? ` · ${esc(B("damageLine", { total: damage.total }))}` : ""}</p><p>${esc(line)}</p></div>` });
  if ( hit && r.dealt ) await relay("hitOneStretch", { ...at, amount: damage.total, ignoreDR: x.ignoreDR });
}

/**
 * One stretch takes a hit, is broken outright (by Strength), or is set to what a long while at it came to. The clock moves on
 * by the time it took, and out of a fight the GM is told privately that it can be heard. Done by the GM's client.
 */
async function hitOne({ scene: id, wall: wid, i, amount = 0, ignoreDR = false, broken = false, set = null, seconds = 0, noise = "" }) {
  const scene = game.scenes.get(id), wall = scene?.walls.get(wid), w = wall?.flags?.[ID]?.wall, stats = wallStats(w);
  if ( noise ) await foundry.documents.ChatMessage.implementation.create({ speaker: { alias: B("title") }, whisper: game.users.filter(u => u.isGM).map(u => u.id), content: `<p>${esc(noise)}</p>` });
  if ( seconds > 0 ) await game.time.advance(seconds);
  if ( !stats || w.broken ) return;
  const parts = sections(wall, scene.grid.size), taken = parts.map((p, n) => (w.taken ?? [])[n] ?? 0), steps = parts.map((p, n) => (w.steps ?? [])[n] ?? 0), down = parts.map(() => false);
  let destroyed = false, dealt = 0;
  if ( set ) { taken[i] = set.taken; steps[i] = set.steps; down[i] = !!set.down; destroyed = !!set.destroyed; }
  else if ( broken ) down[i] = true;
  else if ( amount > 0 ) { const r = hitStretch(stats, { taken: taken[i], steps: steps[i] }, amount, ignoreDR); taken[i] = r.taken; steps[i] = r.steps; down[i] = r.down; destroyed = r.destroyed; dealt = r.dealt; }
  else return;
  if ( down[i] && !set && !broken ) await foundry.documents.ChatMessage.implementation.create({ speaker: { alias: B("title") }, content: `<div class="saga-effect-card"><p>${esc(B(destroyed ? "destroyed" : "disabled", { name: wallName(w), n: 1, dealt }))}</p></div>` });
  if ( !down.some(Boolean) ) return wall.update({ [`flags.${ID}.wall.taken`]: taken, [`flags.${ID}.wall.steps`]: steps });
  return cut(wall, parts, taken, steps, down);
}

/** A broken or worn stretch made whole again. */
async function mend(wall) {
  if ( !wall ) return;
  if ( !game.user.isGM ) return relay("mendWall", { scene: wall.parent.id, wall: wall.id });
  const w = wall.flags?.[ID]?.wall ?? {};
  return wall.update({ ...(w.broken ?? {}), [`flags.${ID}.wall.broken`]: null, [`flags.${ID}.wall.taken`]: [], [`flags.${ID}.wall.steps`]: [] });
}
