/**
 * What the result of a skill use does.
 *
 * A use carries effects, as a talent or a Force power does. Each is tied to the result: by the total reached
 * (atResult), by how far the check succeeded (atMargin) or by how far it failed (atFailBy). When the use is rolled
 * the ones its result calls for are put in place: hit points given back, steps on the condition track, a
 * condition, damage, a change of attitude. A Force Point or a reroll afterwards works it out again.
 *
 * A use set against another's check asks the other side to roll: a request goes to whoever runs each target,
 * and each answer settles the use against that creature.
 */

import { useEffect } from "./effects.mjs";
import { SAGA } from "./config.mjs";
import { classKeys, rollModifiers } from "./modifiers.mjs";
import { relay } from "./relay.mjs";
import { formulaData } from "./formula.mjs";

/**
 * The class levels an item's amounts ask about ("@levels.sithLord"), with none for a class its user has no levels in: an amount
 * that names such a class is still worked out, not left unread.
 */
export function levelsFor(effects, own = {}) {
  const named = [...JSON.stringify(effects ?? []).matchAll(/@levels\.([A-Za-z]\w*)/g)].map(m => m[1]);
  return named.length ? { ...Object.fromEntries(named.map(key => [key, 0])), ...own } : null;
}

const ID = "saga-edition";
const U = (key, data) => data ? game.i18n.format(`SAGA.SkillUse.${key}`, data) : game.i18n.localize(`SAGA.SkillUse.${key}`);
const has = value => (value !== null) && (value !== undefined);

/** The words a use goes by when what came of it is told: its name, its key, the skill, its tags, the kinds of effect it is. */
const toldTags = (item, ctx) => [item.name, item.system.key, ctx.skill, ...(item.system.tags ?? []), ...(item.system.effectKinds ?? [])].filter(Boolean);

/**
 * Give whatever of an item's effects a result calls for.
 * @param {Actor} actor       Who made the check
 * @param {Item} item         The use (or anything else with effects tied to a result)
 * @param {object} o
 * @param {number} o.total            The check
 * @param {boolean|null} o.success    Whether it succeeded; null when it was set against nothing
 * @param {number} [o.by]             By how much it succeeded or failed
 * @param {Token[]} [o.tokens]        The creatures it was made on
 * @returns {Promise<string[]>}  What was given, by label
 */
export async function applyByResult(actor, item, { total, success = null, by = 0, tokens = [], given = null, vars = {}, leeway = 0, shield = null, noTarget = false, brings = null }) {
  // (noTarget: it was made on a thing that takes no effects; what would go on its target is left out.)
  const all = (item.system.effects ?? []).map((def, index) => ({ def, index })).filter(e => !noTarget || (e.def.applies !== "target"));
  const said = [];
  const levels = levelsFor(item.system.effects, formulaData({ system: actor.system, classes: actor.itemTypes?.class ?? [], talents: [] }).levels ?? {});
  if ( levels ) vars = { ...vars, levels };
  const give = async e => {
    // What a failure brings on its maker (a fall): the card offers it, and what it puts an end to is over.
    if ( e.def.setsHazard && (e.def.applies === "self") ) {
      const { inPlaceOf } = await import("./effects.mjs"), gone = inPlaceOf(actor.effects, e.def.takesPlaceOf, actor.uuid).map(x => x.id);
      if ( gone.length ) await actor.deleteEmbeddedDocuments("ActiveEffect", gone);
      if ( brings ) brings.hazard = e.def.setsHazard;
      return;
    }
    if ( (await useEffect(actor, item, e.index, { free: true, given, vars, tokens: shield ? [shield] : tokens, asTarget: !!shield })) === false ) return;
    said.push(e.def.label || item.name);
    // (A use of something given back: an effect put in place for free does none of what it gives besides, so it is done here.)
    if ( e.def.regainsUse ) await (await import("./triggers.mjs")).giveBesides(actor, item, { label: e.def.label, regainsUse: e.def.regainsUse }, { vars });
    // (Round 9, L) Shield Rating the result gives back: once for one roll.
    else if ( e.def.restoresShield && !(given && given[`shield${e.index}`]) ) { if ( given ) given[`shield${e.index}`] = true; await (await import("./triggers.mjs")).giveBesides(actor, item, { label: e.def.label, restoresShield: e.def.restoresShield }, { vars }); }
    // Movement the result gives (so far of one's speed climbed or swum): put on its maker's place in the turn, to be moved on the map. Once for one roll.
    else if ( (e.def.grants === "move") && !(given && given[`moved${e.index}`]) ) {
      if ( given ) given[`moved${e.index}`] = true;
      // (Climbing where gravity is not the usual: twice as far in low gravity, half as far in high, 1 square at least.)
      const g = item.system.gravityClimb ? (await import("./skilluse.mjs")).gravityAt(actor) : "", far = e.def.grantSquares || "@speed";
      const def = (g === "low") ? { ...e.def, grantSquares: `(${far}) * 2` } : (g === "high") ? { ...e.def, grantSquares: `max(1, floor((${far}) / 2))` } : e.def;
      await (await import("./triggers.mjs")).giveBesides(actor, item, def, { other: (shield ?? tokens[0])?.actor ?? null, vars });
    }
  };
  // By the total: what the highest result reached gives.
  const reached = all.filter(e => (e.def.atResult > 0) && (total >= e.def.atResult));
  const top = Math.max(0, ...reached.map(e => e.def.atResult));
  for ( const e of reached.filter(x => x.def.atResult === top) ) await give(e);
  // By how far it succeeded, or failed: everything that margin reaches.
  if ( success === true ) for ( const e of all.filter(x => has(x.def.atMargin) && (by >= x.def.atMargin)) ) await give(e);
  if ( success === false ) for ( const e of all.filter(x => has(x.def.atFailBy) && (by >= x.def.atFailBy + ((x.def.atFailBy > 0) ? (leeway ?? 0) : 0))) ) await give(e);
  return [...new Set(said)];
}

