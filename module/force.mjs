/**
 * Force techniques, secrets, regimens and traditions.
 *
 *   - A Force technique is a lasting improvement to a use of the Force: its modifiers and reminders are the
 *     character's, like a talent's.
 *   - A Force secret is activated by spending a Force Point or a Destiny Point when a Force power is used.
 *   - A Force regimen is an exercise done in downtime. A Use the Force check sets how well it goes, and its
 *     benefit lasts 24 hours. Only one regimen's benefit is had in any 24 hours, and a regimen that was failed
 *     cannot be gained from for 24 hours.
 *   - A Force tradition is a group a Force-sensitive character belongs to. It opens its talent tree to them.
 *
 * The pure parts touch nothing of Foundry and can be tested on their own.
 */
import { evalFormula, formulaData, readyDice } from "./formula.mjs";
import { unleashedAt, unleashedOf } from "./unleashed.mjs";
import { SAGA } from "./config.mjs";
import { promptCheck, rollWeaponAttack, rollCheck } from "./rolls.mjs";
import { applyRuleEffect, inForceName, useEffect, usesOf, spendItemUse } from "./effects.mjs";
import { spendForcePoint, spentThisRound } from "./forcepoints.mjs";
import { takeAction, turnContext } from "./turn.mjs";
import { relay, onRelay } from "./relay.mjs";
import { rollModifiers } from "./modifiers.mjs";
import { immuneTo, immunitiesAgainst, immunityText } from "./immunity.mjs";
import { areaOutcome, shareRows, keepMore, groupDice } from "./area.mjs";
import { coverForTokens, coverFromPoint, inSight, spaceOf, tokensNear } from "./cover.mjs";
import { EFFECT_DURATIONS, startFor, roundsOf, flatFootedTo } from "./effects.mjs";

import { placeArea } from "./placement.mjs";
import { isDeed } from "./deeds.mjs";
import { placeOf } from "./near.mjs";
import { strengthCheck, squaresBack, driveBack } from "./contest.mjs";
import { guardOf, hasItem, isShape } from "./powerfields.mjs";
import { disarmAfter, disarmFlag, drainFrom, powerAnswered, rebuke, registerPowerDeeds } from "./powerdeeds.mjs";
import { givenTo } from "./useresults.mjs";
import { kindOf, pickTarget, countsSeen } from "./effects.mjs";
import { orgTypesOf } from "./prestige.mjs";
import { inArea } from "./area.mjs";

const ID = "saga-edition";
const DAY = 24 * 3600;

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** The band a regimen's check result falls in: the highest whose DC it reaches. Null: the regimen fails. */
export function regimenTier(tiers, total) {
  return [...(tiers ?? [])].sort((a, b) => a.dc - b.dc).filter(tier => total >= tier.dc).at(-1) ?? null;
}

/**
 * Whether a regimen may be performed for its benefit now.
 * @param {object} o
 * @param {number|null} o.benefitSince  When the character last gained a regimen's benefit (world time)
 * @param {number|null} o.failedAt      When this regimen was last failed
 * @param {number} o.now
 * @returns {""|"benefit"|"failed"} why not, or "" when it may
 */
export function regimenBlocked({ benefitSince = null, failedAt = null, now }) {
  if ( (benefitSince !== null) && (now - benefitSince < DAY) ) return "benefit";
  if ( (failedAt !== null) && (now - failedAt < DAY) ) return "failed";
  return "";
}

/**
 * Whether a character may join a tradition, from the fields the tradition sets.
 * @returns {""|"sensitive"|"species"|"darkSide"} why not, or "" when they may
 */
export function traditionRefusal({ sensitive, species = "", darkSide = 0, orgTypes = [], owned = [] }, { species: wanted = "", darkSide: least = 0, needOrgTypes = [], needItems = [], gmJudges = false }) {
  if ( !sensitive ) return "sensitive";
  const low = list => [...(list ?? [])].map(s => String(s).trim().toLowerCase()).filter(Boolean);
  const allowed = wanted.split(/,|\bor\b/i).map(s => s.trim().toLowerCase()).filter(Boolean);
  if ( allowed.length && !allowed.includes(species.trim().toLowerCase()) ) return "species";
  if ( darkSide < least ) return "darkSide";
  // Membership of an organization of a kind, one of the powers or talents it names, and last what only the GM can judge.
  if ( low(needOrgTypes).length && !low(needOrgTypes).some(k => low(orgTypes).includes(k)) ) return "organization";
  if ( low(needItems).length && !low(needItems).some(n => low(owned).includes(n)) ) return "items";
  return gmJudges ? "gm" : "";
}

/**
 * Whether the user of a power has moved since it was used: its token is no longer where it stood then, or it has moved this turn.
 * `at`: { x, y, scene } kept on the power's marker; `token`: { x, y, parent: { id } }; `movedNow`: squares moved this turn.
 */
export const hasMoved = (at, token, movedNow = 0) => (movedNow > 0) || (!!at && !!token && ((token.x !== at.x) || (token.y !== at.y) || ((token.parent?.id ?? "") !== at.scene)));

/**
 * What a weapon wielded by a power attacks and hurts with: base attack bonus + the ability the power names (+ what was paid for), and
 * the weapon's own dice + half the heroic level + that ability. Nothing else of its wielder's counts.
 */
export function wieldedNumbers({ bab = 0, mod = 0, heroic = 0, bonus = 0, damage = "" } = {}) {
  const more = Math.floor(heroic / 2) + mod;
  return { attackFixed: bab + mod + bonus, damage: !more ? damage : `${damage} ${(more < 0) ? "-" : "+"} ${Math.abs(more)}` };
}

/**
 * The places a creature can be pulled to beside another: every place of its own size on the grid that touches the other's space and
 * overlaps nobody, nearest to where it stands first. All of { x, y, width, height } in pixels and squares as a token has them.
 */
export function besideSpaces(user, mover, others = [], grid = 100) {
  const w = mover.width ?? 1, h = mover.height ?? 1, uw = user.width ?? 1, uh = user.height ?? 1, out = [];
  const overlaps = (a, b) => (a.x < b.x + ((b.width ?? 1) * grid)) && (b.x < a.x + ((a.width ?? 1) * grid)) && (a.y < b.y + ((b.height ?? 1) * grid)) && (b.y < a.y + ((a.height ?? 1) * grid));
  for ( let i = -w; i <= uw; i++ ) for ( let j = -h; j <= uh; j++ ) {
    const at = { x: user.x + (i * grid), y: user.y + (j * grid), width: w, height: h };
    if ( overlaps(at, user) || others.some(o => overlaps(at, o)) ) continue;
    out.push({ x: at.x, y: at.y, far: squaresOff((at.x - mover.x) / grid, (at.y - mover.y) / grid) });
  }
  return out.sort((a, b) => (a.far - b.far) || (a.y - b.y) || (a.x - b.x));
}

/**
 * Whether damage held for a later moment has run out. Counted to the end of its user's turn in the round `until` (begun on the turn at
 * place `startTurn` of the round): over once that turn is past. Damage that falls as its user's turn ends still falls at the end of that
 * last turn: `endedRound` is the round of its user's own turn that has just ended, null when it is another moment.
 */
export function pulseOver({ until = null, startTurn = 0 }, { round = 0, turn = 0 }, endedRound = null) {
  if ( until === null ) return false;
  if ( endedRound !== null ) return endedRound > until;
  return (round > until) || ((round === until) && (turn > startTurn));
}

/** Whether a check reaches the first of a power's results. Under it nothing happens, whatever defense it beat, and there is nothing to keep going. */
export const reachesFirst = (tiers, total) => !(tiers ?? []).length || !!regimenTier(tiers, total);

/** The Force powers an item for one power may be chosen for: those its owner knows, less those another of the same thing already has. */
export function powersToChoose(known = [], taken = []) {
  const gone = new Set(taken.map(n => String(n).trim().toLowerCase()).filter(Boolean)), seen = new Set();
  return known.map(n => String(n).trim()).filter(n => n && !gone.has(n.toLowerCase()) && !seen.has(n.toLowerCase()) && seen.add(n.toLowerCase())).sort((a, b) => a.localeCompare(b));
}

/** Whether a character has as many Force techniques, secrets or regimens as its classes and feats give: one more is one too many. */
/** Whether the powers that lack every tied descriptor are more than the places not tied to one (suite of `allowed`, `tied`: descriptor to places). */
export const tiedShort = (allowed, tied, loose) => loose > Math.max(0, allowed - Object.values(tied ?? {}).reduce((a, b) => a + b, 0));
export const loreFull = (allowed, have) => Number.isFinite(allowed) && (have >= allowed);

/**
 * What a Force power does at a check result.
 * @param {{dc: number, text: string, damage: string}[]} tiers  Its bands; empty for an all-or-nothing power
 * @param {number} total       The Use the Force check
 * @param {boolean|null} beat  Whether the check beat the target's defense (null: not set against one)
 * @param {object} power       damage, halfOnMiss
 * @returns {{works: boolean, tier: object|null, damage: string, half: boolean}}
 */
export function powerOutcome(tiers, total, beat, { damage = "", halfOnMiss = false } = {}) {
  const tier = regimenTier(tiers, total);
  // With bands, a result under the first does nothing. Set against a defense, failing to beat it does nothing
  // either, except for a power that still deals half its damage.
  const reached = !(tiers ?? []).length || !!tier;
  const works = reached && (beat !== false);
  const half = reached && (beat === false) && !!halfOnMiss;
  return { works, tier: works ? tier : null, damage: (works || half) ? (tier?.damage || damage || "") : "", half };
}

/**
 * How a power's check stands against one creature: its defense with everything it has against a check of this
 * kind from this roller, what its size adds where the power says so, what it is immune to, and for an area
 * attack its cover from the one using the power and its Evasion.
 * @returns {{immune?: boolean, by?: string, beat: boolean, margin: number, share: string, note: string}}
 */
/** Whom an area round a token takes in: everyone, its enemies, its allies, or those the dark side has touched. */
const takesIn = (mine, who) => ({ enemies: t => t.disposition !== mine.disposition, allies: t => t.disposition === mine.disposition,
  droids: t => !!t.actor && (kindOf(t.actor) === "droid"), darkSide: t => (t.actor?.system.darkSideTargeted ?? t.actor?.system.darkSide ?? 0) >= 1 }[who] ?? (() => true));

/**
 * Damage of a power that falls later: rolled when its moment comes, on a card of its own with a line for each
 * creature it falls on.
 */
export async function pulse(actor, p, tokens, line) {
  const roll = await new foundry.dice.Roll(p.dice).evaluate();
  const dealt = Math.max(1, roll.total);
  const rows = tokens.map(t => ({ scene: t.parent.id, token: t.id, name: t.name, cover: "none", share: "full", label: "", note: "" }));
  // What comes with it goes on each creature it reaches.
  for ( const g of p.gives ?? [] ) {
    const from = unleashedAt(g.item) ?? await fromUuid(g.item), on = tokens.map(standIn).filter(t => t?.actor);
    if ( from && on.length ) await useEffect(actor, from, g.index, { free: true, tokens: on, vars: { total: p.total ?? 0 } });
  }
  return roll.toMessage({
    speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), flavor: escape(p.power),
    flags: { [ID]: { ...(p.of ? { pulseOf: p.of } : {}), roll: { actor: actor.uuid, item: null, name: p.power, total: null, natural: 0, verdict: null, damageKinds: [], history: [], area: rows,
      card: { title: p.power, sub: actor.name, damageOnly: true, lines: [], notes: [], remember: [], outcome: [line] },
      damageRoll: { total: dealt, formula: roll.formula, types: p.type ? [p.type] : [], notes: [] } },
    damage: { total: dealt, ignoreDR: false, kind: "", types: [p.type || "force"], area: rows.map(r => ({ ...r, amount: dealt })), actor: actor.uuid, when: [], targets: [] } } }
  });
}

/** What was true of the attack a power answered. */
const answeredWhen = id => [...(game.messages.get(id ?? "")?.flags?.[ID]?.roll?.when ?? [])];

/** A token as the effects take their targets: the one on the map, or where its scene is not the one in view its document in the same shape. */
const standIn = doc => doc ? (doc.object ?? { actor: doc.actor, document: doc, id: doc.id, name: doc.name }) : null;
/** The scene a creature's token stands on. */
const hereScene = actor => (actor?.token ?? actor?.getActiveTokens?.(false, true)[0])?.parent ?? game.scenes.find(s => s.tokens.some(t => t.actor === actor)) ?? null;
/** Its user's token: on the scene in view, or on the scene named (that of whoever it was used on). */
const userToken = (actor, scene = null) => actor?.token ?? actor?.getActiveTokens?.(false, true)[0] ?? (scene ?? hereScene(actor))?.tokens.find(t => t.actor === actor) ?? null;

function judgePower(actor, token, s, total, natural, kinds, area = null, chosen = [], tags = [], stood = null) {
  const them = token.actor, wide = chosen.some(d => d.asAreaAttack), half = s.halfOnMiss || wide || chosen.some(d => d.missesHalf), key = wide ? "reflex" : s.versus;
  const entry = immuneTo(immunitiesAgainst(them, actor), [...kinds, `${key}Defense`]);
  if ( entry ) return { immune: true, by: immunityText(entry), beat: false, margin: 0, share: "none", note: "" };
  const theirs = rollModifiers(them.system.modifiers?.reminders ?? [], [`defense.${key}`], "", { skipPlain: true, kinds, against: [actor.uuid], tags });
  const size = s.sizeBonus ? (SAGA.powerSizeBonus[them.system.size] ?? 0) : 0;
  // (A check of its own may stand in for that defense: powerdeeds.mjs standIn.)
  const defense = ((stood?.defense === key) ? stood.total : (them.system.defenses?.[key]?.total ?? 10)) + theirs.bonus + size + guardOf(s, total) + chosen.reduce((n, d) => n + penaltyFor(them, actor, d), 0);
  const notes = size ? [game.i18n.format("SAGA.ForcePower.sizeNote", { bonus: size })] : [];
  if ( s.areaAttack || wide ) {
    // An area placed away from its user is judged from its centre, as a burst is; a cone, or no placed area, from its user.
    const from = userToken(actor, token.document.parent);
    const cover = area?.centre ? coverFromPoint(area.centre, token.document).level
      : (from && (from.parent === token.document.parent)) ? coverForTokens(from, token.document).level : "none";
    const r = areaOutcome({ total, natural: null, minimum: 0, reflex: defense, cover, evasion: !!them.system.rules?.has("evasion"), coverBonus: key === "reflex", halfOnMiss: half });
    if ( r.reason ) notes.push(game.i18n.localize(`SAGA.Area.reason.${r.reason}`));
    return { beat: r.hit, margin: total - defense, share: r.share, note: notes.join(", ") };
  }
  const beat = total >= defense;
  return { beat, margin: total - defense, share: beat ? "full" : (half ? "half" : "none"), note: notes.join(", ") };
}

/* -------------------------------------------- */

/**
 * The check to hold on to a power after taking damage while keeping it going: Use the Force against 15 + the
 * damage. Failed, the power is no longer kept going.
 */
async function holdOn(actor, { effect, power, dc }, note = null, index = 0) {
  if ( !actor.effects.has(effect) ) return;
  const message = await promptCheck(actor, { mod: actor.system.skills.useTheForce.total, flavor: P("maintaining", { name: power }),
    targets: ["skill.useTheForce", "skill.all"],
    use: { action: "", take20: false, tags: [power, "force power", "maintaining"], resolve: () => ({ dc: { value: dc, label: "" } }) } });
  if ( !message ) return;
  const total = message.rolls?.[0]?.total ?? 0;
  if ( total < dc ) await actor.effects.get(effect)?.delete({ sagaEnd: true });
  // Rolled once: the note's button is then spent.
  if ( note?.canUserModify(game.user, "update") ) await note.update({ [`flags.${ID}.holdOn`]: (note.flags?.[ID]?.holdOn ?? []).map((h, i) => (i === index) ? { ...h, done: true } : h) });
  const was = message.flags?.[ID]?.roll?.card ?? {};
  return message.update({ [`flags.${ID}.roll.card.outcome`]: [...(was.outcome ?? []), P(total < dc ? "lost" : "held", { name: power })] });
}

/**
 * Whether the next attack of a power whose attacks each go on a different creature (`attacksApart`) may be made at what is targeted now.
 * @param {string[]} aimed    The actors targeted, by uuid
 * @param {string[]} struck   Those its earlier attacks were made at
 * @returns {string}          "" when it may, else "none" (nobody targeted) or "again" (attacked already)
 */
export const apartWhy = (aimed, struck = []) => !aimed.length ? "none" : aimed.some(u => struck.includes(u)) ? "again" : "";

/**
 * Make one of the lightsaber attacks a power grants: with a lightsaber in hand (with two, turn about), at no
 * action of its own, tagged with the power's name so what the power gives for it applies.
 */
