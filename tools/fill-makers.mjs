// Who makes each craft and droid: fills `system.maker` (vehicles) and `system.droid.maker` (droids) in packs/_source from the owner's index.
//
//   node tools/fill-makers.mjs [--write] [--spare]
//
// Without --write it only reports. A maker already set is never overwritten, and nothing but that field is written.
// --spare (with --write) also gives the stock starships of the makers in SPARE their unused emplacement points, where the craft's
// own file says none (a craft with a number of its own keeps it): "Stock starships designed by the Corellian Engineering
// Corporation have 5 unused emplacement points unless otherwise specified."
// The index is the owner's own file (tools/authoring/owner-index, not in git): only the maker's name is taken from it.
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const sys = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), WRITE = process.argv.includes("--write"), SPARE = process.argv.includes("--spare");
const index = name => JSON.parse(fs.readFileSync(path.join(sys, "tools/authoring/owner-index", `index-${name}.json`), "utf8"));
export const SPARE_MAKERS = { "Corellian Engineering Corporation": 5 }, SPARE_KINDS = ["starfighter", "spaceTransport", "capitalShip", "spaceStation"];
// The rule is for stock craft: these of the pack are one ship of somebody's, long since changed, or no ship to fit out. (Read once, here; a craft's own number always stands.)
const NOT_STOCK = ["Hound's Tooth", "The Blood Brother", "The Millennium Falcon", "The Scarlet Star", "Escape Pod"];
// What the index writes where it names no maker.
const NO_MAKER = ["X"];

/** A name as it is compared: lower case, letters and digits, without the words that come and go between sources. */
export const plain = name => String(name ?? "").replace(/\([^)]*\)/g, " ").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/['\u2019]/g, "").replace(/[^a-z0-9]+/g, " ")
  .split(" ").filter(w => w && !["class", "series", "the", "droid", "starfighter", "fighter"].includes(w)).join(" ");
const strict = name => String(name ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** The makers by name, from rows of the index: Map(key -> Set of makers), by the strict name and by the plain one. */
export function makersOf(rows, column) {
  const head = rows[0].map(h => String(h).trim()), at = head.indexOf(column), mk = head.indexOf("MANUFACTURER"), exact = new Map(), loose = new Map();
  for ( const r of rows.slice(1) ) {
    const maker = String(r[mk] ?? "").replace(/\s+/g, " ").trim(), name = String(r[at] ?? "").trim();
    if ( !maker || !name || NO_MAKER.includes(maker) ) continue;
    for ( const [map, key] of [[exact, strict(name)], [loose, plain(name)]] ) { if ( !map.has(key) ) map.set(key, new Set()); map.get(key).add(maker); }
  }
  const bags = [...loose].map(([key, makers]) => ({ words: new Set(key.split(" ")), makers }));
  return { exact, loose, bags };
}
/** The maker of one name: { maker } , { ambiguous: makers } or null. The strict name first, then the plain one. */
export function makerFor(name, { exact, loose, bags = [] }) {
  for ( const set of [exact.get(strict(name)), loose.get(plain(name))] ) { if ( !set ) continue; return (set.size === 1) ? { maker: [...set][0] } : { ambiguous: [...set] }; }
  // The same words in another order, or one name with a word or two more than the other ("Corellian YT-1300 Transport", "YT-1300 Transport"):
  // one must hold every word of the other, and they must share a model number or two words. The closest wins; two makers as close are ambiguous.
  const mine = new Set(plain(name).split(" ").filter(Boolean)), near = [];
  for ( const b of bags ) {
    const shared = [...b.words].filter(w => mine.has(w));
    if ( (shared.length !== Math.min(b.words.size, mine.size)) || !(shared.some(w => /\d/.test(w)) || (shared.length >= 2)) ) continue;
    near.push({ score: shared.length / Math.max(b.words.size, mine.size), makers: b.makers });
  }
  if ( !near.length ) return null;
  const best = Math.max(...near.map(n => n.score)), makers = new Set(near.filter(n => n.score === best).flatMap(n => [...n.makers]));
  return (makers.size === 1) ? { maker: [...makers][0] } : { ambiguous: [...makers] };
}

if ( process.argv[1] && (path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) ) {
  const ships = makersOf(index("starships"), "STARSHIP"), ground = makersOf(index("vehicles"), "VEHICLE"), droids = makersOf(index("droids"), "DROID");
  const both = { exact: new Map([...ground.exact, ...ships.exact]), loose: new Map([...ground.loose, ...ships.loose]), bags: [...ground.bags, ...ships.bags] };
  const report = {};
  for ( const [pack, maps, get, set] of [["vehicles", both, d => d.system.maker, (d, m) => { d.system.maker = m; }], ["droids", droids, d => d.system.droid?.maker, (d, m) => { d.system.droid = { ...(d.system.droid ?? {}), maker: m }; }]] ) {
    const dir = path.join(sys, "packs/_source", pack), r = report[pack] = { matched: 0, kept: 0, unmatched: [], ambiguous: [], spare: [] };
    for ( const file of fs.readdirSync(dir).filter(f => f.endsWith(".json")) ) {
      const full = path.join(dir, file), doc = JSON.parse(fs.readFileSync(full, "utf8"));
      let changed = false;
      if ( get(doc) ) r.kept++;
      else {
        const hit = makerFor(doc.name, maps);
        if ( !hit ) r.unmatched.push(doc.name); else if ( hit.ambiguous ) r.ambiguous.push(`${doc.name}: ${hit.ambiguous.join(" / ")}`); else { r.matched++; set(doc, hit.maker); changed = true; }
      }
      if ( SPARE && (pack === "vehicles") && (doc.system.emplacement === undefined) && SPARE_MAKERS[doc.system.maker] && SPARE_KINDS.includes(doc.system.kind) && !NOT_STOCK.includes(doc.name) ) { doc.system.emplacement = SPARE_MAKERS[doc.system.maker]; r.spare.push(doc.name); changed = true; }
      if ( WRITE && changed ) fs.writeFileSync(full, JSON.stringify(doc, null, 2) + "\n");
    }
  }
  for ( const [pack, r] of Object.entries(report) ) {
    console.log(`${pack}: ${r.matched} matched, ${r.kept} had one already, ${r.unmatched.length} unmatched, ${r.ambiguous.length} ambiguous${SPARE ? `, ${r.spare.length} given spare points` : ""}`);
    if ( process.argv.includes("--list") ) { console.log("  unmatched:", r.unmatched.join("; ")); console.log("  ambiguous:", r.ambiguous.join("; ")); if ( SPARE ) console.log("  spare points:", r.spare.join("; ")); }
  }
  console.log(WRITE ? "written" : "nothing written (add --write)");
}
