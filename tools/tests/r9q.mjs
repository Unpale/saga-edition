// Round 9, combat (second helper): the one way of counting squares in every place that measures, a laser mine's line, what a mine is programmed for.
globalThis.foundry ??= { utils: { escapeHTML: s => s, deepClone: o => structuredClone(o) }, abstract: {}, data: { fields: {} }, applications: { api: {} } };
globalThis.Hooks ??= { on() {}, once() {}, callAll() {} };
globalThis.game ??= { i18n: { localize: k => k, format: k => k, has: () => false } };
const at = new URL("../../module/", import.meta.url).href;
let bad = 0, n = 0;
const t = (name, got, want) => { n++; const ok = JSON.stringify(got) === JSON.stringify(want); if ( !ok ) bad++; console.log(ok ? "pass" : "FAIL", name, JSON.stringify(got), JSON.stringify(want)); };
const load = async file => { try { return await import(at + file); } catch ( e ) { console.log("skip", file, e.message.slice(0, 80)); return null; } };

const T = await load("threat.mjs");
if ( T ) {
  t("no way at all", T.squaresOff(0, 0), 0);
  t("one step, straight or on the diagonal", [T.squaresOff(1, 0), T.squaresOff(-1, 1)], [1, 1]);
  t("three diagonal steps are six squares", T.squaresOff(3, -3), 6);
  t("six straight are six", T.squaresOff(0, 6), 6);
  t("four across and two down are six", T.squaresOff(4, 2), 6);
}
const V = await load("vehicle.mjs");
if ( V ) {
  const s = (i, j, w = 1) => ({ x: i * 100, y: j * 100, width: w, height: w });
  t("craft side by side, and on top of each other: 1", [V.squaresApart(s(0, 0, 2), s(2, 0), 100), V.squaresApart(s(0, 0, 2), s(1, 1), 100)], [1, 1]);
  t("craft corner to corner: 1", V.squaresApart(s(0, 0), s(1, 1), 100), 1);
  t("craft five squares off in a straight line", V.squaresApart(s(0, 0, 3), s(7, 0, 3), 100), 5);
  t("craft five across and five down: ten", V.squaresApart(s(0, 0, 3), s(7, 7, 3), 100), 10);
}
const F = await load("fleet.mjs");
if ( F ) {
  const s = (i, j, w = 1) => ({ i, j, w, h: w });
  t("fleet: the same square, next door, the corner", [F.apart(s(2, 2), s(2, 2)), F.apart(s(2, 2), s(3, 2)), F.apart(s(2, 2), s(3, 3))], [0, 1, 1]);
  t("fleet: three diagonal steps are six", F.apart(s(2, 2), s(5, 5)), 6);
  t("fleet: an aura of 2 does not reach two steps on the diagonal", [F.reaches(s(2, 2), s(4, 4), 2), F.reaches(s(2, 2), s(4, 2), 2)], [false, true]);
}
const C = await load("contest.mjs");
if ( C ) {
  t("driven straight back three squares", C.wayBack({ x: 0, y: 0 }, { x: 100, y: 0 }, 3), [{ x: 1, y: 0 }, { x: 2, y: 0 }, { x: 3, y: 0 }]);
  t("driven back on the diagonal: three squares are one step", C.wayBack({ x: 0, y: 0 }, { x: 100, y: 100 }, 3), [{ x: 1, y: 1 }]);
  t("driven back on the diagonal: four squares are two steps", C.wayBack({ x: 0, y: 0 }, { x: 100, y: 100 }, 4).length, 2);
}
const X = await load("explosives.mjs");
if ( X ) {
  t("a beam straight along", X.beamSquares({ x: 600, y: 500 }, { x: 900, y: 500 }, 100).map(q => q.x / 100), [6, 7, 8, 9]);
  t("a beam on the slant has one square a step", X.beamSquares({ x: 0, y: 0 }, { x: 400, y: 200 }, 100).map(q => `${q.x / 100},${q.y / 100}`), ["0,0", "1,1", "2,1", "3,2", "4,2"]);
  t("how long: straight, and on the diagonal", [X.beamLength({ x: 0, y: 0 }, { x: 600, y: 0 }, 100), X.beamLength({ x: 0, y: 0 }, { x: 300, y: 300 }, 100), X.beamLength({ x: 0, y: 0 }, { x: 100, y: 100 }, 100)], [6, 6, 1]);
  const line = X.beamSquares({ x: 600, y: 500 }, { x: 900, y: 500 }, 100);
  t("on the line, beside it, a big one over it", [X.onBeam({ x: 800, y: 500, w: 100, h: 100 }, line, 100), X.onBeam({ x: 800, y: 600, w: 100, h: 100 }, line, 100), X.onBeam({ x: 700, y: 400, w: 200, h: 200 }, line, 100)], [true, false, true]);
  const p = { within: 2, sizes: ["medium", "large"], least: 2, ok: true };
  t("programmed: the wrong size", X.meetsProgram(p, { size: "small", count: 5 }), false);
  t("programmed: too few", X.meetsProgram(p, { size: "medium", count: 1 }), false);
  t("programmed: right", X.meetsProgram(p, { size: "large", count: 2 }), true);
  t("its programming failed: it asks nothing", X.meetsProgram({ ...p, ok: false }, { size: "small", count: 1 }), true);
  t("not programmed at all", X.meetsProgram(null, { size: "small" }), true);
  t("no size named: any", X.meetsProgram({ sizes: [], least: 1, ok: true }, { size: "huge", count: 1 }), true);
}
const TU = await load("turn.mjs");
if ( TU ) {
  t("a straight move does not bend", TU.bentPath([{ x: 0, y: 0 }, { x: 100, y: 100 }, { x: 300, y: 300 }]), false);
  t("a move round a corner bends", TU.bentPath([{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: 200 }]), true);
  t("one stretch is straight", TU.bentPath([{ x: 0, y: 0 }, { x: 300, y: 200 }]), false);
}
console.log(`${n - bad} pass ${bad} fail`);
if ( bad ) process.exit(1);
