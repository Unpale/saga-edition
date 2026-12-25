/**
 * What the heroes did in a session, counted as it happens, and the screen that says it when the next one begins.
 * Everything here works on plain objects: module/session.mjs listens to the game and hands in what it heard.
 *
 *     A running tally: { gains: { [hero id]: { force, credits, xp } }, foes: { [victim uuid]: { by, msg } }, crits: { [message id]: hero id }, seen: { [hero id]: { name, img } } }
 *         A foe counts once, whoever brought it down first (by: "" when no single hero did). A critical hit counts once for its card.
 *     A closed one (what "Last Time" shows): { n, began, ended, party: { defeated, crits, force, credits, xp }, rows: [{ id, name, img, defeated, crits, force, credits, xp }] }
 *     On record, a closed session is kept short: [n, began, ended, [the party's five], [[id, name, img, the hero's five], ...], [[from, text], ...]]
 *         with the headlines that were shown when it began.
 */
export const KEYS = ["defeated", "crits", "force", "credits", "xp"];
export const NEWS_MAX = 3;
/** What damage leaves a creature or a craft out of the fight (the outcomes of module/damage.mjs). */
const OUT = ["down", "stunned", "disabled", "dead"];

export const blankTally = () => ({ gains: {}, foes: {}, crits: {}, seen: {} });
const whole = tally => ({ ...blankTally(), ...(tally ?? {}) });

/* -------------------------------------------- */
/*  What a chat card or an update says          */
/* -------------------------------------------- */

/**
 * Who scored a critical hit with this card: the uuid of whoever rolled it (a craft's gunner for a vehicle weapon), or "".
 * A card says so itself (`roll.card.crit`), and it only counts while the attack still hits: a reroll changes the same card.
 */
export function critBy(flags) {
  const r = flags?.roll, shot = flags?.vehicleShot;
  if ( shot?.crit ) return shot.gunner || shot.vehicle || "";
  if ( !r?.card?.attack || !r.card.crit ) return "";
  const v = r.verdict, natural = r.natural ?? 0;
  if ( (v?.kind === "attack") && ((natural === 1) || ((natural !== 20) && ((r.total ?? 0) < v.defense))) ) return "";
  return r.actor || "";
}

/**
 * What a "damage taken" note says about a defeat: { victim, by } with the uuids of who went down and of who did it
 * ("" when nobody is named), or null when nobody went down or the damage was taken back.
 */
export function defeatIn(flags) {
  const out = flags?.came?.outcome;
  if ( !OUT.includes(out) || flags.undone || !flags.undo?.actor ) return null;
  const src = flags.dealt?.opts?.source;
  return { victim: flags.undo.actor, by: src?.gunner || src?.actor || "" };
}

/** Force Points spent by a change from one number to another: only a change that says it was a spending counts. */
export const spentBy = (was, now, options = {}) => options.sagaSpent ? Math.max(0, (Number(was) || 0) - (Number(now) || 0)) : 0;

/** Credits earned by a change: what came in, unless it came from one of the party (their names). */
export function earnedBy(was, now, options = {}, partyNames = []) {
  const by = (Number(now) || 0) - (Number(was) || 0);
  return ((by > 0) && !(options.sagaPartyName && partyNames.includes(options.sagaPartyName))) ? by : 0;
}

/* -------------------------------------------- */
/*  The running tally                           */
/* -------------------------------------------- */

/** A hero the tally has heard of: their name and picture as they were, should they be gone by the next session. */
export function withHero(tally, hero) {
  const t = whole(tally);
  if ( !hero?.id ) return t;
  return { ...t, seen: { ...t.seen, [hero.id]: { name: hero.name ?? "", img: hero.img ?? "" } } };
}

/** So much more of something for a hero ("force", "credits", "xp"). Experience taken back comes off again. */
export function withGain(tally, heroId, key, by) {
  const t = whole(tally), had = t.gains[heroId] ?? {}, n = Math.max(0, (had[key] ?? 0) + (Number(by) || 0));
  if ( !heroId || !by ) return t;
  return { ...t, gains: { ...t.gains, [heroId]: { ...had, [key]: n } } };
}

/** A card that is a critical hit of this hero's, or no longer one (heroId ""). */
export function withCrit(tally, msg, heroId) {
  const t = whole(tally), crits = { ...t.crits };
  if ( heroId ) crits[msg] = heroId; else delete crits[msg];
  return { ...t, crits };
}

/** A foe brought down, by this hero or by nobody in particular (""). The first time counts. */
export function withDefeat(tally, victim, heroId, msg) {
  const t = whole(tally);
  if ( !victim || t.foes[victim] ) return t;
  return { ...t, foes: { ...t.foes, [victim]: { by: heroId || "", msg: msg || "" } } };
}