/** Whose token what was given is noted under: a token of its own, or the creature a linked one stands for. */
export const givenTo = (key, tokens) => tokens.find(t => (t.id === key) || (t.document?.actorLink && (t.actor?.id === key)));

/**
 * Take back what an earlier working-out of a roll put on creatures: effects from these sources, steps on the
 * condition track, a change of attitude, hit points given back. Damage dealt is not undone.
 */
export async function takeBack(actor, given, sources, tokens) {
  for ( const [key, had] of Object.entries(given ?? {}) ) {
    if ( !had || (typeof had !== "object") ) continue;
    const token = (key === "self") ? null : givenTo(key, tokens);
    const them = (key === "self") ? actor : token?.actor;
    if ( !them ) continue;
    const gone = them.effects.filter(e => sources.has(e.origin) && (e.flags?.[ID]?.fromActor === actor.uuid) && !e.flags?.[ID]?.maintains).map(e => e.id);
    if ( gone.length ) await relay("endEffects", { actor: them.uuid, ids: gone, taken: true });
    const where = token ? { scene: token.document.parent.id, token: token.id } : null;
    if ( (had.steps || had.attitude) && where ) await relay("applyEffects", { keep: false, tempHp: null, targets: [{ ...where, data: { flags: { [ID]: { attitude: -(had.attitude ?? 0) } } }, steps: -(had.steps ?? 0) }] });
    else if ( had.steps ) await actor.update({ "system.condition": Math.clamp((actor.system.condition ?? 0) + had.steps, 0, CONFIG.SAGA.conditionTrack.length - 1) });
    if ( had.healed && where ) await relay("adjustHp", { ...where, delta: -had.healed });
    Object.assign(had, { steps: 0, heal: 0, hurt: 0, healed: 0, harm: 0, attitude: 0 });
  }
}

/**
 * Work out what a use's roll comes to and put it in place. `first` is false when the total changed afterwards.
 * What was settled before the roll is kept on the card: flags.useResult { use, targets, given, base }.
 */
/**
 * A creature a use was made on, from where it was noted ({ scene, token }): its token on the canvas, or, on a client that has another
 * scene in view, the same shape made of its document (as triggers.mjs aimAt), so that what is settled there comes out the same.
 */
export function standingAt(where) {
  const doc = where ? game.scenes.get(where.scene)?.tokens.get(where.token) : null;
  return doc ? (doc.object ?? { actor: doc.actor, document: doc, id: doc.id, name: doc.name }) : null;
}

