/**
 * What somebody may answer, gathered for the one who would: from an attack's card (what it offers the creature it was
 * made against), from the cards that say what something set off, and from the items that name what they answer (the
 * `answers` field: a Force power, a skill use such as Deflect, a talent used by hand). Shown in the slip under the action bar (hud.mjs) and
 * in the list under the attack's card in the chat.
 *
 * What an answer does is in triggers.mjs; nothing is decided here but where it is offered and in what order.
 */
import { cardOffers, takeCardOffer, takeTrigger } from "./triggers.mjs";
import { answersDamage, usesOf, spendItemUse } from "./effects.mjs";
import { metBy, standIn } from "./powerdeeds.mjs";
import { findUse, grantedKeys, rollUse, allUses, shownNow, answersPower, pastDeflect } from "./skilluse.mjs";
import { placeOf, besideMaster } from "./near.mjs";
import { squaresApart } from "./threat.mjs";
import { crewOf, masterOf } from "./leading.mjs";
import { relay } from "./relay.mjs";
import { tokenIn } from "./standing.mjs";

const ID = "saga-edition";
const H = (key, data) => data ? game.i18n.format(`SAGA.Hud.${key}`, data) : game.i18n.localize(`SAGA.Hud.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));

/** The kinds of answer, in the order they are listed. */
export const GROUPS = ["stop", "less", "back", "other"];

/** Which kind an answer is, from what its effect does. */
export function groupOf(def) {
  if ( def.negates || (def.parries && !def.bladeOut) || def.makesReroll || (def.cutTimes === 0) || (def.nextDamage === "none") ) return "stop";
  if ( answersDamage(def) || (def.nextDamage === "half") ) return "less";
  if ( ["attack", "meleeAttack", "rangedAttack", "thrownAttack", "mountAttack"].includes(def.grants) || def.strikes || def.pushes || def.pushesFormula || def.hurtsNear ) return "back";
  return "other";
}

/** Whether this user is the one who plays an actor. (A character whose player is here is theirs to answer for, not the GM's.) */
export function runs(actor) {
  if ( !actor?.isOwner || !actor.items ) return false;
  return !game.user.isGM || !game.users.some(u => u.active && !u.isGM && actor.testUserPermission(u, "OWNER"));
}

/* -------------------------------------------- */

/** What was turned aside or answered, on this screen; and the last message from before this turn (by its own clock: the server's). */
const settled = new Set();
/** Answered once, by somebody who may answer twice. */
const answeredOnce = new Set();
let since = 0;
const newest = () => Math.max(0, ...game.messages.contents.slice(-5).map(m => m.timestamp));
const offers = new Map();

/** Things done to their owner. Everything else that sets something off is an opening. */
const DONE_TO = new Set(["attacked", "missed", "fumbled", "hurt", "hurtThreshold", "hurtDrop", "hurtCrit", "powered", "resisted", "beaten", "pushed", "area", "power", "vehicle", "down",
  "melee", "ranged", "hit", "riding", "ridingHurt", "mount", "mountAttacked", "vehicleAttacked", "vehicleCrit", "vehicleHurt", "vehicleThreshold", "vehicleMissed", "dogfightAttacked"]);

/** What happened that no message tells of: an enemy moving, a turn ending. Kept on each screen, the newest few. */
const moments = [];
function moment(flags, alias = "") {
  moments.push({ id: `m${foundry.utils.randomID()}`, moment: true, timestamp: Date.now(), visible: true, alias, flags: { [ID]: flags } });
  if ( moments.length > 8 ) moments.shift();
  import("./hud.mjs").then(h => h.refreshHud());
}
/** How far the enemies of whoever has the turn were as it began: { token, far: { token id: squares } }. */
let stood = null;
const farFrom = token => Object.fromEntries((token?.parent?.tokens ?? []).filter(t => t.actor && !t.hidden && (t !== token) && (t.disposition !== token.disposition)).map(t => [t.id, squaresApart(placeOf(token), placeOf(t), token.parent.grid.size)]));
/** The ones among them it is farther from now. */
export const fartherNow = (then, now) => Object.keys(now).filter(id => (id in then) && (now[id] > then[id]));
const messageOrMoment = id => game.messages.get(id) ?? moments.find(m => m.id === id) ?? null;

const starOf = (item, index) => `${item.name}.${index}`;
/** What this player likes to see first. */
export const favourites = () => new Set(game.user.getFlag(ID, "favourites") ?? []);
export function toggleFavourite(star) {
  const all = favourites();
  if ( !all.delete(star) ) all.add(star);
  return game.user.setFlag(ID, "favourites", [...all]);
}

/** One answer as it is shown. */
function offerFrom(message, o, index, how) {
  const actor = fromUuidSync(o.actor), item = (o.from ? fromUuidSync(o.from) : actor)?.items?.get(o.item), def = item?.system.effects?.[o.index];
  if ( !def ) return null;
  const count = usesOf(actor, item, o.index), id = `${message.id}:${how}:${o.item}:${o.index}`;
  const out = { id, short: item.name, label: o.label, star: starOf(item, o.index), group: groupOf(def), gone: !!o.gone, note: count ? H("left", { n: count.left }) : "", tip: def.text || "", trigger: def.trigger };
  // (`at`: its place on the card of what was set off; `index`: the effect's place on its item.)
  offers.set(id, { ...o, message: message.id, at: index, how });
  return out;
}

/* -------------------------------------------- */
/*  Items that name what they answer            */
/* -------------------------------------------- */

/** A creature's token; for one aboard a vehicle, the vehicle's. */
// (From the world's documents, whichever scene is in view: see standing.mjs.)
const tokenOf = actor => tokenIn(actor) ?? tokenIn(safe(actor?.flags?.[ID]?.vehicle));
const safe = uuid => { try { return uuid ? fromUuidSync(uuid) : null; } catch { return null; } };
/** A creature's mount, when it rides a living one. */
const steedOf = actor => safe(actor?.flags?.[ID]?.mount);
/** The vehicle a creature is aboard. */
const rideOf = actor => safe(actor?.flags?.[ID]?.vehicle);
const SNEAK = { stealth: "foeStealth", deception: "foeDeceives" };
const skillOf = r => (r?.targets ?? []).find(t => t.startsWith("skill.") && (t !== "skill.all"))?.slice(6) ?? "";
const apart = (a, b) => { const p = tokenOf(a), q = tokenOf(b); return (p && q && (p.parent === q.parent)) ? squaresApart(placeOf(p), placeOf(q), p.parent.grid.size) : Infinity; };
const friends = (a, b) => { const p = tokenOf(a), q = tokenOf(b); return !!(p && q) && (p.disposition === q.disposition); };

/** Whether a card tells of something done to somebody: an attack, a check against a defense, or an area with creatures in it. */
const aimedRoll = r => !!r?.actor && (["attack", "versus"].includes(r.verdict?.kind) || (r.area?.length > 0));
/** Whom it was done to, where that is one creature. */
const struckBy = r => { const u = r?.verdict?.target ?? r?.verdict?.on; return u ? fromUuidSync(u) : null; };
const inAreaOf = r => (r?.area ?? []).map(x => game.scenes.get(x.scene)?.tokens.get(x.token)?.actor).filter(Boolean);

/** Whether damage came of a critical hit with a vehicle's weapon. */
const critShot = f => !!game.messages.get(f.dealt?.opts?.source?.message)?.flags?.[ID]?.vehicleShot?.crit;

/** What happened in a message, for one who saw it: the kinds of thing it can be answered as. */
function happened(message, actor) {
  const f = message.flags?.[ID] ?? {}, r = f.roll, out = { kinds: [], not: [], far: 0, other: null, hurt: null, farther: null };
  // An enemy's Stealth or Deception check.
  const sneak = SNEAK[skillOf(r)], sneaker = (sneak && r?.actor && (r.verdict?.kind !== "attack")) ? safe(r.actor) : null;
  // (Not for one already asked to set a check of their own against it.)
  const called = sneaker && game.messages.contents.slice(-20).some(c => (c.flags?.[ID]?.call?.opposes?.message === message.id) && c.flags[ID].call.actors?.some(a => a.uuid === actor.uuid));
  if ( sneaker && !called && (sneaker !== actor) && !friends(sneaker, actor) && tokenOf(sneaker) ) { out.kinds.push(sneak); out.other = sneaker; }
  // An enemy that moved; one's own turn over; a dogfight's turn; a ship gone into hyperspace.
  if ( f.moved ) { const them = safe(f.moved.actor); if ( them && (them !== actor) && !friends(them, actor) && !crewOf(them).includes?.(actor) ) { out.kinds.push("foeNear"); out.far = apart(them, actor); out.other = them; } return out; }
  if ( f.turnEnded ) { const them = safe(f.turnEnded.actor); if ( them && ((them === actor) || ((them.type === "vehicle") && crewOf(them).includes(actor))) ) { out.kinds.push("turnEnd"); out.farther = f.turnEnded.farther ?? null; } return out; }
  if ( f.dogfight ) {
    const by = safe(f.dogfight.by), mine = rideOf(actor);
    if ( by && mine && (f.dogfight.other === mine.uuid) && crewOf(mine).includes(actor) ) { out.other = by; out.kinds.push(...((f.dogfight.act === "disengage") ? ((f.dogfight.won || f.dogfight.declared) ? ["dogfightFoeLeaves"] : []) : (!f.dogfight.won ? ["dogfightFoeFailed"] : []))); }
    return out;
  }
  if ( f.jumped ) { const ship = safe(f.jumped), mine = rideOf(actor); if ( ship && mine && (mine !== ship) && (tokenOf(mine)?.parent === tokenOf(ship)?.parent) ) { out.kinds.push("jump"); out.other = ship; } return out; }
  if ( aimedRoll(r) ) {
    const by = fromUuidSync(r.actor), at = struckBy(r), inArea = inAreaOf(r);
    out.other = by;
    if ( (by === actor) || (!at && !inArea.length) ) return out;
    if ( f.power || (r.verdict?.kind === "versus") ) {
      if ( (at === actor) || inArea.includes(actor) ) out.kinds.push("power");
      else if ( f.power ) { const near = [at, ...inArea].filter(a => a && friends(a, actor)); if ( near.length ) { out.kinds.push("allyPower"); out.far = Math.min(...near.map(a => apart(a, actor))); } }
      return out;
    }
    const weapon = by?.items?.get(r.item), ranged = weapon ? !!weapon.system.ranged : (r.when ?? []).includes("ranged") || (by?.type === "vehicle");
    const natural = r.natural ?? 0, good = !!r.verdict && (natural !== 1) && ((natural === 20) || (r.total >= r.verdict.defense));
    out.tags = [weapon?.system.group, weapon?.name, r.damageType, r.group, ...(r.tags ?? [])].filter(Boolean).map(t => String(t).toLowerCase());
    // (What waits for a miss has nothing to answer where the attack hit: `not` names what did not happen.)
    if ( inArea.includes(actor) ) { out.kinds.push("area", "attacked", ...(steedOf(actor) ? ["riding"] : [])); if ( (r.area ?? []).some(x => x.hit && (game.scenes.get(x.scene)?.tokens.get(x.token)?.actor === actor)) ) out.not.push("areaMissed", "missed"); }
    else if ( at === actor ) { out.kinds.push("attacked", ranged ? "ranged" : "melee", ...(good ? ["hit"] : ["missed"]), ...(steedOf(actor) ? ["riding"] : [])); if ( good ) out.not.push("missed", "resisted"); }
    else if ( (at?.type === "vehicle") && crewOf(at).includes(actor) ) out.kinds.push("vehicle", ...(good ? [] : ["vehicleMissed"]), ...((at.system.state?.dogfightWith && (at.system.state.dogfightWith === by?.uuid)) ? ["dogfightAttacked"] : [])), out.far = apart(by, actor);
    else if ( at && (steedOf(actor) === at) ) out.kinds.push("mount");
    else if ( at && friends(at, actor) ) { out.kinds.push("allyAttacked", ...(ranged ? ["allyRanged"] : [])); out.far = apart(at, actor); if ( good ) out.not.push("allyMissed"); }
    else if ( at && good && !ranged && !inArea.length && friends(by, actor) && (apart(at, actor) <= 1) ) { out.kinds.push("allyHits"); out.other = at; }
    return out;
  }
  // Damage that was dealt, from its note.
  if ( f.undo?.actor && !f.undone && (f.dealt?.amount > 0) ) {
    const them = fromUuidSync(f.undo.actor), down = (them?.system.hp?.value ?? 1) <= 0;
    out.other = f.dealt.opts?.from ? safe(f.dealt.opts.from) : null;
    out.tags = [...(f.dealt.opts?.types ?? []), f.dealt.opts?.source?.name].filter(Boolean).map(t => String(t).toLowerCase());
    const dealer = out.other;
    if ( them === actor ) out.kinds.push("hurt", ...(down ? ["down"] : []), ...(steedOf(actor) ? ["ridingHurt"] : []));
    else if ( (them?.type === "vehicle") && crewOf(them).includes(actor) ) out.kinds.push("vehicleHurt");
    else if ( them && (steedOf(actor) === them) && down ) out.kinds.push("mountDown");
    // What one's own vehicle did to another: past its threshold, or destroyed it.
    else if ( (them?.type === "vehicle") && (dealer?.type === "vehicle") && crewOf(dealer).includes(actor) ) { out.other = them; out.kinds.push(...(((f.came ? f.came.over : (f.dealt.amount >= (them.system.threshold?.total ?? Infinity))) || (critShot(f) && ((f.lost ?? 0) > 0))) ? ["vehicleHit"] : []), ...((f.came ? (f.came.outcome === "dead") : down) ? ["vehicleDestroys"] : [])); }
    else if ( them && friends(them, actor) ) { out.kinds.push("allyHurt", ...(down ? ["allyDrop"] : [])); out.far = apart(them, actor); if ( down ) out.hurt = them; }
    else if ( down && tokenOf(them) && tokenOf(actor) ) { out.kinds.push("foeDrop"); out.other = them; }
  }
  return out;
}

/** Which kind of answer a whole item is: one that turns the thing aside, one that strikes back, or neither. */
function kindOf(s, key) {
  const fx = [...(s.effects ?? [])];
  if ( fx.some(e => groupOf(e) === "back") ) return "back";
  return ["hurt", "down", "ridingHurt", "vehicleHurt"].includes(key) ? "less" : ["attacked", "melee", "ranged", "area", "hit", "power", "vehicle", "vehicleMissed", "dogfightAttacked", "mount", "riding", "allyAttacked", "allyRanged"].includes(key) ? "stop" : "other";
}

/** The items of an actor's that answer what a message tells of. */
function itemAnswers(message, actor) {
  const what = happened(message, actor), out = [];
  if ( !what.kinds.length ) return out;
  const only = s => [...(s.answersOnly ?? [])].map(t => String(t).toLowerCase());
  const fits = s => (only(s).length && !only(s).some(t => (what.tags ?? []).includes(t))) ? null : [...(s.answers ?? [])].find(k => what.kinds.includes(k) && ((k === "foeNear") ? (what.far <= (s.answersWithin || 1)) : ((!k.startsWith("ally") && (k !== "vehicleMissed")) || !(s.answersWithin > 0) || (what.far <= s.answersWithin))));
  const add = (id, name, s, data, { gone = false, note = "" } = {}) => {
    const key = fits(s);
    if ( !key ) return;
    // (Every one of its effects waits for something that did not happen here: a miss, where the attack hit.)
    if ( what.not.length && [...(s.effects ?? [])].length && [...s.effects].every(e => what.not.includes(e.trigger)) ) return;
    // (Barred against whoever attacks: named by what is on the one attacked.)
    if ( actor.effects.some(e => e.active && (e.flags?.[ID]?.fromActor === what.other?.uuid) && (e.flags[ID].barsAnswers ?? []).some(n => String(n).toLowerCase() === name.trim().toLowerCase())) ) return;
    const full = `${message.id}:item:${actor.id}:${id}`;
    offers.set(full, { message: message.id, how: "item", kind: key, actor: actor.uuid, other: what.other?.uuid ?? "", ...data });
    out.push({ id: full, short: name, label: name, star: `${name}.`, group: kindOf(s, key), gone, note, tip: String(s.description ?? "").replace(/<[^>]+>/g, " ").trim().slice(0, 300), trigger: key });
  };
  for ( const item of actor.items ) {
    const s = item.system;
    if ( !s.answers?.size || (item.type === "skillUse") || (item.type === "forceTechnique") ) continue;
    const left = s.limit && (s.maxUses > 1) ? H("left", { n: Math.max(0, s.maxUses - (s.usedCount ?? 0)) }) : "";
    if ( (item.type === "maneuver") && !rideOf(actor) ) continue;
    // Before the check to break off, not after it; an attack sent on once is not sent on again; and only for one it is now farther from.
    if ( (s.does === "hinder") && !message.flags?.[ID]?.dogfight?.declared ) continue;
    if ( (s.does === "redirect") && message.flags?.[ID]?.vehicleShot?.redirected ) continue;
    if ( s.answersFarther && what.farther && !what.farther.length ) continue;
    // (What a technique lets a Force power answer besides.)
    const wider = (item.type === "forcePower") ? (actor.itemTypes.forceTechnique ?? []).find(l => l.system.answers?.size && ((l.system.power ?? "").trim().toLowerCase() === item.name.trim().toLowerCase())) : null;
    const now = wider ? { answers: [...s.answers, ...wider.system.answers], answersWithin: wider.system.answersWithin || s.answersWithin, answersOnly: s.answersOnly, effects: s.effects, description: s.description } : s;
    add(item.id, item.name, now, { item: item.id }, { gone: !!(s.spent || (s.limit && s.used)), note: left });
  }
  // Uses of a skill: those something of theirs gives them, and the rest that anyone with the skill (or training in it) can make.
  const given = grantedKeys(actor), seen = new Set();
  for ( const list of allUses(actor) ) for ( const use of list ) {
    // (What it takes to make it must hold now: a lightsaber in hand for Block.)
    if ( seen.has(use.key) || ![...(use.answers ?? [])].length || !shownNow(actor, use) || pastDeflect(use, message.flags?.[ID]?.roll) ) continue;
    const skill = [...(use.skills ?? [])].find(k => actor.system.skills?.[k]);
    if ( !skill || (!given.has(use.key) && (use.granted || (use.trained && !actor.system.skills[skill].trained))) ) continue;
    // (One whose result stands in for a defense answers a power only where that defense is the one it meets.)
    const stands = [...(use.effects ?? [])].filter(e => e.lendsResult && e.lendsDefense);
    if ( stands.length && what.kinds.includes("power") && !stands.some(e => e.lendsDefense === metBy(message.flags?.[ID])) ) continue;
    seen.add(use.key);
    const giver = actor.items.find(i => [...(i.system.grantsUses ?? [])].includes(use.key));
    // (A Force power it answers as it does an attack.)
    add(use.key, use.name, answersPower(use, message.flags?.[ID]) ? { ...use, answers: [...use.answers, "power"] } : use, { use: use.key, skill }, { gone: !!(giver?.system.limit && giver.system.used), note: signed(actor.system.skills[skill].total) });
  }
  return out;
}
const signed = n => (n >= 0) ? `+${n}` : `−${Math.abs(n)}`;

/** One of them is used: the check is rolled, the power used, or what the item does is done. */
async function useItem(o) {
  const actor = fromUuidSync(o.actor), other = o.other ? fromUuidSync(o.other) : null;
  const note = game.messages.get(o.message)?.flags?.[ID]?.undo ? o.message : "";
  if ( o.use ) {
    const { promptCheck } = await import("./rolls.mjs"), use = findUse(o.use, actor);
    if ( !use ) return null;
    const m = await rollUse(actor, o.skill, use, { prompt: promptCheck, on: (use.against === "dc") ? null : other });
    // (What it answered is remembered with it, for whatever its success brings.)
    if ( m?.flags?.[ID]?.roll ) { m.sagaAnswers = o.message; if ( m.canUserModify(game.user, "update") ) await m.update({ [`flags.${ID}.answers`]: o.message });
      // (Its result may stand in for the defense that was met: what it answers is judged again by it.)
      const made = m.flags[ID].useResult?.use ? await fromUuid(m.flags[ID].useResult.use) : null; if ( made ) await standIn(actor, made, m, m.flags[ID].roll.total ?? 0); }
    // One that answers damage: made against the damage as its DC, what it does to that damage is done.
    const fix = note && [...(use.effects ?? [])].find(e => e.leavesAt || e.cutBy || ((e.cutTimes ?? null) !== null));
    const dealt = game.messages.get(note)?.flags?.[ID]?.dealt?.amount ?? 0, total = m?.flags?.[ID]?.roll?.total ?? -Infinity;
    if ( fix && (total >= dealt) ) await relay("reworkDamage", { note, change: { why: use.name, times: fix.cutTimes ?? 1, less: fix.cutBy ? Math.max(0, Number(fix.cutBy) || 0) : 0, more: 0, threshold: 0, leavesAt: fix.leavesAt || 0, oneStep: !!fix.oneStep, notBottom: !!fix.notBottom, noSteps: !!fix.noSteps, stun: false } });
    return m;
  }
  const item = actor.items.get(o.item);
  if ( !item ) return;
  // A starship maneuver: from the station its user holds aboard.
  if ( item.type === "maneuver" ) {
    const { aboard, crewAct } = await import("./vehicle.mjs"), on = aboard(actor), station = on?.stations?.[0];
    if ( !station ) return ui.notifications.warn(H("notAboard", { name: actor.name }));
    // (One that sends the attack on asks for somebody else itself.)
    if ( other && (item.system.does !== "redirect") ) tokenOf(other)?.object?.setTarget(true, { releaseOthers: true });
    // Only at one of those it is farther from now than when its turn began.
    const ended = messageOrMoment(o.message)?.flags?.[ID]?.turnEnded, scene = tokenOf(actor)?.parent;
    if ( item.system.answersFarther && ended?.farther && ![...game.user.targets].some(t => ended.farther.includes(t.id)) ) {
      const { whichOf } = await import("./maneuvers.mjs"), left = ended.farther.map(id => scene?.tokens.get(id)).filter(Boolean), pick = (left.length > 1) ? await whichOf(left, item.name) : left[0];
      if ( !pick ) return;
      pick.object?.setTarget(true, { releaseOthers: true });
    }
    const done = await crewAct(on.vehicle, station.id, "maneuver", { item: item.id });
    // Its Pilot check stands for the vehicle's Reflex Defense: the attack it answers is judged again.
    const r = game.messages.get(o.message)?.flags?.[ID]?.roll, set = (on.vehicle.flags?.[ID]?.maneuvers ?? []).find(x => x.id === item.id)?.reflexSet;
    if ( (item.system.does === "reflex") && (r?.verdict?.kind === "attack") && (set > r.verdict.defense) ) await relay("changeRoll", { message: o.message, gift: { amount: r.verdict.defense - set, source: item.name } });
    return done;
  }
  // A creature's own attack (a tail, spikes): made at once against whoever brought it on.
  if ( item.type === "hazard" ) { const { hazardAttack } = await import("./hazards.mjs"), t = tokenOf(other)?.object; if ( item.system.limit ) await item.update({ "system.used": true }); return hazardAttack(item, { tokens: t ? [t] : [...game.user.targets] }); }
  if ( item.type === "forcePower" ) { const { usePower } = await import("./force.mjs"); if ( other ) tokenOf(other)?.object?.setTarget(true, { releaseOthers: true }); return usePower(actor, item, { answering: (item.system.rebukes || item.system.versusAttack) ? o.message : "" }); }
  const fx = [...(item.system.effects ?? [])], orders = [...(item.system.orders ?? [])];
  // An order to its user's followers: given now, about whoever brought it on. (Its use is spent as the order is given.)
  if ( !fx.length && orders.length ) {
    const { giveOrder } = await import("./followers.mjs"), { pickFrom } = await import("./picker.mjs");
    const got = (orders.length === 1) ? { id: "0" } : await pickFrom(orders.map((x, i) => ({ id: String(i), name: x.label || item.name, img: item.img, words: "" })), { title: item.name });
    if ( !got ) return;
    if ( other ) tokenOf(other)?.object?.setTarget(true, { releaseOthers: true });
    return giveOrder(actor, item, Number(got.id));
  }
  if ( !fx.length ) {
    await spendItemUse(item);
    return foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), content: `<p><strong>${esc(H("usesIt", { name: actor.name, what: item.name }))}</strong></p>${item.system.description ?? ""}` });
  }
  let index = 0;
  if ( fx.length > 1 ) {
    const { pickFrom } = await import("./picker.mjs"), got = await pickFrom(fx.map((e, i) => ({ id: String(i), name: e.label || item.name, img: item.img, words: "" })), { title: item.name });
    if ( !got ) return;
    index = Number(got.id);
  }
  // (What goes on "a target", taken in answer to something done to its user, is for its user: not for whoever did it.)
  const onSelf = (fx[index].applies === "target") && !fx[index].trigger && DONE_TO.has(o.kind);
  return takeCardOffer(game.messages.get(o.message), { actor: o.actor, other: onSelf ? o.actor : o.other, item: item.id, index });
}

/**
 * Everything this user may answer a message with, by whom: what its own offers are, and the items that name it.
 * @returns {{actor: Actor, offers: object[]}[]}
 */
/** Whether a message, or a moment that is none, tells of something that may be answered. */
const answerable = m => { const f = m.flags?.[ID] ?? {}; return aimedRoll(f.roll) || !!f.undo || !!f.dogfight || !!f.jumped || !!f.moved || !!f.turnEnded || !!SNEAK[skillOf(f.roll)]; };

/** An attack that hit an apprentice, which the master beside it may take instead. */
function forApprentice(message, them) {
  const r = message.flags?.[ID]?.roll, v = r?.verdict, master = masterOf(them);
  if ( !master || (v?.kind !== "attack") || r.area?.length || (r.natural === 1) || !((r.natural === 20) || (r.total >= v.defense)) ) return null;
  if ( them.system.helpless || master.system.helpless || master.statuses.has("dead") || (master.uuid === r.actor) || !besideMaster(them, 1) ) return null;
  const id = `${message.id}:master:${them.id}`, label = game.i18n.format("SAGA.Apprentice.takeIt", { name: them.name });
  offers.set(id, { how: "master", message: message.id, actor: master.uuid, why: label });
  return { master, offer: { id, short: label, label, star: "apprentice.", group: "stop", gone: false, note: "", tip: "", trigger: "allyAttacked" } };
}

/** The scene something happened on: its speaker's, or that of whoever did it or had it done to them. Null: not known. */
function sceneOf(message, at) {
  const f = message.flags?.[ID] ?? {}, by = safe(f.roll?.actor ?? f.moved?.actor ?? f.turnEnded?.actor ?? f.dealt?.opts?.from);
  // (A speaker with no token names the scene its maker had in view, which says nothing of where it happened.)
  return (message.speaker?.token ? game.scenes.get(message.speaker.scene) : null) ?? tokenOf(at)?.parent ?? tokenOf(by)?.parent ?? null;
}

/**
 * Whether a message is new enough to be answered: among the newest in the chat, or, in a fight, made since the turn now being
 * played began (however much has been said since).
 */
export const recentAmong = (index, count, timestamp, since, fighting) => (index >= 0) && ((count - index <= 20) || (fighting && (timestamp > since) && (count - index <= 300)));
const recent = message => { const all = game.messages.contents; return recentAmong(all.indexOf(message), all.length, message.timestamp, since, game.combats.some(c => c.started)); };

/**
 * The attack on a creature that waits for an answer: the one it was asked to answer, or the latest one made on it while that can still be
 * answered (in a fight, since the turn now being played began) and nothing of its has been set against it yet. Null: there is none.
 */
export function attackWaiting(actor, id = "") {
  const onThem = m => { const v = m?.flags?.[ID]?.roll?.verdict; return (v?.kind === "attack") && (v.target === actor.uuid); };
  const asked = id ? game.messages.get(id) : null;
  if ( onThem(asked) ) return asked;
  const all = game.messages.contents, last = all.findLast(onThem), fighting = game.combats.some(c => c.started && c.combatants.some(x => x.actor === actor));
  if ( !last || (fighting ? (last.timestamp <= since) : !recent(last)) ) return null;
  return all.some(m => { const f = m.flags?.[ID]; return ((f?.power?.ctx?.shot === last.id) && (f.power.actor === actor.uuid)) || ((f?.answers === last.id) && (f.roll?.actor === actor.uuid)); }) ? null : last;
}

/**
 * What was offered on cards of their own because of the damage a message tells of: for a note of damage, the offers set off by it;
 * for an attack's card, those set off by the damage it dealt (Negate Energy, and whatever else waits on being hurt). Listed with the
 * message's own answers, so that they are found where the attack is. [{ message, at, o }] with `o` as offerFrom takes it.
 */
function setOffBy(message) {
  const f = message.flags?.[ID] ?? {}, late = game.messages.contents.slice(-80);
  const notes = f.undo ? [message.id] : (f.roll?.verdict?.kind === "attack") ? late.filter(m => m.flags?.[ID]?.undo && !m.flags[ID].undone && (m.flags[ID].dealt?.opts?.message === message.id)).map(m => m.id) : [];
  if ( !notes.length ) return [];
  return late.flatMap(m => { const t = m.flags?.[ID]?.triggers; return (t?.note && notes.includes(t.note)) ? t.list.map((o, at) => o.done ? null : { message: m, at, o: { actor: t.actor, other: t.other, ...o } }).filter(Boolean) : []; });
}

function answersBy(message, { linked = false } = {}) {
  const r = message.flags?.[ID]?.roll, f = message.flags?.[ID] ?? {}, out = [];
  if ( !answerable(message) || !(message.moment || recent(message)) ) return out;
  const at = aimedRoll(r) ? struckBy(r) : f.undo ? fromUuidSync(f.undo.actor) : null;
  // (Only those in the fight on the scene it happened on.)
  const where = sceneOf(message, at);
  const near = game.combats.filter(c => c.started).flatMap(c => c.combatants.filter(x => !where || !x.token || (x.token.parent === where)).map(x => x.actor)).flatMap(a => (a?.type === "vehicle") ? [a, ...crewOf(a)] : [a]);
  const guard = forApprentice(message, at), seen = new Set([at, guard?.master, ...inAreaOf(r), ...(at?.type === "vehicle" ? crewOf(at) : []), ...near].filter(runs));
  const card = (r?.verdict?.kind === "attack") ? cardOffers(message, { spent: true, old: true }).filter(o => o.answer) : [];
  const later = linked ? setOffBy(message) : [];
  for ( const a of later.map(x => safe(x.o.actor)).filter(runs) ) seen.add(a);
  for ( const actor of seen ) {
    if ( (actor !== at) && (actor.statuses?.has("dead") || actor.system.helpless) && !happened(message, actor).kinds.includes("down") ) continue;
    const own = card.map((o, i) => (o.actor === actor.uuid) ? offerFrom(message, o, i, "card") : null).filter(Boolean);
    // (What the card offers of itself is not listed a second time for the item that names it.)
    const set = later.filter(x => x.o.actor === actor.uuid).map(x => offerFrom(x.message, x.o, x.at, "trigger")).filter(Boolean);
    const all = [...((guard?.master === actor) ? [guard.offer] : []), ...own, ...set, ...itemAnswers(message, actor).filter(a => !own.some(o => o.short === a.short))].sort((a, b) => a.gone - b.gone);
    if ( all.length ) out.push({ actor, offers: all });
  }
  return out;
}

/** All of them in one list. Where more than one of this user's could answer, each says whose it is. */
export function answersOn(message) {
  const by = answersBy(message, { linked: true });
  return by.flatMap(x => (by.length > 1) ? x.offers.map(o => ({ ...o, label: `${x.actor.name}: ${o.label}` })) : x.offers);
}

/** How it is said, for one whose own it is and for one with several. */
function said(message, trigger, actor, other) {
  const only = game.user.character === actor, name = actor.name, who = other?.name ?? H("something");
  const as = { vehicle: "vehicle", vehicleAttacked: "vehicle", vehicleCrit: "vehicle", vehicleHurt: "vehicle", vehicleThreshold: "vehicle", vehicleMissed: "vehicle", dogfightAttacked: "vehicle",
    dogfightFoeFailed: "dogfight", dogfightFoeLeaves: "dogfight", mount: "mount", mountAttacked: "mount", mountDown: "mountDown", foeNear: "foeMoves", foeMoves: "foeMoves", turnEnd: "turnEnd",
    foeStealth: "foeCheck", foeDeceives: "foeCheck", foeCheck: "foeCheck", allyCheck: "allyCheck", allyFails: "allyCheck", allyMiss: "allyMiss", allyDealt: "allyDealt", allyPushed: "allyPushed",
    jump: "jump", foiled: "foiled", vehicleHit: "own", vehicleDestroys: "own" }[trigger];
  if ( as ) return H(`said.${as}${only ? "You" : ""}`, { name, other: who });
  if ( ["allyAttacked", "allyRanged"].includes(trigger) ) return H(`said.hitsAlly${only ? "You" : ""}`, { name, other: who });
  if ( trigger === "allyHits" ) return H(`said.allyHits${only ? "You" : ""}`, { name, other: who });
  if ( trigger === "allyDrop" ) return H(`said.dropped${only ? "You" : ""}`, { name });
  const say = key => H(`said.${key}${only ? "You" : ""}`, { name, other: who });
  if ( ["hurt", "hurtThreshold", "hurtDrop", "hurtCrit", "down", "ridingHurt"].includes(trigger) ) return say("hurt");
  if ( ["power", "powered", "resisted", "beaten", "attacked", "missed", "fumbled", "riding", "area", "melee", "ranged", "hit"].includes(trigger) ) return say("aimed");
  if ( ["allyHurt", "allyThreshold", "allyDrop"].includes(trigger) ) return say("ally");
  if ( trigger === "allyAttacked" ) return H(`said.hitsAlly${only ? "You" : ""}`, { name, other: who });
  if ( ["foeDrop", "foeTurnStart", "foeWithdraws", "foeProvokesAlly"].includes(trigger) ) return say(trigger);
  return say("own");
}

/** Everything waiting for this user's answer in the turn now being played, the latest first. */
export function waiting(combat) {
  const out = [];
  for ( const message of [...game.messages.contents.slice(-20), ...moments].sort((a, b) => a.timestamp - b.timestamp).reverse() ) {
    if ( (message.timestamp <= since) || !message.visible || (message.isContentVisible === false) ) continue;
    const roll = message.flags?.[ID]?.roll, t = message.flags?.[ID]?.triggers;
    if ( answerable(message) ) for ( const { actor, offers: list } of answersBy(message) ) {
      const id = `${message.id}~${actor.id}`;
      if ( settled.has(id) || !list.some(o => !o.gone) ) continue;
      const v = roll?.verdict, them = struckBy(roll), by = roll?.actor ? fromUuidSync(roll.actor) : null, only = game.user.character === actor;
      if ( them && (them === actor) && (v?.kind === "attack") ) {
        const natural = roll.natural ?? 0, good = (natural !== 1) && ((natural === 20) || (roll.total >= v.defense));
        out.push({ id, tone: "hit", name: actor.name, title: H(`said.${good ? "hits" : "misses"}${only ? "You" : ""}`, { name: actor.name, other: by?.name ?? message.alias }), sub: H("against", { total: roll.total, defense: v.defense }), offers: list });
      }
      else {
        const first = list[0].trigger, what = happened(message, actor);
        out.push({ id, tone: DONE_TO.has(first) ? "hit" : "open", name: actor.name, title: said(message, first, actor, what.other), sub: "", offers: list });
      }
    }
    else if ( t?.list?.length ) {
      const actor = fromUuidSync(t.actor), id = `${message.id}~${actor?.id}`;
      if ( !runs(actor) || settled.has(id) ) continue;
      const list = t.list.map((o, i) => o.done ? null : offerFrom(message, { actor: t.actor, other: t.other, ...o }, i, "trigger")).filter(Boolean);
      if ( !list.length ) continue;
      const first = list[0].trigger, giver = t.list.find(o => !o.done)?.from;
      // (Given by somebody else's talent: said as theirs, not as what set it off.)
      if ( giver ) { const by = safe(giver); out.push({ id, tone: "open", name: actor.name, title: H(`said.given${(game.user.character === actor) ? "You" : ""}`, { name: actor.name, other: by?.name ?? H("something") }), sub: "", offers: list }); continue; }
      out.push({ id, tone: DONE_TO.has(first) ? "hit" : "open", name: actor.name, title: said(message, first, actor, t.other ? fromUuidSync(t.other) : null), sub: "", offers: list });
    }
  }
  return out;
}

/**
 * Reactions that answer no one thing (move up to your speed, give a Force Point to an ally): listed for whoever this user runs, to be
 * used whenever they wish. A reaction is a thing of the item or of one of its effects; one tied to a moment is offered at that moment instead.
 */
export function anyTime(actor) {
  const out = [];
  if ( !actor?.items ) return out;
  const given = grantedKeys(actor), spentOut = s => !!(s.spent || (s.limit && s.used));
  for ( const item of actor.items ) {
    const s = item.system, fx = [...(s.effects ?? [])];
    if ( !["talent", "feat", "class", "species", "trait", "forcePower", "forceTechnique", "forceSecret", "armor", "equipment", "upgrade", "weapon"].includes(item.type) || s.answers?.size ) continue;
    if ( (item.type === "forcePower") ) { if ( s.action === "reaction" ) out.push({ id: `any:${actor.id}:${item.id}:p`, label: item.name, star: `${item.name}.`, gone: spentOut(s), note: "", tip: plain(s.description) }); continue; }
    fx.forEach((e, i) => {
      if ( e.trigger || e.powerFor?.size || e.alongside || ((e.action || ((fx.length === 1) ? s.action : "")) !== "reaction") ) return;
      if ( (e.fromLevel > 0) && (item.type === "class") && ((s.levels ?? 0) < e.fromLevel) ) return;
      const count = usesOf(actor, item, i);
      out.push({ id: `any:${actor.id}:${item.id}:${i}`, label: e.label ? `${item.name}: ${e.label}` : item.name, star: starOf(item, i), gone: spentOut(s) || (count ? count.left <= 0 : false), note: count ? H("left", { n: count.left }) : "", tip: e.text || plain(s.description) });
    });
    if ( !fx.length && (s.action === "reaction") ) out.push({ id: `any:${actor.id}:${item.id}:w`, label: item.name, star: `${item.name}.`, gone: spentOut(s), note: "", tip: plain(s.description) });
  }
  // Uses given to them that answer no one thing.
  for ( const list of allUses(actor) ) for ( const use of list ) {
    if ( !given.has(use.key) || (use.action !== "reaction") || [...(use.answers ?? [])].length || out.some(o => o.id.endsWith(`:u:${use.key}`)) ) continue;
    const giver = actor.items.find(i => [...(i.system.grantsUses ?? [])].includes(use.key));
    if ( (giver?.system.effects ?? []).some(e => e.trigger || (e.action === "reaction")) ) continue;
    const skill = [...(use.skills ?? [])].find(k => actor.system.skills?.[k]);
    if ( skill ) out.push({ id: `any:${actor.id}:u:${use.key}`, label: use.name, star: `${use.name}.`, gone: false, note: signed(actor.system.skills[skill].total), tip: plain(use.description) });
  }
  return out.map(o => ({ ...o, short: o.label, group: "any" })).sort((a, b) => a.label.localeCompare(b.label));
}
const plain = html => String(html ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 300);

async function takeAnyTime(id) {
  const [, actorId, a, b] = id.split(":"), actor = game.actors.get(actorId) ?? game.combats.filter(c => c.started).flatMap(c => c.combatants.map(e => e.actor)).find(x => x?.id === actorId) ?? [...canvas.tokens?.placeables ?? []].map(t => t.actor).find(x => x?.id === actorId);
  if ( !actor ) return;
  if ( a === "u" ) { const { promptCheck } = await import("./rolls.mjs"), use = findUse(b, actor), skill = [...(use?.skills ?? [])].find(k => actor.system.skills?.[k]); return (use && skill) ? rollUse(actor, skill, use, { prompt: promptCheck }) : null; }
  const item = actor.items.get(a);
  if ( !item ) return;
  if ( b === "p" ) { const { usePower } = await import("./force.mjs"); return usePower(actor, item); }
  if ( b === "w" ) return useItem({ actor: actor.uuid, item: item.id, message: "" });
  const { useAnswer } = await import("./triggers.mjs");
  return useAnswer(actor, item, Number(b));
}

/** Not this time. (They stay on the cards in the chat.) */
export const turnAside = ids => { for ( const id of ids ) settled.add(id); };

/* -------------------------------------------- */
/*  One reaction to one action                  */
/* -------------------------------------------- */

/** How many reactions each creature has taken to each action, on this screen: "<message>~<actor>" to their names. */
const reacted = new Map();

/** Whether one more reaction may be taken to the same action: one, or two with something unused that allows a second. */
export const mayReactAgain = (taken, second) => taken < (second ? 2 : 1);

/** The action a message belongs to: a note of damage, and the card of what that damage set off, go back to the attack that dealt it. */
function actionOf(message) {
  let m = message;
  for ( let i = 0; (i < 3) && m; i++ ) {
    const f = m.flags?.[ID] ?? {}, up = f.triggers?.note || f.dealt?.opts?.message || f.dealt?.opts?.source?.message || f.answers, next = (up && (up !== m.id)) ? game.messages.get(up) : null;
    if ( !next ) break;
    m = next;
  }
  return m?.id ?? "";
}

/** Whether what is offered is a reaction: the effect's action, the skill use's, or the item's own. */
function isReaction(o) {
  const actor = safe(o.actor);
  if ( o.use ) return String(findUse(o.use, actor)?.action ?? "") === "reaction";
  const item = (o.from ? safe(o.from) : actor)?.items?.get(o.item), def = item?.system.effects?.[o.index];
  return (def?.action === "reaction") || ((o.how === "item") && !def?.action && (item?.system.action === "reaction"));
}

const reactedKey = (message, actor) => `${actionOf(message)}~${actor?.id}`;
const secondOf = actor => (actor?.items ?? []).find(i => i.system.rules?.has?.("secondReaction") && !i.system.used) ?? null;

/**
 * A creature may take a single reaction to any one action or effect. A second one is said: a player is refused, the GM goes on.
 * With something that allows two answers to one thing, the second spends that thing's use.
 * @returns {Promise<boolean>}  Whether it goes ahead
 */
export async function reactionGate(message, o) {
  const who = safe(o?.actor);
  if ( !message || !who || !isReaction(o) ) return true;
  const key = reactedKey(message, who), had = reacted.get(key) ?? [], twice = secondOf(who), label = String(o.label ?? "");
  if ( had.length && !mayReactAgain(had.length, !!twice) ) {
    ui.notifications.warn(H("oneReaction", { name: who.name, what: had.join(", ") }));
    if ( !game.user.isGM ) return false;
  }
  else if ( had.length && twice ) await spendItemUse(twice);
  reacted.set(key, [...had, label]);
  return true;
}

/** The same for a button pressed on a card itself: a card of what something set off (by its place there), or an attack's own offer. */
export function gateTrigger(message, index) {
  const t = message?.flags?.[ID]?.triggers, o = t?.list?.[index];
  return o ? reactionGate(message, { actor: t.actor, ...o, how: "trigger", label: o.label ?? safe(t.actor)?.items?.get(o.item)?.name ?? "" }) : Promise.resolve(true);
}
export const gateCardOffer = (message, o) => reactionGate(message, { ...o, how: "card", label: o.label ?? safe(o.actor)?.items?.get(o.item)?.name ?? "" });

/** Whether a player's creature has no reaction left to this: its buttons under the card are shut. */
const shut = id => { const o = offers.get(id), message = o ? messageOrMoment(o.message) : null, who = o ? safe(o.actor) : null;
  return !!(message && who && isReaction(o) && !mayReactAgain((reacted.get(reactedKey(message, who)) ?? []).length, !!secondOf(who))); };

/** One of them is taken. */
export async function takeAnswer(id) {
  if ( id.startsWith("any:") ) return takeAnyTime(id);
  const o = offers.get(id), message = o ? messageOrMoment(o.message) : null;
  if ( !message ) return;
  // (With something that allows two answers to one thing, the first leaves it open; the second spends that thing's use.)
  const who = fromUuidSync(o.actor), key = `${message.id}~${who?.id}`, twice = secondOf(who);
  if ( !(await reactionGate(message, o)) ) return;
  if ( answeredOnce.has(key) || !twice ) settled.add(key);
  else answeredOnce.add(key);
  Hooks.callAll("saga.answered", message);
  if ( o.how === "master" ) return relay("redirectAttack", { message: message.id, to: o.actor, why: o.why, onlyIfHit: false });
  if ( o.how === "item" ) return useItem(o);
  return (o.how === "trigger") ? takeTrigger(message, o.at) : takeCardOffer(message, o);
}

/* -------------------------------------------- */
/*  In the chat                                 */
/* -------------------------------------------- */

const open = new Set(), whole = new Set();

/** The list under an attack's card: three of them, and the rest when asked for. */
function trayOf(message) {
  const list = answersOn(message), starred = favourites();
  if ( !list.length ) return null;
  list.sort((a, b) => (a.gone - b.gone) || (starred.has(b.star) - starred.has(a.star)) || (GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group)));
  const all = whole.has(message.id) || (list.length <= 4), shown = all ? list : list.slice(0, 3);
  const tray = document.createElement("div");
  tray.className = "saga-tray";
  // (One reaction to one action: once one is taken the rest are shut for a player; the GM may still press and is told.)
  const over = o => !o.gone && shut(o.id);
  tray.innerHTML = shown.map(o => `<button type="button" data-offer="${o.id}" ${(o.gone || (over(o) && !game.user.isGM)) ? "disabled" : ""} data-tooltip="${esc(over(o) ? H("oneReactionTip") : o.tip)}">${esc(o.label)}<small>${esc(o.gone ? H("used") : over(o) ? H("reacted") : o.note)}</small></button>`).join("") + (all ? "" : `<button type="button" class="rest" data-rest>${esc(H("more", { n: list.length - 3 }))}</button>`);
  tray.addEventListener("click", event => {
    const b = event.target.closest("button");
    if ( !b ) return;
    if ( "rest" in b.dataset ) { whole.add(message.id); return tray.replaceWith(trayOf(message)); }
    open.delete(message.id);
    for ( const t of document.querySelectorAll(`[data-message-id="${message.id}"] .saga-tray`) ) t.remove();
    return takeAnswer(b.dataset.offer);
  });
  return tray;
}

function showTray(message, html, on) {
  html.querySelector(".saga-tray")?.remove();
  html.querySelector("[data-saga-tray]")?.setAttribute("aria-expanded", String(on));
  if ( on ) { const tray = trayOf(message); if ( tray ) (html.querySelector(".saga-card") ?? html.querySelector(".message-content")?.lastElementChild)?.after(tray); }
}

/** Whether this viewer may see what a message came to (not a blind roll, not a whisper they are no part of). */
export const mayOpen = message => !!message && (message.isContentVisible !== false);

/** Open or close the list of a message, wherever it is on the screen. */
export function toggleTray(message) {
  // (Rolled out of this viewer's sight, a blind roll: its answers are not opened either.)
  if ( !mayOpen(message) ) return;
  const on = !open.has(message.id);
  if ( on ) open.add(message.id); else open.delete(message.id);
  for ( const html of document.querySelectorAll(`[data-message-id="${message.id}"]`) ) showTray(message, html, on);
}

const messageOf = args => { const el = args.find(x => (x instanceof Element) || (x?.[0] instanceof Element)), node = (el instanceof Element) ? el : el?.[0]; return game.messages.get(node?.closest?.("[data-message-id]")?.dataset.messageId); };

/** Called once, at init. */
export function registerReactions() {
  const entry = { label: "SAGA.Hud.showReactions", icon: '<i class="fa-solid fa-reply"></i>', visible: (...args) => { const m = messageOf(args); return !!m && mayOpen(m) && !open.has(m.id) && (answersOn(m).length > 0); }, onClick: (...args) => toggleTray(messageOf(args)) };
  Hooks.on("getChatMessageContextOptions", (app, options) => { if ( !options.includes(entry) ) options.unshift(entry); });
  Hooks.on("renderChatMessageHTML", (message, html) => {
    // (Rolled out of this viewer's sight, a blind roll: nothing is added that would tell of it.)
    if ( message.isContentVisible === false ) return;
    html.querySelector("[data-saga-tray]")?.addEventListener("click", () => toggleTray(message));
    if ( open.has(message.id) ) showTray(message, html, true);
    // A card with many buttons shows the first of them, and the rest folded.
    const many = [...html.querySelectorAll(".saga-effect-card > [data-saga-trigger]")];
    if ( many.length > 4 ) {
      const fold = document.createElement("details");
      fold.className = "saga-rest";
      fold.innerHTML = `<summary>${esc(H("more", { n: many.length - 3 }))}</summary>`;
      many[3].before(fold);
      fold.append(...many.slice(3));
    }
  });
  Hooks.on("updateCombat", (combat, changed) => {
    if ( !(("turn" in changed) || ("round" in changed)) ) return;
    since = newest(); settled.clear();
    const was = combat.previous?.combatantId ? combat.combatants.get(combat.previous.combatantId)?.actor : null;
    if ( combat.started && was ) {
      const now = farFrom(tokenOf(was)), then = (stood?.token && (stood.token === tokenOf(was)?.id)) ? stood.far : null;
      moment({ turnEnded: { actor: was.uuid, ...(then ? { farther: fartherNow(then, now) } : {}) } }, was.name);
    }
    const on = combat.started ? tokenOf(combat.combatant?.actor) : null;
    stood = on ? { token: on.id, far: farFrom(on) } : null;
  });
  Hooks.on("updateToken", (doc, changed, options) => {
    if ( options?.sagaPushed || !(("x" in changed) || ("y" in changed)) || !doc.actor || !game.combats.some(c => c.started) ) return;
    moment({ moved: { actor: doc.actor.uuid } }, doc.name);
  });
  Hooks.once("ready", () => { since = newest(); });
}
