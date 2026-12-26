// Stock droids as printed, ready-made people whose feats fit them, quirks that are a choice, a use that is left out, a check from an empty seat, what is worded for one.
//   node tools/tests/fixq6.mjs "<system folder>"
import fs from "node:fs"; import path from "node:path"; import { pathToFileURL } from "node:url";
const sys = process.argv[2] ?? process.cwd(), load = f => import(pathToFileURL(path.join(sys, "module", f)));
const read = f => fs.readFileSync(path.join(sys, f), "utf8"), dir = pack => path.join(sys, "packs/_source", pack), entry = (pack, f) => JSON.parse(fs.readFileSync(path.join(dir(pack), `${f}.json`), "utf8"));
const all = pack => fs.readdirSync(dir(pack)).filter(f => f.endsWith(".json")).map(f => JSON.parse(fs.readFileSync(path.join(dir(pack), f), "utf8")));
globalThis.foundry ??= { utils: { deepClone: o => JSON.parse(JSON.stringify(o)), escapeHTML: s => String(s) }, data: { fields: {} }, abstract: {}, applications: { api: {} } };
globalThis.game ??= { i18n: { localize: k => k, format: (k, d) => `${k}|${d?.name ?? ""}|${d?.why ?? ""}` }, user: { isGM: false } };
globalThis.Hooks ??= { on() {}, once() {} };
const told = []; globalThis.ui ??= { notifications: { warn: m => told.push(m), info() {} } };
let pass = 0, fail = 0;
const eq = (name, got, want) => { if ( JSON.stringify(got) === JSON.stringify(want) ) pass++; else { fail++; console.log("FAIL", name, JSON.stringify(got), "wanted", JSON.stringify(want)); } };
const { SAGA } = await load("config.mjs"), D = await load("droid.mjs"), M = await load("modifiers.mjs");

/* The speed a stock droid moves at is the one its block prints (kept on it as typed); those that print none stand still. */
const droids = all("droids"), base = d => D.droidSpeed(d.items.filter(i => (i.type === "droidSystem") && (i.system.category === "locomotion")).map(i => ({ speeds: i.system.speeds, active: i.system.active })), d.system.size) ?? d.system.speed;
eq("every stock droid is there", droids.length, 214);
eq("its locomotion gives the speed printed", droids.filter(d => base(d) !== d.system.speed).map(d => [d.name, base(d), d.system.speed]), []);
const speed = name => base(droids.find(d => d.name === name));
eq("known ones", ["Droideka-Series Destroyer Droid", "Droideka-Series Ultra Destroyer Droid", "PG-5 Gunnery Droid", "Shadow Droid", "Holocam Droid", "FX-7 Medical Droid", "Automated Sentry Gun", "R2-Series Astromech Droid"].map(speed), [2, 3, 4, 16, 8, 0, 0, 6]);
eq("rolled up, a droideka", D.droidSpeed(droids.find(d => d.name === "Droideka-Series Ultra Destroyer Droid").items.filter(i => i.name === "Wheeled").map(i => ({ speeds: i.system.speeds, active: true })), "huge"), 12);
eq("nothing of the block is left as a note", droids.filter(d => /Differences from the printed block/.test(d.system.notes)).length, 0);
const misc = name => { const s = droids.find(d => d.name === name).system; return [s.defenses?.reflex?.misc ?? 0, s.defenses?.fortitude?.misc ?? 0, s.defenses?.will?.misc ?? 0, s.threshold?.misc ?? 0]; };
eq("the difference stands in the Misc boxes", ["ASN-121 Assassin Droid", "A-DSD Advanced Dwarf Spider Droid", "Purge Trooper", "3PO-Series Protocol Droid"].map(misc), [[9, 0, 0, 0], [0, 8, 0, 5], [0, 0, 0, -10], [0, 0, 0, 0]]);

