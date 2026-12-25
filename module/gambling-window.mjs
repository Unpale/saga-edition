/**
 * Games of chance at the table: the window on everybody's screen, and what the GM's client does for it. The rules are in gambling.mjs.
 *
 *   What everybody may know is the world setting "gamble": one game at a time, kept by the GM's client.
 *   The deck, the hands, who looked at whose cards and who rolled what are in the client setting "gambleHidden", which stays in
 *   the GM's own browser. A player's client asks for the cards of its own characters (relay "gamble", do: "look") and is sent no others.
 *   Credits: at the sabacc table they are paid in with the seat and back when it is left; in a quick game each round is settled as it
 *   ends, and settled again by the difference when a roll changes afterwards (a reroll, a Force Point).
 *   Played for casino chips (pub.money "chips") nobody's credits change: a seat at the card table is given its buy-in, and in a quick game
 *   everybody has a stack of their own (seat.stack), with another one for the asking when it is gone.
 *   A small card at the side of the screen (#saga-gametable) opens and closes the window for each user. With pub.aside the GM has hidden the
 *   game from the players: nothing of it is lost, nobody can act in it, and those who play by themselves wait.
 */
import { SAGA, creditText } from "./config.mjs";
import { relay, onRelay } from "./relay.mjs";
import { addTool } from "./toolbar.mjs";
import { changeCredits } from "./ledger.mjs";
import { rollModifiers } from "./modifiers.mjs";
import * as G from "./gambling.mjs";
import * as O from "./gambling-games.mjs";

const ID = "saga-edition", TAGS = ["gambling"];
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const T = (key, data) => data ? game.i18n.format(`SAGA.Gamble.${key}`, data) : game.i18n.localize(`SAGA.Gamble.${key}`);
const num = n => Math.round(n).toLocaleString("en-US"), cr = n => inChips() ? T((Math.round(n) === 1) ? "chip" : "chips", { n: num(n) }) : creditText(num(n)), minus = n => (n < 0) ? `−${Math.abs(n)}` : `${n}`, signed = n => (n < 0) ? `−${Math.abs(n)}` : `+${n}`;
const net = n => (n < 0) ? `−${cr(-n)}` : n ? `+${cr(n)}` : cr(0);
const chip = (on, attrs, label, small = "") => `<button type="button" class="saga-chip${on ? " on" : ""}" aria-pressed="${!!on}" ${attrs}><span>${label}</span>${small ? ` <small>${small}</small>` : ""}</button>`;
const main = (attrs, label) => `<button type="button" class="primary" ${attrs}>${label}</button>`;
/** Which results a rung of a ladder is for. */
const reach = (L, i) => !i ? T("under", { n: L[1].from }) : !L[i + 1] ? ((L === G.LUCK) ? `${L[i].from}` : `${L[i].from}+`) : (L[i + 1].from - 1 > L[i].from) ? `${L[i].from}–${L[i + 1].from - 1}` : `${L[i].from}`;
const copy = o => foundry.utils.deepClone(o);

const read = key => { try { const r = game.settings.get(ID, key); return r?.id ? copy(r) : null; } catch { return null; } };
export const playing = () => read("gamble");
/** Whether amounts are casino chips: at the game that is on, or in the one being set up. */
const inChips = () => { const pub = game.settings.get(ID, "gamble"); return (pub?.id ? pub.money : app?.set.money) === "chips"; };
const hidden = pub => { const h = read("gambleHidden"); return (h?.id === pub.id) ? h : { ...G.newHidden(pub.id), rolls: {}, log: [] }; };
/** Optional rule: the games played card by card, which are the system's own. One already open goes on without it. */
const cardGames = () => game.settings.get(ID, "cardGames");
let queue = Promise.resolve();
/** Change the game, one change after another. fn(pub, hid): false leaves it as it was. Only on the GM's client. */
const change = fn => { const run = queue.then(async () => { const pub = playing(); if ( !pub ) return false; const hid = hidden(pub), done = await fn(pub, hid); if ( done === false ) return false; await put(pub, hid); return done ?? true; }); queue = run.catch(err => { if ( !err?.stay ) console.error(`${ID} | games of chance`, err); }); return run; };
/** (What is hidden first: whoever hears of the change asks for their cards at once.) */
async function put(pub, hid) { pub.v = (pub.v ?? 0) + 1; await game.settings.set(ID, "gambleHidden", hid); await game.settings.set(ID, "gamble", pub); }

/* -------------------------------------------- */
/*  Who gambles, and how well                   */
/* -------------------------------------------- */

const more = (s, target) => rollModifiers(s.modifiers?.reminders ?? [], [target].flat(), "", { tags: TAGS, skipPlain: true }).bonus;
/** Somebody's numbers for it: play (a Wisdom check to gamble: an ability check, so no level in it), wits (what they read a hand with), lie, sees; talk (the better of two skills, how), will. */
export function numbersOf(actor) {
  const s = actor?.system;
  if ( !s?.abilities ) return { play: 0, wits: 0, lie: 0, sees: 0, liar: false, talk: 0, how: "deception", will: 10 };
  const own = (s.modifiers?.totals?.["ability.wis"] ?? 0) + more(s, "ability.wis"), wis = s.abilities.wis.mod;
  const lie = (s.skills?.deception?.total ?? 0) + more(s, ["skill.deception", "skill.all"]), charm = (s.skills?.persuasion?.total ?? 0) + more(s, ["skill.persuasion", "skill.all"]);
  return { talk: Math.max(lie, charm), how: (charm > lie) ? "persuasion" : "deception", will: s.defenses?.will?.total ?? 10, play: wis + (s.conditionPenalty ?? 0) + own, wits: wis + own, lie, sees: (s.skills?.perception?.total ?? 0) + more(s, ["skill.perception", "skill.all"]), liar: !!s.skills?.deception?.trained };
}
/** How well somebody reads the table now: one step less when they were thrown off, and then maybe nothing at all (−1). */
const readsOf = (pub, seat) => G.readOf(numbers(seat).wits) - (G.shaken(pub, seat.id) ? 1 : 0);
const actorOf = seat => fromUuidSync(seat?.uuid ?? "");
const numbers = seat => seat.n ?? numbersOf(actorOf(seat));
const mine = seat => seat.npc ? game.user.isGM : !!actorOf(seat)?.isOwner;
/** Whose cards this user may look at. (The GM plays the NPCs, and leaves the players' cards to them.) */
const holds = seat => mine(seat) && (seat.npc || !game.user.isGM);
const d20 = async () => (await new foundry.dice.Roll("1d20").evaluate()).total;
/** What somebody can still put down. (At the card table chips are for the asking.) */
const purse = (pub, seat) => (pub.money !== "chips") ? (actorOf(seat)?.system.credits ?? 0) : (pub.kind === "table") ? Infinity : (seat.stack ?? 0);

/* -------------------------------------------- */
/*  The GM's side                               */
/* -------------------------------------------- */

const settle = (pub, seat, by, why) => {
  if ( seat.npc || !by ) return null;
  if ( pub.money !== "chips" ) return changeCredits(actorOf(seat), by, why);
  if ( pub.kind === "quick" ) seat.stack = Math.max(0, (seat.stack ?? 0) + by);
  return null;
};
const gameName = pub => T(`${(pub.kind === "table") ? "table" : "game"}.${pub.game}`);

/** What a player may ask for, or the GM do for them. The seat is theirs. */
const DEEDS = {
  /* The sabacc table */
  sit: (pub, hid, seat) => {
    if ( (pub.kind !== "table") || G.going(pub) ) return false;
    if ( !seat.npc && (purse(pub, seat) < pub.buyIn) ) return "poor";
    seat.sat = true; seat.chips += pub.buyIn; seat.bought = (seat.bought ?? 0) + pub.buyIn;
    return settle(pub, seat, -pub.buyIn, T("why.in", { game: gameName(pub) }));
  },
  leave: (pub, hid, seat) => {
    if ( pub.kind !== "table" ) return DEEDS.out(pub, hid, seat);
    if ( seat.put && G.going(pub) ) return false;
    const back = seat.chips; seat.took = (seat.took ?? 0) + back; Object.assign(seat, { sat: false, chips: 0, act: "" });
    return settle(pub, seat, back, T("why.out", { game: gameName(pub) }));
  },
  /* The next round of a match under way */
  next: (pub, hid, seat) => (pub.kind === "table") && (pub.phase === "reveal") && seat.in && next(pub, hid),
  play: (pub, hid, seat, { act }) => (pub.kind === "table") && G.play(pub, hid, seat.id, act),
  peek: async (pub, hid, seat, { of }) => {
    const n = numbers(seat);
    if ( (pub.kind !== "table") || !n.liar || !G.mayPeek(pub, hid, seat.id) ) return false;
    const lie = (await d20()) + n.lie, seen = [];
    for ( const s of pub.seats ) if ( s.in && (s !== seat) ) { const total = (await d20()) + numbers(s).sees; if ( total >= lie ) seen.push({ id: s.id, total }); }
    if ( G.peek(pub, hid, seat.id, of, seen.map(s => s.id)) === false ) return false;
    (hid.log ??= []).push({ hand: pub.hand, by: seat.id, of, lie, seen });
  },
  /* A bluff, a joke, a threat: against Will, and whoever falls for it plays worse for the rest of the hand */
  distract: async (pub, hid, seat, { of }) => {
    const them = pub.seats.find(s => s.id === of);
    if ( (pub.kind !== "table") || !G.mayDistract(pub, seat.id, of) ) return false;
    const total = (await d20()) + (numbers(seat).talk ?? 0), will = numbers(them).will ?? 10;
    if ( !G.distract(pub, seat.id, of, total >= will) ) return false;
    (hid.said ??= []).push({ hand: pub.hand, by: seat.id, of, total, will, how: numbers(seat).how ?? "deception" });
  },
  /* A quick game */
  stake: (pub, hid, seat, { stake }) => {
    stake = Math.floor(stake);
    if ( (pub.kind !== "quick") || !(stake > 0) || (stake > pub.limit) || ["done", "rolled"].includes(seat.state) ) return false;
    if ( !seat.npc && (purse(pub, seat) < stake) ) return "poor";
    seat.stake = stake; seat.state = "in";
  },
  /* Another stack of chips for whoever has lost theirs */
  more: (pub, hid, seat) => { if ( (pub.kind !== "quick") || (pub.money !== "chips") || seat.npc || (seat.stack >= 1) || (seat.state !== "") ) return false; seat.stack = pub.start; },
  back: (pub, hid, seat) => { if ( seat.state !== "in" ) return false; seat.state = ""; },
  out: async (pub, hid, seat) => { if ( ["done", "rolled"].includes(seat.state) ) return false; seat.state = (seat.state === "out") ? "" : "out"; await reckon(pub, hid); }
};
const next = (pub, hid) => { hid.log = []; hid.said = []; return G.deal(pub, hid); };
/** The GM's own. */
const GM = {
  deal: next,
  auto: (pub, hid, seat) => { seat.auto = !seat.auto; },
  sly: (pub, hid, seat) => { seat.sly = !seat.sly; },
  level: (pub, hid, seat, to) => { if ( !Object.hasOwn(G.LEVELS, to) ) return false; seat.level = to; },
  thrown: async (pub, hid, seat) => {
    if ( pub.kind === "table" ) return G.throwOut(pub, hid, seat.id);
    seat.caught = true; await reckon(pub, hid);
  },
  /* What the house does about a cheat is the GM's to say */
  spare: async (pub, hid, seat) => { seat.spared = !seat.spared; await reckon(pub, hid); },
  aside: pub => { pub.aside = !pub.aside; },
  off: (pub, hid) => G.callOff(pub, hid),
  again: (pub, hid) => { pub.n++; pub.open = false; hid.rolls = {}; for ( const s of pub.seats ) Object.assign(s, { state: (s.state === "out") ? "out" : "", total: null, net: 0, paid: 0, part: 0, won: false, caught: false, spared: false }); }
};

