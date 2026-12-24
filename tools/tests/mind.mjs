// What the Force and the mind do to one another: the pure parts.   node tools/tests/mind.mjs <system folder>
import fs from "node:fs";
import path from "node:path";
const root = process.argv[2] ?? process.cwd(), read = f => fs.readFileSync(path.join(root, f), "utf8");
const M = await import("data:text/javascript," + encodeURIComponent(read("module/mindfields.mjs").replace(/^import .*$/gm, "")));
let bad = 0;
const t = (cond, msg) => { if ( !cond ) { bad++; console.log("FAIL", msg); } };

// A result a step lower.
const slow = { tiers: [{ dc: 15 }, { dc: 20 }, { dc: 25 }], effects: [] };
t(M.oneStepLower(slow, 21) === 19, "21 does what DC 15 does");
t(M.oneStepLower(slow, 30) === 24, "the highest does what the one below does");
t(M.oneStepLower(slow, 16) === 14, "the lowest does nothing");
t(M.oneStepLower(slow, 9) === 9, "nothing reached stays nothing");
t(M.oneStepLower({ tiers: [], effects: [] }, 21) === 21, "no table, nothing to lessen");
t(M.oneStepLower({ tiers: [{ dc: 15 }], effects: [] }, 21) === 21, "one result alone is not lessened");
t(M.oneStepLower({ tiers: [], effects: [{ atResult: 1 }, { atResult: 15 }, { atResult: 20 }, { atResult: 25, cost: "forcePoint" }] }, 26) === 19, "bands of effects, without paid ones");
// One Force Point for every copy.
const two = M.mergePaid([{ source: "A", index: 0, value: 3, onePoint: true }, { source: "B", index: 0, value: 2 }, { source: "A", index: 0, value: 3, onePoint: true }, { source: "B", index: 0, value: 2 }]);
t((two.length === 3) && (two[0].value === 6), "copies paid with one point are added together, others are not");
// A suite of powers.
t(M.powerMix({ dark: 1, total: 3, allowed: 4, needDark: 2, noLight: 4 }).dark === 0, "a place is left for the one missing");
t(M.powerMix({ dark: 0, total: 3, allowed: 4, needDark: 2, noLight: 4 }).dark === 1, "one missing with no place for it");
t(M.powerMix({ dark: 2, light: 1, total: 4, allowed: 4, needDark: 2, noLight: 4 }).light === 1, "a light side power too many");
t(M.powerMix({ dark: 2, light: 1, total: 8, allowed: 8, needDark: 2, noLight: 4 }).light === 0, "light side powers in other places are fine");
t(M.powerMix({ light: 3, total: 3, allowed: 3 }).light === 0, "nothing asked, nothing said");
// Who may be aimed at, and who notices.
const notes = [null, { power: "Mind Trick", on: "Actor.a" }];
t(M.barredOn(notes, "mind trick", "Actor.a") && !M.barredOn(notes, "Mind Trick", "Actor.b") && !M.barredOn(notes, "Fear", "Actor.a"), "that power, on that creature");
t(M.holdsFirm(20, 20) && !M.holdsFirm(20, 19), "an equal check holds");
t(M.perceives({ clear: false }) && M.perceives({ clear: true, deaf: true }) && !M.perceives({ clear: false, deaf: true }) && !M.perceives({ blind: true, deaf: true }), "sees or hears");
// Every new field has its words.
const l = JSON.parse(read("lang/en.json")).SAGA, sheet = read("module/sheets/item-sheet.mjs"), schema = read("module/data/item.mjs");
for ( const k of ["onePower", "barsPower", "keepsDie", "lendsOwnDefense", "cannotNotice", "inSight", "onlyTrained", "lendsNot", "rerollsPower", "onePoint"] ) t(l.Edit[k] && sheet.includes(`${k}: `) && schema.includes(`${k}: new f.`), `${k}: schema, sheet and words`);
const used = [...read("module/minddeeds.mjs").matchAll(/\bM\("(\w+)"/g)].map(m => m[1]);
for ( const k of used ) t(typeof l.Mind[k] === "string", `words for ${k}`);
console.log(bad ? "mind FAILED" : "mind passed");
process.exitCode = bad ? 1 : 0;
