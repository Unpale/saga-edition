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
import { actionFor, rollModifiers } from "./modifiers.mjs";
import { bareDamage } from "./unarmed.mjs";
import { tokenIn } from "./standing.mjs";
import { spaceOf } from "./cover.mjs";
import { reachOf, squaresApart } from "./threat.mjs";
import { standing } from "./verdict.mjs";
import { turnKey } from "./attacks.mjs";

const ID = "saga-edition";
const G = (key, data) => data ? game.i18n.format(`SAGA.Grapple.${key}`, data) : game.i18n.localize(`SAGA.Grapple.${key}`);
const escape = text => foundry.utils.escapeHTML(String(text ?? ""));
const signed = n => `${n >= 0 ? "+" : "−"}${Math.abs(n)}`;
/** A card that carries dice is posted as its user's own rolls are (blind, private) just now. */
const rolledAs = () => ({ messageMode: game.settings.get("core", "messageMode") });

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** A grapple check's modifier: base attack bonus, the better of Strength and Dexterity, and size. */
export function grappleModifier({ bab = 0, str = 0, dex = 0, size = "medium", bonus = 0 }) {
  return bab + Math.max(str, dex) + (SAGA.grappleSize[size] ?? 0) + bonus;
}

/**
 * What a creature has for grapple attacks (its lines for melee attacks that ask for a grapple) counts on every grapple check
 * as well: the opposed check, breaking a grab, a pull, a shove. As lines for a card: [{ value, label }], none when there is nothing.
 */
export function grappleLines(reminders) {
  const mine = [...(reminders ?? [])].filter(r => (r.target === "attack.melee") && [...(r.when ?? [])].includes("grapple"));
  const bonus = mine.length ? rollModifiers(mine, ["attack.melee"], "", { when: ["grapple", "melee", "unarmed"] }).bonus : 0;
  return bonus ? [{ value: bonus, label: [...new Set(mine.map(r => r.source))].join(", ") }] : [];
}
const grappleBonus = actor => grappleLines(actor?.system?.modifiers?.reminders).reduce((n, l) => n + l.value, 0);

/** Whether a creature of one size may grab or grapple one of another: up to one size category larger. */
export function mayHold(size, theirs, more = 0) {
  const order = Object.keys(SAGA.grappleSize), a = order.indexOf(size), b = order.indexOf(theirs);
  return (a < 0) || (b < 0) || (b - a <= 1 + more);
}
/** Sizes larger something of a creature's makes it for whom it may hold. */
const holdsLarger = actor => actor.system.modifiers?.totals?.["grab.size"] ?? 0;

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
export function heldBy(actor, scene = tokenIn(actor)?.parent ?? canvas?.scene) {
  return (scene?.tokens ?? []).filter(t => t.actor && holdsOn(t.actor).some(e => holdOf(e).by === actor.uuid));
}
const tokenOf = actor => tokenIn(actor);
const where = token => ({ scene: token.parent.id, token: token.id });

/** The effect that holds: its statuses, what it takes off attacks, and who holds. */
function holdData(by, kind, check = null) {
  const has = key => by.system?.modifiers?.totals?.[key] ?? 0;
  const names = { grab: "grabbedBy", grapple: "grappledBy", pin: "pinnedBy" };
  const data = {
    name: G(names[kind], { name: by.name }), img: "icons/svg/net.svg",
    statuses: (kind === "grab") ? ["grabbed"] : (kind === "pin") ? ["pinned", "flatFooted"] : ["grappled"],
    description: G(`says.${kind}`),
    // Breaking a grab: a full-round action (Strong Grab), and an opposed grapple check to do it (Stava Expertise).
    flags: { [ID]: { hold: { by: by.uuid, byName: by.name, kind, check, breakAction: has("grab.strong") ? "fullRound" : "standard", opposed: has("grab.opposed") > 0 }, from: by.name, fromActor: by.uuid, applies: "target", rules: [],
      // Held, it fights at -2 unless with a natural or a light weapon.
      modifiers: (kind === "pin") ? [] : [{ target: "attack.all", value: -2, formula: "", type: "", condition: "", group: "", useSkill: "", unless: ["natural", "light"] }] } }
  };
  // A pin lasts until its maker's next turn begins (or until it is taken off, where the holder's gear says so).
  if ( (kind === "pin") && !has("pin.lasts") ) {
    data.duration = { ...EFFECT_DURATIONS.round };
    const combat = game.combat?.started ? game.combat : null, mine = combat?.getCombatantsByActor(by)[0];
    if ( mine ) data.start = startFor(combat, mine);
  }
  return data;
}

