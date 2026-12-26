/**
 * A skill challenge being played. One at a time, in the world setting "challengeRun" (see challenge.mjs for what is in it), kept by the GM's client.
 * The panel is on everyone's screen, unless the challenge is secret; then only the GM has it.
 *
 * The table talks: a player says aloud what their hero does. The GM clicks the hero, picks what may be rolled for it, how hard it is and what speaks
 * for or against it, and only then does that player have something to press. Players are never shown a list of skills.
 *
 *     An ask, what the GM has called for: { id, actor, name, keys, aid: uuid, learn, dc, label, bonus, why, note }
 *         keys   what may be rolled for it: skills, "ability.str", or "attack:<item id>"; aid: whom it helps (against 10); learn: it only informs
 *         note   a line for the story, if the GM wants one
 *     pic: { src, stage }: the picture the GM has put up, until the next scene brings its own.
 *     A roll belongs to an ask by its call, "challenge:<run>:<ask>:<key>". A roll made without one may be counted by the GM.
 */
import { sfx } from "./sounds.mjs";
import { SAGA } from "./config.mjs";
import { relay, onRelay } from "./relay.mjs";
import { addTool } from "./toolbar.mjs";
import * as C from "./challenge.mjs";

const ID = "saga-edition";
export const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
export const T = (key, data) => data ? game.i18n.format(`SAGA.Challenge.${key}`, data) : game.i18n.localize(`SAGA.Challenge.${key}`);
export const chip = (on, attrs, label, more = "") => `<button type="button" class="saga-chip${more}${on ? " on" : ""}" ${attrs}><span>${label}</span></button>`;
export const signed = n => (n < 0) ? `−${Math.abs(n)}` : `+${n}`;
export const skillName = key => game.i18n.localize(`SAGA.Skill.${key}`);
const uid = () => foundry.utils.randomID(8);
const R = () => SAGA.challenge;

export const running = () => { try { const r = game.settings.get(ID, "challengeRun"); return r?.id ? foundry.utils.deepClone(r) : null; } catch { return null; } };
let queue = Promise.resolve();
/** Change what is kept, one change after another. Only on the GM's client. */
const change = fn => queue = queue.then(async () => { const run = running(); if ( run && ((await fn(run)) !== false) ) await game.settings.set(ID, "challengeRun", run); }).catch(err => console.error(`${ID} | challenge`, err));

/* -------------------------------------------- */
/*  What is rolled                              */
/* -------------------------------------------- */

/** The name of what is rolled, and their bonus with it. */
export function keyOf(actor, key) {
  if ( !key ) return { name: "", mod: 0, targets: [] };
  const s = actor?.system;
  if ( key.startsWith("ability.") ) { const k = key.slice(8); return { name: game.i18n.localize(SAGA.abilities[k]), mod: s ? s.abilities[k].mod + s.conditionPenalty + (s.modifiers.totals[key] ?? 0) : 0, targets: [key] }; }
  if ( key.startsWith("attack:") ) { const w = actor?.items.get(key.slice(7)), n = w ? attackOf(actor, w) : null; return { name: w?.name ?? T("attack"), mod: n?.attack ?? 0, targets: [`attack.${n?.kind ?? "melee"}`, "attack.all"] }; }
  return { name: skillName(key), mod: s?.skills?.[key]?.total ?? 0, targets: [`skill.${key}`, "skill.all"], untrained: !s?.skills?.[key]?.trained };
}
let numbers = null;
const attackOf = (actor, w) => { try { return numbers?.(actor, w) ?? null; } catch { return null; } };

/** What an opponent's check or defence makes the DC. how: a defence, or "roll" with the skill vs. */
export async function foeDc(foe, how, vs, { dice = true } = {}) {
  const actor = foe?.uuid ? await fromUuid(foe.uuid).catch(() => null) : null;
  if ( !actor ) return 0;
  if ( how !== "roll" ) return actor.system.defenses?.[how]?.total ?? 0;
  const mod = actor.system.skills?.[vs]?.total ?? 0;
  return mod + (dice ? (await new foundry.dice.Roll("1d20").evaluate()).total : 10);
}
export const foeOf = fx => fx.opposed?.foe ?? fx.antagonist?.foe ?? null;

/** Someone pays for something: a second wind, a Force Point, a step of condition, or damage. */
async function pay(actors, cost, dice) {
  const said = [];
  for ( const a of actors ) {
    const s = a.system;
    if ( cost === "wind" ) { if ( s.secondWind.used < s.secondWind.max ) await a.update({ "system.secondWind.used": s.secondWind.used + 1 }); }
    else if ( cost === "force" ) await a.update({ "system.forcePoints.value": Math.max(0, s.forcePoints.value - 1) }, { sagaSpent: true });
    else if ( cost === "condition" ) await a.update({ "system.condition": Math.min(SAGA.conditionTrack.length - 1, s.condition + 1) });
    else if ( cost === "damage" ) {
      const roll = await new foundry.dice.Roll(foundry.dice.Roll.validate(dice) ? dice : "2d6").evaluate();
      await (await import("./damage.mjs")).applyDamageTo(a, roll.total, { from: running()?.ch.name ?? "" });
      said.push(`${a.name} (${roll.total})`); continue;
    }
    said.push(a.name);
  }
  if ( said.length && (cost !== "none") ) await post(`<p>${esc(T(`paid.${cost}`, { name: said.join(", ") }))}</p>`);
}
const post = content => foundry.documents.ChatMessage.implementation.create({ speaker: { alias: running()?.ch.name ?? T("title") }, content, ...(running()?.ch.secret ? { whisper: game.users.filter(u => u.isGM).map(u => u.id) } : {}) });