/** The damage of this note was taken back: whoever it brought down is up again. */
export function withoutDefeat(tally, msg) {
  const t = whole(tally);
  return { ...t, foes: Object.fromEntries(Object.entries(t.foes).filter(([, f]) => !msg || (f.msg !== msg))) };
}

/* -------------------------------------------- */
/*  Closing it                                  */
/* -------------------------------------------- */

/** The tally as numbers: a row for each hero who did anything, in the order given by `order` (ids), and the party's sums. */
export function closed(tally, { n = 0, began = 0, ended = 0, order = [] } = {}) {
  const t = whole(tally), rows = new Map();
  const row = id => { if ( !rows.has(id) ) rows.set(id, { id, name: t.seen[id]?.name ?? "", img: t.seen[id]?.img ?? "", defeated: 0, crits: 0, force: 0, credits: 0, xp: 0 }); return rows.get(id); };
  let loose = 0;
  for ( const f of Object.values(t.foes) ) { if ( f.by ) row(f.by).defeated += 1; else loose += 1; }
  for ( const by of Object.values(t.crits) ) if ( by ) row(by).crits += 1;
  for ( const [id, g] of Object.entries(t.gains) ) for ( const k of ["force", "credits", "xp"] ) row(id)[k] += Math.max(0, Number(g[k]) || 0);
  const list = [...rows.values()].filter(r => KEYS.some(k => r[k] > 0));
  const place = id => { const at = order.indexOf(id); return at < 0 ? order.length : at; };
  list.sort((a, b) => (place(a.id) - place(b.id)) || a.name.localeCompare(b.name));
  const party = Object.fromEntries(KEYS.map(k => [k, list.reduce((sum, r) => sum + r[k], 0)]));
  party.defeated += loose;
  return { n, began, ended, party, rows: list };
}

/** Whether a closed tally has anything to tell. */
export const hasDeeds = last => !!last && KEYS.some(k => (last.party?.[k] ?? 0) > 0);

/**
 * A new session begins. The record is { n, began, shown, last }: the session that ran until now is closed into `last`,
 * the count goes up, and everybody is shown the screen (`shown` is the moment, which every client watches).
 * @returns {{ record: object, tally: object }}
 */
export function begin(record, tally, now, order = [], news = []) {
  const n = record?.n ?? 0, last = closed(tally, { n, began: record?.began ?? 0, ended: now, order });
  return { record: { n: n + 1, began: now, shown: now, last, news: cleanNews(news) }, tally: blankTally(), entry: pack(last, record?.news ?? []) };
}

/* -------------------------------------------- */
/*  The sessions on record                      */
/* -------------------------------------------- */

/** A closed session and the headlines it began with, as kept. */
export const pack = (c, news = []) => [c.n ?? 0, c.began ?? 0, c.ended ?? 0, KEYS.map(k => c.party?.[k] ?? 0), (c.rows ?? []).map(r => [r.id, r.name ?? "", r.img ?? "", ...KEYS.map(k => r[k] ?? 0)]), cleanNews(news).map(e => [e.from, e.text])];

/** And read again: { ...the closed session, news }. */
export function unpack(entry) {
  const [n = 0, began = 0, ended = 0, party = [], rows = [], news = []] = Array.isArray(entry) ? entry : [];
  const five = from => Object.fromEntries(KEYS.map((k, i) => [k, Number(from[i]) || 0]));
  return { n, began, ended, party: five(party), rows: rows.map(([id, name, img, ...rest]) => ({ id, name, img, ...five(rest) })), news: news.map(([from, text]) => ({ from, text })) };
}

/** The record with one more session, oldest first; one of the same number is replaced. */
export const archived = (list, entry) => [...(Array.isArray(list) ? list : []).filter(e => Array.isArray(e) && (e[0] !== entry[0])), entry].sort((a, b) => a[0] - b[0]);

/**
 * Every briefing there has been, newest first: the one of session M shows what session M - 1 did and the headlines M began with.
 * The newest is the running session's, with the headlines as they are now.
 * @returns {{ n: number, last: object|null, news: object[] }[]}
 */
export function pages(record, list, liveNews = []) {
  const kept = new Map((Array.isArray(list) ? list : []).filter(Array.isArray).map(e => [e[0], unpack(e)]));
  const now = record?.n ?? 0, out = [{ n: now, last: record?.last ?? kept.get(now - 1) ?? null, news: cleanNews(liveNews) }];
  for ( let m = now - 1; m >= 1; m-- ) { const own = kept.get(m), before = kept.get(m - 1) ?? null; if ( own || before ) out.push({ n: m, last: before, news: own?.news ?? [] }); }
  return out;
}