async function powerAttack(message) {
  const p = message.flags?.[ID]?.power, actor = p ? fromUuidSync(p.actor) : null;
  if ( !actor?.isOwner || !((p.attacks ?? 0) > (p.attacksMade ?? 0)) ) return;
  // (A power that wields weapons by itself attacks with one of those: chosen, where it has several.)
  const power = p.ctx?.item ? fromUuidSync(p.ctx.item) : null, wielded = power?.system?.wields ? wieldedOf(actor, power.id) : null;
  const sabers = wielded ?? (actor.itemTypes.weapon ?? []).filter(w => w.system.lightsaber && (w.system.carry === "held"));
  if ( !sabers.length ) return ui.notifications.warn(P(wielded ? "noWeaponToWield" : "noLightsaber", { name: actor.name }));
  let weapon = sabers[(p.attacksMade ?? 0) % sabers.length];
  if ( wielded && (wielded.length > 1) ) { const { pickFrom } = await import("./picker.mjs"), got = await pickFrom(wielded.map(w => ({ id: w.id, name: w.name, img: w.img, words: w.system.damage ?? "" })), { title: p.name }); if ( !got ) return; weapon = actor.items.get(got.id); }
  // Each at a different creature: of several targeted, the first not attacked yet. One attacked already is refused to a player, the GM is told.
  const already = p.struck ?? [], apart = !!power?.system.attacksApart, T = await import("./triggers.mjs");
  if ( apart && (game.user.targets.size > 1) ) [...game.user.targets].find(t => t.actor && !already.includes(t.actor.uuid))?.setTarget(true, { releaseOthers: true });
  let told = "";
  const mayAim = () => {
    const aimed = [...game.user.targets].filter(t => t.actor), why = apart ? apartWhy(aimed.map(t => t.actor.uuid), already) : "";
    // (Said once of the same creature: before the window opens, and again only if somebody else is targeted when it is rolled.)
    const now = why + aimed.map(t => t.id).join(), again = now === told;
    told = now;
    if ( why && !again ) ui.notifications.warn(P(`apart.${why}`, { power: p.name, name: aimed.find(t => already.includes(t.actor.uuid))?.name ?? "" }));
    return !why || game.user.isGM;
  };
  if ( !mayAim() ) return;
  const made = await rollWeaponAttack(actor, weapon, { granted: { tags: [p.name, "form attack"], as: p.attackAs ?? "", mayAim } });
  if ( !made || !message.canUserModify(game.user, "update") ) return;
  // (Movement given between two of its attacks is over with the next one.)
  await T.endBetween(actor, message.id);
  // Whether it hit is kept: some things wait for every attack to have hit.
  const r = (Array.isArray(made) ? made[0] : made)?.flags?.[ID]?.roll, v = r?.verdict;
  const hit = (v?.kind === "attack") && (r.natural !== 1) && ((r.natural === 20) || (r.total >= v.defense));
  // The card knows the power it came of (a disarm follows its damage); a miss may still do half.
  const blow = Array.isArray(made) ? made[0] : made, struck = (p.missHalf && !hit && v?.target) ? fromUuidSync(v.target) : null, on = struck?.token ?? struck?.getActiveTokens?.(false, true)[0] ?? null;
  if ( r ) await blow.update({ [`flags.${ID}.formAttack`]: message.id,
    ...(on ? { [`flags.${ID}.roll.missHalf`]: true, [`flags.${ID}.roll.area`]: [{ scene: on.parent.id, token: on.id, name: on.name, cover: "none", share: "half", label: "", note: P("halfOnMissLine") }] } : {}) });
  const now = message.flags[ID].power, count = (now.attacksMade ?? 0) + 1, hits = (now.hits ?? 0) + (hit ? 1 : 0);
  await message.update({ [`flags.${ID}.power.attacksMade`]: count, [`flags.${ID}.power.hits`]: hits, ...(v?.target ? { [`flags.${ID}.power.struck`]: [...already, v.target] } : {}) });
  if ( count < now.attacks ) await T.tell(actor, v?.target ? fromUuidSync(v.target) : null, ["betweenAttacks"], { tags: T.powerTags(power), message: message.id, power: p.name });
  if ( (count !== now.attacks) || (hits !== now.attacks) ) return;
  const item = now.ctx?.item ? await fromUuid(now.ctx.item) : null, total = message.flags[ID].roll?.total ?? 0;
  const waiting = (item?.system.effects ?? []).map((def, index) => ({ def, index })).filter(e => e.def.afterHits && (!e.def.atResult || (total >= e.def.atResult)));
  if ( !waiting.length ) return;
  const top = Math.max(...waiting.map(e => e.def.atResult ?? 0));
  const given = waiting.filter(e => (e.def.atResult ?? 0) === top);
  for ( const e of given ) await useEffect(actor, item, e.index, { free: true });
  const card = message.flags[ID].roll?.card ?? {};
  await message.update({ [`flags.${ID}.roll.card.outcome`]: [...(card.outcome ?? []), P("allHit"), P("given", { name: given.map(e => e.def.label || item.name).join(", ") })] });
}

/** The weapons a power of this creature's wields by itself: copies of its own, there while the power is kept going. */
const wieldedOf = (actor, id) => actor.items.filter(i => i.flags?.[ID]?.wieldedBy === id);
const dropWielded = async (actor, id) => { const gone = wieldedOf(actor, id).map(i => i.id); if ( gone.length ) await actor.deleteEmbeddedDocuments("Item", gone); };
const hereOf = actor => { const t = actor.getActiveTokens?.(false, true)[0] ?? null; return t ? { x: t.x, y: t.y, scene: t.parent?.id ?? "" } : null; };

/**
 * A power takes up one-handed melee weapons its user has in hand (one, and as many more as a technique allows) and fights with them:
 * each is there as an attack of its own with the power's numbers for as long as the power is kept going. Kept going, the numbers
 * are worked out again. Returns a line for the card.
 */
async function wieldWeapons(actor, item, { more = 0, bonus = 0, maintain = false } = {}) {
  const s = item.system, sys = actor.system, mod = sys.abilities?.[s.wields]?.mod ?? 0;
  const numbers = (damage, plus) => wieldedNumbers({ bab: sys.bab ?? 0, mod, heroic: sys.damageLevel ?? sys.heroicLevel ?? 0, bonus: plus, damage });
  if ( maintain ) {
    const mine = wieldedOf(actor, item.id);
    if ( mine.length ) await actor.updateEmbeddedDocuments("Item", mine.map(i => { const n = numbers(i.flags[ID].wieldBase ?? i.system.damage, i.flags[ID].wieldBonus ?? 0); return { _id: i.id, "system.attackFixed": n.attackFixed, "system.damage": n.damage }; }));
    return "";
  }
  await dropWielded(actor, item.id);
  const can = (actor.itemTypes.weapon ?? []).filter(w => !w.system.ranged && !w.system.natural && (w.system.carry === "held") && ((w.system.hands ?? 1) < 2) && !w.flags?.[ID]?.wieldedBy);
  if ( !can.length ) return P("noWeaponToWield", { name: actor.name });
  let chosen = can;
  if ( can.length > 1 + more ) {
    const { pickFrom } = await import("./picker.mjs"); chosen = [];
    while ( chosen.length < 1 + more ) {
      const got = await pickFrom(can.filter(w => !chosen.includes(w)).map(w => ({ id: w.id, name: w.name, img: w.img, words: w.system.damage ?? "" })), { title: P("wieldWhich", { name: item.name }) });
      if ( !got ) break;
      chosen.push(actor.items.get(got.id));
    }
    if ( !chosen.length ) chosen = [can[0]];
  }
  await actor.createEmbeddedDocuments("Item", chosen.map(w => {
    const d = w.toObject(), n = numbers(w.system.damage, bonus); delete d._id;
    d.name = P("wieldedName", { weapon: w.name, power: item.name });
    // (It hangs in the air up to 12 squares off, and strikes whoever is beside it: its reach from its user is that.)
    Object.assign(d.system, { attackFixed: n.attackFixed, plainDamage: true, damage: n.damage, mounted: true, carry: "carried", weight: 0, reach: (s.range || 12) + 1 });
    d.flags = { ...(d.flags ?? {}), [ID]: { ...(d.flags?.[ID] ?? {}), wieldedBy: item.id, wieldOf: w.id, wieldBase: w.system.damage, wieldBonus: bonus } };
    return d;
  }));
  return P("wieldsLine", { name: item.name, weapons: chosen.map(w => w.name).join(", ") });
}

/** Whether a thing is for one Force power of its owner's choosing: something of it says "@chosenPower", or it takes a descriptor off one. */
export const asksPower = item => { const s = item?.toObject?.().system ?? item?.system ?? {}; return [...(s.rules ?? [])].includes("dropsDescriptor") || JSON.stringify([s.modifiers ?? [], s.effects ?? []]).includes("@chosenPower"); };

/** Choose the power such a thing is for, by search among the powers its owner knows. Never typed: nobody knows how a name was written down. */
export async function choosePower(item) {
  const actor = item?.parent;
  if ( !(actor instanceof foundry.documents.Actor) || !item.isOwner ) return null;
  const others = actor.items.filter(i => (i !== item) && (i.type === item.type) && (i.name === item.name)).map(i => i.system.chosenPower ?? "");
  const names = powersToChoose((actor.itemTypes.forcePower ?? []).map(p => p.name), others);
  if ( !names.length ) { ui.notifications.info(F("noPowerToChoose", { name: item.name })); return null; }
  const { pickFrom } = await import("./picker.mjs"), img = n => actor.itemTypes.forcePower.find(p => p.name === n)?.img;
  const got = await pickFrom(names.map(n => ({ id: n, name: n, img: img(n), words: "" })), { title: F("choosePower", { name: item.name }) });
  if ( got ) await item.update({ "system.chosenPower": got.name });
  return got?.name ?? null;
}

const F = (key, data) => data ? game.i18n.format(`SAGA.ForceLore.${key}`, data) : game.i18n.localize(`SAGA.ForceLore.${key}`);
const escape = text => foundry.utils.escapeHTML(String(text ?? ""));
const say = (actor, html) => foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), content: html });

/** Perform a regimen: the check, the band it reaches, and the benefit for the next 24 hours. */
export async function performRegimen(actor, item) {
  if ( !actor?.isOwner || !item ) return;
  const now = game.time.worldTime, flags = actor.flags?.[ID] ?? {};
  const why = regimenBlocked({ benefitSince: flags.regimenAt ?? null, failedAt: flags.regimenFailed?.[item.id] ?? null, now });
  if ( why === "failed" ) return ui.notifications.warn(F("failedToday", { name: item.name }));
  if ( why === "benefit" ) {
    const sure = await foundry.applications.api.DialogV2.confirm({ window: { title: item.name }, content: `<p>${escape(F("oneADay", { name: flags.regimenName ?? "" }))}</p>`, rejectClose: false });
    if ( !sure ) return;
  }
  const message = await rollRegimen(actor, item);
  if ( !message ) return;
  // (The card says whose result it is: a Force Point or a reroll put on it afterwards has the regimen judged again.)
  await message.setFlag(ID, "regimen", { item: item.uuid, why, at: now });
  return inTurn(message.id, () => judgeRegimen(message, actor, item));
}

/** A regimen's card is judged once at a time: what it gave has to be in place before it can be taken back. */
const judging = new Map();
const inTurn = (id, fn) => { const next = (judging.get(id) ?? Promise.resolve()).then(fn).catch(err => console.error(err)); judging.set(id, next); return next; };

/**
 * What the check of a regimen performed from the sheet comes to, by its card as it stands. Where an earlier judging of the same card
 * gave another band, what that one brought is taken back first.
 */
async function judgeRegimen(message, actor, item) {
  const mine = message.flags[ID].regimen, total = message.flags[ID].roll?.total ?? message.rolls?.[0]?.total ?? 0, dc = regimenTier(item.system.tiers, total)?.dc ?? 0;
  if ( !regimenChanged(mine, dc, game.time.worldTime) ) return;
  if ( mine.dc !== undefined ) await takeBackRegimen(actor, item, mine);
  const said = await applyRegimen(actor, item, total, { why: mine.why ?? "" });
  await message.setFlag(ID, "regimen", { dc, said: said?.id ?? "" });
}

/** Whether a regimen's card has to be judged (again): never judged yet, or its result has come to another band within the day it counts for. */
export const regimenChanged = (had, dc, now) => (had.dc === undefined) || ((had.dc !== dc) && (now - (had.at ?? now) < DAY));

/** What one judging of a regimen brought is undone: the day's failure, or its benefit wherever it lies; and the line that told of it. */
async function takeBackRegimen(actor, item, had) {
  const gone = () => new foundry.data.operators.ForcedDeletion();
  if ( !had.dc ) await actor.update({ [`flags.${ID}.regimenFailed.${item.id}`]: gone() });
  else if ( !had.why ) {
    const own = actor.effects.filter(e => (e.origin === item.uuid) || (e.flags?.[ID]?.regimen && (e.name === item.name))).map(e => e.id);
    if ( own.length ) await actor.deleteEmbeddedDocuments("ActiveEffect", own);
    const others = new Set(game.scenes.contents.flatMap(s => s.tokens.contents).map(t => t.actor).filter(a => a && (a !== actor)));
    for ( const a of others ) { const ids = a.effects.filter(e => e.origin === item.uuid).map(e => e.id); if ( ids.length ) await relay("endEffects", { actor: a.uuid, ids }); }
    await actor.update({ [`flags.${ID}.regimenAt`]: gone(), [`flags.${ID}.regimenName`]: gone() });
  }
  const line = game.messages.get(had.said);
  if ( line?.canUserModify(game.user, "delete") ) await line.delete();
}

/** What a regimen's Use the Force check is rolled with: the skill, less the Dark Side Score where the regimen says so. */
export const regimenMod = (actor, item) => (actor.system.skills.useTheForce.total ?? 0) - (item.system.darkSidePenalty ? (actor.system.darkSide ?? 0) : 0);

/** A regimen's check, by whoever performs it. The card it makes. */
export async function rollRegimen(actor, item) {
  const s = item.system, dark = s.darkSidePenalty ? (actor.system.darkSide ?? 0) : 0;
  return rollCheck(actor, { mod: regimenMod(actor, item), flavor: `${item.name} (${game.i18n.localize("TYPES.Item.forceRegimen")})`,
    targets: ["skill.useTheForce", "skill.all"], choices: { tags: ["force regimen", item.name.trim().toLowerCase()], notes: [s.time && F("takes", { time: s.time }), s.needs && F("needs", { needs: s.needs }), dark && F("darkPenalty", { n: dark })].filter(Boolean) } });
}

/** What a regimen's check came to: what its band gives until the next day, or the day's failure. */
export async function applyRegimen(actor, item, total, { why = null } = {}) {
  const s = item.system, now = game.time.worldTime, flags = actor.flags?.[ID] ?? {};
  why ??= regimenBlocked({ benefitSince: flags.regimenAt ?? null, failedAt: null, now });
  const tier = regimenTier(s.tiers, total);
  if ( !tier ) {
    await actor.update({ [`flags.${ID}.regimenFailed.${item.id}`]: now });
    return say(actor, `<p>${escape(F("failed", { name: item.name, total }))}</p>`);
  }
  // A regimen done for the story only, while another's benefit still holds, gives nothing more.
  if ( why === "benefit" ) return say(actor, `<p>${escape(F("noBenefit", { name: item.name, other: flags.regimenName ?? "" }))}</p>`);
  // The band reached gives its own: modifiers and effects from its DC (and those from no particular result).
  const reachedBy = x => !(x.atResult > 0) || (x.atResult === tier.dc);
  const [effect] = await applyRuleEffect(actor, { name: item.name, text: tier.text, modifiers: (s.toObject().modifiers ?? []).filter(reachedBy), duration: "day" });
  await effect?.setFlag(ID, "regimen", true);
  // (What goes on somebody else, an ally of the user's: pointed at, when nobody is targeted.)
  const forOther = (s.effects ?? []).some(d => reachedBy(d) && (d.applies === "target"));
  if ( forOther && !game.user.targets.size && canvas?.ready ) { const { pickTarget } = await import("./effects.mjs"); await pickTarget(actor, item.name); }
  for ( const [index, def] of (s.effects ?? []).entries() ) if ( reachedBy(def) ) await useEffect(actor, item, index, { free: true, vars: { total } });
  await actor.update({ [`flags.${ID}.regimenAt`]: now, [`flags.${ID}.regimenName`]: item.name });
  return say(actor, `<p><strong>${escape(F("done", { name: item.name, total, dc: tier.dc }))}</strong></p><p>${escape(tier.text)}</p><p class="hint">${escape(F("lasts"))}</p>`);
}