/* -------------------------------------------- */
/*  The GM's side                               */
/* -------------------------------------------- */

/** Start one. @param {Actor[]} actors  those who take part */
export async function begin(ch, actors) {
  if ( !game.user.isGM ) return;
  if ( !actors.length ) return ui.notifications.warn(T("nobody"));
  if ( running() && !(await foundry.applications.api.DialogV2.confirm({ window: { title: T("title") }, content: `<p>${esc(T("replace", { name: running().ch.name }))}</p>`, rejectClose: false })) ) return;
  const who = [];
  for ( const a of actors ) {
    const placed = game.combat?.started ? game.combat.combatants.find(c => c.actor?.uuid === a.uuid)?.initiative : null;
    who.push({ uuid: a.uuid, name: a.name, img: a.img, out: false, init: placed ?? ((a.system.skills?.initiative?.total ?? 0) + (await new foundry.dice.Roll("1d20").evaluate()).total) });
  }
  const copy = foundry.utils.deepClone(ch); copy.name ||= T("title");
  await game.settings.set(ID, "challengeRun", { id: uid(), ch: copy, who, log: [], asks: [], paid: [], since: Date.now() });
  openChallenge();
}

/** The GM calls for a check, or says that it simply works. word: { who, keys, how, vs, bonus, why, aid, learn, note } */
const call = ({ who, keys, how, vs, bonus, why, aid, learn, note }, auto = false) => change(async run => {
  const w = run.who.find(x => x.uuid === who), foe = foeOf(run.ch.stages[C.standing(run).stage].fx);
  if ( !w || (!keys.length && !auto) ) return false;
  const ask = { id: uid(), actor: who, name: w.name, keys, aid, learn: learn && !aid, bonus: Number(bonus) || 0, why: String(why ?? "").trim(), note: String(note ?? "").trim() };
  run.asks = run.asks.filter(a => a.actor !== who);
  if ( auto ) { run.log.push(aid ? { t: "aid", id: ask.id, actor: who, name: w.name, text: ask.note, whom: aid, skill: keys[0] ?? "", ok: true, amount: aidOf(fromUuidSync(who)) } : entryFor(ask, keys[0] ?? "", { auto: true, by: 0 })); return; }
  const dc = aid ? R().aidDc : R().difficulties.includes(how) ? C.challengeDc(run.ch.cl, how) : (how === "dc") ? Number(vs) : await foeDc(foe, how, vs);
  run.asks.push({ ...ask, dc: dc || C.challengeDc(run.ch.cl, "medium"), label: aid ? T("aided") : R().difficulties.includes(how) ? T(`how.${how}`) : (foe?.name ?? "") });
});
const rulesOf = uuid => { const has = r => !!fromUuidSync(uuid)?.system.rules?.has(r); return { lead: has("challengeLead"), learn: has("challengeLearn"), luck: has("challengeLuck"), safe: has("challengeSafe") }; };
const entryFor = (ask, key, more) => ({ t: "act", id: ask.id, actor: ask.actor, name: ask.name, skill: key, text: ask.note, ...rulesOf(ask.actor), ...more });

/** A roll was made, or its result changed: the count follows. */
async function count(message) {
  const r = message.flags?.[ID]?.roll;
  if ( !r || !game.users.activeGM?.isSelf ) return;
  const run = running(), [kind, of, id, ...rest] = String(r.call ?? "").split(":"), key = rest.join(":"), ask = (kind === "challenge") && (run?.id === of) ? run.asks.find(a => a.id === id) : null;
  if ( !run || (!ask && !run.log.some(e => e.roll === message.id)) ) return;
  let back = null;
  await change(now => {
    const mine = now.asks.find(a => a.id === id), had = now.log.find(e => e.roll === message.id);
    if ( mine && !had ) {
      now.asks = now.asks.filter(a => a !== mine);
      const by = r.total - mine.dc;
      if ( mine.learn ) return;
      if ( mine.aid ) now.log.push({ t: "aid", id, roll: message.id, actor: mine.actor, name: mine.name, text: mine.note, whom: mine.aid, skill: key, dc: mine.dc, ok: by >= 0, amount: aidOf(fromUuidSync(mine.actor)) });
      else now.log.push(entryFor(mine, key, { roll: message.id, dc: mine.dc, by, forced: !!r.forced }));
    } else if ( had ) {
      const by = r.total - had.dc;
      if ( (had.t === "aid") ? (had.ok === (by >= 0)) : ((had.by === by) && (had.forced === !!r.forced)) ) return false;
      if ( had.t === "aid" ) had.ok = by >= 0; else Object.assign(had, { by, forced: !!r.forced, mend: !!had.mend && (by >= 5), made: !!had.made && (by < 0) });
    } else return false;
    // Failed with a Force Point on it: the point comes back, to one who has that.
    const it = now.log.find(e => e.roll === message.id);
    if ( (it?.t === "act") && (it.by < 0) && it.forced && !it.boon && fromUuidSync(it.actor)?.system.rules?.has("challengeBoon") ) { it.boon = true; back = fromUuidSync(it.actor); }
  });
  if ( back ) await back.update({ "system.forcePoints.value": (back.system.forcePoints?.value ?? 0) + 1 });
}
const aidOf = actor => R().aid + (actor?.system.modifiers?.totals?.["aid.given"] ?? 0);

