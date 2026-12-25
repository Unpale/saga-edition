// Play-test fixes in modifiers.mjs, near.mjs and useresults.mjs: node tools/tests/fixc.mjs "<system folder>"
import { pathToFileURL } from "node:url";
globalThis.foundry = { utils: { escapeHTML: s => s }, applications: { api: { ApplicationV2: class {} } } }; globalThis.game = {};
const sys = process.argv[2];
const M = await import(pathToFileURL(sys + "/module/modifiers.mjs"));
const N = await import(pathToFileURL(sys + "/module/near.mjs"));
const U = await import(pathToFileURL(sys + "/module/useresults.mjs"));
let pass = 0, fail = 0;
const eq = (n, a, b) => { if ( JSON.stringify(a) === JSON.stringify(b) ) pass++; else { fail++; console.log("FAIL", n, JSON.stringify(a), "want", JSON.stringify(b)); } };
const item = (name, modifiers, more = {}) => ({ name, id: name, system: { modifiers, ...more } });

// A line that only has `unless` or `versusKinds` (Sets on an item) is judged on the roll, never part of the sheet's numbers.
let r = M.collectModifiers([item("Resist", [{ target: "defense.all", value: 5, type: "force", versusKinds: new Set(["darkSidePower"]) }]), item("Face", [{ target: "attack.all", value: 1, unless: new Set(["meCovered"]) }]),
  item("Binary", [{ target: "checkedWorst", value: 1, versusKinds: new Set(["mindAffecting"]) }])]);
eq("nothing of them in the totals", r.totals, {});
eq("defense against that kind", M.rollModifiers(r.reminders, ["defense.will"], "", { skipPlain: true, kinds: ["darkSidePower"] }).bonus, 5);
eq("defense against anything else", M.rollModifiers(r.reminders, ["defense.will"], "", { skipPlain: true, kinds: [] }).bonus, 0);
eq("attack without cover of one's own", M.rollModifiers(r.reminders, ["attack.melee"], "", { when: ["melee"] }).bonus, 1);
eq("attack from cover", M.rollModifiers(r.reminders, ["attack.melee"], "", { when: ["melee", "meCovered"] }).bonus, 0);
eq("rolled twice only by a mind-affecting check", [M.rollModifiers(r.reminders, ["checkedWorst"], "", { kinds: ["mindAffecting"] }).bonus, M.rollModifiers(r.reminders, ["checkedWorst"], "", { kinds: [] }).bonus], [1, 0]);
eq("plain arrays as before", M.collectModifiers([item("x", [{ target: "defense.will", value: 2, versusKinds: ["fear"] }])]).totals, {});
eq("a plain bonus still on the sheet", M.collectModifiers([item("x", [{ target: "defense.will", value: 2, unless: new Set(), versusKinds: new Set() }])]).totals, { "defense.will": 2 });

// A line that only ties a use's action to its item says nothing on the card; one with an amount or words does.
r = M.collectModifiers([item("Gimmick", [{ target: "skill.useComputer", action: "swift", skillUse: "use-computer-issue-routine-command" }]), item("Fade Out", [{ target: "skill.useComputer", value: 5, skillUse: "use-computer-issue-routine-command" }])]);
eq("no empty note", M.rollModifiers(r.reminders, ["skill.useComputer", "skill.all"], "", { when: ["use:use-computer-issue-routine-command"] }).notes, ["Fade Out: +5"]);
eq("the use is among the line's circumstances, with its action", r.reminders.filter(x => x.source === "Gimmick").map(x => [x.when, x.action, x.skillUse]), [[["use:use-computer-issue-routine-command"], "swift", ""]]);

// An amount added after the roll is seen (kind reroll, keep add) is offered as a button and never summed by itself.
r = M.collectModifiers([item("Hyperdriven", [{ target: "attack.all", condition: "once per day aboard a starship", kind: "reroll", keep: "add", per: "item", when: ["aboardStarship"], value: 8 }], { limit: "day" })]);
const aboard = M.rollModifiers(r.reminders, ["attack.ranged"], "", { when: ["ranged", "aboardStarship"] });
eq("not in the roll", aboard.bonus, 0);
eq("still named", aboard.notes.length, 1);
eq("offered aboard", M.rollOptions(r.reminders, ["attack.ranged"], "", { when: ["ranged", "aboardStarship"] }).rerolls.map(x => [x.keep, x.bonus, x.per]), [["add", 8, "item"]]);
eq("not offered on the ground", M.rollOptions(r.reminders, ["attack.ranged"], "", { when: ["ranged"] }).rerolls.length, 0);
r = M.collectModifiers([item("Acute", [{ target: "skill.perception", condition: "may reroll; the second result stands", kind: "reroll" }])]);
eq("a reroll's reminder beside the skill", M.rollModifiers(r.reminders, ["skill.perception"]).notes, ["Acute: may reroll; the second result stands"]);

