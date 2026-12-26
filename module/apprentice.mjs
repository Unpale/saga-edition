/**
 * Padawans and other apprentices: a nonheroic NPC a hero of 8th level or more trains to knighthood.
 *
 *     The apprentice names its master (system.apprentice.master). It is the GM's to play, with its own turn, its own levels and
 *     its own sheet. What the bond gives is worked out where it is used: the master's heroic level on its defenses while
 *     the two are close (guardOf, near.mjs), a blow that would kill it only knocking it out (damage.mjs), an attack on it
 *     that the master beside it takes instead (reactions.mjs). Here are the window it is made in, the experience and the
 *     levels that go both ways, its place on the master's sheet, and its knighthood.
 *
 *     The figures (levels, squares, feats, whose bonus the master has) are SAGA.apprentice.
 */
import { SAGA } from "./config.mjs";
import { NEED_INDEX, needsOf, needsUnmet, needsWho } from "./needs.mjs";
import { masterOf, apprenticesOf, levelsOf, tokenOn } from "./leading.mjs";
import { guardOf } from "./near.mjs";
import { listOf, copyOf, featOf } from "./followers.mjs";
import { effectData } from "./effects.mjs";
import { roleEffect } from "./destiny.mjs";
import { pickFrom } from "./picker.mjs";
import { relay } from "./relay.mjs";

const ID = "saga-edition";
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const A = (key, data) => data ? game.i18n.format(`SAGA.Apprentice.${key}`, data) : game.i18n.localize(`SAGA.Apprentice.${key}`);
const low = text => String(text ?? "").trim().toLowerCase();
const signed = n => `${n >= 0 ? "+" : "\u2212"}${Math.abs(n)}`;
const say = (actor, text) => { const C = foundry.documents.ChatMessage.implementation; return C.create({ speaker: C.getSpeaker({ actor }), content: `<p>${esc(text)}</p>` }); };

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** An apprentice's level history as a knight's: every level in the new class, and one more in its prestige class if it has one. */
export function knightRows(rows, heroic, prestige, dice) {
  const out = rows.map((row, i) => ({ classId: heroic, hp: i ? (dice[i] ?? 0) : 0, hpRolled: false, locked: false,
    choices: Object.fromEntries(Object.entries(row.choices ?? {}).filter(([k, v]) => ["feat", "speciesFeat", "abilities"].includes(k) && v)) }));
  if ( prestige ) out.push({ classId: prestige, hp: dice[rows.length] ?? 0, hpRolled: false, locked: false, choices: {} });
  return out;
}

/* -------------------------------------------- */
/*  Taking one on                               */
/* -------------------------------------------- */

