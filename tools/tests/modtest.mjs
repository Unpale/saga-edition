import path from "node:path"; import fs from "node:fs"; import { pathToFileURL } from "node:url";
const sys = process.argv[2];
const M = await import(pathToFileURL(path.join(sys, "module/modifiers.mjs")));
const dir = path.join(sys, "packs/_source/talents");
const all = fs.readdirSync(dir).map(f => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")));
const get = (name, patch = {}) => { const d = structuredClone(all.find(t => t.name === name)); if (!d) throw new Error("no talent " + name); Object.assign(d.system, patch); return d; };
let fails = 0;
const eq = (name, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) fails++; console.log(ok ? "pass" : "FAIL", name, ok ? "" : `\n   got  ${JSON.stringify(got)}\n   want ${JSON.stringify(want)}`); };

let r = M.collectModifiers([get("Melee Smash")]);
eq("Melee Smash adds +1 melee damage", r.totals, { "damage.melee": 1 });

// Niman is tied to having a lightsaber in hand, the other two to their switches: with neither, nothing.
r = M.collectModifiers([get("Niman"), get("Lightsaber Defense"), get("Dark Presence")], undefined, { states: new Set() });
eq("switched-off talents add nothing", r.totals, {});
r = M.collectModifiers([get("Niman", { active: true }), /* one effect, up to its three copies */ { name: "Lightsaber Defense", system: { modifiers: [{ target: "defense.reflex", value: 2, type: "deflection" }] } }, /* now a Use button: its effect on its user */ ({ name: "Dark Presence", system: { modifiers: get("Dark Presence").system.effects.find(e => e.applies === "self").modifiers } })], undefined, { states: new Set(["holdingLightsaber"]) });
eq("switched on: Niman + 2x Lightsaber Defense + Dark Presence", r.totals, { "defense.reflex": 4, "defense.will": 2, "defense.fortitude": 1 });

r = M.collectModifiers([{ name: "Something of a chosen defense", system: { chosenDefense: "will", modifiers: [{ target: "defense.@chosen", value: 1, type: "force" }] } }]);
eq("a modifier to the chosen defense goes to it", r.totals, { "defense.will": 1 });

r = M.collectModifiers([get("Force Persuasion"), get("Force Pilot")]);
eq("substitutions", r.substitutions.map(s => `${s.skill}<-${s.from}`), ["persuasion<-useTheForce", "pilot<-useTheForce"]);
eq("substitution talents grant training", [get("Force Persuasion").system.grantedSkills, get("Force Pilot").system.grantedSkills], [["persuasion"], ["pilot"]]);

r = M.collectModifiers([get("Weapon Specialization")]);
eq("chosen group not typed yet: pending, nothing applied", [r.pending, r.reminders.length], [["Weapon Specialization"], 0]);
r = M.collectModifiers([get("Weapon Specialization", { weaponGroup: "Rifles" }), get("Greater Weapon Focus", { weaponGroup: "rifles" }), get("Weapon Specialization (Lightsabers)"), get("Sneak Attack"), get("Melee Smash")]);
// Sneak Attack is tied to a flat-footed target: it says nothing otherwise, and speaks up by itself when the target is.
eq("rifle damage roll: +2 from Weapon Specialization, no Sneak Attack against a ready target", M.rollModifiers(r.reminders, ["damage.ranged"], "Rifles"), { bonus: 2, dice: 0, extra: [], several: 0, notes: [], triggered: [] });
eq("rifle damage roll against a flat-footed target: Sneak Attack speaks up", M.rollModifiers(r.reminders, ["damage.ranged"], "Rifles", { when: ["targetFlatFooted"] }).notes.some(n => n.startsWith("Sneak Attack")), true);
eq("rifle attack roll: +1 from Greater Weapon Focus", M.rollModifiers(r.reminders, ["attack.ranged"], "Rifles").bonus, 1);
eq("pistol gets neither", [M.rollModifiers(r.reminders, ["attack.ranged"], "Pistols").bonus, M.rollModifiers(r.reminders, ["damage.ranged"], "Pistols").bonus], [0, 0]);
eq("lightsaber melee damage: +2 group bonus (Melee Smash is in totals)", [M.rollModifiers(r.reminders, ["damage.melee"], "Lightsabers").bonus, r.totals["damage.melee"]], [2, 1]);
eq("unarmed melee damage gets no group bonus", M.rollModifiers(r.reminders, ["damage.melee"], "").bonus, 0);

r = M.collectModifiers([get("Acute Senses"), get("Educated"), get("Extreme Effort")]);
eq("Perception reminder", M.rollModifiers(r.reminders, ["skill.perception", "skill.all"]).notes, ["Acute Senses: may reroll; the second result stands"]);
eq("Educated opens the trained uses of Knowledge", get("Educated").system.grantsUses.length, 3);
eq("Extreme Effort reminder carries its +5", M.rollModifiers(r.reminders, ["skill.climb", "skill.all"]).notes, ["Extreme Effort: +5 Extreme Effort"]);
eq("conditional bonuses never reach the totals", r.totals, {});

// Every modifier target must be one the system understands
const skills = Object.keys((await import(pathToFileURL(path.join(sys, "module/config.mjs")))).SAGA.skills);
const { SAGA: CFG } = await import(new URL("module/config.mjs", "file:///" + process.argv[2].replaceAll("\\", "/").replace(/\/?$/, "/")));
const ok = new Set([...CFG.modifierTargets, "defense.reflex", "defense.fortitude", "defense.will", "defense.all", "defense.@chosen", "skill.@chosen", "skill.all", "attack.melee", "attack.ranged", "attack.all", "damage.melee", "damage.ranged", "damage.all", "speed", "speedStarship", "shieldRating", "vehicleReflex", "threshold", "dr", "secondWind", "critRange", "damageTaken", "forcePoints", "forcePointsDaily", ...skills.map(k => "skill." + k), ...["str", "dex", "con", "int", "wis", "cha"].map(k => "ability." + k)]);
const bad = all.flatMap(t => (t.system.modifiers ?? []).filter(m => !ok.has(m.target) || (m.useSkill && !skills.includes(m.useSkill))).map(m => `${t.name}: ${m.target}`));
eq("all modifier targets are known", bad, []);
const badGranted = all.flatMap(t => (t.system.grantedSkills ?? []).filter(k => !skills.includes(k)).map(k => t.name + ": " + k));
eq("all granted skills are known", badGranted, []);
const names = new Set([...all.map(t => t.name), ...["feats", "force-powers"].flatMap(d => fs.readdirSync(path.join(sys, "packs/_source", d)).map(f => JSON.parse(fs.readFileSync(path.join(sys, "packs/_source", d, f), "utf8")).name))]);
const isNamed = p => p.split("|").map(n => n.trim()).every(n => names.has(n) || names.has(n.replace(/ \((?:.+)\)$/, "")));
eq("every prerequisite names a talent, a feat or a Force power", all.flatMap(t => (t.system.prerequisites ?? []).filter(p => !isNamed(p)).map(p => t.name + " needs " + p)), []);
eq("ids are unique and valid", [new Set(all.map(t => t._id)).size === all.length, all.every(t => /^[A-Za-z0-9]{16}$/.test(t._id))], [true, true]);
console.log(fails ? fails + " FAILED" : "all passed", "|", all.length, "talents in", new Set(all.map(t => t.system.tree)).size, "trees");
