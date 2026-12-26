/**
 * Force Points: how many a character has, what spending one adds to a roll, and what else one buys.
 *
 * The pure parts (the tables) touch nothing of Foundry and can be tested on their own.
 */
import { SAGA } from "./config.mjs";
import { sitePays, whoPays } from "./darksite.mjs";
import { choosesFirst, destinyGain, sortDestinies } from "./destiny.mjs";
import { takeAction } from "./turn.mjs";
import { thisLevel } from "./temptation.mjs";
import { heldByLock, hitPointsAfter } from "./progression.mjs";

const ID = "saga-edition";
/** The optional rules of this section of the settings. */
const RULES = ["dailyForcePoints", "darkSideTemptation", "resistDarkSide", "borrowDarkness", "helpingHand", "slowAtonement"];

/** Dice rolled for a Force Point spent on a roll; only the best one counts. */
export function forceDice(level) {
  return level >= 15 ? 3 : level >= 8 ? 2 : 1;
}

/** Force Points each day, under the optional daily rule. */
export function dailyForcePoints(level) {
  return level >= 16 ? 4 : level >= 11 ? 3 : level >= 6 ? 2 : 1;
}

/** Whether a character may call on the dark side (optional rule): Dark Side Score at most half their Wisdom score. */
export function mayCallDarkSide(darkSide, wisdom) {
  return darkSide <= Math.floor(wisdom / 2);
}

/** Whether a character is lost to the dark side: a Force Point no longer lowers their score, only a truly heroic act does. */
export const lostToDark = (darkSide, wisdom) => (darkSide > 0) && (darkSide >= wisdom);

/**
 * What completing levels gives. "before" is how many levels were complete already.
 * @returns {{levels: number, destiny: number}}
 */
export function levelGain(before, after) {
  const levels = Math.max(0, after - before);
  return { levels, destiny: levels };
}

/* -------------------------------------------- */

/** The GM's options. Kept on SAGA.options so the data model can read them without asking Foundry. */
/** Note what each combatant's Force Points stand at when the fight starts, and give one back at its end to those who recover them. */
function registerRecoveryAtEnd() {
  const gm = () => game.users.activeGM === game.user;
  Hooks.on("combatStart", combat => {
    if ( !gm() ) return;
    for ( const c of combat.combatants ) if ( c.actor?.system?.forcePoints ) c.setFlag(ID, "forceAtStart", c.actor.system.forcePoints.value ?? 0);
  });
  Hooks.on("deleteCombat", async combat => {
    if ( !gm() ) return;
    for ( const c of combat.combatants ) {
      const actor = c.actor, before = c.getFlag(ID, "forceAtStart");
      if ( !actor?.system?.rules?.has("forcePointRecovery") || (before === undefined) ) continue;
      const now = actor.system.forcePoints.value ?? 0;
      if ( now >= before ) continue;
      await actor.update({ "system.forcePoints.value": now + 1 });
      foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }),
        content: `<p>${foundry.utils.escapeHTML(game.i18n.format("SAGA.Force.recovered", { name: actor.name, points: now + 1 }))}</p>` });
    }
  });
}

/**
 * Whether a planet of origin is one a character of this species may not take: it is that species' own home world.
 * `homeOf`: the species the planet is home to (a background's field); `species`: the character's.
 */
export const isHomeWorld = (homeOf, species) => !!String(species ?? "").trim() && [...(homeOf ?? [])].some(name => String(name).trim().toLowerCase() === String(species).trim().toLowerCase());