const put = (token, data, steps = 0) => relay("applyEffects", { keep: true, tempHp: null, targets: [{ ...where(token), data, steps }] });
/** A hold put on a creature, and told: to the holder ("holds", "pins") and to the one held ("heldBy"). */
async function holdOn(by, token, kind, check = null, via = null) {
  await put(token, { ...holdData(by, kind, check), ...(via?.uuid ? { origin: via.uuid } : {}) });
  const { tell } = await import("./triggers.mjs"), tags = [kind, ...(via ? [via.name] : [])];
  await tell(by, token.actor, [kind === "pin" ? "pins" : "holds"], { tags });
  if ( kind !== "pin" ) await tell(token.actor, by, ["heldBy"], { tags });
}
/** Those a creature is in a hold with: whom it holds, and (with "both") those who hold it. */
export function partners(actor, scene, both = false) {
  const held = heldBy(actor, scene).map(t => t.actor);
  const holders = both ? holdsOn(actor).map(e => fromUuidSync(holdOf(e).by)).filter(Boolean) : [];
  return [...new Set([...held, ...holders])].filter(a => a !== actor);
}
const act = (token, flags, name) => relay("applyEffects", { keep: false, tempHp: null, targets: [{ ...where(token), data: { name, flags: { [ID]: flags } }, steps: 0 }] });
const drop = (actor, ids) => ids.length ? relay("endEffects", { actor: actor.uuid, ids }) : null;

/** The holds on a creature that end because it is out of the reach of whoever has it. (Held from farther off to begin with, by a net: not by reach.) */
export function endOutOfReach(token, was, to = token) {
  // (As it is told of a move, the token still says where it stood.)
  const grid = token.parent.grid.size, now = { ...spaceOf(token), x: to.x ?? token.x, y: to.y ?? token.y }, before = { ...now, x: was.x, y: was.y };
  const gone = holdsOn(token.actor).filter(e => {
    const by = [...token.parent.tokens].find(t => t.actor?.uuid === holdOf(e).by);
    if ( !by ) return false;
    const far = Math.max(1, reachOf(by.actor)), from = spaceOf(by);
    return (squaresApart(from, now, grid) > far) && (squaresApart(from, before, grid) <= far);
  });
  return drop(token.actor, gone.map(e => e.id));
}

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
  return canTake(actor, targets[0].document) ? targets[0] : null;
}
/** Whether a creature can take hold of this one (a token's document): why not is said. */
function canTake(actor, target) {
  if ( target.actor.system.rules?.has("noGrapple") ) { ui.notifications.warn(game.i18n.format("SAGA.Template.noGrapple", { name: target.name })); return false; }
  if ( !mayHold(actor.system.size, target.actor.system.size, holdsLarger(actor)) ) { ui.notifications.warn(G("tooLarge", { name: target.name })); return false; }
  const others = heldBy(actor, target.parent).filter(t => t.id !== target.id);
  if ( others.length > (actor.system.modifiers?.totals?.["grab.more"] ?? 0) ) { ui.notifications.warn(G("oneAtATime", { name: others[0].name })); return false; }
  return true;
}
/** An attack of the attack window with Grab ticked that hit: whom it takes hold of, for as long as its turn lasts. (One begun as a grab or a grapple brings its hold by itself.) */
export function grabsWho(r) {
  if ( !r?.when?.includes("grapple") || (r.tags ?? []).includes("hold") || (r.verdict?.kind !== "attack") || !r.verdict.target || r.grabbed || !standing(r).good ) return null;
  const by = fromUuidSync(r.actor ?? ""), them = fromUuidSync(r.verdict.target), token = them?.effects ? tokenOf(them) : null;
  return (by?.isOwner && token && (turnKey(by) === (r.turn ?? "")) && !holdsOn(them).some(e => holdOf(e).by === by.uuid)) ? { by, token } : null;
}

/** The Escape Bonds DC of a hold begun with this weapon, where its own hold says one. */
const holdDcOf = weapon => (weapon?.system?.effects ?? []).find(e => e.holds && e.holdDc)?.holdDc || null;

/** A weapon in hand made for beginning a hold of this kind ("grab" or "grapple"). */
export const holdWeapon = (actor, kind) => (actor.itemTypes?.weapon ?? []).find(w => (w.system.carry === "held") && ["either", "always", kind].includes(w.system.grabsWith));

/** The attack a grab or a grapple begins with: unarmed, or the weapon's. Returns whether it hit, or null when it was called off. */
async function holdAttack(actor, target, { penalty = 0, label, free = false, weapon = null }) {
  const { promptCheck, weaponNumbers, rollContext } = await import("./rolls.mjs");
  const w = weapon ? weaponNumbers(actor, weapon, rollContext(actor)) : null;
  const message = await promptCheck(actor, { mod: w ? (w.fixed ? w.attack : actor.system.attack[w.kind] + w.attackAdjust) : actor.system.attack.melee, flavor: w ? `${label} (${weapon.name})` : label, targets: [`attack.${w?.kind ?? "melee"}`],
    attack: w ? { kind: w.kind, group: w.group, item: weapon, critRange: w.critRange, props: [...(w.props ?? []), "grapple"], names: w.names, shown: w.attack } : { kind: "melee", group: "", props: ["melee", "unarmed", "grapple"] },
    use: { free, when: ["grapple"], tags: ["hold"], resolve: () => ({ fixed: penalty ? [{ value: penalty, label: G("grabPenalty") }] : [], notes: [G("noDamage")], dc: null, outcome: null, gains: null }) } });
  const r = message?.flags?.[ID]?.roll;
  if ( !r ) return null;
  const defense = r.verdict?.defense ?? target.actor.system.defenses.reflex.total;
  const hit = (r.natural !== 1) && ((r.natural === 20) || (r.total >= defense));
  // Latched on: so much more on later grapple checks against this one (Lockbite).
  const latch = actor.system.modifiers?.totals?.["grapple.latched"] ?? 0;
  if ( hit && latch && !target.actor.effects.some(e => e.flags?.[ID]?.latchedBy === actor.uuid) ) await put(target.document, { name: G("latched", { name: actor.name }), img: "icons/svg/net.svg", duration: { ...EFFECT_DURATIONS.encounter }, flags: { [ID]: { latchedBy: actor.uuid, modifiers: [], rules: [] } } });
  return hit;
}

