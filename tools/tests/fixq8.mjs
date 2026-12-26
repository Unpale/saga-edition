// Seen from a player's own page: what the replay found.   node tools/tests/fixq8.mjs "<system folder>"
import { pathToFileURL } from "node:url"; import path from "node:path"; import fs from "node:fs";
const sys = process.argv[2] ?? process.cwd(), load = f => import(pathToFileURL(path.join(sys, "module", f)));
const lang = JSON.parse(fs.readFileSync(path.join(sys, "lang/en.json"), "utf8")), say = k => k.split(".").reduce((o, p) => o?.[p], lang) ?? k;
const hooks = {}, asked = [], byUuid = {};
globalThis.Hooks = { on(k, f) { (hooks[k] ??= []).push(f); }, once() {}, callAll() {} };
globalThis.ui = { notifications: { warn: m => asked.push(m), info() {} } };
globalThis.game = { messages: { contents: [] }, combats: [], user: { targets: new Set(), isGM: true }, users: {}, scenes: new Map(), i18n: { localize: say, format: (k, d) => say(k).replace(/\{(\w+)\}/g, (m, x) => d[x]) } };
globalThis.foundry = { utils: { escapeHTML: t => t }, data: { fields: {} }, abstract: {}, documents: { Item: { implementation: class {} }, Actor: class {} }, applications: { api: { ApplicationV2: class {} }, sheets: {} } };
globalThis.fromUuidSync = id => byUuid[id] ?? null;
const { SAGA } = await load("config.mjs"); globalThis.CONFIG = { SAGA, statusEffects: [], queries: {} };
const G = await load("grapple.mjs"), { onRelay } = await load("relay.mjs");
let pass = 0, fail = 0; const eq = (m, got, want) => { if ( JSON.stringify(got) === JSON.stringify(want) ) pass++; else { fail++; console.log("FAIL", m, "| got", JSON.stringify(got), "| want", JSON.stringify(want)); } };

const scene = { id: "s", grid: { size: 100, distance: 1 }, tokens: [] };
globalThis.canvas = { ready: true, scene };
const put = (name, col) => { const t = { id: name, name, x: col * 100, y: 0, width: 1, height: 1, parent: scene }; t.actor = { uuid: `Actor.${name}`, name, isOwner: true, effects: [], statuses: new Set(), itemTypes: { weapon: [] }, getActiveTokens: () => [t], system: { size: "medium", reach: 1, rules: new Set(), modifiers: { totals: {}, reminders: [] } } }; byUuid[t.actor.uuid] = t.actor; scene.tokens.push(t); return t; };
const me = put("Rax", 0), it = put("Vek", 1);

// A held creature taken away: while the move is told of, the token still says where it stood.
const ended = []; onRelay("endEffects", ({ ids }) => { ended.push(...ids); });
it.actor.effects = [{ id: "h", flags: { "saga-edition": { hold: { by: "Actor.Rax", kind: "grab" } } } }];
eq("the hold goes by where it is taken", [await G.endOutOfReach(it, { x: 100, y: 0 }, { x: 200, y: 0 }), ended.length][1], 1);
ended.length = 0; await G.endOutOfReach(it, { x: 100, y: 0 }, { x: 0, y: 100 }); eq("still beside", ended.length, 0);

// Grab ticked in the attack window: a hit offers the hold.
it.actor.effects = []; const roll = (more = {}) => ({ actor: "Actor.Rax", when: ["melee", "grapple"], tags: [], turn: "", total: 25, natural: 19, verdict: { kind: "attack", target: "Actor.Vek", defense: 16 }, ...more });
eq("a hit offers it", !!G.grabsWho(roll()), true);
eq("a miss, a grab by its own button, one done, no grab: nothing", [roll({ total: 10, natural: 5 }), roll({ tags: ["hold"] }), roll({ grabbed: true }), roll({ when: ["melee"] })].map(r => !!G.grabsWho(r)), [false, false, false, false]);
me.actor.isOwner = false; eq("only for whoever plays the attacker", !!G.grabsWho(roll()), false); me.actor.isOwner = true;

// A Destiny Point makes an attack miss: not one that was blocked already.
const D = await load("destiny.mjs"), hit = (id, when = ["melee"]) => ({ id, flags: { "saga-edition": { roll: { ...roll({ when }), natural: 15, card: { attack: true } } } } }), list = [hit("a"), hit("b"), hit("c", ["ranged", "autofire"])];
game.messages.get = id => list.find(m => m.id === id);
const stops = (nextDamage, nextDamageOf) => ({ flags: { "saga-edition": { nextDamage, nextDamageOf } } });
eq("those it has stopped", [...D.negatedBy([stops("none", "a"), stops("autofire", "c"), stops("half", "b"), stops("", ""), { flags: {} }])], ["a"]);
eq("left out of the list", D.hitsOn(list, "Actor.Vek", [], new Set(["a"])).map(m => m.id), ["c", "b"]);

// One question for an action that is not there to take, also with the turn over.
const T = await load("turn.mjs"), questions = [], pool = { standard: 0, move: 0, swift: 0, free: 0 }, entry = { isOwner: true, actor: me.actor, flags: { "saga-edition": { actions: pool } }, getFlag: (s, k) => entry.flags["saga-edition"][k], setFlag: async () => {} };
foundry.applications.api.DialogV2 = { confirm: async o => { questions.push(o.content); return true; } }; game.user.isGM = false;
const fight = { id: "f", started: true, round: 1, turn: 0, combatant: entry, combatants: [entry], getFlag: () => null }; entry.parent = fight; game.combat = fight; game.combats = [fight];
const ask = async over => { questions.length = 0; entry.flags["saga-edition"].actions = { ...pool, ...(over ? { over: { why: "charge", may: [] } } : {}) }; await T.needAction(me.actor, "swift", { what: "Detonate" }); return questions.length; };
eq("asked once, with the turn over or not", [await ask(false), await ask(true)], [1, 1]);

// A ready-made droid's sheet has its repair.
eq("Repair on both sheets", ["npc/gear.hbs", "actor/droid.hbs"].map(f => fs.readFileSync(path.join(sys, "templates", f), "utf8").includes('data-action="repairDroid"')), [true, true]);

console.log(`fixq8: ${pass} passed, ${fail} failed`); if ( fail ) process.exitCode = 1;