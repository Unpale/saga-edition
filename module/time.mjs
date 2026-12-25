/**
 * Time passing, run by the GM for the whole party at once: to the next morning, or a whole day on. Each moves the world's
 * clock, gives everyone chosen a night's rest (natural healing, the condition track back to normal) and a new day (second
 * winds, everything limited per day, and the daily Force Points of the optional rule). One card says what happened.
 * Players have no button that moves time: several players resting one after the other would each push the clock on.
 */
import { addTool } from "./toolbar.mjs";
import { SAGA } from "./config.mjs";
import { dayWord } from "./calendar.mjs";

const ID = "saga-edition";
const DAY = 86400, HOUR = 3600;
const T = (key, data) => data ? game.i18n.format(`SAGA.Time.${key}`, data) : game.i18n.localize(`SAGA.Time.${key}`);
const escape = text => foundry.utils.escapeHTML(String(text ?? ""));

/** The world's clock in words: "Day 3, 06:00". */
export function clockText(seconds) {
  const day = Math.floor(seconds / DAY) + 1, rest = ((seconds % DAY) + DAY) % DAY;
  const hh = String(Math.floor(rest / HOUR)).padStart(2, "0"), mm = String(Math.floor((rest % HOUR) / 60)).padStart(2, "0");
  return T("clock", { day: dayWord(day, true, true), time: `${hh}:${mm}` });
}

/** Seconds from now to the next morning (SAGA.morningHour), always ahead. */
export function untilMorning(now, hour = SAGA.morningHour ?? 6) {
  const today = Math.floor(now / DAY) * DAY, morning = today + (hour * HOUR);
  return (morning > now) ? morning - now : morning + DAY - now;
}

/** The party: characters a player owns, and the followers they lead. */
export function party() {
  const players = game.actors.filter(a => (a.type === "character") && a.hasPlayerOwner);
  const followers = game.actors.filter(a => a.system?.follower?.leader && !a.system.follower.released && players.some(p => p.uuid === a.system.follower.leader));
  return [...players, ...followers];
}

/**
 * A new day for one creature: second winds, everything per day and per encounter, effects counted in hours, and the daily
 * Force Points of the optional rule. Returns what that rule gave, as words for a card, or "".
 */
export async function newDayFor(actor, { quiet = false } = {}) {
  await actor.update({ "system.secondWind.used": 0, "system.secondWind.spent": false });
  const { onNewDay } = await import("./forcepoints.mjs"), { endSpan, refreshUses } = await import("./effects.mjs");
  const said = await onNewDay(actor, { quiet });
  await endSpan(actor, "day");
  await (await import("./temptation.mjs")).endBorrowed(actor);
  await refreshUses(actor, "day");
  return said ?? "";
}

/** Eight hours of rest for one creature, with no dialog. A persistent condition from injuries is cleared when `clears`. */
export async function restFor(actor, { clears = true } = {}) {
  const { restOutcome } = await import("./recovery.mjs"), s = actor.system, now = game.time.worldTime;
  const sinceLast = (s.lastRest ?? null) === null ? null : now - s.lastRest;
  const out = restOutcome({ hp: s.hp.value, hpMax: s.hp.max, level: s.level, condition: s.condition, persistent: !!s.conditionPersistent, clears, sinceLast,
    double: !!s.rules?.has("doubleNaturalHealing"), living: !s.hasDroidSystems && !(s.rules?.has("repairedOnly") && !s.rules.has("forceRepair")) });
  await actor.update({ "system.hp.value": out.hp, "system.condition": out.condition, "system.conditionPersistent": out.persistent, ...(out.healed ? { "system.lastRest": now } : {}) });
  return out;
}

/** The GM's window: the clock, who rests, and the two ways forward. */
export async function openTime() {
  if ( !game.user.isGM ) return;
  if ( game.combat?.started ) return ui.notifications.warn(T("inCombat"));
  const all = party();
  const chip = (name, label, on = true, small = "") => `<label class="saga-chip"><input type="checkbox" name="${name}"${on ? " checked" : ""}><span>${escape(label)}${small ? ` <small>${escape(small)}</small>` : ""}</span></label>`;
  const hurt = all.filter(a => a.system.conditionPersistent);
  const content = `<div class="saga-roll-dialog">
    <p class="saga-readout">${escape(clockText(game.time.worldTime))}</p>
    ${all.length ? `<h4>${escape(T("who"))}</h4><div class="chips">${all.map(a => chip(`a.${a.id}`, a.name)).join("")}</div>` : `<p class="hint">${escape(T("nobody"))}</p>`}
    ${hurt.length ? `<h4>${escape(T("persistent"))}</h4><div class="chips">${hurt.map(a => chip(`c.${a.id}`, a.name, true, T("clears"))).join("")}</div>` : ""}
  </div>`;
  const got = await foundry.applications.api.DialogV2.wait({ window: { title: T("title"), icon: "fa-solid fa-clock" }, classes: ["saga", "saga-roll-window"], position: { width: 440 }, rejectClose: false, content,
    buttons: [
      { action: "morning", label: T("morning"), icon: "fa-solid fa-sun", default: true, callback: (event, button) => ({ how: "morning", ...new foundry.applications.ux.FormDataExtended(button.form).object }) },
      { action: "day", label: T("day"), icon: "fa-solid fa-forward", callback: (event, button) => ({ how: "day", ...new foundry.applications.ux.FormDataExtended(button.form).object }) }
    ] });
  if ( !got?.how ) return;
  return passTime(got.how, all.filter(a => got[`a.${a.id}`]), new Set(hurt.filter(a => got[`c.${a.id}`]).map(a => a.id)));
}

/** Move the clock on, then a night's rest and a new day for each of them, said on one card. */
export async function passTime(how, actors, clears = new Set()) {
  const delta = (typeof how === "number") ? how : (how === "morning") ? untilMorning(game.time.worldTime) : DAY;
  await game.time.advance(delta);
  const lines = [];
  for ( const actor of actors ) {
    const out = await restFor(actor, { clears: clears.has(actor.id) });
    const force = await newDayFor(actor, { quiet: true });
    lines.push(T(out.persistent ? "lineBlocked" : (out.healed === 1) ? "lineOne" : out.healed ? "line" : "lineNone", { name: actor.name, hp: out.healed }) + (force ? ` ${force}` : ""));
  }
  // A living craft left alone heals by itself: half its Fortitude Defense in a day.
  const { hasRule } = await import("./templates.mjs");
  if ( typeof how !== "number" ) for ( const v of game.actors.filter(a => (a.type === "vehicle") && hasRule(a, "livingCraft") && (a.system.hp.value > 0) && (a.system.hp.value < a.system.hp.max)) ) {
    const healed = Math.min(v.system.hp.max - v.system.hp.value, Math.floor(v.system.defenses.fortitude.total / 2));
    await v.update({ "system.hp.value": v.system.hp.value + healed });
    lines.push(T("lineCraft", { name: v.name, hp: healed }));
  }
  const head = T((how === "day") ? "dayLater" : "toMorning", { clock: clockText(game.time.worldTime) });
  return foundry.documents.ChatMessage.implementation.create({ content: `<div class="saga-effect-card"><p><strong>${escape(head)}</strong></p>${lines.length ? `<ul>${lines.map(l => `<li>${escape(l)}</li>`).join("")}</ul>` : ""}</div>` });
}

/** The button: in the GM Tools menu. */
export function registerTime() {
  addTool("sagaTime", { group: "downtime", title: "SAGA.Time.title", icon: "saga-art saga-art-time", gm: true, open: () => openTime() });
}