/** Activate a Force secret: spend what it costs, and say what it does. */
export async function useSecret(actor, item) {
  if ( !actor?.isOwner || !item ) return;
  let cost = item.system.cost;
  if ( cost === "either" ) {
    cost = await foundry.applications.api.DialogV2.wait({ window: { title: item.name }, rejectClose: false, content: `<p>${escape(F("which"))}</p>`,
      buttons: [{ action: "force", label: F("spendForce") }, { action: "destiny", label: F("spendDestiny") }] });
    if ( !cost ) return;
  }
  if ( cost === "force" ) { if ( !(await spendForcePoint(actor)) ) return; }
  else if ( cost === "destiny" ) {
    const have = actor.system.destinyPoints?.value ?? 0;
    if ( have < 1 ) return ui.notifications.warn("SAGA.Destiny.none", { localize: true });
    await actor.update({ "system.destinyPoints.value": have - 1 });
  }
  return say(actor, `<p><strong>${escape(item.name)}</strong>${cost ? ` <small>(${escape(F(cost === "force" ? "spentForce" : "spentDestiny"))})</small>` : ""}</p>${item.system.description ?? ""}`);
}

/** What a character lacks for a tradition, in words, or "": shown on the sheet, and said when it joins (a player is refused, the GM told). */
export function traditionWarning(actor, item, { joined = true } = {}) {
  const why = traditionRefusal({ sensitive: !!actor.system.rules?.has("forceSensitivity"), species: actor.system.speciesName ?? "", darkSide: actor.system.darkSide ?? 0, orgTypes: orgTypesOf(actor),
    owned: [...(actor.itemTypes?.forcePower ?? []), ...(actor.itemTypes?.talent ?? []), ...(actor.itemTypes?.feat ?? [])].map(i => i.name) }, item.system);
  // (What the GM judged as it joined is settled: it is not said again on the sheet.)
  if ( !why || (joined && (why === "gm")) ) return "";
  return F(`refuse.${why}`, { name: item.name, species: item.system.species, darkSide: item.system.darkSide, kinds: [...(item.system.needOrgTypes ?? [])].join(", "), items: [...(item.system.needItems ?? [])].join(", "), requirements: item.system.requirements });
}
/** Joining a tradition without what it asks: a player is refused, the GM is told and it stands. */
let saidOfJoining = { key: "", at: 0 };
export function mayJoinTradition(actor, item) {
  const why = traditionWarning(actor, item, { joined: false }), key = `${actor.uuid}|${item.name}`;
  // (Asked twice for one joining, by the sheet and as the item is made: said once.)
  if ( why && !((saidOfJoining.key === key) && (Date.now() - saidOfJoining.at < 3000)) ) ui.notifications.warn(why);
  saidOfJoining = { key, at: Date.now() };
  return !why || game.user.isGM;
}

/** A Force power that is only lent (by an effect, or borrowed from the dark side): it takes no place in the suite. */
export const lentPower = item => ["fromEffect", "borrowed", "lent"].some(key => item.flags?.[ID]?.[key]);

/** How many Force techniques, secrets or regimens a character may have: null where nothing counts them. */
const loreAllowed = (actor, type) => ({ forceTechnique: actor.system.forceTechniquesAllowed, forceSecret: actor.system.forceSecretsAllowed, forceRegimen: actor.system.modifiers?.totals?.forceRegimens || 0 })[type] ?? null;

/** What the Force tab shows of a character's regimens: whether one's benefit is running. */
export function regimenContext(actor) {
  const flags = actor.flags?.[ID] ?? {}, now = game.time.worldTime;
  const running = (flags.regimenAt !== undefined) && (flags.regimenAt !== null) && (now - flags.regimenAt < DAY);
  return running ? { name: flags.regimenName ?? "", hours: Math.max(1, Math.ceil((DAY - (now - flags.regimenAt)) / 3600)) } : null;
}

/* -------------------------------------------- */
/*  Force powers                                */
/* -------------------------------------------- */

import { squaresApart, squaresOff } from "./threat.mjs";
import { oneStepLower } from "./mindfields.mjs";
const P = (key, data) => data ? game.i18n.format(`SAGA.ForcePower.${key}`, data) : game.i18n.localize(`SAGA.ForcePower.${key}`);

/**
 * Use a Force power: its action, a Use the Force check (against the target's defense where the power is
 * set against one), what the result does, and the power leaves the suite whether or not it worked.
 */
/**
 * What a character has that bears on a power when it is used: the power's own paid options, and the effects of
 * the Force techniques for this power and of the Force secrets they know. Each is an effect; its fields say what
 * it changes (the action, the area, the damage, the check, what is set against the defense) and what it gives.
 * Those with no price and no "optional" mark always count; the rest are chosen in the power's dialog.
 * @returns {{always: object[], picks: object[]}}  entries { from, def, index, own }
 */
export function powerOptions(actor, item) {
  const s = item.system, desc = [...(s.descriptors ?? [])], name = item.name.trim().toLowerCase();
  const darkSide = actor.system.darkSide ?? 0;
  const holds = {
    damaging: () => !!(s.damage || (s.tiers ?? []).some(t => t.damage)), area: () => !!s.area, cone: () => s.area === "cone",
    fromSelf: () => ["cone", "around", "adjacent"].includes(s.area), maintained: () => !!s.maintain, single: () => !s.area, notLight: () => !desc.includes("lightSide"), notDark: () => !desc.includes("darkSide"),
    noDarkSide: () => darkSide === 0, darkSideIsWisdom: () => darkSide === (actor.system.abilities?.wis?.value ?? -1),
    standardOrMove: () => ["standard", "move"].includes(s.action), ofATurn: () => ["swift", "move", "standard"].includes(s.action), selfOnly: () => !!s.selfOnly, ranged: () => (s.range ?? 0) > 1
  };
  const fits = def => [...(def.needs ?? [])].every(key => holds[key]?.() ?? true) && (!def.needsItem || hasItem(actor.items, def.needsItem));
  const changes = def => !!(def.aroundTarget || def.sharesWithin || def.fullDamage || def.setEndsOn || def.onTarget || def.alsoSelf || def.ignoresCondition || def.saysTarget || def.setAction || def.setMaintain || def.setArea || def.areaTimes || def.damageTimes || def.checkBonus || def.defensePenalty || def.addsDescriptor || def.ignoreDR || def.moreTargets || def.rangeTimes || def.rangeAny || def.moveAnywhere || def.onVehicle || def.contestEvery || def.contestNoSize || def.contestTimes || def.missesHalf || def.lastsTimes || def.harmsWeapon || def.rerollsPower || def.wieldsMore);
  // (Its own options: those with a price, and the alternatives its user picks one of.)
  const own = (s.effects ?? []).map((def, index) => ({ from: item, def, index, own: true })).filter(o => (o.def.cost || o.def.optional) && !o.def.trigger);
  const lore = [...(actor.itemTypes.forceTechnique ?? []).filter(l => (l.system.power ?? "").trim().toLowerCase() === name), ...(actor.itemTypes.forceSecret ?? [])]
    .concat(unleashedOf(actor).filter(u => (u.system.power ?? "").trim().toLowerCase() === name))
    .flatMap(l => (l.system.effects ?? []).map((def, index) => ({ from: l, def, index, own: false }))).filter(o => !o.def.trigger);
  // A talent's, feat's or class's way of using this power, or powers of its kind.
  const words = [item.name, "force power", ...desc, ...(s.form ? ["lightsaber form"] : []), ...(s.tags ?? [])].map(t => String(t).toLowerCase());
  const own2 = actor.items.filter(i => ["talent", "feat", "class"].includes(i.type)).flatMap(i => (i.system.effects ?? []).map((def, index) => ({ from: i, def, index, own: false })))
    .filter(o => [...(o.def.powerFor ?? [])].some(t => (t === "*") || words.includes(String((t === "@chosenPower") ? (o.from.system.chosenPower || "?") : t).toLowerCase())) && !(o.from.system.limit && o.from.system.used) && ((usesOf(actor, o.from, o.index)?.left ?? 1) > 0));
  const tiedTo = def => (def.atMargin !== null && def.atMargin !== undefined) || (def.atResult > 0);
  return {
    // (Its own way of being used by one with the right talent counts by itself.)
    always: [...(s.effects ?? []).map((def, index) => ({ from: item, def, index, own: true })).filter(o => o.def.needsItem && !o.def.cost && !o.def.optional && !o.def.trigger && !tiedTo(o.def) && changes(o.def)), ...lore.filter(o => !o.def.cost && !o.def.optional && (changes(o.def) || tiedTo(o.def))), ...own2.filter(o => !o.def.cost && !o.def.optional)].filter(o => fits(o.def)),
    picks: [...own, ...lore.filter(o => o.def.cost || o.def.optional), ...own2.filter(o => o.def.cost || o.def.optional)].filter(o => fits(o.def))
  };
}

/**
 * Whether an option is an addition at no price, from something other than the power, that only changes how the power's own result is
 * worked out (more damage, another kind of damage, a descriptor, no taint): it is ticked beside whatever else is chosen, not chosen
 * in its place. One that says how the power is used, stands in for what the power gives, or puts something in force of its own is not.
 */
const PICKED_ALONE = ["insteadOf", "sharesWithin", "waivesCost", "onVehicle", "nextDamage", "atResult", "atThreshold", "onOne", "onPulse", "grants", "maintainFor", "hurtsNear", "steps", "stepsFormula", "heal", "damage", "tempHp",
  "attitude", "text", "regains", "pushes", "shieldRating", "lendsPower", "lendsResult", "trigger", "prone", "asAreaAttack", "plain", "alsoDestiny"];
export const besideOthers = o => !o.own && !o.def.cost && !isShape(o.def) && !PICKED_ALONE.some(key => !!o.def[key]) && !["modifiers", "statuses", "rules", "immune"].some(key => [...(o.def[key] ?? [])].length) && !isDeed(o.def);

/** Whether what was chosen for a dark side power keeps it from marking its user: something that spares them, and no Force Point or Destiny Point spent on the power through another choice. */
export const sparesDark = defs => defs.some(d => d.sparesDarkSide) && !defs.some(d => !d.sparesDarkSide && (d.cost === "forcePoint" || d.cost === "destinyPoint" || d.alsoDestiny));

/** The region on the map of a power that stays where it was put, by the marker of whoever keeps it going. */
const regionOf = marker => marker ? [...game.scenes].flatMap(scene => [...scene.regions]).find(r => r.flags?.[ID]?.standing?.marker === marker.uuid) ?? null : null;
/** The square such a region covers, wherever it has been moved to, as an area. */
const squareOf = region => { const r = region.shapes[0]; return { kind: "square", radius: r.width / 2 / region.parent.grid.size, centre: { x: r.x + (r.width / 2), y: r.y + (r.height / 2) } }; };

/** How a power is used once what always counts and what was chosen are taken in: its action, its area. */
function powerShape(s, always, picks = []) {
  const defs = [...always, ...picks].map(o => o.def);
  const last = key => defs.map(d => d[key]).filter(Boolean).at(-1);
  const shaped = defs.findLast(d => d.setArea);
  const times = defs.reduce((n, d) => n * (d.areaTimes || 1), 1);
  return { action: last("setAction") || s.action, maintain: last("setMaintain") || s.maintain,
    // (A square's size is its side: 2 unless what is chosen says more.)
    around: last("aroundTarget") || 0, side: shaped?.setAreaRadius || (s.stays ? s.areaRadius : 0) || 2, from: last("areaFrom") || 0, lends: last("lendsPower") || "",
    area: shaped?.setArea || s.area, radius: Math.round((shaped?.setAreaRadius || s.areaRadius || 1) * times), who: shaped ? (shaped.setAreaWho ?? "") : s.areaWho,
    onTarget: defs.some(d => d.onTarget),
    // How many more it is aimed at (formulas, worked out for its user), and how far it reaches: 0 not measured, null as far as can be seen.
    more: defs.map(d => d.moreTargets).filter(Boolean), reach: defs.some(d => d.rangeAny) ? null : Math.floor((s.range ?? 0) * defs.reduce((n, d) => n * (d.rangeTimes || 1), 1)) + (((s.range ?? 0) > 0) ? defs.reduce((n, d) => n + (d.rangeMore || 0), 0) : 0) };
}

/** Whether a power can work on somebody as far as seeing and hearing go: in its user's sight, or able to hear. */
const canReach = (s, from, to) => (!s.needsSight || (from === to) || inSight(from, to) || countsSeen(to.actor, from.actor)) && !(s.needsHearing && to.actor?.statuses?.has("deaf"));

/**
 * Choose whom a power is aimed at, up to so many, from those on the map within its reach: those targeted already come
 * ticked. Returns the tokens chosen, or null when the choice is put aside.
 */
export async function chooseTargets(actor, item, { most = Infinity, within = 0 } = {}) {
  const can = t => !own || canReach(item.system, own.document, t.document);
  if ( !canvas?.ready ) return null;
  const own = actor.getActiveTokens?.()[0] ?? null, grid = canvas.scene.grid.size;
  const away = t => own ? squaresApart(placeOf(own.document), placeOf(t.document), grid) : 0;
  const near = canvas.tokens.placeables.filter(t => t.actor && t.visible && (t !== own) && (!within || !own || (away(t) <= within)) && can(t)).sort((a, b) => away(a) - away(b));
  if ( !near.length ) { ui.notifications.info(P("nobodyNear")); return null; }
  const ticked = new Set([...game.user.targets].map(t => t.id));
  const content = `<div class="saga-roll-dialog"><p>${escape(Number.isFinite(most) ? P("chooseUpTo", { n: most }) : P("chooseAny"))}</p><div class="chips">${near.map(t =>
    `<label class="saga-chip"><input type="checkbox" name="${t.id}"${ticked.has(t.id) ? " checked" : ""}><span>${escape(t.name)}${own ? ` · ${away(t)}` : ""}</span></label>`).join("")}</div></div>`;
  const got = await foundry.applications.api.DialogV2.prompt({ window: { title: item.name }, classes: ["saga", "saga-roll-window"], rejectClose: false, content,
    render: (event, dialog) => { const boxes = [...dialog.element.querySelectorAll("input[type=checkbox]")];
      const hold = () => { const n = boxes.filter(b => b.checked).length; boxes.forEach(b => { b.disabled = !b.checked && (n >= most); }); };
      boxes.forEach(b => b.addEventListener("change", hold)); hold(); },
    ok: { label: P("goOn"), callback: (event, button) => [...button.form.querySelectorAll("input:checked")].map(i => i.name) } });
  if ( !got ) return null;
  const chosen = near.filter(t => got.includes(t.id)).slice(0, most);
  for ( const t of [...game.user.targets] ) t.setTarget(false, { releaseOthers: false });
  chosen.forEach(t => t.setTarget(true, { releaseOthers: false }));
  return chosen;
}

/** What a chosen option takes off a creature's defense against this use: everyone's, or only those it names. */
function penaltyFor(them, actor, def) {
  if ( !def?.defensePenalty ) return 0;
  const theirs = them.system.darkSide ?? 0;
  if ( (def.penaltyWho === "darkSide") && !(theirs >= 1) ) return 0;
  if ( (def.penaltyWho === "lowerDarkSide") && !(theirs < (actor.system.darkSide ?? 0)) ) return 0;
  return -Math.abs(def.defensePenalty);
}

