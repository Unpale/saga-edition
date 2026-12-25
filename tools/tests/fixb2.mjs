// What a roll's card says of it, an area's Apply to all, combat gloves, a shield's button, a halved power pack.   node tools/tests/fixb2.mjs "<system folder>"
import { pathToFileURL } from "node:url"; import path from "node:path"; import fs from "node:fs";
const sys = process.argv[2] ?? process.cwd(), load = f => import(pathToFileURL(path.join(sys, "module", f)));
class Item { constructor(data, { parent } = {}) { Object.assign(this, { id: data._id, flags: {}, ...data, parent }); } }
const lang = JSON.parse(fs.readFileSync(path.join(sys, "lang/en.json"), "utf8")), say = k => k.split(".").reduce((o, p) => o?.[p], lang) ?? k;
globalThis.Hooks = { on() {}, once() {}, callAll() {} };
const warned = [];
globalThis.ui = { notifications: { warn: m => { warned.push(m); }, info() {} } };
const token = name => ({ id: name, name, actor: { isOwner: true, statuses: new Set(), system: {} } });
const scene = { tokens: new Map([["a", token("a")], ["b", token("b")]]) };
globalThis.game = { messages: { contents: [] }, user: { targets: new Set(), isGM: true }, scenes: new Map([["s", scene]]), i18n: { localize: say, format: (k, d) => say(k).replace(/\{(\w+)\}/g, (m, x) => d[x]) } };
globalThis.foundry = { utils: { escapeHTML: t => t }, data: { fields: {} }, abstract: {}, documents: { Item: { implementation: Item }, Actor: class {} }, applications: { api: { ApplicationV2: class {} }, sheets: {} } };
globalThis.fromUuidSync = () => null;
const { SAGA } = await load("config.mjs"); globalThis.CONFIG = { SAGA, statusEffects: [] };
const { standing, verdictLine, sumText } = await load("verdict.mjs"), { drawCard } = await load("card.mjs"), { weaponNumbers } = await load("rolls.mjs"), { collectModifiers } = await load("modifiers.mjs");
const { raisesShield, raiseShield } = await load("charges.mjs"), { alteredHost } = await load("upgrades.mjs"), { takeMovement } = await load("turn.mjs");
let pass = 0, fail = 0; const eq = (m, got, want) => { if ( JSON.stringify(got) === JSON.stringify(want) ) pass++; else { fail++; console.log("FAIL", m, "| got", JSON.stringify(got), "| want", JSON.stringify(want)); } };

// An attack against Reflex 16: missed at 15, then 6 more from a Force Point.
const shot = (total, natural, more = {}) => ({ total, natural, verdict: { kind: "attack", name: "Vek", defense: 16, label: "Reflex", line: 0, ...more }, card: { title: "Shot", dice: "1d20", mod: 10, attack: true, lines: ["as first rolled"] } });
eq("a miss says so", verdictLine(shot(15, 5)), "Misses Vek (against Reflex Defense)");
eq("raised, it hits", verdictLine(shot(21, 5)), "Hits Vek (against Reflex Defense)");
eq("the sum as rolled", sumText(shot(15, 5)), "5 + 10");
eq("the sum with what was added", sumText(shot(21, 5)), "5 + 10 + 6");
eq("what was taken off", sumText({ total: 12, natural: 5, card: { dice: "1d20", mod: 10 } }), "5 + 10 − 3");
eq("taking 10", sumText({ total: 21, natural: 0, card: { dice: "10", mod: 5 } }), "10 + 5 + 6");
eq("a natural 20 hits a defense it does not reach", standing(shot(14, 20)).good, true);
eq("a natural 1 misses whatever it comes to", standing(shot(30, 1)).good, false);
eq("a coup de grace hits", standing(shot(5, 3, { sure: true })).good, true);
eq("nothing touches a spirit", standing(shot(30, 20, { never: true })).good, false);
eq("a DC", [15, 20].map(total => verdictLine({ total, verdict: { kind: "dc", dc: 18, why: "Lock" } })), ["Fails against DC 18 (Lock)", "Succeeds against DC 18 (Lock)"]);

// The card drawn: the line about the target by the result as it stands, and an area's rows.
const draw = (roll, damage = null) => { const body = {}, html = { classList: { add() {} }, dataset: {}, querySelector: () => body }; drawCard({ id: "m", flags: { "saga-edition": { roll, damage } }, isContentVisible: true, speaker: {} }, html); return body.innerHTML; };
eq("the Breakdown goes by the total now", [draw(shot(21, 5)).includes("Hits Vek"), draw(shot(21, 5)).includes("as first rolled")], [true, false]);
const area = ["a", "b"].map(t => ({ scene: "s", token: t, name: t, share: "full", amount: 7 })), blast = { card: { title: "Blast", lines: [] }, total: 20, natural: 10, area };
const all = html => /data-saga-apply-area="1"( disabled)?>/.exec(html)?.[1] === " disabled", again = html => html.split(say("SAGA.Card.applyAgain")).length - 1;
eq("nobody given yet", [all(draw(blast, { total: 7, area })), again(draw(blast, { total: 7, area }))], [false, 0]);
eq("one given: marked, the rest wait", [all(draw(blast, { total: 7, area, taken: ["s.a"] })), again(draw(blast, { total: 7, area, taken: ["s.a"] }))], [false, 1]);
eq("all given", [all(draw(blast, { total: 7, area, taken: ["s.a", "s.b"] })), again(draw(blast, { total: 7, area, taken: ["s.a", "s.b"] }))], [true, 2]);

