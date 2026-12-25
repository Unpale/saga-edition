const T = await import(new URL("../../module/", import.meta.url).href + "turn.mjs");
const t = (n, got, want) => console.log(JSON.stringify(got) === JSON.stringify(want) ? "pass" : "FAIL", n, JSON.stringify(got), JSON.stringify(want));
const left = p => [p.standard, p.move, p.swift];
let p = T.freshActions();
let r = T.spendAction(p, "standard"); t("standard", left(r.pool), [0, 1, 1]);
r = T.spendAction(r.pool, "standard"); t("no second standard", r.ok, false);
r = T.spendAction(T.spendAction(p, "move").pool, "move"); t("two moves use the standard", [r.ok, left(r.pool)], [true, [0, 0, 1]]);
r = T.spendAction(p, "swift", 3); t("three swifts", [r.ok, left(r.pool)], [true, [0, 0, 0]]);
r = T.spendAction(T.spendAction(p, "swift").pool, "swift", 2); t("swift then two swift", [r.ok, left(r.pool)], [true, [0, 0, 0]]);
r = T.spendAction(T.spendAction(p, "standard").pool, "swift", 2); t("standard then two swifts", [r.ok, left(r.pool)], [true, [0, 0, 0]]);
r = T.spendAction(T.spendAction(p, "standard").pool, "swift", 3); t("standard then three swifts fails", r.ok, false);
r = T.spendAction(p, "fullRound"); t("full round", [r.ok, left(r.pool)], [true, [0, 0, 0]]);
r = T.spendAction(T.spendAction(p, "swift").pool, "fullRound"); t("full round after a swift fails", r.ok, false);
t("reaction is free", T.spendAction(p, "reaction").pool === p, true);
const s = T.freshActions({ surprise: true });
t("surprise: one move", left(T.spendAction(s, "move").pool), [0, 0, 0]);
t("surprise: one swift", left(T.spendAction(s, "swift").pool), [0, 0, 0]);
t("surprise: no second", T.spendAction(T.spendAction(s, "swift").pool, "swift").ok, false);
t("surprise: no full round", T.spendAction(s, "fullRound").ok, false);
let m = T.spendMovement(p); t("move spends move", left(m.pool), [1, 0, 1]);
t("moving on is the same move", left(T.spendMovement(m.pool).pool), [1, 0, 1]);
let after = T.spendAction(m.pool, "swift").pool; m = T.spendMovement(after); t("moving again after acting is a second move", [m.ok, left(m.pool)], [true, [0, 0, 0]]);
m = T.spendMovement(p); r = T.spendAction(T.refundMovement(m.pool), "standard"); t("charge gives the move back", left(r.pool), [0, 1, 1]);
t("free limit", [T.freeActionLimit(3, 1), T.freeActionLimit(-2, -1), T.freeActionLimit(0, 0)], [4, 1, 1]);
// A charge resolved: nothing is left of the turn; for one who goes on after it, what was left stays as swift actions.
r = T.turnOver({ ...T.freshActions(), standard: 0 }, "charge"); t("charge ends the turn", [left(r), r.over.why, r.over.may], [[0, 0, 0], "charge", []]);
r = T.turnOver({ ...T.freshActions(), standard: 0 }, "charge", ["swift"]); t("going on after a charge: swift actions", [left(r), r.over.may], [[0, 0, 2], ["swift"]]);
// The last stretch of a path, by its cost counted back from the end: straight or not; null where the path does not tell.
const way = (...pts) => pts.map(([x, y, cost]) => ({ x, y, cost }));
t("straight stretch", T.straightStretch(way([0, 0, 0], [100, 0, 5], [300, 0, 10]), 15), true);
t("a bend in it", T.straightStretch(way([0, 0, 0], [100, 100, 5], [300, 100, 10]), 15), false);
t("a bend before the stretch does not count", T.straightStretch(way([0, 0, 0], [0, 200, 10], [300, 200, 15]), 15), true);
t("a diagonal is straight", T.straightStretch(way([0, 0, 0], [100, 100, 5], [200, 200, 5]), 10), true);
t("there and back is not", T.straightStretch(way([0, 0, 0], [200, 0, 10], [100, 0, 5]), 15), false);
t("too short a path tells nothing", T.straightStretch(way([0, 0, 0], [100, 0, 5]), 15), null);
// (A run is one straight stretch: the same test as a charge's.)
t("a run that turns", T.straightStretch(way([0, 0, 0], [600, 0, 30], [600, 600, 30]), 60), false);
