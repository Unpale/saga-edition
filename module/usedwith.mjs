/**
 * What a roll is made with, and where: the facts a modifier can be tied to that no number holds.
 *
 *   withThis, withChosen    the roll is made with the thing the line is on, or with the one chosen on it (its `chosenItem`)
 *   usingChosen             the thing chosen is in use: held, worn, piloted, or what the roll is made with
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

/** The facts of a roll made with a thing. */
export function factsOfThing(item, species = "") {
  if ( !item ) return [];
  const id = item.id ?? item._id;
  return [`with:${id}`, `using:${id}`];
}

/**
 * The systems of a droid that a weapon of its is made from: an appendage's own attack, a system that is a weapon (droid.mjs keeps
 * both in step with the systems). What is so of the system is so of the weapon.
 */
export function madeFrom(weapon, items) {
  const { appendage = "", builtIn = "" } = weapon?.flags?.[ID] ?? {};
  if ( !appendage && !builtIn ) return [];
  return [...(items ?? [])].filter(i => (i.type === "droidSystem") && ((appendage && (i.system?.appendage === appendage)) || (builtIn && [...(i.system?.builtInWeapons ?? [])].some(n => low(n) === builtIn))));
}

const saysWhen = (item, key) => [...(item?.system?.modifiers ?? [])].some(m => [...(m.when ?? []), ...(m.whenAny ?? [])].includes(key));
/** Whether something of an item waits for a thing to be chosen on it. */
export const wantsThing = item => saysWhen(item, "withChosen") || saysWhen(item, "usingChosen");

/**
 * What may be chosen on an item: its owner's own things, each once. A quirk is no thing; a weapon made from a system is that system; and
 * where the item is a quirk, what another quirk has already is left out (it is another part each time).
 */
