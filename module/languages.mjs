/**
 * Languages: what a creature speaks and what it only understands.
 *
 *   - A character speaks, reads and writes the languages of its species and its background, and one of its choosing for each point
 *     of Intelligence bonus (more with whatever adds to "languages": the Linguist feat). Everybody understands Basic, even one who
 *     cannot speak it.
 *   - Some species cannot speak a language (it is among the species' `understands`), or any but their own (`speaksOnlyOwn`): they
 *     understand it all the same. A language chosen for a character can be marked as understood only.
 *   - A droid speaks and processes Binary, and understands one language its designer chose (one more to choose). It speaks a
 *     language other than Binary only with a system that gives it speech (a vocabulator: the system's `speech`). A translator unit
 *     (`translatorDc`) lets it make an Intelligence check, the first time it meets a language, to understand and convey it.
 *   - A language can be had for a while from an effect (`lendsLanguage`: taken from another's mind for a day).
 *
 * The pure parts touch nothing of Foundry and can be tested on their own.
 */
const ID = "saga-edition";
const low = name => String(name ?? "").trim().toLowerCase();
const BASIC = "Basic", BINARY = "Binary";

/* -------------------------------------------- */
/*  Pure parts                                  */
/* -------------------------------------------- */

/**
 * The languages of a creature.
 * @param {object} o
 * @param {{name: string, knows: string[], understands: string[], speaksOnlyOwn: boolean}[]} o.species
 * @param {{name: string, language: string}[]} o.backgrounds
 * @param {string[]} o.own        Those chosen for it, in the order kept
 * @param {string[]} o.heard      Of those, the ones it understands and cannot speak
 * @param {{name: string, from: string}[]} o.lent   Had for a while from an effect
 * @param {{name: string, ok: boolean}[]} o.met     What a translator unit has met: understood or not
 * @param {number} o.allowed      How many it may choose
 * @param {boolean} o.droid       A droid: Binary, and no speech but Binary without a system that gives it
 * @param {boolean} o.speech      A droid's system that lets it speak
 * @returns {{given: object[], own: object[], allowed: number, chosen: number, over: boolean, speaks: string[], understands: string[]}}
 */
export function tonguesOf({ species = [], backgrounds = [], own = [], heard = [], lent = [], met = [], allowed = 0, droid = false, speech = false } = {}) {
  const onlyOwn = species.some(s => s.speaksOnlyOwn), native = new Set(species.flatMap(s => [...(s.knows ?? [])]).map(low));
  const mute = name => (droid && !speech && (low(name) !== low(BINARY))) || (onlyOwn && !native.has(low(name)));
  const given = [], seen = new Set();
  const add = (name, from, speaks, more = {}) => { const key = low(name); if ( !key || seen.has(key) ) return; seen.add(key); given.push({ name: String(name).trim(), from, speaks: speaks && !mute(name), ...more }); };
  if ( droid ) add(BINARY, "droid", true);
  for ( const s of species ) for ( const name of (s.knows ?? []) ) add(name, s.name, true);
  for ( const s of species ) for ( const name of (s.understands ?? []) ) add(name, s.name, false);
  for ( const b of backgrounds ) if ( b.language ) add(b.language, b.name, true);
  for ( const l of lent ) add(l.name, l.from, true, { lent: true });
  for ( const m of met ) if ( m.ok ) add(m.name, "translator", true, { met: true });
  const marked = new Set(heard.map(low));
  const mine = own.map((name, index) => ({ name, index, cannot: !!low(name) && mute(name), speaks: !!low(name) && !mute(name) && !marked.has(low(name)), twice: !!low(name) && seen.has(low(name)) }));
  // Everybody understands Basic, even one who cannot speak it. (A droid understands what its designer chose: one of its own.)
  if ( !droid && !seen.has(low(BASIC)) && !mine.some(l => low(l.name) === low(BASIC)) ) add(BASIC, "everyone", false);
  const chosen = mine.filter(l => low(l.name)).length, all = [...given, ...mine.filter(l => low(l.name))];
  return { given, own: mine, allowed, chosen, over: chosen > allowed,
    speaks: [...new Set(all.filter(l => l.speaks).map(l => low(l.name)))], understands: [...new Set(all.map(l => low(l.name)))] };
}

/** How many languages a creature may choose: its Intelligence bonus, what adds to it, and for a droid the one its designer chose. */
export function languagesAllowed({ intMod = 0, more = 0, background = 0, follower = false, droid = false } = {}) {
  return (follower ? 1 : 0) + Math.max(0, intMod) + Math.max(0, more) + Math.max(0, background) + (droid ? 1 : 0);
}

