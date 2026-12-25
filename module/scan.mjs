/**
 * A starship's sensors: finding another craft, and reading what it is.
 *
 * Two things the system operator does, both Use Computer checks.
 *
 * Use Sensors (a standard action) finds a target. Against something that hides, the check is set against the Stealth
 * check it hid with. Against anything else the DC goes by the target's size: Colossal -15, Gargantuan -10, Huge -5,
 * Large 0. On a starship-scale map the check takes -5 for every 10 squares to the target, and -5 when the target is
 * powered down. A sensor mask adds 10 to the DC, a cloak that is on makes it 10 harder (total concealment); a jammer,
 * better sensors and anything else of the kind are modifiers tied to the use (`skillUse`), read as on any other check.
 *
 * Search Starship (a move action; a reaction the first time a craft comes within 30 squares) reads a target: the check
 * takes the range penalty alone. 10 or more tells its size and whether its shields are raised; 15 or more also its
 * make (unless it is of unknown manufacture) and how many weapon systems it has, never which.
 *
 * A pilot hides a starship with Stealth: the craft's size modifier (Large -5, Huge -10, Gargantuan -15, Colossal -20)
 * and Dexterity modifier are added, and -5 for a pilot not trained in Pilot. The result stays on the craft
 * (`flags.saga-edition.hiding`) and is what sensors have to reach.
 *
 * What a target gives away is read from its own sheet: its size, its shield generator, its weapon systems, the make
 * written on it (`flags.saga-edition.make`, else its name) and whether that is unknown (`flags.saga-edition.unknownMake`).
 * What makes it harder to find is the total of its modifiers on `sensorDc`.
 *
 * The card is drawn from the check's own card each time it is shown, so a reroll or a Force Point on the check
 * changes what the scan found. Players see what was found; the number to reach and what it is made of are the GM's.
 *
 * The pure parts touch nothing of Foundry.
 */
import { SAGA } from "./config.mjs";
import { readsAs } from "./craftrules.mjs";

const ID = "saga-edition";

/** The numbers of the rules above. The range step is SAGA.vehicleRules.sensors. */
export const SENSOR_RULES = {
  uses: { detect: "use-computer-use-sensors", search: "use-computer-search-starship", hide: "pilot-starship-stealth" },
  // The DC to find a craft that is not hiding. (The table ends at Large: by the owner's ruling a Medium craft is found as a Large one is.)
  sizeDc: { medium: 0, large: 0, huge: -5, gargantuan: -10, colossal: -15, colossalFrigate: -15, colossalCruiser: -15, colossalStation: -15 },
  poweredDown: -5,
  // What a search tells, by the result reached.
  search: [{ dc: 10, finds: ["size", "shields"] }, { dc: 15, finds: ["make", "weapons"] }],
  // A craft may be read as a reaction the first time it comes this near.
  approach: 30,
  // Obstacles "can impose penalties": the rule names no number. What may be chosen when the map shows something in the way; nothing counts until someone chooses.
  obstacles: { choices: [0, -5, -10] },
  // Vehicle Sneak: the craft counts as so many sizes smaller for hiding.
  sneakSizes: 2,
  // A battlestation's sensors: how exact they are by its challenge level. Each takes in all before it.
  station: [{ from: 1, key: "low" }, { from: 5, key: "moderate" }, { from: 9, key: "medium" }, { from: 13, key: "heavy" }, { from: 17, key: "exact" }],
  stealth: { size: { medium: 0, large: -5, huge: -10, gargantuan: -15, colossal: -20, colossalFrigate: -20, colossalCruiser: -20, colossalStation: -20 }, untrainedPilot: -5,
    // Sneaking at speed: moved more than its speed this round, or more than twice it.
    moved: { over: -5, double: -10 } }
};

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** What distance takes off a sensor check: so much for every so many squares, on a starship-scale map only. */
export function rangePenalty(squares, scale, rule = SAGA.vehicleRules?.sensors ?? { perSquares: 10, penalty: -5 }) {
  if ( (scale !== "starship") || !(squares > 0) ) return 0;
  return Math.floor(squares / rule.perSquares) * rule.penalty || 0;
}

