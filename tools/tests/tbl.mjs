// Around the table: when a location caption shows, the list of contacts and what they feel, the markers of a briefing; and that every word asked for is there.
import { pathToFileURL } from "node:url"; import path from "node:path"; import fs from "node:fs";
const sys = process.argv[2] ?? ".", load = f => import(pathToFileURL(path.resolve(sys, f)));
class App {}
globalThis.foundry ??= { utils: { escapeHTML: s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]) }, data: { fields: {} }, abstract: {}, applications: { api: { ApplicationV2: App } } };
const en = JSON.parse(fs.readFileSync(path.join(sys, "lang/en.json"), "utf8")), at = k => k.split(".").reduce((o, p) => o?.[p], en);
globalThis.game = { i18n: { localize: k => at(k) ?? k, format: (k, d) => String(at(k) ?? k).replace(/\{(\w+)\}/g, (_, n) => d[n]) } };
const Cap = await load("module/caption.mjs"), C = await load("module/contacts.mjs"), CW = await load("module/contacts-window.mjs"), B = await load("module/briefing.mjs"), BW = await load("module/briefing-window.mjs"), { SAGA } = await load("module/config.mjs");
let bad = 0, n = 0; const eq = (name, got, want) => { n++; if ( JSON.stringify(got) !== JSON.stringify(want) ) { bad++; console.log("FAIL", name, JSON.stringify(got), "wanted", JSON.stringify(want)); } };

// Location caption
const scene = (id, caption, active = false) => ({ id, active, flags: { "saga-edition": { caption } } });
eq("a scene's line, trimmed; none is nothing", [Cap.captionOf(scene("a", "  Dock 4, night ")), Cap.captionOf(scene("a")), Cap.captionOf({}), Cap.captionOf(null)], ["Dock 4, night", "", "", ""]);
eq("it comes up for a player whenever it is another scene", [Cap.comesUp({ scene: scene("a") }), Cap.comesUp({ scene: scene("a"), was: "b" }), Cap.comesUp({ scene: scene("a"), was: "a" }), Cap.comesUp({ scene: null, was: "a" })], [true, true, false, false]);
eq("for the GM only the active one", [Cap.comesUp({ scene: scene("a", "", false), gm: true }), Cap.comesUp({ scene: scene("a", "", true), gm: true })], [false, true]);
eq("a longer line stays longer, within reason", [Cap.holdFor("Dock 4") < Cap.holdFor("The docking bay, late evening"), Cap.holdFor("x".repeat(400))], [true, 7500]);

// Contacts
let list = C.withContact([], { id: "1", token: "Scene.s.Token.t", name: "A", met: "Dock" });
list = C.withContact(list, { id: "2", token: "Scene.s.Token.u", actor: "Actor.b", name: "B", met: "Dock" });
eq("somebody new, seen by all", list.map(c => [c.id, c.actor, c.hidden, c.last]), [["1", "", false, null], ["2", "Actor.b", false, null]]);
eq("a loose token is itself, a linked one its actor wherever it stands", [C.findContact(list, { token: "Scene.s.Token.t" })?.id, C.findContact(list, { token: "Scene.x.Token.z", actor: "Actor.b" })?.id, C.findContact(list, { token: "Scene.s.Token.u" }), C.findContact(list, { token: "Scene.x.Token.z" })], ["1", "2", null, null]);
eq("nobody is put down twice", C.withContact(list, { id: "3", token: "Scene.x.Token.z", actor: "Actor.b" }) === list, true);
const kept = C.changedContact(list, "2", { hidden: true, met: "The bar" });
eq("changed, and the one before left as it was", [kept[1].hidden, kept[1].met, list[1].hidden], [true, "The bar", false]);
eq("who sees whom", [C.shownContacts(kept, true).length, C.shownContacts(kept, false).map(c => c.id)], [2, ["1"]]);
eq("taken off", C.withoutContact(kept, "1").map(c => c.id), ["2"]);
const p = (name, attitude) => ({ name, attitude });
eq("the same toward all", C.feelings("friendly", [p("K", "friendly"), p("J", "friendly")]), [{ attitude: "friendly", names: null }]);
eq("no party", C.feelings("hostile", []), [{ attitude: "hostile", names: null }]);
eq("one is felt otherwise about", C.feelings("indifferent", [p("K", "friendly"), p("J", "indifferent")]), [{ attitude: "indifferent", names: null }, { attitude: "friendly", names: ["K"] }]);
eq("all have their own, and they agree", C.feelings("indifferent", [p("K", "helpful"), p("J", "helpful")]), [{ attitude: "helpful", names: null }]);
eq("all have their own, and they do not", C.feelings("indifferent", [p("K", "hostile"), p("J", "helpful"), p("L", "helpful")]), [{ attitude: "helpful", names: ["J", "L"] }, { attitude: "hostile", names: ["K"] }]);
const view = { id: "1", name: "<A>", img: "a.png", met: "Dock", hidden: false, feels: C.feelings("indifferent", [p("K", "friendly"), p("J", "indifferent")]), actor: {} };
eq("a player's card has nothing to press or type in", /<(button|input|select|textarea)/.test(CW.cardHTML(view, false)), false);
eq("the GM's has", ["data-met", "data-hide", "data-remove", "data-sheet"].map(k => CW.cardHTML(view, true).includes(k)), [true, true, true, true]);
eq("names are text", [CW.cardHTML(view, false).includes("<A>"), CW.cardHTML(view, false).includes("&lt;A&gt;"), CW.cardHTML(view, true).includes("<A>")], [false, true, false]);
eq("only the GM reads how they feel", [false, true].map(gm => [CW.cardHTML(view, gm).includes("toward K"), CW.cardHTML(view, gm).includes("Indifferent"), CW.cardHTML(view, gm).includes("feels")]), [[false, false, false], [true, true, true]]);
const met = { name: "Zoë the Dealer", met: "The Docking Bay, Late Evening" };
eq("found by name, by place, by both, whatever the case and accents", ["", "  ", "zoe", "DOCKING", "dealer bay", "evening zoë"].map(q => C.foundBy(met, q)), [true, true, true, true, true, true]);
eq("not found", ["guard", "dealer market"].map(q => C.foundBy(met, q)), [false, false]);
eq("met nowhere yet", [C.foundBy({ name: "A" }, "a"), C.foundBy({ name: "A" }, "undefined")], [true, false]);

