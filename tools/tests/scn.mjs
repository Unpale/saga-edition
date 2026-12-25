// Sensors (module/scan.mjs) and the vehicle sheet as the crew's display (module/sheets/vehicle-display.mjs).
import { pathToFileURL } from "node:url"; import path from "node:path"; import fs from "node:fs";
const sys = process.argv[2];
globalThis.foundry ??= { utils: {}, data: { fields: {} }, abstract: {} };
foundry.utils.escapeHTML = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const load = file => import(pathToFileURL(path.join(sys, file)));
const S = await load("module/scan.mjs"), D = await load("module/sheets/vehicle-display.mjs"), M = await load("module/modifiers.mjs"), { SAGA } = await load("module/config.mjs");
const lang = JSON.parse(fs.readFileSync(path.join(sys, "lang/en.json"), "utf8")).SAGA, word = key => key.split(".").reduce((o, k) => o?.[k], lang);
const json = file => JSON.parse(fs.readFileSync(path.join(sys, "packs/_source", file), "utf8"));
let pass = 0, fail = 0;
const eq = (name, got, want) => { if ( JSON.stringify(got) === JSON.stringify(want) ) pass++; else { fail++; console.log("FAIL", name, JSON.stringify(got), "wanted", JSON.stringify(want)); } };

/* ---- Use Sensors ---- */
eq("-5 for every 10 squares, at starship scale only", [0, 9, 10, 19, 20, 35].map(n => S.rangePenalty(n, "starship")), [0, 0, -5, -5, -10, -15]);
eq("none on a character-scale map", S.rangePenalty(40, "character"), 0);
eq("the range step is the rules table's", S.rangePenalty(10, "starship", { perSquares: 5, penalty: -5 }), -10);
eq("DC by size", ["colossal", "gargantuan", "huge", "large", "colossalCruiser"].map(size => S.detectNeed({ size }).need), [-15, -10, -5, 0, -15]);
eq("a Medium craft is found as a Large one", S.detectNeed({ size: "medium" }).need, 0);
eq("every size of vehicle has a DC and a Stealth modifier", Object.keys(SAGA.vehicleSizes).filter(k => !(k in S.SENSOR_RULES.sizeDc) || !(k in S.SENSOR_RULES.stealth.size)), []);
eq("hiding: its Stealth check, not its size", S.detectNeed({ size: "colossal", hiding: 22 }), { need: 22, opposed: true, parts: [{ key: "stealth", value: 22 }] });
eq("a sensor mask adds 10 either way", [S.detectNeed({ size: "gargantuan", harder: 10 }).need, S.detectNeed({ size: "gargantuan", hiding: 18, harder: 10 }).need], [0, 28]);
eq("powered down is 5 harder", S.detectNeed({ size: "huge", poweredDown: true }), { need: 0, opposed: false, parts: [{ key: "size", value: -5 }, { key: "poweredDown", value: 5 }] });
eq("found at the number, not under it", [S.scanReading({ kind: "detect", need: 18 }, 18).verdict, S.scanReading({ kind: "detect", need: 18 }, 17).verdict], ["contact", "noContact"]);

/* ---- Search Starship ---- */
eq("under 10 nothing", S.searchFinds(9), { step: 0, finds: [], next: 10 });
eq("10: size and shields", S.searchFinds(10), { step: 1, finds: ["size", "shields"], next: 15 });
eq("15: make and weapon systems as well", S.searchFinds(15), { step: 2, finds: ["size", "shields", "make", "weapons"], next: null });
eq("no more than that however high", S.searchFinds(40).finds.length, 4);
eq("the card's verdicts", [4, 12, 15].map(t => S.scanReading({ kind: "search" }, t).verdict), ["noReading", "partial", "identified"]);
eq("weapon systems: each weapon or battery, no upgrades, nothing else", S.weaponSystems([{ category: "weapon", quantity: 2 }, { category: "weapon", quantity: 1 }, { category: "weapon", quantity: 1, refit: true }, { category: "shield", quantity: 1 }, { category: "weapon" }]), 4);
eq("as a reaction: once, within 30 squares", [S.approachRefusal({ squares: 30 }), S.approachRefusal({ squares: 31 }), S.approachRefusal({ tried: true, squares: 5 }), S.approachRefusal({})], ["", "far", "tried", ""]);

