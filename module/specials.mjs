/**
 * What single craft have beyond the common rules of vehicles, each from a field of the craft or of one of its weapon systems:
 *
 *   crewFeats               the feats and talents of the crew its statistics give it: they count at a seat nobody sits in
 *   burstOwn (weapon)       a burst the weapon fires by itself at close range, for whoever fires it
 *   zoneReach, zoneAttack,  a square its commander sets as a standard action; a shot at a single target there is better aimed
 *     zoneDice                and deals more
 *   boostSpeed, boostShield, what its pilot gives it as a swift action, one at a time (state.boost)
 *     boostDice
 *   ramDamage, ramTogether  what it deals ramming in place of a collision of its size, and more when several such ram one target in a round
 *   bores (weapon)          a hit on a ship alongside fastens the craft to it; then a grapple check dealt as damage past its shields
 *   drainsPower (weapon)    using it takes the craft's shields and other weapons until its pilot's next turn
 *   snares, onlyAgainst     an opposed grapple check on a hit; the one snared needs a Pilot check to move, or collides for twice the damage
 *   the rule "unreliable"   each step down the condition track something of the craft goes wrong (SAGA.unreliable), until it is repaired
 */
import { SAGA } from "./config.mjs";
import { collectModifiers, rollModifiers } from "./modifiers.mjs";
import { takeAction, spendAction, freshActions } from "./turn.mjs";
import { relay, onRelay } from "./relay.mjs";
import { fightOf } from "./standing.mjs";
import { paintBlock } from "./paint.mjs";
import { craftToken, craftEffect, putOn, change, spaceIn, apart, onSquares } from "./fleet.mjs";
import { vehicleView, crewNumbers, occupantOf, occupantsOf, systemsOf, isVehicle, crewCheck, collisionDamage } from "./vehicle.mjs";

const ID = "saga-edition";
const V = (key, data) => data ? game.i18n.format(`SAGA.Vehicle.${key}`, data) : game.i18n.localize(`SAGA.Vehicle.${key}`);
const escape = text => foundry.utils.escapeHTML(String(text ?? ""));
const signed = n => (n >= 0 ? `+${n}` : `${n}`);
const Msg = () => foundry.documents.ChatMessage.implementation;
const speakerOf = actor => Msg().getSpeaker({ actor });
const say = (vehicle, text, more = "", flags = {}) => Msg().create({ speaker: speakerOf(vehicle), content: `<p>${escape(text)}</p>${more}`, flags: { [ID]: flags } });
const at = t => ({ scene: t.parent.id, token: t.id });
const fight = vehicle => fightOf(vehicle) ?? (game.combat?.started ? game.combat : null);

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** The row of the table of things that go wrong for a d% result. */
export const unreliableRow = (roll, table = SAGA.unreliable.table) => table.find(row => roll <= row.to) ?? table.at(-1);

/** What a craft's own ramming figure comes to: its formula, with so many dice more of its first kind of die. */
export function ramFormula(formula, more = 0) {
  const die = /(\d+)d(\d+)/i.exec(formula ?? "");
  return (more > 0 && die) ? `${formula} + ${more}d${die[2]}` : String(formula ?? "");
}

/** Who rammed a target this round before this craft did: { earlier: how many, by: the list with this one added }. */
export function rammedWith(was, { combat, round, me }) {
  const same = was && (was.combat === combat) && (was.round === round), before = same ? (was.by ?? []).filter(id => id !== me) : [];
  return { earlier: before.length, flag: { combat, round, by: [...before, me] } };
}

/** What a weapon's own burst costs whoever fires it: null where it has none at that range. `trained`: the one firing has a burst of their own. */
export function ownBurst(w, band, trained = false) {
  const b = w?.burstOwn;
  if ( !(b?.bands > 0) || !w.autofire || (band >= b.bands) ) return null;
  return { attack: trained ? b.trained : b.attack, dice: b.dice };
}

/** Whether a burst the one firing has of their own adds no dice with this weapon at that range: beyond the reach of the weapon's own burst, where the weapon says so. */
export const burstPlain = (w, band) => !!w?.burstOwn?.farPlain && (w.burstOwn.bands > 0) && (band >= w.burstOwn.bands);

