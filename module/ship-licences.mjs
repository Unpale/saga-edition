/**
 * A ship's papers. Every starship is to have three registrations aboard, got from the bureau that keeps ships' records:
 *
 *     Captain's Accredited License   a person's. 200 credits, a DC 15 Pilot check, ten years of starship experience (or an
 *                                    expediter's fee of 300 in its place), one day.
 *     Ship's Operating License       the ship's. 1,000 credits, a DC 10 Knowledge (Bureaucracy) check, one day. The captain
 *                                    must hold the first, and the ship must pass inspection (all systems working, no escape
 *                                    pods missing, no illegal modifications, a working transponder code).
 *     Arms Load-Out Permit           the ship's. It registers the ship's weapons: cost, DC and days by each weapon's
 *                                    availability, as for any restricted thing (SAGA.shop.licences). Both others needed first.
 *
 *     Any of them can be forged instead: a Deception check, whose result is kept on the paper for the GM to set against
 *     whoever looks closely (a forgery is in nobody's records).
 *
 * A paper is { due: { at, ok }, held, forged } : applied for, it arrives when the world's clock reaches `at` (refused, no new
 * application before then); forged, it is there at once with the check's total. The captain's is on the person
 * (flags.saga-edition.papers.captain), the others on the ship (flags.saga-edition.papers.operating, .arms; the arms permit
 * also says which weapons it covers). The rules do not say how long a paper stays good: here it does not run out.
 */
import { SAGA } from "./config.mjs";

const ID = "saga-edition", DAY = 86400;

/** The rules' numbers. */
export const PAPERS = {
  captain: { fee: 200, skill: "pilot", dc: 15, days: 1, expediter: 300, needs: [] },
  operating: { fee: 1000, skill: "knowledgeBureaucracy", dc: 10, days: 1, needs: ["captain"] },
  arms: { skill: "knowledgeBureaucracy", needs: ["captain", "operating"] },
  forge: "deception", ratings: ["illegal", "military", "restricted", "licensed"]
};

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** How a paper stands at a moment: "none", "coming" (granted, on its way), "refused" (no new application yet), "held", "forged". */
export function paperState(paper, now) {
  if ( !paper ) return "none";
  if ( paper.forged !== undefined && paper.forged !== null ) return "forged";
  if ( paper.held ) return "held";
  if ( !paper.due ) return "none";
  return (now >= paper.due.at) ? (paper.due.ok ? "held" : "none") : (paper.due.ok ? "coming" : "refused");
}
/** Whether a paper can be shown: held, or forged. */
export const shown = (paper, now) => ["held", "forged"].includes(paperState(paper, now));

/** The rating a weapon's availability gives it ("": none). */
export const ratingOfWords = (words, p = PAPERS) => p.ratings.find(k => String(words ?? "").toLowerCase().includes(k)) ?? "";

/**
 * What an arms permit for these weapons takes: the fees of each added up, the hardest DC, the longest wait.
 * @param {{id: string, name: string, cost: number, availability: string, quantity: number}[]} weapons
 * @returns {{fee: number, dc: number, days: number, covers: string[], names: string[]} | null}  null: no weapon aboard needs one
 */
export function armsNeed(weapons, table = SAGA.shop.licences, p = PAPERS) {
  const rated = weapons.map(w => ({ ...w, rule: table[ratingOfWords(w.availability, p)] })).filter(w => w.rule);
  if ( !rated.length ) return null;
  return { fee: Math.round(rated.reduce((sum, w) => sum + ((Number(w.cost) || 0) * Math.max(1, w.quantity ?? 1) * w.rule.fee), 0)), dc: Math.max(...rated.map(w => w.rule.dc)), days: Math.max(...rated.map(w => w.rule.days)),
    covers: rated.map(w => w.id), names: rated.map(w => w.name) };
}
/** The weapons an arms permit does not cover (fitted since it was got). */
export const uncovered = (paper, need) => need ? need.covers.filter(id => !(paper?.covers ?? []).includes(id)) : [];

/** What one of the papers takes: { fee, skill, dc, days }. */
export function paperNeed(kind, { expedited = false, arms = null } = {}, p = PAPERS) {
  if ( kind === "arms" ) return arms ? { fee: arms.fee, skill: p.arms.skill, dc: arms.dc, days: arms.days } : null;
  const r = p[kind];
  return r ? { fee: r.fee + ((kind === "captain") && expedited ? r.expediter : 0), skill: r.skill, dc: r.dc, days: r.days } : null;
}

/** The papers that must be held first and are not: ["captain", ...]. */
export const missingFor = (kind, has, p = PAPERS) => (p[kind]?.needs ?? []).filter(k => !has[k]);

