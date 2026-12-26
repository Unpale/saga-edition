/**
 * Buffs and debuffs that a talent or feat puts on a creature: the user, their allies, or their targets.
 *
 * Each is a Foundry Active Effect that carries modifiers in the same form talents do, so the character
 * it sits on gains the bonus, penalty or roll reminder for as long as it lasts. Durations use Foundry's
 * own effect expiry: a number of rounds counted to the start of the user's turn, or the end of the combat.
 */

import { wentSomewhere } from "./ground.mjs";
import { canPayForce } from "./darksite.mjs";
import { evalFormula, formulaData, readyDice } from "./formula.mjs";
import { armedInSight, flankedBy } from "./cover.mjs";
import { collectModifiers, rollModifiers, actionFor } from "./modifiers.mjs";
import { relay, onRelay } from "./relay.mjs";
import { markTurn } from "./events.mjs";
import { announceSurpriseTurn, nextAwareTurn } from "./combat.mjs";
import { takeAction, takeMovement, movedPaid, takeFollowerMovement, beginTurnActions, tracking, noted, SLOTS } from "./turn.mjs";
import { beginTurnWaiting } from "./waiting.mjs";
import { applyDamageTo } from "./damage.mjs";
import { remindTurn } from "./remind.mjs";
import { SAGA } from "./config.mjs";
import { raisesShield, raiseShield } from "./charges.mjs";
import { leaderOf, followersOf, fighters, entryFor, ledOf, tokenOn, groupOn, vehicleOf, crewOf } from "./leading.mjs";
import { tokenIn } from "./standing.mjs";
import { craftToken } from "./fleet.mjs";
import { isDeed } from "./deeds.mjs";
import { attitudeSteps, goesOn, underAll } from "./powerfields.mjs";

const ID = "saga-edition";

/** How long an applied effect lasts. */
export const EFFECT_DURATIONS = {
  round: { value: 1, units: "rounds", expiry: "turnStart" },    // until the start of the user's next turn
  turnEnd: { value: 1, units: "rounds", expiry: "turnEnd" },    // until the end of the user's next turn
  thisTurn: { value: 0, units: "rounds", expiry: "turnEnd" },   // until the end of the user's turn under way
  minute: { value: 10, units: "rounds", expiry: "turnStart" },  // 1 minute
  encounter: { value: null, units: "seconds", expiry: "combatEnd" },
  day: { value: 24, units: "hours", expiry: null },                // 24 hours of world time
  manual: null                                                   // until someone removes it
};

/**
 * Where an effect's time is counted from: the turn of one combatant. Foundry wants the whole of it, or the effect
 * is refused. Counted from that combatant's latest turn: this round's if it has come, last round's if not yet, so
 * that "until its next turn" is the very next one.
 */
export function startFor(combat, combatant) {
  const turn = combat.turns.indexOf(combatant);
  return { combat: combat.id, combatant: combatant.id, round: (turn > (combat.turn ?? 0)) ? combat.round - 1 : combat.round, turn,
    initiative: combatant.initiative ?? null, time: game.time.worldTime };
}

/** The started fight a creature is in, whichever one this client has in view (the GM may be looking at another scene's). Null: in none. */
export function fightOf(actor) {
  const inIt = c => !!c?.started && !!actor && (c.getCombatantsByActor?.(actor)?.length > 0);
  return inIt(game.combat) ? game.combat : ([...(game.combats ?? [])].find(inIt) ?? null);
}

/** How many rounds an effect lasts, whether Foundry holds that in rounds or (away from its fight) in seconds. Null: not counted that way. */
export function roundsOf(duration) {
  const value = Number(duration?.value);
  if ( !(value > 0) || !Number.isFinite(value) ) return null;
  if ( duration.units === "rounds" ) return value;
  if ( (duration.units === "seconds") && ["turnStart", "turnEnd"].includes(duration.expiry) ) return Math.max(1, Math.round(value / (CONFIG.time.roundTime || 6)));
  return null;
}

/** Foundry setup: expired effects are removed, and a round is 6 seconds outside combat. */
export function configureEffects() {
  CONFIG.ActiveEffect.expiryAction = "delete";
  CONFIG.time.roundTime = 6;
  Hooks.on("renderChatMessageHTML", onRenderChatMessage);
  Hooks.on("deleteCombat", onCombatEnd);
  // Ended early, by hand, an effect something of its carrier's makes linger goes on that many rounds more. (Ending as it was due to, it goes.)
  Hooks.on("preDeleteActiveEffect", (effect, options) => {
    const f = effect.flags?.[ID], actor = effect.parent, combat = game.combat;
    if ( !f || f.lingering || options.sagaKeep || !combat?.started || (actor?.documentName !== "Actor") || !actor.isOwner ) return;
    const tags = [f.of, effect.name, effect.name.split(": ").pop()].map(t => String(t ?? "").trim().toLowerCase()).filter(Boolean);
    const more = rollModifiers(actor.system.modifiers?.reminders ?? [], ["effect.lingers"], "", { tags }).bonus;
    const rounds = roundsOf(effect.duration), st = effect._source.start;
    if ( !(more > 0) || !rounds || (st?.round === null) || (st?.round === undefined) || ((st.round + rounds - combat.round) <= more) ) return;
    effect.update({ "duration.value": (combat.round - st.round) + more, [`flags.${ID}.lingering`]: true });
    foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), content: `<p>${foundry.utils.escapeHTML(game.i18n.format("SAGA.Effect.lingers", { name: effect.name, n: more }))}</p>` });
    return false;
  });
  onRelay("applyEffects", async ({ keep, tempHp, targets }) => {
    for ( const t of (targets ?? []) ) { const them = t.actor ? fromUuidSync(t.actor) : game.scenes.get(t.scene)?.tokens.get(t.token)?.actor; if ( them ) await applyTo(them, t.data, t.steps, keep, tempHp); }
  });
  onRelay("adjustHp", async ({ scene, token, delta }) => {
    const them = game.scenes.get(scene)?.tokens.get(token)?.actor;
    if ( them?.system.hp ) await them.update({ "system.hp.value": Math.min(them.system.hp.max, them.system.hp.value + delta) });
  });
  onRelay("endEffects", async ({ actor, ids, taken = false }) => { const a = await fromUuid(actor); const there = (ids ?? []).filter(id => a?.effects.has(id)); if ( there.length ) await a.deleteEmbeddedDocuments("ActiveEffect", there, taken ? { sagaTaken: true } : {}); });
  // A talent or feat that gives a natural weapon, or gear with more built into it (armor's jet pack): it comes with it and goes with it.
  Hooks.on("createItem", async (item, options, userId) => {
    // (What a species starts with, the sheet hands out as it is chosen.)
    if ( (userId !== game.user.id) || (item.type === "species") || !(item.parent instanceof foundry.documents.Actor) || item.parent.items.some(i => i.flags?.[ID]?.givenBy === item.id) ) return;
    const made = [];
    for ( const [field, key] of [["givesWeapons", "weapons"], ["givesGear", "equipment"]] ) {
      const names = [...(item.system?.[field] ?? [])].map(n => n.trim().toLowerCase()).filter(Boolean), pack = names.length ? game.packs.get(`saga-edition.${key}`) : null;
      if ( !pack ) continue;
      const found = (await pack.getIndex()).filter(e => names.includes(e.name.trim().toLowerCase()));
      for ( const doc of await Promise.all(found.map(e => pack.getDocument(e._id))) ) { const data = foundry.utils.mergeObject(doc.toObject(), { flags: { [ID]: { givenBy: item.id } } }); delete data._id; made.push(data); }
    }
    if ( made.length ) await item.parent.createEmbeddedDocuments("Item", made);
  });
  Hooks.on("deleteItem", (item, options, userId) => {
    if ( (userId !== game.user.id) || !(item.parent instanceof foundry.documents.Actor) ) return;
    const gone = item.parent.items.filter(i => i.flags?.[ID]?.givenBy === item.id).map(i => i.id);
    if ( gone.length ) item.parent.deleteEmbeddedDocuments("Item", gone);
  });
  // Sight shared: whoever runs the one who put it there observes its carrier while it lasts (Foundry shows an
  // observer what that token sees). What they had before is put back when it ends.
  Hooks.on("createActiveEffect", async effect => {
    const f = effect.flags?.[ID], them = effect.parent;
    if ( !f?.sharesSight || !game.users.activeGM?.isSelf || !(them instanceof foundry.documents.Actor) ) return;
    const from = fromUuidSync(f.fromActor), O = CONST.DOCUMENT_OWNERSHIP_LEVELS;
    const users = game.users.filter(u => !u.isGM && from?.testUserPermission(u, "OWNER") && !them.testUserPermission(u, "OBSERVER"));
    // (A token with no sight of its own has nothing to share: it is given sight while this lasts.)
    const blind = them.getActiveTokens(false, true).filter(t => !t.sight?.enabled);
    if ( !users.length && !blind.length ) return;
    await effect.setFlag(ID, "sightGiven", users.map(u => ({ id: u.id, had: them.ownership?.[u.id] ?? null })));
    if ( blind.length ) await effect.setFlag(ID, "sightLit", blind.map(t => t.uuid));
    for ( const t of blind ) await t.update({ "sight.enabled": true });
    if ( users.length ) await them.update(Object.fromEntries(users.map(u => [`ownership.${u.id}`, O.OBSERVER])));
  });
  // What a kept result was for is over (nobody carries the effect it was made with any longer): the result goes too.
  Hooks.on("deleteActiveEffect", async (effect, options, userId) => {
    const f = effect.flags?.[ID] ?? {}, giver = (!f.heldResult && effect.origin && f.fromActor && (userId === game.user.id)) ? safeActor(f.fromActor) : null;
    const kept = giver?.isOwner ? giver.effects.filter(e => e.flags?.[ID]?.heldResult && (e.origin === effect.origin)) : [];
    if ( !kept.length ) return;
    const all = new Set([...game.actors, ...((tokenIn(giver)?.parent)?.tokens.map(t => t.actor) ?? [])]);
    if ( [...all].some(a => a && a.effects.some(e => (e.id !== effect.id || a !== effect.parent) && e.active && !e.flags?.[ID]?.heldResult && (e.origin === effect.origin) && (e.flags?.[ID]?.fromActor === f.fromActor))) ) return;
    await giver.deleteEmbeddedDocuments("ActiveEffect", kept.map(e => e.id).filter(id => giver.effects.has(id)));
  });
  Hooks.on("deleteActiveEffect", async effect => {
    const given = effect.flags?.[ID]?.sightGiven, lit = effect.flags?.[ID]?.sightLit, them = effect.parent;
    if ( !(given?.length || lit?.length) || !game.users.activeGM?.isSelf || !(them instanceof foundry.documents.Actor) ) return;
    for ( const uuid of (lit ?? []) ) await fromUuidSync(uuid)?.update({ "sight.enabled": false });
    if ( !given?.length ) return;
    const ownership = { ...(them.toObject().ownership ?? {}) };
    for ( const g of given ) { if ( g.had === null ) delete ownership[g.id]; else ownership[g.id] = g.had; }
    await them.update({ ownership: new foundry.data.operators.ForcedReplacement(ownership) });
  });
  // What an effect does as it ends: steps on the condition track. (Taken back with the roll that gave it, it does nothing.)
  Hooks.on("deleteActiveEffect", (effect, options) => {
    const f = effect.flags?.[ID], them = effect.parent;
    if ( !f?.stepsAfter || options?.sagaTaken || !game.users.activeGM?.isSelf || !them?.system || !("condition" in them.system) ) return;
    const to = Math.clamp(them.system.condition - f.stepsAfter, 0, CONFIG.SAGA.conditionTrack.length - 1);
    them.update({ "system.condition": to, ...((f.persistent && (f.stepsAfter < 0)) ? { "system.conditionPersistent": true, "system.persistentFrom": [...new Set([...(them.system.persistentFrom ?? []), effect.name])] } : {}) });
    foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor: them }),
      content: `<p>${foundry.utils.escapeHTML(game.i18n.format(f.stepsAfter > 0 ? "SAGA.Effect.stepsUpAfter" : "SAGA.Effect.stepsDownAfter", { name: them.name, effect: effect.name, n: Math.abs(f.stepsAfter) }))}</p>` });
  });
  // Bonus hit points an effect gave go with it: what is left of them. (Put on anew, its hit points were just given again.)
  Hooks.on("deleteActiveEffect", (effect, options) => {
    const given = effect.flags?.[ID]?.tempGiven, them = effect.parent, temp = them?.system?.hp?.temp ?? 0;
    if ( !(given > 0) || options?.sagaRenewed || !game.users.activeGM?.isSelf || !(temp > 0) ) return;
    them.update({ "system.hp.temp": tempLeft(temp, given) });
  });
  // Armor attuned while somebody has it is attuned to them: nobody else has its benefit (data/actor.mjs reads this).
  Hooks.on("updateItem", (item, changed, options, userId) => {
    if ( (userId !== game.user.id) || (item.type !== "armor") || !("attuned" in (changed.system ?? {})) || !(item.parent instanceof foundry.documents.Actor) ) return;
    if ( changed.system.attuned ) item.setFlag(ID, "attunedTo", item.parent.uuid); else if ( item.getFlag(ID, "attunedTo") ) item.unsetFlag(ID, "attunedTo");
  });
  // What lasts only while its carrier stays down: over when it stands up from prone. (When it moves: see onTokenMove.)
  Hooks.on("deleteActiveEffect", effect => {
    const them = effect.parent;
    if ( !effect.statuses?.has?.("prone") || !game.users.activeGM?.isSelf || !(them instanceof foundry.documents.Actor) || them.statuses?.has("prone") ) return;
    const gone = endingWhen(them.effects, "stands").map(e => e.id);
    if ( gone.length ) them.deleteEmbeddedDocuments("ActiveEffect", gone);
  });
  Hooks.on("combatStart", onCombatStart);
  Hooks.on("updateCombat", onCombatAdvance);
  Hooks.on("moveToken", onTokenMove);
  Hooks.on("updateCombatant", onInitiative);
}

/** A modifier as plain data: the tick-box lists of a live item are sets, which do not survive being stored on an effect. */
const plain = modifier => JSON.parse(JSON.stringify(modifier, (key, value) => (value instanceof Set) ? [...value] : value));

/** Build the Active Effect for one effect definition of an item, as used by `source`. */
/** A formula with dice in it: its variables filled in, its dice left to be rolled. */
const fillDice = (formula, data) => String(formula ?? "").replace(/@([a-zA-Z][\w.]*)/g, (all, path) => { const v = path.split(".").reduce((o, k) => o?.[k], data); return Number.isFinite(v) ? String(v) : "0"; });

/**
 * The lines of an effect with those other items of its user add to it (addTo). A bonus that holds only near somebody ("while within 6
 * squares of its giver") is one bonus: a line added to the same number, of the same type, holds only there as well.
 */
export function joinedLines(own, added) {
  return [...own, ...added.map(m => { const like = (m.nearSquares > 0) ? null : own.find(o => (o.nearSquares > 0) && (o.target === m.target) && ((o.type ?? "") === (m.type ?? "")));
    return like ? { ...plain(m), nearSquares: like.nearSquares, nearWho: like.nearWho ?? "", nearOnly: like.nearOnly ?? "" } : m; })];
}

/**
 * What a creature adds to the +2 of the help it gives (aid.given), on a roll with these tags ("attack", or the skill). plain adds up
 * with anything. typed is the best of each named type, kept apart: Rapport and Coordinate are both insight bonuses, so the better of
 * the two counts, and what is given keeps its type so that it does not add to an insight bonus the helped one already has.
 */
export function aidGiven(source, tags = [], helped = null) {
  // (Between two droids run by one Remote Processor, what asks for that counts: "sameProcessor".)
  const link = processorOf(source), when = (helped && link && (helped !== source) && (link === processorOf(helped))) ? ["sameProcessor"] : [];
  const m = source?.system?.modifiers ?? {}, typed = Object.fromEntries(Object.entries(m.byType?.["aid.given"] ?? {}).filter(([type, n]) => (n > 0) && !["circumstance", "dodge"].includes(type)));
  const tied = rollModifiers(m.reminders ?? [], ["aid.given"], "", { when, tags: tags.map(t => String(t ?? "").toLowerCase()).filter(Boolean) }).bonus;
  return { plain: (m.totals?.["aid.given"] ?? 0) - Object.values(typed).reduce((a, b) => a + b, 0) + tied, typed };
}

/** ... as one number added to a roll the helped one has already made (help given as a reaction): a typed part counts only by what it is over their own bonus of that type to that number. */
export function aidOnRoll(source, helped, target, tags = []) {
  const given = aidGiven(source, tags, helped), have = helped?.system?.modifiers?.byType?.[target] ?? {};
  return given.plain + Object.entries(given.typed).reduce((sum, [type, n]) => sum + Math.max(0, n - (have[type] ?? 0)), 0);
}

/** The Remote Processor a droid takes its orders from: whoever carries the one its receiver is linked to (a droid system with link "receiver"). */
export const processorOf = actor => actor?.items?.find?.(i => (i.type === "droidSystem") && (i.system?.link === "receiver") && i.system.linkedTo)?.system.linkedTo ?? "";

/** The tag of the roll a line of help is for: an attack, or the skill. */
/** What an effect of an item is called: by the item and its own label, or once where both say the same. */
export const effectName = (item, def) => (def?.label && (def.label.trim().toLowerCase() !== item.name.trim().toLowerCase())) ? `${item.name}: ${def.label}` : item.name;
const aidTag = (m, skill) => String(m.target ?? "").startsWith("attack") ? "attack" : String(skill || String(m.target ?? "").replace(/^skill\./, "").replace(/^(all|@skill)$/, ""));

/** What an effect is called in force: its own words for that ({n}: the amount of its first line), or its label. */
export const inForceName = (def, numbers = {}) => { const m = def?.modifiers?.[0], n = m ? (m.value ?? 0) + (m.formula ? evalFormula(m.formula, numbers) : 0) : 0; return def?.inForce ? def.inForce.replaceAll("{n}", `${n < 0 ? "\u2212" : "+"}${Math.abs(n)}`) : (def?.label ?? ""); };