/** What such a burst's own cost on the attack is changed by with that weapon: what the weapon asks of one who has a burst, in place of what the burst costs. */
export const burstEases = (w, cost) => (w?.burstOwn?.farPlain && (cost < 0)) ? (w.burstOwn.trained ?? 0) - cost : 0;

/** What changing a craft's mode costs (set up to fire, or under way again): null where its statistics give no action for it. */
export const modeCost = s => (s?.firingMode && s.firingAction) ? { kind: s.firingAction, times: Math.max(1, s.firingTimes ?? 1) } : null;

/**
 * One press of the mode key: what is paid now, how many are paid with it, and whether the change is made. Actions that all fit in one turn are
 * paid together; those that do not (two full-round actions) are paid one a turn. `done`: how many were paid on earlier turns.
 */
export function modeStep(cost, done = 0) {
  if ( !cost ) return { pay: null, n: 0, changed: true };
  if ( (cost.kind === "fullRound") ? (cost.times <= 1) : spendAction(freshActions(), cost.kind, cost.times).ok ) return { pay: { ...cost }, n: cost.times, changed: true };
  const n = Math.min(cost.times - 1, Math.max(0, done)) + 1;
  return { pay: { kind: cost.kind, times: 1 }, n, changed: n >= cost.times };
}

/** Whether a turn's work on the mode was already done this round of this fight (for a seat nobody sits in: no character's actions say so). */
export const modeWorked = (work, fight) => !!work && !!fight && (work.fight === fight.id) && (work.round === fight.round);

/** What boring into a hull has come to: so much of a grapple check gets past the damage reduction, and the hull gives once the sum is over its threshold. */
export function boredSoFar(total, result, { dr = 0, threshold = 0 } = {}) {
  const dealt = Math.max(0, result - dr), sum = total + dealt;
  return { dealt, sum, through: sum > threshold };
}

/* -------------------------------------------- */
/*  The crew its statistics give it             */
/* -------------------------------------------- */

const known = new Map();
const keyOf = e => `${e.uuid}|${e.chosen ?? ""}`;

/** Read what the craft's own crew knows (once for each entry). */
export async function crewKnows(vehicle) {
  for ( const e of vehicle?.system?.crewFeats ?? [] ) {
    if ( !e.uuid || known.has(keyOf(e)) ) continue;
    let doc = null;
    try { doc = await fromUuid(e.uuid); } catch { doc = null; }
    const system = doc ? doc.toObject().system : null;
    // (What is chosen for it: a weapon group, or a kind of craft.)
    if ( system && e.chosen ) { system.weaponGroup = e.chosen; system.chosenVehicle = e.chosen; }
    known.set(keyOf(e), doc ? { name: doc.name, system } : null);
  }
}
const stock = vehicle => {
  const list = vehicle?.system?.crewFeats ?? [];
  if ( list.some(e => e.uuid && !known.has(keyOf(e))) ) crewKnows(vehicle).then(() => vehicle.sheet?.rendered && vehicle.sheet.render());
  return list.map(e => known.get(keyOf(e))).filter(Boolean);
};
/** Their modifiers, as a character's are kept: { totals, reminders }. */
export const crewLines = vehicle => { const items = stock(vehicle); return items.length ? collectModifiers(items) : { totals: {}, reminders: [] }; };
/** The rule keys they bring. */
export const crewRules = vehicle => stock(vehicle).flatMap(i => [...(i.system.rules ?? [])]);
/** The one of theirs that has a rule key (its chosen weapon group is on it). */
export const crewItem = (vehicle, rule) => stock(vehicle).find(i => [...(i.system.rules ?? [])].includes(rule)) ?? null;

