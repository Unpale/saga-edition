/**
 * Force Practice: the slow work done with the Force, all in one section of the Force tab. Regimens are force.mjs's, attuning is
 * blades.mjs's; here are building a lightsaber and growing a crystal for one.
 *
 *     A lightsaber is built by a Force-sensitive character of seven heroic levels who is proficient with lightsabers. The parts are
 *     paid for once. After 24 hours without a break the builder makes a Use the Force check against the DC of that kind of
 *     lightsaber, with what its crystal adds; no taking 20. A failure costs another 24 hours, and no more credits. The crystal
 *     is one the builder has. An accessory is made as part of the hilt, at no cost.
 *     A synthetic crystal is grown in a geological compressor: 24 hours, then a Use the Force check. A failure ruins it.
 *
 * Work under way is kept on the character (flag "forceWork"), with the crystal that is in it. With the calendar on, the check
 * waits for the next day; without it, it is made at once. Nothing here is Mechanics.
 */
import { SAGA, creditText } from "./config.mjs";
import { dayWord } from "./calendar.mjs";
import { masterOf } from "./leading.mjs";
import { downtimeOn, stateNow } from "./downtime.mjs";
import { promptCheck } from "./rolls.mjs";
import { settle, fitUpgrade, unfitWords } from "./upgrades.mjs";
import { changeCredits } from "./ledger.mjs";
import { mayAttune, inherits, bladeOf } from "./blades.mjs";
import { saberPicture, schematicFor } from "./schematics.mjs";
import { pickFrom } from "./picker.mjs";
import { finishStudy } from "./holocron.mjs";

const ID = "saga-edition";
const P = (key, data) => data ? game.i18n.format(`SAGA.Practice.${key}`, data) : game.i18n.localize(`SAGA.Practice.${key}`);
const escape = text => foundry.utils.escapeHTML(String(text ?? ""));
const cr = n => (Number(n) || 0).toLocaleString("en-US");
const signed = n => `${n >= 0 ? "+" : "\u2212"}${Math.abs(n)}`;
const say = (actor, text) => foundry.documents.ChatMessage.implementation.create({ speaker: foundry.documents.ChatMessage.implementation.getSpeaker({ actor }), content: `<p>${escape(text)}</p>` });

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** The DC of building a kind of lightsaber with these parts in it. */
export function saberDc(kind, parts = [], { mentored = false } = {}) {
  return Math.max(0, (kind?.buildDc ?? 0) + parts.reduce((sum, p) => sum + (p?.buildDcAdd ?? 0), 0) + (mentored ? SAGA.saber.mentor : 0));
}

/** How many accessories a builder with these rules puts on a lightsaber. */
export const accessoryRoom = rules => SAGA.saber.accessories + SAGA.saber.moreWith.filter(r => rules?.has(r)).length;

/** What someone lacks to build one: "sensitive", "proficient", "level". */
export function saberLacks({ sensitive, proficient, level }) {
  return [!sensitive && "sensitive", !proficient && "proficient", (level < SAGA.saber.level) && "level"].filter(Boolean);
}

/** An accessory pressed: off if it was on, else on; past the room there is, the one chosen first makes way. */
export function pressPart(chosen, key, room) {
  if ( chosen.includes(key) ) return chosen.filter(k => k !== key);
  return [...chosen, key].slice(-Math.max(1, room));
}

/* -------------------------------------------- */

