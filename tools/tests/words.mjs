/**
 * What was a line of words and applies itself now: aimed range categories, riders of several options, a part's lines that hold
 * for its own weapon, less for every die, the wear on a shield, drawing a weapon with a part, autofire that no mount gives.
 *   node tools/tests/words.mjs <system folder>
 */
import path from "node:path";
import fs from "node:fs";
import { pathToFileURL } from "node:url";
const root = path.resolve(process.argv[2] ?? "."), at = f => import(pathToFileURL(path.join(root, "module", f)));
globalThis.foundry ??= { utils: {} }; globalThis.game ??= { i18n: { localize: k => k, format: k => k } }; globalThis.Hooks ??= { on() {}, once() {} };
let bad = 0; const same = (what, a, b) => { if ( JSON.stringify(a) !== JSON.stringify(b) ) { bad++; console.log("FAIL", what, JSON.stringify(a), "not", JSON.stringify(b)); } };
const { SAGA } = await at("config.mjs"), { penaltiesFor, traitsOn } = await at("traits.mjs"), { collectModifiers, rollModifiers } = await at("modifiers.mjs"), { carryAction, drawOf } = await at("turn.mjs"), { applyShield } = await at("damage.mjs");

const p = SAGA.rangePenalties;
same("a scope does nothing without aiming", penaltiesFor({ aimCloser: 1 }).medium, p.medium);
same("a scope after aiming", [penaltiesFor({ aimCloser: 1 }, true).medium, penaltiesFor({ aimCloser: 1 }, true).pointBlank], [p.short, p.pointBlank]);
same("with a rifleman's own", penaltiesFor({ aimCloser: 1, bandsCloser: 1 }, true).long, p.short);
same("the trait", traitsOn({ ranged: true }, t => (t === "aimCloser") ? 1 : 0), { aimCloser: 1 });

const item = (name, modifiers) => ({ id: name, name, system: { modifiers } });
const bonus = (list, targets, ctx) => rollModifiers(collectModifiers(list, () => 0).reminders, targets, "", ctx).bonus;
const recoil = [item("Hammer", [{ target: "attack.melee", value: -2, rider: true, goesWith: "Double Attack,Rapid Strike" }])];
same("a rider of several options", ["Double Attack", "Rapid Strike", "Powerful Charge"].map(s => bonus(recoil, ["attack.melee"], { when: ["melee"], riders: new Set([s]), sources: new Set([s]) })), [-2, -2, 0]);
const rotary = [item("Rotary", [{ target: "attack.ranged", value: -5, when: ["autofire"], unless: ["braced"] }])];
same("braced", [["autofire"], ["autofire", "braced"]].map(when => bonus(rotary, ["attack.ranged"], { when })), [-5, 0]);

same("less for every die", collectModifiers([item("Plate", [{ target: "taken.perDie", value: 1, againstTags: ["blaster"] }])], () => 0).perDie, [{ only: ["tag:blaster"], value: 1, source: "Plate" }]);
same("a shield worn down", [applyShield(30, 20), applyShield(30, 20, 10), applyShield(15, 20, 10)], [{ amount: 10, rating: 15, absorbed: 20 }, { amount: 10, rating: 10, absorbed: 20 }, { amount: 0, rating: 20, absorbed: 15 }]);

const drawn = [{ target: "action.draw", action: "swift", weapons: ["id:gun"] }, { target: "action.draw", action: "free", weapons: ["id:other"] }];
same("the action a part gives", ["gun", "other", "third"].map(id => drawOf({ system: { modifiers: { reminders: drawn } } }, { id })), ["swift", "free", ""]);
same("drawn with it", [carryAction("carried", "held", { weapon: true, draw: "free" }).action, carryAction("carried", "held", { weapon: true }).action], ["free", "move"]);

// Telepathy a species is born with asks for no Force Sensitivity; any other use of the Force does.
globalThis.ui ??= { notifications: { warn() {} } }; globalThis.game.user ??= { isGM: false };
const { mayUseForce } = await at("creatures.mjs"), born = { uuid: "a", name: "A", system: { rules: new Set() }, items: [{ type: "species", system: { grantsUses: ["telepathy"] } }], effects: [], getActiveTokens: () => [] };
same("a use the species gives", [mayUseForce(born, "telepathy"), mayUseForce(born, "trance"), mayUseForce(born)], [true, false, false]);

const en = JSON.parse(fs.readFileSync(path.join(root, "lang/en.json"), "utf8")).SAGA;
for ( const r of ["roughDoubled", "onlyProficient", "ionShielded"] ) same(`rule ${r}`, [SAGA.rules.includes(r), typeof en.Rule[r]], [true, "string"]);
console.log(bad ? `${bad} FAILED` : "words ok");
process.exit(bad ? 1 : 0);