/** Add to what the craft's own crew knows, by search among the feats and talents. */
export async function addCrewFeat(vehicle) {
  const list = [];
  for ( const name of ["feats", "talents"] ) {
    const pack = game.packs.get(`${ID}.${name}`), index = pack ? await pack.getIndex({ fields: ["img"] }) : [];
    for ( const e of index ) list.push({ id: e.uuid, name: e.name, img: e.img, words: game.i18n.localize(`TYPES.Item.${name === "feats" ? "feat" : "talent"}`) });
  }
  const { pickFrom } = await import("./picker.mjs"), got = await pickFrom(list, { title: `${V("crewFeats")}: ${vehicle.name}` });
  if ( !got ) return;
  // (One that asks for a weapon group or a kind of craft has the vehicle weapons' group, or this craft's kind.)
  const doc = await fromUuid(got.id), mods = doc?.toObject().system.modifiers ?? [];
  const chosen = mods.some(m => (m.vehicleKinds ?? []).includes("@chosen")) ? vehicle.system.kind : (mods.some(m => m.group === "@chosen") || [...(doc?.system.rules ?? [])].includes("tripleCrit")) ? "Heavy Weapons" : "";
  return vehicle.update({ "system.crewFeats": [...vehicle.system.toObject().crewFeats, { uuid: got.id, name: got.name, chosen }] });
}

/* -------------------------------------------- */
/*  A zone the commander sets                   */
/* -------------------------------------------- */

/** Whether a token stands in the craft's zone. */
export function inZone(vehicle, target) {
  const z = vehicle?.flags?.[ID]?.zone;
  return !!z && !!target?.parent && (z.scene === target.parent.id) && onSquares(spaceIn(target), [{ i: z.i, j: z.j }]);
}

async function drawZone(vehicle) {
  const z = vehicle.flags?.[ID]?.zone;
  for ( const scene of game.scenes ) { const old = scene.regions.filter(r => r.flags?.[ID]?.zone === vehicle.uuid).map(r => r.id); if ( old.length ) await scene.deleteEmbeddedDocuments("Region", old); }
  const scene = game.scenes.get(z?.scene);
  if ( !scene ) return;
  const g = scene.grid.size;
  await scene.createEmbeddedDocuments("Region", [{ name: `${vehicle.name}: ${V("zone.name")}`, color: "#66b8f0", visibility: CONST.REGION_VISIBILITY.ALWAYS,
    shapes: [{ type: "rectangle", x: z.i * g, y: z.j * g, width: g, height: g }], flags: { [ID]: { zone: vehicle.uuid } } }]);
}

/** The commander names the square: a standard action. */
export async function setFireZone(vehicle) {
  const s = vehicle.system, mine = craftToken(vehicle);
  if ( !mine || !canvas?.ready ) return ui.notifications.warn(V("refuse.noToken"));
  const squares = await paintBlock({ n: 1, hint: V("zone.paint", { n: s.zoneReach }) });
  if ( !squares?.length ) return;
  const sq = { i: Math.floor(squares[0].i), j: Math.floor(squares[0].j) }, away = apart(spaceIn(mine), { ...sq, w: 1, h: 1 });
  // (Farther than it reaches: a player is refused, the GM told and may go on.)
  if ( away > s.zoneReach ) { ui.notifications.warn(V("zone.tooFar", { away, n: s.zoneReach })); if ( !game.user.isGM ) return; }
  const captain = occupantOf(vehicle, "commander");
  if ( captain && !(await takeAction(captain, "standard", { what: `${V("act.fireZone")} (${vehicle.name})` })) ) return;
  await vehicle.setFlag(ID, "zone", { scene: mine.parent.id, ...sq });
  if ( game.user.isGM ) await drawZone(vehicle); else await relay("zoneRegion", { vehicle: vehicle.uuid });
  return say(vehicle, V("zone.set", { name: vehicle.name, attack: signed(s.zoneAttack), dice: s.zoneDice }));
}

/* -------------------------------------------- */
/*  The pilot's swift choice                    */
/* -------------------------------------------- */

/** One of what the craft can do best, picked by its pilot as a swift action. It holds until another is picked. */
export async function boostChoice(vehicle, crew) {
  const s = vehicle.system, now = s.state.boost;
  const kinds = [["speed", s.boostSpeed], ["shield", s.boostShield], ["dice", s.boostDice]].filter(([, n]) => n > 0);
  const got = await foundry.applications.api.DialogV2.wait({ window: { title: `${V("act.boost")}: ${vehicle.name}`, icon: "fa-solid fa-atom" }, classes: ["saga", "saga-roll-window"], rejectClose: false, content: "",
    buttons: kinds.map(([key, n]) => ({ action: key, label: V(`boost.${key}`, { n }), default: key === now, callback: () => key })) });
  if ( !got || (got === now) ) return;
  if ( crew?.actor && !(await takeAction(crew.actor, "swift", { what: `${V("act.boost")} (${vehicle.name})` })) ) return;
  await vehicle.update({ "system.state.boost": got });
  return say(vehicle, V("boost.did", { name: vehicle.name, what: V(`boost.${got}`, { n: s[`boost${got[0].toUpperCase()}${got.slice(1)}`] }) }));
}