/** Grab the creature targeted: a standard action, an unarmed attack at -5 that deals no damage. */
export async function grab(actor, { weapon = null, free = false } = {}) {
  const penalty = Math.min(0, SAGA.grabPenalty + (actor.system.modifiers?.totals?.["grab.ease"] ?? 0));
  // Two at once: one action, an attack against each.
  const pair = [...game.user.targets].filter(t => t.actor);
  if ( (pair.length === 2) && actor.system.rules?.has("multiGrab") ) {
    const big = pair.find(t => !mayHold(actor.system.size, t.actor.system.size, holdsLarger(actor)));
    if ( big ) return ui.notifications.warn(G("tooLarge", { name: big.name }));
    if ( !(await takeAction(actor, "standard", { what: G("grab") })) ) return;
    const caught = [];
    for ( const t of pair ) {
      t.setTarget(true, { releaseOthers: true });
      if ( await holdAttack(actor, t, { free: true, penalty, weapon: holdWeapon(actor, "grab"), label: G("grabAttack", { name: t.name }) }) ) { await holdOn(actor, t.document, "grab"); caught.push(t); }
    }
    // Both caught: told as two at once (Knock Heads).
    if ( caught.length === 2 ) { const { tell } = await import("./triggers.mjs"); for ( const t of caught ) await tell(actor, t.actor, ["grabsTwo"], { tags: ["grab"] }); }
    return true;
  }
  const target = aimFor(actor, G("grab"));
  if ( !target ) return;
  // One already held is not grabbed again.
  if ( holdsOn(target.actor).some(e => holdOf(e).by === actor.uuid) ) return ui.notifications.info(G("alreadyHeld", { name: target.name }));
  const via = weapon ?? holdWeapon(actor, "grab");
  const hit = await holdAttack(actor, target, { free, penalty, weapon: via, label: G("grabAttack", { name: target.name }) });
  // (A net or a whip's coil is slipped at its own DC.)
  if ( hit ) await holdOn(actor, target.document, "grab", holdDcOf(via), via);
  return hit;
}

/** A hold taken with no attack of its own (a bite that grabs what it hits). */
export const grabHold = (actor, token) => holdsOn(token.actor).some(e => holdOf(e).by === actor.uuid) ? null : holdOn(actor, token, "grab");

/** Those a creature holds by means of one weapon: tokens of the scene its own stands on. */
export const heldWith = (actor, weapon) => heldBy(actor, (actor.token ?? actor.getActiveTokens?.(false, true)?.[0])?.parent ?? globalThis.canvas?.scene).filter(t => holdsOn(t.actor).some(e => (holdOf(e).by === actor.uuid) && (e.origin === weapon.uuid)));
/** A second attack roll that a hold takes, with the weapon that has just hit and at its normal bonus: whether it hit; null, called off. */
export function holdAgain(actor, token, weapon, label) {
  const target = token?.object;
  if ( !target ) return null;
  target.setTarget(true, { releaseOthers: true });
  return holdAttack(actor, target, { free: true, label, weapon });
}

/** The light weapons a grappler may strike with on winning the check: those held, light, and not ranged. */
const lightWeapons = actor => (actor.itemTypes?.weapon ?? []).filter(w => w.system.light && !w.system.ranged && (w.system.natural || (w.system.carry === "held")) && w.system.damage);

/** The damage of an unarmed strike or, where greater, of a natural weapon: what a crush or a throw deals. */
export function unarmedFormula(actor) {
  const str = actor.system.abilities?.str?.mod ?? 0, half = actor.system.halfLevel ?? 0;
  const natural = (actor.itemTypes?.weapon ?? []).filter(w => w.system.natural && w.system.damage).map(w => w.system.damage);
  const size = bareDamage(actor);
  // What its kind crushes for, where that is said, stands for all of it.
  if ( actor.system.grapple?.crush ) return actor.system.grapple.crush;
  const best = [...natural, ...(size ? [size] : [])].sort((a, b) => averageOf(b) - averageOf(a))[0] ?? "";
  return best ? `${best} + ${str + half}` : "";
}
function averageOf(dice) { const m = /(\d+)d(\d+)/.exec(dice); return m ? Number(m[1]) * (Number(m[2]) + 1) / 2 : (Number(dice) || 0); }

