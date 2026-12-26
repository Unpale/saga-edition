/**
 * The game clock: a small panel, bottom left, that anyone may drag and fold. Players see the day and the time; the GM
 * also steps it back or forward, lets it run with real time (a minute for a minute, never in a fight or while the game
 * is paused), and starts the party's rest (time.mjs). In a fight it shows the round, and each round is 6 seconds of it.
 *
 * Time banks: a skill use that takes minutes (its `takes` and `takesUnit`) is put in its character's bank instead of on
 * the clock, so that several characters can be busy at once. When everyone on that scene has time in the bank, the
 * smallest amount moves the clock and comes out of every bank; a bank past SAGA.timeBank pushes the clock on by what is
 * over and takes that from everyone. A use longer than the bank only tells the GM how long it takes, with a button to move
 * the clock that far: who does what meanwhile is the GM's to ask. Banks rest while the clock runs with real time.
 */
import { sfx, tickDown } from "./sounds.mjs";
import { SAGA } from "./config.mjs";
import { relay, onRelay } from "./relay.mjs";
import { dayWord } from "./calendar.mjs";

const ID = "saga-edition";
const C = (key, data) => data ? game.i18n.format(`SAGA.Clock.${key}`, data) : game.i18n.localize(`SAGA.Clock.${key}`);
const escape = text => foundry.utils.escapeHTML(String(text ?? ""));
const DAY = 86400, UNIT = { minute: 60, hour: 3600, day: DAY };
const STEPS = [60, 900, 1800, 3600, DAY];
const pad = n => String(n).padStart(2, "0");

/** Day, hours, minutes and seconds of a world time. */
export function partsOf(seconds) {
  const s = Math.max(0, Math.floor(seconds)), rest = s % DAY;
  return { day: Math.floor(s / DAY) + 1, h: Math.floor(rest / 3600), m: Math.floor((rest % 3600) / 60), s: rest % 60 };
}

/** A length of time in words: "1 hour", "1 hour 30 minutes", "45 minutes". */
export function spanText(seconds) {
  const d = Math.floor(seconds / DAY), h = Math.floor((seconds % DAY) / 3600), m = Math.round((seconds % 3600) / 60);
  const bit = (n, one, many) => n ? C(n === 1 ? one : many, { n }) : "";
  return [bit(d, "dayOne", "days"), bit(h, "hourOne", "hours"), bit(m, "minuteOne", "minutes")].filter(Boolean).join(" ") || C("minutes", { n: 0 });
}

/* -------------------------------------------- */
/*  Running with real time                      */
/* -------------------------------------------- */

const running = () => on() && !!game.settings.get(ID, "clockRunning");
/** The clock in use at all (a GM setting). */
const on = () => !!game.settings.get(ID, "gameClock");
/** Game seconds that pass for each real second while it runs (a GM setting). */
const ratio = () => Math.max(0, Number(game.settings.get(ID, "clockRatio")) || 1);
const inFight = () => !!game.combats?.some(c => c.started);
/** Real time counts now: switched on, the game not paused, no fight. */
const ticking = () => running() && !game.paused && !inFight();
/** When this client last heard the world's clock (real milliseconds), to count on between the GM's updates. */
let heard = Date.now();

/** The time to show: the world's, and while it runs with real time, the seconds since it was last moved. */
export function shownTime() {
  return game.time.worldTime + (ticking() ? Math.floor(ratio() * (Date.now() - heard) / 1000) : 0);
}

/** The GM's client moves the world's clock on with real time, once a minute and when it stops. `was`: it was counting until now. */
async function commit(was = ticking()) {
  if ( !was || !game.users.activeGM?.isSelf ) return;
  const gone = Math.floor(ratio() * (Date.now() - heard) / 1000);
  if ( gone > 0 ) await game.time.advance(gone);
}

/* -------------------------------------------- */
/*  Time banks                                  */
/* -------------------------------------------- */

const banks = () => foundry.utils.deepClone(game.settings.get(ID, "timeBanks") ?? {});
const sceneOf = actor => (actor.token ?? actor.getActiveTokens?.(false, true)?.[0])?.parent ?? null;
/** The characters a player owns with a token on this scene. */
const groupOn = scene => scene ? [...new Map(scene.tokens.filter(t => t.actor && (t.actor.type === "character") && t.actor.hasPlayerOwner).map(t => [t.actor.id, t.actor])).values()] : [];