/* Ready-made people and droids: a Skill Focus is for a trained skill, and whoever uses the Force is sensitive to it. */
const people = [...all("npcs"), ...droids], rules = d => new Set(d.items.flatMap(i => i.system.rules ?? [])), grants = d => new Set(d.items.flatMap(i => i.system.grantedSkills ?? []));
eq("focus on a trained skill", people.filter(d => d.items.some(i => (i.type === "feat") && (i.system.rules ?? []).includes("skillFocus") && i.system.chosenSkill && !d.system.skills?.[i.system.chosenSkill]?.trained && !grants(d).has(i.system.chosenSkill))).map(d => d.name), []);
eq("sensitive to the Force", people.filter(d => !rules(d).has("forceSensitivity") && (d.system.skills?.useTheForce?.trained || d.items.some(i => (i.type === "forcePower") || (i.system.openTo === "forceSensitive")))).map(d => d.name), []);

/* Quirks */
const lines = (system, at = "") => { const c = M.collectModifiers([{ id: "q", name: "Q", type: "droidSystem", system: { ...system, pickedChoice: at } }]); return c.totals; };
const slow = entry("droid-systems", "slow").system;
eq("slow, nothing picked", lines(slow), {});
eq("slow of foot", lines(slow, "Speed"), { speed: -2 });
eq("slow to act", lines(slow, "Initiative"), { "skill.initiative": -2 });
eq("slow to think: every skill of Intelligence", Object.keys(lines(slow, "Intelligence skills")).sort(), Object.keys(SAGA.skills).filter(k => SAGA.skills[k] === "int").map(k => `skill.${k}`).sort());
eq("the choices of a quirk", D.choicesOf({ system: slow }), ["Speed", "Initiative", "Intelligence skills"]);
const alien = M.collectModifiers([{ id: "a", name: "Alien Appearance", type: "droidSystem", system: entry("droid-systems", "alien-appearance").system }]).reminders;
const roll = (key, name) => M.rollModifiers(alien, ["skill.persuasion", "skill.all"], "", { when: [`use:${key}`], tags: [key, name], skipPlain: true }).bonus;
eq("alien: intimidate, and the rest", [roll("persuasion-intimidate", "intimidate"), roll("persuasion-change-attitude", "change attitude")], [2, -2]);
eq("the lame leg is switched by hand", entry("droid-systems", "locomotion-malfunction").system.effects.map(e => [e.applies, e.duration, e.modifiers?.[0]?.value ?? 0, e.statuses ?? []]), [["self", "manual", -2, []], ["self", "manual", 0, ["flatFooted"]]]);

/* The restraining bolt */
const bolt = M.collectModifiers([{ id: "b", name: "Restraining Bolt", type: "droidSystem", system: { ...entry("droid-systems", "restraining-bolt").system, active: true } }]).reminders;
eq("motor control is cut, the voice is not", ["stealth", "acrobatics", "pilot", "persuasion", "useComputer"].map(k => !!M.barredBy(bolt, k, [])), [true, true, true, false, false]);
const { neverAttacks } = await load("attacks.mjs");
eq("and it attacks nobody", [neverAttacks({ name: "R2", effects: [{ name: "Bolt", active: true, flags: { "saga-edition": { bars: { on: "any" } } } }] }), neverAttacks({ name: "R2", effects: [] }), told.length], [true, false, 1]);

/* A software quirk's own use */
const use = entry("skill-uses", SAGA.droidUses.softQuirk).system;
eq("its DC and rule", [use.dc, use.onlyWithRule, use.take20, use.key], [SAGA.droidWork.quirk.softwareDc, "droidQuirks", false, SAGA.droidUses.softQuirk]);

/* Words */
const lang = JSON.parse(read("lang/en.json")).SAGA;
eq("one square, several squares", [lang.Vehicle.soMany.one, lang.Vehicle.soMany.many], ["1 square", "{n} squares"]);
eq("no plural of its own left where the number is put in words", ["tractor.pull", "tractor.pulled", "tractor.held", "fire.rangeTo", "did.move", "did.allOut"].filter(k => /\{\w+\} squares/.test(k.split(".").reduce((o, x) => o[x], lang.Vehicle))), []);
eq("killed or destroyed: the one it is", [/killed or destroyed/.test(lang.Damage.dead + lang.Damage.deadMachine), /destroyed/.test(lang.Damage.deadMachine), /killed/.test(lang.Damage.dead)], [false, true, true]);

console.log(`fixq6: ${pass} pass ${fail} fail`);
process.exit(fail ? 1 : 0);
