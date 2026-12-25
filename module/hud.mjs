/**
 * The fight on the screen: whose turn it is, what is left of it, and what may be answered.
 *
 *   The order   One of three shapes, the GM's choice: cards along the top, a list down the left, a timeline.
 *               Everyone sees whose turn it is and which of its actions are used. Whoever delays is held aside;
 *               whoever was given something to do in another's turn is shown beside them for as long as it lasts.
 *   The bar     On your turn: your actions, Undo, Delay, Ready, End turn. Otherwise: who is acting, and whether
 *               your attack of opportunity is left. It tells, and never stops anybody: every cell can be turned
 *               on or off by hand.
 *   The slip    Something was done to you, or near you, that something of yours answers (see reactions.mjs).
 *
 * It is drawn from the combat's own data each time that changes; nothing is stored for it but where each player
 * has put its pieces. How it looks is in styles/hud.css.
 */
import { SAGA } from "./config.mjs";
import { turnOf, cellsFor, toggleCell, undoLast, tracking, giveExtra } from "./turn.mjs";
import { delay, ready, actNow, takeReadied, passTurn } from "./waiting.mjs";
import { opportunitiesOf } from "./threat.mjs";
import { followersOf, commandedBy, crewOf } from "./leading.mjs";
import { runs, waiting, turnAside, takeAnswer, favourites, toggleFavourite, GROUPS, anyTime } from "./reactions.mjs";
import { onRelay, relay } from "./relay.mjs";

