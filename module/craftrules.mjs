/**
 * Rules of what is fitted to a craft and of how it is flown that need a fact kept, not a number.
 *
 *   Arrays on hardpoints    a fitted system whose `mounts` is not 0 is an array of so many mounts; its ammunition is what they carry.
 *                           Loaded arrays past the craft's cost modifier are a heavy load ("heavyLoad"); past twice that they are refused.
 *                           Each step down the condition track that damage brings loses half of what hangs there, by chance.
 *   Controls to measure     a system with `station` and `fittedFor`: "fitted:<its id>" for that one at that station, "stranger:<its id>"
 *                           for anybody else there.
 *   Attack runs             the way flown since the run began: two squares at least, straight at the target (the rule attackRunAnyLine
 *                           frees the pilot of the line), and at starship scale through no opponent's square.
 *   Collisions              a craft that flies into another's space in a fight: a card with the collision and the check to avoid it.
 *                           The rule fliesThroughLarge waives it with a craft of Colossal (Frigate) size or larger.
 *   A droid's socket        a station of the craft with `socket` (or a droid system with it): at the controls only by the pilot's leave (none is asked where the pilot is out),
 *                           and firing or jumping to hyperspace only by it.
 *   Transponders            `transponder` "disguised": a code found and forged before it is switched on; "iff": an enemy craft's computer
 *                           talked round until it takes the craft for a friend.
 *   Held fast               a craft in a tractor beam's hold or in a dogfight does not leave its square.
 *   Walls                   a Pilot check failed badly beside a wall (a hazard's `crashBy`) is a collision with it.
 *   Sizes                   a system with `smallest` or `largest` goes on craft of those sizes only.
 *   Checkpoints             a system with `checkpoints` puts one on a deck map: door, camera, turret.
 *
 * The pure parts touch nothing of Foundry.
 */
import { SAGA } from "./config.mjs";

