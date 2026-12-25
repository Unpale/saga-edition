/**
 * The standard grid of the galaxy and what lies on it: plain data and arithmetic, nothing of Foundry.
 *
 *     The grid has lettered columns across and numbered rows down; a square is named "R-16". Here a place on it is counted in
 *     squares from the top left corner of square A-1: square R-16 covers x 17 to 18 and y 15 to 16, and the crossing named by a
 *     square is its top left corner. A frame { ox, oy, sx, sy } says where the grid lies on a picture, as fractions of the
 *     picture (0 to 1): fx = ox + x * sx. The chart drawn by code has a frame that fits the whole grid; a picture of the GM's
 *     own gets one from two crossings the GM points at.
 *
 *     The known worlds' squares and the major hyperlanes are facts, kept as a name and a square. A hyperlane does nothing in
 *     the rules: it is drawn, no more. Names, regions and everything else about a known world are in worlds-data.mjs; the two
 *     are joined by name (squareOfWorld).
 */

/** Where the known worlds lie on the standard grid: a name and a square. (A world with no square here is placed by the GM.) */
export const SQUARES = {
  "Alderaan": "M-10", "Almas": "P-14", "Alpheridies": "O-8", "Arkania": "M-8", "Bakura": "G-16", "Bastion": "K-3",
  "Belnar": "M-9", "Bespin": "K-18", "Bestine IV": "M-14", "Bothawui": "R-14", "Caamas": "M-9", "Cadomai Prime": "R-3",
  "Callos": "M-17", "Cathar": "N-6", "Cato Neimoidia": "N-11", "Cerea": "I-16", "Champala": "L-8", "Chandrila": "L-9",
  "Christophsis": "Q-16", "Cona": "O-11", "Corellia": "M-11", "Corulag": "L-9", "Coruscant": "L-9", "Csilla": "F-8",
  "Dac": "U-6", "Dagobah": "M-19", "Daluuj": "U-13", "Dantooine": "L-4", "Despayre": "L-5", "Devaron": "M-13",
  "Dorin": "J-8", "Durace": "H-6", "Duro": "M-11", "Dxun": "O-9", "Eriadu": "M-18", "Felucia": "R-6",
  "Gamorr": "T-14", "Geonosis": "R-16", "Glee Anselm": "J-7", "Iego": "T-7", "Iktotch": "O-14", "Iol": "I-10",
  "Iridonia": "J-7", "Ithor": "M-6", "Kalee": "J-4", "Kamino": "S-15", "Kashyyyk": "P-9", "Kerkoidia": "N-15",
  "Kessel": "T-10", "Klatooine": "S-9", "Korriban": "R-5", "Kuat": "M-10", "Lehon": "G-11", "Lok": "Q-17",
  "Malachor V": "S-4", "Malastare": "N-16", "Manaan": "O-11", "Mechis III": "L-14", "Munto Codru": "T-6", "Mustafar": "L-19",
  "Muunilinst": "K-4", "Naboo": "O-17", "Nar Shaddaa": "S-12", "Nelvaan": "Q-16", "New Plympto": "M-11", "Nizon": "R-7",
  "Nyriaan": "N-7", "O'reen": "H-13", "Odryn": "N-7", "Onderon": "O-9", "Ord Adinorr": "R-7", "Ossus": "R-6",
  "Peragus II": "Q-4", "Phindar": "P-6", "Pleida": "M-6", "Polis Massa": "K-20", "Prakith": "K-10", "Ralltiir": "L-9",
  "Raxus Prime": "S-5", "Rodia": "R-16", "Ruusan": "P-11", "Ryloth": "R-17", "Salliche": "K-10", "Sembla": "S-5",
  "Skako": "L-9", "Socorro": "Q-17", "Sriluur": "S-8", "Sullust": "M-17", "Taris": "N-7", "Tatooine": "R-16",
  "Telerath": "N-7", "Telos IV": "Q-4", "Telti": "N-10", "Teth": "U-12", "The Forest Moon of Endor": "H-16", "Thyferra": "L-14",
  "Tirahnn": "N-8", "Toydaria": "R-11", "Trandosha": "P-9", "Utapau": "N-19", "Veroleem": "I-6", "Volik": "H-7",
  "Yavin 4": "P-6", "Zeltros": "O-10", "Zonama Sekot": "F-13"
};

