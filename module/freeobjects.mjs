/**
 * Free-standing objects on the map: a crate, a boulder, a machine, a statue, a barricade. Whatever stands there and is no creature's,
 * no wall and no console.
 *
 *     Attacking an object: an unattended, immobile object has Reflex Defense 5 + its size modifier. It has damage reduction (a
 *     lightsaber ignores it), hit points and a damage threshold. At 0 hit points it is disabled; if the damage that brings it there
 *     also reaches its threshold it is destroyed. Damage of one attack that reaches the threshold moves it a step down the condition
 *     track, and five steps disable it. A manufactured object has the figures of its size; one of a substance has that substance's
 *     damage reduction and so many hit points for each centimetre of thickness (the table gives a substance no threshold and no
 *     Strength: with no threshold, what brings it to 0 hit points breaks it for good).
 *     Breaking it with sudden force is a Strength check, a standard action, against its break DC (15 + its Strength modifier), with
 *     the penalty of its steps on the condition track taken off the DC.
 *     Repair (Mechanics, trained, a tool kit, an hour, DC 20): an object regains 1d8 hit points and its steps are gone.
 *     Jury-Rig (Mechanics, trained, a full round, DC 25): a disabled device moves +2 steps and gains 1d8 hit points until the fight is over.
 *     Disable Device (Mechanics, trained, a security kit): DC 15 for a simple device, 20 for a tricky one, 25 for a complex one.
 *     Cover: terrain such as a cargo crate gives cover; a low object gives none against an attacker in its own or the next square.
 *
 * One is a Tile of the scene with `flags.saga-edition.object`, so it is a document of Foundry's own: seen by everyone, dragged, turned,
 * hidden, copied and deleted with the tile tools, and every change of it (put down, moved, hurt, removed) is a step of Foundry's own undo
 * on the tiles layer, as a blow on a wall is on the walls layer. The flag holds what it is:
 *   kind      which picture (SAGA.freeObjects.kinds); size; material ("" manufactured, or a key of SAGA.wallSubstances) and cm of thickness
 *   own       { dr, hp, threshold, breakDc }: a figure of the GM's own in place of the table's (empty: the table's)
 *   cover     "" none, "low" a low object, "wall" a barrier (read by module/cover.mjs through coverLines)
 *   device    it is a machine, and how hard a device to disable (SAGA.freeObjects.devices; empty: no machine); off: it has been disabled
 *   after     "gone": destroyed, it is taken off the map; "wreck": its wreck stays, as nothing but a picture
 *   holds     what a search of it finds (the GM's words: they are the answer offered to the GM when a Search of it succeeds)
 *   taken, steps, state ("" | "disabled" | "destroyed"), rig (what it goes back to when a jury-rig ends)
 * To attacks and checks it is one more kind of thing in module/objects.mjs (THINGS.object): clicked with the target tool it gets a
 * hidden stand-in token like a wall's, and damage, a Strength check and the Mechanics uses made on that stand-in come here.
 */

import { SAGA } from "./config.mjs";
import { addTool } from "./toolbar.mjs";

