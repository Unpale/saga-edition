/**
 * Mission briefing: a picture the GM has put on the holographic table, on everybody's screen, with the markers dropped on it while the plan
 * is talked through.
 *
 *     The world setting "briefing" ({ shown, img, marks, kept }), written by the GM's client only; every client follows it.
 *     shown: "" while only the GM has it; an id of its own each time it is put up for everyone, so whoever closed theirs keeps it closed
 *     marks: [{ id, n, kind, x, y }]   n: its number; kind: "" or one of KINDS; x, y: where on the picture, 0 to 1 from its top left corner
 *
 *     kept: [{ img, marks }]   the other pictures that have markers, by their paths, the one put away longest ago first; no more than KEEP
 *
 * The window is briefing-window.mjs.
 */
import { addTool } from "./toolbar.mjs";

const ID = "saga-edition";

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** What a marker may say it is. */
export const KINDS = ["entry", "objective", "danger", "exit"];

const within = v => Math.round(Math.min(1, Math.max(0, Number(v) || 0)) * 10000) / 10000;
/** The number a new marker gets: the lowest that is free, so that the others keep theirs. */
export function nextNumber(marks) { const taken = new Set(marks.map(m => m.n)); let n = 1; while ( taken.has(n) ) n++; return n; }
export const placeMark = (marks, { id, kind = "", x, y }) => [...marks, { id, n: nextNumber(marks), kind: KINDS.includes(kind) ? kind : "", x: within(x), y: within(y) }];
export const moveMark = (marks, id, x, y) => marks.map(m => (m.id === id) ? { ...m, x: within(x), y: within(y) } : m);
export const dropMark = (marks, id) => marks.filter(m => m.id !== id);

/** How many pictures are remembered besides the one in view. */
export const KEEP = 24;
/** Another picture comes into view with its own markers, and the one before is put away with its. Gives what changes. */
export function turnTo({ img, marks, kept = [] }, next) {
  if ( !next || (next === img) ) return {};
  const others = kept.filter(p => ![img, next].includes(p.img));
  if ( img && marks.length ) others.push({ img, marks });
  return { img: next, marks: kept.find(p => p.img === next)?.marks ?? [], kept: others.slice(-KEEP) };
}

/** What a change of the setting means for a client: "open", "draw" or "close". was: the shown it followed last. */
export const followed = (now, was) => !now ? (was ? "close" : "draw") : (now === was) ? "draw" : "open";

/* -------------------------------------------- */
/*  What is kept                                */
/* -------------------------------------------- */

const EMPTY = { shown: "", img: "", marks: [], kept: [] };
export const briefing = () => { try { return { ...EMPTY, ...foundry.utils.deepClone(game.settings.get(ID, "briefing") ?? {}) }; } catch { return { ...EMPTY }; } };
let queue = Promise.resolve();
/** Change it, one change after another: fn(what it is) gives what changes. The GM's client only. */
export const changeBriefing = fn => queue = queue.then(() => { const now = briefing(); return game.settings.set(ID, "briefing", { ...now, ...fn(now) }); }).catch(err => console.error(`${ID} | briefing`, err));

/** Called at init. */
export function registerBriefing() {
  let was = "";
  const windows = () => import("./briefing-window.mjs");
  const follow = async () => {
    const now = briefing().shown, what = followed(now, was), turned = now !== was;
    was = now;
    if ( turned ) ui.controls?.render({ reset: true });
    const W = await windows();
    // Taken down, it goes from every screen but that of the GM who is working on it.
    if ( what === "open" ) W.openBriefing(); else if ( (what === "close") && !W.workedOn() ) W.closeBriefing(); else W.drawBriefing();
  };
  game.settings.register(ID, "briefing", { scope: "world", config: false, type: Object, default: EMPTY, onChange: follow });
  Hooks.once("ready", () => { if ( briefing().shown ) follow(); });
  addTool("sagaBriefing", { title: "SAGA.Briefing.title", icon: "fa-solid fa-map-location-dot", open: async () => (await windows()).openBriefing({ own: true }), when: () => game.user.isGM || !!briefing().shown });
}
