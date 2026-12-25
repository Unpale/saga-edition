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
// Point-blank range of the weapon in hand (round 3): a station's weapons first, then ranged weapons held, then reach.
eq("point-blank by the weapon", [T.pointBlankFrom({ ranged: [[20, 40, 60, 80]], reach: 1 }), T.pointBlankFrom({ ranged: [[20, 40, 60, 80], [30, 60, 150, 300]], reach: 1 }), T.pointBlankFrom({ ranged: [], reach: 2 }), T.pointBlankFrom({ station: [[150, 300, 750, 1500]], ranged: [[20, 40, 60, 80]], reach: 1 }), T.pointBlankFrom({ station: [null], ranged: [null], reach: 1 }), T.pointBlankFrom({})], [20, 30, 2, 150, 1, null]);
{ const ev = d => ({ keys: new Set(["foeProvokesAlly"]), when: [], distance: d, pointBlank: 20 }), def = { trigger: "foeProvokesAlly", triggerPointBlank: true };
  eq("set off only within it", [T.setsOff(def, ev(15)), T.setsOff(def, ev(20)), T.setsOff(def, ev(25)), T.setsOff(def, ev(null)), T.setsOff(def, { ...ev(5), pointBlank: undefined }), T.setsOff({ trigger: "foeProvokesAlly" }, ev(25))], [true, true, false, false, false, true]); }
{ const R = await load("range.mjs"), Tr = await load("traits.mjs"), { SAGA } = await load("config.mjs");
  eq("read from the weapon's own bands", [R.rangeLimits({ range: "pistol" }, SAGA.weaponRanges)?.[0], R.rangeLimits({ range: "rifle" }, SAGA.weaponRanges)?.[0], Tr.bandsOf({ pointBlankMore: 5 }, R.rangeLimits({ range: "rifle" }, SAGA.weaponRanges))[0], R.rangeLimits({ ranges: "6/8/10/12" }, SAGA.weaponRanges)[0]], [20, 30, 35, 6]); }
// A ship's weapon: its bands at character and at starship scale, the band a distance falls in, and what the window opens on.
{ const Vh = await load("vehicle.mjs"), Gn = await load("gunnery.mjs");
  const at = (range, scale, d) => Vh.rangeBand(d, Vh.weaponRanges({ range }, scale));
  eq("starship bands", [Vh.weaponRanges({ range: "laserCannon" }, "starship"), Vh.weaponRanges({ range: "turbolaser" }, "starship"), Vh.weaponRanges({ range: "ionCannon" }, "starship"), Vh.weaponRanges({ range: "missile" }, "starship")], [[1, 2, 5, 10], [4, 8, 20, 40], [2, 4, 10, 20], [3, 6, 15, 30]]);
  eq("character bands", [Vh.weaponRanges({ range: "laserCannon" }, "character"), Vh.weaponRanges({ range: "turbolaser" }, "character")], [[150, 300, 750, 1500], [600, 1200, 3000, 6000]]);
  eq("a weapon's own numbers stand", [Vh.weaponRanges({ range: "laserCannon", rangesStarship: "2/4/8/16" }, "starship"), Vh.weaponRanges({ range: "laserCannon", rangesStarship: "2/4/8/16" }, "character")[0]], [[2, 4, 8, 16], 150]);
  eq("the band at each edge (turbolaser, starship)", [4, 5, 8, 9, 20, 21, 40, 41].map(d => at("turbolaser", "starship", d)), [0, 1, 1, 2, 2, 3, 3, -1]);
  eq("the band at each edge (laser cannon, both scales)", [[1, 2, 3, 6, 11].map(d => at("laserCannon", "starship", d)), [150, 151, 301, 751, 1501].map(d => at("laserCannon", "character", d))], [[0, 1, 2, 3, -1], [0, 1, 2, 3, -1]]);
  eq("beyond every band the window opens on long", [Gn.bandShown(-1), Gn.bandShown(0), Gn.bandShown(2), Gn.bandShown(null)], [3, 0, 2, null]);
  eq("aboard a starship only the station counts", [T.aboardStarship({ system: { scale: "starship" } }), T.aboardStarship({ system: { scale: "character" } }), T.aboardStarship(null), T.pointBlankFrom({ station: [[4, 8, 20, 40]] }), T.pointBlankFrom({ station: [] })], [true, false, false, 4, null]); }
