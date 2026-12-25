/**
 * Every system of the galaxy on the star chart, beside the worlds the GM has marked on it:
 *   - the GM's own planning view ("Every System"): the whole gazetteer as faint points, for the GM alone;
 *   - "Show Everything to the Players": the same for everybody, for as long as the GM leaves it on (never kept: it ends when
 *     the GM closes the chart, and nothing of it outlives a reload);
 *   - search over the systems a viewer may see, which centres the chart on one and rings it for that viewer;
 *   - "Point It Out": the GM's highlights, which every player sees ringed and named until the GM clears them (not kept either);
 *   - "Put It on the Chart": a system joins the worlds the players always see, as a plain place the GM may fill in later.
 * The points are drawn on one canvas over the chart, never as elements. What a system is: galaxy-gazetteer.mjs.
 */
import { stateNow, save, worldOf, withWorld, withoutWorld, courseTo, cleanWorld } from "./galaxy.mjs";
import { groundOf, knownSpot, territoryOf } from "./galaxy-chart.mjs";
import { toPicture, toGrid, squareName, discLight } from "./galaxy-grid.mjs";

const ID = "saga-edition";
const S = (key, data) => data ? game.i18n.format(`SAGA.Galaxy.sys.${key}`, data) : game.i18n.localize(`SAGA.Galaxy.sys.${key}`);
const G = key => game.i18n.localize(`SAGA.Galaxy.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));

/** What is shown for a while, on this client. `all`: every system is shown to the players; `points`: the GM's highlights; `open`: a highlight opens the chart. */
const live = { all: false, by: "", points: [], open: true };
let gaz = null, low = null;

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** The systems whose names begin with, then those that hold, what was typed: at most `most`, the indexes into `names` (lower case). */
export function found(names, typed, most = 40) {
  const q = String(typed ?? "").trim().toLowerCase(), first = [], rest = [];
  if ( !q ) return [];
  for ( let i = 0; i < names.length; i++ ) { const at = names[i].indexOf(q); if ( at === 0 ) first.push(i); else if ( (at > 0) && (rest.length < most) ) rest.push(i); }
  return [...first, ...rest].slice(0, most);
}

/** The view that puts a place of the picture (fractions of it) in the middle of the chart, at a size. */
export const centredOn = (p, k, fit) => ({ k, x: -(p.x - 0.5) * fit.w * k, y: -(p.y - 0.5) * fit.h * k });

/** The names that are placed without touching: taken in order, each kept only where its box is still free. `boxes`: { x, y, w, h }. */
export function uncrowded(boxes, cell = 10) {
  const taken = new Set(), kept = [];
  boxes.forEach((b, i) => {
    const keys = [];
    for ( let x = Math.floor(b.x / cell); x <= Math.floor((b.x + b.w) / cell); x++ ) for ( let y = Math.floor(b.y / cell); y <= Math.floor((b.y + b.h) / cell); y++ ) keys.push((x * 100003) + y);
    if ( keys.some(k => taken.has(k)) ) return;
    for ( const k of keys ) taken.add(k);
    kept.push(i);
  });
  return kept;
}

/** The highlights with one more, or without it if it was there. */
export const toggled = (points, p) => points.some(x => x.name === p.name) ? points.filter(x => x.name !== p.name) : [...points, p];

/* -------------------------------------------- */
/*  The systems, and what a viewer may see      */
/* -------------------------------------------- */

/** The gazetteer, fetched when first asked for. */
export async function systems() {
  if ( !gaz ) { gaz = (await import("./galaxy-gazetteer.mjs")).gazetteer(); low = gaz.map(e => [e.name, ...e.also].join("\n").toLowerCase()); }
  return gaz;
}

const state = win => (win.ui.sys ??= { q: "", picks: new Set(), focus: null });
const frameOf = data => groundOf(data).frame;
/** Whether every system is drawn for this viewer now. */
const everything = win => game.user.isGM ? (!!win.ui.every || live.all) : live.all;
/** The world on the chart a system is, if it is there: by the known world it is, or by its name. */
function marked(data, e) {
  const names = new Set([e.name, ...(e.also ?? [])].map(n => n.toLowerCase()));
  return data.worlds.find(w => (w.known && (e.known ?? []).includes(w.known)) || names.has(w.name.toLowerCase())) ?? null;
}
/** A world of the chart as a system: where it is on the grid. */
function asSystem(data, w) {
  const frame = frameOf(data), p = frame ? toGrid(frame, w) : null;
  return { name: w.name, also: [], known: w.known ? [w.known] : [], region: w.region, x: p?.x ?? null, y: p?.y ?? null, square: p ? squareName(Math.floor(p.x) + 1, Math.floor(p.y) + 1) : "", approx: false, world: w.id };
}
/** What this viewer may search: every system, or the worlds on the chart and what is pointed out. */
function searchable(win, data) {
  if ( gaz && (game.user.isGM || live.all) ) return { list: gaz, names: low };
  const list = [...data.worlds.map(w => asSystem(data, w)), ...live.points.filter(p => !data.worlds.some(w => w.name === p.name))];
  return { list, names: list.map(e => e.name.toLowerCase()) };
}

/* -------------------------------------------- */
/*  The bar on the chart                        */
/* -------------------------------------------- */

const regionWords = r => r ? G(`region.${r}`) : "";
const rowHTML = (e, i, win, data) => `<li data-i="${i}"><button type="button" data-sys-go="${i}"><b>${esc(e.name)}</b>${e.also?.length ? `<small>${esc(e.also.join(", "))}</small>` : ""}<span>${esc([e.square, regionWords(e.region)].filter(Boolean).join(" · "))}</span></button>${
  (game.user.isGM && !marked(data, e)) ? `<label class="pick" data-tooltip="${esc(S("pick"))}"><input type="checkbox" data-sys-pick="${esc(e.name)}"${state(win).picks.has(e.name) ? " checked" : ""} aria-label="${esc(S("pick"))}"></label>` : ""}</li>`;

/** The matches of what is typed, put under the field (without drawing the window again, so the typing is not lost). */
function fill(win) {
  const el = win.element?.querySelector(".sysbar"), st = state(win), data = stateNow();
  if ( !el ) return;
  const { list, names } = searchable(win, data), hits = found(names, st.q), box = el.querySelector(".sysres");
  st.hits = hits.map(i => list[i]);
  box.hidden = !st.q.trim();
  box.innerHTML = st.hits.length ? st.hits.map((e, i) => rowHTML(e, i, win, data)).join("") : `<li class="none">${esc(S("none"))}</li>`;
  const put = el.querySelector("[data-act=sysPutPicked]");
  if ( put ) { put.hidden = !st.picks.size; put.querySelector("span").textContent = S("putN", { n: st.picks.size }); }
}

/** The search field, the GM's switches, and the system that is looked at. Goes inside the chart. */
export function systemsBar(data, ui, gm) {
  const st = (ui.sys ??= { q: "", picks: new Set(), focus: null }), f = st.focus, frame = frameOf(data);
  const chip = (act, label, on = null, more = "") => `<button type="button" class="saga-chip${on ? " on" : ""}" data-act="${act}"${(on === null) ? "" : ` aria-pressed="${!!on}"`}${more}><span>${esc(label)}</span></button>`;
  let focus = "";
  if ( f ) {
    const w = marked(data, f), pointed = live.points.some(p => p.name === f.name), land = ((f.x === null) || !frame) ? "" : territoryOf(data, toPicture(frame, f));
    focus = `<div class="sysfocus"><div class="top"><b>${esc(f.name)}</b><button type="button" data-act="sysShut" aria-label="${esc(S("shut"))}"><i class="fa-solid fa-xmark" inert></i></button></div>
      <p>${esc([f.square, regionWords(f.region), land].filter(Boolean).join(" · "))}</p>
      ${w ? "" : `<p class="hint">${esc(S(f.approx ? "offChartApprox" : "offChart"))}</p>`}
      ${gm ? `<div class="chips">${chip("sysPoint", S(pointed ? "unpoint" : "point"), pointed)}${w ? ((w.known || !frame) ? "" : chip("sysStrike", S("strike"))) : chip("sysPut", S("put"))}${(w && (w.id === data.at)) ? "" : chip("sysCourse", S("course"))}</div>
        ${(pointed && !w) ? `<p class="hint">${esc(S("pointHint"))}</p>` : ""}` : ""}</div>`;
  }
  return `<div class="sysbar"><input type="search" data-sys-q value="${esc(st.q)}" placeholder="${esc(S(gm ? "findAll" : "find"))}" aria-label="${esc(S("find"))}" autocomplete="off" spellcheck="false">
    <ul class="sysres" hidden></ul>
    ${gm ? `<div class="chips">${chip("sysEvery", S("every"), !!ui.every, frame ? "" : " disabled")}${chip("sysAll", S("all"), live.all, frame ? "" : " disabled")}</div>
      ${live.all ? `<p class="onair"><i class="fa-solid fa-tower-broadcast" inert></i> ${esc(S("onAir"))}</p>` : ""}
      <button type="button" class="saga-chip act" data-act="sysPutPicked"${st.picks.size ? "" : " hidden"}><span>${esc(S("putN", { n: st.picks.size }))}</span></button>
      ${live.points.length ? `<div class="chips">${chip("sysClear", S("clear", { n: live.points.length }))}</div>` : ""}
      <label class="saga-chip${live.open ? " on" : ""}"><input type="checkbox" data-sys-open${live.open ? " checked" : ""}><span>${esc(S("open"))}</span></label>
      ${frame ? "" : `<p class="hint">${esc(S("noGrid"))}</p>`}` : (live.all ? `<p class="onair"><i class="fa-solid fa-tower-broadcast" inert></i> ${esc(S("shown"))}</p>` : "")}
    ${focus}</div>`;
}

/* -------------------------------------------- */
/*  Drawing                                     */
/* -------------------------------------------- */

/** Where the picture's places fall in the chart's own box now. */
function lens(win) {
  const chart = win.element?.querySelector(".chart"), plate = chart?.querySelector(".plate");
  if ( !plate ) return null;
  const c = chart.getBoundingClientRect(), p = plate.getBoundingClientRect();
  return { chart, w: c.width, h: c.height, at: q => ({ x: p.left - c.left + (q.x * p.width), y: p.top - c.top + (q.y * p.height) }), back: q => ({ x: (q.x - (p.left - c.left)) / p.width, y: (q.y - (p.top - c.top)) / p.height }), wide: p.width };
}

/** The points, the names where there is room for them, and the rings: after every change of the view. */
export function drawSystems(win) {
  const L = lens(win), canvas = L?.chart.querySelector("canvas.systems");
  if ( !canvas ) return;
  const data = stateNow(), frame = frameOf(data), st = state(win), ratio = window.devicePixelRatio || 1;
  if ( (canvas.width !== Math.round(L.w * ratio)) || (canvas.height !== Math.round(L.h * ratio)) ) { canvas.width = Math.round(L.w * ratio); canvas.height = Math.round(L.h * ratio); }
  const g = canvas.getContext("2d");
  g.setTransform(ratio, 0, 0, ratio, 0, 0); g.clearRect(0, 0, L.w, L.h);
  const place = e => L.at(toPicture(frame, e)), square = frame ? L.wide * frame.sx : 0;
  // Close in, the disc's picture is soft: stars of the part in view are drawn here, the same ones every time (one to a cell of the grid, finer cells the closer the view).
  if ( frame && (groundOf(data).kind === "drawn") && (square >= 150) ) {
    const per = Math.min(64, 2 ** Math.floor(Math.log2(square / 18))), a = toGrid(frame, L.back({ x: 0, y: 0 })), z = toGrid(frame, L.back({ x: L.w, y: L.h })), span = { w: z.x - a.x, h: z.y - a.y };
    const hash = (i, j) => { let n = (Math.imul(i, 374761393) + Math.imul(j, 668265263) + per) | 0; n = Math.imul(n ^ (n >>> 13), 1274126177); return (n ^ (n >>> 16)) >>> 0; };
    const fade = Math.min(1, (square - 150) / 250);
    for ( let j = Math.floor(a.y * per); j <= Math.ceil((a.y + span.h) * per); j++ ) for ( let i = Math.floor(a.x * per); i <= Math.ceil((a.x + span.w) * per); i++ ) {
      const h = hash(i, j), gx = (i + ((h & 255) / 255)) / per, gy = (j + (((h >>> 8) & 255) / 255)) / per, lit = discLight({ x: gx, y: gy }).v;
      if ( (((h >>> 16) & 255) / 255) > 0.25 + (lit * 0.6) ) continue;
      const p = place({ x: gx, y: gy }), big = ((h >>> 24) & 15) === 0;
      g.fillStyle = `rgba(226, 236, 255, ${((0.22 + ((((h >>> 20) & 15) / 15) * 0.5)) * fade).toFixed(2)})`;
      g.fillRect(p.x, p.y, big ? 1.8 : 1.1, big ? 1.8 : 1.1);
    }
  }
  if ( frame && gaz && everything(win) ) {
    const on = new Set(data.worlds.flatMap(w => [w.known ? `k:${w.known}` : "", `n:${w.name.toLowerCase()}`]).filter(Boolean));
    const shownOnChart = e => e.known.some(k => on.has(`k:${k}`)) || on.has(`n:${e.name.toLowerCase()}`);
    const size = Math.max(1.1, Math.min(3.4, 1 + (square / 160))), seen = [];
    g.fillStyle = "rgba(196, 220, 255, 0.62)";
    g.beginPath();
    for ( const e of gaz ) {
      if ( shownOnChart(e) ) continue;
      const p = place(e);
      if ( (p.x < -4) || (p.y < -4) || (p.x > L.w + 4) || (p.y > L.h + 4) ) continue;
      g.moveTo(p.x + size, p.y); g.arc(p.x, p.y, size, 0, 6.3);
      seen.push({ e, p });
    }
    g.fill();
    // The GM's picks, squared.
    g.strokeStyle = "rgba(255, 200, 110, 0.95)"; g.lineWidth = 1.2;
    for ( const { e, p } of seen ) if ( st.picks.has(e.name) ) g.strokeRect(p.x - 5, p.y - 5, 10, 10);
    // Names, once a square is wide enough to hold some: each only where it touches no other and no marked world's.
    if ( square >= 64 ) {
      const type = (square >= 420) ? 12 : (square >= 180) ? 11 : 10;
      g.font = `${type}px Signika, sans-serif`; g.textBaseline = "middle";
      const held = data.worlds.map(w => { const p = L.at(w); return { x: p.x - 8, y: p.y - 9, w: 16 + (w.name.length * 7), h: 18 }; });
      const boxes = seen.map(({ e, p }) => ({ x: p.x + 5, y: p.y - 6, w: g.measureText(e.name).width + 4, h: type + 2 }));
      const keep = uncrowded([...held, ...boxes]).filter(i => i >= held.length).map(i => i - held.length);
      g.shadowColor = "rgba(2, 6, 14, 0.95)"; g.shadowBlur = 3; g.fillStyle = "rgba(214, 228, 250, 0.86)";
      for ( const i of keep ) g.fillText(seen[i].e.name, seen[i].p.x + 6, seen[i].p.y);
      g.shadowBlur = 0;
    }
  }
  // What is pointed out, and what this viewer looks at: rings over the chart, each with its name.
  const rings = [...live.points.map(p => ({ ...p, kind: "point" })), ...((st.focus && (st.focus.x !== null) && !live.points.some(p => p.name === st.focus.name)) ? [{ ...st.focus, kind: "own" }] : [])];
  const layer = L.chart.querySelector(".sysrings");
  if ( !layer ) return;
  const have = new Map([...layer.children].map(el => [el.dataset.name, el]));
  for ( const r of rings ) {
    if ( !frame ) continue;
    const p = place(r), w = marked(data, r), key = `${r.kind}:${r.name}`;
    let el = have.get(key);
    if ( !el ) { el = document.createElement((game.user.isGM && (r.kind === "point")) ? "button" : "div"); el.className = `sysring ${r.kind} new`; el.dataset.name = key; el.dataset.ring = r.name; el.innerHTML = `<i></i><span></span>`; if ( el.tagName === "BUTTON" ) { el.type = "button"; el.dataset.tooltip = S("unpoint"); } layer.append(el); setTimeout(() => el.classList.remove("new"), 2600); }
    have.delete(key);
    el.style.left = `${Math.round(p.x * 10) / 10}px`; el.style.top = `${Math.round(p.y * 10) / 10}px`;
    // (A marked world the viewer found has its own name on the chart already; what the GM points out is always named.)
    el.querySelector("span").textContent = (w && (r.kind !== "point")) ? "" : r.name;
    if ( !w && !(gaz && everything(win)) ) { g.fillStyle = "rgba(196, 220, 255, 0.9)"; g.beginPath(); g.arc(p.x, p.y, 2.2, 0, 6.3); g.fill(); }
  }
  for ( const el of have.values() ) el.remove();
}

/** The chart glides to a place of the grid. */
function glide(win, e, { closer = 3.2 } = {}) {
  const data = stateNow(), frame = frameOf(data);
  if ( !frame || (e.x === null) || !win.fit ) return;
  const from = { ...win.view }, to = centredOn(toPicture(frame, e), Math.max(from.k, closer), win.fit), start = performance.now(), took = 520;
  const step = now => {
    const t = Math.min(1, (now - start) / took), s = t * t * (3 - (2 * t));
    win.look({ k: from.k + ((to.k - from.k) * s), x: from.x + ((to.x - from.x) * s), y: from.y + ((to.y - from.y) * s) });
    if ( (t < 1) && win.rendered ) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/* -------------------------------------------- */
/*  What is done with them                      */
/* -------------------------------------------- */

/** The systems put on the chart: a known world with what the rules say of it, any other as a plain place. GM only. */
export async function putOnChart(entries) {
  let data = stateNow(); const frame = frameOf(data), ids = [];
  if ( !game.user.isGM || !frame ) return ids;
  const { chartFacts, knownWorlds } = await import("./worlds.mjs"), { lanesOfSquare } = await import("./navdata.mjs"), known = knownWorlds();
  for ( const e of entries ) {
    const there = marked(data, e);
    if ( there ) { ids.push(there.id); continue; }
    const worlds = (e.known ?? []).map(k => known.find(w => w.slug === k)).filter(Boolean);
    if ( worlds.length ) for ( const w of worlds ) { const p = knownSpot(data, w); if ( !p || data.worlds.some(x => x.known === w.slug) ) continue; const id = foundry.utils.randomID(); data = withWorld(data, { id, img: "", hazard: null, ...chartFacts(w), x: p.x, y: p.y }); ids.push(id); }
    else { const p = toPicture(frame, e), id = foundry.utils.randomID(); data = withWorld(data, cleanWorld({ id, name: e.name, x: p.x, y: p.y, region: e.region, lanes: lanesOfSquare(e.square) })); ids.push(id); }
  }
  await save(data);
  return ids;
}

const send = (op, data) => game.socket.emit(`system.${ID}`, { op, data });
const tell = () => { send("galaxyShown", { by: game.user.id, all: live.all, points: live.points, open: live.open }); };
async function again() { const W = await import("./galaxy-window.mjs"); W.redraw(); }

/** The GM points a system out to everyone, or stops pointing at it. */
export function pointOut(e) {
  if ( !game.user.isGM || (e.x === null) ) return;
  const was = live.points.length;
  live.points = toggled(live.points, { name: e.name, x: e.x, y: e.y, square: e.square, region: e.region, also: [], known: e.known ?? [] });
  send("galaxyShown", { by: game.user.id, all: live.all, points: live.points, open: live.open, newest: (live.points.length > was) ? e.name : "" });
  return again();
}

/** The same for a world of the chart. */
export const pointWorld = id => { const data = stateNow(), w = worldOf(data, id); return w ? pointOut(asSystem(data, w)) : null; };
/** The names of what is pointed out now. */
export const shownPoints = () => live.points.map(p => p.name);

/** What the GM shows, on a player's client. */
async function shown({ by, all, points, open, newest = "" } = {}) {
  if ( game.user.isGM || !game.users.get(by)?.isGM ) return;
  if ( all && !gaz ) await systems();
  live.all = !!all; live.by = by; live.points = Array.isArray(points) ? points : []; live.open = !!open;
  const W = await import("./galaxy-window.mjs"), p = newest ? live.points.find(x => x.name === newest) : null;
  // (What a player found while everything was shown is not kept in view when it no longer is.)
  { const win = W.chartOpen(), f = win?.ui.sys?.focus; if ( f && !live.all && !marked(stateNow(), f) && !live.points.some(x => x.name === f.name) ) win.ui.sys.focus = null; }
  if ( p && open ) { const win = W.openGalaxy(); for ( let i = 0; (i < 60) && !(win.rendered && win.fit && win.element?.querySelector(".plate")); i++ ) await new Promise(r => setTimeout(r, 50)); await new Promise(r => setTimeout(r, 80)); glide(win, p); }
  else { W.redraw(); const win = W.chartOpen(); if ( p && win ) glide(win, p); }
}

/** A press in the bar or on a point. True: it was one of these. */
export async function systemsClick(win, event) {
  const st = state(win), b = event.target.closest("button"), data = stateNow(), gm = game.user.isGM;
  // A ring of the GM's: that highlight goes.
  const ring = event.target.closest("button.sysring");
  if ( ring && gm ) { const p = live.points.find(x => x.name === ring.dataset.ring); if ( p ) pointOut(p); return true; }
  if ( event.target.closest(".sysbar") ) {
    const go = event.target.closest("[data-sys-go]"), act = b?.dataset.act, f = st.focus;
    if ( go ) { st.focus = st.hits?.[Number(go.dataset.sysGo)] ?? null; st.q = ""; await win.render(); if ( st.focus ) glide(win, st.focus); return true; }
    if ( event.target.closest("input, label") ) return true;
    switch ( act ) {
      case "sysEvery": win.ui.every = !win.ui.every; if ( win.ui.every ) await systems(); win.render(); break;
      case "sysAll": live.all = !live.all; if ( live.all ) await systems(); tell(); win.render(); break;
      case "sysClear": live.points = []; tell(); win.render(); break;
      case "sysShut": st.focus = null; win.render(); break;
      case "sysPoint": if ( f ) await pointOut(f); break;
      case "sysPut": if ( f ) { await putOnChart([f]); } break;
      case "sysPutPicked": { const list = (await systems()).filter(e => st.picks.has(e.name)); st.picks.clear(); await putOnChart(list); break; }
      case "sysStrike": { const w = f ? marked(data, f) : null; if ( w ) await save(withoutWorld(data, w.id)); break; }
      case "sysCourse": if ( f && gm ) { const [id] = await putOnChart([f]), now = stateNow(), course = id ? courseTo(now, id) : null; if ( course ) { win.ui.sel = id; await save({ ...now, course }); } } break;
    }
    return true;
  }
  // A point of the full view: looked at; with shift, picked with others.
  if ( gm && gaz && everything(win) && event.target.closest(".plate") && !event.target.closest("button") && !win.ui.adding && !win.ui.lining ) {
    const L = lens(win), frame = frameOf(data), c = L.chart.getBoundingClientRect(), at = { x: event.clientX - c.left, y: event.clientY - c.top };
    let best = null, near = 9;
    for ( const e of gaz ) { if ( marked(data, e) ) continue; const p = L.at(toPicture(frame, e)), d = Math.hypot(p.x - at.x, p.y - at.y); if ( d < near ) { near = d; best = e; } }
    if ( !best ) return false;
    if ( event.shiftKey ) { if ( st.picks.has(best.name) ) st.picks.delete(best.name); else st.picks.add(best.name); }
    else st.focus = best;
    win.render();
    return true;
  }
  return false;
}

/** Typing in the field, and the ticks. */
export async function systemsInput(win, event) {
  const st = state(win), el = event.target;
  if ( el.matches?.("[data-sys-q]") ) { st.q = el.value; if ( game.user.isGM && !gaz ) await systems(); fill(win); return true; }
  if ( el.matches?.("[data-sys-pick]") ) { if ( el.checked ) st.picks.add(el.dataset.sysPick); else st.picks.delete(el.dataset.sysPick); fill(win); drawSystems(win); return true; }
  if ( el.matches?.("[data-sys-open]") ) { live.open = el.checked; el.closest("label").classList.toggle("on", live.open); return true; }
  return false;
}

/** After the window is drawn: the field keeps what was typed and its matches. */
export function systemsDrawn(win) {
  if ( state(win).q ) fill(win);
  // (Once more when the window has settled into its size.)
  requestAnimationFrame(() => { if ( win.rendered ) drawSystems(win); });
}

/** Called at init (from galaxy-window.mjs). */
export function registerSystems() {
  Hooks.once("ready", () => {
    game.socket.on(`system.${ID}`, ({ op, data } = {}) => {
      if ( op === "galaxyShown" ) shown(data);
      // A player who came later asks what is shown; a GM who shows something says so again.
      if ( (op === "galaxyAsk") && game.user.isGM && (live.all || live.points.length) ) tell();
      // A GM's client that has just started shows nothing: whatever it showed before is over.
      if ( (op === "galaxyOver") && !game.user.isGM && (live.by === data?.by) ) shown({ by: data.by, all: false, points: [], open: live.open });
    });
    if ( game.user.isGM ) send("galaxyOver", { by: game.user.id });
    else send("galaxyAsk", {});
  });
  // The full map is shown only while the GM has the chart open.
  Hooks.on("closeGalaxyWindow", () => { if ( game.user.isGM && live.all ) { live.all = false; tell(); } });
  // A GM who has left shows nothing.
  Hooks.on("userConnected", (user, connected) => { if ( !connected && !game.user.isGM && (user.id === live.by) ) shown({ by: user.id, all: false, points: [], open: live.open }); });
}