export function effectData(item, def, source, { amount = 0, target = "", vars = {} } = {}) {
  // (What its user adds to the help they give, for a line that asks for it ("@aidMore"): the part with no type goes into that line.)
  const asksAid = (def.modifiers ?? []).find(m => String(m.formula ?? "").includes("@aidMore")), aid = asksAid ? aidGiven(source, [aidTag(asksAid, vars.skill)], target ? (doc => doc?.actor ?? doc)(fromUuidSync(target)) : null) : { plain: 0, typed: {} };
  const numbers = { ...sourceData(source, item), aidMore: aid.plain, ...vars, amount };
  const named = text => (text ?? "").replaceAll("{source}", source.name);
  // Bonuses of a type its giver gives higher (Authority): type to how much.
  // (To droids alone, or to vehicles: added as it is put on one, in applyTo.)
  const gives = {}, givesTo = {};
  for ( const r of (source.system?.modifiers?.reminders ?? []) ) if ( r.target === "bonus.gives" ) {
    const kind = r.when?.includes("targetDroid") ? "droid" : r.when?.includes("targetVehicle") ? "vehicle" : "", into = kind ? (givesTo[kind] ??= {}) : gives;
    into[r.type] = (into[r.type] ?? 0) + (r.value ?? 0);
  }
  // Chosen by something else of its user's to give its bonuses with no type, so that they stack.
  const untyped = !!item.name && (source.items ?? []).some(i => (i.flags?.[ID]?.untypes === item.name) && (i.system.effects ?? []).some(e => e.untypes));
  // Other talents of the user that add themselves to this one's effects (Relentless to Hunter's Target).
  const extras = source.items.filter(other => other.id !== item.id)
    .flatMap(other => (other.system.effects ?? []).filter(e => e.addTo && (e.addTo === item.name)
      // (Some only for a friend who has the same feat, and some only with certain skills.)
      && (!e.onlyShared || (target && !!fromUuidSync(target)?.items?.some(i => (i.type === other.type) && (i.name === other.name))))
      && (!(vars.skill && [...(e.triggerTags ?? [])].length) || [...e.triggerTags].some(t => String((t === "@chosen") ? (other.system.chosenSkill || "?") : t).toLowerCase() === String(vars.skill).toLowerCase()))
      // (Round 9, U: "@chosen" is the skill chosen on the item itself: its user is trained in it, and a friend who shares it has it for the same skill.)
      && (![...(e.triggerTags ?? [])].includes("@chosen") || (!!source.system.skills?.[other.system.chosenSkill]?.trained && (!e.onlyShared || !!fromUuidSync(target)?.items?.some(i => (i.type === other.type) && (i.name === other.name) && (i.system.chosenSkill === other.system.chosenSkill)))))));
  def = {
    ...def,
    text: [def.text, ...extras.map(e => e.text)].filter(Boolean).join(" "),
    // (The typed parts of the help given are lines of their own beside the line that asked, each with its type.)
    modifiers: [...joinedLines(def.modifiers ?? [], extras.flatMap(e => e.modifiers ?? [])), ...(asksAid ? Object.entries(aid.typed).map(([type, value]) => ({ ...plain(asksAid), value, formula: "", type })) : [])]
  };
  // Its user's own modifier for whichever skill its carrier rolls, where that is the better one.
  if ( def.lendsSkills ) def = { ...def, modifiers: [...def.modifiers, ...Object.keys(SAGA.skills).filter(k => k !== "useTheForce").map(k => ({ target: `skill.${k}`, value: 0, formula: `max(0, @skills.${k} - @recipient.skills.${k})`, condition: game.i18n.format("SAGA.Effect.lentSkill", { name: source.name }), type: "" }))] };
  const data = {
    name: effectName(item, def.inForce ? { label: inForceName(def, numbers) } : def) + (amount ? ` (${amount})` : ""),
    img: item.img,
    origin: item.uuid,
    description: named(def.text),
    flags: { [ID]: {
      // "versus the source" becomes versus this particular creature.
      // Amounts that scale are fixed now, from the one using the effect.
      modifiers: (def.modifiers ?? []).map(m => ({
        ...plain(m),
        // (The item's chosen defense or skill; "skill.@skill" is the skill of the check that gave the effect.)
        target: ((m.target === "defense.@chosen") && def.theyPay) ? m.target : ((m.target === "defense.@chosen") ? `defense.${item.system?.chosenDefense || "reflex"}` : ((m.target === "skill.@chosen") && item.system?.chosenSkill) ? `skill.${item.system.chosenSkill}` : String(m.target ?? "")).replace(String(vars.skill ?? "").startsWith("ability.") ? "skill.@skill" : "@skill", vars.skill ?? "all"),
        value: (def.growsWhenHurt || def.eachRound) ? 0 : (() => { const v = (m.value ?? 0) + (m.formula ? evalFormula(m.formula, numbers) : 0); return v + ((v > 0) ? (gives[String(m.type ?? "").toLowerCase()] ?? 0) : 0); })(),
        formula: "",
        ...(untyped ? { type: "" } : {}),
        condition: named(m.condition),
        // "versus the source" is whoever used it; "versus the target" is the creature it was aimed at.
        versus: m.versus === "source" ? source.uuid : m.versus === "notSource" ? `!${source.uuid}` : m.versus === "target" ? target : (m.versus === "madeOn") ? (vars.madeOn ?? "") : (m.versus ?? ""),
        markOf: m.markOf === "source" ? source.uuid : (m.markOf ?? "")
      })),
      rules: [...(def.rules ?? []), ...extras.flatMap(e => [...(e.rules ?? [])])],
      immune: [...(def.immune ?? []), ...extras.flatMap(e => [...(e.immune ?? [])])],
      from: source.name,
      // The item it comes from, by name: what "amountOf" on a modifier looks for.
      of: item.name,
      // The number chosen when it was used, if it asks for one.
      amount,
      // What it does at the moment it is applied: knock prone, give hit points back. And whose turn its end is counted on.
      // The kinds of effect it is (a power's descriptors among them), for what ends effects of a kind.
      kinds: [...new Set([...(def.strikeKinds ?? []), ...((item.type === "forcePower") ? (SAGA.effectKinds ?? []).filter(k => [...(item.system?.descriptors ?? [])].some(d => String(d).toLowerCase().replace(/[^a-z]/g, "") === k.toLowerCase())) : [])])],
      rerollsInitiative: (item.type === "skillUse") ? (def.rerollsInitiative ?? "") : "", tempAtHalf: !!def.tempHalf, noEscape: !!def.noEscape, attackProvokes: !!def.attackProvokes, holdsUpTo: def.holdsUpTo ?? 0, wardsWeapon: def.wardsWeapon ?? 0, locksWeapons: [...(def.locksWeapons ?? [])], turnDamageDown: def.turnDamageDown ? readyDice(def.turnDamageDown, numbers) : "", turnDamageDownType: def.turnDamageDownType ?? "", bottomStatus: def.bottomStatus ?? "", harmLess: def.thresholdLess ?? 0, bottomAttitude: def.bottomAttitude ?? "",
      seenBy: def.seenByGiver ? source.uuid : "", needsComlink: !!def.needsComlink, jamsComms: def.jamsComms ?? 0, language: def.lendsLanguage ? (vars.language ?? "") : "",
      takesPlaceOf: def.takesPlaceOf ?? "", endsWhen: [...(def.endsWhen ?? [])], ...([...(def.endsWhen ?? [])].includes("giverActs") ? { gaveIn: turnMark(fightOf(source)) } : {}),
      persistent: !!def.persistent || (!!def.stepsAfter && (useMore(source, item, "stepsPersistent") > 0)), endsWhenChosen: !!def.endsWhenChosen, nextDamage: def.nextDamage ?? "", endsWhenHurt: !!def.endsWhenHurt, proneAfter: !!def.proneAfter, endsWhenStruck: !!def.endsWhenStruck, allConcealed: def.allConcealed ?? "", barsAnswers: [...(def.barsAnswers ?? [])], powerSteps: def.powerSteps ?? 0, givesConcealment: !!def.givesConcealment, givesTotalConcealment: !!def.givesTotalConcealment, concealsAlso: def.concealsAlso ?? "", noOpportunityOn: !!def.noOpportunityOn, noOpportunityBeside: !!def.noOpportunityBeside, bars: def.noAttackOn ? { on: def.noAttackOn, within: def.noAttackWithin ?? 0, still: !!def.stillOpportunity, coverFrees: !!def.coverFrees } : null, endsWhenTried: def.endsWhenTried ?? "", losesEverywhere: [...(def.losesEverywhere ?? [])], endsAtTop: !!def.endsAtTop, endsAtFullHp: !!def.endsAtFullHp, costsSwift: def.costsSwift ?? "", turnTempHp: def.turnTempHp ? Math.max(0, Math.floor(evalFormula(def.turnTempHp, numbers))) : 0, givesTo, turnHealMost: def.turnHealMost ? Math.floor(evalFormula(def.turnHealMost, numbers)) : 0, attackSteps: def.attackSteps ?? 0, blocksUse: !!def.blocksUse, allowsAgain: def.allowsAgain ?? "", freesGrapple: !!def.freesGrapple, delaysDamage: !!def.delaysDamage, shieldMax: def.shieldRating ?? 0, shieldNow: def.shieldRating ?? 0, prone: !!def.prone, removes: [...(def.removes ?? [])], clearsPersistent: !!def.clearsPersistent, endsHazards: [...(def.endsHazards ?? [])], heal: def.heal ? { formula: def.heal, data: numbers } : null, anchor: def.anchor ?? "",
      atMargin: def.atMargin ?? null,
      // Given by a check result of at least this much (a Force power's).
      atResult: def.atResult ?? 0,
      // Whose mark this is, and of which talent: lets that talent's bonuses find the marked creature.
      fromActor: source.uuid, theirClock: !!def.theirClock,
      // The one power its carrier may not use on whoever put this there; one it may not look for; a defense lent for one attack; a die kept.
      barsPower: (def.barsPower && vars.power) ? { power: vars.power, on: source.uuid } : null, cannotNotice: !!def.cannotNotice, lendsOwnDefense: !!def.lendsOwnDefense, keptDie: def.keepsDie ? (vars.keptDie ?? 0) : 0,
      // It stands in for the next Force Point its carrier spends (forcepoints.mjs uses it up).
      freePoint: !!def.freePoint, freePointFor: def.freePointFor ?? "",
      // Whether the GM made the roll it comes from: a player's roll never counts the target's attitude.
      byGM: !!globalThis.game?.user?.isGM,
      // Set off by what happened, it is renewed and never counted twice.
      renews: !!def.trigger || (def.stackTo > 0), stackTo: def.growsWhenHurt ? 0 : (def.stackTo ?? 0),
      tempts: !!def.tempts, endsTogether: !!def.endsTogether && !source.system.rules?.has("hazeStays"), flanksFrom: !!def.flanksFrom, flanksStart: def.flanksFromStart ? (t => t ? { x: t.x, y: t.y, scene: t.parent?.id ?? "" } : null)(source.getActiveTokens?.(false, true)[0]) : null, flanksWith: def.flanksWith ?? "", harmKind: def.damageKind ?? "", sizeStep: def.sizeStep ?? 0,
      eachRound: def.eachRound ? { modifiers: (def.modifiers ?? []).map(m => ({ ...plain(m), value: (m.value ?? 0) + (m.formula ? evalFormula(m.formula, numbers) : 0), formula: "" })) } : null,
      // What it takes off its carrier's attack rolls; that it grows with each hurt; whose levels its amounts are of.
      losesTypes: [...(def.losesTypes ?? [])], grows: def.growsWhenHurt ? { most: def.stackTo || 1, each: (def.modifiers ?? []).map(m => m.value ?? 0) } : null,
      ofRecipient: (def.modifiers ?? []).map(m => String(m.formula ?? "").includes("@recipient.") ? m.formula.replace(/@(?!recipient\.)[a-zA-Z][\w.]*/g, name => `(${evalFormula(name, numbers)})`) : ""),
      ofRecipientBase: (def.modifiers ?? []).map(m => m.value ?? 0),
      makesPersistent: !!def.makesPersistent, hazardTotal: def.meetsDc ? (vars.total ?? 0) : null, shotFrom: vars.shotFrom ?? null,
      // Steps it takes when it ends.
      stepsAfter: def.stepsAfter ? def.stepsAfter + useMore(source, item, "stepsAfter") : 0,
      // Its carrier's sight is shared with whoever put it there (see shareSight).
      sharesSight: !!def.sharesSight, placesGun: !!def.placesGun, roughAround: def.roughAround ?? 0,
      // A hold by the one who put it there (grapple.mjs reads it), and steps each turn.
      ...(def.holds ? { hold: { by: source.uuid, byName: source.name, kind: def.holds, check: def.holdDc || null, breakAction: "standard", opposed: false } } : {}),
      turnSteps: def.turnSteps ?? 0, suffocates: !!def.suffocates, whileHeld: !!def.whileHeld,
      // What it does each turn of whoever it is on, and the action it costs them.
      turnDamage: def.turnDamage ? readyDice(def.turnDamage, numbers) : "", turnHeal: def.turnHeal ? fillDice(def.turnHeal, numbers) : "", turnWhen: def.turnWhen ?? "start", turnOnce: !!def.turnOnce, stepStatus: def.stepStatus ?? "", stepStatusAt: def.stepStatusAt ?? 0, turnDamageType: def.turnDamageType ?? "", losesAction: def.losesAction ?? "", blocksActions: [...(def.blocksActions ?? [])],
      // Whose side gave it: what counts for "your allies" against the one carrying it goes by this.
      side: String((craftToken(vehicleOf(source)) ?? tokenIn(source))?.disposition ?? ""),
      // What gives a mark up is not itself a mark.
      mark: def.endsMark ? "" : (def.marksAs || item.name), noMark: def.letsGo ? (def.marksAs || item.name) : "",
      // Whose side it sits on, what uses it up, and what it does to the one carrying it.
      applies: def.applies ?? "self", endsOn: def.endsOn ?? "", flatFootedTo: def.openToTarget ? target : def.flatFooted ? (vars.openTo || source.uuid) : "", openToTarget: !!def.openToTarget, turnForce: !!def.turnForce, endsMark: def.endsMark ?? ""
    } }
  };
  // Conditions it carries are the creature's for as long as it lasts.
  if ( [...(def.statuses ?? [])].length ) data.statuses = [...def.statuses];
  if ( def.holds ) data.statuses = [...new Set([...(data.statuses ?? []), (def.holds === "grab") ? "grabbed" : "grappled"])];
  // (Opened to an ally of its user's: until its user's next turn begins.)
  const opened = def.flatFooted && vars.openTo ? fromUuidSync(vars.openTo) : null;
  if ( opened ) data.name = game.i18n.format("SAGA.Duel.openTo", { what: item.name, name: opened.name });
  const duration = EFFECT_DURATIONS[opened ? "round" : def.duration];
  if ( duration ) {
    data.duration = { ...duration };
    if ( (def.rounds > 0) && (duration.units === "rounds") ) data.duration.value = def.rounds;
    // Count rounds to the start of the user's own turn, not the turn of whoever is acting now.
    const combat = fightOf(source);
    const combatant = combat?.getCombatantsByActor(source)[0];
    if ( combatant && ["turnStart", "turnEnd"].includes(duration.expiry) ) data.start = startFor(combat, combatant);
  }
  return data;
}

/** Whether an effect definition leaves anything behind, or only acts at the moment it is used. */
/** What a creature adds to the hit points one of its powers or skill uses gives back. */
async function healMore(actor, item, vars, them = null) {
  const m = actor.system.modifiers, add = (target, tags, when = []) => (m?.totals?.[target] ?? 0) + rollModifiers(m?.reminders ?? [], [target], "", { tags: tags.map(t => String(t).toLowerCase()), when }).bonus;
  if ( item.type === "forcePower" ) return add("power.heal", [item.name, "force power", ...(item.system.descriptors ?? [])]);
  if ( item.type !== "skillUse" ) return 0;
  const tags = [item.name, item.system.key], when = [`use:${item.system.key}`, ...((them === actor) ? ["onSelf"] : [])];
  return add("use.heal", tags, when) + (add("use.healMargin", tags, when) * Math.max(0, vars?.margin ?? 0));
}

/** What something of its maker's changes about what a use of a skill gives: "steps", "stepsAfter", "temp". */
const useMore = (actor, item, what) => { if ( item.type !== "skillUse" ) return 0; const m = actor.system.modifiers, key = `use.${what}`;
  return (m?.totals?.[key] ?? 0) + rollModifiers(m?.reminders ?? [], [key], "", { tags: [item.name, item.system.key].map(t => String(t).toLowerCase()), when: [`use:${item.system.key}`] }).bonus; };

/** Whether an effect answers damage that was dealt. */
export const answersDamage = def => !!(def.holdsDamage || def.cutFromShield || def.cutBy || ((def.cutTimes ?? null) !== null) || def.noSteps || def.asStun && def.trigger || def.raiseThreshold || def.addsTaken || def.leavesAt || def.takesFor || def.oneStep || def.notBottom);

/** Whether what an effect gives comes after the effect is in place: its own numbers count against the damage it answers. */
const countsFirst = def => (def.applies === "self") && answersDamage(def) && !!(def.modifiers ?? []).length;

/** Whether an effect gives hit points back besides changing the damage it answers: those come once that damage has been dealt again, or taking it back would undo them. */
export const healsAfter = def => (def.applies === "self") && answersDamage(def) && !!def.heal && !(def.modifiers ?? []).length;

/** Whether an effect definition leaves anything behind, or only acts at the moment it is used. */
/** Whether a weapon runs on a cell, a power pack or a generator. */
const onPower = s => !!s.lightsaber || /cell|pack|generator/i.test(s.ammoType ?? "") || (s.damageType === "energy");
export const lingers = def => !!(def.openToTarget || def.flatFooted || def.turnForce || def.barsPower || def.keepsDie || def.lendsOwnDefense || def.cannotNotice || def.placesGun || def.roughAround || def.proneAfter || def.endsWhenStruck || def.allConcealed || [...(def.barsAnswers ?? [])].length || def.powerSteps || def.holds || def.noEscape || def.attackProvokes || def.wardsWeapon || [...(def.locksWeapons ?? [])].length || def.turnSteps || def.stepStatus || def.suffocates || def.stepsAfter || def.sizeStep || def.eachRound || [...(def.losesTypes ?? [])].length || def.growsWhenHurt || def.shotFrom || def.turnDamage || def.turnHeal || def.givesTotalConcealment || def.givesConcealment || def.noOpportunityOn || def.noAttackOn || def.endsWhenTried || [...(def.losesEverywhere ?? [])].length || def.endsAtTop || def.endsAtFullHp || def.costsSwift || def.turnTempHp || def.attackSteps || def.losesAction || [...(def.blocksActions ?? [])].length) || !((def.bladeOut || def.stopsMove || def.grants || def.regains || def.pushes || def.givesAction || def.restoresShield || def.makesRough || def.swaps || def.addsToRoll || def.negates || def.setsInitiative || def.swapsInitiative || def.makesReroll || def.undoesPush || def.forgetsRepeat || def.forgoesPowers || def.makesPersistent || def.strikes || isDeed(def) || answersDamage(def)) && !def.text && !def.nextDamage && !(def.modifiers ?? []).length && ![...(def.statuses ?? [])].length) && !!((def.modifiers ?? []).length || def.nextDamage || def.blocksUse || def.delaysDamage || def.shieldRating || [...(def.statuses ?? [])].length || def.text || (def.duration && (def.duration !== "manual")));

/** The numbers of the one using an effect, for formulas. */
function sourceData(source, item) {
  return formulaData({
    system: source.system, classes: source.itemTypes?.class ?? [], talents: source.itemTypes?.talent ?? [], feats: source.itemTypes?.feat ?? [],
    tree: item?.system?.tree, ownLevel: (item?.type === "class") ? (item.system.levels ?? 0) : null
  });
}

/**
 * Work out bonus hit points: a number, or a formula. "@level", "@classLevel" and "@abilities.cha.mod" read
 * the one who used the effect; "@target.level" reads the one receiving it.
 */
function bonusHitPoints(tempHp, recipient) {
  if ( !tempHp?.formula ) return 0;
  const target = { level: recipient.system.level, halfLevel: recipient.system.halfLevel };
  return Math.max(0, evalFormula(tempHp.formula, { ...tempHp.data, target }));
}