export async function usePower(actor, item, { maintain = false, free = false, plain = false, last = false, answering = "" } = {}) {
  if ( !(await import("./creatures.mjs")).mayUseForce(actor) ) return;
  if ( !actor?.isOwner || !item ) return;
  const s = item.system;
  const { always: bearing, picks: allPicks } = powerOptions(actor, item);
  // (One that goes off as it is, linked to another: nothing of its user's changes it.)
  const always = plain ? [] : bearing;
  // Keeping it going another round: no new use of the power, only its action and a new check.
  const marker = () => actor.effects.filter(e => e.flags?.[ID]?.maintains === item.id);
  const kept = marker()[0]?.flags?.[ID] ?? {}, keeping = kept.last ? "" : (kept.maintainAction || powerShape(s, always).maintain);
  // What was chosen as it was used and holds for as long as it is kept going.
  const at = r => { const from = unleashedAt(r.item) ?? fromUuidSync(r.item), def = from?.system.effects?.[r.index]; return def ? { from, index: r.index, def, own: from === item } : null; };
  const stays = maintain ? (kept.chosen ?? []).map(at).filter(Boolean) : [];
  // The Force power of another's that this one is set against.
  const answered = (s.rebukes && !maintain) ? powerAnswered(actor, answering, Math.max(0, ...bearing.map(o => o.from.system.answersWithin ?? 0), ...(actor.itemTypes.forceTechnique ?? []).filter(l => ((l.system.power ?? "").trim().toLowerCase() === item.name.trim().toLowerCase()) && [...(l.system.answers ?? [])].includes("allyPower")).map(l => l.system.answersWithin || 12))) : null;
  if ( maintain && !(keeping && marker().length) ) return ui.notifications.warn(P("notMaintained", { name: item.name }));
  // Kept going only by one who has not moved since it was used (where it stood then is on its marker; this turn's movement is the turn's own
  // record): a player is refused, the GM is told and may go on.
  if ( maintain && s.keepNeedsStill && hasMoved(kept.at, actor.getActiveTokens?.(false, true)[0] ?? null, turnContext(actor)?.moved ?? 0) ) {
    ui.notifications.warn(P("movedSince", { name: actor.name, power: item.name }));
    if ( !game.user.isGM ) return;
  }
  if ( s.spent && !maintain ) return ui.notifications.warn(P("isSpent", { name: item.name }));
  // Only for one in the state it names (two lightsabers in hand): a player is refused, the GM is told and may go on.
  if ( s.needsState && !maintain && !actor.system.states?.has(s.needsState) ) {
    ui.notifications.warn(P("notInState", { name: actor.name, power: item.name, state: game.i18n.localize(`SAGA.State.${s.needsState}`) }));
    if ( !game.user.isGM ) return;
  }
  // Not on one who has already held out against it, where something keeps it from being tried on them again.
  const mind = await import("./minddeeds.mjs");
  if ( !s.area && !plain && mind.refusedPower(actor, item.name, game.user.targets) ) return;
  // Farther than it reaches, whatever is chosen with it: a player is refused, the GM is told and may go on. (One made in answer to something is
  // aimed by that; one that fills an area is placed.)
  const farthest = (maintain || plain || answering || s.area || s.versusAttack || s.rebukes) ? 0 : powerShape(s, always, allPicks).reach, stand = farthest ? userToken(actor) : null;
  const beyond = !stand ? [] : [...(game.user.targets ?? [])].filter(t => t.actor && (t.document.parent === stand.parent)).map(t => ({ name: t.name, n: squaresApart(placeOf(stand), placeOf(t.document), stand.parent.grid.size), reach: farthest })).filter(x => x.n > farthest);
  if ( beyond.length ) {
    ui.notifications.warn(P("outOfReach", beyond[0]));
    if ( !game.user.isGM ) return;
  }
  // Its action is taken once the dialog is confirmed; one that takes several is paid for first.
  const several = !maintain && !free && ((s.actionTimes ?? 1) > 1);
  if ( several && !(await takeAction(actor, s.action, { times: s.actionTimes, what: item.name })) ) return;
  const desc = [...(s.descriptors ?? [])];
  const dark = desc.includes("darkSide"), light = desc.includes("lightSide");
  if ( actor.system.rules?.has("onlySelfPowers") && !s.selfOnly && !maintain ) return ui.notifications.warn(P("onlySelf", { name: actor.name }));
  if ( light && actor.system.rules?.has("noLightSide") ) return ui.notifications.warn(P("noLightSide", { name: actor.name }));
  // A power that fills an area: whoever is inside becomes whom it is aimed at. Placed once the dialog has said
  // how the power is used, since that can change the area.
  let area = null;
  const aim = async shape => {
    // It goes on somebody else than its user: whoever it is on already, whoever is targeted, or one pointed at.
    if ( shape.onTarget && !shape.area && canvas?.ready ) {
      if ( maintain ) for ( const t of kept.on ?? [] ) canvas.tokens.get(t.token)?.setTarget(true, { releaseOthers: false });
      if ( !game.user.targets.size ) await pickTarget(actor, item.name);
    }
    // Aimed at more than one: chosen now, up to as many as it may take.
    if ( shape.more.length && !shape.area ) {
      const data = actor.getRollData?.() ?? {};
      const more = shape.more.reduce((n, f) => n + Math.max(0, Math.floor(Number(new Roll(String(f), data).evaluateSync({ strict: false }).total) || 0)), 0);
      if ( more ) await chooseTargets(actor, item, { most: 1 + more, within: shape.reach || 0 });
      return;
    }
    // Those near the one it is aimed at are struck too.
    if ( shape.around && canvas?.ready ) {
      const first = [...game.user.targets][0];
      if ( first ) for ( const t of tokensNear(first.document, shape.around) ) if ( t.object && t.actor && !t.hidden && (t.actor !== actor) ) t.object.setTarget(true, { releaseOthers: false });
      return;
    }
    if ( !shape.area || !canvas?.ready ) return;
    // Kept going, it stays where it is.
    const put = (maintain && s.stays) ? regionOf(marker()[0])?.flags[ID].standing : null;
    if ( put ) { area = put.placed; return; }
    const own = actor.token ?? actor.getActiveTokens?.()[0]?.document ?? null;
    let mine = own;
    const round = ["around", "adjacent"].includes(shape.area);
    // Those its user points out, within the area's length.
    if ( shape.area === "chosen" ) { await chooseTargets(actor, item, { within: shape.radius }); return; }
    // Started from another square: as if its user stood there.
    if ( shape.from && own ) {
      const { pickPlace } = await import("./triggers.mjs"), at = await pickPlace(own, shape.from, item.name);
      if ( at ) mine = { x: at.x, y: at.y, width: 1, height: 1, parent: own.parent, disposition: own.disposition, actor, id: own.id };
    }
    if ( ((shape.area === "cone") || round) && !mine ) return ui.notifications.warn("SAGA.Area.needToken", { localize: true });
    let inside;
    if ( round ) {
      // Round its user: nothing to place. Whoever stands near enough, of those it takes in.
      inside = tokensNear(mine, shape.radius, { adjacent: shape.area === "adjacent" }).filter(takesIn(mine, shape.who)).map(t => t.object).filter(Boolean);
    }
    else {
      const kind = (shape.area !== "square") ? shape.area : (shape.side > 2) ? "square" : "autofire";
      area = (kind === "line") ? await (await import("./ground.mjs")).placeLine({ length: shape.radius, token: mine, hint: game.i18n.localize("SAGA.Area.pick.line") }) : await placeArea({ kind, radius: (kind === "square") ? shape.side / 2 : (kind === "autofire") ? 1 : shape.radius, token: mine, hint: game.i18n.localize(`SAGA.Area.pick.${kind}`) });
      if ( !area ) return;
      const grid = canvas.scene.grid.size;
      inside = canvas.tokens.placeables.filter(t => t.actor && !t.document.hidden && (t.document !== mine) && inArea(spaceOf(t.document), area, grid) && (!shape.who || takesIn(mine, shape.who)(t.document)));
    }
    // (Whoever is behind a wall, or cannot hear it, is not.)
    if ( mine ) inside = inside.filter(t => canReach(s, mine, t.document));
    // So many may be left out of it.
    const spared = Math.floor((actor.system.modifiers?.totals?.["power.spares"] ?? 0));
    if ( spared && inside.length ) {
      const out = await foundry.applications.api.DialogV2.prompt({ window: { title: item.name }, classes: ["saga", "saga-roll-window"], rejectClose: false,
        content: `<div class="saga-roll-dialog"><p>${escape(P("leaveOut", { n: spared }))}</p><div class="chips">${inside.map(t => `<label class="saga-chip"><input type="checkbox" name="${t.id}"><span>${escape(t.name)}</span></label>`).join("")}</div></div>`,
        ok: { label: P("goOn"), callback: (event, button) => [...button.form.querySelectorAll("input:checked")].map(i => i.name).slice(0, spared) } });
      if ( out?.length ) inside = inside.filter(t => !out.includes(t.id));
    }
    for ( const t of [...game.user.targets] ) t.setTarget(false, { releaseOthers: false });
    inside.forEach(t => t.setTarget(true, { releaseOthers: false }));
    if ( !inside.length ) ui.notifications.info(P("nobodyInArea"));
  };
  // What the character has learned that bears on this power: named, so it is not forgotten.
  const lore = [...(actor.itemTypes.forceTechnique ?? []), ...(actor.itemTypes.forceSecret ?? [])].filter(l => (l.system.power ?? "").trim().toLowerCase() === item.name.trim().toLowerCase());
  const said = [
    desc.length ? desc.map(key => P(`descriptor.${key}`)).join(", ") : "",
    (always.map(o => o.def.saysTarget).filter(Boolean).at(-1) || s.target) ? P("targets", { target: always.map(o => o.def.saysTarget).filter(Boolean).at(-1) || s.target }) : "",
    dark ? P("noForcePointDark") : (light && ((actor.system.darkSide ?? 0) > 0)) ? P("noForcePointLight") : "",
    desc.includes("telekinetic") ? P("telekineticNote") : "",
    ...lore.map(l => P("alsoHave", { name: l.name }))
  ].filter(Boolean);
  // (A dark Force-user: one whose Dark Side Score has reached their Wisdom.)
  const gone = (actor.system.darkSide ?? 0) >= Math.max(1, actor.system.abilities?.wis?.value ?? 10);
  const kinds = ["forcePower", ...(gone ? ["darkUser"] : []), ...(dark ? ["darkSidePower"] : []), ...(light ? ["lightSidePower"] : []), ...(desc.includes("mindAffecting") ? ["mindAffecting"] : []), ...(desc.includes("telekinetic") ? ["telekinetic"] : [])];
  // How it is used this time, chosen now: its own use for a Force Point or a Destiny Point, a technique's, a
  // secret's. A Force Point spent that way is not also added to the check.
  // (Chosen when the power is activated, not when it is kept going.)
  // (Nor when it goes off as it is: a power linked to another.)
  const picks = (maintain || plain) ? [] : allPicks;
  const priced = o => o.own ? (o.def.label || item.name)
    : `${o.from.name}${o.def.label ? `: ${o.def.label}` : ""}${o.def.cost ? ` (${P(o.def.alsoDestiny ? "priceBoth" : (o.def.cost === "destinyPoint") ? "priceDestiny" : "priceForce")})` : ""}`;
  // (One that only says how it is used is chosen beside what it gives.)
  // (And an addition at no price that only changes how its result is worked out is ticked beside both.)
  const ticks = picks.filter(besideOthers), one = picks.filter(o => !ticks.includes(o));
  const shapes = one.filter(o => isShape(o.def)), split = (shapes.length > 0) && (shapes.length < one.length);
  const pickOf = picked => [...["power.cost", "power.shape"].map(key => picked?.[key]).filter(i => (i !== undefined) && (i !== "") && (i !== null)).map(i => picks[Number(i)]).filter(Boolean), ...ticks.filter(o => !!picked?.[`power.tick.${picks.indexOf(o)}`])];
  // What was bought: what the power gives first, the way it is used after.
  let bought = [...stays];
  const list = (name, some, head) => `<div class="cover-line">${head ? `<span class="who">${escape(head)}</span>` : ""}<select name="${name}"><option value="">${escape((!head && s.usualLabel) || P("optionNo"))}</option>${some.map(o => `<option value="${picks.indexOf(o)}">${escape(priced(o))}</option>`).join("")}</select></div>`;
  const html = picks.length ? `<fieldset class="saga-use"><legend>${escape(P("optionHead"))}</legend>
    ${!one.length ? "" : split ? list("power.cost", one.filter(o => !shapes.includes(o)), P("optionWhat")) + list("power.shape", shapes, P("optionShape")) : list("power.cost", one, "")}
    ${ticks.length ? `<div class="chips">${ticks.map(o => `<label class="saga-chip"><input type="checkbox" name="power.tick.${picks.indexOf(o)}"><span>${escape(priced(o))}</span></label>`).join("")}</div>` : ""}
    ${picks.some(o => o.def.cost === "forcePoint") ? `<p class="hint">${escape(P("forcePointEither"))}</p>` : ""}</fieldset>` : "";
  // Set against an attack made on its user: that attack's roll is asked for, the one it answers offered. (None is waiting: nothing is offered.)
  const attackOn = s.versusAttack ? (await import("./reactions.mjs")).attackWaiting(actor, answering) : null, lastAttack = attackOn?.flags[ID].roll.total ?? null;
  const asks = s.versusAttack ? `<fieldset class="saga-use"><legend>${escape(P("incomingHead"))}</legend>
    <div class="cover-line"><span class="who">${escape(P("attackToBeat"))}</span><input type="number" name="power.attack" value="${lastAttack ?? ""}" step="1"></div></fieldset>` : "";
  let incoming = null, incomingFrom = "";
  // Who made the attack that was offered: what the power does about that attack is then for their damage alone.
  const lastAttacker = attackOn?.flags[ID].roll.actor ?? "";
  const actionFor = pick => free ? "" : maintain ? keeping : several ? "" : powerShape(s, always, pick).action;
  const against = answered ? [P("rebukeAgainst", { name: game.messages.get(answered.message.id)?.flags?.[ID]?.power?.name ?? "", total: answered.message.flags[ID].power.ctx?.reflected?.dc ?? answered.message.flags[ID].roll?.total ?? 0 })] : [];
  // (What was chosen and not paid for after all: the card does not speak of it.)
  const turnedDown = new Set();
  const message = await promptCheck(actor, { mod: actor.system.skills.useTheForce.total, flavor: `${item.name} (${game.i18n.localize("TYPES.Item.forcePower")}${maintain ? `, ${P("maintained")}` : ""})`,
    targets: ["skill.useTheForce", "skill.all"],
    use: { named: item.name, action: actionFor(stays), actionOf: picked => actionFor(pickOf(picked)), chargeOf: picked => pickOf(picked).some(o => o.def.atCharge), versus: s.versus || false, kinds, take20: false, power: item.uuid, html: html + asks,
      // What is added to a creature's defense against this use: for its size where the power says so, less what the chosen option takes off.
      versusExtra: them => (s.sizeBonus ? (SAGA.powerSizeBonus[them.system.size] ?? 0) : 0) + guardOf(s, 0) + bought.reduce((n, o) => n + penaltyFor(them, actor, o.def), 0),
      tags: [item.name, "force power", ...desc, ...(s.tags ?? [])],
      remember: async picked => {
        if ( s.versusAttack && (picked?.["power.attack"] !== undefined) && (picked["power.attack"] !== "") && (picked["power.attack"] !== null) ) { incoming = Number(picked["power.attack"]); incomingFrom = (incoming === lastAttack) ? lastAttacker : ""; }
        const chosen = pickOf(picked);
        let paidForce = false;
        turnedDown.clear(); for ( const o of chosen ) turnedDown.add(o);
        for ( const o of chosen ) {
          const destiny = actor.system.destinyPoints?.value ?? 0;
          // (Two that take the same use of a talent: the first has it.)
          if ( !o.own && ((usesOf(actor, o.from, o.index)?.left ?? 1) < 1) ) { ui.notifications.warn(game.i18n.format("SAGA.Effect.usedUp", { name: o.def.label || o.from.name })); continue; }
          // (One that asks a Destiny Point besides is not bought without it.)
          if ( (o.def.alsoDestiny || (o.def.cost === "destinyPoint")) && (destiny < 1) ) { ui.notifications.warn("SAGA.Destiny.none", { localize: true }); continue; }
          // (Only one Force Point in a round unless something allows more: a second for the same use is asked about, in a fight or out of one.)
          if ( o.def.cost === "forcePoint" ) {
            if ( paidForce && !spentThisRound(actor) && !(await foundry.applications.api.DialogV2.confirm({ window: { title: "SAGA.Force.title" }, rejectClose: false, content: `<p>${game.i18n.localize("SAGA.Force.again")}</p>` })) ) continue;
            const had = actor.system.forcePoints?.value ?? 0;
            if ( !(await spendForcePoint(actor, { tags: ["force power"] })) ) continue;
            paidForce ||= (actor.system.forcePoints?.value ?? 0) < had;
          }
          if ( o.def.alsoDestiny || (o.def.cost === "destinyPoint") ) await actor.update({ "system.destinyPoints.value": destiny - 1 });
          bought.push(o); turnedDown.delete(o);
          // (A Force Point put into a technique or a secret: whoever has something that answers that.)
          if ( (o.def.cost === "forcePoint") && ["forceTechnique", "forceSecret"].includes(o.from.type) ) import("./triggers.mjs").then(T => T.tell(actor, null, ["lorePaid"], { tags: [o.from.name] }));
          // (A talent's own count of uses is kept as anywhere.)
          if ( ["talent", "feat", "class"].includes(o.from.type) ) { await spendItemUse(o.from); const n = usesOf(actor, o.from, o.index); if ( n ) await o.from.setFlag(ID, `uses.${n.key}`, { n: n.used + 1, per: o.def.usesPer || "encounter" }); if ( o.def.action ) await takeAction(actor, o.def.action, { what: o.from.name }); }
        }
        await aim(powerShape(s, always, bought));
        if ( powerShape(s, always, bought).area || !game.user.isGM ) mind.leaveBarred(actor, item.name);
      },
      resolve: (picked = {}) => {
        const chosen = pickOf(picked).filter(o => !turnedDown.has(o)), counts = [...(chosen.some(o => o.def.plain) ? [] : always), ...stays, ...chosen], bonus = counts.filter(o => o.def.checkBonus);
        // (The condition track's penalty is in the skill's own number: one that is left out is given back.)
        const eased = counts.find(o => o.def.ignoresCondition);
        const penalty = SAGA.conditionTrack[actor.system.condition ?? 0]?.penalty ?? 0;
        const level = actor.system.level ?? 0, noted = chosen.filter(o => o.def.cardNote).map(o => o.def.cardNote.replace(/@halfLevel\b/g, String(Math.floor(level / 2))).replace(/@level\b/g, String(level)));
        return { rerolls: chosen.filter(o => o.def.rerollsPower).map(o => ({ label: o.from.name, source: o.from.name, item: o.from.id, index: -1, per: "", max: 1, span: "", action: "", keep: o.def.rerollsPower, bonus: 0, forceBack: false, withSkill: "", costsForce: false, needsForce: false })),
          notes: [...said, ...against, ...chosen.map(o => P("optionUsed", { name: priced(o) })), ...noted], fixed: [...bonus.map(o => ({ value: o.def.checkBonus, label: o.own ? (o.def.label || item.name) : o.from.name })),
          ...((eased && penalty) ? [{ value: -penalty, label: `${eased.from.name}: ${P("noConditionPenalty")}` }] : [])] };
      } } });
  if ( !message ) return;
  const ref = o => ({ item: o.from.uuid, index: o.index });
  // (Linked to a second power, this one is not altered by anything either.)
  const bare = plain || bought.some(o => o.def.plain), counted = bare ? [] : always, shape = powerShape(s, counted, bought), beside = bought.filter(besideOthers), [paid = null, shaper = null] = bought.filter(o => !beside.includes(o));
  const settled = await settlePower(actor, item, message, message.rolls?.[0]?.total ?? 0, { maintain, kinds, area, incoming, incomingFrom, shot: incomingFrom ? attackOn.id : "",
    // The power's own paid option by its place among its effects; one from a technique or a secret by where it lives.
    paid: paid?.own ? paid.index : null, option: (paid && !paid.own) ? ref(paid) : null, always: counted.map(ref),
    shaper: shaper ? ref(shaper) : null, beside: beside.map(ref), plain: bare, last, chosen: bought.filter(o => o.def.staysChosen).map(ref),
    answers: answered ? { message: answered.message.id, scene: answered.token.parent.id, token: answered.token.id } : null,
    maintainAction: last ? "" : maintain ? keeping : shape.maintain, shape: { area: shape.area, radius: shape.radius, who: shape.who, reach: shape.reach },
    targets: [...(game.user.targets ?? [])].filter(t => t.actor).map(t => ({ scene: t.document.parent.id, token: t.id })) });
  // Something on its user moves them on the condition track with each power they use.
  const pays = maintain ? 0 : actor.effects.reduce((n, e) => n + (e.active ? (e.flags?.[ID]?.powerSteps ?? 0) : 0), 0);
  if ( pays < 0 ) { await actor.update({ "system.condition": Math.min(SAGA.conditionTrack.length - 1, (actor.system.condition ?? 0) - pays) }); await say(actor, `<p>${escape(P("stepForPower", { name: actor.name, n: -pays }))}</p>`); }
  return settled;
}

