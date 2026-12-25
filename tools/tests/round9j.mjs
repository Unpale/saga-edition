// Round 9 (J): languages, a power's weapon, "has not moved", barred actions, places beside a creature, comlinks, home worlds.
// node tools/tests/round9j.mjs "<system folder>"
import { pathToFileURL } from "node:url"; import path from "node:path";
const root = process.argv[2] ?? process.cwd();
globalThis.foundry = { utils: {}, data: { fields: {} }, abstract: {} };
const at = file => import(pathToFileURL(path.join(root, "module", file)));
const L = await at("languages.mjs"), T = await at("turn.mjs"), F = await at("force.mjs"), E = await at("effects.mjs"), P = await at("forcepoints.mjs");
let bad = 0, n = 0; const eq = (name, got, want) => { n++; if ( JSON.stringify(got) !== JSON.stringify(want) ) { bad++; console.log("FAIL", name, JSON.stringify(got), "wanted", JSON.stringify(want)); } };
const row = t => [...t.given, ...t.own].map(l => `${l.name}:${l.speaks ? "speaks" : "hears"}`);

// Languages
let t = L.tonguesOf({ species: [{ name: "Human", knows: ["Basic"] }], own: ["Huttese"], allowed: 1 });
eq("a human speaks Basic and what was chosen", row(t), ["Basic:speaks", "Huttese:speaks"]);
eq("not over", [t.chosen, t.over, L.mayChoose(t)], [1, false, false]);
t = L.tonguesOf({ species: [{ name: "Ewok", knows: ["Ewokese"] }], own: [], allowed: 0 });
eq("everybody understands Basic", row(t), ["Ewokese:speaks", "Basic:hears"]);
t = L.tonguesOf({ species: [{ name: "Wookiee", knows: ["Shyriiwook"], understands: ["Basic"], speaksOnlyOwn: true }], own: ["Huttese"], backgrounds: [{ name: "Tatooine Origin", language: "Jawa Trade Language" }], allowed: 1 });
eq("a species that speaks only its own", row(t), ["Shyriiwook:speaks", "Basic:hears", "Jawa Trade Language:hears", "Huttese:hears"]);
eq("it cannot be made to speak it", t.own[0].cannot, true);
t = L.tonguesOf({ own: ["Huttese", "Bocce", ""], heard: ["bocce"], allowed: 1 });
eq("marked as understood only", row(t).slice(1), ["Huttese:speaks", "Bocce:hears", ":hears"]);
eq("over the count, blanks not counted", [t.chosen, t.over], [2, true]);
t = L.tonguesOf({ droid: true, own: ["Basic"], allowed: 1 });
eq("a droid without speech", row(t), ["Binary:speaks", "Basic:hears"]);
t = L.tonguesOf({ droid: true, speech: true, own: ["Basic"], met: [{ name: "Huttese", ok: true }, { name: "Ewokese", ok: false }], allowed: 1 });
eq("with a vocabulator, and what its translator met", row(t), ["Binary:speaks", "Huttese:speaks", "Basic:speaks"]);
t = L.tonguesOf({ species: [{ name: "Human", knows: ["Basic"] }], lent: [{ name: "Rodese", from: "Language Absorption" }] });
eq("a language had from an effect", [row(t), t.given[1].lent], [["Basic:speaks", "Rodese:speaks"], true]);
eq("allowed: Intelligence and Linguist", L.languagesAllowed({ intMod: 2, more: 3 }), 5);
eq("allowed: never less than none", L.languagesAllowed({ intMod: -1 }), 0);
eq("allowed: a droid's one from its designer", L.languagesAllowed({ intMod: 1, droid: true }), 2);
const wook = L.tonguesOf({ species: [{ name: "Wookiee", knows: ["Shyriiwook"], understands: ["Basic"], speaksOnlyOwn: true }] }), human = L.tonguesOf({ species: [{ name: "Human", knows: ["Basic"] }] });
eq("the human is understood by the Wookiee", L.commonTongue(human, wook), "basic");
eq("the Wookiee is not understood by the human", L.commonTongue(wook, human), "");
eq("what can be taken from another's mind", L.unknownTo(wook, human), ["shyriiwook"]);

