// The standard grid of the star chart: squares, frames (the drawn galaxy and a picture lined up), worlds on their squares, hyperlanes.
import fs from "node:fs"; import path from "node:path"; import { pathToFileURL } from "node:url";
const sys = process.argv[2] ?? process.cwd(); let pass = 0, fail = 0;
const t = (c, m) => { if ( c ) pass++; else { fail++; console.log("FAIL", m); } };
const X = await import(pathToFileURL(path.join(sys, "module/galaxy-grid.mjs"))), { WORLDS } = await import(pathToFileURL(path.join(sys, "module/worlds-data.mjs")));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b), near = (a, b) => Math.abs(a - b) < 1e-9;

// Squares.
t(same(X.parseSquare("R-16"), { col: 18, row: 16 }) && same(X.parseSquare(" l9 "), { col: 12, row: 9 }) && X.parseSquare("16-R") === null && X.parseSquare("") === null, "a square's name");
t(X.squareName(18, 16) === "R-16" && X.letterOf(1) === "A" && X.letterOf(26) === "Z", "and back");
t(same(X.squareMiddle("A-1"), { x: 0.5, y: 0.5 }) && same(X.squareMiddle("R-16"), { x: 17.5, y: 15.5 }) && same(X.crossingOf(18, 16), { x: 17, y: 15 }), "its middle, and the crossing it names");
t(X.squareAt({ x: 17.5, y: 15.5 }) === "R-16" && X.squareAt({ x: 17, y: 15 }) === "R-16" && X.squareAt({ x: 16.999, y: 15.999 }) === "Q-16", "the square a place lies in");
const e = X.extent();
t(e.c0 >= 1 && e.r0 >= 1 && e.x0 >= 0 && e.y0 >= 0 && e.x0 <= e.c0 - 1 && e.x1 >= e.c1 && e.y1 >= e.r1 && Number.isInteger(e.x0 + e.x1 + e.y0 + e.y1), "the room the grid takes holds every square in use");
for ( const s of Object.values(X.SQUARES) ) t(!!X.parseSquare(s), `square ${s}`);

// Frames: the whole grid on the drawn galaxy; two crossings on a picture.
const f = X.frameOf(e), a = X.toPicture(f, { x: e.x0, y: e.y0 }), b = X.toPicture(f, { x: e.x1, y: e.y1 });
t(near(a.x, 0) && near(a.y, 0) && near(b.x, 1) && near(b.y, 1), "the drawn galaxy's frame fits the whole grid");
const back = X.toGrid(f, X.toPicture(f, { x: 17.5, y: 15.5 }));
t(near(back.x, 17.5) && near(back.y, 15.5), "there and back");
const own = { ox: 0.12, oy: 0.06, sx: 0.036, sy: 0.043 }, c1 = X.crossingOf(12, 9), c2 = X.crossingOf(18, 16), got = X.frameFrom(X.toPicture(own, c1), c1, X.toPicture(own, c2), c2);
t(got && near(got.ox, own.ox) && near(got.oy, own.oy) && near(got.sx, own.sx) && near(got.sy, own.sy), "two crossings give a picture's frame");
const tat = X.toPicture(got, X.squareMiddle("R-16"));
t(near(tat.x, 0.12 + 17.5 * 0.036) && near(tat.y, 0.06 + 15.5 * 0.043) && X.squareAt(X.toGrid(got, tat)) === "R-16", "and every square on it");
t(X.frameFrom({ x: 0.1, y: 0.1 }, c1, { x: 0.5, y: 0.5 }, X.crossingOf(12, 16)) === null && X.frameFrom({ x: 0.1, y: 0.1 }, c1, { x: 0.5, y: 0.5 }, X.crossingOf(18, 9)) === null, "the same column or row twice says nothing");
t(X.frameFrom({ x: 0.5, y: 0.1 }, c1, { x: 0.1, y: 0.5 }, c2) === null && X.frameFrom({ x: 0.1, y: 0.1 }, c1, { x: 0.1, y: 0.5 }, c2) === null, "nor a picture turned over");
t(X.frameFrom({ x: 0.5, y: 0.5 }, c2, { x: 0.1, y: 0.1 }, c1) !== null, "either crossing first");
t(X.cleanFrame({ ox: 0, oy: 0, sx: 0.1, sy: 0.1, more: 1 }).more === undefined && X.cleanFrame({ ox: 0, oy: 0, sx: 0, sy: 0.1 }) === null && X.cleanFrame(null) === null && X.cleanFrame({ ox: "a" }) === null, "a frame as it is kept");