/** Put an effect on one actor, and move it on the condition track if the effect says so. */
async function applyTo(actor, data, steps, keep, tempHp = null, { released = false } = {}) {
  // Counted by the turns of the one it is on.
  if ( data.flags?.[ID]?.theirClock ) { const fight = fightOf(actor), theirs = fight?.getCombatantsByActor(actor)[0]; if ( theirs ) data = { ...data, start: startFor(fight, theirs) }; }
  // Something on the creature puts off what another does to it: kept until the end of its next turn.
  const from = data.flags?.[ID]?.fromActor;
  const delay = (!released && from && (from !== actor.uuid)) ? actor.effects.find(e => e.flags?.[ID]?.delaysDamage && !e.flags[ID].held) : null;
  if ( delay ) {
    await delay.update({ [`flags.${ID}.held`]: { kind: "effect", data, steps, keep, tempHp, ownTurn: game.combat?.combatant?.actor?.uuid === actor.uuid } });
    return foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }),
      content: `<p>${foundry.utils.escapeHTML(game.i18n.format("SAGA.Damage.delayedEffect", { name: actor.name, what: data.name, effect: delay.name }))}</p>` });
  }
  // (With no turns to wait for, a Force Point at a turn's end is there at once.)
  if ( data.flags?.[ID]?.turnForce && !(game.combat?.started && game.combat.getCombatantsByActor(actor).length) ) return void await (await import("./triggers.mjs")).giveTempForce(actor, data.name);
  // (Dice in them are rolled for each creature.)
  if ( /\d+d\d+/.test(tempHp?.formula ?? "") ) { let text = tempHp.formula; for ( const dice of text.match(/\d+d\d+/g) ) text = text.replace(dice, String((await new foundry.dice.Roll(dice).evaluate()).total)); tempHp = { ...tempHp, formula: text }; }
  // Bonus hit points do not add up: the larger amount stands.
  // (Some are only for one at half its hit points or fewer.)
  const fresh = (actor.system.hp && !(data.flags?.[ID]?.tempAtHalf && (actor.system.hp.value * 2 > actor.system.hp.max))) ? bonusHitPoints(tempHp, actor) : 0, bonus = fresh ? fresh + (actor.system.modifiers?.totals?.["temp.more"] ?? 0) : 0;
  // Amounts that go by the one it is put on.
  if ( data.flags?.[ID]?.ofRecipient?.some(Boolean) ) {
    const r = { recipient: { abilities: Object.fromEntries(Object.entries(actor.system.abilities ?? {}).map(([k, a]) => [k, { mod: a?.mod ?? 0, value: a?.value ?? 10 }])), level: actor.system.level, halfLevel: actor.system.halfLevel, speed: actor.system.movement?.total ?? actor.system.speed ?? 6, skills: Object.fromEntries(Object.entries(actor.system.skills ?? {}).map(([k, s]) => [k, s.total])),
      defenses: Object.fromEntries(Object.entries(actor.system.defenses ?? {}).map(([k, d]) => [k, d?.total ?? 0])) } }, of = data.flags[ID].ofRecipient;
    data = foundry.utils.mergeObject(data, { flags: { [ID]: { modifiers: data.flags[ID].modifiers.map((m, i) => of[i] ? { ...m, value: (data.flags[ID].ofRecipientBase?.[i] ?? 0) + evalFormula(of[i], r) } : m) } } }, { inplace: false });
  }
  // A bonus its giver gives creatures of this kind higher.
  const extra = data.flags?.[ID]?.givesTo?.[kindOf(actor)];
  if ( extra ) data = foundry.utils.mergeObject(data, { flags: { [ID]: { modifiers: data.flags[ID].modifiers.map(m => ({ ...m, value: m.value + ((m.value > 0) ? (extra[String(m.type ?? "").toLowerCase()] ?? 0) : 0) })) } } }, { inplace: false });
  const holds = { "system.conditionPersistent": true, "system.persistentFrom": [...new Set([...(actor.system.persistentFrom ?? []), data.name ?? ""])].filter(Boolean) };
  if ( data.flags?.[ID]?.makesPersistent && (actor.system.condition > 0) ) await actor.update(holds);
  if ( bonus > (actor.system.hp?.temp ?? 0) ) {
    await actor.update({ "system.hp.temp": bonus });
    // They are this effect's from now on: gone when it ends. (What gave fewer before has none left to take back.)
    for ( const e of actor.effects.filter(x => x.flags?.[ID]?.tempGiven) ) await e.update({ [`flags.${ID}.tempGiven`]: 0 });
    if ( keep ) data = foundry.utils.mergeObject(data, { flags: { [ID]: { tempGiven: bonus } } }, { inplace: false });
  }
  if ( steps && ("condition" in actor.system) ) {
    // A positive number of steps is recovery: towards "normal", which is the low end of the track.
    const max = CONFIG.SAGA.conditionTrack.length - 1;
    // Moved down, with an implant in an untrained brain: one step more.
    const more = ((steps < 0) && actor.system.implantStep) ? 1 : 0;
    await actor.update({ "system.condition": Math.clamp(actor.system.condition - steps + more, 0, max),
      ...(((steps < 0) && data.flags?.[ID]?.persistent) ? holds : {}) });
  }
  if ( (steps < 0) && data.flags?.[ID]?.fromActor ) Hooks.callAll("saga.struck", actor, data.flags[ID].fromActor, data.origin ?? "");
  // What gives a mark up takes that mark off the creature.
  const f = data.flags?.[ID] ?? {};
  // Taken in place of something the same giver put there: that goes. (As if it had not been: nothing it does on ending happens.)
  if ( f.takesPlaceOf && keep ) {
    const gone = inPlaceOf(actor.effects, f.takesPlaceOf, f.fromActor).map(e => e.id);
    if ( gone.length ) await actor.deleteEmbeddedDocuments("ActiveEffect", gone, { sagaRenewed: true, sagaTaken: true, sagaKeep: true });
  }
  // Brought to the bottom of the track by it: another attitude, one step short of falling unconscious.
  // (The step short of unconscious is the rule's; the attitude is the GM's, told privately.)
  if ( f.bottomAttitude && (steps < 0) && ("attitude" in actor.system) && (actor.system.condition >= CONFIG.SAGA.conditionTrack.length - 1) ) {
    await actor.update({ "system.condition": CONFIG.SAGA.conditionTrack.length - 2 });
    const { noteAttitude } = await import("./attitude.mjs");
    await noteAttitude(actor, f.fromActor ? await fromUuid(f.fromActor) : null, { to: f.bottomAttitude, why: f.of || f.from || "" });
  }
  // Or this condition in place of unconscious, one step short of it (a poison that leaves its victim awake).
  if ( f.bottomStatus && (steps < 0) && (actor.system.condition >= CONFIG.SAGA.conditionTrack.length - 1) ) {
    await actor.update({ "system.condition": CONFIG.SAGA.conditionTrack.length - 2 });
    if ( !actor.statuses?.has(f.bottomStatus) ) await actor.toggleStatusEffect(f.bottomStatus, { active: true });
  }
  if ( f.endsMark ) {
    const gone = actor.effects.filter(e => (e.flags?.[ID]?.mark === f.endsMark) && (e.flags[ID].fromActor === f.fromActor) && (e.flags[ID].applies === "target") && !e.flags[ID].endsMark).map(e => e.id);
    if ( gone.length ) await actor.deleteEmbeddedDocuments("ActiveEffect", gone);
    // And whoever gave it up has none to place again until the encounter is over.
    const source = await fromUuid(f.fromActor);
    if ( source?.isOwner && !source.effects.some(e => e.active && (e.flags?.[ID]?.noMark === f.endsMark)) ) {
      await source.createEmbeddedDocuments("ActiveEffect", [{ name: game.i18n.format("SAGA.Effect.markGivenUp", { mark: f.endsMark }), img: "icons/svg/cancel.svg",
        description: game.i18n.localize("SAGA.Effect.markGivenUpText"), duration: { ...EFFECT_DURATIONS.encounter }, flags: { [ID]: { noMark: f.endsMark, modifiers: [], rules: [] } } }]);
    }
  }
  // Hit points given back, never above the maximum; and knocked prone, which lasts until the creature stands.
  // "@level" is the user's; "@target.level" is the one receiving it.
  const healed = (f.heal && actor.system.hp) ? Math.max(0, evalFormula(f.heal.formula, { ...f.heal.data, target: { level: actor.system.level, halfLevel: actor.system.halfLevel } })) : 0;
  if ( healed ) await actor.update({ "system.hp.value": Math.min(actor.system.hp.max, actor.system.hp.value + healed) });
  if ( f.prone && !actor.statuses?.has("prone") && !cannotFall(actor) ) { await actor.toggleStatusEffect("prone", { active: true }); tellFallen(actor); }
  if ( f.rerollsInitiative ) await (await import("./skilldeeds.mjs")).rerollInitiative(actor, f.rerollsInitiative, f.of ?? "");
  // What it takes off: conditions, hazards the creature carries, the mark of a persistent condition.
  for ( const id of (f.removes ?? []) ) if ( actor.statuses?.has(id) ) await actor.toggleStatusEffect(id, { active: false });
  if ( f.endsHazards?.length ) {
    const over = actor.effects.filter(e => [...(e.flags?.[ID]?.hazard?.system?.kinds ?? [])].some(kind => f.endsHazards.includes(kind))
      && ((f.hazardTotal === null) || (f.hazardTotal === undefined) || (f.hazardTotal >= Math.max(0, ...(e.flags[ID].hazard.system.skills ?? []).filter(s => s.skill === "treatInjury").map(s => s.dc)))));
    const lasting = over.filter(e => e.flags[ID].hazard.system?.persistent).map(e => e.flags[ID].hazard.name);
    if ( over.length ) await actor.deleteEmbeddedDocuments("ActiveEffect", over.map(e => e.id));
    if ( lasting.length && actor.system.conditionPersistent ) { const left = (actor.system.persistentFrom ?? []).filter(x => !lasting.includes(x));
      await actor.update({ "system.persistentFrom": left, "system.conditionPersistent": left.length > 0 }); }
  }
  if ( f.clearsPersistent && actor.system.conditionPersistent ) await actor.update({ "system.conditionPersistent": false, "system.persistentFrom": [] });
  // (What a hazard left on it until it is repaired goes with them: a ship strained by gravity. parts.mjs)
  // (Repaired although it was destroyed, by the GM's leave: it is that no longer.)
  if ( f.clearsPersistent && healed && actor.system.hasDroidSystems && actor.statuses?.has("dead") ) await actor.toggleStatusEffect("dead", { active: false });
  if ( f.clearsPersistent ) await (await import("./parts.mjs")).repairedNow(actor);
  if ( f.freesGrapple ) { const { slipFree } = await import("./grapple.mjs"); await slipFree(actor); }
  // Damage it deals at once, and a change in how the creature stands toward the party.
  if ( f.harm > 0 ) await applyDamageTo(actor, f.harm, { ...(f.harmKind ? { ...(["stun", "ion"].includes(f.harmKind) ? { kind: f.harmKind } : {}), types: [f.harmKind] } : {}), lessThreshold: f.harmLess ?? 0 });
  // A change of attitude is the GM's to make: they are told privately, toward whom, and why.
  if ( f.attitude && ("attitude" in actor.system) ) {
    const { noteAttitude, attitudeOf } = await import("./attitude.mjs"), toward = f.fromActor ? await fromUuid(f.fromActor) : null;
    // (A player's roll left out the modifier for the creature's attitude: the GM is told what it would have been.)
    const use = data.origin ? fromUuidSync(data.origin) : null, now = attitudeOf(actor, toward);
    const row = (!f.byGM && use) ? (use.system?.adjust ?? []).find(a => String(a.auto ?? "") === `attitude:${now}`) : null;
    const missed = (row && row.value) ? game.i18n.format("SAGA.Attitude.notCounted", { label: row.label, value: row.value > 0 ? `+${row.value}` : `\u2212${Math.abs(row.value)}` }) : "";
    // A note about the same two that still waits (the step the check itself gave): this one counts on from where that leaves
    // it, and the GM has one note for all of it where the earlier one can be taken away here.
    const waiting = pendingAttitude(game.messages?.contents ?? [], actor.uuid, toward?.uuid ?? "", Date.now());
    if ( waiting ) {
      const order = SAGA.attitudes, to = order[Math.clamp(Math.max(0, order.indexOf(waiting.flags[ID].attitudeNote.to)) + f.attitude, 0, order.length - 1)];
      if ( game.user.isGM ) await waiting.delete();
      await noteAttitude(actor, toward, { to, why: f.of || f.from || "", missed });
    }
    else await noteAttitude(actor, toward, { steps: f.attitude, why: f.of || f.from || "", missed });
  }
  // Counted to the turn of the creature it is on, when it says so.
  if ( (f.anchor === "recipient") && data.duration ) {
    const fight = fightOf(actor), mine = fight?.getCombatantsByActor(actor)[0];
    if ( mine ) data = { ...data, start: startFor(fight, mine) };
  }
  // A Force power used again on the same creature by the same user (kept going, or simply used again) renews
  // what it gave: the earlier one goes, so its duration starts over and nothing counts twice.
  if ( keep && (fromUuidSync(data.origin ?? "")?.type === "forcePower") ) {
    const earlier = actor.effects.filter(e => (e.origin === data.origin) && (e.name === data.name) && (e.flags?.[ID]?.fromActor === f.fromActor)).map(e => e.id);
    if ( earlier.length ) await actor.deleteEmbeddedDocuments("ActiveEffect", earlier, { sagaRenewed: true });
  }
  if ( keep && f.renews ) {
    const same = actor.effects.filter(e => (e.origin === data.origin) && (e.name === data.name) && (e.flags?.[ID]?.fromActor === f.fromActor));
    // Put on again it adds up, as far as it may.
    const n = f.stackTo ? Math.min(f.stackTo, (same[0]?.flags?.[ID]?.stacked ?? 0) + 1) : 1;
    if ( f.stackTo ) data = foundry.utils.mergeObject(data, { flags: { [ID]: { stacked: n, modifiers: f.modifiers.map(m => ({ ...m, value: m.value * n })), ...(f.reserve ? { reserve: { ...f.reserve, left: Math.min(f.stackTo, (same[0]?.flags?.[ID]?.reserve?.left ?? 0) + f.reserve.left) } } : {}) } } }, { inplace: false });
    if ( same.length ) await actor.deleteEmbeddedDocuments("ActiveEffect", same.map(e => e.id), { sagaRenewed: true });
  }
  // The same thing from the same giver, put on again: it is renewed, never there twice. (The earlier one goes as if it had not been: nothing it does on ending happens.)
  else if ( keep ) {
    const same = sameEffects(actor.effects, data).filter(e => !e.flags?.[ID]?.held).map(e => e.id);
    if ( same.length ) await actor.deleteEmbeddedDocuments("ActiveEffect", same, { sagaRenewed: true, sagaTaken: true, sagaKeep: true });
  }
  if ( keep ) await actor.createEmbeddedDocuments("ActiveEffect", [data]);
}

/** The newest note to the GM, not yet acted on and no older than a minute, that one creature should change its attitude toward one character (or everyone: ""). */
export const pendingAttitude = (messages, them, toward, now, within = 60000) => [...(messages ?? [])].reverse().find(m => { const n = m.flags?.[ID]?.attitudeNote;
  return !!n && !n.done && (n.them === them) && ((n.toward ?? "") === toward) && ((now - (m.timestamp ?? 0)) <= within); }) ?? null;

/** The effects a creature carries from one giver that go by a name: an item's, an effect's own, or the label after the item's name. */
export const inPlaceOf = (effects, name, giver) => { const want = String(name ?? "").trim().toLowerCase();
  return !want ? [] : [...(effects ?? [])].filter(e => { const f = e.flags?.[ID]; return !!f && (f.fromActor === giver) && [f.of, e.name, String(e.name ?? "").split(": ").slice(1).join(": ")].some(n => String(n ?? "").trim().toLowerCase() === want); }); };

/** What a creature an effect is aimed at is not, of what the effect asks of it (targetNeeds). `facts`: { flanked, darkSide, living, ally, enemy }. */
export const targetLacks = (needs, facts) => [...(needs ?? [])].filter(key => !facts?.[key]);

/** What is left of a creature's bonus hit points when the effect that gave so many ends. */
export const tempLeft = (temp, given) => Math.max(0, (temp ?? 0) - Math.max(0, given ?? 0));

/** The effects a creature carries that are this one already: of the same item, by the same name, from the same giver. */
export const sameEffects = (effects, data) => { const f = data?.flags?.[ID];
  return (!data?.origin || !f?.fromActor) ? [] : [...(effects ?? [])].filter(e => (e.origin === data.origin) && (e.name === data.name) && (e.flags?.[ID]?.fromActor === f.fromActor)); };

/** Whether a creature counts as in another's line of sight whatever stands between them: something that one put on it says so (seenByGiver). */
/**
 * Whether two can reach each other by comlink: each has a working one, and neither's communications are jammed.
 * @param {{comlink: boolean, jammed: boolean}} a
 * @param {{comlink: boolean, jammed: boolean}} b
 */
// (The craft whose com jammer reaches a craft: vehicle.mjs knows, and is loaded after this.)
let jammerOf = null;
globalThis.Hooks?.once?.("ready", () => import("./vehicle.mjs").then(m => { jammerOf = m.comJammer; }).catch(() => {}));
export const comlinkHolds = (a, b) => !!a?.comlink && !!b?.comlink && !a.jammed && !b.jammed;
/**
 * What a creature has for that: a working comlink on its body (something with the rule "comlink" that is not broken), and whether it
 * is jammed: something on it says so (the rule "commsJammed"), it is aboard a craft that a com jammer reaches, or it stands within the
 * reach of a jammer somebody on its scene has switched on (an effect with `jamsComms`, squares, on the one who carries the jammer).
 */
export const jammerNear = (mine, tokens = []) => !!mine && tokens.some(t => { const g = mine.parent?.grid?.size || 100, far = Math.hypot((t.x + ((t.width ?? 1) * g / 2)) - (mine.x + ((mine.width ?? 1) * g / 2)), (t.y + ((t.height ?? 1) * g / 2)) - (mine.y + ((mine.height ?? 1) * g / 2))) / g;
  return !!t.actor?.effects?.some(e => e.active && ((e.flags?.[ID]?.jamsComms ?? 0) > 0) && (far <= e.flags[ID].jamsComms)); });
export function comlinkOf(actor) {
  const works = i => !!i.system?.rules?.has?.("comlink") && !i.system.broken && !i.system.rejected && ((i.type === "droidSystem") || ["held", "worn", "carried"].includes(i.system.carry ?? "carried"));
  let craft = null;
  try { const uuid = actor?.flags?.[ID]?.vehicle; craft = uuid ? fromUuidSync(uuid) : null; } catch { craft = null; }
  return { comlink: [...(actor?.items ?? [])].some(works), jammed: !!actor?.system?.rules?.has?.("commsJammed") || !!(craft && jammerOf?.(craft)) || (mine => jammerNear(mine, [...(mine?.parent?.tokens ?? [])]))(tokenIn(actor)) };
}
export const countsSeen = (target, by) => !!by && !!target?.effects?.some(e => e.active && (e.flags?.[ID]?.seenBy === by.uuid) && (!e.flags[ID].needsComlink || comlinkHolds(comlinkOf(target), comlinkOf(by))));

/** Whether a creature is flat-footed against one attacker because of something that attacker put on it. */
export function flatFootedTo(target, attacker) {
  return !!target?.effects?.some(e => e.active && (e.flags?.[ID]?.flatFootedTo === attacker?.uuid));
}

/** Whether an effect bears on a roll with these tags: one tied to other powers or uses alone (onlyFor) does not. */
export function bearsOn(effect, tags = []) {
  const said = tags.map(t => String(t).trim().toLowerCase()), tied = (effect.flags?.[ID]?.modifiers ?? []).map(m => [...(m.onlyFor ?? [])].map(t => String(t).trim().toLowerCase()).filter(Boolean));
  return !tied.length || tied.some(list => !list.length || list.some(t => said.includes(t)));
}

/**
 * Whether an effect one roll uses up is about somebody's roll against its carrier (flat-footed to them, tumbled past) and not about
 * the carrier's own roll of that kind: it was put on a target or on enemies, and none of its amounts is one the carrier's roll reads.
 * @param {object} f     The effect's own flags
 * @param {string} kind  "attack", "attackAction" or "damage"
 */
export function opensCarrier(f, kind) {
  if ( f?.openToTarget || f?.flatFootedTo ) return true;
  if ( !["target", "enemies"].includes(f?.applies) ) return false;
  const own = (kind === "damage") ? /^damage\./ : /^(attack|damage|ignore)\./;
  return !(f.modifiers ?? []).some(m => own.test(m.target ?? ""));
}

/**
 * End what one roll uses up: the roller's own effects that last for one attack (or one damage roll) and counted
 * against the creature aimed at, and those the roller put on that creature for one attack.
 * @param {string} kind    "attack" or "damage"
 * @param {string[]} marks The marks on the creatures aimed at, as rollContext gives them
 */
/**
 * @returns {Promise<object[]>}  What the ended effects said of damage: an attack that used them up still deals it.
 */
export async function endSpentEffects(actor, kind, marks = [], { keep = false, ranged = null, tags = null } = {}) {
  const flag = e => e.flags?.[ID] ?? {};
  // (A bonus for melee attacks alone is not used by a ranged one, nor the other way round.)
  const fits = e => { if ( ranged === null ) return true; const t = (flag(e).modifiers ?? []).map(m => m.target ?? "").filter(Boolean);
    return !t.length || !t.every(x => x === (ranged ? "attack.melee" : "attack.ranged")); };
  // Put on a creature by another to open it to somebody: used up by that one's roll against it. What changes its carrier's own roll
  // (a bonus or penalty "on its next attack") is used up by the carrier's roll, whoever gave it.
  const onTarget = e => opensCarrier(flag(e), kind);
  // One tied to a marked creature is used only by a roll against that creature.
  const counted = e => { const tied = (flag(e).modifiers ?? []).filter(m => m.marked); return !tied.length || tied.some(m => marks.includes(m.markOf ? `${m.markOf}|${m.markedBy}` : m.markedBy)); };
  // One whose every line is against one creature (help with an attack on that enemy) is used only by a roll against that creature.
  const aimed = [...(game.user?.targets ?? [])].map(t => t.actor?.uuid).filter(Boolean);
  const forThese = e => { const lines = flag(e).modifiers ?? []; return !lines.length || !lines.every(m => m.versus && !String(m.versus).startsWith("!")) || lines.some(m => aimed.includes(m.versus)); };
  const ending = actor.effects.filter(e => e.active && ((flag(e).endsOn === kind) || ((kind === "attack") && (flag(e).endsOn === "attackOrCheck"))) && !onTarget(e) && counted(e) && forThese(e) && fits(e) && (!tags || bearsOn(e, tags)));
  const carried = ending.map(e => ({ name: e.name, ...((flag(e).amount > 0) ? { of: flag(e).of, amount: flag(e).amount } : {}), modifiers: (flag(e).modifiers ?? []).filter(m => /^(damage|ignore)\./.test(m.target ?? "")) })).filter(c => c.modifiers.length || c.amount);
  // (Asked only what they would carry to the damage roll: they are not yet used up.)
  if ( keep ) return carried;
  const mine = ending.map(e => e.id);
  // Those it was put on together lose it together.
  for ( const e of ending.filter(x => flag(x).endsTogether) ) for ( const them of new Set([...game.actors, ...((tokenIn(actor)?.parent ?? globalThis.canvas?.scene)?.tokens.map(t => t.actor) ?? [])]) ) {
    const ids = (them && (them !== actor)) ? them.effects.filter(x => (x.origin === e.origin) && (flag(x).fromActor === flag(e).fromActor) && flag(x).endsTogether).map(x => x.id) : [];
    if ( ids.length ) await relay("endEffects", { actor: them.uuid, ids });
  }
  if ( mine.length ) await actor.deleteEmbeddedDocuments("ActiveEffect", mine);
  for ( const token of game.user.targets ) {
    // (One that opens it to an ally of whoever put it there is used up by that ally.)
    const ids = token.actor?.effects.filter(e => e.active && (flag(e).endsOn === kind) && onTarget(e) && ((flag(e).flatFootedTo || flag(e).fromActor) === actor.uuid)).map(e => e.id) ?? [];
    if ( ids.length ) await relay("endEffects", { actor: token.actor.uuid, ids });
  }
  return carried;
}

/**
 * Use one of an item's effects.
 * On the user it applies at once. On others it applies at once to the user's targets when the user may
 * edit them all; otherwise it posts a chat card with a button for the GM or the creatures' owners.
 */
/**
 * Let the player point at a creature on the map: the cursor becomes a crosshair until a token is clicked.
 * Escape or the right button calls it off. The token picked becomes the player's target.
 * @returns {Promise<Token|null>} null: called off, or there is no map to point at
 */
let picking = null;
export function pickTarget(actor, what) {
  if ( !canvas?.ready || !canvas.tokens?.placeables.length ) return Promise.resolve(null);
  // One at a time: another still waiting for its click is called off.
  picking?.(null);
  const view = canvas.app.view, sheet = actor?.sheet?.rendered && !actor.sheet.minimized ? actor.sheet : null;
  return new Promise(resolve => {
    // The sheet is in the way of the map: out of it while pointing, and back after.
    sheet?.minimize();
    const note = ui.notifications.info(game.i18n.format("SAGA.Effect.pick", { name: what }), { permanent: true });
    document.body.classList.add("saga-picking");
    const done = token => {
      if ( picking === done ) picking = null;
      view.removeEventListener("pointerdown", onDown, true); window.removeEventListener("keydown", onKey, true); view.removeEventListener("contextmenu", onMenu, true);
      document.body.classList.remove("saga-picking");
      ui.notifications.remove?.(note);
      sheet?.maximize();
      if ( token ) token.setTarget(true, { releaseOthers: true });
      resolve(token ?? null);
    };
    const onDown = event => {
      event.preventDefault(); event.stopImmediatePropagation();
      if ( event.button !== 0 ) return done(null);
      const at = canvas.canvasCoordinatesFromClient({ x: event.clientX, y: event.clientY });
      const token = canvas.tokens.placeables.filter(t => t.visible && t.actor && t.bounds.contains(at.x, at.y)).at(-1);
      // A click on empty ground is a miss, not an answer: keep pointing.
      if ( token ) done(token);
    };
    const onMenu = event => { event.preventDefault(); event.stopImmediatePropagation(); };
    const onKey = event => { if ( event.key === "Escape" ) { event.preventDefault(); event.stopImmediatePropagation(); done(null); } };
    view.addEventListener("pointerdown", onDown, true); view.addEventListener("contextmenu", onMenu, true); window.addEventListener("keydown", onKey, true);
    picking = done;
  });
}

