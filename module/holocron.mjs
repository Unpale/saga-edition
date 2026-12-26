/**
 * Holocrons: what they teach, who speaks for them, and making one.
 *
 *     A holocron is a piece of equipment with "holocron.kind" set. Whoever has it asks it about the lore of its makers (its
 *     Use the Force bonus in place of Knowledge), and studies under it: one Force power or Force talent traded for another over
 *     days the GM sets. A Sith holocron makes its owner a follower of the Sith for a prestige class, and an hour under it lets
 *     them, for a day, spend a Force Point as a swift action to take up a power of the dark side.
 *     The GM says whether its gatekeeper answers at all, and which of the powers it holds are open to its owner. Powers named in
 *     the world setting "lostPowers" are found nowhere else.
 *     A gatekeeper is an NPC with the Hologram trait: the GM calls it to the scene beside whoever holds the holocron.
 *     A holocron is made over a story: milestones the GM marks off, and at the end a destiny fulfilled with the holocron as its reward.
 *
 * What a holocron holds is the item's own. What is under way is on the character: the flag "forceWork" (practice.mjs) for a
 * study, "holocronWork" for one being made. The figures are SAGA.holocron.
 */
import { SAGA } from "./config.mjs";
import { NEED_INDEX, needsOf, needsUnmet, needWords, needsWho } from "./needs.mjs";
import { dayWord } from "./calendar.mjs";
import { pickFrom } from "./picker.mjs";
import { relay, onRelay } from "./relay.mjs";
import { tokenOn } from "./leading.mjs";
import { squaresApart } from "./threat.mjs";
import { spaceOf } from "./cover.mjs";
import { downtimeOn, stateNow } from "./downtime.mjs";