class ApprenticeWindow extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = { classes: ["saga", "saga-recruit"], tag: "div", window: { icon: "fa-solid fa-user-graduate", resizable: true }, position: { width: 860, height: 740 } };

  constructor(master) {
    super({ id: `saga-apprentice-${master.id}` });
    this.master = master;
    this.pick = { title: "padawan", species: null, variant: "", scores: { ...SAGA.apprentice.scores }, skills: new Set(), feat: "", speciesFeat: "", powers: new Set(), name: "", img: "icons/svg/mystery-man.svg" };
    this.hp = 1 + Math.floor(Math.random() * 4);
  }

  get title() { return A("window", { master: this.master.name }); }

  /** The powers the master knows, each once. */
  get #powers() { const seen = new Set(); return (this.master.itemTypes.forcePower ?? []).filter(p => !seen.has(low(p.name)) && seen.add(low(p.name))).sort((a, b) => a.name.localeCompare(b.name)); }

  get #feats() { return [...SAGA.apprentice.feats, this.pick.feat, this.pick.species?.system.bonusFeats ? this.pick.speciesFeat : ""].filter(Boolean); }

  /** The actor as chosen so far: for the figures while choosing, and to make it in the end. */
  async #data() {
    const p = this.pick, sp = p.species?.system, items = [];
    this.cls ??= await copyOf("class", SAGA.apprentice.class);
    const add = data => { if ( data ) { data = foundry.utils.deepClone(data); data._id = foundry.utils.randomID(); items.push(data); } return data?._id ?? null; };
    // Its starting feats are given, not chosen from the class's list.
    const cls = foundry.utils.deepClone(this.cls);
    Object.assign(cls.system, { levels: 1, startingFeats: [], conditionalFeats: [], startingFeatPicks: 0 });
    const classId = add(cls), choices = {};
    if ( sp ) {
      const species = foundry.utils.deepClone(p.species);
      species.system.variant = p.variant;
      add(species);
      for ( const name of sp.naturalWeapons ?? [] ) { const w = await copyOf("weapon", name); if ( w ) { foundry.utils.setProperty(w, `flags.${ID}.fromSpecies`, true); add(w); } }
    }
    for ( const name of SAGA.apprentice.feats ) add(await this.#feat(name));
    if ( p.feat ) choices.feat = add(await this.#feat(p.feat));
    if ( sp?.bonusFeats && p.speciesFeat ) choices.speciesFeat = add(await this.#feat(p.speciesFeat));
    for ( const power of this.#powers ) if ( p.powers.has(power.name) ) { const data = power.toObject(); data.system.spent = false; add(data); }
    this.weapon ??= await copyOf("weapon", SAGA.apprentice.weapon);
    if ( this.weapon ) add({ ...this.weapon, system: { ...this.weapon.system, carry: "held" } });
    const name = p.name.trim() || A(p.title), wide = { large: 2, huge: 3, gargantuan: 4, colossal: 6 }[sp?.size] ?? 1, proto = this.master.prototypeToken;
    // The master's players may look at its sheet; it stays the GM's to play.
    const ownership = { default: 0, ...Object.fromEntries(Object.entries(this.master.ownership).filter(([id, level]) => (id !== "default") && (level >= 3) && !game.users.get(id)?.isGM).map(([id]) => [id, 2])) };
    return { name, type: "npc", img: p.img, folder: this.master.folder?.id ?? null, ownership, items,
      prototypeToken: { name, actorLink: true, disposition: proto?.disposition ?? 1, displayName: proto?.displayName ?? 0, displayBars: proto?.displayBars ?? 0, width: wide, height: wide, texture: { src: p.img } },
      system: { apprentice: { master: this.master.uuid, title: p.title, knighted: false }, size: sp?.size ?? "medium", speed: sp?.speed ?? 6, attitude: "helpful", level: 1,
        abilities: Object.fromEntries(Object.entries(p.scores).map(([k, value]) => [k, { value }])), skills: Object.fromEntries([...p.skills].map(k => [k, { trained: true }])),
        progression: [{ classId, hp: this.hp, hpRolled: false, locked: false, choices }] } };
  }

  async #feat(name) {
    this.known ??= new Map();
    if ( !this.known.has(name) ) {
      const data = await featOf(name, "");
      if ( data?.flags?.[ID] ) delete data.flags[ID].followerFeat;
      // (Skill Training with its skill already named has no further skill to pick.)
      if ( data?.system.grantedSkills?.length ) data.system.bonusTrainedSkills = 0;
      this.known.set(name, data);
    }
    return this.known.get(name);
  }

  /** The feats open to one with these: nothing whose needs are not met, and no Skill Focus. */
  async #askFeat(now) {
    const have = new Set(this.#feats.filter(n => n !== now).map(low));
    // What it brings to a feat's needs is worked out as it stands: its scores, its skills and its base attack.
    const who = needsWho(new (foundry.documents.Actor.implementation)(await this.#data()));
    who.names = who.names.filter(n => !now || (low(n) !== low(now)) || have.has(low(n)));
    const open = (await listOf("feat", ["system.rules", ...NEED_INDEX, "system.repeatable"])).filter(e => ![...(e.system?.rules ?? [])].includes("skillFocus")
      && (!have.has(low(e.name)) || e.system?.repeatable) && !needsUnmet(needsOf(e.system), who).length);
    return (await pickFrom(open.map(e => ({ id: e.uuid, name: e.name, img: e.img, words: e.system?.requirements ?? "" })), { title: A("chooseFeat") }))?.name ?? null;
  }

  /** @override */
  async _renderHTML() {
    const p = this.pick, sp = p.species?.system, K = k => game.i18n.localize(`SAGA.Skill.${k}`), data = await this.#data();
    let s = null, feats = [];
    try { const who = new foundry.documents.Actor.implementation(data); s = who.system; feats = [...new Set(who.system.featNames)]; } catch ( err ) { console.error(err); }
    const b = (act, value, label, on, { off = false, pick = false } = {}) => `<button type="button" data-act="${act}" data-value="${esc(value)}" class="${pick ? "pick " : ""}${on ? "on" : ""}" aria-pressed="${!!on}" ${off ? "disabled" : ""}>${label}</button>`;
    const part = (title, body, count = "") => `<section><h3>${esc(title)}${count ? ` <small>${esc(count)}</small>` : ""}</h3><div class="row">${body}</div></section>`;
    const glass = `<i class="fa-solid fa-magnifying-glass" inert></i> `, out = [];
    const level = this.master.system.level ?? 0;
    if ( level < SAGA.apprentice.from ) out.push(`<p class="hint low">${esc(A("tooLow", { master: this.master.name, level, from: SAGA.apprentice.from }))}</p>`);
    out.push(part(A("called"), ["padawan", "apprentice"].map(k => b("title", k, esc(A(k)), p.title === k)).join("")));
    out.push(part(A("species"), b("species", "", glass + esc(p.species?.name ?? A("chooseSpecies")), !!p.species, { pick: true }) + (sp?.variants ?? []).map(v => b("variant", v.label, esc(v.label), p.variant === v.label)).join("")));
    out.push(part(A("scores"), Object.keys(SAGA.abilities).map(k => `<label class="score"><span>${esc(game.i18n.localize(SAGA.abilities[k]))}</span><input type="number" name="score.${k}" value="${p.scores[k]}" min="1" max="30"></label>`).join("")));
    const open = [...new Set([...(this.cls.system.classSkills ?? []), ...(sp?.classSkills ?? [])])].filter(k => k !== "useTheForce").sort((x, y) => K(x).localeCompare(K(y))), allowed = s?.trainedSkills?.allowed ?? 1;
    out.push(part(A("skills"), open.map(k => b("skill", k, esc(K(k)), p.skills.has(k))).join(""), A("of", { n: p.skills.size, total: allowed })));
    out.push(part(A("feat"), b("feat", "", glass + esc(p.feat || A("chooseFeat")), !!p.feat, { pick: true }) + (sp?.bonusFeats ? b("speciesFeat", "", `${glass}${esc(p.speciesFeat || A("chooseFeat"))} <small>${esc(p.species.name)}</small>`, !!p.speciesFeat, { pick: true }) : "")));
    const room = s?.forcePowersAllowed ?? 0;
    if ( room || p.powers.size ) out.push(part(A("powers"), this.#powers.map(x => b("power", x.name, esc(x.name), p.powers.has(x.name))).join("") || `<p class="hint">${esc(A("noPowers", { master: this.master.name }))}</p>`, A("of", { n: p.powers.size, total: room })));
    return `<div class="recruiting"><div class="choices">${out.join("")}</div>${this.#dossier(s, feats)}</div>`;
  }

  #dossier(s, feats) {
    const p = this.pick, num = (label, value) => `<div class="fig"><b>${esc(value)}</b><span>${esc(label)}</span></div>`, F = k => game.i18n.localize(`SAGA.Follower.${k}`), missing = !p.species ? A("species") : (p.species.system.variants?.length && !p.variant) ? F("variant") : "";
    const skills = s ? Object.entries(s.skills).filter(([, k]) => k.trained).map(([key, k]) => `<span><b>${signed(k.total)}</b> ${esc(game.i18n.localize(`SAGA.Skill.${key}`))}</span>`).join("") : "";
    return `<aside class="dossier">
      <div class="face"><button type="button" data-act="image" data-tooltip="${esc(F("image"))}" aria-label="${esc(F("image"))}"><img src="${esc(p.img)}" alt=""></button>
        <div><div class="called"><input type="text" name="name" value="${esc(p.name)}" placeholder="${esc(F("name"))}" aria-label="${esc(F("name"))}" autocomplete="off"><button type="button" data-act="dice" data-tooltip="${esc(F("dice"))}" aria-label="${esc(F("dice"))}"><i class="fa-solid fa-dice" inert></i></button></div>
        <p>${esc([A(p.title), p.species?.name].filter(Boolean).join(" · "))}</p></div></div>
      ${s ? `<div class="figs three">${["reflex", "fortitude", "will"].map(k => num(game.i18n.localize(`SAGA.Npc.short.${k}`), s.defenses[k].total)).join("")}</div>
      <div class="figs three">${num(F("figures.hp"), s.hp.max)}${num(F("figures.threshold"), s.threshold.total)}${num(F("figures.speed"), s.movement.total)}</div>
      <div class="scores">${Object.keys(SAGA.abilities).map(k => `<span class="${s.abilities[k].value > 10 ? "up" : s.abilities[k].value < 10 ? "down" : ""}"><small>${esc(game.i18n.localize(`SAGA.AbilityAbbr.${k}`))}</small>${s.abilities[k].value}</span>`).join("")}</div>` : ""}
      ${skills ? `<h4>${esc(F("trained"))}</h4><p class="list">${skills}</p>` : ""}
      ${feats.length ? `<h4>${esc(F("feats"))}</h4><p class="list">${feats.map(n => `<span>${esc(n)}</span>`).join("")}</p>` : ""}
      ${p.powers.size ? `<h4>${esc(A("powers"))}</h4><p class="list">${[...p.powers].map(n => `<span>${esc(n)}</span>`).join("")}</p>` : ""}
      <div class="form-footer"><button type="button" class="primary" data-act="take" ${missing ? "disabled" : ""}>${esc(A("take"))}</button></div>
      ${missing ? `<p class="missing">${esc(game.i18n.format("SAGA.Follower.missing", { what: missing }))}</p>` : ""}
    </aside>`;
  }

  /** @override */
  _replaceHTML(result, content) {
    const top = content.querySelector(".choices")?.scrollTop ?? 0, had = document.activeElement, at = content.contains(had) ? { act: had.dataset?.act, value: had.dataset?.value, name: had.name } : null;
    content.innerHTML = result;
    content.querySelector(".choices").scrollTop = top;
    if ( at ) [...content.querySelectorAll("[data-act], input")].find(el => at.act ? ((el.dataset.act === at.act) && (el.dataset.value === at.value)) : (at.name && (el.name === at.name)))?.focus();
    content.onclick = event => { const button = event.target.closest("[data-act]"); if ( button && !button.disabled ) this.#act(button.dataset.act, button.dataset.value); };
    content.onchange = event => {
      const el = event.target;
      if ( el.name === "name" ) this.pick.name = el.value;
      else if ( el.name.startsWith("score.") ) { this.pick.scores[el.name.slice(6)] = Math.clamp(Math.trunc(Number(el.value)) || 10, 1, 30); this.render(); }
    };
  }

  async #act(act, value) {
    const p = this.pick, flip = set => { if ( !set.delete(value) ) set.add(value); };
    switch ( act ) {
      case "title": p.title = value; break;
      case "species": {
        const list = (await listOf("species", ["system.droidDegree", "system.followersOnly"])).filter(e => !(e.system?.droidDegree > 0) && !e.system?.followersOnly);
        const found = await pickFrom(list.map(e => ({ id: e.uuid, name: e.name, img: e.img })), { title: A("chooseSpecies") });
        if ( !found ) return;
        p.species = (await fromUuid(found.id)).toObject(); p.variant = "";
        p.speciesFeat = p.species.system.bonusFeats ? (p.speciesFeat || SAGA.apprentice.advised) : "";
        break;
      }
      case "variant": p.variant = value; break;
      case "skill": flip(p.skills); break;
      case "power": flip(p.powers); break;
      case "feat": case "speciesFeat": { const name = await this.#askFeat(p[act]); if ( !name ) return; p[act] = name; break; }
      case "dice": { const { randomNickname } = await import("./workshop.mjs"); p.name = randomNickname(); break; }
      case "image": { const FP = foundry.applications.apps.FilePicker.implementation; new FP({ type: "image", current: p.img, callback: path => { p.img = path; this.render(); } }).render(true); return; }
      case "take": return this.#take();
    }
    this.render();
  }

  async #take() {
    if ( this.busy || !this.pick.species ) return;
    this.busy = true;
    try {
      const actor = await foundry.documents.Actor.implementation.create(await this.#data(), { keepEmbeddedIds: true });
      if ( !actor ) return;
      await actor.update({ "system.hp.value": actor.system.hp.max });
      await say(this.master, A("joined", { master: this.master.name, name: actor.name, title: titleOf(actor) }));
      await this.close();
      actor.sheet.render({ force: true });
    }
    finally { this.busy = false; }
  }
}

/** What an apprentice is called: Padawan, or apprentice. */
export const titleOf = actor => A(actor.system.apprentice?.title || "padawan");

/** Training an apprentice by these rules is an optional rule (Jedi Academy Training Manual, p. 43): a world setting, off unless the GM turns it on. One already in training goes on either way. */
export const apprenticesOn = () => !!SAGA.options?.apprentices;

export const takeApprentice = master => apprenticesOn() ? new ApprenticeWindow(master).render({ force: true }) : null;

/* -------------------------------------------- */
/*  On the sheets                               */
/* -------------------------------------------- */

/** An apprentice's place on its own sheet and its master's. Null: it has no master. */
export function bondOf(actor) {
  const master = masterOf(actor), s = actor.system;
  if ( !master ) return null;
  const xp = s.experience ?? {}, number = n => n.toLocaleString(game.i18n.lang), waits = !!xp.waits;
  return { id: actor.id, master: master.name, masterImg: master.img, line: [titleOf(actor), s.speciesName, A("level", { level: s.level })].filter(Boolean).join(" · "),
    xp: xp.next ? A("xp", { xp: number(s.xp), next: number(xp.next) }) : number(s.xp), pct: xp.next ? Math.clamp(Math.round((s.xp / xp.next) * 100), 0, 100) : 100, ready: !!xp.ready, waits,
    follows: A("follows", { title: titleOf(actor), master: master.name }), powers: (s.forcePowersAllowed ?? 0) > (actor.itemTypes.forcePower?.length ?? 0) };
}

/** What the master's tab shows of those in training, and of those already knighted. Null: there has been none. */
export function apprenticesContext(master) {
  const rows = apprenticesOf(master, { knighted: true });
  if ( !rows.length ) return null;
  const scene = globalThis.canvas?.scene, isGM = game.user.isGM;
  return { isGM, rows: rows.filter(a => !a.system.apprentice.knighted).map(a => {
    const s = a.system, dead = a.statuses.has("dead"), down = !dead && s.helpless, guard = guardOf(a), bond = bondOf(a);
    return { ...bond, name: a.name, img: a.img, dead, down, state: dead ? "dead" : down ? "down" : guard ? "ready" : "", stateLabel: dead ? game.i18n.localize("SAGA.Follower.dead") : down ? game.i18n.localize("SAGA.Follower.down") : guard ? A("guarded", { n: signed(guard.bonus) }) : "",
      hp: s.hp.value, hpMax: s.hp.max, hpPct: s.hp.max ? Math.clamp(Math.round((s.hp.value / s.hp.max) * 100), 0, 100) : 0, penalty: (s.conditionPenalty < 0) ? signed(s.conditionPenalty) : "",
      figures: [...["reflex", "fortitude", "will"].map(k => ({ label: `SAGA.Npc.short.${k}`, value: s.defenses[k].total })), { label: "SAGA.Npc.threshold", value: s.threshold.total }, { label: "SAGA.Speed", value: s.movement.total }],
      canPlace: isGM && !dead && !tokenOn(a, scene) && !!tokenOn(master, scene), teach: isGM && !dead && bond.powers, train: isGM && !dead && bond.ready, knight: isGM && !dead && bond.waits };
  }), knights: rows.filter(a => a.system.apprentice.knighted).map(a => ({ id: a.id, name: a.name, img: a.img })) };
}

/** Something about an apprentice was pressed, on its master's sheet or its own. */
export async function apprenticeAct(actor, what) {
  const master = masterOf(actor);
  switch ( what ) {
    case "open": return actor?.sheet.render({ force: true });
    case "master": return master?.sheet.render({ force: true });
  }
  if ( !actor || !master || !game.user.isGM ) return;
  switch ( what ) {
    case "place": return relay("placeFollower", { leader: master.uuid, follower: actor.uuid, scene: canvas.scene?.id });
    case "train": { const { SagaActorSheet } = await import("./sheets/actor-sheet.mjs"); actor.sheet.build ??= new SagaActorSheet({ document: actor }); actor.sheet.build.tabGroups.primary = "classes"; return actor.sheet.build.render({ force: true }); }
    case "teach": return teach(actor, master);
    case "knight": return knight(actor, master);
    case "part": {
      const sure = await foundry.applications.api.DialogV2.confirm({ window: { title: A("part") }, content: `<p>${esc(A("partAsk", { name: actor.name, master: master.name }))}</p>`, rejectClose: false });
      return sure ? actor.update({ "system.apprentice.master": "" }) : null;
    }
  }
}

/** One more Force power, from those the master knows. */
async function teach(actor, master) {
  const has = new Set(actor.itemTypes.forcePower.map(i => low(i.name))), seen = new Set();
  const list = master.itemTypes.forcePower.filter(p => !has.has(low(p.name)) && !seen.has(low(p.name)) && seen.add(low(p.name)));
  if ( !list.length ) return ui.notifications.warn(A("taughtAll", { master: master.name, name: actor.name }));
  const found = await pickFrom(list.map(p => ({ id: p.id, name: p.name, img: p.img })), { title: A("teachTitle", { name: actor.name }) });
  if ( !found ) return;
  const data = master.items.get(found.id).toObject();
  delete data._id; data.system.spent = false;
  return actor.createEmbeddedDocuments("Item", [data]);
}

/* -------------------------------------------- */
/*  Knighthood                                  */
/* -------------------------------------------- */

async function knight(actor, master) {
  const classes = (await listOf("class", ["system.prestige", "system.nonheroic", "system.beast"])).filter(c => !c.system?.nonheroic && !c.system?.beast).sort((a, b) => a.name.localeCompare(b.name));
  const r = SAGA.apprentice.knight, plain = classes.filter(c => !c.system?.prestige), high = classes.filter(c => c.system?.prestige), levels = actor.system.level;
  const pick = (name, list, chosen, none = "") => `<select name="${name}">${none ? `<option value="">${esc(none)}</option>` : ""}${list.map(c => `<option value="${esc(c.uuid)}" ${low(c.name) === low(chosen) ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select>`;
  const got = await foundry.applications.api.DialogV2.prompt({ window: { title: A("knightTitle", { name: actor.name }), icon: "fa-solid fa-award" }, classes: ["saga"], position: { width: 420 }, rejectClose: false,
    content: `<p>${esc(A("knightAsk", { name: actor.name, master: master.name }))}</p>
      <div class="form-group"><label>${esc(A("levelsOf", { n: levels }))}</label><div class="form-fields">${pick("heroic", plain, r.heroic)}</div></div>
      <div class="form-group"><label>${esc(A("oneOf"))}</label><div class="form-fields">${pick("prestige", high, r.prestige, A("noPrestige"))}</div></div>`,
    ok: { label: A("knight"), icon: "fa-solid fa-award", callback: (event, button) => ({ heroic: button.form.elements.heroic.value, prestige: button.form.elements.prestige.value }) } });
  if ( got?.heroic ) return makeKnight(actor, master, got);
}

/** The nonheroic levels are traded for heroic ones, one of a prestige class comes on top, and the bond is over. */
export async function makeKnight(actor, master, { heroic, prestige }) {
  const make = async (uuid, levels) => { const data = (await fromUuid(uuid)).toObject(); delete data._id; data.system.levels = levels; return data; };
  const old = actor.itemTypes.class.map(c => c.id), rows = actor.toObject().system.progression, n = rows.length, wants = [await make(heroic, n), ...(prestige ? [await make(prestige, 1)] : [])];
  const [one, two] = await actor.createEmbeddedDocuments("Item", wants), dice = [];
  for ( let i = 0; i <= n; i++ ) dice.push((await new foundry.dice.Roll(`1d${((i === n) && two ? two : one).system.hitDie}`).evaluate()).total);
  await actor.update({ "system.progression": knightRows(rows, one.id, two?.id ?? "", dice), "system.apprentice.knighted": true });
  await actor.deleteEmbeddedDocuments("Item", old);
  await actor.update({ "system.hp.value": actor.system.hp.max, "system.forcePoints.value": actor.system.forcePoints.max ?? 0 });
  await say(master, A("knighted", { name: actor.name, master: master.name }));
  return actor.sheet.render({ force: true });
}

/* -------------------------------------------- */
/*  Experience and levels                       */
/* -------------------------------------------- */

/** An apprentice gained a level: its master has learned by teaching. */
async function learned(actor, master) {
  const item = await fromUuid(SAGA.apprentice.boon), side = item ? roleEffect(item.system, "destinyBonus") : null;
  if ( !side ) return;
  const old = master.effects.filter(e => e.flags?.[ID]?.taught).map(e => e.id);
  if ( old.length ) await master.deleteEmbeddedDocuments("ActiveEffect", old);
  const data = effectData(item, side.def, master);
  data.name = A("taught", { name: actor.name });
  data.flags[ID].taught = actor.uuid;
  await master.createEmbeddedDocuments("ActiveEffect", [data]);
  return say(master, A("levelled", { name: actor.name, level: actor.system.level, master: master.name }));
}

const again = actor => { for ( const a of apprenticesOf(actor) ) { a.reset(); if ( a.sheet?.rendered ) a.sheet.render(); } };
const redraw = actor => { const uuid = actor?.system?.apprentice?.master; let master = null; try { master = uuid ? fromUuidSync(uuid) : null; } catch { /* gone */ } if ( master?.sheet?.rendered ) master.sheet.render(); };

/** Called once, at init. */
export function registerApprentices() {
  SAGA.options ??= {};
  game.settings.register(ID, "apprentices", { name: "SAGA.Settings.apprentices.name", hint: "SAGA.Settings.apprentices.hint", scope: "world", config: true, type: Boolean, default: false,
    onChange: value => { SAGA.options.apprentices = !!value; for ( const actor of game.actors ) if ( actor.sheet?.rendered ) actor.sheet.render(); } });
  SAGA.options.apprentices = !!game.settings.get(ID, "apprentices");
  // Whatever experience the master gains, so does whoever they train; and each level the apprentice gains teaches the master.
  Hooks.on("preUpdateActor", (actor, changes, options) => {
    const xp = foundry.utils.getProperty(changes, "system.xp"), rows = foundry.utils.getProperty(changes, "system.progression");
    if ( (xp !== undefined) && apprenticesOf(actor).length ) options.sagaXpGain = xp - (actor._source.system.xp ?? 0);
    if ( Array.isArray(rows) && masterOf(actor) && (rows.length > actor._source.system.progression.length) ) options.sagaLevelGain = true;
  });
  Hooks.on("updateActor", async (actor, changes, options, user) => {
    again(actor); redraw(actor);
    if ( user !== game.user.id ) return;
    if ( options.sagaXpGain ) for ( const a of apprenticesOf(actor) ) if ( a.isOwner && !a.statuses.has("dead") ) await a.update({ "system.xp": Math.max(0, a.system.xp + options.sagaXpGain) });
    const master = options.sagaLevelGain ? masterOf(actor) : null;
    if ( master?.isOwner ) await learned(actor, master);
  });
  const owner = doc => (doc?.parent instanceof foundry.documents.Actor) ? doc.parent : null;
  for ( const hook of ["createItem", "updateItem", "deleteItem", "createActiveEffect", "deleteActiveEffect"] ) Hooks.on(hook, doc => { const a = owner(doc); if ( a ) { if ( doc.type === "class" ) again(a); redraw(a); } });
  for ( const hook of ["createActor", "deleteActor"] ) Hooks.on(hook, actor => redraw(actor));
  // No apprentice is a master of one skill yet.
  Hooks.on("createItem", (item, options, user) => {
    const a = owner(item);
    if ( (user === game.user.id) && (item.type === "feat") && item.system.rules?.has("skillFocus") && masterOf(a) ) ui.notifications.warn(A("noFocus", { name: a.name }));
  });
  // From the list of actors.
  Hooks.on("getActorContextOptions", (app, options) => {
    const heroOf = li => { const a = app.collection?.get?.(li.dataset.entryId); return (a?.type === "character") && !a.pack ? a : null; };
    options.push({ label: A("menu"), icon: "fa-solid fa-user-graduate", visible: li => game.user.isGM && apprenticesOn() && !!heroOf(li), onClick: (event, li) => takeApprentice(heroOf(li)) });
  });
}
