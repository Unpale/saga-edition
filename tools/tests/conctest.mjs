import { pathToFileURL } from "node:url"; import path from "node:path"; import fs from "node:fs";
const sys = process.argv[2];
const { concealmentBetween } = await import(pathToFileURL(path.join(sys, "module/concealment.mjs")).href);
const { collectModifiers, rollModifiers } = await import(pathToFileURL(path.join(sys, "module/modifiers.mjs")).href);
let bad = 0; const t = (m, got, want) => { if (JSON.stringify(got) !== JSON.stringify(want)) { bad++; console.log("FAIL", m, got, want); } };
const G = 100, sq = (x, y) => ({ x: x * G, y: y * G, w: G, h: G });
const box = (x0, y0, x1, y1, o = {}) => ({ kind: "fog", total: false, ignoredBy: [], contains: (x, y) => x >= x0 * G && x <= x1 * G && y >= y0 * G && y <= y1 * G, ...o });
const lvl = o => concealmentBetween({ attacker: sq(0, 0), target: sq(6, 0), grid: G, ...o }).level;
t("open ground", lvl({}), "none");
t("fog bank between them", lvl({ zones: [box(3, -2, 4, 3)] }), "concealment");
t("fog off to the side", lvl({ zones: [box(3, 4, 4, 6)] }), "none");
t("target standing in smoke", lvl({ zones: [box(6, 0, 7, 1, { kind: "smoke" })] }), "concealment");
t("total concealment region", lvl({ zones: [box(3, -2, 4, 3, { total: true })] }), "total");
t("two sources do not add up", lvl({ zones: [box(3, -2, 4, 3), box(6, 0, 7, 1)] }), "concealment");
t("darkvision does not see through fog", lvl({ zones: [box(3, -2, 4, 3)], senses: ["darkvision"] }), "concealment");
t("a region that lists a sense is seen through by it", lvl({ zones: [box(3, -2, 4, 3, { kind: "smoke", ignoredBy: ["thermalVision"] })], senses: ["thermalVision"] }), "none");
t("painted poor light: low-light vision sees through", lvl({ zones: [box(3, -2, 4, 3, { kind: "poorLight" })], senses: ["lowLightVision"] }), "none");
t("painted darkness, total: low-light vision does not help", lvl({ zones: [box(5, -1, 8, 2, { kind: "darkness", total: true })], senses: ["lowLightVision"] }), "total");
t("painted darkness, total: darkvision sees through", lvl({ zones: [box(5, -1, 8, 2, { kind: "darkness", total: true })], senses: ["darkvision"] }), "none");
// melee: the target's space must be wholly inside
const adj = o => concealmentBetween({ attacker: sq(5, 0), target: sq(6, 0), grid: G, melee: true, ...o }).level;
t("melee: target wholly in smoke", adj({ zones: [box(6, 0, 7, 1)] }), "concealment");
t("melee: target half in smoke", adj({ zones: [box(6.5, 0, 7, 1)] }), "none");
// lighting
t("target in dim light", lvl({ light: "dim" }), "concealment");
t("dim light, low-light vision", lvl({ light: "dim", senses: ["lowLightVision"] }), "none");
t("target in darkness", lvl({ light: "dark" }), "total");
t("darkness, low-light vision", lvl({ light: "dark", senses: ["lowLightVision"] }), "total");
t("darkness, darkvision", lvl({ light: "dark", senses: ["darkvision"] }), "none");
t("bright light", lvl({ light: "bright" }), "none");
// what the target has of itself
t("the target's own concealment", lvl({ own: 1 }), "concealment");
t("own concealment counted as total", lvl({ own: 1, upgrade: true }), "total");
t("a blinded attacker", lvl({ blind: true }), "total");
t("the reason is named", concealmentBetween({ attacker: sq(0, 0), target: sq(6, 0), grid: G, zones: [box(3, -2, 4, 3, { name: "Marsh" })] }).sources.map(s => s.kind + ":" + s.name), ["fog:Marsh"]);
// the rules that react to it
const ld = f => { const d = JSON.parse(fs.readFileSync(path.join(sys, "packs/_source", f + ".json"), "utf8")); return { id: f, name: d.name, system: d.system }; };
const hit = (f, target, ctx, opt) => rollModifiers(collectModifiers([ld(f)], () => 0, opt).reminders, [target], "", { skipPlain: true, ...ctx }).bonus;
t("Keen Shot takes the -2 off", hit("talents/awareness--keen-shot", "attack.ranged", { when: ["ranged", "targetConcealed"] }), 2);
t("Keen Shot does nothing for total concealment", hit("talents/awareness--keen-shot", "attack.ranged", { when: ["ranged", "targetTotalConcealment"] }), 0);
t("Blind Shot takes the -5 off", hit("talents/gunslinger--blind-shot", "attack.ranged", { when: ["ranged", "targetTotalConcealment"] }), 5);
t("Sentinel's Observation when concealed from the target", hit("talents/jedi-sentinel--sentinels-observation", "attack.melee", { when: ["melee", "concealedFromTarget"] }), 2);
t("Sentinel's Observation otherwise", hit("talents/jedi-sentinel--sentinels-observation", "attack.melee", { when: ["melee"] }), 0);
// counted allies and real lightsabers
const squad = collectModifiers([ld("talents/brute-squad--squad-superiority")], () => 0).reminders;
const notes = allies => rollModifiers(squad, ["attack.melee"], "", { when: ["melee", "adjacent"], allies: { allyNearTarget: allies }, skipPlain: true }).notes.length;
t("Squad Superiority says nothing in words", notes(2), 0);
const jar = (states) => ("defense.reflex" in collectModifiers([{ name: "Jar'Kai", system: { modifiers: ld("talents/lightsaber-forms--jarkai").system.effects[0].modifiers } }], () => 1, { states: new Set(states) }).totals) ? 1 : 0;
t("Jar'Kai with a lightsaber and a blaster", jar(["holdingLightsaber", "holdingTwoWeapons"]), 0);
t("Jar'Kai with two lightsabers", jar(["holdingLightsaber", "holdingTwoWeapons", "holdingTwoLightsabers"]), 1);
t("Total Concealment talent carries its rule", ld("talents/camouflage--total-concealment").system.rules.includes("totalConcealment"), true);
console.log(bad ? `${bad} concealment tests FAILED` : "concealment tests passed");
{
  let bad = 0; const t = (m, got, want) => { if (JSON.stringify(got) !== JSON.stringify(want)) { bad++; console.log("FAIL", m, got, want); } };
  const ld = f => { const d = JSON.parse(fs.readFileSync(path.join(sys, "packs/_source", f + ".json"), "utf8")); return { id: f, name: d.name, system: d.system }; };
  const def = (f, target, ctx) => rollModifiers(collectModifiers([ld(f)], () => 0).reminders, [target], "", { skipPlain: true, ...ctx }).bonus;
  t("Hutt: +5 Will against Use the Force", def("species/hutt", "defense.will", { kinds: ["useTheForce"] }), 5);
  t("Hutt: nothing against Persuasion", def("species/hutt", "defense.will", { kinds: ["persuasion"] }), 0);
  t("Hutt: not on the sheet all the time", collectModifiers([ld("species/hutt")], () => 0).totals["defense.will"] ?? 0, 0);
  t("Poison Resistance against poison", def("feats/poison-resistance", "defense.fortitude", { kinds: ["poison"] }), 5);
  const hit = (f, target, ctx) => rollModifiers(collectModifiers([ld(f)], () => 0).reminders, [target], "", { skipPlain: true, ...ctx });
  t("Combined Fire after an ally damaged it", hit("talents/mercenary--combined-fire", "damage.ranged", { when: ["ranged", "targetDamagedByAlly"] }).bonus, 2);
  t("Combined Fire otherwise", hit("talents/mercenary--combined-fire", "damage.ranged", { when: ["ranged"] }).bonus, 0);
  t("Prime Targets with a lightsaber on an unattacked target", rollModifiers(collectModifiers([ld("talents/jedi-sentinel--prime-targets")], () => 0).reminders, ["damage.melee"], "Lightsabers", { skipPlain: true, when: ["melee", "lightsaber", "targetNotAttackedLately"] }).dice, 1);
  t("Attune Weapon marks a weapon and is good for attacks with it", (e => [e.marksWeapon, e.modifiers[0].value, e.modifiers[0].type].join())(ld("talents/force-item--attune-weapon").system.effects[0]), "true,1,force");
  t("Attune Weapon with another", hit("talents/force-item--attune-weapon", "attack.melee", { when: ["melee"], weaponNames: ["vibroblade"] }).bonus, 0);
  t("Attune Weapon needs no switch", ld("talents/force-item--attune-weapon").system.activatable, false);
  t("Dodge against the marked attacker", def("feats/dodge", "defense.reflex", { marks: ["Dodge"], against: ["Actor.x"] }), 1);
  t("Dodge against anyone else", def("feats/dodge", "defense.reflex", { marks: [], against: ["Actor.y"] }), 0);
  console.log(bad ? `${bad} kinds and events tests FAILED` : "kinds and events tests passed");
}
