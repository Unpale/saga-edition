/**
 * What a thing fitted to a craft does by itself, from its own fields. Nothing here knows a system by name.
 *
 *   bayAction, bayTimes   a hangar bay: a craft beside it enters, and one inside leaves, with so many of that action of its pilot
 *                         (a full-round action each turn, counted until there are enough). Inside, its token is hidden on the carrier.
 *   selfFlies             switched on, the craft flies itself with a crew of that quality and does nothing but move
 *   repairTeam            a team that goes to work as the craft moves down the condition track: one check; damage may cost the team
 *   gathersFuel           units of fuel an hour of gathering gives back, where ship upkeep is on
 *   ramPerDie, collisionHalf, ramLocks   a keel made for ramming (read by collide in vehicle.mjs)
 *
 * And on a creature: a species' `barsFeats` (feats its members never take).
 */
import { SAGA } from "./config.mjs";
import { around, craftToken } from "./fleet.mjs";
import { takeAction } from "./turn.mjs";

const ID = "saga-edition";
const T = (key, data) => data ? game.i18n.format(`SAGA.Fitted.${key}`, data) : game.i18n.localize(`SAGA.Fitted.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** The hangar units a craft of this size takes. Null: too large for any bay. */
export function bayUnits(size, rule = SAGA.hangar) {
  const sizes = Object.keys(SAGA.vehicleSizes), listed = Object.keys(rule.units);
  if ( size in rule.units ) return rule.units[size];
  return (sizes.indexOf(size) < sizes.indexOf(listed[0])) ? 1 : null;
}

/** The room of a carrier's bays: its cost modifier over 50 for each bay. */
export const bayRoom = (size, bays, rule = SAGA.hangar) => Math.floor(((SAGA.vehicleCostModifier[size] ?? 1) / rule.per) * Math.max(0, bays));

/** Why a craft cannot go in: "" (it can), "large" (no bay takes its size), "full". */
export function bayRefusal({ carrierSize, bays, held = 0, size }) {
  const units = bayUnits(size);
  if ( units === null ) return "large";
  return ((held + units) > bayRoom(carrierSize, bays)) ? "full" : "";
}

/** What a keel adds to a ram: so much for each die of the collision ("10d6" and 2: 20). */
export const keelBonus = (dice, perDie) => (perDie > 0) ? perDie * (Number(/^(\d+)d/.exec(String(dice ?? ""))?.[1]) || 0) : 0;

/** The actions a craft that flies itself still takes. */
export const SELF_FLOWN = ["initiative", "move", "allOut", "fullStop"];

/** What a repair team's check comes to: { pass, steps }. */
export const teamWork = (total, team) => ({ pass: total >= team.dc, steps: (total >= team.dc) ? Math.max(0, team.steps) : 0 });

/* -------------------------------------------- */
/*  With Foundry                                */
/* -------------------------------------------- */

const systems = vehicle => (vehicle?.itemTypes?.vehicleSystem ?? []).filter(i => !i.flags?.[ID]?.out);
const say = (vehicle, text) => foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor: vehicle }), content: `<p>${esc(text)}</p>` });

/** The bays of a carrier as one: the quicker way in where it has both kinds. Null: none. */
export function bayOf(carrier) {
  const bays = systems(carrier).filter(i => i.system.bayAction);
  if ( !bays.length ) return null;
  const open = bays.filter(i => i.system.bayAction === "move"), way = open[0] ?? bays[0];
  return { kind: way.system.bayAction, times: way.system.bayTimes || 1, bays: bays.reduce((n, i) => n + (i.system.quantity ?? 1), 0), name: way.name };
}

/** The carrier a craft is inside. Null: none. */
export function carrierOf(vehicle) {
  const uuid = vehicle?.flags?.[ID]?.docked;
  try { return uuid ? fromUuidSync(uuid) : null; } catch { return null; }
}

/** The carriers beside a craft. */
export const baysBeside = vehicle => around(vehicle, 1).filter(x => (x.actor?.type === "vehicle") && bayOf(x.actor)).map(x => x.actor);

/** Whether the pilot's bay action has anything to do. */
export const bayOpen = vehicle => !!carrierOf(vehicle) || (baysBeside(vehicle).length > 0);

/** What the bay action costs a craft now: the bay it is in, or the one beside it. Null: no bay. */
export const bayCost = vehicle => { const c = carrierOf(vehicle) ?? baysBeside(vehicle)[0]; return c ? bayOf(c) : null; };

/** The craft inside a carrier. */
const heldBy = carrier => { const seen = new Map(); for ( const a of [...game.actors, ...(canvas?.scene?.tokens ?? []).map(t => t.actor)] ) if ( a && (a.flags?.[ID]?.docked === carrier.uuid) ) seen.set(a.uuid, a); return [...seen.values()]; };

/**
 * The pilot's bay action: into the carrier targeted or beside, or out of the one the craft is in.
 * @param {Actor} vehicle
 * @param {object} crew   Who flies it (crewNumbers): crew.actor pays the action
 */
export async function bayAct(vehicle, crew) {
  const inside = carrierOf(vehicle), aimed = [...(game.user?.targets ?? [])].map(t => t.actor).find(a => (a?.type === "vehicle") && bayOf(a));
  const carrier = inside ?? ((aimed && baysBeside(vehicle).includes(aimed)) ? aimed : baysBeside(vehicle)[0]);
  const bay = carrier ? bayOf(carrier) : null;
  if ( !bay ) return ui.notifications.warn(T("bay.noBay", { name: vehicle.name }));
  if ( !inside ) {
    const why = bayRefusal({ carrierSize: carrier.system.size, bays: bay.bays, held: heldBy(carrier).reduce((n, a) => n + (bayUnits(a.system.size) ?? 0), 0), size: vehicle.system.size });
    if ( why ) { ui.notifications.warn(T(`bay.${why}`, { name: vehicle.name, carrier: carrier.name, room: bayRoom(carrier.system.size, bay.bays) })); if ( !game.user.isGM ) return; }
  }
  const what = `${T(inside ? "bay.leave" : "bay.enter")} (${carrier.name})`;
  // Two move actions go in one turn. A full-round action is all of a turn: one now, and the next ones on later turns.
  if ( bay.kind === "fullRound" ) {
    if ( crew?.actor && !(await takeAction(crew.actor, "fullRound", { what, deed: "vehicle:bay" })) ) return;
    const had = vehicle.flags?.[ID]?.bayWork, n = ((had?.carrier === carrier.uuid) ? had.n : 0) + 1;
    if ( n < bay.times ) { await vehicle.setFlag(ID, "bayWork", { carrier: carrier.uuid, n }); return say(vehicle, T("bay.under", { name: vehicle.name, carrier: carrier.name, n, of: bay.times, way: T(inside ? "bay.leaving" : "bay.entering") })); }
  }
  else if ( crew?.actor && !(await takeAction(crew.actor, bay.kind, { times: bay.times, what, deed: "vehicle:bay" })) ) return;
  const mine = craftToken(vehicle), theirs = craftToken(carrier), g = mine?.parent?.grid?.size ?? 100;
  await vehicle.update({ [`flags.${ID}.docked`]: inside ? null : carrier.uuid, [`flags.${ID}.-=bayWork`]: null, "system.state.moved": true });
  // Inside, the craft is on the carrier's square and out of sight; out again, it stands beside it.
  if ( mine && theirs && (mine.parent === theirs.parent) ) await mine.update(inside ? { hidden: false, x: theirs.x + (theirs.width * g), y: theirs.y } : { hidden: true, x: theirs.x, y: theirs.y }, { animate: false });
  return say(vehicle, T(inside ? "bay.left" : "bay.entered", { name: vehicle.name, carrier: carrier.name }));
}

/** The system that flies the craft by itself just now. Null: none, or somebody has the pilot's station. */
export const flyingItself = vehicle => systems(vehicle).find(i => i.system.selfFlies && i.system.activatable && i.system.active) ?? null;

/** A craft moved down the condition track: its repair teams go to work, one check each. `hurt`: damage did it. Run by the GM's client. */
export async function deployTeams(vehicle, { hurt = false } = {}) {
  for ( const item of systems(vehicle).filter(i => i.system.repairTeam?.dc > 0) ) {
    const team = item.system.repairTeam, roll = await new foundry.dice.Roll("1d20 + @bonus", { bonus: team.bonus }).evaluate(), work = teamWork(roll.total, team);
    const now = Math.max(0, vehicle.system.condition - work.steps);
    await roll.toMessage({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor: vehicle }),
      flavor: `${esc(T("team.deploys", { name: item.name, ship: vehicle.name, dc: team.dc }))}<p class="saga-banner">${esc(T(work.pass ? "team.mended" : "team.failed", { steps: work.steps }))}</p>` });
    if ( work.pass && (now !== vehicle.system.condition) ) await vehicle.update({ "system.condition": now }, { sagaTeam: true });
    if ( !hurt || !(team.lost > 0) ) continue;
    const luck = await new foundry.dice.Roll("1d100").evaluate();
    if ( luck.total > team.lost ) continue;
    await item.setFlag(ID, "out", { until: "gone" });
    await say(vehicle, T("team.lost", { name: item.name, ship: vehicle.name, roll: luck.total, chance: team.lost }));
  }
}

/** Whether a ship can gather fuel now: upkeep is on, it has burned some, and something fitted gathers. The units an hour, or 0. */
export function fuelGathered(ship) {
  if ( !SAGA.options?.shipUpkeep || !(ship?.system?.upkeep?.fuel > 0) || game.combat?.started ) return 0;
  return Math.max(0, ...systems(ship).map(i => i.system.gathersFuel ?? 0));
}

/** An hour of gathering fuel: so many units back, and the hour told to the clock. */
export async function gatherFuel(ship, pilot = null) {
  const n = Math.min(fuelGathered(ship), ship.system.upkeep.fuel);
  if ( !n ) return ui.notifications.warn(T("fuel.none", { name: ship.name }));
  if ( !pilot ) { ui.notifications.warn(T("fuel.noPilot", { name: ship.name })); if ( !game.user.isGM ) return; }
  await ship.update({ "system.upkeep.fuel": ship.system.upkeep.fuel - n });
  await say(ship, T("fuel.gathered", { name: ship.name, who: pilot?.name ?? ship.name, n, left: ship.system.upkeep.fuel }));
  return (await import("./clock.mjs")).spendTime(pilot ?? ship, { name: T("fuel.act"), takes: "1", takesUnit: "hour" });
}

/** Called once, at init. */
export function registerFitted() {
  const again = combat => { if ( !combat ) return; for ( const c of combat.combatants ) if ( c.actor && ((c.actor.system.modifiers?.totals?.["armorCheck.half"] ?? 0) > 0) ) { c.actor.reset(); c.actor.sheet?.render(false); } };
  Hooks.on("updateCombat", (combat, changed) => { if ( (changed.round !== undefined) && (combat.round <= 1) ) again(combat); });
  Hooks.on("deleteCombat", combat => setTimeout(() => again(combat), 50));
  // A craft moves down the condition track: what it stood at is kept for the hook that follows.
  Hooks.on("preUpdateActor", (actor, changed, options) => {
    if ( (actor.type === "vehicle") && (changed.system?.condition !== undefined) ) options.sagaWas = { condition: actor.system.condition, hp: actor.system.hp?.value ?? 0 };
  });
  // A ram by a keel that locks (the collision card's flag): whom it struck is remembered by the GM's client until that craft moves down the track.
  const locks = new Map();
  Hooks.on("createChatMessage", message => { const k = message.flags?.[ID]?.keelLock; if ( k && game.users.activeGM?.isSelf ) locks.set(k.target, { holder: k.holder, at: Date.now() }); });
  Hooks.on("updateActor", async (actor, changed, options) => {
    if ( !game.users.activeGM?.isSelf || (actor.type !== "vehicle") || options.sagaTeam || !options.sagaWas || !(actor.system.condition > options.sagaWas.condition) ) return;
    const lock = locks.get(actor.uuid);
    if ( lock && ((Date.now() - lock.at) < 600000) ) {
      locks.delete(actor.uuid);
      await actor.update({ "system.state.heldBy": lock.holder });
      await say(actor, T("locked", { name: actor.name, holder: fromUuidSync(lock.holder)?.name ?? "" }));
    }
    if ( actor.system.condition < (SAGA.conditionTrack.length - 1) ) deployTeams(actor, { hurt: (actor.system.hp?.value ?? 0) < options.sagaWas.hp });
  });
  // A feat a species never takes: a player is refused, the GM is told and may go on.
  Hooks.on("preCreateItem", (item, data, options, userId) => {
    const actor = item.parent;
    if ( (userId !== game.user.id) || (item.type !== "feat") || !(actor instanceof foundry.documents.Actor) ) return;
    const low = s => String(s).trim().toLowerCase(), bar = (actor.itemTypes?.species ?? []).find(sp => [...(sp.system.barsFeats ?? [])].some(n => low(n) === low(item.name)));
    if ( !bar ) return;
    ui.notifications.warn(T("barsFeat", { name: actor.name, species: bar.name, feat: item.name }));
    if ( !game.user.isGM ) return false;
  });
}