/* -------------------------------------------- */
/*  Ramming with a figure of its own            */
/* -------------------------------------------- */

/** What a craft with a ramming figure deals to what it has rammed: { dice, bonus, times, lines }, or null where it has none. */
export async function ramOwn(vehicle, target, times = 1) {
  const s = vehicle.system;
  if ( !s.ramDamage?.trim() ) return null;
  const lines = [V("ram.own", { name: vehicle.name, formula: s.ramDamage })], c = fight(vehicle);
  let more = 0;
  if ( (s.ramTogether > 0) && c && isVehicle(target?.actor) ) {
    const r = rammedWith(target.actor.flags?.[ID]?.rammed, { combat: c.id, round: c.round, me: vehicle.uuid });
    // (Each of them deals the more: the first to strike had none yet, so its share comes with the second.)
    more = r.earlier ? s.ramTogether * ((r.earlier === 1) ? 2 : 1) : 0;
    if ( r.earlier ) lines.push(V((r.earlier === 1) ? "ram.togetherFirst" : "ram.together", { n: s.ramTogether, earlier: r.earlier }));
    await change(target.actor, { [`flags.${ID}.rammed`]: r.flag });
  }
  return { dice: ramFormula(s.ramDamage, more), bonus: 0, times, lines };
}

/* -------------------------------------------- */
/*  Boring into a hull; power taken             */
/* -------------------------------------------- */

/** Using this weapon takes all the craft has: no shields and no other weapon until its pilot's next turn. */
export async function drainPower(vehicle, weapon) {
  if ( !weapon.system.drainsPower ) return;
  const data = await craftEffect({ name: weapon.name, text: V("drain.text", { name: weapon.name }), lasts: "round", from: vehicle, more: { noFire: true, disables: { kind: "shields", item: "" }, drained: true } });
  await putOn(vehicle, data, { instead: "drained" });
}

/** A hit with a weapon that bores: the craft goes into its target's space and is fastened to its hull. */
export async function fasten(vehicle, weapon, target) {
  const mine = craftToken(vehicle);
  if ( mine && (mine.parent === target.parent) ) {
    const g = mine.parent.grid.size, x = target.x + Math.round((target.width - mine.width) / 2) * g, y = target.y + Math.round((target.height - mine.height) / 2) * g;
    await relay("pushToken", { uuid: mine.uuid, x, y });
  }
  await vehicle.setFlag(ID, "bored", { target: target.actor.uuid, total: 0, weapon: weapon.id });
  return say(vehicle, V("bore.fastened", { name: vehicle.name, target: target.name }));
}

/** Fastened already: a standard action, a grapple check, and its result as damage that the shields do not stop. */
export async function boreOn(vehicle, weapon, wv, target) {
  const b = vehicle.flags?.[ID]?.bored, them = target.actor, g = wv.gunner;
  if ( g.actor && !(await takeAction(g.actor, "standard", { what: `${weapon.name} (${vehicle.name})` })) ) return null;
  const roll = await new foundry.dice.Roll("1d20 + @bonus", { bonus: vehicleView(vehicle).grapple }).evaluate();
  const tv = vehicleView(them), r = boredSoFar(b.total ?? 0, roll.total, { dr: tv.dr ?? 0, threshold: tv.threshold ?? 0 });
  await vehicle.setFlag(ID, "bored", { total: r.sum });
  await drainPower(vehicle, weapon);
  const lines = [V("bore.dealt", { total: roll.total, name: target.name }), V("bore.soFar", { sum: r.sum, threshold: tv.threshold ?? 0 })];
  return roll.toMessage({ speaker: speakerOf(vehicle),
    flavor: `${escape(V("bore.check", { weapon: weapon.name, vehicle: vehicle.name }))}
      ${r.through ? `<p class="saga-banner">${escape(V("bore.through", { name: vehicle.name, target: target.name }))}</p>` : ""}
      <ul class="saga-roll-notes">${lines.map(l => `<li>${escape(l)}</li>`).join("")}</ul>
      <div class="saga-card-buttons"><button type="button" data-saga-apply-damage="full" data-who="targets">${escape(game.i18n.format("SAGA.Damage.applyTargets", { names: target.name }))}</button></div>`,
    flags: { [ID]: { damage: { total: roll.total, ignoreDR: false, ignoreShield: true, kind: "", types: [], area: [], actor: vehicle.uuid, when: [], targets: [at(target)] } } } });
}