/**
 * The major hyperlanes: the squares their worlds lie in, as listed (not in order, not complete), the square a lane is known to start
 * from, and squares it is known to pass (`via`: the squares of known worlds the rules' list of major hyperlanes names on it and the
 * route's own list leaves out: Corellia, and Tatooine's square, on the Run; Taris, Denon and Malastare on the Hydian Way). `path`: the lane's
 * course from end to end as points on the grid, read off a map of the galaxy; where there is one, it is the lane's line, and the squares
 * it runs through count as on the lane beside the listed ones.
 */
export const LANES = [
  { id: "perlemian", path: [[11.01, 8.99], [11.39, 8.8], [11.6, 8.64], [12.1, 8.3], [12.36, 8.19], [13, 7.94], [13.62, 7.8], [14.53, 7.89], [15.05, 7.84], [15.31, 7.78], [15.87, 7.66], [16.7, 7.28], [17.22, 6.58], [17.73, 5.74], [18.18, 5.03], [18.61, 4.37], [18.8, 4.18]],
    name: "Perlemian Trade Route", start: "L-9", via: [], squares: ["S-6","S-5"] },
  { id: "corellianRun", path: [[11.01, 8.99], [11.6, 9.02], [12, 9.2], [12.35, 9.6], [12.5, 10.2], [12.58, 10.85], [12.7, 11.13], [12.83, 11.47], [13.28, 12.16], [13.57, 12.43], [13.79, 12.61], [14.19, 13.08], [14.59, 13.51], [15.04, 13.95], [15.37, 14.32], [15.81, 14.74], [16.16, 15.13], [16.4, 15.38], [16.77, 15.75], [16.9, 15.89], [17.28, 16.3], [17.71, 16.61], [18.3, 17.01], [18.78, 17.28]],
    name: "Corellian Run", start: "L-9", via: ["M-11", "R-16"], squares: ["M-12","N-12","N-13","O-13","O-14","P-14","P-15","Q-16","R-17","S-17"] },
  { id: "hydian", path: [[18.38, 2.98], [17.66, 2.88], [16.8, 2.93], [16.35, 3.09], [16.06, 3.3], [15.62, 3.82], [15.3, 4.25], [15.09, 4.57], [14.83, 4.94], [14.46, 5.42], [13.71, 6.1], [13.57, 6.26], [12.9, 6.66], [11.97, 7.33], [11.72, 7.71], [11.55, 8.11], [11.6, 8.64], [11.97, 9.07], [12.4, 9.53], [12.61, 9.9], [12.64, 10.4], [12.83, 10.52], [12.99, 11.07], [13.18, 11.63], [13.28, 12.16], [13.32, 12.98], [13.3, 13.81], [13.25, 14.58], [13.2, 15.2], [13.12, 15.66], [12.88, 16.53], [12.56, 17.28], [11.9, 18.21], [11.71, 18.45], [11.1, 19.14], [10.28, 19.92], [9.95, 20.22]],
    name: "Hydian Way", start: "", via: ["N-7", "N-13", "N-16"], squares: ["S-3","M-7","M-17","M-18","L-19","L-20","K-20"] },
  { id: "rimma", path: [[10.96, 12.16], [11.04, 12.55], [11.25, 12.69], [11.3, 12.96], [11.66, 13.41], [11.87, 13.88], [11.98, 14.17], [12.2, 14.83], [12.3, 15.14], [12.47, 15.92], [12.56, 16.8], [12.56, 17.28], [12.61, 17.84], [12.61, 18.17], [12.64, 18.49], [12.68, 19.12], [12.63, 19.68], [12.66, 20.26]],
    name: "Rimma Trade Route", start: "", via: [], squares: ["K-13","L-13","L-14","L-15","M-15","M-16","M-17","M-18","M-19","M-20"] },
  { id: "tradeSpine", path: [[12.58, 10.85], [12.52, 11.4], [12.49, 11.77], [12.3, 12.2], [12.21, 12.53], [12.1, 12.82], [11.94, 13.65], [11.87, 13.88], [11.82, 14.05], [11.1, 14.93], [10.4, 15.87], [10.27, 16.41], [10.27, 16.8], [10.18, 17.1], [10.1, 17.39], [10.05, 17.49], [10.18, 17.89], [10.18, 18.19], [10.21, 19.12], [10.28, 19.92], [10.34, 20.43]],
    name: "Corellian Trade Spine", start: "M-11", via: [], squares: ["M-11","M-12","M-13","M-14","L-14","L-15","K-16","K-17","K-18","K-19","K-20"] }
];

