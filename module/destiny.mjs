/**
 * Destinies: the destiny a character pursues, what moving toward or away from it does, what fulfilling
 * it gives for good, and what Destiny Points buy.
 *
 * A destiny is an item. Its modifiers are its permanent benefits and count once it is fulfilled. Two of
 * its effects are marked as the Destiny Bonus and the Destiny Penalty; the GM hands those out.
 * A character has one destiny at a time, and keeps the fulfilled ones.
 */
import { SAGA } from "./config.mjs";
import { effectData } from "./effects.mjs";
import { describeModifier } from "./modifiers.mjs";
import { relay, onRelay } from "./relay.mjs";
import { cardHits } from "./triggers.mjs";
import { fightOf } from "./standing.mjs";
import { reachOf, squaresApart } from "./threat.mjs";
import { placeOf } from "./near.mjs";

const ID = "saga-edition";
const escape = text => foundry.utils.escapeHTML(String(text ?? ""));
const D = (key, data) => game.i18n.format(`SAGA.Destiny.${key}`, data);

/** How far the Destiny Bonus reaches to allies, in squares. */
export const DESTINY_REACH = 10;

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** The destiny being pursued, and those already fulfilled. Takes plain { system } objects. */
export function sortDestinies(items) {
  const active = items.find(item => item.system.status !== "fulfilled") ?? null;
  return { active, fulfilled: items.filter(item => item.system.status === "fulfilled") };
}

/** Destiny Points gained for levels completed: one each, only with a destiny, never above the character's level. */
export function destinyGain({ levels, has, points, level }) {
  if ( !has ) return 0;
  return Math.max(0, Math.min(levels, level - points));
}

/** The effect of a destiny with this role ("destinyBonus" or "destinyPenalty"), and its place in the list. */
export function roleEffect(system, role) {
  const index = (system.effects ?? []).findIndex(effect => effect.role === role);
  if ( index < 0 ) return null;
  // As plain data: an effect put on a creature is stored, and the lists inside a live model do not survive that.
  const plain = typeof system.toObject === "function" ? system.toObject().effects[index] : system.effects[index];
  return { index, def: plain };
}

/* -------------------------------------------- */

export const destiniesOf = actor => sortDestinies(actor.itemTypes?.destiny ?? []);

const say = (actor, html) => foundry.documents.ChatMessage.implementation.create({
  speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }),
  content: `<div class="saga-destiny-card">${html}</div>`
});

const labelFor = target => {
  const [kind, key] = target.split(".");
  if ( kind === "score" ) return game.i18n.format("SAGA.Edit.score", { ability: game.i18n.localize(SAGA.abilities[key]) });
  if ( key === "@chosen" ) return game.i18n.localize(kind === "skill" ? "SAGA.Item.ChosenSkill" : "SAGA.Item.ChosenDefense");
  const map = { skill: "SAGA.Skill", defense: "SAGA.Defense", ability: "SAGA.Ability" };
  if ( map[kind] && (key !== "all") ) return game.i18n.localize(`${map[kind]}.${key}`);
  const known = `SAGA.Target.${target}`;
  return game.i18n.has(known) ? game.i18n.localize(known) : target;
};

/** What one side of a destiny does, as lines for the card: its text, then each of its modifiers. */
function sideLines(def, extra = []) {
  if ( !def ) return extra;
  return [def.text, ...(def.modifiers ?? []).map(m => describeModifier(m, labelFor)), ...extra].filter(Boolean);
}

/** The destiny card of the character sheet. A secret destiny shows a player nothing but that it exists. */
export function destinyContext(actor) {
  const { active, fulfilled } = destiniesOf(actor);
  const isGM = game.user.isGM;
  const s = actor.system;
  const fp = n => n ? [D("forcePoints", { points: `${n > 0 ? "+" : ""}${n}` })] : [];
  // (Before it is fulfilled no score is chosen yet: where a text says what is given, the scores it starts from are not listed.)
  const settled = item => (item.system.modifiers ?? []).filter(m => (item.system.status === "fulfilled") || !item.system.fulfilledText || !m.target.startsWith("score."));
  const fulfilledLines = item => item.system.heirloom ? [game.i18n.format("SAGA.Heirloom.kept", { item: item.system.heirloom })] : [item.system.fulfilledText, ...settled(item).map(m => describeModifier(
    (m.target === "skill.@chosen" && item.system.chosenSkill) ? { ...m, target: `skill.${item.system.chosenSkill}` } : m, labelFor)),
    ...fp(item.system.fulfilledForcePoints), ...(item.system.fulfilledDarkSide ? [D("darkSideRises")] : [])].filter(Boolean);
  const running = role => actor.effects.some(effect => effect.active && (effect.flags?.[ID]?.destiny === role));
  let card = null;
  if ( active ) {
    const hidden = active.system.secret && !isGM;
    const bonus = roleEffect(active.system, "destinyBonus"), penalty = roleEffect(active.system, "destinyPenalty");
    card = {
      id: active.id, img: active.img, hidden, secret: active.system.secret,
      name: hidden ? D("secretName") : active.name,
      goal: hidden ? "" : active.system.goal,
      bonus: hidden ? [] : sideLines(bonus?.def, fp(active.system.bonusForcePoints)),
      penalty: hidden ? [] : sideLines(penalty?.def, fp(-active.system.penaltyForcePoints)),
      fulfilled: hidden ? [] : fulfilledLines(active),
      bonusOn: running("destinyBonus"), penaltyOn: running("destinyPenalty")
    };
  }
  return {
    isGM, card, heirlooms: !!card && !!SAGA.options?.heirloomItems,
    // Dying for a destiny matters to a character who has, or had, one.
    deathRow: isGM && (!!active || (fulfilled.length > 0)),
    points: s.destinyPoints?.value ?? 0, max: s.level ?? 0,
    canSpend: !!active && ((s.destinyPoints?.value ?? 0) > 0),
    idle: !active && ((s.destinyPoints?.value ?? 0) > 0),
    done: fulfilled.map(item => ({ id: item.id, img: item.img, name: item.name, goal: item.system.goal, lines: fulfilledLines(item) }))
  };
}

