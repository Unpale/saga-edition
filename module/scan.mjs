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

const ID = "saga-edition";

/** The numbers of the rules above. The range step is SAGA.vehicleRules.sensors. */
export const SENSOR_RULES = {
  uses: { detect: "use-computer-use-sensors", search: "use-computer-search-starship", hide: "pilot-starship-stealth" },
  // The DC to find a craft that is not hiding. (No table lists a Medium vehicle: a Medium target's DC, as for a creature.)
  sizeDc: { medium: 5, large: 0, huge: -5, gargantuan: -10, colossal: -15, colossalFrigate: -15, colossalCruiser: -15, colossalStation: -15 },
  poweredDown: -5,
  // What a search tells, by the result reached.
  search: [{ dc: 10, finds: ["size", "shields"] }, { dc: 15, finds: ["make", "weapons"] }],
  // A craft may be read as a reaction the first time it comes this near.
  approach: 30,
  stealth: { size: { medium: 0, large: -5, huge: -10, gargantuan: -15, colossal: -20, colossalFrigate: -20, colossalCruiser: -20, colossalStation: -20 }, untrainedPilot: -5 }
};

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** What distance takes off a sensor check: so much for every so many squares, on a starship-scale map only. */
export function rangePenalty(squares, scale, rule = SAGA.vehicleRules?.sensors ?? { perSquares: 10, penalty: -5 }) {
  if ( (scale !== "starship") || !(squares > 0) ) return 0;
  return Math.floor(squares / rule.perSquares) * rule.penalty || 0;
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
export function stealthParts({ size, dex = 0, trainedPilot = true }) {
  const parts = [{ key: "size", value: SENSOR_RULES.stealth.size[size] ?? 0 }, { key: "dex", value: dex }];
  if ( !trainedPilot ) parts.push({ key: "untrained", value: SENSOR_RULES.stealth.untrainedPilot });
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
export function tellsOf(actor, view) {
  const flags = actor.flags?.[ID] ?? {};
  return {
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
  const mine = craftToken(vehicle), scale = vehicle.system.scale;
  const squares = (mine && (mine.parent === target.parent)) ? squaresApart({ ...mine._source, width: mine.width, height: mine.height }, { ...target._source, width: target.width, height: target.height }, mine.parent.grid.size) : null;
  const range = rangePenalty(squares, scale), lines = [];
  if ( squares !== null ) lines.push(range ? B("line.range", { squares, penalty: signed(range) }) : B("line.near", { squares }));
  const search = act !== "useSensors";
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
  const r = await crewCheck(vehicle, crew, { skill: search ? "useComputer" : skill, role, extra: range + (search ? 0 : together), title: `${label}: ${target.name}`, lines,
    use: search ? SENSOR_RULES.uses.search : SENSOR_RULES.uses.detect, tags: [search ? "Search starship" : "Use sensors"], against: [them.uuid] });
  if ( !r?.message ) return null;
  await Msg().create({ speaker: Msg().getSpeaker({ actor: vehicle }), content: `<p>${escape(B(search ? "title.search" : "title.detect"))}: ${escape(target.name)}</p>`,
    flags: { [ID]: { scan: { ...scan, roll: r.message.id, total: r.total, ship: vehicle.name, name: target.name, finds: search ? tellsOf(them, view) : null } } } });
  return r;
}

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
  const view = vehicleView(vehicle), parts = stealthParts({ size: vehicle.system.size, dex: view.dex, trainedPilot: crew.trained("pilot") });
  const r = await crewCheck(vehicle, crew, { skill: "stealth", role: "pilot", extra: parts.bonus, title: label, use: SENSOR_RULES.uses.hide, tags: ["Starship stealth"],
    lines: [...parts.parts.map(p => `${B(`part.${p.key}`)} ${signed(p.value)}`), B("hide.needs")] });
  if ( !r?.message ) return null;
  // (At least 1: a craft that hides is hiding, however badly.)
  await vehicle.setFlag(ID, "hiding", Math.max(1, r.total));
  return r;
}

/** The total of the check a scan rests on, as its card stands now. */
function totalOf(scan) {
  const roll = game.messages.get(scan.roll);
  return roll?.flags?.[ID]?.roll?.total ?? roll?.rolls?.[0]?.total ?? scan.total ?? 0;
}

/** A scan's card. */
export function drawScan(message, html) {
  const scan = message.flags?.[ID]?.scan, body = html.querySelector(".message-content");
  if ( !scan || !body ) return;
  const total = totalOf(scan), read = scanReading(scan, total), search = scan.kind === "search", f = scan.finds ?? {};
  const known = key => read.shown.includes(key);
  const cell = (key, value) => `<div class="sc-cell${known(key) ? "" : " is-unread"}"><span class="sc-l">${escape(B(`find.${key}`))}</span><span class="sc-fig">${known(key) ? escape(value) : "\u2013"}</span></div>`;
  const cells = !search ? "" : `<div class="sc-cells saga-scan-cells">
    ${cell("size", game.i18n.localize(`SAGA.Vehicle.sizes.${f.size}`))}${cell("shields", B(f.shields ? "shields.up" : "shields.down"))}
    ${cell("make", f.unknown ? B("unknownMake") : f.make)}${cell("weapons", f.weapons)}</div>`;
  const more = search ? (read.next ? `<p class="saga-scan-next">${escape(B("nextAt", { dc: read.next }))}</p>` : "") : "";
  // The number to reach, and what it is made of: the GM's alone.
  const working = (game.user.isGM && !search) ? `<details class="sc-more"><summary>${escape(B("working", { total, need: scan.need }))}</summary><p class="sc-tags">${scan.parts.map(p => `<span>${escape(B(`part.${p.key}`))} ${(p.key === "stealth") ? p.value : signed(p.value)}</span>`).join("")}</p></details>` : "";
  html.classList.remove("saga-note-message"); html.classList.add("saga-card-message");
  body.innerHTML = `<div class="saga-card saga-scan"><header class="sc-head"><b>${escape(B(search ? "title.search" : "title.detect"))}</b><small>${escape(scan.ship ?? "")}</small></header>
    <p class="sc-verdict ${read.good ? "good" : "bad"}"><b>${escape(B(`verdict.${read.verdict}`))}</b><span>${escape(scan.name ?? "")}</span><small>${total}</small></p>
    ${cells}${more}${working}</div>`;
}

export function registerScan() {
  SAGA.sensorRules = SENSOR_RULES;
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