/** How much stands between two craft, by the cover ("none", "cover", "improved", "total") and concealment ("none", "concealment", "total") the map gives the second: "", "partly" or "wholly". */
export function obstacleSeen(cover = "none", concealment = "none") {
  if ( (cover === "total") || (concealment === "total") ) return "wholly";
  return ((cover !== "none") || (concealment !== "none")) ? "partly" : "";
}
/** The penalty chosen for obstacles: one of the choices, or none. */
export const obstacleChoice = picked => SENSOR_RULES.obstacles.choices.includes(Number(picked)) ? Number(picked) : 0;

/**
 * The squares for each step of the range penalty: the usual, or the shortest of what clogs the sensors (a dust cloud's `sensorStep`).
 * @param {number[]} steps  What the craft is in or carries says, in squares
 */
export function rangeStep(steps, rule = SAGA.vehicleRules?.sensors ?? { perSquares: 10, penalty: -5 }) {
  const short = steps.filter(n => n > 0);
  return { ...rule, perSquares: Math.min(rule.perSquares, ...short) };
}

/** A size so many categories smaller, for hiding. */
export function smallerSize(size, by, sizes = Object.keys(SENSOR_RULES.stealth.size)) {
  const at = sizes.indexOf(size);
  return (at < 0) ? size : sizes[Math.max(0, at - by)];
}

/** How exact a station's sensors are: 1 (low) to 5 (exact). */
export const precisionOf = cl => Math.max(1, SENSOR_RULES.station.filter(p => cl >= p.from).length);

/**
 * What a station's sensors show of an area, as exact as they are.
 * @param {object} o
 * @param {number} o.cl          The station's challenge level
 * @param {object[]} o.beings    Who is there: { droid, kind (species, or a droid's model), hp, max, carried: names }
 * @param {number} [o.alarm]     The level of an alarm that sounds (0: none)
 * @param {number} [o.faults]    Systems out of order or without power
 * @returns {{level: number, key: string, rows: {key: string, value: any}[]}}
 */
export function stationReadout({ cl, beings = [], alarm = 0, faults = 0, conditions = null, fire = null }) {
  const level = precisionOf(cl), rows = [], living = beings.filter(b => !b.droid), droids = beings.filter(b => b.droid);
  const tally = list => Object.entries(list.reduce((all, b) => ({ ...all, [b.kind || "?"]: (all[b.kind || "?"] ?? 0) + 1 }), {})).map(([name, n]) => ({ name, n })).sort((a, b) => a.name.localeCompare(b.name));
  // Low: power failures, malfunctions, local alarms.
  rows.push({ key: "alarm", value: alarm }, { key: "faults", value: faults });
  // Moderate: whether there is life. Medium: how many, and whether there are droids.
  if ( level === 2 ) rows.push({ key: "life", value: living.length > 0 });
  // (Moderate: the conditions there, as far as the map says them. Medium: weapons fire, where a fight keeps count; null: the GM says.)
  if ( level >= 2 ) rows.push({ key: "conditions", value: conditions ?? { gravity: "", hazards: [] } });
  if ( level >= 3 ) rows.push({ key: "fire", value: fire });
  if ( level >= 3 ) rows.push({ key: "lifeforms", value: living.length });
  if ( level === 3 ) rows.push({ key: "droidsPresent", value: droids.length > 0 });
  // Heavy: which species, which droid models. Exact: their health, and what they carry.
  if ( level >= 4 ) rows.push({ key: "species", value: tally(living) }, { key: "models", value: tally(droids) });
  if ( level >= 5 ) rows.push({ key: "each", value: living.map(b => ({ kind: b.kind || "?", hp: b.hp, max: b.max, carried: [...(b.carried ?? [])] })) });
  return { level, key: SENSOR_RULES.station[level - 1].key, rows };
}

/**
 * What a check to find a craft has to reach, and what it is made of.
 * @param {object} o
 * @param {string} o.size          The target's size
 * @param {number} [o.hiding]      The Stealth result it hides with (0: it is not hiding)
 * @param {number} [o.harder]      What is fitted to it adds to the DC (a sensor mask, a cloak that is on)
 * @param {boolean} [o.poweredDown]
 * @returns {{need: number, opposed: boolean, parts: {key: string, value: number}[]}}
 */
export function detectNeed({ size, hiding = 0, harder = 0, poweredDown = false }) {
  const opposed = hiding > 0;
  const parts = [opposed ? { key: "stealth", value: hiding } : { key: "size", value: SENSOR_RULES.sizeDc[size] ?? SENSOR_RULES.sizeDc.large }];
  if ( harder ) parts.push({ key: "fitted", value: harder });
  // (The rule takes it off the check; counted on the other side it comes to the same, and the one rolling is not told.)
  if ( poweredDown ) parts.push({ key: "poweredDown", value: -SENSOR_RULES.poweredDown });
  return { need: parts.reduce((sum, p) => sum + p.value, 0), opposed, parts };
}