/* -------------------------------------------- */
/*  Bonus and penalty: the GM's call            */
/* -------------------------------------------- */

/** The character's token on the scene being viewed, and the allies within reach of it. */
function alliesWithin(actor, squares) {
  const mine = canvas.scene?.tokens.find(token => token.actor === actor) ?? actor.getActiveTokens()[0]?.document;
  if ( !mine ) return [];
  const centre = token => ({ x: token.x + ((token.width * canvas.grid.size) / 2), y: token.y + ((token.height * canvas.grid.size) / 2) });
  const found = [];
  for ( const token of mine.parent.tokens ) {
    if ( (token === mine) || !token.actor || token.hidden || (token.disposition !== mine.disposition) || (token.actor === actor) ) continue;
    const away = canvas.grid.measurePath([centre(mine), centre(token)]).distance / canvas.grid.distance;
    if ( (away <= squares) && !found.includes(token.actor) ) found.push(token.actor);
  }
  return found;
}

/** Put one side of the destiny on a creature as a timed effect, replacing one of the same kind already there. */
async function putEffect(on, item, def, owner, role) {
  const old = on.effects.filter(effect => effect.flags?.[ID]?.destiny === role).map(effect => effect.id);
  if ( old.length ) await on.deleteEmbeddedDocuments("ActiveEffect", old);
  const data = effectData(item, def, owner);
  data.name = item.system.secret ? game.i18n.localize(`SAGA.Destiny.${role}`) : `${game.i18n.localize(`SAGA.Destiny.${role}`)}: ${item.name}`;
  if ( item.system.secret ) { data.origin = null; data.description = ""; }
  data.flags[ID].destiny = role;
  return on.createEmbeddedDocuments("ActiveEffect", [data]);
}

/** The character moved clearly toward their destiny: the Destiny Bonus, for them and for allies near them. */
export async function grantDestinyBonus(actor) {
  const { active } = destiniesOf(actor);
  if ( !active || !game.user.isGM ) return;
  const side = roleEffect(active.system, "destinyBonus");
  const lines = [];
  if ( side && ((side.def.modifiers ?? []).length || side.def.text) ) {
    const allies = side.def.applies === "allies" ? alliesWithin(actor, DESTINY_REACH) : [];
    for ( const who of [actor, ...allies] ) await putEffect(who, active, side.def, actor, "destinyBonus");
    lines.push(...sideLines(side.def));
    if ( side.def.applies === "allies" ) lines.push(allies.length ? D("alliesToo", { names: allies.map(a => a.name).join(", "), squares: DESTINY_REACH }) : D("noAllies", { squares: DESTINY_REACH }));
  }
  const fp = active.system.bonusForcePoints ?? 0;
  if ( fp ) {
    await actor.update({ "system.forcePoints.value": (actor.system.forcePoints?.value ?? 0) + fp });
    lines.push(D("forcePoints", { points: `+${fp}` }));
  }
  ui.notifications.info(D("gaveBonus", { name: actor.name }));
  return say(actor, `<p><strong>${escape(D("destinyBonus"))}</strong> – ${escape(active.system.secret ? D("secretName") : active.name)}</p>
    <ul>${lines.map(line => `<li>${escape(line)}</li>`).join("")}</ul>`);
}

