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
t(same(X.placeOfWorld("Corellia"), { x: X.SPOTS.Corellia[0], y: X.SPOTS.Corellia[1] }) && X.placeOfWorld("Tatooine").x >= 17 && same(X.placeOfWorld("Skako"), { ...X.placeOfWorld("Skako") }) && same(X.placeOfWorld("Kerkoidia"), { x: X.SPOTS.Kerkoidia[0], y: X.SPOTS.Kerkoidia[1] }), "a world read off the map lies where it was read, inside its own square");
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
// The disc: full and luminous, brightest in the bar, brighter on an arm than between two, fading beyond the rim.
const D = X.DISC, lit = p => X.discLight(p).v, onArm = (set, r, k = 0, off = 0) => { const a = ((X.armAngle(set, r) + ((k * 360) / set.count) + off) * Math.PI) / 180; return { x: D.centre.x + (Math.cos(a) * r), y: D.centre.y + (Math.sin(a) * r) }; };
t(lit(D.centre) > 0.9 && X.discLight(D.centre).core > 0.99 && X.discLight({ x: D.centre.x + 6, y: D.centre.y }).core < 0.05, "the bar is the brightest of it");
t(D.arms.every(set => [7.5, 9, 10.5].filter(r => r > set.from + 1.5 && r < (set.to ?? 99) - 0.5).every(r => [...Array(set.count).keys()].every(k => X.discLight(onArm(set, r, k), { ...D, arms: [set] }).v > X.discLight(onArm(set, r, k, 180 / set.count), { ...D, arms: [set] }).v))), "more light on an arm than midway to the next");
t(Math.abs(X.armAngle(D.arms[0], D.arms[0].at) - D.arms[0].angle) < 1e-9 && X.armAngle(D.arms[0], 9) > X.armAngle(D.arms[0], 7) && X.armLine(D.arms[1]).length > 70 && X.armLine(D.arms[0]).length < 45 && Math.abs(Math.hypot(X.armLine(D.arms[1], 1)[0].x - D.centre.x, X.armLine(D.arms[1], 1)[0].y - D.centre.y) - D.arms[1].from) < 1e-9, "an arm winds outward clockwise from its start");
let dark = 0, lookedAt = 0; for ( let x = 0.5; x < 24; x += 0.5 ) for ( let y = 0.5; y < 22; y += 0.5 ) { const z = X.regionOf({ x, y }); if ( ["unknown", "wildSpace", "beyond"].includes(z) ) continue; lookedAt++; if ( lit({ x, y }) < 0.12 ) dark++; }
t(lookedAt > 700 && dark === 0, `no dark gap inside the Outer Rim's edge (${dark} of ${lookedAt} places)`);
t(lit({ x: D.rim.x + D.rim.r + 2, y: D.rim.y }) < 0.03 && lit({ x: D.rim.x + D.rim.r - 0.5, y: D.rim.y }) > 0.15 && same(X.discLight({ x: 3, y: 4 }), X.discLight({ x: 3, y: 4 })), "it ends at the rim; the same every time");

const pts = WORLDS.map(w => ({ name: w.name, region: w.region, ...(X.placeOfWorld(w) ?? {}) })).filter(w => Number.isFinite(w.x));
for ( const z of [...X.REGION_ORDER, "wildSpace", "unknown"] ) t(typeof lang.zone[z] === "string", `zone ${z} has its name`);