/** What a search has told at a result: the keys found, the step reached (0: nothing) and the next number worth reaching. */
export function searchFinds(total, steps = SENSOR_RULES.search) {
  const reached = steps.filter(s => total >= s.dc);
  return { step: reached.length, finds: reached.flatMap(s => s.finds), next: steps.find(s => total < s.dc)?.dc ?? null };
}

/** How many weapon systems a craft has: each weapon or battery of a system counts, an upgrade of a weapon does not. */
export function weaponSystems(systems) {
  return systems.filter(s => (s.category === "weapon") && !s.refit).reduce((n, s) => n + Math.max(1, s.quantity ?? 1), 0);
}

/** What a pilot adds to the Stealth check that hides a starship. */
export function stealthParts({ size, dex = 0, trainedPilot = true, sneak = false, moved = "" }) {
  const counted = sneak ? smallerSize(size, SENSOR_RULES.sneakSizes) : size;
  const parts = [{ key: sneak ? "sizeSneak" : "size", value: SENSOR_RULES.stealth.size[counted] ?? 0 }, { key: "dex", value: dex }];
  if ( !trainedPilot ) parts.push({ key: "untrained", value: SENSOR_RULES.stealth.untrainedPilot });
  if ( SENSOR_RULES.stealth.moved[moved] ) parts.push({ key: `moved.${moved}`, value: SENSOR_RULES.stealth.moved[moved] });
  return { bonus: parts.reduce((sum, p) => sum + p.value, 0), parts: parts.filter(p => p.value) };
}

/**
 * What a scan's card says at a total.
 * @param {object} scan   As kept on the card: { kind: "detect"|"search", need, finds }
 * @returns {{verdict: string, good: boolean, shown: string[], next: number|null}}
 */
export function scanReading(scan, total) {
  if ( scan.kind === "detect" ) { const found = total >= scan.need; return { verdict: found ? "contact" : "noContact", good: found, shown: [], next: null }; }
  const f = searchFinds(total);
  return { verdict: ["noReading", "partial", "identified"][Math.min(2, f.step)], good: f.step > 0, shown: f.finds, next: f.next };
}

/**
 * What is to be done about the sight of a craft's token: "on" (a player's character has come aboard, and it had none), "off" (the last has left one
 * that was given sight for them), or null. A token whose sight the GM set is left alone.
 * @param {object} o  manned: a player's character is aboard; enabled: the token has sight; given: sight was switched on for the crew
 */
export function sightChange({ manned, enabled, given }) {
  if ( manned ) return enabled ? null : "on";
  return (given && enabled) ? "off" : null;
}

/** Whether a craft may still be read as a reaction: it has not been tried before, and it is near enough. "" or why not. */
export function approachRefusal({ tried = false, squares = null }) {
  if ( tried ) return "tried";
  if ( (squares !== null) && (squares > SENSOR_RULES.approach) ) return "far";
  return "";
}

/* -------------------------------------------- */
/*  With the game                               */
/* -------------------------------------------- */

const B = (key, data) => data ? game.i18n.format(`SAGA.Bridge.scan.${key}`, data) : game.i18n.localize(`SAGA.Bridge.scan.${key}`);
const escape = text => foundry.utils.escapeHTML(String(text ?? ""));
const signed = n => (n >= 0 ? `+${n}` : `\u2212${Math.abs(n)}`);
const isVehicle = actor => actor?.type === "vehicle";
const Msg = () => foundry.documents.ChatMessage.implementation;

/** The first vehicle the user is targeting, as a token document. */
const targetCraft = () => [...(game.user?.targets ?? [])].map(t => t.document).find(t => isVehicle(t.actor)) ?? null;

/** What a craft gives away to a search, read off its sheet now. */
export function tellsOf(actor, view, sent = null) {
  const flags = actor.flags?.[ID] ?? {};
  // (A forged transponder code makes it another craft; friend codes make it one of the reader's own.)
  if ( sent?.as ) return { ...tellsOf(actor, view), make: sent.as, unknown: false, sent };
  return { ...(sent?.reads ? { sent } : {}),
    size: actor.system.size, shields: !!view.shieldInfo?.up,
    make: String(flags.make ?? "").trim() || actor.name, unknown: !!flags.unknownMake,
    weapons: weaponSystems((actor.itemTypes?.vehicleSystem ?? []).map(i => ({ category: i.system.category, quantity: i.system.quantity, refit: !!i.system.refit })))
  };
}

