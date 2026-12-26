/**
 * The chat card of a roll.
 *
 *     One card holds everything about one roll: the check or attack, how it stands against what it was set
 *     against, the state of the creature aimed at, the damage once it is rolled, the buttons to apply it, and
 *     the ways to change the roll afterwards (a reroll, a Force Point). Rolling damage, rerolling and spending a
 *     Force Point all change the same card.
 *
 *     The card is drawn from the roll's data (`flags["saga-edition"].roll`) each time the message is rendered,
 *     so each viewer gets their own version:
 *       - a target's defense, and how far a roll was from it, are shown to the GM only;
 *       - what a total is made of (the die, the bonuses, the reasons) is shown to the GM and to whoever owns
 *         the creature that rolled. Everyone else sees the totals and the verdict.
 *
 *     The buttons carry the same data attributes the roll code listens for (data-saga-damage, data-saga-force,
 *     data-saga-reroll, data-saga-offer, data-saga-apply-damage, data-saga-apply-area), so this file only draws.
 *     It must run before those listeners are attached: saga.mjs registers it first.
 */

import { cardOffers, lendersFor } from "./triggers.mjs";
import { areaReaches } from "./area.mjs";
import { answersOn } from "./reactions.mjs";
import { standing, verdictLine, sumText, damageOffers } from "./verdict.mjs";

const ID = "saga-edition";
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const C = (key, data) => data ? game.i18n.format(`SAGA.Card.${key}`, data) : game.i18n.localize(`SAGA.Card.${key}`);

/** What is plain to see about a creature: where it is on the condition track, and its conditions. */
function stateOf(actor) {
  if ( !actor ) return [];
  const out = [];
  const step = actor.system?.condition ?? 0;
  if ( step > 0 ) out.push({ text: C("condition", { step: game.i18n.localize(`SAGA.Condition.${step}`) }), bad: true });
  for ( const id of (actor.statuses ?? []) ) {
    const known = CONFIG.statusEffects.find(s => s.id === id);
    if ( known ) out.push({ text: game.i18n.localize(known.name ?? known.label ?? id), bad: true });
  }
  return out;
}

/**
 * A message whose content its viewer may not see (a blind roll, a whisper they are not in): its title and nothing of what it came to.
 * Who rolled is the message's own header. Marked on the element, so that whatever else adds to cards can leave this one alone.
 */
export const hiddenFrom = message => message.isContentVisible === false;
function drawHidden(html, body, title) {
  html.classList.add("saga-card-message", "saga-card-hidden");
  html.dataset.sagaHidden = "1";
  body.innerHTML = `<div class="saga-card"><header class="sc-head"><b>${esc(title)}</b></header><p class="sc-quiet">${esc(game.i18n.localize("SAGA.Card.hidden"))}</p></div>`;
  return true;
}

