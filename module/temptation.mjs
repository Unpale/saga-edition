/**
 * The pull of the dark side: four optional rules, each a world setting and off by default (registered in forcepoints.mjs).
 *
 *     resistDarkSide  A character whose Dark Side Score is over half their Wisdom may make a Wisdom check, DC 5 + the score, each time it would rise.
 *                     The score rises first, wherever that comes from, and a card offers the check that takes it back.
 *     borrowDarkness  A Force-sensitive spends a Force Point for a dark side power, or a talent of SAGA.temptingTrees, until the encounter ends. A power used is
 *                     not regained. When it ends, the Dark Side Score rises by 1 for each talent.
 *     helpingHand     Persuasion against somebody's Will Defense and Dark Side Score: the skill use "persuasion-turn-from-the-dark" (its fields lowersDarkSide
 *                     and oncePerLevel are answered here).
 *     slowAtonement   Lowering the score with a Force Point takes a day, and is done once at each level (forcepoints.mjs).
 *
 * On the actor: the flags "borrowed" (how many talents), "levelUse" (by the use's key, the level it was last made on them) and "atoned" (the level).
 */
import { SAGA } from "./config.mjs";
import { NEED_INDEX, needsOf, needsUnmet, needWords, needsWho, knowsName } from "./needs.mjs";
import { onRelay, relay } from "./relay.mjs";

