/**
 * The star chart: where the party is in the galaxy, the jump it plots, and what a world is like when it arrives.
 *
 *     The GM chooses a picture of their own galaxy and marks worlds on it; the system ships neither. A world has a name, a
 *     place on the picture, a region, a picture of its own, and its facts: gravity, atmosphere, climate, and the hazard its
 *     air is, where it is one.
 *
 *     A journey: the GM sets the course; whoever astrogates rolls Use Computer (the skill use "Astrogate") at the DC the age
 *     of the astrogation data gives, with what the plotting conditions add. A jump takes 1d6 days times the hyperdrive's
 *     class. Plotting aggressively, each 5 added to the DC takes a day off (below one day, half of what is left, never under
 *     an hour); doubling the time gives +5 on the check instead. A failed check is made again: passed, the error is caught
 *     and the course is plotted anew; failed, the ship takes a persistent step and 5% of its hit points for each point it
 *     failed by, and arrives in twice the time, or, if that disables it, drops out somewhere on the way.
 *     Where the ship really comes out is the GM's to say: the GM confirms the arrival, at the destination or at another
 *     world. Nothing happens on the way by itself, and the clock is not moved: the jump's card carries the clock's own
 *     offer to the GM (clock.mjs), and the ship's upkeep counts the jump from the same card (upkeep.mjs).
 *
 *     An arrival is kept with the date of the world's clock, and shows everyone the world's card. A scene is tied to a
 *     world in its configuration ("On which world"): it then has that world's gravity unless another is chosen there, and
 *     whoever starts a turn in it is attacked by the hazard of the world's air unless the scene is sealed off from it.
 *     Climate is told on the card and does nothing by itself.
 *
 * Everything is in one world setting, "galaxy": { map: { img, w, h }, worlds: [], at, ship, course, visits: [], journeys: [] }.
 */
import { addTool } from "./toolbar.mjs";
import { dayWord } from "./calendar.mjs";
import { SAGA } from "./config.mjs";

const ID = "saga-edition";
const DAY = 86400;

/** The rules' numbers. */
export const GALAXY = {
  // Astrogation data by its age in days (younger than `under`), and the DC it gives. With none at all, plotting takes an hour.
  ages: [{ id: "day", under: 1, dc: 10 }, { id: "week", under: 5, dc: 15 }, { id: "month", under: 35, dc: 20 }, { id: "year", under: 368, dc: 25 },
    { id: "old", under: Infinity, dc: 30 }, { id: "none", dc: 30, hours: 1 }],
  // The regions, and how old the data usually is that a spaceport hands out for them ("none": it has none).
  regions: { deepCore: "none", core: "week", colonies: "week", innerRim: "week", expansion: "week", midRim: "week", outerRim: "month", unknown: "none", wildSpace: "none" },
  // Plotting aggressively, plotting carefully, a mishap that still arrives, and the way into the region no chart covers.
  cut: { dc: 5, days: 1, least: 1 / 24 }, slow: { bonus: 5, times: 2 }, late: 2, tangle: { region: "unknown", dc: 15, hours: 1, days: "1d10" },
  // What a world is like. Gravity is the scene's own list (SAGA.gravity).
  gravity: ["normal", "low", "high", "zero"],
  atmosphere: ["breathable", "mask", "suit", "hazardSuit", "none"],
  climate: ["arid", "temperate", "tropical", "subarctic", "superheated"],
  // A ship disabled by its course: how bad the hazard it meets is (the tables are in the Tables compendium), and the roll that brings two.
  severities: ["Minor", "Moderate", "Major"], twice: 20, twiceDeep: 3,
  // What a bad course does to the ship it disables: a table of the Tables compendium (its source file, until the compendium is rebuilt with it).
  // A row's fields say what it does: does "modifier" (target, amount), "damage" (amount: a percentage of its hit points), "hyperdrive", "twice".
  mishap: { table: "Hyperspace Mishaps" },
  // Charting a route as it is flown: the check before the jump, the hours it adds to the flight, and the scanning before and after (minutes).
  mapping: { dc: 20, hours: "1d4", scan: 30 }
};

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

export const blank = () => ({ map: { img: "", w: 16, h: 10 }, worlds: [], at: "", ship: "", course: null, visits: [], journeys: [] });

/** Where a world's name can stand about its mark, in the order the GM turns it. */
export const NAME_SIDES = ["right", "below", "left", "above"];
export const turnedName = (w, shared = 0) => NAME_SIDES[(NAME_SIDES.indexOf(w.side || (((w.x > 0.8) !== ((shared % 2) === 1)) ? "left" : "right")) + 1) % NAME_SIDES.length];

/** The box a name takes on one side of its mark (the mark is 18 wide; cx, cy its middle). */
export const nameBox = (m, side) => (side === "left") ? { x: m.cx - 18 - m.w, y: m.cy - (m.h / 2), w: m.w, h: m.h } : (side === "below") ? { x: m.cx - (m.w / 2), y: m.cy + 14, w: m.w, h: m.h }
  : (side === "above") ? { x: m.cx - (m.w / 2), y: m.cy - 14 - m.h, w: m.w, h: m.h } : { x: m.cx + 18, y: m.cy - (m.h / 2), w: m.w, h: m.h };
const boxesMeet = (a, b) => (a.x < b.x + b.w) && (b.x < a.x + a.w) && (a.y < b.y + b.h) && (b.y < a.y + a.h);
/**
 * Where each name stands so that none lies over another or over another world's mark, as far as that can be had.
 * marks: [{ cx, cy, w, h (0 wide: no name shown), fixed (a side the GM turned it to), first (the side it has by itself), rank (lower is placed sooner) }].
 * A name the GM turned keeps its side; the others take the first free side of theirs, right, left, below, above, and the least crowded one where none is free.
 */
export function placeNames(marks) {
  const dots = marks.map(m => ({ x: m.cx - 6, y: m.cy - 6, w: 12, h: 12 })), taken = [], out = marks.map(m => m.fixed || m.first || "right");
  const order = marks.map((m, i) => i).filter(i => marks[i].w > 0).sort((a, b) => (!!marks[b].fixed - !!marks[a].fixed) || ((marks[a].rank ?? 0) - (marks[b].rank ?? 0)) || (a - b));
  for ( const i of order ) {
    const m = marks[i], tries = m.fixed ? [m.fixed] : [...new Set([m.first || "right", "right", "left", "below", "above"])];
    let best = tries[0], least = Infinity;
    for ( const side of tries ) {
      const box = nameBox(m, side), hits = taken.filter(t => boxesMeet(box, t)).length + dots.filter((d, j) => (j !== i) && boxesMeet(box, d)).length;
      if ( hits < least ) { least = hits; best = side; }
      if ( !hits ) break;
    }
    out[i] = best; taken.push(nameBox(m, best));
  }
  return out;
}

/** Which boxes give way until the view is closer: each that lies over one before it in the list, but for those that always stay ({ x, y, w, h, stay }). */
export function givenWay(boxes) {
  const held = [], out = [];
  boxes.forEach((b, i) => { if ( !(b.w > 0) ) return; if ( !b.stay && held.some(h => boxesMeet(b, h)) ) out.push(i); else held.push(b); });
  return out;
}

