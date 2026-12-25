/**
 * The ground of the star chart: what the worlds are marked on.
 *
 *     With no picture chosen, the galaxy is drawn by code: its haze of stars seen from above, the regions as bands outward
 *     from the middle with the uncharted side to the west, the standard grid lettered across and numbered down, the major
 *     hyperlanes, and every known world that has a square, as a faint dot until the GM marks it. Closer views name more.
 *     With a picture of the GM's own, the GM may line the grid up with it (two crossings pointed at and named): the grid can
 *     then be shown over the picture, and known worlds are put at their squares on it too. A picture not lined up works as
 *     ever: worlds are marked by clicking.
 *
 *     Hyperlanes are drawn and named, no more: the rules give them no effect, and a plotted course does not follow them.
 *
 * The arithmetic and the data are in galaxy-grid.mjs. Kept in the chart's setting: map.grid (a frame, for a picture lined
 * up), map.showGrid, map.lanes (true or false once the GM has switched them; by itself on over the drawn galaxy, off over a picture).
 */
import { SQUARES, LANES, LAYOUT, extent, frameOf, frameFrom, cleanFrame, toPicture, crossingOf, letterOf, parseSquare, placeOfWorld, tierOf, lanePath, smoothPath, eased, midway, stars } from "./galaxy-grid.mjs";
import { WORLDS } from "./worlds-data.mjs";