/** Where on the grid a world lies, more exactly than its square, where that was read off a map of the galaxy (kept inside its own square). */
export const SPOTS = {
  "Coruscant": [11.02, 8.98], "Cathar": [13.83, 5.26], "Tirahnn": [13.64, 7.79], "Corellia": [12.57, 10.86], "Alderaan": [12.29, 9.06],
  "Kuat": [12.84, 9.6], "Devaron": [12.2, 12.73], "Thyferra": [11.66, 13.42], "Tatooine": [17.42, 15.73], "Rodia": [17.02, 15.65],
  "Geonosis": [17.46, 15.73], "Christophsis": [16.76, 15.76], "Ryloth": [17.71, 16.62], "Naboo": [14.34, 16.07], "Bothawui": [17.22, 13.34],
  "Kamino": [18.1, 14.31], "Socorro": [16.15, 16.67], "Nelvaan": [16.85, 15.98], "Gamorr": [19.44, 13.31], "Eriadu": [12.55, 17.29],
  "Sullust": [12.56, 16.81], "Malastare": [13.08, 15.84], "Bespin": [10.05, 17.47], "Mustafar": [11.18, 18.85], "Dagobah": [12.64, 18.51],
  "Utapau": [13.05, 18.84], "Polis Massa": [10.69, 19.73], "Kerkoidia": [13.84, 14.94], "Kashyyyk": [15.72, 8.89], "Onderon": [14.71, 8.82],
  "Yavin 4": [15.58, 5.02], "Korriban": [17.16, 4.35], "Felucia": [17.8, 5.2], "Dac": [20.07, 5.7], "Kessel": [19.36, 9.1],
  "Nar Shaddaa": [18.03, 11.06], "Toydaria": [17.71, 10.71], "Manaan": [14.18, 10.44], "Telos IV": [16.06, 3.3], "Peragus II": [16.8, 3.07],
  "Taris": [13.72, 6.1], "Ossus": [17.98, 5.81], "Iego": [19.26, 6.5], "Klatooine": [18.74, 8.04], "Sriluur": [18.73, 7.86],
  "Teth": [20.11, 11.09], "Trandosha": [15.68, 8.89], "Cato Neimoidia": [13.18, 10.37], "Zeltros": [14.53, 9.7], "Cona": [14.27, 10.2],
  "Ruusan": [15.91, 10.02], "Cadomai Prime": [17.68, 2.88], "Malachor V": [18.2, 3.76], "Raxus Prime": [18.69, 4.89], "Sembla": [18.16, 4.64],
  "Munto Codru": [19.95, 5.35], "Dantooine": [11.02, 3.42], "Bastion": [10.11, 2.54], "Csilla": [5.07, 7.78], "Bakura": [6.62, 15.71],
  "The Forest Moon of Endor": [7.57, 15.83], "Muunilinst": [10.19, 3.5], "Ithor": [12.1, 5.79], "Lehon": [6.4, 10.86], "Zonama Sekot": [5.9, 12.51],
  "Kalee": [9.36, 3.34], "Dorin": [9.58, 7.07], "Glee Anselm": [9.19, 6.61], "Iridonia": [9.84, 6.07], "Prakith": [10.55, 9.89],
  "Champala": [11.71, 7.71], "Cerea": [8.57, 15.64], "Alpheridies": [14.61, 7.17], "Arkania": [12.09, 7.98], "Caamas": [12.13, 8.93],
  "Mechis III": [11.93, 13.66], "Telti": [13.87, 9.07], "Daluuj": [20.32, 12.15], "Phindar": [15.22, 5.98], "Iktotch": [14.19, 13.1],
  "Skako": [11.76, 8.9]
};

/**
 * How the galaxy is laid out on the grid, for the chart drawn by code: its middle, how far out each region's band ends (in
 * squares from the middle, from where the known worlds of each region lie), the side no chart covers (a wedge to the west:
 * half its angle in degrees, and how far from the middle it begins), the room left around the squares in use, and the worlds
 * everybody knows: the first list is named on the chart at any size, the second from a closer view, the rest closer still.
 */
