// Navigation data (what a source has, a datacard's age, the freshest aboard, a vendor's list) and ships' papers.
import fs from "node:fs"; import path from "node:path"; import { pathToFileURL } from "node:url";
const sys = process.argv[2] ?? process.cwd(); let pass = 0, fail = 0;
const t = (c, m) => { if ( c ) pass++; else { fail++; console.log("FAIL", m); } };
const read = f => fs.readFileSync(path.join(sys, f), "utf8"), same = (a, b) => JSON.stringify(a) === JSON.stringify(b), DAY = 86400;
globalThis.foundry = { applications: { api: { ApplicationV2: class {} } } };
const N = await import(pathToFileURL(path.join(sys, "module/navdata.mjs"))), L = await import(pathToFileURL(path.join(sys, "module/ship-licences.mjs"))), { GALAXY, ageOf } = await import(pathToFileURL(path.join(sys, "module/galaxy.mjs")));

// What each source has, by the rules.
t(same(N.suggested("port", { region: "core" }), { price: 150, age: "week", whenAvailable: false }), "spaceport control: 150, under a week");
t(N.suggested("port", { region: "outerRim" }).age === "month" && N.suggested("port", { region: "outerRim", sameLane: true }).age === "day" && N.suggested("port", { region: "midRim", sameLane: true }).age === "day", "the Outer Rim under a month; along the same hyperlane under a day");
for ( const r of ["deepCore", "unknown", "wildSpace"] ) t(N.suggested("port", { region: r }).age === null && N.suggested("port", { region: r, sameLane: true }).age === null && N.suggested("bribe", { region: r }).age === null, `spaceport control has nothing for ${r}`);
t(same(N.suggested("guild", { region: "core" }), { price: 500, age: "week", whenAvailable: false }) && N.suggested("guild", { region: "wildSpace" }).age === "month" && N.suggested("guild", { region: "deepCore" }).age === "month", "the Guild: 500, under a week, under a month for Wild Space and the Deep Core");
t(same(N.suggested("guild", { region: "unknown" }), { price: 500, age: "year", whenAvailable: true }) && N.suggested("guild", { region: "outerRim", sameLane: true }).age === "week", "the Guild: the Unknown Regions under a year, when available; a hyperlane makes no difference to it");
t(N.suggested("bribe", { region: "outerRim" }).price === 300 && N.suggested("bribe", { region: "core", sameLane: true }).age === "day" && N.NAV.sources.bribe.dc === 10 && N.NAV.sources.bribe.skill === "gatherInformation" && N.suggested("nobody", {}) === null, "a bribed official: 300, DC 10, what spaceport control has");
// A vendor's entry: the rules' own, or the GM's.
let o = N.offerOf({ w: "x" }, "port", { region: "outerRim" });
t(o.age === "month" && o.price === 150 && !o.own && !o.changed, "as the rules give it");
o = N.offerOf({ w: "x", age: "day", price: 90 }, "port", { region: "outerRim" });
t(o.age === "day" && o.price === 90 && o.changed && o.rule.age === "month", "as the GM changed it");
o = N.offerOf({ w: "x" }, "port", { region: "deepCore" });
t(o.own && o.age === "month" && N.offerOf({ w: "x", price: 0 }, "guild", { region: "core" }).price === 0, "against the rules it is the GM's own doing; a price of nothing is a price");
// Hyperlanes.
t(same(N.lanesOfSquare("M-18").sort(), ["hydian", "rimma"]) && N.lanesOfSquare("L-9").includes("perlemian") && N.lanesOfSquare("L-9").includes("corellianRun") && !N.lanesOfSquare("A-1").length && !N.lanesOfSquare(null).length, "the lanes a square lies on, starts included");
const cor = { id: "c", known: "coruscant" }, ryl = { id: "r", known: "ryloth" }, tat = { id: "t", known: "kessel" }, mine = { id: "m", lanes: ["corellianRun"] }, lone = { id: "l" };
t(N.sameLane(cor, ryl) && !N.sameLane(cor, tat) && N.sameLane(mine, ryl) && !N.sameLane(lone, cor) && same(N.lanesOf({ known: "coruscant", lanes: ["rimma"] }), ["rimma"]), "two worlds on one lane: by their squares, or as the GM said");
// Putting destinations in and taking them out.
const chart = { worlds: [{ id: "c", region: "core", known: "coruscant" }, { id: "r", region: "outerRim", known: "ryloth" }, { id: "t", region: "outerRim", known: "kessel" }, { id: "m", region: "midRim", lanes: ["corellianRun"] }], visits: [{ world: "t", time: 0 }] };
t(same(N.bulkOf(chart, "lane", "corellianRun", "c"), ["r", "m"]) && same(N.bulkOf(chart, "region", "outerRim"), ["r", "t"]) && same(N.bulkOf(chart, "visited"), ["t"]) && same(N.bulkOf(chart, "all", "", "t"), ["c", "r", "m"]) && !N.bulkOf(chart, "nonsense").length, "in bulk: a lane, a region, the visited, all; never the vendor's own world");
let list = N.withDestinations([{ w: "r", age: "day" }], ["r", "t", "t"]);
t(same(list, [{ w: "r", age: "day" }, { w: "t" }]) && same(N.withoutDestination(list, "r"), [{ w: "t" }]) && same(N.withDestinations(undefined, ["a"]), [{ w: "a" }]), "once each, what the GM set is kept; one out");
// A datacard: as old as the youngest its band allows, then older with the clock.
for ( const a of GALAXY.ages.filter(x => "under" in x) ) { const c = N.cardData({ a: "x", b: "y", age: a.id, source: "port", now: 1000 }); t(ageOf(N.cardAge(c, 1000)) === a.id, `a card of ${a.id} gives that step when it is bought`); }
const card = N.cardData({ a: "x", b: "y", aName: "X", bName: "Y", age: "week", source: "guild", now: 10 * DAY });
t(same(card, { a: "x", b: "y", aName: "X", bName: "Y", at: 10 * DAY, age0: 1, source: "guild" }) && N.cardAge(card, 10 * DAY) === 1 && N.cardAge(card, 13 * DAY) === 4 && ageOf(N.cardAge(card, 13.9 * DAY)) === "week" && ageOf(N.cardAge(card, 14 * DAY)) === "month", "it ages with the clock: under a week for four days more");
t(N.cardFits(card, "x", "y") && N.cardFits(card, "y", "x") && !N.cardFits(card, "x", "z") && !N.cardFits(null, "x", "y"), "for its two worlds, either way");
// The freshest aboard.
const cards = [{ id: "1", name: "Old", nav: N.cardData({ a: "x", b: "y", age: "month", source: "port", now: 0 }) }, { id: "2", name: "New", nav: N.cardData({ a: "y", b: "x", age: "day", source: "guild", now: 9 * DAY }) }, { id: "3", name: "Other", nav: N.cardData({ a: "x", b: "z", age: "day", source: "port", now: 9 * DAY }) }];
let f = N.freshest({ cards, own: [], a: "x", b: "y", now: 9.5 * DAY });
t(f.kind === "card" && f.id === "2" && f.band === "day" && f.dc === 10, "the freshest card for the pair");
f = N.freshest({ cards, own: [{ a: "x", b: "y", at: 9.9 * DAY }], a: "x", b: "y", now: 10 * DAY });
t(f.kind === "own" && f.band === "day" && f.source === "own", "the ship's own journey, when that is fresher");
f = N.freshest({ cards, own: [], a: "x", b: "y", now: 12 * DAY });
t(f.id === "2" && f.band === "week" && f.dc === 15 && N.freshest({ cards, own: [], a: "q", b: "y", now: 0 }) === null && N.freshest({ a: "x", b: "y", now: 0 }) === null, "older with the days; none for another pair");
t(N.freshest({ cards: [cards[0]], a: "x", b: "y", now: 400 * DAY }).dc === 30, "a year on, the hardest step");
t(same(N.withOwn([{ a: "x", b: "y", at: 1 }, { a: "x", b: "z", at: 2 }], "y", "x", 9), [{ a: "x", b: "z", at: 2 }, { a: "y", b: "x", at: 9 }]) && same(N.withOwn([], "x", "x", 1), []) && same(N.withOwn([], "", "x", 1), []), "a journey finished: the latest for each pair");

