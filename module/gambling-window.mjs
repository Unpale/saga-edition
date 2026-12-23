/**
 * Games of chance at the table: the window on everybody's screen, and what the GM's client does for it. The rules are in gambling.mjs.
 *
 *   What everybody may know is the world setting "gamble": one game at a time, kept by the GM's client.
 *   The deck, the hands, who looked at whose cards and who rolled what are in the client setting "gambleHidden", which stays in
 *   the GM's own browser. A player's client asks for the cards of its own characters (relay "gamble", do: "look") and is sent no others.
 *   Credits: at the sabacc table they are paid in with the seat and back when it is left; in a quick game each round is settled as it
 *   ends, and settled again by the difference when a roll changes afterwards (a reroll, a Force Point).
 */
import { SAGA, creditText } from "./config.mjs";
import { relay, onRelay } from "./relay.mjs";
import { addTool } from "./toolbar.mjs";
import { changeCredits } from "./ledger.mjs";
import { rollModifiers } from "./modifiers.mjs";
import * as G from "./gambling.mjs";

const ID = "saga-edition", TAGS = ["gambling"];
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const T = (key, data) => data ? game.i18n.format(`SAGA.Gamble.${key}`, data) : game.i18n.localize(`SAGA.Gamble.${key}`);
const num = n => Math.round(n).toLocaleString("en-US"), cr = n => creditText(num(n)), minus = n => (n < 0) ? `−${Math.abs(n)}` : `${n}`, signed = n => (n < 0) ? `−${Math.abs(n)}` : `+${n}`;
const net = n => (n < 0) ? `−${cr(-n)}` : n ? `+${cr(n)}` : cr(0);
const chip = (on, attrs, label, small = "") => `<button type="button" class="saga-chip${on ? " on" : ""}" aria-pressed="${!!on}" ${attrs}><span>${label}</span>${small ? ` <small>${small}</small>` : ""}</button>`;
const main = (attrs, label) => `<button type="button" class="primary" ${attrs}>${label}</button>`;
const copy = o => foundry.utils.deepClone(o);

const read = key => { try { const r = game.settings.get(ID, key); return r?.id ? copy(r) : null; } catch { return null; } };
export const playing = () => read("gamble");
const hidden = pub => { const h = read("gambleHidden"); return (h?.id === pub.id) ? h : { ...G.newHidden(pub.id), rolls: {}, log: [] }; };
let queue = Promise.resolve();
/** Change the game, one change after another. fn(pub, hid): false leaves it as it was. Only on the GM's client. */
const change = fn => { const run = queue.then(async () => { const pub = playing(); if ( !pub ) return false; const hid = hidden(pub), done = await fn(pub, hid); if ( done === false ) return false; await put(pub, hid); return done ?? true; }); queue = run.catch(err => { if ( !err?.stay ) console.error(`${ID} | games of chance`, err); }); return run; };
/** (What is hidden first: whoever hears of the change asks for their cards at once.) */
async function put(pub, hid) { pub.v = (pub.v ?? 0) + 1; await game.settings.set(ID, "gambleHidden", hid); await game.settings.set(ID, "gamble", pub); }

/* -------------------------------------------- */
/*  Who gambles, and how well                   */
/* -------------------------------------------- */

const more = (s, target) => rollModifiers(s.modifiers?.reminders ?? [], [target].flat(), "", { tags: TAGS, skipPlain: true }).bonus;
/** Somebody's numbers for it: play (a Wisdom check to gamble), wits (what they read a hand with: no level in it), lie, sees. */
export function numbersOf(actor) {
  const s = actor?.system;
  if ( !s?.abilities ) return { play: 0, wits: 0, lie: 0, sees: 0, liar: false };
  const own = (s.modifiers?.totals?.["ability.wis"] ?? 0) + more(s, "ability.wis"), wis = s.abilities.wis.mod;
  return { play: s.halfLevel + wis + (s.conditionPenalty ?? 0) + own, wits: wis + own, lie: (s.skills?.deception?.total ?? 0) + more(s, ["skill.deception", "skill.all"]), sees: (s.skills?.perception?.total ?? 0) + more(s, ["skill.perception", "skill.all"]), liar: !!s.skills?.deception?.trained };
}
const actorOf = seat => fromUuidSync(seat?.uuid ?? "");
const numbers = seat => seat.n ?? numbersOf(actorOf(seat));
const mine = seat => seat.npc ? game.user.isGM : !!actorOf(seat)?.isOwner;
/** Whose cards this user may look at. (The GM plays the NPCs, and leaves the players' cards to them.) */
const holds = seat => mine(seat) && (seat.npc || !game.user.isGM);
const d20 = async () => (await new foundry.dice.Roll("1d20").evaluate()).total;
const purse = seat => actorOf(seat)?.system.credits ?? 0;

/* -------------------------------------------- */
/*  The GM's side                               */
/* -------------------------------------------- */

const settle = (seat, by, why) => (!seat.npc && by) ? changeCredits(actorOf(seat), by, why) : null;
const gameName = pub => T(`game.${pub.kind === "table" ? "table" : pub.game}`);