export const LAYOUT = {
  centre: { x: 11.3, y: 10.2 }, margin: 1,
  // The squares the standard grid has: lettered A to X across, numbered 1 to 22 down.
  grid: { cols: 24, rows: 22 },
  bands: [{ id: "deepCore", r: 0.9 }, { id: "core", r: 1.75 }, { id: "colonies", r: 2.6 }, { id: "innerRim", r: 3.6 }, { id: "expansion", r: 4.3 }, { id: "midRim", r: 6.6 }, { id: "outerRim", r: 10.6 }, { id: "wildSpace", r: 11.6 }],
  // The side no chart covers: a wedge to the west, so many degrees above west and below it, from so far out.
  unknown: { up: 62, down: 54, from: 4.2 },
  known: [["Coruscant", "Corellia", "Alderaan", "Tatooine", "Naboo", "Kashyyyk", "Kessel", "Bespin", "Dagobah", "Dantooine", "Yavin 4", "Dac", "Kamino", "Korriban", "Csilla", "Bastion", "Eriadu"],
    ["Kuat", "Mustafar", "Geonosis", "Ryloth", "Sullust", "Nar Shaddaa", "Ossus", "Bothawui", "Rodia", "Utapau", "Felucia", "Malastare", "Taris", "Onderon", "The Forest Moon of Endor", "Bakura", "Muunilinst", "Ithor", "Chandrila", "Duro",
      "Cato Neimoidia", "Thyferra", "Toydaria", "Trandosha", "Telos IV", "Polis Massa", "Lehon", "Zonama Sekot", "Manaan", "Iridonia", "Dorin", "Malachor V"]]
};

/* -------------------------------------------- */
/*  Squares                                     */
/* -------------------------------------------- */

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
/** A square's column (A is 1) and row. Null: not a square's name. */
export function parseSquare(name) {
  const m = /^\s*([A-Za-z])\s*-?\s*(\d{1,2})\s*$/.exec(String(name ?? ""));
  return m ? { col: LETTERS.indexOf(m[1].toUpperCase()) + 1, row: Number(m[2]) } : null;
}
export const squareName = (col, row) => `${LETTERS[col - 1] ?? "?"}-${row}`;
export const letterOf = col => LETTERS[col - 1] ?? "";
/** The middle of a square, and the crossing it names (its top left corner), in squares from the corner of A-1. */
export const squareMiddle = name => { const s = parseSquare(name); return s ? { x: s.col - 0.5, y: s.row - 0.5 } : null; };
export const crossingOf = (col, row) => ({ x: col - 1, y: row - 1 });
/** The square a place lies in. */
export const squareAt = ({ x, y }) => squareName(Math.floor(x) + 1, Math.floor(y) + 1);

/** The columns and rows in use by what is on the grid (worlds and lanes), and the same with the layout's room around them, as places. */
export function extent(squares = SQUARES, lanes = LANES, layout = LAYOUT) {
  const all = [...Object.values(squares), ...lanes.flatMap(l => [l.start, ...l.via, ...l.squares])].map(parseSquare).filter(Boolean);
  const cols = all.map(s => s.col), rows = all.map(s => s.row), used = { c0: Math.min(...cols), c1: Math.max(...cols), r0: Math.min(...rows), r1: Math.max(...rows) };
  // Room for the galaxy itself as well: out to the end of its rim, as far as the grid goes (it begins at A and at 1).
  const rim = layout.bands.find(b => b.id === "outerRim")?.r ?? 0, c = layout.centre;
  return { ...used, x0: Math.max(0, Math.floor(Math.min(used.c0 - 1 - layout.margin, c.x - rim - 0.6))), y0: Math.max(0, Math.floor(Math.min(used.r0 - 1 - layout.margin, c.y - rim - 0.6))),
    x1: Math.max(layout.grid?.cols ?? 0, Math.ceil(Math.max(used.c1 + layout.margin, c.x + rim + 0.6))), y1: Math.max(layout.grid?.rows ?? 0, Math.ceil(Math.max(used.r1 + layout.margin, c.y + rim + 0.6))) };
}

/* -------------------------------------------- */
/*  Frames: the grid on a picture               */
/* -------------------------------------------- */

/** The frame that fits an extent of the grid to the whole picture. */
export const frameOf = e => { const sx = 1 / (e.x1 - e.x0), sy = 1 / (e.y1 - e.y0); return { ox: -e.x0 * sx, oy: -e.y0 * sy, sx, sy }; };

/**
 * The frame two crossings give: where each was pointed at on the picture (fractions) and which it is (a place on the grid).
 * Null: they do not say it (the same column or row twice, or the picture would be mirrored).
 */
export function frameFrom(p1, c1, p2, c2) {
  if ( (c1.x === c2.x) || (c1.y === c2.y) ) return null;
  const sx = (p2.x - p1.x) / (c2.x - c1.x), sy = (p2.y - p1.y) / (c2.y - c1.y);
  if ( !(sx > 0) || !(sy > 0) || !Number.isFinite(sx + sy) ) return null;
  return { ox: p1.x - (c1.x * sx), oy: p1.y - (c1.y * sy), sx, sy };
}