// Ships' papers.
t(same(L.paperNeed("captain"), { fee: 200, skill: "pilot", dc: 15, days: 1 }) && L.paperNeed("captain", { expedited: true }).fee === 500 && same(L.paperNeed("operating"), { fee: 1000, skill: "knowledgeBureaucracy", dc: 10, days: 1 }) && L.paperNeed("operating", { expedited: true }).fee === 1000, "the captain's licence and the operating licence");
t(same(L.missingFor("captain", {}), []) && same(L.missingFor("operating", {}), ["captain"]) && same(L.missingFor("arms", { captain: true }), ["operating"]) && same(L.missingFor("arms", { captain: true, operating: true }), []), "what must be held first");
const T = { licensed: { fee: 0.05, dc: 10, days: 1 }, restricted: { fee: 0.1, dc: 15, days: 2 }, military: { fee: 0.2, dc: 20, days: 5 }, illegal: { fee: 0.5, dc: 25, days: 10 } };
const guns = [{ id: "a", name: "Laser", cost: 1000, availability: "Licensed" }, { id: "b", name: "Turbolaser", cost: 5000, availability: "Military", quantity: 2 }, { id: "c", name: "Tractor", cost: 300, availability: "" }];
const needs = L.weaponNeeds(guns, T);
t(same(needs, [{ id: "a", name: "Laser", fee: 50, dc: 10, days: 1 }, { id: "b", name: "Turbolaser", fee: 2000, dc: 20, days: 5 }]) && !L.weaponNeeds([guns[2]], T).length, "the arms permit: each weapon by its own availability, the unrated none");
t(same(L.paperNeed("arms", { weapon: needs[1] }), { fee: 2000, skill: "knowledgeBureaucracy", dc: 20, days: 5 }) && L.paperNeed("arms") === null, "one application a weapon");
let permit = L.withWeapon(null, "a", L.applied(12, needs[0], 100)); permit = L.withWeapon(permit, "b", L.applied(12, needs[1], 100));
t(same(L.armsStates(permit, needs, 100).map(x => x.state), ["coming", "refused"]) && same(L.armsStates(permit, needs, 100 + DAY).map(x => x.state), ["held", "refused"]) && same(L.armsStates(permit, needs, 100 + 5 * DAY).map(x => x.state), ["held", "none"]), "each weapon's own result and wait");
t(same(L.armsStates(null, needs, 0).map(x => x.state), ["none", "none"]) && same(L.armsStates({ w: { a: { forged: 9 } } }, needs, 0).map(x => x.state), ["forged", "none"]) && same(Object.keys(L.withWeapon({ w: { a: 1 } }, "b", 2).w), ["a", "b"]), "a weapon fitted since is not on it");
t(L.ratingOfWords("Restricted, Rare") === "restricted" && L.ratingOfWords("Common") === "" && L.ratingOfWords(undefined) === "", "a rating read off the availability");
t(same(L.inspection([{ name: "Hyperdrive", out: true }, { name: "Cloak", availability: "Illegal" }, { name: "Laser", availability: "Licensed" }]), [{ why: "out", names: ["Hyperdrive"] }, { why: "illegal", names: ["Cloak"] }]) && !L.inspection([{ name: "Laser" }]).length, "inspection, as far as the sheet shows");
t(same(L.inspection([], undefined, { podsOut: 3 }), [{ why: "pods", names: ["3"] }]) && !L.inspection([], undefined, { podsOut: 3, military: true }).length, "escape pods taken out fail a civilian craft's inspection");
const ok = L.applied(17, { dc: 15, days: 1 }, 100), no = L.applied(14, { dc: 15, days: 1 }, 100);
t(L.paperState(ok, 100) === "coming" && L.paperState(ok, 100 + DAY) === "held" && L.paperState(no, 100) === "refused" && L.paperState(no, 100 + DAY) === "none" && L.paperState(null, 0) === "none" && L.paperState({}, 0) === "none", "applied for: on its way, then held; refused, then free to try again");
t(L.paperState({ forged: 0 }, 0) === "forged" && L.paperState({ forged: 23, due: no.due }, 100) === "forged" && L.paperState({ held: true }, 0) === "held" && L.shown({ forged: 12 }, 0) && L.shown(ok, 100 + DAY) && !L.shown(ok, 100) && !L.shown(null, 0), "forged or held it can be shown");

