/**
 * The other games of the card table, with nothing of Foundry in them. Each adds itself to TABLES of gambling.mjs, which holds the engine they share.
 *
 *   classic  Sabacc to 23, with 76 cards. A card in the field lies open and is safe from the shift. From the fourth round of bets on, anybody may call the hand.
 *   shift    Coruscant Shift: the dice say which number to reach and which suit settles a tie. Keep some of five cards, change the rest once, add what helps.
 *   kessel   Kessel Sabacc: one card of each colour, the closest pair wins. Every draw puts a chip at risk, losing costs more, and the last with chips takes it all.
 *   duel     Pazaak: two players, 20 or just under, three sets to win, and four side cards for the whole match.
 */
import { TABLES, shuffled, valueOf, suitOf, newDeck, sumOf, beats, drawn, dealCard, begin, after, inHand, show, finish, going, rollShift, twoDice, bestTrade, holding, known, levelOf, pickOf, sizeUp, rivals } from "./gambling.mjs";

/* -------------------------------------------- */
/*  Classic sabacc                              */
/* -------------------------------------------- */

const MINUS = [2, 8, 11, 13, 14, 15, 17];
/** Four suits of 1 to 15, two each of seven cards below zero, and two worth nothing. */
export const classicDeck = () => [0, 1, ...Array.from({ length: 60 }, (_, i) => ((1 + Math.floor(i / 4)) * 10) + (i % 4)), ...MINUS.flatMap(v => [-v * 10, -((v * 10) + 1)])];
const CLASSIC = ["array", "pure", "minus", "near", "bomb"];
export function classicWorth(cards) {
  const v = cards.map(valueOf), sum = sumOf(cards), say = (name, ...keys) => ({ name, place: CLASSIC.indexOf(name), sum, keys, bust: name === "bomb" });
  if ( (v.length === 3) && [0, 2, 3].every(x => v.includes(x)) ) return say("array");
  if ( sum === 23 ) return say("pure");
  if ( sum === -23 ) return say("minus");
  if ( !sum || (Math.abs(sum) > 23) ) return say("bomb");
  return say("near", Math.abs(sum), Number(sum > 0));
}
const classicFeel = cards => { const w = classicWorth(cards); return w.bust ? 0 : (w.name === "near") ? 0.1 + (0.65 * ((Math.abs(w.sum) / 23) ** 2)) : 1; };
TABLES.classic = {
  seats: [2, 8], bets: true, dealt: 2, hands: CLASSIC, deck: classicDeck, worth: classicWorth, callFrom: 4, demise: true, field: true,
  prices: one => ({ ante: one, sabacc: one }),
  takes: w => ["array", "pure", "minus"].includes(w.name),
  after: rollShift, round: rollShift,
  // (With nobody left to bet, nobody can call the hand either.)
  over: pub => !!pub.called || ((pub.round >= 4) && (inHand(pub).filter(s => s.chips).length < 2)),
  trade(pub, hid, s, act, rng) {
    const hand = hid.hands[s.id], from = (act.do === "free") ? s.field : hand, has = Number.isInteger(act.card) && (act.card >= 0) && (act.card < from.length);
    switch ( act.do ) {
      case "stand": return true;
      case "draw": hand.push(dealCard(pub, hid, rng)); return true;
      case "swap": { if ( !has ) return false; const got = dealCard(pub, hid, rng); hid.discard.push(hand.splice(act.card, 1, got)[0]); return true; }
      // One card into the field and one out of it, each turn.
      case "lock": case "free":
        if ( !has || s.moved.includes(act.do) ) return false;
        ((act.do === "free") ? hand : s.field).push(from.splice(act.card, 1)[0]); s.moved += ` ${act.do}`;
        return "more";
    }
    return false;
  },
  choose(pub, hid, s, rng) {
    const hand = hid.hands[s.id], now = classicFeel(holding(hid, s)), L = levelOf(pub, s), others = rivals(pub, hid, s.id);
    if ( (now > 0.55) && hand.length && !s.moved.includes("lock") && (rng() < ((now === 1) ? 0.9 : 0.35) * (1 - L.slip)) ) return { do: "lock", card: hand.reduce((best, c, i) => (Math.abs(valueOf(c)) > Math.abs(valueOf(hand[best]))) ? i : best, 0) };
    return bestTrade(hand, [{ do: "stand" }, { do: "draw" }, ...hand.map((c, i) => ({ do: "swap", card: i }))], { pub, field: s.field, feels: L.sharp ? sizeUp(holding(hid, s), others, { tries: Math.min(4, 1 + pub.round), rng, pub }) : classicFeel, rng, level: L });
  }
};

