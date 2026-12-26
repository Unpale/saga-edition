/**
 * Things an effect does that are more than a number, a step or a condition: an attack made by a body, a blast round a
 * creature, an attack sent on to somebody else, a fight begun, a weapon taken. Each is a field of the effect (see
 * data/item.mjs), and each is done once its price is paid (giveBesides in triggers.mjs calls doDeed).
 */
import { SAGA } from "./config.mjs";
import { tokenIn } from "./standing.mjs";
import { relay, onRelay } from "./relay.mjs";
import { ATTACK_DEEDS, doAttackDeed } from "./attacks.mjs";
import { evalFormula, formulaData, readyDice } from "./formula.mjs";
import { rollModifiers } from "./modifiers.mjs";
import { standing } from "./verdict.mjs";
import { turnKey } from "./attacks.mjs";
import { weaponHandling } from "./range.mjs";
import { partOf } from "./stacks.mjs";
import { bareDamage } from "./unarmed.mjs";
import { tokensNear, spaceOf } from "./cover.mjs";
import { areaOutcome, inArea } from "./area.mjs";
import { placeOf } from "./near.mjs";
import { squaresApart } from "./threat.mjs";
import { mountOf, mountFor, riddenPath } from "./riding.mjs";
import { followersOf } from "./leading.mjs";
import { SKILL_DEEDS, doSkillDeed } from "./skilldeeds.mjs";
import { buildWeapon, failWeapon, leadCheck, placeCover, shareTalent } from "./features.mjs";

