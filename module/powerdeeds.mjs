/**
 * What some Force powers do besides damage and effects: a weapon torn from a hand, a thing hurled at a second creature,
 * a powered item emptied, a power turned aside or back on its user, and what waits for an effect to end.
 * The arithmetic is in powerfields.mjs.
 */
import { SAGA } from "./config.mjs";
import { relay, onRelay } from "./relay.mjs";
import { pickTarget, cannotFall } from "./effects.mjs";
import { spendForcePoint } from "./forcepoints.mjs";
import { placeOf } from "./near.mjs";
import { squaresApart } from "./threat.mjs";
import { drainable, guardOf, rebukeOf, thingLeft, weaponDR } from "./powerfields.mjs";

const ID = "saga-edition";
const P = (key, data) => data ? game.i18n.format(`SAGA.ForcePower.${key}`, data) : game.i18n.localize(`SAGA.ForcePower.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const gm = () => game.users.activeGM === game.user;
const tokenOf = actor => actor?.token ?? actor?.getActiveTokens?.(false, true)[0] ?? null;
const tokenAt = t => t ? (game.scenes.get(t.scene)?.tokens.get(t.token) ?? null) : null;
const say = (actor, text, flags = {}) => foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), content: `<p>${esc(text)}</p>`, flags: { [ID]: flags } });
/** One of these items: the only one there is, or one picked. */
async function pick(list, title) {
  if ( list.length <= 1 ) return list[0] ?? null;
  const { pickFrom } = await import("./picker.mjs"), got = await pickFrom(list.map(i => ({ id: i.id, name: i.name, img: i.img, words: "" })), { title });
  return list.find(i => i.id === got?.id) ?? null;
}

/* -------------------------------------------- */
/*  A weapon torn from a hand                   */
/* -------------------------------------------- */

const heldBy = actor => (actor?.itemTypes?.weapon ?? []).filter(w => (w.system.carry === "held") && !w.system.natural);

/** Whether a hand of theirs holds nothing. */
const handFree = actor => [...(actor.items ?? [])].filter(i => (i.system.carry === "held") && !i.system.natural).reduce((n, i) => n + (i.system.hands ?? 1), 0) < (actor.itemTypes?.species?.[0]?.system.hands ?? SAGA.defaultHands);

/** What a power's card offers against each creature its disarm beat. `harms`: the weapon takes so much damage instead. */
export const disarmFlag = (actor, tokens, harms = 0) => ({ by: actor.uuid, harms, list: tokens.map(t => ({ scene: t.document.parent.id, token: t.id, name: t.name })) });

/** The weapon drops, flies to the user's hand, or is damaged where it is. */
async function disarm(message, index, how) {
  const d = message.flags[ID].disarm, actor = fromUuidSync(d.by), them = tokenAt(d.list[index])?.actor;
  if ( !actor?.isOwner || !them ) return;
  const held = heldBy(them), weapon = await pick(held, them.name);
  if ( !held.length ) return ui.notifications.warn(P("disarmNothing", { name: them.name }));
  if ( !weapon ) return;
  await relay("powerDisarm", { message: message.id, index, how, weapon: weapon.uuid });
}

onRelay("powerDisarm", async ({ message: id, index, how, weapon: uuid }) => {
  const message = game.messages.get(id), d = message?.flags?.[ID]?.disarm, weapon = await fromUuid(uuid), actor = d ? fromUuidSync(d.by) : null;
  if ( !weapon || !actor || d.list[index]?.done ) return;
  const them = weapon.parent, name = them.name;
  await message.update({ [`flags.${ID}.disarm.list`]: d.list.map((x, i) => (i === index) ? { ...x, done: true } : x) });
  // (`both`: the weapon is torn away and takes the damage as well, so the damage is dealt as it goes.)
  if ( (how === "harm") || (d.both && d.harms) ) {
    // (saber: the blow was a lightsaber's.)
    const dr = weaponDR(weapon, { lightsaber: !!d.saber }), left = thingLeft({ hp: weapon.system.objectHp ?? 0, dr }, d.harms), n = Math.max(0, d.harms - dr), broken = (left !== null) && (left <= 0);
    if ( broken ) await weapon.update({ "system.broken": true });
    await say(actor, P(broken ? "weaponBroken" : "weaponHurt", { name, weapon: weapon.name, n }));
    if ( how === "harm" ) return;
  }
  // (One that hangs by a cord cannot be taken: it drops, and stays with its wielder.)
  const { tetheredBy } = await import("./parts.mjs"), cord = (how === "take") ? tetheredBy(weapon) : null;
  if ( cord ) { how = "drop"; await say(actor, game.i18n.format("SAGA.Part.hangs", { weapon: weapon.name, source: cord.name, name: actor.name })); }
  if ( how === "take" ) {
    const data = weapon.toObject(); delete data._id; data.system.carry = "held";
    await actor.createEmbeddedDocuments("Item", [data]);
    await weapon.delete();
    return say(actor, P("tookWeapon", { weapon: data.name, them: name, name: actor.name }));
  }
  await weapon.update({ "system.carry": "dropped" });
  return say(actor, game.i18n.format("SAGA.Deed.disarmed", { name, weapon: weapon.name }));
});

/** An attack a power granted has done damage: its check is set against the Reflex Defense, and the disarm offered. */
async function afterFormAttack(them, { from, message, taken }) {
  const card = game.messages.get(message), power = game.messages.get(card?.flags?.[ID]?.formAttack), d = power?.flags?.[ID]?.power?.disarms;
  if ( !d || !(taken > 0) || !heldBy(them).length || card.flags[ID].disarmed ) return;
  const actor = fromUuidSync(from), token = tokenOf(them), total = power.flags[ID].roll?.total ?? 0, defense = (them.system.defenses?.reflex?.total ?? 10) + d.guard;
  if ( !actor || !token ) return;
  await card.update({ [`flags.${ID}.disarmed`]: true });
  const won = total >= defense;
  await say(actor, P(won ? "disarmWins" : "disarmFails", { name: token.name, total, defense }),
    won ? { disarm: { by: actor.uuid, harms: d.harms ? taken : 0, saber: true, both: true, list: [{ scene: token.parent.id, token: token.id, name: token.name }] } } : {});
}

/* -------------------------------------------- */
/*  A thing hurled at a second creature         */
/* -------------------------------------------- */

/** What a power holds in the air is hurled: its check against the second creature's Reflex Defense. Beaten, both take the damage. */
async function hurl(message) {
  const h = message.flags[ID].power?.hurl, actor = fromUuidSync(message.flags[ID].power?.actor ?? "");
  if ( !h || !actor?.isOwner ) return;
  const thing = tokenAt(h.what), at = await pickTarget(actor, P("hurlButton"));
  if ( !at?.actor || (at.document === thing) ) return;
  const mine = tokenOf(actor), n = (mine && (mine.parent === at.document.parent)) ? squaresApart(placeOf(mine), placeOf(at.document), mine.parent.grid.size) : 0;
  if ( h.reach && (n > h.reach) ) ui.notifications.warn(P("hurlTooFar", { name: at.name, n, reach: h.reach }));
  const total = message.flags[ID].roll?.total ?? 0, defense = at.actor.system.defenses?.reflex?.total ?? 10, name = thing?.name ?? message.flags[ID].power.name;
  await message.update({ [`flags.${ID}.power.hurl`]: null, [`flags.${ID}.power.ctx.hurled`]: true });
  if ( total < defense ) return say(actor, P("hurlMisses", { thing: name, name: at.name, total, defense }));
  // (Its damage done, it can no longer be kept going.)
  const marker = actor.effects.filter(e => e.flags?.[ID]?.maintains === h.item).map(e => e.id);
  if ( marker.length ) await actor.deleteEmbeddedDocuments("ActiveEffect", marker, { sagaKeep: true });
  const { pulse } = await import("./force.mjs");
  return pulse(actor, { dice: h.dice, power: message.flags[ID].power.name, type: message.flags[ID].power.type }, [...(thing?.actor ? [thing] : []), at.document], P("hurlHits", { thing: name, name: at.name }));
}

/* -------------------------------------------- */
/*  A powered item emptied                      */
/* -------------------------------------------- */

/** One powered thing of the target's, chosen, is emptied. */
export async function drainFrom(actor, them, def, more = 0) {
  const order = Object.keys(SAGA.sizes), most = def.sizeUpTo ? order[Math.min(order.length - 1, order.indexOf(def.sizeUpTo) + more)] : "";
  const list = drainable(them?.items, most, order), got = await pick(list, P("drainWhich"));
  if ( !list.length ) return P("drainNothing", { name: them?.name ?? "?" });
  if ( !got ) return "";
  await relay("drainItem", { item: got.uuid });
  return P("drained", { name: them.name, item: got.name });
}
onRelay("drainItem", async ({ item: uuid }) => {
  const item = await fromUuid(uuid), s = item?.system;
  if ( s ) await item.update(Object.fromEntries(["ammoLeft", "runLeft", "chargesLeft"].filter(k => s[k] > 0).map(k => [`system.${k}`, 0])));
});

/* -------------------------------------------- */
/*  A power turned aside, or back on its user   */
/* -------------------------------------------- */

/** The latest Force power aimed at a creature by somebody else, or the one it was asked to answer. */
export function powerAnswered(actor, id = "", within = 0) {
  const aimedAt = m => { const c = m?.flags?.[ID]?.power?.ctx; if ( !c || (m.flags[ID].power.actor === actor.uuid) && !c.reflected ) return null;
    const list = (c.targets ?? []).map(tokenAt).filter(t => t?.actor), own = list.find(t => t.actor === actor);
    // (One that guards its friends too: a friend near enough counts as if it were aimed at them.)
    const mine = tokenOf(actor), friend = (!own && within && mine) ? list.find(t => (t.parent === mine.parent) && (t.disposition === mine.disposition) && (squaresApart(placeOf(mine), placeOf(t), mine.parent.grid.size) <= within)) : null;
    return own ?? friend ?? null; };
  const message = id ? game.messages.get(id) : game.messages.contents.slice(-15).reverse().find(aimedAt), token = aimedAt(message);
  return token ? { message, token } : null;
}

/** What a check against another's power comes to: said on its card, and done to that power. Returns { line, turn }. */
export async function rebuke(ctx, total, actor = null, name = "") {
  const a = ctx.answers, message = a ? game.messages.get(a.message) : null, power = message?.flags?.[ID]?.power;
  if ( !power ) return { lines: [], turn: null };
  const against = power.ctx?.reflected?.dc ?? message.flags[ID].roll?.total ?? 0, came = rebukeOf(total, against), token = tokenAt(a);
  // (A new total may take back what the first one did.)
  if ( !!came !== !!ctx.rebuked ) { ctx.rebuked = !!came; await relay("sparePower", { message: a.message, token: a.token, spared: !!came }); }
  // (Failed: told to what its user has for that.)
  if ( !came && actor && !ctx.failTold ) { ctx.failTold = true; const by = fromUuidSync(power.actor); setTimeout(() => import("./triggers.mjs").then(T => T.tell(actor, by, ["answerFailed"], { tags: [name, "force power"], total, message: a.message, power: power.name })), 300); }
  const user = power.ctx?.reflected ? fromUuidSync(power.ctx.reflected.by) : fromUuidSync(power.actor);
  return { lines: [P("rebukeAgainst", { name: power.name, total: against }), came ? P("rebuked", { name: power.name, target: token?.name ?? "" }) : P("rebukeFails", { name: power.name, total })],
    turn: ((came === "turns") && !ctx.turned) ? { message: a.message, token: a.token, scene: a.scene, on: user?.uuid ?? "", name: user?.name ?? "", dc: total } : null };
}

/** The defense a power, or a check of another kind, is set against by its card: "" where it meets none. */
export const metBy = f => f?.roll?.verdict?.versus || f?.roll?.versus || (f?.power?.ctx?.item ? fromUuidSync(f.power.ctx.item)?.system.versus : "") || "";

/** What of a use lets its result stand in for a defense of its maker's. */
const standsFor = item => [...(item?.system.effects ?? [])].find(e => e.lendsResult && e.lendsDefense) ?? null;

/**
 * A use made in answer to a power whose result stands in for the defense that power meets: the power is judged again by it, and once
 * more if the result changes. It is spent on that one power, and not kept for another.
 */
export async function standIn(actor, item, message, total) {
  const id = message?.flags?.[ID]?.answers, def = id ? standsFor(item) : null, f = game.messages.get(id)?.flags?.[ID];
  if ( !def || !["versus", undefined].includes(f?.roll?.verdict?.kind) || (metBy(f) !== def.lendsDefense) ) return;
  if ( (await relay("standForDefense", { message: id, actor: actor.uuid, defense: def.lendsDefense, total, why: item.name })) === false ) return;
  const spent = actor.effects.filter(e => (e.origin === item.uuid) && (e.flags?.[ID]?.lentFor === def.lendsDefense)).map(e => e.id);
  if ( spent.length ) await actor.deleteEmbeddedDocuments("ActiveEffect", spent);
}
onRelay("standForDefense", async ({ message: id, actor, defense, total, why }) => {
  const message = game.messages.get(id), f = message?.flags?.[ID], v = f?.roll?.verdict, them = fromUuidSync(actor), by = f?.roll?.actor ? fromUuidSync(f.roll.actor) : null;
  if ( !v && !f?.power || !them || !by ) return false;
  const c = f.power?.ctx, power = c ? await fromUuid(c.item) : null, reached = f.roll.total ?? 0, F = power ? await import("./force.mjs") : null;
  const own = (c?.targets ?? []).filter(t => tokenAt(t)?.actor === them).map(t => t.token), key = them.token?.id ?? them.id, had = f.stoodIn?.[key];
  // Damage it has already dealt them is taken back before anything else it did, and dealt again as far as the new result leaves it.
  const { standingDamage, takeBackDamage, applyDamageTo } = await import("./damage.mjs"), notes = standingDamage(them).filter(n => n.flags[ID].dealt.opts?.message === id);
  await takeBackDamage(notes);
  // (What the power has done to them may have lowered that defense: taken back first, by leaving them out of it.)
  if ( power && !had && own.length ) {
    const rolled = foundry.utils.deepClone(f.damage ?? null), shown = foundry.utils.deepClone(f.roll.damageRoll ?? null);
    await F.settlePower(by, power, message, reached, { ...foundry.utils.deepClone(c), spared: [...(c.spared ?? []), ...own] }, false);
    // (With nobody left in it its damage was forgotten: what was rolled stands.)
    if ( rolled && !message.flags[ID].damage ) await message.update({ [`flags.${ID}.damage`]: rolled, [`flags.${ID}.roll.damageRoll`]: shown });
  }
  // What that defense was before anything stood in for it, so that a changed result takes the place of the earlier one.
  const theirs = had?.theirs ?? them.system.defenses?.[defense]?.total ?? 10, mine = [v?.on, v?.target].includes(them.uuid);
  await message.update({ [`flags.${ID}.stoodIn.${key}`]: { theirs, total }, ...(mine ? { [`flags.${ID}.roll.verdict.defense`]: v.defense - (had?.total ?? theirs) + total } : {}),
    [`flags.${ID}.roll.history`]: [...(f.roll.history ?? []), { tag: game.i18n.localize("SAGA.Card.changed"), line: P("stoodIn", { name: them.name, why, total, defense: game.i18n.localize(`SAGA.Defense.${defense}`) }) }] });
  if ( power ) await F.settlePower(by, power, message, reached, { ...foundry.utils.deepClone(message.flags[ID].power.ctx), spared: c.spared ?? [], stood: { ...(c.stood ?? {}), ...Object.fromEntries(own.map(t => [t, { defense, total }])) } }, false);
  else if ( f.useResult ) await (await import("./useresults.mjs")).settleUse(by, message, reached, false);
  const now = message.flags[ID].roll, row = (now.area ?? []).find(r => tokenAt(r)?.actor === them), share = row ? row.share : (mine && (reached < now.verdict.defense)) ? (power?.system.halfOnMiss ? "half" : "none") : "full";
  // (Beaten for nobody any more: what was rolled for it has nobody to fall on.)
  if ( power && (share === "none") && !row && message.flags[ID].damage ) await message.update({ [`flags.${ID}.damage`]: null, [`flags.${ID}.roll.damageRoll`]: null });
  if ( share !== "none" ) for ( const n of notes ) { const d = n.flags[ID].dealt; await applyDamageTo(them, d.amount, { ...d.opts, again: (share === "half") ? { ...(d.again ?? {}), times: 0.5, why } : (d.again ?? {}) }); }
  return true;
});

/** A power is worked out again with somebody left out of it, or taken in again. */
onRelay("sparePower", async ({ message: id, token, spared }) => {
  const message = game.messages.get(id), f = message?.flags?.[ID], c = f?.power?.ctx, actor = f?.power ? fromUuidSync(f.power.actor) : null, item = c ? await fromUuid(c.item) : null;
  if ( !actor || !item ) return;
  const now = new Set(c.spared ?? []);
  if ( spared ) now.add(token); else now.delete(token);
  const { settlePower } = await import("./force.mjs");
  return settlePower(actor, item, message, f.roll?.total ?? 0, { ...foundry.utils.deepClone(c), spared: [...now] }, false);
});

/** A power turned back: the same result, on whoever it now falls on. */
onRelay("turnPower", async ({ message: id, by, dc, card }) => {
  const message = game.messages.get(id), f = message?.flags?.[ID], c = f?.power?.ctx, actor = f?.power ? fromUuidSync(f.power.actor) : null, item = c ? await fromUuid(c.item) : null, who = fromUuidSync(by);
  const done = game.messages.get(card);
  if ( !actor || !item || !who || !done?.flags?.[ID]?.power?.turn ) return;
  await done.update({ [`flags.${ID}.power.turn`]: null, [`flags.${ID}.power.ctx.turned`]: true });
  const { settlePower } = await import("./force.mjs"), total = f.roll?.total ?? 0;
  const send = async (token, name, reflected) => {
    const roll = foundry.utils.deepClone(f.roll), title = P("turnedOn", { power: item.name, name });
    Object.assign(roll, { area: null, damageRoll: null, verdict: null, history: [], forced: true, card: { ...roll.card, title, outcome: [] } });
    const made = await foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor: who }), rolls: message.rolls.slice(0, 1).map(r => r.toJSON()), flavor: esc(title), flags: { [ID]: { roll } } });
    const { given, strength, spared, lowered, fights, fought, answers, rebuked, once, ...rest } = foundry.utils.deepClone(c);
    // (What it cost its user, and what it gave them, is not had twice.)
    await settlePower(actor, item, made, total, { ...rest, given: { cost: true }, area: null, targets: [{ scene: token.parent.id, token: token.id }], reflected }, true);
    return made;
  };
  // Turned back a second time: both suffer it, unless a Force Point spares them.
  if ( c.reflected ) {
    const first = tokenOf(fromUuidSync(c.reflected.by)), mine = tokenOf(who);
    await relay("sparePower", { message: id, token: mine?.id ?? "", spared: false });
    const other = first ? await send(first, who.name, { by: who.uuid, dc, twice: true }) : null;
    const list = [...(mine ? [{ message: id, scene: mine.parent.id, token: mine.id, actor: who.uuid, name: mine.name }] : []), ...(other ? [{ message: other.id, scene: first.parent.id, token: first.id, actor: first.actor.uuid, name: first.name }] : [])];
    return say(who, P("turnedOn", { power: item.name, name: who.name }), { spares: list });
  }
  const back = tokenOf(actor);
  if ( back ) return send(back, who.name, { by: who.uuid, dc });
});

/** One of the two whom a power turned back twice falls on is spared, for a Force Point. */
async function spare(message, index) {
  const x = message.flags[ID].spares?.[index], actor = x ? fromUuidSync(x.actor) : null;
  if ( !actor?.isOwner || x.done || !(await spendForcePoint(actor, { tags: ["force power"] })) ) return;
  await relay("sparePower", { message: x.message, token: x.token, spared: true });
  await relay("sparedOne", { message: message.id, index });
}
onRelay("sparedOne", async ({ message: id, index }) => {
  const message = game.messages.get(id), list = message?.flags?.[ID]?.spares;
  if ( !list?.[index] ) return;
  await message.update({ [`flags.${ID}.spares`]: list.map((x, i) => (i === index) ? { ...x, done: true } : x) });
  return say(fromUuidSync(list[index].actor), P("spared", { name: list[index].name }));
});

/* -------------------------------------------- */
/*  What waits for an effect to end             */
/* -------------------------------------------- */

const carriesOn = (actor, origin) => actor.effects.some(e => (e.origin === origin) && e.flags?.[ID]?.proneAfter);
/** Falls prone, unless the power holds it again. */
const fallsAfter = (uuid, origin, wait) => setTimeout(async () => {
  const actor = fromUuidSync(uuid);
  if ( !actor || carriesOn(actor, origin) || actor.statuses?.has("prone") || cannotFall(actor) ) return;
  await actor.toggleStatusEffect("prone", { active: true });
}, wait);
const markerOf = (origin, giver) => fromUuidSync(giver ?? "")?.effects?.find(m => m.flags?.[ID]?.maintains && (m.origin === origin)) ?? null;

/** Its giver's side has struck a creature an effect holds only as long as they do not. `origin`: what struck it, which does not count for itself. */
async function struck(them, by, origin) {
  const from = tokenOf(by), side = from?.disposition;
  if ( !them?.effects || !from ) return;
  for ( const e of them.effects.filter(e => e.flags?.[ID]?.endsWhenStruck && (e.origin !== origin)) ) {
    const giver = fromUuidSync(e.flags[ID].fromActor ?? "");
    if ( tokenOf(giver)?.disposition !== side ) continue;
    const marker = markerOf(e.origin, giver.uuid);
    if ( marker ) await marker.delete({ sagaEnd: true });
    if ( them.effects.has(e.id) ) await e.delete();
  }
}

/** Called once, at init. */
export function registerPowerDeeds() {
  Hooks.on("saga.damaged", async (actor, r, { from = "", message = "", again = false } = {}) => {
    const run = { actor: actor.uuid, from, message, taken: r.taken ?? 0 };
    return again ? null : relay("powerStruck", run);
  });
  onRelay("powerStruck", async ({ actor: uuid, from, message, taken, origin = null }) => {
    const them = fromUuidSync(uuid), by = from ? fromUuidSync(from) : null, f = game.messages.get(message)?.flags?.[ID];
    if ( !them || !by ) return;
    if ( (taken > 0) || (origin !== null) ) await struck(them, by, origin ?? f?.pulseOf ?? f?.power?.ctx?.item ?? "");
    await afterFormAttack(them, { from, message, taken });
  });
  Hooks.on("saga.struck", (actor, from, origin) => { if ( from !== actor.uuid ) relay("powerStruck", { actor: actor.uuid, from, message: "", taken: 0, origin }); });
  Hooks.on("createChatMessage", message => {
    const r = gm() ? message.flags?.[ID]?.roll : null;
    if ( (r?.verdict?.kind === "attack") && r.verdict.target ) struck(fromUuidSync(r.verdict.target), fromUuidSync(r.actor), "");
  });
  Hooks.on("deleteActiveEffect", (effect, options) => {
    const f = effect.flags?.[ID], actor = effect.parent;
    if ( !gm() || !f || !(actor instanceof foundry.documents.Actor) ) return;
    if ( f.proneAfter && !options?.sagaTaken ) {
      // (Between two rounds of a power that is kept going it is still held: it falls once that is over.)
      const marker = options?.sagaEnd ? null : markerOf(effect.origin, f.fromActor);
      if ( marker?.flags[ID].maintainAction ) marker.update({ [`flags.${ID}.falls`]: [...new Set([...(marker.flags[ID].falls ?? []), actor.uuid])] });
      else fallsAfter(actor.uuid, effect.origin, 700);
    }
    if ( f.maintains ) for ( const uuid of f.falls ?? [] ) fallsAfter(uuid, effect.origin, 1500);
  });
  // An attack that does half on a miss, whose total was raised to a hit: all of it.
  Hooks.on("updateChatMessage", message => {
    const r = message.isAuthor ? message.flags?.[ID]?.roll : null;
    if ( !r?.missHalf || !r.area || !r.verdict || !((r.natural !== 1) && (r.total >= r.verdict.defense)) ) return;
    message.update({ [`flags.${ID}.roll.area`]: null, [`flags.${ID}.roll.missHalf`]: false, ...(message.flags[ID].damage ? { [`flags.${ID}.damage.area`]: null } : {}) });
  });
  Hooks.on("renderChatMessageHTML", (message, html) => {
    // (Rolled out of this viewer's sight, a blind roll: nothing is added that would tell of it.)
    if ( message.isContentVisible === false ) return;
    const f = message.flags?.[ID], buttons = [];
    if ( !f ) return;
    const add = (owner, label, click) => { if ( fromUuidSync(owner ?? "")?.isOwner ) buttons.push({ label, click }); };
    (f.disarm?.list ?? []).forEach((x, i) => {
      if ( x.done ) return;
      if ( f.disarm.harms && !f.disarm.both ) return add(f.disarm.by, P("harmButton", { name: x.name, n: f.disarm.harms }), () => disarm(message, i, "harm"));
      const lead = (f.disarm.list.length > 1) ? `${x.name}: ` : "";
      if ( f.disarm.harms && !f.disarm.both ) add(f.disarm.by, lead + P("harmButton", { name: x.name, n: f.disarm.harms }), () => disarm(message, i, "harm"));
      add(f.disarm.by, lead + P("toGround"), () => disarm(message, i, "drop"));
      const user = fromUuidSync(f.disarm.by);
      if ( user && handFree(user) ) add(f.disarm.by, lead + P("toHand", { name: user.name }), () => disarm(message, i, "take"));
    });
    if ( f.power?.hurl ) add(f.power.actor, P("hurlButton"), () => hurl(message));
    if ( f.power?.turn ) add(f.power.actor, P("turnButton", { name: f.power.turn.name }), () => relay("turnPower", { message: f.power.turn.message, by: f.power.actor, dc: f.power.turn.dc, card: message.id }));
    (f.spares ?? []).forEach((x, i) => { if ( !x.done ) add(x.actor, P("spareButton", { name: x.name }), () => spare(message, i)); });
    if ( !buttons.length ) return;
    const box = document.createElement("div"); box.className = "saga-effect-card";
    for ( const b of buttons ) { const el = document.createElement("button"); el.type = "button"; el.textContent = b.label; el.addEventListener("click", async () => { el.disabled = true; try { await b.click(); } finally { el.disabled = false; } }); box.append(el); }
    (html.querySelector(".message-content") ?? html).append(box);
  });
}

/** What every creature adds against the disarm a power's attack is followed by. */
export const disarmAfter = (s, total, harms) => ({ guard: guardOf(s, total), harms });