// The regions as they lie on the map: crescents open to the west. A world keeps its book's region wherever it lies among them.
const SH = X.REGION_SHAPES, C0 = SH.centre;
t(SH.edges.length === X.REGION_ORDER.length && SH.edges.every((row, k) => row.length === SH.angles.length && row.every((r, j) => (k === 0) ? (r > 1) : (r >= SH.edges[k - 1][j]))), "the crescents lie one outside the other");
t(X.shapeEdge(0, 180) === null && X.shapeEdge(5, -126) === null && X.shapeEdge(5, 149) === null && X.shapeEdge(5, 0) > 9 && X.shapeEdge(5, -125) < X.shapeEdge(5, 0) / 2, "open to the west, widest to the east, tapering at their ends");
t(X.regionOf(SH.deep) === "deepCore" && X.regionOf({ x: C0.x - 1, y: C0.y }) === "core" && X.regionOf({ x: C0.x - 3, y: C0.y }) === "unknown" && X.regionOf(X.placeOfWorld("Csilla")) === "unknown" && X.regionOf(X.placeOfWorld("Lehon")) === "unknown", "the Core Worlds go round the Deep Core; west of them all is the Unknown Regions");
t(X.regionOf(X.placeOfWorld("Coruscant")) === "core" && X.regionOf(X.placeOfWorld("Corellia")) === "core" && X.regionOf(X.placeOfWorld("Kashyyyk")) === "midRim" && X.regionOf(X.placeOfWorld("Ryloth")) === "outerRim" && X.regionOf({ x: C0.x + X.shapeEdge(5, 0) + 0.3, y: C0.y }) === "wildSpace" && X.regionOf({ x: C0.x + 14, y: C0.y }) === "beyond", "a place's region by the crescents; Wild Space is the fringe beyond the last");
const TR = await import(pathToFileURL(path.join(sys, "module/galaxy-territories.mjs")));
t(TR.TERRITORIES.length >= 78 && TR.TERRITORIES.filter(x => x.pts).length >= 70 && TR.TERRITORIES.every(x => x.name && x.at?.length === 2 && (!x.pts || x.pts.length >= 8) && ["deepCore", ...X.REGION_ORDER, "unknown", "wildSpace"].includes(x.region)), "the territories: a name, a region, where the name stands, and an outline unless the map shows only a cloud");
t(TR.TERRITORIES.flatMap(x => x.pts ?? [x.at]).every(p => p[0] > 0 && p[0] < 24 && p[1] > 0 && p[1] < 22), "all on the grid");
t(TR.TERRITORIES.filter(x => x.pts).every(x => TR.inside(x.pts, { x: x.at[0], y: x.at[1] })), "a name stands inside its own outline");
{ const owners = new Map(); TR.TERRITORIES.forEach((x, i) => (x.pts ?? []).forEach(p => { const k = p.join(","); owners.set(k, (owners.get(k) ?? new Set()).add(i)); })); const sharedPts = [...owners.values()].filter(o => o.size > 1).length;
  t(sharedPts > 700, `neighbours share the very points of their border (${sharedPts} shared)`); }
t(TR.inside([[0, 0], [4, 0], [4, 4], [0, 4]], { x: 2, y: 2 }) && !TR.inside([[0, 0], [4, 0], [4, 4], [0, 4]], { x: 5, y: 2 }) && TR.territoryAt({ x: 0.2, y: 0.2 }) === null, "inside an outline or not");
const land = n => TR.territoryAt(X.placeOfWorld(n))?.name;
t(land("Kashyyyk") === "Kashyyyk Region" && land("Bothawui") === "Bothan Space" && land("Csilla") === "Chiss Ascendancy" && land("Bakura") === "Bakuran Terminus" && land("Devaron") === "Devaronian Space" && land("Cato Neimoidia") === "Neimoidian Space" && land("Alderaan") === "The Graveyard", "worlds in the territories named for them");
t(land("Tatooine") === "Southern Hutt Borderlands" && land("Geonosis") === "Southern Hutt Borderlands" && land("Kuat") === "Arrowhead" && land("Corellia") === "Corellian Fork" && land("Nar Shaddaa") === "Hutt Empire" && land("Kalee") === "Yam'rii Wastes" && land("Yavin 4") === "Gordian Reach" && land("Korriban") === "Sith Desolation", "and where the map has them");
const mid = TR.middleOf({ pts: [[0, 0], [2, 0], [2, 2], [0, 2]] }); t(mid.x === 1 && mid.y === 1 && TR.middleOf({ at: [3, 4], pts: [[0, 0], [2, 0], [2, 2], [0, 2]] }).x === 3, "where a territory's name stands");

