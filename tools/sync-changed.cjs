// Carry changes made to the items on to the copies of them on the ready-made NPCs, creatures, droids, vehicles and followers.
// Three ways: a field of a copy takes the new value only where it still holds the old one, so whatever is an actor's own stays.
//   node tools/sync-changed.cjs <folder with the sources as they were before> [--write]
const fs = require("fs"), path = require("path"), S = path.join(__dirname, "..", "packs", "_source"), OLD = process.argv[2], write = process.argv.includes("--write");
const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith(".json") ? [path.join(d, e.name)] : []);
const read = f => JSON.parse(fs.readFileSync(f, "utf8")), str = x => JSON.stringify(x);
// (An empty value and one left out are the same to the system.)
const bare = x => (x === undefined || x === null || x === "" || x === false || x === 0 || (typeof x === "object" && !Object.keys(x).length)) ? null
  : Array.isArray(x) ? x.map(v => bare(v)) : (typeof x === "object") ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, bare(v)]).filter(([, v]) => v !== null).sort(([a], [b]) => a < b ? -1 : 1)) : x;
const same = (a, b) => str(bare(a)) === str(bare(b));
const unpaid = list => (list ?? []).map(({ cost, costsForce, ...rest }) => ({ ...rest, ...((cost && (cost !== "forcePoint")) ? { cost } : {}) }));
// What each actor has chosen or used up is never touched.
const OWN = new Set(["levels", "quantity", "carry", "equipped", "used", "uses", "stackable", "nickname", "fittedTo", "active", "startingFeats", "startingFeatPicks", "bonusFeatList", "bonusFeats"]);
const map = new Map(), actors = [];
for ( const f of walk(S) ) {
  const d = read(f);
  if ( d.items ) { if ( d.items.length ) actors.push([f, d]); continue; }
  const was = path.join(OLD, path.relative(S, f));
  if ( !d.system || !d.type || !fs.existsSync(was) ) continue;
  const old = read(was), keys = [...new Set([...Object.keys(old.system), ...Object.keys(d.system)])].filter(k => !OWN.has(k) && str(old.system[k]) !== str(d.system[k]));
  const key = `${d.type}|${old.name}`; (map.get(key) ?? map.set(key, []).get(key)).push({ d, old, keys });
}
let sheets = 0, copies = 0; const per = {}, kept = {}, unsure = {};
for ( const [f, a] of actors ) {
  let hit = false;
  for ( const i of a.items ) {
    let c = map.get(`${i.type}|${i.name}`)?.filter(x => (i.system.tree === undefined) || (x.d.system.tree === i.system.tree)) ?? [];
    if ( !c.some(x => x.keys.length) ) continue;
    if ( c.length > 1 ) { const near = c.filter(x => same(x.old.system.description, i.system.description)); if ( near.length ) c = near; }
    if ( (c.length > 1) && !c.every(x => str(x.d.system) === str(c[0].d.system)) ) { unsure[i.name] = (unsure[i.name] ?? 0) + 1; continue; }
    const { d, old, keys } = c[0]; let mine = false;
    for ( const k of keys ) {
      if ( same(i.system[k], d.system[k]) ) continue;
      // (A copy from before Force Point prices were on the items differs by the price alone: behind, not the actor's own.)
      if ( !same(i.system[k], old.system[k]) && !(["modifiers", "effects"].includes(k) && same(i.system[k], unpaid(old.system[k]))) ) { (kept[`${i.type}.${k}`] ??= []).push(`${path.basename(f)}: ${i.name}`); continue; }
      if ( d.system[k] === undefined ) delete i.system[k]; else i.system[k] = JSON.parse(str(d.system[k]));
      mine = true;
    }
    if ( mine ) { hit = true; copies++; per[i.type] = (per[i.type] ?? 0) + 1; }
  }
  if ( hit ) { sheets++; if ( write ) fs.writeFileSync(f, JSON.stringify(a, null, 2) + "\n"); }
}
console.log(write ? "written" : "dry run", { sheets, copies, per, unsure });
console.log(Object.entries(kept).map(([k, v]) => `${k} ${v.length}: ${[...new Set(v)].slice(0, 6).join(" | ")}`).join("\n"));
