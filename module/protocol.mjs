/**
 * Simple droids: a droid run as a piece of equipment. It keeps its whole sheet, but has no turn of its own: whoever owns it, and those
 * its owner lets, give it orders out of a short list, each for so many of their own swift actions.
 *
 * What it is comes from the droid's `system.protocol`: whose it is, who else may order it, the orders themselves, and whether it loses hit
 * points or only steps on the condition track. The GM sets it all in one window (openProtocol). Whose droid acts on whose turn is in leading.mjs.
 *
 * The pure parts touch nothing of Foundry and can be tested on their own.
 */
import { SAGA } from "./config.mjs";
import { commanderOf, commandedBy, tokenOn, entryFor } from "./leading.mjs";
import { relay, onRelay } from "./relay.mjs";
import { takeAction, turnOf } from "./turn.mjs";

const ID = "saga-edition";
const P = (key, data) => data ? game.i18n.format(`SAGA.Protocol.${key}`, data) : game.i18n.localize(`SAGA.Protocol.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const signed = n => `${n >= 0 ? "+" : "\u2212"}${Math.abs(n)}`;
const say = (actor, text) => { const C = foundry.documents.ChatMessage.implementation; return C.create({ speaker: C.getSpeaker({ actor }), content: `<p>${esc(text)}</p>` }); };

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** Whether this one may give a droid orders now: nobody else has since the end of their own last turn. `now` and `last`: { combat, round, turn }, last also `by`. */
export function mayCommand(last, who, now) {
  if ( !last || !now || (last.combat !== now.combat) || (last.by === who) ) return true;
  const ago = now.round - last.round;
  return (ago > 1) || ((ago === 1) && (last.turn <= now.turn));
}

/** How often an order was given on this very turn. */
export const givenNow = (last, now, id) => (last && now && (last.combat === now.combat) && (last.round === now.round) && (last.turn === now.turn)) ? (last.n?.[id] ?? 0) : 0;

/** The record once an order is given. */
export function noteGiven(last, who, now, id) {
  const same = last && (last.combat === now.combat) && (last.round === now.round) && (last.turn === now.turn) && (last.by === who);
  return { combat: now.combat, round: now.round, turn: now.turn, by: who, n: { ...(same ? last.n : {}), [id]: (same ? (last.n?.[id] ?? 0) : 0) + 1 } };
}

/** What an order of a kind costs, and how often in a turn, unless the GM says otherwise. */
export const usualFor = does => ({ ...SAGA.protocol.costs[does] });

/** The orders a droid starts with: what it is likely to be asked. */
export function startingOrders({ weapon = "", skills = 0 } = {}) {
  const line = (does, what = "") => ({ does, what, label: "", text: "", ...usualFor(does) });
  return [line("move"), ...(weapon ? [line("attack", weapon), line("aidAttack")] : []), ...(skills ? [line("check"), line("aidSkill")] : [])].slice(0, SAGA.protocol.most);
}

/**
 * Damage to a droid that has no hit points to lose: a hit is a step down the condition track, and one that meets its threshold is five.
 * `full` is the damage of the hit, less what its shield and damage reduction took off.
 */
export function trackDamage({ full, threshold, condition, bottom = 5 }) {
  const over = (full > 0) && (full >= threshold), to = (full > 0) ? Math.min(bottom, condition + (over ? bottom : 1)) : condition;
  return { condition: to, steps: to - condition, overThreshold: over, outcome: ((to === bottom) && (full > 0)) ? "disabled" : "" };
}

/* -------------------------------------------- */
/*  Giving orders                               */
/* -------------------------------------------- */

export const arms = droid => (droid.itemTypes.weapon ?? []).filter(w => w.system.natural || ["held", "carried"].includes(w.system.carry));
export const trained = droid => Object.keys(droid.system.skills ?? {}).filter(k => droid.system.skills[k].trained);
export const skillName = key => game.i18n.localize(`SAGA.Skill.${key}`);
const fit = droid => !droid.system.helpless && !["dead", "shutDown"].some(s => droid.statuses.has(s));
/** The droids an actor may give orders to: its own, and those it is let. */
export const droidsOf = actor => commandedBy(actor);

/** Where the fight stands, for counting orders. Null: no fight, so nothing is counted. */
function moment(commander) {
  const entry = turnOf(commander), combat = entry?.parent ?? [game.combat, ...(game.combats ?? [])].find(c => c?.started && entryFor(c, commander)) ?? null;
  return combat ? { combat: combat.id, round: combat.round, turn: combat.turn ?? 0, theirs: !!entry } : null;
}

/** An order in words: what the GM called it, or what it does. */
export function orderName(droid, o) {
  if ( o.label ) return o.label;
  const weapon = droid.items.get(o.what)?.name;
  switch ( o.does ) {
    case "move": return P("say.move", { n: droid.system.movement.total });
    case "attack": case "full": return weapon ? P(`say.${o.does}`, { weapon }) : P(`does.${o.does}`);
    case "aidAttack": return P(`say.aidAttack.${o.what || "all"}`);
    case "aidSkill": return o.what ? P("say.aidSkill", { skill: skillName(o.what) }) : P("say.aidAnySkill");
    case "check": return o.what ? skillName(o.what) : P("say.anySkill");
    default: return P("does.other");
  }
}

/** One of several, as buttons. A single one is taken without asking. */
async function choose(title, options) {
  if ( options.length < 2 ) return options[0]?.id ?? null;
  return foundry.applications.api.DialogV2.wait({ window: { title, icon: "fa-solid fa-robot" }, position: { width: 380 }, rejectClose: false, content: "",
    buttons: options.map(o => ({ action: o.id, label: o.name, callback: () => o.id })) });
}

/** Which of the skills it is trained in. */
const askSkill = (droid, title, numbers) => choose(title, (trained(droid).length ? trained(droid) : Object.keys(droid.system.skills)).map(k => ({ id: k, name: numbers ? `${skillName(k)} ${signed(droid.system.skills[k].total)}` : skillName(k) })));

/**
 * Whom a droid lends a hand, and against whom: the one friend targeted, or else whoever gave the order; the one enemy targeted is who the
 * attack helped is made on.
 * @param {{actor: object, side: number}[]} aimed   Those targeted, each with its token's disposition
 * @param {number} mine                             The disposition of whoever gave the order
 */
export function helpedBy(commander, aimed, mine) {
  const foes = aimed.filter(t => (t.side * mine) < 0), friends = aimed.filter(t => !foes.includes(t) && (t.actor !== commander));
  return { whom: (friends.length === 1) ? friends[0].actor : commander, against: (foes.length === 1) ? foes[0].actor : null };
}
const helped = commander => helpedBy(commander, [...(game.user.targets ?? [])].filter(t => t.actor).map(t => ({ actor: t.actor, side: t.document.disposition })),
  (tokenOn(commander, globalThis.canvas?.scene) ?? commander.prototypeToken)?.disposition ?? 1);

const noteOrder = (droid, last, commander, now, id) => droid.update({ [`flags.${ID}.ordered`]: new foundry.data.operators.ForcedReplacement(noteGiven(last, commander.uuid, now, id)) });

/** Do what an order says. False: it was called off, and costs nothing. */
async function carryOut(commander, droid, o, event) {
  const name = orderName(droid, o), fast = !!event?.shiftKey;
  switch ( o.does ) {
    case "move": return () => say(droid, P("moves", { name: droid.name, squares: droid.system.movement.total }));
    case "attack": case "full": {
      const weapon = droid.items.get(o.what) ?? droid.items.get(await choose(name, arms(droid).map(w => ({ id: w.id, name: w.name }))));
      if ( !weapon ) { if ( !arms(droid).length ) ui.notifications.warn(P("noWeapon", { name: droid.name })); return false; }
      const { rollWeaponAttack } = await import("./rolls.mjs");
      return !!(await rollWeaponAttack(droid, weapon, { fast: fast && (o.does !== "full"), granted: { as: (o.does === "full") ? "fullAttack" : "", only: true } }));
    }
    case "check": {
      const skill = o.what || await askSkill(droid, name, true);
      if ( !skill ) return false;
      const { rollUse } = await import("./skilluse.mjs"), { promptCheck } = await import("./rolls.mjs");
      return !!(await rollUse(droid, skill, null, { prompt: promptCheck, fast }));
    }
    case "aidAttack": case "aidSkill": {
      const skill = (o.does === "aidSkill") ? (o.what || await askSkill(droid, name)) : "";
      if ( (o.does === "aidSkill") && !skill ) return false;
      const { whom, against } = helped(commander), target = skill ? `skill.${skill}` : `attack.${o.what || "all"}`;
      return () => relay("droidHelps", { droid: droid.uuid, whom: whom.uuid, target, against: skill ? "" : (against?.uuid ?? "") });
    }
    default: return () => say(droid, `${name}${o.text ? `: ${o.text}` : ""}`);
  }
}

/** One of a droid's orders is given. */
export async function giveDroidOrder(commander, droid, id, event) {
  const o = droid?.system.protocol.orders.find(x => x.id === id), gm = game.user.isGM;
  if ( !o || !commander?.isOwner || !droid.isOwner ) return;
  if ( !fit(droid) ) return ui.notifications.warn(P("cannot", { name: droid.name }));
  // What stands against it: a player is refused, the GM is told and goes on.
  const now = moment(commander), last = droid.getFlag(ID, "ordered"), name = orderName(droid, o);
  const why = commander.system.helpless ? P("helpless", { name: commander.name })
    : (commander.statuses.has("pinned") && o.swift) ? game.i18n.format("SAGA.Grapple.pinnedNo", { name: commander.name })
      : (now && !now.theirs) ? P("notNow", { name: commander.name })
        : !mayCommand(last, commander.uuid, now) ? P("taken", { name: droid.name, by: fromUuidSync(last.by)?.name ?? "" })
          : (now && o.per && (givenNow(last, now, o.id) >= o.per)) ? P("often", { order: name, n: o.per }) : "";
  if ( why ) { ui.notifications.warn(why); if ( !gm ) return; }
  const done = await carryOut(commander, droid, o, event);
  if ( !done ) return;
  if ( o.swift ) await takeAction(commander, "swift", { times: o.swift, what: `${droid.name}: ${name}` });
  if ( now ) await noteOrder(droid, last, commander, now, o.id);
  if ( typeof done === "function" ) return done();
}

/** It pulls itself together: three swift actions of its own are two of whoever tells it to. */
async function recoverDroid(commander, droid) {
  const s = droid.system, now = moment(commander), last = droid.getFlag(ID, "ordered");
  if ( s.conditionPersistent || !fit(droid) ) return ui.notifications.warn(P("needsRepair", { name: droid.name }));
  const why = (now && !now.theirs) ? P("notNow", { name: commander.name }) : !mayCommand(last, commander.uuid, now) ? P("taken", { name: droid.name, by: fromUuidSync(last.by)?.name ?? "" })
    : (now && givenNow(last, now, "recover")) ? P("often", { order: game.i18n.localize("SAGA.Follower.recover"), n: 1 }) : "";
  if ( why ) { ui.notifications.warn(why); if ( !game.user.isGM ) return; }
  await takeAction(commander, "swift", { times: SAGA.protocol.recover.swift, what: `${droid.name}: ${game.i18n.localize("SAGA.Follower.recover")}` });
  await droid.update({ "system.condition": Math.max(0, s.condition - 1) });
  if ( now ) await noteOrder(droid, last, commander, now, "recover");
  return say(droid, P("recovers", { name: droid.name }));
}

/* -------------------------------------------- */
/*  On the sheet                                */
/* -------------------------------------------- */

/** What the Followers tab shows of an actor's droids. Null: it has none. */
export function droidsContext(actor) {
  const mine = droidsOf(actor);
  if ( !mine.length ) return null;
  const now = moment(actor), scene = globalThis.canvas?.scene, isGM = game.user.isGM;
  return { rows: mine.map(d => {
    const s = d.system, dead = d.statuses.has("dead"), down = !dead && !fit(d), track = s.protocol.damage === "track", last = d.getFlag(ID, "ordered"), free = mayCommand(last, actor.uuid, now);
    const own = s.protocol.master === actor.uuid, bottom = SAGA.conditionTrack.length - 1;
    return { id: d.id, name: d.name, img: d.img, dead, down, open: isGM, isGM, own,
      line: own ? "" : P("lentBy", { name: commanderOf(d)?.name ?? "" }), track, steps: track ? SAGA.conditionTrack.slice(0, bottom).map((x, i) => ({ on: i < (bottom - s.condition) })) : null,
      state: dead ? "dead" : down ? "down" : !free ? "acted" : (now?.theirs ? "ready" : ""), stateLabel: dead ? game.i18n.localize("SAGA.Follower.dead") : d.statuses.has("shutDown") ? P("off") : down ? P("disabled") : !free ? P("busy", { by: fromUuidSync(last.by)?.name ?? "" }) : now?.theirs ? game.i18n.localize("SAGA.Follower.ready") : "",
      hp: s.hp.value, hpMax: s.hp.max, pct: s.hp.max ? Math.clamp(Math.round((s.hp.value / s.hp.max) * 100), 0, 100) : 0, penalty: (s.conditionPenalty < 0) ? signed(s.conditionPenalty) : "",
      figures: [{ label: "SAGA.Npc.short.reflex", value: s.defenses.reflex.total }, { label: "SAGA.Npc.threshold", value: s.threshold.total }, { label: "SAGA.Speed", value: s.movement.total }],
      orders: s.protocol.orders.map(o => ({ id: o.id, name: orderName(d, o), swift: o.swift, tip: o.text || (["aidAttack", "aidSkill"].includes(o.does) ? P("aidTip") : ""), left: (now?.theirs && o.per) ? `${Math.max(0, o.per - givenNow(last, now, o.id))}/${o.per}` : "",
        off: dead || down || (!isGM && ((now && !now.theirs) || !free || (!!now && !!o.per && (givenNow(last, now, o.id) >= o.per)))) })),
      recover: !dead && !down && (s.condition > 0) && !s.conditionPersistent, recoverSwift: SAGA.protocol.recover.swift,
      canRepair: !dead && ((s.condition > 0) || s.conditionPersistent || (!track && (s.hp.value < s.hp.max))),
      canPlace: !dead && !tokenOn(d, scene) && !!actor.getActiveTokens(false, true).length && (isGM || !!game.users.activeGM) };
  }) };
}

/** Something on a droid's card was pressed. */
export async function droidAct(commander, data, event) {
  const droid = game.actors.get(data.droid);
  if ( !droid ) return;
  switch ( data.do ) {
    case "open": return droid.sheet.render({ force: true });
    case "order": return giveDroidOrder(commander, droid, data.order, event);
    case "recover": return recoverDroid(commander, droid);
    case "setup": return openProtocol(droid);
    case "repair": return (await import("./droid.mjs")).repairDroid(droid);
    case "place": return relay("placeFollower", { leader: commander.uuid, follower: droid.uuid, scene: canvas.scene?.id });
  }
}

/* -------------------------------------------- */
/*  Setting it up                               */
/* -------------------------------------------- */

/** Open the window a droid is made a simple one in. The GM's. */
export async function openProtocol(actor) {
  if ( !game.user.isGM ) return;
  // (From a token of its own, it is the droid in the sidebar that is set up, and the token becomes its.)
  const droid = actor.isToken ? game.actors.get(actor.id) : actor;
  if ( !droid || droid.pack ) return ui.notifications.warn(P("bringIn"));
  const { ProtocolWindow } = await import("./protocol-window.mjs");
  return new ProtocolWindow(droid, actor.token ?? null).render({ force: true });
}

/** Keep it, and let the players of those who give it orders play it: what they could do before is put back when they no longer do. */
export async function setProtocol(droid, p, token = null) {
  const gave = droid.getFlag(ID, "protocolGave") ?? {}, ownership = { ...droid.toObject().ownership, ...gave }, now = {};
  if ( p.on ) for ( const uuid of [p.master, ...p.also] ) for ( const user of game.users ) {
    const theirs = fromUuidSync(uuid);
    if ( user.isGM || !theirs?.testUserPermission(user, "OWNER") || ((ownership[user.id] ?? ownership.default) >= 3) ) continue;
    now[user.id] = ownership[user.id] ?? 0; ownership[user.id] = 3;
  }
  const Replace = foundry.data.operators.ForcedReplacement;
  await droid.update({ "system.protocol": p, ownership: new Replace(ownership), [`flags.${ID}.protocolGave`]: new Replace(now), ...(p.on ? { "prototypeToken.actorLink": true, "prototypeToken.disposition": 1 } : {}) });
  if ( !p.on ) return;
  // What it is to attack with is in its hands.
  const drawn = p.orders.map(o => ["attack", "full"].includes(o.does) ? droid.items.get(o.what) : null).find(w => w && (w.system.carry === "carried"));
  if ( drawn && !arms(droid).some(w => w.system.carry === "held") ) await drawn.update({ "system.carry": "held", ...(drawn.system.oneHandPenalty ? { "system.hands": 2 } : {}) });
  // Its token on the map is this droid, and not a copy of it.
  const loose = token ? [token] : (canvas?.scene?.tokens.filter(t => (t.actorId === droid.id) && !t.actorLink) ?? []);
  if ( loose.length === 1 ) await loose[0].update({ actorLink: true, disposition: 1 });
}

/* -------------------------------------------- */

async function onHelp({ droid: uuid, whom: whose, target, against = "" }, user) {
  const droid = await fromUuid(uuid), whom = await fromUuid(whose), foe = against ? await fromUuid(against) : null;
  if ( !droid?.testUserPermission(user, "OWNER") || !whom ) return false;
  const { applyRuleEffect } = await import("./effects.mjs"), attack = target.startsWith("attack.");
  const [effect] = await applyRuleEffect(whom, { name: P("helpOf", { name: droid.name }), modifiers: [{ target, value: SAGA.protocol.aid, formula: "", type: "", condition: "", group: "", useSkill: "", ...(foe ? { versus: foe.uuid } : {}) }], duration: "round" }) ?? [];
  await effect?.setFlag(ID, "endsOn", attack ? "attack" : "check");
  await say(droid, P(foe ? "helpsAgainst" : "helps", { name: droid.name, whom: whom.name, foe: foe?.name ?? "", amount: SAGA.protocol.aid, what: attack ? P(`next.${target.slice(7)}`) : P("next.skill", { skill: skillName(target.slice(6)) }) }));
  return true;
}

/** Called once, at init. */
export function registerProtocol() {
  // An optional rule: off unless the GM turns it on. A droid already handed over goes on working either way.
  SAGA.options ??= {};
  game.settings.register("saga-edition", "simpleDroids", { name: "SAGA.Settings.simpleDroids.name", hint: "SAGA.Settings.simpleDroids.hint", scope: "world", config: true, type: Boolean, default: false,
    onChange: value => { SAGA.options.simpleDroids = !!value; for ( const actor of game.actors ) if ( actor.sheet?.rendered ) actor.sheet.render(); } });
  SAGA.options.simpleDroids = !!game.settings.get("saga-edition", "simpleDroids");
  onRelay("droidHelps", onHelp);
  // Whoever may order a droid sees it on their sheet as it is now.
  const redraw = (actor, also = []) => { if ( !(actor instanceof foundry.documents.Actor) || !actor.system.protocol?.master ) return;
    for ( const uuid of new Set([actor.system.protocol.master, ...actor.system.protocol.also, ...also]) ) { const a = fromUuidSync(uuid); if ( a?.sheet?.rendered ) a.sheet.render(); } };
  Hooks.on("updateActor", actor => redraw(actor));
  Hooks.on("deleteActor", actor => redraw(actor));
  for ( const hook of ["createActiveEffect", "deleteActiveEffect", "createItem", "updateItem", "deleteItem"] ) Hooks.on(hook, doc => redraw(doc.parent));
}