/** A world as it is kept. */
export function cleanWorld(w = {}, g = GALAXY) {
  const one = (list, v, first) => list.includes(v) ? v : first, unit = n => Math.min(1, Math.max(0, Number(n) || 0));
  return { id: String(w.id ?? ""), name: String(w.name ?? "").trim(), x: unit(w.x), y: unit(w.y), region: (w.region in g.regions) ? w.region : "", img: String(w.img ?? ""),
    gravity: one(g.gravity, w.gravity, "normal"), atmosphere: one(g.atmosphere, w.atmosphere, "breathable"), climate: one(g.climate, w.climate, "temperate"),
    hazard: w.hazard?.uuid ? { uuid: String(w.hazard.uuid), name: String(w.hazard.name ?? "") } : null,
    // The known world it was taken from (worlds.mjs), so a scene on it can offer that world's planet.
    known: String(w.known ?? ""),
    // Where its name stands about its mark on the chart, when the GM turned it ("" lets the chart choose).
    side: NAME_SIDES.includes(w.side) ? w.side : "",
    // The major hyperlanes it lies on, where the GM said so (navdata.mjs; a known world's are read off its square otherwise).
    lanes: (Array.isArray(w.lanes) ? w.lanes : []).map(String).filter(Boolean) };
}

export const worldOf = (data, id) => (data?.worlds ?? []).find(w => w.id === id) ?? null;

/** The chart with a world added or changed. */
export function withWorld(data, world) {
  const w = cleanWorld(world), has = data.worlds.some(x => x.id === w.id);
  return { ...data, worlds: (has ? data.worlds.map(x => (x.id === w.id) ? w : x) : [...data.worlds, w]).sort((a, b) => a.name.localeCompare(b.name)) };
}

/** The chart without a world: nothing points at it any longer. */
export function withoutWorld(data, id) {
  return { ...data, worlds: data.worlds.filter(w => w.id !== id), at: (data.at === id) ? "" : data.at, course: (data.course && [data.course.from, data.course.to].includes(id)) ? null : data.course,
    visits: data.visits.filter(v => v.world !== id), journeys: data.journeys.filter(j => (j.from !== id) && (j.to !== id)) };
}

/** A course from where the party is. Null: nowhere to go, or it is there already. */
export function courseTo(data, to) {
  if ( !worldOf(data, to) || (to === data.at) ) return null;
  return { from: data.at, to, state: "plotted", days: null, late: false, lost: false, started: null };
}

/** The party arrives at a world: it is there, the visit is dated, the journey between the two worlds is remembered, the course is over. */
export function arrive(data, id, now) {
  if ( !worldOf(data, id) ) return data;
  const from = data.course?.from ?? data.at;
  return { ...data, at: id, course: null, visits: [...data.visits, { world: id, time: now }],
    journeys: (from && (from !== id) && worldOf(data, from)) ? [...data.journeys, { from, to: id, time: now }] : data.journeys };
}

/** When the party arrived at a world, earliest first. */
export const visitsOf = (data, id) => (data?.visits ?? []).filter(v => v.world === id).map(v => v.time).sort((a, b) => a - b);

/** The day of the world's clock a time falls on: 1 for the first. */
export const dayOf = seconds => Math.floor(Math.max(0, Number(seconds) || 0) / DAY) + 1;

/** How old the party's own data for a route is, in days: since it last finished a journey between the two worlds. Null: it never has. */
export function ownDataAge(journeys, a, b, now) {
  const times = (journeys ?? []).filter(j => ((j.from === a) && (j.to === b)) || ((j.from === b) && (j.to === a))).map(j => j.time);
  return times.length ? Math.max(0, (now - Math.max(...times)) / DAY) : null;
}

/** Which age of data a number of days is. */
export const ageOf = (days, g = GALAXY) => g.ages.find(a => ("under" in a) && (days < a.under))?.id ?? "old";

/** Whether a course leads into the uncharted region or out of it (not within it). */
export const throughTangle = (from, to, g = GALAXY) => (from?.region === g.tangle.region) !== (to?.region === g.tangle.region);

/**
 * The check a plot asks for: its DC, what is added to the check, how long the plotting takes (seconds), and the days cut.
 * @param {object} a  The astrogation numbers of the vehicle rules: navicomputer, noNavicomputer, noHolonet, rushed
 */
export function plotting({ age = "day", navicomputer = true, nav = null, holonet = true, rushed = false, cut = 0, slow = false, tangle = false, map = false } = {}, a = {}, g = GALAXY) {
  const data = g.ages.find(x => x.id === age) ?? g.ages[0], cuts = slow ? 0 : Math.max(0, Math.floor(Number(cut) || 0));
  // The navicomputer: used; or none, the penalty spared by current data kept in a droid or sent by another ship ("stored"); or none at all.
  const how = nav ?? (navicomputer ? "navicomputer" : "none"), navAdds = (how === "navicomputer") ? (a.navicomputer ?? 0) : (how === "stored") ? (a.stored ?? 0) : (a.noNavicomputer ?? 0);
  return { cuts, dc: data.dc + (cuts * g.cut.dc) + (tangle ? g.tangle.dc : 0),
    mod: navAdds + (holonet ? 0 : (a.noHolonet ?? 0)) + (rushed ? (a.rushed ?? 0) : 0) + (slow ? g.slow.bonus : 0),
    seconds: (rushed ? 6 : ((data.hours ? data.hours * 3600 : 60) + (tangle ? g.tangle.hours * 3600 : 0))) + (map ? g.mapping.scan * 60 : 0) };
}

/**
 * The days a jump takes.
 * @param {number} o.die     What the days' die showed
 * @param {number} o.drive   The hyperdrive's class
 * @param {number} o.more    Days on top (the way into the uncharted region)
 * @param {number} o.cuts    Days cut by plotting aggressively
 * @param {boolean} o.slow   Plotted at twice the time
 * @param {boolean} o.late   A mishap: twice the time it would have taken
 */
export function travelDays({ die, drive = 1, more = 0, cuts = 0, slow = false, late = false }, g = GALAXY) {
  let days = (die * drive) + more;
  if ( slow ) days *= g.slow.times;
  else for ( let i = 0; i < cuts; i++ ) days = ((days - g.cut.days) >= 1) ? days - g.cut.days : Math.max(g.cut.least, days / 2);
  if ( late ) days *= g.late;
  return Math.round(days * 10000) / 10000;
}

/** How far along its way a ship in hyperspace is, 0 to 1. Null: nobody knows (no time for it, or it dropped out). */
export function progress(course, now) {
  if ( !course || (course.state !== "jump") || course.lost || !(course.days > 0) || (course.started === null) ) return null;
  return Math.min(1, Math.max(0, (now - course.started) / (course.days * DAY)));
}

/** Whether a bad course disables the ship: the persistent step takes it to the bottom of the track, or the damage takes its last hit points. */
export const disabledBy = (system, damage, bottom) => ((system.condition + 1) >= bottom) || ((system.hp.value - damage) <= 0);

/** What a bad course does to a ship: a persistent step down the condition track, and the damage. */
export const mishapChanges = (system, damage, bottom) => ({ "system.condition": Math.min(bottom, system.condition + 1), "system.conditionPersistent": true, "system.hp.value": Math.max(0, system.hp.value - (Number(damage) || 0)) });

/** The entry of a table a roll falls on. */
export const entryAt = (rows, n) => (rows ?? []).find(r => (n >= r.range[0]) && (n <= r.range[1])) ?? null;

/**
 * The hazards a ship lost on its way meets: a d20 for how bad, then a d20 on that table; on a 20, two more instead.
 * @param {object} tables   { severity: rows, Minor: rows, ... }, a row being { id, name, range: [from, to] }
 * @param {Function} d20    Gives a roll (it may be awaited)
 * @returns {Promise<{table: string, id: string}[]>}
 */