/** The Stealth result a craft hides with (0: it does not). */
export const hidingOf = actor => Math.max(0, Number(actor?.flags?.[ID]?.hiding) || 0);

/**
 * One of the sensor actions of a station, from crewAct. Undefined: nothing here for it (no craft is targeted), and the
 * plain check is rolled as before.
 */
export async function sensorAct(vehicle, crew, act, { role = "", skill = "useComputer", together = 0, label = "" } = {}) {
  if ( act === "starshipStealth" ) return hide(vehicle, crew, label);
  const { crewCheck, vehicleView, squaresApart } = await import("./vehicle.mjs"), { craftToken, craftTotals } = await import("./fleet.mjs");
  const target = targetCraft(), them = target?.actor;
  if ( !them || (them === vehicle) ) {
    if ( act !== "identifyShip" ) return undefined;
    ui.notifications.warn(B("pickTarget"));
    return null;
  }
  // Sensors that were destroyed find nothing.
  if ( [...vehicle.effects].some(e => e.active && (e.flags?.[ID]?.broken === "sensors")) ) {
    ui.notifications.warn(B("noSensors", { name: vehicle.name }));
    if ( !game.user.isGM ) return null;
  }
  const mine = craftToken(vehicle), scale = vehicle.system.scale, search = act !== "useSensors";
  const squares = (mine && (mine.parent === target.parent)) ? squaresApart({ ...mine._source, width: mine.width, height: mine.height }, { ...target._source, width: target.width, height: target.height }, mine.parent.grid.size) : null;
  // Dust that clogs the sensors shortens the step of the range penalty; what stands in the way of finding a craft takes off the check.
  const step = rangeStep(await sensorSteps(vehicle, mine, crew.actor)), range = rangePenalty(squares, scale, step), lines = [];
  if ( squares !== null ) lines.push(range ? B("line.range", { squares, penalty: signed(range) }) : B("line.near", { squares }));
  if ( (squares !== null) && (step.perSquares < (SAGA.vehicleRules?.sensors?.perSquares ?? 10)) ) lines.push(B("line.clogged", { n: step.perSquares }));
  // Something in the way: the rule gives obstacles a penalty and no number, so it is asked for, and none counts unless chosen.
  const way = (!search && mine && (mine.parent === target.parent)) ? obstaclesBetween(mine, target) : "";
  let blocked = 0;
  if ( way ) {
    const picked = await foundry.applications.api.DialogV2.wait({ window: { title: `${label}: ${target.name}`, icon: "fa-solid fa-satellite-dish" }, classes: ["saga", "saga-roll-window"], position: { width: 400 }, rejectClose: false,
      content: `<p>${escape(B(`obstacles.${way}`, { name: target.name }))}</p><p class="hint">${escape(B("obstacles.ask"))}</p>`,
      buttons: SENSOR_RULES.obstacles.choices.map((n, i) => ({ action: `p${i}`, label: n ? signed(n) : B("obstacles.none"), default: !n, callback: () => String(n) })) });
    if ( picked === null || picked === undefined ) return null;
    blocked = obstacleChoice(picked);
    lines.push(blocked ? B("line.obstacles", { penalty: signed(blocked) }) : B("line.obstaclesNone"));
  }
  // As it comes near for the first time, reading it takes no action; after that it takes a move action.
  if ( act === "identifyShip" ) {
    const fight = game.combat?.started ? game.combat.id : "", was = vehicle.flags?.[ID]?.identified ?? {}, tried = (was.fight === fight) ? (was.ids ?? []) : [];
    const why = approachRefusal({ tried: tried.includes(them.uuid), squares });
    if ( why ) { ui.notifications.warn(B(`refuse.${why}`, { name: target.name, squares: SENSOR_RULES.approach })); if ( !game.user.isGM ) return null; }
    await vehicle.setFlag(ID, "identified", { fight, ids: [...new Set([...tried, them.uuid])] });
  }
  const view = vehicleView(them);
  const scan = search ? { kind: "search", need: null, parts: [] }
    : { kind: "detect", ...detectNeed({ size: them.system.size, hiding: hidingOf(them), harder: craftTotals(them).sensorDc ?? 0, poweredDown: !them.system.state.powered }) };
  const r = await crewCheck(vehicle, crew, { skill: search ? "useComputer" : skill, role, extra: range + blocked + (search ? 0 : together), title: `${label}: ${target.name}`, lines,
    use: search ? SENSOR_RULES.uses.search : SENSOR_RULES.uses.detect, tags: [search ? "Search starship" : "Use sensors"], against: [them.uuid] });
  if ( !r?.message ) return null;
  await Msg().create({ speaker: Msg().getSpeaker({ actor: vehicle }), content: `<p>${escape(B(search ? "title.search" : "title.detect"))}: ${escape(target.name)}</p>`,
    flags: { [ID]: { scan: { ...scan, roll: r.message.id, total: r.total, obstacles: way ? blocked : null, ship: vehicle.name, name: target.name, finds: search ? tellsOf(them, view, readsAs(them, vehicle)) : null } } } });
  return r;
}