// The words the ground asks for, and that it is listed.
const src = fs.readFileSync(path.join(sys, "module/galaxy-chart.mjs"), "utf8"), word = k => k.split(".").reduce((o, x) => o?.[x], lang);
for ( const [, k] of src.matchAll(/\bG\("([\w.]+)"/g) ) t(typeof word(k) === "string", `words ${k}`);
for ( const k of ["grid.first", "grid.second", "grid.cornerOne", "grid.cornerTwo", "grid.placed", "grid.placedNone"] ) t(typeof word(k) === "string", `words ${k}`);
t(JSON.parse(fs.readFileSync(path.join(sys, "system.json"), "utf8")).styles.includes("styles/galaxy-chart.css"), "the stylesheet is listed");

// The gazetteer: every system inside its square, none twice, every known world that has a square among them; set out the same every time.
const GZ = await import(pathToFileURL(path.join(sys, "module/galaxy-gazetteer.mjs"))), gz = GZ.gazetteer();
t(gz.length > 2000 && GZ.listed().every(r => [3, 5].includes(r.length) && r[0] && /^[A-X]\d{1,2}$/.test(r[1]) && "dcliemouwh".includes(r[2])), `the listing: ${gz.length} systems, a name, a square and a region each`);
t(new Set(gz.map(e => e.name.toLowerCase())).size === gz.length, "no system twice");
{ const out = gz.filter(e => { const s = X.parseSquare(e.square); return !s || !(e.x >= s.col - 1 && e.x <= s.col && e.y >= s.row - 1 && e.y <= s.row); }).map(e => e.name); t(out.length === 0, `every system inside its square (${out.slice(0, 5).join(", ")})`); }
// Where a system stands: one set out by its name lies in the square the listing (or its known world's book) gives it; one measured off the map lies on its own dot, by the square the listing gives it.
{ const raw = new Map(GZ.listed().map(r => [r[0], r])), listedSquare = e => { const r = raw.get(e.name); return `${r[1][0]}-${r[1].slice(1)}`; }, inside = (e, sq, slack = 0) => { const s = X.parseSquare(sq); return !!s && e.x >= s.col - 1 - slack && e.x <= s.col + slack && e.y >= s.row - 1 - slack && e.y <= s.row + slack; };
  const approx = gz.filter(e => e.approx), exact = gz.filter(e => !e.approx);
  const astray = approx.filter(e => { const want = e.known.length ? X.squareOfWorld({ slug: e.known[0] }) : listedSquare(e); return (e.square !== want) || !inside(e, want); }).map(e => e.name);
  t(astray.length === 0 && approx.length > 1000, `every system set out by its name lies inside its own square (${astray.slice(0, 5).join(", ")})`);
  // (Andelm IV: the listing has it two squares from where the map prints it.)
  const far = exact.filter(e => !e.known.length && e.name !== "Andelm IV" && !inside(e, listedSquare(e), 0.26)).map(e => e.name);
  t(exact.length >= 520 && far.length === 0, `a measured system lies in, or at the edge of, the square the listing gives it (${exact.length}; ${far.slice(0, 5).join(", ")})`);
  const pairs = []; for ( let i = 0; i < exact.length; i++ ) for ( let j = i + 1; j < exact.length; j++ ) if ( Math.hypot(exact[i].x - exact[j].x, exact[i].y - exact[j].y) < 0.03 ) pairs.push(`${exact[i].name}/${exact[j].name}`);
  t(pairs.length === 0, `no two measured systems on one dot (${pairs.slice(0, 5).join(", ")})`);
  const at = n => gz.find(e => e.name === n), apart = (a, b) => Math.hypot(at(a).x - at(b).x, at(a).y - at(b).y);
  t(apart("Tatooine", "Geonosis") < 0.06 && apart("Tatooine", "Rodia") > 0.3 && at("Savareen").approx === false && apart("Savareen", "Rodia") > 0.2, "Tatooine stands beside Geonosis on the dot they share; Rodia and Savareen on their own");
  t(apart("Malastare", "ZeHeth") > 0.1 && apart("Bimmisaari", "Charros") > 0.5 && apart("Cartao", "Pengalan") > 0.3 && apart("Druckenwell", "Kalarba") > 0.3 && apart("Scarif", "Molavar") > 0.1 && apart("Lucazec", "Maridun") > 0.4 && apart("Quellor", "Ailon") > 0.3 && apart("Datar", "Yinchorr") > 0.2 && apart("Murkhana", "Caluula") > 0.3 && apart("Colla IV", "Ktil") > 0.3, "neighbours that once shared a dot each have their own");
  t(inside(at("Endor"), "H-16") && at("Endor").x > 7.4 && inside(at("Glee Anselm"), "J-7") && at("Glee Anselm").x < 9.4 && at("Cathar").approx === false, "Endor and Glee Anselm on their dots");
}
{ const got = new Set(gz.flatMap(e => e.known)), lost = WORLDS.filter(w => X.squareOfWorld(w) && !got.has(w.slug)).map(w => w.name), twice = gz.flatMap(e => e.known).length - got.size; t(lost.length === 0 && twice === 0 && got.size >= 100, `the known worlds that have a square are each one system (${got.size}; missing: ${lost.join(", ")})`); }
t(gz.every(e => ["deepCore", ...X.REGION_ORDER, "unknown", "wildSpace"].includes(e.region)) && gz.find(e => e.name === "Mon Calamari").also.includes("Dac") && gz.find(e => e.name === "Tatooine").approx === false && gz.filter(e => !e.approx).length > 300 && gz.filter(e => e.approx).length > 1000, "each has a region; a system is found by its known world's name; a place read off a map is not approximate");
{ let close = 0; const by = new Map(); for ( const e of gz ) { if ( !by.has(e.square) ) by.set(e.square, []); by.get(e.square).push(e); } for ( const l of by.values() ) for ( let i = 0; i < l.length; i++ ) for ( let j = i + 1; j < l.length; j++ ) if ( (l[i].approx || l[j].approx) && (Math.hypot(l[i].x - l[j].x, l[i].y - l[j].y) < 0.03) ) close++; t(close === 0, "no system is set out on another's spot"); }
{ const a = GZ.setOut("O-9", [{ name: "Aa", region: "innerRim" }, { name: "Bb", region: "innerRim" }]), b = GZ.setOut("O-9", [{ name: "Bb", region: "innerRim" }, { name: "Aa", region: "innerRim" }]); t(same([...a].sort(), [...b].sort()) && a.get("Aa").x > 14 && a.get("Aa").x < 15 && a.get("Aa").y > 8 && a.get("Aa").y < 9, "set out by the names, whatever the order they come in"); }
const SY = await import(pathToFileURL(path.join(sys, "module/galaxy-systems.mjs")));
t(same(SY.found(["tatooine", "atoo", "naboo", "too"], "too"), [3, 0, 1]) && SY.found(["a"], "  ").length === 0 && SY.found(gz.map(e => e.name.toLowerCase()), "a", 40).length === 40, "search: names that begin with it first, then those that hold it, never more than asked");
t(same(SY.centredOn({ x: 0.5, y: 0.5 }, 3, { w: 800, h: 700 }), { k: 3, x: -0, y: -0 }) && SY.centredOn({ x: 0.75, y: 0.5 }, 2, { w: 800, h: 700 }).x === -400, "the view that puts a place in the middle");
t(same(SY.uncrowded([{ x: 0, y: 0, w: 40, h: 12 }, { x: 20, y: 4, w: 40, h: 12 }, { x: 100, y: 0, w: 30, h: 12 }]), [0, 2]), "names are kept only where they touch no other");
t(SY.toggled([], { name: "A" }).length === 1 && SY.toggled([{ name: "A" }, { name: "B" }], { name: "A" })[0].name === "B", "a highlight is added, or taken away if it was there");

console.log(`${pass} pass ${fail} fail`);
process.exit(fail ? 1 : 0);
