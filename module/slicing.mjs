/**
 * What a console's computer makes of what is typed at it. Pure: nothing here touches Foundry (module/consoles.mjs does).
 *
 * A line is a command ("/open cell 1") or plain words ("open the cell doors"), read by the same list. What it allows follows from its
 * attitude toward whoever is at the keys, by the rules: a Friendly computer obeys ordinary commands, silencing an alarm or shutting
 * down the cameras takes a Helpful one. The words it answers with are the voices' (module/data/voices.mjs).
 */

/** Hostile, Unfriendly, Indifferent, Friendly, Helpful: attitudes by number, as in SAGA.attitudes. */
export const FRIENDLY = 3, HELPFUL = 4;

/** How long a file's download takes: its seconds, or null for one that goes on until the GM ends it. One only read takes a round, in a system wipe. */
export const downloadTime = f => (f.unit === "open") ? null : Math.max(1, Number(f.rounds) || 0) * ({ minute: 60, hour: 3600 }[f.unit] ?? 6);

/**
 * The commands. need: the attitude it takes. arg: what follows it (door, what, text, alarm). words: plain words that mean it.
 * check: the DC of a check it takes, by name; changes: it does something another could give a contrary order about.
 */
export const COMMANDS = {
  help: { always: true, words: ["help", "what can you", "options", "commands"] },
  access: { always: true, words: ["trust me", "let me in", "log in", "hack", "access", "slice"] },
  watch: { arg: "camera", need: FRIENDLY, words: ["watch", "look through", "camera feed", "show the camera", "show me the camera", "see the camera"] },
  find: { arg: "what", need: 2, words: ["find", "search", "look up", "where is", "show me", "who is in"] },
  download: { arg: "file", need: FRIENDLY, changes: true, words: ["download", "copy"] },
  // The station's sensors: what they show; masked, or made to show what is not there; shut down (Helpful, and a check).
  sensors: { arg: "sensors", need: FRIENDLY, words: ["sensor", "life signs", "readings"] },
  activate: { arg: "switch", need: FRIENDLY, changes: true, words: ["activate", "trigger", "set off"] },
  open: { arg: "door", need: FRIENDLY, changes: true, words: ["open", "unlock", "release"] },
  close: { arg: "door", need: FRIENDLY, changes: true, words: ["close", "shut"] },
  lock: { arg: "door", need: FRIENDLY, changes: true, words: ["lock", "seal"] },
  cameras: { need: HELPFUL, check: "moderate", changes: true, words: ["camera", "surveillance"] },
  lights: { need: FRIENDLY, changes: true, words: ["light", "dark"] },
  alarm: { arg: "alarm", need: FRIENDLY, changes: true, words: ["alarm", "siren"] },
  message: { arg: "text", need: FRIENDLY, words: ["tell", "message", "say to"] },
  who: { need: 2, words: ["who was here", "last user"] },
  cover: { always: true, words: ["cover", "erase my tracks", "hide me"] },
  bye: { always: true, words: ["bye", "goodbye", "log out", "leave"] }
};

const OFF = /\b(off|silence|stop|quiet|cancel|end)\b/i;
/** What is asked of the sensors: "off", "on", "mask", "false", or "read". */
export function sensorsMeant(arg) {
  const text = String(arg ?? "");
  if ( /\b(off|shut ?down|disable|kill|blind)\b/i.test(text) ) return "off";
  if ( /\b(on|restore|back)\b/i.test(text) ) return "on";
  if ( /\b(mask|hide|anomal\w*)\b/i.test(text) ) return "mask";
  return /\b(false|fake|ghost|decoy)\b/i.test(text) ? "false" : "read";
}
const has = (text, word) => new RegExp(`(^|\\W)${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}s?(?=\\W|$)`, "i").test(text);

/** What was typed: { cmd, arg }. cmd is null when it means nothing here. @param {string[]} able  the commands this console knows */
export function readLine(raw, able) {
  const text = String(raw ?? "").trim();
  if ( text.startsWith("/") ) {
    const [, name, rest] = text.match(/^\/(\S*)\s*([\s\S]*)$/);
    const cmd = name.toLowerCase();
    return { cmd: able.includes(cmd) ? cmd : null, arg: rest.trim() };
  }
  return { cmd: able.find(c => COMMANDS[c].words.some(w => has(text, w))) ?? null, arg: text };
}

/** The doors a line means, out of [{ id, name }]: by name, or all of them. */
export function doorsMeant(arg, doors) {
  const text = String(arg ?? "").toLowerCase();
  // (The longest names first, each taken out once found: "lift door 2" is not also "door 2".)
  let left = text;
  const hit = [];
  for ( const d of [...doors].sort((a, b) => b.name.length - a.name.length) ) if ( d.name && has(left, d.name.toLowerCase()) ) { hit.push(d.id); left = left.replace(d.name.toLowerCase(), " "); }
  if ( hit.length ) return doors.filter(d => hit.includes(d.id)).map(d => d.id);
  if ( /\b(all|every|everything|doors|cells)\b/.test(text) ) return doors.map(d => d.id);
  // (With one door, "the door" is that one, and so is the bare command.)
  return (doors.length === 1) ? [doors[0].id] : [];
}

