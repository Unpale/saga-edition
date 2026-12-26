import path from "node:path"; import fs from "node:fs"; import { pathToFileURL } from "node:url";
const sys = process.argv[2];
const M = await import(pathToFileURL(path.join(sys, "module/modifiers.mjs")));
const dir = path.join(sys, "packs/_source/talents");
const all = fs.readdirSync(dir).map(f => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")));
const get = name => structuredClone(all.find(t => t.name === name));
let fails = 0;
const eq = (name, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) fails++; console.log(ok ? "pass" : "FAIL", name, ok ? "" : `\n   got  ${JSON.stringify(got)}\n   want ${JSON.stringify(want)}`); };
// Relentless rides on Hunter's Target: build the merged effect the way effects.mjs does
const ht = get("Hunter's Target").system.effects[0];
const rel = get("Relentless").system.effects[0];
eq("Relentless adds itself to Hunter's Target and has no button of its own", [rel.addTo, rel.modifiers[0].versus], ["Hunter's Target", "source"]);
const merged = { name: "Hunter's Target", system: { modifiers: [...ht.modifiers, ...rel.modifiers].map(m => ({ ...m, condition: m.condition.replaceAll("{source}", "Vex"), versus: m.versus === "source" ? "Actor.vex" : "" })) } };
const r = M.collectModifiers([merged]);
eq("target attacks the hunter: the note appears", M.rollModifiers(r.reminders, ["attack.ranged"], "", { against: ["Actor.vex"] }).notes, ["Hunter's Target: against Vex: this cannot move Vex along the condition track"]);
eq("target attacks someone else: silent", M.rollModifiers(r.reminders, ["attack.ranged"], "", { against: ["Actor.other"] }).notes, []);
eq("target attacks with nobody targeted: reminded, in case", M.rollModifiers(r.reminders, ["attack.ranged"], "", { against: [] }).notes.length, 1);
eq("nothing changes the target's numbers", [r.totals, M.rollModifiers(r.reminders, ["attack.ranged"], "", { against: ["Actor.vex"] }).bonus], [{}, 0]);
eq("Gun Club switches on the club attack", get("Gun Club").system.rules, ["gunClub"]);
const dt = M.collectModifiers([get("Evasion"), get("Djem So"), get("Sprint"), get("Surefooted")]);
// (These were lines of words once. Each is acted on now: three by a rule of the engine, Djem So by an attack offered when its owner is hit in melee.)
eq("Evasion, Sprint and Surefooted are rules the engine acts on", ["Evasion", "Sprint", "Surefooted"].map(n => get(n).system.rules), [["evasion"], ["sprint"], ["surefooted"]]);
eq("Djem So answers a melee hit with an attack, once a round, for a Force Point", get("Djem So").system.effects.map(e => [e.trigger, e.triggerWhen, e.grants, e.cost, e.uses, e.usesPer]), [["hurt", ["melee"], "attack", "forcePoint", "1", "round"]]);
eq("none of them leaves a line of words on a roll", [M.rollModifiers(dt.reminders, ["damageTaken"]).notes, M.rollModifiers(dt.reminders, ["speed"]).notes], [[], []]);
eq("none of them touch speed or other totals", dt.totals, {});
const sd = get("Shift Defense I").system.effects;
eq("Shift Defense I: six choices", sd.map(e => e.label), ["Reflex +1, Fortitude -2", "Reflex +1, Will -2", "Fortitude +1, Reflex -2", "Fortitude +1, Will -2", "Will +1, Reflex -2", "Will +1, Fortitude -2"]);
eq("Shift Defense I applied", M.collectModifiers([{ name: "x", system: { modifiers: sd[0].modifiers } }]).totals, { "defense.reflex": 1, "defense.fortitude": -2 });
eq("Shift Defense III: +5 to one, -5 to the other two", M.collectModifiers([{ name: "x", system: { modifiers: get("Shift Defense III").system.effects[2].modifiers } }]).totals, { "defense.will": 5, "defense.reflex": -5, "defense.fortitude": -5 });
// (Which talents of the Core Rulebook still do nothing was asked here by a `source` field the items no longer have: packs/leftovers.mjs lists them now.)
console.log(fails ? fails + " FAILED" : "all passed");