/**
 * Grapple the creature targeted: an unarmed attack that deals no damage, then opposed grapple checks, then what
 * the attacker chose to do with a win. With the creature already held by the attacker, no attack roll is asked:
 * the hold is there.
 * @param {object} [o]
 * @param {boolean} [o.free]   Not an action of its own (a creature's bite that grapples as part of the bite)
 * @param {boolean} [o.held]   The attack that begins it has already hit
 */
export async function grapple(actor, { free = false, held = false, token = null, option: forced = "", bonus = 0 } = {}) {
  const rules = actor.system.rules ?? new Set();
  if ( !free && !rules.has("pin") && !rules.has("trip") ) return ui.notifications.warn(G("needsFeat"));
  const target = token?.object ?? aimFor(actor, G("grapple"));
  if ( !target ) return;
  // (A trip given by something else is a trip whatever feats there are.)
  const options = forced ? [{ id: forced }] : grappleOptions(rules, lightWeapons(actor));
  const crush = unarmedFormula(actor), already = holdsOn(target.actor).some(e => holdOf(e).by === actor.uuid);
  // With a wan-shen in hand, Pin and Trip go by its attack bonus (Wan-Shen Kata).
  const { weaponNumbers, rollContext, promptCheck } = await import("./rolls.mjs");
  const staff = rules.has("wanShenGrapple") ? (actor.itemTypes?.weapon ?? []).find(w => (w.system.carry === "held") && /wan-?shen/i.test(w.name)) : null;
  const staffBonus = staff ? weaponNumbers(actor, staff, rollContext(actor)).attack : null;
  const plain = actor.system.grapple?.total ?? 0, theirs = (target.actor.system.grapple?.total ?? 0) + grappleBonus(target.actor);
  // Latched on already: so much more against it.
  const latched = target.actor.effects.some(e => e.flags?.[ID]?.latchedBy === actor.uuid) ? (actor.system.modifiers?.totals?.["grapple.latched"] ?? 0) : 0;
  const mine = plain + latched + bonus + grappleBonus(actor);
  const label = o => o.weapon ? G("option.weapon", { name: o.weapon.name, damage: o.weapon.system.damage }) : G(`option.${o.id}`);
  const picked = forced ? { option: forced, damage: crush } : await foundry.applications.api.DialogV2.prompt({
    window: { title: G("title", { name: target.name }), icon: "fa-solid fa-hand-fist" }, classes: ["saga", "saga-roll-window"], position: { width: 440 }, rejectClose: false,
    content: `<div class="saga-roll-dialog">
      <p class="headline"><span>${escape(G("check"))}</span><strong>${signed(mine)}</strong></p>
      <p class="hint">${escape(G("versus", { name: target.name, bonus: signed(theirs) }))}</p>
      <div class="cover-line"><span class="who">${escape(G("onWin"))}</span><select name="option">${options.map(o => `<option value="${escape(o.id)}">${escape(label(o))}</option>`).join("")}</select></div>
      <div class="cover-line" data-harm><span class="who">${escape(G("damage"))}</span><input type="text" name="damage" value="${escape(crush)}" data-tooltip="${escape(G("damageTip"))}"></div>
    </div>`,
    render: (event, dialog) => { const el = dialog.element ?? dialog, pick = el.querySelector("[name=option]"), show = () => { el.querySelector("[data-harm]").hidden = !["pinCrush", "tripThrow"].includes(pick.value); }; pick.addEventListener("change", show); show(); },
    ok: { label: G(already || held ? "rollCheck" : "attackFirst"), callback: (event, button) => new foundry.applications.ux.FormDataExtended(button.form).object } });
  if ( !picked ) return;
  // (One pinned already may be held on to at less of the turn, where something says so.)
  const pinned = holdsOn(target.actor).some(e => (holdOf(e).by === actor.uuid) && (holdOf(e).kind === "pin"));
  const cost = pinned ? actionFor(actor.system.modifiers?.reminders, "grapple", "standard") : { kind: "standard", times: 1 };
  // The attack that begins it, unless the creature is in hand already. (That attack is the action: it is taken as the attack is rolled.)
  if ( (already || held) && !free && !(await takeAction(actor, cost.kind, { times: cost.times, what: G("grapple") })) ) return;
  if ( !already && !held ) {
    const hit = await holdAttack(actor, target, { free, label: G("grappleAttack", { name: target.name }), weapon: holdWeapon(actor, "grapple") });
    if ( !hit ) return hit;
  }
  const option = options.find(o => o.id === picked.option) ?? options[0];
  const asStaff = (staffBonus !== null) && ["pin", "pinCrush", "trip", "tripThrow"].includes(option.id);
  const startsAt = asStaff ? staffBonus + latched + bonus : mine;
  // Pin and Trip are not both used in one round: said, not refused.
  const kind = ["pin", "pinCrush"].includes(option.id) ? "pin" : ["trip", "tripThrow"].includes(option.id) ? "trip" : "";
  const round = game.combat?.started ? `${game.combat.id}.${game.combat.round}` : "", last = actor.getFlag(ID, "grappleUsed");
  const both = kind && round && (last?.round === round) && last.kind && (last.kind !== kind);
  if ( kind && round ) await actor.setFlag(ID, "grappleUsed", { round, kind });
  // The defender's check is its own: a card it may spend a Force Point on or reroll, and the outcome follows it.
  // The attacker's check: a card of its own, so a Force Point, a reroll or a bonus for the moment counts.
  const fixed = [...(latched ? [{ value: latched, label: G("latchedBonus") }] : []), ...(bonus ? [{ value: bonus, label: G("given") }] : []), ...grappleLines(actor.system.modifiers?.reminders)];
  const card = await promptCheck(actor, { mod: asStaff ? staffBonus : plain, flavor: G("checkFlavor", { name: target.name }) + (asStaff ? ` (${staff.name})` : ""), targets: ["grapple"], fast: !!forced,
    use: { free: true, when: ["grapple"], tags: ["grapple", ...(kind ? [kind] : [])], resolve: () => ({ fixed, notes: both ? [G("pinAndTrip")] : [], dc: null, outcome: null, gains: null }) } });
  if ( !card ) return;
  const a = { total: card.flags?.[ID]?.roll?.total ?? startsAt };
  const ask = { attacker: actor.uuid, target: where(target.document), attack: a.total, defense: null, option: option.id, weapon: option.weapon?.id ?? "", damage: picked.damage ?? "", settled: null, attackCard: card.id };
  const asked = await foundry.documents.ChatMessage.implementation.create({
    speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }),
    content: `<div class="saga-effect-card"><p>${escape(G("rolled", { mine: a.total, name: target.name }))}</p>
      <p><button type="button" data-saga-grapple-resist>${escape(G("resistButton", { name: target.name }))}</button></p></div>`,
    flags: { [ID]: { grappleAsk: ask } } });
  if ( card.canUserModify(game.user, "update") ) await card.update({ [`flags.${ID}.grappleAttack`]: asked.id });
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
  // Steadier against being tripped (Sluissi).
  const steady = ["trip", "tripThrow"].includes(ask.option) ? (actor.system.modifiers?.totals?.["grapple.versusTrip"] ?? 0) : 0;
  const card = await promptCheck(actor, { mod: actor.system.grapple?.total ?? 0, flavor: G("resistFlavor", { name: fromUuidSync(ask.attacker)?.name ?? "" }), targets: ["grapple"], fast,
    use: { free: true, when: ["grapple"], tags: ["grapple", "resist"], resolve: () => ({ fixed: [...(steady ? [{ value: steady, label: G("versusTrip") }] : []), ...grappleLines(actor.system.modifiers?.reminders)], notes: [G("toBeat", { n: ask.attack })], dc: null, outcome: null, gains: null }) } });
  if ( !card ) return;
  await card.update({ [`flags.${ID}.grappleAnswer`]: message.id });
  return relay("settleGrapple", { ask: message.id, defense: card.flags?.[ID]?.roll?.total ?? 0 });
}

