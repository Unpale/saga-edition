/** Games of chance: the ladder, the odds, the hands and whole evenings of sabacc. node tools/tests/gmb.mjs */
import assert from "node:assert";
const G = await import("../../module/gambling.mjs");
let n = 0; const ok = (what, fn) => { try { fn(); n++; } catch ( err ) { console.log("FAIL", what, err.message); process.exitCode = 1; } };
const near = (a, b, by = 1e-9) => assert(Math.abs(a - b) <= by, `${a} is not ${b}`);
let seed = 7; const rng = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
const cards = (...v) => { const used = {}; return v.map(x => { const s = used[x] = (used[x] ?? -1) + 1; return x ? (x * 10) + (Math.sign(x) * s) : s; }); }, name = (...v) => G.worth(cards(...v)).name;
ok("the ladder", () => assert.deepEqual([4, 5, 9, 10, 14, 15, 19, 20, 24, 25, 40].map(t => G.payout("pazaak", 100, t)), [-100, -50, -50, 0, 0, 100, 100, 400, 400, 900, 900]));
ok("the cubes are won or lost", () => assert.deepEqual([10, 11].map(t => G.payout("cubes", 100, t)), [-100, 100]));
ok("against each other", () => {
  const r = G.versus([["a", 22], ["b", 19], ["c", 15], ["d", 12]].map(([id, total]) => ({ id, total, stake: 101 })));
  assert.deepEqual(r.map(x => x.net), [152, 0, -51, -101]);
  assert.deepEqual(G.versus([["a", 20], ["b", 20], ["c", 10]].map(([id, total]) => ({ id, total, stake: 25 }))).map(x => x.net), [13, 12, -25]);
  assert.deepEqual(G.versus([{ id: "a", total: 30, stake: 50, out: true }, { id: "b", total: 5, stake: 50 }]).map(x => x.net), [-50, 50]);
  assert.deepEqual(G.versus([{ id: "a", total: 30, stake: 50, out: true }]).map(x => x.net), [0]);
});
ok("chances against the house", () => { const o = G.houseOdds("pazaak", 3); near(o.ahead, 0.45); near(o.even, 0.25); near(o.down, 0.3); const c = G.houseOdds("pazaak", 9, 15); near(c.caught, 0.3); near(c.ahead, 0.7); near(G.houseOdds("cubes", 0).ahead, 0.5); });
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
console.log(`games of chance: ${n} checks passed`);
