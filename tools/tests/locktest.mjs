import path from "node:path"; import { pathToFileURL } from "node:url";
const PM = await import(pathToFileURL(path.join(process.argv[2], "module/progression.mjs")));
const base = () => [
  { classId: "a", hp: 0, locked: true, choices: { talent: "t1", feat: null } },
  { classId: "b", hp: 4, locked: true, choices: { startingFeat: "X", abilities: ["dex", null] } },
  { classId: "a", hp: 7, locked: false, choices: { bonusFeat: "f1" } }
];
const t = (name, mutate, xp, expect) => { const after = base(); mutate(after); const got = PM.historyViolation(base(), after, xp); console.log(got === expect ? "pass" : "FAIL", name, "->", got); };
t("no change", () => {}, 0, null);
t("fill empty choice on locked", l => { l[0].choices.feat = "f9"; }, 0, null);
t("fill second ability on locked", l => { l[1].choices.abilities = ["dex", "con"]; }, 0, null);
t("change made choice on locked", l => { l[0].choices.talent = "t2"; }, 0, "choice");
t("change first ability on locked", l => { l[1].choices.abilities = ["str", null]; }, 0, "choice");
t("clear made choice on locked", l => { l[1].choices.startingFeat = null; }, 0, "choice");
t("change class on locked", l => { l[0].classId = "b"; }, 0, "class");
t("change filled hp on locked", l => { l[1].hp = 6; }, 0, "hp");
t("set unrolled hp on locked", l => { l[0].hp = 5; }, 0, null);
t("unlock", l => { l[1].locked = false; }, 0, "unlocked");
t("remove locked", l => { l.splice(0, 1); }, 0, "class");
t("remove all", l => { l.length = 0; }, 0, "removed");
t("swap locked rows", l => { [l[0], l[1]] = [l[1], l[0]]; }, 0, "class");
t("edit unlocked freely", l => { l[2].classId = "b"; l[2].choices = {}; l[2].hp = 1; }, 0, null);
t("remove unlocked", l => { l.pop(); }, 0, null);
t("lock the unlocked one", l => { l[2].locked = true; }, 0, null);
t("gain level 4 without xp", l => { l.push({ classId: "a", hp: 0, choices: {} }); }, 5999, "xp");
t("gain level 4 with xp", l => { l.push({ classId: "a", hp: 0, choices: {} }); }, 6000, null);
console.log("xp table:", [1, 2, 3, 4, 5, 6, 10, 16, 20].map(n => n + ":" + PM.xpForLevel(n)).join(" "));
const cls = { id: "a", name: "Noble", system: { hitDie: 6, talents: true, bonusFeats: true } };
const p = PM.buildProgression([{ classId: "a", hp: 0 }, { classId: "a", hp: 1 }, { classId: "a", hp: 4 }, { classId: "a", hp: 0 }], () => cls);
console.log("hp with Con -2 (18-2, max(1,1-2), 4-2, unrolled 0) =", p.hpWith(-2), "| with Con +2 =", p.hpWith(2));