/** Whoever has yet to stake or roll. */
const undecided = pub => pub.seats.filter(s => !s.npc && !["out", "rolled", "done"].includes(s.state));
/** A quick game: what each result means now, and the credits that go with it. */
async function reckon(pub, hid) {
  const rolls = hid.rolls ??= {}, sums = [];
  if ( pub.vs === "house" ) for ( const s of pub.seats ) {
    const r = rolls[s.id];
    if ( !r || (s.state === "out") ) continue;
    s.caught = !!r.cheat && (r.total <= pub.security); s.total = r.total; s.state = "done"; sums.push([s, s.caught ? (s.spared ? 0 : -s.stake) : G.payout(pub.game, s.stake, r.total)]);
  } else {
    const here = pub.seats.filter(s => !s.npc && rolls[s.id]);
    if ( !undecided(pub).length && here.length && !pub.open ) {
      pub.open = true;
      for ( const s of pub.seats.filter(x => x.npc) ) { const cheat = s.sly && (Math.random() < 0.5) && s.n.liar && !G.GAMES[pub.game].luck; s.stake = Math.max(...here.map(x => x.stake)); s.state = "rolled"; rolls[s.id] = { total: (await d20()) + (G.GAMES[pub.game].luck ? 0 : cheat ? s.n.lie : s.n.play), cheat }; }
    }
    // Whoever sees it knows it for themselves; the round stands until they say so and the GM takes the cheat out.
    if ( pub.open ) {
      const all = pub.seats.filter(s => rolls[s.id]);
      for ( const s of all ) if ( rolls[s.id].cheat ) { const spot = rolls[s.id].spot ??= {}; for ( const o of all ) if ( o !== s ) spot[o.id] ??= (await d20()) + numbers(o).sees; }
      for ( const row of G.versus(all.map(s => ({ id: s.id, stake: s.stake, total: rolls[s.id].total, out: s.caught }))) ) { const s = pub.seats.find(x => x.id === row.id); Object.assign(s, { state: "done", total: row.total, won: row.won, part: row.part }); sums.push([s, row.net]); }
    }
  }
  for ( const [s, now] of sums ) { const by = now - (s.paid ?? 0); s.net = s.paid = now; s.sum = (s.sum ?? 0) + by; await settle(pub, s, by, gameName(pub)); }
}
/** A roll was made for a quick game, or its result changed. */
async function count(message) {
  const r = message.flags?.[ID]?.roll, [kind, id, n, seat, how] = String(r?.call ?? "").split(":");
  if ( (kind !== "gamble") || !game.users.activeGM?.isSelf ) return;
  await change(async (pub, hid) => {
    const s = pub.seats.find(x => x.id === seat), had = hid.rolls?.[seat];
    if ( (pub.id !== id) || (pub.n !== Number(n)) || !s || (s.uuid !== r.actor) || (had ? (had.message !== message.id) : (s.state !== "in")) || (had?.total === r.total) ) return false;
    (hid.rolls ??= {})[seat] = { ...had, total: r.total, cheat: how === "cheat", message: message.id };
    if ( !had ) s.state = "rolled";
    await reckon(pub, hid);
  });
}

/** Games of pure chance are always the house's. */
const versusOf = set => G.GAMES[set.game]?.luck ? "house" : set.vs;
async function open(set) {
  if ( set.table && !cardGames() ) return;
  const seats = [...set.who].map(uuid => { const a = fromUuidSync(uuid); return { id: uuid, uuid, name: a.name, img: a.img, npc: false }; }), npcs = (set.table || (versusOf(set) === "each")) ? set.npcs : [];
  const all = [...seats, ...npcs.map(n => copy(n))], id = foundry.utils.randomID(8);
  if ( set.table ) {
    const pub = { ...G.newTable({ id, game: set.table, buyIn: set.buyIn, cheat: set.cheat, side: set.side, seats: all }), money: set.money };
    for ( const s of pub.seats ) if ( s.npc ) DEEDS.sit(pub, null, s);
    return put(pub, G.newHidden(id));
  }
  return put({ id, kind: "quick", game: set.game, vs: versusOf(set), security: set.security, money: set.money, start: set.buyIn, limit: (set.money === "chips") ? 1e9 : set.limit, n: 1, open: false, seats: all.map(s => ({ ...s, state: "", stake: 0, total: null, net: 0, paid: 0, part: 0, sum: 0, stack: (set.money === "chips") ? set.buyIn : 0 })) }, { ...G.newHidden(id), rolls: {} });
}
async function close() {
  const pub = playing(), hid = hidden(pub), going = (pub.kind === "table") && G.going(pub);
  if ( going && !(await foundry.applications.api.DialogV2.confirm({ window: { title: gameName(pub) }, content: `<p>${esc(T("closeAsk"))}</p>`, rejectClose: false })) ) return;
  if ( pub.kind === "table" ) { G.closing(pub, hid); for ( const s of pub.seats ) if ( s.sat ) await DEEDS.leave(pub, hid, s); }
  const lines = pub.seats.filter(s => !s.npc).map(s => [s, (pub.kind === "table") ? (s.took ?? 0) - (s.bought ?? 0) : s.sum]).filter(([s, n]) => n || s.bought || s.stake).map(([s, n]) => `<li><b>${esc(s.name)}</b> <span>${net(n)}</span></li>`);
  await game.settings.set(ID, "gamble", {}); await game.settings.set(ID, "gambleHidden", {});
  if ( lines.length ) await foundry.documents.ChatMessage.implementation.create({ speaker: { alias: gameName(pub) }, content: `<ul class="saga-winnings">${lines.join("")}</ul>` });
}

/** Those who play by themselves take their turn, after a moment. */
let clock = null;
function drive() {
  clearTimeout(clock);
  const pub = playing(), s = pub?.seats[pub.turn];
  if ( !game.users.activeGM?.isSelf || (pub?.kind !== "table") || pub.aside || !s?.npc || !s.auto || (hidden(pub).hand !== pub.hand) ) return;
  clock = setTimeout(async () => {
    const at = pub.v, still = p => (p.v === at) && !p.aside && (p.seats[p.turn]?.id === s.id) && p.seats[p.turn].auto;
    // One who peeks does so in some hands, before betting.
    if ( s.sly && (!G.rulesOf(pub).bets || (pub.phase === "bet")) && (Math.random() < 0.25) && G.mayPeek(pub, hidden(pub), s.id) && s.n.liar ) {
      const marks = pub.seats.filter(o => o.in && (o.id !== s.id));
      return change((p, h) => still(p) ? DEEDS.peek(p, h, p.seats[p.turn], { of: marks[Math.floor(Math.random() * marks.length)].id }) : false);
    }
    return change((p, h) => still(p) ? G.play(p, h, s.id, G.choose(p, h, s.id)) : false);
  }, 1400);
}

/** What some seats may see of what is hidden, as words to send. */
function look(pub, hid, seats, gm = false) {
  const ids = seats.map(s => s.id), out = { v: pub.v, cards: {}, known: {}, peeked: [], notices: [], log: gm ? (hid.log ?? []) : [], said: gm ? (hid.said ?? []) : [] };
  if ( pub.kind === "table" ) {
    if ( hid.hand !== pub.hand ) out.gone = true;
    for ( const id of ids ) { out.cards[id] = hid.hands[id] ?? []; out.known[id] = Object.fromEntries(pub.seats.filter(o => o.in).map(o => [o.id, G.known(hid, id, o.id)]).filter(([, l]) => l.length)); if ( hid.peeks.some(p => p.by === id) ) out.peeked.push(id); }
    if ( hid.drawn && ids.includes(hid.drawn.id) ) out.drawn = hid.drawn;
    out.notices = (hid.notices ?? []).filter(n => ids.includes(n.to));
  } else if ( pub.open ) for ( const [by, r] of Object.entries(hid.rolls ?? {}) ) if ( r.cheat ) {
    const seen = Object.entries(r.spot ?? {}).filter(([, total]) => total >= r.total).map(([id, total]) => ({ id, total }));
    if ( gm ) out.log.push({ by, lie: r.total, seen });
    out.notices.push(...seen.filter(x => ids.includes(x.id)).map(x => ({ to: x.id, by })));
  }
  return JSON.stringify(out);
}

/* -------------------------------------------- */
/*  Pictures                                    */
/* -------------------------------------------- */

const face = (s, size = 44) => `<img class="face" src="${esc(s.img || "icons/svg/mystery-man.svg")}" alt="" width="${size}" height="${size}">`;
const EDGE = "M8 1h54l7 9v84l-7 9H8l-7-9V10z";
const SHAPE = ["M35 34a18 18 0 1 0 .1 0z", "M19 36h32v32H19z", "M35 32l20 36H15z", "M35 30l17 22-17 22-17-22z", "M35 28l6 18 18 6-18 6-6 18-6-18-18-6 18-6z"];
function pips(v, suit) {
  const n = Math.abs(v), col = (v > 0) ? "#1f7a63" : "#b23a2a", two = n > 5, rows = Math.ceil(n / (two ? 2 : 1));
  if ( (n > 10) || (suit > 2) ) return `<path d="${SHAPE[suit]}" fill="${col}"/>`;
  if ( !n ) return '<circle cx="35" cy="52" r="15" fill="none" stroke="#4b5568" stroke-width="3"/><circle cx="35" cy="52" r="6" fill="#4b5568"/>';
  return Array.from({ length: n }, (_, i) => {
    const x = (!two || ((n % 2) && (i === n - 1))) ? 35 : 25 + ((i % 2) * 20), y = 52 + (((two ? Math.floor(i / 2) : i) - ((rows - 1) / 2)) * 11);
    return (suit === 0) ? `<circle cx="${x}" cy="${y}" r="4" fill="${col}"/>` : (suit === 1) ? `<rect x="${x - 4}" y="${y - 4}" width="8" height="8" fill="${col}"/>` : `<path d="M${x} ${y - 5}l5 9h-10z" fill="${col}"/>`;
  }).join("");
}
const said = v => v ? `${(v > 0) ? "+" : "−"}${Math.abs(v)}` : "0";
function cardOf(c, w = 70, suit = G.suitOf(c)) {
  const v = G.valueOf(c), col = (v > 0) ? "#1f7a63" : (v < 0) ? "#b23a2a" : "#4b5568", t = said(v);
  return `<svg class="card" width="${w}" height="${Math.round(w * 104 / 70)}" viewBox="0 0 70 104" role="img" aria-label="${esc(v ? t : T("sylop"))}"><path d="${EDGE}" fill="#e9e4d4" stroke="#0b0f16"/><path d="M11 5h48l6 7v80l-6 7H11l-6-7V12z" fill="none" stroke="${col}" opacity=".5"/>${pips(v, suit)}<text x="10" y="21" font-size="14" fill="${col}">${t}</text><text x="60" y="94" text-anchor="end" font-size="14" fill="${col}">${t}</text></svg>`;
}
/** A card with one thing on it: the number, and what is written small under it. */
const plain = (w, col, big, small, label, two = "") => `<svg class="card" width="${w}" height="${Math.round(w * 104 / 70)}" viewBox="0 0 70 104" role="img" aria-label="${esc(label)}"><path d="${EDGE}" fill="#e9e4d4" stroke="#0b0f16"/><path d="M8 1h54l7 9v13H1V10z" fill="${col}"/>${two ? `<path d="M35 1h27l7 9v13H35z" fill="${two}"/>` : ""}<path d="M1 23h68" stroke="#0b0f16"/><text x="35" y="${small ? 64 : 69}" text-anchor="middle" font-size="${(big.length > 2) ? 24 : 32}" fill="#18202c">${esc(big)}</text>${small ? `<text x="35" y="86" text-anchor="middle" font-size="10" fill="#3a4456">${esc(small)}</text>` : ""}</svg>`;
/** Kessel Sabacc: one of the sand or the blood deck. */
function kesselCard(c, w = 70) { const k = O.kindOf(c), at = O.colourOf(c), name = k ? (k === 7) ? T("impostor") : "" : T("sylopCard"); return plain(w, at ? "#a3301f" : "#c08a2b", (k === 7) ? "?" : k ? String(k) : "◎", name, `${T(at ? "blood" : "sand")} ${name || k}`); }
/** Pazaak: a card of the main deck, or one from a hand. */
const mainCard = (c, w = 52) => plain(w, c.side ? ((c.v > 0) ? "#1f7a63" : "#b23a2a") : "#4b5568", c.side ? said(c.v) : String(c.v), "", c.side ? said(c.v) : String(c.v));
function sideCard(c, w = 70) { const x = O.sideOf(c), both = x.signs.length > 1, t = both ? `±${x.v}` : said(x.v * x.signs[0]); return plain(w, (x.signs[0] > 0) ? "#1f7a63" : "#b23a2a", t, "", t, both ? "#b23a2a" : ""); }
const cardIn = (pub, c, w) => (pub.game === "kessel") ? kesselCard(c, w) : (pub.game === "duel") ? sideCard(c, w) : ((pub.game === "classic") && (G.valueOf(c) < 0)) ? cardOf(c, w, 4) : cardOf(c, w);
const suitShape = (suit, w = 34) => `<svg width="${w}" height="${w}" viewBox="13 28 44 46" role="img" aria-label="${esc(T(`suit.${suit}`))}"><path d="${SHAPE[suit]}" fill="#6ad3e6"/></svg>`;
const handName = (pub, k) => T((pub.game === "spike") ? `hand.${k}` : `hands.${pub.game}.${k}`), madeOf = (pub, k) => T((pub.game === "spike") ? `made.${k}` : `madeOf.${pub.game}.${k}`);
const cardBack = (w = 38) => `<svg class="card" width="${w}" height="${Math.round(w * 104 / 70)}" viewBox="0 0 70 104" role="img" aria-label="${esc(T("faceDown"))}"><path d="${EDGE}" fill="#222c3b" stroke="#647590"/><path d="M35 22l16 30-16 30-16-30zM35 36l8 16-8 16-8-16z" fill="none" stroke="#9eabbf" stroke-width="1.5"/><path d="M11 5h48l6 7v80l-6 7H11l-6-7V12z" fill="none" stroke="#36435a"/></svg>`;
const DOTS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
const die = n => `<svg width="34" height="34" viewBox="0 0 34 34" role="img" aria-label="${n ?? ""}"><path d="M5 1h24l4 4v24l-4 4H5l-4-4V5z" fill="${n ? "#e9e4d4" : "#222c3b"}" stroke="#647590"/>${(DOTS[n] ?? []).map(i => `<circle cx="${9 + ((i % 3) * 8)}" cy="${9 + (Math.floor(i / 3) * 8)}" r="2.6" fill="#18202c"/>`).join("")}</svg>`;

