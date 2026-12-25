/**
 * The calendar: a shared calendar of work that takes hours or days. (The file and its settings are called
 * "downtime" from how it began; the owner wants it usable during an adventure as much as between two, so nothing
 * shown to the players calls it that.)
 *
 *     A day has so many working hours for each character (SAGA.downtime.hours). Work is put on the calendar as a
 *     job: one check, or one for each hour of building. It is packed into the first free hours of whoever does it,
 *     and its check falls due on its last day. Others join a job as helpers, which uses the same hours of theirs;
 *     on a modification made by hand (Tech Specialist) trained helpers also share the time out between them.
 *
 *     On the day a job is due everyone in it makes their roll: the one doing the work a Mechanics check, each
 *     helper a check to aid it (10 or more gives +2). A roll, once made, stays, and a helper who has rolled does not
 *     leave; anyone else may join or leave at any time. Nothing comes of it until the GM
 *     moves the calendar on: then whoever has not rolled is rolled for, the aid is added, and each job is done or
 *     fails exactly as it would have been done by hand.
 *
 *     The state is one world setting. Players change it through the GM's client (see relay.mjs).
 *     The GM may also open a period of days with a name: a hyperspace jump, a week in port.
 */
import { addTool } from "./toolbar.mjs";
import { dayWord, calendar, dateOf, dateWords, monthPage } from "./calendar.mjs";
import { SAGA } from "./config.mjs";
import { relay, onRelay } from "./relay.mjs";

const ID = "saga-edition";
const D = (key, data) => data ? game.i18n.format(`SAGA.Downtime.${key}`, data) : game.i18n.localize(`SAGA.Downtime.${key}`);
const escape = text => foundry.utils.escapeHTML(String(text ?? ""));

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

export const blank = () => ({ day: 1, period: null, jobs: [], log: [] });

/** Everyone in a job: the one doing it, then the helpers. */
export const crewOf = job => [job.actor, ...(job.helpers ?? [])];

/** The period a stretch of so many days is, from a day on: a part of a day counts as a day. */
export const periodFor = (day, days, label) => ({ label, from: day, to: day + Math.max(1, Math.ceil(days)) - 1 });

/** The working hours a character has given away on a day, to their own jobs and to those they help with. */
export function loadOn(state, who, day, { except = "" } = {}) {
  return (state.jobs ?? []).filter(j => (j.id !== except) && crewOf(j).includes(who)).reduce((sum, j) => sum + (Number(j.alloc?.[day]) || 0), 0);
}

/** The hours a job takes: its own, shared out between the one doing it and trained helpers where the rules say so. */
export function jobHours(job) {
  const sharers = job.shared ? 1 + (job.helpers ?? []).filter(h => (job.trained ?? []).includes(h)).length : 1;
  return Math.max(0.25, Math.round((job.hours / sharers) * 100) / 100);
}

/**
 * Pack a job into the first hours everyone in it has free, from a day on.
 * @returns {{alloc: Record<number, number>, end: number}} hours on each day, and the day its check falls due
 */
export function allocate(state, crew, hours, from, { cap = 8, except = "" } = {}) {
  const alloc = {};
  let left = hours, day = from, end = from;
  for ( let guard = 0; (left > 0.001) && (guard < 2000); guard++, day++ ) {
    const free = Math.min(...crew.map(who => cap - loadOn(state, who, day, { except })));
    if ( free <= 0.001 ) continue;
    const take = Math.min(free, left);
    alloc[day] = Math.round(take * 100) / 100; left -= take; end = day;
  }
  return { alloc, end };
}

/**
 * Whether each check of a job is made, once all its rolls are in.
 * @param {object} job             { dc, checks }
 * @param {number[]} main          The totals of the one doing the work, one for each check
 * @param {number[][]} helpers     Each helper's totals
 * @returns {{made: boolean[], aid: number[]}}
 */
export function judge(job, main = [], helpers = []) {
  const made = [], aid = [];
  for ( let i = 0; i < (job.checks ?? 1); i++ ) {
    const plus = SAGA.downtime.aid.bonus * helpers.filter(h => (h?.[i] ?? -99) >= SAGA.downtime.aid.dc).length;
    aid.push(plus); made.push(((main[i] ?? -99) + plus) >= job.dc);
  }
  return { made, aid };
}

/** Whether a roll is in for a job. */
export const locked = job => Object.keys(job.rolls ?? {}).length > 0;

/** Whether a character has the hours free to work a job's days from today on, as they stand. */
export function hasRoom(state, job, who, cap = 8) {
  return Object.entries(job.alloc ?? {}).every(([d, h]) => (Number(d) < state.day) || ((loadOn(state, who, Number(d)) + h) <= cap + 0.001));
}

/** The state with a job added, packed into free hours. A job with no check ("checks: 0") only takes up the time. */
export function withJob(state, job, { cap = 8 } = {}) {
  const next = { helpers: [], trained: [], rolls: {}, checks: 1, ...job };
  Object.assign(next, allocate(state, crewOf(next), jobHours(next), Math.max(state.day, job.from ?? state.day), { cap }));
  return { ...state, jobs: [...(state.jobs ?? []), next] };
}

/**
 * The state with a helper joined to a job, or taken off it. Anyone may join at any time, work under way included;
 * the only one who cannot leave is a helper whose roll is in. What is left of the job is packed again around
 * everyone in it, from today on: the days already worked stay as they were. Once a roll is in the days are fixed,
 * and whoever joins simply works the same ones.
 */
