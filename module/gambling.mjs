/**
 * Games of chance: the rules, with nothing of Foundry in them. The window is in gambling-window.mjs.
 *
 *   A quick game is one roll each, by the Gambling rules (Core Rulebook 47): a Wisdom check on the house's ladder (payout) or against
 *   the others at the table (versus), or in a game of pure chance a bare d20 on a ladder of its own. Cheating: Scum and Villainy, a use of Deception.
 *   The sabacc table is played with cards. What everybody may know of it is one object (pub); the deck, the hands and
 *   who looked at whose cards is another (hid), which never leaves the GM's client but for a player's own cards.
 *   play(pub, hid, seat, act) changes both and says whether that was allowed.
 *
 *   A card is a number: value * 10 + suit, so +7 of the second suit is 71 and −7 of it −71; the two sylops are 0 and 1.
 */
export const RUNGS = [{ from: -Infinity, times: 0 }, { from: 5, times: 0.5 }, { from: 10, times: 1 }, { from: 15, times: 2 }, { from: 20, times: 5 }, { from: 25, times: 10 }];
/** The same for games of pure chance: a d20 and nothing else. */
export const LUCK = [{ from: -Infinity, times: 0 }, { from: 16, times: 0.5 }, { from: 17, times: 1 }, { from: 18, times: 2 }, { from: 19, times: 5 }, { from: 20, times: 10 }];
/** The quick games. luck: nothing but luck, so nobody's Wisdom counts, nobody can cheat, and it is always played against the house. */
export const GAMES = { sabacc: {}, pazaak: {}, wheel: {}, cubes: { luck: true }, race: {} };
export const SECURITY = { common: 15, good: 25, best: 35 };

/* -------------------------------------------- */
/*  One roll each                               */
/* -------------------------------------------- */

/** The ladder a game is played on, and which rung of it a result lands on. */
export const ladderOf = game => GAMES[game]?.luck ? LUCK : RUNGS;
export const rungOf = (game, total) => ladderOf(game).findLastIndex(r => total >= r.from);
/** What someone is up or down against the house. */
export function payout(game, stake, total) {
  return Math.floor(stake * ladderOf(game)[rungOf(game, total)].times) - stake;
}

/** Everybody against everybody: list of { id, stake, total, out } (out: caught cheating). What each is up or down, and by which part of their stake. */
export function versus(list) {
  const fair = list.filter(p => !p.out), top = Math.max(...fair.map(p => p.total)), won = fair.filter(p => p.total === top);
  const rows = list.map(p => { const by = top - p.total, part = p.out ? 1 : (by >= 10) ? 1 : (by >= 5) ? 0.5 : 0; return { id: p.id, total: p.total, won: won.includes(p), part, net: -Math.ceil(p.stake * part) + 0 }; });
  if ( !won.length ) return rows.map(r => ({ ...r, net: 0 }));
  const winnings = rows.reduce((sum, r) => sum - r.net, 0), each = Math.floor(winnings / won.length);
  let odd = winnings - (each * won.length);
  for ( const r of rows ) if ( r.won ) { r.net = each + ((odd-- > 0) ? 1 : 0); r.part = 0; }
  return rows;
}

/** The chances against the house, in parts of 1: ahead, even, down; with a security DC, also caught. */
export function houseOdds(game, bonus, security = 0) {
  const out = { ahead: 0, even: 0, down: 0, caught: 0 };
  for ( let d = 1; d <= 20; d++ ) {
    const total = d + bonus;
    if ( security && (total <= security) ) { out.caught += 0.05; continue; }
    const net = payout(game, 100, total);
    out[(net > 0) ? "ahead" : net ? "down" : "even"] += 0.05;
  }
  return out;
}

/** The chance to have the best result of all, a tie counting for its share. */
export function bestOdds(bonus, others) {
  let sum = 0;
  for ( let d = 1; d <= 20; d++ ) {
    // The others one after another: how likely it is that so many tie, and nobody beats it.
    let ties = [1];
    for ( const o of others ) {
      const need = d + bonus - o, below = Math.min(20, Math.max(0, need - 1)) / 20, same = ((need >= 1) && (need <= 20)) ? 0.05 : 0;
      ties = Array.from({ length: ties.length + 1 }, (_, i) => ((ties[i] ?? 0) * below) + ((ties[i - 1] ?? 0) * same));
    }
    sum += ties.reduce((s, p, i) => s + (p / (i + 1)), 0) / 20;
  }
  return sum;
}

