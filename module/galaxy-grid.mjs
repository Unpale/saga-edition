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
 * from, and squares it is known to pass. lanePath() puts them in order.
 */
export const LANES = [
  { id: "perlemian", name: "Perlemian Trade Route", start: "L-9", via: [], squares: ["S-6","S-5"] },
  { id: "corellianRun", name: "Corellian Run", start: "L-9", via: ["M-11"], squares: ["M-12","N-12","N-13","O-13","O-14","P-14","P-15","Q-16","R-17","S-17"] },
  { id: "hydian", name: "Hydian Way", start: "", via: [], squares: ["S-3","M-7","M-17","M-18","L-19","L-20","K-20"] },
  { id: "rimma", name: "Rimma Trade Route", start: "", via: [], squares: ["K-13","L-13","L-14","L-15","M-15","M-16","M-17","M-18","M-19","M-20"] },
  { id: "tradeSpine", name: "Corellian Trade Spine", start: "M-11", via: [], squares: ["M-11","M-12","M-13","M-14","L-14","L-15","K-16","K-17","K-18","K-19","K-20"] }
];

/**
 * How the galaxy is laid out on the grid, for the chart drawn by code: its middle, how far out each region's band ends (in
 * squares from the middle, from where the known worlds of each region lie), the side no chart covers (a wedge to the west:
 * half its angle in degrees, and how far from the middle it begins), the room left around the squares in use, and the worlds
 * everybody knows: the first list is named on the chart at any size, the second from a closer view, the rest closer still.
 */
export const LAYOUT = {
  centre: { x: 11, y: 9.5 }, margin: 1,
  bands: [{ id: "deepCore", r: 0.75 }, { id: "core", r: 1.9 }, { id: "colonies", r: 2.7 }, { id: "innerRim", r: 3.7 }, { id: "expansion", r: 4.7 }, { id: "midRim", r: 6.6 }, { id: "outerRim", r: 9.9 }, { id: "wildSpace", r: 10.9 }],
  unknown: { half: 51, from: 2.2 },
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
    x1: Math.ceil(Math.max(used.c1 + layout.margin, c.x + rim + 0.6)), y1: Math.ceil(Math.max(used.r1 + layout.margin, c.y + rim + 0.6)) };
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
  for ( const [square, names] of Object.entries(by) ) { const m = squareMiddle(square); for ( const [name, o] of spread(names, square) ) out.set(slug(name), { x: m.x + o.x, y: m.y + o.y }); }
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
  return (away >= layout.unknown.from) && (dx < 0) && (Math.abs(Math.atan2(dy, -dx)) <= ((layout.unknown.half * Math.PI) / 180));
}

/** The region a place lies in, by the layout alone. */
export function regionAt(p, layout = LAYOUT) {
  if ( inUnknown(p, layout) ) return "unknown";
  const away = Math.hypot(p.x - layout.centre.x, p.y - layout.centre.y);
  return layout.bands.find(b => away <= b.r)?.id ?? layout.bands.at(-1).id;
}

/**
 * The haze of stars of a spiral galaxy seen from above, always the same for the same seed: a bright middle, a bar, and arms
 * winding outward.
 * @returns {{x: number, y: number, b: number}[]}  places as offsets from the middle in squares, and a brightness 0 to 1
 */
export function stars(seed = 20770525, count = 9000, reach = 10.2) {
  let s = seed >>> 0;
  const rnd = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const bell = () => (rnd() + rnd() + rnd() - 1.5) / 1.5, out = [];
  for ( let i = 0; i < count; i++ ) {
    const kind = rnd();
    if ( kind < 0.22 ) { const r = Math.abs(bell()) * 1.9, a = rnd() * 2 * Math.PI; out.push({ x: Math.cos(a) * r * 1.25, y: Math.sin(a) * r * 0.9, b: 0.5 + (rnd() * 0.5) }); continue; }
    const arm = Math.floor(rnd() * 4), t = rnd() ** 0.62, r = 1.1 + (t * (reach - 1.1)), wind = (arm * Math.PI / 2) + (r * 0.36) + (bell() * (0.2 + ((arm % 2) * 0.1)));
    const loose = (kind > 0.86) ? rnd() * 2 * Math.PI : wind;
    out.push({ x: (Math.cos(loose) * r) + (bell() * 0.25), y: (Math.sin(loose) * r) + (bell() * 0.25), b: (0.25 + (rnd() * 0.65)) * (1 - (t * 0.4)) * ((kind > 0.86) ? 0.55 : 1) });
  }
  return out;
}