/** A place on the grid as a place on the picture, and back. */
export const toPicture = (f, { x, y }) => ({ x: f.ox + (x * f.sx), y: f.oy + (y * f.sy) });
export const toGrid = (f, { x, y }) => ({ x: (x - f.ox) / f.sx, y: (y - f.oy) / f.sy });
/** A frame as it is kept: four numbers, or nothing. */
export const cleanFrame = f => (f && [f.ox, f.oy, f.sx, f.sy].every(Number.isFinite) && (f.sx > 0) && (f.sy > 0)) ? { ox: f.ox, oy: f.oy, sx: f.sx, sy: f.sy } : null;

/* -------------------------------------------- */
/*  Worlds on their squares                     */
/* -------------------------------------------- */

const slug = name => String(name ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const BY_SLUG = new Map(Object.entries(SQUARES).map(([name, square]) => [slug(name), { name, square }]));
/** How well known a world is: 0 everybody knows it, 1 many do, 2 the rest. */
export const tierOf = (name, layout = LAYOUT) => { const s = slug(name), at = layout.known.findIndex(list => list.some(n => slug(n) === s)); return (at < 0) ? layout.known.length : at; };
/** The square of a known world, joined by its name. Null: it has none. */
export const squareOfWorld = world => BY_SLUG.get(world?.slug ?? slug(world?.name ?? world))?.square ?? null;

const hash = text => { let h = 2166136261; for ( const c of String(text) ) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0; return h; };

/**
 * Where the worlds of one square sit in it, so that they do not lie on top of each other: the best known keeps the middle,
 * the others stand around it, always the same way for the same names.
 * @returns {Map<string, {x: number, y: number}>}  by name, as an offset from the square's middle, in squares
 */
export function spread(names, square = "", layout = LAYOUT) {
  const sorted = [...names].sort((a, b) => (tierOf(a, layout) - tierOf(b, layout)) || a.localeCompare(b)), out = new Map();
  const middle = (sorted.length === 1) || (tierOf(sorted[0], layout) < layout.known.length), around = middle ? sorted.slice(1) : sorted;
  if ( middle ) out.set(sorted[0], { x: 0, y: 0 });
  const turn = ((hash(square) % 360) * Math.PI) / 180, far = (around.length > 4) ? 0.34 : 0.3;
  around.forEach((name, i) => { const a = turn + ((2 * Math.PI * i) / around.length); out.set(name, { x: Math.round(Math.cos(a) * far * 1000) / 1000, y: Math.round(Math.sin(a) * far * 1000) / 1000 }); });
  return out;
}

const PLACES = (() => {
  const by = {}, out = new Map();
  for ( const [name, square] of Object.entries(SQUARES) ) (by[square] ??= []).push(name);
  const inside = (v, mid) => Math.min(mid + 0.44, Math.max(mid - 0.44, v));
  for ( const [square, names] of Object.entries(by) ) {
    const m = squareMiddle(square), free = names.filter(n => !SPOTS[n]);
    for ( const n of names ) if ( SPOTS[n] ) out.set(slug(n), { x: inside(SPOTS[n][0], m.x), y: inside(SPOTS[n][1], m.y) });
    for ( const [name, o] of spread(free, square) ) out.set(slug(name), { x: m.x + o.x, y: m.y + o.y });
  }
  return out;
})();
/** Where a known world lies on the grid. Null: it has no square. */
export const placeOfWorld = world => PLACES.get(world?.slug ?? slug(world?.name ?? world)) ?? null;

/* -------------------------------------------- */
/*  Hyperlanes                                  */
/* -------------------------------------------- */

/**
 * A lane's squares as one path outward from the core: laid along the line they mostly follow, begun at the end nearer its known
 * start (or nearer the galaxy's middle), with the start put in front.
 * @returns {{x: number, y: number}[]}  the middles of its squares, in order
 */
export function lanePath(lane, layout = LAYOUT) {
  if ( lane.path?.length ) return lane.path.map(([x, y]) => ({ x, y }));
  const names = [...new Set([...(lane.via ?? []), ...lane.squares])].filter(n => n !== lane.start), pts = names.map(squareMiddle).filter(Boolean);
  if ( !pts.length ) return [];
  const mx = pts.reduce((s, p) => s + p.x, 0) / pts.length, my = pts.reduce((s, p) => s + p.y, 0) / pts.length;
  let sxx = 0, syy = 0, sxy = 0;
  for ( const p of pts ) { sxx += (p.x - mx) ** 2; syy += (p.y - my) ** 2; sxy += (p.x - mx) * (p.y - my); }
  const a = 0.5 * Math.atan2(2 * sxy, sxx - syy), ux = Math.cos(a), uy = Math.sin(a);
  const path = pts.map(p => ({ p, t: ((p.x - mx) * ux) + ((p.y - my) * uy) })).sort((m, n) => m.t - n.t).map(m => m.p);
  const from = squareMiddle(lane.start) ?? layout.centre, far = p => Math.hypot(p.x - from.x, p.y - from.y);
  if ( far(path[0]) > far(path.at(-1)) ) path.reverse();
  return lane.start ? [squareMiddle(lane.start), ...path] : path;
}

/** The squares a lane runs through: those its traced course crosses, and those listed for it. */
export function laneSquares(lane) {
  const out = new Set([lane.start, ...(lane.via ?? []), ...(lane.squares ?? [])].filter(Boolean)), p = lane.path ?? [];
  for ( let i = 1; i < p.length; i++ ) { const n = Math.max(1, Math.ceil(Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]) / 0.05)); for ( let k = 0; k <= n; k++ ) out.add(squareAt({ x: p[i - 1][0] + ((p[i][0] - p[i - 1][0]) * k / n), y: p[i - 1][1] + ((p[i][1] - p[i - 1][1]) * k / n) })); }
  return out;
}