/** A chance, as well as they can tell: some marks that are lit, and the words. */
function guide(chance, read) {
  if ( read < 0 ) return `<span class="chance blank"><b>${esc(T("noIdea"))}</b></span>`;
  const g = G.vague(chance, read), of = g.of ?? 5, lit = g.of ? g.n : ["long", "poor", "even", "good", "strong"].indexOf(g.word) + 1;
  return `<span class="chance ${g.word}"><span class="marks" aria-hidden="true">${Array.from({ length: of }, (_, i) => `<i class="${(i < lit) ? "lit" : ""}"></i>`).join("")}</span><b>${esc(g.of ? oneIn(g) : T(`chance.${g.word}`))}</b></span>`;
}
const oneIn = g => !g.n ? T("chance.none") : (g.n === g.of) ? T("chance.sure") : T("chance.in", { n: g.n, of: g.of });

/* -------------------------------------------- */
/*  The window                                  */
/* -------------------------------------------- */

/** How well an NPC plays. */
const levels = (seat, attrs) => Object.keys(G.LEVELS).map(k => chip((seat.level ?? "regular") === k, attrs(k), esc(T(`level.${k}`)))).join("");
const everyone = () => game.actors.filter(a => (a.type === "character") && a.hasPlayerOwner);
class GambleWindow extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = { id: "saga-gamble", classes: ["saga", "saga-attack", "saga-gamble"], tag: "div", window: { icon: "fa-solid fa-diamond", resizable: true, title: "SAGA.Gamble.title" }, position: { width: 940, height: "auto" } };
  set = { game: "pazaak", table: null, side: "sorts", vs: "house", security: G.SECURITY.common, who: null, npcs: [], limit: 500, buyIn: 200, cheat: true, money: "credits" };
  /** What this user picked and has not said yet; the seat they look through. */
  say = {}; seat = null; #at = ""; #odds = {}; sees = null;
  get title() { const pub = playing(); return pub ? gameName(pub) : T("title"); }

  /** @override The "?" stands in the bar of the window, for everybody and at any moment. */
  async _renderFrame(options) {
    const frame = await super._renderFrame(options), b = document.createElement("button");
    b.type = "button"; b.className = "ask-rules"; b.textContent = "?"; b.dataset.tooltip = T("howPlayed"); b.setAttribute("aria-label", T("howPlayed"));
    b.addEventListener("click", () => openRules());
    this.window.title.after(b);
    return frame;
  }

  /** Ask for what this user's own seats may see. */
  async #look(pub) {
    if ( this.sees?.v === pub.v ) return;
    const own = pub.seats.filter((pub.kind === "table") ? holds : mine);
    if ( game.user.isGM ) this.sees = JSON.parse(look(pub, hidden(pub), own, true));
    else if ( own.length ) { const got = await relay("gamble", { do: "look" }); this.sees = (typeof got === "string") ? JSON.parse(got) : null; }
    else this.sees = null;
  }

  /** @override */
  async _renderHTML() {
    const pub = playing();
    if ( pub && !inSight(pub) ) return "";
    if ( !pub ) return game.user.isGM ? this.#setup() : `<p class="none">${esc(T("nothing"))}</p>`;
    await this.#look(pub);
    const seated = (pub.kind === "table") ? s => holds(s) && !(s.npc && s.auto) : mine, own = pub.seats.filter(seated), up = pub.seats[pub.turn];
    // Another turn, another choice.
    const at = `${pub.id}|${pub.hand ?? pub.n}|${pub.round ?? ""}|${pub.phase ?? ""}|${pub.turn ?? ""}|${pub.seats[pub.turn]?.board?.length ?? ""}`;
    if ( at !== this.#at ) { this.#at = at; this.say = { stake: this.say.stake, how: this.say.how }; if ( own.includes(up) ) this.seat = up.id; }
    const me = own.find(s => s.id === this.seat) ?? (game.user.isGM ? (own.includes(up) ? up : null) : own[0]) ?? null;
    if ( pub.kind === "table" ) return this.#table(pub, me);
    // (One who plays two of them goes on with the one who has yet to play.)
    return this.#quick(pub, (me && ["done", "rolled"].includes(me.state) && !game.user.isGM) ? (own.find(s => ["", "in"].includes(s.state)) ?? me) : me?.npc ? null : me);
  }

  /* ---- What the GM sets up ---- */
  #setup() {
    const s = this.set, full = cardGames();
    if ( !full ) s.table = null;
    const table = !!s.table, fake = s.money === "chips", R = G.TABLES[s.table], luck = !table && G.GAMES[s.game]?.luck, each = !table && (versusOf(s) === "each"), npcs = table || each;
    s.who ??= new Set(everyone().filter(a => game.users.some(u => u.active && !u.isGM && a.testUserPermission(u, "OWNER"))).map(a => a.uuid));
    const seat = (on, attrs, a, sub) => `<button type="button" class="who${on ? " on" : ""}" aria-pressed="${on}" ${attrs}>${face(a, 44)}<b>${esc(a.name)}</b><small>${sub}</small></button>`;
    const amounts = (key, list) => `<div class="chips">${list.map(n => chip(s[key] === n, `data-put="${key}" data-to="${n}"`, cr(n))).join("")}<input type="number" min="1" name="${key}" value="${s[key]}" aria-label="${esc(T("amount"))}"></div>`;
    const many = s.who.size + (npcs ? s.npcs.length : 0), enough = (many >= ((table || each) ? 2 : 1)) && (!table || (many <= R.seats[1]));
    return `<div class="gamble"><h4>${esc(T("theGame"))}</h4><div class="pair"><div>${full ? `<small>${esc(T("oneRoll"))}</small>` : ""}<div class="chips">${Object.keys(G.GAMES).map(k => chip(!table && (s.game === k), `data-put="game" data-to="${k}"`, esc(T(`game.${k}`)))).join("")}</div></div>${full ? `<div><small>${esc(T("byCards"))}</small><div class="chips">${Object.keys(G.TABLES).map(k => chip(s.table === k, `data-put="table" data-to="${k}"`, esc(T(`table.${k}`)))).join("")}</div></div>` : ""}</div><p class="none">${esc(T(`about.${s.table ?? s.game}`))}</p>
      ${(table || luck) ? "" : `<h4>${esc(T("against"))}</h4><div class="pair"><div class="chips">${["house", "each"].map(k => chip(s.vs === k, `data-put="vs" data-to="${k}"`, esc(T(`vs.${k}`)))).join("")}</div>${(s.vs === "house") ? `<div class="chips"><small>${esc(T("security"))}</small>${Object.entries(G.SECURITY).map(([k, n]) => chip(s.security === n, `data-put="security" data-to="${n}"`, esc(T(`guard.${k}`)), n)).join("")}<input type="number" min="1" name="security" value="${s.security}" aria-label="${esc(T("security"))}"></div>` : ""}</div>`}
      <h4>${esc(T("atTable"))}</h4><div class="chips seats">${everyone().map(a => seat(s.who.has(a.uuid), `data-who="${a.uuid}"`, a, (s.money === "chips") ? "" : cr(a.system.credits ?? 0))).join("")}${npcs ? `${s.npcs.map((n, i) => `<div class="who on">${face(n, 44)}<b>${esc(n.name)}</b><span class="chips">${table ? levels(n, k => `data-level="${i}" data-to="${k}"`) : ""}${n.n.liar && !luck && (!table || s.cheat) ? chip(n.sly, `data-sly="${i}"`, esc(T("cheats"))) : ""}</span><button type="button" class="fold" data-drop="${i}" aria-label="${esc(T("sendAway", { name: n.name }))}">×</button></div>`).join("")}<button type="button" class="who add" data-npc><b>+</b><small>${esc(T("seatNpc"))}</small></button>` : ""}</div>
      <div class="pair"><div><h4>${esc(T("playFor"))}</h4><div class="chips">${["credits", "chips"].map(k => chip(s.money === k, `data-put="money" data-to="${k}"`, esc(T(`money.${k}`)))).join("")}</div></div><div><h4>${esc(T(fake ? "chipsEach" : table ? "buyIn" : "limit"))}</h4>${(table || fake) ? amounts("buyIn", [50, 200, 500, 1000]) : amounts("limit", [100, 500, 1000, 5000])}</div></div>${fake ? `<p class="none">${esc(T("chipsAbout"))}</p>` : ""}
      ${table ? `<div class="pair"><div><h4>${esc(T("cheating"))}</h4><div class="chips">${[true, false].map(k => chip(s.cheat === k, `data-put="cheat" data-to="${k}"`, esc(T(k ? "cheatYes" : "cheatNo")))).join("")}</div></div>${(s.table === "duel") ? `<div><h4>${esc(T("sideCards"))}</h4><div class="chips">${["sorts", "starter"].map(k => chip(s.side === k, `data-put="side" data-to="${k}"`, esc(T(`side.${k}`)))).join("")}</div></div>` : ""}</div>` : ""}
      <footer>${(table && (many > R.seats[1])) ? `<small class="refused">${esc(T("onlySo", { n: R.seats[1] }))}</small>` : ""}${main(`data-open${enough ? "" : " disabled"}`, esc(T(table ? "openTable" : "openGame")))}</footer></div>`;
  }

  /* ---- One roll each ---- */
  #quick(pub, me) {
    const luck = G.GAMES[pub.game].luck, house = pub.vs === "house", over = pub.seats.filter(s => s.state === "done"), gm = game.user.isGM, L = G.ladderOf(pub.game);
    const state = s => (s.state === "done") ? (s.caught ? T("caught") : net(s.net)) : (s.state === "out") ? T("sitsOut") : (s.state === "rolled") ? T("hasPlayed") : (s.state === "in") ? T("down", { n: cr(s.stake) }) : s.npc ? T("matches") : T("choosing");
    const row = pub.open ? "" : `<div class="chips seats row">${pub.seats.map(s => `<${mine(s) && !s.npc ? `button type="button" data-seat="${s.id}"` : "div"} class="seat${(s === me) ? " me" : ""}${(s.state === "out") ? " out" : ""}">${face(s, 44)}<span><b>${esc(s.name)}</b><small>${esc(state(s))}</small>${((pub.money === "chips") && !s.npc) ? `<small>${cr(s.stack)}</small>` : ""}</span></${mine(s) && !s.npc ? "button" : "div"}>`).join("")}</div>`;
    const ladder = house ? `<div class="ladder">${L.map((r, i) => { const here = over.filter(s => !s.caught && (G.rungOf(pub.game, s.total) === i)); return `<div class="rung ${(r.times > 1) ? "good" : (r.times < 1) ? "bad" : ""}"><div class="land">${here.map(s => `<div class="won">${face(s, 44)}<b>${s.total}</b><span>${net(s.net)}</span></div>`).join("")}</div><strong>${esc(T(`rung.${i}`))}</strong><small>${esc(reach(L, i))}</small></div>`; }).join("")}</div>` : "";
    const caught = (house && over.some(s => s.caught)) ? over.filter(s => s.caught).map(s => `<div class="chips"><p class="refused">${esc(T(s.spared ? "houseSpares" : "houseCaught", { name: s.name }))}</p>${gm ? chip(s.spared, `data-gm="spare" data-for="${s.id}"`, esc(T("spare"))) : ""}</div>`).join("") : "";
    return `<div class="gamble">${row}${ladder}${caught}${pub.open ? this.#duel(over) : ""}${this.#notices(pub)}
      ${(me && ["", "in"].includes(me.state)) ? this.#stake(pub, me, luck, house) : ""}
      <footer>${(me && ["", "out"].includes(me.state) && !pub.open) ? chip(false, `data-do="out" data-for="${me.id}"`, esc((me.state === "out") ? T("joinIn") : gm ? T("sitOutFor", { name: me.name }) : T("sitOut"))) : ""}${gm ? `${chip(false, "data-close", esc(T("closeGame")))}${over.length ? main('data-gm="again"', esc(T("another"))) : ""}` : ""}${(me && ["", "in"].includes(me.state) && (Math.min(pub.limit, purse(pub, me)) >= 1)) ? main(`data-place="${me.id}"`, esc((me.state === "in") ? T("rollNow") : T("place", { n: cr(this.now.stake) }))) : ""}</footer></div>`;
  }
  #duel(over) {
    const won = over.filter(s => s.won), rest = over.filter(s => !s.won).sort((a, b) => b.total - a.total);
    return `<div class="duel">${won.map(s => `<div class="top">${face(s, 76)}<div><small>${esc(T((won.length > 1) ? "sharesTable" : "takesTable"))}</small><b>${esc(s.name)}</b><span>${net(s.net)}</span></div><strong>${s.total}</strong></div>`).join("")}${rest.map(s => `<div class="lost">${face(s, 36)}<b>${esc(s.name)}</b><strong>${s.total}</strong><small>${esc(T(s.caught ? "caught" : (s.part === 1) ? "paysAll" : s.part ? "paysHalf" : "keeps"))}</small><span>${s.net ? net(s.net) : ""}</span></div>`).join("")}</div>`;
  }
  /** What they put down, how they play, and what they may hope for. */
  #stake(pub, me, luck, house) {
    const has = Math.min(pub.limit, purse(pub, me)), actor = actorOf(me), n = numbersOf(actor), say = this.say;
    if ( (has < 1) && (pub.money === "chips") ) return `<div class="chips"><p>${esc(T("noStack", { name: me.name }))}</p>${main(`data-do="more" data-for="${me.id}"`, esc(T("anotherStack", { n: cr(pub.start) })))}</div>`;
    if ( has < 1 ) return `<p class="refused">${esc(T("broke", { name: me.name }))}</p>`;
    const list = [...new Set([0.1, 0.2, 0.5].map(p => Math.max(1, Math.round(((pub.money === "chips") ? pub.start : pub.limit) * p))))].filter(x => x < has), stake = Math.min(has, Math.max(1, say.stake || list[0] || has)), cheat = !luck && n.liar && (say.how === "cheat"), bonus = luck ? 0 : cheat ? n.lie : n.play;
    say.stake = stake; this.now = { stake, how: cheat ? "cheat" : "fair" };
    const o = house ? G.houseOdds(pub.game, bonus, cheat ? pub.security : 0) : null, p = x => `${Math.round(x * 100)}%`, set = me.state === "in";
    const others = house ? [] : pub.seats.filter(s => (s !== me) && (s.state !== "out")).map(s => luck ? 0 : numbers(s).play);
    const odds = house ? `<div class="odds"><div class="bar" aria-hidden="true">${["ahead", "even", "down", "caught"].map(k => `<i class="${k}" style="flex:${o[k].toFixed(3)}"></i>`).join("")}</div><p>${["ahead", "even", "down"].filter(k => o[k] > 0.001).map(k => `<span class="${k}"><b>${p(o[k])}</b> ${esc(T(`odds.${k}`))}</span>`).join("")}</p>${cheat ? `<small>${esc(T("oddsCheat"))}</small>` : ""}</div>` : `<div class="odds">${guide(G.bestOdds(bonus, others), 2)}<small>${esc(T("toTakeTable"))}</small></div>`;
    return `<div class="mine"><div><h4>${esc(T("yourStake"))}</h4>${set ? `<p class="big">${cr(me.stake)}</p>` : `<div class="chips">${list.map(x => chip(stake === x, `data-stake="${x}"`, cr(x))).join("")}${chip(stake === has, `data-stake="${has}"`, esc(T((has < pub.limit) ? "allYouHave" : "theLimit")), cr(has))}<input type="number" name="stake" min="1" max="${has}" value="${stake}" aria-label="${esc(T("amount"))}"></div>`}</div>
      ${luck ? "" : `<div><h4>${esc(T("yourPlay"))}</h4><div class="chips">${chip(!cheat, 'data-how="fair"', esc(T("fair")), `${esc(game.i18n.localize(SAGA.abilities.wis))} ${signed(n.play)}`)}${n.liar ? chip(cheat, 'data-how="cheat"', esc(T("cheat")), `${esc(game.i18n.localize("SAGA.Skill.deception"))} ${signed(n.lie)}`) : ""}</div></div>`}
      <div><h4>${esc(T("yourChances"))}</h4>${odds}</div></div>`;
  }

  /* ---- The sabacc table ---- */
  #table(pub, me) {
    const gm = game.user.isGM, sees = this.sees, up = pub.seats[pub.turn], show = pub.phase === "show", going = G.going(pub), reveal = pub.phase === "reveal", R = G.rulesOf(pub), duel = pub.game === "duel", kessel = pub.game === "kessel", p = G.prices(pub.buyIn, pub.game), gone = gm && G.active(pub) && sees?.gone;
    const act = s => `${state(s)}${(G.active(pub) && G.shaken(pub, s.id)) ? ` · ${T("offGame")}` : ""}`, state = s => !s.sat ? T("empty") : (s === up) ? T(s.npc && s.auto ? "thinks" : "turn") : s.act ? T(`act.${(duel && (s.act === "end")) ? "ended" : s.act}`, { n: cr(s.by) }) : !going ? T("ready") : !s.in ? T("notIn") : T("waits");
    const hand = (s, w) => { const cards = sees?.cards?.[s.id], own = gm && s.npc && cards?.length, seen = me ? (sees?.known?.[me.id]?.[s.id] ?? []) : []; const open = (s.field ?? []).map(c => cardIn(pub, c, w + 6)).join(""); return own ? open + cards.map(c => cardIn(pub, c, w + 6)).join("") : `${open}${seen.map(c => cardIn(pub, c, w + 6)).join("")}${Array(Math.max(0, s.cards - seen.length)).fill(cardBack(w)).join("")}`; };
    const others = pub.seats.filter(s => s !== me), back = (c, w) => `<span class="tint ${c ? "blood" : "sand"}">${cardBack(w)}</span>`, felt = kessel ? `<div class="felt kessel"><div class="pot"><small>${esc(T("lastTakes"))}</small><b>${cr(pub.pot)}</b></div>${[0, 1].map(c => `<div class="piles"><div>${back(c, 58)}<small>${esc(T(c ? "blood" : "sand"))}</small></div><div>${(pub.tops?.[c] == null) ? '<span class="gap"></span>' : kesselCard(pub.tops[c], 58)}<small>${esc(T("discard"))}</small></div></div>`).join("")}</div>`
      : ((pub.game === "shift") || duel) ? `<div class="felt two"><div class="pot"><small>${esc(T("pot"))}</small><b>${cr(pub.pot)}</b></div>${pub.target ? `<div class="target"><small>${esc(T("reach"))}</small><b>${said(pub.target.n)}</b></div><div class="target"><small>${esc(T("tieBy"))}</small>${suitShape(pub.target.suit, 46)}</div>` : ""}</div>`
      : `<div class="felt"><div class="pot"><small>${esc(T("pot"))}</small><b>${cr(pub.pot)}</b></div>
      <div class="piles"><div>${cardBack(58)}<small>${esc(T("deck"))}</small></div><div>${!R.open ? "" : `</div><div>${(pub.top === null) ? '<span class="gap"></span>' : cardOf(pub.top, 58)}<small>${esc(T("discard"))}</small>`}</div></div>
      <div class="dice"><div>${die(pub.dice?.d[0])}${die(pub.dice?.d[1])}</div><small>${esc(pub.dice ? T(!pub.dice.again ? "diceStay" : (pub.game === "classic") ? "diceShift" : "diceAgain") : T("dice"))}</small></div><div class="pot"><small>${esc(T("sabaccPot"))}</small><b>${cr(pub.sabacc)}</b></div></div>`;
    const rounds = (!going || duel || reveal) ? "" : `<div class="rounds">${Array.from({ length: R.rounds ?? Math.max(R.callFrom, pub.round) }, (_, i) => `<i class="${(i < pub.round) ? "on" : ""}"></i>`).join("")}<span>${esc(R.rounds ? T(kessel ? "drawOf" : "roundOf", { n: pub.round, of: R.rounds }) : T("roundNow", { n: pub.round }))}</span><small>${esc(kessel ? "" : T((pub.game === "shift") && (pub.phase === "trade") ? "phase.keep" : `phase.${pub.phase}`))}</small>${pub.called ? `<small class="called">${esc(T("calledBy", { name: pub.seats.find(s => s.id === pub.called)?.name ?? "" }))}</small>` : pub.round < (R.callFrom ?? 0) ? `<small>${esc(T("callLater", { n: R.callFrom }))}</small>` : ""}</div>`;
    const wealth = s => !s.sat ? "" : (kessel && going) ? this.#chips(s) : (duel && going) ? "" : `<small>${cr(s.chips)}</small>`;
    return `<div class="gamble">${rounds}${duel && (pub.phase !== "seats") ? this.#mats(pub, me, act) : (show || reveal) ? (kessel ? this.#chipsDown(pub) : this.#showdown(pub)) : `<div class="opps">${others.map(s => `<${(holds(s) && !(s.npc && s.auto)) ? `button type="button" data-seat="${s.id}"` : "div"} class="opp${(s === up) ? " now" : ""}${(going && !s.in) ? " out" : ""}"><span class="fan">${hand(s, 38)}</span><span class="nm">${face(s, 42)}<span><b>${esc(s.name)}</b>${wealth(s)}</span></span><em>${esc(act(s))}</em></${(holds(s) && !(s.npc && s.auto)) ? "button" : "div"}>`).join("")}</div>${felt}`}
      ${this.#talked(pub)}${this.#notices(pub)}${gone ? `<p class="refused">${esc(T("cardsGone"))}</p>` : ""}
      ${me && G.active(pub) ? (duel ? this.#side(pub, me, up) : kessel ? this.#pair(pub, me, up) : this.#hand(pub, me, up, p)) : ""}
      ${(reveal && me?.in && !gm) ? `<footer>${main(`data-do="next" data-for="${me.id}"`, esc(T(duel ? "nextSet" : "nextRound")))}</footer>` : ""}
      ${me && !going ? `<div class="chips">${(!me.sat || (me.chips < G.entry(pub))) ? (((purse(pub, me) >= pub.buyIn) || me.npc) ? main(`data-do="sit" data-for="${me.id}"`, esc(T((pub.money === "chips") ? (me.sat ? "anotherStack" : "sitChips") : me.sat ? "buyAgain" : "sitDown", { n: cr(pub.buyIn) }))) : `<p class="refused">${esc(T("broke", { name: me.name }))}</p>`) : `<p>${esc(T("youHave", { n: cr(me.chips) }))}</p>`}${me.sat ? chip(false, `data-do="leave" data-for="${me.id}"`, esc(T("leave")), cr(me.chips)) : ""}</div>` : ""}
      ${gm ? this.#dealer(pub, me, up, going, p) : (!going && me?.sat) ? `<p class="none">${esc(T(R.bets ? "nextSoon" : "nextMatchSoon"))}</p>` : ""}</div>`;
  }
  /** Their own cards, what can be done with them, and how good they look to them. */
  #hand(pub, me, up, p) {
    const cards = this.sees?.cards?.[me.id] ?? [], say = this.say, R = G.rulesOf(pub), shift = pub.game === "shift", trade = pub.phase === "trade", turn = up === me, field = me.field ?? [], picks = say.cards ?? [], held = (shift && trade && turn) ? cards.filter((x, i) => (i < me.kept) || picks.includes(i)) : [...cards, ...field], w = held.length ? R.worth(held, pub) : { sum: 0, name: "" }, readAs = readsOf(pub, me), known = this.sees?.known?.[me.id] ?? {}, seen = Object.values(known).flat();
    if ( !me.in || !(cards.length + field.length) ) return `<p class="none">${esc(T(me.sat ? "outOfHand" : "watching"))}</p>`;
    const others = pub.seats.filter(s => s.in && (s !== me)), of = o => ({ size: o.cards + (o.field?.length ?? 0), known: [...(known[o.id] ?? []), ...(o.field ?? [])] }), key = JSON.stringify([held, pub.top, pub.round, others.map(of)]);
    if ( this.#odds.key !== key ) this.#odds = { key, chance: held.length ? G.handOdds(held, others.map(of), { seen: (pub.top === null) ? [] : [pub.top], tries: Math.min(4, pub.round), runs: shift ? 250 : 500, pub }) : 0 };
    const c = Number.isInteger(say.card) ? say.card : null, val = i => said(G.valueOf(cards[i])), topVal = (pub.top === null) ? "" : said(G.valueOf(pub.top));
    // Only a good player sees what a card would likely do for them.
    const does = act => { if ( readAs < 2 ) return ""; const g = G.vague(G.betterOdds(cards, pub.top, act, [...seen, ...others.flatMap(o => o.field ?? [])], pub, field), 2); return !g.n ? T("helpsNot") : (g.n === g.of) ? T("helpsSure") : T("helps", { n: g.n, of: g.of }); };
    const opt = (o, label, cost, why = "") => chip(foundry.utils.objectsEqual(say.act ?? {}, o), `data-act='${JSON.stringify(o)}'${(cost > me.chips) ? " disabled" : ""}`, label, [cost ? cr(cost) : "", why ? esc(why) : ""].filter(Boolean).join(" · "));
    let acts = "", go = "", b = null;
    if ( turn && trade && shift && (say.act?.do === "fold") ) go = T("go.fold");
    else if ( turn && trade && shift ) { go = held.length ? T((held.length === 5) ? "go.keepAll" : (held.length === 1) ? "go.keepOne" : "go.keep", { n: held.length }) : T("pickKeep"); say.act = held.length ? { do: "keep", cards: picks } : null; }
    else if ( turn && trade ) {
      const list = [[{ do: "draw" }, T("do.draw"), p.draw], ...((pub.top === null) ? [] : [[{ do: "take" }, T("do.take", { card: topVal }), p.take]]), ...((c === null) ? [] : [[{ do: "swap", card: c }, T("do.swap", { card: val(c) }), 0], ...((pub.top === null) ? [] : [[{ do: "swapTop", card: c }, T("do.swapTop", { card: val(c), top: topVal }), 0]])])];
      if ( R.field && (c !== null) && !me.moved?.includes("lock") ) list.push([{ do: "lock", card: c }, T("do.lock", { card: val(c) }), 0]);
      if ( R.field && !me.moved?.includes("free") ) field.forEach((x, i) => list.push([{ do: "free", card: i }, T("do.free", { card: said(G.valueOf(x)) }), 0]));
      acts = `${list.map(([o, l, cost]) => opt(o, esc(l), cost, ["lock", "free"].includes(o.do) ? "" : does(o))).join("")}${opt({ do: "stand" }, esc(T("do.stand")), 0)}${opt({ do: "fold" }, esc(T("do.fold")), Math.min(p.fold, me.chips))}`;
      go = say.act ? T(`go.${say.act.do}`, { card: (say.act.do === "free") ? said(G.valueOf(field[say.act.card])) : (say.act.card === undefined) ? topVal : val(say.act.card), top: topVal }) : "";
    } else if ( turn ) {
      b = G.bets(pub, me);
      acts = `${opt({ do: "call" }, esc(T(b.owed ? (b.short ? "do.callShort" : "do.call") : "do.check")), b.owed)}${b.raises.map(to => opt({ do: "raise", to }, esc(T(pub.call ? "do.raise" : "do.bet", { n: cr(to) })), 0)).join("")}${b.all ? opt({ do: "raise", to: b.all }, esc(T((b.all === me.bet + me.chips) ? "do.all" : "do.most")), b.all) : ""}${G.mayEnd(pub) ? opt({ do: "end" }, esc(T("do.end")), b.owed) : ""}${opt({ do: "fold" }, esc(T("do.fold")), Math.min(p.fold, me.chips))}`;
      go = say.act ? ((say.act.do === "raise") ? T(pub.call ? "go.raise" : "go.bet", { n: cr(say.act.to) }) : (say.act.do === "call") ? T(b.owed ? "go.call" : "go.check", { n: cr(b.owed) }) : T((say.act.do === "end") ? "go.end" : "go.fold")) : "";
    }
    const kept = i => i < me.kept, at = i => shift ? (kept(i) || picks.includes(i)) : (c === i);
    return `<div class="hand"><div class="cards${shift ? " apart" : ""}">${field.map(x => `<span class="pick safe">${cardIn(pub, x, shift ? 68 : 88)}<small>${esc(T("inField"))}</small></span>`).join("")}${cards.map((x, i) => (turn && trade && !(shift && kept(i))) ? `<button type="button" class="pick${at(i) ? " up" : ""}" aria-pressed="${at(i)}" data-card="${i}">${cardIn(pub, x, shift ? 68 : 88)}</button>` : `<span class="pick${(shift && turn && trade) ? " up" : ""}">${cardIn(pub, x, shift ? 68 : 88)}</span>`).join("")}</div>
      <div class="sum"><small>${esc(me.npc || game.user.isGM ? T("handOf", { name: me.name }) : T("yourHand"))}</small><b class="${((pub.game === "spike") ? !w.sum : ["hit", "array", "pure", "minus"].includes(w.name)) ? "zero" : w.bust ? "bust" : ""}">${said(w.sum)}</b><span>${esc(!w.name ? "" : (w.name === "off") && shift ? T("awayBy", { n: w.by }) : handName(pub, w.name))}</span><small>${esc(T("left", { n: cr(me.chips) }))}</small></div>
      <div class="acts"><h4>${esc(T("ifNow"))}</h4>${guide(this.#odds.chance, readAs)}
        ${turn ? `<h4>${esc(T(trade ? "yourTurn" : "yourBet"))}</h4>${shift && trade ? `<p>${esc(T((pub.round === 1) ? "keepFirst" : "keepThen"))}</p><div class="chips">${opt({ do: "fold" }, esc(T("do.fold")), 0)}</div>` : `<div class="chips">${acts}</div>`}${(trade && !shift && (c === null)) ? `<p class="none">${esc(T("pickCard"))}</p>` : ""}${main(`data-go="${me.id}"${say.act ? "" : " disabled"}`, esc(go || T("choose")))}` : ""}
        ${this.#peeks(pub, me)}</div></div>`;
  }
  #peeks(pub, me) {
    const n = numbers(me), marks = (pub.cheat && n.liar && !this.sees?.peeked.includes(me.id)) ? pub.seats.filter(o => o.in && (o !== me) && o.cards) : [];
    const off = G.active(pub) ? pub.seats.filter(o => G.mayDistract(pub, me.id, o.id)) : [];
    return `${off.length ? `<h4>${esc(T("distract"))}</h4><div class="chips">${off.map(o => chip(false, `data-distract="${o.id}" data-for="${me.id}"`, esc(o.name))).join("")}<small>${esc(game.i18n.localize(`SAGA.Skill.${n.how ?? "deception"}`))} ${signed(n.talk ?? 0)}</small></div>` : ""}${marks.length ? `<h4>${esc(T("peek"))}</h4><div class="chips">${marks.map(o => chip(false, `data-peek="${o.id}" data-for="${me.id}"`, esc(T("peekAt", { name: o.name })))).join("")}<small>${esc(game.i18n.localize("SAGA.Skill.deception"))} ${signed(n.lie)}</small></div>` : ""}`;
  }
  #whose = me => esc((me.npc || game.user.isGM) ? T("handOf", { name: me.name }) : T("yourHand"));

  /* ---- Kessel Sabacc: a pair of cards and a stack of chips ---- */
  #chips = s => `<span class="tokens" role="img" aria-label="${esc(T("chipsLeft", { n: s.tokens }))}">${Array(s.tokens).fill("<i></i>").join("")}${Array(s.staked).fill('<i class="risk"></i>').join("")}</span>`;
  #pair(pub, me, up) {
    const cards = this.sees?.cards?.[me.id] ?? [], drawn = (this.sees?.drawn?.id === me.id) ? this.sees.drawn.card : null, turn = up === me, reads = readsOf(pub, me), known = this.sees?.known?.[me.id] ?? {}, tops = (pub.tops ?? []).filter(x => x !== null);
    if ( !me.in || !cards.length ) return `<p class="none">${esc(T(me.sat ? "outOfHand" : "watching"))}</p>`;
    const rivals = pub.seats.filter(s => s.in && (s !== me)).map(o => ({ known: known[o.id] ?? [] })), key = JSON.stringify([cards, pub.round, tops, rivals]), odds = this.#odds.key === key ? this.#odds : (this.#odds = { key, chance: G.handOdds(cards, rivals, { seen: tops, tries: pub.round, pub }) });
    const [a, b] = cards.map(O.kindOf), open = [a, b].includes(7), w = open ? null : O.kesselWorth(cards), helps = c => { if ( reads < 2 ) return ""; const g = G.vague(O.kesselBetter(cards, c, [...tops, ...rivals.flatMap(r => r.known)]), 2); return !g.n ? T("helpsNot") : (g.n === g.of) ? T("helpsSure") : T("helps", { n: g.n, of: g.of }); };
    const does = (o, label, why = "") => chip(foundry.utils.objectsEqual(this.say.act ?? {}, o), `data-act='${JSON.stringify(o)}'${(o.do !== "stand") && !me.tokens ? " disabled" : ""}`, esc(label), esc(why)), colour = c => T(c ? "blood" : "sand"), cardName = c => { const k = O.kindOf(c); return !k ? T("sylopCard") : (k === 7) ? T("impostor") : String(k); };
    const act = this.say.act, list = [0, 1].map(c => `${does({ do: "draw", c }, T("do.drawOf", { deck: colour(c) }), helps(c))}${(pub.tops[c] === null) ? "" : does({ do: "take", c }, T("do.takeOf", { deck: colour(c), card: cardName(pub.tops[c]) }))}`).join("");
    const go = !act ? T("choose") : (act.do === "stand") ? T("go.stand") : T((act.do === "draw") ? "go.drawOf" : "go.takeOf", { deck: colour(act.c), card: (act.do === "take") ? cardName(pub.tops[act.c]) : "" });
    return `<div class="hand"><div class="cards">${cards.map(x => `<span class="pick">${kesselCard(x, 88)}</span>`).join("")}${(drawn !== null) ? `<span class="pick up fresh">${kesselCard(drawn, 88)}</span>` : ""}</div>
      <div class="sum"><small>${this.#whose(me)}</small><b class="${(w && !w.by) ? "zero" : ""}">${w ? (w.by || "=") : "?"}</b><span>${esc(w ? (w.by ? T("apartBy", { n: w.by }) : handName(pub, w.name)) : T("rollsLater"))}</span>${this.#chips(me)}<small>${esc(T("chipsLeft", { n: me.tokens }))}</small></div>
      <div class="acts"><h4>${esc(T("ifNow"))}</h4>${guide(odds.chance, reads)}
        ${!turn ? "" : (pub.phase === "pick") ? ((drawn === null) ? "" : `<h4>${esc(T("keepWhich"))}</h4><div class="chips">${main(`data-for="${me.id}" data-foract='{"keep":"new"}'`, esc(T("keepNew", { card: cardName(drawn) })))}${main(`data-for="${me.id}" data-foract='{"keep":"old"}'`, esc(T("keepOld", { card: cardName(cards[O.colourOf(drawn)]) })))}</div>`)
          : `<h4>${esc(T("yourTurn"))}</h4><div class="chips">${list}${does({ do: "stand" }, T("do.stand"))}</div><p class="none">${esc(T(me.tokens ? "drawCosts" : "noChips"))}</p>${main(`data-go="${me.id}"${act ? "" : " disabled"}`, esc(go))}`}
        ${this.#peeks(pub, me)}</div></div>`;
  }
  #chipsDown(pub) {
    const r = pub.result, by = id => pub.seats.find(s => s.id === id), top = r.champion ? by(r.champion) : null;
    return `${r.shown.length ? `<div class="shows">${r.shown.map(x => { const s = by(x.id), rolled = Object.values(x.dice); return `<div class="show${x.won ? " best" : ""}"><div class="cards apart">${x.cards.map(c => kesselCard(c, x.won ? 76 : 56)).join("")}</div>${rolled.length ? `<div class="rolled">${rolled.map(d => `<span>${d.map(n => die(n)).join("")}</span>`).join("")}</div>` : ""}${face(s, x.won ? 54 : 42)}<b>${esc(s.name)}</b><strong>${(x.name === "pure") ? "◎ ◎" : x.values.join(" · ")}</strong><small>${esc(x.by ? T("apartBy", { n: x.by }) : handName(pub, x.name))}</small><small>${esc(x.won ? T("chipsBack") : T(x.left ? "chipsLost" : "chipsOut", { n: x.lost }))}</small>${x.left ? this.#chips({ tokens: x.left, staked: 0 }) : ""}</div>`; }).join("")}</div>` : ""}${this.#champion(pub, top)}`;
  }
  #champion = (pub, s) => s ? `<div class="take">${pub.result.shown.length ? "" : face(s, 76)}<small>${esc(T((pub.game === "duel") ? "winsMatch" : "lastChips", { name: s.name }))}</small><b>+${cr(pub.result.won[s.id])}</b></div>` : "";

  /* ---- Pazaak: two mats, and the side cards ---- */
  #mats(pub, me, act) {
    const r = pub.result, who = pub.seats.filter(s => s.board), first = who.includes(me) ? me : who[0], up = pub.seats[pub.turn], known = s => me ? (this.sees?.known?.[me.id]?.[s.id] ?? []) : [], own = s => game.user.isGM && s.npc ? (this.sees?.cards?.[s.id] ?? []) : null;
    const mat = s => { const t = O.totalOf(s), seen = own(s) ?? known(s), won = r?.best.includes(s.id); return `<div class="mat${(s === up) ? " now" : ""}${won ? " taken" : ""}"><header>${face(s, 42)}<span><b>${esc(s.name)}</b><small>${esc(r ? "" : act(s))}</small></span><span class="sets" role="img" aria-label="${esc(T("setsWon", { n: s.sets }))}">${[0, 1, 2].map(i => `<i class="${(i < s.sets) ? "on" : ""}"></i>`).join("")}</span><strong class="${(t > 20) ? "bust" : (t === 20) ? "zero" : ""}">${t}</strong></header>
      <div class="grid">${Array.from({ length: 9 }, (_, i) => s.board[i] ? mainCard(s.board[i], 42) : '<span class="gap"></span>').join("")}</div>${((s === me) || !s.in) ? "" : `<div class="fan">${seen.map(c => sideCard(c, 34)).join("")}${Array(Math.max(0, s.cards - seen.length)).fill(cardBack(28)).join("")}</div>`}</div>`; };
    const best = r && pub.seats.find(s => s.id === r.best[0]);
    return `<div class="mats">${[first, ...who.filter(s => s !== first)].map(mat).join("")}</div>${r?.why ? `<p class="setover">${esc(T(`setBy.${r.why}`, { name: best?.name ?? "" }))}</p>` : ""}${(r?.champion && (pub.phase === "show")) ? this.#champion(pub, best) : ""}`;
  }
  #side(pub, me, up) {
    const cards = this.sees?.cards?.[me.id] ?? [], turn = up === me, say = this.say, reads = readsOf(pub, me), other = pub.seats.find(s => s.in && (s !== me)), t = O.totalOf(me);
    if ( !me.in || !other ) return `<p class="none">${esc(T(me.sat ? "outOfHand" : "watching"))}</p>`;
    const x = Number.isInteger(say.card) && (cards[say.card] !== undefined) ? O.sideOf(cards[say.card]) : null, sign = x ? (x.signs.includes(say.sign) ? say.sign : (t > 20) ? x.signs.at(-1) : x.signs[0]) : 0, now = t + ((x?.v ?? 0) * sign), extra = x ? { card: say.card, sign } : {}, seen = this.sees?.known?.[me.id]?.[other.id] ?? [], over = now > 20, full = !over && (me.board.length + (x ? 1 : 0) >= 9);
    const key = JSON.stringify([me.board, me.stood, other.board, other.stood, other.cards, cards, extra, seen, turn]), chance = act => O.duelOdds(me, other, cards, act, { size: other.cards, seen, pool: pub.side });
    if ( this.#odds.key !== key ) this.#odds = { key, ...(turn ? { end: chance({ do: "end", ...extra }), stand: chance({ do: "stand", ...extra }) } : {}) };
    const o = this.#odds, act = (kind, label) => main(`data-for="${me.id}" data-foract='${JSON.stringify({ do: kind, ...extra })}'`, esc(label)), line = (kind, label) => `<div class="way">${act(kind, label)}${guide(o[kind], reads)}</div>`;
    const choices = over ? line("end", T("bustNow")) : full ? line("end", T("fullNow")) : (now === 20) ? line("stand", T("standOn", { n: now })) : `${line("stand", T("standOn", { n: now }))}${line("end", T(other.stood ? "drawOn" : "endTurn"))}`;
    return `<div class="hand"><div class="cards apart">${cards.map((c, i) => turn ? `<button type="button" class="pick${(say.card === i) ? " up" : ""}" aria-pressed="${say.card === i}" data-card="${i}">${sideCard(c, 76)}</button>` : `<span class="pick">${sideCard(c, 76)}</span>`).join("") || `<p class="none">${esc(T("noSide"))}</p>`}</div>
      <div class="sum"><small>${esc(T(x ? "wouldBe" : "total"))}</small><b class="${over ? "bust" : (now === 20) ? "zero" : ""}">${now}</b></div>
      <div class="acts">${turn ? `<h4>${esc(T("winSet"))}</h4>${(x && (x.signs.length > 1)) ? `<div class="chips">${[1, -1].map(k => chip(sign === k, `data-sign="${k}"`, esc(T("playAs", { card: said(x.v * k) })))).join("")}</div>` : ""}${choices}${(cards.length && !x) ? `<p class="none">${esc(T((over) ? "saveIt" : "maySide"))}</p>` : ""}` : `<p class="none">${esc(T(me.stood ? "youStand" : "waitFor", { name: other.name }))}</p>`}
        ${this.#peeks(pub, me)}${turn ? `<div class="chips">${chip(false, `data-for="${me.id}" data-foract='{"do":"fold"}'`, esc(T("giveUp")))}</div>` : ""}</div></div>`;
  }

  /* ---- The end of a hand with bets ---- */
  #showdown(pub) {
    const r = pub.result, by = id => pub.seats.find(s => s.id === id), best = by(r.best[0]), side = Object.entries(r.won).filter(([id, n]) => (id !== best?.id) && n), paid = Object.entries(r.paid ?? {}).filter(([, n]) => n).map(([id, n]) => `<p>${esc(T("bustPays", { name: by(id).name, n: cr(n) }))}</p>`).join(""), aim = r.target ? `<div class="aim"><small>${esc(T("reach"))}</small><b>${said(r.target.n)}</b>${suitShape(r.target.suit, 26)}</div>` : "";
    return `${aim}${r.shown.length ? `<div class="shows">${r.shown.map((x, n) => { const s = by(x.id), i = r.none ? 1 : n; return `<div class="show${i ? "" : " best"}"><div class="cards">${x.cards.map(c => cardIn(pub, c, i ? 56 : 76)).join("")}</div>${face(s, i ? 42 : 54)}<b>${esc(s.name)}</b><strong>${said(x.sum)}</strong><small>${esc((r.target && (x.name === "off")) ? T("awayBy", { n: Math.abs(x.sum - r.target.n) }) : handName(pub, x.name))}</small>${(x.extra !== null) && (x.extra !== undefined) ? `<div class="demise"><small>${esc(T("demise"))}</small>${cardIn(pub, x.extra, 40)}</div>` : ""}</div>`; }).join("")}</div>` : ""}
      <div class="take">${r.none ? `<small>${esc(T("allBust", { n: cr(pub.sabacc) }))}</small>` : `${r.shown.length ? "" : face(best, 76)}<small>${esc(T(r.shown.length ? (r.sabacc ? "takesBoth" : "takesPot") : "lastOne", { name: best.name }))}${r.blind ? ` ${esc(T("blind"))}` : ""}</small><b>+${cr(r.won[best.id])}</b>`}${paid}${side.map(([id, n]) => `<p>${esc(T("getsSide", { name: by(id).name, n: cr(n) }))}</p>`).join("")}${(!r.sabacc && !r.none && pub.sabacc) ? `<p class="none">${esc(T((pub.game === "classic") ? "sabaccWaits" : "sabaccStays", { n: cr(pub.sabacc) }))}</p>` : ""}</div>`;
  }
  /** What the GM has besides: those who play by themselves, those who are away, the next hand. */
  #dealer(pub, me, up, going, p) {
    const npcs = pub.seats.filter(s => s.npc), away = (G.active(pub) && up && !up.npc) ? up : null, match = !G.rulesOf(pub).bets, unsat = going ? [] : pub.seats.filter(s => !s.npc && (s !== me) && !s.sat && (purse(pub, s) >= pub.buyIn)), can = pub.seats.filter(s => s.sat && (s.chips >= G.entry(pub))).length;
    const ways = !away ? [] : (pub.phase === "pick") ? [[{ keep: "old" }, "keepFor"]] : (pub.game === "shift") && (pub.phase === "trade") ? [[{ do: "keep", cards: [0, 1, 2, 3, 4] }, "keepAllFor"], [{ do: "fold" }, "foldFor"]] : (pub.phase === "trade") ? [[{ do: "stand" }, "standFor"], ...(match ? [] : [[{ do: "fold" }, "foldFor"]])] : [[{ do: "call" }, G.bets(pub, away).owed ? "callFor" : "checkFor"], [{ do: "fold" }, "foldFor"]];
    const box = (title, inner) => `<div><h4>${esc(title)}</h4><div class="chips">${inner}</div></div>`;
    return `<div class="gmrow">${npcs.map(s => box(s.name, `${chip(s.auto, `data-gm="auto" data-for="${s.id}"`, esc(T("byItself")))}${chip(!s.auto, `data-gm="auto" data-for="${s.id}"`, esc(T("iPlay")))}${s.auto ? `</div><div class="chips">${levels(s, k => `data-gm="level" data-for="${s.id}" data-to="${k}"`)}` : ""}${(pub.cheat && s.n.liar) ? chip(s.sly, `data-gm="sly" data-for="${s.id}"`, esc(T("cheats"))) : ""}`)).join("")}
      ${away ? box(T("turnOf", { name: away.name }), `${ways.map(([o, k]) => chip(false, `data-for="${away.id}" data-foract='${JSON.stringify(o)}'`, esc(T(k, { name: away.name })))).join("")}`) : ""}
      ${unsat.length ? box(T("notSat"), unsat.map(s => chip(false, `data-do="sit" data-for="${s.id}"`, esc(T("sitFor", { name: s.name })))).join("")) : ""}</div>
      <footer>${chip(false, "data-close", esc(T("closeTable")))}${going ? chip(false, 'data-gm="off"', esc(T(match ? "callOffMatch" : "callOff"))) : ""}${(pub.phase === "reveal") ? main('data-gm="deal"', esc(T((pub.game === "duel") ? "nextSet" : "nextRound"))) : going ? "" : main(`data-gm="deal"${(can < 2) ? " disabled" : ""}`, esc(T(!pub.hand ? "deal" : match ? "nextMatch" : "nextHand")))}</footer>`;
  }
  /** Who tried to throw whom off, and how it went. The GM sees the numbers too. */
  #talked(pub) {
    if ( !G.active(pub) ) return "";
    const by = id => pub.seats.find(s => s.id === id)?.name ?? "";
    return G.talk(pub).map(t => { const l = game.user.isGM ? this.sees?.said?.findLast(x => (x.by === t.by) && (x.of === t.of)) : null; return `<p class="said${t.ok ? " ok" : ""}">${esc(T(t.ok ? "threwOff" : "keptCool", { name: by(t.by), of: by(t.of) }))}${l ? ` <small>${esc(game.i18n.localize(`SAGA.Skill.${l.how}`))} ${l.total}, ${esc(T("againstWill", { n: l.will }))}</small>` : ""}</p>`; }).join("");
  }
  /** Who saw whom: for those who saw it, and for the GM. */
  #notices(pub) {
    const by = id => pub.seats.find(s => s.id === id), table = pub.kind === "table", live = s => table ? (s?.in && G.active(pub)) : (s && !s.caught);
    if ( !this.sees ) return "";
    if ( game.user.isGM ) return this.sees.log.filter(l => by(l.by)).map(l => `<div class="ask"><p><b>${esc(T(table ? "gmPeek" : "gmCheat", { name: by(l.by).name, of: by(l.of)?.name ?? "" }))}</b> ${esc(game.i18n.localize("SAGA.Skill.deception"))} ${minus(l.lie)}. ${esc(l.seen.length ? T("seenBy", { names: l.seen.map(x => `${by(x.id)?.name} (${x.total})`).join(", ") }) : T("seenByNone"))}</p>${live(by(l.by)) ? `<div class="chips">${chip(false, `data-gm="thrown" data-for="${l.by}"`, esc(T(!table ? "loseStake" : G.rulesOf(pub).bets ? "throwOut" : "throwOutMatch", { name: by(l.by).name })))}</div>` : ""}</div>`).join("");
    return this.sees.notices.filter(n => by(n.by)).map(n => `<div class="ask"><p><b>${esc(T(table ? "youSawPeek" : "youSawCheat", { name: by(n.by).name, of: (this.sees.cards?.[n.of] ? T("yourCards") : by(n.of) ? T("cardsOf", { name: by(n.of).name }) : "") }))}</b> ${esc(T("onlyYou"))}</p></div>`).join("");
  }

  /** @override */
  _replaceHTML(result, content) {
    const top = content.scrollTop, was = content.contains(document.activeElement) ? document.activeElement : null, at = was && Object.entries(was.dataset ?? {}).map(([k, v]) => `[data-${k.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`)}="${CSS.escape(v)}"]`).join("");
    content.innerHTML = result; content.scrollTop = top;
    if ( at ) content.querySelector(at)?.focus({ preventScroll: true });
    if ( this.window.title ) this.window.title.textContent = this.title;
    const on = (sel, fn, type = "click") => content.querySelectorAll(sel).forEach(el => el.addEventListener(type, () => fn(el))), s = this.set, say = this.say, again = () => { this.render(); rules?.render(); };
    const ask = async (el, what) => { el.disabled = true; const got = await relay("gamble", what); if ( got === "poor" ) ui.notifications.warn(T("tooPoor")); if ( [false, "poor"].includes(got) ) el.disabled = false; return got; };
    // Setting up
    on("[data-put]", el => { const v = el.dataset.to; if ( el.dataset.put === "game" ) s.table = null; s[el.dataset.put] = /^\d+$/.test(v) ? Number(v) : (v === "true") ? true : (v === "false") ? false : v; again(); });
    for ( const k of ["limit", "buyIn", "security"] ) on(`[name=${k}]`, el => { s[k] = Math.max(1, Math.floor(Number(el.value) || 1)); again(); }, "change");
    on("[data-who]", el => { const u = el.dataset.who; if ( !s.who.delete(u) ) s.who.add(u); again(); });
    on("[data-sly]", el => { const n = s.npcs[Number(el.dataset.sly)]; n.sly = !n.sly; again(); });
    on("[data-level]", el => { s.npcs[Number(el.dataset.level)].level = el.dataset.to; again(); });
    on("[data-drop]", el => { s.npcs.splice(Number(el.dataset.drop), 1); again(); });
    on("[data-npc]", async () => { const n = await pickNpc(); if ( n ) { s.npcs.push(n); again(); } });
    on("[data-open]", el => { el.disabled = true; open(s); });
    // Playing
    on("[data-seat]", el => { this.seat = (this.seat === el.dataset.seat) ? null : el.dataset.seat; delete say.act; delete say.card; delete say.cards; delete say.sign; again(); });
    on("[data-stake]", el => { say.stake = Number(el.dataset.stake); again(); });
    on("[name=stake]", el => { say.stake = Math.max(1, Math.floor(Number(el.value) || 1)); again(); }, "change");
    on("[data-how]", el => { say.how = el.dataset.how; again(); });
    on("[data-place]", async el => { el.disabled = true; await place(el.dataset.place, this.now); again(); });
    on("[data-sign]", el => { say.sign = Number(el.dataset.sign); again(); });
    on("[data-card]", el => { const c = Number(el.dataset.card), g = playing()?.game; if ( g === "shift" ) { const l = new Set(say.cards ?? []); if ( !l.delete(c) ) l.add(c); say.cards = [...l].sort(); delete say.act; return again(); } if ( g === "duel" ) { say.card = (say.card === c) ? null : c; delete say.sign; return again(); } say.card = (say.card === c) ? null : c; if ( say.card === null ) { if ( say.act?.card !== undefined ) delete say.act; } else say.act = { do: "swap", card: c }; again(); });
    on("[data-act]", el => { say.act = JSON.parse(el.dataset.act); again(); });
    on("[data-go]", async el => { const act = say.act, got = await ask(el, { do: "play", seat: el.dataset.go, act }); if ( got && ["lock", "free"].includes(act?.do) ) { delete say.act; delete say.card; again(); } });
    on("[data-foract]", el => ask(el, { do: "play", seat: el.dataset.for, act: JSON.parse(el.dataset.foract) }));
    on("[data-peek]", el => ask(el, { do: "peek", seat: el.dataset.for, of: el.dataset.peek }));
    on("[data-distract]", el => ask(el, { do: "distract", seat: el.dataset.for, of: el.dataset.distract }));
    on("[data-do]", el => ask(el, { do: el.dataset.do, seat: el.dataset.for }));
    on("[data-gm]", async el => { el.disabled = true; await change((pub, hid) => GM[el.dataset.gm](pub, hid, pub.seats.find(x => x.id === el.dataset.for), el.dataset.to)); again(); });
    on("[data-close]", () => close());
  }
  /** @override */
  _onClose(options) { super._onClose?.(options); app = null; tableCard(); }
  /** @override */
  async _onRender(context, options) { await super._onRender?.(context, options); tableCard(); }
}

/* -------------------------------------------- */
/*  The rules of every game                     */
/* -------------------------------------------- */

/** How each game is played: the one on the table first, and any other for the asking. It stays open beside the game. */
class GambleRules extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = { id: "saga-gamble-rules", classes: ["saga", "saga-attack", "saga-gamble"], tag: "div", window: { icon: "fa-solid fa-circle-question", resizable: true, title: "SAGA.Gamble.howPlayed" }, position: { width: 600, height: "auto" } };
  /** What was picked here, and what was being played or set up then: another game there, and this follows. */
  pick = null; #on = "";
  /** @override */
  async _renderHTML() {
    const pub = playing(), set = app?.set, full = cardGames() || (pub?.kind === "table"), now = (pub ? pub.kind === "table" : set?.table) ? `table.${pub?.game ?? set.table}` : `game.${pub?.game ?? set?.game ?? "pazaak"}`;
    if ( (now !== this.#on) || (!full && this.pick?.startsWith("table.")) ) { this.#on = now; this.pick = null; }
    const at = this.pick ?? now, [kind, k] = at.split("."), list = (key, name) => `<div>${full ? `<small>${esc(T(name))}</small>` : ""}<div class="chips">${Object.keys((key === "table") ? G.TABLES : G.GAMES).map(x => chip(at === `${key}.${x}`, `data-rules="${key}.${x}"`, esc(T(`${key}.${x}`)))).join("")}</div></div>`;
    return `<div class="gamble ranks"><div class="pair">${list("game", "oneRoll")}${full ? list("table", "byCards") : ""}</div><h3>${esc(T(at))}</h3><p>${esc(T(`about.${k}`))}</p>${(kind === "table") ? this.#cards(k, pub, set) : this.#roll(k, pub, set)}</div>`;
  }
  #list = lines => `<ul>${lines.map(x => `<li>${esc(x)}</li>`).join("")}</ul>`;
  #part = (title, inner) => `<h4>${esc(title)}</h4>${inner}`;
  /* Card by card */
  #cards(k, pub, set) {
    const R = G.TABLES[k], one = pub ? pub.buyIn : set?.buyIn, p = one ? G.prices(one, k) : null, cheat = pub ? pub.cheat !== false : set?.cheat !== false;
    const costs = !p ? "" : this.#part(T("prices"), `<dl>${(R.bets ? ["ante", "sabacc", "draw", "take", "fold"] : ["ante"]).filter(x => p[x]).map(x => `<div><dt>${esc(T(`price.${(x === "ante") && !R.bets ? "match" : x}`))}</dt><dd>${cr(p[x])}</dd></div>`).join("")}</dl>`);
    const off = this.#part(T("distract"), this.#list([T(`offRule.${(k === "kessel") ? "round" : (k === "duel") ? "set" : "hand"}`), T("offRule.does")]));
    return `${this.#list(game.i18n.translations.SAGA.Gamble.rules[k])}${R.hands.length ? this.#part(T("whatBeats"), `<ol>${R.hands.map(h => `<li><b>${esc(handName({ game: k }, h))}</b><small>${esc(madeOf({ game: k }, h))}</small></li>`).join("")}</ol>`) : ""}${costs}${off}${cheat ? this.#part(T("peek"), this.#list([T(`peekRule.${(k === "kessel") ? "round" : (k === "duel") ? "set" : "hand"}`), T("peekSeen")])) : ""}`;
  }
  /* One roll each. (Only the way it is being played, when that is known.) */
  #roll(k, pub, set) {
    const { luck } = G.GAMES[k], L = G.ladderOf(k), vs = luck ? "house" : pub ? pub.vs : set?.vs, roll = T(luck ? "rollRule.luck" : "rollRule.skill"), cheat = way => luck ? "" : this.#part(T("cheating"), this.#list([T("rollRule.cheat"), T(`rollRule.${way}`)]));
    const ladder = `<dl>${L.map((r, i) => `<div><dt>${esc(reach(L, i))}</dt><dd>${esc(T(`rung.${i}`))}</dd></div>`).join("")}</dl>`;
    const ways = { house: () => `${this.#list([T("rollRule.stake"), roll])}${this.#part(T("rollRule.gets"), ladder)}${cheat("caught")}`, each: () => `${this.#list([T("rollRule.all"), roll, T("rollRule.best"), T("rollRule.behind")])}${cheat("spotted")}` };
    return vs ? ways[vs]() : Object.entries(ways).map(([w, fn]) => `<h3>${esc(T(`rollRule.${w}Title`))}</h3>${fn()}`).join("");
  }
  /** @override */
  _replaceHTML(result, content) {
    content.innerHTML = result;
    content.querySelectorAll("[data-rules]").forEach(el => el.addEventListener("click", async () => { this.pick = el.dataset.rules; await this.render(); content.querySelector(`[data-rules="${this.pick}"]`)?.focus({ preventScroll: true }); content.scrollTop = 0; }));
  }
  /** @override */
  _onClose(options) { super._onClose?.(options); rules = null; }
}
let rules = null;
/** Beside the game when there is room for it. */
function openRules() {
  if ( rules ) return rules.close();
  const at = app?.position, right = at ? at.left + at.width + 10 : null, width = 600;
  rules = new GambleRules(right && (right + width < window.innerWidth) ? { position: { left: right, top: at.top } } : {});
  rules.render({ force: true });
}