/** How long a skill use takes, in seconds, its dice rolled. 0: no time of its own (an action, or the GM's to say). */
export async function useTakes(use, { take20 = false } = {}) {
  const per = UNIT[use?.takesUnit];
  if ( !per || !use.takes ) return { seconds: 0, roll: null };
  const roll = await new foundry.dice.Roll(String(use.takes)).evaluate();
  return { seconds: Math.max(0, roll.total) * per * (take20 ? 20 : 1), roll };
}

/** A skill use was made: its time to the bank, or to the GM when it is longer than a bank holds. */
export async function spendTime(actor, use, { take20 = false } = {}) {
  if ( !on() || inFight() ) return;
  const { seconds, roll } = await useTakes(use, { take20 });
  if ( !seconds ) return;
  if ( seconds > SAGA.timeBank ) return tellGM(actor, use, seconds, roll, take20);
  if ( running() ) return;
  return relay("bankTime", { actor: actor.id, seconds });
}

/** The GM is told how long it takes, with a button to move the clock on so far. */
function tellGM(actor, use, seconds, roll, take20) {
  return relay("clockNote", { actor: actor.uuid, use: use.name, seconds, take20 });
}

/** The GM's note of how long something takes, with the button to move the clock that far. Run by the GM. */
async function clockNote({ actor: uuid, use, seconds, take20 }) {
  const ChatMessage = foundry.documents.ChatMessage.implementation, actor = fromUuidSync(uuid);
  return ChatMessage.create({ whisper: ChatMessage.getWhisperRecipients("GM").map(u => u.id), speaker: ChatMessage.getSpeaker({ actor }),
    content: `<div class="saga-effect-card"><p>${escape(C(take20 ? "takesTwenty" : "takes", { name: actor?.name ?? "", use, time: spanText(seconds) }))}</p>`
      + `<button type="button" data-saga-clock-on="${seconds}"><i class="fa-solid fa-forward" inert></i> ${escape(C("moveOn", { time: spanText(seconds) }))}</button></div>` });
}

/** Into a bank: what everyone there has moves the clock, and so does what one has past the most a bank holds. Run by the GM. */
async function bankTime({ actor: id, seconds }) {
  const actor = game.actors.get(id);
  if ( !actor ) return;
  const all = banks(), group = groupOn(sceneOf(actor)).map(a => a.id);
  if ( !group.includes(id) ) group.push(id);
  all[id] = (all[id] ?? 0) + seconds;
  // Everyone was busy for at least so long: that much has passed for all of them.
  const shared = Math.min(...group.map(k => all[k] ?? 0));
  // Past the most a bank holds, the rest of them have waited.
  const over = Math.max(0, all[id] - shared - SAGA.timeBank);
  const moved = shared + over;
  for ( const k of group ) all[k] = Math.max(0, (all[k] ?? 0) - moved);
  for ( const k of Object.keys(all) ) if ( !all[k] ) delete all[k];
  await game.settings.set(ID, "timeBanks", all);
  if ( moved > 0 ) await game.time.advance(moved);
}

/* -------------------------------------------- */
/*  Countdowns                                  */
/* -------------------------------------------- */

const countdowns = () => foundry.utils.deepClone(game.settings.get(ID, "countdowns") ?? []);

/** Time left in words: rounds in a fight when it is under a minute, else 1:05:00 or 2 days 4:00:00. */
export function leftText(seconds) {
  if ( seconds <= 0 ) return C("now");
  if ( inFight() && (seconds < 60) ) return C(Math.ceil(seconds / 6) === 1 ? "roundOne" : "rounds", { n: Math.ceil(seconds / 6) });
  const d = Math.floor(seconds / DAY), h = Math.floor((seconds % DAY) / 3600), m = Math.floor((seconds % 3600) / 60), s = Math.floor(seconds % 60);
  const clock = h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
  return d ? `${C(d === 1 ? "dayOne" : "days", { n: d })} ${clock}` : clock;
}

/** Set the clock going with real time, where it was stopped. GM only. */
export function startClock() { if ( on() && !running() && game.user.isGM ) return game.settings.set(ID, "clockRunning", true); }