/** One smooth line through points, as the `d` of an SVG path. `at` turns a point into the drawing's own numbers. */
export function smoothPath(points, at = p => p) {
  const P = points.map(at), n = v => Math.round(v * 100) / 100;
  if ( P.length < 2 ) return "";
  let d = `M${n(P[0].x)} ${n(P[0].y)}`;
  // The way the line heads at each point is toward the next from the one before; how far it holds to that is a third of the leg, so a long leg beside a short one does not swing wide.
  const heading = i => { const a = P[i - 1] ?? P[i], b = P[i + 1] ?? P[i], l = Math.hypot(b.x - a.x, b.y - a.y) || 1; return { x: (b.x - a.x) / l, y: (b.y - a.y) / l }; };
  for ( let i = 0; i < P.length - 1; i++ ) {
    const p1 = P[i], p2 = P[i + 1], leg = Math.hypot(p2.x - p1.x, p2.y - p1.y) / 3, h1 = heading(i), h2 = heading(i + 1);
    d += ` C${n(p1.x + (h1.x * leg))} ${n(p1.y + (h1.y * leg))} ${n(p2.x - (h2.x * leg))} ${n(p2.y - (h2.y * leg))} ${n(p2.x)} ${n(p2.y)}`;
  }
  return d;
}

/**
 * A path of squares' middles with its steps eased, so that a lane which goes from square to square does not look like stairs:
 * each point but the ends moves toward its neighbours, where those are near (`near` squares at most).
 */
export function eased(points, { near = 2.3, times = 2 } = {}) {
  let P = points.map(p => ({ ...p }));
  const close = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) <= near;
  for ( let t = 0; t < times; t++ ) P = P.map((p, i) => {
    const a = P[i - 1], b = P[i + 1];
    if ( !a || !b || !close(a, p) || !close(b, p) ) return p;
    return { x: (a.x + (2 * p.x) + b.x) / 4, y: (a.y + (2 * p.y) + b.y) / 4 };
  });
  return P;
}

/** The point halfway along a path of points (by length), for a lane's name. */
export function midway(points) {
  const legs = points.slice(1).map((p, i) => Math.hypot(p.x - points[i].x, p.y - points[i].y)), half = legs.reduce((s, l) => s + l, 0) / 2;
  let gone = 0;
  for ( let i = 0; i < legs.length; i++ ) { if ( (gone + legs[i]) >= half ) { const t = legs[i] ? (half - gone) / legs[i] : 0; return { x: points[i].x + ((points[i + 1].x - points[i].x) * t), y: points[i].y + ((points[i + 1].y - points[i].y) * t) }; } gone += legs[i]; }
  return points[0] ?? null;
}

/* -------------------------------------------- */
/*  The galaxy itself                           */
/* -------------------------------------------- */

/** Whether a place lies in the side no chart covers. */
export function inUnknown({ x, y }, layout = LAYOUT) {
  const dx = x - layout.centre.x, dy = y - layout.centre.y, away = Math.hypot(dx, dy);
  const turn = (Math.atan2(dy, -dx) * 180) / Math.PI;
  return (away >= layout.unknown.from) && (dx < 0) && (turn <= layout.unknown.down) && (turn >= -layout.unknown.up);
}