/** Why a ship fails its inspection, as far as its sheet shows: systems out of order, illegal ones fitted. [] : nothing against it. */
export function inspection(systems, p = PAPERS) {
  const out = systems.filter(s => s.out).map(s => s.name), illegal = systems.filter(s => ratingOfWords(s.availability, p) === "illegal").map(s => s.name);
  return [...(out.length ? [{ why: "out", names: out }] : []), ...(illegal.length ? [{ why: "illegal", names: illegal }] : [])];
}

/** What an application came to: the paper as it is kept. */
export const applied = (total, need, now) => ({ due: { at: now + (need.days * DAY), ok: total >= need.dc } });

/* -------------------------------------------- */
/*  Whose papers                                */
/* -------------------------------------------- */

const P = (key, data) => data ? game.i18n.format(`SAGA.Papers.${key}`, data) : game.i18n.localize(`SAGA.Papers.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const Msg = () => foundry.documents.ChatMessage.implementation;
const cr = n => game.i18n.format("SAGA.Shop.credits", { n: Math.round(n).toLocaleString("en-US") });
const lookup = uuid => { try { return uuid ? fromUuidSync(uuid) : null; } catch { return null; } };
const now = () => game.time.worldTime;
const daysWords = n => game.i18n.format((n === 1) ? "SAGA.Clock.dayOne" : "SAGA.Clock.days", { n });
export const paperOf = (doc, kind) => doc?.flags?.[ID]?.papers?.[kind] ?? null;
/** The ship a person's papers are about: the one they have a station aboard. */
export const shipOf = actor => { const ship = lookup(actor?.flags?.[ID]?.vehicle); return (ship?.type === "vehicle") ? ship : null; };
const weaponsOf = ship => (ship?.itemTypes?.vehicleSystem ?? []).filter(i => i.system.category === "weapon").map(i => ({ id: i.id, name: i.name, cost: i.system.cost, availability: i.system.availability, quantity: i.system.quantity }));
const systemsOf = ship => (ship?.itemTypes?.vehicleSystem ?? []).map(i => ({ name: i.name, availability: i.system.availability, out: !!i.flags?.[ID]?.out }));

/** What spaceport control wants to see and this person cannot show: the names of the papers lacking. [] : all in order. */
export function papersFor(actor) {
  const ship = shipOf(actor), lack = [];
  if ( !shown(paperOf(actor, "captain"), now()) ) lack.push(P("kind.captain"));
  if ( !shown(paperOf(ship, "operating"), now()) ) lack.push(P("kind.operating"));
  return lack;
}

async function setPaper(doc, kind, paper) {
  if ( doc.isOwner ) { await doc.unsetFlag(ID, `papers.${kind}`); return doc.setFlag(ID, "papers", { [kind]: paper }); }
  return (await import("./relay.mjs")).relay("shipPaper", { doc: doc.uuid, kind, paper });
}

/** How a paper stands, in words. */
export function stateText(doc, kind) {
  const paper = paperOf(doc, kind), state = paperState(paper, now());
  if ( state === "forged" ) return P("state.forged", { n: paper.forged });
  if ( ["coming", "refused"].includes(state) ) return P(`state.${state}`, { time: game.i18n.format("SAGA.Clock.hours", { n: Math.max(1, Math.ceil((paper.due.at - now()) / 3600)) }) });
  return P(`state.${state}`);
}

/** File for a paper: the fee through the ledger, the check, and the paper on its way or refused. */
export async function fileFor(kind, actor, ship, { expedited = false } = {}) {
  const holder = (kind === "captain") ? actor : ship, arms = (kind === "arms") ? armsNeed(weaponsOf(ship)) : null, need = paperNeed(kind, { expedited, arms });
  if ( !actor || !holder || !need ) return false;
  const state = paperState(paperOf(holder, kind), now());
  if ( state === "coming" ) return false;
  const warn = text => { ui.notifications.warn(text); return !game.user.isGM; };
  if ( (state === "refused") && warn(P("warn.refused")) ) return false;
  const has = { captain: shown(paperOf(actor, "captain"), now()), operating: shown(paperOf(ship, "operating"), now()) }, lack = missingFor(kind, has);
  if ( lack.length && warn(P("warn.needs", { what: lack.map(k => P(`kind.${k}`)).join(", ") })) ) return false;
  const faults = (kind === "operating") ? inspection(systemsOf(ship)) : [];
  if ( faults.length && warn(P("warn.inspection", { what: faults.map(f => `${P(`fault.${f.why}`)}: ${f.names.join(", ")}`).join("; ") })) ) return false;
  if ( need.fee > (actor.system.credits ?? 0) ) { ui.notifications.warn(P("warn.short", { fee: cr(need.fee) })); return false; }
  const { promptCheck } = await import("./rolls.mjs"), { settle } = await import("./upgrades.mjs"), { changeCredits } = await import("./ledger.mjs");
  const s = actor.system.skills[need.skill], title = P("check", { paper: P(`kind.${kind}`) });
  const message = await promptCheck(actor, { mod: s?.total ?? 0, flavor: title, targets: [`skill.${need.skill}`, "skill.all"], untrained: !s?.trained,
    use: { take10: false, take20: false, tags: ["licence"], resolve: () => ({ dc: { value: need.dc, label: `DC ${need.dc}` }, notes: [P("takes", { fee: cr(need.fee), time: daysWords(need.days) })] }) } });
  if ( !message ) return false;
  if ( need.fee ) await changeCredits(actor, -need.fee, P("feeFor", { paper: P(`kind.${kind}`) }));
  const total = await settle(message, actor, { title, text: t => P("shortBy", { total: t, dc: need.dc }), enough: t => t >= need.dc }), paper = applied(total, need, now());
  await setPaper(holder, kind, (kind === "arms") ? { ...paper, covers: arms.covers } : paper);
  await Msg().create({ speaker: Msg().getSpeaker({ actor }), content: `<p>${esc(P(paper.due.ok ? "granted" : "refused", { paper: P(`kind.${kind}`), time: daysWords(need.days) }))}</p>` });
  // The GM hears of it, with the days to move the clock by if they like.
  await Msg().create({ whisper: Msg().getWhisperRecipients("GM").map(u => u.id), speaker: Msg().getSpeaker({ actor }), content: `<div class="saga-effect-card"><p>${esc(P("told", { name: actor.name, paper: P(`kind.${kind}`), time: daysWords(need.days) }))}</p>
    <button type="button" data-saga-clock-on="${need.days * DAY}"><i class="fa-solid fa-forward" inert></i> ${esc(game.i18n.format("SAGA.Clock.moveOn", { time: daysWords(need.days) }))}</button></div>` });
  return true;
}

/** Forge a paper: a Deception check, whose total is what a close look is set against. */
export async function forge(kind, actor, ship) {
  const holder = (kind === "captain") ? actor : ship;
  if ( !actor || !holder ) return false;
  const { promptCheck } = await import("./rolls.mjs"), s = actor.system.skills[PAPERS.forge];
  const message = await promptCheck(actor, { mod: s?.total ?? 0, flavor: P("forgeCheck", { paper: P(`kind.${kind}`) }), targets: [`skill.${PAPERS.forge}`, "skill.all"], untrained: !s?.trained, use: { tags: ["forgery"], resolve: () => ({ notes: [P("forgeNote")] }) } });
  const total = message?.rolls?.[0]?.total;
  if ( !Number.isFinite(total) ) return false;
  await setPaper(holder, kind, { forged: total, ...((kind === "arms") ? { covers: armsNeed(weaponsOf(ship))?.covers ?? [] } : {}) });
  return true;
}

/* -------------------------------------------- */
/*  The window, and the sheets                  */
/* -------------------------------------------- */

class PapersWindow extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = { classes: ["saga", "saga-attack", "saga-papers"], tag: "div", window: { icon: "fa-solid fa-id-card", resizable: true }, position: { width: 560, height: "auto" } };
  constructor({ actor = null, ship = null, authority = false } = {}) { super({ id: `saga-papers-${ship?.id ?? actor?.id ?? "x"}` }); this.who = actor?.id ?? ""; this.ship = ship ?? shipOf(actor); this.authority = authority; this.expedited = false; }
  get title() { return this.ship ? P("titleOf", { name: this.ship.name }) : P("title"); }
  /** Those who could be the captain: the user's own characters, those aboard first. */
  get captains() { const aboard = new Set((this.ship?.system?.stations ?? []).map(st => st.actor)); return game.actors.filter(a => (a.type === "character") && a.isOwner).sort((a, b) => Number(aboard.has(b.uuid)) - Number(aboard.has(a.uuid)) || a.name.localeCompare(b.name)); }
  get actor() { const list = this.captains; return list.find(a => a.id === this.who) ?? list[0] ?? null; }
  /** @override */
  async _renderHTML() {
    const actor = this.actor, ship = this.ship ?? shipOf(actor), may = this.authority || game.user.isGM, arms = ship ? armsNeed(weaponsOf(ship)) : null, list = this.captains;
    const chip = (on, attrs, label) => `<button type="button" class="saga-chip${on ? " on" : ""}" aria-pressed="${!!on}" ${attrs}><span>${esc(label)}</span></button>`;
    const row = (kind, doc, need, more = "") => {
      const state = doc ? paperState(paperOf(doc, kind), now()) : "none", lacks = (kind === "arms") && doc ? uncovered(paperOf(doc, kind), arms) : [];
      return `<div class="paper ${state}"><div class="top"><b>${esc(P(`kind.${kind}`))}</b><span class="tag${["none", "refused"].includes(state) ? " warn" : ""}">${esc(doc ? stateText(doc, kind) : P("state.none"))}</span></div>
        <p class="hint">${esc(P(`what.${kind}`))}${doc ? ` ${esc(P((kind === "captain") ? "ofPerson" : "ofShip", { name: doc.name }))}` : ""}</p>
        ${need ? `<div class="saga-known"><span>${esc(cr(need.fee))}</span><span>${esc(game.i18n.localize(`SAGA.Skill.${need.skill}`))} DC ${need.dc}</span><span>${esc(daysWords(need.days))}</span></div>` : (kind === "arms") ? `<p class="hint">${esc(P("noArms"))}</p>` : ""}
        ${lacks.length && ["held", "forged"].includes(state) ? `<p class="hint warn">${esc(P("uncovered", { n: lacks.length }))}</p>` : ""}${more}
        ${(doc && need) ? `<div class="chips"><button type="button" class="saga-chip act" data-file="${kind}"${(may && (state !== "coming")) ? "" : " disabled"}><span>${esc(P(may ? "file" : "fileAt"))}</span></button><button type="button" class="saga-chip act" data-forge="${kind}"><span>${esc(P("forge"))}</span></button></div>` : ""}</div>`;
    };
    return `<div class="papers">${(list.length > 1) ? `<h4>${esc(P("captain"))}</h4><div class="chips set">${list.map(a => chip(a === actor, `data-who="${a.id}"`, a.name)).join("")}</div>` : ""}
      ${actor ? row("captain", actor, paperNeed("captain", { expedited: this.expedited }), `<div class="chips set">${chip(!this.expedited, 'data-exp="0"', P("experience"))}${chip(this.expedited, 'data-exp="1"', P("expediter", { fee: cr(PAPERS.captain.expediter) }))}</div>`) : `<p class="hint">${esc(P("noCaptain"))}</p>`}
      ${ship ? row("operating", ship, paperNeed("operating")) + row("arms", ship, paperNeed("arms", { arms })) : `<p class="hint">${esc(P("noShip"))}</p>`}</div>`;
  }
  /** @override */
  _replaceHTML(result, content) {
    content.innerHTML = result;
    content.onclick = async event => {
      const b = event.target.closest("button"); if ( !b ) return;
      const d = b.dataset, actor = this.actor, ship = this.ship ?? shipOf(actor);
      if ( d.who ) this.who = d.who;
      else if ( d.exp ) this.expedited = d.exp === "1";
      else if ( d.file ) { b.disabled = true; await fileFor(d.file, actor, ship, { expedited: this.expedited }); }
      else if ( d.forge ) { b.disabled = true; await forge(d.forge, actor, ship); }
      return this.render();
    };
  }
}
export function openPapers(o = {}) { const app = new PapersWindow(o); app.render({ force: true }); return app; }

/** Called at init (from galaxy.mjs). */
export function registerPapers() {
  import("./relay.mjs").then(({ onRelay }) => onRelay("shipPaper", async ({ doc, kind, paper }) => { const d = await fromUuid(doc); if ( d && (kind in PAPERS) ) { await d.unsetFlag(ID, `papers.${kind}`); await d.setFlag(ID, "papers", { [kind]: paper }); } return true; }));
  // On a ship's sheet, its papers; on a person's, the captain's licence once they have had to do with one.
  Hooks.on("renderActorSheetV2", (app, element) => {
    const doc = app.document, ship = doc?.type === "vehicle", tab = element.querySelector(`.tab[data-tab="${ship ? "details" : "gear"}"]`);
    if ( !tab || tab.querySelector(".saga-papers-line") || (!ship && !paperOf(doc, "captain")) || (ship && (doc.system.scale !== "starship")) ) return;
    const kinds = ship ? ["operating", "arms"] : ["captain"], box = document.createElement("div");
    box.className = "saga-papers-line";
    box.innerHTML = `<div class="block-head"><h3>${esc(P("title"))}</h3></div><div class="tags">${kinds.map(k => { const st = paperState(paperOf(doc, k), now()); return `<button type="button" class="tag${["none", "refused"].includes(st) ? " warn" : ""}" data-saga-papers><i class="fa-solid fa-id-card" inert></i> ${esc(P(`kind.${k}`))}: ${esc(stateText(doc, k))}</button>`; }).join("")}</div>`;
    tab.prepend(box);
    box.addEventListener("click", () => openPapers(ship ? { ship: doc } : { actor: doc }));
  });
  Hooks.on("updateWorldTime", () => { for ( const app of foundry.applications.instances.values() ) if ( app instanceof PapersWindow ) app.render(); });
}