/** The amounts an effect may be used for, where it names them: "2, 5" is [2, 5]. Empty: any up to its limit. */
export const stepsOf = text => [...new Set(String(text ?? "").split(",").map(n => Math.floor(Number(n))).filter(n => n > 0))].sort((a, b) => a - b);

/** Ask for a number from 1 to max. Resolves to 0 when called off. */
export async function chooseAmount(title, max, start = 1) {
  const picked = await foundry.applications.api.DialogV2.prompt({
    window: { title },
    content: `<div class="form-group"><label>${game.i18n.format("SAGA.Effect.amountAsk", { max })}</label>
      <div class="form-fields"><range-picker name="amount" min="1" max="${max}" step="1" value="${start}"></range-picker></div></div>`,
    ok: { label: game.i18n.localize("SAGA.Effect.amountOk"), callback: (event, button) => Number(new foundry.applications.ux.FormDataExtended(button.form).object.amount) },
    rejectClose: false
  });
  return Math.clamp(Math.floor(Number(picked) || 0), 0, max);
}

/**
 * The effects of an actor's own items that ask for an amount and change a roll of these kinds: a roll's dialog
 * offers each as a number, so the trade is made where the roll is. "deltas" is what each amount does to the roll.
 */
export function tradesFor(actor, targets) {
  const spread = target => (target === "attack.all") ? ["attack.melee", "attack.ranged"] : (target === "defense.all") ? ["defense.reflex", "defense.fortitude", "defense.will"] : [target];
  const scores = Object.fromEntries(Object.entries(actor.system.abilities ?? {}).map(([key, a]) => [key, a.value]));
  const bare = name => name.replace(/ \(\d+\)$/, "");
  const out = [];
  for ( const item of actor.items ) {
    for ( const [index, def] of (item.system.effects ?? []).entries() ) {
      if ( !def.amountMax || (def.applies !== "self") || def.alongside || def.addTo ) continue;
      const mods = (def.modifiers ?? []).filter(m => spread(m.target).some(t => targets.includes(t)));
      if ( !mods.length ) continue;
      const numbers = sourceData(actor, item);
      const max = evalFormula(def.amountMax, numbers);
      if ( max < 1 ) continue;
      const name = effectName(item, def);
      const current = Math.max(0, ...actor.effects.filter(e => e.active && (e.origin === item.uuid) && e.flags?.[ID]?.amount && (bare(e.name) === name)).map(e => e.flags[ID].amount));
      const at = amount => {
        if ( !amount ) return 0;
        const totals = collectModifiers([{ name, system: { modifiers: mods.map(m => ({ ...plain(m), value: (m.value ?? 0) + evalFormula(m.formula, { ...numbers, amount }), formula: "" })) } }], undefined, { scores }).totals;
        return targets.reduce((sum, t) => sum + (totals[t] ?? 0), 0);
      };
      // Everything it would do at an amount, for a preview: plain totals, and what depends on the roll.
      const collect = amount => collectModifiers([{ name, system: { modifiers: (def.modifiers ?? []).map(m => ({ ...plain(m), value: (m.value ?? 0) + evalFormula(m.formula, { ...numbers, amount }), formula: "" })) } }], undefined, { scores });
      out.push({ item, index, name, max, steps: stepsOf(def.amountSteps).filter(n => n <= max), current: Math.min(current, max), action: def.action || item.system.action || "", deltas: Array.from({ length: max + 1 }, (unused, k) => at(k)), collect });
    }
  }
  return out;
}

/** Set one of those to an amount: 0 ends it, anything else uses the effect with that amount. */
export async function setTrade(actor, trade, amount) {
  if ( amount === trade.current ) return;
  if ( amount > 0 ) return useEffect(actor, trade.item, trade.index, { amount });
  const old = actor.effects.filter(e => (e.origin === trade.item.uuid) && e.flags?.[ID]?.amount).map(e => e.id);
  if ( old.length ) await actor.deleteEmbeddedDocuments("ActiveEffect", old);
}

/** This round, or this turn, of the fight under way. */
// (The fight is the creature's own: the one on screen is not to be had for a moment after any change to a fight.)
const momentOf = (per, actor = null) => { const c = fightOf(actor) ?? (game.combat?.started ? game.combat : null); return c ? (per === "round" ? `${c.id}.${c.round}` : `${c.id}.${c.round}.${c.turn}`) : `${Date.now()}`; };

/** How often one of an item's effects may still be used: null when it is not counted. */
export function usesOf(actor, item, index) {
  const def = item.system.effects?.[index];
  if ( !def?.uses ) return null;
  const max = Math.max(0, Math.floor(evalFormula(def.uses, sourceData(actor, item))));
  const key = def.usesKey || `e${index}`, had = item.getFlag(ID, `uses.${key}`);
  // Counted by the round or the turn: what was used in another one does not matter. (Out of a fight there are none.)
  const used = (!had || (["round", "turn"].includes(def.usesPer) && (had.at !== momentOf(def.usesPer, actor)))) ? 0 : (had.n ?? 0);
  return { key, max, used, left: max - used };
}

/** Those of the tokens aimed at that are not of the side an effect is for ("allies": its user's side; "enemies": any other). With no side known, none. */
export const wrongSide = (aimed, side, applies) => ((side === undefined) || (side === null)) ? [] : aimed.filter(t => { const theirs = (t.document ?? t).disposition; return (theirs !== undefined) && ((applies === "allies") !== (theirs === side)); });

/** Whether a creature is still up: not dead, not out, with hit points left. */
export const stillStands = actor => !!actor && !actor.statuses?.has?.("dead") && !actor.statuses?.has?.("unconscious") && !actor.system?.helpless && ((actor.system?.hp?.value ?? 1) > 0);

/** What kind of thing an actor is, for what is given to one kind only. */
export const kindOf = actor => (actor.type === "vehicle") ? "vehicle" : (actor.system.hasDroidSystems || actor.system.noConstitution || actor.system.rules?.has?.("repairedOnly")) ? "droid" : "living";

/** Whether nothing knocks a creature prone (an immunity of its own). */
export const cannotFall = actor => (actor?.items ?? []).some(i => i.system?.immune?.has?.("prone"));

/** Something knocked a creature prone: told to whatever of its own answers that. */
export const tellFallen = actor => import("./triggers.mjs").then(T => T.fire(actor, "knockedProne"));

/**
 * Whether a check of a skill uses up an effect that lasts until the next such check, by its modifiers: it has one for that skill;
 * and where each of those is a choice ticked on the roll (confirm), only when this roll counted it.
 */
export function spentByCheck(modifiers, skill, counted) {
  // (An ability check is told as "ability.<key>": only what is for that ability bears on it.)
  const bearing = (modifiers ?? []).filter(m => String(skill).startsWith("ability.") ? (m.target === skill) : [`skill.${skill}`, "skill.all"].includes(m.target));
  return !!bearing.length && (counted || !bearing.every(m => m.confirm));
}

/** A check was made: what lasted until the next check of that skill is used up. */
export async function endCheckEffects(actor, skill, sources = null) {
  if ( !actor?.isOwner ) return;
  // (What the check counted, by name: handed in, or read from the card of the check just made.)
  sources ??= [...(game.messages?.contents ?? [])].reverse().find(m => m.flags?.[ID]?.roll?.actor === actor.uuid)?.flags[ID].roll.sources ?? [];
  const gone = actor.effects.filter(e => ["check", "attackOrCheck"].includes(e.flags?.[ID]?.endsOn) && spentByCheck(e.flags[ID].modifiers, skill, sources.includes(e.name))).map(e => e.id);
  if ( gone.length ) await actor.deleteEmbeddedDocuments("ActiveEffect", gone);
}