const ID = "saga-edition";
const H = (key, data) => data ? game.i18n.format(`SAGA.Hud.${key}`, data) : game.i18n.localize(`SAGA.Hud.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const SHAPES = { cards: "A", list: "B", timeline: "C" };
const option = key => game.settings.get(ID, key);

let root = null, queued = 0, panel = "", menu = null, banner = "", lastTurn = "", focusOn = "";
const drawn = {};

/* -------------------------------------------- */
/*  What there is to show                       */
/* -------------------------------------------- */

/** The fight being shown: the one in view, or (if that has not begun) one under way on this scene. */
const fight = () => [game.combat, ...game.combats.filter(c => c.active && (!c.scene || (c.scene === canvas?.scene)))].find(c => c?.started) ?? null;

/** Whether this user may see an actor's hit points here. */
function showsHp(entry) {
  const hp = entry.actor?.system?.hp;
  if ( !(hp?.max > 0) ) return false;
  if ( game.user.isGM || entry.isOwner ) return true;
  const who = option("trackerHp");
  return (who === "all") || ((who === "own") && (entry.hasPlayerOwner || ((entry.token?.disposition ?? 0) > 0)));
}

const sideOf = entry => entry.flags?.[ID]?.missile ? (entry.flags[ID].missile.friend ? "pc" : "foe") : entry.hasPlayerOwner || ((entry.token?.disposition ?? 0) > 0) ? "pc" : ((entry.token?.disposition ?? -1) === 0) ? "neu" : "foe";

/** What somebody was given to do in this very turn, which is another's: squares to move, or an action. */
function lentTo(entry, combat) {
  const now = f => f && (f.round === combat.round) && (f.turn === combat.turn);
  const move = entry.getFlag(ID, "freeMove"), lent = entry.getFlag(ID, "lent");
  const out = [];
  if ( now(move) && (move.left > 0) ) out.push({ slot: "move", state: "on", label: H("squares", { n: move.left }) });
  if ( now(lent) ) for ( const slot of ["standard", "move", "swift"] ) for ( let i = 0; i < (lent[slot] ?? 0); i++ ) out.push({ slot, state: "on", label: game.i18n.localize(`SAGA.Turn.cell.${slot}`) });
  return out;
}

/** The order from whoever is acting now: entries, with "round" where the next round begins, alike ones together. */
function order(combat) {
  const turns = combat.turns.filter(c => c.visible && (!c.getFlag(ID, "delaying") || (c === combat.combatant)));
  const at = Math.max(0, turns.indexOf(combat.combatant)), out = [];
  for ( let k = 0; k < turns.length; k++ ) {
    const c = turns[(at + k) % turns.length];
    if ( k && ((at + k) === turns.length) ) out.push("round");
    const last = out.at(-1);
    if ( (k > 1) && last?.entry && !c.hasPlayerOwner && (last.entry.actorId === c.actorId) && (last.entry.initiative === c.initiative) && (last.entry.name === c.name) && (last.entry.isDefeated === c.isDefeated) ) { last.n++; continue; }
    out.push({ entry: c, n: 1, now: !k });
  }
  if ( !out.includes("round") ) out.push("round");
  return out;
}

/** Whose actions the bar shows on this turn: the actor's own, or those of one of a vehicle's crew. */
function focus(entry) {
  const crew = crewOf(entry?.actor).filter(a => a.isOwner);
  if ( !crew.length ) return { actor: entry?.isOwner ? entry.actor : null, crew: [] };
  const held = canvas?.tokens?.controlled?.map(t => t.actor) ?? [];
  const actor = crew.find(a => a.uuid === focusOn) ?? crew.find(a => a === game.user.character) ?? crew.find(a => held.includes(a)) ?? crew[0];
  return { actor, crew };
}

/** The combatant of this user's own, when it is not their turn. */
function ownEntry(combat) {
  const mine = combat.combatants.filter(c => runs(c.actor));
  return mine.find(c => c.actor === game.user.character) ?? mine.find(c => canvas?.tokens?.controlled?.some(t => t.actor === c.actor)) ?? mine[0] ?? null;
}

/* -------------------------------------------- */
/*  Drawing                                     */
/* -------------------------------------------- */

const key = (name, action, { kind = "", tip = "", data = "" } = {}) => `<button type="button" class="key ${kind}" data-do="${action}" ${data} ${tip ? `data-tooltip="${esc(tip)}"` : ""}>${esc(name)}</button>`;
const mini = cells => `<span class="mini" role="img" aria-label="${esc(cells.map(c => `${c.label}${c.state === "on" ? "" : ` (${H(c.state)})`}`).join(", "))}">${cells.map(c => `<i class="cell ${c.slot} ${c.extra ? "bonus" : ""} ${c.state}"><u></u></i>`).join("")}</span>`;
const BRACKETS = `<svg class="ret" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path vector-effect="non-scaling-stroke" d="M0 16V0H16M84 0H100V16M100 84V100H84M16 100H0V84"/></svg>`;
const grip = (what, label) => `<button type="button" class="grip" data-grip="${what}" aria-label="${esc(label)}" data-tooltip="${esc(H("gripTip"))}"></button>`;

/** The picture of a combatant. One that moves is not shown moving. */
/** A combatant's picture. Foundry's own stand-in icons are shown whole and quiet, not cropped to fill the frame. */
const face = entry => { const src = /\.(webm|mp4|m4v|ogv)$/i.test(entry.img ?? "") ? (entry.actor?.img ?? "icons/svg/mystery-man.svg") : (entry.img || "icons/svg/mystery-man.svg");
  return `<img class="face${src.startsWith("icons/svg/") ? " stock" : ""}" src="${esc(src)}" alt="" draggable="false">`; };

function card({ entry, n = 1, now = false }, combat, { lent = null, held = false, quiet = false } = {}) {
  const timeline = option("tracker") === "timeline", list = option("tracker") === "list", side = sideOf(entry);
  const hp = (showsHp(entry) && !lent && (n === 1)) ? entry.actor.system.hp : null, share = hp ? Math.clamp(hp.value / hp.max, 0, 1) : 1;
  const unaware = combat.surprise && (entry.getFlag(ID, "aware") === false), readied = !!entry.getFlag(ID, "readied");
  const word = entry.isDefeated ? H("out") : unaware ? H("unaware") : readied ? game.i18n.localize("SAGA.Waiting.readied") : "";
  const doer = (now && (entry.actor?.type === "vehicle")) ? (focus(entry).actor ?? crewOf(entry.actor)[0] ?? entry.actor) : entry.actor;
  const cells = lent ?? ((now && tracking() && entry.actor) ? cellsFor(doer) : null);
  const led = now ? [...[...followersOf(entry.actor), ...commandedBy(entry.actor, { own: true })].filter(a => !a.statuses.has("dead")), ...crewOf(entry.actor)].slice(0, 6) : [];
  const figure = hp ? `<span class="hpn">${(now || list) ? `${hp.value}/${hp.max}` : hp.value}</span>` : "";
  const bar = hp ? `<span class="hp">${Array.fromRange(10).map(i => `<i class="${(i < Math.ceil(share * 10)) ? ((share <= 0.3) ? "l" : "f") : ""}"></i>`).join("")}</span>` : "";
  const name = `<span class="nm">${esc(lent ? `${entry.name}: ${lent.map(c => c.label).join(", ")}` : entry.name)}</span>`;
  const tip = [entry.name, hp ? H("hp", { now: hp.value, of: hp.max }) : "", word, entry.initiative === null ? "" : H("count", { n: entry.initiative })].filter(Boolean).join(" · ");
  return `<button type="button" class="card cut ${side} ${now ? "now" : ""} ${lent ? "ph" : ""} ${quiet ? "lent" : ""} ${unaware ? "unaware" : ""} ${entry.isDefeated ? "out" : ""}" data-entry="${entry.id}" data-key="${lent ? "ph-" : held ? "held-" : ""}${entry.id}" style="--hd:${Math.round(share * 100)}%" data-tooltip="${esc(tip)}" aria-label="${esc(tip)}">
    <span class="fr"></span><span class="in"><span class="side"></span><span class="ini">${(lent || (entry.initiative === null)) ? "" : Math.floor(entry.initiative)}</span>
    <span class="pic">${face(entry)}${word ? `<span class="tag ${readied && !unaware ? "" : "dim"}">${esc(word)}</span>` : ""}${led.length ? `<span class="led">${led.map(a => `<img src="${esc(a.img)}" alt="${esc(a.name)}" draggable="false">`).join("")}</span>` : ""}</span>
    ${n > 1 ? `<span class="stack">x${n}</span>` : ""}${cells?.length ? mini(cells) : ""}${figure}${bar}${timeline ? "" : name}</span>${timeline ? name : ""}${(now || lent) ? BRACKETS : ""}</button>`;
}

function roundMark(combat, left = null) {
  const done = combat.turns.length ? (combat.turn ?? 0) / combat.turns.length : 0;
  return `<div class="round" data-key="round" ${left === null ? "" : `style="left:${left}px"`} data-tooltip="${esc(combat.surprise ? game.i18n.localize("SAGA.Combat.surpriseRound") : H("round", { n: combat.round, next: combat.round + 1 }))}"><svg viewBox="0 0 46 46" aria-hidden="true"><circle class="a" cx="23" cy="23" r="20"/><circle class="b" cx="23" cy="23" r="20" pathLength="100" stroke-dasharray="${done * 100} 100" transform="rotate(-90 23 23)"/></svg>${combat.round + 1}</div>`;
}

/** The order, in the shape the GM chose. */
function drawOrder(combat, room) {
  const list = order(combat), shape = SHAPES[option("tracker")];
  const held = combat.combatants.filter(c => c.visible && c.getFlag(ID, "delaying") && (c !== combat.combatant));
  const lent = combat.combatants.filter(c => c.visible && (c !== combat.combatant)).map(c => ({ entry: c, cells: lentTo(c, combat) })).filter(x => x.cells.length);
  const dock = held.map(c => `<div class="dock" data-key="dock-${c.id}">${card({ entry: c }, combat, { held: true })}${c.isOwner ? key(game.i18n.localize("SAGA.Waiting.actNow"), "actNow", { kind: "go", data: `data-entry="${c.id}"`, tip: game.i18n.localize("SAGA.Waiting.actNowTip") }) : ""}<span class="word">${esc(H("holding"))}</span></div>`).join("");
  const ghosts = lent.map(x => card({ entry: x.entry }, combat, { lent: x.cells })).join("");
  const handle = grip(`row${shape}`, H("gripOrder"));
  const place = (html, left) => html.replace('style="', `style="left:${left}px;`);
  if ( shape === "C" ) {
    const aside = held.reduce((n, c) => n + (c.isOwner ? 150 : 72), 0), width = room.row - 24 - aside, step = Math.clamp((width - 110 - (lent.length * 80)) / Math.max(4, list.length), 64, 84);
    let x = 34, out = `<div class="track" style="right:${aside}px"></div><svg class="gate" viewBox="0 0 96 80" aria-hidden="true"><path d="M20 2H8L2 12V68L8 78H20M76 2H88L94 12V68L88 78H76"/></svg>`, left = 0;
    for ( const [k, item] of list.entries() ) {
      if ( k ) x += (k === 1) ? step + 18 + (lent.length * 80) : step;
      if ( x > (width - 24) ) { left += item.n ?? 0; continue; }
      out += (item === "round") ? roundMark(combat, x) : place(card(item, combat, { quiet: item.now && lent.length }), x);
      if ( !k ) out += lent.map((g, i) => place(card({ entry: g.entry }, combat, { lent: g.cells }), 118 + (i * 80))).join("");
    }
    return `${handle}${out}${left ? `<span class="more" style="right:${aside - 4}px">+${left}</span>` : ""}${dock ? `<div class="docks">${dock}</div>` : ""}`;
  }
  // As many as there is room for; the rest are counted.
  const most = (shape === "A") ? Math.max(3, Math.floor((room.row - 136 - 60 - (held.length * 150) - (lent.length * 80)) / 71)) : Math.max(4, Math.floor((room.height - 130 - (held.length * 74) - (lent.length * 74)) / 41));
  let out = "", count = 0, hidden = 0;
  for ( const item of list ) {
    if ( item === "round" ) { if ( count < most ) out += roundMark(combat); continue; }
    if ( count++ >= most ) { hidden += item.n; continue; }
    out += card(item, combat, { quiet: item.now && lent.length });
    if ( count === 1 ) out += ghosts;
  }
  return `${handle}<div class="rail"></div>${dock}${out}${hidden ? `<span class="more">+${hidden}</span>` : ""}`;
}