/** The region a place lies in, by the layout alone. */
export function regionAt(p, layout = LAYOUT) {
  if ( inUnknown(p, layout) ) return "unknown";
  const away = Math.hypot(p.x - layout.centre.x, p.y - layout.centre.y);
  return layout.bands.find(b => away <= b.r)?.id ?? layout.bands.at(-1).id;
}

/**
 * The regions as they lie: crescents about the Deep Core, open to the west, where everything is the Unknown Regions. Read off a map of the galaxy's
 * territories as numbers: its own grid gave the place of every point (columns B to V and rows 2 to 20 of the standard grid are lettered and numbered
 * on it). `edges[k][j]`: how far from the middle region k (after the Deep Core: REGION_ORDER) ends, looking out at `angles[j]` degrees (0 east, 90 south);
 * `deep`: the Deep Core's disc (it lies a little east of the middle the crescents turn about); `back`: how far the Core Worlds reach on the side where the crescents are open; `fringe`: the width of Wild Space beyond.
 */
export const REGION_ORDER = ["core", "colonies", "innerRim", "expansion", "midRim", "outerRim"];
export const REGION_SHAPES = {
  centre: { x: 10.54, y: 10.27 }, deep: { x: 10.98, y: 10.45, r: 1.17 }, back: 1.09, fringe: 0.5,
  angles: [-125,-112,-90,-67,-45,-22,0,22,45,67,90,112,135,148],
  edges: [
    [1.67,1.7,1.68,1.86,2.68,2.3,2.38,2.47,2.3,2.34,2.08,1.98,1.63,1.32],
    [2.01,2.45,2.87,2.65,2.88,3.11,3.08,3.22,3.22,2.81,2.66,2.69,2.7,1.73],
    [2.48,3.11,2.95,3.34,4.03,4.55,4.09,4.03,4.38,3.8,3.63,3.57,3.61,1.96],
    [3.11,3.86,3.28,3.97,4.84,5.07,5.47,5.53,5.99,5.53,5.3,4.61,4.26,2.13],
    [3.8,4.72,4.72,5.07,5.41,7.95,7.66,8.12,8.06,7.37,6.57,6.51,5.36,2.3],
    [3.86,5.07,9.56,9.79,11.52,10.71,9.97,11.06,11.52,10.6,10.37,9.22,7.14,2.48]
  ]
};

/** How far out region k ends in a direction (degrees), or null where the crescents are open. (A smooth curve through the distances read.) */
export function shapeEdge(k, degrees, shapes = REGION_SHAPES) {
  const a = shapes.angles, t = ((((degrees + 180) % 360) + 360) % 360) - 180;
  if ( (t < a[0]) || (t > a.at(-1)) ) return null;
  const j = Math.max(0, a.findLastIndex(x => x <= t)), n = Math.min(a.length - 1, j + 1), e = shapes.edges[k];
  if ( n === j ) return e[j];
  const h = a[n] - a[j], f = (t - a[j]) / h, slope = i => (i <= 0) ? (e[1] - e[0]) / (a[1] - a[0]) : (i >= a.length - 1) ? (e[i] - e[i - 1]) / (a[i] - a[i - 1]) : (e[i + 1] - e[i - 1]) / (a[i + 1] - a[i - 1]);
  const f2 = f * f, f3 = f2 * f, curve = (((2 * f3) - (3 * f2) + 1) * e[j]) + ((f3 - (2 * f2) + f) * h * slope(j)) + (((-2 * f3) + (3 * f2)) * e[n]) + ((f3 - f2) * h * slope(n));
  return Math.max(Math.min(e[j], e[n]) * 0.9, curve);
}

/** The region a place lies in, by those shapes. */
export function regionOf(p, shapes = REGION_SHAPES) {
  const dx = p.x - shapes.centre.x, dy = p.y - shapes.centre.y, r = Math.hypot(dx, dy), t = (Math.atan2(dy, dx) * 180) / Math.PI;
  if ( Math.hypot(p.x - shapes.deep.x, p.y - shapes.deep.y) <= shapes.deep.r ) return "deepCore";
  if ( shapeEdge(0, t, shapes) === null ) return (r <= shapes.back) ? "core" : "unknown";
  const k = REGION_ORDER.findIndex((z, i) => r <= shapeEdge(i, t, shapes));
  return (k >= 0) ? REGION_ORDER[k] : (r <= (shapeEdge(REGION_ORDER.length - 1, t, shapes) + shapes.fringe)) ? "wildSpace" : "beyond";
}

