// Explosives, cameras, tripwires, trap rooms: the pure parts. node tools/tests/dng.mjs
import path from "node:path"; import { pathToFileURL } from "node:url";
class V2 {} ; class Any {}
globalThis.CONST = { GRID_SNAPPING_MODES: {}, WALL_DOOR_TYPES: {}, WALL_DOOR_STATES: {} };
globalThis.foundry = { utils: { deepClone: structuredClone }, data: { fields: {} }, abstract: {}, applications: { api: { ApplicationV2: V2, DialogV2: V2 }, ux: {} }, documents: {}, dice: {} }; globalThis.Hooks = { on() {}, once() {} };
const root = path.resolve("."), load = f => import(pathToFileURL(path.join(root, "module", f)));
const x = await load("explosives.mjs"), d = await load("dangers.mjs"), w = await load("walls.mjs");
let bad = 0, n = 0; const eq = (name, got, want) => { n++; if ( JSON.stringify(got) !== JSON.stringify(want) ) { bad++; console.log("FAIL", name, JSON.stringify(got), "wanted", JSON.stringify(want)); } };
eq("harder to disarm, harder to set", [15, 20, 30].map(x.setDcFor), [10, 15, 25]);
eq("setting", [x.setResult(10, 10), x.setResult(9, 10), x.setResult(1, 10), x.setResult(0, 10), x.setResult(0, 10, true)], ["armed", "loose", "loose", "boom", "loose"]);
eq("disarming", [x.disarmResult(15, 15), x.disarmResult(11, 15), x.disarmResult(10, 15)], ["loose", "armed", "boom"]);
eq("placing", [14, 15, 25, 35].map(x.placement), [{ times: 1, ignoreDR: false }, { times: 1, ignoreDR: true }, { times: 2, ignoreDR: true }, { times: 3, ignoreDR: true }]);
eq("beside", [x.squaresTo({ x: 100, y: 100, w: 100, h: 100 }, { x: 200, y: 200 }, 100), x.squaresTo({ x: 100, y: 100, w: 100, h: 100 }, { x: 300, y: 100 }, 100), x.squaresTo({ x: 100, y: 100, w: 100, h: 100 }, { x: 301, y: 100 }, 100)], [0, 1, 2]);
eq("rows", x.rowsOf([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 300, y: 0 }, { x: 0, y: 100 }], 100).map(r => [r.x, r.y, r.width]), [[0, 0, 200], [300, 0, 100], [0, 100, 100]]);
eq("crossing", [d.crosses({ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }, { x: 10, y: 0 }), d.crosses({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 5 }, { x: 10, y: 5 })], [true, false]);
eq("a camera's view", [d.inView({ x: 0, y: 0 }, 90, 90, 600, { x: 0, y: 500 }), d.inView({ x: 0, y: 0 }, 90, 90, 600, { x: 500, y: 100 }), d.inView({ x: 0, y: 0 }, 90, 90, 600, { x: 0, y: 700 }), d.inView({ x: 0, y: 0 }, 0, 90, 600, { x: 300, y: -200 })], [true, false, false, true]);
eq("in the doorway", [d.through({ x: 0, y: 0, w: 100, h: 100 }, [50, 0, 50, 100]), d.through({ x: 0, y: 0, w: 100, h: 100 }, [100, 0, 100, 100]), d.through({ x: 0, y: 0, w: 200, h: 200 }, [100, 0, 100, 100])], [true, false, true]);
const h = { cl: 8, scales: true, attack: 10, damage: "3d8", skills: [{ skill: "climb", dc: 28 }, { skill: "acrobatics", dc: 20 }] };
eq("at another level", (({ attack, damage, skills }) => [attack, damage, skills.map(s => s.dc)])(d.atLevel(h, 12)), [14, "3d8 + 2", [31, 20]]);
eq("not one of a station's", d.atLevel({ ...h, scales: false }, 12).attack, 10);
const wall = (c, kind = "permacrete", door = 0) => ({ c, door, flags: { "saga-edition": { wall: { kind } } } }), walls = [wall([0, 0, 500, 0]), wall([500, 0, 500, 500]), wall([500, 500, 900, 500]), wall([0, 0, 0, 300], "hull"), wall([2000, 0, 2500, 0])];
eq("one structure, drawn in pieces", [...w.structureAt(walls, { x: 100, y: 0 }, 75)].map(q => walls.indexOf(q)).sort(), [0, 1, 2]);
eq("a wide blast reaches every stretch in it, and no other", w.stretchesIn(wall([0, 0, 2000, 0]), { kind: "burst", radius: 4, centre: { x: 1000, y: 0 } }, 100).map(s => s.i), [6, 7, 8, 9, 10, 11, 12, 13]);
eq("past the threshold", [w.hitStretch({ dr: 10, hp: 150, threshold: 30 }, {}, 20).steps, w.hitStretch({ dr: 10, hp: 150, threshold: 30 }, {}, 20, false, 0, true).steps], [0, 1]);
// A trap room's hazard that comes every so many rounds (an incinerator's flare, every fifth).
eq("a flare: with its rounds only", [["enter", 0], ["start", 0], ["round", 4], ["round", 5], ["round", 10], ["round", 0]].map(([when, r]) => d.strikesNow({ everyRounds: 5 }, when, r)), [false, false, false, true, true, false]);
eq("the others: by where they are set to strike, never with the round", [["", "enter"], ["", "start"], ["enter", "start"], ["start", "start"], ["", "round"]].map(([inZone, when]) => d.strikesNow({ inZone }, when, 5)), [true, true, false, true, false]);
// A heat sensor: five living beings or fewer are too few; each one more is one chance in ten more (Galaxy at War).
eq("a heat sensor", [[5, 1], [6, 1], [6, 2], [7, 2], [9, 5], [15, 10]].map(([count, roll]) => d.heatTrips(count, roll)), [false, true, false, true, false, true]);
// A surge: what a hazard of the station deals, 10 + half its challenge level.
eq("a surge", [1, 8, 9, 20].map(cl => d.surgeDamage(cl)), [10, 14, 14, 20]);
console.log(bad ? `${bad} failed` : `${n} passed`); process.exit(bad ? 1 : 0);