// Far Shot and Great Shot with a ship's weapon; the group and the proficiency a ship's weapon asks for; what its attack is made of.
{ const Vh = await load("vehicle.mjs"), Gn = await load("gunnery.mjs"), { SAGA } = await load("config.mjs"), c = (b, o) => { const r = Gn.rangeCounted(b, o); return [r.near, r.paid]; };
  eq("Far Shot: the penalty of a nearer band, the band unchanged", [0, 1, 2, 3].map(b => c(b, { far: 1 })), [[0, 0], [1, 0], [2, 1], [3, 2]]);
  eq("Great Shot: a nearer band for bonuses and penalties", [0, 1, 2, 3].map(b => c(b, { great: true })), [[0, 0], [0, 0], [1, 1], [2, 2]]);
  eq("both stack: the band by Great Shot, a step more off the penalty by Far Shot", [0, 1, 2, 3].map(b => c(b, { great: true, far: 1 })), [[0, 0], [0, 0], [1, 0], [2, 1]]);
  eq("a missile coming round again: Great Shot alone", [2, 3].map(b => c(b, { great: true, far: 0 })), [[1, 1], [2, 2]]);
  eq("neither", [c(2, {}), c(null, {}), c(-1, { far: 1 })], [[2, 2], [0, 0], [0, 0]]);
  eq("every ship's weapon is a heavy weapon", [Vh.weaponGroupOf({ group: "" }), Vh.weaponGroupOf({}), Vh.weaponGroupOf({ group: " Heavy Weapons " }), Vh.weaponGroupOf({ group: "Exotic" })], ["Heavy Weapons", "Heavy Weapons", "Heavy Weapons", "Exotic"]);
  globalThis.CONFIG.SAGA = SAGA; const at = o => { try { return Vh.vehicleAttack({ bab: 4, int: 3, ...o }).total; } catch (e) { return String(e.message).slice(0, 40); } };
  eq("a ship weapon's attack", [at({}), at({ proficient: false }), at({ pilotWeapon: true, trainedPilot: true }), at({ pilotWeapon: true, trainedPilot: false }), at({ pilotWeapon: false, trainedPilot: true }), at({ proficient: false, pilotWeapon: true, trainedPilot: true })], [7, 2, 9, 7, 7, 4]); }
// Round 5: one press. What goes on with another effect of its item, and what a check of the item's own brings at once.
{ const Ef = await load("effects.mjs");
  eq("goes along: with any effect, or only with the one it names", [Ef.goesAlong({ alongside: true, applies: "target" }, { label: "X" }), Ef.goesAlong({ alongside: true, applies: "allies", alongsideOf: "Directed Attack" }, { label: "Directed Attack" }), Ef.goesAlong({ alongside: true, applies: "allies", alongsideOf: "Directed Attack" }, { label: "Strength in Numbers" }), Ef.goesAlong({ alongside: false, applies: "self" }, {}), Ef.goesAlong({ alongside: true, applies: "squad" }, {}), Ef.goesAlong({ alongside: true, applies: "self", alongsideOf: " paired maul " }, { label: "Paired Maul" })], [true, true, false, false, false, true]);
  const item = { system: { grantsUses: ["persuasion-x"] } }, own = { trigger: "useSuccess", triggerTags: ["persuasion-x"] };
  eq("done at once after the item's own check", [T.straightOn(item, { ...own, grants: "attack" }), T.straightOn(item, { ...own, grants: "move", action: "free" }), T.straightOn(item, { ...own, asks: true }), T.straightOn(item, { ...own, cost: "forcePoint" }), T.straightOn(item, { ...own, action: "swift" }), T.straightOn(item, { trigger: "useSuccess", triggerTags: ["persuasion-intimidate"], grants: "attack" }), T.straightOn(item, { trigger: "damage", grants: "attack" })], [true, true, false, false, false, false, false]); }
// A result that is kept (Force Haze): it must equal or beat the defense it is later set against.
{ const Ef = await load("effects.mjs"); eq("a kept result against a defense", [Ef.heldBeats(22, 14), Ef.heldBeats(22, 22), Ef.heldBeats(22, 24), Ef.heldBeats(undefined, 10), Ef.heldBeats(22, null)], [true, true, false, false, false]);
  const item = { id: "i1" }, eff = (it, on = true) => ({ active: on, flags: { "saga-edition": { heldResult: { item: it, total: 22 } } } });
  eq("the result held for an item", [!!Ef.heldResult({ effects: [eff("i1")] }, item), !!Ef.heldResult({ effects: [eff("i2")] }, item), !!Ef.heldResult({ effects: [eff("i1", false)] }, item), !!Ef.heldResult({ effects: [] }, item)], [true, false, false, false]); }
console.log(bad ? `${bad} of ${n} failed` : `${n} pass 0 fail`); if ( bad ) process.exitCode = 1;
