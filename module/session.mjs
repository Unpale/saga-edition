/**
 * The start of a session: a screen everybody is shown, with what the party did last time and the news.
 *
 *     The counting is done by listening, on the GM's client alone (module/session-tally.mjs has the arithmetic):
 *       critical hits      the system's own roll cards (`flags.saga-edition.roll.card.crit`, a craft's `vehicleShot.crit`), as made and as changed
 *       enemies defeated   the "damage taken" notes (`came.outcome`, `dealt.opts.source`), for a hostile token; taken back when the damage is undone
 *       Force Points       a hero's Force Points going down in an update marked `sagaSpent` (spendForcePoint, a challenge's price)
 *       credits, experience  a hero's credits going up (not from another of the party) and their experience changing
 *     World settings, written by the GM: "sessionTally" (the running count), "sessionRecord" ({ n, began, shown, last }),
 *     "sessionNews" ([{ from, text }]), "sessionArchive" (every closed session with its headlines, packed). Every client watches `shown` and opens the screen when it changes.
 */
import { addTool } from "./toolbar.mjs";
import { creditText } from "./config.mjs";
import { leaderOf, masterOf } from "./leading.mjs";
import * as S from "./session-tally.mjs";
import { calendar, dayWord } from "./calendar.mjs";

const ID = "saga-edition";
const T = (key, data) => data ? game.i18n.format(`SAGA.Session.${key}`, data) : game.i18n.localize(`SAGA.Session.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
/** How long after it was shown somebody who joins late still gets the screen. */
const LATE = 3 * 3600 * 1000;
/** A session begun twice in a row this quickly, with nothing done in it, is asked about. */
const AGAIN = 3600 * 1000;

const record = () => ({ n: 0, began: 0, shown: 0, last: null, ...(game.settings.get(ID, "sessionRecord") ?? {}) });
const newsNow = () => S.cleanNews(game.settings.get(ID, "sessionNews"));
const counting = () => !!game.users.activeGM?.isSelf;
const actorOf = uuid => { try { return uuid ? fromUuidSync(uuid) : null; } catch { return null; } };

/* -------------------------------------------- */
/*  Who is a hero                               */
/* -------------------------------------------- */

/** Those the GM added to the party (the Encounters window keeps them). */
const added = () => { try { return game.settings.get(ID, "encounters")?.more ?? []; } catch { return []; } };
const isHero = actor => ((actor.type === "character") && actor.hasPlayerOwner) || added().includes(actor.uuid);

/** The hero a deed belongs to: the character itself, or the one a follower or an apprentice answers to. */
function heroOf(actor, depth = 0) {
  if ( !actor?.system || (depth > 3) ) return null;
  if ( isHero(actor) ) return actor;
  const lead = leaderOf(actor) ?? masterOf(actor);
  return lead ? heroOf(lead, depth + 1) : null;
}
const partyNames = () => game.actors.filter(isHero).map(a => a.name);

/** Whether a creature or a craft stands against the party: its token is hostile. */
function hostile(actor) {
  const token = actor.token ?? actor.getActiveTokens?.(false, true)?.[0] ?? actor.prototypeToken;
  return token?.disposition === CONST.TOKEN_DISPOSITIONS.HOSTILE;
}

/* -------------------------------------------- */
/*  Counting (the GM's client)                  */
/* -------------------------------------------- */

let tally = S.blankTally(), timer = null;
const save = () => { clearTimeout(timer); timer = null; return game.settings.set(ID, "sessionTally", tally); };
function keep(next) {
  if ( next === tally ) return;
  tally = next;
  clearTimeout(timer); timer = setTimeout(save, 3000);
}
const known = hero => S.withHero(tally, { id: hero.id, name: hero.name, img: hero.img });

function onActor(actor, changes, options) {
  const was = options.sagaTally?.[actor.id];
  if ( !was || !counting() ) return;
  const s = actor.system, hero = heroOf(actor);
  if ( !hero ) return;
  const spent = S.spentBy(was.force, s.forcePoints?.value, options);
  if ( spent ) keep(S.withGain(known(hero), hero.id, "force", spent));
  // (Credits and experience are a hero's own: a follower's purse is not the party's.)
  if ( hero !== actor ) return;
  const earned = S.earnedBy(was.credits, s.credits, options, partyNames()), xp = (Number(s.xp) || 0) - was.xp;
  if ( earned ) keep(S.withGain(known(hero), hero.id, "credits", earned));
  if ( xp ) keep(S.withGain(known(hero), hero.id, "xp", xp));
}

function onMessage(message) {
  const f = message.flags?.[ID];
  if ( !f || !counting() ) return;
  // A critical hit of a hero's: the card says so, and stops saying so when a reroll misses.
  if ( f.roll?.card || f.vehicleShot ) {
    const hero = heroOf(actorOf(S.critBy(f)));
    if ( (tally.crits[message.id] ?? "") !== (hero?.id ?? "") ) keep(S.withCrit(hero ? known(hero) : tally, message.id, hero?.id ?? ""));
  }
  // Somebody went down under damage.
  if ( !f.came ) return;
  if ( f.undone ) { if ( Object.values(tally.foes).some(e => e.msg === message.id) ) keep(S.withoutDefeat(tally, message.id)); return; }
  const d = S.defeatIn(f), victim = d ? actorOf(d.victim) : null;
  if ( !victim || tally.foes[d.victim] || heroOf(victim) || !hostile(victim) ) return;
  // By a hero (or somebody of theirs); by the party's own craft or by nobody named, it is the party's; by anybody else, not theirs.
  const by = actorOf(d.by), hero = heroOf(by);
  if ( !hero && by && !((by.type === "vehicle") && by.hasPlayerOwner) ) return;
  keep(S.withDefeat(hero ? known(hero) : tally, d.victim, hero?.id ?? "", message.id));
}

/* -------------------------------------------- */
/*  The screen                                  */
/* -------------------------------------------- */

const figure = (key, n) => { const text = (Number(n) || 0).toLocaleString(game.i18n.lang); return (key === "credits") ? creditText(text) : text; };

class Briefing extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = { id: "saga-session", classes: ["saga", "saga-session"], tag: "div", window: { icon: "fa-solid fa-tower-broadcast", resizable: true, title: "SAGA.Session.title" }, position: { width: 1040, height: "auto" } };

  /** How many sessions back is being looked at. */
  back = 0;

  /** @override */
  async _renderHTML() {
    const all = S.pages(record(), game.settings.get(ID, "sessionArchive"), newsNow());
    this.back = Math.max(0, Math.min(this.back, all.length - 1));
    const page = all[this.back], last = page.last, faces = {};
    // (The heroes as they are now on the newest page; as they were then on an older one.)
    if ( !this.back ) for ( const row of (last?.rows ?? []) ) { const a = game.actors.get(row.id); if ( a ) faces[row.id] = { name: a.name, img: a.img }; }
    const date = last?.began ? new Date(last.began).toLocaleDateString(game.i18n.lang, { day: "numeric", month: "long", ...((new Date(last.began).getFullYear() !== new Date().getFullYear()) ? { year: "numeric" } : {}) }) : "";
    const today = (!this.back && calendar().on) ? dayWord(Math.floor(Math.max(0, game.time.worldTime) / 86400) + 1, true, true) : "";
    return S.briefingHTML({ n: page.n, date, today, last, news: page.news, faces, turn: (all.length > 1) ? { older: this.back < all.length - 1, newer: this.back > 0 } : null }, { t: T, esc, figure });
  }

  /** @override */
  _replaceHTML(result, content) {
    const held = content.contains(document.activeElement) ? document.activeElement.dataset?.turn : "";
    content.innerHTML = result;
    content.querySelectorAll("[data-turn]").forEach(el => el.addEventListener("click", async () => { this.back += (el.dataset.turn === "older") ? 1 : -1; await this.render(); }));
    if ( held ) (content.querySelector(`[data-turn="${held}"]:not(:disabled)`) ?? content.querySelector("[data-turn]:not(:disabled)"))?.focus();
  }
}

const briefing = () => foundry.applications.instances.get("saga-session");
export function openBriefing() {
  const app = briefing() ?? new Briefing({ position: { width: Math.min(1040, Math.max(480, window.innerWidth - 120)) } });
  app.render({ force: true });
  return app;
}

/** The screen was shown to everybody at this moment: here too, once. */
let shownSeen = 0;
function shownAt(moment) {
  if ( !moment || (moment === shownSeen) ) return;
  shownSeen = moment;
  game.settings.set(ID, "sessionSeen", moment);
  const open = briefing();
  if ( open ) open.back = 0;
  openBriefing();
}

/* -------------------------------------------- */
/*  The GM's set-up                             */
/* -------------------------------------------- */

/** Close the session that ran until now and show everybody the screen. */
export async function beginSession() {
  if ( !game.user.isGM ) return;
  const r = record(), now = Date.now();
  // (Pressed twice: the session only just began and nothing has happened in it.)
  if ( r.n && !S.hasDeeds(S.closed(tally)) && (now - r.began < AGAIN) ) {
    const sure = await foundry.applications.api.DialogV2.confirm({ window: { title: T("setup") }, content: `<p>${esc(T("againAsk", { n: r.n, next: r.n + 1 }))}</p>`, rejectClose: false });
    if ( !sure ) return;
  }
  clearTimeout(timer); timer = null;
  const next = S.begin(r, tally, now, [], newsNow());
  tally = next.tally;
  await game.settings.set(ID, "sessionTally", tally);
  await game.settings.set(ID, "sessionArchive", S.archived(game.settings.get(ID, "sessionArchive"), next.entry));
  await game.settings.set(ID, "sessionRecord", next.record);
}

/** Show the screen to everybody once more. */
export const showAgain = () => game.user.isGM ? game.settings.set(ID, "sessionRecord", { ...record(), news: newsNow(), shown: Date.now() }) : null;

class SessionSetup extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = { id: "saga-session-setup", classes: ["saga", "saga-attack", "saga-session-setup"], tag: "div", window: { icon: "fa-solid fa-play", title: "SAGA.Session.setup" }, position: { width: 640, height: "auto" } };

  /** @override */
  async _renderHTML() {
    const news = newsNow(), r = record();
    const row = i => `<div class="ss-line"><input type="text" name="from" maxlength="60" value="${esc(news[i]?.from)}" aria-label="${esc(T("from"))}"><input type="text" name="text" maxlength="200" value="${esc(news[i]?.text)}" aria-label="${esc(T("headline"))}"></div>`;
    return `<h4>${esc(T("headlines"))}</h4><div class="ss-line head"><small>${esc(T("from"))}</small><small>${esc(T("headline"))}</small></div>
      ${Array.from({ length: S.NEWS_MAX }, (x, i) => row(i)).join("")}
      <div class="ss-foot"><button type="button" class="saga-chip act" data-preview><span>${esc(T("preview"))}</span></button>${r.shown ? `<button type="button" class="saga-chip act" data-again><span>${esc(T("again"))}</span></button>` : ""}
        <button type="button" class="primary" data-begin>${esc(T("begin", { n: r.n + 1 }))}</button></div>`;
  }

  /** @override */
  _replaceHTML(result, content) {
    content.innerHTML = result;
    const lines = () => [...content.querySelectorAll(".ss-line:not(.head)")].map(el => ({ from: el.querySelector("[name=from]").value, text: el.querySelector("[name=text]").value }));
    const store = () => game.settings.set(ID, "sessionNews", S.cleanNews(lines()));
    content.querySelectorAll("input").forEach(el => el.addEventListener("change", store));
    content.querySelector("[data-preview]")?.addEventListener("click", async () => { await store(); openBriefing(); });
    content.querySelector("[data-again]")?.addEventListener("click", async () => { await store(); await showAgain(); });
    content.querySelector("[data-begin]")?.addEventListener("click", async event => { event.currentTarget.disabled = true; await store(); await beginSession(); this.close(); });
  }
}
export function openSetup() {
  const app = foundry.applications.instances.get("saga-session-setup") ?? new SessionSetup();
  app.render({ force: true });
  return app;
}

/* -------------------------------------------- */

/** Called at init. */
export function registerSession() {
  const again = () => { briefing()?.render(); };
  game.settings.register(ID, "sessionTally", { scope: "world", config: false, type: Object, default: S.blankTally(), onChange: (value, options, userId) => { if ( userId !== game.user.id ) { clearTimeout(timer); timer = null; tally = { ...S.blankTally(), ...(value ?? {}) }; } } });
  game.settings.register(ID, "sessionRecord", { scope: "world", config: false, type: Object, default: { n: 0, began: 0, shown: 0, last: null }, onChange: value => { shownAt(value?.shown); again(); foundry.applications.instances.get("saga-session-setup")?.render(); } });
  game.settings.register(ID, "sessionNews", { scope: "world", config: false, type: Array, default: [], onChange: again });
  game.settings.register(ID, "sessionArchive", { scope: "world", config: false, type: Array, default: [], onChange: again });
  game.settings.register(ID, "sessionSeen", { scope: "client", config: false, type: Number, default: 0 });

  // How things stood before a change, for whoever counts it afterwards (the GM's client, whoever made the change).
  Hooks.on("preUpdateActor", (actor, changes, options) => {
    const c = changes.system;
    if ( !c || !(("xp" in c) || ("credits" in c) || ("forcePoints" in c)) ) return;
    (options.sagaTally ??= {})[actor.id] = { xp: Number(actor.system.xp) || 0, credits: Number(actor.system.credits) || 0, force: Number(actor.system.forcePoints?.value) || 0 };
  });
  Hooks.on("updateActor", onActor);
  Hooks.on("createChatMessage", message => onMessage(message));
  Hooks.on("updateChatMessage", message => onMessage(message));
  Hooks.on("updateActor", (actor, changes) => { if ( (("name" in changes) || ("img" in changes)) && briefing()?.rendered ) again(); });

  Hooks.once("ready", () => {
    tally = { ...S.blankTally(), ...(game.settings.get(ID, "sessionTally") ?? {}) };
    // Whoever joins while the session is starting gets the screen as well; a reload does not bring it back.
    const r = record(), seen = game.settings.get(ID, "sessionSeen");
    shownSeen = r.shown;
    if ( r.shown && (r.shown > seen) && (Date.now() - r.shown < LATE) ) { game.settings.set(ID, "sessionSeen", r.shown); openBriefing(); }
  });

  addTool("sagaSessionBegin", { group: "session", title: "SAGA.Session.beginTool", icon: "saga-art saga-art-session-begin", gm: true, open: () => openSetup() });
  addTool("sagaSession", { group: "session", title: "SAGA.Session.title", icon: "saga-art saga-art-session", open: () => openBriefing() });
}
