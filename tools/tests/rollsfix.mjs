// Offline checks of what module/rolls.mjs works out for one weapon: node tools/tests/rollsfix.mjs "<system folder>"
import { pathToFileURL } from "node:url"; import path from "node:path";
const sys = process.argv[2];
globalThis.game = { user: { targets: new Set() }, i18n: { localize: k => k, format: (k, d) => `${k} ${JSON.stringify(d)}` } };
const { SAGA } = await import(pathToFileURL(path.join(sys, "module/config.mjs")));
globalThis.CONFIG = { SAGA };
const { collectModifiers } = await import(pathToFileURL(path.join(sys, "module/modifiers.mjs")));
const { weaponNumbers } = await import(pathToFileURL(path.join(sys, "module/rolls.mjs")));
let pass = 0, fail = 0; const eq = (m, got, want) => { if ( got === want ) pass++; else { fail++; console.log("FAIL", m, "| got", got, "| want", want); } };

const line = (target, value, group, more = {}) => ({ target, value, formula: "", type: "", condition: "", group, useSkill: "", ...more });
const actorWith = (items, { rules = [], proficient = [] } = {}) => ({
  uuid: "Actor.test", items: { get: () => null }, itemTypes: { weapon: [], upgrade: [] }, token: null, getActiveTokens: () => [],
  system: { size: "medium", abilities: { str: { mod: 2 }, dex: { mod: 1 } }, attack: { melee: 10, ranged: 9 }, damage: { melee: 6, ranged: 4, lightsaber: 6 },
    modifiers: collectModifiers(items), rules: new Set(rules), weaponProficiencies: new Set(proficient), familiarWeapons: [] } });
const weapon = (name, system) => ({ id: name, name, flags: {}, system: { tags: [], carry: "held", hands: 1, damage: "2d8", ...system } });

// A thrown melee weapon: lines that name the melee damage of its group stay with the swing; lines for ranged damage count on the throw.
{
  const a = actorWith([{ name: "Melee Spec", system: { modifiers: [line("damage.melee", 2, "Lightsabers")] } }, { name: "Thrower", system: { modifiers: [line("damage.ranged", 1, "Lightsabers")] } }], { proficient: ["lightsabers"] });
  const saber = weapon("Lightsaber", { group: "Lightsabers", lightsaber: true });
  eq("swing: melee damage line counts", weaponNumbers(a, saber, {}).damage, 8);
  const thrown = weaponNumbers(a, saber, {}, { thrown: true });
  eq("throw: a ranged attack", thrown.kind, "ranged");
  eq("throw: base damage as the swing's, melee line out, ranged line in", thrown.damage, 7);
  eq("throw: marked as a thrown weapon", thrown.props.includes("thrownWeapon"), true);
}
// A master of all exotic weapons: what names one exotic weapon names the one in hand.
{
  // (The groups of exotic weapons are read from the packs when the game starts: two of them stand in here.)
  const one = "Bowcaster", other = "Amphistaff";
  for ( const g of [one, other] ) SAGA.groupsOf.exotic.add(g.toLowerCase());
  const feats = [{ name: "Focus", system: { modifiers: [line("attack.all", 1, one)] } }, { name: "Spec", system: { modifiers: [line("damage.melee", 2, one)] } }];
  const staff = weapon("Staff", { group: other, exotic: true });
  const plain = weaponNumbers(actorWith(feats, { proficient: [one.toLowerCase()] }), staff, {});
  eq("without the rule: not proficient", plain.proficient, false);
  eq("without the rule: no bonus of the other weapon's", plain.attack, 10 + SAGA.nonProficientPenalty);
  const master = weaponNumbers(actorWith(feats, { proficient: [one.toLowerCase()], rules: ["exoticAlike"] }), staff, {});
  eq("with it: proficient", master.proficient, true);
  eq("with it: the attack line counts", master.attack, 11);
  eq("with it: the damage line counts", master.damage, 8);
  const club = weaponNumbers(actorWith(feats, { proficient: ["simple weapons"], rules: ["exoticAlike"] }), weapon("Club", { group: "Simple Weapons" }), {});
  eq("a weapon that is not exotic gains nothing", club.attack, 10);
}
// What a creature makes of its cover: cover.more 5 takes cover for improved and stops there; cover.max is a step up, as far as total.
{
  const { coverMade } = await import(pathToFileURL(path.join(sys, "module/rolls.mjs")));
  const them = totals => ({ system: { modifiers: { totals } } }), lv = (level, totals) => { const c = coverMade({ level }, them(totals)); return `${c.level}${c.more ? `+${c.more}` : ""}`; };
  eq("nothing of its own", lv("cover", {}), "cover");
  eq("more: cover to improved", lv("cover", { "cover.more": 5 }), "improved");
  eq("more: improved stays", lv("improved", { "cover.more": 5 }), "improved");
  eq("more: a small amount is added", lv("cover", { "cover.more": 2 }), "cover+2");
  eq("max: cover to improved", lv("cover", { "cover.max": 1 }), "improved");
  eq("max: improved to total", lv("improved", { "cover.max": 1 }), "total");
  eq("max: no cover, none made", lv("none", { "cover.max": 1 }), "none");
}
// A reroll of the whole damage is no part of a weapon's numbers or notes.
{
  const a = actorWith([{ name: "Again", system: { modifiers: [line("damage.melee", 0, "", { kind: "reroll", keep: "better", condition: "Again" })] } }], { proficient: ["simple weapons"] });
  const w = weaponNumbers(a, weapon("Club", { group: "Simple Weapons" }), {});
  eq("reroll line: no note", w.damageNotes.length, 0);
}
console.log(`${pass} pass ${fail} fail`);
process.exit(fail ? 1 : 0);