export function withHelper(state, id, helper, { join = true, trained = false, cap = 8 } = {}) {
  const job = (state.jobs ?? []).find(j => j.id === id);
  if ( !job || (helper === job.actor) || (join === (job.helpers ?? []).includes(helper)) ) return state;
  if ( !join && job.rolls?.[helper] ) return state;
  if ( join && locked(job) && !hasRoom(state, job, helper, cap) ) return state;
  const next = { ...job, helpers: join ? [...(job.helpers ?? []), helper] : job.helpers.filter(h => h !== helper),
    trained: join ? [...new Set([...(job.trained ?? []), ...(trained ? [helper] : [])])] : (job.trained ?? []).filter(h => h !== helper) };
  if ( !locked(job) ) {
    const past = Object.fromEntries(Object.entries(job.alloc ?? {}).filter(([d]) => Number(d) < state.day));
    const worked = Object.values(past).reduce((sum, h) => sum + h, 0), share = Math.min(1, worked / Math.max(0.01, jobHours(job)));
    const left = Math.round(jobHours(next) * (1 - share) * 100) / 100;
    const packed = (left > 0) ? allocate(state, crewOf(next), left, state.day, { cap, except: id }) : { alloc: {}, end: job.end };
    Object.assign(next, { alloc: { ...past, ...packed.alloc }, end: packed.end });
  }
  return { ...state, jobs: state.jobs.map(j => (j.id === id) ? next : j) };
}

/* -------------------------------------------- */
/*  The state                                   */
/* -------------------------------------------- */

export const downtimeOn = () => { try { return !!game.settings.get(ID, "downtime"); } catch { return false; } };
export const stateNow = () => foundry.utils.deepClone(game.settings.get(ID, "downtimeState") ?? blank());
const cap = () => SAGA.downtime.hours;

/** One change at a time: what players ask for arrives while another change is still being written. */
let queue = Promise.resolve();
function change(fn) {
  queue = queue.then(async () => {
    const state = stateNow(), next = await fn(state);
    if ( next ) await game.settings.set(ID, "downtimeState", next);
  }).catch(err => console.error("saga-edition | downtime", err));
  return queue;
}

/** The job a thing is on, if it is on the calendar: a step of a work order, or a project. */
export function jobsFor(ref) {
  if ( !downtimeOn() ) return [];
  return (game.settings.get(ID, "downtimeState")?.jobs ?? []).filter(j => (j.ref?.actor === ref.actor) && (ref.project ? (j.ref.project === ref.project) : ((j.ref.item === ref.item) && (j.ref.step === ref.step))));
}

/** Put work on the calendar. */
export function schedule(job) {
  return relay("downtime", { action: "add", job: { id: foundry.utils.randomID(), ...job } });
}
export const unschedule = id => relay("downtime", { action: "cancel", id });

/* -------------------------------------------- */
/*  Rolling                                     */
/* -------------------------------------------- */

const skillOf = (actor, job) => actor?.system?.skills?.[job.skill || "mechanics"] ?? { total: 0, trained: false };

/** Several checks at once (an afternoon of building): each hour its own die, or 10 taken on each. */
async function rollMany(actor, job, { aid = false } = {}) {
  const mod = skillOf(actor, job).total ?? 0, n = job.checks;
  const how = (aid || !job.take10) ? "roll" : await foundry.applications.api.DialogV2.wait({ window: { title: job.label, icon: "fa-solid fa-dice-d20" }, classes: ["saga", "saga-roll-window"], position: { width: 420 }, rejectClose: false,
    content: `<div class="saga-roll-dialog"><p>${escape(D("manyHint", { n, dc: job.dc }))}</p></div>`,
    buttons: [{ action: "roll", label: D("rollEach"), icon: "fa-solid fa-dice-d20", default: true }, { action: "take10", label: D("take10Each"), icon: "fa-solid fa-hand" }] });
  if ( !how ) return null;
  if ( how === "take10" ) {
    const message = await foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }),
      content: `<p>${escape(D("took10", { label: job.label, n, total: mod + 10 }))}</p>` });
    return { totals: Array(n).fill(mod + 10), messages: [message.id] };
  }
  // Each hour is a roll of its own, with its own card: a Force Point or a reroll can go on any of them before the day ends.
  const { promptCheck } = await import("./rolls.mjs");
  const key = job.skill || "mechanics", skill = skillOf(actor, job), dc = aid ? SAGA.downtime.aid.dc : null, totals = [], messages = [];
  for ( let i = 0; i < n; i++ ) {
    const message = await promptCheck(actor, { mod, fast: true, flavor: D(aid ? "hourAid" : "hourOf", { label: job.label, i: i + 1, n }), targets: [`skill.${key}`, "skill.all"], untrained: !skill.trained,
      use: { resolve: () => ({ ...(dc ? { dc: { value: dc, label: D("against", { dc }) } } : {}), notes: [aid ? D("aidNote", { bonus: SAGA.downtime.aid.bonus }) : D("mainNote", { dc: job.dc })] }) } });
    if ( !message ) break;
    totals.push(message.flags?.[ID]?.roll?.total ?? message.rolls?.[0]?.total ?? 0); messages.push(message.id);
  }
  if ( totals.length < n ) return null;
  return { totals, messages };
}

/**
 * What falls on each day besides the day's work: { day: [{ label, kind }] }. Pure: it is given what there is.
 * @param {object[]} o.countdowns  { label, end } in seconds of the world's clock
 * @param {object[]} o.licences    { label, at } a licence on its way
 * @param {object[]} o.visits      { label, time } an arrival at a world
 */
export function datedMarks({ jobs = [], countdowns = [], licences = [], visits = [] } = {}) {
  const on = seconds => Math.floor(Math.max(0, Number(seconds) || 0) / 86400) + 1, out = {};
  const put = (day, label, kind) => { if ( label ) (out[day] ??= []).push({ label, kind }); };
  // What is still to come first: a day's cell has room for two.
  for ( const c of countdowns ) put(on(c.end), c.label, "countdown");
  for ( const j of jobs ) put(j.end, j.label, "job");
  for ( const l of licences ) put(on(l.at), l.label, "licence");
  for ( const v of visits ) put(on(v.time), v.label, "visit");
  return out;
}

