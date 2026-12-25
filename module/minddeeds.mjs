/**
 * What minds and the Force do to one another between two rolls: a power that may not be tried on somebody again, a power
 * lessened by a rebuke that failed, a die kept to stand in for somebody else's, a defense lent for one attack, a flying
 * target that fights the power moving it, one who may not look for somebody.
 */
import { onRelay, relay } from "./relay.mjs";
import { placeOf } from "./near.mjs";
import { squaresApart } from "./threat.mjs";
import { onGround } from "./senses.mjs";
import { barredOn, holdsFirm } from "./mindfields.mjs";

const ID = "saga-edition";
const M = (key, data) => data ? game.i18n.format(`SAGA.Mind.${key}`, data) : game.i18n.localize(`SAGA.Mind.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const tokenOf = actor => actor?.token ?? actor?.getActiveTokens?.(false, true)[0] ?? null;
const tokenAt = r => game.scenes.get(r?.scene)?.tokens.get(r?.token) ?? null;
const post = (actor, line) => foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), content: `<p>${esc(line)}</p>` });

/** Whether nothing that blocks sight stands between two tokens. Not known (another scene, no map in view): yes. */
export function clearBetween(a, b) {
  if ( !a?.object || !b?.object || (a.parent !== b.parent) ) return true;
  return !CONFIG.Canvas.polygonBackends.sight.testCollision(a.object.center, b.object.center, { type: "sight", mode: "any" });
}

/**
 * What keeps an effect from those it is meant for: too far away, out of sight, a skill they are not trained in. Said for each;
 * a player is held to it, the GM goes on.
 * @returns {boolean}  Whether it may go on
 */
export function mayReach(actor, item, def, tokens) {
  const mine = tokenOf(actor), why = [];
  for ( const t of tokens ) {
    const doc = t.document ?? t, name = t.name ?? doc.name;
    if ( (def.within > 0) && mine && (mine.parent === doc.parent) && (squaresApart(placeOf(mine), placeOf(doc), mine.parent.grid.size) > def.within) ) why.push(M("tooFar", { name, n: def.within }));
    if ( def.inSight && !clearBetween(mine, doc) ) why.push(M("outOfSight", { name }));
    if ( def.onlyTrained && !t.actor.system.skills?.[def.onlyTrained]?.trained ) why.push(M("notTrained", { name, skill: game.i18n.localize(`SAGA.Skill.${def.onlyTrained}`) }));
  }
  if ( why.length ) ui.notifications.warn(`${item.name}: ${why.join(" ")}`);
  return !why.length || game.user.isGM;
}

/* -------------------------------------------- */
/*  A power not to be tried on somebody again   */
/* -------------------------------------------- */

const barsOn = actor => (actor?.effects ?? []).filter(e => e.active && e.flags?.[ID]?.barsPower).map(e => e.flags[ID].barsPower);
/** Those of some tokens a creature may not use this power on. */
export const barredTokens = (actor, power, tokens) => { const bars = barsOn(actor); return bars.length ? [...tokens].filter(t => t.actor && barredOn(bars, power, t.actor.uuid)) : []; };

/** Aimed at somebody it may not be used on again: a player is refused, the GM is told. */
export function refusedPower(actor, power, tokens) {
  const barred = barredTokens(actor, power, tokens);
  if ( !barred.length ) return false;
  ui.notifications.warn(M("notAgain", { names: barred.map(t => t.name).join(", "), power }));
  return !game.user.isGM;
}

/** Those whom an area takes in and who may not be aimed at: left out of it. */
export function leaveBarred(actor, power) {
  const barred = barredTokens(actor, power, game.user.targets);
  for ( const t of barred ) t.setTarget(false, { releaseOthers: false });
  if ( barred.length ) ui.notifications.info(M("notAgain", { names: barred.map(t => t.name).join(", "), power }));
}

/* -------------------------------------------- */
/*  One who may not look for somebody           */
/* -------------------------------------------- */

/** A Perception check to notice somebody whose doing keeps this creature from it: a player is refused, the GM is told. */
export function mayNotNotice(actor, targets, call = null) {
  if ( !targets.includes("skill.perception") ) return false;
  const from = [...(actor.effects ?? [])].filter(e => e.active && e.flags?.[ID]?.cannotNotice).map(e => e.flags[ID].fromActor);
  if ( !from.length ) return false;
  const asked = call ? game.messages.get(call)?.flags?.[ID]?.call : null;
  const about = [asked?.opposes?.actor, asked?.on, ...[...game.user.targets].map(t => t.actor?.uuid)].find(u => u && from.includes(u));
  if ( !about ) return false;
  ui.notifications.warn(M("cannotNotice", { name: actor.name, who: fromUuidSync(about)?.name ?? "?" }));
  return !game.user.isGM;
}

/* -------------------------------------------- */
/*  Set against the power that moves it         */
/* -------------------------------------------- */

/** Whether a token flies or hovers: a creature off the ground, or a craft that never touches it. */
export function isAloft(doc) {
  if ( !doc?.actor ) return false;
  if ( doc.actor.type === "vehicle" ) return ["speeder", "speederBike"].some(k => SAGA.craftKinds(doc.actor).includes(k)) || (SAGA.craftIs(doc.actor, "starship") && !SAGA.craftIs(doc.actor, "pilotless"));
  return !onGround(doc) || (doc.movementAction === "fly");
}

/** What a power's card keeps for a flying target that may fight it: where it stood, and what its check must equal. */
export const resistance = (target, stood) => (target && isAloft(target.document)) ? { scene: target.document.parent.id, token: target.id, ...stood } : null;

/** The grapple check of one a power is moving: equal to the power's or better, it stays where it was. */
async function fightPower(message) {
  const p = message.flags?.[ID]?.power, doc = tokenAt(p?.fights), actor = doc?.actor;
  if ( !actor?.isOwner || p.fights.done ) return;
  const { promptCheck } = await import("./rolls.mjs"), total = message.flags[ID].roll?.total ?? 0;
  const card = await promptCheck(actor, { mod: actor.system.grapple?.total ?? actor.system.grapple ?? 0, flavor: M("fights", { power: p.name }), targets: ["grapple"],
    use: { free: true, when: ["grapple"], tags: ["grapple", "resist"], resolve: () => ({ fixed: [], notes: [], dc: { value: total, label: p.name }, outcome: null, gains: null }) } });
  if ( card ) await relay("powerFought", { message: message.id, total: card.flags?.[ID]?.roll?.total ?? 0 });
}

/* -------------------------------------------- */
/*  A die kept, a defense lent                  */
/* -------------------------------------------- */

/** What an effect that keeps a d20 rolls as it is used, and says in the chat. */
export async function keepDie(actor, item) {
  const roll = await new foundry.dice.Roll("1d20").evaluate();
  await roll.toMessage({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), flavor: esc(M("kept", { source: item.name })) });
  return roll.total;
}

/** The effects of one kind on creatures this user runs, on the scene in view. */
const mineWith = test => (canvas?.ready ? canvas.scene.tokens.contents : []).filter(t => t.actor?.isOwner).flatMap(t => [...t.actor.effects].filter(e => e.active && test(e.flags?.[ID] ?? {})).map(e => ({ e, t })));

/** On a roll's card: a die kept for it, a defense lent against it, a flying target's answer to a power. */
function cardButtons(message, html) {
  // (Rolled out of this viewer's sight, a blind roll: nothing is added that would tell of it.)
  if ( message.isContentVisible === false ) return;
  const f = message.flags?.[ID] ?? {}, r = f.roll;
  if ( !r?.actor || !game.messages.contents.slice(-12).includes(message) ) return;
  const out = [], roller = fromUuidSync(r.actor), at = tokenOf(roller), v = r.verdict;
  if ( (r.natural > 0) && at ) for ( const { e, t } of mineWith(x => x.keptDie > 0) ) {
    const die = e.flags[ID].keptDie;
    if ( (t.actor === roller) || (t.parent !== at.parent) || (die === r.natural) || !clearBetween(t, at) ) continue;
    out.push({ text: M("useDie", { was: r.natural, n: die, source: e.flags[ID].of || e.name }), run: async () => {
      await relay("changeRoll", { message: message.id, gift: { amount: die - r.natural, natural: die, line: M("dieUsed", { source: e.name, was: r.natural, n: die }), source: e.name } }); await e.delete(); } });
  }
  const them = ["attack", "versus"].includes(v?.kind) && Number.isFinite(v.defense) ? fromUuidSync(v.target || v.on || "") : null;
  for ( const e of (them?.effects ?? []).filter(x => x.active && x.flags?.[ID]?.lendsOwnDefense) ) {
    const giver = fromUuidSync(e.flags[ID].fromActor ?? ""), theirs = giver?.system.defenses?.[v.versus || r.versus || "reflex"]?.total;
    if ( giver?.isOwner && (theirs > v.defense) ) out.push({ text: M("lendDefense", { n: theirs, was: v.defense, name: them.name, source: e.name }), run: async () => {
      await relay("changeRoll", { message: message.id, gift: { amount: v.defense - theirs, line: M("defenseLent", { source: e.name, n: theirs, was: v.defense }), source: e.name } }); await relay("endEffects", { actor: them.uuid, ids: [e.id] }); } });
  }
  const fights = f.power?.fights;
  if ( fights && !fights.done && tokenAt(fights)?.actor?.isOwner ) out.push({ text: M("fight", { name: tokenAt(fights).name }), run: () => fightPower(message) });
  if ( !out.length ) return;
  const box = document.createElement("div");
  box.className = "saga-card-buttons";
  for ( const o of out ) {
    const b = document.createElement("button");
    b.type = "button"; b.textContent = o.text;
    b.addEventListener("click", async () => { b.disabled = true; try { await o.run(); } finally { b.disabled = false; } });
    box.append(b);
  }
  (html.querySelector(".message-content") ?? html).append(box);
}

/** Called once, at init. */
export function registerMindDeeds() {
  Hooks.on("renderChatMessageHTML", cardButtons);
  // A power does one of those it was aimed at what the result below would.
  onRelay("lowerPower", async ({ message: id, token, source = "" }) => {
    const message = game.messages.get(id), f = message?.flags?.[ID], c = f?.power?.ctx, actor = f?.power ? fromUuidSync(f.power.actor) : null, item = c ? await fromUuid(c.item) : null;
    if ( !actor || !item || (c.lowered ?? []).includes(token) ) return;
    const { settlePower } = await import("./force.mjs");
    return settlePower(actor, item, message, f.roll?.total ?? 0, { ...foundry.utils.deepClone(c), lowered: [...(c.lowered ?? []), token], loweredBy: source }, false);
  });
  // The one a power was moving has answered with a grapple check.
  onRelay("powerFought", async ({ message: id, total }) => {
    const message = game.messages.get(id), f = message?.flags?.[ID], fights = f?.power?.fights, doc = tokenAt(fights), power = f?.roll?.total ?? 0;
    if ( !doc || fights.done ) return;
    await message.update({ [`flags.${ID}.power.fights.done`]: true, [`flags.${ID}.power.ctx.fought`]: true });
    if ( !holdsFirm(power, total) ) return post(doc.actor, M("moved", { name: doc.name, total, power }));
    await relay("pushToken", { uuid: doc.uuid, x: fights.x, y: fights.y });
    await relay("sparePower", { message: id, token: doc.id, spared: true });
    return post(doc.actor, M("stays", { name: doc.name, total, power }));
  });
}
