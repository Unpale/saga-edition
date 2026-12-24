/**
 * Battalions: mass combat.
 *
 *     A battalion is a vehicle whose `unit` fields are filled in: hundreds of one kind of creature ("troops"), or four of one
 *     vehicle ("vehicles"). Heroes join it as they board a craft, and lead it from its stations. A vehicle unit keeps the
 *     stations and the rules of its vehicle; troops have the five of a battalion (Commander, First Officer, Attack Leader,
 *     Communications Officer, Medic), and what each can order is SAGA.unitActions.
 *
 *     The fight is at starship scale: a square holds two battalions on the ground and two in the air, and distances go by
 *     square, 0 being the same one. Both kinds take half damage from anything but an area attack, and have three attrition
 *     numbers: falling below one is a persistent step down the condition track. At 0 hit points a battalion breaks up.
 *
 *     What was ordered and for how long is the flag `orders`: { march, charge, defend, balked, done }. Help and suppression
 *     wait on whoever they were given to, in the flag `helped`: [{ value, on, by }] (on: only against that one; by: over when
 *     the giver's next turn begins).
 *
 * The pure parts touch nothing of Foundry and can be tested on their own.
 */
import { SAGA } from "./config.mjs";
import { takeAction, turnOf, giveExtra } from "./turn.mjs";
import { relay, onRelay } from "./relay.mjs";
import { areaOutcome } from "./area.mjs";
import { change, craftToken, craftTotals, spaceIn } from "./fleet.mjs";