const ID = "saga-edition";
const D = (key, data) => data ? game.i18n.format(`SAGA.Deed.${key}`, data) : game.i18n.localize(`SAGA.Deed.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));

/** The fields that are deeds. */
export const DEEDS = ["blastDamage", "hurtsNear", "redirects", "grazes", "duel", "startsFight", "takesWeapon", "travelsTo", "possesses", "turnsInto", "setsHazard", "tramples", "extendsPower", "banksAim", "lowerTier", "leads", "buildsWeapon", "makesItem", "laysWire", "sharesTalent", "placesCover", "failsWeapon", "packBomb", ...SKILL_DEEDS, ...ATTACK_DEEDS];
export const isDeed = def => DEEDS.some(key => !!def?.[key]);

const tokenOf = actor => tokenIn(actor);
const numbersOf = (actor, item, more = {}) => ({ ...formulaData({ system: actor.system, classes: actor.itemTypes?.class ?? [], talents: actor.itemTypes?.talent ?? [], feats: actor.itemTypes?.feat ?? [], tree: item?.system?.tree,
  ownLevel: (item?.type === "class") ? item.system.levels : null }), ...more });
/** What something of an actor's adds to a number, for things that go by certain names. */
const adds = (actor, target, tags) => (actor.system.modifiers?.totals?.[target] ?? 0) + rollModifiers(actor.system.modifiers?.reminders ?? [], [target], "", { tags: tags.map(t => String(t).toLowerCase()) }).bonus;
const post = (actor, text, more = {}) => foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), content: `<p>${esc(text)}</p>`, ...more });
export const harm = (token, amount, actor, name, kind = "") => relay("applyEffects", { keep: false, tempHp: null, targets: [{ scene: token.parent.id, token: token.id, steps: 0, data: { name, flags: { [ID]: { harm: amount, harmKind: kind, fromActor: actor.uuid } } } }] });

/** One of several creatures, pointed out in a list. */
async function choose(tokens, title) {
  if ( tokens.length < 2 ) return tokens[0] ?? null;
  const { pickFrom } = await import("./picker.mjs"), got = await pickFrom(tokens.map(t => ({ id: t.id, name: t.name, img: t.texture?.src, words: "" })), { title });
  return got ? tokens.find(t => t.id === got.id) : null;
}

/** A hazard in all but its card: an attack set against everyone in an area, or against those named. */
const asHazard = (item, system) => ({ name: item.name, img: item.img, uuid: "", owner: "", ownerName: "", system: { cl: 0, attack: null, defense: "reflex", damage: "", damageType: "", halfOnMiss: false, steps: 0, skills: [], kinds: [], statuses: [], modifiers: [], recurrence: "", special: "", ...system } });

/**
 * Do whatever of these an effect says.
 * @param {object} o   { other: the creature it is about, weapon: the weapon's id, vars: what set it off }
 */
export async function doDeed(actor, item, def, { other = null, weapon = "", vars = {} } = {}) {
  const name = def.label ? `${item.name}: ${def.label}` : item.name, mine = tokenOf(actor), theirs = tokenOf(other);
  if ( SKILL_DEEDS.some(key => def[key]) ) return doSkillDeed(actor, item, def, other);
  if ( ATTACK_DEEDS.some(key => def[key]) ) return doAttackDeed(actor, item, def, other, vars);
  if ( def.blastDamage ) return blast(actor, item, def, mine, vars);
  if ( def.hurtsNear ) return hurtNear(actor, item, def, theirs ?? mine, vars);
  if ( def.redirects ) return redirect(actor, item, def, mine, other, vars);
  if ( def.grazes ) return graze(actor, item, theirs, weapon, vars);
  if ( def.duel ) return duel(actor, item, mine);
  if ( def.startsFight ) return relay("openFight", { actor: actor.uuid, scene: mine?.parent?.id ?? "" });
  if ( def.takesWeapon ) return takeWeapon(actor, item, other);
  // (A spirit goes where the dark side is present, or enters a body: spirit.mjs.)
  if ( def.travelsTo ) return (await import("./spirit.mjs")).travel(actor, item, def);
  if ( def.possesses ) return (await import("./spirit.mjs")).possess(actor, item, def);
  if ( def.turnsInto ) return turnInto(actor, item, def.turnsInto);
  if ( def.setsHazard ) return burn(actor, item, def, theirs);
  if ( def.tramples ) return trample(actor, item);
  if ( def.extendsPower ) return extend(actor, def.extendsPower);
  if ( def.lowerTier ) return lowerTier(actor, item, vars);
  if ( def.leads ) return leadCheck(actor, item, def);
  if ( def.buildsWeapon ) return buildWeapon(actor, item, def);
  if ( def.makesItem ) return makeThing(actor, item, def.makesItem);
  if ( def.laysWire ) return (await import("./snares.mjs")).layWire(actor, item);
  if ( def.sharesTalent ) return shareTalent(actor, item, def);
  if ( def.placesCover ) return placeCover(actor, item, def);
  if ( def.failsWeapon ) return failWeapon(actor, item, vars);
  if ( def.packBomb ) { const P = await import("./bombs.mjs"); return (def.packBomb === "arm") ? P.armBomb(actor, item) : P.makeBomb(actor, item); }
  if ( def.banksAim ) {
    const had = actor.getFlag(ID, "aimBank"), on = [...game.user.targets][0]?.actor?.uuid ?? "";
    await actor.setFlag(ID, "aimBank", { n: ((had?.on === on) ? had.n : 0) + 1, on });
    return post(actor, D("aims", { name: actor.name, at: [...game.user.targets][0]?.name ?? "?" }));
  }
}

/** A thing put together from what lies about: one more of those made before, or a new one. It is worth nothing to a buyer. */
async function makeThing(actor, item, called) {
  const low = called.trim().toLowerCase(), had = actor.items.find(i => (i.name.toLowerCase() === low) && (i.flags?.[ID]?.made === item.name) && i.system.stackable && (i.system.carry !== "dropped"));
  if ( had ) await had.update({ "system.quantity": (had.system.quantity ?? 0) + 1 });
  else {
    const entry = ["weapons", "equipment"].map(k => [game.packs.get(`${ID}.${k}`), k]).map(([pack]) => ({ pack, e: pack?.index.find(e => e.name.toLowerCase() === low) })).find(x => x.e);
    if ( !entry ) return ui.notifications.warn(D("noThing", { what: called }));
    const data = (await entry.pack.getDocument(entry.e._id)).toObject();
    delete data._id; delete data.folder;
    data.flags = { ...(data.flags ?? {}), [ID]: { ...(data.flags?.[ID] ?? {}), made: item.name } };
    Object.assign(data.system, { cost: 0, carry: "carried", ...(data.system.stackable ? { quantity: 1 } : {}) });
    await actor.createEmbeddedDocuments("Item", [data]);
  }
  return post(actor, D("makes", { name: actor.name, what: called }));
}

/** A blast from the body: an attack roll of its own against everyone in a cone or a burst. */
async function blast(actor, item, def, mine, vars) {
  const numbers = numbersOf(actor, item, { amount: 0, ...vars }), tags = [item.name, def.label ?? ""], { moreDice, hazardAttack } = await import("./hazards.mjs");
  const h = asHazard(item, { attack: Math.floor(evalFormula(def.blastAttack || "@attack.ranged", numbers)), defense: def.blastDefense || "reflex",
    damage: moreDice(readyDice(def.blastDamage, numbers), adds(actor, "blast.dice", tags)), halfOnMiss: !!def.blastHalf, area: def.blastArea || "cone", areaRadius: def.blastSize || 6 });
  return hazardAttack(h, { from: mine });
}

/** A wall or a door was destroyed by an attack: what that brings on those beside it, by its attacker's own. */
export async function hurtBesideThing(actor, weapon, thing) {
  const w = actor?.items?.get(weapon), die = Number(/d(\d+)/.exec(w?.system.damage ?? "")?.[1] ?? 6);
  for ( const item of actor?.items ?? [] ) if ( !actor.system.suspended?.has?.(item.id) ) for ( const def of item.system.effects ?? [] )
    if ( def.hurtsNear && (def.trigger === "destroyed") && [...(def.triggerWhen ?? [])].includes("targetObject") ) await hurtNear(actor, item, { ...def, hurtsType: def.hurtsType || (w?.system.damageType ?? "") }, thing, { die });
}

/** Damage to whoever stands near: rolled once, and where the check that brought it on must beat them, only to those it beats. */
async function hurtNear(actor, item, def, centre, vars) {
  if ( !centre ) return;
  // (In the square a power fills, where it fills one.)
  const own = tokenOf(actor), g = centre.parent.grid.size;
  let near = (vars.area ? [...centre.parent.tokens].filter(t => inArea(placeOf(t), vars.area, g)) : tokensNear(centre, def.hurtsWithin || 1, { adjacent: (def.hurtsWithin || 1) <= 1 })).filter(t => t.actor && (t !== own) && !t.hidden && ((def.hurtsWho !== "enemies") || (t.disposition !== own?.disposition)));
  if ( def.hurtsOne ) { const one = await choose(near, item.name); near = one ? [one] : []; }
  if ( !near.length ) return ui.notifications.info(D("nobody", { name: item.name }));
  const roll = await new foundry.dice.Roll(readyDice(def.hurtsNear, numbersOf(actor, item, vars))).evaluate();
  const rows = near.map(t => { const key = def.hurtsVersus || "reflex", o = !def.hurtsCheck ? { hit: true, share: "full" }
    : areaOutcome({ total: vars.total ?? 0, natural: 10, minimum: 0, reflex: t.actor.system.defenses?.[key]?.total ?? 10, evasion: (key === "reflex") && !!t.actor.system.rules?.has("evasion"), halfOnMiss: false });
    return { t, n: o.hit ? Math.floor(roll.total * ((o.share === "half") ? 0.5 : 1)) : 0 }; });
  await roll.toMessage({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), flavor: `${esc(item.name)}: ${rows.map(r => `${esc(r.t.name)} ${r.n}`).join(", ")}` });
  for ( const r of rows ) if ( r.n > 0 ) await harm(r.t, r.n, actor, item.name, def.hurtsType || "");
}

/** An attack goes to somebody else: an ally or an enemy beside the one attacked, or what they ride. */
async function redirect(actor, item, def, mine, attacker, vars) {
  if ( !vars.message ) return;
  // (Set off by a miss on a friend: beside that friend, not beside its user.)
  if ( def.trigger === "allyMissed" ) mine = tokenOf(fromUuidSync(game.messages.get(vars.message)?.flags?.[ID]?.roll?.verdict?.target ?? "")) ?? mine;
  const beside = side => (mine?.parent?.tokens ?? []).filter(t => t.actor && (t !== mine) && !t.hidden && !t.actor.statuses.has("dead") && ((side === "any") || ((t.disposition === mine.disposition) === (side === "ally")))
    && (squaresApart(placeOf(mine), placeOf(t), mine.parent.grid.size) <= 1));
  const to = (def.redirects === "mount") ? mountFor(actor, def) : (def.redirects === "me") ? actor : (await choose(beside(def.redirects).filter(t => (def.redirects === "ally") || (t.actor !== attacker)), item.name))?.actor;
  if ( !to ) return ui.notifications.warn(D((def.redirects === "mount") ? "notRiding" : "nobodyBeside", { name: actor.name }));
  await relay("redirectAttack", { message: vars.message, to: to.uuid, why: item.name, onlyIfHit: def.redirects === "enemy", more: (def.redirects === "ally") ? adds(actor, "redirect.defense", [item.name]) : 0 });
  // What its user has for a friend who takes it so.
  if ( def.redirects === "ally" ) await (await import("./triggers.mjs")).goesTo(actor, to, ["redirected"], { attacker });
}

/** A second creature near the first is shot at too: hit, each takes half of one damage roll; missed, neither takes any. */
async function graze(actor, item, first, weapon, vars) {
  const { pickTarget } = await import("./effects.mjs"), { rollWeaponAttack, weaponOf } = await import("./rolls.mjs"), w = weaponOf(actor, weapon);
  if ( !first || !w || !vars.message ) return;
  const token = await pickTarget(actor, item.name), next = token?.document ?? null;
  if ( !next || (next === first) ) return;
  if ( squaresApart(placeOf(first), placeOf(next), first.parent.grid.size) > 6 ) return ui.notifications.warn(D("tooFarApart", { n: 6 }));
  const rolled = await rollWeaponAttack(actor, w, { granted: { tags: [item.name] } }), r = rolled?.flags?.[ID]?.roll;
  if ( !r ) return;
  // (It does its damage with the first: no roll of its own.)
  await rolled.update({ [`flags.${ID}.roll.damageKinds`]: [] });
  const hit = !!r.verdict && (r.natural !== 1) && ((r.natural === 20) || (r.total >= r.verdict.defense));
  const rows = [first, next].map(t => ({ scene: t.parent.id, token: t.id, name: t.name, cover: "none", share: hit ? "half" : "none" }));
  return relay("shareAttack", { message: vars.message, rows, line: D(hit ? "grazed" : "grazeMissed", { a: first.name, b: next.name }) });
}

/** An ally and an enemy match their Initiative: the winner strikes the loser at once. */
async function duel(actor, item, mine) {
  const { pickTarget } = await import("./effects.mjs"), a = (await pickTarget(actor, D("duelAlly")))?.document, b = a ? (await pickTarget(actor, D("duelEnemy")))?.document : null;
  if ( !a || !b || (a === b) ) return;
  const rolls = [];
  for ( const t of [a, b] ) rolls.push(await new foundry.dice.Roll("1d20 + @mod", { mod: t.actor.system.skills?.initiative?.total ?? 0 }).evaluate());
  const won = rolls[0].total >= rolls[1].total, winner = won ? a : b, loser = won ? b : a, index = item.system.effects.findIndex(e => e.grants === "attack");
  await foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), rolls, content: `<p>${esc(D("duel", { a: a.name, x: rolls[0].total, b: b.name, y: rolls[1].total, winner: winner.name }))}</p>` });
  return foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor: winner.actor }),
    content: `<div class="saga-effect-card"><p><strong>${esc(game.i18n.format("SAGA.Trigger.may", { name: winner.name }))}</strong></p><button type="button" data-saga-trigger="0">${esc(D("strike", { name: loser.name }))}</button></div>`,
    flags: { [ID]: { triggers: { actor: winner.actor.uuid, other: loser.actor.uuid, weapon: "", list: [{ item: item.id, index, from: actor.uuid, label: item.name }] } } } });
}

/** A weapon struck from somebody's hand is in one's own, and used. */
async function takeWeapon(actor, item, other) {
  const held = (other?.itemTypes?.weapon ?? []).filter(w => (w.system.carry === "held") && !w.system.natural);
  if ( !held.length ) return ui.notifications.warn(D("nothingHeld", { name: other?.name ?? "?" }));
  const { pickFrom } = await import("./picker.mjs"), got = (held.length === 1) ? held[0] : other.items.get((await pickFrom(held.map(w => ({ id: w.id, name: w.name, img: w.img, words: "" })), { title: item.name }))?.id);
  if ( !got ) return;
  // (One that hangs by a cord cannot be caught: it drops, and stays with its wielder.)
  const cord = (await import("./parts.mjs")).tetheredBy(got);
  if ( cord ) { await relay("dropItem", { item: got.uuid }); return foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), content: `<p>${esc(game.i18n.format("SAGA.Part.hangs", { weapon: got.name, source: cord.name, name: actor.name }))}</p>` }); }
  const data = got.toObject(); delete data._id; data.system.carry = "held";
  await relay("loseItem", { item: got.uuid });
  const [made] = await actor.createEmbeddedDocuments("Item", [data]), { rollWeaponAttack } = await import("./rolls.mjs");
  tokenOf(other)?.object?.setTarget(true, { releaseOthers: true });
  return made ? rollWeaponAttack(actor, made, { granted: { tags: [item.name] } }) : null;
}

/** The weapons in a creature's hands. */
const heldOf = actor => (actor?.itemTypes?.weapon ?? []).filter(w => (w.system.carry === "held") && !w.system.natural);
/** One of several weapons, picked. */
async function weaponFrom(list, title) {
  if ( list.length < 2 ) return list[0] ?? null;
  const { pickFrom } = await import("./picker.mjs"), got = await pickFrom(list.map(w => ({ id: w.id, name: w.name, img: w.img, words: "" })), { title });
  return list.find(w => w.id === got?.id) ?? null;
}

/** Whether a failed attempt to disarm gives its target a free attack: not when made from range, nor when something of the attacker's says it gives none. */
export function strikesBack(r, by, them) {
  const m = by?.system?.modifiers, target = "disarm.safe";
  if ( !by || !them || r.when.includes("ranged") || them.system.helpless || them.statuses?.has("dead") ) return false;
  return !(((m?.totals?.[target] ?? 0) + rollModifiers(m?.reminders ?? [], [target], r.group ?? "", { when: r.when, weaponNames: r.weaponNames ?? [], tags: r.tags ?? [] }).bonus) > 0);
}

/** A disarm that hit: the weapon falls, or whoever did it unarmed has it. */
async function disarmed(message, by, them, how) {
  // (One held fast by a line, a strap or a grip that says so cannot be disarmed: a word, and it stays.)
  const kept = w => (them.system.modifiers?.reminders ?? []).some(r => (r.target === "disarm.keeps") && (r.weapons ?? []).includes(`id:${w.id}`.toLowerCase())), loose = heldOf(them).filter(w => !kept(w));
  if ( !loose.length && heldOf(them).length ) { ui.notifications.warn(D("keepsHold", { name: them.name, item: heldOf(them)[0].name })); return false; }
  let got = await weaponFrom(loose.filter(w => (how !== "take") || !partOf(w)), D((how === "take") ? "disarmTake" : "disarm", { name: them.name }));
  if ( !got ) return false;
  // (One that hangs by a cord cannot be taken: it drops, and stays with its wielder.)
  const cord = (how === "take") ? (await import("./parts.mjs")).tetheredBy(got) : null;
  if ( how === "take" && !cord ) {
    const s = by.system, need = ((weaponHandling(got.system.size, s.size, Object.keys(SAGA.sizes)) === "twoHanded") && !s.rules?.has("oneHandGrip")) ? 2 : 1, free = Math.max(0, (s.hands?.max ?? SAGA.defaultHands) - (s.hands?.used ?? 0));
    if ( need > free ) { ui.notifications.warn(game.i18n.format("SAGA.Carry.noHands", { item: got.name, need, free, held: [...by.items].filter(i => i.system.carry === "held").map(i => i.name).join(", ") })); if ( !game.user.isGM ) return false; }
  }
  return !!(await relay("disarm", { message: message.id, item: got.uuid, how: cord ? "cord" : how }));
}

/** The free attack of one whom somebody failed to disarm: with what it holds, a natural weapon or its bare hands, at no action. */
async function strikeBack(message, by, them) {
  const { rollWeaponAttack, unarmedStrike } = await import("./rolls.mjs"), title = D("disarmFailed", { name: them.name, other: by.name });
  const got = await weaponFrom([...heldOf(them), ...(them.itemTypes.weapon ?? []).filter(w => w.system.natural), unarmedStrike(them)].filter(Boolean), title);
  if ( !got ) return false;
  tokenOf(by)?.object?.setTarget(true, { releaseOthers: true });
  if ( !(await rollWeaponAttack(them, got, { granted: { tags: [] } })) ) return false;
  await relay("disarmAnswered", { message: message.id });
  return true;
}

/** A thing that runs on a cell or a pack becomes another thing, and can be made what it was. */
async function turnInto(actor, item, into) {
  const { pickFrom } = await import("./picker.mjs"), made = actor.items.filter(i => i.flags?.[ID]?.wasItem);
  const able = actor.items.filter(i => ["weapon", "equipment"].includes(i.type) && !i.flags?.[ID]?.wasItem && !["stowed", "dropped"].includes(i.system.carry) && (i.system.ammoType || [...(i.system.runOn ?? [])].length));
  const got = await pickFrom([...made.map(i => ({ id: i.id, name: D("back", { name: i.flags[ID].wasItem.name }), img: i.img, words: "" })), ...able.map(i => ({ id: i.id, name: i.name, img: i.img, words: "" }))], { title: item.name }), it = got ? actor.items.get(got.id) : null;
  if ( !it ) return;
  const was = it.flags?.[ID]?.wasItem;
  if ( was ) { await it.delete(); return actor.createEmbeddedDocuments("Item", [was]); }
  const entry = (await game.packs.get(`${ID}.weapons`).getIndex()).find(e => e.name === into), w = entry ? await game.packs.get(`${ID}.weapons`).getDocument(entry._id) : null;
  if ( !w ) return;
  const data = foundry.utils.mergeObject(w.toObject(), { name: `${w.name} (${it.name})`, system: { carry: it.system.carry, quantity: 1 }, flags: { [ID]: { wasItem: it.toObject() } } });
  delete data._id;
  await it.delete();
  return actor.createEmbeddedDocuments("Item", [data]);
}

/** A hazard set on a creature, or on each of several: fire that catches, at its own attack bonus or at one its maker lends it. */
export async function burn(actor, item, def, token) {
  // (One of its maker's own, a creature's toxin, before the world's and the packs': it is then its maker's attack.)
  const want = String(def.setsHazard ?? "").trim().toLowerCase(), own = token ? (actor.items.find(i => (i.type === "hazard") && (i !== item) && (i.name.trim().toLowerCase() === want)) ?? null) : null;
  const { hazardByName, hazardAttack } = await import("./hazards.mjs"), h = own ?? (token ? await hazardByName(def.setsHazard) : null);
  if ( !h ) return;
  const plain = { name: h.name, img: h.img, uuid: h.uuid, owner: own ? actor.uuid : "", ownerName: own ? actor.name : "", system: h.system.toObject() }, bonus = adds(actor, "hazard.attack", [h.name, item.name]);
  if ( bonus ) plain.system.attack = bonus;
  return hazardAttack(plain, { tokens: [token].flat() });
}

/** A mount's attack on each enemy it was ridden over this turn. */
async function trample(actor, item) {
  // (Its own, if it is the mount that has this.)
  const mount = mountOf(actor) ?? (game.actors.some(a => mountOf(a) === actor) ? actor : null), token = tokenOf(mount);
  if ( !token ) return ui.notifications.warn(D("notRiding", { name: actor.name }));
  const g = token.parent.grid.size, path = riddenPath(token), over = new Set(), size = { w: token.width * g, h: token.height * g };
  for ( let i = 1; i < path.length; i++ ) {
    const [p, q] = [path[i - 1], path[i]], n = Math.max(1, Math.ceil(Math.max(Math.abs(q.x - p.x), Math.abs(q.y - p.y)) / (g / 2)));
    for ( let k = 0; k <= n; k++ ) {
      const at = { x: p.x + ((q.x - p.x) * k / n), y: p.y + ((q.y - p.y) * k / n) };
      for ( const t of token.parent.tokens ) { const s = spaceOf(t); if ( t.actor && (t !== token) && (t.actor !== actor) && (t.disposition !== token.disposition) && !t.hidden && (at.x < s.x + s.w - 1) && (at.x + size.w > s.x + 1) && (at.y < s.y + s.h - 1) && (at.y + size.h > s.y + 1) ) over.add(t); }
    }
  }
  if ( !over.size ) return ui.notifications.info(D("nobody", { name: item.name }));
  const claw = (mount.itemTypes?.weapon ?? []).find(w => w.system.natural && w.system.damage), str = mount.system.abilities?.str?.mod ?? 0, { hazardAttack } = await import("./hazards.mjs");
  return hazardAttack(asHazard(item, { attack: mount.system.attack?.melee ?? 0, damage: `${claw?.system.damage || bareDamage(mount) || "1d4"} + ${str}` }), { tokens: [...over] });
}

/** A power one keeps going is kept going a round more, with a new check and none of its action, and cannot be after that. */
async function extend(actor, power) {
  const marker = actor.effects.find(e => e.flags?.[ID]?.maintains && (e.flags[ID].power === power));
  if ( !marker ) return ui.notifications.warn(D("notKept", { power }));
  const item = actor.items.get(marker.flags[ID].maintains), { usePower } = await import("./force.mjs");
  if ( item && (await usePower(actor, item, { maintain: true, free: true, last: true })) ) return post(actor, D("extended", { name: actor.name, power }));
}

/** The result of a power set against its owner comes to the band below the one it reached. */
async function lowerTier(actor, item, vars) {
  const m = game.messages.get(vars.message ?? "") ?? (await import("./powerdeeds.mjs")).powerAnswered(actor)?.message, ctx = m?.flags?.[ID]?.power?.ctx, power = ctx ? await fromUuid(ctx.item) : null, total = m?.flags?.[ID]?.roll?.total ?? 0;
  if ( !power ) return;
  const { oneStepLower } = await import("./mindfields.mjs"), at = (ctx.targets ?? []).find(t => game.scenes.get(t.scene)?.tokens.get(t.token)?.actor === actor);
  if ( !at || (oneStepLower(power.system, total) === total) ) return ui.notifications.info(D("noTiers"));
  return relay("lowerPower", { message: m.id, token: at.token, source: item.name });
}

/* -------------------------------------------- */

export function registerDeeds() {
  // Grown or shrunk: its token takes the space of its new size, and its old space after.
  const space = size => SAGA.vehicleSizes[size]?.space ?? 1;
  const resize = async effect => {
    const actor = effect.parent, step = effect.flags?.[ID]?.sizeStep;
    if ( !step || !game.users.activeGM?.isSelf || !(actor instanceof foundry.documents.Actor) ) return;
    const side = space(actor.system.size);
    for ( const t of actor.getActiveTokens(false, true) ) if ( (t.width !== side) && (t.width >= 1) ) await t.update({ width: side, height: side });
  };
  Hooks.on("createActiveEffect", resize);
  Hooks.on("deleteActiveEffect", resize);
  onRelay("redirectAttack", async ({ message, to, why, onlyIfHit, more = 0 }) => {
    const m = game.messages.get(message), r = m?.flags?.[ID]?.roll, them = await fromUuid(to), v = r?.verdict;
    if ( !v || !them ) return;
    const key = v.versus || "reflex", defense = (them.system.defenses?.[key]?.total ?? 10) + more, hit = (r.natural !== 1) && ((r.natural === 20) || (r.total >= defense)), name = tokenOf(them)?.name ?? them.name;
    const line = D((onlyIfHit && !hit) ? "notSent" : hit ? "sentHits" : "sentMisses", { name });
    const t = tokenOf(them), change = { [`flags.${ID}.roll.history`]: [...(r.history ?? []), { tag: why, line }] };
    if ( !onlyIfHit || hit ) Object.assign(change, { [`flags.${ID}.roll.verdict`]: { ...v, name, defense, target: them.uuid }, ...((m.flags[ID].damage && t) ? { [`flags.${ID}.damage.targets`]: [{ scene: t.parent.id, token: t.id }] } : {}) });
    return m.update(change);
  });
  onRelay("shareAttack", async ({ message, rows, line }) => { const m = game.messages.get(message), r = m?.flags?.[ID]?.roll; if ( r ) await m.update({ [`flags.${ID}.roll.area`]: rows, [`flags.${ID}.roll.history`]: [...(r.history ?? []), { tag: "", line }] }); });
  // Creatures of an area who have been given their share from its card: kept on the card, so that Apply to all leaves them out.
  onRelay("shareTaken", async ({ message, tokens }, user) => { const m = game.messages.get(message), had = m?.flags?.[ID]?.damage?.taken ?? [];
    const now = (tokens ?? []).filter(key => { const [scene, token] = String(key).split("."); return game.scenes.get(scene)?.tokens.get(token)?.actor?.testUserPermission(user, "OWNER"); });
    if ( m?.flags?.[ID]?.damage && now.length ) await m.update({ [`flags.${ID}.damage.taken`]: [...new Set([...had, ...now])] }); });
  onRelay("loseItem", async ({ item }) => (await fromUuid(item))?.delete());
  onRelay("dropItem", async ({ item }) => (await fromUuid(item))?.update({ "system.carry": "dropped" }));
  // A disarm come to its end: the weapon at its wielder's feet, or in the hand of whoever struck it away bare-handed.
  onRelay("disarm", async ({ message, item, how }, user) => {
    const m = game.messages.get(message), r = m?.flags?.[ID]?.roll, got = await fromUuid(item), by = fromUuidSync(r?.actor ?? "");
    if ( !got || r?.disarmed || (got.parent?.uuid !== r?.verdict?.target) || (got.system.carry !== "held") ) return false;
    if ( how === "take" ) {
      if ( !by?.testUserPermission(user, "OWNER") ) return false;
      const { handOver } = await import("./stacks.mjs"), made = await handOver(got, by, Infinity);
      if ( !made ) return false;
      await made.update({ "system.carry": "held", "system.hands": 1 });
    }
    else await got.update({ "system.carry": "dropped" });
    await m.update({ [`flags.${ID}.roll.disarmed`]: true });
    const them = fromUuidSync(r.verdict.target), cord = (how === "cord") ? (await import("./parts.mjs")).tetheredBy(got) : null;
    const text = cord ? game.i18n.format("SAGA.Part.hangs", { weapon: got.name, source: cord.name, name: by?.name ?? "" }) : D((how === "take") ? "disarmTaken" : "disarmed", { name: them.name, weapon: got.name, by: by?.name ?? "" });
    await foundry.documents.ChatMessage.implementation.create({ speaker: m.speaker, content: `<p>${esc(text)}</p>` });
    return true;
  });
  // The free attack a failed attempt gave has been made.
  onRelay("disarmAnswered", async ({ message }, user) => { const m = game.messages.get(message), them = fromUuidSync(m?.flags?.[ID]?.roll?.verdict?.target ?? ""); if ( them?.testUserPermission(user, "OWNER") ) await m.update({ [`flags.${ID}.roll.disarmed`]: true }); });
  // A disarm attempt: one that hit offers to knock the weapon away or, made unarmed, to take it; one that missed gives its target a free attack.
  Hooks.on("renderChatMessageHTML", (message, html) => {
    // (Rolled out of this viewer's sight, a blind roll: nothing is added that would tell of it.)
    if ( message.isContentVisible === false ) return;
    const r = message.flags?.[ID]?.roll;
    if ( !r?.when?.includes("disarm") || (r.verdict?.kind !== "attack") || !r.verdict.target || r.disarmed || html.querySelector("[data-saga-disarm]") ) return;
    const them = fromUuidSync(r.verdict.target), by = fromUuidSync(r.actor ?? "");
    if ( !them?.itemTypes ) return;
    const offers = standing(r).good ? (heldOf(them).length ? ["drop", ...((r.when.includes("unarmed") && by?.isOwner && heldOf(them).some(w => !partOf(w))) ? ["take"] : [])] : [])
      : (them.isOwner && strikesBack(r, by, them) && (turnKey(by) === (r.turn ?? ""))) ? ["strike"] : [];
    if ( !offers.length ) return;
    const words = { drop: ["disarm", { name: them.name }], take: ["disarmTake", { name: them.name }], strike: ["disarmFailed", { name: them.name, other: by?.name ?? "" }] };
    const box = document.createElement("div"); box.className = "saga-effect-card";
    box.innerHTML = offers.map(how => `<button type="button" data-saga-disarm="${how}">${esc(D(...words[how]))}</button>`).join("");
    (html.querySelector(".message-content") ?? html).append(box);
    for ( const button of box.querySelectorAll("button") ) button.addEventListener("click", async () => {
      const all = [...box.querySelectorAll("button")], how = button.dataset.sagaDisarm;
      for ( const b of all ) b.disabled = true;
      const done = (how === "strike") ? await strikeBack(message, by, them) : await disarmed(message, by, them, how);
      if ( !done ) for ( const b of all ) b.disabled = false;
    });
  });
  // A fight begun by surprise: everyone on the scene is in it, and only the one who began it is ready.
  onRelay("openFight", async ({ actor, scene }) => {
    const who = fromUuidSync(actor), place = game.scenes.get(scene) ?? canvas?.scene;
    if ( !who || !place || game.combats.some(c => c.started && (c.scene === place)) ) return;
    const combat = await foundry.documents.Combat.implementation.create({ scene: place.id });
    await combat.createEmbeddedDocuments("Combatant", place.tokens.filter(t => t.actor && !t.hidden && !t.actor.statuses.has("dead")).map(t => ({ tokenId: t.id, sceneId: place.id, actorId: t.actorId, hidden: t.hidden })));
    await combat.activate();
    await combat.beginWith(combat.combatants.filter(c => c.actor === who).map(c => c.id));
  });
}

/** Followers who stand beside a creature: those who may strike at it for their leader. */
export const followersBeside = (actor, other) => { const t = tokenOf(other); return t ? followersOf(actor).filter(f => { const m = tokenOf(f); return m && (m.parent === t.parent) && !f.system.helpless && (squaresApart(placeOf(m), placeOf(t), t.parent.grid.size) <= 1); }) : []; };
