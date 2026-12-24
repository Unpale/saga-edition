// Dice given up, the way of a charge, set amounts of a trade, a push that is stood against, bonuses of a type tied to a weapon group.
import fs from "node:fs"; import path from "node:path"; import { pathToFileURL } from "node:url";
const sys = process.argv[2]; let bad = 0; const t = (c, m) => { if (!c) { bad++; console.log("FAIL", m); } };
const read = f => fs.readFileSync(path.join(sys, f), "utf8");
globalThis.squaresApart = (a, b, g) => { const gap = Math.max(a.x - (b.x + b.w), b.x - (a.x + a.w), a.y - (b.y + b.h), b.y - (a.y + a.h)); return gap < 0 ? 0 : Math.round(gap / g) + 1; };
const D = await import("data:text/javascript," + encodeURIComponent(read("module/duel.mjs").replace(/^import .*$/gm, "")));
t(D.countDice(2, ["1d6", "(3)d6", "2"]) === 6 && D.countDice(-1, []) === 0, "dice counted");
t(JSON.stringify(D.withoutDice(2, 2, ["1d6"])) === '{"dice":1,"extra":[]}', "the parts besides go first");
t(JSON.stringify(D.withoutDice(1, 0, ["3d6"])) === '{"dice":0,"extra":["2d6"]}', "one of three");
t(JSON.stringify(D.withoutDice(0, 1, ["1d6", "4"])) === '{"dice":1,"extra":["1d6","4"]}', "none given up");
const at = (x, y) => ({ x: x * 100, y: y * 100, w: 100, h: 100 });
t(D.besideWay(at(0, 0), at(6, 0), at(3, 1), 1, 100), "beside the way");
t(!D.besideWay(at(0, 0), at(6, 0), at(3, 2), 1, 100), "two squares off it");
t(!D.besideWay(at(0, 0), at(6, 0), at(7, 0), 1, 100), "behind the target");
t(D.besideWay(at(0, 0), at(4, 4), at(3, 2), 1, 100), "beside a slant");
// Amounts and pushes, taken out of their modules.
const grab = (f, name) => new Function(`return ${new RegExp(`export const ${name} = (.*);`).exec(read(f))[1]}`)();
const steps = grab("module/effects.mjs", "stepsOf"), firm = grab("module/triggers.mjs", "standsFirm");
t(steps("5, 2,2, x").join() === "2,5" && !steps("").length, "set amounts");
t(firm({ total: 18, defense: 15, natural: 10 }, 5) && !firm({ total: 20, defense: 15, natural: 10 }, 5) && !firm({ total: 16, defense: 15, natural: 20 }, 5) && !firm({ total: 16, defense: 15, natural: 9 }, 0), "stands firm");
// Two bonuses of one type for one weapon group count once; without a type they add up.
const M = await import(pathToFileURL(path.join(sys, "module/modifiers.mjs")));
const col = type => M.collectModifiers(["a", "b"].map(name => ({ name, system: { modifiers: [{ target: "attack.all", value: 1, type, group: "Rifles" }] } })));
t(M.rollModifiers(col("weapon focus").reminders, ["attack.ranged"], "Rifles", {}).bonus === 1, "one type counts once");
t(M.rollModifiers(col("").reminders, ["attack.ranged"], "Rifles", {}).bonus === 2, "no type adds up");
// A bonus tied to one power's attack is left alone by any other attack.
const bearsOn = new Function("ID", read("module/effects.mjs").match(/export function bearsOn[\s\S]*?\n}/)[0].replace("export ", "return "))("saga-edition");
const tied = (...lists) => ({ flags: { "saga-edition": { modifiers: lists.map(onlyFor => ({ onlyFor })) } } });
t(!bearsOn(tied(["Some Power"]), []) && bearsOn(tied(["Some Power"]), ["some power"]) && bearsOn(tied([]), []) && bearsOn(tied(["Some Power"], []), []) && bearsOn({ flags: {} }, []), "tied to a power");
// What stops an attack's damage leaves the same attacker's next attack alone.
const wards = new Function(read("module/damage.mjs").match(/export function wardCounts[\s\S]*?\n}/)[0].replace("export ", "return "))();
const w = { nextDamage: "none", nextDamageFrom: "A", nextDamageOf: "m1" };
t(wards(w, { from: "A", message: "m1", isAttack: true }) && !wards(w, { from: "A", message: "m2", isAttack: true }) && wards(w, { from: "A", message: "dmg" }) && !wards(w, { from: "B" }) && wards({ nextDamage: "half" }, { from: "B", message: "m2", isAttack: true }) && !wards({}, {}), "blocks its own attack only");
// Every field has its box on the item sheet and its words, and each key is known.
const l = JSON.parse(read("lang/en.json")).SAGA, sheet = read("module/sheets/item-sheet.mjs"), item = read("module/data/item.mjs");
for ( const k of ["amountSteps", "parriesFreely", "takesReadied", "whileWorn", "bladeOut", "bladeOutFor", "rollsGrapple", "stopsMove", "onWay", "checkUse", "givesDice", "feintFor"] )
  t(l.Edit[k] && new RegExp(`\\b${k}: ("|\\[)`).test(sheet) && new RegExp(`\\b${k}: new f\\.`).test(item), `field ${k}`);
const { SAGA } = await import(pathToFileURL(path.join(sys, "module/config.mjs")));
for ( const k of ["oneMove", "reductionLikeArmor"] ) t(SAGA.rules.includes(k) && l.Rule[k], `rule ${k}`);
for ( const k of ["parried", "redirected"] ) t(SAGA.effectTriggers.includes(k) && l.Trigger.on[k], `trigger ${k}`);
for ( const [, k] of read("module/duel.mjs").matchAll(/\bD\((?:[^"()]*\? )?"(\w+)"/g) ) t(l.Duel[k], `words ${k}`);
console.log(bad ? "duel FAILED" : "duel passed");