/** Draw the card into a rendered message. Returns false when the message is not one of ours. */
export function drawCard(message, html) {
  const flags = message.flags?.[ID];
  const r = flags?.roll;
  if ( !r?.card ) return false;
  const body = html.querySelector(".message-content");
  if ( !body ) return false;
  if ( hiddenFrom(message) ) return drawHidden(html, body, r.card.title ?? "");
  const c = r.card, d = r.damageRoll ?? null, dmg = flags.damage ?? null;
  const actor = r.actor ? fromUuidSync(r.actor) : null;
  const gm = game.user.isGM, mine = !!actor?.isOwner, full = gm || mine;
  const st = standing(r);
  const area = (dmg?.area?.length ? dmg.area : r.area) ?? [];
  const many = area.length > 0;

  // The verdict: said to everyone, the number it was measured against only to the GM.
  let banner = "";
  if ( !c.damageOnly && (st.good !== null) && !many ) {
    const what = r.verdict.kind === "attack" ? (st.good ? (c.crit ? "crit" : "hit") : "miss") : r.verdict.kind === "versus" ? (st.good ? "beats" : "fails") : (st.good ? "success" : "failure");
    const against = r.verdict.kind === "dc" ? C("dc", { dc: st.dc }) : gm ? `${esc(st.name)} · ${esc(st.label)} ${st.defense}` : esc(st.name);
    const margin = gm ? ` <small>${st.by >= 0 ? "+" : "−"}${Math.abs(st.by)}</small>` : "";
    banner = `<p class="sc-verdict ${st.good ? "good" : "bad"}${c.crit && st.good ? " crit" : ""}"><b>${C(what)}</b><span>${against}${margin}</span></p>`;
  }
  else if ( c.banner && !c.damageOnly ) banner = `<p class="sc-verdict note"><b>${esc(c.banner)}</b></p>`;

  // The two figures.
  const dieText = sumText(r);
  const checkCell = c.damageOnly ? "" : `<div class="sc-cell"><span class="sc-l">${C(c.attack ? "attack" : "check")}</span><b class="sc-n">${r.total}</b>${full && dieText ? `<small>${esc(dieText)}</small>` : ""}</div>`;
  const kinds = damageOffers(r);
  const labels = { normal: "rollDamage", second: "rollSecond", crit: "rollCrit" };
  const typeText = d ? [...new Set(d.types ?? [])].filter(type => !String(type).startsWith("tag:")).map(type => game.i18n.localize(`SAGA.DamageType.${type}`)).concat(d.whole ? [C("whole")] : d.crit ? [C("doubled")] : []).join(", ") : "";
  const damageCell = d
    ? `<div class="sc-cell"><span class="sc-l">${C("damage")}</span><b class="sc-n dm">${d.total}</b><small>${esc([full ? d.formula : "", typeText].filter(Boolean).join(" · "))}</small></div>`
    : (kinds.length ? `<div class="sc-cell sc-todo"><span class="sc-l">${C("damage")}</span>${mine
        ? kinds.map(kind => `<button type="button" class="sc-roll" data-saga-damage="${kind}">${C(labels[kind])}</button>`).join("")
        : `<small>${C("notRolled")}</small>`}</div>` : "");

  // A Force power's damage is rolled from its card too.
  const power = flags.power?.dice ? flags.power : null;
  const powerCell = (!d && power) ? `<div class="sc-cell sc-todo"><span class="sc-l">${C("damage")}</span>${mine
    ? `<button type="button" class="sc-roll" data-saga-power-damage="${power.half ? "half" : "full"}">${esc(C(power.half ? "rollHalf" : "rollDice", { dice: power.dice }))}</button>` : `<small>${C("notRolled")}</small>`}</div>` : "";
  // A vehicle's weapon: its damage, or a tractor beam's hold, from the shot's card.
  const shot = flags.vehicleShot ?? null;
  const shotLabels = { hit: "rollDamage", crit: "rollCrit", half: "rollHalfOnly" };
  const shotCell = (!d && shot && !shot.negated && (shot.tractor || (shot.kinds ?? ["hit"]).length)) ? `<div class="sc-cell sc-todo"><span class="sc-l">${C(shot.tractor ? "tractor" : "damage")}</span>${mine
    ? (shot.tractor ? `<button type="button" class="sc-roll" data-saga-vehicle-tractor="1">${C("grapple")}</button>`
      : (shot.kinds ?? ["hit"]).map(kind => `<button type="button" class="sc-roll" data-saga-vehicle-damage="${kind}">${C(shotLabels[kind])}</button>`).join(""))
    : `<small>${C("notRolled")}</small>`}</div>` : "";
  // What came of it, for everyone: the result a power reached and what that does.
  const outcome = (c.outcome?.length || c.text || c.special) ? `<div class="sc-out">${(c.outcome ?? []).map(line => `<p>${esc(String(line).charAt(0).toUpperCase() + String(line).slice(1))}</p>`).join("")}${c.text ? `<p class="sc-text">${esc(c.text)}</p>` : ""}${c.special ? `<p class="sc-quiet">${esc(c.special)}</p>` : ""}</div>` : "";

  // The creature aimed at: what anyone at the table can see of it.
  const target = r.verdict?.target ? fromUuidSync(r.verdict.target) : null;
  const tags = [...stateOf(target), ...(full ? (c.tags ?? []) : []).map(text => ({ text })), ...((r.history ?? []).map(h => ({ text: h.tag })).filter(t => t.text))];
  const tagLine = tags.length ? `<p class="sc-tags">${tags.map(t => `<span class="${t.bad ? "bad" : ""}">${esc(t.text)}</span>`).join("")}</p>` : "";

  // An area: one line for each creature in it. (Whoever has been given its share is marked, and left out of Apply to all.)
  const had = t => (dmg?.taken ?? []).includes(`${t.scene}.${t.token}`), waits = area.some(t => (t.amount > 0) && !had(t));
  const rows = many ? `<div class="sc-rows">${area.map((t, i) => {
    const hit = r.noDamage ? areaReaches(t, r) : (t.share !== "none");
    const them = game.scenes.get(t.scene)?.tokens.get(t.token)?.actor, taken = had(t);
    return `<div class="sc-row"><b>${esc(t.name)}</b><span class="${hit ? "good" : "bad"}">${t.label ? esc(t.label) : r.noDamage ? game.i18n.localize(`SAGA.Area.${(t.cover === "total") ? "share.outside" : areaReaches(t, r) ? "share.inside" : "miss"}`) : game.i18n.localize(`SAGA.Area.share.${t.share}`)}${("amount" in t) ? ` · ${t.amount}` : ""}${(t.more && t.amount) ? ` <small>${esc(game.i18n.format("SAGA.Template.twoMore", { n: t.more }))}</small>` : ""}${t.note ? ` <small>${esc(t.note)}</small>` : ""}</span>
      ${("amount" in t) && them?.isOwner ? `<button type="button" class="sc-key" data-saga-apply-one="${i}">${taken ? '<i class="fa-solid fa-check" inert></i> ' : ""}${C(taken ? "applyAgain" : "apply")}</button>` : ""}</div>`;
  }).join("")}</div>` : (c.areaKind ? `<p class="sc-quiet">${game.i18n.localize("SAGA.Area.nobody")}</p>` : "");

  // Applying the damage.
  // To the creature the roll was made against; with none, to whoever is targeted when the button is pressed.
  const who = dmg?.targets?.length ? "targets" : "targeted";
  // (Offered only to someone who may apply it to at least one of the creatures it is for.)
  const runs = t => !!game.scenes.get(t.scene)?.tokens.get(t.token)?.actor?.isOwner;
  const mayApply = many ? area.some(runs) : ((who === "targeted") || (dmg?.targets ?? []).some(runs));
  // (Those it was for have had it, or it missed: it is no longer the thing to do next.)
  const given = (who === "targets") && dmg.targets.every(had), missed = (r.verdict?.kind === "attack") && (st.good === false);
  const applyRow = (!dmg || !mayApply) ? "" : many
    ? `<div class="sc-apply"><button type="button" class="sc-main" data-saga-apply-area="1"${(dmg.taken?.length && !waits) ? " disabled" : ""}>${C("applyAll")}</button></div>`
    : `<div class="sc-apply"><button type="button" class="${(given || missed) ? "sc-key" : "sc-main"}" data-saga-apply-damage="full" data-who="${who}" data-tooltip="${esc(C(who === "targets" ? "toTargets" : "toTargeted"))}">${given ? '<i class="fa-solid fa-check" inert></i> ' : ""}${given ? C("applyAgain") : C("applyN", { n: dmg.total })}</button>
        <button type="button" class="sc-key" data-saga-apply-damage="half" data-who="${who}">${C("half")}</button></div>`;

  // Ways to change the roll, for whoever made it.
  const rerolls = (mine && !c.damageOnly) ? (r.check?.rerolls ?? []).map((o, i) => `<button type="button" class="sc-minor" data-saga-reroll="${i}" data-tooltip="${esc(o.label)}">${esc((o.keep === "add") ? game.i18n.format("SAGA.Check.addButton", { source: o.source, bonus: o.bonus ?? 0 }) : C("reroll", { source: o.costsForce ? game.i18n.format("SAGA.Check.forAPoint", { source: o.source }) : o.source }))}</button>`) : [];
  const force = (mine && !c.damageOnly && actor?.system?.forcePoints) ? [`<button type="button" class="sc-minor" data-saga-force="1">${C("forcePoint")}</button>`] : [];
  const offers = mine ? (r.offers ?? []).map((o, i) => `<button type="button" class="sc-key" data-saga-offer="${i}">${esc(o.label)}</button>`) : [];
  // Lightsaber attacks a power grants, while any are left.
  const pw = message.flags?.["saga-edition"]?.power;
  const left = (mine && pw?.attacks) ? pw.attacks - (pw.attacksMade ?? 0) : 0;
  const strikes = (left > 0) ? [`<button type="button" class="sc-key" data-saga-power-attack="1" data-tooltip="${esc(game.i18n.localize("SAGA.ForcePower.attackTip"))}">${esc((pw.attacks > 1)
    ? game.i18n.format("SAGA.ForcePower.attackButtonOf", { n: (pw.attacksMade ?? 0) + 1, of: pw.attacks }) : (pw.attackLabel || game.i18n.localize("SAGA.ForcePower.attackButton")))}</button>`] : [];
  // What this attack sets off, for the one who made it and the one it was made against.
  const all = c.attack ? cardOffers(message) : [], answers = answersOn(message).length;
  const after = all.filter(o => !o.answer).map(o => `<button type="button" class="sc-key" data-saga-card-trigger="${esc(JSON.stringify({ actor: o.actor, other: o.other, item: o.item, index: o.index }))}">${esc(o.label)}</button>`);
  // What the one attacked may answer with is a list of its own, opened from here or by a right-click (reactions.mjs).
  const answer = answers ? [`<button type="button" class="sc-answers" data-saga-tray aria-expanded="false" aria-label="${esc(game.i18n.format("SAGA.Hud.reactions", { n: answers }))}" data-tooltip="${esc(game.i18n.format("SAGA.Hud.reactions", { n: answers }))}"><i class="fa-solid fa-reply" inert></i> ${answers}</button>`] : [];
  // Somebody else's Force Point, on a roll of an ally's near them.
  const lenders = (!c.damageOnly && !r.forced && actor && r.targets?.length) ? lendersFor(actor, r) : [];
  const lent = lenders.map(a => `<button type="button" class="sc-minor" data-saga-lend="${esc(a.uuid)}">${esc(C("lendForce", { name: a.name }))}</button>`);
  const foot = [...lent, ...strikes, ...offers, ...after, ...rerolls, ...force, ...answer];

  // What it is made of: for the GM and for whoever rolled.
  const lines = [...(c.lines ?? [])];
  if ( (r.verdict?.line >= 0) && (r.verdict.line < lines.length) ) lines[r.verdict.line] = verdictLine(r);
  const made = full ? [...lines, ...(c.notes ?? []), ...(r.history ?? []).map(h => h.line).filter(Boolean), ...(d?.notes ?? [])] : [];
  const remember = full ? (c.remember ?? []) : [];
  const breakdown = (made.length || remember.length) ? `<details class="sc-more"><summary>${C("breakdown")}</summary>
    ${made.length ? `<ul>${made.map(line => `<li>${esc(line)}</li>`).join("")}</ul>` : ""}
    ${remember.length ? `<p class="sc-l">${game.i18n.localize("SAGA.Check.remember")}</p><ul>${remember.map(line => `<li>${esc(line)}</li>`).join("")}</ul>` : ""}</details>` : "";

  // (What came of the roll stands in one box that carries Foundry's own class for a roll's block: Dice So Nice keeps such a block back
  // while dice added to a card already there are still rolling: damage, a reroll.)
  html.classList.add("saga-card-message");
  body.innerHTML = `<div class="saga-card">
    <header class="sc-head"><b>${esc(c.title)}</b>${(c.sub && (c.sub !== message.speaker?.alias) && (c.sub !== message.alias)) ? `<small>${esc(c.sub)}</small>` : ""}</header>
    <div class="sc-result dice-roll">
    ${banner}
    ${(checkCell || damageCell || powerCell || shotCell) ? `<div class="sc-cells">${checkCell}${damageCell}${powerCell}${shotCell}</div>` : ""}
    ${outcome}${tagLine}${rows}${applyRow}
    ${foot.length ? `<div class="sc-foot saga-card-buttons">${foot.join("")}</div>` : ""}
    ${breakdown}
    </div>
  </div>`;
  return true;
}

