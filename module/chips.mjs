/**
 * Credit chips: credits put on a thing that can be carried, handed over, looted and stored like any other. A character's own credits
 * are their account and pay for everything as ever; a chip is only for what is to change hands.
 *
 *     An item is a chip by its field `holdsCredits`. Its other fields: `credits` on it, the most it holds (`creditsMost`, blank: no
 *     limit), `creditsLocked` with whose it is (`creditsFor`, an actor's uuid, and `creditsForName`, all there is for somebody without
 *     a sheet), and the Will Defense of its security (`creditsWill`).
 *
 *     Anonymous, whoever has it cashes it. Locked, only its person does, or one who has sliced it: Improve Access against its Will
 *     Defense, a step of attitude at a time as with any computer (slicing.mjs), kept on the chip for each who tried (flag
 *     `chipAttitudes`). Failed by 5 or more, it destroys itself.
 *
 *     Forged, it claims another amount or another person at once. Whether the bank will believe it is decided by blind rolls and
 *     waits in the flag `chipForged` { margin }: null for a good forgery, else by how much it failed. It comes out when the chip is used.
 */
import { SAGA, creditText } from "./config.mjs";
import { addTool } from "./toolbar.mjs";
import { relay, onRelay } from "./relay.mjs";
import { FRIENDLY, accessResult } from "./slicing.mjs";
import { changeCredits } from "./ledger.mjs";
import { takenData } from "./loot-rules.mjs";