export async function useEffect(actor, item, index, { amount: preset = 0, free = false, tokens = null, waive = false, given = null, endsOn = "", asTarget = false, alsoSelf = false, vars = {}, trigger = false, weapon = "", note = "", attacker = null } = {}) {
  let def = item.system.effects?.[index];
  // Gear that is not working (disabled by damage, or a stripping gone wrong) does nothing: a player is refused, the GM is told and may go on.
  // (A part of armor that is not working gives its wearer nothing either.)
  const suit = (item?.type === "upgrade") ? actor?.items?.get(item.system.fittedTo) : null;
  if ( !free && (suit?.type === "armor") && suit.system.broken ) { ui.notifications.warn(game.i18n.format("SAGA.Upgrade.brokenNoUse", { item: suit.name })); if ( !game.user.isGM ) return null; }
  if ( !free && !trigger && item?.system?.broken && ["weapon", "armor", "equipment"].includes(item.type) ) { ui.notifications.warn(game.i18n.format("SAGA.Upgrade.brokenNoUse", { item: item.name })); if ( !game.user.isGM ) return null; }
  // A check made once and kept (a haze): while its result is held the same press costs nothing and rolls nothing; it judges whoever is targeted now.
  const held = (!free && !trigger && def?.keepsResult) ? heldResult(actor, item) : null;
  if ( held ) return judgeByHeld(actor, item, held);
  // A zone marked on the map, or given up again.
  if ( !free && (def?.placesZone || def?.endsZone) ) return (await import("./zone.mjs")).useZone(actor, item, index);
  // Only in a state it names (light armor or none): a player is refused, the GM is told.
  if ( !free && !trigger && def?.needsState && !actor.system.states?.has(def.needsState) ) {
    ui.notifications.warn(game.i18n.format("SAGA.Effect.needsState", { name: item.name, state: game.i18n.localize(`SAGA.State.${def.needsState}`) }));
    if ( !game.user.isGM ) return false;
  }
  // Its mark still stands on somebody: not put on another (a player is refused, the GM is told).
  if ( !free && !trigger && def?.oneAtATime && (def.applies === "target") && markTaken(actor, item, def) ) {
    ui.notifications.warn(game.i18n.format("SAGA.Effect.markStands", { name: item.name }));
    if ( !game.user.isGM ) return false;
  }
  // Something that holds doses (a hypoinjector): which dose it gives, or one more put in (module/doses.mjs).
  if ( !trigger && (item?.system?.holdsDoses > 0) ) return (await import("./doses.mjs")).useDoses(actor, item);
  // In one of its weapon's forms alone, or only on somebody the thing itself holds: a player is refused, the GM is told and may go on.
  if ( !trigger && !free && def?.inForm && (item.type === "weapon") && (item.system.activeForm?.label !== def.inForm) ) { ui.notifications.warn(game.i18n.format("SAGA.Effect.otherForm", { name: effectName(item, def), form: def.inForm })); if ( !game.user.isGM ) return false; }
  if ( !trigger && !free && def?.heldByIt ) {
    const held = (await import("./grapple.mjs")).heldWith(actor, item), aimed = tokens ?? [...game.user.targets];
    if ( !aimed.length && (held.length === 1) ) tokens = [held[0].object ?? { actor: held[0].actor, document: held[0], id: held[0].id, name: held[0].name }];
    else if ( !aimed.length || aimed.some(t => !held.some(h => h.actor === t.actor)) ) { ui.notifications.warn(game.i18n.format("SAGA.Effect.notHeld", { name: item.name })); if ( !game.user.isGM ) return false; }
  }
  // Fixed to a door it cuts through; set up on the map to bank a shot off (module/cutter.mjs, module/bankshot.mjs).
  if ( def?.cuts > 0 ) return (await import("./cutter.mjs")).useCutter(actor, item, def);
  if ( def?.banks < 0 ) return (await import("./bankshot.mjs")).setUp(actor, item, def);
  // A tether fired at a point, ridden or let go (module/tether.mjs).
  if ( def?.tether > 0 ) return (await import("./tether.mjs")).useTether(actor, item, index, def);
  // A device put down on the map, or taken down again; a strip laid between two points (module/devices.mjs).
  if ( (def?.placeSide > 0) || (def?.placeWide > 0) ) return (await import("./devices.mjs")).useDevice(actor, item, def);
  if ( def?.placeSide > 0 ) {
    if ( !canvas?.ready ) return false;
    const { placeArea } = await import("./placement.mjs"), at = await placeArea({ kind: "square", radius: def.placeSide / 2, token: actor.getActiveTokens?.()[0]?.document ?? null, hint: game.i18n.format("SAGA.Device.place", { name: item.name }) });
    if ( !at ) return false;
    await relay("placeDevice", { scene: canvas.scene.id, centre: at.centre, side: def.placeSide, name: item.name, hazard: def.crossHazard ?? "", holds: !!def.holdsInside, text: def.text ?? "" });
    return true;
  }
  // A minion joins: picked from the compendium's nonheroic characters, up to its level.
  if ( def?.bringsMinion ) return (await import("./minions.mjs")).bringMinion(actor, item, def);
  // Another way of catching a second wind: chosen as one is caught.
  if ( def?.windShare && !trigger && !free ) return (await import("./damage.mjs")).catchSecondWind(actor);
  // One of its user's things is named their signature device. A talent chosen for this one is lent: chosen now, where it has not been.
  if ( def?.designates && !free ) return (await import("./techtraits.mjs")).designate(actor, item);
  // A language taken from the mind of the one it is used on: chosen among those that one has and its user has not, and had while it lasts.
  if ( def?.lendsLanguage ) {
    const them = (tokens?.[0] ?? [...(game.user.targets ?? [])][0])?.actor ?? null, name = them ? await (await import("./languages.mjs")).takeLanguage(actor, them) : null;
    if ( !name ) return false;
    def = { ...def, applies: "self", label: game.i18n.format("SAGA.Language.lent", { language: name }) }; vars = { ...vars, language: name }; tokens = [];
  }
  if ( String(def?.lendsTalent ?? "").startsWith("@picked") ) {
    const P = await import("./talentpicks.mjs"), lends = P.pickedName(def.lendsTalent, item.system.picked);
    if ( !lends ) return P.pickTalents(actor, item);
    def = { ...def, lendsTalent: lends, label: lends };
  }
  // One of its user's own talents of a tree is chosen, to give its bonuses with no type.
  if ( def?.untypes && !free ) return chooseUntyped(actor, item, def);
  // Priming a weapon: ready to fire once its wielder's next turn begins.
  if ( def?.primesWeapon && (item.type === "weapon") ) {
    if ( def.action && !free && !(await takeAction(actor, def.action, { what: effectName(item, def) })) ) return false;
    await item.setFlag(ID, "primed", { ready: !game.combat?.started });
    await foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), content: `<p>${foundry.utils.escapeHTML(game.i18n.format("SAGA.Item.primed", { name: actor.name, weapon: item.name }))}</p>` });
    return true;
  }
  // How it is used this time can change it: what it gives an attack lasts the whole attack action; what it
  // gives its user goes on the creature targeted.
  if ( def && endsOn && (def.endsOn === "attack") ) def = { ...def, endsOn };
  if ( def && asTarget && (def.applies === "self") ) def = { ...def, applies: "target" };
  if ( !def ) return;
  if ( actor.system.suspended?.has(item.id) ) return ui.notifications.warn(game.i18n.format("SAGA.Class.suspended", { names: item.name }));
  // An energy shield's own button switches the shield on, as its lamp does.
  if ( !free && !trigger && raisesShield(item, def) ) {
    const act = item.system.action || def.action;
    if ( act && !(await takeAction(actor, act, { times: item.system.actionTimes ?? 1, what: item.name, deed: "activate" })) ) return false;
    return raiseShield(item);
  }
  // A class's feature waits for its class level.
  if ( (def.fromLevel > 0) && (item.type === "class") && ((item.system.levels ?? 0) < def.fromLevel) ) return ui.notifications.warn(game.i18n.format("SAGA.Effect.notYet", { name: def.label || item.name, level: def.fromLevel }));
  // About one power alone: the one that set it off, or, used by hand, the latest one aimed at its user.
  if ( def.onePower || def.barsPower ) {
    const power = vars.power || (await import("./powerdeeds.mjs")).powerAnswered(actor)?.message.flags[ID].power.name || "";
    vars = { ...vars, power };
    if ( power ) def = { ...def, label: [def.label, power].filter(Boolean).join(": "), modifiers: def.onePower ? [...(def.modifiers ?? [])].map(m => ({ ...plain(m), onlyFor: [power] })) : def.modifiers };
  }
  // Something that holds so many uses (a tube, a power pack's worth): one must be left, or be put in.
  if ( !free && !(await loaded(actor, item)) ) return;
  // So many times an encounter (or a day): spent, it waits.
  const count = usesOf(actor, item, index);
  if ( !free && count && (count.left <= 0) ) return ui.notifications.warn(game.i18n.format("SAGA.Effect.usedUp", { name: def.label || item.name }));
  // The item itself is Used, and this takes one of its uses: a player is refused, the GM is told. (Another amount of a trade under way takes none.)
  if ( !free && !trigger && !preset && itemSpent(item, def) ) {
    ui.notifications.warn(game.i18n.format("SAGA.Effect.usedUp", { name: item.name }));
    if ( !game.user.isGM ) return false;
  }
  // A suit of armor to attune: there must be one, before it costs anything.
  if ( !free && def.attunesArmor && !(actor.itemTypes?.armor ?? []).some(a => !a.system.attuned && (a.system.armorType !== "shield")) ) return ui.notifications.warn(game.i18n.format("SAGA.Trigger.noArmor", { name: actor.name }));
  // A gun set up beside its user: where, before it costs anything.
  const spot = (!free && def?.placesGun) ? await (await import("./turret.mjs")).pointOut(actor, item) : null;
  if ( !free && def?.placesGun && !spot ) return false;
  // Not in the first round of a fight.
  if ( !free && def.notFirstRound && !((game.combat?.round ?? 0) > 1) ) return ui.notifications.warn(game.i18n.format("SAGA.Effect.notFirstRound", { name: def.label || item.name }));
  // A mark given up is not placed again while the encounter lasts.
  if ( (def.applies === "target") && !def.endsMark && actor.effects.some(e => e.active && (e.flags?.[ID]?.noMark === (def.marksAs || item.name))) ) {
    return ui.notifications.warn(game.i18n.format("SAGA.Effect.noMarkLeft", { name: def.label || item.name }));
  }
  // Something that goes on one creature, with none chosen: point at it on the map. Called off, nothing is used.
  if ( !free && !tokens && (def.applies === "target") && !game.user.targets.size && canvas?.ready && canvas.tokens?.placeables.length ) {
    if ( !(await pickTarget(actor, effectName(item, def))) ) return;
  }
  // Near enough, in sight, trained as it asks. (What something set off is given whoever did that.)
  if ( !free && !trigger && (def.applies === "target") && ((def.within > 0) || def.inSight || def.onlyTrained) ) {
    // (One that counts as in its user's sight, by something its user put on it, is not asked to be seen.)
    const aimed = (tokens ?? [...game.user.targets]).filter(t => t.actor && (t.actor !== actor)), { mayReach } = await import("./minddeeds.mjs");
    const seen = def.inSight ? aimed.filter(t => countsSeen(t.actor, actor)) : [];
    if ( !mayReach(actor, item, def, aimed.filter(t => !seen.includes(t))) || (seen.length && !mayReach(actor, item, { ...def, inSight: false }, seen)) ) return;
  }
  // What the creature it goes on must be: flanked by its user, touched by the dark side, living, of one side. A player is refused, the GM told.
  if ( !free && !trigger && (def.applies === "target") && [...(def.targetNeeds ?? [])].length ) {
    const me = tokenIn(actor);
    let short = false;
    for ( const t of (tokens ?? [...game.user.targets]).filter(t => t.actor && (t.actor !== actor)) ) {
      const doc = t.document ?? t, same = me ? (doc.disposition === me.disposition) : null;
      const lacks = targetLacks(def.targetNeeds, { flanked: !!me && !!doc?.parent && flankedBy(me, doc), darkSide: (t.actor.system.darkSideTargeted ?? t.actor.system.darkSide ?? 0) >= 1, living: kindOf(t.actor) === "living", ally: same !== false, enemy: same !== true });
      for ( const key of lacks ) ui.notifications.warn(`${item.name}: ${game.i18n.format(`SAGA.Effect.targetNot.${key}`, { name: t.name ?? doc.name, user: actor.name })}`);
      short ||= lacks.length > 0;
    }
    if ( short && !game.user.isGM ) return false;
  }
  // Help for a creature whose allies cannot aid it (Cast Suspicion): a player is refused, the GM told.
  if ( (def.modifiers ?? []).some(m => String(m.formula ?? "").includes("@aidMore")) ) {
    const barred = (tokens ?? [...game.user.targets]).filter(t => t.actor && (t.actor !== actor) && t.actor.system?.rules?.has("cannotBeAided"));
    for ( const t of barred ) ui.notifications.warn(game.i18n.format("SAGA.Situation.cannotBeAided", { name: t.name ?? t.document?.name ?? t.actor.name }));
    if ( barred.length && !game.user.isGM ) return false;
  }
  // Set off by one creature and going on another: the ally it was about, or one pointed at. Called off, nothing is used.
  const aimedFirst = tokens;
  // Pressed by hand and meant for one of a side: pointed at on the map, unless somebody was handed in. Called off, nothing is used.
  if ( ["ally", "enemy"].includes(def.landsOn) && !trigger && !free && !tokens && !def.alongside && (def.applies === "target") ) {
    // (The one creature of that side already targeted will do.)
    const me = tokenIn(actor), fits = t => !!t.actor && (t.actor !== actor) && !!me && ((def.landsOn === "ally") === (t.document.disposition === me.disposition));
    const had = [...game.user.targets].filter(fits), got = (had.length === 1) ? had[0] : await pickTarget(actor, effectName(item, def));
    if ( !got ) return;
    if ( me && ((def.landsOn === "ally") !== (got.document.disposition === me.disposition)) ) ui.notifications.warn(game.i18n.format((def.landsOn === "ally") ? "SAGA.Effect.notAlly" : "SAGA.Effect.notFoe", { name: got.name }));
    tokens = [got];
  }
  if ( def.landsOn && trigger ) {
    const about = (def.landsOn === "about") ? fromUuidSync(vars.about ?? "") : null, got = (def.landsOn === "about") ? null : await pickTarget(actor, effectName(item, def));
    const doc = tokenIn(about), me = tokenIn(actor);
    if ( !about && !got ) return;
    if ( got && me && ((def.landsOn === "ally") !== (got.document.disposition === me.disposition)) ) ui.notifications.warn(game.i18n.format((def.landsOn === "ally") ? "SAGA.Effect.notAlly" : "SAGA.Effect.notFoe", { name: got.name }));
    tokens = about ? [{ actor: about, document: doc, id: doc?.id ?? "", name: doc?.name ?? about.name }] : [got];
  }
  // What it asks of the creature it singles out (damaged by its user, in sight ...: marking.mjs): a player is refused, the GM is told.
  if ( [...(def.markNeeds ?? [])].length && !free && !trigger && (def.applies === "target") && !(await import("./marking.mjs")).mayMark(actor, item, def, tokens ?? [...game.user.targets]) ) return false;
  // An amount the user picks: asked for before anything is spent. Called off, nothing is used.
  let amount = 0;
  if ( def.amountMax ) {
    // (How far what this item already does has moved each ability score, its own earlier choice aside: that one is replaced.)
    const own = effectName(item, def), shifted = Object.fromEntries(Object.keys(SAGA.abilities).map(k => [k, actor.effects.filter(e => e.active && (e.origin === item.uuid) && (e.name.replace(/ \(\d+\)$/, "") !== own))
      .flatMap(e => e.flags?.[ID]?.modifiers ?? []).filter(m => m.target === `score.${k}`).reduce((n, m) => n + (m.value ?? 0), 0)]));
    const max = evalFormula(def.amountMax, { ...sourceData(actor, item), shifted });
    if ( max < 1 ) return ui.notifications.warn(game.i18n.format("SAGA.Effect.amountNone", { name: item.name }));
    const steps = stepsOf(def.amountSteps).filter(n => n <= max);
    amount = preset ? Math.clamp(Math.floor(preset), 1, max) : steps.length ? Number(await foundry.applications.api.DialogV2.wait({ window: { title: effectName(item, def) }, classes: ["saga", "saga-roll-window"], rejectClose: false, content: "",
      buttons: steps.map((n, i) => ({ action: `n${n}`, label: String(n), default: !i, callback: () => n })) })) || 0 : await chooseAmount(effectName(item, def), max);
    if ( !amount ) return;
  }
  if ( !free && def.needsEffect && !underAll(def.needsEffect, n => actor.effects.some(e => e.active && ((e.flags?.[ID]?.of === n) || e.name.toLowerCase().includes(n.toLowerCase())))) ) return ui.notifications.warn(game.i18n.format("SAGA.Effect.needsOther", { name: effectName(item, def), other: def.needsEffect }));
  // Only on one its user holds: said, not refused.
  if ( def.needsHold || def.trips || def.freeTrip || def.pulls || def.shoves ) {
    const G = await import("./grapple.mjs"), aimed = (tokens ?? [...game.user.targets]).map(t => t?.document ?? t).filter(t => t?.actor);
    if ( def.needsHold ) for ( const t of aimed.filter(t => !G.holdsOn(t.actor).some(e => e.flags?.[ID]?.hold?.by === actor.uuid)) ) ui.notifications.warn(game.i18n.format("SAGA.Grapple.notHeld", { name: t.name, by: actor.name }));
    // (With nothing else to it, what it costs is paid here.)
    const alone = !(def.modifiers?.length || def.text || def.damage || def.steps || def.statuses?.length || def.holds || def.turnDamage || def.turnSteps);
    if ( alone && aimed.length && def.action && !free && !(await takeAction(actor, def.action, { what: item.name })) ) return;
    for ( const t of aimed ) { if ( def.trips || def.freeTrip ) await G.freeTrip(actor, t, def.trips); if ( def.pulls ) await G.pull(actor, t, (def.pulls >= 99) ? 0 : def.pulls, { strength: !!def.pullsStrength, into: !!def.pullsInto }); if ( def.shoves ) await G.shove(actor, t, def.shoves); }
    if ( alone ) return true;
  }
  if ( def.stepsFormula ) def = { ...def, steps: evalFormula(def.stepsFormula, { ...sourceData(actor, item), amount }) };
  // Steps of its own that something of its user's makes fewer, so often.
  if ( (def.steps < 0) && (def.applies === "self") && !free ) {
    const less = (actor.system.modifiers?.reminders ?? []).find(r => (r.target === "effect.steps") && (!r.onlyFor?.length || r.onlyFor.some(t => [item.name, def.label ?? ""].map(x => x.trim().toLowerCase()).includes(t))) && !isSpent(actor, r));
    if ( less ) { def = { ...def, steps: Math.min(0, def.steps + less.value) }; await markUsed(actor, [less]); }
  }
  // So many rounds, worked out.
  if ( def.roundsFormula ) def = { ...def, rounds: Math.max(1, evalFormula(def.roundsFormula, sourceData(actor, item))) };
  // The square its user's next shot is judged from.
  if ( (def.shotFrom > 0) && !free ) {
    const mine = actor.token ?? actor.getActiveTokens?.(false, true)[0], { pickPlace } = await import("./triggers.mjs"), at = mine ? await pickPlace(mine, def.shotFrom, item.name) : null;
    if ( !at ) return;
    vars = { ...vars, shotFrom: { scene: mine.parent.id, x: at.x + (mine.parent.grid.size / 2), y: at.y + (mine.parent.grid.size / 2) } };
  }
  // The benefit of a talent or feat its carrier lacks: the thing itself is theirs while it lasts (see force.mjs).
  // A Force secret or technique of its user's own, lent as it is.
  let lore = "";
  if ( def.lendsLore ) {
    const never = [...(def.lendsNot ?? [])].map(n => n.trim().toLowerCase()), own = (actor.itemTypes?.[def.lendsLore] ?? []).filter(i => !i.flags?.[ID]?.fromEffect && !never.includes(i.name.trim().toLowerCase())), { pickFrom } = await import("./picker.mjs");
    if ( !own.length ) return ui.notifications.warn(game.i18n.format("SAGA.Effect.noLore", { name: actor.name }));
    const got = (own.length === 1) ? own[0] : await pickFrom(own.map(i => ({ id: i.id, name: i.name, img: i.img, words: i.system.power ?? "" })), { title: item.name });
    if ( !got ) return;
    lore = actor.items.get(got.id).uuid; def = { ...def, label: got.name };
  }
  // One skill, named as it is used: any of them, or one the creature it is aimed at is trained in.
  let skillTaken = "";
  if ( def.picksSkill || def.takesSkill ) {
    const { pickSkill } = await import("./skilldeeds.mjs"), from = (tokens ?? [...game.user.targets]).concat([...game.user.targets]).find(t => t.actor && (t.actor !== actor))?.actor;
    const keys = Object.keys(SAGA.skills).filter(k => !def.takesSkill || from?.system.skills?.[k]?.trained), key = await pickSkill(keys, item.name);
    if ( !key ) return false;
    if ( def.takesSkill ) skillTaken = key;
    def = { ...def, label: [def.label, game.i18n.localize(`SAGA.Skill.${key}`)].filter(Boolean).join(": "), modifiers: (def.modifiers ?? []).map(m => (m.target === "skill.@picked") ? { ...plain(m), target: `skill.${key}` } : m) };
  }
  // It goes on what its user rides.
  if ( def.onMount ) {
    const { mountOf } = await import("./riding.mjs"), mount = tokenOn(mountOf(actor), tokenIn(actor)?.parent ?? globalThis.canvas?.scene);
    if ( !mount ) return ui.notifications.warn(game.i18n.format("SAGA.Effect.noMount", { name: actor.name }));
    def = { ...def, applies: "target" }; tokens = [mount.object ?? mount];
  }
  if ( def.lendsTalent ) def = { ...def, text: [def.text, game.i18n.format("SAGA.Effect.lendsTalent", { name: def.lendsTalent })].filter(Boolean).join(" ") };
  // One that lends a talent of the user's: which is asked for now.
  if ( def.lendsFrom?.size || def.lendsFrom?.length ) {
    const own = (actor.itemTypes?.talent ?? []).filter(t => [...def.lendsFrom].includes(t.system.tree));
    if ( !own.length ) return ui.notifications.warn(game.i18n.format("SAGA.Effect.nothingToLend", { trees: [...def.lendsFrom].join(", ") }));
    const id = (own.length === 1) ? own[0].id : await foundry.applications.api.DialogV2.prompt({ window: { title: item.name }, rejectClose: false,
      content: `<div class="saga-roll-dialog"><div class="chips set">${own.map((t, i) => `<label class="saga-chip"><input type="radio" name="lent" value="${t.id}"${i ? "" : " checked"}><span>${foundry.utils.escapeHTML(t.name)}</span></label>`).join("")}</div></div>`,
      ok: { label: game.i18n.localize("SAGA.Effect.lend"), callback: (event, button) => button.form.elements.lent.value } });
    const lent = own.find(t => t.id === id);
    if ( !lent ) return;
    // (The talent itself is theirs while it lasts: its uses and effects with its numbers. See the lent thing in force.mjs.)
    def = { ...def, label: lent.name }; lore = lent.uuid;
  }
  // Whom it goes on: those handed in (a power's check picks who it beat), or whoever is targeted.
  // Everyone of a side within so many squares: measured, nobody has to be targeted.
  let around = null;
  if ( def.squad && (def.applies !== "self") ) {
    const S = await import("./allies.mjs"), { rideOf, aimAt } = await import("./triggers.mjs"), craft = (def.squad === "squadron") ? rideOf(actor) : null;
    around = await S.squadFor(actor, def.squad, S.mostOf(actor, item, def.squadMost), item.name);
    // (A squadron is its leader's craft and the others.)
    if ( craft ) around = [aimAt(craft), ...around];
    if ( !around.length ) return;
  }
  else if ( (def.within > 0) && ["allies", "enemies"].includes(def.applies) ) {
    // (Something else of its user's may make it reach farther.)
    const far = def.within + rollModifiers(actor.system.modifiers?.reminders ?? [], ["effect.within"], "", { tags: [item.name, def.label ?? ""].map(t => t.trim().toLowerCase()).filter(Boolean) }).bonus;
    around = (await import("./triggers.mjs")).nearTo((def.nearOther && tokens?.[0]?.actor) ? tokens[0].actor : actor, far, def.applies);
    // (Those near another creature: its user is not one of them, unless it says so.)
    if ( def.nearOther && tokens?.[0]?.actor && !def.alsoSelf ) around = around.filter(t => t.actor !== actor);
    // (And that creature itself, where it says so, while it still stands.)
    if ( def.nearOther && def.alsoTarget && tokens?.[0]?.actor && stillStands(tokens[0].actor) && !around.some(t => t.actor === tokens[0].actor) ) around = [tokens[0], ...around];
    // (What holds only while its giver is near reaches as much farther.)
    if ( far > def.within ) def = { ...def, modifiers: [...(def.modifiers ?? [])].map(m => (m.nearOnly === "giver") ? { ...plain(m), nearSquares: m.nearSquares + far - def.within } : m) };
  }
  // (Only those its user is hidden from: it has concealment from them as they stand, or its token is hidden and none of them has noticed it. With nobody such, nothing is given and no use is spent.)
  if ( around && def.onlyUnseenBy ) {
    const me = tokenIn(actor), { concealmentForTokens } = await import("./concealment.mjs"), doc = t => t.document ?? t;
    around = me ? around.filter(t => (me.hidden && !(me.flags?.[ID]?.noticedBy ?? []).includes(t.actor?.uuid)) || (concealmentForTokens(doc(t), me).level !== "none")) : [];
    if ( !around.length ) return false;
  }
  let aimedAt = (around ?? tokens ?? [...game.user.targets]).filter(token => token.actor);
  // For allies, or for enemies, and aimed by hand: one of the other side is not among them. A player's is left out; the GM is told.
  if ( !around && !tokens && !free && ["allies", "enemies"].includes(def.applies) ) {
    const me = tokenIn(actor), wrong = wrongSide(aimedAt, me?.disposition, def.applies);
    for ( const t of wrong ) ui.notifications.warn(game.i18n.format((def.applies === "allies") ? "SAGA.Effect.notAlly" : "SAGA.Effect.notFoe", { name: t.name }));
    if ( wrong.length && !game.user.isGM ) { aimedAt = aimedAt.filter(t => !wrong.includes(t)); if ( !aimedAt.length ) return false; }
  }
  // No more than so many of them: picked by name when there are more.
  if ( def.grantMost && !def.grantTo && ["allies", "enemies"].includes(def.applies) && !free ) {
    const S = await import("./allies.mjs");
    aimedAt = await S.pickSome(aimedAt, S.mostOf(actor, item, def.grantMost), def.label || item.name);
    if ( !aimedAt?.length ) return;
  }
  // Those aboard a craft in its place.
  if ( def.reachesCrew ) { const { listenersOf, aimAt } = await import("./triggers.mjs"); aimedAt = aimedAt.flatMap(t => (t.actor.type === "vehicle") ? listenersOf({ actor: t.actor }).map(aimAt) : [t]); }
  // Only those below half their hit points.
  if ( def.belowHalfOnly ) {
    aimedAt = aimedAt.filter(t => (t.actor.system.hp?.value ?? 0) < ((t.actor.system.hp?.max ?? 0) / 2));
    if ( !aimedAt.length ) return ui.notifications.warn(game.i18n.format("SAGA.Effect.noneBelowHalf", { name: def.label || item.name }));
  }
  // For creatures of one kind only: the rest get nothing of it.
  if ( def.onlyKind ) {
    // (Mechanical: a droid or a vehicle.)
    // (Round 9, L: what is for the living alone reaches droids too for one whose talent says so of this power: "effect.alsoDroids".)
    const droidsToo = (def.onlyKind === "living") && (((actor.system.modifiers?.totals?.["effect.alsoDroids"] ?? 0) + rollModifiers(actor.system.modifiers?.reminders ?? [], ["effect.alsoDroids"], "", { tags: [String(item?.name ?? "").toLowerCase()] }).bonus) > 0);
    const fits = a => (def.onlyKind === "mechanical") ? ["droid", "vehicle"].includes(kindOf(a)) : ((kindOf(a) === def.onlyKind) || (droidsToo && (kindOf(a) === "droid")));
    if ( def.applies === "self" ) { if ( !fits(actor) ) return false; }
    else {
      const right = aimedAt.filter(token => fits(token.actor));
      // (Used by hand on nobody it can do anything for: a player is refused before a use is spent, the GM is told and may go on.)
      if ( !free && !around && aimedAt.length && !right.length ) {
        ui.notifications.warn(game.i18n.format("SAGA.Effect.wrongKind", { name: def.label || item.name, kind: game.i18n.localize(`SAGA.Effect.onlyKinds.${def.onlyKind}`), who: aimedAt.map(t => t.name).join(", ") }));
        if ( !game.user.isGM ) return false;
      }
      else aimedAt = right;
      if ( free && !aimedAt.length ) return false;
    }
  }
  // Whoever is immune to what it is gets nothing of it (a droid and what works on minds, unless it is networked with its user).
  if ( (def.applies !== "self") && [...(def.strikeKinds ?? [])].length ) {
    const { immuneTo, immunitiesAgainst, immuneLine } = await import("./immunity.mjs");
    const proof = new Map(aimedAt.filter(t => t.actor !== actor).map(t => [t, immuneTo(immunitiesAgainst(t.actor, actor), [...def.strikeKinds])]).filter(([, entry]) => entry));
    for ( const [t, entry] of proof ) ui.notifications.info(immuneLine(t.name, entry));
    aimedAt = aimedAt.filter(t => !proof.has(t));
    if ( proof.size && !aimedAt.length ) return false;
  }
  // Nothing to one that does not see with eyes.
  if ( def.onlySighted ) {
    const { seesNot } = await import("./concealment.mjs"), blind = aimedAt.filter(t => seesNot(t.actor));
    if ( blind.length ) ui.notifications.info(game.i18n.format("SAGA.Effect.noEyes", { names: blind.map(t => t.name).join(", "), what: def.label || item.name }));
    aimedAt = aimedAt.filter(t => !blind.includes(t));
    if ( blind.length && !aimedAt.length ) return false;
  }
  // Only on those below its user's level, or on a craft with nobody aboard.
  if ( def.onlyLower || def.notCrewed ) aimedAt = aimedAt.filter(token => goesOn(def, { level: actor.system.level ?? 1 }, { level: token.actor.system.level ?? 0, crewed: (token.actor.type === "vehicle") && crewOf(token.actor).length > 0 }));
  // Once on each creature, so often. (Refused with a word; the others still have it.)
  const onceKey = a => `on${index}-${a.uuid.replaceAll(".", "_")}`;
  if ( def.oncePerTarget && !free ) {
    const had = aimedAt.filter(t => item.getFlag(ID, `uses.${onceKey(t.actor)}`));
    if ( had.length ) ui.notifications.warn(game.i18n.format("SAGA.Effect.hadAlready", { names: had.map(t => t.name).join(", "), what: def.label || item.name }));
    aimedAt = aimedAt.filter(t => !had.includes(t));
    if ( !aimedAt.length ) return false;
  }
  // It takes one of the uses of something else its user has, by name (a rage).
  if ( def.spendsUse && !free ) {
    const want = def.spendsUse.trim().toLowerCase(), it = actor.items.map(i => ({ i, at: (i.system.effects ?? []).findIndex(e => e.uses && ([i.name, e.label].some(x => String(x ?? "").trim().toLowerCase() === want))) })).find(x => x.at >= 0), count = it ? usesOf(actor, it.i, it.at) : null;
    // (None left: a player is refused, the GM is told and may go on.)
    const none = !count || (count.left < 1);
    if ( none ) { ui.notifications.warn(game.i18n.format("SAGA.Effect.usedUp", { name: def.spendsUse })); if ( !game.user.isGM ) return; }
    if ( !none ) await it.i.setFlag(ID, `uses.${count.key}`, { n: count.used + 1, per: it.i.system.effects[it.at].usesPer || "encounter", at: momentOf(it.i.system.effects[it.at].usesPer, actor) });
  }
  // What followers are worth to it: how many hold a ranged weapon and see the creature aimed at.
  const counted = (def.modifiers ?? []).some(m => String(m.formula).includes("@followersArmed"));
  if ( counted ) {
    vars = { ...vars, followersArmed: armedInSight(followersOf(actor), aimedAt[0]?.document ?? null).length };
    if ( !vars.followersArmed ) return ui.notifications.warn(game.i18n.format("SAGA.Follower.noneArmed", { name: def.label || item.name }));
  }
  if ( (def.modifiers ?? []).some(m => String(m.formula).includes("@followerStr")) ) vars = { ...vars, followerStr: Math.max(...followersOf(actor).map(a => a.system.abilities.str.mod), 0) };
  // Only with a follower of its user's next to the creature aimed at (of one species, where it names one): a player is refused, the GM is told and may go on. Its Strength is the one counted.
  if ( def.followerBeside ) {
    const { followersBeside } = await import("./deeds.mjs"), kind = String(def.followerSpecies ?? "").trim().toLowerCase(), them = aimedAt[0]?.actor ?? null;
    const near = them ? followersBeside(actor, them).filter(f => !kind || (f.itemTypes.species ?? []).some(s => s.name.trim().toLowerCase() === kind)) : [];
    if ( !near.length ) { ui.notifications.warn(game.i18n.format("SAGA.Follower.noneBeside", { name: def.label || item.name, kind: def.followerSpecies || game.i18n.localize("SAGA.Follower.aFollower"), target: aimedAt[0]?.name ?? game.i18n.localize("SAGA.Follower.theTarget") })); if ( !game.user.isGM ) return; }
    else vars = { ...vars, followerStr: Math.max(...near.map(a => a.system.abilities.str.mod)) };
  }
  let after = null, before = null;
  // (Set off by what was done to somebody and given to a side: "versus the target" is that somebody.)
  const doneTo = (trigger && ["allies", "enemies"].includes(def.applies) && tokens?.[0]?.actor) ? tokens[0].actor.uuid : (aimedAt[0]?.actor.uuid ?? "");
  let data = effectData(item, def, actor, { amount, vars, target: doneTo });
  const lend = d => {
    if ( def.lendsResult && vars.total ) foundry.utils.setProperty(d, `flags.${ID}.lentResult`, vars.total);
    if ( def.lendsResult && def.lendsDefense ) foundry.utils.setProperty(d, `flags.${ID}.lentFor`, def.lendsDefense);
    if ( lore ) foundry.utils.setProperty(d, `flags.${ID}.lendsItem`, lore);
    if ( skillTaken ) foundry.utils.setProperty(d, `flags.${ID}.trainsSkill`, skillTaken);
    if ( def.reserveForce > 0 ) foundry.utils.setProperty(d, `flags.${ID}.reserve`, { left: def.reserveForce, onlyFor: [...(def.reserveFor ?? [])].map(t => (t === "@chosenSkill") ? (item.system.chosenSkill || "?") : t).map(t => String(t).toLowerCase()) });
    if ( def.addsPower ) foundry.utils.setProperty(d, `flags.${ID}.addsPower`, { name: def.addsPower, oneUse: !!def.oneUse });
    if ( def.lendsTalent ) foundry.utils.setProperty(d, `flags.${ID}.lendsItem`, def.lendsTalent);
    return d;
  };
  lend(data);
  // (A Force power aimed at more than one: what its user has against the target holds against each.)
  if ( (item.type === "forcePower") && (def.applies === "self") && (aimedAt.length > 1) ) data.flags[ID].modifiers = data.flags[ID].modifiers.flatMap((m, i) => (def.modifiers[i]?.versus === "target") ? aimedAt.map(t => ({ ...m, versus: t.actor.uuid })) : [m]);
  const keep = lingers(def);
  const ofTotal = def.steps > 0 && vars.total && useMore(actor, item, "temp");
  const tempHp = ofTotal ? { formula: String(vars.total), data: {} } : def.tempHp ? { formula: def.tempHp, data: sourceData(actor, item) } : null;
  // A strike that may not be made on the one aimed at costs nothing.
  if ( !free && (def.strikes || def.strikeOnHit) ) {
    const them = [...(game.user.targets ?? [])].find(t => t.actor && (t.actor !== actor))?.actor;
    const refused = them ? await (await import("./triggers.mjs")).strikeRefused(actor, item, def, them) : null;
    if ( refused ) { ui.notifications.warn(refused); return false; }
  }
  // What it uses up besides. (Set off by what happened, that was paid as the offer was taken.)
  if ( !free && !trigger && (def.spendsPower || def.spendsCharge) && !(await (await import("./triggers.mjs")).payWith(actor, def)) ) return;
  // One weapon of its user's is chosen, and its bonuses are for that one.
  if ( def.marksWeapon && !free ) {
    const mine = (actor.itemTypes.weapon ?? []).filter(w => (w.system.carry !== "dropped") && !w.system.natural && ((def.marksWhich === "any") || ((def.marksWhich === "powered") ? onPower(w.system) : (!w.system.ranged && ((def.marksWhich !== "unpowered") || !onPower(w.system))))));
    if ( !mine.length ) return ui.notifications.warn(game.i18n.format(["any", "powered"].includes(def.marksWhich) ? "SAGA.Effect.noSuchWeapon" : "SAGA.Effect.noMelee", { name: actor.name }));
    const { pickFrom } = await import("./picker.mjs"), got = (mine.length === 1) ? mine[0] : await pickFrom(mine.map(w => ({ id: w.id, name: w.name, img: w.img, words: "" })), { title: item.name });
    if ( !got ) return;
    const chosen = actor.items.get(got.id);
    def = { ...def, label: [def.label, chosen.name].filter(Boolean).join(": "), modifiers: [...(def.modifiers ?? [])].map(m => ({ ...plain(m), weaponNames: [`id:${chosen.id}`] })) };
    data = lend(effectData(item, def, actor, { amount, vars, target: "" }));
    data.flags[ID].onWeapon = chosen.id;
    // (What other items add to it is for that weapon too.)
    for ( const m of data.flags[ID].modifiers ) if ( ![...(m.weaponNames ?? [])].length ) m.weaponNames = [`id:${chosen.id}`];
  }
  // A poison needs a blade in hand that takes it.
  if ( def.poisonAttack && !free && !(actor.itemTypes?.weapon ?? []).some((await import("./poison.mjs")).takesPoison) ) return ui.notifications.warn(game.i18n.format("SAGA.Effect.noBlade", { name: actor.name }));
  // A check of its user's decides it, by hand as when something sets it off. Failed, what it costs is spent all the same.
  let failed = false;
  if ( !free && !trigger && def.checkSkill && !["askAid", "groupCheck"].includes(def.grants) ) {
    const got = await (await import("./triggers.mjs")).checkFor(actor, item, def, vars, aimedAt[0]?.actor ?? null);
    if ( !got ) return;
    failed = !got.ok; vars = { ...vars, check: got.total };
    // What the same check does to those passed on the way.
    for ( const [i, e] of item.system.effects.entries() ) if ( (e.onWay > 0) && aimedAt[0] ) {
      const passed = (await import("./duel.mjs")).foesOnWay(actor, aimedAt[0].actor, e.onWay).filter(t => got.total >= (t.actor.system.defenses?.[def.checkVersus || "will"]?.total ?? 10));
      if ( passed.length ) await useEffect(actor, item, i, { free: true, tokens: passed });
    }
  }
  // Put into it on several turns running: this one is one of them. (Told before the action is spent.)
  const row = (!free && !trigger && (def.turnsRunning > 1) && game.combat?.started) ? (await import("./allies.mjs")).nextInRow(item.getFlag(ID, "row"), { fight: game.combat.id, round: game.combat.round }) : undefined;
  if ( row === null ) return ui.notifications.warn(game.i18n.format("SAGA.Effect.rowTwice", { name: item.name }));
  // The action it takes: the effect's own, or the item's.
  // Given by something already paid for (a power's check): no action of its own, and no use counted.
  if ( !free ) {
    // (Set off by what happened, it costs only what the effect itself says.)
    const eased = useAction(actor.system.modifiers?.reminders, trigger ? def.action : (def.action || item.system.action), [item.name, def.label ?? ""].map(t => t.trim().toLowerCase()).filter(Boolean));
    if ( !(await takeAction(actor, eased.kind, { times: (trigger || def.action) ? 1 : (item.system.actionTimes ?? 1), what: item.name })) ) return;
    if ( row ) {
      await item.setFlag(ID, "row", (row.n >= def.turnsRunning) ? { ...row, n: 0, round: -9 } : row);
      if ( row.n < def.turnsRunning ) return foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), content: `<p>${foundry.utils.escapeHTML(game.i18n.format("SAGA.Effect.rowNow", { name: item.name, n: row.n, most: def.turnsRunning }))}</p>` });
    }
    // (A Destiny Point of one's own.)
    if ( (def.cost === "destinyPoint") && ["talent", "feat", "class", "species"].includes(item.type) ) {
      const have = actor.system.destinyPoints?.value ?? 0;
      if ( have < 1 ) return ui.notifications.warn(game.i18n.localize("SAGA.Effect.noDestiny"));
      await actor.update({ "system.destinyPoints.value": have - 1 });
    }
    if ( (def.cost === "forcePoint") && (trigger || ["talent", "feat", "class", "species", "upgrade", "weapon"].includes(item.type)) ) { const { spendForcePoint } = await import("./forcepoints.mjs"); if ( !(await spendForcePoint(actor, { uncounted: !!def.uncountedWith && actor.items.some(i => i.name === def.uncountedWith), item })) ) return;
      if ( ["forceTechnique", "forceSecret"].includes(item.type) ) import("./triggers.mjs").then(T => T.tell(actor, null, ["lorePaid"], { tags: [item.name] }));
      // (One for each of the amount chosen.)
      for ( let n = 1; def.costEach && (n < amount); n++ ) if ( !(await spendForcePoint(actor, { item })) ) { amount = n; break; }
      // What its dice come to, for an effect whose amounts read it.
      if ( JSON.stringify(def).includes("@force\"") || /@force(?![A-Za-z])/.test(JSON.stringify(def)) ) {
        const { rollForceBonus } = await import("./forcepoints.mjs"), rolled = await rollForceBonus(actor);
        vars = { ...vars, force: rolled.bonus };
        await foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), content: `<p>${foundry.utils.escapeHTML(`${item.name}: ${rolled.line}`)}</p>` });
      } }
    // (Its check failed, and that does not count as its use.)
    if ( failed && def.keepsUse ) return false;
    if ( !countsApart(item, def) && !followsOwnUse(item, def) ) await spendItemUse(item);
    // (A d20 rolled now and kept: its number is part of its name.)
    if ( def.keepsDie ) { const n = await (await import("./minddeeds.mjs")).keepDie(actor, item); vars = { ...vars, keptDie: n }; def = { ...def, label: [def.label, n].filter(Boolean).join(": ") }; }
    await (await import("./example.mjs")).noteUse(actor, item);
    await (await import("./craftrules.mjs")).talentUsed(actor, item);
    // What it shows is the GM's to say: the GM is asked, and the answer goes to whoever plays the character.
    if ( def.gmTells ) await (await import("./learns.mjs")).askWhatIsLearned(actor, { name: effectName(item, def) }, null, { total: null, success: null, lines: [def.text].filter(Boolean) });
    // (Its amount is its item's uses from now on: set after the item's own use is counted.)
    if ( def.setsItemUses && amount ) await item.update({ "system.maxUses": amount, "system.usedCount": 0, "system.used": false, [`flags.${ID}.ritual`]: true });
    if ( count ) await item.setFlag(ID, `uses.${count.key}`, { n: count.used + 1, per: def.usesPer || "encounter", at: momentOf(def.usesPer, actor) });
    await spendLoad(actor, item);
    if ( def.oncePerTarget ) await item.update(Object.fromEntries(aimedAt.map(t => [`flags.${ID}.uses.${onceKey(t.actor)}`, { n: 1, per: def.usesPer || "encounter" }])));
    if ( failed ) return false;
    if ( spot ) setTimeout(async () => (await import("./turret.mjs")).setUp(actor, item, def, spot), 60);
    // A poison of its user's own making, on a blade in hand.
    if ( def.poisonAttack ) { await (await import("./poison.mjs")).coatOwn(actor, item, def); return true; }
    // What it gives besides: an attack, a move, a power back. Once the effect itself is in place.
    const other = aimedAt[0]?.actor ?? null, gifts = () => import("./triggers.mjs").then(T => T.giveBesides(actor, item, def, { other, weapon, note, attacker, vars: { ...vars, amount } }));
    if ( def.bladeOut || def.stopsMove || def.takesForce || def.pushesAround || def.placesBeyond || def.regainsUse || def.strikeOnHit || def.undoesSteps || def.raisesDarkSide || def.attunesArmor || [...(def.endsKinds ?? [])].length || def.grants || def.regains || def.pushes || def.pushesFormula || def.givesAction || def.restoresShield || def.makesRough || def.swaps || def.addsToRoll || def.negates || def.setsInitiative || def.swapsInitiative || def.makesReroll || def.undoesPush || def.forgetsRepeat || def.forgoesPowers || def.strikes || def.tellsGm || isDeed(def) || answersDamage(def) ) { if ( countsFirst(def) ) after = gifts; else if ( healsAfter(def) ) before = gifts; else setTimeout(gifts, 60); }
  }
  // An attack of its own: what it does waits for the attack to hit.
  if ( def.strikeOnHit && !free ) return true;
  if ( (vars.force !== undefined) || vars.keptDie ) data = lend(effectData(item, def, actor, { amount, vars, target: aimedAt[0]?.actor.uuid ?? "" }));
  // Chosen again, the new amount replaces the old one.
  const bare = name => name.replace(/ \(\d+\)$/, "");
  const replace = async made => {
    const old = actor.effects.filter(e => (e.origin === item.uuid) && e.flags?.[ID]?.amount && (bare(e.name) === bare(made.name))).map(e => e.id);
    if ( old.length ) await actor.deleteEmbeddedDocuments("ActiveEffect", old);
  };
  if ( amount && (def.applies === "self") ) await replace(data);
  // What the same item puts on its user at the same time (the price of what it gives someone else).
  for ( const [i, other] of (item.system.effects ?? []).entries() ) {
    if ( (i === index) || !goesAlong(other, def) ) continue;
    // (Or on everybody of a side near its user.)
    if ( ["allies", "enemies"].includes(other.applies) ) {
      const near = (await import("./triggers.mjs")).nearTo(actor, other.within || 999, other.applies).filter(t => t.document);
      if ( near.length ) await relay("applyEffects", { keep: true, tempHp: null, targets: near.map(t => ({ scene: t.document.parent.id, token: t.document.id, steps: other.steps ?? 0, data: effectData(item, other, actor, { amount, target: t.actor.uuid }) })) });
      continue;
    }
    // (Or on the creature it was used against; or on one of a side, pointed at now.)
    if ( other.applies === "target" ) {
      const name = effectName(item, other), got = other.landsOn ? await pickTarget(actor, name) : null, me = tokenIn(actor);
      if ( got && me && ["ally", "enemy"].includes(other.landsOn) && ((other.landsOn === "ally") !== (got.document.disposition === me.disposition)) ) ui.notifications.warn(game.i18n.format((other.landsOn === "ally") ? "SAGA.Effect.notAlly" : "SAGA.Effect.notFoe", { name: got.name }));
      if ( other.landsOn && !got ) continue;
      const onto = (got ? [got] : (aimedFirst ?? tokens ?? [...game.user.targets])).filter(t => t.actor && (t.actor !== actor) && t.document);
      if ( (other.markLimit > 0) && onto.length ) await trimMarks(actor, item, other, onto);
      if ( onto.length ) await relay("applyEffects", { keep: true, tempHp: null, targets: onto.map(t => ({ scene: t.document.parent.id, token: t.document.id, steps: 0, data: effectData(item, other, actor, { amount, target: t.actor.uuid }) })) });
      continue;
    }
    const made = effectData(item, other, actor, { amount, target: aimedAt[0]?.actor.uuid ?? "" });
    if ( amount ) await replace(made);
    await applyTo(actor, made, other.steps, lingers(other), other.tempHp ? { formula: other.tempHp, data: sourceData(actor, item) } : null);
    // (What it hands somebody besides: an action for an ally, a move.)
    if ( other.givesAction || other.grants || other.regains ) await (await import("./triggers.mjs")).giveBesides(actor, item, other, { other: aimedAt[0]?.actor ?? null, vars });
  }

  // What other items of its user's bring to whoever this one is used on.
  if ( !free ) for ( const own of actor.items ) if ( (own !== item) && !actor.system.suspended?.has?.(own.id) ) for ( const other of own.system.effects ?? [] ) {
    if ( !other.withItem || (other.withItem.trim().toLowerCase() !== item.name.toLowerCase()) ) continue;
    const onto = aimedAt.filter(t => t.actor && (t.actor !== actor) && t.document);
    if ( onto.length ) await relay("applyEffects", { keep: true, tempHp: null, targets: onto.map(t => ({ scene: t.document.parent.id, token: t.document.id, steps: 0, data: effectData(own, other, actor, { target: t.actor.uuid }) })) });
  }

  // What it does at once to one creature (steps, hit points given back) and what that costs its user, less what an
  // earlier working-out of the same roll already did: a total raised afterwards adds only the difference.
  const numbers = { ...sourceData(actor, item), ...vars, amount };
  // (Dice in an amount are rolled first; the rest is arithmetic.)
  const rolled = async formula => {
    let text = readyDice(formula, numbers);
    // (Rolled once for everyone one check was made on, where the check says so.)
    for ( const dice of (text.match(/\d+d\d+/g) ?? []) ) { const n = vars.dice?.[dice] ?? (await new foundry.dice.Roll(dice).evaluate()).total; if ( vars.dice ) vars.dice[dice] = n; text = text.replace(dice, String(n)); }
    return text;
  };
  const about = them => ({ level: them.system.level, halfLevel: them.system.halfLevel, conMod: them.system.abilities?.con?.mod ?? 0, strMod: them.system.abilities?.str?.mod ?? 0, darkSide: them.system.darkSide ?? 0, threshold: them.system.threshold?.total ?? 0,
    will: them.system.defenses?.will?.total ?? 0, reflex: them.system.defenses?.reflex?.total ?? 0, fortitude: them.system.defenses?.fortitude?.total ?? 0,
    hpMissing: Math.max(0, (them.system.hp?.max ?? 0) - (them.system.hp?.value ?? 0)) });
  const share = async them => {
    const key = (them === actor) ? "self" : (them.token?.id ?? them.id);
    const had = given?.[key] ?? { steps: 0, heal: 0, hurt: 0 };
    // Damage it deals, and attitude it moves: once for one roll, whatever is worked out again.
    const harm = (def.damage && !had.harm) ? Math.max(0, evalFormula(await rolled(def.damage), { ...numbers, target: about(them) })) : 0;
    const turn = def.attitude ? attitudeSteps(def, vars.over?.[them.uuid]) - (had.attitude ?? 0) : 0;
    const want = (def.steps ?? 0) + ((def.steps > 0) ? useMore(actor, item, "steps") : 0) + ((def.evasionLess && (def.steps < 0) && them.system.rules?.has("evasion")) ? 1 : 0);
    const steps = (!had.steps || (Math.sign(want - had.steps) === Math.sign(want))) ? want - had.steps : 0;
    const healed = def.heal ? Math.max(0, Math.floor(evalFormula(await rolled(def.heal), { ...numbers, target: about(them) }))) : 0;
    const heal = Math.max(0, healed + (healed ? await healMore(actor, item, vars, them) : 0) - had.heal);
    const cost = (def.userDamage && healed && !waive) ? Math.max(0, Math.floor(evalFormula(def.userDamage, { ...numbers, healed }))) : 0;
    const hurt = Math.max(0, cost - had.hurt);
    // (What it truly gave back, the creature's maximum allowing, is kept: it can be taken back.)
    const room = Math.max(0, (them.system.hp?.max ?? 0) - (them.system.hp?.value ?? 0));
    if ( given ) given[key] = { steps: had.steps + steps, heal: had.heal + heal, hurt: had.hurt + hurt, healed: (had.healed ?? 0) + Math.min(heal, room), harm: (had.harm ?? 0) + harm, attitude: (had.attitude ?? 0) + turn };
    return { steps, hurt, data: (def.heal || harm || turn) ? foundry.utils.mergeObject(data, { flags: { [ID]: { heal: heal ? { formula: String(heal), data: {} } : null, harm, attitude: turn } } }, { inplace: false }) : data };
  };
  if ( def.followersToo ) for ( const a of followersOf(actor) ) if ( tokenOn(a, tokenIn(actor)?.parent ?? globalThis.canvas?.scene) && !a.statuses.has("dead") ) await applyTo(a, data, def.steps, keep, tempHp);
  if ( def.letsGo ) for ( const h of marksHeld(actor, def.marksAs || item.name) ) await relay("endEffects", { actor: h.actor.uuid, ids: [h.e.id] });
  if ( before ) await before();
  if ( def.applies === "self" ) { const own = await share(actor), made = await applyTo(actor, own.data, own.steps, keep, tempHp); if ( after ) await after(); return made; }

  const targets = aimedAt;
  // A mark only so many creatures may carry at once: the oldest goes.
  if ( (def.markLimit > 0) && (def.applies === "target") && targets.length ) await trimMarks(actor, item, def, targets);
  const mine = targets.length && targets.every(token => token.actor.isOwner);
  const shares = [];
  for ( const token of targets ) {
    // (So many hours, by the one it goes on: none at all, and nothing is given.)
    const hours = def.hoursFormula ? Math.floor(evalFormula(def.hoursFormula, { ...numbers, target: about(token.actor) })) * Math.max(1, vars.lasts || 1) : null;
    if ( (hours !== null) && (hours < 1) ) continue;
    const s = await share(token.actor);
    shares.push({ token, ...s, ...(hours ? { data: foundry.utils.mergeObject(s.data, { duration: { value: hours, units: "hours", expiry: null } }, { inplace: false }) } : {}) });
  }
  // What giving costs its user: damage of its own, taken whole.
  const hurt = shares.reduce((sum, s) => sum + s.hurt, 0);
  if ( hurt ) {
    const before = actor.system.hp?.value ?? 0;
    // (A price paid, not a wound: it moves nobody down the condition track.)
    await applyDamageTo(actor, hurt, { ignoreDR: true, ignoreShield: true, noThreshold: true });
    if ( given ) given.hpLost = (given.hpLost ?? 0) + Math.max(0, before - (actor.system.hp?.value ?? 0));
  }
  // One the receiver pays for: a button for each of them.
  if ( def.theyPay && targets.length ) return offerPaid(actor, item, data, targets);
  if ( mine ) for ( const s of shares ) await applyTo(s.token.actor, s.data, s.steps, keep, tempHp);
  // Its user has it too, where the way it is used says so.
  if ( alsoSelf && !targets.some(token => token.actor === actor) ) await applyTo(actor, data, def.steps, keep, tempHp);

  // Given by a roll whose own card already says so, and put in place here: no second card.
  if ( (free || trigger) && mine ) return;
  // Given by a roll to creatures someone else runs: the roll has settled it, so the GM's client puts it in place.
  if ( (free || trigger || def.damage || def.attitude || (def.checkSkill && def.checkVersus)) && targets.length && !game.user.isGM && game.users.activeGM
    && await relay("applyEffects", { keep, tempHp, targets: shares.map(s => ({ scene: s.token.document.parent.id, token: s.token.id, actor: s.token.actor.uuid, data: s.data, steps: s.steps ?? 0 })) }) ) return;
  const who = game.i18n.localize(`SAGA.Effect.applies.${def.applies}`);
  const names = targets.map(token => foundry.utils.escapeHTML(token.name)).join(", ");
  const buttons = mine ? `<p class="saga-effect-done">${game.i18n.format("SAGA.Effect.applied", { names })}</p>` : `
    ${targets.length ? `<button type="button" data-saga-apply="targets">${game.i18n.format("SAGA.Effect.applyTargets", { names })}</button>` : ""}
    <button type="button" data-saga-apply="selected">${game.i18n.localize("SAGA.Effect.applySelected")}</button>`;
  return foundry.documents.ChatMessage.implementation.create({
    speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }),
    content: `<div class="saga-effect-card">
      <p><strong>${foundry.utils.escapeHTML(data.name)}</strong> <span class="who">${who}</span></p>
      ${data.description ? `<p>${foundry.utils.escapeHTML(data.description)}</p>` : ""}
      ${buttons}
    </div>`,
    flags: { [ID]: { effect: {
      data, steps: def.steps ?? 0, keep, tempHp,
      targets: targets.map(token => ({ scene: token.document.parent.id, token: token.id, actor: token.actor.uuid }))
    } } }
  });
}