/** Start one: what it is for, how long, and whether the players see it. GM only. */
export async function addCountdown({ label, seconds, shown = true, bomb = "", quiet = false, id = foundry.utils.randomID() } = {}) {
  if ( !game.user.isGM || !(seconds > 0) ) return;
  const list = countdowns();
  list.push({ id, label: String(label || C("countdown")), end: game.time.worldTime + seconds, shown: !!shown, ...(bomb ? { bomb } : {}), ...(quiet ? { quiet } : {}) });
  return game.settings.set(ID, "countdowns", list);
}

/** End one before its time. GM only. */
export const endCountdown = id => countdowns().some(c => c.id === id) ? game.settings.set(ID, "countdowns", countdowns().filter(c => c.id !== id)) : null;

async function askCountdown() {
  const units = [["round", 6], ["minute", 60], ["hour", 3600], ["day", DAY]];
  const got = await foundry.applications.api.DialogV2.prompt({ window: { title: C("countdown"), icon: "fa-solid fa-hourglass-half" }, classes: ["saga", "saga-roll-window"], position: { width: 380 }, rejectClose: false,
    content: `<div class="saga-roll-dialog">
      <div class="form-group"><label>${escape(C("what"))}</label><div class="form-fields"><input type="text" name="label" placeholder="${escape(C("whatHint"))}" autofocus></div></div>
      <div class="form-group"><label>${escape(C("howLong"))}</label><div class="form-fields"><input type="number" name="n" min="1" step="1" value="10"></div></div>
      <div class="chips set">${units.map(([k, s], i) => `<label class="saga-chip"><input type="radio" name="unit" value="${s}"${i === 1 ? " checked" : ""}><span>${escape(C(`unit.${k}`))}</span></label>`).join("")}</div>
      <div class="chips"><label class="saga-chip"><input type="checkbox" name="shown" checked><span>${escape(C("shown"))}</span></label></div></div>`,
    ok: { label: C("start"), callback: (event, button) => new foundry.applications.ux.FormDataExtended(button.form).object } });
  if ( !got ) return;
  return addCountdown({ label: got.label, seconds: Math.max(1, Number(got.n) || 0) * Number(got.unit), shown: !!got.shown });
}

/** Those run out are said in chat, to everyone or to the GM alone, and go. Run by the GM. */
async function countdownsDue() {
  if ( !game.users.activeGM?.isSelf ) return;
  const list = countdowns(), now = game.time.worldTime, due = list.filter(c => c.end <= now);
  if ( !due.length ) return;
  await game.settings.set(ID, "countdowns", list.filter(c => c.end > now));
  const ChatMessage = foundry.documents.ChatMessage.implementation;
  // (Quiet: whoever started it says what comes of it.)
  if ( due.some(c => !c.quiet) ) sfx("timeUp", { gm: !due.some(c => !c.quiet && c.shown) });
  for ( const c of due.filter(c => !c.quiet) ) await ChatMessage.create({ ...(c.shown ? {} : { whisper: ChatMessage.getWhisperRecipients("GM").map(u => u.id) }),
    content: `<div class="saga-effect-card"><p><i class="fa-solid fa-hourglass-end" inert></i> <strong>${escape(C("over", { label: c.label }))}</strong></p>`
      + (c.bomb ? `<button type="button" data-saga-bomb="${escape(c.bomb)}"><i class="fa-solid fa-burst" inert></i> ${escape(game.i18n.format("SAGA.Bomb.setOff", { damage: c.bomb }))}</button>` : "") + `</div>` });
}

/* -------------------------------------------- */
/*  The calendar follows the clock              */
/* -------------------------------------------- */

let catching = null;
/** The clock past midnight: each calendar day before today ends, its due work done. Run by the GM; one run at a time. */
export function calendarCatchUp() {
  if ( !game.users.activeGM?.isSelf ) return Promise.resolve();
  if ( catching ) return catching.then(() => calendarCatchUp());
  catching = (async () => {
    const D = await import("./downtime.mjs"), today = partsOf(game.time.worldTime).day;
    for ( let i = 0; (i < 400) && (D.stateNow().day < today); i++ ) await D.advance();
  })().finally(() => { catching = null; });
  return catching;
}

/** Seconds from now to the next day's morning. */
export const toNextMorning = () => { const p = partsOf(game.time.worldTime); return (p.day * DAY) + ((SAGA.morningHour ?? 6) * 3600) - game.time.worldTime; };