/** Make a character's roll for a job, and have it written down. The skill is the job's own: Mechanics unless it says another. */
export async function rollFor(job, who) {
  const actor = await fromUuid(who);
  if ( !actor?.isOwner || job.rolls?.[who] || !(job.checks > 0) ) return;
  const aid = who !== job.actor;
  let made;
  // A Force regimen: its own check, made by whoever performs it, as from the sheet.
  if ( job.kind === "regimen" ) {
    const item = actor.items.get(job.ref?.item), message = item ? await (await import("./force.mjs")).rollRegimen(actor, item) : null;
    if ( !message ) return;
    made = { totals: [message.flags?.[ID]?.roll?.total ?? message.rolls?.[0]?.total ?? 0], messages: [message.id] };
  }
  else if ( job.checks > 1 ) made = await rollMany(actor, job, { aid });
  else {
    const { promptCheck } = await import("./rolls.mjs");
    const key = job.skill || "mechanics", skill = skillOf(actor, job), dc = aid ? SAGA.downtime.aid.dc : null;
    const message = await promptCheck(actor, { mod: skill.total ?? 0, flavor: aid ? D("aiding", { label: job.label, name: job.actorName }) : job.label, targets: [`skill.${key}`, "skill.all"], untrained: !skill.trained,
      use: { take10: aid ? false : (job.take10 !== false), take20: aid ? false : !!job.take20,
        resolve: () => ({ ...(dc ? { dc: { value: dc, label: D("against", { dc }) } } : {}), notes: [aid ? D("aidNote", { bonus: SAGA.downtime.aid.bonus }) : D("mainNote", { dc: job.dc })] }) } });
    if ( !message ) return;
    made = { totals: [message.flags?.[ID]?.roll?.total ?? message.rolls?.[0]?.total ?? 0], messages: [message.id] };
  }
  if ( made ) await relay("downtime", { action: "roll", id: job.id, who, totals: made.totals, messages: made.messages });
}

/** What a roll came to in the end: a single check may have had a Force Point or a reroll put on its card since. */
async function finalTotals(job, who) {
  const stored = job.rolls?.[who];
  if ( !stored ) return null;
  // A card for each total: each is read again, for what was put on it since. (10 taken on each has one card for all.)
  const actor = await fromUuid(who);
  if ( !actor || ((stored.messages ?? []).length !== stored.totals.length) ) return stored.totals;
  const { afterCard } = await import("./upgrades.mjs");
  return stored.totals.map((total, i) => { const message = game.messages.get(stored.messages[i]); return message?.flags?.[ID]?.roll ? afterCard(message, actor) : total; });
}

/* -------------------------------------------- */
/*  The GM moves the calendar on                */
/* -------------------------------------------- */

/** Carry a job out, now that it is known how its checks went. */
async function carryOut(job, made, totals = [], aid = []) {
  if ( job.kind === "custom" ) return (job.checks > 0) ? D(made.every(Boolean) ? "made" : "failed") : D("spent");
  // A Force regimen: its hours are over, and what its Use the Force check came to gives its band for the next day.
  if ( job.kind === "regimen" ) {
    const actor = await fromUuid(job.actor), item = actor?.items.get(job.ref?.item);
    if ( !item ) return D("gone");
    await (await import("./force.mjs")).applyRegimen(actor, item, totals[0] ?? 0);
    return D("regimenDone");
  }
  return D("gone");
}

/** The day ends: everything due is rolled out and done, and the next day begins. */
export async function advance() {
  if ( !game.user.isGM ) return;
  await queue;
  const state = stateNow(), day = state.day;
  const due = state.jobs.filter(j => j.end <= day);
  const lines = [];
  for ( const job of due ) {
    // Whoever has not rolled is rolled for.
    const rolled = [];
    for ( const who of crewOf(job) ) {
      let totals = await finalTotals(job, who);
      if ( !totals && !(job.checks > 0) ) totals = [];
      if ( !totals ) { const actor = await fromUuid(who), item = (job.kind === "regimen") ? actor?.items.get(job.ref?.item) : null, mod = item ? (await import("./force.mjs")).regimenMod(actor, item) : (skillOf(actor, job).total ?? 0); const roll = await new foundry.dice.Roll(`${job.checks}d20`).evaluate(); totals = roll.dice[0].results.map(r => r.result + mod); rolled.push(actor?.name ?? "?"); }
      job.rolls[who] = { ...(job.rolls[who] ?? {}), totals };
    }
    const { made, aid } = judge(job, job.rolls[job.actor].totals, (job.helpers ?? []).map(h => job.rolls[h].totals));
    let outcome;
    try { outcome = await carryOut(job, made, job.rolls[job.actor].totals, aid); } catch (err) { console.error(err); outcome = D("notDone"); }
    lines.push({ who: job.actorName, label: job.label, dc: job.dc, checks: job.checks ?? 1, totals: job.rolls[job.actor].totals, aid, made, outcome, rolledFor: rolled,
      helpers: (job.helpers ?? []).map(h => ({ name: job.names?.[h] ?? "", totals: job.rolls[h].totals })) });
  }
  const next = stateNow();
  next.jobs = next.jobs.filter(j => !due.some(d => d.id === j.id));
  next.log = [{ day, lines }, ...(next.log ?? [])].slice(0, 20);
  next.day = day + 1;
  const over = next.period && (next.day > next.period.to);
  const label = next.period?.label ?? "";
  if ( over ) next.period = null;
  await game.settings.set(ID, "downtimeState", next);
  // A day is long enough for whatever stores energy to fill up again.
  try { const { rechargeStores } = await import("./running.mjs"); await rechargeStores(); } catch (err) { console.error(err); }
  const row = l => `<li><strong>${escape(l.who)}</strong>: ${escape(l.label)}${l.checks ? ` – ${escape(l.totals.map((t, i) => `${t}${l.aid[i] ? `+${l.aid[i]}` : ""}`).join(", "))}${l.dc > 0 ? ` ${escape(D("against", { dc: l.dc }))}` : ""}` : ""}. <em>${escape(l.outcome)}</em>
    ${l.helpers.length ? `<br><small>${escape(D("helpedBy", { names: l.helpers.map(h => `${h.name} (${h.totals.join(", ")})`).join("; ") }))}</small>` : ""}${l.rolledFor.length ? `<br><small>${escape(D("rolledFor", { names: l.rolledFor.join(", ") }))}</small>` : ""}</li>`;
  await foundry.documents.ChatMessage.implementation.create({ content: `<div class="saga-receipt"><p class="head"><i class="fa-solid fa-calendar-day" inert></i> <strong>${escape(D("dayEnds", { day: dayWord(day, true) }))}</strong></p>
    ${lines.length ? `<ul class="downtime-lines">${lines.map(row).join("")}</ul>` : `<p>${escape(D("quiet"))}</p>`}${over ? `<p class="foot">${escape(D("periodOver", { label }))}</p>` : ""}</div>` });
  return lines;
}

