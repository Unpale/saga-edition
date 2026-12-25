// The jump, the hyperspace tunnel and centring the map on a ship: their arithmetic.   node tools/tests/jmp.mjs
import { readFileSync } from "node:fs";
globalThis.foundry ??= { utils: {}, applications: { api: {} } }; globalThis.Hooks ??= { on() {}, once() {} };
const src = file => readFileSync(new URL(`../../module/${file}`, import.meta.url), "utf8");
// (The backdrops' own module is another's work and need not be here: these two are read without it.)
const load = async (file, drop) => import(`data:text/javascript;base64,${Buffer.from(src(file).replace(drop, "").replace(/import \{ addTool \} from "\.\/toolbar\.mjs";/, "const addTool = () => {};").replace('import { hear } from "./sounds.mjs";', "const hear = () => {};").replace('import { relay, onRelay } from "./relay.mjs";', "const relay = () => {}, onRelay = () => {};").replace('import { captionWaits, captionText, showCaption } from "./caption.mjs";', "const captionWaits = () => {}, captionText = () => '', showCaption = () => {};").replace('import { GAIN } from "./backdrop-parts.mjs";', 'const GAIN = "";')).toString("base64")}`);
const { shiftFor, shiftShape, shiftScene, shiftTurns, stillLast, strays, ORDER } = await import("../../module/centre.mjs");
const { TIMES, CALM, WAIT, moment, arrival, drawnOut, scatter, goes, ours, suggest, tunnelOf, addEntries } = await load("jump.mjs", 'import * as backdrops from "./backdrop.mjs";');
const { seeded, tube, weave, shade, streak, DEEP, THREADS } = await load("backdrop-hyperspace.mjs", 'import { registerBackdrop } from "./backdrop.mjs";');
let pass = 0, fails = 0;
const eq = (name, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); ok ? pass++ : fails++; console.log(ok ? "pass" : "FAIL", name, ok ? "" : `got ${JSON.stringify(got)}`); };

/* Centring */
const rect = { x: 300, y: 200, width: 4000, height: 3000 }, g = 100;
eq("a ship in the middle stays", shiftFor({ x: 2250, y: 1650, width: 1, height: 1 }, g, rect), { dx: 0, dy: 0 });
eq("whole squares, the nearest", [shiftFor({ x: 300, y: 200, width: 1, height: 1 }, g, rect), shiftFor({ x: 4100, y: 3000, width: 2, height: 2 }, g, rect)], [{ dx: 2000, dy: 1500 }, { dx: -1900, dy: -1400 }]);
eq("a big ship is centred by its middle", shiftFor({ x: 300, y: 200, width: 4, height: 2 }, g, rect), { dx: 1800, dy: 1400 });
eq("a ship off its square still moves by whole squares", shiftFor({ x: 333, y: 277, width: 1, height: 1 }, g, rect), { dx: 1900, dy: 1400 });
const all = [{ x: 300, y: 200, width: 1, height: 1 }, { x: 4100, y: 100, width: 3, height: 3 }, { x: 1234, y: 2876, width: 2, height: 2 }].map(s => shiftFor(s, g, rect));
eq("always by whole squares", all.every((d, i) => (d.dx % g === 0) && (d.dy % g === 0)), true);
eq("shapes: a rectangle, a circle, a polygon and where it turns", [shiftShape({ type: "rectangle", x: 10, y: 20, width: 5, height: 6 }, 100, -200, g), shiftShape({ type: "circle", x: 0, y: 0, radius: 9 }, 100, -200, g), shiftShape({ type: "polygon", points: [0, 0, 10, 0, 10, 10], origin: { x: 5, y: 5 } }, 100, -200, g), shiftShape({ type: "polygon", points: [1, 2], origin: null }, 100, -200, g)],
  [{ type: "rectangle", x: 110, y: -180, width: 5, height: 6 }, { type: "circle", x: 100, y: -200, radius: 9 }, { type: "polygon", points: [100, -200, 110, -200, 110, -190], origin: { x: 105, y: -195 } }, { type: "polygon", points: [101, -198], origin: null }]);
