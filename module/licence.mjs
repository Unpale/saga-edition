/**
 * Licences. An object with a rating needs one, bought for that object by the person who carries it (loot-rules.mjs says what an item's
 * field `licence` means). Here:
 *
 *   - What becomes of it when an object changes hands. A licence is a person's: with somebody else the object is unlicensed. Every way
 *     an object gets anywhere makes an item there, so it is judged in one place, as that item is made (`preCreateItem`). Kept in a
 *     hold or at the workstation, an object remembers who had it last (flag `holder`, an actor's uuid): given back to them it is as it was.
 *   - Getting one: the button on an unlicensed item. The fee is paid, then a check is made against the rating's DC; by the book, or by
 *     illicit means. The figures are SAGA.shop.licences, the table the vendors use.
 */
import { SAGA, creditText } from "./config.mjs";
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
 */
export function licenceAt({ licence = "", holder = "" }, { to = "", from = "", stored = false } = {}) {
  const had = from || holder;
  if ( !to ) return { licence, holder: had };
  // (A licence out of a hold that nobody is known to have got is not this person's.)
  if ( had ? (had !== to) : (stored && (licence === "held")) ) return { licence: "none", holder: "" };
  return { licence, holder: "" };
}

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
  item.updateSource({ "system.licence": now.system.licence, [`flags.${ID}.holder`]: now.flags[ID].holder ?? "" });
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

/** Open the way to a licence for an item its owner carries without one. */
export function openLicence(item) {
  if ( !item?.isOwner || !isPerson(item.parent) || !unlicensed(item) ) return null;
  return import("./licence-window.mjs").then(m => { const app = new m.LicenceWindow(item); app.render({ force: true }); return app; });
}

/** Pay the fee and make the check. @returns {Promise<boolean>} false: called off before anything was rolled */
export async function applyFor(item, way) {
  const actor = item.parent, need = needFor(item);
  if ( !need || !unlicensed(item) ) return true;
  if ( need.fee > (actor.system.credits ?? 0) ) { ui.notifications.warn(T("short", { have: cr(actor.system.credits ?? 0) })); return false; }
  const { promptCheck } = await import("./rolls.mjs"), { settle } = await import("./upgrades.mjs"), { changeCredits } = await import("./ledger.mjs"), { logHistory } = await import("./history.mjs");
  const s = skillFor(actor, way, need.rating), title = T("check", { skill: game.i18n.localize(`SAGA.Skill.${s.key}`), name: item.name });
  const message = await promptCheck(actor, { mod: s.total, flavor: title, targets: [`skill.${s.key}`, "skill.all"], untrained: !s.trained,
    use: { take10: false, take20: false, tags: ["licence"], resolve: () => ({ dc: { value: need.dc, label: T("against", { dc: need.dc }) }, notes: [T("takes", { fee: cr(need.fee), time: daysText(need.days) })] }) } });
  if ( !message ) return false;
  if ( need.fee ) await changeCredits(actor, -need.fee, T("feeFor", { name: item.name }));
  const total = await settle(message, actor, { title, text: t => T("shortBy", { total: t, dc: need.dc }), enough: t => t >= need.dc }), { ok, alarm } = judged(total, need.dc, way);
  // (It may have gone out of their hands while the window stood open.)
  if ( ok && actor.items.has(item.id) ) { await item.update({ "system.licence": "held" }); await logHistory(item, T("history")); }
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
  Hooks.on("renderActorSheetV2", (app, element) => {
    if ( element.dataset.sagaLicence ) return;
    element.dataset.sagaLicence = "1";
    element.addEventListener("click", event => {
      const id = event.target.closest("[data-licence]")?.closest("[data-item-id]")?.dataset.itemId;
      if ( id ) openLicence(app.document.items.get(id));
    });
  });
}
