// Say on every vehicle weapon in the sources what kind it is and which upgrades its numbers count already (module/refit.mjs).
// Only fills in what is empty: whatever was set by hand stays.
//   node tools/weapon-kinds.cjs [--write]
const fs = require("fs"), path = require("path"), S = path.join(__dirname, "..", "packs", "_source"), write = process.argv.includes("--write");
const kindOf = (name, s) => {
  const n = name.toLowerCase(), dice = (parseInt(s.damage) || 0) - (/double|dual|twin|triple/.test(n) ? 1 : /quad/.test(n) ? 2 : 0), plain = !/medium|heavy|orbit|suppression/.test(n);
  // (Where the name does not say: a light turbolaser rolls 3d10; a light ion cannon does too, doubled and not times five, and costs by 2,000.)
  const light = /light/.test(n) || (plain && (/ion/.test(n) ? ((s.multiplier ?? 1) < 5) && ((dice <= 3) || [2000, 4000, 8000].includes(s.costBase)) : (dice <= 3)));
  if ( /mine|bomb|grenade|harpoon|tractor/.test(n) ) return "";
  if ( /missile|torpedo/.test(n) ) return "missile";
  if ( /turbolaser/.test(n) ) return light ? "lightTurbolaser" : "turbolaser";
  if ( /ion cannon/.test(n) && !/pulse|orbit/.test(n) ) return light ? "lightIonCannon" : "ionCannon";
  if ( /laser (cannon|turret)/.test(n) ) return "laserCannon";
  if ( /blaster/.test(n) ) return "blasterCannon";
  return "";
};
const builtOf = name => { const n = name.toLowerCase(); return [/\b(double|dual|twin|triple|quad)\b/.test(n) && "barrels", /fire-?linked/.test(n) && "link", /autoblaster/.test(n) && "rapid", /laser cannons?, advanced/.test(n) && "boost"].filter(Boolean); };
const seen = {}; let files = 0, weapons = 0;
const mark = (name, s) => {
  if ( (s.category !== "weapon") || s.refit || !s.damage || s.tractor ) return false;
  const kind = s.weaponKind || kindOf(name, s), built = s.builtIn?.length ? s.builtIn : builtOf(name);
  weapons++; (seen[`${kind || "–"}${built.length ? ` [${built}]` : ""}`] ??= new Set()).add(name);
  if ( ((s.weaponKind ?? "") === kind) && (JSON.stringify(s.builtIn ?? []) === JSON.stringify(built)) ) return false;
  Object.assign(s, { weaponKind: kind, builtIn: built });
  return true;
};
for ( const pack of fs.readdirSync(S) ) { const d = path.join(S, pack); if ( !fs.statSync(d).isDirectory() ) continue;
  for ( const f of fs.readdirSync(d) ) { if ( !f.endsWith(".json") ) continue;
    const text = fs.readFileSync(path.join(d, f), "utf8"); if ( !text.includes('"vehicleSystem"') ) continue;
    const doc = JSON.parse(text); let hit = false;
    if ( doc.type === "vehicleSystem" ) hit = mark(doc.name, doc.system);
    for ( const i of doc.items ?? [] ) if ( i.type === "vehicleSystem" ) hit = mark(i.name, i.system) || hit;
    if ( hit ) { files++; if ( write ) fs.writeFileSync(path.join(d, f), JSON.stringify(doc, null, 2) + "\n"); }
  } }
console.log(write ? "written" : "dry run", { files, weapons });
if ( !write ) for ( const [k, v] of Object.entries(seen).sort() ) console.log(k, v.size, "::", [...v].slice(0, 40).join("; "));