/** Whether one more language may be chosen. */
export const mayChoose = tongues => (tongues?.chosen ?? 0) < (tongues?.allowed ?? 0);

/** A language one of them speaks and the other understands: they can talk, one way at least. "" when there is none. */
export function commonTongue(speaker, listener) {
  const hears = new Set(listener?.understands ?? []);
  return (speaker?.speaks ?? []).find(name => hears.has(name)) ?? "";
}

/**
 * What keeps one creature from being heard and understood by another: "mute" (the speaker is silenced), "deaf" (the listener), "apart" (not in
 * the same place, and no comlink link between them), "tongue" (no language one speaks and the other understands). "" when nothing does.
 * A speaker with no language on record is not held against them.
 * @param {{tongues: object, mute: boolean}} speaker
 * @param {{tongues: object, deaf: boolean}} listener
 */
export function unheard(speaker, listener, { together = true, linked = false } = {}) {
  if ( speaker?.mute ) return "mute";
  if ( listener?.deaf ) return "deaf";
  if ( !together && !linked ) return "apart";
  return (speaker?.tongues?.speaks?.length && !commonTongue(speaker.tongues, listener?.tongues)) ? "tongue" : "";
}

/** The languages one creature has that another does not understand: what can be taken from its mind, or met by a translator. */
export function unknownTo(theirs, mine) {
  const have = new Set(mine?.understands ?? []);
  return [...new Set((theirs?.understands ?? []))].filter(name => !have.has(name));
}

/* -------------------------------------------- */

const L = (key, data) => data ? game.i18n.format(`SAGA.Language.${key}`, data) : game.i18n.localize(`SAGA.Language.${key}`);
const title = name => String(name).replace(/(^|[\s-])\S/g, c => c.toUpperCase());

/** Every language there is to choose: the common ones, those the species in the compendium and the world know, and those anyone in the world has. */
export async function everyLanguage() {
  const names = new Map(), add = name => { const key = low(name); if ( key && !/[()]/.test(key) && !names.has(key) ) names.set(key, String(name).trim()); };
  for ( const name of (CONFIG.SAGA?.commonLanguages ?? []) ) add(name);
  const pack = game.packs.get(`${ID}.species`);
  for ( const e of (pack ? await pack.getIndex({ fields: ["system.knows", "system.understands"] }) : []) ) for ( const name of [...(e.system?.knows ?? []), ...(e.system?.understands ?? [])] ) add(name);
  for ( const item of game.items ) if ( item.type === "species" ) for ( const name of [...(item.system.knows ?? []), ...(item.system.understands ?? [])] ) add(name);
  for ( const actor of game.actors ) for ( const name of (actor.system.languages ?? []) ) add(name);
  return [...names.values()].sort((a, b) => a.localeCompare(b));
}

/** Choose a language by search. `skip`: names not offered. Null: none chosen. */
export async function pickLanguage(heading, skip = []) {
  const gone = new Set(skip.map(low)), { pickFrom } = await import("./picker.mjs");
  const list = (await everyLanguage()).filter(name => !gone.has(low(name))).map(name => ({ id: name, name, img: "icons/svg/sound.svg", words: "" }));
  return (await pickFrom(list, { title: heading }))?.name ?? null;
}

/**
 * One more language for a character, chosen by search. More than its Intelligence and feats allow: a player is refused, the GM is
 * told and may go on.
 */
export async function addLanguage(actor) {
  if ( !actor?.isOwner ) return null;
  const t = actor.system.tongues ?? {};
  if ( !mayChoose(t) ) {
    ui.notifications.warn(L("tooMany", { name: actor.name, allowed: t.allowed ?? 0, chosen: t.chosen ?? 0 }));
    if ( !game.user.isGM ) return null;
  }
  const name = await pickLanguage(L("choose", { name: actor.name }), t.understands ?? []);
  if ( !name ) return null;
  await actor.update({ "system.languages": [...(actor._source.system.languages ?? []).filter(n => low(n)), name] });
  return name;
}

/** A chosen language is spoken, or only understood: turned over. */
export async function toggleHeard(actor, index) {
  const name = actor?._source.system.languages?.[index];
  if ( !actor?.isOwner || !low(name) ) return;
  const had = [...(actor._source.system.languagesHeard ?? [])], on = had.some(n => low(n) === low(name));
  return actor.update({ "system.languagesHeard": on ? had.filter(n => low(n) !== low(name)) : [...had, name] });
}