/** The character moved clearly away from their destiny: the Destiny Penalty. */
export async function applyDestinyPenalty(actor) {
  const { active } = destiniesOf(actor);
  if ( !active || !game.user.isGM ) return;
  const side = roleEffect(active.system, "destinyPenalty");
  const lines = [];
  const lose = active.system.penaltyForcePoints ?? 0;
  const have = actor.system.forcePoints?.value ?? 0;
  // A penalty paid in Force Points falls back on the destiny's penalty effect for a character with none to lose.
  if ( lose && (have >= lose) ) {
    await actor.update({ "system.forcePoints.value": have - lose }, { sagaTempted: true });  // (Lost, not spent.)
    lines.push(D("forcePoints", { points: `-${lose}` }));
  }
  else if ( side && ((side.def.modifiers ?? []).length || side.def.text) ) {
    await putEffect(actor, active, side.def, actor, "destinyPenalty");
    lines.push(...sideLines(side.def));
  }
  ui.notifications.info(D("gavePenalty", { name: actor.name }));
  return say(actor, `<p><strong>${escape(D("destinyPenalty"))}</strong> – ${escape(active.system.secret ? D("secretName") : active.name)}</p>
    <ul>${lines.map(line => `<li>${escape(line)}</li>`).join("")}</ul>`);
}

/* -------------------------------------------- */
/*  Fulfilling a destiny                        */
/* -------------------------------------------- */

/** The score boxes of a destiny, each starting on an ability of its own: one already offered above gives way to the next free. */
export function differentScores(scores, keys = Object.keys(SAGA.abilities)) {
  const taken = new Set();
  return scores.map(({ m, index }) => {
    const own = m.target.slice(6), key = (own && !taken.has(own)) ? own : keys.find(k => !taken.has(k)) ?? own;
    taken.add(key);
    return { m: { ...m, target: `score.${key}` }, index };
  });
}

/**
 * The destiny is fulfilled: its permanent benefits begin, and the character may hand unspent Destiny
 * Points to allies, one each at most. What they keep cannot be spent until they have a new destiny.
 */
export async function fulfilDestiny(actor) {
  const { active } = destiniesOf(actor);
  if ( !active || !game.user.isGM ) return;
  const sys = active.system;
  const abilities = Object.entries(SAGA.abilities).map(([key, label]) => ({ key, label: game.i18n.localize(label) }));
  const scores = (sys.modifiers ?? []).map((m, index) => ({ m, index })).filter(({ m }) => m.target.startsWith("score."));
  const needsSkill = (sys.modifiers ?? []).some(m => m.target === "skill.@chosen");
  const points = actor.system.destinyPoints?.value ?? 0;
  const { heirloomFields, wireHeirloomFields, makeHeirloom, heirloomCard } = await import("./heirloom.mjs");
  const allies = points ? game.actors.filter(other => (other !== actor) && (other.type === "character") && other.hasPlayerOwner) : [];
  const content = `<div class="saga-roll-dialog">
    <p class="hint" data-reward>${escape(D("fulfilHint", { name: active.name }))}</p>
    ${heirloomFields(actor, D("ownReward"))}
    <div data-reward>${differentScores(scores).map(({ m, index }) => `<div class="form-group"><label>${escape(D("pickAbility", { value: `${m.value > 0 ? "+" : ""}${m.value}` }))}</label><div class="form-fields">
      <select name="score.${index}">${abilities.map(a => `<option value="${a.key}"${m.target === `score.${a.key}` ? " selected" : ""}>${escape(a.label)}</option>`).join("")}</select></div></div>`).join("")}
    ${needsSkill ? `<div class="form-group"><label>${escape(D("pickSkill"))}</label><div class="form-fields">
      <select name="skill">${Object.keys(SAGA.skills).map(key => `<option value="${key}"${sys.chosenSkill === key ? " selected" : ""}>${escape(game.i18n.localize(`SAGA.Skill.${key}`))}</option>`).join("")}</select></div></div>` : ""}
    ${sys.fulfilledForcePoints ? `<div class="form-group"><label>${escape(D("pickForcePoints"))}</label><div class="form-fields"><input type="number" name="fp" value="${sys.fulfilledForcePoints}" step="1"></div></div>` : ""}</div>
    ${allies.length ? `<fieldset><legend>${escape(D("handOver", { points }))}</legend>
      ${allies.map(a => `<label class="saga-tick"><input type="checkbox" name="give.${a.id}"><span>${escape(a.name)}</span></label>`).join("")}</fieldset>` : ""}
  </div>`;
  // Scores raised each by itself are different ones: what one box holds, the others do not offer.
  const apart = root => {
    const boxes = [...root.querySelectorAll('select[name^="score."]')], sort = () => { for ( const box of boxes ) for ( const o of box.options ) o.disabled = boxes.some(other => (other !== box) && (other.value === o.value)); };
    for ( const box of boxes ) box.addEventListener("change", sort);
    sort();
  };
  const picked = await foundry.applications.api.DialogV2.prompt({
    window: { title: D("fulfilTitle"), icon: "fa-solid fa-star" }, classes: ["saga", "saga-roll-window"], position: { width: 460 }, content, render: (event, dialog) => { wireHeirloomFields(dialog.element); apart(dialog.element); },
    ok: { label: D("fulfilButton"), callback: (event, button) => new foundry.applications.ux.FormDataExtended(button.form).object },
    rejectClose: false
  });
  if ( !picked ) return;
  const given = allies.filter(a => picked[`give.${a.id}`]).slice(0, points);
  // An heirloom takes the place of everything the destiny would have given.
  const heirloom = await makeHeirloom(actor, actor.items.get(picked.heirloom), picked.heirloomKind);
  const modifiers = heirloom ? [] : active.system.toObject().modifiers;
  if ( !heirloom ) for ( const { index } of scores ) if ( picked[`score.${index}`] ) modifiers[index].target = `score.${picked[`score.${index}`]}`;
  await active.update({ "system.status": "fulfilled", "system.secret": false, "system.modifiers": modifiers, ...(heirloom ? { "system.heirloom": heirloom.system.nickname || heirloom.name } : {}), ...((needsSkill && !heirloom) ? { "system.chosenSkill": picked.skill } : {}) });
  // The short-term sides of a destiny end with it.
  const old = actor.effects.filter(effect => effect.flags?.[ID]?.destiny).map(effect => effect.id);
  if ( old.length ) await actor.deleteEmbeddedDocuments("ActiveEffect", old);
  const lines = heirloom ? [] : [...(sys.fulfilledText ? [sys.fulfilledText] : []), ...modifiers.map(m => describeModifier(
    (m.target === "skill.@chosen") ? { ...m, target: `skill.${picked.skill}` } : m, labelFor))];
  const changes = {};
  const fp = (sys.fulfilledForcePoints && !heirloom) ? (Number(picked.fp) || 0) : 0;
  if ( fp ) { changes["system.forcePoints.value"] = (actor.system.forcePoints?.value ?? 0) + fp; lines.push(D("forcePoints", { points: `+${fp}` })); }
  if ( sys.fulfilledDarkSide && !heirloom ) {
    const wisdom = actor.system.abilities?.wis?.value ?? 10;
    if ( (actor.system.darkSide ?? 0) < wisdom ) { changes["system.darkSide"] = wisdom; lines.push(D("darkSideNow", { score: wisdom })); }
  }
  if ( given.length ) {
    changes["system.destinyPoints.value"] = points - given.length;
    for ( const ally of given ) await ally.update({ "system.destinyPoints.value": (ally.system.destinyPoints?.value ?? 0) + 1 });
    lines.push(D("handed", { names: given.map(a => a.name).join(", ") }));
  }
  if ( Object.keys(changes).length ) await actor.update(changes, { sagaTempted: true, sagaFated: true });  // (Points handed on are not spent.)
  ui.notifications.info(D("fulfilledNote", { name: actor.name, destiny: active.name }));
  return say(actor, `<p><strong>${escape(D("fulfilledCard", { name: actor.name, destiny: active.name }))}</strong></p>
    ${heirloom ? heirloomCard(heirloom) : ""}${lines.length ? `<ul>${lines.map(line => `<li>${escape(line)}</li>`).join("")}</ul>` : ""}`);
}