const ID = "saga-edition";
const H = (key, data) => data ? game.i18n.format(`SAGA.Holocron.${key}`, data) : game.i18n.localize(`SAGA.Holocron.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const low = text => String(text ?? "").trim().toLowerCase();
const signed = n => `${n >= 0 ? "+" : "\u2212"}${Math.abs(n)}`;
const say = (actor, text) => { const C = foundry.documents.ChatMessage.implementation; return C.create({ speaker: C.getSpeaker({ actor }), content: `<p>${esc(text)}</p>` }); };
const gmHere = () => game.users.activeGM === game.user;

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** Of a list of { name }, what is open to someone: everything that is not lost, and the lost ones a holocron of theirs teaches. */
export function openTo(list, lost, taught) {
  const gone = new Set([...lost].map(low)), known = new Set([...taught].map(low));
  return list.filter(e => !gone.has(low(e.name)) || known.has(low(e.name)));
}

/** Whether a talent or feat is about fighting, moving or a body, which a hologram has none of. Takes its system data. */
export function bodily(system) {
  const targets = [system, ...(system.effects ?? [])].flatMap(x => [...(x.modifiers ?? [])]).map(m => String(m.target ?? ""));
  const skill = system.chosenSkill ? `skill.${system.chosenSkill}` : "";
  const body = t => SAGA.holocron.bodily.some(k => t === k || t.startsWith(`${k}.`)) || SAGA.holocron.loses.some(k => t === `skill.${k}`);
  // (Of what the Force can be used for, a gatekeeper has a few things only.)
  if ( [...(system.grantsUses ?? [])].some(u => u.startsWith("use-the-force-") && !SAGA.holocron.keepsUses.some(k => u.startsWith(k))) ) return true;
  return ([...(system.rules ?? [])].includes("skillFocus") && body(skill)) || [...(system.rules ?? [])].some(r => SAGA.holocron.bodilyRules.includes(r)) || targets.some(t => body((t === "skill.@chosen") ? skill : t));
}

/** A gatekeeper's Challenge Level from its maker's. */
export const keeperLevel = cl => Math.max(1, Math.floor((cl ?? 0) / 3));

/** How far along the making of one is: [reached, of how many]. Each milestone is 0 (ahead), 1 (reached) or 2 (left out). */
export const progressOf = steps => [steps.filter(s => s === 1).length, steps.filter(s => s !== 2).length];

/* -------------------------------------------- */
/*  What one has                                */
/* -------------------------------------------- */

export const isHolocron = item => (item?.type === "equipment") && !!item.system.holocron?.kind;
export const holocronsOf = actor => (actor?.itemTypes?.equipment ?? []).filter(isHolocron);
/** The powers the holocrons someone has are teaching them. */
export const taughtTo = actor => new Set(holocronsOf(actor).filter(i => i.system.holocron.willing).flatMap(i => [...i.system.holocron.open]));
export const lostPowers = () => { try { return game.settings.get(ID, "lostPowers") ?? []; } catch { return []; } };
/** Whether a power is lost to this character. */
export const isLost = (actor, name) => !openTo([{ name }], lostPowers(), taughtTo(actor)).length;

const keepersOf = item => (item.system.holocron.keepers ?? []).map(k => { try { return fromUuidSync(k); } catch { return null; } }).filter(Boolean);
const lessonOf = (actor, item) => actor.effects.find(e => e.active && (e.flags?.[ID]?.lesson === item.id)) ?? null;
const workOf = actor => actor.getFlag(ID, "holocronWork") ?? null;
const isMaker = actor => !!actor.system.rules?.has("makesHolocrons");
const keeperToken = (item, scene = globalThis.canvas?.scene) => scene?.tokens.filter(t => t.flags?.[ID]?.keeperOf === item.uuid) ?? [];

/** What the Force tab shows of them. */
export function holocronContext(actor) {
  const sensitive = !!actor.system.rules?.has("forceSensitivity"), gm = game.user.isGM, making = workOf(actor);
  const list = holocronsOf(actor).map(item => {
    const h = item.system.holocron, dark = !!SAGA.holocron.kinds[h.kind]?.dark, barred = !h.willing && !gm;
    return { id: item.id, name: item.system.nickname || item.name, img: item.img, kind: h.kind, ask: H(`ask.${h.kind}`), bonus: signed(h.bonus), barred, silent: !h.willing,
      open: [...h.open].sort((a, b) => a.localeCompare(b)), study: sensitive, dark: dark && sensitive, lesson: !!lessonOf(actor, item), teach: isMaker(actor),
      call: gm && !!h.keepers.length && !!tokenOn(actor, globalThis.canvas?.scene), called: gm && !!keeperToken(item).length, gm };
  });
  const [reached, of] = progressOf(making?.steps ?? SAGA.holocron.steps.map(() => 0));
  const make = sensitive && (actor.type === "character") && (!!making || isMaker(actor) || gm);
  return (list.length || make) ? { list, make, begun: !!making, progress: H("progress", { n: reached, of }) } : null;
}

/** A button of the Force tab's holocrons pressed. */
export async function holocronAct(actor, what, item) {
  if ( !actor?.isOwner ) return;
  if ( what === "make" ) return new MakingWindow(actor).render({ force: true });
  if ( !isHolocron(item) ) return;
  if ( what === "open" ) return openHolocron(item);
  if ( ["ask", "study", "lesson", "dark"].includes(what) && !item.system.holocron.willing ) { ui.notifications.warn(H("silent", { name: item.name })); if ( !game.user.isGM ) return; }
  if ( what === "ask" ) return ask(actor, item);
  if ( what === "study" ) return study(actor, item);
  if ( what === "lesson" ) return lesson(actor, item);
  if ( what === "dark" ) return callDark(actor, item);
  if ( what === "teach" ) return relay("holocronTeach", { actor: actor.uuid, item: item.uuid });
  if ( (what === "call") && game.user.isGM ) return callKeepers(actor, item);
  if ( (what === "dismiss") && game.user.isGM ) return dismiss(item);
}

/* -------------------------------------------- */
/*  Asking and studying                         */
/* -------------------------------------------- */

/** A question about its makers' lore: the holocron's bonus, and nothing of the one asking. */
async function ask(actor, item) {
  const { promptCheck } = await import("./rolls.mjs"), h = item.system.holocron;
  return promptCheck(actor, { mod: h.bonus, flavor: `${item.name}: ${H(`ask.${h.kind}`)}`, targets: [], use: { take10: true, take20: false, tags: [], resolve: () => ({ dc: null, notes: [] }) } });
}

/** Every item of a type, from the system's compendium and the world: { id, name, img, system }. */
export async function every(type, pack, fields) {
  const at = game.packs.get(`${ID}.${pack}`), index = at ? [...await at.getIndex({ fields: ["type", "img", ...fields] })] : [];
  return [...index.filter(e => e.type === type).map(e => ({ id: e.uuid, name: e.name, img: e.img, system: e.system ?? {} })),
    ...game.items.filter(i => (i.type === type) && i.testUserPermission(game.user, "LIMITED")).map(i => ({ id: i.uuid, name: i.name, img: i.img, system: i.system }))];
}

/** The Force talents someone could learn: the trees open to whoever feels the Force, and those of their traditions. */
async function forceTalents(actor) {
  const trees = new Set([actor.system.forceTradition, ...(actor.itemTypes.forceTradition ?? []).map(t => t.system.tree)].map(low).filter(Boolean));
  return (await every("talent", "talents", ["system.tree", "system.openTo", "system.forceTalent", ...NEED_INDEX, "system.repeatable"]))
    .filter(e => (e.system.openTo === "forceSensitive") || trees.has(low(e.system.tree)));
}

/** Unlearn one thing and learn another in its place: chosen now, done when the days are over. */
async function study(actor, item) {
  const h = item.system.holocron, trees = new Set((await forceTalents(actor)).map(e => low(e.system.tree)));
  const isForce = t => t.system.forceTalent || trees.has(low(t.system.tree));
  const own = [...(actor.itemTypes.forcePower ?? []).filter(p => !p.getFlag(ID, "fromEffect") && !p.getFlag(ID, "lent")).map(p => ({ id: p.id, name: p.name, img: p.img, words: game.i18n.localize("TYPES.Item.forcePower") })),
    ...(actor.itemTypes.talent ?? []).filter(isForce).map(t => ({ id: t.id, name: t.name, img: t.img, words: `${game.i18n.localize("TYPES.Item.talent")} · ${t.system.tree}` }))];
  if ( !own.length ) return ui.notifications.warn(H("nothingToTrade", { name: actor.name }));
  const from = await pickFrom(own, { title: H("unlearn") });
  if ( !from ) return;
  const old = actor.items.get(from.id), taught = taughtTo(actor), has = new Set(actor.items.filter(i => (i !== old) && ["talent", "feat"].includes(i.type)).map(i => low(i.name)));
  // (What it is asked with, less the one given up.)
  const who = needsWho(actor);
  who.names = who.names.filter(n => (low(n) !== low(old.name)) || has.has(low(n)));
  let choices;
  if ( old.type === "forcePower" ) choices = openTo(await every("forcePower", "force-powers", []), lostPowers(), taught).filter(e => low(e.name) !== low(old.name)).map(e => ({ ...e, words: [...taught].some(n => low(n) === low(e.name)) ? H("taughtHere") : "" }));
  else choices = (await forceTalents(actor)).filter(e => (e.system.repeatable || !has.has(low(e.name))) && (low(e.name) !== low(old.name)))
    .map(e => { const need = needWords(needsUnmet(needsOf(e.system), who)); return { ...e, need, words: [e.system.tree, need.length ? H("lacks", { what: need.join(", ") }) : ""].filter(Boolean).join(" · ") }; });
  const to = await pickFrom(choices, { title: H("learn", { name: old.name }) });
  if ( !to ) return;
  if ( to.need?.length ) { ui.notifications.warn(H("lacksWarn", { name: to.name, what: to.need.join(", ") })); if ( !game.user.isGM ) return; }
  // What was built on the one given up is left standing without it: said, and theirs to decide.
  const above = (old.type === "talent") && !actor.items.some(i => (i !== old) && (i.type === "talent") && (low(i.name) === low(old.name)))
    ? actor.items.filter(i => (i !== old) && [...(i.system.prerequisites ?? [])].some(n => low(n) === low(old.name))).map(i => i.name) : [];
  if ( above.length && !(await foundry.applications.api.DialogV2.confirm({ window: { title: H("study") }, rejectClose: false, content: `<p>${esc(H("builtOn", { name: old.name, what: above.join(", ") }))}</p>` })) ) return;
  const work = { id: foundry.utils.randomID(), kind: "study", name: to.name, img: to.img, tries: 0, parts: [], from: old.id, fromName: old.name, to: to.id, days: h.days, ready: (stateNow().day ?? 1) + h.days };
  if ( !downtimeOn() ) return finishStudy(actor, work);
  await actor.setFlag(ID, "forceWork", [...(actor.getFlag(ID, "forceWork") ?? []), work]);
  return say(actor, H("begun", { name: actor.name, old: old.name, new: to.name, days: h.days, day: dayWord(work.ready) }));
}

/** The days of study are over: the new one stands exactly where the old one stood, in the level history too. */
export async function finishStudy(actor, work) {
  const old = actor.items.get(work.from), source = await fromUuid(work.to);
  if ( !old || !source ) return ui.notifications.warn(H("studyGone", { name: old ? work.name : work.fromName }));
  const data = source.toObject();
  Object.assign(data, { _id: old.id, sort: old.sort });
  delete data.folder; delete data.ownership;
  await actor.deleteEmbeddedDocuments("Item", [old.id], { sagaUndone: true });
  await actor.createEmbeddedDocuments("Item", [data], { keepId: true });
  await say(actor, H("learned", { name: actor.name, old: work.fromName, new: work.name, days: work.days }));
  return true;
}

/** An hour under a dark holocron: for a day, its lessons can be called on. */
async function lesson(actor, item) {
  const old = lessonOf(actor, item);
  if ( old ) await old.delete();
  await actor.createEmbeddedDocuments("ActiveEffect", [{ name: H("lessonName", { name: item.name }), img: item.img, description: H("lessonText"), origin: item.uuid,
    duration: { value: 24, units: "hours", expiry: null }, flags: { [ID]: { lesson: item.id, from: actor.name, fromActor: actor.uuid } } }]);
  return say(actor, H("lessonDone", { name: actor.name, item: item.name }));
}

/** A Force Point, a swift action, and a power of the dark side is in the suite for as long as the lesson lasts. */
async function callDark(actor, item) {
  const running = lessonOf(actor, item);
  if ( !running ) return ui.notifications.warn(H("needsHour", { name: item.name }));
  const all = (await every("forcePower", "force-powers", ["system.descriptors"])).filter(e => [...(e.system.descriptors ?? [])].includes("darkSide"));
  const list = openTo(all, lostPowers(), new Set([...taughtTo(actor), ...item.system.holocron.sealed])).map(e => ({ ...e, words: "" }));
  const got = await pickFrom(list, { title: H("callDark") });
  if ( !got ) return;
  const { spendForcePoint } = await import("./forcepoints.mjs"), { takeAction } = await import("./turn.mjs");
  if ( (actor.system.forcePoints?.value ?? 0) < 1 ) return ui.notifications.warn(H("noPoint", { name: actor.name }));
  if ( !(await takeAction(actor, "swift", { what: item.name })) || !(await spendForcePoint(actor)) ) return;
  const data = (await fromUuid(got.id)).toObject();
  delete data._id; delete data.folder; delete data.ownership;
  data.system.spent = false;
  foundry.utils.setProperty(data, `flags.${ID}.fromEffect`, running.id);
  await actor.createEmbeddedDocuments("Item", [data]);
  return say(actor, H("darkCalled", { name: actor.name, power: got.name }));
}

/* -------------------------------------------- */
/*  The gatekeeper                              */
/* -------------------------------------------- */

const traitCopies = async () => { const pack = game.packs.get(`${ID}.abilities`), out = []; for ( const id of SAGA.holocron.traits ) { const t = await pack?.getDocument(id); if ( t ) { const d = t.toObject(); delete d._id; delete d.folder; out.push(d); } } return out; };

/** The NPC data of a gatekeeper made in someone's image, as they are now. */
export async function keeperData(actor) {
  const s = actor.system, { challengeLevel } = await import("./npc.mjs"), copy = i => { const d = i.toObject(); delete d.folder; delete d.ownership; return d; };
  const classes = actor.itemTypes.class.map(i => { const d = copy(i); d.system.levels = i.system.levels; return d; });
  const kept = [...(actor.itemTypes.feat ?? []), ...(actor.itemTypes.talent ?? [])].filter(i => !bodily(i.system)).map(copy);
  const cl = challengeLevel(actor.itemTypes.class.map(c => ({ levels: c.system.levels ?? 0, nonheroic: !!c.system.nonheroic, beast: !!c.system.beast })), s.clManual) ?? s.level;
  const own = s.toObject();
  return { name: H("keeperName", { name: actor.name }), type: "npc", img: actor.img, flags: { [ID]: { keeperFrom: actor.uuid } },
    prototypeToken: { name: H("keeperName", { name: actor.name }), actorLink: true, texture: { src: actor.prototypeToken.texture.src } },
    items: [...classes, ...kept, ...(await traitCopies())],
    system: { level: s.level, clManual: keeperLevel(cl), size: "medium", speed: SAGA.holocron.reach, noConstitution: true, hp: { value: 1, max: 1 }, darkSide: s.darkSide ?? 0,
      forcePoints: { value: s.forcePoints?.value ?? 0 }, immunities: own.immunities ?? [], languages: [...new Set([...(own.languages ?? [])])],
      abilities: Object.fromEntries(Object.keys(SAGA.abilities).map(k => [k, { value: ["str", "dex", "con"].includes(k) ? 10 : s.abilities[k].value }])),
      skills: Object.fromEntries(Object.entries(s.skills).filter(([k, v]) => v.trained && !SAGA.holocron.loses.includes(k)).map(([k, v]) => [k, { trained: true, focus: !!own.skills?.[k]?.focus }])) } };
}

/** The look of a projection, on whatever token it is given. */
const PROJECTED = { alpha: 0.65, texture: { tint: "#8fd0ff" } };

/** Put a holocron's gatekeepers beside whoever holds it, and into the fight if there is one. */
async function callKeepers(holder, item) {
  const scene = canvas.scene, by = tokenOn(holder, scene), { besideOf } = await import("./followers.mjs");
  if ( !by ) return ui.notifications.warn(H("noToken", { name: holder.name }));
  const keepers = [];
  let list = [...item.system.holocron.keepers], had = keepersOf(item);
  if ( had.length > 1 ) { const got = await pickFrom(had.map(k => ({ id: k.uuid, name: k.name, img: k.img, words: "" })), { title: H("whichKeeper") }); if ( !got ) return; had = had.filter(k => k.uuid === got.id); }
  for ( const k of had ) {
    let actor = await fromUuid(k.uuid);
    // One from the compendium becomes an actor of this world the first time it is called.
    if ( actor?.pack ) {
      const data = actor.toObject(), was = actor.uuid; delete data._id; delete data.folder; delete data.ownership;
      actor = await foundry.documents.Actor.implementation.create(data);
      list = list.map(u => (u === was) ? actor.uuid : u);
      await item.update({ "system.holocron.keepers": list });
    }
    if ( actor ) keepers.push(actor);
  }
  if ( !keepers.length ) return ui.notifications.warn(H("noKeeper", { name: item.name }));
  await dismiss(item);
  const grid = scene.grid.size, taken = scene.tokens.map(t => ({ x: t.x, y: t.y, w: t.width * grid, h: t.height * grid }));
  for ( const actor of keepers ) {
    const at = besideOf(by, taken, grid) ?? { x: by.x, y: by.y };
    taken.push({ ...at, w: grid, h: grid });
    const data = (await actor.getTokenDocument({ ...at, elevation: by.elevation ?? 0, ...(by.level ? { level: by.level } : {}) }, { parent: scene })).toObject();
    const [token] = await scene.createEmbeddedDocuments("Token", [foundry.utils.mergeObject(data, { ...PROJECTED, disposition: by.disposition, flags: { [ID]: { keeperOf: item.uuid, holder: holder.uuid } } })]);
    const combat = game.combats.find(c => c.started && (c.scene === scene));
    if ( combat ) { const [c] = await combat.createEmbeddedDocuments("Combatant", [{ tokenId: token.id, sceneId: scene.id, actorId: actor.id, initiative: (await new foundry.dice.Roll(`1d20 + ${actor.system.skills.initiative.total}`).evaluate()).total }]); void c; }
    await say(actor, H("appears", { name: actor.name, item: item.name }));
  }
}

/** The projection goes dark. */
async function dismiss(item) {
  for ( const scene of game.scenes ) {
    const gone = keeperToken(item, scene).map(t => t.id);
    if ( !gone.length ) continue;
    for ( const c of game.combats ) { const out = c.combatants.filter(x => (x.sceneId === scene.id) && gone.includes(x.tokenId)).map(x => x.id); if ( out.length ) await c.deleteEmbeddedDocuments("Combatant", out); }
    await scene.deleteEmbeddedDocuments("Token", gone);
  }
}

/** Someone who can adds what they know to a holocron: their powers, their bonus if it is the better, a gatekeeper in their image. */
async function teachIt(actor, item) {
  const h = item.system.holocron, powers = [...new Set((actor.itemTypes.forcePower ?? []).filter(p => !p.getFlag(ID, "fromEffect") && !p.getFlag(ID, "lent")).map(p => p.name))], known = new Set([...h.open, ...h.sealed].map(low));
  const old = keepersOf(item).find(k => k.flags?.[ID]?.keeperFrom === actor.uuid), data = await keeperData(actor);
  // Taught again, it is brought up to what its maker is now.
  if ( old ) await foundry.documents.Actor.implementation.deleteDocuments([old.id]);
  const keeper = await foundry.documents.Actor.implementation.create(data, { keepEmbeddedIds: false });
  await item.update({ "system.holocron.bonus": Math.max(h.bonus, actor.system.skills.useTheForce.total), "system.holocron.open": [...h.open, ...powers.filter(p => !known.has(low(p)))],
    "system.holocron.keepers": [...h.keepers.filter(u => u !== old?.uuid), keeper.uuid] });
  return say(actor, H("taught", { name: actor.name, item: item.name }));
}

/* -------------------------------------------- */
/*  The holocron's window                       */
/* -------------------------------------------- */

const windows = new Map();
/** The GM's window on what a holocron holds. */
export function openHolocron(item) {
  if ( !game.user.isGM || !isHolocron(item) ) return null;
  const app = windows.get(item.uuid) ?? new HolocronWindow(item);
  windows.set(item.uuid, app);
  app.render({ force: true });
  return app;
}

const chip = (attrs, on, label, tip = "") => `<button type="button" class="saga-chip${on ? " on" : ""}" ${attrs} aria-pressed="${!!on}"${tip ? ` data-tooltip="${esc(tip)}"` : ""}><span>${label}</span></button>`;
const cross = (attrs, label) => `<a ${attrs} role="button" aria-label="${esc(label)}" data-tooltip="${esc(label)}"><i class="fa-solid fa-xmark" inert></i></a>`;

class HolocronWindow extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = { classes: ["saga", "saga-holocron"], tag: "div", window: { icon: "fa-solid fa-cube", resizable: true }, position: { width: 520, height: "auto" } };

  constructor(item) { super({ id: `saga-holocron-${item.uuid.replaceAll(".", "-")}` }); this.item = item; }
  get title() { return this.item.name; }

  /** @override */
  async _renderHTML() {
    const h = this.item.system.holocron, keepers = keepersOf(this.item), all = [...[...h.open].map(n => [n, true]), ...[...h.sealed].map(n => [n, false])].sort((a, b) => a[0].localeCompare(b[0]));
    return `<h4>${esc(H("gatekeeper"))}</h4>
      <div class="chips set">${chip("data-willing=\"1\"", h.willing, esc(H("willing")))}${chip("data-willing=\"\"", !h.willing, esc(H("unwilling")))}</div>
      <ul class="keepers">${keepers.map(k => `<li><img src="${esc(k.img)}" alt=""><a data-sheet="${esc(k.uuid)}">${esc(k.name)}</a>${cross(`data-unkeep="${esc(k.uuid)}"`, H("remove"))}</li>`).join("")}</ul>
      <button type="button" class="add" data-keeper><i class="fa-solid fa-plus" inert></i> ${esc(H("addKeeper"))}</button>
      <h4>${esc(H("powers"))}</h4>
      ${all.length ? `<div class="chips held">${all.map(([n, open]) => `<span class="pair">${chip(`data-power="${esc(n)}"`, open, `<i class="fa-solid ${open ? "fa-lock-open" : "fa-lock"}" inert></i> ${esc(n)}`, H(open ? "seal" : "unseal"))}${cross(`data-drop="${esc(n)}"`, H("remove"))}</span>`).join("")}</div>` : `<p class="empty">${esc(H("noPowers"))}</p>`}
      <button type="button" class="add" data-add><i class="fa-solid fa-plus" inert></i> ${esc(H("addPower"))}</button>
      <div class="fields"><label>${esc(game.i18n.localize("SAGA.Skill.useTheForce"))} <input type="number" name="bonus" value="${h.bonus}" step="1"></label>
        <label>${esc(H("days"))} <input type="number" name="days" value="${h.days}" min="1" step="1"></label>
        <label>${esc(H("kind"))} <select name="kind">${Object.keys(SAGA.holocron.kinds).map(k => `<option value="${k}"${(k === h.kind) ? " selected" : ""}>${esc(H(`kinds.${k}`))}</option>`).join("")}</select></label></div>`;
  }

  /** @override */
  _replaceHTML(result, content) {
    content.innerHTML = result;
    const item = this.item, h = () => item.system.holocron, set = data => item.update(Object.fromEntries(Object.entries(data).map(([k, v]) => [`system.holocron.${k}`, v])));
    content.onchange = event => { const { name, value } = event.target; if ( ["bonus", "days"].includes(name) ) set({ [name]: Math.max((name === "days") ? 1 : 0, Math.trunc(Number(value)) || 0) }); else if ( name === "kind" ) set({ kind: value }); };
    content.onclick = async event => {
      const el = event.target.closest("button, a"), d = el?.dataset;
      if ( !d ) return;
      if ( "willing" in d ) return set({ willing: !!d.willing });
      if ( d.sheet ) return (await fromUuid(d.sheet))?.sheet.render({ force: true });
      if ( d.unkeep ) return set({ keepers: h().keepers.filter(u => u !== d.unkeep) });
      if ( d.power ) { const open = h().open.has(d.power); return set({ open: open ? [...h().open].filter(n => n !== d.power) : [...h().open, d.power], sealed: open ? [...h().sealed, d.power] : [...h().sealed].filter(n => n !== d.power) }); }
      if ( d.drop ) return set({ open: [...h().open].filter(n => n !== d.drop), sealed: [...h().sealed].filter(n => n !== d.drop) });
      if ( "add" in d ) { const have = new Set([...h().open, ...h().sealed].map(low)), got = await pickFrom((await every("forcePower", "force-powers", [])).filter(e => !have.has(low(e.name))).map(e => ({ ...e, words: "" })), { title: H("addPower") }); return got ? set({ sealed: [...h().sealed, got.name] }) : null; }
      if ( "keeper" in d ) {
        const stock = Object.values(SAGA.holocron.keepers).map(u => fromUuidSync(u)).filter(Boolean);
        const list = [...stock.map(e => ({ id: e.uuid, name: e.name, img: e.img, words: H("stock") })), ...game.actors.filter(a => a.type === "npc").map(a => ({ id: a.uuid, name: a.name, img: a.img, words: a.system.classSummary ?? "" }))].filter(e => !h().keepers.includes(e.id));
        const got = await pickFrom(list, { title: H("addKeeper") });
        return got ? set({ keepers: [...h().keepers, got.id] }) : null;
      }
    };
  }

  /** @override */
  _onClose(options) { super._onClose?.(options); windows.delete(this.item.uuid); }
}

/* -------------------------------------------- */
/*  Making one                                  */
/* -------------------------------------------- */

/** The milestones on the way to a holocron: the GM marks them off, or leaves some out; the player reads along. */
class MakingWindow extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = { classes: ["saga", "saga-holocron", "making"], tag: "div", window: { icon: "fa-solid fa-cube", resizable: true }, position: { width: 560, height: "auto" } };

  constructor(actor) { super({ id: `saga-holocron-making-${actor.id}` }); this.actor = actor; }
  get title() { return H("makingTitle", { name: this.actor.name }); }
  get work() { const w = workOf(this.actor); return { kind: w?.kind ?? "jedi", steps: SAGA.holocron.steps.map((s, i) => w?.steps?.[i] ?? 0) }; }

  /** @override */
  async _renderHTML() {
    this._watch ??= Hooks.on("updateActor", a => { if ( a === this.actor ) this.render(); });
    const { kind, steps } = this.work, gm = game.user.isGM, [reached, of] = progressOf(steps), { destiniesOf } = await import("./destiny.mjs"), { active } = destiniesOf(this.actor);
    const warnings = [(reached < of) ? H("notYet", { n: of - reached }) : "", !isMaker(this.actor) ? H("noSecret", { name: this.actor.name }) : "", !active ? H("noDestiny") : ""].filter(Boolean);
    return `<div class="readout"><b>${reached} / ${of}</b><small>${esc(H("reached"))}</small></div>
      <ol class="milestones">${SAGA.holocron.steps.map((key, i) => { const s = steps[i], tag = gm ? "button type=\"button\"" : "div"; return `<li class="${["", "done", "out"][s]}"><${tag} class="stone" data-step="${i}" aria-pressed="${s === 1}"><i class="fa-solid ${["fa-circle", "fa-gem", "fa-minus"][s]}" inert></i><span><strong>${esc(H(`step.${key}.name`))}</strong><small>${esc(H(`step.${key}.text`))}</small></span></${gm ? "button" : "div"}>${gm ? `<a data-out="${i}" role="button">${esc(H((s === 2) ? "bringBack" : "leaveOut"))}</a>` : ""}</li>`; }).join("")}</ol>
      ${gm ? `<h4>${esc(H("kind"))}</h4><div class="chips set">${Object.keys(SAGA.holocron.kinds).map(k => chip(`data-kind="${k}"`, k === kind, esc(H(`kinds.${k}`)))).join("")}</div>
      ${warnings.map(w => `<p class="hint warn">${esc(w)}</p>`).join("")}
      <footer class="form-footer"><button type="button" class="primary" data-finish>${esc(H("finish"))}</button></footer>` : ""}`;
  }

  /** @override */
  _replaceHTML(result, content) {
    content.innerHTML = result;
    if ( !game.user.isGM ) return;
    content.onclick = async event => {
      const el = event.target.closest("button, a"), d = el?.dataset, w = this.work;
      if ( !d ) return;
      if ( d.step ) w.steps[d.step] = (w.steps[d.step] === 1) ? 0 : 1;
      else if ( d.out ) w.steps[d.out] = (w.steps[d.out] === 2) ? 0 : 2;
      else if ( d.kind ) w.kind = d.kind;
      else if ( "finish" in d ) { el.disabled = true; if ( await finishHolocron(this.actor, w.kind) ) return this.close(); return this.render(); }
      else return;
      return this.actor.setFlag(ID, "holocronWork", w);
    };
  }

  /** @override */
  _onClose(options) { super._onClose?.(options); Hooks.off("updateActor", this._watch); }
}

/** The holocron is whole: the destiny is fulfilled with it as its reward, and it holds all its maker knows. */
async function finishHolocron(actor, kind) {
  const D = await import("./destiny.mjs"), { active } = D.destiniesOf(actor);
  if ( active ) {
    // It stands in place of what the destiny would have given for good.
    const was = active.toObject().system, keep = { "system.modifiers": was.modifiers, "system.fulfilledForcePoints": was.fulfilledForcePoints, "system.fulfilledText": was.fulfilledText };
    await active.update({ "system.modifiers": [], "system.fulfilledForcePoints": 0, "system.fulfilledText": H("reward") });
    await D.fulfilDestiny(actor);
    if ( active.system.status !== "fulfilled" ) { await active.update(keep); return false; }
  }
  const source = await fromUuid(SAGA.holocron.stock[kind]), data = source.toObject();
  delete data._id; delete data.folder; delete data.ownership;
  data.name = H("itemName", { name: actor.name });
  Object.assign(data.system.holocron, { kind, bonus: 0, open: [], sealed: [], keepers: [], willing: true });
  const [item] = await actor.createEmbeddedDocuments("Item", [data]);
  await teachIt(actor, item);
  await actor.unsetFlag(ID, "holocronWork");
  await say(actor, H("made", { name: actor.name }));
  return true;
}

/* -------------------------------------------- */
/*  Lost powers                                 */
/* -------------------------------------------- */

/** Force powers nobody knows in this campaign, unless a holocron teaches them. */
class LostPowersWindow extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = { id: "saga-lost-powers", classes: ["saga", "saga-holocron"], tag: "div", window: { icon: "fa-solid fa-book-skull", title: "SAGA.Holocron.lost.title", resizable: true }, position: { width: 480, height: "auto" } };

  /** @override */
  async _renderHTML() {
    const list = [...lostPowers()].sort((a, b) => a.localeCompare(b));
    return `${list.length ? `<div class="chips held">${list.map(n => `<span class="pair"><span class="saga-chip"><span>${esc(n)}</span></span>${cross(`data-drop="${esc(n)}"`, H("lost.found"))}</span>`).join("")}</div>` : `<p class="empty">${esc(H("lost.none"))}</p>`}
      <button type="button" class="add" data-add><i class="fa-solid fa-plus" inert></i> ${esc(H("lost.add"))}</button>`;
  }

  /** @override */
  _replaceHTML(result, content) {
    content.innerHTML = result;
    content.onclick = async event => {
      const d = event.target.closest("button, a")?.dataset, list = lostPowers();
      if ( !d ) return;
      if ( d.drop ) await game.settings.set(ID, "lostPowers", list.filter(n => n !== d.drop));
      else if ( "add" in d ) {
        const have = new Set(list.map(low)), got = await pickFrom((await every("forcePower", "force-powers", [])).filter(e => !have.has(low(e.name))).map(e => ({ ...e, words: "" })), { title: H("lost.add") });
        if ( got ) await game.settings.set(ID, "lostPowers", [...list, got.name]);
      }
      this.render();
    };
  }
}

/** A lost power added to a sheet: refused to a player, said to the GM. True: it may be added. */
export function mayLearn(actor, item) {
  if ( (item.type !== "forcePower") || !isLost(actor, item.name) ) return true;
  ui.notifications.warn(H("lost.refused", { name: item.name }));
  return game.user.isGM;
}

/** Called once, at init. */
export function registerHolocrons() {
  game.settings.register(ID, "lostPowers", { scope: "world", config: false, type: Array, default: [] });
  game.settings.registerMenu(ID, "lostPowersWindow", { name: "SAGA.Holocron.lost.title", label: "SAGA.Holocron.lost.menu", hint: "SAGA.Holocron.lost.hint", icon: "fa-solid fa-book-skull", type: LostPowersWindow, restricted: true });
  onRelay("holocronTeach", async ({ actor, item }, user) => {
    const who = await fromUuid(actor), what = await fromUuid(item);
    if ( who && isHolocron(what) && (what.parent === who) && isMaker(who) && who.testUserPermission(user, "OWNER") ) return teachIt(who, what);
  });
  // What a holocron holds changed: its window shows it.
  Hooks.on("updateItem", item => { const app = windows.get(item.uuid); if ( app?.rendered ) app.render(); });
  // From the item's own sheet.
  Hooks.on("renderItemSheetV2", (sheet, element) => {
    const item = sheet.document, place = element.querySelector("[data-holocron]");
    if ( !place ) return;
    place.hidden = !isHolocron(item) || !game.user.isGM || !sheet.isEditable;
    if ( !place.hidden ) { place.innerHTML = `<button type="button"><i class="fa-solid fa-cube" inert></i> ${esc(H("inside"))}</button>`; place.firstElementChild.addEventListener("click", () => openHolocron(item)); }
  });
  // A gatekeeper goes no further from its holocron than it can be projected.
  Hooks.on("updateToken", (token, changes) => {
    const by = token.flags?.[ID]?.keeperOf ? tokenOn(fromUuidSync(token.flags[ID].holder), token.parent) : null;
    if ( !by || !gmHere() || !(("x" in changes) || ("y" in changes)) ) return;
    const at = t => ({ ...spaceOf(t), x: t._source.x, y: t._source.y }), away = squaresApart(at(token), at(by), token.parent.grid.size);
    if ( away > SAGA.holocron.reach ) ui.notifications.warn(H("tooFar", { name: token.name, n: away, most: SAGA.holocron.reach }));
  });
}
