// What lightsaber powers, autofire, explosives and a few talents come to: the parts that need no map and no world.
import fs from "node:fs"; import path from "node:path"; import { pathToFileURL } from "node:url";
const sys = process.argv[2]; let bad = 0; const t = (c, m) => { if (!c) { bad++; console.log("FAIL", m); } };
const src = f => fs.readFileSync(path.join(sys, "module", f), "utf8");
const M = await import(pathToFileURL(path.join(sys, "module/modifiers.mjs"))), P = await import(pathToFileURL(path.join(sys, "module/powerfields.mjs")));
const cut = (f, from, to) => { const s = src(f).replace(/\r\n/g, "\n"), i = s.indexOf(from); return s.slice(i, s.indexOf(to, i)); };
const load = text => import("data:text/javascript," + encodeURIComponent(text));

// Dice kept out of a critical hit's doubling.
const got = M.rollModifiers(M.collectModifiers([{ name: "Power", system: { modifiers: [{ target: "damage.melee", dice: 2, when: ["lightsaber"], afterCrit: true }, { target: "damage.melee", dice: 1, when: ["lightsaber"] }] } }]).reminders, ["damage.melee"], "", { when: ["lightsaber"] });
t(got.dice === 3 && got.late === 2, "two of the three dice come after the doubling");
t(M.rollModifiers([], ["damage.melee"]).late === undefined, "none otherwise");

// Deflection bonuses ignored: those of one thing alone, or all.
const theirs = M.collectModifiers([{ name: "Lightsaber Defense", system: { modifiers: [{ target: "defense.reflex", value: 3, type: "deflection" }] } }, { name: "Shelter", system: { modifiers: [{ target: "defense.reflex", value: 2, type: "deflection" }] } }]).deflections;
const mine = forItem => M.collectModifiers([{ name: "Pass", system: { modifiers: [{ target: "ignore.deflection", value: 1, forItem, onlyFor: ["Pass the Blade"] }] } }]).reminders;
t(M.deflectionLost(mine("Lightsaber Defense"), theirs, ["pass the blade"]) === 1, "the next best bonus still stands");
t(M.deflectionLost(mine(""), theirs, ["pass the blade"]) === 3, "all of it");
t(M.deflectionLost(mine("Lightsaber Defense"), theirs, []) === 0, "only for that attack");
t(M.deflectionLost(mine("Lightsaber Defense"), theirs.slice(1), ["pass the blade"]) === 0, "another's bonus stays");

// The penalty of autofire at the same squares.
const feat = { name: "Assault", system: { weaponGroup: "Rifles", modifiers: [{ target: "autofire.most", value: -2, group: "@chosen", when: ["autofire", "sameArea"], unless: ["autofireEased"] }, { target: "autofire.most", value: -1, group: "@chosen", when: ["autofire", "sameArea", "autofireEased"] }] } };
const most = when => M.rollModifiers(M.collectModifiers([feat]).reminders, ["autofire.most"], "Rifles", { when }).bonus;
t(most(["autofire", "sameArea"]) === -2 && most(["autofire", "sameArea", "autofireEased"]) === -1 && most(["autofire"]) === 0, "-2, -1 when eased, nothing elsewhere");
const A = await load(cut("attacks.mjs", "export const sameSpot", "\n/**"));
const now = { actor: "A", fight: "F", round: 3, scene: "S" }, card = o => ({ actor: "A", round: "F.2", scene: "S", when: ["autofire"], areaIn: { kind: "autofire", centre: { x: 200, y: 300 } }, ...o });
t(A.sameSpot({ x: 200, y: 300 }, [card()], now), "the same corner last turn");
for (const [o, why] of [[{ round: "F.1" }, "two turns ago"], [{ actor: "B" }, "another's"], [{ scene: "X" }, "another scene"], [{ when: [] }, "no autofire"], [{ areaIn: { kind: "autofire", centre: { x: 300, y: 300 } } }, "a square over"]]) t(!A.sameSpot({ x: 200, y: 300 }, [card(o)], now), why);
t(!A.sameSpot({ x: 200, y: 300 }, [card()], { ...now, fight: "" }), "no turns out of a fight");

// One that frightens those who attack it.
const N = await load(cut("near.mjs", "export function foeLines", "\nexport function foeNotes")), fear = [{ name: "Fearsome", system: { modifiers: [{ target: "foe.attack", value: -1, within: 6, foeLower: true }] } }];
const foe = (level, apart) => N.foeLines(fear, { level, apart }, { heroic: 8 }).reduce((n, x) => n + x.value, 0);
t(foe(8, 6) === -1 && foe(9, 6) === 0 && foe(8, 7) === 0, "level and distance");
t(N.foeLines([...fear, ...fear], { level: 1, apart: 1 }, { heroic: 8 }).length === 1, "once by name");

// A weapon's damage reduction, warded or not.
const weapon = effects => ({ id: "w", system: { objectDr: 10 }, parent: { effects } }), ward = [{ active: true, flags: { "saga-edition": { wardsWeapon: 2, onWeapon: "w" } } }];
t(P.weaponDR(weapon([])) === 10 && P.weaponDR(weapon([]), { lightsaber: true }) === 0, "a lightsaber ignores it");
t(P.weaponDR(weapon(ward)) === 20 && P.weaponDR(weapon(ward), { lightsaber: true }) === 20, "doubled, and a lightsaber does not");
t(!P.isShape({ atCharge: true }), "a charge is bought, not a shape");

// Room under a large creature.
const R = await load('const SAGA = { sizes: { fine: 1, tiny: 1, small: 1, medium: 1, large: 1, huge: 1 } };\n' + cut("triggers.mjs", "const bulkOf", "\n/** The sizes"));
t(R.roomLeft(4, "large", []) && !R.roomLeft(4, "large", ["tiny"]), "one Large alone");
t(R.roomLeft(4, "medium", ["medium"]) && !R.roomLeft(4, "medium", ["medium", "small"]), "two Medium");
t(R.roomLeft(4, "tiny", ["small", "small", "fine"]) && !R.roomLeft(4, "small", ["small", "small", "small", "small"]), "four Small");

// A grapple of one not pinned is no swift action; an option asked about is not counted by itself.
t(M.actionFor([{ target: "action.grapple", action: "swift", source: "Pincer" }], "grapple", "standard").kind === "swift" && /const cost = pinned \? actionFor/.test(src("grapple.mjs")), "the swift action is for one pinned already");
const extra = M.collectModifiers([{ name: "Yield", id: "y", system: { limit: "encounter", modifiers: [{ target: "charge.dice", value: 1, condition: "x", confirm: true, per: "item" }] } }]);
t(!extra.totals["charge.dice"] && M.rollModifiers(extra.reminders, ["charge.dice"]).bonus === 0 && M.rollOptions(extra.reminders, ["charge.dice"]).bonuses[0]?.value === 1, "offered, not counted");
console.log(bad ? "saber2 FAILED" : "saber2 passed");