/** The headlines as kept: trimmed, the empty ones dropped, no more than three. */
export const cleanNews = list => (Array.isArray(list) ? list : []).map(e => ({ from: String(e?.from ?? "").trim().slice(0, 60), text: String(e?.text ?? "").trim().slice(0, 200) })).filter(e => e.text).slice(0, NEWS_MAX);

/** In each column, the one hero who did most of it (none when it is shared or there is only one hero). */
export function leaders(rows = []) {
  const out = {};
  if ( rows.length < 2 ) return out;
  for ( const k of KEYS ) {
    const top = Math.max(...rows.map(r => r[k] ?? 0)), who = rows.filter(r => (r[k] ?? 0) === top);
    if ( (top > 0) && (who.length === 1) ) out[k] = who[0].id;
  }
  return out;
}

/* -------------------------------------------- */
/*  The screen                                  */
/* -------------------------------------------- */

/**
 * The screen as HTML.
 * @param {object} view  { n, date, today (the game's date, "" for none), last, news: [{ from, text }], faces: { [hero id]: { name, img } } (as they are now),
 *                       turn: { older, newer } (whether there is a session to page to; left out when there is one page only) }
 * @param {object} with  t(key, data): the words; esc(text); figure(key, n): a number as written (credits with their sign)
 */
export function briefingHTML({ n = 0, date = "", today = "", last = null, news = [], faces = {}, turn = null } = {}, { t, esc, figure }) {
  const some = hasDeeds(last), rows = last?.rows ?? [], best = leaders(rows), lead = news[0], rest = news.slice(1);
  const cell = (r, k) => {
    const v = r[k] ?? 0, top = best[k] === r.id;
    return `<td class="${!v ? "zero" : top ? "top" : ""}"${top ? ` data-tooltip="${esc(t(`most.${k}`))}" aria-label="${esc(`${figure(k, v)}, ${t(`most.${k}`)}`)}"` : ""}>${v ? esc(figure(k, v)) : "–"}</td>`;
  };
  const who = r => { const f = faces[r.id] ?? r; return `<th scope="row"><div>${f.img ? `<img src="${esc(f.img)}" alt="">` : `<span class="noimg"></span>`}<span>${esc(f.name || r.name)}</span></div></th>`; };
  const deeds = some ? `<div class="ss-tiles">${KEYS.map(k => `<div class="${last.party[k] ? "" : "zero"}"><b>${esc(figure(k, last.party[k] ?? 0))}</b><small>${esc(t(`total.${k}`))}</small></div>`).join("")}</div>
      ${rows.length ? `<h4>${esc(t("crew"))}</h4><table class="ss-crew"><thead><tr><td></td>${KEYS.map(k => `<th scope="col">${esc(t(`col.${k}`))}</th>`).join("")}</tr></thead>
      <tbody>${rows.map(r => `<tr>${who(r)}${KEYS.map(k => cell(r, k)).join("")}</tr>`).join("")}</tbody></table>` : ""}`
    : `<p class="ss-none">${esc(t((last && (last.n > 0)) ? "quiet" : turn?.newer ? "nothing" : "first"))}</p>`;
  const item = (e, cls = "") => `<article class="${cls}">${e.from ? `<small>${esc(e.from)}</small>` : ""}<p>${esc(e.text)}</p></article>`;
  const key = (to, on) => `<button type="button" class="ss-turn ${to}" data-turn="${to}"${on ? "" : " disabled"} data-tooltip="${esc(t(to))}" aria-label="${esc(t(to))}"><i></i></button>`;
  // (What was counted before any session was begun has no number.)
  const line = (last && (last.n > 0)) ? (date ? t("when", { n: last.n, date }) : t("session", { n: last.n })) : (last && some) ? t("before") : "";
  return `<div class="ss-body${lead ? "" : " alone"}">
    <section class="ss-last"><header><h2>${esc(t("last"))}</h2><div class="ss-when">${turn ? key("older", turn.older) : ""}${line ? `<span>${esc(line)}</span>` : ""}${turn ? key("newer", turn.newer) : ""}${(today && !lead) ? `<span class="ss-today">${esc(today)}</span>` : ""}</div></header>${deeds}</section>
    ${lead ? `<aside class="ss-news" aria-label="${esc(t("news"))}"><div class="ss-feed">${item(lead, "lead")}${rest.map(e => item(e)).join("")}</div>
      <footer><i></i><b>${esc(t("news"))}</b>${(today || (n > 0)) ? `<span>${esc([today, (n > 0) ? t("session", { n }) : ""].filter(Boolean).join(" · "))}</span>` : ""}</footer></aside>` : ""}
  </div>`;
}
