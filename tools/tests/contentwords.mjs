// The content against the interface: every modifier has a name to show, every picture exists, dice read as dice, and no
// description promises a button, a reminder or a counter its item does not have.   node tools/tests/contentwords.mjs [Foundry's app folder]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.."), APP = process.env.APP ?? "";
const { SAGA } = await import("../../module/config.mjs"), { readyDice } = await import("../../module/formula.mjs");
const L = JSON.parse(fs.readFileSync(path.join(ROOT, "lang/en.json"), "utf8")).SAGA, T = L.Target;
let ok = 0, bad = 0;
const is = (what, got, want) => { if ( JSON.stringify(got) === JSON.stringify(want) ) ok++; else { bad++; console.log("FAIL", what, JSON.stringify(got), "wanted", JSON.stringify(want)); } };
const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith(".json") ? [path.join(d, e.name)] : []);

for ( const [f, w] of Object.entries({ "1d6 + floor(@a / 2)": "1d6 + 3", "floor(@a/2)d8": "3d8", "(1+@a)d6 + max(1, floor(@a/3))": "8d6 + 2", "max(1d6, 3)": "max(1d6, 3)", "2d6 + @a": "2d6 + 7" }) ) is(f, readyDice(f, { a: 7 }), w);

const targets = new Set(SAGA.modifierTargets), pictures = new Map(), stale = [];
for ( const f of walk(path.join(ROOT, "packs/_source")) ) {
  const text = fs.readFileSync(f, "utf8"), d = JSON.parse(text);
  for ( const m of text.matchAll(/"((?:icons|systems\/saga-edition)\/[^"<> ]+\.(?:svg|webp|png|jpg))"/g) ) pictures.set(m[1], d.name);
  for ( const i of [d, ...(d.items ?? [])] ) for ( const m of [...(i.system?.modifiers ?? []), ...(i.system?.effects ?? []).flatMap(e => e.modifiers ?? [])] ) targets.add(m.target);
  const s = d.system ?? {}, says = s.description ?? "", effects = s.effects ?? [];
  if ( d.items || !["talent", "feat"].includes(d.type) ) continue;
  if ( says.includes("applies it to you or to your targets") && !effects.length ) stale.push(`${d.name}: button`);
  if ( says.includes("Shown as a reminder on the rolls") && !s.modifiers?.length && !effects.some(e => e.modifiers?.length) ) stale.push(`${d.name}: reminder`);
}
const inside = (o, k) => k.split(".").reduce((a, p) => a?.[p], o), own = { skill: L.Skill, defense: L.Defense, ability: L.Ability, score: L.Ability };
const named = t => { const [k, x] = t.split("."); if ( ["@chosen", "@skill", "@picked"].includes(x) || ((x !== "all") && own[k]?.[x]) ) return true; const w = SAGA.targetWords[t] ?? t; return typeof (T[w] ?? inside(T, w)) === "string"; };
is("modifiers with no name", [...targets].filter(t => t && !named(t)), []);
is("descriptions that promise too much", stale, []);
is("pictures that are not there", [...pictures].filter(([p]) => p.startsWith("icons/") ? (APP && !fs.existsSync(path.join(APP, "public", p))) : !fs.existsSync(path.join(ROOT, "../..", p))), []);
console.log(`${ok} ok, ${bad} fail`);
process.exit(bad ? 1 : 0);