// A route of the party's own charting sells for what the GM says, not for a share of a cost.
globalThis.game = { settings: { get: () => 50 } };
const Sell = await import(pathToFileURL(path.join(sys, "module/selling.mjs"))), charted = worth => ({ type: "equipment", system: { cost: 0, quantity: 1 }, flags: { "saga-edition": { nav: { source: "mapped", worth } } } });
t(!Sell.sellable(charted(0)) && !Sell.sellable(charted(undefined)) && Sell.sellable(charted(800)) && Sell.saleOf(charted(800)) === 800 && Sell.saleOf(charted(0)) === 0, "a charted route: not for sale until the GM gives it a worth, then for exactly that");
const bought = { type: "equipment", system: { cost: 150, quantity: 1 }, flags: { "saga-edition": { nav: { source: "port" } } } };
t(Sell.sellable(bought) && Sell.saleOf(bought) === 75 && Sell.chartedWorth(bought) === 0, "a bought card sells as any gear does");

// The words.
const lang = JSON.parse(read("lang/en.json")).SAGA, word = (root, k) => k.split(".").reduce((x, y) => x?.[y], root);
for ( const [f, fn, root] of [["module/navdata.mjs", "N", lang.Nav], ["module/navdata.mjs", "G", lang.Galaxy], ["module/ship-licences.mjs", "P", lang.Papers]] ) {
  const src = read(f);
  for ( const [, k] of src.matchAll(new RegExp(`\\b${fn}\\("([\\w.]+)"`, "g")) ) t(typeof word(root, k) === "string", `${fn} words ${k}`);
  for ( const [, k] of src.matchAll(new RegExp(`\\b${fn}\\(\`([\\w.]+)\\.\\$\\{`, "g")) ) t(typeof word(root, k) === "object", `${fn} words ${k}.*`);
}
for ( const k of ["port", "guild", "bribe", "own"] ) t(typeof lang.Nav.source[k] === "string", `source ${k}`);
for ( const k of ["captain", "operating", "arms"] ) t(typeof lang.Papers.kind[k] === "string" && typeof lang.Papers.what[k] === "string", `paper ${k}`);
for ( const k of ["none", "coming", "refused", "held", "forged"] ) t(typeof lang.Papers.state[k] === "string", `state ${k}`);
t(typeof lang.Galaxy.plot.notYourData === "string" && typeof lang.Galaxy.field.lanes === "string" && typeof lang.Shop.credits === "string" && typeof lang.Clock.dayOne === "string", "the words it borrows");
console.log(`${pass} pass ${fail} fail`);
process.exit(fail ? 1 : 0);