/** A jump's landing: pointed at on the map, no farther than the squares cleared; the move is part of the jumper's own movement. */
async function landLeap(actor, squares, what) {
  const { tokenIn } = await import("./standing.mjs"), doc = tokenIn(actor);
  if ( !doc?.object || (doc.parent !== canvas?.scene) || !doc.isOwner ) return;
  const at = await (await import("./triggers.mjs")).pickPlace(doc, squares, what);
  if ( at ) await doc.update({ x: at.x, y: at.y });
}

export async function settleUse(actor, message, total, first = true) {
  const ctx = foundry.utils.deepClone(message.flags?.[ID]?.useResult);
  const item = ctx?.use ? await fromUuid(ctx.use) : null;
  if ( !item || !actor?.isOwner ) return;
  // (A free-standing object is no creature to put an effect on: what the use does to it is its own, freeobjects.mjs.)
  const tokens = (ctx.targets ?? []).map(t => standingAt(t)).filter(t => t?.actor && ((t.document ?? t).flags?.[ID]?.thing?.kind !== "object"));
  if ( !first ) await takeBack(actor, ctx.given, new Set([item.uuid]), tokens);
  ctx.given ??= {};
  const v = message.flags?.[ID]?.roll?.verdict;
  const against = (v?.kind === "dc") ? v.dc : (v?.kind === "versus") ? v.defense : null;
  // Set against another's check, with someone to make it: nothing is settled until they have answered.
  // (A check that is itself the answer to a request asks nobody in turn: it stands against what was asked.)
  const forCall = !!message.flags?.[ID]?.roll?.call;
  const waits = (item.system.against === "opposed") && item.system.opposedSkill && tokens.length && !forCall;
  // (Made for a friend, what it gives is theirs.)
  const shield = ctx.shield ? standingAt(ctx.shield) : null;
  const success = (waits || (against === null)) ? null : (!!v.sure || (total >= against));
  // (Damage it stopped of an attack on its user just before; and dice rolled once for everyone it is made on.)
  const { lastHurt } = await import("./allies.mjs"), once = { negated: (ctx.negated ??= lastHurt(actor)), dice: (ctx.dice ??= {}) };
  // Damage its user has just taken is cut by it, or the fall that is coming (hazards.mjs). Worked out again with the total.
  if ( ctx.cuts && (success !== null) ) await (await import("./hazards.mjs")).cutByUse(actor, message, { cuts: ctx.cuts, skill: ctx.skill, pass: success, by: total - against, on: ctx.cutOn ?? null });
  // Its user is given back a share of all the damage it did.
  const drain = async () => {
    if ( !(item.system.drains > 0) ) return;
    const whole = Math.floor(tokens.reduce((n, t) => n + (ctx.given[t.actor.token?.id ?? t.actor.id]?.harm ?? 0), 0) * item.system.drains), more = whole - (ctx.drained ?? 0);
    ctx.drained = whole;
    if ( more > 0 ) await actor.update({ "system.hp.value": Math.min(actor.system.hp.max, actor.system.hp.value + more) });
  };
  // Optional rule: a block that exactly equals the attack locks the blades.
  if ( first && success && item.system.lockOnTie && SAGA.options?.saberLock && (against !== null) && (total === against) && ctx.attacker ) import("./sabers.mjs").then(m => m.saberLock(actor, fromUuidSync(ctx.attacker)));
  // What was planned before the roll comes of it, once. (Made good by a Force Point afterwards, it still does.)
  if ( message.sagaWork && success ) { const work = message.sagaWork; message.sagaWork = null; work.done(true); }
  // Optional rule, droid quirks: a quirk waiting on a droid comes with its repair; a memory wipe takes its software quirks.
  if ( first && success && (item.system.bringsQuirk || item.system.wipesQuirks) ) import("./droid.mjs").then(m => m.quirksAfter(item.system, tokens.map(t => t.actor)));
  // A plea to turn from the dark side: remembered as it is made, and heard once it succeeds.
  if ( (item.system.lowersDarkSide || item.system.oncePerLevel) && tokens.length && (first || (success && !ctx.heard)) ) {
    if ( success ) ctx.heard = true;
    import("./temptation.mjs").then(m => m.afterPlea(item.system, tokens.map(t => t.actor), { made: first, success: !!success }));
  }
  // Made on several creatures, it is judged against each one's own defense.
  if ( (item.system.against === "defense") && (tokens.length > 1) ) {
    const lines = [], { tell } = await import("./triggers.mjs");
    for ( const t of tokens ) {
      const d = (t.actor.system.defenses?.[item.system.defense]?.total ?? 10) + rollModifiers(t.actor.system.modifiers?.reminders ?? [], [`defense.${item.system.defense}`], "", { skipPlain: true, kinds: [...(item.system.effectKinds ?? [])],
        when: [...classKeys(actor), `use:${item.system.key}`], tags: toldTags(item, ctx).map(x => String(x).toLowerCase()), against: [actor.uuid] }).bonus, ok = total >= d;
      const got = await applyByResult(actor, item, { total, success: ok, by: Math.abs(total - d), tokens: [t], given: ctx.given, vars: { ...once, total, margin: total - d, dc: d, skill: ctx.skill || "all" } });
      if ( first && item.system.retryWait ) await rememberTry(actor, item.system, [t], ok);
      if ( first ) await tell(actor, t.actor, [ok ? "useSuccess" : "useFailure"], { tags: toldTags(item, ctx), total, message: message.id });
      if ( first ) await relay("tellCheck", { actor: t.actor.uuid, others: [actor.uuid], keys: [ok ? "beaten" : "resisted"], about: { tags: toldTags(item, ctx), versus: item.system.defense, total } });
      lines.push(`${t.name}: ${game.i18n.localize(ok ? "SAGA.Card.beats" : "SAGA.Card.fails")}${got.length ? ` (${got.join(", ")})` : ""}`);
    }
    await drain();
    const was = message.flags?.[ID]?.roll?.card ?? {}, kept = first ? (was.outcome ?? []) : (ctx.base ?? []);
    ctx.base = kept;
    return message.canUserModify(game.user, "update") ? message.update({ [`flags.${ID}.useResult`]: ctx, [`flags.${ID}.roll.card.outcome`]: [...kept, ...lines] }) : null;
  }
  const brings = {}, said = await applyByResult(actor, item, { total, success, by: (against === null) ? 0 : Math.abs(total - against), tokens, shield, brings, given: ctx.given,
    noTarget: (ctx.targets ?? []).some(t => standingAt(t)?.document?.flags?.[ID]?.thing?.kind === "object"),
    vars: { ...once, total, margin: (against === null) ? 0 : total - against, dc: against ?? 0, skill: ctx.skill || "all", ...(ctx.madeOn ? { madeOn: ctx.madeOn } : {}) }, leeway: (item.type === "skillUse") ? (await import("./skilluse.mjs")).useChange(actor, { name: item.name, key: item.system.key, tags: [...(item.system.tags ?? [])] }, "failBy") : 0 });
  await drain();
  ctx.brings = brings.hazard ?? "";
  // A result that stands in place of a defense is taken up from the card of what it answers (triggers.mjs lentButtons): the late cards
  // set against its maker are drawn again, so that it is offered there now and not only when something else redraws them.
  if ( (item.system.effects ?? []).some(e => e.lendsResult) ) for ( const m of game.messages.contents.slice(-12) ) { const w = m.flags?.[ID]?.roll?.verdict; if ( w && [actor, ...tokens.map(t => t.actor)].some(a => a && [w.target, w.on].includes(a.uuid)) ) ui.chat?.updateMessage?.(m); }
  if ( ctx.attacker ) for ( const e of (shield?.actor?.isOwner ? shield.actor : actor).effects.filter(x => (x.origin === item.uuid) && x.flags?.[ID]?.nextDamage && !x.flags[ID].nextDamageFrom) ) await e.update({ [`flags.${ID}.nextDamageFrom`]: ctx.attacker, [`flags.${ID}.nextDamageOf`]: message.sagaAnswers || message.flags?.[ID]?.answers || "" });
  // Made once a turn: this turn is remembered. A check its creature makes: asked for now.
  if ( first && item.system.oncePerTurn ) { const { turnNow } = await import("./skilluse.mjs"); if ( turnNow() ) await actor.setFlag(ID, `turnUse.${item.system.key}`, turnNow()); }
  if ( first && item.system.asksTarget && tokens.length && (success !== false) ) { const { postCall } = await import("./skilluse.mjs"); await postCall({ skill: item.system.asksTarget, dc: null, hidden: false, actors: tokens.map(t => t.actor) }); }
  // A failure is remembered: some uses may not be tried again, or not yet.
  if ( first && item.system.retryWait && (success !== null) ) await rememberTry(actor, item.system, tokens, success);
  // Set against another's check: each creature it was made on is asked for theirs.
  if ( first && waits ) {
    const { postCall, answererOf } = await import("./skilluse.mjs"), who = new Map();
    // (For a craft its pilot answers: the answer is looked for under the pilot.)
    for ( const t of tokens ) who.set(t, (await answererOf(t.actor)).uuid);
    await postCall({ skill: item.system.opposedSkill, alt: item.system.opposedAlt || "", use: item.system.opposedUse || "", dc: total - (item.system.opposedBonus ?? 0), hidden: false,
      actors: tokens.map(t => t.actor), opposes: { message: message.id, actor: actor.uuid, total, tokens: tokens.map(t => ({ scene: t.document.parent.id, token: t.id, actor: who.get(t) })) } });
  }
  // What a look round tells: a line for each creature.
  if ( item.system.scan && (success === true) ) {
    const S = await import("./skilldeeds.mjs"), lines = S.scanLines(actor, item.system, tokens);
    // (What is for its maker and the GM alone is whispered to them, once.)
    if ( !S.PRIVATE_SCANS.has(item.system.scan) ) said.push(...lines, ...(ctx.craftSeen ??= await S.scanVehicles(actor, item)));
    else if ( first && lines.length ) await foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), whisper: game.users.filter(u => u.isGM || actor.testUserPermission(u, "OWNER")).map(u => u.id),
      content: `<p><strong>${foundry.utils.escapeHTML(item.name)}</strong></p>${lines.map(line => `<p>${foundry.utils.escapeHTML(line)}</p>`).join("")}` });
  }
  // (The defense it was judged against: the one chosen in the window where the use names none of its own.)
  // (A check's verdict carries that defense by its name on the card; an attack's by its key.)
  const judged = (v?.kind === "versus") ? (v.versus || ["reflex", "fortitude", "will"].find(key => game.i18n.localize(`SAGA.Defense.${key}`) === v.label) || "") : "";
  const told = { tokens, tags: toldTags(item, ctx), versus: judged || ((item.system.against === "defense") ? item.system.defense : ""), total };
  if ( success !== null ) setTimeout(() => import("./triggers.mjs").then(T => T.afterCheck(message, actor, { success, ...told })), 300);
  // (One that only measures how far or how much cannot fail: made, it is done.)
  else if ( first && (item.system.against === "result") ) setTimeout(() => import("./triggers.mjs").then(T => T.tell(actor, tokens[0]?.actor ?? null, ["useSuccess"], { tags: told.tags, total, message: message.id })), 300);
  // An attack turned aside: whoever made it is told of to what answers that. (How it was made goes with it.)
  // (Not a Force power turned aside as one: that is no attack.)
  if ( first && success && ctx.attacker && (item.system.dcFrom === "attack") && !game.messages.get(message.sagaAnswers || message.flags?.[ID]?.answers)?.flags?.[ID]?.power ) {
    const by = fromUuidSync(ctx.attacker), r = game.messages.contents.slice(-25).toReversed().find(m => (m.flags?.[ID]?.roll?.actor === ctx.attacker) && (m.flags[ID].roll.verdict?.kind === "attack"))?.flags[ID].roll ?? {};
    if ( by ) setTimeout(() => import("./triggers.mjs").then(T => T.tell(actor, by, ["negatesAttack"], { tags: toldTags(item, ctx), when: [...(r.when ?? []), ...(r.area?.length ? ["area"] : [])] })), 350);
  }
  // The words its result brought are those of the total now standing.
  const card = message.flags?.[ID]?.roll?.card ?? {}, lines = [...(card.lines ?? [])];
  if ( !first && (against !== null) && (item.type === "skillUse") && Number.isFinite(ctx.rolled) && (ctx.rolled !== total) ) {
    const { useOutcome, useChange } = await import("./skilluse.mjs"), s = item.system.toObject(), leeway = useChange(actor, { name: item.name, key: s.key, tags: s.tags ?? [] }, "failBy");
    const old = useOutcome(s, ctx.rolled, against, ctx.row ?? null, leeway), now = useOutcome(s, total, against, ctx.row ?? null, leeway), at = lines.findIndex(line => old.includes(line));
    if ( at >= 0 ) { const rest = lines.filter(line => !old.includes(line)); rest.splice(at, 0, ...now); lines.splice(0, lines.length, ...rest); }
    ctx.rolled = total;
  }
  const base = first ? (card.outcome ?? []) : (ctx.base ?? []);
  ctx.base = base;
  // What it tells its maker is the GM's to say: the GM is asked, with the check and the rule's line for it (learns.mjs).
  // (Made in answer to a use set against it, it is settled there: answerOpposed asks.)
  const answersUse = forCall && !!game.messages.get(message.flags[ID].roll.call)?.flags?.[ID]?.call?.opposes;
  if ( (item.system.learns === "gm") && !waits && !answersUse ) await (await import("./learns.mjs")).askWhatIsLearned(actor, item, message, { total, success, lines: base,
    // (A search of a free-standing object: what the GM wrote that it holds is the answer offered.)
    prefill: success ? (await import("./freeobjects.mjs")).foundIn(message) : "" });
  // A jump: the squares its result clears; the first time, its landing is pointed at on the map.
  const leapt = ctx.leap ? (await import("./skilluse.mjs")).leapSquares(total, ctx.leap) : null;
  if ( leapt !== null ) said.unshift(U((leapt === 1) ? "clearsOne" : "clears", { n: leapt, m: String(leapt * 1.5).replace(/\.0$/, "") }));
  if ( (leapt > 0) && first && ctx.leap.onMap ) landLeap(actor, leapt, item.name);
  // Made in answer to something, with a result that stands in for a defense: what it answers is judged by it.
  await (await import("./powerdeeds.mjs")).standIn(actor, item, message, total);
  if ( !message.canUserModify(game.user, "update") ) return;
  return message.update({ [`flags.${ID}.useResult`]: ctx, ...(lines.length ? { [`flags.${ID}.roll.card.lines`]: lines } : {}),
    [`flags.${ID}.roll.card.outcome`]: [...base, ...((leapt !== null) ? [said.shift()] : []), ...(said.length ? [game.i18n.format("SAGA.ForcePower.given", { name: said.join(", ") })] : [])] });
}