/** The file a search means: one of whose name's words (or its further words) is in what was asked. */
export function fileMeant(arg, files) {
  const text = String(arg ?? "");
  const score = f => `${f.name} ${f.words ?? ""}`.split(/[\s,;]+/).filter(w => w.length > 2).filter(w => has(text, w.replace(/s$/i, ""))).length;
  return files.map((f, i) => ({ i, n: score(f) })).filter(x => x.n).sort((a, b) => b.n - a.n)[0]?.i ?? -1;
}

/**
 * What a line comes to, before any roll.
 * @param {object} c   { able, attitude, locked, doors: [{ id, name }], files: [{ name, words, how, rounds, wiped }], found: names already found, wiping: a system wipe runs, operator }
 * @returns {object}   { cmd, say?, check?, doors?, file?, off?, ask? }
 *   say: it answers with that and nothing happens. which: it cannot tell which of these names is meant. check: a roll is made first ("access", "who", "file", "order" with its DC's name in `dc`).
 */
export function weigh(raw, c) {
  const { cmd, arg } = readLine(raw, c.able), it = COMMANDS[cmd];
  if ( !cmd ) return { cmd: null, say: "unk" };
  const off = (cmd === "alarm") && OFF.test(arg);
  if ( cmd === "access" ) return (c.attitude >= HELPFUL) ? { cmd, say: "hi" } : { cmd, check: "access" };
  if ( it.always ) return { cmd };
  if ( c.attitude < ((off && (cmd === "alarm")) ? HELPFUL : it.need) ) return { cmd, say: "no", refused: true };
  if ( cmd === "who" ) return { cmd, check: "who" };
  if ( cmd === "sensors" ) {
    const mode = sensorsMeant(arg);
    if ( mode === "read" ) return c.sensorsOff ? { cmd, say: "none" } : { cmd, mode };
    // Shutting them down takes a Helpful computer and a Moderate check; putting them back, or tampering with what they show, an order like any other.
    if ( ["off", "on"].includes(mode) && (c.attitude < HELPFUL) ) return { cmd, say: "no", refused: true };
    if ( (mode === "off") ? c.sensorsOff : ((mode === "on") ? !c.sensorsOff : false) ) return { cmd, say: "unk" };
    return { cmd, mode, changes: true, ...(((mode === "off") || c.operator) ? { check: "order", dc: (mode === "off") ? "moderate" : "" } : {}) };
  }
  if ( cmd === "find" ) {
    if ( !arg ) return { cmd, say: "unk" };
    const file = fileMeant(arg, c.files ?? []);
    if ( file < 0 ) return { cmd, ask: arg.replace(/^(find|search( for)?|look up|show me|where is)\s+/i, "") };
    if ( c.files[file].wiped ) return { cmd, say: "none" };
    return ((c.files[file].how === "secret") && (c.attitude < HELPFUL)) ? { cmd, say: "no", refused: true } : { cmd, check: "file", file };
  }
  if ( cmd === "download" ) {
    // (What is only read has nothing to download, unless all of it is about to go.)
    const all = c.files ?? [], can = all.map((f, i) => ({ f, i })).filter(x => !x.f.wiped && (x.f.rounds || c.wiping));
    const hit = arg ? fileMeant(arg.replace(/\b(download|copy)\b/gi, " "), can.map(x => x.f)) : -1, one = can[hit] ?? ((!arg && (can.length === 1)) ? can[0] : null);
    if ( !one ) return { cmd, say: arg ? "none" : "unk" };
    if ( (one.f.how === "secret") && (c.attitude < HELPFUL) ) return { cmd, say: "no", refused: true };
    return { cmd, file: one.i, ...(!c.found?.includes(one.f.name) ? { check: "file" } : c.operator ? { check: "order", dc: "" } : {}) };
  }
  if ( cmd === "watch" ) {
    if ( c.dark ) return { cmd, say: "cameras" };
    const all = c.cameras ?? [], hit = arg ? doorsMeant(arg, all)[0] : null;
    // (With none named, the first: from there they are gone through one by one.)
    return { cmd, camera: hit ?? all[0]?.id };
  }
  if ( cmd === "activate" ) {
    const all = c.switches ?? [], hit = doorsMeant(arg, all);
    if ( hit.length !== 1 ) return { cmd, which: all.map(s => s.name) };
    return { cmd, what: hit[0], ...(c.operator ? { check: "order", dc: "" } : {}) };
  }
  const out = { cmd, arg, ...(cmd === "alarm" ? { off } : {}) };
  if ( it.arg === "door" ) { out.doors = doorsMeant(arg, c.doors); if ( !out.doors.length ) return { cmd, say: "which" }; }
  // Somebody else at the system who gives contrary orders: the two are set against each other.
  if ( it.check || (c.operator && it.changes) ) Object.assign(out, { check: "order", dc: it.check ?? "" });
  return out;
}

