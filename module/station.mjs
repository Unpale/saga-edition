/**
 * The GM's Station panel: a small panel over the map, dragged and kept like the clock's. The challenge level every difficulty of the
 * scene's consoles follows from, the alert, the alarm, and the consoles to put on the map. While it is open, lines run from each
 * console to the doors it controls. Beside it, each console's own settings, which take effect as they are changed.
 */
import { navFileSelect } from "./navdata.mjs";
import { SAGA } from "./config.mjs";
import { VOICES } from "./data/voices.mjs";
import { K, consolesOf, consoleOf, doorsOf, stationOf, setStation, soundAlarm, silenceAlarm, placeConsole, deleteConsole, changeConsole, mendConsole, breakConsole, useConsole, showLines, pickPoint, dcOf, startWipe, stopWipe } from "./consoles.mjs";
import { aimCamera } from "./cameras.mjs";
import { leftText } from "./clock.mjs";
import { zonesOf, zoneData, placeZone, flipZone, switchZone, showZone, wireSets } from "./dangers.mjs";

const ID = "saga-edition";
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const chip = (on, attrs, label) => `<button type="button" class="saga-chip${on ? " on" : ""}" ${attrs}><span>${label}</span></button>`;
/** What a file's download is counted in: "" for one only read. */
const unitOf = f => f.rounds ? (f.unit || "round") : "";
const D = (key, data) => data ? game.i18n.format(`SAGA.Danger.${key}`, data) : game.i18n.localize(`SAGA.Danger.${key}`);
let panel = null, wipeRounds = SAGA.consoleWipe;
const where = () => game.settings.get(ID, "stationPlace") ?? {};

/** Whether anything of somebody here, or of the players' characters, goes by whose computers these are (an XCalq stealth pack does). */
const sideMatters = scene => [...new Set([...scene.tokens.map(t => t.actor), ...game.actors.filter(a => a.hasPlayerOwner)])].some(a => a?.system?.modifiers?.reminders?.some(r => [...(r.when ?? []), ...(r.whenAny ?? []), ...(r.unless ?? [])].includes("allianceSystem")));

export function openStation() {
  if ( panel ) return closeStation();
  if ( !canvas?.scene ) return;
  panel = document.createElement("section");
  panel.id = "saga-stationpanel";
  panel.className = "saga saga-dialog saga-attack";
  document.body.append(panel);
  // Dragged nowhere yet, it stands beside the sidebar: clear of the toolbar's list and of the clock.
  const at = where(), side = document.getElementById("ui-right")?.getBoundingClientRect(), edge = (side?.width ? side.left : window.innerWidth) - panel.offsetWidth - 12;
  panel.style.left = `${Math.min(Math.max(0, at.left ?? edge), window.innerWidth - 80)}px`;
  panel.style.top = `${Math.min(Math.max(0, at.top ?? 16), window.innerHeight - 60)}px`;
  showLines(true);
  refreshStation();
}
export function closeStation() { panel?.remove(); panel = null; showLines(false); }