/**
 * Settle a grapple by the defender's check: the attacker's standing (it wins ties), it holds and does what was chosen.
 * Worked out again when that check changes (a Force Point, a reroll): what the earlier outcome put on the creature
 * goes first. Damage dealt is not given back. Run by the GM's client.
 */
export async function settleGrapple(askId, { attack = null, defense = null } = {}) {
  const message = game.messages.get(askId), was = message?.flags?.[ID]?.grappleAsk;
  if ( !was ) return;
  // Either side's check may have changed since: what is known now is kept on the request.
  const ask = { ...was, ...((attack !== null) ? { attack } : {}), ...((defense !== null) ? { defense } : {}) };
  if ( (attack !== null) || (defense !== null) ) await message.update({ [`flags.${ID}.grappleAsk.attack`]: ask.attack, [`flags.${ID}.grappleAsk.defense`]: ask.defense });
  if ( ask.defense === null ) return;
  const total = ask.defense;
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
    if ( !lets ) await holdOn(actor, doc, "grapple", a.total);
    // (Damage dealt in a grapple is damage its maker dealt: whatever of theirs waits on that is told, with the one held still held or not.)
    const dealt = async formula => { const roll = await new foundry.dice.Roll(formula).evaluate(), was = doc.actor.system.hp?.value ?? 0; await act(doc, { harm: Math.max(1, roll.total), fromActor: actor.uuid }, G("harm")); lines.push(G("deals", { formula, total: roll.total }));
      const lost = was - (doc.actor.system.hp?.value ?? 0), { tell } = await import("./triggers.mjs");
      if ( lost > 0 ) await tell(actor, doc.actor, ["damage"], { when: ["grapple", ...(holdsOn(doc.actor).some(e => (holdOf(e).by === actor.uuid) && (holdOf(e).kind !== "grab")) ? ["targetGrappled"] : [])], tags: ["grapple"], damage: lost });
      return roll; };
    const rolls = [];
    if ( ["pin", "pinCrush"].includes(option.id) ) { await holdOn(actor, doc, "pin", a.total); lines.push(G("pinned", { name: doc.name })); }
    if ( (option.id === "pinCrush") && foundry.dice.Roll.validate(picked.damage || "") ) rolls.push(await dealt(picked.damage));
    if ( option.id === "pinCrush" ) await put(doc, { name: G("crushedBy", { name: actor.name }), img: "icons/svg/net.svg", flags: { [ID]: { crushedBy: actor.uuid, whileHeld: true, fromActor: actor.uuid, modifiers: [], rules: [] } } });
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
    if ( option.id === "tripThrow" ) import("./triggers.mjs").then(T => T.tell(actor, doc.actor, ["throws"], { tags: ["throw"] }));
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

/** The hold of one who has it for good (enveloped): not to be broken or slipped by the one held. */
const heldFast = (actor, e) => (actor.effects ?? []).some(x => x.active && x.flags?.[ID]?.noEscape && (x.flags[ID].fromActor === holdOf(e).by));
/** The weapon a creature has somebody in, so it has no attack with it: until it lets go, or has them at 0 hit points (swallowed). */
export function weaponBusy(actor, name) {
  const is = n => { const a = String(n).trim().toLowerCase(); return !!a && name.trim().toLowerCase().startsWith(a); };
  return heldBy(actor).some(t => ((t.actor.system.hp?.value ?? 0) > 0) && t.actor.effects.some(e => e.active && (e.flags?.[ID]?.fromActor === actor.uuid) && (e.flags[ID].locksWeapons ?? []).some(is)));
}
/** The same for an attack about to be made: a player is refused, the GM only told. */
export function mayAttackWith(actor, name) {
  if ( !weaponBusy(actor, name) ) return true;
  ui.notifications.warn(G("weaponBusy", { name: actor.name, weapon: name }));
  return game.user.isGM;
}

/** Break the grabs on a creature: a standard action that clears one grabber for each of its levels. */
export async function breakGrab(actor) {
  const all = holdsOn(actor).filter(e => holdOf(e).kind === "grab"), netted = all.filter(e => holdOf(e).check), grabs = all.filter(e => !holdOf(e).check);
  if ( !all.length ) return ui.notifications.info(G("notGrabbed", { name: actor.name }));
  // (A net, a whip's coil: slipped with Acrobatics at its DC, not broken.)
  if ( !grabs.length ) return ui.notifications.info(G("netted", { name: actor.name, dc: Math.max(...netted.map(e => holdOf(e).check)) }));
  if ( grabs.some(e => heldFast(actor, e)) ) { ui.notifications.warn(G("heldFast", { name: actor.name })); if ( !game.user.isGM ) return; }
  const slow = grabs.some(e => holdOf(e).breakAction === "fullRound");
  if ( !(await takeAction(actor, slow ? "fullRound" : "standard", { what: G("breakGrab") })) ) return;
  const tried = grabs.slice(0, Math.max(1, actor.system.level ?? 1)), cleared = [], held = [];
  // A grabber who knows how makes the breaker win an opposed grapple check.
  const { promptCheck } = await import("./rolls.mjs");
  for ( const e of tried ) {
    if ( !holdOf(e).opposed ) { cleared.push(e); continue; }
    const by = fromUuidSync(holdOf(e).by);
    const mine = await promptCheck(actor, { mod: actor.system.grapple?.total ?? 0, flavor: G("breakFlavor", { name: holdOf(e).byName }), targets: ["grapple"],
      use: { free: true, when: ["grapple"], tags: ["grapple", "break free"], resolve: () => ({ fixed: grappleLines(actor.system.modifiers?.reminders), notes: [], dc: null, outcome: null, gains: null }) } });
    if ( !mine ) return;
    const theirs = await new foundry.dice.Roll("1d20 + @mod", { mod: (by?.system.grapple?.total ?? 0) + grappleBonus(by) }).evaluate();
    await theirs.toMessage({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor: by }), flavor: escape(G("holdsOnFlavor", { name: actor.name })) });
    ((mine.flags?.[ID]?.roll?.total ?? 0) > theirs.total ? cleared : held).push(e);
  }
  await drop(actor, cleared.map(e => e.id));
  return foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }),
    content: [cleared.length ? `<p>${escape(G("broke", { name: actor.name, who: cleared.map(e => holdOf(e).byName).join(", ") }))}</p>` : "",
      held.length ? `<p>${escape(G("stillHeld", { name: actor.name, who: held.map(e => holdOf(e).byName).join(", ") }))}</p>` : ""].join("") });
}

