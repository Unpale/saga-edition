/**
 * Missiles and torpedoes that hold a lock. One that was aimed and missed goes over its target, round in a wide loop, and waits off to one side for its
 * gunner's next turn; until then it is on the map: a token to be targeted and shot down like anything else (Reflex Defense 30, 10 hit points, in its
 * target's square), with a place of its own in the turn order, just before its gunner. On that turn it attacks by itself. One that misses again is gone.
 *
 *   The entry in the turn order holds the attack to come (flag "missile": what secondPass in module/gunnery.mjs asks for). The token is a "thing"
 *   (module/objects.mjs) of the same id, and knows its target (flag "missile"). Either one deleted takes the other with it: that is how a GM calls it off.
 *   The token is saved in the middle of its target, and follows it; that it flies three squares off is only drawn, by each client.
 *
 *   A hit can be answered until its damage is rolled (module/reactions.mjs, answerHit in module/gunnery.mjs), and so long the missile holds just short of
 *   its target: the first shot's as a picture on each client, by the "flight" of the shot on its card; a token's by the flag "closing". What the card
 *   says then (stands) sends it in or past.
 */
import { SAGA } from "./config.mjs";
import { relay, onRelay } from "./relay.mjs";
import { hear } from "./sounds.mjs";
import { burst } from "./blast.mjs";
import { turnTaker } from "./fleet.mjs";
import { isVehicle, occupantOf, occupantsOf } from "./vehicle.mjs";