/* -------------------------------------------- */
/*  Spending Destiny Points                     */
/* -------------------------------------------- */

/** What a Destiny Point buys. Only a character with a destiny may spend one. */
/** What a Destiny Point can do for the ship a starship-linked destiny is bound to, and who aboard may do it. */
const SHIP_USES = [
  { key: "shipMiss", roles: ["commander", "copilot", "pilot"] }, { key: "shipPilot", roles: ["pilot", "copilot"] },
  { key: "shipTurn", roles: ["pilot", "commander", "systemOperator"] }, { key: "shipRedirect", roles: ["pilot", "commander", "systemOperator"] },
  { key: "shipTop", roles: ["engineer"] }, { key: "shipRepair", roles: ["engineer"] }, { key: "shipShields", roles: ["engineer", "systemOperator"] },
  { key: "shipManeuvers", roles: ["pilot", "gunner"] }];

/** Do it. Returns what is said of it, or "" to say the usual line. */
async function shipUse(actor, ship, use) {
  const lastHit = () => game.messages.contents.toReversed().find(m => (m.flags?.[ID]?.undo?.actor === ship.uuid) && !m.flags[ID].undone);
  if ( use === "shipMiss" ) { const m = lastHit(); if ( !m ) return D("shipNoHit", { ship: ship.name }); await (await import("./damage.mjs")).undoDamage(m); return ""; }
  if ( use === "shipRedirect" ) {
    const m = lastHit(); if ( !m ) return D("shipNoHit", { ship: ship.name });
    const { pickTarget } = await import("./effects.mjs"), other = (await pickTarget(actor, D("use.shipRedirect")))?.actor;
    if ( !other || (other === ship) ) return D("shipNoOther");
    const { undoDamage, applyDamageTo } = await import("./damage.mjs"), dealt = m.flags[ID].dealt;
    await undoDamage(m);
    if ( other.isOwner ) await applyDamageTo(other, dealt?.amount ?? 0, { ...(dealt?.opts ?? {}), message: undefined });
    return D("shipRedirected", { ship: ship.name, other: other.name, amount: dealt?.amount ?? 0 });
  }
  if ( use === "shipTurn" ) {
    const c = game.combat?.started ? game.combat : null, mine = c?.combatants.find(x => x.actor === ship);
    if ( mine && game.user.isGM ) { await mine.update({ initiative: (c.combatant?.initiative ?? mine.initiative ?? 0) + 0.01 }); await c.update({ turn: c.turns.findIndex(x => x.id === mine.id) }); }
    return "";
  }
  // A Pilot check that succeeds at its best: on its user until their next Pilot check, whose die then counts as a 20 from its card.
  if ( use === "shipPilot" ) {
    await actor.createEmbeddedDocuments("ActiveEffect", [{ name: D("pilotBest", { ship: ship.name }), img: "icons/svg/aura.svg", description: D("did.shipPilot", { ship: ship.name }),
      flags: { [ID]: { modifiers: [{ target: "skill.pilot", kind: "asTwenty", value: 1 }], rules: [], from: actor.name, fromActor: actor.uuid, applies: "self", endsOn: "check" } } }]);
    return "";
  }
  if ( !ship.isOwner ) return "";
  if ( use === "shipTop" ) await ship.update({ "system.condition": 0, "system.conditionPersistent": false });
  if ( use === "shipRepair" ) await ship.update({ "system.hp.value": Math.min(ship.system.hp.max, ship.system.hp.value + (ship.system.threshold?.total ?? ship.system.threshold ?? 0)) });
  if ( use === "shipShields" ) for ( const gen of ship.items.filter(i => (i.system.shieldRating > 0)) ) await gen.update({ "system.shieldCurrent": gen.system.shieldRating });
  if ( use === "shipManeuvers" ) { const spent = (actor.itemTypes.maneuver ?? []).filter(i => i.system.spent); if ( spent.length ) await actor.updateEmbeddedDocuments("Item", spent.map(i => ({ _id: i.id, "system.spent": false }))); }
  return "";
}