/** The DC to slip out of the grapple a creature is in: the highest check among those grappling it. */
export const escapeDc = actor => Math.max(0, ...holdsOn(actor).filter(e => (holdOf(e).kind !== "grab") || holdOf(e).check).map(e => holdOf(e).check ?? 0));

/** A creature has slipped free: every grapple and pin on it ends. */
export async function slipFree(actor) {
  const all = holdsOn(actor).filter(e => (holdOf(e).kind !== "grab") || holdOf(e).check), loose = all.filter(e => !heldFast(actor, e));
  if ( loose.length < all.length ) ui.notifications.warn(G("heldFast", { name: actor.name }));
  return drop(actor, loose.map(e => e.id));
}

/** A trip given at no action, with a bonus on its check (Unleashed Mighty Swing). */
export const freeTrip = (actor, token, bonus = 0) => token?.actor ? grapple(actor, { free: true, held: true, token, option: "trip", bonus }) : null;

/**
 * Pull a held creature closer: an opposed grapple check (the held one may answer with Strength instead, where the
 * puller's effect says so), and on a win it is moved so many squares toward the puller (0: next to it). Pushed: nothing provoked.
 */
export async function pull(actor, token, squares = 0, { strength = false, into = false } = {}) {
  const doc = token?.document ?? token, them = doc?.actor, mine = tokenOf(actor);
  if ( !them || !mine || (mine.parent !== doc.parent) ) return;
  const a = await new foundry.dice.Roll("1d20 + @mod", { mod: (actor.system.grapple?.total ?? 0) + grappleBonus(actor) }).evaluate();
  const d = await new foundry.dice.Roll("1d20 + @mod", { mod: (strength ? (them.system.abilities?.str?.mod ?? 0) : ((them.system.grapple?.total ?? 0) + grappleBonus(them))) + (them.system.modifiers?.totals?.["grapple.versusPull"] ?? 0) }).evaluate();
  const won = a.total >= d.total, g = doc.parent.grid.size;
  if ( won ) {
    const dx = Math.sign(mine.x - doc.x), dy = Math.sign(mine.y - doc.y);
    const steps = squares > 0 ? squares : Infinity;
    let x = doc.x, y = doc.y;
    for ( let i = 0; i < steps; i++ ) {
      const nx = x + dx * g, ny = y + dy * g, w = (mine.width ?? 1) * g, h = (mine.height ?? 1) * g;
      // Next to it: no nearer.
      if ( (nx + g > mine.x) && (nx < mine.x + w) && (ny + g > mine.y) && (ny < mine.y + h) ) break;
      x = nx; y = ny;
    }
    // (Into its own space.)
    if ( into ) { x = mine.x; y = mine.y; }
    if ( (x !== doc.x) || (y !== doc.y) ) await relay("pushToken", { uuid: doc.uuid, x, y });
  }
  return foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), rolls: [a, d],
    content: `<p>${escape(G(won ? "pulled" : "notPulled", { name: doc.name, mine: a.total, theirs: d.total }))}</p>` }, rolledAs());
}

