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
t(same(X.placeOfWorld("Coruscant"), X.squareMiddle("L-9")) && same(X.placeOfWorld("Tatooine"), X.squareMiddle("R-16")) && same(X.placeOfWorld("Corellia"), X.squareMiddle("M-11")), "the well-known keep the middle");
const sp = X.spread(["Corulag", "Coruscant", "Chandrila", "Skako", "Ralltiir"], "L-9");
t(same(sp.get("Coruscant"), { x: 0, y: 0 }) && [...sp.values()].filter(o => o.x || o.y).every(o => Math.abs(Math.hypot(o.x, o.y) - 0.3) < 0.01) && same([...X.spread(["Skako", "Coruscant", "Ralltiir", "Corulag", "Chandrila"], "L-9")].sort(), [...sp].sort()), "the others stand around it, the same way whatever the order");
t(same([...X.spread(["Nowhere"], "B-2")], [["Nowhere", { x: 0, y: 0 }]]) && [...X.spread(["Aa", "Bb"], "B-2").values()].every(o => Math.hypot(o.x, o.y) > 0.2), "one alone in the middle; two unknown ones apart");
t(X.tierOf("Coruscant") === 0 && X.tierOf("Kuat") === 1 && X.tierOf("Skako") === 2, "how well known");
for ( const n of X.LAYOUT.known.flat() ) t(n in X.SQUARES, `${n} of the well-known has a square`);

// Hyperlanes: in order, from their start, outward.
const order = id => X.lanePath(X.LANES.find(l => l.id === id)).map(X.squareAt);
t(order("perlemian").join(" ") === "L-9 S-6 S-5", "the Perlemian from its start to its far end");
t(order("corellianRun").slice(0, 3).join(" ") === "L-9 M-11 M-12" && order("corellianRun").at(-1) === "S-17", "the Run from the capital through its namesake outward");
t(order("tradeSpine")[0] === "M-11" && order("tradeSpine").at(-1) === "K-20" && order("tradeSpine").filter(s => s === "M-11").length === 1, "the Spine from its start, which is not counted twice");
t(order("rimma")[0] === "K-13" && order("rimma").at(-1) === "M-20" && order("rimma").includes("M-18") && order("hydian").includes("M-18"), "the Rimma outward; both it and the Hydian Way by the same square");
t(same(order("hydian").slice().sort(), ["K-20", "L-19", "L-20", "M-17", "M-18", "M-7", "S-3"]) && ["S-3", "K-20"].includes(order("hydian")[0]) && Math.abs(order("hydian").indexOf("M-7") - order("hydian").indexOf("S-3")) === 1, "the Hydian Way end to end");
for ( const l of X.LANES ) { const p = X.lanePath(l); let far = 0; for ( let i = 1; i < p.length; i++ ) far = Math.max(far, Math.hypot(p[i].x - p[i - 1].x, p[i].y - p[i - 1].y)); t(p.length >= 3 && new Set(p.map(X.squareAt)).size === p.length, `${l.id}: every square once`); }
const d = X.smoothPath([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }]);
t(d.startsWith("M0 0 C") && d.endsWith(" 10 10") && (d.match(/C/g) ?? []).length === 2 && X.smoothPath([{ x: 1, y: 1 }]) === "", "one smooth line through the points");
const ez = X.eased([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 9, y: 1 }]);
t(same(ez[0], { x: 0, y: 0 }) && same(ez.at(-1), { x: 9, y: 1 }) && ez[1].y > 0 && same(ez[2], { x: 1, y: 1 }), "steps are eased, ends and far-apart points stay");
t(same(X.midway([{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }]), { x: 4, y: 0 }) && same(X.midway([{ x: 0, y: 0 }, { x: 10, y: 0 }]), { x: 5, y: 0 }), "halfway along");

// The galaxy: its regions by the layout, the side no chart covers, the same stars every time.
const c = X.LAYOUT.centre;
t(X.regionAt(c) === "deepCore" && X.regionAt(X.squareMiddle("L-9")) === "core" && X.regionAt(X.squareMiddle("R-16")) === "outerRim" && X.regionAt({ x: c.x + 30, y: c.y }) === "wildSpace", "bands outward");
t(X.inUnknown(X.squareMiddle("F-8")) && X.regionAt(X.squareMiddle("F-13")) === "unknown" && !X.inUnknown(X.squareMiddle("H-16")) && !X.inUnknown(X.squareMiddle("L-9")) && !X.inUnknown({ x: c.x + 8, y: c.y }), "the uncharted side is to the west, beyond the middle");
for ( let i = 1; i < X.LAYOUT.bands.length; i++ ) t(X.LAYOUT.bands[i].r > X.LAYOUT.bands[i - 1].r, `band ${X.LAYOUT.bands[i].id} lies outside the one before`);
const lang = JSON.parse(fs.readFileSync(path.join(sys, "lang/en.json"), "utf8")).SAGA.Galaxy;
for ( const b of X.LAYOUT.bands ) t(typeof lang.region[b.id] === "string", `region ${b.id} has its name`);
const s1 = X.stars(), s2 = X.stars();
t(s1.length === s2.length && same(s1.slice(0, 50), s2.slice(0, 50)) && !same(X.stars(7).slice(0, 5), s1.slice(0, 5)) && s1.every(s => Math.hypot(s.x, s.y) < 13 && s.b >= 0 && s.b <= 1), "the same stars for the same seed");

// The words the ground asks for, and that it is listed.
const src = fs.readFileSync(path.join(sys, "module/galaxy-chart.mjs"), "utf8"), word = k => k.split(".").reduce((o, x) => o?.[x], lang);
for ( const [, k] of src.matchAll(/\bG\("([\w.]+)"/g) ) t(typeof word(k) === "string", `words ${k}`);
for ( const k of ["grid.first", "grid.second", "grid.cornerOne", "grid.cornerTwo", "grid.placed", "grid.placedNone"] ) t(typeof word(k) === "string", `words ${k}`);
t(JSON.parse(fs.readFileSync(path.join(sys, "system.json"), "utf8")).styles.includes("styles/galaxy-chart.css"), "the stylesheet is listed");
console.log(`${pass} pass ${fail} fail`);
process.exit(fail ? 1 : 0);