/**
 * The calendar's day is the clock's: the next day is the clock moved to the next morning, with the party's night of rest;
 * the clock past midnight ends the day before (clock.mjs, calendarCatchUp).
 */
export async function nextDay() {
  const { toNextMorning, calendarCatchUp } = await import("./clock.mjs"), T = await import("./time.mjs");
  await T.passTime(toNextMorning(), T.party());
  return calendarCatchUp();
}

/** Line the calendar up with the clock's day: its work, period and log move with it. */
export async function alignTo(day) {
  const s = stateNow(), off = day - s.day;
  if ( !off || !game.user.isGM ) return;
  s.day = day;
  for ( const j of s.jobs ?? [] ) {
    j.alloc = Object.fromEntries(Object.entries(j.alloc ?? {}).map(([d, h]) => [Number(d) + off, h]));
    if ( Number.isFinite(j.end) ) j.end += off;
  }
  if ( s.period ) s.period = { ...s.period, from: s.period.from + off, to: s.period.to + off };
  s.log = (s.log ?? []).map(l => ({ ...l, day: l.day + off }));
  await game.settings.set(ID, "downtimeState", s);
}

/** Move on, a day at a time, until something was due, or the period is over. */
export async function advanceToNext() {
  for ( let i = 0; i < 400; i++ ) {
    const before = stateNow();
    await nextDay();
    const now = stateNow(), due = before.jobs.some(j => !now.jobs.some(k => k.id === j.id));
    if ( due || (!now.jobs.length && !now.period) ) break;
  }
}

/* -------------------------------------------- */
/*  The window                                  */
/* -------------------------------------------- */