const lacksOf = actor => saberLacks({ sensitive: !!actor.system.rules?.has("forceSensitivity"), proficient: !!actor.system.weaponProficiencies?.has("lightsabers"), level: (masterOf(actor) ? actor.system.level : actor.system.heroicLevel) ?? 0 });
const lacksText = actor => { const l = lacksOf(actor); return l.length ? P("needs", { what: l.map(k => P(`lacks.${k}`, { level: SAGA.saber.level })).join(", ") }) : ""; };
const workOf = actor => foundry.utils.deepClone(actor.getFlag(ID, "forceWork") ?? []);
const today = () => stateNow().day ?? 1;
const isCrystal = u => u.system.alone === "crystal";
/** The crystals someone has that are in no lightsaber. */
const looseCrystals = actor => (actor.itemTypes.upgrade ?? []).filter(u => isCrystal(u) && !u.system.fittedTo);
/** Whether there is a machine to grow crystals in: theirs, or on the party's workstation. */
const hasGrower = actor => [actor, ...game.actors.filter(a => a.type === "workstation")].some(a => (a.itemTypes.equipment ?? []).some(i => i.system.growsCrystals));
/** Those who could stand by as a mentor, as far as this user knows. */
const mentorsFor = actor => game.actors.filter(a => (a !== actor) && a.system.rules?.has?.(SAGA.saber.mentorRule) && a.testUserPermission(game.user, "LIMITED"));

/** What the sheet shows of it. */
export function practiceContext(actor) {
  const sensitive = !!actor.system.rules?.has("forceSensitivity"), lacks = lacksText(actor), tracked = downtimeOn();
  const work = workOf(actor).map(w => {
    const early = tracked && (w.ready > today());
    return { ...w, title: P(`under.${w.kind}`, { name: w.name, old: w.fromName }), tags: [...(w.dc ? [P("dc", { dc: w.dc })] : []), ...w.parts.map(p => p.name), ...(early ? [P("readyDay", { day: dayWord(w.ready) })] : [])], button: P(w.tries ? "again" : "finish"), early: early && !game.user.isGM };
  });
  return { build: sensitive, lacks, barred: !!lacks && !game.user.isGM, grow: sensitive && hasGrower(actor), work, attune: (actor.itemTypes.weapon ?? []).filter(i => mayAttune(actor, i)).map(i => ({ id: i.id, name: i.name, action: inherits(actor, i) ? "" : "fullRound" })) };
}

const save = (actor, list) => list.length ? actor.setFlag(ID, "forceWork", list) : actor.unsetFlag(ID, "forceWork");

/** Begin something: with the calendar it is ready tomorrow, without it the check is made now. */
async function begin(actor, work) {
  const w = { id: foundry.utils.randomID(), tries: 0, ready: today() + 1, ...work };
  await save(actor, [...workOf(actor), w]);
  if ( !downtimeOn() ) return finishWork(actor, w.id);
  return say(actor, P("begun", { name: w.name, day: dayWord(w.ready), hours: SAGA.saber.hours }));
}

/** The check at the end of the 24 hours. */
export async function finishWork(actor, id) {
  const w = workOf(actor).find(x => x.id === id);
  if ( !actor?.isOwner || !w ) return;
  if ( downtimeOn() && (w.ready > today()) ) { ui.notifications.warn(P("tooSoon", { name: w.name, day: dayWord(w.ready) })); if ( !game.user.isGM ) return; }
  // (A study needs no check: only its days.)
  if ( w.kind === "study" ) { if ( await finishStudy(actor, w) ) await save(actor, workOf(actor).filter(x => x.id !== id)); return; }
  const skill = actor.system.skills.useTheForce, title = P(`roll.${w.kind}`, { name: w.name });
  const message = await promptCheck(actor, { mod: skill.total, flavor: title, targets: ["skill.useTheForce", "skill.all"], untrained: !skill.trained,
    use: { take10: true, take20: false, tags: ["force practice"], resolve: () => ({ dc: { value: w.dc, label: P("dc", { dc: w.dc }) }, notes: [P("hours", { hours: SAGA.saber.hours })] }) } });
  if ( !message ) return;
  const total = await settle(message, actor, { title, text: t => game.i18n.format("SAGA.Upgrade.shortBy", { total: t, dc: w.dc, by: w.dc - t }), enough: t => t >= w.dc });
  const rest = workOf(actor), at = rest.findIndex(x => x.id === id);
  if ( at < 0 ) return;
  if ( total < w.dc ) {
    if ( w.kind === "crystal" ) { rest.splice(at, 1); await save(actor, rest); return say(actor, P("ruined", { name: w.name })); }
    Object.assign(rest[at], { tries: w.tries + 1, ready: today() + 1 });
    await save(actor, rest);
    return say(actor, P("failed", { name: w.name, hours: SAGA.saber.hours }));
  }
  rest.splice(at, 1);
  if ( w.kind === "crystal" ) { await actor.createEmbeddedDocuments("Item", w.parts); await save(actor, rest); return say(actor, P("grown", { name: w.name })); }
  const [saber] = await actor.createEmbeddedDocuments("Item", [w.weapon]);
  if ( !saber ) return;
  await save(actor, rest);
  // What it is built with goes in with it: no check of its own.
  for ( const part of await actor.createEmbeddedDocuments("Item", w.parts) ) await fitUpgrade(actor, part, saber.id, { byHand: true, quiet: true });
  return say(actor, P("built", { name: saber.name, who: actor.name }));
}

