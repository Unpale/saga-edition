/**
 * Skill challenges, the rules of them. Nothing here touches Foundry: the builder is challenge-builder.mjs, playing one is challenge-run.mjs.
 *
 * A challenge: { id, name, pics: [paths], cl, need, secret, shows: { count, fx, dc }, stages: [stage], win: { text }, lose: { text, cost, dice, fight } }
 *     need       successes to win: 5, 8 or 11 (complexity 1, 2, 3)
 *     shows      what the players are shown; secret: they are not told that there is one
 *     stage      { title, text, goal, img, from: { won, lost }, skills: [{ skill, how, vs, dc, line }], fx: { key: its settings } }
 *                The first is the start; each of the others takes over at so many successes or failures (0: not by that).
 *     how        easy, medium, moderate, hard, heroic; "will", "fortitude", "reflex" (of the opponent); "roll" (the opponent's check with the skill vs); "dc" (a number, dc)
 *     fx         the effects, by key: SAGA.challenge.fx has them all, with their usual settings
 *
 * One being played: { id, ch (the challenge as it was when it began), who: [{ uuid, name, img, out, init }], log: [entry], asks, paid }
 *     entry      { t: "act", id, actor, name, skill, text, by, roll, forced, mend, made, auto, lead, learn, luck, safe }   by: over or under the DC
 *                { t: "aid", id, actor, whom, skill, ok, amount } | { t: "foe", ok } | { t: "round" } | { t: "adjust", won, lost }
 * How it stands is always worked out anew from the log (standing), so a roll that changes later changes all that followed from it.
 *
 * Rule flags of talents and feats: "challengeLead" (+2 on the next check with another skill after a success), "challengeLearn" (the next
 * ally to act, with another skill, has +2 after a failure), "challengeLuck" (an ally's next check with the same skill is rolled twice after
 * a failure), "challengeBoon" (a Force Point spent on a check that failed comes back), "challengeSafe" (once, a catastrophic failure counts as
 * one), "challengeRecover" (once, Recovery though the challenge has it not), "challengeRetry" (once, the check that brought the last failure again).
 */
import { SAGA } from "./config.mjs";

/** The DC of a check in a challenge of this level. @param {string} how  easy, medium, moderate, hard, heroic */
export function challengeDc(cl, how, table = SAGA.challenge.dcs) {
  const row = [...table].reverse().find(r => cl >= r.from) ?? table[0];
  return row.dc[Math.max(0, SAGA.challenge.difficulties.indexOf(how))];
}
const steps = () => SAGA.challenge.difficulties;
/** A difficulty so many steps harder (or easier). */
export const harder = (how, by) => steps().includes(how) ? steps()[Math.min(steps().length - 1, Math.max(0, steps().indexOf(how) + by))] : how;
/** Complexity 1, 2 or 3, by the successes needed. */
export const complexityOf = need => Math.max(1, SAGA.challenge.successes.indexOf(need) + 1);
/** What the opposition rolls with: the bonus set for it, or that of somebody good at it, of the challenge's level. */
export const foeBonus = (cl, f) => f?.bonus || (9 + Math.floor(cl / 2));
/** Experience for all of it: so many opponents of its level as it is complex. */
export const challengeXp = ch => 200 * ch.cl * complexityOf(ch.need);

/**
 * What earlier acts give the next one by this character with this skill.
 * @param {{actor, skill, ok, lead, learn, luck}[]} acts   In order; lead, learn and luck: the talents of whoever acted
 * @returns {{bonus: number, why: string, twice: boolean}}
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
/*  How it stands                               */
/* -------------------------------------------- */

const start = () => ({ won: 0, lost: 0, shift: 0, stage: 0, round: 1, acted: [], good: false, each: {}, used: {}, own: {}, closed: [], aid: {}, spared: [], lent: [], foeDue: 0, acts: [], dues: [], gains: [], over: "" });

/** A failure of the party's: what it does by the effects at work. */
function fail(st, ch, stage, n, entry, out) {
  st.lost += n;
  const f = stage.fx.degenerating, cost = stage.fx.degreesFail;
  if ( f ) st.shift += n;
  if ( cost ) st.dues.push({ id: `${entry.id ?? "x"}.${st.dues.length}`, actor: entry.actor ?? "", n, ...cost });
  out.lost = (out.lost ?? 0) + n;
}
function win(st, stage, n, actor) {
  const every = stage.fx.degreesWin?.every;
  if ( every ) for ( let k = Math.floor(st.won / every) + 1; k <= Math.floor((st.won + n) / every); k++ ) st.gains.push({ line: stage.fx.degreesWin.line, at: k * every });
  st.won += n; st.good = true;
  if ( actor ) st.each[actor] = (st.each[actor] ?? 0) + n;
  if ( stage.fx.degenerating ) st.shift = Math.max(0, st.shift - n);
}

