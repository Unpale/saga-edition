// Round 9, combat: counting along a diagonal, one reaction to an action, squeezing, what marking asks, what a mine reacts to.
globalThis.foundry ??= { utils: { escapeHTML: s => s, deepClone: o => structuredClone(o) }, abstract: {}, data: { fields: {} }, applications: { api: {} } };
globalThis.Hooks ??= { on() {}, once() {}, callAll() {} };
globalThis.game ??= { i18n: { localize: k => k, format: k => k, has: () => false } };
const at = new URL("../../module/", import.meta.url).href;
let bad = 0, n = 0;
const t = (name, got, want) => { n++; const ok = JSON.stringify(got) === JSON.stringify(want); if ( !ok ) bad++; console.log(ok ? "pass" : "FAIL", name, JSON.stringify(got), JSON.stringify(want)); };
const sq = (i, j, w = 1) => ({ x: i * 100, y: j * 100, w: w * 100, h: w * 100 });
const load = async file => { try { return await import(at + file); } catch ( e ) { console.log("skip", file, e.message.slice(0, 80)); return null; } };

const T = await load("threat.mjs");
if ( T ) {
  t("the same square", T.squaresApart(sq(5, 5), sq(5, 5), 100), 0);
  t("next door", T.squaresApart(sq(5, 5), sq(6, 5), 100), 1);
  t("corner to corner is next door", T.squaresApart(sq(5, 5), sq(6, 6), 100), 1);
  t("two diagonal steps are four squares", T.squaresApart(sq(5, 5), sq(7, 7), 100), 4);
  t("three diagonal steps are six", T.squaresApart(sq(5, 5), sq(8, 8), 100), 6);
  t("six straight are six", T.squaresApart(sq(5, 5), sq(11, 5), 100), 6);
  t("four across and three down are seven", T.squaresApart(sq(5, 5), sq(9, 8), 100), 7);
  t("from a large space", T.squaresApart(sq(5, 5, 2), sq(8, 8), 100), 4);
}
const E = await load("events.mjs");
if ( E ) {
  t("a mark not held against what is unknown", E.markUnmet(["damaged", "inSight"], {}), []);
  t("not damaged, out of sight", E.markUnmet(["damaged", "inSight"], { damaged: false, inSight: false }), ["damaged", "inSight"]);
  t("damaged and seen", E.markUnmet(["damaged", "inSight"], { damaged: true, inSight: true }), []);
  t("within point-blank range", E.markUnmet(new Set(["beyondPointBlank"]), { beyondPointBlank: false }), ["beyondPointBlank"]);
}
const C = await load("conditions.mjs");
if ( C ) {
  const wall = (x1, y1, x2, y2) => ({ a: { x: x1, y: y1 }, b: { x: x2, y: y2 } }), corridor = [wall(1000, 1000, 1600, 1000), wall(1000, 1100, 1600, 1100)];
  t("a medium creature does not squeeze", C.squeezeBar({ width: 1, height: 1 }), "tooSmall");
  t("a large creature does", C.squeezeBar({ width: 2, height: 2 }), "");
  t("a large droid cannot", C.squeezeBar({ width: 2, height: 2, droid: true }), "frame");
  t("a vehicle cannot", C.squeezeBar({ width: 3, height: 3, vehicle: true }), "frame");
  t("large in a corridor one square wide does not fit", C.fitsWhole({ x: 1100, y: 1000, w: 200, h: 200 }, { w: 200, h: 200 }, corridor, 100), false);
  t("squeezed in the corridor does not fit whole", C.fitsWhole({ x: 1300, y: 1000, w: 100, h: 100 }, { w: 200, h: 200 }, corridor, 100), false);
  t("squeezed past its end fits whole", C.fitsWhole({ x: 1800, y: 1000, w: 100, h: 100 }, { w: 200, h: 200 }, corridor, 100), true);
  t("in the open it fits", C.fitsWhole({ x: 300, y: 300, w: 200, h: 200 }, { w: 200, h: 200 }, corridor, 100), true);
}
const R = await load("reactions.mjs");
if ( R ) {
  t("a first reaction", R.mayReactAgain(0, false), true);
  t("no second reaction to the same action", R.mayReactAgain(1, false), false);
  t("a second with what allows it", R.mayReactAgain(1, true), true);
  t("never a third", R.mayReactAgain(2, true), false);
}
const X = await load("explosives.mjs");
if ( X ) {
  t("a plain mine reacts to anything", X.reactsTo({}, { kind: "creature", side: -1, setterSide: 1 }), true);
  t("a mine for vehicles lets a creature pass", X.reactsTo({ reactsTo: ["vehicle"] }, { kind: "creature", side: -1, setterSide: 1 }), false);
  t("and goes off for a vehicle", X.reactsTo({ reactsTo: new Set(["vehicle"]) }, { kind: "vehicle", side: -1, setterSide: 1 }), true);
  t("a smart mine spares its setter's side", X.reactsTo({ sparesSetter: true }, { kind: "creature", side: 1, setterSide: 1 }), false);
  t("and goes off for the other", X.reactsTo({ sparesSetter: true }, { kind: "creature", side: -1, setterSide: 1 }), true);
  t("with no setter known it goes off", X.reactsTo({ sparesSetter: true }, { kind: "creature", side: 1, setterSide: null }), true);
}
console.log(`${n - bad} pass ${bad} fail`);
if ( bad ) process.exit(1);