/* ---- Hiding a starship ---- */
eq("size and Dexterity", S.stealthParts({ size: "gargantuan", dex: 4 }).bonus, -11);
eq("-5 not trained in Pilot", S.stealthParts({ size: "colossal", dex: -1, trainedPilot: false }), { bonus: -26, parts: [{ key: "size", value: -20 }, { key: "dex", value: -1 }, { key: "untrained", value: -5 }] });
eq("the Stealth sizes", ["large", "huge", "gargantuan", "colossal"].map(k => S.SENSOR_RULES.stealth.size[k]), [-5, -10, -15, -20]);

/* ---- What is fitted, read as any modifier is ---- */
const pack = name => json(`vehicle-systems/${name}.json`), item = d => ({ name: d.name, system: d.system });
const mask = pack("sensor-mask"), cloak = pack("cloaking-device-stygium"), blind = pack("cloaking-device-hibridium"), better = pack("sensor-enhancement-package");
eq("a sensor mask: 10 on the DC", M.collectModifiers([item(mask)]).totals.sensorDc, 10);
eq("a cloak counts only while it is on", [M.collectModifiers([item(cloak)]).totals.sensorDc ?? 0, M.collectModifiers([{ name: cloak.name, system: { ...cloak.system, active: true } }]).totals.sensorDc], [0, 10]);
const onUse = (items, when) => M.rollModifiers(M.collectModifiers(items).reminders, ["skill.useComputer", "skill.all"], "", { when, skipPlain: true }).bonus;
eq("better sensors: +5 on using sensors, and on nothing else", [onUse([item(better)], [`use:${S.SENSOR_RULES.uses.detect}`]), onUse([item(better)], [`use:${S.SENSOR_RULES.uses.search}`]), onUse([item(better)], [])], [5, 0, 0]);
eq("a hibridium cloak blinds its own sensors while on", onUse([{ name: blind.name, system: { ...blind.system, active: true } }], [`use:${S.SENSOR_RULES.uses.detect}`]), -10);
for ( const [file, values] of [["jamming-suite", [-4, -2]], ["jamming-array", [-6, -4, -2]]] ) {
  const got = pack(file).system.effects.map(e => onUse([{ name: e.label, system: { modifiers: e.modifiers } }], [`use:${S.SENSOR_RULES.uses.detect}`]));
  eq(`${file}: jammed sensors`, got, values);
}
eq("the fighter that carries a jamming suite jams the same", json("vehicles/a-wing-starfighter.json").items.filter(i => i.system?.effects?.length).flatMap(i => i.system.effects).map(e => onUse([{ name: e.label, system: { modifiers: e.modifiers } }], [`use:${S.SENSOR_RULES.uses.detect}`])), [-4, -2]);
for ( const key of Object.values(S.SENSOR_RULES.uses) ) eq(`the use ${key} is in the pack`, json(`skill-uses/${key}.json`).system.key, key);
eq("the search's steps are the pack's", json(`skill-uses/${S.SENSOR_RULES.uses.search}.json`).system.tiers.map(t => t.dc), S.SENSOR_RULES.search.map(s => s.dc));
eq("the sizes' DCs are the pack's", json(`skill-uses/${S.SENSOR_RULES.uses.detect}.json`).system.dcs.map(r => r.dc), ["colossal", "gargantuan", "huge", "large"].map(k => S.SENSOR_RULES.sizeDc[k]));