/**
 * The action a Use costs, after whatever of its user's changes it: a line for uses (action.effect), or one for activating that
 * very thing by name (action.switch with onlyFor), which a talent that is activated with a Use answers to as well.
 */
export function useAction(reminders, kind, tags) {
  const eased = actionFor(reminders, "effect", kind, 1, { tags });
  return eased.source ? eased : actionFor((reminders ?? []).filter(r => r.onlyFor?.length), "switch", kind, 1, { tags });
}

/** Which of its user's own talents of a tree gives its bonuses with no type: picked, and kept until another is. */
async function chooseUntyped(actor, item, def) {
  const own = (actor.itemTypes?.talent ?? []).filter(t => (t.id !== item.id) && ((t.system.tree ?? "").toLowerCase() === def.untypes.trim().toLowerCase()));
  if ( !own.length ) return ui.notifications.warn(game.i18n.format("SAGA.Effect.nothingToLend", { trees: def.untypes }));
  const { pickFrom } = await import("./picker.mjs"), got = await pickFrom(own.map(t => ({ id: t.id, name: t.name, img: t.img, words: "" })), { title: item.name });
  if ( !got ) return;
  await item.setFlag(ID, "untypes", actor.items.get(got.id).name);
  ui.notifications.info(game.i18n.format("SAGA.Effect.untyped", { name: actor.items.get(got.id).name }));
}

