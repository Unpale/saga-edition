// Round 9 (W): a phasing move's end space, a jammer's reach on foot, flanking with where one stood, a line tied to one creature and
// its dice, "the other weapon's damage" kept for the damage roll, a line that holds only under an effect.
// node tools/tests/round9w.mjs "<system folder>"
import { pathToFileURL } from "node:url"; import path from "node:path";
const root = process.argv[2] ?? process.cwd();
globalThis.foundry = { utils: {}, data: { fields: {} }, abstract: {} };
globalThis.game = { i18n: { localize: k => k, format: k => k }, messages: { contents: [] } };
const at = file => import(pathToFileURL(path.join(root, "module", file)));
const G = await at("ground.mjs"), E = await at("effects.mjs"), M = await at("modifiers.mjs"), C = await at("cover.mjs");
let bad = 0, n = 0; const eq = (name, got, want) => { n++; if ( JSON.stringify(got) !== JSON.stringify(want) ) { bad++; console.log("FAIL", name, JSON.stringify(got), "wanted", JSON.stringify(want)); } };
const ID = "saga-edition", sq = (c, r) => ({ x: c * 100, y: r * 100, w: 100, h: 100 });

// Phase: where a phasing move may end
eq("an empty space is free", G.spaceTaken(sq(0, 0)), false);
eq("a creature in it", G.spaceTaken(sq(0, 0), [sq(0, 0)]), true);
eq("a creature beside it", G.spaceTaken(sq(0, 0), [sq(1, 0)]), false);
eq("a Large creature that reaches into it", G.spaceTaken(sq(1, 1), [{ x: 0, y: 0, w: 200, h: 200 }]), true);
eq("a wall along its edge", G.spaceTaken(sq(0, 0), [], [{ a: { x: 0, y: -50 }, b: { x: 0, y: 150 } }]), false);
eq("a wall through it", G.spaceTaken(sq(0, 0), [], [{ a: { x: 50, y: -50 }, b: { x: 50, y: 150 } }]), true);
eq("a wall across its corner", G.spaceTaken(sq(0, 0), [], [{ a: { x: -50, y: 80 }, b: { x: 80, y: -50 } }]), true);
eq("a wall that stops short of it", G.spaceTaken(sq(0, 0), [], [{ a: { x: 50, y: -300 }, b: { x: 50, y: -10 } }]), false);
eq("phasing by an effect's rule", [G.phases({ system: { rules: new Set() }, effects: [{ active: true, flags: { [ID]: { rules: ["phasing"] } } }] }), G.phases({ system: { rules: new Set() }, effects: [{ active: false, flags: { [ID]: { rules: ["phasing"] } } }] }), G.phases(null)], [true, false, false]);

// A jammer carried on foot
const jam = (x, n, active = true) => ({ x, y: 0, actor: { effects: [{ active, flags: { [ID]: { jamsComms: n } } }] } }), me = { x: 0, y: 0, parent: { grid: { size: 100 } } };
eq("within its reach", E.jammerNear(me, [jam(300, 3)]), true);
eq("beyond its reach", E.jammerNear(me, [jam(400, 3)]), false);
eq("switched off", E.jammerNear(me, [jam(100, 3, false)]), false);
eq("its own carrier", E.jammerNear(me, [jam(0, 667)]), true);
eq("no token, nobody jams", E.jammerNear(null, [jam(0, 667)]), false);
eq("comlinkHolds", [E.comlinkHolds({ comlink: true, jammed: false }, { comlink: true, jammed: true }), E.comlinkHolds({ comlink: true, jammed: false }, { comlink: true, jammed: false })], [false, true]);

// Flanking: straight across
eq("opposite sides flank", C.flanks(sq(0, 1), sq(2, 1), sq(1, 1)), true);
eq("the same side does not", C.flanks(sq(0, 1), sq(0, 0), sq(1, 1)), false);

// A line tied to one creature brings its dice; "@otherWeapon" stays for the damage roll; a line under an effect
const col = M.collectModifiers([{ name: "Block", system: { modifiers: [{ target: "damage.all", value: 0, dice: 2, versus: "Actor.a" }] } }]);
eq("dice against that creature", M.rollModifiers(col.reminders, ["damage.melee"], "", { against: ["Actor.a"] }).dice, 2);
eq("none against another", M.rollModifiers(col.reminders, ["damage.melee"], "", { against: ["Actor.b"] }).dice, 0);
const tw = M.collectModifiers([{ name: "Twin", system: { modifiers: [{ target: "damage.melee", value: 0, extraDamage: "@otherWeapon", onlyFor: ["Twin Strike"] }] } }]);
eq("the other weapon's damage is kept as it is", tw.reminders.map(r => r.extraDamage), ["@otherWeapon"]);
const un = [{ name: "Tripled", system: { modifiers: [{ target: "defense.reflex", value: 1, under: ["Lightsaber Defense"] }] } }];
eq("under the effect", M.collectModifiers(un, () => 0, { states: new Set(["under:lightsaber defense"]) }).totals["defense.reflex"] ?? 0, 1);
eq("not under it", M.collectModifiers(un, () => 0, { states: new Set() }).totals["defense.reflex"] ?? 0, 0);

console.log(`${n - bad} pass ${bad} fail`);
process.exit(bad ? 1 : 0);