/** Put a stake down and roll for it. Called off, the stake comes back. */
async function place(id, { stake, how }) {
  const pub = playing(), seat = pub?.seats.find(s => s.id === id), actor = actorOf(seat);
  if ( !actor?.isOwner ) return;
  if ( seat.state !== "in" ) { const got = await relay("gamble", { do: "stake", seat: id, stake }); if ( got === "poor" ) ui.notifications.warn(T("tooPoor")); if ( [false, "poor"].includes(got) ) return; }
  const { promptCheck } = await import("./rolls.mjs"), s = actor.system, luck = G.GAMES[pub.game].luck, cheat = !luck && (how === "cheat"), use = { call: `gamble:${pub.id}:${pub.n}:${id}:${cheat ? "cheat" : "fair"}`, tags: TAGS, private: true, take10: false, take20: false };
  const given = luck ? 0 : cheat ? more(s, ["skill.deception", "skill.all"]) : more(s, "ability.wis");
  if ( given ) use.html = `<p class="sc-given"><b>${signed(given)}</b> ${esc(T("knack"))}</p>`;
  const flavor = `${gameName(pub)}: ${T(luck ? "luck" : cheat ? "cheat" : "fair")}`;
  const stood = (luck || cheat) ? undefined : await (await import("./skilluse.mjs")).rollStandIn(actor, "ability.wis", { flavor, use });
  const made = (stood !== undefined) ? stood : luck ? await promptCheck(actor, { mod: 0, flavor, targets: [], fast: true, use })
    : cheat ? await promptCheck(actor, { mod: s.skills.deception.total, flavor, targets: ["skill.deception", "skill.all"], use })
    : await promptCheck(actor, { mod: s.abilities.wis.mod + s.conditionPenalty + (s.modifiers.totals["ability.wis"] ?? 0), flavor, targets: ["ability.wis"], use });
  if ( !made ) await relay("gamble", { do: "back", seat: id });
}

