// Initiative again, one more use of something, how badly hurt somebody is; what the packs' new fields hold on to.
import fs from "node:fs"; import path from "node:path"; import { pathToFileURL } from "node:url";
const sys = process.argv[2]; let bad = 0; const t = (c, m) => { if (!c) { bad++; console.log("FAIL", m); } };
const load = f => import("data:text/javascript," + encodeURIComponent(fs.readFileSync(path.join(sys, f), "utf8").replace(/^import .*$/gm, "")));
const D = await load("module/skilldeeds.mjs");
t(D.secondCount(18, 9, "stands") === 9 && D.secondCount(18, 9, "better") === 18 && D.secondCount(9, 18, "better") === 18, "the second Initiative");
t([["below", 9, 20], ["half", 10, 20], ["over", 11, 20], ["below", 0, 7], ["none", 0, 0]].every(([w, value, max]) => D.woundsOf({ value, max }) === w), "half hit points");
t(D.oneMoreUse({ limit: "encounter", maxUses: 1 })["system.maxUses"] === 2, "one more use of an item");
t(D.oneMoreUse({ limit: "", effects: [], modifiers: [{ per: "day" }] }) === null, "nothing used once an encounter");
const e = { effects: [{ uses: "1", usesPer: "encounter" }, { uses: "1", usesPer: "round" }], modifiers: [{ per: "encounter", max: 1 }] }, more = D.oneMoreUse(e);
t(more["system.effects"][0].uses === "1 + 1" && more["system.effects"][1].uses === "1" && more["system.modifiers"][0].max === 2, "one more in each counter");
const back = D.oneMoreUse({ effects: more["system.effects"], modifiers: more["system.modifiers"] }, -1);
t(back["system.effects"][0].uses === "1" && back["system.modifiers"][0].max === 1, "and taken back");
// Every new key has its words, and every field its place on the sheet.
const { SAGA } = await import(pathToFileURL(path.join(sys, "module/config.mjs"))), S = JSON.parse(fs.readFileSync(path.join(sys, "lang/en.json"))).SAGA;
for (const k of ["skill.@picked", "use.dcHalf", "use.noTake20", "use.halfAdjust", "use.coverTier", "aid.swift", "aid.damage", "aid.hinder", "carry.times", "equipment.noFortitude", "darkSide.price", "install.time", "ride.vehicles", "shop.less"]) t(SAGA.modifierTargets.includes(k) && S.Target[k], `words for ${k}`);
for (const k of ["knockedProne", "recovered", "rerolledLower"]) t(SAGA.effectTriggers.includes(k) && S.Trigger.on[k], k);
const schema = fs.readFileSync(path.join(sys, "module/data/item.mjs"), "utf8"), sheet = fs.readFileSync(path.join(sys, "module/sheets/item-sheet.mjs"), "utf8");
for (const k of [...D.SKILL_DEEDS, "lendsLore", "picksSkill", "takesSkill", "lendsSkills", "onlyShared", "oncePerTarget", "tempHalf", "spendsUse", "onMount", "sparesDarkSide", "rangeMore", "lendsDefense", "rerollSkill", "perTarget"])
  t(new RegExp(`\\b${k}: `).test(schema) && new RegExp(`\\b${k}: `).test(sheet) && S.Edit[k], `field ${k}`);
console.log(bad ? "skills FAILED" : "skills passed");