/* ---- The card: what players see, and what only the GM does ---- */
const fmt = (key, data) => String(word(key.replace(/^SAGA\./, "")) ?? key).replace(/\{(\w+)\}/g, (all, k) => data?.[k] ?? all);
const rolls = new Map([["r1", { flags: { "saga-edition": { roll: { total: 12 } } } }]]);
const draw = (scan, isGM) => {
  globalThis.game = { i18n: { localize: key => fmt(key), format: fmt }, user: { isGM }, messages: { get: id => rolls.get(id) } };
  const body = { innerHTML: "" }, classes = new Set(["saga-note-message"]);
  S.drawScan({ flags: { "saga-edition": { scan } } }, { querySelector: () => body, classList: { add: c => classes.add(c), remove: c => classes.delete(c) } });
  return { html: body.innerHTML, classes: [...classes] };
};
const search = { kind: "search", roll: "r1", total: 12, ship: "Second Chance", name: "Unknown Ship", finds: { size: "gargantuan", shields: true, make: "Firespray Patrol Craft", unknown: false, weapons: 3 } };
let card = draw(search, false);
eq("a search at 12 names the size and the shields", [card.html.includes("Gargantuan"), card.html.includes("Raised"), card.html.includes(">Partial<")], [true, true, true]);
eq("and neither the make nor the weapons", [card.html.includes("Firespray"), />3</.test(card.html)], [false, false]);
eq("it is a card", card.classes, ["saga-card-message"]);
rolls.get("r1").flags["saga-edition"].roll.total = 16;
card = draw(search, false);
eq("the check raised to 16: the same card now names them", [card.html.includes("Firespray Patrol Craft"), />3</.test(card.html), card.html.includes("Identified")], [true, true, true]);
eq("of unknown manufacture: no make", draw({ ...search, finds: { ...search.finds, unknown: true } }, false).html.includes("Firespray"), false);
const sweep = { kind: "detect", roll: "r1", total: 16, ship: "Second Chance", name: "Unknown Ship", finds: null, ...S.detectNeed({ size: "gargantuan", hiding: 14, harder: 10 }) };
eq("a sweep at 16 against 24: no contact", [draw(sweep, false).html.includes("No Contact"), draw(sweep, false).html.includes("24")], [true, false]);
eq("the GM sees what it had to reach, and why", [draw(sweep, true).html.includes("16 against 24"), draw(sweep, true).html.includes("Fitted against sensors +10")], [true, true]);
eq("with the check's card gone, the total it had", (rolls.delete("r1"), draw({ ...sweep, total: 30 }, false).html.includes(">Contact<")), true);
eq("nothing of the game's is written into the card unescaped", draw({ ...search, name: "<b>x</b>" }, false).html.includes("<b>x</b>"), false);

/* ---- Words ---- */
const used = ["title.detect", "title.search", "verdict.contact", "verdict.noContact", "verdict.identified", "verdict.partial", "verdict.noReading", "find.size", "find.shields", "find.make", "find.weapons", "shields.up", "shields.down",
  "unknownMake", "nextAt", "working", "part.stealth", "part.size", "part.fitted", "part.poweredDown", "part.dex", "part.untrained", "line.range", "line.near", "pickTarget", "noSensors", "refuse.tried", "refuse.far", "hide.again", "hide.stop", "hide.ended", "hide.needs"];
eq("every word of the scan is in the language file", used.filter(k => typeof word(`Bridge.scan.${k}`) !== "string"), []);
eq("the words kept for other places name places that exist", [typeof lang.Vehicle.act, typeof lang.Vehicle.actTip], ["object", "object"]);
eq("and do not write over anything", ["Vehicle.act.identifyShip", "Vehicle.act.starshipStealth", "Vehicle.actTip.identifyShip", "Vehicle.actTip.starshipStealth"].map(k => [word(k) === undefined, typeof word(`Bridge.elsewhere.${k}`)]).flat(), Array(4).fill([true, "string"]).flat());
eq("what makes a craft harder to find has its name among the modifier targets", typeof lang.Target.sensorDc, "string");

/* ---- The sheet as the crew's display ---- */
eq("a gauge's fill", [D.percentOf(35, 55), D.percentOf(0, 55), D.percentOf(80, 55), D.percentOf(5, 0), D.percentOf(undefined, undefined)], [64, 0, 100, 0, 0]);
const calm = D.vitalsOf({ hp: { value: 103 }, shield: { current: 35, up: true }, condition: 1 }), hit = D.vitalsOf({ hp: { value: 68 }, shield: { current: 20, up: true }, condition: 2 });
eq("a hit: hull, shields and condition all drop", D.vitalsDelta(calm, hit), [{ key: "hp", by: -35, worse: true }, { key: "shield", by: -15, worse: true }, { key: "condition", by: 1, worse: true }]);
eq("recharged, and power regulated", D.vitalsDelta(hit, { ...hit, shield: 25, condition: 1 }), [{ key: "shield", by: 5, worse: false }, { key: "condition", by: -1, worse: false }]);
eq("shields lowered", D.vitalsDelta(calm, { ...calm, up: false }), [{ key: "shieldState", by: -1, worse: true }]);
eq("nothing changed, nothing shown; nor on the first drawing", [D.vitalsDelta(calm, calm), D.vitalsDelta(null, calm)], [[], []]);
eq("no shields fitted: none to change", D.vitalsDelta(D.vitalsOf({ hp: { value: 10 }, shield: null, condition: 0 }), D.vitalsOf({ hp: { value: 10 }, shield: null, condition: 0 })), []);
eq("a change fades, and a later one of the same kind replaces it", D.recentDeltas([{ key: "hp", by: -5, at: 0 }, { key: "hp", by: -9, at: 5000 }, { key: "shield", by: -5, at: 1000 }], 9500).map(d => [d.key, d.by]), [["hp", -9]]);
eq("written with its sign", [D.deltaText(-35), D.deltaText(5)], ["\u221235", "+5"]);
eq("my own station; the GM has none marked", [D.isMine("Actor.a", ["Actor.a", "Actor.b"]), D.isMine("Actor.c", ["Actor.a"]), D.isMine("", ["Actor.a"]), D.isMine("Actor.a", ["Actor.a"], true)], [true, false, false, false]);
const sheetWords = ["shields", "bonusHp", "setup", "yours", "on", "off", "profile", "make", "makeTip", "unknownMake", "unknownMakeTip", "hiding", "hidingTip", "hidingState", "stepsDown", "stepsUp"];
eq("every word of the sheet's is in the language file", sheetWords.filter(k => typeof word(`Bridge.sheet.${k}`) !== "string"), []);