/** The levels of a character: hit points that go along with the most they can be, and what a locked level holds. */
function registerLevels() {
  const mine = userId => userId === game.user.id, owner = item => (item.parent instanceof foundry.documents.Actor) ? item.parent : null;
  // How things stood is noted on the change itself, and looked at again once the character has been worked out anew.
  const before = (actor, options, changes = null) => {
    const s = actor?.system;
    if ( !s?.hp || !s.progression || s.isFollower || options.sagaHp || (changes?.system?.hp?.value !== undefined) ) return;
    options.sagaHp = { was: s.hp.max, full: s.hp.value >= s.hp.max, levels: !!changes?.system?.progression };
  };
  const after = (actor, options) => {
    const at = options.sagaHp;
    if ( !actor || !at || at.seen ) return;
    at.seen = true;
    setTimeout(() => {
      const s = actor.system, making = at.full && s.hasProgression && !s._source.progression.some(e => e.locked);
      const to = (!making && !at.levels) ? null : hitPointsAfter({ value: making ? at.was : s.hp.value, was: at.was, max: s.hp.max, levels: at.levels, making });
      if ( (to !== null) && (to !== s.hp.value) ) actor.update({ "system.hp.value": to });
    }, 0);
  };
  Hooks.on("preUpdateActor", (actor, changes, options, userId) => { if ( mine(userId) ) before(actor, options, changes); });
  Hooks.on("updateActor", (actor, changes, options, userId) => { if ( mine(userId) ) after(actor, options); });
  Hooks.on("preCreateItem", (item, data, options, userId) => { if ( mine(userId) ) before(owner(item), options); });
  Hooks.on("preUpdateItem", (item, changes, options, userId) => { if ( mine(userId) ) before(owner(item), options); });
  for ( const hook of ["createItem", "deleteItem"] ) Hooks.on(hook, (item, options, userId) => { if ( mine(userId) ) after(owner(item), options); });
  Hooks.on("updateItem", (item, changes, options, userId) => { if ( mine(userId) ) after(owner(item), options); });
  // What a locked level rests on, its class or a choice made on it, is not a player's to delete.
  Hooks.on("preDeleteItem", (item, options, userId) => {
    if ( !mine(userId) ) return;
    const actor = owner(item), list = actor?.system._source?.progression;
    if ( !game.user.isGM && !options.sagaUndone && heldByLock(list, item.id) ) {
      ui.notifications.warn((item.type === "class") ? "SAGA.Progress.denied.class" : "SAGA.Progress.denied.choice", { localize: true });
      return false;
    }
    before(actor, options);
  });
}

export function registerForcePoints() {
  registerLevels();
  // A planet of origin is a world its character was raised on that is not the home of their species: taking one's own home world, or a
  // species whose home the character's planet of origin is, is refused to a player; the GM is told and it stands.
  Hooks.on("preCreateItem", (item, data, options, userId) => {
    const actor = item.parent;
    if ( (userId !== game.user.id) || !(actor instanceof foundry.documents.Actor) || !SAGA.options?.backgrounds || !["background", "species"].includes(item.type) ) return;
    const planets = (item.type === "background") ? [item] : (actor.itemTypes?.background ?? []), species = (item.type === "species") ? item.name : (actor.system.speciesName || actor.itemTypes?.species?.[0]?.name || "");
    const home = planets.find(b => (b.system.category === "planet") && isHomeWorld(b.system.homeOf, species));
    if ( !home ) return;
    ui.notifications.warn(game.i18n.format("SAGA.Background.homeWorld", { planet: home.name, species }));
    if ( !game.user.isGM ) return false;
  });
  registerRecoveryAtEnd();
  SAGA.options ??= {};
  const refresh = () => {
    for ( const key of RULES ) SAGA.options[key] = !!game.settings.get(ID, key);
    for ( const actor of (game.actors ?? []) ) { actor.reset(); actor.sheet?.rendered && actor.sheet.render(); }
  };
  for ( const key of RULES ) {
    game.settings.register(ID, key, {
      name: `SAGA.Settings.${key}.name`, hint: `SAGA.Settings.${key}.hint`,
      scope: "world", config: true, type: Boolean, default: false, onChange: refresh
    });
    SAGA.options[key] = !!game.settings.get(ID, key);
  }
  // Two ways of giving a character a past or a future. Each is in use or not: a world may have one, both or neither.
  for ( const [key, usual] of [["destinies", true], ["backgrounds", false]] ) {
    game.settings.register(ID, key, { name: `SAGA.Settings.${key}.name`, hint: `SAGA.Settings.${key}.hint`, scope: "world", config: true, type: Boolean, default: usual,
      onChange: value => { SAGA.options[key] = !!value; for ( const actor of (game.actors ?? []) ) { actor.reset(); actor.sheet?.rendered && actor.sheet.render(); } } });
    SAGA.options[key] = !!game.settings.get(ID, key);
  }
}