/** A key for "this use on this creature", or for the use alone. */
const tryKey = (system, token) => (system.retryPer === "use" || !token) ? "any" : token.actor.uuid.replaceAll(".", "_");

async function rememberTry(actor, system, tokens, success) {
  const key = system.key;
  for ( const token of (tokens.length ? tokens : [null]) ) {
    const path = `failed.${key}.${tryKey(system, token)}`;
    if ( success && !system.retryCounts ) { if ( actor.getFlag(ID, path) ) await actor.unsetFlag(ID, path); }
    else await actor.setFlag(ID, path, { n: (((actor.getFlag(ID, path)?.combat ?? "") === (game.combat?.id ?? "")) ? (actor.getFlag(ID, path)?.n ?? 0) : 0) + 1, time: game.time.worldTime, combat: game.combat?.id ?? "", round: game.combat?.round ?? 0, wait: system.retryWait, ...(system.retryCounts ? { spent: true } : {}) });
  }
}

/**
 * Whether a use may be tried now, after an earlier failure.
 * @returns {string}  Why not, or "" when it may
 */
export function refusedRetry(actor, use, tokens, more = 0) {
  if ( !use?.retryWait ) return "";
  for ( const token of (tokens.length ? tokens : [null]) ) {
    const was = actor.getFlag(ID, `failed.${use.key}.${tryKey(use, token)}`);
    if ( !was ) continue;
    // (Something of theirs allows so many more tries in one encounter.)
    if ( more && ((was.n ?? 1) <= more) && (was.combat === (game.combat?.id ?? "")) ) continue;
    const who = token ? { name: token.name } : { name: "" };
    if ( use.retryWait === "never" ) return U(token ? "noRetryOn" : "noRetry", who);
    if ( (use.retryWait === "day") && (game.time.worldTime < was.time + 86400) ) return U(token ? "noRetryDayOn" : "noRetryDay", who);
    if ( (use.retryWait === "encounter") && was.combat && (game.combat?.id === was.combat) ) return U(was.spent ? "spentEncounter" : "noRetryEncounter");
    if ( (use.retryWait === "round") && was.combat && (game.combat?.id === was.combat) && (game.combat.round === was.round) ) return U(was.spent ? "spentRound" : "noRetryRound");
  }
  return "";
}

