import { pathToFileURL } from "node:url"; import path from "node:path";
const sys = process.argv[2];
const R = await import(pathToFileURL(path.join(sys, "module/range.mjs")));
const A = await import(pathToFileURL(path.join(sys, "module/area.mjs")));
globalThis.CONFIG = { SAGA: { conditionTrack: [0, 1, 2, 3, 4, 5] } };
const D = await import(pathToFileURL(path.join(sys, "module/damage.mjs")));
let bad = 0; const eq = (m, got, want) => { if (JSON.stringify(got) !== JSON.stringify(want)) { bad++; console.log("FAIL", m, "| got", JSON.stringify(got), "| want", JSON.stringify(want)); } };
const T = { pistol: [20, 40, 60, 80], rifle: [30, 60, 150, 300], thrown: [6, 8, 10, 12] };
const pen = { pointBlank: 0, short: -2, medium: -5, long: -10 };
const band = (d, w, o = {}) => { const r = R.rangeBand(d, R.rangeLimits(w, T), { penalties: pen, ...o }); return `${r.band}:${r.penalty}`; };
eq("pistol point-blank", band(20, { range: "pistol" }), "pointBlank:0");
eq("pistol short", band(21, { range: "pistol" }), "short:-2");
eq("pistol medium", band(60, { range: "pistol" }), "medium:-5");
eq("pistol long", band(80, { range: "pistol" }), "long:-10");
eq("pistol beyond", band(81, { range: "pistol" }), "beyond:0");
eq("rifle medium", band(150, { range: "rifle" }), "medium:-5");
eq("accurate at short", band(35, { range: "rifle" }, { accuracy: "accurate" }), "short:0");
eq("accurate at medium", band(100, { range: "rifle" }, { accuracy: "accurate" }), "medium:-5");
eq("inaccurate at long", band(70, { range: "pistol" }, { accuracy: "inaccurate" }), "beyond:0");
eq("own ranges", band(9, { ranges: "6/8/10/12", range: "rifle" }), "medium:-5");
eq("thrown", band(7, { range: "thrown" }), "short:-2");
eq("stun within 6", band(6, { range: "rifle" }, { stunRange: 6 }), "pointBlank:0");
eq("stun past 6", band(7, { range: "rifle" }, { stunRange: 6 }), "beyond:0");
eq("no range set", R.rangeLimits({ range: "" }, T), null);
// cones
const G = 100; const sq = (x, y, n = 1) => ({ x: x * G, y: y * G, w: n * G, h: n * G }); const at = (x, y) => ({ x: x * G, y: y * G });
const count = area => A.areaSquares(area, G).length;
eq("cone east: first square", A.inCone(sq(0, 0), at(0, 0), 0, 6, G) && A.inCone(sq(0, -1), at(0, 0), 0, 6, G), true);
eq("cone east: not behind", A.inCone(sq(-1, 0), at(0, 0), 0, 6, G), false);
eq("cone east: reaches 6", A.inCone(sq(5, 0), at(0, 0), 0, 6, G) && !A.inCone(sq(6, 0), at(0, 0), 0, 6, G), true);
eq("cone east is symmetric", count({ kind: "cone", origin: at(10, 10), direction: 0, radius: 6 }), count({ kind: "cone", origin: at(10, 10), direction: 4, radius: 6 }));
eq("diagonal cone is a quarter of a 6-burst", count({ kind: "cone", origin: at(10, 10), direction: 1, radius: 6 }) * 4, count({ kind: "burst", centre: at(10, 10), radius: 6 }));
// a straight cone also takes the squares its two edges run through, so it holds a few more than a diagonal one
eq("cone sizes, straight and diagonal", [count({ kind: "cone", origin: at(10, 10), direction: 0, radius: 6 }), count({ kind: "cone", origin: at(10, 10), direction: 1, radius: 6 })], [28, 24]);
// The squares of the two cones the rules draw, a row at a time outward: a diagonal one from its corner, a straight one to either side.
const rows = (d, list) => list.map(y => Array.from({ length: 8 }, (_, x) => A.inCone(sq(x, y), at(0, 0), d, 6, G) ? "#" : ".").join(""));
eq("the diagonal cone as drawn", rows(1, [0, 1, 2, 3, 4, 5, 6]), ["######..", "#####...", "#####...", "####....", "###.....", "#.......", "........"]);
eq("the straight cone as drawn", rows(0, [0, 1, 2, 3, 4]), ["######..", ".####...", "..###...", "...#....", "........"]);
eq("and its other side", rows(0, [-1, -2, -3, -4, -5]), ["######..", ".####...", "..###...", "...#....", "........"]);
// From the corner of a space, swung round it: never back over the space, however it is pointed.
const own = sq(0, 0), ne = at(1, 0), way = (x, y, s = own) => A.coneWay(ne, { x: x * G, y: y * G }, s, G);
eq("a cone follows the pointer", [way(9, 0), way(9, -8), way(1, -9), way(9, 8)], [0, 7, 6, 1]);
eq("not over the space it comes out of", [way(-9, 9), way(-8, 8.5)].map(d => A.inCone(own, ne, d, 6, G)), [false, false]);
eq("anywhere from a corner on its own", way(-8, 8, null), 3);
// splash
eq("splash 1: all eight neighbours", count({ kind: "splash", primarySpace: sq(5, 5), radius: 1 }), 9);
eq("splash 2", count({ kind: "splash", primarySpace: sq(5, 5), radius: 2 }), 21);
eq("splashes as drawn", [3, 4].map(r => count({ kind: "splash", primarySpace: sq(5, 5), radius: r })), [37, 61]);
eq("splash 1 round a large target", count({ kind: "splash", primarySpace: sq(5, 5, 2), radius: 1 }), 16);
eq("burst counts", [1, 2, 3, 4].map(r => count({ kind: "burst", centre: at(10, 10), radius: r })), [4, 12, 24, 44]);
// stun and ion
const dmg = o => { const r = D.resolveDamage({ hp: 40, threshold: 20, condition: 0, ...o }); return `${r.hp}/${r.condition}/${r.outcome}`; };
eq("stun: half off hit points", dmg({ amount: 16, kind: "stun" }), "32/0/");
eq("stun over the threshold: 2 steps", dmg({ amount: 22, kind: "stun" }), "29/2/");
eq("stun to 0: unconscious, not dead", dmg({ amount: 90, kind: "stun" }), "0/5/stunned");
eq("stun on a droid", dmg({ amount: 90, kind: "stun", droid: true }), "40/0/immune");
eq("ion on a creature: half and no more", dmg({ amount: 30, kind: "ion" }), "25/0/");
eq("ion on a droid over the threshold", dmg({ amount: 30, kind: "ion", droid: true }), "25/2/");
eq("ion on a droid to 0", dmg({ amount: 90, kind: "ion", droid: true }), "0/5/disabled");
eq("normal damage unchanged", dmg({ amount: 22 }), "18/1/");
console.log(bad ? `range, area and stun tests: ${bad} FAILED` : "range, area and stun tests passed");
{
  const order = ["fine", "diminutive", "tiny", "small", "medium", "large", "huge", "gargantuan", "colossal"];
  const h = (w, c) => R.weaponHandling(w, c, order);
  let b2 = 0; const t = (m, got, want) => { if (got !== want) { b2++; console.log("FAIL", m, got, want); } };
  t("human, blaster pistol", h("small", "medium"), "light");
  t("human, heavy blaster pistol", h("medium", "medium"), "oneHanded");
  t("human, light repeating blaster", h("large", "medium"), "twoHanded");
  t("ewok, blaster cannon", h("large", "small"), "tooLarge");
  t("ewok, blaster pistol", h("small", "small"), "oneHanded");
  t("no size set", h("", "medium"), "");
  console.log(b2 ? "weapon size tests FAILED" : "weapon size tests passed");
}
{
  // damage reduction and the damage types that get past it
  let b3 = 0; const t = (m, got, want) => { if (got !== want) { b3++; console.log("FAIL", m, "| got", got, "| want", want); } };
  const list = [{ value: 1, bypass: [] }, { value: 10, bypass: ["energy"] }, { value: 5, bypass: ["piercing", "slashing"] }];
  t("blaster against DR 1 and DR 10/energy", D.applicableDR(list, ["energy"]), 5);
  t("blaster with only DR 1 and DR 10/energy", D.applicableDR(list.slice(0, 2), ["energy"]), 1);
  t("club", D.applicableDR(list, ["bludgeoning"]), 10);
  t("knife", D.applicableDR(list, ["piercing"]), 10);
  t("lightsaber deals energy and slashing: both get past theirs", D.applicableDR(list, ["energy", "slashing"]), 1);
  t("unknown type bypasses nothing", D.applicableDR(list, []), 10);
  t("no reduction", D.applicableDR([], ["energy"]), 0);
  const M = await import(pathToFileURL(path.join(sys, "module/modifiers.mjs")));
  const mods = M.collectModifiers([{ id: "a", name: "Hide", system: { modifiers: [{ target: "dr", value: 5, condition: "", bypass: ["energy"] }] } },
    { id: "b", name: "Tough", system: { modifiers: [{ target: "dr", value: 2, condition: "" }] } }], () => 0);
  t("reductions are kept with their bypass", JSON.stringify(mods.reductions.map(r => [r.value, r.bypass])), JSON.stringify([[5, ["energy"]], [2, []]]));
  t("the sheet still shows the best", mods.totals.dr, 5);
  console.log(b3 ? "damage reduction tests FAILED" : "damage reduction tests passed");
}
{
  let b4 = 0; const t = (m, got, want) => { if (JSON.stringify(got) !== JSON.stringify(want)) { b4++; console.log("FAIL", m, JSON.stringify(got), JSON.stringify(want)); } };
  t("shield stops a small hit", D.applyShield(8, 10), { amount: 0, rating: 10, absorbed: 8 });
  t("a hit equal to the rating is stopped", D.applyShield(10, 10), { amount: 0, rating: 10, absorbed: 10 });
  t("a bigger hit loses the rating and wears the shield down", D.applyShield(18, 10), { amount: 8, rating: 5, absorbed: 10 });
  t("a shield at 5 goes to 0", D.applyShield(20, 5), { amount: 15, rating: 0, absorbed: 5 });
  t("no shield", D.applyShield(12, 0), { amount: 12, rating: 0, absorbed: 0 });
  const AR = await import(pathToFileURL(path.join(sys, "module/armor.mjs")));
  const base = { proficiencies: new Set(["medium"]), rules: new Set(), level: 3, dexMod: 2, speed: 6 };
  t("medium armor slows", AR.armorEffects({ ...base, armor: { type: "medium", reflex: 7, fortitude: 0, maxDex: 2 } }).speed, 4);
  t("unless it says it does not", AR.armorEffects({ ...base, armor: { type: "medium", reflex: 7, fortitude: 0, maxDex: 2, noSpeedPenalty: true } }).speed, 6);
  console.log(b4 ? "shield and armor tests FAILED" : "shield and armor tests passed");
}
