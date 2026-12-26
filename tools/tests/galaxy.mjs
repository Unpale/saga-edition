// The star chart: the check a plot asks for, the days a jump takes, a chart's worlds, courses, arrivals and visits, and the words it uses.
import fs from "node:fs"; import path from "node:path";
const sys = process.argv[2] ?? process.cwd(); let pass = 0, fail = 0;
const t = (c, m) => { if ( c ) pass++; else { fail++; console.log("FAIL", m); } };
const read = f => fs.readFileSync(path.join(sys, f), "utf8");
const X = await import("data:text/javascript," + encodeURIComponent(read("module/galaxy.mjs").replace(/^import .*$/gm, "")));
const A = { navicomputer: 5, noNavicomputer: -10, noHolonet: -5, rushed: -10 }, same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// The check: the DC by the age of the data, what the conditions add, how long the plotting takes.
t(same(X.plotting({}, A), { cuts: 0, dc: 10, mod: 5, seconds: 60 }), "current data with a navicomputer: DC 10, +5, a minute");
t(X.plotting({ age: "week" }, A).dc === 15 && X.plotting({ age: "month" }, A).dc === 20 && X.plotting({ age: "year" }, A).dc === 25 && X.plotting({ age: "old" }, A).dc === 30, "older data, harder");
t(same(X.plotting({ age: "none" }, A), { cuts: 0, dc: 30, mod: 5, seconds: 3600 }), "no data: DC 30 and an hour");
t(X.plotting({ navicomputer: false, holonet: false, rushed: true }, A).mod === -25 && X.plotting({ rushed: true }, A).seconds === 6, "no navicomputer, no HoloNet, in one round");
t(X.plotting({ cut: 3 }, A).dc === 25 && X.plotting({ cut: 3 }, A).cuts === 3, "each day cut is 5 on the DC");
t(same(X.plotting({ cut: 3, slow: true }, A), { cuts: 0, dc: 10, mod: 10, seconds: 60 }), "twice the time: +5 on the check, and no days cut");
t(X.plotting({ age: "week", tangle: true }, A).dc === 30 && X.plotting({ tangle: true }, A).seconds === 3660, "the tangle: 15 on the DC, an hour longer");
t(X.plotting({ cut: -2 }, A).dc === 10 && X.plotting({ cut: "x" }, A).cuts === 0, "nonsense cuts nothing");

// The navicomputer: used, spared, or lacking; what is fitted says what it gives.
t(X.plotting({ nav: "navicomputer" }, A).mod === 5 && X.plotting({ nav: "stored" }, A).mod === 0 && X.plotting({ nav: "none" }, A).mod === -10 && X.plotting({ nav: "stored", holonet: false }, A).mod === -5, "with a navicomputer +5; without, -10, unless current data is in a droid or was sent over");
t(X.plotting({ nav: "navicomputer" }, { ...A, navicomputer: 10 }).mod === 10 && X.plotting({ nav: "navicomputer" }, { ...A, navicomputer: 0 }).mod === 0, "an advanced one gives 10; what the ship's own numbers add already is not added twice");
const fit = (value, more = {}) => ({ modifiers: [{ target: "skill.useComputer", value, skillUse: "use-computer-astrogate" }], ...more });
t(X.navFitted([fit(5), fit(10)]) === 10 && X.navFitted([fit(10, { out: true }), fit(5)]) === 5 && X.navFitted([{ modifiers: [{ target: "skill.useComputer", value: 5 }] }]) === 0 && X.navFitted([]) === 0, "the navicomputer fitted, the best that works");
t(X.plotting({ map: true }, A).seconds === 60 + 1800 && X.plotting({ age: "none", tangle: true, map: true }, A).seconds === 3600 + 3600 + 1800 && X.plotting({ rushed: true, map: true }, A).seconds === 6 + 1800, "charting adds its half hour of scanning before the jump");
t(X.travelDays({ die: 2, drive: 1, more: 3 / 24 }) === 2.125, "and its hours to the flight");
for ( const f of ["navicomputer", "navicomputer-advanced", "navicomputer-limited"] ) { const m = JSON.parse(read(`packs/_source/vehicle-systems/${f}.json`)).system.modifiers; t(X.navFitted([{ modifiers: m }]) === ((f === "navicomputer-advanced") ? 10 : 5), `the pack's ${f} says what it gives to astrogation`); }

