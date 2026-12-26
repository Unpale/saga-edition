// How far an attack gets, a burst at one creature, a failed disarm, a hold out of reach.   node tools/tests/fixr2.mjs "<system folder>"
import { pathToFileURL } from "node:url"; import path from "node:path"; import fs from "node:fs";
const sys = process.argv[2] ?? process.cwd(), load = f => import(pathToFileURL(path.join(sys, "module", f)));
const lang = JSON.parse(fs.readFileSync(path.join(sys, "lang/en.json"), "utf8")), say = k => k.split(".").reduce((o, p) => o?.[p], lang) ?? k;
const hooks = {}, asked = [];
globalThis.Hooks = { on(k, f) { (hooks[k] ??= []).push(f); }, once() {}, callAll() {} };
globalThis.ui = { notifications: { warn: m => asked.push(m), info() {} } };
globalThis.game = { messages: { contents: [] }, combats: [], user: { targets: new Set(), isGM: true }, users: {}, scenes: new Map(), i18n: { localize: say, format: (k, d) => say(k).replace(/\{(\w+)\}/g, (m, x) => d[x]) } };
globalThis.foundry = { utils: { escapeHTML: t => t }, data: { fields: {} }, abstract: {}, documents: { Item: { implementation: class {} }, Actor: class {} }, applications: { api: { ApplicationV2: class {} }, sheets: {} } };
const { SAGA } = await load("config.mjs"); globalThis.CONFIG = { SAGA, statusEffects: [], queries: {} };
const { tooFar, atOne } = await load("rolls.mjs"), { strikesBack } = await load("deeds.mjs"), { endOutOfReach, registerGrapple } = await load("grapple.mjs"), { onRelay } = await load("relay.mjs"), { collectModifiers, rollModifiers } = await load("modifiers.mjs");
let pass = 0, fail = 0; const eq = (m, got, want) => { if ( JSON.stringify(got) === JSON.stringify(want) ) pass++; else { fail++; console.log("FAIL", m, "| got", JSON.stringify(got), "| want", JSON.stringify(want)); } };

const scene = { id: "s", grid: { size: 100, distance: 1 }, tokens: [] };
globalThis.canvas = { ready: true, scene, grid: { measurePath: ([a, b]) => ({ distance: Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) / 100 }) } };
const put = (name, col, more = {}) => { const t = { id: name, name, x: col * 100, y: 0, width: 1, height: 1, parent: scene }; t.actor = { uuid: `Actor.${name}`, name, effects: [], statuses: new Set(), itemTypes: { weapon: [] }, getActiveTokens: () => [t], system: { size: "medium", reach: 1, rules: new Set(), modifiers: { totals: {}, reminders: [] }, ...more } }; scene.tokens.push(t); return t; };
const me = put("Rax", 0), it = put("Vek", 9);
const rifle = { flags: {}, system: { ranged: true, range: "rifle", stun: "setting", stunRange: 6, group: "Rifles", tags: [] } }, blade = { flags: {}, system: { reach: 1 } };
const far = (item, kind, more = {}) => tooFar(me.actor, item, { kind, at: it, ...more });
eq("a blade at 9 squares", far(blade, "melee"), "Out of reach: the target is 9 squares away and your reach is 1");
eq("on stun past 6 squares", far(rifle, "ranged", { stun: true }), "Beyond stun range: 9 squares, and stun reaches 6");
eq("the rifle itself reaches", far(rifle, "ranged"), "");
eq("past everything it reaches", !!far(rifle, "ranged", { band: "beyond" }), true);
eq("a weapon the Force holds up", far({ ...blade, flags: { "saga-edition": { wieldedBy: "x" } } }, "melee"), "");
it.x = 100; eq("beside it", [far(blade, "melee"), far(rifle, "ranged", { stun: true })], ["", ""]);
it.x = 900; me.actor.system.reach = 9; eq("a long reach", far(blade, "melee"), ""); me.actor.system.reach = 1;
eq("nothing on the map, nothing refused", tooFar({ ...me.actor, getActiveTokens: () => [] }, blade, { kind: "melee", at: it }), "");

eq("one creature of what would be an area", [atOne([{ shape: "each", shapeSize: 1 }]), atOne([{ shape: "each", shapeSize: 2 }]), atOne([{ shape: "reach" }]), atOne([])], [true, false, false, false]);