/** Messages a Destiny Point may still reach back to: those of the fight under way, or the latest few where there is none. */
const recent = fight => fight ? game.messages.contents.filter(m => { const f = m.flags?.[ID]; return (f?.fight === fight.id) || String(f?.roll?.round ?? "").startsWith(`${fight.id}.`); }) : game.messages.contents.slice(-12);

/**
 * The attacks that hit a creature, newest first. Pure: it is given the messages.
 * @param {string[]} tokens   Its tokens, as an area's rows name them: "scene.token"
 * @param {Set<string>} stopped  Those it has negated already (a Block, a Deflect): the messages' ids
 */
export function hitsOn(messages, uuid, tokens = [], stopped = new Set()) {
  return messages.filter(m => {
    const r = m.flags?.[ID]?.roll, mine = (r?.area ?? []).find(row => tokens.includes(`${row.scene}.${row.token}`));
    if ( !r?.card?.attack ) return false;
    return r.area?.length ? (!!mine && (mine.share !== "none")) : ((r.verdict?.target === uuid) && cardHits(r) && !stopped.has(m.id));
  }).toReversed();
}

/** The attacks a creature has negated: what stops their damage names them. (Autofire is only halved by some of it.) */
export const negatedBy = effects => new Set([...(effects ?? [])].map(e => e.flags?.[ID]).filter(f => f?.nextDamageOf && ((f.nextDamage === "none") || ((f.nextDamage === "autofire") && !game.messages.get(f.nextDamageOf)?.flags?.[ID]?.roll?.when?.includes("autofire")))).map(f => f.nextDamageOf));

/** Damage that still stands on others, newest first. Pure. */
export const hurtOthers = (messages, uuid) => messages.filter(m => { const f = m.flags?.[ID]; return f?.undo && f.dealt && !f.undone && (f.undo.actor !== uuid) && ((f.dealt.amount ?? 0) > 0); }).toReversed();

const hereOf = actor => actor?.token ?? actor?.getActiveTokens?.(false, true)[0] ?? null;
/** How far apart two creatures stand, in squares: null where the map does not say. */
const apart = (one, two) => { const a = hereOf(one), b = hereOf(two); return (a && b && (a.parent === b.parent)) ? squaresApart(placeOf(a), placeOf(b), a.parent.grid.size) : null; };

/** An attack is made to miss one creature, whatever its dice said: on its card, and in the damage it has dealt. On the GM's client. */
async function makeMiss({ message, actor }) {
  const m = game.messages.get(message), them = fromUuidSync(actor), r = m?.flags?.[ID]?.roll;
  if ( !r || !them ) return false;
  if ( r.area?.length ) {
    const tokens = (them.token ? [them.token] : them.getActiveTokens(false, true)).map(t => `${t.parent.id}.${t.id}`), damage = m.flags[ID].damage;
    const missed = rows => rows.map(row => tokens.includes(`${row.scene}.${row.token}`) ? { ...row, share: "none", amount: 0, note: D("spendTitle") } : row);
    await m.update({ [`flags.${ID}.roll.area`]: missed(r.area), ...(damage?.area ? { [`flags.${ID}.damage.area`]: missed(damage.area) } : {}) });
  }
  else {
    // (A 20 that hit by itself no longer does, and is no critical hit.)
    if ( r.natural === 20 ) await m.update({ [`flags.${ID}.roll.natural`]: 19, [`flags.${ID}.roll.damageKinds`]: (r.damageKinds ?? []).filter(k => k !== "crit"), [`flags.${ID}.roll.card.crit`]: false, [`flags.${ID}.roll.card.banner`]: "" });
    await (await import("./rolls.mjs")).forceOnCard(m, fromUuidSync(r.actor), { gift: { negates: true, source: D("spendTitle") } });
  }
  const { standingDamage, takeBackDamage } = await import("./damage.mjs");
  await takeBackDamage(standingDamage(them).filter(n => n.flags[ID].dealt.opts?.message === message));
  return true;
}