const say = (actor, text) => foundry.documents.ChatMessage.implementation.create({
  speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }),
  content: `<p>${foundry.utils.escapeHTML(text)}</p>`
});

/** What a Force Point kept by an effect may be spent on (an effect's freePointFor): anything, or what a Force talent asks for. */
export const FREE_FOR = {
  "": () => true,
  forceTalent: item => (item?.type === "talent") && !!item.system?.forceTalent
};

/** The actor's place in the running combat, if any. */
function combatantOf(actor) {
  const combat = game.combat?.started ? game.combat : null;
  return combat?.combatants.find(c => c.actor === actor) ?? null;
}

/** Whether this character has already spent a Force Point this round of the combat. */
export function spentThisRound(actor) {
  const mine = combatantOf(actor);
  return !!mine && (mine.getFlag(ID, "fpRound") === mine.parent.round);
}

/**
 * Whether a Force Point may not be spent on a roll with these tags: the Use the Force check of a power (its card's tags name the power's
 * descriptors) that is of the dark side, or of the light side for one with a Dark Side Score. Returns the descriptor, or "".
 */
export function barredOnPower(tags, darkSide = 0) {
  const low = [...(tags ?? [])].map(t => String(t).toLowerCase().replace(/[^a-z]/g, ""));
  if ( !low.includes("forcepower") ) return "";
  return low.includes("darkside") ? "darkSide" : (low.includes("lightside") && (darkSide >= 1)) ? "lightSide" : "";
}

/**
 * Take one Force Point from the character. Only one may be spent in a round unless something says
 * otherwise, so a second one in the same round is asked about first.
 * @param {object} [o.item]   The talent it is spent on: a dark side site may pay for it instead
 * @returns {Promise<boolean>} whether it was spent
 */
