/**
 * Grabbing and grappling.
 *
 * A grab is an unarmed attack at -5 that deals no damage: a hit leaves the target grabbed (it cannot move, and
 * has -2 on attacks unless with a natural or light weapon) until it breaks the grab, which is a standard action
 * and clears one grabber for each of its levels.
 *
 * A grapple is the same attack without the penalty, for someone with a grappling feat (Pin or Trip). A hit is
 * followed at once by opposed grapple checks (1d20 + base attack bonus + Strength or Dexterity modifier + size).
 * The attacker's result standing, the target is grappled, and the attacker does what the feat used allows: pin
 * it (and crush it), trip it (and throw it), or deal a light weapon's damage. A grapple is escaped with the
 * Escape Bonds use of Acrobatics against the grappler's check.
 *
 * The defender's check is a roll card of its own (asked of a player who runs it, rolled at once otherwise), so a Force
 * Point or a reroll on it counts: the grapple is settled by it, and settled again when it changes (settleGrapple).
 * A holder that moves carries what it holds. A pinned creature takes no action (see takeAction in turn.mjs).
 *
 * What holds a creature is an effect on it: flags.hold = { by, byName, kind: "grab" | "grapple" | "pin", check }.
 * Which feat allows what comes from rule flags on the feats (grappling, pin, crush, trip, throw).
 */
import { SAGA } from "./config.mjs";
import { relay, onRelay } from "./relay.mjs";
import { startFor, EFFECT_DURATIONS } from "./effects.mjs";
import { takeAction } from "./turn.mjs";
import { actionFor } from "./modifiers.mjs";

const ID = "saga-edition";
const G = (key, data) => data ? game.i18n.format(`SAGA.Grapple.${key}`, data) : game.i18n.localize(`SAGA.Grapple.${key}`);
const escape = text => foundry.utils.escapeHTML(String(text ?? ""));
const signed = n => `${n >= 0 ? "+" : "−"}${Math.abs(n)}`;

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** A grapple check's modifier: base attack bonus, the better of Strength and Dexterity, and size. */
export function grappleModifier({ bab = 0, str = 0, dex = 0, size = "medium", bonus = 0 }) {
  return bab + Math.max(str, dex) + (SAGA.grappleSize[size] ?? 0) + bonus;
}

/** Whether a creature of one size may grab or grapple one of another: up to one size category larger. */
export function mayHold(size, theirs) {
  const order = Object.keys(SAGA.grappleSize), a = order.indexOf(size), b = order.indexOf(theirs);
  return (a < 0) || (b < 0) || (b - a <= 1);
}

/** What the attacker may do with a grapple won, by the rule flags their feats give. */
export function grappleOptions(rules, lightWeapons = []) {
  const has = key => rules?.has?.(key) ?? false;
  return [
    { id: "hold" },
    ...(has("pin") ? [{ id: "pin" }] : []), ...(has("pin") && has("crush") ? [{ id: "pinCrush" }] : []),
    ...(has("trip") ? [{ id: "trip" }] : []), ...(has("trip") && has("throw") ? [{ id: "tripThrow" }] : []),
    ...lightWeapons.map(w => ({ id: `weapon:${w.id}`, weapon: w }))
  ];
}

/* -------------------------------------------- */
/*  Who holds whom                              */
/* -------------------------------------------- */

const holdOf = effect => effect.flags?.[ID]?.hold ?? null;
/** The effects by which a creature is held. */
export const holdsOn = actor => (actor?.effects ?? []).filter(e => holdOf(e));
/** The tokens of this scene a creature holds. */
export function heldBy(actor, scene = canvas?.scene) {
  return (scene?.tokens ?? []).filter(t => t.actor && holdsOn(t.actor).some(e => holdOf(e).by === actor.uuid));
}
const tokenOf = actor => actor?.token ?? actor?.getActiveTokens?.()[0]?.document ?? null;
const where = token => ({ scene: token.parent.id, token: token.id });

