// Immunities: what turns what away.   node tools/tests/imm.mjs <system folder>
import { pathToFileURL } from "node:url"; import path from "node:path";
globalThis.foundry = { utils: {}, data: { fields: {} }, abstract: {}, applications: { api: { ApplicationV2: class {} } } }; globalThis.Hooks = { on() {}, once() {} };
const at = file => import(pathToFileURL(path.join(process.argv[2], file)));
const m = await at("module/immunity.mjs"), hz = await at("module/hazards.mjs"), dmg = await at("module/damage.mjs");
let bad = 0, n = 0; const eq = (name, got, want) => { n++; if ( JSON.stringify(got) !== JSON.stringify(want) ) { bad++; console.log("FAIL", name, JSON.stringify(got), "wanted", JSON.stringify(want)); } };
const keys = list => list.map(e => e.key).join(" ");
const has = (list, kinds, grade) => !!m.immuneTo(list, kinds, grade);

const droid = m.immunitiesOf({ droid: true });
eq("a droid's", keys(droid), "poison disease radiation atmosphereNoncorrosive vacuum mindAffecting fear stun");
eq("droid: toxic air and vacuum, not corrosive air", [has(droid, ["atmosphere", "poison", "inhaled"]), has(droid, ["atmosphere", "contact", "vacuum"]), has(droid, ["acid", "atmosphere", "contact"])], [true, true, false]);
const mask = m.immunitiesOf({ sources: [{ name: "Breath Mask", keys: ["inhaledPoison"] }] });
eq("breath mask: inhaled poison only", [has(mask, ["poison", "inhaled"]), has(mask, ["poison", "contact"]), has(mask, ["atmosphere", "contact", "vacuum"]), has(mask, ["atmosphere", "contact", "poison", "inhaled"])], [true, false, false, true]);
eq("where it comes from", [mask[0].from, mask[0].own], ["Breath Mask", false]);
const suit = m.immunitiesOf({ sources: [{ name: "Space Suit", keys: ["atmosphere", "inhaledPoison", "vacuum"] }] });
eq("space suit: any atmosphere, corrosive too", [has(suit, ["acid", "atmosphere"]), has(suit, ["vacuum"]), has(suit, ["radiation"])], [true, true, false]);
const bio = m.immunitiesOf({ sources: [{ name: "Biohazard Suit", keys: ["catchingDisease"] }] });
eq("disease by breath or touch, not another", [has(bio, ["disease", "contact"]), has(bio, ["disease", "inhaled"]), has(bio, ["disease"]), has(bio, ["disease", "ingested"])], [true, true, false, false]);
const gizka = m.immunitiesOf({ own: [{ kind: "radiation", upTo: 3, note: "" }] });
eq("up to a strength", [has(gizka, ["radiation"], 1), has(gizka, ["radiation"], 3), has(gizka, ["radiation"], 4), has(gizka, ["radiation"], null)], [true, true, false, true]);
eq("own entries are marked", [gizka[0].own, gizka[0].upTo], [true, 3]);
const vong = m.immunitiesOf({ sources: [{ name: "Yuuzhan Vong", keys: ["forceWill"] }] });
eq("the Force against Will only", [has(vong, ["forcePower", "willDefense"]), has(vong, ["useTheForce", "willDefense"]), has(vong, ["forcePower", "reflexDefense"]), has(vong, ["persuasion", "willDefense"])], [true, true, false, false]);
const beast = m.immunitiesOf({ own: [{ kind: "mindAffectingPower" }, { kind: "senseSurroundings" }] });
eq("mind-affecting powers, not every mind-affecting effect", [has(beast, ["forcePower", "mindAffecting", "willDefense"]), has(beast, ["mindAffecting"]), has(beast, ["senseSurroundings"]), has(beast, ["senseForce"])], [true, false, true, false]);
eq("nothing of no kind", has(droid, []), false);
eq("the same from two sources is named once", keys(m.immunitiesOf({ droid: true, sources: [{ name: "X", keys: ["poison", "cold"] }] })), "poison disease radiation atmosphereNoncorrosive vacuum mindAffecting fear stun cold");
eq("an unknown key is dropped", keys(m.immunitiesOf({ sources: [{ name: "X", keys: ["nonsense"] }], own: [{ kind: "nope" }] })), "");

// A hazard is turned away by the kinds it is.
const H = { attack: 5, defense: "fortitude", kinds: ["radiation"], grade: 4, steps: -1 };
const T = list => ({ defenses: { fortitude: { total: 10 } }, immune: list });
eq("hazard: immune", hz.judgeHazard({ ...H, grade: 3 }, T(gizka), { natural: 15, total: 20 }, 12).immune, true);
eq("hazard: too strong for the immunity", [hz.judgeHazard(H, T(gizka), { natural: 15, total: 20 }, 12).immune, hz.judgeHazard(H, T(gizka), { natural: 15, total: 20 }, 12).amount], [false, 12]);
eq("hazard: names the immunity", hz.judgeHazard({ ...H, grade: 1 }, T(gizka), null, 5).entry?.key, "radiation");
eq("hazard of no kind touches everyone", hz.judgeHazard({ ...H, kinds: [] }, T(droid), { natural: 15, total: 20 }, 12).immune, false);
eq("hazard for the living only: still by being a droid", hz.judgeHazard({ ...H, kinds: [], livingOnly: true }, { ...T([]), droid: true }, null, 5).immune, true);

// Stun damage.
const hit = o => dmg.resolveDamage({ amount: 20, hp: 30, threshold: 15, condition: 0, kind: "stun", ...o }).outcome;
eq("stun: the immune take nothing, droid or not", [hit({ immune: true }), hit({ droid: true }), hit({}) === "immune"], ["immune", "immune", false]);
console.log(bad ? `${bad} of ${n} failed` : `${n} passed`); process.exit(bad ? 1 : 0);