// Only one's own minions counted, where the line says so: asked of each of those near.
const me = { space: { x: 0, y: 0, w: 100, h: 100 }, side: 1 }, near = is => ({ space: { x: 100, y: 0, w: 100, h: 100 }, side: 1, out: false, has: () => false, is });
const asked = [];
eq("a minion beside", N.countNear({ nearWho: "ally", nearSquares: 1, nearOnly: "minion" }, "Shelter", me, [near((what, giver) => { asked.push(what); return true; }), near(() => false)], 100), 1);
eq("asked as a minion", asked, ["minion"]);
eq("any ally where nothing narrows it", N.countNear({ nearWho: "ally", nearSquares: 1 }, "x", me, [near(() => false), near(() => false)], 100), 2);

// A class its user has no levels in counts none in an amount that names it.
eq("levels named by the effects", U.levelsFor([{ damage: "(@levels.sithApprentice + @levels.sithLord)d6" }, { damage: "floor((@levels.sithApprentice + @levels.sithLord)d6 / 2)" }], { jedi: 8, sithApprentice: 3 }), { sithApprentice: 3, sithLord: 0, jedi: 8 });
eq("nothing asked, nothing given", U.levelsFor([{ damage: "2d6" }], { jedi: 8 }), null);
const F = await import(pathToFileURL(sys + "/module/formula.mjs"));
eq("the dice are worked out", F.readyDice("(@levels.sithApprentice + @levels.sithLord)d6", { levels: U.levelsFor([{ damage: "@levels.sithLord" }, { damage: "@levels.sithApprentice" }], { sithApprentice: 3 }) }), "3d6");

// Round 2. "Whenever you reroll this, keep the better": no reroll of its own, and every reroll there is keeps the better result.
r = M.collectModifiers([item("Acute", [{ target: "skill.perception", condition: "may reroll", kind: "reroll" }]), item("Add", [{ target: "skill.perception", condition: "after", kind: "reroll", keep: "add", value: 3 }]),
  item("Instincts", [{ target: "skill.perception", condition: "always keep the better", kind: "rerollKeeps" }]), item("Swimmer", [{ target: "skill.swim", condition: "always keep the better", kind: "rerollKeeps" }])]);
eq("the reroll there is keeps the better, an added amount stays what it is", M.rollOptions(r.reminders, ["skill.perception", "skill.all"]).rerolls.map(o => [o.source, o.keep]), [["Acute", "better"], ["Add", "add"]]);
eq("it gives no reroll", M.rollOptions(r.reminders, ["skill.swim", "skill.all"]).rerolls, []);
eq("another skill's rerolls are left alone", M.rollOptions(M.collectModifiers([item("Acute", [{ target: "skill.perception", condition: "may reroll", kind: "reroll" }]), item("Swimmer", [{ target: "skill.swim", condition: "x", kind: "rerollKeeps" }])]).reminders, ["skill.perception"]).rerolls.map(o => o.keep), ["second"]);
eq("nothing in the totals or the roll", [r.totals, M.rollModifiers(r.reminders, ["skill.swim"], "", { skipPlain: true }).bonus], [{}, 0]);

// A line that is never for weapons of some group.
r = M.collectModifiers([item("Sniper", [{ target: "attack.ranged", value: 2, notGroups: new Set(["Heavy Weapons"]) }])]);
eq("not on the sheet", r.totals, {});
eq("with a rifle, with a heavy weapon, with no weapon named", [M.rollModifiers(r.reminders, ["attack.ranged"], "Rifles").bonus, M.rollModifiers(r.reminders, ["attack.ranged"], "Heavy Weapons").bonus, M.rollModifiers(r.reminders, ["attack.ranged"], "").bonus], [2, 0, 2]);
r = M.collectModifiers([item("Opt", [{ target: "attack.ranged", value: 2, condition: "aimed", notGroups: ["heavy weapons"] }])]);
eq("an option is not offered with that group", [M.rollOptions(r.reminders, ["attack.ranged"], "Rifles").bonuses.length, M.rollOptions(r.reminders, ["attack.ranged"], "heavy weapons").bonuses.length], [1, 0]);

// Movement in a round against a speed: the Sneak rows.
globalThis.game.i18n = { localize: k => k, format: k => k };
const SU = await import(pathToFileURL(sys + "/module/skilluse.mjs"));
eq("bands of movement", [0, 6, 7, 12, 13].map(n => SU.movedBand(n, 6)), ["", "", "movedOverSpeed", "movedOverSpeed", "movedOverDouble"]);

console.log(`${pass} pass ${fail} fail`);
if ( fail ) process.exit(1);
