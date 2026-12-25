/**
 * Mission briefing: a picture the GM has put on the holographic table, on everybody's screen, with the markers dropped on it while the plan
 * is talked through.
 *
 * A table, wherever it is kept, is { title, id, img, marks, kept, open }:
 *     id: the saved briefing it is, or ""
 *     marks: [{ id, n, kind, x, y, by, who }]   by, who: the player who put it there, and the name it goes by; without them it is the GM's. n: its number among those of the same hand; kind: "" or one of KINDS; x, y: where on the picture, 0 to 1 from its top left corner
 *     open: whether the players may put markers of their own on it while it is up (theirDeed, by relay)
 *     kept: [{ img, marks }]   the other pictures that have markers, by their paths, the one put away longest ago first; no more than KEEP
 *
 * There are three places for one:
 *     The world setting "briefingShown": what is on everybody's screen, written by a GM's client only; every client follows it.
 *         shown: "" while there is nothing; an id of its own each time something is put up, so whoever closed theirs keeps it closed
 *         was: what shown was before it was taken down
 *     The client setting "briefingDesk": what this GM is preparing, in their own browser, so nobody else hears of it.
 *         out: the shown it was put up as. While it is up, the one on the screens is the one that is worked on, and it comes back to the desk afterwards.
 *     A journal entry with the flag "briefing" ({ img, marks, kept }): a saved one, under its title.
 *
 * The world setting "briefing" is where the one table was before there were three. It is only read: by a desk that has never held anything.
 *
 * The window is briefing-window.mjs, the list of the saved ones briefing-list.mjs.
 */
import { addTool } from "./toolbar.mjs";
import { onRelay } from "./relay.mjs";

const ID = "saga-edition";

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** What a marker may say it is. */
export const KINDS = ["entry", "objective", "danger", "exit"];

const within = v => Math.round(Math.min(1, Math.max(0, Number(v) || 0)) * 10000) / 10000;
/** The number a new marker gets: the lowest that is free, so that the others keep theirs. */
export function nextNumber(marks) { const taken = new Set(marks.map(m => m.n)); let n = 1; while ( taken.has(n) ) n++; return n; }
export const placeMark = (marks, { id, kind = "", x, y, by = "", who = "" }) => [...marks, { id, n: nextNumber(marks.filter(m => (m.by ?? "") === by)), kind: KINDS.includes(kind) ? kind : "", x: within(x), y: within(y), ...(by ? { by, who } : {}) }];
export const moveMark = (marks, id, x, y) => marks.map(m => (m.id === id) ? { ...m, x: within(x), y: within(y) } : m);
export const dropMark = (marks, id) => marks.filter(m => m.id !== id);
/** What a player asks for on the table that is up: { do: "place" | "move" | "drop", img, id, kind, x, y }. The markers as they are then, or null: not allowed. */
export function theirDeed(on, { by, who }, { do: deed, img, id, kind, x, y }) {
  if ( !on.shown || !on.open || !by || (img !== on.img) ) return null;
  if ( deed === "place" ) return on.marks.some(m => m.id === id) ? null : placeMark(on.marks, { id, kind, x, y, by, who });
  if ( on.marks.find(m => m.id === id)?.by !== by ) return null;
  return (deed === "move") ? moveMark(on.marks, id, x, y) : (deed === "drop") ? dropMark(on.marks, id) : null;
}

const NEUTRAL = "#aab4c0", light = c => { c /= 255; return (c <= 0.04045) ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }, bright = ([r, g, b]) => (0.2126 * light(r)) + (0.7152 * light(g)) + (0.0722 * light(b));
/** A player's own colour as light on the dark table: a dark one is made lighter until its number and name can be read. Without one, a neutral grey. */
export function toneOf(color) {
  const hex = /^#[0-9a-f]{6}$/i.test(color ?? "") ? color : NEUTRAL, rgb = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  let mix = rgb;
  for ( let t = 0.05; (bright(mix) < 0.27) && (t < 1); t += 0.05 ) mix = rgb.map(c => Math.round(c + ((255 - c) * t)));
  return `#${mix.map(c => c.toString(16).padStart(2, "0")).join("")}`;
}

