// Bring the copies of items on the ready-made NPCs, creatures, droids, vehicles and followers up to the items as they are now:
// their rule fields and description only. What is each actor's own (levels, quantity, carry, choices, uses) stays.
const fs = require('fs'), S = require('path').join(__dirname, '..', 'packs', '_source') + '/';
const src = fs.readFileSync(__dirname + '/sync-scan.cjs', 'utf8');
eval(src.slice(src.indexOf('const ACTORS'), src.indexOf('const byKey')).replace(/^const /gm, 'var '));
const TYPES = new Set(['feat', 'talent', 'forcePower', 'class', 'vehicleSystem', 'hazard', 'trait', 'species', 'droidSystem', 'maneuver']);
const RULE = ['modifiers', 'effects', 'rules', 'immune', 'conditionalFeats', 'featChoices', 'givesGear', 'variants', 'familiarWeapons', 'withholdsFeats', 'features', 'answers', 'answersWithin', 'answersOnly', 'offerOnAttack', 'grantsUses', 'activatable', 'limit', 'action', 'actionTimes', 'description'];
const write = process.argv.includes('--write');
let sheets = 0, copies = 0; const per = {}, skipped = {};
for (const d of ACTORS) for (const f of fs.readdirSync(S + d)) {
  const file = S + d + '/' + f, a = JSON.parse(fs.readFileSync(file, 'utf8')); let changed = false;
  for (const i of a.items ?? []) {
    if (!TYPES.has(i.type)) continue;
    let c = map.get(i.type + '|' + i.name); if (!c) continue;
    if ((c.length > 1) && i.system.tree) { const byTree = c.filter(x => x.j.system.tree === i.system.tree); if (byTree.length === 1) c = byTree; }
    if (c.length > 1 && !c.every(x => same(x.j.system, c[0].j.system))) { skipped[i.name] = (skipped[i.name] || 0) + 1; continue; }
    const s = c[0].j.system; let hit = false;
    for (const k of RULE) { if (!(k in s) || same(s[k], i.system[k])) continue; i.system[k] = JSON.parse(JSON.stringify(s[k])); hit = true; }
    // A choice the item now needs, that the copy never made: the item's own default.
    if (s.weaponGroup && !i.system.weaponGroup) { i.system.weaponGroup = s.weaponGroup; hit = true; }
    if (hit) { changed = true; copies++; per[i.type] = (per[i.type] || 0) + 1; }
  }
  if (changed) { sheets++; if (write) fs.writeFileSync(file, JSON.stringify(a, null, 2) + '\n'); }
}
console.log(write ? 'written' : 'dry run', { sheets, copies, per, skippedAmbiguous: skipped });