/** How well somebody reads a hand, by their bonus to gamble: 0 a feeling, 1 in quarters, 2 in tenths and what each choice would do. */
export const readOf = bonus => (bonus >= 5) ? 2 : (bonus >= 2) ? 1 : 0;
/** A chance as somebody who reads so well sees it: { word } or { word, n, of }. */
export function vague(chance, read) {
  const word = (chance < 0.2) ? "long" : (chance < 0.4) ? "poor" : (chance < 0.6) ? "even" : (chance < 0.8) ? "good" : "strong";
  if ( !read ) return { word };
  const of = (read === 1) ? 4 : 10;
  return { word, n: Math.min(of, Math.max(0, Math.round(chance * of))), of };
}

/* -------------------------------------------- */
/*  Cards                                       */
/* -------------------------------------------- */

export const valueOf = card => (Math.abs(card) < 10) ? 0 : Math.trunc(card / 10);
export const suitOf = card => Math.abs(card) % 10;
export const newDeck = () => { const out = [0, 1]; for ( let v = 1; v <= 10; v++ ) for ( let s = 0; s < 3; s++ ) out.push((v * 10) + s, -((v * 10) + s)); return out; };
export function shuffled(cards, rng = Math.random) { const out = [...cards]; for ( let i = out.length - 1; i > 0; i-- ) { const j = Math.floor(rng() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; } return out; }
export const sumOf = hand => hand.reduce((sum, c) => sum + valueOf(c), 0);

/** The hands that have a name, best first. */
export const HANDS = ["pure", "full", "fleet", "dual", "idiots", "prime", "yeehaa", "rhylet", "rhoon", "staves", "squadron", "wizard", "khyron", "trill", "two", "pair", "zero", "off"];
/** What a hand is worth: its place in HANDS, and what settles it between two alike (higher is better). Compare with beats(). */
export function worth(hand) {
  const v = hand.map(valueOf), sum = sumOf(hand), sorted = [...v].sort((a, b) => a - b), is = (...want) => (v.length === want.length) && (want.sort((a, b) => a - b).every((x, i) => x === sorted[i]) || want.map(x => -x).sort((a, b) => a - b).every((x, i) => x === sorted[i]));
  const plus = v.filter(x => x > 0), high = Math.max(0, ...plus), positive = plus.reduce((s, x) => s + x, 0), tie = [v.length, positive, high], say = (name, ...first) => ({ name, place: HANDS.indexOf(name), sum, keys: [...first, ...tie] });
  // (Not worth zero, and so never the sabacc pot.)
  if ( (v.length === 3) && [0, 2, 3].every((x, i) => x === sorted[i]) ) return say("idiots");
  if ( sum ) return { name: "off", place: HANDS.indexOf("off"), sum, keys: [-Math.abs(sum), Number(sum > 0), v.length, positive, high] };
  const wild = v.filter(x => !x).length, many = new Map();
  for ( const x of v ) if ( x ) many.set(Math.abs(x), (many.get(Math.abs(x)) ?? 0) + 1);
  const least = n => Math.min(...[...many].filter(([, c]) => c >= n).map(([x]) => x)), pairs = [...many].filter(([, c]) => c >= 2).map(([x]) => x).sort((a, b) => a - b), four = least(4), run = [...many.keys()].sort((a, b) => a - b);
  const inRow = n => !wild && (v.length === n) && (run.length === n) && (run.at(-1) - run[0] === n - 1);
  if ( (v.length === 2) && (wild === 2) ) return say("pure");
  if ( is(0, 10, 10, -10, -10) ) return say("full");
  if ( wild && Number.isFinite(four) ) return say("fleet", -four);
  if ( wild && (pairs.length === 2) ) return say("dual", -pairs[0], -pairs[1]);
  if ( is(-10, 0, 10) ) return say("prime");
  if ( wild && pairs.length ) return say("yeehaa", -pairs[0]);
  if ( (v.length === 5) && (many.size === 2) && Number.isFinite(least(3)) && (pairs.length === 2) ) {
    const x = least(3), y = pairs.find(p => p !== x), of = n => new Set(v.filter(c => Math.abs(c) === n).map(Math.sign));
    if ( (of(x).size === 1) && (of(y).size === 1) ) return say("rhylet", -x);
  }
  if ( inRow(5) ) return say("rhoon", -run[0]);
  if ( is(7, -8, -9, 10) ) return say("staves");
  if ( Number.isFinite(four) ) return say("squadron", -four);
  if ( is(1, 2, 3, 4, -10) ) return say("wizard");
  if ( inRow(4) ) return say("khyron", -run[0]);
  if ( is(1, 2, -3) ) return say("trill");
  if ( pairs.length === 2 ) return say("two", -pairs[0], -pairs[1]);
  if ( pairs.length ) return say("pair", -pairs[0]);
  return say("zero");
}
/** Above 0 when the first is the better hand, 0 when nothing tells them apart. */
export function beats(a, b) {
  if ( a.place !== b.place ) return b.place - a.place;
  for ( let i = 0; i < a.keys.length; i++ ) if ( a.keys[i] !== b.keys[i] ) return a.keys[i] - b.keys[i];
  return 0;
}

/**
 * How likely a hand is the best one if the cards went down now, as far as its holder can know.
 * others: for each of them { size, known: [cards of theirs that were seen] }; tries: how often they have been able to make their hand better.
 * pub: the table, when it is another game than Corellian Spike.
 */
export function handOdds(hand, others, { seen = [], tries = 1, runs = 500, rng = Math.random, pub = null } = {}) {
  if ( !others.length ) return 1;
  const R = rulesOf(pub);
  if ( R.odds ) return R.odds(hand, others, { seen, tries, runs, rng });
  const mine = R.worth(hand, pub), guess = guesser(hand, others, seen, pub, rng);
  let sum = 0;
  for ( let i = 0; i < runs; i++ ) {
    let ties = 1, beaten = false;
    for ( const o of others ) {
      let best = null;
      for ( let k = 0; k < tries; k++ ) { const w = guess(o); if ( !best || (beats(w, best) > 0) ) best = w; }
      const by = beats(mine, best);
      if ( by < 0 ) { beaten = true; break; }
      if ( !by ) ties++;
    }
    if ( !beaten && !mine.bust ) sum += 1 / ties;
  }
  return sum / runs;
}
/** A hand that somebody else may hold, by what is known of it. */
function guesser(hand, others, seen, pub, rng) {
  const R = rulesOf(pub), gone = new Set([...hand, ...seen, ...others.flatMap(o => o.known ?? [])]), rest = R.deck().filter(c => !gone.has(c));
  return o => { const cards = drawn(rest, Math.max(0, (R.dealt5 ? 5 : o.size) - (o.known?.length ?? 0)), rng).concat(o.known ?? []); return R.worth(R.best ? R.best(cards, pub) : cards, pub); };
}
/** To weigh many hands against the same others: gives a function that says how likely a hand is to beat them all. */
export function sizeUp(hand, others, { seen = [], tries = 1, runs = 200, rng = Math.random, pub = null } = {}) {
  const R = rulesOf(pub), guess = guesser(hand, others, seen, pub, rng), better = (a, b) => (!a || (beats(b, a) > 0)) ? b : a;
  const tops = Array.from({ length: runs }, () => { let best = null; for ( const o of others ) for ( let k = 0; k < tries; k++ ) best = better(best, guess(o)); return best; }).sort(beats);
  // (How many of them this one beats, and half of those it only equals.)
  const below = (w, equal) => { let a = 0, b = tops.length; while ( a < b ) { const m = (a + b) >> 1, by = beats(w, tops[m]); if ( (by > 0) || (equal && !by) ) a = m + 1; else b = m; } return a; };
  return cards => { const w = R.worth(cards, pub); return w.bust ? 0 : (below(w, false) + below(w, true)) / (2 * runs); };
}
export function drawn(rest, n, rng) { const out = []; while ( out.length < n ) { const c = rest[Math.floor(rng() * rest.length)]; if ( !out.includes(c) ) out.push(c); } return out; }

/** What could be done on one's turn with the cards, each with the hand it makes: the new card is any not seen yet. */
export function trades(hand, top) {
  const out = [{ do: "stand" }, { do: "draw" }];
  if ( top != null ) out.push({ do: "take" });
  hand.forEach((c, i) => { out.push({ do: "swap", card: i }); if ( top != null ) out.push({ do: "swapTop", card: i }); });
  return out;
}
/** Every hand that a trade may lead to. field: cards of theirs that stay whatever happens. */
export function leadsTo(hand, top, act, seen = [], pub = null, field = []) {
  const without = [...hand.filter((c, i) => i !== act.card), ...field], whole = [...hand, ...field], rest = () => { const gone = new Set([...whole, ...seen, top]); return rulesOf(pub).deck().filter(c => !gone.has(c)); };
  switch ( act.do ) {
    case "draw": return rest().map(c => [...whole, c]);
    case "swap": return rest().map(c => [...without, c]);
    case "take": return [[...whole, top]];
    case "swapTop": return [[...without, top]];
    default: return [whole];
  }
}
/** The chance that a trade makes the hand a better one. */
export function betterOdds(hand, top, act, seen = [], pub = null, field = []) { const R = rulesOf(pub), now = R.worth([...hand, ...field], pub), all = leadsTo(hand, top, act, seen, pub, field); return all.filter(h => beats(R.worth(h, pub), now) > 0).length / all.length; }

/* -------------------------------------------- */
/*  The card table                              */
/* -------------------------------------------- */

/**
 * The games played card by card. Corellian Spike is here, the others in gambling-games.mjs, which adds itself.
 *   seats: [least, most]   hands: the names of its hands, best first   deck()   worth(cards, pub): { name, place, sum, keys, bust }
 *   Those with bets (bets: true) share the engine below and say: dealt, open (a discard lies face up), prices(one), trade(), after() each trade,
 *   round() when a round's bets are in, over(), takes(worth) the sabacc pot, demise (a tie draws one more card each).
 *   The others have a deal(), play(), thrown() and choose() of their own.
 */
export const TABLES = {};
export const rulesOf = pub => TABLES[pub?.game ?? "spike"];
export const ROUNDS = 3;
/** Whether a hand (or a match) is under way, and whether somebody may act in it now. */
export const going = pub => !["seats", "show"].includes(pub.phase);
export const active = pub => ["trade", "bet", "pick"].includes(pub.phase);
/** What things cost at a table with this buy-in. */
export function prices(buyIn, game = "spike") { const one = Math.max(1, Math.round(buyIn / 20)), R = TABLES[game]; return { one, ante: buyIn, sabacc: 0, draw: 0, take: 0, fold: 0, ...R.prices?.(one) }; }
/** What somebody must have on the table to be dealt in. */
export const entry = pub => { const p = prices(pub.buyIn, pub.game); return p.ante + p.sabacc; };
export const newTable = ({ id, game = "spike", buyIn, seats, cheat = true, side = "sorts" }) => ({ id, kind: "table", game, buyIn, cheat, side, hand: 0, first: -1, round: 0, phase: "seats", turn: -1, call: 0, pot: 0, sabacc: 0, top: null, deck: 0, dice: null, result: null, called: "", target: null, v: 0,
  seats: seats.map(s => ({ npc: false, auto: false, sly: false, ...s, chips: 0, in: false, sat: false, bet: 0, staked: 0, put: 0, cards: 0, act: "", by: 0, done: false, field: [] })) });
export const newHidden = id => ({ id, hand: 0, deck: [], discard: [], hands: {}, peeks: [], notices: [] });

export const inHand = pub => pub.seats.filter(s => s.in);
/** Everything somebody holds: the hand and what lies open before them. */
export const holding = (hid, s) => [...(hid.hands[s.id] ?? []), ...(s.field ?? [])];
/** Credits from a seat into the pot. */
function pay(pub, s, amount, { bet = false } = {}) {
  const n = Math.min(s.chips, Math.max(0, amount));
  s.chips -= n; pub.pot += n; s.put += n;
  if ( bet ) { s.bet += n; s.staked += n; }
  return n;
}
export function dealCard(pub, hid, rng) {
  if ( !hid.deck.length ) { const top = hid.discard.pop(); hid.deck = shuffled(hid.discard, rng); hid.discard = (top === undefined) ? [] : [top]; if ( !hid.deck.length ) hid.deck = hid.discard.splice(0); }
  return hid.deck.pop();
}
export const show = (pub, hid) => { pub.top = rulesOf(pub).open ? (hid.discard.at(-1) ?? null) : null; pub.deck = hid.deck.length; for ( const s of pub.seats ) s.cards = s.in ? (hid.hands[s.id]?.length ?? 0) : 0; };
export const twoDice = rng => [1, 2].map(() => 1 + Math.floor(rng() * 6));

/** Deal a hand to everybody who sits and can pay to be in it. */
export function deal(pub, hid, rng = Math.random) {
  const R = rulesOf(pub);
  if ( R.deal ) return R.deal(pub, hid, rng);
  const p = prices(pub.buyIn, pub.game), can = pub.seats.filter(s => s.sat && (s.chips >= p.ante + p.sabacc));
  if ( going(pub) || (can.length < 2) ) return false;
  Object.assign(pub, { hand: pub.hand + 1, round: 1, pot: 0, dice: null, result: null, called: "", target: null });
  Object.assign(hid, { id: pub.id, hand: pub.hand, deck: shuffled(R.deck(), rng), discard: [], hands: {}, peeks: [], notices: [] });
  for ( const s of pub.seats ) {
    Object.assign(s, { in: can.includes(s), bet: 0, staked: 0, put: 0, act: "", by: 0, done: false, field: [], kept: 0, moved: "" });
    if ( !s.in ) continue;
    pay(pub, s, p.ante); s.chips -= p.sabacc; pub.sabacc += p.sabacc;
  }
  for ( let i = 0; i < R.dealt; i++ ) for ( const s of can ) (hid.hands[s.id] ??= []).push(dealCard(pub, hid, rng));
  if ( R.open ) hid.discard.push(dealCard(pub, hid, rng));
  R.start?.(pub, hid, rng);
  pub.first = after(pub, pub.first);
  begin(pub, "trade"); show(pub, hid);
  return true;
}
/** The next seat still in the hand after this one. */
export function after(pub, i) { const n = pub.seats.length; for ( let k = 1; k <= n; k++ ) { const j = (((i + k) % n) + n) % n; if ( pub.seats[j].in ) return j; } return -1; }
export function begin(pub, phase) {
  pub.phase = phase; pub.call = 0;
  for ( const s of pub.seats ) { s.done = false; s.bet = 0; s.moved = ""; if ( s.in ) { s.act = ""; s.by = 0; } }
  pub.turn = pub.seats[pub.first]?.in ? pub.first : after(pub, pub.first);
}

/** What may be bet: to call, the raises worth offering, and everything. */
export function bets(pub, s) {
  const owed = Math.max(0, pub.call - s.bet), all = s.bet + s.chips, step = Math.max(pub.call, prices(pub.buyIn, pub.game).ante), others = Math.max(0, ...pub.seats.filter(o => o.in && (o !== s)).map(o => o.bet + o.chips));
  // (More than anybody else can meet is a bet with nobody.)
  const most = Math.min(all, others);
  return { owed: Math.min(owed, s.chips), short: s.chips < owed, raises: [...new Set([pub.call + step, pub.call + (step * 3)])].filter(n => n < most), all: (most > pub.call) ? most : 0 };
}
/** Whether somebody may call the hand: one more round of bets, and the cards go down. */
export const mayEnd = pub => !!rulesOf(pub).callFrom && (pub.phase === "bet") && !pub.called && (pub.round >= rulesOf(pub).callFrom);

/** One does something. act: { do, card, to }. False: not now, or not with so few credits. */
export function play(pub, hid, id, act, rng = Math.random) {
  const s = pub.seats[pub.turn], R = rulesOf(pub);
  if ( !s || (s.id !== id) || !active(pub) || (hid.hand !== pub.hand) ) return false;
  if ( R.play ) return R.play(pub, hid, s, act, rng);
  const p = prices(pub.buyIn, pub.game), trade = pub.phase === "trade";
  if ( act.do === "fold" ) { s.act = "fold"; s.by = pay(pub, s, p.fold); leave(pub, hid, s); return onward(pub, hid, rng); }
  if ( trade ) {
    const cost = { draw: p.draw, take: p.take }[act.do] ?? 0;
    if ( s.chips < cost ) return false;
    const did = R.trade(pub, hid, s, act, rng);
    if ( !did ) return false;
    // (Something done besides, and it is still their turn.)
    if ( did === "more" ) { show(pub, hid); return true; }
    pay(pub, s, cost);
  } else {
    const b = bets(pub, s);
    if ( act.do === "end" ) { if ( !mayEnd(pub) ) return false; pub.called = s.id; pay(pub, s, b.owed, { bet: true }); }
    else if ( act.do === "call" ) act = { do: (b.owed || b.short) ? "call" : "check" }, pay(pub, s, b.owed, { bet: true });
    else if ( act.do === "raise" ) {
      const to = Math.floor(act.to);
      if ( !(to > pub.call) || (to > s.bet + s.chips) || (to > Math.max(b.all, ...b.raises)) ) return false;
      pay(pub, s, to - s.bet, { bet: true }); pub.call = s.bet;
      for ( const o of pub.seats ) if ( o !== s ) o.done = false;
    } else return false;
  }
  s.act = act.do; s.by = trade ? 0 : s.bet; s.done = true;
  if ( trade ) R.after?.(pub, hid, rng);
  return onward(pub, hid, rng);
}
/** Out of this hand: the cards go under the discards. What was put in the pot stays there. */
export function leave(pub, hid, s) { s.in = false; hid.discard.unshift(...holding(hid, s)); s.field = []; delete hid.hands[s.id]; }
/** The GM takes someone out of the hand: caught cheating, or gone. */
export function throwOut(pub, hid, id, why = "thrown", rng = Math.random) {
  const s = pub.seats.find(x => x.id === id), R = rulesOf(pub);
  if ( !s?.in || !active(pub) ) return false;
  if ( R.thrown ) return R.thrown(pub, hid, s, why, rng);
  const turn = pub.seats[pub.turn] === s;
  s.act = why; s.by = 0; leave(pub, hid, s);
  if ( turn || (inHand(pub).length < 2) ) return onward(pub, hid, rng);
  // (They were the last still to act.)
  if ( !waiting(pub).length ) return onward(pub, hid, rng);
  show(pub, hid);
  return true;
}
/** Who has yet to act before this part of the round is over. */
const waiting = pub => inHand(pub).filter(s => !s.done && ((pub.phase === "trade") || s.chips));

/** On to the next in turn, the next part of the round, the next round or the end. */
function onward(pub, hid, rng) {
  const here = inHand(pub);
  if ( here.length < 2 ) return end(pub, hid, rng);
  let left = waiting(pub);
  // Nobody left to bet with: whoever still could has met every bet already.
  if ( (pub.phase === "bet") && (here.filter(s => s.chips).length < 2) && left.every(s => s.bet >= pub.call) ) left = [];
  if ( left.length ) { let i = pub.turn; do i = after(pub, i); while ( !left.includes(pub.seats[i]) ); pub.turn = i; show(pub, hid); return true; }
  if ( pub.phase === "trade" ) {
    begin(pub, "bet");
    // (With one or none who has credits left, there is nothing to bet.)
    if ( here.filter(s => s.chips).length < 2 ) return nextRound(pub, hid, rng);
    if ( !pub.seats[pub.turn].chips ) { let i = pub.turn; do i = after(pub, i); while ( !pub.seats[i].chips ); pub.turn = i; }
    show(pub, hid); return true;
  }
  return nextRound(pub, hid, rng);
}
function nextRound(pub, hid, rng) {
  const R = rulesOf(pub);
  R.round(pub, hid, rng);
  if ( R.over(pub) ) return end(pub, hid, rng);
  pub.round++; begin(pub, "trade"); show(pub, hid);
  return true;
}
/** Two dice: alike, and every hand is dealt again at its size. (What lies in somebody's field stays.) */
export function rollShift(pub, hid, rng) {
  const d = twoDice(rng), again = d[0] === d[1];
  pub.dice = { round: pub.round, d, again };
  if ( !again ) return;
  const size = Object.fromEntries(Object.entries(hid.hands).map(([k, h]) => [k, h.length]));
  hid.deck = shuffled([...hid.deck, ...hid.discard, ...Object.values(hid.hands).flat()], rng); hid.discard = []; hid.peeks = hid.peeks.map(x => ({ ...x, card: null }));
  for ( const k of Object.keys(size) ) hid.hands[k] = Array.from({ length: size[k] }, () => dealCard(pub, hid, rng));
  if ( rulesOf(pub).open ) hid.discard.push(dealCard(pub, hid, rng));
}

/** Somebody wins: the last one left, or the best hand of those who show theirs. */
function end(pub, hid, rng) {
  const R = rulesOf(pub), here = inHand(pub), won = {}, give = (list, amount) => { const each = Math.floor(amount / list.length); let odd = amount - (each * list.length); for ( const s of list ) won[s.id] = (won[s.id] ?? 0) + each + ((odd-- > 0) ? 1 : 0); };
  show(pub, hid);
  if ( here.length === 1 ) { give(here, pub.pot); pub.result = { shown: [], won, sabacc: 0, best: [here[0].id] }; }
  else {
    let rows = here.map(s => { const cards = holding(hid, s); return { s, cards, w: R.worth(cards, pub), luck: rng() }; });
    rows.sort((a, b) => beats(b.w, a.w) || (b.luck - a.luck));
    // Nothing between the best: each draws a card.
    const tied = rows.filter(r => !beats(r.w, rows[0].w));
    let blind = tied.length > 1;
    if ( blind && R.demise && !rows[0].w.bust ) {
      for ( const r of tied ) { r.extra = dealCard(pub, hid, rng); r.now = R.worth([...r.cards, r.extra], pub); }
      const live = tied.filter(r => !r.now.bust).sort((a, b) => beats(b.now, a.now) || (b.luck - a.luck)), dead = tied.filter(r => r.now.bust), rest = rows.slice(tied.length);
      rows = live.length ? [...live, ...dead, ...rest] : [...rest.filter(r => !r.w.bust), ...dead, ...rest.filter(r => r.w.bust)];
    }
    const best = rows[0], none = !!best.w.bust, paid = {}, pot = pub.pot;
    let sabacc = 0;
    if ( none ) { pub.sabacc += pub.pot; blind = false; }
    else {
      // Who bet less than others wins from each no more than they bet themselves. What is no bet goes to the best hand.
      const bettors = pub.seats.filter(s => s.staked), steps = [...new Set(here.map(s => s.staked))].filter(Boolean).sort((a, b) => a - b);
      let below = 0, left = pub.pot;
      for ( const step of steps ) {
        const share = s => Math.max(0, Math.min(s.staked, step) - below), layer = bettors.reduce((sum, s) => sum + share(s), 0), who = rows.find(r => !r.w.bust && (r.s.staked >= step));
        // (Nobody who met this bet has a hand that can win it.)
        if ( who ) give([who.s], layer); else for ( const s of bettors ) if ( share(s) ) give([s], share(s));
        left -= layer; below = step;
      }
      give([best.s], left);
      if ( R.takes?.(best.w) ) { sabacc = pub.sabacc; pub.sabacc = 0; won[best.s.id] += sabacc; }
    }
    pub.result = { shown: rows.map(r => ({ id: r.s.id, cards: r.cards, sum: r.w.sum, name: r.w.name, extra: r.extra ?? null })), won, sabacc, best: none ? [] : [best.s.id], blind, paid, none, target: pub.target };
    for ( const s of pub.seats ) s.chips += won[s.id] ?? 0;
    // Whoever went bust pays as much as was in the pot, or all they have.
    if ( !none ) for ( const r of rows ) if ( r.w.bust ) { const n = Math.min(r.s.chips, pot); r.s.chips -= n; pub.sabacc += n; paid[r.s.id] = n; }
    return finish(pub);
  }
  for ( const s of pub.seats ) s.chips += won[s.id] ?? 0;
  return finish(pub);
}
export function finish(pub) { pub.pot = 0; pub.phase = "show"; pub.turn = -1; pub.call = 0; return true; }

/** The hand is called off: everybody has back what they put in. */
export function callOff(pub, hid) {
  if ( !going(pub) ) return false;
  for ( const s of pub.seats ) { s.chips += s.put; s.put = 0; s.in = false; s.act = ""; s.cards = 0; s.field = []; }
  Object.assign(pub, { pot: 0, phase: "seats", turn: -1, call: 0, top: null, dice: null, result: null, target: null, called: "" }); hid.hands = {};
  return true;
}
/** The table closes: what is in the sabacc pot is shared by those who sit. */
export function closing(pub, hid) {
  callOff(pub, hid);
  const here = pub.seats.filter(s => s.sat);
  if ( here.length ) { const each = Math.floor(pub.sabacc / here.length); let odd = pub.sabacc - (each * here.length); for ( const s of here ) s.chips += each + ((odd-- > 0) ? 1 : 0); }
  pub.sabacc = 0;
}

TABLES.spike = {
  seats: [2, 8], bets: true, dealt: 2, open: true, hands: HANDS, deck: newDeck, worth: hand => worth(hand), rounds: ROUNDS,
  prices: one => ({ ante: one * 2, sabacc: one, draw: one, take: one * 2, fold: one }),
  takes: w => !w.sum, round: rollShift, over: pub => pub.round >= ROUNDS,
  trade(pub, hid, s, act, rng) {
    const hand = hid.hands[s.id], has = Number.isInteger(act.card) && (act.card >= 0) && (act.card < hand.length), top = hid.discard.at(-1);
    switch ( act.do ) {
      case "stand": break;
      case "draw": hand.push(dealCard(pub, hid, rng)); break;
      case "take": if ( top === undefined ) return false; hand.push(hid.discard.pop()); break;
      case "swap": { if ( !has ) return false; const got = dealCard(pub, hid, rng); hid.discard.push(hand.splice(act.card, 1, got)[0]); break; }
      case "swapTop": if ( !has || (top === undefined) ) return false; hid.discard.pop(); hid.discard.push(hand.splice(act.card, 1, top)[0]); break;
      default: return false;
    }
    return true;
  }
};

/* -------------------------------------------- */
/*  A look at somebody's cards                  */
/* -------------------------------------------- */

export const mayPeek = (pub, hid, id) => pub.cheat && active(pub) && !!pub.seats.find(s => s.id === id)?.in && !hid.peeks.some(p => p.by === id);
/** by looks at one card of of's. noticed: whoever saw it. */
export function peek(pub, hid, by, of, noticed, rng = Math.random) {
  if ( !mayPeek(pub, hid, by) || (by === of) || !hid.hands[of]?.length ) return false;
  const card = hid.hands[of][Math.floor(rng() * hid.hands[of].length)];
  hid.peeks.push({ by, of, card });
  for ( const to of noticed ) hid.notices.push({ to, by, of });
  return card;
}
/** The cards somebody has seen of another's hand, as long as they are still in it. */
export const known = (hid, by, of) => hid.peeks.filter(p => (p.by === by) && (p.of === of) && (p.card !== null) && hid.hands[of]?.includes(p.card)).map(p => p.card);

/* -------------------------------------------- */
/*  Throwing somebody off their game            */
/* -------------------------------------------- */

/** For how long it lasts: this hand, or in pazaak this set. */
const span = pub => (pub.game === "duel") ? `${pub.hand}.${pub.round}` : `${pub.hand}`;
/** What was tried in this hand, for everybody to know: { by, of, ok }. */
export const talk = pub => (pub.talk ?? []).filter(t => t.at === span(pub));
export const shaken = (pub, id) => talk(pub).some(t => (t.of === id) && t.ok);
/** Each may try it once a hand, on anybody who is not off their game already. */
export const mayDistract = (pub, by, of) => active(pub) && (by !== of) && [by, of].every(id => pub.seats.find(s => s.id === id)?.in) && !talk(pub).some(t => t.by === by) && !shaken(pub, of);
export function distract(pub, by, of, ok) { if ( !mayDistract(pub, by, of) ) return false; pub.talk = [...talk(pub), { at: span(pub), by, of, ok }]; return true; }

/* -------------------------------------------- */
/*  Those who play by themselves                */
/* -------------------------------------------- */

/**
 * How well they play (seat.level). None of them knows more than a player in that seat would.
 *   off: how far they may misjudge a chance   hope: how much too well they think of it   slip: how often a move is not their best one
 *   bluff: how often a bad hand is played as a good one   sharp: thinks each move through to who wins, and minds what the others bet
 */
export const LEVELS = {
  beginner: { off: 0.25, hope: 0.12, slip: 0.35, bluff: 0.12, press: 0.45, sharp: false },
  regular: { off: 0, hope: 0.05, slip: 0, bluff: 0.07, press: 0.6, sharp: false },
  expert: { off: 0, hope: 0, slip: 0, bluff: 0.1, press: 0.9, sharp: true }
};
/** A beginner who has been thrown off. */
const LOST = { off: 0.4, hope: 0.2, slip: 0.6, bluff: 0.2, press: 0.3, sharp: false };
export const levelOf = (pub, s) => { const all = [LOST, ...Object.values(LEVELS)], at = Object.hasOwn(LEVELS, s?.level ?? "") ? Object.keys(LEVELS).indexOf(s.level) + 1 : 2; return all[at - (shaken(pub, s.id) ? 1 : 0)]; };
/** The best of a list, best first; or, when they slip, one of the next. */
export const pickOf = (list, L, rng) => ((list.length > 1) && L.slip && (rng() < L.slip)) ? list[1 + Math.floor(rng() * Math.min(2, list.length - 1))] : list[0];

/** How good a hand feels: 1 the best there is, 0 hopeless. */
const feel = hand => { const w = worth(hand); return (w.name === "off") ? 0.55 * Math.exp(-Math.abs(w.sum) / 3) : 0.7 + (0.3 * (1 - (w.place / HANDS.length))); };
/** The trade that promises most. cost: what somebody minds paying for each. */
export function bestTrade(hand, list, { top = null, pub = null, field = [], cost = {}, feels = feel, rng = Math.random, level = LEVELS.regular } = {}) {
  const rated = list.map(t => { const all = leadsTo(hand, top, t, [], pub, field); return { t, worth: (all.reduce((sum, h) => sum + feels(h), 0) / all.length) - (cost[t.do] ?? 0) + (rng() * 0.02) }; });
  return pickOf(rated.sort((a, b) => b.worth - a.worth), level, rng).t;
}
/** What they know of the others: how many cards each holds, and which of them. */
export const rivals = (pub, hid, id) => inHand(pub).filter(o => o.id !== id).map(o => ({ size: (hid.hands[o.id]?.length ?? 0) + o.field.length, known: [...known(hid, id, o.id), ...o.field] }));
/** What somebody who plays by themselves does now. */
export function choose(pub, hid, id, rng = Math.random) {
  const s = pub.seats.find(x => x.id === id), hand = hid.hands[id], R = rulesOf(pub), p = prices(pub.buyIn, pub.game), top = pub.top, L = levelOf(pub, s);
  if ( R.choose && ((pub.phase !== "bet") || !R.bets) ) return R.choose(pub, hid, s, rng);
  const others = rivals(pub, hid, id), known = { seen: (top === null) ? [] : [top], tries: Math.min(4, 1 + pub.round), runs: 200, rng, pub };
  if ( pub.phase === "trade" ) return bestTrade(hand, trades(hand, top).filter(t => s.chips >= ({ draw: p.draw, take: p.take }[t.do] ?? 0)), { top, cost: { draw: 0.02, take: 0.03 }, rng, level: L, ...(L.sharp ? { pub, feels: sizeUp(hand, others, known) } : {}) });
  const b = bets(pub, s), price = b.owed / Math.max(1, pub.pot + b.owed), mood = rng(), fair = 1 / (others.length + 1);
  let chance = (L.sharp && R.foresee) ? R.foresee(pub, hid, s, others, known) : handOdds(holding(hid, s), others, known);
  // Whoever raises likely has something: a good player thinks less of their own hand then.
  if ( L.sharp && b.owed ) chance *= 1 - Math.min(0.3, price * 0.6);
  chance = Math.min(1, Math.max(0, chance + (L.off * ((rng() * 2) - 1))));
  if ( mayEnd(pub) && ((chance > fair * 1.3) ? (rng() < 0.7) : !L.sharp && (rng() < 0.12 * (pub.round - R.callFrom))) && (chance + L.hope > price) ) return { do: "end" };
  // A fair share or more is worth a raise; now and then a bad hand is played as a good one.
  if ( b.raises.length && (s.bet < p.ante * 4) && ((chance > fair * 1.5) ? (mood < L.press) : (mood < L.bluff) && (!L.sharp || (!b.owed && (others.length < 3)))) ) return { do: "raise", to: ((chance > 0.8) && (mood < 0.25)) ? b.raises.at(-1) : b.raises[0] };
  return (!b.owed || (chance + L.hope > price)) ? { do: "call" } : { do: "fold" };
}