/** Give up on something under way: a crystal in it comes back, the parts are spent. */
export async function abandonWork(actor, id) {
  const w = workOf(actor).find(x => x.id === id);
  if ( !actor?.isOwner || !w ) return;
  const back = (w.kind === "saber") ? w.parts.filter(p => p.system.alone === "crystal") : [];
  if ( !(await foundry.applications.api.DialogV2.confirm({ window: { title: P("abandon") }, rejectClose: false, content: `<p>${escape(back.length ? P("abandonCrystal", { name: w.name, crystal: back[0].name }) : P((w.kind === "study") ? "abandonStudy" : "abandonPlain", { name: w.name }))}</p>` })) ) return;
  await save(actor, workOf(actor).filter(x => x.id !== id));
  if ( back.length ) await actor.createEmbeddedDocuments("Item", back);
}

/** Every thing of a kind there is, from the system's compendium and the world. */
async function every(packName, type, test) {
  const pack = game.packs.get(`${ID}.${packName}`), index = pack ? [...await pack.getIndex()] : [];
  const docs = await Promise.all(index.filter(e => (e.type === type) && test(e.system ?? {})).map(e => fromUuid(e.uuid)));
  return [...docs.filter(d => d && test(d.system)), ...game.items.filter(i => (i.type === type) && test(i.system))].sort((a, b) => a.name.localeCompare(b.name));
}

const plain = (doc, system = {}) => { const d = doc.toObject(); delete d._id; delete d.folder; delete d.ownership; Object.assign(d.system, system); return d; };

/** Grow a crystal: which one, when there are several. */
export async function growCrystal(actor) {
  if ( !actor?.isOwner ) return;
  const list = await every("upgrades", "upgrade", s => s.growDc > 0);
  const picked = await pickFrom(list.map(d => ({ id: d.uuid, name: d.name, img: d.img, words: P("dc", { dc: d.system.growDc }) })), { title: P("growTitle") });
  const crystal = picked && list.find(d => d.uuid === picked.id);
  if ( !crystal ) return;
  return begin(actor, { kind: "crystal", name: crystal.name, img: crystal.img, dc: crystal.system.growDc, parts: [plain(crystal, { fittedTo: "" })] });
}

/* -------------------------------------------- */
/*  The lightsaber's window                     */
/* -------------------------------------------- */