export function refreshStation() {
  settingsApps.forEach(app => { if ( !consoleOf(app.scene, app.console) ) app.close(); });
  if ( !panel ) return;
  const scene = canvas.scene;
  if ( !scene ) return closeStation();
  const st = stationOf(scene), left = st.alarm ? st.alarm.end - game.time.worldTime : 0, list = consolesOf(scene);
  panel.innerHTML = `<div class="top"><i class="fa-solid fa-grip-vertical grip" inert></i><b>${esc(K("station"))}</b><button type="button" class="fold" data-close aria-label="${esc(K("close"))}"><i class="fa-solid fa-xmark" inert></i></button></div>
    <h4>${esc(K("level"))}</h4><div class="chips level">${chip(false, `data-cl="-1" aria-label="${esc(K("lower"))}"`, "−")}<span class="cl">${st.cl}</span>${chip(false, `data-cl="1" aria-label="${esc(K("higher"))}"`, "+")}<small>${esc(K("dcs", { medium: dcOf(scene, "medium"), moderate: dcOf(scene, "moderate"), hard: dcOf(scene, "hard") }))}</small></div>
    ${(st.owner || sideMatters(scene)) ? `<h4>${esc(K("whose"))}</h4><div class="chips">${["", "alliance"].map(k => chip((st.owner ?? "") === k, `data-owner="${k}"`, esc(K(`owner.${k || "other"}`)))).join("")}</div>` : ""}
    <h4>${esc(K("alert"))}</h4><div class="chips">${[0, 1, 2].map(i => chip(st.alert === i, `data-alert="${i}"`, esc(K(`alerts.${i}`)))).join("")}</div>
    <h4>${esc(K("alarm"))}</h4>${st.alarm ? `<div class="chips"><span class="left">${esc((left > 0) ? leftText(left) : K("here"))}</span><small>${esc(K((st.alarm.level === 1) ? "techniciansCome" : "guardsCome"))}</small>${chip(false, "data-hush", esc(K("callOff")))}</div>`
      : `<div class="chips">${[1, 2, 3].map(i => chip(false, `data-alarm="${i}"`, esc(K("alarmLevel", { n: i })))).join("")}</div>`}
    <h4>${esc(K("wipe"))}</h4>${st.wipe ? `<div class="chips"><span class="left">${esc(leftText(st.wipe.end - game.time.worldTime))}</span>${chip(false, "data-wipe-stop", esc(K("callOff")))}</div>`
      : `<div class="chips"><input type="number" name="wipe" min="1" step="1" value="${wipeRounds}" aria-label="${esc(K("rounds"))}"><small>${esc(K("rounds"))}</small>${chip(false, "data-wipe", esc(K("start")))}</div>`}
    <h4>${esc(K("place"))}</h4><div class="chips">${Object.keys(SAGA.consoles).map(k => chip(false, `data-place="${k}"`, esc(K(`kind.${k}`)))).join("")}${chip(false, "data-zone-new", esc(D("trapRoom")))}</div>${zoneRows(scene)}
    ${list.length ? `<h4>${esc(K("onMap"))}</h4><ul class="list">${list.map(c => `<li data-id="${c.id}"><a role="button" tabindex="0" data-show>${esc(c.name)}</a><small>${esc(c.broken ? K("deadShort") : c.download ? K("downloadShort") : c.locked ? K("lockedOut") : c.talk ? c.talk.name : "")}</small><button type="button" class="fold" data-edit aria-label="${esc(K("settings"))}"><i class="fa-solid fa-gear" inert></i></button></li>`).join("")}</ul>` : ""}`;
  const on = (sel, fn) => panel.querySelectorAll(sel).forEach(el => el.addEventListener("click", () => fn(el))), idOf = el => el.closest("[data-id]").dataset.id;
  on("[data-close]", closeStation);
  on("[data-cl]", el => setStation(scene, { cl: Math.clamp(st.cl + Number(el.dataset.cl), 1, 20) }));
  on("[data-owner]", el => setStation(scene, { owner: el.dataset.owner }));
  on("[data-alert]", el => setStation(scene, { alert: Number(el.dataset.alert) }));
  on("[data-alarm]", el => soundAlarm(scene, Number(el.dataset.alarm)));
  on("[data-hush]", () => silenceAlarm(scene));
  panel.querySelector("[name=wipe]")?.addEventListener("change", event => { wipeRounds = Math.max(1, Number(event.target.value) || SAGA.consoleWipe); });
  on("[data-wipe]", () => startWipe(scene, wipeRounds));
  on("[data-wipe-stop]", () => stopWipe(scene));
  on("[data-place]", async el => { el.classList.add("on"); const id = await placeConsole(el.dataset.place); el.classList.remove("on"); if ( id ) openConsoleSettings(scene, id); });
  on("[data-zone-new]", async el => { el.classList.add("on"); const id = await placeZone(); el.classList.remove("on"); refreshStation(); if ( id ) openZone(scene, id); });
  const zoneOf = el => scene.regions.get(el.closest("[data-zone]").dataset.zone);
  on("[data-zone-flip]", el => flipZone(scene, zoneOf(el)));
  on("[data-zone-edit]", el => openZone(scene, zoneOf(el).id));
  on("[data-show]", el => { const c = consoleOf(scene, idOf(el)); canvas.animatePan({ x: c.x, y: c.y }); if ( !c.broken ) useConsole(scene, c.id); });
  on("[data-edit]", el => openConsoleSettings(scene, idOf(el)));
  panel.querySelector(".top").addEventListener("pointerdown", event => {
    if ( event.target.closest("button") ) return;
    const box = panel.getBoundingClientRect(), dx = event.clientX - box.left, dy = event.clientY - box.top;
    const move = e => { panel.style.left = `${e.clientX - dx}px`; panel.style.top = `${e.clientY - dy}px`; };
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); const b = panel?.getBoundingClientRect(); if ( b ) game.settings.set(ID, "stationPlace", { left: Math.round(b.left), top: Math.round(b.top) }); };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  });
}