/** The thin bar: your actions on your turn, and who is acting on another's. */
function drawBar(combat, split = false) {
  const entry = combat.combatant, { actor, crew } = focus(entry), handle = grip("bar", H("gripBar"));
  if ( actor ) {
    const turn = turnOf(actor), cells = tracking() ? cellsFor(actor) : [];
    const crews = crew.length > 1 ? `<span class="crew">${crew.map(a => `<button type="button" class="${a === actor ? "on" : ""}" data-do="crew" data-actor="${a.uuid}" data-tooltip="${esc(a.name)}" aria-label="${esc(a.name)}"><img src="${esc(a.img)}" alt="" draggable="false"></button>`).join("")}</span>` : "";
    const names = { on: H("cellOn"), off: H("cellOff"), bad: H("cellBad") };
    const row = cells.map((c, i) => `<button type="button" class="c ${c.slot} ${c.extra ? "bonus" : ""} ${c.state}" data-cell="${c.slot}" data-state="${c.state}" data-n="${i}" data-tooltip="${esc(`${c.why ? `${c.why}. ` : ""}${names[c.state]}`)}"><i class="bk"></i><i class="fl"></i><i class="ov"></i><span>${esc(c.label)}</span></button>`).join("");
    const undo = turn?.getFlag(ID, "actions")?.log?.length ? key(H("undo"), "undo", { tip: H("undoTip") }) : "";
    const own = entry.actor === actor;
    const wait = own ? key(game.i18n.localize("SAGA.Follower.defendKey"), "defend", { tip: game.i18n.localize("SAGA.Follower.defendTip") }) + key(game.i18n.localize("SAGA.Waiting.delay"), "delay", { tip: game.i18n.localize("SAGA.Waiting.delayTip") }) + (entry.getFlag(ID, "readied") ? "" : key(game.i18n.localize("SAGA.Waiting.ready"), "ready", { tip: game.i18n.localize("SAGA.Waiting.readyTip") })) : "";
    // Too many for the room there is: the keys that are no action of the turn go on a smaller bar of their own, below.
    const side = `${undo}${wait}${anyKey(actor)}`, two = split && !!cells.length && !!side;
    return `<div class="you bar-${option("actionBar")} ${cells.length ? "" : "bare"}">${handle}${crews}${cells.length ? `<div class="cells">${row}</div>` : ""}${two ? "" : side}${key(H("endTurn"), "endTurn", { kind: "go" })}</div>${two ? `<div class="you second">${side}</div>` : ""}`;
  }
  const mine = ownEntry(combat);
  if ( !mine ) return "";
  const coming = order(combat).filter(x => x.entry), next = coming[1]?.entry === mine, given = lentTo(mine, combat);
  const left = opportunitiesOf(mine), readied = mine.getFlag(ID, "readied"), holding = mine.getFlag(ID, "delaying");
  const who = entry?.visible ? entry.name : H("somebody");
  return `<div class="you wait">${handle}<span class="who">${esc(given.length ? `${mine.name}: ${given.map(c => c.label).join(", ")}` : next ? H("next") : H("acting", { name: who }))}</span>
    ${given.length ? key(H("done"), "doneLent", { kind: "re", data: `data-entry="${mine.id}"` }) : ""}
    ${readied ? key(game.i18n.localize("SAGA.Waiting.take"), "takeReadied", { kind: "re", data: `data-entry="${mine.id}"`, tip: game.i18n.localize("SAGA.Waiting.takeTip") }) : ""}
    ${holding ? key(game.i18n.localize("SAGA.Waiting.actNow"), "actNow", { kind: "go", data: `data-entry="${mine.id}"`, tip: game.i18n.localize("SAGA.Waiting.actNowTip") }) : ""}
    ${mine.actor ? anyKey(mine.actor) : ""}
    <span class="lamp ${left.left > 0 ? "" : "off"}">${esc(H(left.left > 0 ? "opportunity" : "opportunityUsed"))}${left.max > 1 ? ` ${left.left}/${left.max}` : ""}</span></div>`;
}