/** Everybody has acted, or the GM says that the time is up. */
function endRound(st, ch, stage) {
  const out = {};
  if ( stage.fx.containment && !st.good ) fail(st, ch, stage, 1, { id: `round${st.round}` }, out);
  if ( stage.fx.antagonist ) st.foeDue++;
  // (Help waits for the one it was given to, into the next round if they have acted.)
  st.round++; st.acted = []; st.good = false;
}

/** Whether it is won or lost, or the scene changes. */
function settle(st, ch, who) {
  if ( st.over ) return;
  const next = ch.stages[st.stage + 1];
  if ( next && ((next.from.won && (st.won >= next.from.won)) || (next.from.lost && (st.lost >= next.from.lost))) ) { st.stage++; st.closed = []; st.foeDue = 0; }
  const fx = ch.stages[st.stage].fx, all = !fx.individual || who.filter(w => !w.out).every(w => (st.each[w.uuid] ?? 0) >= complexityOf(ch.need));
  if ( (st.won >= ch.need) && all ) st.over = "won";
  else if ( fx.degenerating ? (st.shift >= Math.max(1, steps().indexOf(fx.degenerating.until))) : (st.lost >= SAGA.challenge.failures) ) st.over = "lost";
  else if ( fx.timed && (st.round > fx.timed.rounds) ) st.over = "lost";
}

/** One thing more happens. Each entry is told what came of it: said, for the list of what happened. */
function step(st, ch, who, e) {
  if ( st.over && (e.t !== "adjust") ) return;
  const stage = ch.stages[st.stage], fx = stage.fx, out = { ...e };
  if ( e.t === "act" ) {
    const ok = e.auto || e.made || (e.by >= 0);
    out.ok = ok; out.stage = st.stage;
    if ( ok ) {
      const n = (fx.extreme && !e.made && (e.by >= 10)) ? 2 : 1;
      if ( e.mend && st.lost ) { st.lost--; st.good = true; out.said = "mended"; if ( !fx.recovery ) st.lent.push(e.actor); } else { win(st, stage, n, e.actor); out.said = (n > 1) ? "extreme" : e.made ? "pushed" : "success"; }
    } else if ( fx.antagonist || fx.containment || fx.timed ) out.said = "harmless";
    else if ( fx.closeCall && (e.by > -5) ) out.said = "close";
    else {
      const dire = fx.catastrophe && (e.by <= -10), spared = dire && e.safe && !st.spared.includes(e.actor);
      if ( spared ) st.spared.push(e.actor);
      fail(st, ch, stage, (dire && !spared) ? 2 : 1, e, out);
      out.said = (dire && !spared) ? "catastrophe" : "failure";
    }
    if ( !ok && fx.restricted?.closes && !st.closed.includes(e.skill) ) st.closed.push(e.skill);
    st.used[e.skill] = (st.used[e.skill] ?? 0) + 1;
    st.own[`${e.actor}|${e.skill}`] = (st.own[`${e.actor}|${e.skill}`] ?? 0) + 1;
    delete st.aid[e.actor];
    st.acts.push(out);
  } else if ( e.t === "aid" ) {
    if ( e.ok ) { const had = st.aid[e.whom]; st.aid[e.whom] = { skill: e.skill, amount: Math.min(SAGA.challenge.aidMost, ((had?.skill === e.skill) ? had.amount : 0) + e.amount) }; }
  } else if ( e.t === "foe" ) { st.foeDue = Math.max(0, st.foeDue - 1); if ( e.ok ) fail(st, ch, stage, 1, e, out); }
  else if ( e.t === "round" ) endRound(st, ch, stage);
  else if ( e.t === "adjust" ) { st.over = ""; st.won = Math.max(0, st.won + (e.won ?? 0)); st.lost = Math.max(0, st.lost + (e.lost ?? 0)); if ( fx.degenerating ) st.shift = Math.max(0, st.shift + (e.lost ?? 0) - (e.won ?? 0)); }
  st.feed?.push(out);
  settle(st, ch, who);
  if ( ["act", "aid"].includes(e.t) && !st.over ) {
    if ( !st.acted.includes(e.actor) ) st.acted.push(e.actor);
    const here = who.filter(w => !w.out);
    if ( here.length && here.every(w => st.acted.includes(w.uuid)) ) { endRound(st, ch, ch.stages[st.stage]); settle(st, ch, who); }
  }
}

