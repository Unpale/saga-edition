/**
 * What guards a station beside its people: cameras that spot intruders, tripwires, trap rooms, power boxes, hidden doors and doors that crush.
 *
 * Cameras, tripwires and power boxes are entries among the scene's consoles (module/consoles.mjs): put on the map, shot and mended like them.
 *   camera  spots: what being seen does ("alarm", "tell" the GM, or nothing); pans: it turns, and is harder to slip past
 *   wire    a beam from {x, y} to `to`; sets: what breaking it does ("alarm", "tell", "zone:<region>", "bomb:<region>"); beams: how many
 *           more beside it; found: the players know of it
 *   power   whole: it feeds the whole map, not only what is near; off: cut; out: what went dead with it, to be put back
 *   heat    a heat sensor: reads a room (`room`, a region, or `far` squares round it with no wall between); five living beings or fewer are
 *           too few for it, each one more that comes in is one chance in ten more that it goes off; energy weapon fire and explosions set it off
 *   sonic   a sonic sensor: whoever moves within its reach makes a Stealth check or is heard; weapon fire and explosions set it off; hidden
 *           until found
 *   droid   a droid detector: a field from {x, y} to `to` that goes off when a droid passes through; passes: "station" lets the station's own by
 *           (all three: spots: "alarm", "tell" or nothing; off: shut down)
 *   A power box is also where a surge is sent from: its power out, and damage to what it feeds.
 * A trap room is a Region: flags.saga-edition.danger = { does: "hazard" | "alarm" | "tell", hazards: names, on, spares: "" | "party" | "others", seen }.
 * It strikes whoever comes in, and whoever starts a turn there, by its hazards' own fields (`inZone`, `alongside`, `avoids`, `scales`).
 *
 * Whoever may slip by is asked for the check on a card; the GM's client judges it, and again when the result is raised.
 */

import { sfx } from "./sounds.mjs";
import { SAGA } from "./config.mjs";
import { tokenIn } from "./standing.mjs";
import { relay, onRelay } from "./relay.mjs";
import { K, consolesOf, consoleOf, changeConsole, deleteConsole, breakConsole, dcOf, stationOf, soundAlarm, silenceAlarm, pickPoint, switchLights, besideConsole, sitter, toGM, toAll } from "./consoles.mjs";
import { camerasOf, eyeOf, seesOf } from "./cameras.mjs";
import { spaceOf } from "./cover.mjs";
import { hazardAttack, hazardByName, plain, applyHazard } from "./hazards.mjs";
import { challengeDc } from "./challenge.mjs";
import { pathOf, hiddenCharges, explode, revealCharge } from "./explosives.mjs";
import { nearSnare, spring, takeDown } from "./snares.mjs";