/** How many pictures are remembered besides the one in view. */
export const KEEP = 24;
/** Another picture comes into view with its own markers, and the one before is put away with its. Gives what changes. */
export function turnTo({ img, marks, kept = [] }, next) {
  if ( !next || (next === img) ) return {};
  const others = kept.filter(p => ![img, next].includes(p.img));
  if ( img && marks.length ) others.push({ img, marks });
  return { img: next, marks: kept.find(p => p.img === next)?.marks ?? [], kept: others.slice(-KEEP) };
}

/** Of a table, what is saved. */
export const contentOf = ({ title = "", img = "", marks = [], kept = [], open = false } = {}) => ({ title, img, marks, kept, open });
const plain = t => { const c = contentOf(t); return JSON.stringify([c.title.trim(), c.img, !!c.open, ...[c, ...c.kept].map(p => [p.img, p.marks.map(m => [m.id, m.n, m.kind, m.x, m.y, m.by ?? ""])])]); };
/** Whether two tables hold the same. (Nothing at all is an empty one.) */
export const sameTable = (a, b) => plain(a ?? {}) === plain(b ?? {});
/** A title nobody else has: "Raid", then "Raid 2". */
export function freeTitle(title, taken) { const base = title.replace(/ \d+$/, ""), has = new Set(taken); let to = title; for ( let n = 2; has.has(to); n++ ) to = `${base} ${n}`; return to; }
/** The desk, once what it had put up is no longer up: with that back on it, markers of the talk and all. last: what was up before this. */
export function backOnDesk(desk, on, last = null) {
  if ( !desk.out || (desk.out === on.shown) ) return desk;
  const from = (on.was === desk.out) ? on : (last?.shown === desk.out) ? last : desk;
  const { title, ...rest } = contentOf(from);
  return { title, id: from.id ?? "", ...rest, out: "" };
}

/** What a change of the setting means for a client: "open", "draw" or "close". was: the shown it followed last. */
export const followed = (now, was) => !now ? (was ? "close" : "draw") : (now === was) ? "draw" : "open";

/* -------------------------------------------- */
/*  What is kept                                */
/* -------------------------------------------- */

const EMPTY = { title: "", id: "", img: "", marks: [], kept: [], open: false };
const read = key => { try { return foundry.utils.deepClone(game.settings.get(ID, key) ?? {}); } catch { return {}; } };
/** What is on everybody's screen, if its shown says so. */
export const onScreen = () => { const on = read("briefingShown"); return { ...EMPTY, shown: "", ...(("shown" in on) ? on : read("briefing")) }; };
/** What this GM is preparing. */
export const onDesk = () => { const desk = read("briefingDesk"); if ( "img" in desk ) return { ...EMPTY, out: "", ...desk }; const { shown = "", ...old } = read("briefing"); return { ...EMPTY, ...old, out: shown }; };
let queue = Promise.resolve();
const change = (key, get, fn) => queue = queue.then(() => { const now = get(); return game.settings.set(ID, key, { ...now, ...fn(now) }); }).catch(err => console.error(`${ID} | briefing`, err));
/** Change one of them, one change after another: fn(what it is) gives what changes. A GM's client only. */
export const changeScreen = fn => change("briefingShown", onScreen, fn);
export const changeDesk = fn => change("briefingDesk", onDesk, fn);

/** Those saved, by title. */
export const saved = () => game.journal.filter(j => j.getFlag(ID, "briefing")).sort((a, b) => a.name.localeCompare(b.name));
/** What a saved one holds, as a table. */
export const savedTable = entry => entry ? { ...EMPTY, ...foundry.utils.deepClone(entry.getFlag(ID, "briefing")), title: entry.name, id: entry.id } : null;
const savedBy = id => { const j = id ? game.journal.get(id) : null; return j?.getFlag(ID, "briefing") ? j : null; };
/** Whether a table holds something that is not saved. */
export const unsaved = table => !sameTable(table, savedTable(savedBy(table.id)));