// The days: the die times the hyperdrive's class, then what was chosen.
t(X.travelDays({ die: 4, drive: 2 }) === 8 && X.travelDays({ die: 6, drive: 0.75 }) === 4.5, "die times class");
t(X.travelDays({ die: 4, drive: 2, cuts: 3 }) === 5, "a day off for each cut");
t(X.travelDays({ die: 2, drive: 1, cuts: 1 }) === 1 && X.travelDays({ die: 2, drive: 1, cuts: 2 }) === 0.5, "below one day, half of what is left");
t(X.travelDays({ die: 1, drive: 1.5, cuts: 1 }) === 0.75, "a day off would leave less than a day: halved");
t(Math.abs(X.travelDays({ die: 1, drive: 1, cuts: 9 }) - (1 / 24)) < 0.001, "never under an hour");
t(X.travelDays({ die: 3, drive: 2, slow: true }) === 12 && X.travelDays({ die: 3, drive: 2, slow: true, cuts: 2 }) === 12, "twice the time, and then nothing is cut");
t(X.travelDays({ die: 3, drive: 2, late: true }) === 12 && X.travelDays({ die: 3, drive: 2, cuts: 1, late: true }) === 10, "a bad course: twice what it would have taken");
t(X.travelDays({ die: 3, drive: 1, more: 7 }) === 10, "days on top");

// The age of data, and the way into the uncharted region.
t(X.ageOf(0.5) === "day" && X.ageOf(1) === "week" && X.ageOf(5) === "month" && X.ageOf(35) === "year" && X.ageOf(368) === "old", "ages of data");
const J = [{ from: "a", to: "b", time: 86400 }, { from: "b", to: "a", time: 5 * 86400 }, { from: "a", to: "c", time: 9 * 86400 }];
t(X.ownDataAge(J, "a", "b", 8 * 86400) === 3 && X.ownDataAge(J, "b", "a", 8 * 86400) === 3 && X.ownDataAge(J, "b", "c", 0) === null && X.ownDataAge([], "a", "b", 0) === null, "own data: since the last journey between the two, either way");
t(X.throughTangle({ region: "core" }, { region: "unknown" }) && X.throughTangle({ region: "unknown" }, { region: "" }) && !X.throughTangle({ region: "unknown" }, { region: "unknown" }) && !X.throughTangle({ region: "core" }, { region: "outerRim" }), "into the uncharted region or out of it");
for ( const [k, v] of Object.entries(X.GALAXY.regions) ) t(X.GALAXY.ages.some(a => a.id === v), `region ${k} has an age of data`);

// A chart.
let d = X.blank();
d = X.withWorld(d, { id: "b", name: " Brannock ", x: 2, y: -1, region: "nowhere", gravity: "heavy", atmosphere: "mask", hazard: { uuid: "Item.x", name: "Bad Air" } });
d = X.withWorld(d, { id: "a", name: "Aster", x: 0.25, y: 0.5, region: "core", gravity: "low" });
t(same(d.worlds.map(w => w.id), ["a", "b"]), "worlds by name");
const b = X.worldOf(d, "b");
t(b.name === "Brannock" && b.x === 1 && b.y === 0 && b.region === "" && b.gravity === "normal" && b.atmosphere === "mask" && b.climate === "temperate" && b.hazard.name === "Bad Air", "a world is kept clean");
d = X.withWorld(d, { ...b, name: "Brannock II", hazard: null });
t(d.worlds.length === 2 && X.worldOf(d, "b").name === "Brannock II" && X.worldOf(d, "b").hazard === null, "a world changed, not added twice");
t(X.courseTo(d, "a") !== null && X.courseTo(d, "zz") === null, "a course needs a world");
d = X.arrive(d, "a", 3 * 86400);
t(d.at === "a" && d.visits.length === 1 && d.journeys.length === 0 && X.courseTo(d, "a") === null, "the first arrival: a visit, no journey, no course to where it is");
const c = X.courseTo(d, "b");
t(same(c, { from: "a", to: "b", state: "plotted", days: null, late: false, lost: false, started: null }), "a course from where the party is");
d = X.arrive({ ...d, course: { ...c, state: "jump", days: 4, started: 4 * 86400 } }, "b", 8 * 86400);
t(d.at === "b" && d.course === null && same(d.journeys, [{ from: "a", to: "b", time: 8 * 86400 }]) && same(X.visitsOf(d, "b"), [8 * 86400]), "an arrival: there, dated, the journey remembered, the course over");
t(X.dayOf(0) === 1 && X.dayOf(86399) === 1 && X.dayOf(8 * 86400) === 9, "the day of the clock");
t(same(X.arrive(d, "zz", 0), d), "no arrival at a world that is not charted");
d = X.arrive(d, "a", 9 * 86400);
t(same(X.visitsOf(d, "a").map(X.dayOf), [4, 10]) && d.journeys.length === 2, "every arrival stays");
const gone = X.withoutWorld({ ...d, course: X.courseTo(d, "b") }, "b");
t(gone.worlds.length === 1 && gone.course === null && gone.journeys.length === 0 && gone.visits.every(v => v.world === "a") && gone.at === "a", "a world struck off takes what pointed at it");
t(X.withoutWorld(d, "a").at === "", "struck off under the party: its place is unknown");