export function thingsToChoose(item, items) {
  const all = [...(items ?? [])], id = i => i.id ?? i._id, quirk = i => i.system?.category === "quirk";
  const taken = quirk(item) ? all.filter(i => (id(i) !== id(item)) && quirk(i)).map(i => i.system.chosenItem).filter(Boolean) : [];
  return all.filter(i => THINGS.has(i.type) && (id(i) !== id(item)) && !quirk(i) && !madeFrom(i, all).length && !taken.includes(id(i)));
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
  const named = k => /^(with|using):/.test(k), lines = open(reminders, targets, { tags, when }, named);
  if ( !lines.length ) return [];
  const ids = new Set(lines.flatMap(r => [...(r.when ?? []), ...(r.whenAny ?? [])]).filter(k => named(k) && !when.includes(k)).map(k => k.slice(k.indexOf(":") + 1)));
  const wanted = needs.flatMap(n => String(n).split("|")).map(low).filter(Boolean);
  const list = [...(items ?? [])].filter(i => THINGS.has(i.type) && !i.system?.broken && !i.system?.natural && !["stowed", "dropped"].includes(i.system?.carry) && ids.has(i.id ?? i._id));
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
export function weaponFacts(actor, item, bare = false) {
  if ( bare || !item?.id ) return [];
  const from = madeFrom(item, actor?.items);
  if ( item.system?.natural && !from.length ) return [];
  const facts = [item, ...from].flatMap(i => factsOfThing(i, actor?.system?.speciesName ?? ""));
  return [...facts, ...inUse(actor?.items).filter(k => !facts.includes(k))];
}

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
    const mine = item.actor, now = item.system.chosenItem, craft = (mine && saysWhen(item, "usingChosen")) ? game.actors.filter(a => (a.type === "vehicle") && a.testUserPermission(game.user, "LIMITED")) : [];
    const list = mine ? [...thingsToChoose(item, mine.items).map(i => [i.id, i.name]), ...craft.map(a => [a.uuid, a.name])].sort((a, b) => a[1].localeCompare(b[1])) : [];
    const pick = document.createElement("select"); pick.name = chosen.name; pick.disabled = chosen.disabled;
    pick.innerHTML = `<option value="">${esc(W("noThing"))}</option>${list.map(([id, name]) => `<option value="${esc(id)}"${(id === now) ? " selected" : ""}>${esc(name)}</option>`).join("")}`;
    chosen.replaceWith(pick);
  }
  // On the page that is only read: a quirk's part, with the way to choose it.
  const read = item?.isOwner && partOfQuirk(item) ? root?.querySelector('[data-pane-body="view"]') : null;
  if ( read && !read.querySelector(".saga-part-pick") ) {
    const label = game.i18n.localize("SAGA.Item.ChosenItem"), facts = read.querySelector("dl.facts") ?? read.appendChild(Object.assign(document.createElement("dl"), { className: "facts" }));
    let line = [...facts.children].find(f => f.querySelector("dt")?.textContent === label);
    if ( !line ) { line = document.createElement("div"); line.innerHTML = `<dt>${esc(label)}</dt><dd></dd>`; facts.append(line); }
    line.querySelector("dd").replaceChildren(partButton(item));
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

/* -------------------------------------------- */
/*  The part a droid's quirk is about           */
/* -------------------------------------------- */

/** A quirk on a creature that is about one of its things. */
const partOfQuirk = item => (item?.type === "droidSystem") && (item.system.category === "quirk") && !!item.actor && wantsThing(item);

/** Which of the droid's things it is: asked of whoever gives the quirk, and again from its button. */
export async function choosePart(item) {
  const { pickFrom } = await import("./picker.mjs"), list = thingsToChoose(item, item.actor.items);
  const kind = i => (i.type === "droidSystem") ? game.i18n.localize(`SAGA.DroidSystem.${i.system.category}`) : game.i18n.localize(`TYPES.Item.${i.type}`);
  const got = await pickFrom(list.map(i => ({ id: i.id, name: i.name, img: i.img, words: kind(i) })).sort((a, b) => a.name.localeCompare(b.name)), { title: `${item.actor.name}: ${item.name}` });
  return got ? item.update({ "system.chosenItem": got.id }) : null;
}

function partButton(item) {
  const now = thingName(item, item.system.chosenItem), button = document.createElement("button");
  button.type = "button"; button.className = `tag${now ? "" : " fault"} saga-part-pick`;
  button.innerHTML = `<i class="fa-solid fa-magnifying-glass" inert></i> ${esc(now || W("choosePart"))}`;
  button.addEventListener("click", event => { event.preventDefault(); event.stopPropagation(); return choosePart(item); });
  return button;
}

/** On the droid's own sheet: each such quirk with its part beside its name. */
function partsOnSheet(app, html) {
  const root = (html instanceof HTMLElement) ? html : html?.[0], actor = app.document;
  if ( !root || !(actor instanceof foundry.documents.Actor) || !actor.isOwner ) return;
  for ( const item of (actor.itemTypes.droidSystem ?? []).filter(partOfQuirk) ) for ( const name of root.querySelectorAll(`[data-item-id="${item.id}"] .item-name, [data-quirk-id="${item.id}"]`) ) {
    if ( !name.parentElement.querySelector(`[data-part-of="${item.id}"]`) ) { const b = partButton(item); b.dataset.partOf = item.id; name.after(b); }
  }
}

const personName = uuid => { try { return uuid ? (fromUuidSync(uuid)?.name ?? "") : ""; } catch { return ""; } };

/** The name of what a field of this kind holds, for a sheet that is only read. */
export const thingName = (item, id) => item?.actor?.items?.get(id)?.name ?? personName(String(id ?? "").includes(".") ? id : "");

/** What a line of an item waits for, by the name of the thing chosen on it: " (made with Claw)". Empty: it waits for none. */
export function tiedWords(item, modifier) {
  const when = [...(modifier.when ?? []), ...(modifier.whenAny ?? [])], name = thingName(item, item?.system?.chosenItem);
  const said = [["withChosen", "madeWithIt"], ["usingChosen", "itInUse"]].filter(([key]) => when.includes(key)).map(([key, own]) => name ? W(own, { name }) : game.i18n.localize(`SAGA.When.${key}`));
  return said.length ? ` (${said.join(", ")})` : "";
}

/** Called at init. */
export function registerUsedWith() {
  Hooks.on("renderSceneConfig", (app, html) => groundChoice(app, html, "scene"));
  Hooks.on("renderRegionConfig", (app, html) => groundChoice(app, html, "region"));
  Hooks.on("renderItemSheetV2", pickers);
  Hooks.on("renderActorSheetV2", partsOnSheet);
  // A quirk that is about one of the droid's things: which one is asked as it comes.
  Hooks.on("createItem", (item, options, userId) => { if ( (userId === game.user.id) && !item.pack && partOfQuirk(item) && !item.system.chosenItem ) choosePart(item); });
}
