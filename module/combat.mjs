/**
 * The combat sequence.
 *
 *   1. Who is aware of their opponents when the fight starts is worked out (surprise.mjs: those in hiding make Stealth
 *      checks, the others Perception) and the GM may set anyone by hand. If some are and some are not,
 *      there is a surprise round: everyone starts flat-footed, only the aware act, in initiative order,
 *      and each takes a single standard, move or swift action.
 *   2. Whoever has not made an Initiative check makes one, and the regular rounds begin. With no
 *      surprise round nobody starts flat-footed.
 *   3. Combatants act in initiative order, round after round. Equal results go to the higher Initiative
 *      modifier, then to a roll-off.
 *
 * The pure parts touch nothing of Foundry and can be tested on their own.
 */

import { SAGA } from "./config.mjs";
import { leaderOf, followersOf, commanderOf, commandedBy, entryFor, vehicleOf } from "./leading.mjs";
import { pilotOf } from "./fleet.mjs";

const ID = "saga-edition";

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/**
 * Whether the fight opens with a surprise round: some combatants aware of their opponents, others not.
 * @param {boolean[]} aware   One for each combatant
 */
export function hasSurpriseRound(aware) {
  return aware.some(Boolean) && aware.some(a => !a);
}

/**
 * Initiative order: the higher check first; equal checks go to the higher Initiative modifier; a tie
 * still standing goes to the roll-off each made when they rolled. Combatants with no check come last.
 * Takes plain { initiative, modifier, tie, id } objects.
 */
export function compareInitiative(a, b) {
  const number = value => ((typeof value === "number") && Number.isFinite(value)) ? value : -Infinity;
  const ia = number(a.initiative), ib = number(b.initiative);
  if ( ia !== ib ) return ib - ia;
  const ma = number(a.modifier), mb = number(b.modifier);
  if ( ma !== mb ) return mb - ma;
  const ta = number(a.tie), tb = number(b.tie);
  if ( ta !== tb ) return tb - ta;
  return a.id > b.id ? 1 : -1;
}

/**
 * In a surprise round, whose turn comes after this one: the next aware combatant, or none when the
 * round is over.
 * @param {boolean[]} aware   In turn order
 * @param {number} turn       The turn now (-1 before the first)
 * @returns {number|null}
 */
export function nextAwareTurn(aware, turn) {
  for ( let i = turn + 1; i < aware.length; i++ ) if ( aware[i] ) return i;
  return null;
}

/* -------------------------------------------- */

const L = (key, data) => game.i18n.format(`SAGA.Combat.${key}`, data);
const escape = text => foundry.utils.escapeHTML(String(text ?? ""));
const say = html => foundry.documents.ChatMessage.implementation.create({ content: `<div class="saga-combat-card">${html}</div>` });
const isAware = combatant => combatant.getFlag(ID, "aware") !== false;
const modifierOf = combatant => combatant.actor?.system?.skills?.initiative?.total ?? 0;

