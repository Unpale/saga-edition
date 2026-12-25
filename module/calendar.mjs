/**
 * The date: twelve months and a seven-day week, 368 days to the year, counted from the clock's day.
 *
 *     The world setting "calendar" says what date one day of the clock is (`at`: that day's number, with its year,
 *     month, day and day of the week), how long each month is, and what the months and the days of the week are
 *     called. Every other day's date is counted from there, forward or back. A month with no name is written the way
 *     the news services write it, year:month:day; a day of the week with no name is left out.
 *     Switched off, everything says "Day 14" as before.
 */
const ID = "saga-edition";
const L = (key, data) => data ? game.i18n.format(`SAGA.Calendar.${key}`, data) : game.i18n.localize(`SAGA.Calendar.${key}`);
const escape = text => foundry.utils.escapeHTML(String(text ?? ""));
const whole = (v, min, max, or) => { const n = Math.floor(Number(v)); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : or; };
const mod = (a, b) => ((a % b) + b) % b;

/** The days of a year. */
export const YEAR_DAYS = 368;
/** A calendar nobody has touched: eight months of 31 days and four of 30 make the 368. */
export const BLANK = Object.freeze({ on: true, at: 1, year: 1, era: "", down: false, month: 1, day: 1, weekday: 1,
  lengths: Object.freeze([31, 31, 30, 31, 31, 30, 31, 31, 30, 31, 31, 30]), months: Object.freeze(Array(12).fill("")), weekdays: Object.freeze(Array(7).fill("")) });

/** A stored calendar made whole: every field there and within its bounds. */
export function cleanCalendar(raw = {}) {
  const r = raw ?? {}, text = v => String(v ?? "").trim().slice(0, 40);
  const lengths = BLANK.lengths.map((d, i) => whole(r.lengths?.[i], 1, 99, d));
  const month = whole(r.month, 1, 12, 1);
  return { on: r.on !== false, at: whole(r.at, 1, 1e9, 1), year: whole(r.year, -1e6, 1e6, 1), era: text(r.era), down: !!r.down, month, day: whole(r.day, 1, lengths[month - 1], 1), weekday: whole(r.weekday, 1, 7, 1),
    lengths, months: BLANK.months.map((_, i) => text(r.months?.[i])), weekdays: BLANK.weekdays.map((_, i) => text(r.weekdays?.[i])) };
}

/** The days in a year of this calendar. */
export const yearLength = cal => cal.lengths.reduce((a, b) => a + b, 0);

/**
 * The date of a day of the clock.
 * @param {number} n          the clock's day (1 is its first)
 * @param {object} cal        a clean calendar
 * @returns {{year: number, month: number, day: number, weekday: number}}
 */
export function dateOf(n, cal) {
  const len = yearLength(cal), off = Math.floor(Number(n) || 1) - cal.at;
  const from = cal.lengths.slice(0, cal.month - 1).reduce((a, b) => a + b, 0) + cal.day - 1 + off;
  const years = Math.floor(from / len);
  let rest = from - (years * len), month = 1;
  while ( rest >= cal.lengths[month - 1] ) { rest -= cal.lengths[month - 1]; month++; }
  return { year: cal.year + ((cal.down ? -1 : 1) * years), month, day: rest + 1, weekday: mod(cal.weekday - 1 + off, 7) + 1 };
}

/** A date in words. Short: "13:3:21", or "21 Elona 13" where the month has a name. Long: the day of the week before it and the era after. */
export function dateWords(date, cal, { long = false } = {}) {
  const name = cal.months[date.month - 1], short = name ? `${date.day} ${name} ${date.year}` : `${date.year}:${date.month}:${date.day}`;
  if ( !long ) return short;
  return [cal.weekdays[date.weekday - 1], [short, cal.era].filter(Boolean).join(" ")].filter(Boolean).join(", ");
}

/** The world's calendar. */
export const calendar = () => cleanCalendar(game.settings.get(ID, "calendar"));

/**
 * A day of the clock as it is said: its date, or with the dates off "day 14".
 * @param {number} n               the clock's day
 * @param {boolean} [title]        at the head of a line: "Day 14"
 * @param {boolean} [long]         the day of the week and the era with it
 */
export function dayWord(n, title = false, long = false) {
  const cal = calendar();
  return cal.on ? dateWords(dateOf(n, cal), cal, { long }) : L(title ? "dayHead" : "day", { n });
}

/* -------------------------------------------- */
/*  The GM sets it up                           */
/* -------------------------------------------- */