/**
 * A try at better access.
 * @param {string} way   once: a control room, one try, in or locked out. steps: a step at a time. single: a door panel, nothing lost by failing.
 * @returns {{ attitude: number, ok: boolean, locked: boolean, alarm: number, told: boolean }}  alarm: its level, 0 for none; told: its administrator hears of it
 */
export function accessResult(way, attitude, margin) {
  const ok = margin >= 0, same = { attitude, ok, locked: false, alarm: 0, told: false };
  if ( way === "steps" ) {
    if ( ok ) return { ...same, attitude: Math.min(HELPFUL, attitude + 1) };
    const worse = margin <= -5, now = worse ? Math.max(0, attitude - 1) : attitude;
    // (Hostile, or made so: it traces whoever it is and tells the nearest security. Hostile and failed by 5: they are cut off.)
    return { ...same, attitude: now, told: worse, alarm: (now === 0) ? 2 : 0, locked: worse && (attitude === 0) };
  }
  if ( ok ) return { ...same, attitude: (attitude < FRIENDLY) ? FRIENDLY : HELPFUL };
  return (way === "single") ? same : { ...same, locked: true, alarm: 2 };
}

/** The level an alarm sounds at: one higher in a section already on alert. */
export const alarmLevel = (level, alert) => Math.min(3, level + (alert > 0 ? 1 : 0));
/** The alert an alarm brings: a level 2 puts the section on alert, a level 3 on high alert. */
export const alertAfter = (level, alert) => Math.max(alert, level - 1);
/** The dice for how long an alarm takes to be answered: { dice, unit }. @param {object[]} table  [{ from, dice: [[formula, seconds], ...] }] */
export const responseOf = (cl, level, table) => ([...table].reverse().find(r => cl >= r.from) ?? table[0]).dice[Math.min(3, Math.max(1, level)) - 1];

/** What is offered while a line is typed: { value, label, arg, note }[]. @param {Function} word  what a command does, and what its argument is called */
export function offers(line, { able, attitude, doors, files = [], cameras = [], switches = [], dark = false, wiping = false }, word = () => "") {
  if ( !line.startsWith("/") ) return [];
  const [, name, gap, rest] = line.match(/^\/(\S*)(\s*)([\s\S]*)$/), cmd = name.toLowerCase();
  if ( !gap ) return able.filter(c => c.startsWith(cmd)).map(c => ({ value: `/${c}${COMMANDS[c].arg ? " " : ""}`, label: `/${c}`, arg: COMMANDS[c].arg ? word("arg", COMMANDS[c].arg) : "", note: word("does", c) }));
  if ( !able.includes(cmd) ) return [];
  const typed = rest.toLowerCase();
  if ( COMMANDS[cmd].arg === "sensors" ) return ["mask", "false", "off", "on"].filter(o => o.startsWith(typed) && (o !== typed)).map(o => ({ value: `/${cmd} ${o}`, label: o, arg: "", note: word("sensors", o) }));
  if ( COMMANDS[cmd].arg === "alarm" ) return ["raise", "off"].filter(o => o.startsWith(typed) && (o !== typed)).map(o => ({ value: `/${cmd} ${o}`, label: o, arg: "", note: "" }));
  if ( (COMMANDS[cmd].arg === "file") && (attitude >= FRIENDLY) ) return files.filter(f => !f.wiped && (f.rounds || wiping) && ((f.how !== "secret") || (attitude >= HELPFUL)) && f.name.toLowerCase().startsWith(typed) && (f.name.toLowerCase() !== typed)).map(f => ({ value: `/${cmd} ${f.name}`, label: f.name, arg: "", note: "" }));
  const named = { camera: (attitude >= FRIENDLY) && !dark ? cameras : [], switch: (attitude >= FRIENDLY) ? switches : [] }[COMMANDS[cmd].arg];
  if ( named ) return named.filter(d => d.name.toLowerCase().startsWith(typed) && (d.name.toLowerCase() !== typed)).map(d => ({ value: `/${cmd} ${d.name}`, label: d.name, arg: "", note: "" }));
  // (Which doors there are is the computer's to tell, once it is Friendly.)
  if ( (COMMANDS[cmd].arg !== "door") || (attitude < FRIENDLY) ) return [];
  return doors.filter(d => d.name.toLowerCase().startsWith(typed) && (d.name.toLowerCase() !== typed)).map(d => ({ value: `/${cmd} ${d.name}`, label: d.name, arg: "", note: word("door", d.state) }));
}

/** The way from one point toward another in whole degrees, from east round by south. */
export const wayTo = (from, to) => (Math.round(Math.atan2(to.y - from.y, to.x - from.x) * 180 / Math.PI) + 360) % 360;