/** Take a chosen language off again, and its mark with it. */
export async function removeLanguage(actor, index) {
  const list = [...(actor._source.system.languages ?? [])], [gone] = list.splice(index, 1);
  return actor.update({ "system.languages": list, "system.languagesHeard": (actor._source.system.languagesHeard ?? []).filter(n => low(n) !== low(gone)) });
}

/** The translator unit a droid carries: the best one (the lowest DC). Null: none. */
export const translatorOf = actor => (actor?.itemTypes?.droidSystem ?? []).filter(i => (i.system.translatorDc ?? 0) > 0).sort((a, b) => a.system.translatorDc - b.system.translatorDc)[0] ?? null;

/**
 * A droid's translator unit meets a language for the first time: an Intelligence check against the unit's DC. Made, the droid
 * understands and conveys that language from then on; failed, the unit does not know it (met once: it is not rolled again).
 */
export async function translate(actor) {
  const unit = translatorOf(actor);
  if ( !actor?.isOwner || !unit ) return null;
  const met = actor.getFlag(ID, "translated") ?? {}, t = actor.system.tongues ?? {};
  const name = await pickLanguage(L("meets", { name: actor.name }), [...(t.understands ?? []), ...Object.keys(met)]);
  if ( !name ) return null;
  const { rollCheck } = await import("./rolls.mjs"), dc = unit.system.translatorDc;
  const message = await rollCheck(actor, { mod: actor.system.abilities?.int?.mod ?? 0, flavor: L("translateRoll", { unit: unit.name, language: name }), targets: ["ability.int"], choices: { tags: ["translator unit"], notes: [L("translateDc", { dc })] } });
  const total = message?.rolls?.[0]?.total;
  if ( total === undefined ) return null;
  const ok = total >= dc;
  await actor.setFlag(ID, "translated", { ...met, [low(name)]: { name, ok } });
  if ( message?.canUserModify?.(game.user, "update") ) await message.update({ [`flags.${ID}.roll.card.outcome`]: [...(message.flags?.[ID]?.roll?.card?.outcome ?? []), L(ok ? "translated" : "notTranslated", { name: actor.name, language: name, dc })] });
  return ok;
}

/** What a translator unit met is forgotten (the GM's, or its owner's, to put right). */
export async function forgetTranslated(actor, name) {
  const met = { ...(actor.getFlag(ID, "translated") ?? {}) };
  delete met[low(name)];
  await actor.unsetFlag(ID, "translated");
  if ( Object.keys(met).length ) await actor.setFlag(ID, "translated", met);
}

/**
 * A language taken from another's mind (an effect with `lendsLanguage`): one the other understands and its taker does not, chosen
 * by search. Returns the name, or null when there is none to take or none was chosen.
 */
export async function takeLanguage(actor, them) {
  const names = unknownTo(them?.system?.tongues, actor?.system?.tongues);
  if ( !names.length ) { ui.notifications.info(L("nothingToTake", { name: them?.name ?? "" })); return null; }
  const { pickFrom } = await import("./picker.mjs");
  const got = (names.length === 1) ? { name: names[0] } : await pickFrom(names.map(n => ({ id: n, name: title(n), img: "icons/svg/sound.svg", words: "" })), { title: L("takeWhich", { name: them.name }) });
  return got ? title(got.name) : null;
}

/** What the sheet shows of a creature's languages. */
export function languageContext(actor) {
  const t = actor.system.tongues ?? { given: [], own: [], allowed: 0, chosen: 0 }, unit = translatorOf(actor), met = Object.values(actor.getFlag(ID, "translated") ?? {});
  const from = l => l.lent ? L("fromEffect", { source: l.from }) : l.met ? L("fromTranslator") : (l.from === "everyone") ? L("fromEveryone") : (l.from === "droid") ? L("fromDroid") : L("from", { source: l.from });
  return { ...t,
    given: (t.given ?? []).map(l => ({ ...l, tip: l.speaks ? from(l) : `${from(l)}. ${L("heardOnly")}` })),
    own: (t.own ?? []).filter(l => low(l.name)).map(l => ({ ...l, tip: L(l.cannot ? "cannotSpeak" : l.speaks ? "spoken" : "heardOnly") })),
    translator: unit ? { name: unit.name, dc: unit.system.translatorDc, failed: met.filter(m => !m.ok).map(m => m.name) } : null };
}