/** The other side's answer to a use set against their check: settle the use against that creature. Called on the GM's client. */
export async function answerOpposed(call, roll) {
  const o = call?.opposes;
  if ( !o || !game.users.activeGM?.isSelf ) return;
  const roller = fromUuidSync(o.actor), origin = game.messages.get(o.message);
  const where = (o.tokens ?? []).find(t => t.actor === roll.actor);
  const token = where ? standingAt(where) : null;
  const ctx = origin?.flags?.[ID]?.useResult;
  const item = ctx?.use ? await fromUuid(ctx.use) : null;
  if ( !roller || !token || !item ) return;
  // The one who made the use wins only by beating the answer: an answer that equals it stops them.
  // (Some are never easier than a number of their own.)
  const theirs = Math.max(roll.total + (item.system.opposedBonus ?? 0), item.system.opposedLeast ?? 0);
  const success = o.total > theirs || (theirs > roll.total + (item.system.opposedBonus ?? 0)) && (o.total === theirs);
  const given = foundry.utils.deepClone(ctx.given ?? {});
  const said = await applyByResult(roller, item, { total: o.total, success, by: Math.abs(o.total - theirs), tokens: [token], given,
    vars: { total: o.total, margin: o.total - theirs, dc: theirs, skill: ctx.skill || "all", openTo: ctx.openTo ?? "" } });
  if ( item.system.retryWait ) await rememberTry(roller, item.system, [token], success);
  import("./triggers.mjs").then(async T => {
    await T.tell(roller, token.actor, [success ? "useSuccess" : "useFailure"], { tags: toldTags(item, ctx), total: o.total });
    // (What answers an enemy who failed against one's own check: told to the one who stopped them.)
    if ( !success ) await T.tell(token.actor, roller, ["foiled"], { tags: toldTags(item, ctx), total: theirs });
  });
  // What the winner learns of it is the GM's to say and to send (learns.mjs): the one who made the use, where the use tells; the one who
  // answered, where the use they answered with does. The answer the game knows is written for the GM already, and one who was hidden is shown.
  const L = await import("./learns.mjs"), { tokenIn } = await import("./standing.mjs"), { findUse } = await import("./skilluse.mjs");
  const placeAt = t => t ? { scene: (t.document ?? t).parent.id, token: (t.document ?? t).id } : null, hid = t => !!(t?.document ?? t)?.hidden;
  if ( item.system.learns === "gm" ) await L.askWhatIsLearned(roller, item, origin, { total: o.total, success, about: token.id,
    prefill: success ? `${token.name}: ${item.system.success ?? ""}` : "", reveal: (success && hid(token)) ? { ...placeAt(token), name: token.name } : null });
  const answer = item.system.opposedUse ? findUse(item.system.opposedUse, token.actor) : null, mine = tokenIn(roller);
  if ( answer?.learns === "gm" ) await L.askWhatIsLearned(token.actor, answer, origin, { total: roll.total, success: !success, about: `${token.id}.answer`,
    prefill: !success ? `${mine?.name ?? roller.name}: ${answer.success ?? ""}` : "", reveal: (!success && hid(mine)) ? { ...placeAt(mine), name: mine.name } : null });
  const card = origin.flags?.[ID]?.roll?.card ?? {};
  const line = `${token.name}: ${U(success ? "opposedWon" : "opposedLost", { total: theirs })}${said.length ? ` ${game.i18n.format("SAGA.ForcePower.given", { name: said.join(", ") })}` : ""}`;
  return origin.update({ [`flags.${ID}.useResult.given`]: given, [`flags.${ID}.roll.card.outcome`]: [...(card.outcome ?? []), line] });
}