/** An NPC for the table: one of the world's, one on the map, or one from a compendium. */
async function pickNpc() {
  const list = [], add = (a, words) => list.push({ id: a.uuid, name: a.name, img: a.img, words });
  for ( const t of canvas.scene?.tokens ?? [] ) if ( t.actor?.system?.skills && !t.actor.hasPlayerOwner && !t.actorLink ) add({ uuid: t.actor.uuid, name: t.name, img: t.texture?.src || t.actor.img }, T("onMap"));
  for ( const a of game.actors ) if ( a.system?.skills && !a.hasPlayerOwner ) add(a, T("inWorld"));
  for ( const pack of game.packs ) if ( (pack.documentName === "Actor") && pack.visible ) for ( const e of await pack.getIndex() ) if ( ["npc", "character"].includes(e.type) ) add(e, pack.metadata.label);
  const got = await (await import("./picker.mjs")).pickFrom(list, { title: T("seatNpc") }), a = got ? await fromUuid(got.id) : null;
  return a ? { id: `npc-${foundry.utils.randomID(8)}`, uuid: a.uuid, name: got.name, img: got.img, npc: true, auto: true, sly: false, level: "regular", n: numbersOf(a) } : null;
}

let app = null;
/** Whether this user may see the game that is on. */
const inSight = pub => !!pub && (game.user.isGM || !pub.aside);
export function openGamble() { if ( !game.user.isGM && !inSight(playing()) ) return null; app ??= new GambleWindow(); app.render({ force: true }); return app; }