export async function drawHazards(tables, d20, depth = 0, g = GALAXY) {
  const how = await d20();
  if ( (how >= g.twice) && (depth < g.twiceDeep) ) return [...await drawHazards(tables, d20, depth + 1, g), ...await drawHazards(tables, d20, depth + 1, g)];
  const named = entryAt(tables.severity, how)?.name, table = g.severities.includes(named) ? named : g.severities.at(-1), entry = entryAt(tables[table], await d20());
  return entry ? [{ table, id: entry.id }] : [];
}

/** What a bad course does to the ship it disabled: a d20 on the mishap table; the row that says "twice" brings two more instead. */
export async function drawMishaps(rows, d20, depth = 0, g = GALAXY) {
  const row = entryAt(rows, await d20());
  if ( !row ) return [];
  if ( row.does !== "twice" ) return [{ table: "mishap", id: row.id }];
  return (depth < g.twiceDeep) ? [...await drawMishaps(rows, d20, depth + 1, g), ...await drawMishaps(rows, d20, depth + 1, g)] : [];
}

/** The damage of a row that deals a percentage of a ship's hit points. */
export const mishapHurt = (maxHp, percent) => Math.round((Number(maxHp) || 0) * (Number(percent) || 0) / 100);

/** The hyperdrive a ship is using: the best of those it still has ({ id, cls, gone }). Null: none. */
export const driveInUse = drives => drives.filter(d => (d.cls > 0) && !d.gone).sort((a, b) => a.cls - b.cls)[0] ?? null;

/** The entry a pick stands for. Null: none (the GM dropped it). */
export const hazardOf = (tables, pick) => (tables?.[pick?.table] ?? []).find(r => r.id === pick.id) ?? null;

/** The GM's picks with one changed ("add": one more). A pick of nothing takes the place it is put in. */
export const changedPicks = (picks, at, pick) => (at === "add") ? [...picks, pick] : picks.map((p, i) => (i === Number(at)) ? pick : p);

/**
 * A viewer's view of the chart: k times the size that fits, moved by x and y (pixels from the middle). Zoomed to `to` about a
 * point p (pixels from the middle of the chart), what was under the point stays under it. At the smallest it is the whole chart again.
 */
export function zoomAbout({ k = 1, x = 0, y = 0 } = {}, to, p = { x: 0, y: 0 }, { min = 1, max = 8 } = {}) {
  const k2 = Math.min(max, Math.max(min, Number(to) || min));
  if ( k2 <= min ) return { k: min, x: 0, y: 0 };
  return { k: k2, x: p.x - (((p.x - x) / k) * k2), y: p.y - (((p.y - y) / k) * k2) };
}

/** A view kept on the chart: it cannot be pushed further than a quarter of the room from the middle of the picture's edge. plate: its size when it fits; room: the size of the space it is shown in. */
export function panWithin({ k = 1, x = 0, y = 0 } = {}, plate, room) {
  if ( k <= 1 ) return { k: 1, x: 0, y: 0 };
  const most = (size, space) => Math.max(0, ((size * k) / 2) - (space / 4)), mx = most(plate.w, room.w), my = most(plate.h, room.h);
  return { k, x: Math.min(mx, Math.max(-mx, x)), y: Math.min(my, Math.max(-my, y)) };
}

/** What the navicomputer fitted to a ship gives on the check to astrogate: the best of its working systems' bonuses to that use (0: none fitted). */
export function navFitted(systems = []) {
  return Math.max(0, ...systems.filter(s => !s.out).flatMap(s => (s.modifiers ?? []).filter(m => (m.target === "skill.useComputer") && (m.skillUse === "use-computer-astrogate")).map(m => Number(m.value) || 0)));
}

/** The gravity a scene has: its own where one was chosen there, else that of the world it is on. */
export function sceneGravity(flags, world) {
  return (world && !flags?.gravityOwn) ? world.gravity : (flags?.gravity || "normal");
}

/* -------------------------------------------- */
/*  The chart as it is kept                     */
/* -------------------------------------------- */

