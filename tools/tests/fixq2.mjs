// The attack card and what a turn takes back: critical damage, a low die that counts as a 1, undo, out cold, out of turn, a suit with no hit points left.
// node tools/tests/fixq2.mjs "<system folder>"
import { pathToFileURL } from "node:url"; import path from "node:path"; import fs from "node:fs";
const sys = process.argv[2] ?? process.cwd(), load = f => import(pathToFileURL(path.join(sys, "module", f)));
const lang = JSON.parse(fs.readFileSync(path.join(sys, "lang/en.json"), "utf8")), say = k => k.split(".").reduce((o, p) => o?.[p], lang) ?? k, said = [];
globalThis.Hooks = { on() {}, once() {}, callAll() {} };
globalThis.ui = { notifications: { warn: m => said.push(m), info() {} } };
globalThis.game = { combat: null, combats: [], actors: [], user: { isGM: false, targets: new Set() }, users: {}, messages: { contents: [] }, i18n: { localize: say, format: (k, d) => say(k).replace(/\{(\w+)\}/g, (m, x) => d[x]) } };
globalThis.foundry = { utils: { escapeHTML: t => t }, data: { fields: {} }, abstract: {}, documents: {}, applications: { api: { ApplicationV2: class {}, DialogV2: class {}, HandlebarsApplicationMixin: c => c }, sheets: { ActorSheetV2: class {}, ItemSheetV2: class {} } } };
globalThis.CONFIG = { statusEffects: [{ id: "unconscious", name: "Unconscious" }], queries: {} };
let pass = 0, fail = 0; const eq = (m, got, want) => { if ( JSON.stringify(got) === JSON.stringify(want) ) pass++; else { fail++; console.log("FAIL", m, "| got", JSON.stringify(got), "| want", JSON.stringify(want)); } };

const { critStands, damageOffers, sumText } = await load("verdict.mjs");
const shot = (more = {}) => ({ total: 27, natural: 20, damageKinds: ["normal", "crit"], card: { crit: true, dice: "1d20", mod: 7 }, verdict: { kind: "attack", defense: 21 }, ...more });
eq("a critical hit offers the doubled damage alone", damageOffers(shot()), ["crit"]);
eq("the other end of a double weapon after it", damageOffers(shot({ damageKinds: ["normal", "second", "crit"] })), ["crit", "second"]);
eq("a threat against nobody named: both, the critical first", [damageOffers(shot({ natural: 19, verdict: null })), critStands(shot({ natural: 19, verdict: null }))], [["crit", "normal"], null]);
eq("a 20 against nobody named is one", damageOffers(shot({ verdict: null })), ["crit"]);
eq("one that no longer hits", damageOffers(shot({ natural: 19, total: 12 })), ["normal"]);
eq("an ordinary hit", damageOffers(shot({ natural: 12, damageKinds: ["normal"], card: { crit: false } })), ["normal"]);
eq("a coup de grace that is short of the defense", damageOffers(shot({ natural: 5, total: 12, verdict: { kind: "attack", defense: 21, sure: true } })), ["crit"]);
eq("a 3 that counts as a 1 shows as a 3", [sumText({ total: 13, natural: 1, card: { dice: "1d20", mod: 10, die: 3 } }), sumText({ total: 20, natural: 1, card: { dice: "1d20", mod: 10, die: 3 } })], ["3 + 10", "3 + 10 + 7"]);

const { noted, withoutLast, spendAction, freshActions, mayAct, outOfTurn } = await load("turn.mjs");
const back = { id: "x", item: "Item.a", to: "stowed", set: { "system.carry": "held" } }, full = freshActions();
const shoved = noted(full, spendAction(full, "move", 2).pool, "Pistol", back), plain = noted(shoved, spendAction(shoved, "swift").pool, "Aim");
const one = withoutLast(plain), two = withoutLast(one.pool);
eq("the last thing alone, nothing to put back", [one.back, one.pool.swift, one.pool.move, one.pool.standard], [null, 1, 0, 0]);
eq("two actions of one deed come back together, with what was moved", [two.back.item, two.pool.standard, two.pool.move, two.pool.log.length, withoutLast(two.pool)], ["Item.a", 1, 1, 0, null]);

const who = (name, ...statuses) => ({ name, statuses: new Set(statuses), effects: [], items: [], itemTypes: {}, flags: {}, system: { rules: new Set() } });
const rax = who("Rax"), vek = who("Vek");
eq("on its feet", [mayAct(rax), said.length], [true, 0]);
eq("a player refused", [mayAct(who("Rax", "unconscious")), said.splice(0)], [false, ["Rax cannot act: Unconscious."]]);
game.user.isGM = true; eq("the GM told", [mayAct(who("Rax", "unconscious")), said.splice(0).length], [true, 1]); game.user.isGM = false;
const entry = (id, actor) => ({ id, actor, flags: {}, getFlag(s, k) { return this.flags[k]; } }), fight = { started: true, round: 2, turn: 0 };
fight.combatants = [entry("v", vek), entry("r", rax)]; fight.combatant = fight.combatants[0]; game.combat = fight; game.combats = [fight];
const mine = fight.combatants[1], with_ = flags => { mine.flags = flags; return outOfTurn(rax); };
eq("somebody else's turn", [outOfTurn(rax), outOfTurn(vek), outOfTurn(who("Bystander"))], [true, false, false]);
eq("an action lent, readied, or just taken so", [with_({ lent: { round: 2, turn: 0 } }), with_({ readied: true }), with_({ tookReady: "2.v" }), with_({ tookReady: "1.v" })], [false, false, false, true]);

const kits = fs.readdirSync(path.join(sys, "packs/_source"), { recursive: true }).filter(f => f.endsWith(".json")).flatMap(f => { const d = JSON.parse(fs.readFileSync(path.join(sys, "packs/_source", f), "utf8")); return [d, ...(d.items ?? [])]; }).filter(i => (i.name === "Tool Kit") && i.system?.modifiers);
eq("no Tool Kit speaks of every melee attack", [kits.length > 20, kits.some(i => i.system.modifiers.some(m => m.target === "attack.melee"))], [true, false]);

console.log(`${pass} pass ${fail} fail`); process.exit(fail ? 1 : 0);