class SaberWindow extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = { classes: ["saga", "saga-attack", "saga-saber"], tag: "form", window: { icon: "fa-solid fa-wand-sparkles", resizable: true }, position: { width: 620, height: "auto" } };

  constructor(actor) { super({ id: `saga-saber-${actor.id}` }); this.actor = actor; this.kind = ""; this.crystal = ""; this.parts = []; this.color = ""; this.mentored = false; }

  get title() { return P("windowTitle", { name: this.actor.name }); }

  /** What is chosen, as documents, and what it comes to. */
  #plan() {
    const kind = this.kinds.find(k => k.uuid === this.kind) ?? this.kinds.find(k => k.name === "Lightsaber") ?? this.kinds[0], crystal = this.actor.items.get(this.crystal) ?? null;
    const fits = kind ? this.accessories.filter(a => !unfitWords(a.system, kind).length) : [], room = accessoryRoom(this.actor.system.rules);
    const parts = this.parts.map(u => fits.find(a => a.uuid === u)).filter(Boolean), mentors = mentorsFor(this.actor);
    return { kind, crystal, fits, room, parts, mentors, cost: kind?.system.buildCost ?? 0, dc: saberDc(kind?.system, [crystal?.system, ...parts.map(p => p.system)], { mentored: this.mentored && !!mentors.length }) };
  }

  /** @override */
  async _renderHTML() {
    this.kinds ??= await every("weapons", "weapon", s => s.lightsaber && (s.buildDc > 0));
    this.accessories ??= await every("upgrades", "upgrade", s => (s.shelf === "lightsaber") && (s.alone !== "crystal"));
    const actor = this.actor, p = this.#plan(), crystals = looseCrystals(actor);
    if ( !p.kind ) return `<p class="hint">${escape(P("noKinds"))}</p>`;
    const chip = (type, name, value, on, label, small = "", tip = "") => `<label class="saga-chip"${tip ? ` data-tooltip="${escape(tip)}"` : ""}><input type="${type}" name="${name}" value="${escape(value)}" ${on ? "checked" : ""}><span>${label}${small ? ` <small>${escape(small)}</small>` : ""}</span></label>`;
    const words = d => String(d.system.description ?? "").match(/<p>(.*?)<\/p>/s)?.[1]?.replace(/<[^>]+>/g, "") ?? "";
    const blade = bladeOf({ bladeColor: this.color }, p.crystal ? [p.crystal.system] : []), own = bladeOf({}, p.crystal ? [p.crystal.system] : []);
    const swatch = color => `<i class="swatch" style="--blade:${color}" inert></i>`;
    const have = actor.system.credits ?? 0, mod = actor.system.skills.useTheForce.total;
    const warnings = [lacksText(actor), !p.crystal ? P("needCrystal") : "", (p.cost > have) ? P("short", { cost: cr(p.cost), have: cr(have) }) : ""].filter(Boolean);
    // The hilt as the workshop draws that kind, its blade lit once a crystal is chosen, the crystal in its chamber, a module for each accessory.
    return `<div class="hilt" style="--blade:${blade.color}">${saberPicture({ kind: schematicFor(p.kind), lit: !!p.crystal, crystal: !!p.crystal, parts: p.parts.length })}</div>
      <h4>${escape(P("kind"))}</h4>
      <select name="kind">${this.kinds.map(k => `<option value="${escape(k.uuid)}" ${k === p.kind ? "selected" : ""}>${escape(P("kindLine", { name: k.name, dc: k.system.buildDc, cost: cr(k.system.buildCost) }))}</option>`).join("")}</select>
      <h4>${escape(P("crystal"))}</h4>
      ${crystals.length ? `<div class="chips">${crystals.map(c => chip("radio", "crystal", c.id, c === p.crystal, `${c.system.bladeColor ? swatch(SAGA.blade.colors[c.system.bladeColor]) : ""}${escape(c.name)}`, c.system.buildDcAdd ? P("dcAdd", { n: signed(c.system.buildDcAdd) }) : "", words(c))).join("")}</div>` : `<p class="hint">${escape(P("noCrystal", { name: actor.name }))}</p>`}
      <h4>${escape(P("accessories"))} <small>${p.parts.length} / ${p.room}</small></h4>
      <div class="chips">${p.fits.map(a => chip("checkbox", "part", a.uuid, p.parts.includes(a), escape(a.name), a.system.buildDcAdd ? P("dcAdd", { n: signed(a.system.buildDcAdd) }) : "", words(a))).join("")}</div>
      <h4>${escape(P("color"))}</h4>
      <div class="chips">${chip("radio", "color", "", !this.color, `${swatch(own.color)}${escape(p.crystal?.system.bladeColor ? P("asCrystal") : P("usual"))}`)}${Object.entries(SAGA.blade.colors).map(([k, c]) => chip("radio", "color", k, this.color === k, `${swatch(c)}${escape(game.i18n.localize(`SAGA.Blade.color.${k}`))}`)).join("")}</div>
      ${p.mentors.length ? `<h4>${escape(P("mentor"))}</h4><div class="chips">${chip("checkbox", "mentored", "1", this.mentored, escape(p.mentors.map(m => m.name).join(" / ")), P("dcAdd", { n: signed(SAGA.saber.mentor) }))}</div>` : ""}
      <footer><div class="readout"><b>${p.dc}</b><small>${escape(P("dcLabel"))}</small></div><div class="readout"><b>${signed(mod)}</b><small>${escape(game.i18n.localize("SAGA.Skill.useTheForce"))}</small></div>
        <div class="readout"><b>${creditText(cr(p.cost))}</b><small>${escape(P("cost"))}</small></div><div class="readout"><b>${SAGA.saber.hours}</b><small>${escape(P("hoursLabel"))}</small></div>
        <button type="button" class="primary" data-build ${warnings.length && (!game.user.isGM || !p.crystal) ? "disabled" : ""}>${escape(P("start"))}</button></footer>
      ${warnings.map(w => `<p class="hint warn">${escape(w)}</p>`).join("")}`;
  }

  /** @override */
  _replaceHTML(result, content) {
    const at = content.contains(document.activeElement) ? [document.activeElement.name, document.activeElement.value] : null;
    content.innerHTML = result;
    // Chosen with the keyboard, the choice keeps the focus.
    if ( at?.[0] ) [...content.querySelectorAll(`[name="${at[0]}"]`)].find(e => (e.tagName === "SELECT") || (e.value === at[1]))?.focus();
    content.onchange = event => {
      const { name, value, checked } = event.target;
      if ( name === "part" ) this.parts = pressPart(this.#plan().parts.map(a => a.uuid), value, accessoryRoom(this.actor.system.rules));
      else if ( name === "mentored" ) this.mentored = checked;
      else if ( ["kind", "crystal", "color"].includes(name) ) this[name] = value;
      this.render();
    };
    content.onclick = event => { const b = event.target.closest("[data-build]"); if ( b && !b.disabled ) { b.disabled = true; this.#build(); } };
  }

  async #build() {
    const actor = this.actor, p = this.#plan(), have = actor.system.credits ?? 0;
    if ( !p.kind || !p.crystal || (!game.user.isGM && (lacksOf(actor).length || (p.cost > have))) ) return this.render();
    const weapon = plain(p.kind, { madeBy: actor.uuid, madeByName: actor.name, bladeColor: this.color, selfBuilt: false, attunedTo: "", lit: false, carry: "carried" });
    const parts = [plain(p.crystal, { fittedTo: "", active: false }), ...p.parts.map(a => plain(a, { fittedTo: "" }))];
    await this.close();
    // (Credits a GM lets them go without are not owed.)
    if ( p.cost > 0 ) await changeCredits(actor, -Math.min(p.cost, Math.max(0, have)), P("paidFor", { name: p.kind.name }));
    await p.crystal.delete({ sagaUndone: true });
    return begin(actor, { kind: "saber", name: p.kind.name, img: p.kind.img, dc: p.dc, weapon, parts });
  }
}

/** Open the window a lightsaber is planned in. */
export function openSaber(actor) {
  if ( !actor?.isOwner ) return null;
  const app = new SaberWindow(actor);
  app.render({ force: true });
  return app;
}
