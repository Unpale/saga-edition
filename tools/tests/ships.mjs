// Craft, their maneuvers and the templates put on them: the parts that need no table.
import fs from "node:fs"; import path from "node:path"; import { pathToFileURL } from "node:url";
const sys = process.argv[2]; let bad = 0; const eq = (name, got, want) => { if ( JSON.stringify(got) !== JSON.stringify(want) ) { bad++; console.log("FAIL", name, JSON.stringify(got), "wanted", JSON.stringify(want)); } };
const load = file => import(pathToFileURL(path.join(sys, "module", file)));
const read = (o, p) => p.split(".").reduce((x, k) => x?.[k], o);
const any = () => new Proxy(class {}, { get: (t, k) => (k === "prototype") ? t.prototype : (typeof k === "symbol") ? undefined : any() });
globalThis.foundry ??= { utils: {}, data: { fields: {} }, abstract: {}, applications: any(), canvas: any(), documents: any() };
foundry.utils.getProperty ??= read;
globalThis.game ??= {}; game.i18n ??= { localize: k => k, format: k => k };
const T = await load("templates.mjs"), G = await load("gunnery.mjs"), R = await load("reactions.mjs"), M = await load("modifiers.mjs");
await load("maneuvers.mjs");

// A prototype's two rolls, on top of what the template has already changed.
const proto = async rolls => {
  const actor = { system: { armor: 4, hp: { max: 105, value: 100 }, speed: { starship: 4 } }, _source: { system: { armor: 4, hp: { max: 105, value: 100 }, speed: { starship: 4 } } } };
  const upd = { "system.speed.starship": 5 }, lines = [], out = await T.rollPrototype(actor, (k, v) => { upd[k] = v; }, lines, upd, async () => rolls.shift());
  return [upd, out.shields, lines.length];
};
eq("faster, and frailer", await proto([7, 3]), [{ "system.speed.starship": 6, "system.hp.max": 95, "system.hp.value": 90 }, 0, 2]);
eq("tougher, and slower", await proto([4, 8]), [{ "system.speed.starship": 4, "system.hp.max": 115, "system.hp.value": 110 }, 0, 2]);
eq("shields, a 19 and the same line rolled again", await proto([5, 19, 6, 1]), [{ "system.speed.starship": 5, "system.armor": 2 }, 25, 2]);
eq("worse shields", (await proto([1, 6]))[1], -25);

// Closing in, no nearer than alongside.
const tok = (x, y, w = 1) => ({ x: x * 100, y: y * 100, width: w, height: w });
eq("a square nearer", (({ x, y, steps }) => [x, y, steps])(G.nearer(tok(0, 0), tok(2, 2), 1, 100)), [100, 100, 1]);
eq("alongside already", (({ x, y, steps, alongside }) => [x, y, steps, alongside])(G.nearer(tok(0, 0), tok(1, 0), 1, 100)), [0, 0, 0, true]);
eq("beside a larger craft", (({ x, steps, alongside }) => [x, steps, alongside])(G.nearer(tok(5, 0), tok(0, 0, 3), 4, 100)), [300, 2, true]);

// A weapon that only wears shields down.
eq("past the shield, up to it, a living shield, autofire on that", [G.wornShield(30, 31, 10), G.wornShield(30, 30, 10), G.wornShield(30, 90, 10, { living: true }), G.wornShield(30, 90, 10, { living: true, autofire: true }), G.wornShield(5, 9, 10)], [20, 30, 30, 20, 0]);

// Whom one is farther from as the turn ends.
eq("farther", R.fartherNow({ a: 2, b: 5, c: 3 }, { a: 4, b: 5, c: 1, d: 9 }), ["a"]);

// Dice added to a Force Point on an untrained check; what a craft makes of a check on it.
const of = (name, modifiers) => M.collectModifiers([{ name, system: { modifiers } }]);
const orphan = of("Orphaned", [{ target: "skill.all", value: 1, kind: "forcePlus", onlyFor: ["untrained"] }]);
eq("untrained", M.forceDiceFor(orphan.reminders, ["skill.stealth", "skill.all"], { tags: ["untrained"] }), { step: 0, atLeast: 0, plus: 1, plusFrom: "Orphaned" });
eq("trained", M.forceDiceFor(orphan.reminders, ["skill.stealth", "skill.all"], {}), { step: 0, atLeast: 0 });
eq("no part of the roll itself", M.rollModifiers(orphan.reminders, ["skill.all"], "", { tags: ["untrained"] }).bonus, 0);
const checked = (c, tags, when = []) => (c.totals.checked ?? 0) + M.rollModifiers(c.reminders, ["checked"], "", { tags, when }).bonus;
const junker = of("Junker", [{ target: "checked", value: 2, onlyFor: ["mechanics"] }]);
eq("a junker is easy to patch", [checked(junker, ["repair", "mechanics", ""]), checked(junker, ["usecomputer"])], [2, 0]);
const refit = of("Refitted", [{ target: "checked", value: -5, skillUse: "mechanics-repair" }, { target: "skill.mechanics", value: -5, skillUse: "mechanics-repair" }]);
eq("a refitted craft is not", [checked(refit, ["mechanics"], ["use:mechanics-repair"]), checked(refit, ["mechanics"], ["use:mechanics-jury-rig"])], [-5, 0]);
eq("nor for its crew", [M.rollModifiers(refit.reminders, ["skill.mechanics"], "", { when: ["use:mechanics-repair"], skipPlain: true }).bonus, M.rollModifiers(refit.reminders, ["skill.mechanics"], "", { when: [], skipPlain: true }).bonus, refit.totals["skill.mechanics"] ?? 0], [-5, 0, 0]);
const labels = ["Appendage (1 hour)", "Accessory (1 hour)", "Tool or instrument on an appendage (10 minutes)"], roche = of("Roche", [{ target: "checked", value: 5, type: "circumstance", skillUse: "mechanics-modify-droid", onlyFor: labels }]);
eq("a droid easy to modify", [checked(roche, ["mechanics", labels[0].toLowerCase()], ["use:mechanics-modify-droid"]), checked(roche, ["mechanics", "locomotion system (1 day)"], ["use:mechanics-modify-droid"])], [5, 0]);
const rows = JSON.parse(fs.readFileSync(path.join(sys, "packs/_source/skill-uses/mechanics-modify-droid.json"))).system.dcs.map(r => r.label);
eq("those lines are in the table", labels.every(l => rows.includes(l)), true);
// A hit made less after it landed (Shield Surge): the points come back where the hit took them.
eq("a hit made less", [G.surgeBack(14, 10, 20), G.surgeBack(14, 10, 6), G.surgeBack(14, 10, 0), G.surgeBack(14, 14, 6), G.surgeBack(14, 20, 6), G.surgeBack(14, 0, 6)], [{ hp: 0, temp: 10 }, { hp: 8, temp: 2 }, { hp: 10, temp: 0 }, { hp: 8, temp: 6 }, { hp: 8, temp: 6 }, { hp: 0, temp: 0 }]);
console.log(bad ? "ships FAILED" : "ships passed"); if ( bad ) process.exitCode = 1;
