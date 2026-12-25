/**
 * Licences. An object with a rating needs one, bought for that object by the person who carries it (loot-rules.mjs says what an item's
 * field `licence` means). Here:
 *
 *   - What becomes of it when an object changes hands. A licence is a person's: with somebody else the object is unlicensed. Every way
 *     an object gets anywhere makes an item there, so it is judged in one place, as that item is made (`preCreateItem`). Kept in a
 *     hold or at the workstation, an object remembers who had it last (flag `holder`, an actor's uuid): given back to them it is as it was.
 *   - Getting one: the button on an unlicensed item. The fee is paid, then a check is made against the rating's DC; by the book, or by
 *     illicit means. The figures are SAGA.shop.licences, the table the vendors use. What comes of it is a flag on the item, `licenceDue`
 *     { at, ok }: granted, the licence arrives when the world's clock reaches `at`, and until then the item is unlicensed; refused, no
 *     new application is taken before `at`.
 */
import { SAGA, creditText } from "./config.mjs";
import { spanText } from "./clock.mjs";
import { withEntry, today } from "./history.mjs";
import { relay, onRelay } from "./relay.mjs";
import { ratingOf, unlicensed, countOf } from "./loot-rules.mjs";

const ID = "saga-edition", DAY = 86400;
const T = (key, data) => data ? game.i18n.format(`SAGA.Licence.${key}`, data) : game.i18n.localize(`SAGA.Licence.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const cr = n => creditText(Number(n).toLocaleString("en-US"));

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** The ways to a licence, and the skill of each. */
export const WAYS = { apply: "knowledgeBureaucracy", bribe: "persuasion", identity: "deception" };

/** What a licence for an item takes: { rating, fee, dc, days, count }. Null: it needs none. */
export function needFor(item) {
  const rating = ratingOf(item), rule = SAGA.shop.licences[rating], count = rule ? countOf(item) : 0;
  return rule ? { rating, count, fee: Math.round((Number(item.system.cost) || 0) * count * rule.fee), dc: rule.dc, days: rule.days } : null;
}

/** What a check came to. Failed by 5 or more by illicit means, the authorities hear of it. */
export const judged = (total, dc, way) => ({ ok: total >= dc, alarm: (way !== "apply") && ((dc - total) >= 5) });

/**
 * How an object's licence stands where it arrives.
 * @param {{licence: string, holder: string}} was   As it was; holder: who had it before it was put away
 * @param {object} o
 * @param {string} o.to        Whom it comes to, by uuid; "": it is put away (a hold, the workstation)
 * @param {string} [o.from]    The person it comes from, by uuid
 * @param {boolean} [o.stored] It comes from where things are kept
 * @returns {{licence: string, holder: string, lost?: boolean}} lost: with somebody else, and so is a licence on its way
 */
export function licenceAt({ licence = "", holder = "" }, { to = "", from = "", stored = false } = {}) {
  const had = from || holder;
  if ( !to ) return { licence, holder: had };
  // (A licence out of a hold that nobody is known to have got is not this person's.)
  if ( had ? (had !== to) : (stored && (licence === "held")) ) return { licence: "none", holder: "", lost: true };
  return { licence, holder: "" };
}

/** What an application is waiting for at a moment: { state: "coming" | "refused" | "here", left: seconds }. Null: nothing. */
export function dueAt(item, now) {
  const due = item?.flags?.[ID]?.licenceDue;
  if ( !due || !unlicensed(item) ) return null;
  const left = due.at - now;
  if ( left <= 0 ) return due.ok ? { state: "here", left: 0 } : null;
  return { state: due.ok ? "coming" : "refused", left };
}

/** The time left as a countdown shows it: to the hour, and in its last day to the minute; never less than there is. */
export const roundedUp = left => { const unit = (left > DAY) ? 3600 : 60; return Math.ceil(left / unit) * unit; };

/* -------------------------------------------- */
/*  Changing hands                              */
/* -------------------------------------------- */

const isPerson = actor => ["character", "npc"].includes(actor?.type);
const rated = data => !!data?.system && ("licence" in data.system) && !!ratingOf(data);

/** The same item on some actor: the data it was made from says when that one came to be. */
function sourceOf(data, target) {
  const born = data?._stats?.createdTime, same = i => (i._stats?.createdTime === born) && (i.type === data.type) && (i.name === data.name);
  if ( !born ) return null;
  if ( target.items.some(same) ) return target;
  const loose = (canvas?.scene?.tokens ?? []).filter(t => !t.actorLink).map(t => t.actor);
  const found = [...game.actors, ...loose].filter(a => a && (a !== target) && a.items.some(same));
  return found.find(a => a.hasPlayerOwner) ?? found[0] ?? null;
}

/** An item's data as it is on whoever gets it, where it is known whose it was. */
export function settleLicence(data, to, from, stored = !!from && !isPerson(from)) {
  if ( !rated(data) || (to === from) ) return data;
  const own = data.flags?.[ID] ?? {}, now = licenceAt({ licence: data.system.licence, holder: own.holder }, { to: isPerson(to) ? to.uuid : "", from: isPerson(from) ? from.uuid : "", stored });
  const { holder, ...rest } = own;
  if ( now.lost ) delete rest.licenceDue;
  data.system.licence = now.licence;
  data.flags = { ...(data.flags ?? {}), [ID]: now.holder ? { ...rest, holder: now.holder } : rest };
  return data;
}

function arriving(item, data, options) {
  if ( !item.parent || options?.sagaLicence || !rated(item) ) return;
  // (What was put away says itself whose it was; anything else is looked for.)
  const kept = !!item.flags?.[ID]?.holder, from = kept ? null : sourceOf(data, item.parent);
  if ( from === item.parent ) return;
  const now = settleLicence({ type: item.type, name: item.name, system: { availability: [...item.system.availability], licence: item.system.licence }, flags: { [ID]: { ...(item.flags?.[ID] ?? {}) } } }, item.parent, from, kept || (!!from && !isPerson(from)));
  item.updateSource({ "system.licence": now.system.licence, [`flags.${ID}.holder`]: now.flags[ID].holder ?? "", ...((item.flags?.[ID]?.licenceDue && !now.flags[ID].licenceDue) ? { [`flags.${ID}.licenceDue`]: null } : {}) });
}

/* -------------------------------------------- */
/*  Getting one                                 */
/* -------------------------------------------- */

/** The skill a way is tried with: its own, or a better one that something of theirs lets stand in for it (a modifier's `useSkill`, for the use "licence-<rating>"). */
export function skillFor(actor, way, rating) {
  const skills = actor.system.skills, own = WAYS[way];
  const others = (actor.system.useStandIns ?? []).filter(x => (x.skill === own) && (x.use === `licence-${rating}`) && !actor.system.plainSkills?.has(own) && skills[x.from]).map(x => x.from);
  const key = [own, ...others].reduce((best, k) => ((skills[k]?.total ?? 0) > (skills[best]?.total ?? 0)) ? k : best, own);
  return { key, total: skills[key]?.total ?? 0, trained: !!skills[key]?.trained };
}
export const daysText = n => T((n === 1) ? "day" : "days", { n });

/* -------------------------------------------- */
/*  On its way                                  */
/* -------------------------------------------- */

/** What an item's application is waiting for, by the world's clock. */
export const dueOf = (item, now = game.time.worldTime) => dueAt(item, now);

/** What the countdown says: "Licence in 2 days", "Refused, again in 2 days". "": there is none. */
export function dueText(item, now) {
  const due = dueOf(item, now);
  return ["coming", "refused"].includes(due?.state) ? T(`due.${due.state}`, { time: spanText(roundedUp(due.left)) }) : "";
}

/** An item whose moment has come: the licence is there, or a new application may be filed. @returns {Promise<boolean>} whether anything changed */
export async function settleDue(item, now = game.time.worldTime) {
  const due = item?.flags?.[ID]?.licenceDue;
  if ( !due || (due.at > now) || !item.isOwner ) return false;
  const here = dueOf(item, now)?.state === "here", list = (item.system.history ?? []).map(e => ({ on: e.on, who: e.who, text: e.text }));
  await item.update({ [`flags.${ID}.licenceDue`]: null, ...(here ? { "system.licence": "held", "system.history": withEntry(list, { on: today(), who: item.parent?.name ?? "", text: T("history") }) } : {}) }, { sagaHistory: true });
  return true;
}

/** Every item in the world whose moment has come (the GM's client, whenever the clock moves). */
export async function settleAllDue(now = game.time.worldTime) {
  const waits = i => i.flags?.[ID]?.licenceDue, loose = game.scenes.contents.flatMap(s => s.tokens.filter(t => !t.actorLink && t.delta?._source?.items?.some(waits)).map(t => t.actor));
  for ( const actor of [...game.actors, ...loose] ) for ( const item of actor?.items.filter(waits) ?? [] ) await settleDue(item, now);
}

/** The countdown on a sheet: in place of "Unlicensed" on an item's row, and by the field on the item's own. */
function showDue(sheet, element) {
  const doc = sheet.document;
  if ( doc?.documentName === "Actor" ) {
    for ( const b of element.querySelectorAll("[data-licence]") ) {
      const item = doc.items.get(b.closest("[data-item-id]")?.dataset.itemId), text = dueText(item);
      b.classList.toggle("coming", dueOf(item)?.state === "coming");
      b.innerHTML = `<i class="fa-solid fa-${text ? "hourglass-half" : "id-card"}" inert></i> ${esc(text || game.i18n.localize("SAGA.Loot.unlicensed"))}`;
    }
  }
  else if ( doc?.documentName === "Item" ) {
    // (Its field while it is edited, its line among the facts while it is read.)
    const label = game.i18n.localize("SAGA.Loot.licence"), text = dueText(doc);
    const fact = [...element.querySelectorAll(".facts dt")].find(dt => dt.textContent === label)?.nextElementSibling;
    for ( const old of element.querySelectorAll(".licence-due") ) old.remove();
    if ( fact ) { fact.dataset.said ??= fact.textContent; fact.textContent = text ? "" : fact.dataset.said; }
    if ( !text ) return;
    const tag = document.createElement("span");
    tag.className = `tag warn licence-due${(dueOf(doc)?.state === "coming") ? " coming" : ""}`;
    tag.textContent = text;
    fact?.append(tag.cloneNode(true));
    element.querySelector("[name=\"system.licence\"]")?.after(tag);
  }
}

/** Everything open that shows a countdown. */
function refreshDue() {
  for ( const app of foundry.applications.instances.values() ) {
    if ( app.hasLicence ) app.render();
    else if ( app.element && ["Actor", "Item"].includes(app.document?.documentName) ) showDue(app, app.element);
  }
}

/** Open the way to a licence for an item its owner carries without one. */
export function openLicence(item) {
  if ( !item?.isOwner || !isPerson(item.parent) || !unlicensed(item) ) return null;
  return import("./licence-window.mjs").then(m => { const app = new m.LicenceWindow(item); app.render({ force: true }); return app; });
}

/** Pay the fee and make the check. @returns {Promise<boolean>} false: called off before anything was rolled */
export async function applyFor(item, way) {
  const actor = item.parent, need = needFor(item);
  await settleDue(item);
  if ( !need || !unlicensed(item) || (dueOf(item)?.state === "coming") ) return true;
  // Refused, and its days are not over: a player waits, the GM may go on.
  if ( dueOf(item)?.state === "refused" ) { ui.notifications.warn(T("notYet", { name: item.name, time: spanText(roundedUp(dueOf(item).left)) })); if ( !game.user.isGM ) return false; }
  if ( need.fee > (actor.system.credits ?? 0) ) { ui.notifications.warn(T("short", { have: cr(actor.system.credits ?? 0) })); return false; }
  const { promptCheck } = await import("./rolls.mjs"), { settle } = await import("./upgrades.mjs"), { changeCredits } = await import("./ledger.mjs");
  const s = skillFor(actor, way, need.rating), title = T("check", { skill: game.i18n.localize(`SAGA.Skill.${s.key}`), name: item.name });
  const message = await promptCheck(actor, { mod: s.total, flavor: title, targets: [`skill.${s.key}`, "skill.all"], untrained: !s.trained,
    use: { take10: false, take20: false, tags: ["licence"], resolve: () => ({ dc: { value: need.dc, label: T("against", { dc: need.dc }) }, notes: [T("takes", { fee: cr(need.fee), time: daysText(need.days) })] }) } });
  if ( !message ) return false;
  if ( need.fee ) await changeCredits(actor, -need.fee, T("feeFor", { name: item.name }));
  const total = await settle(message, actor, { title, text: t => T("shortBy", { total: t, dc: need.dc }), enough: t => t >= need.dc }), { ok, alarm } = judged(total, need.dc, way);
  // (It may have gone out of their hands while the window stood open.)
  if ( actor.items.has(item.id) ) await item.update({ [`flags.${ID}.licenceDue`]: { at: game.time.worldTime + (need.days * DAY), ok } });
  const C = foundry.documents.ChatMessage.implementation;
  await C.create({ speaker: C.getSpeaker({ actor }), content: `<p>${esc(T(ok ? "granted" : "refused", { name: item.name, time: daysText(need.days) }))}</p>` });
  await relay("licenceNote", { actor: actor.uuid, item: item.name, days: need.days, way, alarm });
  return true;
}

/** What the GM is told: that it is on record, whether the authorities were alerted, and the days, to move the clock by if they like. */
async function licenceNote({ actor: uuid, item, days, way, alarm }, user) {
  const actor = await fromUuid(uuid), C = foundry.documents.ChatMessage.implementation, seconds = Math.max(0, Number(days) || 0) * DAY;
  if ( !actor?.testUserPermission(user, "OWNER") ) return false;
  await C.create({ whisper: C.getWhisperRecipients("GM").map(u => u.id), speaker: C.getSpeaker({ actor }), content: `<div class="saga-effect-card"><p>${esc(T(`told.${(way in WAYS) ? way : "apply"}`, { name: actor.name, item, time: daysText(days) }))}</p>
    ${alarm ? `<p><strong>${esc(T("alarm"))}</strong></p>` : ""}<button type="button" data-saga-clock-on="${seconds}"><i class="fa-solid fa-forward" inert></i> ${esc(game.i18n.format("SAGA.Clock.moveOn", { time: daysText(days) }))}</button></div>` });
  return true;
}

/** Called at init, before stacks look at what arrives (stacks.mjs). */
export function registerLicences() {
  onRelay("licenceNote", licenceNote);
  Hooks.on("preCreateItem", arriving);
  // The clock has moved, by whatever hand: what was due by now is there.
  const catchUp = async () => { if ( game.users.activeGM?.isSelf ) await settleAllDue(); };
  Hooks.once("ready", catchUp);
  Hooks.on("updateWorldTime", async () => { await catchUp(); refreshDue(); });
  Hooks.on("updateItem", item => { for ( const app of foundry.applications.instances.values() ) if ( app.hasLicence && (app.item === item) ) app.render(); });
  Hooks.on("renderItemSheetV2", (app, element) => { showDue(app, element); settleDue(app.document); });
  Hooks.on("renderActorSheetV2", (app, element) => {
    showDue(app, element);
    // (Nobody was there as it came due: whoever opens the sheet sees to it.)
    for ( const item of app.document.items ) settleDue(item);
    if ( element.dataset.sagaLicence ) return;
    element.dataset.sagaLicence = "1";
    element.addEventListener("click", event => {
      const id = event.target.closest("[data-licence]")?.closest("[data-item-id]")?.dataset.itemId;
      if ( id ) openLicence(app.document.items.get(id));
    });
  });
}