export async function spendForcePoint(actor, { ask = true, uncounted = false, tags = [], item = null } = {}) {
  const have = actor.system.forcePoints?.value ?? 0;
  // Kept from spending any.
  if ( actor.system.rules?.has("noForcePoints") ) { ui.notifications.warn("SAGA.Force.none", { localize: true }); return false; }
  // On the Use the Force check of a [Dark Side] power none may be spent, nor on a [Light Side] power's by one with a Dark Side Score
  // (Core Rulebook, Force powers, descriptors): a player is refused, the GM told.
  const barred = barredOnPower(tags, actor.system.darkSide ?? 0);
  if ( barred ) {
    ui.notifications.warn(game.i18n.format("SAGA.ForceLore.refuse.powerCheck", { side: game.i18n.localize(`SAGA.ForcePower.descriptor.${barred}`), score: (barred === "lightSide") ? game.i18n.localize("SAGA.ForceLore.refuse.withScore") : "" }));
    if ( !game.user.isGM ) return false;
  }
  // One that is for this alone, and gone with the day: spent before any other.
  const kept = (actor.items ?? []).find(i => !i.system.used && (i.system.modifiers ?? []).some(m => (m.target === "force.reserve") && (m.value > 0) && [...(m.onlyFor ?? [])].some(t => tags.includes(String(t).toLowerCase()))));
  if ( kept ) {
    await kept.update({ "system.usedCount": (kept.system.usedCount ?? 0) + 1, "system.used": (kept.system.usedCount ?? 0) + 1 >= (kept.system.maxUses ?? 1) });
    ui.notifications.info(game.i18n.format("SAGA.Force.freePoint", { name: kept.name }));
    return true;
  }
  // One kept by an effect for rolls of a kind (a regimen's): used up first.
  const lowered = [...tags, ...(item ? [item.name] : [])].map(t => String(t).toLowerCase());
  const reserve = actor.effects?.find(e => e.active && (e.flags?.[ID]?.reserve?.left > 0) && (!(e.flags[ID].reserve.onlyFor ?? []).length || e.flags[ID].reserve.onlyFor.some(t => lowered.includes(t))));
  if ( reserve ) {
    const left = reserve.flags[ID].reserve.left - 1;
    if ( left > 0 ) await reserve.setFlag(ID, "reserve.left", left); else await reserve.delete();
    ui.notifications.info(game.i18n.format("SAGA.Force.freePoint", { name: reserve.name }));
    return true;
  }
  // Spent on a roll that something keeps out of the count of one a round.
  if ( !uncounted && (actor.system.modifiers?.reminders ?? []).some(m => (m.target === "force.uncounted") && [...(m.onlyFor ?? [])].some(t => lowered.includes(String(t).toLowerCase()))) ) uncounted = true;
  // One that something stands in for: that is used up, and the point kept.
  const free = actor.effects?.find(e => e.active && e.flags?.[ID]?.freePoint && (FREE_FOR[e.flags[ID].freePointFor ?? ""] ?? FREE_FOR[""])(item));
  if ( free ) { ui.notifications.info(game.i18n.format("SAGA.Force.freePoint", { name: free.name })); await free.delete(); return true; }
  // A dark side site pays for a dark side talent, and marks whoever lets it.
  if ( item && sitePays(actor, item) ) {
    const who = await whoPays(actor, item);
    if ( !who ) return false;
    if ( who === "site" ) { await actor.update({ "system.darkSide": (actor.system.darkSide ?? 0) + 1 }); return true; }
  }
  if ( have < 1 ) { ui.notifications.warn("SAGA.Force.none", { localize: true }); return false; }
  if ( ask && !uncounted && spentThisRound(actor) ) {
    const sure = await foundry.applications.api.DialogV2.confirm({
      window: { title: "SAGA.Force.title" },
      content: `<p>${game.i18n.localize("SAGA.Force.again")}</p>`
    });
    if ( !sure ) return false;
  }
  await actor.update({ "system.forcePoints.value": have - 1 }, { sagaSpent: true });
  const mine = combatantOf(actor);
  if ( mine?.isOwner && !uncounted ) await mine.setFlag(ID, "fpRound", mine.parent.round);
  // (Once what it was spent on is settled.)
  setTimeout(() => import("./triggers.mjs").then(T => T.fire(actor, "forcePointSpent")), 400);
  return true;
}

/** What of a character's makes the die of a Force Point count as its most when they call on the dark side with it (a line "force.darkMost"), and has a use left. */
export const darkMostOf = actor => [...(actor?.items ?? [])].find(i => [...(i.system?.modifiers ?? [])].some(m => (m.target === "force.darkMost") && ((m.value ?? 0) > 0)) && !(i.system.limit && i.system.used) && !actor.system?.suspended?.has?.(i.id)) ?? null;

/**
 * Roll what a Force Point adds to a roll: the best of the dice for the character's level, and one more
 * die when they call on the dark side.
 * @returns {Promise<{bonus: number, line: string, rolls: Roll[]}>}  rolls: the dice that were rolled and count, for whoever shows dice
 */