const ID = "saga-edition";
const G = (key, data) => data ? game.i18n.format(`SAGA.Galaxy.${key}`, data) : game.i18n.localize(`SAGA.Galaxy.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const pct = n => `${Math.round(n * 10000) / 100}%`;
const n1 = v => Math.round(v * 10) / 10;

/* -------------------------------------------- */
/*  Which ground                                */
/* -------------------------------------------- */

const EXTENT = extent(), DRAWN = frameOf(EXTENT);

/**
 * The ground a chart has: "drawn" (the galaxy by code), "lined" (a picture with the grid lined up) or "plain" (a picture).
 * `frame`: where the grid lies on it (none on a plain picture); `ratio`: width to height.
 */
export function groundOf(data) {
  if ( !data.map.img ) return { kind: "drawn", frame: DRAWN, ratio: (EXTENT.x1 - EXTENT.x0) / (EXTENT.y1 - EXTENT.y0) };
  const frame = cleanFrame(data.map.grid);
  return { kind: frame ? "lined" : "plain", frame, ratio: (data.map.w || 16) / (data.map.h || 10) };
}
/** Whether the hyperlanes are shown on it. */
export const lanesOn = (data, ground = groundOf(data)) => !!ground.frame && ((typeof data.map.lanes === "boolean") ? data.map.lanes : (ground.kind === "drawn"));
/** Where a known world belongs on a chart's ground, as the chart keeps places (0 to 1). Null: it has no square, or the ground no grid, or it falls off the picture. */
export function knownSpot(data, world) {
  const frame = groundOf(data).frame, place = placeOfWorld(world), p = (frame && place) ? toPicture(frame, place) : null;
  return (p && (p.x >= 0) && (p.x <= 1) && (p.y >= 0) && (p.y <= 1)) ? p : null;
}
/** How readily a marked world is named: a known world as well known as it is ("t1", "t2": from a closer view only); a world of the GM's own always (""). */
export const markTier = world => { const known = world?.known ? WORLDS.find(w => w.slug === world.known) : null, tier = known ? tierOf(known.name) : 0; return tier ? `t${tier}` : ""; };

/** For a world's record: the place of the known world just chosen for it ({} when there is none to give). */
export function spotFor(data, known, world) {
  if ( !known || (known === (world?.known ?? "")) ) return {};
  return knownSpot(data, { slug: known }) ?? {};
}

/* -------------------------------------------- */
/*  Drawing                                     */
/* -------------------------------------------- */

let haze = null;
/** The haze of stars as a picture, made once. */
function hazeURL() {
  if ( haze ) return haze;
  const w = 1600, h = Math.round(w * (EXTENT.y1 - EXTENT.y0) / (EXTENT.x1 - EXTENT.x0)), c = document.createElement("canvas");
  c.width = w; c.height = h;
  const g = c.getContext("2d"), at = p => { const q = toPicture(DRAWN, { x: LAYOUT.centre.x + p.x, y: LAYOUT.centre.y + p.y }); return [q.x * w, q.y * h]; }, unit = DRAWN.sx * w;
  const [cx, cy] = at({ x: 0, y: 0 }), glow = g.createRadialGradient(cx, cy, 0, cx, cy, unit * 10.5);
  glow.addColorStop(0, "rgba(150, 215, 232, 0.34)"); glow.addColorStop(0.12, "rgba(106, 190, 215, 0.16)"); glow.addColorStop(0.5, "rgba(70, 130, 160, 0.06)"); glow.addColorStop(1, "rgba(40, 80, 110, 0)");
  g.fillStyle = glow; g.fillRect(0, 0, w, h);
  const all = stars();
  // The arms' glow first: every star once more, wide and very faint; then the stars themselves.
  for ( const s of all ) { const [x, y] = at(s); g.fillStyle = `rgba(106, 200, 226, ${(0.006 + (s.b * 0.017)).toFixed(3)})`; g.beginPath(); g.arc(x, y, unit * 0.42, 0, 6.3); g.fill(); }
  for ( const s of all ) { const [x, y] = at(s), size = (s.b > 0.7) ? 2.2 : 1.4; g.fillStyle = `rgba(${Math.round(180 + (s.b * 70))}, ${Math.round(222 + (s.b * 28))}, 244, ${Math.min(0.95, 0.22 + (s.b * 0.75)).toFixed(2)})`; g.fillRect(x, y, size, size); }
  return (haze = c.toDataURL("image/png"));
}

/** What lies under the worlds' marks on this chart: the drawn galaxy, or the grid and lanes over a picture lined up. Goes inside the plate. */
export function groundHTML(data, ui = {}) {
  const ground = groundOf(data), f = ground.frame, lining = ui.lining ? ui.lining.pts.map(p => `<i class="pin" style="left:${pct(p.x)};top:${pct(p.y)}" aria-hidden="true"></i>`).join("") : "";
  if ( !f ) return lining;
  const W = 1000, H = Math.round(1000 / ground.ratio), drawn = ground.kind === "drawn";
  const at = p => { const q = toPicture(f, p); return { x: q.x * W, y: q.y * H }; }, P = p => { const q = at(p); return `${n1(q.x)} ${n1(q.y)}`; };
  // The squares that are on the picture, and their lines.
  const g0 = { x: Math.ceil(-f.ox / f.sx - 1e-6), y: Math.ceil(-f.oy / f.sy - 1e-6) }, g1 = { x: Math.floor((1 - f.ox) / f.sx + 1e-6), y: Math.floor((1 - f.oy) / f.sy + 1e-6) };
  const top = (0 - f.oy) / f.sy, foot = (1 - f.oy) / f.sy, left = (0 - f.ox) / f.sx, right = (1 - f.ox) / f.sx;
  let grid = "", edge = "";
  if ( drawn || data.map.showGrid ) {
    for ( let x = Math.max(0, g0.x); x <= Math.min(26, g1.x); x++ ) grid += `M${P({ x, y: Math.max(0, top) })} L${P({ x, y: foot })} `;
    for ( let y = Math.max(0, g0.y); y <= g1.y; y++ ) grid += `M${P({ x: Math.max(0, left), y })} L${P({ x: Math.min(26, right), y })} `;
    for ( let col = Math.max(1, g0.x + 1); col <= Math.min(26, g1.x); col++ ) { const x = pct(toPicture(f, { x: col - 0.5, y: 0 }).x); edge += `<span class="gl t" style="left:${x}">${letterOf(col)}</span><span class="gl b" style="left:${x}">${letterOf(col)}</span>`; }
    for ( let row = Math.max(1, g0.y + 1); row <= g1.y; row++ ) { const y = pct(toPicture(f, { x: 0, y: row - 0.5 }).y); edge += `<span class="gl l" style="top:${y}">${row}</span><span class="gl r" style="top:${y}">${row}</span>`; }
  }
  // The regions, as bands about the middle; none of them on the side no chart covers.
  let bands = "", names = "";
  if ( drawn ) {
    const c = LAYOUT.centre, u = LAYOUT.unknown, h = (u.half * Math.PI) / 180, on = (r, a) => ({ x: c.x + (Math.cos(a) * r), y: c.y + (Math.sin(a) * r) }), rx = r => n1(r * f.sx * W), ry = r => n1(r * f.sy * H), far = LAYOUT.bands.at(-1).r;
    for ( const b of LAYOUT.bands ) bands += (b.r <= u.from)
      ? `<ellipse class="band" cx="${n1(at(c).x)}" cy="${n1(at(c).y)}" rx="${rx(b.r)}" ry="${ry(b.r)}" />`
      : `<path class="band${(b.id === "wildSpace") ? " last" : ""}" d="M${P(on(b.r, Math.PI + h))} A${rx(b.r)} ${ry(b.r)} 0 1 1 ${P(on(b.r, Math.PI - h))}" />`;
    bands += `<path class="band edge" d="M${P(on(far, Math.PI + h))} L${P(on(u.from, Math.PI + h))} A${rx(u.from)} ${ry(u.from)} 0 0 0 ${P(on(u.from, Math.PI - h))} L${P(on(far, Math.PI - h))}" />`;
    const first = ["core", "midRim", "outerRim"];
    LAYOUT.bands.forEach((b, i) => { const inner = LAYOUT.bands[i - 1]?.r ?? 0, p = toPicture(f, on((b.r + inner) / 2, (112 * Math.PI) / 180)); names += `<span class="rl t${first.includes(b.id) ? 0 : 1}" style="left:${pct(p.x)};top:${pct(p.y)}">${esc(G(`region.${b.id}`))}</span>`; });
    const w = toPicture(f, { x: c.x - 6.4, y: c.y });
    names += `<span class="rl t0" style="left:${pct(w.x)};top:${pct(w.y)}">${esc(G("region.unknown"))}</span>`;
  }
  // The hyperlanes: a line each, and a wider one under it to point at for its name.
  let lanes = "";
  if ( lanesOn(data, ground) ) for ( const lane of LANES ) {
    const path = eased(lanePath(lane)), d = smoothPath(path, at), m = midway(path), q = m ? toPicture(f, m) : null;
    lanes += `<path class="lane" d="${d}" /><path class="lane-hit" d="${d}" data-tooltip="${esc(lane.name)}"><title>${esc(lane.name)}</title></path>`;
    if ( q ) names += `<span class="ll t1" style="left:${pct(q.x)};top:${pct(q.y)}">${esc(lane.name)}</span>`;
  }
  // The known worlds the GM has not marked yet: only on the drawn galaxy, where nothing else shows them.
  let worlds = "";
  if ( drawn ) {
    const marked = new Set(data.worlds.map(w => w.known).filter(Boolean));
    for ( const w of WORLDS ) {
      const place = marked.has(w.slug) ? null : placeOfWorld(w), p = place ? toPicture(f, place) : null;
      if ( p ) worlds += `<span class="gw t${tierOf(w.name)}${(p.x > 0.82) ? " left" : ""}" style="left:${pct(p.x)};top:${pct(p.y)}"><i></i><span class="n">${esc(w.name)}</span></span>`;
    }
  }
  return `${drawn ? `<img class="haze" src="${hazeURL()}" alt="" draggable="false">` : ""}
    <svg class="ground" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">${bands}${grid ? `<path class="sq" d="${grid}" />` : ""}${lanes}</svg>
    <div class="ground-words" aria-hidden="true">${edge}${names}${worlds}</div>${lining}`;
}

/** The GM's keys for the ground, in cartography: a second row under the chart's own. */
export function groundTools(data, ui = {}) {
  const ground = groundOf(data), chip = (act, label, on = null) => `<button type="button" class="saga-chip${on ? " on" : ""}" data-act="${act}"${(on === null) ? "" : ` aria-pressed="${!!on}"`}><span>${esc(label)}</span></button>`;
  const prompt = ui.lining ? `<p class="prompt">${esc(G((ui.lining.pts.length ? "grid.second" : "grid.first")))}</p>` : "";
  if ( !ui.edit ) return prompt;
  return `<div class="tools more">${(ground.kind === "drawn") ? "" : chip("groundDrawn", G("grid.drawn")) + chip("groundLine", G("grid.lineUp"), !!ui.lining)}${(ground.kind === "lined") ? chip("groundGrid", G("grid.show"), !!data.map.showGrid) : ""}
    ${ground.frame ? chip("groundLanes", G("grid.lanes"), lanesOn(data, ground)) + chip("groundKnown", G("grid.placeAll")) : ""}</div>${prompt}`;
}

/* -------------------------------------------- */
/*  What the GM does with it                    */
/* -------------------------------------------- */

/** The chart with every known world that has a square put on it, where it is not marked already. */
export function withKnownWorlds(data, facts, newId) {
  const marked = new Set(data.worlds.map(w => w.known).filter(Boolean)), more = [];
  for ( const w of WORLDS ) { const p = marked.has(w.slug) ? null : knownSpot(data, w); if ( p ) more.push({ id: newId(), img: "", hazard: null, ...facts(w), x: p.x, y: p.y }); }
  return { data: { ...data, worlds: [...data.worlds, ...more].sort((a, b) => a.name.localeCompare(b.name)) }, added: more.length };
}

/** One of the ground's keys was pressed. `win`: the chart's window. True: it was one of them. */
export async function groundAct(win, act) {
  if ( !String(act ?? "").startsWith("ground") || !game.user.isGM ) return false;
  const { stateNow, save, cleanWorld } = await import("./galaxy.mjs"), data = stateNow(), map = data.map;
  switch ( act ) {
    case "groundDrawn": win.ui.lining = null; await save({ ...data, map: { img: "", w: 16, h: 10, ...((typeof map.lanes === "boolean") ? { lanes: map.lanes } : {}) } }); break;
    case "groundLine": win.ui.lining = win.ui.lining ? null : { pts: [] }; win.ui.adding = false; win.render(); break;
    case "groundGrid": await save({ ...data, map: { ...map, showGrid: !map.showGrid } }); break;
    case "groundLanes": await save({ ...data, map: { ...map, lanes: !lanesOn(data) } }); break;
    case "groundKnown": {
      const { chartFacts } = await import("./worlds.mjs"), got = withKnownWorlds(data, chartFacts, () => foundry.utils.randomID());
      if ( got.added ) await save({ ...got.data, worlds: got.data.worlds.map(w => cleanWorld(w)) });
      ui.notifications.info(G(got.added ? "grid.placed" : "grid.placedNone", { n: got.added }));
      break;
    }
  }
  return true;
}

/** A click on the chart while the grid is being lined up: a crossing is pointed at; after the second, the GM says which they are. True: the click was taken. */
export async function groundClick(win, event) {
  const lining = win.ui.lining, plate = event.target.closest?.(".plate");
  if ( !lining || !plate || event.target.closest("button[data-act]") ) return false;
  const box = plate.getBoundingClientRect();
  lining.pts.push({ x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height });
  if ( lining.pts.length < 2 ) { win.render(); return true; }
  win.render();
  const letters = at => `<select name="col${at}" aria-label="${esc(G("grid.letter"))}">${[...Array(26).keys()].map(i => `<option value="${i + 1}"${((i + 1) === [12, 18][at]) ? " selected" : ""}>${letterOf(i + 1)}</option>`).join("")}</select>`;
  const numbers = at => `<select name="row${at}" aria-label="${esc(G("grid.number"))}">${[...Array(30).keys()].map(i => `<option value="${i + 1}"${((i + 1) === [9, 16][at]) ? " selected" : ""}>${i + 1}</option>`).join("")}</select>`;
  const row = at => `<div class="form-group"><label>${esc(G(at ? "grid.cornerTwo" : "grid.cornerOne"))}</label><div class="form-fields">${letters(at)}${numbers(at)}</div></div>`;
  const said = await foundry.applications.api.DialogV2.prompt({ window: { title: G("grid.lineUp"), icon: "fa-solid fa-border-all" }, classes: ["saga", "saga-attack", "saga-galaxy-world"], position: { width: 520 }, rejectClose: false,
    content: `<div class="saga-galaxy-record">${row(0)}${row(1)}</div>`, ok: { label: G("grid.set"), callback: (ev, button) => new foundry.applications.ux.FormDataExtended(button.form).object } });
  const pts = lining.pts;
  win.ui.lining = null;
  if ( !said ) { win.render(); return true; }
  const frame = frameFrom(pts[0], crossingOf(Number(said.col0), Number(said.row0)), pts[1], crossingOf(Number(said.col1), Number(said.row1)));
  if ( !frame ) { ui.notifications.warn(G("grid.bad")); win.render(); return true; }
  const { stateNow, save } = await import("./galaxy.mjs"), data = stateNow();
  await save({ ...data, map: { ...data.map, grid: frame, showGrid: true } });
  return true;
}

/** Until the game is started anew the new stylesheet is not among the system's own: it is added by hand. */
export function groundStyle() {
  const file = `systems/${ID}/styles/galaxy-chart.css`;
  if ( getComputedStyle(document.documentElement).getPropertyValue("--saga-galaxy-chart").trim() || document.querySelector("link[data-saga-galaxy-chart]") ) return;
  const link = document.createElement("link");
  link.rel = "stylesheet"; link.href = foundry.utils.getRoute?.(file) ?? `/${file}`; link.dataset.sagaGalaxyChart = "1";
  document.head.append(link);
}

export { SQUARES, parseSquare };