/** A hazard's card: its attack and damage once, then a line for each creature it was set against. */
export function drawHazard(message, html) {
  const k = message.flags?.[ID]?.hazardCard;
  const body = html.querySelector(".message-content");
  if ( !k || !body ) return false;
  if ( hiddenFrom(message) ) return drawHidden(html, body, k.hazard?.name ?? "");
  const gm = game.user.isGM;
  const H = (key, data) => data ? game.i18n.format(`SAGA.Hazard.${key}`, data) : game.i18n.localize(`SAGA.Hazard.${key}`);
  const a = k.attack, dm = k.damage, said = k.said ?? {};
  const cells = [
    a ? `<div class="sc-cell"><span class="sc-l">${C("attack")}</span><b class="sc-n">${a.total}</b><small>${esc([gm ? `${a.natural} ${a.bonus >= 0 ? "+" : "\u2212"} ${Math.abs(a.bonus)}` : "", C("against", { defense: a.defense })].filter(Boolean).join(" \u00b7 "))}</small></div>` : "",
    dm ? `<div class="sc-cell"><span class="sc-l">${C("damage")}</span><b class="sc-n dm">${dm.total}</b><small>${esc([gm ? dm.formula : "", ...(said.ignores ?? [])].filter(Boolean).join(" \u00b7 "))}</small></div>` : ""
  ].filter(Boolean);
  const rows = (k.rows ?? []).map(r => {
    // (from: the immunity that turned it away; older cards kept it in by.)
    const from = r.from ?? ((typeof r.by === "string") ? r.by : "");
    const what = r.spared ? H("spared") : r.immune ? `${H("immune")}${from ? ` (${from})` : ""}` : a ? C(r.hit ? "hit" : "miss") : H("affected");
    // (Its attack counted for more or less against this creature: said.)
    const counted = (a && !r.immune && Number.isFinite(r.total) && (r.total !== a.total)) ? ` <small>${esc(H("countsAs", { n: r.total }))}</small>` : "";
    return `<div class="sc-row"><b>${esc(r.name)}</b><span class="${r.immune ? "" : r.hit ? "bad" : "good"}">${esc(what)}${counted}${(gm && a && !r.immune && Number.isFinite(r.defense)) ? ` <small>${r.defense}</small>` : ""}${r.amount ? ` \u00b7 ${r.amount}` : ""}${(r.more && r.amount) ? ` <small>${esc(game.i18n.format("SAGA.Template.twoMore", { n: r.more }))}</small>` : ""}${r.reason ? ` <small>${esc(game.i18n.localize(`SAGA.Area.reason.${r.reason}`))}</small>` : ""}${r.also?.length ? ` \u00b7 ${esc(r.also.join("; "))}` : ""}</span></div>`;
  }).join("") || (k.nobody ? `<p class="sc-quiet">${esc(game.i18n.localize("SAGA.Area.nobody"))}</p>` : "");
  const out = [said.onHit ? [H("onHit"), said.onHit] : null, said.onMiss ? [H("onMiss"), said.onMiss] : null, said.recurs ? [H("recurs"), said.recurs] : null, said.then ? [H("thenLabel"), said.then] : null, said.thing ? [H("theThing"), said.thing] : null].filter(Boolean);
  const foot = [
    k.applied ? "" : `<button type="button" class="sc-main" data-saga-hazard-apply="1">${esc(H("apply"))}</button>`,
    ...(k.skills ?? []).map((s, i) => `<button type="button" class="sc-key" data-saga-hazard-skill="${s.i ?? i}" data-tooltip="${esc(s.tip)}">${esc(s.label)}</button>`),
    ...((gm ? k.saidRiders : null) ?? []).map(x => `<button type="button" class="sc-minor" data-saga-hazard-said="${x.i}">${esc(x.label)}</button>`),
    k.join ? `<button type="button" class="sc-minor" data-saga-hazard-join="1" data-tooltip="${esc(H("joinTip"))}">${esc(H("join"))}</button>` : "",
    k.endAction ? `<button type="button" class="sc-key" data-saga-hazard-end="1">${esc(H("endBy", { action: game.i18n.localize(`SAGA.Action.${k.endAction}`) }))}</button>` : "",
    (k.then?.name && gm) ? `<button type="button" class="sc-minor" data-saga-hazard-then="1">${esc(H("thenButton", { name: k.then.name }))}</button>` : ""
  ].filter(Boolean);
  html.classList.add("saga-card-message");
  body.innerHTML = `<div class="saga-card">
    <header class="sc-head"><b>${esc(k.hazard.name)}${(k.spent > 1) ? ` \u00d7 ${k.spent}` : ""}</b><small>${esc([said.cl, said.variant, k.again ? H("again") : ""].filter(Boolean).join(" \u00b7 "))}</small></header>
    ${cells.length ? `<div class="sc-cells">${cells.join("")}</div>` : ""}
    ${rows ? `<div class="sc-rows">${rows}</div>` : ""}
    ${(out.length || said.special) ? `<div class="sc-out">${out.map(([label, text]) => `<p><span class="sc-l">${esc(label)}</span> ${esc(text)}</p>`).join("")}${said.special ? `<p class="sc-quiet">${esc(said.special)}</p>` : ""}</div>` : ""}
    ${foot.length ? `<div class="sc-foot saga-card-buttons">${foot.join("")}</div>` : ""}
  </div>`;
  return true;
}