class Downtime extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = { id: "saga-downtime", classes: ["saga", "saga-calendar-window"], tag: "div", window: { icon: "fa-solid fa-calendar-days", resizable: true }, position: { width: 960, height: 760 } };

  get title() { return D("title"); }

  /** The month page is up, in place of the days of work; and how many months from today's it has been turned. */
  month = false;
  monthOff = 0;

  /** @override */
  async _renderHTML() {
    const state = stateNow(), day = state.day, gm = game.user.isGM;
    const nameOf = (job, who) => (who === job.actor) ? job.actorName : (job.names?.[who] ?? "?");
    const hoursWord = h => (h >= 1) ? D("hours", { h: Math.round(h * 100) / 100 }) : D("minutes", { m: Math.round(h * 60) });
    const skillWord = job => game.i18n.localize(`SAGA.Skill.${job.skill || "mechanics"}`);
    // Whose rows are shown: everyone with something on it, a player's own characters, and for the GM the players'.
    const shown = new Map();
    for ( const j of state.jobs ) for ( const who of crewOf(j) ) shown.set(who, nameOf(j, who));
    const mine = game.actors.filter(a => (a.type === "character") && (gm ? (a.hasPlayerOwner || shown.has(a.uuid)) : a.isOwner));
    for ( const actor of mine ) if ( !shown.has(actor.uuid) ) shown.set(actor.uuid, actor.name);

    /* The grid: a row for each character, a column for each day, and in each square what they are busy with. */
    const last = Math.max(day + 6, ...state.jobs.map(j => j.end), state.period?.to ?? 0), days = Array.from({ length: Math.min(14, last - day + 1) }, (x, i) => day + i);
    const inPeriod = d => state.period && (d >= state.period.from) && (d <= state.period.to);
    const chip = (job, who, d) => { const checks = (job.end === d) && (job.checks > 0), help = who !== job.actor;
      return `<span class="chip${checks ? " due" : ""}${help ? " help" : ""}" data-tooltip="${escape([job.label, hoursWord(job.alloc[d]), checks ? D((job.dc > 0) ? "chipDue" : "chipCheck", { dc: job.dc }) : "", help ? D("helper") : ""].filter(Boolean).join(" – "))}">${checks ? '<i class="fa-solid fa-dice-d20" inert></i>' : ""}<span>${escape(job.label)}</span><b>${Math.round(job.alloc[d] * 10) / 10}h</b></span>`; };
    // With dates: each day by its date, the day of the week over it where it has a name; today's corner has the year too.
    const cal = calendar(), dated = d => cal.on ? dateOf(d, cal) : null;
    const stamp = d => cal.on ? dateWords(dated(d), cal) : String(d), over = d => cal.on ? (cal.weekdays[dated(d).weekday - 1] ?? "") : D("dayShort");
    const grid = `<div class="cal-grid"><table><thead><tr><th class="who"></th>${days.map(d => `<th class="${d === day ? "today" : ""}${inPeriod(d) ? " period" : ""}"><small>${escape((d === day) ? D("today") : over(d))}</small><b>${escape(stamp(d))}</b></th>`).join("")}</tr></thead><tbody>
      ${[...shown].map(([who, name]) => `<tr><th class="who">${escape(name)}</th>${days.map(d => { const h = loadOn(state, who, d), jobs = state.jobs.filter(j => crewOf(j).includes(who) && j.alloc?.[d]);
        return `<td class="${d === day ? "today" : ""}${inPeriod(d) ? " period" : ""}${h >= cap() ? " full" : ""}">${jobs.map(j => chip(j, who, d)).join("")}${h ? `<em data-tooltip="${escape(D("load", { h: Math.round(h * 100) / 100, cap: cap() }))}"><i style="width:${Math.min(100, Math.round(100 * h / cap()))}%"></i></em>` : ""}</td>`; }).join("")}</tr>`).join("") || `<tr><td colspan="${days.length + 1}" class="none">${escape(D("nobody"))}</td></tr>`}</tbody></table></div>`;

    /* A job, with who is in it and what each still has to do. */
    const card = job => {
      const dueNow = job.end <= day, checks = job.checks > 0, owner = fromUuidSync(job.actor)?.isOwner;
      const crew = crewOf(job).map(who => {
        const rolled = !!job.rolls?.[who], actor = fromUuidSync(who), can = checks && dueNow && !rolled && !!actor?.isOwner, help = who !== job.actor;
        const status = rolled ? `<span class="in" data-tooltip="${escape(D("lockedTip"))}"><i class="fa-solid fa-lock" inert></i> ${escape(job.rolls[who].totals.join(", "))}</span>`
          : can ? `<button type="button" class="go" data-roll="${job.id}" data-who="${escape(who)}"><i class="fa-solid fa-dice-d20" inert></i> ${escape(D(help ? "rollAid" : "roll"))}</button>`
          : `<span class="wait">${escape(!checks ? D("noCheck") : D(dueNow ? "toRoll" : "notYet", { day: dayWord(job.end) }))}</span>`;
        return `<li><span class="who">${escape(nameOf(job, who))}${help ? ` <small>${escape(D("helper"))}</small>` : ""}</span>${status}
          ${help && !rolled && (actor?.isOwner || gm) ? `<a class="x" data-leave="${job.id}" data-who="${escape(who)}" data-tooltip="${escape(D("leave"))}"><i class="fa-solid fa-xmark" inert></i></a>` : '<span class="x"></span>'}</li>`;
      }).join("");
      const canHelp = mine.filter(a => a.isOwner && !crewOf(job).includes(a.uuid));
      const facts = [job.actorName, checks ? ((job.dc > 0) ? D("factCheck", { skill: skillWord(job), dc: job.dc }) : skillWord(job)) : D("noCheck"), hoursWord(jobHours(job)), (job.checks > 1) ? D("checks", { n: job.checks }) : "", job.shared ? D("shared") : ""].filter(Boolean);
      return `<article class="job${dueNow ? " due" : ""}"><header><h4>${escape(job.label)}</h4><span class="when">${escape(D(dueNow ? "dueToday" : "dueDay", { day: dayWord(job.end) }))}</span>
          ${(owner || gm) && (!locked(job) || gm) ? `<a class="x" data-cancel="${job.id}" data-tooltip="${escape(D("cancel"))}"><i class="fa-solid fa-trash" inert></i></a>` : ""}</header>
        <p class="facts">${facts.map(escape).join(" · ")}</p>
        <ul class="crew">${crew}</ul>
        ${canHelp.length ? `<div class="join"><select data-helper="${job.id}" aria-label="${escape(D("join"))}">${canHelp.map(a => `<option value="${a.uuid}">${escape(a.name)}</option>`).join("")}</select>
          <button type="button" data-join="${job.id}"><i class="fa-solid fa-handshake-angle" inert></i> ${escape(D("join"))}</button></div>` : ""}</article>`;
    };
    const due = state.jobs.filter(j => j.end <= day), ahead = state.jobs.filter(j => j.end > day).sort((a, b) => a.end - b.end);

    /* What can be put on it: anything at all. */
    const adders = mine.filter(a => a.isOwner).map(actor => {
      const rows = [];
      return `<div class="adder"><header><strong>${escape(actor.name)}</strong><a data-sheet="${actor.id}" data-tooltip="${escape(D("sheetTip"))}"><i class="fa-solid fa-screwdriver-wrench" inert></i></a></header>
        <button type="button" class="activity" data-activity="${actor.id}"><i class="fa-solid fa-calendar-plus" inert></i> ${escape(D("activity"))}</button>
        ${rows.length ? `<ul>${rows.join("")}</ul>` : ""}</div>`;
    });
    // The month as a page: seven days to a row, today marked, the period's days, and what ends on each day.
    const monthHTML = () => {
      const pg = monthPage(day, cal, this.monthOff), cells = [];
      const galaxy = game.settings.get(ID, "galaxy") ?? {}, mine = game.actors.filter(a => a.isOwner);
      const marks = datedMarks({ jobs: state.jobs,
        countdowns: (game.settings.get(ID, "countdowns") ?? []).filter(c => gm || c.shown),
        licences: mine.flatMap(a => a.items.filter(i => i.flags?.[ID]?.licenceDue).map(i => ({ label: D("markLicence", { item: i.name }), at: i.flags[ID].licenceDue.at }))),
        visits: (galaxy.visits ?? []).map(v => ({ label: (galaxy.worlds ?? []).find(w => w.id === v.world)?.name ?? "", time: v.time })) });
      for ( let i = 0; i < pg.lead; i++ ) cells.push(`<td class="out"></td>`);
      for ( let i = 0; i < pg.length; i++ ) {
        const d = pg.first + i, ends = marks[d] ?? [];
        cells.push(`<td class="${[(d === day) ? "today" : "", (d < day) ? "past" : "", inPeriod(d) ? "period" : ""].filter(Boolean).join(" ")}"><b>${i + 1}</b>${ends.slice(0, 2).map(j => `<small class="${j.kind}" data-tooltip="${escape(j.label)}">${escape(j.label)}</small>`).join("")}${(ends.length > 2) ? `<small class="more" data-tooltip="${escape(ends.slice(2).map(j => j.label).join(", "))}">+${ends.length - 2}</small>` : ""}</td>`);
      }
      while ( cells.length % 7 ) cells.push(`<td class="out"></td>`);
      const rows = []; for ( let i = 0; i < cells.length; i += 7 ) rows.push(`<tr>${cells.slice(i, i + 7).join("")}</tr>`);
      const C = (key, data) => data ? game.i18n.format(`SAGA.Calendar.${key}`, data) : game.i18n.localize(`SAGA.Calendar.${key}`);
      return `<div class="cal-month"><header><button type="button" data-month="-1" aria-label="${escape(C("earlier"))}" data-tooltip="${escape(C("earlier"))}"><i class="fa-solid fa-chevron-left" inert></i></button>
        <h3>${escape([C("monthOf", { n: pg.month }), C("yearOf", { n: pg.year }), cal.era].filter(Boolean).join(" · "))}</h3>
        <button type="button" data-month="1" aria-label="${escape(C("later"))}" data-tooltip="${escape(C("later"))}"><i class="fa-solid fa-chevron-right" inert></i></button>
        ${this.monthOff ? `<button type="button" class="back" data-month="0">${escape(D("today"))}</button>` : ""}</header>
        <table>${cal.weekdays.some(Boolean) ? `<thead><tr>${cal.weekdays.map(w => `<th>${escape(w)}</th>`).join("")}</tr></thead>` : ""}<tbody>${rows.join("")}</tbody></table></div>`;
    };
    const logged = state.log?.[0];
    return `<div class="saga-cal">
      <header class="cal-top"><div class="day${cal.on ? " dated" : ""}"><small>${escape(cal.on ? (over(day) || D("today")) : D("dayShort"))}</small><b>${escape(stamp(day))}</b>${cal.on ? `<span class="year">${escape([game.i18n.format("SAGA.Calendar.yearOf", { n: dated(day).year }), cal.era].filter(Boolean).join(" "))}</span>` : ""}</div>
        <div class="period">${state.period ? `<strong>${escape(state.period.label)}</strong><span>${escape(D("periodOf", { n: day - state.period.from + 1, of: state.period.to - state.period.from + 1 }))}</span>` : ""}</div>
        ${cal.on ? `<button type="button" class="page" data-page><i class="fa-solid ${this.month ? "fa-bars-progress" : "fa-calendar-days"}" inert></i> ${escape(D(this.month ? "pageWork" : "pageMonth"))}</button>` : ""}
        ${gm ? `<div class="tools">
          <button type="button" data-period data-tooltip="${escape(D("periodTip"))}"><i class="fa-solid fa-flag" inert></i> ${escape(D(state.period ? "periodEnd" : "periodOpen"))}</button>
          <button type="button" data-skip data-tooltip="${escape(D("skipTip"))}"><i class="fa-solid fa-forward-fast" inert></i> ${escape(D("skip"))}</button>
          <button type="button" class="primary" data-next data-tooltip="${escape(D("nextTip"))}"><i class="fa-solid fa-forward-step" inert></i> ${escape(D("next"))}</button></div>` : ""}</header>
      ${(cal.on && this.month) ? monthHTML() : grid}
      <div class="cal-body">
        <div class="cal-main">
          <section><h3>${escape(D("dueHead"))}</h3>${due.map(card).join("") || `<p class="none">${escape(D("dueNone"))}</p>`}</section>
          ${ahead.length ? `<section><h3>${escape(D("aheadHead"))}</h3>${ahead.map(card).join("")}</section>` : ""}
          ${logged?.lines?.length ? `<section class="log"><h3>${escape(D("logHead", { day: dayWord(logged.day, true) }))}</h3><ul>${logged.lines.map(l => `<li><strong>${escape(l.who)}</strong> ${escape(l.label)} <em>${escape(l.outcome)}</em></li>`).join("")}</ul></section>` : ""}
        </div>
        <aside class="cal-add"><h3>${escape(D("addHead"))}</h3>${adders.join("") || `<p class="none">${escape(D("noCharacter"))}</p>`}</aside>
      </div></div>`;
  }

  /** @override */
  _replaceHTML(result, content) {
    content.innerHTML = result;
    // One listener, on whatever element holds the content now: the window may have been closed and opened again.
    content.onclick = this.#onClick;
  }

  #onClick = async event => {
    const at = sel => event.target.closest(sel);
    const job = id => stateNow().jobs.find(j => j.id === id);
    if ( at("[data-roll]") ) { const b = at("[data-roll]"); b.disabled = true; const j = job(b.dataset.roll); return j ? rollFor(j, b.dataset.who) : null; }
    if ( at("[data-join]") ) {
      const id = at("[data-join]").dataset.join, who = this.element.querySelector(`[data-helper="${id}"]`)?.value, actor = who ? fromUuidSync(who) : null, j = job(id);
      if ( actor && j && locked(j) && !hasRoom(stateNow(), j, who, cap()) ) return ui.notifications.warn(D("noHours", { name: actor.name }));
      if ( actor && j ) return relay("downtime", { action: "join", id, helper: who, name: actor.name, trained: !!actor.system.skills?.[j.skill || "mechanics"]?.trained });
    }
    if ( at("[data-page]") ) { this.month = !this.month; this.monthOff = 0; return this.render(); }
    if ( at("[data-month]") ) { const by = Number(at("[data-month]").dataset.month); this.monthOff = by ? this.monthOff + by : 0; return this.render(); }
    if ( at("[data-activity]") ) return addActivity(game.actors.get(at("[data-activity]").dataset.activity));
    if ( at("[data-sheet]") ) { const sheet = game.actors.get(at("[data-sheet]").dataset.sheet)?.sheet; await sheet?.render({ force: true }); try { sheet?.changeTab("crafting", "primary"); } catch { /* the sheet opens where it was */ } return; }
    if ( at("[data-leave]") ) return relay("downtime", { action: "leave", id: at("[data-leave]").dataset.leave, helper: at("[data-leave]").dataset.who });
    if ( at("[data-cancel]") ) return relay("downtime", { action: "cancel", id: at("[data-cancel]").dataset.cancel, force: game.user.isGM });
    if ( !game.user.isGM ) return;
    if ( at("[data-next]") ) { at("[data-next]").disabled = true; return nextDay(); }
    if ( at("[data-skip]") ) { at("[data-skip]").disabled = true; return advanceToNext(); }
    if ( at("[data-period]") ) return stateNow().period ? change(s => ({ ...s, period: null })) : openPeriod();
  };
}