/** How one stands after all that happened in it. */
export function standing(run) {
  const st = { ...start(), feed: [] };
  for ( const e of run.log ) step(st, run.ch, run.who, e);
  return st;
}

/** Why this skill may not be used now by them: "barred", "closed", "own" or "party" (used as often as it may be); "" when it may. */
export function blocked(ch, st, actor, skill) {
  const r = ch.stages[st.stage].fx.restricted;
  if ( !r ) return "";
  if ( r.barred.includes(skill) ) return "barred";
  if ( r.closes && st.closed.includes(skill) ) return "closed";
  if ( r.party && ((st.used[skill] ?? 0) >= r.party) ) return "party";
  if ( r.hero && ((st.own[`${actor}|${skill}`] ?? 0) >= r.hero) ) return "own";
  return "";
}

/** Whether it is theirs to act: once each, before anybody acts again; in order where there is one. */
export function mayAct(run, st, actor) {
  const here = run.who.filter(w => !w.out);
  if ( st.over || !here.some(w => w.uuid === actor) || st.acted.includes(actor) ) return false;
  if ( !run.ch.stages[st.stage].fx.initiative ) return true;
  return [...here].sort((a, b) => (b.init ?? 0) - (a.init ?? 0)).find(w => !st.acted.includes(w.uuid))?.uuid === actor;
}

/**
 * The difficulty suggested for something they try: the one prepared for the skill, or moderate; a step easier with something of their own put to use.
 * @returns {{how: string, planned: object|null}}
 */
export function suggested(stage, skill, using = false) {
  const planned = stage.skills.find(s => s.skill === skill) ?? null, how = planned?.how ?? "moderate";
  return { how: using ? harder(how, -1) : how, planned };
}

/* -------------------------------------------- */
/*  How a party would fare                      */
/* -------------------------------------------- */

/** Even dice from a seed, so the same challenge always reads the same. */
function dice(seed) { let a = seed >>> 0; return n => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return 1 + Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n); }; }

/**
 * A challenge played many times over by these heroes, each doing what they are best at.
 *     heroes: [{ uuid, name, skills: { key: total }, trained: [keys], force (Force Points), lead, learn, luck, safe, recover, retry, helps (what their aid gives),
 *         again: { key: true (always) or how often in a challenge } (skills they may roll again or roll twice) }]
 * They use the skills prepared for the scene, or a strong one of their own (moderate); every other time they put a talent or a piece of gear to use, a step
 * easier; whoever has little chance helps the next instead; a near miss that would count is mended with a Force Point, two each at the most, a third when all is at stake.
 * @param {(skill: object) => number} against   The DC of a prepared skill set against an opponent
 * @returns {{win, lost, force, rounds, paid, best: [{ name, skill, chance }]}}   shares of those played; lost: failures on the way to a win; paid: sacrifices made (Second Effort)
 */