/** Whether the bar holds more than there is room for: an action's word cut short, or keys past its end. */
const barRoom = { key: "", split: false };
export const overfull = (words, bar) => words.some(w => w.need > w.has + 1) || (bar.need > bar.has + 1);
const crowded = you => !!you && !you.classList.contains("wait") && overfull([...you.querySelectorAll("button.c > span")].map(s => ({ need: s.scrollWidth, has: s.clientWidth })), { need: you.scrollWidth, has: you.clientWidth });

/** The key for what can be used at any time, when there is any. */
const anyKey = actor => anyTime(actor).length ? key(H("anyTime"), "panel", { kind: "more", data: `data-event="any:${actor.uuid}"`, tip: H("anyTimeTip") }) : "";

/** How many answers a line shows by name before the rest go behind its "more" key (the box below it holds them all). */
export const shownIn = width => (width < 560) ? 1 : (width < 820) ? 2 : 3;

/** What may be answered: done to one of yours (red), or near them (blue). */
function drawAnswers(events, room) {
  const starred = favourites(), first = list => [...list].filter(o => !o.gone).sort((a, b) => (starred.has(b.star) - starred.has(a.star)) || (GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group)));
  const line = (e, kind) => {
    const all = first(e.offers), shown = all.slice(0, shownIn(room.width)), more = e.offers.length - shown.length;
    return `<div class="${kind}" data-event="${e.id}">${kind === "slip" ? `<span class="haz"></span>` : ""}<b>${esc(e.title)}</b>${e.sub ? `<em>${esc(e.sub)}</em>` : ""}
      ${shown.map(o => key(o.short, "answer", { kind: "re", data: `data-offer="${o.id}"`, tip: [o.label === o.short ? "" : o.label, o.tip].filter(Boolean).join(". ") })).join("")}${more ? key(H("more", { n: more }), "panel", { kind: "more" }) : ""}${key(H(kind === "slip" ? "letBe" : "pass"), "aside", { kind: "q" })}</div>`;
  };
  const hit = events.find(e => e.tone === "hit"), open = events.filter(e => e.tone === "open");
  const chance = open.length ? { id: open.map(e => e.id).join("|"), title: H("opening"), sub: open.length > 1 ? H("openings", { n: open.length }) : open[0].title, offers: open.flatMap(e => e.offers.map(o => (open.length > 1) ? { ...o, label: `${e.name}: ${o.label}`, short: `${e.name}: ${o.short}` } : o)) } : null;
  const owner = panel.startsWith("any:") ? fromUuidSync(panel.slice(4)) : null;
  const of = owner ? { id: panel, offers: anyTime(owner) } : [hit, chance].find(e => e && (e.id === panel));
  if ( !of ) panel = "";
  const groups = of ? [...GROUPS, "any"].map(g => [g, of.offers.filter(o => o.group === g)]).filter(([, l]) => l.length) : [];
  const all = of ? `<div class="all" data-event="${of.id}"><div class="top"><input type="search" data-find placeholder="${esc(H("find"))}" aria-label="${esc(H("find"))}"><span class="lg">${esc(H("favourites"))}</span></div><div class="cols">${groups.map(([g, l]) => `<div class="group"><h5>${esc(H(`group.${g}`))}</h5>${l.map(o => `<div class="line" data-words="${esc(o.label.toLowerCase())}"><button type="button" class="star ${starred.has(o.star) ? "on" : ""}" data-do="star" data-star="${esc(o.star)}" aria-pressed="${starred.has(o.star)}" aria-label="${esc(H("star", { name: o.label }))}" data-tooltip="${esc(H("star", { name: o.label }))}"></button><button type="button" class="pick" data-do="answer" data-offer="${o.id}" ${o.gone ? "disabled" : ""}>${esc(o.label)}<small>${esc(o.gone ? H("used") : o.note)}</small></button></div>`).join("")}</div>`).join("")}</div></div>` : "";
  return { chance: chance ? line(chance, "chance") : "", slip: hit ? line(hit, "slip") : "", all };
}