/**
 * Work out what a power's check comes to and put it in place: its lines on the card, the effects its result gives,
 * the marker that keeps it going, damage held for a later moment, each creature's share. Done when the power is
 * used, and again (`first` false) when the total changes afterwards: a Force Point, a reroll.
 * @param {object} ctx  What was settled before the roll: { maintain, kinds, area, paid, targets }
 */
export async function settlePower(actor, item, message, total, ctx, first = true) {
  // (One turned back on its user is worked out as new, but is no new use of the power.)
  const fresh = first && !ctx.reflected;
  const s = item.system;
  const { maintain = false, kinds = [], area = null } = ctx;
  const natural = message.flags?.[ID]?.roll?.natural ?? 0;
  // (Worked out again on whichever screen is asked to, which may show another scene: a creature is then taken by its token's document.)
  const all = (ctx.targets ?? []).map(t => standIn(game.scenes.get(t.scene)?.tokens.get(t.token))).filter(t => t?.actor);
  // How each stood on the condition track when it was used: the damage it does them is measured against the threshold they had then.
  for ( const t of all ) (ctx.stoodAt ??= {})[t.actor.token?.id ?? t.actor.id] ??= t.actor.system.condition ?? 0;
  // (Those who turned it aside are left out of it; with nobody left it comes to nothing.)
  // (Those a power does nothing to at all, one that takes hold only of the dark side, are left out of it as well, and the card says so.)
  const beyond = (s.onlyOn === "darkSide") ? all.filter(t => !((t.actor.system.darkSideTargeted ?? t.actor.system.darkSide ?? 0) > 0)) : [];
  const aimed = all.filter(t => !(ctx.spared ?? []).includes(t.id) && !beyond.includes(t)), aside = (all.length > 0) && !aimed.length;
  const target = aimed[0] ?? null;
  // What some of them made of it: the result a step lower, for them alone or, where that is everyone, for the power.
  const lows = aimed.filter(t => (ctx.lowered ?? []).includes(t.id)), lesser = lows.length ? oneStepLower(s, total) : total, allLow = lows.length === aimed.length, reached = allLow ? lesser : total, some = !allLow && (lesser !== total);
  const where = r => { const from = r ? (unleashedAt(r.item) ?? fromUuidSync(r.item)) : null; return from ? { from, index: r.index, def: from.system.effects?.[r.index] } : null; };
  // What was chosen for this use: the power's own option, or one from a technique or a secret.
  const paid = ctx.option ? where(ctx.option) : ((ctx.paid ?? null) === null) ? null : { from: item, index: ctx.paid, def: s.effects[ctx.paid] };
  const always = (ctx.always ?? []).map(where).filter(o => o?.def);
  // (Some count only for a natural 20.)
  const shaper = ctx.shaper ? where(ctx.shaper) : null, beside = (ctx.beside ?? []).map(where).filter(o => o?.def), used = [...always, ...(paid?.def ? [paid] : []), ...(shaper?.def ? [shaper] : []), ...beside].filter(o => ![...(o.def.needs ?? [])].includes("natural20") || (natural === 20));
  const keeps = ctx.maintainAction ?? s.maintain;
  // What halves or stops the damage of the attack it answered is marked with who made that attack.
  const markWards = async () => { if ( !ctx.incomingFrom ) return;
    for ( const e of actor.effects.filter(x => (x.origin === item.uuid) && x.flags?.[ID]?.nextDamage && !x.flags[ID].nextDamageFrom) ) await e.update({ [`flags.${ID}.nextDamageFrom`]: ctx.incomingFrom, [`flags.${ID}.nextDamageOf`]: ctx.shot ?? "" }); };
  // How what the power gives is changed by the way it was used.
  const bent = { endsOn: used.find(o => o.def.setEndsOn)?.def.setEndsOn ?? "", asTarget: (aimed.length > 0) && used.some(o => o.def.onTarget), alsoSelf: used.some(o => o.def.alsoSelf) };
  const dark = [...(s.descriptors ?? [])].includes("darkSide") || used.some(o => o.def.addsDescriptor === "darkSide");
  const marker = () => actor.effects.filter(e => e.flags?.[ID]?.maintains === item.id);
  const once = first ? [] : [...(message.flags?.[ID]?.power?.once ?? [])];
  // Worked out again (a reroll, a Force Point): what the earlier result put on creatures is taken back first, so
  // that only what the result now standing gives is left. Hit points given back or lost are not undone.
  if ( !first ) {
    const sources = new Set([item.uuid, ...(ctx.always ?? []).map(r => r.item), ...(ctx.option ? [ctx.option.item] : []), ...(ctx.shaper ? [ctx.shaper.item] : [])]);
    for ( const [key, had] of Object.entries(ctx.given ?? {}) ) {
      if ( (key === "cost") || !had || (typeof had !== "object") ) continue;
      const token = (key === "self") ? null : givenTo(key, all);
      const them = (key === "self") ? actor : token?.actor;
      if ( !them ) continue;
      const gone = them.effects.filter(e => sources.has(e.origin) && (e.flags?.[ID]?.fromActor === actor.uuid) && !e.flags?.[ID]?.maintains).map(e => e.id);
      if ( gone.length ) await relay("endEffects", { actor: them.uuid, ids: gone });
      if ( had.steps && token ) await relay("applyEffects", { keep: false, tempHp: null, targets: [{ scene: token.document.parent.id, token: token.id, data: { flags: { [ID]: {} } }, steps: -had.steps }] });
      else if ( had.steps ) await actor.update({ "system.condition": Math.clamp((actor.system.condition ?? 0) + had.steps, 0, CONFIG.SAGA.conditionTrack.length - 1) });
      // Hit points it gave back are taken back; the next working-out gives what the result now standing gives.
      if ( had.healed && token ) await relay("adjustHp", { scene: token.document.parent.id, token: token.id, delta: -had.healed });
      had.steps = 0; had.heal = 0; had.hurt = 0; had.healed = 0;
    }
    // And those its user lost for it are given back.
    if ( ctx.given?.hpLost ) { await actor.update({ "system.hp.value": Math.min(actor.system.hp.max, actor.system.hp.value + ctx.given.hpLost) }); ctx.given.hpLost = 0; }
    ctx.paidGiven = false;
    if ( ctx.given ) ctx.given.cost = false;
  }
  const defense = (s.versus && target) ? (message?.flags?.[ID]?.roll?.verdict?.defense ?? (((target.actor.system.defenses?.[s.versus]?.total ?? 0) + guardOf(s, total) + (s.sizeBonus ? (SAGA.powerSizeBonus[target.actor.system.size] ?? 0) : 0) + used.reduce((n, o) => n + penaltyFor(target.actor, actor, o.def), 0)) || null)) : null;
  const beat = aside ? false : (defense === null) ? null : total >= defense;
  // Set against several creatures: each is judged by itself. (Its own defense, without what it has against this roller alone.)
  // An area attack is judged this way even against one creature, so that its cover and Evasion count.
  // Set against Strength: each creature rolls once for this use, and is beaten by more than its result.
  const against = s.pushEvery || used.map(o => o.def.contestEvery).filter(Boolean).at(-1) || 0;
  if ( against ) for ( const token of aimed ) if ( !(ctx.strength ??= {})[token.id] ) {
    const shut = immuneTo(immunitiesAgainst(token.actor, actor), kinds);
    ctx.strength[token.id] = shut ? { immune: immunityText(shut) } : { x: token.document.x, y: token.document.y, ...(await strengthCheck(token.actor, { noSize: used.some(o => o.def.contestNoSize), less: used.reduce((n, o) => n - penaltyFor(token.actor, actor, o.def), 0) })) };
  }
  const strengths = against ? aimed.map(token => { const had = ctx.strength[token.id], margin = had.immune ? 0 : total - had.total; return { token, immune: !!had.immune, by: had.immune ?? "", beat: margin > 0, margin, share: "none",
    note: had.immune ? "" : game.i18n.format("SAGA.Contest.rolled", { total: had.total, die: had.die, mod: `${(had.mod < 0) ? "\u2212" : "+"}${Math.abs(had.mod)}` }) }; }) : null;
  const many = (s.pushEvery && strengths.length) ? strengths : (s.versus && ((aimed.length > 1) || ((s.areaAttack || used.some(o => o.def.asAreaAttack)) && aimed.length))) ? aimed.map(token => ({ token, ...judgePower(actor, token, s, total, natural, kinds, area, used.map(o => o.def), [item.name, "force power", ...(s.descriptors ?? [])].map(t => String(t).toLowerCase()), ctx.stood?.[token.id]) })) : null;
  // How far each creature was beaten: some powers do more the further the check went past its defense.
  // Set against an attack made on its user: whether the check equals or beats that attack's roll.
  const incoming = (s.versusAttack && Number.isFinite(ctx.incoming)) ? ctx.incoming : null;
  const beaten = (incoming === null) ? null : total >= incoming;
  const margins = (incoming !== null) ? (beaten ? [{ token: null, margin: total - incoming }] : [])
    : many ? many.filter(m => m.beat).map(m => ({ token: m.token, margin: m.margin })) : ((beat && target) ? [{ token: target, margin: total - defense }] : []);
  const anyBeat = many ? many.some(m => m.beat) : null;
  const out = powerOutcome(s.toObject().tiers, reached, many ? true : beat, { damage: s.damage, halfOnMiss: many ? false : (s.halfOnMiss || used.some(o => o.def.missesHalf)) });
  if ( aside ) Object.assign(out, { works: false, half: false, damage: "" });
  // How far each was beaten, for what grows with it, and how many times as long what it gives lasts.
  const vars = { total, over: Object.fromEntries(margins.filter(m => m.token).map(m => [m.token.actor.uuid, m.margin])), lasts: used.reduce((n, o) => n * (o.def.lastsTimes || 1), 1) };
  // In a fight, what comes with damage that falls later waits for that damage.
  const late = !!s.damageWhen && !!game.combat?.started;
  if ( fresh && !maintain ) {
    // One lent for a single use is gone with it; one that is shared goes to an ally, or comes from one.
    if ( item.flags?.[ID]?.lent ) setTimeout(() => item.delete(), 4000); else await item.update({ "system.spent": true });
    const lending = used.filter(o => o.def.lendsPower).at(-1);
    if ( lending ) await lendPower(actor, item, lending.def.lendsPower, { keep: !!lending.def.lendKeeps });
  }
  const lines = [];
  // Set against another's Force power.
  const back = ctx.answers ? await rebuke(ctx, total, actor, item.name) : null;
  if ( back ) lines.push(...back.lines);
  if ( incoming !== null ) lines.push(P(beaten ? "beatsAttack" : "failsAttack", { roll: incoming }));
  // Aimed at someone farther than it reaches: said, not refused.
  const reach = ctx.shape?.reach, mine = actor.getActiveTokens?.()[0] ?? null;
  if ( fresh && reach && (incoming === null) && mine && canvas?.ready ) for ( const t of aimed.filter(x => x.document.parent === mine.document.parent) ) {
    const n = squaresApart(placeOf(mine.document), placeOf(t.document), mine.document.parent.grid.size);
    if ( n > reach ) once.push(P("outOfReach", { name: t.name, n, reach }));
  }
  if ( fresh && s.needsSight && (incoming === null) && mine && canvas?.ready ) for ( const t of aimed.filter(x => (x.document !== mine.document) && (x.document.parent === mine.document.parent)) ) if ( !inSight(mine.document, t.document) && !countsSeen(t.actor, actor) ) once.push(P("outOfSight", { name: t.name }));
  if ( out.works ) lines.push(out.tier ? P("reaches", { dc: out.tier.dc }) : P("works"));
  else if ( beyond.length < all.length || !beyond.length ) lines.push(out.half ? P("halfOnly", { name: target?.name ?? "" }) : (s.tiers?.length && !regimenTier(s.toObject().tiers, reached)) ? P("tooLow", { dc: Math.min(...s.tiers.map(t => t.dc)) }) : P((s.attacks && !aside && (!s.tiers?.length || regimenTier(s.toObject().tiers, reached))) ? "resistedAttack" : "resisted", { name: (target ?? all[0])?.name ?? "" }));
  for ( const t of beyond ) lines.push(P("noHoldOn", { name: t.name }));
  const body = out.works ? (out.tier?.text || s.description || "") : "";
  // Shared with friends who stand near: what the result gives its user goes on them too.
  const sharing = (paid?.def?.sharesWithin && out.works) ? (await import("./triggers.mjs")).nearTo(actor, paid.def.sharesWithin, "allies") : [];
  if ( sharing.length ) await applyPowerResult(actor, item.uuid, total, null, { kept: maintain, works: true, waive: true, given: (ctx.sharedGiven ??= {}), bent: { asTarget: true }, tokens: sharing });
  // (What is chosen may stand in place of all the power gives.)
  const stead = !!paid?.def?.insteadOf && out.works;
  // What the result gives is put in place by the roll: the highest effect reached.
  if ( lesser !== total ) lines.push(game.i18n.format("SAGA.Deed.lowered", { source: ctx.loweredBy || lows.map(t => t.name).join(", ") }));
  const given = stead ? "" : await applyPowerResult(actor, item.uuid, reached, many ? anyBeat : beat, { margins, kept: maintain, works: out.works, waive: !!paid?.def?.waivesCost, given: (ctx.given ??= {}), extra: always, bent, vars, late, tokens: (many ? many.filter(m => m.beat).map(m => m.token) : aimed).filter(t => !some || !lows.includes(t)) });
  // (Those it does less to, each what the lesser result gives.)
  const less = some ? (many ? many.filter(m => m.beat).map(m => m.token) : aimed).filter(t => lows.includes(t)) : [];
  if ( less.length && !stead ) await applyPowerResult(actor, item.uuid, lesser, true, { kept: maintain, works: out.works, given: ctx.given, extra: always, bent, vars, late, tokens: less, onlyThem: true });
  if ( given ) lines.push(given);
  // What it gives its user goes on the vehicle they are aboard instead.
  if ( fresh && out.works && paid?.def?.onVehicle ) lines.push(await ontoVehicle(actor, item));
  // What its result moves, and how far.
  // Beaten on Strength, driven back. (The total raised afterwards: from where it stood, as far as the new total says.)
  if ( strengths && canvas?.ready ) for ( const m of strengths ) {
    const had = ctx.strength[m.token.id], n = squaresBack(m.margin, { every: against, times: used.reduce((t, o) => t * (o.def.contestTimes || 1), 1) });
    if ( m.immune || (n === (had.n ?? 0)) ) { if ( had.line ) lines.push(had.line); continue; }
    if ( had.n ) await relay("pushToken", { uuid: m.token.document.uuid, x: had.x, y: had.y });
    had.n = n;
    had.line = !n ? "" : await driveBack(actor, m.token.document, { from: userToken(actor, m.token.document.parent), n, name: item.name,
      damage: had.hurt ? "" : (s.pushDamage || used.map(o => o.def.contestDamage).filter(Boolean).at(-1) || ""), extra: used.map(o => o.def.addsDamage).filter(Boolean).join(" + "), perSquare: used.some(o => o.def.contestPerSquare) });
    if ( had.line ) lines.push(had.line);
  }
  // (An area attack with what was lifted: it comes down on the area, and nobody in it is carried anywhere.)
  const wide = used.some(o => o.def.asAreaAttack);
  if ( first && out.works && !wide ) {
    const stood = target ? { x: target.document.x, y: target.document.y } : null, note = {}, moved = await moveByPower(actor, item, total, used, target, note);
    if ( moved ) once.push(moved);
    // (In the air, it may set its own strength against the power.)
    if ( s.grappleAnswers && note.moved && stood ) ctx.fights = (await import("./minddeeds.mjs")).resistance(target, stood);
  }
  // A powered item of the target's emptied: by the highest result reached.
  const drains = (first && out.works) ? (s.effects ?? []).filter(d => d.drainsItem && (total >= (d.atResult || 0))).sort((a, b) => (b.atResult || 0) - (a.atResult || 0))[0] : null;
  if ( drains && target ) { const line = await drainFrom(actor, target.actor, drains, used.reduce((n, o) => n + (o.def.sizeMore || 0), 0)); if ( line ) once.push(line); }
  // The square it fills, as large as its result makes it. Of another size than the one put down, its user places it again, on the grid.
  let filled = null;
  if ( s.stays && area?.centre && out.works ) {
    const side = out.tier?.size || (2 * area.radius);
    if ( (side !== 2 * area.radius) && canvas?.ready ) filled = await placeArea({ kind: "square", radius: side / 2, hint: P("placeFilled", { name: item.name, n: side }) });
    // (Called off: it keeps the corner nearest the one put down.)
    if ( !filled ) { const g = (target?.document.parent ?? hereScene(actor) ?? canvas.scene).grid.size, off = ((side - (2 * area.radius)) % 2) ? g / 2 : 0;
      filled = { kind: "square", radius: side / 2, centre: { x: area.centre.x + off, y: area.centre.y + off } }; }
  }
  // The Force Point spent on the power itself: what it buys, if the power worked, and none can now be added to the roll.
  if ( paid ) {
    // (What it buys against the attack it was set against needs that attack's roll beaten.)
    const buys = out.works && (!paid.def.nextDamage || beaten) && (reached >= (paid.def.atResult || 0));
    // (One that waits on the check meeting a creature's damage threshold goes only on those it does.)
    let onto = (many ? many.filter(m => m.beat).map(m => m.token) : aimed).filter(t => !paid.def.atThreshold || (total >= (t.actor.system.threshold?.total ?? Infinity)));
    // (One of them, where it is for one: picked, and the same one if it is worked out again.)
    if ( paid.def.onOne && (onto.length > 1) ) {
      let one = onto.find(t => t.id === ctx.oneOf);
      if ( !one ) { const { pickFrom } = await import("./picker.mjs"), got = await pickFrom(onto.map(t => ({ id: t.id, name: t.name, img: t.document.texture.src, words: "" })), { title: paid.def.label || paid.from.name }); one = onto.find(t => t.id === got?.id); }
      ctx.oneOf = one?.id ?? ""; onto = one ? [one] : [];
    }
    if ( buys && !ctx.paidGiven ) { if ( !(late && paid.def.onPulse) ) await useEffect(actor, paid.from, paid.index, { free: true, vars, endsOn: bent.endsOn, asTarget: bent.asTarget, alsoSelf: bent.alsoSelf, tokens: onto }); ctx.paidGiven = true;
      // (What it lets its user do besides: at once, or on their next turn.)
      if ( paid.def.grants || isDeed(paid.def) ) await (await import("./triggers.mjs")).giveBesides(actor, paid.from, paid.def, { vars: { total, area: filled, shot: ctx.shot ?? "" } });
    }
    // (One that only says something on the card puts nothing in force.)
    const onlySays = paid.def.cardNote && !(paid.def.modifiers?.length) && !paid.def.text && !(paid.def.statuses?.length);
    if ( buys && !onlySays ) lines.push(P("given", { name: inForceName(paid.def, { total }) || paid.from.name }));
    if ( first && !maintain ) await message.update({ [`flags.${ID}.roll.forced`]: true });
  }
  else if ( first && ctx.plain ) await message.update({ [`flags.${ID}.roll.forced`]: true });
  // Using the dark side marks whoever does.
  // (Unless something used with it takes the taint away.)
  if ( fresh && dark && !maintain && !sparesDark(used.map(o => o.def)) ) {
    await actor.update({ "system.darkSide": (actor.system.darkSide ?? 0) + SAGA.darkSidePowerCost });
    once.push(P("darker", { name: actor.name, score: actor.system.darkSide }));
  }
  // A natural 20 brings every spent power back at the end of the turn; out of a fight, at once.
  // Kept going while it works: marked on its user until the end of the next turn, when it lapses unless kept going again.
  // Kept going: a Shield Rating it gave lasts on as it stands, counted afresh from now.
  if ( maintain && game.combat?.started ) {
    const mine = game.combat.getCombatantsByActor(actor)[0];
    if ( mine ) for ( const e of actor.effects.filter(x => (x.origin === item.uuid) && (x.flags?.[ID]?.shieldMax > 0)) ) await e.update({ start: startFor(game.combat, mine) });
  }
  if ( (keeps || s.damageWhen || ctx.last) && !ctx.reflected ) {
    const old = marker().map(e => e.id), stood = marker()[0]?.flags?.[ID]?.at ?? hereOf(actor);
    // Kept going more easily, for so many rounds: counted down each time it is kept going.
    const ease = (paid?.def?.maintainFor && first && !maintain) ? Math.max(1, evalFormula(paid.def.maintainFor, formulaData({ system: actor.system, classes: actor.itemTypes.class ?? [], talents: [] }))) : Math.max(0, (marker()[0]?.flags?.[ID]?.easedFor ?? 0) - ((maintain && first) ? 1 : 0)), eased = !!marker()[0]?.flags?.[ID]?.easedFor;
    const nowKeeps = ctx.last ? "" : (!first && marker().length) ? marker()[0].flags[ID].maintainAction : (eased && !ease) ? s.maintain : keeps;
    // What was bought for as long as it is kept going: done again each time it is.
    const boughtFor = (paid?.def?.hurtsNear && !paid.own) ? ctx.option : (marker()[0]?.flags?.[ID]?.boughtFor ?? null), bought = (maintain && out.works && !ctx.againGiven && boughtFor) ? where(boughtFor) : null;
    if ( bought?.def ) { ctx.againGiven = true; setTimeout(() => import("./triggers.mjs").then(T => T.giveBesides(actor, bought.from, bought.def, { vars: { total, area: filled } })), 60); }
    // (Replaced, not ended: what the power has given stays.)
    if ( old.length ) await actor.deleteEmbeddedDocuments("ActiveEffect", old, { sagaKeep: true });
    // Set against a defense it goes on whether or not anyone was beaten: the next check may do better.
    // (Unless it may only be kept going on one it took hold of, or came to nothing at all: under its first result.)
    if ( (out.works || (s.versus && reachesFirst(s.toObject().tiers, reached))) && !aside && !(s.keepNeedsHit && ((many ? anyBeat : beat) === false)) ) {
      const mine = game.combat?.started ? game.combat.getCombatantsByActor(actor)[0] : null;
      await actor.createEmbeddedDocuments("ActiveEffect", [{ name: keeps ? P("maintaining", { name: item.name }) : item.name, img: item.img, origin: item.uuid,
        description: keeps ? P("maintainRemind") : "",
        duration: { ...EFFECT_DURATIONS.turnEnd, ...((out.tier?.rounds > 1) ? { value: out.tier.rounds - 1 } : {}) }, ...(mine ? { start: startFor(game.combat, mine) } : {}),
        flags: { [ID]: { maintains: item.id, power: item.name, boughtFor, easedFor: ease, maintainAction: nowKeeps ?? "", hurtCheck: !!s.maintainHurt, applies: "self", last: !!ctx.last, chosen: ctx.chosen ?? [], on: ctx.targets ?? [], at: stood } } }]);
      if ( keeps ) lines.push(P("keptGoing", { name: item.name }));
    }
  }
  // A weapon it wields by itself: there to attack with for as long as the power is kept going, and gone when it no longer is.
  if ( s.wields && first && !ctx.reflected ) {
    if ( out.works && marker().length ) { const line = await wieldWeapons(actor, item, { more: used.reduce((n, o) => n + (o.def.wieldsMore || 0), 0), bonus: used.reduce((n, o) => n + (o.def.wieldAttack || 0), 0), maintain }); if ( line ) lines.push(line); }
    else await dropWielded(actor, item.id);
  }
  if ( fresh && (natural === 20) && !maintain ) {
    if ( game.combat?.started && game.combat.combatants.some(c => c.actor === actor) ) { await actor.setFlag(ID, "regainAtTurnEnd", true); once.push(P("natural20Later")); }
    else { await regainPowers(actor); once.push(P("natural20Now")); }
  }
  // A lower natural roll that gives some of them back (a line "power.regainOn" of a crystal in the lightsaber in hand): those of the descriptors it names, at the same moment.
  else if ( fresh && !maintain ) {
    const { regainOn, regainSome } = await import("./parts.mjs"), part = regainOn(actor, natural);
    if ( part && game.combat?.started && game.combat.combatants.some(c => c.actor === actor) ) { if ( !actor.getFlag(ID, "regainAtTurnEnd") ) await actor.setFlag(ID, "regainAtTurnEnd", { wanted: part.wanted }); once.push(game.i18n.format("SAGA.Part.regainLater", { source: part.source, natural })); }
    else if ( part ) { setTimeout(() => regainSome(actor, part.wanted), 600); once.push(game.i18n.format("SAGA.Part.regainNow", { source: part.source, natural })); }
  }
  // More dice by what was chosen: every count of dice in it is multiplied, rounded down.
  const times = used.reduce((n, o) => n * (o.def.damageTimes || 1), 1);
  const instead = out.damage ? used.map(o => o.def.setDamage).filter(Boolean).at(-1) : "";
  const plain = (instead || out.damage) && foundry.dice.Roll.validate(instead || out.damage) ? (instead || out.damage) : "";
  const timed = text => (times === 1) ? text : text.replace(/(\d+)d(\d+)/g, (m, n, d) => `${Math.max(1, Math.floor(Number(n) * times))}d${d}`), base = timed(plain);
  // Dice the paid option adds go into the power's own damage roll.
  const touched = [...(aimed.some(t => (t.actor.system.darkSideTargeted ?? t.actor.system.darkSide ?? 0) >= 1) ? ["targetDarkSide"] : []), ...(aimed.some(t => t.actor.statuses?.has("flatFooted") || flatFootedTo(t.actor, actor)) ? ["targetFlatFooted"] : []), ...(dark ? ["darkSidePower"] : [])], words = [item.name, "force power", ...(s.descriptors ?? []), ...(s.tags ?? [])].map(t => String(t).toLowerCase());
  const bears = rollModifiers(actor.system.modifiers?.reminders ?? [], ["power.damage"], "", { tags: words, when: touched }), flat = bears.bonus + (actor.system.modifiers?.totals?.["power.damage"] ?? 0);
  const more = !out.works ? "" : [...used.map(o => o.def.addsDamage ? readyDice(o.def.addsDamage.replace(/@die/g, plain.match(/d(\d+)/)?.[1] ?? "6"), formulaData({ system: actor.system, classes: actor.itemTypes.class ?? [], talents: actor.itemTypes.talent ?? [], tree: o.from.system.tree })) : ""), ...bears.extra, flat ? String(flat) : ""].filter(part => part && foundry.dice.Roll.validate(part)).join(" + ");
  const whole = used.reduce((n, o) => n * (o.def.totalTimes || 1), 1) * ((s.critDoubles && (natural === 20)) ? 2 : 1), summed = (base && more) ? `${base} + ${more}` : base;
  const dice = (summed && (whole !== 1)) ? `(${summed}) * ${whole}` : summed;
  // (Those it does less to: the lesser result's own dice, or none.)
  const lowOut = some ? powerOutcome(s.toObject().tiers, lesser, true, { damage: s.damage }) : null;
  const lessFor = m => (!some || !lows.includes(m.token)) ? {} : !lowOut.works ? { share: "none" } : (base && !instead && lowOut.damage && (lowOut.damage !== out.damage)) ? { lowDice: dice.replace(base, timed(lowOut.damage)) } : {};
  // One line for each creature: whether it was beaten, and its share of any damage.
  const rows = many ? many.map(m => ({ scene: m.token.document.parent.id, token: m.token.id, name: m.token.name, cover: "none",
    share: m.share, note: m.immune ? m.by : m.note, ...lessFor(m),
    label: m.immune ? game.i18n.localize("SAGA.ForcePower.immuneRow") : dice ? "" : game.i18n.localize(m.beat ? "SAGA.Card.beats" : "SAGA.Card.fails") })) : null;
  await markWards();
  // In a fight, damage that falls on a later moment waits for it: kept with the marker on the user, rolled then.
  const later = (s.damageWhen && dice && game.combat?.started && marker().length) ? s.damageWhen : "";
  if ( filled && marker().length ) await relay("standingPower", { scene: (hereScene(actor) ?? target?.document.parent ?? canvas.scene).id, marker: marker()[0].uuid, name: item.name, area: filled, placed: area, conceals: !!s.conceals });
  if ( later ) {
    const on = (many ? many.filter(m => m.beat).map(m => m.token) : ((target && (beat !== false)) ? [target] : [])).map(t => ({ scene: t.document.parent.id, token: t.id }));
    // What goes on each creature as the damage reaches it: the highest result's, and what was chosen or always counts.
    const own = (s.effects ?? []).map((def, index) => ({ from: item, def, index })).filter(o => o.def.onPulse && !o.def.cost && !o.def.optional && (total >= (o.def.atResult || 0))), top = Math.max(0, ...own.map(o => o.def.atResult || 0));
    const gives = [...own.filter(o => !o.def.atResult || (o.def.atResult === top) || (o.def.atResult === 1)), ...used.filter(o => o.def.onPulse && (o.from !== item || o.def.cost || o.def.optional))].map(o => ({ item: o.from.uuid, index: o.index }));
    await marker()[0].update({ [`flags.${ID}.pulse`]: { gives, total, of: item.uuid, dice, when: later, area: ctx.shape?.area ?? s.area, radius: ctx.shape?.radius ?? s.areaRadius, who: ctx.shape?.who ?? s.areaWho, targets: on, type: s.damageType ?? "", each: !s.versus && !s.stays, stays: !!filled, power: item.name, round: game.combat.round } });
    lines.push(P(`later.${later}`, { dice, name: actor.name }));
  }
  // What its result shows is the GM's to say: asked with the check and the band's own line (worked out again, the open card is brought up to date).
  if ( (s.learns === "gm") && !maintain && !aside ) await (await import("./learns.mjs")).askWhatIsLearned(actor, item, message, { total, success: out.works, lines: [out.works ? (out.tier?.text ?? "") : "", ...used.filter(o => o.def.cardNote).map(o => o.def.cardNote)] });
  const struck = many ? many.filter(m => m.beat).map(m => m.token) : (beat === false) ? [] : aimed;
  if ( !maintain && !aside ) setTimeout(() => import("./triggers.mjs").then(T => T.afterCheck(message, actor, { success: out.works, tokens: out.works ? struck : aimed, tags: [...T.powerTags(item), ...kinds, ...((natural === 20) ? ["natural20"] : [])], versus: s.versus || "", total, power: true, powerName: item.name, when: beaten ? answeredWhen(ctx.shot) : [],
    held: (many && out.works) ? many.filter(m => !m.beat && !m.immune).map(m => m.token) : [] })), 300);
  // What came of it is said on the check's own card, and its damage is rolled into that card.
  const was = message.flags?.[ID]?.roll?.card ?? {};
  // What the check itself said stays; what the power made of it is said afresh each time it is worked out.
  const said = first ? (was.outcome ?? []) : (message.flags?.[ID]?.power?.base ?? []);
  const rolled = message.flags?.[ID]?.damage;
  // Its check stands for a disarm: at once on those it beat, or once the attack it grants has done damage.
  const harms = used.some(o => o.def.harmsWeapon), wins = s.disarms && s.versus && out.works && (many || (beat === true)), before = message.flags?.[ID]?.disarm?.list ?? [];
  const disarm = wins ? disarmFlag(actor, struck, harms ? total : 0) : null;
  if ( disarm ) disarm.list = disarm.list.map(x => ({ ...x, done: !!before.find(b => b.token === x.token)?.done }));
  // Its damage is for what it moved and whoever that is hurled at, once it is hurled.
  const flung = (s.hurls && out.works && dice && !ctx.hurled && !wide) ? { dice, reach: ctx.shape?.reach ?? s.range ?? 0, item: item.id, what: target ? { scene: target.document.parent.id, token: target.id } : null } : null;
  return message.update({
    [`flags.${ID}.disarm`]: disarm,
    ...(((aside || (allLow && lows.length && (dice !== (message.flags?.[ID]?.power?.dice ?? dice)))) && rolled) ? { [`flags.${ID}.damage`]: null, [`flags.${ID}.roll.damageRoll`]: null } : {}),
    [`flags.${ID}.roll.card.outcome`]: [...said, ...lines, ...once],
    // Damage already rolled is shared out again by the new result.
    ...((rolled && rows) ? { [`flags.${ID}.damage.area`]: shareRows(await lesserDice(keepMore(rows, rolled.area), rolled.total, rolled.area), rolled.total) } : {}),
    [`flags.${ID}.roll.card.text`]: (out.works && out.tier?.text) ? out.tier.text : "",
    [`flags.${ID}.roll.card.special`]: s.special ?? "",
    ...(rows ? { [`flags.${ID}.roll.area`]: rows } : {}),
    [`flags.${ID}.roll.kept`]: maintain,
    [`flags.${ID}.power`]: { actor: actor.uuid, name: item.name, dice: (later || (s.hurls && !wide)) ? "" : dice, half: out.half, stun: used.some(o => o.def.asStun), ion: !!s.ion, type: s.damageType ?? "", full: used.some(o => o.def.fullDamage), ignoreDR: used.some(o => o.def.ignoreDR), area: rows ?? [], areaAttack: !!(s.areaAttack || used.some(o => o.def.asAreaAttack)),
      hurl: flung, turn: back?.turn ?? null, fights: ctx.fights ? { ...ctx.fights, done: !!ctx.fought } : null, missHalf: !!s.attacksMissHalf || used.some(o => o.def.missesHalf), disarms: (s.disarms && !s.versus) ? disarmAfter(s, total, harms) : null,
      // The attacks it grants, once a result is reached (whether or not a defense was beaten), and how many were made.
      attackLabel: s.wields ? P("wieldAttack") : "",
      attackAs: used.some(o => o.def.atCharge) ? "charge" : "", attacks: (s.attacks && (!s.tiers?.length || regimenTier(s.toObject().tiers, reached))) ? s.attacks : (s.wields && out.works && !maintain && wieldedOf(actor, item.id).length) ? 1 : 0, attacksMade: message.flags?.[ID]?.power?.attacksMade ?? 0,
      base: said, once, ctx: { ...ctx, item: item.uuid }, targets: (ctx.targets ?? []).filter(t => !(ctx.spared ?? []).includes(t.token)) } });
}

