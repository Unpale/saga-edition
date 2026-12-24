import path from "node:path"; import fs from "node:fs"; import { pathToFileURL } from "node:url";
const sys = process.argv[2];
const M = await import(pathToFileURL(path.join(sys, "module/modifiers.mjs")));
const dir = path.join(sys, "packs/_source/talents");
const all = fs.readdirSync(dir).map(f => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")));
const get = (name, patch = {}) => { const d = structuredClone(all.find(t => t.name === name)); Object.assign(d.system, patch); return d; };
const fx = (name, i = 0, source = "Kira") => { const e = all.find(t => t.name === name).system.effects[i]; return { name, system: { modifiers: e.modifiers.map(m => ({ ...m, condition: m.condition.replaceAll("{source}", source) })) } }; };
let fails = 0;
const eq = (name, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) fails++; console.log(ok ? "pass" : "FAIL", name, ok ? "" : `\n   got  ${JSON.stringify(got)}\n   want ${JSON.stringify(want)}`); };
const B = (target, value, type, source) => ({ target, value, type, source });
eq("same type: only the larger counts", M.stack([B("a", 1, "insight", "x"), B("a", 2, "insight", "y")]), { a: 2 });
eq("different types add up", M.stack([B("a", 1, "insight", "x"), B("a", 2, "morale", "y")]), { a: 3 });
eq("untyped bonuses add up", M.stack([B("a", 1, "", "x"), B("a", 2, "", "y")]), { a: 3 });
eq("dodge and circumstance add up", M.stack([B("a", 1, "dodge", "x"), B("a", 1, "dodge", "y"), B("a", 2, "circumstance", "z"), B("a", 1, "circumstance", "w")]), { a: 5 });
eq("penalties always add up, even typed", M.stack([B("a", -2, "morale", "x"), B("a", -1, "morale", "y"), B("a", 1, "morale", "z")]), { a: -2 });
eq("one talent taken twice counts as one growing bonus", M.stack([B("a", 1, "deflection", "Lightsaber Defense"), B("a", 1, "deflection", "Lightsaber Defense")]), { a: 2 });
eq("Born Leader and Battle Meditation (both insight) give +1, not +2", M.collectModifiers([fx("Born Leader"), fx("Battle Meditation")]).totals, { "attack.melee": 1, "attack.ranged": 1 });
eq("Inspire Confidence (morale) on top of Born Leader (insight) gives +2", M.collectModifiers([fx("Born Leader"), fx("Inspire Confidence")]).totals, { "attack.melee": 2, "attack.ranged": 2, "skill.all": 1 });
eq("Force Talisman and Greater Force Talisman do not stack", M.collectModifiers([get("Force Talisman", { active: true }), /* now a Use button: its effect */ ({ name: "Greater Force Talisman", system: { modifiers: get("Greater Force Talisman").system.effects[0].modifiers } })]).totals, { "defense.reflex": 1, "defense.fortitude": 1, "defense.will": 1 });
eq("Cover Fire: +1 Reflex", M.collectModifiers([fx("Cover Fire")]).totals, { "defense.reflex": 1 });
eq("Walk the Line: -2 to all defenses", M.collectModifiers([fx("Walk the Line")]).totals, { "defense.reflex": -2, "defense.fortitude": -2, "defense.will": -2 });
const ub = M.collectModifiers([fx("Unbalance Opponent", 0, "Kira")]);
eq("Unbalance Opponent: reminder on the debuffed creature's attacks naming who applied it", M.rollModifiers(ub.reminders, ["attack.melee"]).notes, ["Unbalance Opponent: against Kira: do not add your Strength bonus to the attack roll"]);
eq("Fool's Luck has three choices", all.find(t => t.name === "Fool's Luck").system.effects.map(e => e.label), ["Attacks", "Skills", "Defenses"]);
eq("Weaken Resolve sets off its check, Improved Weaken Resolve its 1-minute debuff", ["Weaken Resolve", "Improved Weaken Resolve"].map(n => { const e = all.find(t => t.name === n).system.effects[0]; return `${e.applies}/${e.duration}`; }), ["self/manual", "target/minute"]);
const withFx = all.filter(t => (t.system.effects ?? []).length);
eq("every effect is well formed", withFx.flatMap(t => t.system.effects.filter(e => !["self", "allies", "target", "enemies"].includes(e.applies) || !["round", "turnEnd", "thisTurn", "minute", "day", "encounter", "manual"].includes(e.duration)).map(() => t.name)), []);
console.log(fails ? fails + " FAILED" : "all passed", "|", withFx.length, "talents have Use buttons");

// ---- Penalties that apply against the one creature that put the effect there
{
  const def = all.find(t => t.name === "Unbalance Opponent").system.effects[0];
  const onEnemy = { name: "Unbalance Opponent", system: { modifiers: def.modifiers.map(m => ({ ...m, condition: m.condition.replaceAll("{source}", "Kira"), versus: m.versus === "source" ? "Actor.kira" : "" })) } };
  const r = M.collectModifiers([onEnemy]);
  const ctx = against => ({ against, abilities: { str: 4 } });
  const e2 = (n, g, w) => { const ok = JSON.stringify(g) === JSON.stringify(w); if (!ok) fails++; console.log(ok ? "pass" : "FAIL", n, ok ? "" : JSON.stringify(g)); };
  e2("Unbalance Opponent: attacking Kira loses the +4 Strength bonus automatically", M.rollModifiers(r.reminders, ["attack.melee"], "", ctx(["Actor.kira"])), { bonus: -4, dice: 0, extra: [], several: 0, notes: ["Unbalance Opponent: -4 applied against this target"], triggered: [] });
  e2("Unbalance Opponent: attacking someone else changes nothing and says nothing", M.rollModifiers(r.reminders, ["attack.melee"], "", ctx(["Actor.other"])), { bonus: 0, dice: 0, extra: [], several: 0, notes: [], triggered: [] });
  e2("Unbalance Opponent: with nobody targeted it reminds, in case", M.rollModifiers(r.reminders, ["attack.melee"], "", ctx([])).notes, ["Unbalance Opponent: against Kira: do not add your Strength bonus to the attack roll"]);
  e2("Unbalance Opponent: a Strength penalty is not removed", M.rollModifiers(r.reminders, ["attack.melee"], "", { against: ["Actor.kira"], abilities: { str: -1 } }).bonus, 0);
  e2("Unbalance Opponent: ranged attacks are untouched", M.rollModifiers(r.reminders, ["attack.ranged"], "", ctx(["Actor.kira"])).bonus, 0);
  const f = all.find(t => t.name === "Inspire Fear II").system.effects[0];
  const fr = M.collectModifiers([{ name: "Inspire Fear II", system: { modifiers: f.modifiers.map(m => ({ ...m, formula: "", value: -1, versus: "Actor.boss" })) } }]);
  e2("Inspire Fear II: 1 more on attacks against the crime lord, applied automatically", M.rollModifiers(fr.reminders, ["attack.ranged"], "", ctx(["Actor.boss"])).bonus, -1);
  e2("Inspire Fear II: nothing in the sheet totals", fr.totals, {});
  console.log(fails ? fails + " FAILED in total" : "versus tests passed");
}