// Worlds: joined to the known worlds by name; spread inside a shared square.
const slugs = new Set(WORLDS.map(w => w.slug));
for ( const name of Object.keys(X.SQUARES) ) t(WORLDS.some(w => w.name === name), `${name} is a known world`);
t(X.squareOfWorld({ slug: "tatooine" }) === "R-16" && X.squareOfWorld({ name: "Yavin 4" }) === "P-6" && X.squareOfWorld("Coruscant") === "L-9" && X.squareOfWorld({ slug: "no-such" }) === null, "a world's square, by slug or name");
const placed = WORLDS.filter(w => X.placeOfWorld(w));
t(placed.length === Object.keys(X.SQUARES).length && placed.length >= 100, "every world with a square has a place");
for ( const w of placed ) { const p = X.placeOfWorld(w); t(X.squareAt(p) === X.squareOfWorld(w), `${w.name} lies in its own square`); }
const seen = new Map(); let stacked = 0;
for ( const w of placed ) { const p = X.placeOfWorld(w), key = `${p.x.toFixed(3)},${p.y.toFixed(3)}`; if ( seen.has(key) ) stacked++; seen.set(key, w.name); }
t(stacked === 0, "no two worlds on one spot");
t(same(X.placeOfWorld("Corellia"), { x: 12.58, y: 10.85 }) && X.placeOfWorld("Tatooine").x >= 17 && same(X.placeOfWorld("Skako"), { ...X.placeOfWorld("Skako") }) && same(X.placeOfWorld("Kerkoidia"), { x: 13.84, y: 14.93 }), "a world read off the map lies where it was read, inside its own square");
const sp = X.spread(["Corulag", "Coruscant", "Chandrila", "Skako", "Ralltiir"], "L-9");
t(same(sp.get("Coruscant"), { x: 0, y: 0 }) && [...sp.values()].filter(o => o.x || o.y).every(o => Math.abs(Math.hypot(o.x, o.y) - 0.3) < 0.01) && same([...X.spread(["Skako", "Coruscant", "Ralltiir", "Corulag", "Chandrila"], "L-9")].sort(), [...sp].sort()), "the others stand around it, the same way whatever the order");
t(same([...X.spread(["Nowhere"], "B-2")], [["Nowhere", { x: 0, y: 0 }]]) && [...X.spread(["Aa", "Bb"], "B-2").values()].every(o => Math.hypot(o.x, o.y) > 0.2), "one alone in the middle; two unknown ones apart");
t(X.tierOf("Coruscant") === 0 && X.tierOf("Kuat") === 1 && X.tierOf("Skako") === 2, "how well known");
for ( const n of X.LAYOUT.known.flat() ) t(n in X.SQUARES, `${n} of the well-known has a square`);