export async function rollForceBonus(actor, { dark = false, more = 0, darkSide = 0, source = "", step = 0, atLeast = 0, fixed = null, plus = 0, plusFrom = "", adds = 0, addsFrom = "" } = {}) {
  // (Dice of something else's that are added whatever the Force Point's own come to.)
  const added = plus ? await new foundry.dice.Roll(`${plus}d6`).evaluate() : null, addedLine = added ? ` ${game.i18n.format("SAGA.Force.cardPlus", { bonus: added.total, source: plusFrom })}` : "";
  const count = forceDice(actor.system.level ?? 1) + Math.max(0, more);
  // (Larger dice, or low ones rolled again, where something of theirs says so.)
  const size = Math.min(12, 6 + (2 * Math.max(0, step)));
  // Calling on the dark side, with something that makes this Force Point's own die count as the most it can show (once, as its item allows):
  // asked before the dice are rolled. The die the dark side adds is rolled all the same.
  const most = (dark && !fixed) ? darkMostOf(actor) : null;
  if ( most && await foundry.applications.api.DialogV2.confirm({ window: { title: "SAGA.Force.title" }, content: `<p>${foundry.utils.escapeHTML(game.i18n.format("SAGA.Effect.darkMost", { name: most.name }))}</p>`, rejectClose: false }) ) {
    await (await import("./effects.mjs")).spendItemUse(most);
    const extra = await new foundry.dice.Roll("1d6").evaluate();
    await actor.update({ "system.darkSide": (actor.system.darkSide ?? 0) + 1 + darkSide });
    return { bonus: size + extra.total + (added?.total ?? 0) + adds, line: `${game.i18n.format("SAGA.Force.cardFixed", { bonus: size, source: most.name })} ${game.i18n.format("SAGA.Force.cardDark", { bonus: extra.total })}${addedLine}${adds ? ` ${game.i18n.format("SAGA.Force.cardPlus", { bonus: adds, source: addsFrom })}` : ""}`, rolls: [extra, ...(added ? [added] : [])] };
  }
  const roll = await new foundry.dice.Roll(`${count}d${size}${atLeast > 1 ? `rr<${atLeast}` : ""}kh`).evaluate();
  // (A number that stands in for the roll, or the most the die can show.)
  if ( fixed ) { const bonus = fixed.value || size; return { bonus: bonus + (added?.total ?? 0) + adds, line: game.i18n.format("SAGA.Force.cardFixed", { bonus, source: fixed.source }) + addedLine, rolls: added ? [added] : [] }; }
  const faces = roll.dice[0].results.filter(r => !r.rerolled).map(r => r.result);
  let bonus = roll.total;
  const rolls = [roll];
  let line = game.i18n.format(count > 1 ? "SAGA.Force.cardBest" : "SAGA.Force.card", { bonus: roll.total, rolled: faces.join(", ") });
  if ( dark ) {
    const more = await new foundry.dice.Roll("1d6").evaluate();
    bonus += more.total; rolls.push(more);
    line += ` ${game.i18n.format("SAGA.Force.cardDark", { bonus: more.total })}`;
    await actor.update({ "system.darkSide": (actor.system.darkSide ?? 0) + 1 });
  }
  if ( added ) { bonus += added.total; line += addedLine; rolls.push(added); }
  // (A plain number a friend's talent puts on it.)
  if ( adds ) { bonus += adds; line += ` ${game.i18n.format("SAGA.Force.cardPlus", { bonus: adds, source: addsFrom })}`; }
  // More dice from something of theirs, and what calling on it costs.
  if ( more && source ) line += ` (${source})`;
  if ( darkSide ) await actor.update({ "system.darkSide": (actor.system.darkSide ?? 0) + darkSide });
  return { bonus, line, rolls };
}

/**
 * Levels were completed (locked): the unspent Force Points of the level before are lost and the new
 * level's are gained, and each level brings a Destiny Point. Under the daily rule Force Points do not
 * come with levels.
 * @param {Actor} actor     After its levels were locked
 * @param {number} before   How many levels were complete before
 * @param {number} after    How many are now
 */