/** The effect that holds: its statuses, what it takes off attacks, and who holds. */
function holdData(by, kind, check = null) {
  const names = { grab: "grabbedBy", grapple: "grappledBy", pin: "pinnedBy" };
  const data = {
    name: G(names[kind], { name: by.name }), img: "icons/svg/net.svg",
    statuses: (kind === "grab") ? ["grabbed"] : (kind === "pin") ? ["pinned", "flatFooted"] : ["grappled"],
    description: G(`says.${kind}`),
    flags: { [ID]: { hold: { by: by.uuid, byName: by.name, kind, check }, from: by.name, fromActor: by.uuid, applies: "target", rules: [],
      // Held, it fights at -2 unless with a natural or a light weapon.
      modifiers: (kind === "pin") ? [] : [{ target: "attack.all", value: -2, formula: "", type: "", condition: "", group: "", useSkill: "", unless: ["natural", "light"] }] } }
  };
  // A pin lasts until its maker's next turn begins.
  if ( kind === "pin" ) {
    data.duration = { ...EFFECT_DURATIONS.round };
    const combat = game.combat?.started ? game.combat : null, mine = combat?.getCombatantsByActor(by)[0];
    if ( mine ) data.start = startFor(combat, mine);
  }
  return data;
}

const put = (token, data, steps = 0) => relay("applyEffects", { keep: true, tempHp: null, targets: [{ ...where(token), data, steps }] });
const act = (token, flags, name) => relay("applyEffects", { keep: false, tempHp: null, targets: [{ ...where(token), data: { name, flags: { [ID]: flags } }, steps: 0 }] });
const drop = (actor, ids) => ids.length ? relay("endEffects", { actor: actor.uuid, ids }) : null;

/** Let go of a creature, or of everything held. */
export async function release(actor, token = null) {
  for ( const t of (token ? [token] : heldBy(actor)) ) await drop(t.actor, holdsOn(t.actor).filter(e => holdOf(e).by === actor.uuid).map(e => e.id));
}

/* -------------------------------------------- */
/*  The attack                                  */
/* -------------------------------------------- */

/** Whom a grab or grapple is made on: the one creature targeted, of a size that can be held, with nobody else held. */
function aimFor(actor, what) {
  const targets = [...game.user.targets].filter(t => t.actor);
  if ( targets.length !== 1 ) { ui.notifications.warn(G("oneTarget", { what })); return null; }
  const target = targets[0];
  if ( target.actor.system.rules?.has("noGrapple") ) { ui.notifications.warn(game.i18n.format("SAGA.Template.noGrapple", { name: target.name })); return null; }
  if ( !mayHold(actor.system.size, target.actor.system.size) ) { ui.notifications.warn(G("tooLarge", { name: target.name })); return null; }
  const others = heldBy(actor, target.document.parent).filter(t => t.id !== target.id);
  if ( others.length > (actor.system.modifiers?.totals?.["grab.more"] ?? 0) ) { ui.notifications.warn(G("oneAtATime", { name: others[0].name })); return null; }
  return target;
}

/** The unarmed attack a grab or a grapple begins with. Returns whether it hit, or null when it was called off. */
async function holdAttack(actor, target, { penalty = 0, label, free = false }) {
  const { promptCheck } = await import("./rolls.mjs");
  const message = await promptCheck(actor, { mod: actor.system.attack.melee, flavor: label, targets: ["attack.melee"],
    attack: { kind: "melee", group: "", props: ["melee", "unarmed", "grapple"] },
    use: { free, when: ["grapple"], tags: [], resolve: () => ({ fixed: penalty ? [{ value: penalty, label: G("grabPenalty") }] : [], notes: [G("noDamage")], dc: null, outcome: null, gains: null }) } });
  const r = message?.flags?.[ID]?.roll;
  if ( !r ) return null;
  const defense = r.verdict?.defense ?? target.actor.system.defenses.reflex.total;
  return (r.natural !== 1) && ((r.natural === 20) || (r.total >= defense));
}