/* -------------------------------------------- */
/*  Coruscant Shift                             */
/* -------------------------------------------- */

const GOLD = [0, 0, 5, -5, 10, -10], SHIFT = ["hit", "off"];
/** How close to the number of the dice, then how many cards of their suit (a zero is of every suit). */
export function shiftWorth(cards, pub) {
  const sum = sumOf(cards), by = Math.abs(sum - pub.target.n), suits = cards.filter(c => !valueOf(c) || (suitOf(c) === pub.target.suit)).length;
  return { name: by ? "off" : "hit", place: by ? 1 : 0, sum, by, suits, keys: [-by, suits], bust: !cards.length };
}
const some = (cards, mask) => cards.filter((c, i) => mask & (1 << i));
/** Which of these cards are best with those already kept, as places in the list. */
function bestOf(cards, pub, kept = []) {
  let best = null, at = 0;
  for ( let m = kept.length ? 0 : 1; m < (1 << cards.length); m++ ) { const w = shiftWorth([...kept, ...some(cards, m)], pub); if ( !best || (beats(w, best) > 0) ) { best = w; at = m; } }
  return cards.map((c, i) => i).filter(i => at & (1 << i));
}
TABLES.shift = {
  seats: [2, 8], bets: true, dealt: 5, dealt5: true, hands: SHIFT, deck: newDeck, worth: shiftWorth, rounds: 2,
  best: (cards, pub) => bestOf(cards, pub).map(i => cards[i]),
  prices: one => ({ ante: one * 2 }),
  start(pub, hid, rng) { pub.target = { n: GOLD[Math.floor(rng() * 6)], suit: Math.floor(rng() * 3) }; },
  /** Those still in change what they did not keep. */
  round(pub, hid, rng) { if ( pub.round === 1 ) for ( const s of inHand(pub) ) { const hand = hid.hands[s.id]; s.kept = hand.length; while ( hand.length < 5 ) hand.push(dealCard(pub, hid, rng)); } },
  over: pub => pub.round >= 2,
  /** act.cards: the places in the hand of the cards they keep. What was kept before stays. */
  trade(pub, hid, s, act) {
    if ( (act.do !== "keep") || !Array.isArray(act.cards) ) return false;
    const hand = hid.hands[s.id], keep = hand.map((c, i) => (i < s.kept) || act.cards.includes(i));
    if ( !keep.includes(true) ) return false;
    hid.hands[s.id] = hand.filter((c, i) => keep[i]); hid.discard.push(...hand.filter((c, i) => !keep[i]));
    return true;
  },
  choose(pub, hid, s, rng) {
    const hand = hid.hands[s.id], L = levelOf(pub, s), kept = hand.slice(0, s.kept), rest = hand.slice(s.kept), keep = at => ({ do: "keep", cards: at.map(i => i + s.kept) });
    // One who slips overlooks a card.
    if ( L.slip && (rest.length > 1) && (rng() < L.slip) ) { const not = Math.floor(rng() * rest.length), at = rest.map((c, i) => i).filter(i => i !== not); return keep(bestOf(at.map(i => rest[i]), pub, kept).map(i => at[i])); }
    if ( !L.sharp || (pub.round > 1) ) return keep(bestOf(rest, pub, kept));
    // A good player thinks of the cards still to come: what to keep so that these help the most.
    const win = sizeUp(hand, rivals(pub, hid, s.id), { tries: 2, rng, pub });
    let best = null;
    for ( let m = 1; m < (1 << hand.length); m++ ) { const n = shiftHopes(some(hand, m), hand, pub, win, 24, rng); if ( !best || (n > best.n) ) best = { n, m }; }
    return keep(hand.map((c, i) => i).filter(i => best.m & (1 << i)));
  },
  /** The chance to win with what they kept, once the new cards have come. */
  foresee(pub, hid, s, others, o) { const hand = hid.hands[s.id], win = sizeUp(hand, others, { ...o, tries: (pub.round === 1) ? 2 : 1 }); return (pub.round === 1) ? shiftHopes(hand, hand, pub, win, 60, o.rng) : win(hand); }
};
function shiftHopes(kept, seen, pub, win, runs, rng) {
  if ( kept.length >= 5 ) return win(kept);
  const rest = newDeck().filter(c => !seen.includes(c)); let sum = 0;
  for ( let i = 0; i < runs; i++ ) { const more = drawn(rest, 5 - kept.length, rng); sum += win([...kept, ...bestOf(more, pub, kept).map(k => more[k])]); }
  return sum / runs;
}