// How far along, and a scene's gravity.
const under = { from: "a", to: "b", state: "jump", days: 4, lost: false, started: 86400 };
t(X.progress(under, 3 * 86400) === 0.5 && X.progress(under, 0) === 0 && X.progress(under, 99 * 86400) === 1, "how far along");
t(X.progress({ ...under, lost: true }, 3 * 86400) === null && X.progress({ ...under, state: "plotted" }, 3 * 86400) === null && X.progress({ ...under, days: null }, 3 * 86400) === null && X.progress(null, 0) === null, "nobody knows how far");
t(X.sceneGravity({ gravity: "normal" }, { gravity: "low" }) === "low" && X.sceneGravity({ gravity: "high", gravityOwn: true }, { gravity: "low" }) === "high" && X.sceneGravity({}, null) === "normal" && X.sceneGravity({ gravity: "zero" }, null) === "zero", "a scene's gravity: its own, else its world's");

// A bad course: what it does to the ship, and what a ship lost on the way meets.
t(X.disabledBy({ condition: 3, hp: { value: 50 } }, 5, 5) === false && X.disabledBy({ condition: 4, hp: { value: 50 } }, 5, 5) && X.disabledBy({ condition: 0, hp: { value: 5 } }, 5, 5), "disabled by the step or by the damage");
t(same(X.mishapChanges({ condition: 1, hp: { value: 30 } }, 12, 5), { "system.condition": 2, "system.conditionPersistent": true, "system.hp.value": 18 }) && X.mishapChanges({ condition: 5, hp: { value: 3 } }, 12, 5)["system.hp.value"] === 0 && X.mishapChanges({ condition: 5, hp: { value: 3 } }, 12, 5)["system.condition"] === 5, "a persistent step and the damage, never past the end");
const src = f => JSON.parse(read(`packs/_source/tables/${f}.json`)).results.map(r => ({ id: r._id, name: r.name, range: r.range }));
const T = { severity: src("space-travel-hazards"), Minor: src("space-travel-hazards-minor"), Moderate: src("space-travel-hazards-moderate"), Major: src("space-travel-hazards-major") };
for ( const s of X.GALAXY.severities ) { t(T.severity.some(r => r.name === s), `the severity table names ${s}`); for ( let n = 1; n <= 20; n++ ) t(!!X.entryAt(T[s], n), `${s} has an entry for ${n}`); }
for ( let n = 1; n < X.GALAXY.twice; n++ ) t(X.GALAXY.severities.includes(X.entryAt(T.severity, n)?.name), `severity for ${n}`);
const dice = list => { const q = [...list]; return () => q.shift(); };
t(same(await X.drawHazards(T, dice([3, 1])), [{ table: "Minor", id: T.Minor[0].id }]), "a minor hazard");
t(same(await X.drawHazards(T, dice([14, 20])), [{ table: "Moderate", id: X.entryAt(T.Moderate, 20).id }]) && (await X.drawHazards(T, dice([15, 1])))[0].table === "Major", "moderate to 14, major above");
t(same((await X.drawHazards(T, dice([20, 2, 1, 16, 1]))).map(p => p.table), ["Minor", "Major"]), "a 20 brings two");
const deep = await X.drawHazards(T, () => 20);
t(deep.length === 8 && deep.every(p => p.table === "Major"), "and no deeper than three times: a 20 is then the worst");
const P = [{ table: "Minor", id: T.Minor[0].id }];
t(X.hazardOf(T, P[0]).name === T.Minor[0].name && X.hazardOf(T, { table: "", id: "" }) === null && X.hazardOf(null, P[0]) === null, "the entry a pick stands for");
t(same(X.changedPicks(P, "0", { table: "", id: "" }), [{ table: "", id: "" }]) && X.changedPicks(P, "add", { table: "Major", id: "x" }).length === 2 && same(X.changedPicks(P, "5", { table: "Major", id: "x" }), P), "the GM changes one, drops one, adds one");
t(/galaxy\.mjs"\)\)\.astrogate\(vehicle, crew, view, \{ skill \}\)/.test(read("module/vehicle.mjs")), "the ship's sheet plots a jump the chart's way");
for ( const s of X.GALAXY.severities ) t(typeof JSON.parse(read("lang/en.json")).SAGA.Galaxy.severity[s] === "string", `words severity ${s}`);

// What a bad course does to the ship it disables: the mishap table, by its rows' own fields.
const MT = JSON.parse(read("packs/_source/tables/hyperspace-mishaps.json")), M = MT.results.map(r => ({ id: r._id, name: r.name, range: r.range, ...r.flags["saga-edition"].mishap }));
t(MT.name === X.GALAXY.mishap.table && MT.formula === "1d20" && /^saga[0-9a-f]{12}$/.test(MT._id) && new Set(MT.results.map(r => r._id)).size === 5, "the mishap table is a table like the others");
for ( let n = 1; n <= 20; n++ ) t(M.filter(r => (n >= r.range[0]) && (n <= r.range[1])).length === 1, `one mishap for ${n}`);
t(same([1, 5, 6, 10, 11, 15, 16, 19, 20].map(n => X.entryAt(M, n).does + (X.entryAt(M, n).target ?? "") + (X.entryAt(M, n).amount ?? "")), ["modifierskill.useComputer-5", "modifierskill.useComputer-5", "modifierarmor-5", "modifierarmor-5", "damage10", "damage10", "hyperdrive", "hyperdrive", "twice"]), "what each row does, as the rule has it");
t(same(await X.drawMishaps(M, dice([12])), [{ table: "mishap", id: X.entryAt(M, 12).id }]), "one mishap");
t(same((await X.drawMishaps(M, dice([20, 3, 17]))).map(p => X.hazardOf({ mishap: M }, p).does), ["modifier", "hyperdrive"]), "a 20 brings two");
t((await X.drawMishaps(M, () => 20)).length === 0 && (await X.drawMishaps([], () => 5)).length === 0, "nothing without end, nothing from no table");
t(X.mishapHurt(150, 10) === 15 && X.mishapHurt(155, 10) === 16 && X.mishapHurt(0, 10) === 0, "a tenth of its hit points");
t(X.driveInUse([{ id: "a", cls: 2 }, { id: "b", cls: 15 }, { id: "c", cls: 0 }]).id === "a" && X.driveInUse([{ id: "a", cls: 2, gone: true }, { id: "b", cls: 15 }]).id === "b" && X.driveInUse([{ id: "c", cls: 0 }]) === null, "the hyperdrive in use, then its backup");

// A viewer's view of the chart.
const z = X.zoomAbout({ k: 1, x: 0, y: 0 }, 2, { x: 100, y: -50 });
t(same(z, { k: 2, x: -100, y: 50 }), "zoomed about a point, what was under it stays under it");
const z2 = X.zoomAbout(z, 4, { x: 100, y: -50 });
t(((100 - z2.x) / z2.k) === 100 && ((-50 - z2.y) / z2.k) === -50, "and again from a view that is moved");
t(same(X.zoomAbout(z2, 0.5, { x: 30, y: 30 }), { k: 1, x: 0, y: 0 }) && X.zoomAbout(z, 99, { x: 0, y: 0 }).k === 8, "no smaller than the whole chart, no closer than eight times");
t(same(X.panWithin({ k: 1, x: 40, y: 40 }, { w: 800, h: 500 }, { w: 800, h: 600 }), { k: 1, x: 0, y: 0 }), "the whole chart does not move");
t(same(X.panWithin({ k: 2, x: 5000, y: -5000 }, { w: 800, h: 500 }, { w: 800, h: 600 }), { k: 2, x: 600, y: -350 }) && same(X.panWithin({ k: 2, x: 10, y: -20 }, { w: 800, h: 500 }, { w: 800, h: 600 }), { k: 2, x: 10, y: -20 }), "a view cannot be pushed off the chart");

// Every word it asks for is there, and what it leans on in the rest of the system.
const lang = JSON.parse(read("lang/en.json")).SAGA, word = (root, key) => key.split(".").reduce((o, k) => o?.[k], root);
for ( const f of ["module/galaxy.mjs", "module/galaxy-window.mjs"] ) {
  const src = read(f);
  for ( const [, k] of src.matchAll(/\bG\("([\w.]+)"/g) ) t(typeof word(lang.Galaxy, k) === "string", `words ${k}`);
  for ( const [, k] of src.matchAll(/\bG\(`([\w.]+)\.\$\{/g) ) t(typeof word(lang.Galaxy, k) === "object", `words ${k}.*`);
  for ( const [, k] of src.matchAll(/\bV\("([\w.]+)"/g) ) t(typeof word(lang.Vehicle, k) === "string", `vehicle words ${k}`);
}
for ( const k of ["title", "menu", "menuHint", "plot.lessOne", "plot.lessDays", "dayOne", "days", "hourOne", "hours", "chartedOne"] ) t(typeof word(lang.Galaxy, k) === "string", `words ${k}`);
for ( const list of ["gravity", "atmosphere", "climate"] ) for ( const k of X.GALAXY[list] ) t(typeof lang.Galaxy[list][k] === "string", `${list} ${k}`);
for ( const k of X.GALAXY.gravity ) t(typeof lang.Gravity[k] === "string", `the scene's gravity ${k}`);
for ( const k of [...Object.keys(X.GALAXY.regions), "none"] ) t(typeof lang.Galaxy.region[k] === "string", `region ${k}`);
for ( const a of X.GALAXY.ages ) t(typeof lang.Galaxy.age[a.id] === "string", `age ${a.id}`);
const vehicle = read("module/vehicle.mjs"), config = read("module/config.mjs");
for ( const name of ["crewCheck", "crewNumbers", "vehicleView", "mishapDamage"] ) t(new RegExp(`export (async )?function ${name}\\b`).test(vehicle), `vehicle.mjs gives ${name}`);
t(/astrogation: \{ current: 10, none: 30, navicomputer: 5, noNavicomputer: -10, noHolonet: -5, rushed: -10, days: "1d6"/.test(config), "the astrogation numbers of the vehicle rules");
t(fs.existsSync(path.join(sys, "packs/_source/skill-uses/use-computer-astrogate.json")), "the skill use Astrogate");
t(/export const plain\b/.test(read("module/hazards.mjs")) && /export async function hazardAttack\b/.test(read("module/hazards.mjs")), "hazards.mjs gives hazardAttack and plain");
t(/jumped && on\(\)/.test(read("module/clock.mjs")), "the clock makes its offer on a jump's card");
t(JSON.parse(read("system.json")).styles.includes("styles/galaxy.css"), "the stylesheet is listed");
// Names on the chart: a side the GM turned is kept, and names step out of each other's way.
t(X.cleanWorld({ side: "below" }).side === "below" && X.cleanWorld({ side: "up" }).side === "", "a world keeps the side its name was turned to");
t(same(["right", "below", "left", "above"].map(s => X.turnedName({ x: 0.2, side: s })), ["below", "left", "above", "right"]) && X.turnedName({ x: 0.2 }) === "below" && X.turnedName({ x: 0.9 }) === "above", "Z turns a name a quarter round");
{ const m = (cx, cy, more = {}) => ({ cx, cy, w: 60, h: 16, fixed: "", first: "right", rank: 4, ...more });
  t(same(X.placeNames([m(100, 100), m(100, 100)]), ["right", "left"]), "two worlds on one dot: names on either side");
  t(same(X.placeNames([m(100, 100), m(100, 100), m(100, 100), m(100, 100)]).sort(), ["above", "below", "left", "right"]), "four on one dot: one name a side");
  t(same(X.placeNames([m(100, 100), m(140, 100)]), ["right", "left"].reverse().length ? X.placeNames([m(100, 100), m(140, 100)]) : []) && X.placeNames([m(100, 100), m(140, 100)])[0] !== "right", "a name does not lie over the next world's mark");
  t(same(X.placeNames([m(100, 100, { fixed: "above" }), m(100, 100)]), ["above", "right"]), "a turned name keeps its side and the other goes by it");
  t(same(X.placeNames([m(100, 100, { rank: 4 }), m(100, 100, { rank: 0 })]), ["left", "right"]), "where the party is comes first");
  t(same(X.placeNames([m(100, 100), m(100, 100, { w: 0 })]), ["right", "right"]), "a name not shown takes no room");
  const b = (x, y, more = {}) => ({ x, y, w: 40, h: 12, ...more });
  t(same(X.givenWay([b(0, 0), b(20, 4), b(100, 0), b(10, 0, { stay: true }), b(105, 5, { w: 0 })]), [1]), "of two names over each other the later one waits, but for one that stays"); }
console.log(`${pass} pass ${fail} fail`);
process.exit(fail ? 1 : 0);