/** What a player may ask for, or the GM do for them. The seat is theirs. */
const DEEDS = {
  /* The sabacc table */
  sit: (pub, hid, seat) => {
    if ( (pub.kind !== "table") || !["seats", "show"].includes(pub.phase) ) return false;
    if ( !seat.npc && (purse(seat) < pub.buyIn) ) return "poor";
    seat.sat = true; seat.chips += pub.buyIn; seat.bought = (seat.bought ?? 0) + pub.buyIn;
    return settle(seat, -pub.buyIn, T("why.in", { game: gameName(pub) }));
  },
  leave: (pub, hid, seat) => {
    if ( pub.kind !== "table" ) return DEEDS.out(pub, hid, seat);
    if ( seat.in && ["trade", "bet"].includes(pub.phase) ) return false;
    const back = seat.chips; seat.took = (seat.took ?? 0) + back; Object.assign(seat, { sat: false, chips: 0, act: "" });
    return settle(seat, back, T("why.out", { game: gameName(pub) }));
  },
  play: (pub, hid, seat, { act }) => (pub.kind === "table") && G.play(pub, hid, seat.id, act),
  peek: async (pub, hid, seat, { of }) => {
    const n = numbers(seat);
    if ( (pub.kind !== "table") || !n.liar || !G.mayPeek(pub, hid, seat.id) ) return false;
    const lie = (await d20()) + n.lie, seen = [];
    for ( const s of pub.seats ) if ( s.in && (s !== seat) ) { const total = (await d20()) + numbers(s).sees; if ( total >= lie ) seen.push({ id: s.id, total }); }
    if ( G.peek(pub, hid, seat.id, of, seen.map(s => s.id)) === false ) return false;
    (hid.log ??= []).push({ hand: pub.hand, by: seat.id, of, lie, seen });
  },
  /* A quick game */
  stake: (pub, hid, seat, { stake }) => {
    stake = Math.floor(stake);
    if ( (pub.kind !== "quick") || !(stake > 0) || (stake > pub.limit) || ["done", "rolled"].includes(seat.state) ) return false;
    if ( !seat.npc && (purse(seat) < stake) ) return "poor";
    seat.stake = stake; seat.state = "in";
  },
  back: (pub, hid, seat) => { if ( seat.state !== "in" ) return false; seat.state = ""; },
  out: async (pub, hid, seat) => { if ( ["done", "rolled"].includes(seat.state) ) return false; seat.state = (seat.state === "out") ? "" : "out"; await reckon(pub, hid); }
};
/** The GM's own. */
const GM = {
  deal: (pub, hid) => { hid.log = []; return G.deal(pub, hid); },
  auto: (pub, hid, seat) => { seat.auto = !seat.auto; },
  sly: (pub, hid, seat) => { seat.sly = !seat.sly; },
  thrown: async (pub, hid, seat) => {
    if ( pub.kind === "table" ) return G.throwOut(pub, hid, seat.id);
    seat.caught = true; await reckon(pub, hid);
  },
  off: (pub, hid) => G.callOff(pub, hid),
  again: (pub, hid) => { pub.n++; pub.open = false; hid.rolls = {}; for ( const s of pub.seats ) Object.assign(s, { state: (s.state === "out") ? "out" : "", total: null, net: 0, paid: 0, part: 0, won: false, caught: false }); }
};