const ID = "saga-edition";
const F = (key, data) => data ? game.i18n.format(`SAGA.Object.${key}`, data) : game.i18n.localize(`SAGA.Object.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const FIGURES = ["dr", "hp", "threshold", "breakDc"];
const TINT = { "": "#ffffff", disabled: "#8f8f8f", destroyed: "#4a4a4a" };

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

const num = v => ((v === null) || (v === undefined) || (v === "") || !Number.isFinite(Number(v))) ? null : Math.max(0, Math.floor(Number(v)));

/**
 * What an object is to an attack: { dr, hp, threshold, breakDc, strength, reflex, squares }. The table's figures for its size, or its
 * substance's, each replaced by the GM's own where one is given.
 */
export function objectFigures(o = {}, T = SAGA) {
  const size = T.objects.manufactured[o.size] ? o.size : "medium", row = T.objects.manufactured[size], sub = T.wallSubstances[o.material] ?? null;
  const out = sub ? { dr: sub.dr, hp: Math.max(1, Math.round(sub.perCm * (Number(o.cm) || 0))), threshold: 0, breakDc: 0, strength: 0 }
    : { dr: row.dr, hp: row.hp, threshold: row.threshold, breakDc: row.breakDc, strength: row.strength };
  for ( const key of FIGURES ) { const own = num(o.own?.[key]); if ( own !== null ) out[key] = (key === "hp") ? Math.max(1, own) : own; }
  return { ...out, reflex: T.objects.reflex.unattended + (T.sizes[size]?.reflex ?? 0), squares: T.vehicleSizes?.[size]?.space ?? 1 };
}

/** Where its tile lies when it is put down at a point: whole squares for Medium and larger, the middle of one square for smaller. */
export function tileBox(size, point, grid, T = SAGA) {
  const n = T.vehicleSizes?.[size]?.space ?? 1, part = T.freeObjects.small[size] ?? 1, side = Math.round(n * grid * part);
  const x = Math.floor((point.x - ((n - 1) * grid / 2)) / grid) * grid, y = Math.floor((point.y - ((n - 1) * grid / 2)) / grid) * grid, off = Math.round((n * grid - side) / 2);
  return { x: x + off, y: y + off, width: side, height: side };
}

/** The whole squares a tile stands in, as one rectangle. (A sliver over a line of the grid is not a square more.) */
export function footprint({ x, y, width, height }, grid) {
  const x0 = Math.floor((x + Math.min(width, grid) * 0.2) / grid) * grid, y0 = Math.floor((y + Math.min(height, grid) * 0.2) / grid) * grid;
  const x1 = Math.ceil((x + width - Math.min(width, grid) * 0.2) / grid) * grid, y1 = Math.ceil((y + height - Math.min(height, grid) * 0.2) / grid) * grid;
  return { x: x0, y: y0, w: Math.max(grid, x1 - x0), h: Math.max(grid, y1 - y0) };
}

/**
 * What becomes of it after a blow or a break: { taken, steps, state }. `now` is what the blow came to (hitStretch: taken, steps, down,
 * destroyed), or { broke: true } for a Strength check that succeeded. Broken by force, destroyed, or brought down with no threshold
 * to say otherwise, it is destroyed; brought down, disabled.
 */
export function afterBlow(o = {}, now = {}, stats = objectFigures(o)) {
  const taken = Math.max(now.taken ?? 0, o.taken ?? 0), steps = Math.max(now.steps ?? 0, o.steps ?? 0);
  const gone = !!now.broke || !!now.destroyed || (!!now.down && !(stats.threshold > 0));
  return { taken, steps, state: gone ? "destroyed" : now.down ? "disabled" : (o.state ?? "") };
}

/** What a repair gives back: so many hit points, the steps gone; it works again once it has a hit point. */
export function mendObject(o = {}, back = 0, hp = objectFigures(o).hp) {
  const taken = Math.max(0, (o.taken ?? 0) - Math.max(0, back));
  return { taken, steps: 0, state: (taken < hp) ? "" : "disabled", off: false, rig: null };
}

/** A jury-rig: so many steps up and so many hit points, until the fight is over; what it goes back to is kept in `rig`. */
export function juryRig(o = {}, back = 0, steps = 2, hp = objectFigures(o).hp) {
  const taken = Math.max(0, Math.min(o.taken ?? 0, hp) - Math.max(0, back)), left = Math.max(0, (o.steps ?? 0) - steps);
  return { taken, steps: left, state: ((taken < hp) && (left < SAGA.objectDisabledSteps)) ? "" : "disabled", off: false,
    rig: o.rig ?? { taken: o.taken ?? 0, steps: o.steps ?? 0, state: o.state ?? "", off: !!o.off } };
}

/** The four sides of each object that gives cover, as the lines module/cover.mjs reads: [{ a, b, kind }]. */
export function coverSides(objects, grid) {
  const out = [];
  for ( const { rect, cover } of objects ) {
    if ( (cover !== "low") && (cover !== "wall") ) continue;
    const [x, y, X, Y] = [rect.x, rect.y, rect.x + rect.w, rect.y + rect.h];
    for ( const [a, b, c, d] of [[x, y, X, y], [X, y, X, Y], [X, Y, x, Y], [x, Y, x, y]] ) out.push({ a: { x: a, y: b }, b: { x: c, y: d }, kind: cover });
  }
  return out;
}

/* -------------------------------------------- */
/*  On the scene                                */
/* -------------------------------------------- */

/** What a tile is as an object. Null: an ordinary tile. */
export const objectOf = tile => tile?.flags?.[ID]?.object ?? null;
const standing = tile => { const o = objectOf(tile); return !!o && (o.state !== "destroyed"); };
const onLevel = (tile, level) => !tile.levels?.size || !level || tile.levels.has(level);
// (A tile's place is that of its picture's anchor, by default its middle: its squares are counted from its top left corner.)
const rectOf = tile => footprint({ x: tile.x - tile.width * (tile.texture?.anchorX ?? 0.5), y: tile.y - tile.height * (tile.texture?.anchorY ?? 0.5), width: tile.width, height: tile.height }, tile.parent.grid.size);
const word = o => F(`kinds.${SAGA.freeObjects.kinds[o.kind] ? o.kind : "crate"}`);
/** What it is called, and how it stands in a sentence ({name}) or begins one ({Name}): a name of the GM's stands as it is, a common word gets its article. */
const nameOf = tile => tile.name || word(objectOf(tile));
const subject = tile => tile.name ? tile.name : F("the", { name: word(objectOf(tile)).toLowerCase() });
const called = tile => { const name = subject(tile); return { name, Name: name.charAt(0).toUpperCase() + name.slice(1) }; };
const Msg = () => foundry.documents.ChatMessage.implementation;
const say = (content, { alias = F("title"), gm = false } = {}) => Msg().create({ speaker: { alias }, ...(gm ? { whisper: Msg().getWhisperRecipients("GM").map(u => u.id) } : {}),
  content: `<div class="saga-effect-card"><p>${esc(content)}</p></div>` });

/** The lines of cover the objects of a scene give on one floor, without those the attacker or the target themselves stand for. */
export function coverLines(scene, level = null, tokens = []) {
  const skip = tokens.map(t => t?.flags?.[ID]?.thing).filter(o => o?.kind === "object").map(o => o.id);
  return coverSides(scene.tiles.filter(t => standing(t) && !t.hidden && !skip.includes(t.id) && onLevel(t, level)).map(t => ({ rect: rectOf(t), cover: objectOf(t).cover })), scene.grid.size);
}

/** The Reflex Defense of the object a stand-in stands for. */
export function objectReflex(thing, scene) {
  const o = objectOf(scene?.tiles?.get(thing?.id));
  return o ? objectFigures(o).reflex : SAGA.objects.reflex.unattended;
}

/** Write what an object has become: its figures, and its look (a disabled one is dull, a wreck dark). Destroyed and not kept, it is taken away. */
async function become(tile, change) {
  const o = objectOf(tile), next = { ...o, ...change };
  if ( (next.state === "destroyed") && (o.after !== "wreck") ) return tile.delete();
  return tile.update({ [`flags.${ID}.object`]: change, "texture.tint": TINT[next.state] ?? TINT[""] });
}

/** The entry of THINGS in objects.mjs. */
export const objectThing = {
  /** The one at a point, or no farther from it than so much: { kind, id, i, spots, d }. */
  at(scene, p, within) {
    const g = scene.grid.size, level = canvas?.level?.id ?? null;
    let best = null;
    for ( const tile of scene.tiles ) {
      if ( !standing(tile) || (tile.hidden && !game.user.isGM) || !onLevel(tile, level) ) continue;
      const r = rectOf(tile), d = Math.max(0, r.x - p.x, p.x - (r.x + r.w), r.y - p.y, p.y - (r.y + r.h));
      if ( (d > within) || (best && (best.d <= d)) ) continue;
      const spots = [];
      for ( let i = 0; i < Math.round(r.w / g); i++ ) for ( let j = 0; j < Math.round(r.h / g); j++ ) spots.push({ x: r.x + i * g, y: r.y + j * g, w: g, h: g });
      // (Right on it, it comes before a wall that runs along its side.)
      best = { kind: "object", id: tile.id, i: 0, d: d ? d : -1, spots };
    }
    return best;
  },
  box: true,
  line(scene, thing) {
    const tile = scene.tiles.get(thing.id);
    if ( !tile || !standing(tile) ) return [];
    const r = rectOf(tile), m = scene.grid.size * 0.04, [a, b, c, d] = [[r.x + m, r.y + m], [r.x + r.w - m, r.y + m], [r.x + r.w - m, r.y + r.h - m], [r.x + m, r.y + r.h - m]].map(([x, y]) => ({ x, y }));
    return [{ a, b }, { a: b, b: c }, { a: c, b: d }, { a: d, b: a }];
  },
  name: (scene, thing) => { const tile = scene.tiles.get(thing.id); return (tile && standing(tile)) ? nameOf(tile) : ""; },
  state(scene, thing) {
    const tile = scene.tiles.get(thing.id), o = objectOf(tile);
    return (o && standing(tile)) ? { stats: objectFigures(o), taken: o.taken ?? 0, steps: o.steps ?? 0 } : null;
  },
  /** What is said of a blow. */
  outcome(scene, thing, r) {
    const tile = scene.tiles.get(thing.id), o = objectOf(tile);
    if ( !o ) return "";
    const next = afterBlow(o, r), how = (next.state === "destroyed") ? "destroyed" : ((next.state === "disabled") && (o.state !== "disabled")) ? "disabled" : r.dealt ? "takes" : "holds";
    return F(`blow.${how}`, { ...called(tile), dealt: r.dealt });
  },
  /** What a Strength check does to it. */
  forced(scene, thing, ok) { const tile = scene.tiles.get(thing.id); return tile ? F(ok ? "blow.broken" : "blow.unbroken", called(tile)) : ""; },
  async set(scene, thing, now) {
    const tile = scene.tiles.get(thing.id), o = objectOf(tile);
    if ( o ) await become(tile, afterBlow(o, now));
  }
};

/* -------------------------------------------- */
/*  Skill uses made on one                      */
/* -------------------------------------------- */

/** The object the one thing targeted stands for: { tile, o }, or null. */
function aimedObject(tokens = [...(game.user?.targets ?? [])]) {
  if ( tokens.length !== 1 ) return null;
  const doc = tokens[0].document ?? tokens[0], thing = doc?.flags?.[ID]?.thing, tile = (thing?.kind === "object") ? doc.parent?.tiles.get(thing.id) : null;
  return (tile && standing(tile)) ? { tile, o: objectOf(tile) } : null;
}

/**
 * What a skill use made with an object targeted is set against: { id, dc, hidden } for rollUse's `call`, or null when the use is none
 * of those that work on an object (or this object is nothing to it). How hard a device is to disable is never shown.
 */
export function callFor(use, tokens = undefined) {
  const what = Object.entries(SAGA.freeObjects.uses).find(([, key]) => key === use?.key)?.[0], aim = what ? aimedObject(tokens) : null;
  if ( !aim || (what === "search") ) return null;
  const id = `object:${aim.tile.parent.id}:${aim.tile.id}:${what}`;
  if ( what === "disable" ) {
    const dc = SAGA.freeObjects.devices[aim.o.device];
    if ( !dc || aim.o.off || (aim.o.state === "disabled") ) { ui.notifications.warn(F(dc ? "notRunning" : "noDevice", called(aim.tile))); return null; }
    return { id, dc, hidden: true };
  }
  if ( (what === "juryRig") && !aim.o.off && (aim.o.state !== "disabled") ) { ui.notifications.warn(F("notDisabled", called(aim.tile))); return null; }
  return { id, dc: use.dc || SAGA.freeObjects[what].dc, hidden: false };
}

/** What a search of the object targeted finds, in the GM's words: offered to the GM as the answer when the Search succeeds. */
export function foundIn(message) {
  const r = message?.flags?.[ID]?.useResult;
  if ( !r || (r.key !== SAGA.freeObjects.uses.search) || ((r.targets ?? []).length !== 1) ) return "";
  const aim = aimedObject([game.scenes.get(r.targets[0].scene)?.tokens.get(r.targets[0].token)].filter(Boolean));
  return aim?.o.holds ? `${nameOf(aim.tile)}: ${aim.o.holds}` : "";
}

/** The checks that failed, with their totals: one raised afterwards (a Force Point) is judged again. */
const failed = new Map(), judged = new Set();

/** A check on an object was made, or its result changed: what it does to the object. Done by the GM's client. */
export async function judgeObjectUse(message, again = false) {
  const roll = message?.flags?.[ID]?.roll, [kind, sceneId, tileId, what] = String(roll?.call ?? "").split(":");
  if ( (kind !== "object") || !Number.isFinite(roll.total) || (again ? !(roll.total > (failed.get(message.id) ?? Infinity)) : judged.has(message.id)) ) return;
  judged.add(message.id);
  const tile = game.scenes.get(sceneId)?.tiles.get(tileId), o = objectOf(tile), who = message.speaker?.alias ?? "";
  if ( !o || !standing(tile) ) return void failed.delete(message.id);
  const names = called(tile), stats = objectFigures(o), R = SAGA.freeObjects;
  const dc = (what === "disable") ? (R.devices[o.device] ?? 0) : (R[what]?.dc ?? 0);
  if ( !dc ) return;
  if ( roll.total < dc ) {
    failed.set(message.id, roll.total);
    if ( again ) return;
    await say(F(`use.${what}Fails`, { who, ...names }));
    // (Failed by 5 or more at a device: what comes of it is the GM's to say.)
    if ( (what === "disable") && (roll.total <= dc - 5) ) await say(F("use.badly", { who, ...names }), { gm: true });
    return;
  }
  failed.delete(message.id);
  if ( what === "disable" ) { await become(tile, { off: true }); return say(F("use.disabled", { who, ...names })); }
  const back = (await new foundry.dice.Roll(R[what].heals).evaluate()).total;
  if ( what === "repair" ) {
    const now = mendObject(o, back, stats.hp);
    await become(tile, { ...now, rig: null });
    return say(F(now.state ? "use.repairedStill" : "use.repaired", { who, ...names, back, left: Math.max(0, stats.hp - now.taken), hp: stats.hp }));
  }
  if ( what === "juryRig" ) {
    const now = juryRig(o, back, R.juryRig.steps, stats.hp);
    await become(tile, now);
    return say(F(now.state ? "use.riggedStill" : "use.rigged", { who, ...names, back }));
  }
}

/** A fight is over: what was jury-rigged for it goes back to how it was. Done by the GM's client. */
export async function endRigs(scene) {
  for ( const tile of scene?.tiles ?? [] ) {
    const o = objectOf(tile);
    if ( !o?.rig || !standing(tile) ) continue;
    await become(tile, { taken: Math.max(o.rig.taken, o.taken ?? 0), steps: Math.max(o.rig.steps, o.steps ?? 0), state: o.rig.state || "disabled", off: o.rig.off, rig: null });
    await say(F("use.rigEnds", called(tile)));
  }
}

/* -------------------------------------------- */
/*  The GM's tool and an object's settings      */
/* -------------------------------------------- */

const opt = (value, label, now) => `<option value="${esc(value)}"${String(value) === String(now ?? "") ? " selected" : ""}>${esc(label)}</option>`;

/** The fields of an object, for the window that places one and for a tile's own settings. `p` goes before each field's name. */
function fieldsHTML(o, p = "") {
  const stats = objectFigures(o), table = objectFigures({ ...o, own: {} }), W = key => game.i18n.localize(`SAGA.Wall.${key}`);
  const own = key => `<label>${esc(F(`figures.${key}`))} <input type="number" min="0" step="1" name="${p}own.${key}" value="${num(o.own?.[key]) ?? ""}" placeholder="${table[key] || "\u2014"}" data-figure="${key}"></label>`;
  return `<div class="form-group">
      <label>${esc(F("size"))}</label>
      <div class="form-fields"><select name="${p}size" data-object-size>${Object.keys(SAGA.objects.manufactured).map(k => opt(k, game.i18n.localize(SAGA.sizes[k].label), o.size)).join("")}</select></div>
    </div>
    <div class="form-group">
      <label>${esc(F("material"))}</label>
      <div class="form-fields"><select name="${p}material" data-object-material>${opt("", F("manufactured"), o.material)}${Object.keys(SAGA.wallSubstances).map(k => opt(k, W(`substances.${k}`), o.material)).join("")}</select>
        <span data-object-cm${o.material ? "" : " hidden"}><input type="number" min="1" step="1" name="${p}cm" value="${Number(o.cm) || 10}" aria-label="${esc(W("cm"))}" style="width:5em"> <span class="units">${esc(W("cmShort"))}</span></span></div>
    </div>
    <div class="form-group">
      <label>${esc(F("figures.label"))}</label>
      <div class="form-fields saga-object-figures">${FIGURES.map(own).join("")}<span class="readout" data-object-reflex>${esc(F("figures.reflex", { n: stats.reflex }))}</span></div>
      <p class="hint">${esc(F("figures.hint"))}</p>
    </div>
    <div class="form-group">
      <label>${esc(F("cover.label"))}</label>
      <div class="form-fields"><select name="${p}cover">${SAGA.freeObjects.cover.map(k => opt(k, F(`cover.${k || "none"}`), o.cover)).join("")}</select></div>
    </div>
    <div class="form-group">
      <label>${esc(F("device"))}</label>
      <div class="form-fields"><select name="${p}device">${opt("", F("devices.none"), o.device)}${Object.entries(SAGA.freeObjects.devices).map(([k, dc]) => opt(k, `${F(`devices.${k}`)} (${dc})`, o.device)).join("")}</select></div>
    </div>
    <div class="form-group">
      <label>${esc(F("after.label"))}</label>
      <div class="form-fields"><select name="${p}after">${SAGA.freeObjects.after.map(k => opt(k, F(`after.${k}`), o.after || "gone")).join("")}</select></div>
    </div>
    <div class="form-group stacked">
      <label>${esc(F("holds"))}</label>
      <textarea name="${p}holds" rows="2">${esc(o.holds ?? "")}</textarea>
    </div>`;
}

/** Keep the fields in step with what is chosen: the table's figures behind the GM's own, the thickness only for a substance. */
function wireFields(root, p = "", read) {
  const q = name => root.querySelector(`[name="${p}${name}"]`);
  const show = () => {
    const o = read(), table = objectFigures({ ...o, own: {} }), stats = objectFigures(o);
    for ( const key of FIGURES ) { const el = q(`own.${key}`); if ( el ) el.placeholder = table[key] || "\u2014"; }
    const cm = root.querySelector("[data-object-cm]"), reflex = root.querySelector("[data-object-reflex]");
    if ( cm ) cm.hidden = !o.material;
    if ( reflex ) reflex.textContent = F("figures.reflex", { n: stats.reflex });
  };
  for ( const name of ["size", "material", "cm"] ) q(name)?.addEventListener("change", show);
  show();
}

/** An object's fields as a form holds them. */
function readFields(root, p = "") {
  const v = name => root.querySelector(`[name="${p}${name}"]`);
  return { size: v("size")?.value || "medium", material: v("material")?.value || "", cm: Number(v("cm")?.value) || 0, cover: v("cover")?.value || "", device: v("device")?.value || "",
    after: v("after")?.value || "gone", holds: v("holds")?.value ?? "", own: Object.fromEntries(FIGURES.map(key => [key, num(v(`own.${key}`)?.value)])) };
}

const pictureOf = kind => `systems/${ID}/icons/objects/${SAGA.freeObjects.kinds[kind] ? kind : "crate"}.svg`;
let last = null;

/** The GM's tool: say what it is, then click where it stands. */
export async function openObjects() {
  if ( !game.user.isGM || !canvas?.ready || !canvas.scene ) return;
  const kinds = SAGA.freeObjects.kinds, start = last ?? { kind: "crate", name: "", ...kinds.crate, after: "gone", holds: "", own: {} };
  const chips = `<div class="saga-attack"><div class="chips set saga-object-kinds">${Object.keys(kinds).map(k => `<label class="saga-chip"><input type="radio" name="kind" value="${k}"${k === start.kind ? " checked" : ""}><span><img src="${pictureOf(k)}" alt="" width="22" height="22"> ${esc(F(`kinds.${k}`))}</span></label>`).join("")}</div></div>`;
  const picked = await foundry.applications.api.DialogV2.wait({ window: { title: F("tool"), icon: "fa-solid fa-cube" }, classes: ["saga", "saga-roll-window", "saga-object-window"], position: { width: 560 }, rejectClose: false,
    content: `<div class="saga-roll-dialog saga-object-form">${chips}
      <div class="form-group"><label>${esc(F("name"))}</label><div class="form-fields"><input type="text" name="name" value="${esc(start.name ?? "")}" placeholder="${esc(F(`kinds.${start.kind}`))}"></div></div>
      <div data-object-fields>${fieldsHTML(start)}</div></div>`,
    render: (event, dialog) => {
      const form = dialog.element.querySelector("form") ?? dialog.element, box = form.querySelector("[data-object-fields]");
      wireFields(box, "", () => readFields(box));
      // Another kind: what a new one of that kind is, in every field.
      for ( const r of form.querySelectorAll("[name=kind]") ) r.addEventListener("change", () => {
        box.innerHTML = fieldsHTML({ ...kinds[r.value], after: readFields(box).after, holds: "", own: {} });
        wireFields(box, "", () => readFields(box));
        form.querySelector("[name=name]").placeholder = F(`kinds.${r.value}`);
      });
    },
    buttons: [{ action: "place", label: F("place"), icon: "fa-solid fa-location-crosshairs", default: true,
      callback: (event, button) => { const form = button.form ?? button.closest("form"); return { kind: form.querySelector("[name=kind]:checked")?.value ?? "crate", name: form.querySelector("[name=name]").value.trim(), ...readFields(form) }; } }] });
  if ( !picked ) return;
  last = picked;
  return placeObject(picked);
}

/** Put an object down where the GM clicks: its squares are lit under the pointer. Answers the tile. */
export async function placeObject(o, at = null) {
  const scene = canvas.scene, g = scene.grid.size, { placeToken } = await import("./placement.mjs"), n = objectFigures(o).squares;
  const spot = at ?? await placeToken({ token: { width: n, height: n }, hint: F("pick", { name: o.name || F(`kinds.${o.kind}`) }),
    snap: p => ({ x: Math.floor((p.x - ((n - 1) * g / 2)) / g) * g, y: Math.floor((p.y - ((n - 1) * g / 2)) / g) * g }) });
  if ( !spot ) return null;
  const { name, ...flag } = o, box = tileBox(o.size, { x: spot.x + n * g / 2, y: spot.y + n * g / 2 }, g);
  const [tile] = await scene.createEmbeddedDocuments("Tile", [{ name: name || "", x: box.x + box.width / 2, y: box.y + box.height / 2, width: box.width, height: box.height, texture: { src: pictureOf(o.kind), anchorX: 0.5, anchorY: 0.5 }, sort: Math.max(0, ...scene.tiles.map(t => t.sort ?? 0)) + 1,
    ...(canvas.level ? { levels: [canvas.level.id] } : {}), flags: { [ID]: { object: { ...flag, taken: 0, steps: 0, state: "", off: false } } } }]);
  // On the tiles layer it is dragged, turned and deleted, and Ctrl+Z takes back the last step.
  if ( tile && !at ) { canvas.tiles.activate(); for ( let i = 0; (i < 20) && !tile.object; i++ ) await new Promise(r => setTimeout(r, 50)); tile.object?.control({ releaseOthers: true }); ui.notifications.info(F("placed", { name: nameOf(tile) })); }
  return tile ?? null;
}

/** An object's part of its tile's settings window. Its names make it part of the form. */
function onRenderTileConfig(app, element) {
  const tile = app.document, o = objectOf(tile), body = element.querySelector(".standard-form.scrollable") ?? element.querySelector("form .tab.active") ?? element.querySelector(".standard-form") ?? element.querySelector("form");
  if ( !o || !body || element.querySelector(".saga-object-config") ) return;
  const p = `flags.${ID}.object.`, stats = objectFigures(o), group = document.createElement("fieldset");
  group.className = "saga-object-config";
  const hurt = ((o.taken ?? 0) > 0) || ((o.steps ?? 0) > 0) || !!o.state || !!o.off;
  const stands = [o.state === "destroyed" ? F("is.destroyed") : o.state === "disabled" ? F("is.disabled") : "", o.off ? F("is.off") : "", o.rig ? F("is.rigged") : "",
    hurt ? F("is.left", { left: Math.max(0, stats.hp - (o.taken ?? 0)), hp: stats.hp, steps: o.steps ?? 0 }) : ""].filter(Boolean).join(" ");
  group.innerHTML = `<legend>${esc(F("title"))}</legend>
    <div class="form-group"><label>${esc(F("kind"))}</label><div class="form-fields"><select name="${p}kind" data-object-kind>${Object.keys(SAGA.freeObjects.kinds).map(k => opt(k, F(`kinds.${k}`), o.kind)).join("")}</select></div></div>
    ${fieldsHTML(o, p)}
    ${stands ? `<p class="hint">${esc(stands)}</p>` : ""}
    ${hurt ? `<button type="button" data-object-mend><i class="fa-solid fa-screwdriver-wrench" inert></i> ${esc(F("mend"))}</button>` : ""}`;
  body.append(group);
  wireFields(group, p, () => readFields(group, p));
  // (Another kind is another picture.)
  group.querySelector("[data-object-kind]").addEventListener("change", event => { const src = element.querySelector('[name="texture.src"]'); if ( src ) { src.value = pictureOf(event.target.value); src.dispatchEvent(new Event("change", { bubbles: true })); } });
  group.querySelector("[data-object-mend]")?.addEventListener("click", async () => { await tile.update({ [`flags.${ID}.object`]: { taken: 0, steps: 0, state: "", off: false, rig: null }, "texture.tint": TINT[""] }); app.close(); });
  app.setPosition?.({ height: "auto" });
}

/* -------------------------------------------- */

/** Called at init, from registerThings in objects.mjs. */
export function registerFreeObjects() {
  addTool("sagaObjects", { group: "scene", title: "SAGA.Object.tool", icon: "saga-art saga-art-objects", gm: true, when: () => !!canvas?.scene, open: () => openObjects() });
  Hooks.on("renderTileConfig", onRenderTileConfig);
  const mine = () => !!game.users.activeGM?.isSelf;
  Hooks.on("createChatMessage", message => { if ( mine() ) judgeObjectUse(message); });
  Hooks.on("updateChatMessage", message => { if ( mine() && failed.has(message.id) ) judgeObjectUse(message, true); });
  // Gone or moved: what stood for it goes too (a new one is put where it stands now).
  const clear = tile => { if ( !mine() || !tile.parent ) return;
    const ids = tile.parent.tokens.filter(t => { const o = t.flags?.[ID]?.thing; return (o?.kind === "object") && (o.id === tile.id); }).map(t => t.id); if ( ids.length ) tile.parent.deleteEmbeddedDocuments("Token", ids); };
  Hooks.on("deleteTile", tile => { if ( objectOf(tile) ) clear(tile); });
  Hooks.on("updateTile", (tile, changed) => { if ( objectOf(tile) && (("x" in changed) || ("y" in changed) || ("width" in changed) || ("height" in changed) || (objectOf(tile).state === "destroyed")) ) clear(tile); });
  Hooks.on("deleteCombat", combat => { if ( mine() ) endRigs(combat.scene); });
}
