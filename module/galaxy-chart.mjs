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
import { REGION_ORDER, REGION_SHAPES, shapeEdge, DISC, discLight } from "./galaxy-grid.mjs";
import { TERRITORIES, territoryAt, middleOf } from "./galaxy-territories.mjs";
import { SQUARES, LANES, LAYOUT, extent, frameOf, frameFrom, cleanFrame, toPicture, toGrid, crossingOf, letterOf, parseSquare, placeOfWorld, tierOf, lanePath, smoothPath, eased, midway } from "./galaxy-grid.mjs";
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

/** The regions' shapes, as the map has them. (A world keeps the region its book gives it, wherever it lies among them.) */
export const shapesNow = () => REGION_SHAPES;

let haze = null;
/** The haze of stars as a picture, made once. */
function hazeURL() { return (haze ??= discCanvas(1400).toDataURL("image/webp", 0.9)); }

/** Cloud: the same at the same place every time, smooth, 0 to 1 (a few layers of it, each finer and fainter). */
function cloud(x, y, layers = 4, seed = 7) {
  const h = (i, j, k) => { let n = (Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(k + seed, 2147483647)) | 0; n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
  let sum = 0, amp = 0.5, total = 0;
  for ( let k = 0; k < layers; k++ ) {
    const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, sx = fx * fx * (3 - (2 * fx)), sy = fy * fy * (3 - (2 * fy));
    const top = h(i, j, k) + ((h(i + 1, j, k) - h(i, j, k)) * sx), low = h(i, j + 1, k) + ((h(i + 1, j + 1, k) - h(i, j + 1, k)) * sx);
    sum += (top + ((low - top) * sy)) * amp; total += amp; amp *= 0.5; x = (x * 2.03) + 11.7; y = (y * 2.03) + 5.3;
  }
  return sum / total;
}

/**
 * How the cloud is laid over the disc's light: `turn` degrees and `push` squares the arms are ruffled by (over `turnScale`), `lift` + `clump` how strongly an
 * arm shows along its length (in clumps of `clumpScale`), `edge` squares the rim wanders, `dust` how dark the lanes between arms get, `puff`, `mottle`,
 * `fine` how much the cloud varies at three sizes (their scales beside them), `streak` how much it is drawn out into feathers along a steeper winding
 * (`streakPitch` degrees, `streakRound` how many round the disc, `streakAcross` their change with distance, `streakSeed` which ones), `core` the bar's extra
 * light, `gamma` and `gain` the tone, `stars` how many. The values were set by measuring what is drawn against a map's star cloud, measure for measure
 * (arm to gap ratio round the disc at six distances, the arms' pitch, patchiness at four sizes, the core, the edge): change them together, not one alone.
 */
export const LOOK = { turn: 62, turnScale: 0.3, push: 1, lift: 0.3, clump: 1.9, clumpScale: 0.75, edge: 2.4, dust: 0.12, puff: 0.25, puffScale: 1.3, mottle: 0.26, mottleScale: 2.7, fine: 0.2, fineScale: 5, streak: 0.38, streakRound: 3.8, streakAcross: 0.9, streakPitch: 25, streakSeed: 43, core: 0.1, gamma: 1, gain: 1, stars: 26000 };

/**
 * The galaxy's disc as a picture (galaxy-grid.mjs DISC): a full, luminous disc of cloud, a creamy bar in its middle, broad arms that nearly touch with
 * narrow darker lanes between, stars thickest where the light is. Always the same picture.
 */
export function discCanvas(w = 1400, look = LOOK, disc = DISC) {
  const K = { ...LOOK, ...look };
  const h = Math.round(w * (EXTENT.y1 - EXTENT.y0) / (EXTENT.x1 - EXTENT.x0)), c = document.createElement("canvas"); c.width = w; c.height = h;
  const g = c.getContext("2d"), img = g.createImageData(w, h), d = img.data, gx0 = EXTENT.x0, gy0 = EXTENT.y0, per = (EXTENT.x1 - EXTENT.x0) / w, light = new Float32Array(w * h);
  for ( let py = 0; py < h; py++ ) for ( let px = 0; px < w; px++ ) {
    const x = gx0 + (px * per), y = gy0 + (py * per);
    // The arms ruffled by slow cloud and broken into clumps along their length; then the cloud itself; and the dust, darker lanes midway between two arms.
    const slow = cloud(x * K.turnScale, y * K.turnScale, 3, 3), clump = cloud((x * K.clumpScale) + 19, (y * K.clumpScale) + 3, 3, 29);
    const { v, core, arm } = discLight({ x, y }, disc, { turn: (slow - 0.5) * K.turn, push: (cloud((x * 0.5) + 40, (y * 0.5) + 9, 3, 5) - 0.5) * K.push, lift: K.lift + (clump * K.clump), edge: (cloud((x * 0.8) + 3, (y * 0.8) + 77, 3, 41) - 0.5) * K.edge });
    const puff = cloud(x * K.puffScale, y * K.puffScale, 5, 11), fine = cloud(x * K.fineScale, y * K.fineScale, 3, 17), mottle = cloud((x * K.mottleScale) + 13, (y * K.mottleScale) + 57, 4, 31);
    // Streaks: cloud drawn out along the way the arms wind, so the arms come apart into shorter, narrower pieces.
    const dx = x - disc.centre.x, dy = y - disc.centre.y, far = Math.max(0.2, Math.hypot(dx, dy)), wound = Math.atan2(dy, dx) - (Math.log(far) / Math.tan((K.streakPitch * Math.PI) / 180));
    const streak = cloud((Math.cos(wound) * K.streakRound) + 50, (Math.sin(wound) * K.streakRound) + (far * K.streakAcross) + 50, 3, K.streakSeed), drawn = Math.max(0, Math.min(1, (far - 3) / 2));
    const dust = 1 - (K.dust * (1 - core) * (Math.max(0, -arm) ** 1.5) * (0.35 + (1.3 * cloud((x * 1.7) + 70, (y * 1.7) + 31, 3, 23))));
    const b = Math.max(0, Math.min(1, v * (1 + (K.puff * (puff - 0.5)) + (K.mottle * (mottle - 0.5)) + (K.fine * (fine - 0.5)) + (K.streak * drawn * (streak - 0.5))) * dust * (1 + (core * K.core))));
    light[(py * w) + px] = b;
    // Blue cloud, white where it is thickest, near black where there is none, cream in the bar.
    const k = Math.min(1, (b ** K.gamma) * K.gain), warm = Math.min(1, core * 1.2), i = ((py * w) + px) * 4;
    const r0 = 4 + (k * (30 + (k * k * 190))), g0 = 7 + (k * (96 + (k * k * 132))), b0 = 16 + (k * 236);
    d[i] = r0 + ((255 - r0) * warm * k); d[i + 1] = g0 + ((244 - g0) * warm * k); d[i + 2] = Math.min(255, b0) + ((222 - Math.min(255, b0)) * warm * k); d[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  // The stars: the same ones every time, kept where the light is.
  let s = 20770525; const rnd = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  for ( let n = 0; n < K.stars; n++ ) { const x = rnd() * w, y = rnd() * h, b = light[(Math.floor(y) * w) + Math.floor(x)], keep = rnd(), size = (rnd() > 0.93) ? 1.8 : 1.1, glint = 0.35 + (rnd() * 0.6);
    if ( keep > (0.04 + (b * 1.1)) ) continue; g.fillStyle = `rgba(236, 242, 255, ${glint.toFixed(2)})`; g.fillRect(x, y, size, size); }
  return c;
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
    // The regions as they lie: crescents about the Deep Core, open to the west (galaxy-grid.mjs REGION_SHAPES, their inner edges moved to where the worlds are).
    const sh = shapesNow(), c = sh.centre, rad = d => (d * Math.PI) / 180, on = (r, d) => ({ x: c.x + (Math.cos(rad(d)) * r), y: c.y + (Math.sin(rad(d)) * r) }), rx = r => n1(r * f.sx * W), ry = r => n1(r * f.sy * H);
    const line = pts => pts.map(p => P(p)).join(" L"), turns = []; for ( let d = sh.angles[0]; d < sh.angles.at(-1); d += 3 ) turns.push(d); turns.push(sh.angles.at(-1));
    const arc = (k, back = false) => { const pts = turns.map(d => on(Math.max(shapeEdge(k, d, sh), k ? shapeEdge(k - 1, d, sh) : 0), d)); return back ? pts.reverse() : pts; };
    const far = turns.map(d => on(shapeEdge(REGION_ORDER.length - 1, d, sh) + sh.fringe, d));
    bands += `<path class="zone wildSpace" d="M${line(far)}" />`;
    for ( let k = REGION_ORDER.length - 1; k >= 1; k-- ) bands += `<path class="zone ${REGION_ORDER[k]}" d="M${line(arc(k))} L${line(arc(k - 1, true))} Z" />`;
    // (The Core Worlds go round the back of the Deep Core as well.)
    const round = []; for ( let d = sh.angles.at(-1) + 8; d < sh.angles[0] + 360; d += 8 ) round.push(on(sh.back, d));
    bands += `<path class="zone core" d="M${line([...arc(0), ...round])} Z" /><ellipse class="zone deepCore" cx="${n1(at(sh.deep).x)}" cy="${n1(at(sh.deep).y)}" rx="${rx(sh.deep.r)}" ry="${ry(sh.deep.r)}" />`;
    // A name along a curve: each letter its own, standing on the curve; set out from the name's middle, so the name keeps its size at every view.
    const along = (text, radius, d, cls) => {
      const letters = [...text.toUpperCase()], anchor = toPicture(f, on(radius, d)), turn = ((0.36 / radius) * 180) / Math.PI, up = Math.sin(rad(d)) < -0.2;
      return `<span class="zn ${cls}" style="left:${pct(anchor.x)};top:${pct(anchor.y)}">` + letters.map((ch, i) => { const t = d + ((up ? 1 : -1) * (i - ((letters.length - 1) / 2)) * turn), p = toPicture(f, on(radius, t));
        return (ch === " ") ? "" : `<i style="left:calc(var(--fit, 0px) * ${Math.round((p.x - anchor.x) * 100000) / 100000});top:calc(var(--fith, 0px) * ${Math.round((p.y - anchor.y) * 100000) / 100000});transform:translate(-50%,-50%) rotate(${Math.round(t + (up ? 90 : -90))}deg)">${esc(ch)}</i>`; }).join("") + "</span>";
    };
    // Where each name stands on its band, and from which view on.
    const stand = { core: [128, 1], colonies: [62, 1], innerRim: [84, 1], expansion: [38, 1], midRim: [70, 0], outerRim: [14, 0] };
    REGION_ORDER.forEach((z, k) => { const [d, tier] = stand[z], outer = shapeEdge(k, d, sh), inner = k ? shapeEdge(k - 1, d, sh) : sh.deep.r;
      names += along(G(`zone.${z}`), (z === "outerRim") ? outer - 0.6 : (outer + inner) / 2, d, `${z} t${tier}`); });
    names += `<span class="rl t1" style="left:${pct(toPicture(f, sh.deep).x)};top:${pct(toPicture(f, sh.deep).y)}">${esc(G("region.deepCore"))}</span>`;
    names += along(G("zone.wildSpace"), shapeEdge(REGION_ORDER.length - 1, 52, sh) + 0.25, 52, "wildSpace t0") + along(G("zone.unknown"), 6.2, 180, "unknown t0");
  }
  // The territories, for whoever switched them on: fine outlines, their names inside them.
  let lands = "";
  if ( f && ui.territories ) for ( const t of TERRITORIES ) {
    if ( t.pts ) lands += `<path class="land" d="M${t.pts.map(([x, y]) => P({ x, y })).join(" L")} Z" />`;
    const m = toPicture(f, middleOf(t)); if ( (m.x > 0) && (m.x < 1) && (m.y > 0) && (m.y < 1) ) names += `<span class="tn t${t.big ? 0 : 1}" style="left:${pct(m.x)};top:${pct(m.y)}">${esc(t.name)}</span>`;
  }
  // The hyperlanes: a line each, and a wider one under it to point at for its name.
  let lanes = "";
  if ( lanesOn(data, ground) ) for ( const lane of LANES ) {
    const path = lane.path?.length ? lanePath(lane) : eased(lanePath(lane)), d = smoothPath(path, at), m = midway(path), q = m ? toPicture(f, m) : null;
    lanes += `<path class="lane" d="${d}" /><path class="lane-hit" d="${d}" data-tooltip="${esc(lane.name)}"><title>${esc(lane.name)}</title></path>`;
    if ( q ) { const i = Math.max(1, path.findIndex(p => (p.x === m.x) && (p.y === m.y)) + 1 || Math.round(path.length / 2)), p0 = at(path[Math.max(0, i - 2)]), p1 = at(path[Math.min(path.length - 1, i)]);
      // Its name runs along the line itself, about its middle, read left to right (the line is laid backwards for it where it runs the other way).
      const back = p1.x < p0.x, id = `saga-lane-${lane.id}`;
      lanes += `<path id="${id}" class="lane-way" d="${back ? smoothPath([...path].reverse(), at) : d}" /><text class="lane-name t${drawn ? 0 : 1}" dy="-0.5em"><textPath href="#${id}" startOffset="50%" text-anchor="middle">${esc(lane.name)}</textPath></text>`; }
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
    <svg class="ground" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">${bands}${grid ? `<path class="sq" d="${grid}" />` : ""}${lands}${lanes}</svg>
    <div class="ground-words" aria-hidden="true">${edge}${names}${worlds}</div>${lining}`;
}

/** The viewer's own key beside the zoom keys: the territories, on a ground that has the grid. */
export function groundView(data, ui = {}) {
  return groundOf(data).frame ? `<button type="button" class="wide${ui.territories ? " on" : ""}" data-act="groundLands" aria-pressed="${!!ui.territories}">${esc(G("grid.territories"))}</button>` : "";
}
/** The territory a marked world lies in, by its place on this chart ("": none, or no grid). */
export function territoryOf(data, world) {
  const frame = groundOf(data).frame;
  return (frame && world) ? (territoryAt(toGrid(frame, world))?.name ?? "") : "";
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
  if ( act === "groundLands" ) { win.ui.territories = !win.ui.territories; win.render(); return true; }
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