/**
 * The galaxy's disc under the regions, as numbers measured off a map of the galaxy (the brightness of its star cloud alone, read in rings round its bright
 * middle and round each ring): a full, luminous disc with faint arms, not threads on black. `centre`: the bright middle, which the arms wind about;
 * `rim`: the circle the disc ends at; `core`: the bright bar, its half length and half width in squares and its tilt in degrees; `light`: the cloud's
 * light at a distance from the middle before the bar's own is added (fitted so that what is drawn falls off as the map's cloud does); `arms`: sets of
 * arms that wind as one, each set `count` arms evenly round, the first passing `angle` degrees (0 east, 90 south) at distance `at`, winding outward
 * clockwise at `pitch` degrees, between distances `from` and `to`, its `weight` how much it lifts the light on the arm and dims it between two. (On
 * the map three arms at 8 degrees and four at 11 show clearly; the inner pair is the oval about the bar.)
 */
export const DISC = {
  centre: { x: 10.68, y: 10.46 }, rim: { x: 10.9, y: 10.5, r: 11.5 }, core: { long: 2.8, short: 2.25, tilt: -35 },
  light: [[0, 0.827], [1, 0.671], [2, 0.65], [3, 0.744], [4, 0.822], [5, 0.745], [6, 0.72], [7, 0.669], [8, 0.652], [9, 0.6], [10, 0.581], [11, 0.48], [12, 0.526], [13, 0.279]],
  arms: [{ count: 2, at: 6, angle: 10, pitch: 37, from: 4.8, to: 8.5, weight: 0.05 }, { count: 3, at: 7.5, angle: 21, pitch: 8.1, from: 4.5, weight: 0.06 }, { count: 4, at: 9, angle: -6, pitch: 11.2, from: 7.5, weight: 0.1 }]
};

/** The direction (degrees) the first arm of a set passes at a distance from the middle. */
export const armAngle = (set, r) => set.angle + ((Math.log(Math.max(0.05, r) / set.at) / Math.tan((set.pitch * Math.PI) / 180)) * 180) / Math.PI;

/** The middle line of arm k of a set, as places on the grid from its start to a distance. */
export function armLine(set, k = 0, disc = DISC, to = 12.5, step = 0.1) {
  const out = [];
  for ( let r = set.from; r <= Math.min(to, set.to ?? to) + 1e-9; r += step ) { const d = ((armAngle(set, r) + ((k * 360) / set.count)) * Math.PI) / 180; out.push({ x: disc.centre.x + (Math.cos(d) * r), y: disc.centre.y + (Math.sin(d) * r) }); }
  return out;
}

/**
 * The disc's light at a place, before any cloud is put in it: `v` 0 to 1, `core` 0 to 1 how much of it is the creamy bar, and `arm` from 1 on the
 * middle of an arm to -1 midway between two. Beyond the rim it fades. (`turn` degrees and `push` squares let whoever draws it ruffle the arms, `lift`
 * strengthen or weaken them, `edge` move the rim.)
 */
export function discLight(p, disc = DISC, { turn = 0, push = 0, lift = 1, edge = 0 } = {}) {
  const dx = p.x - disc.centre.x, dy = p.y - disc.centre.y, r = Math.max(0, Math.hypot(dx, dy) + push), t = ((Math.atan2(dy, dx) * 180) / Math.PI) + turn, L = disc.light;
  const j = Math.max(0, L.findLastIndex(q => q[0] <= r)), n = Math.min(L.length - 1, j + 1), f = (n === j) ? 0 : Math.min(1, (r - L[j][0]) / (L[n][0] - L[j][0]));
  let v = (L[j][1] * (1 - f)) + (L[n][1] * f), arms = 0, most = 0;
  for ( const set of disc.arms ) { const on = Math.max(0, Math.min(1, (r - set.from) / 1.5)) * ((set.to === undefined) ? 1 : Math.max(0, Math.min(1, (set.to - r) / 1.5))); arms += set.weight * on * Math.cos((set.count * (t - armAngle(set, r)) * Math.PI) / 180); most += set.weight * on; }
  v *= 1 + (arms * lift);
  const tilt = (disc.core.tilt * Math.PI) / 180, u = (dx * Math.cos(tilt)) + (dy * Math.sin(tilt)), w = (dy * Math.cos(tilt)) - (dx * Math.sin(tilt)), core = Math.exp(-(((u / disc.core.long) ** 2) + ((w / disc.core.short) ** 2)));
  const out = Math.hypot(p.x - disc.rim.x, p.y - disc.rim.y) - disc.rim.r - edge;
  if ( out > 0 ) v *= Math.max(0.04, 1 - (out / 1.3));
  return { v: Math.max(0, Math.min(1, v + (core * 0.12))), core, arm: most ? arms / most : 0 };
}
