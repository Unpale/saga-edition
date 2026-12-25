// What a hazard does beyond its damage: creatures of a kind, the lines that come about, the ways it can come; and that the pack's data landed.
import fs from "node:fs"; import path from "node:path";
const sys = process.argv[2] ?? "."; let bad = 0, n = 0; const t = (c, m) => { n++; if (!c) { bad++; console.log("FAIL", m); } };
const src = f => fs.readFileSync(path.join(sys, "module", f), "utf8");
const load = (code, head = "") => import("data:text/javascript," + encodeURIComponent(head + code.replace(/^import .*$/gm, "")));
globalThis.CONFIG = {}; globalThis.Hooks = { on() {} };
const SAGA = "const SAGA = { sizes: { fine: 1, diminutive: 1, tiny: 1, small: 1, medium: 1, large: 1, huge: 1, gargantuan: 1, colossal: 1 }, conditionTrack: [0, 1, 2, 3, 4, 5] }; const areaOutcome = () => ({}), shareOf = x => x, turnedAway = () => null;";
const H = await load(src("hazards.mjs"), SAGA);
const base = { attack: 10, defense: "reflex", damage: "2d6", steps: -1 }, T = (o = {}) => ({ defenses: { reflex: 15 }, ...o });
// by how much
let j = H.judgeHazard(base, T(), { natural: 10, total: 20 }, 8);
t(j.hit && j.by === 5 && j.amount === 8, "a hit says by how much");
t(H.judgeHazard(base, T(), { natural: 4, total: 14 }, 8).by === null, "a miss has no margin");
// creatures of a kind
const human = { ...base, versus: [{ species: "Human", attack: -5 }] };
j = H.judgeHazard(human, T({ species: ["human"] }), { natural: 9, total: 19 }, 8);
t(!j.hit && j.total === 14, "-5 against a Human");
t(H.judgeHazard(human, T({ species: ["Wookiee"] }), { natural: 9, total: 19 }, 8).hit, "not against another");
t(H.judgeHazard({ ...base, versus: [{ species: "Twi'lek", immune: true }] }, T({ species: ["Twi'lek"] }), { natural: 20, total: 30 }, 8).spared, "left alone");
t(H.judgeHazard({ ...base, versus: [{ sense: "darkvision", immune: true }] }, T({ rules: new Set(["darkvision"]) }), null, 0).immune, "a sense, had as a rule");
t(H.judgeHazard({ ...base, versus: [{ status: "unconscious", sure: true }] }, T({ statuses: new Set(["unconscious"]) }), { natural: 1, total: 2 }, 8).hit, "hit without a roll");
t(H.versusFor({ versus: [{ sizeUnder: "colossal", attack: -20 }] }, { size: "huge" }).attack === -20 && H.versusFor({ versus: [{ sizeUnder: "colossal", attack: -20 }] }, { size: "colossal" }).attack === 0, "smaller than a size");
t(H.versusFor({ versus: [{ armored: true, attack: 5 }] }, { armored: true }).attack === 5 && H.versusFor({ versus: [{ armored: true, attack: 5 }] }, {}).attack === 0, "in armor");
t(H.versusFor({ versus: [{}] }, {}).attack === 0 && H.versusFor({}, { attackMore: 5 }).attack === 5, "an empty line counts for nobody; what it left on the creature counts");
// worn against heat and cold; Evasion where it says so
j = H.judgeHazard({ ...base, defense: "fortitude", kinds: ["cold"] }, { defenses: { fortitude: 12 }, rules: new Set(["halvesTemperature"]) }, { natural: 10, total: 20 }, 9);
t(j.hit && j.amount === 4 && j.steps === 0, "tempered: half and no step");
t(H.judgeHazard({ ...base, defense: "fortitude", kinds: ["heat"], halfOnMiss: true }, { defenses: { fortitude: 30 }, rules: new Set(["halvesTemperature"]) }, { natural: 10, total: 20 }, 9).amount === 0, "tempered: nothing on a miss");
t(H.judgeHazard({ ...base, evasion: true }, T({ evasion: true }), { natural: 10, total: 20 }, 9).amount === 4 && H.judgeHazard({ ...base, evasion: true }, T(), { natural: 10, total: 20 }, 9).amount === 9, "Evasion halves where the hazard says");
// the lines that come about
const h = { riders: [{ on: "margin", margin: 5, label: "a" }, { on: "miss", label: "b" }, { on: "always", label: "c" }, { on: "bottom", label: "d" }, { on: "bottom", margin: 1, label: "e" }, { on: "zero", label: "f" }, { on: "hits", margin: 3, label: "g" }, { on: "hit", sizeUnder: "small", label: "h" }, { on: "damaged", label: "i" }] };
const names = (r, s) => H.ridersFor(h, r, s).map(x => x.label).join("");
t(names({ hit: true, by: 5, amount: 3 }, { condition: 0, hp: 10 }) === "aci", "by 5: the margin line, the always line, the damaged line");
t(names({ hit: true, by: 4, amount: 0 }, { condition: 0, hp: 10 }) === "c", "by 4: not the margin line");
t(names({ hit: false, by: null, amount: 0 }, {}) === "bc", "a miss");
t(names({ hit: true, by: 0, amount: 0 }, { condition: 5 }) === "cde" && names({ hit: true, by: 0, amount: 0 }, { condition: 4 }) === "ce", "the bottom, and one step short of it");
t(names({ hit: true, by: 0, amount: 4 }, { hp: 0 }) === "cfi", "no hit points left");
t(names({ hit: true, by: 0, amount: 0 }, { hits: 2 }) === "cg" && names({ hit: true, by: 0, amount: 0 }, { hits: 3 }) === "c", "its third hit");
t(names({ hit: true, by: 0, amount: 0 }, { size: "tiny" }) === "ch", "only the small");
t(H.ridersFor(h, { immune: true }).length === 0, "nothing for the immune");
// the ways it can come
t(H.variantOf({ attack: 4, damage: "2d10" }, { attack: 5, more: "1d10" }).damage === "2d10 + 1d10" && H.variantOf({ attack: 4, damage: "2d10" }, { attack: 5 }).attack === 9, "hostile crowd");
t(H.variantOf({ attack: 4, damage: "2d10" }, { attack: -5, more: "-1d10" }).damage === "2d10 - 1d10", "helpful crowd");
t(H.variantOf({ attack: 4, damage: "2d10" }, { damage: "2d10", times: 2 }).damage === "4d20" || H.variantOf({ attack: 4, damage: "2d10" }, { damage: "2d10", times: 2 }).damage === "4d10", "times two");
t(H.variantOf({ attack: 2, damage: "4d6" }, null, 3).damage === "4d6 + 3" && H.variantOf({ attack: 2, damage: "4d6" }, null, -1).damage === "4d6 - 1", "a number added");
t(H.variantOf({ attack: 2, damage: "4d6" }, { sure: true }).attack === null && H.variantOf({ attack: null, damage: "1d6" }, { attack: 3 }).attack === null, "no attack roll this way; none to change");
t(H.variantOf({ attack: 2, damage: "4d6" }, { damageType: "ion", ignoresSR: true }).damageType === "ion", "its damage type");
t(H.whenBack({ attack: 7, againAttackPer: 1 }, 0).attack === 8 && H.whenBack({ attack: 7, againAttackPer: 1 }, 2).attack === 10 && H.whenBack({ attack: 7, againAttackPer: 1 }, -1).attack === 7 && H.whenBack({ attack: 7 }, 3).attack === 7, "worse each time it is back");
// the pack: every line of words that is left has its reason (the generator's own check), and the fields hold what the model allows
const dir = path.join(sys, "packs/_source"), on = ["hit", "miss", "margin", "always", "damaged", "bottom", "zero", "hits", "said"], statuses = ["immobilized", "grabbed", "pinned", "concealed", "blind", "unconscious", "prone"];
let riders = 0;
for ( const pack of ["hazards", "mines", "abilities"] ) for ( const f of fs.readdirSync(path.join(dir, pack)) ) {
  const d = JSON.parse(fs.readFileSync(path.join(dir, pack, f), "utf8")); if ( d.type !== "hazard" ) continue;
  for ( const r of (d.system.riders ?? []) ) { riders++; t(on.includes(r.on) && r.steps <= 0 && r.statuses.every(s => statuses.includes(s)), `${f}: a rider the model allows`); }
  for ( const name of [d.system.then, d.system.setsHazard, ...(d.system.riders ?? []).map(r => r.setsHazard)].filter(Boolean) )
    t(fs.readdirSync(path.join(dir, "hazards")).some(g => JSON.parse(fs.readFileSync(path.join(dir, "hazards", g), "utf8")).name === name), `${f}: "${name}" is a hazard in the pack`);
}
t(riders > 40, "riders in the pack");
for ( const f of ["snowtrooper-armor", "sandtrooper-armor"] ) { const d = JSON.parse(fs.readFileSync(path.join(dir, "armor", `${f}.json`), "utf8")); t(d.system.immune.length === 1 && d.system.cost === 18000, f); }
// Round 9, Z: those aboard, dice by squares moved, dice that grow, sealed armor, a death no Force Point stops, ground that costs and flows.
t(JSON.stringify(H.aboardShare({ aboard: "full", aboardLess: true }, { hit: true, amount: 40 }, { threshold: 25, covered: true })) === '{"amount":15,"less":25}', "aboard: less by the threshold");
t(H.aboardShare({ aboard: "full", aboardLess: true }, { hit: true, amount: 40 }, { threshold: 25, covered: false }).amount === 40, "aboard: no cover, all of it");
t(H.aboardShare({ aboard: "full", aboardLess: true }, { hit: false, amount: 10 }, { threshold: 25 }).amount === 0, "aboard: never under nothing");
t(H.aboardShare({ aboard: "half" }, { hit: true, amount: 27 }).amount === 13 && H.aboardShare({ aboard: "half" }, { hit: false, amount: 13 }).amount === 0, "aboard: half on a hit, none on a miss");
t(H.aboardShare({ aboard: "" }, { hit: true, amount: 27 }).amount === 0, "aboard: not said, nothing");
t(H.variantOf({ attack: 15, damage: "(2d10) * 2" }, { perMoved: 1 }, 0, 3).damage === "(5d10) * 2" && H.variantOf({ attack: 15, damage: "(2d10) * 2" }, { perMoved: 1 }, 0, 0).damage === "", "a die for each square moved, nothing to one that stayed");
{ const vac = { versus: [{ status: "unconscious", sure: true, growDice: 1, killsAtThreshold: true }] };
  const out = H.versusFor(vac, { statuses: ["unconscious"] }), awake = H.versusFor(vac, { statuses: [] });
  t(out.sure && out.growDice === 1 && out.killsAtThreshold && !awake.sure && !awake.growDice, "dice that grow on the unconscious only");
  t(H.moreDice("1d6", 2) === "3d6", "the third round: 3d6"); }
{ const leech = { attack: 4, defense: "reflex", ignoresEquipment: true, sealedCounts: true }, d = { defenses: { reflex: { total: 20, armor: 6 } } };
  t(H.defenseAgainst(leech, d) === 14 && H.defenseAgainst(leech, { ...d, sealed: true }) === 20 && H.defenseAgainst({ ...leech, sealedCounts: false }, { ...d, sealed: true }) === 14, "sealed armor still counts"); }