/** Save a table under its title: the one it is, or a new one. Gives what is new about the table. */
export async function saveTable(table, { asNew = false } = {}) {
  const J = foundry.documents.JournalEntry.implementation, F = foundry.documents.Folder.implementation, was = asNew ? null : savedBy(table.id), { title, ...flag } = contentOf(table);
  let name = title.trim() || game.i18n.localize("SAGA.Briefing.untitled");
  // The picture is a page as well, so that the entry can be looked at in the journal. What counts is the flag.
  const page = { name, type: "image", src: flag.img };
  if ( was ) {
    await was.update({ name, [`flags.${ID}.briefing`]: flag });
    const old = was.pages.find(p => p.type === "image");
    if ( old && !flag.img ) await old.delete(); else if ( old ) await old.update({ name, src: flag.img }); else if ( flag.img ) await was.createEmbeddedDocuments("JournalEntryPage", [page]);
    return { title: name, id: was.id };
  }
  name = page.name = freeTitle(name, saved().map(j => j.name));
  const folder = game.folders.find(f => (f.type === "JournalEntry") && f.getFlag(ID, "briefings")) ?? await F.create({ name: game.i18n.localize("SAGA.Briefing.folder"), type: "JournalEntry", flags: { [ID]: { briefings: true } } });
  const entry = await J.create({ name, folder: folder.id, ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE }, pages: flag.img ? [page] : [], flags: { [ID]: { briefing: flag } } });
  return { title: name, id: entry.id };
}

/** Called at init. */
export function registerBriefing() {
  let was = "", last = null;
  const windows = () => import("./briefing-window.mjs");
  const follow = async () => {
    const on = onScreen(), now = on.shown, what = followed(now, was), turned = now !== was, before = last;
    was = now; last = on;
    if ( turned ) ui.controls?.render({ reset: true });
    if ( game.user.isGM && onDesk().out && (onDesk().out !== now) ) await changeDesk(desk => backOnDesk(desk, on, before));
    const W = await windows();
    // Whoever is at work on something else is not interrupted. Taken down, it goes from every screen but that of a GM who is working.
    if ( (what === "open") && !W.workedOn() ) W.openBriefing({ live: true }); else if ( (what === "close") && !W.workedOn() ) W.closeBriefing(); else W.drawBriefing();
  };
  game.settings.register(ID, "briefing", { scope: "world", config: false, type: Object, default: {}, onChange: follow });
  game.settings.register(ID, "briefingShown", { scope: "world", config: false, type: Object, default: {}, onChange: follow });
  game.settings.register(ID, "briefingDesk", { scope: "client", config: false, type: Object, default: {}, onChange: async () => (await windows()).drawBriefing() });
  Hooks.once("ready", () => { if ( onScreen().shown || (game.user.isGM && onDesk().out) ) follow(); });
  onRelay("briefing", async (data, user) => {
    let ok = false;
    await changeScreen(on => { const marks = theirDeed(on, { by: user.id, who: user.character?.name || user.name }, data); ok = !!marks; return ok ? { marks } : {}; });
    return ok;
  });
  for ( const hook of ["createJournalEntry", "updateJournalEntry", "deleteJournalEntry"] ) Hooks.on(hook, async entry => { if ( game.user.isGM && entry.getFlag(ID, "briefing") ) (await windows()).drawBriefing(); });
  addTool("sagaBriefing", { group: "session", title: "SAGA.Briefing.title", icon: "fa-solid fa-map-location-dot", open: async () => (await windows()).openBriefing({ own: true }), when: () => game.user.isGM || !!onScreen().shown });
}