/** What its receiver pays a Force Point for, as a reaction: offered in the chat to whoever plays them. */
function offerPaid(actor, item, data, targets) {
  const esc = foundry.utils.escapeHTML, own = (data.flags[ID].modifiers ?? []).some(m => m.target === "defense.@chosen");
  const labels = own ? ["reflex", "fortitude", "will"].map(k => [k, game.i18n.format("SAGA.Effect.payDefense", { defense: game.i18n.localize(`SAGA.Defense.${k}`) })]) : [["", game.i18n.localize("SAGA.Effect.pay")]];
  return foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }),
    content: `<div class="saga-effect-card"><p><strong>${esc(data.name)}</strong> <span class="who">${targets.map(t => esc(t.name)).join(", ")}</span></p>${data.description ? `<p>${esc(data.description)}</p>` : ""}
      ${labels.map(([k, label]) => `<button type="button" data-saga-pay="${k}">${esc(label)}</button>`).join("")}</div>`,
    flags: { [ID]: { effect: { data, steps: 0, keep: false, tempHp: null, targets: targets.map(t => ({ scene: t.document.parent.id, token: t.id })) } } } });
}

/** Everyone in view who carries a mark of this creature's: { actor, e }. */
export function marksHeld(actor, mark) {
  const out = [];
  // (On the scene the creature itself stands on, which need not be the one in view.)
  for ( const t of ((tokenIn(actor)?.parent ?? globalThis.canvas?.scene)?.tokens ?? []) ) for ( const e of (t.actor?.effects ?? []) ) {
    const f = e.flags?.[ID];
    if ( (f?.mark === mark) && (f.fromActor === actor.uuid) && (f.applies === "target") ) out.push({ actor: t.actor, e });
  }
  return out;
}
const safeActor = uuid => { try { return fromUuidSync(uuid); } catch { return null; } };
/** The result of an item's own check that its user still holds (kept by `keepsResult` for as long as the effect lasts). */
export const heldResult = (actor, item) => actor?.effects?.find(e => e.active && (e.flags?.[ID]?.heldResult?.item === item.id)) ?? null;
/** How a held result stands against a defense: it must equal or beat it. */
export const heldBeats = (total, defense) => Number.isFinite(total) && Number.isFinite(defense) && (total >= defense);

/** Those targeted now are judged by the result held: what the use does on a success goes on those it beats. Nothing is paid, nothing rolled. */
async function judgeByHeld(actor, item, held) {
  const h = held.flags[ID].heldResult, use = h.use ? await fromUuid(h.use) : null, say = (key, data) => game.i18n.format(`SAGA.Effect.${key}`, data);
  const them = [...game.user.targets].filter(t => t.actor && (t.actor !== actor) && !t.actor.effects.some(e => e.active && (e.origin === use?.uuid) && (e.flags?.[ID]?.fromActor === actor.uuid)));
  if ( !use || !them.length ) return ui.notifications.warn(say("heldNobody", { name: item.name, n: h.total }));
  const { applyByResult } = await import("./useresults.mjs"), key = use.system.defense || "will", lines = [];
  for ( const t of them ) {
    const defense = t.actor.system.defenses?.[key]?.total ?? 10, success = heldBeats(h.total, defense);
    await applyByResult(actor, use, { total: h.total, success, by: Math.abs(h.total - defense), tokens: [t] });
    lines.push(say(success ? "heldBeat" : "heldMissed", { name: t.name, n: h.total, defense, what: game.i18n.localize(`SAGA.Defense.${key}`) }));
  }
  return foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), content: `<p><strong>${foundry.utils.escapeHTML(item.name)}</strong></p>${lines.map(l => `<p>${foundry.utils.escapeHTML(l)}</p>`).join("")}` });
}

/** Whether an effect with no button of its own goes on with this one: any of its item's, or only the one it names (`alongsideOf`, by label). */
export const goesAlong = (other, def) => !!other?.alongside && ["self", "target", "allies", "enemies"].includes(other.applies) && (!other.alongsideOf || (other.alongsideOf.trim().toLowerCase() === String(def?.label ?? "").trim().toLowerCase()));

/** Whether a mark that goes on one creature at a time is taken: its bearer still stands, or it was just let go of. */
export const markTaken = (actor, item, def) => { const mark = def.marksAs || item.name;
  return actor.effects.some(e => e.active && (e.flags?.[ID]?.noMark === mark)) || marksHeld(actor, mark).some(h => !["dead", "unconscious"].some(s => h.actor.statuses?.has(s)) && !h.actor.system.helpless); };

/** Marks of one user's item beyond what it allows at once: the oldest are taken off. */
async function trimMarks(actor, item, def, targets) {
  const mark = def.marksAs || item.name, tags = [item.name, def.label ?? ""].map(t => String(t).trim().toLowerCase()).filter(Boolean);
  const limit = def.markLimit + Math.max(0, rollModifiers(actor.system.modifiers?.reminders ?? [], ["mark.more"], "", { tags }).bonus);
  const aimed = new Set(targets.map(t => t.actor?.uuid));
  const held = marksHeld(actor, mark).filter(h => !aimed.has(h.actor.uuid));
  held.sort((a, b) => (a.e._stats?.createdTime ?? 0) - (b.e._stats?.createdTime ?? 0));
  for ( const h of held.slice(0, Math.max(0, held.length + targets.length - limit)) ) await relay("endEffects", { actor: h.actor.uuid, ids: [h.e.id] });
}

/** Wire the buttons on an effect card. */
function onRenderChatMessage(message, html) {
  const stored = message.flags?.[ID]?.effect;
  if ( !stored ) return;
  for ( const button of html.querySelectorAll("[data-saga-pay]") ) {
    // (Theirs who has it offered; the GM may press it for anybody.)
    const them = stored.targets.map(t => game.scenes.get(t.scene)?.tokens.get(t.token)?.actor).filter(a => a?.isOwner);
    if ( !them.length ) { button.disabled = true; continue; }
    button.addEventListener("click", async () => {
      const { spendForcePoint } = await import("./forcepoints.mjs"), { takeAction } = await import("./turn.mjs");
      for ( const a of them ) {
        if ( a.effects.some(e => e.active && (e.flags?.[ID]?.paidFrom === message.id)) ) { ui.notifications.info(game.i18n.format("SAGA.Effect.paidAlready", { name: a.name, effect: stored.data.name })); continue; }
        if ( (a.system.forcePoints?.value ?? 0) < 1 ) { ui.notifications.warn(game.i18n.format("SAGA.Effect.payNone", { name: a.name })); continue; }
        if ( !(await takeAction(a, "reaction", { what: stored.data.name })) || !(await spendForcePoint(a)) ) continue;
        const data = foundry.utils.deepClone(stored.data);
        data.flags[ID].paidFrom = message.id;
        for ( const m of data.flags[ID].modifiers ?? [] ) if ( m.target === "defense.@chosen" ) m.target = `defense.${button.dataset.sagaPay}`;
        await applyTo(a, data, 0, true);
        ui.notifications.info(game.i18n.format("SAGA.Effect.appliedTo", { effect: data.name, names: a.name }));
      }
    });
  }
  for ( const button of html.querySelectorAll("[data-saga-apply]") ) {
    button.addEventListener("click", async () => {
      const actors = button.dataset.sagaApply === "targets"
        ? stored.targets.map(t => t.actor ? fromUuidSync(t.actor) : game.scenes.get(t.scene)?.tokens.get(t.token)?.actor)
        : canvas.tokens.controlled.map(token => token.actor);
      const allowed = [...new Set(actors.filter(actor => actor?.isOwner))];
      if ( !allowed.length ) return ui.notifications.warn("SAGA.Effect.nobody", { localize: true });
      for ( const actor of allowed ) await applyTo(actor, stored.data, stored.steps, stored.keep, stored.tempHp ?? null);
      ui.notifications.info(game.i18n.format("SAGA.Effect.appliedTo", {
        effect: stored.data.name, names: allowed.map(actor => actor.name).join(", ")
      }));
    });
  }
}

/**
 * Put a timed effect on a creature that comes from a rule of the game and not from one of its items
 * (the Reflex Defense penalty after a charge).
 * @param {Actor} actor
 * @param {object} o   { name, text, modifiers, duration: one of EFFECT_DURATIONS }
 */
export async function applyRuleEffect(actor, { name, text = "", modifiers = [], rules = [], duration = "round" }) {
  const data = { name, img: "icons/svg/aura.svg", description: text, flags: { [ID]: { modifiers, rules, from: actor.name, fromActor: actor.uuid, mark: name } } };
  const span = EFFECT_DURATIONS[duration];
  if ( span ) {
    data.duration = { ...span };
    const combat = fightOf(actor);
    const combatant = combat?.getCombatantsByActor(actor)[0];
    if ( combatant && ["turnStart", "turnEnd"].includes(span.expiry) ) data.start = startFor(combat, combatant);
  }
  return actor.createEmbeddedDocuments("ActiveEffect", [data]);
}

/**
 * What a check's result switches on, from what its use says.
 * @param {{name, text, dc: number|null, rules: string[], tiers: {dc, text, rules: string[], trained: boolean}[], trained: boolean}} spec
 * @returns {{name: string, text: string, rules: string[]}|null}
 */
export function gainsAt(spec, total) {
  if ( !spec ) return null;
  const reached = (spec.tiers ?? []).filter(t => (total >= t.dc) && (!t.trained || spec.trained)).sort((a, b) => a.dc - b.dc);
  const rules = [...new Set([...(((spec.dc !== null) && (spec.dc !== undefined) && (total >= spec.dc)) ? (spec.rules ?? []) : []), ...reached.flatMap(t => t.rules ?? [])])];
  return rules.length ? { name: spec.name, text: reached.at(-1)?.text || spec.text || "", rules } : null;
}

/** Put it on the creature until the start of its next turn, in place of what an earlier result of the same use gave. */
export async function applyGains(actor, spec, total) {
  if ( !spec ) return null;
  const gained = gainsAt(spec, total);
  const old = actor.effects.filter(e => (e.flags?.[ID]?.mark === spec.name) && e.flags[ID].rules?.length).map(e => e.id);
  if ( old.length ) await actor.deleteEmbeddedDocuments("ActiveEffect", old);
  if ( gained ) await applyRuleEffect(actor, { ...gained, duration: "round" });
  return gained;
}

/* -------------------------------------------- */
/*  Uses per encounter and per day              */
/* -------------------------------------------- */

/** Whether an effect's own count of uses is all that counts for it: its item's limit is then for the options among its modifiers (a rage beside a skill used untrained). */
export const countsApart = (item, def) => !!def?.uses && [...(item?.system?.modifiers ?? [])].some(m => m.per === "item");

/**
 * Whether an effect follows from the check its own item gives (set off by that use's success): the item's use went with the check,
 * so the effect is neither kept back by the item being Used nor counted again.
 */
export const followsOwnUse = (item, def) => (def?.trigger === "useSuccess") && [...(def.triggerTags ?? [])].some(key => [...(item?.system?.grantsUses ?? [])].includes(key));

/**
 * Whether an effect cannot be used because its item is Used up. Not where it follows from an effect paid for already, is counted
 * apart, sets the item's uses itself (a ritual), or is an energy shield (its use is spent as it is switched on).
 */
export const itemSpent = (item, def) => { const s = item?.system; return !!s?.limit && !!s.used && !def?.needsEffect && !def?.setsItemUses && !(s.shieldRating > 0) && !countsApart(item, def); };

/** Spend one of an item's own uses. It is Used once none are left. */
export async function spendItemUse(item) {
  if ( !item?.system.limit || item.system.used ) return;
  const count = (item.system.usedCount ?? 0) + 1;
  await item.update({ "system.usedCount": count, "system.used": count >= (item.system.maxUses ?? 1) });
}

/**
 * Gear that holds so many uses and is not switched on and off (fire paste's five, a stealth field generator's five): each use takes
 * one. Empty, the next of the stack is opened, or what fills it (a power pack) is used up for a full load, once its user agrees.
 * (What is switched on and off runs on its charges by the round: see charges.mjs.)
 */
const holdsUses = item => (item?.system?.charges > 0) && !item.system.activatable;
export async function loaded(actor, item) {
  // (A medicine none is left of: a player is refused, the GM is told.)
  if ( item?.system?.dose && (item.system.quantity <= 0) ) { ui.notifications.warn(game.i18n.format("SAGA.Stack.noneToGive", { name: item.name })); return game.user.isGM; }
  if ( !holdsUses(item) || (item.system.chargesLeft > 0) ) return true;
  const s = item.system, C = (key, data) => game.i18n.format(`SAGA.Charge.${key}`, data ?? {});
  if ( (s.quantity ?? 1) > 1 ) { await item.update({ "system.quantity": s.quantity - 1, "system.chargesLeft": s.charges }); return true; }
  const want = String(s.refillWith ?? "").trim().toLowerCase(), spare = want ? actor.items.find(i => (i.id !== item.id) && i.name.toLowerCase().includes(want) && ((i.system.quantity ?? 1) > 0)) : null;
  if ( !spare ) { ui.notifications.warn(C(want ? "emptyNoRefill" : "empty", { name: item.name, refill: s.refillWith })); return false; }
  const sure = await foundry.applications.api.DialogV2.confirm({ window: { title: item.name }, rejectClose: false, content: `<p>${foundry.utils.escapeHTML(C("refillAsk", { name: item.name, refill: spare.name }))}</p>` });
  if ( !sure ) return false;
  if ( (spare.system.quantity ?? 1) > 1 ) await spare.update({ "system.quantity": spare.system.quantity - 1 }); else await spare.delete();
  await item.update({ "system.chargesLeft": s.charges });
  return true;
}
async function spendLoad(actor, item) {
  // (One dose of a medicine is gone with each use.)
  if ( item?.system?.dose && actor.items.has(item.id) ) return item.update({ "system.quantity": Math.max(0, (item.system.quantity ?? 1) - 1) });
  if ( !holdsUses(item) || !actor.items.has(item.id) ) return;
  await item.update({ "system.chargesLeft": Math.max(0, (item.system.chargesLeft ?? 0) - 1) });
}

/** Has this option (one modifier of one item) been used as often as it may be? *//** Has this option (one modifier of one item) been used as often as it may be? */
export function isSpent(actor, option) {
  if ( option?.costsForce && !canPayForce(actor, actor.items.get(option.item)) ) return true;
  if ( !option?.per ) return false;
  const item = actor.items.get(option.item);
  if ( !item ) return false;
  if ( (option.per === "item") || (item.system.used && (option.per === item.system.limit)) ) return !!item.system.used;
  return (item.system.modifiers?.[option.index]?.used ?? 0) >= (option.max || 1);
}

/** Is the actor in a combat that has begun? Rounds and turns only exist there. */
function inCombat(actor) {
  return game.combats.some(combat => combat.started && (!!entryFor(combat, actor) || !!entryFor(combat, vehicleOf(actor))));
}

/** The lines of an item that count its own limit themselves: once a day, on a talent limited to the day. */
const ownCount = s => { const lines = [...(s?.modifiers ?? [])].filter(m => m.per); return (s?.limit && lines.length && lines.every(m => m.per === s.limit)) ? lines : []; };
/** Whether nothing of an item's limited use is left, whichever way it is counted. */
export const usedUp = item => { const lines = ownCount(item?.system); return !!item?.system?.used || (!!lines.length && lines.every(m => (m.used ?? 0) >= (m.max || 1))); };
/** All of an item's uses are ready again. */
export function giveBackUses(item) {
  const own = ownCount(item.system).length > 0, modifiers = own ? item.system.toObject().modifiers : null;
  if ( own ) for ( const m of modifiers ) if ( m.per ) m.used = 0;
  return item.update({ "system.used": false, "system.usedCount": 0, ...(own ? { "system.modifiers": modifiers } : {}) });
}

/** Count one use of each of these options. Those with no limit are ignored. */
export async function markUsed(actor, options) {
  const byItem = new Map(), dark = options.reduce((n, o) => n + (o?.raisesDark ?? 0), 0);
  if ( dark ) await actor.update({ "system.darkSide": (actor.system.darkSide ?? 0) + dark });
  for ( const o of options ) {
    if ( o?.item && (actor.items.get(o.item)?.type === "talent") ) await (await import("./craftrules.mjs")).talentUsed(actor, actor.items.get(o.item));
    if ( !o?.per ) continue;
    const item = actor.items.get(o.item);
    if ( !item ) continue;
    if ( o.per === "item" ) { await spendItemUse(item); continue; }
    // Outside a combat there are no rounds or turns to count against.
    if ( ["round", "turn"].includes(o.per) && !inCombat(actor) ) continue;
    if ( !byItem.has(item) ) byItem.set(item, item.system.toObject().modifiers);
    const modifier = byItem.get(item)[o.index];
    if ( modifier ) for ( const m of modifier.heirloom ? byItem.get(item).filter(x => x.heirloom && x.per) : [modifier] ) m.used = (m.used ?? 0) + 1;
  }
  for ( const [item, modifiers] of byItem ) await item.update({ "system.modifiers": modifiers });
}

/** Clear the uses counted on modifiers limited to one of these periods. */
async function clearUses(actor, spans) {
  for ( const item of actor.items ) {
    if ( !(item.system.modifiers ?? []).some(modifier => modifier.used && spans.includes(modifier.per)) ) continue;
    const modifiers = item.system.toObject().modifiers;
    for ( const modifier of modifiers ) if ( spans.includes(modifier.per) ) modifier.used = 0;
    await item.update({ "system.modifiers": modifiers });
  }
}

/**
 * The combat moved on. What is limited per turn is ready again for everyone; what is limited per round
 * is ready again for whoever's turn is starting.
 */
async function onCombatAdvance(combat, changed, options) {
  if ( !game.users.activeGM?.isSelf || !(("turn" in changed) || ("round" in changed)) ) return;
  // Once Foundry has had its turn at it: whatever is overdue goes.
  setTimeout(() => sweepOverdue(combat), 400);
  if ( options?.direction !== -1 ) await endTurn(combat);
  return beginTurn(combat);
}

/**
 * Remove effects counted in rounds of this fight whose time is up. Foundry clears them as their moment passes;
 * one it missed (the page was reloaded meanwhile) would otherwise stay for good.
 */
async function sweepOverdue(combat) {
  const at = [combat.round, combat.turn ?? 0];
  for ( const actor of fighters(combat) ) {
    const gone = actor.effects.filter(e => {
      const d = e.duration, st = e.start;
      const rounds = roundsOf(d);
      if ( !rounds || ((st?.combat?.id ?? st?.combat) !== combat.id) || (st.round === null) || (st.round === undefined) ) return false;
      const end = [st.round + rounds, st.turn ?? 0];
      const past = (at[0] > end[0]) || ((at[0] === end[0]) && (at[1] > end[1]));
      // Until the start of that turn: gone once it has begun. Until its end: gone once the next has.
      return past || ((d.expiry === "turnStart") && (at[0] === end[0]) && (at[1] === end[1]));
    }).map(e => e.id).filter(id => actor.effects.has(id));
    if ( gone.length ) try { await actor.deleteEmbeddedDocuments("ActiveEffect", gone); } catch { /* already cleared */ }
  }
}

