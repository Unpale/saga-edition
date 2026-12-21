import { pathToFileURL } from "node:url"; import path from "node:path";
const sys = process.argv[2];
const { coverBetween, crossing, throughRect } = await import(pathToFileURL(path.join(sys, "module/cover.mjs")));
let bad = 0; const eq = (m, got, want) => { if (got !== want) { bad++; console.log("FAIL", m, "| got", got, "| want", want); } };
const G = 100; const sq = (cx, cy, n = 1) => ({ x: cx * G, y: cy * G, w: n * G, h: n * G });
const W = (x1, y1, x2, y2, kind = "wall") => ({ a: { x: x1 * G, y: y1 * G }, b: { x: x2 * G, y: y2 * G }, kind });
const lvl = o => coverBetween({ grid: G, ...o }).level;
// open ground
eq("open ground", lvl({ attacker: sq(0, 0), target: sq(5, 0) }), "none");
// a creature standing in between
eq("creature between", lvl({ attacker: sq(0, 0), target: sq(4, 0), creatures: [sq(2, 0)] }), "cover");
// a creature off to the side does not matter
eq("creature beside the line", lvl({ attacker: sq(0, 0), target: sq(4, 0), creatures: [sq(2, 2)] }), "none");
// a wall fully between: no line of effect
eq("wall fully between", lvl({ attacker: sq(0, 0), target: sq(4, 0), walls: [W(2, -5, 2, 5)] }), "total");
// a wall covering half the target: cover, not total
eq("corner of a wall", lvl({ attacker: sq(0, 0), target: sq(4, 0), walls: [W(2, 0.2, 2, 5)] }), "cover");
// the same wall ending where the lines only touch it: the attacker's top corner sees past it
eq("wall the best corner sees past", lvl({ attacker: sq(0, 0), target: sq(4, 0), walls: [W(2, 0.5, 2, 5)] }), "none");
// a line that only runs along a wall gives nothing (attacker and target on the same side of a wall along y=1)
eq("running along a wall", lvl({ attacker: sq(0, 0), target: sq(4, 0), walls: [W(-2, 1, 8, 1)] }), "none");
// a wall whose end only touches the line of fire
eq("nicking a wall end", lvl({ attacker: sq(0, 0), target: sq(4, 0), walls: [W(2, 1, 2, 5)] }), "none");
// low object far from the attacker, in front of the target
eq("low object by the target", lvl({ attacker: sq(0, 0), target: sq(6, 0), walls: [W(5.5, -3, 5.5, 3, "low")] }), "cover");
// the same low object right next to the attacker is shot over
eq("low object next to the attacker", lvl({ attacker: sq(0, 0), target: sq(6, 0), walls: [W(1.5, -3, 1.5, 3, "low")] }), "none");
// low object two squares away is no longer adjacent
eq("low object two squares off", lvl({ attacker: sq(0, 0), target: sq(6, 0), walls: [W(2.5, -3, 2.5, 3, "low")] }), "cover");
// narrow opening
eq("narrow opening", lvl({ attacker: sq(0, 0), target: sq(6, 0), walls: [W(5.5, -3, 5.5, 3, "improved")] }), "improved");
// adjacent never has cover, even with a low wall or a creature rule
eq("adjacent", lvl({ attacker: sq(0, 0), target: sq(1, 0), walls: [W(1, -0.2, 1, 0.5, "low")] }), "none");
eq("adjacent diagonal", lvl({ attacker: sq(0, 0), target: sq(1, 1), creatures: [sq(1, 0)] }), "none");
// adjacent through a solid wall: still cannot attack
eq("adjacent through a wall on the grid line", lvl({ attacker: sq(0, 0), target: sq(1, 0), walls: [W(1, -5, 1, 5)] }), "total");
// a wall on the grid line the attacker stands against, target beyond it
eq("standing against a wall", lvl({ attacker: sq(0, 0), target: sq(4, 0), walls: [W(1, -5, 1, 5)] }), "total");
// a wall on the grid line right behind the target is not between them
eq("wall behind the target", lvl({ attacker: sq(0, 0), target: sq(4, 0), walls: [W(5, -5, 5, 5)] }), "none");
// a low wall on the grid line in front of the target
eq("low wall on the target's edge", lvl({ attacker: sq(0, 0), target: sq(4, 0), walls: [W(4, -1, 4, 2, "low")] }), "cover");
// a creature standing right next to the attacker, off the line
eq("ally beside the attacker", lvl({ attacker: sq(0, 0), target: sq(4, 0), creatures: [sq(0, 1)] }), "none");
// the attacker picks their best corner: a creature diagonally in the way of some corners only
eq("creature on the diagonal", lvl({ attacker: sq(0, 0), target: sq(3, 3), creatures: [sq(1, 1)] }), "cover");
eq("creature off the diagonal", lvl({ attacker: sq(0, 0), target: sq(3, 3), creatures: [sq(1, 2)] }), "none");
eq("best corner clear", lvl({ attacker: sq(0, 0), target: sq(4, 0), creatures: [sq(2, 1)] }), "none");
// a large attacker has more corners to choose from
eq("medium attacker behind a wall end", lvl({ attacker: sq(0, 0), target: sq(5, 0), walls: [W(3, -5, 3, 0.9)] }), "cover");
eq("large attacker reaches round it", lvl({ attacker: sq(0, 0, 2), target: sq(5, 0), walls: [W(3, -5, 3, 0.9)] }), "none");
// melee against a big creature: any one of its squares
eq("melee vs big, one square clear", lvl({ attacker: sq(0, 0), target: sq(2, 0, 2), creatures: [sq(1, 1)], melee: true }), "none");
eq("ranged vs big, creature in front of part", lvl({ attacker: sq(0, 0), target: sq(2, 0, 2), creatures: [sq(1, 1)] }), "cover");
// primitives
eq("crossing at an end is none", crossing({ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 3 }), null);
eq("through a rect", throughRect({ x: 0, y: 50 }, { x: 400, y: 50 }, sq(2, 0)), true);
eq("along a rect edge", throughRect({ x: 0, y: 0 }, { x: 400, y: 0 }, sq(2, 0)), false);
eq("touching a rect corner", throughRect({ x: 0, y: 200 }, { x: 200, y: 0 }, sq(1, 1)), false);
const r = coverBetween({ grid: G, attacker: sq(0, 0), target: sq(4, 0), creatures: [{ ...sq(2, 0), name: "Trooper" }] });
eq("names what gives cover", r.reasons.join(), "creature:Trooper");
console.log(bad ? `cover tests: ${bad} FAILED` : "cover tests passed");
{
  const { flanks } = await import(pathToFileURL(path.join(sys, "module/cover.mjs")));
  let b = 0; const t = (m, got, want) => { if (got !== want) { b++; console.log("FAIL", m, got, want); } };
  const G = 100; const sq = (x, y, n = 1) => ({ x: x * G, y: y * G, w: n * G, h: n * G });
  t("either side", flanks(sq(0, 1), sq(2, 1), sq(1, 1)), true);
  t("above and below", flanks(sq(1, 0), sq(1, 2), sq(1, 1)), true);
  t("opposite corners", flanks(sq(0, 0), sq(2, 2), sq(1, 1)), true);
  t("same side", flanks(sq(0, 0), sq(0, 1), sq(1, 1)), false);
  t("side and adjacent corner", flanks(sq(0, 1), sq(1, 0), sq(1, 1)), false);
  t("side and far corner is not opposite", flanks(sq(0, 1), sq(2, 0), sq(1, 1)), false);
  t("ally not next to the target", flanks(sq(0, 1), sq(3, 1), sq(1, 1)), false);
  t("large target, either side", flanks(sq(0, 1), sq(3, 2), sq(1, 1, 2)), true);
  t("large target, same side", flanks(sq(0, 1), sq(0, 2), sq(1, 1, 2)), false);
  console.log(b ? "flanking tests FAILED" : "flanking tests passed");
}