// Hyperlanes: each a traced course from end to end, through the worlds the rules name on it.
const lane = id => X.LANES.find(l => l.id === id), order = id => X.lanePath(lane(id)).map(X.squareAt), on = (id, world) => X.laneSquares(lane(id)).has(X.squareOfWorld(world));
t(order("perlemian")[0] === "L-9" && order("perlemian").at(-1) === "S-5" && order("perlemian").length > 10, "the Perlemian from the capital to its far end");
t(order("corellianRun")[0] === "L-9" && order("corellianRun").includes("M-11") && order("corellianRun").at(-1) === "S-18" && on("corellianRun", "Corellia") && on("corellianRun", "Ryloth") && on("corellianRun", "Christophsis"), "the Run from the capital through its namesake outward");
t(order("tradeSpine")[0] === "M-11" && on("tradeSpine", "Devaron") && on("tradeSpine", "Bespin") && order("tradeSpine").at(-1) === "K-21", "the Spine from its start past Bespin");
t(order("rimma")[0] === "K-13" && on("rimma", "Thyferra") && on("rimma", "Sullust") && on("rimma", "Eriadu") && order("rimma").at(-1) === "M-21", "the Rimma outward");
t(on("hydian", "Taris") && on("hydian", "Malastare") && on("hydian", "Eriadu") && order("hydian")[0] === "S-3" && order("hydian").at(-1) === "J-21", "the Hydian Way end to end, by the worlds the rules name on it");
for ( const l of X.LANES ) { const p = X.lanePath(l); let far = 0, turn = 0; for ( let i = 1; i < p.length; i++ ) far = Math.max(far, Math.hypot(p[i].x - p[i - 1].x, p[i].y - p[i - 1].y));
  for ( let i = 2; i < p.length; i++ ) { const u = [p[i - 1].x - p[i - 2].x, p[i - 1].y - p[i - 2].y], v = [p[i].x - p[i - 1].x, p[i].y - p[i - 1].y]; turn = Math.max(turn, Math.abs(Math.atan2((u[0] * v[1]) - (u[1] * v[0]), (u[0] * v[0]) + (u[1] * v[1])))); }
  t(p.length >= 10 && far < 1.2 && turn < 1.7, `${l.id}: a course of short legs with no sharp turn back (${far.toFixed(2)}, ${turn.toFixed(2)})`);
  t(p.every(q => q.x > 0 && q.x < 24 && q.y > 0 && q.y < 22), `${l.id}: on the grid`); }
t(same(X.lanePath({ start: "L-9", via: [], squares: ["S-6", "S-5"] }).map(X.squareAt), ["L-9", "S-6", "S-5"]) && X.laneSquares({ start: "L-9", squares: ["S-6"] }).has("L-9"), "a lane with no traced course is put in order from its squares");
for ( const [name, p] of Object.entries(X.SPOTS) ) t(name in X.SQUARES, `${name} of the spots is a world with a square`);
const d = X.smoothPath([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }]);
t(d.startsWith("M0 0 C") && d.endsWith(" 10 10") && (d.match(/C/g) ?? []).length === 2 && X.smoothPath([{ x: 1, y: 1 }]) === "", "one smooth line through the points");
const ez = X.eased([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 9, y: 1 }]);
t(same(ez[0], { x: 0, y: 0 }) && same(ez.at(-1), { x: 9, y: 1 }) && ez[1].y > 0 && same(ez[2], { x: 1, y: 1 }), "steps are eased, ends and far-apart points stay");
t(same(X.midway([{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }]), { x: 4, y: 0 }) && same(X.midway([{ x: 0, y: 0 }, { x: 10, y: 0 }]), { x: 5, y: 0 }), "halfway along");

// The galaxy: its regions by the layout, the side no chart covers, the same stars every time.
const c = X.LAYOUT.centre;
t(X.regionAt(c) === "deepCore" && X.regionAt(X.squareMiddle("L-9")) === "core" && X.regionAt(X.squareMiddle("R-16")) === "outerRim" && X.regionAt({ x: c.x + 30, y: c.y }) === "wildSpace", "bands outward");
t(X.inUnknown(X.squareMiddle("F-8")) && X.regionAt(X.squareMiddle("F-13")) === "unknown" && !X.inUnknown(X.squareMiddle("H-18")) && !X.inUnknown(X.squareMiddle("L-9")) && !X.inUnknown({ x: c.x + 8, y: c.y }) && !X.inUnknown({ x: c.x - 3, y: c.y }), "the uncharted side is to the west, beyond the middle");
t(e.x0 === 0 && e.y0 === 0 && e.x1 === 24 && e.y1 === 22, "the grid is A to X by 1 to 22");
for ( let i = 1; i < X.LAYOUT.bands.length; i++ ) t(X.LAYOUT.bands[i].r > X.LAYOUT.bands[i - 1].r, `band ${X.LAYOUT.bands[i].id} lies outside the one before`);
const lang = JSON.parse(fs.readFileSync(path.join(sys, "lang/en.json"), "utf8")).SAGA.Galaxy;
for ( const b of X.LAYOUT.bands ) t(typeof lang.region[b.id] === "string", `region ${b.id} has its name`);
const s1 = X.stars(), s2 = X.stars();
t(s1.length === s2.length && same(s1.slice(0, 50), s2.slice(0, 50)) && !same(X.stars(7).slice(0, 5), s1.slice(0, 5)) && s1.every(s => Math.hypot(s.x, s.y) < 13 && s.b >= 0 && s.b <= 1), "the same stars for the same seed");