/** The card at the side of the screen while a game is on: what is happening there, a click to open or close the window, and the GM's switch. */
let card = null;
function tableCard() {
  const pub = playing(), gm = game.user.isGM;
  if ( !inSight(pub) ) { card?.remove(); card = null; return; }
  if ( !card ) {
    card = document.createElement("section"); card.id = "saga-gametable"; card.className = "saga saga-dialog";
    card.addEventListener("click", async e => {
      const b = e.target.closest("button");
      if ( !b ) return;
      if ( b.dataset.t === "aside" ) { b.disabled = true; await change(GM.aside); b.disabled = false; }
      else if ( app?.rendered ) app.close(); else openGamble();
    });
  }
  const spot = document.getElementById("ui-right-column-1") ?? document.body;
  if ( card.parentElement !== spot ) spot.prepend(card);
  const table = pub.kind === "table", up = pub.seats[pub.turn], own = table ? (G.active(pub) && up && mine(up) && !(up.npc && up.auto)) : pub.seats.some(s => !s.npc && !gm && mine(s) && (s.state === ""));
  const says = pub.aside ? T("hiddenNow") : (own && !gm) ? T("yourTurn") : (table && G.active(pub) && up) ? T("turnOf", { name: up.name }) : table ? T("betweenHands") : undecided(pub).length ? T("placingStakes") : T("roundOver");
  card.classList.toggle("now", !!own && !pub.aside); card.classList.toggle("aside", !!pub.aside);
  card.innerHTML = `<button type="button" data-t="open" aria-expanded="${!!app?.rendered}"><i class="fa-solid fa-diamond" inert></i><span><b>${esc(gameName(pub))}</b><small>${esc(says)}</small></span><em>${esc(T(app?.rendered ? "cardClose" : "cardOpen"))}</em></button>${gm ? `<button type="button" data-t="aside" aria-pressed="${!!pub.aside}">${esc(T(pub.aside ? "showAll" : "hideAll"))}</button>` : ""}`;
}