/** Grab the creature targeted: a standard action, an unarmed attack at -5 that deals no damage. */
export async function grab(actor) {
  const penalty = Math.min(0, SAGA.grabPenalty + (actor.system.modifiers?.totals?.["grab.ease"] ?? 0));
  // Two at once: one action, an attack against each.
  const pair = [...game.user.targets].filter(t => t.actor);
  if ( (pair.length === 2) && actor.system.rules?.has("multiGrab") ) {
    const big = pair.find(t => !mayHold(actor.system.size, t.actor.system.size));
    if ( big ) return ui.notifications.warn(G("tooLarge", { name: big.name }));
    if ( !(await takeAction(actor, "standard", { what: G("grab") })) ) return;
    for ( const t of pair ) {
      t.setTarget(true, { releaseOthers: true });
      if ( await holdAttack(actor, t, { free: true, penalty, label: G("grabAttack", { name: t.name }) }) ) await put(t.document, holdData(actor, "grab"));
    }
    return true;
  }
  const target = aimFor(actor, G("grab"));
  if ( !target ) return;
  // One already held is not grabbed again.
  if ( holdsOn(target.actor).some(e => holdOf(e).by === actor.uuid) ) return ui.notifications.info(G("alreadyHeld", { name: target.name }));
  const hit = await holdAttack(actor, target, { penalty, label: G("grabAttack", { name: target.name }) });
  if ( hit ) await put(target.document, holdData(actor, "grab"));
  return hit;
}

/** A hold taken with no attack of its own (a bite that grabs what it hits). */
export const grabHold = (actor, token) => holdsOn(token.actor).some(e => holdOf(e).by === actor.uuid) ? null : put(token, holdData(actor, "grab"));

/** The light weapons a grappler may strike with on winning the check: those held, light, and not ranged. */
const lightWeapons = actor => (actor.itemTypes?.weapon ?? []).filter(w => w.system.light && !w.system.ranged && (w.system.natural || (w.system.carry === "held")) && w.system.damage);

/** The damage of an unarmed strike or, where greater, of a natural weapon: what a crush or a throw deals. */
export function unarmedFormula(actor) {
  const str = actor.system.abilities?.str?.mod ?? 0, half = actor.system.halfLevel ?? 0;
  const natural = (actor.itemTypes?.weapon ?? []).filter(w => w.system.natural && w.system.damage).map(w => w.system.damage);
  const size = SAGA.unarmedDamage[actor.system.size] ?? "";
  // What its kind crushes for, where that is said, stands for all of it.
  if ( actor.system.grapple?.crush ) return actor.system.grapple.crush;
  const best = natural.sort((a, b) => averageOf(b) - averageOf(a))[0] ?? size;
  return best ? `${best} + ${str + half}` : "";
}
function averageOf(dice) { const m = /(\d+)d(\d+)/.exec(dice); return m ? Number(m[1]) * (Number(m[2]) + 1) / 2 : 0; }

/**
 * Grapple the creature targeted: an unarmed attack that deals no damage, then opposed grapple checks, then what
 * the attacker chose to do with a win. With the creature already held by the attacker, no attack roll is asked:
 * the hold is there.
 * @param {object} [o]
 * @param {boolean} [o.free]   Not an action of its own (a creature's bite that grapples as part of the bite)
 * @param {boolean} [o.held]   The attack that begins it has already hit
 */