const ID = "saga-edition";
const U = (key, data) => data ? game.i18n.format(`SAGA.Unit.${key}`, data) : game.i18n.localize(`SAGA.Unit.${key}`);
const V = (key, data) => data ? game.i18n.format(`SAGA.Vehicle.${key}`, data) : game.i18n.localize(`SAGA.Vehicle.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const signed = n => (n >= 0 ? `+${n}` : `${n}`);
const lookup = uuid => { try { return uuid ? fromUuidSync(uuid) : null; } catch { return null; } };
const Msg = () => foundry.documents.ChatMessage.implementation;
const speakerOf = actor => Msg().getSpeaker({ actor });
const say = (actor, text, more = "", flags = {}) => Msg().create({ speaker: speakerOf(actor), content: `<p>${esc(text)}</p>${more}`, flags: { [ID]: flags } });
const swap = data => new foundry.data.operators.ForcedReplacement(data);
const dropped = () => new foundry.data.operators.ForcedDeletion();
const mod = score => Math.floor(((score ?? 10) - 10) / 2);

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** The three numbers a battalion's hit points wear past: a quarter of the whole taken off three times. */
export const attrition = max => { const q = Math.floor(max / 4); return [max - q, max - (2 * q), max - (3 * q)]; };

/** How many of them these hit points are below. */
export const marksBelow = (hp, max) => attrition(max).filter(n => hp < n).length;

/** How far a medic can bring it back: the next attrition number up, or all of it. */
export const healTo = (hp, max) => Math.min(max, ...attrition(max).filter(n => n > hp));

/** Hit points and challenge level of a battalion made of this. */
export const unitHp = (hp, strength) => hp * (SAGA.unit.hpTimes[strength] ?? SAGA.unit.hpTimes.standard);
export const unitCl = (cl, strength, qualities = 0) => Math.max(0, cl + SAGA.unit.cl + ((strength === "advantaged") ? qualities : (strength === "disadvantaged") ? SAGA.unit.weakCl : 0));

/** Speed at starship scale for what is only given one at character scale. */
export const marchSpeed = squares => SAGA.unit.speeds.find(row => squares <= row.upTo)?.speed ?? 1;

/** Squares between two spaces, by the whole squares they stand in: 0 is the same one. */
export function squaresBetween(a, b) {
  const span = (at, size) => [Math.floor(at + 1e-6), Math.max(Math.floor(at + 1e-6), Math.ceil(at + size - 1e-6) - 1)];
  const gap = ([a0, a1], [b0, b1]) => Math.max(0, b0 - a1, a0 - b1);
  return Math.max(gap(span(a.i, a.w), span(b.i, b.w)), gap(span(a.j, a.h), span(b.j, b.h)));
}

/** What a blow leaves: the steps its attrition brings on top of the blow's own. */
export function wornBy({ hp, max, lost, condition, bottom }) {
  if ( hp <= 0 ) return { lost: 3, condition: bottom, more: 0 };
  const now = Math.max(lost, marksBelow(hp, max)), more = now - lost;
  return { lost: now, condition: Math.min(bottom, condition + more), more };
}

/** Two battalions made one: hit points added up, as many as it can have. */
export const joinedHp = (a, b, max, full = false) => full ? max : Math.min(max, Math.max(0, a) + Math.max(0, b));

/** The help and hindrance that waits on an attack: what it comes to against one, and what is left waiting. */
export function waiting(list, target) {
  const counts = (list ?? []).filter(x => !x.on || (x.on === target));
  return { value: counts.reduce((sum, x) => sum + x.value, 0), left: (list ?? []).filter(x => !counts.includes(x)) };
}

/* -------------------------------------------- */
/*  What a battalion is                         */
/* -------------------------------------------- */

export const isUnit = actor => (actor?.type === "vehicle") && !!actor.system.unit?.kind;
export const isTroops = actor => (actor?.type === "vehicle") && (actor.system.unit?.kind === "troops");
const has = (unit, quality) => (unit.system.unit.strength === "advantaged") && unit.system.unit.qualities.has(quality);
const ordersOf = unit => unit.flags?.[ID]?.orders ?? {};
const setOrders = (unit, orders) => change(unit, { [`flags.${ID}.orders`]: swap(orders) });
const bottom = () => SAGA.conditionTrack.length - 1;
export const fliesOver = actor => isTroops(actor) ? actor.system.unit.flies : SAGA.craftIs(actor, "flies");
/** Who leads the whole of it: the Commander of troops, the pilot of a unit of craft. */
const chiefRole = unit => isTroops(unit) ? "commander" : "pilot";
const seated = (unit, role) => lookup(unit.system.stations.find(st => st.role === role)?.actor);

/** Who gives the orders of a role: whoever has it, the battalion's own officer (null), or the Commander where nobody does. */
export function leaderFor(unit, role) {
  const own = seated(unit, role);
  if ( own || (role === "commander") || (has(unit, "dedicatedOfficer") && (unit.system.unit.officer === role)) ) return own;
  return seated(unit, "commander");
}

/** The numbers of the battalion's own people. */
function numbers(unit) {
  const u = unit.system.unit, totals = craftTotals(unit), penalty = SAGA.conditionTrack[unit.system.condition]?.penalty ?? 0;
  const more = penalty + (has(unit, "superiorTraining") ? SAGA.unit.trained : 0) + (totals["skill.all"] ?? 0);
  const skill = key => (u[key] ?? 0) + more + (totals[`skill.${key}`] ?? 0);
  return { penalty, totals, skill, trained: key => (key === "knowledgeTactics") && u.tacticsTrained };
}

/** The Initiative modifier: Tactics may stand in, where the battalion or its Commander is trained in it. */
function initiativeOf(unit, n = numbers(unit)) {
  const chief = seated(unit, "commander"), k = chief?.system?.skills?.knowledgeTactics;
  return Math.max(n.skill("initiative"), n.trained("knowledgeTactics") ? n.skill("knowledgeTactics") : -Infinity, k?.trained ? k.total : -Infinity);
}

/** What vehicleView is for a craft, for troops. */
export function troopView(unit) {
  const s = unit.system, u = s.unit, n = numbers(unit), o = ordersOf(unit), t = n.totals, all = t["defense.all"] ?? 0, open = !!o.march;
  const dodge = (o.defend ? SAGA.unit.defend : 0) + (o.charge ? SAGA.unit.chargeReflex : 0) + (has(unit, "superiorFormation") ? SAGA.unit.formation : 0);
  const more = n.penalty + all + dodge + (t["defense.reflex"] ?? 0), fortitude = u.fortitude + n.penalty + all + (t["defense.fortitude"] ?? 0);
  const initiative = initiativeOf(unit, n), systems = unit.itemTypes?.vehicleSystem ?? [], gen = systems.find(i => i.system.active && (i.system.shieldRating > 0)) ?? null;
  const disabled = (s.condition >= bottom()) || u.disbanded;
  return {
    troops: true, reflex: (open ? u.flatFooted : u.reflex) + more, flatFooted: u.flatFooted + more, dexBonus: open ? 0 : Math.max(0, u.reflex - u.flatFooted), usesLevel: false,
    fortitude, will: u.will + n.penalty + all + (t["defense.will"] ?? 0), threshold: fortitude + SAGA.unit.threshold + (t.threshold ?? 0), still: disabled, disabled,
    str: mod(s.abilities.str.value), dex: mod(s.abilities.dex.value), int: mod(s.abilities.int.value), armor: 0, legend: 0, held: false, holder: null, group: [], mods: t, dr: s.damageReduction,
    pilot: { actor: null, name: unit.name, generic: true, level: 0, bab: u.bab, condition: n.penalty, misc: 0, initiative, pilot: 0, handling: 0, skill: n.skill, trained: n.trained, has: () => false, proficient: () => true, vehicleReflex: 0 },
    shield: (gen && (gen.system.shieldCurrent > 0)) ? { item: gen.id, name: gen.name, own: gen.system.shieldCurrent, rating: gen.system.shieldCurrent, angled: "", against: [] } : null,
    shieldInfo: gen ? { item: gen.id, up: true, current: gen.system.shieldCurrent, max: gen.system.shieldRating } : null,
    speed: disabled ? 0 : Math.max(Math.min(1, s.speed.starship), s.speed.starship + (t.speedStarship ?? 0)), grapple: u.grapple + n.penalty, hyperdrive: null, starship: true, size: SAGA.vehicleSizes.colossal,
    initiative, perception: n.skill("perception"), skills: n.skill
  };
}

/** Why it cannot attack now: "" if it can. */
function heldFire(unit, { charging = false } = {}) {
  const o = ordersOf(unit);
  if ( unit.system.unit.disbanded ) return "disbanded";
  if ( unit.system.condition >= bottom() ) return "broken";
  return o.balked ? "balked" : o.march ? "march" : (o.charge && !charging) ? "charge" : o.defend ? "defend" : "";
}

/** What weaponView is for a craft, for the weapons of troops. */
export function troopWeapon(unit, weapon, view = troopView(unit)) {
  const w = weapon.system, all = (view.mods["attack.all"] ?? 0) + (view.mods[w.range === "troopMelee" ? "attack.melee" : "attack.ranged"] ?? 0);
  const parts = [["weapon", w.attackBonus], ["misc", all], ["condition", view.pilot.condition]].filter(([, n]) => n);
  const blocked = weapon.flags?.[ID]?.out ? "out" : heldFire(unit) ? `unit.${heldFire(unit)}` : "";
  const bonus = w.damageBonus + (view.mods["damage.all"] ?? 0) + (view.mods[w.range === "troopMelee" ? "damage.melee" : "damage.ranged"] ?? 0);
  const dice = (has(unit, "superiorWeapons") && !weapon.flags?.[ID]?.contingent) ? String(w.damage).replace(/(\d+)d/, (m, k) => `${Number(k) + 1}d`) : w.damage;
  return { id: weapon.id, name: weapon.name, img: weapon.img, station: unit.system.stations.find(st => st.role === "attackLeader") ?? null, gunner: view.pilot, pilotWeapon: false,
    attack: { total: parts.reduce((sum, [, n]) => sum + n, 0), parts }, blocked, counted: false, bonus, proficient: true, several: 1, shots: null, guns: 1, ranges: SAGA.vehicleRanges[w.range]?.starship ?? null,
    contingent: !!weapon.flags?.[ID]?.contingent, damageText: `${dice || "–"}${bonus ? ` ${signed(bonus)}` : ""}${w.multiplier > 1 ? ` ×${w.multiplier}` : ""}` };
}

/** Who sits in a station of troops, and what may be ordered from it. `own`: for the sheet of whoever sits there. */
export function troopStation(unit, station, view = troopView(unit), { own = false } = {}) {
  const actor = lookup(station.actor), o = ordersOf(unit), role = station.role, officer = has(unit, "dedicatedOfficer") && (unit.system.unit.officer === role);
  // On their own sheet the Commander also has the orders of every role nobody fills.
  const roles = (own && (role === "commander")) ? SAGA.unitRoles.filter(r => (r === role) || ((r !== "firstOfficer") && !seated(unit, r) && (leaderFor(unit, r) === actor))) : [role];
  const on = { hardMarch: !!o.march, charge: !!o.charge, defend: !!o.defend };
  const actions = roles.flatMap(r => SAGA.unitActions[r]).filter(a => (a.id !== "reform") || nearlyGone(unit).length).map(a => ({ ...a, label: U(`act.${a.id}`), tip: U(`actTip.${a.id}`, { n: view.speed * marchTimes(unit) }), on: !!on[a.id], cost: a.kind,
    costLabel: ["reaction", "free"].includes(a.kind) ? game.i18n.localize(`SAGA.Vehicle.cost.${a.kind}`) : `${a.times ? `${a.times} × ` : ""}${game.i18n.localize(`SAGA.Action.${a.kind}`)}` }));
  const weapons = !roles.includes("attackLeader") ? [] : (unit.itemTypes?.vehicleSystem ?? []).filter(i => i.system.category === "weapon").map(i => { const w = troopWeapon(unit, i, view);
    return { ...w, attackText: signed(w.attack.total), blockedText: w.blocked ? (w.blocked.startsWith("unit.") ? U(`blocked.${w.blocked.slice(5)}`) : game.i18n.localize(`SAGA.Vehicle.blocked.${w.blocked}`)) : "", ammo: "", battery: 0, unskilled: false, severalText: w.contingent ? U("contingentShort") : "" }; });
  const chief = seated(unit, "commander");
  const standIn = actor ? "" : officer ? U("ownOfficer") : (chief && (role !== "commander")) ? U("commanderFills", { name: chief.name }) : U("ownPeople");
  return { id: station.id, role, roleLabel: V(`roles.${role}`), label: "", name: V(`roles.${role}`), occupant: actor ? { name: actor.name, img: actor.img, uuid: actor.uuid } : null, genericName: standIn, crew: view.pilot,
    cover: "total", coverStored: "", coverLabel: game.i18n.localize("SAGA.Vehicle.covers.total"), summary: "", actions, weapons, maneuvers: [], vehicle: unit.uuid, vehicleName: unit.name };
}

const marchTimes = unit => has(unit, "mobileUnit") ? SAGA.unit.mobile : SAGA.unit.march;

/** What a craft's fire is worth against, and from, battalions: distance goes by square. */
export const unitDistance = (a, b) => squaresBetween(spaceIn(a), spaceIn(b));

/** The craft and battalions that share a square with this one, on the ground or in the air as it is. */
export function sameSquare(token, { also = () => true } = {}) {
  const up = !!fliesOver(token.actor);
  return token.parent.tokens.filter(t => (t.actor?.type === "vehicle") && !t.hidden && !t.actor.system.unit?.disbanded && (!!fliesOver(t.actor) === up) && (unitDistance(token, t) === 0) && also(t));
}

const near = (unit, { ally = null, within = 1, gone = false } = {}) => { const mine = craftToken(unit); if ( !mine ) return [];
  return mine.parent.tokens.filter(t => (t !== mine) && (t.actor?.type === "vehicle") && !t.hidden && (!!t.actor.system.unit?.disbanded === gone) && ((ally === null) || ((t.disposition === mine.disposition) === ally)) && (unitDistance(mine, t) <= within)); };
/** Friends beside it that have broken up and could be taken in. */
const nearlyGone = unit => isUnit(unit) && !unit.system.unit.disbanded ? near(unit, { ally: true, gone: true }).filter(t => isTroops(t.actor) === isTroops(unit)) : [];

/* -------------------------------------------- */
/*  Orders                                      */
/* -------------------------------------------- */

const choose = async (title, list) => {
  if ( list.length < 2 ) return list[0]?.value ?? null;
  const n = await foundry.applications.api.DialogV2.prompt({ window: { title, icon: "fa-solid fa-chess-knight" }, classes: ["saga", "saga-attack", "saga-roll-window"], rejectClose: false,
    content: `<div class="saga-roll-dialog"><div class="chips set">${list.map((x, i) => `<label class="saga-chip"><input type="radio" name="pick" value="${i}"${i ? "" : " checked"}><span>${esc(x.label)}${x.small ? `<small>${esc(x.small)}</small>` : ""}</span></label>`).join("")}</div></div>`,
    ok: { label: U("choose"), callback: (event, button) => Number(button.form.elements.pick.value) } });
  return Number.isInteger(n) ? list[n].value : null;
};

/** What cannot be done by the rules: a player is stopped, the GM is told and goes on. */
const against = text => { ui.notifications.warn(text); return !game.user.isGM; };

/** A skill check for an order, by whoever gives it. */
async function orderCheck(unit, who, skill, dc, title) {
  const V = await import("./vehicle.mjs"), n = V.crewNumbers(unit, who);
  return V.crewCheck(unit, who ? n : { ...n, actor: null, name: unit.name }, { skill, dc, title });
}

/** Leave help (or trouble) on another's next attack. */
const leaveAid = async (actor, entry) => change(actor, { [`flags.${ID}.helped`]: [...(actor.flags?.[ID]?.helped ?? []), entry] });

/**
 * One of the orders of a battalion of troops.
 * @param {string} act   an id of SAGA.unitActions, or "fire" with a weapon
 */
export async function unitAct(unit, station, act, { weapon = null } = {}) {
  if ( act === "fire" ) return orderAttack(unit, unit.items.get(weapon));
  const commands = SAGA.unitActions.commander.some(a => a.id === act), role = commands ? ((station?.role === "firstOfficer") ? "firstOfficer" : "commander") : SAGA.unitRoles.find(r => SAGA.unitActions[r].some(a => a.id === act));
  const def = SAGA.unitActions[role]?.find(a => a.id === act), who = isTroops(unit) ? leaderFor(unit, role) : seated(unit, "pilot"), o = ordersOf(unit), view = isTroops(unit) ? troopView(unit) : { speed: 0 }, label = U(`act.${act}`);
  if ( !def ) return;
  if ( act === "initiative" ) return rollInitiative(unit, view);
  const gone = heldFire(unit);
  if ( unit.system.unit.disbanded || ((gone === "broken") && (act !== "disband")) ) return ui.notifications.warn(U(`blocked.${gone}`));
  if ( (gone === "balked") && against(U("blocked.balked")) ) return;
  // Switching one of these off again costs nothing: it was a slip.
  const undo = { hardMarch: "march", charge: "charge", defend: "defend" }[act];
  if ( undo && o[undo] ) { const left = { ...o }; delete left[undo]; return setOrders(unit, left); }
  // The First Officer does what the Commander has left undone.
  if ( (role === "firstOfficer") && (o.done ?? []).includes(act) && against(U("commanderDid", { what: label })) ) return;
  if ( ["aidFire", "suppress"].includes(act) ) return orderAttack(unit, null, { instead: act });
  const extra = {};
  if ( act === "aidTactics" ) {
    extra.on = await choose(label, near(unit, { ally: true }).map(t => ({ label: t.name, value: t })));
    if ( !extra.on ) return ui.notifications.warn(U("nobodyBeside"));
  }
  if ( act === "tactics" ) {
    const others = SAGA.unitRoles.filter(r => r !== "commander").map(r => ({ role: r, actor: seated(unit, r) })).filter(x => x.actor && (x.actor !== who));
    if ( has(unit, "dedicatedOfficer") ) others.push({ role: unit.system.unit.officer, actor: null });
    const list = others.filter((x, i) => others.findIndex(y => y.actor === x.actor) === i);
    if ( !list.length ) return ui.notifications.warn(U("nobodyElse"));
    extra.to = await choose(label, list.map(x => ({ label: x.actor?.name ?? U("ownOfficer"), small: V(`roles.${x.role}`), value: x })));
    if ( !extra.to ) return;
  }
  if ( act === "reform" ) return takeIn(unit, await choose(label, nearlyGone(unit).map(t => ({ label: t.name, value: t }))));
  if ( act === "disband" ) {
    if ( !(await foundry.applications.api.DialogV2.confirm({ window: { title: label }, classes: ["saga", "saga-attack", "saga-roll-window"], content: `<p>${esc(U("disbandAsk", { name: unit.name }))}</p>`, rejectClose: false })) ) return;
  }
  if ( who && (def.kind !== "free") && (def.kind !== "reaction") && !(await takeAction(who, def.kind, { times: def.times ?? 1, what: `${label} (${unit.name})`, charge: act === "charge" })) ) return;
  if ( commands && (role === "commander") && game.combat?.started ) await setOrders(unit, { ...o, done: [...new Set([...(o.done ?? []), act])] });
  const now = ordersOf(unit);
  switch ( act ) {
    case "move": return say(unit, U("did.move", { name: unit.name, n: view.speed }));
    case "hardMarch": await setOrders(unit, { ...now, march: "ordered" }); return say(unit, U("did.hardMarch", { name: unit.name, n: view.speed * marchTimes(unit) }));
    case "charge": await setOrders(unit, { ...now, charge: true }); await say(unit, U("did.charge", { name: unit.name, n: view.speed })); return orderAttack(unit, null, { charging: true });
    case "defend": await setOrders(unit, { ...now, defend: true }); return say(unit, U("did.defend", { name: unit.name, n: SAGA.unit.defend }));
    case "aidTactics": {
      const r = await orderCheck(unit, who, "knowledgeTactics", 10, label);
      if ( !r?.pass ) return;
      await leaveAid(extra.on.actor, { value: SAGA.unit.aid, on: "", by: unit.uuid });
      return say(unit, U("did.aided", { name: extra.on.name, n: SAGA.unit.aid }));
    }
    case "tactics": {
      const r = await orderCheck(unit, who, "knowledgeTactics", 20, label), to = extra.to.actor, name = to?.name ?? U("ownOfficer");
      if ( !r?.pass ) return;
      const turn = to ? turnOf(to) : null, entry = turn ?? (to ? game.combat?.getCombatantsByActor(to)?.[0] : null);
      // (Aboard, their actions are a share of the battalion's turn: one more is written into that share.)
      if ( entry && turn?.crew ) { const { freshActions } = await import("./turn.mjs"), pool = turn.getFlag(ID, "actions") ?? freshActions(); await turn.setFlag(ID, "actions", { ...pool, standard: pool.standard + 1, extra: { ...pool.extra, standard: (pool.extra?.standard ?? 0) + 1 } }); }
      else if ( entry?.isOwner ) await giveExtra(entry, "standard");
      return say(unit, U("did.tactics", { name }));
    }
    case "medical": {
      const r = await orderCheck(unit, who, "treatInjury", 20, label), hp = unit.system.hp;
      if ( !r?.pass ) return;
      const to = Math.max(hp.value, Math.min(hp.value + SAGA.unit.heals, healTo(hp.value, hp.max)));
      await unit.update({ "system.hp.value": to });
      return say(unit, U("did.medical", { name: unit.name, n: to - hp.value }));
    }
    case "disband": return relay("unitBreaks", { unit: unit.uuid, harm: 0 });
  }
}

async function rollInitiative(unit, view = troopView(unit)) {
  const roll = await new foundry.dice.Roll("1d20 + @bonus", { bonus: view.initiative }).evaluate();
  await roll.toMessage({ speaker: speakerOf(unit), flavor: `${esc(U("act.initiative"))} (${esc(unit.name)})` });
  const mine = [game.combat, ...game.combats].filter(Boolean).map(c => c.combatants.find(x => x.actor === unit)).find(Boolean);
  if ( mine?.isOwner ) return mine.update({ initiative: roll.total });
}

/** What the pilot of a unit of craft can order besides flying it, and a ship over a battlefield: buttons beside the ship's other orders. */
export function unitOrders(vehicle, view) {
  const one = (act, icon, action) => ({ act, item: "", label: isUnit(vehicle) ? U(`act.${act}`) : V(`act.${act}`), icon, on: false, action, tip: isUnit(vehicle) ? U(`actTip.${act}`) : V(`actTip.${act}`) });
  if ( isUnit(vehicle) ) return vehicle.system.unit.disbanded ? [] : [...(nearlyGone(vehicle).length ? [one("reform", "fa-people-group", "")] : []), one("disband", "fa-people-arrows", "swift")];
  return (view.size.capital && view.starship && craftToken(vehicle)?.parent.tokens.some(t => isUnit(t.actor) && !t.actor.system.unit.disbanded)) ? [one("bombard", "fa-meteor", "standard")] : [];
}

/* -------------------------------------------- */
/*  Attacks                                     */
/* -------------------------------------------- */

const BANDS = ["pointBlank", "short", "medium", "long"];

/**
 * The battalion attacks, or fires to help another (`instead`: "aidFire") or to keep an enemy's head down ("suppress").
 * @param {Item|null} weapon   null: asked for in the window
 */
export async function orderAttack(unit, weapon = null, { instead = "", charging = false } = {}) {
  const view = troopView(unit), mine = craftToken(unit), who = leaderFor(unit, charging ? "commander" : "attackLeader");
  const why = heldFire(unit, { charging });
  if ( ["disbanded", "broken"].includes(why) ) return ui.notifications.warn(U(`blocked.${why}`));
  if ( why && against(U(`blocked.${why}`)) ) return;
  const target = [...(game.user?.targets ?? [])].map(t => t.document).find(t => t.actor && (t.actor.system.defenses?.reflex?.total !== undefined)) ?? null;
  if ( instead && !target ) return ui.notifications.warn(U("aimFirst"));
  const all = (unit.itemTypes.vehicleSystem ?? []).filter(i => (i.system.category === "weapon") && i.system.damage && !(instead && i.flags?.[ID]?.contingent));
  if ( !weapon && !all.length ) return ui.notifications.warn(U("noWeapon"));
  const list = weapon ? [weapon] : all, distance = (target && mine && (target.parent === mine.parent)) ? unitDistance(mine, target) : null;
  const reach = w => { const r = SAGA.vehicleRanges[w.system.range]?.starship; return (distance === null) || !r ? null : r.findIndex(n => distance <= n); };
  const first = list.find(w => reach(w) !== -1) ?? list[0], down = target && fliesOver(target.actor);
  const label = instead ? U(`act.${instead}`) : charging ? U("act.charge") : "";
  const rows = list.map(w => { const x = troopWeapon(unit, w, view), at = reach(w);
    return `<label class="saga-chip"><input type="radio" name="weapon" value="${w.id}"${w === first ? " checked" : ""}><span>${esc(w.name)}<small>${signed(x.attack.total)} · ${esc(x.damageText)}${at === -1 ? ` · ${esc(U("outOfReach"))}` : ""}</small></span></label>`; }).join("");
  const auto = list.some(w => w.system.autofire) && !instead;
  const picked = await foundry.applications.api.DialogV2.prompt({ window: { title: `${label || U("attack")} – ${unit.name}`, icon: "fa-solid fa-crosshairs" }, classes: ["saga", "saga-attack", "saga-roll-window"], position: { width: 460 }, rejectClose: false,
    content: `<div class="saga-roll-dialog"><fieldset><legend>${esc(U("weapons"))}</legend><div class="chips set">${rows}</div></fieldset>
      <fieldset><legend>${esc(V("fire.range"))}</legend><div class="form-group"><label>${esc(target ? U("rangeTo", { name: target.name, n: distance ?? "?" }) : V("fire.rangeNone"))}</label><div class="form-fields">
        <select name="band">${BANDS.map((key, i) => `<option value="${i}"${(Math.max(0, reach(first) ?? 0) === i) ? " selected" : ""}>${esc(V(`band.${key}`))} (${signed(SAGA.vehicleRangePenalties[i])})</option>`).join("")}</select></div></div></fieldset>
      <fieldset><legend>${esc(V("fire.shot"))}</legend>${auto ? `<div class="chips"><label class="saga-chip" data-tooltip="${esc(U("autofireTip"))}"><input type="checkbox" name="autofire"${first.system.autofire && isUnit(target?.actor) ? " checked" : ""}><span>${esc(V("fire.autofire"))}<small>${SAGA.vehicleRules.autofire}</small></span></label></div>` : ""}
        <div class="form-group"><label>${esc(V("fire.other"))}</label><div class="form-fields"><input type="number" name="other" value="0"></div></div></fieldset></div>`,
    ok: { label: label || U("attack"), callback: (event, button) => new foundry.applications.ux.FormDataExtended(button.form).object },
    // The range goes with the weapon.
    render: (event, dialog) => { const form = dialog.element.querySelector("form"); for ( const r of form.querySelectorAll("[name=weapon]") ) r.addEventListener("change", () => { const w = unit.items.get(r.value); form.elements.band.value = Math.max(0, reach(w) ?? 0); const a = form.elements.autofire; if ( a ) { a.disabled = !w.system.autofire; a.closest("label").classList.toggle("off", !w.system.autofire); if ( !w.system.autofire ) a.checked = false; } }); } });
  if ( !picked ) return null;
  const chosen = unit.items.get(picked.weapon) ?? first, w = chosen.system, x = troopWeapon(unit, chosen, view), melee = w.range === "troopMelee";
  if ( (reach(chosen) === -1) && against(melee ? U("meleeFar") : U("tooFar", { name: target.name })) ) return null;
  if ( melee && (down || view.flies || fliesOver(unit)) && against(U("meleeGround")) ) return null;
  // Those with the troops fire along with an attack of theirs, once a turn; everything else is an action.
  const turn = game.combat?.started ? `${game.combat.id}.${game.combat.round}` : "";
  if ( x.contingent && turn && (chosen.flags[ID].firedAt === turn) && against(U("contingentUsed")) ) return null;
  if ( who && !charging && !x.contingent && !(await takeAction(who, "standard", { what: `${label || chosen.name} (${unit.name})` })) ) return null;
  if ( x.contingent && turn ) await chosen.setFlag(ID, "firedAt", turn);

  const area = !instead && (!!picked.autofire || !!w.area), band = Number(picked.band) || 0, parts = x.attack.parts.map(([key, value]) => ({ label: V(`part.${key}`), value }));
  const add = (text, value) => { if ( value ) parts.push({ label: text, value }); };
  add(V(`band.${BANDS[band]}`), SAGA.vehicleRangePenalties[band]);
  add(V("part.autofire"), picked.autofire ? SAGA.vehicleRules.autofire : 0);
  add(U("act.charge"), charging ? SAGA.unit.charge : 0);
  const suits = target && (target.actor.type === "vehicle") && has(unit, down ? "antiairUnit" : "antiarmorUnit");
  add(U(`quality.${down ? "antiairUnit" : "antiarmorUnit"}`), suits ? SAGA.unit.suited : 0);
  const aid = waiting(unit.flags?.[ID]?.helped, target?.uuid ?? "");
  add(V("part.aided"), aid.value);
  add(V("part.other"), Number(picked.other) || 0);
  if ( aid.value ) await change(unit, { [`flags.${ID}.helped`]: aid.left });
  const bonus = parts.reduce((sum, p) => sum + p.value, 0), die = await new foundry.dice.Roll("1d20 + @bonus", { bonus }).evaluate(), natural = die.dice[0]?.total ?? 0, total = die.total;

  // Fire that is not meant to hit: a Reflex Defense of 10 is all it takes.
  if ( instead ) {
    const good = (natural !== 1) && ((natural === 20) || (total >= 10));
    await die.toMessage({ speaker: speakerOf(unit), flavor: `${esc(`${label}: ${chosen.name}`)}<p class="saga-banner">${esc(U(good ? `did.${instead}` : "did.noUse", { name: target.name, n: SAGA.unit.aid }))}</p>` });
    if ( !good ) return null;
    if ( instead === "suppress" ) return leaveAid(target.actor, { value: -SAGA.unit.aid, on: "", by: "" });
    const friend = await choose(U("whomToAid"), near(unit, { ally: true }).map(t => ({ label: t.name, value: t })));
    return friend ? leaveAid(friend.actor, { value: SAGA.unit.aid, on: target.uuid, by: unit.uuid }) : ui.notifications.warn(U("nobodyBeside"));
  }

  const at = t => ({ scene: t.parent.id, token: t.id }), reflex = t => t.actor.system.defenses.reflex.total;
  // An area is one square, and those in it that are on the ground, or in the air, as the one aimed at is.
  const struck = (area && target) ? ((target.actor.type === "vehicle") ? sameSquare(target, { also: t => t !== mine }) : [target]) : [], starship = x.contingent;
  const shares = struck.map(t => { const r = areaOutcome({ total, natural, reflex: reflex(t) }); return { ...at(t), name: t.name, cover: "none", share: (r.hit || starship) ? r.share : "none" }; });
  const hit = target ? ((natural !== 1) && ((natural === 20) || (total >= reflex(target)))) : null, crit = !area && (natural === 20);
  const title = V("fire.card", { weapon: chosen.name, vehicle: unit.name }), dice = ((has(unit, "superiorWeapons") && !x.contingent) ? 1 : 0) + (suits ? 1 : 0);
  const message = await die.toMessage({ speaker: speakerOf(unit), flavor: esc(title), flags: { [ID]: {
    roll: { actor: unit.uuid, item: null, ship: chosen.uuid, name: title, total, natural, damageKinds: [], history: [], area: shares.length ? shares : null,
      verdict: (target && !area) ? { kind: "attack", name: target.name, defense: reflex(target), target: target.actor.uuid, label: game.i18n.localize("SAGA.Defense.reflex") } : null,
      card: { title, sub: unit.name, banner: "", crit, lines: parts.map(p => `${p.label} ${signed(p.value)}`), notes: [], remember: [], mod: total - natural, dice: "1d20", attack: true, areaKind: "", outcome: area ? [U("areaSquare")] : [] } },
    vehicleShot: { vehicle: unit.uuid, weapon: chosen.id, gunner: "", extra: 0, guns: 1, crit, critTimes: isUnit(target?.actor) ? 1 : 2, shares, kinds: (crit && isUnit(target?.actor)) ? ["crit"] : (crit || ((hit === null) && (natural === 20) && !area)) ? ["hit", "crit"] : ["hit"], tractor: false, flight: null, dice, bonus: 0, notes: [], targets: target ? [at(target)] : [] }
  } } });
  const helpers = all.filter(i => i.flags?.[ID]?.contingent);
  if ( helpers.length && !x.contingent && !(turn && (helpers[0].flags[ID].firedAt === turn)) ) await say(unit, U("contingentMay", { what: helpers[0].name }), `<div class="saga-card-buttons"><button type="button" data-saga-unit="contingent">${esc(helpers[0].name)}</button></div>`, { unitCard: { unit: unit.uuid, weapon: helpers[0].id } });
  return message;
}

/* -------------------------------------------- */
/*  Breaking up, and starting again             */
/* -------------------------------------------- */

/** Hurt to 0 hit points: run by whoever dealt the damage. */
export const unitDown = (unit, result) => relay("unitBreaks", { unit: unit.uuid, harm: result?.overThreshold ? attrition(unit.system.hp.max)[2] : 0 });

/** A token's place in the turn order, in whichever fight it is part of. */
const placeOf = token => token ? [game.combat, ...game.combats].filter(Boolean).flatMap(c => c.combatants.contents).find(c => (c.tokenId === token.id) && (c.sceneId === token.parent.id)) : null;

/** The battalion breaks up: the heroes in it are left standing in its square. Run by the GM. */
async function breakUp({ unit: uuid, harm = 0 }) {
  const unit = await fromUuid(uuid), token = craftToken(unit);
  if ( !unit || unit.system.unit.disbanded ) return;
  const heroes = [...new Set(unit.system.stations.map(st => lookup(st.actor)).filter(Boolean))];
  await unit.update({ "system.unit.disbanded": true });
  await emptySeats(unit, heroes);
  if ( token ) await leaveAt(token, heroes);
  const entry = placeOf(token);
  if ( entry && !entry.isDefeated ) await entry.update({ defeated: true });
  if ( token && !unit.statuses.has("dead") ) await unit.toggleStatusEffect("dead", { active: true, overlay: true });
  const others = token ? near(unit, { ally: true }).filter(t => isUnit(t.actor) && (isTroops(t.actor) === isTroops(unit))) : [];
  const buttons = [...((harm && heroes.length) ? [`<button type="button" data-saga-unit="harm">${esc(U("harm", { n: harm }))}</button>`] : []), ...others.map(t => `<button type="button" data-saga-unit="join" data-token="${esc(t.uuid)}">${esc(U("joinWith", { name: t.name }))}</button>`)];
  return say(unit, U(heroes.length ? "breaksHeroes" : "breaks", { name: unit.name, names: heroes.map(a => a.name).join(", ") }), buttons.length ? `<div class="saga-card-buttons">${buttons.join("")}</div>` : "",
    { unitCard: { unit: uuid, token: token?.uuid ?? "", heroes: heroes.map(a => a.uuid), harm } });
}

async function emptySeats(unit, heroes) {
  await unit.update({ "system.stations": unit.system.toObject().stations.map(st => ({ ...st, actor: "" })) });
  for ( const a of heroes ) { if ( a.flags?.[ID]?.vehicle === unit.uuid ) await a.unsetFlag(ID, "vehicle"); await lend(unit, a, false); }
}

/** Put heroes in a battalion's square: their tokens where they have them, new ones where not. */
async function leaveAt(token, heroes) {
  const scene = token.parent, g = scene.grid.size, x = Math.floor(token._source.x / g) * g, y = Math.floor(token._source.y / g) * g, fresh = [];
  for ( const a of heroes ) {
    const own = a.token?.parent === scene ? a.token : scene.tokens.find(t => t.actorId === a.id);
    if ( own ) await own.update({ x, y, action: "displace" }, { sagaPushed: true });
    else if ( !a.isToken ) fresh.push((await a.getTokenDocument({ x, y })).toObject());
  }
  if ( fresh.length ) await scene.createEmbeddedDocuments("Token", fresh);
}

/** Take in one that has broken up beside it: asked by whoever leads this one. */
const takeIn = (unit, token) => token ? relay("unitsJoin", { gone: token.uuid, with: craftToken(unit).uuid }) : null;

/** Two battalions become one, of the kind of whichever is the lesser. Run by the GM. */
async function join({ gone: goneId, with: withId }) {
  const gone = await fromUuid(goneId), other = await fromUuid(withId), a = gone?.actor, b = other?.actor;
  if ( !isUnit(a) || !isUnit(b) || !a.system.unit.disbanded || b.system.unit.disbanded ) return;
  const keep = (a.system.cl < b.system.cl) ? gone : other, lose = (keep === gone) ? other : gone, k = keep.actor, l = lose.actor, chief = seated(b, chiefRole(b)), heroes = [...new Set(b.system.stations.map(st => lookup(st.actor)).filter(Boolean))];
  let strength = k.system.unit.strength, max = k.system.hp.max, cl = k.system.cl;
  if ( (Math.abs(a.system.cl - b.system.cl) >= SAGA.unit.muchBetter) && (strength === "standard")
    && (await foundry.applications.api.DialogV2.confirm({ window: { title: U("act.reform") }, classes: ["saga", "saga-attack", "saga-roll-window"], content: `<p>${esc(U("advantagedAsk", { name: k.name }))}</p>`, rejectClose: false })) ) {
    strength = "advantaged"; max = Math.round(max * SAGA.unit.hpTimes.advantaged / SAGA.unit.hpTimes.standard);
  }
  const names = [a.name, b.name], hp = joinedHp(a.system.hp.value, b.system.hp.value, max, has(a, "reinforcements") || has(b, "reinforcements"));
  await emptySeats(b, heroes);
  const at = { x: other._source.x, y: other._source.y };
  // The Commander goes over by themself; everyone else joins again on their next turn.
  await leaveAt(other, heroes.filter(h => h !== chief));
  if ( k.statuses.has("dead") ) await k.toggleStatusEffect("dead", { active: false });
  await k.update({ "system.hp.max": max, "system.hp.value": hp, "system.cl": cl, "system.condition": 0, "system.conditionPersistent": false, "system.unit.strength": strength, "system.unit.disbanded": false, "system.unit.lost": marksBelow(hp, max), [`flags.${ID}.orders`]: dropped() });
  await keep.update({ ...at, action: "displace" }, { sagaPushed: true });
  // Whoever is left fights on in the turn order, at the place of the one that was still fighting.
  const mine = placeOf(keep), theirs = placeOf(lose);
  if ( !mine && theirs ) await theirs.parent.createEmbeddedDocuments("Combatant", [{ tokenId: keep.id, sceneId: keep.parent.id, actorId: keep.actorId, hidden: keep.hidden, initiative: theirs.initiative }]);
  if ( theirs ) await theirs.delete();
  if ( mine ) await mine.update({ defeated: false, ...((theirs && (keep === gone)) ? { initiative: theirs.initiative } : {}) });
  await lose.parent.deleteEmbeddedDocuments("Token", [lose.id]);
  if ( chief ) { const { seat } = await import("./vehicle.mjs"); await seat(k, k.system.stations.find(st => st.role === chiefRole(k))?.id, chief, { free: true }); }
  return say(k, U("joined", { a: names[0], b: names[1], name: k.name, hp, max }));
}

/** While they lead it, a hero's players may give its orders: ownership lent as they take their place, and taken back as they leave. */
export async function lend(unit, actor, on) {
  if ( !game.user.isGM ) return relay("unitLent", { unit: unit.uuid, actor: actor.uuid, on });
  const lent = { ...(unit.flags?.[ID]?.lent ?? {}) }, owners = { ...unit.ownership }, was = JSON.stringify(owners);
  for ( const user of game.users.filter(u => !u.isGM && actor.testUserPermission(u, "OWNER")) ) {
    if ( on && !unit.testUserPermission(user, "OWNER") ) { lent[user.id] = actor.uuid; owners[user.id] = 3; }
    if ( !on && (lent[user.id] === actor.uuid) ) { delete lent[user.id]; delete owners[user.id]; }
  }
  if ( JSON.stringify(owners) !== was ) await unit.update({ ownership: swap(owners), [`flags.${ID}.lent`]: swap(lent) });
}

/* -------------------------------------------- */
/*  Ships over the battlefield                  */
/* -------------------------------------------- */

/** One weapon of a ship in orbit at one square of the battlefield. */
export async function bombard(vehicle) {
  const { crewWeapons, shotNumbers } = await import("./gunnery.mjs"), { vehicleView, occupantOf } = await import("./vehicle.mjs"), { paintBlock } = await import("./paint.mjs");
  const view = vehicleView(vehicle), list = crewWeapons(vehicle, view).filter(x => !x.wv.blocked);
  if ( !list.length || !canvas?.ready ) return ui.notifications.warn(V("refuse.focusWeapon"));
  const entry = await choose(V("act.bombard"), list.map(x => ({ label: x.weapon.name, small: signed(x.wv.attack.total), value: x })));
  const squares = entry ? await paintBlock({ n: 1, hint: U("bombardPaint") }) : null;
  if ( !squares ) return;
  const captain = occupantOf(vehicle, "commander");
  if ( captain && !(await takeAction(captain, "standard", { what: `${V("act.bombard")} (${vehicle.name})` })) ) return;
  const shot = shotNumbers(vehicle, entry.weapon, entry.wv, null, { band: 3, guns: entry.wv.guns }), space = { ...squares[0], w: 1, h: 1 };
  const die = await new foundry.dice.Roll("1d20 + @bonus", { bonus: entry.wv.attack.total + shot.fixed.reduce((sum, f) => sum + f.value, 0) }).evaluate(), natural = die.dice[0].total;
  const hit = (natural !== 1) && ((natural === 20) || (die.total >= 10)), title = `${V("act.bombard")}: ${entry.weapon.name}`;
  const struck = canvas.scene.tokens.filter(t => (t.actor?.system.defenses?.reflex?.total !== undefined) && !t.hidden && !t.actor.system.unit?.disbanded && (squaresBetween(spaceIn(t), space) === 0));
  await vehicle.setFlag(ID, "holdFire", true);
  return die.toMessage({ speaker: speakerOf(vehicle), flavor: esc(title), flags: { [ID]: {
    roll: { actor: vehicle.uuid, item: null, name: title, total: die.total, natural, damageKinds: [], history: [], verdict: null, area: struck.map(t => ({ scene: t.parent.id, token: t.id, name: t.name, share: hit ? "full" : "half", cover: "none" })),
      card: { title, sub: vehicle.name, banner: "", crit: false, lines: [entry.wv.attack.parts.map(([key, value]) => `${V(`part.${key}`)} ${signed(value)}`).join(", "), ...shot.fixed.map(f => `${f.label} ${signed(f.value)}`)].filter(Boolean), notes: [], remember: [], mod: die.total - natural, dice: "1d20", attack: true, areaKind: "", outcome: [U(hit ? "bombardHit" : "bombardMiss")] } },
    vehicleShot: { vehicle: vehicle.uuid, weapon: entry.weapon.id, gunner: "", extra: 0, guns: 1, crit: false, kinds: ["hit"], dice: shot.dice, bonus: shot.damage, notes: [], shares: [], targets: struck.map(t => ({ scene: t.parent.id, token: t.id })) } } } });
}

/** A disabled flyer comes down on the battalions below it as its turn begins. */
async function crash(vehicle) {
  const token = craftToken(vehicle), below = token?.parent.tokens.filter(t => isUnit(t.actor) && !t.actor.system.unit.disbanded && !fliesOver(t.actor) && (unitDistance(token, t) === 0)) ?? [];
  if ( !below.length || vehicle.flags?.[ID]?.crashed ) return;
  await vehicle.setFlag(ID, "crashed", true);
  const { collisionDamage, vehicleView } = await import("./vehicle.mjs"), c = collisionDamage(vehicle.system.size, vehicleView(vehicle).str);
  const roll = await new foundry.dice.Roll(`${c.dice} + @bonus`, c).evaluate(), dealt = Math.max(1, roll.total), area = below.map(t => ({ scene: t.parent.id, token: t.id, name: t.name, share: "full", cover: "none", amount: dealt }));
  return roll.toMessage({ speaker: speakerOf(vehicle), flavor: `${esc(U("crash", { name: vehicle.name, names: below.map(t => t.name).join(", ") }))}<div class="saga-card-buttons"><button type="button" data-saga-apply-area="1">${esc(U("crashApply", { n: dealt }))}</button></div>`,
    flags: { [ID]: { damage: { total: dealt, ignoreDR: false, kind: "", types: ["bludgeoning"], area, actor: vehicle.uuid, when: [], targets: [] } } } });
}

/* -------------------------------------------- */
/*  Turns                                       */
/* -------------------------------------------- */

/** Every craft in the fight, whether it has a place in the order itself or only through its crew. */
const craftIn = combat => [...new Set(combat.combatants.contents.flatMap(c => [c.actor, lookup(c.actor?.flags?.[ID]?.vehicle)]).filter(a => a?.type === "vehicle"))];

/** Whether this turn is the one a role's orders go by: the battalion's own, or that of whoever leads where it has none. */
const turnIs = (combat, unit, role, actor) => combat.combatants.some(c => c.actor === unit) ? (actor === unit) : (actor === (seated(unit, role) ?? seated(unit, chiefRole(unit))));

async function turnsPass(combat) {
  const now = combat.combatant?.actor, before = combat.combatants.get(combat.previous?.combatantId)?.actor;
  for ( const unit of craftIn(combat).filter(isUnit) ) {
    const o = { ...ordersOf(unit) }, was = JSON.stringify(o);
    // A forced march: caught off guard until the next turn begins, and no attacks until it has ended.
    if ( before && turnIs(combat, unit, chiefRole(unit), before) ) { if ( o.march === "tired" ) delete o.march; delete o.balked; }
    if ( before && turnIs(combat, unit, "firstOfficer", before) ) delete o.done;
    if ( now && turnIs(combat, unit, chiefRole(unit), now) ) { if ( o.march === "ordered" ) o.march = "tired"; delete o.charge; }
    if ( now && turnIs(combat, unit, "attackLeader", now) ) delete o.defend;
    if ( JSON.stringify(o) !== was ) await setOrders(unit, o);
    if ( !now || !turnIs(combat, unit, chiefRole(unit), now) || unit.system.unit.disbanded ) continue;
    // Help it gave is over.
    for ( const other of craftIn(combat) ) { const list = other.flags?.[ID]?.helped ?? [], left = list.filter(x => x.by !== unit.uuid); if ( left.length !== list.length ) await other.update({ [`flags.${ID}.helped`]: left }); }
    if ( unit.system.condition >= bottom() ) { await say(unit, U("mustDisband", { name: unit.name }), `<div class="saga-card-buttons"><button type="button" data-saga-unit="disband">${esc(U("act.disband"))}</button></div>`, { unitCard: { unit: unit.uuid } }); continue; }
    // Mounts never trained for war have to be kept in hand.
    if ( unit.system.unit.mountDc ) {
      const roll = await new foundry.dice.Roll("1d20 + @bonus", { bonus: troopView(unit).skills("ride") }).evaluate(), held = roll.total >= unit.system.unit.mountDc;
      await roll.toMessage({ speaker: speakerOf(unit), flavor: esc(U(held ? "mountsHeld" : "mountsBalk", { name: unit.name, dc: unit.system.unit.mountDc })) });
      if ( !held ) await setOrders(unit, { ...ordersOf(unit), balked: true });
    }
  }
  if ( now?.type === "vehicle" && (now.system.scale === "starship") && (now.system.condition >= bottom()) && fliesOver(now) ) await crash(now);
}

/** Called once, at init. */
export function registerBattalions() {
  onRelay("unitBreaks", breakUp);
  onRelay("unitsJoin", join);
  onRelay("unitLent", async ({ unit, actor, on }) => { const u = await fromUuid(unit), a = await fromUuid(actor); return ((u?.type === "vehicle") && a) ? lend(u, a, on && u.system.stations.some(st => st.actor === actor)) : null; });
  Hooks.on("updateCombat", (combat, changed) => { if ( game.users.activeGM?.isSelf && (("turn" in changed) || ("round" in changed)) ) turnsPass(combat); });
  Hooks.on("deleteCombat", async combat => { if ( !game.users.activeGM?.isSelf ) return;
    for ( const v of craftIn(combat) ) for ( const key of ["orders", "crashed", "helped"] ) if ( v.flags?.[ID]?.[key] !== undefined ) await v.unsetFlag(ID, key); });
  // A square holds two on the ground and two in the air.
  Hooks.on("moveToken", (token, movement, options, user) => {
    if ( (user?.id ?? user) !== game.user.id || !isUnit(token.actor) || options?.sagaPushed ) return;
    setTimeout(() => { if ( !token.parent ) return; const n = sameSquare(token, { also: t => isUnit(t.actor) }).length; if ( n > SAGA.unit.perSquare ) ui.notifications.warn(U(fliesOver(token.actor) ? "crowdedAir" : "crowdedGround", { n: SAGA.unit.perSquare })); }, 300);
  });
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const f = message.flags?.[ID]?.unitCard;
    if ( !f ) return;
    for ( const button of html.querySelectorAll("[data-saga-unit]") ) button.addEventListener("click", async () => {
      const unit = lookup(f.unit), what = button.dataset.sagaUnit;
      if ( what === "harm" ) { const { applyDamageTo } = await import("./damage.mjs"), mine = f.heroes.map(lookup).filter(a => a?.isOwner); if ( !mine.length ) return ui.notifications.warn("SAGA.Damage.nobody", { localize: true }); button.disabled = true; for ( const a of mine ) await applyDamageTo(a, f.harm, {}); return; }
      const other = (what === "join") ? lookup(button.dataset.token) : null, owner = (what === "join") ? other?.actor : unit;
      if ( !owner?.isOwner ) return ui.notifications.warn(V("notYours", { name: owner?.name ?? unit?.name ?? "" }));
      button.disabled = true;
      if ( what === "join" ) return relay("unitsJoin", { gone: f.token, with: other.uuid });
      if ( what === "contingent" ) return orderAttack(unit, unit.items.get(f.weapon));
      if ( what === "disband" ) return relay("unitBreaks", { unit: f.unit, harm: 0 });
    });
  });
}