export function odds(ch, heroes, { runs = 400, seed = 11, against = () => 0 } = {}) {
  const roll = dice(seed), sum = { win: 0, lost: 0, force: 0, rounds: 0, paid: 0 }, who = heroes.map(h => ({ uuid: h.uuid })), chance = (mod, dc) => Math.min(1, Math.max(0, (21 + mod - dc) / 20));
  const dcOf = (row, shift, ease) => steps().includes(row.how) ? challengeDc(ch.cl, harder(row.how, shift - ease)) : (row.how === "dc") ? (row.dc || challengeDc(ch.cl, "medium")) : (against(row) || challengeDc(ch.cl, "medium"));
  const strong = new Map(heroes.map(h => [h.uuid, Object.keys(h.skills).filter(k => k !== "initiative").sort((a, b) => h.skills[b] - h.skills[a]).slice(0, 4)]));
  /** The best they can do now. */
  const plan = (h, st, clever) => {
    const stage = ch.stages[st.stage], rows = [...stage.skills, ...strong.get(h.uuid).filter(k => !stage.skills.some(s => s.skill === k)).map(skill => ({ skill, how: "moderate" }))];
    let best = null;
    for ( const row of rows ) {
      if ( !(row.skill in h.skills) || blocked(ch, st, h.uuid, row.skill) ) continue;
      const g = giftsFor(st.acts, h.uuid, row.skill), aid = (st.aid[h.uuid]?.skill === row.skill) ? st.aid[h.uuid].amount : 0, mod = h.skills[row.skill] + g.bonus + aid, dc = dcOf(row, st.shift, clever ? 1 : 0);
      let p = chance(mod, dc); if ( g.twice ) p = 1 - ((1 - p) ** 2);
      if ( !best || (p > best.p) ) best = { skill: row.skill, mod, dc, p, twice: g.twice };
    }
    return best;
  };
  for ( let r = 0; r < runs; r++ ) {
    const st = start(), left = new Map(heroes.map(h => [h.uuid, { force: Math.min(3, h.force ?? 0), clever: true, again: { ...h.again }, recover: !!h.recover, retry: !!h.retry }]));
    let guard = 0;
    while ( !st.over && (guard++ < 60) ) {
      const round = st.round, order = heroes.map(h => ({ h, best: plan(h, st, left.get(h.uuid).clever) })).sort((a, b) => (a.best?.p ?? 0) - (b.best?.p ?? 0)).map(o => o.h);
      for ( const [i, h] of order.entries() ) {
        if ( st.over || (st.round !== round) ) break;
        const mine = left.get(h.uuid), fx = ch.stages[st.stage].fx, best = plan(h, st, mine.clever), next = order[i + 1], theirs = (next && (!best || (best.p < 0.5))) ? plan(next, st, left.get(next.uuid).clever) : null;
        if ( theirs && (theirs.p < 0.95) && h.trained.includes(theirs.skill) ) { step(st, ch, who, { t: "aid", actor: h.uuid, whom: next.uuid, skill: theirs.skill, amount: h.helps ?? 2, ok: (h.skills[theirs.skill] + roll(20)) >= SAGA.challenge.aidDc }); continue; }
        if ( !best ) { step(st, ch, who, { t: "aid", actor: h.uuid, whom: "", ok: false }); continue; }
        mine.clever = !mine.clever;
        const throwIt = () => { let d = roll(20); if ( best.twice ) d = Math.max(d, roll(20)); return d + best.mod - best.dc; };
        let by = throwIt(), forced = false;
        const spare = mine.again[best.skill];
        if ( (by < 0) && spare ) { by = Math.max(by, throwIt()); if ( spare !== true ) mine.again[best.skill]--; }
        const free = fx.antagonist || fx.containment || fx.timed || (fx.closeCall && (by > -5));
        if ( (by < 0) && (by >= -4) && ((mine.force > 1) || (mine.force && (((h.force ?? 0) < 3) || (st.lost >= 2)))) ) { by += roll(6); mine.force--; sum.force++; forced = true; }
        if ( (by < 0) && !free && (st.lost === SAGA.challenge.failures - 1) ) { const saver = heroes.find(x => left.get(x.uuid).retry); if ( saver ) { left.get(saver.uuid).retry = false; by = Math.max(by, throwIt()); } }
        const made = (by < 0) && fx.second && (st.lost >= SAGA.challenge.failures - 1), lent = !fx.recovery && mine.recover, mend = (by >= 5) && (st.lost >= 2) && !fx.degenerating && (fx.recovery || lent);
        if ( mend && lent ) mine.recover = false;
        if ( made ) sum.paid++;
        step(st, ch, who, { t: "act", id: "x", actor: h.uuid, skill: best.skill, by, forced, made, mend, lead: h.lead, learn: h.learn, luck: h.luck, safe: h.safe });
      }
      const foe = ch.stages[st.stage].fx.antagonist;
      while ( st.foeDue && !st.over && foe ) step(st, ch, who, { t: "foe", ok: roll(20) + foeBonus(ch.cl, foe) >= dcOf({ how: foe.how }, 0, 0) });
    }
    sum.rounds += st.round;
    if ( st.over === "won" ) { sum.win++; sum.lost += st.lost; }
  }
  const st = start();
  return { win: sum.win / runs, lost: sum.win ? sum.lost / sum.win : 0, force: sum.force / runs, rounds: sum.rounds / runs, paid: sum.paid / runs, best: heroes.map(h => { const b = plan(h, st, false); return { name: h.name, skill: b?.skill ?? "", chance: b?.p ?? 0 }; }) };
}