// Actions something keeps a creature from
const pool = T.freshActions();
eq("shut slots", T.shutSlots(pool, { move: "Fear", swift: "Fear" }), ["move", "swift"]);
eq("one given back by the GM is not shut", T.shutSlots({ ...pool, freed: { move: "Fear" } }, { move: "Fear", swift: "Fear" }), ["swift"]);
let s = T.spendBarred(pool, "move", 1, ["move", "swift"]);
eq("only a standard action: taken as a move", [s.ok, s.pool.standard, s.pool.move, s.pool.swift], [true, 0, 1, 1]);
eq("and then nothing more", T.spendBarred(s.pool, "swift", 1, ["move", "swift"]).ok, false);
eq("only a swift action: no standard", T.spendBarred(pool, "standard", 1, ["standard", "move"]).ok, false);
s = T.spendBarred(pool, "swift", 1, ["standard", "move"]);
eq("only a swift action: one swift", [s.ok, s.pool.standard, s.pool.move, s.pool.swift, T.spendBarred(s.pool, "swift", 1, ["standard", "move"]).ok], [true, 1, 1, 0, false]);
eq("no full round with anything shut", T.spendBarred(pool, "fullRound", 1, ["swift"]).ok, false);

// A power's weapon, and its user who must not have moved
eq("wielded: base attack + Charisma, damage + half level + Charisma", F.wieldedNumbers({ bab: 9, mod: 3, heroic: 9, bonus: 1, damage: "2d8" }), { attackFixed: 13, damage: "2d8 + 7" });
eq("wielded: a penalty", F.wieldedNumbers({ bab: 2, mod: -2, heroic: 1, damage: "1d4" }), { attackFixed: 0, damage: "1d4 - 2" });
eq("wielded: nothing to add", F.wieldedNumbers({ bab: 1, mod: 0, heroic: 1, damage: "1d6" }), { attackFixed: 1, damage: "1d6" });
const here = { x: 500, y: 500, scene: "s" }, tok = (x, y, id = "s") => ({ x, y, parent: { id } });
eq("has not moved", F.hasMoved(here, tok(500, 500), 0), false);
eq("stands elsewhere", F.hasMoved(here, tok(500, 600), 0), true);
eq("another scene", F.hasMoved(here, tok(500, 500, "t"), 0), true);
eq("moved this turn and came back", F.hasMoved(here, tok(500, 500), 2), true);
eq("no record: not held against it", F.hasMoved(null, tok(0, 0), 0), false);
eq("powers to choose", F.powersToChoose(["Move Object", "Force Slam", "move object", "Mind Trick"], ["force slam"]), ["Mind Trick", "Move Object"]);
const user = { x: 500, y: 500, width: 1, height: 1 }, mover = { x: 900, y: 700, width: 1, height: 1 };
let spots = F.besideSpaces(user, mover, [{ x: 600, y: 600, width: 1, height: 1 }], 100);
eq("eight places less the taken one", spots.length, 7);
eq("the nearest first", [spots[0].x, spots[0].y], [600, 500]);
eq("none free", F.besideSpaces(user, mover, [{ x: 400, y: 400, width: 3, height: 3 }], 100).length, 0);
eq("a large creature's places touch and do not overlap", F.besideSpaces(user, { x: 900, y: 700, width: 2, height: 2 }, [], 100).length, 12);

// Comlinks and home worlds
eq("both have one", E.comlinkHolds({ comlink: true, jammed: false }, { comlink: true, jammed: false }), true);
eq("one lacks it", E.comlinkHolds({ comlink: true, jammed: false }, { comlink: false, jammed: false }), false);
eq("one is jammed", E.comlinkHolds({ comlink: true, jammed: true }, { comlink: true, jammed: false }), false);
eq("home world", P.isHomeWorld(["Wookiee"], "wookiee "), true);
eq("another's world", P.isHomeWorld(["Jawa", "Tusken Raider"], "Wookiee"), false);
eq("no species, nothing barred", P.isHomeWorld(["Wookiee"], ""), false);
console.log(`${n - bad} pass ${bad} fail`);
process.exit(bad ? 1 : 0);