/** Whether the craft is fastened to this target. */
export const boredInto = (vehicle, target) => !!target?.actor && (vehicle.flags?.[ID]?.bored?.target === target.actor.uuid);

/** Let go of the hull (the GM's or the pilot's key on the card is not needed: moving away does it). */
export const unfasten = vehicle => vehicle.flags?.[ID]?.bored ? vehicle.unsetFlag(ID, "bored") : null;

/* -------------------------------------------- */
/*  A weapon that snares                        */
/* -------------------------------------------- */

/** Whether a weapon may be used on this target at all (the kinds of craft it is for). */
export const mayAim = (w, target) => !(w.onlyAgainst?.size) || (isVehicle(target?.actor) && SAGA.craftKinds(target.actor).some(k => w.onlyAgainst.has(k)));

/** After a hit: the two grapple against each other. Won, the target is snared: it needs a Pilot check against that result to move. */
export async function snare(vehicle, weapon, target) {
  const them = target.actor;
  if ( !isVehicle(them) ) return;
  const a = await new foundry.dice.Roll("1d20 + @bonus", { bonus: vehicleView(vehicle).grapple }).evaluate();
  const b = await new foundry.dice.Roll("1d20 + @bonus", { bonus: vehicleView(them).grapple }).evaluate();
  const won = a.total > b.total;
  await a.toMessage({ speaker: speakerOf(vehicle), flavor: `${escape(V("snare.check", { weapon: weapon.name, target: target.name }))}<ul class="saga-roll-notes"><li>${escape(V("tractor.theirs", { name: target.name, total: b.total }))}</li><li>${escape(V(won ? "snare.won" : "snare.lost", { name: target.name, dc: a.total }))}</li></ul>` });
  if ( won ) await putOn(them, await craftEffect({ name: weapon.name, text: V("snare.text", { dc: a.total, by: vehicle.name }), lasts: "manual", from: vehicle, more: { snared: { dc: a.total, by: vehicle.uuid } } }), { instead: "snared" });
}

/**
 * A snared craft is about to move: its Pilot check against what snared it. Failed, it does not move: it collides, for twice the damage of its size.
 * @returns {Promise<boolean>}  true: it may move
 */
export async function breakSnare(vehicle, crew, view = vehicleView(vehicle)) {
  const held = [...vehicle.effects].find(e => e.active && e.flags?.[ID]?.snared);
  if ( !held ) return true;
  const r = await crewCheck(vehicle, crew, { skill: "pilot", role: "pilot", extra: crew.handling, dc: held.flags[ID].snared.dc, title: V("snare.pilot", { what: held.name }) });
  if ( !r ) return false;
  if ( r.pass ) return true;
  const s = vehicle.system, c = collisionDamage(s.size, view.str, {});
  const roll = await new foundry.dice.Roll(`(${c.dice} + @bonus) * @times`, { ...c, times: (c.times ?? 1) * SAGA.vehicleRules.snare.collision }).evaluate();
  await roll.toMessage({ speaker: speakerOf(vehicle), flavor: `${escape(V("snare.falls", { name: vehicle.name, what: held.name }))}
    <div class="saga-card-buttons"><button type="button" data-saga-vehicle-self="${roll.total}">${escape(V("applySelf", { name: vehicle.name }))}</button></div>`,
    flags: { [ID]: { damage: { total: roll.total, ignoreDR: false, kind: "", types: ["bludgeoning"], area: [], actor: vehicle.uuid, when: [], targets: [] }, vehicleSelf: vehicle.uuid } } });
  return false;
}