/** Where there is room: between Foundry's own pieces, in the units of its interface scale. */
function measure() {
  const scale = game.settings.get("core", "uiConfig")?.uiScale || 1, rect = s => document.querySelector(s)?.getBoundingClientRect();
  const right = Math.min(...["#ui-right", "#sidebar"].map(rect).filter(r => r?.width).map(r => r.left), innerWidth) / scale;
  const parts = [...document.querySelectorAll("#scene-navigation li, #scene-navigation button")].map(e => e.getBoundingClientRect()).filter(r => r.width && r.height);
  const nav = { right: Math.max(100, ...parts.map(r => r.right / scale)), bottom: Math.max(16, ...parts.map(r => r.bottom / scale)) };
  const tools = rect("#scene-controls"), left = Math.max(100, (tools?.right ?? 0) / scale + 14);
  const wide = (right - nav.right) >= 800, from = wide ? nav.right + 36 : left, width = Math.max(320, right - from - 14);
  const height = innerHeight / scale;
  return { scale, left, from, width, nav, wide, height: height - nav.bottom - 30, row: Math.max(260, right - nav.right - 28), w: innerWidth / scale, h: height };
}

/** Put a piece of it in place, if it changed. */
function put(name, html) {
  if ( drawn[name] === html ) return false;
  drawn[name] = html;
  root.querySelector(`[data-part="${name}"]`).innerHTML = html;
  return true;
}