/** The GM's window: today's date, the months and the days of the week. */
export async function openCalendarSetup() {
  if ( !game.user.isGM ) return;
  const cal = calendar(), today = Math.floor(Math.max(0, game.time.worldTime) / 86400) + 1, now = dateOf(today, cal);
  const group = (label, fields) => `<div class="form-group"><label>${escape(label)}</label><div class="form-fields">${fields}</div></div>`;
  const content = `<div class="saga-roll-dialog saga-calendar-setup">
    ${group(L("show"), `<select name="on"><option value="1"${cal.on ? " selected" : ""}>${escape(L("showDates"))}</option><option value="0"${cal.on ? "" : " selected"}>${escape(L("showDays"))}</option></select>`)}
    <h4>${escape(L("today"))}</h4>
    ${group(L("year"), `<input type="number" name="year" step="1" value="${now.year}"><input type="text" name="era" value="${escape(cal.era)}" placeholder="${escape(L("era"))}" aria-label="${escape(L("era"))}">`)}
    ${group(L("count"), `<select name="down"><option value="0"${cal.down ? "" : " selected"}>${escape(L("countUp"))}</option><option value="1"${cal.down ? " selected" : ""}>${escape(L("countDown"))}</option></select>`)}
    ${group(L("month"), `<select name="month">${cal.lengths.map((_, i) => `<option value="${i + 1}"${(now.month === i + 1) ? " selected" : ""}>${escape(cal.months[i] ? `${i + 1} · ${cal.months[i]}` : String(i + 1))}</option>`).join("")}</select>
      <input type="number" name="day" min="1" max="99" step="1" value="${now.day}" aria-label="${escape(L("dayOfMonth"))}" data-tooltip="${escape(L("dayOfMonth"))}">`)}
    ${group(L("weekday"), `<select name="weekday">${cal.weekdays.map((w, i) => `<option value="${i + 1}"${(now.weekday === i + 1) ? " selected" : ""}>${escape(w ? `${i + 1} · ${w}` : String(i + 1))}</option>`).join("")}</select>`)}
    <h4>${escape(L("months"))} <small class="sum" data-sum></small></h4>
    <div class="months">${cal.lengths.map((d, i) => `<span class="n">${i + 1}</span><input type="text" name="months.${i}" value="${escape(cal.months[i])}" placeholder="${escape(L("name"))}" aria-label="${escape(L("monthName", { n: i + 1 }))}"><input type="number" name="lengths.${i}" min="1" max="99" step="1" value="${d}" aria-label="${escape(L("monthDays", { n: i + 1 }))}">`).join("")}</div>
    <h4>${escape(L("weekdays"))}</h4>
    <div class="weekdays">${cal.weekdays.map((w, i) => `<span class="n">${i + 1}</span><input type="text" name="weekdays.${i}" value="${escape(w)}" placeholder="${escape(L("name"))}" aria-label="${escape(L("weekdayName", { n: i + 1 }))}">`).join("")}</div>
  </div>`;
  const sum = root => { const el = root.querySelector("[data-sum]"); if ( !el ) return; const n = [...root.querySelectorAll('input[name^="lengths."]')].reduce((a, i) => a + (Math.floor(Number(i.value)) || 0), 0); el.textContent = L("sum", { n }); el.classList.toggle("off", n !== YEAR_DAYS); };
  const got = await foundry.applications.api.DialogV2.prompt({ window: { title: L("title"), icon: "fa-solid fa-calendar-days" }, classes: ["saga", "saga-roll-window"], position: { width: 560 }, rejectClose: false, content,
    render: (event, dialog) => { const root = dialog.element; sum(root); root.addEventListener("input", () => sum(root)); },
    ok: { label: L("save"), icon: "fa-solid fa-check", callback: (ev, button) => foundry.utils.expandObject(new foundry.applications.ux.FormDataExtended(button.form).object) } });
  if ( !got ) return;
  const list = (o, n) => Array.from({ length: n }, (_, i) => o?.[i]);
  await game.settings.set(ID, "calendar", cleanCalendar({ ...got, on: String(got.on) !== "0", down: String(got.down) === "1", at: today, lengths: list(got.lengths, 12), months: list(got.months, 12), weekdays: list(got.weekdays, 7) }));
}

/** Called once, at init. */
export function registerCalendar() {
  game.settings.register(ID, "calendar", { scope: "world", config: false, type: Object, default: {}, onChange: () => Hooks.callAll("saga-edition.calendar") });
  // The settings menu wants a window: this one only opens the dialog.
  const CalendarMenu = class extends foundry.applications.api.ApplicationV2 { async render() { openCalendarSetup(); return this; } };
  game.settings.registerMenu(ID, "calendarSetup", { name: "SAGA.Calendar.title", label: "SAGA.Calendar.menu", hint: "SAGA.Calendar.hint", icon: "fa-solid fa-calendar-days", type: CalendarMenu, restricted: true });
}