/** The range steps that what clogs a craft's sensors gives: from the effects on it and on whoever works its sensors, and from the hazards of the zones its token is in (their modifiers on `sensorStep`). */
async function sensorSteps(vehicle, token, operator = null) {
  const of = list => (list ?? []).filter(m => (m.target === "sensorStep") && (m.value > 0)).map(m => m.value);
  const out = [...vehicle.effects, ...(operator?.effects ?? [])].filter(e => e.active).flatMap(e => of(e.flags?.[ID]?.modifiers));
  if ( token ) {
    const { hazardNamesAt } = await import("./dangers.mjs"), { hazardByName } = await import("./hazards.mjs");
    for ( const name of hazardNamesAt(token) ) out.push(...of((await hazardByName(name))?.system?.modifiers));
  }
  return out;
}

/** What obstacles between two craft take off finding the second: walls, low objects and other craft in the way (cover), and concealing areas of the map. */
function obstaclesBetween(from, to) {
  const grid = from.parent.grid.size, rect = t => ({ x: t.x, y: t.y, w: (t.width ?? 1) * grid, h: (t.height ?? 1) * grid });
  const cover = MAP.coverForTokens?.(from, to)?.level ?? "none";
  // (How much is in the way: "", "partly", "wholly".)
  const hidden = MAP.concealmentBetween ? MAP.concealmentBetween({ attacker: rect(from), target: rect(to), grid, zones: MAP.concealmentZones(from.parent, to.elevation ?? 0) }).level : "none";
  return obstacleSeen(cover, hidden);
}
/** (Read once the game is up: the map's own rules for cover and concealment.) */
const MAP = {};

/** Hide a starship: the pilot's Stealth check, kept on the craft for sensors to reach. Asked again while hiding, it may also end. */
async function hide(vehicle, crew, label) {
  const { crewCheck, vehicleView } = await import("./vehicle.mjs");
  if ( !vehicle.isOwner ) return null;
  if ( hidingOf(vehicle) ) {
    const how = await foundry.applications.api.DialogV2.wait({ window: { title: label, icon: "fa-solid fa-eye-slash" }, classes: ["saga", "saga-roll-window"], rejectClose: false, content: "",
      buttons: [{ action: "again", label: B("hide.again"), default: true }, { action: "stop", label: B("hide.stop") }] });
    if ( !how ) return null;
    if ( how === "stop" ) { await vehicle.unsetFlag(ID, "hiding"); return Msg().create({ speaker: Msg().getSpeaker({ actor: vehicle }), content: `<p>${escape(B("hide.ended", { name: vehicle.name }))}</p>` }); }
  }
  // At all-out speed it has moved more than its speed: how far is the pilot's to say (the penalty for sneaking at speed).
  let moved = "";
  if ( vehicle.system.state.allOut ) {
    moved = await foundry.applications.api.DialogV2.wait({ window: { title: label, icon: "fa-solid fa-forward-fast" }, classes: ["saga", "saga-roll-window"], rejectClose: false, content: `<p>${escape(B("hide.movedAsk", { name: vehicle.name }))}</p>`,
      buttons: ["over", "double"].map((key, i) => ({ action: key, default: !i, label: `${B(`part.moved.${key}`)} ${signed(SENSOR_RULES.stealth.moved[key])}` })) });
    if ( !moved ) return null;
  }
  const view = vehicleView(vehicle), parts = stealthParts({ size: vehicle.system.size, dex: view.dex, trainedPilot: crew.trained("pilot"), sneak: crew.has("vehicleSneak"), moved });
  const r = await crewCheck(vehicle, crew, { skill: "stealth", role: "pilot", extra: parts.bonus, title: label, use: SENSOR_RULES.uses.hide, tags: ["Starship stealth"],
    lines: [...parts.parts.map(p => `${B(`part.${p.key}`)} ${signed(p.value)}`), B("hide.needs")] });
  if ( !r?.message ) return null;
  // (At least 1: a craft that hides is hiding, however badly.)
  await vehicle.setFlag(ID, "hiding", Math.max(1, r.total));
  return r;
}