// The regions as shapes fitted to the worlds: a world lies inside the zone of its own region, wherever two worlds do not contradict each other.
const pts = WORLDS.map(w => ({ name: w.name, region: w.region, ...(X.placeOfWorld(w) ?? {}) })).filter(w => Number.isFinite(w.x)), zones = X.fitZones(pts), inZones = pts.filter(p => X.ZONES.includes(p.region));
const outside = inZones.filter(p => X.zoneAt(zones, p) !== p.region).map(p => p.name).sort();
t(inZones.length >= 90 && outside.length <= 8, `all but a few of ${inZones.length} worlds lie in their own region's zone (outside: ${outside.join(", ")})`);
// (Those few share a square, or lie side by side, with a world of another region: N-7 holds worlds of three regions.)
for ( const name of outside ) { const p = pts.find(x => x.name === name); t(pts.some(o => (o.region !== p.region) && X.ZONES.includes(o.region) && (Math.hypot(o.x - p.x, o.y - p.y) < 1.6)), `${name} is outside only because a world of another region lies beside it`); }
t(zones.edges.length === X.ZONES.length && zones.edges.every((row, k) => row.every((r, j) => (r > 0) && ((k === 0) || (r >= zones.edges[k - 1][j] + 0.29)))), "the zones lie one outside the other, never touching");
t(same(X.fitZones(pts), zones) && Math.abs(X.edgeAt(zones, 3, 0) - zones.edges[3][0]) < 1e-9 && Math.abs(X.edgeAt(zones, 3, zones.step / 2) - ((zones.edges[3][0] + zones.edges[3][1]) / 2)) < 1e-9 && Math.abs(X.edgeAt(zones, 3, -zones.step) - zones.edges[3].at(-1)) < 1e-9, "the same shapes every time; between two directions in proportion");
const east = Math.max(...zones.edges[5].slice(0, 10), ...zones.edges[5].slice(-9)), west = Math.min(...zones.edges[5].slice(27, 46));
t(east > west + 1, "the Mid Rim bulges to the east");
t(X.zoneAt(zones, X.LAYOUT.centre) === "deepCore" && X.zoneAt(zones, X.placeOfWorld("Coruscant")) === "core" && X.zoneAt(zones, X.placeOfWorld("Naboo")) === "midRim" && X.zoneAt(zones, X.placeOfWorld("Ryloth")) === "outerRim" && X.zoneAt(zones, X.placeOfWorld("Csilla")) === "unknown" && X.zoneAt(zones, { x: X.LAYOUT.centre.x + 11.2, y: X.LAYOUT.centre.y }) === "wildSpace", "a place's region by the shapes");
for ( const z of [...X.ZONES.slice(1), "wildSpace", "unknown"] ) t(typeof lang.zone[z] === "string", `zone ${z} has its name`);