const ID = "saga-edition", IMG = `systems/${ID}/icons/missile.svg`, CARD = `systems/${ID}/icons/missile-card.svg`, SIZE = 0.5, ALERT = 0xFF3B30;
const M = (key, data) => data ? game.i18n.format(`SAGA.Missile.${key}`, data) : game.i18n.localize(`SAGA.Missile.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const Msg = () => foundry.documents.ChatMessage.implementation;
const lookup = uuid => { try { return uuid ? fromUuidSync(uuid) : null; } catch { return null; } };
const first = () => !!game.users.activeGM?.isSelf;

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** Its count in the turn order: just before its gunner's. */
export const countBefore = initiative => Math.round(((initiative ?? 0) + 0.01) * 100) / 100;
/** What it has taken after one more hit, and whether that brings it down. */
export const takes = (taken, amount) => { const now = taken + Math.max(0, amount); return { taken: now, down: now >= SAGA.missile.hp }; };
/** How far from the middle of its target it waits: three squares off, from a bigger ship's edge. All in pixels. */
export const standoff = (size, grid) => size / 2 + grid * 2.5;
/** The first of these angles that keeps clear of those taken, or the one that is furthest from them. */
export function clear(angles, taken, gap = 0.4) {
  const room = a => Math.min(Math.PI, ...taken.map(b => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)))));
  return angles.find(a => room(a) >= gap) ?? angles.reduce((best, a) => (room(a) > room(best)) ? a : best);
}
/** Where one waits beside its target, as an angle from the way it was fired (dir): a right angle on one side or the other, then further back or forward. taken: where others are, as angles on the map. */
export const place = (taken, dir = 0) => clear([0, -0.45, -0.9, -1.35, 0.45, 0.9].flatMap(d => [1, -1].map(side => dir + side * (Math.PI / 2 + d))), taken) - dir;
/** Where a first shot holds short of its target, as an angle on the map: straight on its way (back: towards where it was fired), or fanned out beside others. */
export const fan = (taken, back) => clear([0, 0.5, -0.5, 1, -1, 1.5, -1.5].map(d => back + d), taken);
const chance = (seed, k) => { const v = Math.sin(k * 127.1 + seed * 311.7) * 43758.5453; return v - Math.floor(v); };
/** No two fly alike. bow: how far to one side its way bends, in squares; wide: the size of its loop, and so how far off it waits; aim: where on its target it strikes, -1 to 1. */
export const manner = seed => ({ bow: (0.35 + 0.55 * chance(seed, 1)) * (chance(seed, 2) < 0.5 ? -1 : 1), wide: 0.9 + 0.35 * chance(seed, 3), aim: chance(seed, 4) * 2 - 1 });
/** A way from one point to another that bends to one side and back. done: 0 to 1 of it; bow: how far it bends, in pixels (less on a short way). */
export function bent({ done, from, to, bow = 0 }) {
  const long = Math.hypot(to.x - from.x, to.y - from.y) || 1, dir = Math.atan2(to.y - from.y, to.x - from.x), most = long * 0.12, b = Math.max(-most, Math.min(most, bow)), aside = b * Math.sin(Math.PI * done) ** 2;
  return { x: from.x + (to.x - from.x) * done - Math.sin(dir) * aside, y: from.y + (to.y - from.y) * done + Math.cos(dir) * aside, heading: dir + Math.atan(b * Math.PI / long * Math.sin(2 * Math.PI * done)) };
}
/**
 * The way of one that misses: over its target to as far behind it as it will wait beside it, then three quarters of a circle round,
 * which ends at its place beside the target with its nose on it.
 * done: 0 to 1 of the way; from: where it was fired; centre: its target; off: how far off it waits; angle: its place; bow: how its way there bends.
 */
export function loop({ done, from, centre, off, angle, bow = 0 }) {
  const side = Math.sign(angle) || 1, away = Math.hypot(centre.x - from.x, centre.y - from.y), dir = Math.atan2(centre.y - from.y, centre.x - from.x), dx = Math.cos(dir), dy = Math.sin(dir);
  const line = away + off, at = done * (line + 1.5 * Math.PI * off);
  if ( at <= line ) return bent({ done: at / line, from, to: { x: from.x + dx * line, y: from.y + dy * line }, bow });
  const turn = (at - line) / off, ux = -dy * side, uy = dx * side, k = turn / (1.5 * Math.PI);
  const x = (dx + ux) * off + off * (Math.sin(turn) * dx - Math.cos(turn) * ux), y = (dy + uy) * off + off * (Math.sin(turn) * dy - Math.cos(turn) * uy);
  // (A place that is not at a right angle: the circle leans towards it all the way round.)
  const more = (angle - side * Math.PI / 2) * k * k * (3 - 2 * k), c = Math.cos(more), s = Math.sin(more);
  return { x: centre.x + x * c - y * s, y: centre.y + x * s + y * c, heading: dir + side * turn + more };
}
/** How it keeps its aim: every second a small correction to one side, made quickly and then held. seed: its own; now: ms. side: -1 to 1; lean: how hard it is turning. */
export function calibrate(seed, now) {
  // (Each at its own moment, not all together.)
  now += (seed * 137) % 1000;
  const n = Math.floor(now / 1000), t = Math.min(1, (now / 1000 - n) / 0.7), roll = k => chance(seed, k) * 2 - 1, a = roll(n), b = roll(n + 1);
  return { side: a + (b - a) * t * t * (3 - 2 * t), lean: (b - a) * Math.sin(Math.PI * t) / 2 };
}
/** What a shot's card says of it now: "open" (a hit that may still be answered), "hit" (its damage is rolled) or "miss". */
export function stands(flags) {
  const r = flags?.roll, v = r?.verdict;
  if ( flags?.vehicleShot?.negated || ((v?.kind === "attack") && ((r.natural === 1) || ((r.natural !== 20) && (r.total < v.defense)))) ) return "miss";
  return r?.damageRoll ? "hit" : "open";
}

/* -------------------------------------------- */
/*  The lock                                    */
/* -------------------------------------------- */

const dataOf = token => token?.flags?.[ID]?.missile ?? null;
export const isMissile = token => token?.flags?.[ID]?.thing?.kind === "missile";
/** The token a missile is after. */
export const quarryOf = token => token?.parent?.tokens.get(dataOf(token)?.target) ?? null;
const entriesOf = combat => combat?.combatants.filter(c => c.flags?.[ID]?.missile) ?? [];
const pendingOf = c => c.flags[ID].missile;
const targetOf = pending => { const t = pending.targets?.[0]; return game.scenes.get(t?.scene)?.tokens.get(t?.token) ?? null; };
const tokenOf = pending => { for ( const s of game.scenes ) { const t = s.tokens.find(x => isMissile(x) && (x.flags[ID].thing.id === pending.id)); if ( t ) return t; } return null; };
/** The started fight a shot is part of, whichever one this client has in view: its gunner's or its craft's, else the one where its target is. */
export function fightOfShot(pending) {
  const on = [...(game.combats ?? [])].filter(c => c.started), gunner = lookup(pending.gunner), vehicle = lookup(pending.vehicle), t = pending.targets?.[0];
  return (gunner ? on.find(c => c.combatants.some(x => x.actor === gunner)) : null) ?? (vehicle ? turnTaker(vehicle)?.parent : null) ?? on.find(c => c.combatants.some(x => t && (x.tokenId === t.token))) ?? on.find(c => t && (c.scene?.id === t.scene)) ?? null;
}
const mid = t => { const g = t.parent.grid.size, s = t._source ?? t; return { x: s.x + t.width * g / 2, y: s.y + t.height * g / 2 }; };
const spot = target => { const g = target.parent.grid.size, c = mid(target); return { x: Math.round(c.x - SIZE * g / 2), y: Math.round(c.y - SIZE * g / 2) }; };

/** A locked missile has missed: it stays on its target. Says whether it could: only in a fight. */
export async function holdLock(pending) {
  if ( !fightOfShot(pending) ) return false;
  return relay("missileLock", pending);
}

/** Where it was fired from, and which way: its place beside the target goes by that. */
const wayOf = (firer, target) => { if ( firer?.parent !== target.parent ) return { from: null, dir: 0 }; const a = mid(firer), b = mid(target); return { from: a, dir: Math.atan2(b.y - a.y, b.x - a.x) }; };

async function lock(pending) {
  const combat = fightOfShot(pending), vehicle = lookup(pending.vehicle), target = targetOf(pending), firer = pending.from ? game.scenes.get(pending.from.scene)?.tokens.get(pending.from.token) : null;
  // (Told so, whoever fired it gets the button for the second attack instead: see gunnery.mjs.)
  if ( !combat || !vehicle ) return false;
  const gunner = lookup(pending.gunner), taker = turnTaker(vehicle), by = combat.combatants.find(c => gunner && (c.actor === gunner)) ?? ((taker?.parent === combat) ? taker : null) ?? combat.combatant;
  const side = firer?.disposition ?? vehicle.prototypeToken.disposition;
  if ( target ) {
    const others = target.parent.tokens.filter(t => isMissile(t) && (dataOf(t).target === target.id)).map(t => (dataOf(t).dir ?? 0) + (dataOf(t).place ?? 0)), way = wayOf(firer, target);
    const { standInActor } = await import("./objects.mjs"), actor = await standInActor();
    await target.parent.createEmbeddedDocuments("Token", [{ actorId: actor.id, actorLink: false, name: M("name"), ...spot(target), width: SIZE, height: SIZE, elevation: target.elevation, sort: 100000, hidden: target.hidden, locked: true,
      disposition: side, displayName: CONST.TOKEN_DISPLAY_MODES.HOVER, displayBars: CONST.TOKEN_DISPLAY_MODES.NONE, texture: { src: IMG }, ...(target.level ? { level: target.level } : {}),
      flags: { [ID]: { thing: { kind: "missile", id: pending.id }, missile: { target: target.id, taken: 0, place: place(others, way.dir), ...way } } } }]);
  }
  await combat.createEmbeddedDocuments("Combatant", [{ name: M("entry", { name: target?.name ?? vehicle.name }), img: CARD, initiative: countBefore(by?.initiative),
    flags: { [ID]: { aware: true, missile: { ...pending, friend: vehicle.hasPlayerOwner || (side > 0) } } } }]);
}

const leaving = new Set();
/** Take one off the map and out of the turn order. how: "hit", "miss", "shot" or "" for no more ado. later: a turn is just beginning. */
async function remove(pending, how = "", later = false) {
  if ( leaving.has(pending.id) ) return;
  leaving.add(pending.id);
  try { await takeOff(pending, how, later); } finally { leaving.delete(pending.id); }
}
async function takeOff(pending, how, later) {
  const token = tokenOf(pending), entries = game.combats.contents.flatMap(c => entriesOf(c)).filter(c => pendingOf(c).id === pending.id);
  if ( token ) await token.delete({ sagaMissile: how || "gone" });
  for ( const c of entries ) {
    // (On its own turn: the turn passes on first. What the next turn begins with is saved with the turn's number in the order, so it is let finish before
    // this entry goes and the numbers change.)
    if ( c.parent.started && (c.parent.combatant === c) && (c.parent.combatants.size > 1) ) { await c.parent.nextTurn(); await new Promise(r => setTimeout(r, 1200)); }
    else if ( later ) await new Promise(r => setTimeout(r, 1200));
    if ( c.parent.combatants.has(c.id) ) await c.delete({ sagaMissile: true });
  }
}
const pendingFor = id => game.combats.contents.flatMap(c => entriesOf(c)).map(pendingOf).find(p => p.id === id) ?? { id };

const striking = new Set();
/** Its turn: it attacks again. A miss, and it is gone; a hit, and it closes in until the damage is rolled or the hit is turned aside. */
async function strike(combatant) {
  const pending = pendingOf(combatant), vehicle = lookup(pending.vehicle), target = targetOf(pending);
  if ( striking.has(pending.id) ) return;
  // (It has hit already, and nobody rolled the damage before its turn came.)
  if ( pending.struck ) return remove(pending, "hit");
  striking.add(pending.id);
  try {
    if ( !vehicle || !target?.actor || target.actor.statuses.has("dead") ) { await Msg().create({ speaker: { alias: M("name") }, content: `<p>${esc(M("lost"))}</p>` }); return await remove(pending, "miss"); }
    await new Promise(r => setTimeout(r, 800));
    // (Shot down or called off meanwhile.)
    if ( !combatant.parent?.combatants.has(combatant.id) ) return;
    const G = await import("./gunnery.mjs"), message = await G.secondPass(vehicle, pending), f = message?.flags?.[ID], r = f?.roll;
    const hit = !!r && (r.natural !== 1) && ((r.natural === 20) || (r.total >= (r.verdict?.defense ?? Infinity)));
    return hit ? await close(pending, message) : await remove(pending, "miss");
  }
  finally { striking.delete(pending.id); }
}

/** A hit that may still be answered: it closes in on its target, and what becomes of it is on that card. */
async function close(pending, message) {
  await tokenOf(pending)?.update({ [`flags.${ID}.missile.closing`]: true });
  for ( const c of game.combats.contents.flatMap(x => entriesOf(x)) ) if ( pendingOf(c).id === pending.id ) await c.update({ [`flags.${ID}.missile.struck`]: message.id });
}

/** What damage does to one, as a thing (module/objects.mjs). */
export const missileThing = {
  at: () => null,
  line: () => [],
  state: () => null,
  name: (scene, thing) => scene?.tokens.find(t => isMissile(t) && (t.flags[ID].thing.id === thing.id))?.name ?? "",
  async hurt(token, amount) {
    const r = takes(dataOf(token)?.taken ?? 0, amount), name = quarryOf(token)?.name ?? "";
    await Msg().create({ speaker: { alias: token.name }, content: `<div class="saga-effect-card"><p>${esc(M(r.down ? "down" : amount ? "hurt" : "unhurt", { name, amount, left: SAGA.missile.hp - r.taken }))}</p></div>` });
    if ( r.down ) return remove(pendingFor(token.flags[ID].thing.id), "shot");
    return token.update({ [`flags.${ID}.missile.taken`]: r.taken });
  }
};

/* -------------------------------------------- */
/*  The warning                                 */
/* -------------------------------------------- */

/** Everyone who is in a craft or runs it. */
const crewOf = actor => [actor, ...(isVehicle(actor) ? occupantsOf(actor) : [])];

/** The turn of a craft that is locked on: the alarm for its crew, and a word on what is coming. */
function warn(combat) {
  const who = combat.combatant?.actor;
  if ( !who ) return;
  const coming = entriesOf(combat).map(pendingOf).filter(p => { const a = targetOf(p)?.actor; return a && ((a === who) || (isVehicle(a) && (occupantOf(a, "pilot") === who))); });
  if ( !coming.length ) return;
  const craft = targetOf(coming[0]).actor, crew = crewOf(craft), players = crew.some(a => a.hasPlayerOwner);
  if ( game.user.isGM ? players : crew.some(a => a.isOwner) ) hear("missileLock");
  if ( !first() ) return;
  const lines = coming.map(p => `<p>${esc(M("coming", { from: lookup(p.vehicle)?.name ?? "?" }))}</p>`).join("");
  return Msg().create({ speaker: { alias: craft.name }, whisper: game.users.filter(u => u.isGM || crew.some(a => a.testUserPermission(u, "OWNER"))).map(u => u.id),
    content: `<div class="saga-effect-card"><h4>${esc(M("warning"))}</h4>${lines}<p>${esc(M("shootIt", { defense: SAGA.missile.reflex, hp: SAGA.missile.hp }))}</p></div>` });
}

/* -------------------------------------------- */
/*  On the map                                  */
/* -------------------------------------------- */

const seen = new Map(), alerts = new Map();
let drawing = false;
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches || !!game.settings.get("core", "photosensitiveMode");
// How fast it catches up with a target that moves away, in ms; how far it strays in keeping its aim, and how far short of its target it holds, in squares.
const CATCH = 700, STRAY = 0.3, SHORT = 0.9;
const seedOf = id => [...id].reduce((sum, c) => (sum * 31 + c.charCodeAt(0)) % 9973, 7);
/** Around a point it keeps to, with its nose on its target: where it is this moment. */
function homing(id, at, centre, grid) {
  const { side, lean } = still() ? { side: 0, lean: 0 } : calibrate(seedOf(id), Date.now()), heading = Math.atan2(centre.y - at.y, centre.x - at.x), aside = side * STRAY * grid;
  const x = at.x - Math.sin(heading) * aside, y = at.y + Math.cos(heading) * aside;
  return { x, y, heading: Math.atan2(centre.y - y, centre.x - x) + lean * 0.35 };
}

function tick() {
  const all = canvas?.ready ? canvas.tokens.placeables.filter(t => isMissile(t.document) && !t.destroyed && t.mesh) : [];
  if ( !all.length && !alerts.size ) { drawing = false; seen.clear(); return canvas.app?.ticker.remove(tick); }
  const now = performance.now(), quiet = still(), count = new Map();
  for ( const token of all ) {
    const d = dataOf(token.document), quarry = canvas.tokens.get(d.target);
    if ( !quarry ) continue;
    const g = canvas.grid.size, centre = quarry.center, size = Math.max(quarry.w, quarry.h), own = manner(seedOf(token.id)), off = standoff(size, g) * own.wide, angle = d.place ?? Math.PI / 2;
    let s = seen.get(token.id);
    if ( !s ) seen.set(token.id, s = { start: now, last: now });
    const dir = d.dir ?? 0;
    // Fired just now: over its target and round. (One that was here already when the map was opened is in its place.)
    if ( (s.start !== undefined) && (!d.from || quiet || d.closing) ) { s.start = undefined; s.base = s.at; }
    if ( s.start !== undefined ) {
      const long = Math.hypot(centre.x - d.from.x, centre.y - d.from.y) + off * (1 + 1.5 * Math.PI), t = Math.min(1, (now - s.start) / (1200 + 85 * long / g));
      const done = 1 - (1 - t) ** 1.6, p = loop({ done, from: d.from, centre, off, angle, bow: own.bow * g });
      s.at = p; s.done = done;
      if ( t >= 1 ) { s.start = undefined; s.base = { x: p.x, y: p.y }; s.eased = now; }
    }
    if ( s.start === undefined ) {
      const reach = d.closing ? size / 2 + g * SHORT : off, to = { x: centre.x + Math.cos(dir + angle) * reach, y: centre.y + Math.sin(dir + angle) * reach }, share = 1 - Math.exp((s.last - now) / CATCH);
      s.base = (s.base && !quiet) ? { x: s.base.x + (to.x - s.base.x) * share, y: s.base.y + (to.y - s.base.y) * share } : to;
      // (From the loop into its corrections without a jump.)
      const p = homing(token.id, s.base, centre, g), k = s.eased ? Math.min(1, (now - s.eased) / 900) : 1, straight = Math.atan2(centre.y - s.base.y, centre.x - s.base.x);
      s.at = { x: s.base.x + (p.x - s.base.x) * k, y: s.base.y + (p.y - s.base.y) * k, heading: straight + (p.heading - straight) * k };
      s.done = 1;
    }
    s.last = now;
    token.position.set(s.at.x - token.w / 2, s.at.y - token.h / 2);
    token.mesh.position.set(s.at.x, s.at.y);
    token.mesh.angle = Math.toDegrees(s.at.heading);
    // (The warning comes up once it has gone by.)
    if ( s.done > 0.45 ) count.set(quarry, (count.get(quarry) ?? 0) + 1);
  }
  for ( const [quarry, n] of count ) {
    let a = alerts.get(quarry.id);
    if ( !a || a.destroyed ) alerts.set(quarry.id, a = drawAlert(Math.min(Math.max(quarry.w, quarry.h) * 1.15, canvas.grid.size * 6)));
    const wave = quiet ? 0.6 : 0.5 + 0.5 * Math.sin(now / 420);
    a.visible = quarry.visible;
    a.position.set(quarry.center.x, quarry.center.y);
    // (Faint throughout: the ship under it stays in sight. Now and then it flickers, as projections do.)
    a.alpha = (quiet || ((now % 2700) > 90)) ? 0.4 + 0.35 * wave : 0.2;
    a.sign.scale.set(0.96 + 0.06 * wave);
    a.sweep.visible = !quiet; a.sweep.position.y = a.reach * (((now % 2200) / 1100) - 1);
    a.number.text = (n > 1) ? `${n}` : "!";
  }
  for ( const [id, a] of alerts ) if ( ![...count.keys()].some(q => q.id === id) ) { if ( !a.destroyed ) a.destroy({ children: true }); alerts.delete(id); }
}

/** The warning over a ship that is locked on: a projected screen, thin and see-through, a triangle in its frame with lines running down it. size: in pixels. */
function drawAlert(size) {
  const s = size / 2, thin = Math.max(1, size * 0.012), box = canvas.interface.addChild(new PIXI.Container());
  box.eventMode = "none"; box.zIndex = 1001;
  const tri = [0, -s * 0.66, s * 0.7, s * 0.54, -s * 0.7, s * 0.54], line = (g, width, alpha) => g.lineStyle({ width, color: ALERT, alpha, join: PIXI.LINE_JOIN.ROUND, cap: PIXI.LINE_CAP.ROUND });
  // The screen's lines, and the brighter one that runs down it.
  const lines = box.addChild(new PIXI.Graphics()), gap = Math.max(3, size / 26);
  for ( let y = -s; y < s; y += gap ) lines.beginFill(ALERT, 0.10).drawRect(-s, y, size, gap * 0.45).endFill();
  box.sweep = box.addChild(new PIXI.Graphics()); box.sweep.beginFill(ALERT, 0.10).drawRect(-s, -gap * 1.5, size, gap * 3).endFill().beginFill(0xFFB4AC, 0.35).drawRect(-s, -thin / 2, size, thin).endFill();
  box.reach = s - gap * 1.5;
  // Its corners.
  const frame = box.addChild(new PIXI.Graphics()), c = s * 0.26;
  for ( const [width, alpha] of [[thin * 4, 0.12], [thin * 1.4, 0.75]] ) { line(frame, width, alpha); for ( const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] ) frame.moveTo(x * (s - c), y * s).lineTo(x * s, y * s).lineTo(x * s, y * (s - c)); }
  // The triangle: a glow, a line, a second line within.
  box.sign = box.addChild(new PIXI.Container());
  const shape = box.sign.addChild(new PIXI.Graphics());
  shape.beginFill(ALERT, 0.10).drawPolygon(tri).endFill();
  for ( const [width, alpha] of [[thin * 9, 0.08], [thin * 5, 0.16], [thin * 2, 0.95]] ) line(shape, width, alpha).drawPolygon(tri);
  line(shape, thin, 0.45).drawPolygon(tri.map((v, k) => (k % 2) ? (v - s * 0.12) * 0.74 + s * 0.12 : v * 0.74));
  box.number = box.sign.addChild(new foundry.canvas.containers.PreciseText("!", new PIXI.TextStyle({ fontFamily: "Orbitron, Signika", fontWeight: "700", fontSize: size * 0.3, fill: 0xFFD2CC, dropShadow: true, dropShadowColor: ALERT, dropShadowBlur: size * 0.06, dropShadowDistance: 0 })));
  box.number.anchor.set(0.5); box.number.position.set(0, s * 0.2); box.number.alpha = 0.85;
  return box;
}

function draw() {
  if ( drawing || !canvas?.ready || !canvas.tokens.placeables.some(t => isMissile(t.document)) ) return;
  drawing = true;
  canvas.app.ticker.add(tick);
}

/** Whether one is on the map, so that its way to its target is drawn by its token. */
export const aloft = id => !!tokenOf({ id });
const turnTo = (a, b, k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;
/** Where a shot flies: from one token to another on the same map, or null where there is nothing to draw. */
export const course = (from, target) => (!from || (from.parent !== target?.parent) || isMissile(target)) ? null : { scene: target.parent.id, target: target.id, from: mid(from) };

/** One that misses, with no lock to hold: over its target, and gone. Drawn for everybody. */
export function flyBy(from, target) {
  const way = course(from, target), data = way && { ...way, id: foundry.utils.randomID(8) };
  if ( !data ) return;
  game.socket.emit(`system.${ID}`, { op: "missileFlight", data });
  flown(data);
}

function picture() {
  const sprite = canvas.interface.addChild(PIXI.Sprite.from(IMG));
  sprite.anchor.set(0.5); sprite.width = sprite.height = canvas.grid.size * SIZE; sprite.eventMode = "none"; sprite.zIndex = 1000;
  return sprite;
}

/** The last of its way: into its target, where it explodes, or over it and out of sight. */
function flown({ id, scene, target: quarry, from, hit = false }) {
  const target = (canvas?.ready && (canvas.scene.id === scene)) ? canvas.tokens.get(quarry) : null;
  if ( !target?.visible ) return;
  const g = canvas.grid.size, wide = Math.min(target.w, target.h), own = manner(seedOf(id ?? "")), mid = target.center, on = Math.atan2(mid.y - from.y, mid.x - from.x), aside = own.aim * wide * 0.2;
  const c = { x: mid.x - Math.sin(on) * aside, y: mid.y + Math.cos(on) * aside }, away = Math.hypot(c.x - from.x, c.y - from.y) || 1;
  // It strikes the hull on the side it comes from, and a bigger ship is a bigger blaze.
  const long = hit ? away - Math.min(wide * 0.22, away * 0.9) : away + g * 5, to = { x: from.x + (c.x - from.x) / away * long, y: from.y + (c.y - from.y) / away * long };
  const boom = () => { burst({ ...to, radius: Math.min(Math.max(wide * 0.5, g * 0.7), g * 2.5), back: Math.atan2(from.y - c.y, from.x - c.x), calm: still() }); hear("explosion"); };
  if ( still() ) return hit ? boom() : null;
  const ms = 260 + Math.min(1100, 85 * long / g), sprite = picture(), start = performance.now(), step = () => {
    if ( sprite.destroyed ) return canvas.app?.ticker.remove(step);
    const t = Math.min(1, (performance.now() - start) / ms), p = bent({ done: t ** 1.5, from, to, bow: own.bow * g });
    sprite.position.set(p.x, p.y); sprite.rotation = p.heading;
    if ( !hit ) sprite.alpha = Math.min(1, (1 - t) * 4);
    if ( t < 1 ) return;
    canvas.app.ticker.remove(step); sprite.destroy();
    if ( hit ) boom();
  };
  sprite.position.set(from.x, from.y); sprite.rotation = Math.atan2(to.y - from.y, to.x - from.x);
  canvas.app.ticker.add(step);
}

/** Shots that have hit and may still be answered: each holds just short of its target. By the id of the flight. */
const inbound = new Map();
function approach(flight) {
  const target = (canvas?.ready && (canvas.scene.id === flight.scene)) ? canvas.tokens.get(flight.target) : null;
  if ( !target?.visible || still() || inbound.has(flight.id) ) return;
  const { from } = flight, near = [...inbound.values()].filter(o => o.flight.target === flight.target).map(o => o.angle);
  for ( const t of canvas.scene.tokens ) if ( isMissile(t) && (dataOf(t).target === flight.target) && dataOf(t).closing ) near.push((dataOf(t).dir ?? 0) + dataOf(t).place);
  const angle = fan(near, Math.atan2(from.y - target.center.y, from.x - target.center.x)), own = manner(seedOf(flight.id)), sprite = picture(), start = performance.now(), one = { sprite, flight, angle, at: from }, step = () => {
    if ( sprite.destroyed || target.destroyed ) { canvas.app?.ticker.remove(step); if ( !sprite.destroyed ) sprite.destroy(); inbound.delete(flight.id); return; }
    const g = canvas.grid.size, c = target.center, away = Math.hypot(c.x - from.x, c.y - from.y) || 1, short = Math.min(Math.max(target.w, target.h) / 2 + g * SHORT, away * 0.6), to = { x: c.x + Math.cos(angle) * short, y: c.y + Math.sin(angle) * short }, way = Math.hypot(to.x - from.x, to.y - from.y);
    const t = Math.min(1, (performance.now() - start) / (350 + 110 * way / g)), base = bent({ done: 1 - (1 - t) ** 2, from, to, bow: own.bow * g });
    const p = homing(flight.id, base, c, g * t * 0.6);
    one.at = { x: p.x, y: p.y };
    sprite.position.set(p.x, p.y); sprite.rotation = turnTo(base.heading, p.heading, t ** 3);
  };
  one.stop = () => { canvas.app?.ticker.remove(step); if ( !sprite.destroyed ) sprite.destroy(); inbound.delete(flight.id); };
  inbound.set(flight.id, one);
  step(); canvas.app.ticker.add(step);
}
/** It is settled: in, or past. */
function release(flight, hit) {
  const one = inbound.get(flight.id), from = one?.at ?? flight.from;
  one?.stop();
  flown({ ...flight, from, hit });
}

/** A shot's card is made or changes: what its missile does. */
function onShot(message, changed = null) {
  const f = message.flags?.[ID], flight = f?.vehicleShot?.flight, now = f?.vehicleShot ? stands(f) : "", c = changed?.flags?.[ID];
  if ( !now || (changed && !c) ) return;
  // A first shot, and one with no token: a picture on every screen.
  if ( flight && !flight.up ) {
    if ( now === "open" ) { if ( c?.vehicleShot?.flight ) approach(flight); }
    else if ( inbound.has(flight.id) || !changed || c.roll?.damageRoll ) release(flight, now === "hit");
  }
  if ( !first() ) return;
  // One with a token: it is taken off, and that draws it.
  const p = game.combats.contents.flatMap(x => entriesOf(x)).map(pendingOf).find(x => flight ? (x.id === flight.id) : ((x.struck ?? x.message) === message.id));
  if ( !p ) return;
  if ( p.struck ) return (now === "open") ? null : remove(p, now);
  // The shot that missed hits after all (a Force Point, a reroll): it never came round. Its card gets the damage it had no place for.
  if ( !flight && (now !== "miss") && !striking.has(p.id) ) return close(p, message).then(() => message.update({ [`flags.${ID}.vehicleShot.kinds`]: ["hit"] }));
}

/* -------------------------------------------- */

export function registerMissiles() {
  onRelay("missileLock", lock);
  Hooks.once("ready", () => game.socket.on(`system.${ID}`, ({ op, data } = {}) => { if ( op === "missileFlight" ) flown(data); }));
  Hooks.on("canvasReady", () => {
    drawing = false; seen.clear(); alerts.clear();
    // (One that was there already is in its place.)
    for ( const t of canvas.tokens.placeables ) if ( isMissile(t.document) ) seen.set(t.id, { last: performance.now() });
    draw();
  });
  Hooks.on("canvasTearDown", () => { canvas.app?.ticker.remove(tick); for ( const one of [...inbound.values()] ) one.stop(); });
  Hooks.on("drawToken", draw);
  Hooks.on("updateCombat", (combat, changed, options) => {
    if ( !(("turn" in changed) || ("round" in changed)) || (options?.direction === -1) || !combat.started ) return;
    // A hit nobody answered or rolled the damage of in its turn: in it goes.
    for ( const one of [...inbound.values()] ) release(one.flight, true);
    const was = combat.combatants.get(combat.previous?.combatantId)?.flags?.[ID]?.missile;
    if ( first() && was?.struck ) remove(was, "hit", true);
    if ( combat.combatant?.flags?.[ID]?.missile ) return first() ? strike(combat.combatant) : null;
    return warn(combat);
  });
  Hooks.on("deleteToken", (token, options) => {
    if ( isMissile(token) ) {
      const at = seen.get(token.id)?.at, how = options.sagaMissile, d = dataOf(token);
      seen.delete(token.id);
      if ( at && (token.parent === canvas?.scene) && (how !== "gone") && how ) {
        if ( how === "shot" ) { burst({ x: at.x, y: at.y, radius: canvas.grid.size * 0.4, calm: still() }); hear("explosion"); }
        else flown({ id: token.id, scene: token.parent.id, target: d.target, from: at, hit: how === "hit" });
      }
      if ( first() && !how ) remove(pendingFor(token.flags[ID].thing.id));
    }
    else if ( first() ) for ( const m of token.parent.tokens.filter(t => isMissile(t) && (dataOf(t).target === token.id)) ) remove(pendingFor(m.flags[ID].thing.id));
  });
  Hooks.on("deleteCombatant", (c, options) => { const p = c.flags?.[ID]?.missile; if ( p && first() && !options.sagaMissile ) tokenOf(p)?.delete({ sagaMissile: "gone" }); });
  Hooks.on("deleteCombat", combat => { if ( first() ) for ( const c of entriesOf(combat) ) tokenOf(pendingOf(c))?.delete({ sagaMissile: "gone" }); });
  // Its target moves, and it goes along; is hidden or shown, and so is it.
  Hooks.on("updateToken", (token, changed) => {
    if ( !first() || isMissile(token) || !["x", "y", "hidden", "level", "elevation", "width", "height"].some(k => k in changed) ) return;
    const mine = token.parent.tokens.filter(t => isMissile(t) && (dataOf(t).target === token.id));
    if ( mine.length ) token.parent.updateEmbeddedDocuments("Token", mine.map(t => ({ _id: t.id, ...spot(token), hidden: token.hidden, elevation: token.elevation, ...(token.level ? { level: token.level } : {}) })), { animate: false, sagaPushed: true });
  });
  // Its target is destroyed: there is nothing left to strike.
  Hooks.on("updateActor", (actor, changed) => {
    if ( !first() || !(changed.system?.hp) || (actor.system.hp?.value > 0) ) return;
    for ( const p of game.combats.contents.flatMap(c => entriesOf(c)).map(pendingOf) ) if ( !striking.has(p.id) && (targetOf(p)?.actor === actor) ) remove(p);
  });
  Hooks.on("createChatMessage", message => onShot(message));
  Hooks.on("updateChatMessage", onShot);
  Hooks.on("deleteChatMessage", message => inbound.get(message.flags?.[ID]?.vehicleShot?.flight?.id)?.stop());
}
