import { pathToFileURL } from "node:url"; import fs from "node:fs"; import path from "node:path";
const sys = process.argv[2];
globalThis.foundry = undefined;
const src = fs.readFileSync(path.join(sys, "module/registry.mjs"), "utf8");
// the two pure functions, without the config import
const mod = await import("data:text/javascript," + encodeURIComponent(src.replace(/import \{ SAGA \} from "\.\/config\.mjs";/, "const SAGA = {};")));
let bad = 0; const t = (c, m) => { if (!c) { bad++; console.log("FAIL", m); } };
// build the registry the way the system does, from the feat pack sources
const reg = new Map();
for (const f of fs.readdirSync(path.join(sys, "packs/_source/feats"))) { const d = JSON.parse(fs.readFileSync(path.join(sys, "packs/_source/feats", f))); if ((d.system.rules ?? []).length) reg.set(d.name.toLowerCase(), new Set(d.system.rules)); }
reg.set("blade training", new Set(["weaponProficiency"])); // a feat somebody made by hand
const r = n => mod.namedFeat(n, reg);
t(r("Weapon Proficiency (Pistols)")?.rules.has("weaponProficiency") && r("Weapon Proficiency (Pistols)").choice === "Pistols", "weapon proficiency by name");
t(r("Armor Proficiency (Light)")?.rules.has("armorProficiency") && r("Armor Proficiency (Light)").choice === "Light", "armor proficiency by name");
t(r("Skill Focus (Use the Force)")?.rules.has("skillFocus") && r("Skill Focus (Use the Force)").choice === "Use the Force", "skill focus by name");
t(r("Force Sensitivity")?.rules.has("forceSensitivity"), "force sensitivity by name");
t(r("Blade Training (Vibroblades)")?.rules.has("weaponProficiency") && r("Blade Training (Vibroblades)").choice === "Vibroblades", "a hand-made feat works the same way");
t(r("Linguist (requires Intelligence 13)") === null && r("No Such Feat") === null, "unknown names do nothing");
// every class starting feat resolves, or is a feat with no built-in rule
const names = new Set(fs.readdirSync(path.join(sys, "packs/_source/feats")).map(f => JSON.parse(fs.readFileSync(path.join(sys, "packs/_source/feats", f))).name.toLowerCase()));
const loose = [];
for (const f of fs.readdirSync(path.join(sys, "packs/_source/classes"))) { const d = JSON.parse(fs.readFileSync(path.join(sys, "packs/_source/classes", f))); for (const n of d.system.startingFeats ?? []) { const { base } = mod.splitChoice(n); if (!names.has(n.toLowerCase()) && !names.has(base.toLowerCase())) loose.push(`${d.name}: ${n}`); } }
t(loose.length === 0, "starting feats not found among feats: " + loose.join("; "));
const code = ["module/data/actor.mjs", "module/sheets/actor-sheet.mjs", "module/armor.mjs", "module/rolls.mjs", "module/progression.mjs"].map(f => fs.readFileSync(path.join(sys, f), "utf8")).join("\n");
t(!/weapon proficiency|skill focus|armou\?r proficiency|force sensitivity/i.test(code.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, "")), "no feat is named in the code");
console.log(bad ? "registry tests FAILED" : "registry tests passed");