const G = (key, data) => data ? game.i18n.format(`SAGA.Galaxy.${key}`, data) : game.i18n.localize(`SAGA.Galaxy.${key}`);
const V = (key, data) => data ? game.i18n.format(`SAGA.Vehicle.${key}`, data) : game.i18n.localize(`SAGA.Vehicle.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const Msg = () => foundry.documents.ChatMessage.implementation;
const isGM = () => !!game.users.activeGM?.isSelf;

export const stateNow = () => { const kept = foundry.utils.deepClone(game.settings.get(ID, "galaxy") ?? {}); return { ...blank(), ...kept, map: { ...blank().map, ...(kept.map ?? {}) } }; };
/** Kept by the GM alone: players only read the chart. */
export const save = data => game.user.isGM ? game.settings.set(ID, "galaxy", data) : null;
export const shipOf = data => { const ship = data.ship ? fromUuidSync(data.ship) : null; return (ship?.type === "vehicle") ? ship : null; };
/** A length of a journey in words. */
export const daysText = days => (days >= 1) ? G((days === 1) ? "dayOne" : "days", { n: Math.round(days * 10) / 10 }) : G((Math.round(days * 24) === 1) ? "hourOne" : "hours", { n: Math.max(1, Math.round(days * 24)) });
/** A world's three facts in words. */
export const factsOf = world => ({ gravity: G(`gravity.${world.gravity}`), atmosphere: G(`atmosphere.${world.atmosphere}`), climate: G(`climate.${world.climate}`) });

/** Those aboard a ship whom this user plays: the ones who may plot its jump. The operator of its systems comes first. */
export function astrogators(ship) {
  const seated = (ship?.system?.stations ?? []).map(st => ({ role: st.role, actor: st.actor ? fromUuidSync(st.actor) : null })).filter(s => s.actor && (s.actor.type !== "vehicle") && s.actor.isOwner);
  return [...new Set(seated.sort((a, b) => Number(b.role === "systemOperator") - Number(a.role === "systemOperator")).map(s => s.actor))];
}

/** Scenes on a world take its gravity, where none of their own was chosen. */
export async function syncScenes(data = stateNow()) {
  if ( !game.user.isGM ) return;
  for ( const scene of game.scenes ) {
    const f = scene.flags?.[ID] ?? {}, world = worldOf(data, f.world);
    if ( world && ((f.gravity || "normal") !== sceneGravity(f, world)) ) await scene.update({ [`flags.${ID}.gravity`]: world.gravity });
  }
}

/* -------------------------------------------- */
/*  The jump                                    */
/* -------------------------------------------- */

const chip = (name, label, { on = false, radio = false, value = "", small = "" } = {}) =>
  `<label class="saga-chip"><input type="${radio ? "radio" : "checkbox"}" name="${name}"${value ? ` value="${esc(value)}"` : ""}${on ? " checked" : ""}><span>${esc(label)}${small ? ` <small>${esc(small)}</small>` : ""}</span></label>`;
const signed = n => `${(n >= 0) ? "+" : "−"}${Math.abs(n)}`;

/** Whoever astrogates plots the jump of the course that is set on the chart. */
export async function plotJump() {
  const data = stateNow(), course = data.course, ship = shipOf(data);
  if ( !course || (course.state !== "plotted") ) return;
  if ( !ship ) return ui.notifications.warn(G("warn.noShip"));
  const { crewNumbers, vehicleView } = await import("./vehicle.mjs");
  const view = vehicleView(ship), who = astrogators(ship);
  if ( !view.hyperdrive ) return ui.notifications.warn(V("refuse.noHyperdrive"));
  if ( !who.length && !game.user.isGM ) return ui.notifications.warn(G("warn.notAboard", { name: ship.name }));
  // (A droid in its socket jumps by the pilot's leave.)
  if ( who[0] && !(await (await import("./craftrules.mjs")).socketLeave(ship, who[0], "", "astrogate")) ) return;
  return astrogate(ship, crewNumbers(ship, who[0] ?? null), view);
}

/** The key on a card that hands a plot to the owner of the character picked for it. */
function plotAsked(message, html) {
  const g = message.flags?.[ID]?.galaxy;
  if ( g?.kind !== "plotAsk" ) return;
  html.querySelector("[data-saga-plot-ask]")?.addEventListener("click", async () => {
    const ship = await fromUuid(g.ship), actor = await fromUuid(g.preset?.who ?? "");
    if ( !ship || !actor?.isOwner ) return ui.notifications.warn(G("plot.notYours", { name: actor?.name ?? "" }));
    const { crewNumbers, vehicleView } = await import("./vehicle.mjs");
    return astrogate(ship, crewNumbers(ship, actor), vehicleView(ship), { skill: g.skill ?? "useComputer", preset: g.preset });
  });
}

/**
 * Plot a jump through hyperspace: the choices, the Use Computer check, and what comes of it. The one way a jump is plotted,
 * from the chart and from the ship's own sheet (vehicle.mjs).
 * @param {object} crew           Whoever pressed, as crewNumbers gives them: they plot unless somebody else is picked
 * @param {object} view           The ship as vehicleView gives it
 * @param {string} [o.skill]      The skill it is made with
 * @param {object} [o.preset]     Everything already chosen by somebody else, for the owner of the character who was picked to plot
 */
export async function astrogate(ship, crew, view, { skill = "useComputer", preset = null } = {}) {
  const { crewCheck, crewNumbers, mishapDamage } = await import("./vehicle.mjs"), { craftRoll, craftWhen } = await import("./fleet.mjs");
  const data = stateNow(), a = SAGA.vehicleRules.astrogation, now = game.time.worldTime;
  // Who could plot the course: everyone aboard with the skill to try, droids like anybody. Aboard: at one of the ship's stations, or the
  // follower of somebody who is; anybody else is added in the window. Whoever pressed comes first.
  const seated = [...new Set((ship.system.stations ?? []).map(st => ({ role: st.role, actor: st.actor ? fromUuidSync(st.actor) : null })).filter(s => s.actor && (s.actor.type !== "vehicle") && s.actor.system?.skills)
    .sort((x, y) => Number(y.role === "systemOperator") - Number(x.role === "systemOperator")).map(s => s.actor))];
  const led = game.actors.filter(x => x.system?.follower?.leader && !x.system.follower.released && x.system.skills && seated.some(s => s.uuid === x.system.follower.leader));
  const first = preset?.who ? fromUuidSync(preset.who) : crew?.actor, who = [...new Set([...(first?.system?.skills ? [first] : []), ...seated.filter(x => x.isOwner), ...seated, ...led])];
  // A jump is plotted to somewhere. The course set on the chart says where from and where to, for the party's ship; without one the destination is
  // asked for (and where the ship is, if the chart does not know). A chart with no worlds yet: only the GM goes on, by hand.
  const course = ((data.ship === ship.uuid) && (data.course?.state === "plotted")) ? data.course : null;
  let from = worldOf(data, preset?.from ?? course?.from), to = worldOf(data, preset?.to ?? course?.to);
  if ( !course && !preset ) {
    if ( !data.worlds.length ) { ui.notifications.warn(G("plot.noWorlds")); if ( !game.user.isGM ) return; }
    else {
      const { pickFrom } = await import("./picker.mjs"), list = skip => data.worlds.filter(w => w.id !== skip).map(w => ({ id: w.id, name: w.name, img: w.img || "icons/svg/sun.svg", words: w.region ? G(`region.${w.region}`) : "" }));
      from = worldOf(data, data.at) ?? worldOf(data, (await pickFrom(list(""), { title: G("plot.whereNow", { name: ship.name }) }))?.id);
      if ( !from ) return;
      to = worldOf(data, (await pickFrom(list(from.id), { title: G("plot.whereTo", { name: from.name }) }))?.id);
      if ( !to ) return;
    }
  }
  const paired = !!(from && to);
  // The data it is plotted from: the freshest of the ship's own and the datacards aboard (navdata.mjs); with none, the hardest step.
  const { dataFor, dataText, storedFor } = await import("./navdata.mjs"), found = paired ? dataFor(ship, from.id, to.id, (data.ship === ship.uuid) ? data.journeys : []) : null, has = paired ? (found?.band ?? "none") : "day";
  const tangle = paired ? throughTangle(from, to) : null;
  const known = (from && to) ? [dataText(found)] : [];
  // The navicomputer: what is fitted says what it gives (5, or 10 for an advanced one), and whether the ship's own numbers add it to the check already.
  const fitted = navFitted((ship.itemTypes?.vehicleSystem ?? []).map(i => ({ out: !!i.flags?.[ID]?.out, modifiers: i.system.modifiers ?? [] }))), gives = fitted || a.navicomputer;
  const auto = craftRoll(ship, [`skill.${skill}`, "skill.all"], { when: [...craftWhen(ship, { role: "systemOperator" }), "use:use-computer-astrogate"], tags: ["Astrogate"] }).bonus;
  const twice = Math.max(0, Math.min(auto, fitted)), numbers = { ...a, navicomputer: gives - twice, noNavicomputer: a.noNavicomputer - twice, stored: -twice };
  // Without one, the penalty is spared by current data kept in a droid aboard, or sent over by another ship.
  const stored = paired && storedFor(who.filter(x => x.system?.hasDroidSystems), from.id, to.id), nav0 = preset?.nav ?? (fitted ? "navicomputer" : stored ? "stored" : "navicomputer");
  // Charting a way where nobody has data: a check of its own before the jump, and the route is the ship's to hand on.
  const charting = paired && ((has === "none") || [from.region, to.region].includes(GALAXY.tangle.region));
  // HoloNet access is the GM's to say: the campaign's setting, changed for one jump by the GM alone.
  const open = (preset && ("holonet" in preset)) ? !!preset.holonet : !!game.settings.get(ID, "holonetOpen");
  const read = form => { const o = new foundry.applications.ux.FormDataExtended(form).object; return { ...o, holonet: game.user.isGM ? !!o.holonet : open, cut: Number(o.cut) || 0, tangle: (tangle !== false) && !!o.tangle, map: charting && !!o.map }; };
  const total = x => x.system.skills[skill]?.total ?? 0, whoChip = (x, on) => `<label class="saga-chip" data-trained="${x.system.skills[skill]?.trained ? 1 : 0}"><input type="radio" name="who" value="${esc(x.uuid)}"${on ? " checked" : ""}><span>${esc(x.name)} <small>${esc(game.i18n.localize(`SAGA.Skill.${skill}`))} ${signed(total(x))}</small></span></label>`;
  const set0 = (key, usual) => (preset && (key in preset)) ? !!preset[key] : usual;
  const picked = await foundry.applications.api.DialogV2.prompt({ window: { title: to ? G("plot.title", { name: to.name }) : V("act.astrogate"), icon: "fa-solid fa-route" }, classes: ["saga", "saga-attack", "saga-roll-window", "saga-galaxy-plot"], position: { width: 560 }, rejectClose: false,
    content: `<div class="saga-attack-body">
      <h4>${esc(G("plot.who"))}</h4><div class="chips set" data-who>${who.map((x, i) => whoChip(x, !i)).join("")}<button type="button" class="saga-chip act" data-else><span>${esc(G("plot.someoneElse"))}</span></button></div><p class="hint warn" data-untrained hidden></p>
      <h4>${esc(G("plot.data"))}</h4><div class="chips set">${GALAXY.ages.map(x => chip("age", G(`age.${x.id}`), { radio: true, value: x.id, on: x.id === (preset?.age ?? has), small: `DC ${x.dc}` })).join("")}</div>
      ${known.length ? `<div class="saga-known">${known.map(k => `<span>${esc(k)}</span>`).join("")}</div>` : ""}
      <h4>${esc(G("plot.conditions"))}</h4><div class="chips set">${chip("nav", G(fitted ? "plot.navFitted" : "plot.navicomputer"), { radio: true, value: "navicomputer", on: nav0 === "navicomputer", small: signed(gives) })}${chip("nav", G("plot.navStored"), { radio: true, value: "stored", on: nav0 === "stored", small: "+0" })}${chip("nav", G("plot.navNone"), { radio: true, value: "none", on: nav0 === "none", small: signed(a.noNavicomputer) })}</div>
      <div class="chips">${chip("holonet", G("plot.holonet"), { on: open, small: `0 / ${signed(a.noHolonet)}` }).replace("<label class=\"saga-chip\">", game.user.isGM ? "<label class=\"saga-chip\">" : `<label class="saga-chip off" data-tooltip="${esc(G("plot.holonetGM"))}">`).replace("<input ", game.user.isGM ? "<input " : "<input disabled ")}${chip("rushed", G("plot.rushed"), { on: set0("rushed", false), small: signed(a.rushed) })}${(tangle !== false) ? chip("tangle", G("plot.tangle"), { on: set0("tangle", !!tangle), small: `DC +${GALAXY.tangle.dc}` }) : ""}${charting ? chip("map", G("plot.map"), { on: set0("map", false), small: `DC ${GALAXY.mapping.dc}` }) : ""}</div>
      <h4>${esc(G("plot.pace"))}</h4><div class="chips"><span class="saga-chip step"><span>${esc(G("plot.cut"))} <small>DC +${GALAXY.cut.dc}</small></span><button type="button" data-step="-1" aria-label="${esc(G("plot.less"))}">−</button><input type="number" name="cut" min="0" max="9" step="1" value="${Number(preset?.cut) || 0}" aria-label="${esc(G("plot.cut"))}"><button type="button" data-step="1" aria-label="${esc(G("plot.more"))}">+</button></span>${chip("slow", G("plot.slow"), { on: set0("slow", false), small: signed(GALAXY.slow.bonus) })}</div>
      <div class="readout plot"><div><b data-dc></b><span>${esc(G("plot.dc"))}</span></div><div><b data-mod></b><span>${esc(G("plot.mod"))}</span></div><div class="wide"><b data-days></b><span>${esc(G("plot.time"))}</span></div><div><b data-takes></b><span>${esc(G("plot.takes"))}</span></div></div></div>`,
    render: (event, dialog) => {
      const form = dialog.element.querySelector("form"), cut = form.elements.cut;
      const show = () => {
        const o = read(form), p = plotting(o, numbers), set = (key, text) => { form.querySelector(`[data-${key}]`).textContent = text; };
        cut.closest(".saga-chip").classList.toggle("on", p.cuts > 0);
        cut.closest(".saga-chip").classList.toggle("off", !!o.slow);
        // Trained only, unless a navicomputer is used: who cannot is shown, not hidden.
        let cannot = "";
        for ( const l of form.querySelectorAll("[data-who] label") ) { const off = (l.dataset.trained !== "1") && (o.nav !== "navicomputer"); l.classList.toggle("off", off); if ( off && l.querySelector("input").checked ) cannot = G("plot.untrained", { name: l.querySelector("span").firstChild.textContent.trim() }); }
        const note = form.querySelector("[data-untrained]"); note.hidden = !cannot; note.textContent = cannot;
        set("dc", p.dc); set("mod", signed(p.mod + twice));
        set("days", [G("plot.formula", { die: a.days, drive: view.hyperdrive }), o.tangle ? G("plot.plus", { die: GALAXY.tangle.days }) : "", o.map ? G("plot.mapHours", { die: GALAXY.mapping.hours }) : "", o.slow ? G("plot.doubled") : "", p.cuts ? G("plot.less" + ((p.cuts === 1) ? "One" : "Days"), { n: p.cuts }) : ""].filter(Boolean).join(", "));
        const hours = Math.floor(p.seconds / 3600), minutes = Math.round((p.seconds % 3600) / 60);
        set("takes", (p.seconds < 60) ? G("plot.round") : [hours ? G((hours === 1) ? "hourOne" : "hours", { n: hours }) : "", (minutes === 1) ? G("plot.minute") : minutes ? G("plot.minutes", { n: minutes }) : ""].filter(Boolean).join(", "));
      };
      form.addEventListener("change", show);
      form.addEventListener("click", async ev => {
        const b = ev.target.closest("[data-step]");
        if ( b ) { cut.value = Math.min(9, Math.max(0, (Number(cut.value) || 0) + Number(b.dataset.step))); return show(); }
        if ( !ev.target.closest("[data-else]") ) return;
        // Somebody else aboard: one of the party, a follower of theirs, or for the GM anybody.
        const { pickFrom } = await import("./picker.mjs"), have = new Set([...form.querySelectorAll('input[name="who"]')].map(i => i.value));
        const pool = game.actors.filter(x => x.system?.skills && !have.has(x.uuid) && ["character", "npc"].includes(x.type) && (game.user.isGM || x.hasPlayerOwner || (x.system.follower?.leader && fromUuidSync(x.system.follower.leader)?.hasPlayerOwner)));
        const got = await pickFrom(pool.map(x => ({ id: x.uuid, name: x.name, img: x.img, words: `${game.i18n.localize(`SAGA.Skill.${skill}`)} ${signed(total(x))}` })), { title: G("plot.someoneElse") });
        const actor = got ? fromUuidSync(got.id) : null;
        if ( !actor ) return;
        for ( const i of form.querySelectorAll('input[name="who"]') ) i.checked = false;
        ev.target.closest("[data-else]").insertAdjacentHTML("beforebegin", whoChip(actor, true));
        show();
      });
      show();
    },
    ok: { label: G("plot.button"), icon: "fa-solid fa-route", callback: (event, button) => read(button.form) } });
  if ( !picked ) return;
  // Another step than the data aboard gives: a player is refused, the GM is told and may go on.
  if ( from && to && (picked.age !== has) ) { ui.notifications.warn(G("plot.notYourData", { has: G(`age.${has}`) })); if ( !game.user.isGM ) return; }
  const p = plotting(picked, numbers), plotter = picked.who ? fromUuidSync(picked.who) : null;
  if ( plotter ) {
    if ( !plotter.system.skills[skill]?.trained && (picked.nav !== "navicomputer") ) { ui.notifications.warn(G("plot.untrained", { name: plotter.name })); if ( !game.user.isGM ) return; }
    // The check is that character's own: somebody else's is handed to whoever plays them (or the GM), with everything as it was chosen here.
    if ( !plotter.isOwner ) {
      const owners = game.users.filter(u => u.active && !u.isGM && plotter.testUserPermission(u, "OWNER")), gms = game.users.filter(u => u.isGM);
      await Msg().create({ speaker: Msg().getSpeaker({ actor: ship }), whisper: [...owners, ...gms].map(u => u.id), flags: { [ID]: { galaxy: { kind: "plotAsk", ship: ship.uuid, skill, preset: { ...picked, who: plotter.uuid, from: from?.id ?? "", to: to?.id ?? "" } } } },
        content: `<div class="saga-effect-card"><p>${esc(G("plot.asked", { name: plotter.name, ship: ship.name, to: to?.name ?? "" }))}</p><button type="button" data-saga-plot-ask><i class="fa-solid fa-route" inert></i> ${esc(G("plot.asAsked", { name: plotter.name }))}</button></div>` });
      return ui.notifications.info(G("plot.handed", { name: plotter.name }));
    }
    crew = crewNumbers(ship, plotter);
  }
  const check = { skill, extra: p.mod, dc: p.dc, role: "systemOperator", use: "use-computer-astrogate", tags: ["Astrogate"], computer: true, ask: true };
  const speaker = Msg().getSpeaker({ actor: ship }), say = (text, galaxy = null) => Msg().create({ speaker, content: `<p>${esc(text)}</p>`, ...(galaxy ? { flags: { [ID]: { galaxy } } } : {}) });
  // The time the plotting takes goes where a skill use's time goes: to the character's bank, or told to the GM with the clock's own offer.
  const spend = async () => { if ( crew?.actor && (p.seconds >= 60) ) await (await import("./clock.mjs")).spendTime(crew.actor, { name: V("act.astrogate"), takes: String(Math.round(p.seconds / 60)), takesUnit: "minute" }); };
  // Charting the route: its own check first; passed, the sensors record the way and the flight is hours longer.
  let mapped = false;
  if ( picked.map ) { const m = await crewCheck(ship, crew, { skill, dc: GALAXY.mapping.dc, role: "systemOperator", title: G("plot.mapCheck"), computer: true, ask: true }); if ( !m ) return; mapped = !!m.pass; }
  /** The card of a jump: the days it takes, as the clock and the upkeep read them (the first roll's total). */
  const jump = async late => {
    const die = await new foundry.dice.Roll(a.days).evaluate(), more = picked.tangle ? await new foundry.dice.Roll(GALAXY.tangle.days).evaluate() : null, hours = mapped ? await new foundry.dice.Roll(GALAXY.mapping.hours).evaluate() : null;
    const days = travelDays({ die: die.total, drive: view.hyperdrive, more: (more?.total ?? 0) + ((hours?.total ?? 0) / 24), cuts: p.cuts, slow: !!picked.slow, late });
    const sum = await new foundry.dice.Roll(String(days)).evaluate();
    const made = [G("card.rolled", { die: a.days, n: die.total, drive: view.hyperdrive }), more ? G("card.tangle", { die: GALAXY.tangle.days, n: more.total }) : "", hours ? G("card.mapped", { n: hours.total }) : "", picked.slow ? G("card.slow") : "",
      p.cuts ? G("card.cut", { n: p.cuts }) : "", late ? G("card.late") : ""].filter(Boolean);
    return Msg().create({ speaker, rolls: [sum, die, ...(more ? [more] : []), ...(hours ? [hours] : [])], flags: { [ID]: { jumped: ship.uuid, galaxy: { kind: "jump", days, late, mapped, from: from?.id ?? "", to: to?.id ?? "" } } },
      content: `<div class="saga-galaxy-card jump">${to ? `<p class="way"><span>${esc(from?.name ?? G("deepSpace"))}</span><i class="fa-solid fa-angles-right" inert></i><span>${esc(to.name)}</span></p>` : ""}
        <p class="figure"><strong>${esc(daysText(days))}</strong><span>${esc(G("card.inHyperspace", { name: ship.name }))}</span></p><p class="made">${esc(made.join(" · "))}</p></div>` });
  };
  const one = await crewCheck(ship, crew, { ...check, title: V("act.astrogate") });
  if ( !one ) return;
  await spend();
  // The plot is settled: the ship jumps at once (module/jump.mjs), on a course that is right or wrong. Where it comes out is the GM's to say.
  const away = async () => (await import("./jump.mjs")).plotted(ship);
  if ( one.pass ) { away(); return jump(false); }
  // An error: the same check again may catch it before the jump. Caught, the ship has not left.
  const second = await crewCheck(ship, crew, { ...check, title: V("astro.recheck") }) ?? one;
  if ( second.pass ) return say(V("astro.caught", { name: ship.name }));
  away();
  const damage = mishapDamage(ship.system.hp.max, p.dc, second.total), lost = disabledBy(ship.system, damage, SAGA.conditionTrack.length - 1);
  // Whoever may change the ship does it here; otherwise the GM's client does it from the card.
  const applied = ship.isOwner;
  if ( applied ) await ship.update(mishapChanges(ship.system, damage, SAGA.conditionTrack.length - 1));
  await say(V(lost ? "astro.lost" : "astro.mishap", { name: ship.name, damage }), { kind: "mishap", ship: ship.uuid, damage, lost, applied });
  if ( !lost ) return jump(true);
}

/* -------------------------------------------- */
/*  A ship lost on the way: the GM's cards      */
/* -------------------------------------------- */

const HAZARDS = "Space Travel Hazards";
const rowsOf = results => results.map(r => ({ id: r.id ?? r._id, name: r.name, text: r.description, range: [...r.range], ...(r.flags?.[ID]?.mishap ?? {}) }));
/**
 * The tables of the Tables compendium a lost ship's cards draw on, as plain lists: { mishap, severity, Minor, Moderate, Major }.
 * (Each row of the mishap table says what it does in its own flags, flags.saga-edition.mishap: does, target, amount.)
 */
async function hazardTables() {
  const pack = game.packs.get(`${ID}.tables`), docs = pack ? await pack.getDocuments() : [];
  const rows = name => { const t = docs.find(d => d.name === name); return t ? rowsOf(t.results.contents) : null; };
  return { mishap: rows(GALAXY.mishap.table) ?? [], severity: rows(HAZARDS) ?? [], ...Object.fromEntries(GALAXY.severities.map(s => [s, rows(`${HAZARDS} (${s})`) ?? []])) };
}

/** The card's inside: each row with its keys, and the keys of the card. `of`: "mishap" (what the bad course did) or "space" (what is out there). */
function hazardHTML({ of, ship, picks, applied = [] }, tables) {
  const rows = picks.map((p, i) => { const e = hazardOf(tables, p);
    return `<div class="hazard"><p class="made">${esc(e ? G(`severity.${p.table}`) : G("hazard.none"))}</p>${e ? `<div class="text">${e.text}</div>` : ""}
      <button type="button" data-saga-galaxy-hazard="${i}">${esc(G("hazard.change"))}</button>${(e?.does && (e.does !== "twice")) ? (applied.includes(i) ? `<span class="done">${esc(G("hazard.applied"))}</span>` : `<button type="button" data-saga-galaxy-apply="${i}">${esc(G("hazard.apply"))}</button>`) : ""}</div>`; }).join("");
  return `<div class="saga-galaxy-card lost"><p>${esc(G(`hazard.intro.${of}${ship ? "" : "Any"}`, { name: ship }))}</p>${rows}<button type="button" data-saga-galaxy-hazard="add">${esc(G("hazard.add"))}</button>
    <button type="button" data-saga-galaxy-tell${picks.some(p => hazardOf(tables, p)) ? "" : " disabled"}>${esc(G("hazard.tell"))}</button>${(of === "mishap") ? `<button type="button" data-saga-galaxy-space>${esc(G("hazard.space"))}</button>` : ""}</div>`;
}

/**
 * A card for the GMs alone, to keep, change or drop what a table gave: "mishap", what a bad course did to the ship it disabled
 * (the hyperspace mishaps); "space", what a ship meets out there (the space travel hazards: how bad, then the hazard).
 */
export async function hazardCard(of, ship = null) {
  const tables = await hazardTables(), d20 = async () => (await new foundry.dice.Roll("1d20").evaluate()).total;
  const picks = (of === "mishap") ? await drawMishaps(tables.mishap, d20) : await drawHazards(tables, d20);
  const galaxy = { kind: "hazard", of, ship: ship?.name ?? "", shipUuid: ship?.uuid ?? "", picks, applied: [] };
  return Msg().create({ speaker: { alias: G(`hazard.title.${of}`) }, whisper: game.users.filter(u => u.isGM).map(u => u.id), content: hazardHTML(galaxy, tables), flags: { [ID]: { galaxy } } });
}

/** What a row of the mishap table does to the ship, when the GM says so: by the row's own fields (`does`, `target`, `amount`). */
async function applyMishap(ship, row) {
  if ( row.does === "modifier" ) {
    // It lasts until the ship has no persistent condition left: taken off then by itself (registerGalaxy), or by hand.
    // (What it does to a skill is for every such check aboard, from a character's own sheet too: `aboard`.)
    const { craftEffect, putOn } = await import("./fleet.mjs");
    return putOn(ship, await craftEffect({ name: row.name, text: row.text, modifiers: [{ target: row.target, value: row.amount }], lasts: "manual", from: ship, more: { untilMended: true, aboard: true } }));
  }
  if ( row.does === "damage" ) return (await import("./damage.mjs")).applyDamageTo(ship, mishapHurt(ship.system.hp.max, row.amount), { ignoreDR: true, ignoreShield: true, noThreshold: true });
  if ( row.does === "hyperdrive" ) {
    const drive = driveInUse(ship.itemTypes.vehicleSystem.map(i => ({ id: i.id, cls: i.system.hyperdriveClass, gone: i.flags?.[ID]?.out?.until === "destroyed" })));
    if ( !drive ) return ui.notifications.warn(V("refuse.noHyperdrive"));
    return ship.items.get(drive.id).setFlag(ID, "out", { until: "destroyed" });
  }
}

/** The GM's keys on such a card. */
async function hazardKeys(message, html) {
  const g = message.flags?.[ID]?.galaxy;
  if ( (g?.kind !== "hazard") || !game.user.isGM ) return;
  const of = g.of ?? "space";
  const set = async (picks, applied = g.applied ?? []) => { const tables = await hazardTables(); return message.update({ content: hazardHTML({ ...g, of, picks, applied }, tables), [`flags.${ID}.galaxy.picks`]: picks, [`flags.${ID}.galaxy.applied`]: applied }); };
  for ( const b of html.querySelectorAll("[data-saga-galaxy-hazard]") ) b.addEventListener("click", async () => {
    const tables = await hazardTables(), { pickFrom } = await import("./picker.mjs"), at = b.dataset.sagaGalaxyHazard;
    const from = (of === "mishap") ? ["mishap"] : GALAXY.severities;
    const list = [{ id: "|", name: G("hazard.none"), img: "icons/svg/cancel.svg", words: "" }, ...from.flatMap(s => tables[s].filter(e => e.does !== "twice").map(e => ({ id: `${s}|${e.id}`, name: e.name, img: "icons/svg/hazard.svg", words: G(`severity.${s}`) })))];
    const got = await pickFrom(list, { title: G(`hazard.title.${of}`) });
    if ( !got ) return;
    const [table, id] = got.id.split("|");
    // (A row that is changed has not been applied.)
    return set(changedPicks(g.picks, at, { table, id }), (g.applied ?? []).filter(i => i !== Number(at)));
  });
  for ( const b of html.querySelectorAll("[data-saga-galaxy-apply]") ) b.addEventListener("click", async () => {
    const tables = await hazardTables(), i = Number(b.dataset.sagaGalaxyApply), row = hazardOf(tables, g.picks[i]), ship = g.shipUuid ? await fromUuid(g.shipUuid) : null;
    if ( !row || (ship?.type !== "vehicle") ) return;
    b.disabled = true;
    await applyMishap(ship, row);
    return set(g.picks, [...new Set([...(g.applied ?? []), i])]);
  });
  html.querySelector("[data-saga-galaxy-tell]")?.addEventListener("click", async () => {
    const tables = await hazardTables(), told = g.picks.map(p => hazardOf(tables, p)).filter(Boolean);
    if ( told.length ) await Msg().create({ speaker: { alias: g.ship || G(`hazard.title.${of}`) }, content: `<div class="saga-galaxy-card">${told.map(e => `<div class="text">${e.text}</div>`).join("")}</div>` });
  });
  html.querySelector("[data-saga-galaxy-space]")?.addEventListener("click", async () => hazardCard("space", g.shipUuid ? await fromUuid(g.shipUuid) : null));
}

/** The GM says where the ship comes out: the party is there, the visit is dated, and everyone sees the world's card. */
export async function confirmArrival(id) {
  const data = stateNow(), world = worldOf(data, id);
  if ( !game.user.isGM || !world ) return;
  const now = game.time.worldTime, facts = factsOf(world);
  await save(arrive(data, id, now));
  // The ship has its own data for the journey it just made, dated now.
  { const ship = shipOf(data), from = data.course?.from ?? data.at, nav = await import("./navdata.mjs"); if ( ship && from ) { await nav.journeyDone(ship, from, id);
    // A route charted on the way is a datacard of the ship's own making, to hand on.
    if ( data.course?.mapped && (id === data.course.to) ) await ship.createEmbeddedDocuments("Item", [nav.cardItem({ from: worldOf(data, from), to: world, age: "day", source: "mapped" })]); } }
  return Msg().create({ speaker: { alias: G("arrival.title") }, flags: { [ID]: { galaxy: { kind: "arrival", world, day: dayOf(now) } } },
    content: `<div class="saga-galaxy-card arrival">${world.img ? `<img src="${esc(world.img)}" alt="">` : ""}<p class="name">${esc(world.name)}</p>
      <p class="made">${esc([world.region ? G(`region.${world.region}`) : "", G("day", { n: dayWord(dayOf(now), true) })].filter(Boolean).join(" · "))}</p>
      <div class="facts">${["gravity", "atmosphere", "climate"].map(k => `<div><b>${esc(facts[k])}</b><span>${esc(G(`fact.${k}`))}</span></div>`).join("")}</div></div>` });
}

/* -------------------------------------------- */
/*  Called at init                              */
/* -------------------------------------------- */

export function registerGalaxy() {
  SAGA.galaxy = GALAXY;
  import("./navdata.mjs").then(m => m.registerNav());
  import("./ship-licences.mjs").then(m => m.registerPapers());
  const win = () => import("./galaxy-window.mjs");
  game.settings.register(ID, "holonetOpen", { name: "SAGA.Galaxy.holonetOpen", hint: "SAGA.Galaxy.holonetOpenHint", scope: "world", config: true, type: Boolean, default: true });
  game.settings.register(ID, "galaxy", { scope: "world", config: false, type: Object, default: blank(), onChange: () => win().then(m => m.redraw()) });
  addTool("sagaGalaxy", { group: "space", title: "SAGA.Galaxy.title", icon: "saga-art saga-art-galaxy", open: () => win().then(m => m.openGalaxy()) });
  addTool("sagaSpaceHazard", { group: "space", title: "SAGA.Galaxy.hazard.title.space", icon: "saga-art saga-art-space-hazard", gm: true, open: () => hazardCard("space") });
  // What a mishap put on a ship "until all persistent conditions are removed" goes when the ship has none left.
  Hooks.on("updateActor", async (actor, changed) => {
    if ( !isGM() || (changed.system?.conditionPersistent !== false) ) return;
    const over = actor.effects.filter(e => e.flags?.[ID]?.untilMended).map(e => e.id);
    if ( over.length ) await actor.deleteEmbeddedDocuments("ActiveEffect", over);
  });
  win().then(m => m.registerGalaxyMenu());

  Hooks.on("createChatMessage", async message => {
    const f = message.flags?.[ID] ?? {}, g = f.galaxy;
    // An arrival: everybody sees the world's card.
    if ( g?.kind === "arrival" ) win().then(m => m.showArrival(g.world, g.day));
    if ( !isGM() ) return;
    // A bad course: the ship pays for it.
    if ( g?.kind === "mishap" ) {
      const ship = fromUuidSync(g.ship);
      if ( ship?.type !== "vehicle" ) return;
      if ( !g.applied ) await ship.update(mishapChanges(ship.system, g.damage, SAGA.conditionTrack.length - 1));
      // Disabled, it drops out somewhere on the way: what it meets there is rolled for the GM alone.
      if ( g.lost ) await hazardCard("mishap", ship);
    }
    const data = stateNow(), course = data.course;
    if ( !course || (course.state !== "plotted") ) return;
    const under = { ...course, state: "jump", started: game.time.worldTime };
    if ( (g?.kind === "mishap") && g.lost && (g.ship === data.ship) ) return save({ ...data, course: { ...under, lost: true } });
    // The party's ship jumps, from the chart or from its own sheet: the course is under way.
    if ( f.jumped && (f.jumped === data.ship) && message.rolls?.[0] ) return save({ ...data, course: { ...under, days: message.rolls[0].total, late: !!g?.late, mapped: !!g?.mapped } });
  });

  Hooks.on("renderChatMessageHTML", (message, html) => { hazardKeys(message, html); plotAsked(message, html); });

  // A scene's world, where the scene is set up: beside its gravity.
  Hooks.on("renderSceneConfig", (app, html) => setTimeout(() => {
    const root = (html instanceof HTMLElement) ? html : html?.[0], scene = app.document;
    if ( !root || root.querySelector(".saga-scene-world") ) return;
    const data = stateNow(), f = scene.flags?.[ID] ?? {};
    let world = worldOf(data, f.world);
    const box = document.createElement("div");
    box.className = "saga-scene-world";
    box.innerHTML = `<div class="form-group"><label>${esc(G("scene.world"))}</label><div class="form-fields"><input type="hidden" name="flags.${ID}.world" value="${esc(world?.id ?? "")}"><button type="button" data-pick></button><button type="button" data-none aria-label="${esc(G("scene.none"))}" data-tooltip="${esc(G("scene.none"))}"><i class="fa-solid fa-xmark" inert></i></button></div></div>
      <input type="checkbox" name="flags.${ID}.gravityOwn" hidden${(f.gravityOwn || !world) ? " checked" : ""}>
      <div class="form-group" data-air><label>${esc(G("scene.sealed"))}</label><div class="form-fields"><input type="checkbox" name="flags.${ID}.sealed"${f.sealed ? " checked" : ""}></div><p class="hint"></p></div>`;
    const gravity = root.querySelector(`select[name="flags.${ID}.gravity"]`), home = root.querySelector(".saga-scene-gravity");
    if ( home ) home.insertBefore(box, home.querySelector(".form-group")); else (root.querySelector('.tab[data-tab="basics"]') ?? root.querySelector("form") ?? root).append(box);
    const hidden = box.querySelector("input[type=hidden]"), own = box.querySelector(`input[name="flags.${ID}.gravityOwn"]`);
    gravity?.addEventListener("change", () => { own.checked = gravity.value !== "world"; });
    const show = follow => {
      box.querySelector("[data-pick]").textContent = world?.name ?? G("scene.pick");
      box.querySelector("[data-none]").hidden = !world;
      box.querySelector("[data-air]").hidden = !world?.hazard;
      box.querySelector("[data-air] .hint").textContent = world?.hazard ? G("scene.air", { hazard: world.hazard.name }) : "";
      if ( !gravity ) return;
      gravity.querySelector('option[value="world"]')?.remove();
      if ( !world ) return;
      const o = document.createElement("option");
      o.value = "world"; o.textContent = G("scene.asWorld", { name: world.name, gravity: game.i18n.localize(`SAGA.Gravity.${world.gravity}`) });
      gravity.prepend(o);
      if ( follow ) gravity.value = "world";
      own.checked = gravity.value !== "world";
    };
    show(!!world && !f.gravityOwn);
    box.querySelector("[data-pick]").addEventListener("click", async () => {
      const { pickFrom } = await import("./picker.mjs");
      const got = await pickFrom(data.worlds.map(w => ({ id: w.id, name: w.name, img: w.img || "icons/svg/sun.svg", words: w.region ? G(`region.${w.region}`) : "" })), { title: G("scene.world") });
      if ( !got ) return;
      world = worldOf(data, got.id); hidden.value = world.id; show(true);
    });
    box.querySelector("[data-none]").addEventListener("click", () => { const followed = gravity?.value === "world"; world = null; hidden.value = ""; show(false); if ( followed ) gravity.value = "normal"; own.checked = true; });
  }, 0));
  // "As on the world" is kept as the world's own gravity, so that everything that reads a scene's gravity finds it.
  Hooks.on("preUpdateScene", (scene, changed) => {
    const f = changed.flags?.[ID];
    if ( f?.gravity !== "world" ) return;
    f.gravity = worldOf(stateNow(), ("world" in f) ? f.world : scene.flags?.[ID]?.world)?.gravity ?? "normal";
    f.gravityOwn = false;
  });
  // The world's air: whoever starts a turn in a scene on it that is not sealed off, as in a room with a hazard of its own.
  Hooks.on("updateCombat", async (combat, changed, options) => {
    if ( !isGM() || !(("turn" in changed) || ("round" in changed)) || (options?.direction === -1) || !combat.started ) return;
    const token = combat.combatant?.token, f = token?.parent?.flags?.[ID] ?? {};
    if ( !token?.actor || (token.actor.type === "vehicle") || !f.world || f.sealed ) return;
    const air = worldOf(stateNow(), f.world)?.hazard, doc = air ? await fromUuid(air.uuid) : null;
    if ( !doc ) return;
    const { hazardAttack, plain } = await import("./hazards.mjs"), h = plain(doc);
    // (It comes back with the scene, not with the creature.)
    await hazardAttack({ ...h, system: { ...h.system, area: "", recurs: (h.system.recurs === "turnStart") ? "" : h.system.recurs } }, { tokens: [token] });
  });
}
