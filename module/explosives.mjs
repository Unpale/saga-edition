/**
 * Explosives and mines put down on the map, and what sets them off.
 *
 * One put down is a Region over the squares of its blast, so everyone sees what it will reach; all that is known of it is in the region's
 * flags.saga-edition.explosive:
 *   hazard   what it does (a hazard, its damage and radius already those of whoever set it), area and centre: where
 *   by       "timer" (goes off at world time `end`), "trigger" (the button above the clock of whoever set it) or "own" (a mine's own)
 *   state    "loose" (nothing is set to set it off yet) or "armed"
 *   setDc    the check to set its detonator (or its own trigger: the hazard's `ownDc`); dc: the check to disarm it (SAGA.charges)
 *   place    what the care in placing it does to the structure it lies against: { times, ignoreDR }
 *   gear     the items it was made of, given back when it is picked up; seen: whether the players know of it
 *   beam     a laser mine's line: { from, to, squares }: the square it lies in, the middle of the square its beam ends at, every square of the line
 *   side     the side (a token disposition) of the craft a launcher laid it from
 *   fixed    what it is fastened to: { token, dx, dy }, with how far its centre is from that token's corner; it goes where that goes
 *   links    the regions of the mines linked with it: they go off with it, each by itself
 *   waits    put down loose, it arms itself once nothing it reacts to is within its reach (a way of putting it down: `armsClear`)
 *   program  what a mine that is programmed was told to react to: { within, sizes, least, dc, ok }; ok once the check to program it was made
 *
 * A player's client asks and rolls; the GM's client puts things down, judges the checks and does the explosions. Which gear is a timer or a
 * trigger is the item's own field (`detonator`), and what a mine reacts to its hazard's (`senses`, `fuse`): no names are known here.
 */

import { sfx, hear, tickDown, ownsOf } from "./sounds.mjs";
import { SAGA } from "./config.mjs";
import { relay, onRelay } from "./relay.mjs";
import { inArea, areaSquares } from "./area.mjs";
import { showArea, clearArea } from "./placement.mjs";
import { spaceOf } from "./cover.mjs";
import { takeAction } from "./turn.mjs";
import { shownTime, leftText, startClock } from "./clock.mjs";
import { chargeTotal, chargeExtras, askShape, placeHazard, moreDice, togetherDice, hazardByName, hazardAttack, plain, variantOf } from "./hazards.mjs";

