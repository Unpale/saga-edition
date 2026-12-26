// Items in words and pictures: formulas, modifiers, notes about the program in texts, the picture of each kind.
//   node tools/tests/fixq5.mjs "<system folder>"
import fs from "node:fs"; import path from "node:path"; import { pathToFileURL } from "node:url"; import { createRequire } from "node:module";
const sys = process.argv[2] ?? process.cwd(), L = JSON.parse(fs.readFileSync(path.join(sys, "lang/en.json"), "utf8"));
const inside = (o, k) => { if ( !o || !k ) return o; if ( k in o ) return o[k]; const p = k.split("."); for ( let n = 1; n < p.length; n++ ) { const head = p.slice(0, n).join("."); if ( (typeof o[head] === "object") ) { const got = inside(o[head], p.slice(n).join(".")); if ( got !== undefined ) return got; } } return undefined; };
const get = k => inside(L, k), localize = k => (typeof get(k) === "string") ? get(k) : k;
globalThis.game = { i18n: { localize, format: (k, d) => localize(k).replace(/\{(\w+)\}/g, (all, n) => d[n] ?? all), translations: L } };
globalThis.CONFIG = { statusEffects: [] };
const W = await import(pathToFileURL(path.join(sys, "module/itemwords.mjs"))), { SAGA } = await import(pathToFileURL(path.join(sys, "module/config.mjs")));
let pass = 0, fail = 0;
const eq = (name, got, want) => { if ( JSON.stringify(got) === JSON.stringify(want) ) pass++; else { fail++; console.log("FAIL", name, JSON.stringify(got), "wanted", JSON.stringify(want)); } };
for ( const [f, w] of Object.entries({ "floor(@classLevel / 2)": "half your class level", "max(1, @abilities.cha.mod)": "your Charisma modifier (at least 1)", "min(3, @owned.lightsaberDefense)": "1 for each time you have Lightsaber Defense (at most 3)",
  "1 + min(1, max(0, floor((@total - 15) / 5)))": "1, plus 1 from a result of 20", "15 + @target.level": "15 plus the target's level", "@cost / 2": "half the droid's cost", "5 * (1 - min(1, @darkSide))": "5 with a Dark Side Score of 0", "2 +": L.SAGA.Words.workedOut }) ) eq(f, W.formulaWords(f), w);
const label = t => { const [k, x] = t.split("."); return get(`SAGA.${{ skill: "Skill", defense: "Defense", ability: "Ability", score: "Ability" }[k]}.${x}`) ?? localize(`SAGA.Target.${SAGA.targetWords[t] ?? t}`); };
const says = m => W.modifierWords(m, label);
eq("no space before the colon", says({ target: "skill.climb", condition: "may take 10" }), "Climb: may take 10");
eq("the DC it takes", says({ target: "skill.pilot", value: 2, type: "maneuver", atResult: 20 }), "DC 20: Pilot +2 maneuver");
eq("taken away", says({ target: "skill.climb", formula: "-@amount" }), "Climb \u2212 the number chosen");
eq("when it counts", says({ target: "skill.stealth", value: 2, state: ["prone"] }), "Stealth +2: prone");
eq("nothing to tell", says({ target: "skill.climb" }), "");
// Every formula and every line of every item reads as words.
const raw = /@|\bfloor\(|\bmax\(|\bmin\(|SAGA\.|undefined|\{source\}| : /, bad = [], stock = [], notes = [], { pictureOf, STOCK } = createRequire(import.meta.url)("../item-pictures.cjs"), S = path.join(sys, "packs/_source");
for ( const pack of fs.readdirSync(S) ) for ( const f of fs.readdirSync(path.join(S, pack)) ) { if ( !f.endsWith(".json") ) continue;
  const doc = JSON.parse(fs.readFileSync(path.join(S, pack, f), "utf8"));
  for ( const i of [doc, ...(doc.items ?? [])] ) {
    for ( const m of [...(i.system?.modifiers ?? []), ...(i.system?.effects ?? []).flatMap(e => e.modifiers ?? [])] ) { const line = W.modifierWords(m, t => /@/.test(t) ? "x" : label(t)); if ( raw.test(line) ) bad.push(`${pack}/${i.name}: ${line}`); }
    if ( STOCK[i.type]?.includes(i.img) && pictureOf(i) ) stock.push(`${pack}/${i.name}`);
    if ( /Applied automatically|Shown as a reminder|(Feats|Talents|Classes) tab|dropped on a character|not in the compendium/.test(String(i.system?.description ?? "") + String(i.system?.notes ?? "")) ) notes.push(`${pack}/${i.name}`);
  } }
eq("lines with something raw in them", bad.slice(0, 8), []); eq("stock pictures left", stock.slice(0, 8), []); eq("notes about the program", notes.slice(0, 8), []);
console.log(`${pass} pass ${fail} fail`); process.exit(fail ? 1 : 0);