/**
 * What a station's sensors show of its map now, for the console that reads them: the card's data, and the same as plain lines for the console's screen.
 * Whoever the GM keeps hidden on the map is not read. The dead are no lifeforms.
 */
export function stationScan(scene, { cl, alarm = 0, faults = 0, console: desk = "", dark = [] } = {}) {
  // (A room whose sensor nodes have no power shows nothing of who is in it.)
  const blind = dark.map(id => scene.regions.get(id)).filter(Boolean), g = scene.grid.size, unseen = t => blind.some(r => r.testPoint({ x: t.x + (t.width * g) / 2, y: t.y + (t.height * g) / 2, elevation: t.elevation ?? 0 }));
  // The conditions the map knows: its gravity, and the hazards of its rooms that are switched on. Weapons fire: attacks rolled on this map in its fight, this round or the last.
  const zones = scene.regions.filter(r => r.flags?.[ID]?.danger?.on && (r.flags[ID].danger.does === "hazard") && !blind.includes(r)).flatMap(r => r.flags[ID].danger.hazards ?? []);
  const fight = game.combats?.find(c => c.started && (c.scene === scene)) ?? null, rounds = fight ? [`${fight.id}.${fight.round}`, `${fight.id}.${fight.round - 1}`] : [];
  const fire = fight ? game.messages.filter(m => { const r = m.flags?.[ID]?.roll; return r && (r.critRange !== null) && (r.critRange !== undefined) && rounds.includes(r.round); }).length : null;
  const beings = scene.tokens.filter(t => !unseen(t) && t.actor && !t.hidden && !t.flags?.[ID]?.thing && ["character", "npc"].includes(t.actor.type) && !t.actor.statuses?.has("dead")).map(t => {
    const s = t.actor.system;
    // (A droid has no species: its model is what its actor is called.)
    return { droid: !!s.hasDroidSystems, kind: s.speciesName || (s.hasDroidSystems ? t.actor.name : ""), hp: s.hp?.value ?? 0, max: s.hp?.max ?? 0,
      carried: t.actor.items.filter(i => ["weapon", "armor", "equipment"].includes(i.type) && !i.system.natural).map(i => i.name) };
  });
  const read = stationReadout({ cl, beings, alarm, faults, fire, conditions: { gravity: scene.flags?.[ID]?.gravity || "normal", hazards: [...new Set(zones)] } }), card = { kind: "station", ship: desk, name: scene.navName || scene.name, level: read.key, rows: read.rows };
  return { card, text: stationLines(card).map(l => l.label ? `${l.label}: ${l.value}` : l.value).join("\n") };
}

/** A station reading as lines of words: { label, value, cell }. cell: a short figure, shown in a box on the card. */
function stationLines(card) {
  const T = (key, data) => data ? game.i18n.format(`SAGA.Bridge.station.${key}`, data) : game.i18n.localize(`SAGA.Bridge.station.${key}`);
  const tally = list => list.length ? list.map(x => (x.n > 1) ? T("times", { name: (x.name === "?") ? T("unknown") : x.name, n: x.n }) : ((x.name === "?") ? T("unknown") : x.name)).join(", ") : T("none");
  return card.rows.flatMap(r => {
    const label = (r.key === "each") ? "" : T(`row.${r.key}`);
    if ( r.key === "alarm" ) return [{ label, value: r.value ? T("alarmLevel", { n: r.value }) : T("none"), cell: true }];
    if ( ["life", "droidsPresent"].includes(r.key) ) return [{ label, value: T(r.value ? "present" : "none"), cell: true }];
    if ( ["faults", "lifeforms"].includes(r.key) ) return [{ label, value: String(r.value), cell: true }];
    if ( r.key === "fire" ) return [{ label, value: (r.value === null) ? T("askGM") : r.value ? T("fireSeen", { n: r.value }) : T("none") }];
    if ( r.key === "conditions" ) return [{ label, value: [r.value.gravity ? game.i18n.localize(`SAGA.Gravity.${r.value.gravity}`) : "", r.value.hazards.length ? T("hazards", { list: r.value.hazards.join(", ") }) : "", T("restAskGM")].filter(Boolean).join(". ") }];
    if ( ["species", "models"].includes(r.key) ) return [{ label, value: tally(r.value) }];
    return r.value.map(b => ({ label: "", value: `${T("each", { kind: (b.kind === "?") ? T("unknown") : b.kind, hp: b.hp, max: b.max })}. ${T("carries", { list: b.carried.length ? b.carried.join(", ") : T("nothing") })}.` }));
  });
}