/** Whoever has yet to stake or roll. */
const undecided = pub => pub.seats.filter(s => !s.npc && !["out", "rolled", "done"].includes(s.state));
/** A quick game: what each result means now, and the credits that go with it. */
async function reckon(pub, hid) {
  const rolls = hid.rolls ??= {}, sums = [];
  if ( pub.vs === "house" ) for ( const s of pub.seats ) {
    const r = rolls[s.id];
    if ( !r || (s.state === "out") ) continue;
    s.caught = !!r.cheat && (r.total <= pub.security); s.total = r.total; s.state = "done"; sums.push([s, s.caught ? -s.stake : G.payout(pub.game, s.stake, r.total)]);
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
  for ( const [s, now] of sums ) { const by = now - (s.paid ?? 0); s.net = s.paid = now; s.sum = (s.sum ?? 0) + by; await settle(s, by, gameName(pub)); }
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

async function open(set) {
  const seats = [...set.who].map(uuid => { const a = fromUuidSync(uuid); return { id: uuid, uuid, name: a.name, img: a.img, npc: false }; }), npcs = ((set.game === "table") || (set.vs === "each")) ? set.npcs : [];
  const all = [...seats, ...npcs.map(n => copy(n))], id = foundry.utils.randomID(8);
  if ( set.game === "table" ) {
    const pub = G.newTable({ id, buyIn: set.buyIn, cheat: set.cheat, seats: all });
    for ( const s of pub.seats ) if ( s.npc ) DEEDS.sit(pub, null, s);
    return put(pub, G.newHidden(id));
  }
  return put({ id, kind: "quick", game: set.game, vs: set.vs, security: set.security, limit: set.limit, n: 1, open: false, seats: all.map(s => ({ ...s, state: "", stake: 0, total: null, net: 0, paid: 0, part: 0, sum: 0 })) }, { ...G.newHidden(id), rolls: {} });
}
async function close() {
  const pub = playing(), hid = hidden(pub), going = (pub.kind === "table") && ["trade", "bet"].includes(pub.phase);
  if ( going && !(await foundry.applications.api.DialogV2.confirm({ window: { title: gameName(pub) }, content: `<p>${esc(T("closeAsk"))}</p>`, rejectClose: false })) ) return;
  if ( pub.kind === "table" ) { G.closing(pub, hid); for ( const s of pub.seats ) if ( s.sat ) await DEEDS.leave(pub, hid, s); }
  const lines = pub.seats.filter(s => !s.npc).map(s => [s, (pub.kind === "table") ? (s.took ?? 0) - (s.bought ?? 0) : s.sum]).filter(([s, n]) => n || s.bought || s.stake);
  await game.settings.set(ID, "gamble", {}); await game.settings.set(ID, "gambleHidden", {});
  if ( lines.length ) await foundry.documents.ChatMessage.implementation.create({ speaker: { alias: gameName(pub) }, content: `<ul class="saga-winnings">${lines.map(([s, n]) => `<li><b>${esc(s.name)}</b> <span>${net(n)}</span></li>`).join("")}</ul>` });
}

/** Those who play by themselves take their turn, after a moment. */
let clock = null;
function drive() {
  clearTimeout(clock);
  const pub = playing(), s = pub?.seats[pub.turn];
  if ( !game.users.activeGM?.isSelf || (pub?.kind !== "table") || !s?.npc || !s.auto || (hidden(pub).hand !== pub.hand) ) return;
  clock = setTimeout(async () => {
    const at = pub.v, still = p => (p.v === at) && (p.seats[p.turn]?.id === s.id) && p.seats[p.turn].auto;
    // One who peeks does so in some hands, before betting.
    if ( s.sly && (pub.phase === "bet") && (Math.random() < 0.25) && G.mayPeek(pub, hidden(pub), s.id) && s.n.liar ) {
      const marks = pub.seats.filter(o => o.in && (o.id !== s.id));
      return change((p, h) => still(p) ? DEEDS.peek(p, h, p.seats[p.turn], { of: marks[Math.floor(Math.random() * marks.length)].id }) : false);
    }
    return change((p, h) => still(p) ? G.play(p, h, s.id, G.choose(p, h, s.id)) : false);
  }, 1400);
}

/** What some seats may see of what is hidden, as words to send. */
function look(pub, hid, seats, gm = false) {
  const ids = seats.map(s => s.id), out = { v: pub.v, cards: {}, known: {}, peeked: [], notices: [], log: gm ? (hid.log ?? []) : [] };
  if ( pub.kind === "table" ) {
    if ( hid.hand !== pub.hand ) out.gone = true;
    for ( const id of ids ) { out.cards[id] = hid.hands[id] ?? []; out.known[id] = Object.fromEntries(pub.seats.filter(o => o.in).map(o => [o.id, G.known(hid, id, o.id)]).filter(([, l]) => l.length)); if ( hid.peeks.some(p => p.by === id) ) out.peeked.push(id); }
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
function pips(v, suit) {
  const n = Math.abs(v), col = (v > 0) ? "#1f7a63" : "#b23a2a", two = n > 5, rows = Math.ceil(n / (two ? 2 : 1));
  if ( !n ) return '<circle cx="35" cy="52" r="15" fill="none" stroke="#4b5568" stroke-width="3"/><circle cx="35" cy="52" r="6" fill="#4b5568"/>';
  return Array.from({ length: n }, (_, i) => {
    const x = (!two || ((n % 2) && (i === n - 1))) ? 35 : 25 + ((i % 2) * 20), y = 52 + (((two ? Math.floor(i / 2) : i) - ((rows - 1) / 2)) * 11);
    return (suit === 0) ? `<circle cx="${x}" cy="${y}" r="4" fill="${col}"/>` : (suit === 1) ? `<rect x="${x - 4}" y="${y - 4}" width="8" height="8" fill="${col}"/>` : `<path d="M${x} ${y - 5}l5 9h-10z" fill="${col}"/>`;
  }).join("");
}
const said = v => v ? `${(v > 0) ? "+" : "−"}${Math.abs(v)}` : "0";
function cardOf(c, w = 70) {
  const v = G.valueOf(c), col = (v > 0) ? "#1f7a63" : (v < 0) ? "#b23a2a" : "#4b5568", t = said(v);
  return `<svg class="card" width="${w}" height="${Math.round(w * 104 / 70)}" viewBox="0 0 70 104" role="img" aria-label="${esc(v ? t : T("sylop"))}"><path d="${EDGE}" fill="#e9e4d4" stroke="#0b0f16"/><path d="M11 5h48l6 7v80l-6 7H11l-6-7V12z" fill="none" stroke="${col}" opacity=".5"/>${pips(v, G.suitOf(c))}<text x="10" y="21" font-size="14" fill="${col}">${t}</text><text x="60" y="94" text-anchor="end" font-size="14" fill="${col}">${t}</text></svg>`;
}
const cardBack = (w = 38) => `<svg class="card" width="${w}" height="${Math.round(w * 104 / 70)}" viewBox="0 0 70 104" role="img" aria-label="${esc(T("faceDown"))}"><path d="${EDGE}" fill="#222c3b" stroke="#647590"/><path d="M35 22l16 30-16 30-16-30zM35 36l8 16-8 16-8-16z" fill="none" stroke="#9eabbf" stroke-width="1.5"/><path d="M11 5h48l6 7v80l-6 7H11l-6-7V12z" fill="none" stroke="#36435a"/></svg>`;
const DOTS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
const die = n => `<svg width="34" height="34" viewBox="0 0 34 34" role="img" aria-label="${n ?? ""}"><path d="M5 1h24l4 4v24l-4 4H5l-4-4V5z" fill="${n ? "#e9e4d4" : "#222c3b"}" stroke="#647590"/>${(DOTS[n] ?? []).map(i => `<circle cx="${9 + ((i % 3) * 8)}" cy="${9 + (Math.floor(i / 3) * 8)}" r="2.6" fill="#18202c"/>`).join("")}</svg>`;

/** A chance, as well as they can tell: some marks that are lit, and the words. */
function guide(chance, wits) {
  const g = G.vague(chance, G.readOf(wits)), of = g.of ?? 5, lit = g.of ? g.n : ["long", "poor", "even", "good", "strong"].indexOf(g.word) + 1;
  return `<span class="chance ${g.word}"><span class="marks" aria-hidden="true">${Array.from({ length: of }, (_, i) => `<i class="${(i < lit) ? "lit" : ""}"></i>`).join("")}</span><b>${esc(g.of ? oneIn(g) : T(`chance.${g.word}`))}</b></span>`;
}
const oneIn = g => !g.n ? T("chance.none") : (g.n === g.of) ? T("chance.sure") : T("chance.in", { n: g.n, of: g.of });

/* -------------------------------------------- */
/*  The window                                  */
/* -------------------------------------------- */

const everyone = () => game.actors.filter(a => (a.type === "character") && a.hasPlayerOwner);
class GambleWindow extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = { id: "saga-gamble", classes: ["saga", "saga-attack", "saga-gamble"], tag: "div", window: { icon: "fa-solid fa-diamond", resizable: true, title: "SAGA.Gamble.title" }, position: { width: 940, height: "auto" } };
  set = { game: "pazaak", vs: "house", security: G.SECURITY.common, who: null, npcs: [], limit: 500, buyIn: 200, cheat: true };
  /** What this user picked and has not said yet; the seat they look through. */
  say = {}; seat = null; #at = ""; #odds = {}; sees = null;
  get title() { const pub = playing(); return pub ? gameName(pub) : T("title"); }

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
    if ( !pub ) return game.user.isGM ? this.#setup() : `<p class="none">${esc(T("nothing"))}</p>`;
    await this.#look(pub);
    const seated = (pub.kind === "table") ? s => holds(s) && !(s.npc && s.auto) : mine, own = pub.seats.filter(seated), up = pub.seats[pub.turn];
    // Another turn, another choice.
    const at = `${pub.id}|${pub.hand ?? pub.n}|${pub.phase ?? ""}|${pub.turn ?? ""}`;
    if ( at !== this.#at ) { this.#at = at; this.say = { stake: this.say.stake, how: this.say.how }; if ( own.includes(up) ) this.seat = up.id; }
    const me = own.find(s => s.id === this.seat) ?? (game.user.isGM ? (own.includes(up) ? up : null) : own[0]) ?? null;
    if ( pub.kind === "table" ) return this.#table(pub, me);
    // (One who plays two of them goes on with the one who has yet to play.)
    return this.#quick(pub, (me && ["done", "rolled"].includes(me.state) && !game.user.isGM) ? (own.find(s => ["", "in"].includes(s.state)) ?? me) : me?.npc ? null : me);
  }

  /* ---- What the GM sets up ---- */
  #setup() {
    const s = this.set, table = s.game === "table", luck = G.GAMES[s.game]?.luck, npcs = table || (s.vs === "each");
    s.who ??= new Set(everyone().filter(a => game.users.some(u => u.active && !u.isGM && a.testUserPermission(u, "OWNER"))).map(a => a.uuid));
    const seat = (on, attrs, a, sub) => `<button type="button" class="who${on ? " on" : ""}" aria-pressed="${on}" ${attrs}>${face(a, 44)}<b>${esc(a.name)}</b><small>${sub}</small></button>`;
    const amounts = (key, list) => `<div class="chips">${list.map(n => chip(s[key] === n, `data-put="${key}" data-to="${n}"`, cr(n))).join("")}<input type="number" min="1" name="${key}" value="${s[key]}" aria-label="${esc(T("amount"))}"></div>`;
    const enough = s.who.size + (npcs ? s.npcs.length : 0) >= ((table || (s.vs === "each")) ? 2 : 1);
    return `<div class="gamble"><h4>${esc(T("theGame"))}</h4><div class="pair"><div><small>${esc(T("oneRoll"))}</small><div class="chips">${Object.keys(G.GAMES).map(k => chip(s.game === k, `data-put="game" data-to="${k}"`, esc(T(`game.${k}`)))).join("")}</div></div><div><small>${esc(T("byCards"))}</small><div class="chips">${chip(table, 'data-put="game" data-to="table"', esc(T("game.table")))}</div></div></div>
      ${table ? "" : `<h4>${esc(T("against"))}</h4><div class="pair"><div class="chips">${["house", "each"].map(k => chip(s.vs === k, `data-put="vs" data-to="${k}"`, esc(T(`vs.${k}`)))).join("")}</div>${((s.vs === "house") && !luck) ? `<div class="chips"><small>${esc(T("security"))}</small>${Object.entries(G.SECURITY).map(([k, n]) => chip(s.security === n, `data-put="security" data-to="${n}"`, esc(T(`guard.${k}`)), n)).join("")}</div>` : ""}</div>`}
      <h4>${esc(T("atTable"))}</h4><div class="chips seats">${everyone().map(a => seat(s.who.has(a.uuid), `data-who="${a.uuid}"`, a, cr(a.system.credits ?? 0))).join("")}${npcs ? `${s.npcs.map((n, i) => `<div class="who on">${face(n, 44)}<b>${esc(n.name)}</b><span class="chips">${n.n.liar && !luck && (!table || s.cheat) ? chip(n.sly, `data-sly="${i}"`, esc(T("cheats"))) : ""}</span><button type="button" class="fold" data-drop="${i}" aria-label="${esc(T("sendAway", { name: n.name }))}">×</button></div>`).join("")}<button type="button" class="who add" data-npc><b>+</b><small>${esc(T("seatNpc"))}</small></button>` : ""}</div>
      ${table ? `<div class="pair"><div><h4>${esc(T("buyIn"))}</h4>${amounts("buyIn", [50, 200, 500, 1000])}</div><div><h4>${esc(T("cheating"))}</h4><div class="chips">${[true, false].map(k => chip(s.cheat === k, `data-put="cheat" data-to="${k}"`, esc(T(k ? "cheatYes" : "cheatNo")))).join("")}</div></div></div>` : `<h4>${esc(T("limit"))}</h4>${amounts("limit", [100, 500, 1000, 5000])}`}
      <footer>${main(`data-open${enough ? "" : " disabled"}`, esc(T(table ? "openTable" : "openGame")))}</footer></div>`;
  }

  /* ---- One roll each ---- */
  #quick(pub, me) {
    const luck = G.GAMES[pub.game].luck, house = pub.vs === "house", over = pub.seats.filter(s => s.state === "done"), gm = game.user.isGM;
    const state = s => (s.state === "done") ? (s.caught ? T("caught") : net(s.net)) : (s.state === "out") ? T("sitsOut") : (s.state === "rolled") ? T("hasPlayed") : (s.state === "in") ? T("down", { n: cr(s.stake) }) : s.npc ? T("matches") : T("choosing");
    const row = pub.open ? "" : `<div class="chips seats row">${pub.seats.map(s => `<${mine(s) && !s.npc ? `button type="button" data-seat="${s.id}"` : "div"} class="seat${(s === me) ? " me" : ""}${(s.state === "out") ? " out" : ""}">${face(s, 44)}<span><b>${esc(s.name)}</b><small>${esc(state(s))}</small></span></${mine(s) && !s.npc ? "button" : "div"}>`).join("")}</div>`;
    const ladder = (house && !G.GAMES[pub.game].even) ? `<div class="ladder">${G.RUNGS.map((r, i) => { const here = over.filter(s => !s.caught && (G.rungOf(s.total) === i)); return `<div class="rung ${(r.times > 1) ? "good" : (r.times < 1) ? "bad" : ""}"><div class="land">${here.map(s => `<div class="won">${face(s, 44)}<b>${s.total}</b><span>${net(s.net)}</span></div>`).join("")}</div><strong>${esc(T(`rung.${i}`))}</strong><small>${esc(i ? (G.RUNGS[i + 1] ? `${r.from}–${G.RUNGS[i + 1].from - 1}` : `${r.from}+`) : T("under", { n: G.RUNGS[1].from }))}</small></div>`; }).join("")}</div>` : "";
    const cubes = (house && G.GAMES[pub.game].even && over.length) ? `<div class="chips seats row">${over.map(s => `<div class="throw ${(s.net > 0) ? "good" : "bad"}">${face(s, 60)}<b>${esc(T((s.net > 0) ? "cubesWon" : "cubesLost"))}</b><span>${net(s.net)}</span></div>`).join("")}</div>` : "";
    const caught = (house && over.some(s => s.caught)) ? over.filter(s => s.caught).map(s => `<p class="refused">${esc(T("houseCaught", { name: s.name }))}</p>`).join("") : "";
    return `<div class="gamble">${row}${ladder}${cubes}${caught}${pub.open ? this.#duel(over) : ""}${this.#notices(pub)}
      ${(me && ["", "in"].includes(me.state)) ? this.#stake(pub, me, luck, house) : ""}
      <footer>${(me && ["", "out"].includes(me.state) && !pub.open) ? chip(false, `data-do="out" data-for="${me.id}"`, esc((me.state === "out") ? T("joinIn") : gm ? T("sitOutFor", { name: me.name }) : T("sitOut"))) : ""}${gm ? `${chip(false, "data-close", esc(T("closeGame")))}${over.length ? main('data-gm="again"', esc(T("another"))) : ""}` : ""}${(me && ["", "in"].includes(me.state) && (Math.min(pub.limit, purse(me)) >= 1)) ? main(`data-place="${me.id}"`, esc((me.state === "in") ? T("rollNow") : T("place", { n: cr(this.now.stake) }))) : ""}</footer></div>`;
  }
  #duel(over) {
    const won = over.filter(s => s.won), rest = over.filter(s => !s.won).sort((a, b) => b.total - a.total);
    return `<div class="duel">${won.map(s => `<div class="top">${face(s, 76)}<div><small>${esc(T((won.length > 1) ? "sharesTable" : "takesTable"))}</small><b>${esc(s.name)}</b><span>${net(s.net)}</span></div><strong>${s.total}</strong></div>`).join("")}${rest.map(s => `<div class="lost">${face(s, 36)}<b>${esc(s.name)}</b><strong>${s.total}</strong><small>${esc(T(s.caught ? "caught" : (s.part === 1) ? "paysAll" : s.part ? "paysHalf" : "keeps"))}</small><span>${s.net ? net(s.net) : ""}</span></div>`).join("")}</div>`;
  }
  /** What they put down, how they play, and what they may hope for. */
  #stake(pub, me, luck, house) {
    const has = Math.min(pub.limit, purse(me)), actor = actorOf(me), n = numbersOf(actor), say = this.say;
    if ( has < 1 ) return `<p class="refused">${esc(T("broke", { name: me.name }))}</p>`;
    const list = [...new Set([0.1, 0.2, 0.5].map(p => Math.max(1, Math.round(pub.limit * p))))].filter(x => x < has), stake = Math.min(has, Math.max(1, say.stake || list[0] || has)), cheat = !luck && n.liar && (say.how === "cheat"), bonus = luck ? 0 : cheat ? n.lie : n.play;
    say.stake = stake; this.now = { stake, how: cheat ? "cheat" : "fair" };
    const o = house ? G.houseOdds(pub.game, bonus, cheat ? pub.security : 0) : null, p = x => `${Math.round(x * 100)}%`, set = me.state === "in";
    const others = house ? [] : pub.seats.filter(s => (s !== me) && (s.state !== "out")).map(s => luck ? 0 : numbers(s).play);
    const odds = house ? `<div class="odds"><div class="bar" aria-hidden="true">${["ahead", "even", "down", "caught"].map(k => `<i class="${k}" style="flex:${o[k].toFixed(3)}"></i>`).join("")}</div><p>${["ahead", "even", "down"].filter(k => o[k] > 0.001).map(k => `<span class="${k}"><b>${p(o[k])}</b> ${esc(T(`odds.${k}`))}</span>`).join("")}</p>${cheat ? `<small>${esc(T("oddsCheat"))}</small>` : ""}</div>` : `<div class="odds">${guide(G.bestOdds(bonus, others), 9)}<small>${esc(T("toTakeTable"))}</small></div>`;
    return `<div class="mine"><div><h4>${esc(T("yourStake"))}</h4>${set ? `<p class="big">${cr(me.stake)}</p>` : `<div class="chips">${list.map(x => chip(stake === x, `data-stake="${x}"`, cr(x))).join("")}${chip(stake === has, `data-stake="${has}"`, esc(T((has < pub.limit) ? "allYouHave" : "theLimit")), cr(has))}<input type="number" name="stake" min="1" max="${has}" value="${stake}" aria-label="${esc(T("amount"))}"></div>`}</div>
      ${luck ? "" : `<div><h4>${esc(T("yourPlay"))}</h4><div class="chips">${chip(!cheat, 'data-how="fair"', esc(T("fair")), `${esc(game.i18n.localize(SAGA.abilities.wis))} ${signed(n.play)}`)}${n.liar ? chip(cheat, 'data-how="cheat"', esc(T("cheat")), `${esc(game.i18n.localize("SAGA.Skill.deception"))} ${signed(n.lie)}`) : ""}</div></div>`}
      <div><h4>${esc(T("yourChances"))}</h4>${odds}</div></div>`;
  }

  /* ---- The sabacc table ---- */
  #table(pub, me) {
    const gm = game.user.isGM, sees = this.sees, up = pub.seats[pub.turn], show = pub.phase === "show", going = ["trade", "bet"].includes(pub.phase), p = G.prices(pub.buyIn), gone = gm && going && sees?.gone;
    const act = s => !s.sat ? T("empty") : (s === up) ? T(s.npc && s.auto ? "thinks" : "turn") : s.act ? T(`act.${s.act}`, { n: cr(s.by) }) : !going ? T("ready") : !s.in ? T("notIn") : T("waits");
    const hand = (s, w) => { const cards = sees?.cards?.[s.id], own = gm && s.npc && cards?.length, seen = me ? (sees?.known?.[me.id]?.[s.id] ?? []) : []; return own ? cards.map(c => cardOf(c, w + 6)).join("") : `${seen.map(c => cardOf(c, w + 6)).join("")}${Array(Math.max(0, s.cards - seen.length)).fill(cardBack(w)).join("")}`; };
    const others = pub.seats.filter(s => s !== me), felt = `<div class="felt"><div class="pot"><small>${esc(T("pot"))}</small><b>${cr(pub.pot)}</b></div>
      <div class="piles"><div>${cardBack(58)}<small>${esc(T("deck"))}</small></div><div>${(pub.top === null) ? '<span class="gap"></span>' : cardOf(pub.top, 58)}<small>${esc(T("discard"))}</small></div></div>
      <div class="dice"><div>${die(pub.dice?.d[0])}${die(pub.dice?.d[1])}</div><small>${esc(pub.dice ? T(pub.dice.again ? "diceAgain" : "diceStay") : T("dice"))}</small></div><div class="pot"><small>${esc(T("sabaccPot"))}</small><b>${cr(pub.sabacc)}</b></div></div>`;
    const rounds = going ? `<div class="rounds">${Array.from({ length: G.ROUNDS }, (_, i) => `<i class="${(i < pub.round) ? "on" : ""}"></i>`).join("")}<span>${esc(T("roundOf", { n: pub.round, of: G.ROUNDS }))}</span><small>${esc(T(`phase.${pub.phase}`))}</small></div>` : "";
    return `<div class="gamble">${rounds}${show ? this.#showdown(pub) : `<div class="opps">${others.map(s => `<${(holds(s) && !(s.npc && s.auto)) ? `button type="button" data-seat="${s.id}"` : "div"} class="opp${(s === up) ? " now" : ""}${(going && !s.in) ? " out" : ""}"><span class="fan">${hand(s, 38)}</span><span class="nm">${face(s, 42)}<span><b>${esc(s.name)}</b><small>${s.sat ? cr(s.chips) : ""}</small></span></span><em>${esc(act(s))}</em></${(holds(s) && !(s.npc && s.auto)) ? "button" : "div"}>`).join("")}</div>${felt}`}
      ${this.#notices(pub)}${gone ? `<p class="refused">${esc(T("cardsGone"))}</p>` : ""}
      ${me && going ? this.#hand(pub, me, up, p) : ""}
      ${me && !going ? `<div class="chips">${(!me.sat || (me.chips < p.ante + p.sabacc)) ? (((purse(me) >= pub.buyIn) || me.npc) ? main(`data-do="sit" data-for="${me.id}"`, esc(T(me.sat ? "buyAgain" : "sitDown", { n: cr(pub.buyIn) }))) : `<p class="refused">${esc(T("broke", { name: me.name }))}</p>`) : `<p>${esc(T("youHave", { n: cr(me.chips) }))}</p>`}${me.sat ? chip(false, `data-do="leave" data-for="${me.id}"`, esc(T("leave")), cr(me.chips)) : ""}</div>` : ""}
      ${gm ? this.#dealer(pub, me, up, going, p) : (!going && me?.sat) ? `<p class="none">${esc(T("nextSoon"))}</p>` : ""}
      ${(me || gm) ? `<details class="ranks"${this.ranks ? " open" : ""}><summary>${esc(T("whatBeats"))}</summary><ol>${G.HANDS.map(k => `<li><b>${esc(T(`hand.${k}`))}</b><small>${esc(T(`made.${k}`))}</small></li>`).join("")}</ol></details>` : ""}</div>`;
  }
  /** Their own cards, what can be done with them, and how good they look to them. */
  #hand(pub, me, up, p) {
    const cards = this.sees?.cards?.[me.id] ?? [], say = this.say, w = G.worth(cards), n = numbers(me), readAs = G.readOf(n.wits), known = this.sees?.known?.[me.id] ?? {}, seen = Object.values(known).flat();
    if ( !me.in || !cards.length ) return `<p class="none">${esc(T(me.sat ? "outOfHand" : "watching"))}</p>`;
    const others = pub.seats.filter(s => s.in && (s !== me)), key = JSON.stringify([cards, pub.top, pub.round, others.map(o => o.cards), known]);
    if ( this.#odds.key !== key ) this.#odds = { key, chance: G.handOdds(cards, others.map(o => ({ size: o.cards, known: known[o.id] ?? [] })), { seen: (pub.top === null) ? [] : [pub.top], tries: pub.round }) };
    const turn = up === me, trade = pub.phase === "trade", c = Number.isInteger(say.card) ? say.card : null, val = i => said(G.valueOf(cards[i])), topVal = (pub.top === null) ? "" : said(G.valueOf(pub.top));
    // Only a good player sees what a card would likely do for them.
    const does = act => { if ( readAs < 2 ) return ""; const g = G.vague(G.betterOdds(cards, pub.top, act, seen), 2); return !g.n ? T("helpsNot") : (g.n === g.of) ? T("helpsSure") : T("helps", { n: g.n, of: g.of }); };
    const opt = (o, label, cost, why = "") => chip(foundry.utils.objectsEqual(say.act ?? {}, o), `data-act='${JSON.stringify(o)}'${(cost > me.chips) ? " disabled" : ""}`, label, [cost ? cr(cost) : "", why ? esc(why) : ""].filter(Boolean).join(" · "));
    let acts = "", go = "", b = null;
    if ( turn && trade ) {
      const list = [[{ do: "draw" }, T("do.draw"), p.draw], ...((pub.top === null) ? [] : [[{ do: "take" }, T("do.take", { card: topVal }), p.take]]), ...((c === null) ? [] : [[{ do: "swap", card: c }, T("do.swap", { card: val(c) }), 0], ...((pub.top === null) ? [] : [[{ do: "swapTop", card: c }, T("do.swapTop", { card: val(c), top: topVal }), 0]])])];
      acts = `${list.map(([o, l, cost]) => opt(o, esc(l), cost, does(o))).join("")}${opt({ do: "stand" }, esc(T("do.stand")), 0)}${opt({ do: "fold" }, esc(T("do.fold")), Math.min(p.fold, me.chips))}`;
      go = say.act ? T(`go.${say.act.do}`, { card: (say.act.card === undefined) ? topVal : val(say.act.card), top: topVal }) : "";
    } else if ( turn ) {
      b = G.bets(pub, me);
      acts = `${opt({ do: "call" }, esc(T(b.owed ? (b.short ? "do.callShort" : "do.call") : "do.check")), b.owed)}${b.raises.map(to => opt({ do: "raise", to }, esc(T(pub.call ? "do.raise" : "do.bet", { n: cr(to) })), 0)).join("")}${b.all ? opt({ do: "raise", to: b.all }, esc(T((b.all === me.bet + me.chips) ? "do.all" : "do.most")), b.all) : ""}${opt({ do: "fold" }, esc(T("do.fold")), Math.min(p.fold, me.chips))}`;
      go = say.act ? ((say.act.do === "raise") ? T(pub.call ? "go.raise" : "go.bet", { n: cr(say.act.to) }) : (say.act.do === "call") ? T(b.owed ? "go.call" : "go.check", { n: cr(b.owed) }) : T("go.fold")) : "";
    }
    const marks = (pub.cheat && n.liar && !this.sees.peeked.includes(me.id)) ? others.filter(o => o.cards) : [];
    return `<div class="hand"><div class="cards">${cards.map((x, i) => (turn && trade) ? `<button type="button" class="pick${(c === i) ? " up" : ""}" aria-pressed="${c === i}" data-card="${i}">${cardOf(x, 88)}</button>` : `<span class="pick">${cardOf(x, 88)}</span>`).join("")}</div>
      <div class="sum"><small>${esc(me.npc || game.user.isGM ? T("handOf", { name: me.name }) : T("yourHand"))}</small><b class="${w.sum ? "" : "zero"}">${said(w.sum)}</b><span>${esc(T(`hand.${w.name}`))}</span><small>${esc(T("left", { n: cr(me.chips) }))}</small></div>
      <div class="acts"><h4>${esc(T("ifNow"))}</h4>${guide(this.#odds.chance, n.wits)}
        ${turn ? `<h4>${esc(T(trade ? "yourTurn" : "yourBet"))}</h4><div class="chips">${acts}</div>${(trade && (c === null)) ? `<p class="none">${esc(T("pickCard"))}</p>` : ""}${main(`data-go="${me.id}"${say.act ? "" : " disabled"}`, esc(go || T("choose")))}` : ""}
        ${marks.length ? `<h4>${esc(T("peek"))}</h4><div class="chips">${marks.map(o => chip(false, `data-peek="${o.id}" data-for="${me.id}"`, esc(T("peekAt", { name: o.name })))).join("")}<small>${esc(game.i18n.localize("SAGA.Skill.deception"))} ${signed(n.lie)}</small></div>` : ""}</div></div>`;
  }
  #showdown(pub) {
    const r = pub.result, by = id => pub.seats.find(s => s.id === id), best = by(r.best[0]), side = Object.entries(r.won).filter(([id, n]) => (id !== best.id) && n);
    return `${r.shown.length ? `<div class="shows">${r.shown.map((x, i) => { const s = by(x.id); return `<div class="show${i ? "" : " best"}"><div class="cards">${x.cards.map(c => cardOf(c, i ? 56 : 76)).join("")}</div>${face(s, i ? 42 : 54)}<b>${esc(s.name)}</b><strong>${said(x.sum)}</strong><small>${esc(T(`hand.${x.name}`))}</small></div>`; }).join("")}</div>` : ""}
      <div class="take">${r.shown.length ? "" : face(best, 76)}<small>${esc(T(r.shown.length ? (r.sabacc ? "takesBoth" : "takesPot") : "lastOne", { name: best.name }))}${r.blind ? ` ${esc(T("blind"))}` : ""}</small><b>+${cr(r.won[best.id])}</b>${side.map(([id, n]) => `<p>${esc(T("getsSide", { name: by(id).name, n: cr(n) }))}</p>`).join("")}${(!r.sabacc && pub.sabacc) ? `<p class="none">${esc(T("sabaccStays", { n: cr(pub.sabacc) }))}</p>` : ""}</div>`;
  }
  /** What the GM has besides: those who play by themselves, those who are away, the next hand. */
  #dealer(pub, me, up, going, p) {
    const npcs = pub.seats.filter(s => s.npc), away = (going && up && !up.npc) ? up : null, unsat = going ? [] : pub.seats.filter(s => !s.npc && (s !== me) && !s.sat && (purse(s) >= pub.buyIn)), can = pub.seats.filter(s => s.sat && (s.chips >= p.ante + p.sabacc)).length;
    const box = (title, inner) => `<div><h4>${esc(title)}</h4><div class="chips">${inner}</div></div>`;
    return `<div class="gmrow">${npcs.map(s => box(s.name, `${chip(s.auto, `data-gm="auto" data-for="${s.id}"`, esc(T("byItself")))}${chip(!s.auto, `data-gm="auto" data-for="${s.id}"`, esc(T("iPlay")))}${(pub.cheat && s.n.liar) ? chip(s.sly, `data-gm="sly" data-for="${s.id}"`, esc(T("cheats"))) : ""}`)).join("")}
      ${away ? box(T("turnOf", { name: away.name }), `${chip(false, `data-for="${away.id}" data-foract='{"do":"${(pub.phase === "trade") ? "stand" : "call"}"}'`, esc(T((pub.phase === "trade") ? "standFor" : G.bets(pub, away).owed ? "callFor" : "checkFor", { name: away.name })))}${chip(false, `data-for="${away.id}" data-foract='{"do":"fold"}'`, esc(T("foldFor", { name: away.name })))}`) : ""}
      ${unsat.length ? box(T("notSat"), unsat.map(s => chip(false, `data-do="sit" data-for="${s.id}"`, esc(T("sitFor", { name: s.name })))).join("")) : ""}</div>
      <footer>${chip(false, "data-close", esc(T("closeTable")))}${going ? chip(false, 'data-gm="off"', esc(T("callOff"))) : main(`data-gm="deal"${(can < 2) ? " disabled" : ""}`, esc(T(pub.hand ? "nextHand" : "deal")))}</footer>`;
  }
  /** Who saw whom: for those who saw it, and for the GM. */
  #notices(pub) {
    const by = id => pub.seats.find(s => s.id === id), table = pub.kind === "table", live = s => table ? (s?.in && ["trade", "bet"].includes(pub.phase)) : (s && !s.caught);
    if ( !this.sees ) return "";
    if ( game.user.isGM ) return this.sees.log.filter(l => by(l.by)).map(l => `<div class="ask"><p><b>${esc(T(table ? "gmPeek" : "gmCheat", { name: by(l.by).name, of: by(l.of)?.name ?? "" }))}</b> ${esc(game.i18n.localize("SAGA.Skill.deception"))} ${minus(l.lie)}. ${esc(l.seen.length ? T("seenBy", { names: l.seen.map(x => `${by(x.id)?.name} (${x.total})`).join(", ") }) : T("seenByNone"))}</p>${live(by(l.by)) ? `<div class="chips">${chip(false, `data-gm="thrown" data-for="${l.by}"`, esc(T(table ? "throwOut" : "loseStake", { name: by(l.by).name })))}</div>` : ""}</div>`).join("");
    return this.sees.notices.filter(n => by(n.by)).map(n => `<div class="ask"><p><b>${esc(T(table ? "youSawPeek" : "youSawCheat", { name: by(n.by).name, of: (this.sees.cards?.[n.of] ? T("yourCards") : by(n.of) ? T("cardsOf", { name: by(n.of).name }) : "") }))}</b> ${esc(T("onlyYou"))}</p></div>`).join("");
  }

  /** @override */
  _replaceHTML(result, content) {
    const top = content.scrollTop, was = content.contains(document.activeElement) ? document.activeElement : null, at = was && Object.entries(was.dataset ?? {}).map(([k, v]) => `[data-${k.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`)}="${CSS.escape(v)}"]`).join("");
    content.innerHTML = result; content.scrollTop = top;
    if ( at ) content.querySelector(at)?.focus({ preventScroll: true });
    if ( this.window.title ) this.window.title.textContent = this.title;
    const on = (sel, fn, type = "click") => content.querySelectorAll(sel).forEach(el => el.addEventListener(type, () => fn(el))), s = this.set, say = this.say, again = () => this.render();
    const ask = async (el, what) => { el.disabled = true; const got = await relay("gamble", what); if ( got === "poor" ) ui.notifications.warn(T("tooPoor")); if ( [false, "poor"].includes(got) ) el.disabled = false; return got; };
    // Setting up
    on("[data-put]", el => { const v = el.dataset.to; s[el.dataset.put] = /^\d+$/.test(v) ? Number(v) : (v === "true") ? true : (v === "false") ? false : v; again(); });
    for ( const k of ["limit", "buyIn"] ) on(`[name=${k}]`, el => { s[k] = Math.max(1, Math.floor(Number(el.value) || 1)); again(); }, "change");
    on("[data-who]", el => { const u = el.dataset.who; if ( !s.who.delete(u) ) s.who.add(u); again(); });
    on("[data-sly]", el => { const n = s.npcs[Number(el.dataset.sly)]; n.sly = !n.sly; again(); });
    on("[data-drop]", el => { s.npcs.splice(Number(el.dataset.drop), 1); again(); });
    on("[data-npc]", async () => { const n = await pickNpc(); if ( n ) { s.npcs.push(n); again(); } });
    on("[data-open]", el => { el.disabled = true; open(s); });
    // Playing
    on("[data-seat]", el => { this.seat = (this.seat === el.dataset.seat) ? null : el.dataset.seat; delete say.act; delete say.card; again(); });
    on("[data-stake]", el => { say.stake = Number(el.dataset.stake); again(); });
    on("[name=stake]", el => { say.stake = Math.max(1, Math.floor(Number(el.value) || 1)); again(); }, "change");
    on("[data-how]", el => { say.how = el.dataset.how; again(); });
    on("[data-place]", async el => { el.disabled = true; await place(el.dataset.place, this.now); again(); });
    on("[data-card]", el => { const c = Number(el.dataset.card); say.card = (say.card === c) ? null : c; if ( say.card === null ) { if ( say.act?.card !== undefined ) delete say.act; } else say.act = { do: "swap", card: c }; again(); });
    on("[data-act]", el => { say.act = JSON.parse(el.dataset.act); again(); });
    on("[data-go]", el => ask(el, { do: "play", seat: el.dataset.go, act: say.act }));
    on("[data-foract]", el => ask(el, { do: "play", seat: el.dataset.for, act: JSON.parse(el.dataset.foract) }));
    on("[data-peek]", el => ask(el, { do: "peek", seat: el.dataset.for, of: el.dataset.peek }));
    on("[data-do]", el => ask(el, { do: el.dataset.do, seat: el.dataset.for }));
    on("details.ranks", el => { this.ranks = el.open; }, "toggle");
    on("[data-gm]", async el => { el.disabled = true; await change((pub, hid) => GM[el.dataset.gm](pub, hid, pub.seats.find(x => x.id === el.dataset.for))); again(); });
    on("[data-close]", () => close());
  }
  /** @override */
  _onClose(options) { super._onClose?.(options); app = null; }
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
  const made = luck ? await promptCheck(actor, { mod: 0, flavor, targets: [], fast: true, use })
    : cheat ? await promptCheck(actor, { mod: s.skills.deception.total, flavor, targets: ["skill.deception", "skill.all"], use })
    : await promptCheck(actor, { mod: s.halfLevel + s.abilities.wis.mod + s.conditionPenalty + (s.modifiers.totals["ability.wis"] ?? 0), flavor, targets: ["ability.wis"], use });
  if ( !made ) await relay("gamble", { do: "back", seat: id });
}

/** An NPC for the table: one of the world's, one on the map, or one from a compendium. */
async function pickNpc() {
  const list = [], add = (a, words) => list.push({ id: a.uuid, name: a.name, img: a.img, words });
  for ( const t of canvas.scene?.tokens ?? [] ) if ( t.actor?.system?.skills && !t.actor.hasPlayerOwner && !t.actorLink ) add({ uuid: t.actor.uuid, name: t.name, img: t.texture?.src || t.actor.img }, T("onMap"));
  for ( const a of game.actors ) if ( a.system?.skills && !a.hasPlayerOwner ) add(a, T("inWorld"));
  for ( const pack of game.packs ) if ( (pack.documentName === "Actor") && pack.visible ) for ( const e of await pack.getIndex() ) if ( ["npc", "character"].includes(e.type) ) add(e, pack.metadata.label);
  const got = await (await import("./picker.mjs")).pickFrom(list, { title: T("seatNpc") }), a = got ? await fromUuid(got.id) : null;
  return a ? { id: `npc-${foundry.utils.randomID(8)}`, uuid: a.uuid, name: got.name, img: got.img, npc: true, auto: true, sly: false, n: numbersOf(a) } : null;
}

let app = null;
export function openGamble() { if ( !game.user.isGM && !playing() ) return null; app ??= new GambleWindow(); app.render({ force: true }); return app; }

/** The game has changed: everybody's window follows, and opens for whoever's turn it is. */
let shown = "";
function follow() {
  const pub = playing(), now = pub?.id ?? "", up = pub?.seats[pub.turn];
  if ( !now ) { if ( shown ) app?.close(); }
  else if ( (now !== shown) || (up && !app && !up.npc && mine(up) && !game.user.isGM) ) openGamble();
  else app?.render();
  if ( now !== shown ) ui.controls?.render({ reset: true });
  shown = now;
  drive();
}

export function registerGamble() {
  game.settings.register(ID, "gamble", { scope: "world", config: false, type: Object, default: {}, onChange: follow });
  game.settings.register(ID, "gambleHidden", { scope: "client", config: false, type: Object, default: {} });
  onRelay("gamble", async (data, user) => {
    if ( data.do === "look" ) { const pub = playing(); return pub ? look(pub, hidden(pub), pub.seats.filter(s => !s.npc && actorOf(s)?.testUserPermission(user, "OWNER"))) : false; }
    if ( !Object.hasOwn(DEEDS, data.do) ) return false;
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
  addTool("sagaGamble", { title: "SAGA.Gamble.title", icon: "fa-solid fa-diamond", when: () => game.user.isGM || !!playing(), open: () => openGamble() });
}
/** Nothing is changed, and whoever asked hears why. */
const stay = why => { throw Object.assign(new Error(why), { stay: why }); };