/**
 * Put in place what a power's check result gives: of its effects tied to a result, the highest one reached. Any
 * earlier one of the same power on its user goes first, so a total raised afterwards (a Force Point, a reroll)
 * replaces it. Set against a defense that was not beaten, nothing is given.
 * @returns {Promise<string>}  A line for the card, or ""
 */
export async function applyPowerResult(actor, uuid, total, beat = null, { tokens = null, margins = null, kept = false, works = false, waive = false, given = null, extra = [], bent = {}, vars = { total }, late = false, onlyThem = false } = {}) {
  const item = await fromUuid(uuid);
  if ( !item || !actor?.isOwner ) return "";
  // Some belong only to the first use of a power that is kept going, some only to keeping it going.
  const all = [...(item.system.effects ?? []).map((def, index) => ({ def, index, from: item })), ...extra.map(o => ({ def: o.def, index: o.index, from: o.from }))].filter(e => !e.def.afterHits && !(onlyThem && (e.def.applies === "self") && !bent.asTarget) && !(e.def.movesTarget > 0) && !e.def.drainsItem && !(item.system.disarms && e.def.defensePenalty) && !(late && e.def.onPulse) && (!e.def.needsItem || hasItem(actor.items, e.def.needsItem)) && (!e.def.whenKept || (e.def.whenKept === (kept ? "kept" : "first"))));
  const tied = all.filter(e => !e.def.isCost && (e.def.atResult > 0));
  const byMargin = all.filter(e => !e.def.isCost && (e.def.atMargin !== null) && (e.def.atMargin !== undefined));
  // Its price: paid by its user whenever it works, once for one roll, unless a paid option spares them.
  const costs = all.filter(e => e.def.isCost);
  if ( works && given && !given.cost ) {
    given.cost = true;
    if ( !waive ) for ( const e of costs ) await useEffect(actor, e.from, e.index, { free: true, tokens: [] });
  }
  if ( !tied.length && !byMargin.length ) return "";
  // (A Shield Rating is not made new again by keeping its power going.)
  const old = actor.effects.filter(e => (e.origin === item.uuid) && !(kept && (e.flags?.[ID]?.shieldMax > 0)) && ((e.flags?.[ID]?.atResult > 0) || (e.flags?.[ID]?.atMargin !== null && e.flags?.[ID]?.atMargin !== undefined))).map(e => e.id);
  if ( old.length && !onlyThem ) await actor.deleteEmbeddedDocuments("ActiveEffect", old);
  const said = [];
  // By the total: everything the highest result reached gives.
  // (What a technique or a secret adds is given besides, wherever its own result is reached.)
  const own = e => e.from === item, aimedNow = (tokens?.[0] ?? [...(game.user.targets ?? [])][0])?.actor ?? null;
  const top = (beat === false) ? 0 : Math.max(0, ...tied.filter(e => own(e) && (total >= e.def.atResult)).map(e => e.def.atResult));
  for ( const e of tied.filter(x => own(x) ? (top && ((x.def.atResult === top) || ((x.def.atResult === 1) && works))) : ((beat !== false) && (total >= x.def.atResult) && (!x.def.alsoVersus || !aimedNow || (total >= (aimedNow.system.defenses?.[x.def.alsoVersus]?.total ?? Infinity))))) ) { await useEffect(actor, e.from, e.index, { free: true, waive, given, vars, ...(own(e) ? bent : {}), ...(tokens ? { tokens } : {}) }); said.push(e.def.label || item.name); }
  // By the margin: each creature beaten gets the highest one its own margin reaches.
  for ( const m of (margins ?? []) ) {
    const best = byMargin.filter(e => own(e) && (m.margin >= e.def.atMargin)).sort((a, b) => b.def.atMargin - a.def.atMargin)[0];
    const also = e => !e.def.alsoVersus || !m.token || (total >= (m.token.actor.system.defenses?.[e.def.alsoVersus]?.total ?? Infinity));
    for ( const reached of [...(best ? [best] : []), ...byMargin.filter(e => !own(e) && (m.margin >= e.def.atMargin) && also(e))] ) {
      await useEffect(actor, reached.from, reached.index, { free: true, waive, given, vars, tokens: m.token ? [m.token] : [] });
      const what = reached.def.label || reached.from.name;
      said.push(((margins.length > 1) && m.token) ? `${what} (${m.token.name})` : what);
    }
  }
  return said.length ? P("given", { name: [...new Set(said)].join(", ") }) : "";
}