/** The game has changed: everybody's window follows. It opens by itself when a game begins or comes back; after that each opens it when they like. */
let shown = "", away = false;
function follow() {
  const pub = playing(), now = pub?.id ?? "", aside = !!pub?.aside;
  if ( !now || (aside && !away) ) { if ( shown || aside ) { app?.close(); rules?.close(); } }
  else if ( !aside && ((now !== shown) || away) ) openGamble();
  else app?.render();
  rules?.render();
  if ( (now !== shown) || (aside !== away) ) ui.controls?.render({ reset: true });
  shown = now; away = aside;
  tableCard();
  drive();
}

export function registerGamble() {
  game.settings.register(ID, "gamble", { scope: "world", config: false, type: Object, default: {}, onChange: follow });
  game.settings.register(ID, "cardGames", { name: "SAGA.Settings.cardGames.name", hint: "SAGA.Settings.cardGames.hint", scope: "world", config: true, type: Boolean, default: false,
    onChange: () => { if ( app?.rendered ) { if ( !cardGames() ) app.set.table = null; app.render(); } if ( rules?.rendered ) rules.render(); } });
  game.settings.register(ID, "gambleHidden", { scope: "client", config: false, type: Object, default: {} });
  onRelay("gamble", async (data, user) => {
    if ( data.do === "look" ) { const pub = playing(); return pub ? look(pub, hidden(pub), pub.seats.filter(s => !s.npc && actorOf(s)?.testUserPermission(user, "OWNER"))) : false; }
    if ( !Object.hasOwn(DEEDS, data.do) || (!user.isGM && playing()?.aside) ) return false;
    return change(async (pub, hid) => {
      const seat = pub.seats.find(s => s.id === data.seat);
      if ( !seat || !(user.isGM || (!seat.npc && actorOf(seat)?.testUserPermission(user, "OWNER"))) ) return false;
      const got = await DEEDS[data.do](pub, hid, seat, data);
      return (got === "poor") ? stay("poor") : got;
    }).catch(err => { if ( err?.stay ) return err.stay; throw err; });
  });
  Hooks.on("createChatMessage", count);
  Hooks.on("updateChatMessage", count);
  Hooks.once("ready", follow);
  addTool("sagaGamble", { group: "downtime", title: "SAGA.Gamble.title", icon: "saga-art saga-art-gamble", when: () => game.user.isGM || inSight(playing()), open: () => openGamble() });
}
/** Nothing is changed, and whoever asked hears why. */
const stay = why => { throw Object.assign(new Error(why), { stay: why }); };