/**
 * Put anything at all on the calendar: what it is, the hours it takes each day and for how many days, and whether
 * it ends in a check (of any skill) each day, once at the end, or not at all. It takes up the time and says how
 * the check went; what comes of it is for the table.
 */
export async function addActivity(actor) {
  if ( !actor?.isOwner ) return;
  const skills = Object.keys(SAGA.skills).map(key => [key, game.i18n.localize(`SAGA.Skill.${key}`)]).sort((a, b) => a[1].localeCompare(b[1]));
  const regimens = (actor.itemTypes?.forceRegimen ?? []).slice().sort((a, b) => a.name.localeCompare(b.name));
  const picked = await foundry.applications.api.DialogV2.prompt({ window: { title: D("activityTitle", { name: actor.name }), icon: "fa-solid fa-calendar-plus" }, classes: ["saga", "saga-roll-window"], position: { width: 460 }, rejectClose: false,
    content: `<div class="saga-roll-dialog">
      ${regimens.length ? `<div class="form-group"><label>${escape(D("actRegimen"))}</label><div class="form-fields"><select name="regimen"><option value="">${escape(D("actRegimenNone"))}</option>${regimens.map(r => `<option value="${r.id}">${escape(r.name)}${r.system.time ? ` (${escape(r.system.time)})` : ""}</option>`).join("")}</select></div></div>` : ""}
      <div class="form-group"><label>${escape(D("actWhat"))}</label><div class="form-fields"><input type="text" name="label" placeholder="${escape(D("actWhatHint"))}" autofocus></div></div>
      <div class="form-group"><label>${escape(D("actHours"))}</label><div class="form-fields"><input type="number" name="hours" min="0.25" max="${cap()}" step="0.25" value="${cap()}"></div></div>
      <div class="form-group"><label>${escape(D("actDays"))}</label><div class="form-fields"><input type="number" name="days" min="1" step="1" value="1"></div></div>
      <div class="form-group"><label>${escape(D("actCheck"))}</label><div class="form-fields"><select name="check"><option value="none">${escape(D("actNone"))}</option><option value="each">${escape(D("actEach"))}</option><option value="end">${escape(D("actEnd"))}</option></select></div></div>
      <div class="form-group"><label>${escape(D("actSkill"))}</label><div class="form-fields"><select name="skill">${skills.map(([key, label]) => `<option value="${key}">${escape(label)}</option>`).join("")}</select>
        <input type="number" name="dc" min="1" step="1" value="15" aria-label="DC" data-tooltip="DC"></div></div></div>`,
    ok: { label: D("activity"), callback: (ev, button) => new foundry.applications.ux.FormDataExtended(button.form).object } });
  // A Force regimen the character knows: its own hours, and its check when they are over.
  const regimen = picked?.regimen ? actor.items.get(picked.regimen) : null;
  if ( regimen ) return schedule({ kind: "regimen", actor: actor.uuid, ref: { actor: actor.uuid, item: regimen.id }, label: regimen.name, hours: Math.min(cap(), SAGA.downtime.regimenHours[regimen.system.time] ?? Math.max(0.25, Number(picked.hours) || 1)), from: stateNow().day, checks: 1, dc: 0, skill: "useTheForce", take10: false, take20: false, shared: false });
  const label = String(picked?.label ?? "").trim();
  if ( !picked || !label ) return picked ? ui.notifications.warn(D("actNeedsName")) : null;
  const hours = Math.min(cap(), Math.max(0.25, Number(picked.hours) || cap())), days = Math.max(1, Math.floor(Number(picked.days) || 1)), from = stateNow().day;
  for ( let i = 0; i < days; i++ ) {
    const checked = (picked.check === "each") || ((picked.check === "end") && (i === days - 1));
    await schedule({ kind: "custom", actor: actor.uuid, ref: { actor: actor.uuid }, label, hours, from: from + i, checks: checked ? 1 : 0,
      dc: checked ? Math.max(1, Math.floor(Number(picked.dc) || 15)) : 0, skill: picked.skill, take10: true, take20: false, shared: false });
  }
}