/** Those a power does less to take dice of their own: what those come to, kept on the row as the difference from the power's roll. */
async function lesserDice(rows, dealt, before = []) {
  const out = [];
  for ( const t of (rows ?? []) ) {
    if ( !t.lowDice ) { out.push(t); continue; }
    if ( (before ?? []).some(o => (o.token === t.token) && o.lowRolled) ) { out.push({ ...t, lowRolled: true }); continue; }
    out.push({ ...t, lowRolled: true, more: (t.more ?? 0) + (await new foundry.dice.Roll(t.lowDice).evaluate()).total - dealt });
  }
  return out;
}

/** Roll the damage of a power from its card. Damage from the Force is not of any other type. */
async function rollPowerDamage(power, how, message) {
  const actor = fromUuidSync(power.actor);
  if ( !actor?.isOwner ) return ui.notifications.warn("SAGA.Roll.notYours", { localize: true });
  if ( message.flags?.[ID]?.roll?.damageRoll ) return;
  const roll = await new foundry.dice.Roll(power.dice).evaluate();
  const dealt = Math.max(1, (how === "half") ? Math.floor(roll.total / 2) : roll.total);
  foundry.audio.AudioHelper.play({ src: CONFIG.sounds.dice });
  // Into the same card: the figure, and what the apply buttons need.
  return message.update({ rolls: [...message.rolls.map(x => x.toJSON()), roll.toJSON()],
    [`flags.${ID}.roll.damageRoll`]: { total: dealt, formula: roll.formula, types: power.stun ? ["stun"] : power.ion ? ["ion"] : [], notes: (how === "half") ? [P("halved", { dealt })] : [] },
    [`flags.${ID}.damage`]: { total: dealt, ignoreDR: !!power.ignoreDR, kind: power.stun ? "stun" : power.ion ? "ion" : "", notHalved: !!power.full, types: power.stun ? ["stun"] : power.ion ? ["ion"] : [power.type || "force"],
      // Each creature it was set against takes its own share: all of it when beaten, half or none when not.
      area: shareRows(await lesserDice(power.areaAttack ? await groupDice(power.area, power.dice) : power.area, dealt), dealt),
      actor: actor.uuid, when: [], targets: (power.area ?? []).length ? [] : (power.targets ?? []) } });
}

/** A power goes to an ally for one use, or one an ally knows comes to its user. Gone at the end of the taker's next turn, or with its use. */
/** Fold Space and the like: what the highest band reached moves, picked on the map, so far or anywhere in sight. */
async function moveByPower(actor, item, total, used, target, note = {}) {
  const band = (item.system.effects ?? []).filter(d => (d.movesTarget > 0) && (total >= (d.atResult || 0))).sort((a, b) => (b.atResult || 0) - (a.atResult || 0))[0];
  if ( !band || !canvas?.ready ) return "";
  const { pickTarget } = await import("./effects.mjs"), token = target ?? await pickTarget(actor, item.name);
  if ( !token?.actor ) return "";
  const order = Object.keys(SAGA.sizes), size = token.actor.system.size ?? "medium";
  // (What is chosen may move bigger things, or farther.)
  const most = band.sizeUpTo ? order[Math.min(order.length - 1, order.indexOf(band.sizeUpTo) + used.reduce((n, o) => n + (o.def.sizeMore || 0), 0))] : "";
  if ( most && (order.indexOf(size) > order.indexOf(most)) ) return P("tooBigToMove", { name: token.name, size: game.i18n.localize(SAGA.sizes[most]?.label ?? most) });
  const anywhere = used.some(o => o.def.moveAnywhere), far = anywhere ? Infinity : band.movesTarget * used.reduce((n, o) => n * (o.def.moveTimes || 1), 1);
  const { pickPlace } = await import("./triggers.mjs");
  let at = null;
  if ( band.pullsBeside ) {
    // Pulled to its user's side: into the nearest free place there, or the one its user points at where what was chosen lets them. With
    // no place beside its user that can hold it, it is not moved.
    const mine = actor.getActiveTokens?.(false, true)[0] ?? null, doc = token.document;
    if ( !mine || (mine.parent !== doc.parent) ) return "";
    const spaces = besideSpaces(mine, doc, mine.parent.tokens.filter(t => (t !== doc) && (t !== mine) && !t.hidden), mine.parent.grid.size);
    if ( !spaces.length ) return P("noSpaceBeside", { name: token.name, user: actor.name });
    at = spaces[0];
    if ( used.some(o => o.def.choosesSpace) && (spaces.length > 1) ) {
      const got = await pickPlace(doc, Infinity, item.name);
      if ( got ) at = [...spaces].sort((a, b) => Math.hypot(a.x - got.x, a.y - got.y) - Math.hypot(b.x - got.x, b.y - got.y))[0];
    }
    if ( (at.x === doc.x) && (at.y === doc.y) ) return "";
  }
  else at = await pickPlace(token.document, far, item.name);
  if ( !at ) return "";
  note.moved = true;
  // (How far, counted before it is moved: afterwards it stands where it was put.)
  const squares = squaresOff((at.x - token.document.x) / canvas.grid.size, (at.y - token.document.y) / canvas.grid.size);
  await relay("pushToken", { uuid: token.document.uuid, x: at.x, y: at.y });
  return P("movedBy", { name: token.name, n: squares });
}

/** A Shield Rating its user was given goes on the vehicle they are aboard; the vehicle's own and this do not add up. */
async function ontoVehicle(actor, item) {
  const ship = (await import("./vehicle.mjs")).aboard(actor)?.vehicle;
  if ( !ship ) return P("notAboard", { name: actor.name });
  const shields = actor.effects.filter(e => (e.origin === item.uuid) && (e.flags?.[ID]?.shieldMax > 0));
  if ( !shields.length ) return "";
  if ( !ship.isOwner ) return P("notAboard", { name: actor.name });
  await ship.createEmbeddedDocuments("ActiveEffect", shields.map(e => { const d = e.toObject(); delete d._id; return d; }));
  await actor.deleteEmbeddedDocuments("ActiveEffect", shields.map(e => e.id));
  return P("onVehicle", { name: ship.name });
}

async function lendPower(actor, item, how, { keep = false } = {}) {
  const { pickTarget } = await import("./effects.mjs"), token = await pickTarget(actor, item.name), ally = token?.actor;
  if ( !ally || (ally === actor) ) return;
  let power = item;
  if ( how === "fromAlly" ) {
    const { pickFrom } = await import("./picker.mjs"), got = await pickFrom((ally.itemTypes.forcePower ?? []).map(p => ({ id: p.id, name: p.name, img: p.img, words: "" })), { title: P("lendWhich", { name: ally.name }) });
    power = got ? ally.items.get(got.id) : null;
  }
  if ( power ) await relay("lendPower", { to: ((how === "ally") ? ally : actor).uuid, from: power.uuid, keep });
}

/** Every spent Force power comes back. */
export async function regainPowers(actor) {
  const spent = (actor.itemTypes.forcePower ?? []).filter(item => item.system.spent);
  if ( spent.length ) await actor.updateEmbeddedDocuments("Item", spent.map(item => ({ _id: item.id, "system.spent": false })));
  return spent.length;
}