const ID = "saga-edition";
const T = (key, data) => data ? game.i18n.format(`SAGA.Temptation.${key}`, data) : game.i18n.localize(`SAGA.Temptation.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const low = text => String(text ?? "").trim().toLowerCase();
const Chat = () => foundry.documents.ChatMessage.implementation;
const say = (actor, text) => Chat().create({ speaker: Chat().getSpeaker({ actor }), content: `<p>${esc(text)}</p>` });
const fighting = actor => !!game.combat?.started && game.combat.combatants.some(c => c.actor === actor);

/* ---- Pure parts ---- */

/** The DC to keep the score from rising, or 0 when there is no check: the score is half their Wisdom or less, or they are lost to it already. */
export const resistDc = (score, wisdom) => ((score * 2 > wisdom) && (score < wisdom)) ? 5 + score : 0;

/** Of some talents, those that may be borrowed: of the trees, not known yet (unless it may be taken again), and with what it is built on known. */
export function borrowable(talents, known) {
  const trees = new Set(SAGA.temptingTrees.map(low)), has = new Set([...known].map(low));
  return talents.filter(t => trees.has(low(t.system.tree)) && (t.system.repeatable || !has.has(low(t.name))) && [...(t.system.prerequisites ?? [])].every(n => knowsName(known, n)));
}

/** Whether something done once at each level may be done now. last: the level it was last done at. */
export const thisLevel = (last, level) => (last ?? 0) < level;

/* ---- Resisting ---- */

async function offerResist(actor, was, n) {
  const dc = resistDc(was, actor.system.abilities?.wis?.value ?? 10);
  if ( !dc ) return;
  return Chat().create({ speaker: Chat().getSpeaker({ actor }), flags: { [ID]: { resist: { actor: actor.uuid, n, dc } } },
    content: `<div class="saga-effect-card"><p>${esc(T("pull", { name: actor.name, score: was + n }))}</p><button type="button" data-saga-resist="1"><i class="fa-solid fa-dice-d20" inert></i> ${esc(T("resist", { dc }))}</button></div>` });
}

async function resist(actor, card) {
  const r = card.flags[ID].resist, s = actor.system, { promptCheck } = await import("./rolls.mjs");
  const use = { take10: false, take20: false, tags: [], resolve: () => ({ dc: r.dc, notes: [] }) }, stood = await (await import("./skilluse.mjs")).rollStandIn(actor, "ability.wis", { use });
  const message = (stood !== undefined) ? stood : await promptCheck(actor, { mod: s.abilities.wis.mod + s.conditionPenalty + (s.modifiers.totals["ability.wis"] ?? 0), flavor: game.i18n.format("SAGA.Roll.AbilityCheck", { ability: game.i18n.localize(SAGA.abilities.wis) }),
    targets: ["ability.wis"], use });
  if ( !message ) return false;
  await message.update({ [`flags.${ID}.resists`]: { actor: actor.uuid, n: r.n, dc: r.dc } });
  if ( card.canUserModify(game.user, "update") ) await card.update({ [`flags.${ID}.resist.done`]: true });
  return true;
}

/** The check stands: the score goes back. Looked at again when a Force Point or a reroll changes the total. */
async function settleResist(message) {
  const r = message.flags?.[ID]?.resists, total = message.flags?.[ID]?.roll?.total ?? 0;
  if ( !r || r.done || (total < r.dc) ) return;
  const actor = await fromUuid(r.actor);
  if ( !actor?.isOwner ) return;
  await message.update({ [`flags.${ID}.resists.done`]: true });
  const score = Math.max(0, (actor.system.darkSide ?? 0) - r.n);
  await actor.update({ "system.darkSide": score });
  return say(actor, T("resisted", { name: actor.name, score }));
}

/* ---- Borrowing ---- */

const isBorrowed = item => !!item.flags?.[ID]?.borrowed;

/** What the Force tab shows of it. Null: nothing to show. */
export function borrowContext(actor) {
  const list = actor.items.filter(isBorrowed), on = !!SAGA.options?.borrowDarkness && !!actor.system.rules?.has("forceSensitivity");
  if ( !on && !list.length ) return null;
  return { on, list: list.map(i => ({ name: i.name, img: i.img, kind: game.i18n.localize(`TYPES.Item.${i.type}`), used: !!i.system.spent })), end: !!list.length && !fighting(actor) };
}

async function borrow(actor) {
  if ( (actor.system.forcePoints?.value ?? 0) < 1 ) return ui.notifications.warn("SAGA.Force.none", { localize: true });
  const { every, openTo, lostPowers, taughtTo } = await import("./holocron.mjs"), { pickFrom } = await import("./picker.mjs");
  const powers = openTo((await every("forcePower", "force-powers", ["system.descriptors"])).filter(e => [...(e.system.descriptors ?? [])].includes("darkSide")), lostPowers(), taughtTo(actor));
  const talents = borrowable(await every("talent", "talents", ["system.tree", ...NEED_INDEX, "system.repeatable"]), needsWho(actor).names), who = needsWho(actor);
  const words = (...w) => w.filter(Boolean).join(" · ");
  const got = await pickFrom([...powers.map(e => ({ ...e, words: game.i18n.localize("TYPES.Item.forcePower") })),
    ...talents.map(e => ({ ...e, words: words(game.i18n.localize("TYPES.Item.talent"), e.system.tree, ...needWords(needsUnmet(needsOf(e.system), who)), e.system.requirements) }))], { title: T("borrow") });
  if ( !got ) return;
  const { spendForcePoint } = await import("./forcepoints.mjs");
  if ( !(await spendForcePoint(actor)) ) return;
  const data = (await fromUuid(got.id)).toObject(), talent = data.type === "talent";
  delete data._id; delete data.folder; delete data.ownership;
  if ( !talent ) data.system.spent = false;
  foundry.utils.setProperty(data, `flags.${ID}.borrowed`, true);
  await actor.createEmbeddedDocuments("Item", [data]);
  if ( talent ) await actor.setFlag(ID, "borrowed", (actor.getFlag(ID, "borrowed") ?? 0) + 1);
  return say(actor, T(talent ? "tookTalent" : "tookPower", { name: actor.name, what: got.name }));
}

/** The encounter is over: what was borrowed is gone, and the talents are paid for. */
export async function endBorrowed(actor) {
  const gone = actor.items.filter(isBorrowed).map(i => i.id), n = actor.getFlag(ID, "borrowed") ?? 0;
  if ( !gone.length && !n ) return;
  if ( n ) await actor.unsetFlag(ID, "borrowed");
  if ( gone.length ) await actor.deleteEmbeddedDocuments("Item", gone, { sagaUndone: true });
  if ( n ) await actor.update({ "system.darkSide": (actor.system.darkSide ?? 0) + n });
  return say(actor, n ? T("paid", { name: actor.name, n, score: actor.system.darkSide }) : T("gone", { name: actor.name }));
}

export const borrowAct = (actor, what) => (what === "end") ? endBorrowed(actor) : borrow(actor);

/* ---- A helping hand ---- */

/** Why a use may not be made on this creature: its score has nothing to lower, or it was made at this level already. "" when it may. */
export function refusedPlea(use, them) {
  if ( use.lowersDarkSide && !((them?.system.darkSide ?? 0) > 0) ) return T("nobody");
  if ( use.oncePerLevel && them && !thisLevel(them.getFlag(ID, `levelUse.${use.key}`), them.system.level) ) return T("notAgain", { name: them.name });
  return "";
}

/** A use with one of those fields was made on somebody. */
export const afterPlea = (use, actors, { made, success }) => relay("darkPlea", { actors: actors.map(a => a.uuid), key: use.oncePerLevel && made ? use.key : "", less: success ? use.lowersDarkSide : 0 });

/* ---- Called at init ---- */

export function registerTemptation() {
  onRelay("darkPlea", async ({ actors, key, less }) => {
    for ( const uuid of actors ) {
      const actor = await fromUuid(uuid);
      if ( !actor ) continue;
      if ( key ) await actor.setFlag(ID, `levelUse.${key}`, actor.system.level);
      if ( less && (actor.system.darkSide > 0) ) { const score = Math.max(0, actor.system.darkSide - less); await actor.update({ "system.darkSide": score }); await say(actor, T("turned", { name: actor.name, score })); }
    }
  });

  // A score that rises, from wherever: a power, a talent, a deed the GM writes down. (A fulfilled destiny is no temptation.)
  Hooks.on("preUpdateActor", (actor, changes, options) => {
    const now = foundry.utils.getProperty(changes, "system.darkSide"), was = actor._source.system?.darkSide ?? 0;
    if ( SAGA.options?.resistDarkSide && actor.hasPlayerOwner && (now > was) && !options.sagaFated ) options.sagaDarker = { was, n: now - was };
  });
  Hooks.on("updateActor", (actor, changes, options, userId) => { if ( options.sagaDarker && (userId === game.user.id) ) offerResist(actor, options.sagaDarker.was, options.sagaDarker.n); });
  Hooks.on("updateChatMessage", (message, changes, options, userId) => { if ( (userId === game.user.id) && message.flags?.[ID]?.resists ) settleResist(message); });
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const r = message.flags?.[ID]?.resist, button = r ? html.querySelector("[data-saga-resist]") : null;
    if ( !button ) return;
    const actor = fromUuidSync(r.actor);
    if ( r.done || !actor?.isOwner ) { button.disabled = true; return; }
    button.addEventListener("click", async () => { button.disabled = true; if ( !(await resist(actor, message)) ) button.disabled = false; });
  });

  // A borrowed power that was used stays used.
  Hooks.on("preUpdateItem", (item, changes) => {
    if ( !isBorrowed(item) || !item.system.spent || (foundry.utils.getProperty(changes, "system.spent") !== false) ) return;
    ui.notifications.info(T("noRegain", { name: item.name }));
    return false;
  });
  Hooks.on("deleteCombat", async combat => { if ( game.users.activeGM?.isSelf ) for ( const a of new Set(combat.combatants.map(c => c.actor).filter(Boolean)) ) await endBorrowed(a); });
}
