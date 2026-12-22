/**
 * Skill challenges: so many successes before three failures, by whatever skills the characters think of.
 *
 * The GM starts one from the scene controls: its name, its challenge level and how complex it is. A card in the chat keeps the
 * count. Whoever takes part presses Act, says which skill and how hard it is; the DC follows from the challenge level. The
 * check is an ordinary one, and its result is counted by the GM's client, again whenever the result changes.
 *
 * What talents of characters do in one: rule flags "challengeLead" (+2 on the next check with another skill after a success),
 * "challengeLearn" (the next ally to act, with another skill, has +2 after a failure), "challengeLuck" (an ally's next check
 * with the same skill is rolled twice after a failure), "challengeBoon" (a Force Point spent on a check that failed comes back).
 *
 * The GM may say that a failure by 10 or more counts as two, and that a success by 5 or more may take a failure away instead.
 * "challengeSafe": once, such a failure counts as one. "challengeRecover": once, such a success may be had though the challenge
 * does not say so. "challengeRetry": once, the check that brought the last failure is rolled again and the better kept.
 *
 * The pure parts touch nothing of Foundry and can be tested on their own.
 */
import { SAGA } from "./config.mjs";
import { relay, onRelay } from "./relay.mjs";

const ID = "saga-edition";
const C = (key, data) => data ? game.i18n.format(`SAGA.Challenge.${key}`, data) : game.i18n.localize(`SAGA.Challenge.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));

/** The DC of a check in a challenge of this level. @param {string} how  easy, medium, moderate, hard, heroic */
export function challengeDc(cl, how, table = SAGA.challenge.dcs) {
  const row = [...table].reverse().find(r => cl >= r.from) ?? table[0];
  return row.dc[Math.max(0, SAGA.challenge.difficulties.indexOf(how))];
}

/** How a challenge stands after these acts. @param {{ok: boolean, twice: boolean, mend: boolean}[]} acts   twice: a failure that counts as two; mend: a success that took a failure away instead */
export function standingOf(need, acts, most = SAGA.challenge.failures) {
  let won = 0, lost = 0;
  for ( const a of acts ) { if ( (won >= need) || (lost >= most) ) break; if ( a.mend ) lost = Math.max(0, lost - 1); else if ( a.ok ) won++; else lost += a.twice ? 2 : 1; }
  lost = Math.min(lost, most);
  return { won, lost, over: (won >= need) ? "won" : (lost >= most) ? "lost" : "" };
}

/**
 * What earlier acts give the next one by this character with this skill.
 * @param {{actor, skill, ok, lead, learn, luck}[]} acts   In order; lead, learn and luck: the talents of whoever acted
 * @returns {{bonus: number, why: string, twice: boolean, whose: string}}
 */
export function giftsFor(acts, actor, skill) {
  const own = acts.filter(a => a.actor === actor).at(-1), last = acts.at(-1);
  const lead = !!own?.ok && own.lead && (own.skill !== skill), learn = !!last && !last.ok && last.learn && (last.actor !== actor) && (last.skill !== skill);
  // (Luck waits for the next time the one it was given to uses that skill.)
  const luck = acts.findLastIndex(a => !a.ok && a.luck && (a.luckFor ? a.luckFor === actor : a.actor !== actor) && (a.skill === skill));
  const used = (luck >= 0) && acts.slice(luck + 1).some(a => (a.actor === actor) && (a.skill === skill));
  return { bonus: (lead || learn) ? 2 : 0, why: lead ? "lead" : learn ? "learn" : "", twice: (luck >= 0) && !used };
}

/* -------------------------------------------- */

/** Put one in the chat. @param {Actor[]} who  those who may take part */
export const createChallenge = ({ name, cl, need, catastrophe = false, recovery = false }, who) => foundry.documents.ChatMessage.implementation.create({ speaker: { alias: C("title") }, content: "<div class=\"saga-challenge\"></div>",
  flags: { [ID]: { challenge: { name: name || C("title"), cl, need, catastrophe, recovery, acts: [], actors: who.map(a => ({ uuid: a.uuid, name: a.name })) } } } });

/** The GM starts one. */
export async function startChallenge() {
  if ( !game.user.isGM ) return;
  const chosen = canvas?.tokens?.controlled?.map(t => t.actor).filter(a => a?.system?.skills) ?? [], players = game.users.filter(u => !u.isGM && u.character?.system?.skills).map(u => u.character);
  const who = [...new Set(chosen.length ? chosen : players)];
  if ( !who.length ) return ui.notifications.warn(C("nobody"));
  const level = Math.max(1, Math.round(who.reduce((sum, a) => sum + (a.system.level ?? 1), 0) / who.length));
  const picked = await foundry.applications.api.DialogV2.prompt({ window: { title: C("start"), icon: "fa-solid fa-list-check" }, classes: ["saga", "saga-roll-window"], position: { width: 420 }, rejectClose: false,
    content: `<div class="saga-roll-dialog"><div class="form-group"><label>${esc(C("name"))}</label><div class="form-fields"><input type="text" name="name" autofocus></div></div>
      <div class="form-group"><label>${esc(C("cl"))}</label><div class="form-fields"><input type="number" name="cl" value="${level}" min="1" max="20" step="1"></div></div>
      <fieldset><legend>${esc(C("complexity"))}</legend><div class="saga-pills">${SAGA.challenge.successes.map((n, i) => `<label class="saga-pill"><input type="radio" name="need" value="${n}"${i ? "" : " checked"}><span>${esc(C("needs", { n }))}</span></label>`).join("")}</div></fieldset>
      <div class="saga-pills">${["catastrophe", "recovery"].map(k => `<label class="saga-pill" data-tooltip="${esc(C(`${k}Tip`))}"><input type="checkbox" name="${k}"><span>${esc(C(k))}</span></label>`).join("")}</div></div>`,
    ok: { label: C("begin"), callback: (event, button) => { const f = button.form.elements; return { name: f.name.value.trim(), cl: Number(f.cl.value) || 1, need: Number(f.need.value), catastrophe: f.catastrophe.checked, recovery: f.recovery.checked }; } } });
  if ( !picked ) return;
  return createChallenge(picked, who);
}

/** One of those taking part does something about it. */
async function act(message, actor) {
  const ch = message.flags[ID].challenge, options = SAGA.challenge.difficulties.map(k => `<option value="${k}"${(k === "medium") ? " selected" : ""}>${esc(C(`how.${k}`))} (${challengeDc(ch.cl, k)})</option>`).join("");
  const skills = Object.keys(SAGA.skills).sort((a, b) => (actor.system.skills[b]?.total ?? 0) - (actor.system.skills[a]?.total ?? 0));
  const picked = await foundry.applications.api.DialogV2.prompt({ window: { title: ch.name }, classes: ["saga", "saga-roll-window"], position: { width: 400 }, rejectClose: false,
    content: `<div class="saga-roll-dialog"><div class="form-group"><label>${esc(C("skill"))}</label><div class="form-fields"><select name="skill">${skills.map(k => `<option value="${k}">${esc(game.i18n.localize(`SAGA.Skill.${k}`))} ${actor.system.skills[k].total >= 0 ? "+" : "\u2212"}${Math.abs(actor.system.skills[k].total)}</option>`).join("")}</select></div></div>
      <div class="form-group"><label>${esc(C("difficulty"))}</label><div class="form-fields"><select name="how">${options}</select></div></div></div>`,
    ok: { label: C("roll"), callback: (event, button) => ({ skill: button.form.elements.skill.value, how: button.form.elements.how.value }) } });
  if ( !picked ) return;
  const { promptCheck } = await import("./rolls.mjs"), s = actor.system.skills[picked.skill], dc = challengeDc(ch.cl, picked.how), g = giftsFor(ch.acts, actor.uuid, picked.skill);
  return promptCheck(actor, { mod: s.total, flavor: `${game.i18n.localize(`SAGA.Skill.${picked.skill}`)}: ${ch.name}`, targets: [`skill.${picked.skill}`, "skill.all"], untrained: !s.trained,
    use: { call: `challenge:${message.id}:${picked.skill}`, tags: ["skill challenge"], twice: g.twice ? C("luck") : "", resolve: () => ({ dc: { value: dc, label: C(`how.${picked.how}`) }, notes: [], fixed: g.bonus ? [{ value: g.bonus, label: C(g.why) }] : [], outcome: null, gains: null }) } });
}

/** A check made in one was rolled, or its result changed: the count follows. Run by the GM's client. */
async function count(roll) {
  const r = roll.flags?.[ID]?.roll, [kind, id, skill] = String(r?.call ?? "").split(":");
  if ( (kind !== "challenge") || !game.users.activeGM?.isSelf ) return;
  const message = game.messages.get(id), ch = message?.flags?.[ID]?.challenge, actor = fromUuidSync(r.actor);
  if ( !ch || !actor || (r.verdict?.kind !== "dc") ) return;
  const by = r.total - r.verdict.dc, ok = by >= 0, acts = foundry.utils.deepClone(ch.acts), had = acts.find(a => a.roll === roll.id), has = rule => !!actor.system.rules?.has(rule);
  if ( had && (had.by === by) && (had.forced === !!r.forced) ) return;
  if ( had ) Object.assign(had, { ok, by, forced: !!r.forced, mend: had.mend && ok && (by >= 5) });
  else acts.push({ roll: roll.id, actor: r.actor, name: actor.name, skill, ok, by, forced: !!r.forced, lead: has("challengeLead"), learn: has("challengeLearn"), luck: has("challengeLuck") });
  // A failure by 10 or more counts as two, where the GM has said so; one of those each challenge as one, for who has that.
  const now = acts.find(a => a.roll === roll.id), dire = !ok && ch.catastrophe && (by <= -10);
  now.spared = dire && has("challengeSafe") && !acts.some(a => (a !== now) && a.spared && (a.actor === r.actor));
  now.twice = dire && !now.spared;
  await message.update({ [`flags.${ID}.challenge.acts`]: acts });
  // Failed with a Force Point on it: the point comes back, to one who has that.
  const it = acts.find(a => a.roll === roll.id);
  if ( !ok && r.forced && has("challengeBoon") && !it.boon ) {
    it.boon = true;
    await message.update({ [`flags.${ID}.challenge.acts`]: acts });
    await actor.update({ "system.forcePoints.value": (actor.system.forcePoints?.value ?? 0) + 1 });
  }
}

/** What may be done about the last act: a failure taken away instead of a success, or the check that brought the last failure rolled again. */
function remedies(ch) {
  const last = ch.acts.at(-1), who = last ? fromUuidSync(last.actor) : null, before = standingOf(ch.need, ch.acts.slice(0, -1)), st = standingOf(ch.need, ch.acts), out = [];
  if ( !last ) return out;
  if ( last.ok && !last.mend && (last.by >= 5) && before.lost && who?.isOwner && (ch.recovery || (who.system.rules?.has("challengeRecover") && !ch.acts.some(a => a.lent && (a.actor === last.actor)))) ) out.push({ key: "mend", label: C("mend") });
  if ( !last.ok && (st.over === "lost") ) for ( const p of ch.actors ) {
    const a = fromUuidSync(p.uuid);
    if ( a?.isOwner && a.system.rules?.has("challengeRetry") && !ch.acts.some(x => x.retriedBy === p.uuid) ) out.push({ key: "retry", by: p.uuid, label: C("retry", { name: a.name }) });
  }
  return out;
}

/** Do it: the GM's client keeps the count. */
async function remedy(message, how) {
  const last = message.flags[ID].challenge.acts.at(-1);
  if ( how.key === "mend" ) return relay("challengeAct", { message: message.id, roll: last.roll, change: { mend: true, lent: !message.flags[ID].challenge.recovery } });
  const r = game.messages.get(last.roll)?.flags?.[ID]?.roll, die = await new foundry.dice.Roll("1d20").evaluate(), better = Math.max(0, die.total - (r?.natural ?? 0));
  await relay("challengeAct", { message: message.id, roll: last.roll, change: { retriedBy: how.by } });
  return relay("changeRoll", { message: last.roll, gift: { amount: better, natural: Math.max(die.total, r?.natural ?? 0), line: game.i18n.format("SAGA.Trigger.madeReroll", { source: how.label, first: r?.natural ?? 0, second: die.total }), source: how.label } });
}

function draw(message, html) {
  const ch = message.flags?.[ID]?.challenge, box = html.querySelector(".saga-challenge");
  if ( !ch || !box ) return;
  const st = standingOf(ch.need, ch.acts), pips = (n, of, cls) => Array.from({ length: of }, (unused, i) => `<i class="pip ${i < n ? cls : ""}" inert></i>`).join("");
  html.classList.add("saga-card-message");
  box.innerHTML = `<div class="saga-card"><header class="sc-head"><b>${esc(ch.name)}</b><small>CL ${ch.cl}</small></header>
    <div class="sc-rows"><div class="sc-row"><b>${esc(C("successes"))}</b><span class="pips">${pips(st.won, ch.need, "good")}</span><span class="sc-fig">${st.won}/${ch.need}</span></div><div class="sc-row"><b>${esc(C("failures"))}</b><span class="pips">${pips(st.lost, SAGA.challenge.failures, "bad")}</span><span class="sc-fig">${st.lost}/${SAGA.challenge.failures}</span></div>
      ${ch.acts.map(a => `<div class="sc-row"><span>${esc(a.name)}: ${esc(game.i18n.localize(`SAGA.Skill.${a.skill}`))}</span><span class="${a.ok ? "good" : "bad"}">${esc(C(a.mend ? "mended" : a.twice ? "twoFailures" : a.ok ? "success" : "failure"))}</span></div>`).join("")}</div>
    ${st.over ? `<p class="sc-verdict ${st.over === "won" ? "good" : "bad"}"><b>${esc(C(st.over))}</b></p>` : `<div class="sc-foot saga-card-buttons">${ch.actors.filter(a => fromUuidSync(a.uuid)?.isOwner).map(a => `<button type="button" class="sc-key" data-act="${esc(a.uuid)}">${esc(C("act", { name: a.name }))}</button>`).join("")}</div>`}</div>`;
  for ( const button of box.querySelectorAll("[data-act]") ) button.addEventListener("click", () => { const actor = fromUuidSync(button.dataset.act); if ( actor?.isOwner ) act(message, actor); });
  const may = remedies(ch);
  if ( may.length ) box.querySelector(".saga-card").insertAdjacentHTML("beforeend", `<div class="sc-foot saga-card-buttons">${may.map((m, n) => `<button type="button" class="sc-key" data-remedy="${n}">${esc(m.label)}</button>`).join("")}</div>`);
  for ( const button of box.querySelectorAll("[data-remedy]") ) button.addEventListener("click", () => { button.disabled = true; remedy(message, may[Number(button.dataset.remedy)]); });
}

export function registerChallenges() {
  onRelay("challengeAct", async ({ message, roll, change }) => { const m = game.messages.get(message), acts = foundry.utils.deepClone(m?.flags?.[ID]?.challenge?.acts ?? []), it = acts.find(a => a.roll === roll); if ( it ) { Object.assign(it, change); await m.update({ [`flags.${ID}.challenge.acts`]: acts }); } });
  Hooks.on("renderChatMessageHTML", draw);
  Hooks.on("createChatMessage", count);
  Hooks.on("updateChatMessage", count);
  Hooks.on("getSceneControlButtons", controls => {
    const tools = controls.tokens?.tools;
    if ( !tools || !game.user.isGM ) return;
    tools.sagaChallenge = { name: "sagaChallenge", title: "SAGA.Challenge.start", icon: "fa-solid fa-list-check", order: Object.keys(tools).length, button: true, visible: true, onChange: () => startChallenge() };
  });
}