function draw() {
  queued = 0;
  const combat = fight(), shape = SHAPES[option("tracker")];
  if ( !combat || !shape || !combat.combatant ) { root?.remove(); root = null; makeWay(0); for ( const k in drawn ) delete drawn[k]; lastTurn = ""; return; }
  if ( !root?.isConnected ) make();
  const room = measure(), places = option("hudPlaces") ?? {}, typed = root.querySelector("[data-find]")?.value ?? "", held = document.activeElement?.closest?.("#saga-hud") ? document.activeElement : null;
  const was = held ? [held.closest("[data-part]")?.dataset.part, [...(held.closest("[data-part]")?.querySelectorAll("button, input") ?? [])].indexOf(held)] : null;
  root.className = `${shape} ${option("trackerLook")}`;
  Object.assign(root.style, { width: `${room.w}px`, height: `${room.h}px`, transform: room.scale === 1 ? "" : `scale(${room.scale})` });
  const main = root.querySelector(".main"), row = root.querySelector('[data-part="row"]'), bar = root.querySelector('[data-part="bar"]');
  Object.assign(main.style, { left: `${room.from}px`, width: `${room.width}px`, top: ((shape === "B") && !room.wide) ? `${room.nav.bottom + 8}px` : "12px" });
  // (Where the cards have to share the top with the list of scenes, they keep to the right of it.)
  row.style.marginLeft = ((shape !== "B") && !room.wide) ? `${room.nav.right + ((shape === "C") ? 36 : 14) - room.from}px` : "";
  Object.assign(row.style, (shape === "B") ? { left: `${room.left}px`, top: `${room.nav.bottom + (room.wide ? 26 : 72)}px` } : { left: "", top: "" });
  const at = k => places[k] ? `${places[k][0]}px ${places[k][1]}px` : "";
  row.style.translate = at(`row${shape}`);
  root.querySelector(".under").style.translate = at("bar");
  const turn = `${combat.id}.${combat.round}.${combat.turn}`;
  const before = Object.fromEntries([...row.querySelectorAll("[data-key]")].map(e => [e.dataset.key, e.getBoundingClientRect()]));
  if ( put("row", drawOrder(combat, room)) ) slide(row, before, room.scale);
  // A cell that has just been used flares once.
  const lit = [...root.querySelectorAll(".c")].map(c => `${c.dataset.cell}.${c.dataset.state}`), same = turn === lastTurn;
  // (Whether the bar has room for all of it is known once it is drawn: asked again only when the room or what is on it changes.)
  const fits = `${turn}|${Math.round(room.width)}|${combat.combatant?.getFlag(ID, "actions") ? Object.keys(combat.combatant.getFlag(ID, "actions")).length : 0}`;
  if ( fits !== barRoom.key ) Object.assign(barRoom, { key: fits, split: false });
  let fresh = put("bar", drawBar(combat, barRoom.split));
  if ( !barRoom.split && crowded(bar.querySelector(".you")) ) { barRoom.split = true; fresh = put("bar", drawBar(combat, true)) || fresh; }
  if ( fresh && same ) for ( const [i, c] of root.querySelectorAll(".c").entries() ) c.classList.toggle("zap", (c.dataset.state === "off") && (lit[i] === `${c.dataset.cell}.on`));
  const answers = drawAnswers(waiting(combat), room);
  for ( const k of ["chance", "slip", "all"] ) put(k, answers[k]);
  const find = root.querySelector("[data-find]");
  if ( find && typed && !find.value ) { find.value = typed; narrow(find); }
  if ( was && !held.isConnected ) root.querySelectorAll(`[data-part="${was[0]}"] :is(button, input)`)[was[1]]?.focus({ preventScroll: true });
  makeWay((shape === "B") || places[`row${shape}`] ? 0 : Math.round(row.offsetHeight + 60) * room.scale);
  // A turn of one's own begins: said once, across the screen.
  if ( (turn !== lastTurn) && lastTurn && !game.user.isGM && runs(combat.combatant.actor) ) say(H("yourTurn"));
  lastTurn = turn;
}

/** Foundry's notices come up at the top of the screen: under the order, not over it. */
const makeWay = px => { const el = document.querySelector("#notifications"); if ( el ) el.style.marginTop = px ? `${px}px` : ""; };

/** Cards that changed place move there. */
function slide(row, before, scale) {
  if ( matchMedia("(prefers-reduced-motion: reduce)").matches ) return;
  for ( const el of row.querySelectorAll("[data-key]") ) {
    const a = before[el.dataset.key], b = el.getBoundingClientRect();
    if ( !a || ((Math.abs(a.left - b.left) < 2) && (Math.abs(a.top - b.top) < 2)) ) continue;
    el.animate([{ translate: `${(a.left - b.left) / scale}px ${(a.top - b.top) / scale}px` }, { translate: "0 0" }], { duration: 480, easing: "cubic-bezier(.2,.8,.3,1)" });
  }
}

/** A few words across the screen, for a moment. */
function say(text) {
  root.querySelector(".turnfx")?.remove();
  const el = document.createElement("div");
  el.className = "turnfx"; el.setAttribute("role", "status"); el.textContent = text;
  el.addEventListener("animationend", () => el.remove());
  setTimeout(() => el.remove(), 2500);
  root.append(el);
}

/** Draw it again soon: many changes at once are one drawing. */
export function refreshHud() { if ( !queued && canvas !== undefined ) queued = setTimeout(draw, 40); }

/* -------------------------------------------- */
/*  Using it                                    */
/* -------------------------------------------- */

function make() {
  root = document.createElement("div");
  root.id = "saga-hud";
  root.innerHTML = `<div class="main"><div class="row" data-part="row"></div><div class="under">${["bar", "chance", "slip", "all"].map(p => `<div data-part="${p}"></div>`).join("")}</div></div>`;
  (document.querySelector("#interface") ?? document.body).append(root);
  root.addEventListener("click", onClick);
  root.addEventListener("contextmenu", onMenu);
  root.addEventListener("dblclick", onDouble);
  root.addEventListener("pointerdown", onDrag);
  root.addEventListener("keydown", onKey);
  root.addEventListener("input", event => { if ( event.target.matches("[data-find]") ) narrow(event.target); });
  for ( const type of ["pointerover", "pointerout"] ) root.addEventListener(type, event => {
    const c = event.target.closest?.("[data-entry].card");
    if ( !c || c.contains(event.relatedTarget) ) return;
    const token = entryOf(c)?.token?.object;
    if ( !token?.visible ) return;
    if ( type === "pointerover" ) token._onHoverIn?.(event, { hoverOutOthers: true }); else token._onHoverOut?.(event);
  });
}

