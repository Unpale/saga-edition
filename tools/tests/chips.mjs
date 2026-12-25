// Credit chips: who may cash one, partial draws, the limit, slicing, forging; and the whole of it with stand-in documents.
import { pathToFileURL } from "node:url"; import path from "node:path"; import { registerHooks } from "node:module";
// (The check's window, and the wait for a Force Point, are stood in for: each check comes to the next total of `totals`.)
const totals = globalThis.totals = [], asked = globalThis.asked = [], stand = {
  "./rolls.mjs": "export const promptCheck = async (actor, o) => { asked.push(o); const total = totals.shift(); return total === undefined ? null : { flags: { 'saga-edition': { roll: { total } } } }; };",
  "./skilluse.mjs": "export const findUse = () => ({ key: 'k', name: 'n', trained: true, take10: true });",
  "./upgrades.mjs": "export const settle = async message => message.flags['saga-edition'].roll.total;" };
registerHooks({ resolve: (s, c, next) => (stand[s] && c.parentURL?.endsWith("/chips.mjs")) ? { url: `data:text/javascript,${encodeURIComponent(stand[s])}`, shortCircuit: true } : next(s, c) });
const sys = process.argv[2], notes = [], posted = [], rolls = [];
const setP = (o, p, v) => { const ks = p.split("."), last = ks.pop(); let at = o; for ( const k of ks ) at = at[k] ??= {}; if ( v && (typeof v === "object") && !Array.isArray(v) && at[last] && (typeof at[last] === "object") ) for ( const [k, x] of Object.entries(v) ) setP(at[last], k, x); else at[last] = v; };
let seq = 0;
const settings = { chipMost: null }, stock = { uuid: "stock", name: "Credit Chip", type: "equipment", system: { holdsCredits: true, credits: 0, creditsMost: null, creditsLocked: false, creditsFor: "", creditsForName: "", creditsWill: 15, cost: 100, quantity: 1, stackable: false }, flags: {}, toObject() { return structuredClone({ name: this.name, type: this.type, system: this.system, flags: this.flags }); } };
globalThis.foundry = { applications: { api: { ApplicationV2: class {}, HandlebarsApplicationMixin: x => x } }, utils: { escapeHTML: s => String(s) }, data: { fields: {} }, abstract: {}, documents: { ChatMessage: { implementation: { create: async d => { posted.push(d); return d; }, getSpeaker: () => ({}), getWhisperRecipients: () => [] } } } };
globalThis.game = { i18n: { localize: k => k, format: (k, d) => `${k} ${JSON.stringify(d)}` }, user: { isGM: false, id: "p" }, users: { activeGM: null }, settings: { get: (s, k) => settings[k] }, packs: [{ documentName: "Item", visible: true, getIndex: async () => [stock] }] };
globalThis.ui = { notifications: { warn: m => notes.push(m), info: () => {} } };
globalThis.fromUuid = async u => (u === "stock") ? stock : people[u];
const C = await import(pathToFileURL(path.join(sys, "module/chips.mjs"))), { SAGA } = await import(pathToFileURL(path.join(sys, "module/config.mjs"))), { sameLicence } = await import(pathToFileURL(path.join(sys, "module/loot-rules.mjs")));
let n = 0, bad = 0;
const eq = (name, got, want) => { n++; if ( JSON.stringify(got) !== JSON.stringify(want) ) { bad++; console.log("FAIL", name, JSON.stringify(got), "wanted", JSON.stringify(want)); } };

// Pure.
const chip = (system, flags = {}) => ({ system: { holdsCredits: true, credits: 500, creditsLocked: false, creditsFor: "", creditsMost: null, ...system }, flags: { "saga-edition": flags } });
const ada = { uuid: "Actor.a", id: "a" }, bo = { uuid: "Actor.b", id: "b" }, hers = { creditsLocked: true, creditsFor: "Actor.a" };
eq("who may cash it", [C.rightTo(chip({}), bo), C.rightTo(chip(hers), ada), C.rightTo(chip(hers), bo), C.rightTo(chip(hers, { chipAttitudes: { b: 2 } }), bo), C.rightTo(chip(hers, { chipAttitudes: { b: 3 } }), bo), C.rightTo(chip({ creditsLocked: true }), { uuid: "", id: "x" })], ["open", "own", "", "", "sliced", ""]);
eq("drawn", [C.drawn(500, 200), C.drawn(500, 900), C.drawn(500, Infinity), C.drawn(500, -3), C.drawn(500, 10.9)], [{ take: 200, left: 300 }, { take: 500, left: 0 }, { take: 0, left: 500 }, { take: 0, left: 500 }, { take: 10, left: 490 }].map((x, i) => (i === 2) ? { take: 500, left: 0 } : x));
eq("loading", [C.loadable({ amount: 0, have: 10 }), C.loadable({ amount: 100, have: 150, cost: 100 }), C.loadable({ amount: 100, have: 200, cost: 100 })], ["none", "short", ""]);
eq("the limit", [C.loadable({ amount: 1000, have: 1e6, most: 1000 }), C.loadable({ amount: 1001, have: 1e6, most: 1000 }), C.loadable({ amount: 600, on: 500, have: 1e6, most: 1000 }), C.loadable({ amount: 1e12, have: 1e13, most: null }), C.overMost(1e12, 5000), C.overMost(5000, 5000), C.overMost(9, "")], ["", "most", "most", "", true, false, false]);
eq("slicing", [C.sliced(0, 0), C.sliced(2, 3), C.sliced(1, -4), C.sliced(2, -5)], [{ attitude: 1, ok: true, destroyed: false }, { attitude: 3, ok: true, destroyed: false }, { attitude: 1, ok: false, destroyed: false }, { attitude: 2, ok: false, destroyed: true }]);
eq("forging", [C.forgeSteps(SAGA.consoleAttitude), C.forgeMargin([0, 2, 9]), C.forgeMargin([3, -2, -9]), C.forgeFate(null), C.forgeFate(-4), C.forgeFate(-5)], [[-10, -5, -2], null, -2, "good", "gone", "traced"]);
eq("two never merge", [sameLicence(chip({}), chip({})), sameLicence({ system: {} }, { system: {} })], [false, true]);