/* -------------------------------------------- */
/*  Kessel sabacc                               */
/* -------------------------------------------- */

/** A card: 100 for the sand deck or 200 for the blood deck, plus kind * 10, plus which copy. Kinds: 1 to 6, 0 the sylop, 7 an impostor. */
export const colourOf = card => (card >= 200) ? 1 : 0;
export const kindOf = card => Math.floor((card % 100) / 10);
const KINDS = [0, ...[1, 2, 3, 4, 5, 6, 7].flatMap(k => [0, 1, 2].map(i => (k * 10) + i))];
export const kesselDeck = c => KINDS.map(k => ((c + 1) * 100) + k);
export const CHIPS = 6;
const KESSEL = ["pure", "sabacc", "off"];
/** What two cards are worth. dice: for each impostor, by its place, the two numbers its holder may choose from. */
export function kesselWorth(cards, dice = {}) {
  const kinds = cards.map(kindOf), may = kinds.map((k, i) => (k === 7) ? dice[i] : [k]);
  let best = null;
  for ( let a of may[0] ) for ( let b of may[1] ) {
    if ( !a && !b ) return { name: "pure", place: 0, values: [0, 0], by: 0, keys: [] };
    a ||= b; b ||= a;
    const by = Math.abs(a - b), w = { name: by ? "off" : "sabacc", place: by ? 2 : 1, values: [a, b], by, keys: [-by, -(a + b)] };
    if ( !best || (beats(w, best) > 0) ) best = w;
  }
  return best;
}
const impostors = (cards, rng) => Object.fromEntries(cards.map((c, i) => [i, kindOf(c)]).filter(([, k]) => k === 7).map(([i]) => [i, twoDice(rng)]));
function kesselOdds(hand, others, { seen = [], tries = 1, runs = 500, rng = Math.random } = {}) {
  const gone = new Set([...hand, ...seen, ...others.flatMap(o => o.known ?? [])]), rest = [0, 1].map(c => kesselDeck(c).filter(x => !gone.has(x))), pick = l => l[Math.floor(rng() * l.length)];
  let sum = 0;
  for ( let i = 0; i < runs; i++ ) {
    const mine = kesselWorth(hand, impostors(hand, rng));
    // (Whoever ties for the best loses nothing.)
    if ( others.every(o => {
      let best = null;
      for ( let k = 0; k < tries; k++ ) { const h = [0, 1].map(c => o.known?.find(x => colourOf(x) === c) ?? pick(rest[c])), w = kesselWorth(h, impostors(h, rng)); if ( !best || (beats(w, best) > 0) ) best = w; }
      return beats(mine, best) >= 0;
    }) ) sum++;
  }
  return sum / runs;
}
/** The chance to hold a better card after a draw from a deck. */
export function kesselBetter(hand, c, seen = []) {
  const rest = kesselDeck(c).filter(x => !hand.includes(x) && !seen.includes(x)), mean = { 0: [3, 4], 1: [3, 4] }, now = kesselWorth(hand, mean);
  return rest.filter(x => beats(kesselWorth(hand.map((h, i) => (i === c) ? x : h), mean), now) > 0).length / rest.length;
}
const kesselShow = (pub, hid) => { pub.tops = hid.piles.map(p => p.at(-1) ?? null); for ( const s of pub.seats ) s.cards = s.in ? (hid.hands[s.id]?.length ?? 0) : 0; };
function kesselRound(pub, hid, rng) {
  Object.assign(pub, { hand: pub.hand + 1, round: 1, result: null });
  Object.assign(hid, { id: pub.id, hand: pub.hand, decks: [0, 1].map(c => shuffled(kesselDeck(c), rng)), hands: {}, drawn: null, peeks: [], notices: [] });
  for ( const s of inHand(pub) ) { s.staked = 0; hid.hands[s.id] = hid.decks.map(d => d.pop()); }
  hid.piles = hid.decks.map(d => [d.pop()]);
  pub.first = after(pub, pub.first); begin(pub, "trade"); kesselShow(pub, hid);
  return true;
}
function kesselOn(pub, hid, rng) {
  const here = inHand(pub);
  if ( here.length < 2 ) return kesselWon(pub, here[0]);
  const left = here.filter(s => !s.done);
  if ( left.length ) { do pub.turn = after(pub, pub.turn); while ( pub.seats[pub.turn].done ); kesselShow(pub, hid); return true; }
  if ( (pub.round >= 3) || !here.some(s => ["draw", "take", "keep"].includes(s.act)) ) return kesselJudge(pub, hid, rng);
  pub.round++; begin(pub, "trade"); kesselShow(pub, hid);
  return true;
}
function kesselJudge(pub, hid, rng) {
  const rows = inHand(pub).map(s => { const cards = hid.hands[s.id], dice = impostors(cards, rng); return { s, cards, dice, w: kesselWorth(cards, dice) }; }).sort((a, b) => beats(b.w, a.w)), top = rows[0].w;
  for ( const r of rows ) {
    r.won = !beats(r.w, top); r.tax = r.won ? 0 : Math.min(r.s.tokens, r.w.by || 1);
    r.s.tokens += r.won ? r.s.staked : -r.tax; r.lost = r.won ? 0 : r.s.staked + r.tax;
  }
  pub.result = { shown: rows.map(r => ({ id: r.s.id, cards: r.cards, dice: r.dice, values: r.w.values, name: r.w.name, by: r.w.by, won: r.won, lost: r.lost, left: r.s.tokens })), best: rows.filter(r => r.won).map(r => r.s.id), won: {}, sabacc: 0 };
  for ( const r of rows ) if ( !r.s.tokens ) { r.s.in = false; r.s.act = "broke"; }
  const here = inHand(pub);
  if ( here.length === 1 ) return kesselWon(pub, here[0]);
  pub.phase = "reveal"; pub.turn = -1;
  return true;
}
function kesselWon(pub, s) {
  pub.result = { shown: [], best: [], ...pub.result, champion: s.id, won: { [s.id]: pub.pot }, sabacc: 0 };
  s.chips += pub.pot;
  return finish(pub);
}
/** Everybody's buy-in goes into the pot, for whoever is left at the end. */
function stakes(pub, can, more) {
  Object.assign(pub, { pot: 0, result: null });
  for ( const s of pub.seats ) { Object.assign(s, { in: can.includes(s), put: 0, staked: 0, act: "", ...more }); if ( s.in ) { s.chips -= pub.buyIn; s.put = pub.buyIn; pub.pot += pub.buyIn; } }
}
const ready = pub => pub.seats.filter(s => s.sat && (s.chips >= pub.buyIn));
TABLES.kessel = {
  seats: [2, 8], hands: KESSEL, odds: kesselOdds, rounds: 3,
  deal(pub, hid, rng) {
    if ( pub.phase === "reveal" ) return kesselRound(pub, hid, rng);
    const can = ready(pub);
    if ( going(pub) || (can.length < 2) ) return false;
    stakes(pub, can, { tokens: 0 });
    for ( const s of can ) s.tokens = CHIPS;
    return kesselRound(pub, hid, rng);
  },
  /** act: draw or take (the discard) of colour c; after a draw, keep the new card or the old one. */
  play(pub, hid, s, act, rng) {
    const hand = hid.hands[s.id], c = act.c;
    if ( pub.phase === "pick" ) {
      const d = hid.drawn;
      if ( !["new", "old"].includes(act.keep) || (d?.id !== s.id) ) return false;
      const at = colourOf(d.card);
      hid.piles[at].push((act.keep === "new") ? hand.splice(at, 1, d.card)[0] : d.card);
      hid.drawn = null; pub.phase = "trade"; s.act = "draw"; s.done = true;
      return kesselOn(pub, hid, rng);
    }
    if ( act.do === "stand" ) { s.act = "stand"; s.done = true; return kesselOn(pub, hid, rng); }
    if ( !["draw", "take"].includes(act.do) || ![0, 1].includes(c) || (s.tokens < 1) || ((act.do === "take") && !hid.piles[c].length) ) return false;
    s.tokens--; s.staked++;
    if ( act.do === "take" ) { const got = hid.piles[c].pop(); hid.piles[c].push(hand.splice(c, 1, got)[0]); s.act = "take"; s.done = true; return kesselOn(pub, hid, rng); }
    if ( !hid.decks[c].length ) { const top = hid.piles[c].pop(); hid.decks[c] = shuffled(hid.piles[c], rng); hid.piles[c] = [top]; }
    hid.drawn = { id: s.id, card: hid.decks[c].pop() }; pub.phase = "pick"; kesselShow(pub, hid);
    return true;
  },
  thrown(pub, hid, s, why, rng) {
    const turn = pub.seats[pub.turn] === s;
    if ( turn && hid.drawn ) { hid.piles[colourOf(hid.drawn.card)].unshift(hid.drawn.card); hid.drawn = null; pub.phase = "trade"; }
    hid.hands[s.id].forEach((x, c) => hid.piles[c].unshift(x)); delete hid.hands[s.id];
    Object.assign(s, { in: false, tokens: 0, act: why, done: true });
    if ( !turn && (inHand(pub).length > 1) ) { kesselShow(pub, hid); return true; }
    return kesselOn(pub, hid, rng);
  },
  choose(pub, hid, s, rng) {
    const L = levelOf(pub, s), hand = hid.hands[s.id], others = inHand(pub).filter(o => o !== s).map(o => ({ known: known(hid, s.id, o.id) })), tops = hid.piles.map(p => p.at(-1)), good = h => kesselOdds(h, others, { seen: tops, tries: pub.round, runs: L.sharp ? 200 : 80, rng }) + (L.off * 0.5 * ((rng() * 2) - 1)), put = (c, x) => hand.map((h, i) => (i === c) ? x : h);
    if ( L.sharp ) return kesselThink(pub, hid, s, good, put);
    if ( pub.phase === "pick" ) return { do: "keep", keep: (good(put(colourOf(hid.drawn.card), hid.drawn.card)) > good(hand)) ? "new" : "old" };
    const now = good(hand), list = [{ act: { do: "stand" }, n: now }];
    if ( s.tokens ) for ( const c of [0, 1] ) {
      // A chip at risk is worth more to whoever has few.
      const price = 0.05 + (0.1 / s.tokens);
      if ( tops[c] !== undefined ) list.push({ act: { do: "take", c }, n: good(put(c, tops[c])) - price });
      const rest = kesselDeck(c).filter(x => !hand.includes(x) && (x !== tops[c])), tries = drawn(rest, 8, rng);
      list.push({ act: { do: "draw", c }, n: (tries.reduce((sum, x) => sum + Math.max(now, good(put(c, x))), 0) / tries.length) - price });
    }
    return pickOf(list.sort((a, b) => b.n - a.n), L, rng).act;
  }
};
/** A good player counts the chips: what each move is likely to cost in the end, the chips at risk and those a lost round takes. */
function kesselThink(pub, hid, s, good, put) {
  const hand = hid.hands[s.id], tops = hid.piles.map(p => p.at(-1)), mean = { 0: [2, 5], 1: [2, 5] }, memo = new Map();
  const loss = (h, staked) => { const key = h.map(kindOf).join(), [p, tax] = memo.get(key) ?? memo.set(key, [1 - good(h), kesselWorth(h, mean).by || 1]).get(key); return p * (staked + tax); };
  if ( pub.phase === "pick" ) return { do: "keep", keep: (loss(put(colourOf(hid.drawn.card), hid.drawn.card), s.staked) < loss(hand, s.staked)) ? "new" : "old" };
  const list = [{ act: { do: "stand" }, n: loss(hand, s.staked) }];
  if ( s.tokens ) for ( const c of [0, 1] ) {
    if ( tops[c] !== undefined ) list.push({ act: { do: "take", c }, n: loss(put(c, tops[c]), s.staked + 1) });
    const rest = kesselDeck(c).filter(x => !hand.includes(x) && (x !== tops[c])), stay = loss(hand, s.staked + 1);
    list.push({ act: { do: "draw", c }, n: rest.reduce((sum, x) => sum + Math.min(stay, loss(put(c, x), s.staked + 1)), 0) / rest.length });
  }
  return list.sort((a, b) => a.n - b.n)[0].act;
}