// Combat gloves used themselves are the unarmed strike, with what they bring.
const line = { target: "damage.melee", value: 1, formula: "", type: "", condition: "Combat Gloves", group: "", useSkill: "", when: ["unarmed"] };
const gloves = { id: "gloves", name: "Combat Gloves", type: "weapon", flags: {}, system: { group: "Simple Weapons", damage: "", carry: "carried", hands: 1, tags: [], damageMisc: 1, modifiers: [line] } };
const actor = { uuid: "Actor.x", items: { get: () => null }, itemTypes: { weapon: [gloves], upgrade: [] }, token: null, getActiveTokens: () => [],
  system: { size: "medium", abilities: { str: { mod: 2 }, dex: { mod: 1 } }, attack: { melee: 5, ranged: 3 }, damage: { melee: 2, ranged: 0, lightsaber: 2 }, modifiers: collectModifiers([gloves]), rules: new Set(), weaponProficiencies: new Set(["simple weapons"]), familiarWeapons: [] } };
const worn = weaponNumbers(actor, gloves, {});
eq("gloves: the strike's dice and all their bonuses, nothing to draw", [worn.formula, worn.damage, worn.attack, worn.attackWarnings], ["1d4", 4, 5, []]);
const tongue = { ...gloves, id: "tongue", name: "Tongue", system: { ...gloves.system, modifiers: [], natural: true } }; actor.itemTypes.weapon.push(tongue);
eq("a weapon that only takes hold stays one without damage", weaponNumbers(actor, tongue, {}).formula, "");

// The button on an energy shield is the shield coming up.
const bubble = { label: "Energy Shield", applies: "self", duration: "encounter", modifiers: [] }, sh = { name: "Shield", system: { shieldRating: 10, activatable: true, limit: "encounter", used: false, charges: 5, chargesLeft: 5 }, async update(d) { this.got = { ...this.got, ...d }; for ( const k in d ) this.system[k.slice(7)] = d[k]; } };
eq("raises a shield", [raisesShield(sh, bubble), raisesShield({ system: { ...sh.system, shieldRating: 0 } }, bubble), raisesShield(sh, { ...bubble, trigger: "hurt" }), raisesShield(sh, { ...bubble, modifiers: [{}] })], [true, false, false, false]);
await raiseShield(sh);
eq("up at its rating for one charge", [sh.got["system.active"], sh.got["system.shieldCurrent"], sh.got["system.chargesLeft"]], [true, 10, 4]);
sh.system.used = true; sh.got = null; await raiseShield(sh);
eq("once an encounter", [sh.got, warned.length], [null, 1]);

// A part that halves the pack: no more shots than there is room for.
const half = [{ field: "ammoCapacity", how: "times", value: "0.5", on: "" }], cut = (left, alters = half) => { const s = { ranged: true, ammoCapacity: 50, ammoLeft: left }, o = alteredHost("weapon", s, s, alters); return [o.ammoCapacity, o.ammoLeft ?? left]; };
eq("full, and with a few left", [cut(50), cut(10), cut(50, [{ ...half[0], value: "2" }])], [[25, 25], [25, 10], [100, 50]]);

// Withdrawing takes a move action, or a swift one for whoever may.
const withdraw = async reminders => { let kept = { standard: 1, move: 1, swift: 1, free: 0, moving: false, single: false, moved: 0 };
  const parent = { round: 1, turn: 0 }, entry = { name: "x", parent, actor: { system: { speed: 6, movement: { total: 6 }, modifiers: { reminders } } }, getFlag: (id, k) => (k === "actions") ? kept : null, setFlag: async (id, k, v) => { kept = v; }, token: { movementAction: "sagaWithdraw", movementHistory: [{ cost: 6 }], parent: { grid: { distance: 1, size: 100 }, tokens: [] } } };
  globalThis.game.settings = { get: () => true }; globalThis.game.combats = []; await takeMovement(entry, null); return [kept.standard, kept.move, kept.swift]; };
eq("withdrawing", [await withdraw([]), await withdraw([{ target: "action.withdraw", action: "swift", value: 0 }])], [[1, 0, 1], [1, 1, 0]]);

console.log(`${pass} pass ${fail} fail`); process.exit(fail ? 1 : 0);
