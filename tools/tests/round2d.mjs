// Round 2 (fixer D): grapple checks, where a creature stands without the canvas, the bar's second row, a GM's line, what can be seized.
import { pathToFileURL } from "node:url"; import path from "node:path";
const sys = process.argv[2];
globalThis.foundry = { utils: { escapeHTML: s => s }, data: { fields: {} }, abstract: {}, dice: {}, applications: { api: { ApplicationV2: class {}, HandlebarsApplicationMixin: c => c } } }; globalThis.game = {}; globalThis.Hooks = { on() {}, once() {} }; globalThis.CONFIG = {};
const load = f => import(pathToFileURL(path.join(sys, "module", f)));
let bad = 0, n = 0; const eq = (name, got, want) => { n++; if ( JSON.stringify(got) !== JSON.stringify(want) ) { bad++; console.log("FAIL", name, JSON.stringify(got), "wanted", JSON.stringify(want)); } };
const G = await load("grapple.mjs"), S = await load("standing.mjs"), H = await load("hud.mjs"), T = await load("triggers.mjs");
const line = (source, value, when, type = "") => ({ source, target: "attack.melee", value, when, type, condition: "" });
eq("lines for grapple attacks count on grapple checks", G.grappleLines([line("Expert Grappler", 2, ["grapple"], "competence"), line("Flanking", 2, ["flanking"]), { ...line("Other", 3, ["grapple"]), target: "attack.ranged" }]), [{ value: 2, label: "Expert Grappler" }]);
eq("none, nothing", [G.grappleLines([line("Flanking", 2, ["flanking"])]), G.grappleLines(undefined)], [[], []]);
eq("two of one named type: the better", G.grappleLines([line("A", 2, ["grapple"], "competence"), line("B", 1, ["grapple"], "competence")])[0].value, 2);
const a = { id: "a", parent: { id: "s1", active: false } }, b = { id: "b", parent: { id: "s2", active: true } }, c = { id: "c", parent: { id: "s3", active: false } };
eq("which token of several", [S.pickToken([a, b, c]).id, S.pickToken([a, b, c], { viewed: c.parent }).id, S.pickToken([a, b, c], { fighting: [a], viewed: c.parent }).id, S.pickToken([a, c]).id, S.pickToken([])], ["b", "c", "a", "a", null]);
eq("the bar is too full", [H.overfull([{ need: 60, has: 60 }], { need: 500, has: 500 }), H.overfull([{ need: 60, has: 20 }], { need: 500, has: 500 }), H.overfull([], { need: 600, has: 500 }), H.overfull([{ need: 60, has: 59.5 }], { need: 500, has: 500 })], [false, true, true, false]);
eq("answers named on a line", [H.shownIn(1200), H.shownIn(819), H.shownIn(559)], [3, 2, 1]);
eq("a line for the GM", T.gmLine("{other} now counts {name} as a friend, {name}.", "Rin", "Vos"), "Vos now counts Rin as a friend, Rin.");
const it = (type, system) => ({ type, system });
eq("what can be taken", T.seizable([it("weapon", { carry: "held" }), it("weapon", { carry: "held", natural: true }), it("weapon", { carry: "stowed" }), it("armor", { equipped: true }), it("equipment", { carry: "worn" }), it("equipment", { carry: "dropped" }), it("talent", { carry: "held" })]).map(i => i.type), ["weapon", "armor", "equipment"]);
console.log(bad ? `${bad} of ${n} failed` : `${n} pass 0 fail`); if ( bad ) process.exitCode = 1;
