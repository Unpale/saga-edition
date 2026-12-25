/**
 * What a roll is made with, and where: the facts a modifier can be tied to that no number holds.
 *
 *   withThis, withChosen    the roll is made with the thing the line is on, or with the one chosen on it (its `chosenItem`)
 *   usingChosen             the thing chosen is in use: held, worn, piloted, or what the roll is made with
 *   notMadeForMe            the roll is made with gear whose makers did not make it for its user's species (its `madeFor`)
 *   bySight, byHearing      which of the two a Perception check goes by
 *   opposedCheck            the check is set against another's; plainCheck: no use of the skill was named, so nothing tells
 *   inAquatic, inArctic, inDesert, inSubterranean   the kind of ground the scene, or the region stood in, is said to be
 *   fittedHere, strangerHere    at a station of a craft made to one person's measure: theirs, or somebody else's
 *
 * The first three and the last two name the item they are about: collectModifiers turns them into "with:<id>", "using:<id>",
 * "fitted:<id>", "stranger:<id>" (tiedTo, below), and those are the facts a roll carries.
 * What the table can tell is told by itself; the rest is one choice in the roll window, there only for one who has such a line.
 */
import { SAGA } from "./config.mjs";

const ID = "saga-edition";
const W = (key, data) => data ? game.i18n.format(`SAGA.Used.${key}`, data) : game.i18n.localize(`SAGA.Used.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const low = v => String(v ?? "").trim().toLowerCase();
const GEAR = new Set(["weapon", "armor", "equipment"]), THINGS = new Set([...GEAR, "droidSystem"]);

/** The fact a line of an item asks for, with the item it means. */
export const tiedTo = (key, id, chosen = "", leaning = "") => ({ leansWell: (leaning === "well") ? "" : "never", leansIll: (leaning === "ill") ? "" : "never", withThis: `with:${id}`, withChosen: `with:${chosen || "?"}`, usingChosen: `using:${chosen || "?"}`, fittedHere: `fitted:${id}`, strangerHere: `stranger:${id}` })[key] ?? key;

/** Whether a thing was made for this species. A species with variants in brackets is also its plain self. */
export const madeForSpecies = (madeFor, species) => { const mine = [low(species), low(String(species ?? "").split("(")[0])]; return [...(madeFor ?? [])].some(n => mine.includes(low(n))); };

/** The facts of a roll made with a thing. */
export function factsOfThing(item, species = "") {
  if ( !item ) return [];
  const id = item.id ?? item._id;
  return [`with:${id}`, `using:${id}`, ...((GEAR.has(item.type) && !item.system?.natural && !madeForSpecies(item.system?.madeFor, species)) ? ["notMadeForMe"] : [])];
}

/** What is in use without anybody saying so: what is in hand, what is worn. */
export const inUse = items => (items?.[Symbol.iterator] ? [...items] : []).filter(i => GEAR.has(i.type) && !i.system?.broken && (["held", "worn"].includes(i.system?.carry) || i.system?.equipped)).map(i => `using:${i.id ?? i._id}`);

const has = (r, test) => [...(r.when ?? []), ...(r.whenAny ?? []), ...(r.unless ?? [])].some(test);
/** The lines that could count on this roll, if the fact they wait for were so. */
const open = (reminders, targets, { tags = [], when = [] } = {}, asked) => (reminders ?? []).filter(r => targets.includes(r.target) && !r.kind && (!r.onlyFor?.length || r.onlyFor.some(t => tags.includes(t)))
  && (!r.skillUse || when.includes(r.skillUse)) && has(r, asked) && (r.when ?? []).every(k => asked(k) || when.includes(k)));

/**
 * The things a roll may be made with, where it matters to this character: [{ item, now }]. now: what the use says it is made with.
 * @param {object[]} items      The character's things
 * @param {string[]} [o.needs]  What the use rolled needs, by name ("Medpac | Medical Kit")
 */
export function thingsFor(reminders, targets, items, { tags = [], when = [], needs = [] } = {}) {
  const named = k => /^(with|using):/.test(k), lines = open(reminders, targets, { tags, when }, k => named(k) || (k === "notMadeForMe"));
  if ( !lines.length ) return [];
  const any = lines.some(r => has(r, k => k === "notMadeForMe")), ids = new Set(lines.flatMap(r => [...(r.when ?? []), ...(r.whenAny ?? [])]).filter(k => named(k) && !when.includes(k)).map(k => k.slice(k.indexOf(":") + 1)));
  const wanted = needs.flatMap(n => String(n).split("|")).map(low).filter(Boolean);
  const list = [...(items ?? [])].filter(i => THINGS.has(i.type) && !i.system?.broken && !i.system?.natural && !["stowed", "dropped"].includes(i.system?.carry) && (ids.has(i.id ?? i._id) || (any && GEAR.has(i.type))));
  const fits = i => wanted.some(n => [low(i.name), ...[...(i.system?.servesAs ?? [])].map(low)].some(c => c.includes(n)));
  const now = list.find(fits) ?? null;
  return list.map(item => ({ item, now: item === now }));
}

/** Whether it matters to this character's roll which sense it goes by. */
export const senseMatters = (reminders, targets, o = {}) => targets.includes("skill.perception") && (open(reminders, targets, o, k => ["bySight", "byHearing"].includes(k)).length > 0);

/** Which sense is left, where one cannot serve: "bySight", "byHearing", or "" with both. */
export const senseLeft = ({ blind = false, deaf = false, clear = null } = {}) => (blind || (clear === false)) ? "byHearing" : deaf ? "bySight" : "";

/** The kind of ground: the region's where one says, or else the scene's. */
export const groundFact = kind => SAGA.grounds.includes(kind) ? `in${kind[0].toUpperCase()}${kind.slice(1)}` : "";

/* -------------------------------------------- */
/*  In a running game                           */
/* -------------------------------------------- */

const tokenOf = actor => actor?.token ?? actor?.getActiveTokens?.(false, true)?.find(t => t.parent === globalThis.canvas?.scene) ?? null;

/** The kind of ground a creature stands on: "desert", or "" where nobody said. */
export function groundOf(actor) {
  const token = tokenOf(actor), scene = token?.parent;
  if ( !scene ) return "";
  return [...(scene.regions ?? [])].find(r => r.flags?.[ID]?.ground && r.tokens?.has(token))?.flags[ID].ground ?? scene.flags?.[ID]?.ground ?? "";
}

/**
 * A check's use with what it is made with: the facts known already, the choices of its window, and what the answers mean.
 * @param {Actor} actor
 * @param {object|null} use       As promptCheck has it
 * @param {string[]} targets
 */
export function withThings(actor, use, targets, tags = []) {
  const mods = actor?.system?.modifiers?.reminders ?? [], items = [...(actor?.items ?? [])], species = actor?.system?.speciesName ?? "";
  const known = [...new Set([...(use?.when ?? []), ...inUse(items), ...(use?.key || use?.named ? [] : ["plainCheck"]), ...(use?.opposed ? ["opposedCheck"] : [])])];
  const names = tags.map(low), ground = groundFact(groundOf(actor)); if ( ground ) known.push(ground);
  const things = thingsFor(mods, targets, items, { tags: names, when: known, needs: use?.needs ?? [] });
  let sense = "", asksSense = false;
  if ( senseMatters(mods, targets, { tags: names, when: known }) ) {
    const a = tokenOf(actor), b = [...(game.user?.targets ?? [])][0]?.document ?? null;
    const clear = (a?.object && b?.object && (a.parent === b.parent) && globalThis.canvas?.ready) ? !CONFIG.Canvas.polygonBackends.sight.testCollision(a.object.center, b.object.center, { type: "sight", mode: "any" }) : null;
    sense = senseLeft({ blind: !!actor.statuses?.has("blind"), deaf: !!actor.statuses?.has("deaf"), clear });
    asksSense = !sense;
  }
  if ( sense ) known.push(sense);
  if ( !things.length && !asksSense ) return { ...(use ?? {}), when: known };
  const now = things.find(t => t.now)?.item.id ?? "";
  const html = `<fieldset class="saga-made-with">${things.length ? `<div class="cover-line"><span class="who">${esc(W("madeWith"))}</span><select name="with.item"><option value="">${esc(W("nothing"))}</option>${
    things.map(t => `<option value="${t.item.id}"${t.now ? " selected" : ""}>${esc(t.item.name)}</option>`).join("")}</select></div>` : ""}${
    asksSense ? `<div class="cover-line"><span class="who">${esc(W("goesBy"))}</span><select name="with.sense"><option value="bySight">${esc(W("sight"))}</option><option value="byHearing">${esc(W("hearing"))}</option></select></div>` : ""}</fieldset>`;
  return { ...(use ?? {}), when: known, html: `${use?.html ?? ""}${html}`, resolve: (picked = {}) => {
    const r = use?.resolve?.(picked) ?? {}, id = picked["with.item"] ?? now, item = id ? items.find(i => i.id === id) : null;
    return { ...r, when: [...(r.when ?? []), ...factsOfThing(item, species), ...(asksSense ? [picked["with.sense"] || "bySight"] : [])] };
  } };
}

/** What is so of an attack with a weapon: the same facts, with nothing to ask. */
export const weaponFacts = (actor, item, bare = false) => (bare || !item?.id || item.system?.natural) ? [] : [...factsOfThing(item, actor?.system?.speciesName ?? ""), ...inUse(actor?.items).filter(k => k !== `using:${item.id}`)];

/** The kind of ground, in the settings of a scene or of a region. */
function groundChoice(app, html, where) {
  const root = (html instanceof HTMLElement) ? html : html?.[0], now = app.document?.flags?.[ID]?.ground ?? "";
  if ( !root || root.querySelector(".saga-ground-kind") ) return;
  const box = document.createElement("fieldset"); box.className = "saga-ground-kind";
  box.innerHTML = `<legend>${esc(W("ground.title"))}</legend><div class="form-group"><label>${esc(W("ground.label"))}</label><div class="form-fields"><select name="flags.${ID}.ground"><option value="">${esc(W((where === "scene") ? "ground.none" : "ground.asScene"))}</option>${
    SAGA.grounds.map(k => `<option value="${k}"${(k === now) ? " selected" : ""}>${esc(W(`ground.${k}`))}</option>`).join("")}</select></div></div>`;
  (root.querySelector(where === "scene" ? '.tab[data-tab="basics"]' : '.tab[data-tab="appearance"]') ?? root.querySelector("form") ?? root).append(box);
}

/** A field that holds one of the owner's own things, or a person: a choice in place of an id. */
function pickers(app, html) {
  const root = (html instanceof HTMLElement) ? html : html?.[0], item = app.item ?? app.document;
  const chosen = root?.querySelector('input[name="system.chosenItem"]');
  if ( chosen ) {
    const mine = item.actor, now = item.system.chosenItem, craft = mine ? game.actors.filter(a => (a.type === "vehicle") && a.testUserPermission(game.user, "LIMITED")) : [];
    const list = mine ? [...mine.items.filter(i => THINGS.has(i.type) && (i.id !== item.id)).map(i => [i.id, i.name]), ...craft.map(a => [a.uuid, a.name])].sort((a, b) => a[1].localeCompare(b[1])) : [];
    const pick = document.createElement("select"); pick.name = chosen.name; pick.disabled = chosen.disabled;
    pick.innerHTML = `<option value="">${esc(W("noThing"))}</option>${list.map(([id, name]) => `<option value="${esc(id)}"${(id === now) ? " selected" : ""}>${esc(name)}</option>`).join("")}`;
    chosen.replaceWith(pick);
  }
  const whose = root?.querySelector('input[name="system.fittedFor"]');
  if ( whose && !whose.dataset.sagaPick ) {
    whose.dataset.sagaPick = "1"; whose.type = "hidden";
    const button = document.createElement("button"); button.type = "button"; button.disabled = whose.disabled;
    button.textContent = personName(whose.value) || W("nobody");
    button.addEventListener("click", async () => {
      const { pickFrom } = await import("./picker.mjs"), people = game.actors.filter(a => (a.type !== "vehicle") && a.testUserPermission(game.user, "LIMITED"));
      const got = await pickFrom([{ id: "", name: W("nobody"), img: "icons/svg/cancel.svg", words: "" }, ...people.map(a => ({ id: a.uuid, name: a.name, img: a.img, words: "" }))], { title: item.name });
      if ( got ) await item.update({ "system.fittedFor": got.id });
    });
    whose.after(button);
  }
}
const personName = uuid => { try { return uuid ? (fromUuidSync(uuid)?.name ?? "") : ""; } catch { return ""; } };

/** The name of what a field of this kind holds, for a sheet that is only read. */
export const thingName = (item, id) => item?.actor?.items?.get(id)?.name ?? personName(String(id ?? "").includes(".") ? id : "");

/** Called at init. */
export function registerUsedWith() {
  Hooks.on("renderSceneConfig", (app, html) => groundChoice(app, html, "scene"));
  Hooks.on("renderRegionConfig", (app, html) => groundChoice(app, html, "region"));
  Hooks.on("renderItemSheetV2", pickers);
}