/** The GM names a stretch of days: typed, or a hyperspace jump of 1d6 days times the ship's hyperdrive multiplier. */
async function openPeriod() {
  const picked = await foundry.applications.api.DialogV2.wait({ window: { title: D("periodOpen"), icon: "fa-solid fa-flag" }, classes: ["saga", "saga-roll-window"], position: { width: 460 }, rejectClose: false,
    content: `<div class="saga-roll-dialog">
      <div class="form-group"><label>${escape(D("periodLabel"))}</label><div class="form-fields"><input type="text" name="label" placeholder="${escape(D("periodLabelHint"))}"></div></div>
      <div class="form-group"><label>${escape(D("periodDays"))}</label><div class="form-fields"><input type="number" name="days" min="1" step="1" value="1"></div></div>
      <div class="form-group"><label>${escape(D("hyperdrive"))}</label><div class="form-fields"><input type="number" name="multiplier" min="0.25" step="0.25" value="1"></div></div></div>`,
    buttons: [{ action: "days", label: D("periodByDays"), icon: "fa-solid fa-flag", default: true, callback: (ev, button) => ({ how: "days", ...new foundry.applications.ux.FormDataExtended(button.form).object }) },
      { action: "jump", label: D("periodByJump"), icon: "fa-solid fa-rocket", callback: (ev, button) => ({ how: "jump", ...new foundry.applications.ux.FormDataExtended(button.form).object }) }] });
  if ( !picked?.how ) return;
  let days = Math.max(1, Math.floor(Number(picked.days) || 1)), label = String(picked.label ?? "").trim();
  if ( picked.how === "jump" ) {
    const times = Math.max(0.25, Number(picked.multiplier) || 1), roll = await new foundry.dice.Roll(SAGA.downtime.jump).evaluate();
    days = Math.max(1, Math.ceil(roll.total * times));
    label ||= D("jumpLabel");
    await roll.toMessage({ flavor: escape(D("jumpCard", { roll: roll.total, times, days })) });
  }
  return change(s => ({ ...s, period: { label: label || D("periodPlain"), from: s.day, to: s.day + days - 1 } }));
}

