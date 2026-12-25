/** Games of chance: the ladder, the odds, the hands and whole evenings of every game at the card table. node tools/tests/gmb.mjs */
import assert from "node:assert";
const G = await import("../../module/gambling.mjs"), O = await import("../../module/gambling-games.mjs");
let n = 0; const ok = (what, fn) => { try { fn(); n++; } catch ( err ) { console.log("FAIL", what, err.message); process.exitCode = 1; } };
const near = (a, b, by = 1e-9) => assert(Math.abs(a - b) <= by, `${a} is not ${b}`);
let seed = 7; const rng = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
const cards = (...v) => { const used = {}; return v.map(x => { const s = used[x] = (used[x] ?? -1) + 1; return x ? (x * 10) + (Math.sign(x) * s) : s; }); }, name = (...v) => G.worth(cards(...v)).name;
ok("the ladder", () => assert.deepEqual([4, 5, 9, 10, 14, 15, 19, 20, 24, 25, 40].map(t => G.payout("pazaak", 100, t)), [-100, -50, -50, 0, 0, 100, 100, 400, 400, 900, 900]));
ok("the ladder of pure chance", () => assert.deepEqual([1, 15, 16, 17, 18, 19, 20].map(t => G.payout("cubes", 100, t)), [-100, -100, -50, 0, 100, 400, 900]));
ok("only the cubes are pure chance", () => { assert.deepEqual(Object.keys(G.GAMES).filter(k => G.GAMES[k].luck), ["cubes"]); assert.equal(G.payout("wheel", 100, 15), 100); assert.deepEqual([["wheel", 14], ["wheel", 25], ["cubes", 14], ["cubes", 20]].map(x => G.rungOf(...x)), [2, 5, 0, 5]); });
ok("against each other", () => {
  const r = G.versus([["a", 22], ["b", 19], ["c", 15], ["d", 12]].map(([id, total]) => ({ id, total, stake: 101 })));
  assert.deepEqual(r.map(x => x.net), [152, 0, -51, -101]);
  assert.deepEqual(G.versus([["a", 20], ["b", 20], ["c", 10]].map(([id, total]) => ({ id, total, stake: 25 }))).map(x => x.net), [13, 12, -25]);
  assert.deepEqual(G.versus([{ id: "a", total: 30, stake: 50, out: true }, { id: "b", total: 5, stake: 50 }]).map(x => x.net), [-50, 50]);
  assert.deepEqual(G.versus([{ id: "a", total: 30, stake: 50, out: true }]).map(x => x.net), [0]);
});
ok("chances against the house", () => { const o = G.houseOdds("pazaak", 3); near(o.ahead, 0.45); near(o.even, 0.25); near(o.down, 0.3); const c = G.houseOdds("pazaak", 9, 15); near(c.caught, 0.3); near(c.ahead, 0.7); const p = G.houseOdds("cubes", 0); near(p.ahead, 0.15); near(p.even, 0.05); near(p.down, 0.8); });
ok("chances against each other", () => { near(G.bestOdds(0, [0]), 0.5); near(G.bestOdds(3, [3, 3, 3]), 0.25); near(G.bestOdds(30, [0]), 1); near(G.bestOdds(0, [30]), 0); near(G.bestOdds(2, [0]) + G.bestOdds(0, [2]), 1); });
ok("how well a hand is read", () => { assert.deepEqual([1, 2, 4, 5].map(G.readOf), [0, 1, 1, 2]); assert.deepEqual(G.vague(0.47, 0), { word: "even" }); assert.deepEqual(G.vague(0.47, 1), { word: "even", n: 2, of: 4 }); assert.deepEqual(G.vague(0.47, 2), { word: "even", n: 5, of: 10 }); });
ok("the deck", () => { const d = G.newDeck(); assert.equal(new Set(d).size, 62); assert.equal(G.sumOf(d), 0); assert.equal(d.filter(c => !G.valueOf(c)).length, 2); assert.equal(G.valueOf(-72), -7); assert.equal(G.suitOf(-72), 2); });
ok("the hands by name", () => {
  const all = { pure: [0, 0], full: [0, 10, 10, -10, -10], fleet: [0, 4, 4, -4, -4], dual: [0, 3, -3, 5, -5], idiots: [0, 2, 3], prime: [-10, 0, 10], yeehaa: [0, 6, -6], rhylet: [2, 2, 2, -3, -3], rhoon: [2, 3, 4, -5, -4 + 0].length ? [1, -2, 3, 4, -6] : [], staves: [-7, 8, 9, -10], squadron: [5, 5, -5, -5], wizard: [-1, -2, -3, -4, 10], khyron: [5, -6, -7, 8], trill: [1, 2, -3], two: [2, -2, 7, -7], pair: [9, -9], zero: [3, 4, -7], off: [3, 4] };
  all.rhoon = [3, -4, 5, -6, 2]; all.rhoon = [2, 3, -4, 5, -6]; assert.equal(G.sumOf(cards(...all.rhoon)), 0);
  for ( const [k, v] of Object.entries(all) ) assert.equal(name(...v), k, k);
  assert.deepEqual(Object.keys(all), G.HANDS);
});
ok("which hand is better", () => {
  const w = (...v) => G.worth(cards(...v)), b = (x, y) => G.beats(w(...x), w(...y));
  assert(b([1, -1], [9, -9]) > 0); assert(b([9, -9], [1, 3, -4]) > 0); assert(b([1, 2, 5, -8], [3, 4, -7]) > 0); assert(b([3, 6, -9], [3, 4, -7]) > 0);
  assert(b([1, 3, -4], [5, -4]) > 0); assert(b([5, -4], [4, -5]) > 0); assert(b([1, 3, -4], [1, 10]) > 0); assert(b([3, -1, -1], [5, -4]) > 0); assert.equal(b([5, -4], [5, -4]), 0);
});
ok("chances of a hand", () => {
  near(G.handOdds(cards(0, 0), [{ size: 2 }], { rng }), 1); assert(G.handOdds(cards(9, 10), [{ size: 2 }, { size: 2 }], { rng }) < 0.05);
  const one = G.handOdds(cards(3, -2), [{ size: 2 }], { rng }); assert(G.handOdds(cards(3, -2), [{ size: 2 }, { size: 2 }, { size: 2 }], { rng }) < one); const far = known => G.handOdds(cards(6, -2), [{ size: 2, known }], { rng, runs: 4000 }); assert(far([100]) > far([20]));
  near(G.betterOdds(cards(4, -3), -30 + 0, { do: "stand" }), 0); near(G.betterOdds(cards(4), -40, { do: "take" }), 1);
});
const table = (k, chips = 200) => { const pub = G.newTable({ id: "t", buyIn: 200, seats: Array.from({ length: k }, (_, i) => ({ id: `s${i}` })) }); for ( const s of pub.seats ) { s.sat = true; s.chips = chips; } return [pub, G.newHidden("t")]; };
ok("a hand from the deal to the bets", () => {
  const [pub, hid] = table(3); assert(G.deal(pub, hid, rng)); assert.deepEqual([pub.pot, pub.sabacc, pub.seats[0].chips, pub.deck, pub.phase, pub.turn], [60, 30, 170, 55, "trade", 0]);
  assert(!G.play(pub, hid, "s1", { do: "stand" }, rng)); assert(G.play(pub, hid, "s0", { do: "draw" }, rng)); assert.equal(hid.hands.s0.length, 3); assert.equal(pub.pot, 70);
  const top = pub.top; assert(G.play(pub, hid, "s1", { do: "swapTop", card: 0 }, rng)); assert(hid.hands.s1.includes(top)); assert(G.play(pub, hid, "s2", { do: "take" }, rng)); assert.equal(pub.pot, 90); assert.equal(pub.phase, "bet");
  assert(!G.play(pub, hid, "s0", { do: "raise", to: 5000 }, rng)); assert(G.play(pub, hid, "s0", { do: "raise", to: 20 }, rng)); assert(G.play(pub, hid, "s1", { do: "raise", to: 40 }, rng)); assert(G.play(pub, hid, "s2", { do: "fold" }, rng)); assert.equal(pub.pot, 90 + 20 + 40 + 10); assert.equal(pub.turn, 0);
  assert(G.play(pub, hid, "s0", { do: "call" }, rng)); assert.equal(pub.round, 2); assert.equal(pub.phase, "trade"); assert(pub.dice);
  assert(G.play(pub, hid, "s0", { do: "fold" }, rng)); assert.equal(pub.phase, "show"); assert.deepEqual(pub.result.best, ["s1"]); assert.equal(pub.sabacc, 30);
});
ok("a short stack wins no more than it bet from each", () => {
  const [pub, hid] = table(3); pub.seats[0].chips = 50; G.deal(pub, hid, rng);
  const stand = () => { while ( pub.phase === "trade" ) G.play(pub, hid, pub.seats[pub.turn].id, { do: "stand" }, () => 0.99 * rng()); }; stand();
  G.play(pub, hid, "s0", { do: "raise", to: 20 }, rng); G.play(pub, hid, "s1", { do: "raise", to: 100 }, rng); G.play(pub, hid, "s2", { do: "call" }, rng);
  assert.equal(pub.seats[0].staked, 20); assert.equal(pub.pot, 60 + 220);
  while ( pub.phase !== "show" ) { hid.hands.s0 = cards(0, 0); hid.hands.s1 = cards(9, -9); hid.hands.s2 = cards(10, 9); const s = pub.seats[pub.turn]; const was = pub.round; G.play(pub, hid, s.id, { do: (pub.phase === "trade") ? "stand" : "call" }, (() => { let i = 0; return () => (i++ % 2) ? 0.1 : 0.9; })()); }
  assert.equal(pub.result.won.s0, 60 + 60 + 30); assert.equal(pub.result.won.s1, 160);
});
ok("the sabacc pot needs a zero", () => {
  const go = hand => { const [pub, hid] = table(2); G.deal(pub, hid, rng); let i = 0; const odd = () => (i++ % 2) ? 0.1 : 0.9; while ( pub.phase !== "show" ) { hid.hands.s0 = cards(...hand); hid.hands.s1 = cards(10, 9); G.play(pub, hid, pub.seats[pub.turn].id, { do: (pub.phase === "trade") ? "stand" : "call" }, odd); } return pub; };
  assert.deepEqual([go([4, -4]), go([0, 2, 3]), go([5, -4])].map(p => [p.result.sabacc, p.sabacc, p.result.won.s0]), [[20, 0, 60], [0, 20, 40], [0, 20, 40]]);
});
ok("a look at the cards", () => {
  const [pub, hid] = table(3); G.deal(pub, hid, rng); const c = G.peek(pub, hid, "s0", "s1", ["s2"], rng); assert(hid.hands.s1.includes(c)); assert.deepEqual(G.known(hid, "s0", "s1"), [c]); assert.equal(G.peek(pub, hid, "s0", "s2", [], rng), false); assert.deepEqual(hid.notices, [{ to: "s2", by: "s0", of: "s1" }]);
  assert(G.throwOut(pub, hid, "s0", "thrown", rng)); assert.equal(pub.turn, 1); assert.equal(pub.pot, 60); assert(!JSON.stringify(pub).includes("peek"));
});
ok("called off, and closed", () => { const [pub, hid] = table(3); G.deal(pub, hid, rng); G.play(pub, hid, "s0", { do: "draw" }, rng); G.closing(pub, hid); assert.equal(pub.seats.reduce((s, x) => s + x.chips, 0), 600); assert.deepEqual(pub.seats.map(s => s.chips), [200, 200, 200]); });
ok("evenings: no credit appears or is lost, every card is somewhere, and it ends", () => {
  let zero = 0, hands = 0, folds = 0, raises = 0, blind = 0;
  for ( let t = 0; t < 60; t++ ) {
    const k = 2 + (t % 5), [pub, hid] = table(k), all = 200 * k; if ( t % 3 === 0 ) { pub.seats[0].chips = 45; }
    const total = pub.seats.reduce((s, x) => s + x.chips, 0);
    for ( let h = 0; (h < 15) && G.deal(pub, hid, rng); h++ ) {
      let turns = 0;
      while ( pub.phase !== "show" ) {
        const s = pub.seats[pub.turn], act = G.choose(pub, hid, s.id, rng); if ( act.do === "raise" ) raises++;
        assert(G.play(pub, hid, s.id, act, rng), `${s.id} ${JSON.stringify(act)}`); assert(++turns < 200, "goes on for ever");
        assert.equal(pub.seats.reduce((x, y) => x + y.chips, pub.pot + pub.sabacc), total); assert(pub.seats.every(x => x.chips >= 0));
        assert.equal(new Set([...hid.deck, ...hid.discard, ...Object.values(hid.hands).flat()]).size, 62);
      }
      hands++; if ( pub.result.shown[0]?.sum === 0 ) zero++; if ( !pub.result.shown.length ) folds++; if ( pub.result.blind ) blind++;
    }
  }
  console.log(`   ${hands} hands: ${zero} won with a zero, ${folds} with everybody else out, ${raises} raises, ${blind} by a blind draw`);
});