// Two weapons: what is left of the penalty until the next turn.
const mastery = value => collectModifiers([{ id: "d", name: "Mastery", type: "feat", system: { modifiers: [{ target: "attack.all", value, type: "dual weapon", when: ["twoWeapons"], condition: "", formula: "", group: "", useSkill: "" }] } }]).reminders.filter(r => r.type === "dual weapon");
const left = list => rollModifiers(list, ["attack.melee", "attack.all"], "", { when: ["twoWeapons"], twoWeaponPenalty: SAGA.twoWeaponPenalty, skipPlain: true }).several;
eq("-10, -5 with the first mastery, nothing with the third", [left([]), left(mastery(5)), left(mastery(10))], [-10, -5, 0]);

// A failed disarm.
const src = f => JSON.parse(fs.readFileSync(path.join(sys, "packs/_source", f), "utf8")), feat = src("feats/improved-disarm.json"), skilled = { system: { modifiers: collectModifiers([{ id: "i", ...feat }]) } }, r = when => ({ when, group: "" });
eq("a free attack for its target", strikesBack(r(["melee", "disarm"]), me.actor, it.actor), true);
eq("none from range", strikesBack(r(["ranged", "disarm"]), me.actor, it.actor), false);
eq("none against Improved Disarm", strikesBack(r(["melee", "disarm"]), skilled, it.actor), false);
it.actor.system.helpless = true; eq("none from the helpless", strikesBack(r(["melee", "disarm"]), me.actor, it.actor), false); it.actor.system.helpless = false;
eq("Burst Fire's dice in place of Deadeye's and Rapid Shot's", src("feats/burst-fire.json").system.modifiers.find(m => m.target === "damage.ranged").insteadOf, ["Deadeye", "Rapid Shot"]);
const copies = fs.readdirSync(path.join(sys, "packs/_source"), { recursive: true }).filter(f => f.endsWith(".json")).flatMap(f => { const d = src(f); return [d, ...(d.items ?? [])]; });
eq("every copy of the two feats", copies.filter(i => ((i.name === "Improved Disarm") && !i.system.modifiers.some(m => m.target === "disarm.safe")) || ((i.name === "Burst Fire") && !i.system.modifiers.some(m => m.insteadOf?.includes("Deadeye")))).length, 0);

// A hold: not from out of reach.
const ended = []; onRelay("endEffects", ({ ids }) => { ended.push(...ids); });
it.actor.effects = [{ id: "h", flags: { "saga-edition": { hold: { by: "Actor.Rax", kind: "grab" } } } }];
const drag = async (to, from) => { ended.length = 0; it.x = to * 100; await endOutOfReach(it, { x: from * 100, y: 0 }); return ended.length; };
eq("still beside, taken away, held from afar", [await drag(1, 1), await drag(4, 1), await drag(6, 5)], [0, 1, 0]);
registerGrapple(); const moves = (isGM, options = {}) => { game.user.isGM = isGM; asked.length = 0; return [hooks.preUpdateToken.at(-1)(it, { x: 5 }, options) === false, asked.length]; };
eq("a player refused, the GM told, a push silent", [moves(false), moves(true), moves(true, { sagaPushed: true })], [[true, 1], [false, 1], [false, 0]]);

// The weapon struck away: done once, on the GM's client, and taken only by whoever plays the attacker.
const { registerDeeds } = await load("deeds.mjs"), { registerRelay } = await load("relay.mjs"), said = [];
CONFIG.queries = {}; registerDeeds(); registerRelay(); game.user.isGM = true; game.users.activeGM = { isSelf: true };
foundry.documents.ChatMessage = { implementation: { create: async d => said.push(d.content) } };
const gun = { name: "Blaster", parent: { uuid: "Actor.Vek" }, system: { carry: "held" }, update: async d => { gun.system.carry = d["system.carry"]; } };
const card = { speaker: {}, flags: { "saga-edition": { roll: { actor: "Actor.Rax", verdict: { target: "Actor.Vek" } } } }, update: async () => { card.flags["saga-edition"].roll.disarmed = true; } };
globalThis.fromUuid = async () => gun; globalThis.fromUuidSync = id => ({ name: id.slice(6), testUserPermission: () => false });
game.messages.get = () => card;
const ask = how => CONFIG.queries["saga-edition.relay"]({ op: "disarm", data: { message: "m", item: "i", how } }, { user: {} });
eq("not taken by one who does not play the attacker", [await ask("take"), gun.system.carry], [false, "held"]);
eq("knocked away", [await ask("drop"), gun.system.carry, said.length], [true, "dropped", 1]);
gun.system.carry = "held"; eq("and once only", [await ask("drop"), gun.system.carry], [false, "held"]);

console.log(`${pass} pass ${fail} fail`); process.exit(fail ? 1 : 0);
