import path from "node:path"; import { pathToFileURL } from "node:url";
const sys = process.argv[2];
const PM = await import(pathToFileURL(path.join(sys, "module/progression.mjs")));
const cls = { id: "a", name: "Scout", system: { hitDie: 8, bab: "threeQuarters", talents: true, bonusFeats: true, startingFeats: ["X"], talentTrees: [], trainedSkills: 5, startingCredits: "3d4 * 250", reflex: 2, fortitude: 1, will: 0 } };
const entries = [1, 2, 3].map(() => ({ classId: "a", hp: 3, choices: {} }));
for (const mode of ["rolled", "average", "maximum"]) {
  const p = PM.buildProgression(entries, () => cls, { hpMode: mode });
  const v = PM.progressionView(p, { classes: [cls], talents: [], feats: [], abilities: { str: "Strength" }, loc: (k, d) => k + (d ? JSON.stringify(d) : "") });
  console.log(mode.padEnd(8), "hp per level", p.rows.map(r => r.hp).join(","), "total", p.hp, "| labels:", v.map(r => r.hpLabel || "input").join(" ; "));
  if (mode === "rolled") console.log("  level 1 notes:", v[0].notes.join(" | "));
}
