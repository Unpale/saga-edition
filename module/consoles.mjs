/**
 * Consoles: door panels, terminals and control desks standing on the map, that a character talks to.
 *
 * A console is an entry in its scene's flags (flags.saga-edition.consoles.<id>), drawn here over the map: anyone who sees it can
 * click it, and target it like a wall or a token (module/objects.mjs). Its scene's station (flags.saga-edition.station) has the challenge
 * level every difficulty follows from, the alert and the alarm.
 *
 * Whoever stands next to one and clicks it sits down at the keys (console.talk), and its screen opens for everyone on the scene
 * (module/console-window.mjs). What is typed is weighed twice by the same rules (module/slicing.mjs): by the player's client, which
 * makes the roll it takes, and by the GM's, which does what comes of it. A result changed afterwards (a Force Point) is judged again.
 * The computer answers by itself, in its personality's words; the GM is asked only for what nobody prepared.
 *
 * A file can take time to download (rounds, minutes, hours, or until the GM ends it): the screen closes and comes back with the data. What
 * happens meanwhile is the GM's: they finish it or break it off when they like. Broken off, it can be begun again. A system wipe runs the same way
 * for the whole station: what nobody has downloaded when it ends is gone. The security desk and the main computer reach every console's files.
 *
 * Shot, a console is dead until somebody mends it. A door panel shot leaves its doors stuck as they are (and the other panels of those doors
 * dead); an ion hit opens them first. A stuck door carries flags.saga-edition.stuck, and no player can move it.
 */
import { sfx } from "./sounds.mjs";
import { addTool } from "./toolbar.mjs";
import { SAGA } from "./config.mjs";
import { relay, onRelay } from "./relay.mjs";
import { VOICES } from "./data/voices.mjs";
import { challengeDc } from "./challenge.mjs";
import { squaresApart } from "./threat.mjs";
import { placeOf } from "./near.mjs";
import { camerasOf, eyeOf, seesOf, watchedFrom, followWatch, registerCameras } from "./cameras.mjs";
import { powerless, zonesFor, flipZone, atDevice, registerDangers } from "./dangers.mjs";
import { registerSnares } from "./snares.mjs";
import { rollModifiers } from "./modifiers.mjs";
import { COMMANDS, FRIENDLY, HELPFUL, weigh, wayTo, accessResult, alarmLevel, alertAfter, responseOf, downloadTime } from "./slicing.mjs";