t(H.ridersFor({ riders: [{ on: "said", label: "swallowed" }] }, { hit: true, by: 20, amount: 5 }, { condition: 5, hp: 0 }).length === 0, "what the GM says never comes by itself");
{ const G = await load(src("ground.mjs"), "const relay = () => {}, onRelay = () => {};");
  const belt = { rough: false, with: 0.5, against: 2, flow: 0 }, wire = { rough: true, with: 0, against: 0, flow: null };
  t(G.groundCost(1, 1, belt, { dx: 1, dy: 0 }) === 0.5 && G.groundCost(1, 1, belt, { dx: -1, dy: 0 }) === 2 && G.groundCost(1, 1, belt, { dx: 0, dy: 1 }) === 1, "a belt: half with it, twice against it, plain across");
  t(G.groundCost(1, 1, { ...belt, flow: 270 }, { dx: 0, dy: -1 }) === 0.5 && G.groundCost(1, 1, { ...belt, flow: "" }, { dx: 1, dy: 0 }) === 1, "north is up; no flow, no price");
  t(G.groundCost(1, 1, wire, { dx: 1, dy: 0 }) === 2 && G.groundCost(2, 1, wire, null) === 2 && G.groundCost(1, 1, wire, null, true) === 1, "wire: twice, once only, nothing to the sure-footed");
  t(JSON.stringify([0, 90, 180, 270].map(G.flowStep)) === "[[1,0],[0,1],[-1,0],[0,-1]]", "the step of a flow"); }
{ const read = f => JSON.parse(fs.readFileSync(path.join(dir, "hazards", f + ".json"), "utf8")).system;
  t(read("conveyor-belt").flowWith === 0.5 && read("conveyor-belt").flowAgainst === 2 && read("wind-tunnel").flowAgainst === 2 && read("razor-wire").rough && read("whirlpool").rough, "ground in the pack");
  t(read("collision-huge").aboard === "full" && read("collision-huge").aboardLess && read("solar-wind").aboard === "half" && read("collision-colossal-frigate").area === "square", "aboard in the pack");
  t(read("vongspawn").riders.some(r => r.kills && r.final) && read("vacuum").versus.some(v => v.growDice === 1 && v.killsAtThreshold) && read("leeches").sealedCounts && read("kryotin").carries.includes("trackDoublesWill"), "the singles in the pack");
  t(read("quicksand").skills.some(s => s.use === "endurance-hold-breath") && read("undertow").skills.some(s => s.use === "endurance-hold-breath") && read("damaging-environment-heavy").variants.some(v => v.perMoved === 1), "breath and dust in the pack"); }
console.log(`${n - bad} pass ${bad} fail`); process.exit(bad ? 1 : 0);