eq("shapes: squares by row and column, and what spreads from a place", [shiftShape({ type: "grid", offsets: [{ i: 2, j: 3 }], origin: null }, 100, -200, g), shiftShape({ type: "emanation", radius: 3, base: { type: "token", x: 0, y: 0, width: 1, height: 1 } }, 100, -200, g)],
  [{ type: "grid", offsets: [{ i: 0, j: 4 }], origin: null }, { type: "emanation", radius: 3, base: { type: "token", x: 100, y: -200, width: 1, height: 1 } }]);
const scene = { tokens: [{ _id: "t1", x: 0, y: 0, width: 1, height: 1 }, { _id: "t2", x: 500, y: 500, width: 2, height: 2, flags: { "saga-edition": { ridden: { turn: "a", path: [{ x: 400, y: 500 }, { x: 500, y: 500 }] } } } }],
  walls: [{ _id: "w", c: [0, 0, 100, 0] }], lights: [{ _id: "l", x: 5, y: 6 }], sounds: [{ _id: "s", x: 1, y: 1 }], notes: [{ _id: "n", x: 2, y: 2 }], drawings: [{ _id: "d", x: 3, y: 3, shape: { points: [0, 0, 5, 5] } }], tiles: [{ _id: "i", x: 4, y: 4 }],
  regions: [{ _id: "r1", shapes: [{ type: "rectangle", x: 0, y: 0, width: 100, height: 100 }], attachment: { token: null } }, { _id: "r2", shapes: [{ type: "circle", x: 0, y: 0, radius: 50 }], attachment: { token: "t1" } }],
  flags: { "saga-edition": { consoles: { c1: { kind: "wire", x: 150, y: 250, to: { x: 350, y: 250 } }, c2: { kind: "door", x: 50, y: 50 } }, strikes: { s1: { at: { i: 3, j: 4 }, aim: { i: 5, j: 6 }, n: 2 } }, guns: "short" } } };
const out = shiftScene(scene, 200, -100, g);
eq("every kind of thing on the map, each once", Object.keys(out.updates).sort(), [...ORDER].sort());
eq("tokens, and the way a mount went", out.updates.Token, [{ _id: "t1", x: 200, y: -100 }, { _id: "t2", x: 700, y: 400, "flags.saga-edition.ridden.path": [{ x: 600, y: 400 }, { x: 700, y: 400 }] }]);
eq("walls, lights, sounds, notes, drawings, tiles", [out.updates.Wall, out.updates.AmbientLight, out.updates.AmbientSound, out.updates.Note, out.updates.Drawing, out.updates.Tile], [[{ _id: "w", c: [200, -100, 300, -100] }], [{ _id: "l", x: 205, y: -94 }], [{ _id: "s", x: 201, y: -99 }], [{ _id: "n", x: 202, y: -98 }], [{ _id: "d", x: 203, y: -97 }], [{ _id: "i", x: 204, y: -96 }]]);
eq("regions, but not one that is fastened to a token", out.updates.Region, [{ _id: "r1", shapes: [{ type: "rectangle", x: 200, y: -100, width: 100, height: 100 }] }]);
eq("what the scene keeps by place: consoles with their wires, strikes by their squares", out.flags, { "flags.saga-edition.consoles.c1.x": 350, "flags.saga-edition.consoles.c1.y": 150, "flags.saga-edition.consoles.c1.to": { x: 550, y: 150 }, "flags.saga-edition.consoles.c2.x": 250, "flags.saga-edition.consoles.c2.y": -50, "flags.saga-edition.strikes.s1.at": { i: 5, j: 3 }, "flags.saga-edition.strikes.s1.aim": { i: 7, j: 5 } });
eq("no shift, nothing written; an empty scene, nothing written", [shiftScene(scene, 0, 0, g), shiftScene({}, 100, 100, g)], [{ updates: {}, flags: null }, { updates: {}, flags: null }]);
eq("the scene given is left as it was", [scene.tokens[0].x, scene.walls[0].c, scene.regions[0].shapes[0].x, scene.flags["saga-edition"].consoles.c1.to.x], [0, [0, 0, 100, 0], 0, 350]);
const back = shiftScene({ tokens: out.updates.Token.map(t => ({ ...t, width: 1, height: 1 })), walls: out.updates.Wall }, -200, 100, g);
eq("shifted back, everything is where it was", [back.updates.Token.map(t => [t.x, t.y]), back.updates.Wall[0].c], [[[0, 0], [500, 500]], [0, 0, 100, 0]]);
eq("tokens left wholly off the map are counted", [strays(scene.tokens, 0, 0, g, rect), strays(scene.tokens, 300, 200, g, rect), strays(scene.tokens, 5000, 0, g, rect)], [1, 0, 2]);
eq("where a turn began shifts with the map; an entry without one is left alone", shiftTurns([{ _id: "a", flags: { "saga-edition": { turnFrom: { x: 2600, y: 1700 }, moved: true } } }, { _id: "b", flags: {} }, { _id: "c" }], -1300, -900), [{ _id: "a", "flags.saga-edition.turnFrom": { x: 1300, y: 800 } }]);
{ const a = { type: "update" }, b = { type: "update" }, other = { type: "create" };
  eq("one Ctrl+Z takes a shift back only while it is the last thing done on every layer it wrote to", [stillLast([[a, a], [b, b]]), stillLast([[a, a], [b, other]]), stillLast([[a, undefined]]), stillLast([]), stillLast([[undefined, undefined]])], [true, false, false, false, false]); }