// With documents.
class Doc { constructor(d) { Object.assign(this, d); } async update(u) { for ( const [k, v] of Object.entries(u) ) setP(this, k, v); return this; } }
class Items extends Map { find(f) { return [...this.values()].find(f); } }
const person = (id, credits) => { const a = new Doc({ id, uuid: `Actor.${id}`, name: id, type: "character", system: { credits, skills: { useComputer: { total: 0, trained: true } } }, items: new Items(), testUserPermission: () => true });
  a.createEmbeddedDocuments = async (t, l) => l.map(d => { const i = new Doc({ ...structuredClone(d), id: `i${++seq}`, parent: a, isOwner: true }); i.uuid = i.id; i.toObject = stock.toObject; i.delete = async () => { i.parent.items.delete(i.id); }; a.items.set(i.id, i); return i; }); return a; };
const hand = (i, to) => { i.parent.items.delete(i.id); i.parent = to; to.items.set(i.id, i); };
const people = {}, A = people["Actor.a"] = person("a", 5000), B = people["Actor.b"] = person("b", 0);
const c1 = await C.loadChip(A, 1000);
eq("loaded, with the chip's price", [A.system.credits, c1.system.credits, c1.system.creditsLocked, c1.system.stackable], [3900, 1000, false, false]);
hand(c1, B); await C.cashChip(c1, 300);
eq("cashed in part by whoever has it", [B.system.credits, c1.system.credits], [300, 700]);
await C.cashChip(c1);
eq("and the rest", [B.system.credits, c1.system.credits, B.items.size], [1000, 0, 1]);
const again = await C.loadChip(B, 400, { uuid: "Actor.a", name: "a" });
eq("an empty one is used again, at no price", [again === c1, B.system.credits, c1.system.creditsForName, B.items.size], [true, 600, "a", 1]);
eq("not one's own", [await C.cashChip(c1), B.system.credits], [false, 600]);
hand(c1, A); await C.cashChip(c1);
eq("its person cashes it", [A.system.credits, c1.system.creditsLocked], [4300, false]);
settings.chipMost = 1000; const more = person("c", 90000); people["Actor.c"] = more;
eq("over the table's limit", [await C.loadChip(more, 1001), more.system.credits, notes.at(-1).includes("tooMuch")], [null, 90000, true]);
const c2 = await C.loadChip(more, 900);
eq("the limit goes on the chip", [c2.system.creditsMost, await C.addTo(c2, 101), await C.addTo(c2, 100), c2.system.credits], [1000, false, true, 1000]);
eq("no forging past it", [await C.forgeChip(c2, 1e12), c2.system.credits], [false, 1000]);
await c2.update({ "flags.saga-edition.chipForged": { margin: null } }); await C.cashChip(c2, 100);
eq("a good forgery pays, and is good from then on", [c2.system.credits, c2.flags["saga-edition"].chipForged], [900, null]);
await c2.update({ "flags.saga-edition.chipForged": { margin: -2 } }); const was = more.system.credits; await C.cashChip(c2, 100);
eq("a bad one is gone", [more.system.credits === was, more.items.size, posted.at(-1).content.includes("gone.bank")], [true, 0, true]);
// Slicing and forging, check by check.
const thief = people["Actor.d"] = person("d", 20000), lockedOne = async () => C.loadChip(thief, 500, { uuid: "Actor.a", name: "a" });
let c4 = await lockedOne(); totals.push(15, 11, 20, 15);
const at = [];
for ( let i = 0; i < 4; i++ ) { await C.sliceChip(c4); at.push(C.attitudeOf(c4, "d")); }
eq("sliced step by step", at, [1, 1, 2, 3]);
eq("each at its penalty", asked.map(o => o.use.resolve().fixed[0]?.value), [-10, -5, -5, -2]);
const t0 = thief.system.credits; await C.cashChip(c4);
eq("then it can be cashed", thief.system.credits - t0, 500);
c4 = await lockedOne(); totals.push(10); await C.sliceChip(c4);
eq("failed by 5, it is gone", [thief.items.size, posted.some(p => p.content.includes("gone.sliced"))], [0, true]);
asked.length = 0; const c5 = await C.loadChip(thief, 100); totals.push(31, 27, 40);
eq("forged", [await C.forgeChip(c5, 900), c5.system.credits, c5.flags["saga-edition"].chipForged.margin], [true, 900, -3]);
eq("the same three, none by 10", asked.map(o => [o.use.resolve().fixed[0].value, o.use.take10, o.use.call]), [-10, -5, -2].map(v => [v, false, "chip:forging"]));
totals.push(40, 40, 40); await C.forgeChip(c5, 800);
eq("not mended by another", c5.flags["saga-edition"].chipForged.margin, -3);
const c6 = await C.loadChip(thief, 100); totals.push(40);
eq("called off, nothing is changed", [await C.forgeChip(c6, 900), c6.system.credits, !!c6.flags["saga-edition"]?.chipForged], [false, 100, false]);
game.user.isGM = true;
const c3 = await C.loadChip(more, 5000);
eq("the GM goes over the limit", [c3?.system.credits, notes.at(-1).includes("tooMuch")], [5000, true]);

console.log(bad ? `${bad} of ${n} FAILED` : `all ${n} pass`);
process.exitCode = bad ? 1 : 0;