/** Damage one creature was dealt goes to another in its place. On the GM's client. */
async function takeInstead({ note, actor }) {
  const m = game.messages.get(note), f = m?.flags?.[ID], taker = fromUuidSync(actor);
  if ( !f?.dealt || f.undone || !taker ) return false;
  const { takeBackDamage, applyDamageTo } = await import("./damage.mjs"), again = f.dealt.again ?? {};
  await takeBackDamage([m]);
  await applyDamageTo(taker, f.dealt.amount, { ...f.dealt.opts, again: { times: again.times ?? 1, less: again.less ?? 0, more: again.more ?? 0, why: D("spendTitle"), threshold: taker.system.modifiers?.totals?.["taken.forAlly"] ?? 0 } });
  await import("./triggers.mjs").then(T => T.fire(taker, "tookForAlly"));
  return true;
}

/** A window where one thing of several is chosen ("use"): its button is shut until one is, and a list that belongs to one of them (data-for) shows with it. */
export function choosesFirst(root) {
  const button = root.querySelector('button[data-action="ok"]'), radios = [...root.querySelectorAll('input[name="use"]')];
  const sort = () => { const at = radios.find(r => r.checked)?.value ?? ""; button.disabled = !at; for ( const row of root.querySelectorAll("[data-for]") ) row.hidden = row.dataset.for !== at; };
  for ( const radio of radios ) radio.addEventListener("change", sort);
  sort();
}

