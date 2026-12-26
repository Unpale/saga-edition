// Round 11 (C): what the squares of a trap room do to a craft (cover, protrusions, weapons that fail inside an event horizon); mines fastened to
// something and mines linked together; the Arctic trait. Run: node tools/tests/round11c.mjs <system folder>
import { pathToFileURL } from "node:url"; import path from "node:path"; import fs from "node:fs";
const sys = process.argv[2] ?? ".";
globalThis.foundry ??= { utils: { escapeHTML: s => s, deepClone: o => structuredClone(o) }, abstract: {}, data: { fields: {} }, applications: { api: {} } };
globalThis.Hooks ??= { on() {}, once() {}, callAll() {} };
globalThis.CONST ??= { WALL_MOVEMENT_TYPES: { NONE: 0 }, WALL_DOOR_STATES: { OPEN: 1 } };
globalThis.game ??= { i18n: { localize: k => k, format: k => k, has: () => false } };
const at = f => import(pathToFileURL(path.join(sys, f)));
const read = f => JSON.parse(fs.readFileSync(path.join(sys, "packs/_source", f + ".json"), "utf8"));
let bad = 0, n = 0; const eq = (name, got, want) => { n++; if ( JSON.stringify(got) !== JSON.stringify(want) ) { bad++; console.log("FAIL", name, JSON.stringify(got), "wanted", JSON.stringify(want)); } };

const C = await at("module/cover.mjs"), D = await at("module/dangers.mjs"), G = await at("module/gunnery.mjs"), X = await at("module/explosives.mjs");

// Squares that give cover: a room over columns 4 to 6, rows 0 to 9.
const g = 100, room = (o = {}) => ({ levels: new Set(), flags: { "saga-edition": { danger: { on: true, ground: { cover: true }, ...o } } }, testPoint: p => (p.x > 400) && (p.x < 700) && (p.y > 0) && (p.y < 1000) });
const scene = r => ({ grid: { size: g }, walls: [], tokens: [], regions: r ? [r] : [] }), tok = (s, i, j) => ({ parent: s, x: i * g, y: j * g, width: 1, height: 1, elevation: 0 });
const level = (r, a, b) => { const s = scene(r); return C.terrainCover(tok(s, ...a), tok(s, ...b)); };
eq("through the room", level(room(), [1, 2], [9, 2]), { level: "cover", reasons: ["terrain"], adjacent: false });
eq("into it", level(room(), [1, 2], [5, 2]).level, "cover");
eq("out of its last square: neither into nor through", level(room(), [6, 2], [9, 2]).level, "none");
eq("out of its middle, through the next one", level(room(), [5, 2], [9, 2]).level, "cover");
eq("past it", level(room(), [1, 12], [9, 12]).level, "none");
eq("side by side inside", level(room(), [5, 2], [6, 2]).level, "none");
eq("switched off, or a room that gives none", [level(room({ on: false }), [1, 2], [9, 2]).level, level(room({ ground: { rough: true } }), [1, 2], [9, 2]).level, level(null, [1, 2], [9, 2]).level], ["none", "none", "none"]);
{ const s = scene(room()); eq("creatures get it as well", C.coverForTokens(tok(s, 1, 2), tok(s, 9, 2)).reasons, ["terrain"]); eq("and from the middle of a burst", C.coverFromPoint({ x: 100, y: 250 }, tok(s, 9, 2)).level, "cover"); }

// What hazards make of a room's ground.
const sysOf = f => read(f).system, dense = sysOf("hazards/space-objects-dense"), hole = sysOf("hazards/black-hole"), trench = sysOf("hazards/enclosed-terrain");
eq("plain ground", D.groundFrom([]), { rough: false, with: 0, against: 0, cover: false, pilotDc: 0, crash: null, out: [], worse: [], worseBy: 0 });
eq("the three kinds of space objects", ["dense", "moderate", "sparse"].map(k => { const x = D.groundFrom([sysOf(`hazards/space-objects-${k}`)]); return [x.rough, x.cover]; }), [[true, true], [true, true], [true, true]]);
eq("protrusions", D.groundFrom([trench, dense]).pilotDc, 5);
// Weapons inside it: by their kind, and what homes in is a missile.
const inside = { name: "Hole", ...D.groundFrom([hole]) }, W = (weaponKind, guided = false) => { const r = G.inGround({ weaponKind, guided }, [inside]); return [r.out, r.less]; };
eq("missiles do nothing, lasers -20, ion cannons as ever", [W("missile"), W("", true), W("laserCannon"), W("turbolaser"), W("lightTurbolaser"), W("ionCannon"), W("blasterCannon"), W("")], [["Hole", 0], ["Hole", 0], ["", -20], ["", -20], ["", -20], ["", 0], ["", 0], ["", 0]]);
eq("both inside: one penalty", G.inGround({ weaponKind: "laserCannon" }, [inside, inside]).less, -20);
eq("outside", G.inGround({ weaponKind: "missile" }, []), { out: "", less: 0, name: "" });

// Fastened to something.
const limpet = sysOf("mines/limpet-mine"), hx2 = sysOf("mines/hx2-antipersonnel-mine"), claymore = sysOf("mines/antipersonnel-mine");
const may = (h, kind, size) => X.mayFix(h, { kind, size });
eq("a limpet mine: large droids and craft, never a character", [may(limpet, "droid", "large"), may(limpet, "droid", "medium"), may(limpet, "creature", "huge"), may(limpet, "vehicle", "huge"), may(limpet, "vehicle", "colossalFrigate"), may(limpet, "object", "small")], [true, false, false, true, true, true]);
eq("an HX2: anything", [may(hx2, "creature", "small"), may(hx2, "object", "")], [true, true]);
eq("an antipersonnel mine: metal, not flesh", [may(claymore, "vehicle", "large"), may(claymore, "creature", "large")], [true, false]);
eq("one that only lies there", may({}, "object"), false);
eq("the two that roll their own attack", ["hx2-antipersonnel-mine", "antivehicle-proton-mine"].map(f => { const s = sysOf(`mines/${f}`); return [s.attack, s.halfOnMiss, s.hitsFixed]; }), [[10, true, true], [10, true, true]]);
eq("the area goes along", X.areaMoved({ kind: "burst", radius: 1, centre: { x: 100, y: 200 } }, 50, -100), { kind: "burst", radius: 1, centre: { x: 150, y: 100 } });
// Linked: all of a chain, each once, whichever is first.
const links = new Map([["a", ["b"]], ["b", ["a", "c"]], ["c", ["b", "gone"]], ["d", []]]);
eq("a chain", [X.linkedWith("a", links), X.linkedWith("c", links), X.linkedWith("d", links)], [["a", "b", "c"], ["c", "b", "a"], ["d"]]);
eq("the check for each", claymore.linkDc, 10);

// The Arctic species type is immune to Icy Shock.
eq("the trait and the beasts that have it", [read("abilities/arctic").system.rules, ...["wampa", "tauntaun"].map(f => read(`npcs/${f}`).items.find(i => i.name === "Arctic").system.rules)], [["arctic"], ["arctic"], ["arctic"]]);
eq("nothing of it left in words", [dense, hole, trench, limpet, hx2, claymore, sysOf("mines/antivehicle-proton-mine")].map(s => s.special ?? ""), ["", "", "", "", "", "", ""]);

console.log(`${n - bad} pass ${bad} fail`); process.exit(bad ? 1 : 0);