/* -------------------------------------------- */
/*  The panel                                   */
/* -------------------------------------------- */

let panel = null, timer = null;
const where = () => game.settings.get(ID, "clockPlace") ?? {};

function build() {
  panel?.remove();
  clearInterval(timer);
  if ( !on() ) { panel = null; return; }
  panel = document.createElement("section");
  panel.id = "saga-clock";
  panel.className = "saga saga-dialog saga-attack saga-clock";
  document.body.append(panel);
  render();
  place();
  clearInterval(timer);
  timer = setInterval(tick, 1000);
}

/** The fight on the map this user looks at (or one tied to no map), once it has begun. */
const fightHere = () => game.combats?.find(c => c.started && (!c.scene || (c.scene.id === globalThis.canvas?.scene?.id))) ?? null;

/** Where it sits: where it was dragged, or just above the players list; beside the toolbar where it would lie on its buttons. */
function place() {
  const at = where();
  if ( Number.isFinite(at.left) && Number.isFinite(at.top) ) {
    panel.style.left = `${Math.min(Math.max(0, at.left), window.innerWidth - 60)}px`;
    panel.style.top = `${Math.min(Math.max(0, at.top), window.innerHeight - 30)}px`;
    panel.style.bottom = "";
    return;
  }
  const players = document.getElementById("players")?.getBoundingClientRect();
  panel.style.left = `${Math.max(8, players?.left ?? 8)}px`;
  panel.style.top = "";
  panel.style.bottom = `${(players && players.height) ? (window.innerHeight - players.top + 6) : 72}px`;
  const last = [...document.querySelectorAll("#scene-controls-layers button")].at(-1)?.getBoundingClientRect(), mine = panel.getBoundingClientRect();
  if ( last?.height && (mine.top < last.bottom) && (mine.left < last.right) ) panel.style.left = `${Math.round(last.right + last.width + 16)}px`;
}

function clockLine() {
  const p = partsOf(shownTime()), fight = fightHere();
  const label = fight ? `<span class="tag">${escape(C("round", { n: fight.round }))}</span>` : `<span class="tag">${escape(dayWord(p.day, true))}</span>`;
  return `${label}<span class="time">${pad(p.h)}:${pad(p.m)}</span><span class="secs">:${pad(p.s)}</span>`;
}

function countdownRows(gm, folded) {
  const list = countdowns().filter(c => gm || c.shown), now = shownTime();
  if ( !list.length && !(gm && !folded) ) return "";
  return `<ul class="countdowns">${list.map(c => `<li class="${c.shown ? "" : "secret"}" data-countdown="${c.id}"><i class="fa-solid fa-hourglass-half" inert></i><span class="what">${escape(c.label)}</span><span class="left" data-left="${c.end}">${escape(leftText(c.end - now))}</span>${gm ? `<button type="button" class="fold" data-countdown-end="${c.id}" aria-label="${escape(C("endCountdown"))}"><i class="fa-solid fa-xmark" inert></i></button>` : ""}</li>`).join("")}</ul>
    ${gm && !folded ? `<button type="button" class="saga-chip add-countdown" data-countdown-add><i class="fa-solid fa-plus" inert></i><span>${escape(C("countdown"))}</span></button>` : ""}`;
}