const ID = "saga-edition", USE = "mechanics-handle-explosives", PROGRAM = "use-computer-program-mine";
const X = (key, data) => data ? game.i18n.format(`SAGA.Explosive.${key}`, data) : game.i18n.localize(`SAGA.Explosive.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const dataOf = region => region?.flags?.[ID]?.explosive ?? null;
const chargesOn = scene => scene ? scene.regions.filter(r => dataOf(r)) : [];
/** On the floor of the scene that is looked at. */
const here = x => !x.level || !canvas.level || (x.level === canvas.level.id);
const Msg = () => foundry.documents.ChatMessage.implementation;
const say = (content, { gm = false, actor = null } = {}) => Msg().create({ speaker: actor ? Msg().getSpeaker({ actor }) : { alias: X("title") }, ...(gm ? { whisper: Msg().getWhisperRecipients("GM").map(u => u.id) } : {}), content: `<div class="saga-effect-card"><p>${esc(content)}</p></div>` });
const refuse = text => { ui.notifications.warn(text); return game.user.isGM; };

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** The check to set a detonator that takes this to disarm. The plain one: 10 to set, 15 to disarm. */
export const setDcFor = disarm => Math.max(SAGA.charges.set, disarm - SAGA.charges.easier);

/** What came of setting one: "armed", "loose" (it is not set) or "boom". safe: whoever sets it never sets it off by mistake. */
export const setResult = (total, dc, safe = false) => (total >= dc) ? "armed" : ((total <= dc - SAGA.charges.setBoom) && !safe) ? "boom" : "loose";

/** What came of disarming one: "loose", "armed" (nothing happens) or "boom". */
export const disarmResult = (total, dc) => (total >= dc) ? "loose" : (total <= dc - SAGA.charges.disarmBoom) ? "boom" : "armed";

/** What a placement check does to the structure it lies against. */
export function placement(total) {
  const best = [...SAGA.charges.place].reverse().find(p => total >= p.dc);
  return { times: best?.times ?? 1, ignoreDR: !!best };
}

/** The squares between a space and a point on the map: 0 when it lies in the space or at its edge. */
export function squaresTo(space, p, grid) {
  const d = Math.max(space.x - p.x, p.x - (space.x + space.w), space.y - p.y, p.y - (space.y + space.h), 0);
  return Math.ceil(d / grid - 1e-6);
}

/** Squares of an area as rectangles, a run along each row: the shapes of its region. */
export function rowsOf(squares, grid) {
  const rows = new Map();
  for ( const s of squares ) rows.set(s.y, [...(rows.get(s.y) ?? []), s.x]);
  const out = [];
  for ( const [y, xs] of rows ) {
    xs.sort((a, b) => a - b);
    let from = xs[0], last = xs[0];
    for ( const x of [...xs.slice(1), Infinity] ) { if ( x !== last + grid ) { out.push({ type: "rectangle", x: from, y, width: last + grid - from, height: grid }); from = x; } last = x; }
  }
  return out;
}

/* -------------------------------------------- */
/*  Putting one down                            */
/** The squares of a laser's line from one square to another, both counted: their upper left corners, in pixels. */
export function beamSquares(from, to, grid) {
  const di = Math.round((to.x - from.x) / grid), dj = Math.round((to.y - from.y) / grid), n = Math.max(Math.abs(di), Math.abs(dj));
  return Array.from({ length: n + 1 }, (_, k) => ({ x: from.x + (Math.round(n ? di * k / n : 0) * grid), y: from.y + (Math.round(n ? dj * k / n : 0) * grid) }));
}

/** How far the end of a laser's line is from its mine, square to square: the next square is 1, and past that a diagonal step counts as two. */
export function beamLength(from, to, grid) {
  const a = Math.abs(Math.round((to.x - from.x) / grid)), d = Math.abs(Math.round((to.y - from.y) / grid));
  return (Math.max(a, d) <= 1) ? Math.max(a, d) : a + d;
}

/** Whether a space ({ x, y, w, h } in pixels) lies on any of those squares. */
export const onBeam = (space, squares, grid) => (squares ?? []).some(q => (space.x < q.x + grid - 1e-6) && (q.x < space.x + space.w - 1e-6) && (space.y < q.y + grid - 1e-6) && (q.y < space.y + space.h - 1e-6));

/**
 * Whether what came near is what a mine was programmed for: of a size it was told (none told: any), and with it at least so many such
 * targets within its range. A mine not programmed, or whose programming failed, asks nothing.
 */
export function meetsProgram(program, { size = "", count = 1 } = {}) {
  if ( !program?.ok ) return true;
  const sizes = [...(program.sizes ?? [])];
  return (!sizes.length || sizes.includes(size)) && (count >= Math.max(1, program.least || 1));
}

/** Whether it can be fastened to something of that kind and size: only what its `fixesTo` names, of `fixesFrom` at least (a thing: of any size; a craft larger than any creature is large enough). */
export function mayFix(h, { kind = "", size = "" } = {}) {
  if ( ![...(h?.fixesTo ?? [])].includes(kind) ) return false;
  const order = Object.keys(SAGA.sizes), at = order.indexOf(size), least = order.indexOf(h.fixesFrom ?? "");
  return (kind === "object") || (least < 0) || ((at < 0) ? (kind === "vehicle") : (at >= least));
}

/** Every mine that goes off when this one does: those linked with it, those linked with them, itself first. links: id to the ids it is linked with. */
export function linkedWith(id, links) {
  const out = [id];
  for ( const at of out ) for ( const next of (links.get(at) ?? []) ) if ( links.has(next) && !out.includes(next) ) out.push(next);
  return out;
}

/** An area moved by so much. */
export const areaMoved = (area, dx, dy) => ({ ...area, ...Object.fromEntries(["centre", "origin", "from", "to"].filter(k => Number.isFinite(area?.[k]?.x)).map(k => [k, { ...area[k], x: area[k].x + dx, y: area[k].y + dy }])) });

/* -------------------------------------------- */

const kindOf = t => (t.actor.type === "vehicle") ? "vehicle" : (t.actor.system.noConstitution || t.actor.system.hasDroidSystems) ? "droid" : "creature";
/** The kind of thing a token is for what is fastened to it. */
const fixKind = t => ({ kind: t.flags?.[ID]?.thing ? "object" : kindOf(t), size: t.actor?.system.size ?? "" });
/** What a charge set by this token may be fastened to: whatever it is next to. The GM without one: what is targeted. */
const fixable = (h, token) => [...(h.fixesTo ?? [])].length ? (token ? token.parent.tokens.filter(t => (t !== token) && t.actor && !t.hidden && (!t.level || !token.level || (t.level === token.level)) && (squaresApartOf(token, t) <= 1)) : [...game.user.targets].map(t => t.document)).filter(t => t.actor && (game.user.isGM || mayFix(h, fixKind(t)))) : [];
const squaresApartOf = (a, b) => { const g = a.parent.grid.size, s = spaceOf(a), t = spaceOf(b); return Math.round(Math.max(s.x - (t.x + t.w), t.x - (s.x + s.w), s.y - (t.y + t.h), t.y - (s.y + s.h), -g) / g) + 1; };

const tokenOf = actor => actor?.token ?? actor?.getActiveTokens?.(false, true)?.find(t => t.parent === canvas.scene) ?? null;
/** A character's timers or triggers. (A copy made before the field was goes by what it was copied from.) */
async function detonators(actor, kind) {
  const pack = game.packs.get(`${ID}.equipment`), known = pack ? await pack.getIndex({ fields: ["system.detonator"] }) : [], of = i => i.system.detonator || (known.find(e => e.uuid === i._stats?.compendiumSource)?.system?.detonator ?? "");
  return (actor?.items ?? []).filter(i => (i.type === "equipment") && ((i.system.quantity ?? 1) > 0) && (of(i) === kind));
}

/** How it is to be set: asked once. */
async function askSet({ hazard, actor, most, token, extras = [], onto = [], unable = false }) {
  const h = hazard.system, mine = h.explosive === "mine", gm = game.user.isGM, has = { timer: (await detonators(actor, "timer")).length, trigger: (await detonators(actor, "trigger")).length };
  const ways = [...(mine ? ["own"] : []), "timer", "trigger"], open = w => (w === "own") || gm || (has[w] && !unable);
  const usual = ways.find(open) ?? ways[0];
  // A trigger that takes a check only where the mine is set in place: that is said with the way, and whoever cannot make it has the other ways.
  const loose = mine && (h.ownDc > 0) && (h.variants ?? []).some(v => v.noCheck), barred = loose && unable && !gm, first = barred ? h.variants.findIndex(v => v.noCheck) : -1;
  const chip = (name, value, on, label, off = false) => `<label class="saga-chip${off ? " off" : ""}"><input type="radio" name="${name}" value="${value}"${on ? " checked" : ""}${off ? " disabled" : ""}><span>${label}</span></label>`;
  const place = ["", "roll", ...(game.combat?.started ? [] : ["10", "20"])];
  return foundry.applications.api.DialogV2.prompt({ window: { title: X("setTitle", { name: hazard.name }), icon: "fa-solid fa-bomb" }, classes: ["saga", "saga-roll-window"], position: { width: 460 }, rejectClose: false,
    content: `<div class="saga-roll-dialog saga-attack saga-set-charge">
      <h4>${esc(X("setOffBy"))}</h4><div class="chips set">${ways.map(w => chip("by", w, w === usual, esc(X(`by.${w}`)) + (!open(w) ? ` <small>${esc(X((unable && has[w]) ? "takesTraining" : "none"))}</small>` : ((w === "own") && actor && !loose && (h.ownDc > 0)) ? ` <small>${esc(X("ownDc", { dc: h.ownDc }))}</small>` : ""), !open(w))).join("")}</div>
      <div class="form-group" data-for="timer"><label>${esc(X("after"))}</label><div class="form-fields"><input type="number" name="n" min="1" step="1" value="5"><select name="unit"><option value="6">${esc(X("rounds"))}</option><option value="60">${esc(X("minutes"))}</option></select></div></div>
      ${!mine && (most > 1) ? `<div class="form-group"><label>${esc(X("together"))}</label><div class="form-fields"><input type="number" name="count" min="1" max="${most}" step="1" value="1"><span class="readout" data-dice></span></div></div>` : ""}
      <div data-for="timer trigger"><h4>${esc(X("hard"))}</h4><div class="chips set">${SAGA.charges.disarmChoices.map((dc, i) => chip("dc", dc, !i, `${dc} <small>${esc(X("setsAt", { dc: setDcFor(dc) }))}</small>`)).join("")}</div></div>
      ${mine && (h.variants ?? []).length ? `<h4>${esc(X("laidHow"))}</h4><div class="chips set">${chip("way", "", first < 0, esc(X("laidSet")) + ((loose && actor) ? ` <small>${esc(barred ? X("takesTraining") : X("ownDc", { dc: h.ownDc }))}</small>` : ""), barred)}${h.variants.map((v, i) => chip("way", String(i), i === first, esc(v.label), barred && !v.noCheck)).join("")}</div>` : ""}
      ${onto.length ? `<h4>${esc(X("fixedTo"))}</h4><div class="chips set">${chip("fixed", "", true, esc(X("placing.no")))}${onto.map(t => chip("fixed", t.id, false, esc(t.name))).join("")}</div>` : ""}
      <h4>${esc(X("against"))}</h4><div class="chips set">${place.map(p => chip("place", p, !p, esc(X(`placing.${p || "no"}`)))).join("")}</div>
      ${extras.length ? `<h4>${esc(X("extra"))}</h4><div class="chips">${extras.map((e, i) => `<label class="saga-chip"><input type="checkbox" name="extra.${i}"><span>${esc(e.short)} <small>+${e.value}d</small></span></label>`).join("")}</div>` : ""}
      ${mine && (h.programDc > 0) ? `<div data-for="own"><h4>${esc(X("program.title"))}</h4>
        <div class="form-group"><label>${esc(X("program.within"))}</label><div class="form-fields"><input type="number" name="within" min="0" max="${Math.max(1, h.areaRadius ?? 1)}" step="1" value="${Number.isInteger(h.senses) ? h.senses : 1}"><span class="readout">${esc(X("program.squares"))}</span></div></div>
        <div class="form-group"><label>${esc(X("program.least"))}</label><div class="form-fields"><input type="number" name="least" min="1" step="1" value="1"><span class="readout">${esc(X("program.targets"))}</span></div></div>
        <div class="form-group"><label>${esc(X("program.sizes"))}</label></div><div class="chips">${Object.entries(SAGA.sizes).map(([k, v]) => `<label class="saga-chip"><input type="checkbox" name="size.${k}"><span>${esc(game.i18n.localize(v.label))}</span></label>`).join("")}</div>
        ${actor ? `<p class="hint">${esc(X("program.check", { dc: h.programDc }))}</p>` : ""}</div>` : ""}
      ${askShape(hazard, actor)}</div>`,
    render: (event, dialog) => {
      const form = dialog.element.querySelector("form") ?? dialog.element;
      const show = () => {
        const by = form.querySelector("[name=by]:checked")?.value, n = Number(form.querySelector("[name=count]")?.value ?? 1), dice = form.querySelector("[data-dice]");
        for ( const el of form.querySelectorAll("[data-for]") ) el.hidden = !el.dataset.for.split(" ").includes(by);
        if ( dice ) dice.textContent = moreDice(h.damage, chargeTotal(actor, "charge.dice", h.explosive) + extras.reduce((sum, e, i) => sum + (form.querySelector(`[name="extra.${i}"]`)?.checked ? e.value : 0), 0) + togetherDice(Math.max(1, Math.min(most, n))));
      };
      form.addEventListener("input", show); show();
    },
    ok: { label: X("pickSpot"), callback: (event, button) => new foundry.applications.ux.FormDataExtended(button.form).object } });
}

/**
 * Set an explosive or a mine: how, then where, then the check. From a character's gear, or (GM) from anywhere.
 * @param {Item} hazard  what it does
 * @param {object} o     { actor: who sets it, item: the gear it is, at: a point already picked }
 */
export async function setExplosive(hazard, { actor = null, item = null, at = null } = {}) {
  // (Shells from guns far away are called in, not put down.)
  if ( hazard.system.explosive === "strike" ) return (await import("./artillery.mjs")).callStrike(hazard, { actor, item });
  const token = tokenOf(actor), gm = game.user.isGM, mine = hazard.system.explosive === "mine";
  if ( !canvas?.ready ) return;
  if ( !token && !gm ) return refuse(X("noToken", { name: actor?.name ?? "" }));
  const most = item?.system.stackable ? Math.max(0, item.system.quantity) : 1;
  if ( !most ) return refuse(X("noneLeft", { name: item.name }));
  // (Setting a detonator, or a trigger that takes a check, is for the trained: said before anything is chosen. A mine that sets itself is for anybody.)
  const unable = !!actor && !actor.system.skills.mechanics?.trained, always = !mine || ((hazard.system.ownDc > 0) && !(hazard.system.variants ?? []).some(v => v.noCheck));
  if ( unable && always && !refuse(X("untrained", { name: actor.name })) ) return;
  const extras = await chargeExtras(actor, hazard.system.explosive), how = await askSet({ hazard, actor, most: gm && !item ? 20 : most, token, extras, onto: fixable(hazard.system, token), unable });
  if ( !how ) return;
  // What it is fastened to: a player is offered only what it holds on, the GM is told.
  const holder = how.fixed ? canvas.scene.tokens.get(how.fixed) : null;
  if ( holder && !mayFix(hazard.system, fixKind(holder)) && !refuse(X("noHold", { what: hazard.name, name: holder.name })) ) return;
  // (How it is put down is settled now, not as it goes off: dropped, its own trigger takes no check.)
  const way = (mine && (hazard.system.variants ?? []).length) ? (hazard.system.variants[((how.way ?? "") === "") ? -1 : Number(how.way)] ?? null) : null;
  const by = how.by ?? "own", ownDc = ((by === "own") && !way?.noCheck) ? (hazard.system.ownDc ?? 0) : 0, checks = !!actor && ((by !== "own") || (ownDc > 0));
  if ( checks && unable && !always && !refuse(X("untrained", { name: actor.name })) ) return;
  const h = plain(hazard), s = h.system, count = Math.max(1, Math.min(gm && !item ? 20 : most, Math.floor(Number(how.count) || 1)));
  if ( mine && (s.variants ?? []).length ) {
    // (What finds it goes by how it was put down: the DC of that way, and none that belongs to another.)
    const others = s.variants.map(v => v.noticeDc).filter(n => n > 0), seen = way?.noticeDc ?? 0;
    if ( others.length ) s.skills = [...(seen ? [{ ...(s.skills.find(k => (k.skill === "perception") && (k.dc === seen)) ?? { skill: "perception", dc: seen, text: "", ends: false }), requires: "" }] : []), ...s.skills.filter(k => (k.skill !== "perception") || (!seen && !others.includes(k.dc)))];
    Object.assign(s, variantOf(s, way));
  }
  const added = extras.filter((e, i) => how[`extra.${i}`]);
  s.damage = moreDice(s.damage, chargeTotal(actor, "charge.dice", s.explosive) + added.reduce((n, e) => n + e.value, 0) + togetherDice(count));
  if ( ["burst", "cord"].includes(s.area) ) s.areaRadius += chargeTotal(actor, "charge.radius", s.explosive);
  // Where: beside whoever sets it. The squares it will reach follow the pointer.
  let area = null;
  while ( !area ) {
    // (Fastened to something, a burst starts at the corner of it nearest whoever sets it.)
    area = (holder && (s.area === "burst") && !how.shape) ? { kind: "burst", radius: s.areaRadius, centre: cornerBy(holder, token) } : (at && (s.area === "burst") && !how.shape) ? { kind: "burst", radius: s.areaRadius, centre: canvas.grid.getSnappedPoint(at, { mode: CONST.GRID_SNAPPING_MODES.VERTEX }) } : await placeHazard(s, how.shape ?? "");
    if ( !area ) return clearArea();
    const spot = area.centre ?? area.origin;
    if ( holder && (squaresTo(spaceOf(holder), spot, canvas.grid.size) > 0) ) { ui.notifications.warn(X("onIt", { name: holder.name })); area = null; continue; }
    if ( !holder && token && (squaresTo(spaceOf(token), spot, canvas.grid.size) > 1) && !refuse(X("beside", { name: actor.name })) ) { if ( at ) return clearArea(); area = null; }
  }
  clearArea();
  // A laser mine's line: from the square it lies in to a solid surface no farther than its beam reaches.
  let beam = null;
  if ( mine && (by === "own") && (s.beam > 0) ) { beam = await pickBeam(area.centre ?? area.origin, s.beam); if ( !beam ) return; }
  // What a programmed mine is told to react to. (Put down by the GM with nobody setting it, it is as programmed.)
  const program = (mine && (by === "own") && (s.programDc > 0)) ? { within: Math.max(0, Math.min(Math.max(1, s.areaRadius ?? 1), Math.floor(Number(how.within) || 0))), least: Math.max(1, Math.floor(Number(how.least) || 1)),
    sizes: Object.keys(SAGA.sizes).filter(k => how[`size.${k}`]), dc: s.programDc, ok: !actor } : null;
  const seconds = (by === "timer") ? Math.min(SAGA.charges.longest, Math.max(1, Number(how.n) || 1) * Number(how.unit)) : (s.fuse ?? 0) * 6;
  if ( by === "own" && actor && !(await takeAction(actor, way?.action ? way.action : chargeTotal(actor, "charge.quickMine", "mine") ? "standard" : (item?.system.action || "fullRound"), { what: hazard.name })) ) return;
  const det = (checks && (by !== "own")) ? (await detonators(actor, by))[0] : null, dc = Number(how.dc) || SAGA.charges.disarm;
  const id = await relay("explosiveLay", { scene: canvas.scene.id, item: item?.uuid ?? "", count, detonator: det?.uuid ?? "", by, explosive: { hazard: h, area, centre: area.centre ?? area.origin, by, seconds, count, level: canvas.level?.id ?? "",
    state: (checks || ((by === "own") && way?.armsClear)) ? "loose" : "armed", ...(((by === "own") && way?.armsClear) ? { waits: true } : {}), end: null, dc, setDc: ownDc || setDcFor(dc), setter: actor?.uuid ?? "", setterName: actor?.name ?? "", safe: chargeTotal(actor, "charge.safe", s.explosive) > 0, breach: chargeTotal(actor, "charge.breach", s.explosive) > 0,
    ground: how.ground ?? "", place: { times: 1, ignoreDR: false }, seen: !!actor?.hasPlayerOwner, ...(beam ? { beam } : {}), ...(program ? { program } : {}),
    ...(holder ? { fixed: { token: holder.id, dx: (area.centre ?? area.origin).x - holder.x, dy: (area.centre ?? area.origin).y - holder.y } } : {}) } });
  if ( typeof id !== "string" ) return;
  if ( added.length ) await (await import("./effects.mjs")).markUsed(actor, added);
  if ( how.place ) await relay("explosivePlace", { scene: canvas.scene.id, id, actor: actor?.uuid ?? "", how: how.place });
  // (Its own trigger is part of setting it, and the action for that has been taken.)
  if ( checks ) return rollSet(canvas.scene, id, actor, by === "own");
  if ( program && actor ) return rollProgram(canvas.scene, id, actor, program.dc);
}

/** The corner of a token's space nearest another's. */
function cornerBy(holder, token) {
  const s = spaceOf(holder), m = token ? spaceOf(token) : s, c = { x: m.x + m.w / 2, y: m.y + m.h / 2 };
  return { x: (c.x > s.x + s.w / 2) ? s.x + s.w : s.x, y: (c.y > s.y + s.h / 2) ? s.y + s.h : s.y };
}

/** Where a laser mine's beam ends: a square with a wall at it, no farther from the mine's own square than the beam reaches. Null: called off. */
async function pickBeam(centre, reach) {
  const { pickPoint } = await import("./consoles.mjs"), g = canvas.grid.size, corner = p => canvas.grid.getTopLeftPoint(p);
  const gap = ([x1, y1, x2, y2], p) => { const dx = x2 - x1, dy = y2 - y1, k = Math.min(1, Math.max(0, ((p.x - x1) * dx + (p.y - y1) * dy) / ((dx * dx + dy * dy) || 1))); return Math.hypot(p.x - x1 - dx * k, p.y - y1 - dy * k); };
  for ( ;; ) {
    const p = await pickPoint(X("beam.pick", { n: reach }));
    if ( !p ) return null;
    // (The mine lies at a corner of the grid: its square is the one of the four there that the beam leaves through.)
    const to = corner(p), mid = { x: to.x + g / 2, y: to.y + g / 2 }, from = corner({ x: centre.x + Math.sign(mid.x - centre.x) * g / 4, y: centre.y + Math.sign(mid.y - centre.y) * g / 4 });
    const far = beamLength(from, to, g), solid = !canvas.scene.walls.size || canvas.scene.walls.some(w => w.move && (gap(w.c, mid) <= (g / 2) + 2));
    if ( !far ) { ui.notifications.warn(X("beam.same")); continue; }
    if ( (far > reach) && !refuse(X("beam.far", { n: far, most: reach })) ) continue;
    if ( !solid && !refuse(X("beam.surface")) ) continue;
    return { from, to: mid, squares: beamSquares(from, to, g) };
  }
}

/** The check that programs a mine. */
async function rollProgram(scene, id, actor, dc) {
  const { findUse, rollUse } = await import("./skilluse.mjs"), { promptCheck } = await import("./rolls.mjs");
  return rollUse(actor, "useComputer", findUse(PROGRAM, actor), { prompt: promptCheck, call: { id: `mineProgram:${scene.id}:${id}`, dc, hidden: false } });
}
/** What a mine was programmed for, in a line. */
const programText = p => [X((p.within === 1) ? "program.saysWithinOne" : "program.saysWithin", { n: p.within }), p.sizes?.length ? p.sizes.map(k => game.i18n.localize(SAGA.sizes[k]?.label ?? k)).join(", ") : "", (p.least > 1) ? X("program.saysLeast", { n: p.least }) : ""].filter(Boolean).join(" · ");

/** The check to set its detonator, or its own trigger where that takes one. */
async function rollSet(scene, id, actor, paid) {
  const x = dataOf(scene.regions.get(id)) ?? await new Promise(resolve => setTimeout(() => resolve(dataOf(scene.regions.get(id))), 500));
  return x ? roll(actor, `explosive:${scene.id}:${id}:set`, x.setDc, false, paid) : null;
}
async function roll(actor, call, dc, hidden, paid = false) {
  const { findUse, rollUse } = await import("./skilluse.mjs"), { promptCheck } = await import("./rolls.mjs"), found = findUse(USE, actor), use = (found && paid) ? { ...found, action: "", takesUnit: "" } : found;
  return use ? rollUse(actor, "mechanics", use, { prompt: promptCheck, call: { id: call, dc, hidden, job: call.split(":")[3] } }) : null;
}

/* -------------------------------------------- */
/*  On the GM's client                          */
/* -------------------------------------------- */

const change = (region, changes) => region.update(Object.fromEntries(Object.entries(changes).map(([k, v]) => [`flags.${ID}.explosive.${k}`, v])));
const seenAs = seen => seen ? CONST.REGION_VISIBILITY.ALWAYS : CONST.REGION_VISIBILITY.GAMEMASTER;

/** Take so many of an item, and give back what was taken. */
async function takeGear(uuid, n) {
  const item = uuid ? await fromUuid(uuid) : null;
  if ( !item?.parent ) return null;
  const o = item.toObject(), left = (item.system.quantity ?? 1) - n;
  delete o._id; if ( "quantity" in o.system ) o.system.quantity = n; if ( "container" in o.system ) o.system.container = "";
  // (Laid down, it remembers whose it was: taken up by somebody else it has no licence, as anything put away: licence.mjs.)
  o.flags = { ...(o.flags ?? {}), [ID]: { ...(o.flags?.[ID] ?? {}), holder: item.parent.uuid } };
  if ( item.system.stackable ) await item.update({ "system.quantity": Math.max(0, left) }); else await item.delete();
  return o;
}

async function lay({ scene: sceneId, item, detonator, count, explosive: x }, user) {
  const scene = game.scenes.get(sceneId), who = x.setter ? await fromUuid(x.setter) : null;
  if ( !scene || (!user.isGM && !who?.testUserPermission(user, "OWNER")) ) return false;
  x.gear = [await takeGear(item, count), await takeGear(detonator, 1)].filter(Boolean);
  if ( x.state === "armed" ) { Object.assign(x, started(x)); sfx("chargeSet", { scene, gm: !x.seen }); }
  const [region] = await scene.createEmbeddedDocuments("Region", [{ name: x.hazard.name, color: COLOR, visibility: seenAs(x.seen), levels: x.level ? [x.level] : [], shapes: rowsOf(areaSquares(x.area, scene.grid.size), scene.grid.size), flags: { [ID]: { explosive: x } } }]);
  if ( x.waits ) await armIfClear(region);
  return region.id;
}

/** What being armed sets going: the clock of a timer, or of a mine that goes off by itself so long after. (A stopped clock starts: outside a fight nothing else would count it down.) */
function started(x) {
  if ( (x.seconds > 0) && !game.combats.some(c => c.started) ) startClock();
  return { state: "armed", end: (x.seconds > 0) ? shownTime() + x.seconds : null, ...(x.waits ? { waits: false } : {}) };
}

/** Whether anything a mine would react to is within its reach now: those there, not dead. */
function anyoneNear(region) {
  const x = dataOf(region), h = x.hazard.system, scene = region.parent, grid = scene.grid.size, zone = { kind: "square", centre: x.centre, radius: Math.max(1, h.senses ?? 1) }, laidBy = laidFrom(x, scene);
  return scene.tokens.some(t => t.actor && !t.actor.statuses?.has("dead") && (!x.level || !t.level || (t.level === x.level)) && reactsTo(h, { kind: kindOf(t), side: t.disposition, setterSide: laidBy }) && inArea({ x: (t._source ?? t).x, y: (t._source ?? t).y, w: t.width * grid, h: t.height * grid }, zone, grid));
}
/** One that waits for that: nobody there any more, and it is armed. */
async function armIfClear(region) {
  const x = dataOf(region);
  if ( !x?.waits || (x.state === "armed") || anyoneNear(region) ) return;
  await change(region, started(x));
  sfx("chargeSet", { scene: region.parent, gm: !x.seen });
  return say(X("armedItself", { what: x.hazard.name }), { gm: !x.seen });
}
const armTheClear = scene => { if ( game.users.activeGM?.isSelf ) for ( const r of chargesOn(scene) ) if ( dataOf(r).waits ) armIfClear(r); };

/** Placed with care against a structure: the GM's own secret roll. */
async function placeWell({ scene: sceneId, id, actor: uuid, how }) {
  const region = game.scenes.get(sceneId)?.regions.get(id), x = dataOf(region), actor = uuid ? await fromUuid(uuid) : null;
  if ( !x ) return;
  const bonus = (actor?.system.skills?.mechanics?.total ?? 0) + (x.hazard.system.placeBonus ?? 0), taken = Number(how) || 0;
  const die = taken ? null : await new foundry.dice.Roll(`1d20 + ${bonus}`).evaluate(), total = die?.total ?? (taken + bonus), place = placement(total);
  await change(region, { place });
  await say(X(place.times > 1 ? "placedTimes" : place.ignoreDR ? "placedDR" : "placedPoor", { name: x.setterName || X("title"), what: x.hazard.name, total, times: place.times }), { gm: true });
}

/** The totals judged, by message: one raised afterwards (a Force Point) is judged again. */
const judged = new Map();
/** The time when this client last looked: a stopped clock does not tick. */
let lastSeen = 0;
export async function judge(message, again = false, here = false) {
  // (The check that programs a mine goes by a name of its own: `mineProgram:<scene>:<region>`.)
  const r = message.flags?.[ID]?.roll, [called, sceneId, id, did, other] = String(r?.call ?? "").split(":"), what = (called === "mineProgram") ? "explosive" : called, deed = (called === "mineProgram") ? "program" : did;
  if ( (what !== "explosive") || (!here && !game.users.activeGM?.isSelf) || !Number.isFinite(r.total) || (again && !(r.total > judged.get(message.id))) ) return;
  const region = game.scenes.get(sceneId)?.regions.get(id), x = dataOf(region), name = message.speaker?.alias ?? "";
  if ( !x ) return void judged.delete(message.id);
  judged.set(message.id, r.total);
  if ( deed === "set" ) {
    if ( x.state !== "loose" ) return;
    // (Only a detonator goes off in the hands of who sets it: a mine's own trigger badly set is merely not set.)
    const out = setResult(r.total, x.setDc, x.safe || (x.by === "own"));
    if ( out === "armed" ) { await change(region, started(x)); sfx("chargeSet", { scene: region.parent, gm: !x.seen }); return say(X("armed", { name, what: x.hazard.name })); }
    if ( out === "boom" ) { await say(X("slipped", { name, what: x.hazard.name })); return explode(region); }
    return again ? null : say(X("notSet", { name, what: x.hazard.name }));
  }
  // Linked with another of its kind: they go off together from now on.
  if ( deed === "link" ) {
    const to = region.parent.regions.get(other), y = dataOf(to);
    if ( !y || (x.links ?? []).includes(other) ) return;
    if ( r.total < x.hazard.system.linkDc ) return again ? null : say(X("notLinked", { name, what: x.hazard.name }));
    await change(region, { links: [...(x.links ?? []), other] });
    await change(to, { links: [...(y.links ?? []), region.id] });
    return say(X("linked", { name, what: x.hazard.name }));
  }
  if ( deed === "program" ) {
    if ( !x.program || x.program.ok ) return;
    if ( r.total >= (x.program.dc || 0) ) { await change(region, { "program.ok": true }); return say(X("program.done", { name, what: x.hazard.name, how: programText(x.program) })); }
    return again ? null : say(X("program.failed", { name, what: x.hazard.name }));
  }
  if ( x.state !== "armed" ) return;
  const out = disarmResult(r.total, x.dc);
  if ( out === "loose" ) { await change(region, { state: "loose", end: null }); return say(X("disarmed", { name, what: x.hazard.name })); }
  if ( out === "boom" ) { await say(X("wrongWire", { name, what: x.hazard.name })); return explode(region); }
  return again ? null : say(X("stillArmed", { name, what: x.hazard.name }));
}

const going = new Set();
/** It goes off: whoever and whatever is in its squares, and the walls that can break. also: the token that set it off, wherever its move has taken it since. */
export async function explode(region, also = "") {
  const x = dataOf(region), scene = region.parent;
  if ( !x || going.has(region.id) ) return;
  going.add(region.id);
  // (Those linked with it that are armed: one disarmed neither goes off nor passes it on. Read before it is gone.)
  const linked = (x.links ?? []).length ? linkedWith(region.id, new Map(chargesOn(scene).filter(r => (r === region) || (dataOf(r).state === "armed")).map(r => [r.id, dataOf(r).links ?? []]))).slice(1).map(id => scene.regions.get(id)).filter(Boolean) : [];
  const fixed = x.fixed ? scene.tokens.get(x.fixed.token) : null, own = x.hazard.system;
  await region.delete({ sagaBoom: { x: x.centre.x, y: x.centre.y, size: Math.max(2, (x.hazard.system.areaRadius ?? 1) + 1), sounds: ownsOf(x.hazard) } });
  await hazardAttack(x.hazard, { at: { scene, level: x.level, area: x.area, ground: x.ground, also, breach: x.breach,
    // (What it is fastened to: struck without a roll, and alone without its damage reduction, where the mine's fields say so. With nothing of the map's holding it, that is the wall it lies against.)
    near: { point: x.centre, ...x.place, ...((own.ignoresDR && own.drOnlyFixed && !fixed) ? { ignoreDR: true } : {}) }, ...(fixed ? { fixed: fixed.id, ...(own.hitsFixed ? { sure: fixed.id } : {}) } : {}) } });
  for ( const r of linked ) await explode(r, "");
}

/** What it is fastened to has moved: it goes along, and its squares with it. */
async function carryAlong(token) {
  if ( !game.users.activeGM?.isSelf ) return;
  const s = token._source;
  for ( const region of chargesOn(token.parent) ) {
    const x = dataOf(region);
    if ( x.fixed?.token !== token.id ) continue;
    const dx = s.x + x.fixed.dx - x.centre.x, dy = s.y + x.fixed.dy - x.centre.y, g = token.parent.grid.size;
    if ( !dx && !dy ) continue;
    const area = areaMoved(x.area, dx, dy);
    await region.update({ shapes: rowsOf(areaSquares(area, g), g), [`flags.${ID}.explosive.area`]: area, [`flags.${ID}.explosive.centre`]: { x: x.centre.x + dx, y: x.centre.y + dy } });
  }
}

/** The other mines on the map that this one may be linked with: those with the same field, not linked with it yet. (No distance is printed for it.) */
const linkable = (scene, region, token) => chargesOn(scene).filter(r => (r !== region) && (dataOf(r).hazard.system.linkDc > 0) && (dataOf(r).hazard.name === dataOf(region).hazard.name) && !(dataOf(region).links ?? []).includes(r.id) && (dataOf(r).seen || game.user.isGM) && here(dataOf(r)));

/** Timers that ran out. Told by the clock as it is shown, so one of half a minute does not wait for the next minute. */
function timersDue() {
  if ( !game.users.activeGM?.isSelf ) return;
  const now = shownTime();
  for ( const scene of game.scenes ) for ( const r of chargesOn(scene) ) { const x = dataOf(r); if ( (x.state === "armed") && Number.isFinite(x.end) && (x.end <= now) ) explode(r); }
}

/** Set off by whoever holds its trigger. */
async function fire({ scene, id }, user) {
  const region = game.scenes.get(scene)?.regions.get(id), x = dataOf(region);
  if ( !x || (x.state !== "armed") ) return false;
  if ( !user.isGM && !(((x.by === "trigger") || ((x.by === "own") && x.hazard.system.commandAction)) && (await fromUuid(x.setter))?.testUserPermission(user, "OWNER")) ) return false;
  await explode(region);
  return true;
}

/** Those the players do not know of; and one found. (For whoever searches: module/dangers.mjs.) */
export const hiddenCharges = scene => chargesOn(scene).filter(r => !dataOf(r).seen).map(r => ({ region: r, centre: dataOf(r).centre, hazard: dataOf(r).hazard }));
export const revealCharge = region => region.update({ visibility: seenAs(true), [`flags.${ID}.explosive.seen`]: true });

/** The way a token went, square by square: every one along it counts, not only where it stops. */
export function pathOf(movement, grid) {
  const ends = [movement.origin, ...(movement.passed?.waypoints ?? [movement.destination])];
  return ends.flatMap((p, i) => { const q = ends[i + 1]; if ( !q ) return [p]; const n = Math.max(1, Math.round(Math.max(Math.abs(q.x - p.x), Math.abs(q.y - p.y)) / grid)); return Array.from({ length: n }, (_, k) => ({ x: p.x + (q.x - p.x) * k / n, y: p.y + (q.y - p.y) * k / n })); });
}

/**
 * Whether a mine reacts to what came near: only to the kinds it names (`reactsTo`; none named: to anything), and one that tells friend
 * from foe (`sparesSetter`) not to the side of whoever set it.
 * @param {object} h     The mine's fields
 * @param {object} who   { kind: "creature"|"droid"|"vehicle", side, setterSide }: sides as token dispositions, null where unknown
 */
export function reactsTo(h, who) {
  const kinds = [...(h?.reactsTo ?? [])];
  if ( kinds.length && !kinds.includes(who.kind) ) return false;
  return !(h?.sparesSetter && (who.setterSide !== null) && (who.setterSide !== undefined) && (who.side === who.setterSide));
}

/**
 * The checks a craft's crew has to notice a mine it is about to run into (the mine's skills that keep it from happening), each with the
 * station that makes it: the pilot's where none is named. A check for a station the craft does not have is not there.
 * @param {object[]} skills    The mine's `skills`
 * @param {string[]} stations  The roles of the craft's stations
 * @returns {{index: number, skill: string, dc: number, role: string}[]}
 */
export function noticeChecks(skills, stations) {
  return [...(skills ?? [])].map((s, index) => ({ index, skill: s.skill, dc: s.dc, role: s.station || "pilot", avoids: !!s.avoids })).filter(c => c.avoids && stations.includes(c.role)).map(({ avoids, ...c }) => c);
}

/** Whether a mine is no secret to whoever comes to it: one of the side that laid it, or one the players have been shown and a craft of theirs. */
export const mineKnown = (x, side, setterSide, friendly) => ((setterSide !== null) && (setterSide !== undefined) && (side === setterSide)) || (!!x.seen && (side === friendly));

/** The side of whoever set one: of their token on that map, or the one their tokens have. (One laid from a craft keeps the side of that craft, `side`: its gunner has no token of their own.) */
function laidFrom(x, scene) {
  if ( Number.isInteger(x.side) ) return x.side;
  const setter = x.setter ? fromUuidSync(x.setter) : null;
  return (setter ? (scene.tokens.find(t => t.actor === setter) ?? setter.prototypeToken) : null)?.disposition ?? null;
}

/** Somebody came near a mine: the GM says whether it goes off. */
function stepped(token, movement) {
  if ( game.users.activeGM?.isSelf ) nearMines(token, movement);
}

/**
 * The mines a move sets off, each told to the GM on a card with its button. A mine with a beam reacts to whoever enters a square of its
 * line; any other to whoever comes within its range (as programmed, if it was). What it does not react to passes by.
 */
export function nearMines(token, movement) {
  if ( !token.actor ) return [];
  const grid = token.parent.grid.size, size = { w: token.width * grid, h: token.height * grid }, path = pathOf(movement, grid), out = [];
  for ( const region of chargesOn(token.parent) ) {
    const x = dataOf(region), h = x.hazard.system, beam = x.beam?.squares?.length ? x.beam.squares : null, program = x.program?.ok ? x.program : null, reach = program ? program.within : h.senses;
    if ( (x.by !== "own") || (x.state !== "armed") || (!beam && !Number.isInteger(reach)) ) continue;
    // (What it does not react to passes by: a creature over a mine for vehicles, a friend of whoever set a mine that tells them apart.)
    const laidBy = laidFrom(x, token.parent);
    const counts = t => reactsTo(h, { kind: kindOf(t), side: t.disposition, setterSide: laidBy }) && meetsProgram(program, { size: t.actor.system.size ?? "", count: Infinity });
    if ( !counts(token) ) continue;
    const zone = { kind: "square", centre: x.centre, radius: Math.max(1, reach ?? 1) }, inside = (p, s = size) => beam ? onBeam({ ...p, ...s }, beam, grid) : inArea({ ...p, ...s }, zone, grid);
    if ( inside(path[0]) || !path.some(p => inside(p)) ) continue;
    // (Told to wait for so many: those of the kind it reacts to that are in its range already count with whoever came.)
    const others = program ? token.parent.tokens.filter(t => (t !== token) && t.actor && !t.hidden && counts(t) && inside({ x: t.x, y: t.y }, { w: t.width * grid, h: t.height * grid })).length : 0;
    if ( !meetsProgram(program, { size: token.actor.system.size ?? "", count: 1 + others }) ) continue;
    out.push(region.id);
    // A craft about to run into one it does not know of: its pilot, and the officer the mine names, may notice it as a reaction; then it stops short.
    const craft = (token.actor.type === "vehicle") ? token.actor : null, before = path[Math.max(0, path.findIndex(p => inside(p)) - 1)];
    const checks = (craft && !mineKnown(x, token.disposition, laidBy, CONST.TOKEN_DISPOSITIONS.FRIENDLY)) ? noticeChecks(h.skills, (craft.system.stations ?? []).map(st => st.role)) : [];
    const who = role => { const st = (craft.system.stations ?? []).find(s => s.role === role), a = st?.actor ? fromUuidSync(st.actor) : null; return (a && (a.type !== "vehicle")) ? a.name : X("notice.crew"); };
    Msg().create({ whisper: Msg().getWhisperRecipients("GM").map(u => u.id), speaker: { alias: x.hazard.name }, content: `<div class="saga-effect-card"><p>${esc(X(beam ? "beam.crossed" : "near", { name: token.name, what: x.hazard.name }))}</p>
      ${checks.map(c => `<button type="button" data-saga-mine-notice="${token.parent.id}:${region.id}:${token.id}:${c.index}:${Math.round(before.x)}:${Math.round(before.y)}"><i class="fa-solid fa-eye" inert></i> ${esc(X("notice.check", { skill: game.i18n.localize(`SAGA.Skill.${c.skill}`), dc: c.dc, who: who(c.role), role: game.i18n.localize(`SAGA.Vehicle.roles.${c.role}`) }))}</button>`).join("")}
      <button type="button" data-saga-explode="${token.parent.id}:${region.id}:${token.id}"><i class="fa-solid fa-burst" inert></i> ${esc(X("setOff"))}</button></div>` });
  }
  return out;
}

/**
 * A reaction of the crew to a mine just ahead: the check of whoever has the station; made, the players are shown the mine and the craft stops
 * on the last square before it, for its pilot to go another way. Pressed by the GM on the mine's card.
 */
async function noticeMine(sceneId, id, tokenId, index, x0, y0) {
  const scene = game.scenes.get(sceneId), region = scene?.regions.get(id), x = dataOf(region), token = scene?.tokens.get(tokenId), craft = token?.actor;
  const check = x ? noticeChecks(x.hazard.system.skills, (craft?.system?.stations ?? []).map(st => st.role)).find(c => c.index === Number(index)) : null;
  if ( !check || (craft?.type !== "vehicle") ) return;
  const V = await import("./vehicle.mjs"), crew = V.crewNumbers(craft, V.occupantOf(craft, check.role));
  const r = await V.crewCheck(craft, crew, { skill: check.skill, dc: check.dc, role: check.role, quiet: true, title: X("notice.title", { what: x.hazard.name }) });
  if ( !r?.pass ) return say(X("notice.missed", { name: crew.name, what: x.hazard.name }), { gm: true });
  await revealCharge(region);
  await token.update({ x: Number(x0), y: Number(y0), action: "displace" }, { sagaPushed: true, animate: false });
  return say(X("notice.made", { name: crew.name, craft: token.name, what: x.hazard.name }));
}

/* -------------------------------------------- */
/*  On the map                                  */
/* -------------------------------------------- */

const COLOR = "#f07a66", ALERT = 0xF07A66, AMBER = 0xF0A83A, HULL = 0x18202C, EDGE = 0x647590;
let layer = null;

function draw() {
  if ( !canvas?.ready ) return;
  if ( layer && !layer.destroyed ) layer.destroy({ children: true });
  layer = canvas.controls.addChild(new PIXI.Container());
  const scene = canvas.scene, s = scene.grid.size * 0.36, { PreciseText } = foundry.canvas.containers;
  for ( const region of chargesOn(scene) ) {
    const x = dataOf(region);
    if ( (!x.seen && !game.user.isGM) || !here(x) ) continue;
    const box = layer.addChild(new PIXI.Container()), g = box.addChild(new PIXI.Graphics()), live = x.state === "armed";
    box.position.set(x.centre.x, x.centre.y); box.sagaCharge = region.id; box.alpha = x.seen ? 1 : 0.65;
    // (A laser mine's line: a thin thread of light to where it ends, with a point there.)
    if ( x.beam?.to ) { const to = { x: x.beam.to.x - x.centre.x, y: x.beam.to.y - x.centre.y }, thread = box.addChild(new PIXI.Graphics());
      thread.lineStyle(Math.max(1, s * 0.035), ALERT, live ? 0.55 : 0.25).moveTo(0, 0).lineTo(to.x, to.y).lineStyle(0).beginFill(ALERT, live ? 0.7 : 0.3).drawCircle(to.x, to.y, s * 0.07).endFill(); }
    g.lineStyle(Math.max(1.5, s * 0.06), live ? ALERT : EDGE, 1).beginFill(HULL, 0.95).drawRoundedRect(-s / 2, -s * 0.36, s, s * 0.72, s * 0.08).endFill();
    g.lineStyle(0).beginFill(0x8C5A3C); for ( let i = 0; i < 3; i++ ) g.drawRect(-s * 0.38 + i * s * 0.27, -s * 0.2, s * 0.21, s * 0.44); g.endFill();
    g.beginFill(live ? ALERT : EDGE).drawCircle(s * 0.36, -s * 0.24, s * 0.09).endFill();
    const label = box.addChild(new PreciseText(region.name, PreciseText.getTextStyle({ fontSize: Math.max(14, scene.grid.size * 0.17), fontFamily: "Signika" })));
    label.anchor.set(0.5, 1); label.position.set(0, -s * 0.6); label.visible = false;
    const ring = box.addChild(new PIXI.Graphics()); ring.lineStyle(Math.max(2, s * 0.07), AMBER, 1).drawRoundedRect(-s * 0.66, -s * 0.54, s * 1.32, s * 1.08, s * 0.1); ring.visible = false;
    box.eventMode = "static"; box.interactiveChildren = false; box.cursor = "pointer"; box.hitArea = new PIXI.Rectangle(-s * 0.7, -s * 0.6, s * 1.4, s * 1.2);
    box.on("pointerover", () => { ring.visible = label.visible = true; showArea(x.area); }).on("pointerout", () => { ring.visible = label.visible = false; clearArea(); })
      .on("pointerdown", event => { if ( event.button !== 0 ) return; event.stopPropagation(); menu(scene, region.id); });
  }
  inView();
}
function inView() {
  if ( !layer || layer.destroyed ) return;
  const free = !canvas.visibility?.tokenVision || (game.user.isGM && !canvas.tokens.controlled.length);
  for ( const c of layer.children ) c.visible = free || canvas.visibility.testVisibility({ x: c.x, y: c.y }, { tolerance: canvas.grid.size / 2 });
}

/** The blast, on everyone's map: a ring that runs out over its squares. */
export function flash({ x, y, size }) {
  if ( !canvas?.ready ) return;
  const g = canvas.controls.addChild(new PIXI.Graphics()), full = size * canvas.grid.size, start = performance.now(), still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const step = () => {
    const t = Math.min(1, (performance.now() - start) / 700);
    if ( g.destroyed ) return canvas.app.ticker.remove(step);
    const r = full * (still ? 1 : 1 - (1 - t) ** 3);
    g.clear().beginFill(0xFFE0A0, 0.55 * (1 - t)).drawCircle(x, y, r * 0.8).endFill().lineStyle(canvas.grid.size * 0.14 * (1 - t) + 1, ALERT, 1 - t).drawCircle(x, y, r);
    if ( t >= 1 ) { canvas.app.ticker.remove(step); g.destroy(); }
  };
  canvas.app.ticker.add(step);
}

/** What can be done with one that lies there, by the token at hand. */
async function menu(scene, id) {
  const region = scene.regions.get(id), x = dataOf(region), gm = game.user.isGM, { sitter } = await import("./consoles.mjs"), token = sitter(scene), actor = token?.actor ?? null;
  if ( !x ) return;
  const near = token && (squaresTo(spaceOf(token), x.centre, scene.grid.size) <= 1), armed = x.state === "armed", mine = !!x.setter && !!fromUuidSync(x.setter)?.isOwner;
  const facts = [X(armed ? "isArmed" : x.waits ? "isWaiting" : "isLoose"), (gm || mine) ? `${X(`by.${x.by}`)}${x.seconds ? ` (${leftText(armed && x.end ? x.end - shownTime() : x.seconds)})` : ""}` : "", (gm || mine) && x.by !== "own" ? X("dcs", { dc: x.dc }) : "", (gm || mine) ? X("damage", { damage: x.hazard.system.damage }) : "", ((gm || mine) && x.program) ? (x.program.ok ? programText(x.program) : X("program.not")) : "",
    x.fixed ? X("onto", { name: scene.tokens.get(x.fixed.token)?.name ?? "?" }) : "", ((gm || mine) && x.links?.length) ? X("linkedTo", { n: linkedWith(id, new Map(chargesOn(scene).map(r => [r.id, dataOf(r).links ?? []]))).length - 1 }) : ""].filter(Boolean), others = (near && actor && (x.hazard.system.linkDc > 0) && (gm || mine)) ? linkable(scene, region) : [];
  const can = [near && actor && armed ? ["disarm", "fa-scissors"] : null, near && actor && !armed && ((x.by !== "own") || (x.hazard.system.ownDc > 0)) ? ["set", "fa-screwdriver-wrench"] : null, near && actor && !armed ? ["take", "fa-hand"] : null, near && actor && x.program && !x.program.ok && (gm || mine) ? ["program", "fa-microchip"] : null, others.length ? ["link", "fa-link"] : null,
(armed && (x.by === "own") && x.hazard.system.commandAction && (gm || mine)) ? ["command", "fa-tower-broadcast"] : null,
    gm ? [x.seen ? "hide" : "show", x.seen ? "fa-eye-slash" : "fa-eye"] : null, gm && !armed ? ["arm", "fa-toggle-on"] : null, gm ? ["setOff", "fa-burst"] : null, gm ? ["remove", "fa-trash"] : null].filter(Boolean);
  if ( !can.length ) return ui.notifications.info(X("tooFar", { what: region.name }));
  const did = await foundry.applications.api.DialogV2.wait({ window: { title: region.name, icon: "fa-solid fa-bomb" }, classes: ["saga", "saga-roll-window"], position: { width: 400 }, rejectClose: false, content: `<p>${esc(facts.join(" · "))}</p>`,
    buttons: can.map(([action, icon]) => ({ action, label: X(`do.${((action === "set") && (x.by === "own")) ? "setOwn" : action}`), icon: `fa-solid ${icon}` })) });
  if ( !did ) return;
  if ( did === "disarm" ) {
    const kit = SAGA.charges.kit.toLowerCase();
    if ( !actor.items.some(i => i.name.toLowerCase().includes(kit)) && !refuse(X("noKit", { name: actor.name, kit: SAGA.charges.kit })) ) return;
    return roll(actor, `explosive:${scene.id}:${id}:disarm`, x.dc, !gm);
  }
  if ( did === "set" ) return roll(actor, `explosive:${scene.id}:${id}:set`, x.setDc, false);
  if ( did === "program" ) return rollProgram(scene, id, actor, x.program.dc);
  // Linked with another: which, where there are several; the check is the mine's own (linkDc), once for each it is linked with.
  if ( did === "link" ) {
    const far = r => squaresTo(spaceOf(token), dataOf(r).centre, scene.grid.size), to = (others.length === 1) ? others[0].id : await foundry.applications.api.DialogV2.wait({ window: { title: X("do.link"), icon: "fa-solid fa-link" }, classes: ["saga", "saga-roll-window"], position: { width: 400 }, rejectClose: false, content: "",
      buttons: others.sort((a, b) => far(a) - far(b)).map(r => ({ action: r.id, label: X("away", { name: r.name, n: far(r) }), icon: "fa-solid fa-bomb" })) });
    return scene.regions.get(to) ? roll(actor, `explosive:${scene.id}:${id}:link:${to}`, x.hazard.system.linkDc, false) : null;
  }
  if ( did === "take" ) return relay("explosiveTake", { scene: scene.id, id, actor: actor.uuid });
  // Set off by command of whoever laid it: the action its field names, of the one who laid it where that is a character.
  if ( did === "command" ) {
    const setter = x.setter ? fromUuidSync(x.setter) : null;
    if ( setter && (setter.type !== "vehicle") && !(await (await import("./turn.mjs")).needAction(setter, x.hazard.system.commandAction, { what: `${X("do.command")} (${region.name})` })) ) return;
    return relay("explosiveFire", { scene: scene.id, id });
  }
  if ( did === "setOff" ) return explode(region);
  if ( did === "remove" ) return region.delete();
  if ( did === "arm" ) return change(region, started(x));
  return region.update({ visibility: seenAs(did === "show"), [`flags.${ID}.explosive.seen`]: did === "show" });
}

/* -------------------------------------------- */
/*  The bar above the clock                     */
/* -------------------------------------------- */

let bar = null, shown = "", cover = null;

/** Those this user sees there: their own triggers, and every timer they know of. The GM: all that is set. */
function rows() {
  const gm = game.user.isGM, scene = canvas?.ready ? canvas.scene : null;
  return chargesOn(scene).map(r => ({ id: r.id, name: r.name, x: dataOf(r) })).filter(({ x }) => (x.state === "armed") && (gm || x.seen)).map(({ id, name, x }) => {
    const mine = !!x.setter && !!fromUuidSync(x.setter)?.isOwner;
    return (Number.isFinite(x.end) && (gm || mine || (x.by === "timer"))) ? { id, name, end: x.end } : ((x.by === "trigger") && (gm || mine)) ? { id, name, trigger: true } : null;
  }).filter(Boolean);
}

function drawBar() {
  const list = rows(), key = JSON.stringify([list, cover]);
  if ( !list.length ) { bar?.remove(); bar = null; shown = ""; return; }
  if ( !bar?.isConnected ) { bar = document.createElement("section"); bar.id = "saga-charges"; bar.className = "saga saga-dialog"; document.body.append(bar); shown = ""; }
  if ( key !== shown ) {
    shown = key;
    bar.innerHTML = list.map(r => `<div class="charge" data-id="${r.id}"><span class="what">${esc(r.name)}</span>${r.end ? `<span class="left" data-end="${r.end}"></span>`
      : `<button type="button" class="detonate${cover === r.id ? " open" : ""}" aria-label="${esc(X(cover === r.id ? "detonate" : "lift"))}"><span class="lid"></span><b>${esc(X(cover === r.id ? "detonate" : "lift"))}</b></button>`}</div>`).join("");
    for ( const b of bar.querySelectorAll(".detonate") ) b.addEventListener("click", () => press(b.closest("[data-id]").dataset.id));
    for ( const el of bar.querySelectorAll(".charge") ) el.addEventListener("pointerenter", () => { const x = dataOf(canvas.scene?.regions.get(el.dataset.id)); if ( x ) showArea(x.area); });
    for ( const el of bar.querySelectorAll(".charge") ) el.addEventListener("pointerleave", () => clearArea());
  }
  for ( const el of bar.querySelectorAll("[data-end]") ) { const left = Number(el.dataset.end) - shownTime(); el.textContent = leftText(left); el.classList.toggle("soon", left <= 12); }
  const clock = document.getElementById("saga-clock")?.getBoundingClientRect(), players = document.getElementById("players")?.getBoundingClientRect(), over = clock ?? players;
  bar.style.left = `${Math.max(8, over?.left ?? 8)}px`;
  // Above the clock; under it where it was dragged to the top of the window.
  const high = bar.offsetHeight, top = (over?.top ?? innerHeight - 72) - high - 6;
  bar.style.top = `${top >= 0 ? top : (over.bottom + 6)}px`;
}

/** The first press lifts the cover, the second sets it off; left alone, the cover falls shut. */
let falls = null;
async function press(id) {
  clearTimeout(falls);
  if ( cover !== id ) { cover = id; falls = setTimeout(() => { cover = null; drawBar(); }, 5000); return drawBar(); }
  cover = null; clearArea(); drawBar();
  const scene = canvas.scene, x = dataOf(scene.regions.get(id)), actor = x?.setter ? fromUuidSync(x.setter) : null, token = tokenOf(actor);
  if ( !x ) return;
  if ( token ) {
    const far = squaresTo(spaceOf(token), x.centre, scene.grid.size);
    if ( (far > SAGA.charges.reach) && !refuse(X("outOfReach", { n: far, most: SAGA.charges.reach })) ) return;
    if ( !(await takeAction(actor, "swift", { what: X("detonate") })) ) return;
  }
  return relay("explosiveFire", { scene: scene.id, id });
}

/* -------------------------------------------- */

/** Called at init. */
export function registerExplosives() {
  onRelay("explosiveLay", lay);
  onRelay("explosivePlace", placeWell);
  onRelay("explosiveFire", fire);
  onRelay("explosiveTake", async ({ scene, id, actor: uuid }, user) => {
    const region = game.scenes.get(scene)?.regions.get(id), x = dataOf(region), actor = await fromUuid(uuid);
    if ( !x || (x.state === "armed") || !actor?.testUserPermission(user, "OWNER") ) return false;
    if ( x.gear?.length ) await actor.createEmbeddedDocuments("Item", x.gear);
    await region.delete();
    return true;
  });
  // Dragged from a character's gear onto the map, or (GM) from a compendium: set there.
  Hooks.on("dropCanvasData", (canvas, data) => {
    if ( data.type !== "Item" ) return;
    const known = fromUuidSync(data.uuid), mayBe = (known?.type === "hazard") || (known?.type === "equipment");
    if ( !mayBe || !(game.user.isGM || known.parent?.isOwner) ) return;
    (async () => {
      const item = await fromUuid(data.uuid), hazard = (item.type === "hazard") ? item : item.system.hazard ? await hazardByName(item.system.hazard) : null;
      if ( hazard?.system.explosive ) return setExplosive(hazard, { at: { x: data.x, y: data.y }, ...(item.parent ? { actor: item.parent, item: (item.type === "hazard") ? null : item } : {}) });
    })();
  });
  Hooks.on("canvasReady", () => { draw(); drawBar(); });
  for ( const hook of ["createRegion", "updateRegion", "deleteRegion"] ) Hooks.on(hook, (region, ...more) => {
    if ( !dataOf(region) ) return;
    const boom = (hook === "deleteRegion") ? more[0]?.sagaBoom : null;
    if ( boom && ((region.parent === canvas?.scene) || game.user.isGM) ) hear("explosion", { own: boom.sounds });
    if ( region.parent === canvas?.scene ) { if ( boom ) flash(boom); clearArea(); draw(); drawBar(); }
  });
  Hooks.on("sightRefresh", inView);
  Hooks.on("updateToken", (token, changes) => { if ( ("x" in changes) || ("y" in changes) ) { carryAlong(token); armTheClear(token.parent); } });
  Hooks.on("deleteToken", token => armTheClear(token.parent));
  Hooks.on("updateWorldTime", timersDue);
  Hooks.on("moveToken", (token, movement, options) => { if ( !options?.sagaPushed ) stepped(token, movement); });
  Hooks.once("ready", () => setInterval(() => { timersDue(); if ( bar ) drawBar(); if ( shownTime() !== lastSeen ) tickDown(chargesOn(canvas?.scene).map(dataOf).filter(x => (x.state === "armed") && Number.isFinite(x.end) && (x.seen || game.user.isGM)).map(x => x.end), lastSeen = shownTime()); }, 1000));
  Hooks.on("createChatMessage", message => judge(message));
  Hooks.on("updateChatMessage", message => { if ( judged.has(message.id) ) judge(message, true); });
  Hooks.on("renderChatMessageHTML", (message, html) => {
    for ( const b of html.querySelectorAll("[data-saga-mine-notice]") ) {
      if ( !game.user.isGM ) { b.remove(); continue; }
      b.addEventListener("click", () => { b.disabled = true; noticeMine(...b.dataset.sagaMineNotice.split(":")); });
    }
    for ( const b of html.querySelectorAll("[data-saga-explode]") ) {
      if ( !game.user.isGM ) { b.remove(); continue; }
      b.addEventListener("click", () => { b.disabled = true; const [scene, id, by] = b.dataset.sagaExplode.split(":"), region = game.scenes.get(scene)?.regions.get(id); if ( region ) explode(region, by); });
    }
  });
}