const entryOf = el => fight()?.combatants.get(el.closest("[data-entry]")?.dataset.entry);

function narrow(input) {
  const want = input.value.trim().toLowerCase();
  for ( const line of root.querySelectorAll(".all .line") ) line.hidden = !!want && !line.dataset.words.includes(want);
  for ( const group of root.querySelectorAll(".all .group") ) group.hidden = [...group.querySelectorAll(".line")].every(l => l.hidden);
}

async function onClick(event) {
  closeMenu();
  const el = event.target.closest("[data-cell], [data-do], .card");
  const combat = fight();
  if ( !el || !combat ) return;
  if ( el.dataset.cell ) return toggleCell(focus(combat.combatant).actor, el.dataset.cell, el.dataset.state);
  if ( el.classList.contains("card") && !el.dataset.do ) return lookAt(entryOf(el));
  const actor = focus(combat.combatant).actor, entry = entryOf(el), holder = el.closest("[data-event]")?.dataset.event;
  switch ( el.dataset.do ) {
    case "undo": return undoLast(actor);
    case "delay": return delay(actor);
    case "ready": return ready(actor);
    case "defend": return (await import("./effects.mjs")).chooseDefense(actor);
    case "endTurn": return passTurn(combat);
    case "crew": focusOn = el.dataset.actor; return refreshHud();
    case "actNow": return actNow(entry.actor);
    case "takeReadied": return takeReadied(entry.actor);
    case "doneLent": return endLent(entry);
    case "panel": panel = (panel === holder) ? "" : holder; return refreshHud();
    case "aside": turnAside(holder.split("|")); return refreshHud();
    case "answer": panel = ""; return takeAnswer(el.dataset.offer);
    case "star": await toggleFavourite(el.dataset.star); return refreshHud();
  }
}

/** Show where a combatant stands, and take hold of it if it is one's own. */
function lookAt(entry) {
  const token = entry?.token?.object;
  if ( !token?.visible ) return;
  if ( token.isOwner ) token.control({ releaseOthers: true });
  canvas.animatePan({ x: token.center.x, y: token.center.y, duration: 250 });
}

const endLent = entry => entry.update({ [`flags.${ID}.freeMove`]: null, [`flags.${ID}.lent`]: null });

function onDouble(event) {
  const held = event.target.closest(".grip");
  if ( held ) return putBack(held.dataset.grip);
  const c = event.target.closest(".card"), actor = c ? entryOf(c)?.actor : null;
  if ( actor?.testUserPermission(game.user, "LIMITED") ) actor.sheet.render({ force: true });
}

const closeMenu = () => { menu?.remove(); menu = null; };

/** A right-click: an action given back, or what can be done with a combatant or a piece of this. */
function onMenu(event) {
  event.preventDefault(); event.stopPropagation();
  closeMenu();
  const cell = event.target.closest("[data-cell]");
  if ( cell ) { if ( cell.dataset.state !== "on" ) toggleCell(focus(fight()?.combatant).actor, cell.dataset.cell, cell.dataset.state); return; }
  const held = event.target.closest(".grip"), c = event.target.closest(".card"), lines = [];
  if ( held ) lines.push([H("putBack"), () => putBack(held.dataset.grip)], [H("putAllBack"), () => putBack()]);
  else if ( c ) {
    const entry = entryOf(c), actor = entry?.actor;
    if ( !actor ) return;
    if ( actor.testUserPermission(game.user, "LIMITED") ) lines.push([H("openSheet"), () => actor.sheet.render({ force: true })]);
    if ( entry.isOwner && entry.getFlag(ID, "delaying") ) lines.push([game.i18n.localize("SAGA.Waiting.actNow"), () => actNow(actor)]);
    if ( entry.isOwner && entry.getFlag(ID, "readied") ) lines.push([H("takeReadied"), () => takeReadied(actor)]);
    if ( entry.isOwner && c.classList.contains("ph") ) lines.push([H("done"), () => endLent(entry)]);
    if ( game.user.isGM && tracking() ) for ( const slot of ["standard", "move", "swift"] ) lines.push([H("give", { action: game.i18n.localize(`SAGA.Action.${slot}`).toLowerCase() }), () => giveExtra(entry, slot)]);
  }
  if ( !lines.length ) return;
  const scale = measure().scale;
  menu = document.createElement("div");
  menu.className = "ctx"; menu.setAttribute("role", "menu");
  for ( const [text, act] of lines ) { const b = document.createElement("button"); b.type = "button"; b.setAttribute("role", "menuitem"); b.textContent = text; b.addEventListener("click", e => { e.stopPropagation(); closeMenu(); act(); }); menu.append(b); }
  root.append(menu);
  Object.assign(menu.style, { left: `${Math.min(event.clientX, innerWidth - menu.offsetWidth - 8) / scale}px`, top: `${Math.min(event.clientY, innerHeight - menu.offsetHeight - 8) / scale}px` });
  menu.querySelector("button").focus({ preventScroll: true });
}