export async function onLevelsCompleted(actor, before, after) {
  const gain = levelGain(before, after);
  if ( !gain.levels ) return;
  const s = actor.system;
  // A Destiny Point for each level, but only for a character with a destiny, and never more of them than their level.
  const destiny = destinyGain({ levels: gain.levels + (s._source.progression ?? []).slice(before, after).reduce((n, e) => n + (actor.items.get(e.classId)?.system.moreDestiny ?? 0), 0), has: (SAGA.options?.destinies !== false) && !!sortDestinies(actor.itemTypes?.destiny ?? []).active, points: s.destinyPoints?.value ?? 0, level: after });
  const changes = { "system.destinyPoints.value": (s.destinyPoints?.value ?? 0) + destiny, "system.forcePoints.grantedLevel": after };
  const daily = !!SAGA.options?.dailyForcePoints;
  // The points of the level just completed: the base of the class taken at that level plus half that level,
  // whatever levels have been added after it and not yet completed.
  const cls = actor.items.get(s._source.progression[after - 1]?.classId);
  const points = s.rules?.has("noForcePoints") ? 0 : cls ? (cls.system.forcePoints ?? 0) + Math.floor(after / 2) + (s.modifiers?.totals?.forcePoints ?? 0) : null;
  if ( !daily && (points !== null) ) changes["system.forcePoints.value"] = points;
  await actor.update(changes);
  // Money that comes with each level (Wealth).
  const wealth = (s.modifiers?.totals?.["credits.perLevel"] ?? 0) * gain.levels;
  if ( wealth > 0 ) await (await import("./ledger.mjs")).changeCredits(actor, wealth, game.i18n.localize("SAGA.Force.levelWealth"));
  const parts = [game.i18n.format("SAGA.Force.levelDone", { level: after }),
    ...((daily || (points === null)) ? [] : [game.i18n.format("SAGA.Force.levelPoints", { points })]),
    ...(destiny ? [game.i18n.format("SAGA.Force.levelDestiny", { destiny })] : [])];
  ui.notifications.info(`${actor.name}: ${parts.join(" ")}`);
  return say(actor, parts.join(" "));
}

/** A new day under the daily rule: the day's Force Points, with nothing carried over. */
export async function onNewDay(actor, { quiet = false } = {}) {
  if ( !SAGA.options?.dailyForcePoints || (actor.system.forcePoints?.max == null) ) return "";
  await actor.update({ "system.forcePoints.value": actor.system.forcePoints.max });
  const text = game.i18n.format("SAGA.Force.newDay", { names: `${actor.name} (${actor.system.forcePoints.max})` });
  if ( quiet ) return text;
  ui.notifications.info(text);
  await say(actor, text);
  return text;
}

/**
 * The other things a Force Point buys, from the sheet: lower the Dark Side Score, avoid death, or
 * bring back a spent Force power.
 */
