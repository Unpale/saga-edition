import fs from "node:fs";
const B = new URL("../../module/", import.meta.url).href + "";
const Th = await import(B + "threat.mjs"), T = await import(B + "turn.mjs"), W = await import(B + "waiting.mjs"), C = await import(B + "conditions.mjs"), M = await import(B + "modifiers.mjs"), D = await import(B + "damage.mjs");
const { SAGA } = await import(B + "config.mjs");
const t = (n, got, want) => console.log(JSON.stringify(got) === JSON.stringify(want) ? "pass" : "FAIL", n, JSON.stringify(got), JSON.stringify(want));
const sq = (x, y, w = 1) => ({ x: x * 100, y: y * 100, w: w * 100, h: w * 100 });
t("adjacent is 1", Th.squaresApart(sq(0, 0), sq(1, 0), 100), 1);
t("diagonal is 1", Th.squaresApart(sq(0, 0), sq(1, 1), 100), 1);
t("two away", Th.squaresApart(sq(0, 0), sq(2, 0), 100), 2);
t("same square", Th.squaresApart(sq(0, 0), sq(0, 0), 100), 0);
t("large creature", Th.squaresApart(sq(0, 0, 2), sq(3, 0), 100), 2);
t("melee weapon threatens", Th.threatens({ weapons: [{ held: true, ranged: false }] }), true);
t("rifle does not", Th.threatens({ weapons: [{ held: true, ranged: true }] }), false);
t("pistol does", Th.threatens({ weapons: [{ held: true, ranged: true, opportunity: true }] }), true);
t("holstered does not", Th.threatens({ weapons: [{ held: false, ranged: false }] }), false);
t("natural weapon does", Th.threatens({ weapons: [{ natural: true }] }), true);
t("unarmed does not", Th.threatens({ weapons: [] }), false);
t("martial arts does", Th.threatens({ rules: ["martialArts"], weapons: [] }), true);
t("flat-footed does not", Th.threatens({ flatFooted: true, weapons: [{ held: true, ranged: false }] }), false);
t("combat reflexes flat-footed does", Th.threatens({ flatFooted: true, rules: ["combatReflexes"], weapons: [{ held: true, ranged: false }] }), true);
t("limit", [Th.opportunityLimit([], 3), Th.opportunityLimit(["combatReflexes"], 3), Th.opportunityLimit(["combatReflexes"], -1)], [1, 4, 1]);
t("provoked by reach", Th.provokedBy(sq(2, 0), [{ id: "a", space: sq(0, 0), reach: 1, threatens: true }, { id: "b", space: sq(0, 0), reach: 2, threatens: true }, { id: "c", space: sq(3, 0), reach: 1, threatens: false }], 100), ["b"]);
// movement in squares
let p = T.freshActions();
let m = T.chargeMovement(p, 4, 6); t("4 of 6: one move", [m.ok, m.pool.standard, m.pool.move, m.pool.swift], [true, 1, 0, 1]);
m = T.chargeMovement(m.pool, 6, 6); t("6 of 6: still one", [m.pool.standard, m.pool.move], [1, 0]);
m = T.chargeMovement(m.pool, 8, 6); t("8 of 6: a second move", [m.ok, m.pool.standard, m.pool.move], [true, 0, 0]);
m = T.chargeMovement(m.pool, 13, 6); t("13 of 6: none left", m.ok, false);
let a = T.spendAction(T.chargeMovement(p, 3, 6).pool, "swift").pool; m = T.chargeMovement(a, 5, 6); t("moving again after acting: second move", [m.ok, m.pool.standard, m.pool.move, m.pool.swift], [true, 0, 0, 0]);
const charged = T.spendAction(T.refundMovement(T.chargeMovement(p, 5, 6).pool), "standard"); t("charge gives the move back", [charged.pool.standard, charged.pool.move, charged.pool.swift], [0, 1, 1]);
// carrying
const ca = (f, to, o) => { const r = T.carryAction(f, to, o); return `${r.action}${r.provokes ? "!" : ""}`; };
t("draw", ca("carried", "held", { weapon: true }), "move");
t("quick draw", ca("carried", "held", { weapon: true, quickDraw: true }), "swift");
t("holster quick", ca("held", "carried", { weapon: true, quickDraw: true }), "swift");
t("drop", ca("held", "dropped", { weapon: true }), "swift");
t("pick up provokes", ca("dropped", "held", { weapon: true, quickDraw: true }), "move!");
t("retrieve provokes", ca("stowed", "held", {}), "move!");
t("stow", ca("held", "stowed", {}), "move");
t("gear to hand", ca("carried", "held", {}), "move");
t("armor", ca("carried", "worn", {}), "none");
t("grip", ca("held", "held", {}), "");
// waiting
t("after 14 is 13.99", W.countAfter(14), 13.99); t("before 7 is 7.01", W.countBefore(7), 7.01);
// conditions
t("large squeezes to 1", C.squeezedSize(2, 2), { width: 1, height: 1 }); t("huge to 1.5", C.squeezedSize(3, 3), { width: 1.5, height: 1.5 }); t("medium cannot", C.squeezedSize(1, 1), null);
t("movement skills", [C.movementSkill("jump"), C.movementSkill("stealth")], [true, false]);
// core rules through the engine
const core = SAGA.coreRules.map(r => ({ name: r.name, system: { modifiers: r.modifiers } }));
const g = n => JSON.parse(fs.readFileSync(`packs/_source/${n}.json`, "utf8"));
const roll = (items, target, when, states = []) => { const c = M.collectModifiers(items, () => 0, { states: new Set(states) }); return (c.totals[target] ?? 0) + M.rollModifiers(c.reminders, [target], "", { when, skipPlain: true }).bonus; };
t("flanking +2", roll(core, "attack.melee", ["melee", "flanking"]), 2);
t("prone target melee +5", roll(core, "attack.melee", ["melee", "targetProne"]), 5);
t("prone target ranged -5", roll(core, "attack.ranged", ["ranged", "targetProne"]), -5);
t("prone and helpless do not add up", roll(core, "attack.melee", ["melee", "targetProne", "targetHelpless"]), 5);
t("helpless ranged nothing", roll(core, "attack.ranged", ["ranged", "targetHelpless"]), 0);
t("prone attacker -5 melee", roll(core, "attack.melee", ["melee"], ["prone"]), -5);
t("prone attacker ranged 0", roll(core, "attack.ranged", ["ranged"], ["prone"]), 0);
t("into melee -5", roll(core, "attack.ranged", ["ranged", "intoMelee"]), -5);
t("precise shot removes it", roll([...core, g("feats/precise-shot")], "attack.ranged", ["ranged", "intoMelee"]), 0);
t("precise shot is no bonus", roll([...core, g("feats/precise-shot")], "attack.ranged", ["ranged"]), 0);
t("flank and prone add up", roll(core, "attack.melee", ["melee", "flanking", "targetProne"]), 7);
// ion and cybernetics
const ion = o => D.resolveDamage({ amount: 20, hp: 30, threshold: 15, condition: 0, kind: "ion", ...o });
t("ion on flesh: half, no steps", [ion({}).taken, ion({}).steps], [10, 0]);
t("ion on cybernetics: two steps", ion({ cyber: true }).steps, 2);
t("ion on a droid: two steps", ion({ droid: true }).steps, 2);
t("quick draw rule", g("feats/quick-draw").system.rules, ["quickDraw"]);
t("pistol opportunity", g("weapons/blaster-pistol").system.opportunity, true);