/** Powers come back at the end of a turn after a natural 20, and when the fight is over. Called once, at init. */
export function registerForce() {
  registerPowerDeeds();
  // A regimen's check raised or rolled again on its card: judged again, by whoever changed it.
  Hooks.on("updateChatMessage", (message, changes, options, userId) => {
    if ( (userId !== game.user.id) || !message.flags?.[ID]?.regimen || (foundry.utils.getProperty(changes, `flags.${ID}.roll.total`) === undefined) ) return;
    const item = fromUuidSync(message.flags[ID].regimen.item), actor = item?.parent;
    if ( actor?.isOwner ) inTurn(message.id, () => judgeRegimen(message, actor, item));
  });
  // One Force technique, secret or regimen more than a character's classes and feats give: a player is refused, the GM told. A tradition
  // joined without what it asks: the same. (What an effect lends for a while is not counted; an NPC is the GM's to build.)
  Hooks.on("preCreateItem", (item, data, options, userId) => {
    const actor = item.parent;
    if ( (userId !== game.user.id) || !(actor instanceof foundry.documents.Actor) || (actor.type !== "character") || item.flags?.[ID]?.fromEffect || options?.sagaLent ) return;
    if ( item.type === "forceTradition" ) return mayJoinTradition(actor, item) ? undefined : false;
    // (Round 9, U) Places in the suite that hold only powers of one descriptor: a power without it that would take one is refused a player.
    if ( item.type === "forcePower" ) {
      // One more than the suite holds: a player is refused, the GM told. (What is only lent takes no place.)
      const suite = actor.system.forcePowersAllowed ?? 0, held = (actor.itemTypes.forcePower ?? []).filter(p => !lentPower(p)).length;
      if ( lentPower(item) ) return;
      if ( loreFull(suite, held) ) { ui.notifications.warn(F("refuse.tooMany", { name: item.name, allowed: suite, have: held })); return game.user.isGM ? undefined : false; }
      const tied = actor.system.forcePowersTied ?? {}, descs = Object.keys(tied);
      const loose = [...(actor.itemTypes.forcePower ?? []), item].filter(p => !descs.some(d => [...(p.system.descriptors ?? [])].includes(d))).length;
      if ( !descs.length || !tiedShort(actor.system.forcePowersAllowed ?? 0, tied, loose) ) return;
      ui.notifications.warn(game.i18n.format("SAGA.Fitted.tied", { name: item.name, n: Object.values(tied).reduce((a, b) => a + b, 0), kind: descs.map(d => game.i18n.localize(`SAGA.ForcePower.descriptor.${d}`)).join(", ") }));
      return game.user.isGM ? undefined : false;
    }
    const allowed = loreAllowed(actor, item.type);
    if ( allowed === null ) return;
    const have = (actor.itemTypes?.[item.type] ?? []).filter(i => !i.flags?.[ID]?.fromEffect).length;
    if ( !loreFull(allowed, have) ) return;
    ui.notifications.warn(F("refuse.tooMany", { name: item.name, allowed, have }));
    if ( !game.user.isGM ) return false;
  });
  // Something that is for one Force power of its owner's choosing: chosen by search among the powers they know, as it is added and from its
  // own sheet. The field is never typed in on a character's own copy.
  Hooks.on("createItem", (item, options, userId) => {
    if ( (userId !== game.user.id) || !(item.parent instanceof foundry.documents.Actor) || item.system.chosenPower || !asksPower(item) || !(item.parent.itemTypes.forcePower ?? []).length ) return;
    choosePower(item);
  });
  Hooks.on("renderSagaItemSheet", (app, element) => {
    const item = app.document ?? app.item, input = element?.querySelector?.("input[name='system.chosenPower']");
    if ( !input || !(item?.parent instanceof foundry.documents.Actor) ) return;
    input.readOnly = true; input.placeholder = F("choosePowerHint");
    if ( input.nextElementSibling?.dataset?.find !== undefined ) input.nextElementSibling.remove();
    if ( !item.isOwner || input.disabled ) return;
    const button = document.createElement("a");
    button.dataset.find = ""; button.className = "find-name"; button.setAttribute("role", "button"); button.tabIndex = 0;
    button.dataset.tooltip = F("choosePower", { name: item.name }); button.setAttribute("aria-label", button.dataset.tooltip);
    button.innerHTML = '<i class="fa-solid fa-magnifying-glass" inert></i>';
    const open = event => { event.preventDefault(); event.stopPropagation(); choosePower(item); };
    button.addEventListener("click", open); input.addEventListener("click", open);
    button.addEventListener("keydown", event => { if ( event.key === "Enter" ) open(event); });
    input.after(button);
  });
  // A power no longer kept going lets go of the weapons it wielded. (Done by whoever ended it: they run the creature, or are the GM.)
  Hooks.on("deleteActiveEffect", (effect, options, userId) => {
    const actor = effect.parent, id = effect.flags?.[ID]?.maintains;
    if ( (userId !== game.user.id) || options?.sagaKeep || !id || !(actor instanceof foundry.documents.Actor) || !actor.isOwner ) return;
    dropWielded(actor, id);
  });
  onRelay("lendPower", async ({ to, from, keep = false, spends = false }) => {
    const taker = await fromUuid(to), power = await fromUuid(from);
    if ( !taker || !power ) return;
    const data = power.toObject(); delete data._id; data.system.spent = false;
    // (Handed over, not shared: the use is gone from whoever had it.)
    if ( spends ) await power.update({ "system.spent": true });
    const mine = game.combat?.started ? game.combat.getCombatantsByActor(taker)[0] : null;
    data.flags = { ...(data.flags ?? {}), [ID]: { ...(data.flags?.[ID] ?? {}), lent: { combat: game.combat?.id ?? "", keep, round: (game.combat?.round ?? 0) + ((mine && (game.combat.turns.indexOf(mine) > (game.combat.turn ?? 0))) ? 0 : 1) } } };
    await taker.createEmbeddedDocuments("Item", [data]);
  });
  // A power that was lent is gone once the taker's next turn is over, or the fight.
  Hooks.on("combatTurnChange", async (combat, was) => { if ( game.users.activeGM !== game.user ) return; const a = was?.combatantId ? combat.combatants.get(was.combatantId)?.actor : null, gone = (a?.itemTypes.forcePower ?? []).filter(p => p.flags?.[ID]?.lent && !p.flags[ID].lent.keep && (p.flags[ID].lent.round <= (was.round ?? 0))).map(p => p.id); if ( gone.length ) await a.deleteEmbeddedDocuments("Item", gone); });
  Hooks.on("deleteCombat", async combat => { if ( game.users.activeGM !== game.user ) return; for ( const a of new Set(combat.combatants.map(c => c.actor).filter(Boolean)) ) { const gone = (a.itemTypes.forcePower ?? []).filter(p => p.flags?.[ID]?.lent).map(p => p.id); if ( gone.length ) await a.deleteEmbeddedDocuments("Item", gone); } });
  const gm = () => game.users.activeGM === game.user;
  const tell = (actor, key, count) => say(actor, `<p>${escape(P((count === 1) ? `${key}One` : key, { name: actor.name, count }))}</p>`);
  Hooks.on("updateCombat", async (combat, changed) => {
    if ( !gm() || (!("turn" in changed) && !("round" in changed)) ) return;
    for ( const c of combat.combatants ) {
      const actor = c.actor;
      if ( !actor?.flags?.[ID]?.regainAtTurnEnd || (combat.combatant?.actor === actor) ) continue;
      const due = actor.flags[ID].regainAtTurnEnd;
      await actor.unsetFlag(ID, "regainAtTurnEnd");
      // (Some of them only, where a lower natural roll gave them back: parts.mjs.)
      const count = due?.wanted ? await (await import("./parts.mjs")).regainSome(actor, due.wanted) : await regainPowers(actor);
      if ( count ) tell(actor, due?.wanted ? "regainedSome" : "regainedTurn", count);
    }
  });
  // Damage of a power that falls on a turn: on whoever starts its turn in the power's area, or on its targets
  // when its user's turn ends.
  Hooks.on("updateCombat", async (combat, changed) => {
    if ( !gm() || (!("turn" in changed) && !("round" in changed)) ) return;
    const was = combat.previous ?? {};
    // Only going forward: stepping the turn back rolls nothing.
    if ( (was.round ?? 0) > combat.round || (((was.round ?? 0) === combat.round) && ((was.turn ?? -1) >= (combat.turn ?? 0))) ) return;
    const now = combat.combatant?.token ?? null;
    const ended = was.combatantId ? (combat.combatants.get(was.combatantId)?.token ?? null) : null;
    // (All of them noted first: one whose last turn has just ended is being cleared away while the others are rolled.)
    const held = [...combat.combatants].filter(c => c.actor && c.token).map(c => ({ actor: c.actor, mine: c.token, list: [...c.actor.effects].filter(e => e.flags?.[ID]?.pulse) }));
    for ( const { actor, mine, list } of held ) {
      for ( const e of list ) {
        const p = e.flags[ID].pulse;
        // One that has run out at the turn just ended is over, even if it has not been cleared away yet. (What falls at the end of its user's turn falls at the end of the last one too.)
        const until = (roundsOf(e.duration) && (e.start?.round !== null) && (e.start?.round !== undefined)) ? e.start.round + roundsOf(e.duration) : null;
        if ( pulseOver({ until, startTurn: e.start?.turn ?? 0 }, { round: combat.round, turn: combat.turn ?? 0 }, ((p.when === "userTurnEnd") && (ended === mine)) ? (was.round ?? 0) : null) ) continue;
        // (In a square that stays: whoever starts inside it, its maker too.)
        if ( p.stays ) { const r = regionOf(e); if ( r && now?.actor && (now.parent === r.parent) && inArea(placeOf(now), squareOf(r), r.parent.grid.size) ) await pulse(actor, p, [now], P("pulse.turnStart", { target: now.name })); continue; }
        // Round its user, for as long as it lasts: whoever stands there as each of its user's turns ends.
        if ( p.each && (p.when === "userTurnEnd") && (ended === mine) ) {
          const near = tokensNear(mine, p.radius || 1, { adjacent: p.area === "adjacent" }).filter(t => t.actor && (t !== mine) && !t.hidden).filter(takesIn(mine, p.who));
          if ( near.length ) await pulse(actor, p, near, P("pulse.userTurnEnd", { name: actor.name }));
          continue;
        }
        if ( (p.when === "turnStart") && now?.actor && (now !== mine)
          && tokensNear(mine, p.radius, { adjacent: p.area === "adjacent" }).filter(takesIn(mine, p.who)).includes(now) )
          await pulse(actor, p, [now], P("pulse.turnStart", { target: now.name }));
        // At the end of the turn it was used or kept going on, not of a later one.
        if ( (p.when === "userTurnEnd") && (ended === mine) && (was.round === p.round) ) {
          const on = (p.targets ?? []).map(t => game.scenes.get(t.scene)?.tokens.get(t.token)).filter(t => t?.actor);
          if ( on.length ) await pulse(actor, p, on, P("pulse.userTurnEnd", { name: actor.name }));
        }
      }
    }
  });
  // A power that stays where it was put: its square on the map, gone with the marker of whoever made it.
  onRelay("standingPower", async ({ scene: id, marker, name, area, placed, conceals }) => {
    const scene = game.scenes.get(id), g = scene?.grid.size, half = area.radius * g;
    if ( !scene ) return;
    await scene.createEmbeddedDocuments("Region", [{ name, color: "#7a5cff", visibility: CONST.REGION_VISIBILITY.ALWAYS, shapes: [{ type: "rectangle", x: area.centre.x - half, y: area.centre.y - half, width: 2 * half, height: 2 * half, rotation: 0 }],
      behaviors: conceals ? [{ name, type: "concealment", system: { kind: "fog" } }] : [], flags: { [ID]: { standing: { marker, placed } } } }]);
  });
  Hooks.on("deleteActiveEffect", effect => { const r = (gm() && effect.flags?.[ID]?.maintains) ? regionOf(effect) : null; if ( r ) r.delete(); });
  Hooks.on("moveToken", async (token, movement, options) => {
    if ( !gm() || !token.actor || options?.sagaShift ) return;
    const g = token.parent.grid.size, size = { w: token.width * g, h: token.height * g }, at = p => ({ x: p.x, y: p.y, ...size });
    for ( const r of token.parent.regions ) {
      const marker = r.flags?.[ID]?.standing?.marker ? fromUuidSync(r.flags[ID].standing.marker) : null, p = marker?.flags?.[ID]?.pulse;
      if ( !p ) continue;
      const square = squareOf(r), inside = q => inArea(at(q), square, g);
      if ( !inside(movement.origin) && [...(movement.passed?.waypoints ?? []), movement.destination].some(inside) ) await pulse(marker.parent, p, [token], P("pulse.enters", { target: token.name }));
    }
  });
  // A power no longer kept going: what it gave ends with it. One that simply lapsed takes what lasted from turn to
  // turn; one that was broken off (the check to hold on failed) takes everything.
  Hooks.on("deleteActiveEffect", async (effect, options) => {
    if ( !gm() || options?.sagaKeep || !effect.flags?.[ID]?.maintains ) return;
    const user = effect.parent;
    if ( !(user instanceof foundry.documents.Actor) ) return;
    const scenes = new Set([canvas?.scene, game.scenes.active, game.combat?.scene].filter(Boolean));
    const everyone = new Set([user, ...game.actors, ...[...scenes].flatMap(scene => scene.tokens.map(t => t.actor))].filter(Boolean));
    for ( const actor of everyone ) {
      const gone = actor.effects.filter(e => (e.origin === effect.origin) && (e.id !== effect.id) && !e.flags?.[ID]?.maintains
        && ((e.flags?.[ID]?.fromActor === user.uuid) || (actor === user))
        && (options?.sagaEnd || (roundsOf(e.duration) === 1))).map(e => e.id);
      if ( gone.length ) await actor.deleteEmbeddedDocuments("ActiveEffect", gone);
    }
  });
  // The fight over and a minute's rest: everyone's spent powers come back.
  Hooks.on("deleteCombat", async combat => {
    if ( !gm() ) return;
    for ( const actor of new Set(combat.combatants.map(c => c.actor).filter(Boolean)) ) {
      if ( actor.flags?.[ID]?.regainAtTurnEnd ) await actor.unsetFlag(ID, "regainAtTurnEnd");
      if ( actor.flags?.[ID]?.repeats ) await actor.unsetFlag(ID, "repeats");
      const count = await regainPowers(actor);
      if ( count ) tell(actor, "regainedRest", count);
    }
  });
  // A use of a power an effect puts in the suite: there while the effect lasts.
  Hooks.on("createActiveEffect", async (effect, options, userId) => {
    const actor = effect.parent, lent = effect.flags?.[ID]?.lendsItem;
    // A talent or feat lent while it lasts, unless its carrier has it already.
    if ( lent && (userId === game.user.id) && actor?.items && !actor.items.some(i => i.name.toLowerCase() === lent.trim().toLowerCase()) ) {
      let found = null;
      // (One of somebody's own, a secret or a technique they lend: that very thing.)
      if ( lent.includes(".Item.") ) { found = await fromUuid(lent); if ( actor.items.some(i => (i.type === found?.type) && (i.name === found.name)) ) return; }
      else for ( const pack of ["talents", "feats"] ) found ??= (await game.packs.get(`${ID}.${pack}`)?.getDocuments({ name: lent }))?.[0] ?? null;
      if ( found ) { const data = found.toObject(); delete data._id; data.flags = { ...(data.flags ?? {}), [ID]: { ...(data.flags?.[ID] ?? {}), fromEffect: effect.id } }; await actor.createEmbeddedDocuments("Item", [data]); }
    }
    const add = effect.flags?.[ID]?.addsPower;
    if ( !add || (userId !== game.user.id) || !actor?.items ) return;
    const found = (await game.packs.get(`${ID}.force-powers`)?.getDocuments({ name: add.name }))?.[0];
    if ( !found ) return ui.notifications.warn(game.i18n.format("SAGA.ForceLore.noPower", { name: add.name }));
    const data = found.toObject(); data.flags = { ...(data.flags ?? {}), [ID]: { ...(data.flags?.[ID] ?? {}), fromEffect: effect.id, oneUse: !!add.oneUse } };
    await actor.createEmbeddedDocuments("Item", [data]);
  });
  Hooks.on("deleteActiveEffect", (effect, options, userId) => {
    if ( (userId !== game.user.id) || !(effect.flags?.[ID]?.addsPower || effect.flags?.[ID]?.lendsItem || effect.flags?.[ID]?.lesson) || !effect.parent?.items ) return;
    const gone = effect.parent.items.filter(i => i.getFlag(ID, "fromEffect") === effect.id).map(i => i.id);
    if ( gone.length ) effect.parent.deleteEmbeddedDocuments("Item", gone);
  });
  Hooks.on("updateItem", (item, changed, options, userId) => { if ( (userId === game.user.id) && (changed.system?.spent === true) && item.getFlag(ID, "oneUse") ) item.delete(); });
  // Hurt while keeping a power going: the check to hold on to it, from the note that says the damage.
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const holds = message.flags?.[ID]?.holdOn ?? [];
    for ( const button of html.querySelectorAll("[data-saga-hold-on]") ) {
      const h = holds[Number(button.dataset.sagaHoldOn)], actor = h ? fromUuidSync(h.actor) : null;
      // Nothing to roll once the power is no longer kept going, or for someone who does not run the creature.
      if ( !actor?.isOwner ) { button.remove(); continue; }
      if ( h.done || !actor.effects.has(h.effect) ) { button.disabled = true; continue; }
      button.addEventListener("click", () => holdOn(actor, h, message, Number(button.dataset.sagaHoldOn)));
      if ( actor.system.rules?.has("holdOnWithForce") && !h.done ) {
        const instead = document.createElement("button");
        instead.type = "button"; instead.textContent = P("holdWithForce");
        instead.addEventListener("click", async () => {
          if ( !(await spendForcePoint(actor)) ) return;
          if ( message.canUserModify(game.user, "update") ) await message.update({ [`flags.${ID}.holdOn`]: holds.map((x, i) => (i === Number(button.dataset.sagaHoldOn)) ? { ...x, done: true } : x) });
          return say(actor, `<p>${escape(P("heldWithForce", { name: h.power }))}</p>`);
        });
        button.after(instead);
      }
    }
  });
  Hooks.on("renderChatMessageHTML", (message, html) => {
    for ( const button of html.querySelectorAll("[data-saga-power-attack]") ) button.addEventListener("click", () => powerAttack(message));
  });
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const power = message.flags?.[ID]?.power;
    if ( power ) for ( const button of html.querySelectorAll("[data-saga-power-damage]") ) button.addEventListener("click", () => rollPowerDamage(power, button.dataset.sagaPowerDamage, message));
  });
}
