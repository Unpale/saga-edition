// Traits on a device, gear that must be worn, parts in a shell, talents chosen for a talent, what is lent to a squadron.
import fs from "node:fs"; import path from "node:path";
const sys = process.argv[2]; let bad = 0; const t = (c, m) => { if (!c) { bad++; console.log("FAIL", m); } };
globalThis.Hooks ??= { on() {} };
const load = f => import("data:text/javascript," + encodeURIComponent(fs.readFileSync(path.join(sys, `module/${f}.mjs`), "utf8").replace(/^import .*$/gm, "")));
const T = await load("techtraits"), W = await load("worngear"), D = await load("droid"), P = await load("talentpicks"), X = await load("example"), S = await load("squadtactics");
// Traits
const mod = { alone: "modification" };
t(T.isTrait({ needsRule: "superiorTech" }) && !T.isTrait({ needsRule: "" }) && !T.isTrait(null), "which upgrades are traits");
let n = T.signatureNeed(mod, 20, { signature: true, others: [mod] });
t(n.dc === 30 && n.take10 && n.second, "a second trait on a signature device");
n = T.signatureNeed(mod, 20, { signature: true, others: [{ alone: "" }] });
t(n.dc === 20 && n.take10 && !n.second, "the first one");
n = T.signatureNeed(mod, 20, { others: [mod] });
t(n.dc === 20 && !n.take10 && !n.second, "any other device");
const a = { name: "a" }, b = { name: "b", off: true };
t(T.turnTo([a, b]).now === a && T.turnTo([a, b]).next === b && T.turnTo([b, a]).next === b, "switching to the other");
t(T.turnTo([b]).now === null && T.turnTo([b]).next === b && T.turnTo([a]).next === null && T.turnTo([]).next === null, "one or none");
// Worn gear
t(JSON.stringify(W.parseNeeds(["Breath Mask: Suffocating", "Goggles:blind", "nothing"])) === '[{"gear":"Breath Mask","without":"suffocating"},{"gear":"Goggles","without":"blind"}]', "what is needed");
t(W.isWorn([{ name: "goggles", system: { carry: "worn" } }], "Goggles") && !W.isWorn([{ name: "Goggles", system: { carry: "carried" } }], "Goggles"), "worn or only carried");
t([12, 13, 14, 16].map(x => W.breathDc(x, 12)).join() === ",10,12,16", "breath held, then checked");
// Parts in a shell
const shard = D.partsOf({ itemTypes: { species: [{ system: { takesParts: new Set(["appendage", "armor"]) } }] } });
t(D.isPartOf({ category: "appendage" }, shard) && D.isPartOf({ category: "accessory", part: "armor" }, shard) && !D.isPartOf({ category: "accessory", part: "sensors" }, shard) && !D.isPartOf({ category: "processor", part: "" }, shard), "which parts");
t(D.partsOf({ itemTypes: {} }).size === 0 && D.partsOf(null).size === 0 && D.partCategories(shard).length === 2 && D.partCategories(new Set(["armor"])).join() === "accessory", "none, and the lists shown");
// Talents chosen
const list = [{ id: "1", name: "Ataru", tree: "Lightsaber Forms", prerequisites: [] }, { id: "2", name: "Juyo", tree: "Lightsaber Forms", prerequisites: ["Weapon Focus"] }, { id: "3", name: "Dodge", tree: "Fringer", prerequisites: [] }];
const got = P.pickable(list, { from: "Lightsaber Forms", owned: [], known: [], picked: [] });
t(got.map(x => x.name).join() === "Ataru,Juyo" && got[1].missing.join() === "Weapon Focus", "a tree, with what is missing");
t(P.pickable(list, { from: "@open", trees: ["Fringer"] }).map(x => x.name).join() === "Dodge" && !P.pickable(list, { from: "Lightsaber Forms", owned: ["ataru"], picked: ["Juyo"] }).length, "open trees; what is had already");
t(P.pickedName("@picked2", ["A", "B"]) === "B" && P.pickedName("@picked3", ["A"]) === null && P.pickedName("Dodge", []) === "Dodge", "the one it lends");
const ch = P.pickedChange(["A", "B"], [{ id: "x", name: "a" }, { id: "y", name: "C" }]);
t(ch.add.join() === "B" && ch.drop.join() === "y", "the given ones follow the names");
// Lead by Example
const led = { modifiers: [{ target: "attack.all", value: 1 }], effects: [{ applies: "self", damage: "2d6", checkDc: "15" }] };
t(X.exampleChoices(led).join() === "dc,bonus,less" && !X.exampleChoices({}).length, "what may be better");
t(X.withExample(led, "bonus").modifiers[0].value === 3 && X.withExample(led, "dc").effects[0].checkDc === "(15) - 5" && X.withExample(led, "less").effects[0].damage === "max(0, (2d6) - 10)" && led.modifiers[0].value === 1, "and by how much");
// Lent maneuvers
t(S.lentUntil(2, 1, 3) === 2 && S.lentUntil(2, 1, 0) === 3 && S.lentUntil(2, 1, -1) === 3, "whose next turn is when");
t(S.lentOver({ round: 2 }, 2) && !S.lentOver({ round: 3 }, 2) && !S.lentOver(null, 9), "and when it is over");
// A speed trait goes back to what it was
const yard = fs.readFileSync(path.join(sys, "module/yard.mjs"), "utf8"), speed = new Function(`${/function traitSpeed[\s\S]*?\n}/.exec(yard)[0]}; return traitSpeed;`)();
t(Array.from({ length: 30 }, (x, i) => i + 1).every(v => speed(speed(v, 0.25), 0.25, true) === v) && speed(0, 0.25) === 0 && speed(0, 0.25, true) === 0, "a speed put back");
console.log(bad ? "gear FAILED" : "gear passed");