/** The total of the check a scan rests on, as its card stands now. */
function totalOf(scan) {
  const roll = game.messages.get(scan.roll);
  return roll?.flags?.[ID]?.roll?.total ?? roll?.rolls?.[0]?.total ?? scan.total ?? 0;
}

/** A scan's card. */
export function drawScan(message, html) {
  // (Rolled out of this viewer's sight, a blind roll: nothing is added that would tell of it.)
  if ( message.isContentVisible === false ) return;
  const scan = message.flags?.[ID]?.scan, body = html.querySelector(".message-content");
  if ( !scan || !body ) return;
  if ( scan.kind === "station" ) {
    const lines = stationLines(scan), S = key => game.i18n.localize(`SAGA.Bridge.station.${key}`);
    html.classList.remove("saga-note-message"); html.classList.add("saga-card-message");
    body.innerHTML = `<div class="saga-card saga-scan"><header class="sc-head"><b>${escape(S("title"))}</b><small>${escape(scan.ship ?? "")}</small></header>
      <p class="sc-verdict note"><b>${escape(S(`precision.${scan.level}`))}</b><span>${escape(scan.name ?? "")}</span></p>
      <div class="sc-cells saga-scan-cells">${lines.filter(l => l.cell).map(l => `<div class="sc-cell"><span class="sc-l">${escape(l.label)}</span><span class="sc-fig">${escape(l.value)}</span></div>`).join("")}</div>
      ${lines.some(l => !l.cell) ? `<div class="sc-out">${lines.filter(l => !l.cell).map(l => `<p class="sc-text">${l.label ? `<span class="sc-l">${escape(l.label)}</span> ` : ""}${escape(l.value)}</p>`).join("")}</div>` : ""}</div>`;
    return;
  }
  const total = totalOf(scan), read = scanReading(scan, total), search = scan.kind === "search", f = scan.finds ?? {};
  const known = key => read.shown.includes(key);
  const cell = (key, value) => `<div class="sc-cell${known(key) ? "" : " is-unread"}"><span class="sc-l">${escape(B(`find.${key}`))}</span><span class="sc-fig">${known(key) ? escape(value) : "\u2013"}</span></div>`;
  const cells = !search ? "" : `<div class="sc-cells saga-scan-cells">
    ${cell("size", game.i18n.localize(`SAGA.Vehicle.sizes.${f.size}`))}${cell("shields", B(f.shields ? "shields.up" : "shields.down"))}
    ${cell("make", f.unknown ? B("unknownMake") : f.make)}${cell("weapons", f.weapons)}</div>`;
  const chosen = (scan.obstacles === null || scan.obstacles === undefined) ? "" : `<p class="saga-scan-next">${escape(scan.obstacles ? B("line.obstacles", { penalty: signed(scan.obstacles) }) : B("line.obstaclesNone"))}</p>`;
  const sent = f.sent ?? {}, flown = (search && known("make") && sent.reads) ? `<p class="saga-scan-next">${escape(B(`sent.${sent.reads}`))}</p>` : "", forged = (search && game.user.isGM && sent.as) ? `<p class="saga-scan-next">${escape(B("sent.forged", { name: scan.name, as: sent.as, total: sent.total }))}</p>` : "";
  const more = flown + forged + (search ? (read.next ? `<p class="saga-scan-next">${escape(B("nextAt", { dc: read.next }))}</p>` : "") : "");
  // The number to reach, and what it is made of: the GM's alone.
  const working = (game.user.isGM && !search) ? `<details class="sc-more"><summary>${escape(B("working", { total, need: scan.need }))}</summary><p class="sc-tags">${scan.parts.map(p => `<span>${escape(B(`part.${p.key}`))} ${(p.key === "stealth") ? p.value : signed(p.value)}</span>`).join("")}</p></details>` : "";
  html.classList.remove("saga-note-message"); html.classList.add("saga-card-message");
  body.innerHTML = `<div class="saga-card saga-scan"><header class="sc-head"><b>${escape(B(search ? "title.search" : "title.detect"))}</b><small>${escape(scan.ship ?? "")}</small></header>
    <p class="sc-verdict ${read.good ? "good" : "bad"}"><b>${escape(B(`verdict.${read.verdict}`))}</b><span>${escape(scan.name ?? "")}</span><small>${total}</small></p>
    ${cells}${more}${chosen}${working}</div>`;
}