export async function useForcePoint(actor) {
  const s = actor.system;
  if ( (s.forcePoints?.value ?? 0) < 1 ) return ui.notifications.warn("SAGA.Force.none", { localize: true });
  const F = key => game.i18n.localize(`SAGA.Force.${key}`);
  const escape = foundry.utils.escapeHTML;
  const powers = (actor.itemTypes.forcePower ?? []).filter(item => item.system.spent && !item.flags?.[ID]?.borrowed);
  // Optional rule: atoning takes a day, once at each level.
  const slow = !!SAGA.options?.slowAtonement, atoned = slow && !thisLevel(actor.getFlag(ID, "atoned"), s.level), lost = lostToDark(s.darkSide ?? 0, s.abilities.wis.value);
  // What lowering the score by 1 costs: a point, and more for some.
  const price = 1 + Math.max(0, s.modifiers?.totals?.["darkSide.price"] ?? 0), poor = (s.forcePoints?.value ?? 0) < price;
  // (What it takes, or why it is shut, behind the chip; what it costs beyond a point, on it.)
  const option = (value, label, hint, off = false, cost = "") => `<label class="saga-tick mode${off ? " off" : ""}" data-tooltip="${escape(hint)}"><input type="radio" name="use" value="${value}"${off ? " disabled" : ""}><span>${label}${cost ? `<small>${cost}</small>` : ""}</span></label>`;
  const content = `<div class="saga-roll-dialog">
    ${option("darkSide", F("lower"), F(lost ? "lowerLost" : atoned ? "lowerDone" : slow ? "lowerSlow" : "lowerHint"), !(s.darkSide > 0) || poor || lost || atoned || (slow && !!combatantOf(actor)), (price > 1) ? game.i18n.format("SAGA.Force.lowerPrice", { n: price }) : "")}
    ${option("death", F("death"), F("deathHint"), !actor.statuses.has("dead"))}
    ${option("power", F("power"), F("powerHint"), !powers.length)}
    ${powers.length ? `<div class="form-group" data-for="power"><label>${F("which")}</label><div class="form-fields"><select name="power">${powers.map(p => `<option value="${p.id}">${escape(p.name)}</option>`).join("")}</select></div></div>` : ""}
    ${((powers.length > 1) && (s.modifiers?.totals?.["power.regain"] > 0)) ? `<div class="form-group" data-for="power"><label>${F("whichToo")}</label><div class="form-fields"><select name="power2">${powers.map((p, i) => `<option value="${p.id}"${(i === 1) ? " selected" : ""}>${escape(p.name)}</option>`).join("")}</select></div></div>` : ""}
    ${spentThisRound(actor) ? `<p class="hint">${F("already")}</p>` : ""}
  </div>`;
  const picked = await foundry.applications.api.DialogV2.prompt({
    window: { title: "SAGA.Force.title", icon: "fa-solid fa-star" },
    classes: ["saga", "saga-roll-window"], position: { width: 420 }, content, render: (event, dialog) => choosesFirst(dialog.element),
    ok: { label: F("spendButton"), callback: (event, button) => new foundry.applications.ux.FormDataExtended(button.form).object },
    rejectClose: false
  });
  if ( !picked?.use ) return;
  // Avoiding death is for one who has just been killed: the point is spent there, and they live, unconscious.
  if ( picked.use === "death" ) return (await import("./recovery.mjs")).avoidDeath(actor);
  // Lowering the Dark Side Score is a swift action; the other two are reactions.
  if ( (picked.use === "darkSide") && !slow && !(await takeAction(actor, "swift", { what: F("lower") })) ) return;
  if ( !(await spendForcePoint(actor, { ask: false })) ) return;
  for ( let n = 1; (picked.use === "darkSide") && (n < price); n++ ) await spendForcePoint(actor, { ask: false, uncounted: true });
  if ( picked.use === "darkSide" ) {
    await actor.update({ "system.darkSide": Math.max(0, (s.darkSide ?? 0) - 1) });
    if ( slow ) { await actor.setFlag(ID, "atoned", s.level); await (await import("./clock.mjs")).spendTime(actor, { name: F("atoning"), takes: "1", takesUnit: "day" }); }
    return say(actor, game.i18n.format(slow ? "SAGA.Force.didAtone" : "SAGA.Force.didLower", { name: actor.name, score: Math.max(0, (s.darkSide ?? 0) - 1) }));
  }
  const power = actor.items.get(picked.power);
  // (Some have two back for it.)
  const back = [...new Set([power, (s.modifiers?.totals?.["power.regain"] > 0) ? actor.items.get(picked.power2) : null].filter(Boolean))];
  if ( back.length ) await actor.updateEmbeddedDocuments("Item", back.map(p => ({ _id: p.id, "system.spent": false })));
  return say(actor, game.i18n.format((back.length > 1) ? "SAGA.Force.didPowers" : "SAGA.Force.didPower", { name: actor.name, power: back[0]?.name ?? "", other: back[1]?.name ?? "" }));
}