/**
 * Shove a creature back: the shover's grapple check (a card, where a bonus for the moment can be chosen) against its own,
 * and so many squares straight away for every 5 points it lost by (Head Butt). Pushed: nothing provoked.
 */
export async function shove(actor, token, per = 5) {
  const doc = token?.document ?? token, them = doc?.actor, mine = tokenOf(actor);
  if ( !them || !mine || (mine.parent !== doc.parent) ) return;
  const { promptCheck } = await import("./rolls.mjs");
  const card = await promptCheck(actor, { mod: actor.system.grapple?.total ?? 0, flavor: G("shoveFlavor", { name: doc.name }), targets: ["grapple"],
    use: { free: true, when: ["grapple"], tags: ["grapple", "shove"], resolve: () => ({ fixed: grappleLines(actor.system.modifiers?.reminders), notes: [], dc: null, outcome: null, gains: null }) } });
  if ( !card ) return;
  const a = card.flags?.[ID]?.roll?.total ?? 0, d = await new foundry.dice.Roll("1d20 + @mod", { mod: (them.system.grapple?.total ?? 0) + grappleBonus(them) }).evaluate();
  const n = (a >= d.total) ? Math.floor((a - d.total) / per) : 0, g = doc.parent.grid.size;
  if ( n > 0 ) {
    const dx = Math.sign(doc.x - mine.x), dy = Math.sign(doc.y - mine.y);
    await relay("pushToken", { uuid: doc.uuid, x: doc.x + dx * g * n, y: doc.y + dy * g * n });
  }
  return foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), rolls: [d],
    content: `<p>${escape(G(n > 0 ? "shoved" : "notShoved", { name: doc.name, n, mine: a, theirs: d.total }))}</p>` }, rolledAs());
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
  onRelay("settleGrapple", ({ ask, attack = null, defense = null }) => settleGrapple(ask, { attack, defense }));
  Hooks.on("renderChatMessageHTML", (message, html) => {
    for ( const button of html.querySelectorAll("[data-saga-grapple-resist]") ) {
      const ask = message.flags?.[ID]?.grappleAsk;
      if ( (ask?.settled !== null) && (ask?.settled !== undefined) ) { button.disabled = true; continue; }
      button.addEventListener("click", () => resist(message));
    }
    // A hit with Grab ticked in the attack window: the hold is offered.
    const got = (message.isContentVisible === false) ? null : grabsWho(message.flags?.[ID]?.roll);
    if ( got && !html.querySelector("[data-saga-grab]") ) {
      const box = document.createElement("div"), button = document.createElement("button"); box.className = "saga-effect-card";
      Object.assign(button, { type: "button", textContent: G("grabAttack", { name: got.token.name }) }); button.dataset.sagaGrab = "1";
      box.append(button); (html.querySelector(".message-content") ?? html).append(box);
      button.addEventListener("click", async () => {
        button.disabled = true;
        if ( !canTake(got.by, got.token) ) { button.disabled = false; return; }
        const via = got.by.items?.get(message.flags[ID].roll.item) ?? null;
        await holdOn(got.by, got.token, "grab", holdDcOf(via), via);
        if ( message.isOwner ) await message.update({ [`flags.${ID}.roll.grabbed`]: true });
      });
    }
  });
  // A hold ends: what its holder put on the creature for as long as it held it goes too.
  Hooks.on("deleteActiveEffect", effect => {
    const hold = effect.flags?.[ID]?.hold, them = effect.parent;
    if ( !hold || !game.users.activeGM?.isSelf || !them?.effects ) return;
    if ( holdsOn(them).some(e => (e.id !== effect.id) && (holdOf(e).by === hold.by)) ) return;
    const gone = them.effects.filter(e => e.flags?.[ID]?.whileHeld && (e.flags[ID].fromActor === hold.by)).map(e => e.id);
    if ( gone.length ) them.deleteEmbeddedDocuments("ActiveEffect", gone);
  });
  // Either check changed after it was made: the grapple is worked out again.
  Hooks.on("updateChatMessage", (message, changed) => {
    const total = foundry.utils.getProperty(changed, `flags.${ID}.roll.total`);
    if ( (total === undefined) || !game.users.activeGM?.isSelf ) return;
    if ( message.flags?.[ID]?.grappleAnswer ) settleGrapple(message.flags[ID].grappleAnswer, { defense: total });
    if ( message.flags?.[ID]?.grappleAttack ) settleGrapple(message.flags[ID].grappleAttack, { attack: total });
  });
  // A turn begins or ends: whatever answers being in a hold is told ("holdingTurnStart" for those it holds, "holdingTurnEnd" both ways).
  Hooks.on("updateCombat", async (combat, changed) => {
    if ( !game.users.activeGM?.isSelf || !(("turn" in changed) || ("round" in changed)) || !combat.started ) return;
    const { tell } = await import("./triggers.mjs"), scene = combat.scene ?? canvas?.scene;
    const ended = combat.previous?.combatantId ? combat.combatants.get(combat.previous.combatantId)?.actor : null, began = combat.combatant?.actor;
    if ( ended ) for ( const other of partners(ended, scene, true) ) await tell(ended, other, ["holdingTurnEnd"]);
    if ( began ) for ( const other of partners(began, scene) ) await tell(began, other, ["holdingTurnStart"]);
  });
  // A holder that moves carries what it holds along with it (pushed: no cost, nothing provoked).
  Hooks.on("moveToken", (token, movement, options) => {
    if ( !game.users.activeGM?.isSelf || options?.sagaPushed || !token.actor || !movement?.origin || !movement?.destination ) return;
    const dx = movement.destination.x - movement.origin.x, dy = movement.destination.y - movement.origin.y;
    if ( !dx && !dy ) return;
    for ( const t of heldBy(token.actor, token.parent) ) t.update({ x: t.x + dx, y: t.y + dy, action: "displace" }, { sagaPushed: true, animate: true });
  });
  // Held, a creature does not move itself: whoever holds it lets go first, or it breaks free. A player is refused, the GM told.
  Hooks.on("preUpdateToken", (token, changed, options) => {
    if ( (game.user.isGM && options?.sagaPushed) || !(("x" in changed) || ("y" in changed)) ) return;
    if ( holdsOn(token.actor).length ) { ui.notifications.warn(G("cannotMove", { name: token.name })); if ( !game.user.isGM ) return false; }
  });
  // Taken out of its holder's reach all the same, it is held no longer.
  Hooks.on("moveToken", (token, movement, options) => {
    if ( !game.users.activeGM?.isSelf || options?.sagaPushed || !token.actor || !movement?.origin ) return;
    return endOutOfReach(token, movement.origin, movement.destination ?? token);
  });
  // Whoever held a creature is gone, or cannot hold any longer: the hold goes with them.
  Hooks.on("deleteToken", token => { if ( game.users.activeGM?.isSelf && token.actor ) for ( const t of heldBy(token.actor, token.parent) ) drop(t.actor, holdsOn(t.actor).filter(e => holdOf(e).by === token.actor.uuid).map(e => e.id)); });
}