/** A combatant's turn begins. */
/** A turn has ended: whoever just acted regains what its fast healing gives, while it lives. */
async function endTurn(combat) {
  const prev = combat.previous?.combatantId ? combat.combatants.get(combat.previous.combatantId) : null;
  const actor = prev?.actor, hp = actor?.system.hp;
  await followersHold(prev);
  // What it put on others for as long as it does nothing else is over once it has acted.
  if ( actor ) { const spent = { acted: !!(prev.getFlag(ID, "actions")?.log?.length || prev.getFlag(ID, "moved")), turn: turnMark(combat, combat.previous.round) };
    for ( const who of fighters(combat) ) { const ids = overOnceActed(who.effects, actor.uuid, spent).map(e => e.id); if ( ids.length ) await who.deleteEmbeddedDocuments("ActiveEffect", ids); } }
  for ( const who of groupOn(actor) ) if ( who.getFlag(ID, "maneuversBack") ) {
    await who.unsetFlag(ID, "maneuversBack");
    const spent = (who.itemTypes?.maneuver ?? []).filter(item => item.system.spent).map(item => ({ _id: item.id, "system.spent": false }));
    if ( spent.length ) await who.updateEmbeddedDocuments("Item", spent);
  }
  // Damage that was put off lands now; put off during this very turn, it waits for the next.
  for ( const e of (actor?.effects ?? []).filter(x => x.flags?.[ID]?.held) ) {
    const held = e.flags[ID].held;
    if ( held.ownTurn ) { await e.update({ [`flags.${ID}.held.ownTurn`]: false }); continue; }
    await e.delete();
    if ( held.kind === "effect" ) { await applyTo(actor, held.data, held.steps, held.keep, held.tempHp, { released: true }); continue; }
    if ( held.kind === "hazard" ) { const { applyHazard } = await import("./hazards.mjs"); await applyHazard(actor, held.hazard, held.r, { released: true }); continue; }
    const was = (actor.system.hp?.value ?? 0) + (actor.system.hp?.temp ?? 0);
    await applyDamageTo(actor, held.amount, held.opts ?? {});
    // What follows that weapon's damage follows it now.
    if ( held.opts?.source?.actor && (((actor.system.hp?.value ?? 0) + (actor.system.hp?.temp ?? 0)) < was) ) { const { ridersAfterDamage } = await import("./hazards.mjs"); await ridersAfterDamage(held.opts.source, actor); }
  }
  if ( !hp || actor.statuses?.has("dead") || (hp.value >= hp.max) ) return;
  const heals = Math.max(0, ...actor.items.filter(item => item.type === "trait").map(item => item.system.fastHealing ?? 0));
  if ( !heals ) return;
  const to = Math.min(hp.max, hp.value + heals);
  await actor.update({ "system.hp.value": to });
  await foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor, token: prev.token }),
    whisper: actor.hasPlayerOwner ? [] : game.users.filter(u => u.isGM).map(u => u.id),
    content: `<p>${foundry.utils.escapeHTML(game.i18n.format("SAGA.Trait.healed", { name: prev.name, healed: to - hp.value, hp: to, max: hp.max }))}</p>` });
}

/**
 * A leader's turn is over: each follower who was given no standard action fights defensively until the leader's next.
 * (It still strikes at whoever gives it the chance, at the penalty that goes with it.)
 */
async function followersHold(entry) {
  if ( !entry?.actor ) return;
  const led = ledOf(entry, entry.actor);
  for ( const actor of followersOf(entry.actor) ) {
    if ( led.acted[actor.id] || actor.system.helpless || actor.statuses?.has("dead") || !tokenOn(actor, entry.token?.parent) ) continue;
    await fightDefensively(actor);
  }
}

/** Fight defensively: a dodge bonus to Reflex Defense until the next turn, more of it with no attacks at all. */
export async function fightDefensively(actor, { total = false } = {}) {
  const rule = SAGA.fightDefensively[total ? "noAttacks" : "attacks"], name = game.i18n.localize(total ? "SAGA.Follower.totalDefense" : "SAGA.Follower.defending");
  const old = actor.effects.filter(e => e.flags?.[ID]?.defending).map(e => e.id);
  if ( old.length ) await actor.deleteEmbeddedDocuments("ActiveEffect", old);
  const line = (target, value, type = "") => ({ target, value, formula: "", type, condition: "", group: "", useSkill: "" });
  const [made] = await applyRuleEffect(actor, { name, text: total ? game.i18n.localize("SAGA.Follower.totalDefenseText") : "", modifiers: [
    line("defense.reflex", actor.system.skills?.acrobatics?.trained ? rule.trained : rule.reflex, "dodge"), ...(rule.attack ? [line("attack.all", rule.attack)] : [])] }) ?? [];
  await made?.setFlag(ID, "defending", true);
  return (await import("./triggers.mjs")).fire(actor, "defends");
}

/**
 * A character chooses to fight defensively: a standard action. Until their next turn they have the bonus for making
 * no attacks, with the attack penalty; the first attack they make brings the bonus down to what it is with attacks.
 */
export async function chooseDefense(actor) {
  if ( !(await takeAction(actor, "standard", { what: game.i18n.localize("SAGA.Follower.defending") })) ) return;
  const noAttacks = SAGA.fightDefensively.noAttacks, attacks = SAGA.fightDefensively.attacks, trained = !!actor.system.skills?.acrobatics?.trained;
  const old = actor.effects.filter(e => e.flags?.[ID]?.defending).map(e => e.id);
  if ( old.length ) await actor.deleteEmbeddedDocuments("ActiveEffect", old);
  const line = (target, value, type = "") => ({ target, value, formula: "", type, condition: "", group: "", useSkill: "" });
  const [made] = await applyRuleEffect(actor, { name: game.i18n.localize("SAGA.Follower.totalDefense"), text: game.i18n.localize("SAGA.Follower.defendText"),
    modifiers: [line("defense.reflex", trained ? noAttacks.trained : noAttacks.reflex, "dodge"), line("attack.all", attacks.attack)] }) ?? [];
  await made?.setFlag(ID, "defending", "total");
  return (await import("./triggers.mjs")).fire(actor, "defends");
}

/** The effects that are a condition by itself (set on the token, or by the surprise round), not what something put on the creature that carries the condition with it. */
export const ownStatusEffects = (effects, id) => [...(effects ?? [])].filter(e => e.statuses?.has?.(id) && !e.flags?.[ID]?.from);

/** A condition ends by itself (flat-footed, once the creature acts). One an effect carries lasts as long as that effect. */
async function endOwnStatus(actor, id) {
  const gone = actor?.statuses?.has(id) ? ownStatusEffects(actor.effects, id).map(e => e.id) : [];
  if ( gone.length ) await actor.deleteEmbeddedDocuments("ActiveEffect", gone);
}

async function beginTurn(combat) {
  const now = combat.combatant?.actor;
  // A weapon primed last turn, with no attack since: ready.
  for ( const w of (now?.itemTypes?.weapon ?? []) ) if ( w.getFlag(ID, "primed") && !w.getFlag(ID, "primed").ready && w.isOwner ) await w.setFlag(ID, "primed", { ready: true });
  // They have now acted in this fight: whatever looks for a target that has not yet acted stops finding them.
  if ( combat.combatant && !combat.combatant.getFlag(ID, "acted") ) await combat.combatant.setFlag(ID, "acted", true);
  await announceSurpriseTurn(combat);
  await beginTurnActions(combat);
  await beginTurnWaiting(combat);
  if ( combat.combatant?.getFlag(ID, "moved") ) await combat.combatant.unsetFlag(ID, "moved");
  // Where it starts from: how far it goes this turn is measured from here.
  { const c = combat.combatant, at = c?.token?._source; if ( at ) await c.setFlag(ID, "turnFrom", { x: at.x, y: at.y }); }
  await markTurn(combat);
  // What they are under, said as their turn begins.
  await remindTurn(combat);
  // Their turn has come: what is counted "since your last turn began" starts over.
  if ( now?.getFlag(ID, "repeats") ) await now.unsetFlag(ID, "repeats");
  // Their turn has come: no longer flat-footed.
  const acting = groupOn(now);
  for ( const actor of acting ) await endOwnStatus(actor, "flatFooted");
  for ( const actor of fighters(combat) ) {
    await clearUses(actor, acting.includes(actor) ? ["turn", "round"] : ["turn"]);
  }
}

/**
 * A new day or a new encounter, declared on the sheet: what lasted for that span is over. The world's clock need
 * not have moved. A new day also ends what lasted for the encounter, and lets failed checks be tried again,
 * all but those that may never be.
 */
export async function endSpan(actor, span = "encounter") {
  const day = span === "day";
  const gone = actor.effects.filter(e => (e.duration?.expiry === "combatEnd") || (day && (e.duration?.units === "hours"))).map(e => e.id);
  if ( gone.length ) await actor.deleteEmbeddedDocuments("ActiveEffect", gone);
  await (await import("./features.mjs")).clearLent(actor);
  const changes = {};
  // (A Force regimen may be done again, for its benefit or after failing it.)
  if ( day ) for ( const key of ["regimenAt", "regimenName", "regimenFailed"] ) if ( actor.flags?.[ID]?.[key] !== undefined ) changes[`flags.${ID}.${key}`] = new foundry.data.operators.ForcedDeletion();
  for ( const [key, tries] of Object.entries(actor.flags?.[ID]?.failed ?? {}) ) {
    for ( const [who, was] of Object.entries(tries ?? {}) ) {
      if ( (was?.wait === "never") || (!day && (was?.wait === "day")) ) continue;
      changes[`flags.${ID}.failed.${key}.${who}`] = new foundry.data.operators.ForcedDeletion();
    }
  }
  if ( Object.keys(changes).length ) await actor.update(changes);
}

/**
 * Make limited things ready again: everything once per encounter, and with span "day" everything once
 * per day as well. Covers items with a Ready/Used button and the options remembered by markUsed.
 */
export async function refreshUses(actor, span = "encounter") {
  const spans = span === "day" ? ["day", "encounter", "round", "turn"] : ["encounter", "round", "turn"];
  // Uses an effect of the item sets for the day (a ritual's): those left come back as Force Points, and there are none till it is done again.
  const ritual = item => (item.system.effects ?? []).some(e => e.setsItemUses);
  if ( span === "day" ) for ( const item of actor.items.filter(ritual) ) {
    const left = item.getFlag(ID, "ritual") ? Math.max(0, (item.system.maxUses ?? 1) - (item.system.usedCount ?? 0)) : 0;
    if ( left && actor.system.forcePoints ) {
      await actor.update({ "system.forcePoints.value": (actor.system.forcePoints.value ?? 0) + left });
      await foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), content: `<p>${foundry.utils.escapeHTML(game.i18n.format("SAGA.Effect.ritualBack", { name: item.name, n: left }))}</p>` });
    }
    await item.update({ "system.maxUses": 1, "system.usedCount": 1, "system.used": true, [`flags.${ID}.-=ritual`]: null });
  }
  const updates = actor.items.filter(item => !ritual(item) && (item.system.used || item.system.usedCount) && spans.includes(item.system.limit))
    .map(item => ({ _id: item.id, "system.used": false, ...(("usedCount" in item.system) ? { "system.usedCount": 0 } : {}) }));
  if ( updates.length ) await actor.updateEmbeddedDocuments("Item", updates);
  // Effects counted by the encounter or the day.
  for ( const item of actor.items ) {
    const gone = Object.entries(item.flags?.[ID]?.uses ?? {}).filter(([, u]) => spans.includes(u?.per ?? "encounter")).map(([key]) => key);
    if ( gone.length ) await item.update(Object.fromEntries(gone.map(key => [`flags.${ID}.uses.${key}`, new foundry.data.operators.ForcedDeletion()])));
  }
  await clearUses(actor, spans);
}

/**
 * Initiative is rolled for a creature: for it, a new encounter has begun, so whatever it had used
 * once per encounter is ready again. Rolling again in the same combat changes nothing.
 */
async function onInitiative(combatant, changed) {
  if ( !game.users.activeGM?.isSelf || !("initiative" in changed) || (changed.initiative === null) ) return;
  if ( combatant.getFlag(ID, "joined") ) return;
  // "tie" is their roll-off, should their check and their Initiative modifier both equal someone else's.
  await combatant.update({ [`flags.${ID}.joined`]: true, [`flags.${ID}.tie`]: Math.random() });
  if ( combatant.actor ) await refreshUses(combatant.actor, "encounter");
}

/**
 * A move of this turn was undone: what is left of the turn with so many squares moved in all (by cost, as Foundry's rolled-back path
 * has it). The move actions of the stretch of movement it belonged to that are no longer needed come back, the last one taken first;
 * a run wholly undone gives back the turn it took. Nothing is ever charged for an undo.
 * @param {object} pool   What is left of the turn (see turn.mjs)
 * @param {number} raw    Squares moved this turn after the undo
 * @param {number} speed  Squares one move action covers
 */
export function movementUndone(pool, raw, speed) {
  const moved = Math.max(0, Math.min(pool.moved ?? 0, raw - (pool.gifted ?? 0))), next = { ...pool, raw: Math.min(pool.raw ?? raw, raw), moved };
  if ( pool.running ) {
    if ( moved <= (pool.runFrom ?? 0) ) { for ( const slot of SLOTS ) next[slot] = (next[slot] ?? 0) + 1; next.running = false; }
    return next;
  }
  const start = pool.segStart ?? 0, needed = (moved > start) ? Math.ceil((moved - start) / Math.max(1, speed)) : 0, from = [pool.movedFrom ?? []].flat();
  let left = pool.segMoves ?? from.length;
  // (A move that was not paid for by an action of this turn, a follower's walk shared, has none to give back.)
  while ( left > needed ) { left--; const slot = from.length ? from.pop() : null; if ( slot ) next[slot] = (next[slot] ?? 0) + 1; }
  return { ...next, segStart: Math.min(start, moved), segMoves: left, movedFrom: from, moving: left ? !!pool.moving : false };
}

/** The token whose turn it is had a move undone (Foundry's own undo): the turn gets back what that move cost. */
async function movementBack(entry, token) {
  const pool = entry.getFlag(ID, "actions");
  if ( !tracking() || !pool ) return;
  const raw = Math.round((token.movementHistory ?? []).reduce((sum, w) => sum + (Number.isFinite(w.cost) ? w.cost : 0), 0) / (token.parent?.grid?.distance || 1));
  await entry.setFlag(ID, "actions", noted(pool, movementUndone(pool, raw, entry.actor?.system.movement?.total ?? entry.actor?.system.speed ?? 6)));
  if ( !raw && entry.getFlag(ID, "moved") ) await entry.unsetFlag(ID, "moved");
}

/** A round of a fight, to know again. */
const turnMark = (fight, round = fight?.round) => fight ? `${fight.id}.${round}` : "";

/** The effects among these that end with the turn just over: their giver took an action in it (`endsWhen`: "giverActs"), and it is not the turn they were given in. */
export const overOnceActed = (effects, giver, { acted = false, turn = "" } = {}) => acted ? endingWhen(effects, "giverActs").filter(e => (e.flags[ID].fromActor === giver) && (e.flags[ID].gaveIn !== turn)) : [];

/** The effects a creature carries that are over when it does this ("moves", "stands"). */
export const endingWhen = (effects, what) => [...(effects ?? [])].filter(e => [...(e.flags?.[ID]?.endsWhen ?? [])].includes(what));

/** A token moves on its own turn: remembered until its next turn starts, for whatever depends on having moved. */
async function onTokenMove(token, movement, options) {
  // (Pushed or carried somewhere, a creature has not moved.)
  if ( !game.users.activeGM?.isSelf || options?.sagaPushed || !wentSomewhere(movement) ) return;
  // A move taken back with Foundry's undo is no move: on its own turn, what it cost comes back.
  if ( options?.isUndo || (movement?.method === "undo") ) {
    const fight = [game.combat, ...game.combats].find(c => c?.started && c.combatants.some(x => x.tokenId === token.id)) ?? null;
    if ( fight?.combatant?.tokenId === token.id ) await movementBack(fight.combatant, token);
    return;
  }
  // What lasted only while it stayed where it was is over.
  { const gone = endingWhen(token.actor?.effects, "moves").map(e => e.id); if ( gone.length ) await token.actor.deleteEmbeddedDocuments("ActiveEffect", gone); }
  // (The fight it is in, whichever one the GM has open.)
  const leads = token.actor ? leaderOf(token.actor) : null, fight = [game.combat, ...game.combats].find(c => c?.started && c.combatants.some(x => (x.tokenId === token.id) || (leads && (x.actor === leads)))) ?? null;
  const now = fight?.combatant ?? null;
  if ( now && (now.tokenId === token.id) && !now.getFlag(ID, "moved") ) await now.setFlag(ID, "moved", true);
  // Whoever moves, on any turn: the round is remembered, for attackers that see only movement.
  const mover = now ? fight.combatants.find(c => c.tokenId === token.id) : null;
  if ( mover && (mover.getFlag(ID, "movedRound") !== fight.round) ) await mover.setFlag(ID, "movedRound", fight.round);
  // Moving on their own turn is a move action.
  if ( now && (now.tokenId === token.id) ) await (options?.sagaPaid ? movedPaid(now, movement) : takeMovement(now, movement));
  // So is a follower's, on its leader's.
  else if ( now && token.actor && (leaderOf(token.actor) === now.actor) ) await takeFollowerMovement(token, movement);
}

/** A combat begins: a new encounter, so whatever was used once per encounter outside it is ready. */
async function onCombatStart(combat) {
  if ( !game.users.activeGM?.isSelf ) return;
  // Only a fight that opens with a surprise round starts anyone flat-footed: then everyone is, until
  // their first turn. Whoever acts first acts at once. With no surprise round, everyone was ready.
  if ( combat.getFlag(ID, "surprise") ) {
    const turns = combat.turns;
    const first = turns[nextAwareTurn(turns.map(c => c.getFlag(ID, "aware") !== false), -1) ?? 0]?.actor, opening = groupOn(first);
    for ( const actor of fighters(combat) ) {
      if ( !opening.includes(actor) && (actor.type !== "vehicle") ) await actor.toggleStatusEffect("flatFooted", { active: true });
    }
    // (Caught by it, some have an answer: a Force Point, to act all the same.)
    const { fire } = await import("./triggers.mjs");
    for ( const c of turns ) if ( c.actor && (c.getFlag(ID, "aware") === false) ) await fire(c.actor, "surprised");
    // (Whoever rolled Initiative before it was known that the fight opens with a surprise round is told of it now: what of theirs
    // waits for Initiative in a surprise round could not have been offered at the roll.)
    const { tell } = await import("./triggers.mjs");
    for ( const c of turns ) if ( c.actor && (c.initiative !== null) && (c.getFlag(ID, "aware") !== false) ) await tell(c.actor, null, ["initiative"], { when: ["surpriseRound"], only: def => [...(def.triggerWhen ?? [])].includes("surpriseRound") });
  }
  // The one whose turn opens the fight has acted. (When that is not the first in the order, the move to
  // their turn says so by itself.)
  const opener = combat.turns[0];
  if ( opener && (opener.getFlag(ID, "aware") !== false) ) {
    await opener.setFlag(ID, "acted", true);
    if ( combat.getFlag(ID, "surprise") ) Hooks.once("updateCombat", () => announceSurpriseTurn(combat));
  }
  await markTurn(combat);
}

/** When a combat ends, everything limited to once per encounter is ready again for those who fought. */
async function onCombatEnd(combat) {
  if ( !game.users.activeGM?.isSelf ) return;
  const actors = fighters(combat);
  for ( const actor of actors ) {
    await refreshUses(actor, "encounter");
    // What lasted to somebody's next turn in this fight has no turn left to end on. (The fight being gone, only the
    // stored data still names it.)
    const brief = actor.effects.filter(e => (e._source.start?.combat === combat.id) && ["turnStart", "turnEnd"].includes(e.duration?.expiry) && ((roundsOf(e.duration) ?? ((Number(e.duration?.value) === 0) ? 0 : 2)) <= 1)).map(e => e.id);
    if ( brief.length ) try { await actor.deleteEmbeddedDocuments("ActiveEffect", brief); } catch { /* already cleared */ }
    await endOwnStatus(actor, "flatFooted");
    // An energy shield lasts to the end of the encounter it was switched on in.
    const shields = actor.items.filter(item => (item.type === "armor") && (item.system.shieldRating > 0) && item.system.active)
      .map(item => ({ _id: item.id, "system.active": false, "system.shieldCurrent": 0 }));
    if ( shields.length ) await actor.updateEmbeddedDocuments("Item", shields);
    // Bonus hit points left at the end of an encounter are lost.
    if ( actor.system.hp?.temp ) await actor.update({ "system.hp.temp": 0 });
    // A second wind can be caught again in the next encounter, if any are left today.
    if ( actor.system.secondWind?.spent ) await actor.update({ "system.secondWind.spent": false });
    if ( !actor.statuses?.has("dead") ) await (await import("./triggers.mjs")).fire(actor, "encounterEnd");
  }
}

/** The effects on an actor that carry modifiers, in the shape the modifier engine reads items in. */
/** The rules switched on by the effects an actor carries right now. */
export function effectRules(actor) {
  return (actor?.effects ?? []).filter(effect => effect.active).flatMap(effect => effect.flags?.[ID]?.rules ?? []);
}

/** The immunities the effects an actor carries right now give it, with the effect each is from. */
export function effectImmunities(actor) {
  return (actor?.effects ?? []).filter(effect => effect.active && effect.flags?.[ID]?.immune?.length)
    .map(effect => ({ name: effect.name, keys: effect.flags[ID].immune }));
}

/** The number chosen for the effect of the item of this name, while it is on the actor. 0 when it is not. */
export function amountOf(actor, name) {
  return Math.max(0, ...actor.effects.filter(e => e.active && (e.flags?.[ID]?.of === name)).map(e => e.flags[ID].amount ?? 0));
}

export function effectSources(actor) {
  return (actor?.effects ?? []).filter(effect => effect.active && effect.flags?.[ID]?.modifiers?.length)
    .map(effect => ({ name: effect.name, of: effect.flags[ID].of ?? "", giver: effect.flags[ID].fromActor ?? "", system: { modifiers: effect.flags[ID].modifiers } }));
}