/* -------------------------------------------- */
/*  Trap rooms                                  */
/* -------------------------------------------- */

/** Those of the map, each with its switch. */
function zoneRows(scene) {
  const list = zonesOf(scene);
  return list.length ? `<h4>${esc(D("trapRooms"))}</h4><ul class="list">${list.map(r => `<li data-zone="${r.id}"><a role="button" tabindex="0" data-zone-edit>${esc(r.name)}</a>${chip(zoneData(r).on, "data-zone-flip", esc(D(zoneData(r).on ? "on" : "off")))}</li>`).join("")}</ul>` : "";
}

/** What one does, to whom, and whether the players see it. Its shape is the region's own. */
class ZoneSettings extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = { classes: ["saga", "saga-attack", "saga-console-settings"], tag: "div", window: { icon: "fa-solid fa-triangle-exclamation", resizable: true }, position: { width: 440, height: "auto" } };
  constructor(region) { super({ id: `saga-zone-${region.id}` }); this.region = region; }
  get title() { return this.region.name; }
  async _renderHTML() {
    const z = zoneData(this.region), row = (label, field) => `<label class="set"><span>${esc(D(label))}</span>${field}</label>`;
    const pick = (name, options, now) => `<select name="${name}">${options.map(([v, l]) => `<option value="${v}"${(String(now) === String(v)) ? " selected" : ""}>${esc(l)}</option>`).join("")}</select>`;
    return `<div class="body">${row("name", `<input type="text" name="name" value="${esc(this.region.name)}">`)}${row("does", pick("does", ["hazard", "alarm", "tell"].map(k => [k, D(`doing.${k}`)]), z.does))}
      ${(z.does === "hazard") ? `<h4>${esc(D("hazards"))}</h4><ul class="switches">${z.hazards.map((h, i) => `<li><span>${esc(h)}</span><button type="button" class="fold" data-less="${i}" aria-label="${esc(K("drop"))}"><i class="fa-solid fa-xmark" inert></i></button></li>`).join("")}</ul><div class="chips">${chip(false, "data-more", esc(D("addHazard")))}</div>` : ""}
      ${row("strikes", pick("spares", [["", D("whom.all")], ["others", D("whom.party")], ["party", D("whom.others")]], z.spares))}${row("now", pick("on", [[1, D("on")], [0, D("off")]], z.on ? 1 : 0))}${(z.does === "hazard") ? `<label class="set"><span>${esc(game.i18n.localize("SAGA.Hazard.flow"))}</span>${pick("flow", [["", game.i18n.localize("SAGA.Hazard.flowNone")], ...[0, 90, 180, 270].map(d => [d, game.i18n.localize(`SAGA.Hazard.flowWay.${d}`)])], z.flow ?? "")}</label>` : ""}${((z.does === "hazard") && (z.ground?.pilotDc > 0)) ? row("squares", pick("protrudes", [["", D("smooth")], ["1", D("protrudes", { n: z.ground.pilotDc })]], z.protrudes ?? "")) : ""}${row("players", pick("seen", [[0, D("hidden")], [1, D("shown")]], z.seen ? 1 : 0))}
      <div class="chips last">${chip(false, "data-gone", esc(K("takeOff")))}</div></div>`;
  }
  _replaceHTML(result, content) {
    content.innerHTML = result;
    const r = this.region, set = change => r.update(Object.fromEntries(Object.entries(change).map(([k, v]) => [`flags.${ID}.danger.${k}`, v]))), on = (sel, type, fn) => content.querySelectorAll(sel).forEach(el => el.addEventListener(type, () => fn(el)));
    on("[name]", "change", async el => {
      if ( el.name === "name" ) { await r.update({ name: el.value.trim() || r.name }); if ( this.window.title ) this.window.title.textContent = r.name; }
      else if ( el.name === "on" ) await switchZone(r, !!Number(el.value));
      else if ( el.name === "seen" ) await showZone(r, !!Number(el.value));
      else await set({ [el.name]: el.value });
      if ( el.name === "does" ) this.render();
    });
    on("[data-more]", "click", async () => { const name = await (await import("./picker.mjs")).pickName(["hazard"]); if ( name ) { await set({ hazards: [...zoneData(r).hazards, name] }); this.render(); } });
    on("[data-less]", "click", async el => { await set({ hazards: zoneData(r).hazards.toSpliced(Number(el.dataset.less), 1) }); this.render(); });
    on("[data-gone]", "click", async () => { await r.delete(); this.close(); });
  }
}
export function openZone(scene, id) { const r = scene.regions.get(id); return zoneData(r) ? new ZoneSettings(r).render({ force: true }) : null; }