function render() {
  if ( !panel ) return;
  const gm = game.user.isGM, folded = !!where().folded, state = fightHere() ? C("inFight") : inFight() ? C("held") : game.paused ? C("paused") : running() ? C("running") : C("stopped");
  const step = Number(game.settings.get(ID, "clockStep")) || 900;
  const chip = (on, attrs, label) => `<button type="button" class="saga-chip${on ? " on" : ""}" ${attrs}><span>${label}</span></button>`;
  const bankRows = gm ? Object.entries(game.settings.get(ID, "timeBanks") ?? {}).map(([id, s]) => game.actors.get(id) ? `<li><span>${escape(game.actors.get(id).name)}</span><span class="bar"><i style="width:${Math.min(100, Math.round(100 * s / SAGA.timeBank))}%"></i></span><span>${escape(spanText(s))}</span></li>` : "").join("") : "";
  panel.innerHTML = `<div class="row top">
      <i class="fa-solid fa-grip-vertical grip" data-tooltip="${escape(C("drag"))}" inert></i>
      <span class="readout" data-clock>${clockLine()}</span>
      ${gm ? `<span class="state">${escape(state)}</span><button type="button" class="fold" data-clock-fold aria-label="${escape(C(folded ? "open" : "fold"))}"><i class="fa-solid fa-chevron-${folded ? "up" : "down"}" inert></i></button>` : ""}
    </div>
    ${gm && !folded ? `<div class="row chips set">${STEPS.map(s => chip(s === step, `data-clock-step="${s}"`, escape(C(`step.${s}`)))).join("")}</div>
    <div class="row">
      <button type="button" class="saga-chip" data-clock-move="-1" aria-label="${escape(C("back"))}" data-tooltip="${escape(C("back"))}"><i class="fa-solid fa-backward-step" inert></i></button>
      <button type="button" class="saga-chip grow${running() ? " on" : ""}" data-clock-run><i class="fa-solid fa-${running() ? "pause" : "play"}" inert></i><span>${escape(C(running() ? "stop" : "run"))}</span></button>
      <button type="button" class="saga-chip" data-clock-move="1" aria-label="${escape(C("forward"))}" data-tooltip="${escape(C("forward"))}"><i class="fa-solid fa-forward-step" inert></i></button>
    </div>
    <div class="row"><button type="button" class="saga-chip act grow" data-clock-rest><i class="fa-solid fa-bed" inert></i><span>${escape(C("rest"))}</span><i class="fa-solid fa-angle-right go" inert></i></button></div>
    ${bankRows ? `<ul class="banks">${bankRows}</ul>` : ""}` : ""}
    ${countdownRows(gm, folded)}`;
  wire();
  place();
}

/** Each second: only the numbers change. Once a minute the GM's client moves the world's clock along. */
let lastCommit = Date.now(), lastSeen = 0;
function tick() {
  const line = panel?.querySelector("[data-clock]");
  if ( line ) line.innerHTML = clockLine();
  const now = shownTime();
  for ( const el of panel?.querySelectorAll("[data-left]") ?? [] ) el.textContent = leftText(Number(el.dataset.left) - now);
  // (A stopped clock does not tick; in a fight each round moves it.)
  if ( now !== lastSeen ) { lastSeen = now; tickDown(countdowns().filter(c => c.shown || game.user.isGM).map(c => c.end), now); }
  if ( ticking() && game.users.activeGM?.isSelf && (Date.now() - lastCommit >= 60000) ) { lastCommit = Date.now(); commit(); }
}

function wire() {
  panel.querySelector("[data-clock-fold]")?.addEventListener("click", () => setPlace({ folded: !where().folded }));
  for ( const b of panel.querySelectorAll("[data-clock-step]") ) b.addEventListener("click", async () => { await game.settings.set(ID, "clockStep", Number(b.dataset.clockStep)); render(); });
  for ( const b of panel.querySelectorAll("[data-clock-move]") ) b.addEventListener("click", async () => {
    if ( inFight() ) return ui.notifications.warn(C("noMoveInFight"));
    await commit();
    await game.time.advance(Number(b.dataset.clockMove) * (Number(game.settings.get(ID, "clockStep")) || 900));
  });
  panel.querySelector("[data-clock-run]")?.addEventListener("click", async () => { await commit(); heard = Date.now(); await game.settings.set(ID, "clockRunning", !running()); });
  panel.querySelector("[data-countdown-add]")?.addEventListener("click", () => askCountdown());
  for ( const b of panel.querySelectorAll("[data-countdown-end]") ) b.addEventListener("click", () => game.settings.set(ID, "countdowns", countdowns().filter(c => c.id !== b.dataset.countdownEnd)));
  panel.querySelector("[data-clock-rest]")?.addEventListener("click", async () => { await commit(); (await import("./time.mjs")).openTime(); });
  // Dragged by its grip; kept where it was left, for this user.
  const grip = panel.querySelector(".grip");
  grip?.parentElement?.addEventListener("pointerdown", event => {
    if ( event.target.closest("button") ) return;
    const box = panel.getBoundingClientRect(), dx = event.clientX - box.left, dy = event.clientY - box.top;
    const move = e => { panel.style.left = `${e.clientX - dx}px`; panel.style.top = `${e.clientY - dy}px`; panel.style.bottom = ""; };
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); const b = panel.getBoundingClientRect(); setPlace({ left: Math.round(b.left), top: Math.round(b.top) }); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  });
}