/** What may be done about the last act. */
function remedies(run, st) {
  const last = run.log.at(-1), out = [], fx = run.ch.stages[st.stage].fx;
  if ( last?.t !== "act" ) return out;
  const who = fromUuidSync(last.actor), before = C.standing({ ...run, log: run.log.slice(0, -1) }), was = run.ch.stages[before.stage].fx;
  if ( (last.by >= 5) && !last.auto && !last.mend && before.lost && who?.isOwner && (was.recovery || (who.system.rules?.has("challengeRecover") && !before.lent.includes(last.actor))) ) out.push({ key: "mend", label: T("mend") });
  if ( (last.by < 0) && !last.made && who?.isOwner && was.second ) out.push({ key: "made", label: T("force", { cost: costName(was.second.cost, was.second.dice) }) });
  if ( (last.by < 0) && last.roll && (st.over === "lost") ) for ( const w of run.who ) { const a = fromUuidSync(w.uuid); if ( a?.isOwner && a.system.rules?.has("challengeRetry") && !run.log.some(e => e.retriedBy === w.uuid) ) out.push({ key: "retry", by: w.uuid, label: T("retry", { name: a.name }) }); }
  return out;
}
export const costName = (cost, dice) => (cost === "damage") ? T("cost.damageOf", { dice: dice || "2d6" }) : T(`cost.${cost}`);
async function remedy(run, how) {
  const last = run.log.at(-1);
  if ( how.key !== "retry" ) return relay("challengeRemedy", { id: last.id, key: how.key });
  const r = game.messages.get(last.roll)?.flags?.[ID]?.roll, die = await new foundry.dice.Roll("1d20").evaluate(), first = r?.natural ?? 0;
  await relay("challengeRemedy", { id: last.id, key: "retriedBy", by: how.by });
  return relay("changeRoll", { message: last.roll, gift: { amount: Math.max(0, die.total - first), natural: Math.max(die.total, first), line: T("retried", { source: how.label, first, second: die.total }), source: how.label } });
}

/** The opposition has its go: a check against the challenge's own DC. */
async function foeActs() {
  const run = running(), st = C.standing(run), f = run.ch.stages[st.stage].fx.antagonist, actor = f?.foe ? await fromUuid(f.foe.uuid).catch(() => null) : null;
  const mod = (f?.skill && actor?.system.skills?.[f.skill]) ? actor.system.skills[f.skill].total : C.foeBonus(run.ch.cl, f), roll = await new foundry.dice.Roll(`1d20 + ${mod}`).evaluate(), ok = roll.total >= C.challengeDc(run.ch.cl, f?.how ?? "medium");
  await roll.toMessage({ speaker: { alias: f?.foe?.name || T("opposition") }, flavor: T(ok ? "foeWins" : "foeFails") }, run.ch.secret ? { messageMode: "gm" } : {});
  return change(r => { r.log.push({ t: "foe", id: uid(), name: f?.foe?.name || T("opposition"), ok }); });
}

/** It is over: said in the chat, and put away. */
async function finish() {
  const run = running(), st = C.standing(run);
  if ( !st.over && !(await foundry.applications.api.DialogV2.confirm({ window: { title: run.ch.name }, content: `<p>${esc(T("breakOff"))}</p>`, rejectClose: false })) ) return;
  if ( st.over ) sfx((st.over === "won") ? "won" : "lost");
  if ( st.over ) await post(`<p><b>${esc(T(st.over))}</b></p>${(st.over === "won" ? run.ch.win.text : run.ch.lose.text) ? `<p>${esc(st.over === "won" ? run.ch.win.text : run.ch.lose.text)}</p>` : ""}`);
  return game.settings.set(ID, "challengeRun", {});
}

/* -------------------------------------------- */
/*  The panel                                   */
/* -------------------------------------------- */