const ID = "saga-edition";
const L = (key, data) => data ? game.i18n.format(`SAGA.CraftRules.${key}`, data) : game.i18n.localize(`SAGA.CraftRules.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const Msg = () => foundry.documents.ChatMessage.implementation;
const lookup = uuid => { try { return uuid ? fromUuidSync(uuid) : null; } catch { return null; } };
const isVehicle = actor => actor?.type === "vehicle";
const works = i => !i.flags?.[ID]?.out;

/* -------------------------------------------- */
/*  Pure                                        */
/* -------------------------------------------- */

/** How many arrays of a fitted system are loaded: { mounts, left }. Four shells on arrays of four mounts are one array. */
export const arraysIn = s => (s?.mounts > 0) ? Math.ceil(Math.max(0, s.ammoLeft ?? 0) / s.mounts) : 0;

/** What a craft's arrays come to: { loaded, free, most, heavy, over }. */
export function loadOf(systems, costModifier = 1, most = SAGA.arrayLoad.most) {
  const loaded = [...(systems ?? [])].reduce((n, i) => n + arraysIn(i.system ?? i), 0);
  return { loaded, free: costModifier, most: costModifier * most, heavy: loaded > costModifier, over: loaded > costModifier * most };
}

/**
 * Half of what hangs on the mounts is lost, whichever mounts chance names; an odd one stays.
 * @param {number[]} left        What each system has
 * @param {() => number} random  0 to 1
 * @returns {number[]}           What each has left
 */
export function halfLost(left, random = Math.random) {
  const out = [...left], pool = left.flatMap((n, i) => Array(Math.max(0, n)).fill(i));
  for ( let n = Math.floor(pool.length / 2); n > 0; n-- ) out[pool.splice(Math.min(pool.length - 1, Math.floor(random() * pool.length)), 1)[0]]--;
  return out;
}

/** How far a point lies from the line through two others. */
const offLine = (p, a, b) => { const dx = b.x - a.x, dy = b.y - a.y, long = Math.hypot(dx, dy); return long ? Math.abs(((p.x - a.x) * dy) - ((p.y - a.y) * dx)) / long : Math.hypot(p.x - a.x, p.y - a.y); };

/**
 * What is wrong with an attack run as it was flown: "short", "bent", "away", "through", or "".
 * @param {{x: number, y: number}[]} way   The middle of the craft, from where the run began
 * @param {object} o
 * @param {{x: number, y: number, half: number}} o.target
 * @param {number} o.grid
 * @param {boolean} [o.anyLine]            Free of the straight line
 * @param {object[]} [o.foes]              Opponents' spaces it may not fly through: { x, y, w, h }
 */
export function runFault(way, { target, grid, anyLine = false, foes = [], least = 2 }) {
  const a = way?.[0], b = way?.at(-1);
  if ( !a ) return "";
  let far = 0;
  for ( let i = 1; i < way.length; i++ ) far += Math.max(Math.abs(way[i].x - way[i - 1].x), Math.abs(way[i].y - way[i - 1].y)) / grid;
  if ( far < least - 0.01 ) return "short";
  if ( stretches(way, grid / 4).some(p => foes.some(f => (p.x > f.x + 1) && (p.x < f.x + f.w - 1) && (p.y > f.y + 1) && (p.y < f.y + f.h - 1))) ) return "through";
  if ( anyLine ) return "";
  // (Squares only come near to a line: three quarters of one off it is still on it.)
  if ( way.some(p => offLine(p, a, b) > grid * 0.75) ) return "bent";
  const nearer = Math.hypot(target.x - b.x, target.y - b.y) < Math.hypot(target.x - a.x, target.y - a.y);
  return (nearer && (offLine(target, a, b) <= (target.half ?? 0) + (grid * 0.75))) ? "" : "away";
}

/** Points along a way, no farther apart than `step`. */
export function stretches(way, step) {
  const out = way.slice(0, 1);
  for ( let i = 1; i < way.length; i++ ) {
    const a = way[i - 1], b = way[i], n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step));
    for ( let k = 1; k <= n; k++ ) out.push({ x: a.x + ((b.x - a.x) * k / n), y: a.y + ((b.y - a.y) * k / n) });
  }
  return out;
}

/**
 * What a craft ran into on its way: the spaces it came to share that it did not share where it set out.
 * @param {{x: number, y: number}[]} way   Its top left corner
 * @param {{w: number, h: number}} own
 * @param {object[]} spaces                { x, y, w, h, ... }
 */
export function struckOn(way, own, spaces, step) {
  const over = (p, s) => (p.x < s.x + s.w - 1) && (s.x < p.x + own.w - 1) && (p.y < s.y + s.h - 1) && (s.y < p.y + own.h - 1);
  const path = stretches(way, step), first = path[0];
  return first ? spaces.filter(s => !over(first, s) && path.some(p => over(p, s))) : [];
}

/** Whether flying into another's space is a collision: { scale, ally, larger: it is a Colossal (Frigate) or bigger, free: the pilot's rule }. */
export const collides = ({ scale, ally, larger, free }) => !(free && larger) && !((scale === "starship") && ally);

/** What a droid in a socket needs leave for: "fly", "fire", "jump" or "". */
export const leaveFor = (role, act) => (act === "fire") ? "fire" : (act === "astrogate") ? "jump" : ["pilot", "copilot"].includes(role) ? "fly" : "";
/** Whether it may go on: "yes", "ask" or "no". pilot: "none", "out" or "awake". */
export const leaveOf = (kind, pilot) => !kind ? "yes" : (pilot === "awake") ? "ask" : (kind === "fly") ? "yes" : "no";

/** An IFF transponder's talk with an enemy computer: what the check takes and must reach, and the attitude it leaves (0 hostile to 4 helpful). */
export const queryNeed = (attitude, int) => ({ dc: 15 + int + SAGA.transponder.encrypted, penalty: SAGA.transponder.attitude[attitude] ?? 0 });
export const queryLeaves = (attitude, margin) => Math.max(0, Math.min(4, attitude + ((margin >= 0) ? 1 : (margin <= -5) ? -1 : 0)));

/** Whether a deed answers what its turn was given for: a talent by its name, or by its tree. `needs`: names, with commas between. */
export function answersNeed(needs, item) {
  const low = v => String(v ?? "").trim().toLowerCase(), list = String(needs ?? "").split(",").map(low).filter(Boolean);
  return !list.length || ((item?.type === "talent") && [low(item.name), low(item.system?.tree)].some(n => n && list.includes(n)));
}

/* -------------------------------------------- */
/*  What is hung on it                          */
/* -------------------------------------------- */

const arraysOf = vehicle => [...(vehicle?.itemTypes?.vehicleSystem ?? [])].filter(i => (i.system.mounts > 0) && works(i));
/** The load of a craft as it stands. */
export const craftLoad = (vehicle, systems = arraysOf(vehicle)) => loadOf(systems, SAGA.vehicleCostModifier[vehicle?.system?.size] ?? 1);
/** Why a system does not go on a craft of this size, in words ("" when it does): its fields `smallest` and `largest`. */
export function misfit(system, size, name = "") {
  const at = key => Object.keys(SAGA.vehicleSizes).indexOf(key), S = key => game.i18n.localize(`SAGA.Vehicle.sizes.${key}`);
  if ( system?.smallest && (at(size) < at(system.smallest)) ) return L("tooSmall", { name, size: S(system.smallest) });
  if ( system?.largest && (at(size) > at(system.largest)) ) return L("tooLarge", { name, size: S(system.largest) });
  return "";
}
/** How many times its speed it moves at all-out speed. */
export const allOutTimes = (vehicle, usual) => craftLoad(vehicle).heavy ? Math.min(usual, SAGA.arrayLoad.allOut) : usual;

/** The facts of whoever makes a check at a station, about controls made to one person's measure. */
export function measuredFacts(vehicle, actor, role) {
  const mine = (vehicle.system.stations ?? []).filter(st => (!role || (st.role === role)) && (actor ? (lookup(st.actor) === actor) : !lookup(st.actor))).map(st => st.id);
  return [...(vehicle.itemTypes?.vehicleSystem ?? [])].filter(i => i.system.fittedFor && works(i) && mine.includes(i.system.station)).map(i => `${(actor && (lookup(i.system.fittedFor) === actor)) ? "fitted" : "stranger"}:${i.id}`);
}

/* -------------------------------------------- */
/*  A droid in its socket                       */
/* -------------------------------------------- */

const say = (vehicle, text) => Msg().create({ speaker: { alias: vehicle.name }, content: `<p>${esc(text)}</p>` });
/** Refused to a player; the GM is told, and may go on. */
const stop = text => { ui.notifications.warn(text); return game.user.isGM; };

/** Whether a droid works the craft from a droid's socket: that of the craft it is seated in, or one of its own. */
export const inSocket = (vehicle, droid) => [...(droid?.itemTypes?.droidSystem ?? [])].some(i => i.system.socket) || (!!droid?.system?.hasDroidSystems && vehicle.system.stations.some(st => st.socket && (st.actor === droid.uuid)));

/** Whether a droid in a socket may do this now. The pilot's player is asked; leave to fly and to fire stands until another pilot sits down. */
export async function socketLeave(vehicle, droid, role, act) {
  if ( !inSocket(vehicle, droid) ) return true;
  const kind = leaveFor(role, act), at = lookup(vehicle.system.stations.find(st => st.role === "pilot")?.actor), pilot = (at === droid) ? null : at;
  const out = pilot && (pilot.system.helpless || (pilot.system.hp?.value <= 0) || ["unconscious", "dead"].some(s => pilot.statuses?.has(s)));
  const may = leaveOf(kind, !pilot ? "none" : out ? "out" : "awake");
  if ( may === "yes" ) return true;
  if ( may === "no" ) return stop(L("leave.nobody", { name: droid.name, what: L(`leave.${kind}`) }));
  const given = vehicle.flags?.[ID]?.socketLeave ?? {}, key = `${droid.id}-${kind}`;
  if ( game.user.isGM || pilot.testUserPermission(game.user, "OWNER") || (given[key] === pilot.uuid) ) return true;
  const who = game.users.find(u => u.active && !u.isGM && pilot.testUserPermission(u, "OWNER")) ?? game.users.activeGM;
  ui.notifications.info(L("leave.asked", { name: pilot.name }));
  const yes = who ? await who.query(`${ID}.socketLeave`, { droid: droid.name, pilot: pilot.name, craft: vehicle.name, kind }).catch(() => false) : false;
  if ( !yes ) { ui.notifications.warn(L("leave.refused", { name: pilot.name, what: L(`leave.${kind}`) })); return false; }
  if ( kind !== "jump" ) await vehicle.setFlag(ID, "socketLeave", { ...given, [key]: pilot.uuid });
  return true;
}

/* -------------------------------------------- */
/*  Attack runs and collisions                  */
/* -------------------------------------------- */

const middle = (t, at = t._source) => { const g = t.parent.grid.size; return { x: at.x + (t.width * g / 2), y: at.y + (t.height * g / 2) }; };
const boxOf = t => { const g = t.parent.grid.size, s = t._source; return { x: s.x, y: s.y, w: t.width * g, h: t.height * g, token: t }; };
const wayOf = movement => [movement.origin, ...(movement.passed?.waypoints ?? []), ...((movement.passed?.waypoints ?? []).length ? [] : [movement.destination])].filter(Boolean).map(p => ({ x: p.x, y: p.y }));

/** Whether the pilot's attack at the end of an attack run may be made. */
export async function runAllowed(vehicle, target, pilot) {
  const way = vehicle.flags?.[ID]?.runWay, { craftToken } = await import("./fleet.mjs"), mine = craftToken(vehicle), t = target?.document ?? target;
  if ( !vehicle.system.state.attackRun || !way?.points?.length || !mine || !t || (t.parent !== mine.parent) || (way.scene !== mine.parent.id) ) return true;
  const g = mine.parent.grid.size, here = middle(mine), last = way.points.at(-1), starship = vehicle.system.scale === "starship";
  const points = (Math.hypot(here.x - last.x, here.y - last.y) > 1) ? [...way.points, here] : way.points;
  const foes = starship ? mine.parent.tokens.filter(o => (o !== mine) && (o !== t) && !o.hidden && isVehicle(o.actor) && (o.disposition !== mine.disposition)).map(boxOf) : [];
  const fault = runFault(points, { target: { ...middle(t), half: Math.max(t.width, t.height) * g / 2 }, grid: g, anyLine: !!pilot?.has?.("attackRunAnyLine"), foes });
  return !fault || stop(L(`run.${fault}`, { name: vehicle.name, target: t.name }));
}

/** Whether a beam holds a craft where it is: only one from a craft of its own size or larger. */
export const beamHolds = (size, holder) => { const all = Object.keys(SAGA.vehicleSizes); return all.indexOf(holder) >= all.indexOf(size); };

/** Why a craft cannot leave its square now, in words: held by a tractor beam, or in a dogfight, with a craft on the same map. "" when it can. */
export function heldFast(token) {
  const s = token.actor.system, st = s.state ?? {}, here = other => !other || [...token.parent.tokens].some(t => t.actor === other);
  const holder = lookup(st.heldBy), foe = lookup(st.dogfightWith), W = (key, data) => game.i18n.format(`SAGA.Vehicle.blocked.${key}`, data);
  if ( isVehicle(holder) && here(holder) && beamHolds(s.size, holder.system.size) ) return W("held", { name: holder.name });
  return (st.dogfight && here(foe) && !(foe?.system.hp?.value <= 0)) ? W("dogfightMove", { name: token.name }) : "";
}

/** A craft whose Pilot check failed by so much struck a wall it flies beside: the hazard of that room (its `crashBy`) strikes it, as in a collision. */
export async function intoWall(vehicle, by) {
  const { craftToken } = await import("./fleet.mjs"), token = craftToken(vehicle), wall = token ? (globalThis.SAGA_groundAt?.(token, true) ?? []).find(g => (g.crash?.by > 0) && (by >= g.crash.by)) : null;
  if ( !wall ) return false;
  const { relay } = await import("./relay.mjs");
  await say(vehicle, L("wall", { name: vehicle.name, wall: wall.name }));
  await relay("craftCrash", { token: token.uuid, hazard: wall.crash.hazard });
  return true;
}

/** A craft moved: the way of its attack run goes on, and what it flew into is said. Done by the GM's client. */
async function craftMoved(token, movement, options) {
  const vehicle = token.actor, state = vehicle.system.state, way = wayOf(movement), pushed = !!options?.sagaPushed;
  if ( state.attackRun && vehicle.flags?.[ID]?.runWay ) {
    const was = vehicle.flags[ID].runWay;
    await vehicle.update({ [`flags.${ID}.runWay`]: { scene: was.scene, points: [...was.points, ...way.slice(1).map(p => middle(token, p))] } });
  }
  const { fightOf } = await import("./effects.mjs"), { craftToken, sizeRank } = await import("./fleet.mjs"), { crewNumbers, occupantOf, occupantsOf } = await import("./vehicle.mjs"), { sameFloor } = await import("./cover.mjs");
  const fight = fightOf(vehicle);
  if ( pushed || !fight?.started || (craftToken(vehicle) !== token) ) return;
  const g = token.parent.grid.size, group = [vehicle.system.group?.leader, ...(vehicle.system.group?.members ?? [])], aboard = occupantsOf(vehicle), scale = vehicle.system.scale;
  const others = token.parent.tokens.filter(t => (t !== token) && t.actor && !t.hidden && !t.flags?.[ID]?.thing && (t.actor !== vehicle) && !aboard.includes(t.actor) && !group.includes(t.actor.uuid) && !t.actor.statuses?.has("dead")
    && ((scale !== "starship") || isVehicle(t.actor)) && (state.dogfightWith !== t.actor.uuid) && (vehicle.flags?.[ID]?.rams !== t.actor.uuid) && sameFloor(token, t) && (Math.abs((t.elevation ?? 0) - (token.elevation ?? 0)) < (token.parent.grid.distance || 1)));
  const free = crewNumbers(vehicle, occupantOf(vehicle, "pilot")).has("fliesThroughLarge");
  for ( const s of struckOn(way, { w: token.width * g, h: token.height * g }, others.map(boxOf), g / 2) ) {
    const t = s.token;
    if ( !collides({ scale, ally: t.disposition === token.disposition, larger: isVehicle(t.actor) && (sizeRank(t.actor.system.size) >= sizeRank("colossalFrigate")), free }) ) continue;
    await Msg().create({ speaker: { alias: vehicle.name }, flags: { [ID]: { ranInto: { craft: vehicle.uuid, target: t.uuid } } },
      content: `<p>${esc(L("into.said", { name: vehicle.name, target: t.name }))}</p><div class="saga-card-buttons">${state.allOut ? "" : `<button type="button" data-saga-into="avoid">${esc(L("into.avoid", { dc: SAGA.vehicleRules.avoidCollision }))}</button>`}<button type="button" data-saga-into="hit">${esc(L("into.hit"))}</button></div>` });
  }
}

/** The collision a card offers: avoided, halved, or taken. */
async function intoIt(message, how) {
  const c = message.flags[ID].ranInto, vehicle = lookup(c.craft), target = lookup(c.target);
  if ( !vehicle ) return;
  const { crewCheck, crewNumbers, occupantOf, collide } = await import("./vehicle.mjs"), crew = crewNumbers(vehicle, occupantOf(vehicle, "pilot"));
  let pass = false;
  if ( how === "avoid" ) {
    const r = await crewCheck(vehicle, crew, { skill: "pilot", role: "pilot", extra: crew.handling, dc: SAGA.vehicleRules.avoidCollision, title: L("into.title"), tags: ["Avoid collision"] });
    if ( !r ) return;
    pass = r.pass;
  }
  if ( message.canUserModify(game.user, "update") ) await message.update({ [`flags.${ID}.ranInto.done`]: true });
  if ( pass && (vehicle.system.scale === "starship") ) return say(vehicle, L("into.clear", { name: vehicle.name }));
  return collide(vehicle, crew, target, { hit: !pass });
}

/* -------------------------------------------- */
/*  Transponders                                */
/* -------------------------------------------- */

/** Who of those aboard does something the craft's sheet has a key for. */
async function whoDoes(vehicle, title) {
  const { occupantsOf, crewNumbers } = await import("./vehicle.mjs"), all = occupantsOf(vehicle).filter(a => a.isOwner && !isVehicle(a));
  let who = all.find(a => a === game.user.character) ?? ((all.length === 1) ? all[0] : null);
  if ( !who && (all.length > 1) ) {
    const { pickFrom } = await import("./picker.mjs"), got = await pickFrom(all.map(a => ({ id: a.uuid, name: a.name, img: a.img, words: "" })), { title });
    if ( !got ) return null;
    who = lookup(got.id);
  }
  if ( !who && !game.user.isGM ) { ui.notifications.warn(L("nobodyAboard")); return null; }
  return crewNumbers(vehicle, who);
}

/** A code for a disguised transponder: found among private records, then forged. Kept on it is what whoever reads the craft must beat. */
async function forgeCode(vehicle, item) {
  const rule = SAGA.transponder, crew = await whoDoes(vehicle, item.name);
  if ( !crew ) return;
  const like = await foundry.applications.api.DialogV2.prompt({ window: { title: item.name, icon: "fa-solid fa-satellite-dish" }, classes: ["saga", "saga-roll-window"], rejectClose: false,
    content: `<div class="form-group"><label>${esc(L("forge.as"))}</label><input type="text" name="as" value="${esc(item.system.forgedAs)}" autofocus></div>`, ok: { label: L("forge.go"), callback: (event, button) => button.form.elements.as.value.trim() } });
  if ( !like ) return;
  const { crewCheck } = await import("./vehicle.mjs"), found = await crewCheck(vehicle, crew, { skill: "useComputer", dc: rule.find, title: L("forge.find"), use: "use-computer-access-information", tags: ["use-computer-access-information"] });
  if ( !found?.pass ) return;
  const others = vehicle.itemTypes.vehicleSystem.filter(i => (i !== item) && (i.system.transponder === "disguised")).length;
  const r = await crewCheck(vehicle, crew, { skill: "deception", extra: others * rule.each, title: L("forge.forge"), use: "deception-deceive-deceptive-appearance", tags: ["deception-deceive-deceptive-appearance"], lines: others ? [L("forge.others", { n: others, penalty: others * rule.each })] : [] });
  if ( r ) return item.update({ "system.forgedAs": like, "system.forgedTotal": Math.max(1, r.total) });
}

/** An IFF transponder asks an enemy craft's computer, again and again, until it answers as to a friend, or knows it for a foe. */
async function queryCraft(vehicle, item) {
  const target = [...game.user.targets].find(t => isVehicle(t.actor) && (t.actor !== vehicle)), crew = target ? await whoDoes(vehicle, item.name) : null;
  if ( !target ) return ui.notifications.warn(L("iff.target"));
  if ( !crew ) return;
  if ( !crew.trained("useComputer") && !stop(L("iff.untrained", { name: crew.name })) ) return;
  const { crewCheck, vehicleView } = await import("./vehicle.mjs"), them = target.actor, all = item.flags?.[ID]?.iff ?? {}, key = them.uuid.replaceAll(".", "_"), was = all[key]?.attitude ?? SAGA.transponder.starts;
  if ( [0, 4].includes(was) ) return ui.notifications.info(L(was ? "iff.friend" : "iff.foe", { name: vehicle.name, target: target.name }));
  if ( crew.actor && !(await (await import("./turn.mjs")).takeAction(crew.actor, "fullRound", { what: `${item.name} (${vehicle.name})` })) ) return;
  const need = queryNeed(was, vehicleView(them, { solo: true }).int);
  const r = await crewCheck(vehicle, crew, { skill: "useComputer", extra: need.penalty, dc: need.dc, title: `${item.name}: ${target.name}`, use: "use-computer-improve-access", tags: ["use-computer-improve-access"] });
  if ( !r ) return;
  const now = queryLeaves(was, r.total - need.dc);
  await item.setFlag(ID, "iff", { ...all, [key]: { attitude: now, side: target.document.disposition } });
  return say(vehicle, L((now === 4) ? "iff.friend" : (now === 0) ? "iff.foe" : "iff.stands", { name: vehicle.name, target: target.name, attitude: game.i18n.localize(`SAGA.Console.attitude.${now}`) }));
}

/** What a craft's transponders make of it, to whoever reads it: { as, reads: "friend"|"foe"|"" }. */
export function readsAs(vehicle, reader = null) {
  const on = [...(vehicle?.itemTypes?.vehicleSystem ?? [])].filter(i => i.system.active && works(i)), forged = on.find(i => (i.system.transponder === "disguised") && i.system.forgedTotal && i.system.forgedAs);
  const token = reader?.token ?? reader?.getActiveTokens?.(false, true)?.[0], side = token?.disposition ?? reader?.prototypeToken?.disposition, key = reader?.uuid?.replaceAll(".", "_");
  // (The friend codes are a whole unit's; an enemy's word of it is that craft's own.)
  const iff = on.filter(i => i.system.transponder === "iff").map(i => i.flags?.[ID]?.iff ?? {});
  const reads = iff.some(x => x[key]?.attitude === 0) ? "foe" : iff.some(x => Object.values(x).some(v => (v.attitude === 4) && (v.side === side))) ? "friend" : "";
  return { as: forged?.system.forgedAs ?? "", total: forged?.system.forgedTotal ?? 0, reads };
}

/* -------------------------------------------- */
/*  A checkpoint aboard                         */
/* -------------------------------------------- */

/** The GM puts one on the deck: a door by pointing at it, then the camera, then the gun. */
async function placeCheckpoint(vehicle, item) {
  const C = await import("./consoles.mjs"), scene = canvas.scene, rule = SAGA.checkpoint, g = scene?.grid.size;
  if ( !scene ) return;
  const p = await C.pickPoint(L("checkpoint.door"));
  if ( !p ) return;
  const mid = w => ({ x: (w.c[0] + w.c[2]) / 2, y: (w.c[1] + w.c[3]) / 2 }), door = scene.walls.filter(w => w.door > 0).map(w => ({ w, d: Math.hypot(mid(w).x - p.x, mid(w).y - p.y) })).sort((a, b) => a.d - b.d)[0];
  if ( !door || (door.d > g) ) return ui.notifications.warn(L("checkpoint.noDoor"));
  await door.w.update({ [`flags.${ID}.wall`]: { ...(door.w.flags?.[ID]?.wall ?? {}), kind: rule.door } });
  if ( !(await C.placeConsole("camera")) ) return;
  const at = await C.pickPoint(L("checkpoint.gun"));
  if ( !at ) return;
  const spot = scene.grid.getTopLeftPoint(at), { relay } = await import("./relay.mjs");
  return relay("placeGun", { scene: scene.id, x: spot.x, y: spot.y, level: canvas.level?.id ?? "", elevation: canvas.level?.elevation?.bottom ?? 0, side: vehicle.prototypeToken.disposition, by: vehicle.uuid, item: item.uuid, name: L("checkpoint.turret"),
    figures: rule.gun, attack: rule.attack, damage: rule.damage, several: true, shot: { group: "Rifles", range: "rifle", single: false, autofire: true } });
}

/** The key a fitted system has on the craft's sheet, besides its switch: { act, label }, or null. */
export function keyOf(item) {
  const s = item.system;
  if ( s.transponder === "disguised" ) return { act: "forge", label: L(s.forgedTotal ? "forge.again" : "forge.go") };
  if ( s.transponder === "iff" ) return { act: "query", label: L("iff.go") };
  return (s.checkpoints && game.user.isGM) ? { act: "checkpoint", label: L("checkpoint.go") } : null;
}
export const pressKey = (vehicle, item) => ({ forge: forgeCode, query: queryCraft, checkpoint: placeCheckpoint })[keyOf(item)?.act]?.(vehicle, item);
/** Whether it may be switched on: a disguised transponder has nothing to send before its code is forged. */
export const mayGoOn = item => (item.system.transponder !== "disguised") || !!item.system.forgedTotal || stop(L("forge.first", { name: item.name }));

/* -------------------------------------------- */
/*  A turn given for one kind of deed           */
/* -------------------------------------------- */

/** A talent was used: it answers a turn given for one of its kind. */
export async function talentUsed(actor, item) {
  const { fightOf } = await import("./effects.mjs"), fight = actor ? fightOf(actor) : null, entry = fight?.combatants.find(c => c.actor === actor), due = entry?.getFlag(ID, "turnNeeds");
  if ( due && !due.met && (fight.combatant === entry) && answersNeed(due.needs, item) ) await entry.setFlag(ID, "turnNeeds", { ...due, met: true });
}

/* -------------------------------------------- */

/** Called at init. */
export function registerCraftRules() {
  // The wall's own hazard. At all-out speed twice the damage, and no turning aside; half of it for a keel made for collisions.
  import("./relay.mjs").then(({ onRelay }) => onRelay("craftCrash", async ({ token: uuid, hazard: name }) => {
    const { hazardByName, hazardAttack, plain } = await import("./hazards.mjs"), token = await fromUuid(uuid), found = await hazardByName(name);
    if ( !token?.actor || !found ) return;
    const h = plain(found), fast = token.actor.system.state.allOut || token.actor.system.state.allOutLast,
      times = (fast ? 2 : 1) * (token.actor.items.some(i => i.system.collisionHalf && works(i)) ? 0.5 : 1);
    h.system = { ...h.system, area: "", ...((times !== 1) ? { damage: `floor((${h.system.damage}) * ${times})` } : {}), ...(fast ? { skills: [] } : {}) };
    await hazardAttack(h, { tokens: [token], trap: true });
  }));
  CONFIG.queries[`${ID}.socketLeave`] = async ({ droid, pilot, craft, kind } = {}) => !!(await foundry.applications.api.DialogV2.confirm({ window: { title: craft, icon: "fa-solid fa-robot" }, classes: ["saga", "saga-roll-window"], rejectClose: false,
    content: `<p>${esc(L("leave.ask", { droid, pilot, what: L(`leave.${kind}`) }))}</p>`, yes: { label: L("leave.give") }, no: { label: L("leave.keep") } }));

  // Where an attack run begins is kept with it.
  Hooks.on("preUpdateActor", (actor, changes) => {
    if ( !isVehicle(actor) || !foundry.utils.hasProperty(changes, "system.state.attackRun") ) return;
    const run = foundry.utils.getProperty(changes, "system.state.attackRun"), token = actor.token ?? actor.getActiveTokens?.(false, true)?.[0];
    if ( run && token ) foundry.utils.setProperty(changes, `flags.${ID}.runWay`, { scene: token.parent.id, points: [middle(token)] });
  });
  // Held by a tractor beam, or in a dogfight, a craft stays where it is: a player is refused, the GM is told.
  Hooks.on("preMoveToken", (token, movement, options) => {
    if ( !isVehicle(token.actor) || options?.sagaPushed || options?.isUndo || (movement?.method === "undo") ) return;
    const to = movement?.destination, at = token._source;
    if ( !to || ((to.x === at.x) && (to.y === at.y)) ) return;
    const why = heldFast(token);
    if ( why ) return stop(why);
  });
  const line = new Map();
  Hooks.on("moveToken", (token, movement, options) => {
    if ( !game.users.activeGM?.isSelf || !isVehicle(token.actor) || token.actor.system.unit?.kind || options?.isUndo ) return;
    line.set(token.uuid, (line.get(token.uuid) ?? Promise.resolve()).then(() => craftMoved(token, movement, options)).catch(err => console.error(err)));
  });
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const c = message.flags?.[ID]?.ranInto, vehicle = c ? lookup(c.craft) : null;
    for ( const b of c ? html.querySelectorAll("[data-saga-into]") : [] ) {
      b.disabled = !!c.done || !vehicle?.isOwner;
      b.addEventListener("click", async () => { const all = html.querySelectorAll("[data-saga-into]"); all.forEach(x => { x.disabled = true; }); await intoIt(message, b.dataset.sagaInto); });
    }
  });

  // More on the mounts than the craft can lift: a player is refused, the GM is told.
  const tooMuch = (vehicle, list) => { const load = craftLoad(vehicle, list); return load.over ? L("load.over", { name: vehicle.name, n: load.loaded, most: load.most }) : ""; };
  Hooks.on("preUpdateItem", (item, changes) => {
    const left = changes.system?.ammoLeft;
    if ( !isVehicle(item.parent) || !(item.system.mounts > 0) || !(left > item.system.ammoLeft) ) return;
    const why = tooMuch(item.parent, arraysOf(item.parent).map(i => (i === item) ? { mounts: i.system.mounts, ammoLeft: left } : i));
    if ( why ) return stop(why);
  });
  Hooks.on("preCreateItem", item => {
    if ( !isVehicle(item.parent) || !(item.system.mounts > 0) || !(item.system.ammoLeft > 0) ) return;
    const why = tooMuch(item.parent, [...arraysOf(item.parent), item]);
    if ( why ) return stop(why);
  });
  // A system for craft of another size.
  Hooks.on("preCreateItem", item => { const why = (isVehicle(item.parent) && (item.type === "vehicleSystem")) ? misfit(item.system, item.parent.system.size, item.name) : ""; if ( why ) return stop(why); });
  // Damage that moves the craft down the track shakes half of it loose.
  Hooks.on("updateActor", async (actor, changed, options) => {
    const steps = (changed.system?.condition ?? 0) - (options?.sagaWasCondition ?? 0);
    if ( !game.users.activeGM?.isSelf || !isVehicle(actor) || !options?.sagaDamage || !(steps > 0) ) return;
    const arrays = arraysOf(actor).filter(i => i.system.ammoLeft > 0);
    let left = arrays.map(i => i.system.ammoLeft);
    const had = left.reduce((a, b) => a + b, 0);
    for ( let i = 0; i < steps; i++ ) left = halfLost(left);
    const lost = had - left.reduce((a, b) => a + b, 0);
    if ( !lost ) return;
    await actor.updateEmbeddedDocuments("Item", arrays.map((i, n) => ({ _id: i.id, "system.ammoLeft": left[n] })));
    await say(actor, L("load.lost", { name: actor.name, n: lost, left: had - lost }));
  });

  // The turn is over that was given for one kind of deed, and none was done.
  Hooks.on("updateCombat", async (combat, changed) => {
    if ( !game.users.activeGM?.isSelf || !(("turn" in changed) || ("round" in changed)) ) return;
    const entry = combat.combatants.get(combat.previous?.combatantId), due = entry?.getFlag(ID, "turnNeeds");
    if ( !due ) return;
    await entry.unsetFlag(ID, "turnNeeds");
    if ( !due.met ) await Msg().create({ speaker: { alias: entry.name }, content: `<p>${esc(L("turn.unmet", { name: entry.name, item: due.item, needs: due.needs }))}</p>` });
  });
}