export async function spendDestinyPoint(actor, { rollCrit = null } = {}) {
  const { active } = destiniesOf(actor);
  const have = actor.system.destinyPoints?.value ?? 0;
  if ( !active ) return ui.notifications.warn("SAGA.Destiny.needDestiny", { localize: true });
  if ( have < 1 ) return ui.notifications.warn("SAGA.Destiny.none", { localize: true });
  const combat = game.combat?.started ? game.combat : null;
  const mine = combat?.combatants.find(c => c.actor === actor) ?? null;
  const acted = !!mine?.getFlag(ID, "actedOutOfTurn");
  const weapons = (actor.itemTypes.weapon ?? []).filter(item => !["stowed", "dropped"].includes(item.system.carry));
  // Bound to a ship and aboard it: what a Destiny Point can do for the ship, by the stations held.
  const on = active.system.shipUses ? (await import("./vehicle.mjs")).aboard(actor) : null;
  const ship = (on && (!active.system.linkedShip || (active.system.linkedShip === on.vehicle.uuid))) ? { vehicle: on.vehicle, roles: on.stations.map(st => st.role) } : null;
  const option = (value, off = false, extra = "") => `<label class="saga-tick mode${off ? " off" : ""}" data-tooltip="${escape(D(`hint.${value}`))}"><input type="radio" name="use" value="${value}"${off ? " disabled" : ""}><span>${escape(D(`use.${value}`))}${extra}</span></label>`;
  // What has hit them, and what somebody within their reach was just dealt. (The GM may go past the reach.)
  const said = recent(fightOf(actor)), hits = hitsOn(said, actor.uuid, (actor.token ? [actor.token] : actor.getActiveTokens(false, true)).map(t => `${t.parent.id}.${t.id}`), negatedBy(actor.effects));
  const reach = reachOf(actor), farFrom = m => apart(actor, fromUuidSync(m.flags[ID].undo.actor)) ?? 0, hurt = hurtOthers(said, actor.uuid).filter(m => fromUuidSync(m.flags[ID].undo.actor) && (game.user.isGM || (farFrom(m) <= reach)));
  const hitWords = m => ({ attack: m.flags[ID].roll.card.title || m.flags[ID].roll.name, name: fromUuidSync(m.flags[ID].roll.actor)?.name ?? m.speaker?.alias ?? "" });
  const hurtWords = m => ({ name: fromUuidSync(m.flags[ID].undo.actor)?.name ?? "", amount: m.flags[ID].dealt.amount });
  const which = (name, label, rows, use) => rows.length ? `<div class="form-group" data-for="${use}"><label>${escape(D(label))}</label><div class="form-fields"><select name="${name}">${rows.map(row => `<option value="${row.id}">${escape(row.text)}</option>`).join("")}</select></div></div>` : "";
  const content = `<div class="saga-roll-dialog">
    <p class="hint">${escape(D("spendHint", { points: have }))}</p>
    ${option("crit")}
    ${weapons.length ? `<div class="form-group" data-for="crit"><label>${escape(D("critWith"))}</label><div class="form-fields"><select name="weapon"><option value="">${escape(D("critNone"))}</option>${weapons.map(w => `<option value="${w.id}">${escape(w.name)}</option>`).join("")}</select></div></div>` : ""}
    ${option("miss", !hits.length)}
    ${which("hit", "missWhich", hits.map(m => ({ id: m.id, text: D("missRow", hitWords(m)) })), "miss")}
    ${option("turn", !mine || acted, (mine && acted) ? `<small>${escape(D("turnUsed"))}</small>` : "")}
    ${option("shield", !hurt.length)}
    ${which("hurt", "shieldWhich", hurt.map(m => ({ id: m.id, text: D("shieldRow", hurtWords(m)) })), "shield")}
    ${option("power")}
    ${option("force")}
    ${option("other")}
    ${ship ? `<p class="hint">${escape(D("shipHead", { ship: ship.vehicle.name }))}</p>${SHIP_USES.filter(u => u.roles.some(r => ship.roles.includes(r))).map(u => option(u.key)).join("")}` : ""}
  </div>`;
  const picked = await foundry.applications.api.DialogV2.prompt({
    window: { title: D("spendTitle"), icon: "fa-solid fa-star" }, classes: ["saga", "saga-roll-window"], position: { width: 440 }, content,
    render: (event, dialog) => choosesFirst(dialog.element),
    ok: { label: D("spendButton"), callback: (event, button) => new foundry.applications.ux.FormDataExtended(button.form).object },
    rejectClose: false
  });
  if ( !picked?.use ) return;
  // (Done first: with nobody there to do it, the point is not spent.)
  let done = "";
  if ( picked.use === "miss" ) {
    const m = game.messages.get(picked.hit);
    if ( !m || ((await relay("destinyMiss", { message: m.id, actor: actor.uuid })) === false) ) return;
    done = D("didMiss", hitWords(m));
  }
  if ( picked.use === "shield" ) {
    const m = game.messages.get(picked.hurt), words = m ? hurtWords(m) : null;
    if ( m && (farFrom(m) > reach) ) ui.notifications.warn(D("beyondReach", { name: words.name, other: actor.name }));
    if ( !m || ((await relay("destinyShield", { note: m.id, actor: actor.uuid })) === false) ) return;
    done = D("didShield", { ...words, taker: actor.name });
  }
  const changes = { "system.destinyPoints.value": have - 1 };
  if ( picked.use === "force" ) changes["system.forcePoints.value"] = (actor.system.forcePoints?.value ?? 0) + 3;
  await actor.update(changes);
  if ( (picked.use === "turn") && mine ) {
    // Acting now: their place in the order becomes just ahead of whoever is acting. Only the GM may move the turn itself.
    const acting = combat.combatant;
    if ( mine.isOwner ) await mine.update({ initiative: (acting?.initiative ?? mine.initiative ?? 0) + 0.01, [`flags.${ID}.actedOutOfTurn`]: true });
    if ( game.user.isGM ) await combat.update({ turn: combat.turns.findIndex(c => c.id === mine.id) });
  }
  const forShip = ship && SHIP_USES.find(u => u.key === picked.use);
  if ( forShip ) {
    if ( !active.system.linkedShip ) await active.update({ "system.linkedShip": ship.vehicle.uuid });
    const said = await shipUse(actor, ship.vehicle, picked.use);
    return say(actor, `<p><strong>${escape(D("spentCard", { name: actor.name }))}</strong></p><p>${escape(said || D(`did.${picked.use}`, { ship: ship.vehicle.name }))}</p>`);
  }
  await say(actor, `<p><strong>${escape(D("spentCard", { name: actor.name }))}</strong></p><p>${escape(done || D(`did.${picked.use}`))}</p>`);
  const weapon = picked.use === "crit" ? actor.items.get(picked.weapon) : null;
  if ( weapon && rollCrit ) return rollCrit(actor, weapon);
}

/* -------------------------------------------- */
/*  Death and destiny                           */
/* -------------------------------------------- */

/** What the death of a character pursuing their destiny gives those left behind, for 24 hours. */
export const DEATH_BONUSES = {
  nobleSacrifice: [{ target: "attack.all", value: 1 }, { target: "defense.all", value: 1 }],
  vengeance: [{ target: "attack.all", value: 2 }, { target: "damage.all", value: 2 }]
};

/** Put one of those on a creature, in place of one of the same kind already there. */
async function putDeathBonus(on, kind, fallen) {
  const old = on.effects.filter(effect => effect.flags?.[ID]?.destiny === kind).map(effect => effect.id);
  if ( old.length ) await on.deleteEmbeddedDocuments("ActiveEffect", old);
  return on.createEmbeddedDocuments("ActiveEffect", [{
    name: D(`${kind}.effect`, { name: fallen }), img: "icons/svg/aura.svg", description: D(`${kind}.text`),
    duration: { value: 24, units: "hours", expiry: null },
    flags: { [ID]: { destiny: kind, from: fallen,
      modifiers: DEATH_BONUSES[kind].map(m => ({ formula: "", type: "destiny", condition: "", group: "", useSkill: "", ...m })) } }
  }]);
}

