// Copies of items on the ready-made actors, against the items as they are now: which differ, and in what.
const fs = require('fs'), S = require('path').join(__dirname, '..', 'packs', '_source') + '/';
const ACTORS = ['npcs', 'droids', 'vehicles', 'followers'].filter(d => fs.existsSync(S + d));
const ITEMS = fs.readdirSync(S).filter(d => fs.statSync(S + d).isDirectory() && !ACTORS.includes(d));
const slim = o => { if (Array.isArray(o)) return o.map(slim).filter(x => x !== undefined); if (o && typeof o === 'object') { const r = {}; for (const k of Object.keys(o).sort()) { const s = slim(o[k]); if (s === undefined || s === '' || s === 0 || s === false || s === null || (Array.isArray(s) && !s.length) || (typeof s === 'object' && !Array.isArray(s) && !Object.keys(s).length) || (k === 'keep' && s === 'second') || (['max', 'actionTimes', 'maxUses'].includes(k) && s === 1) || (k === 'used' && typeof s === 'number')) continue; r[k] = s; } return r; } return o; };
const same = (a, b) => JSON.stringify(slim(a)) === JSON.stringify(slim(b));
const map = new Map();
for (const d of ITEMS) for (const f of fs.readdirSync(S + d)) { if (!f.endsWith('.json')) continue; const j = JSON.parse(fs.readFileSync(S + d + '/' + f)); if (!j.type || !j.system) continue; const k = j.type + '|' + j.name; (map.get(k) ?? map.set(k, []).get(k)).push({ d, f, j }); }
const byKey = {}, byItem = {}, multi = {}; let copies = 0, matched = 0, differ = 0;
for (const d of ACTORS) for (const f of fs.readdirSync(S + d)) {
  const a = JSON.parse(fs.readFileSync(S + d + '/' + f));
  for (const i of a.items ?? []) {
    copies++;
    const c = map.get(i.type + '|' + i.name); if (!c) continue;
    if (c.length > 1 && !c.every(x => same(x.j.system, c[0].j.system))) { multi[i.type + '|' + i.name] = (multi[i.type + '|' + i.name] || 0) + 1; continue; }
    matched++; const src = c[0].j.system; let any = false;
    for (const k of new Set([...Object.keys(src), ...Object.keys(i.system)])) {
      if (same(src[k], i.system[k])) continue;
      any = true; byKey[k] = (byKey[k] || 0) + 1;
      (byItem[i.type + '|' + i.name] ??= new Set()).add(k);
    }
    if (any) differ++;
  }
}
console.log({ copies, matched, differ, ambiguous: Object.keys(multi).length });
console.log('fields:', Object.entries(byKey).sort((a, b) => b[1] - a[1]).map(([k, n]) => k + ':' + n).join(' '));
console.log('items differing:', Object.keys(byItem).length);
console.log('ambiguous:', Object.entries(multi).slice(0, 15).map(([k, n]) => k + '(' + n + ')').join(', '));
