// Feats held only by name bring their modifiers, skill uses and trained skills; recovering for fewer swift actions.
import fs from "node:fs"; import path from "node:path";
const sys = process.argv[2]; let bad = 0; const t = (c, m) => { if (!c) { bad++; console.log("FAIL", m); } };
const load = f => import("data:text/javascript," + encodeURIComponent(fs.readFileSync(path.join(sys, f), "utf8").replace(/^import .*$/gm, "").replace(/^/, "const SAGA = {};")));
const reg = await load("module/registry.mjs");
const brings = new Map([["toughness", { modifiers: [{ target: "hp", formula: "@level" }], grantsUses: [], bonusTrainedSkills: 0, repeatable: false }],
  ["linguist", { modifiers: [{ target: "languages" }], grantsUses: [], bonusTrainedSkills: 0, repeatable: true }], ["weapon focus", { modifiers: [{ target: "attack.all", group: "@chosen" }], grantsUses: [], bonusTrainedSkills: 0, repeatable: true }]]);
const src = (names, owned = []) => reg.namedFeatSources(names, owned, brings);
t(src(["Toughness"]).length === 1 && src(["Toughness"])[0].system.modifiers[0].target === "hp", "a named feat brings its modifiers");
t(src(["Toughness"], ["Toughness"]).length === 0, "not twice beside the item");
t(src(["Toughness", "Toughness"]).length === 1, "not twice by name");
t(src(["Linguist"], ["Linguist"]).length === 1, "one that may be taken again counts again");
t(src(["Weapon Focus (Simple Weapons)"])[0]?.system.weaponGroup === "Simple Weapons", "the choice in brackets");
t(src(["Nothing Such"]).length === 0, "unknown");
const cls = n => JSON.parse(fs.readFileSync(path.join(sys, `packs/_source/classes/${n}.json`))).system;
t(cls("noble").conditionalFeats[0].atLeast === 13 && cls("noble").startingFeats.length === 2, "Noble: Linguist with Intelligence 13");
t(cls("scout").conditionalFeats[0].skill === "endurance", "Scout: Shake It Off when trained in Endurance");
const rec = fs.readFileSync(path.join(sys, "module/recovery.mjs"), "utf8"); const fn = /export function recoverProgress[\s\S]*?\n}/.exec(rec)[0].replace("export ", "");
const prog = new Function("RECOVER_SWIFTS", fn + "; return recoverProgress;")(3);
t(prog(null, 1, 3).spend === 3 && prog(null, 1, 3, 2).spend === 2 && prog(null, 1, 2, 2).done && !prog(null, 1, 2).done, "two swift actions with Shake It Off");
console.log(bad ? "named feats FAILED" : "named feats passed");
