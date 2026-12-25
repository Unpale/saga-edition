/**
 * The galaxy's territories, as an optional layer of the star chart: a name, the rule region it belongs to, and its outline as points on the
 * standard grid (counted in squares from the corner of A-1, as in galaxy-grid.mjs), read off a map of the territories as numbers; rough outlines, the
 * larger territories only. One with no outline has just the place its name stands (`at`). They have no effect in the rules.
 */
export const TERRITORIES = [
  { name: "New Territories", region: "outerRim", big: true, pts: [[10.95, 0.73], [11.98, 0.61], [11.98, 4.18], [13.14, 4.29], [12.91, 5.56], [9.1, 5.61], [9.44, 4.18], [8.98, 3.14], [10.02, 1.42]] },
  { name: "Greater Quelii", region: "outerRim", big: true, pts: [[11.98, 1.53], [16.03, 1.59], [16.03, 4.18], [14.87, 4.98], [14.76, 6.13], [13.49, 6.36], [13.02, 5.56], [13.14, 4.29], [11.98, 4.18]] },
  { name: "Corporate Sector", region: "outerRim", big: true, pts: [[16.03, 1.59], [18.91, 2.22], [19.95, 3.14], [19.03, 4.18], [17.87, 4.18], [17.64, 3.6], [16.03, 4.18]] },
  { name: "Sith Desolation", region: "outerRim", big: false, pts: [[16.49, 3.72], [17.64, 3.6], [17.87, 4.29], [17.18, 4.75], [16.49, 4.52]] },
  { name: "Gordian Reach", region: "outerRim", big: false, pts: [[14.87, 4.98], [16.49, 4.52], [17.53, 4.87], [17.41, 5.44], [16.03, 5.79], [14.76, 6.13]] },
  { name: "Greater Tion", region: "outerRim", big: true, pts: [[17.87, 4.29], [19.49, 4.18], [20.76, 5.44], [20.99, 6.59], [19.49, 7.05], [17.87, 6.48], [17.41, 5.44], [17.53, 4.87]] },
  { name: "Trans-Hydian Borderlands", region: "outerRim", big: false, pts: [[14.76, 6.25], [16.03, 5.79], [17.41, 5.5], [17.87, 6.48], [16.95, 7.28], [15.22, 7.74], [14.41, 7.17]] },
  { name: "The Foundry", region: "outerRim", big: false, pts: [[16.95, 7.28], [17.87, 6.48], [18.57, 7.28], [18.22, 7.97], [17.18, 7.97]] },
  { name: "Northern Hutt Borderlands", region: "outerRim", big: false, pts: [[18.57, 7.28], [19.49, 7.05], [20.99, 6.59], [21.34, 8.2], [21.11, 9.12], [19.03, 9.47], [18.34, 8.43]] },
  { name: "Kashyyyk Region", region: "midRim", big: true, pts: [[15.22, 7.74], [16.95, 7.28], [17.18, 7.97], [18.22, 7.97], [18.34, 8.43], [19.03, 9.47], [17.64, 9.58], [15.33, 9.47], [14.99, 8.43]] },
  { name: "Hutt Empire", region: "outerRim", big: true, pts: [[17.64, 9.58], [21.11, 9.12], [20.65, 11.99], [18.8, 12.91], [18.22, 11.99], [17.41, 11.42], [17.41, 9.81]] },
  { name: "Western Hutt Borderlands", region: "midRim", big: false, pts: [[15.68, 9.47], [17.64, 9.58], [17.41, 11.42], [15.91, 11.76], [15.56, 10.5]] },
  { name: "The Slice", region: "innerRim", big: true, pts: [[12.79, 8.2], [14.06, 7.86], [14.87, 8.66], [14.87, 9.81], [14.29, 10.73], [13.72, 11.42], [13.02, 10.73], [13.49, 9.58], [12.68, 9.12]] },
  { name: "Nanth'ri Junction", region: "expansion", big: false, pts: [[14.41, 10.5], [15.91, 10.5], [15.91, 11.76], [14.29, 11.42]] },
  { name: "Southern Slice", region: "expansion", big: false, pts: [[13.72, 11.42], [15.91, 11.76], [16.26, 12.8], [15.22, 13.37], [13.72, 13.14]] },
  { name: "Bothan Space", region: "midRim", big: true, pts: [[15.91, 11.76], [17.41, 11.42], [18.22, 11.99], [18.11, 14.64], [16.49, 14.75], [15.22, 13.37], [16.26, 12.8]] },
  { name: "Southern Hutt Borderlands", region: "outerRim", big: false, pts: [[18.22, 11.99], [20.65, 11.99], [20.53, 15.33], [19.26, 17.4], [17.87, 17.63], [17.87, 14.75], [18.11, 14.64]] },
  { name: "Gazza Corridor", region: "outerRim", big: false, pts: [[15.22, 14.75], [16.49, 14.75], [17.87, 14.75], [17.87, 15.79], [16.03, 15.9], [15.33, 15.33]] },
  { name: "Trailing Sectors", region: "midRim", big: true, pts: [[13.26, 15.1], [15.22, 14.75], [15.33, 15.33], [14.87, 16.48], [13.26, 16.36]] },
  { name: "Trailing Sectors", region: "expansion", big: false, pts: [[11.87, 13.83], [13.72, 13.14], [15.22, 13.37], [15.22, 14.75], [13.26, 15.1], [11.98, 14.52]] },
  { name: "Trailing Sectors", region: "innerRim", big: false, pts: [[11.52, 13.03], [13.49, 12.8], [13.72, 13.14], [11.87, 13.83]] },
  { name: "Western Reaches", region: "innerRim", big: false, pts: [[10.14, 13.03], [11.52, 13.03], [11.87, 13.83], [11.64, 14.29], [10.02, 13.95]] },
  { name: "Mindabaal League", region: "innerRim", big: false, pts: [[9.1, 13.03], [10.14, 13.03], [10.02, 13.95], [9.1, 13.83]] },
  { name: "Taloraan Reach", region: "expansion", big: false, pts: [[8.29, 13.6], [9.1, 13.83], [10.02, 13.95], [9.33, 14.29], [8.41, 14.18]] },
  { name: "Kinyen Home Colonies", region: "expansion", big: false, pts: [[9.33, 14.29], [11.64, 14.29], [11.98, 14.52], [12.33, 15.44], [10.02, 15.67], [9.21, 14.87]] },
  { name: "Gran Protectorate", region: "midRim", big: true, pts: [[10.02, 15.67], [12.33, 15.44], [13.26, 16.36], [13.14, 16.94], [10.25, 17.05]] },
  { name: "Cerean Reach", region: "midRim", big: false, pts: [[7.25, 14.06], [9.33, 14.29], [9.21, 14.87], [10.02, 15.67], [10.25, 17.05], [8.64, 16.94], [7.48, 15.67]] },
  { name: "Bakuran Terminus", region: "outerRim", big: true, pts: [[5.98, 15.33], [7.25, 14.06], [7.48, 15.67], [8.64, 16.94], [7.94, 17.86], [6.1, 16.94]] },
  { name: "Greater Javin", region: "outerRim", big: true, pts: [[7.94, 17.86], [8.64, 16.94], [10.25, 17.05], [11.41, 17.05], [11.52, 20.39], [9.44, 20.16], [8.17, 19.24]] },
  { name: "Greater Seswenna", region: "outerRim", big: true, pts: [[11.41, 17.05], [13.14, 16.94], [14.87, 16.48], [14.64, 18.32], [14.18, 20.16], [11.52, 20.39]] },
  { name: "Five Veils", region: "outerRim", big: true, pts: [[14.87, 16.48], [16.03, 15.9], [17.87, 15.79], [17.87, 17.63], [17.18, 19.01], [14.41, 19.81], [14.64, 18.32]] },
  { name: "New Territories", region: "midRim", big: false, pts: [[8.87, 5.61], [12.91, 5.56], [13.49, 6.36], [12.56, 7.05], [9.1, 7.17], [8.41, 6.36]] },
  { name: "Imperial Redoubt", region: "deepCore", big: false, pts: [[9.85, 9.7], [11.29, 9.81], [11.41, 10.73], [10.02, 10.9]] },
  { name: "Doldrums", region: "core", big: false, pts: [[10.25, 10.96], [11.98, 11.07], [11.87, 11.65], [10.25, 11.59]] },
  { name: "Arrowhead", region: "core", big: false, pts: [[12.1, 9.7], [12.91, 9.81], [12.85, 10.27], [12.16, 10.16]] },
  { name: "Capital Hinterlands", region: "core", big: false, pts: [[11.98, 8.32], [12.79, 8.32], [12.85, 8.83], [12.04, 8.89]] },
  { name: "Atrisian Commonwealth", region: "colonies", big: false, pts: [[9.62, 11.59], [10.95, 11.59], [10.95, 11.99], [9.68, 11.99]] },
  { name: "Candorian Desolation", region: "colonies", big: false, pts: [[9.33, 12.22], [10.25, 12.28], [10.2, 12.74], [9.39, 12.74]] },
  { name: "Tapani Expanse", region: "colonies", big: false, pts: [[10.95, 12.34], [12.33, 12.34], [12.1, 12.8], [10.95, 12.86]] },
  { name: "Devaronian Space", region: "colonies", big: false, pts: [[12.33, 11.88], [13.14, 11.88], [13.02, 12.45], [12.39, 12.4]] },
  { name: "Crescent Colonies", region: "colonies", big: false, pts: [[12.91, 11.07], [13.72, 11.42], [13.72, 11.88], [13.02, 11.76]] },
  { name: "Neimoidian Space", region: "colonies", big: false, pts: [[12.91, 10.04], [13.6, 10.16], [13.49, 10.73], [12.97, 10.67]] },
  { name: "Chiss Ascendancy", region: "unknown", big: true, pts: [[4.13, 7.74], [5.06, 7.17], [6.79, 6.59], [7.83, 6.82], [7.48, 7.74], [5.86, 8.43], [4.25, 8.2]] },
  { name: "Vaagari Empire", region: "unknown", big: false, pts: [[6.1, 7.86], [7.25, 7.63], [7.71, 8.66], [7.25, 9.24], [6.1, 8.89]] },
  { name: "Croke Reach", region: "unknown", big: false, pts: [[5.06, 8.66], [6.1, 8.89], [7.25, 9.24], [6.79, 9.7], [5.29, 9.35]] },
  { name: "Rakatan Archipelago", region: "unknown", big: false, pts: [[5.63, 10.5], [6.56, 10.39], [6.79, 11.42], [6.1, 12.22], [5.4, 12.11], [5.86, 11.3]] },
  { name: "Ssi-ruuvi Imperium", region: "unknown", big: true, pts: [[2.29, 14.75], [3.32, 13.95], [4.83, 14.52], [5.06, 15.1], [3.32, 15.79], [2.34, 15.56]] },
  { name: "Empire of the Hand", region: "unknown", big: false, pts: [[7.94, 4.98], [8.64, 4.18], [8.98, 4.98], [8.87, 5.79], [8.17, 5.9]] },
  { name: "Mephout Dominion", region: "unknown", big: false, pts: [[6.33, 19.01], [7.25, 18.32], [9.33, 19.35], [9.44, 20.16], [7.25, 19.93]] },
  { name: "Grysk Hegemony", region: "unknown", big: false, at: [4.48, 6.4] },
  { name: "Stratos Distribution", region: "unknown", big: false, at: [6.96, 5.04] },
  { name: "Mnggal-Mnggal Quarantine", region: "unknown", big: false, at: [3.59, 9.96] },
  { name: "Ebruchi Crescent", region: "unknown", big: false, at: [4.91, 10.74] },
  { name: "Dark Worlds", region: "unknown", big: false, at: [4.02, 12.14] },
  { name: "Realm of Zakuul", region: "unknown", big: false, at: [5.02, 13.59] },
  { name: "Killik Hives", region: "unknown", big: false, at: [7.19, 7.43] },
  { name: "Rishi Maze", region: "wildSpace", big: false, at: [20.24, 16.99] },
  { name: "Firefist", region: "wildSpace", big: false, at: [8.41, 20.44] }
];

/** Whether a place lies inside an outline. */
export function inside(pts, { x, y }) {
  let within = false;
  for ( let i = 0, j = pts.length - 1; i < pts.length; j = i++ ) { const [xi, yi] = pts[i], [xj, yj] = pts[j]; if ( ((yi > y) !== (yj > y)) && (x < (((xj - xi) * (y - yi)) / (yj - yi)) + xi) ) within = !within; }
  return within;
}
/** The territory a place lies in. Null: none of those kept here. */
export const territoryAt = (p, list = TERRITORIES) => list.find(t => t.pts && inside(t.pts, p)) ?? null;
/** The middle of an outline, for its name. */
export const middleOf = t => t.at ? { x: t.at[0], y: t.at[1] } : { x: t.pts.reduce((s, p) => s + p[0], 0) / t.pts.length, y: t.pts.reduce((s, p) => s + p[1], 0) / t.pts.length };
