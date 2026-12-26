/**
 * The star chart's window: the GM's picture of the galaxy as a projection, the worlds marked on it, the party's place, its
 * course and its trail, and beside it the course and the survey of the world that is picked. The GM sets the course,
 * confirms the arrival and, in cartography, chooses the picture and marks the worlds; the players watch, and whoever
 * astrogates plots the jump. What it all means is in galaxy.mjs.
 */
import { GALAXY, stateNow, save, worldOf, withWorld, withoutWorld, givenWay, nameBox, courseTo, visitsOf, dayOf, progress, shipOf, daysText, factsOf, astrogators, plotJump, confirmArrival, syncScenes, cleanWorld, zoomAbout, panWithin, turnedName, placeNames } from "./galaxy.mjs";
import { dayWord } from "./calendar.mjs";

import { LANES } from "./galaxy-grid.mjs";
import { lanesOf } from "./navdata.mjs";
import { systemsBar, drawSystems, systemsClick, systemsInput, systemsDrawn, registerSystems, pointWorld, shownPoints } from "./galaxy-systems.mjs";
import { groundOf, groundHTML, groundTools, groundAct, groundClick, groundStyle, spotFor, markTier, groundView, territoryOf } from "./galaxy-chart.mjs";

const ID = "saga-edition";
const G = (key, data) => data ? game.i18n.format(`SAGA.Galaxy.${key}`, data) : game.i18n.localize(`SAGA.Galaxy.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const pct = n => `${Math.round(n * 10000) / 100}%`;
/** How far in the chart goes: one square of the grid fills the window. */
const ZOOM_MAX = 40;

/* -------------------------------------------- */
/*  Drawing                                     */
/* -------------------------------------------- */

/** The projection: the picture, the grid, the trail, the course, and a mark for each world. */
function plateHTML(data, ui, now) {
  const ground = groundOf(data), W = 1000, H = Math.max(200, Math.round(1000 / ground.ratio));
  const at = worldOf(data, data.at), course = data.course, dest = course ? worldOf(data, course.to) : null, from = course ? worldOf(data, course.from) : null;
  const p = w => `${Math.round(w.x * W * 10) / 10} ${Math.round(w.y * H * 10) / 10}`;
  const seen = new Set(), trail = [];
  for ( const j of data.journeys ) {
    const a = worldOf(data, j.from), b = worldOf(data, j.to), key = [j.from, j.to].sort().join(">");
    if ( a && b && !seen.has(key) ) { seen.add(key); trail.push(`M${p(a)} L${p(b)}`); }
  }
  // Rulers along the edges: a short tick each 25, a longer one each 100.
  const ticks = [...Array(Math.floor(W / 25) + 1).keys()].map(i => `M${i * 25} 0 v${(i % 4) ? 4 : 9} M${i * 25} ${H} v${(i % 4) ? -4 : -9}`).join(" ") + " " + [...Array(Math.floor(H / 25) + 1).keys()].map(i => `M0 ${i * 25} h${(i % 4) ? 4 : 9} M${W} ${i * 25} h${(i % 4) ? -4 : -9}`).join(" ");
  const gone = progress(course, now), centre = (course?.state === "jump") ? null : at;
  let craft = "";
  if ( from && dest && (gone !== null) ) {
    const x = (from.x + (dest.x - from.x) * gone) * W, y = (from.y + (dest.y - from.y) * gone) * H, turn = Math.atan2((dest.y - from.y) * H, (dest.x - from.x) * W) * 180 / Math.PI;
    craft = `<g transform="translate(${Math.round(x * 10) / 10} ${Math.round(y * 10) / 10}) rotate(${Math.round(turn)})"><g class="craft"><path d="M-46 0 L-10 0" /><path class="hull" d="M9 0 L-7 -5.5 L-3 0 L-7 5.5 Z" /></g></g>`;
  }
  // Worlds that share a dot: the second has its name on the other side, further ones a line lower each pair.
  const marks = data.worlds.map((w, at) => {
    const shared = data.worlds.slice(0, at).filter(o => (Math.abs(o.x - w.x) < 0.003) && (Math.abs(o.y - w.y) < 0.003)).length;
    const days = visitsOf(data, w.id).map(dayOf), here = (w.id === data.at) && (course?.state !== "jump");
    const cls = ["world", here ? "here" : "", (dest?.id === w.id) ? "dest" : "", days.length ? "seen" : "", (ui.sel === w.id) ? "sel" : "", w.side ? ((w.side === "right") ? "" : w.side) : ((w.x > 0.8) !== ((shared % 2) === 1)) ? "left" : "", markTier(w)].filter(Boolean).join(" ");
    const said = [w.name, here ? G("here") : "", (dest?.id === w.id) ? G("destination") : "", days.length ? G("arrivedDay", { n: dayWord(days.at(-1), true) }) : ""].filter(Boolean).join(", ");
    return `<button type="button" class="${cls}" style="left:${pct(w.x)};top:${pct(w.y)}" data-world="${esc(w.id)}" data-side="${w.side ?? ""}" aria-label="${esc(said)}" aria-pressed="${ui.sel === w.id}"><i class="mark" inert></i><span class="lbl"><span class="n">${esc(w.name)}</span>${days.length ? `<small>${esc(G("day", { n: days.at(-1) }))}</small>` : ""}</span></button>`;
  }).join("");
  return `<div class="plate ${ground.kind}${ui.adding ? " adding" : ""}${ui.edit ? " editing" : ""}" style="aspect-ratio:${W} / ${H};--r:${Math.round((W / H) * 1000) / 1000}">
    ${data.map.img ? `<img class="sky" src="${esc(data.map.img)}" alt="" draggable="false">` : ""}
    ${groundHTML(data, ui)}
    <svg class="lines" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
      <defs><pattern id="saga-galaxy-fine" width="25" height="25" patternUnits="userSpaceOnUse"><path d="M25 0 L0 0 L0 25" /></pattern>
        <pattern id="saga-galaxy-grid" width="100" height="100" patternUnits="userSpaceOnUse"><rect width="100" height="100" fill="url(#saga-galaxy-fine)" /><path d="M100 0 L0 0 L0 100" /></pattern></defs>
      <rect class="grid" width="${W}" height="${H}" fill="url(#saga-galaxy-grid)" />
      <path class="ticks" d="${ticks}" />
      ${centre ? `<g class="range" transform="translate(${p(centre)})"><circle r="60" /><circle r="130" /><circle r="210" /><path d="M-240 0 L-16 0 M16 0 L240 0 M0 -240 L0 -16 M0 16 L0 240" /></g>` : ""}
      ${trail.length ? `<path class="trail" d="${trail.join(" ")}" />` : ""}
      ${(from && dest) ? `<path class="route glow" d="M${p(from)} L${p(dest)}" /><path class="route${course.lost ? " lost" : ""}${(course.state === "jump") ? " under" : ""}" d="M${p(from)} L${p(dest)}" />` : ""}
      ${craft}
    </svg>
    <div class="scan" aria-hidden="true"></div>
    ${marks}
  </div>
  <span class="stamp tl">${esc(G("day", { n: dayWord(dayOf(now), true) }))}</span>${data.worlds.length ? `<span class="stamp br">${esc(G((data.worlds.length === 1) ? "chartedOne" : "charted", { n: data.worlds.length }))}</span>` : ""}
  <div class="zoom"><button type="button" data-act="zoomOut" aria-label="${esc(G("zoom.out"))}" data-tooltip="${esc(G("zoom.out"))}"><i class="fa-solid fa-minus" inert></i></button><button type="button" data-act="zoomIn" aria-label="${esc(G("zoom.in"))}" data-tooltip="${esc(G("zoom.in"))}"><i class="fa-solid fa-plus" inert></i></button><button type="button" data-act="fit" aria-label="${esc(G("zoom.fit"))}" data-tooltip="${esc(G("zoom.fit"))}"><i class="fa-solid fa-expand" inert></i></button>${groundView(data, ui)}</div>`;
}

/** The whole window. `env`: gm, mayPlot (this user may plot the jump), now (the world's clock), ship (its name), drive (its hyperdrive's class). */
export function chartHTML(data, ui, env) {
  const { gm, now } = env, at = worldOf(data, data.at), course = data.course, dest = course ? worldOf(data, course.to) : null, from = course ? worldOf(data, course.from) : null;
  const sel = worldOf(data, ui.sel), jumping = course?.state === "jump", out = jumping ? (worldOf(data, ui.out) ?? dest) : null;
  const region = w => w?.region ? G(`region.${w.region}`) : "";
  const tile = (value, label) => `<div class="readout fact"><b>${esc(value)}</b><span>${esc(label)}</span></div>`;

  // Where the party is.
  const last = at ? (visitsOf(data, at.id).at(-1) ?? null) : null;
  const position = jumping ? `<div class="name${course.lost ? " none" : ""}">${esc(G(course.lost ? "nowhere" : "inHyperspace"))}</div><div class="sub">${esc(G("bound", { name: dest?.name ?? "" }))}</div>`
    : at ? `<div class="name">${esc(at.name)}</div><div class="sub">${esc([region(at), (last === null) ? "" : G("arrivedDay", { n: dayWord(dayOf(last), true) })].filter(Boolean).join(" · "))}</div>`
      : `<div class="name none">${esc(G("nowhere"))}</div>`;

  // The course.
  let leg = "";
  if ( course && dest ) {
    const time = (course.days > 0) ? daysText(course.days) : (course.lost || !env.drive) ? "—" : G("plot.formula", { die: env.die ?? "1d6", drive: env.drive });
    const line = course.lost ? `<p class="hint warn"><i class="fa-solid fa-triangle-exclamation" inert></i> ${esc(G("state.lost", { name: env.ship ?? "" }))}</p>`
      : jumping ? `<p class="hint">${esc(G(course.late ? "state.late" : "state.jump", { name: env.ship ?? "" }))}</p>` : `<p class="hint">${esc(G("state.plotted"))}</p>`;
    leg = `<h4>${esc(G("course"))}</h4>
      <div class="readout leg"><div class="way"><span>${esc(from?.name ?? G("deepSpace"))}</span><i class="fa-solid fa-angles-right" inert></i><span>${esc(dest.name)}</span></div>
        <div class="figs"><div><b>${esc(time)}</b><span>${esc(G("journey"))}</span></div><div><b>${env.drive ? esc(G("class", { n: env.drive })) : "—"}</b><span>${esc(G("hyperdrive"))}</span></div></div></div>
      ${line}
      ${(gm && jumping) ? `<div class="chips"><button type="button" class="saga-chip" data-act="out"><span>${esc(G("comesOut", { name: out?.name ?? "" }))}</span></button><button type="button" class="saga-chip" data-act="clear"><span>${esc(G("abandon"))}</span></button></div>` : ""}
      ${(gm && !jumping) ? `<div class="chips"><button type="button" class="saga-chip" data-act="clear"><span>${esc(G("clear"))}</span></button></div>` : ""}`;
  }
  const ship = gm ? `<div class="shiprow"><span>${esc(G("ship"))}</span><button type="button" class="saga-chip" data-act="ship"><span>${esc(env.ship ?? G("chooseShip"))}</span></button></div>`
    : env.ship ? `<div class="shiprow"><span>${esc(G("ship"))}</span><b>${esc(env.ship)}</b></div>` : "";

  // The world that is picked.
  let survey = "";
  if ( sel ) {
    const facts = factsOf(sel), days = visitsOf(data, sel.id).map(dayOf), away = sel.id !== data.at;
    const recourse = gm && away && !jumping && course && (course.to !== sel.id);
    survey = `<h4>${esc(G("survey"))}</h4>
      ${sel.img ? `<div class="vista"><img src="${esc(sel.img)}" alt=""></div>` : ""}
      <div class="wname"><span>${esc(sel.name)}</span>${region(sel) ? `<span class="tag">${esc(region(sel))}</span>` : ""}</div>
      <div class="facts">${tile(facts.gravity, G("fact.gravity"))}${tile(facts.atmosphere, G("fact.atmosphere"))}${tile(facts.climate, G("fact.climate"))}</div>
      ${(gm && sel.hazard) ? `<div class="saga-known"><span>${esc(G("airIs", { hazard: sel.hazard.name }))}</span></div>` : ""}
      ${days.length ? `<div class="saga-known">${days.map((n, i) => `<span>${esc(G(i ? "day" : "arrivedDay", { n: dayWord(n, true) }))}</span>`).join("")}</div>` : `<p class="hint">${esc(G("unvisited"))}</p>`}
      ${(recourse || gm) ? `<div class="chips">${recourse ? `<button type="button" class="saga-chip" data-act="course"><span>${esc(G("setCourse", { name: sel.name }))}</span></button>` : ""}
        ${gm ? `<button type="button" class="saga-chip${shownPoints().includes(sel.name) ? " on" : ""}" data-act="sysPointSel" aria-pressed="${shownPoints().includes(sel.name)}"><span>${esc(G("sys.point"))}</span></button><button type="button" class="saga-chip" data-act="turnName" data-tooltip="${esc(G("sys.turnKey"))}"><span>${esc(G("sys.turn"))}</span></button>` : ""}
        ${(gm && ui.edit) ? `<button type="button" class="saga-chip" data-act="world"><span>${esc(G("edit.world"))}</span></button>${(away && !jumping) ? `<button type="button" class="saga-chip" data-act="here"><span>${esc(G("edit.here"))}</span></button>` : ""}` : ""}</div>` : ""}`;
  }
  else if ( !data.worlds.length ) survey = `<p class="hint">${esc(G(gm ? "emptyGM" : "empty"))}</p>`;

  // The one thing to do next.
  const main = (gm && jumping && out) ? `<button type="button" class="primary" data-act="arrive">${esc(G("confirm", { name: out.name }))}</button>`
    : (course && !jumping && env.mayPlot) ? `<button type="button" class="primary" data-act="plot">${esc(G("plot.button"))}</button>`
      : (gm && sel && !course && (sel.id !== data.at)) ? `<button type="button" class="primary" data-act="course">${esc(G("setCourse", { name: sel.name }))}</button>` : "";

  const tools = gm ? `<div class="tools">${ui.edit ? `<button type="button" class="saga-chip" data-act="chart"><span>${esc(G("edit.chart"))}</span></button><button type="button" class="saga-chip${ui.adding ? " on" : ""}" data-act="add" aria-pressed="${!!ui.adding}"><span>${esc(G("edit.add"))}</span></button>` : ""}
    <button type="button" class="saga-chip${ui.edit ? " on" : ""}" data-act="edit" aria-pressed="${!!ui.edit}"><span><i class="fa-solid fa-compass-drafting" inert></i> ${esc(G("edit.title"))}</span></button></div>` : "";

  return `<div class="galaxy${data.map.img ? "" : " bare"}">
    <div class="chart">${plateHTML(data, ui, now)}<canvas class="systems" aria-hidden="true"></canvas><div class="sysrings"></div>${systemsBar(data, ui, gm)}${tools}${gm ? groundTools(data, ui) : ""}${ui.adding ? `<p class="prompt">${esc(G("edit.where"))}</p>` : ""}</div>
    <aside class="deck"><div class="pos"><span class="cap">${esc(G("position"))}</span>${position}</div>${ship}${leg}${survey}${main ? `<footer>${main}</footer>` : ""}</aside>
  </div>`;
}

/* -------------------------------------------- */
/*  The window                                  */
/* -------------------------------------------- */

class GalaxyWindow extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = { id: "saga-galaxy", classes: ["saga", "saga-attack", "saga-galaxy"], tag: "div", window: { icon: "fa-solid fa-route", resizable: true }, position: { width: 1180, height: 700 } };

  ui = { sel: "", out: "", edit: false, adding: false };

  /** This viewer's own view of the chart: how many times the size that fits, and how far it is moved (galaxy.mjs zoomAbout). */
  view = { k: 1, x: 0, y: 0 };

  get title() { return G("title"); }

  /** @override */
  async _renderHTML() {
    const data = stateNow(), ship = shipOf(data), gm = game.user.isGM;
    if ( gm && !data.worlds.length && !this.started ) this.ui.edit = true;
    this.started = true;
    if ( !worldOf(data, this.ui.sel) ) this.ui.sel = data.course?.to ?? data.at ?? "";
    if ( !gm ) { this.ui.edit = false; this.ui.adding = false; }
    const drive = ship ? (await import("./vehicle.mjs")).vehicleView(ship).hyperdrive : null;
    return chartHTML(data, this.ui, { gm, now: game.time.worldTime, ship: ship?.name ?? null, drive, die: CONFIG.SAGA?.vehicleRules?.astrogation?.days, mayPlot: !!ship && (gm || astrogators(ship).length > 0) });
  }

  /** @override */
  _replaceHTML(result, content) {
    groundStyle();
    content.innerHTML = result;
    content.onclick = event => this.#click(event);
    content.onpointerdown = event => this.#grab(event);
    content.oninput = event => systemsInput(this, event);
    // The keys, once the chart has been clicked: + and - zoom, 0 shows the whole galaxy.
    this.element.tabIndex = -1;
    this.element.onkeydown = event => {
      if ( event.target.closest("input, textarea, select") || event.ctrlKey || event.metaKey || event.altKey ) return;
      const to = ["+", "="].includes(event.key) ? this.view.k * 1.5 : ["-", "_"].includes(event.key) ? this.view.k / 1.5 : (event.key === "0") ? 1 : null;
      // Z turns the name of the world under the pointer, or of the one picked, about its mark (the GM).
      if ( (event.key.toLowerCase() === "z") && game.user.isGM ) {
        const id = this.element.querySelector("button[data-world]:hover")?.dataset.world ?? this.ui.sel;
        if ( id ) { event.preventDefault(); event.stopPropagation(); this.#turn(id); }
        return;
      }
      if ( to === null ) return;
      event.preventDefault(); event.stopPropagation();
      this.#zoom(to);
    };
    // The wheel, or a pinch on a touchpad, zooms about the pointer.
    content.onwheel = event => {
      const chart = event.target.closest(".chart");
      if ( !chart || event.target.closest(".sysbar") ) return;
      event.preventDefault();
      this.#zoom(this.view.k * Math.exp(-event.deltaY * (event.ctrlKey ? 0.01 : 0.0015)), event);
    };
    this.namesAt = null;
    this.#show();
    // Measured again once the window has its size and its letters.
    document.fonts?.ready.then(() => requestAnimationFrame(() => { if ( this.rendered ) { this.namesAt = null; this.#show(); } }));
    systemsDrawn(this);
  }

  /** The view changed from outside (a glide to a system). */
  look(view) { this.#show(view); }

  /** The view put on the chart as it is drawn now. */
  #show(view = this.view) {
    const chart = this.element?.querySelector(".chart"), plate = chart?.querySelector(".plate");
    if ( !plate ) return;
    plate.style.setProperty("--k", 1);
    const fit = { w: plate.offsetWidth, h: plate.offsetHeight }, room = { w: chart.clientWidth, h: chart.clientHeight };
    this.view = panWithin(view, fit, room); this.fit = fit;
    plate.style.setProperty("--k", this.view.k);
    // A lane's name is written in the drawing's own units: this keeps it one size on the screen at every zoom.
    const ground = plate.querySelector("svg.ground");
    if ( ground ) ground.style.setProperty("--lane-type", `${Math.round((11.5 * ground.viewBox.baseVal.width / (fit.w * this.view.k)) * 1000) / 1000}px`);
    plate.style.setProperty("--fit", `${fit.w}px`); plate.style.setProperty("--fith", `${fit.h}px`);
    plate.dataset.tier = (this.view.k < 1.7) ? 0 : (this.view.k < 3.4) ? 1 : 2;
    plate.style.transform = `translate(${Math.round(this.view.x)}px, ${Math.round(this.view.y)}px)`;
    chart.querySelector('[data-act="fit"]').disabled = this.view.k <= 1;
    chart.querySelector('[data-act="zoomOut"]').disabled = this.view.k <= 1;
    chart.querySelector('[data-act="zoomIn"]').disabled = this.view.k >= ZOOM_MAX;
    if ( this.namesAt !== `${this.view.k}|${fit.w}` ) { this.namesAt = `${this.view.k}|${fit.w}`; this.#names(); }
    drawSystems(this);
  }

  /** The names step out of each other's way: worked out anew whenever the chart is drawn or its size changes. */
  #names() {
    const plate = this.element?.querySelector(".plate"); if ( !plate ) return;
    const W = plate.offsetWidth, H = plate.offsetHeight, all = [...plate.querySelectorAll("button[data-world]")];
    const marks = all.map(b => { const l = b.querySelector(".lbl"), c = b.classList;
      return { cx: (parseFloat(b.style.left) / 100) * W, cy: (parseFloat(b.style.top) / 100) * H, w: l.offsetWidth, h: l.offsetHeight, fixed: b.dataset.side, first: (parseFloat(b.style.left) > 80) ? "left" : "right",
        rank: c.contains("here") ? 0 : c.contains("dest") ? 1 : c.contains("sel") ? 2 : c.contains("seen") ? 3 : c.contains("t2") ? 6 : c.contains("t1") ? 5 : 4 }; });
    const sides = placeNames(marks);
    sides.forEach((side, i) => { for ( const s of ["left", "below", "above"] ) all[i].classList.toggle(s, s === side); });
    // Where no side is free, the lesser name (and a territory's behind it) waits until the view is closer. Fully zoomed in, every name is there.
    const els = [...all.keys()].sort((a, b) => (marks[a].rank - marks[b].rank) || (a - b)).map(i => ({ el: all[i], ...nameBox(marks[i], sides[i]), stay: marks[i].rank < 3 }))
      .concat([...plate.querySelectorAll(".ground-words .tn")].map(el => ({ el, x: el.offsetLeft - (el.offsetWidth / 2), y: el.offsetTop - (el.offsetHeight / 2), w: el.offsetWidth, h: el.offsetHeight })));
    const late = (Number(plate.dataset.tier) < 2) ? givenWay(els) : [];
    els.forEach((e, i) => e.el.classList.toggle("waits", late.includes(i)));
  }

  /** Zoom to a size about where a pointer is (about the middle with none). */
  #zoom(to, event = null) {
    // (The picture is centred in the chart's inside, which its padding may put off the middle of its box.)
    const chart = this.element.querySelector(".chart"), box = chart.getBoundingClientRect(), pad = getComputedStyle(chart), n = key => parseFloat(pad[key]) || 0;
    const middle = { x: box.left + n("paddingLeft") + ((box.width - n("paddingLeft") - n("paddingRight")) / 2), y: box.top + n("paddingTop") + ((box.height - n("paddingTop") - n("paddingBottom")) / 2) };
    const p = event ? { x: event.clientX - middle.x, y: event.clientY - middle.y } : { x: 0, y: 0 };
    this.#show(zoomAbout(this.view, to, p, { max: ZOOM_MAX }));
  }

  async #click(event) {
    const plate = event.target.closest(".plate"), b = event.target.closest("button"), ui = this.ui;
    if ( this.dragged ) { this.dragged = false; return; }
    if ( await systemsClick(this, event) ) return;
    if ( await groundClick(this, event) ) return;
    if ( await groundAct(this, b?.dataset.act) ) return;
    // A new world, where the GM points.
    if ( ui.adding && plate && !b?.dataset.act ) {
      const box = plate.getBoundingClientRect();
      ui.adding = false;
      return this.#world(cleanWorld({ id: foundry.utils.randomID(), x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height }), true);
    }
    if ( !b ) return;
    if ( b.dataset.world ) { ui.sel = b.dataset.world; return this.render(); }
    const data = stateNow(), sel = worldOf(data, ui.sel);
    switch ( b.dataset.act ) {
      case "zoomIn": return this.#zoom(this.view.k * 1.5);
      case "zoomOut": return this.#zoom(this.view.k / 1.5);
      case "fit": return this.#show({ k: 1, x: 0, y: 0 });
      case "edit": ui.edit = !ui.edit; ui.adding = false; return this.render();
      case "add": ui.adding = !ui.adding; return this.render();
      case "chart": return new foundry.applications.apps.FilePicker.implementation({ type: "image", current: data.map.img, callback: path => {
        const img = new Image();
        img.onload = () => save({ ...stateNow(), map: { img: path, w: img.naturalWidth || 16, h: img.naturalHeight || 10 } });
        img.onerror = () => save({ ...stateNow(), map: { img: path, w: 16, h: 10 } });
        img.src = path;
      } }).render({ force: true });
      case "sysPointSel": return sel ? pointWorld(sel.id) : null;
      case "turnName": return sel ? this.#turn(sel.id) : null;
      case "world": return sel ? this.#world(sel, false) : null;
      case "here": return sel ? save({ ...data, at: sel.id, course: null }) : null;
      case "ship": return this.#ship(data);
      case "course": { const course = sel ? courseTo(data, sel.id) : null; if ( course ) { ui.out = ""; return save({ ...data, course }); } return null; }
      case "clear": ui.out = ""; return save({ ...data, course: null });
      case "plot": b.disabled = true; return plotJump().finally(() => this.render());
      case "out": {
        const { pickFrom } = await import("./picker.mjs");
        const got = await pickFrom(data.worlds.map(w => ({ id: w.id, name: w.name, img: w.img || "icons/svg/sun.svg", words: w.region ? G(`region.${w.region}`) : "" })), { title: G("comesOutTitle") });
        if ( got ) { ui.out = got.id; this.render(); }
        return null;
      }
      case "arrive": { const id = worldOf(data, ui.out)?.id ?? data.course?.to; b.disabled = true; ui.out = ""; ui.sel = id; return confirmArrival(id); }
    }
  }

  /** Two fingers on the chart: pinching zooms about the point between them. */
  #touches = new Map();

  /** A drag on the chart moves the view; in cartography a drag that starts on a world's mark moves that world instead. */
  #pan(event) {
    const chart = event.target.closest(".chart");
    if ( !chart || event.target.closest(".tools, .zoom, .sysbar, .sysring") ) return;
    const touches = this.#touches, from = { ...this.view }, start = { x: event.clientX, y: event.clientY };
    touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
    let moved = false, spread = 0;
    const move = ev => {
      if ( !touches.has(ev.pointerId) ) return;
      touches.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if ( touches.size >= 2 ) {
        const [a, b] = [...touches.values()], now = Math.hypot(a.x - b.x, a.y - b.y);
        if ( spread && now ) this.#zoom(this.view.k * (now / spread), { clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 });
        spread = now; moved = true;
        return;
      }
      if ( spread ) return;
      if ( !moved && (Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 4) ) return;
      moved = true;
      chart.classList.add("panning");
      this.#show({ k: from.k, x: from.x + (ev.clientX - start.x), y: from.y + (ev.clientY - start.y) });
    };
    const up = ev => {
      touches.delete(ev.pointerId);
      if ( ev.pointerId !== event.pointerId ) return;
      for ( const type of ["pointermove", "pointerup", "pointercancel"] ) window.removeEventListener(type, (type === "pointermove") ? move : up);
      chart.classList.remove("panning");
      // (The click that ends a drag neither marks a world nor picks one.)
      if ( moved ) { this.dragged = true; setTimeout(() => { this.dragged = false; }, 0); }
    };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", up);
  }

  /** A world's name goes a quarter round its mark: right, below, left, above. */
  #turn(id) {
    const data = stateNow(), at = data.worlds.findIndex(w => w.id === id), w = data.worlds[at];
    if ( !w || !game.user.isGM ) return null;
    const shared = data.worlds.slice(0, at).filter(o => (Math.abs(o.x - w.x) < 0.003) && (Math.abs(o.y - w.y) < 0.003)).length;
    return save(withWorld(data, { ...w, side: turnedName(w, shared) }));
  }

  /** In cartography a world is moved by dragging its mark. */
  #grab(event) {
    const mark = event.target.closest("button[data-world]"), plate = event.target.closest(".plate");
    if ( !event.target.closest("input, select, textarea") ) this.element.focus({ preventScroll: true });
    if ( event.button !== 0 ) return;
    if ( !this.ui.edit || this.ui.adding || !mark || !plate ) return this.#pan(event);
    const box = plate.getBoundingClientRect(), start = { x: event.clientX, y: event.clientY };
    let moved = false;
    const at = ev => ({ x: Math.min(1, Math.max(0, (ev.clientX - box.left) / box.width)), y: Math.min(1, Math.max(0, (ev.clientY - box.top) / box.height)) });
    const move = ev => {
      if ( !moved && (Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 4) ) return;
      moved = true;
      const p = at(ev); mark.style.left = pct(p.x); mark.style.top = pct(p.y);
    };
    const up = ev => {
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up);
      if ( !moved ) return;
      this.dragged = true;
      const data = stateNow(), world = worldOf(data, mark.dataset.world);
      if ( world ) save(withWorld(data, { ...world, ...at(ev) }));
    };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  }

  /** The party's ship: one of the vehicles with a hyperdrive. */
  async #ship(data) {
    const { vehicleView } = await import("./vehicle.mjs"), { pickFrom } = await import("./picker.mjs");
    const list = game.actors.filter(a => a.type === "vehicle").map(a => ({ a, drive: vehicleView(a).hyperdrive })).filter(x => x.drive).map(({ a, drive }) => ({ id: a.uuid, name: a.name, img: a.img, words: G("class", { n: drive }) }));
    if ( !list.length ) return ui.notifications.warn(G("warn.noShips"));
    const got = await pickFrom(list, { title: G("chooseShip") });
    if ( got ) save({ ...stateNow(), ship: got.id });
  }

  /** A world's record, for the GM: what it is called, where it lies, what it is like. */
  async #world(world, fresh) {
    const select = (name, list, now, word) => `<select name="${name}">${list.map(k => `<option value="${esc(k)}"${(k === now) ? " selected" : ""}>${esc(word(k))}</option>`).join("")}</select>`;
    const row = (label, field) => `<div class="form-group"><label>${esc(label)}</label><div class="form-fields">${field}</div></div>`;
    const tail = path => decodeURIComponent(String(path).split("/").pop() ?? "");
    let img = world.img, hazard = world.hazard, known = world.known ?? "";
    const done = await foundry.applications.api.DialogV2.wait({ window: { title: fresh ? G("edit.newWorld") : world.name, icon: "fa-solid fa-globe" }, classes: ["saga", "saga-attack", "saga-galaxy-world"], position: { width: 460 }, rejectClose: false,
      content: `<div class="saga-galaxy-record">
        ${row(G("field.known"), `<button type="button" data-known>${esc(G("field.chooseKnown"))}</button>`)}
        ${row(G("field.name"), `<input type="text" name="name" value="${esc(world.name)}" autocomplete="off" autofocus>`)}
        ${row(G("field.region"), select("region", ["", ...Object.keys(GALAXY.regions)], world.region, k => k ? G(`region.${k}`) : G("region.none")))}
        ${row(G("field.picture"), `<button type="button" data-img></button><button type="button" data-noimg aria-label="${esc(G("field.noPicture"))}" data-tooltip="${esc(G("field.noPicture"))}"><i class="fa-solid fa-xmark" inert></i></button>`)}
        ${row(G("fact.gravity"), select("gravity", GALAXY.gravity, world.gravity, k => game.i18n.localize(`SAGA.Gravity.${k}`)))}
        ${row(G("fact.atmosphere"), select("atmosphere", GALAXY.atmosphere, world.atmosphere, k => G(`atmosphere.${k}`)))}
        ${row(G("field.hazard"), `<button type="button" data-hazard></button><button type="button" data-nohazard aria-label="${esc(G("field.noHazard"))}" data-tooltip="${esc(G("field.noHazard"))}"><i class="fa-solid fa-xmark" inert></i></button>`)}
        ${row(G("fact.climate"), select("climate", GALAXY.climate, world.climate, k => G(`climate.${k}`)))}
        ${territoryOf(stateNow(), world) ? row(G("field.territory"), `<span>${esc(territoryOf(stateNow(), world))}</span>`) : ""}
        ${row(G("field.lanes"), `<div class="chips">${LANES.map(l => `<label class="saga-chip"><input type="checkbox" name="lane.${l.id}"${lanesOf(world).includes(l.id) ? " checked" : ""}><span>${esc(l.name)}</span></label>`).join("")}</div>`)}</div>`,
      render: (event, dialog) => {
        const root = dialog.element, q = s => root.querySelector(s);
        const show = () => { q("[data-img]").textContent = img ? tail(img) : G("field.choosePicture"); q("[data-noimg]").hidden = !img; q("[data-hazard]").textContent = hazard?.name ?? G("field.chooseHazard"); q("[data-nohazard]").hidden = !hazard; };
        q("[data-img]").addEventListener("click", () => new foundry.applications.apps.FilePicker.implementation({ type: "image", current: img, callback: path => { img = path; show(); } }).render({ force: true }));
        q("[data-noimg]").addEventListener("click", () => { img = ""; show(); });
        // A known world fills the record in; every field can still be changed, and the GM still says where it lies.
        q("[data-known]").addEventListener("click", async () => {
          const [{ pickFrom }, { knownWorlds, knownWorld, chartFacts }] = await Promise.all([import("./picker.mjs"), import("./worlds.mjs")]);
          const got = await pickFrom(knownWorlds().map(w => ({ id: w.slug, name: w.name, img: "icons/svg/sun.svg", words: w.region ? G(`region.${w.region}`) : "" })), { title: G("field.known"), placeholder: G("field.knownSearch") });
          if ( !got ) return;
          const facts = chartFacts(knownWorld(got.id)); known = facts.known;
          for ( const key of ["name", "region", "gravity", "atmosphere", "climate"] ) { const el = q(`[name="${key}"]`); if ( el ) el.value = facts[key] ?? ""; }
        });
        q("[data-nohazard]").addEventListener("click", () => { hazard = null; show(); });
        q("[data-hazard]").addEventListener("click", async () => {
          const { pickFrom } = await import("./picker.mjs"), pack = game.packs.get(`${ID}.hazards`), index = pack ? await pack.getIndex({ fields: ["system.kinds", "system.cl"] }) : [];
          const words = h => (h.system?.kinds ?? []).map(k => game.i18n.localize(`SAGA.EffectKind.${k}`)).join(", ");
          const list = [...game.items.filter(i => i.type === "hazard").map(i => ({ id: i.uuid, name: i.name, img: i.img, words: words(i), hay: `${i.name} ${[...(i.system?.kinds ?? [])].join(" ")}`.toLowerCase() })),
            ...[...index].map(e => ({ id: e.uuid ?? `Compendium.${pack.collection}.Item.${e._id}`, name: e.name, img: e.img, words: words(e), hay: `${e.name} ${(e.system?.kinds ?? []).join(" ")}`.toLowerCase() }))];
          const got = await pickFrom(list, { title: G("field.hazard"), placeholder: G("field.hazardSearch") });
          if ( got ) { hazard = { uuid: got.id, name: got.name }; show(); }
        });
        show();
      },
      buttons: [{ action: "save", label: G(fresh ? "edit.mark" : "edit.save"), default: true, callback: (event, button) => new foundry.applications.ux.FormDataExtended(button.form).object },
        ...(fresh ? [] : [{ action: "delete", label: G("edit.remove"), callback: () => "delete" }])] });
    if ( !done ) return this.render();
    const data = stateNow();
    if ( done === "delete" ) { this.ui.sel = ""; return save(withoutWorld(data, world.id)); }
    const next = withWorld(data, { ...world, ...done, name: String(done.name ?? "").trim() || G("edit.newWorld"), img, hazard, known, lanes: LANES.filter(l => done[`lane.${l.id}`]).map(l => l.id), ...spotFor(data, known, world) });
    this.ui.sel = world.id;
    await save(next);
    return syncScenes(next);
  }
}

let open = null;
export function openGalaxy({ edit = false } = {}) {
  open ??= new GalaxyWindow();
  if ( edit && game.user.isGM ) open.ui.edit = true;
  open.render({ force: true });
  return open;
}

/** The chart changed, or the clock moved: an open window shows it. */
export function redraw() { if ( open?.rendered ) open.render(); }
/** The chart, if this user has it open. */
export const chartOpen = () => open?.rendered ? open : null;

/** Its button in the game settings, for the GM: the window in cartography. */
class GalaxySetup extends foundry.applications.api.ApplicationV2 {
  /** @override */
  async render() { openGalaxy({ edit: true }); return this; }
}

export function registerGalaxyMenu() {
  game.settings.registerMenu(ID, "galaxySetup", { name: "SAGA.Galaxy.title", label: "SAGA.Galaxy.menu", hint: "SAGA.Galaxy.menuHint", icon: "fa-solid fa-compass-drafting", type: GalaxySetup, restricted: true });
  Hooks.on("updateWorldTime", () => redraw());
  registerSystems();
}

/* -------------------------------------------- */
/*  The arrival                                 */
/* -------------------------------------------- */

/** A world's card as it comes up for everyone on arrival. */
export function arrivalHTML(world, day) {
  const facts = factsOf(world);
  return `<div class="card">${world.img ? `<div class="vista"><img src="${esc(world.img)}" alt=""></div>` : ""}
    <div class="body"><span class="cap">${esc(G("arrival.title"))}</span><div class="name">${esc(world.name)}</div>
      <div class="sub">${esc([world.region ? G(`region.${world.region}`) : "", G("day", { n: dayWord(day, true) })].filter(Boolean).join(" · "))}</div>
      <div class="facts">${["gravity", "atmosphere", "climate"].map(k => `<div class="fact"><b>${esc(facts[k])}</b><span>${esc(G(`fact.${k}`))}</span></div>`).join("")}</div></div>
    <button type="button" class="shut" aria-label="${esc(G("arrival.close"))}"><i class="fa-solid fa-xmark" inert></i></button></div>`;
}

/** It lies over the map for a while and goes by itself; a click or Escape sends it away sooner. */
export function showArrival(world, day) {
  document.getElementById("saga-arrival")?.remove();
  const el = document.createElement("div");
  el.id = "saga-arrival"; el.setAttribute("role", "status");
  el.innerHTML = arrivalHTML(cleanWorld(world), day);
  const shut = () => { el.classList.add("going"); window.removeEventListener("keydown", key); setTimeout(() => el.remove(), 400); };
  const key = event => { if ( event.key === "Escape" ) shut(); };
  el.addEventListener("click", shut);
  window.addEventListener("keydown", key);
  document.body.append(el);
  setTimeout(() => { if ( el.isConnected ) shut(); }, 14000);
  redraw();
}
