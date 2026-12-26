/**
 * Followers: nonheroic characters a hero's talents bring, who go along, act on the hero's turn and grow with them.
 *
 *     A talent says how many followers it brings, what it gives them and which orders it allows (its fields
 *     "follower" and "orders"). What a follower is like comes from its species and a template, an item of type
 *     "followerTemplate". Nothing here knows any talent or template by name.
 *
 *     A follower is an NPC actor that names its leader. Its levels, base attack bonus, defenses and hit points are
 *     worked out from the leader's (data/actor.mjs); its feats are feat items of its own, put there when it is made and
 *     whenever its leader gains a talent that gives every follower a feat. Whose actions it spends is in leading.mjs.
 *
 * The pure parts touch nothing of Foundry and can be tested on their own.
 */
import { SAGA, creditText } from "./config.mjs";
import { leaderOf, followersOf, levelsOf, ledOf, setLed, tokenOn } from "./leading.mjs";
import { armedInSight } from "./cover.mjs";
import { splitChoice } from "./registry.mjs";
import { relay, onRelay } from "./relay.mjs";
import { pickFrom } from "./picker.mjs";
import { takeAction, turnOf } from "./turn.mjs";

const ID = "saga-edition";
const escape = text => foundry.utils.escapeHTML(String(text ?? ""));
const F = (key, data) => data ? game.i18n.format(`SAGA.Follower.${key}`, data) : game.i18n.localize(`SAGA.Follower.${key}`);
const low = text => String(text ?? "").trim().toLowerCase();
const signed = n => `${n >= 0 ? "+" : "\u2212"}${Math.abs(n)}`;
const say = (actor, text) => { const C = foundry.documents.ChatMessage.implementation; return C.create({ speaker: C.getSpeaker({ actor }), content: `<p>${escape(text)}</p>` }); };

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/** The ways a feat left open in a template can be filled: "A | B" is one of the two. */
export const choicesIn = entry => String(entry).split("|").map(s => s.trim()).filter(Boolean);

/**
 * The places for followers a leader has, each with whoever fills it.
 * @param {{id: string, name: string, gives: number}[]} talents
 * @param {{id: string, talent: string}[]} followers
 * @returns {{talent: string, name: string, follower: string|null}[]}  Followers no talent brings any more come last, with no talent
 */
export function placesFor(talents, followers) {
  const left = [...followers], out = [];
  for ( const t of talents ) for ( let i = 0; i < t.gives; i++ ) {
    const at = left.findIndex(f => f.talent === t.id);
    out.push({ talent: t.id, name: t.name, follower: (at >= 0) ? left.splice(at, 1)[0].id : null });
  }
  return [...out, ...left.map(f => ({ talent: "", name: "", follower: f.id }))];
}

/**
 * What someone made from one template may have of the others, one thing in all: an ability bonus, a defense bonus, a
 * feat, a trained skill or a base attack progression. What they already have is marked.
 * @param {object[]} templates   Each: { id, name, abilities: string[], bonus, defense: string, feats: string[], skills: string[], skillPicks, baseAttack }
 * @param {string} own           The id of their own template
 * @param {{feats: Set<string>, skills: Set<string>}} has   Feats in lower case; skill keys
 */
export function tradesFrom(templates, own, has) {
  const out = [], mine = templates.find(t => t.id === own);
  for ( const t of templates ) {
    if ( t.id === own ) continue;
    const add = (only, value, held = false) => { if ( !out.some(o => (o.only === only) && (o.value === value)) ) out.push({ key: `${t.id}|${only}|${value}`, from: t.id, name: t.name, only, value, held }); };
    for ( const key of t.abilities ) add("ability", key);
    if ( t.defense ) add("defense", t.defense);
    for ( const entry of t.feats ) for ( const feat of choicesIn(entry) ) add("feat", feat, has.feats.has(low(feat)));
    for ( const key of t.skills ) add("skill", key, has.skills.has(key));
    if ( t.skillPicks ) add("skill", "*");
    if ( (t.baseAttack === "full") && (mine?.baseAttack !== "full") ) add("attack", "full");
  }
  return out;
}

/** The feats a leader's talents give a follower in its place now. */
export function featsOwed(talents, { species = "", bab = 0 }) {
  return talents.flatMap(t => ((bab >= (t.allBab ?? 0)) && (!t.allSpecies || (low(t.allSpecies) === low(species)))) ? [...(t.allFeats ?? [])].map(name => ({ name, talent: t.id })) : []);
}

/* -------------------------------------------- */
/*  What there is to choose from                */
/* -------------------------------------------- */

const talentsOf = leader => (leader?.itemTypes?.talent ?? []).filter(t => t.system.follower);
const fieldsOf = t => { const f = t.system.follower; return { id: t.id, name: t.name, gives: f.gives, allFeats: [...f.allFeats], allBab: f.allBab, allSpecies: f.allSpecies }; };

/** Every item of one type there is to choose, from the world and the compendiums, the world's first. */
export async function listOf(type, fields = []) {
  const out = [], seen = new Set();
  const add = e => { if ( (e.type === type) && !seen.has(low(e.name)) ) { seen.add(low(e.name)); out.push(e); } };
  for ( const item of game.items ) add(item);
  for ( const pack of game.packs ) if ( (pack.documentName === "Item") && pack.visible ) for ( const e of await pack.getIndex({ fields: ["type", "img", ...fields] }) ) add(e);
  return out;
}

/** The compendium's (or the world's) item of a name, as data for a new one. */
export async function copyOf(type, name) {
  const list = await listOf(type), found = list.find(e => low(e.name) === low(name));
  return found ? (await fromUuid(found.uuid)).toObject() : null;
}

/** A feat by name, with its choice in brackets made: "Weapon Proficiency (Rifles)", "Skill Training (Stealth)". */
export async function featOf(name, from) {
  const { base, choice } = splitChoice(name);
  const data = await copyOf("feat", name) ?? await copyOf("feat", base);
  if ( !data ) return null;
  const s = data.system, key = Object.keys(SAGA.skills).find(k => low(game.i18n.localize(`SAGA.Skill.${k}`)) === low(choice));
  if ( low(data.name) !== low(name) ) {
    data.name = name;
    if ( (s.rules ?? []).includes("weaponProficiency") ) s.weaponGroup = choice;
    else if ( (s.rules ?? []).includes("skillFocus") && key ) s.chosenSkill = key;
    else if ( s.bonusTrainedSkills && key ) s.grantedSkills = [key];
    else if ( choice ) s.weaponGroup = choice;
  }
  foundry.utils.setProperty(data, `flags.${ID}.followerFeat`, from);
  return data;
}

