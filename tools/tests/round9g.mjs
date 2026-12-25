// Round 9 (G): where a maneuver takes a craft, percentages and jamming aboard, stealth at speed, work on a droid's programming, quirks repaired,
// and what the importer takes from a craft's notes into fields.
import { pathToFileURL } from "node:url"; import path from "node:path";
const sys = process.argv[2];
globalThis.foundry ??= { utils: {}, data: { fields: {} }, abstract: {} };
const at = f => import(pathToFileURL(path.join(sys, f)));
const F = await at("module/fleet.mjs"), V = await at("module/vehicle.mjs"), S = await at("module/scan.mjs"), DR = await at("module/droid.mjs"), { SAGA } = await at("module/config.mjs");
const N = await at("tools/authoring/vehicle-note-fields.mjs");
let bad = 0, n = 0; const eq = (name, got, want) => { n++; if ( JSON.stringify(got) !== JSON.stringify(want) ) { bad++; console.log("FAIL", name, JSON.stringify(got), "wanted", JSON.stringify(want)); } };
const sq = (i, j, w = 1, h = w) => ({ i, j, w, h }), keys = list => list.map(s => `${s.i},${s.j}`);

// Where a craft may come to rest.
const me = sq(3, 8, 4), them = sq(8, 8, 4);
eq("through: only beyond the other craft, on the line", keys(F.moveSpots("through", me, them, 12)), ["12,8", "13,8", "14,8", "15,8"]);
eq("through: too far to pass it", F.moveSpots("through", me, them, 8), []);
eq("toward: up to alongside", keys(F.moveSpots("toward", me, them, 16)), ["4,8"]);
eq("free: every square within reach but its own", F.moveSpots("free", sq(0, 0), null, 2).length, 24);
const past = F.moveSpots("past", sq(0, 0), sq(2, 0), 5);
eq("past: clear of the other craft, the way there crossing it", [past.some(s => (s.i === 3) && (s.j === 0)), past.some(s => (s.i === 2) && (s.j === 0)), past.some(s => (s.i === 0) && (s.j === 3))], [true, false, false]);
eq("the spot nearest the pointer", F.nearestSpot(F.moveSpots("through", me, them, 12), me, { i: 16.4, j: 10 }), { i: 14, j: 8 });
eq("nowhere to go", F.nearestSpot([], me, { i: 0, j: 0 }), null);

// Jammed fire control, and what fitted systems add by the hundred.
eq("fire control: never below +0, and a penalty stays a penalty", [V.fireControlInt(4, -6), V.fireControlInt(4, -2), V.fireControlInt(-1, -6), V.fireControlInt(3, 0)], [0, 2, -1, 3]);
const sysOf = (o, flags = {}) => ({ system: { stock: false, ...o }, flags });
eq("the best share counts, of what was fitted since and works", [V.bestPercent([sysOf({ hpPercent: 10 }), sysOf({ hpPercent: 30 }), sysOf({ hpPercent: 20 })], "hpPercent"), V.bestPercent([sysOf({ hpPercent: 20, stock: true })], "hpPercent"),
  V.bestPercent([sysOf({ hpPercent: 20 }, { "saga-edition": { out: true } })], "hpPercent"), V.bestPercent([], "speedPercent")], [30, 0, 0, 0]);
eq("so many per cent more, rounded down", [V.withPercent(150, 20), V.withPercent(16, 25), V.withPercent(12, 10), V.withPercent(7, 0)], [180, 20, 13, 7]);

// Sneaking a starship at speed.
eq("moved more than its speed, or twice it", [S.stealthParts({ size: "huge", dex: 2, moved: "over" }).bonus, S.stealthParts({ size: "huge", dex: 2, moved: "double" }).bonus, S.stealthParts({ size: "huge", dex: 2 }).bonus], [-13, -18, -8]);

// Droids: a quirk repaired, a memory loaded, levels erased.
eq("a quirk's repair", [DR.quirkRepair(24, 25), DR.quirkRepair(27, 25), DR.quirkRepair(35, 25)], ["failed", "back", "gone"]);
eq("the DC by chassis", [DR.transferDc(true, true), DR.transferDc(false, true), DR.transferDc(false, false)], [20, 25, 35]);
const cls = [{ id: "n", levels: 2 }, { id: "s", levels: 4 }], hist = ["n", "s", "s", "n", "s", "s"].map((classId, i) => ({ classId, i }));
eq("levels erased: the classes", DR.eraseLevels(cls, { s: 3 }).classes, [{ id: "n", levels: 2 }, { id: "s", levels: 1 }]);
eq("levels erased: the last of that class go from the history", DR.eraseLevels(cls, { s: 3 }, hist).history.map(e => e.i), [0, 1, 3]);
eq("no more than it has", DR.eraseLevels(cls, { n: 9 }).classes[0].levels, 0);
eq("a droid's work has its numbers", [SAGA.droidWork.reprogram.featPenalty, SAGA.droidWork.quirk.forGood, SAGA.droidWork.transfer.intDc], [-5, 10, 15]);

// What the importer takes from a craft's notes.
const craft = { name: "T", system: { size: "colossalCruiser", notes: "<p>Special actions: Battlefield Effects, Tactical Fire.</p><p>Attack options: Focused Fire (2x2 Squares), Harpoon Gun.</p><p>Weakness: Ion Vulnerability.</p><p>Gun: penetration 10.</p><p>Docking Gun: 2-square autofire character scale only.</p><p>Moves also: Immobile (Firing Mode).</p><p>Kept.</p>" },
  items: [{ name: "Gun", system: { category: "weapon" } }, { name: "Docking Gun", system: { category: "weapon" } }, { name: "Tactical Fire: X", system: { category: "tactic", aura: { starships: true } } }] };
N.noteFields(craft, { SAGA, find: () => null });
eq("fields from the notes", [craft.system.battlefield, craft.system.weakTo, craft.system.firingMode, craft.items[0].system.penetration, craft.items[1].system.scaleOnly], [true, ["ion"], true, 10, "character"]);
eq("and what is left in them", craft.system.notes, "<p>Attack options: Harpoon Gun.</p><p>Docking Gun: 2-square autofire.</p><p>Kept.</p>");
const again = JSON.stringify(craft); N.noteFields(craft, { SAGA, find: () => null });
eq("run again, nothing changes", JSON.stringify(craft), again);

console.log(bad ? `${bad} of ${n} failed` : `round 9 G: ${n} pass`);
if ( bad ) process.exitCode = 1;