const ID = "saga-edition";
const D = (key, data) => data ? game.i18n.format(`SAGA.Danger.${key}`, data) : game.i18n.localize(`SAGA.Danger.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const Msg = () => foundry.documents.ChatMessage.implementation;
const isGM = () => !!game.users.activeGM?.isSelf;
/** Whom the station is on the watch for. */
const intruder = token => !!token.actor?.hasPlayerOwner;

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

const side = (a, b, p) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
/** Whether two stretches cross or touch. */
export function crosses(a, b, c, d) {
  const s1 = side(a, b, c), s2 = side(a, b, d), s3 = side(c, d, a), s4 = side(c, d, b);
  if ( !s1 && !s2 && !s3 && !s4 ) return Math.max(Math.min(a.x, b.x), Math.min(c.x, d.x)) <= Math.min(Math.max(a.x, b.x), Math.max(c.x, d.x)) && Math.max(Math.min(a.y, b.y), Math.min(c.y, d.y)) <= Math.min(Math.max(a.y, b.y), Math.max(c.y, d.y));
  return (s1 * s2 <= 0) && (s3 * s4 <= 0);
}

/** Whether a point is in a cone of so many degrees and so far, that looks along `dir`. */
export function inView(eye, dir, angle, far, p) {
  const d = Math.hypot(p.x - eye.x, p.y - eye.y);
  if ( d > far ) return false;
  const off = Math.abs((((Math.atan2(p.y - eye.y, p.x - eye.x) * 180 / Math.PI) - dir + 540) % 360) - 180);
  return off <= angle / 2;
}

/** Whether a stretch goes through a space, not merely along its edge: `least` is the share of the space on either side that must be left of it. */
export function through(space, [x1, y1, x2, y2], least = 0.1) {
  const mx = space.w * least, my = space.h * least, r = { l: space.x + mx, r: space.x + space.w - mx, t: space.y + my, b: space.y + space.h - my }, a = { x: x1, y: y1 }, b = { x: x2, y: y2 };
  if ( [a, b].some(p => (p.x > r.l) && (p.x < r.r) && (p.y > r.t) && (p.y < r.b)) ) return true;
  const c = [{ x: r.l, y: r.t }, { x: r.r, y: r.t }, { x: r.r, y: r.b }, { x: r.l, y: r.b }];
  return c.some((p, i) => crosses(a, b, p, c[(i + 1) % 4]));
}

/** A hazard's figures at a station of another challenge level than it was written for: its attack, the average of its damage (half the level), and the checks that are one of the station's difficulties. */
export function atLevel(h, cl) {
  if ( !h.scales || !h.cl || (cl === h.cl) ) return h;
  const more = Math.floor(cl / 2) - Math.floor(h.cl / 2), how = dc => SAGA.challenge.difficulties.find(d => challengeDc(h.cl, d) === dc);
  return { ...h, cl, attack: Number.isFinite(h.attack) ? h.attack + cl - h.cl : h.attack, damage: h.damage && more ? `${h.damage} ${more < 0 ? "-" : "+"} ${Math.abs(more)}` : h.damage,
    skills: (h.skills ?? []).map(s => how(s.dc) ? { ...s, dc: challengeDc(cl, how(s.dc)) } : s) };
}

/** Whether a heat sensor goes off as one more living being comes into its room: never with `free` or fewer in it, else on a die roll of no more than how many are over. */
export function heatTrips(count, roll, { free = 5 } = {}) {
  return (count > free) && (roll <= (count - free));
}

/** The energy damage of a surge: what a hazard of the station is expected to deal (10 + half its challenge level). */
export const surgeDamage = (cl, base = 10) => base + Math.floor((Number(cl) || 0) / 2);

/* -------------------------------------------- */
/*  Power                                       */
/* -------------------------------------------- */

const boxes = scene => consolesOf(scene).filter(c => c.kind === "power"), isOut = c => !!(c.off || c.broken);
const feeds = (scene, box, p) => box.whole || (Math.hypot(p.x - box.x, p.y - box.y) <= SAGA.consoleNear * scene.grid.size);
/** Whether there is no power at a point of the map. */
export const powerless = (scene, p) => boxes(scene).some(b => isOut(b) && feeds(scene, b, p));
const doorAt = w => ({ x: (w.c[0] + w.c[2]) / 2, y: (w.c[1] + w.c[3]) / 2 });
/** (A wooden door has nothing to feed.) */
const driven = w => (w.door > 0) && (w.flags?.[ID]?.wall?.kind !== "woodenDoor");

/** What a box feeds goes dead with it, and comes back with it. */
async function balancePower(scene) {
  for ( const { id } of boxes(scene) ) await changeConsole(scene, id, async box => {
    const out = isOut(box);
    if ( out === !!box.out ) return;
    if ( out ) {
      box.out = true;
      // (With no lamps drawn near it, one that feeds only its surroundings leaves the map's own light alone.)
      if ( !box.dark && (box.whole || scene.lights.some(l => !l.hidden && feeds(scene, box, l))) ) await switchLights(scene, box);
      const doors = scene.walls.filter(w => driven(w) && !w.flags?.[ID]?.unpowered && feeds(scene, box, doorAt(w)));
      if ( doors.length ) await scene.updateEmbeddedDocuments("Wall", doors.map(w => ({ _id: w.id, [`flags.${ID}.unpowered`]: true })));
      await toAll(D("powerOut"));
    } else {
      box.out = null;
      if ( box.dark ) await switchLights(scene, box);
      const doors = scene.walls.filter(w => w.flags?.[ID]?.unpowered && feeds(scene, box, doorAt(w)) && !boxes(scene).some(b => (b.id !== box.id) && isOut(b) && feeds(scene, b, doorAt(w))));
      if ( doors.length ) await scene.updateEmbeddedDocuments("Wall", doors.map(w => ({ _id: w.id, [`flags.${ID}.unpowered`]: false })));
      await toAll(D("powerBack"));
    }
  });
  // Nobody goes on talking to a dead screen.
  for ( const c of consolesOf(scene) ) if ( c.talk && powerless(scene, c) ) relay("consoleLeave", { scene: scene.id, id: c.id });
}

/* -------------------------------------------- */
/*  Checks: asked for on a card, then judged    */
/* -------------------------------------------- */

const post = (content, { actor = null, gm = true, by = "" } = {}) => Msg().create({ speaker: { alias: by || D("title") }, content: `<div class="saga-effect-card">${content}</div>`,
  whisper: [...new Set([...(gm ? Msg().getWhisperRecipients("GM") : []), ...(actor ? game.users.filter(u => actor.testUserPermission(u, "OWNER")) : [])].map(u => u.id))] });
const button = (attrs, icon, label) => `<button type="button" ${attrs}><i class="fa-solid ${icon}" inert></i> ${esc(label)}</button>`;

/** Whoever noticed a snare may step over it. */
export const askSnare = (scene, wire, token) => ask(token, D("snareNear", { name: token.name }), "acrobatics", `danger:${scene.id}:wire:${wire.id}:${token.id}`, D("snareTitle"));

/** Ask whoever plays it for a check: its call says what for. The GM may also say that it is caught. */
const ask = (token, text, skill, call, by = "") => post(`<p>${esc(text)}</p>${button(`data-saga-slip="${esc(call)}" data-by="${esc(by)}" data-skill="${skill}" data-actor="${token.actor.uuid}"`, "fa-dice-d20", game.i18n.localize(`SAGA.Skill.${skill}`))}
  ${button(`data-saga-caught="${esc(call)}"`, "fa-bolt", D("noCheck"))}`, { actor: token.actor, by });

async function rollCheck(actor, skill, call, flavor) {
  // A craft: whoever flies it, with what the craft adds. Its call goes on the card once it is made (`craftCheck`; less: what a protrusion beside it takes off).
  if ( actor.type === "vehicle" ) {
    const V = await import("./vehicle.mjs"), crew = V.crewNumbers(actor, V.occupantOf(actor, "pilot"));
    const r = await V.crewCheck(actor, crew, { skill, role: "pilot", extra: (skill === "pilot") ? (crew.handling ?? 0) : 0, title: `${game.i18n.localize(`SAGA.Skill.${skill}`)}: ${flavor}` });
    if ( r?.message ) await r.message.update({ [`flags.${ID}.craftCheck`]: { call, total: r.total, less: r.harder ?? 0 } });
    return r?.message ?? null;
  }
  const { promptCheck } = await import("./rolls.mjs"), s = actor.system.skills?.[skill];
  return s ? promptCheck(actor, { mod: s.total ?? 0, flavor: `${game.i18n.localize(`SAGA.Skill.${skill}`)}: ${flavor}`, targets: [`skill.${skill}`, "skill.all"], untrained: !s.trained,
    use: { call, resolve: () => ({ dc: null, notes: [], outcome: null, gains: null }) } }) : null;
}

/** Totals judged and failed, by message: one raised afterwards is judged again. */
const failed = new Map();
async function judge(message, again = false) {
  const own = message.flags?.[ID]?.roll, craft = message.flags?.[ID]?.craftCheck, r = craft ? { ...own, call: craft.call, total: (own?.total ?? craft.total) - craft.less } : own;
  if ( !isGM() || !r || !Number.isFinite(r.total) ) return;
  if ( (r.tags ?? []).includes(SAGA.searchUse) ) return searched(message, r);
  const [what, sceneId, kind, id, tokenId, i] = String(r.call ?? "").split(":");
  if ( (what !== "danger") || (again && !(r.total > (failed.get(message.id)?.total ?? Infinity))) ) return;
  const scene = game.scenes.get(sceneId), token = scene?.tokens.get(tokenId), name = token?.name ?? message.speaker?.alias ?? "", before = failed.get(message.id);
  if ( !scene ) return;
  const con = consoleOf(scene, id), dc = (kind === "camera") ? dcOf(scene, con?.pans ? "hard" : "moderate") : (kind === "wire") ? wireDc(scene, con) : (kind === "cut") ? dcOf(scene, con?.off ? "moderate" : "medium")
    : (kind === "unnode") ? dcOf(scene, SAGA.consoles.node.cut) : (kind === "sonic") ? dcOf(scene, SAGA.sensors.sonic.avoid) : (kind === "unsensor") ? dcOf(scene, SAGA.sensors[con?.kind]?.cut ?? "hard") : (kind === "surge") ? dcOf(scene, SAGA.sensors.surge.how) : (kind === "hand") ? (handOf(id)?.dc ?? NaN) : (kind === "unwire") ? dcOf(scene, "easy") : (kind === "force") ? SAGA.forceUnpowered : (kind === "zone") ? (await zoneHazards(scene, zoneOf(scene, id)))[Number(i)]?.system.skills.find(s => s.avoids)?.dc : NaN;
  // (Gone since: sprung by another, or taken down.)
  if ( !con && ["camera", "wire", "cut", "unwire", "unnode", "sonic", "unsensor", "surge"].includes(kind) ) return;
  if ( !Number.isFinite(dc) ) return;
  const ok = r.total >= dc;
  if ( ok ) failed.delete(message.id); else failed.set(message.id, { total: r.total, alarm: before?.alarm ?? false });
  if ( ok && before && ["camera", "wire", "zone", "sonic", "hand"].includes(kind) ) {
    // It was judged as failed already: an alarm of this alone is called off, the rest is the GM's.
    if ( before.alarm && (stationOf(scene).alarm?.id === before.alarm) ) await silenceAlarm(scene);
    return toGM(D("afterAll", { name }));
  }
  if ( !ok && before ) return;
  if ( kind === "cut" ) return ok ? changeConsole(scene, id, c => { c.off = !c.off; }) : toAll(D("cutFailed", { name, what: con.name }));
  // A surge sent through a power box: the power is out, and what the box feeds takes the damage a hazard of the station deals, whatever its damage reduction.
  if ( kind === "surge" ) return ok ? surge(scene, con, name) : toAll(D("cutFailed", { name, what: con.name }));
  // A sensor shut down by hand. A slip with a heat sensor is an alarm, as with a room's sensor nodes.
  if ( kind === "unsensor" ) {
    if ( ok ) { if ( before?.alarm && (stationOf(scene).alarm?.id === before.alarm) ) await silenceAlarm(scene); await changeConsole(scene, id, c => { c.off = true; }); return toAll(D("sensorCut", { name, what: con.name })); }
    await toAll(D("cutFailed", { name, what: con.name }));
    if ( con.kind !== "heat" ) return;
    const had = stationOf(scene).alarm?.id;
    await toGM(D("nodeAlarm", { name, what: con.name })); await soundAlarm(scene, SAGA.camera.alarm);
    const now = stationOf(scene).alarm?.id; if ( now && (now !== had) && !had ) failed.get(message.id).alarm = now;
    return;
  }
  // A room's sensor nodes: their power cut, its sensors are down at once; tampering that fails sets off the sensor alarm.
  if ( kind === "unnode" ) {
    if ( ok ) { if ( before?.alarm && (stationOf(scene).alarm?.id === before.alarm) ) await silenceAlarm(scene); await changeConsole(scene, id, c => { c.off = true; }); await toGM(D("nodeCutGM", { name, what: con.name })); return toAll(D("nodeCut", { name })); }
    const had = stationOf(scene).alarm?.id;
    await toAll(D("cutFailed", { name, what: con.name })); await toGM(D("nodeAlarm", { name, what: con.name })); await soundAlarm(scene, SAGA.camera.alarm);
    const now = stationOf(scene).alarm?.id; if ( now && (now !== had) && !had ) failed.get(message.id).alarm = now;
    return;
  }
  if ( kind === "unwire" ) return ok ? (con.snare ? deleteConsole(scene, id) : changeConsole(scene, id, c => { c.broken = "cut"; })).then(() => toAll(D(con.snare ? "snareCut" : "wireCut", { name }), con.snare ? D("snareTitle") : "")) : toAll(D("cutFailed", { name, what: con.name }));
  if ( kind === "force" ) { if ( ok ) await scene.walls.get(id)?.update({ ds: CONST.WALL_DOOR_STATES.OPEN }, { sagaConsole: true }); return toAll(D(ok ? "forced" : "notForced", { name })); }
  // (Signed by what was slipped: the wire, the hazard itself, the sensor.)
  const signed = (kind === "zone") ? ((zoneOf(scene, id) ? (await zoneHazards(scene, zoneOf(scene, id)))[Number(i)] : null)?.name ?? "") : (kind === "hand") ? (handOf(id)?.hazard?.name ?? "") : "";
  if ( ok ) return post(`<p>${esc(D((kind === "wire") && con?.snare ? "slipped.snare" : `slipped.${kind}`, { name }))}</p>`, { actor: token?.actor, by: con?.snare ? D("snareTitle") : signed });
  await caught(scene, kind, id, tokenId, i, message.id);
}

/** What was asked of somebody before a hazard used by hand: kept on the card that asks. */
const handOf = id => game.messages.find(m => m.flags?.[ID]?.hand?.id === id)?.flags[ID].hand ?? null;

/**
 * A station's hazard used by hand (from its sheet or a compendium, not by a trap room): the GM says the station's challenge level, which
 * its attack, damage and checks then go by, and whoever may avoid it is asked for that check before it strikes.
 * @returns {Promise<{system: object, asked: boolean}|null>} null: called off
 */
export async function byHand(hazard, tokens) {
  let system = hazard.system;
  const scene = tokens[0]?.parent ?? canvas?.scene;
  if ( system.scales ) {
    const st = (scene && consolesOf(scene).length) ? stationOf(scene) : null, was = st ? st.cl + SAGA.consoleAlert[st.alert] : (system.cl || 1);
    const cl = await foundry.applications.api.DialogV2.prompt({ window: { title: hazard.name }, classes: ["saga", "saga-roll-window"], position: { width: 380 }, rejectClose: false,
      content: `<div class="saga-roll-dialog"><div class="form-group"><label>${esc(D("handLevel"))}</label><div class="form-fields"><input type="number" name="cl" min="1" max="20" step="1" value="${was}" autofocus></div></div></div>`,
      ok: { label: D("handGo"), callback: (event, button) => Number(button.form.elements.cl.value) } });
    if ( !(cl >= 1) ) return null;
    system = atLevel(system, cl);
  }
  const way = (system.skills ?? []).find(s => s.avoids);
  if ( !way || !scene ) return { system, asked: false };
  for ( const t of tokens ) {
    const id = foundry.utils.randomID(), card = await ask(t, D("zoneNear", { name: t.name, what: hazard.name }), way.skill, `danger:${scene.id}:hand:${id}:${t.id}`, hazard.name);
    await card?.setFlag(ID, "hand", { id, dc: way.dc, hazard: { ...hazard, system: { ...system, area: "" } } });
  }
  return { system, asked: true };
}

/** What there is no slipping past happens. */
async function caught(scene, kind, id, tokenId, i, messageId = "") {
  const token = scene.tokens.get(tokenId), name = token?.name ?? "", con = consoleOf(scene, id);
  if ( kind === "zone" ) { const z = zoneOf(scene, id), h = z ? (await zoneHazards(scene, z))[Number(i)] : null; return (h && token) ? hazardAttack(h, { tokens: [token], trap: true }) : null; }
  if ( kind === "hand" ) { const h = handOf(id)?.hazard; return (h && token) ? hazardAttack(h, { tokens: [token], trap: true }) : null; }
  if ( !con ) return;
  const had = stationOf(scene).alarm?.id;
  if ( kind === "camera" ) { sfx("spotted", { gm: true }); await toGM(D("spotted", { name, what: con?.name ?? "" })); if ( con?.spots === "alarm" ) await soundAlarm(scene, SAGA.camera.alarm); }
  if ( kind === "wire" ) await (con?.snare ? spring(scene, con, token) : sets(scene, con, name));
  if ( kind === "sonic" ) await trips(scene, con, D("sonicHeard", { name, what: con.name }));
  const now = stationOf(scene).alarm?.id;
  if ( failed.has(messageId) && now && (now !== had) && !had ) failed.get(messageId).alarm = now;
}

/* -------------------------------------------- */
/*  Cameras and tripwires                       */
/* -------------------------------------------- */

/** Whether a wall stands between two points. (By the scene's data: the GM may be looking at another map.) */
const walled = (scene, a, b) => scene.walls.some(w => w.sight && !((w.door > 0) && (w.ds === CONST.WALL_DOOR_STATES.OPEN)) && crosses(a, b, { x: w.c[0], y: w.c[1] }, { x: w.c[2], y: w.c[3] }));
/** Whether there is light at a point. (The lights are only known on the map that is looked at.) */
const lit = (scene, p) => (scene.environment.darknessLevel < 0.75) || (scene !== canvas?.scene) || !!canvas.effects?.testInsideLight?.({ ...p, elevation: 0 });
const watches = (scene, cam) => ["alarm", "tell"].includes(cam.spots) && !cam.broken && !powerless(scene, cam) && !consolesOf(scene).some(c => (c.cameras === false) && camerasOf(scene, c).some(x => x.id === cam.id));
function sees(scene, cam, p) {
  const eye = eyeOf(scene, cam);
  return inView(eye, cam.dir ?? 90, SAGA.camera.angle, (seesOf(cam) + 0.5) * scene.grid.size, p) && !walled(scene, eye, p) && (cam.night || lit(scene, p));
}
const wireDc = (scene, wire) => wire?.snare ? SAGA.wire.avoid : dcOf(scene, "easy") + SAGA.wire.each * Math.min(SAGA.wire.most, Number(wire?.beams) || 0);

/** A beam is broken: what it sets off. */
async function sets(scene, wire, name) {
  if ( !wire || wire.broken ) return;
  const [what, id] = String(wire.sets ?? "tell").split(":");
  await changeConsole(scene, wire.id, c => { c.found = true; });
  sfx("trap", { scene });
  await toAll(D("tripped", { name }));
  if ( what === "alarm" ) return soundAlarm(scene, SAGA.camera.alarm);
  const region = id ? scene.regions.get(id) : null;
  if ( (what === "bomb") && region ) return explode(region);
  if ( (what === "zone") && region ) { await region.update({ [`flags.${ID}.danger.on`]: true }); for ( const t of inside(scene, region) ) await strike(scene, region, t, "enter"); return; }
  return toGM(D("trippedTell", { name, what: wire.name }));
}

/* -------------------------------------------- */
/*  Heat and sonic sensors, droid detectors     */
/* -------------------------------------------- */

const senses = (scene, con) => !con.off && !con.broken && !powerless(scene, con) && ["alarm", "tell"].includes(con.spots ?? "alarm");
const isDroid = token => !!token.actor?.system?.hasDroidSystems;
// (One modified so as to be masked from detectors, by the rule "detectorMasked" on something of its own, is read by a detector as machinery like any other.)
const readAsDroid = token => isDroid(token) && !token.actor.system.rules?.has?.("detectorMasked");
/** Whether a point is in what a room's sensor reads: its region, or within its reach with no wall between. p: a point, or the middle of `token`. */
function reads(scene, con, p, token = null) {
  const region = con.room ? scene.regions.get(con.room) : null;
  if ( region ) return token ? within(region, p, token) : region.testPoint({ x: p.x, y: p.y, elevation: 0 });
  return (Math.hypot(p.x - con.x, p.y - con.y) <= ((Number(con.far) || SAGA.sensors[con.kind].far) + 0.5) * scene.grid.size) && !walled(scene, con, p);
}
/** A sensor goes off: the security room is told, and the alarm sounds where the sensor is set to sound it. */
async function trips(scene, con, text) {
  sfx("spotted", { gm: true });
  await toGM(text);
  if ( con.spots === "alarm" ) await soundAlarm(scene, SAGA.camera.alarm);
}
/** Weapon fire or an explosion at a point: a heat sensor that reads it goes off (energy weapons and explosives), and so does a sonic sensor. */
async function noiseAt(scene, p, { heat = false, source = "" } = {}) {
  if ( stationOf(scene).alarm ) return;
  for ( const con of consolesOf(scene) ) {
    if ( !["heat", "sonic"].includes(con.kind) || !senses(scene, con) || !reads(scene, con, p) || ((con.kind === "heat") && !heat) ) continue;
    await trips(scene, con, D((con.kind === "heat") ? "heatFire" : "sonicNoise", { what: con.name, source }));
  }
}
/** An attack was rolled: fire from an energy weapon is warmth to a heat sensor, and any shot is noise to a sonic one. */
async function fired(message) {
  const r = message.flags?.[ID]?.roll;
  if ( !isGM() || !r?.card?.attack || !r.item || !r.actor ) return;
  const actor = fromUuidSync(r.actor), weapon = actor?.items?.get(r.item), token = actor ? tokenIn(actor) : null, scene = token?.parent;
  if ( !weapon || !scene || !consolesOf(scene).some(c => ["heat", "sonic"].includes(c.kind)) ) return;
  const energy = [weapon.system.damageType, weapon.system.damageTypeAlt].includes("energy");
  if ( !energy && !weapon.system.ranged ) return;
  return noiseAt(scene, middle(token), { heat: energy, source: D(energy ? "energyFire" : "weaponFire") });
}
/** A surge through a power box. */
async function surge(scene, box, name) {
  const st = stationOf(scene), damage = surgeDamage(st.cl + SAGA.consoleAlert[st.alert], SAGA.sensors.surge.base);
  const fed = consolesOf(scene).filter(c => (c.id !== box.id) && (c.kind !== "power") && !c.broken && feeds(scene, box, c));
  await changeConsole(scene, box.id, c => { c.off = true; });
  for ( const c of fed ) await breakConsole(scene, c.id, "ion");
  await toAll(D("surged", { name, what: box.name, damage }));
  return toGM(D("surgedGM", { what: box.name, damage, broken: fed.map(c => c.name).join(", ") || D("nothingBroken") }));
}

/** A token has moved: past cameras, through beams, into trap rooms. The GM's client. */
async function moved(token, movement) {
  if ( !isGM() || !token.actor ) return;
  const scene = token.parent, g = scene.grid.size, half = { x: token.width * g / 2, y: token.height * g / 2 }, path = pathOf(movement, g).map(p => ({ x: p.x + half.x, y: p.y + half.y }));
  if ( path.length < 2 ) return;
  const list = consolesOf(scene).filter(c => !c.level || !token.level || (c.level === token.level)), sneaks = intruder(token) && !token.hidden && !stationOf(scene).alarm;
  // (While the alarm sounds, being seen once more changes nothing.)
  if ( sneaks ) for ( const cam of list ) {
    if ( (cam.kind !== "camera") || !watches(scene, cam) || sees(scene, cam, path[0]) || !path.some(p => sees(scene, cam, p)) ) continue;
    await ask(token, D("cameraNear", { name: token.name }), "acrobatics", `danger:${scene.id}:camera:${cam.id}:${token.id}`);
  }
  for ( const wire of list ) {
    if ( wire.snare ) { if ( !wire.broken ) await nearSnare(scene, wire, token, path); continue; }
    if ( (wire.kind !== "wire") || wire.broken || !wire.to || powerless(scene, wire) || (!intruder(token) && !wire.anyone) || !path.some((p, i) => i && crosses(path[i - 1], p, wire, wire.to)) ) continue;
    const call = `danger:${scene.id}:wire:${wire.id}:${token.id}`;
    if ( !wire.found ) {
      // Unseen: a sharp eye catches it at the last moment.
      const roll = await new foundry.dice.Roll("1d20 + @b", { b: token.actor.system.skills?.perception?.total ?? 0 }).evaluate();
      if ( roll.total < dcOf(scene, "heroic") ) { await sets(scene, wire, token.name); continue; }
      await changeConsole(scene, wire.id, c => { c.found = true; });
    }
    await ask(token, D("wireNear", { name: token.name }), "acrobatics", call);
  }
  // A heat sensor: one more living being in its room. Droids do not warm it.
  const end = path.at(-1), alive = t => t.actor && !isDroid(t) && !t.actor.statuses?.has("dead");
  if ( alive(token) && !stationOf(scene).alarm ) for ( const con of list ) {
    if ( (con.kind !== "heat") || !senses(scene, con) || reads(scene, con, path[0], token) || !reads(scene, con, end, token) ) continue;
    const count = scene.tokens.filter(t => alive(t) && ((t.id === token.id) || reads(scene, con, middle(t), t))).length, free = SAGA.sensors.heat.free;
    if ( count <= free ) continue;
    const roll = await new foundry.dice.Roll(`1d${SAGA.sensors.heat.die}`).evaluate(), went = heatTrips(count, roll.total, { free });
    if ( went ) await trips(scene, con, D("heatTrip", { what: con.name, n: count, roll: roll.total, over: count - free }));
    else await toGM(D("heatQuiet", { what: con.name, n: count, roll: roll.total, over: count - free }));
  }
  // A sonic sensor: whoever moves within its reach is heard, unless a Stealth check says otherwise.
  if ( !token.hidden && !stationOf(scene).alarm ) for ( const con of list ) {
    if ( (con.kind !== "sonic") || !senses(scene, con) || (!intruder(token) && !con.anyone) || !path.slice(1).some(p => reads(scene, con, p, token)) ) continue;
    await ask(token, D("sonicNear", { name: token.name }), "stealth", `danger:${scene.id}:sonic:${con.id}:${token.id}`);
  }
  // A droid detector: a droid through its field. One the station lets by carries what the detector knows.
  if ( readAsDroid(token) ) for ( const con of list ) {
    if ( (con.kind !== "droid") || !con.to || !senses(scene, con) || ((con.passes === "station") && !intruder(token)) || !path.some((p, i) => i && crosses(path[i - 1], p, con, con.to)) ) continue;
    await trips(scene, con, D("droidSeen", { name: token.name, what: con.name }));
  }
  for ( const region of zonesOf(scene) ) if ( !within(region, path[0], token) && path.some(p => within(region, p, token)) ) await strike(scene, region, token, "enter");
}

/* -------------------------------------------- */
/*  Trap rooms                                  */
/* -------------------------------------------- */

export const zoneData = region => region?.flags?.[ID]?.danger ?? null;
export const zonesOf = scene => scene ? scene.regions.filter(r => zoneData(r)) : [];
const zoneOf = (scene, id) => { const r = scene.regions.get(id); return zoneData(r) ? r : null; };
const middleOf = region => { const s = region.shapes[0]; return { x: s.x + (s.width ?? 0) / 2, y: s.y + (s.height ?? 0) / 2 }; };
/** Any square of a token's space whose middle is in the region. p: the middle of the token. */
function within(region, p, token) {
  const g = region.parent.grid.size, w = Math.max(1, Math.round(token.width)), h = Math.max(1, Math.round(token.height)), elevation = token.elevation ?? 0;
  for ( let i = 0; i < w; i++ ) for ( let j = 0; j < h; j++ ) if ( region.testPoint({ x: p.x + (i - (w - 1) / 2) * g, y: p.y + (j - (h - 1) / 2) * g, elevation }) ) return true;
  return false;
}
const middle = token => { const s = spaceOf(token); return { x: s.x + s.w / 2, y: s.y + s.h / 2 }; };
/** The hazards of the zones a token is in that are switched on, by name. */
export const hazardNamesAt = token => zonesOf(token?.parent).filter(r => zoneData(r).on && (zoneData(r).does === "hazard") && within(r, middle(token), token)).flatMap(r => zoneData(r).hazards ?? []);
const inside = (scene, region) => scene.tokens.filter(t => t.actor && within(region, middle(t), t));
/** Which way the trap room a token is in flows, in degrees (0 east, 90 south). Null: none does. */
export function flowAt(token) {
  const t = token?.document ?? token, r = zonesOf(t?.parent).find(x => zoneData(x).on && ![null, undefined, ""].includes(zoneData(x).flow) && within(x, middle(t), t));
  return r ? Number(zoneData(r).flow) : null;
}
/** What the hazards of a trap room make of its ground: kept on the room, so that a move can be priced without looking them up. */
export const groundFrom = hazards => ({ rough: hazards.some(h => !!h.rough), with: hazards.find(h => h.flowWith > 0)?.flowWith ?? 0, against: hazards.find(h => h.flowAgainst > 0)?.flowAgainst ?? 0,
  // (Cover its squares give, what its protrusions add to the DC of Pilot checks beside them, and what a craft's weapons are worth inside.)
  cover: hazards.some(h => !!h.givesCover), pilotDc: Math.max(0, ...hazards.map(h => h.pilotDcBeside ?? 0)),
  crash: hazards.filter(h => h.crashBy > 0).map(h => ({ by: h.crashBy, hazard: h.crashName ?? "" }))[0] ?? null,
  out: [...new Set(hazards.flatMap(h => [...(h.weaponsOut ?? [])]))], worse: [...new Set(hazards.flatMap(h => [...(h.weaponsWorse ?? [])]))], worseBy: Math.min(0, ...hazards.map(h => h.weaponsWorseBy ?? 0)) });
const PLAIN = groundFrom([]);
async function groundSync(region) {
  const z = zoneData(region);
  if ( !z || !isGM() || !region.parent ) return;
  const now = (z.does === "hazard") ? groundFrom((await zoneHazards(region.parent, region)).map(h => ({ ...h.system, crashName: h.name }))) : PLAIN, was = { ...PLAIN, ...(z.ground ?? {}) };
  if ( Object.keys(now).some(k => JSON.stringify(now[k]) !== JSON.stringify(was[k])) ) await region.update({ [`flags.${ID}.danger.ground`]: now });
}
globalThis.SAGA_groundZones = token => zonesOf(token?.parent).filter(r => { const z = zoneData(r); return z.on && z.ground && (z.ground.rough || z.ground.with || z.ground.against); }).map(r => ({ region: r, ...zoneData(r).ground, flow: zoneData(r).flow ?? null }));
/** What the ground of the trap rooms a token is in does, each with its room's name; beside: also of those it is next to. */
globalThis.SAGA_groundAt = (token, beside = false) => {
  const t = token?.document ?? token;
  if ( !t?.parent ) return [];
  const as = beside ? { width: Math.max(1, Math.round(t.width)) + 2, height: Math.max(1, Math.round(t.height)) + 2, elevation: t.elevation ?? 0 } : t;
  return zonesOf(t.parent).filter(r => zoneData(r).on && zoneData(r).ground && onFloor(r, t) && within(r, middle(t), as)).map(r => ({ name: r.name, protrudes: !!zoneData(r).protrudes, ...zoneData(r).ground }));
};
const onFloor = (region, token) => !region.levels?.size || !token.level || region.levels.has(token.level);

/** The hazards of a trap room, at the station's level. */
async function zoneHazards(scene, region) {
  const out = [], cl = stationOf(scene).cl + SAGA.consoleAlert[stationOf(scene).alert];
  for ( const name of zoneData(region)?.hazards ?? [] ) for ( let next = name; next && (out.length < 8); ) {
    const h = await hazardByName(next);
    if ( !h ) break;
    const data = plain(h), system = atLevel(data.system, cl);
    // (It comes back with the room, not with the creature.)
    out.push({ ...data, system: { ...system, area: "", special: "", recurs: (system.recurs === "turnStart") ? "" : system.recurs } });
    next = system.alongside;
  }
  return out;
}

/**
 * Whether a trap room's hazard strikes at this moment: "enter", "start" (of a turn there) or "round" (a round of the fight begins).
 * One that comes every so many rounds comes only with those rounds, for everyone inside at once; the others by `inZone`.
 */
export function strikesNow({ everyRounds = 0, inZone = "" }, when, round = 0) {
  if ( everyRounds > 0 ) return (when === "round") && (round > 0) && !(round % everyRounds);
  return (when !== "round") && (!inZone || (inZone === when));
}

/** The room does what it does to one creature: as it comes in, as its turn starts there, or as a round begins. */
async function strike(scene, region, token, when, round = 0) {
  const z = zoneData(region);
  if ( !z.on || powerless(scene, middleOf(region)) || ((z.spares === "party") && intruder(token)) || ((z.spares === "others") && !intruder(token)) ) return;
  if ( z.does !== "hazard" ) {
    if ( when !== "enter" ) return;
    await toGM(D("entered", { name: token.name, what: region.name }));
    return (z.does === "alarm") ? soundAlarm(scene, SAGA.camera.alarm) : null;
  }
  for ( const [i, h] of (await zoneHazards(scene, region)).entries() ) {
    if ( !strikesNow(h.system, when, round) ) continue;
    const way = h.system.skills.find(s => s.avoids);
    if ( way ) await ask(token, D("zoneNear", { name: token.name, what: h.name }), way.skill, `danger:${scene.id}:zone:${region.id}:${token.id}:${i}`, h.name);
    else await hazardAttack(h, { tokens: [token], trap: true });
  }
}

/**
 * The room does what it does to everyone inside at one moment (a flare, a room switched on): one burst, so one attack roll and one roll of its
 * damage for all of them (Galaxy at War, incinerators: "these bursts deal 3d6 points of damage to any character caught inside at the time").
 * A hazard that a check avoids still asks each of them, and one alone is struck as one.
 */
async function strikeAll(scene, region, tokens, when, round = 0) {
  const z = zoneData(region), hit = tokens.filter(t => !((z.spares === "party") && intruder(t)) && !((z.spares === "others") && !intruder(t)));
  if ( (hit.length < 2) || (z.does !== "hazard") || !z.on || powerless(scene, middleOf(region)) ) { for ( const t of tokens ) await strike(scene, region, t, when, round); return; }
  for ( const [i, h] of (await zoneHazards(scene, region)).entries() ) {
    if ( !strikesNow(h.system, when, round) ) continue;
    const way = h.system.skills.find(s => s.avoids);
    if ( way ) for ( const t of hit ) await ask(t, D("zoneNear", { name: t.name, what: h.name }), way.skill, `danger:${scene.id}:zone:${region.id}:${t.id}:${i}`, h.name);
    else await hazardAttack(h, { tokens: hit, trap: true });
  }
}

/** A round of a fight begins: the trap rooms whose hazards come every so many rounds strike everyone inside (Galaxy at War, an incinerator flares every fifth round). */
async function flare(combat, round) {
  const scenes = new Set(combat.combatants.map(c => c.token?.parent).filter(Boolean));
  for ( const scene of scenes ) for ( const region of zonesOf(scene) ) {
    const z = zoneData(region);
    if ( !z?.on || (z.does !== "hazard") ) continue;
    const due = (await zoneHazards(scene, region)).some(h => strikesNow(h.system, "round", round));
    if ( due ) await strikeAll(scene, region, inside(scene, region), "round", round);
  }
}

export const switchZone = (region, on) => region.update({ [`flags.${ID}.danger.on`]: on, color: on ? ON : OFF });
const ON = "#f0a83a", OFF = "#647590";
export const showZone = (region, seen) => region.update({ visibility: seen ? CONST.REGION_VISIBILITY.ALWAYS : CONST.REGION_VISIBILITY.GAMEMASTER, [`flags.${ID}.danger.seen`]: seen });
/** The trap rooms a console switches: all of the map's, or those near it. */
export const zonesFor = (scene, con) => zonesOf(scene).filter(r => (SAGA.consoles[con.kind].doors === "all") || (Math.hypot(middleOf(r).x - con.x, middleOf(r).y - con.y) <= SAGA.consoleNear * scene.grid.size));
/** Switched from a console: whoever is in one as it comes on is struck. */
export async function flipZone(scene, region) {
  const on = !zoneData(region).on;
  await switchZone(region, on);
  if ( on ) await strikeAll(scene, region, inside(scene, region), "enter");
  return on;
}

/** The GM lays one on the map: two corners. */
export async function placeZone() {
  const scene = canvas.scene, a = await pickPoint(D("corner"));
  const b = a ? await pickPoint(D("corner2")) : null;
  if ( !b || (canvas.scene !== scene) ) return;
  const g = scene.grid.size, down = n => Math.floor(n / g) * g, x = down(Math.min(a.x, b.x)), y = down(Math.min(a.y, b.y)), w = down(Math.max(a.x, b.x)) + g - x, h = down(Math.max(a.y, b.y)) + g - y;
  const [region] = await scene.createEmbeddedDocuments("Region", [{ name: D("zoneN", { n: zonesOf(scene).length + 1 }), color: ON, visibility: CONST.REGION_VISIBILITY.GAMEMASTER, levels: canvas.level?.id ? [canvas.level.id] : [],
    shapes: [{ type: "rectangle", x, y, width: w, height: h }], flags: { [ID]: { danger: { does: "hazard", hazards: [], on: true, spares: "", seen: false } } } }]);
  return region.id;
}

/* -------------------------------------------- */
/*  Searching                                   */
/* -------------------------------------------- */

/** A Search made: what is hidden close by and was found by it. A quick look round reaches farther, at the use's own penalty. */
const looked = new Map();
async function searched(message, r) {
  const actor = await fromUuid(r.actor), token = tokenIn(actor), scene = token?.parent;
  if ( !scene || !(r.total > (looked.get(message.id) ?? -Infinity)) ) return;
  looked.set(message.id, r.total); if ( looked.size > 30 ) looked.delete(looked.keys().next().value);
  const g = scene.grid.size, space = spaceOf(token), from = middle(token), found = [];
  const reach = p => Math.ceil(Math.max(space.x - p.x, p.x - (space.x + space.w), space.y - p.y, p.y - (space.y + space.h), 0) / g - 1e-6);
  const seen = (p, dc) => { const n = reach(p); return (n <= 1) ? r.total >= dc : (n <= SAGA.searchFar) && (r.total - SAGA.searchQuick >= dc) && !walled(scene, from, p); };
  // (A hidden door is itself what stands between: the middle of it, a little toward the searcher.)
  const near = p => { const d = Math.hypot(from.x - p.x, from.y - p.y) || 1; return { x: p.x + (from.x - p.x) / d * g * 0.1, y: p.y + (from.y - p.y) / d * g * 0.1 }; };
  for ( const w of scene.walls.filter(w => w.door === CONST.WALL_DOOR_TYPES.SECRET) ) if ( seen(near(doorAt(w)), dcOf(scene, "hard")) ) { await w.update({ door: CONST.WALL_DOOR_TYPES.DOOR }); found.push(D("found.door")); }
  for ( const c of consolesOf(scene) ) if ( (c.kind === "wire") && !c.found && !c.broken ) {
    const t = Math.max(0, Math.min(1, ((from.x - c.x) * (c.to.x - c.x) + (from.y - c.y) * (c.to.y - c.y)) / (((c.to.x - c.x) ** 2 + (c.to.y - c.y) ** 2) || 1)));
    if ( seen({ x: c.x + (c.to.x - c.x) * t, y: c.y + (c.to.y - c.y) * t }, c.snare ? c.snare.dc : dcOf(scene, "medium")) ) { await changeConsole(scene, c.id, x => { x.found = true; }); found.push(D("found.wire")); }
  }
  // (The sensor nodes of a room are little more than receptors in its walls.)
  for ( const c of consolesOf(scene) ) if ( (c.kind === "node") && !c.found && !c.broken && seen({ x: c.x, y: c.y }, dcOf(scene, SAGA.consoles.node.find)) ) { await changeConsole(scene, c.id, x => { x.found = true; }); found.push(D("found.node")); }
  for ( const c of consolesOf(scene) ) if ( (c.kind === "sonic") && !c.found && !c.broken && seen({ x: c.x, y: c.y }, dcOf(scene, SAGA.sensors.sonic.find)) ) { await changeConsole(scene, c.id, x => { x.found = true; }); found.push(D("found.sonic")); }
  for ( const { region, centre, hazard } of hiddenCharges(scene) ) if ( seen(centre, hazard.system.skills?.find(s => (s.skill === "perception") && (s.dc > 0))?.dc ?? dcOf(scene, "hard")) ) { await revealCharge(region); found.push(region.name); }
  for ( const region of zonesOf(scene) ) if ( !zoneData(region).seen && (zoneData(region).does === "hazard") ) {
    const p = middleOf(region), s = region.shapes[0], close = { x: Math.max(s.x, Math.min(from.x, s.x + (s.width ?? 0))), y: Math.max(s.y, Math.min(from.y, s.y + (s.height ?? 0))) }, dcs = (await zoneHazards(scene, region)).flatMap(h => h.system.skills.filter(x => x.skill === "perception").map(x => x.dc));
    if ( seen(s.width ? close : p, dcs.length ? Math.min(...dcs) : dcOf(scene, "moderate")) ) { await showZone(region, true); found.push(region.name); }
  }
  if ( found.length ) await toAll(D("finds", { name: token.name, what: [...new Set(found)].join(", ") }));
}

/* -------------------------------------------- */
/*  Doors                                       */
/* -------------------------------------------- */

/** On a map with a station's things on it, doors are machines. */
const isStation = scene => consolesOf(scene).some(c => !c.snare);

/** A door shut on whoever stands in it: struck as by any hazard of the station, and held there until it opens. */
async function shutOn(wall) {
  const scene = wall.parent, held = scene.tokens.filter(t => t.actor && through(spaceOf(t), wall.c));
  if ( !held.length ) return;
  const source = await hazardByName(SAGA.crushedBy);
  if ( !source ) return;
  const h = plain(source), name = D("crushed"), system = { ...atLevel(h.system, stationOf(scene).cl + SAGA.consoleAlert[stationOf(scene).alert]), recurs: "", recurrence: "", special: "", effect: D("crushedEffect"), statuses: ["immobilized"], lasts: 0 };
  await hazardAttack({ name, img: h.img, uuid: "", system }, { tokens: held });
  for ( const t of held ) for ( const e of t.actor.effects.filter(e => e.flags?.[ID]?.hazardLeft === name) ) await e.update({ [`flags.${ID}.heldBy`]: wall.uuid });
}
async function letGo(wall) {
  for ( const t of wall.parent.tokens ) { const ids = (t.actor?.effects ?? []).filter(e => e.flags?.[ID]?.heldBy === wall.uuid).map(e => e.id); if ( ids.length ) await t.actor.deleteEmbeddedDocuments("ActiveEffect", ids); }
}

/** A player pressed a door without power: it has to be forced. */
export async function atDeadDoor(wall) {
  const token = sitter(wall.parent), space = token ? spaceOf(token) : null, g = wall.parent.grid.size;
  if ( !space || !through({ x: space.x - g * 0.6, y: space.y - g * 0.6, w: space.w + g * 1.2, h: space.h + g * 1.2 }, wall.c, 0) ) return ui.notifications.info(D("deadDoor"));
  const go = await foundry.applications.api.DialogV2.wait({ window: { title: D("deadDoorTitle") }, classes: ["saga", "saga-roll-window"], position: { width: 380 }, rejectClose: false, content: `<p>${esc(D("deadDoor"))}</p>`,
    buttons: [{ action: "force", label: D("force"), icon: "fa-solid fa-hand-fist" }] });
  if ( go !== "force" ) return;
  const { promptCheck } = await import("./rolls.mjs"), actor = token.actor;
  return promptCheck(actor, { mod: actor.system.abilities.str.mod + actor.system.conditionPenalty + (actor.system.modifiers.totals["ability.str"] ?? 0), flavor: D("force"), targets: ["ability.str"], use: { call: `danger:${wall.parent.id}:force:${wall.id}:${token.id}`, resolve: () => ({ dc: null, notes: [], outcome: null, gains: null }) } });
}

/* -------------------------------------------- */

/** A player pressed one of these on the map. */
export async function atDevice(scene, con) {
  const token = sitter(scene), actor = token?.actor;
  if ( con.kind === "camera" ) return;
  if ( !actor ) return ui.notifications.warn(K("noToken"));
  const near = (con.kind === "wire") ? through({ x: spaceOf(token).x - scene.grid.size, y: spaceOf(token).y - scene.grid.size, w: spaceOf(token).w + 2 * scene.grid.size, h: spaceOf(token).h + 2 * scene.grid.size }, [con.x, con.y, con.to.x, con.to.y], 0) : besideConsole(scene, con, token);
  if ( !near ) return ui.notifications.warn(K("tooFar", { name: con.name }));
  if ( con.snare && fromUuidSync(con.snare.actor)?.isOwner ) return takeDown(scene, con);
  if ( con.kind === "node" ) {
    if ( con.off ) return ui.notifications.info(D("nodeIsOff"));
    const go = await foundry.applications.api.DialogV2.wait({ window: { title: con.name }, classes: ["saga", "saga-roll-window"], position: { width: 380 }, rejectClose: false, content: `<p>${esc(D("nodeIs"))}</p>`,
      buttons: [{ action: "go", label: D("cutNode"), icon: "fa-solid fa-plug-circle-xmark" }] });
    if ( (go !== "go") || !(await (await import("./turn.mjs")).takeAction(actor, "standard", { what: con.name })) ) return;
    return rollCheck(actor, "mechanics", `danger:${scene.id}:unnode:${con.id}:${token.id}`, con.name);
  }
  if ( SAGA.sensors[con.kind] ) {
    if ( con.off ) return ui.notifications.info(D("sensorOff"));
    const go = await foundry.applications.api.DialogV2.wait({ window: { title: con.name }, classes: ["saga", "saga-roll-window"], position: { width: 380 }, rejectClose: false, content: `<p>${esc(D(`sensorIs.${con.kind}`))}</p>`,
      buttons: [{ action: "go", label: D(`cutSensor.${con.kind}`), icon: "fa-solid fa-plug-circle-xmark" }] });
    if ( (go !== "go") || !(await (await import("./turn.mjs")).takeAction(actor, "standard", { what: con.name })) ) return;
    return rollCheck(actor, "mechanics", `danger:${scene.id}:unsensor:${con.id}:${token.id}`, con.name);
  }
  const wire = con.kind === "wire", what = wire ? (con.snare ? "cutSnare" : "cutWire") : con.off ? "restore" : "cut";
  const go = await foundry.applications.api.DialogV2.wait({ window: { title: con.name }, classes: ["saga", "saga-roll-window"], position: { width: 380 }, rejectClose: false, content: `<p>${esc(D(con.snare ? "snareIs" : wire ? "wireIs" : con.off ? "boxOff" : "boxOn"))}</p>`,
    buttons: [{ action: "go", label: D(what), icon: `fa-solid ${wire ? "fa-scissors" : "fa-plug-circle-bolt"}` },
      // (A box that is feeding can also be made to surge.)
      ...((!wire && !con.off) ? [{ action: "surge", label: D("surge"), icon: "fa-solid fa-bolt" }] : [])] });
  if ( go === "surge" ) {
    if ( !(await (await import("./turn.mjs")).takeAction(actor, "standard", { what: con.name })) ) return;
    return rollCheck(actor, "useComputer", `danger:${scene.id}:surge:${con.id}:${token.id}`, con.name);
  }
  if ( go !== "go" ) return;
  // (The box gives to a mechanic as well, as a door panel does.)
  const s = actor.system.skills, skill = (wire || (s.mechanics.total > s.useComputer.total)) ? "mechanics" : "useComputer";
  if ( !(await (await import("./turn.mjs")).takeAction(actor, "standard", { what: con.name })) ) return;
  return rollCheck(actor, skill, `danger:${scene.id}:${wire ? "unwire" : "cut"}:${con.id}:${token.id}`, con.name);
}

/** What a tripwire can set off here: [value, words][]. */
export const wireSets = scene => [["alarm", D("sets.alarm")], ["tell", D("sets.tell")], ...zonesOf(scene).map(r => [`zone:${r.id}`, r.name]), ...scene.regions.filter(r => r.flags?.[ID]?.explosive).map(r => [`bomb:${r.id}`, r.name])];

/** Called at init, after the consoles. */
export function registerDangers() {
  for ( const hook of ["createRegion", "updateRegion"] ) Hooks.on(hook, region => { groundSync(region); });
  // (A hazard changed since its room was laid down.)
  Hooks.on("canvasReady", canvas => { for ( const r of zonesOf(canvas.scene) ) groundSync(r); });
  Hooks.on("moveToken", (token, movement, options) => { if ( !options?.sagaPushed ) moved(token, movement); });
  Hooks.on("updateCombat", async (combat, changed, options) => {
    if ( !isGM() || !(("turn" in changed) || ("round" in changed)) || (options?.direction === -1) || !combat.started ) return;
    const token = combat.combatant?.token;
    if ( ("round" in changed) && (changed.round > 0) ) await flare(combat, changed.round);
    if ( token?.actor ) for ( const region of zonesOf(token.parent) ) if ( within(region, middle(token), token) ) await strike(token.parent, region, token, "start");
  });
  Hooks.on("updateScene", (scene, change) => { if ( isGM() && change.flags?.[ID]?.consoles ) balancePower(scene); });
  Hooks.on("preUpdateWall", (wall, change, options) => {
    if ( !("ds" in change) ) return;
    options.sagaWasOpen = wall.ds === CONST.WALL_DOOR_STATES.OPEN;
    if ( !options.sagaConsole && !game.user.isGM && wall.flags?.[ID]?.unpowered ) return false;
  });
  Hooks.on("updateWall", (wall, change, options) => {
    if ( !isGM() || !("ds" in change) ) return;
    if ( change.ds === CONST.WALL_DOOR_STATES.OPEN ) return letGo(wall);
    if ( options.sagaWasOpen && driven(wall) && isStation(wall.parent) ) return shutOn(wall);
  });
  Hooks.on("createChatMessage", message => { judge(message); fired(message); });
  // (An explosion on the map: warmth and noise to the sensors that read the place.)
  Hooks.on("deleteRegion", (region, options) => { const b = options?.sagaBoom; if ( isGM() && b && region.parent ) noiseAt(region.parent, { x: b.x, y: b.y }, { heat: true, source: D("explosion") }); });
  Hooks.on("updateChatMessage", (message, change) => { if ( change.flags?.[ID]?.craftCheck ) judge(message); else if ( failed.has(message.id) || looked.has(message.id) ) judge(message, true); });
  Hooks.on("renderChatMessageHTML", (message, html) => {
    for ( const b of html.querySelectorAll("[data-saga-slip]") ) {
      const actor = fromUuidSync(b.dataset.actor);
      if ( !actor?.isOwner ) { b.remove(); continue; }
      b.addEventListener("click", async () => { const m = await rollCheck(actor, b.dataset.skill, b.dataset.sagaSlip, b.dataset.by || D("title")); if ( m ) b.disabled = true; });
    }
    for ( const b of html.querySelectorAll("[data-saga-caught]") ) {
      if ( !game.user.isGM ) { b.remove(); continue; }
      b.addEventListener("click", () => { b.disabled = true; const [, scene, kind, id, token, i] = b.dataset.sagaCaught.split(":"); const s = game.scenes.get(scene); if ( s ) caught(s, kind, id, token, i); });
    }
  });
}