export async function grapple(actor, { free = false, held = false, token = null } = {}) {
  const rules = actor.system.rules ?? new Set();
  if ( !free && !rules.has("pin") && !rules.has("trip") ) return ui.notifications.warn(G("needsFeat"));
  const target = token?.object ?? aimFor(actor, G("grapple"));
  if ( !target ) return;
  const options = grappleOptions(rules, lightWeapons(actor));
  const crush = unarmedFormula(actor), already = holdsOn(target.actor).some(e => holdOf(e).by === actor.uuid);
  const mine = actor.system.grapple?.total ?? 0, theirs = target.actor.system.grapple?.total ?? 0;
  const label = o => o.weapon ? G("option.weapon", { name: o.weapon.name, damage: o.weapon.system.damage }) : G(`option.${o.id}`);
  const picked = await foundry.applications.api.DialogV2.prompt({
    window: { title: G("title", { name: target.name }), icon: "fa-solid fa-hand-fist" }, classes: ["saga", "saga-roll-window"], position: { width: 440 }, rejectClose: false,
    content: `<div class="saga-roll-dialog">
      <p class="headline"><span>${escape(G("check"))}</span><strong>${signed(mine)}</strong></p>
      <p class="hint">${escape(G("versus", { name: target.name, bonus: signed(theirs) }))}</p>
      <div class="cover-line"><span class="who">${escape(G("onWin"))}</span><select name="option">${options.map(o => `<option value="${escape(o.id)}">${escape(label(o))}</option>`).join("")}</select></div>
      <div class="cover-line"><span class="who">${escape(G("damage"))}</span><input type="text" name="damage" value="${escape(crush)}" data-tooltip="${escape(G("damageTip"))}"></div>
      <div class="cover-line"><span class="who">${escape(G("situational"))}</span><input type="number" name="other" value="0" step="1"></div>
    </div>`,
    ok: { label: G(already || held ? "rollCheck" : "attackFirst"), callback: (event, button) => new foundry.applications.ux.FormDataExtended(button.form).object } });
  if ( !picked ) return;
  // (One pinned already may be held on to at less of the turn, where something says so.)
  const pinned = holdsOn(target.actor).some(e => (holdOf(e).by === actor.uuid) && (holdOf(e).kind === "pin"));
  const cost = pinned ? actionFor(actor.system.modifiers?.reminders, "grapple", "standard") : { kind: "standard", times: 1 };
  if ( !free && !(await takeAction(actor, cost.kind, { times: cost.times, what: G("grapple") })) ) return;
  // The attack that begins it, unless the creature is in hand already.
  if ( !already && !held ) {
    const hit = await holdAttack(actor, target, { label: G("grappleAttack", { name: target.name }) });
    if ( !hit ) return hit;
  }
  const a = await new foundry.dice.Roll("1d20 + @mod", { mod: mine + (Number(picked.other) || 0) }).evaluate();
  const option = options.find(o => o.id === picked.option) ?? options[0];
  // Pin and Trip are not both used in one round: said, not refused.
  const kind = ["pin", "pinCrush"].includes(option.id) ? "pin" : ["trip", "tripThrow"].includes(option.id) ? "trip" : "";
  const round = game.combat?.started ? `${game.combat.id}.${game.combat.round}` : "", last = actor.getFlag(ID, "grappleUsed");
  const both = kind && round && (last?.round === round) && last.kind && (last.kind !== kind);
  if ( kind && round ) await actor.setFlag(ID, "grappleUsed", { round, kind });
  // The defender's check is its own: a card it may spend a Force Point on or reroll, and the outcome follows it.
  const ask = { attacker: actor.uuid, target: where(target.document), attack: a.total, option: option.id, weapon: option.weapon?.id ?? "", damage: picked.damage ?? "", settled: null };
  const asked = await foundry.documents.ChatMessage.implementation.create({
    speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), rolls: [a],
    flavor: escape(G("checkFlavor", { name: target.name })),
    content: `<div class="saga-effect-card"><p>${escape(G("rolled", { mine: a.total, name: target.name }))}</p>${both ? `<p>${escape(G("pinAndTrip"))}</p>` : ""}
      <p><button type="button" data-saga-grapple-resist>${escape(G("resistButton", { name: target.name }))}</button></p></div>`,
    flags: { [ID]: { grappleAsk: ask } } });
  // Whoever runs the defender here rolls at once; a player's creature is asked by the button.
  const player = game.users.find(u => u.active && !u.isGM && target.actor.testUserPermission(u, "OWNER"));
  if ( target.actor.isOwner && !(player && (player !== game.user)) ) await resist(asked, { fast: true });
  return true;
}

/** The defender's grapple check, made from the request: a roll card of its own, and the grapple settled by it. */
async function resist(message, { fast = false } = {}) {
  const ask = message.flags?.[ID]?.grappleAsk, doc = ask ? game.scenes.get(ask.target.scene)?.tokens.get(ask.target.token) : null, actor = doc?.actor;
  if ( !actor ) return;
  if ( !actor.isOwner ) return ui.notifications.warn("SAGA.Roll.notYours", { localize: true });
  if ( game.messages.contents.some(m => m.flags?.[ID]?.grappleAnswer === message.id) ) return ui.notifications.info(G("answered"));
  const { promptCheck } = await import("./rolls.mjs");
  const card = await promptCheck(actor, { mod: actor.system.grapple?.total ?? 0, flavor: G("resistFlavor", { name: fromUuidSync(ask.attacker)?.name ?? "" }), targets: ["grapple"], fast,
    use: { free: true, when: ["grapple"], tags: ["grapple"], resolve: () => ({ fixed: [], notes: [G("toBeat", { n: ask.attack })], dc: null, outcome: null, gains: null }) } });
  if ( !card ) return;
  await card.update({ [`flags.${ID}.grappleAnswer`]: message.id });
  return relay("settleGrapple", { ask: message.id, total: card.flags?.[ID]?.roll?.total ?? 0 });
}