/** Keep where a piece was put, for this player. */
const keep = (what, place) => { const all = { ...(option("hudPlaces") ?? {}) }; if ( place ) all[what] = place; else delete all[what]; return game.settings.set(ID, "hudPlaces", all); };
const putBack = what => what ? keep(what, null) : game.settings.set(ID, "hudPlaces", {});
const piece = what => (what === "bar") ? root.querySelector(".under") : root.querySelector('[data-part="row"]');

/** A place that keeps the grip on the screen. */
function inside(what, [x, y], from) {
  const g = root.querySelector(`.grip[data-grip="${what}"]`)?.getBoundingClientRect(), scale = measure().scale;
  if ( !g ) return [x, y];
  const bx = (g.left / scale) - from[0], by = (g.top / scale) - from[1];
  return [Math.round(Math.clamp(x, 4 - bx, (innerWidth / scale) - 24 - bx)), Math.round(Math.clamp(y, 4 - by, (innerHeight / scale) - 24 - by))];
}

function onDrag(event) {
  const held = event.target.closest(".grip");
  if ( !held || event.button ) return;
  event.preventDefault();
  held.focus({ preventScroll: true });
  const what = held.dataset.grip, scale = measure().scale, start = (option("hudPlaces") ?? {})[what] ?? [0, 0], el = piece(what);
  const base = inside(what, start, start);
  const g = held.getBoundingClientRect(), bx = (g.left / scale) - start[0], by = (g.top / scale) - start[1];
  let at = null;
  const move = e => {
    const x = start[0] + ((e.clientX - event.clientX) / scale), y = start[1] + ((e.clientY - event.clientY) / scale);
    if ( !at && (Math.hypot(x - start[0], y - start[1]) < 3) ) return;
    at = [Math.round(Math.clamp(x, 4 - bx, (innerWidth / scale) - 24 - bx)), Math.round(Math.clamp(y, 4 - by, (innerHeight / scale) - 24 - by))];
    el.style.translate = `${at[0]}px ${at[1]}px`;
  };
  const up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); if ( at ) keep(what, at); else if ( (base[0] !== start[0]) || (base[1] !== start[1]) ) keep(what, base); };
  addEventListener("pointermove", move);
  addEventListener("pointerup", up);
}

/** The same without the pointer: a grip moves with the arrows and goes back with Home; Escape closes what is open. */
function onKey(event) {
  const held = event.target.closest(".grip"), by = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] }[event.key];
  if ( held && by ) { event.preventDefault(); event.stopPropagation(); const what = held.dataset.grip, p = (option("hudPlaces") ?? {})[what] ?? [0, 0]; keep(what, inside(what, [p[0] + by[0], p[1] + by[1]], p)); }
  else if ( held && (event.key === "Home") ) { event.preventDefault(); putBack(held.dataset.grip); }
  else if ( (event.key === "Escape") && (menu || panel) ) { event.preventDefault(); event.stopPropagation(); closeMenu(); panel = ""; refreshHud(); }
}

/* -------------------------------------------- */

/** Called once, at init. */
export function registerHud() {
  const choice = (name, choices, usual) => game.settings.register(ID, name, { name: `SAGA.Settings.${name}.name`, hint: `SAGA.Settings.${name}.hint`, scope: "world", config: true, type: String,
    choices: Object.fromEntries(choices.map(c => [c, `SAGA.Settings.${name}.${c}`])), default: usual, onChange: () => { delete drawn.row; refreshHud(); } });
  choice("tracker", ["cards", "list", "timeline", "none"], "cards");
  choice("trackerLook", ["plate", "glass"], "plate");
  choice("actionBar", ["keys", "plasma", "blades"], "keys");
  choice("trackerHp", ["all", "own", "none"], "all");
  game.settings.register(ID, "hudPlaces", { scope: "client", config: false, type: Object, default: {}, onChange: refreshHud });
  onRelay("endTurn", async ({ combat, entry }, user) => { const c = game.combats.get(combat); if ( c?.started && (c.combatant?.id === entry) && c.combatant.testUserPermission(user, "OWNER") ) await c.nextTurn(); });
  for ( const hook of ["combatStart", "updateCombat", "deleteCombat", "createCombatant", "updateCombatant", "deleteCombatant", "updateActor", "updateToken", "createActiveEffect", "updateActiveEffect", "deleteActiveEffect", "createItem", "updateItem", "deleteItem", "canvasReady", "controlToken",
    "createChatMessage", "updateChatMessage", "deleteChatMessage", "renderCombatTracker", "renderSceneNavigation", "collapseSidebar", "collapseSceneNavigation", "userConnected", "clientSettingChanged", "saga.answered", "saga.hud"] ) Hooks.on(hook, refreshHud);
  Hooks.once("ready", () => {
    window.addEventListener("resize", refreshHud);
    document.addEventListener("pointerdown", event => { if ( menu && !menu.contains(event.target) ) closeMenu(); });
    // (Foundry's side panels slide: look again once they have.)
    Hooks.on("collapseSidebar", () => setTimeout(refreshHud, 350));
    refreshHud();
  });
}