/** The combat document, with the sequence of the game. Made at init, when Foundry's own class exists. */
const makeCombatClass = () => class SagaCombat extends foundry.documents.Combat {
  /** @override */
  _sortCombatants(a, b) {
    return compareInitiative(
      { initiative: a.initiative, modifier: modifierOf(a), tie: a.getFlag(ID, "tie"), id: a.id },
      { initiative: b.initiative, modifier: modifierOf(b), tie: b.getFlag(ID, "tie"), id: b.id });
  }

  /** A follower has no place of its own in the order: its leader's is its own. @override */
  getCombatantsByActor(actor) {
    const own = super.getCombatantsByActor(actor);
    if ( own.length ) return own;
    const who = (typeof actor === "string") ? game.actors.get(actor) : actor, leader = leaderOf(who) ?? commanderOf(who);
    if ( leader ) return super.getCombatantsByActor(leader);
    // Aboard a vehicle that has the turn for all of them, or a vehicle that moves on its pilot's.
    const craft = vehicleOf(who), other = craft ?? ((who?.type === "vehicle") ? pilotOf(who) : null);
    return other ? super.getCombatantsByActor(other) : own;
  }

  /** Whether this is the surprise round. */
  get surprise() {
    return !!this.getFlag(ID, "surprise");
  }

  /**
   * The fight begins: the GM says who lies in wait, and the checks say who is aware of their opponents.
   * @override
   */
  async startCombat() {
    const everyone = this.combatants.contents;
    let aware = everyone.map(() => true);
    if ( game.user.isGM && (everyone.length > 1) ) {
      // Who lies in wait, the checks that decide who notices whom, and the GM's own word on any of them (surprise.mjs).
      const picked = await (await import("./surprise.mjs")).askAwareness(this);
      if ( !picked ) return this; // called off
      aware = everyone.map(c => picked.get(c.id) !== false);
    }
    const surprise = hasSurpriseRound(aware);
    await this.updateEmbeddedDocuments("Combatant", everyone.map((c, i) => ({ _id: c.id, [`flags.${ID}.aware`]: surprise ? aware[i] : true, [`flags.${ID}.acted`]: false, [`flags.${ID}.actions`]: new foundry.data.operators.ForcedDeletion(), [`flags.${ID}.only`]: new foundry.data.operators.ForcedDeletion() })));
    await this.setFlag(ID, "surprise", surprise);
    // Those who act now make their Initiative checks: the opponents' are rolled, the players are asked for theirs.
    await this.#callForInitiative(everyone.filter((c, i) => !surprise || aware[i]));
    if ( !(await this.#haveInitiative(everyone.filter((c, i) => !surprise || aware[i]))) ) return this;
    // The fight opens on the turn of the first who is aware: no turn begins for somebody caught unaware (who would stop being flat-footed by it).
    if ( surprise ) Hooks.once("combatStart", (combat, start) => { const first = (combat === this) ? nextAwareTurn(this.turns.map(isAware), -1) : null; if ( first !== null ) start.turn = first; });
    await super.startCombat();
    if ( surprise ) {
      await say(`<p><strong>${escape(L("surpriseStart"))}</strong></p><p>${escape(L("surpriseRules"))}</p>
        <p>${escape(L("unawareList", { names: everyone.filter((c, i) => !aware[i]).map(c => c.name).join(", ") }))}</p>`);
      // The first to act must be someone who is aware.
      const first = nextAwareTurn(this.turns.map(isAware), -1);
      if ( (first !== null) && (first !== this.turn) ) await this.update({ turn: first });
      // (The surprised roll theirs before the first regular round needs it.)
      await this.#askPlayers(everyone.filter((c, i) => !aware[i]));
    }
    else await this.springTrap();
    return this;
  }

  /** The fight begins with only these ready: no asking who is aware. */
  async beginWith(ids) {
    await this.updateEmbeddedDocuments("Combatant", this.combatants.map(c => ({ _id: c.id, [`flags.${ID}.aware`]: ids.includes(c.id), [`flags.${ID}.acted`]: false })));
    await this.setFlag(ID, "surprise", true);
    await this.rollInitiative(ids);
    await super.startCombat();
    await say(`<p><strong>${escape(L("surpriseStart"))}</strong></p><p>${escape(L("surpriseRules"))}</p>`);
    const first = nextAwareTurn(this.turns.map(isAware), -1);
    if ( (first !== null) && (first !== this.turn) ) await this.update({ turn: first });
    return this;
  }

  /**
   * One whose whole side is ahead of every opponent, where something of theirs says so, opens the fight with a surprise round.
   * Looked at once everybody has an Initiative check, before anyone but the first has acted.
   */
  async springTrap() {
    if ( !game.users.activeGM?.isSelf || !this.started || (this.round !== 1) || this.turn || this.surprise || this.getFlag(ID, "trapSeen") ) return;
    const all = this.combatants.contents.filter(c => c.actor);
    if ( !all.length || all.some(c => c.initiative === null) || this._trapLooking ) return;
    this._trapLooking = true;
    await this.setFlag(ID, "trapSeen", true);
    for ( const c of all.filter(x => x.actor.system.rules?.has("springsTrap")) ) {
      const side = all.filter(x => x.token?.disposition === c.token?.disposition), others = all.filter(x => !side.includes(x));
      if ( !others.length || !(Math.min(...side.map(x => x.initiative)) > Math.max(...others.map(x => x.initiative))) ) continue;
      await this.updateEmbeddedDocuments("Combatant", all.map(x => ({ _id: x.id, [`flags.${ID}.aware`]: side.includes(x) })));
      await this.setFlag(ID, "surprise", true);
      for ( const x of others ) if ( (x.actor.type !== "vehicle") && !x.actor.statuses.has("flatFooted") ) await x.actor.toggleStatusEffect("flatFooted", { active: true });
      await say(`<p><strong>${escape(L("trapSprung", { name: c.name }))}</strong></p><p>${escape(L("surpriseRules"))}</p>`);
      const entry = this.combatant, pool = entry?.getFlag(ID, "actions");
      if ( entry && pool ) await entry.setFlag(ID, "actions", { ...pool, standard: 1, move: 0, swift: entry.actor?.system.rules?.has("surprisingQuick") ? 1 : 0, single: true });
      return;
    }
  }

  /** Roll Initiative for those of these combatants with no check yet who are not a player's; the players' own are asked for theirs on a card with a button for each, once. */
  async #callForInitiative(combatants) {
    const missing = combatants.filter(c => c.initiative === null);
    const mine = missing.filter(c => !c.hasPlayerOwner).map(c => c.id);
    // Optional: one check for all of them, with the lowest Initiative modifier among them.
    if ( SAGA.options?.groupInitiative && (mine.length > 1) ) {
      const lowest = Math.min(...mine.map(id => modifierOf(this.combatants.get(id))));
      const roll = await new foundry.dice.Roll("1d20 + @mod", { mod: lowest }).evaluate();
      await roll.toMessage({ flavor: escape(L("groupRoll", { count: mine.length })) });
      await this.updateEmbeddedDocuments("Combatant", mine.map(id => ({ _id: id, initiative: roll.total })));
    }
    else if ( mine.length ) await this.rollInitiative(mine);
    await this.#askPlayers(missing);
  }

  /** The request card for the players' characters among these who have no check yet and were not asked in this fight. */
  async #askPlayers(combatants) {
    const theirs = combatants.filter(c => c.hasPlayerOwner && c.actor && (c.initiative === null) && !this.#asked.has(c.id));
    if ( !theirs.length ) return;
    for ( const c of theirs ) this.#asked.add(c.id);
    const { postCall } = await import("./skilluse.mjs"), card = await postCall({ skill: "initiative", actors: theirs.map(c => c.actor) });
    await card?.update({ [`flags.${ID}.call.combat`]: this.id });
  }
  #asked = new Set();

  /**
   * The order is needed now, and some of the players' checks are still to come: the GM is told whose, and may begin without them. It goes on by
   * itself as soon as the last of them has rolled.
   * @returns {Promise<boolean>} false: not yet
   */
  async #haveInitiative(combatants) {
    const late = () => combatants.filter(c => this.combatants.has(c.id) && c.hasPlayerOwner && (c.initiative === null));
    if ( !game.user.isGM || !late().length ) return true;
    if ( this.#waiting ) return false;
    this.#waiting = true;
    let box = null, done = false;
    const line = () => escape(L("stillToRoll", { names: late().map(c => c.name).join(", ") }));
    const hook = Hooks.on("updateCombatant", entry => {
      if ( entry.parent !== this ) return;
      if ( !late().length ) { done = true; box?.close(); }
      else if ( box?.element ) { const p = box.element.querySelector("[data-late]"); if ( p ) p.innerHTML = line(); }
    });
    try {
      const go = await foundry.applications.api.DialogV2.wait({ window: { title: "SAGA.Skill.initiative", icon: "fa-solid fa-hourglass-half" }, classes: ["saga", "saga-roll-window"], position: { width: 380 }, rejectClose: false,
        content: `<p data-late>${line()}</p>`, buttons: [{ action: "go", label: L("beginWithout"), callback: () => true }], render: (event, dialog) => { box = dialog; if ( done ) dialog.close(); } });
      return done || !!go;
    }
    finally { Hooks.off("updateCombatant", hook); this.#waiting = false; }
  }
  #waiting = false;

  /**
   * In the surprise round only the aware have a turn. When the last of them has acted, the surprise
   * round is over and the first regular round begins.
   * @override
   */
  async nextTurn() {
    if ( !this.surprise || (this.round === 0) ) return super.nextTurn();
    const next = nextAwareTurn(this.turns.map(isAware), this.turn ?? -1);
    if ( next === null ) return this.endSurpriseRound();
    return this.update({ turn: next }, { direction: 1 });
  }

  /** @override */
  async nextRound() {
    if ( this.surprise && (this.round > 0) ) return this.endSurpriseRound();
    return super.nextRound();
  }

  /** The surprise round is over: everyone who has no Initiative check makes one, and the first regular round begins. */
  async endSurpriseRound() {
    await this.#callForInitiative(this.combatants.contents);
    if ( !(await this.#haveInitiative(this.combatants.contents)) ) return this;
    await this.setFlag(ID, "surprise", false);
    const limited = this.combatants.filter(c => c.getFlag(ID, "only"));
    if ( limited.length ) await this.updateEmbeddedDocuments("Combatant", limited.map(c => ({ _id: c.id, [`flags.${ID}.only`]: new foundry.data.operators.ForcedDeletion() })));
    await say(`<p><strong>${escape(L("surpriseOver"))}</strong></p>`);
    // The next round, as Foundry begins one: with its turn events, and effects that end then ending.
    return super.nextRound();
  }
};

/** The followers who act on a combatant's turn, as small pictures in its row. */
function followersInTracker(combat, root) {
  for ( const row of root?.querySelectorAll("[data-combatant-id]") ?? [] ) {
    const actor = combat?.combatants.get(row.dataset.combatantId)?.actor, led = [...followersOf(actor), ...commandedBy(actor, { own: true })].filter(a => !a.statuses.has("dead"));
    if ( !led.length || row.querySelector(".saga-led") ) continue;
    const strip = document.createElement("div");
    strip.className = "saga-led";
    strip.innerHTML = led.map(a => `<img src="${escape(a.img)}" alt="${escape(a.name)}" data-tooltip="${escape(a.name)}">`).join("");
    (row.querySelector(".token-name") ?? row).append(strip);
  }
}

/** A follower is not put in the order: it acts on its leader's turn. */
function keepOut(combatant) {
  const leader = leaderOf(combatant.actor) ?? commanderOf(combatant.actor);
  if ( !leader || (!combatant.parent?.combatants.some(c => c.actor === leader) && !leader.getActiveTokens(false, true).length) ) return;
  ui.notifications.info(L("followerActs", { name: combatant.name, leader: leader.name }));
  return false;
}

/** The tracker says when it is the surprise round, and marks those who are unaware. */
function onRenderTracker(app, html) {
  const combat = app.viewed ?? game.combat;
  followersInTracker(combat, html instanceof HTMLElement ? html : html[0]);
  if ( !combat?.surprise || !combat.started ) return;
  const root = html instanceof HTMLElement ? html : html[0];
  const title = root?.querySelector(".encounter-title");
  if ( title ) title.textContent = L("surpriseRound");
  for ( const row of root?.querySelectorAll("[data-combatant-id]") ?? [] ) {
    const combatant = combat.combatants.get(row.dataset.combatantId);
    if ( combatant && !isAware(combatant) ) { row.classList.add("saga-unaware"); row.dataset.tooltip = L("unaware"); }
  }
}

/** Make the sequence known to Foundry. Called once, at init. */
export function configureCombat() {
  CONFIG.Combat.documentClass = makeCombatClass();
  Hooks.on("renderCombatTracker", onRenderTracker);
  Hooks.on("preCreateCombatant", keepOut);
  // A check the GM's client rolls for the window that opens a fight is the GM's alone to see.
  Hooks.on("preCreateChatMessage", message => { if ( String(message.flags?.[ID]?.roll?.call ?? "").startsWith("surprise:") ) message.updateSource({ blind: true, whisper: game.users.filter(u => u.isGM).map(u => u.id) }); });
  Hooks.on("updateCombatant", (entry, changed) => { if ( "initiative" in changed ) entry.parent?.springTrap?.(); });
  // A craft's check, made by its pilot for the request of a fight: the craft's place in the order.
  Hooks.on("updateChatMessage", (message, changed) => { const id = changed.flags?.[ID]?.roll?.call, call = id ? game.messages.get(id)?.flags?.[ID]?.call : null, r = message.flags?.[ID]?.roll;
    const craft = (call?.combat && game.users.activeGM?.isSelf) ? call.actors.find(a => a.uuid === r?.actor)?.craft : null, entry = craft ? game.combats.get(call.combat)?.combatants.find(c => c.actor?.uuid === craft) : null;
    if ( entry && Number.isFinite(r.total) ) entry.update({ initiative: r.total }); });
}

/** In the surprise round, each turn is a single action: said when the turn begins. */
export async function announceSurpriseTurn(combat) {
  if ( !combat.surprise || !combat.combatant ) return;
  return say(`<p>${escape(L("surpriseTurn", { name: combat.combatant.name }))}</p>`);
}

/** Whether a combatant is unaware of their opponents in the surprise round now being fought. */
export function unawareNow(combat, actor) {
  if ( !combat?.surprise ) return false;
  const entry = entryFor(combat, actor);
  return !!entry && !isAware(entry);
}

/**
 * Caught by surprise and acting all the same, but for one thing alone (an effect's `actsSurprised` with what it is for):
 * the names of what the combatant may do in this surprise round, lower case; empty when nothing limits them.
 * Whoever lets a surprised creature into the round writes them on its combatant (flag `only`); they go when the round is over.
 */
export function surprisedOnly(combat, actor) {
  if ( !combat?.surprise ) return [];
  return [...(entryFor(combat, actor)?.getFlag(ID, "only") ?? [])].map(name => String(name).trim().toLowerCase()).filter(Boolean);
}

/** Whether what a combatant is about to do in the surprise round is something they may do there. */
export function allowedSurprised(combat, actor, what) {
  const only = surprisedOnly(combat, actor);
  const doing = String(what ?? "").trim().toLowerCase();
  // (What is done is named by its item, and by "item: the part of it" where an item does several things.)
  return !only.length || only.some(name => (doing === name) || doing.startsWith(`${name}:`));
}