/* -------------------------------------------- */
/*  An unreliable craft                         */
/* -------------------------------------------- */

const U = (key, data) => V(`unreliable.${key}`, data);
const blocks = (vehicle, key) => [...(vehicle?.effects ?? [])].some(e => e.active && e.flags?.[ID]?.[key]);
/** The craft cannot restore its shields; cannot go all out or make an attack run; what its hyperdrive's class is multiplied by. */
export const noRestore = vehicle => blocks(vehicle, "noRestore");
export const noSprint = vehicle => blocks(vehicle, "noSprint");
export const hyperTimes = vehicle => Math.max(1, ...[...(vehicle?.effects ?? [])].filter(e => e.active).map(e => e.flags?.[ID]?.hyperTimes ?? 1));
export const shieldShare = vehicle => blocks(vehicle, "halfShieldMax") ? 2 : 1;

/** Something goes wrong aboard: the roll on the table, what it does put on the craft, and a card with the repair. */
export async function goesWrong(vehicle, { severe = false, again = false } = {}) {
  const rule = SAGA.unreliable, roll = await new foundry.dice.Roll(severe ? rule.severe : "1d100").evaluate(), row = unreliableRow(roll.total), grade = rule.grades[row.grade];
  const name = `${U(`kind.${row.kind}`)}: ${U(`grade.${row.grade}`)}`, out = [];
  const all = systemsOf(vehicle).filter(i => !i.flags?.[ID]?.out && (i.system.category !== "tactic"));
  const weapons = all.filter(i => i.system.category === "weapon");
  if ( row.does === "weapon" && weapons.length ) out.push(weapons[Math.floor(Math.random() * weapons.length)]);
  if ( row.does === "weapons" ) out.push(...weapons);
  if ( row.does === "system" ) {
    // (A system the ship can do without, the commander's choice: whoever holds the card for them picks.)
    const spare = all.filter(i => !["weapon", "shield", "hyperdrive", "engine"].includes(i.system.category));
    const got = (spare.length > 1) ? await foundry.applications.api.DialogV2.wait({ window: { title: `${name}: ${vehicle.name}`, icon: "fa-solid fa-plug-circle-xmark" }, classes: ["saga", "saga-roll-window"], rejectClose: false, content: `<p>${escape(U("pick"))}</p>`,
      buttons: spare.map((i, n) => ({ action: `s${n}`, label: i.name, callback: () => i })) }) : spare[0];
    if ( got ) out.push(got);
  }
  for ( const i of out ) await i.setFlag(ID, "out", { until: "repair" });
  const more = { unreliable: { kind: row.kind, grade: row.grade, dc: grade.dc, out: out.map(i => i.id) }, ...(row.flags ?? {}) };
  const text = U(`text.${row.text}`, { n: Math.abs(row.value ?? 0), what: out.map(i => i.name).join(", ") || U("nothing") });
  const data = await craftEffect({ name, text, lasts: "manual", modifiers: row.modifiers ?? [], more });
  const [effect] = (vehicle.isOwner ? await vehicle.createEmbeddedDocuments("ActiveEffect", [data]) : null) ?? [];
  await roll.toMessage({ speaker: speakerOf(vehicle), flavor: `${escape(U(again ? "cardAgain" : "card", { name: vehicle.name }))}
    <p class="saga-banner">${escape(name)}</p><ul class="saga-roll-notes"><li>${escape(text)}</li><li>${escape(U("repair", { dc: grade.dc, time: U(`time.${row.grade}`) }))}</li></ul>
    <div class="saga-card-buttons"><button type="button" data-saga-unreliable="repair">${escape(U("repairKey", { dc: grade.dc }))}</button>${again ? "" : `<button type="button" data-saga-unreliable="again">${escape(U("againKey"))}</button>`}</div>`,
    flags: { [ID]: { unreliable: { vehicle: vehicle.uuid, effect: effect?.id ?? "", dc: grade.dc } } } });
  return row;
}

