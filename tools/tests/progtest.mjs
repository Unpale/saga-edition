import path from "node:path"; import fs from "node:fs"; import { pathToFileURL } from "node:url";
const sys = process.argv[2];
const { buildProgression, progressionView, abilityIncreases } = await import(pathToFileURL(path.join(sys, "module/progression.mjs")));
const src = n => JSON.parse(fs.readFileSync(path.join(sys, "packs/_source/classes", n + ".json"), "utf8"));
const mk = (id, name, system) => ({ id, name, system: { talents: true, bonusFeats: true, startingFeats: [], talentTrees: [], ...system } });
export const classes = [
  mk("sol", "Soldier", src("soldier").system), mk("sco", "Scoundrel", src("scoundrel").system), mk("jed", "Jedi", src("jedi").system),
  mk("gun", "Gunslinger", { hitDie: 8, bab: "full", reflex: 4, fortitude: 0, will: 2, bonusFeats: false, forcePoints: 6 }),
  mk("eli", "Elite Trooper", { hitDie: 12, bab: "full", reflex: 2, fortitude: 4, will: 0, bonusFeats: false, forcePoints: 6 }),
  mk("imp", "Imperial Knight", { hitDie: 10, bab: "full", reflex: 2, fortitude: 2, will: 2, bonusFeats: false, forcePoints: 6 })
];
const order = [["sol", 1], ["sco", 1], ["sol", 4], ["sco", 1], ["gun", 1], ["sol", 3], ["eli", 1], ["sco", 1], ["sol", 1], ["jed", 1], ["imp", 1]];
export const entries = order.flatMap(([id, n]) => Array.from({ length: n }, () => ({ classId: id, hp: 5, choices: {} })));
entries[3].choices.abilities = ["dex", "con"]; entries[7].choices.abilities = ["dex", "dex"]; entries[1].choices.startingFeat = "Point-Blank Shot";
export const prog = buildProgression(entries, id => classes.find(c => c.id === id));
if (process.argv[3] !== "quiet") {
  for (const r of prog.rows) console.log(String(r.characterLevel).padStart(2), (r.cls.name + " " + r.classLevel).padEnd(18), ("hp " + r.hp + (r.hpFixed ? " fixed" : " d" + r.hitDie)).padEnd(13), Object.entries(r.slots).filter(([, v]) => v).map(([k]) => k).join(", "));
  const bab = classes.reduce((s, c) => { const L = prog.counts[c.id] ?? 0; return s + (c.system.bab === "full" ? L : Math.floor(L * 0.75)); }, 0);
  console.log("level", prog.level, "| counts", JSON.stringify(prog.counts), "| BAB", bab, "| hp from levels", prog.hp, "| ability increases", JSON.stringify(abilityIncreases(entries)), "| last class", prog.lastClass.name);
}