// The regions as they lie: crescents open to the west, their inner edges moved to where the worlds are.
const SH = X.fittedShapes(pts), ruled = pts.filter(p => ["deepCore", ...X.REGION_ORDER].includes(p.region)), off = ruled.filter(p => X.regionOf(p, SH) !== p.region).map(p => p.name).sort();
t(ruled.length >= 90 && off.length <= 10, `all but a few of ${ruled.length} worlds lie in their own region (outside: ${off.join(", ")})`);
for ( const name of off ) { const p = pts.find(x => x.name === name); t(pts.some(o => (o.region !== p.region) && (Math.hypot(o.x - p.x, o.y - p.y) < 1.6)), `${name} is outside only because a world of another region lies beside it`); }
t(SH.edges.every((row, k) => row.every((r, j) => (k === 0) ? (r > 0.5) : (r >= SH.edges[k - 1][j] + 0.27))), "the crescents lie one outside the other");
t(X.shapeEdge(0, 180) === null && X.shapeEdge(5, -126) === null && X.shapeEdge(5, 149) === null && X.shapeEdge(5, 0) > 9 && X.shapeEdge(5, -125) < X.shapeEdge(5, 0) / 2, "open to the west, widest to the east, tapering at their ends");
const C0 = X.REGION_SHAPES.centre;
t(X.regionOf(X.REGION_SHAPES.deep) === "deepCore" && SH.deep.r <= X.REGION_SHAPES.deep.r && X.regionOf({ x: C0.x - 1, y: C0.y }) === "core" && X.regionOf({ x: C0.x - 3, y: C0.y }) === "unknown" && X.regionOf(X.placeOfWorld("Csilla"), SH) === "unknown" && X.regionOf(X.placeOfWorld("Lehon"), SH) === "unknown", "the Core Worlds go round the Deep Core; west of them all is the Unknown Regions");
t(X.regionOf(X.placeOfWorld("Coruscant"), SH) === "core" && X.regionOf(X.placeOfWorld("Kashyyyk"), SH) === "midRim" && X.regionOf(X.placeOfWorld("Ryloth"), SH) === "outerRim" && X.regionOf({ x: C0.x + X.shapeEdge(5, 0) + 0.3, y: C0.y }) === "wildSpace" && X.regionOf({ x: C0.x + 14, y: C0.y }) === "beyond", "a place's region by the crescents; Wild Space is the fringe beyond the last");
t(same(X.fittedShapes(pts), SH) && SH.angles.length > 50 && SH.angles[0] === X.REGION_SHAPES.angles[0] && SH.angles.at(-1) === X.REGION_SHAPES.angles.at(-1), "fitted in finer steps, the same every time");
const TR = await import(pathToFileURL(path.join(sys, "module/galaxy-territories.mjs")));
t(TR.TERRITORIES.length >= 50 && TR.TERRITORIES.every(x => x.name && (x.pts ? (x.pts.length >= 4) : (x.at?.length === 2)) && ["deepCore", ...X.REGION_ORDER, "unknown", "wildSpace"].includes(x.region)), "the territories: a name, a region, an outline or a place");
t(TR.TERRITORIES.flatMap(x => x.pts ?? [x.at]).every(p => p[0] > 0 && p[0] < 24 && p[1] > 0 && p[1] < 22), "all on the grid");
t(TR.inside([[0, 0], [4, 0], [4, 4], [0, 4]], { x: 2, y: 2 }) && !TR.inside([[0, 0], [4, 0], [4, 4], [0, 4]], { x: 5, y: 2 }) && TR.territoryAt({ x: 0.2, y: 0.2 }) === null, "inside an outline or not");
t(TR.territoryAt(X.placeOfWorld("Kashyyyk"))?.name === "Kashyyyk Region" && TR.territoryAt(X.placeOfWorld("Bothawui"))?.name === "Bothan Space" && TR.territoryAt(X.placeOfWorld("Csilla"))?.name === "Chiss Ascendancy" && TR.territoryAt(X.placeOfWorld("Bakura"))?.name === "Bakuran Terminus", "worlds in the territories named for them");
const mid = TR.middleOf({ pts: [[0, 0], [2, 0], [2, 2], [0, 2]] }); t(mid.x === 1 && mid.y === 1 && TR.middleOf({ at: [3, 4] }).x === 3, "where a territory's name stands");

// The words the ground asks for, and that it is listed.
const src = fs.readFileSync(path.join(sys, "module/galaxy-chart.mjs"), "utf8"), word = k => k.split(".").reduce((o, x) => o?.[x], lang);
for ( const [, k] of src.matchAll(/\bG\("([\w.]+)"/g) ) t(typeof word(k) === "string", `words ${k}`);
for ( const k of ["grid.first", "grid.second", "grid.cornerOne", "grid.cornerTwo", "grid.placed", "grid.placedNone"] ) t(typeof word(k) === "string", `words ${k}`);
t(JSON.parse(fs.readFileSync(path.join(sys, "system.json"), "utf8")).styles.includes("styles/galaxy-chart.css"), "the stylesheet is listed");
console.log(`${pass} pass ${fail} fail`);
process.exit(fail ? 1 : 0);