/** What went wrong is put right: its effect off, and what it put out working again. */
async function putRight(vehicle, effectId) {
  const e = vehicle.effects.get(effectId), u = e?.flags?.[ID]?.unreliable;
  if ( !e ) return false;
  for ( const id of u?.out ?? [] ) { const i = vehicle.items.get(id); if ( i?.flags?.[ID]?.out?.until === "repair" ) await i.unsetFlag(ID, "out"); }
  await e.delete();
  return true;
}

async function answerUnreliable(message, key) {
  const f = message.flags?.[ID]?.unreliable, vehicle = f ? await fromUuid(f.vehicle) : null;
  if ( !vehicle ) return;
  if ( !vehicle.isOwner ) return ui.notifications.warn(V("notYours", { name: vehicle.name }));
  if ( !vehicle.effects.has(f.effect) ) return ui.notifications.info(U("gone"));
  if ( key === "repair" ) {
    const fixer = occupantOf(vehicle, "engineer") ?? game.user.character ?? null, crew = crewNumbers(vehicle, fixer);
    const r = await crewCheck(vehicle, crew, { skill: "mechanics", dc: f.dc, title: `${U("repairTitle")}: ${vehicle.effects.get(f.effect).name}`, role: "engineer" });
    if ( !r?.pass ) return;
    const name = vehicle.effects.get(f.effect)?.name ?? "";
    if ( await putRight(vehicle, f.effect) ) return say(vehicle, U("repaired", { name: vehicle.name, what: name }));
  }
  if ( key === "again" ) {
    // A Force Point for another roll, which stands whatever it is.
    // (Whoever of those aboard, or the user's own character, has one and is this user's to spend for: asked where there are several.)
    const able = [...new Set([game.user.character, ...occupantsOf(vehicle)])].filter(a => a?.isOwner && ((a.system?.forcePoints?.value ?? 0) > 0));
    const payer = (able.length > 1) ? await foundry.applications.api.DialogV2.wait({ window: { title: U("againKey"), icon: "fa-solid fa-star" }, classes: ["saga", "saga-roll-window"], rejectClose: false, content: "",
      buttons: able.map((a, n) => ({ action: `a${n}`, label: a.name, callback: () => a })) }) : able[0];
    if ( !payer ) return (able.length > 1) ? null : ui.notifications.warn(U("noForcePoint"));
    const have = payer.system.forcePoints.value;
    await payer.update({ "system.forcePoints.value": have - 1 }, { sagaSpent: true });
    await putRight(vehicle, f.effect);
    await say(vehicle, U("rerolled", { name: payer.name }));
    return goesWrong(vehicle, { severe: vehicle.system.condition >= SAGA.unreliable.severeFrom, again: true });
  }
}

/* -------------------------------------------- */

export function registerSpecials() {
  onRelay("zoneRegion", async ({ vehicle }) => { const v = await fromUuid(vehicle); if ( v ) await drawZone(v); });
  // Each step down its condition track, an unreliable craft has something go wrong.
  Hooks.on("preUpdateActor", (actor, changes, options) => { if ( isVehicle(actor) && ("condition" in (changes.system ?? {})) ) options.sagaWasStep = actor.system.condition; });
  Hooks.on("updateActor", async (actor, changed, options) => {
    if ( !game.users.activeGM?.isSelf || !isVehicle(actor) || !("condition" in (changed.system ?? {})) ) return;
    const { hasRule } = await import("./templates.mjs");
    if ( !hasRule(actor, "unreliable") ) return;
    const was = options.sagaWasStep ?? 0, now = actor.system.condition;
    for ( let i = was; i < now; i++ ) await goesWrong(actor, { severe: now >= SAGA.unreliable.severeFrom });
  });
  // A craft fastened to a hull lets go as it moves away by itself.
  Hooks.on("updateToken", (token, changed, options) => {
    if ( !game.users.activeGM?.isSelf || options.sagaPushed || !(("x" in changed) || ("y" in changed)) ) return;
    if ( isVehicle(token.actor) && token.actor.flags?.[ID]?.bored ) unfasten(token.actor);
  });
  Hooks.on("renderChatMessageHTML", (message, html) => {
    if ( !message.flags?.[ID]?.unreliable ) return;
    for ( const b of html.querySelectorAll("[data-saga-unreliable]") ) b.addEventListener("click", () => answerUnreliable(message, b.dataset.sagaUnreliable));
  });
}