/** A line of the GM's: what it is about, and what there is to choose. */
const step = (key, inner) => `<div class="step"><small>${esc(T(key))}</small><div class="chips">${inner}</div></div>`;
const tip = key => `data-tooltip="${esc(T(key))}"`;
const blankWord = (who = "") => ({ who, keys: [], how: "", vs: "", bonus: 0, why: "", aid: "", learn: false, note: "" });
class ChallengePanel extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = { id: "saga-challenge-now", classes: ["saga", "saga-attack", "saga-scene"], tag: "div", window: { icon: "fa-solid fa-mountain-sun", resizable: true, title: "SAGA.Challenge.title" }, position: { width: 900, height: 780 } };
  word = blankWord(); #pic = "";
  get title() { return running()?.ch.name || T("title"); }

  /** What the GM has called for: a button to roll for whoever plays that hero, and nothing for anybody else but that it is on. */
  #calls(run, gm) {
    return run.asks.map(a => {
      const actor = fromUuidSync(a.actor), mine = actor?.isOwner, whom = a.aid ? run.who.find(w => w.uuid === a.aid)?.name : "";
      return `<div class="call${mine ? " mine" : ""}"><p><b>${esc(a.name)}</b>${whom ? ` ${esc(T("helped", { name: whom }))}` : ""}${a.note ? ` ${esc(a.note)}` : ""}</p>${a.bonus ? `<p class="${(a.bonus > 0) ? "gift" : "refused"}"><b>${signed(a.bonus)}</b> ${esc(a.why || T(a.bonus > 0 ? "inFavour" : "against"))}</p>` : ""}
        ${mine ? `<div class="line">${a.keys.map(k => { const o = keyOf(actor, k); return `<button type="button" class="primary" data-roll="${a.id}" data-key="${esc(k)}">${esc(T("rollIt", { what: o.name, bonus: signed(o.mod + a.bonus) }))}</button>`; }).join("")}${(run.ch.shows.dc || gm) ? `<small>${esc(T("dcIs", { dc: a.dc }))}</small>` : ""}${gm ? chip(false, `data-drop="${a.id}"`, esc(T("takeBack")), " act") : ""}</div>` : ""}</div>`;
    }).join("");
  }

  /** The hero who is talking: what they may roll for it, how hard it is, and what speaks for it. */
  #turn(run, st, stage) {
    const w = this.word, actor = fromUuidSync(w.who), seat = run.who.find(x => x.uuid === w.who);
    if ( !actor || !seat ) return "";
    if ( seat.out ) return `<div class="ask"><p><b>${esc(seat.name)}</b></p><div class="chips">${chip(false, "data-out", esc(T("sitIn")), " act")}</div></div>`;
    const foe = foeOf(stage.fx), used = k => st.own[`${w.who}|${k}`] ?? 0, help = st.aid[w.who], again = st.acted.includes(w.who) && !w.learn;
    const planned = w.keys.map(k => stage.skills.find(s => s.skill === k)).find(Boolean), s = C.suggested(stage, planned?.skill ?? ""), how = w.how || C.harder(s.how, st.shift);
    this.now = { ...w, how, vs: w.how ? w.vs : (how === "dc") ? s.planned.dc : (s.planned?.vs ?? "") };
    const shown = [...new Set([...w.keys, ...stage.skills.map(x => x.skill)])], rest = Object.keys(SAGA.skills).filter(k => (k !== "initiative") && !shown.includes(k)).sort((a, b) => skillName(a).localeCompare(skillName(b)));
    const more = k => { const o = keyOf(actor, k); return `<option value="${esc(k)}">${esc(o.name)} ${signed(o.mod)}${used(k) ? ` · ${esc(T("usedBefore", { n: used(k) }))}` : ""}</option>`; };
    const worn = w.keys.filter(k => used(k)), bars = w.keys.map(k => [k, C.blocked(run.ch, st, w.who, k)]).filter(b => b[1]), allies = run.who.filter(x => !x.out && (x.uuid !== w.who));
    return `<div class="ask"><p><b>${esc(seat.name)}</b></p>${again ? `<p class="refused">${esc(T("again"))}</p>` : ""}
      ${step("askRoll", `${shown.map(k => { const o = keyOf(actor, k), line = stage.skills.find(x => x.skill === k)?.line; return chip(w.keys.includes(k), `data-allow="${esc(k)}"${line ? ` data-tooltip="${esc(line)}"` : ""}`, `${esc(o.name)} <small>${signed(o.mod)}${used(k) ? ` · ${esc(T("usedBefore", { n: used(k) }))}` : ""}${(help?.skill === k) ? ` · ${esc(T("helpGives", { n: help.amount }))}` : ""}</small>`); }).join("")}
        <select data-allow-more aria-label="${esc(T("another"))}"><option value="">${esc(T("another"))}</option>${rest.map(more).join("")}<optgroup label="${esc(T("abilities"))}">${Object.keys(SAGA.abilities).map(k => more(`ability.${k}`)).join("")}</optgroup><optgroup label="${esc(T("attacks"))}">${(actor.itemTypes.weapon ?? []).filter(i => i.system.carry !== "dropped").map(i => more(`attack:${i.id}`)).join("")}</optgroup></select>`)}
      ${worn.length ? `<p class="refused">${esc(T("leansOn", { name: seat.name, what: worn.map(k => keyOf(actor, k).name).join(", ") }))}</p>` : ""}${bars.map(([k, b]) => `<p class="refused">${esc(keyOf(actor, k).name)}: ${esc(T(`blocked.${b}`))}</p>`).join("")}
      ${w.aid ? "" : step("askHow", `${R().difficulties.map(h => chip(h === how, `data-how="${h}"`, `${esc(T(`how.${h}`))} <small>${C.challengeDc(run.ch.cl, h)}</small>`)).join("")}${(planned?.how === "dc") ? chip(how === "dc", `data-how="dc" data-vs="${planned.dc}"`, esc(T("dcIs", { dc: planned.dc }))) : ""}${foe ? `${["will", "fortitude", "reflex"].map(h => chip(h === how, `data-how="${h}"`, esc(T("versus", { what: game.i18n.localize(`SAGA.Defense.${h}`) })))).join("")}${(planned?.how === "roll") ? chip(how === "roll", `data-how="roll" data-vs="${planned.vs}"`, esc(T("versus", { what: skillName(planned.vs) }))) : ""}` : ""}`)}
      ${step("askBonus", `${[-5, -2, 2, 5].map(n => chip(w.bonus === n, `data-bonus="${n}"`, signed(n))).join("")}${w.bonus ? `<input type="text" name="why" value="${esc(w.why)}" placeholder="${esc(T("because"))}">` : ""}`)}
      ${allies.length ? step("askHelp", allies.map(x => chip(w.aid === x.uuid, `data-aid="${x.uuid}"`, esc(x.name))).join("")) : ""}
      <input type="text" name="note" value="${esc(w.note)}" placeholder="${esc(T("note"))}">
      ${w.aid ? "" : `<div class="chips">${chip(w.learn, `data-learn ${tip("learnTip")}`, esc(T("learn")))}</div>`}
      <div class="line"><button type="button" class="primary" data-grant${w.keys.length ? "" : " disabled"}>${esc(T("letRoll"))}</button>${chip(false, `data-auto ${tip("autoTip")}`, esc(T("auto")), " act")}${chip(false, `data-out ${tip("sitOutTip")}`, esc(T("sitOut")), " act")}</div></div>`;
  }

  /** Rolls made without the panel, to be counted if the GM likes. */
  #loose(run, st, stage) {
    const last = game.messages.contents.slice(-25).filter(m => { const r = m.flags?.[ID]?.roll; return r && !String(r.call ?? "").startsWith("challenge:") && (r.targets ?? []).some(t => t.startsWith("skill.")) && run.who.some(w => w.uuid === r.actor) && !run.log.some(e => e.roll === m.id) && (m.timestamp > (run.since ?? 0)); }).slice(-3).reverse();
    return last.length ? `<h4>${esc(T("loose"))}</h4>${last.map(m => { const r = m.flags[ID].roll, key = r.targets.find(t => t.startsWith("skill.") && (t !== "skill.all")).slice(6), s = C.suggested(stage, key), how = R().difficulties.includes(s.how) ? C.harder(s.how, st.shift) : "medium"; return `<div class="ask" data-loose="${m.id}" data-key="${key}"><p><b>${esc(run.who.find(w => w.uuid === r.actor).name)}</b> ${esc(skillName(key))} <b>${r.total}</b></p><div class="chips">${R().difficulties.map(h => chip(h === how, `data-count="${h}"`, `${esc(T(`how.${h}`))} <small>${C.challengeDc(run.ch.cl, h)}</small>`)).join("")}</div></div>`; }).join("")}` : "";
  }

  #end(run, st, gm) {
    const won = st.over === "won", o = won ? run.ch.win : run.ch.lose, here = run.who.filter(w => !w.out), fight = !won && o.fight, xp = fight ? 0 : Math.floor(C.challengeXp(run.ch) / Math.max(1, here.length));
    return `<div class="end ${st.over}"><b>${esc(T(st.over))}</b>${o.text ? `<p>${esc(o.text)}</p>` : ""}${gm ? `<div class="chips">${(!won && (o.cost !== "none") && !run.paid.includes("lose")) ? chip(false, "data-pay-all", esc(T("everyonePays", { cost: costName(o.cost, o.dice) })), " act") : ""}${(xp && !run.paid.includes("xp")) ? chip(false, `data-xp="${xp}"`, esc(T("award", { xp: xp.toLocaleString(game.i18n.lang) })), " act") : ""}${fight ? chip(false, "data-fight", esc(T("toFight")), " act") : ""}</div>` : ""}</div>`;
  }

  /** @override */
  async _renderHTML() {
    const run = running();
    if ( !run ) return "";
    const gm = game.user.isGM, st = C.standing(run), src = pictureOf(run, st), stage = run.ch.stages[st.stage], fx = stage.fx, sh = run.ch.shows, here = run.who.filter(w => !w.out);
    const pips = (n, of, cls) => Array.from({ length: Math.max(n, of) }, (u, i) => `<i class="pip ${i < n ? cls : ""}" inert></i>`).join("");
    const row = (key, n, of, cls, less) => `<div><small>${esc(T(key))}</small><span class="pips">${pips(n, of, cls)}</span><b>${n}/${of}</b>${gm ? `<span class="fix"><button type="button" class="fold" data-fix="${less}" data-by="-1" ${tip("takeOne")} aria-label="${esc(T("takeOne"))}">−</button><button type="button" class="fold" data-fix="${less}" data-by="1" ${tip("addOne")} aria-label="${esc(T("addOne"))}">+</button></span>` : ""}</div>`;
    const bottom = Math.max(1, R().difficulties.indexOf(fx.degenerating?.until)), dues = gm ? st.dues.filter(d => !run.paid.includes(d.id) && ((d.cost !== "none") || d.line)) : [], gains = st.gains.filter(g => g.line);
    const effects = Object.keys(fx), told = (gm || sh.fx) && effects.length, may = remedies(run, st);
    const story = st.feed.filter(e => ["act", "aid", "foe"].includes(e.t)).reverse(), pics = run.ch.pics ?? [];
    return `<div class="scene${gm ? " gm" : ""}">
      <header class="${src ? "pic" : ""}${(src && (src !== this.#pic)) ? " fresh" : ""}">${src ? `<img src="${esc(src)}" alt="" data-big>` : ""}<div>${stage.title ? `<h3>${esc(stage.title)}</h3>` : ""}${stage.goal ? `<p class="goal">${esc(stage.goal)}</p>` : ""}</div></header>
      ${gm ? `<div class="reel"><small>${esc(T(pics.length ? "onScreen" : "noPics"))}</small>${pics.map((p, i) => `<button type="button" class="${(p === src) ? "on" : ""}" data-pic="${i}" aria-label="${esc(T("showPic", { n: i + 1 }))}"><img src="${esc(p)}" alt=""></button>`).join("")}${chip(false, "data-pic-new", esc(T("addPic")), " act")}</div>` : ""}
      <div class="cols"><section>${stage.text ? `<p class="text">${esc(stage.text)}</p>` : ""}
      ${(gm || sh.count) ? `<div class="score">${row("successes", st.won, run.ch.need, "good", "won")}${fx.degenerating ? row("strain", st.shift, bottom, "bad", "lost") : row("failures", st.lost, R().failures, "bad", "lost")}${fx.timed ? `<div><small>${esc(T("clock"))}</small><b>${esc(T("roundOf", { n: Math.min(st.round, fx.timed.rounds), of: fx.timed.rounds }))}</b></div>` : ""}</div>` : ""}
      ${(gm && !st.over) ? `<h4>${esc(T("whoTalks"))}</h4>` : ""}<div class="who">${run.who.map(w => { const a = st.acted.includes(w.uuid), next = !st.over && !w.out && C.mayAct(run, st, w.uuid); return `<${gm ? "button type=\"button\"" : "span"} class="${w.out ? "out" : a ? "done" : next ? "next" : ""}${(gm && (this.word.who === w.uuid)) ? " picked" : ""}" data-seat="${w.uuid}" data-tooltip="${esc(w.out ? T("sitsOut", { name: w.name }) : a ? T("hasActed", { name: w.name }) : w.name)}"><img src="${esc(w.img)}" alt=""><span class="name">${esc(w.name)}</span>${st.aid[w.uuid] ? `<em>+${st.aid[w.uuid].amount}</em>` : ""}</${gm ? "button" : "span"}>`; }).join("")}</div>
      ${st.over ? this.#end(run, st, gm) : ""}
      ${may.length ? `<div class="chips">${may.map((m, i) => chip(false, `data-remedy="${i}"`, esc(m.label), " act")).join("")}</div>` : ""}
      ${gains.length ? `<ul class="gains">${gains.map(g => `<li>${esc(g.line)}</li>`).join("")}</ul>` : ""}
      ${st.over ? "" : this.#calls(run, gm)}
      ${gm && !st.over ? `${this.#turn(run, st, stage)}${st.foeDue ? `<div class="ask"><p>${esc(T("foeDue", { name: fx.antagonist?.foe?.name || T("opposition") }))}</p><button type="button" class="primary" data-foe>${esc(T("foeRoll"))}</button></div>` : ""}` : ""}
      ${dues.map(d => `<div class="ask" data-due="${esc(d.id)}"><p>${esc(d.line || T("price"))}</p><div class="chips">${chip(false, "data-pay", esc((d.cost === "none") ? T("noted") : T("takes", { name: (d.whom === "all" || !d.actor) ? T("everyone") : (run.who.find(w => w.uuid === d.actor)?.name ?? ""), cost: costName(d.cost, d.dice) })), " act")}${(d.cost !== "none") ? chip(false, "data-spare", esc(T("spare")), " act") : ""}</div></div>`).join("")}
      ${gm && !st.over ? this.#loose(run, st, stage) : ""}
      ${told ? `<h4>${esc(T("twists"))}</h4><ul class="fx">${effects.map(k => `<li><b tabindex="0" data-tooltip="${esc(T(`fx.${k}.tip`))}">${esc(T(`fx.${k}.name`))}</b>${(fx[k].line || fx[k].every) && (typeof (fx[k].line || fx[k].every) === "string") && (gm || !["degreesFail", "degreesWin"].includes(k)) ? ` <em>${esc(fx[k].line || fx[k].every)}</em>` : ""}</li>`).join("")}</ul>` : ""}
      </section><section><h4>${esc(T("sofar"))}</h4>${(story.length && (gm || sh.count)) ? `<ul class="feed">${story.map(e => { const what = (e.t === "foe") ? "" : keyOf(fromUuidSync(e.actor), e.skill).name; return `<li class="${(e.t === "foe") ? (e.ok ? "bad" : "") : e.ok ? "good" : "bad"}"><p><b>${esc(e.name)}</b> ${esc(e.text || ((e.t === "aid") ? T("helped", { name: run.who.find(w => w.uuid === e.whom)?.name ?? "" }) : ""))}</p><small>${what ? `${esc(what)} · ` : ""}<em>${esc(T(`came.${(e.t === "act") ? e.said : (e.t === "aid") ? (e.ok ? "aided" : "noAid") : (e.ok ? "failure" : "held")}`))}</em></small></li>`; }).join("")}</ul>` : `<p class="none">${esc(T("noStory"))}</p>`}</section></div>
      ${gm ? `<footer>${st.over ? "" : `<h4>${esc(T("playersSee"))}</h4><div class="chips">${chip(!run.ch.secret, "data-open-game", esc(T("openGame")))}${chip(run.ch.secret, "data-secret", esc(T("secret")))}</div>${run.ch.secret ? "" : step("andThere", ["count", "fx", "dc"].map(k => chip(sh[k], `data-show="${k}"`, esc(T(`shows.${k}`)))).join(""))}<h4>${esc(T("moveOn"))}</h4>`}<div class="chips">${st.over ? "" : chip(false, `data-round ${tip("endRoundTip")}`, `<i class="fa-solid fa-forward-step" inert></i> ${esc(T("endRound"))}`, " act")}${chip(false, st.over ? "data-finish" : `data-finish ${tip("stopTip")}`, `<i class="fa-solid ${st.over ? "fa-check" : "fa-stop"}" inert></i> ${esc(T(st.over ? "close" : "stop"))}`, " act")}</div></footer>` : ""}</div>`;
  }

  /** @override */
  _replaceHTML(result, content) {
    const was = content.contains(document.activeElement) ? document.activeElement : null, at = was?.name ? [was.name, was.selectionStart, was.selectionEnd] : null, top = content.querySelector(".scene")?.scrollTop ?? 0;
    content.innerHTML = result;
    if ( !result ) return;
    content.querySelector(".scene").scrollTop = top;
    if ( at ) { const el = content.querySelector(`[name="${at[0]}"]`); el?.focus(); if ( at[1] != null ) el?.setSelectionRange?.(at[1], at[2]); }
    this.#pic = content.querySelector("[data-big]")?.getAttribute("src") ?? "";
    if ( this.window.title ) this.window.title.textContent = this.title;
    const on = (sel, fn, type = "click") => content.querySelectorAll(sel).forEach(el => el.addEventListener(type, () => fn(el))), w = this.word;
    on("[data-big]", el => new foundry.applications.apps.ImagePopout({ src: el.getAttribute("src"), window: { title: this.title } }).render({ force: true }));
    on("[data-roll]", async el => { el.disabled = true; await rollAsk(el.dataset.roll, el.dataset.key); this.render(); });
    const run = running(), st = C.standing(run), may = remedies(run, st);
    on("[data-remedy]", el => { el.disabled = true; remedy(run, may[Number(el.dataset.remedy)]); });
    if ( !game.user.isGM ) return;
    // The GM's word is put together here, and goes out when they let them roll.
    const put = more => { Object.assign(w, more); this.render(); }, allow = k => put({ keys: w.keys.includes(k) ? w.keys.filter(x => x !== k) : [...w.keys, k] });
    const send = async (el, auto) => { el.disabled = true; const word = this.now; this.word = blankWord(); await call(word, auto); this.render(); };
    on("[data-seat]", el => { this.word = blankWord((w.who === el.dataset.seat) ? "" : el.dataset.seat); const help = st.aid[this.word.who]?.skill; if ( help ) this.word.keys = [help]; this.render(); });
    on("[data-out]", () => change(r => { const x = r.who.find(y => y.uuid === w.who); x.out = !x.out; r.asks = r.asks.filter(a => a.actor !== w.who); }));
    on("[data-allow]", el => allow(el.dataset.allow));
    on("[data-allow-more]", el => { if ( el.value ) allow(el.value); }, "change");
    on("[data-how]", el => put({ how: el.dataset.how, vs: el.dataset.vs ?? "" }));
    on("[data-bonus]", el => { const n = Number(el.dataset.bonus); put({ bonus: (w.bonus === n) ? 0 : n }); });
    on("[data-aid]", el => put({ aid: (w.aid === el.dataset.aid) ? "" : el.dataset.aid, learn: false }));
    on("[data-learn]", () => put({ learn: !w.learn }));
    for ( const k of ["why", "note"] ) on(`[name=${k}]`, el => { w[k] = el.value; if ( this.now ) this.now[k] = el.value; }, "input");
    on("[data-grant]", el => send(el, false));
    on("[data-auto]", el => send(el, true));
    on("[data-drop]", el => change(r => { r.asks = r.asks.filter(a => a.id !== el.dataset.drop); }));
    const show = (r, src) => { r.pic = { src, stage: C.standing(r).stage }; };
    on("[data-pic]", el => change(r => show(r, r.ch.pics[Number(el.dataset.pic)])));
    on("[data-pic-new]", () => pickPicture(path => change(r => { (r.ch.pics ??= []).push(path); show(r, path); })));
    on("[data-fix]", el => change(r => { r.log.push({ t: "adjust", [el.dataset.fix]: Number(el.dataset.by) }); }));
    on("[data-foe]", el => { el.disabled = true; foeActs(); });
    on("[data-round]", () => change(r => { r.log.push({ t: "round" }); }));
    on("[data-show]", el => change(r => { r.ch.shows[el.dataset.show] = !r.ch.shows[el.dataset.show]; }));
    on("[data-secret]", () => change(r => { r.ch.secret = true; }));
    on("[data-open-game]", () => change(r => { r.ch.secret = false; }));
    on("[data-finish]", () => finish());
    on("[data-count]", el => { const box = el.closest("[data-loose]"), m = game.messages.get(box.dataset.loose), r = m.flags[ID].roll, dc = C.challengeDc(run.ch.cl, el.dataset.count); change(x => { x.log.push(entryFor({ id: uid(), actor: r.actor, name: x.who.find(w => w.uuid === r.actor).name, note: "" }, box.dataset.key, { roll: m.id, dc, by: r.total - dc, forced: !!r.forced })); }); });
    const heroes = uuid => run.who.filter(w => !w.out && (!uuid || (w.uuid === uuid))).map(w => fromUuidSync(w.uuid)).filter(Boolean);
    const settle = (id, fn) => change(async r => { if ( r.paid.includes(id) ) return false; r.paid.push(id); await fn?.(); });
    on("[data-pay]", el => { const due = st.dues.find(x => x.id === el.closest("[data-due]").dataset.due); settle(due.id, () => pay(heroes((due.whom === "all") ? "" : due.actor), due.cost, due.dice)); });
    on("[data-spare]", el => settle(el.closest("[data-due]").dataset.due));
    on("[data-pay-all]", () => settle("lose", () => pay(heroes(), run.ch.lose.cost, run.ch.lose.dice)));
    on("[data-xp]", el => settle("xp", async () => (await import("./encounter.mjs")).giveXp(heroes(), Number(el.dataset.xp), run.ch.name)));
    on("[data-fight]", async () => { const e = game.settings.get(ID, "encounters") ?? {}; if ( e.list?.some(x => x.id === run.ch.lose.fight) ) await game.settings.set(ID, "encounters", { ...e, now: run.ch.lose.fight }); (await import("./encounter.mjs")).openEncounters(); });
  }

  /** @override */
  _onClose(options) { super._onClose?.(options); panel = null; }
}

/** The player makes the check that was agreed on. */
async function rollAsk(id, key) {
  const run = running(), ask = run?.asks.find(a => a.id === id), actor = ask ? fromUuidSync(ask.actor) : null;
  if ( !actor?.isOwner || !ask.keys.includes(key) ) return;
  const { promptCheck } = await import("./rolls.mjs"), st = C.standing(run), k = keyOf(actor, key), g = ask.aid ? { bonus: 0 } : C.giftsFor(st.acts, ask.actor, key), aid = (!ask.aid && (st.aid[ask.actor]?.skill === key)) ? st.aid[ask.actor].amount : 0;
  const fixed = [...(ask.bonus ? [{ value: ask.bonus, label: ask.why || T(ask.bonus > 0 ? "inFavour" : "against") }] : []), ...(g.bonus ? [{ value: g.bonus, label: T(g.why === "learn" ? "learnGift" : "lead") }] : []), ...(aid ? [{ value: aid, label: T("aided") }] : [])];
  return promptCheck(actor, { mod: k.mod, flavor: `${k.name}: ${run.ch.name}`, targets: k.targets, untrained: !!k.untrained,
    use: { call: `challenge:${run.id}:${ask.id}:${key}`, tags: ["skill challenge"], versus: false, notice: false, shown: k.mod + fixed.reduce((n, x) => n + x.value, 0), html: fixed.map(x => `<p class="sc-given"><b>${signed(x.value)}</b> ${esc(x.label)}</p>`).join(""), twice: g.twice ? T("luck") : "", take20: false, ...(key.startsWith("attack:") ? { take10: false } : {}), resolve: () => ({ dc: { value: ask.dc, label: ask.label }, notes: [], fixed, outcome: null, gains: null }) } });
}

/** The picture on everyone's screen: the one the GM put up in this scene, or the scene's own. */
export const pictureOf = (run, st) => ((run.pic?.stage === st.stage) ? run.pic.src : "") || run.ch.stages[st.stage].img || run.pic?.src || run.ch.pics?.[0] || "";
export const pickPicture = callback => new foundry.applications.apps.FilePicker.implementation({ type: "image", callback }).render({ force: true });

let panel = null;
const seen = () => { const run = running(); return !!run && (game.user.isGM || !run.ch.secret); };
export function openChallenge() { if ( !seen() ) return null; panel ??= new ChallengePanel(); panel.render({ force: true }); return panel; }

/** What is kept has changed: everybody's panel follows. */
let shown = "";
function follow() {
  const run = running(), now = seen() ? run.id : "";
  if ( !now ) panel?.close(); else if ( now !== shown ) openChallenge(); else panel?.render();
  if ( now !== shown ) ui.controls?.render({ reset: true });
  shown = now;
}

export function registerRuns() {
  game.settings.register(ID, "challengeRun", { scope: "world", config: false, type: Object, default: {}, onChange: follow });
  const owns = (uuid, user) => fromUuidSync(uuid)?.testUserPermission(user, "OWNER");
  onRelay("challengeRemedy", async ({ id, key, by }, user) => {
    let owed = null;
    await change(run => {
      const e = run.log.findLast(x => x.id === id);
      if ( !e || !["mend", "made", "retriedBy"].includes(key) || !owns(by || e.actor, user) || e[key] ) return false;
      const fx = run.ch.stages[C.standing({ ...run, log: run.log.slice(0, run.log.indexOf(e)) }).stage].fx;
      if ( key === "made" ) { if ( !fx.second ) return false; owed = [fromUuidSync(e.actor), fx.second]; }
      e[key] = by || true;
    });
    if ( owed ) await pay([owed[0]], owed[1].cost, owed[1].dice);
  });
  Hooks.on("createChatMessage", async m => { await count(m); if ( game.user.isGM && m.flags?.[ID]?.roll ) panel?.render(); });
  Hooks.on("updateChatMessage", count);
  Hooks.once("ready", async () => { numbers = (await import("./rolls.mjs")).weaponNumbers; follow(); });
  addTool("sagaChallengeNow", { group: "encounter", title: "SAGA.Challenge.now", icon: "saga-art saga-art-challenge-now", when: seen, open: () => openChallenge() });
}