async function setPlace(change) { await game.settings.set(ID, "clockPlace", { ...where(), ...change }); render(); place(); }

/* -------------------------------------------- */

export function registerClock() {
  game.settings.register(ID, "gameClock", { name: "SAGA.Clock.setting.name", hint: "SAGA.Clock.setting.hint", scope: "world", config: true, type: Boolean, default: true, onChange: () => build() });
  game.settings.register(ID, "clockRatio", { name: "SAGA.Clock.ratio.name", hint: "SAGA.Clock.ratio.hint", scope: "world", config: true, type: Number, default: 1,
    range: { min: 0.25, max: 60, step: 0.25 }, onChange: async () => { heard = Date.now(); lastCommit = Date.now(); render(); } });
  game.settings.register(ID, "clockRunning", { scope: "world", config: false, type: Boolean, default: false, onChange: () => { heard = Date.now(); lastCommit = Date.now(); render(); } });
  game.settings.register(ID, "clockStep", { scope: "client", config: false, type: Number, default: 900 });
  game.settings.register(ID, "clockPlace", { scope: "client", config: false, type: Object, default: {} });
  game.settings.register(ID, "timeBanks", { scope: "world", config: false, type: Object, default: {}, onChange: () => render() });
  game.settings.register(ID, "countdowns", { scope: "world", config: false, type: Array, default: [], onChange: () => render() });
  onRelay("bankTime", bankTime);
  onRelay("clockNote", clockNote);
  Hooks.once("ready", build);
  Hooks.on("saga-edition.calendar", () => render());
  Hooks.on("updateWorldTime", () => { heard = Date.now(); lastCommit = Date.now(); render(); countdownsDue(); calendarCatchUp(); });
  // The calendar starts on the clock's day: what was on it moves with it.
  Hooks.once("ready", async () => { if ( game.users.activeGM?.isSelf ) (await import("./downtime.mjs")).alignTo(partsOf(game.time.worldTime).day); });
  // Paused, or a fight begun: what ran until then is put on the clock first.
  Hooks.on("pauseGame", paused => { if ( paused ) commit(running() && !inFight()); else { heard = Date.now(); lastCommit = Date.now(); } render(); });
  Hooks.on("preUpdateCombat", (combat, changed) => { if ( ("round" in changed) && !combat.started ) commit(); });
  for ( const hook of ["updateCombat", "deleteCombat", "createCombat"] ) Hooks.on(hook, () => { heard = Date.now(); render(); });
  window.addEventListener("resize", () => panel && place());
  // Another map: its own fight or none; and more or fewer players, or buttons, move its place.
  Hooks.on("canvasReady", () => render());
  for ( const hook of ["renderPlayers", "renderSceneControls"] ) Hooks.on(hook, () => panel && place());
  // The GM's button on a long task's card.
  Hooks.on("renderChatMessageHTML", (message, html) => {
    // A hyperspace jump: its days become a countdown to arrival, and the GM may move the clock there.
    const jumped = message.flags?.[ID]?.jumped;
    if ( jumped && on() && game.user.isGM && message.rolls?.[0] && !html.querySelector("[data-saga-clock-on]") ) {
      const seconds = Math.max(3600, Math.round(message.rolls[0].total * 24) * 3600), box = document.createElement("div");
      box.className = "saga-effect-card";
      box.innerHTML = `<button type="button" data-saga-arrive><i class="fa-solid fa-hourglass-half" inert></i> ${escape(C("arriveCountdown"))}</button><button type="button" data-saga-clock-on="${seconds}"><i class="fa-solid fa-forward" inert></i> ${escape(C("moveOn", { time: spanText(seconds) }))}</button>`;
      (html.querySelector(".message-content") ?? html).append(box);
      box.querySelector("[data-saga-arrive]").addEventListener("click", ev => { ev.currentTarget.disabled = true; addCountdown({ label: C("arrives", { name: fromUuidSync(jumped)?.name ?? "" }), seconds, shown: true }); });
    }
    for ( const b of html.querySelectorAll("[data-saga-clock-on]") ) {
      if ( !game.user.isGM ) { b.remove(); continue; }
      b.addEventListener("click", async () => { b.disabled = true; await commit(); await game.time.advance(Number(b.dataset.sagaClockOn)); });
    }
  });
}
