// Vehicle rules put right (fixr 5): fighting space by scale, where a dogfight starts and who is held fast, a missile's second pass, aid that is
// never one's own, a wall flown into, Focused Fire against one craft, systems for craft of some sizes, an attack judged again, a droid's socket.
// Run: node tools/tests/fixr5.mjs <system folder>
import { pathToFileURL } from "node:url"; import path from "node:path"; import fs from "node:fs";
const sys = process.argv[2] ?? ".";
globalThis.foundry ??= { utils: { escapeHTML: s => s, deepClone: o => structuredClone(o) }, abstract: {}, data: { fields: {} }, applications: { api: {} } };
globalThis.Hooks ??= { on() {}, once() {}, callAll() {} };
globalThis.CONST ??= { WALL_MOVEMENT_TYPES: { NONE: 0 }, WALL_DOOR_STATES: { OPEN: 1 } };
globalThis.game ??= { i18n: { localize: k => k, format: (k, d) => `${k} ${JSON.stringify(d)}`, has: () => false }, user: { isGM: false }, scenes: { get: () => null } };
const warned = []; globalThis.ui ??= { notifications: { warn: t => warned.push(t) } };
const known = new Map(); globalThis.fromUuidSync = id => known.get(id) ?? null;
const at = f => import(pathToFileURL(path.join(sys, f)));
const read = f => JSON.parse(fs.readFileSync(path.join(sys, "packs/_source", f + ".json"), "utf8"));
let bad = 0, n = 0; const eq = (name, got, want) => { n++; if ( JSON.stringify(got) !== JSON.stringify(want) ) { bad++; console.log("FAIL", name, JSON.stringify(got), "wanted", JSON.stringify(want)); } };
const V = await at("module/vehicle.mjs"), G = await at("module/gunnery.mjs"), C = await at("module/craftrules.mjs"), D = await at("module/dangers.mjs"), H = await at("module/hazards.mjs");

// 5.1 The space of the scale it is flown at.
eq("space", [{ scale: "character", space: { character: 4, starship: 1 } }, { scale: "starship", space: { character: 4, starship: 1 } }, { scale: "starship", space: { character: 3, starship: 0 } }].map(V.sideOf), [4, 1, 3]);
const craft = fs.readdirSync(path.join(sys, "packs/_source/vehicles")).filter(f => f.endsWith(".json")).map(f => read(`vehicles/${f.slice(0, -5)}`));
eq("every craft has it as a number", craft.filter(d => typeof d.system.space?.starship === "string").length, 0);

// 5.4, 5.6 Held fast.
const token = (state, size = "gargantuan", others = []) => { const t = { name: "X", actor: { type: "vehicle", system: { size, state } } }; t.parent = { tokens: [t, ...others.map(actor => ({ actor }))] }; return t; };
const big = { type: "vehicle", name: "Big", system: { size: "colossalFrigate", hp: { value: 9 } } }, small = { type: "vehicle", name: "Small", system: { size: "huge", hp: { value: 9 } } }, dead = { type: "vehicle", name: "Gone", system: { size: "huge", hp: { value: 0 } } };
known.set("big", big); known.set("small", small); known.set("dead", dead);
const why = t => C.heldFast(t).split(" ")[0];
eq("held by a larger craft, not by a smaller", [why(token({ heldBy: "big" }, "gargantuan", [big])), why(token({ heldBy: "small" }, "gargantuan", [small])), why(token({}))], ["SAGA.Vehicle.blocked.held", "", ""]);
eq("in a dogfight, with one that can still fly", [why(token({ dogfight: true, dogfightWith: "small" }, "huge", [small])), why(token({ dogfight: true, dogfightWith: "dead" }, "huge", [dead])), why(token({ dogfight: true, dogfightWith: "small" }, "huge"))], ["SAGA.Vehicle.blocked.dogfightMove", "", ""]);

// 5.12 Aid is for somebody else.
eq("nobody's own aid", [V.aidFor({ attack: 2, from: { a: { value: 2, dice: 1 } } }, "a"), V.aidFor({ attack: 2, dice: 1, from: { a: { value: 2, dice: 1 } } }, "b"), V.aidFor({ attack: 4, from: { a: { value: 2 }, b: { value: 2 } } }, "b"), V.aidFor(null, "a"), V.aidFor({ attack: 2 }, "a")],
  [null, { attack: 2, dice: 1 }, { attack: 2, dice: 0 }, null, { attack: 2 }]);
const ship = (crew, seats) => ({ system: { crew, stations: Array(seats).fill({}) } });
eq("who gives and who fires", [V.aiderOf(ship(1, 1), { actor: { id: "a" } }, { id: "s" }), V.aiderOf(ship(1, 2), {}, { id: "s" }), V.aiderOf(ship(9, 2), {}, { id: "s" }), V.aiderOf(ship(9, 2), {}, { id: "s" }, true)], ["a", "seat-s", "crew", ""]);

// 5.16 A wall flown into: what the squares keep of it, and the hazard's own fields.
const wall = read("hazards/enclosed-terrain").system;
eq("the wall", [D.groundFrom([{ ...wall, crashName: "Wall" }]).crash, D.groundFrom([]).crash, wall.damage, wall.aboard, wall.aboardLess], [{ by: 5, hazard: "Wall" }, null, "20d6", "full", true]);

// 5.23 Systems for craft of some sizes.
const system = f => read(`vehicle-systems/${f}`).system, fits = (f, size) => !C.misfit(system(f), size, f);
eq("sizes", [fits("turbolaser-heavy", "gargantuan"), fits("turbolaser-heavy", "colossalFrigate"), fits("maneuvering-jets-6", "gargantuan"), fits("maneuvering-jets-6", "colossal"), fits("starship-shields-sr-150", "colossalFrigate"), fits("starship-armor-1", "huge")], [false, true, true, false, false, true]);

// 5.24 Judged again by a Reflex Defense that went up.
const hit = { total: 23, natural: 12, defense: 19 };
eq("outflown", [G.outflown(hit, 13), G.outflown(hit, 4), G.outflown(hit, 5), G.outflown({ ...hit, natural: 20 }, 13), G.outflown({ ...hit, share: "full" }, 13), G.outflown(hit, 0)], [{ defense: 32, share: "none" }, null, { defense: 24, share: "none" }, null, { defense: 32, share: "half" }, null]);

// A droid's socket is the craft's; a mine's way of being laid is settled as it is laid.
const droid = { uuid: "d", itemTypes: { droidSystem: [] }, system: { hasDroidSystems: true } }, seats = (socket, actor = "d") => ({ system: { stations: [{ role: "copilot", socket, actor }] } });
eq("socket", [C.inSocket(seats(true), droid), C.inSocket(seats(false), droid), C.inSocket(seats(true, "e"), droid), C.inSocket(seats(true), { ...droid, system: {} })], [true, false, false, false]);
eq("craft with one", craft.filter(d => d.system.stations?.some(s => s.socket)).length > 20, true);
const mine = read("mines/hx2-antipersonnel-mine").system;
eq("a mine dropped", mine.variants.map(v => [H.variantOf(mine, v).attack, H.variantOf(mine, v).variants.length, v.action]), [[0, 0, "swift"], [0, 0, "standard"]]);

console.log(`${n - bad} pass ${bad} fail`); process.exit(bad ? 1 : 0);