const ID = "saga-edition";
export const K = (key, data) => data ? game.i18n.format(`SAGA.Console.${key}`, data) : game.i18n.localize(`SAGA.Console.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const clone = foundry.utils.deepClone;
/** How much of what was said is kept, how many of the GM's notes, and how long the last words stay on the screen (milliseconds). */
const LOG = 40, FEED = 8, LAST_WORDS = 2500;

/* -------------------------------------------- */
/*  What there is                               */
/* -------------------------------------------- */

export const consolesOf = scene => Object.values(scene?.flags?.[ID]?.consoles ?? {}).filter(c => SAGA.consoles[c?.kind]);
export const consoleOf = (scene, id) => { const c = scene?.flags?.[ID]?.consoles?.[id]; return SAGA.consoles[c?.kind] ? c : null; };

/** The station's own figures. With no challenge level said, it is the party's. */
export function stationOf(scene) {
  const party = game.users.filter(u => !u.isGM && u.character?.system?.level).map(u => u.character.system.level);
  const usual = party.length ? Math.max(1, Math.round(party.reduce((a, b) => a + b, 0) / party.length)) : 1;
  return { alert: 0, alarm: null, wipe: null, ...(scene?.flags?.[ID]?.station ?? {}), cl: scene?.flags?.[ID]?.station?.cl ?? usual };
}
export const setStation = (scene, change) => scene.update({ [`flags.${ID}.station`]: change });

/** A difficulty of the station by name, its alert counted in. */
export function dcOf(scene, how) { const st = stationOf(scene); return challengeDc(st.cl + SAGA.consoleAlert[st.alert], how); }

const here = con => !con.level || !canvas?.level || (canvas.level.id === con.level);
/** The square a console is in. */
export const squareOf = (scene, con) => { const g = scene.grid.size; return { x: Math.floor(con.x / g) * g, y: Math.floor(con.y / g) * g, w: g, h: g }; };

/** Every ordinary door of the scene a console could have, in reading order. (A secret one is linked by hand.) */
function doorWalls(scene, con) {
  const mid = w => ({ x: (w.c[0] + w.c[2]) / 2, y: (w.c[1] + w.c[3]) / 2 }), g = scene.grid.size;
  return scene.walls.filter(w => (w.door > 0) && (!con?.level || !w.levels?.size || w.levels.has(con.level))).map(wall => ({ wall, ...mid(wall) }))
    .sort((a, b) => (Math.round(a.y / g) - Math.round(b.y / g)) || (a.x - b.x));
}

/** The doors a console controls: { id, name, state, stuck, wall, x, y }[]. */
export function doorsOf(scene, con) {
  const every = doorWalls(scene, con), plain = every.filter(d => d.wall.door === CONST.WALL_DOOR_TYPES.DOOR), away = d => Math.hypot(d.x - con.x, d.y - con.y), kind = SAGA.consoles[con.kind].doors;
  const mine = con.doors ? every.filter(d => con.doors.includes(d.wall.id))
    : (kind === "nearest") ? plain.toSorted((a, b) => away(a) - away(b)).slice(0, 1)
      : (kind === "near") ? plain.filter(d => away(d) <= SAGA.consoleNear * scene.grid.size) : (kind === "all") ? plain : [];
  return mine.map((d, i) => ({ id: d.wall.id, wall: d.wall, x: d.x, y: d.y, stuck: !!d.wall.flags?.[ID]?.stuck, state: ["shut", "open", "locked"][d.wall.ds] ?? "shut",
    name: d.wall.flags?.[ID]?.doorName || ((con.kind === "detention") ? K("cellN", { n: i + 1 }) : K("doorN", { n: every.indexOf(d) + 1 })) }));
}

/** The highest clearance among the code cylinders somebody carries. */
const clearanceOf = actor => Math.max(0, ...(actor?.items ?? []).map(i => ((i.system?.quantity ?? 1) > 0) ? (i.system?.clearance ?? 0) : 0));

/** How a console stands toward somebody, as a number (0 Hostile, 4 Helpful). A code cylinder of its level or higher has it Friendly from the start. */
export function attitudeToward(con, actor) {
  const own = con.attitudes?.[actor?.id];
  if ( Number.isFinite(own) ) return own;
  const start = con.start ?? SAGA.consoles[con.kind].start, access = con.access ?? 1;
  return (!access || (clearanceOf(actor) >= access)) ? Math.max(FRIENDLY, start) : start;
}

/** The files a console reaches: its own, and those of the whole station for one that controls all of it. Each says where it is kept. */
export function filesOf(scene, con) {
  const own = c => (c.files ?? []).map((f, i) => ({ ...f, at: c.id, i })).filter(f => f.name);
  return (SAGA.consoles[con.kind].doors === "all") ? [...own(con), ...consolesOf(scene).filter(c => c.id !== con.id).flatMap(own)] : own(con);
}

/** What can be activated from a console, by the names the GM gave: its own, and the whole station's for one that controls all of it. */
export function switchesOf(scene, con) {
  const all = (SAGA.consoles[con.kind].doors === "all") ? [con, ...consolesOf(scene).filter(c => c.id !== con.id)] : [con];
  return [...new Set([...all.flatMap(c => c.switches ?? []), ...zonesFor(scene, con).map(r => r.name)])].filter(Boolean).map(name => ({ id: name, name }));
}

/** All that module/slicing.mjs asks about a console and whoever is at it. */
export function contextOf(scene, con, actor) {
  const cameras = camerasOf(scene, con), switches = switchesOf(scene, con), none = [...(cameras.length ? [] : ["watch"]), ...(switches.length ? [] : ["activate"])];
  // (What there is none of here is not among its commands.)
  return { able: SAGA.consoles[con.kind].able.filter(c => !none.includes(c)), attitude: attitudeToward(con, actor), doors: doorsOf(scene, con), files: filesOf(scene, con), cameras, switches, dark: con.cameras === false,
    found: con.talk?.found ?? [], wiping: !!stationOf(scene).wipe, operator: !!con.operator, sensorsOff: stationOf(scene).sensors === false };
}

/** The token of an actor on this scene, and whether it is next to a console. */
const tokenOn = (scene, actor) => (actor?.token?.parent === scene) ? actor.token : scene.tokens.find(t => t.actorId === actor?.id) ?? null;
export function besideConsole(scene, con, token) { return !!token && (squaresApart(placeOf(token), squareOf(scene, con), scene.grid.size) <= 1); }

/** Who the user would sit down there: the token they control, or their own character's. */
export function sitter(scene) {
  const token = canvas.tokens?.controlled[0]?.document ?? tokenOn(scene, game.user.character);
  return (token?.actor?.isOwner && token.actor.system?.skills) ? token : null;
}

/* -------------------------------------------- */
/*  At the keys                                 */
/* -------------------------------------------- */

/** A console was clicked. */
export async function useConsole(scene, id) {
  const con = consoleOf(scene, id), token = con ? sitter(scene) : null, { openConsole } = await import("./console-window.mjs");
  if ( !con ) return;
  // (A camera is nothing to talk to: the GM sets it up. What a character can do at a wire or a power box: module/dangers.mjs.)
  if ( SAGA.consoles[con.kind].device && !con.broken ) return game.user.isGM ? import("./station.mjs").then(m => m.openConsoleSettings(scene, id)) : atDevice(scene, con);
  if ( con.broken ) return mendDialog(scene, con, token);
  if ( powerless(scene, con) && !SAGA.consoles[con.kind].device ) return ui.notifications.info(K("noPower", { name: con.name }));
  if ( game.user.isGM || con.talk ) return openConsole(scene, id);
  if ( con.download ) return ui.notifications.info(K("busyDownload", { what: con.download.what }));
  if ( game.paused ) return ui.notifications.warn("GAME.PausedWarning", { localize: true });
  if ( !token ) return ui.notifications.warn(K("noToken"));
  if ( !besideConsole(scene, con, token) ) return ui.notifications.warn(K("tooFar", { name: con.name }));
  return sitDown(scene, id, token);
}

export const sitDown = (scene, id, token) => relay("consoleSit", { scene: scene.id, id, token: token.id, user: typist(token.actor) });
/** Who does the typing for a character sat down here: its own player where the GM sits it down and that player is there. */
function typist(actor) {
  if ( !game.user.isGM ) return game.user.id;
  const those = game.users.filter(u => !u.isGM && u.active && actor?.testUserPermission(u, "OWNER"));
  return (those.find(u => u.character === actor) ?? those[0] ?? game.user).id;
}
export const standUp = (scene, id) => relay("consoleLeave", { scene: scene.id, id });

/** A line typed by whoever is at the keys: its roll or its action first, then to the GM's client. Says whether it went through. */
export async function typeLine(scene, id, raw) {
  const con = consoleOf(scene, id), actor = con?.talk ? fromUuidSync(con.talk.actor) : null;
  if ( !actor?.isOwner || con.locked || con.broken || con.talk.over ) return false;
  const w = weigh(raw, contextOf(scene, con, actor));
  let roll = null;
  if ( w.check ) { roll = await checkFor(scene, con, actor, w.check); if ( !roll ) return false; }
  else if ( !w.say && !w.which && (COMMANDS[w.cmd]?.changes || w.changes || (w.cmd === "message")) && !(await (await import("./turn.mjs")).takeAction(actor, "standard", { what: con.name })) ) return false;
  return relay("consoleLine", { scene: scene.id, id, raw, roll, actor: actor.uuid });
}

const USE = { access: "use-computer-improve-access", who: "use-computer-backtrail", file: "use-computer-access-information", order: "use-computer-issue-routine-command" };

/** The Use Computer check something takes: { id, total }, or null when it was called off. Its difficulty is never shown. */
async function checkFor(scene, con, actor, what) {
  const { promptCheck } = await import("./rolls.mjs"), { findUse } = await import("./skilluse.mjs");
  const kind = SAGA.consoles[con.kind], single = kind.way === "single", use = findUse(USE[what], actor), skills = actor.system.skills;
  // (A door panel gives to a mechanic as well.)
  const asked = (single && (what === "access") && (skills.mechanics.total > skills.useComputer.total)) ? "mechanics" : "useComputer", rolled = skills[asked].via ?? asked, s = skills[rolled];
  if ( use?.trained && !single && !s.trained ) {
    ui.notifications.warn(K("untrained", { name: actor.name }));
    if ( !game.user.isGM ) return null;
  }
  const attitude = attitudeToward(con, actor), penalty = ["access", "who"].includes(what) ? SAGA.consoleAttitude[attitude] : 0, last = lastUser(con, actor);
  const fixed = [...(penalty ? [{ value: penalty, label: K("stands", { attitude: K(`attitude.${attitude}`) }) }] : []), ...(((what === "who") && last?.covered) ? [{ value: -5, label: K("covered") }] : [])];
  const signed = n => `${(n < 0) ? "\u2212" : "+"}${Math.abs(n)}`, html = fixed.length ? `<p class="hint">${fixed.map(f => `${signed(f.value)} ${esc(f.label)}`).join(" \u00b7 ")}</p>` : "";
  const message = await promptCheck(actor, { mod: s.total, flavor: `${game.i18n.localize(`SAGA.Skill.${asked}`)}: ${con.name}`, targets: [`skill.${rolled}`, "skill.all"], untrained: !s.trained,
    use: { html, call: `console:${scene.id}:${con.id}`, when: use ? [`use:${use.key}`] : [], tags: use ? [use.name, use.key] : [], action: ((what === "access") && !single) ? "fullRound" : ["access", "order"].includes(what) ? "standard" : "",
      take20: ["file", "who"].includes(what), resolve: () => ({ dc: null, notes: [], fixed, outcome: null, gains: null }) } });
  const total = message?.flags?.[ID]?.roll?.total;
  return Number.isFinite(total) ? { id: message.id, total } : null;
}

/** The one who used it last, other than this one. */
const lastUser = (con, actor) => (con.users ?? []).toReversed().find(u => u.actor !== actor?.uuid) ?? null;

/* -------------------------------------------- */
/*  What comes of it: the GM's client           */
/* -------------------------------------------- */

/** One thing at a time, or two lines typed at once would each undo the other. */
let queue = Promise.resolve();
const inTurn = fn => (queue = queue.then(fn, fn).catch(err => console.error(`${ID} | console`, err)));

/** Change a console: fn is given a copy to change. GM only. */
export function changeConsole(scene, id, fn) {
  return inTurn(async () => {
    const con = clone(consoleOf(scene, id));
    if ( !con ) return;
    await fn(con);
    await save(scene, con);
  });
}
const save = (scene, con) => {
  if ( con.talk ) con.talk.log = con.talk.log.slice(-LOG);
  con.feed = (con.feed ?? []).slice(0, FEED);
  // (Whole: what was taken out of it is not to stay.)
  return scene.update({ [`flags.${ID}.consoles.${con.id}`]: new foundry.data.operators.ForcedReplacement(con) });
};

const pick = list => Array.isArray(list) ? list[Math.floor(Math.random() * list.length)] : list;
/** The computer says something: a line of its personality's. */
function say(con, key, { attitude = 0, x = "", sound = "" } = {}) {
  const voice = VOICES[con.voice] ?? VOICES.regular, talk = con.talk;
  let line = (key === "hi") ? voice.hi[attitude] : (key === "no") ? voice.no[Math.min(FRIENDLY, attitude)] : pick(voice[key]);
  if ( line.includes("{n}") ) { talk.count = Math.max(0, (talk.count ?? 31) - 1); line = line.replaceAll("{n}", talk.count); }
  line = line.replaceAll("{x}", x).replace(/^[^a-z0-9]*[a-z]/i, c => c.toUpperCase());
  talk.log.push({ k: "pc", t: line });
  sfx([sound || (["no", "out", "fail"].includes(key) ? "denied" : ""), "computer"]);
}
const note = (con, text) => { con.feed = [text, ...(con.feed ?? [])]; };
export const toGM = text => foundry.documents.ChatMessage.implementation.create({ speaker: { alias: K("title") }, whisper: game.users.filter(u => u.isGM).map(u => u.id), content: `<div class="saga-effect-card"><p>${esc(text)}</p></div>` });
export const toAll = (text, by = "") => foundry.documents.ChatMessage.implementation.create({ speaker: { alias: by || K("title") }, content: `<div class="saga-effect-card"><p>${esc(text)}</p></div>` });

function sitNow({ scene: sid, id, token: tid, user }) {
  const scene = game.scenes.get(sid), token = scene?.tokens.get(tid);
  if ( !token?.actor ) return;
  return changeConsole(scene, id, con => {
    if ( con.broken || con.download ) return;
    const log = con.talk?.log ?? [];
    if ( con.talk ) remember(con);
    con.talk = { actor: token.actor.uuid, name: token.name, user, covered: false, over: false, ask: null, count: con.talk?.count ?? null, sought: [], found: [], log };
    if ( con.locked ) return;
    if ( (con.access > 0) && (clearanceOf(token.actor) >= con.access) && !Number.isFinite(con.attitudes?.[token.actor.id]) ) log.push({ k: "note", t: K("usesCylinder", { name: token.name }) });
    say(con, "hi", { attitude: attitudeToward(con, token.actor) });
  });
}

/** Whoever was at the keys goes into its records. */
function remember(con) {
  const t = con.talk;
  con.users = [...(con.users ?? []).filter(u => u.actor !== t.actor), { actor: t.actor, name: t.name, at: game.time.worldTime, sought: t.sought ?? [], covered: !!t.covered }].slice(-6);
}
const leaveNow = ({ scene: sid, id }) => { const scene = game.scenes.get(sid); return consoleOf(scene, id)?.talk ? changeConsole(scene, id, con => { if ( con.talk ) remember(con); if ( con.download && !con.download.talk ) con.download.talk = { ...con.talk, over: false }; con.talk = null; }) : null; };

/** Checks that failed, with how things stood before: a result changed afterwards is judged again from there. */
const failed = new Map();

function lineNow({ scene: sid, id, raw, roll, actor: uuid, found = false }) {
  const scene = game.scenes.get(sid);
  return inTurn(async () => {
    const con = clone(consoleOf(scene, id)), actor = await fromUuid(uuid);
    if ( !con?.talk || (con.talk.actor !== uuid) || con.locked || con.broken || !actor ) return;
    const before = { con: clone(con), station: clone(scene.flags?.[ID]?.station ?? { alert: 0, alarm: null }) };
    if ( !found ) con.talk.log.push({ k: "me", w: con.talk.name, t: String(raw).slice(0, 300) });
    if ( roll ) con.talk.log.push({ k: "roll", t: roll.total });
    const ok = found ? await foundNow(scene, con, actor, roll) : await carryOut(scene, con, actor, raw, roll);
    if ( roll && (ok === false) ) { failed.set(roll.id, { ...before, data: { scene: sid, id, raw, roll, actor: uuid, found } }); if ( failed.size > 20 ) failed.delete(failed.keys().next().value); }
    else if ( roll ) failed.delete(roll.id);
    await save(scene, con);
    if ( con.talk.over ) setTimeout(() => { if ( consoleOf(scene, id)?.talk?.over ) leaveNow({ scene: sid, id }); }, LAST_WORDS);
  });
}

/** Do what a line says. Answers false when its roll failed. */
async function carryOut(scene, con, actor, raw, roll) {
  const c = contextOf(scene, con, actor), w = weigh(raw, c), at = c.attitude, talk = con.talk, harder = talk.covered ? SAGA.consoleCover : 0;
  if ( w.say ) { if ( w.refused ) note(con, K("feed.refused", { what: `/${w.cmd}`, attitude: K(`attitude.${at}`) })); return void say(con, w.say, { attitude: at }); }
  if ( w.which ) return void talk.log.push({ k: "note", t: K("whichOne", { names: w.which.join(", ") }) });
  if ( w.check && !roll ) return;
  switch ( w.cmd ) {
    case "help": say(con, "help"); talk.log.push({ k: "help" }); return;
    case "cover": talk.covered = true; return void say(con, "cover");
    case "bye": say(con, "bye"); talk.over = true; return;
    case "access": {
      const r = accessResult(SAGA.consoles[con.kind].way, at, roll.total - (dcOf(scene, con.how || SAGA.consoles[con.kind].how) + harder));
      // (Hidden from this owner's safeguards, they are neither traced nor cut off; whoever works against them by hand has to win the opposed check.)
      const hides = [...actor.items].some(i => i.system.hidesFrom && (i.system.hidesFrom === stationOf(scene).owner) && ["worn", "held", "carried"].includes(i.system.carry ?? "carried") && !i.system.broken);
      if ( hides && (r.locked || r.told || r.alarm) ) {
        let kept = true;
        if ( con.operator ) {
          roll.against ??= (await new foundry.dice.Roll("1d20 + @b", { b: Number(con.operator.bonus) || 0 }).evaluate()).total;
          kept = (roll.total + rollModifiers(actor.system.modifiers?.reminders ?? [], ["skill.useComputer"], "", { when: ["opposedCheck", "allianceSystem"] }).bonus) >= roll.against;
        }
        if ( kept ) Object.assign(r, { locked: false, told: false, alarm: 0 });
        note(con, K(kept ? "feed.hidden" : "feed.notHidden", { name: talk.name }));
      }
      con.attitudes = { ...(con.attitudes ?? {}), [actor.id]: r.attitude };
      con.locked = r.locked;
      say(con, r.locked ? "out" : !r.ok ? "fail" : (r.attitude >= FRIENDLY) ? "in" : "hi", { attitude: r.attitude, sound: r.ok ? "granted" : "denied" });
      note(con, r.ok ? K("feed.in", { name: talk.name, attitude: K(`attitude.${r.attitude}`) }) : K(r.locked ? "feed.lockedOut" : r.told ? "feed.told" : "feed.failed", { name: talk.name, what: "/access" }));
      if ( r.told ) await toGM(K("feed.told", { name: talk.name }));
      if ( r.alarm ) await soundAlarm(scene, r.alarm);
      return r.ok;
    }
    case "watch": talk.watch = w.camera; say(con, "watch", { x: consoleOf(scene, w.camera).name }); return void note(con, K("feed.done", { what: `/watch ${consoleOf(scene, w.camera).name}` }));
    case "who": {
      if ( roll.total < SAGA.consoleBacktrail + harder ) { say(con, "fail"); note(con, K("feed.failed", { name: talk.name, what: "/who" })); return false; }
      const last = lastUser(con, actor);
      if ( !last ) return void say(con, "who");
      const { spanText } = await import("./clock.mjs");
      talk.log.push({ k: "file", w: K("lastUser", { name: last.name, time: spanText(Math.max(60, game.time.worldTime - last.at)) }), t: last.sought?.length ? K("lastSought", { what: last.sought.join(", ") }) : "" });
      return;
    }
    case "find": {
      if ( w.ask ) { talk.ask = { what: w.ask, how: "" }; return; }
      return fileFound(con, actor, roll, c.files[w.file], harder);
    }
    case "download": {
      const f = c.files[w.file];
      if ( (w.check === "file") && (roll.total < (SAGA.consoleFind[f.how] ?? SAGA.consoleFind.specific).dc + harder) ) { say(con, "fail"); note(con, K("feed.failed", { name: talk.name, what: "/download" })); return false; }
    }
  }
  // An order. Its own difficulty first, then whoever is fighting it.
  if ( w.dc && (roll.total < dcOf(scene, w.dc) + harder) ) { say(con, "fail"); note(con, K("feed.failed", { name: talk.name, what: `/${w.cmd}` })); return false; }
  if ( con.operator && (COMMANDS[w.cmd].changes || w.changes) ) {
    roll.against ??= (await new foundry.dice.Roll("1d20 + @b", { b: Number(con.operator.bonus) || 0 }).evaluate()).total;
    talk.log.push({ k: "op", w: K("someoneElse"), t: K("belay") });
    if ( roll.total < roll.against ) { say(con, "op"); note(con, K("feed.operator", { what: `/${w.cmd}`, total: roll.against })); return false; }
    say(con, "hold");
  }
  let what = "";
  if ( w.cmd === "download" ) { await startDownload(con, c.files[w.file]); what = c.files[w.file].name; }
  if ( w.doors ) {
    const doors = c.doors.filter(d => w.doors.includes(d.id)), loose = doors.filter(d => !d.stuck);
    if ( !loose.length ) { note(con, K("feed.stuck", { doors: doors.map(d => d.name).join(", ") })); return void say(con, "fail"); }
    const ds = CONST.WALL_DOOR_STATES;
    await scene.updateEmbeddedDocuments("Wall", loose.map(d => ({ _id: d.id, ds: { open: ds.OPEN, close: ds.CLOSED, lock: ds.LOCKED }[w.cmd] })), { sagaConsole: true });
    what = loose.map(d => d.name).join(", ");
    say(con, w.cmd, { x: (loose.length === c.doors.length) && (loose.length > 2) ? K("allDoors") : loose.map(d => d.name).join(K("and")) });
  }
  else if ( w.cmd === "activate" ) {
    what = w.what; say(con, "activate", { x: what });
    // (A trap room goes on or off; what else comes of it is the GM's to say.)
    const zone = zonesFor(scene, con).find(r => r.name === what), on = zone ? await flipZone(scene, zone) : null;
    sfx("activated", { scene });
    await toAll(K((on === null) ? "activated" : on ? "switchedOn" : "switchedOff", { what, name: talk.name }));
  }
  else if ( w.cmd === "sensors" ) {
    what = (w.mode === "read") ? "" : w.mode;
    if ( w.mode === "read" ) {
      // What the station's sensors show of this map, as exact as its challenge level makes them: on the screen, and as a card.
      const { stationScan } = await import("./scan.mjs"), st = stationOf(scene), dead = consolesOf(scene).filter(x => (x.kind === "node") && (x.off || x.broken || powerless(scene, x)));
      // (Nodes that read the whole map, without power: nothing is read at all.)
      if ( dead.some(x => !x.room) ) { say(con, "none"); return void note(con, K("feed.sensorsDead")); }
      const scan = stationScan(scene, { dark: dead.map(x => x.room), cl: st.cl, alarm: st.alarm?.level ?? 0, faults: consolesOf(scene).filter(x => x.broken || powerless(scene, x)).length, console: con.name });
      say(con, "find", { x: K("sensors.readings") });
      talk.log.push({ k: "file", w: K("sensors.readings"), t: scan.text });
      await foundry.documents.ChatMessage.implementation.create({ speaker: { alias: con.name }, content: `<p>${esc(K("sensors.readings"))}</p>`, flags: { [ID]: { scan: scan.card } } });
    }
    else if ( ["off", "on"].includes(w.mode) ) { await setStation(scene, { sensors: w.mode === "on" }); say(con, "activate", { x: K(`sensors.${w.mode}`) }); await toGM(K(`feed.sensors${(w.mode === "on") ? "On" : "Off"}`, { name: talk.name })); }
    else { say(con, "activate", { x: K(`sensors.${w.mode}`) }); await toGM(K(`feed.sensors${(w.mode === "mask") ? "Mask" : "False"}`, { name: talk.name })); }
  }
  else if ( w.cmd === "cameras" ) { con.cameras = !(con.cameras ?? true); what = K(con.cameras ? "on" : "off"); say(con, con.cameras ? "camerasOn" : "cameras"); await toGM(K(con.cameras ? "feed.camerasOn" : "feed.camerasOff", { name: con.name })); }
  else if ( w.cmd === "lights" ) { await switchLights(scene, con); what = K(con.dark ? "off" : "on"); say(con, con.dark ? "lights" : "lightsOn"); }
  else if ( w.cmd === "alarm" ) { if ( w.off ) await silenceAlarm(scene); else await soundAlarm(scene, 1); what = K(w.off ? "off" : "on"); say(con, w.off ? "alarm" : "raise"); }
  else if ( w.cmd === "message" ) { say(con, "message"); await toGM(K("feed.message", { name: talk.name, from: con.name, text: w.arg })); }
  note(con, K("feed.done", { what: `/${w.cmd}${what ? ` ${what}` : ""}` }));
}

/** A search made: found or not, and the time it took. */
async function fileFound(con, actor, roll, file, harder = con.talk.covered ? SAGA.consoleCover : 0) {
  const f = SAGA.consoleFind[file.how] ?? SAGA.consoleFind.specific, { spendTime } = await import("./clock.mjs");
  con.talk.sought = [...new Set([...(con.talk.sought ?? []), file.name])].slice(-5);
  await spendTime(actor, { name: K("search", { what: file.name }), takes: f.takes, takesUnit: f.unit });
  if ( roll.total < f.dc + harder ) { say(con, "fail"); note(con, K("feed.notFound", { what: file.name })); return false; }
  say(con, "find", { x: file.name });
  con.talk.found = [...new Set([...(con.talk.found ?? []), file.name])];
  if ( file.rounds ) { con.talk.log.push({ k: "note", t: (file.unit === "open") ? K("asDownloadOpen") : K("asDownload", { time: game.i18n.format(`SAGA.Clock.${file.unit || "round"}${(file.rounds === 1) ? "One" : "s"}`, { n: file.rounds }) }) }); return void note(con, K("feed.found", { what: file.name })); }
  if ( file.text ) con.talk.log.push({ k: "file", w: file.name, t: file.text });
  note(con, K(file.text ? "feed.found" : "feed.foundTell", { what: file.name }));
}

const foundNow = (scene, con, actor, roll) => { const ask = con.talk.ask; con.talk.ask = null; return ask?.how ? fileFound(con, actor, roll, { name: ask.what, how: ask.how, text: ask.text ?? "" }) : undefined; };

/** The GM says of something nobody prepared how well it is kept, or that it is not in there. */
export function answerSearch(scene, id, how, text = "") {
  return changeConsole(scene, id, con => {
    const ask = con.talk?.ask, actor = ask ? fromUuidSync(con.talk.actor) : null;
    if ( !ask ) return;
    const refused = (how === "secret") && (attitudeToward(con, actor) < HELPFUL);
    if ( !how || refused ) { con.talk.ask = null; say(con, refused ? "no" : "none", { attitude: attitudeToward(con, actor) }); note(con, K(refused ? "feed.secret" : "feed.nothing", { what: ask.what })); }
    else con.talk.ask = { ...ask, how, text };
  });
}

/** What the GM asked a roll for, for whoever is at the keys: made by the client that sat them down. */
let asking = "";
async function rollAsked(scene) {
  for ( const con of consolesOf(scene) ) {
    const t = con.talk, key = t?.ask?.how ? `${con.id}:${t.ask.what}:${t.ask.how}` : "";
    if ( !key || (t.user !== game.user.id) || (asking === key) ) continue;
    asking = key;
    const actor = fromUuidSync(t.actor), roll = actor ? await checkFor(scene, con, actor, "file") : null;
    if ( roll ) await relay("consoleLine", { scene: scene.id, id: con.id, raw: "", roll, actor: t.actor, found: true });
    else await relay("consoleDrop", { scene: scene.id, id: con.id });
    asking = "";
  }
}

/** A failed check whose result changed (a Force Point, a reroll): things are put back as they were, and it is judged again. */
async function judgeAgain(message) {
  const was = game.users.activeGM?.isSelf ? failed.get(message.id) : null, total = message.flags?.[ID]?.roll?.total;
  if ( !was || !Number.isFinite(total) || (total <= was.data.roll.total) ) return;
  failed.delete(message.id);
  const scene = game.scenes.get(was.data.scene);
  await inTurn(async () => {
    const now = scene.flags?.[ID]?.station?.alarm?.id;
    if ( now && (now !== was.station.alarm?.id) ) await (await import("./clock.mjs")).endCountdown(now);
    await setStation(scene, { alert: was.station.alert ?? 0, alarm: was.station.alarm ?? null });
    await save(scene, was.con);
  });
  return lineNow({ ...was.data, roll: { ...was.data.roll, total } });
}

/* -------------------------------------------- */
/*  Downloads, and the system wipe              */
/* -------------------------------------------- */

/** A download begins: the screen closes until it is done. (The console is saved by the caller.) */
async function startDownload(con, f) {
  const { addCountdown } = await import("./clock.mjs"), seconds = downloadTime(f), id = foundry.utils.randomID(), label = K("downloading", { what: f.name });
  if ( seconds ) await addCountdown({ id, label, seconds, quiet: true });
  else await toAll(label);
  con.download = { id, what: f.name, at: f.at, i: f.i, end: seconds ? game.time.worldTime + seconds : null, talk: null };
  say(con, "copy", { x: f.name });
  con.talk.over = true;
}

/** A download over: done, and the screen comes back with the data; or broken off, to be begun again. */
export function endDownload(scene, id, done) {
  return inTurn(async () => {
    const con = clone(consoleOf(scene, id)), d = con?.download;
    if ( !d ) return;
    await dropDownload(con, !done);
    if ( done ) {
      const home = (d.at === id) ? con : clone(consoleOf(scene, d.at)), file = home?.files?.[d.i];
      if ( file ) file.saved = true;
      // A file that is a spaceport's navigation data: whoever got it may take what that place has (navdata.mjs).
      if ( file?.nav ) Hooks.callAll("saga.consoleNavData", { vendor: file.nav, console: con.name });
      if ( home && (home !== con) ) await save(scene, home);
      con.talk = d.talk ?? con.talk;
      if ( con.talk ) {
        con.talk.over = false;
        say(con, "done", { x: d.what });
        if ( file?.text ) con.talk.log.push({ k: "file", w: d.what, t: file.text });
      }
      // (In the chat too, where it can be read again.)
      await foundry.documents.ChatMessage.implementation.create({ speaker: { alias: con.name }, content: `<div class="saga-effect-card"><p><b>${esc(K("downloaded", { what: d.what }))}</b></p>${file?.text ? `<p>${esc(file.text)}</p>` : ""}</div>` });
      note(con, K(file?.text ? "feed.downloaded" : "feed.downloadedTell", { what: d.what }));
    }
    else note(con, K("feed.brokenOff", { what: d.what }));
    await save(scene, con);
  });
}
async function dropDownload(con, say = true) {
  const d = con.download;
  if ( !d ) return;
  con.download = null;
  await (await import("./clock.mjs")).endCountdown(d.id);
  if ( say ) await toAll(K("brokenOff", { what: d.what }));
}

export async function startWipe(scene, rounds) {
  const { addCountdown } = await import("./clock.mjs"), id = foundry.utils.randomID(), seconds = Math.max(1, rounds) * 6;
  await addCountdown({ id, label: K("wipe"), seconds, quiet: true });
  await setStation(scene, { wipe: { id, end: game.time.worldTime + seconds } });
  sfx("wipe", { scene });
  await toAll(K("wipeStarts"));
}
export async function stopWipe(scene) {
  const w = stationOf(scene).wipe;
  if ( !w ) return;
  await (await import("./clock.mjs")).endCountdown(w.id);
  await setStation(scene, { wipe: null });
  await toAll(K("wipeStops"));
}

/** Time has passed: the downloads that are done, then the wipe. The GM's client. */
async function timeIsUp() {
  if ( !game.users.activeGM?.isSelf ) return;
  const now = game.time.worldTime;
  for ( const scene of game.scenes ) {
    const list = consolesOf(scene), wipe = scene.flags?.[ID]?.station?.wipe;
    // (Both at once, or the clock moved far: a download that ended before the wipe did was in time.)
    for ( const con of list ) if ( con.download?.end && (con.download.end <= now) && (!wipe || (con.download.end <= wipe.end)) ) await endDownload(scene, con.id, true);
    if ( !wipe || (wipe.end > now) ) continue;
    await setStation(scene, { wipe: null });
    for ( const con of consolesOf(scene) ) if ( con.files?.length || con.download ) await changeConsole(scene, con.id, async c => { await dropDownload(c); for ( const f of c.files ?? [] ) if ( !f.saved ) f.wiped = true; });
    await toAll(K("wipeDone"));
  }
}


/* -------------------------------------------- */
/*  Alarms and lights                           */
/* -------------------------------------------- */

/** An alarm sounds: worse where they are already on alert, it puts them on alert, and the time until it is answered runs on the clock for the GM. */
export async function soundAlarm(scene, level) {
  const st = stationOf(scene), lv = alarmLevel(level, st.alert), { addCountdown, endCountdown } = await import("./clock.mjs");
  if ( st.alarm && (lv <= st.alarm.level) ) return;
  const [dice, unit] = responseOf(st.cl, lv, SAGA.consoleAlarms), seconds = (await new foundry.dice.Roll(dice).evaluate()).total * unit, id = foundry.utils.randomID();
  if ( st.alarm ) await endCountdown(st.alarm.id);
  await addCountdown({ id, label: K((lv === 1) ? "techniciansCome" : "guardsCome"), seconds, shown: false });
  await setStation(scene, { alarm: { id, level: lv, end: game.time.worldTime + seconds }, alert: alertAfter(lv, st.alert) });
  if ( !st.alarm ) { sfx("alarm", { scene }); await toAll(K("alarmSounds")); }
}

export async function silenceAlarm(scene) {
  const alarm = stationOf(scene).alarm;
  if ( !alarm ) return;
  await (await import("./clock.mjs")).endCountdown(alarm.id);
  await setStation(scene, { alarm: null });
  await toAll(K("alarmStops"));
}

/** The lights a console has: those within its reach, or all of the map's. With none drawn, the scene's own darkness. */
export async function switchLights(scene, con) {
  if ( con.dark ) {
    const back = scene.lights.filter(l => con.dark.lights?.includes(l.id)).map(l => ({ _id: l.id, hidden: false }));
    if ( back.length ) await scene.updateEmbeddedDocuments("AmbientLight", back);
    if ( Number.isFinite(con.dark.level) ) await scene.update({ "environment.darknessLevel": con.dark.level }, { animateDarkness: 1500 });
    con.dark = null;
    return;
  }
  const all = con.whole || (SAGA.consoles[con.kind].doors === "all"), lit = scene.lights.filter(l => !l.hidden && (all || (Math.hypot(l.x - con.x, l.y - con.y) <= SAGA.consoleNear * scene.grid.size)));
  if ( lit.length ) await scene.updateEmbeddedDocuments("AmbientLight", lit.map(l => ({ _id: l.id, hidden: true })));
  else { con.dark = { lights: [], level: scene.environment.darknessLevel }; return scene.update({ "environment.darknessLevel": 1 }, { animateDarkness: 1500 }); }
  con.dark = { lights: lit.map(l => l.id), level: null };
}

/* -------------------------------------------- */
/*  Shot, and mended                            */
/* -------------------------------------------- */

/** A console is struck (from module/objects.mjs): any damage kills it. @param {"shot"|"ion"} how */
export function breakConsole(scene, id, how) {
  return inTurn(async () => {
    const con = clone(consoleOf(scene, id));
    if ( !con || con.broken ) return;
    const out = [con];
    if ( SAGA.consoles[con.kind].jams ) {
      const doors = doorsOf(scene, con).filter(d => !d.stuck);
      await scene.updateEmbeddedDocuments("Wall", doors.map(d => ({ _id: d.id, ...((how === "ion") ? { ds: CONST.WALL_DOOR_STATES.OPEN } : {}), [`flags.${ID}.stuck`]: true })), { sagaConsole: true });
      // The other panels of the same doors go with it.
      for ( const other of consolesOf(scene) ) if ( (other.id !== id) && !other.broken && SAGA.consoles[other.kind].jams && doorsOf(scene, other).some(d => doors.some(x => x.id === d.id)) ) out.push(clone(other));
    }
    for ( const c of out ) { if ( c.talk ) remember(c); await dropDownload(c); await save(scene, { ...c, talk: null, broken: how }); }
  });
}

export function mendConsole(scene, id) {
  return inTurn(async () => {
    const con = clone(consoleOf(scene, id));
    if ( !con?.broken ) return;
    if ( SAGA.consoles[con.kind].jams ) await scene.updateEmbeddedDocuments("Wall", doorsOf(scene, con).filter(d => d.stuck).map(d => ({ _id: d.id, [`flags.${ID}.stuck`]: false })), { sagaConsole: true });
    await save(scene, { ...con, broken: "", hurt: 0 });
  });
}

/** A dead console clicked: whoever stands at it may try to mend it. */
async function mendDialog(scene, con, token) {
  const near = besideConsole(scene, con, token), { findUse, rollUse } = await import("./skilluse.mjs"), uses = near ? Object.keys(SAGA.consoleMend).map(k => findUse(k, token.actor)).filter(Boolean) : [];
  const buttons = [...uses.map(u => ({ action: u.key, label: u.name })), ...(game.user.isGM ? [{ action: "gm", label: K("mendNow") }] : [])];
  if ( !buttons.length ) return ui.notifications.warn(K("dead", { name: con.name }));
  const picked = await foundry.applications.api.DialogV2.wait({ window: { title: con.name }, classes: ["saga", "saga-roll-window"], position: { width: 380 }, rejectClose: false, content: `<p>${esc(K("dead", { name: con.name }))}</p>`, buttons });
  if ( !picked ) return;
  if ( picked === "gm" ) return mendConsole(scene, con.id);
  const { promptCheck } = await import("./rolls.mjs"), message = await rollUse(token.actor, "mechanics", findUse(picked, token.actor), { prompt: promptCheck, call: { id: `console:${scene.id}:${con.id}`, dc: SAGA.consoleMend[picked], hidden: false } });
  if ( (message?.flags?.[ID]?.roll?.total ?? -99) >= SAGA.consoleMend[picked] ) return relay("consoleMend", { scene: scene.id, id: con.id });
}

/* -------------------------------------------- */
/*  On the map                                  */
/* -------------------------------------------- */

let layer = null, armed = null;
const AMBER = 0xF0A83A, CYAN = 0x6AD3E6, ALERT = 0xF07A66, HULL = 0x18202C, WELL = 0x10161F, EDGE = 0x647590;
/** How wide a console is drawn, in pixels of the map. */
export const sizeOf = scene => scene.grid.size * 0.44;

/** One console's picture: a screen on a stand, or a panel with its keys. */
function picture(con, s) {
  if ( con.kind === "camera" ) return cameraPicture(con, s);
  if ( con.kind === "wire" ) return wirePicture(con, s);
  if ( con.kind === "power" ) return powerPicture(con, s);
  if ( con.kind === "node" ) return nodePicture(con, s);
  if ( ["heat", "sonic", "droid"].includes(con.kind) ) return sensorPicture(con, s);
  const g = new PIXI.Graphics(), tone = con.broken ? ALERT : CYAN, panel = con.kind === "panel", w = panel ? s * 0.62 : s, h = panel ? s : s * 0.8;
  g.lineStyle(Math.max(1.5, s * 0.05), con.broken ? ALERT : EDGE, 1).beginFill(HULL, 0.95).drawRoundedRect(-w / 2, -h / 2, w, h, s * 0.08).endFill();
  g.lineStyle(0).beginFill(WELL).drawRect(-w * 0.38, -h * 0.36, w * 0.76, h * (panel ? 0.36 : 0.5)).endFill();
  if ( con.broken ) g.lineStyle(s * 0.06, ALERT, 1).moveTo(-w * 0.3, -h * 0.34).lineTo(w * 0.05, -h * 0.05).lineTo(-w * 0.08, h * 0.06).lineTo(w * 0.3, h * 0.36);
  else {
    g.lineStyle(s * 0.05, tone, 0.95);
    for ( const [i, len] of (panel ? [0.5] : [0.55, 0.32]).entries() ) g.moveTo(-w * 0.3, -h * (panel ? 0.18 : 0.22 - i * 0.18)).lineTo(-w * 0.3 + w * len, -h * (panel ? 0.18 : 0.22 - i * 0.18));
    g.lineStyle(0);
    for ( let i = 0; i < 3; i++ ) for ( let j = 0; j < (panel ? 2 : 1); j++ ) g.beginFill(i === 1 ? AMBER : EDGE).drawRect(-w * 0.32 + i * w * 0.24, h * (panel ? 0.1 + j * 0.18 : 0.26), w * 0.16, h * 0.1).endFill();
  }
  return g;
}

function cameraPicture(con, s) {
  const g = new PIXI.Graphics(), tone = con.broken ? ALERT : CYAN;
  g.lineStyle(Math.max(1.5, s * 0.05), con.broken ? ALERT : EDGE, 1).beginFill(HULL, 0.95).drawRoundedRect(-s * 0.42, -s * 0.24, s * 0.62, s * 0.48, s * 0.06).endFill();
  g.beginFill(WELL).drawPolygon([s * 0.2, -s * 0.12, s * 0.42, -s * 0.24, s * 0.42, s * 0.24, s * 0.2, s * 0.12]).endFill();
  g.lineStyle(0).beginFill(tone).drawCircle(-s * 0.24, 0, s * 0.07).endFill();
  if ( con.broken ) g.lineStyle(s * 0.06, ALERT, 1).moveTo(-s * 0.3, -s * 0.34).lineTo(s * 0.05, -s * 0.05).lineTo(-s * 0.08, s * 0.06).lineTo(s * 0.3, s * 0.36);
  g.rotation = (con.dir ?? 90) * Math.PI / 180;
  return g;
}
function wirePicture(con, s) {
  const g = new PIXI.Graphics();
  // (A wire strung by hand hangs on a peg.)
  if ( con.snare ) return g.lineStyle(0).beginFill(EDGE).drawCircle(0, 0, s * 0.12).endFill();
  g.lineStyle(Math.max(1.5, s * 0.05), con.broken ? EDGE : ALERT, 1).beginFill(HULL, 0.95).drawRoundedRect(-s * 0.2, -s * 0.28, s * 0.4, s * 0.56, s * 0.06).endFill();
  g.lineStyle(0).beginFill(con.broken ? EDGE : ALERT).drawCircle(0, 0, s * 0.08).endFill();
  return g;
}
/** A sensor node: a small receptor plate set in the wall, its eye lit while it reads. */
function nodePicture(con, s) {
  const g = new PIXI.Graphics(), dead = con.broken || con.off;
  g.lineStyle(Math.max(1.5, s * 0.05), con.broken ? ALERT : EDGE, 1).beginFill(HULL, 0.95).drawRoundedRect(-s * 0.3, -s * 0.2, s * 0.6, s * 0.4, s * 0.05).endFill();
  g.lineStyle(Math.max(1, s * 0.03), dead ? EDGE : CYAN, 0.9).drawCircle(0, 0, s * 0.11);
  g.lineStyle(0).beginFill(dead ? EDGE : CYAN).drawCircle(0, 0, s * 0.045).endFill();
  for ( const x of [-0.22, 0.22] ) g.beginFill(EDGE).drawRect(s * x - s * 0.02, -s * 0.12, s * 0.04, s * 0.24).endFill();
  return g;
}
/** A sensor of one kind: a round head on a plate, with waves for warmth, rings for sound, and two posts for a droid detector's panels. */
function sensorPicture(con, s) {
  const g = new PIXI.Graphics(), dead = con.broken || con.off, tone = dead ? EDGE : CYAN, w = Math.max(1.5, s * 0.05);
  if ( con.kind === "droid" ) {
    g.lineStyle(w, con.broken ? ALERT : EDGE, 1).beginFill(HULL, 0.95).drawRoundedRect(-s * 0.16, -s * 0.34, s * 0.32, s * 0.68, s * 0.05).endFill();
    for ( const y of [-0.2, 0, 0.2] ) g.lineStyle(0).beginFill(tone).drawRect(-s * 0.08, s * y - s * 0.03, s * 0.16, s * 0.06).endFill();
    return g;
  }
  g.lineStyle(w, con.broken ? ALERT : EDGE, 1).beginFill(HULL, 0.95).drawCircle(0, 0, s * 0.34).endFill();
  if ( con.kind === "sonic" ) { for ( const r of [0.1, 0.19, 0.27] ) g.lineStyle(Math.max(1, s * 0.03), tone, 0.9).arc(0, 0, s * r, -Math.PI * 0.35, Math.PI * 0.35).moveTo(0, 0); g.lineStyle(0).beginFill(tone).drawCircle(-s * 0.08, 0, s * 0.05).endFill(); }
  else for ( const x of [-0.14, 0, 0.14] ) g.lineStyle(Math.max(1, s * 0.035), tone, 0.9).moveTo(s * x, s * 0.18).bezierCurveTo(s * (x + 0.08), s * 0.06, s * (x - 0.08), -s * 0.06, s * x, -s * 0.18);
  return g;
}
/** A box with a bolt on it: lit while it feeds. */
function powerPicture(con, s) {
  const g = new PIXI.Graphics(), dead = con.broken || con.off;
  g.lineStyle(Math.max(1.5, s * 0.05), con.broken ? ALERT : EDGE, 1).beginFill(HULL, 0.95).drawRoundedRect(-s * 0.36, -s * 0.46, s * 0.72, s * 0.92, s * 0.06).endFill();
  g.lineStyle(0).beginFill(dead ? EDGE : AMBER).drawPolygon([s * 0.08, -s * 0.32, -s * 0.2, s * 0.05, -s * 0.02, s * 0.05, -s * 0.08, s * 0.32, s * 0.2, -s * 0.06, s * 0.02, -s * 0.06]).endFill();
  if ( con.broken ) g.lineStyle(s * 0.06, ALERT, 1).moveTo(-s * 0.3, -s * 0.34).lineTo(s * 0.3, s * 0.36);
  return g;
}
export function drawConsoles() {
  if ( !canvas?.ready ) return;
  if ( layer && !layer.destroyed ) layer.destroy({ children: true });
  layer = canvas.controls.addChild(new PIXI.Container());
  const scene = canvas.scene, s = sizeOf(scene), { PreciseText } = foundry.canvas.containers;
  const links = layer.addChild(new PIXI.Graphics()); links.eventMode = "none";
  const text = (words, y) => { const t = new PreciseText(words, PreciseText.getTextStyle({ fontSize: Math.max(14, scene.grid.size * 0.17), fontFamily: "Signika" })); t.anchor.set(0.5, 0.5); t.position.set(0, y); return t; };
  const watched = watchedFrom(scene)?.talk.watch;
  for ( const con of consolesOf(scene).filter(here) ) {
    // (A tripwire nobody found is the GM's to see.)
    if ( ["wire", "node", "sonic"].includes(con.kind) && !con.found && !con.broken && !game.user.isGM ) continue;
    if ( (con.kind === "camera") && game.user.isGM && (linesShown || (watched === con.id)) ) {
      const eye = eyeOf(scene, con), a = (con.dir ?? 90) * Math.PI / 180, half = SAGA.camera.angle * Math.PI / 360;
      links.lineStyle(Math.max(2, s * 0.04), CYAN, 0.8).beginFill(CYAN, 0.12).moveTo(eye.x, eye.y).arc(eye.x, eye.y, seesOf(con) * scene.grid.size, a - half, a + half).lineTo(eye.x, eye.y).endFill();
    }
    const box = layer.addChild(new PIXI.Container());
    box.sagaConsole = con.id; box.position.set(con.x, con.y);
    box.addChild(picture(con, s));
    // (A droid detector: its two panels, and the field between them while it works.)
    if ( (con.kind === "droid") && con.to ) {
      const field = box.addChildAt(new PIXI.Graphics(), 0), x = con.to.x - con.x, y = con.to.y - con.y;
      if ( !con.broken && !con.off && !powerless(scene, con) ) field.lineStyle(Math.max(3, s * 0.12), CYAN, 0.28).moveTo(0, 0).lineTo(x, y);
      field.lineStyle(Math.max(1.5, s * 0.05), EDGE, 1).beginFill(HULL, 0.95).drawRoundedRect(x - s * 0.16, y - s * 0.34, s * 0.32, s * 0.68, s * 0.05).endFill();
    }
    if ( (con.kind === "wire") && con.to ) {
      const beam = box.addChildAt(new PIXI.Graphics(), 0), x = con.to.x - con.x, y = con.to.y - con.y;
      if ( con.snare ) { if ( !con.broken ) beam.lineStyle(Math.max(1.5, s * 0.035), 0xC4CFDC, 0.8).moveTo(0, 0).lineTo(x, y); }
      else if ( !con.broken && !powerless(scene, con) ) for ( let i = 0; i <= Math.min(SAGA.wire.most / SAGA.wire.each, con.beams ?? 0); i++ ) beam.lineStyle(Math.max(1.5, s * 0.05), ALERT, i ? 0.4 : 0.85).moveTo(i * s * 0.14, i * s * 0.14).lineTo(x + i * s * 0.14, y + i * s * 0.14);
      beam.lineStyle(0).beginFill(EDGE).drawCircle(x, y, s * 0.12).endFill();
      if ( !con.found ) box.alpha = 0.65;
    }
    if ( !["wire", "power"].includes(con.kind) && !con.broken && powerless(scene, con) ) box.alpha = 0.45;
    if ( (con.kind === "power") && linesShown && !con.whole ) links.lineStyle(Math.max(2, s * 0.04), AMBER, 0.5).drawCircle(con.x, con.y, SAGA.consoleNear * scene.grid.size);
    const ring = box.addChild(new PIXI.Graphics()); ring.lineStyle(Math.max(2, s * 0.06), AMBER, 1).drawRoundedRect(-s * 0.62, -s * 0.62, s * 1.24, s * 1.24, s * 0.1); ring.visible = false;
    const label = box.addChild(text(con.name, -s * 0.95)); label.visible = false;
    box.eventMode = "static"; box.interactiveChildren = false; box.cursor = "pointer"; box.hitArea = new PIXI.Rectangle(-s * 0.62, -s * 0.62, s * 1.24, s * 1.24);
    box.on("pointerover", () => { ring.visible = label.visible = true; }).on("pointerout", () => { ring.visible = label.visible = false; })
      .on("pointerdown", event => press(event, scene, con, box)).on("rightdown", event => { event.stopPropagation(); if ( game.user.isGM ) import("./station.mjs").then(m => m.openConsoleSettings(scene, con.id)); });
    if ( linesShown ) { links.lineStyle(Math.max(2, s * 0.05), AMBER, 0.7); for ( const d of doorsOf(scene, con) ) links.moveTo(con.x, con.y).lineTo(d.x, d.y); }
  }
  // The names of the doors, while a screen that has them is open here and the computer would tell.
  for ( const con of named.values() ) if ( consoleOf(scene, con.id) ) for ( const d of doorsOf(scene, consoleOf(scene, con.id)) ) { const t = layer.addChild(text(d.name, 0)); t.position.set(d.x, d.y - scene.grid.size * 0.3); t.sagaDoor = true; t.eventMode = "none"; }
  showSeen();
}

/** The GM's lines from each console to its doors are drawn while the Station window is open; the names of doors while a screen is. */
let linesShown = false;
const named = new Map();
export function showLines(on) { linesShown = on; drawConsoles(); }
export function nameDoors(id, on) { if ( on === named.has(id) ) return; if ( on ) named.set(id, { id }); else named.delete(id); drawConsoles(); }

/** Players see what is in their sight, as with doors. */
function showSeen() {
  if ( !layer || layer.destroyed ) return;
  const free = !canvas.visibility?.tokenVision;
  for ( const c of layer.children ) if ( c.sagaConsole || c.sagaDoor ) c.visible = free || (game.user.isGM && !canvas.tokens.controlled.length) || canvas.visibility.testVisibility({ x: c.x, y: c.y }, { tolerance: canvas.grid.size / 3 });
}

/** Pressed: used, targeted, or dragged to another place by the GM. */
function press(event, scene, con, box) {
  if ( (event.button !== 0) || armed ) return;
  event.stopPropagation();
  if ( (canvas.activeLayer === canvas.tokens) && (game.activeTool === "target") ) return import("./objects.mjs").then(m => m.targetThingAt({ x: con.x, y: con.y }, { releaseOthers: !event.shiftKey }));
  if ( !game.user.isGM ) return useConsole(scene, con.id);
  const stage = canvas.stage, from = event.getLocalPosition(stage);
  let moved = false;
  const move = e => { const p = e.getLocalPosition(stage); if ( moved || (Math.hypot(p.x - from.x, p.y - from.y) > canvas.grid.size * 0.12) ) { moved = true; box.position.set(p.x, p.y); } };
  const up = () => {
    stage.off("pointermove", move); stage.off("pointerup", up); stage.off("pointerupoutside", up);
    if ( moved ) return changeConsole(scene, con.id, c => { const x = Math.round(box.x), y = Math.round(box.y); if ( c.to ) c.to = { x: c.to.x + x - c.x, y: c.to.y + y - c.y }; c.x = x; c.y = y; });
    return useConsole(scene, con.id);
  };
  stage.on("pointermove", move); stage.on("pointerup", up); stage.on("pointerupoutside", up);
}

/** Wait for the GM to click the map: a point, or null when called off. `many`: told of every click until Escape. */
export function pickPoint(hint, many = null) {
  armed?.();
  ui.notifications.info(hint);
  return new Promise(resolve => {
    const stage = canvas.stage;
    const done = p => { stage.off("pointerdown", down); window.removeEventListener("keydown", key, true); armed = null; resolve(p); };
    const down = e => { if ( e.button === 2 ) return done(null); if ( e.button !== 0 ) return; e.stopPropagation(); const p = e.getLocalPosition(stage); if ( many ) many(p); else done(p); };
    const key = e => { if ( e.key === "Escape" ) { e.preventDefault(); e.stopPropagation(); done(null); } };
    armed = () => done(null);
    setTimeout(() => stage.on("pointerdown", down), 0);
    window.addEventListener("keydown", key, true);
  });
}

/** Put a new one on the map where the GM clicks. */
export async function placeConsole(kind) {
  const scene = canvas.scene, p = await pickPoint(K("placeHint", { name: K(`kind.${kind}`) }));
  if ( !p || (canvas.scene !== scene) ) return;
  const aims = ["camera", "wire", "droid"].includes(kind), at = aims ? await pickPoint(K((kind === "wire") ? "wireHint" : (kind === "droid") ? "droidHint" : "aimHint")) : null;
  if ( aims && !at ) return;
  const own = SAGA.sensors[kind] ? { spots: "alarm", off: false, found: kind !== "sonic", hurt: 0, ...((kind === "droid") ? { to: { x: Math.round(at.x), y: Math.round(at.y) }, passes: "" } : { far: SAGA.sensors[kind].far, room: "", anyone: false }) } : (kind === "wire") ? { to: { x: Math.round(at.x), y: Math.round(at.y) }, sets: "alarm", beams: 0, found: false, anyone: false, hurt: 0 } : (kind === "power") ? { whole: false, off: false, out: null } : (kind === "node") ? { found: false, off: false, room: "" } : at ? { spots: "alarm", pans: false, name: K("cameraN", { n: consolesOf(scene).filter(c => c.kind === kind).length + 1 }), dir: wayTo(p, at), sees: SAGA.camera.sees, night: false, hurt: 0 } : {};
  const id = foundry.utils.randomID();
  await scene.update({ [`flags.${ID}.consoles.${id}`]: { id, kind, name: K(`kind.${kind}`), x: Math.round(p.x), y: Math.round(p.y), level: canvas.level?.id ?? null, voice: pick(Object.keys(VOICES)), access: 1, how: "", start: null, doors: null,
    files: [], switches: [], attitudes: {}, locked: false, broken: "", cameras: true, dark: null, operator: null, users: [], talk: null, feed: [], ...own } });
  return id;
}

export const deleteConsole = (scene, id) => scene.update({ [`flags.${ID}.consoles.${id}`]: new foundry.data.operators.ForcedDeletion() });

/** What module/objects.mjs asks about a console as a thing to be targeted. */
export const consoleThing = {
  at(scene, p, within) {
    const half = sizeOf(scene) * 0.6;
    let best = null;
    for ( const con of consolesOf(scene).filter(c => here(c) && !c.broken && (!["wire", "node", "sonic"].includes(c.kind) || c.found || game.user.isGM)) ) {
      const d = Math.max(0, Math.abs(p.x - con.x) - half, Math.abs(p.y - con.y) - half);
      // (Right on it, it comes before the wall it hangs on.)
      if ( (d <= within) && (!best || (d < best.d)) ) best = { kind: "console", id: con.id, i: 0, d: d ? d : -1, spots: [squareOf(scene, con)] };
    }
    return best;
  },
  box: true,
  line(scene, thing) {
    const con = consoleOf(scene, thing.id), h = sizeOf(scene) * 0.75;
    if ( !con ) return [];
    const [a, b, c, d] = [[-h, -h], [h, -h], [h, h], [-h, h]].map(([x, y]) => ({ x: con.x + x, y: con.y + y }));
    return [{ a, b }, { a: b, b: c }, { a: c, b: d }, { a: d, b: a }];
  },
  name: (scene, thing) => { const c = consoleOf(scene, thing.id); return (c && !c.broken) ? c.name : ""; },
  state: () => null,
  set: () => null,
  /** Any damage does for it. */
  async struck(scene, thing, { amount, ion }) {
    const con = consoleOf(scene, thing.id);
    // (A camera and a tripwire have a few hit points.)
    if ( ["camera", "wire"].includes(con?.kind) && (amount > 0) && ((con.hurt ?? 0) + amount < SAGA.camera.hp) ) { await changeConsole(scene, thing.id, c => { c.hurt = (c.hurt ?? 0) + amount; }); return false; }
    if ( amount > 0 ) await breakConsole(scene, thing.id, ion ? "ion" : "shot");
    return amount > 0;
  }
};

/* -------------------------------------------- */

export function registerConsoles() {
  registerCameras();
  registerDangers();
  registerSnares();
  onRelay("consoleSit", sitNow);
  onRelay("consoleLeave", leaveNow);
  onRelay("consoleLine", lineNow);
  onRelay("consoleDrop", ({ scene, id }) => changeConsole(game.scenes.get(scene), id, con => { if ( con.talk ) con.talk.ask = null; }));
  onRelay("consoleMend", ({ scene, id }) => mendConsole(game.scenes.get(scene), id));
  Hooks.on("canvasReady", async () => { named.clear(); drawConsoles(); (await import("./console-window.mjs")).followScene(canvas.scene, true); followWatch(canvas.scene); });
  for ( const hook of ["sightRefresh", "visibilityRefresh", "controlToken"] ) Hooks.on(hook, showSeen);
  for ( const hook of ["createWall", "updateWall", "deleteWall"] ) Hooks.on(hook, wall => { if ( (wall.parent === canvas?.scene) && consolesOf(wall.parent).length && (linesShown || named.size) ) drawConsoles(); });
  Hooks.on("updateScene", async (scene, change) => {
    if ( !change.flags?.[ID]?.consoles && !change.flags?.[ID]?.station ) return;
    if ( scene === canvas?.scene ) { if ( change.flags[ID].consoles ) drawConsoles(); (await import("./console-window.mjs")).followScene(scene); followWatch(scene); rollAsked(scene); }
    if ( game.user.isGM ) (await import("./station.mjs")).refreshStation();
    // What stood for one that is dead or gone goes too.
    if ( game.users.activeGM?.isSelf ) {
      const gone = scene.tokens.filter(t => { const o = t.flags?.[ID]?.thing; return (o?.kind === "console") && (!consoleOf(scene, o.id) || consoleOf(scene, o.id).broken); }).map(t => t.id);
      if ( gone.length ) scene.deleteEmbeddedDocuments("Token", gone);
    }
  });
  Hooks.on("updateWorldTime", timeIsUp);
  Hooks.on("updateChatMessage", message => { if ( failed.has(message.id) ) judgeAgain(message); });
  // Whoever walks away from one is no longer at it.
  Hooks.on("updateToken", (token, change) => {
    if ( !game.users.activeGM?.isSelf || (!("x" in change) && !("y" in change)) ) return;
    for ( const con of consolesOf(token.parent) ) if ( con.talk && (con.talk.actor === token.actor?.uuid) && !besideConsole(token.parent, con, token) ) leaveNow({ scene: token.parent.id, id: con.id });
  });
  // Somebody who was at the keys is gone.
  Hooks.on("userConnected", (user, on) => { if ( on || !game.users.activeGM?.isSelf ) return; for ( const scene of game.scenes ) for ( const con of consolesOf(scene) ) if ( con.talk?.user === user.id ) leaveNow({ scene: scene.id, id: con.id }); });
  // A stuck door does not move for a player; the GM is told, and may.
  Hooks.on("preUpdateWall", (wall, change, options) => {
    if ( !("ds" in change) || options.sagaConsole || !wall.flags?.[ID]?.stuck ) return;
    ui.notifications.info(K("doorStuck"));
    if ( !game.user.isGM ) return false;
  });
  addTool("sagaConsoles", { group: "scene", title: "SAGA.Console.station", icon: "saga-art saga-art-consoles", gm: true, open: () => import("./station.mjs").then(m => m.openStation()) });
}