/* ---- The other games of the card table ---- */
const sit = (game, k, chips = 200, more = {}) => { const pub = G.newTable({ id: "t", game, buyIn: 200, seats: Array.from({ length: k }, (_, i) => ({ id: `s${i}` })), ...more }); for ( const s of pub.seats ) { s.sat = true; s.chips = chips; } return [pub, G.newHidden("t")]; };
const sum = pub => pub.seats.reduce((x, y) => x + y.chips, pub.pot + pub.sabacc);
ok("classic: the deck and the hands", () => {
  const d = O.classicDeck(); assert.equal(d.length, 76); assert.equal(new Set(d).size, 76); assert.equal(G.sumOf(d), (120 * 4) - (80 * 2));
  const w = (...v) => O.classicWorth(cards(...v)), b = (x, y) => G.beats(w(...x), w(...y));
  assert.deepEqual([w(0, 2, 3), w(11, 12), w(-8, -15), w(10, 9), w(12, 13), w(-11, -13), w(2, -2), w(0, 2, 3, 5)].map(x => x.name), ["array", "pure", "minus", "near", "bomb", "bomb", "bomb", "near"]);
  assert(b([0, 2, 3], [11, 12]) > 0); assert(b([11, 12], [-8, -15]) > 0); assert(b([11, 11], [10, 11]) > 0); assert(b([11, 11], [-11, -11]) > 0); assert(b([-11, -11], [10, 11]) > 0); assert(b([1, 2], [12, 13]) > 0);
});
ok("classic: the field is safe from the shift, one in and one out a turn, and calling waits for the fourth round", () => {
  const [pub, hid] = sit("classic", 2); assert(G.deal(pub, hid, rng)); assert.deepEqual([pub.pot, pub.sabacc], [20, 20]);
  const [a, c] = hid.hands.s0; assert(G.play(pub, hid, "s0", { do: "lock", card: 0 }, rng)); assert.equal(pub.turn, 0); assert.deepEqual(pub.seats[0].field, [a]); assert(!G.play(pub, hid, "s0", { do: "lock", card: 0 }, rng));
  assert(!G.play(pub, hid, "s0", { do: "take" }, rng)); assert(G.play(pub, hid, "s0", { do: "stand" }, () => 0.01)); assert(pub.dice.again); assert.deepEqual(pub.seats[0].field, [a]); assert.equal(hid.hands.s0.length, 1);
  let i = 0; const odd = () => (i++ % 2) ? 0.1 : 0.9;
  for ( let r = 1; r < 4; r++ ) { while ( pub.round === r ) { if ( pub.phase === "bet" ) assert(!G.play(pub, hid, pub.seats[pub.turn].id, { do: "end" }, odd)); G.play(pub, hid, pub.seats[pub.turn].id, { do: (pub.phase === "trade") ? "stand" : "call" }, odd); } }
  while ( pub.phase === "trade" ) G.play(pub, hid, pub.seats[pub.turn].id, { do: "stand" }, odd);
  hid.hands.s0 = [c]; pub.seats[0].field = []; hid.hands.s0 = cards(11, 12); hid.hands.s1 = cards(12, 13);
  assert(G.play(pub, hid, pub.seats[pub.turn].id, { do: "end" }, odd)); assert(!G.mayEnd(pub)); assert(G.play(pub, hid, pub.seats[pub.turn].id, { do: "call" }, odd));
  // Both pots to the pure sabacc; the one who went bust pays what was in the pot into the next sabacc pot.
  assert.equal(pub.phase, "show"); assert.deepEqual([pub.result.won.s0, pub.result.sabacc, pub.result.paid.s1, pub.sabacc], [40, 20, 20, 20]); assert.equal(sum(pub), 400);
});
const classicEnd = (h0, h1, next, third) => { const [pub, hid] = sit("classic", third ? 3 : 2); G.deal(pub, hid, rng); let i = 0; const odd = () => (i++ % 2) ? 0.1 : 0.9; while ( pub.phase !== "show" ) { hid.hands.s0 = cards(...h0); hid.hands.s1 = cards(...h1); if ( third ) hid.hands.s2 = cards(...third); hid.deck.push(...[...next].reverse().map(v => v * 10)); G.play(pub, hid, pub.seats[pub.turn].id, { do: (pub.phase === "trade") ? "stand" : G.mayEnd(pub) ? "end" : "call" }, odd); } return pub; };
ok("classic: a tie draws a card, and everybody bust feeds the sabacc pot", () => {
  const p = classicEnd([10, 9], [12, 7], [3, 3]); assert.equal(p.result.best.length, 1); assert(p.result.shown.every(x => x.extra !== null)); assert.equal(sum(p), 400);
  const q = classicEnd([10, 10, 10], [12, 12, 12], []); assert(q.result.none); assert.deepEqual([q.sabacc, q.result.best], [40, []]); assert.equal(sum(q), 400);
  const r = classicEnd([10, 12], [11, 11], [15, 15], [9, 9]); assert.deepEqual(r.result.best, ["s2"]); assert.deepEqual(r.result.paid, {});
});
ok("shift: closest to the dice, then their suit", () => {
  const pub = { target: { n: -5, suit: 1 } }, w = (...c) => O.shiftWorth(c, pub);
  assert.equal(w(-51).name, "hit"); assert(G.beats(w(-51), w(-52)) > 0); assert(G.beats(w(-21, -31), w(-51)) > 0); assert(G.beats(w(0, -51), w(-51)) > 0); assert(G.beats(w(-52), w(-41)) > 0); assert.equal(G.beats(w(-40), w(-60)), 0);
});
ok("shift: keep some, change the rest once, what was kept stays", () => {
  const [pub, hid] = sit("shift", 2); assert(G.deal(pub, hid, rng)); assert.equal(pub.pot, 40); assert([0, 5, -5, 10, -10].includes(pub.target.n)); assert.equal(hid.hands.s0.length, 5);
  assert(!G.play(pub, hid, "s0", { do: "keep", cards: [] }, rng)); const want = [hid.hands.s0[1], hid.hands.s0[3]]; assert(G.play(pub, hid, "s0", { do: "keep", cards: [1, 3] }, rng)); assert.deepEqual(hid.hands.s0, want);
  G.play(pub, hid, "s1", G.choose(pub, hid, "s1", rng), rng); G.play(pub, hid, "s0", { do: "call" }, rng); G.play(pub, hid, "s1", { do: "call" }, rng);
  assert.equal(pub.round, 2); assert.equal(hid.hands.s0.length, 5); assert.equal(pub.seats[0].kept, 2); assert(G.play(pub, hid, "s0", { do: "keep", cards: [4] }, rng)); assert.deepEqual(hid.hands.s0.slice(0, 2), want); assert.equal(hid.hands.s0.length, 3);
});
const K = (c, k, copy = 0) => ((c + 1) * 100) + (k * 10) + copy;
ok("kessel: the decks and the hands", () => {
  assert.equal(new Set([...O.kesselDeck(0), ...O.kesselDeck(1)]).size, 44);
  const w = (a, b, dice) => O.kesselWorth([K(0, a), K(1, b)], dice), b = (x, y) => G.beats(w(...x), w(...y));
  assert.equal(w(0, 0).name, "pure"); assert.deepEqual(w(0, 4).values, [4, 4]); assert(b([2, 2], [4, 4]) > 0); assert(b([6, 6], [1, 2]) > 0); assert(b([5, 2], [6, 1]) > 0); assert(b([1, 2], [5, 6]) > 0); assert.equal(b([1, 2], [2, 1]), 0);
  assert.deepEqual(w(7, 3, { 0: [6, 3] }).values, [3, 3]); assert.deepEqual(w(7, 0, { 0: [6, 2] }).values, [2, 2]); assert.deepEqual(w(7, 7, { 0: [6, 2], 1: [6, 4] }).values, [6, 6]);
});
ok("kessel: drawing costs a chip, losing costs more, and the last one takes it all", () => {
  const [pub, hid] = sit("kessel", 2); assert(G.deal(pub, hid, rng)); assert.deepEqual([pub.pot, pub.seats[0].tokens, pub.seats[0].chips], [400, 6, 0]);
  assert(G.play(pub, hid, "s0", { do: "draw", c: 1 }, rng)); assert.equal(pub.phase, "pick"); assert(!G.play(pub, hid, "s0", { do: "stand" }, rng)); const d = hid.drawn.card; assert.equal(O.colourOf(d), 1); assert(G.play(pub, hid, "s0", { do: "keep", keep: "new" }, rng)); assert.equal(hid.hands.s0[1], d); assert.equal(pub.seats[0].tokens, 5);
  assert(G.play(pub, hid, "s1", { do: "stand" }, rng)); assert.equal(pub.round, 2); hid.hands.s0 = [K(0, 2), K(1, 2)]; hid.hands.s1 = [K(0, 6), K(1, 1)];
  G.play(pub, hid, "s0", { do: "stand" }, rng); G.play(pub, hid, "s1", { do: "stand" }, rng);
  assert.equal(pub.phase, "reveal"); assert.deepEqual(pub.seats.map(s => s.tokens), [6, 1]); assert(G.deal(pub, hid, rng)); hid.hands.s0 = [K(0, 2), K(1, 2)]; hid.hands.s1 = [K(0, 3), K(1, 3)];
  for ( let i = 0; i < 2; i++ ) G.play(pub, hid, pub.seats[pub.turn].id, { do: "stand" }, rng);
  assert.equal(pub.phase, "show"); assert.equal(pub.result.champion, "s0"); assert.equal(pub.seats[0].chips, 400);
});
ok("pazaak: side cards", () => { assert.equal(O.SIDES.starter().length, 10); assert.equal(new Set(O.SIDES.sorts()).size, 18); assert.deepEqual(O.sideOf(1240), { v: 4, signs: [1, -1] }); assert.deepEqual(O.sideOf(1130), { v: 3, signs: [-1] }); });
ok("pazaak: a set and a match", () => {
  const [pub, hid] = sit("duel", 2); assert(G.deal(pub, hid, rng)); assert.equal(pub.pot, 400); assert.equal(pub.seats[0].board.length, 1); assert.equal(hid.hands.s0.length, 4);
  pub.seats[0].board = [{ v: 10 }, { v: 10 }, { v: 3 }]; hid.hands.s0 = [1240, 1010]; assert(!G.play(pub, hid, "s0", { do: "end", card: 1, sign: -1 }, rng)); assert(G.play(pub, hid, "s0", { do: "stand", card: 0, sign: -1 }, rng)); assert.equal(O.totalOf(pub.seats[0]), 19); assert.deepEqual(hid.hands.s0, [1010]);
  pub.seats[1].board = [{ v: 9 }]; hid.deck.push(10); assert(G.play(pub, hid, "s1", { do: "end" }, rng)); assert.equal(pub.turn, 1); assert(G.play(pub, hid, "s1", { do: "stand" }, rng)); assert.equal(pub.phase, "reveal"); assert.equal(pub.result.why, "tie"); assert.deepEqual(pub.seats.map(s => s.sets), [0, 0]);
  G.deal(pub, hid, rng); assert.equal(pub.turn, 1); pub.seats[1].board = [{ v: 10 }, { v: 10 }, { v: 5 }]; assert(G.play(pub, hid, "s1", { do: "end" }, rng)); assert.equal(pub.result.why, "bust"); assert.equal(pub.seats[0].sets, 1); assert.deepEqual(hid.hands.s0, [1010]);
  G.deal(pub, hid, rng); pub.seats[0].board = Array(9).fill({ v: 1 }); assert(G.play(pub, hid, "s0", { do: "end" }, rng)); assert.equal(pub.result.why, "full"); G.deal(pub, hid, rng); assert(G.play(pub, hid, "s1", { do: "fold" }, rng)); assert.equal(pub.seats[0].chips, 400);
  const [three] = sit("duel", 3); assert(!G.deal(three, G.newHidden("t"), rng));
});
ok("pazaak: the chances", () => {
  const at = (v, stood = false) => ({ board: v.map(x => ({ v: x })), stood }), odds = (a, b, h, act, more) => O.duelOdds(at(a), at(b.v, b.stood), h, act, { rng, runs: 1500, ...more });
  near(odds([10, 9], { v: [10, 8], stood: true }, [], { do: "stand" }), 1); near(odds([10, 9], { v: [10, 9], stood: true }, [], { do: "stand" }), 0.5); near(odds([10, 10, 5], { v: [5] }, [], { do: "end" }), 0);
  assert(odds([10, 10], { v: [10] }, [], { do: "stand" }) > odds([10, 3], { v: [10] }, [], { do: "stand" })); assert(Math.abs(odds([5], { v: [5] }, [], null, { size: 0 }) - 0.5) < 0.12);
});
ok("nobody's cards are in what everybody may know", () => { for ( const g of ["classic", "shift", "kessel", "duel"] ) { const [pub, hid] = sit(g, 2); G.deal(pub, hid, rng); const flat = JSON.stringify(pub); for ( const c of Object.values(hid.hands).flat() ) assert(!new RegExp(`[\\[,]${c}[,\\]]`).test(flat.replace(/"(tops|board)":\[[^\]]*\]/g, "")), `${g} ${c}`); } });
ok("called off or thrown out in the middle, no credit is lost", () => { for ( const g of ["classic", "shift", "kessel", "duel"] ) for ( let t = 0; t < 40; t++ ) {
  const k = (g === "duel") ? 2 : 3, [pub, hid] = sit(g, k); G.deal(pub, hid, rng); for ( let i = 0; (i < t % 9) && G.active(pub); i++ ) G.play(pub, hid, pub.seats[pub.turn].id, G.choose(pub, hid, pub.seats[pub.turn].id, rng), rng);
  if ( (t % 2) && G.active(pub) ) { const who = pub.seats.filter(s => s.in)[t % 2]; assert(G.throwOut(pub, hid, who.id, "thrown", rng)); assert(!who.in); assert.equal(sum(pub), 200 * k); for ( let i = 0; (i < 400) && G.active(pub); i++ ) assert(G.play(pub, hid, pub.seats[pub.turn].id, G.choose(pub, hid, pub.seats[pub.turn].id, rng), rng)); }
  assert.equal(sum(pub), 200 * k); G.closing(pub, hid); assert.equal(sum(pub), 200 * k); assert.equal(pub.pot + pub.sabacc, 0);
} });
for ( const [g, sizes, games] of [["classic", [2, 3, 5], 25], ["shift", [2, 4, 6, 8], 40], ["kessel", [2, 3, 4], 25], ["duel", [2], 60]] ) ok(`evenings of ${g}`, () => {
  let hands = 0, turns = 0, longest = 0, alone = 0, bust = 0, special = 0; const wins = {};
  for ( let t = 0; t < games; t++ ) {
    const k = sizes[t % sizes.length], [pub, hid] = sit(g, k, 200, { side: (t % 2) ? "starter" : "sorts" }), all = 200 * k;
    for ( let h = 0; (h < ((g === "kessel") || (g === "duel") ? 40 : 8)) && G.deal(pub, hid, rng); h++ ) {
      let n = 0;
      while ( G.active(pub) ) {
        const s = pub.seats[pub.turn], act = G.choose(pub, hid, s.id, rng); assert(G.play(pub, hid, s.id, act, rng), `${s.id} ${JSON.stringify(act)}`); assert(++n < 600, "goes on for ever");
        assert.equal(sum(pub), all); assert(pub.seats.every(x => (x.chips >= 0) && !(x.tokens < 0)));
        const held = [...(hid.decks ?? []).flat(), ...(hid.piles ?? []).flat(), ...((g === "kessel") ? (hid.drawn ? [hid.drawn.card] : []) : (g === "duel") ? [] : [...hid.deck, ...hid.discard]), ...pub.seats.filter(x => x.in).flatMap(x => G.holding(hid, x))];
        if ( (g !== "duel") && G.active(pub) ) assert.equal(new Set(held).size, { classic: 76, shift: 62, kessel: 44 }[g]); if ( G.active(pub) && (g !== "duel") ) assert.equal(held.length, new Set(held).size);
      }
      hands++; turns += n; longest = Math.max(longest, n); const r = pub.result; if ( r.shown.length < 1 ) alone++; if ( r.none || Object.keys(r.paid ?? {}).length ) bust++; if ( r.sabacc || ["pure", "array", "hit", "sabacc"].includes(r.shown[0]?.name) ) special++;
      if ( r.why ) wins[r.why] = (wins[r.why] ?? 0) + 1;
      if ( (pub.phase === "show") && ((g === "kessel") || (g === "duel")) ) break;
    }
    if ( (g === "kessel") || (g === "duel") ) assert.equal(pub.phase, "show");
  }
  console.log(`   ${g}: ${hands} hands, ${(turns / hands).toFixed(1)} turns each, longest ${longest}, ${bust} with somebody bust, ${special} with a special hand ${JSON.stringify(wins)}`);
});
ok("throwing somebody off: once a hand each, one level down, gone with the next hand", () => {
  const [pub, hid] = sit("spike", 3); pub.seats[0].level = "expert"; pub.seats[1].level = "beginner"; assert(!G.distract(pub, "s1", "s0", true)); G.deal(pub, hid, rng);
  const L = G.LEVELS, of = i => G.levelOf(pub, pub.seats[i]); assert.deepEqual([of(0), of(1), of(2)], [L.expert, L.beginner, L.regular]);
  assert(!G.mayDistract(pub, "s1", "s1")); assert(G.distract(pub, "s1", "s0", true)); assert.equal(of(0), L.regular); assert(!G.mayDistract(pub, "s2", "s0")); assert(!G.mayDistract(pub, "s1", "s2"));
  assert(G.distract(pub, "s2", "s1", true)); assert(of(1).slip > L.beginner.slip); assert(G.distract(pub, "s0", "s2", false)); assert.equal(of(2), L.regular); assert.equal(G.talk(pub).length, 3);
  while ( G.active(pub) ) G.play(pub, hid, pub.seats[pub.turn].id, G.choose(pub, hid, pub.seats[pub.turn].id, rng), rng);
  G.deal(pub, hid, rng); assert.equal(of(0), L.expert); assert(G.mayDistract(pub, "s1", "s0"));
});
/** What the first of two wins from the second in so many hands, both with the same seats in turn. */
const evening = (g, a, b, hands) => { let won = 0; for ( let h = 0; h < hands; h++ ) {
  const [pub, hid] = sit(g, 2, 200, { side: (h % 4 < 2) ? "sorts" : "starter" }), me = h % 2; pub.seats[me].level = a; pub.seats[1 - me].level = b; G.deal(pub, hid, rng);
  while ( pub.phase !== "show" ) { if ( pub.phase === "reveal" ) { G.deal(pub, hid, rng); continue; } const id = pub.seats[pub.turn].id; assert(G.play(pub, hid, id, G.choose(pub, hid, id, rng), rng)); }
  assert.equal(sum(pub), 400); won += pub.seats[me].chips + (pub.sabacc / 2) - 200;
} return won / hands; };
for ( const [g, hands] of [["spike", 1000], ["classic", 2000], ["shift", 400], ["kessel", 150], ["duel", 300]] ) ok(`${g}: an expert beats a beginner`, () => { const by = evening(g, "expert", "beginner", hands); console.log(`   ${g}: an expert wins ${by.toFixed(1)} of 200 a hand from a beginner`); assert(by > 0); });
console.log(`games of chance: ${n} checks passed`);