eq("the jump has a sound of its own to choose, and falls back on the one for a ship's jump", [/hyperspace: \{\}, jump: \{/.test(readFileSync(new URL("../../module/config.mjs", import.meta.url), "utf8")), /hear\(\["jump", "hyperspace"\]\)/.test(src("jump.mjs")), typeof JSON.parse(readFileSync(new URL("../../lang/en.json", import.meta.url), "utf8")).SAGA.Sound.moment.jump], [true, true, "string"]);

/* The jump */
const ages = Array.from({ length: 3600 }, (_, i) => i - 100), at = ages.map(a => moment(a));
eq("nothing before it begins, nothing left when it is over", [moment(-50), moment(0).veil, moment(TIMES.end).over, moment(TIMES.end - 1).over], [{ veil: 0, stars: 0, stretch: 0, light: 0, settle: 0, over: false }, 0, true, false]);
eq("every part stays between nought and one", at.every(m => [m.veil, m.stars, m.stretch, m.light, m.settle].every(n => (n >= 0) && (n <= 1))), true);
eq("no part jumps from one moment to the next", at.every((m, i) => !i || ["veil", "stretch", "light"].every(k => Math.abs(m[k] - at[i - 1][k]) < 0.02)), true);
eq("the stars only ever stretch further until the light has them", ages.every((a, i) => !i || (a >= TIMES.blind) || (at[i].stretch >= at[i - 1].stretch)), true);
eq("the light hides everything while the scene is changed, and the lines are full then", [moment(TIMES.blind).light, moment(TIMES.hidden - 1).light, moment(TIMES.stretch).stretch, moment(TIMES.blind + 100).stars], [1, 1, 1, 0]);
eq("arriving, the lines fall back after the light has gone", [moment(TIMES.clear).light, moment(TIMES.clear).settle > 0.1, moment(TIMES.settle).settle], [0, true, 0]);
const held = [TIMES.blind, TIMES.hidden, TIMES.end, 9000, 60000].map(a => moment(a, false, null));
eq("while the destination is not there the light stays over everything and the jump is not over", held.map(m => [m.light, m.settle, m.over, m.veil]), held.map(() => [1, 0, false, 0.82]));
const lateBy = 5000, on = ages.map(a => moment(a + lateBy, false, TIMES.hidden + lateBy));
eq("an arrival that had to wait is the same arrival, later", [on.slice(TIMES.hidden + 100).every((m, i) => JSON.stringify(m) === JSON.stringify(at[TIMES.hidden + 100 + i])), moment(TIMES.hidden + lateBy - 1, false, TIMES.hidden + lateBy).light, moment(TIMES.end + lateBy, false, TIMES.hidden + lateBy).over], [true, 1, true]);
eq("the arrival begins when the map is there: not before the common moment, and after the longest wait whatever happens", [arrival(TIMES.hidden - 1, true), arrival(TIMES.hidden, true), arrival(TIMES.hidden + 700, false), arrival(TIMES.hidden + 700, true), arrival(TIMES.blind + WAIT - 1, false), arrival(TIMES.blind + WAIT, false), arrival(CALM.hidden, true, true)], [null, TIMES.hidden, null, TIMES.hidden + 700, null, TIMES.blind + WAIT, CALM.hidden]);
const calm = ages.map(a => moment(a, true));
eq("asked for less movement: the map goes dark and comes back, no lines, no light", [calm.every(m => !m.stars && !m.stretch && !m.light && !m.settle && (m.veil >= 0) && (m.veil <= 1)), moment(CALM.down, true).veil, moment(TIMES.blind, true).veil, moment(CALM.end, true).over, moment(30000, true, null).veil, moment(30000, true, null).over], [true, 1, 1, true, 1, false]);
const star = { angle: 0, far: 0.5 }, still = drawnOut(star, 0, 1000), full = drawnOut(star, 1, 1000);
eq("a star is a point where it stands, then a line away from the middle", [still, full.length > 500, full.x - (full.length / 2) >= 500, full.y], [{ x: 500, y: 0, length: 0 }, true, true, 0]);
eq("the further out, the longer", drawnOut({ angle: 1, far: 0.9 }, 0.5, 1000).length > drawnOut({ angle: 1, far: 0.2 }, 0.5, 1000).length, true);
const sky = scatter(400, seeded(3));
eq("stars all over the screen, none outside it", [sky.length, sky.every(s => (s.far > 0) && (s.far <= 1) && (s.angle >= 0) && (s.angle < Math.PI * 2)), sky.filter(s => s.far < 0.5).length > 60], [400, true, true]);
eq("who goes: everyone when everyone is brought, else those who look at the scene it starts from", [goes({ from: "a", everyone: true }, "x"), goes({ from: "a", everyone: false }, "a"), goes({ from: "a", everyone: false }, "x"), goes({ from: "a", everyone: false }, ""), goes({}, "")], [true, true, false, false, false]);
const world = [{ id: "dock", name: "Dock", world: "w1" }, { id: "orbit", name: "Orbit", world: "w2" }, { id: "city", name: "City", world: "w2" }, { id: "tun", name: "In Hyperspace", tunnel: true, made: true, jumpFrom: "dock" }, { id: "tun2", name: "A Tunnel", tunnel: true, world: "w2" }, { id: "bar", name: "Bar" }];
eq("offered first: a scene on the world the course leads to, in open space before the tunnel; else the way back; else nothing", [suggest(world, "tun", "w2"), suggest(world, "dock", "w2"), suggest(world, "orbit", "w2"), suggest(world, "tun", ""), suggest(world, "tun", "w9"), suggest(world, "bar", ""), suggest([{ id: "a", name: "A", jumpFrom: "gone" }], "a", "")], ["city", "city", "", "dock", "dock", "", ""]);
eq("into hyperspace: the scene marked as the ship in hyperspace, never one that only has the tunnel round it, never the one we are on", [tunnelOf(world, "dock"), tunnelOf(world, "tun"), tunnelOf(world.filter(s => !s.made), "dock"), tunnelOf([{ id: "deck", name: "Deck", made: true }], "dock")], ["tun", "", "", "deck"]);
eq("the jump has a sound of its own to choose, and falls back on the one for a ship's jump", [/hyperspace: \{\}, jump: \{/.test(readFileSync(new URL("../../module/config.mjs", import.meta.url), "utf8")), /hear\(\["jump", "hyperspace"\]\)/.test(src("jump.mjs")), typeof JSON.parse(readFileSync(new URL("../../lang/en.json", import.meta.url), "utf8")).SAGA.Sound.moment.jump], [true, true, "string"]);
eq("a jump changes no backdrop any more", [/backdropKept\.\$\{/.test(src("jump.mjs")), /backdropKept`\]: new foundry\.data\.operators\.ForcedDeletion/.test(src("jump.mjs"))], [false, true]);
eq("tried out: only the users named go, wherever they look", [goes({ from: "a", everyone: false, only: ["u1"] }, "x", "u1"), goes({ from: "a", everyone: false, only: ["u1"] }, "a", "u2"), goes({ from: "a", everyone: true, only: [] }, "a", "u2")], [true, false, false]);
eq("a plotted jump takes the party along for the chart's ship, or with no ship on the chart for one players own or crew", [ours({ chartShip: "s1", ship: "s1" }), ours({ chartShip: "s1", ship: "s2", playerOwned: true }), ours({ chartShip: "", ship: "s2", playerOwned: true }), ours({ chartShip: "", ship: "s2" })], [true, false, true, false]);
{ const g = src("galaxy.mjs"), at = s => g.indexOf(s), first = at("if ( one.pass ) { away(); return jump(false); }"), caught = at('if ( second.pass ) return say(V("astro.caught"'), last = g.indexOf("  away();\n", caught);
  eq("every plot passes one place; it jumps when it is settled: passed at once, failed only after the second check failed too, never when the error was caught", [(g.match(/\.plotted\(ship\)/g) ?? []).length, (g.match(/\baway\(\);/g) ?? []).length, first > 0, caught > first, last > caught, last < at("const damage = mishapDamage(ship.system.hp.max, p.dc, second.total)")], [1, 2, true, true, true, true]); }
const Cap = await import("../../module/caption.mjs");
eq("the day and the time before a caption", [Cap.withTime("Mos Eisley Spaceport", (13 * 86400) + (8 * 3600) + (30 * 60) + 59), Cap.withTime("Dock", 0), Cap.withTime("", 86400 + 3600), Cap.withTime("Dock", null), Cap.withTime("Dock", 5 * 86400, "Tag {day}")], ["Day 14 · 08:30 · Mos Eisley Spaceport", "Day 1 · 00:00 · Dock", "Day 2 · 01:00", "Dock", "Tag 6 · 00:00 · Dock"]);
{ const sc = { a: { active: true }, b: {}, ship: { flags: { "saga-edition": { jumpTunnel: true } } } }, of = li => sc[li.id] ?? null;
  const menu = addEntries([{ label: "SCENE.View" }, { label: "SCENE.Activate" }, { label: "SCENE.Configure" }], of, { isGM: () => true }), [there, into] = menu.filter(i => i.sagaJump);
  eq("a scene's menu: Hyperspace There right after Activate, once", [menu.map(i => i.label), addEntries(menu, of).length], [["SCENE.View", "SCENE.Activate", "SAGA.Jump.there", "SAGA.Jump.into", "SCENE.Configure"], 5]);
  eq("not on the active scene; Into Hyperspace on the ship in hyperspace; nothing on a row that is no scene", [["a", "b", "ship", "x"].map(id => there.visible({ id })), ["a", "b", "ship", "x"].map(id => into.visible({ id }))], [[false, true, false, false], [false, false, true, false]]);
  const pl = addEntries([{ label: "SCENE.View" }], of, { isGM: () => false }).filter(i => i.sagaJump);
  eq("never for a player; without Activate in the menu it goes last", [pl.map(i => ["a", "b", "ship"].map(id => i.visible({ id }))).flat().some(Boolean), addEntries([{ label: "SCENE.View" }], of, { isGM: () => true }).map(i => i.label)], [false, ["SCENE.View", "SAGA.Jump.there", "SAGA.Jump.into"]]); }

/* The tunnel */
const r1 = seeded(7), r2 = seeded(7), r3 = seeded("7"), r4 = seeded(8), run = r => Array.from({ length: 5 }, () => r());
const first = run(r1);
eq("the same seed, the same tunnel; another seed, another", [JSON.stringify(first) === JSON.stringify(run(r2)), JSON.stringify(first) === JSON.stringify(run(r3)), JSON.stringify(first) === JSON.stringify(run(r4)), first.every(n => (n >= 0) && (n < 1))], [true, true, false, true]);
const t = tube({ rings: 4, spokes: 8, inner: 10, outer: 160, around: 2, along: 1.5, twist: 0.25 }), ring = i => Math.hypot(t.vertices[i * 9 * 2], t.vertices[(i * 9 * 2) + 1]);
eq("rings that grow by the same share each", [0, 1, 2, 3, 4].map(i => Math.round(ring(i))), [10, 20, 40, 80, 160]);
eq("the cloth goes round a whole number of times and meets itself", [t.vertices.length, t.uvs.length, t.indices.length, Math.max(...t.indices), t.uvs[16] - t.uvs[0], Math.abs(t.vertices[16] - t.vertices[0]) < 1e-3, t.uvs[(4 * 9 * 2) + 1], t.uvs[4 * 9 * 2]], [90, 90, 192, 44, 2, true, 1.5, 0.25]);
const w = weave(seeded(1), 8, 4), pts = Array.from({ length: 200 }, (_, i) => [i * 0.0137, i * 0.0291]);
eq("cloud between nought and one that meets itself at every edge", [pts.every(([x, y]) => (w(x, y) >= 0) && (w(x, y) <= 1)), pts.every(([x, y]) => (Math.abs(w(x, y) - w(x + 1, y)) < 1e-6) && (Math.abs(w(x, y) - w(x, y - 2)) < 1e-6)), pts.every(([x, y]) => Math.abs(w(x, y) - w(x + 0.0005, y)) < 0.01)], [true, true, true]);
eq("colours run from the first stop to the last", [shade(DEEP, -1), shade(DEEP, 2), shade([[0, 0, 0, 0], [1, 10, 20, 30]], 0.5), shade(THREADS, 0.3)], [[3, 8, 26], [232, 243, 255], [5, 10, 15], [0, 0, 0]]);
eq("never plain white but at its very brightest", DEEP.slice(0, -1).every(([, r, , b]) => b > r + 20), true);
const s = { angle: 0, every: 2, from: 0, long: 0.2 }, path = Array.from({ length: 200 }, (_, i) => streak(s, i * 0.01, 30, 1000));
eq("a streak flies outward, quickening and growing, and comes again", [path.every((p, i) => !i || ((p.r > path[i - 1].r) && (p.length > path[i - 1].length) && ((p.r - path[i - 1].r) >= (path[Math.max(1, i - 1)].r - path[Math.max(0, i - 2)].r)))), Math.round(path[0].r), Math.round(streak(s, 2, 30, 1000).r), path.every(p => (p.alpha >= 0) && (p.alpha <= 1)), path[0].alpha], [true, 30, 30, true, 0]);
eq("the tunnel takes the scene's brightness itself, over the whole picture", [/gain: true, make/.test(src("backdrop-hyperspace.mjs")), /gained\(c\.rgb, uGainAll\) \* cool/.test(src("backdrop-hyperspace.mjs"))], [true, true]);

/* Wired in */
const lang = JSON.parse(readFileSync(new URL("../../lang/en.json", import.meta.url), "utf8")).SAGA.Jump, used = [...src("jump.mjs").matchAll(/\bJ\("([\w.]+)"/g)].map(m => m[1]), usedC = [...src("centre.mjs").matchAll(/\bC\((?:off \? )?"([\w.]+)"(?: : "([\w.]+)")?/g)].flatMap(m => [m[1], m[2]].filter(Boolean));
eq("every text asked for is in the language file", [[...used, "tunnel"].filter(k => typeof lang[k] !== "string"), usedC.filter(k => typeof lang.centre[k] !== "string"), used.length > 3, usedC.length > 6], [[], [], true, true]);
eq("a shift is told apart from a move where a push is not", [/options\?\.sagaShift/.test(src("attacks.mjs")), /options\?\.sagaShift/.test(src("force.mjs")), /sagaPushed: true, sagaShift: true/.test(src("centre.mjs"))], [true, true, true]);
console.log(`${pass} pass ${fails} fail`);
process.exit(fails ? 1 : 0);