/**
 * Settle a grapple by the defender's check: the attacker's standing (it wins ties), it holds and does what was chosen.
 * Worked out again when that check changes (a Force Point, a reroll): what the earlier outcome put on the creature
 * goes first. Damage dealt is not given back. Run by the GM's client.
 */
export async function settleGrapple(askId, total) {
  const message = game.messages.get(askId), ask = message?.flags?.[ID]?.grappleAsk;
  const actor = ask ? fromUuidSync(ask.attacker) : null, doc = ask ? game.scenes.get(ask.target.scene)?.tokens.get(ask.target.token) : null, target = { actor: doc?.actor, name: doc?.name, document: doc };
  if ( !actor || !doc?.actor ) return;
  const won = ask.attack >= total;
  if ( ask.settled === won ) return;
  if ( ask.settled === true ) {
    await drop(doc.actor, holdsOn(doc.actor).filter(e => holdOf(e).by === actor.uuid).map(e => e.id));
    if ( ["trip", "tripThrow"].includes(ask.option) && doc.actor.statuses?.has("prone") ) await doc.actor.toggleStatusEffect("prone", { active: false });
  }
  const option = grappleOptions(actor.system.rules ?? new Set(), lightWeapons(actor)).find(o => o.id === ask.option) ?? (ask.option.startsWith("weapon:") ? null : { id: ask.option }) ?? { id: "hold" };
  const picked = { damage: ask.damage }, a = { total: ask.attack };
  const lines = [G(won ? "won" : "lost", { name: doc.name, mine: ask.attack, theirs: total }), ...((ask.settled !== null) ? [G("again")] : [])];
  if ( won ) {
    // What held it before gives way to the grapple (and a trip or a throw leaves it held by nothing).
    const lets = ["trip", "tripThrow"].includes(option.id);
    await drop(target.actor, holdsOn(target.actor).filter(e => holdOf(e).by === actor.uuid).map(e => e.id));
    if ( !lets ) await put(doc, holdData(actor, "grapple", a.total));
    const dealt = async formula => { const roll = await new foundry.dice.Roll(formula).evaluate(); await act(doc, { harm: Math.max(1, roll.total), fromActor: actor.uuid }, G("harm")); lines.push(G("deals", { formula, total: roll.total })); return roll; };
    const rolls = [];
    if ( ["pin", "pinCrush"].includes(option.id) ) { await put(doc, holdData(actor, "pin", a.total)); lines.push(G("pinned", { name: doc.name })); }
    if ( (option.id === "pinCrush") && foundry.dice.Roll.validate(picked.damage || "") ) rolls.push(await dealt(picked.damage));
    // What else a win does, for one who knows how.
    const has = key => actor.system.modifiers?.totals?.[key] ?? 0;
    if ( has("grapple.theirStr") ) { const n = Math.max(1, target.actor.system.abilities?.str?.mod ?? 0); await act(doc, { harm: n, fromActor: actor.uuid }, G("harm")); lines.push(G("deals", { formula: String(n), total: n })); }
    if ( (option.id === "pinCrush") && has("grapple.crushSteps") ) {
      const n = Math.abs(has("grapple.crushSteps"));
      await relay("applyEffects", { keep: false, tempHp: null, targets: [{ ...where(doc), data: { name: G("harm"), flags: { [ID]: {} } }, steps: -n }] });
      lines.push(G("crushedDown", { name: doc.name, n }));
    }
    if ( lets ) { await act(doc, { prone: true, fromActor: actor.uuid }, G("tripped")); lines.push(G(option.id === "tripThrow" ? "thrown" : "tripped", { name: doc.name })); }
    if ( (option.id === "tripThrow") && foundry.dice.Roll.validate(picked.damage || "") ) rolls.push(await dealt(picked.damage));
    if ( option.weapon ) rolls.push(await dealt(`${option.weapon.system.damage} + ${(actor.system.abilities?.str?.mod ?? 0) + (actor.system.halfLevel ?? 0)}`));
    if ( option.id === "hold" ) lines.push(G("grappled", { name: doc.name }));
    a._extra = rolls;
  }
  await message.update({ [`flags.${ID}.grappleAsk.settled`]: won });
  await foundry.documents.ChatMessage.implementation.create({
    speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), rolls: [...(a._extra ?? [])],
    flavor: escape(G("checkFlavor", { name: doc.name })), content: `<div class="saga-effect-card">${lines.map(l => `<p>${escape(l)}</p>`).join("")}</div>` });
  return won;
}