/** The armor proficiencies, with what each needs first. */
async function armorFeats() {
  return (await listOf("feat", ["system.rules", "system.prerequisites", "sort"])).filter(e => [...(e.system?.rules ?? [])].includes("armorProficiency"))
    .map(e => ({ name: e.name, needs: [...(e.system?.prerequisites ?? [])] })).sort((a, b) => a.needs.length - b.needs.length);
}

/* -------------------------------------------- */
/*  Making one                                  */
/* -------------------------------------------- */

class RecruitWindow extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = { classes: ["saga", "saga-recruit"], tag: "div", window: { icon: "fa-solid fa-user-plus", resizable: true }, position: { width: 860, height: 720 } };

  constructor(leader, talent, replaces = "") {
    super({ id: `saga-recruit-${leader.id}` });
    Object.assign(this, { leader, talent, replaces });
    this.pick = { species: null, variant: "", systems: {}, template: "", ability: "", feats: {}, skill: "", armor: "", trade: "", tradeSkill: "", name: "", img: "icons/svg/mystery-man.svg" };
  }

  get title() { return F("window", { leader: this.leader.name }); }

  /** Read once: the templates, the armor proficiencies, and the species if the talent names it. */
  async #load() {
    if ( this.templates ) return;
    const docs = await Promise.all((await listOf("followerTemplate", ["sort"])).sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0)).map(e => fromUuid(e.uuid)));
    this.docs = new Map(docs.map(d => [d.uuid, d]));
    this.templates = docs.map(d => ({ id: d.uuid, name: d.name, img: d.img, abilities: [...d.system.abilityChoices], bonus: d.system.abilityBonus, feats: [...d.system.feats], skills: [...d.system.grantedSkills], skillPicks: d.system.skillPicks, baseAttack: d.system.baseAttack,
      defense: ["reflex", "fortitude", "will"].find(k => d.system.modifiers.some(m => m.target === `defense.${k}`)) ?? "", defenseBy: d.system.modifiers.find(m => m.target.startsWith("defense."))?.value ?? 0 }));
    this.armors = await armorFeats();
    const named = this.talent.system.follower.species;
    if ( named ) { const data = await copyOf("species", named); if ( data ) this.#takeSpecies(data); }
  }

  #takeSpecies(data) {
    Object.assign(this.pick, { species: data, variant: "", systems: {}, trade: "", tradeSkill: "", ...((data.system.droidDegree > 0) && (this.pick.ability === "con") ? { ability: "" } : {}) });
  }

  get #template() { return this.templates.find(t => t.id === this.pick.template) ?? null; }

  /** The feats it has so far, in lower case, leaving the armor proficiency of the talent and the trade out. */
  #held({ trade = false } = {}) {
    const t = this.#template, f = this.talent.system.follower;
    const names = ["Weapon Proficiency (Simple Weapons)", ...f.feats, ...(t?.feats ?? []).map(e => (choicesIn(e).length > 1) ? (this.pick.feats[e] ?? "") : e).filter(Boolean)];
    if ( this.pick.armor ) names.push(this.pick.armor);
    const tr = trade ? this.#trade() : null;
    if ( tr?.only === "feat" ) names.push(tr.value);
    return names;
  }

  #skills() {
    const t = this.#template, f = this.talent.system.follower;
    const from = [...f.feats].map(n => splitChoice(n).choice).map(c => Object.keys(SAGA.skills).find(k => low(game.i18n.localize(`SAGA.Skill.${k}`)) === low(c))).filter(Boolean);
    return [...f.skills, ...from, ...(t?.skills ?? []), ...(this.pick.skill ? [this.pick.skill] : [])];
  }

  #trades() {
    if ( !this.pick.species?.system.followerTrade || !this.pick.template ) return [];
    return tradesFrom(this.templates, this.pick.template, { feats: new Set(this.#held().map(low)), skills: new Set(this.#skills()) });
  }

  #trade() { return this.#trades().find(o => o.key === this.pick.trade) ?? null; }

  /** The droid systems it is built with that come as a choice: "Walking | Tracked". */
  #systemChoices() { return [...(this.pick.species?.system.droidSystems ?? [])].filter(e => choicesIn(e).length > 1); }

  /** What is still to be decided before it can join. */
  #missing() {
    const p = this.pick, t = this.#template, f = this.talent.system.follower, out = [];
    if ( !p.species ) out.push(F("species"));
    else if ( p.species.system.variants?.length && !p.variant ) out.push(F("variant"));
    if ( !t ) return [...out, F("role")];
    if ( !p.ability && !p.species?.system.setScores ) out.push(F("ability"));
    if ( t.feats.some(e => (choicesIn(e).length > 1) && !p.feats[e]) ) out.push(F("feat"));
    if ( t.skillPicks && !p.skill ) out.push(F("skill"));
    if ( f.armorFeat && !p.armor ) out.push(F("armor"));
    if ( p.species?.system.followerTrade && !this.#trade() ) out.push(F("trade"));
    if ( (this.#trade()?.value === "*") && !p.tradeSkill ) out.push(F("tradeSkill"));
    return out;
  }

  /** The actor as chosen so far. Used for the figures as the choices are made, and to make it in the end. */
  async #data() {
    const p = this.pick, t = this.#template, f = this.talent.system.follower, items = [], sp = p.species?.system;
    const copy = doc => { const o = doc.toObject(); delete o._id; return o; };
    if ( p.species ) {
      const o = foundry.utils.deepClone(p.species); delete o._id;
      Object.assign(o.system, { variant: p.variant, bonusFeats: 0, bonusTrainedSkills: 0 });
      items.push(o);
      for ( const name of sp.naturalWeapons ?? [] ) { const w = await copyOf("weapon", name); if ( w ) { foundry.utils.setProperty(w, `flags.${ID}.fromSpecies`, true); items.push(w); } }
      for ( const entry of sp.droidSystems ?? [] ) {
        const m = /^(.*?)(?:\s*[x\u00d7*]\s*(\d+))?$/.exec(choicesIn(entry).length > 1 ? (p.systems[entry] ?? choicesIn(entry)[0]) : entry.trim());
        const s = m ? await copyOf("droidSystem", m[1]) : null;
        if ( s ) { s.system.quantity = Number(m[2]) || 1; foundry.utils.setProperty(s, `flags.${ID}.fromChassis`, true); items.push(s); }
      }
    }
    if ( t ) {
      const o = copy(this.docs.get(t.id));
      Object.assign(o.system, { ability: p.species?.system.setScores ? "" : p.ability, only: "", grantedSkills: [...t.skills, ...(p.skill ? [p.skill] : [])], skillPicks: 0 });
      items.push(o);
      const tr = this.#trade();
      if ( tr ) {
        const other = copy(this.docs.get(tr.from));
        Object.assign(other.system, { only: tr.only, ability: (tr.only === "ability") ? tr.value : "", grantedSkills: (tr.only === "skill") ? [(tr.value === "*") ? p.tradeSkill : tr.value].filter(Boolean) : [], skillPicks: 0 });
        items.push(other);
      }
    }
    for ( const name of new Set(this.#held({ trade: true })) ) { const feat = await featOf(name, "made"); if ( feat ) items.push(feat); }
    // What its leader's talents give every follower.
    const level = levelsOf(this.leader).heroic;
    const bab = [t, (this.#trade()?.only === "attack") ? { baseAttack: "full" } : null].some(x => x?.baseAttack === "full") ? level : Math.floor((level * 3) / 4);
    for ( const owed of featsOwed(talentsOf(this.leader).map(fieldsOf), { species: p.species?.name, bab }) ) {
      if ( items.some(i => (i.type === "feat") && (low(i.name) === low(owed.name))) ) continue;
      const feat = await featOf(owed.name, owed.talent);
      if ( feat ) items.push(feat);
    }
    for ( const item of items ) item._id = foundry.utils.randomID();
    const big = SAGA.sizes[sp?.size ?? "medium"], wide = { large: 2, huge: 3, gargantuan: 4, colossal: 6 }[sp?.size] ?? 1;
    // A language in common with its leader, where its species gives none. (A beast speaks none at all.)
    const theirs = [...(this.leader.system.tongues?.given ?? []), ...(this.leader.system.tongues?.own ?? [])].map(l => l.name).filter(Boolean), knows = [...(sp?.knows ?? [])];
    const common = (theirs.length && knows.length && !theirs.some(l => knows.some(k => low(k) === low(l)))) ? [theirs.find(l => low(l) === "basic") ?? theirs[0]] : [];
    return { name: p.name.trim() || p.species?.name || F("window", { leader: this.leader.name }), type: "npc", img: p.img,
      prototypeToken: { name: p.name.trim() || p.species?.name || "", actorLink: true, disposition: this.leader.prototypeToken?.disposition ?? 1, displayName: this.leader.prototypeToken?.displayName ?? 0, displayBars: this.leader.prototypeToken?.displayBars ?? 0, width: wide, height: wide, texture: { src: p.img }, sight: { enabled: true } },
      system: { follower: { leader: this.leader.uuid, talent: this.talent.id, released: false }, size: big ? (sp?.size ?? "medium") : "medium", speed: sp?.speed ?? 6, attitude: "helpful", languages: common,
        ...((sp?.droidDegree > 0) ? { noConstitution: true, hasDroidSystems: true, droid: { degree: sp.droidDegree } } : {}),
        ...([...f.skills].length ? { skills: Object.fromEntries([...f.skills].map(key => [key, { trained: true }])) } : {}) },
      items };
  }

  /** The dossier: the actor as it would be, worked out as any actor is. */
  async #dossier(missing) {
    const p = this.pick, t = this.#template, Actor = foundry.documents.Actor.implementation;
    let s = null, feats = [];
    try { const who = new Actor(await this.#data()); s = who.system; feats = who.itemTypes.feat.map(i => i.name); } catch ( err ) { console.error(err); }
    const num = (label, value) => `<div class="fig"><b>${escape(value)}</b><span>${escape(label)}</span></div>`;
    const skills = s ? Object.entries(s.skills).filter(([, k]) => k.trained).map(([key, k]) => `<span><b>${signed(k.total)}</b> ${escape(game.i18n.localize(`SAGA.Skill.${key}`))}</span>`).join("") : "";
    return `<aside class="dossier">
      <div class="face"><button type="button" data-act="image" data-tooltip="${escape(F("image"))}" aria-label="${escape(F("image"))}"><img src="${escape(p.img)}" alt=""></button>
        <div><div class="called"><input type="text" name="name" value="${escape(p.name)}" placeholder="${escape(F("name"))}" aria-label="${escape(F("name"))}" autocomplete="off"><button type="button" data-act="dice" data-tooltip="${escape(F("dice"))}" aria-label="${escape(F("dice"))}"><i class="fa-solid fa-dice" inert></i></button></div>
        <p>${escape([t?.name, p.species?.name, F("level", { level: s?.level ?? 0 })].filter(Boolean).join(" · "))}</p></div></div>
      ${s ? `<div class="figs three">${["reflex", "fortitude", "will"].map(k => num(game.i18n.localize(`SAGA.Npc.short.${k}`), s.defenses[k].total)).join("")}</div>
      <div class="figs three">${num(F("figures.hp"), s.hp.max)}${num(F("figures.threshold"), s.threshold.total)}${num(F("figures.speed"), s.movement.total)}</div>
      <div class="figs three">${num(F("figures.bab"), signed(s.bab))}${num(F("figures.melee"), signed(s.attack.melee))}${num(F("figures.ranged"), signed(s.attack.ranged))}</div>
      <div class="scores">${Object.keys(SAGA.abilities).map(k => `<span class="${s.abilities[k].value > 10 ? "up" : s.abilities[k].value < 10 ? "down" : ""}"><small>${escape(game.i18n.localize(`SAGA.AbilityAbbr.${k}`))}</small>${(k === "con") && s.noConstitution ? "\u2013" : s.abilities[k].value}</span>`).join("")}</div>` : ""}
      ${skills ? `<h4>${escape(F("trained"))}</h4><p class="list">${skills}</p>` : ""}
      ${feats.length ? `<h4>${escape(F("feats"))}</h4><p class="list">${feats.map(n => `<span>${escape(n)}</span>`).join("")}</p>` : ""}
      <div class="form-footer"><button type="button" class="primary" data-act="recruit" ${missing.length ? "disabled" : ""}>${escape(F(this.replaces ? "okReplace" : "ok"))}</button></div>
      ${missing.length ? `<p class="missing">${escape(F("missing", { what: missing.join(", ") }))}</p>` : ""}
    </aside>`;
  }

  /** @override */
  async _renderHTML() {
    await this.#load();
    const p = this.pick, t = this.#template, f = this.talent.system.follower, A = k => game.i18n.localize(SAGA.abilities[k]), K = k => game.i18n.localize(`SAGA.Skill.${k}`), D = k => game.i18n.localize(`SAGA.Defense.${k}`);
    const b = (act, value, label, on, { off = false, tip = "" } = {}) => `<button type="button" data-act="${act}" data-value="${escape(value)}" class="${on ? "on" : ""}" aria-pressed="${!!on}" ${off ? "disabled" : ""} ${tip ? `data-tooltip="${escape(tip)}"` : ""}>${label}</button>`;
    const part = (title, body, extra = "") => `<section class="${extra}"><h3>${escape(title)}</h3>${body}</section>`;
    const row = html => `<div class="row">${html}</div>`;
    const out = [];
    // Who it is.
    const sp = p.species?.system, locked = !!f.species;
    out.push(part(F("species"), `${row(`<button type="button" data-act="species" class="pick ${p.species ? "on" : ""}" ${locked ? "disabled" : ""}><i class="fa-solid ${locked ? "fa-lock" : "fa-magnifying-glass"}" inert></i> ${escape(p.species?.name ?? F("chooseSpecies"))}</button>`)}
      ${sp?.variants?.length ? row(sp.variants.map(v => b("variant", v.label, escape(v.label), p.variant === v.label)).join("")) : ""}
      ${this.#systemChoices().map(e => row(choicesIn(e).map(c => b("system", `${e}=>${c}`, escape(c), (p.systems[e] ?? choicesIn(e)[0]) === c)).join(""))).join("")}`));
    // What it is for: the templates as cards, each with what it brings.
    const gives = x => [F("plus", { n: x.bonus, what: x.abilities.map(A).join(" / ") }), x.defense ? F("plus", { n: x.defenseBy, what: D(x.defense) }) : "", ...x.feats.map(e => choicesIn(e).join(" / ")),
      [...x.skills.map(K), ...(x.skillPicks ? [F("anySkill")] : [])].join(", "), F(`grow.${x.baseAttack}`)].filter(Boolean);
    out.push(part(F("role"), `<div class="roles">${this.templates.map(x => `<button type="button" data-act="template" data-value="${escape(x.id)}" class="role ${x.id === p.template ? "on" : ""}" aria-pressed="${x.id === p.template}"><img src="${escape(x.img)}" alt=""><strong>${escape(x.name)}</strong><ul>${gives(x).map(l => `<li>${escape(l)}</li>`).join("")}</ul></button>`).join("")}</div>`));
    if ( t ) {
      const held = new Set(this.#held({ trade: true }).map(low));
      if ( !sp?.setScores ) out.push(part(F("ability"), row(t.abilities.map(k => b("ability", k, `${escape(A(k))} <small>+${t.bonus}</small>`, p.ability === k, { off: (k === "con") && (sp?.droidDegree > 0) })).join(""))));
      for ( const e of t.feats.filter(x => choicesIn(x).length > 1) ) out.push(part(F("feat"), row(choicesIn(e).map(c => b("feat", `${e}=>${c}`, escape(c), p.feats[e] === c)).join(""))));
      if ( t.skillPicks ) out.push(part(F("skill"), this.#skillSelect("skill", p.skill)));
      if ( f.armorFeat ) {
        const without = new Set([...held].filter(n => n !== low(p.armor)));
        out.push(part(F("armor"), row(this.armors.map(a => { const lacks = a.needs.filter(n => !without.has(low(n)));
          const has = without.has(low(a.name)); return b("armor", a.name, escape(splitChoice(a.name).choice || a.name), p.armor === a.name, { off: has || lacks.length > 0, tip: has ? F("hasSkill") : lacks.length ? F("lacksFeat", { feat: lacks.join(", ") }) : a.name }); }).join(""))));
      }
      const trades = this.#trades();
      if ( trades.length ) {
        const word = o => ({ ability: () => `${escape(A(o.value))} <small>+${this.templates.find(x => x.id === o.from).bonus}</small>`, defense: () => `${escape(D(o.value))} <small>+${this.templates.find(x => x.id === o.from).defenseBy}</small>`, feat: () => escape(o.value),
          skill: () => escape((o.value === "*") ? F("anySkill") : K(o.value)), attack: () => escape(F("grow.full")) })[o.only]();
        const chosen = this.#trade();
        out.push(part(F("trade"), `${this.templates.filter(x => trades.some(o => o.from === x.id)).map(x => `<div class="row from"><span>${escape(x.name)}</span>${trades.filter(o => o.from === x.id).map(o => b("trade", o.key, word(o), p.trade === o.key, { off: o.held })).join("")}</div>`).join("")}
          ${chosen?.value === "*" ? this.#skillSelect("tradeSkill", p.tradeSkill) : ""}`));
      }
    }
    return `<div class="recruiting"><div class="choices">${out.join("")}</div>${await this.#dossier(this.#missing())}</div>`;
  }

  /** A skill of choice: any it is not trained in yet, the Force left out. */
  #skillSelect(name, value) {
    const has = new Set(this.#skills().filter(k => k !== this.pick[name]));
    return `<div class="row"><select name="${name}" aria-label="${escape(F("skill"))}"><option value="">${escape(F("tradeSkill"))}</option>${Object.keys(SAGA.skills).filter(k => k !== "useTheForce").map(k => [k, game.i18n.localize(`SAGA.Skill.${k}`)]).sort((a, b) => a[1].localeCompare(b[1]))
      .map(([k, label]) => `<option value="${k}" ${k === value ? "selected" : ""} ${has.has(k) ? "disabled" : ""}>${escape(label)}</option>`).join("")}</select></div>`;
  }

  /** @override */
  _replaceHTML(result, content) {
    const top = content.querySelector(".choices")?.scrollTop ?? 0, focus = content.contains(document.activeElement) ? { act: document.activeElement.dataset?.act, value: document.activeElement.dataset?.value } : null;
    content.innerHTML = result;
    content.querySelector(".choices").scrollTop = top;
    if ( focus?.act ) [...content.querySelectorAll("[data-act]")].find(el => (el.dataset.act === focus.act) && (el.dataset.value === focus.value))?.focus();
    content.onclick = event => { const button = event.target.closest("[data-act]"); if ( button && !button.disabled ) this.#act(button.dataset.act, button.dataset.value); };
    content.onchange = event => { const el = event.target; if ( el.name in this.pick ) { this.pick[el.name] = el.value; if ( el.name !== "name" ) this.render(); } };
  }

  async #act(act, value) {
    const p = this.pick, pair = v => v.split("=>");
    switch ( act ) {
      case "species": {
        const list = (await listOf("species", ["system.droidDegree", "system.followersOnly"])).filter(e => !(e.system?.droidDegree > 0) || e.system?.followersOnly)
          .filter(e => !e.system?.followersOnly || (e.system?.droidDegree > 0));
        const found = await pickFrom(list.map(e => ({ id: e.uuid, name: e.name, img: e.img })), { title: F("chooseSpecies") });
        if ( found ) this.#takeSpecies((await fromUuid(found.id)).toObject());
        break;
      }
      case "variant": p.variant = value; break;
      case "system": { const [e, c] = pair(value); p.systems[e] = c; break; }
      case "template": if ( value !== p.template ) Object.assign(p, { template: value, ability: "", feats: {}, skill: "", armor: "", trade: "", tradeSkill: "" }); break;
      case "ability": p.ability = value; break;
      case "feat": { const [e, c] = pair(value); p.feats[e] = c; p.armor = ""; p.trade = ""; break; }
      case "armor": p.armor = (p.armor === value) ? "" : value; if ( this.#trade()?.held ) p.trade = ""; break;
      case "trade": p.trade = value; p.tradeSkill = ""; break;
      case "dice": { const { randomNickname } = await import("./workshop.mjs"); p.name = randomNickname(); break; }
      case "image": { const FP = foundry.applications.apps.FilePicker.implementation; new FP({ type: "image", current: p.img, callback: path => { p.img = path; this.render(); } }).render(true); return; }
      case "recruit": return this.#recruit();
    }
    this.render();
  }

  async #recruit() {
    if ( this.#missing().length || this.busy ) return;
    this.busy = true;
    const data = await this.#data();
    if ( await relay("recruitFollower", { leader: this.leader.uuid, data, replaces: this.replaces }) ) await this.close();
    this.busy = false;
  }
}

/** Open the window a follower is made in. */
export async function recruit(leader, talentId, replaces = "") {
  const talent = leader.items.get(talentId);
  if ( !talent?.system.follower?.gives ) return;
  // Some talents stop at a number of followers, wherever those came from.
  const most = talent.system.follower.most, have = followersOf(leader).filter(a => (a.id !== replaces) && !a.statuses.has("dead")).length;
  if ( most && (have >= most) ) return ui.notifications.warn(F("full", { talent: talent.name, most }));
  return new RecruitWindow(leader, talent, replaces).render({ force: true });
}

/** A follower joins: its actor is made, owned by whoever owns the leader. Run by the GM's client. */
async function onRecruit({ leader: uuid, data, replaces }) {
  const leader = await fromUuid(uuid);
  if ( !leader || !data ) return;
  const gone = game.actors.get(replaces);
  if ( gone && (leaderOf(gone) === leader) ) await gone.update(letGo(gone));
  // It starts with the credits of its leader's first heroic class.
  const first = leader.items.get((leader.system._source.progression ?? []).find(row => leader.items.get(row.classId)?.system.nonheroic === false)?.classId) ?? leader.itemTypes.class.find(c => !c.system.nonheroic);
  let credits = 0;
  if ( first?.system.startingCredits ) try { credits = (await new foundry.dice.Roll(first.system.startingCredits).evaluate()).total; } catch { credits = 0; }
  data.system.credits = credits;
  const actor = await foundry.documents.Actor.implementation.create({ ...data, folder: leader.folder?.id ?? null, ownership: leader.toObject().ownership }, { keepEmbeddedIds: true });
  if ( !actor ) return;
  await actor.update({ "system.hp.value": actor.system.hp.max, [`flags.${ID}.grown`]: { level: actor.system.heroicLevel, max: actor.system.hp.max } });
  await say(leader, `${F("joined", { name: actor.name, leader: leader.name })}${credits ? ` ${F("credits", { name: actor.name, credits: creditText(credits.toLocaleString("en-US")) })}` : ""}`);
}

/* -------------------------------------------- */
/*  Keeping step with the leader                */
/* -------------------------------------------- */

const waiting = new Map();

/** The leader changed: followers' feats and hit points follow. Done once for a burst of changes, by whoever made them. */
function syncSoon(leader) {
  clearTimeout(waiting.get(leader.uuid));
  waiting.set(leader.uuid, setTimeout(() => { waiting.delete(leader.uuid); sync(leader); }, 250));
}

async function sync(leader) {
  const talents = talentsOf(leader).map(fieldsOf);
  for ( const actor of followersOf(leader) ) {
    if ( !actor.isOwner ) continue;
    actor.reset();
    const owed = featsOwed(talents, { species: actor.system.speciesName, bab: actor.system.bab });
    const feats = actor.itemTypes.feat, mark = i => i.getFlag(ID, "followerFeat");
    const gone = feats.filter(i => mark(i) && (mark(i) !== "made") && !owed.some(o => low(o.name) === low(i.name))).map(i => i.id);
    if ( gone.length ) await actor.deleteEmbeddedDocuments("Item", gone);
    const fresh = [];
    for ( const o of owed ) if ( !feats.some(i => low(i.name) === low(o.name)) && !fresh.some(d => low(d.name) === low(o.name)) ) { const d = await featOf(o.name, o.talent); if ( d ) fresh.push(d); }
    if ( fresh.length ) await actor.createEmbeddedDocuments("Item", fresh);
    // Hit points it gains are gained whole, wounds and all.
    const max = actor.system.hp.max, level = actor.system.heroicLevel, was = actor.getFlag(ID, "grown");
    if ( !was || (was.max !== max) || (was.level !== level) ) {
      const more = (was && !actor.statuses.has("dead") && (actor.system.hp.value > 0)) ? max - was.max : 0;
      await actor.update({ [`flags.${ID}.grown`]: { level, max }, ...(more ? { "system.hp.value": Math.clamp(actor.system.hp.value + more, 1, max) } : {}) });
    }
  }
}

/** Everyone sees a follower's new numbers when its leader's change, and the leader's sheet shows its followers as they are. */
function redraw(actor) {
  for ( const a of followersOf(actor) ) { a.reset(); if ( a.sheet?.rendered ) a.sheet.render(); }
  const leader = leaderOf(actor);
  if ( leader?.sheet?.rendered ) leader.sheet.render();
}

/* -------------------------------------------- */
/*  On the sheet                                */
/* -------------------------------------------- */

const fit = a => !a.system.helpless && !a.statuses.has("dead");
const armsOf = (actor, ranged = false) => (actor.itemTypes.weapon ?? []).filter(w => ((w.system.carry === "held") || w.system.natural) && (!ranged || w.system.ranged));

/** What the Followers tab shows. Null: this character has none, and nothing that brings any. */
export function followersContext(leader, weaponNumbers) {
  const talents = talentsOf(leader), mine = followersOf(leader);
  const bringing = talents.filter(t => t.system.follower.gives > 0);
  if ( !bringing.length && !mine.length ) return null;
  const scene = globalThis.canvas?.scene, entry = turnOf(leader), led = entry ? ledOf(entry, leader) : null;
  const places = placesFor(bringing.map(fieldsOf), mine.map(a => ({ id: a.id, talent: a.system.follower.talent })));
  const card = (a, place) => {
    const s = a.system, dead = a.statuses.has("dead"), defending = a.effects.find(e => e.active && e.flags?.[ID]?.defending), token = tokenOn(a, scene);
    const state = dead ? "dead" : s.helpless ? "down" : led?.acted[a.id] ? "acted" : defending ? "defends" : entry ? "ready" : "";
    return { id: a.id, name: a.name, img: a.img, dead, down: !dead && s.helpless, canAct: !dead && !s.helpless, state, stateLabel: state ? F(state) : "",
      line: [(a.itemTypes.followerTemplate ?? []).find(t => !t.system.only)?.name, s.speciesName].filter(Boolean).join(" · "),
      hp: s.hp.value, hpMax: s.hp.max, pct: s.hp.max ? Math.clamp(Math.round((s.hp.value / s.hp.max) * 100), 0, 100) : 0, step: s.condition, penalty: (s.conditionPenalty < 0) ? `${signed(s.conditionPenalty)}` : "",
      figures: [...["reflex", "fortitude", "will"].map(k => ({ label: `SAGA.Npc.short.${k}`, value: s.defenses[k].total })), { label: "SAGA.Npc.threshold", value: s.threshold.total }, { label: "SAGA.Speed", value: s.movement.total }],
      weapons: armsOf(a).map(w => { const n = weaponNumbers(a, w); return { id: w.id, name: w.name, attack: signed(n.attack), damage: `${w.system.damage} ${n.damage ? signed(n.damage) : ""}`.trim() }; }),
      prone: a.statuses.has("prone"), hurt: s.condition > 0, darkSide: s.darkSide, darkLabel: F("darkSide", { score: s.darkSide }), talent: place.talent, stray: !place.talent,
      canPlace: !token && !dead && !!leader.getActiveTokens(false, true).length && (game.user.isGM || !!game.users.activeGM) };
  };
  const rows = places.map(place => place.follower ? card(mine.find(a => a.id === place.follower), place) : { vacant: true, talent: place.talent, name: place.name });
  const living = mine.filter(fit);
  const orders = talents.flatMap(t => (t.system.orders ?? []).map((o, index) => ({ id: t.id, index, label: o.label || t.name, action: o.action, tip: t.name,
    off: !living.length || (o.ranged && !living.some(a => armsOf(a, true).length)) || (t.system.limit && t.system.used && !chainOf(leader, t)) })));
  return { count: F("of", { n: mine.filter(a => !a.statuses.has("dead")).length, total: Math.max(places.length, mine.length) }), rows, orders, any: living.length > 0, turn: !!entry };
}

/** Something on the Followers tab was pressed. */
export async function followerAct(leader, data, event) {
  const actor = game.actors.get(data.follower), R = () => import("./rolls.mjs");
  switch ( data.do ) {
    case "recruit": return recruit(leader, data.talent, data.follower ?? "");
    case "open": return actor?.sheet.render({ force: true });
    case "attack": return (await R()).rollWeaponAttack(actor, actor.items.get(data.weapon), { fast: event?.shiftKey });
    case "damage": return (await R()).rollWeaponDamage(actor, actor.items.get(data.weapon));
    case "prone": return (await import("./conditions.mjs")).toggleProne(actor);
    case "recover": return (await import("./recovery.mjs")).recover(actor);
    case "defend": case "total": {
      if ( !(await takeAction(actor, "standard", { what: F((data.do === "total") ? "totalDefense" : "defend") })) ) return;
      return (await import("./effects.mjs")).fightDefensively(actor, { total: data.do === "total" });
    }
    case "run": return haveThemRun(leader);
    case "order": return giveOrder(leader, leader.items.get(data.talent), Number(data.index), event);
    case "place": return relay("placeFollower", { leader: leader.uuid, follower: actor.uuid, scene: canvas.scene?.id });
    case "dark": return darkDeed(leader, actor);
    case "release": {
      const sure = await foundry.applications.api.DialogV2.confirm({ window: { title: F("release") }, content: `<p>${escape(F("releaseAsk", { name: actor.name }))}</p>`, rejectClose: false });
      return sure ? actor.update(letGo(actor)) : null;
    }
  }
}

/** One of several, as chips in a small window. A single one is taken without asking. */
async function choose(title, options, ask = "whom") {
  if ( options.length < 2 ) return options[0]?.id ?? null;
  return foundry.applications.api.DialogV2.wait({ window: { title, icon: "fa-solid fa-people-group" }, position: { width: 360 }, rejectClose: false, content: `<p>${escape(F(ask))}</p>`,
    buttons: options.map(o => ({ action: o.id, label: o.name, callback: () => o.id })) });
}

/* -------------------------------------------- */
/*  Orders                                      */
/* -------------------------------------------- */

const chainOf = (leader, talent) => leader.effects.find(e => e.active && (e.flags?.[ID]?.chain?.item === talent.id)) ?? null;

/** Keep something about a follower's turn in the ledger of the leader's. Out of a fight there is none. */
async function note(leader, change) {
  const entry = turnOf(leader);
  if ( entry?.isOwner ) await setLed(entry, leader, change(ledOf(entry, leader)));
}

/** A bonus or penalty on the very next attack, and gone with it. */
async function forNextAttack(actor, name, amount) {
  if ( !amount ) return null;
  const { applyRuleEffect } = await import("./effects.mjs");
  const [effect] = await applyRuleEffect(actor, { name, modifiers: [{ target: "attack.all", value: amount, formula: "", type: "", condition: "", group: "", useSkill: "" }], duration: "round" }) ?? [];
  await effect?.setFlag(ID, "endsOn", "attack");
  return effect;
}

/** An attack somebody was given: which weapon, then the attack itself, which takes no action of its own. */
async function grantedAttack(actor, label, o, event) {
  const arms = armsOf(actor, o.ranged);
  if ( !arms.length ) { ui.notifications.warn(F("noWeapon", { name: actor.name })); return null; }
  const weapon = actor.items.get(await choose(`${actor.name}: ${label}`, arms.map(w => ({ id: w.id, name: w.name })), "withWhat"));
  if ( !weapon ) return null;
  const effect = await forNextAttack(actor, label, o.attack);
  const { rollWeaponAttack } = await import("./rolls.mjs");
  const rolled = await rollWeaponAttack(actor, weapon, { fast: event?.shiftKey, granted: { tags: [] } });
  if ( !rolled && effect && actor.effects.has(effect.id) ) await effect.delete();
  return rolled;
}

/** One of the orders a talent allows: its action is taken, and whoever it is for does it. */
export async function giveOrder(leader, talent, index, event) {
  const o = talent?.system.orders?.[index];
  if ( !o ) return;
  const label = o.label || talent.name, chain = chainOf(leader, talent);
  if ( talent.system.limit && talent.system.used && !chain ) return ui.notifications.warn(F("spent", { order: label }));
  let able = followersOf(leader).filter(a => fit(a) && !(chain?.flags[ID].chain.by ?? []).includes(a.id));
  if ( o.does === "attack" ) able = able.filter(a => armsOf(a, o.ranged).length);
  if ( !able.length ) return ui.notifications.warn(F(o.ranged ? "noRanged" : "noOne"));
  const who = (o.who === "all") ? able : able.filter(a => a.id === null);
  if ( o.who !== "all" ) { const id = await choose(label, able.map(a => ({ id: a.id, name: a.name }))); if ( !id ) return; who.push(able.find(a => a.id === id)); }
  if ( !chain ) {
    if ( !(await takeAction(leader, o.action, { what: label })) ) return;
    const { spendItemUse } = await import("./effects.mjs");
    await spendItemUse(talent);
  }
  if ( o.chain ) {
    const by = [...(chain?.flags[ID].chain.by ?? []), ...who.map(a => a.id)];
    if ( chain ) await chain.setFlag(ID, "chain", { item: talent.id, by });
    else { const { applyRuleEffect } = await import("./effects.mjs"); const [made] = await applyRuleEffect(leader, { name: label, duration: "round" }) ?? []; await made?.setFlag(ID, "chain", { item: talent.id, by }); }
  }
  await say(leader, F("given", { leader: leader.name, order: label }));
  if ( o.leaderToo && (o.does === "attack") ) await grantedAttack(leader, label, o, event);
  for ( const a of who ) {
    if ( (o.does === "move") || o.moves ) {
      const squares = Math.max(0, a.system.movement.total + o.squares);
      await note(leader, led => ({ ...led, free: { ...led.free, [a.id]: (led.free[a.id] ?? 0) + squares } }));
      await say(a, F("moveUpTo", { name: a.name, squares }));
    }
    if ( o.does === "attack" ) { if ( o.action === "standard" || o.action === "fullRound" ) await note(leader, led => ({ ...led, acted: { ...led.acted, [a.id]: true } })); await grantedAttack(a, label, o, event); }
    if ( (o.does === "check") && o.skill ) { const { rollCheck } = await import("./rolls.mjs"); await rollCheck(a, { mod: a.system.skills[o.skill].total, flavor: game.i18n.localize(`SAGA.Skill.${o.skill}`), targets: [`skill.${o.skill}`, "skill.all"], choices: { mode: "roll" } }); }
  }
}

/** A full-round action: the followers run, and so may their leader. */
async function haveThemRun(leader) {
  if ( !(await takeAction(leader, "fullRound", { what: F("run"), deed: "run" })) ) return;
  const heavy = leader.system.movement.run / Math.max(1, leader.system.movement.total);
  await note(leader, led => ({ ...led, did: { ...led.did, walk: (led.did.walk ?? 0) + Math.round(heavy) },
    free: { ...led.free, ...Object.fromEntries(followersOf(leader).filter(fit).map(a => [a.id, (led.free[a.id] ?? 0) + a.system.movement.run])) } }));
  return say(leader, F("ran", { leader: leader.name }));
}

/** Ordered to do wrong, a follower is no more to blame than whoever gave the order. Far enough gone, it is its own master. */
async function darkDeed(leader, actor) {
  const score = actor.system.darkSide + 1;
  await leader.update({ "system.darkSide": leader.system.darkSide + 1 });
  await actor.update({ "system.darkSide": score });
  await say(leader, F("darkDid", { leader: leader.name, name: actor.name }));
  if ( score >= actor.system.abilities.wis.value ) await relay("followerFell", { follower: actor.uuid });
}

/* -------------------------------------------- */

/** What parting with a follower changes. It keeps the level it has come to, and is its own from then on. */
const letGo = actor => ({ "system.follower.released": true, "system.level": actor.system.level });

/**
 * The way straight from one square towards another, a square at a time and no farther than so many squares (a diagonal step past the
 * first counting as two): offsets in squares from where the mover stands.
 */
export function wayToward(from, to, squares) {
  const dx = to.x - from.x, dy = to.y - from.y, most = Math.max(Math.abs(dx), Math.abs(dy)), out = [];
  for ( let i = 1; i <= Math.round(most); i++ ) {
    const p = { x: Math.round((dx / most) * i) || 0, y: Math.round((dy / most) * i) || 0 }, a = Math.abs(p.x), d = Math.abs(p.y);
    if ( ((Math.max(a, d) <= 1) ? Math.max(a, d) : a + d) > squares ) break;
    out.push(p);
  }
  return out;
}

/**
 * One of a leader's followers moves straight at a creature, no farther than its speed (Diversion Attack): which follower is picked when
 * there are several, and how far by a click on the map. It stops before a wall, an enemy in the way and the creature itself, and does
 * not end in anybody's square.
 */
export async function moveFollowerAt(leader, target, why) {
  const aim = target?.token ?? target?.getActiveTokens?.(false, true)[0] ?? null, scene = aim?.parent;
  if ( !aim || (scene !== globalThis.canvas?.scene) ) return null;
  const mine = followersOf(leader).filter(a => !a.system.helpless && !a.statuses?.has("dead")).map(a => ({ actor: a, token: tokenOn(a, scene) })).filter(x => x.token);
  if ( !mine.length ) return void ui.notifications.warn(F("noneOnMap", { name: leader.name }));
  const picked = (mine.length === 1) ? mine[0].actor : await pickFrom(mine.map(x => ({ id: x.actor.id, name: x.actor.name, img: x.actor.img, words: "" })), { title: why });
  const got = picked ? mine.find(x => x.actor.id === picked.id) : null;
  if ( !got ) return null;
  const doc = got.token, g = scene.grid.size, w = doc.width * g, h = doc.height * g, speed = got.actor.system.movement?.total ?? got.actor.system.speed ?? 6;
  const mid = t => ({ x: t.x + ((t.width * g) / 2), y: t.y + ((t.height * g) / 2) }), over = (x, y, t) => (x < t.x + (t.width * g)) && (t.x < x + w) && (y < t.y + (t.height * g)) && (t.y < y + h);
  const test = globalThis.CONFIG?.Canvas?.polygonBackends?.move, others = scene.tokens.filter(t => (t !== doc) && t.actor && !t.hidden), stops = [];
  let last = { x: 0, y: 0 };
  for ( const step of wayToward({ x: mid(doc).x / g, y: mid(doc).y / g }, { x: mid(aim).x / g, y: mid(aim).y / g }, speed) ) {
    const x = doc.x + (step.x * g), y = doc.y + (step.y * g), a = { x: mid(doc).x + (last.x * g), y: mid(doc).y + (last.y * g), elevation: doc.elevation ?? 0 }, b = { x: mid(doc).x + (step.x * g), y: mid(doc).y + (step.y * g), elevation: doc.elevation ?? 0 };
    let walled = false;
    try { walled = !!test?.testCollision(a, b, { type: "move", mode: "any" }); } catch { walled = false; }
    if ( walled || over(x, y, aim) || others.some(t => (t.disposition !== doc.disposition) && over(x, y, t)) ) break;
    if ( !others.some(t => over(x, y, t)) ) stops.push({ x, y, n: Math.max(Math.abs(step.x), Math.abs(step.y)) <= 1 ? Math.max(Math.abs(step.x), Math.abs(step.y)) : Math.abs(step.x) + Math.abs(step.y) });
    last = step;
  }
  if ( !stops.length ) return void ui.notifications.warn(F("noWayToward", { name: doc.name, target: aim.name }));
  // (How far along that way: the click nearest to one of its squares.)
  const { pickPlace } = await import("./triggers.mjs"), at = (stops.length === 1) ? stops[0] : await pickPlace(doc, Infinity, why);
  if ( !at ) return null;
  const to = stops.reduce((best, s) => (Math.hypot(s.x - at.x, s.y - at.y) < Math.hypot(best.x - at.x, best.y - at.y)) ? s : best);
  if ( doc.isOwner ) await doc.update({ x: to.x, y: to.y }); else await relay("pushToken", { uuid: doc.uuid, x: to.x, y: to.y });
  await say(got.actor, F("movesToward", { name: doc.name, n: to.n, target: aim.name, why }));
  return to;
}

/** The nearest free square beside a token, for someone this wide. */
export function besideOf(token, taken, grid, wide = 1) {
  const step = grid, clash = (x, y) => taken.some(t => (x < t.x + t.w) && (t.x < x + (wide * grid)) && (y < t.y + t.h) && (t.y < y + (wide * grid)));
  for ( let ring = 1; ring <= 4; ring++ ) for ( let dy = -ring; dy <= ring; dy++ ) for ( let dx = -ring; dx <= ring; dx++ ) {
    if ( Math.max(Math.abs(dx), Math.abs(dy)) !== ring ) continue;
    const x = token.x + (dx * step), y = token.y + (dy * step);
    if ( (x >= 0) && (y >= 0) && !clash(x, y) ) return { x, y };
  }
  return null;
}

async function onPlace({ leader: lead, follower, scene }) {
  const leader = await fromUuid(lead), actor = await fromUuid(follower), where = game.scenes.get(scene), by = tokenOn(leader, where);
  if ( !by || !actor || tokenOn(actor, where) ) return;
  const grid = where.grid.size, at = besideOf(by, where.tokens.map(t => ({ x: t.x, y: t.y, w: t.width * grid, h: t.height * grid })), grid, actor.prototypeToken.width);
  if ( !at ) return ui.notifications.warn(F("noRoom", { leader: leader.name }));
  const token = await actor.getTokenDocument({ ...at, elevation: by.elevation ?? 0, ...(by.level ? { level: by.level } : {}) }, { parent: where });
  await where.createEmbeddedDocuments("Token", [token.toObject()]);
}

async function onFell({ follower }) {
  const actor = await fromUuid(follower), leader = leaderOf(actor);
  if ( !actor || !leader ) return;
  await say(leader, F("fell", { name: actor.name, leader: leader.name }));
  await actor.update({ ...letGo(actor), ownership: { default: 0, ...Object.fromEntries(Object.keys(actor.ownership).filter(id => (id !== "default") && !game.users.get(id)?.isGM).map(id => [id, 0])) } });
}

/** Called once, at init. */
export function registerFollowers() {
  onRelay("recruitFollower", onRecruit);
  onRelay("placeFollower", onPlace);
  onRelay("followerFell", onFell);
  const owner = doc => (doc?.parent instanceof foundry.documents.Actor) ? doc.parent : null;
  for ( const hook of ["createItem", "updateItem", "deleteItem"] ) Hooks.on(hook, (item, ...rest) => {
    const actor = owner(item), user = rest.at(-1);
    if ( !actor ) return;
    redraw(actor);
    if ( ["talent", "class"].includes(item.type) && (user === game.user.id) && followersOf(actor).length ) syncSoon(actor);
  });
  Hooks.on("updateActor", (actor, changes, options, user) => {
    redraw(actor);
    if ( (user === game.user.id) && (changes.system?.progression || (changes.system?.level !== undefined)) && followersOf(actor).length ) syncSoon(actor);
  });
  for ( const hook of ["createActor", "deleteActor"] ) Hooks.on(hook, actor => { const uuid = actor.system?.follower?.leader; if ( uuid ) { const leader = fromUuidSync(uuid); if ( leader?.sheet?.rendered ) leader.sheet.render(); } });
  for ( const hook of ["createActiveEffect", "deleteActiveEffect"] ) Hooks.on(hook, effect => { const a = owner(effect), leader = a ? leaderOf(a) : null; if ( leader?.sheet?.rendered ) leader.sheet.render(); });
  // A follower released is drawn off its leader's sheet too.
  Hooks.on("updateActor", (actor, changes) => { if ( changes.system?.follower && actor.system.follower?.leader ) { const leader = fromUuidSync(actor.system.follower.leader); if ( leader?.sheet?.rendered ) leader.sheet.render(); } });
}