let app = null;
export function openDowntime() {
  if ( !downtimeOn() ) return ui.notifications.warn(D("off"));
  app ??= new Downtime();
  app.render({ force: true });
  return app;
}

/* -------------------------------------------- */

/**
 * A jump through hyperspace was plotted for the party's ship (the jump's own card, galaxy.mjs): the days it takes are a
 * period on the calendar from today. (The active GM's client.)
 */
async function jumpPeriod(message) {
  const g = message.flags?.[ID]?.galaxy, uuid = message.flags?.[ID]?.jumped;
  if ( (g?.kind !== "jump") || !(g.days > 0) || !uuid || !downtimeOn() || !game.users.activeGM?.isSelf ) return;
  const ship = await fromUuid(uuid);
  if ( !ship ) return;
  let chartShip = "";
  try { chartShip = (await import("./galaxy.mjs")).stateNow().ship ?? ""; } catch ( err ) { chartShip = ""; }
  const { ours } = await import("./jump.mjs"), crewed = (ship.system?.stations ?? []).some(st => st.actor && fromUuidSync(st.actor)?.hasPlayerOwner);
  if ( !ours({ chartShip, ship: ship.uuid, playerOwned: ship.hasPlayerOwner || crewed }) ) return;
  return change(s => ({ ...s, period: periodFor(s.day, g.days, D("jumpLabel")) }));
}

export function registerDowntime() {
  Hooks.on("createChatMessage", message => { jumpPeriod(message); });
  game.settings.register(ID, "downtime", { name: "SAGA.Settings.downtime.name", hint: "SAGA.Settings.downtime.hint", scope: "world", config: true, type: Boolean, default: true, requiresReload: true });
  game.settings.register(ID, "downtimeState", { scope: "world", config: false, type: Object, default: blank(),
    onChange: () => {
      if ( app?.rendered ) app.render();
      // What is on the calendar shows on the sheets it came from.
      for ( const open of foundry.applications.instances.values() ) if ( open.rendered && (open.document?.documentName === "Actor") ) open.render();
    } });

  onRelay("downtime", data => change(async state => {
    const job = state.jobs.find(j => j.id === data.id);
    if ( data.action === "add" ) {
      const actor = await fromUuid(data.job.actor);
      if ( !actor ) return null;
      return withJob(state, { ...data.job, actorName: actor.name, names: {} }, { cap: cap() });
    }
    if ( !job ) return null;
    if ( data.action === "cancel" ) return locked(job) && !data.force ? null : { ...state, jobs: state.jobs.filter(j => j.id !== data.id) };
    if ( data.action === "join" ) { const next = withHelper(state, data.id, data.helper, { join: true, trained: !!data.trained, cap: cap() }); const j = next.jobs.find(x => x.id === data.id); if ( j ) j.names = { ...(j.names ?? {}), [data.helper]: data.name }; return next; }
    if ( data.action === "leave" ) return withHelper(state, data.id, data.helper, { join: false, cap: cap() });
    if ( data.action === "roll" ) {
      // A roll that is in stays as it is.
      if ( job.rolls?.[data.who] || !crewOf(job).includes(data.who) ) return null;
      job.rolls = { ...(job.rolls ?? {}), [data.who]: { totals: data.totals, messages: data.messages ?? [] } };
      return state;
    }
    return null;
  }));

  // A button for it in the system's menu, for a GM with no sheet open.
  addTool("sagaDowntime", { group: "downtime", title: "SAGA.Downtime.title", icon: "saga-art saga-art-calendar", when: downtimeOn, open: () => openDowntime() });
}