/** Break the grabs on a creature: a standard action that clears one grabber for each of its levels. */
export async function breakGrab(actor) {
  const grabs = holdsOn(actor).filter(e => holdOf(e).kind === "grab");
  if ( !grabs.length ) return ui.notifications.info(G("notGrabbed", { name: actor.name }));
  if ( !(await takeAction(actor, "standard", { what: G("breakGrab") })) ) return;
  const cleared = grabs.slice(0, Math.max(1, actor.system.level ?? 1));
  await drop(actor, cleared.map(e => e.id));
  return foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }),
    content: `<p>${escape(G("broke", { name: actor.name, who: cleared.map(e => holdOf(e).byName).join(", ") }))}</p>` });
}

/** The DC to slip out of the grapple a creature is in: the highest check among those grappling it. */
export const escapeDc = actor => Math.max(0, ...holdsOn(actor).filter(e => holdOf(e).kind !== "grab").map(e => holdOf(e).check ?? 0));

/** A creature has slipped free: every grapple and pin on it ends. */
export async function slipFree(actor) {
  return drop(actor, holdsOn(actor).filter(e => holdOf(e).kind !== "grab").map(e => e.id));
}

/** What the sheet shows of grabbing and grappling for a creature. */
export function grappleContext(actor) {
  const rules = actor.system.rules ?? new Set(), held = holdsOn(actor);
  return {
    total: signed(actor.system.grapple?.total ?? 0), mayGrapple: rules.has("pin") || rules.has("trip"),
    grabbed: held.some(e => holdOf(e).kind === "grab"), grappled: held.some(e => holdOf(e).kind !== "grab"),
    holding: heldBy(actor).map(t => ({ scene: t.parent.id, token: t.id, name: t.name }))
  };
}

export function registerGrapple() {
  onRelay("settleGrapple", ({ ask, total }) => settleGrapple(ask, total));
  Hooks.on("renderChatMessageHTML", (message, html) => {
    for ( const button of html.querySelectorAll("[data-saga-grapple-resist]") ) {
      const ask = message.flags?.[ID]?.grappleAsk;
      if ( (ask?.settled !== null) && (ask?.settled !== undefined) ) { button.disabled = true; continue; }
      button.addEventListener("click", () => resist(message));
    }
  });
  // The defender's check changed after it was made: the grapple is worked out again.
  Hooks.on("updateChatMessage", (message, changed) => {
    const ask = message.flags?.[ID]?.grappleAnswer, total = foundry.utils.getProperty(changed, `flags.${ID}.roll.total`);
    if ( ask && (total !== undefined) && game.users.activeGM?.isSelf ) settleGrapple(ask, total);
  });
  // A holder that moves carries what it holds along with it (pushed: no cost, nothing provoked).
  Hooks.on("moveToken", (token, movement, options) => {
    if ( !game.users.activeGM?.isSelf || options?.sagaPushed || !token.actor || !movement?.origin || !movement?.destination ) return;
    const dx = movement.destination.x - movement.origin.x, dy = movement.destination.y - movement.origin.y;
    if ( !dx && !dy ) return;
    for ( const t of heldBy(token.actor, token.parent) ) t.update({ x: t.x + dx, y: t.y + dy, action: "displace" }, { sagaPushed: true, animate: true });
  });
  // Held, a creature does not move itself: whoever holds it lets go first, or it breaks free.
  Hooks.on("preUpdateToken", (token, changed) => {
    if ( game.user.isGM || !(("x" in changed) || ("y" in changed)) ) return;
    if ( holdsOn(token.actor).length ) { ui.notifications.warn(G("cannotMove", { name: token.name })); return false; }
  });
  // Whoever held a creature is gone, or cannot hold any longer: the hold goes with them.
  Hooks.on("deleteToken", token => { if ( game.users.activeGM?.isSelf && token.actor ) for ( const t of heldBy(token.actor, token.parent) ) drop(t.actor, holdsOn(t.actor).filter(e => holdOf(e).by === token.actor.uuid).map(e => e.id)); });
}