/**
 * A character gave their life for a noble cause while fulfilling their destiny: the allies in the same
 * star system are heartened. The GM says who that is.
 */
export async function nobleSacrifice(actor) {
  if ( !game.user.isGM ) return;
  const others = game.actors.filter(other => (other !== actor) && (other.type === "character"));
  if ( !others.length ) return ui.notifications.warn("SAGA.Destiny.nobody", { localize: true });
  const near = new Set((canvas.scene?.tokens ?? []).filter(token => token.actor && (token.disposition === CONST.TOKEN_DISPOSITIONS.FRIENDLY)).map(token => token.actor.id));
  const content = `<div class="saga-roll-dialog"><p class="hint">${escape(D("nobleSacrifice.ask", { name: actor.name }))}</p>
    ${others.map(o => `<label class="saga-tick"><input type="checkbox" name="who.${o.id}"${(o.hasPlayerOwner || near.has(o.id)) ? " checked" : ""}><span>${escape(o.name)}</span></label>`).join("")}</div>`;
  const picked = await foundry.applications.api.DialogV2.prompt({
    window: { title: D("nobleSacrifice.title"), icon: "fa-solid fa-star" }, classes: ["saga", "saga-roll-window"], position: { width: 420 }, content,
    ok: { label: D("nobleSacrifice.button"), callback: (event, button) => new foundry.applications.ux.FormDataExtended(button.form).object },
    rejectClose: false
  });
  if ( !picked ) return;
  const chosen = others.filter(o => picked[`who.${o.id}`]);
  for ( const ally of chosen ) await putDeathBonus(ally, "nobleSacrifice", actor.name);
  ui.notifications.info(D("nobleSacrifice.note", { name: actor.name, count: chosen.length }));
  return say(actor, `<p><strong>${escape(D("nobleSacrifice.card", { name: actor.name }))}</strong></p>
    <p>${escape(D("nobleSacrifice.text"))}</p><p>${escape(chosen.map(o => o.name).join(", "))}</p>`);
}

/**
 * A character fell in pursuit of their destiny: each ally who saw it may choose vengeance. The card
 * carries a button, so the choice is each player's own.
 */
export async function offerVengeance(actor) {
  if ( !game.user.isGM ) return;
  return foundry.documents.ChatMessage.implementation.create({
    speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }),
    content: `<div class="saga-destiny-card"><p><strong>${escape(D("vengeance.card", { name: actor.name }))}</strong></p>
      <p>${escape(D("vengeance.text"))}</p><p class="hint">${escape(D("vengeance.warning"))}</p>
      <div class="saga-card-buttons"><button type="button" data-saga-vengeance="1">${escape(D("vengeance.button"))}</button></div></div>`,
    flags: { [ID]: { vengeance: { fallen: actor.name, fallenId: actor.id } } }
  });
}

/** Take up vengeance from the card: for the user's own character, or for the tokens they have selected. */
async function takeVengeance(fallen, fallenId) {
  const mine = canvas.tokens?.controlled.map(token => token.actor).filter(a => a?.isOwner) ?? [];
  const who = [...new Set(mine.length ? mine : [game.user.character].filter(Boolean))].filter(a => a.id !== fallenId);
  if ( !who.length ) return ui.notifications.warn("SAGA.Destiny.vengeance.pick", { localize: true });
  for ( const actor of who ) {
    if ( actor.effects.some(effect => effect.flags?.[ID]?.destiny === "vengeance" && (effect.flags[ID].from === fallen)) ) continue;
    await putDeathBonus(actor, "vengeance", fallen);
    // Revenge leads to the dark side: a Force-user pays for it at once.
    const forceUser = !!actor.system.rules?.has("forceSensitivity");
    if ( forceUser ) await actor.update({ "system.darkSide": (actor.system.darkSide ?? 0) + 1 });
    await say(actor, `<p>${escape(D(forceUser ? "vengeance.tookDark" : "vengeance.took", { name: actor.name, fallen, score: actor.system.darkSide }))}</p>`);
  }
}

/** Wire the vengeance button on chat cards. Called once, at init. */
export function registerDestiny() {
  onRelay("destinyMiss", makeMiss);
  onRelay("destinyShield", takeInstead);
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const offer = message.flags?.[ID]?.vengeance;
    if ( !offer ) return;
    for ( const button of html.querySelectorAll("[data-saga-vengeance]") ) button.addEventListener("click", () => takeVengeance(offer.fallen, offer.fallenId));
  });
}

/** Only one destiny is pursued at a time: whether this character may take another now. */
export function mayTakeDestiny(actor) {
  if ( !destiniesOf(actor).active ) return true;
  ui.notifications.warn("SAGA.Destiny.oneAtATime", { localize: true });
  return false;
}