// Mission briefing
let marks = B.placeMark([], { id: "a", x: 0.25, y: 0.5 });
marks = B.placeMark(marks, { id: "b", kind: "entry", x: -2, y: 7 });
marks = B.placeMark(marks, { id: "c", kind: "castle", x: 0.123456, y: "x" });
eq("numbered, on the picture, of a known kind", marks, [{ id: "a", n: 1, kind: "", x: 0.25, y: 0.5 }, { id: "b", n: 2, kind: "entry", x: 0, y: 1 }, { id: "c", n: 3, kind: "", x: 0.1235, y: 0 }]);
eq("moved", B.moveMark(marks, "a", 0.9, 1.4)[0], { id: "a", n: 1, kind: "", x: 0.9, y: 1 });
const less = B.dropMark(marks, "b");
eq("one off, the others keep their numbers", less.map(m => m.n), [1, 3]);
eq("the next takes the free number", B.placeMark(less, { id: "d", x: 0, y: 0 }).at(-1).n, 2);
let b = { shown: "x", img: "a", marks: [1], kept: [] };
const turn = img => { b = { ...b, ...B.turnTo(b, img) }; return [b.img, b.marks, b.kept.map(p => p.img)]; };
eq("another picture has none of its markers", turn("b"), ["b", [], ["a"]]);
b.marks = [2, 3];
eq("the first has its own again, and is in view, not put away", turn("a"), ["a", [1], ["b"]]);
eq("the same one, or none, changes nothing", [B.turnTo(b, "a"), B.turnTo(b, "")], [{}, {}]);
b.marks = [];
eq("one without markers takes no room", turn("b"), ["b", [2, 3], []]);
eq("what was kept before there was a list", B.turnTo({ shown: "", img: "a", marks: [1] }, "b"), { img: "b", marks: [], kept: [{ img: "a", marks: [1] }] });
for ( let i = 0; i < 40; i++ ) { turn(`p${i}`); b.marks = [i]; }
eq("the oldest are forgotten", [b.kept.length, b.kept[0].img, b.kept.at(-1).img], [B.KEEP, `p${39 - B.KEEP}`, "p38"]);
const plan = { title: "Raid ", id: "j", img: "a", marks: [{ id: "m", n: 1, kind: "", x: 0.5, y: 0.5 }], kept: [], open: false };
eq("nothing but the content counts as a change", [B.sameTable(plan, { ...plan, title: "Raid", id: "k", out: "z" }), B.sameTable(plan, { ...plan, marks: [] }), B.sameTable(plan, { ...plan, kept: [{ img: "b", marks: plan.marks }] }), B.sameTable({ title: "", img: "", marks: [], kept: [] }, null)], [true, false, false, true]);
const up = { shown: "s", open: true, img: "a", marks: [{ id: "g", n: 1, kind: "", x: 0, y: 0 }] }, ann = { by: "u1", who: "Ann" }, bob = { by: "u2", who: "Bob" };
const one = B.theirDeed(up, ann, { do: "place", img: "a", id: "p", kind: "exit", x: 0.5, y: 0.5 }), both = { ...up, marks: one };
eq("a player's own marker, with a number of its own", one[1], { id: "p", n: 1, kind: "exit", x: 0.5, y: 0.5, by: "u1", who: "Ann" });
eq("theirs to move and take off", [B.theirDeed(both, ann, { do: "move", img: "a", id: "p", x: 1, y: 0 })[1].x, B.theirDeed(both, ann, { do: "drop", img: "a", id: "p" }).length], [1, 1]);
eq("nobody else's, and not the GM's", [B.theirDeed(both, bob, { do: "drop", img: "a", id: "p" }), B.theirDeed(both, bob, { do: "move", img: "a", id: "g", x: 1, y: 1 }), B.theirDeed(both, bob, { do: "place", img: "a", id: "g", x: 1, y: 1 })], [null, null, null]);
eq("only while they may, on what is up, and nothing else", [{ open: false }, { shown: "" }, { img: "b" }].map(x => B.theirDeed({ ...both, ...x }, ann, { do: "drop", img: "a", id: "p" })).concat(B.theirDeed(both, ann, { do: "clear", img: "a", id: "p" })), [null, null, null, null]);
eq("the GM's keep their own count", B.placeMark(one, { id: "h", x: 0, y: 0 }).at(-1).n, 2);
eq("whether players may mark is saved too", B.sameTable(plan, { ...plan, open: true }), false);
eq("a pale colour stays, a dark one is lifted, none is grey", [B.toneOf("#f2f0c8"), B.toneOf("#101040") !== "#101040", B.toneOf(undefined), B.toneOf("red")], ["#f2f0c8", true, "#aab4c0", "#aab4c0"]);
eq("a title of its own", [B.freeTitle("Raid", []), B.freeTitle("Raid", ["Raid"]), B.freeTitle("Raid", ["Raid", "Raid 2"]), B.freeTitle("Raid 2", ["Raid", "Raid 2"])], ["Raid", "Raid 2", "Raid 3", "Raid 3"]);
const desk = { ...plan, out: "s1" }, talk = { ...plan, marks: [] };
eq("still up, the desk waits", B.backOnDesk(desk, { ...talk, shown: "s1" }), desk);
eq("taken down, it is back with what the talk made of it", B.backOnDesk(desk, { ...talk, shown: "", was: "s1" }), { ...talk, out: "" });
eq("another put up in its place", B.backOnDesk(desk, { title: "x", shown: "s2", was: "" }, { ...talk, shown: "s1" }), { ...talk, out: "" });
eq("nobody knows what became of it", B.backOnDesk(desk, { title: "x", shown: "s2", was: "" }), { ...plan, out: "" });
eq("what a change means", [B.followed("x", ""), B.followed("x", "x"), B.followed("y", "x"), B.followed("", "x"), B.followed("", "")], ["open", "draw", "open", "close", "draw"]);
eq("every kind has a sign of its own", new Set(["", ...B.KINDS].map(BW.signSVG)).size, 5);

// Words
for ( const [key, files] of Object.entries({ Caption: ["caption"], Contacts: ["contacts", "contacts-window"], Briefing: ["briefing", "briefing-window", "briefing-list"] }) ) {
  const code = files.map(f => fs.readFileSync(path.join(sys, `module/${f}.mjs`), "utf8")).join("\n");
  const asked = [...code.matchAll(/\b[TL]\("([\w.]+)"/g)].map(m => m[1]).concat([...code.matchAll(/T\([^()"]*\? "(\w+)" : "(\w+)"/g)].flatMap(m => [m[1], m[2]]));
  eq(`the words of ${key}`, [asked.length > 1, asked.filter(k => typeof at(`SAGA.${key}.${k}`) !== "string")], [true, []]);
}
eq("the words of the kinds and the feelings", [...["plain", ...B.KINDS].map(k => at(`SAGA.Briefing.kind.${k}`)), ...SAGA.attitudes.map(k => at(`SAGA.Attitude.${k}`)), at("SAGA.Contacts.add"), at("SAGA.Contacts.isOne")].every(w => typeof w === "string"), true);
console.log(`${n - bad} pass ${bad} fail`);
process.exitCode = bad ? 1 : 0;