const ID = "saga-edition";
const T = (key, data) => data ? game.i18n.format(`SAGA.Chip.${key}`, data) : game.i18n.localize(`SAGA.Chip.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const cr = n => creditText(Number(n).toLocaleString("en-US"));
/** The central bank's computers: their Will Defense. They start Hostile. */
export const BANK_WILL = 30;

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

const whole = n => Math.max(0, Math.floor(Number(n) || 0));
export const isChip = item => !!item?.system?.holdsCredits;
export const isLoaded = item => isChip(item) && (item.system.credits > 0);

/** The attitude of a chip toward one who would slice it, as a number (0 Hostile). */
export const attitudeOf = (item, id) => item?.flags?.[ID]?.chipAttitudes?.[id] ?? 0;

/** By what right somebody cashes a chip: "open" (anonymous), "own", "sliced", or "" for none. @param {{uuid: string, id: string}} who */
export function rightTo(item, who) {
  const s = item.system;
  if ( !s.creditsLocked ) return "open";
  if ( s.creditsFor && (s.creditsFor === who.uuid) ) return "own";
  return (attitudeOf(item, who.id) >= FRIENDLY) ? "sliced" : "";
}

/** What is drawn when so much is asked for, and what is left on it. */
export function drawn(held, asked) {
  const take = Math.min(whole(held), whole(asked));
  return { take, left: whole(held) - take };
}

/** What stands in the way of putting credits on a chip: "none", "short" (not that much in the account), "most" (more than it holds), or "" for nothing. */
export function loadable({ amount, on = 0, most = null, have = Infinity, cost = 0 }) {
  if ( !(whole(amount) > 0) ) return "none";
  if ( (whole(amount) + whole(cost)) > have ) return "short";
  return overMost(whole(on) + whole(amount), most) ? "most" : "";
}
/** Whether an amount is more than a chip can hold. Blank: it holds any. */
export const overMost = (amount, most) => (most !== null) && (most !== undefined) && (most !== "") && (whole(amount) > whole(most));

/** A try at slicing a chip: { attitude, ok, destroyed }. */
export function sliced(attitude, margin) {
  if ( margin <= -5 ) return { attitude, ok: false, destroyed: true };
  const r = accessResult("steps", attitude, margin);
  return { attitude: r.attitude, ok: r.ok, destroyed: false };
}

/** The penalties of the checks a forgery takes: the bank has to be brought from Hostile to Friendly. */
export const forgeSteps = penalties => penalties.slice(0, FRIENDLY);
/** What the checks of a forgery come to: the margin of the first that failed (what follows it is worth nothing), or null for a good one. */
export const forgeMargin = margins => margins.find(m => m < 0) ?? null;
/** What a forged chip does when it is used: "good", "gone" (it destroys itself), or "traced" (and the bank sends its security). */
export const forgeFate = margin => (margin === null) || (margin === undefined) ? "good" : (margin <= -5) ? "traced" : "gone";

/* -------------------------------------------- */
/*  Doing it                                    */
/* -------------------------------------------- */

const isPerson = actor => ["character", "npc"].includes(actor?.type);
const Msg = () => foundry.documents.ChatMessage.implementation;
const say = (actor, text) => Msg().create({ speaker: Msg().getSpeaker({ actor }), content: `<div class="saga-effect-card"><p>${esc(text)}</p></div>` });
/** A player is refused, the GM is told and goes on. @returns {boolean} whether to stop */
const refused = text => { ui.notifications.warn(text); return !game.user.isGM; };
/** The most a chip holds that says nothing itself: the table's setting. Null: any amount. */
const newMost = () => game.settings.get(ID, "chipMost") || null;

/** An ordinary chip out of the compendiums: the cheapest thing there that holds credits. */
async function stockChip() {
  const found = [];
  for ( const pack of game.packs ) {
    if ( (pack.documentName !== "Item") || !pack.visible ) continue;
    for ( const e of await pack.getIndex({ fields: ["system.holdsCredits", "system.cost"] }) ) if ( e.system?.holdsCredits ) found.push(e);
  }
  const best = found.sort((a, b) => (a.system.cost ?? 0) - (b.system.cost ?? 0))[0];
  if ( !best ) ui.notifications.warn(T("noStock"));
  return best ? fromUuid(best.uuid) : null;
}
/** An empty chip among somebody's things. */
const emptyOf = actor => actor.items.find(i => isChip(i) && !isLoaded(i) && !i.system.broken && ((i.system.quantity ?? 1) > 0) && (i.system.carry !== "dropped")) ?? null;
/** The fields that say whose a chip is. */
const ownerData = who => ({ creditsLocked: !!who, creditsFor: who?.uuid ?? "", creditsForName: who?.name ?? "" });
/** The data of one new chip, made from another item's. */
function chipData(source, system) {
  const o = source.toObject(); delete o._id; delete o.folder; delete o.sort; delete o.ownership;
  Object.assign(o.system, { quantity: 1, stackable: false }, system);
  for ( const key of ["chipAttitudes", "chipForged"] ) if ( o.flags?.[ID] ) delete o.flags[ID][key];
  return o;
}

/** Credits from an account onto a chip of its own: an empty one they carry, or a new one, bought with it. @param {{uuid, name}|null} who  locked to them */
export async function loadChip(actor, amount, who = null) {
  amount = whole(amount);
  const empty = emptyOf(actor), source = empty ?? await stockChip();
  if ( !source ) return null;
  const cost = empty ? 0 : (source.system.cost ?? 0), most = source.system.creditsMost ?? newMost(), have = actor.system.credits ?? 0, no = loadable({ amount, most, have, cost });
  if ( no === "none" ) return null;
  if ( no === "short" ) { ui.notifications.warn(T("short", { have: cr(have) })); return null; }
  if ( overMost(amount, most) && refused(T("tooMuch", { most: cr(most) })) ) return null;
  const system = { credits: amount, creditsMost: most, ...ownerData(who) };
  let chip = empty;
  if ( empty && ((empty.system.quantity ?? 1) === 1) ) await empty.update({ system: { ...system, stackable: false }, [`flags.${ID}.chipForged`]: null, [`flags.${ID}.chipAttitudes`]: null });
  else {
    [chip] = await actor.createEmbeddedDocuments("Item", [chipData(source, { ...system, carry: "carried", container: "" })], { sagaNoStack: true });
    if ( empty ) await empty.update({ "system.quantity": empty.system.quantity - 1 });
  }
  if ( chip ) await changeCredits(actor, -(amount + cost), T(cost ? "whyBought" : "whyLoaded", { name: chip.name, cost: cr(cost) }));
  return chip ?? null;
}

/** More credits onto a chip somebody has. */
export async function addTo(item, amount) {
  const actor = item.parent, have = actor.system.credits ?? 0, on = item.system.credits ?? 0;
  amount = whole(amount);
  const no = loadable({ amount, on, most: item.system.creditsMost, have });
  if ( no === "none" ) return false;
  if ( no === "short" ) { ui.notifications.warn(T("short", { have: cr(have) })); return false; }
  if ( (no === "most") && refused(T("tooMuch", { most: cr(item.system.creditsMost) })) ) return false;
  if ( !(await holdsUp(item)) ) return true;
  await item.update({ "system.credits": on + amount });
  await changeCredits(actor, -amount, T("whyLoaded", { name: item.name }));
  return true;
}

/** Cash a chip into the account of whoever has it, wholly or so much of it. @returns {Promise<boolean>} whether it was dealt with */
export async function cashChip(item, asked = Infinity) {
  const actor = item?.parent;
  if ( !isPerson(actor) || !item.isOwner || !isLoaded(item) ) return false;
  if ( !rightTo(item, actor) && refused(T("notYours", { name: item.system.creditsForName })) ) return false;
  const { take, left } = drawn(item.system.credits, asked);
  if ( !take || busy.has(item.uuid) ) return false;
  busy.add(item.uuid);
  try {
    if ( !(await holdsUp(item)) ) return true;
    // (Emptied, it is a chip like any new one: nobody's.)
    await item.update({ system: { credits: left, ...(left ? {} : ownerData(null)) }, ...(left ? {} : { [`flags.${ID}.chipAttitudes`]: null }) });
    await changeCredits(actor, take, T("whyCashed", { name: item.name }));
    return true;
  }
  finally { busy.delete(item.uuid); }
}
const busy = new Set();

/** A chip changes hands: it leaves the one for the other, with all that is on it. (Copied, as other gear is by a drop on a sheet, it would be the credits twice.) */
async function hand({ item: uuid, to: toUuid }, user) {
  const item = await fromUuid(uuid), to = await fromUuid(toUuid), from = item?.parent;
  if ( !isChip(item) || !isPerson(from) || !isPerson(to) || (from === to) || !from.testUserPermission(user, "OWNER") || busy.has(uuid) ) return false;
  busy.add(uuid);
  try {
    await to.createEmbeddedDocuments("Item", [takenData(item.toObject(), { id: foundry.utils.randomID() })], { keepId: true, sagaNoStack: true });
    await item.delete();
    return true;
  }
  finally { busy.delete(uuid); }
}
/** Hand a chip to somebody: done here for one's own people, by the GM's client for anybody else's. @returns {Promise<boolean>} */
export async function handChip(item, to) {
  const { name } = item, data = { item: item.uuid, to: to.uuid }, done = to.isOwner ? await hand(data, game.user) : await relay("chipHand", data);
  if ( done ) ui.notifications.info(T("handed", { name, who: to.name }));
  return done;
}

/** The bank looks at a chip that is used: a forged one that fails is gone. @returns {Promise<boolean>} whether it is accepted */
async function holdsUp(item) {
  const forged = item.flags?.[ID]?.chipForged, fate = forged ? forgeFate(forged.margin) : "good", actor = item.parent;
  if ( fate === "good" ) { if ( forged ) await item.update({ [`flags.${ID}.chipForged`]: null }); return true; }
  await destroy(item, "bank");
  if ( fate === "traced" ) await relay("chipNote", { actor: actor.uuid, what: "traced", name: item.name });
  return false;
}

/** A chip burns out, with all that was on it. */
async function destroy(item, why) {
  const actor = item.parent, { name } = item, amount = item.system.credits ?? 0;
  await item.delete();
  await say(actor, T(`gone.${why}`, { name }));
  await relay("chipNote", { actor: actor.uuid, what: "gone", name, amount });
}

/** One Use Computer check against a computer: { total, message }, or null when it was called off. */
async function tryIt(actor, { flavor, penalty, attitude, blind = false }) {
  const { promptCheck } = await import("./rolls.mjs"), { findUse } = await import("./skilluse.mjs"), use = findUse("use-computer-improve-access", actor), skills = actor.system.skills, rolled = skills.useComputer.via ?? "useComputer", s = skills[rolled];
  if ( use?.trained && !s.trained && refused(game.i18n.format("SAGA.Console.untrained", { name: actor.name })) ) return null;
  const fixed = penalty ? [{ value: penalty, label: game.i18n.format("SAGA.Console.stands", { attitude: game.i18n.localize(`SAGA.Console.attitude.${attitude}`) }) }] : [];
  const message = await promptCheck(actor, { mod: s.total, flavor, targets: [`skill.${rolled}`, "skill.all"], untrained: !s.trained,
    use: { html: fixed.map(f => `<p class="hint">−${Math.abs(f.value)} ${esc(f.label)}</p>`).join(""), call: blind ? FORGING : "chip:slice", when: use ? [`use:${use.key}`] : [], tags: use ? [use.name, use.key] : [], action: "fullRound",
      take10: !blind && !!use?.take10, take20: false, resolve: () => ({ dc: null, notes: [], fixed, outcome: null, gains: null }) } });
  return message ? { message, total: message.flags?.[ID]?.roll?.total ?? message.rolls?.[0]?.total ?? 0 } : null;
}
/** Marks a roll nobody but the GM is to see: made blind as its card is made (registerChips). */
const FORGING = "chip:forging";

/** One try at slicing a locked chip. @returns {Promise<boolean>} whether it was made */
export async function sliceChip(item) {
  const actor = item.parent, attitude = attitudeOf(item, actor.id), dc = item.system.creditsWill, flavor = T("slicing", { name: item.name });
  const made = await tryIt(actor, { flavor, penalty: SAGA.consoleAttitude[attitude], attitude });
  if ( !made ) return false;
  const { settle } = await import("./upgrades.mjs"), total = await settle(made.message, actor, { title: flavor, text: t => T("sliceShort", { total: t }), enough: t => t >= dc });
  if ( !actor.items.has(item.id) ) return true;
  const r = sliced(attitude, total - dc);
  if ( r.destroyed ) { await destroy(item, "sliced"); return true; }
  if ( r.attitude !== attitude ) await item.update({ [`flags.${ID}.chipAttitudes.${actor.id}`]: r.attitude });
  await say(actor, T(!r.ok ? "holds" : (r.attitude >= FRIENDLY) ? "open" : "warmer", { name: item.name, attitude: game.i18n.localize(`SAGA.Console.attitude.${r.attitude}`) }));
  return true;
}

/** Have a chip claim another amount or another person. The checks are rolled blind, and what they come to waits until it is used. */
export async function forgeChip(item, amount, who = null) {
  const actor = item.parent, most = item.system.creditsMost, margins = [];
  amount = whole(amount);
  if ( !amount || (overMost(amount, most) && refused(T("tooMuch", { most: cr(most) }))) ) return false;
  // (The same three every time, as if each had gone well: anything else would tell how the last one went.)
  for ( const [attitude, penalty] of forgeSteps(SAGA.consoleAttitude).entries() ) {
    const made = await tryIt(actor, { flavor: T("forging", { name: item.name, n: attitude + 1 }), penalty, attitude, blind: true });
    if ( !made || !actor.items.has(item.id) ) return false;
    margins.push(made.total - BANK_WILL);
  }
  // (A forgery that would have failed is not mended by another on top of it.)
  const before = item.flags?.[ID]?.chipForged?.margin ?? null, margin = before ?? forgeMargin(margins);
  await item.update({ system: { credits: amount, ...ownerData(who) }, [`flags.${ID}.chipForged`]: { margin } });
  ui.notifications.info(T("forged", { name: item.name }));
  await relay("chipNote", { actor: actor.uuid, what: `forged.${forgeFate(margin)}`, name: item.name, amount });
  return true;
}

/** What the GM alone is told. */
async function chipNote({ actor: uuid, what, name, amount }, user) {
  const actor = await fromUuid(uuid);
  if ( !actor?.testUserPermission(user, "OWNER") || !["gone", "traced", "forged.good", "forged.gone", "forged.traced"].includes(what) ) return false;
  await Msg().create({ whisper: Msg().getWhisperRecipients("GM").map(u => u.id), speaker: { alias: T("title") }, content: `<div class="saga-effect-card"><p>${esc(T(`told.${what}`, { who: actor.name, name, amount: cr(amount ?? 0) }))}</p></div>` });
  return true;
}

/* -------------------------------------------- */
/*  The window                                  */
/* -------------------------------------------- */

/** Everybody a chip can be made out to: the characters and NPCs this user knows of. */
const people = () => game.actors.filter(a => isPerson(a) && (game.user.isGM || a.testUserPermission(game.user, "LIMITED"))).map(a => ({ id: a.uuid, name: a.name, img: a.img, words: game.i18n.localize(`TYPES.Actor.${a.type}`) }));

/**
 * One window for all of it. mode: "load" (a new chip from an actor's account), "chip" (one they have: cash or slice it), "add", "forge",
 * "make" (the GM's: a new item in the sidebar) and "change" (the GM's: what an existing one says).
 */
let Win = null;
const windowClass = () => Win ??= class ChipWindow extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = { classes: ["saga", "saga-attack", "saga-licence", "saga-chips"], tag: "div", window: { icon: "fa-solid fa-credit-card", resizable: false }, position: { width: 440, height: "auto" } };

  constructor({ mode, actor = null, item = null }) {
    super({ id: `saga-chips-${(item ?? actor)?.uuid.replaceAll(".", "-") ?? "new"}` });
    this.actor = actor ?? item?.parent ?? null; this.item = item; this.go(mode);
  }

  /** Turn to one of its uses, with what it starts from. */
  go(mode) {
    const s = this.item?.system;
    this.mode = mode;
    this.amount = (mode === "chip") ? s.credits : ["forge", "change"].includes(mode) ? s.credits : 0;
    this.locked = ["forge", "change"].includes(mode) ? s.creditsLocked : false;
    this.who = (this.locked || (mode === "change")) ? { uuid: s.creditsFor, name: s.creditsForName } : isPerson(this.actor) ? { uuid: this.actor.uuid, name: this.actor.name } : { uuid: "", name: "" };
    if ( (mode === "forge") && isPerson(this.actor) ) this.who = { uuid: this.actor.uuid, name: this.actor.name };
    this.will = s?.creditsWill ?? 15;
    this.most = (mode === "change") ? (s.creditsMost ?? "") : (newMost() ?? "");
  }

  get title() { return T(`titles.${this.mode}`); }

  /** @override */
  async _renderHTML() {
    const { mode, item, actor } = this, s = item?.system, tile = (label, value) => `<div><small>${esc(label)}</small><b>${esc(value)}</b></div>`;
    if ( item && (item.parent ? !item.parent.items.has(item.id) : !game.items.has(item.id)) ) { setTimeout(() => this.close()); return ""; }
    const right = (mode === "chip") ? rightTo(item, actor) : "", tiles = [], gm = game.user.isGM;
    const head = item ? `<header><img src="${esc(item.img)}" alt=""><div><b>${esc(item.name)}</b><span class="tags"><span class="tag">${esc(s.creditsLocked ? T("lockedTo", { name: s.creditsForName }) : T("anonymous"))}</span>${(gm && item.flags?.[ID]?.chipForged) ? `<span class="tag warn">${esc(T(`forgedAs.${forgeFate(item.flags[ID].chipForged.margin)}`))}</span>` : ""}</span></div></header>` : "";
    if ( ["chip", "add", "forge"].includes(mode) ) tiles.push(tile(T("on"), cr(s.credits)));
    if ( ["load", "add"].includes(mode) ) tiles.push(tile(T("account"), cr(actor.system.credits ?? 0)));
    let cost = 0, most = s?.creditsMost ?? null;
    if ( mode === "load" ) { const empty = emptyOf(actor), source = empty ?? await stockChip(); cost = empty ? 0 : (source?.system.cost ?? 0); most = source?.system.creditsMost ?? newMost(); tiles.push(tile(T("chipCost"), empty ? T("fromGear") : cr(cost))); }
    if ( (most !== null) && ["load", "chip", "add", "forge"].includes(mode) ) tiles.push(tile(T("most"), cr(most)));
    const amount = (label, max = "") => `<label class="field"><span>${esc(label)}</span><input type="number" name="amount" min="1"${max ? ` max="${max}"` : ""} step="1" value="${this.amount || ""}" autofocus></label>`;
    const kind = `<h4>${esc(T("whose"))}</h4><div class="ways"><label class="saga-chip"><input type="radio" name="locked" value=""${this.locked ? "" : " checked"}><span>${esc(T("anonymous"))} <small>${esc(T("anonymousSays"))}</small></span></label>
        <label class="saga-chip"><input type="radio" name="locked" value="1"${this.locked ? " checked" : ""}><span>${esc(T("locked"))} <small>${esc(T("lockedSays"))}</small></span></label></div>
      ${this.locked ? `<div class="who"><button type="button" class="saga-chip" data-do="who"><i class="fa-solid fa-magnifying-glass" inert></i><span>${esc((this.who.uuid && this.who.name) || T("choose"))}</span></button>${["make", "change"].includes(mode) ? `<input type="text" name="name" value="${esc(this.who.uuid ? "" : this.who.name)}" placeholder="${esc(T("noSheet"))}" aria-label="${esc(T("noSheet"))}">` : ""}</div>` : ""}`;
    const button = (key, does, off = false) => `<button type="button" class="primary" data-do="${does}"${off ? " disabled" : ""}>${esc(T(key))}</button>`, turn = (key, to) => `<button type="button" class="saga-chip" data-go="${to}">${esc(T(key))}</button>`;
    let body = "", foot = "";
    if ( mode === "load" ) { body = amount(T("amount")) + kind; foot = button("load", "load"); }
    if ( mode === "add" ) { body = amount(T("amount")); foot = button("add", "add"); }
    if ( mode === "forge" ) { body = amount(T("claims")) + kind + `<p class="hint">${esc(T("forgeSays"))}</p>`; foot = button("forge", "forge"); }
    if ( ["make", "change"].includes(mode) ) {
      body = `<div class="pair">${amount(T("on"))}<label class="field"><span>${esc(T("most"))}</span><input type="number" name="most" min="1" step="1" value="${esc(this.most)}" placeholder="${esc(T("any"))}"></label></div>${kind}
        ${this.locked ? `<label class="field"><span>${esc(T("will"))}</span><input type="number" name="will" min="1" step="1" value="${this.will}"></label>` : ""}`;
      foot = button((mode === "make") ? "make" : "change", mode);
    }
    if ( mode === "chip" ) {
      const at = attitudeOf(item, actor.id);
      if ( !isLoaded(item) ) body = `<p class="hint">${esc(T("empty"))}</p>`;
      else if ( right || gm ) { body = `<div class="cash">${amount(T("draw"), s.credits)}</div>`; }
      if ( isLoaded(item) && !right ) body = `<h4>${esc(T("security"))}</h4><ol class="steps">${[0, 1, 2, FRIENDLY].map(n => `<li class="${(n < at) ? "past" : (n === at) ? "now" : ""}">${esc(game.i18n.localize(`SAGA.Console.attitude.${n}`))}</li>`).join("")}</ol><p class="hint warn">${esc(T("sliceSays"))}</p>${body}`;
      if ( isLoaded(item) ) foot = right ? button("cash", "cash") : button("slice", "slice") + (gm ? `<button type="button" class="saga-chip" data-do="cash">${esc(T("cash"))}</button>` : "");
      foot += `<div class="more"><button type="button" class="saga-chip" data-do="hand">${esc(T("hand"))}</button>${turn("add", "add")}${isLoaded(item) ? turn("forge", "forge") : ""}${gm ? turn("change", "change") : ""}</div>`;
    }
    return `${head}<div class="body">${tiles.length ? `<div class="tiles n${tiles.length}">${tiles.join("")}</div>` : ""}${body}</div><footer class="form-footer">${foot}</footer>`;
  }

  /** @override */
  _replaceHTML(result, content) {
    content.innerHTML = result;
    const title = this.element?.querySelector(".window-title");
    if ( title ) title.textContent = this.title;
    const keep = { amount: v => { this.amount = whole(v); }, most: v => { this.most = v; }, will: v => { this.will = Math.max(1, whole(v)); }, name: v => { this.who = { uuid: "", name: v.trim() }; } };
    content.oninput = event => keep[event.target.name]?.(event.target.value);
    content.onchange = event => { if ( event.target.name === "locked" ) { this.locked = !!event.target.value; this.render(); } };
    content.onclick = event => {
      const b = event.target.closest("button");
      if ( !b || b.disabled ) return;
      if ( b.dataset.go ) { this.go(b.dataset.go); return this.render(); }
      if ( b.dataset.do ) return this.#do(b.dataset.do);
    };
  }

  async #do(what) {
    if ( what === "who" ) {
      const { pickFrom } = await import("./picker.mjs"), got = await pickFrom(people(), { title: T("lockedFor") });
      if ( got ) { this.who = { uuid: got.id, name: got.name }; this.render(); }
      return;
    }
    if ( this.busy ) return;
    if ( what === "hand" ) {
      const { pickFrom } = await import("./picker.mjs"), got = await pickFrom(people().filter(p => p.id !== this.actor.uuid), { title: T("handTo") }), to = got ? await fromUuid(got.id) : null;
      if ( to && await handChip(this.item, to) ) this.close();
      return;
    }
    const who = this.locked ? this.who : null;
    if ( who && !who.name && ["load", "forge", "make", "change"].includes(what) ) return ui.notifications.warn(T("whom"));
    this.busy = true;
    for ( const b of this.element.querySelectorAll(".window-content button") ) b.disabled = true;
    let done = false;
    try {
      if ( what === "load" ) done = !!(await loadChip(this.actor, this.amount, who));
      if ( what === "add" ) done = await addTo(this.item, this.amount);
      if ( what === "cash" ) done = await cashChip(this.item, this.amount);
      if ( what === "forge" ) done = await forgeChip(this.item, this.amount, who);
      if ( what === "slice" ) await sliceChip(this.item);
      if ( what === "make" ) done = !!(await makeChip({ credits: this.amount, most: this.most, will: this.will, who }));
      if ( what === "change" ) { await this.item.update({ system: { ...sayings({ credits: this.amount, most: this.most, will: this.will, who }), stackable: false }, [`flags.${ID}.chipForged`]: null, [`flags.${ID}.chipAttitudes`]: null }); done = true; }
    }
    finally { this.busy = false; if ( done ) this.close(); else if ( this.rendered ) this.render(); }
  }
};
const sayings = ({ credits, most, will, who }) => ({ credits: whole(credits), creditsMost: whole(most) || null, creditsWill: whole(will) || 15, ...ownerData(who) });

/** The GM's: a chip as an item of the world, to be dragged to wherever it is found. */
export async function makeChip(says) {
  const source = await stockChip();
  if ( !source || !game.user.isGM ) return null;
  if ( overMost(says.credits, says.most) ) ui.notifications.warn(T("tooMuch", { most: cr(says.most) }));
  const made = await foundry.documents.Item.implementation.create(chipData(source, sayings(says)));
  if ( made ) ui.notifications.info(T("made", { name: made.name }));
  return made;
}

/** Open the window. */
export function openChips(options) { const app = new (windowClass())(options); app.render({ force: true }); return app; }

/* -------------------------------------------- */
/*  On the sheets                               */
/* -------------------------------------------- */

/** What a chip shows on its row and its own sheet: what is on it (opens the window), and the button that cashes or slices it. */
function controls(item) {
  const box = document.createElement("span"), s = item.system, mine = isPerson(item.parent) && item.isOwner;
  box.className = "chip-bar"; box.dataset.chip = item.id;
  const right = mine ? rightTo(item, item.parent) : "", label = `<i class="fa-solid fa-${s.creditsLocked ? "lock" : "credit-card"}" inert></i> ${esc(cr(s.credits))}${s.creditsLocked ? ` <small>${esc(s.creditsForName)}</small>` : ""}`;
  box.innerHTML = mine ? `<button type="button" class="tag chip-sum" data-chip-do="open" data-tooltip="${esc(T("openIt"))}">${label}</button>${isLoaded(item) ? `<button type="button" class="roll" data-chip-do="${right ? "cash" : "open"}">${esc(T(right ? "cash" : "slice"))}</button>` : ""}` : `<span class="tag chip-sum">${label}</span>`;
  box.addEventListener("click", async event => {
    const b = event.target.closest("[data-chip-do]");
    if ( !b ) return;
    event.preventDefault(); event.stopPropagation();
    if ( b.dataset.chipDo === "open" ) return openChips({ mode: "chip", item });
    b.disabled = true;
    await cashChip(item);
    b.disabled = false;
  });
  return box;
}

function onActorSheet(app, element) {
  const actor = app.document;
  for ( const old of element.querySelectorAll(".chip-bar") ) old.remove();
  for ( const row of element.querySelectorAll("li[data-item-id]") ) {
    const item = actor.items.get(row.dataset.itemId), name = isChip(item) ? row.querySelector(".item-name") : null;
    if ( name ) name.after(controls(item));
  }
  const ledger = element.querySelector("[data-action=\"openLedger\"]");
  if ( !ledger || !isPerson(actor) || !actor.isOwner || element.querySelector("[data-chip-load]") ) return;
  const b = document.createElement("button");
  b.type = "button"; b.className = ledger.classList.contains("suite-tool") ? "suite-tool" : ledger.className; b.dataset.chipLoad = "";
  b.innerHTML = `<i class="fa-solid fa-credit-card" inert></i> ${esc(T("title"))}`;
  b.addEventListener("click", () => openChips({ mode: "load", actor }));
  ledger.after(b);
}

function onItemSheet(app, element) {
  const item = app.document;
  for ( const old of element.querySelectorAll(".chip-bar") ) old.remove();
  if ( !isChip(item) ) return;
  const at = element.querySelector(".facts") ?? element.querySelector(".window-content > *:last-child"), box = controls(item);
  if ( game.user.isGM && !isPerson(item.parent) ) {
    const b = document.createElement("button");
    b.type = "button"; b.className = "roll"; b.textContent = T("change"); b.addEventListener("click", () => openChips({ mode: "change", item }));
    box.append(b);
  }
  at?.before(box);
}

/** Called at init (loot.mjs). */
export function registerChips() {
  game.settings.register(ID, "chipMost", { name: "SAGA.Chip.setting.name", hint: "SAGA.Chip.setting.hint", scope: "world", config: true, default: null,
    type: new foundry.data.fields.NumberField({ required: false, nullable: true, integer: true, min: 1, initial: null }) });
  addTool("sagaChips", { group: "downtime", title: "SAGA.Chip.titles.make", icon: "saga-art saga-art-chips", gm: true, open: () => openChips({ mode: "make" }) });
  onRelay("chipNote", chipNote);
  onRelay("chipHand", hand);
  // Dropped on somebody's sheet out of another's, a chip is handed over.
  Hooks.on("dropActorSheetData", (actor, sheet, data) => {
    const item = (data?.type === "Item") && data.uuid ? fromUuidSync(data.uuid) : null;
    if ( !isChip(item) || !isPerson(item.parent) || !isPerson(actor) || (item.parent === actor) ) return;
    if ( item.isOwner && actor.isOwner ) handChip(item, actor);
    return false;
  });
  Hooks.on("preCreateChatMessage", message => {
    if ( message.flags?.[ID]?.roll?.call === FORGING ) message.updateSource({ blind: true, whisper: game.users.filter(u => u.isGM).map(u => u.id) });
  });
  // What came of it is not on the card of one who may not see it. (Afterwards: the roll's card is drawn by another.)
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const roll = message.flags?.[ID]?.roll;
    if ( (roll?.call !== FORGING) || message.isContentVisible ) return;
    queueMicrotask(() => { const box = html.querySelector(".message-content"); if ( box ) box.innerHTML = `<div class="saga-card"><header class="sc-head"><b>${esc(roll.card?.title ?? message.flavor)}</b></header><p class="hint">${esc(T("unseen"))}</p></div>`; });
  });
  Hooks.on("renderActorSheetV2", onActorSheet);
  Hooks.on("renderItemSheetV2", onItemSheet);
  const again = item => { if ( isChip(item) ) for ( const app of foundry.applications.instances.values() ) if ( (app instanceof windowClass()) && !app.busy && (app.item === item) ) app.render(); };
  for ( const hook of ["updateItem", "deleteItem"] ) Hooks.on(hook, again);
}