/* -------------------------------------------- */
/*  Pazaak                                      */
/* -------------------------------------------- */

/** A side card: 1000, plus 100 for a minus or 200 for one that may be either, plus its number * 10, plus which copy. */
export const sideOf = card => ({ v: Math.floor((card % 100) / 10), signs: [[1], [-1], [1, -1]][Math.floor((card - 1000) / 100)] });
const side = (kind, v, copy = 0) => 1000 + (kind * 100) + (v * 10) + copy;
/** What the four side cards are drawn from. */
export const SIDES = {
  starter: () => [1, 2, 3, 4, 5].flatMap(v => [side(0, v), side(0, v, 1)]),
  sorts: () => [0, 1, 2].flatMap(k => [1, 2, 3, 4, 5, 6].map(v => side(k, v)))
};
const mainDeck = () => Array.from({ length: 40 }, (_, i) => 1 + (i % 10));
export const totalOf = s => (s.board ?? []).reduce((sum, c) => sum + c.v, 0);
const SETS = 3, FULL = 9;

/** What a sensible player does. t: their total, n: cards before them, o: the other's total. */
function think(t, n, hand, o, stood) {
  const all = [{ t }, ...hand.flatMap((c, card) => { const x = sideOf(c); return x.signs.map(sign => ({ t: t + (x.v * sign), card, sign })); })].filter(x => x.t <= 20), as = (x, stop) => ({ do: stop ? "stand" : "end", ...((x.card === undefined) ? {} : { card: x.card, sign: x.sign }) });
  if ( !all.length ) return { do: "end" };
  const full = all.find(x => n + ((x.card === undefined) ? 0 : 1) >= FULL), high = [...all].sort((a, b) => b.t - a.t)[0];
  if ( full ) return as(full, false);
  if ( stood ) {
    const over = all.filter(x => x.t > o).sort((a, b) => (a.card !== undefined) - (b.card !== undefined) || (a.t - b.t))[0];
    if ( over ) return as(over, true);
    return (t > 20) ? as(high, false) : ((t === o) && (t >= 16)) ? { do: "stand" } : { do: "end" };
  }
  if ( t > 20 ) return as(high, high.t >= 17);
  if ( t >= 18 ) { const up = (t < 20) && all.find(x => x.t === 20); return up || (t === 20) ? as(up || all[0], true) : { do: "stand" }; }
  const up = (t >= 14) && all.filter(x => x.t >= 19).sort((a, b) => b.t - a.t)[0];
  return up ? as(up, true) : { do: (t >= 17) ? "stand" : "end" };
}
/** The chance to win this set after an act (without one: doing what is sensible). A tie counts for half. */
export function duelOdds(me, other, hand, act = null, { size = 4, seen = [], pool = "sorts", runs = 400, rng = Math.random } = {}) {
  const rest = mainDeck(), sides = SIDES[pool]().filter(c => !seen.includes(c));
  for ( const c of [...me.board, ...other.board] ) if ( !c.side ) { const i = rest.indexOf(c.v); if ( i >= 0 ) rest.splice(i, 1); }
  let sum = 0;
  for ( let r = 0; r < runs; r++ ) {
    const deck = shuffled(rest, rng), p = [{ t: totalOf(me), n: me.board.length, hand: [...hand], stood: false }, { t: totalOf(other), n: other.board.length, hand: [...seen, ...drawn(sides, Math.max(0, size - seen.length), rng)], stood: other.stood }];
    let i = 0, won = null, first = act;
    while ( won === null ) {
      const a = p[i], b = p[1 - i], does = first ?? think(a.t, a.n, a.hand, b.t, b.stood); first = null;
      if ( does.card !== undefined ) { a.t += sideOf(a.hand.splice(does.card, 1)[0]).v * does.sign; a.n++; }
      if ( a.t > 20 ) { won = 1 - i; break; }
      if ( a.n >= FULL ) { won = i; break; }
      if ( (does.do === "stand") || (a.t === 20) ) a.stood = true;
      if ( a.stood && b.stood ) { won = (a.t === b.t) ? 0.5 : (a.t > b.t) ? i : 1 - i; break; }
      if ( !b.stood ) i = 1 - i;
      p[i].t += deck.pop(); p[i].n++;
    }
    sum += 1 - won;
  }
  return sum / runs;
}
/** A good player tries every move in the mind, and gives up a side card only when it helps enough. */
function duelThink(pub, hid, s, o, rng) {
  const hand = hid.hands[s.id], t = totalOf(s), seen = known(hid, s.id, o.id), last = (s.sets === SETS - 1) || (o.sets === SETS - 1), worth = last ? 0.02 : 0.06;
  const list = [{}, ...hand.flatMap((c, card) => sideOf(c).signs.map(sign => ({ card, sign })))].flatMap(x => {
    const now = t + ((x.card === undefined) ? 0 : sideOf(hand[x.card]).v * x.sign);
    return (now > 20) ? [] : (now === 20) ? [{ do: "stand", ...x }] : [{ do: "end", ...x }, ...((now >= 12) ? [{ do: "stand", ...x }] : [])];
  });
  // (Early on there is nothing to think about.)
  if ( !list.length || ((t <= 10) && !o.stood) ) return null;
  return list.map(act => ({ act, n: duelOdds(s, o, hand, act, { size: hid.hands[o.id].length, seen, pool: pub.side, runs: 160, rng }) - ((act.card === undefined) ? 0 : worth) })).sort((a, b) => b.n - a.n)[0].act;
}
function newSet(pub, hid, rng) {
  pub.round++; pub.result = null; hid.deck = shuffled(mainDeck(), rng);
  for ( const s of inHand(pub) ) { s.board = []; s.stood = false; }
  pub.first = after(pub, pub.first); begin(pub, "trade");
  return nextCard(pub, hid);
}
function nextCard(pub, hid) { pub.seats[pub.turn].board.push({ v: hid.deck.pop() }); show(pub, hid); return true; }
function setWon(pub, hid, s, why) {
  const both = inHand(pub);
  pub.result = { set: pub.round, why, best: s ? [s.id] : [], totals: Object.fromEntries(both.map(x => [x.id, totalOf(x)])), shown: [], won: {}, sabacc: 0 };
  if ( s ) s.sets++;
  if ( (s?.sets ?? 0) >= SETS ) return matchWon(pub, s);
  pub.phase = "reveal"; pub.turn = -1; show(pub, hid);
  return true;
}
function matchWon(pub, s) { pub.result = { shown: [], sabacc: 0, best: [s.id], ...pub.result, champion: s.id, won: { [s.id]: pub.pot } }; s.chips += pub.pot; return finish(pub); }
TABLES.duel = {
  seats: [2, 2], hands: [], rounds: SETS,
  deal(pub, hid, rng) {
    if ( pub.phase === "reveal" ) return newSet(pub, hid, rng);
    const can = ready(pub);
    if ( going(pub) || (can.length !== 2) ) return false;
    stakes(pub, can, { sets: 0, board: [], stood: false });
    Object.assign(pub, { hand: pub.hand + 1, round: 0 });
    Object.assign(hid, { id: pub.id, hand: pub.hand, discard: [], hands: Object.fromEntries(can.map(s => [s.id, drawn(SIDES[pub.side](), 4, rng)])), peeks: [], notices: [] });
    return newSet(pub, hid, rng);
  },
  /** act: end or stand, with a side card first when there is a card (and its sign); or fold, which gives up the match. */
  play(pub, hid, s, act) {
    const other = inHand(pub).find(o => o !== s), hand = hid.hands[s.id];
    if ( act.do === "fold" ) { s.act = "gaveUp"; s.in = false; pub.result = null; return matchWon(pub, other); }
    if ( !["end", "stand"].includes(act.do) ) return false;
    if ( act.card !== undefined ) {
      const x = Number.isInteger(act.card) && (hand[act.card] !== undefined) ? sideOf(hand[act.card]) : null;
      if ( !x?.signs.includes(act.sign) ) return false;
      hand.splice(act.card, 1); s.board.push({ v: x.v * act.sign, side: true });
    }
    const t = totalOf(s);
    s.act = act.do;
    if ( t > 20 ) return setWon(pub, hid, other, "bust");
    if ( s.board.length >= FULL ) return setWon(pub, hid, s, "full");
    if ( (t === 20) || (act.do === "stand") ) { s.stood = true; s.act = "stand"; }
    if ( s.stood && other.stood ) { const o = totalOf(other); return setWon(pub, hid, (t === o) ? null : (t > o) ? s : other, (t === o) ? "tie" : "higher"); }
    if ( !other.stood ) pub.turn = after(pub, pub.turn);
    return nextCard(pub, hid);
  },
  thrown(pub, hid, s, why) { const other = inHand(pub).find(o => o !== s); s.act = why; s.in = false; delete hid.hands[s.id]; pub.result = null; return matchWon(pub, other); },
  choose(pub, hid, s, rng) {
    const o = inHand(pub).find(x => x !== s), hand = hid.hands[s.id], t = totalOf(s), L = levelOf(pub, s), usual = () => think(t, s.board.length, hand, totalOf(o), o.stood);
    if ( L.sharp ) return duelThink(pub, hid, s, o, rng) ?? usual();
    if ( !L.slip || (rng() >= L.slip) ) return usual();
    // One who slips: overlooks a side card that would save them, wastes one, stands too early or asks for a card too many.
    if ( t > 20 ) return (rng() < 0.4) ? { do: "end" } : usual();
    const waste = hand.map((c, card) => ({ card, sign: sideOf(c).signs[0], t: t + (sideOf(c).v * sideOf(c).signs[0]) })).filter(x => (x.t > t) && (x.t <= 20));
    if ( waste.length && (t >= 9) && (rng() < 0.4) ) { const x = waste[Math.floor(rng() * waste.length)]; return { do: (x.t >= 17) ? "stand" : "end", card: x.card, sign: x.sign }; }
    return (t >= 14) && (t < 17) ? { do: "stand" } : ((t === 17) || (t === 18)) ? { do: "end" } : usual();
  }
};