/* ---- Round 2: obstacles, clogged sensors, Vehicle Sneak, a station's sensors, sight for the crew ---- */
eq("obstacles: what the map shows in the way, and no number of its own", [S.obstacleSeen(), S.obstacleSeen("cover"), S.obstacleSeen("improved"), S.obstacleSeen("none", "concealment"), S.obstacleSeen("total"), S.obstacleSeen("cover", "total")], ["", "partly", "partly", "partly", "wholly", "wholly"]);
eq("the penalty for them is chosen: none, -5 or -10, and none until chosen", [S.obstacleChoice("-5"), S.obstacleChoice(-10), S.obstacleChoice("0"), S.obstacleChoice(undefined), S.obstacleChoice("-7")], [-5, -10, 0, 0, 0]);
eq("a dust cloud shortens the step: the shortest counts, never longer than the usual", [S.rangeStep([]).perSquares, S.rangeStep([5]).perSquares, S.rangeStep([5, 1, 2]).perSquares, S.rangeStep([40]).perSquares, S.rangeStep([0]).perSquares], [10, 5, 1, 10, 10]);
eq("25 squares in a minor, moderate and major cloud", [5, 2, 1].map(n => S.rangePenalty(25, "starship", S.rangeStep([n]))), [-25, -60, -125]);
for ( const [g, n] of [["minor", 5], ["moderate", 2], ["major", 1]] ) eq(`the ${g} dust cloud says its step in a field`, json(`hazards/uncharted-dust-cloud-${g}.json`).system.modifiers.filter(m => m.target === "sensorStep").map(m => m.value), [n]);
eq("two sizes smaller", [S.smallerSize("colossal", 2), S.smallerSize("gargantuan", 2), S.smallerSize("large", 2), S.smallerSize("colossalFrigate", 2)], ["huge", "large", "medium", "gargantuan"]);
eq("Vehicle Sneak: a Colossal craft hides as a Huge one", S.stealthParts({ size: "colossal", dex: 0, sneak: true }), { bonus: -10, parts: [{ key: "sizeSneak", value: -10 }] });
eq("the talent has its rule", [json("talents/hyperspace-explorer--vehicle-sneak.json").system.rules, SAGA.rules.includes?.("vehicleSneak") ?? ("vehicleSneak" in SAGA.rules)], [["vehicleSneak"], true]);
eq("a station's sensors by its challenge level", [1, 4, 5, 8, 9, 12, 13, 16, 17, 20, 25, 0].map(S.precisionOf), [1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 5, 1]);
const crowd = [{ droid: false, kind: "Human", hp: 30, max: 40, carried: ["Blaster Pistol"] }, { droid: false, kind: "Human", hp: 12, max: 12, carried: [] }, { droid: false, kind: "Rodian", hp: 20, max: 20, carried: [] }, { droid: true, kind: "Astromech", hp: 15, max: 15, carried: ["Tool Kit"] }];
const keys = cl => S.stationReadout({ cl, beings: crowd, alarm: 2, faults: 1 }).rows.map(r => r.key);
eq("low: alarms and faults only", [keys(3), S.stationReadout({ cl: 3, beings: crowd, alarm: 2, faults: 1 }).rows.map(r => r.value)], [["alarm", "faults"], [2, 1]]);
const row = (cl, key, more = {}) => S.stationReadout({ cl, beings: crowd, ...more }).rows.find(r => r.key === key)?.value;
eq("moderate: whether there is life, not how much, and the conditions there", [keys(6), row(6, "life"), S.stationReadout({ cl: 6, beings: [crowd[3]] }).rows.find(r => r.key === "life").value, row(6, "conditions", { conditions: { gravity: "zero", hazards: ["Gas"] } })], [["alarm", "faults", "life", "conditions"], true, false, { gravity: "zero", hazards: ["Gas"] }]);
eq("medium: how many lifeforms, whether droids, and weapons fire", [keys(10), row(10, "lifeforms"), row(10, "droidsPresent"), row(10, "fire"), row(10, "fire", { fire: 3 }), row(6, "fire")], [["alarm", "faults", "conditions", "fire", "lifeforms", "droidsPresent"], 3, true, null, 3, undefined]);
eq("heavy: species and droid models", S.stationReadout({ cl: 14, beings: crowd }).rows.slice(-2).map(r => r.value), [[{ name: "Human", n: 2 }, { name: "Rodian", n: 1 }], [{ name: "Astromech", n: 1 }]]);
eq("exact: the health of each lifeform and what it carries, no droid", [keys(18).at(-1), S.stationReadout({ cl: 18, beings: crowd }).rows.at(-1).value.length, S.stationReadout({ cl: 18, beings: crowd }).rows.at(-1).value[0]], ["each", 3, { kind: "Human", hp: 30, max: 40, carried: ["Blaster Pistol"] }]);
const station = draw({ kind: "station", ship: "Security Desk", name: "Deck 3", level: "heavy", rows: S.stationReadout({ cl: 14, beings: crowd, alarm: 0 }).rows }, false).html;
eq("its card", [station.includes("Heavy Precision"), station.includes("Human ×2, Rodian"), station.includes("Astromech"), station.includes("Blaster Pistol")], [true, true, true, false]);
eq("sight for a crew of players: given, taken back, and a GM's own left alone", [S.sightChange({ manned: true, enabled: false }), S.sightChange({ manned: true, enabled: true }), S.sightChange({ manned: false, enabled: true, given: true }), S.sightChange({ manned: false, enabled: true, given: false }), S.sightChange({ manned: false, enabled: false, given: true })], ["on", null, "off", null, null]);
const X = await load("module/slicing.mjs"), desk = o => ({ able: Object.keys(X.COMMANDS), attitude: 3, doors: [], files: [], ...o });
eq("reading the sensors takes a Friendly computer and no check", [X.weigh("/sensors", desk()).mode, X.weigh("/sensors", desk()).check, X.weigh("/sensors", desk({ attitude: 2 })).say], ["read", undefined, "no"]);
eq("shutting them down: Helpful, and a Moderate check", [X.weigh("/sensors off", desk()).say, X.weigh("/sensors off", desk({ attitude: 4 })).dc, X.weigh("shut down the sensors", desk({ attitude: 4, able: ["sensors", "close"] })).mode], ["no", "moderate", "off"]);
eq("masking and false readings: Friendly, an order", [X.weigh("/sensors mask", desk()).mode, X.weigh("/sensors false", desk()).changes, X.weigh("/sensors mask", desk()).check, X.weigh("/sensors mask", desk({ operator: true })).check], ["mask", true, undefined, "order"]);
eq("off, they read nothing", [X.weigh("/sensors", desk({ sensorsOff: true })).say, X.weigh("/sensors on", desk({ attitude: 4, sensorsOff: true })).mode], ["none", "on"]);

eq("a station's card says what the map knows of the conditions, and leaves the rest to the GM", [draw({ kind: "station", ship: "Desk", name: "Deck", level: "medium", rows: S.stationReadout({ cl: 10, beings: crowd, conditions: { gravity: "zero", hazards: ["Gas Leak"] } }).rows }, false).html].map(h => [h.includes("Zero gravity"), h.includes("Active: Gas Leak"), h.includes("the GM says")]).flat(), [true, true, true]);
eq("a sweep's card says what was chosen for obstacles", [draw({ ...sweep, obstacles: -5 }, false).html.includes("Obstacles, as chosen: \u22125"), draw({ ...sweep, obstacles: 0 }, false).html.includes("no penalty chosen"), draw(sweep, false).html.includes("Obstacles")], [true, true, false]);
eq("sensor nodes: found on a Heroic check, cut on a Hard one", [SAGA.consoles.node.find, SAGA.consoles.node.cut, SAGA.consoles.node.device], ["heroic", "hard", true]);
console.log(`${pass} pass ${fail} fail`);
process.exit(fail ? 1 : 0);