/** The characters of players in a craft's stations. */
const playersAboard = vehicle => (vehicle?.system?.stations ?? []).map(st => { try { return st.actor ? fromUuidSync(st.actor) : null; } catch { return null; } }).filter(a => a && !isVehicle(a) && a.hasPlayerOwner);

/**
 * Whoever sits in a station sees the map through the craft's token: while a player's character is aboard, its tokens have sight (the craft is
 * lent to their players as they sit down, which is what lets them see through it); when the last has left, sight goes back to what it was.
 * A craft with no player aboard is never given sight. Done by the GM's client as the stations change, and as a token of the craft is put on a map.
 */
export async function crewSight(vehicle) {
  if ( !game.user.isGM || !isVehicle(vehicle) ) return;
  const manned = playersAboard(vehicle).length > 0;
  const tokens = vehicle.isToken ? [vehicle.token] : game.scenes.contents.flatMap(s => s.tokens.filter(t => t.actorLink && (t.actorId === vehicle.id)));
  for ( const t of tokens.filter(Boolean) ) {
    const what = sightChange({ manned, enabled: !!t.sight?.enabled, given: t.flags?.[ID]?.sightGiven === true });
    if ( what === "on" ) await t.update({ "sight.enabled": true, [`flags.${ID}.sightGiven`]: true });
    else if ( what === "off" ) await t.update({ "sight.enabled": false, [`flags.${ID}.sightGiven`]: false });
    else if ( !manned && (t.flags?.[ID]?.sightGiven === true) ) await t.update({ [`flags.${ID}.sightGiven`]: false });
  }
}

export function registerScan() {
  Hooks.on("updateActor", (actor, changed) => { if ( game.users.activeGM?.isSelf && isVehicle(actor) && (changed.system?.stations !== undefined) ) crewSight(actor); });
  Hooks.on("createToken", token => { if ( game.users.activeGM?.isSelf && isVehicle(token.actor) ) crewSight(token.actor); });
  SAGA.sensorRules = SENSOR_RULES;
  Hooks.once("ready", async () => Object.assign(MAP, { coverForTokens: (await import("./cover.mjs")).coverForTokens }, await import("./concealment.mjs")));
  if ( !SAGA.modifierTargets.includes("sensorStep") ) SAGA.modifierTargets.push("sensorStep");
  // What is fitted to a craft may make it harder to find.
  if ( !SAGA.modifierTargets.includes("sensorDc") ) SAGA.modifierTargets.push("sensorDc");
  // Reading a craft as it comes near, and hiding one's own: actions of their stations like any other.
  const add = (role, def) => { if ( !SAGA.crewActions[role].some(a => a.id === def.id) ) SAGA.crewActions[role].push(def); };
  add("systemOperator", { id: "identifyShip", kind: "reaction", icon: "fa-satellite", only: "starship" });
  add("pilot", { id: "starshipStealth", kind: "free", icon: "fa-eye-slash", only: "starship" });
  // Their words are kept with the rest of this feature's, and put where the station's buttons and the modifier list look for them.
  Hooks.once("i18nInit", () => {
    const words = game.i18n.translations?.SAGA?.Bridge?.elsewhere ?? {};
    for ( const [path, text] of Object.entries(foundry.utils.flattenObject(words)) ) foundry.utils.setProperty(game.i18n.translations, `SAGA.${path}`, text);
  });
  Hooks.on("renderChatMessageHTML", drawScan);
  // A check rolled again, or helped by the Force: what its scan found is read again.
  Hooks.on("updateChatMessage", message => {
    for ( const m of game.messages ) if ( m.flags?.[ID]?.scan?.roll === message.id ) ui.chat?.updateMessage?.(m);
  });
}