/* -------------------------------------------- */
/*  A console's own settings                    */
/* -------------------------------------------- */

const settingsApps = new Map();

class ConsoleSettings extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = { classes: ["saga", "saga-attack", "saga-console-settings"], tag: "div", window: { icon: "fa-solid fa-server", resizable: true }, position: { width: 460, height: "auto" } };
  constructor(scene, id) { super({ id: `saga-console-settings-${id}` }); this.scene = scene; this.console = id; }
  get title() { return consoleOf(this.scene, this.console)?.name ?? ""; }

  async _renderHTML() {
    const con = consoleOf(this.scene, this.console);
    if ( !con ) return "";
    const kind = SAGA.consoles[con.kind], doors = doorsOf(this.scene, con), start = con.start ?? kind.start, how = con.how || kind.how, finds = kind.able.includes("find");
    const pick = (name, options, now) => `<select name="${name}" aria-label="${esc(K(`set.${name}`))}">${options.map(([v, l]) => `<option value="${v}"${(String(now) === String(v)) ? " selected" : ""}>${esc(l)}</option>`).join("")}</select>`;
    const row = (name, field) => `<label class="set"><span>${esc(K(`set.${name}`))}</span>${field}</label>`, last = `<div class="chips last">${con.broken ? chip(false, "data-mend", esc(K("mendNow"))) : chip(false, "data-break", esc(K("breakIt")))}${chip(false, "data-delete", esc(K("takeOff")))}</div></div>`;
    const yes = [[0, K("no")], [1, K("yes")]];
    if ( con.snare ) return `<div class="body">${row("name", `<input type="text" name="name" value="${esc(con.name)}">`)}${row("found", pick("found", yes, con.found ? 1 : 0))}${last}`;
    if ( con.kind === "wire" ) return `<div class="body">${row("name", `<input type="text" name="name" value="${esc(con.name)}">`)}${row("sets", pick("sets", wireSets(this.scene), con.sets))}${row("beams", pick("beams", [0, 1, 2, 3].map(n => [n, String(n + 1)]), con.beams ?? 0))}
      ${row("anyone", pick("anyone", [[0, K("partyOnly")], [1, K("everybody")]], con.anyone ? 1 : 0))}${row("found", pick("found", yes, con.found ? 1 : 0))}${last}`;
    // (The sensor nodes of a room: which room they read, a region of the map, or all of it.)
    if ( con.kind === "node" ) return `<div class="body">${row("name", `<input type="text" name="name" value="${esc(con.name)}">`)}${row("room", pick("room", [["", K("wholeMap")], ...this.scene.regions.map(r => [r.id, r.name])], con.room ?? ""))}${row("found", pick("found", yes, con.found ? 1 : 0))}${row("off", pick("off", [[0, K("nodeOn")], [1, K("nodeOff")]], con.off ? 1 : 0))}${last}`;
    // (A sensor: what it reads, what it does when it goes off, and whether it is on.)
    if ( SAGA.sensors[con.kind] ) return `<div class="body">${row("name", `<input type="text" name="name" value="${esc(con.name)}">`)}
      ${(con.kind === "droid") ? row("passes", pick("passes", [["", K("passes.none")], ["station", K("passes.station")]], con.passes ?? "")) : `${row("room", pick("room", [["", K("roomNear")], ...this.scene.regions.map(r => [r.id, r.name])], con.room ?? ""))}${con.room ? "" : row("far", `<input type="number" name="far" min="1" step="1" value="${Number(con.far) || SAGA.sensors[con.kind].far}">`)}`}
      ${(con.kind === "sonic") ? `${row("anyone", pick("anyone", [[0, K("partyOnly")], [1, K("everybody")]], con.anyone ? 1 : 0))}${row("found", pick("found", yes, con.found ? 1 : 0))}` : ""}
      ${row("goesOff", pick("spots", [["alarm", K("spots.alarm")], ["tell", K("spots.tell")], ["none", K("spots.none")]], con.spots ?? "alarm"))}${row("off", pick("off", [[0, K("nodeOn")], [1, K("nodeOff")]], con.off ? 1 : 0))}${last}`;
    if ( con.kind === "power" ) return `<div class="body">${row("name", `<input type="text" name="name" value="${esc(con.name)}">`)}${row("whole", pick("whole", [[0, K("feedsNear", { n: SAGA.consoleNear })], [1, K("feedsAll")]], con.whole ? 1 : 0))}${row("off", pick("off", [[0, K("powerOn")], [1, K("powerOff")]], con.off ? 1 : 0))}${last}`;
    if ( kind.device ) return `<div class="body">${row("name", `<input type="text" name="name" value="${esc(con.name)}">`)}${row("sees", `<input type="number" name="sees" min="1" step="1" value="${Number(con.sees) || SAGA.camera.sees}">`)}${row("night", pick("night", [[0, K("needsLight")], [1, K("seesDark")]], con.night ? 1 : 0))}${row("spots", pick("spots", [["alarm", K("spots.alarm")], ["tell", K("spots.tell")], ["none", K("spots.none")]], con.spots ?? "none"))}${row("pans", pick("pans", [[0, K("fixed")], [1, K("turning")]], con.pans ? 1 : 0))}<div class="chips">${chip(false, "data-aim", esc(K("aim")))}</div>${last}`;
    return `<div class="body">
      ${row("name", `<input type="text" name="name" value="${esc(con.name)}">`)}
      ${row("voice", pick("voice", Object.entries(VOICES).map(([k, v]) => [k, v.n]).sort((a, b) => a[1].localeCompare(b[1])), con.voice))}
      ${row("start", pick("start", [0, 1, 2, 3, 4].map(i => [i, K(`attitude.${i}`)]), start))}
      ${row("how", pick("how", SAGA.challenge.difficulties.map(d => [d, `${game.i18n.localize(`SAGA.Challenge.how.${d}`)} (${dcOf(this.scene, d)})`]), how))}
      ${row("access", pick("access", [[0, K("anyone")], ...[1, 2, 3, 4, 5].map(i => [i, K("clearance", { n: i })])], con.access ?? 1))}
      ${kind.able.includes("open") ? `<h4>${esc(K("doors"))}</h4><ul class="doors">${doors.map(d => `<li><input type="text" data-door="${d.id}" value="${esc(d.name)}" aria-label="${esc(d.name)}"><small>${esc(d.stuck ? K("stuck") : K(`door.${d.state}`))}</small></li>`).join("")}</ul><div class="chips">${chip(false, "data-link", esc(K("pickDoors")))}${con.doors ? chip(false, "data-usual", esc(K("usualDoors"))) : ""}</div>` : ""}
      ${finds ? `<h4>${esc(K("files"))}</h4><ul class="files">${(con.files ?? []).map((f, i) => `<li data-file="${i}"><input type="text" data-f="name" value="${esc(f.name)}" placeholder="${esc(K("fileName"))}" aria-label="${esc(K("fileName"))}"><select data-f="how" aria-label="${esc(K("fileHow"))}">${Object.entries(SAGA.consoleFind).map(([k, x]) => `<option value="${k}"${(f.how === k) ? " selected" : ""}>${esc(K(`find.${k}`))} (${x.dc})</option>`).join("")}</select><button type="button" class="fold" data-drop aria-label="${esc(K("remove"))}"><i class="fa-solid fa-xmark" inert></i></button>
        <input type="text" data-f="words" value="${esc(f.words)}" placeholder="${esc(K("fileWords"))}" aria-label="${esc(K("fileWords"))}"><span class="dl"><small>${esc(K("dl"))}</small><select data-f="unit" aria-label="${esc(K("dl"))}">${["", "round", "minute", "hour", "open"].map(u => `<option value="${u}"${(unitOf(f) === u) ? " selected" : ""}>${esc(K(`dlUnit.${u || "none"}`))}</option>`).join("")}</select>${["", "open"].includes(unitOf(f)) ? "" : `<input type="number" data-f="rounds" min="1" step="1" value="${f.rounds}" aria-label="${esc(K("dlHowLong"))}">`}${f.wiped ? chip(true, "data-unwipe", esc(K("wiped"))) : ""}</span><textarea data-f="text" rows="2" placeholder="${esc(K("itSays"))}" aria-label="${esc(K("itSays"))}">${esc(f.text)}</textarea>${navFileSelect(f)}</li>`).join("")}</ul><div class="chips">${chip(false, "data-add", esc(K("addFile")))}</div>` : ""}
      ${kind.able.includes("activate") ? `<h4>${esc(K("switches"))}</h4><ul class="switches">${(con.switches ?? []).map((s, i) => `<li><input type="text" data-switch="${i}" value="${esc(s)}" placeholder="${esc(K("switchName"))}" aria-label="${esc(K("switchName"))}"><button type="button" class="fold" data-unswitch="${i}" aria-label="${esc(K("remove"))}"><i class="fa-solid fa-xmark" inert></i></button></li>`).join("")}</ul><div class="chips">${chip(false, "data-newswitch", esc(K("addSwitch")))}</div>` : ""}
      ${last}`;
  }

  _replaceHTML(result, content) {
    content.innerHTML = result;
    const scene = this.scene, id = this.console, change = fn => changeConsole(scene, id, fn);
    const on = (sel, type, fn) => content.querySelectorAll(sel).forEach(el => el.addEventListener(type, () => fn(el)));
    on("[name]", "change", async el => { await change(c => { c[el.name] = ["night", "pans", "whole", "off", "found", "anyone"].includes(el.name) ? !!Number(el.value) : ["start", "access", "sees", "beams", "far"].includes(el.name) ? Number(el.value) : ["room", "passes"].includes(el.name) ? el.value : (el.value.trim() || c[el.name]); }); if ( this.window.title ) this.window.title.textContent = this.title; });
    on("[data-door]", "change", el => scene.walls.get(el.dataset.door)?.update({ [`flags.${ID}.doorName`]: el.value.trim() }));
    on("[data-aim]", "click", async el => { el.classList.add("on"); showLines(true); await aimCamera(scene, id); if ( !panel ) showLines(false); el.classList.remove("on"); });
    on("[data-switch]", "change", el => change(c => { c.switches[Number(el.dataset.switch)] = el.value.trim(); }));
    on("[data-unswitch]", "click", async el => { await change(c => { c.switches.splice(Number(el.dataset.unswitch), 1); }); this.render(); });
    on("[data-newswitch]", "click", async () => { await change(c => { c.switches = [...(c.switches ?? []).filter(Boolean), ""]; }); await this.render(); content.querySelector(".switches li:last-child input")?.focus(); });
    on("[data-link]", "click", async el => {
      el.classList.add("on"); showLines(true);
      const g = scene.grid.size, middle = w => ({ x: (w.c[0] + w.c[2]) / 2, y: (w.c[1] + w.c[3]) / 2 });
      await pickPoint(K("pickHint"), p => {
        const near = scene.walls.filter(w => w.door > 0).map(w => ({ w, d: Math.hypot(middle(w).x - p.x, middle(w).y - p.y) })).sort((a, b) => a.d - b.d)[0];
        if ( !near || (near.d > g) ) return;
        return change(c => { const now = new Set(doorsOf(scene, c).map(d => d.id)); if ( now.has(near.w.id) ) now.delete(near.w.id); else now.add(near.w.id); c.doors = [...now]; });
      });
      if ( !panel ) showLines(false);
      if ( this.rendered ) this.render();
    });
    on("[data-usual]", "click", async () => { await change(c => { c.doors = null; }); this.render(); });
    const file = el => Number(el.closest("[data-file]").dataset.file);
    on("[data-f]", "change", async el => { await change(c => {
        const f = c.files[file(el)], key = el.dataset.f;
        f[key] = (key === "rounds") ? Math.max(1, Math.round(Number(el.value)) || 1) : el.value.trim();
        if ( key === "unit" ) f.rounds = f.unit ? (f.rounds || 5) : 0;
      });
      if ( ["unit", "rounds"].includes(el.dataset.f) ) this.render();
    });
    on("[data-unwipe]", "click", async el => { await change(c => { c.files[file(el)].wiped = false; }); this.render(); });
    on("[data-drop]", "click", async el => { await change(c => { c.files.splice(file(el), 1); }); this.render(); });
    on("[data-add]", "click", async () => { await change(c => { c.files = [...(c.files ?? []), { name: "", words: "", how: "specific", text: "", rounds: 0, unit: "" }]; }); await this.render(); content.querySelector("li:last-child [data-f=name]")?.focus(); });
    on("[data-mend]", "click", async () => { await mendConsole(scene, id); this.render(); });
    on("[data-break]", "click", async () => { await breakConsole(scene, id, "shot"); this.render(); });
    on("[data-delete]", "click", async () => { if ( await foundry.applications.api.DialogV2.confirm({ window: { title: this.title }, classes: ["saga", "saga-roll-window"], rejectClose: false, content: `<p>${esc(K("takeOffAsk", { name: this.title }))}</p>` }) ) await deleteConsole(scene, id); });
  }

  async close(options) { settingsApps.delete(this.console); return super.close(options); }
}

export function openConsoleSettings(scene, id) {
  if ( !consoleOf(scene, id) ) return;
  const app = settingsApps.get(id) ?? new ConsoleSettings(scene, id);
  settingsApps.set(id, app);
  return app.render({ force: true });
}

/** Called at init, on every client. */
export function registerStation() {
  game.settings.register(ID, "stationPlace", { scope: "client", config: false, type: Object, default: {} });
  Hooks.on("updateWorldTime", () => { if ( panel ) refreshStation(); });
  for ( const hook of ["createRegion", "updateRegion", "deleteRegion"] ) Hooks.on(hook, region => { if ( panel && zoneData(region) ) refreshStation(); });
  Hooks.on("canvasReady", () => { if ( panel ) { showLines(true); refreshStation(); } });
}
